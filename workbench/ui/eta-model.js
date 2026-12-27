// Pure, fixed study protocol. The host provides verified, consented records
// from one configuration. A separate in-memory rehearsal calls the same math.
export const protocol={train:6,test:3,trainDesigns:3,testDesigns:2,phase:3}
export const phaseNames={setup:'Preparation',heating:'Warm-up',calibration:'Calibration',travel:'Travel',
  change:'Colour changes',printing:'Printing',finish:'Finishing'}
const fixed=new Set(['setup','heating','calibration','finish'])
const names=Object.keys(phaseNames)
const sum=xs=>xs.reduce((s,n)=>s+n,0)
const average=xs=>sum(xs)/xs.length
function percentile(values,fraction) {
  const sorted=values.toSorted((a,b)=>a-b)
  const position=(sorted.length-1)*fraction
  const left=Math.floor(position)
  return sorted[left]+(sorted[Math.ceil(position)]-sorted[left])*(position-left)
}
const median=values=>percentile(values,.5)
const r1=value=>Math.round(value*10)/10

// Signed error = predicted minus active. Absolute-error bounds propagate
// the entered clock bounds only. A middle half is not a confidence interval.
export function errors(rows) {
  if (!rows.length) return null
  const signed=rows.map(row=>row.predictedS-row.activeS)
  const abs=signed.map(Math.abs)
  return {n:rows.length,maeS:r1(average(abs)),biasS:r1(average(signed)),
    q1S:r1(percentile(signed,.25)),medianS:r1(median(signed)),q3S:r1(percentile(signed,.75)),
    lowS:r1(average(abs.map((v,i)=>Math.max(0,v-rows[i].uncertaintyS)))),
    highS:r1(average(abs.map((v,i)=>v+rows[i].uncertaintyS)))}
}

// A single physical printer cannot perform independent jobs simultaneously.
// Drop all ambiguous neighbours, including chains of overlapping intervals.
function chronological(rows) {
  const ordered=rows.toSorted((a,b)=>a.started-b.started)
  const valid=[]
  let until=-Infinity
  for (const [i,row] of ordered.entries()) {
    if (row.started>=until&&!(ordered[i+1]?.started<row.finished)) valid.push(row)
    until=Math.max(until,row.finished)
  }
  return valid
}
const groups=row=>[row.source,row.pose,row.slice,row.receipt]
const designs=rows=>new Set(rows.map(row=>row.source)).size

// Reserve by start and signed entry dates only. Take the smallest suffix of
// at least three starts containing at least a quarter of the jobs available
// for this split. An older job entered during or after the holdout is absent
// from that count. Each signed entry follows its start, so a single scan of
// the sorted entry dates suffices. Keep equal starts on the same side.
function reserve(sorted) {
  const dates=sorted.map(r=>r.recordedAt).sort((a,b)=>a-b)
  let known=dates.length
  let split=Math.max(0,sorted.length-protocol.test)
  while (split>0) {
    const cutoff=sorted[split].started
    while (known&&dates[known-1]>=cutoff) known--
    if (sorted[split-1].started<cutoff&&known<=3*(sorted.length-split)) break
    split--
  }
  return split
}

export function timeSplit(rows,target) {
  const sorted=rows.toSorted((a,b)=>a.started-b.started)
  const split=reserve(sorted)
  const held=sorted.slice(split)
  const cutoff=held[0]?.started??null
  // Quarantine every reserved identity even if the eventual holdout has a
  // timing conflict or overlapping runs. Never backfill a lost test slot.
  const reserved=new Set([...held,target].flatMap(groups))
  const removed={overlap:0,late:0,shared:0,conflict:0}
  function independent(jobs,training) {
    const available=[]
    for (const row of jobs) {
      if (training&&(row.finished>=cutoff||row.recordedAt>=cutoff)) removed.late++
      else if (row.conflictAt!=null) {
        const {conflictAt,...original}=row
        if (training&&conflictAt>=cutoff) available.push(original)
        else removed.conflict++
      }
      else available.push(row)
    }
    const clean=chronological(available)
    removed.overlap+=available.length-clean.length
    return clean
  }
  const earlier=independent(sorted.slice(0,split),true)
  const train=earlier.filter(row=>!groups(row).some(id=>reserved.has(id)))
  removed.shared=earlier.length-train.length
  return {train,test:independent(held,false),cutoff,removed}
}

// Only phases timed on EVERY training run enter the total. Their observed
// seconds are removed from each training outcome first. Other spans remain
// in the residual. Never add heating or changes to an intact slicer ETA.
function fit(train) {
  const phases=names.map(key=>{
    const available=train.filter(r=>r.phases[key])
    const perJob=fixed.has(key)
    const n=available.length
    const coefficient=n<protocol.phase?null:median(available.map(r=>r.phases[key].seconds/(perJob?1:r.declaredS)))
    return {key,n,perJob,coefficient,included:n===train.length}
  })
  const included=phases.filter(p=>p.included)
  const remainder=median(train.map(r=>(r.activeS-sum(included.map(p=>r.phases[p.key].seconds)))/r.declaredS))
  const interceptS=sum(included.filter(p=>p.perJob).map(p=>p.coefficient))
  const ratio=remainder+sum(included.filter(p=>!p.perJob).map(p=>p.coefficient))
  const declared=train.map(r=>r.declaredS)
  return {interceptS,ratio,remainder,phases,minS:Math.min(...declared),maxS:Math.max(...declared)}
}
function prediction(model,declaredS) {
  if (declaredS<model.minS||declaredS>model.maxS) return null
  const predictedS=Math.round(model.interceptS+model.ratio*declaredS)
  return predictedS>0?predictedS:null
}
function phasePrediction(component,declaredS) {
  return component.coefficient===null?null:Math.round(component.coefficient*(component.perJob?1:declaredS))
}

export function baseline(declaredS,reason) {
  return {declaredS,candidateS:null,reason,split:null,model:null,performance:null,phases:[],held:[]}
}
export function evaluateHoldout(rows,target) {
  const {declaredS}=target
  const result=baseline(declaredS,null)
  function retain(reason) {result.reason=reason;return result}
  if (!(declaredS>0)) return retain('No positive slicer time is available for this slice.')
  const {train,test,removed,cutoff}=timeSplit(rows,target)
  result.split={eligible:rows.length,train:train.length,test:test.length,removed,
    trainDesigns:designs(train),testDesigns:designs(test),cutoff,
    lastTrainingEntry:train.length?Math.max(...train.map(r=>r.recordedAt)):null}
  if (train.length<protocol.train||test.length<protocol.test)
    return retain('Too few independent attempts after chronological exclusions.')
  if (designs(train)<protocol.trainDesigns||designs(test)<protocol.testDesigns)
    return retain('Too few distinct designs in one or both groups.')
  const model=fit(train)
  if (!model.phases.some(p=>p.included)) return retain('No eligible phase was timed on every training attempt.')
  const {interceptS,ratio,remainder,minS,maxS}=model
  result.model={interceptS,ratio,remainder,minS,maxS}
  // The fitted intercept, slope and training range are frozen here.
  // An out-of-range held attempt keeps its original estimate in both series.
  result.held=test.map(({declaredS,activeS,uncertaintyS})=>{
    const candidateS=prediction(model,declaredS)
    return {declaredS,activeS,uncertaintyS,candidateS,predictedS:candidateS??declaredS}
  })
  const covered=result.held.filter(r=>r.candidateS!==null).length
  result.performance={covered,baseline:errors(result.held.map(r=>({...r,predictedS:r.declaredS}))),
    study:errors(result.held)}
  result.phases=model.phases.map(component=>{
    const {key,n,included,perJob}=component
    const measured=[]
    for (const row of test) {
      const actual=row.phases[key]
      const predictedS=phasePrediction(component,row.declaredS)
      if (actual&&predictedS!==null&&prediction(model,row.declaredS)!==null)
        measured.push({predictedS,activeS:actual.seconds,uncertaintyS:actual.uncertaintyS})
    }
    return {key,n,included,perJob,metrics:errors(measured),
      seconds:covered<protocol.test||prediction(model,declaredS)===null?null:phasePrediction(component,declaredS)}
  })
  if (covered<protocol.test) return retain('Too few held-out attempts fall within the training duration range.')
  const candidateS=prediction(model,declaredS)
  if (candidateS===null) return retain('Selected duration is outside the fitted range.')
  result.candidateS=candidateS
  return result
}
