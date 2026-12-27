// Offline acceptance. Generate both volumes locally with experiments/cc2/mesh.sh.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempDisposableSync} from 'node:fs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {desktop,digest,materialize} from './studio.mjs'
import {session} from './bridge.mjs'
import {initialPlan} from './ui/plan.js'
import {blankDevice} from './ui/devices.js'
import {reference} from './ui/mapping.js'
import {verifyReopen} from './test/reopen-check.mjs'

const target='elegoo-cc2'
const script=name=>fileURLToPath(new URL('./test/'+name,import.meta.url))
const [meshes]=process.argv.slice(2)
if (!meshes||process.argv.length!==3) throw Error('Usage: node workbench/verify-painted.mjs BADGE_MESH_DIRECTORY')
const raw=execFileSync('/usr/bin/python3',['-IB',script('badge-source.py'),meshes])
using tmp=mkdtempDisposableSync('build/paint-review-')
const app=desktop({slicers:true},tmp.path),host=app.actions
const hashes=[],ids=[]
try {
  const imported=await host.inspectDesign({data:raw.toString('base64'),format:'3mf'})
  host.useDesign({token:imported.token,accept:true})
  const {sourceSha256,data,token:design}=imported
  for (const [index,angle] of [0,90].entries()) {
    const plan={...initialPlan(),rotation:[angle,0,0]}
    const input={sourceSha256,data,plan,target,edition:null,design}
    const save={...input,name:'Badge',modelName:'Badge.3mf',parent:ids[0]??null,
      branch:angle?'Edge':'Face',entries:[],failures:[],attempts:[]}
    const {id:revision}=await host.saveProject(save)
    const request={revision,input,swap:Boolean(index)}
    const stale=await host.reviewPainted(request)
    await assert.rejects(host.slicePainted({...request,token:stale.token,swap:!request.swap}),/changed/)
    await assert.rejects(host.slicePainted({...request,token:stale.token}),/review/)
    await assert.rejects(host.reviewPainted({...request,input:{...input,plan:{...plan,infill:30}}}),/Save/)
    const {token,review}=await host.reviewPainted(request)
    assert.equal(review.originalSha256,digest(raw))
    assert.deepEqual(review.parts.map(p=>p.logical),index?[1,0]:[0,1])
    const run=await host.slicePainted({...request,token})
    assert.deepEqual(run.handoff,review)
    const {link,sha256,projectSha256}=run
    await assert.rejects(host.exportProject({link,sha256:projectSha256}),/Stale/)
    const viewer=session(tmp.path,{processDetails:true})
    const {json}=await viewer.analyze({inputs:[run.bytes],profiles:[{slicer:'elegoo',printer:'cc2'}]})
    const {jobs}=JSON.parse(json)
    assert.equal(jobs[0].sha256,sha256)
    assert.equal(jobs[0].changes,index?40:1)
    assert.equal(jobs[0].layers.length,index?80:16)
    const {items:[transfer]}=app.linkedEvidence([link],[sha256],jobs,Buffer.from(json))
    assert.equal(transfer.adapter.placement.checkedTriangleCorners,972)
    const exported=await host.exportProject({link,sha256:projectSha256})
    const bundle=await readFile(join(tmp.path,exported.name))
    assert.equal(digest(bundle),projectSha256)
    const mesh=join(tmp.path,'posed-'+index+'.stl')
    await writeFile(mesh,materialize(input).bytes)
    execFileSync('/usr/bin/python3',['-IB',script('verify-volumes.py'),join(tmp.path,exported.name),mesh],
      {input:JSON.stringify(transfer.adapter.paint)})
    const saved=await host.saveProject({...save,parent:revision,entries:[{number:index+1,link}]})
    const fresh=desktop({slicers:true},tmp.path)
    try {
      const doc=await fresh.actions.openProject(saved.id)
      const [restored]=doc.entries
      const device=await fresh.actions.saveDevice({id:null,base:null,value:{...blankDevice(),
        name:'Rehearsal CC2',firmware:'Fixture',nozzleMm:.4,feeder:'canvas',trays:['loaded','loaded','empty',null]}})
      const [{slice}]=await fresh.actions.mappingSlices(saved.id)
      const mapping=()=>fresh.actions.openMapping({slice,device:reference(device)})
      const mapped=await mapping()
      assert.equal(mapped.plan.tools.length,2)
      for (const part of review.parts) {
        const actual=mapped.plan.tools.find(t=>t.tool===part.logical)
        assert.equal(actual.colour,part.assigned)
        assert.deepEqual(actual.parts,[{name:String(part.source),source:part.colour,assigned:part.assigned,triangles:part.triangles}])
      }
      assert.equal(restored.stale,false)
      assert.equal(restored.archived,true)
      assert.deepEqual(restored.handoff,review)
      assert.equal(restored.projectSha256,projectSha256)
      assert.equal(restored.receiptSha256,digest(Buffer.from(json)))
      assert.equal(await fresh.actions.readProjectSlice(restored.link),run.bytes)
      await assert.rejects(fresh.actions.exportProject({link:restored.link,sha256:projectSha256}),/Stale/)
      const locate=id=>join(tmp.path,'.kessho-projects',id+'.blob')
      for (const hash of [projectSha256,review.sceneSha256,review.originalSha256,sha256]) {
        const original=await readFile(locate(hash))
        const changed=Buffer.from(original)
        changed[changed.length-1]^=1
        await writeFile(locate(hash),changed)
        await assert.rejects(fresh.actions.openProject(saved.id),/Project unavailable/)
        await assert.rejects(mapping())
        await assert.rejects(fresh.actions.readProjectSlice(restored.link),/Project unavailable/)
        await writeFile(locate(hash),original)
      }
      assert.equal(await fresh.actions.readProjectSlice(restored.link),run.bytes)
    } finally {fresh.dispose()}
    hashes.push(sha256)
    ids.push(saved.id)
    console.log(save.branch,review.boundsMm,review.parts.map(p=>p.assigned),jobs[0].layers.length,
      'layers',jobs[0].changes,'changes · checked 972 corners and restart',sha256.slice(0,12))
  }
  assert.notEqual(hashes[0],hashes[1])
} finally {app.dispose()}
await verifyReopen(tmp.path,ids)
