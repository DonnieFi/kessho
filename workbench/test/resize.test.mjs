import assert from 'node:assert/strict'
import {test} from 'node:test'
import {openWindow} from '../host.mjs'

test('a settled canvas draws once on import, then responds to genuine layout changes', {timeout:60000}, async t=>{
  const {page,browser,denied}=await openWindow({headless:true})
  t.after(()=>browser.close())
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.evaluate(()=>{
    window.sizes=[]
    const gl=WebGL2RenderingContext.prototype
    const draw=gl.drawElementsInstanced
    gl.drawElementsInstanced=function(...args) {
      draw.apply(this,args)
      if(!this.getParameter(this.FRAMEBUFFER_BINDING))window.sizes.push([this.canvas.width,this.canvas.height])
    }
  })
  const bytes=Buffer.from('T0\nG90\nM83\nG1 X0 Y0 Z.2 F1200\n;LAYER:1\n;TYPE:Outer wall\nG1 X5 E1\n')
  await page.locator('#import').setInputFiles({name:'size.gcode',mimeType:'text/plain',buffer:bytes})
  await page.locator('canvas[data-ready=true]').waitFor()
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready
    for(let i=0;i<5;i++)await new Promise(requestAnimationFrame)
    return window.sizes
  })
  const first=await settle()
  assert.ok(first[0][0]>0 && first[0][1]>0)
  assert.equal(first.length,1,'extra submission on initial ResizeObserver notification')
  await page.setViewportSize({width:1366,height:820})
  const next=await settle()
  assert.ok(next.length>first.length)
  assert.notDeepEqual(next.at(-1),first[0])
  assert.deepEqual(await settle(),next)
  assert.deepEqual(errors,[])
  assert.deepEqual(denied,[])
})
