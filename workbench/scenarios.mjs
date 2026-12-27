import {isDeepStrictEqual as equal} from 'node:util'
import {checkedStudy,studyArgs} from './ui/scenario-plan.js'

const check=ok=>{if (!ok) throw Error('The scenario does not match this pair of exports.')}
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)

// A compact copy of the original Blood quantities. Never trust a screenshot,
// filename or browser-provided summary as the authority for the second read.
export function studyBinding({rules,jobs},options) {
  if (jobs.length!==2||jobs.some(j=>j.state==='invalid')) return
  return {rules,options,jobs:jobs.map(j=>({
    sha256:j.sha256,state:j.state,lines:j.lines,pricing:j.pricing,tower_basis:j.tower_basis,
    currency:j.currency,declared_s:j.declared_s,declared_micro_g:j.declared_micro_g,priced:j.priced,
    estimated_g:j.estimated_g,advance_nm:j.advances_known&&j.tools.length?j.advance_nm:null,
    changes:j.changes_known?j.changes:null,change_nm:j.requests_known&&j.request_count?j.change_nm:null,
    change_line:j.selections.find(e=>e.kind==='change')?.line??0,
    request_line:j.selections.find(e=>e.kind==='change'&&e.request_nm!=null)?.line??0,
    support_nm:j.advances_known&&j.tools.length&&!j.unclassified_nm?j.support_nm:null,
    tower_nm:j.advances_known&&j.tools.length&&!j.unclassified_nm?j.tower_nm:null,
    findings:j.issues.length,suppressed:j.suppressed,layers:j.layers.length,
    rates:j.tools.map(t=>({tool:t.id,rate_per_kg:t.price_per_kg,currency:t.currency,
      diameter_mm:t.diameter_mm,density_g_cm3:t.density_g_cm3,diameter_line:t.diameter_line,density_line:t.density_line}))
  }))}
}

// Only the host supplies this optional projection of pinned transfer records.
// Explicit operator review cannot override an observed conflicting change.
function context(attachment,binding,plan) {
  const notes=[]
  const sides=binding.jobs.map((j,i)=>{
    const item=attachment?.items[i]
    if (!item) return null
    const {sourceSha256,posedSha256,gcodeSha256,plan,adapter}=item
    check(gcodeSha256===j.sha256&&[sourceSha256,posedSha256,adapter.preset.sha256,adapter.slicer.sha256].every(hex)&&
      (!adapter.effective||hex(adapter.effective.sha256)))
    return {sourceSha256,posedSha256,rotation:plan.rotation,scale:plan.scale,
      target:adapter.target??'prusa-ender3',version:adapter.slicer.version,
      slicerSha256:adapter.slicer.sha256,presetSha256:adapter.preset.sha256,
      effectiveSha256:adapter.effective?.sha256??null,archived:!!item.archived}
  })
  const pair=attachment?.adapterComparison
  if (sides.every(Boolean)) {
    check(pair?.schema==='kessho.adapter-comparison/1')
    const [a,b]=sides
    if (!pair.scope.printer||a.target!==b.target||a.version!==b.version||a.slicerSha256!==b.slicerSha256)
      notes.push('The linked printer or slicer build changed.')
    if (!pair.scope.requested||a.presetSha256!==b.presetSha256||a.effectiveSha256!==b.effectiveSha256)
      notes.push('Requested settings or native profiles differ.')
    if (pair.sides.some(s=>s.profile!=='verified')) notes.push('Complete current native profiles could not be verified.')
    if (a.scale!==b.scale) notes.push('Model scale changed.')
    if (plan.factor==='pose') {
      if (!pair.scope.source||pair.scope.pose||equal(a.rotation,b.rotation)||a.posedSha256===b.posedSha256)
        notes.push('The linked designs do not establish different orientations of one model.')
    } else {
      if (!equal(a.rotation,b.rotation)) notes.push('The linked rotations differ.')
      if (plan.factor==='flush'&&(!pair.scope.source||!pair.scope.pose))
        notes.push('Flushing needs the same model and placed geometry.')
      if (a.posedSha256===b.posedSha256&&plan.factor!=='flush')
        notes.push('Both linked exports used identical placed geometry.')
    }
  } else if (sides.some(Boolean)) notes.push('Only one side has a verified Studio transfer.')
  return {sides,notes,requestedControls:plan.controls}
}

export function prepareStudy(input,current,latest) {
  check(input&&Object.keys(input).length===2&&Object.hasOwn(input,'plan')&&
    Object.hasOwn(input,'token')&&current?.binding&&current.token===input.token)
  const plan=checkedStudy(input.plan)
  const linked=latest?.token===current.token?latest:null
  const evidence=context(linked,current.binding,plan)
  if (evidence.notes.length&&plan.controls==='reviewed') plan.controls='mixed'
  return {args:studyArgs(plan),plan,evidence}
}

export function verifyStudy(wire,original,plan) {
  check(wire.length<128*1024)
  const report=JSON.parse(wire)
  const side=v=>({...v,observed_good:null})
  check(report.schema==='kessho.scenarios/1'&&report.rules===original.rules&&report.direction==='B - A'&&
    report.jobs.length===2&&equal(report.plan,{...plan,a:side(plan.a),b:side(plan.b)}))
  if (original.options) {
    const {tower,rate,processDetails}=original.options
    const rates=rate===''?[]:[0,1].map(tool=>({tool,currency:'CAD',per_kg:Number(rate)}))
    check(report.tower_policy===tower&&report.process_details===processDetails&&equal(report.requested_rates,rates))
  }
  const keys=['declared_s','declared_g','changes','request_mm','advance_mm','tower_mm','estimated_g','priced','labour_min']
  check(equal(report.metrics.map(m=>m.key),keys))
  for (const [i,j] of original.jobs.entries()) {
    const job=report.jobs[i],key=i?'b':'a'
    for (const name of ['sha256','state','tower_basis','currency','pricing','findings','suppressed','layers','change_line','request_line'])
      check(j[name]===job[name])
    check(equal(job.rates,j.rates)&&job.support_advance_mm===(j.support_nm===null?null:j.support_nm/1e6))
    if (original.options) {
      const {printer='auto',slicer='auto'}=original.options.profiles[i]??{}
      check(job.requested_printer===printer&&job.requested_slicer===slicer)
    }
    const lineNumber=line=>check(Number.isInteger(line)&&line>=0&&line<=j.lines)
    for (const [name,line] of Object.entries(job)) if (name.endsWith('_line')) lineNumber(line)
    for (const name of ['infill','support','objects']) lineNumber(job['flush_into_'+name].line)
    const plate=name=>report.metrics.find(m=>m.key===name).plate[key]
    check(plate('labour_min')===plan[key].labour_min&&plate('declared_s')===j.declared_s&&plate('priced')===j.priced&&plate('estimated_g')===j.estimated_g&&
      plate('changes')===j.changes)
    for (const [name,n] of [['declared_g',j.declared_micro_g],['advance_mm',j.advance_nm],['request_mm',j.change_nm],['tower_mm',j.tower_nm]])
      check(plate(name)===(n===null?null:n/1e6))
  }
  return report
}
