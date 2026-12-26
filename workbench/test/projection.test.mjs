import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { session } from '../bridge.mjs'
import { project, seek, markerAt, address, choose, matches, linesFor } from '../ui/projection.js'

const example = await readFile(new URL('../../engine/testdata/worked.txt', import.meta.url))

async function trace(bytes) {
  const { json } = await session('.').analyze({ inputs: [bytes.toString('base64')] })
  return project(JSON.parse(json).jobs[0], { bytes, sample: true })
}

test('source identity, branch and paired selection use only native events', async () => {
  const d = await trace(example)
  assert.equal(d.pick.item.line, 19)
  assert.equal(d.source[d.pick.item.pair - 1], 'T1')
  assert.equal(d.focus.m.line, 22)
  address(d, 16)
  assert.equal(d.pick.item.outcome, 'skip')
  address(d, 12)
  assert.equal(d.focus.group, 'part')
  d.feature = 'Prime tower'
  assert.equal(matches(d, d.focus), false)
  address(d, 22)
  assert.equal(d.focus.group, 'tower')
  assert.equal(matches(d, d.focus), true)
  address(d, 13)
  assert.equal(d.focus, null)
  assert.equal(d.pick.item.e_nm, -500000)
  assert.throws(() => linesFor(d.job, example.subarray(0, 20)), /line count/)
})

test('a missing endpoint never draws a fabricated connection; repeated marker spans stay distinct', async () => {
  const d = await trace(Buffer.from('T0\r\nM83\r\n;LAYER:1\r\nG1 X3 Y4 Z5 E1\r\n;LAYER:1\r\nG1 X5 E1\r\n'))
  assert.equal(d.paths.length, 1)
  assert.equal(d.paths[0].index, 1)
  assert.equal(d.source[2], ';LAYER:1')
  assert.equal(markerAt(d.job.layers, 1), -1)
  assert.equal(markerAt(d.job.layers, 3), 0)
  assert.equal(markerAt(d.job.layers, 5), 1)
  choose(d, 'selection', d.job.selections[0])
  assert.equal(d.index, -1)
  assert.equal(d.focus.m.line, 6)
})

test('seek keeps repeated layer IDs separate and reapplies active filters', async () => {
  const d = await trace(Buffer.from([
    'T0', 'M83', 'G92 X0 Y0 Z0 E0', ';LAYER:1', ';TYPE:Outer wall', 'G1 X1 E1 F600',
    ';LAYER:1', ';TYPE:Inner wall', 'G1 X2 E1'
  ].join('\n')))
  seek(d, 0)
  assert.equal(d.focus.m.line, 6)
  seek(d, 1)
  assert.equal(d.focus.m.line, 9)
  d.feature = 'Outer wall'
  seek(d, 1)
  assert.equal(d.focus, null)
  assert.equal(d.pick.item.line, 7)
  seek(d, 0)
  assert.equal(d.focus.m.line, 6)
})
