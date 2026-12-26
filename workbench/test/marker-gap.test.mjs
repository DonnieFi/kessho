import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

test('a mid-job unlayered change switches both tracks to source positions', { timeout: 45000 }, async t => {
  const { page, browser, denied } = await openWindow({ headless: true })
  t.after(() => browser.close())
  page.setDefaultTimeout(6000)
  const btn = name => page.getByRole('button', { name, exact: true })
  const file = gap => ({
    name: 'synthetic.gcode', mimeType: 'text/plain',
    buffer: Buffer.from(['G21','G90','M83','G92 X0 Y0 Z0 E0','T0',';LAYER:1',';TYPE:Outer wall',
      'G1 X2 E1 F300',gap,'M6211 T1 L50','T1','G1 X3 E2',';LAYER:2','G1 X5 E1'].join('\n'))
  })
  await page.locator('#import').setInputFiles([file(';LAYER:0'), file('; no reset')])
  await btn('Compare').click()
  await page.locator('.duet canvas[data-ready=true]').nth(1).waitFor()
  const marks = page.locator('.marker-strip button')
  assert.equal(await marks.count(), 2)
  const offsets = await marks.evaluateAll(nodes => nodes.map(n => parseFloat(n.style.left)))
  for (const offset of offsets) assert.ok(Math.abs(offset - 100 * 10/14) < .001, 'L10 of 14, got ' + offset)
  assert.match(await page.locator('.comparison-time').innerText(), /Source positions/)
  await btn('Events A').click()
  const at = line => page.locator('dialog button[data-line="' + line + '"]')
  assert.match(await at(5).innerText(), /Preamble/)
  assert.match(await at(10).innerText(), /Unlayered/)
  await at(10).click()
  assert.equal(await btn('Show full A').innerText(), 'Unlayered')
  assert.match(await btn('Selected source A').innerText(), /L10 · path L12/)
  await marks.last().click()
  assert.equal(await btn('Show full B').innerText(), 'Layer 1')
  assert.match(await btn('Selected source B').innerText(), /L10 · path L12/)
  assert.deepEqual(denied, [])
})
