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
    const selected = [], steps = []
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
    const frame = window.requestAnimationFrame
    await new Promise(requestAnimationFrame)
    for (let i = 0; i <= 12; i++) {
      const start = selected.length
      // Hold the first frame beyond the 220 ms idle deadline. The browser
      // can do this when a previous full-detail draw stalls the compositor.
      const held = []
      if (!i) window.requestAnimationFrame = fn => held.push(fn)
      try {
        scrub.value = i
        scrub.dispatchEvent(new Event('input', { bubbles: true }))
      } finally {
        window.requestAnimationFrame = frame
      }
      if (!i) await new Promise(resolve => setTimeout(resolve, 300))
      const now = await new Promise(requestAnimationFrame)
      for (const draw of held) draw(now)
      const { marker, focus, detail } = canvas.dataset
      steps.push({ marker: +marker, focus: +focus, detail, draws: selected.slice(start) })
      if (!i) allocations = 0
    }
    return { steps, allocations, error: gl.getError() }
  })
  assert.equal(result.error, 0)
  for (let i = 0; i <= 12; i++) {
    // Each group has two headers and 256 equal-midpoint strands. The
    // first quartile is offset 64 from the first movement on line 8.
    const line = 8 + 258 * i + 64
    assert.deepEqual(result.steps[i], {
      marker: i, focus: line, detail: 'sampled', draws: [{ line, occurrences: 1 }]
    }, 'scrub marker ' + i)
  }
  assert.equal(result.allocations, 0)
  await page.locator('canvas[data-detail=full][data-motion=false][data-drawn="12800"]').waitFor()

  // The pointer may stay down past the idle deadline. Picking must use
  // the same geometry that was visible at the start of the press.
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  const canvas = page.locator('canvas')
  await page.getByLabel('Layer scrubber A').evaluate(scrub => {
    scrub.value = scrub.max
    scrub.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.clock.runFor(32)
  assert.equal(await canvas.getAttribute('data-detail'), 'sampled')
  const flag = await page.locator('.flag').boundingBox()
  assert.ok(flag)
  await page.mouse.move(flag.x + flag.width / 2, flag.y + flag.height / 2)
  await page.mouse.down()
  // An unrelated contact ending must not release this pointer's selection.
  await canvas.evaluate(c => c.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1234 })))
  await page.clock.runFor(500)
  assert.equal(await canvas.getAttribute('data-detail'), 'sampled', 'keep preview during press')
  await page.mouse.up()
  await page.clock.runFor(32)
  assert.equal(await canvas.getAttribute('data-picked'), String(8 + 258 * 49 + 64))
  await page.clock.runFor(300)
  assert.equal(await canvas.getAttribute('data-detail'), 'full')
  assert.equal(await canvas.getAttribute('data-drawn'), '12800')
  assert.deepEqual(errors, [])
  assert.deepEqual(denied, [])
})
