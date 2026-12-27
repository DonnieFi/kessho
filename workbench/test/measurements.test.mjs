import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {desktop} from '../studio.mjs'
import {checkedMeasurements,parseReading} from '../ui/measurements.js'
import {compareAttempt,massResult,observedIntervals,observationTimes,recommendationEvidence,timingCandidate} from '../ui/attempt-analysis.js'
import {clock,dimension,empty,pause,photo,reading,scenario,spoolRow,waste} from './measurement-samples.mjs'
import {replace} from './machine-samples.mjs'

const measured=(input,outcome='Completed')=>({outcome,measurement:{...checkedMeasurements(input,outcome),
  forecast:{declaredS:600,declaredMicroG:12500000}}})

test('whole-second boundaries, missing clocks, partial pauses, censored intervals and unsupported precision',()=>{
  for (const raw of ['1.2345','12 mg','kg','-1','0,1','1e9','Infinity',' 2.0.1 ','1.'])
    assert.throws(()=>parseReading(raw,'g'))
  assert.equal(parseReading(' 0.002 ','mm'),2)
  assert.equal(parseReading('','g'),null)
  assert.equal(parseReading('0','count'),0)
  assert.throws(()=>parseReading('1.5','s'))
  assert.throws(()=>parseReading('1','kg'))
  const withClock=(patch,outcome='Completed')=>measured({...empty,failurePhase:outcome==='Completed'?null:'heating',
    clock:{...clock,...patch}},outcome)
  for (const patch of [{started:'2024-02-30T00:00:00Z'},{started:'2024-02-29T01:00:00Z'},
    {started:'2024-02-29T00:00:00'},{finished:'2024-03-31T23:59:59Z'},
    {durationS:100},{durationS:0},{method:null},{source:'live'},{uncertaintyS:-1},{uncertaintyS:1.1},
    {pauseState:'none'},{pauseState:'unknown'},{intervals:[]},{intervals:[pause,pause]},
    {intervals:[pause,{...pause,fromS:55,toS:90}]},{intervals:[{...pause,fromS:100,toS:99}]},
    {intervals:[{...pause,toS:661}]},{intervals:[{...pause,toS:null}]},
    {intervals:[pause,{...pause,phase:'abort'}]},{intervals:Array(49).fill(pause)}])
    assert.throws(()=>withClock(patch))
  const known=withClock({})
  assert.deepEqual(observationTimes(known),{elapsedS:660,pausedS:20,activeS:640,
    uncertaintyS:1,activeUncertaintyS:3,stoppedAtS:660})
  assert.deepEqual(observedIntervals(known).map(i=>[i.phase,i.fromS,i.durationS]),[['heating',0,30],['pause',50,20]])
  assert.equal(observationTimes(withClock({pauseState:'partial'})).activeS,null)
  assert.equal(observationTimes(withClock({finished:null,intervals:[],pauseState:'none'})).elapsedS,null)
  assert.equal(observationTimes(withClock({finished:null,started:null,durationS:100})).activeS,80)
  const aborted=withClock({intervals:[pause,{...pause,phase:'abort',fromS:100,toS:null}]},'Aborted')
  assert.equal(observationTimes(aborted).activeS,80)
  assert.equal(observationTimes(aborted).activeUncertaintyS,null)
  assert.equal(observationTimes(withClock({},'Aborted')).activeS,null)
  assert.equal(observationTimes(measured(empty)).pausedS,null)
  for (const attempt of [withClock({scope:'wall'}),withClock({source:'estimate'}),aborted,withClock({},'Failed'),
    withClock({uncertaintyS:null}),withClock({intervals:[{...pause,uncertaintyS:null}]}),
    measured({...empty,kind:'synthetic',clock})]) {
    assert.equal(compareAttempt(attempt).time.differenceS,null)
    assert.equal(timingCandidate(attempt).sample,null)
  }
})

test('tare, scale step, waste streams, fit dimensions, precision and unknowns stay independent',()=>{
  const check=patch=>checkedMeasurements({...empty,...patch},'Completed')
  const weighed=patch=>check({spools:[{...spoolRow,reading:{...reading,...patch}}]})
  for (const patch of [{resolutionMg:null},{resolutionMg:0},{resolutionMg:1.25},{tareMg:null},{tareMg:-1},
    {afterMg:1000},{afterMg:221111},{beforeMg:222222},{uncertaintyMg:1},{estimateMg:1},
    {beforeMg:100000001},{source:'estimate'},{unit:'oz'},{beforeMg:null,afterMg:null}])
    assert.throws(()=>weighed(patch))
  for (const patch of [{kind:'estimated'},{forecast:{declaredS:0}},{consent:true,kind:'synthetic'},
    {planned:1,good:2},{failurePhase:'printing'},{hypothesis:'\u202e'},{waste:[waste,waste]},
    {waste:[waste,{...waste,stream:'mixed'}]},{waste:[{...waste,reading:{...waste.reading,tareMg:null}}]},
    {waste:[{...waste,reading:{...waste.reading,grossMg:2459}}]},
    {dimensions:[{...dimension,observedUm:10001}]},{dimensions:[{...dimension,uncertaintyUm:0}]},
    {dimensions:[{...dimension,observedUm:null}]},{dimensions:[{...dimension,source:'estimate'}]}])
    assert.throws(()=>check(patch))
  assert.equal(massResult(weighed({afterMg:null}).spools[0].reading).amountMg,null)
  assert.equal(massResult(weighed({afterMg:246000}).spools[0].reading).amountMg,null)
  assert.equal(massResult(weighed({afterMg:245000}).spools[0].reading).amountMg,0)
  assert.equal(massResult(waste.reading).amountMg,1000)
  const estimate=weighed({source:'estimate',estimateMg:2700,beforeMg:null,afterMg:null,tareMg:null,resolutionMg:null})
  assert.equal(massResult(estimate.spools[0].reading).reason,'Owner estimate')
  assert.equal(massResult(weighed({uncertaintyMg:null}).spools[0].reading).uncertaintyMg,null)
  assert.equal(compareAttempt(measured({...empty,coverage:'matched',spools:[spoolRow]})).mass.differenceMicroG,null)
})

test('successful and failed attempts on one original receipt survive restart and later machine and spool changes',async t=>{
  const {actions,base,directory,draft,spool,other,values,attempt,observation,plan,add}=await scenario(t)
  const original=base.entries[0]
  assert.equal(original.facts.declaredSeconds,600)
  assert.equal(original.facts.declaredGrams,12.5)
  const first=await actions.saveProject(draft)
  const complete=first.observed.attempt
  const {measurement:m}=complete
  assert.equal(m.scenario.receiptSha256,original.receiptSha256)
  assert.equal(m.scenario.sha256,original.sha256)
  assert.equal(m.scenario.sourceSha256,base.sourceSha256)
  assert.equal(m.device.revision,plan.revision)
  assert.equal(m.device.calibration,attempt.workshop.run.revision)
  assert.equal(m.spools[0].ref.revision,spool.revision)
  assert.equal(m.spools[0].lot,'Lot-901')
  assert.equal(m.forecast.declaredS,600)
  assert.equal(m.forecast.declaredMicroG,12500000)
  const comparison=compareAttempt(complete)
  assert.equal(comparison.time.differenceS,40)
  assert.equal(comparison.mass.differenceMicroG,500000)
  assert.equal(comparison.mass.uncertaintyMg,200)
  assert.deepEqual(timingCandidate(complete).phases,[{phase:'heating',fromS:0,toS:30,durationS:30,uncertaintyS:2}])
  assert.equal(timingCandidate({...complete,measurement:{...m,consent:false}}).sample,null)
  const local=recommendationEvidence(complete)
  assert.equal(local.dimensions[0].observedUm,10100)
  assert.equal(local.materials[0].lot,'Lot-901')
  assert.equal(local.id,m.id)
  assert.equal(local.hypothesis,undefined)
  local.scenario.plan.scale=2
  assert.equal(m.scenario.plan.scale,1)
  assert.equal(recommendationEvidence({...complete,measurement:{...m,kind:'synthetic'}}),null)
  for (const patch of [{model:'p1s'},{nozzleMm:.6}]) {
    const different={...complete,workshop:{...complete.workshop,...patch}}
    assert.equal(compareAttempt(different).time.differenceS,null)
    assert.equal(compareAttempt(different).mass.differenceMicroG,null)
    assert.equal(timingCandidate(different).sample,null)
  }
  const interrupted={...m,clock:{...m.clock,intervals:[...m.clock.intervals,
    {phase:'printing',fromS:30,toS:650,uncertaintyS:2,note:null}]}}
  assert.deepEqual(timingCandidate({...complete,measurement:interrupted}).phases,timingCandidate(complete).phases)
  const failed={...attempt,outcome:'Failed',note:'Private failure'}
  const input={...values,consent:false,failurePhase:'printing',good:0,
    spools:[{...spoolRow,ref:{id:other.id,revision:other.revision}}]}
  const second=await actions.saveProject({...draft,parent:first.id,attempts:[failed,complete],observation:{...observation,input,photo:null}})
  assert.notEqual(second.observed.attempt.measurement.id,m.id)
  await add(plan,{...replace,diameterMm:.6})
  await actions.saveSpool({id:spool.id,base:spool.revision,value:{type:'edit',catalog:{...spool.spool.catalog,lot:'New lot'}}})
  const reopened=desktop({},directory).actions
  const after=await reopened.openProject(second.id)
  assert.equal(after.attempts.length,2)
  assert.equal(after.attempts[0].measurement.failurePhase,'printing')
  assert.equal(after.attempts[0].measurement.spools[0].lot,'Lot-902')
  assert.deepEqual(after.attempts[1],complete)
  assert.deepEqual(after.entries[0].facts,original.facts)
  assert.deepEqual(after.attempts.map(a=>a.sha256),[original.sha256,original.sha256])
  assert.equal(compareAttempt(after.attempts[0]).time.differenceS,null)
  assert.equal(compareAttempt(after.attempts[0]).mass.differenceMicroG,null)
  assert.equal(compareAttempt(after.attempts[1]).time.differenceS,40)
  const initial=await reopened.openProject(base.id)
  assert.deepEqual(initial.attempts,[])
  assert.deepEqual(initial.entries[0].facts,original.facts)
  assert.equal((await actions.spoolHistory(other.id)).records.length,1)
  assert.equal((await actions.spoolHistory(spool.id)).records.length,2)
})

test('reject forged provenance, mixed spools, duplicate links, bad photos and stale edits',async t=>{
  const {actions,draft,spool,other,attempt,observation,values}=await scenario(t)
  const save=patch=>actions.saveProject({...draft,observation:{...observation,...patch}})
  for (const patch of [{index:1},{link:'unknown'},{existing:true},{number:999},{id:'forged'},
    {input:{...values,declaredS:100}},{input:{...values,spools:[...values.spools,...values.spools]}},
    {input:{...values,spools:[{...values.spools[0],lot:'forged'}]}},
    {input:{...values,spools:[{...spoolRow,ref:{id:other.id,revision:spool.revision}}]}},
    {photo:{...photo,filename:'forged'}},{photo:{...photo,pixels:'AAAAAA=='}},
    {photo:{...photo,width:999}},{photo:{...photo,height:0}},{photo:{...photo,pixels:'a'}}])
    await assert.rejects(save(patch))
  for (const patch of [{sha256:'a'.repeat(64)},{receiptSha256:'a'.repeat(64)},{measurement:{kind:'physical'}}])
    await assert.rejects(actions.saveProject({...draft,attempts:[{...attempt,...patch}]}))
  const first=await save({})
  const prior=first.observed.attempt
  await assert.rejects(actions.saveProject({...draft,parent:first.id,
    attempts:[{...prior,measurement:{...prior.measurement,forecast:{declaredS:5}}}]}))
  await actions.saveSpool({id:spool.id,base:spool.revision,value:{type:'edit',catalog:{...spool.spool.catalog,lot:'Changed'}}})
  await assert.rejects(save({}))
  assert.equal((await actions.listProjects()).length,2)
})

test('a legacy attempt gains readings on a new revision without inventing missing forecasts or duplicating outcomes',async t=>{
  const {actions,saved,attempt}=await scenario(t,false)
  const old=await actions.saveProject({...saved,attempts:[attempt]})
  const action={existing:true,index:0,link:null,number:null,input:empty,photo:null}
  const input={...saved,parent:old.id,attempts:[attempt],observation:action}
  await assert.rejects(actions.saveProject({...input,attempts:[{...attempt,note:'Changed'}]}))
  const attached=await actions.saveProject(input)
  const prior=await actions.openProject(old.id)
  assert.equal(prior.attempts[0].measurement,undefined)
  const updated=await actions.openProject(attached.id)
  assert.equal(updated.attempts.length,1)
  const [result]=updated.attempts
  assert.equal(result.measurement.priorIndex,0)
  assert.equal(result.measurement.base,old.id)
  assert.equal(result.measurement.clock,null)
  assert.equal(result.measurement.forecast.declaredS,null)
  assert.equal(result.measurement.forecast.declaredMicroG,null)
  assert.equal(compareAttempt(result).time.differenceS,null)
  assert.equal(compareAttempt(result).mass.differenceMicroG,null)
  assert.deepEqual(result.workshop,prior.attempts[0].workshop)
  await assert.rejects(actions.saveProject({...input,parent:attached.id,attempts:updated.attempts,
    entries:updated.entries.map(({number,link})=>({number,link}))}))
})

test('offline export omits IDs, owner notes, absolute dates, photo metadata and pixels by default',async t=>{
  const {actions,base,draft,directory}=await scenario(t)
  const saved=await actions.saveProject(draft)
  const {measurement:m}=saved.observed.attempt
  const ref={project:saved.id,id:m.id}
  const output=notes=>actions.exportObservation({...ref,notes})
  for (const patch of [{project:base.id},{id:'x'},{path:'forged'},{notes:'yes'}])
    await assert.rejects(actions.exportObservation({...ref,notes:false,...patch}))
  await assert.rejects(actions.exportMachineAttempt({project:saved.id,index:0,notes:true}))
  const {name}=await output(false)
  const path=join(directory,name)
  const raw=await readFile(path,'utf8')
  assert.equal((await stat(path)).mode&0o777,0o600)
  assert.doesNotMatch(raw,/Private|2024|Lot-|photo|#|"PLA"|firmware|[a-f0-9]{18}|\.stl|\.blob|\.gcode|brass/i)
  assert.ok(!raw.includes(m.id))
  const summary=JSON.parse(raw)
  assert.equal(summary.kind,'physical')
  assert.deepEqual(summary.forecast,{basis:'slicer-declared',status:'partial'})
  assert.equal(summary.clock.activeS,640)
  assert.equal(summary.waste[0].amountMg,1000)
  assert.equal(summary.dimensions[0].observedUm,10100)
  assert.equal(summary.comparison.time.differenceS,40)
  const full=JSON.parse(await readFile(join(directory,(await output(true)).name)))
  assert.deepEqual(full.details.attempt,saved.observed.attempt)
  assert.ok(!JSON.stringify(full).includes(photo.pixels))
  const pixels=await actions.readObservationPhoto(ref)
  assert.equal(pixels.pixels,photo.pixels)
  const file=join(directory,'.kessho-projects',m.photo.sha256+'.blob')
  assert.equal((await stat(file)).mode&0o777,0o600)
  await writeFile(file,'tampered')
  await assert.rejects(actions.readObservationPhoto(ref))
  assert.deepEqual((await actions.openProject(saved.id)).attempts,[saved.observed.attempt])
})

test('a retry cannot count a signed reading twice or hide behind a changed note',async t=>{
  const {actions,draft,attempt,saved}=await scenario(t)
  const first=await actions.saveProject(draft)
  const original=first.observed.attempt
  for (const row of [attempt,{...attempt,note:'Retry'},original]) {
    const write={...draft,parent:first.id,attempts:[row,original]}
    await assert.rejects(actions.saveProject(write))
    const {observation,...plain}=write
    await assert.rejects(actions.saveProject(plain))
  }
  await assert.rejects(actions.saveProject({...saved,attempts:[attempt,attempt]}))
  const next={...attempt,at:'2024-02-29T02:30:00Z'}
  const second=await actions.saveProject({...draft,parent:first.id,attempts:[next,original]})
  const restored=await actions.openProject(second.id)
  assert.equal(restored.attempts.length,2)
  assert.deepEqual(restored.attempts[1],original)
  assert.notEqual(restored.attempts[0].measurement.id,original.measurement.id)
})
