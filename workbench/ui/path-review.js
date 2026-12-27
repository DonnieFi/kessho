import { references } from './machine-limits.js'
export { references }
// Only project the native receipt. All addresses belong to this exact job.
import { markerAt } from './projection.js'

const names={'Elegoo Centauri Carbon 2':'cc2','Bambu Lab P1S':'p1s'}
const declared=(job,key)=>job.facts.filter(f=>f.key===key)
export function printerFor(job) {
  const models=declared(job,'printer_model'),profiles=declared(job,'import_printer')
  if (models.length>1||profiles.length>1) return null
  const model=models[0]?.value
  const id=Object.hasOwn(names,model)?names[model]:null
  if (models.length&&!id||id&&profiles.length&&profiles[0].value!==id) return null
  const result=id??profiles[0]?.value
  return Object.hasOwn(references,result)?result:null
}

const nm=mm=>Math.round(mm*1e6)
const axes=['x','y','z']
const inside=(q,[x,y,u,v])=>q.x>=x&&q.x<=u&&q.y>=y&&q.y<=v
// Clip the actual linear segment against the closed rectangle. A diagonal
// bounding box can overlap a forbidden corner without crossing it.
export function touches(a,b,box) {
  let lo=0,hi=1
  for (let k=0;k<2;k++) {
    const at=a[axes[k]],step=b[axes[k]]-at
    if (!step) {
      if (at<box[k]||at>box[k+2]) return false
      continue
    }
    const u=(box[k]-at)/step,v=(box[k+2]-at)/step
    lo=Math.max(lo,Math.min(u,v))
    hi=Math.min(hi,Math.max(u,v))
    if (lo>hi) return false
  }
  return true
}

function limits(ref) {
  const size=ref.buildMm.map(v=>v==null?null:nm(v))
  const zones=ref.exclusionsMm?.map(([x,y,w,h])=>[nm(x),nm(y),nm(x)+nm(w),nm(y)+nm(h)])??[]
  const outside=p=>axes.some((key,i)=>size[i]!=null&&(p[key]<0||p[key]>size[i]))
  return ({from_nm:a,to_nm:b,arc})=>{
    if (!a||!b) return 'missing'
    if (outside(a)||outside(b)) return 'outside'
    if (!arc) return zones.some(z=>touches(a,b,z))?'excluded':null
    if (zones.some(z=>inside(a,z)||inside(b,z))) return 'excluded'
    // A full-circle envelope can only prompt a review. Include both radii
    // to cover the accepted endpoint tolerance. Never test the arc's chord.
    const x=a.x+arc.i_nm,y=a.y+arc.j_nm
    const r=Math.max(Math.hypot(arc.i_nm,arc.j_nm),Math.hypot(x-b.x,y-b.y))
    if (size[0]!=null&&(x-r<0||x+r>size[0])||size[1]!=null&&(y-r<0||y+r>size[1])||
        zones.some(([i,j,u,v])=>x+r>=i&&x-r<=u&&y+r>=j&&y-r<=v)) return 'arc'
    return null
  }
}

const rules={
  outside:['Conflict','Endpoint outside the selected limits','Review placement and scale in the slicer. Compare a larger bed or another orientation.'],
  excluded:['Conflict','Path touches a recorded exclusion','Review the part, brim and tower positions. Move them clear in the slicer and compare a new export.'],
  arc:['Review','Arc envelope reaches a boundary','Inspect the curved path in the original preview. Its full circle may extend past the actual turn.'],
  missing:['Unknown','Unresolved path coordinates','Inspect the preceding position or macro. Reopen the slicer preview to check the missing segment.'],
  bridge:['Review','Bridge or overhang marker','Inspect the preceding layer for support. Compare another orientation or a supported slice.'],
  support:['Review','Support feature','Check access for removal and the assigned material in the slicer. Compare another orientation.'],
  conditional:['Review','Conditional path near a limit','Check whether this branch applies and inspect both tower policies. The physical branch is unknown.'],
  macro:['Unknown','Machine routine outside the model','Read the original routine and confirm the affected position or time independently.'],
  nozzle:['Conflict','Declared nozzle differs from the selection','Review the selected hardware and compare a matching nozzle profile.'],
  material:['Conflict','Material outside your chosen rule','Inspect all declared channels. Confirm actual assignments separately or choose a compatible preset.'],
  ambiguous:['Unknown','Material declaration missing or ambiguous','Verify the original filament profile and the loaded material separately.'],
  model:['Review','Selected printer differs from the file','Compare a new slice using a profile for the intended printer.']
}


export function reviewPaths(job,{reference=null,material='',marker=null,object=null,positive=false}={}) {
  const groups=new Map(),gaps=[]
  const add=(key,line,detail='',move=null)=>{
    const prior=groups.get(key)
    if (prior) {prior.count++;if (line) prior.lines.push(line);return}
    const [status,label,check]=rules[key]
    groups.set(key,{key,status,label,check,line:line||null,detail,count:1,lines:line?[line]:[],
      object:move?.object_line||null,feature:move?.feature_line||null,tool:move?.tool??null,
      layer:move?.layer?job.layers[markerAt(job.layers,move.line)]??null:null})
  }
  if (job.state==='invalid') return {items:[],paths:0,gaps:['Invalid input. Review the analyzer findings first.']}
  const infer=printerFor(job)
  const bounds=reference&&limits(reference)
  if (!reference) gaps.push('No build limits selected.')
  else {
    if (reference.buildMm.some(n=>n==null)||reference.exclusionsMm==null)
      gaps.push('Some dimensions or exclusions are unknown. Only recorded limits apply.')
    if (infer&&infer!==reference.model)
      add('model',declared(job,'printer_model')[0]?.line??declared(job,'import_printer')[0]?.line)
    const nozzle=declared(job,'nozzle_diameter')
    if (reference.nozzleMm==null||nozzle.length!==1||!/^\d+(?:\.\d+)?$/.test(nozzle[0].value))
      gaps.push('No unambiguous nozzle comparison.')
    else if (Number(nozzle[0].value)!==reference.nozzleMm)
      add('nozzle',nozzle[0].line,nozzle[0].value+' mm declared · '+reference.nozzleMm+' mm selected')
  }
  if (material) {
    const fs=declared(job,'filament_type')
    const channels=fs.length===1?fs[0].value.split(/[;,]/).map(v=>v.trim().toUpperCase()):[]
    if (!channels.length||channels.length>64||!channels.every(v=>/^[A-Z][A-Z0-9+._ -]{0,30}$/.test(v)))
      add('ambiguous',fs[0]?.line)
    else if (channels.some(v=>v!==material))
      add('material',fs[0].line,'Declared '+[...new Set(channels)].join(', ')+' · rule '+material+' only')
  }
  for (const issue of job.issues)
    if (issue.code==='opaque-machine-routine') add('macro',issue.line,issue.affects)
  if (job.suppressed) gaps.push('The native receipt omits additional findings.')
  if (positive) gaps.push('Positive E can include recovery. Actual deposition and tool choice are unresolved.')
  if (!job.advances_known&&!positive) gaps.push('Unresolved material history. Only known advance is checked.')
  const branches=new Map(job.branches.map(b=>[b.line,b.outcome]))
  let paths=0,omitted=0
  const start=marker==null?0:job.layers[marker]?.line??Infinity
  const end=marker==null?Infinity:job.layers[marker+1]?.line??Infinity
  for (const m of job.moves) {
    if (!m.layer||!m.xyz||!(positive?m.e_nm>0:m.advance_nm>0)||
        m.line<start||m.line>=end||object!=null&&m.object_line!==object) continue
    const outcome=m.branch?branches.get(m.branch):'include'
    if (outcome==='exclude') {omitted++;continue}
    paths++
    if (bounds) {
      const result=bounds(m)
      if (result) {
        const uncertain=outcome!=='include'&&['outside','excluded'].includes(result)
        add(uncertain?'conditional':result,m.line,uncertain?rules[result][1]:m.feature,m)
      }
    }
    if (/\b(?:bridge|overhang)\b/i.test(m.feature)) add('bridge',m.line,m.feature,m)
    if (/^support\b/i.test(m.feature)) add('support',m.line,m.feature,m)
  }
  if (!paths) gaps.push('No eligible marked paths in this selection.')
  if (omitted) gaps.push(omitted+' moves excluded by the selected branch policy.')
  return {items:[...groups.values()],paths,gaps}
}
