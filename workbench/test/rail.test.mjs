import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

test('the selected scenario count fits including fractional glyph widths', { timeout: 45000 }, async t => {
  const { page, browser } = await openWindow({ headless: true })
  t.after(() => browser.close())
  page.setDefaultTimeout(6000)
  const lines = ['T0','M83',';TYPE:Outer wall']
  for (let i = 1; i <= 80; i++) {
    lines.push(';LAYER:' + i)
    if (i <= 40) lines.push('T' + i%2)
    lines.push('G1 E1')
  }
  const file = { name: 'synthetic.gcode', mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n')) }
  await page.locator('#import').setInputFiles([file, file])
  await page.locator('.scenario[data-side="1"]').click()
  await page.evaluate(() => document.fonts.ready)
  const subtitle = page.locator('.scenario[aria-pressed=true] .stack span')
  assert.equal(await subtitle.innerText(), '80 layers · 40 changes')
  for (const width of [1600, 1280, 1024]) {
    await page.setViewportSize({ width, height: width === 1600 ? 1000 : 768 })
    const room = await subtitle.evaluate(el => {
      // scrollWidth rounds to integer CSS pixels and can miss an ellipsis.
      const glyphs = document.createRange()
      glyphs.selectNodeContents(el)
      return el.getBoundingClientRect().right - glyphs.getBoundingClientRect().right
    })
    assert.ok(room >= 0, width + 'px viewport: ' + room + 'px remaining')
  }
})
