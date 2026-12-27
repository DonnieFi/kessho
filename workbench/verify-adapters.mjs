// Listing the reviewed routes needs no installer, slicer, browser or device.
// Only --native may invoke a slicer, on the known local reference geometry.
import assert from 'node:assert/strict'
import {constants} from 'node:fs'
import {mkdtemp,open,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {adapters,printerNames} from './ui/adapters.js'

async function native() {
  const {targets,checkInstallation}=await import('./external.mjs')
  const {desktop,digest,materialize}=await import('./studio.mjs')
  const {initialPlan}=await import('./ui/plan.js')
  const {session}=await import('./bridge.mjs')
  await checkInstallation()
  const path=new URL('../build/vortex42/Vortex-42-side.stl',import.meta.url)
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  const source=Buffer.alloc(300584)
  try {
    const stat=await file.stat()
    assert.ok(stat.isFile()&&stat.size===source.length)
    assert.equal((await file.read(source)).bytesRead,source.length)
  } finally {await file.close()}
  const sourceSha256=digest(source)
  assert.equal(sourceSha256,'5824ad3ff8addfb329e4056888832a74ba557e6b93316856f9a75e9d5d8b34c9')
  const plan={...initialPlan(),rotation:[90,0,0]}
  const input={data:source.toString('base64'),sourceSha256,plan}
  const {boundsMm,posedSha256}=materialize(input).manifest
  assert.deepEqual(boundsMm,[42,42,9.2])
  const directory=await mkdtemp(join(tmpdir(),'kessho-adapter-'))
  async function pair(printer) {
    const app=desktop({slicers:true},directory)
    try {
      const engines=targets.filter(t=>t.printer===printer)
      assert.equal(engines.length,2)
      const sliced=[]
      for (const t of engines) sliced.push(await app.actions.slicePlate({...input,target:t.id}))
      const viewer=session(directory,{processDetails:true})
      const result=await viewer.analyze({inputs:sliced.map(s=>s.bytes),
        profiles:engines.map(({slicer,printer})=>({slicer,printer}))},({wire,report})=>{
        const {jobs,comparison}=report
        const {items,adapterComparison}=app.linkedEvidence(sliced.map(s=>s.link),sliced.map(s=>s.sha256),jobs,wire)
        assert.deepEqual(adapterComparison.scope,{source:true,pose:true,printer:true,requested:true})
        assert.ok(adapterComparison.sides.every(s=>s.profile==='verified'&&s.originals),
          'Install the original profile archives before running this check.')
        assert.equal(adapterComparison.counts.overlays.equal,6)
        assert.ok(adapterComparison.counts.effective.changed>0)
        assert.notEqual(items[0].adapter.slicer.sha256,items[1].adapter.slicer.sha256)
        assert.notEqual(items[0].gcodeSha256,items[1].gcodeSha256)
        const key=printer==='cc2'?'machine_load_filament_time':'seam_gap'
        assert.ok(comparison.different.includes(key))
        const sides=items.map((item,i)=>{
          const {adapter:a}=item,job=jobs[i],t=engines[i]
          assert.equal(item.sourceSha256,sourceSha256)
          assert.equal(item.posedSha256,posedSha256)
          assert.equal(a.input.sha256,posedSha256)
          assert.equal(a.placement.checkedTriangleCorners,18030)
          assert.equal(a.target,t.id)
          assert.equal(a.slicer.version,t.version)
          assert.equal(a.settings.layerHeight,plan.layer)
          assert.equal(a.settings.infillPercent,plan.infill)
          assert.equal(a.settings.support,plan.support)
          assert.equal(a.settings.nozzleDiameter,.4)
          assert.equal(a.settings.filamentType,'PLA')
          assert.equal(a.settings.firstLayerHeight,.2)
          assert.equal(a.settings.bedType,t.bedType)
          assert.equal(a.settings.arcFitting,false)
          assert.equal(a.output.sha256,job.sha256)
          assert.equal(a.project.sha256,sliced[i].projectSha256)
          assert.equal(job.layers.length,46)
          assert.ok(job.declared_s>0&&job.declared_micro_g>0)
          const [fact,...duplicates]=job.facts.filter(f=>f.key===key)
          assert.equal(duplicates.length,0)
          assert.ok(fact.line>0)
          const value=printer==='cc2'?a.settings.loadSeconds:a.settings.seamGap
          assert.equal(fact.value,String(value))
          const line=Buffer.from(sliced[i].bytes,'base64').toString().split(/\r?\n/)[fact.line-1]
          assert.equal(line,'; '+key+' = '+value)
          return {target:t.id,slicer:a.slicer,presetSha256:a.preset.sha256,inputs:a.preset.inputs,
            overrides:a.preset.overrides,effective:a.effective,settings:a.settings,gcode:a.output,project:a.project,
            analysis:job.state,layers:job.layers.length,declaredSeconds:job.declared_s,
            declaredMicrograms:job.declared_micro_g,example:{key,line:fact.line,value}}
        })
        if (printer==='p1s') for (const name of ['changes','advance_nm','estimated_g','priced'])
          assert.equal(comparison[name],null)
        return {printer,sides,adapterComparison,receiptSha256:digest(wire),
          bMinusA:{declaredSeconds:comparison.declared_s,declaredMicrograms:comparison.declared_micro_g}}
      })
      // Save to separate branches. A fresh, independent host must recover
      // the selected pair without relying on either live slice link.
      const choices=[]
      for (const [i,t] of engines.entries()) {
        const {id}=await app.actions.saveProject({...input,target:t.id,edition:null,
          name:'Vortex',modelName:'Vortex.stl',branch:t.id,parent:choices[0]?.revision??null,
          entries:[{number:i+1,link:sliced[i].link}],failures:[],attempts:[]})
        choices.push({revision:id,number:i+1,sha256:sliced[i].sha256})
      }
      const fresh=desktop({slicers:true},directory)
      try {
        const reopened=await fresh.actions.compareRevisions(choices)
        const inputs=[]
        for (const [i,r] of reopened.entries()) {
          assert.ok(r.archived&&!r.stale&&r.native)
          assert.equal(r.target.id,engines[i].id)
          assert.equal(r.scenario.posedSha256,posedSha256)
          assert.equal(r.receiptSha256,result.receiptSha256)
          const bytes=await fresh.actions.readProjectSlice(r.link)
          assert.equal(bytes,sliced[i].bytes)
          inputs.push(bytes)
        }
        await session(directory,{processDetails:true}).analyze({inputs,
          profiles:engines.map(({slicer,printer})=>({slicer,printer}))},({wire,report})=>{
          const {adapterComparison}=fresh.linkedEvidence(reopened.map(s=>s.link),
            report.jobs.map(j=>j.sha256),report.jobs,wire)
          assert.deepEqual(adapterComparison,result.adapterComparison)
          assert.equal(digest(wire),result.receiptSha256)
        })
        return {...result,reopened:true}
      } finally {fresh.dispose()}
    } finally {app.dispose()}
  }
  try {
    return {sourceSha256,posedSha256,boundsMm,plan,pairs:[await pair('cc2'),await pair('p1s')]}
  } finally {await rm(directory,{recursive:true,force:true})}
}

const args=process.argv.slice(2)
if (args.length>1 || args.length===1&&args[0]!=='--native') throw Error('usage: node workbench/verify-adapters.mjs [--native]')
const result={schema:'kessho.adapters/1',printers:printerNames,adapters}
if (args.length) result.reference=await native()
console.log(JSON.stringify(result,null,2))
