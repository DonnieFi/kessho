import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {captureMachine} from '../ui/machine-history.js'
import {errors,evaluateHoldout,timeSplit} from '../ui/eta-model.js'
import {rehearse} from '../ui/eta-rehearsal.js'
import {etaFolder} from './eta-samples.mjs'
import {replace,run,service} from './machine-samples.mjs'

test('clock-only absolute error bounds and interpolated signed quartiles',()=>{
  const readings=[-10,0,5,15].map(delta=>({activeS:100,predictedS:100+delta,uncertaintyS:2}))
  assert.deepEqual(errors(readings),{n:4,maeS:7.5,biasS:2.5,q1S:-2.5,medianS:2.5,q3S:7.5,lowS:6,highS:9.5})
  assert.equal(errors([]),null)
})

const target={source:'new',pose:'newPose',slice:'newSlice',receipt:'newReceipt',declaredS:600}
function rows(n=12) {
  return Array.from({length:n},(_,i)=>{
    const started=(i+1)*10000
    return {source:'model'+i,pose:'pose'+i,slice:'slice'+i,receipt:'receipt'+i,declaredS:600,
      activeS:660,uncertaintyS:2,started,finished:started+1000,recordedAt:started+2000,
      phases:{heating:{seconds:60,uncertaintyS:1}}}
  })
}

test('reserve only the latest quarter, remove whole overlap chains and reject backfilled observations',()=>{
  const attempts=rows(20)
  attempts[1].finished=attempts[2].started+100
  attempts[2].finished=attempts[3].started+100
  attempts[6].recordedAt=attempts[15].started
  attempts[7].pose=attempts[16].pose
  const {train,test,removed}=timeSplit(attempts,target)
  assert.equal(test.length,5)
  assert.deepEqual(removed,{overlap:3,late:1,shared:1,conflict:0})
  assert.equal(train.length,10)
  assert.equal(test[0],attempts[15])
  assert.ok(!train.includes(attempts[1])&&!train.includes(attempts[2])&&!train.includes(attempts[3]))
})

test('late overlaps cannot move a quarter boundary or displace an earlier training label',()=>{
  const jobs=rows()
  jobs.forEach((r,i)=>{r.activeS=i<5?620:720})
  const before=evaluateHoldout(jobs,target)
  assert.equal(before.candidateS,620)
  const cutoff=jobs[9].started
  for (const recordedAt of [cutoff,cutoff+10000]) {
    const backfill={...jobs[0],started:jobs[0].started+1,recordedAt}
    const after=evaluateHoldout([backfill,...jobs].reverse(),target)
    assert.equal(after.split.cutoff,cutoff)
    assert.equal(after.split.removed.late,1)
    assert.equal(after.split.removed.overlap,0)
    assert.equal(after.candidateS,620)
    assert.deepEqual(after.model,before.model)
    assert.deepEqual(after.held,before.held)
  }
})

test('reserve all holdout identities even if measured durations overlap or are disputed',()=>{
  const jobs=rows(24)
  const first=jobs[18]
  jobs[0].pose=first.pose
  const before=evaluateHoldout(jobs,target)
  assert.equal(before.split.train,17)
  first.finished=jobs[19].started+100
  first.recordedAt=first.finished+100
  jobs[20].conflictAt=jobs[20].recordedAt+200
  const after=evaluateHoldout(jobs,target)
  assert.equal(after.split.cutoff,first.started)
  assert.equal(after.split.test,3)
  assert.equal(after.split.train,17)
  assert.deepEqual(after.split.removed,{overlap:2,conflict:1,late:0,shared:1})
  assert.deepEqual(after.model,before.model)
  jobs[21].conflictAt=jobs[21].recordedAt+200
  const sparse=evaluateHoldout(jobs,target)
  assert.equal(sparse.split.cutoff,first.started)
  assert.equal(sparse.split.test,2)
  assert.equal(sparse.split.train,17)
  assert.equal(sparse.candidateS,null)
})

test('only timing disagreements signed strictly before the holdout affect training',()=>{
  const jobs=rows()
  const cutoff=jobs[9].started
  const before=evaluateHoldout(jobs,target)
  jobs[1].conflictAt=cutoff
  jobs[2].conflictAt=cutoff+1
  assert.deepEqual(evaluateHoldout(jobs,target),before)
  jobs[3].conflictAt=cutoff-1
  const after=evaluateHoldout(jobs,target)
  assert.equal(after.split.cutoff,cutoff)
  assert.equal(after.split.train,8)
  assert.equal(after.split.removed.conflict,1)
})

test('sparse, repeated, unmatched or out-of-range times retain the original estimate',()=>{
  const missing=evaluateHoldout(rows(),{...target,declaredS:null})
  assert.equal(missing.declaredS,null)
  assert.equal(missing.candidateS,null)
  assert.match(evaluateHoldout(rows(8),target).reason,/Too few independent/)
  assert.match(evaluateHoldout(rows().map(r=>({...r,phases:{}})),target).reason,/No eligible phase/)
  assert.match(evaluateHoldout(rows(12).map((r,i)=>({...r,source:i<9?'single':r.source})),target).reason,/distinct/)
  const outside=evaluateHoldout(rows(),{...target,declaredS:700})
  assert.equal(outside.candidateS,null)
  assert.equal(outside.declaredS,700)
  assert.match(outside.reason,/outside/)
  const sample=rows()
  sample[11].declaredS=500
  const sparse=evaluateHoldout(sample,target)
  assert.equal(sparse.candidateS,null)
  assert.ok(sparse.phases.every(p=>p.seconds===null))
  assert.equal(sparse.performance.covered,2)
  assert.equal(sparse.held[2].predictedS,500)
  assert.match(sparse.reason,/Too few held/)
})

test('rehearsal uses only its fixed synthetic inputs, with conditional and unavailable phases',()=>{
  const demo=rehearse()
  assert.equal(demo.source,'rehearsal')
  assert.equal(demo.split.train,9)
  assert.equal(demo.split.test,3)
  assert.equal(demo.phases.find(p=>p.key==='change').included,false)
  assert.equal(demo.phases.find(p=>p.key==='change').n,6)
  assert.equal(demo.phases.find(p=>p.key==='setup').seconds,null)
  assert.equal(demo.phases.find(p=>p.key==='calibration').included,true)
  assert.deepEqual(demo,rehearse({rows:rows()}))
})

test('signed examples use active seconds once, deduplicate branches and keep failures separate',async t=>{
  const {actions,request,record,directory,add,calibration,read,create}=await etaFolder(t)
  const aborted=await record({outcome:'Aborted',copy:true})
  await record({outcome:'Failed'})
  await record({type:{consent:false}})
  await record({type:{kind:'synthetic',consent:false}})
  await record({time:{source:'estimate'}})
  await record({time:{pauseState:'partial'}})
  await record({time:{started:null,durationS:660}})
  await record({time:{uncertaintyS:null}})
  await record({late:true})
  await record({time:{started:'2024-02-29T00:00:00Z',finished:'2024-02-29T00:11:00Z'}})
  await record({build:'5'.repeat(64)})
  const other=await add(await create(),run)
  await record({printer:captureMachine(await read(other))})
  const before=await readdir(directory,{recursive:true})
  const report=await actions.evaluateTiming(request)
  assert.equal(report.source,'local')
  assert.equal(report.reason,null)
  assert.equal(report.split.train,9)
  assert.equal(report.split.test,3)
  assert.equal(report.performance.covered,3)
  assert.equal(report.declaredS,600)
  assert.equal(report.candidateS,641)
  assert.equal(report.performance.baseline.maeS,41)
  assert.equal(report.performance.study.maeS,.7)
  assert.deepEqual(report.held.map(row=>row.activeS),[641,642,640])
  assert.equal(report.phases.find(p=>p.key==='change').seconds,15)
  assert.equal(report.phases.find(p=>p.key==='heating').seconds,30)
  assert.equal(report.copies,2)
  assert.equal(Object.keys(report.excluded).length,10)
  assert.deepEqual(report.censored,{failed:1,aborted:1})
  for (const reason of ['No study consent','Synthetic rehearsal','Owner estimate','Both timestamps required',
    'Incomplete elapsed or pause record','Time uncertainty unknown','Different physical printer',
    'Clock outside known setup or entry dates','Different slicer build, target or material','Exact forecast not saved before start'])
    assert.equal(report.excluded[reason],1,reason)
  assert.doesNotMatch(JSON.stringify(report),/Private|Lot-901|[a-f0-9]{64}/)
  assert.deepEqual(await readdir(directory,{recursive:true}),before)
  const clean=await add(calibration,service)
  assert.match((await actions.evaluateTiming(request)).reason,/changed/)
  assert.equal((await actions.evaluateTiming({...request,revision:clean.revision})).candidateS,641)
  const next=await add(clean,replace)
  assert.match((await actions.evaluateTiming({...request,revision:next.revision})).reason,/calibration/)
  const accepted=await add(next,run)
  const fresh=await actions.evaluateTiming({...request,revision:accepted.revision})
  assert.equal(fresh.candidateS,null)
  assert.equal(fresh.split.eligible,0)
  // The backdated job, late forecast and other slicer build fail this earlier check too.
  assert.equal(fresh.excluded['Different firmware, nozzle or calibration'],15)
  assert.equal((await actions.openProject(aborted.id)).attempts[0].outcome,'Aborted')
})

test('only an exact saved slice, confirmed timing and current setup can enter the study',async t=>{
  const {request,actions,select,directory,calibration}=await etaFolder(t,0)
  const runStudy=patch=>actions.evaluateTiming({...request,...patch})
  assert.match((await runStudy({support:'unsupported'})).reason,/unsupported/)
  assert.match((await runStudy({support:'unknown'})).reason,/unverified/)
  assert.match((await runStudy({})).reason,/Too few/)
  assert.match((await runStudy(await select({build:'synthetic'}))).reason,/build/)
  assert.match((await runStudy(await select({declared:false}))).reason,/No positive/)
  await assert.rejects(runStudy({rows:rows()}))
  await assert.rejects(runStudy({number:2}))
  await assert.rejects(runStudy({receiptSha256:'5'.repeat(64)}))
  await assert.rejects(runStudy({project:'../'}))
  await writeFile(join(directory,'.kessho-projects',request.sha256+'.blob'),'changed')
  assert.match((await runStudy({})).reason,/could not be verified/)
  const firmware=await actions.saveDevice({id:calibration.id,base:calibration.revision,
    value:{...calibration.value,firmware:'Unknown',calibration:null}})
  assert.match((await runStudy({revision:firmware.revision})).reason,/unverified/)
})

test('unresolved or pause-crossing spans cannot enter the total, even with another good span',async t=>{
  const {actions,request,record}=await etaFolder(t,0)
  const interval=(phase,fromS,toS,uncertaintyS=1)=>({phase,fromS,toS,uncertaintyS,note:null})
  for (let i=0;i<9;i++) {
    const intervals=[interval('heating',0,15),interval('heating',20,30),interval('pause',50,70),
      interval('travel',40,i===1?64:50),interval('travel',70,85),
      interval('calibration',85,115,i===0?null:1)]
    await record({time:{intervals}})
  }
  const report=await actions.evaluateTiming(request)
  const phase=key=>report.phases.find(p=>p.key===key)
  assert.equal(report.split.train,6)
  assert.equal(phase('heating').included,true)
  assert.equal(phase('heating').seconds,25)
  assert.equal(phase('travel').n,5)
  assert.equal(phase('travel').included,false)
  assert.equal(phase('calibration').n,5)
  assert.equal(phase('calibration').included,false)
  assert.equal(report.model.interceptS,25)
  assert.equal(report.candidateS,641)
})

test('a branch with an unreadable origin stays excluded, even if an intact copy survives',async t=>{
  const {actions,request,record,directory}=await etaFolder(t,0)
  const original=await record({copy:true})
  assert.equal((await actions.evaluateTiming(request)).split.eligible,1)
  await writeFile(join(directory,'.kessho-projects',original.id+'.json'),'changed')
  const result=await actions.evaluateTiming(request)
  assert.equal(result.excluded['Unreadable project revision'],1)
  assert.equal(result.excluded['Missing originating revision'],1)
  assert.equal(result.split.eligible,0)
  assert.equal(result.candidateS,null)
})

test('a surviving signed copy can still veto consent when the original was damaged',async t=>{
  const {actions,request,record,directory}=await etaFolder(t,0)
  const original=await record({type:{consent:false},copy:true})
  await original.sibling(60,({row,input,now})=>{row.at=now;input.consent=true})
  assert.equal((await actions.evaluateTiming(request)).split.eligible,0)
  await writeFile(join(directory,'.kessho-projects',original.id+'.json'),'changed')
  const result=await actions.evaluateTiming(request)
  assert.equal(result.excluded['Missing originating revision'],1)
  assert.equal(result.excluded['Conflicting records for the same attempt'],1)
  assert.equal(result.split.eligible,0)
})

test('distinct observation IDs on sibling branches cannot move the split or count a retry twice',async t=>{
  const {actions,request,record}=await etaFolder(t,0)
  await record({existing:true,retry:'same',copy:true})
  await record({retry:'reentered'})
  for (let i=0;i<7;i++) await record()
  await record({retry:'conflict'})
  await record({retry:'withheld'})
  await record({outcome:'Aborted',retry:'same'})
  const result=await actions.evaluateTiming(request)
  assert.equal(result.candidateS,641)
  assert.equal(result.copies,1)
  assert.equal(result.split.eligible,9)
  assert.equal(result.split.train,6)
  assert.equal(result.split.test,3)
  assert.equal(result.split.removed.overlap,0)
  assert.equal(result.excluded['Duplicate attempt entry'],3)
  assert.equal(result.excluded['Conflicting records for the same attempt'],4)
  assert.equal(result.censored.aborted,1)
})

const shift=(s,seconds)=>new Date(Date.parse(s)+seconds*1000).toISOString().replace('.000Z','Z')

test('a fresh timestamp cannot defeat withheld consent or a contradictory physical outcome',async t=>{
  const {actions,request,record}=await etaFolder(t,0)
  for (let i=0;i<8;i++) await record()
  const original=await record()
  assert.equal((await actions.evaluateTiming(request)).candidateS,641)
  await original.sibling(60,({row,input,now})=>{
    row.at=now
    input.consent=false
    input.clock.finished=null
    input.clock.method='Withheld details'
  })
  const withdrawn=await actions.evaluateTiming(request)
  assert.equal(withdrawn.split.eligible,8)
  assert.equal(withdrawn.candidateS,null)
  assert.equal(withdrawn.excluded['Conflicting records for the same attempt'],2)
  const withheld=await record({type:{consent:false}})
  await withheld.sibling(60,({row,input,now})=>{row.at=now;input.consent=true})
  for (const outcome of ['Aborted','Failed']) {
    const completed=await record()
    await completed.sibling(60,({row,input,now})=>{
      row.at=now
      row.outcome=outcome
      input.consent=false
      input.failurePhase='travel'
    })
  }
  const report=await actions.evaluateTiming(request)
  assert.equal(report.split.eligible,8)
  assert.equal(report.excluded['Conflicting records for the same attempt'],8)
  assert.deepEqual(report.censored,{aborted:0,failed:0})
  assert.equal(report.candidateS,null)
  assert.doesNotMatch(JSON.stringify(report),/Withheld details|Private|Lot-901|[a-f0-9]{64}/)
})

test('consent conflicts propagate across a chain of entry and physical start aliases',async t=>{
  const {actions,request,record}=await etaFolder(t,0)
  const first=await record()
  const later=({input})=>{
    input.clock.started=shift(input.clock.started,1200)
    input.clock.finished=shift(input.clock.finished,1200)
  }
  // Two different starts and entry times initially look independent.
  await first.sibling(60,data=>{
    later(data)
    data.row.at=data.now
    data.input.consent=false
  })
  assert.equal((await actions.evaluateTiming(request)).split.eligible,1)
  // The original entry time paired with the other clock links both groups.
  await first.sibling(120,later)
  const result=await actions.evaluateTiming(request)
  assert.equal(result.split.eligible,0)
  assert.equal(result.excluded['Conflicting records for the same attempt'],3)
})

test('late retries leave the as-of fit untouched and do not leak private annotations',async t=>{
  const {actions,request,record}=await etaFolder(t,0)
  const first=await record()
  for (let i=1;i<12;i++) await record()
  const before=await actions.evaluateTiming(request)
  const late=14*86400
  await first.sibling(late,({row,input,now})=>{
    row.at=now
    input.clock.intervals[0].note='Private follow-up'
    input.spools[0].reading.method='Private replacement description'
    input.spools[0].reading.beforeMg+=100
  })
  await first.sibling(late+60,({row,input,now})=>{
    row.at=now
    input.clock.finished=shift(input.clock.finished,45)
  })
  await first.sibling(late+120,({row,input,now})=>{
    row.at=now
    input.clock.started=shift(input.clock.started,1)
    input.clock.finished=shift(input.clock.finished,1)
  })
  const after=await actions.evaluateTiming(request)
  assert.equal(after.excluded['Duplicate attempt entry'],1)
  assert.equal(after.excluded['Different timing on a retry'],1)
  assert.equal(after.split.removed.late,1)
  assert.equal(after.split.removed.overlap,0)
  assert.equal(after.split.removed.conflict,0)
  assert.equal(after.split.cutoff,before.split.cutoff)
  assert.equal(after.split.train,before.split.train)
  assert.deepEqual(after.model,before.model)
  assert.deepEqual(after.held,before.held)
  assert.deepEqual(after.performance,before.performance)
  assert.doesNotMatch(JSON.stringify(after),/Private|Lot-901|[a-f0-9]{64}/)
})

test('a timely disputed duration and a disputed holdout never become replacement labels',async t=>{
  const {actions,request,record}=await etaFolder(t,0)
  const different=({row,input,now})=>{
    row.at=now
    input.clock.finished=shift(input.clock.finished,45)
  }
  const first=await record()
  await first.sibling(60,different)
  for (let i=1;i<11;i++) await record()
  const last=await record()
  const before=await actions.evaluateTiming(request)
  assert.equal(before.split.removed.conflict,1)
  assert.equal(before.split.train,8)
  assert.equal(before.split.test,3)
  assert.ok(before.candidateS>0)
  await last.sibling(60,different)
  const after=await actions.evaluateTiming(request)
  assert.equal(after.split.cutoff,before.split.cutoff)
  assert.equal(after.split.train,8)
  assert.equal(after.split.removed.conflict,2)
  assert.equal(after.split.test,2)
  assert.equal(after.candidateS,null)
})
