import { $, el, box, span, text, button, iconButton, dialog, row, mono, tool, notice } from './dom.js'
import { markerAt, home, current } from './projection.js'
import { clock } from './motion.js'
import { select } from './panels.js'

// This is a source-order display cursor, not a physics model or a clock.
// Every step is a wire record. No actions or G-code strings are evaluated.
export function sequence(job) {
  const all = []
  for (const [type, records] of [['marker',job.layers], ['branch',job.branches],
    ['selection',job.selections], ['target',job.targets], ['wait',job.waits],
    ['path',job.moves], ['issue',job.issues]]) {
    for (const item of records) if (item.line) all.push({ type, item })
  }
  return all.sort((a,b) => a.item.line - b.item.line)
}

function uncertain({ type, item }) {
  return type === 'target' && item.waits || type === 'branch' && item.outcome === 'unknown' ||
    type === 'issue' && item.code === 'unknown-dwell'
}

const tracks = [
  ['all','All events', () => true],
  ['path','Motions', e => e.type === 'path'],
  ['selection','Tool events', e => e.type === 'selection'],
  ['time','Waits & targets', e => e.type === 'target' || e.type === 'wait'],
  ['branch','Conditions', e => e.type === 'branch'],
  ['issue','Findings', e => e.type === 'issue']
]

function timing(s,d) {
  const t = d.job.timing
  const seconds = v => v.toFixed(2) + ' s'
  dialog('Motion estimates', box('hint', t.scope + '. Not elapsed time. No swap or heating allowance.'),
    row('Feed-only estimate',seconds(t.feed_s)),row('Stop at every vertex',seconds(t.rest_s)),
    row('Assumed acceleration', t.accel_mm_s2 + ' mm/s²'),
    row('Unresolved segments',t.unresolved), row('Requested dwell', seconds(t.requested_dwell_s)),
    row('Heater waits · duration unknown', t.heater_waits), row('Measured time','Unknown'),
    box('hint','Use the waits & targets track for individual source lines. Replay speed is in events per second, not machine speed.'),
    box('list short',d.job.targets.filter(v => v.waits).map(v =>
      button('Review wait L' + v.line, () => s.source(s.active,v.line),{},mono('L' + v.line),v.heater,' · unknown duration'))))
}

export function replay(s,d) {
  const all = sequence(d.job)
  if (!all.length) return notice('No addressable events to replay.')
  const indexed = new Map(d.paths.map(p => [p.m.line,p]))
  const saved = { scope:d.scope, mode:d.mode, nonDeposit:d.nonDeposit, feature:d.feature,
    tool:d.tool, index:d.index, pick:d.pick, focus:d.focus, camera:d.camera }
  const start = current(d)?.line ?? 1
  Object.assign(d, { mode:'paths', scope:'plate', feature:'', tool:null, nonDeposit:true, camera:home() })
  let rate = 12, index = 0, rows = all, handle
  const label = text('')
  const description = span('event-description')
  const progress = mono('')
  const slider = el('input', { type:'range', min:0, step:1, 'aria-label':'Event scrubber',
    oninput: e => seek(+e.target.value) })
  const previous = iconButton('prev','Previous event', () => seek(index-1))
  const next = iconButton('next','Next event', () => seek(index+1))
  const transport = box('with-icon')
  const speed = select('Replay speed','12',[1,4,12,60,240].map(n => [n,n + ' events/s']), value => {
    pause()
    rate = Number(value)
  })
  const available = tracks.filter(([, ,keep]) => all.some(keep))
  const track = select('Event track','all',available.map(([id,name]) => [id,name]), key => {
    rows = all.filter(available.find(t => t[0] === key)[2])
    const at = rows.findIndex(e => e.item.line >= d.until)
    seek(at < 0 ? rows.length - 1 : at)
  })
  const estimates = button('Motion estimates',() => { pause(); timing(s,d) },{ class:'time-est' },
    'Feed est. ' + d.job.timing.feed_s.toFixed(1) + ' s · ' + d.job.timing.heater_waits + ' heater waits')
  const panel = box('tape',
    box('between',transport,track,speed,span('grow'),estimates,iconButton('close','Exit replay',() => { exit(); s.refresh() })),
    box('tape-cursor', slider, progress),
    box('between', label, description, span('grow'), button('Current event source',() => {
      pause(); s.source(s.active,d.until)
    },{ class:'event-source' }, 'Source'), span('hint','Display only · totals unchanged')))

  function updateButtons() {
    const toggle = iconButton(handle ? 'pause' : 'play', handle ? 'Pause events' : 'Play events', play)
    transport.replaceChildren(previous,toggle,next)
  }

  function pause() {
    cancelAnimationFrame(handle)
    handle = null
    updateButtons()
  }

  function seek(position, running = false) {
    if (!running) pause()
    index = Math.min(rows.length-1, Math.max(0,position))
    const event = rows[index]
    const {item:e,type} = event
    d.pick = event
    d.until = e.line
    d.focus = type === 'path' ? indexed.get(e.line) || null : null
    d.index = e.layer === 0 ? -1 : markerAt(d.job.layers,e.line)
    const wait = uncertain(event)
    if (wait || index === rows.length-1) pause()
    slider.max = rows.length-1
    slider.value = index
    slider.setAttribute('aria-valuetext',type + ' · line ' + e.line)
    previous.disabled = index === 0
    next.disabled = index === rows.length-1
    progress.textContent = (index+1) + ' / ' + rows.length
    label.textContent = 'L' + e.line + ' · ' + type
    description.classList.toggle('unknown', wait)
    if (type === 'path') {
      const feed = e.feed_nm_min == null ? 'feed unknown' : (e.feed_nm_min / 1e6) + ' mm/min'
      description.textContent = tool(e.tool) + ' · ' + e.feature + ' · ' + feed
    } else if (type === 'selection') description.textContent = e.kind + ' · ' + tool(e.target)
    else if (wait) description.textContent = 'Paused · ' + (type === 'branch' ? 'condition unresolved' : 'wait duration unknown')
    else if (type === 'wait') description.textContent = 'Requested ' + e.seconds + ' s'
    else description.textContent = e.heater || e.code || e.label || ('Layer ' + e.id)
    s.refresh(true)
  }

  function play() {
    if (handle) return pause()
    if (index === rows.length-1) seek(0)
    if (index === rows.length-1) return
    const delta = clock()
    let credit = 0
    function tick(now) {
      credit += delta(now) * rate / 1000
      const advance = Math.floor(credit)
      if (advance) {
        credit -= advance
        let end = Math.min(index + advance, rows.length-1)
        // Even at 240 events/s, never advance past an unresolved wait.
        for (let i=index+1; i<end; i++) if (uncertain(rows[i])) { end = i; break }
        seek(end,true)
      }
      if (handle) handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)
    updateButtons()
  }

  function exit() {
    pause()
    Object.assign(d,saved)
    delete d.until
    s.tape = null
  }

  s.tape = { panel, pause, exit, play, get running() { return Boolean(handle) }, step: delta => seek(index+delta) }
  const at = rows.findIndex(e => e.item.line >= start)
  seek(at < 0 ? rows.length-1 : at)
}
