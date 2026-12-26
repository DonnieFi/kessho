import { test } from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../bridge.mjs'
import { project, seek } from '../ui/projection.js'

test('a complete layer sweep avoids rescanning the job at each marker', async () => {
  const layers = 64
  const lines = ['G21', 'G90', 'M83', 'G92 X0 Y0 Z0 E0', 'T0']
  for (let i = 1; i <= layers; i++) {
    lines.push(';LAYER:' + i, ';TYPE:Outer wall')
    for (let j = 0; j < 64; j++) lines.push('G1 X' + (1 - j % 2) + ' E.02 F600')
  }
  const bytes = Buffer.from(lines.join('\n'))
  const result = await session('.').analyze({ inputs: [bytes.toString('base64')] })
  const d = project(JSON.parse(result.json).jobs[0], { bytes })
  assert.equal(d.paths.length, layers * 64)

  // Count visits instead of wall time. Allow binary searches or up to two
  // full passes across the whole sweep, regardless of the machine's speed.
  let visits = 0
  d.paths = new Proxy(d.paths, {
    get(paths, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) visits++
      return Reflect.get(paths, key, receiver)
    }
  })
  for (let i = 0; i < layers; i++) {
    const marker = (i * 37) % layers
    seek(d, marker)
    assert.equal(d.focus.m.layer, marker + 1)
    assert.equal(d.source[d.focus.m.line - 1], 'G1 X1 E.02 F600')
  }
  assert.ok(visits <= 2 * d.paths.length, 'full-list visits during the sweep: ' + visits)
})
