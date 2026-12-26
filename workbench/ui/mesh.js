// Bounded STL geometry for the Kessho workbench.
// Pure ESM for browser and Node: no imports, no Node-only APIs. Input bytes and
// vertex data are untrusted data. Limits are part of the contract:
//   - at most 8 MiB of STL bytes (binary or ASCII), at most MAX_TRIANGLES faces
//   - coordinates in millimetres with magnitude <= 10,000,000
//   - finite, non-collapsed triangles only (no zero-area faces)
// STL carries no units; millimetres are the workbench convention, not a claim
// about the source file.

const MAX_BYTES = 8 * 1024 * 1024
const MAX_TRIANGLES = Math.floor((MAX_BYTES - 84) / 50)
const MAX_COORD = 1e7
const BED_EPSILON_MIN = 1e-5
const BED_EPSILON_RELATIVE = 1e-6
const DEGENERATE_SINE_SQUARED = 1e-18
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
const UTF8 = new TextDecoder('utf-8', { fatal: true })
const HEADER = 'Kessho binary STL | units: mm | generated locally | no metadata'

const isWhitespace = code => code === 32 || (code >= 9 && code <= 13)

// A triangle is collapsed when it has no area or is a relative sliver whose
// sine of the included angle is below 1e-9. Coordinates are bounded, so the
// squares stay finite in double precision.
function collapsed(ax, ay, az, bx, by, bz, cx, cy, cz) {
  const ux = bx - ax, uy = by - ay, uz = bz - az
  const vx = cx - ax, vy = cy - ay, vz = cz - az
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  const n2 = nx * nx + ny * ny + nz * nz
  const u2 = ux * ux + uy * uy + uz * uz
  const v2 = vx * vx + vy * vy + vz * vz
  return !(n2 > 0) || n2 <= DEGENERATE_SINE_SQUARED * u2 * v2
}

function validateMesh(vertices, label) {
  if (!(vertices instanceof Float32Array)) {
    throw new TypeError(label + ': expected a Float32Array of xyz triangle corners')
  }
  const length = vertices.length
  if (length === 0) throw new Error(label + ': mesh contains no triangles')
  if (length % 9 !== 0) {
    throw new Error(label + ': ' + length + ' values is not a multiple of 9 (three corners per triangle)')
  }
  const triangles = length / 9
  if (triangles > MAX_TRIANGLES) {
    throw new RangeError(label + ': ' + triangles + ' triangles exceeds the ' +
      MAX_TRIANGLES + '-triangle (8 MiB binary STL) limit')
  }
  for (let i = 0; i < length; i++) {
    const value = vertices[i]
    if (!Number.isFinite(value)) {
      throw new Error(label + ': non-finite coordinate at value ' + i)
    }
    if (Math.abs(value) > MAX_COORD) {
      throw new RangeError(label + ': coordinate magnitude exceeds ' + MAX_COORD + ' mm at value ' + i)
    }
  }
  for (let t = 0; t < triangles; t++) {
    const o = t * 9
    if (collapsed(vertices[o], vertices[o + 1], vertices[o + 2],
      vertices[o + 3], vertices[o + 4], vertices[o + 5],
      vertices[o + 6], vertices[o + 7], vertices[o + 8])) {
      throw new Error(label + ': collapsed triangle at index ' + t)
    }
  }
  return triangles
}

function binaryTriangleCount(bytes) {
  if (bytes.length < 84) return -1
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = view.getUint32(80, true)
  // Exact length match is what lets a binary file whose 80-byte header starts
  // with "solid" still be recognized as binary.
  return count >= 1 && 84 + count * 50 === bytes.length ? count : -1
}

function startsWithSolid(bytes) {
  let i = 0
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3
  while (i < bytes.length && isWhitespace(bytes[i])) i++
  if (bytes.length - i < 5) return false
  const keyword = 'solid'
  for (let k = 0; k < 5; k++) {
    let code = bytes[i + k]
    if (code >= 65 && code <= 90) code += 32
    if (code !== keyword.charCodeAt(k)) return false
  }
  return i + 5 === bytes.length || isWhitespace(bytes[i + 5])
}

function parseBinary(bytes, count) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const vertices = new Float32Array(count * 9)
  for (let t = 0; t < count; t++) {
    const record = 84 + t * 50
    for (let k = 0; k < 12; k++) {
      const value = view.getFloat32(record + k * 4, true)
      if (!Number.isFinite(value)) {
        throw new Error('Invalid STL: non-finite ' + (k < 3 ? 'normal' : 'vertex') +
          ' value in binary triangle ' + t)
      }
      if (k >= 3) {
        if (Math.abs(value) > MAX_COORD) {
          throw new RangeError('Invalid STL: coordinate magnitude exceeds ' + MAX_COORD +
            ' mm in binary triangle ' + t)
        }
        vertices[t * 9 + k - 3] = value
      }
    }
    const o = t * 9
    if (collapsed(vertices[o], vertices[o + 1], vertices[o + 2],
      vertices[o + 3], vertices[o + 4], vertices[o + 5],
      vertices[o + 6], vertices[o + 7], vertices[o + 8])) {
      throw new Error('Invalid STL: collapsed triangle at index ' + t)
    }
  }
  return vertices
}

function parseAscii(bytes) {
  let text
  try {
    text = UTF8.decode(bytes)
  } catch {
    throw new Error('Invalid STL: ASCII text is not valid UTF-8')
  }
  const length = text.length
  const output = []
  let pos = 0
  let line = 1
  let triangles = 0
  let solids = 0

  function fail(message) {
    throw new Error('Invalid ASCII STL at line ' + line + ': ' + message)
  }

  function skipWhitespace() {
    while (pos < length) {
      const code = text.charCodeAt(pos)
      if (code === 10) {
        line++
        pos++
      } else if (code === 13) {
        pos++
        if (pos < length && text.charCodeAt(pos) === 10) pos++
        line++
      } else if (isWhitespace(code)) {
        pos++
      } else {
        break
      }
    }
  }

  // Skip the remainder of the current line (solid/endsolid names), counting
  // the line terminator if one exists.
  function skipLine() {
    while (pos < length) {
      const code = text.charCodeAt(pos)
      if (code === 10 || code === 13) break
      pos++
    }
    if (pos < length) {
      const code = text.charCodeAt(pos)
      pos++
      if (code === 13 && pos < length && text.charCodeAt(pos) === 10) pos++
      line++
    }
  }

  const clean = token => token.replace(/[^\x21-\x7e]+/g, '?').slice(0, 24)

  // Keywords never exceed 8 characters, so only a bounded prefix is returned.
  function word() {
    skipWhitespace()
    if (pos >= length) fail('unexpected end of file (truncated STL)')
    const from = pos
    while (pos < length && !isWhitespace(text.charCodeAt(pos))) pos++
    return text.slice(from, Math.min(pos, from + 32)).toLowerCase()
  }

  function expectWord(expected) {
    const actual = word()
    if (actual !== expected) fail('expected "' + expected + '", found "' + clean(actual) + '"')
  }

  function peekToken() {
    let end = pos
    while (end < length && !isWhitespace(text.charCodeAt(end))) end++
    return text.slice(pos, Math.min(end, pos + 24))
  }

  function number() {
    skipWhitespace()
    if (pos >= length) fail('expected a number, reached end of file (truncated STL)')
    NUMBER.lastIndex = pos
    const match = NUMBER.exec(text)
    const end = match ? pos + match[0].length : pos
    if (!match || (end < length && !isWhitespace(text.charCodeAt(end)))) {
      fail('malformed number near "' + clean(peekToken()) + '"')
    }
    pos = end
    const value = Number(match[0])
    if (!Number.isFinite(value)) fail('non-finite number "' + clean(match[0]) + '"')
    return value
  }

  // Coordinates are rounded to float32 before validation so the accepted
  // triangle and the returned soup describe the same geometry.
  function coordinate() {
    const value = number()
    if (Math.abs(value) > MAX_COORD) fail('coordinate magnitude exceeds ' + MAX_COORD + ' mm')
    const rounded = Math.fround(value)
    if (!Number.isFinite(rounded)) fail('non-finite coordinate')
    return rounded
  }

  skipWhitespace()
  while (pos < length) {
    expectWord('solid')
    solids++
    skipLine()
    for (;;) {
      const keyword = word()
      if (keyword === 'endsolid') {
        skipLine()
        break
      }
      if (keyword !== 'facet') fail('expected "facet" or "endsolid", found "' + clean(keyword) + '"')
      expectWord('normal')
      number()
      number()
      number()
      expectWord('outer')
      expectWord('loop')
      expectWord('vertex')
      const ax = coordinate(), ay = coordinate(), az = coordinate()
      expectWord('vertex')
      const bx = coordinate(), by = coordinate(), bz = coordinate()
      expectWord('vertex')
      const cx = coordinate(), cy = coordinate(), cz = coordinate()
      expectWord('endloop')
      expectWord('endfacet')
      if (collapsed(ax, ay, az, bx, by, bz, cx, cy, cz)) {
        fail('collapsed triangle at index ' + triangles)
      }
      output.push(ax, ay, az, bx, by, bz, cx, cy, cz)
      triangles++
    }
    skipWhitespace()
  }

  if (solids === 0 || triangles === 0) throw new Error('Invalid STL: contains no triangles')
  return Float32Array.from(output)
}

/**
 * Parse a binary or ASCII STL into a flat Float32Array triangle soup (xyz per
 * corner, millimetres), preserving triangle order and winding.
 *
 * Binary files are recognized by an exact 84 + 50 * triangleCount length, even
 * when the 80-byte header starts with "solid". Otherwise ASCII must start with
 * "solid" (optional BOM/whitespace, case-insensitive keywords) and contain one
 * or more closed solid blocks. Stored normals are ignored; malformed, truncated,
 * trailing, oversized, non-finite, out-of-bounds and collapsed input throws.
 *
 * @param {Uint8Array} bytes
 * @returns {Float32Array}
 */
export function parseSTL(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Invalid STL: expected a Uint8Array')
  const length = bytes.length
  if (length === 0) throw new Error('Invalid STL: input is empty')
  if (length > MAX_BYTES) {
    throw new RangeError('Invalid STL: ' + length + ' bytes exceeds the 8 MiB limit')
  }
  if (length < 15) throw new Error('Invalid STL: input is too short to be an STL file')

  const count = binaryTriangleCount(bytes)
  if (count > 0) return parseBinary(bytes, count)
  if (startsWithSolid(bytes)) return parseAscii(bytes)

  if (length >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const declared = view.getUint32(80, true)
    const expected = 84 + declared * 50
    if (declared === 0 && expected === length) {
      throw new Error('Invalid STL: contains no triangles')
    }
    if (declared > 0 && expected > length) {
      throw new Error('Invalid STL: binary STL is truncated (declares ' + declared +
        ' triangles, needs ' + expected + ' bytes, got ' + length + ')')
    }
    if (declared > 0 && expected < length) {
      throw new Error('Invalid STL: binary STL has ' + (length - expected) +
        ' unexpected trailing bytes')
    }
  }
  throw new Error('Invalid STL: unrecognized data; expected binary STL or ASCII starting with "solid"')
}

/**
 * Pose a triangle soup as an absolute orientation: active right-handed rotation
 * about X, then Y, then Z by [x, y, z] degrees in [-360, 360], followed by a
 * uniform scale factor (default 1, range 0.01..10). The result is translated so
 * its XY bounding box is centered on (0, 0) and its minimum Z is 0.
 *
 * Returns { vertices, size, metrics }:
 *   vertices  new Float32Array, same triangle order and winding
 *   size      [x, y, z] extents in mm of the posed vertices
 *   metrics   derived from the posed mesh (not printer measurements):
 *             triangles, surfaceArea (mm^2), contactArea (mm^2 of triangles
 *             whose corners all rest within epsilon of z = 0),
 *             contactTriangles, contactRatio (contactArea / surfaceArea)
 *
 * The input array is never modified.
 *
 * @param {Float32Array} vertices
 * @param {[number, number, number]} rotation
 * @param {number} [scale]
 * @returns {{vertices: Float32Array, size: number[], metrics: object}}
 */
export function poseMesh(vertices, rotation, scale = 1) {
  const triangles = validateMesh(vertices, 'Invalid mesh')
  if (!(Array.isArray(rotation) || ArrayBuffer.isView(rotation)) || rotation.length !== 3) {
    throw new TypeError('Invalid pose: rotation must be [x, y, z] degrees')
  }
  for (let k = 0; k < 3; k++) {
    const angle = rotation[k]
    if (typeof angle !== 'number' || !Number.isFinite(angle) || angle < -360 || angle > 360) {
      throw new RangeError('Invalid pose: rotation must contain three finite angles in [-360, 360] degrees')
    }
  }
  if (typeof scale !== 'number' || !Number.isFinite(scale)) {
    throw new TypeError('Invalid pose: scale must be a finite number')
  }
  if (scale < 0.01 || scale > 10) {
    throw new RangeError('Invalid pose: scale must be between 0.01 and 10')
  }

  const deg = Math.PI / 180
  const sx = Math.sin(rotation[0] * deg), cx = Math.cos(rotation[0] * deg)
  const sy = Math.sin(rotation[1] * deg), cy = Math.cos(rotation[1] * deg)
  const sz = Math.sin(rotation[2] * deg), cz = Math.cos(rotation[2] * deg)
  // R = Rz * Ry * Rx (active rotations, right-handed axes).
  const m00 = cz * cy, m01 = cz * sy * sx - sz * cx, m02 = cz * sy * cx + sz * sx
  const m10 = sz * cy, m11 = sz * sy * sx + cz * cx, m12 = sz * sy * cx - cz * sx
  const m20 = -sy, m21 = cy * sx, m22 = cy * cx

  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2]
    const tx = (m00 * x + m01 * y + m02 * z) * scale
    const ty = (m10 * x + m11 * y + m12 * z) * scale
    const tz = (m20 * x + m21 * y + m22 * z) * scale
    if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) {
      throw new RangeError('Invalid pose: transformed coordinates are not finite')
    }
    if (tx < minX) minX = tx
    if (tx > maxX) maxX = tx
    if (ty < minY) minY = ty
    if (ty > maxY) maxY = ty
    if (tz < minZ) minZ = tz
    if (tz > maxZ) maxZ = tz
  }

  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  const out = new Float32Array(vertices.length)
  let oxMin = Infinity, oyMin = Infinity, ozMin = Infinity
  let oxMax = -Infinity, oyMax = -Infinity, ozMax = -Infinity
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2]
    const tx = (m00 * x + m01 * y + m02 * z) * scale - centerX
    const ty = (m10 * x + m11 * y + m12 * z) * scale - centerY
    const tz = (m20 * x + m21 * y + m22 * z) * scale - minZ
    // Keep every accepted pose inside the coordinate bound so its output can
    // always be written and parsed again.
    if (Math.abs(tx) > MAX_COORD || Math.abs(ty) > MAX_COORD || Math.abs(tz) > MAX_COORD) {
      throw new RangeError('Invalid pose: posed coordinates exceed the ' + MAX_COORD + ' mm bound')
    }
    out[i] = tx
    out[i + 1] = ty
    out[i + 2] = tz
    const fx = out[i], fy = out[i + 1], fz = out[i + 2]
    if (fx < oxMin) oxMin = fx
    if (fx > oxMax) oxMax = fx
    if (fy < oyMin) oyMin = fy
    if (fy > oyMax) oyMax = fy
    if (fz < ozMin) ozMin = fz
    if (fz > ozMax) ozMax = fz
  }
  const size = [oxMax - oxMin, oyMax - oyMin, ozMax - ozMin]

  // Contact metrics are derived from the posed float32 geometry. A triangle is
  // in contact when all three corners lie within epsilon of the bed plane.
  const epsilon = Math.max(BED_EPSILON_MIN, size[2] * BED_EPSILON_RELATIVE)
  let surfaceArea = 0
  let contactArea = 0
  let contactTriangles = 0
  for (let t = 0; t < triangles; t++) {
    const o = t * 9
    const ax = out[o], ay = out[o + 1], az = out[o + 2]
    const bx = out[o + 3], by = out[o + 4], bz = out[o + 5]
    const cx = out[o + 6], cy = out[o + 7], cz = out[o + 8]
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const area = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz)
    surfaceArea += area
    if (Math.abs(az) <= epsilon && Math.abs(bz) <= epsilon && Math.abs(cz) <= epsilon) {
      contactArea += area
      contactTriangles++
    }
  }

  return {
    vertices: out,
    size,
    metrics: {
      triangles,
      surfaceArea,
      contactArea,
      contactTriangles,
      contactRatio: surfaceArea > 0 ? contactArea / surfaceArea : 0
    }
  }
}

/**
 * Serialize a triangle soup as a binary STL. Each face normal is recomputed
 * from the corner winding with the right-hand rule. The 80-byte header is a
 * fixed neutral ASCII label (never starts with "solid", never includes paths,
 * timestamps or caller data), the triangle count is little-endian uint32 and
 * every attribute byte count is 0.
 *
 * @param {Float32Array} vertices
 * @returns {Uint8Array}
 */
export function writeSTL(vertices) {
  const triangles = validateMesh(vertices, 'Invalid mesh')
  const byteLength = 84 + triangles * 50
  if (byteLength > MAX_BYTES) {
    throw new RangeError('Invalid mesh: binary STL would exceed the 8 MiB limit')
  }
  const bytes = new Uint8Array(byteLength)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < HEADER.length; i++) bytes[i] = HEADER.charCodeAt(i)
  view.setUint32(80, triangles, true)

  for (let t = 0; t < triangles; t++) {
    const o = t * 9
    const ax = vertices[o], ay = vertices[o + 1], az = vertices[o + 2]
    const bx = vertices[o + 3], by = vertices[o + 4], bz = vertices[o + 5]
    const cx = vertices[o + 6], cy = vertices[o + 7], cz = vertices[o + 8]
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const norm = Math.sqrt(nx * nx + ny * ny + nz * nz)
    const record = 84 + t * 50
    view.setFloat32(record, nx / norm, true)
    view.setFloat32(record + 4, ny / norm, true)
    view.setFloat32(record + 8, nz / norm, true)
    for (let k = 0; k < 9; k++) {
      view.setFloat32(record + 12 + k * 4, vertices[o + k], true)
    }
    view.setUint16(record + 48, 0, true)
  }
  return bytes
}
