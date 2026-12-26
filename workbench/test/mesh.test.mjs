import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSTL, poseMesh, writeSTL } from '../ui/mesh.js'

const MAX_BYTES = 8 * 1024 * 1024
const MAX_TRIANGLES = 167770
const utf8 = text => new TextEncoder().encode(text)

function flat(triangles) {
  return Float32Array.from(triangles.flat(2))
}

// Axis-aligned box with outward (right-hand rule) winding on all 12 triangles.
function box(x0, y0, z0, x1, y1, z1) {
  return flat([
    // -Z
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    [[x0, y0, z0], [x1, y1, z0], [x1, y0, z0]],
    // +Z
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]],
    [[x0, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    // -Y
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]],
    [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    // +Y
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]],
    [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]],
    // -X
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x0, y1, z1], [x0, y1, z0]],
    // +X
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
    [[x1, y0, z0], [x1, y1, z1], [x1, y0, z1]]
  ])
}

// Closed tetrahedron with outward winding; volume 4 mm^3, dims 2 x 3 x 4.
function tetra() {
  return flat([
    [[0, 0, 0], [0, 3, 0], [2, 0, 0]],
    [[0, 0, 0], [2, 0, 0], [0, 0, 4]],
    [[0, 0, 0], [0, 0, 4], [0, 3, 0]],
    [[2, 0, 0], [0, 3, 0], [0, 0, 4]]
  ])
}

function bounds(vertices) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < vertices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const value = vertices[i + k]
      if (value < min[k]) min[k] = value
      if (value > max[k]) max[k] = value
    }
  }
  return { min, max, size: max.map((value, k) => value - min[k]) }
}

function signedVolume(vertices) {
  let sum = 0
  for (let i = 0; i < vertices.length; i += 9) {
    const ax = vertices[i], ay = vertices[i + 1], az = vertices[i + 2]
    const bx = vertices[i + 3], by = vertices[i + 4], bz = vertices[i + 5]
    const cx = vertices[i + 6], cy = vertices[i + 7], cz = vertices[i + 8]
    sum += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)
  }
  return sum / 6
}

function triangleNormal(vertices, offset = 0) {
  const ux = vertices[offset + 3] - vertices[offset]
  const uy = vertices[offset + 4] - vertices[offset + 1]
  const uz = vertices[offset + 5] - vertices[offset + 2]
  const vx = vertices[offset + 6] - vertices[offset]
  const vy = vertices[offset + 7] - vertices[offset + 1]
  const vz = vertices[offset + 8] - vertices[offset + 2]
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  const length = Math.hypot(nx, ny, nz)
  return [nx / length, ny / length, nz / length]
}

function assertClose(actual, expected, tolerance = 1e-4, label = 'value') {
  assert.ok(Number.isFinite(actual), `${label}: not finite (${actual})`)
  assert.ok(Math.abs(actual - expected) <= tolerance + 1e-9 * Math.abs(expected),
    `${label}: expected ${expected}, got ${actual}`)
}

function assertArrayClose(actual, expected, tolerance = 1e-3, label = 'array') {
  assert.equal(actual.length, expected.length, `${label}: length`)
  for (let i = 0; i < actual.length; i++) {
    assertClose(actual[i], expected[i], tolerance, `${label}[${i}]`)
  }
}

// Independent reference rotation: sequential right-handed vector rotations
// about X, then Y, then Z, followed by scale, XY centering and Z seating.
function rotateReference([x, y, z], [rx, ry, rz]) {
  const rad = Math.PI / 180
  const a = rx * rad, b = ry * rad, c = rz * rad
  const y1 = y * Math.cos(a) - z * Math.sin(a)
  const z1 = y * Math.sin(a) + z * Math.cos(a)
  const x2 = x * Math.cos(b) + z1 * Math.sin(b)
  const z2 = -x * Math.sin(b) + z1 * Math.cos(b)
  return [
    x2 * Math.cos(c) - y1 * Math.sin(c),
    x2 * Math.sin(c) + y1 * Math.cos(c),
    z2
  ]
}

function referencePose(vertices, rotation, scale = 1) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const points = []
  for (let i = 0; i < vertices.length; i += 3) {
    const [x, y, z] = rotateReference(
      [vertices[i], vertices[i + 1], vertices[i + 2]], rotation).map(value => value * scale)
    points.push(x, y, z)
    for (const [k, value] of [x, y, z].entries()) {
      if (value < min[k]) min[k] = value
      if (value > max[k]) max[k] = value
    }
  }
  const cx = (min[0] + max[0]) / 2
  const cy = (min[1] + max[1]) / 2
  const out = []
  for (let i = 0; i < points.length; i += 3) {
    out.push(points[i] - cx, points[i + 1] - cy, points[i + 2] - min[2])
  }
  return { vertices: out, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] }
}

// Binary STL builder for malformed-input fixtures. Each record holds the 12
// float32 values (normal xyz + three corners xyz).
function rawBinary(records, header = 'fixture') {
  const bytes = new Uint8Array(84 + records.length * 50)
  for (let i = 0; i < header.length && i < 80; i++) bytes[i] = header.charCodeAt(i)
  const view = new DataView(bytes.buffer)
  view.setUint32(80, records.length, true)
  records.forEach((values, t) => {
    const base = 84 + t * 50
    values.forEach((value, k) => view.setFloat32(base + k * 4, value, true))
    view.setUint16(base + 48, 0, true)
  })
  return bytes
}

function storedNormal(bytes, t) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const base = 84 + t * 50
  return [view.getFloat32(base, true), view.getFloat32(base + 4, true), view.getFloat32(base + 8, true)]
}

function asciiSTL(vertices, { name = 'fixture', upper = false, eol = '\n', gap = '  ', number = String } = {}) {
  const lines = [`solid ${name}`]
  for (let i = 0; i < vertices.length; i += 9) {
    lines.push(`${gap}facet normal 0 0 0`, `${gap}${gap}outer loop`)
    for (let k = 0; k < 3; k++) {
      const j = i + k * 3
      lines.push(`${gap.repeat(3)}vertex ${number(vertices[j])} ${number(vertices[j + 1])} ${number(vertices[j + 2])}`)
    }
    lines.push(`${gap}${gap}endloop`, `${gap}endfacet`)
  }
  lines.push(`endsolid ${name}`)
  const text = lines.join(eol) + eol
  return upper ? text.toUpperCase() : text
}

test('binary STL round-trip preserves the triangle soup and writes outward normals', () => {
  const v = box(-1, -2, -3, 1, 2, 3) // 2 x 4 x 6 mm, volume 48, area 88
  assertClose(signedVolume(v), 48, 1e-4, 'fixture volume')

  const bytes = writeSTL(v)
  assert.ok(bytes instanceof Uint8Array)
  assert.equal(bytes.length, 84 + 12 * 50)
  const header = Array.from(bytes.subarray(0, 80))
  assert.ok(header.every(byte => byte === 0 || (byte >= 32 && byte <= 126)), 'header is printable ASCII or NUL')
  const headerText = new TextDecoder('ascii').decode(bytes.subarray(0, 80)).replace(/\0+$/, '')
  assert.ok(headerText.length > 0)
  assert.ok(!headerText.toLowerCase().startsWith('solid'), 'header must not look like ASCII STL')
  assert.ok(!/[/\\]/.test(headerText), 'header must not contain paths')
  assert.deepEqual(writeSTL(v), bytes, 'serialization is deterministic')

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.equal(view.getUint32(80, true), 12)
  for (let t = 0; t < 12; t++) {
    const normal = storedNormal(bytes, t)
    const expected = triangleNormal(v, t * 9)
    assertArrayClose(normal, expected, 1e-6, `normal ${t}`)
    assertClose(Math.hypot(...normal), 1, 1e-6, `normal ${t} length`)
    const o = t * 9
    const centroid = [0, 1, 2].map(k => (v[o + k] + v[o + 3 + k] + v[o + 6 + k]) / 3)
    assert.ok(normal[0] * centroid[0] + normal[1] * centroid[1] + normal[2] * centroid[2] > 0,
      `triangle ${t} should face outward`)
    assert.equal(view.getUint16(84 + t * 50 + 48, true), 0, 'attribute byte count')
  }

  const parsed = parseSTL(bytes)
  assert.ok(parsed instanceof Float32Array)
  assert.deepEqual(parsed, v)
  assertClose(signedVolume(parsed), 48, 1e-4, 'parsed volume')
  const b = bounds(parsed)
  assertArrayClose(b.min, [-1, -2, -3], 1e-6)
  assertArrayClose(b.max, [1, 2, 3], 1e-6)

  // Views with a non-zero byteOffset must be read relative to the view.
  const padded = new Uint8Array(bytes.length + 9)
  padded.set(bytes, 9)
  assert.deepEqual(parseSTL(padded.subarray(9, 9 + bytes.length)), v)
})

test('binary detection wins over a solid-prefixed header; truncated and trailing data are rejected', () => {
  const v = box(0, 0, 0, 2, 3, 4)
  const bytes = writeSTL(v)
  const trapped = bytes.slice()
  const text = 'solid binary trap pretending to be ascii'
  for (let i = 0; i < text.length; i++) trapped[i] = text.charCodeAt(i)
  assert.deepEqual(parseSTL(trapped), v)

  assert.throws(() => parseSTL(bytes.subarray(0, bytes.length - 1)), /truncated/)
  const longer = new Uint8Array(bytes.length + 1)
  longer.set(bytes)
  assert.throws(() => parseSTL(longer), /trailing/)
  assert.throws(() => parseSTL(new Uint8Array(84)), /no triangles/)
  assert.throws(() => parseSTL(new Uint8Array(120)), /unrecognized/)

  // A minimal valid binary triangle with a zero stored normal is accepted.
  const single = rawBinary([[0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]])
  assert.deepEqual(parseSTL(single), Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]))
})

test('ASCII STL is accepted with case, whitespace, CRLF, exponents, BOM and multiple solids', () => {
  const v = box(-0.5, -1.25, 0.125, 1.5, 2.75, 4.5)
  const text = asciiSTL(v, {
    name: 'badge top',
    upper: true,
    eol: '\r\n',
    gap: ' \t ',
    number: value => value.toExponential()
  })
  const bytes = utf8('\uFEFF\r\n\t  ' + text + '\r\n  \r\n')
  assert.deepEqual(parseSTL(bytes), v)

  // Two solids in one file become one triangle soup in source order.
  const a = asciiSTL(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), { name: 'one' }).trimEnd()
  const b = asciiSTL(Float32Array.from([0, 0, 2, 2, 0, 2, 0, 2, 2]), { name: 'two' })
  const two = parseSTL(utf8(a + '\n \n' + b))
  assert.deepEqual(two, Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 2, 0, 2, 0, 2, 2]))

  // No solid name, no trailing newline, no name after endsolid.
  const minimal = 'solid\nfacet normal 0 0 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid'
  assert.deepEqual(parseSTL(utf8(minimal)), Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]))

  // Binary and ASCII descriptions of the same float32 corners agree.
  const binary = parseSTL(writeSTL(v))
  const ascii = parseSTL(utf8(asciiSTL(v, { number: value => value.toExponential(9) })))
  assert.deepEqual(ascii, binary)
  assert.ok(signedVolume(ascii) > 0, 'winding survives ASCII parsing')
})

test('ASCII STL rejects malformed, non-finite, truncated and collapsed input with bounded errors', () => {
  const good = 'solid x\nfacet normal 0 0 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid x\n'
  const cases = [
    [good.replace('endfacet', ''), /expected "endfacet"/],
    [good.replace('vertex 0 1 0\n', ''), /expected "vertex"/],
    [good.replace('endloop', 'vertex 0 0 1\nendloop'), /expected "endloop", found "vertex"/],
    [good.replace('facet normal', 'poligon normal'), /expected "facet" or "endsolid"/],
    [good.replace('normal', 'normalx'), /expected "normal"/],
    [good.replace('vertex 1 0 0', 'vertex 1 nan 0'), /malformed number near "nan"/],
    [good.replace('vertex 1 0 0', 'vertex 1 0 Infinity'), /malformed number near "Infinity"/],
    [good.replace('vertex 1 0 0', 'vertex 0x1 0 0'), /malformed number/],
    [good.replace('vertex 1 0 0', 'vertex 1,5 0 0'), /malformed number/],
    [good.replace('vertex 1 0 0', 'vertex 1e999 0 0'), /non-finite number/],
    [good.replace('endsolid x\n', ''), /truncated|endsolid/],
    [good + 'junk\n', /expected "solid"/],
    ['solid x\nendsolid x\n', /contains no triangles/],
    [good.replace('vertex 0 1 0', 'vertex 0 0 0'), /collapsed triangle at index 0/],
    [good.replace('vertex 1 0 0', 'vertex 1 20000000 0'), /magnitude exceeds/]
  ]
  for (const [text, pattern] of cases) {
    assert.throws(() => parseSTL(utf8(text)), pattern, text)
  }

  let lineError
  try { parseSTL(utf8(good.replace('vertex 1 0 0', 'vertex 1 nan 0'))) } catch (error) { lineError = error }
  assert.match(lineError.message, /Invalid ASCII STL at line 5/)
  assert.ok(lineError.message.length < 160)

  // A very long unexpected token must not be copied into the error.
  let hugeError
  try { parseSTL(utf8('solid x\n' + 'z'.repeat(4096) + '\n')) } catch (error) { hugeError = error }
  assert.match(hugeError.message, /Invalid ASCII STL at line 2/)
  assert.ok(hugeError.message.length < 160, `message length ${hugeError.message.length}`)

  const prefix = utf8('solid x\nfacet normal 0 0 0\n')
  const badUtf8 = new Uint8Array(prefix.length + 2)
  badUtf8.set(prefix)
  badUtf8.set([0xff, 0xfe], prefix.length)
  assert.throws(() => parseSTL(badUtf8), /UTF-8/)

  assert.throws(() => parseSTL(utf8('this is plainly not an STL file at all, just some text padding')),
    /unrecognized|Invalid STL/)
})

test('parseSTL enforces type, size and coordinate limits and accepts the maximum binary size', () => {
  for (const bad of [new ArrayBuffer(100), [], null, 'solid', undefined]) {
    assert.throws(() => parseSTL(bad), TypeError)
  }
  assert.throws(() => parseSTL(new Uint8Array(0)), /empty/)
  assert.throws(() => parseSTL(new Uint8Array(10)), /too short/)
  assert.throws(() => parseSTL(new Uint8Array(MAX_BYTES + 1)), /8 MiB limit/)

  assert.throws(() => parseSTL(rawBinary([[0, 0, 0, 0, 0, 0, 1, 0, 0, 0, NaN, 0]])), /non-finite vertex/)
  assert.throws(() => parseSTL(rawBinary([[Infinity, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]])), /non-finite normal/)
  assert.throws(() => parseSTL(rawBinary([[0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1]])), /collapsed triangle at index 0/)
  assert.throws(() => parseSTL(rawBinary([[0, 0, 0, 2e7, 0, 0, 0, 1, 0, 0, 0, 1]])), /magnitude exceeds/)

  // Largest binary STL that fits in 8 MiB: 167,770 triangles = 8,388,584 bytes.
  const bytes = new Uint8Array(84 + MAX_TRIANGLES * 50)
  const view = new DataView(bytes.buffer)
  view.setUint32(80, MAX_TRIANGLES, true)
  const record = [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]
  for (let t = 0; t < MAX_TRIANGLES; t++) {
    const base = 84 + t * 50
    for (let k = 0; k < 12; k++) view.setFloat32(base + k * 4, record[k], true)
  }
  assert.ok(bytes.length <= MAX_BYTES)
  const parsed = parseSTL(bytes)
  assert.equal(parsed.length, MAX_TRIANGLES * 9)
  assert.deepEqual(Array.from(parsed.subarray(0, 9)), [0, 0, 0, 1, 0, 0, 0, 1, 0])
  assert.deepEqual(Array.from(parsed.subarray(parsed.length - 9)), [0, 0, 0, 1, 0, 0, 0, 1, 0])

  // One triangle beyond the limit is rejected before any geometry work.
  assert.throws(() => poseMesh(new Float32Array(9 * (MAX_TRIANGLES + 1)), [0, 0, 0]), /limit/)
})

test('poseMesh seats the mesh, centers XY, preserves winding and honors scale', () => {
  const v = box(10, 20, 30, 12, 24, 36) // 2 x 4 x 6 mm, volume 48, area 88
  const snapshot = v.slice()
  const posed = poseMesh(v, [0, 0, 0])
  assert.deepEqual(v, snapshot, 'input must not be mutated')
  assert.ok(posed.vertices instanceof Float32Array)
  assert.notEqual(posed.vertices, v)

  const b = bounds(posed.vertices)
  assertArrayClose(b.min, [-1, -2, 0], 1e-5)
  assertArrayClose(b.max, [1, 2, 6], 1e-5)
  assertArrayClose(posed.size, [2, 4, 6], 1e-5)
  assert.equal(b.min[2], 0, 'minimum Z is exactly zero')
  assertClose((b.min[0] + b.max[0]) / 2, 0, 1e-5, 'X center')
  assertClose((b.min[1] + b.max[1]) / 2, 0, 1e-5, 'Y center')
  assertClose(signedVolume(posed.vertices), 48, 1e-3, 'volume preserved')

  assert.deepEqual(poseMesh(v, [0, 0, 0], 1), posed, 'scale defaults to 1')
  assert.deepEqual(poseMesh(v, [0, 0, 0]), posed, 'deterministic')
  assert.deepEqual(posed.vertices.slice(), posed.vertices, 'fresh output array')

  const doubled = poseMesh(v, [0, 0, 0], 2)
  assertArrayClose(doubled.size, [4, 8, 12], 1e-4)
  assertClose(signedVolume(doubled.vertices), 48 * 8, 1e-3, 'scaled volume')
  assertArrayClose(bounds(doubled.vertices).min, [-2, -4, 0], 1e-4)
  assertClose(doubled.metrics.surfaceArea, 88 * 4, 1e-3, 'scaled surface area')
  assertClose(doubled.metrics.contactArea, 8 * 4, 1e-3, 'scaled contact area')
  assertClose(doubled.metrics.contactRatio, 8 / 88, 1e-6, 'scale-invariant contact ratio')

  const tiny = poseMesh(v, [0, 0, 0], 0.01)
  assertArrayClose(tiny.size, [0.02, 0.04, 0.06], 1e-6)
  assertClose(signedVolume(tiny.vertices), 48e-6, 1e-8, 'tiny volume')

  const large = poseMesh(v, [0, 0, 0], 10)
  assertArrayClose(large.size, [20, 40, 60], 1e-4)
  assertClose(large.metrics.surfaceArea, 8800, 1e-2, 'large surface area')

  // 360 and -360 degrees are allowed full turns.
  const fullTurn = poseMesh(v, [360, -360, 360])
  assertArrayClose(fullTurn.size, posed.size, 1e-4)
  assertArrayClose(fullTurn.vertices, posed.vertices, 1e-4)

  // Axis-aligned quarter turns permute extents and select a new bed face.
  const rx = poseMesh(v, [90, 0, 0])
  assertArrayClose(rx.size, [2, 6, 4], 1e-4)
  assertClose(rx.metrics.contactArea, 2 * 6, 1e-3, 'X-rotated contact area')
  const ry = poseMesh(v, [0, 90, 0])
  assertArrayClose(ry.size, [6, 4, 2], 1e-4)
  assertClose(ry.metrics.contactArea, 4 * 6, 1e-3, 'Y-rotated contact area')
  const rz = poseMesh(v, [0, 0, 90])
  assertArrayClose(rz.size, [4, 2, 6], 1e-4)
  assertClose(rz.metrics.contactArea, 2 * 4, 1e-3, 'Z-rotated contact area')
})

test('poseMesh applies right-handed X then Y then Z rotations in absolute degrees', () => {
  const v = tetra()
  const snapshot = v.slice()
  const rotations = [
    [90, 0, 0], [0, 90, 0], [0, 0, 90], [-90, 0, 0],
    [180, -90, 270], [33, -47, 121], [90, 90, 0], [0, 90, 90], [30, 45, 60]
  ]
  for (const rotation of rotations) {
    const posed = poseMesh(v, rotation)
    const reference = referencePose(v, rotation)
    assertArrayClose(posed.vertices, reference.vertices, 1e-3, `rotation ${rotation}`)
    assertArrayClose(posed.size, reference.size, 1e-3, `size ${rotation}`)
    assertClose(signedVolume(posed.vertices), 4, 1e-3, `winding volume ${rotation}`)
    const b = bounds(posed.vertices)
    assert.equal(b.min[2], 0, `seated Z ${rotation}`)
    assertClose((b.min[0] + b.max[0]) / 2, 0, 1e-3, `center X ${rotation}`)
    assertClose((b.min[1] + b.max[1]) / 2, 0, 1e-3, `center Y ${rotation}`)
  }

  // Order is significant: X then Y differs from Y then X.
  const xy = poseMesh(v, [90, 90, 0])
  const yx = poseMesh(v, [0, 90, 90])
  assert.notDeepEqual(Array.from(xy.vertices), Array.from(yx.vertices))
  assertArrayClose(xy.vertices, referencePose(v, [90, 90, 0]).vertices, 1e-3, 'X then Y')
  assertArrayClose(yx.vertices, referencePose(v, [0, 90, 90]).vertices, 1e-3, 'Y then Z')

  // Right-handed sign: +90 about X lifts +Y to +Z while -90 lowers +Y to -Z.
  const up = Float32Array.from([0, 1, 0, 1, 1, 0, 0, 2, 0])
  const plus = poseMesh(up, [90, 0, 0])
  const minus = poseMesh(up, [-90, 0, 0])
  assert.ok(bounds(plus.vertices).size[2] > 0 && bounds(minus.vertices).size[2] > 0)
  const plusZ = Array.from({ length: plus.vertices.length / 3 }, (_, i) => plus.vertices[i * 3 + 2])
  const minusZ = Array.from({ length: minus.vertices.length / 3 }, (_, i) => minus.vertices[i * 3 + 2])
  assert.ok(Math.max(...plusZ) > Math.abs(Math.min(...minusZ)) - 1e-6)
  assert.notDeepEqual(plusZ, minusZ)

  // Rotation then scale, compared against the reference implementation.
  const scaled = poseMesh(v, [30, 45, 60], 1.5)
  assertArrayClose(scaled.vertices, referencePose(v, [30, 45, 60], 1.5).vertices, 1e-3, 'rotated+scaled')
  assertArrayClose(scaled.size, referencePose(v, [30, 45, 60], 1.5).size, 1e-3, 'rotated+scaled size')
  assertClose(signedVolume(scaled.vertices), 4 * 1.5 ** 3, 1e-3, 'rotated+scaled volume')
  assert.deepEqual(v, snapshot, 'input must not be mutated')
})

test('poseMesh validates rotation, scale and mesh inputs with bounded errors', () => {
  const v = box(0, 0, 0, 1, 1, 1)
  for (const rotation of [[360.001, 0, 0], [0, -360.5, 0], [0, 0, NaN], [0, 0, '90'],
    undefined, null, [0, 0], [0, 0, 0, 0], [0, 0, Infinity]]) {
    assert.throws(() => poseMesh(v, rotation), /rotation/)
  }
  // Typed rotation arrays are accepted.
  assert.deepEqual(poseMesh(v, Float64Array.from([0, 0, 0])), poseMesh(v, [0, 0, 0]))

  for (const scale of [0, 0.009, 10.01, -1, NaN, Infinity, '2', null]) {
    assert.throws(() => poseMesh(v, [0, 0, 0], scale), /scale/, String(scale))
  }
  poseMesh(v, [0, 0, 0], 0.01)
  poseMesh(v, [0, 0, 0], 10)

  assert.throws(() => poseMesh(new Float64Array(9), [0, 0, 0]), /Float32Array/)
  assert.throws(() => poseMesh([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 0]), /Float32Array/)
  assert.throws(() => poseMesh(new Float32Array(0), [0, 0, 0]), /no triangles/)
  assert.throws(() => poseMesh(new Float32Array(8), [0, 0, 0]), /multiple of 9/)
  assert.throws(() => poseMesh(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, NaN]), [0, 0, 0]), /non-finite/)
  assert.throws(() => poseMesh(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, Infinity]), [0, 0, 0]), /non-finite/)
  assert.throws(() => poseMesh(Float32Array.from([2e7, 0, 0, 0, 1, 0, 0, 0, 1]), [0, 0, 0]), /magnitude exceeds/)
  assert.throws(() => poseMesh(Float32Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2]), [0, 0, 0]), /collapsed/)

  // A pose whose seated coordinates leave the bound is refused rather than
  // producing a mesh that writeSTL/parseSTL would later reject.
  const wide = box(-9e6, 0, 0, 9e6, 1, 1)
  const kept = poseMesh(wide, [0, 0, 0], 1)
  assertClose(kept.size[0], 1.8e7, 1, 'wide size')
  assert.throws(() => poseMesh(wide, [0, 0, 0], 2), /exceed/)
})

test('poseMesh reports deterministic contact and area metrics derived from the posed mesh', () => {
  const v = box(0, 0, 0, 2, 3, 4) // 2 x 3 x 4 mm, volume 24, area 52, bottom 6
  const identity = poseMesh(v, [0, 0, 0])
  assertArrayClose(identity.size, [2, 3, 4], 1e-4)
  assert.equal(identity.metrics.triangles, 12)
  assertClose(identity.metrics.surfaceArea, 52, 1e-4, 'surface area')
  assertClose(identity.metrics.contactArea, 6, 1e-4, 'contact area')
  assert.equal(identity.metrics.contactTriangles, 2)
  assertClose(identity.metrics.contactRatio, 6 / 52, 1e-6, 'contact ratio')

  const rx = poseMesh(v, [90, 0, 0])
  assertArrayClose(rx.size, [2, 4, 3], 1e-4)
  assertClose(rx.metrics.surfaceArea, 52, 1e-4, 'rotated surface area')
  assertClose(rx.metrics.contactArea, 8, 1e-4, 'rotated contact area')
  assert.equal(rx.metrics.contactTriangles, 2)
  assertClose(rx.metrics.contactRatio, 8 / 52, 1e-6, 'rotated contact ratio')

  const rz = poseMesh(v, [0, 0, 90])
  assertArrayClose(rz.size, [3, 2, 4], 1e-4)
  assertClose(rz.metrics.contactArea, 6, 1e-4, 'Z-rotated contact area')
  assertClose(rz.metrics.contactRatio, 6 / 52, 1e-6, 'Z-rotated contact ratio')

  // A generic tilt touches on an edge/vertex only, not on a whole face.
  const tilted = poseMesh(v, [10, 20, 30])
  assert.equal(tilted.metrics.triangles, 12)
  assert.ok(tilted.metrics.contactArea >= 0 && tilted.metrics.contactArea < 1e-5)
  assert.ok(tilted.metrics.contactArea <= tilted.metrics.surfaceArea)
  assert.ok(tilted.metrics.contactRatio >= 0 && tilted.metrics.contactRatio < 1/1e5)

  for (const rotation of [[0, 0, 0], [90, 0, 0], [10, 20, 30]]) {
    const first = poseMesh(v, rotation)
    const second = poseMesh(v, rotation)
    assert.deepEqual(first.metrics, second.metrics, 'metrics are deterministic')
    for (const value of Object.values(first.metrics)) assert.ok(Number.isFinite(value))
  }

  // A zero-thickness flat sheet is valid: all of it rests on the bed plane.
  const sheet = Float32Array.from([0, 0, 0, 2, 0, 0, 0, 3, 0])
  const flatPose = poseMesh(sheet, [0, 0, 0])
  assertArrayClose(flatPose.size, [2, 3, 0], 1e-6)
  assert.equal(flatPose.size[2], 0, 'flat sheet has zero Z extent')
  assertClose(flatPose.metrics.surfaceArea, 3, 1e-6, 'sheet area')
  assertClose(flatPose.metrics.contactArea, 3, 1e-6, 'sheet contact area')
  assert.equal(flatPose.metrics.contactTriangles, 1)
  assertClose(flatPose.metrics.contactRatio, 1, 1e-6, 'sheet contact ratio')
})

test('writeSTL validates meshes and computes normals from winding, not stored data', () => {
  assert.throws(() => writeSTL([0, 0, 0, 1, 0, 0, 0, 1, 0]), /Float32Array/)
  assert.throws(() => writeSTL(new Float32Array(0)), /no triangles/)
  assert.throws(() => writeSTL(new Float32Array(8)), /multiple of 9/)
  assert.throws(() => writeSTL(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, NaN])), /non-finite/)
  assert.throws(() => writeSTL(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, Infinity])), /non-finite/)
  assert.throws(() => writeSTL(Float32Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2])), /collapsed/)
  assert.throws(() => writeSTL(Float32Array.from([2e7, 0, 0, 0, 1, 0, 0, 0, 1])), /magnitude exceeds/)
  assert.throws(() => writeSTL(new Float32Array(9 * (MAX_TRIANGLES + 1))), /limit/)

  const up = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const down = Float32Array.from([0, 0, 0, 0, 1, 0, 1, 0, 0])
  const upBytes = writeSTL(up)
  const downBytes = writeSTL(down)
  assertArrayClose(storedNormal(upBytes, 0), [0, 0, 1], 1e-6, 'counter-clockwise normal')
  assertArrayClose(storedNormal(downBytes, 0), [0, 0, -1], 1e-6, 'clockwise normal')
  assert.equal(upBytes.length, 84 + 50)
  assert.deepEqual(parseSTL(upBytes), up, 'winding order is preserved by parse')
  assert.deepEqual(parseSTL(downBytes), down, 'reversed winding is preserved by parse')

  // Normal is unit length regardless of triangle size.
  const big = Float32Array.from([0, 0, 0, 1000, 0, 0, 0, 1000, 0])
  const normal = storedNormal(writeSTL(big), 0)
  assertArrayClose(normal, [0, 0, 1], 1e-6)
  assertClose(Math.hypot(...normal), 1, 1e-6)

  // Deterministic, neutral header: printable ASCII/NUL, no "solid" prefix.
  const again = writeSTL(up)
  assert.deepEqual(again, upBytes)
  const headerBytes = Array.from(upBytes.subarray(0, 80))
  assert.ok(headerBytes.every(byte => byte === 0 || (byte >= 32 && byte <= 126)))
  const headerText = new TextDecoder('ascii').decode(upBytes.subarray(0, 80)).replace(/\0+$/, '')
  assert.ok(!headerText.toLowerCase().startsWith('solid'))
  assert.ok(headerText.length > 0 && headerText.length <= 80)
})

test('a posed mesh round-trips through binary STL with outward normals and exact vertices', () => {
  const v = box(10, 20, 30, 12, 24, 36)
  const posed = poseMesh(v, [90, 0, 0], 2) // 4 x 12 x 8 mm, volume 384
  const bytes = writeSTL(posed.vertices)
  assert.deepEqual(writeSTL(posed.vertices), bytes, 'deterministic serialization')
  const again = parseSTL(bytes)
  assert.deepEqual(again, posed.vertices, 'float32 corners round-trip exactly')
  assertClose(signedVolume(again), 48 * 8, 1e-3, 'volume after serialization')
  assertArrayClose(bounds(again).size, posed.size, 1e-4, 'size after serialization')
  assertArrayClose(posed.size, [4, 12, 8], 1e-4)

  const centerZ = posed.size[2] / 2
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let t = 0; t < 12; t++) {
    const normal = storedNormal(bytes, t)
    const o = t * 9
    const centroid = [0, 1, 2].map(k => (again[o + k] + again[o + 3 + k] + again[o + 6 + k]) / 3)
    const outward = normal[0] * centroid[0] + normal[1] * centroid[1] + normal[2] * (centroid[2] - centerZ)
    assert.ok(outward > 0, `posed triangle ${t} should face outward`)
    assert.equal(view.getUint16(84 + t * 50 + 48, true), 0)
  }
  assertClose(posed.metrics.contactArea, 4 * 12, 1e-3, 'posed contact area')
  assertClose(posed.metrics.surfaceArea, 88 * 4, 1e-3, 'posed surface area')
})
