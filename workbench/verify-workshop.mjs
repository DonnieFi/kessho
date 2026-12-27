// One genuine Vortex slice with entirely synthetic workshop and outcome data.
// Use a disposable private project directory and never access any machine.
import assert from 'node:assert/strict'
import {mkdtempDisposableSync} from 'node:fs'
import {readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {session} from './bridge.mjs'
import {desktop,digest} from './studio.mjs'
import {verifiedInputs} from './presets.mjs'
import {initialPlan} from './ui/plan.js'
import {reference} from './ui/mapping.js'
import {captureMachine,machineFields} from './ui/machine-history.js'
import {observationTimes,compareAttempt,timingCandidate} from './ui/attempt-analysis.js'
import {workshopFixture} from './test/fleet-samples.mjs'
import {run,replace} from './test/machine-samples.mjs'
import {empty,manual,pause,photo,reading,spoolRow} from './test/measurement-samples.mjs'

if (process.argv.length!==2) throw Error('Usage: node workbench/verify-workshop.mjs')
const mesh=await readFile(new URL('../build/vortex42/Vortex-42-side.stl',import.meta.url))
const sourceSha256=digest(mesh)
assert.equal(sourceSha256,'5824ad3ff8addfb329e4056888832a74ba557e6b93316856f9a75e9d5d8b34c9')
using tmp=mkdtempDisposableSync('build/workshop-trial-')
const directory=tmp.path
const setup={sourceSha256,data:mesh.toString('base64'),plan:{...initialPlan(),rotation:[90,0,0]},
  target:'elegoo-cc2',edition:null}
const project={...setup,name:'Vortex',modelName:'Vortex.stl',branch:'Private trial',attempts:[],failures:[]}
const app=desktop({slicers:true},directory)
let saved,receiptSha256,sha256,transferSha256,posedSha256,forecast
try {
  const result=await app.actions.slicePlate(setup)
  const {link}=result
  sha256=digest(Buffer.from(result.bytes,'base64'))
  assert.equal(result.sha256,sha256)
  assert.equal(result.native,true)
  await session(directory,{processDetails:true}).analyze({inputs:[result.bytes],profiles:[{slicer:'elegoo',printer:'cc2'}]},
    ({wire,report:{jobs}})=>{
      const [job]=jobs
      assert.deepEqual([jobs.length,job.sha256,job.state,job.declared_s,job.declared_micro_g],
        [1,sha256,'partial',1130,6070000])
      forecast={basis:'slicer-declared',status:job.state,declaredS:job.declared_s,declaredMicroG:job.declared_micro_g}
      const [transfer]=app.linkedEvidence([link],[sha256],jobs,wire).items
      assert.equal(transfer.sourceSha256,sourceSha256)
      assert.equal(transfer.adapter.target,setup.target)
      posedSha256=transfer.posedSha256
      transferSha256=digest(JSON.stringify(transfer))
      receiptSha256=digest(wire)
    })
  saved=await app.actions.saveProject({...project,parent:null,entries:[{link,number:1}]})
} finally {app.dispose()}

const slice={project:saved.id,number:1,sha256,receiptSha256}
function checkSource(doc) {
  assert.equal(doc.sourceSha256,sourceSha256)
  assert.equal(doc.entries.length,1)
  const [entry]=doc.entries
  assert.deepEqual([entry.number,entry.sha256,entry.receiptSha256,entry.target,entry.native,entry.plan],
    [1,sha256,receiptSha256,setup.target,true,setup.plan])
  const {declaredSeconds,declaredGrams,status}=entry.facts
  assert.deepEqual([declaredSeconds,declaredGrams,status],[forecast.declaredS,forecast.declaredMicroG/1e6,forecast.status])
  assert.deepEqual([entry.settings.filamentType,entry.settings.filamentDiameter,entry.settings.nozzleDiameter],
    ['PLA',1.75,0.4])
}

// Independent allow-list for the entire summary. No project, hardware,
// inventory, image, event notes or owner-entered strings belong here.
function expectedSummary(completed) {
  const {basis,status,declaredS,declaredMicroG}=forecast
  const activeS=completed?1180:null,activeUncertaintyS=completed?3:null
  const reason='Synthetic rehearsal'
  return {schema:'kessho.observation-report/1',disclosure:'summary',kind:'synthetic',
    outcome:completed?'Completed':'Failed',forecast:{basis,status},failurePhase:completed?null:'printing',
    planned:1,good:completed?1:0,comparison:{
      time:{declaredS,activeS,uncertaintyS:activeUncertaintyS,reason,differenceS:null},
      mass:{declaredMicroG,usedMg:completed?6200:null,uncertaintyMg:completed?200:null,reason,differenceMicroG:null}},
    clock:{source:'manual',scope:completed?'matched':'unknown',pauseState:completed?'all':'unknown',
      elapsedS:completed?1200:300,uncertaintyS:1,pausedS:completed?20:null,activeS,activeUncertaintyS,
      stoppedAtS:completed?1200:290,intervals:completed?
        [{phase:'pause',fromS:50,toS:70,uncertaintyS:2}]:[{phase:'abort',fromS:290,toS:null,uncertaintyS:null}]},
    coverage:completed?'matched':'unknown',spools:completed?
      [{source:'manual',scope:'job',resolutionMg:100,amountMg:6200,uncertaintyMg:200,reason:null}]:[],
    waste:[],dimensions:[]}
}

const review=desktop({},directory)
const api=review.actions
const {printer,spool,map,route,hold}=workshopFixture(api)
const add=(r,event)=>api.saveMachineEvent({id:r.id,base:r.revision,event})
const why=p=>[...p.warnings,...p.conflicts,...p.rows.flatMap(r=>[...r.warnings,...r.conflicts])].join(' ')
let final,original,retired,bench
try {
  const doc=await api.openProject(saved.id)
  checkSource(doc)
  // The UI only exposes whether native inputs exist. Use the initial
  // project's verified private manifest to pin their identity independently
  // of the two observations that will be saved later.
  const root=join(directory,'.kessho-projects')
  const {entries:[source]}=JSON.parse(await readFile(join(root,saved.id+'.json'),'utf8'))
  const {nativeSha256,transfer}=source
  assert.match(nativeSha256,/^[0-9a-f]{64}$/)
  assert.equal(digest(JSON.stringify(transfer)),transferSha256)
  const native=await readFile(join(root,nativeSha256+'.blob'))
  assert.equal(digest(native),nativeSha256)
  verifiedInputs(JSON.parse(native),transfer.adapter,setup.plan)
  assert.deepEqual((await api.mappingSlices(saved.id)).map(r=>r.slice),[slice])
  const check=()=>api.checkFleet({slice,plates:1,unitsPerPlate:1})
  const base=await printer('Private bench')
  bench=await add(base,run)
  const {plan}=await api.openMapping({slice,device:reference(bench)})
  const [channel]=plan.tools
  assert.deepEqual([plan.sourceSha256,plan.posedSha256,plan.printer,plan.tools.length],
    [sourceSha256,posedSha256,'cc2',1])
  assert.deepEqual([channel.tool,channel.basis,channel.material,channel.diameterMm,channel.demandMg],
    [0,'declared','PLA',1.75,6070])
  const hex=channel.colour?.slice(1,7)??'F2754E'
  const balance={amountMg:15000,uncertaintyMg:500}
  const stock=await spool('Private PLA',{hex,lot:'Private lot'},balance)
  const wrong=await spool('Private PETG',{hex,lot:'Other lot',material:'PETG'},balance)
  const {token}=await api.openMapping({slice,device:reference(bench)})
  const {result}=await api.reviewMapping({token,rows:[route(wrong)],marginMg:2500})
  assert.deepEqual([result.state,result.rows[0].requiredMg,result.rows[0].availableMg],['conflict',8570,14500])
  assert.match(why(result),/Wrong material/)
  // Discard this conflicting review without saving a mapping.
  const initial=await map(slice,bench,[route(stock)],2500)
  const single=await check()
  assert.equal(single.printers.length,1)
  const [one]=single.printers
  function eligible(p,record) {
    assert.deepEqual(reference(p),reference(bench))
    assert.deepEqual([p.handoff,p.state,p.fit.state,p.mapping.state,p.rows.length],
      ['file-export-only','eligible','clear','matched',1])
    const [r]=p.rows
    assert.deepEqual([r.tool,r.feed,r.spool,r.confirmed],[0,'tray-1',reference(record),true])
    assert.deepEqual([r.requiredMg,r.availableMg,r.headroomMg,r.competing],[8570,14500,5930,false])
  }
  eligible(one,stock)
  assert.deepEqual(reference(one.mapping),reference(initial))
  assert.equal(single.seconds,forecast.declaredS)
  console.log('One eligible CC2 · clear model bounds · 1,130 s declared · PLA 6.070 g + 2.500 g · 5.930 g left')

  const second=await printer('Private bench')
  assert.notEqual(bench.id,second.id)
  const old=await spool('Private older lot',{hex,lot:'Old',placement:'external'},{stale:true})
  await map(slice,second,[route(old,0,'external')],2500)
  const third=await printer('Different printer','p1s',{buildMm:[256,256,250]})
  const mixed=await check()
  assert.equal(mixed.printers.length,3)
  eligible(mixed.printers.find(p=>p.id===bench.id),stock)
  const alternate=mixed.printers.find(p=>p.id===second.id)
  assert.equal(alternate.name,one.name)
  assert.equal(alternate.state,'unverified')
  const [external]=alternate.rows
  assert.deepEqual([external.feed,external.spool,external.stock.stale,external.stock.remainingMg,external.availableMg],
    ['external',reference(old),true,10000,null])
  assert.match(why(alternate),/Balance is stale/)
  const incompatible=mixed.printers.find(p=>p.id===third.id)
  assert.equal(incompatible.state,'incompatible')
  assert.match(why(incompatible),/model differs/i)
  assert.ok(mixed.printers.every(p=>p.handoff==='file-export-only'))
  console.log('Three records · same-name CC2 distinct · stale external balance withheld · P1S excluded')

  const snapshot=captureMachine(await api.deviceHistory(bench.id))
  assert.equal(snapshot.run.revision,bench.revision)
  const entries=doc.entries.map(({link,number})=>({link,number}))
  let parent=saved.id
  const attempts=[]
  const inventory=await api.listSpools()
  for (const completed of [true,false]) {
    const outcome=completed?'Completed':'Failed'
    const note=completed?'Private success':'Private stopped during printing'
    const at=new Date().toISOString()
    const a={...manual,...machineFields(snapshot),at,outcome,note,workshop:snapshot,
      sha256:slice.sha256,receiptSha256}
    const clock={source:'manual',method:'Rehearsal',scope:completed?'matched':'unknown',
      started:null,finished:null,durationS:completed?1200:300,uncertaintyS:1,
      pauseState:completed?'all':'unknown',intervals:completed?[pause]:
        [{phase:'abort',fromS:290,toS:null,uncertaintyS:null,note:'Private stop'}]}
    const input={...empty,kind:'synthetic',failurePhase:completed?null:'printing',
      planned:1,good:completed?1:0,clock,coverage:completed?'matched':'unknown',
      spools:completed?[{...spoolRow,ref:reference(stock),reading:{...reading,beforeMg:195000,afterMg:188800}}]:[]}
    const args={...project,parent,attempts:[a,...attempts],entries,
      observation:{index:0,existing:false,...entries[0],input,photo:completed?photo:null}}
    const result=await api.saveProject(args)
    parent=result.id
    const {attempt}=result.observed
    attempts.unshift(attempt)
    const {measurement:m}=attempt
    assert.deepEqual(m.forecast,forecast)
    assert.deepEqual(m.scenario,{number:1,sourceSha256,posedSha256,plan:setup.plan,sha256,receiptSha256,
      target:setup.target,model:'cc2',nozzleMm:0.4,material:'PLA',transferSha256,nativeSha256,edition:null})
    assert.deepEqual(m.device,{...reference(bench),calibration:bench.revision,recipe:null})
    assert.deepEqual(attempt.workshop,snapshot)
    assert.deepEqual(m.spools,completed?[{ref:reference(stock),name:'Private PLA',lot:'Private lot',material:'PLA',
      reading:{...reading,tareMg:180000,resolutionMg:100,uncertaintyMg:100,beforeMg:195000,afterMg:188800}}]:[])
    const expected=expectedSummary(completed)
    assert.equal(m.coverage,expected.coverage)
    const candidate=timingCandidate(attempt)
    assert.equal(candidate.sample,null)
    assert.ok(candidate.reasons.includes('Synthetic rehearsal'))
    const {elapsedS,activeS}=observationTimes(attempt)
    const {time,mass}=compareAttempt(attempt)
    assert.deepEqual({time,mass},expected.comparison)
    assert.deepEqual([elapsedS,activeS],[expected.clock.elapsedS,expected.clock.activeS])
    // Retry within the newly signed history, including an altered note.
    // Resubmitting the previous parent could instead create a sibling branch.
    const history=await api.listProjects()
    for (const row of [a,{...a,note:'Private retry'}])
      await assert.rejects(api.saveProject({...args,parent,attempts:[row,...attempts]}))
    assert.deepEqual(await api.listProjects(),history)
    console.log('Synthetic',outcome,'· elapsed seconds',elapsedS,'· active seconds',activeS??'unknown',
      '· used mg',mass.usedMg??'unknown')
  }
  assert.deepEqual(attempts[0].measurement.scenario,attempts[1].measurement.scenario)
  final=parent
  original=structuredClone(attempts)
  const current=async()=>(await check()).printers.find(p=>p.id===bench.id)
  await map(slice,bench,[route(stock,0,'tray-2')],2500)
  const changed=await current()
  assert.equal(changed.rows[0].feed,'tray-2')
  assert.equal(changed.state,'unverified')
  assert.match(why(changed),/Manual remap from Tray 1 to Tray 2/)
  // Returning to tray 1 is also a remap. Reconfirm that exact assignment
  // before varying only the reservation.
  await map(slice,bench,[route(stock)],2500)
  await map(slice,bench,[route(stock)],2500)
  eligible(await current(),stock)
  assert.deepEqual(await api.listSpools(),inventory)

  const holdId='private-other-job'
  const held=await hold(stock,holdId,7500)
  const contested=await current()
  assert.equal(contested.state,'unverified')
  assert.deepEqual(contested.rows[0].newerHolds,{revision:held.revision,reservedMg:7500})
  assert.deepEqual([contested.rows[0].competing,contested.rows[0].availableMg],[true,null])
  assert.match(why(contested),/Spool revision changed/)
  await map(slice,bench,[route(held)],2500)
  const shortage=await current()
  const [line]=shortage.rows
  assert.equal(shortage.state,'incompatible')
  assert.deepEqual([line.spool,line.competing,line.requiredMg,line.availableMg,line.headroomMg],
    [reference(held),true,8570,7000,-1570])
  console.log('Tray remap flagged · new hold invalidated the old review · reviewed shortage 1.570 g')

  // Release the hold and prove eligibility before changing only the nozzle.
  const released=await api.saveSpool({id:held.id,base:held.revision,value:{type:'release',holdId}})
  await map(slice,bench,[route(released)],2500)
  eligible(await current(),released)
  retired=await add(bench,replace)
  assert.notEqual(retired.revision,bench.revision)
  assert.equal(retired.value.nozzleMm,bench.value.nozzleMm)
  const stale=await current()
  assert.equal(stale.state,'unverified')
  assert.match(why(stale),/Printer revision changed/)
  const [after]=stale.rows
  assert.deepEqual([after.spool,after.stock.availableMg,after.competing,after.availableMg],
    [reference(released),14500,false,null])
  console.log('Hold released · eligible again · same-size nozzle replacement invalidated the feed review')
} finally {review.dispose()}

const restart=desktop({},directory)
try {
  const actions=restart.actions
  const doc=await actions.openProject(final)
  checkSource(doc)
  assert.deepEqual(doc.attempts,original)
  assert.deepEqual(doc.attempts.map(a=>[a.outcome,a.note]),
    [['Failed','Private stopped during printing'],['Completed','Private success']])
  assert.notEqual(doc.attempts[0].measurement.id,doc.attempts[1].measurement.id)
  const device=captureMachine(await actions.deviceHistory(retired.id))
  assert.equal(device.run,null)
  const reports=new Set()
  for (const a of doc.attempts) {
    assert.equal(a.workshop.run.revision,bench.revision)
    const ref={project:final,id:a.measurement.id}
    const completed=a.outcome==='Completed'
    if (completed) assert.equal((await actions.readObservationPhoto(ref)).pixels,photo.pixels)
    else assert.equal(a.measurement.photo,null)
    const {name}=await actions.exportObservation({...ref,notes:false})
    reports.add(name)
    const file=join(directory,name)
    assert.equal((await stat(file)).mode&0o777,0o600)
    const raw=await readFile(file,'utf8')
    const report=JSON.parse(raw)
    // Do not log potentially sensitive text on failure. Reject even hidden
    // duplicate keys or bytes outside the reviewed JSON object.
    assert.ok(isDeepStrictEqual(report,expectedSummary(completed)),'Unexpected observation summary')
    assert.ok(raw===JSON.stringify(report,null,2)+'\n','Unexpected summary bytes')
    const replay=await actions.readAttemptReplay(ref)
    assert.deepEqual([replay.id,replay.sha256,replay.receiptSha256,replay.transferSha256],
      [ref.id,sha256,receiptSha256,transferSha256])
  }
  assert.equal(reports.size,2)
  const first=await actions.openProject(saved.id)
  checkSource(first)
  assert.equal(first.attempts.length,0)
  console.log('Calibration retired · original forecast preserved · two redacted summaries verified · no accuracy claim')
} finally {restart.dispose()}
