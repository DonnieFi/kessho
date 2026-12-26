// Display only. A frame may end inside a resolved path, never between paths.
// Distance controls *visual* progress within a layer, not simulated print time.
export function trail(paths) {
  let length = 0
  const ends = paths.map(({a,b}) => {
    length += Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2])
    return length
  })
  return { paths, ends, length }
}

export function reveal({paths, ends, length}, progress) {
  if (!length) return null
  const at = Math.min(1,Math.max(0,progress)) * length
  let lo = 0, hi = ends.length-1
  while (lo < hi) {
    const mid = (lo+hi) >>> 1
    if (ends[mid] < at) lo = mid + 1
    else hi = mid
  }
  const start = lo ? ends[lo-1] : 0
  const tip={line: paths[lo].m.line, t: (at-start)/(ends[lo]-start)}
  if (paths[lo].piece!=null) tip.piece=paths[lo].piece
  return tip
}

export function throughLine(paths, line) {
  let lo = 0, hi = paths.length
  while (lo < hi) {
    const mid = (lo+hi) >>> 1
    if (paths[mid].m.line <= line) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Returning to a hidden tab must not skip a whole print or a stop marker.
export function clock() {
  let last
  return now => {
    const dt = Math.max(0,Math.min(80, now-(last ?? now)))
    last = now
    return dt
  }
}
