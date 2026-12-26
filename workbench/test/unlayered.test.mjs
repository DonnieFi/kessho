import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

// Only the final, unlayered diagonal passes through the viewport center.
const buffer = Buffer.from([
  'G21', 'G90', 'M83', 'G92 X0 Y0 Z0 E0', 'T0', ';LAYER:1', ';TYPE:Outer wall',
  'G1 Y4 E1 F300', ';LAYER:2', 'G1 X4 E1', ';LAYER:0', 'G1 X0 Y0 E1'
].join('\n'))

async function load(t, webgl) {
  const { page, browser, denied } = await openWindow({ headless: true, webgl })
  t.after(() => browser.close())
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  t.after(() => {
    assert.deepEqual(errors, [])
    assert.deepEqual(denied, [])
  })
  page.setDefaultTimeout(10000)
  await page.locator('#import').setInputFiles({ name: 'gap.txt', mimeType: 'text/plain', buffer })
  return page
}

test('layer view and replay preserve source order across a layer reset', async t => {
  const page = await load(t, false)
  await page.locator('.outline').waitFor()
  const rows = () => page.locator('.outline button[data-line]').evaluateAll(
    nodes => nodes.map(n => Number(n.dataset.line)))
  const scrub = page.getByLabel('Layer scrubber A')
  await scrub.press('End')
  await scrub.press('Home')
  assert.match(await scrub.getAttribute('aria-valuetext'), /Layer 1/)
  assert.deepEqual(await rows(), [8])
  await page.getByRole('button', { name: 'Replay native events' }).click()
  await page.getByLabel('Event track').selectOption('path')
  const slider = page.getByLabel('Event scrubber')
  await slider.press('Home')
  assert.deepEqual(await rows(), [8])
  await slider.press('ArrowRight')
  assert.deepEqual(await rows(), [8, 10])
  await slider.press('End')
  assert.deepEqual(await rows(), [8, 10, 12])
  await slider.press('ArrowLeft')
  assert.deepEqual(await rows(), [8, 10])
})

test('WebGL picking hides the later diagonal in layer one and reveals it in Solid', async t => {
  const page = await load(t, true)
  const canvas = page.locator('canvas[data-ready=true]')
  await canvas.waitFor()
  async function pickCenter(mode) {
    await page.getByRole('button', { name: mode, exact: true }).click()
    await canvas.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
    const box = await canvas.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    return canvas.getAttribute('data-picked')
  }
  assert.equal(await pickCenter('Toolpaths'), null)
  assert.equal(await pickCenter('Solid'), '12')
})

test('WebGL replay includes earlier layers when the cursor reaches an unlayered move', async t => {
  const page = await load(t, true)
  await page.locator('canvas[data-ready=true]').waitFor()
  await page.getByRole('button', { name: 'Replay native events' }).click()
  await page.getByLabel('Event track').selectOption('path')
  const slider = page.getByLabel('Event scrubber')
  for (const [key, count] of [['Home', 1], ['End', 3], ['ArrowLeft', 2]]) {
    await slider.press(key)
    await page.locator('canvas[data-drawn="' + count + '"]').waitFor()
  }
})

test('cutaway clips the later unlayered diagonal only on the section side', async t => {
  const page = await load(t, true)
  const canvas = page.locator('canvas[data-ready=true]')
  await canvas.waitFor()
  await page.getByRole('button', { name: 'Cutaway', exact: true }).click()
  async function pickCenter(position) {
    await page.getByLabel('Cut plane X').evaluate((range, value) => {
      range.value = value
      range.dispatchEvent(new Event('input', { bubbles: true }))
    }, position)
    await canvas.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
    const box = await canvas.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    return canvas.getAttribute('data-picked')
  }
  assert.equal(await pickCenter(100), null)
  assert.equal(await pickCenter(0), '12')
})
