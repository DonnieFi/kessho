// Read signed metadata only on an explicit study request. Project documents,
// device identities, private notes and source files stay on the host.
import {createHash} from 'node:crypto'
import {timingCandidate} from './ui/attempt-analysis.js'
import {captureMachine,machineLedger} from './ui/machine-history.js'
import {baseline,evaluateHoldout,phaseNames} from './ui/eta-model.js'
import {ensure,exact} from './ui/measurements.js'
import {same} from './ui/plan.js'

const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const digest=id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id)
const increment=(counts,key)=>{counts[key]=(counts[key]??0)+1}
const entryKey=a=>hash(['entry',a.sha256,a.receiptSha256,a.at,
  a.workshop?.id?['device',a.workshop.id]:['manual',a.machine]])
// Legacy rows without measurements are counted by outcome for the audit.
const manualKey=a=>entryKey(a)+'|'+a.outcome

// One printer cannot start two independent jobs at the same UTC second.
// Only a transient equality key is needed for withheld or censored jobs.
// The matching keys deliberately omit outcome, consent and finish time.
function retryIdentity(a) {
  const m=a.measurement
  const entered=entryKey(a)
  const started=m.device?.id&&m.clock?.started
    ?hash(['start',m.device.id,m.clock.started]):entered
  const identity=hash([a.sha256,a.receiptSha256,started,a.outcome,m.consent])
  return {entered,started,identity,at:Date.parse(m.recordedAt),id:m.id}
}

// Compare only timing observations and their provenance. Descriptions,
// interval notes, weigh-ins and later changes to a spool's balance have no
// role in a timing fit. Reordering the same physical spools is immaterial.
function timingSignature(m) {
  const c=m.clock
  const spans=c?.intervals.map(i=>[i.phase,i.fromS,i.toS,i.uncertaintyS])
  const stock=m.spools.map(s=>[s.ref?.id,s.material,s.lot]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
  return hash([m.scenario.transferSha256,m.forecast.declaredS,m.device.calibration,m.device.recipe,
    m.coverage,stock,c?.source,c?.scope,c?.finished,c?.uncertaintyS,c?.pauseState,spans])
}

// A third branch may link two groups that looked unrelated until now.
// Join both aliases transitively before deciding consent or choosing a row.
// At most one new measurement originates in each signed project revision.
function retryGroups(pending) {
  const byKey=new Map()
  for (const item of pending) {
    const left=byKey.get(item.entered),right=byKey.get(item.started)
    const group=left??right??[]
    if (left&&right&&left!==right) {
      for (const r of right) {
        byKey.set(r.entered,group)
        byKey.set(r.started,group)
        group.push(r)
      }
    }
    group.push(item)
    byKey.set(item.entered,group)
    byKey.set(item.started,group)
  }
  return new Set(byKey.values())
}

function setup(entry) {
  const {adapter}=entry.transfer
  const target=adapter.target??'prusa-ender3'
  return {target,model:target.split('-')[1],nozzle:adapter.settings?.nozzleDiameter,
    material:adapter.settings?.filamentType,build:adapter.slicer?.sha256}
}
function identity(entry) {
  return {source:entry.transfer.sourceSha256,pose:entry.transfer.posedSha256,
    slice:entry.transfer.gcodeSha256,receipt:entry.receipt.sha256,declaredS:entry.facts?.declaredSeconds??null}
}
function matches(entry,request) {
  return entry.number===request.number&&entry.transfer.gcodeSha256===request.sha256&&
    entry.receipt.sha256===request.receiptSha256
}
const forecastKey=(entry,transferSha256=hash(entry.transfer))=>
  transferSha256+'|'+entry.receipt.sha256+'|'+entry.facts?.declaredSeconds

// A partial set of spans is not the whole phase. Exclude that phase when
// any reported span lacks a bound or crosses a recorded pause.
function phaseTotals(clock,eligible) {
  const phases={}
  for (const key of Object.keys(phaseNames)) {
    const timed=eligible.filter(r=>r.phase===key)
    if (!timed.length||timed.length!==clock.intervals.filter(i=>i.phase===key).length) continue
    phases[key]={seconds:timed.reduce((n,i)=>n+i.durationS,0),uncertaintyS:timed.reduce((n,i)=>n+i.uncertaintyS,0)}
  }
  return phases
}

function fallback(target,reason) {
  return {source:'local',excluded:{},censored:{failed:0,aborted:0},copies:0,...baseline(target.declaredS,reason)}
}

export function etaStudy(devices) {
  return async function study(input,{read,visit,verify}) {
    exact(input,['project','number','sha256','receiptSha256','device','revision','support'])
    ensure(digest(input.project)&&Number.isSafeInteger(input.number)&&input.number>0&&digest(input.sha256)&&
      digest(input.receiptSha256)&&digest(input.revision)&&typeof input.device==='string'&&/^[0-9a-f-]{36}$/.test(input.device)&&
      ['verified','unsupported','unknown'].includes(input.support))
    const selected=(await read(input.project)).entries.find(e=>matches(e,input))
    ensure(selected,'Select a saved slice.')
    const target=identity(selected)
    const keep=reason=>fallback(target,reason)
    if (!(target.declaredS>0)) return keep('No positive slicer time in this saved receipt.')
    const context=setup(selected)
    let history
    try {history=await devices.deviceHistory(input.device)}
    catch {return keep('Printer history unavailable.')}
    const latest=history.records.at(-1)
    if (history.damaged||latest?.revision!==input.revision)
      return keep('Printer changed or history damaged. Reload the selection.')
    const printer=latest.value
    if (!printer.firmware||/^(unknown|unsupported|unverified|n\/a)$/i.test(printer.firmware)||input.support!=='verified')
      return keep(input.support==='unsupported'?'Timing unsupported for this firmware.':
        'Timing boundaries for this firmware are unverified.')
    if (!digest(context.build)||!context.material||!context.nozzle)
      return keep('Original slicer build, nozzle or material missing.')
    if (printer.nozzleMm!==context.nozzle||printer.model!==context.model)
      return keep('Printer model or nozzle differs from the saved slice.')
    const {current}=machineLedger(history.records)
    if (!current) return keep('No current accepted calibration after the last setup change.')
    try {await verify(selected)}
    catch {return keep('Saved slice or native receipt could not be verified.')}

    const seen=new Set(),origins=new Set(),manual=new Map(),attached=new Set(),snapshots=new Map()
    const firstSaved=new Map(),pending=[],withheldCopies=new Map()
    const excluded={},censored={failed:0,aborted:0}
    let copies=0
    const omit=key=>increment(excluded,key)
    async function consider(a,doc) {
      const m=a.measurement
      if (!m) {
        const key=manualKey(a)
        if (!manual.has(key)) manual.set(key,a.outcome)
        else copies++
        return
      }
      // Every measurement is first signed in one project revision. Branches
      // inherit that same ID. Never learn from a copy missing its origin.
      if (seen.has(m.id)) copies++
      seen.add(m.id)
      if (origins.has(m.id)) return
      if (m.base!==doc.parent||m.recordedAt!==doc.at) {
        // A damaged origin cannot grant consent. An intact signed copy of
        // a refusal can still prevent its sibling being used by mistake.
        if (m.kind==='physical'&&!m.consent&&m.device?.id===input.device&&!withheldCopies.has(m.id))
          withheldCopies.set(m.id,retryIdentity(a))
        return
      }
      origins.add(m.id)
      withheldCopies.delete(m.id)
      if (m.priorIndex!==null) attached.add(manualKey(a))
      if (m.kind!=='physical') return omit('Synthetic rehearsal')
      if (m.device?.id&&m.device.id!==input.device) return omit('Different physical printer')
      const item=retryIdentity(a)
      pending.push(item)
      if (a.outcome==='Aborted') {item.censor='aborted';return}
      if (a.outcome==='Failed') {item.censor='failed';return}
      if (!m.consent) {item.reason='No study consent';return}
      try {
        item.signature=timingSignature(m)
        item.reason=await qualify(a,doc,item)
      }
      catch {item.reason='Missing linked records'}
    }
    async function qualify(a,doc,item) {
      const m=a.measurement
      const {sample,reasons,phases}=timingCandidate(a)
      if (!sample) return reasons[0]
      if (sample.device.id!==input.device||sample.firmware!==printer.firmware||
          sample.nozzleMm!==printer.nozzleMm||sample.device.calibration!==current.revision)
        return 'Different firmware, nozzle or calibration'
      const index=history.records.findIndex(r=>r.revision===sample.device.revision)
      if (index<0) return 'Printer revision unavailable'
      const key=sample.device.revision+'|'+sample.device.recipe
      if (!snapshots.has(key)) snapshots.set(key,captureMachine({...history,records:history.records.slice(0,index+1)},sample.device.recipe))
      if (!same(a.workshop,snapshots.get(key))) return 'Printer link mismatch'
      const started=Date.parse(sample.started),finished=Date.parse(sample.finished),recordedAt=Date.parse(m.recordedAt)
      if (!(started>=Date.parse(current.at)&&finished>started&&finished<=recordedAt&&recordedAt<=Date.now()))
        return 'Clock outside known setup or entry dates'
      const origin=m.priorIndex===null?doc:await read(m.base)
      const entry=origin.entries.find(e=>matches(e,sample.scenario))
      if (!entry||hash(entry.transfer)!==sample.scenario.transferSha256||sample.sha256!==entry.transfer.gcodeSha256||
          sample.receiptSha256!==entry.receipt.sha256||sample.declaredS!==entry.facts?.declaredSeconds)
        return 'Original slice or forecast unverified'
      if (!same(setup(entry),context)) return 'Different slicer build, target or material'
      item.row={...identity(entry),forecast:forecastKey(entry,sample.scenario.transferSha256),
        started,finished,recordedAt,activeS:sample.activeS,
        uncertaintyS:sample.uncertaintyS,phases:phaseTotals(m.clock,phases)}
    }
    await visit(async doc=>{
      if (!doc) return omit('Unreadable project revision')
      // Match the exact forecast, even across a fork or a later attachment
      // to a manual attempt. A declaration first saved after a run cannot
      // establish that the estimate was available before the observation.
      for (const entry of doc.entries) {
        const key=forecastKey(entry)
        firstSaved.set(key,Math.min(firstSaved.get(key)??Infinity,Date.parse(doc.at)))
      }
      for (const attempt of doc.attempts) {
        try {await consider(attempt,doc)}
        catch {omit('Missing linked records')}
      }
    })
    if (seen.size>origins.size) excluded['Missing originating revision']=seen.size-origins.size
    for (const [key,outcome] of manual) {
      if (!attached.has(key)) omit('No structured observations · '+outcome)
    }
    const rows=[]
    for (const group of retryGroups([...pending,...withheldCopies.values()])) {
      const signed=group.filter(item=>origins.has(item.id))
      if (!signed.length) continue
      signed.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))
      const [first,...others]=signed
      // Unresolved identity, outcome or consent always vetoes the whole
      // group. Never fit a later retry in place of an unavailable first one.
      if (group.some(item=>item.identity!==first.identity)) {
        for (const item of signed) omit('Conflicting records for the same attempt')
        continue
      }
      const {reason,censor,row}=first
      for (const item of others) {
        if (item.signature===first.signature) omit('Duplicate attempt entry')
        else {
          omit('Different timing on a retry')
          // Only disagreements known before the holdout can affect the fit.
          // Record the first such date, never the replacement observation.
          if (row) row.conflictAt??=item.at
        }
      }
      if (censor) censored[censor]++
      else if (reason) omit(reason)
      else if (firstSaved.get(row.forecast)<row.started) rows.push(row)
      else omit('Exact forecast not saved before start')
    }
    // Recheck the selection after a long scan. No result can silently apply
    // to a printer that has just been edited in a different Studio window.
    try {
      history=await devices.deviceHistory(input.device)
      ensure(!history.damaged&&history.records.at(-1)?.revision===input.revision)
    } catch {return keep('Printer changed during the study. Reload the selection.')}
    return {source:'local',excluded,censored,copies,...evaluateHoldout(rows,target)}
  }
}
