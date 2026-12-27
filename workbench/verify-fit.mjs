// Optional local integration check. The two meshes and all readings are
// synthetic. Only the pinned slicer and the native Blood reader make exports.
import assert from 'node:assert/strict'
import {mkdtempDisposableSync} from 'node:fs'
import {desktop} from './studio.mjs'
import {initialPlan} from './ui/plan.js'

using folder=mkdtempDisposableSync('build/fit-check-')
const app=desktop({slicers:true},folder.path)
const host=app.actions
// Match the narrow Studio request. Saved revision metadata stays in the library.
const slice=({sourceSha256,data,plan,target,edition})=>
  host.sliceMatrixRow({sourceSha256,data,plan,target,edition})
const base={name:'Verification',branch:'Main',parent:null,plan:initialPlan(),
  presets:[],edition:null,target:'elegoo-cc2'}
try {
  const start=await host.saveProject({...base,fitAction:{kind:'start',widthUm:10000}})
  const initial=await host.openProject(start.id)
  const a=await slice(initial)
  const saved=await host.saveProject({...initial,parent:start.id,entries:[{link:a.link,number:1}]})
  const prior=await host.openProject(saved.id)
  const reading={source:'synthetic',sample:null,method:null,attempt:null,
    slotUm:9800,tabUm:9900,targetUm:200,uncertaintyUm:20}
  const revision=await host.saveProject({...base,parent:prior.id,fitAction:{kind:'accept',
    widthUm:10300,base:prior.id,fromSha256:prior.sourceSha256,reading}})
  const revised=await host.openProject(revision.id)
  assert.equal(revised.entries.length,0)
  const b=await slice(revised)
  assert.deepEqual(a.settings,b.settings)
  assert.notEqual(a.sourceSha256,b.sourceSha256)
  assert.notEqual(a.posedSha256,b.posedSha256)
  assert.notEqual(a.sha256,b.sha256)
  assert.notEqual(a.receiptSha256,b.receiptSha256)
  const [original]=(await host.openProject(prior.id)).entries
  assert.equal(original.sha256,a.sha256)
  assert.equal(original.receiptSha256,a.receiptSha256)
  for (const row of [a,b]) {
    assert.equal(row.facts.layerCount,20)
    console.log(row.target,row.sourceSha256.slice(0,12),row.facts.layerCount+' layers',
      Buffer.from(row.bytes,'base64').length+' G-code bytes')
  }
} finally {app.dispose()}
