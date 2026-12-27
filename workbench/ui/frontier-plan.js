// Small operator choices only. Source studies and their measurements come
// from the private session. A choice stays bound to one side of one review.
export const priorities={none:'Show trade-offs',time:'Less declared time',material:'Less declared material',
  cost:'Lower estimated cost',removal:'Less support removal'}
export const appearances={unknown:'Unchecked',meets:'Meets requirement',fails:'Fails requirement'}
export const defaultObjectives=()=>({priority:'none',require_appearance:false,
  machine_cad_h:null,power_w:null,electricity_cad_kwh:null})
export const defaultAppraisal=()=>({appearance:'unknown',removal_min:null,omit:false})
export const optionName=i=>String.fromCharCode(65+i)
export const bindSide=(pair,side)=>({study:pair.sha256,side,sha256:pair.record.report.jobs[side].sha256})
export function variants(studies) {
  if (!studies.length) return []
  return [bindSide(studies[0],0),...studies.map(p=>bindSide(p,1))]
}
const check=ok=>{if (!ok) throw Error('Check the studies, priorities, units and appearance review.')}
function fields(o,names) {
  check(o&&typeof o==='object'&&!Array.isArray(o)&&[Object.prototype,null].includes(Object.getPrototypeOf(o))&&
    names.length===Object.keys(o).length&&names.every(k=>Object.hasOwn(o,k)))
}
function choice(names,key) {check(typeof key==='string'&&Object.hasOwn(names,key))}
function amount(v) {
  check(v===null||Number.isFinite(v)&&v>=0&&v<=100000&&/^\d+(\.\d{1,6})?$/.test(String(v)))
  return v===0?0:v
}
export function frontierQuery(input,pinned) {
  fields(input,['studies','settings','assumptions'])
  const {studies,settings,assumptions}=input
  check(Array.isArray(studies)&&studies.length>0&&studies.length===pinned.length&&studies.length<=7&&
    new Set(studies).size===pinned.length&&Array.isArray(assumptions)&&assumptions.length===studies.length+1)
  const sources=Array.from(studies,id=>{
    const entry=pinned.find(p=>p.sha256===id)
    check(entry)
    return entry
  })
  fields(settings,Object.keys(defaultObjectives()))
  const {priority,require_appearance,machine_cad_h,power_w,electricity_cad_kwh}=settings
  choice(priorities,priority)
  check(typeof require_appearance==='boolean'&&power_w!==0&&(power_w==null)===(electricity_cad_kwh==null))
  const options={priority,require_appearance,machine_cad_h:amount(machine_cad_h),
    power_w:amount(power_w),electricity_cad_kwh:amount(electricity_cad_kwh)}
  const reviews=variants(sources).map((key,i)=>{
    const item=assumptions[i]
    fields(item,['study','side','sha256','appearance','removal_min','omit'])
    for (const k of Object.keys(key)) check(item[k]===key[k])
    const {appearance,removal_min,omit}=item
    choice(appearances,appearance)
    check(typeof omit==='boolean'&&(removal_min===null||Number.isInteger(removal_min)))
    return {appearance,removal_min:amount(removal_min),omit}
  })
  return {schema:'kessho.frontier-input/1',studies:sources.map(({sha256,record})=>({sha256,report:record.report})),
    settings:options,assumptions:reviews}
}
