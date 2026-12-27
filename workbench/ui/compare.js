import { $, box, span, text, mono, button, iconButton, el, glyph, letter, nth,
  mm, grams, duration, section, row, dialog, tool } from './dom.js'
import { current, choose, layer, layerLabel, transitions, declarations, home } from './projection.js'
import { codeBlock } from './panels.js'
import { markers, selectionLabel } from './timeline.js'
import { pathDiff } from './path-diff.js'
import { scenarioButton } from './scenarios.js'
import { showInsights } from './insights.js'
import { alignment } from './priorities.js'
import { adapters, printerNames } from './adapters.js'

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
  if (key === 'declared_micro_g') return sign + grams(n / 1e6)
  return sign + (compact && n >= 100000000 ? (n / 1e9).toFixed(3) + ' m' : mm(n, compact ? 2 : 5))
}

function anchors(d, key) {
  const j = d.job
  if (key === 'measured_g') return []
  if (key.startsWith('declared_')) {
    const lines=declarations(d,fields[key][2]).map(f => [f.line,f.value])
    if (key==='declared_s') {
      for (const f of declarations(d,'model_time')) {
        const total=lines.find(a=>a[0]===f.line)
        if (total) total[1]='Total '+total[1]+' · model only '+f.value
        else lines.push([f.line,'Model only '+f.value])
      }
    }
    return lines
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
    notes, box('hint', verdict(s)), button('All differences', () => all(s), { class: 'secondary' }))
}

function verdict(s) {
  return s.sliceComparison?.()?
    'Studio verified the shared source STL. Print quality, physical results and the cause of any difference remain unverified.':
    s.report.comparison.verdict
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
    Object.keys(fields).map(key => entry(s,key)), box('hint', verdict(s)),
    insightButton(s,s.sliceComparison?.()),
    button('View profile evidence', () => profiles(s), { class: 'secondary' }))
}

const settingFields={
  solidInfill:'Solid infill',seamGap:'Seam gap',preciseOuterWall:'Precise outer wall',
  loadSeconds:'Load allowance · s',unloadSeconds:'Unload allowance · s',
  travelJerk:'Travel jerk · mm/s',accelToDecel:'Accel to decel',
  layerHeight:'Layer height · mm',firstLayerHeight:'First layer · mm',infillPercent:'Infill · %',
  infillPattern:'Infill pattern',walls:'Wall loops',topLayers:'Top layers',bottomLayers:'Bottom layers',
  support:'Supports',supportType:'Support type',outerWallSpeed:'Outer wall · mm/s',innerWallSpeed:'Inner wall · mm/s',
  travelSpeed:'Travel · mm/s',maxVolumetricSpeed:'Volume limit · mm³/s',arcFitting:'Arc fitting',
  filamentType:'Material',filamentDensity:'Density · g/cm³',filamentDiameter:'Filament · mm',
  nozzleDiameter:'Nozzle · mm',bedType:'Plate',gcodeFlavor:'G-code flavor'
}

function nativeGaps(s) {
  const {scope,sides,counts}=s.adapterComparison
  const names={source:'source mesh',pose:'pose',printer:'printer',requested:'requested settings'}
  const factors=Object.keys(names).filter(k=>!scope[k]).map(k=>names[k])
  const summary=factors.length?'Different '+factors.join(', ')+'.':
    'Same source mesh, pose, printer and requested settings. Native defaults can still differ.'
  const label=(side,i)=>{
    const [slicer,printer]=side.target.split('-')
    const engine=adapters.find(a=>a.id===slicer)
    return letter(i)+' · '+printerNames[printer]+' · '+engine.name+' '+(side.version??'Unknown build')
  }
  const status=side=>side.profile==='ini'?'Ender-3 INI · selected settings only':
    side.profile==='unavailable'?'Native inputs unavailable':
    (side.profile==='historical'?'Historical':'Verified')+' inputs · '+
      (side.originals?'original files available':'inheritance unavailable')
  const row=(title,n)=>el('tr',{},el('th',{scope:'row'},title),
    ...['onlyA','changed','onlyB','equal'].map(key=>el('td',{class:n?.[key]&&key!=='equal'?'gap':''},n?.[key]??'—')))
  const group=(key,title)=>['machine','process','filament'].map(k=>row(title+' · '+k,counts[key][k]))
  dialog('Native profile gaps',box('hint',summary),
    ...sides.map((side,i)=>box('hint',text(label(side,i)),el('br'),status(side),
      mono(' · '+s.docs[i].job.sha256.slice(0,12)))),
    counts?el('table',{class:'adapterGaps'},el('thead',{},el('tr',{},
      ...['Native fields','A only','Changed','B only','Equal'].map(title=>el('th',{},title)))),
      el('tbody',{},...group('inherited','Inherited'),...group('defaults','Stock'),row('Studio overrides',counts.overlays),
        ...group('sent','Sent'),row('Resolved by slicer',counts.effective))):
      el('p',{},'A full comparison needs the native machine, process and filament inputs for both slices.'),
    box('hint','Each row compares top-level keys at one stage. Changed means the same key has different JSON values. '+
      'Counts include metadata and scripts. Do not add rows. A dash means unavailable. Matching fields do not establish identical behavior.'),
    button('View profile evidence',()=>profiles(s),{class:'secondary'}))
}
const nativeButton=s=>s.adapterComparison?button('Native profile gaps',()=>nativeGaps(s),{class:'secondary'}):null

function effectiveSettings(s) {
  const format=v=>v==null?'Unknown':Array.isArray(v)?v.join(' / '):typeof v==='boolean'?v?'On':'Off':String(v)
  const rows=Object.entries(settingFields).flatMap(([key,label])=>{
    const values=s.inputs.map(f=>f.settings?.[key])
    if (values.every(v=>v==null)) return []
    const [a,b]=values.map(format)
    const different=a!==b&&values.every(v=>v!=null)
    return [box('settingsRow'+(different?' changed':values.some(v=>v==null)?' missing':''),span('',label),text(a),text(b))]
  })
  const priority=r=>r.classList.contains('changed')?2:r.classList.contains('missing')?1:0
  rows.sort((x,y)=>priority(y)-priority(x))
  dialog('Slicer settings',box('hint','Selected values from the resolved presets. Differences appear first. Load and unload allowances are profile inputs, not measured times. A single setting cannot explain the entire difference.'),
    nativeButton(s),
    box('settingsRow',text('Setting'),s.inputs.map((f,i)=>text(letter(i)+' · '+(f.target?.slicerName??'PrusaSlicer')))),rows,
    button('View profile evidence',()=>profiles(s),{class:'secondary'}))
}

// Only display native declaration records. Similar field names from two
// vendors may have different units, scope or meanings.
const declaredKeys=[
  'layer_height','initial_layer_print_height','first_layer_height','sparse_infill_density','fill_density',
  'sparse_infill_pattern','fill_pattern','internal_solid_infill_pattern','wall_loops','perimeters','seam_gap',
  'enable_support','support_material','support_type','outer_wall_speed','inner_wall_speed','travel_speed',
  'travel_jerk','filament_max_volumetric_speed','machine_load_filament_time','machine_unload_filament_time',
  'nozzle_diameter','filament_type','filament_diameter','filament_density','curr_bed_type','gcode_flavor'
]
function declaredSettings(s) {
  const cell=(i,key,facts)=>{
    if (facts.length!==1 || !facts[0].value) return span('hint',facts.length>1?'Multiple declarations':'Unknown')
    const {line,value}=facts[0]
    return button('See '+letter(i)+' '+key+' line '+line,()=>s.source(i,line),{class:'settingSource'},
      text(value),mono('L'+line))
  }
  const changed=s.report.comparison.different
  const rows=declaredKeys.filter(k=>s.docs.some(d=>declarations(d,k).length))
    .sort((a,b)=>Number(changed.includes(b))-Number(changed.includes(a)))
    .map(key=>box('settingsRow'+(changed.includes(key)?' changed':''),span('',key),
      s.docs.map((d,i)=>cell(i,key,declarations(d,key)))))
  dialog('Declared settings',box('hint','Selected fields from each export, with different values first. Select a value to see its source. Names, units and rounding can vary by slicer.'),
    box('settingsRow',text('Source field'),s.docs.map((d,i)=>text(letter(i)+' · '+d.name))),rows,
    button('View profile evidence',()=>profiles(s),{class:'secondary'}))
}
function declarationsButton(s) {
  return s.docs.some(d=>d.job.facts.some(f=>declaredKeys.includes(f.key)))?
    button('Compare declared settings',()=>declaredSettings(s),
      {class:'review'},glyph('settings',15),'Compare declared settings',glyph('down',13)):null
}

function profiles(s) {
  const c = s.report.comparison
  const pair=s.sliceComparison?.()
  dialog('Comparison scope', text(c.profiles),
    declarationsButton(s),nativeButton(s),
    pair?box('stack',text(scopeNote(pair)),mono('STL SHA-256 '+s.inputs[0].modelSha),
      ...s.inputs.map(({target,plan},i)=>box('stack',
        text(letter(i)+' · '+(target?target.printerName+' · '+target.slicerName+' '+target.version:
          'Creality Ender-3 · PrusaSlicer 2.9.2')),
        span('hint','XYZ '+plan.rotation.join('°, ')+'° · scale ×'+plan.scale+' · '+plan.layer+' mm layers · '+
          plan.infill+'% infill · supports '+(plan.support?'on':'off')),
        mono('G-code SHA-256 '+s.docs[i].job.sha256)))):null,
    box('hint', c.same_bytes ? 'Both inputs have identical bytes.' : pair?'The exports have different bytes.':
      'Different input bytes. Matching declarations do not establish identical settings, model identity or cause.'),
    c.different.length ? box('hint', 'Different: ' + c.different.join(', ')) : null,
    c.missing.length ? box('hint', 'Unavailable: ' + c.missing.join(', ')) : null,
    box('hint', c.link_rule + '. Cameras share orientation and normalized pan/zoom, each fitted to its own visible bounds.'),
    box('list', s.docs.flatMap((d,i) => d.job.facts.map(f =>
      button(letter(i) + ' ' + f.key, () => f.line ? s.source(i,f.line) : s.settings(), {},
        mono(letter(i) + (f.line ? ' L' + f.line : ' · assumed')), box('stack', text(f.key), span('',f.value)))))),
    box('hint', verdict(s)))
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
  const target=s.inputs[i]?.target
  const caption=target && d.name.startsWith(target.slicerName+' · ')?target.slicerName:d.name
  const name = button('Focus ' + letter(i), () => s.activate(i), { class: 'pair-name', 'aria-pressed': active,
    title:target?target.printerName+' · '+target.slicerName+' '+target.version:d.name },
    text(letter(i)), span('',caption), mono(d.feature || (d.scope === 'part' ? 'Model' : d.scope === 'tower' ? 'Tower' : 'Plate')))
  const basis=j.tower_basis==='not-cc2'?j.sha256.slice(0,10):j.tower_basis
  const source = button('Selected source ' + letter(i), () => s.source(i,selected?.line || 1),
    { class: 'micro', 'data-line': selected?.line }, mono(note),
    span('', s.paired && d.pick?.type === 'selection' ? 'Event link' : basis))
  const estimates=estimateView(s)
  const stats = box('stats', estimates?card('declared_micro_g','Slicer mass'):card('advance_nm','Explicit E'),
    card('declared_s','Slicer time'),estimates&&j.priced==null?
      button('Explain '+letter(i)+' layer markers',()=>layerEvidence(s),{class:'stat'},
        span('','Layer markers'),text(j.layers.length||'Unknown')):card('priced','Est. cost'), source)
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

// Local mesh identity comes only from Studio. Imported files may still
// supply estimates, but cannot establish common geometry or requested setup.
function estimateView(s) {
  // An unresolved tower branch can leave one observed tool with zero
  // observed changes. The other selections may still exist.
  return s.inputs.every(f=>f.link && f.plan) ||
    s.docs.every(d=>d.positive || d.job.changes_known && d.job.tools.length===1 && d.job.changes===0) &&
    s.docs.some(d=>d.job.declared_s!=null || d.job.declared_micro_g!=null)
}

function scopeNote(pair) {
  if (!pair) return 'Imported exports. Model identity, pose and requested settings are unverified.'
  const changes=[]
  if (pair.a.target?.printer!==pair.b.target?.printer) changes.push('printer')
  if (!pair.samePose) changes.push('pose')
  if (!pair.sameSettings) changes.push('requested settings')
  return changes.length?'Same STL. Differences include '+changes.join(', ')+'.':
    'Same STL, printer, pose and requested settings.'
}

function layerEvidence(s) {
  const sources=s.docs.map((d,i)=>{
    const markers=d.job.layers
    return box('stack',text(letter(i)+' · '+d.name),mono(d.job.sha256),
      span('hint',markers.length?markers.length+' layer markers':'No layer markers found.'),
      ...[...new Set([markers[0],markers.at(-1)])].filter(Boolean).map(m=>
        button('See '+letter(i)+' layer line '+m.line,()=>s.source(i,m.line),{class:'jump'},
          glyph('source'),mono('L'+m.line),span('',m===markers[0]?'First marker':'Last marker'))))
  })
  dialog('Layer counts · B − A',box('hint','Derived from source markers. The sliders trace each export independently. Equal counts do not imply matching paths or heights.'),sources)
}

const bridgeIndex=new WeakMap()
// Count only resolved, positive-advance segments in this marker and layer.
// XY lengths include any anchors. They do not measure a free span.
export function bridgeSections(paths) {
  const sections=[]
  for (const {m,trace,index} of paths) {
    if (!trace || !m.layer || !m.feature_line ||
        !['Bridge','Internal Bridge','Bridge infill'].includes(m.feature)) continue
    let section=sections.at(-1)
    if (section?.first.feature_line!==m.feature_line || section.index!==index) {
      section={first:m,index,count:0,axes:new Set()}
      sections.push(section)
    }
    if (!(m.advance_nm>0)) continue
    const dx=Math.abs(m.to_nm.x-m.from_nm.x), dy=Math.abs(m.to_nm.y-m.from_nm.y)
    if (dx*dx+dy*dy<=5000000**2) continue
    section.count++
    section.axes.add(dx===dy?'diagonal':dx>dy?'X':'Y')
    section.start??=m.line
    section.end=m.line
  }
  return sections
}
function bridgeSummary(s,i,part) {
  const {count,axes,start,end}=part
  if (!count) return null
  const direction=axes.size===1?[...axes][0]:'mixed'
  const label=count+' over 5 mm · '+(['X','Y'].includes(direction)?direction+' dominant':direction)
  return button('Review bridge segments '+letter(i),()=>dialog('Bridge segments · '+letter(i),
    text(label),box('hint','Counts resolved XY segments longer than 5 mm with positive advance in this bridge section and layer. Lengths include anchors. The dominant axis has the larger absolute displacement.'),
    box('hint','Check the source for gaps or split moves. Segment counts do not establish the unsupported span or print quality.'),
    ...[...new Set([start,end])].map(line=>button('See bridge segment '+letter(i)+' line '+line,()=>s.source(i,line),
      {class:'jump'},glyph('source'),mono('L'+line),span('',line===start?'First segment':'Last segment')))),
  {class:'review'},glyph('source',14),label)
}
function bridgeControls(s) {
  const sides=s.docs.map((d,i)=>{
    if (!bridgeIndex.has(d)) bridgeIndex.set(d,bridgeSections(d.paths))
    const markers=bridgeIndex.get(d)
    if (!markers.length) return null
    const selected=current(d)
    const next=(markers.find(p=>p.first.line>(selected?.line||0)) ?? markers[0]).first
    const part=selected?.feature_line && markers.find(p=>p.index===d.index && p.first.feature_line===selected.feature_line)
    const here=part?.first
    return box('bridgeStep',box('bridgeActions',button('Next bridge '+letter(i),()=>s.bridge(i,next),{class:'secondary'},
      'Next bridge '+letter(i),glyph('next',13)),here?
      button('Bridge source '+letter(i),()=>s.source(i,here.feature_line),{},mono('Layer '+here.layer+' · L'+here.feature_line)):
      span('hint','Layer '+next.layer+' next')),here?bridgeSummary(s,i,part):null)
  })
  return sides.some(Boolean)?box('bridgeSteps',sides,
    span('hint','Each jump follows a feature marker. One marker may cover multiple passes.')):null
}

function insightButton(s,pair) {
  if (!s.insights?.comparison || !s.token) return null
  const settings=pair && s.inputs.some(f=>f.settings)?()=>effectiveSettings(s):
    s.docs.some(d=>d.job.facts.some(f=>declaredKeys.includes(f.key)))?()=>declaredSettings(s):null
  return button('Compare priorities',()=>showInsights(s,s.sliceComparison?.(),{labels:settingFields,settings,
    profiles:()=>profiles(s),overlay:()=>pathDiff(s,pair)}),{class:'secondary insightOpen'},
    glyph('compare',16),'Compare priorities')
}

function estimateRows(s,pair) {
  const c=s.report.comparison
  const values=(name,key,items,click)=>button('Explain '+name,click,{class:'estimateRow','data-metric':key},
    span('estimateTitle',name,glyph('source',13)),...items.map(v=>text(v)))
  const counts=s.docs.map(d=>d.job.layers.length)
  const diff=counts[1]-counts[0]
  const countDelta=counts.every(Boolean)?(diff>0?'+':'')+String(diff).replace('-','−'):'Unknown'
  const saved=s.inputs.every(f=>f.scenario&&f.archived)
  return section('Slice comparison',
    saved?button('Explain saved plans',()=>s.savedPlanEvidence({
      time:()=>evidence(s,'declared_s'),mass:()=>evidence(s,'declared_micro_g'),
      settings:()=>effectiveSettings(s),layers:()=>layerEvidence(s)}),{class:'secondary'},
      glyph('branch'),'Explain saved plans'):null,
    box('estimateKeys',text('A'),text('B'),text('B − A')),
    ...['declared_s','declared_micro_g'].map(k=>values(fields[k][0],k,
      [...s.docs.map(d=>metric(d.job,k)),metric(c,k,true)],()=>evidence(s,k))),
    values('Layer markers','layers',[...counts.map(n=>n||'Unknown'),countDelta],()=>layerEvidence(s)),
    box('hint',pair?.a.target?text([ ...new Set([pair.a.target.printerName,pair.b.target.printerName]) ].join(' / ')+' · '):null,saved&&!pair?'Historical plans. Check source and setup differences before comparing.':scopeNote(pair)),
    box('hint','Time and mass are slicer estimates. Profile defaults can affect both.'),
    insightButton(s,pair),
    !alignment(pair)?
      button('Overlay layer paths',()=>pathDiff(s,pair),{class:'secondary traceOpen'},glyph('compare',16),'Overlay layer paths'):null,
    pair && s.inputs.some(f=>f.settings)?button('Compare slicer settings',()=>effectiveSettings(s),
      {class:'review'},glyph('settings',15),'Compare slicer settings',glyph('down',13)):declarationsButton(s),
    s.docs.some(d=>declarations(d,'model_time').length)?
      box('hint','Total times may include startup. Model-only estimates are separate.'):null,
    bridgeControls(s),
    s.docs.some(d=>d.job.state==='partial')?
      button('Review partial analysis',()=>{s.activate(s.docs.findIndex(d=>d.job.state==='partial'));s.warnings()},{class:'review caution'},glyph('warning',15),
        'Partial analysis · review issues'):null,
    pair&&!saved?button('Ask about this comparison',s.askComparison,{class:'secondary expand comparisonAsk'},
      glyph('spark',15),'Ask about this comparison'):null)
}

export function differencePanel(s) {
  const d = s.docs[s.active]
  const c = s.report.comparison
  const title = box('panel-head', text('Difference inspector'), iconButton('settings','Edit assumptions',s.settings))
  const pair=s.sliceComparison?.()
  const estimates=estimateView(s)
  const metricKey=c.declared_s==null&&c.declared_micro_g!=null?'declared_micro_g':'declared_s'
  const lead = section('B minus A', estimates ?
    button('Trace estimate difference',()=>evidence(s,metricKey),{class:'headline sliceTime','data-metric':metricKey},
      text(metric(c,metricKey,true)),span('','estimate')) :
    button('Explain Tool changes', () => evidence(s,'changes'),
    { class: 'headline', 'data-metric': 'changes' }, text(metric(c,'changes',true)),
    span('', c.changes == null ? '' : 'tool changes')),
    button('Profile comparison', () => profiles(s), { class: 'review' }, c.profiles, glyph('down',14)),
    scenarioButton(s),
    estimates?null:box('hint', c.changes == null ? 'Not resolved · inspect branch assumptions.' :
      'No geometric or layer alignment inferred.'))
  const keys=estimates?['advance_nm','priced','measured_g']:
    ['advance_nm','change_nm','declared_s','declared_micro_g','priced','measured_g']
  const deltas = section(box('between','Differences',iconButton('plus','All differences', () => all(s))),
    ...keys.map(k => entry(s,k)))
  const e = current(d)
  const changes = new Set(d.job.selections.filter(v => v.kind === 'change').map(v => v.line))
  const first = c.links.find(link => changes.has(link[nth(s.active)]))
  const preview = first ? button('Trace first linked change', () => s.at(s.active, first[nth(s.active)]),
    { class: 'jump' }, glyph('branch'), box('stack', text('Trace first linked change'),
    mono('A L' + first.a + ' ↔ B L' + first.b))) : null
  const selected = e ? box('stack selection', text(letter(s.active) + ' / ' +
    (e.layer ? 'Layer ' + e.layer + ' · ' : '') + 'L' + e.line), span('', d.pick.type === 'selection' ?
      selectionLabel(e) + (s.paired ? ' · linked' : ' · no peer') : e.code || e.feature || e.key || 'Source')) :
    (estimates ? button('Review slicer times',()=>evidence(s,'declared_s'),{class:'jump'},glyph('source'),'Trace both estimates') : null) ||
    preview || box('hint', c.changes == null ? 'No reliable change sequence. Inspect the findings or revise assumptions.' :
      'No shared change link. Select a source event independently.')
  return [title, lead, ...(estimates?[estimateRows(s,pair)]:[]), deltas, section(box('between','Selected evidence',
    iconButton('source','Inspect selected source', () => s.source(s.active,e?.line || 1))), selected,
    e ? codeBlock(s,s.active) : null,
    box('tools', button('Tool events', s.events, { class: 'secondary' }, glyph('branch'), 'Events'),
      button('Warnings', s.warnings, { class: 'secondary' },glyph('warning'), 'Issues')),
    box('hint verdict', verdict(s)),
    button('Open in Inspect', s.inspect, { class: 'secondary expand' }, glyph('source'), 'Open in Inspect'))]
}

export function compareTimeline(s) {
  if (estimateView(s) && s.docs.every(d=>d.job.layers.length)) {
    const max=Math.max(1,...s.docs.map(d=>d.job.layers.length))
    const lines=s.docs.map((d,i)=>{
      const plan=s.inputs[i].plan, n=d.job.layers.length
      const bar=el('i')
      bar.style.width=n/max*100+'%'
      if (!plan) return button('Inspect slice '+letter(i),()=>{s.activate(i);s.inspect()},{class:'sliceTrack imported'},
        text(letter(i)),span('trackName',d.name),box('sliceBar',bar),text(n+' layers'))
      return button('Inspect slice '+letter(i),()=>{s.activate(i);s.inspect()},{class:'sliceTrack'},
        text(letter(i)),span('sliceHeight',plan.layer.toFixed(2)+' mm'),
        span('trackOptions',plan.infill+'% · supports '+(plan.support?'on':'off')),
        box('sliceBar',bar),text(n+' layers'))
    })
    return box('comparison-time sliceTracks',box('between',box('eyebrow','Layer count'),
      span('hint',s.sliceComparison?.()?'Same STL · independent layers':'Independent layers')),lines)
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
