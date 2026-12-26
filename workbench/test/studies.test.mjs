import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { openWindow } from '../host.mjs'

test('study plates are static and optional; closing returns to the same evidence', { timeout: 45000 }, async t => {
  const integrated = existsSync(new URL('../../design/kessho/stills/', import.meta.url))
  const { browser, page, denied } = await openWindow({ headless: true })
  t.after(() => browser.close())
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  const btn = name => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const image = modal.getByRole('img')
  async function check(name) {
    assert.equal(await image.getAttribute('src'), '/study/' + name.toLowerCase() + '.png')
    assert.deepEqual(await image.evaluate(async i => {
      await i.decode()
      return [i.naturalWidth, i.naturalHeight]
    }), [1600, 1000])
  }

  await btn('Open synthetic example').click()
  await page.locator('canvas[data-ready=true]').waitFor()
  await page.keyboard.press('e')
  await modal.locator('button[data-line="6"]').click()
  const chosen = page.locator('.codebox .chosen[data-line="6"]')
  await chosen.waitFor()

  for (const name of ['Prepare', 'Workshop']) {
    if (name === 'Workshop') await page.setViewportSize({ width: 1100, height: 620 })
    await btn(name).click()
    if (integrated) {
      assert.match(await modal.innerText(), /Illustrative only/)
      await check(name)
      assert.ok(await modal.evaluate(d => d.scrollHeight === d.clientHeight && d.scrollWidth === d.clientWidth))
      if (name === 'Prepare') {
        for (const tab of ['Inspect', 'Compare', 'Workshop', 'Import', 'Empty', 'Unsupported']) {
          await modal.getByRole('button', { name: tab, exact: true }).click()
          await check(tab)
        }
      }
    } else {
      assert.match(await modal.innerText(), /design branch/)
      assert.equal(await image.count(), 0)
    }
    await page.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
    assert.match(await chosen.innerText(), /M6211 A1 T0 L200/)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(denied, [])
})
