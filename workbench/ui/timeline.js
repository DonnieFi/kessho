import { el, box, span, text, iconButton, button, letter, tool, mm } from './dom.js'
import { select } from './dom.js'
import { layer, transitions, markerAt, valid } from './projection.js'

export function selectionLabel(e) {
  const prev = e.previous == null ? '' : tool(e.previous) + ' → '
  return 'L' + e.line + ' · ' + e.kind + ' · ' + prev + tool(e.target)
}

export function timeline(s) {
  const d = s.docs[s.active]
  const j = d?.job
  const replay = button('Replay native events',s.replay,{ class:'replay-open' }, 'Replay')
  if (!valid(d) || !j.layers.length) {
    return box('blank-chart', box('between', text(valid(d) ? 'No layer markers' : 'Layer timeline'), valid(d) ? replay : null),
      span('', valid(d) ? 'Use source and path controls.' : 'Available after import.'))
  }
  const n = j.layers.length
  const i = d.index
  const counts=d.traceCounts ?? j.layers.map(l=>l.advance_nm)
  const total = Math.max(1, ...counts)
  const chart = box('chart')
  const bars = box('bars')
  for (const index of j.layers.keys()) {
    const bar = span(index === i ? 'current' : index < i ? 'past' : '')
    bar.style.height = (counts[index] / total * 100) + '%'
    bars.append(bar)
  }
  const title = text('Layer ' + (layer(d)?.id ?? '—'))
  const controls = box('timeline-head',
    iconButton('prev', 'Previous layer', () => s.seek(d.index - 1), { disabled: i <= 0 }),
    iconButton(s.playing ? 'pause' : 'play', s.playing ? 'Pause layers' : 'Play layers', s.play, { disabled: n < 2 }),
    iconButton('next', 'Next layer', () => s.seek(d.index + 1), { disabled: i >= n - 1 }),
    span('divider'), title, span('', '/ ' + n),
    select('Layer playback speed', String(s.tempo), [.5,1,2,4].map(n => [String(n),n+'×']),
      value => { s.tempo = +value }), replay, span('grow'),
    button('Explain layer advances', d.positive?s.info:s.ledger, { class: 'chart-label' },
      d.positive?'Positive E segments per layer':j.advances_known ? 'Explicit advance per layer' : 'Supported terms only · incomplete'))
  const slider = el('input', { type: 'range', min: 0, max: n-1, step: 1, value: Math.max(i, 0),
    'aria-label': 'Layer scrubber ' + letter(s.active), 'aria-valuetext': title.textContent + ' · ' + mm(layer(d)?.z_nm),
    oninput: e => s.seek(+e.target.value, true) })
  chart.append(bars, slider)
  const tick = box('cursor', span('', String(j.layers[i]?.id ?? '')))
  tick.hidden = i < 0
  tick.style.left = ((i+.5) * 100 / n) + '%'
  chart.dataset.active = i
  chart.append(tick)
  const labels = box('labels')
  const step = n <= 16 ? 1 : Math.ceil(n / 10)
  j.layers.forEach((l, i) => {
    if (i && i % step && i !== n - 1) return
    const label = span('', String(l.id))
    label.style.left = ((i+.5) * 100 / n) + '%'
    labels.append(label)
  })
  return box('timeline', controls, chart, labels)
}

// Keep pointer capture and keyboard focus. Move the existing marker and
// update only the changed bars, not the entire chart on each frame.
export function moveCursor(chart, d, position) {
  const i = d.index, n = d.job.layers.length
  const tick = chart.querySelector('.cursor')
  tick.style.left = ((position ?? i+.5)*100/n) + '%'
  const old = +chart.dataset.active
  if (i === old) return
  chart.dataset.active = i
  const title = 'Layer ' + layer(d).id
  const head = chart.previousElementSibling
  const range = chart.querySelector('input')
  head.querySelector('b').textContent = title
  range.value = i
  range.setAttribute('aria-valuetext', title + ' · ' + mm(layer(d).z_nm))
  head.children[0].disabled = i === 0
  head.children[2].disabled = i === n - 1
  const bars = chart.querySelector('.bars').children
  for (let k = Math.max(0, Math.min(old,i)); k <= Math.max(old,i); k++)
    bars[k].className = k === i ? 'current' : k < i ? 'past' : ''
  tick.hidden = false
  tick.firstChild.textContent = layer(d).id
}

export function markers(s, i, byLine) {
  const d = s.docs[i]
  const strip = box('marker-strip')
  for (const e of transitions(d)) {
    if (e.kind !== 'change') continue
    const marker = button(letter(i) + ' ' + selectionLabel(e), () => s.select(i, 'selection', e),
      { 'data-line': e.line, 'aria-pressed': d.pick?.item.line === e.line }, span(''))
    const pos = byLine ? e.line / d.job.lines : (markerAt(d.job.layers, e.line) + .5) / d.job.layers.length
    marker.style.left = (pos * 100) + '%'
    strip.append(marker)
  }
  return strip
}
