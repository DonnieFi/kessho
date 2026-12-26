import assert from 'node:assert/strict'
import {test} from 'node:test'
import {openWindow} from '../host.mjs'

function examples() {
  const rows = ['T0','G90','M83','G1 X0 Y0 Z.2 F1200',';LAYER:1',';TYPE:Outer wall','G1 X5 E1']
  for (let n=2;n<=12;n++) {
    rows.push(';LAYER:'+n)
    if (n===2) rows.push('T1',';TYPE:Inner wall')
    rows.push('G1 Y'+(n*2)+' Z'+(n*.2).toFixed(1)+' E1')
  }
  const bytes = Buffer.from(rows.join('\n'))
  return ['left','right'].map(title=>({name:title+'.gcode',title,bytes}))
}

test('validate example choices before preloading analysis', async () => {
  for (const ids of [[-1],[0,2],[],[0,1,0],new Array(1)]) {
    await assert.rejects(openWindow({headless:true,examples:examples(),initial:{ids}}), /Unknown example/)
  }
})

test('linked changes retain the display frame and scrubbing reuses change tracks', {timeout:60000}, async t=>{
  const {page,browser,denied}=await openWindow({headless:true,examples:examples(),initial:{ids:[0,1]}})
  t.after(()=>browser.close())
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('Camera and object frames')
  await click('Undo +90° X on model B')
  await page.locator('canvas[data-unpose=true]').waitFor()
  await click('Trace first linked change')
  await page.waitForFunction(()=>[...document.querySelectorAll('canvas')].every(el=>el.dataset.focus==='11'))
  const canvases=page.locator('canvas')
  assert.deepEqual(await canvases.evaluateAll(cs=>cs.map(c=>c.dataset.unpose)),['false','true'])
  await click('Reset model views')
  const scrub=page.getByLabel('Layer scrubber A',{exact:true})
  await scrub.press('Home')
  await page.evaluate(()=>{ window.track=document.querySelector('.comparison-time') })
  await scrub.press('End')
  assert.equal(await scrub.inputValue(),'11')
  assert.ok(await page.evaluate(()=>window.track.isConnected))
  assert.equal(await page.locator('.marker-strip [aria-pressed=true]').count(),0)
  assert.deepEqual(errors,[])
  assert.deepEqual(denied,[])
})

test('filtering to a future layer shows an empty view; hiding or changing renderers pauses play', {timeout:60000}, async t=>{
  const {page,browser,denied}=await openWindow({headless:true,examples:examples(),initial:{ids:[0],inspect:true}})
  t.after(()=>browser.close())
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  await click('Toolpaths')
  const scrub=page.getByLabel('Layer scrubber A',{exact:true})
  await scrub.press('Home')
  await click('Filter features and tools')
  await page.getByLabel('Path feature',{exact:true}).selectOption({label:'Inner wall'})
  await click('Apply filter')
  const empty=page.locator('.no-geometry')
  await empty.waitFor({state:'visible'})
  await scrub.press('ArrowRight')
  await empty.waitFor({state:'hidden'})
  await page.getByLabel('Layer playback speed').selectOption('0.5')
  await click('Play layers')
  await button('Pause layers').waitFor()
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true})
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await button('Play layers').waitFor()
  await page.keyboard.press('v')
  await button('Try 3D').waitFor()
  await click('Play layers')
  await button('Pause layers').waitFor()
  await click('Try 3D')
  await button('Play layers').waitFor()
  await page.locator('canvas[data-ready=true]').waitFor()
  assert.deepEqual(errors,[])
  assert.deepEqual(denied,[])
})
