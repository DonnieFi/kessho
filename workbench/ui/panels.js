import { exportMiB } from './limits.js'
import { $, box, button, dialog, duration, el, glyph, iconButton, letter, mm, mono, row, section, span, text, tool } from './dom.js'
import { current, declarations, layer, layerLabel, transitions, valid } from './projection.js'
import { selectionLabel } from './timeline.js'
import { printers } from './imports.js'
import { reviewButton } from './review-dialog.js'
import { colourButton } from './colour.js'

export function rail(s) {
  const d = s.docs[s.active]
  const cards = [0, 1].map(i => {
    const doc = s.docs[i]
    const tag = text(letter(i))
    if (!doc) return button('Add export ' + letter(i), () => s.open(i), { class: 'scenario add', disabled: i > s.docs.length },
      tag, span('', 'Add export ' + letter(i)), glyph('plus'))
    const j = doc.job
    const single=valid(doc) && !doc.sample && (doc.positive || j.tools.length===1 && j.changes===0)
    const layers=j.layers.length+(j.layers.length===1?' layer':' layers')
    const sub = valid(doc) ? (doc.sample ? 'Synthetic' : layers) + ' · ' +
      (single && j.declared_s!=null ? 'est. '+duration(j.declared_s) :
        j.changes_known ? j.changes + (j.changes === 1 ? ' change' : ' changes') : 'unknown') : 'Unsupported'
    return button('Inspect ' + letter(i) + ' · ' + doc.name, () => s.activate(i),
      { class: 'scenario', 'aria-pressed': s.active === i, 'data-side': i },
      tag, box('stack', text(doc.name), span('', s.inputs[i]?.plan&&valid(doc)?layers+' · PLA':sub)), s.active === i ? glyph('check',15) : null)
  })
  const blocks = [section(box('between', 'Scenarios', iconButton('plus', 'Open exports', () => s.open())), cards)]
  if (!d) return [...blocks, section('Build plate', box('muted', 'No exports selected.')),
    section('Input', row('Format', 'Plain G-code'), row('Limit', `${exportMiB} MiB / file`), row('Access', 'Read only'))]
  const j = d.job
  const replace = button('Replace export ' + letter(s.active), () => s.open(s.active), { class: 'replace' },
    glyph('import'), 'Replace ' + letter(s.active))
  const identity = button('Source identity and assumptions', s.info, { class: 'inset' },
    glyph('file'), mono(j.sha256.slice(0, 14) + '…'), glyph('down', 14))
  if (!valid(d)) return [...blocks, section('Input', identity, replace,
    button('Analysis settings', s.settings, { class: 'inset' }, glyph('settings'), 'Import profiles'))]
  const scopes = [['part', 'Model + supports'], ['tower', 'Prime tower'], ['plate', 'Whole plate']]
  const available = scopes.filter(([key]) => key === 'plate' ||
    d.paths.some(p => p.group === key || (key === 'part' && p.group === 'support')))
  const setup = (label, key, icon, compact = false) => {
    const imported = key === 'printer_model' && declarations(d, 'import_printer')[0]
    const probe = imported?.value==='ender3' && declarations(d,'printer_model')
      .some(f=>f.line===imported.line && f.value==='ENDER3BLTOUCH')
    const printerName=probe?'Ender-3 BLTouch':printers[imported?.value]
    const entries = imported ? [imported] : declarations(d, key)
    const many = entries.length > 1
    const f = entries.length === 1 ? entries[0] : null
    const detail = () => {
      if (imported && !imported.line) return s.settings()
      if (f) return s.source(s.active, f.line)
      dialog(label + ' · ' + entries.length + ' declarations',
        box('hint', 'Multiple source rows. No single value assumed.'), mono(j.sha256),
        box('list declarations', entries.map(e => button(label + ' at L' + e.line,
          () => s.source(s.active, e.line), { 'data-line': e.line }, mono('L' + e.line), span('', e.value || 'Empty')))))
    }
    const title = imported ? printerName + (imported.line ? ' · L' + imported.line : ' · assumed') :
      many ? 'Review ' + label + ' declarations' : (f?.value || (f ? 'Empty declaration' : 'Not declared'))
    const display = key === 'slicer' && f?.value === 'Cura_SteamEngine 5.0.0' ? 'Cura 5.0.0' :
      imported ? printerName + (imported.line ? '' : ' · assumed') :
      many ? entries.length + ' declarations' : !f?.value ? title :
      compact ? f.value + ' mm' : f.value.replace(/^Elegoo /, '').split(' on ')[0].split(' @')[0]
    const attrs = { class: (compact ? 'nozzle' : 'inset') + (many ? ' multiple' : ''), disabled: !entries.length }
    if (compact) return box('row compact', span('with-icon', glyph(icon), label), button(title, detail, attrs, display))
    return box('field', span('', label), button(title, detail, attrs, glyph(icon), span('', display), glyph('down', 14)))
  }
  const plate = section(box('between','Build plate',reviewButton(s)), box('tree', glyph('layers'), 'Plate · ' + letter(s.active), span('grow'), replace),
    box('indented', glyph('cube'), select('Visible region', d.scope, available, s.scope)),
    button('Review input identity', s.info, { class: 'row compact' }, span('', 'SHA-256'), mono(j.sha256.slice(0,12))))
  const setupBlock = section(box('between', 'Print setup',
    button('Analysis settings', s.settings, { class:'edit-profiles' }, glyph('settings', 14), 'Profiles')),
    setup('Printer', 'printer_model', 'printer'), setup('Slicer', 'slicer', 'layers'),
    setup(s.inputs[s.active]?.plan?'Base preset':'Profile', 'print_settings_id', 'file'),
    s.inputs[s.active]?.plan ? row('Layer override',s.inputs[s.active].plan.layer.toFixed(2)+' mm') : null,
    setup('Nozzle', 'nozzle_diameter', 'nozzle', true))
  const material = section(box('between', 'Logical tools', colourButton(s)), j.tools.length ? j.tools.map(t =>
    button('Review ' + tool(t.id), s.ledger, { class: 'tool-row' }, glyph('spool'),
      text(tool(t.id)), span('grow'), span('', t.debt_known ? mm(t.advance_nm, 2) : 'Unknown'))) : d.positive?'Tool unresolved':'No active tool',
    span('hint', d.positive?'Positive E paths · deposition unknown.':j.advances_known ? 'Explicit advances, not spool usage.' : 'Supported terms only · incomplete.'))
  return [...blocks, plate, setupBlock, material]
}

import { select } from './dom.js'
export { select }

export function codeBlock(s, i) {
  const d = s.docs[i]
  const line = current(d)?.line || 0
  if (!line || !d.source.length) return box('codebox muted', 'No source line for this item.')
  const first = Math.max(1, Math.min(d.source.length - 2, line - 1))
  return box('codebox', d.source.slice(first - 1, first + 2).map((v, k) => {
    const n = first + k
    return button('Open source ' + letter(i) + ' line ' + n, () => s.source(i,n),
      { class: n === line ? 'chosen' : '', 'data-line': n }, mono(n), mono(v))
  }))
}

export function source(s, i, number) {
  const d = s.docs[i]
  if (!d.source.length) return
  const block = box('source-lines')
  const input = el('input', { type: 'number', min: 1, max: d.source.length, required: true,
    'aria-label': 'Source line', value: number || 1 })
  function show() {
    const n = input.valueAsNumber
    if (!Number.isInteger(n) || n < 1 || n > d.source.length) return input.reportValidity()
    block.replaceChildren()
    for (let line = Math.max(1,n-14); line <= Math.min(n+14,d.source.length); line++) {
      block.append(button('Select line ' + line, () => { $('dialog').close(); s.at(i,line) },
        { class: line === n ? 'chosen' : '', 'data-line': line }, mono(line), mono(d.source[line-1])))
    }
    block.querySelector('.chosen')?.scrollIntoView({ block: 'center' })
  }
  const form = el('form', { class: 'source-find', onsubmit: e => { e.preventDefault(); show() } },
    text('Line'), input, span('', 'of ' + d.source.length),
    el('button', { type: 'submit', class: 'secondary' }, 'Go'), span('grow'),
    button('Select line', () => { if (input.reportValidity()) { show(); block.querySelector('.chosen')?.click() } }, { class: 'primary' }))
  dialog('Source · ' + letter(i) + ' / ' + d.name, mono(d.job.sha256), form, block,
    box('hint', 'Original text · read only. Select any line to return to Inspect.'))
  show()
}

const typeLabel = { selection: 'Tool event', path: 'Path feature', marker: 'Layer marker',
  issue: 'Finding', fact: 'Declaration', branch: 'Condition', source: 'Source', target:'Heater target', wait:'Dwell' }
function detail(s,d) {
  const p = d.pick
  if (!p) return section('Path feature', 'No selected event.')
  const e = p.item
  const branch = d.job.branches.find(b => b.line === e.branch)
  const rows = []
  let title, sub, icon = 'file'
  if (p.type === 'path') {
    title = e.feature
    sub = e.advance_nm > 0 ? 'Selected path' : 'Motion · no known advance'
    if (d.positive) rows.push(row('Signed E command',mm(e.e_nm,6)))
    if (e.flush_line) rows.push(button('View flush marker', () => s.source(s.active,e.flush_line),
      { class: 'row branch' }, span('', e.advance_nm > 0 ? 'Flush marker · included once' : 'Flush marker'), mono('L' + e.flush_line)))
    if (e.arc) rows.push(row('XY arc', (e.arc.sweep_rad<0?'G2 · CW':'G3 · CCW')+
      ' · '+(Math.abs(e.arc.sweep_rad)*180/Math.PI).toFixed(2)+'°'))
    icon = 'wave'
    rows.push(row('Fresh E', mm(e.advance_nm, 6)), row('Recovered', mm(e.recovered_nm, 6)),
      row('Tool', tool(e.tool)))
  } else if (p.type === 'selection') {
    title = (e.previous == null ? '' : tool(e.previous) + ' → ') + tool(e.target)
    sub = e.kind + ' · ' + e.source
    icon = 'branch'
    rows.push(row('Requested L', mm(e.request_nm, 4)),
      row('Pair', e.pair ? 'L' + e.pair : 'None'),
      row('Next path', s.tape ? 'Not replayed' : d.focus ? 'L' + d.focus.m.line : 'Not resolved'))
    if (!branch) rows.push(row('Condition', 'Outside branch'))
  } else if (p.type === 'wait') {
    title = e.seconds + ' s'
    sub = 'Requested · not measured'
  } else if (p.type === 'target') {
    title = e.heater + ' · ' + e.micro_c / 1e6 + ' °C'
    sub = 'Requested setpoint'
    rows.push(row('Wait duration',e.waits ? 'Unknown' : 'No wait requested'))
  } else if (p.type === 'issue') {
    title = e.code
    sub = 'Affects ' + e.affects
    icon = 'warning'
    rows.push(row('Command', e.command || 'Unspecified'), row('Severity', e.severity))
  } else if (p.type === 'branch') {
    title = e.label
    sub = e.outcome
    rows.push(row('Ends', e.end_line ? 'L' + e.end_line : 'Unknown'))
  } else if (p.type === 'marker') {
    title = 'Layer ' + e.id
    sub = 'Declared marker'
  } else {
    title = e.key || 'Line ' + e.line
    sub = e.value || 'Original text'
  }
  if (branch) rows.push(button('Open branch at ' + branch.line, () => s.source(s.active,branch.line),
    { class: 'row branch' }, span('', branch.label), text(branch.outcome + ' · L' + branch.line)))
  return section(typeLabel[p.type], button('Open selected source', () => s.source(s.active,e.line),
    { class: 'feature', disabled: !e.line }, glyph(icon, 35), box('stack', text(title), span('', sub))), rows)
}

export function inspector(s) {
  const d = s.docs[s.active]
  const heading = box('panel-head', text('Layer inspector'), iconButton('settings', 'Evidence and assumptions', s.info))
  if (!d) return [heading, section('Evidence', 'Select an export to see source-linked toolpaths.'),
    section('Supported scope', 'Linear motion, qualified P1S XY arcs and explicit extrusion. No printer or network connection.')]
  const j = d.job
  if (!valid(d)) return [heading, section('Unsupported input', j.issues.map(e => row(e.code, e.line ? 'L' + e.line : 'File'))),
    section('Replace source', button('Choose another export', () => s.open(s.active), { class: 'secondary' }))]
  const l = layer(d)
  const focus = section('Selected layer', box('layer-num', text(l?.id ?? '—'), span('', '/ ' + j.layers.length),
    span('grow'), button('Layer height marker', () => s.source(s.active, l.z_line),
      { class: 'chip', disabled: !l?.z_line }, 'Z ' + mm(l?.z_nm))))
  const bars = l?.buckets || []
  const distribution = box('distribution')
  for (const [i,b] of bars.entries()) {
    const bar = span('color' + Math.min(i,3))
    bar.style.flexGrow = b.advance_nm
    distribution.append(bar)
  }
  const ledger = section(box('between', l ? 'Layer ' + l.id + ' · filament' : 'Unlayered · filament',
    iconButton('down', 'All layer terms', s.ledger)),
    box('quantity', text(d.positive?'Unknown':mm(l?.advance_nm ?? j.unlayered_nm, 2)),
      span('', j.advances_known ? 'Derived' : 'Partial')), distribution,
    d.positive && button('Review P1S material evidence',s.ledger,{class:'row'},
      span('', 'Positive E · derived'),span('grow'),text(mm(l?.marked_e?.positive_nm,3))),
    bars.slice(0,3).map((b,i) => button('First term L' + b.first, () => s.at(s.active,b.first),
      { class: 'row bucket' }, span('dot color' + i), span('', b.feature), span('grow'), text(mm(b.advance_nm,2)))),
    bars.length > 3 ? button('All ' + bars.length + ' groups', s.ledger, { class: 'more' }) :
      span('hint', d.positive?'Tool and recovery state are unresolved. Positive E can include recovery.':'Role colours, not spool identity.'))
  const events = transitions(d)
  const evidence = section(box('between', 'Path source', iconButton('source', 'View source lines',
    () => s.source(s.active, current(d)?.line || 1))), codeBlock(s,s.active),
    box('tools', button('Tool events', s.events, { class: 'secondary' }, glyph('branch'), 'Events ' + events.length),
      button('Warnings', s.warnings, { class: 'secondary' }, glyph('warning'), 'Issues ' + j.issues.length)))
  return [heading, focus, detail(s,d), ledger, evidence]
}

export function events(s) {
  const d = s.docs[s.active]
  const list = box('list')
  const all = transitions(d)
  for (const e of all) {
    const name = selectionLabel(e)
    list.append(button(name, () => { $('dialog').close(); s.select(s.active, 'selection', e) },
      { 'data-line': e.line }, text(name), span('grow'), mono(layerLabel(d, e.layer, e.line)),
      span('', mm(e.request_nm,4))))
  }
  dialog('Tool events · ' + letter(s.active), box('hint', 'Logical targets and requested L, not physical consumption or tray identities. T confirmations are linked, not counted again.'),
    all.length ? list : 'No tool selections.')
}

export function warnings(s) {
  const j=s.docs[s.active].job
  const summary=s.insights?.jobs[s.active]
  const list=box('list')
  const phases=['startup','model','shutdown','unclassified']
  const controls=summary?box('findingScope',
    select('Finding phase','all',[['all','All recorded findings'],...phases.map(key=>
      [key,key[0].toUpperCase()+key.slice(1)+' · '+summary.findings.filter(f=>f.phase===key).length])],show),
    box('hint','Locations follow supported markers. Effects can persist across phases. Suppressed findings have no known location.')):null
  function show(phase) {
    const buttons=j.issues.flatMap((e,i)=>{
      const place=summary?.findings[i]?.phase??'unclassified'
      if (phase!=='all' && phase!==place) return []
      return [button(e.code+' line '+e.line,()=>{
        $('dialog').close();s.select(s.active,'issue',e)
      },{'data-line':e.line,'data-phase':place},mono(e.line?'L'+e.line:'File'),
      box('stack',text(e.code+(e.command?' · '+e.command:'')),
        span('',e.severity+' · '+place),span('','Affects '+e.affects)))]
    })
    list.replaceChildren(...(buttons.length?buttons:['No recorded findings in this view. Coverage can still be incomplete.']))
    list.scrollTop=0
  }
  show('all')
  dialog('Findings · '+letter(s.active),box('hint',j.state+' · '+j.suppressed+' suppressed'),controls,list)
}

export function ledger(s) {
  const d = s.docs[s.active]
  const j = d.job
  const l = layer(d)
  if (d.positive) {
    const source=(label,line,value)=>button(label+' at L'+line,()=>s.source(s.active,line),
      {class:'row'},span('',label),mono('L'+line),span('grow'),text(value))
    const terms=(name,e)=>box('stack',box('eyebrow',name+' · derived'),
      e ? [
        row('Positive E',mm(e.positive_nm,6)),
        row('Included in '+e.arc_count+' XY arc'+(e.arc_count===1?'':'s'),mm(e.arc_positive_nm,6)),
        row('Negative E magnitude',mm(e.negative_magnitude_nm,6)),
        e.first_arc>0 && button('Inspect first arc · '+name,()=>{
          $('dialog').close()
          s.at(s.active,e.first_arc)
        },{class:'row'},span('', 'Inspect first arc'),mono('L'+e.first_arc),span('grow'),glyph('wave',16)),
        source('First supported E',e.first,'View source'),
        source('Last supported E',e.last,'View source')
      ] : span('hint','No resolved E commands in this scope.'))
    const facts=j.facts.filter(f=>['used_mm','total_g'].includes(f.key))
    return dialog('P1S material evidence',
      box('eyebrow','Job · declared by slicer'),
      facts.length?facts.map(f=>source(f.key==='used_mm'?'Length (mm)':'Mass (g)',f.line,f.value)):'Unknown',
      box('hint','Raw declarations. Duplicate or conflicting values are not combined.'),
      l && terms('Layer '+l.id,l.marked_e),terms('All marked layers',j.marked_e),
      box('hint','Marked layers can include primes, motion with missing endpoints and end routines. Unresolved commands and optional branches are omitted. The chart counts only drawable positive E commands.'),
      row('Fresh material and recovery','Unknown'),row('Cost and measured usage','Unknown'))
  }
  const groups = l?.buckets || j.buckets
  dialog(l ? 'Layer ' + l.id + ' · explicit advance' : 'Job · explicit advance',
    box('hint', 'Derived from supported E after recovery. One source range per tool and role. ' +
      (j.advances_known ? 'Never measured consumption.' : 'Partial terms only; total unknown.')),
    box('list', groups.map(b => button('Review ' + b.feature + ' ' + tool(b.tool), () => s.source(s.active,b.first), {},
      text(tool(b.tool)), span('', b.feature), span('grow'), mono('L' + b.first + '–' + b.last), text(mm(b.advance_nm,5))))),
    box('eyebrow', 'Job · by logical tool'), j.tools.map(t => row(tool(t.id) + ' · advanced / recovered',
      t.debt_known ? mm(t.advance_nm,4) + ' / ' + mm(t.recovered_nm,4) : 'Unknown · recovery gap')),
    row('Unlayered', mm(j.unlayered_nm,4)), row('Measured', 'Unknown'))
}

export function info(s) {
  const d = s.docs[s.active]
  if (!d) return dialog('Inspect offline', 'Choose one or two plain G-code exports. No printer connection.')
  const j = d.job
  const imported = declarations(d, 'import_printer')[0]
  const hint = imported && declarations(d, 'printer_hint').some(f => f.line === imported.line)
  dialog('Evidence · ' + letter(s.active), mono(j.sha256), row('Source', d.name), row('Input bytes', j.byte_count),
    row('Analyzer', s.report.analyzer + ' · ' + s.report.rules), row('Tower assumption', j.tower_basis),
    imported && row('Printer basis', !imported.line ? 'Operator assumption' :
      (hint ? 'Start-comment hint' : 'Export declaration') + ' · L' + imported.line),
    row('Scope', j.state), box('hint', s.report.scope),
    el('ul', {}, s.report.assumptions.map(a => el('li', {}, a))),
    box('hint',d.positive?'The viewer traces positive E commands with resolved endpoints in marked layers. The chart counts these commands once per source line, including approximated XY arcs. Their lengths and counts do not establish fresh material or deposition.':
      'Solid shows all supported advances. Cutaway exposes the selected layer on one side.'),
    box('hint','The grid is in mm. Rounded 0.42 × 0.20 mm strokes are viewer styling, not a width or height measurement. Amber = active, cream = selected, blue = optional other motion. No surface reconstruction or collision test.'),
    j.branches.length ? button('Review conditions', () => dialog('Conditional scope',
      box('list', j.branches.map(b => button(b.label + ' at ' + b.line, () => {
        $('dialog').close(); s.select(s.active, 'branch', b)
      }, {}, text(b.label), mono('L' + b.line + '–' + (b.end_line || '?')), span('grow'), b.outcome)))),
    { class: 'secondary' }) : null,
    box('tools', button('Review warnings', s.warnings, { class: 'secondary' }),
      button('Review tool events', s.events, { class: 'secondary' })))
}
