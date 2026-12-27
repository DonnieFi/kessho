// Local comparisons of signed observations. Free text is never interpreted
// as a cause, a direction to change a setting, or evidence of a device ID.
import {recommendationEvidence} from './ui/attempt-analysis.js'
import {sameRef} from './ui/mapping.js'
import {advice,limits} from './ui/recall-guidance.js'

const known=s=>typeof s==='string'&&!!s.trim()&&
  !/^(unknown|unverified|unsupported|n\/a|not available|not applicable|\?|-)$/i.test(s.trim())
const featureKey=({feature,method,source,targetUm})=>JSON.stringify([feature,method,source,targetUm])
const sameMaterial=(a,b)=>known(a)&&known(b)&&a.trim().toUpperCase()===b.trim().toUpperCase()

export function evidenceRow(attempt,query,link) {
  const m=attempt.measurement
  const result={...link,kind:m.kind,outcome:attempt.outcome,phase:m.failurePhase,fit:[],
    note:known(attempt.note),reasons:[],matches:[]}
  const evidence=recommendationEvidence(attempt)
  if (!evidence) return {...result,scope:'rehearsal',reasons:['Synthetic rehearsal excluded from physical evidence.']}
  const {scenario:s,device,materials}=evidence
  const {machine,spool,scenario:q,material}=query
  const {matches,reasons}=result
  const test=(ok,label,reason)=>(ok?matches:reasons).push(ok?label:reason)
  const source=s.sourceSha256===q.sourceSha256,pose=source&&s.posedSha256===q.posedSha256
  const samePrinter=!!machine&&machine.id===device.id
  // A missing clock is permissible for fit recall. An explicit timestamp
  // can, however, contradict the signed observation or the accepted setup.
  const times=[m.clock?.started,m.clock?.finished].filter(Boolean).map(t=>Date.parse(t))
  const entered=Date.parse(m.recordedAt)
  if (query.asOf!=null&&!(entered<=query.asOf))
    reasons.push('Signed observation date is invalid or in the future.')
  if (times.some(t=>!Number.isFinite(t)||!(t<=entered)))
    reasons.push('Recorded run time falls outside the signed observation.')
  test(source,'Source geometry','Different source geometry.')
  if (source) test(pose,'Pose and scale','Pose or scale changed.')
  test(s.sha256===q.sha256&&s.receiptSha256===q.receiptSha256&&s.transferSha256===q.transferSha256&&
    s.nativeSha256===q.nativeSha256&&s.edition===q.edition,'Exact slice and setup','Slice, receipt or setup differs.')
  test(samePrinter,'Physical printer',!machine?'Select a Workshop printer.':
    !device.id?'Printer link missing.':'Different physical printer.')
  if (samePrinter) {
    test(machine.revision===device.revision,'Hardware revision','Printer revision changed, even if the nozzle size matches.')
    test(machine.model===q.model&&machine.nozzleMm&&machine.nozzleMm===q.nozzleMm&&
      machine.nozzleMm===evidence.nozzleMm&&known(machine.firmware)&&machine.firmware===evidence.firmware,
      'Model, nozzle and firmware','Model, nozzle or firmware differs or is unknown.')
    test(machine.run&&machine.run.revision===device.calibration,'Calibration','Accepted calibration missing or changed.')
    if (machine.run&&[entered,...times].some(t=>t<Date.parse(machine.run.at)||t<Date.parse(machine.run.event?.day)))
      reasons.push('Recorded run or entry predates the accepted calibration.')
  }
  const one=m.coverage==='matched'&&materials.length===1?materials[0]:null
  test(one&&sameMaterial(one.material,material)&&sameMaterial(s.material,material),
    'Material','Material differs or the single-spool scope is unverified.')
  test(one?.ref&&spool&&sameRef(one.ref,spool)&&known(one.lot)&&one.lot===spool.lot&&
    sameMaterial(one.material,spool.material),'Spool revision and lot',
    !spool?'Choose an intended spool to compare the lot.':'Spool, lot or revision differs or is unknown.')
  if (query.diameterMm!=null&&spool?.diameterMm!=null&&query.diameterMm!==spool.diameterMm)
    reasons.push('Spool diameter differs from the saved setup.')
  const scope=!reasons.length?'direct':source||samePrinter?'related':'excluded'
  // Only observed dimensions from completed runs with a target, resolution
  // and uncertainty can support a remeasurement suggestion.
  if (attempt.outcome==='Completed') {
    for (const d of m.dimensions) {
      if (d.source==='estimate'||d.uncertaintyUm===null||d.targetUm===null||
          !d.resolutionUm||!known(d.method)||!known(d.feature)) continue
      const {source,method,feature,targetUm,observedUm,resolutionUm,uncertaintyUm}=d
      result.fit.push({source,method,feature,targetUm,observedUm,resolutionUm,uncertaintyUm})
    }
  }
  return {...result,scope}
}

const tier={direct:0,related:1,excluded:2,rehearsal:3,unavailable:4}
const signal=row=>row.outcome!=='Completed'&&row.note?3:row.fit?.length?2:row.outcome!=='Completed'?1:0
const citations=rows=>[...new Set(rows.map(r=>r.number))].sort((a,b)=>a-b)

export function recallFindings(items) {
  const rows=items.toSorted((a,b)=>tier[a.scope]-tier[b.scope]||b.matches.length-a.matches.length||
    signal(b)-signal(a)||a.number-b.number)
  const direct=rows.filter(r=>r.scope==='direct'&&r.kind==='physical')
  const completed=direct.filter(r=>r.outcome==='Completed')
  const problems=direct.filter(r=>r.outcome!=='Completed')
  const findings=[]
  if (problems.length) findings.push({type:completed.length?'mixed':'interrupted',
    citations:citations(direct)})
  const features=new Map()
  for (const row of completed) for (const reading of row.fit) {
    const {feature,method,source,targetUm,observedUm,uncertaintyUm}=reading
    const key=featureKey(reading)
    if (!features.has(key)) features.set(key,{feature,method,source,targetUm,low:-Infinity,high:Infinity,
      above:true,below:true,rows:[]})
    const group=features.get(key)
    const lo=observedUm-uncertaintyUm,hi=observedUm+uncertaintyUm
    group.low=Math.max(group.low,lo)
    group.high=Math.min(group.high,hi)
    group.above&&=lo>targetUm
    group.below&&=hi<targetUm
    group.rows.push(row)
  }
  // Intersect intervals to detect conflicts. Never average disagreements or
  // turn an instrument uncertainty into an engineering tolerance.
  for (const {feature,method,source,targetUm,low,high,above,below,rows} of features.values()) {
    const type=low>high?'conflict':above?'above':below?'below':'uncertain'
    findings.push({type,feature,method,source,targetUm,citations:citations(rows)})
  }
  if (!findings.length&&completed.length) findings.push({type:'insufficient',citations:citations(completed)})
  const state=rows.some(r=>r.scope==='unavailable')?'incomplete':
    !direct.length?'abstain':findings.some(f=>['mixed','conflict'].includes(f.type))?'conflict':'review'
  return {state,rows,findings:state==='incomplete'?[]:findings}
}

// Number equal measurement contexts inside one report only. Keep the
// grouping and uncertainty inspectable without feature names or methods.
export function redactedGuidance({state,rows,findings}) {
  const groups=new Map()
  function group(reading) {
    const key=featureKey(reading)
    if (!groups.has(key)) groups.set(key,groups.size+1)
    return groups.get(key)
  }
  return {schema:'kessho.recall-guidance/1',disclosure:'redacted',state,limits,
    findings:findings.map(f=>({type:f.type,guidance:advice[f.type],citations:f.citations,
      ...(f.feature?{group:group(f)}:{})})),
    attempts:rows.map(r=>({number:r.number,scope:r.scope,kind:r.kind,outcome:r.outcome,phase:r.phase,
      checks:r.matches,gaps:r.reasons,readings:r.scope==='direct'?r.fit.map(d=>({
        group:group(d),source:d.source,targetUm:d.targetUm,observedUm:d.observedUm,
        resolutionUm:d.resolutionUm,uncertaintyUm:d.uncertaintyUm})):[]}))}
}
