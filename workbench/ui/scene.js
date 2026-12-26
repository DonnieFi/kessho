import * as T from './three.module.js'
import { box, el, span, text, mono, tool, button, iconButton } from './dom.js'
import { home, inScope, matches } from './projection.js'
import { throughLine } from './motion.js'
import { layerStack } from './stack.js'

// A move with no layer attribution can occur anywhere in the file.
// Use the source cursor for clipping and the marker index for highlighting.
function lastVisibleLine(d) {
  if (d.run?.tip) return d.run.tip.line
  if (d.until != null) return d.until
  if (d.mode === 'solid' || !d.job.layers.length) return d.job.lines
  if (d.index < 0 && d.focus?.m.line > d.job.layers[0].line) return d.focus.m.line
  const next = d.job.layers[d.index + 1]
  return next ? next.line - 1 : d.job.lines
}

// Flattened capsules are a display convention, never a bead width estimate.
// IDs are one-based source lines (at most 500000), exactly representable in
// float32. The picking pass repeats the same clipping, filtering and depth test.
const strandVertex = `
attribute vec3 startPoint, endPoint;
attribute vec4 info;
uniform float unpose, cut, marker, mode, lastLine, tip, tipPiece;
#ifdef MOVING
uniform float selected;
uniform vec3 eye;
varying vec3 shade;
#endif
varying vec3 N, P;
varying vec4 hit;
void main(){
  // Reject whole segments beyond a time/height plane before rasterizing.
  // Retain straddling strands for exact per-fragment sectioning.
  float piece = info.w > 0. ? info.w - 1. : -info.w;
  if (info.y == lastLine && piece > tipPiece) {
    gl_Position = vec4(2.,2.,2.,1.);
    return;
  }
  bool ahead = info.y > lastLine;
  if (ahead && (mode < 1.5 || max(startPoint.x,endPoint.x)+.25 < cut)) {
    gl_Position = vec4(2.,2.,2.,1.);
    return;
  }
  vec3 t = normalize(endPoint - startPoint);
  vec3 side = abs(t.z) > .9999 ? vec3(1,0,0) : normalize(vec3(t.y,-t.x,0));
  vec3 up = normalize(cross(side,t));
  float r = info.w > 0. ? .216 : .04;
  float h = info.w > 0. ? .106 : .04;
  vec3 end = info.y == lastLine && piece == tipPiece ? mix(startPoint, endPoint, tip) : endPoint;
  vec3 anchor = position.y < 0. ? startPoint : end;
  P = anchor + (side * position.x + t * (position.y - sign(position.y)*.5))*r
           + up * position.z*h - vec3(0,0,h);
  N = normalize(side * normal.x + t * normal.y + up * normal.z*(r/h));
  if (unpose > .5) {
    P = vec3(P.x, P.z, -P.y);
    N = vec3(N.x, N.z, -N.y);
  }
  hit = info;
#ifdef MOVING
  // In layer/solid mode all clipping is per instance. Shade vertices rather
  // than every overlapping fragment, and allow early depth rejection.
  vec3 base = vec3(.39,.42,.48);
  if (mode < .5) {
    base = info.z < -.5 ? vec3(.45,.46,.50) : info.z < .5 ? vec3(.215,.25,.30) :
      info.z < 1.5 ? vec3(.88,.155,.062) : vec3(.33,.63,.77);
  }
#ifdef PREPARED
  // Ember is the Studio display material, not a filament observation.
  base = mode < .5 ? vec3(.83,.16,.085) : vec3(.64,.125,.08);
#endif
  bool amber = mode > .5 && abs(info.x-marker) < .5;
  if (amber) base = vec3(1.,.66,.27);
  vec3 key = normalize(vec3(-.46,-.42,.79));
  vec3 rim = normalize(vec3(.36,.79,.47));
  float light = .42 + .57*max(0.,dot(N,key)) + .2*max(0.,dot(N,rim)) + .07*max(0.,dot(N,eye));
  shade = base*light + vec3(.09)*pow(max(0.,dot(N,normalize(key+eye))),9.);
  if (amber) shade += vec3(.15,.095,.035);
  if (info.w < .5) shade = vec3(.31,.74,.90);
  if (abs(info.y-selected) < .5) shade = vec3(1.,.91,.61);
#endif
  gl_Position = projectionMatrix*modelViewMatrix*vec4(P,1.);
}`

const strandFragment = `
uniform float selected, marker, cut, mode, picking, lastLine, backdrop;
uniform vec3 eye;
varying vec3 N, P;
varying vec4 hit;
void main(){
  float line = floor(hit.y+.5);
  bool sliced = mode > 1.5 && P.x < cut;
  bool layerView = (mode > .5 && mode < 1.5) || sliced;
#ifdef SECTION
  // The retained backdrop ends immediately before the live layer.
  if (sliced && line > (backdrop > .5 ? backdrop - 1. : lastLine)) discard;
#endif
  if (picking > .5) {
    gl_FragColor = vec4(mod(line,256.), mod(floor(line/256.),256.), floor(line/65536.),255.) / 255.;
    return;
  }
  vec3 n = normalize(N);
  vec3 key = normalize(vec3(-.46,-.42,.79));
  vec3 rim = normalize(vec3(.36,.79,.47));
  float front = max(0.,dot(n,key)), edge = max(0.,dot(n,rim));
  float spec = pow(max(0.,dot(n,normalize(key+eye))),22.) * .19
             + pow(max(0.,dot(n,normalize(rim+eye))),34.) * .47;
  float facing = clamp(dot(n,eye),0.,1.);
  vec3 base = vec3(.88,.155,.062);
  if (mode < .5) {
    if (hit.z < -.5) base = vec3(.45,.46,.5);
    else if (hit.z < .5) base = vec3(.215,.25,.30);
    else if (hit.z > 1.5) base = vec3(.33,.63,.77);
  } else if (mode < 1.5) base = vec3(.39,.42,.48);
#ifdef PREPARED
  if (mode < .5) base = vec3(.83,.16,.085);
  else if (mode < 1.5) base = vec3(.64,.125,.08);
#endif
  bool atLayer = layerView && abs(hit.x-marker) < .5;
  if (atLayer) base = vec3(1.,.66,.27);
  if (mode < .5 && hit.z < .5) spec *= .55;
  float light = .42 + .57*front + .2*edge + .07*facing;
  vec3 color = base * light + vec3(1.,.88,.78)*spec + .05*pow(1.-facing,3.);
  if (atLayer) color += vec3(.15,.095,.035);
  if (hit.w < .5) color = vec3(.31,.74,.9);
  if (backdrop < .5 && abs(selected-line) < .5) color = vec3(1.,.91,.61) + spec*.2;
  gl_FragColor = vec4(color,1.);
}`

// Orthographic grid follows the camera; the soft footprint is a framing aid.
const floorFragment = `
uniform vec3 rightAxis, upAxis, eye, halfBox;
uniform vec2 view, offset;
uniform float spacing;
varying vec2 screen;
float grid(vec2 p) {
  vec2 width = max(fwidth(p),vec2(.00001));
  vec2 d = abs(fract(p + .5)-.5)/width;
  return 1.-smoothstep(.04,.83,min(d.x,d.y));
}
void main(){
  vec2 s = (screen-offset)*view;
  vec3 a = rightAxis*s.x + upAxis*s.y;
  vec2 xy = a.xy - eye.xy*(a.z+halfBox.z+.3)/eye.z;
  float vignette = clamp(1.-length(screen*vec2(1.22,1.55)-vec2(.04,.29)),0.,1.);
  vec3 bg = mix(vec3(.069,.083,.101),vec3(.17,.19,.22),vignette);
  float lines = grid(xy/spacing) * .033 + grid(xy/(spacing*5.))*.021;
  vec2 d = abs(xy) - halfBox.xy*.92;
  float shadow = exp(-length(max(d,0.))/max(spacing*1.10,.001));
  gl_FragColor = vec4((bg + lines) * (1.-shadow*.73),1.);
}`

function bounds(d) {
  const b = new T.Box3()
  const point = new T.Vector3()
  for (const p of d.paths) {
    if (!inScope(d, p) || (!p.trace && !d.nonDeposit)) continue
    b.expandByPoint(point.fromArray(p.a))
    b.expandByPoint(point.fromArray(p.b))
  }
  if (b.isEmpty()) b.set(new T.Vector3(-1,-1,-1), new T.Vector3(1,1,1))
  return b.expandByScalar(0.23)
}

// The single-cap-segment capsule used for large views has only 14 unique
// positions/normals: two hexagons and two poles. No seam, UV or zero-area
// triangles needed for an untextured strand.
function compactShape() {
  const positions = [0,-1.5,0, 0,1.5,0]
  const normals = [0,-1,0, 0,1,0]
  const indices = []
  for (let i=0; i<6; i++) {
    const x = Math.sin(i*Math.PI/3), z = Math.cos(i*Math.PI/3)
    positions.push(x,-.5,z, x,.5,z)
    normals.push(x,0,z, x,0,z)
    const b = i*2+2, n = (i+1)%6*2+2
    indices.push(n,b,0, b,n,b+1, n,n+1,b+1, b+1,n+1,1)
  }
  const shape = new T.BufferGeometry()
  shape.setAttribute('position', new T.Float32BufferAttribute(positions,3))
  shape.setAttribute('normal', new T.Float32BufferAttribute(normals,3))
  shape.setIndex(indices)
  return shape
}

// Preserve the sign test for traced motion and encode display order
// within a single source line independently of the picking ID.
const strandCode = p => p.trace ? 1+(p.piece??0) : -(p.piece??0)

function instances(paths, origin, preview = false) {
  const compact = preview || paths.length > 12000
  const shape = compact ? compactShape() : new T.CapsuleGeometry(1,1,2,8)
  const g = new T.InstancedBufferGeometry()
  g.index = shape.index
  for (const key of ['position', 'normal']) g.setAttribute(key, shape.attributes[key])
  g.instanceCount = paths.length
  const starts = new Float32Array(3 * paths.length), ends = new Float32Array(starts.length)
  const ids = new Float32Array(4 * paths.length)
  const tmp = new T.Vector3()
  paths.forEach((p, i) => {
    tmp.fromArray(p.a).sub(origin).toArray(starts, 3 * i)
    tmp.fromArray(p.b).sub(origin).toArray(ends, 3 * i)
    ids[4*i] = p.index
    ids[4*i+1] = p.m.line
    ids[4*i+2] = p.m.tool ?? -1
    ids[4*i+3] = strandCode(p)
  })
  g.setAttribute('startPoint', new T.InstancedBufferAttribute(starts, 3))
  g.setAttribute('endPoint', new T.InstancedBufferAttribute(ends, 3))
  g.setAttribute('info', new T.InstancedBufferAttribute(ids, 4))
  return g
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// Keep one dynamic slot for the exact native segment between sampled strands.
// Update those ten floats only, rather than rebuilding a dense layer per frame.
function updateStrand(g, slot, path, origin) {
  const { startPoint, endPoint, info } = g.attributes
  for (const [target, v] of [[startPoint,path.a],[endPoint,path.b]])
    target.setXYZ(slot, v[0]-origin.x, v[1]-origin.y, v[2]-origin.z)
  info.setXYZW(slot, path.index, path.m.line, path.m.tool ?? -1, strandCode(path))
  for (const attr of [startPoint,endPoint,info]) {
    attr.addUpdateRange(slot*attr.itemSize, attr.itemSize)
    attr.needsUpdate = true
  }
}
function scaleStep(target) {
  const decade = 10 ** Math.floor(Math.log10(target))
  return [1, 2, 5, 10].map(n => n * decade).find(n => n >= target) ?? decade
}

export function mountScene(node, d, { onCamera, onLine, prepared = false, inMotion = () => false }, label) {
  const canvas = el('canvas', { class: 'viewport', tabIndex: 0,
    'aria-label': label + ' · drag to orbit, Shift-drag to pan, wheel to zoom. Arrows, Shift, +/−, 0.' })
  const axes = box('axes', ...['X','Y','Z'].map(v => span('axis', v)))
  const scale = box('scale')
  const flag = box('flag')
  const empty = box('no-geometry', 'No resolved paths in this view')
  const warning = box('geometry-warning'+(d.positive?' positive':''),d.positive?'Positive E · deposition unknown':
    'Incomplete geometry · supported paths only')
  const preview = box('preview-label', 'Sampled preview · settling')
  node.append(canvas, axes, scale, flag, empty, warning, preview)
  const context = canvas.getContext('webgl2',{ antialias:d.paths.length <= 50000, alpha:false })
  if (!context) throw Error('WebGL2 unavailable')
  const renderer = new T.WebGLRenderer({ canvas, context })
  const debug = context.getExtension('WEBGL_debug_renderer_info')
  const software = debug && /SwiftShader|llvmpipe|softpipe|software/i.test(context.getParameter(debug.UNMASKED_RENDERER_WEBGL))
  const paired = node.classList.contains('pair')
  const nativeRatio = Math.min(Math.max(devicePixelRatio, paired ? 1.5 : 1), 1.75)
  const target = new T.WebGLRenderTarget(3, 3)
  const camera = new T.OrthographicCamera()
  camera.up.set(0, 0, 1)
  const scene = new T.Scene()
  const uniforms = {}
  for (const name of ['mode','marker','selected','cut','picking','spacing','lastLine','unpose','tip','tipPiece','backdrop'])
    uniforms[name] = { value: 0 }
  for (const name of ['eye','rightAxis','upAxis','halfBox'])
    uniforms[name] = { value: new T.Vector3() }
  for (const name of ['view','offset']) uniforms[name] = { value: new T.Vector2() }
  const floor = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    vertexShader: 'varying vec2 screen; void main(){screen=position.xy*.5;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: floorFragment, uniforms, depthTest: false, depthWrite: false
  }))
  floor.renderOrder = -1
  const palette = prepared ? { PREPARED: 1 } : {}
  const paths = new T.Mesh(new T.InstancedBufferGeometry(), new T.ShaderMaterial({
    defines: palette, vertexShader: strandVertex, fragmentShader: strandFragment, uniforms
  }))
  const precise = paths.material
  const sliced = new T.ShaderMaterial({
    defines: { ...palette, SECTION: 1 }, uniforms, vertexShader: strandVertex, fragmentShader: strandFragment
  })
  const moving = new T.ShaderMaterial({
    defines: { ...palette, MOVING: 1 }, uniforms, vertexShader: strandVertex,
    fragmentShader: 'varying vec3 shade; void main(){gl_FragColor=vec4(shade,1.);}'
  })
  floor.frustumCulled = paths.frustumCulled = false
  scene.add(floor, paths)
  const stack = layerStack(renderer, scene, camera, floor, paths)
  const center = new T.Vector3(), half = uniforms.halfBox.value
  const eye = uniforms.eye.value, r = uniforms.rightAxis.value, u = uniforms.upAxis.value
  let key, raf, drag, settle, detailed, quick, sample, filtered, previewLayer, overview, destroyed = false
  let dynamicSlot = -1, dynamicPath
  let drawnWidth = 0, drawnHeight = 0
  let previewPending = false
  const request = (motion = false) => {
    if (destroyed) return
    if (motion === true && (software || filtered?.length > 12000)) previewPending = true
    if (!raf) raf = requestAnimationFrame(draw)
  }
  function defer() {
    clearTimeout(settle)
    settle = setTimeout(() => {
      if (drag || inMotion()) return defer()
      settle = null
      request()
    }, 220)
  }

  // Never weld decimated vertices. Each surviving instance is a complete
  // original motion, including the current selection and exact line ID.
  function geometry(fullMotion) {
    // Large jobs already use the compact mesh at rest. Reuse its buffers
    // during full-detail playback instead of uploading a second copy.
    if (settle && fullMotion && filtered.length <= 12000)
      return quick ??= instances(filtered, center, true)
    if (fullMotion) return detailed ??= instances(filtered, center)
    if (settle) {
      const active = d.run?.track.paths
      if (!sample || previewLayer !== active) {
        previewLayer = active
        sample?.dispose()
        const stride = Math.ceil(filtered.length / 1200)
        overview ??= new Set(filtered.filter((p,i) => i % stride === 0))
        // Retain real strands in the active layer during continuous playback.
        // Bound unusually dense layers separately from the background budget.
        const step = Math.max(1, Math.ceil((active?.length || 0) / 2400))
        const visible = new Set(overview)
        if (active) for (let i=0; i<active.length; i+=step) visible.add(active[i])
        const list = [...visible]
        // During a scrub only the selected strand changes. Keep its slot
        // separate from the fixed overview, just like a dense playback tip.
        dynamicSlot = !active || step > 1 ? list.length : -1
        dynamicPath = null
        if (dynamicSlot >= 0) list.push(filtered[0])
        sample = instances(list, center, true)
      }
      if (dynamicSlot >= 0) {
        const line = d.run?.tip?.line
        sample.instanceCount = dynamicSlot
        const p = active ? line && active[throughLine(active,line-1)+(d.run.tip.piece??0)] : d.focus
        if (p && (active ? p.m.line === line : !overview.has(p) && matches(d, p))) {
          if (p !== dynamicPath) updateStrand(sample, dynamicSlot, p, center)
          dynamicPath = p
          sample.instanceCount++
        }
      }
      return sample
    }
    return detailed ??= instances(filtered, center)
  }

  function draw() {
    raf = 0
    // A busy compositor can delay this frame beyond the idle interval.
    // Start settling here so every queued scrub gets its preview first.
    if (previewPending) {
      previewPending = false
      defer()
    }
    const w = canvas.clientWidth, h = canvas.clientHeight
    drawnWidth = w
    drawnHeight = h
    if (!w || !h || destroyed) return
    const next = [d.scope, d.feature, d.tool, d.nonDeposit, d.unpose].join('|')
    if (key !== next) {
      key = next
      const b = bounds(d)
      b.getCenter(center)
      b.getSize(half).multiplyScalar(.5)
      uniforms.unpose.value = d.unpose ? 1 : 0
      if (d.unpose) half.set(half.x,half.z,half.y)
      detailed?.dispose()
      quick?.dispose()
      sample?.dispose()
      sample = quick = detailed = overview = previewLayer = null
      filtered = d.paths.filter(p => matches(d,p))
      canvas.dataset.paths = filtered.length
      clearTimeout(settle)
      settle = null
      // On ordinary single-part jobs draw the real initial surface rather
      // than flashing a tiny, disconnected sample before settling.
      if (filtered.length > 100000) defer()
    }
    // Keep layer playback crisp at desktop size. Limit software work on large
    // displays and keep a lighter pass for continuous camera/section drags.
    // Retain completed layers on bounded, multi-layer jobs, even when
    // the whole model is large. Keep a separate limit for unusually dense
    // *individual* layers and for arbitrary camera movement.
    const stream = !!d.run && d.mode==='paths' && filtered.length<=100000 &&
      filtered.length<=2100*d.job.layers.length && d.run.track.paths.length<=4000
    const fullMotion = filtered.length<=12000 || stream
    const playback = d.run && fullMotion
    const motionRatio = playback ? Math.min(1, Math.sqrt(1100000 / (w*h))) : .65
    const ratio = settle ? (software ? motionRatio : .95) : nativeRatio
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
    paths.geometry = geometry(fullMotion)
    paths.material = d.mode === 'cut' ? sliced : settle ? moving : precise
    const sampled = !!settle && !fullMotion
    preview.hidden = !sampled
    canvas.dataset.detail = sampled ? 'sampled' : 'full'
    canvas.dataset.motion = !!settle
    const tip = d.run?.tip
    const last = lastVisibleLine(d)
    const section = d.mode === 'cut'
    // Preserve the full far side in section mode, including when picking.
    const available = section ? filtered.length : throughLine(filtered, last)
    if (!sampled) paths.geometry.instanceCount = available
    canvas.dataset.drawn = paths.geometry.instanceCount
    const { yaw, pitch, zoom, x } = d.camera
    const y = d.camera.y + (paired ? .088 : 0)
    const cp = Math.cos(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw)
    eye.set(sy * cp, -cy * cp, Math.sin(pitch))
    r.set(cy, sy, 0)
    u.crossVectors(eye, r)
    const radius = half.length()
    const fit = Math.max(2.38*(half.x*.95 + half.y*.32)/w,
      2.7*(half.x*.21 + half.y*.63 + half.z*.76)/h)
    const unit = fit / zoom
    const fw = w * unit, fh = h * unit
    camera.left = (-.5 - x) * fw
    camera.right = (.5 - x) * fw
    camera.top = (.5 - y) * fh
    camera.bottom = (-.5 - y) * fh
    camera.near = .01 * radius
    camera.far = 6 * radius
    camera.position.copy(eye).multiplyScalar(3 * radius)
    camera.lookAt(0,0,0)
    camera.updateProjectionMatrix()
    const step = scaleStep(46 * unit)
    uniforms.view.value.set(fw, fh)
    uniforms.offset.value.set(x, y)
    uniforms.spacing.value = step / 2
    uniforms.mode.value = { solid: 0, paths: 1, cut: 2 }[d.mode]
    uniforms.marker.value = d.index
    uniforms.selected.value = d.focus?.m.line ?? -1
    uniforms.cut.value = (d.clip * 2 - 1) * half.x
    uniforms.lastLine.value = last
    uniforms.tipPiece.value = tip ? tip.piece??0 : 40000
    uniforms.tip.value = tip?.t ?? 1
    canvas.dataset.front = tip ? tip.line + ':' + tip.t.toFixed(5) : ''
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(h * renderer.getPixelRatio())) renderer.setSize(w, h, false)
    const start = d.job.layers[d.index]?.line
    if (software && settle && !sampled && (d.mode === 'paths' || section) && start && last >= start &&
        (!d.focus || d.focus.index === d.index) && filtered.length >= 600 && canvas.width*canvas.height < 4000000) {
      const first = throughLine(filtered, start-1)
      const nextLine = d.job.layers[d.index+1]?.line
      const limit = nextLine ? throughLine(filtered, nextLine-1) : filtered.length
      const view = [key, d.mode, d.clip, w, h, yaw, pitch, zoom, x, y,ratio].join('/')
      stack.draw(view, first, limit, () => instances(filtered.slice(first,limit), center, true), section ? start : 0)
    } else {
      stack.clear()
      renderer.render(scene, camera)
    }
    scale.style.width = (step / unit) + 'px'
    scale.textContent = +step.toPrecision(3) + ' mm'
    Array.from(axes.children).forEach((axis, i) => {
      const length = i === 2 ? 59 : 43
      const a = r.getComponent(i) * length, b = -u.getComponent(i) * length
      axis.style.transform = 'translate(' + a + 'px,' + b + 'px)'
      axis.style.setProperty('--length', Math.hypot(a,b) + 'px')
      axis.style.setProperty('--angle', Math.atan2(-b,-a) + 'rad')
    })
    empty.hidden = available !== 0
    node.classList.toggle('limited', !d.job.advances_known)
    canvas.dataset.ready = 'true'
    canvas.dataset.zoom = String(zoom)
    canvas.dataset.yaw = String(yaw)
    canvas.dataset.pan = [x,y].join(',')
    canvas.dataset.marker = d.index
    canvas.dataset.focus = d.focus?.m.line ?? ''
    canvas.dataset.unpose = Boolean(d.unpose)
    const p = d.focus
    flag.hidden = true
    if (p && matches(d, p) && (!paired || d.pick?.type === 'selection')) {
      const mid = new T.Vector3(...p.a).lerp(new T.Vector3(...p.b), .5).sub(center)
      if (d.unpose) mid.set(mid.x, mid.z, -mid.y)
      const cut = mid.x < uniforms.cut.value && d.mode === 'cut'
      if ((cut || d.mode === 'paths') && p.m.line > last) return
      if (d.mode !== 'paths' && !cut && p.index < d.job.layers.length - 1) return
      const point = mid.project(camera)
      const left = (point.x + 1) * w / 2, top = (1 - point.y) * h / 2
      if (left < 18 || left > w - 18 || top < 105 || top > h - 38) return
      // Reserve space for the mode switcher, active filters and left toolbar.
      // Leave the projected target fixed; adapt only its annotation.
      const clear = !paired && (d.feature || d.tool != null || d.nonDeposit) ? 116 : 76
      const short = top < clear + 137
      const below = top < clear + 100
      const reach = short ? 46 : 70
      const gutter = !paired && Math.abs(top + (below ? 70 : -70) - h/2) < 165 ? 82 : 14
      flag.classList.toggle('short', short)
      flag.classList.toggle('below', below)
      flag.classList.toggle('flip', left < Math.min(w/2, gutter + reach + 166))
      flag.style.left = left + 'px'
      flag.style.top = top + 'px'
      if (flag.dataset.line !== String(p.m.line)) {
        flag.dataset.line = p.m.line
        flag.replaceChildren(box('callout', text(p.m.feature), mono('L' + p.m.line + ' / ' + tool(p.m.tool))))
      }
      flag.hidden = false
    }
  }

  function pick(x, y) {
    const rect = canvas.getBoundingClientRect()
    camera.setViewOffset(rect.width, rect.height, x - rect.left - 1.5, y - rect.top - 1.5, 3, 3)
    const displayed = paths.material
    paths.material = d.mode === 'cut' ? sliced : precise
    uniforms.picking.value = 1
    floor.visible = false
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    const data = new Uint8Array(36)
    renderer.readRenderTargetPixels(target, 0, 0, 3, 3, data)
    renderer.setRenderTarget(null)
    camera.clearViewOffset()
    floor.visible = true
    uniforms.picking.value = 0
    paths.material = displayed
    for (const i of [16, 12, 20, 4, 28, 0, 8, 24, 32]) {
      const id = data[i] + 256*data[i+1] + 65536*data[i+2]
      if (id) { canvas.dataset.picked = id; return onLine(id) }
    }
  }

  function change(cx, cy, pan) {
    const c = d.camera
    if (pan) {
      c.x = clamp(c.x + cx / canvas.clientWidth, -30, 30)
      c.y = clamp(c.y - cy / canvas.clientHeight, -30, 30)
    } else {
      c.yaw -= cx / 160
      c.pitch = clamp(c.pitch + cy / 170, .04, Math.PI/2 - .01)
    }
    onCamera()
  }

  function zoom(multiplier) {
    d.camera.zoom = clamp(d.camera.zoom * multiplier, .1, 32)
    onCamera()
  }

  canvas.oncontextmenu = e => e.preventDefault()
  canvas.onpointerdown = e => {
    if (drag) return
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false,
      pan: e.shiftKey || e.button !== 0 || d.pan }
    // The idle timer may already have queued a full redraw. Keep the
    // pressed geometry visible until the matching pointer releases it.
    if (paths.geometry === sample) defer()
  }
  canvas.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId || !canvas.hasPointerCapture(e.pointerId)) return
    const x = e.clientX - drag.x, y = e.clientY - drag.y
    if (!drag.moved && Math.hypot(x,y) < 3) return
    change(x, y, drag.pan)
    Object.assign(drag, { x: e.clientX, y: e.clientY, moved: true })
  }
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (!drag || drag.id !== e.pointerId) return
    const click = e.type === 'pointerup' && !drag.moved && !e.button
    drag = null
    if (click) pick(e.clientX, e.clientY)
    if (settle && !destroyed) defer()
  }
  canvas.onwheel = e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015)) }
  canvas.onkeydown = e => {
    const direction = { ArrowLeft: [-12,0], ArrowRight: [12,0], ArrowUp: [0,12], ArrowDown: [0,-12] }[e.key]
    if (direction) change(...direction, e.shiftKey)
    else if (['+', '=', '-'].includes(e.key)) zoom(e.key === '-' ? .8 : 1.25)
    else if (e.key === '0') { d.camera = home(); onCamera() }
    else return
    e.preventDefault()
  }

  // The first resize notification follows the initial render. Don't redo the
  // entire static scene just because observation started on an existing size.
  const observer = new ResizeObserver(() => {
    if (canvas.clientWidth !== drawnWidth || canvas.clientHeight !== drawnHeight) request()
  })
  observer.observe(canvas)
  request()
  return {
    request, zoom,
    dispose() {
      destroyed = true
      observer.disconnect()
      cancelAnimationFrame(raf)
      clearTimeout(settle)
      target.dispose()
      stack.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
      moving.dispose()
      sliced.dispose()
      precise.dispose()
      detailed?.dispose()
      quick?.dispose()
      sample?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}

// Text is a first-class fallback. Do not decimate the source index, even
// when an interactive graphics preview intentionally samples the geometry.
export function mountOutline(host, d, onLine) {
  const list = box('outline')
  host.replaceChildren(list)
  let page = 0
  const n = 12
  function request() {
    const limit = lastVisibleLine(d)
    const rows = d.paths.filter(p => !p.piece && matches(d,p) && p.m.line <= limit)
    page = Math.min(page, Math.max(0, Math.ceil(rows.length / n) - 1))
    const move = step => { page += step; request() }
    const head = box('between', text('Text paths · ' + rows.length),
      box('with-icon', iconButton('prev','Previous paths', () => move(-1), { disabled: !page }),
        mono((page+1) + ' / ' + Math.max(1, Math.ceil(rows.length/n))),
        iconButton('next','Next paths', () => move(1), { disabled: (page+1)*n >= rows.length })))
    const buttons = rows.slice(page*n,page*n+n).map(({m,trace}) =>
      button('Choose path L' + m.line, () => onLine(m.line),
        { 'aria-pressed':m.line === d.focus?.m.line, 'data-line':m.line },
        mono('L'+m.line), text(tool(m.tool)), span('',m.feature),
        span('grow'), mono(trace ? (d.positive ? 'Positive E' : 'Advance') : 'Motion')))
    list.replaceChildren(head, box('hint','Resolved paths · ' + (d.mode === 'solid' ? 'all layers' : 'to selected layer') +
      '. S opens any original line.'), ...buttons)
  }
  request()
  return { request, dispose() {} }
}
