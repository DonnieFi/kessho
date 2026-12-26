import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { throughLine } from '../workbench/ui/motion.js'
import { address, project, seek, visibleLayer } from '../workbench/ui/projection.js'

const resolve = createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT, 'package.json') : import.meta.url).resolve
const { gen, property } = await import(resolve('@anomaly/tear/pbt'))
const { propTest } = await import(resolve('@anomaly/tear/pbt/node'))

function analyze(lines) {
  const bytes = Buffer.from(lines.join('\n'))
  const result = spawnSync('build/kessho', ['--json', '-'], { input: bytes, timeout: 3000 })
  assert.ok(result.status === 0 || result.status === 1, String(result.error || result.stderr))
  return { job: JSON.parse(result.stdout).jobs[0], bytes }
}

// The reset might have applied to T0 or T1. An explicit T0 rebase removes
// the ambiguity. With no rebase the two possible origins must agree.
const coordinate = gen.int({ min: -10, max: 10 })
propTest('unknown tool resets never select one of two distinct absolute origins',
  { seed: 4262, maxRuns: 256 },
  property(coordinate, coordinate, coordinate, gen.bool(), (old, reset, next, rebase) => {
    const lines = ['T0', 'G92 E' + old, ';TYPE:Outer wall', 'SET_CONDITION A=FLAG', 'T1',
      'SET_CONDITION_END A=FLAG', 'G92 E' + reset, 'T0']
    if (rebase) lines.push('G92 E' + old)
    lines.push('G1 E' + next + ' F600')
    const { job } = analyze(lines)
    assert.equal(job.moves.length, 1, 'preserve one source move')
    const unique = rebase || old === reset
    assert.equal(job.moves[0].e_nm, unique ? (next - old) * 1e6 : null,
      'only one possible signed displacement')
    assert.equal(job.advances_known, unique, 'certainty follows origin agreement')
    if (unique) assert.equal(job.advance_nm, Math.max(0, next - old) * 1e6, 'exact positive advance')
  }).example([0, 1, 0, false]))

// Record line identities when constructing the input. A layer-zero move
// belongs in the source prefix but in neither neighbouring layer.
const sizes = gen.array(gen.int({ min: 1, max: 5 }), { minLength: 1, maxLength: 12 })
propTest('arbitrary layer sweeps keep original lines and intervening unlayered paths in order',
  { seed: 4263, maxRuns: 256 },
  property(sizes, gen.bool(), (lengths, reverse) => {
    const lines = ['G21', 'G90', 'M83', 'G92 X0 Y0 Z0 E0', 'T0', ';TYPE:Outer wall']
    const expected = [], perLayer = []
    function addPath() {
      lines.push('G1 X' + (expected.length + 1) + ' E.02 F600')
      expected.push(lines.length)
    }
    for (const size of lengths) {
      lines.push(';LAYER:' + (perLayer.length + 1))
      const start = expected.length
      for (let i = 0; i < size; i++) addPath()
      perLayer.push(expected.slice(start))
      lines.push(';LAYER:0')
      addPath()
    }
    const { job, bytes } = analyze(lines)
    const view = project(job, { bytes, name: 'generated.txt' })
    assert.deepEqual(view.paths.map(p => p.m.line), expected, 'all wire lines in source order')
    const order = [...lengths.keys()]
    if (reverse) order.reverse()
    for (const marker of order) {
      seek(view, marker)
      assert.deepEqual(visibleLayer(view).map(p => p.m.line), perLayer[marker],
        'only paths attributed to this marker')
      assert.ok(perLayer[marker].includes(view.focus?.m.line), 'focus points at this layer')
      const line = view.focus.m.line
      assert.equal(view.source[line - 1], lines[line - 1], 'focus cites exact G-code')
    }
    for (const [i, line] of expected.entries()) {
      assert.equal(throughLine(view.paths, line), i + 1, 'cursor includes selected path')
      assert.equal(throughLine(view.paths, line - 1), i, 'cursor excludes later paths')
    }
  }).example([[1], false]))

// Binary search must resolve the exact instruction, including E-only rows
// with no drawable strand and gaps between motions. Shift identities well
// beyond the previous line cap without allocating a huge input per trial.
propTest('late source jumps never snap to a neighbouring move or path',
  { seed: 4264, maxRuns: 128 },
  property(gen.array(gen.int({ min: 0, max: 2 }), { minLength: 1, maxLength: 64 }), rows => {
    const start = 500001 - rows.length
    const moves = [], paths = []
    rows.forEach((kind, i) => {
      if (!kind) return
      const m = { line: start+i, layer: 0 }
      moves.push(m)
      if (kind === 2) paths.push({ m, trace: true })
    })
    const job = { moves, layers: [], selections: [], issues: [], branches: [], facts: [] }
    const d = { job, paths, scope: 'plate', source: { length: 500000 } }
    for (let i=rows.length-1; i>=0; i--) {
      const line = start+i
      address(d, line)
      assert.equal(d.pick.item.line, line)
      assert.equal(d.pick.type, rows[i] ? 'path' : 'source')
      assert.equal(d.focus, paths.find(p => p.m.line === line) || null)
    }
  }))
