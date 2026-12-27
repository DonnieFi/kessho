import { $, box, button, dialog, el, glyph, letter, mono, notice, span, text, tool } from './dom.js'
import { current, layerLabel } from './projection.js'

// Every view is keyed to the exact native analysis, including the price
// and tower choices. Never infer identities or parse source in the viewer.
const cache = new WeakMap()
const unknown = 'Unknown'
const number = value => Number(value.toFixed(6)).toString()
const length = nm => nm == null ? unknown : number(nm / 1e6) + ' mm'
const mass = grams => grams == null ? unknown : number(grams) + ' g'
const cost = t => t.priced == null ? unknown : t.currency + ' ' + t.priced.toFixed(6)
const hint = (...nodes) => box('hint', ...nodes)
const title = name => box('eyebrow', name)
const cell = (name, value) => box('colour-cell', span('', name), text(value))
const changeCount = n => n == null ? 'Changes unknown' : n + (n === 1 ? ' change' : ' changes')
const roleNames = { part: 'Model', support: 'Support', tower: 'Tower', other: 'Other', unclassified: 'Unknown role' }

export function colourButton(s) {
  const j = s.docs[s.active].job
  const printer = j.facts.find(f => f.key === 'import_printer')
  if (printer && !['cc2','p1s'].includes(printer.value)) return null
  return button('Material and purge', () => open(s), { class: 'edit-profiles colour-open', disabled: !s.token },
    'Purge & cost')
}

async function open(s) {
  if (s.playing) s.play()
  s.tape?.pause()
  const { token, report } = s
  const status = hint('Reading the same exports with material details…')
  const popup = dialog('Material and purge', status)
  try {
    if (!cache.has(report)) cache.set(report, window.colourDetails(token))
    const jobs = await cache.get(report)
    if (!popup.open || !status.isConnected || token !== s.token) return
    if (jobs.length !== report.jobs.length || jobs.some((item,i) => item.sha256 !== report.jobs[i].sha256 ||
        item.colour && item.colour.schema !== 'kessho-colour/1')) throw Error()
    show(s, jobs, s.active)
  } catch {
    cache.delete(report)
    if (status.isConnected) status.textContent = 'Material evidence unavailable. Check the native build or reopen the exports.'
  }
}

async function save(s, event) {
  const node = event.currentTarget
  node.disabled = true
  try {
    const result = await window.saveColourReceipt(s.token)
    if (node.isConnected && $('dialog').open) {
      dialog('Material report saved', text(result.name), mono('SHA-256 ' + result.sha256),
        hint('Native JSON with material details for the current inputs. Your standard report stays available separately.'))
    } else notice('Saved ' + result.name)
  } catch {
    notice('Could not save the material report. Check the output directory and the current inputs.')
  } finally { node.disabled = false }
}

function source(s, i, line, name, label = 'L' + line) {
  return button('Source ' + letter(i) + ' ' + name + ' L' + line, () => s.source(i,line),
    { class: 'colour-link', 'data-line': line }, label)
}

function jump(s, i, line, name, ...children) {
  return button('Inspect ' + letter(i) + ' ' + name + ' L' + line, () => {
    $('dialog').close()
    s.at(i,line)
  }, { class: 'colour-jump', 'data-line': line }, ...children, mono('L' + line))
}

function swatch(channel) {
  const value = channel?.colour?.value
  if (!value || !/^#[a-f0-9]{6}$/i.test(value)) return null
  const dot = span('colour-swatch')
  dot.style.backgroundColor = value
  return dot
}

function summary(s, jobs, i, side) {
  const { colour: c } = jobs[side]
  const d = s.docs[side]
  if (!c) return box('colour-card', text(letter(side) + ' · ' + d.name), hint('No material trace for this profile.'))
  const mixed = c.mixed_model_layers
  return button('Material for ' + letter(side), () => show(s, jobs, side),
    { class: 'colour-card', 'aria-pressed': i === side },
    box('between', text(letter(side) + ' · ' + d.name), mono(c.profile === 'trace' ? 'Unqualified' : c.profile.toUpperCase())),
    box('between', text(changeCount(c.planned_changes)), span('', mixed == null ? 'Mixed layers unknown' :
      mixed.length + (mixed.length === 1 ? ' mixed model layer' : ' mixed model layers'))),
    box('colour-stats', cell('Change requests', length(c.written_change_nm)),
      cell('New advance', length(c.advance_nm)), cell('Est. cost', cost(d.job))))
}

function selected(s, i, c) {
  const d = s.docs[i], m = current(d)
  if (!m || !['path','selection'].includes(d.pick.type)) return null
  const path = d.pick.type === 'path'
  const id = path ? m.tool : m.target
  const channel = c.channels.find(t => t.tool === id)
  return box('colour-selection', source(s,i,m.line,'selection','Selected L' + m.line),
    text(path ? m.feature : m.kind), span('with-icon',swatch(channel), (id == null ? 'Tool unknown' : tool(id)) + (channel?.material ? ' · ' + channel.material.value : '')),
    path ? [span('', 'E ' + length(m.e_nm)), span('', 'Recovered ' + length(m.recovered_nm)),
      span('', 'New ' + length(m.advance_nm)),
      m.object_line > 0 && source(s,i,m.object_line,'object','Object L' + m.object_line),
      m.flush_line > 0 && source(s,i,m.flush_line,'flush','Flush marker L' + m.flush_line)] :
      span('', 'Requested ' + length(m.request_nm)))
}

function disclosure(label, makeItems) {
  const list = box('colour-list')
  return el('details', { ontoggle: event => {
    if (event.currentTarget.open && !list.childElementCount) list.append(...makeItems())
  } }, el('summary', {}, label), list)
}

function modelRuns(s, i, c) {
  const runs = c.model_runs
  if (!runs?.length) return null
  const render = run => {
    const label = run.first_layer === run.last_layer ? 'Layer ' + run.first_layer :
      'Layers ' + run.first_layer + '–' + run.last_layer
    const tools = run.tools.length ? run.tools.map(tool).join(' + ') : 'No model advance'
    return jump(s,i,run.first,'model layers',span('',label),text(tools))
  }
  if (runs.length > 4) return disclosure('Model tools by layer', () => runs.map(render))
  return box('colour-runs',runs.map(render))
}

function changes(s, i, c) {
  const d = s.docs[i], j = d.job
  const events = j.selections.filter(e => e.kind !== 'confirm')
  const mixed = c.mixed_model_layers
  const requests = j.request_count > 0 && j.requests_known
  const edgeRows = c.directions.map(edge => {
    const label = tool(edge.previous) + ' → ' + tool(edge.target)
    const volume = edge.matrix_mm3
    return box('colour-direction', text(label), span('', changeCount(edge.changes)),
      box('', text(length(edge.requested_nm)),
        edge.requested_nm == null && hint(edge.written ? length(edge.written_nm) + ' in known L terms' : 'No written L')),
      volume ? source(s,i,volume.line,label,volume.value + ' mm³ · L' + volume.line) : span('muted','Matrix unknown'),
      jump(s,i,edge.first,label,'First'), edge.last !== edge.first && jump(s,i,edge.last,label,'Last'))
  })
  return box('colour-pane',
    modelRuns(s,i,c),
    hint('Only model advance determines mixed layers. Change counts exclude initial load, repeats and confirmations.'),
    box('colour-stats', cell('Initial load request', length(requests ? j.load_nm : null)),
      cell('Repeat requests', length(requests ? j.repeat_nm : null)), cell('Change requests', length(c.written_change_nm))),
    title('Changes by direction · requested length and matrix volume'),
    !j.changes_known && box('colour-warning', 'Unknown change history. Branches or commands leave gaps. Only supported terms are shown.'),
    edgeRows.length ? edgeRows : hint(j.changes_known ? 'No logical changes.' : 'No resolved direction.'),
    hint('L is requested filament length. Matrix cells are declared volumes before the multiplier. Neither measures waste or adds to new advance.'),
    events.length > 0 && disclosure('Logical events · ' + events.length, () => events.map(e =>
      jump(s,i,e.line,'event', text(e.kind), span('',(e.previous == null ? '' : tool(e.previous) + ' → ') + tool(e.target)),
        span('',layerLabel(d,e.layer,e.line)),span('', length(e.request_nm)),
        span('',e.pair ? 'Pair L' + e.pair : '')))),
    mixed?.length > 0 && disclosure('Mixed model layers · ' + mixed.length + ' · first ' + mixed[0].id + ' · last ' + mixed.at(-1).id,
      () => mixed.map(m => jump(s,i,m.line,'mixed layer',text('Layer ' + m.id)))),
    mixed == null && hint('Mixed model layers are unknown when layer or role attribution is incomplete.'))
}

function channelPane(s, i, c) {
  const d = s.docs[i], j = d.job
  const chosen = current(d)?.tool ?? current(d)?.target
  const tabs = box('colour-tabs')
  const body = box('colour-pane')
  function select(channel) {
    const id = channel.tool, t = j.tools.find(v => v.id === id)
    for (const child of tabs.children) child.setAttribute('aria-pressed',child.dataset.tool === String(id))
    const labels = c.notes.assignments.filter(a => a.tool === id && a.kind !== 'SLOT')
    const label = (name, item) => box('colour-cell', span('',name), item ?
      source(s,i,item.line,name,item.value + ' · L' + item.line) : text(unknown))
    const coverage = j.advances_known && t.debt_known
    const roles = Object.entries(roleNames).map(([key,name]) => {
      const r = channel.roles.find(v => v.group === key)
      const empty = coverage && (key === 'unclassified' || !j.unclassified_nm)
      return box('colour-role', span('',name), text(r ? length(r.advance_nm) : empty ? '0 mm' : unknown),
        r ? jump(s,i,r.first,name,'First') : null,
        r?.first_flush ? jump(s,i,r.first_flush,'flush in '+name,'Includes ' + length(r.flush_advance_nm) + ' flush-marked') : null)
    })
    const provenance = labels.length ? box('colour-labels', labels.map(a =>
      source(s,i,a.line,'assignment',a.kind + ' ' + a.value + ' · L' + a.line))) : hint('Part or paint assignment unknown.')
    const gap = coverage ? [] : [box('colour-warning','Incomplete job. Positive and retracted E are supported commands only. New advance and recovery may have gaps.')]
    body.replaceChildren(
      box('colour-stats',label('Colour',channel.colour),label('Material',channel.material),
        label('Recorded slot',channel.slot),cell('Loaded spool',unknown)), provenance,
      ...gap,
      box('colour-stats',cell('Positive E',length(t.positive_nm)),cell('Retracted',length(t.retracted_nm)),
        cell('Recovered',length(t.debt_known ? t.recovered_nm : null)),cell('New advance',length(t.debt_known ? t.advance_nm : null))),
      title('New advance by role' + (coverage && !j.unclassified_nm ? '' : ' · supported terms only')),
      box('colour-roles',roles),
      hint('Each new advance belongs to one role. Flush-marked terms are already included. Select a first term to inspect it.'))
  }
  for (const ch of c.channels) tabs.append(button('Material ' + tool(ch.tool), () => select(ch),
    { 'data-tool': ch.tool }, swatch(ch), text(tool(ch.tool)), span('',ch.material?.value || unknown)))
  if (!c.channels.length) return hint('No resolved tool. See the source declarations for the remaining evidence.')
  select(c.channels.find(t => t.tool === chosen) || c.channels[0])
  return box('colour-pane',tabs,body)
}

function priceBasis(s, i, c) {
  const j = s.docs[i].job
  const factor = (name, value, line, unit) => box('colour-cell', span('',name), line ?
    source(s,i,line,name,value + unit + ' · L' + line) : text(unknown))
  const warnings = {
    'mixed-currency': 'Currencies differ across tools. No combined cost.',
    'incomplete': 'The price, mass or advance is incomplete. No combined cost.',
    'none': 'No price supplied. Set an illustrative price in Analysis settings.'
  }
  return box('colour-pane',
    hint('Estimates cover new explicit advance after recovery. They use circular filament and declared density. The estimate excludes requests and hidden machine actions.'),
    box('colour-stats', cell('New advance',length(c.advance_nm)),cell('Estimated mass',mass(j.estimated_g)),cell('Estimated cost',cost(j))),
    warnings[j.pricing] && box('colour-warning',warnings[j.pricing]),
    j.tools.map(t => box('colour-prices',
      text(tool(t.id) + (t.debt_known ? '' : ' · Recovery gap')),
      factor('Diameter',t.diameter_mm,t.diameter_line,' mm'),factor('Density',t.density_g_cm3,t.density_line,' g/cm³'),
      cell('Assumed price',t.price_per_kg == null ? unknown : t.currency + ' ' + t.price_per_kg + '/kg'),
      cell('Estimated mass',mass(t.estimated_g)),cell('Estimated cost',cost(t)))),
    hint('Mass in grams = length in mm × π × radius² in mm² × density in g/cm³ ÷ 1,000. Cost = grams × rate per kg ÷ 1,000. Actual cost and waste are unknown.'),
    button('Edit material assumptions',s.settings,{class:'secondary'},glyph('settings',15),'Analysis settings'))
}

function ams(s, i) {
  const j = s.docs[i].job, e = j.marked_e
  const branches = j.branches.filter(b => b.label.startsWith('P1S_AMS_'))
  return box('colour-pane',
    box('colour-warning','AMS channel history is unknown. A conditional selection or hidden routine can change the active filament and retraction debt.'),
    box('colour-stats',cell('Recorded slot',unknown),cell('Loaded spool',unknown),cell('Recovery',unknown),
      cell('Estimated new mass',unknown),cell('Estimated cost',unknown)),
    title('Supported E in marked layers'),
    e ? box('colour-stats', cell('Positive E', length(e.positive_nm)), cell('Negative magnitude',length(e.negative_magnitude_nm)),
      jump(s,i,e.first,'first E','First'),jump(s,i,e.last,'last E','Last')) : hint('No resolved E terms in marked layers.'),
    hint('Positive E can include primes and retraction recovery. The file cannot establish fresh filament, deposition or waste.'),
    branches.length > 0 && title('Conditional AMS commands'),
    branches.map(b => box('between',text(b.label),span('',b.outcome),
      source(s,i,b.line,'AMS start','Start L' + b.line),
      b.end_line > 0 && source(s,i,b.end_line,'AMS end','End L' + b.end_line))),
    button('Review P1S source findings', () => { s.activate(i); s.warnings() }, { class: 'secondary' },'Review unresolved commands'))
}

function notes(s, i, c) {
  const j = s.docs[i].job
  const fields = ['filament_colour','filament_type','filament_settings_id','filament_cost','filament_density',
    'filament_diameter','density','diameter','flush_volumes_matrix','flush_multiplier','changes','used_mm','used_g','total_g']
  const declarations = [...c.notes.settings, ...j.facts.filter(f => fields.includes(f.key))].sort((a,b) => a.line - b.line)
  const assignments = c.notes.assignments
  const declared = (key, value, line) => box('colour-note',span('',key),text(value),source(s,i,line,key))
  return box('colour-pane', title('Declared part, paint and slot links'),
    c.notes.gap_line > 0 && box('colour-warning','Incomplete notes. Slot links withheld. ', source(s,i,c.notes.gap_line,'note gap')),
    assignments.length ? assignments.map(a => declared(a.kind + ' · ' + tool(a.tool),a.value,a.line)) :
      hint('No explicit part, paint or slot assignment in the supported file annotations.'),
    hint('Tools, colours and slots identify different things. Duplicate or conflicting slot assignments stay unresolved. A slicer map cannot verify a loaded spool.'),
    title('Slicer declarations'),
    hint('Values appear as written. Multiple declarations may disagree. Flush settings express intent. Filament cost settings carry no assumed currency.'),
    declarations.length ? declarations.map(f => declared(f.key,f.value,f.line)) : hint('No relevant declarations.'),
    mono('SHA-256 ' + j.sha256), hint(c.schema + ' · ' + s.report.rules + ' · ' + j.state + ' · tower ' + j.tower_basis))
}

function show(s, jobs, i) {
  const c = jobs[i].colour
  const tabs = box('colour-tabs')
  const body = box('')
  const views = c.profile === 'p1s' ? [['AMS evidence',ams]] : [['Purge requests',changes],['Tools and roles',channelPane],['Cost basis',priceBasis]]
  views.push(['File declarations',notes])
  const openTab = (name, render) => {
    for (const child of tabs.children) child.setAttribute('aria-pressed',child.textContent === name)
    body.replaceChildren(render(s,i,c))
    if (body.parentNode) body.parentNode.scrollTop = 0
  }
  for (const [name,render] of views) tabs.append(button(name,() => openTab(name,render)))
  openTab(...views[0])
  const job = s.docs[i].job
  const tower = { 'profile-include':'Tower included by profile', 'explicit-include':'Tower assumed included',
    'explicit-skip':'Tower assumed skipped', 'unresolved':'Tower unresolved', 'not-cc2':'CC2 tower policy inapplicable' }
  const popup = dialog('Material and purge',
    box('colour-view',
      box('colour-sides',jobs.map((_,side) => summary(s,jobs,i,side))),
      selected(s,i,c),
      box('between colour-controls',tabs,
        button('Export material report',event => save(s,event),{ class: 'secondary' },glyph('export',15),'Export JSON')),
      box('colour-body',body),
      hint(letter(i) + ' · ' + job.state + ' · ' + (tower[job.tower_basis] || job.tower_basis) + ' · Physical use, waste and measured cost are unknown.')))
  popup.scrollTop = 0
}
