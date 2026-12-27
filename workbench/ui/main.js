import { exportBytes, exportMiB } from './limits.js'
import { $, el, box, span, text, mono, glyph, button, iconButton, notice, dialog, letter, tool } from './dom.js'
import { address, choose, current, home, layer, project, seek, valid, visibleLayer } from './projection.js'
import { trail, reveal, clock } from './motion.js'
import { adapterTable, profileFields, unpack, reasons, importReason, openExamples } from './imports.js'
import { rail, select, inspector, source, events, warnings, ledger, info } from './panels.js'
import { mountScene, mountOutline } from './scene.js'
import { timeline, moveCursor } from './timeline.js'
import { replay } from './replay.js'
import { compareHead, overlay, differencePanel, compareTimeline, linkEvent } from './compare.js'

const s = {
  docs: [], active: 0, inputs: [], mode: 'inspect', tower: 'profile', rate: '',
  tape:null, replay:toggleReplay, playing: false, tempo:1, busy: false, token: null, linked: true, textOnly: false,
  open, activate, settings, scope, play, seek: scrub, refresh, frame, scrubPair, filter,
  inspect: () => workspace('inspect'),
  full: i => {
    s.active = i
    Object.assign(doc(), { mode: 'solid', pick: null, focus: null })
    clearPeer(i)
    refresh()
  },
  link: () => { s.linked = !s.linked; syncCamera(s.active); refresh() },
  source: (i,n) => source(s,i,n), events: () => events(s),
  warnings: () => warnings(s), ledger: () => ledger(s), info: () => info(s),
  select: (i,type,item) => focus(i, d => choose(d,type,item)),
  bridge: (i,m) => focus(i,d=>choose(d,'path',m),false,true),
  at: (i,line) => focus(i, d => address(d,line))
}
const doc = () => s.docs[s.active]
const stage = $('#stage')
const input = $('#import')
let side, timer, views = [], studio, workshop, previousWorkspace, previousNav

function open(i) {
  if (s.busy || studio?.busy()) return
  if (s.playing) play()
  s.tape?.pause()
  side = i
  input.value = ''
  input.click()
}

function activate(i) {
  if (i === s.active) return
  stop()
  s.active = i
  if (s.mode === 'compare') refresh()
  else render()
}

function syncCamera(i) {
  if (s.mode === 'compare' && !s.linked) {
    views[i]?.request(true)
    return
  }
  if (s.mode === 'compare')
    s.docs[1-i].camera = { ...s.docs[i].camera }
  views.forEach(v => v?.request(true))
}

function resetModels(aligned) {
  s.aligned = aligned
  s.paired = false
  for (const d of s.docs) {
    Object.assign(d, { mode: 'solid', pick: null, focus: null, camera: home(), feature: '', tool: null,
      scope: d.paths.some(p => p.group === 'part' && p.trace) ? 'part' : 'plate' })
  }
}

function frame(aligned) {
  resetModels(aligned)
  refresh()
}

function workspace(mode) {
  if (s.mode === mode || s.busy || studio?.busy()) return
  if (mode==='compare' && (s.docs.length!==2 || !s.docs.every(valid))) return
  stop()
  s.mode = mode
  if (mode === 'prepare') return render()
  if (mode === 'compare') resetModels(false)
  else {
    s.aligned = false
    for (const d of s.docs) {
      d.unpose = false
      if (!d.pick) { d.mode = 'cut'; seek(d, d.index) }
    }
  }
  render()
}

function scope(value) {
  if (!s.tape) stop()
  s.aligned = false
  clearPeer(s.active)
  Object.assign(doc(), { scope: value, feature: '', tool: null, camera: home() })
  if (!s.tape) seek(doc(), doc().index)
  syncCamera(s.active)
  refresh()
}

function toggleReplay() {
  if (s.mode !== 'inspect' || !valid(doc())) return
  if (s.tape) { stop(); refresh(); return }
  stop()
  replay(s,doc())
}

function stop() {
  s.tape?.exit()
  cancelAnimationFrame(timer)
  s.playing = false
  if (doc()) delete doc().run
}

function play() {
  const d = doc()
  const count = d.job.layers.length
  if (count < 2) return
  if (s.playing) {
    cancelAnimationFrame(timer)
    s.playing = false
    refresh()
    return
  }
  const step = clock()
  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches && !$('.outline')
  function start(index, fraction) {
    seek(d, index)
    const track = trail(visibleLayer(d))
    d.run = { fraction, track, tip: animate ? reveal(track,fraction) : null }
    d.focus = null
    d.pick = { type:'marker', item:layer(d) }
  }
  if (!d.run) start(d.index < 0 || d.index === count - 1 ? 0 : d.index,0)
  d.mode = 'paths'
  s.playing = true
  refresh()
  function tick(now) {
    if (!s.playing || d !== doc()) return
    let fraction = d.run.fraction + step(now) * s.tempo / 420
    if (fraction >= 1) {
      if (d.index === count - 1) {
        stop()
        seek(d, d.index)
        refresh()
        return
      }
      fraction -= 1
      start(d.index+1, fraction)
      refresh(true)
    }
    d.run.fraction = fraction
    if (animate) {
      d.run.tip = reveal(d.run.track, fraction)
      moveCursor($('.chart'),d,d.index+fraction)
      views[0].request(true)
    }
    timer = requestAnimationFrame(tick)
  }
  timer = requestAnimationFrame(tick)
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return
  if (s.playing) play()
  s.tape?.pause()
})

function scrubPair(i,index) {
  const peer = s.docs[1-i]
  const local = i === s.active && !s.paired && !peer.pick && !peer.focus
  s.active = i
  const d = doc()
  d.mode = 'paths'
  seek(d,index)
  clearPeer(i)
  refresh(true, local)
}

function clearPeer(i) {
  if (s.mode !== 'compare') return
  const peer = s.docs[1-i]
  peer.pick = null
  peer.focus = null
  s.paired = false
}

function scrub(index, keepRange = false) {
  if (s.mode === 'compare') return scrubPair(s.active,index)
  const interrupted = s.playing
  stop()
  const d = doc()
  if (d.mode === 'solid') {
    d.mode = 'paths'
    $('.hud').replaceChildren(...controls())
  }
  seek(d, index)
  if (interrupted && keepRange) {
    const head = $('.timeline-head')
    head.children[1].replaceWith(iconButton('play', 'Play layers', play))
  }
  refresh(keepRange)
}

function focus(i, fn, fromViewport = false, keepIndependentPeer = false) {
  stop()
  const change = i !== s.active
  s.active = i
  const d = doc()
  fn(d)
  if (d.focus && !fromViewport) {
    d.mode = 'paths'
    if (d.focus.index > d.index) d.mode = 'solid'
  }
  if (s.mode === 'compare') {
    if (d.pick?.type === 'selection') linkEvent(s,i,current(d))
    else if (!keepIndependentPeer || s.paired) clearPeer(i)
    if (d.scope !== 'part') s.aligned = false
    syncCamera(i)
    refresh()
  } else if (change) render()
  else refresh()
}

const profileFor=f=>f.target?{printer:f.target.printer,slicer:f.target.slicer}:f.profile || {}
function settings() {
  if (s.busy) return
  const labels = s.docs.map((d,i) => el('input', { type: 'text', maxLength: 64, value: d.name,
    'aria-label': 'Label ' + letter(i) }))
  const profiles = labels.map((node,i) => profileFields(i, node, profileFor(s.inputs[i]),!!s.inputs[i].target))
  const rate = el('input', { type: 'text', value: s.rate, placeholder: 'No price assumed',
    inputMode: 'decimal', 'aria-label': 'CAD per kg for T0 and T1', maxLength: 10 })
  const tower = select('Tower policy', s.tower, [
    ['profile','Use profile when supported'], ['unknown','Unknown · withhold affected results'],
    ['include','Assume included'], ['skip','Assume skipped']
  ], () => {})
  dialog('Analysis settings',
    profiles.map(f => f.node),
    box('hint', 'Import only · no slicing. A profile cannot override contradictory evidence. Choosing an undeclared printer is an assumption.'),
    adapterTable(),
    el('label', {}, 'WIPE_TOWER interpretation', tower),
    el('label', {}, 'Illustrative CAD/kg for T0 and T1 · optional', rate),
    box('hint', 'Applies to supported explicit advances only. Missing rates stay unknown. Other logical tools are not priced. Never a measured cost or whole-job quote.'),
    button('Apply and reanalyze', async () => {
      if (rate.value && !/^(?:0|[1-9]\d{0,4})(?:\.\d{1,4})?$/.test(rate.value)) {
        rate.setCustomValidity('Enter a nonnegative decimal with up to four places.')
        rate.reportValidity()
        rate.oninput = () => rate.setCustomValidity('')
        return
      }
      $('dialog').close()
      const updated = s.inputs.map((f,i) => ({ ...f, name: labels[i].value.trim() || f.name, profile: profiles[i].read() }))
      await analyze(updated, tower.value, rate.value)
    }, { class: 'primary' }))
}

async function analyze(items, tower = s.tower, rate = s.rate, active = s.active, mode = s.mode) {
  if (s.busy) return false
  stop()
  s.busy = true
  studio?.lock()
  s.token = null
  document.body.classList.add('busy')
  $('#save').disabled = true
  try {
    const library = items.every(f => !f.bytes && Number.isInteger(f.example))
    const result = library ? await window.loadExamples({ ids: items.map(f => f.example), rate }) :
      await window.readPlan({ inputs: items.map(f => f.bytes.toBase64()), tower, rate,
        profiles: items.map(profileFor), links: items.map(f=>f.link ?? null) })
    const report = await unpack(result, items)
    const docs = report.jobs.map((job,i) => project(job, items[i]))
    // Studio is transactional: an unsupported locally generated candidate is
    // not a new job or receipt. Plain G-code imports retain their diagnostics,
    // including an invalid side next to a valid one, as before.
    if (items.length && items.every(f=>f.link && !f.profile)) {
      if (docs.length!==items.length || items.some((f,i)=>f.sha256!==docs[i].job.sha256)) {
        notice('Slice identity mismatch. Try again.')
        return false
      }
      const rejected=docs.find(d=>!valid(d) || !d.job.layers.length || !d.paths.some(p=>p.trace))
      if (rejected) {
        const why=rejected.job.issues.map(i=>reasons[i.code]).find(Boolean)
        notice(why || 'This slice has no supported preview paths. Check the mesh and analysis limits.')
        return false
      }
    }
    for (const item of items) if (item.link) item.receiptSha256??=result.receiptSha256
    Object.assign(s, { docs, token: result.token, inputs: items, report, insights:result.insights, tower, rate,
      adapterComparison:result.adapterComparison,
      mode, active: Math.min(active, docs.length - 1), paired: false, aligned: false })
    if (s.mode === 'compare') {
      if (docs.length === 2 && docs.every(valid)) resetModels(false)
      else s.mode = 'inspect'
    }
    return true
  } catch {
    notice('Analysis failed. Check the native build and limits, then import again.')
  } finally {
    s.busy = false
    studio?.lock()
    document.body.classList.remove('busy')
    render()
  }
}

async function importFiles(files, index) {
  if (s.busy || studio?.busy() || !files.length) return
  if (s.mode==='workshop') return notice('Return to Prepare to import files.')
  if (studio && files.some(f=>/\.(stl|3mf|step|stp)$/i.test(f.name))) {
    if (files.length!==1) return notice('Open one model at a time, or choose up to two G-code exports.')
    return studio.openFile(files[0])
  }
  if (files.length > 2) return notice('Choose one or two plain G-code exports.')
  if (files.some(f => f.size > exportBytes)) return notice(`File too large. Maximum ${exportMiB} MiB per export.`)
  try {
    const batch = await Promise.all(files.map(async f => ({
      name: f.name.replace(/\.(?:gcode|txt|gco)$/i, '').slice(0,64) || 'Export',
      bytes: new Uint8Array(await f.arrayBuffer())
    })))
    if (s.mode==='workshop') return notice('Return to Prepare to import files.')
    if (index != null && batch.length === 1) {
      const items = s.inputs.slice()
      items[index] = batch[0]
      await analyze(items, s.tower, s.rate, index)
    } else {
      await analyze(batch, s.tower, s.rate, 0, studio?.active()?(batch.length===2?'compare':'inspect'):s.mode)
    }
  } catch {
    notice('Could not read that file. The source must be accessible locally.')
  }
}

input.onchange = () => importFiles([...input.files], side)
function loadExamples(ids, rate = s.rate, inspect = false) {
  const inputs = ids.map(i => ({ example: i, name: window.kesshoExamples[i].name }))
  return analyze(inputs, 'profile', rate, 0, ids.length === 2 && !inspect ? 'compare' : 'inspect')
}
if (window.kesshoExamples.length) {
  $('#examples').hidden = false
  $('#examples').onclick = () => {
    if (!s.busy && !studio?.busy()) openExamples(s.inputs.map(f => f.example), loadExamples)
  }
}
window.ondragover = e => { e.preventDefault(); document.body.classList.add('dropping') }
window.ondragleave = e => { if (!e.relatedTarget) document.body.classList.remove('dropping') }
window.ondrop = e => {
  e.preventDefault()
  document.body.classList.remove('dropping')
  if (!$('dialog').open) void importFiles([...e.dataTransfer.files])
}

$('#save').onclick = async () => {
  if (!s.token) return
  try {
    const result = await window.saveReceipt(s.token)
    dialog('Receipt saved', text(result.name), box('hint', 'Exact native JSON · private output directory shown by the launcher.'),
      mono('SHA-256 ' + result.sha256),
      result.companion ? box('hint','STL, pose, profile and slice identities · '+result.companion) : null,
      result.missingCompanion ? box('hint','The receipt was saved, but the transfer manifest could not be written.') : null)
  } catch { notice('Unable to save. Check the output directory or reimport the pair.') }
}

function study(name) {
  const names = window.kesshoStudies
  if (!names.includes(name)) {
    dialog(name + ' · design prototype',
      'This illustration is not installed or could not be verified. Use the checkout with the design branch for static studies.',
      box('hint', 'Inspect and Compare work independently of these illustrations.'))
    return
  }
  const image = el('img', { class: 'study', draggable: false })
  function show(selected) {
    image.alt = selected + ' · static design study, illustrative data'
    image.src = '/study/' + selected.toLowerCase() + '.png'
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', names[i] === selected))
  }
  const tabs = names.map(label => button(label, () => show(label)))
  show(name)
  dialog(['Design studies', span('study-label', 'Illustrative only · not your imported plan')],
    box('study-menu', ...tabs), image)
}

function disabledScreens() {
  if (s.mode==='prepare') return new Set(['Inspect','Compare'].filter(name=>studio.nav(name)))
  return new Set(s.docs.length===2&&s.docs.every(valid)?[]:['Compare'])
}

function navigate(mode) {
  if (mode===s.mode) return
  if (mode==='workshop') {
    previousWorkspace=s.mode
    previousNav=disabledScreens()
    stop()
    s.mode=mode
    return render()
  }
  if (s.mode==='workshop') {
    // Re-enter through the original workspace. Prepare still checks its
    // current model and slice, including around an unsliced edit.
    s.mode=previousWorkspace
    if (mode===s.mode) return render()
  }
  studio.go(mode)
}

function header() {
  const preparing = s.mode==='prepare'
  if (studio) {
    studio.sliceBtn.hidden=!preparing
    $('#save').hidden=preparing||s.mode==='workshop'
    workshop.add.hidden=s.mode!=='workshop'
  }
  if (!preparing) $('#project').replaceChildren(glyph('cube'), text(s.docs.length === 2 ? 'Paired exports' :
    doc()?.sample ? 'Synthetic' : doc() ? doc().name : 'Import'), glyph('down', 14))
  $('#project').title=preparing?'Local projects':'Import one or two plain G-code exports'
  if (!preparing) $('#project').onclick = () => open()
  const screens = [['cube','Prepare'], ['layers','Inspect'], ['compare','Compare'], ['workshop','Workshop']]
  const unavailable=s.mode==='workshop'?previousNav:disabledScreens()
  $('nav').replaceChildren(...screens.map(([icon,name]) => {
    const prototype = !studio&&(name==='Workshop'||name==='Prepare')
    const disabled = unavailable.has(name)
    return button(name, () => {
      if (studio?.busy()) return
      if (prototype) study(name)
      else if (studio) navigate(name.toLowerCase())
      else workspace(name.toLowerCase())
    }, { class: name.toLowerCase() === s.mode ? 'selected' : '', disabled,
      title: prototype ? name + ' · design prototype' : disabled ? name==='Inspect'?'Slice a model or open G-code':'Requires paired comparison' : name },
    glyph(icon), name)
  }))
  const save = $('#save')
  save.replaceChildren(glyph('export'), 'Export report')
  save.disabled = !s.token
  save.title=s.docs.length===2?'Export both plans in one report':'Export report'
}

function footer() {
  const d = doc()
  const state = d ? d.sample ? 'SYNTHETIC' : d.job.state.toUpperCase() : 'OFFLINE'
  $('footer').replaceChildren(glyph('branch', 16), span('', studio?'Kessho · Studio':'Kessho 0.1'), span('divider'),
    text(state), d?.sample ? 'Example only · never print' : 'Written plan · no printer connected',
    d && valid(d) ? button('Review findings', s.warnings, {}, d.job.issues.length + (d.job.suppressed?'+':'') + ' issues') : '',
    span('grow'), button('Keyboard shortcuts', help, {}, 'Shortcuts  ?'),
    mono((d ? letter(s.active) + ' / ' : '') + s.mode.toUpperCase() + ' / mm'))
}

$('dialog').addEventListener('toggle', () => {
  if (!$('dialog').open) return
  s.tape?.pause()
  if (s.playing) play()
})

function help() {
  dialog('Keyboard & pointer', box('hint', 'Focus a viewport with Tab. Drag to orbit, Shift-drag or right-drag to pan, wheel to zoom. Click any visible strand for its source.'),
    el('p', {}, 'Arrows · orbit  /  Shift + arrows · pan  /  + or − · zoom  /  0 · fit'),
    el('p', {}, '[ and ] · previous or next layer  /  E · tool events  /  W · findings'),
    el('p', {}, 'S · view source  /  F · feature filter  /  V · text paths  /  Esc · close dialog'),
    el('p', {}, 'R · event replay  /  [ ] · step  /  Space · pause or resume.'),
    el('p', {}, 'Space · play or pause layers. A layer sweeps over its visible paths at the selected display speed, not printer time.'))
}

window.addEventListener('keydown', e => {
  if (s.mode==='prepare' || s.mode==='workshop' || e.ctrlKey || e.metaKey || e.altKey || $('dialog').open || s.busy ||
      ['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)) return
  if (e.key === '?') return help()
  if (!valid(doc())) return
  const key = e.key.toLowerCase()
  if (key === 'r') return toggleReplay()
  if (s.tape && key === ' ' && e.target.tagName !== 'BUTTON') {
    e.preventDefault()
    return s.tape.play()
  }
  if (key === ' ' && s.mode === 'inspect' && e.target.tagName !== 'BUTTON') {
    e.preventDefault()
    return play()
  }
  if (s.tape && (key === '[' || key === ']')) return s.tape.step(key === ']' ? 1 : -1)
  if (key === 'e') s.events()
  if (key === 'w') s.warnings()
  if (key === 's') source(s, s.active, current(doc())?.line || 1)
  if (key === 'f') filter()
  if (key === 'v') toggleText()
  if (key === '[' || key === ']') scrub(doc().index + (key === ']' ? 1 : -1))
})

function filter() {
  const d = doc()
  const features = [...new Set(d.paths.map(p => p.m.feature))]
  const feature = select('Path feature', d.feature, [['','All features'], ...features.map(f => [f,f])], () => {})
  const logical = select('Tool filter', d.tool ?? '', [['','All tools'], ...d.job.tools.map(t => [t.id,tool(t.id)])], () => {})
  const extra = el('input', { type: 'checkbox', checked: d.nonDeposit, 'aria-label': 'Other motion' })
  dialog('Path visibility', el('label', {}, 'Feature · current region', feature),
    el('label', {}, 'Logical tool', logical), el('label', { class: 'with-icon' }, extra, 'Show other motion'),
    box('hint', d.positive?'The default view traces positive E commands in marked layers. Deposition is unknown. Blue shows other resolved motion.':
      'Blue marks resolved segments without a known positive advance. Missing endpoints are never bridged. The ledger and source remain unfiltered.'),
    button('Apply filter', () => {
      delete d.run
      Object.assign(d, { feature: feature.value, tool: logical.value ? +logical.value : null, nonDeposit: extra.checked })
      if (!s.tape) seek(d, d.index)
      clearPeer(s.active)
      $('dialog').close()
      refresh()
    }, { class: 'primary' }))
}

function blank(d) {
  const intro = !d
  const loadExample = async () => {
    const bytes = Uint8Array.fromBase64(await window.workedExample())
    await analyze([{ name: 'Worked trace', bytes, sample: true }])
  }
  const reason = !intro && importReason(d.job)
  return box('empty-state', box('isometric', glyph(intro ? 'cube' : 'warning', 92)),
    box('eyebrow', intro ? 'Local workspace' : 'Not a supported plan'),
    el('h1', {}, intro ? 'Inspect a toolpath' : 'Cannot inspect ' + letter(s.active)),
    el('p', {}, intro ? 'Drop one or two plain G-code exports here. Your files stay on this computer.' :
      reason || 'Choose a plain text export, not a project, archive or binary. The other export is preserved.'),
    reason && button('Review import options', settings, { class: 'quiet' }),
    button(intro ? 'Choose exports' : 'Replace input', () => open(intro ? undefined : s.active),
      { class: 'primary' }, glyph('import'), intro ? 'Choose exports' : 'Replace input'),
    intro ? button('Open synthetic example', loadExample, { class: 'quiet' }) : mono(d.job.issues.at(-1)?.code || 'invalid'))
}

function toggleText() {
  if (s.playing || doc()?.run) stop()
  s.textOnly = !s.textOnly
  render()
}

function controls() {
  const d = doc()
  if (s.tape) return [box('modes',
    button('Back to layers', toggleReplay, {}, glyph('layers'),'Layers'),
    button('Filter features and tools',filter,{},'Filter'),
    button('Current source',() => s.source(s.active,d.until),{},glyph('source'),'Source'))]
  if ($('.outline')) return [box('modes',
    button('Try 3D', () => { stop(); s.textOnly = false; render() }),
    button('Filter features and tools', filter, {}, 'Filter'),
    button('Projection and evidence', s.info, {}, 'Evidence'))]
  const modes = box('modes', ...[['solid','Solid'],['paths','Toolpaths'],['cut','Cutaway']].map(([key,name]) =>
    button(name, () => { stop(); d.mode = key; refresh() }, { 'aria-pressed': d.mode === key },
      key === 'cut' ? glyph('cut') : null, name)))
  const filters = d.feature || d.tool != null || d.nonDeposit
  const toolbar = box('toolbar', iconButton('orbit', 'Orbit', () => { d.pan = false; refresh() }, { 'aria-pressed': !d.pan }),
    iconButton('pan', 'Pan', () => { d.pan = true; refresh() }, { 'aria-pressed': !!d.pan }),
    iconButton('cut', 'Toggle cutaway', () => { stop(); d.mode = d.mode === 'cut' ? 'paths' : 'cut'; refresh() },
      { 'aria-pressed': d.mode === 'cut' }),
    iconButton('settings', 'Filter features and tools', filter, { 'aria-pressed': !!filters }),
    iconButton('source', 'Text paths', toggleText),
    iconButton('fit', 'Fit and reset camera', () => { d.camera = home(); refresh() }))
  const clip = d.mode === 'cut' ? box('clip', span('', 'Section'),
    el('input', { type: 'range', min: 0, max: 100, step: .1, value: d.clip * 100, 'aria-label': 'Cut plane X',
      oninput: e => { d.clip = +e.target.value / 100; views[0]?.request(true) } })) : null
  const status = button('Projection and evidence', s.info, { class: 'projection' }, glyph('cube'), 'Orthographic', glyph('down',14))
  const chip = filters ? button('Edit active filter', filter, { class: 'filter-chip' },
    [d.feature, d.tool != null && tool(d.tool), d.nonDeposit && 'Other motion'].filter(Boolean).join(' · ')) : null
  return [modes, toolbar, status, clip, chip].filter(Boolean)
}

function render() {
  studio?.release()
  document.body.classList.toggle('preparing',s.mode==='prepare')
  document.body.classList.toggle('workshopping',s.mode==='workshop')
  for (const [selector,standard,label] of [['#stage','Geometry','Build volume'],
    ['#rail','Scenarios and setup','Equipment'],['#transport','Layer timeline','Feed positions'],
    ['#inspector','Evidence inspector','Printer record']])
    $(selector).setAttribute('aria-label',s.mode==='workshop'?label:standard)
  views.forEach(v => v?.dispose())
  views = []
  stage.replaceChildren()
  if (s.mode==='prepare') { studio.mount();return }
  if (s.mode==='workshop') {header();workshop.mount();return}
  const d = doc()
  if (!valid(d)) stage.append(blank(d))
  else {
    const pair = s.mode === 'compare'
    if (pair) stage.append(box('compare-head'),box('duet'))
    for (const i of pair ? [0,1] : [s.active]) {
      const host = box(pair ? 'scene pair' : 'scene')
      const hud = box(pair ? 'pair-data' : 'hud')
      if (pair) $('.duet').append(box('pane',host,hud))
      else stage.append(host,hud)
      const onLine = n => focus(i, target => address(target,n), true)
      let view
      if (!s.textOnly) {
        try {
          view = mountScene(host, s.docs[i], {
            onCamera: () => syncCamera(i), onLine, prepared: Boolean(s.inputs[i]?.link), inMotion: () => s.playing || s.tape?.running
          }, 'Viewport ' + letter(i))
          host.querySelector('canvas').addEventListener('webglcontextlost', () => {
            if (!host.isConnected) return
            stop()
            s.textOnly = true
            render()
            notice('Graphics context lost. Showing source-linked paths.')
          })
        } catch {
          notice('WebGL2 unavailable. Showing source-linked paths.')
        }
      }
      views.push(view || mountOutline(host, s.docs[i], onLine))
    }
  }
  header()
  refresh()
}

function refresh(keepRange = false, local = false) {
  const d = doc()
  const inspectorPane = $('#inspector')
  const inspectorScroll = inspectorPane.scrollTop
  inspectorPane.replaceChildren(...(s.mode === 'compare' ? differencePanel(s) : inspector(s)))
  if (inspectorScroll) inspectorPane.scrollTop = inspectorScroll
  if (keepRange && s.mode === 'inspect' && valid(d)) {
    if (s.tape?.panel.isConnected || (!s.tape && $('.chart'))) {
      if (!s.tape) moveCursor($('.chart'), d)
      views[0].request(true)
      return
    }
  }
  if (!local) {
    $('#rail').replaceChildren(...rail(s))
    const link=s.inputs[s.active]?.link
    if (link && studio && valid(d)) $('#rail').prepend(box('sliceActions',
      s.inputs[s.active].scenario?null:button('Ask about this slice',()=>studio.askAbout(link),{class:'askSlice'},glyph('spark',15),'Ask'),
      s.inputs[s.active].archived?span('muted','Archive · review only'):button('Save G-code',()=>studio.copyExport(),{disabled:!s.token},glyph('export',15),'Save G-code'),
      !s.inputs[s.active].archived&&s.inputs[s.active].projectSha256?button('Save 3MF',()=>studio.copyExport(true),{disabled:!s.token},
        glyph('export',15),'Save 3MF'):null))
  }
  const transport = $('#transport')
  if (s.mode === 'compare') {
    if (!local) $('.compare-head').replaceChildren(...compareHead(s))
    document.querySelectorAll('.pair-data').forEach((node,i) => {
      if (local && i !== s.active) return
      s.docs[i].unpose = i === 1 && s.aligned && s.docs[i].scope === 'part'
      const [name,slider,stats] = overlay(s,i)
      const previous = node.querySelector('.pair-slider')
      if (keepRange && previous) {
        node.firstChild.replaceWith(name)
        node.lastChild.replaceWith(stats)
        previous.firstChild.replaceWith(slider.firstChild)
        previous.lastChild.replaceWith(slider.lastChild)
        const range = previous.querySelector('input')
        range.value = slider.querySelector('input').value
        range.setAttribute('aria-valuetext',slider.querySelector('input').getAttribute('aria-valuetext'))
      } else node.replaceChildren(name,slider,stats)
    })
    if (local && transport.querySelector('.comparison-time')) {
      // A height seek clears change selections but does not change the tracks.
      for (const marker of transport.querySelectorAll('.marker-strip [aria-pressed=true]'))
        marker.setAttribute('aria-pressed', 'false')
    } else transport.replaceChildren(compareTimeline(s))
    views.forEach((v,i) => { if (!local || i === s.active) v.request(keepRange && i === s.active) })
    if (!local) footer()
    return
  }
  if (s.tape) {
    if (!s.tape.panel.isConnected) transport.replaceChildren(s.tape.panel)
  } else transport.replaceChildren(timeline(s))
  if (valid(d)) {
    $('.hud').replaceChildren(...controls())
    views[0].request(keepRange || s.playing)
  }
  footer()
}

if (window.kesshoStudio) {
  const css=el('link',{rel:'stylesheet',href:'/studio.css'})
  const ready=new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject})
  document.head.append(css)
  const [{prepare},{workshop:devices},{spoolTool},{machineTool},{mappingTool},{fleetTool}]=await Promise.all([
    import('./studio.js'),import('./workshop.js'),import('./spools.js'),import('./machine-dialog.js'),
    import('./mapping-dialog.js'),import('./fleet-dialog.js'),ready])
  workshop=devices({active:()=>s.mode==='workshop',study,extensions:[spoolTool,machineTool,mappingTool,fleetTool]})
  document.body.classList.add('canPrepare')
  document.title='Kessho 結晶 · Prepare, slice and inspect'
  studio=prepare({state:s,analyze,render,open,workspace,study,stop,header})
  if (!window.kesshoInitial) s.mode='prepare'
}
if (window.kesshoInitial) {
  const { ids, rate, inspect } = window.kesshoInitial
  void loadExamples(ids, rate, inspect)
} else render()
