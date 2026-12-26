import { $, box, span, text, mono, button, iconButton, el, glyph, letter, nth,
  mm, duration, section, row, dialog, tool } from './dom.js'
import { current, choose, layer, layerLabel, transitions, declarations, home } from './projection.js'
import { codeBlock } from './panels.js'
import { markers, selectionLabel } from './timeline.js'

const explicit = 'Derived from resolved positive E after per-tool recovery; not the whole job.'
const request = 'Requested in selection commands. Never add this length to explicit E.'
const price = 'Estimated on explicit E only. Uses declared diameter and density plus the stated rates, not physical usage.'
const fields = {
  changes: ['Tool changes', 'Derived · initial load, repeats and confirmations are not additional changes.'],
  advance_nm: ['Explicit advance', explicit],
  part_nm: ['Part advance', explicit, 'part'],
  tower_nm: ['Tower advance', explicit, 'tower'],
  support_nm: ['Support advance', explicit, 'support'],
  change_nm: ['Change requests', request],
  load_nm: ['Initial requests', request],
  declared_s: ['Slicer time', 'Declared duration. Not elapsed time. No additional waits or motion estimates added.', 'normal_time'],
  declared_micro_g: ['Slicer mass', 'Declared job mass; never attributed to measured waste.', 'total_g'],
  estimated_g: ['Estimated mass', 'Estimated on supported advances using declared diameter and density.'],
  priced: ['Estimated cost', price],
  measured_g: ['Measured mass', 'Unknown. No physical attempt or scale reading is linked.']
}

function metric(obj, key, delta = false, compact = false) {
  const value = obj[key]
  if (value == null) return 'Unknown'
  if (!delta) {
    if (key === 'changes' && !obj.changes_known) return 'Unknown'
    if (['change_nm','load_nm'].includes(key) && (!obj.requests_known || !obj.request_count)) return 'Unknown'
    if (['advance_nm','part_nm','tower_nm','support_nm'].includes(key) && !obj.advances_known) return 'Unknown'
    if (fields[key][2] && key.endsWith('_nm') && obj.unclassified_nm) return 'Unknown'
  }
  const sign = value < 0 ? '−' : delta && value > 0 ? '+' : ''
  const n = Math.abs(value)
  if (key === 'declared_s') return sign + duration(n)
  if (key === 'changes') return sign + n
  if (key === 'priced') return sign + obj.currency + ' ' + n.toFixed(compact ? 3 : 6)
  if (key === 'estimated_g') return sign + n.toFixed(compact ? 3 : 6) + ' g'
  if (key === 'declared_micro_g') return sign + (n / 1e6).toFixed(2) + ' g'
  return sign + (compact && n >= 100000000 ? (n / 1e9).toFixed(3) + ' m' : mm(n, compact ? 2 : 5))
}

function anchors(d, key) {
  const j = d.job
  if (key === 'measured_g') return []
  if (key.startsWith('declared_')) {
    return declarations(d,fields[key][2]).map(f => [f.line,f.value])
  }
  if (['changes','change_nm','load_nm'].includes(key)) {
    return transitions(d).filter(e => key === 'load_nm' ? e.kind === 'load' : e.kind === 'change')
      .map(e => [e.line, selectionLabel(e)])
  }
  const terms = j.buckets.filter(b => !fields[key][2] || fields[key][2] === b.group)
    .map(b => [b.first, tool(b.tool) + ' · ' + b.feature + ' · L' + b.first + '–' + b.last])
  if (key === 'estimated_g' || key === 'priced') {
    for (const t of j.tools) {
      if (t.diameter_line) terms.unshift([t.diameter_line, tool(t.id) + ' · diameter ' + t.diameter_mm + ' mm'])
      if (t.density_line) terms.unshift([t.density_line, tool(t.id) + ' · density ' + t.density_g_cm3 + ' g/cm³'])
    }
  }
  return terms
}

function evidence(s, key) {
  const c = s.report.comparison
  const notes = box('evidence-table')
  s.docs.forEach((d,i) => {
    const list = anchors(d,key)
    notes.append(box('eyebrow', letter(i) + ' · ' + d.name), mono(d.job.sha256),
      row(fields[key][0],metric(d.job,key)),
      button('Review ' + letter(i) + ' findings', () => { s.activate(i); s.warnings() }, { class: 'review' },
        glyph('warning'), d.job.state + ' · ' + d.job.tower_basis + ' · ' + d.job.issues.length + ' findings'),
      box('list short', list.length ? list.map(([line,name]) =>
        button('See ' + letter(i) + ' line ' + line, () => s.source(i,line), {}, mono('L' + line), span('',name))) :
        span('hint', 'No contributing lines supplied. Unknown is not zero.')))
  })
  dialog(fields[key][0] + ' · B − A', box('quantity', text(metric(c,key,true))),
    box('hint', fields[key][1]), key === 'priced' ?
      button('Edit pricing assumptions', s.settings, { class: 'secondary' },
        s.rate ? s.rate + ' CAD/kg · T0 & T1' : 'Set a rate for T0 & T1') : null,
    notes, box('hint', c.verdict), button('All differences', () => all(s), { class: 'secondary' }))
}

function entry(s, key) {
  const c = s.report.comparison
  const value = metric(c,key,true,true)
  return button('Explain ' + fields[key][0], () => evidence(s,key),
    { class: 'row delta', 'data-metric': key },
    span('',fields[key][0]), span(value === 'Unknown' ? 'unknown' : '',value))
}

function all(s) {
  const c = s.report.comparison
  dialog('All differences · B − A', box('hint', c.profiles + ' · ' + c.link_rule),
    Object.keys(fields).map(key => entry(s,key)), box('hint', c.verdict),
    button('View profile evidence', () => profiles(s), { class: 'secondary' }))
}

function profiles(s) {
  const c = s.report.comparison
  dialog('Comparison scope', text(c.profiles),
    box('hint', c.same_bytes ? 'Both inputs have identical bytes.' :
      'Different input bytes. Matching declarations do not establish identical settings, model identity or cause.'),
    c.different.length ? box('hint', 'Different: ' + c.different.join(', ')) : null,
    c.missing.length ? box('hint', 'Unavailable: ' + c.missing.join(', ')) : null,
    box('hint', c.link_rule + '. Cameras share orientation and normalized pan/zoom, each fitted to its own visible bounds.'),
    box('list', s.docs.flatMap((d,i) => d.job.facts.map(f =>
      button(letter(i) + ' ' + f.key, () => f.line ? s.source(i,f.line) : s.settings(), {},
        mono(letter(i) + (f.line ? ' L' + f.line : ' · assumed')), box('stack', text(f.key), span('',f.value)))))),
    box('hint', c.verdict))
}

function frameChoice(s) {
  dialog('Camera and object frames',
    box('hint', 'Default: compare the printed orientations in common XYZ axes, with each view centered and fitted independently. No correspondence between surfaces or layer numbers is inferred.'),
    box('hint', 'For a known +90° X pose of B, undo that rotation about the model bounds for viewing only. This does not register exact vertices, transform tower moves or change any receipt.'),
    button('Use plate axes', () => { $('dialog').close(); s.frame(false) }, { class: 'secondary' }),
    button('Undo +90° X on model B', () => { $('dialog').close(); s.frame(true) },
      { class: 'secondary', disabled: !s.docs.every(d => d.paths.some(p => p.group === 'part')) }))
}

export function linkEvent(s, i, item) {
  const c = s.report.comparison
  const pair = c.links.find(link => link[nth(i)] === item.line)
  const j = 1-i
  const peer = s.docs[j]
  const linked = pair && peer.job.selections.find(e => e.line === pair[nth(j)])
  if (linked) {
    choose(peer, 'selection', linked)
    peer.mode = peer.focus?.index > peer.index ? 'solid' : 'paths'
  } else {
    peer.focus = null
    peer.pick = null
  }
  if (s.docs.some(d => d.scope !== 'part')) s.aligned = false
  s.paired = Boolean(linked)
  if (s.linked) peer.camera = { ...s.docs[i].camera }
}

export function compareHead(s) {
  const models = button('Reset model views', () => s.frame(false), { class: 'reset-model' },
    glyph('compare'), 'Reset model views')
  const frame = button('Camera and object frames', () => frameChoice(s), { class: 'frame' },
    s.aligned ? 'B −90° X · display only' : 'Plate axes', glyph('down',14))
  const link = button('Toggle linked orbit', s.link, { class: 'secondary linked', 'aria-pressed': s.linked },
    glyph('orbit'), s.linked ? 'Linked orbit' : 'Independent')
  const active = s.docs[s.active]
  const filter = iconButton('settings','Filter active view',s.filter,
    { 'aria-pressed': !!(active.feature || active.tool != null || active.nonDeposit) })
  return [models, span('grow'), frame, filter, iconButton('fit', 'Fit both views', () => {
    s.docs.forEach(d => { d.camera = home() }); s.refresh()
  }), link]
}

export function overlay(s,i) {
  const d = s.docs[i], j = d.job
  const active = i === s.active
  const selected = current(d)
  const card = (key,label) => button('Explain ' + letter(i) + ' ' + fields[key][0], () => evidence(s,key),
    { class: 'stat', 'data-metric': key }, span('',label), text(metric(j,key,false,true)))
  const note = selected ? 'L' + selected.line + (d.focus && d.focus.m.line !== selected.line ?
    ' · path L' + d.focus.m.line : '') : j.layers.length + ' layers · ' + j.state
  const name = button('Focus ' + letter(i), () => s.activate(i), { class: 'pair-name', 'aria-pressed': active },
    text(letter(i)), span('', d.name), mono(d.feature || (d.scope === 'part' ? 'Model' : d.scope === 'tower' ? 'Tower' : 'Plate')))
  const source = button('Selected source ' + letter(i), () => s.source(i,selected?.line || 1),
    { class: 'micro', 'data-line': selected?.line }, mono(note),
    span('', s.paired && d.pick?.type === 'selection' ? 'Event link' : j.tower_basis))
  const stats = box('stats', card('advance_nm','Explicit E'), card('declared_s','Slicer time'),
    card('priced','Est. cost'), source)
  const index = d.index
  const short = box('pair-slider',
    button('Show full ' + letter(i), () => s.full(i),{},
      d.mode === 'solid' ? 'All layers' : layerLabel(d, layer(d)?.id, selected?.line)),
    el('input', { type: 'range', min:0, max:Math.max(0,j.layers.length-1), value:d.mode === 'solid' ? Math.max(0,j.layers.length-1) : Math.max(0,index),
      disabled: !j.layers.length, 'aria-label':'Layer scrubber ' + letter(i),
      'aria-valuetext': d.mode === 'solid' ? 'All layers' : mm(layer(d)?.z_nm),
      oninput: e => s.scrubPair(i,+e.target.value) }),
    span('', d.mode === 'solid' ? 'Full' : mm(layer(d)?.z_nm)))
  return [name, short, stats]
}

export function differencePanel(s) {
  const d = s.docs[s.active]
  const c = s.report.comparison
  const title = box('panel-head', text('Difference inspector'), iconButton('settings','Edit assumptions',s.settings))
  const prepared = s.inputs.every(f=>f.link&&f.plan) && c.declared_s!=null
  const lead = section('B minus A', prepared ?
    button('Explain Slicer time',()=>evidence(s,'declared_s'),{class:'headline sliceTime','data-metric':'declared_s'},
      text(metric(c,'declared_s',true)),span('','estimate')) :
    button('Explain Tool changes', () => evidence(s,'changes'),
    { class: 'headline', 'data-metric': 'changes' }, text(metric(c,'changes',true)),
    span('', c.changes == null ? '' : 'tool changes')),
    button('Profile comparison', () => profiles(s), { class: 'review' }, c.profiles, glyph('down',14)),
    box('hint', prepared ? 'Slicer estimates, not measured times.' : c.changes == null ? 'Not resolved · inspect branch assumptions.' :
      'No geometric or layer alignment inferred.'))
  const deltas = section(box('between','Differences',iconButton('plus','All differences', () => all(s))),
    ...['advance_nm','change_nm','declared_s','declared_micro_g','priced','measured_g'].map(k => entry(s,k)))
  const e = current(d)
  const changes = new Set(d.job.selections.filter(v => v.kind === 'change').map(v => v.line))
  const first = c.links.find(link => changes.has(link[nth(s.active)]))
  const preview = first ? button('Trace first linked change', () => s.at(s.active, first[nth(s.active)]),
    { class: 'jump' }, glyph('branch'), box('stack', text('Trace first linked change'),
    mono('A L' + first.a + ' ↔ B L' + first.b))) : null
  const selected = e ? box('stack selection', text(letter(s.active) + ' / ' +
    (e.layer ? 'Layer ' + e.layer + ' · ' : '') + 'L' + e.line), span('', d.pick.type === 'selection' ?
      selectionLabel(e) + (s.paired ? ' · linked' : ' · no peer') : e.code || e.feature || e.key || 'Source')) :
    (prepared ? button('Review slicer times',()=>evidence(s,'declared_s'),{class:'jump'},glyph('source'),'Trace both estimates') : null) ||
    preview || box('hint', c.changes == null ? 'No reliable change sequence. Inspect the findings or revise assumptions.' :
      'No shared change link. Select a source event independently.')
  return [title, lead, deltas, section(box('between','Selected evidence',
    iconButton('source','Inspect selected source', () => s.source(s.active,e?.line || 1))), selected,
    e ? codeBlock(s,s.active) : null,
    box('tools', button('Tool events', s.events, { class: 'secondary' }, glyph('branch'), 'Events'),
      button('Warnings', s.warnings, { class: 'secondary' },glyph('warning'), 'Issues')),
    box('hint verdict', c.verdict),
    button('Open in Inspect', s.inspect, { class: 'secondary expand' }, glyph('source'), 'Open in Inspect'))]
}

export function compareTimeline(s) {
  if (s.inputs.every(f=>f.link&&f.plan) && s.inputs[0].modelSha===s.inputs[1].modelSha) {
    const max=Math.max(1,...s.docs.map(d=>d.job.layers.length))
    const lines=s.docs.map((d,i)=>{
      const plan=s.inputs[i].plan, n=d.job.layers.length
      const bar=el('i')
      bar.style.width=n/max*100+'%'
      return button('Inspect slice '+letter(i),()=>{s.activate(i);s.inspect()},{class:'sliceTrack'},
        text(letter(i)),span('sliceHeight',plan.layer.toFixed(2)+' mm'),
        span('trackOptions',plan.infill+'% · supports '+(plan.support?'on':'off')),
        box('sliceBar',bar),text(n+' layers'))
    })
    return box('comparison-time sliceTracks',box('between',box('eyebrow','Layer count'),
      span('hint','Same source STL · independent slices')),lines)
  }
  const byLine = s.docs.some(d => !d.job.layers.length ||
    d.job.selections.some(e => e.kind === 'change' && !e.layer))
  const line = (d,i) => box('event-track', button('Events ' + letter(i), () => {
    s.activate(i); s.events()
  }, {}, text(letter(i))), markers(s,i,byLine), mono(metric(d.job,'changes')))
  return box('comparison-time', box('between', box('eyebrow', 'Logical tool changes'),
    span('hint', byLine ? 'Source positions · layer evidence incomplete' :
      'Independent layer positions · select a mark')),
    s.docs.map(line))
}
