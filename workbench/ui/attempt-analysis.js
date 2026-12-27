// Consumers use these projections of an immutable attempt. No inventory
// deduction, motion inference or extrapolation beyond the supplied intervals.
const sum=(rows,key)=>rows.some(r=>r[key]==null)?null:rows.reduce((total,r)=>total+r[key],0)
export function observationTimes(attempt) {
  const clock=attempt.measurement?.clock
  const pauses=clock?.intervals.filter(i=>i.phase==='pause')??[]
  const abort=clock?.intervals.find(i=>i.phase==='abort')
  const elapsedS=clock?.elapsedS??null
  const stoppedAtS=abort?.fromS??(attempt.outcome==='Aborted'?null:elapsedS)
  const pausedS=['none','all'].includes(clock?.pauseState)?pauses.reduce((s,p)=>s+p.toS-p.fromS,0):null
  const activeS=pausedS===null||stoppedAtS===null?null:stoppedAtS-pausedS
  const uncertaintyS=clock?.uncertaintyS??null
  // An abort interval's uncertainty is about its duration. It cannot establish
  // the accuracy of the start-to-abort offset.
  const activeUncertaintyS=abort||activeS===null?null:sum([clock,...pauses],'uncertaintyS')
  return {elapsedS,uncertaintyS,pausedS,activeS,activeUncertaintyS,stoppedAtS}
}

export function massResult(reading) {
  if (!reading) return {amountMg:null,uncertaintyMg:null,reason:'No reading'}
  const {source,estimateMg,uncertaintyMg,grossMg,tareMg,beforeMg,afterMg}=reading
  if (source==='estimate') return {amountMg:estimateMg,uncertaintyMg,reason:'Owner estimate'}
  if (grossMg!==undefined) return {amountMg:grossMg-tareMg,uncertaintyMg,reason:null}
  if (beforeMg===null||afterMg===null) return {amountMg:null,uncertaintyMg:null,reason:'Missing weigh-in'}
  if (beforeMg<afterMg) return {amountMg:null,uncertaintyMg:null,reason:'Spool gained mass'}
  return {amountMg:beforeMg-afterMg,uncertaintyMg:uncertaintyMg===null?null:2*uncertaintyMg,reason:null}
}

function exclusion(attempt) {
  if (!attempt.measurement) return 'No structured measurements'
  if (attempt.measurement.kind!=='physical') return 'Synthetic rehearsal'
  if (attempt.outcome!=='Completed') return 'Incomplete attempt'
  const {scenario,spools}=attempt.measurement
  const printer=attempt.workshop
  if (printer?.model&&scenario?.model&&printer.model!==scenario.model) return 'Printer model differs'
  if (printer?.nozzleMm&&scenario?.nozzleMm&&printer.nozzleMm!==scenario.nozzleMm) return 'Nozzle differs'
  if (scenario?.material&&spools.some(s=>s.material&&s.material.toLowerCase()!==scenario.material.toLowerCase()))
    return 'Material differs'
  return null
}

// The source file declares the slicer estimates. Matching scope is a
// separate, explicit owner assertion. Never add heat, travel or scrap.
export function compareAttempt(attempt) {
  const {clock,coverage,spools=[],forecast}=attempt.measurement??{}
  const {activeS,activeUncertaintyS}=observationTimes(attempt)
  const declaredS=forecast?.declaredS??null,declaredMicroG=forecast?.declaredMicroG??null
  const common=exclusion(attempt)
  const timeReason=common??(declaredS===null?'No slicer time':
    !clock?'No clock reading':clock.source==='estimate'?'Owner estimate':
    clock.scope!=='matched'?'Time phases not matched':activeS===null?'Incomplete elapsed or pause record':
    activeUncertaintyS===null?'Time uncertainty unknown':null)
  const observations=spools.map(s=>massResult(s.reading))
  const complete=coverage==='matched'&&spools.length>0&&spools.every((s,i)=>
    s.reading?.scope==='job'&&!observations[i].reason)
  const usedMg=complete?sum(observations,'amountMg'):null
  const uncertaintyMg=complete?sum(observations,'uncertaintyMg'):null
  const massReason=common??(declaredMicroG===null?'No slicer mass':coverage!=='matched'?'Material scope not matched':
    !complete?'Incomplete weigh-ins or estimated mass':spools.some(s=>!s.ref||!s.lot)?'Spool or lot unverified':
    uncertaintyMg===null?'Mass uncertainty unknown':null)
  return {time:{declaredS,activeS,uncertaintyS:activeUncertaintyS,reason:timeReason,
    differenceS:timeReason?null:activeS-declaredS},
    mass:{declaredMicroG,usedMg,uncertaintyMg,reason:massReason,
      differenceMicroG:massReason?null:usedMg*1000-declaredMicroG}}
}

// Preserve clock offsets as entered. A phase may include a pause. An event
// has no inferred G-code line, layer, position or printer command.
export function observedIntervals(attempt) {
  const measurement=attempt.measurement
  const clock=measurement?.clock
  if (!clock) return []
  return clock.intervals.map(event=>({...event,source:clock.source,kind:measurement.kind,
    durationS:event.toS===null?null:event.toS-event.fromS}))
}

// This is an input-quality screen only. Firmware support, comparable setups,
// sample sizes, held-out evaluation and any model remain separate decisions.
export function timingCandidate(attempt) {
  const m=attempt.measurement
  const {time}=compareAttempt(attempt)
  const reasons=[]
  if (time.reason) reasons.push(time.reason)
  if (!m?.consent) reasons.push('No local study consent')
  if (!m?.clock?.started||!m.clock.finished) reasons.push('Both timestamps required')
  if (!m?.scenario?.nozzleMm||!m.scenario.model||!m.scenario.material) reasons.push('Original setup incomplete')
  const device=attempt.workshop
  if (!device?.revision||!device.firmware||!device.nozzleMm||!device.run)
    reasons.push('Printer, firmware, nozzle or calibration unverified')
  if (m?.coverage!=='matched'||!m.spools.length||m.spools.some(s=>!s.ref||!s.material||!s.lot))
    reasons.push('Spool coverage, material or lot unverified')
  if (time.activeS!==null&&time.activeS<=(time.uncertaintyS??0)) reasons.push('Active time unresolved')
  if (time.declaredS===0) reasons.push('Zero slicer duration')
  if (reasons.length) return {reasons,sample:null,phases:[]}
  const sample={id:m.id,sha256:attempt.sha256,receiptSha256:attempt.receiptSha256,
    scenario:m.scenario,device:m.device,firmware:device.firmware,nozzleMm:device.nozzleMm,
    spools:m.spools.map(({ref,material,lot})=>({ref,material,lot})),source:m.clock.source,
    started:m.clock.started,finished:m.clock.finished,activeS:time.activeS,uncertaintyS:time.uncertaintyS,declaredS:time.declaredS}
  const intervals=observedIntervals(attempt)
  const pauses=intervals.filter(i=>i.phase==='pause')
  const phases=intervals.filter(i=>!['pause','abort','unknown'].includes(i.phase)&&i.uncertaintyS!==null&&
    i.durationS>i.uncertaintyS&&!pauses.some(p=>p.fromS<i.toS&&p.toS>i.fromS))
    .map(({phase,fromS,toS,durationS,uncertaintyS})=>({phase,fromS,toS,durationS,uncertaintyS}))
  return {reasons,sample:structuredClone(sample),phases}
}

// Local, structured evidence for a future history search. Never label a
// hypothesis as a failure cause or include owner notes, photos or estimates.
// Deduplicate inherited project rows by id. Compare the supplied identities
// before drawing conclusions about a different setup.
export function recommendationEvidence(attempt) {
  const m=attempt.measurement
  if (m?.kind!=='physical') return null
  return structuredClone({id:m.id,scenario:m.scenario,device:m.device,firmware:attempt.workshop?.firmware??null,
    nozzleMm:attempt.workshop?.nozzleMm??null,materials:m.spools.map(({ref,material,lot})=>({ref,material,lot})),
    outcome:attempt.outcome,failurePhase:m.failurePhase,planned:m.planned,good:m.good,
    dimensions:m.dimensions.filter(d=>d.source!=='estimate'&&d.uncertaintyUm!==null)
      .map(({feature,source,targetUm,observedUm,resolutionUm,uncertaintyUm})=>
        ({feature,source,targetUm,observedUm,resolutionUm,uncertaintyUm}))})
}
