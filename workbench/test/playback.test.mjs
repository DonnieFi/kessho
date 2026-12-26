import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWindow } from '../host.mjs'

test('play draws real shaded partial strands, pauses, resumes and honors reduced motion', { timeout:60000 }, async t => {
  // Synthetic visualization exercise, never a printer recipe.
  const rows = ['T0', 'G90', 'M83', 'G1 X0 Y0 Z0']
  for (let i=1; i<=12; i++) rows.push(';LAYER:' + i, ';TYPE:Outer wall', 'G1 Z' + (i/5).toFixed(1),
    'G1 X10 E1', 'G1 Y5 E1', 'G1 X0 E1', 'G1 Y0 E1')
  const {page, browser, denied} = await openWindow({headless:true})
  t.after(() => browser.close())
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()) })
  const click = name => page.getByRole('button', {name,exact:true}).click()
  await page.locator('#import').setInputFiles({name:'Synthetic.gcode',mimeType:'text/plain',buffer:Buffer.from(rows.join('\n'))})
  await click('Toolpaths')
  const scrub = page.getByLabel('Layer scrubber A')
  await scrub.press('Home')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.getByLabel('Layer playback speed').selectOption('0.5')
  await page.evaluate(() => {
    // Check the actual draw, not just a dataset update or a draw-call count.
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElementsInstanced
    window.ink = []
    gl.drawElementsInstanced = function(...args) {
      draw.apply(this,args)
      const {width,height,dataset} = this.canvas
      if (!dataset.front || window.ink.length >= 3 || this.getParameter(this.FRAMEBUFFER_BINDING)) return
      const pixels = new Uint8Array(width*height*4)
      this.readPixels(0,0,width,height,this.RGBA,this.UNSIGNED_BYTE,pixels)
      let amber = 0
      for (let i=0;i<pixels.length;i+=4) {
        const r=pixels[i], g=pixels[i+1], b=pixels[i+2]
        if (r>115 && g>64 && r>g*1.15 && g>b*1.35) amber++
      }
      if (amber && !window.ink.some(x=>x.amber===amber)) window.ink.push({ front:dataset.front, amber })
    }
  })
  await click('Play layers')
  await page.waitForFunction(()=>window.ink.length>=3)
  await click('Pause layers')
  const front = () => page.locator('canvas').getAttribute('data-front')
  await page.waitForTimeout(320)
  const paused = await front()
  assert.match(paused, /^\d+:0\.\d+$/)
  await page.waitForTimeout(150)
  assert.equal(await front(),paused)
  await click('Play layers')
  await page.waitForFunction(last=>document.querySelector('canvas').dataset.front!==last,paused)
  await click('Pause layers')
  await scrub.press('End')
  await page.waitForFunction(()=>!document.querySelector('canvas').dataset.front)
  assert.equal(await scrub.inputValue(),'11')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.getByLabel('Layer playback speed').selectOption('4')
  await click('Play layers')
  await page.waitForFunction(()=>+document.querySelector('.chart input').value>=1)
  await click('Pause layers')
  assert.equal(await front(),'')
  assert.deepEqual(errors, [])
  assert.deepEqual(denied, [])
})
