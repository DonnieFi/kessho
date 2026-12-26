import { exportMiB } from './limits.js'
import { $, box, button, dialog, el, glyph, letter, select, span, text } from './dom.js'

const slicers = { elegoo: 'ElegooSlicer 1.5.3.5', orca: 'OrcaSlicer 2.5.4',
  bambu: 'Bambu Studio 02.09.02.65', cura: 'Cura 5.0.0', prusa: 'PrusaSlicer 2.9.2' }
export const printers = { cc2: 'Centauri Carbon 2', p1s: 'Bambu Lab P1S', ender3: 'Creality Ender-3',
  neptune3: 'Elegoo Neptune-3', s5: 'Ultimaker S5', s7: 'Ultimaker S7' }

export function profileFields(i, label, profile = {}, locked = false) {
  const field = (key, options) => select(key + ' ' + letter(i), profile[key.toLowerCase()] || 'auto',
    [['auto', 'Detect from export'], ...Object.entries(options)], () => {})
  const slicer = field('Slicer', slicers)
  const printer = field('Printer', printers)
  slicer.disabled=printer.disabled=locked
  const node = box('profile-fields', el('label', {}, 'Label ' + letter(i) + ' · display only', label),
    el('label', {}, 'Slicer ' + letter(i), slicer), el('label', {}, 'Printer ' + letter(i), printer),
    locked?span('hint','Printer and slicer fixed by the local slice.'):null)
  return { node, read: () => ({ slicer: slicer.value, printer: printer.value }) }
}

export const reasons = {
  'move-limit': 'Blood’s 250,000-move analysis limit was exceeded. Try a smaller model or coarser layers.',
  'line-limit': 'Blood’s line limit was exceeded (500,000 lines or an overlong line). Try a smaller plain-text export.',
  'input-limit': `This export exceeds the ${exportMiB} MiB analysis limit.`,
  'move': 'The analyzer could not read a motion record. Check the source export.',
  'choose-printer': 'No supported printer was identified. Choose one in Analysis settings only if you know the export.',
  'printer-conflict': 'The selected printer and the export disagree, or the file has conflicting printer declarations.',
  'slicer-conflict': 'The slicer selection does not match the file header.',
  'unsupported-profile': 'This combination of printer and G-code dialect has not been verified.',
  'unsupported-printer': 'This printer is outside the verified import profiles.',
  'unsupported-slicer': 'This exporter is not supported. Choose an original export from a verified slicer.',
  'missing-slicer': 'The printer or dialect needs a slicer header. Choose the original, unmodified export.',
  'unsupported-slicer-version': 'This version is outside the verified import profiles.',
  'ambiguous-slicer': 'The export has conflicting slicer declarations.'
}

export function importReason(job) {
  const issue=job.issues.at(-1)
  if (issue?.code==='unsupported-printer') {
    const declaration=job.facts.find(f=>f.line===issue.line &&
      ['printer_model','target_machine','printer_hint','printer_settings_id'].includes(f.key))
    const id=declaration?.value
    if (id && /^[a-z0-9 ._()+-]{1,72}$/i.test(id))
      return 'Unsupported printer “'+id+'” at L'+issue.line+'. A manual selection cannot override a declared printer. Choose an export from a verified profile.'
  }
  return reasons[issue?.code]
}

function expand(base64) {
  const bytes = Uint8Array.fromBase64(base64)
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream)
}

export async function unpack(result, items) {
  const [report, ...sources] = await Promise.all([
    result.json ? JSON.parse(result.json) : expand(result.gzip).json(),
    ...(result.sources || []).map(data => expand(data).bytes())
  ])
  sources.forEach((bytes,i) => { items[i].bytes = bytes })
  return report
}

export function openExamples(current, load) {
  const entries = window.kesshoExamples.map(({ title }, i) => [String(i), title])
  const a = select('Example A', String(current[0] ?? 0), entries, update)
  const b = select('Example B', current[1] == null ? '' : String(current[1]),
    [['', 'None · inspect a single export'], ...entries], update)
  const groups = new Map()
  window.kesshoExamples.forEach(({pair},i) => {
    if (!pair) return
    if (!groups.has(pair)) groups.set(pair, [])
    groups.get(pair).push(String(i))
  })
  const shortcuts = [...groups].filter(([,ids]) => ids.length === 2).map(([name,ids]) =>
    button('Use ' + name, () => {
      a.value = ids[0]
      b.value = ids[1]
      update()
    }, { 'data-pair':ids.join(':') }, glyph('compare'), span('',name)))
  const submit = button('Open examples', () => {
    $('dialog').close()
    load([a, b].filter(field => field.value !== '').map(field => Number(field.value)))
  }, { class: 'primary' })
  function update() {
    shortcuts.forEach(node => node.setAttribute('aria-pressed', node.dataset.pair === a.value + ':' + b.value))
    const title = b.value ? 'Open in Compare' : 'Open in Inspect'
    submit.textContent = title
    submit.setAttribute('aria-label', title)
    submit.title = title
  }
  update()
  dialog('Local examples', text('Choose one or two offline exports.'),
    shortcuts.length ? box('quick-pairs', shortcuts) : null,
    el('label', {}, 'Scenario A', a), el('label', {}, 'Scenario B', b),
    box('hint', 'These are actual slicer outputs, not printer measurements. Check profiles before comparing jobs. No files are sent to a printer.'), submit)
}
