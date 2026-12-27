import * as T from './three.module.js'
import { el, box, span } from './dom.js'

const rad = Math.PI/180
const home = () => ({ yaw:-.49, pitch:.65, zoom:1 })
const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x))
const rotation = p => new T.Quaternion().setFromEuler(
  new T.Euler(...p.rotation.map(deg=>deg*rad),'ZYX'))
const shades = ['#ff7562','#60dbb8','#78b6ff']

// Flat facets stay flat. Smooth only adjoining corners with matching positions
// and small normal differences; neither the STL nor its inspection is changed.
function drawing(vertices) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(vertices,3))
  geo.computeVertexNormals()
  const normals = geo.getAttribute('normal')
  if (vertices.length > 360000) return geo
  const bins = new Map(), src=normals.array.slice()
  for (let i=0;i<vertices.length;i+=3) {
    const hash = vertices[i]+':'+vertices[i+1]+':'+vertices[i+2]
    let bin=bins.get(hash)
    if (!bin) bins.set(hash,bin=[])
    if (bin.length<=40) bin.push(i)
  }
  const sum=new T.Vector3(), v=new T.Vector3(), u=new T.Vector3()
  for (const indices of bins.values()) {
    if (indices.length>40) continue
    for (const i of indices) {
      v.fromArray(src,i)
      sum.set(0,0,0)
      for (const j of indices) if (u.fromArray(src,j).dot(v)>.92) sum.add(u)
      sum.normalize().toArray(normals.array,i)
    }
  }
  return geo
}

function makeFloor() {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{ stepMM:{value:5}, foot:{value:new T.Vector2(24,24)}, shadow:{value:.85},
      halfBed:{value:new T.Vector2()} },
    vertexShader:'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader:[
      'varying vec2 p; uniform float stepMM,shadow; uniform vec2 foot,halfBed;',
      'float lines(vec2 uv){',
      ' vec2 d=abs(fract(uv-.5)-.5)/max(fwidth(uv),vec2(.0001));',
      ' return 1.-min(min(d.x,d.y),1.); }',
      'void main(){',
      ' float r=length(p/foot);',
      ' float shade=(1.-smoothstep(.72,1.31,r))*.55 + .3*(1.-smoothstep(0.,1.82,r));',
      ' float grid=.075*lines(p/stepMM)+.091*lines(p/(stepMM*5.));',
      ' vec2 dist=abs(p)-halfBed;',
      ' float edge=max(dist.x,dist.y);',
      ' grid+=.55*(1.-smoothstep(.16,.37,abs(edge)));',
      ' grid*=1.-smoothstep(0.,.5,edge);',
      ' float a=shade*shadow;',
      ' gl_FragColor=vec4(mix(vec3(.51,.62,.74),vec3(.008,.014,.025),a/(a+grid+.001)),clamp(grid+a,0.,.98));',
      '}'
    ].join('\n')
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(700,700),material)
  mesh.position.z=-.018
  mesh.renderOrder=2
  return mesh
}

// Keep the orientation widget vector-sharp at every display scale. Only
// the actual model surface is a canvas and owns a WebGL context.
function axisLegend(host) {
  const svg=(name,attrs)=>{
    const n=document.createElementNS('http://www.w3.org/2000/svg',name)
    for (const [key,value] of Object.entries(attrs)) n.setAttribute(key,value)
    return n
  }
  const compass=svg('svg',{class:'orientation',viewBox:'0 0 98 96','aria-hidden':'true'})
  const origin=svg('circle',{cx:49,cy:48,r:3.4,fill:'#f7f7ff'})
  const axes=[new T.Vector3(1,0,0),new T.Vector3(0,1,0),new T.Vector3(0,0,1)].map((axis,i)=>{
    const group=svg('g',{})
    const line=svg('line',{x1:49,y1:48,stroke:shades[i],'stroke-width':1.6})
    const marker=svg('g',{})
    const label=svg('text',{'text-anchor':'middle',y:4,'font-size':11,'font-weight':700,fill:'#101419'})
    label.textContent='XYZ'[i]
    marker.append(svg('circle',{r:9.5,fill:shades[i]}),label)
    group.append(line,marker)
    return {axis,point:new T.Vector3(),group,marker,line}
  })
  host.append(compass)
  return camera=>{
    for (const {axis,point,marker,line} of axes) {
      point.copy(axis).transformDirection(camera.matrixWorldInverse)
      const x=49+point.x*35,y=48-point.y*35
      line.setAttribute('x2',x);line.setAttribute('y2',y)
      marker.setAttribute('transform','translate('+x+' '+y+')')
    }
    axes.sort((a,b)=>a.point.z-b.point.z)
    if (axes.some((a,i)=>compass.children[i]!==a.group))
      compass.replaceChildren(...axes.map(a=>a.group),origin)
  }
}

export function plate(host) {
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'})
  const canvas=renderer.domElement
  canvas.className='plate-view'
  canvas.tabIndex=0
  canvas.setAttribute('aria-label','Model view. Drag or use arrow keys to orbit. Scroll to zoom. Zero resets the view.')
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.shadowMap.autoUpdate=false
  host.append(canvas)
  const stage=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,4000)
  camera.up.set(0,0,1)
  const floor=makeFloor()
  const paint=new T.MeshStandardMaterial({color:0xbc1e06,roughness:.285,metalness:.225,
    side:T.DoubleSide,shadowSide:T.DoubleSide})
  // Long reflected softboxes, like a small tabletop product shoot.
  const rects=new T.CanvasTexture(softboxes())
  rects.mapping=T.EquirectangularReflectionMapping
  rects.colorSpace=T.SRGBColorSpace
  stage.environment=rects
  stage.environmentIntensity=.78
  const object=new T.Mesh(new T.BufferGeometry(),paint)
  object.castShadow=true
  object.receiveShadow=true
  const key=new T.DirectionalLight(0xffeee2,2.7)
  key.castShadow=true
  key.shadow.mapSize.set(1024,1024)
  key.shadow.bias=-.00025
  key.shadow.radius=3
  const rim=new T.DirectionalLight(0xe7f3ff,2.65)
  rim.position.set(-1,-.42,.83)
  const soft=new T.DirectionalLight(0xffb099,.48)
  soft.position.set(-.5,.55,.05)
  stage.add(floor,object,key,key.target,rim,soft,new T.HemisphereLight(0xffeee5,0x7e4b40,.52))
  const legend=axisLegend(host)
  const label=span('', '')
  const rule=el('i')
  const scale=box('mmScale',rule,label)
  host.append(scale)
  const bounds=new T.Box3(), mid=new T.Vector3(), size=new T.Vector3()
  const id=new T.Quaternion()
  let orbit=home(), drag, raf=0, current, model, plan, width, height, running, off=false
  function draw() {
    if (!current || !width || !height || off) return
    const {yaw,pitch,zoom}=orbit
    // Track the actual in-between bounds instead of jumping the camera
    // directly to the final height at the first frame of a quarter turn.
    const extent=Math.max(size.x,size.y,size.z,.05)
    const blend=T.MathUtils.smoothstep(size.z/extent,.25,.84)
    const span=Math.max((1.26+.15*blend)*extent,extent*(1.6+.18*blend)*height/width)/zoom
    const ratio=width/height
    const focus=size.z*.49
    camera.left=-span*ratio*.5;camera.right=-camera.left
    camera.top=span*.5;camera.bottom=-camera.top
    camera.position.set(1000*Math.cos(pitch)*Math.sin(yaw),
      1000*Math.cos(pitch)*Math.cos(yaw),focus+1000*Math.sin(pitch))
    camera.lookAt(0,0,focus)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const unit=span/height*88
    const n=10**Math.floor(Math.log10(unit))
    const mm=(unit/n>=5?5:unit/n>=2?2:1)*n
    floor.material.uniforms.stepMM.value=mm
    rule.style.width=(mm*height/span)+'px'
    label.textContent=Number(mm.toPrecision(3))+' mm'
    legend(camera)
    renderer.render(stage,camera)
    canvas.dataset.ready='true'
  }
  function request() {
    if (raf || off) return
    raf=requestAnimationFrame(()=>{raf=0;draw()})
  }
  function resize() {
    const w=host.clientWidth,h=host.clientHeight
    if (!w||!h||w===width&&h===height) return
    width=w;height=h
    renderer.setSize(w,h,false)
    request()
  }
  function set(view,p,sameModel=true,envelope=[215,215,250],colours=null) {
    floor.material.uniforms.halfBed.value.set(envelope[0]/2,envelope[1]/2)
    if (view.vertices===current?.vertices) { request(); return }
    const previous=plan
    const relative=previous&&sameModel?rotation(previous).multiply(rotation(p).invert()):id
    const animated=previous&&sameModel&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&
      view.vertices.length<=450000&&relative.angleTo(id)>.001
    plan=p
    current=view
    if (!sameModel) orbit=home()
    model=view.vertices
    const old=object.geometry
    object.geometry=drawing(model)
    if (colours) object.geometry.setAttribute('color',new T.BufferAttribute(colours,3))
    if (paint.vertexColors!==!!colours) {
      paint.vertexColors=!!colours
      paint.color.set(colours?0xffffff:0xbc1e06)
      paint.needsUpdate=true
    }
    old.dispose()
    const e=Math.max(...view.size,.05)
    key.position.set(e*1.28,e*.6,e*2.18)
    key.target.position.set(0,0,view.size[2]*.4)
    const light=key.shadow.camera
    Object.assign(light,{top:e,bottom:-e,left:-e,right:e,near:.005,far:e*6})
    light.updateProjectionMatrix()
    key.shadow.normalBias=e*.0007
    cancelAnimationFrame(running)
    const start=performance.now()
    function tick(t) {
      const u=animated?clamp((t-start)/660,0,1):1
      object.quaternion.copy(relative).slerp(id,u*u*(3-2*u))
      object.position.set(0,0,0)
      if (u<1) {
        bounds.setFromObject(object,true)
        bounds.getCenter(mid)
        bounds.getSize(size)
        object.position.set(-mid.x,-mid.y,-bounds.min.z)
      } else {
        object.quaternion.identity()
        size.fromArray(view.size)
      }
      floor.material.uniforms.foot.value.set(Math.max(size.x*.52,e*.075),Math.max(size.y*.52,e*.075))
      renderer.shadowMap.needsUpdate=true
      canvas.dataset.moving=String(u<1)
      draw()
      if (u<1&&!off) running=requestAnimationFrame(tick)
    }
    tick(start)
  }
  function change(x,y,k=1) {
    orbit.yaw+=x
    orbit.pitch=clamp(orbit.pitch+y,.035,1.56)
    orbit.zoom=clamp(orbit.zoom*k,.14,8)
    request()
  }
  function reset() { orbit=home();request() }
  canvas.onpointerdown=e=>{
    if (!e.isPrimary) return
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  canvas.onpointermove=e=>{
    if (!drag||drag.id!==e.pointerId) return
    change((e.clientX-drag.x)*.009,(e.clientY-drag.y)*.008)
    drag.x=e.clientX;drag.y=e.clientY
  }
  canvas.onlostpointercapture=()=>{drag=null}
  canvas.onwheel=e=>{e.preventDefault();change(0,0,Math.exp(-e.deltaY*.0013))}
  canvas.ondblclick=reset
  canvas.onkeydown=e=>{
    const cmds={ArrowLeft:[-.14,0],ArrowRight:[.14,0],ArrowUp:[0,.12],ArrowDown:[0,-.12],'+':[0,0,1.15],'-':[0,0,1/1.15]}
    if (e.key==='0') reset()
    else if (Object.hasOwn(cmds,e.key)) {e.preventDefault();change(...cmds[e.key])}
  }
  const observer=new ResizeObserver(resize)
  observer.observe(host);resize()
  return {set,reset,
    top:()=>{orbit={yaw:Math.PI,pitch:1.56,zoom:1};request()},
    dispose:()=>{
      off=true
      observer.disconnect()
      cancelAnimationFrame(running);cancelAnimationFrame(raf)
      for (const m of [floor,object]) {m.geometry.dispose();m.material.dispose()}
      key.shadow.dispose();rects.dispose();renderer.dispose()
    }}
}

function softboxes() {
  const canvas=el('canvas',{width:512,height:256})
  const g=canvas.getContext('2d')
  g.fillStyle='#272b37';g.fillRect(0,0,512,256)
  for (const [x,y,w,h,col] of [[15,45,170,17,'#fff8f6'],[145,60,14,92,'#ffccb7'],
    [348,28,106,35,'#fff'],[370,82,10,73,'#edf4ff'],[390,86,18,71,'#ffede6'],
    [215,79,80,9,'#e7f2ff'],[50,100,13,46,'#fff7f2']]) {
    g.fillStyle=col;g.fillRect(x,y,w,h)
  }
  return canvas
}
