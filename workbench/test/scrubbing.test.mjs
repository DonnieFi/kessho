import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

test('scrubbing a large model reuses preview buffers and retains the selected source strand', { timeout: 60000 }, async t => {
  const lines = ['G21', 'G90', 'M83', 'G92 X0 Y0 Z0 E0', 'T0']
  for (let k = 1; k <= 50; k++) {
    lines.push(';LAYER:' + k, ';TYPE:Outer wall')
    for (let n = 0; n < 256; n++)
      lines.push('G1 X' + (n % 2 ? 0 : 20) + ' Y' + (n / 10) + ' Z' + (k / 5) + ' E.04 F1200')
  }
  const { page, browser, denied } = await openWindow({ headless: true })
  t.after(() => browser.close())
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.locator('#import').setInputFiles({
    name: 'scrub.txt', mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n'))
  })
  await page.locator('canvas[data-ready=true]').waitFor()
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    const gl = canvas.getContext('webgl2')
    const scrub = document.querySelector('[aria-label="Layer scrubber A"]')
    const create = gl.createBuffer.bind(gl), draw = gl.drawElementsInstanced.bind(gl)
    let allocations = 0
    const selected = []
    gl.createBuffer = () => { allocations++; return create() }
    gl.drawElementsInstanced = (...args) => {
      draw(...args)
      if (canvas.dataset.detail !== 'sampled') return
      const shader = gl.getParameter(gl.CURRENT_PROGRAM)
      const slot = gl.getAttribLocation(shader, 'info')
      const buffer = gl.getVertexAttrib(slot, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING)
      const prior = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
      const info = new Float32Array(args[4] * 4)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.getBufferSubData(gl.ARRAY_BUFFER, 0, info)
      gl.bindBuffer(gl.ARRAY_BUFFER, prior)
      const line = gl.getUniform(shader, gl.getUniformLocation(shader, 'selected'))
      let occurrences = 0
      for (let i = 1; i < info.length; i += 4) if (info[i] === line) occurrences++
      selected.push({ line, occurrences })
    }
    for (let i = 0; i <= 12; i++) {
      scrub.value = i
      scrub.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(requestAnimationFrame)
      if (!i) allocations = 0
    }
    return { selected, allocations, error: gl.getError() }
  })
  assert.equal(result.error, 0)
  assert.equal(new Set(result.selected.map(f => f.line)).size, 13)
  assert.ok(result.selected.every(f => f.occurrences === 1))
  assert.equal(result.allocations, 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(denied, [])
})
