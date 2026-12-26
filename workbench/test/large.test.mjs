import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { openWindow } from '../host.mjs'

// Keep CI's software draw cheap while exercising the full native, gzip,
// JSON, comparison and source paths. See tests/view_budget.py --large
// for a dense drawable plate with measured frame and memory costs.
function file(name, goal) {
  const header = 'G90\nM83\nG92 X0 Y0 Z0 E0\nT0\n;TYPE:Outer wall\n;LAYER:1\n'
  const last = 'G1 X' + goal + ' Y3 E1 F600'
  const buffer = Buffer.from(header + 'G1 X1 E1 F600\n' + 'G1 E0\n'.repeat(249998) +
    ';LAYER:2\n' + last)
  return { name, buffer, mimeType: 'text/plain' }
}

test('Studio compares two 250,000-move jobs and locates the final strand on B',
  { timeout: 90000 }, async t => {
    const files = [file('first.gcode',2), file('second.gcode',3)]
    const { page, browser, denied } = await openWindow({ headless:true, studio:{} })
    t.after(() => browser.close())
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(45000)
    await page.locator('#import').setInputFiles(files)
    const views = page.locator('.duet canvas[data-ready=true][data-paths="2"]')
    await views.nth(1).waitFor()
    await page.getByLabel('Layer scrubber A').press('Home')
    await page.getByLabel('Layer scrubber B').press('Home')
    await page.getByLabel('Layer scrubber B').press('End')
    await page.locator('.duet canvas[data-focus="250007"]').waitFor()
    assert.equal(await views.first().getAttribute('data-marker'), '0')
    await page.getByRole('button',{name:'Selected source B'}).click()
    assert.equal(await page.locator('dialog .chosen code:last-child').textContent(), 'G1 X3 Y3 E1 F600')
    assert.equal(await page.locator('dialog > code').textContent(),
      createHash('sha256').update(files[1].buffer).digest('hex'))
    assert.deepEqual(errors, [])
    assert.deepEqual(denied, [])
  })
