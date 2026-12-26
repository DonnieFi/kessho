// No dynamic HTML, including for filenames, receipt content and raw source.
export const $ = selector => document.querySelector(selector)
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null) continue
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value)
    else if (name === 'class') node.className = value
    else if (name.startsWith('aria-') || name.startsWith('data-')) node.setAttribute(name, value)
    else node[name] = value
  }
  node.append(...children.flat().filter(c => c != null && c !== false))
  return node
}
export const box = (name, ...children) => el('div', { class: name }, ...children)
export const span = (name, ...children) => el('span', { class: name }, ...children)
export const text = value => el('b', {}, value)
export const mono = value => el('code', {}, value)
export const button = (label, onclick, attrs = {}, ...children) =>
  el('button', { type: 'button', title: label, 'aria-label': label, onclick, ...attrs },
    children.length ? children : label)
export const iconButton = (icon, label, click, attrs) => button(label, click, attrs, glyph(icon))
export const row = (label, value) => box('row', span('', label), text(value))
export function select(label, value, options, onChange) {
  const node = el('select', { 'aria-label': label, title: label,
    onchange: e => onChange(e.target.value) },
  options.map(([value, name]) => el('option', { value }, name)))
  node.value = value
  return node
}
export const section = (label, ...children) =>
  el('section', { class: 'block' }, box('eyebrow', label), ...children)
export const tool = id => id == null ? 'Unknown' : 'T' + id
export const letter = i => i === 0 ? 'A' : 'B'
export const nth = i => i === 0 ? 'a' : 'b'
export const mm = (nm, precision = 2) => nm == null ? 'Unknown' : (nm / 1e6).toFixed(precision) + ' mm'
export const grams = g => g.toFixed(6).replace(/(\.\d\d\d*?)0+$/,'$1') + ' g'
export const duration = seconds => {
  if (seconds == null) return 'Unknown'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  return (h ? h + 'h ' : '') + (m || h ? m + 'm ' : '') + seconds % 60 + 's'
}

const paths = {
  spark: 'M10 3 12.6 9.4 19 12 12.6 14.6 10 21 7.4 14.6 1 12 7.4 9.4Z M19 2V8 M16 5H22 M20 17V21 M18 19H22',
  send: 'M12 20V4 M5 11 12 4 19 11',
  undo: 'M9 4 3 10 9 16 M4 10H14Q21 10 21 17V20',
  redo: 'M15 4 21 10 15 16 M20 10H10Q3 10 3 17V20',
  cube: 'M3 7 12 2 21 7V17L12 22 3 17Z M3 7 12 12 21 7 M12 12V22',
  layers: 'M2 7 12 2 22 7 12 12Z M2 12 12 17 22 12 M2 17 12 22 22 17',
  compare: 'M3 4H10V20H3Z M14 4H21V20H14Z',
  workshop: 'M3 5H21V10H3Z M3 14H21V19H3Z M6 8H7 M6 17H7',
  printer: 'M3 9V20H21V9Z M5 9V3H19V9 M7 17H17 M10 10V12L12 14 14 12V10',
  export: 'M12 2V15 M7 10 12 15 17 10 M4 15V20H20V15',
  import: 'M12 16V3 M7 8 12 3 17 8 M4 15V20H20V15',
  down: 'M6 9 12 15 18 9', plus: 'M5 12H19 M12 5V19', close: 'M5 5 19 19 M5 19 19 5',
  settings: 'M3 6H14 M18 6H21 M3 18H6 M10 18H21 M14 4H18V8H14Z M6 16H10V20H6Z',
  source: 'M8 6 2 12 8 18 M16 6 22 12 16 18 M14 3 10 21',
  file: 'M6 2H14L19 7V22H6Z M14 2V7H19 M9 12H16 M9 16H14',
  spool: 'M4 3H20 M4 21H20 M7 3V21 M17 3V21 M7 9 17 5 M7 13 17 9 M7 17 17 13 M7 21 17 17',
  nozzle: 'M7 3H17V9H7Z M6 9H18V13L13 18H11L6 13Z M12 18V21',
  cut: 'M4 8 12 4 20 8 12 12Z M4 8V16L12 20 20 16V8 M12 12V20 M1 12H7 M17 12H23',
  pan: 'M12 2V22 M2 12H22 M8 6 12 2 16 6 M8 18 12 22 16 18 M6 8 2 12 6 16 M18 8 22 12 18 16',
  fit: 'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15',
  orbit: 'M21 14C17 18 6 19 3 15S6 6 15 7 M10 5 16 7 13 11 M16 19C10 20 6 15 6 10S11 2 16 6L20 10H16',
  play: 'M8 5V19L19 12Z', pause: 'M8 5V19 M16 5V19',
  prev: 'M6 5V19 M17 6 9 12 17 18Z', next: 'M18 5V19 M7 6 15 12 7 18Z',
  check: 'M4 13 9 18 20 6', branch: 'M6 4V18 M6 14Q18 14 18 7 M4 2H8V6H4Z M4 18H8V22H4Z M16 3H20V7H16Z',
  warning: 'M12 3 22 21H2Z M12 9V14 M12 17V18',
  link: 'M9 15 15 9 M6 11 4 13A5 5 0 0 0 11 20L15 16 M9 8 13 4A5 5 0 0 1 20 11L18 13',
  wave: 'M1 6Q3 2 6 6T11 6 16 6 21 6 M1 12Q3 8 6 12T11 12 16 12 21 12 M1 18Q3 14 6 18T11 18 16 18 21 18'
}

export function glyph(name, size = 18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size,
    'aria-hidden': true, fill: ['play', 'prev', 'next'].includes(name) ? 'currentColor' : 'none',
    stroke: 'currentColor', 'stroke-width': 1.65, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }))
    svg.setAttribute(k, v)
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}

let hide
export function notice(message) {
  const target = $('#notice')
  target.textContent = message
  clearTimeout(hide)
  hide = setTimeout(() => { target.textContent = '' }, 5200)
}

export function dialog(title, ...body) {
  const popup = $('dialog')
  popup.replaceChildren(box('dialog-head', el('h2', { id: 'dialog-title' }, title),
    iconButton('close', 'Close', () => popup.close())), ...body.flat().filter(v => v != null))
  if (!popup.open) popup.showModal()
  return popup
}
