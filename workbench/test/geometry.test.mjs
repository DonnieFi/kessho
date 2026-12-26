import assert from 'node:assert/strict'
import {test} from 'node:test'
import {openWindow} from '../host.mjs'

function grid(layers,columns,rows){
  const lines=['T0','G90','M83','G1 X0 Y0 Z0 F1200']
  for(let n=1;n<=layers;n++) {
    lines.push(';LAYER:'+n,';TYPE:Outer wall','G1 Z'+(n*.2).toFixed(1))
    for(let i=0;i<rows;i++) for(let j=1;j<=columns;j++)
      lines.push('G1 X'+(i%2?columns-j:j)+' Y'+i+' E0.01')
  }
  return {name:'mesh.gcode',title:'Synthetic grid',bytes:Buffer.from(lines.join('\n'))}
}

async function fixture(t,job){
  const {page,browser,denied}=await openWindow({headless:true,examples:[job],initial:{ids:[0],inspect:true}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text())})
  t.after(async()=>{
    await browser.close()
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
  })
  page.setDefaultTimeout(20000)
  await page.locator('canvas[data-ready=true]').waitFor()
  return page
}

test('moving and restoring the section plane changes geometry, not just DOM controls', {timeout:60000}, async t=>{
  const page=await fixture(t,grid(28,4,16))
  await page.getByRole('button',{name:'Cutaway',exact:true}).click()
  await page.getByLabel('Layer scrubber A').press('Home')
  const snapshot=await page.evaluate(async()=>{
    // Read only the WebGL surface, never the slider, text or selection overlay.
    const proto=WebGL2RenderingContext.prototype
    const draw=proto.drawElementsInstanced
    let pixels
    proto.drawElementsInstanced=function(...args) {
      draw.apply(this,args)
      if (this.getParameter(this.FRAMEBUFFER_BINDING)!==null) return
      const {width,height}=this.canvas
      pixels=new Uint8Array(width*height*4)
      this.readPixels(0,0,width,height,this.RGBA,this.UNSIGNED_BYTE,pixels)
      if (this.getError()) throw Error('Cannot read frame')
    }
    const range=document.querySelector('[aria-label="Cut plane X"]')
    async function frame(value) {
      pixels=null
      range.value=value
      range.dispatchEvent(new Event('input',{bubbles:true}))
      for (let i=0;i<4&&!pixels;i++) await new Promise(requestAnimationFrame)
      if (!pixels) throw Error('Missing section frame')
      return pixels
    }
    const left=await frame(10),right=await frame(90),again=await frame(10)
    if (left.length!==right.length || right.length!==again.length) throw Error('Inconsistent dimensions')
    let changed=0, drift=0
    for(let i=0;i<left.length;i+=4) {
      if (Math.abs(left[i]-right[i])>12) changed++
      if (Math.abs(left[i]-again[i])>12) drift++
    }
    return {changed,drift,size:left.length/4}
  })
  t.diagnostic(JSON.stringify(snapshot))
  assert.ok(snapshot.changed>snapshot.size*.001)
  assert.ok(snapshot.drift<=snapshot.size*.001)
})

test('the GPU receives the exact moving tip even on a sampled, 3000-path layer', {timeout:60000}, async t=>{
  const page=await fixture(t,grid(5,60,50))
  await page.getByRole('button',{name:'Toolpaths',exact:true}).click()
  await page.getByLabel('Layer scrubber A').press('Home')
  await page.getByLabel('Layer playback speed').selectOption('0.5')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.evaluate(()=>{
    const proto=WebGL2RenderingContext.prototype
    const draw=proto.drawElementsInstanced
    window.checks=[]
    proto.drawElementsInstanced=function(...args){
      draw.apply(this,args)
      const {detail,front}=this.canvas.dataset
      if (detail!=='sampled'||!front||this.getParameter(this.FRAMEBUFFER_BINDING)!==null) return
      const program=this.getParameter(this.CURRENT_PROGRAM)
      const index=this.getAttribLocation(program,'info')
      if(index<0) return
      const attr=this.getVertexAttrib(index,this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING)
      const original=this.getParameter(this.ARRAY_BUFFER_BINDING)
      const count=args[4]
      const info=new Float32Array(4)
      this.bindBuffer(this.ARRAY_BUFFER,attr)
      this.getBufferSubData(this.ARRAY_BUFFER,(count-1)*16,info)
      this.bindBuffer(this.ARRAY_BUFFER,original)
      window.checks.push({line:parseInt(front,10),actual:info[1],count,error:this.getError()})
    }
  })
  await page.getByRole('button',{name:'Play layers'}).click()
  await page.waitForFunction(()=>new Set(window.checks.map(x=>x.line)).size>=12)
  await page.getByRole('button',{name:'Pause layers'}).click()
  const checks=await page.evaluate(()=>window.checks)
  t.diagnostic(checks.length+' sampled front-buffer draws')
  assert.deepEqual(checks.filter(x=>x.error||x.line!==x.actual||x.count>3601),[])
  await page.locator('canvas[data-detail=full]').waitFor()
})
