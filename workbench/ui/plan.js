// A plan is a value. Local UI, desktop host and optional agent tools use this
// same contract. Never deserialize a transformation matrix or slicer arguments.
import { poseMesh } from './mesh.js'
export const historyLimit=16
export const revisionLimit=512
export const axes = ['X', 'Y', 'Z']
export const initialPlan = () => ({ rotation: [0,0,0], scale: 1, layer: 0.2, infill: 15, support: false })
export const layers = [0.15,0.2,0.25]
export const fills = [10,15,20,30]
export const round = n => Math.round(n*1000)/1000
export const mm3 = size => size.map(round).join(' × ') + ' mm'
const defaultEnvelope = [215,215,250]
export const fits = (size,target) => (target?.envelopeMm ?? defaultEnvelope).every((max,i)=>size[i]<=max)
export const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)

function exact(v, fields) {
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(v)) ||
      Object.keys(v).length !== fields.length || !fields.every(k=>Object.hasOwn(v,k)))
    throw Error('Invalid fields for this operation.')
}
function bounded(n, lo, hi, label) {
  if (!Number.isFinite(n) || n < lo || n > hi) throw Error(label + ': use ' + lo + ' to ' + hi + '.')
  return n
}
export function checkedPlan(v) {
  exact(v, ['rotation','scale','layer','infill','support'])
  if (!Array.isArray(v.rotation) || v.rotation.length !== 3 || !layers.includes(v.layer) ||
    !fills.includes(v.infill) || typeof v.support !== 'boolean') throw Error('Unsupported print setup.')
  return { rotation: axes.map((a,i)=>bounded(v.rotation[i],-360,360,a+' degrees')),
    scale: bounded(v.scale,0.01,10,'Scale factor'), layer:v.layer, infill:v.infill, support:v.support }
}
export function settings({layer,infill,support}) {
  return {layer,infill,support}
}

// Keep unsupported choices visible until the user changes them.
export function setupIssue(plan,target) {
  if (!target) return ''
  const changes=[]
  if (!target.layers.includes(plan.layer)) changes.push('layer height')
  if (!target.fills.includes(plan.infill)) changes.push('infill')
  if (plan.support && !target.supports) changes.push('supports')
  return changes.length?'Change '+changes.join(', ')+' for '+target.slicerName+'.':''
}

// Contact is the area of coplanar mesh triangles, not adhesion or brim area.
export function preview(mesh, plan, target) {
  const p = checkedPlan(plan)
  const { vertices, size, metrics } = poseMesh(mesh,p.rotation,p.scale)
  return { vertices, size, inside: fits(size,target), base: round(metrics.contactArea) }
}

export function summary(mesh, p, view = preview(mesh,p), slice = null, target) {
  return { schema:'kessho.model/1', units:'mm', triangles:mesh.length/9,
    size:view.size.map(round), bedFaceAreaMm2:view.base, fitsEnvelope:fits(view.size,target),
    profile:target ? [target.printerName,target.slicerName+' '+target.version,target.material,
      target.nozzleMm+' mm nozzle'].join(' · ') : 'Ender-3 · PrusaSlicer · PLA · 0.4 mm nozzle',
    envelopeMm:[...(target?.envelopeMm ?? defaultEnvelope)],
    plan:checkedPlan(p), slice }
}

export function sliceFacts(job) {
  if (!job || !['partial','ok','complete'].includes(job.state)) return null
  return { layerCount:job.layers.length, declaredSeconds:job.declared_s ?? null,
    declaredGrams:job.declared_micro_g == null ? null : job.declared_micro_g/1e6,
    status:job.state, findings:job.issues.length }
}

function flatter(mesh, p, target) {
  // Test both signs. If heights match, prefer a broad coplanar face. We
  // don't claim this is best for strength, quality or unsupported regions.
  const candidates = [p.rotation,[0,0,0],[180,0,0],[90,0,0],[-90,0,0],[0,90,0],[0,-90,0]]
  let winner
  for (const rotation of candidates) {
    const {size,base,inside} = preview(mesh,{...p,rotation},target)
    if (!inside) continue
    if (!winner || size[2] < winner.height-1e-4 ||
      (Math.abs(size[2]-winner.height) <= 1e-4 && base > winner.base+.001))
      winner = {rotation,height:size[2],base}
  }
  if (!winner) throw Error('None of these poses fits. Check the scale and units.')
  return winner.rotation
}

export function propose(mesh, plan, action, target) {
  const start = checkedPlan(plan)
  const next = {...start,rotation:start.rotation.slice()}
  if (!action || typeof action !== 'object') throw Error('Choose a preparation action.')
  let title
  switch (action.op) {
    case 'rotate': {
      exact(action,['op','axis','degrees'])
      const i = axes.indexOf(action.axis)
      if (i < 0) throw Error('Choose X, Y or Z.')
      const angle = bounded(action.degrees,-360,360,'Degrees')
      next.rotation[i] = (next.rotation[i]+angle)%360
      title = 'Rotate ' + action.axis + ' by ' + angle + '°'
      break
    }
    case 'lay_flat':
      exact(action,['op'])
      next.rotation = flatter(mesh,next,target)
      title = 'Lay the part flat'
      break
    case 'reset_pose':
      exact(action,['op'])
      next.rotation = [0,0,0]
      next.scale = 1
      title = 'Restore the original pose'
      break
    case 'scale':
      exact(action,['op','percent'])
      next.scale = bounded(action.percent,1,1000,'Scale %')/100
      title = 'Scale to ' + action.percent + '%'
      break
    case 'infill':
      exact(action,['op','percent'])
      next.infill = action.percent
      title = 'Set infill to ' + action.percent + '%'
      break
    case 'layer':
      exact(action,['op','mm'])
      next.layer = action.mm
      title = 'Set layer height to ' + action.mm + ' mm'
      break
    case 'supports':
      exact(action,['op','enabled'])
      next.support = action.enabled
      title = 'Turn supports ' + (action.enabled ? 'on' : 'off')
      break
    default: throw Error('This is not an allowed preparation action.')
  }
  const result = checkedPlan(next)
  if (target && (action.op==='layer'&&!target.layers.includes(result.layer) ||
      action.op==='infill'&&!target.fills.includes(result.infill) ||
      action.op==='supports'&&result.support&&!target.supports))
    throw Error(setupIssue(result,target))
  const {size,inside,base} = preview(mesh,result,target)
  return { title, plan:result, size:size.map(round), inside, base, changed:!same(start,result) }
}

export const compactTime = s => s == null ? 'unknown' :
  [s>=3600 && Math.floor(s/3600)+'h',s>=60 && Math.floor(s/60)%60+'m',s%60+'s'].filter(Boolean).join(' ')
export function answer(f, topic) {
  const [x,y,z] = f.size
  switch (topic) {
    case 'envelope': return 'The '+f.profile.split(' · ')[0]+' preparation envelope is '+mm3(f.envelopeMm)+'. Check support clearance and the physical plate separately.'
    case 'size': return 'X ' + x + ' × Y ' + y + ' × Z ' + z + ' mm. ' +
      (f.fitsEnvelope ? 'It fits the preparation envelope.' : 'It exceeds the preparation envelope.') +
      ' STL has no units; this assumes millimetres.'
    case 'fit': return mm3(f.size) + (f.fitsEnvelope ? ' fits' : ' does not fit') +
      ' within the '+mm3(f.envelopeMm)+' preparation envelope. Check supports, clearance and adhesion separately.'
    case 'base': return 'About ' + f.bedFaceAreaMm2 + ' mm² of triangle faces lie on the plate in this pose. ' +
      'This is a mesh estimate, not an adhesion test.'
    case 'pose': {
      const intro = 'This pose is '+z+' mm tall. '
      if (!f.fitsEnvelope) return intro + 'It exceeds the preparation envelope. Check scale and units.'
      if (!f.bedFaceAreaMm2) return intro + 'No flat triangle faces touch the bed. Try “Lay it flat” to look for a wider base and a shorter build.'
      return intro + 'About '+f.bedFaceAreaMm2+' mm² of flat faces touch the plate. A wider footprint can help stability, but inspect the first layer and overhangs before deciding.'
    }
    case 'setup': return f.profile + '. ' + f.plan.layer + ' mm layers, ' + f.plan.infill +
      '% infill, supports ' + (f.plan.support ? 'on' : 'off') + '.'
    case 'slice':
      if (!f.slice) return 'No slice for this revision. Choose Slice plate to get layer count and slicer estimates.'
      return f.slice.layerCount + ' layers. Slicer estimates: ' + compactTime(f.slice.declaredSeconds) +
        (f.slice.declaredGrams == null ? ' · mass unknown.' : ' · ' + f.slice.declaredGrams + ' g.') +
        ' Not measured.' + (f.slice.status === 'partial' ? ' Analysis is partial; review findings in Inspect.' : '')
    default: return 'Ask for dimensions, fit, settings or slice time. Try “Lay it flat”, “Rotate X by 90°” or “Set infill to 20%”.'
  }
}
