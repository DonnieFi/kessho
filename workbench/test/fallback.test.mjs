import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

test('no graphics API · keyboard paths, pagination and exact independent source lookup', async t => {
  const {page,browser,denied} = await openWindow({headless:true, webgl:false})
  t.after(() => browser.close())
  page.setDefaultTimeout(6000)
  const lines = ['; synthetic only','M83','T0','G92 X0 Y0 Z0',';TYPE:Outer wall',
    ...Array.from({length:24},(_,i) => 'G1 X' + (i+1) + ' E.01 F600')]
  await page.locator('#import').setInputFiles({
    name:'test.txt', mimeType:'text/plain', buffer:Buffer.from(lines.join('\n'))
  })
  const button = name => page.getByRole('button',{ name,exact:true })
  await page.locator('.outline').waitFor()
  assert.equal(await page.locator('canvas').count(),0)
  assert.equal(await page.locator('.outline button[data-line]').count(),12)
  await button('Next paths').click()
  await button('Choose path L29').focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.codebox .chosen code:last-child').textContent(),lines.at(-1))
  await page.keyboard.press('s')
  assert.equal(await page.locator('dialog .chosen code:last-child').textContent(),lines.at(-1))
  await page.keyboard.press('Escape')
  await button('Filter features and tools').click()
  await button('Apply filter').click()
  assert.deepEqual(denied, [])
})
