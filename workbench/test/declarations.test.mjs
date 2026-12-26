import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { openWindow } from '../host.mjs'

test('sequential import · ambiguous declarations retain every address, not a guessed value', { timeout: 30000 }, async t => {
  const { page, browser, denied } = await openWindow({ headless: true })
  t.after(() => browser.close())
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const btn = name => page.getByRole('button', { name, exact: true })
  const add = async (label, buffer) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), btn('Add export ' + label).click()])
    await chooser.setFiles({ name: 'plate.gcode', mimeType: 'text/plain', buffer })
    await page.locator('.scenario[aria-pressed=true][data-side="' + (label === 'A' ? 0 : 1) + '"]').waitFor()
  }
  const a = Buffer.from('; printer_model = Alpha\n; total filament used [g] = 1.5\nT0\n')
  const rows = ['; printer_model = Beta', '; printer_model = Gamma',
    '; nozzle_diameter = 0.4', '; nozzle_diameter = 0.6',
    '; total filament used [g] = 7', '; total filament used [g] = 9', 'T0']
  const b = Buffer.from(rows.join('\n'))
  const source = async (bytes, n) => {
    assert.equal(await page.locator('dialog > code').textContent(), createHash('sha256').update(bytes).digest('hex'))
    const chosen = page.locator('dialog .chosen')
    assert.equal(await chosen.getAttribute('data-line'), String(n))
    assert.equal(await chosen.locator('code:last-child').textContent(), bytes.toString().split('\n')[n - 1])
    await page.keyboard.press('Escape')
  }
  await add('A', a)
  await btn('Alpha').click()
  await source(a, 1)
  await add('B', b)
  const rail = await page.locator('#rail').innerText()
  assert.doesNotMatch(rail, /Beta|Gamma|0\.4 mm|0\.6 mm/)
  assert.match(rail, /Not declared/)
  for (const [label, lines] of [['Printer',[1,2]], ['Nozzle',[3,4]]]) {
    for (const n of lines) {
      await btn('Review ' + label + ' declarations').click()
      await page.locator('dialog button[data-line="' + n + '"]').click()
      await source(b, n)
    }
  }
  await btn('Compare').click()
  for (const n of [5,6]) {
    await btn('All differences').click()
    const metric = page.locator('dialog [data-metric=declared_micro_g]')
    assert.match(await metric.innerText(), /Unknown/)
    await metric.click()
    const terms = page.locator('.evidence-table .list').nth(1).locator('button')
    assert.equal(await terms.count(), 2)
    await terms.nth(n - 5).click()
    await source(b, n)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(denied, [])
})
