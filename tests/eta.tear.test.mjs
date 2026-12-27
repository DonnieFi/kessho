import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {evaluateHoldout,timeSplit} from '../workbench/ui/eta-model.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

// Invented jobs only. Distinct identities make the time split observable.
const target={source:'new',pose:'newPose',slice:'newSlice',receipt:'newReceipt',declaredS:900}
function history(warmup,travel,value,n=12) {
  return Array.from({length:n},(_,i)=>{
    const declaredS=600+100*(i%6),activeS=declaredS+warmup+(i>=9?value:0)
    const started=i*86400000
    return {source:'source'+i,pose:'pose'+i,slice:'slice'+i,receipt:'receipt'+i,
      started,finished:started+activeS*1000,recordedAt:started+7200000,declaredS,activeS,uncertaintyS:1,
      phases:{heating:{seconds:warmup+(i>=9?value:0),uncertaintyS:1},
        travel:{seconds:declaredS*travel/100,uncertaintyS:1}}}
  })
}

const length=gen.int({min:3,max:1200})
propTest('changing held-out outcomes and phase times cannot change training, forecasts or the baseline',
  {seed:44051,maxRuns:256},property(length,gen.int({min:1,max:40}),length,(warmup,travel,value)=>{
    const rows=history(warmup,travel,0)
    const a=evaluateHoldout(rows,target)
    const b=evaluateHoldout(history(warmup,travel,value).reverse(),target)
    assert.deepEqual(a.model,b.model)
    assert.deepEqual(a.split,b.split)
    assert.equal(a.candidateS,target.declaredS+warmup)
    assert.equal(b.candidateS,a.candidateS)
    assert.deepEqual(a.phases.map(p=>p.seconds),b.phases.map(p=>p.seconds))
    assert.deepEqual(a.held.map(r=>r.predictedS),b.held.map(r=>r.predictedS))
    assert.equal(a.performance.study.maeS,0)
    assert.equal(b.performance.study.maeS,value)
    assert.equal(b.performance.baseline.maeS,value+warmup)
    assert.deepEqual(evaluateHoldout(rows.reverse(),target),a)
  }))

propTest('neither late observations nor held and selected design or file identities leak into training',
  {seed:44052,maxRuns:256},property(gen.int({min:0,max:8}),gen.int({min:0,max:3}),gen.bool(),(i,k,late)=>{
    const rows=history(60,12,30)
    const field=['source','pose','slice','receipt'][k]
    rows[i][field]=rows[9][field]
    rows[(i+1)%9][field]=target[field]
    if (late) rows[(i+2)%9].recordedAt=rows[9].started
    const {train,test,removed}=timeSplit(rows.reverse(),target)
    assert.deepEqual(removed,{overlap:0,shared:2,late:+late,conflict:0})
    assert.ok(train.every(r=>r.finished<test[0].started&&r.recordedAt<test[0].started))
    const reserved=new Set([target,...test].map(r=>r[field]))
    assert.ok(train.every(r=>!reserved.has(r[field])))
    assert.equal(test.length,3)
    assert.equal(train.length,7-(+late))
  }))

propTest('late overlapping backfills and late disputes cannot change the boundary, training or scores',
  {seed:44053,maxRuns:256},property(gen.int({min:9,max:96}),length,length,(n,pick,delay)=>{
    const jobs=history(60,12,0,n)
    const before=evaluateHoldout(jobs,target)
    const original=jobs[pick%before.split.train]
    const recordedAt=before.split.cutoff+delay-3
    const backfill={...original,started:original.started+1,recordedAt}
    const changed=jobs.map(job=>job===original?{...job,conflictAt:recordedAt}:job)
    const updated=[...changed,backfill].reverse()
    const after=evaluateHoldout(updated,target)
    assert.deepEqual(timeSplit(updated,target).train,timeSplit(jobs,target).train)
    assert.equal(after.split.train,before.split.train)
    assert.equal(after.split.test,before.split.test)
    assert.equal(after.split.cutoff,before.split.cutoff)
    assert.deepEqual(after.split.removed,{overlap:0,shared:0,late:1,conflict:0})
    assert.deepEqual(after.model,before.model)
    assert.deepEqual(after.held,before.held)
    assert.deepEqual(after.performance,before.performance)
  }))

propTest('overlapping held outcomes cannot free reserved identities or move jobs into training',
  {seed:44054,maxRuns:256},property(gen.int({min:24,max:96}),length,length,(n,pick,extra)=>{
    const jobs=history(60,12,0,n)
    // Freeze start, entry, identity and consent. One held label later crosses
    // a neighbouring start, well before its already recorded entry time.
    const i=n-3
    const future=jobs[i]
    future.recordedAt=jobs[i+1].started+3600000
    jobs[pick%6].pose=future.pose
    const before=evaluateHoldout(jobs,target)
    const expected=timeSplit(jobs,target)
    const changed={...future,activeS:86400+extra,finished:jobs[i+1].started+extra*1000}
    const altered=jobs.with(i,changed).reverse()
    const actual=timeSplit(altered,target)
    const after=evaluateHoldout(altered,target)
    assert.equal(actual.cutoff,expected.cutoff)
    assert.equal(actual.removed.overlap,2)
    assert.equal(actual.removed.shared,1)
    assert.deepEqual(actual.train,expected.train)
    assert.equal(actual.test.length,expected.test.length-2)
    assert.deepEqual(after.model,before.model)
    assert.equal(after.candidateS,before.candidateS)
  }))
