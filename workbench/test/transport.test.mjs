import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openWindow } from '../host.mjs'
import { session } from '../bridge.mjs'

test('reject primitive or unexpected profile options rather than falling back to auto', async () => {
  const viewer = session('.')
  const inputs = [Buffer.from('T0').toString('base64')]
  for (const value of [null,1,'cura',false,[],{device:'s7'}]) {
    await assert.rejects(viewer.analyze({inputs,profiles:[value]}), /Invalid import profile/)
  }
})

test('compressed browser transport, direct native bytes and saved receipt all agree', {timeout:60000}, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'kessho-compressed-'))
  t.after(() => rm(directory,{recursive:true}))
  const source = ['T0','G90','M83','G1 X0 Y0 Z0 F1200']
  for (let layer=1;layer<=9;layer++) {
    source.push(';LAYER:'+layer, ';TYPE:Outer wall', 'G1 Z'+(layer/5).toFixed(1))
    for (let n=0;n<60;n++) source.push('G1 X'+(n%2?0:30)+' Y'+(n*.25).toFixed(2)+' E.5')
  }
  const buffer=Buffer.from(source.join('\r\n'))
  const inputs=[buffer.toString('base64')]
  const expected=await session(directory).analyze({inputs})
  assert.ok(expected.json.length>65536)
  const {page,browser,denied}=await openWindow({directory,headless:true})
  t.after(()=>browser.close())
  const messages=[]
  page.on('pageerror',e=>messages.push(e.message))
  page.on('console',m=>{if(m.type()==='error')messages.push(m.text())})
  const envelope=await page.evaluate(inputs=>window.readPlan({inputs}),inputs)
  assert.ok(envelope.gzip && !envelope.json)
  assert.equal(gunzipSync(Buffer.from(envelope.gzip,'base64')).toString('utf8'),expected.json)
  await page.locator('#import').setInputFiles({name:'checked.gcode',mimeType:'text/plain',buffer})
  await page.locator('canvas[data-ready=true]').waitFor()
  await page.getByRole('button',{name:'Export report',exact:true}).click()
  await page.getByRole('heading',{name:'Receipt saved'}).waitFor()
  const filename=await page.locator('dialog > b').innerText()
  assert.equal(await readFile(join(directory,filename),'utf8'),expected.json)
  assert.deepEqual(messages,[])
  assert.deepEqual(denied,[])
})
