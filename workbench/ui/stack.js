import * as T from './three.module.js'

// A stationary layer preview can retain finished strands, including depth.
// Only a forward, contiguous prefix may be reused. A camera, size or filter
// change needs a new view. The full mesh remains available for picking.
export function layerStack(renderer, scene, camera, floor, paths) {
  const copy = new T.ShaderMaterial({
    uniforms: { colorTex:{value:null}, depthTex:{value:null} },
    vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'varying vec2 v; uniform sampler2D colorTex,depthTex; void main(){gl_FragColor=texture2D(colorTex,v); gl_FragDepth=texture2D(depthTex,v).r;}',
    depthTest:true, depthWrite:true, depthFunc:T.AlwaysDepth
  })
  let cache, view, start, end, live
  function clear() {
    cache?.dispose()
    live?.dispose()
    cache = live = view = undefined
    copy.uniforms.colorTex.value = copy.uniforms.depthTex.value = null
  }
  function draw(key, first, limit, makeLayer, sectionStart) {
    const { width, height } = renderer.domElement
    const all = paths.geometry, count = all.instanceCount
    const original = floor.material
    if (!cache || cache.width !== width || cache.height !== height) {
      clear()
      cache = new T.WebGLRenderTarget(width, height, {
        // Match coverage at thin strand edges, with a bounded multisample surface.
        samples: width*height <= 1100000 ? Math.min(4, renderer.capabilities.maxSamples) : 0,
        depthTexture:new T.DepthTexture(width, height), minFilter:T.NearestFilter, magFilter:T.NearestFilter
      })
      copy.uniforms.colorTex.value = cache.texture
      copy.uniforms.depthTex.value = cache.depthTexture
    }
    try {
      if (key !== view || start !== first || end !== limit) {
        // This frame's previous layer is now grey, including its last fraction.
        // Repaint it once into the retained depth buffer; never cache a tip.
        const append = view === key && end === first
        if (append) {
          paths.geometry = live
          live.instanceCount = end - start
          floor.visible = renderer.autoClear = false
        } else if (!sectionStart) all.instanceCount = first
        // A cut has a static far side above the marker. Keep it in the
        // backdrop without baking in the active layer or its selection.
        if (sectionStart) paths.material.uniforms.backdrop.value = sectionStart
        renderer.setRenderTarget(cache)
        renderer.render(scene, camera)
        if (sectionStart) paths.material.uniforms.backdrop.value = 0
        renderer.setRenderTarget(null)
        floor.visible = renderer.autoClear = true
        live?.dispose()
        live = makeLayer()
        view = key
        start = first
        end = limit
      }
      floor.material = copy
      paths.geometry = live
      live.instanceCount = Math.min(count, limit) - start
      renderer.render(scene, camera)
    } finally {
      if (sectionStart) paths.material.uniforms.backdrop.value = 0
      all.instanceCount = count
      paths.geometry = all
      floor.material = original
      floor.visible = renderer.autoClear = true
      renderer.setRenderTarget(null)
    }
  }
  return { draw, clear, dispose() { clear(); copy.dispose() } }
}
