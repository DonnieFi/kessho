import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {test} from 'node:test'
import {microns,proposeFit,slotMesh} from '../ui/fit.js'
import {initialPlan} from '../ui/plan.js'
import {writeSTL} from '../ui/mesh.js'
import {captureReceipt,projectStore} from '../projects.mjs'
import {measurementStore} from '../measurements.mjs'
import {desktop,digest,materialize} from '../studio.mjs'
import {session} from '../bridge.mjs'

const base={name:'Test slot',branch:'Main',parent:null,plan:initialPlan(),presets:[],edition:null,
  target:'prusa-ender3',fitAction:{kind:'start',widthUm:10000}}
const sample={source:'synthetic',sample:null,method:null,attempt:null,
  slotUm:9800,tabUm:9900,targetUm:200,uncertaintyUm:20}
function accept(doc,reading=sample) {
  return {...base,parent:doc.id,fitAction:{kind:'accept',base:doc.id,fromSha256:doc.sourceSha256,
    reading,widthUm:10300}}
}
const temp=async t=>{
  const directory=await mkdtemp('build/fit-')
  t.after(()=>rm(directory,{recursive:true,force:true}))
  return directory
}

test('fit values are bounded micrometres, never expressions, paths or injected geometry',()=>{
  for (const invalid of [null,1,undefined,'',' 7','10.0001','1e1','10;','1+9','0xA','NaN','-10','1.2mm','\n'])
    assert.throws(()=>microns(invalid))
  for (const invalid of [NaN,Infinity,5999,16001,10000.1,'10000',[],null])
    assert.throws(()=>slotMesh(invalid))
  for (const patch of [{script:'open()'},{method:'foo'},{source:'measured'},{source:'external'},
    {slotUm:NaN},{slotUm:8999},{slotUm:10100},{tabUm:17999},{targetUm:-1},{targetUm:1001},
    {uncertaintyUm:0},{uncertaintyUm:251},{sample:'manual'},{attempt:0},{slotUm:10000.1}])
    assert.throws(()=>proposeFit(10000,{...sample,...patch}))
  const actual={...sample,source:'measured',sample:'sample',method:'caliper'}
  for (const patch of [{method:''},{method:'x'.repeat(81)},{attempt:128},{attempt:-1},{sample:'x\u202e'}])
    assert.throws(()=>proposeFit(10000,{...actual,...patch}))
  assert.throws(()=>proposeFit(16000,{...sample,slotUm:15800,tabUm:15900}))
  assert.throws(()=>proposeFit(6000,{...sample,slotUm:6200,tabUm:5800}))
  assert.equal(proposeFit(10000,{...sample,tabUm:9801,targetUm:0}).deltaUm,1)
})

test('the host binds a proposal to the exact revision and verifies both meshes',async t=>{
  const directory=await temp(t)
  const {actions:host}=desktop({},directory)
  for (const patch of [{script:'include <file>'},{data:'AAAA'},{design:'stale'},{entries:[]},
    {fitAction:{kind:'start',widthUm:10000,segments:1e8}},{fitAction:{kind:'eval',widthUm:10000}}])
    await assert.rejects(host.saveProject({...base,...patch}))
  const first=await host.openProject((await host.saveProject(base)).id)
  const original=Buffer.from(first.data,'base64')
  assert.equal(first.fit.widthUm,10000)
  assert.equal(digest(writeSTL(slotMesh(10000))),first.sourceSha256)
  const request=accept(first)
  for (const patch of [{widthUm:12000},{fromSha256:'0'.repeat(64)},{base:'0'.repeat(64)},
    {reading:{...sample,script:'malicious'}},{reading:{...sample,source:'measured',sample:'a',method:'b',attempt:0}}])
    await assert.rejects(host.saveProject({...request,fitAction:{...request.fitAction,...patch}}))
  for (const patch of [{parent:null},{target:'elegoo-cc2'},{plan:{...base.plan,scale:2}},{branch:'B'}])
    await assert.rejects(host.saveProject({...request,...patch}))
  const blob=join(directory,'.kessho-projects',first.sourceSha256+'.blob')
  await writeFile(blob,'damaged')
  await assert.rejects(host.saveProject(request))
  await writeFile(blob,original)
  assert.equal((await host.listProjects()).length,1)
  const revised=await host.openProject((await host.saveProject(request)).id)
  assert.equal(revised.parent,first.id)
  assert.deepEqual(revised.fit.change.reading,sample)
  assert.equal(revised.fit.change.attempt,null)
  assert.equal(revised.fit.widthUm,10300)
  assert.equal(revised.sourceSha256,digest(writeSTL(slotMesh(10300))))
  assert.notEqual(materialize(revised).manifest.posedSha256,materialize(first).manifest.posedSha256)
  assert.deepEqual(await readFile(blob),original)
  assert.equal((await host.openProject(first.id)).fit.change,null)
  const again=accept(revised,{...sample,slotUm:10100,targetUm:100})
  again.fitAction.widthUm=10200
  const third=await host.openProject((await host.saveProject(again)).id)
  assert.equal(third.fit.change.base,revised.id)
  assert.equal(third.fit.change.fromWidthUm,10300)
  assert.equal(third.fit.widthUm,10200)
  assert.deepEqual((await host.openProject(revised.id)).fit.change.reading,sample)
  const fork={...revised,name:base.name,branch:'B',parent:revised.id,plan:{...base.plan,scale:2}}
  const branch=await host.openProject((await host.saveProject(fork)).id)
  assert.deepEqual(branch.fit,revised.fit)
  await assert.rejects(host.saveProject({...accept(branch),branch:'B',plan:branch.plan}))
  const raw=writeSTL(slotMesh(9000))
  const other=await host.openProject((await host.saveProject({...fork,data:Buffer.from(raw).toString('base64'),
    sourceSha256:digest(raw),modelName:'Other.stl'})).id)
  assert.equal(other.fit,undefined)
})

test('manual readings may reference a completed attempt only for this coupon and setup',async t=>{
  const directory=await temp(t),transfers=new Map()
  const store=projectStore(directory,{materialize,transfers,measurements:measurementStore(directory)})
  const first=await store.openProject((await store.saveProject(base)).id)
  const {manifest}=materialize(first)
  // Synthetic test harness. No printer or slicer is run.
  const gcode=Buffer.from('T0\nM83\nG90\n;LAYER:1\nG1 X0 Y0 Z0 F600\nG1 X1 Y1 E1\n')
  const {json}=await session(directory).analyze({inputs:[gcode.toString('base64')]})
  const receipt=captureReceipt(json),sha256=digest(gcode)
  const adapter={slicer:{sha256:'synthetic'},preset:{sha256:'synthetic'},input:{sha256:manifest.posedSha256},
    settings:{},output:{sha256}}
  transfers.set('test',{transfer:{...manifest,gcodeSha256:sha256,adapter},gcode,receipt})
  const observation={at:new Date().toISOString(),sha256,receiptSha256:receipt.sha256,
    outcome:'Completed',machine:'Synthetic fixture',firmware:'Unknown',nozzle:'Unknown',spools:'Unknown',note:'Test'}
  const parent=await store.openProject((await store.saveProject({...first,parent:first.id,
    entries:[{link:'test',number:1}],attempts:[observation,{...observation,outcome:'Failed'}]})).id)
  const manual={...sample,source:'measured',method:'Test gauge',sample:'Simulated unit',attempt:1}
  await assert.rejects(store.saveProject(accept(parent,manual)))
  const input={kind:'synthetic',failurePhase:null,planned:null,good:null,hypothesis:null,consent:false,
    clock:null,coverage:'unknown',spools:[],waste:[],dimensions:[]}
  const rehearsal=await store.saveProject({...parent,parent:parent.id,
    observation:{index:0,existing:true,link:null,number:null,input,photo:null}})
  await assert.rejects(store.saveProject(accept(rehearsal,{...manual,attempt:0})))
  const child=await store.openProject((await store.saveProject(accept(parent,{...manual,attempt:0}))).id)
  assert.deepEqual(child.fit.change.attempt,observation)
  assert.deepEqual(child.entries,[])
  assert.deepEqual(child.attempts,[])
  const previous=await store.openProject(parent.id)
  assert.equal(previous.entries.length,1)
  assert.equal(previous.attempts.length,2)
})
