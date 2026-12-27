// Opt-in offline evidence. Reuse A's accepted bytes across both Vortex
// studies and keep the declined or unverified variants out of the collection.
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {session} from './bridge.mjs'
import {desktop,digest} from './studio.mjs'
import {parseSTL,writeSTL} from './ui/mesh.js'
import {initialPlan} from './ui/plan.js'
import {variants,defaultObjectives,defaultAppraisal} from './ui/frontier-plan.js'

const args=process.argv.slice(2)
if (!(args[0]==='--badge'&&args[1]&&args.length===2||args[0]==='--native'&&args.length===1||
    args[0]==='--badge'&&args[1]&&args.length===3&&args[2]==='--native'))
  throw Error('usage: node workbench/verify-frontier.mjs --badge DIR [--native] or --native')
const directory=await mkdtemp(join(tmpdir(),'kessho-frontier-'))
const side=(setting,copies=1)=>({setting,copies,good:copies,labour_min:null})
const plan=(factor,a,b)=>({factor,a,b,output:'assumed',controls:'reviewed',compatible_flush:false})
const near=(value,expected)=>assert.ok(value!==null&&Math.abs(value-expected)<1e-9)

async function compare(api,priority,extra={},reviews=[]) {
  const pinned=api.frontier.list()
  const assumptions=variants(pinned).map((v,i)=>({...v,...defaultAppraisal(),...reviews[i]}))
  const {result}=await api.frontier.compare({studies:pinned.map(s=>s.sha256),
    settings:{...defaultObjectives(),priority,...extra},assumptions})
  assert.ok(result.rows.every((r,i)=>r.sha256===assumptions[i].sha256))
  return result
}

async function badge(path) {
  const files=await Promise.all(['A','B'].map(k=>readFile(join(path,k,'out/plate_1.gcode'))))
  assert.deepEqual(files.map(digest),['9a8415eff967c2cc62ccbcf3b3bc87981b58fdab64a480f9f3e82f55ef3167b4',
    '8bebb31f3156c7980cb251345070fb2203ea892ce971e1d169cf256746bf01b0'])
  const viewer=session(directory,{withInsights:true})
  const {token}=await viewer.analyze({inputs:files.map(b=>b.toString('base64')),rate:'20'},({token})=>({token}))
  const {record,sha256}=await viewer.scenario({token,plan:plan('pose',side('flat'),side('edge'))})
  assert.equal(record.receiptSha256,'fbad26775a31e8f893a2305a266fac27e49dd32d028e9c21cd9320a2b896c7ef')
  const studies=viewer.frontier.pin({token,sha256})
  const result=await compare(viewer,'cost')
  assert.equal(result.choice,0)
  assert.deepEqual(result.rows.map(r=>r.frontier),[true,false])
  near(result.rows[1].cost_cad-result.rows[0].cost_cad,.05000141273307)
  assert.equal((await compare(viewer,'removal')).choice,null)
  assert.equal((await compare(viewer,'time',{require_appearance:true})).choice,null)
  const line=viewer.frontier.source({...variants(studies)[1],line:8644})
  assert.match(line.lines.find(r=>r.number===8644).text,/M6211/)
  console.log('Badge · original receipt preserved · cost A · removal unknown · required appearance unchecked · traced B L8644.')
}

async function vortex() {
  const raw=await readFile(new URL('../build/vortex42/Vortex-42-side.stl',import.meta.url))
  assert.equal(digest(raw),'5824ad3ff8addfb329e4056888832a74ba557e6b93316856f9a75e9d5d8b34c9')
  const mesh=parseSTL(raw)
  const copies=new Float32Array(2*mesh.length)
  for (const [n,x] of [-25,25].entries()) for (let i=0;i<mesh.length;i++)
    copies[n*mesh.length+i]=mesh[i]+(i%3===0?x:0)
  const app=desktop({slicers:true},directory)
  const viewer=session(directory,{processDetails:true,withInsights:true})
  const slice=(model,x)=>app.actions.slicePlate({target:'elegoo-cc2',sourceSha256:digest(model),
    data:model.toString('base64'),plan:{...initialPlan(),rotation:[x,0,0]}})
  const poses=['d25244a298a4ea9b8064aca6ed9208f08a3a1c03613a4671f542b06e8aa86d7a',
    'f74b683072f8028808721104989803701fc73ca0b97675d20400e42784b42c8d',
    '575895211f91e1200093fc03acf73fd7070f4847ceddb853037d45a0c0f420ed']
  try {
    const a=await slice(raw,90)
    for (const i of [1,2]) {
      const b=i===1?await slice(Buffer.from(writeSTL(copies)),90):await slice(raw,270)
      const pair=[a,b]
      const latest=await viewer.analyze({inputs:pair.map(s=>s.bytes),rate:'20'},({token,wire,report:{jobs}})=>({
        token,receipt:digest(wire),...app.linkedEvidence(pair.map(s=>s.link),pair.map(s=>s.sha256),jobs,wire)
      }))
      assert.deepEqual(latest.items.map(t=>t.posedSha256),[poses[0],poses[i]])
      assert.deepEqual(latest.items[0].adapter.slicer,latest.items[1].adapter.slicer)
      assert.deepEqual(latest.items[0].adapter.settings,latest.items[1].adapter.settings)
      assert.deepEqual(latest.items.map(t=>t.adapter.placement.checkedTriangleCorners),[18030,i===1?36060:18030])
      for (const {adapter} of latest.items) {
        assert.equal(adapter.preset.sha256,'a3d5dabd510ecc2982618f6ed5ba9e0a068bc5a0271f3b38f72bd6e0cc651f82')
        assert.equal(adapter.effective.sha256,'5e5d8182d6302458b2f0eeaba1f720a391b1e2d0d108f1ff1fd8fdb5cef51a53')
      }
      const review=i===1?plan('batch',side('copies'),side('copies',2)):plan('pose',side('flat'),side('inverted'))
      const {record,sha256}=await viewer.scenario({token:latest.token,plan:review},latest)
      assert.deepEqual(record.evidence.notes,[])
      assert.deepEqual(record.report.limits,[])
      assert.equal(record.receiptSha256,latest.receipt)
      assert.ok(record.report.jobs.every(j=>j.state==='partial'&&j.layers===46&&j.quality==='unknown'))
      viewer.frontier.pin({token:latest.token,sha256})
    }
    const result=await compare(viewer,'time')
    assert.equal(result.choice,1)
    assert.deepEqual(result.rows.map(r=>r.time_s),[1130,1066,1086])
    assert.deepEqual(result.rows.map(r=>r.material_g),[6.07,5.81,5.93])
    assert.deepEqual(result.rows.map(r=>r.frontier),[false,true,true])
    assert.deepEqual(result.rows[0].dominated_by,[1,2])
    assert.deepEqual(result.rows[2].lower_on,['cost'])
    assert.ok(result.rows.every(r=>r.removal_min===null))
    assert.equal((await compare(viewer,'material')).choice,1)
    const cost=await compare(viewer,'cost')
    assert.equal(cost.choice,2)
    near(cost.rows[1].cost_cad,.111686413324734)
    near(cost.rows[2].cost_cad,.109677530621543)
    const charged=await compare(viewer,'cost',{machine_cad_h:1,power_w:120,electricity_cad_kwh:.15})
    assert.equal(charged.choice,1)
    for (const r of charged.rows) {
      near(r.energy_kwh,r.time_s*.12/3600)
      near(r.machine_cad,r.time_s/3600)
      near(r.energy_cad,r.energy_kwh*.15)
      near(r.cost_cad,r.filament_cad+r.time_s*1.018/3600)
    }
    const constrained=await compare(viewer,'cost',{require_appearance:true},
      [{appearance:'meets'},{appearance:'meets'},{appearance:'fails'}])
    assert.equal(constrained.choice,1)
    assert.equal(constrained.rows[2].rank,null)
    const sources=viewer.frontier.list()
    for (const r of result.rows) {
      const j=sources[r.study].record.report.jobs[r.side]
      const frame=viewer.frontier.source({...variants(sources)[r.index],line:j.time_line})
      assert.match(frame.lines.find(v=>v.number===j.time_line).text,/estimated printing time/)
    }
    console.log('Vortex · frontier B and C · declared time and grams B · explicit cost C · with machine and energy B.')
    console.log('CAD per assumed good unit',charged.rows.map(r=>r.cost_cad.toFixed(6)))
    console.log('Fresh export SHA-256',...result.rows.map(r=>r.sha256))
  } finally {app.dispose()}
}
try {
  if (args[0]==='--badge') await badge(args[1])
  if (args.at(-1)==='--native') await vortex()
  assert.deepEqual(await readdir(directory),[])
} finally {await rm(directory,{recursive:true,force:true})}
