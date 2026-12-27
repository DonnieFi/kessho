import {box,button,el,mono,span,text} from './dom.js'
import {clockScopes,coverages,events,kinds,origins,pauseStates,phases,streams,weightScopes} from './measurements.js'
import {compareAttempt,massResult,observationTimes,observedIntervals,timingCandidate} from './attempt-analysis.js'
import {replayReview} from './attempt-replay.js'
import {photoReader} from './attempt-photo.js'

const hint=value=>span('hint',value)
const stack=(...items)=>box('observationStack',...items)
const section=(title,...items)=>el('details',{class:'observationSection'},el('summary',{},title),stack(...items))
const quantity=(n,unit,divisor=1)=>n==null?'Unknown':n/divisor+' '+unit
const grams=n=>quantity(n,'g',1000)
const mm=n=>quantity(n,'mm',1000)
const seconds=n=>quantity(n,'s')
const bound=(n,print)=>n==null?'uncertainty unknown':'±'+print(n)
const signed=(n,print)=>(n>0?'+':'')+print(n)
const detail=(label,value)=>box('observationDetail',hint(label),text(value??'Unknown'))
const pair=(...items)=>box('observationPair',...items)

function forecast(attempt) {
  const {time,mass}=compareAttempt(attempt)
  const {clock,kind,forecast}=attempt.measurement
  const sample=kind==='synthetic'?'Simulated':clock?.source==='estimate'?'Estimated':'Observed'
  const duration=box('observationItem',text('Time · seconds'),detail('Slicer declaration',seconds(time.declaredS)),
    detail(sample+' elapsed',seconds(clock?.elapsedS)),
    detail(sample+' active',seconds(time.activeS)),hint(bound(time.uncertaintyS,seconds)),
    time.reason?hint('Difference unavailable · '+time.reason):detail('Active minus forecast',signed(time.differenceS,seconds)))
  const material=box('observationItem',text('Material · grams'),
    detail('Slicer declaration',quantity(mass.declaredMicroG,'g',1e6)),
    detail(kind==='synthetic'?'Simulated use':'Matched weigh-ins',grams(mass.usedMg)),hint(bound(mass.uncertaintyMg,grams)),
    mass.reason?hint('Difference unavailable · '+mass.reason):detail('Use minus forecast',signed(mass.differenceMicroG,n=>quantity(n,'g',1e6))))
  return stack(text('Original forecast and outcome'),pair(duration,material),
    forecast.status==='partial'?span('caution','Partial receipt · Some operations were unresolved. Figures use the slicer declarations.'):null,
    hint('Differences use the boundaries you confirmed. The forecast and inventory stay unchanged.'))
}

function timing(attempt) {
  const {clock}=attempt.measurement
  if (!clock) return hint('Elapsed and active times unknown.')
  const t=observationTimes(attempt)
  return section('Clock · '+origins[clock.source],
    hint(clock.method+' · '+clockScopes[clock.scope]),pair(detail('Start',clock.started),detail('Finish',clock.finished)),
    pair(detail('Elapsed',seconds(t.elapsedS)),detail('Paused',seconds(t.pausedS))),
    hint('Elapsed '+bound(clock.uncertaintyS,seconds)+' · '+pauseStates[clock.pauseState]),
    hint('Offsets in seconds since start. Phase spans can include pauses.'),
    ...observedIntervals(attempt).map(i=>stack(text(events[i.phase]+' · '+seconds(i.fromS)+' → '+seconds(i.toS)),
      hint('Duration '+seconds(i.durationS)+' · '+bound(i.uncertaintyS,seconds)),i.note?el('p',{},i.note):null)))
}

function mass(reading) {
  if (!reading) return hint('No mass reading.')
  const {source,method,scope,beforeMg,afterMg,grossMg,tareMg,resolutionMg,uncertaintyMg}=reading
  const result=massResult(reading)
  return stack(hint(origins[source]+' · '+method+' · '+weightScopes[scope]),
    source==='estimate'?null:stack(
      grossMg===undefined?pair(detail('Gross before',grams(beforeMg)),detail('Gross after',grams(afterMg))):
        detail('Gross',grams(grossMg)),
      pair(detail('Tare',grams(tareMg)),detail('Scale resolution',grams(resolutionMg))),
      hint('Per reading · '+bound(uncertaintyMg,grams))),
    text((source==='estimate'?'Estimated':grossMg===undefined?'Spool loss':'Net waste')+' · '+
      grams(result.amountMg)+' · '+bound(result.uncertaintyMg,grams)),
    result.reason&&source!=='estimate'?span('caution',result.reason):null)
}

function exportReview(ref) {
  const consent=el('input',{type:'checkbox'})
  const message=el('div',{role:'status',class:'observationStack'})
  const save=button('Save observation JSON',async e=>{
    if (!e.isTrusted||save.disabled) return
    save.disabled=consent.disabled=true
    try {
      const result=await window.exportObservation({...ref,notes:consent.checked})
      consent.checked=false
      message.replaceChildren(hint('Saved in the local output folder'),mono(result.name))
    } catch {message.replaceChildren(span('caution','Check the private output folder and project revision.'))}
    finally {save.disabled=consent.disabled=false}
  },{class:'secondary'})
  return section('Export observation',hint('The summary includes numeric readings, relative intervals, outcome and comparison. No names, dates, IDs, notes or photo.'),
    el('label',{class:'observationCheck'},consent,'Include identifying details and notes'),
    span('caution','Private details include exact IDs, timestamps, printer, lot and owner notes. Neither option exports photo pixels.'),
    save,message)
}

export function measurementReview(attempt,project,saveNote) {
  const m=attempt.measurement
  const ref={project,id:m.id}
  const eligibility=timingCandidate(attempt)
  return box('observationPanel',text(kinds[m.kind]+' · '+m.id.slice(0,8)),
    m.kind==='synthetic'?span('caution','Synthetic rehearsal · All readings are illustrative.'):null,
    m.failurePhase?detail('Failure phase',phases[m.failurePhase]):null,
    pair(detail('Planned copies',m.planned),detail('Good parts',m.good)),
    forecast(attempt),timing(attempt),replayReview(attempt,ref,saveNote),
    section('Spools and waste · '+m.spools.length+(m.spools.length===1?' spool':' spools'),hint(coverages[m.coverage]),
      ...m.spools.map(s=>box('observationItem',text(s.name??'Spool unknown'),
        hint((s.material??'Material unknown')+' · Lot '+(s.lot??'unknown')),
        s.ref?stack(mono(s.ref.id),mono(s.ref.revision)):hint('No verified inventory revision.'),mass(s.reading))),
      m.waste.length?null:hint('Discarded mass unknown.'),
      ...m.waste.map(w=>box('observationItem',text(streams[w.stream]),mass(w.reading)))),
    m.dimensions.length?section('Fit and dimensions · '+m.dimensions.length,...m.dimensions.map(d=>
      box('observationItem',text(d.sample+' · '+d.feature),hint(origins[d.source]+' · '+d.method),
        pair(detail('Nominal',mm(d.targetUm)),detail('Result',mm(d.observedUm))),
        hint('Resolution '+mm(d.resolutionUm)+' · '+bound(d.uncertaintyUm,mm)),
        d.targetUm!==null&&d.source!=='estimate'?detail('Result minus nominal',signed(d.observedUm-d.targetUm,mm)):null))):null,
    m.hypothesis?detail('Possible cause · unverified',m.hypothesis):null,
    section('Evidence and eligibility',hint('Readings entered '+m.recordedAt),
      hint(m.device.id?'Workshop revision attached':'No verified printer revision or calibration.'),
      hint('Original slicer declaration · Receipt status '+(m.forecast.status??'unknown')),
      text('Saved setup · '+m.scenario.target+' · #'+m.scenario.number),mono(m.scenario.transferSha256),
      text('Attempt ID'),mono(m.id),
      eligibility.reasons.length?hint('Excluded from timing study · '+eligibility.reasons.join(' · ')):
        hint('Complete timing record. Further hardware, firmware and dataset checks required. No correction applied.')),
    m.photo?photoReader(ref):null,exportReview(ref))
}
