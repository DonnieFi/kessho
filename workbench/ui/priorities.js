// Projection of native orderings onto reviewed Studio transfers. No source
// parsing, estimate recomputation or change to a plate or preset happens here.
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const id=t=>t?.id??'prusa-ender3'
const printer=t=>t?.printer??'ender3'
const slicer=t=>t?.slicer??'prusa'
const sameFields=(a,b,keys)=>keys.every(k=>equal(a[k],b[k]))
const pose=['rotation','scale']
const overrides=['layer','infill','support']

// Keep only small accepted observations, even when a new matrix row replaces
// its predecessor. A new source or a reopened revision starts a new window.
export function recordRuns(previous,entries,limit) {
  return [...previous,...entries.filter(e=>!e.stale && e.facts && e.settings)
    .map(({target,plan,settings,sha256,facts})=>({target,plan,settings,sha256,
      seconds:facts.declaredSeconds??null,grams:facts.declaredGrams??null}))].slice(-limit)
}

export function repeats(log,file) {
  if (!file.settings) return []
  const keys=Object.keys(file.settings)
  const examples=log.filter(r=>id(r.target)===id(file.target) && r.target?.version===file.target?.version &&
    sameFields(r.plan,file.plan,[...pose,...overrides]) && Object.keys(r.settings).length===keys.length &&
    sameFields(r.settings,file.settings,keys))
  return examples.length>1 && examples.some(r=>r.sha256===file.sha256) ?
    examples.map(({sha256,seconds,grams})=>({sha256,seconds,grams})):[]
}

function verified(side,job) {
  const {target,plan,settings:s}=side
  return job.sha256===side.sha256 && ['complete','partial'].includes(job.state) &&
    job.printer===printer(target) && job.slicer===slicer(target) && s &&
    s.layerHeight===plan.layer && s.infillPercent===plan.infill && s.support===plan.support &&
    s.firstLayerHeight===(target?.firstLayerMm??0.2) && s.nozzleDiameter===(target?.nozzleMm??0.4) &&
    s.filamentType===(target?.material??'PLA') && (!target?.bedType || s.bedType===target.bedType)
}

function qualification(pair,insights) {
  if (!pair?.sameSource || !pair.a?.plan || !pair.b?.plan)
    return 'Imported files cannot establish a shared model, pose or requested settings.'
  const {a,b}=pair
  const changes=[]
  if (printer(a.target)!==printer(b.target)) changes.push('printer')
  if (!pair.samePose || !sameFields(a.plan,b.plan,pose)) changes.push('pose or scale')
  if (!pair.sameSettings || !sameFields(a.plan,b.plan,overrides)) changes.push('requested settings')
  if (changes.length) return 'Different '+changes.join(', ')+'. Compare the same setup to rank estimates.'
  if (!insights?.comparison || ![a,b].every((side,i)=>verified(side,insights.jobs[i])))
    return 'The reviewed model, profiles and export identities could not all be confirmed.'
  if (!sameFields(a.settings,b.settings,['nozzleDiameter','firstLayerHeight','filamentType',
    'filamentDiameter','filamentDensity','bedType','gcodeFlavor']))
    return 'The reviewed material, plate or printer configuration differs.'
  if (pair.policy!=='profile') return 'Restore the original tower policy to compare the written plans.'
  return ''
}

export function alignment(pair) {
  if (!pair?.sameSource) return 'Overlay unavailable. The model and pose are unverified.'
  const differences=[]
  if (printer(pair.a.target)!==printer(pair.b.target)) differences.push('printer')
  if (!pair.samePose || !sameFields(pair.a.plan,pair.b.plan,pose)) differences.push('pose or scale')
  if (differences.length) return 'Overlay unavailable. The '+differences.join(' and ')+' changed.'
  if (!pair.a.target?.buildMm || !pair.b.target?.buildMm) return 'Overlay unavailable for this printer profile.'
  return ''
}

function overlaps(pair,jobs,order,time) {
  const range=(side,j)=>{
    const sample=(side.repeats??[]).map(v=>time?v.seconds:v.grams).filter(Number.isFinite)
    sample.push(time?j.declared_s:j.declared_micro_g/1e6)
    return [Math.min(...sample),Math.max(...sample)]
  }
  const a=range(pair.a,jobs[0]),b=range(pair.b,jobs[1])
  return order==='A'?a[1]>=b[0]:b[1]>=a[0]
}

export function decision(pair,insights,priority) {
  const abstain=reason=>({priority,outcome:'unavailable',choice:null,reason:'No justified winner. '+reason})
  const problem=qualification(pair,insights)
  if (problem) return abstain(problem)
  if (!['time','mass'].includes(priority)) return abstain('Choose a priority first.')
  const {jobs,comparison:d}=insights
  const time=priority==='time', label=time?'slicer time':'slicer mass'
  const order=time?d.lower_time:d.lower_mass
  if (!['A','B','tie'].includes(order) || jobs.some(j=>time?j.declared_s==null||!j.time_line:
      j.declared_micro_g==null||!j.mass_line)) return abstain('A unique '+label+' is missing.')
  if (time && (jobs[0].time_scope!==jobs[1].time_scope || jobs.some(j=>j.time_scope==='unknown' ||
      j.model_s!=null && j.model_s>j.declared_s))) return abstain('The time scopes are unclear or inconsistent.')
  if (order==='tie') return {priority,outcome:'tie',choice:null,reason:'Tie. Both slices declare the same '+label+'.'}
  if (overlaps(pair,jobs,order,time)) return abstain('Repeat ranges overlap for '+label+'. Check another run.')
  return {priority,outcome:'lower estimate',choice:order,reason:'Choose '+order+' for lower '+label+'.'}
}

export function preferenceSummary(pair,insights,priority='time') {
  const time=decision(pair,insights,'time'),mass=decision(pair,insights,'mass')
  return {priority,time,mass,overlayLimit:alignment(pair),
    repeats:[pair?.a?.repeats??[],pair?.b?.repeats??[]],
    scope:'Only the selected estimates are ranked. Quality, elapsed time, actual use and the cause of differences are unknown.'}
}
