import { throughLine } from './motion.js'

// Index the wire records for display. Never interpret a G-code command here.
export const home = () => ({ yaw: 0.32, pitch: 0.71, zoom: 1, x: 0, y: 0 })
export const valid = d => d && d.job.state !== 'invalid'
export const layer = d => d.job.layers[d.index]
export const layerLabel = (d, id, line) => id ? 'Layer ' + id :
  line < d.job.layers[0]?.line ? 'Preamble' : 'Unlayered'
export const declarations = (d, key) => d.job.facts.filter(f => f.key === key)
export const current = d => d.pick?.item
export const transitions = d => d.job.selections.filter(e => e.kind !== 'confirm')

export function markerAt(layers, line) {
  let start = 0, end = layers.length
  while (start < end) {
    const mid = (start + end) >>> 1
    if (layers[mid].line <= line) start = mid + 1
    else end = mid
  }
  return start - 1
}

export function inScope(d, p) {
  if (d.scope === 'plate') return true
  if (d.scope === 'part') return p.group === 'part' || p.group === 'support'
  return d.scope === p.group
}

export function matches(d, p) {
  return inScope(d, p) && (p.trace || d.nonDeposit) &&
    (!d.feature || d.feature === p.m.feature) && (d.tool == null || d.tool === p.m.tool)
}

export function linesFor(job, bytes) {
  if (job.state === 'invalid') return []
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  const lines = raw.split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  if (lines.length !== job.lines) throw Error('Source line count does not match receipt.')
  return lines
}

export function hasSegment(m) {
  const a=m.from_nm,b=m.to_nm
  return !!(m.xyz && a && b && (a.x!==b.x || a.y!==b.y || a.z!==b.z))
}

// Conditional AMS setup can leave the logical tool and recovery state
// unresolved. A positive signed E command is still available for display,
// but it must never contribute to an advance or a material estimate.
const positiveEOnly=job=>!job.advances_known &&
  !!job.facts?.some(f=>f.key==='import_printer' && f.value==='p1s')
const trace=(m,positive)=>positive ? m.layer>0 && m.e_nm>0 : m.advance_nm>0
export function hasPreviewPath(job) {
  const positive=positiveEOnly(job)
  return job.moves.some(m=>trace(m,positive) && hasSegment(m))
}

// Preview only. Use the native signed turn and sample count. Interpolate
// the small, accepted radius discrepancy and pin both commanded endpoints.
function curvePoints({a,b,m:{arc}}) {
  const i=arc.i_nm/1e6, j=arc.j_nm/1e6
  const cx=a[0]+i, cy=a[1]+j
  const r=Math.hypot(i,j), dr=Math.hypot(b[0]-cx,b[1]-cy)-r
  const start=Math.atan2(-j,-i)
  const points=[a]
  for (let k=1;k<arc.pieces;k++) {
    const f=k/arc.pieces, theta=start+arc.sweep_rad*f
    points.push([cx+(r+dr*f)*Math.cos(theta),cy+(r+dr*f)*Math.sin(theta),a[2]])
  }
  points.push(b)
  return points
}

function indexPaths(job,positive) {
  const roles = positive?new Map(job.facts.filter(f=>f.key.startsWith('role:')).map(f=>[f.key.slice(5),f.value])):
    new Map(job.buckets.map(b => [b.tool + '/' + b.feature, b.group]))
  const paths = []
  for (const m of job.moves) {
    const a = m.from_nm, b = m.to_nm
    if (!hasSegment(m)) continue
    const v = p => [p.x / 1e6, p.y / 1e6, p.z / 1e6]
    const path = { m, a: v(a), b: v(b), trace: trace(m,positive),
      group: roles.get(positive?m.feature:m.tool + '/' + m.feature) || 'other',
      index: m.layer === 0 ? -1 : markerAt(job.layers, m.line) }
    if (!m.arc) paths.push(path)
    else {
      const points=curvePoints(path)
      for (let piece=0;piece<m.arc.pieces;piece++)
        paths.push({...path,points,piece,a:points[piece],b:points[piece+1]})
    }
  }
  return paths
}

export function project(job, input) {
  const positive=positiveEOnly(job)
  const paths = job.state === 'invalid' ? [] : indexPaths(job,positive)
  const d = { job, source: linesFor(job, input.bytes), paths, positive,
    name: input.name, sample: input.sample, camera: home(),
    scope: !input.sample && paths.some(p => p.trace && p.group === 'part') ? 'part' : 'plate',
    mode: input.sample ? 'paths' : 'cut', clip: 0.47, feature: '', tool: null,
    nonDeposit: !paths.some(p => p.trace), index: -1, pick: null, focus: null }
  if (!valid(d)) return d
  // A scrub should touch one layer, not scan a hundred thousand motions.
  d.byLayer = new Map()
  if (positive) d.traceCounts = new Uint32Array(job.layers.length)
  for (const p of paths) {
    if (!d.byLayer.has(p.index)) d.byLayer.set(p.index, [])
    d.byLayer.get(p.index).push(p)
    if (positive && p.trace && !p.piece && p.index>=0) d.traceCounts[p.index]++
  }
  const middle = Math.max(0, Math.ceil(job.layers.length / 2) - 1)
  const sparse = job.layers.findIndex(l => l.buckets.some(b => b.feature === 'Sparse infill'))
  seek(d, sparse >= 0 ? sparse : middle)
  if (input.sample) choose(d, 'selection', transitions(d).find(e => e.kind === 'change'))
  return d
}

export function visibleLayer(d) {
  return (d.byLayer.get(d.index) || []).filter(p => matches(d, p))
}

export function seek(d, index) {
  d.index = Math.min(d.job.layers.length - 1, Math.max(0, index))
  const visible = visibleLayer(d)
  const sparse = visible.filter(p => p.m.feature === 'Sparse infill' && p.trace)
  const candidates = sparse.length ? sparse : visible.filter(p => p.trace)
  // Prefer a point in the revealed half, not the first command under a cap.
  const center = p => p.a[0] + p.b[0]
  candidates.sort((a,b) => center(a) - center(b))
  const selected = candidates[Math.floor(candidates.length / 4)] || visible[0]
  d.focus = selected || null
  d.pick = selected ? { type: 'path', item: selected.m } :
    layer(d) ? { type: 'marker', item: layer(d) } : null
}

// A selection is a source event, not a fabricated XYZ point. Only highlight
// the next resolved positive path before another logical selection.
export function following(d, event) {
  const next = d.job.selections.find(e => e.line > event.line && e.kind !== 'confirm')
  return d.paths.find(p => p.m.advance_nm>0 && p.m.line > event.line &&
    (!next || p.m.line < next.line) && p.m.tool === event.target)
}

export function choose(d, type, item) {
  if (!item || !valid(d)) return
  d.pick = { type, item }
  if (type === 'selection' || type === 'path' || type === 'marker')
    d.index = item.layer === 0 ? -1 : markerAt(d.job.layers, item.line)
  // Paths are source ordered. Lower bound keeps the first segment if
  // several drawable pieces correspond to the same instruction.
  const path = d.paths[throughLine(d.paths, item.line - 1)]
  d.focus = type === 'selection' ? following(d, item) || null :
    path?.m.line === item.line ? path : null
  if (d.focus) {
    if (!inScope(d, d.focus)) {
      d.scope = ['part', 'tower'].includes(d.focus.group) ? d.focus.group : 'plate'
      d.camera = home()
    }
    if (!matches(d, d.focus)) {
      d.feature = ''
      d.tool = null
      if (!d.focus.trace) d.nonDeposit = true
    }
  }
}

export function address(d, line) {
  if (!Number.isInteger(line) || line < 1 || line > d.source.length) return
  const j = d.job
  for (const [type, list] of [['selection', j.selections], ['path', j.moves], ['marker', j.layers],
    ['issue', j.issues], ['branch', j.branches], ['fact', j.facts]]) {
    const item = type === 'path' ? list[markerAt(list, line)] : list.find(it => it.line === line)
    if (item?.line === line) return choose(d, type, item)
  }
  choose(d, 'source', { line })
}
