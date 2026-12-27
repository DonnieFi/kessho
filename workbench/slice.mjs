// Local, isolated PrusaSlicer adapter. It never sends, uploads or rewrites G-code.
import { adapters } from './ui/adapters.js'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

const STL_LIMIT = 8 * 1024 * 1024
const PRESET_LIMIT = 1024 * 1024
// SHA-256 of the reviewed Ender-3 0.20 mm PLA Marlin preset.
const PRESET_SHA256 = '36b36d217d83f32de1fdf038b209138ba0a0edfc271a181b8b05941c64f83a9f'
const SLICER = '/usr/bin/prusa-slicer'
const {name:SLICER_NAME,version:SLICER_VERSION}=adapters.find(a=>a.id==='prusa')
const BWRAP = '/usr/bin/bwrap'
const PRLIMIT = '/usr/bin/prlimit'
const LAYERS = new Set([0.15, 0.2, 0.25])
const INFILLS = new Set([10, 15, 20, 30])
const POSE_TOLERANCE_MM = 0.01

const TIMEOUT_MS = 30_000
const CPU_SECONDS = 25
const ADDRESS_SPACE_BYTES = 2 * 1024 * 1024 * 1024
const FILE_LIMIT = 64 * 1024 * 1024
const OPEN_FILES = 128
const TMP_TMPFS_BYTES = 32 * 1024 * 1024
const WORK_TMPFS_BYTES = 1024 * 1024

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function validateOptions(options) {
  if (options === null || typeof options !== 'object' || Array.isArray(options))
    throw new Error('Slicer options must be an object.')
  const keys = Object.keys(options)
  if (keys.length !== 3 || !['layer', 'infill', 'support'].every(key => Object.hasOwn(options, key)))
    throw new Error('Slicer options must contain exactly layer, infill and support.')
  const { layer, infill, support } = options
  if (!LAYERS.has(layer)) throw new Error('Layer must be 0.15, 0.2 or 0.25 mm.')
  if (!INFILLS.has(infill)) throw new Error('Infill must be 10, 15, 20 or 30 percent.')
  if (typeof support !== 'boolean') throw new Error('Support must be a boolean.')
  return { layer, infill, support }
}

function validatePresetPath(presetPath) {
  if (typeof presetPath !== 'string' || presetPath.length === 0 || presetPath.length > 4096 ||
      !isAbsolute(presetPath) || /[\u0000-\u001f\u007f]/.test(presetPath))
    throw new Error('Slicer preset path must be one absolute path.')
}

export function parseBinaryStl(stl) {
  if (!Buffer.isBuffer(stl)) throw new Error('STL input must be a Buffer.')
  if (stl.length < 84 || stl.length > STL_LIMIT)
    throw new Error('Binary STL must be between 84 bytes and 8 MiB.')
  const triangles = stl.readUInt32LE(80)
  if (triangles === 0 || 84 + triangles * 50 !== stl.length)
    throw new Error('Binary STL record size is inconsistent.')

  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < triangles; i++) {
    const at = 84 + i * 50
    for (let j = 0; j < 3; j++)
      if (!Number.isFinite(stl.readFloatLE(at + j * 4)))
        throw new Error('Binary STL contains a non-finite normal.')
    const vertices = []
    for (let k = 0; k < 3; k++) {
      const base = at + 12 + k * 12
      const x = stl.readFloatLE(base), y = stl.readFloatLE(base + 4), z = stl.readFloatLE(base + 8)
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
        throw new Error('Binary STL contains a non-finite vertex.')
      vertices.push([x, y, z])
    }
    const [a, b, c] = vertices
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    const cross = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
    if (!(cross > 1e-12)) throw new Error('Binary STL contains a degenerate triangle.')
    for (const [x, y, z] of vertices) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
  }

  const width = maxX - minX, depth = maxY - minY, height = maxZ - minZ
  if (![width, depth, height].every(Number.isFinite) || !(width > 0) || !(depth > 0) || !(height > 0))
    throw new Error('Binary STL bounds are empty or invalid.')
  if (Math.abs(minZ) > POSE_TOLERANCE_MM ||
      Math.abs((minX + maxX) / 2) > POSE_TOLERANCE_MM ||
      Math.abs((minY + maxY) / 2) > POSE_TOLERANCE_MM)
    throw new Error('STL must start at Z 0 with its XY bounds centered on the origin.')

  return {
    triangles,
    bounds: { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } },
    dimensions: { x: width, y: depth, z: height }
  }
}

function pointInPolygon(x, y, points) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j]
    const cross = (xi - xj) * (y - yj) - (yi - yj) * (x - xj)
    if (Math.abs(cross) <= 1e-9 &&
        x >= Math.min(xi, xj) - 1e-9 && x <= Math.max(xi, xj) + 1e-9 &&
        y >= Math.min(yi, yj) - 1e-9 && y <= Math.max(yi, yj) + 1e-9) return true
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function parseBedShape(text) {
  const points = text.split(',').map(part => {
    const match = /^\s*(-?\d+(?:\.\d+)?)\s*x\s*(-?\d+(?:\.\d+)?)\s*$/.exec(part)
    if (!match) throw new Error('Slicer preset has an invalid bed shape.')
    return [Number(match[1]), Number(match[2])]
  })
  if (points.length < 3) throw new Error('Slicer preset has an invalid bed shape.')
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length]
    area += x1 * y2 - x2 * y1
  }
  if (!(Math.abs(area) > 1e-9)) throw new Error('Slicer preset has an invalid bed shape.')
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const center = [(minX + maxX) / 2, (minY + maxY) / 2]
  if (!pointInPolygon(center[0], center[1], points))
    throw new Error('Slicer preset bed shape is not supported.')
  return { points, center }
}

function parsePreset(preset) {
  let text
  try { text = preset.toString('utf8') }
  catch { throw new Error('Slicer preset is not readable text.') }
  if (text.includes('\u0000')) throw new Error('Slicer preset is not readable text.')
  const fields = new Map()
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.startsWith('#') || raw.startsWith(';')) continue
    const at = raw.indexOf('=')
    if (at < 1) throw new Error('Slicer preset has an invalid line.')
    const key = raw.slice(0, at).trim()
    if (!/^[a-z0-9_]+$/i.test(key) || fields.has(key))
      throw new Error('Slicer preset has an invalid or duplicate field.')
    fields.set(key, raw.slice(at + 1).trim())
  }
  const field = key => {
    const value = fields.get(key)
    if (value === undefined || value === '') throw new Error('Slicer preset is incomplete.')
    return value
  }
  const number = (key, positive = false) => {
    const value = Number(field(key))
    if (!Number.isFinite(value) || (positive && value <= 0))
      throw new Error('Slicer preset is incomplete.')
    return value
  }

  if ((fields.get('post_process') ?? '').trim() !== '')
    throw new Error('Slicer preset contains a post-processing command.')
  if (field('printer_technology') !== 'FFF') throw new Error('Slicer preset is not for FFF printing.')
  if (field('gcode_flavor') !== 'marlin') throw new Error('Slicer preset is not for Marlin G-code.')
  for (const key of ['binary_gcode', 'single_extruder_multi_material', 'complete_objects',
    'spiral_vase', 'wipe_tower', 'raft_layers']) {
    const value = fields.get(key)
    if (value !== undefined && value !== '' && value !== '0')
      throw new Error('Slicer preset enables unsupported output or object modes.')
  }

  const bedShape = field('bed_shape')
  const bed = parseBedShape(bedShape)
  const maxPrintHeight = number('max_print_height', true)
  const minLayerHeight = number('min_layer_height', true)
  const maxLayerHeight = number('max_layer_height', true)
  if (minLayerHeight > maxLayerHeight) throw new Error('Slicer preset has an invalid layer range.')
  const skirts = number('skirts')
  const skirtDistance = number('skirt_distance')
  const firstLayerExtrusionWidth = number('first_layer_extrusion_width', true)
  const brimWidth = number('brim_width')
  if (skirts < 0 || skirtDistance < 0 || brimWidth < 0)
    throw new Error('Slicer preset is incomplete.')
  const margin = (skirts > 0 ? skirtDistance + firstLayerExtrusionWidth : 0) + brimWidth
  for (const key of ['printer_model', 'print_settings_id', 'filament_settings_id', 'printer_settings_id'])
    field(key)

  return { bedShape, bed, maxPrintHeight, minLayerHeight, maxLayerHeight, margin }
}

function guardModel(model, layer, preset) {
  if (layer < preset.minLayerHeight || layer > preset.maxLayerHeight)
    throw new Error('Layer height is outside the preset range.')
  if (model.dimensions.z > preset.maxPrintHeight)
    throw new Error('STL exceeds the preset build height.')
  const [centerX, centerY] = preset.bed.center
  const halfX = model.dimensions.x / 2 + preset.margin
  const halfY = model.dimensions.y / 2 + preset.margin
  for (const [x, y] of [
    [centerX - halfX, centerY - halfY], [centerX + halfX, centerY - halfY],
    [centerX + halfX, centerY + halfY], [centerX - halfX, centerY + halfY]
  ]) {
    if (!pointInPolygon(x, y, preset.bed.points))
      throw new Error('STL does not fit the preset bed with skirt clearance.')
  }
}

export function parseResolved(gcode) {
  const head = gcode.subarray(0, Math.min(gcode.length, 256)).toString('utf8')
  const header = /^; generated by PrusaSlicer (\d+\.\d+\.\d+)(?:\+([A-Za-z0-9]+(?:[-._][A-Za-z0-9]+)*))?(?: on [^\r\n]+)?\r?\n/.exec(head)
  if (!header || header[1] !== SLICER_VERSION || header[2]?.length>64)
    throw new Error('Slicer output is not the expected PrusaSlicer version.')
  const tail = gcode.subarray(Math.max(0, gcode.length - 512 * 1024)).toString('utf8')
  const lines = tail.split(/\r?\n/)
  const start = lines.lastIndexOf('; prusaslicer_config = begin')
  if (start < 0) throw new Error('Slicer output is missing its resolved configuration.')
  const end = lines.indexOf('; prusaslicer_config = end', start + 1)
  if (end < 0) throw new Error('Slicer output is missing its resolved configuration.')
  const config = new Map()
  for (let i = start + 1; i < end; i++) {
    const match = /^; ([a-z0-9_]+) = ?(.*)$/.exec(lines[i])
    if (!match) continue
    if (config.has(match[1])) throw new Error('Slicer output repeats a resolved setting.')
    config.set(match[1], match[2].trim())
  }
  if (config.get('post_process')!=='') throw new Error('Slicer output must disable post-processing.')
  return { version: header[1], config }
}

function resolvedIdentity(resolved, requested, preset) {
  const config = resolved.config
  const string = key => {
    const value = config.get(key)
    if (value === undefined) throw new Error('Slicer output lacks resolved settings.')
    return value
  }
  const number = key => {
    const value = string(key)
    const parsed = Number(value)
    if (value === '' || !Number.isFinite(parsed)) throw new Error('Slicer output lacks resolved settings.')
    return parsed
  }
  const percent = key => {
    const match = /^(\d+(?:\.\d+)?)%$/.exec(string(key))
    if (!match) throw new Error('Slicer output lacks resolved settings.')
    return Number(match[1])
  }
  const boolean = key => {
    const value = string(key)
    if (value === '1') return true
    if (value === '0') return false
    throw new Error('Slicer output lacks resolved settings.')
  }
  const identifier = value => value.length >= 2 && value.startsWith('"') && value.endsWith('"')
    ? value.slice(1, -1) : value

  if (string('gcode_flavor') !== 'marlin' || (config.get('binary_gcode') ?? '0') !== '0')
    throw new Error('Slicer output is not plain Marlin G-code.')
  const layerHeight = number('layer_height')
  const infillPercent = percent('fill_density')
  const support = boolean('support_material')
  if (Math.abs(layerHeight - requested.layer) > 1e-9)
    throw new Error('Slicer did not apply the requested layer height.')
  if (infillPercent !== requested.infill)
    throw new Error('Slicer did not apply the requested infill density.')
  if (support !== requested.support)
    throw new Error('Slicer did not apply the requested support setting.')
  if (number('first_layer_height')!==0.2 || number('nozzle_diameter')!==0.4 ||
      string('filament_type')!=='PLA' || number('filament_diameter')!==1.75 ||
      identifier(string('printer_model'))!=='ENDER3')
    throw new Error('Slicer output changed the reviewed Ender-3 setup.')
  const bedShape = string('bed_shape')
  const maxPrintHeight = number('max_print_height')
  if (bedShape !== preset.bedShape || maxPrintHeight !== preset.maxPrintHeight)
    throw new Error('Slicer did not preserve the preset build volume.')

  return {
    preset: {
      printerModel: identifier(string('printer_model')),
      printSettingsId: identifier(string('print_settings_id')),
      filamentSettingsId: identifier(string('filament_settings_id')),
      printerSettingsId: identifier(string('printer_settings_id'))
    },
    settings: {
      layerHeight,
      firstLayerHeight: number('first_layer_height'),
      infillPercent,
      support,
      nozzleDiameter: number('nozzle_diameter'),
      filamentDiameter: number('filament_diameter'),
      filamentDensity: number('filament_density'),
      filamentType: string('filament_type'),
      gcodeFlavor: string('gcode_flavor'),
      bedShape,
      maxPrintHeight,
      minLayerHeight: number('min_layer_height'),
      maxLayerHeight: number('max_layer_height'),
      skirts: number('skirts'),
      skirtDistance: number('skirt_distance'),
      firstLayerExtrusionWidth: number('first_layer_extrusion_width')
    }
  }
}

async function readPreset(presetPath) {
  let info
  try { info = await stat(presetPath) }
  catch { throw new Error('Slicer preset is unavailable.') }
  if (!info.isFile()) throw new Error('Slicer preset is not a regular file.')
  if (info.size <= 0 || info.size > PRESET_LIMIT) throw new Error('Slicer preset size is not allowed.')
  let bytes
  try { bytes = await readFile(presetPath) }
  catch { throw new Error('Slicer preset is unavailable.') }
  if (bytes.length !== info.size) throw new Error('Slicer preset changed while reading.')
  if (sha256(bytes) !== PRESET_SHA256) throw new Error('Slicer preset digest is not allowed.')
  const parsed = parsePreset(bytes)
  return { bytes, parsed }
}

async function slicerIdentity() {
  try {
    await access(SLICER, constants.X_OK)
    const info = await stat(SLICER)
    if (!info.isFile()) throw new Error()
    const bytes = await readFile(SLICER)
    return sha256(bytes)
  } catch {
    throw new Error('Local slicer is unavailable.')
  }
}

function sandboxArguments(root, options, preset) {
  return [
    '--unshare-all', '--die-with-parent', '--new-session', '--clearenv', '--cap-drop', 'ALL',
    '--ro-bind', '/usr', '/usr',
    '--symlink', 'usr/bin', '/bin',
    '--symlink', 'usr/lib', '/lib',
    '--symlink', 'usr/lib64', '/lib64',
    '--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache',
    '--dev', '/dev',
    '--proc', '/proc',
    '--size', String(TMP_TMPFS_BYTES), '--tmpfs', '/tmp',
    '--size', String(WORK_TMPFS_BYTES), '--tmpfs', '/work',
    '--ro-bind', join(root, 'model.stl'), '/work/model.stl',
    '--ro-bind', join(root, 'preset.ini'), '/work/preset.ini',
    '--bind', join(root, 'out'), '/work/out',
    '--setenv', 'PATH', '/usr/bin:/bin',
    '--setenv', 'HOME', '/tmp',
    '--setenv', 'LANG', 'C.UTF-8',
    '--setenv', 'LC_ALL', 'C.UTF-8',
    '--setenv', 'TZ', 'UTC',
    '--setenv', 'XDG_CACHE_HOME', '/tmp/cache',
    '--setenv', 'XDG_CONFIG_HOME', '/tmp/config',
    '--setenv', 'XDG_DATA_HOME', '/tmp/data',
    '--setenv', 'NO_COLOR', '1',
    '--chdir', '/work',
    '--',
    PRLIMIT,
    `--cpu=${CPU_SECONDS}`,
    `--as=${ADDRESS_SPACE_BYTES}`,
    `--fsize=${FILE_LIMIT}`,
    `--nofile=${OPEN_FILES}`,
    '--',
    SLICER,
    '--datadir', '/tmp/data',
    '--load', '/work/preset.ini',
    '--center', `${preset.bed.center[0]},${preset.bed.center[1]}`,
    '--dont-arrange',
    '--threads', '1',
    '--loglevel', '2',
    '--binary-gcode=0',
    `--layer-height=${options.layer}`,
    `--fill-density=${options.infill}%`,
    `--support-material=${options.support ? 1 : 0}`,
    '--export-gcode',
    '--output', '/work/out/model.gcode',
    '/work/model.stl'
  ]
}

const rounded = value => {
  const result = Math.round(value * 1e6) / 1e6
  return result === 0 ? 0 : result
}

export async function sliceModel(stl, options, presetPath) {
  const settings = validateOptions(options)
  validatePresetPath(presetPath)
  const model = parseBinaryStl(stl)
  const preset = await readPreset(presetPath)
  guardModel(model, settings.layer, preset.parsed)
  const slicerSha256 = await slicerIdentity()

  const root = await mkdtemp(join(tmpdir(), 'kessho-slice-'))
  try {
    const outDir = join(root, 'out')
    await mkdir(outDir, { mode: 0o700 })
    await writeFile(join(root, 'model.stl'), stl, { mode: 0o600 })
    await writeFile(join(root, 'preset.ini'), preset.bytes, { mode: 0o600 })
    try {
      await run(BWRAP, sandboxArguments(root, settings, preset.parsed), {
        cwd: root, env: {}, timeout: TIMEOUT_MS, killSignal: 'SIGKILL',
        maxBuffer: 256 * 1024, encoding: 'utf8'
      })
    } catch {
      throw new Error('Local slicer failed or exceeded its limits.')
    }
    const outPath = join(outDir, 'model.gcode')
    let info
    try { info = await lstat(outPath) }
    catch { throw new Error('Local slicer produced no export.') }
    if (!info.isFile() || info.size === 0 || info.size > FILE_LIMIT)
      throw new Error('Local slicer export is missing or over its limit.')
    const gcode = await readFile(outPath)
    if (gcode.length !== info.size) throw new Error('Local slicer export changed while reading.')

    const resolved = parseResolved(gcode)
    const identity = resolvedIdentity(resolved, settings, preset.parsed)
    const inputSha256 = sha256(stl)
    const presetSha256 = sha256(preset.bytes)
    const outputSha256 = sha256(gcode)
    return {
      gcode,
      manifest: {
        format: 'kessho-slice/1',
        input: {
          sha256: inputSha256,
          bytes: stl.length,
          triangles: model.triangles,
          bounds: {
            min: { x: rounded(model.bounds.min.x), y: rounded(model.bounds.min.y), z: rounded(model.bounds.min.z) },
            max: { x: rounded(model.bounds.max.x), y: rounded(model.bounds.max.y), z: rounded(model.bounds.max.z) }
          },
          dimensions: {
            x: rounded(model.dimensions.x), y: rounded(model.dimensions.y), z: rounded(model.dimensions.z)
          }
        },
        preset: {
          sha256: presetSha256,
          bytes: preset.bytes.length,
          ...identity.preset
        },
        slicer: { name: SLICER_NAME, version: resolved.version, sha256: slicerSha256 },
        settings: identity.settings,
        output: { sha256: outputSha256, bytes: gcode.length }
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }
}
