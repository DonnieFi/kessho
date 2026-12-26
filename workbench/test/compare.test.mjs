import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

const conditional = [
  '; Synthetic view test only', 'G21', 'G90', 'M83', 'G92 X0 Y0 Z0 E0',
  'M6211 A1 T0 L200', 'T0', ';Z:0.2', ';LAYER:1', ';TYPE:Outer wall',
  'G1 X5 Z0.2 E1 F1200', ';Z:0.4', ';LAYER:2', 'SET_CONDITION A=WIPE_TOWER',
  'M6211 T1 L50', 'T1', ';TYPE:Prime tower', 'G1 Y4 Z0.4 E2',
  'SET_CONDITION_END A=WIPE_TOWER',
  // Time declarations cannot turn unresolved selections into single-tool jobs.
  '; estimated printing time (normal mode) = 4m 12s'
].join('\n')
const file = text => ({ name: 'test.gcode', mimeType: 'text/plain', buffer: Buffer.from(text) })

test('paired synthetic · equality links, stale highlights, independent height, uncertainty', { timeout: 60000 }, async t => {
  const { page, browser, denied } = await openWindow({ headless: true })
  t.after(() => browser.close())
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(6000)
  const btn = name => page.getByRole('button', { name, exact: true })
  const files = page.locator('#import')
  const view = page.locator('canvas')
  const awaitPair = async () => {
    await page.locator('.duet canvas[data-ready=true]').nth(1).waitFor()
  }
  const apply = async policy => {
    await page.getByLabel('Tower policy').selectOption(policy)
    await btn('Apply and reanalyze').click()
    await page.locator('body:not(.busy)').waitFor()
  }
  await files.setInputFiles([file(conditional),file(conditional)])
  await btn('Analysis settings').click()
  await apply('include')
  await btn('Compare').click()
  await awaitPair()
  assert.equal(await page.locator('.headline b').innerText(), '0')
  await btn('Profile comparison').click()
  assert.match(await page.locator('dialog').innerText(), /identical bytes/)
  await page.keyboard.press('Escape')
  await btn('Trace first linked change').focus()
  await page.keyboard.press('Enter')
  await page.locator('canvas[data-focus="18"]').nth(1).waitFor()
  assert.equal(await page.locator('.micro[data-line="15"]').count(), 2)
  assert.equal(await page.locator('.marker-strip [aria-pressed=true]').count(), 2)
  const a = view.first(), b = view.last()
  await a.focus()
  await a.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.yaw !== '0.32')
  await page.waitForFunction(() => new Set([...document.querySelectorAll('canvas')].map(c => c.dataset.yaw)).size === 1)
  const yaw = await a.getAttribute('data-yaw')
  await btn('Toggle linked orbit').click()
  await b.press('ArrowRight')
  await page.waitForFunction(old => document.querySelectorAll('canvas')[1].dataset.yaw !== old, yaw)
  assert.equal(await a.getAttribute('data-yaw'), yaw)
  await btn('Toggle linked orbit').click()
  await a.press('Shift+ArrowLeft')
  await a.press('+')
  await page.waitForFunction(() => [...document.querySelectorAll('canvas')].every(c =>
    c.dataset.pan !== '0,0' && +c.dataset.zoom > 1))
  await btn('Fit both views').click()
  await page.getByLabel('Layer scrubber A').press('Home')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.marker === '0')
  assert.equal(await b.getAttribute('data-marker'), '1')
  assert.equal(await page.locator('.marker-strip [aria-pressed=true]').count(), 0)
  await btn('Camera and object frames').click()
  await btn('Undo +90° X on model B').click()
  await page.locator('canvas[data-unpose=true]').waitFor()
  assert.equal(await a.getAttribute('data-unpose'), 'false')
  await btn('Edit assumptions').click()
  await apply('unknown')
  await awaitPair()
  assert.equal(await page.locator('.headline b').innerText(), 'Unknown')
  assert.equal(await page.locator('.marker-strip button').count(), 0)
  assert.equal(await page.locator('.micro[data-line]').count(), 0)
  assert.equal(await page.locator('.limited').count(), 2)
  await btn('Explain Explicit advance').click()
  assert.match(await page.locator('.quantity').innerText(), /Unknown/)
  await page.keyboard.press('Escape')
  await btn('Edit assumptions').click()
  await apply('include')
  await awaitPair()
  await files.setInputFiles([file(conditional),file(conditional + '\n; NOT THE SAME EXPORT')])
  await page.locator('.review').filter({ hasText: 'incomplete declarations' }).waitFor()
  await awaitPair()
  await page.locator('.marker-strip button').first().click()
  assert.equal(await page.locator('.marker-strip [aria-pressed=true]').count(), 1)
  assert.equal(await page.locator('.micro[data-line]').count(), 1)
  assert.match(await page.locator('.selection').innerText(), /no peer/)
  await btn('Open in Inspect').click()
  assert.equal(await page.locator('.codebox .chosen').getAttribute('data-line'), '15')
  assert.deepEqual(denied, [])
  assert.deepEqual(errors, [])
})
