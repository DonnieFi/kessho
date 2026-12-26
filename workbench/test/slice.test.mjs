import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { sliceModel } from '../slice.mjs'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const presetPath = process.env.KESSHO_SLICER_PRESET
const real = presetPath ? {} : { skip: 'set KESSHO_SLICER_PRESET to the pinned local preset' }

// Independent small binary STL writer. Boxes are [x0, x1, y0, y1, z0, z1].
function makeStl(boxes) {
  const triangles = []
  for (const [x0, x1, y0, y1, z0, z1] of boxes) {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]
    for (const [a, b, c, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4],
      [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
      triangles.push([v[a], v[b], v[c]], [v[a], v[c], v[d]])
    }
  }
  const bytes = Buffer.alloc(84 + 50 * triangles.length)
  bytes.write('kessho-test-stl', 0)
  bytes.writeUInt32LE(triangles.length, 80)
  let at = 84
  for (const [a, b, c] of triangles) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    const length = Math.hypot(...n) || 1
    for (let i = 0; i < 3; i++) { bytes.writeFloatLE(n[i] / length, at); at += 4 }
    for (const p of [a, b, c]) for (let i = 0; i < 3; i++) { bytes.writeFloatLE(p[i], at); at += 4 }
    bytes.writeUInt16LE(0, at); at += 2
  }
  return bytes
}

const cube = (width = 20, depth = 20, height = 10) =>
  makeStl([[-width / 2, width / 2, -depth / 2, depth / 2, 0, height]])
const validOptions = { layer: 0.2, infill: 20, support: false }
const absentPreset = '/nonexistent/untrusted-slice-preset.ini'

test('rejects malformed or out-of-pose STL bytes before reading a preset', async () => {
  const good = cube()
  const nanNormal = Buffer.from(good)
  nanNormal.writeFloatLE(Number.NaN, 84)
  const nanVertex = Buffer.from(good)
  nanVertex.writeFloatLE(Number.NaN, 96)
  const degenerate = Buffer.from(good)
  degenerate.fill(0, 84, 134)
  const cases = [
    ['string', 'solid cube', /Buffer/],
    ['typed array', new Uint8Array(good), /Buffer/],
    ['null', null, /Buffer/],
    ['short', Buffer.alloc(83), /between 84 bytes and 8 MiB/],
    ['zero records', Buffer.alloc(84), /record size is inconsistent/],
    ['trailing byte', Buffer.concat([good, Buffer.alloc(1)]), /record size is inconsistent/],
    ['ASCII STL', Buffer.from('solid cube\nendsolid cube\n'), /between 84 bytes and 8 MiB/],
    ['oversize', Buffer.alloc(8 * 1024 * 1024 + 1), /between 84 bytes and 8 MiB/],
    ['non-finite normal', nanNormal, /non-finite normal/],
    ['non-finite vertex', nanVertex, /non-finite vertex/],
    ['degenerate triangle', degenerate, /degenerate triangle/],
    ['off-center X', makeStl([[-9, 11, -10, 10, 0, 10]]), /centered on the origin/],
    ['off-center Y', makeStl([[-10, 10, -9, 11, 0, 10]]), /centered on the origin/],
    ['below Z 0', makeStl([[-10, 10, -10, 10, -1, 10]]), /start at Z 0/],
    ['above Z 0', makeStl([[-10, 10, -10, 10, 1, 10]]), /start at Z 0/]
  ]
  for (const [label, stl, expected] of cases)
    await assert.rejects(sliceModel(stl, validOptions, absentPreset), expected, label)
})

test('accepts only declared layer, infill and support options', async () => {
  const stl = cube()
  const bad = [
    null, 'options', [], ['layer', 'infill', 'support'],
    {}, { layer: 0.2, infill: 20 }, { layer: 0.2, infill: 20, support: false, extra: 1 },
    { layer: 0.1, infill: 20, support: false },
    { layer: 0.3, infill: 20, support: false },
    { layer: '0.2', infill: 20, support: false },
    { layer: 0.2, infill: 0, support: false },
    { layer: 0.2, infill: 25, support: false },
    { layer: 0.2, infill: '20', support: false },
    { layer: 0.2, infill: 20.5, support: false },
    { layer: 0.2, infill: 20, support: 1 },
    { layer: 0.2, infill: 20, support: 'true' }
  ]
  for (const options of bad)
    await assert.rejects(sliceModel(stl, options, absentPreset), /Slicer|Layer|Infill|Support/,
      JSON.stringify(options))
  for (const path of ['preset.ini', '', 42, '/tmp/preset\u0000.ini', '/' + 'a'.repeat(4096)])
    await assert.rejects(sliceModel(stl, validOptions, path), /preset path/)
})

test('rejects preset files that are missing, irregular, oversized or not pinned', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kessho-slice-test-'))
  try {
    const stl = cube()
    const altered = join(directory, 'altered.ini')
    await writeFile(altered, 'post_process = /bin/true\n', { mode: 0o600 })
    await assert.rejects(sliceModel(stl, validOptions, altered), /digest is not allowed/)
    await assert.rejects(sliceModel(stl, validOptions, directory), /not a regular file/)
    await assert.rejects(sliceModel(stl, validOptions, join(directory, 'missing.ini')), /unavailable/)
    const large = join(directory, 'large.ini')
    await writeFile(large, Buffer.alloc(1024 * 1024 + 1, 0x61), { mode: 0o600 })
    await assert.rejects(sliceModel(stl, validOptions, large), /size is not allowed/)
    for (const error of await Promise.allSettled(
      [altered, directory].map(path => sliceModel(stl, validOptions, path))
    ).then(results => results.map(result => String(result.reason)))) {
      assert.ok(!error.includes(directory))
      assert.ok(!error.startsWith('Error: /'))
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('real pinned preset slices a supported part with verified identities', real, async () => {
  assert.ok(presetPath)
  const stl = makeStl([[-2, 2, -2, 2, 0, 8], [-10, 10, -10, 10, 8, 12]])
  const { gcode, manifest } = await sliceModel(stl, { layer: 0.15, infill: 15, support: true }, presetPath)
  assert.ok(Buffer.isBuffer(gcode))
  const text = gcode.toString('utf8')
  assert.match(text, /^; generated by PrusaSlicer 2\.9\.2 /)
  assert.match(text, /^; layer_height = 0\.15$/m)
  assert.match(text, /^; fill_density = 15%$/m)
  assert.match(text, /^; support_material = 1$/m)
  assert.match(text, /^;TYPE:Support material/m)

  assert.equal(manifest.input.sha256, sha256(stl))
  assert.equal(manifest.input.bytes, stl.length)
  assert.equal(manifest.input.triangles, 24)
  assert.deepEqual(manifest.input.bounds, {
    min: { x: -10, y: -10, z: 0 }, max: { x: 10, y: 10, z: 12 }
  })
  assert.deepEqual(manifest.input.dimensions, { x: 20, y: 20, z: 12 })
  assert.equal(manifest.preset.sha256, sha256(await readFile(presetPath)))
  assert.equal(manifest.preset.bytes, (await readFile(presetPath)).length)
  assert.equal(manifest.preset.printerModel, 'ENDER3')
  assert.equal(manifest.preset.printSettingsId, '0.20 mm NORMAL (0.4 mm nozzle) @CREALITY')
  assert.equal(manifest.preset.filamentSettingsId, 'Generic PLA @CREALITY')
  assert.equal(manifest.preset.printerSettingsId, 'Creality Ender-3 (0.4 mm nozzle)')
  assert.equal(manifest.slicer.name, 'PrusaSlicer')
  assert.equal(manifest.slicer.version, '2.9.2')
  assert.match(manifest.slicer.sha256, /^[0-9a-f]{64}$/)
  assert.equal(manifest.settings.layerHeight, 0.15)
  assert.equal(manifest.settings.firstLayerHeight, 0.2)
  assert.equal(manifest.settings.infillPercent, 15)
  assert.equal(manifest.settings.support, true)
  assert.equal(manifest.settings.nozzleDiameter, 0.4)
  assert.equal(manifest.settings.filamentDiameter, 1.75)
  assert.equal(manifest.settings.filamentDensity, 1.24)
  assert.equal(manifest.settings.filamentType, 'PLA')
  assert.equal(manifest.settings.gcodeFlavor, 'marlin')
  assert.equal(manifest.settings.bedShape, '3x3,228x3,228x228,3x228')
  assert.equal(manifest.settings.maxPrintHeight, 250)
  assert.equal(manifest.output.sha256, sha256(gcode))
  assert.equal(manifest.output.bytes, gcode.length)
  assert.deepEqual(JSON.parse(JSON.stringify(manifest)), manifest)
  const serialized = JSON.stringify(manifest)
  assert.ok(!serialized.includes(presetPath))
  assert.ok(!serialized.includes(tmpdir()))
  assert.doesNotMatch(serialized, /"\/[^"]*"/)
})

test('real pinned preset honors the remaining layer and infill choices', real, async () => {
  assert.ok(presetPath)
  const stl = cube(8, 8, 4)
  for (const [layer, infill, support] of [[0.2, 10, false], [0.2, 20, false], [0.25, 30, true]]) {
    const { gcode, manifest } = await sliceModel(stl, { layer, infill, support }, presetPath)
    assert.equal(manifest.settings.layerHeight, layer)
    assert.equal(manifest.settings.infillPercent, infill)
    assert.equal(manifest.settings.support, support)
    assert.equal(manifest.output.sha256, sha256(gcode))
    const text = gcode.toString('utf8')
    assert.match(text, new RegExp('^; layer_height = ' + String(layer).replace('.', '\\.') + '$', 'm'))
    assert.match(text, new RegExp('^; fill_density = ' + infill + '%$', 'm'))
    assert.match(text, new RegExp('^; support_material = ' + (support ? 1 : 0) + '$', 'm'))
  }
})

test('real pinned preset guards bed, skirt and height bounds before slicing', real, async () => {
  assert.ok(presetPath)
  await assert.rejects(sliceModel(makeStl([[-110, 110, -10, 10, 0, 10]]), validOptions, presetPath),
    /fit the preset bed/)
  await assert.rejects(sliceModel(makeStl([[-10, 10, -10, 10, 0, 251]]), validOptions, presetPath),
    /build height/)
  await assert.rejects(
    sliceModel(makeStl([[-10, 10, -10, 10, 0, 10]]), { layer: 0.2, infill: 20, support: false }, presetPath + '.missing'),
    /unavailable/)
})

test('the optional Ender-3 matrix rows retain their PrusaSlicer preset on restart', real, async t => {
  const { desktop } = await import('../studio.mjs')
  const { initialPlan } = await import('../ui/plan.js')
  const { variants } = await import('../ui/matrix.js')
  const directory = await mkdtemp(join(tmpdir(), 'kessho-matrix-ender-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const options = { preset: presetPath, slicers: true }
  const app = desktop(options, directory)
  t.after(() => app.dispose())
  const model = cube(12, 12, 3)
  const source = { target: 'prusa-ender3', plan: initialPlan(),
    data: model.toString('base64'), sourceSha256: sha256(model) }
  const results = []
  for (const settings of variants(source.plan)) {
    const plan = { ...source.plan, ...settings }
    const row = await app.actions.sliceMatrixRow({ ...source, plan })
    assert.equal(row.target, source.target)
    assert.equal(row.sourceSha256, source.sourceSha256)
    assert.deepEqual(row.plan, plan)
    assert.ok(row.facts.layerCount > 0)
    assert.equal(sha256(Buffer.from(row.bytes, 'base64')), row.sha256)
    results.push(row)
  }
  assert.equal(new Set(results.map(r => r.posedSha256)).size, 1)
  const entries = results.map(({ link }, i) => ({ link, number: i + 1 }))
  const saved = await app.actions.saveProject({ ...source, name: 'Box', branch: 'A',
    modelName: 'Box.stl', entries, failures: [], attempts: [] })
  const second = desktop(options, directory)
  t.after(() => second.dispose())
  const opened = await second.actions.openProject(saved.id)
  for (const [i, item] of opened.entries.entries()) {
    assert.equal(item.stale, false)
    assert.equal(item.receiptSha256, results[i].receiptSha256)
    assert.equal(await second.actions.readProjectSlice(item.link), results[i].bytes)
  }
})
