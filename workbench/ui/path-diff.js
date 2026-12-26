// Visual index over native endpoints. No source parsing, inferred moves,
// spatial registration, differences in material use or quality scores.
import {box,button,dialog,el,glyph,iconButton,letter,mono,span,text} from './dom.js'

function uniqueLayers(doc) {
  const result=new Map()
  doc.job.layers.forEach((layer,index)=>{
    const z=layer.z_nm
    if (z==null) return
    if (result.has(z)) {result.set(z,null);return}
    const paths=(doc.byLayer.get(index)??[]).filter(p=>!p.piece && p.trace && ['part','support'].includes(p.group) &&
      p.m.from_nm.z===z && p.m.to_nm.z===z)
    result.set(z,{layer,index,paths})
  })
  return result
}

function edge({m:{from_nm:a,to_nm:b,arc}}) {
  const reverse=a.x>b.x || (a.x===b.x && a.y>b.y)
  const curve=arc ? [a.x+arc.i_nm,a.y+arc.j_nm,Math.sign(arc.sweep_rad)*(reverse?-1:1)] : []
  if (reverse) [a,b]=[b,a]
  return [a.x,a.y,b.x,b.y,...curve].join(',')
}
const vertices=p=>p.points??[p.a,p.b]

export function matchPaths(a,b) {
  // Preserve multiplicity. Match reversed endpoints as the same line and
  // keep both source records even if the speed or role differs.
  const lookup=new Map(), used=new Set(), both=[], left=[]
  for (const p of b) {
    const key=edge(p)
    if (!lookup.has(key)) lookup.set(key,[])
    lookup.get(key).push(p)
  }
  for (const p of a) {
    const peer=lookup.get(edge(p))?.pop()
    if (peer) {both.push([p,peer]);used.add(peer)}
    else left.push([p,null])
  }
  return [left,b.map(p=>used.has(p)?null:[null,p]).filter(Boolean),both]
}

export function commonHeights(docs) {
  const [a,b]=docs.map(uniqueLayers)
  const levels=[]
  for (const [z,first] of a) {
    const second=b.get(z)
    if (!first?.paths.length || !second?.paths.length) continue
    levels.push({z,sides:[first,second],groups:matchPaths(first.paths,second.paths)})
  }
  return levels.sort((a,b)=>a.z-b.z)
}

const colors=['#63d8ec','#ff8b4c','#8e9bb0']
const labels=['A only','B only','Shared']
const height=z=>(z/1e6).toFixed(6).replace(/(\.\d\d\d*?)0+$/,'$1')+' mm'
const remembered=new WeakMap()

export function pathDiff(s,pair) {
  const levels=commonHeights(s.docs)
  if (!levels.length) return dialog('Layer overlay',
    box('hint','No unique shared Z height has resolved horizontal model or support paths on both sides. Use the independent layer controls.'))
  const unmatched=row=>row.groups[0].length+row.groups[1].length
  const peak=levels.reduce((best,v,i)=>unmatched(v)>unmatched(levels[best])?i:best,0)
  const plot=el('canvas',{width:1320,height:1120,'aria-label':'Top view of matched and unmatched XY segments'})
  const names=[pair.a,pair.b].map((p,i)=>letter(i)+' · '+p.target.slicerName)
  const heading=box('between'),readout=box('traceRows'),source=box('traceSource')
  const ctx=plot.getContext('2d')
  if (!ctx) return dialog('Layer overlay',box('hint','This window could not open the 2D canvas. Use the independent layer controls.'))
  const range=el('input',{type:'range',min:0,max:levels.length-1,'aria-label':'Overlay height',
    oninput:()=>show(+range.value)})
  const back=iconButton('prev','Previous common height',()=>show(+range.value-1))
  const forward=iconButton('next','Next common height',()=>show(+range.value+1))
  const controls=box('traceSlider',back,range,forward)
  const guide=box('hint',s.docs[0].positive?
    'Positive E commands only. Recovery and deposition are unknown.':
    'Only segments with known positive advance are shown.')
  const caption=box('hint','Horizontal model and support paths at unique shared Z heights. Exact endpoints match in either direction. Arcs also require the same centre and bend. Each curve counts once. Splitting a line or rounding a coordinate can change a count. Gaps stay blank.')
  const list=box('traceLegend',heading,controls,
    button('Show most unmatched segments',()=>show(peak),{class:'secondary'},'Most unmatched',glyph('layers',15)),
    readout,source,guide,caption)
  const fit=button('Fit layer overlay',()=>magnify(1))
  const zoomOut=button('Zoom out of overlay',()=>magnify(zoom/2),{},'−')
  const zoomIn=button('Zoom into overlay',()=>magnify(zoom*2),{},'+')
  const tools=box('traceZoom',zoomOut,fit,zoomIn)
  plot.title='Wheel to zoom, drag to pan, select a segment for its source'
  const popup=dialog('Layer overlay',box('tracePair',...names.map((name,i)=>span('traceName'+i,name))),
    box('traceLayout',box('tracePaper',plot,tools),list))
  let level,chosen,items,project,zoom=1,dx=0,dy=0
  const visible=[true,true,true]
  function pan(x,y) {
    const limit=(v,size)=>Math.min(0,Math.max(size*(1-zoom),v))
    dx=limit(x,plot.width)
    dy=limit(y,plot.height)
    draw()
  }
  function magnify(next,x=plot.width/2,y=plot.height/2) {
    const before=zoom
    zoom=Math.min(32,Math.max(1,next))
    fit.textContent=Math.round(100*zoom)+'%'
    zoomOut.disabled=zoom===1
    zoomIn.disabled=zoom===32
    pan(x-(x-dx)*zoom/before,y-(y-dy)*zoom/before)
  }
  function offset(e) {
    const r=plot.getBoundingClientRect()
    return [(e.clientX-r.left)*plot.width/r.width,(e.clientY-r.top)*plot.height/r.height]
  }
  plot.addEventListener('wheel',e=>{
    if (e.ctrlKey || e.metaKey) return
    e.preventDefault()
    magnify(zoom*(e.deltaY<0?1.25:.8),...offset(e))
  },{passive:false})
  let drag
  plot.onpointerdown=e=>{
    if (e.button!==0 || !e.isPrimary) return
    plot.setPointerCapture(e.pointerId)
    const [x,y]=offset(e)
    drag={x,y,dx,dy,moved:false}
  }
  plot.onpointermove=e=>{
    if (!drag || !plot.hasPointerCapture(e.pointerId)) return
    const [x,y]=offset(e)
    if (!drag.moved && Math.hypot(x-drag.x,y-drag.y)<6) return
    drag.moved=true
    pan(drag.dx+x-drag.x,drag.dy+y-drag.y)
  }
  plot.onpointercancel=()=>{drag=null}
  plot.onpointerup=e=>{
    if (drag && !drag.moved && e.isPrimary) pick(e)
    drag=null
  }

  function show(i) {
    i=Math.min(levels.length-1,Math.max(0,i))
    level=levels[i]
    remembered.set(s.docs[0],i)
    range.value=i
    range.setAttribute('aria-valuetext',height(level.z))
    back.disabled=i===0
    forward.disabled=i===levels.length-1
    const [a,b]=level.sides.map(x=>x.layer)
    heading.replaceChildren(text('Z '+height(level.z)),mono('A '+a.id+' · B '+b.id))
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for (const side of level.sides) for (const p of side.paths) for (const [x,y] of vertices(p)) {
      x0=Math.min(x,x0); x1=Math.max(x,x1); y0=Math.min(y,y0); y1=Math.max(y,y1)
    }
    const scale=Math.min((plot.width-104)/(x1-x0),(plot.height-104)/(y1-y0))
    project=([x,y])=>[dx+(plot.width/2+(x-(x0+x1)/2)*scale)*zoom,
      dy+(plot.height/2-(y-(y0+y1)/2)*scale)*zoom]
    zoom=1; dx=0; dy=0
    refresh()
    magnify(1)
  }

  function refresh() {
    readout.replaceChildren(...labels.map((label,i)=>button('Toggle '+label,()=>{
      visible[i]=!visible[i]
      refresh()
    },{class:'traceRow traceName'+i,'aria-pressed':visible[i],disabled:!level.groups[i].length},
    span('',label),text(level.groups[i].length))))
    items=level.groups.flatMap((group,i)=>visible[i]?group:[])
    plot.setAttribute('aria-label',height(level.z)+' · '+level.groups.map((g,i)=>labels[i]+' '+g.length).join(', '))
    choose(0)
  }
  function line(pair) {
    const p=pair[0]??pair[1]
    const points=vertices(p)
    ctx.moveTo(...project(points[0]))
    for (let i=1;i<points.length;i++) ctx.lineTo(...project(points[i]))
  }
  function draw() {
    const pair=items[chosen]
    ctx.clearRect(0,0,plot.width,plot.height)
    ctx.lineCap='round'
    for (const i of [2,0,1]) if (visible[i]) {
      ctx.beginPath()
      for (const seg of level.groups[i]) line(seg)
      ctx.strokeStyle=colors[i]
      ctx.lineWidth=i===2?2.6:3.6
      ctx.stroke()
    }
    if (!pair) return
    ctx.beginPath()
    line(pair)
    ctx.strokeStyle='#fff'
    ctx.lineWidth=6
    ctx.stroke()
  }
  function choose(index,step=false) {
    chosen=items.length?(index+items.length)%items.length:0
    const pair=items[chosen]
    if (!pair) {
      draw()
      source.replaceChildren(span('hint','Turn on a segment group to inspect its source.'))
      return
    }
    if (step && zoom>1) {
      const points=vertices(pair[0]??pair[1]), mid=Math.floor(points.length/2)
      const [x,y]=project(points[mid-1]), [u,v]=project(points[mid])
      pan(dx+(plot.width-x-u)/2,dy+(plot.height-y-v)/2)
    } else draw()
    const controls=box('between',iconButton('prev','Previous visible segment',()=>choose(chosen-1,true)),
      mono('Segment '+(chosen+1)+' / '+items.length),iconButton('next','Next visible segment',()=>choose(chosen+1,true)))
    source.replaceChildren(controls,...pair.map((p,i)=>p?
      button('Overlay source '+letter(i),()=>s.source(i,p.m.line),{class:'traceJump'},
        mono(letter(i)+' L'+p.m.line),span('',p.m.feature),glyph('source',14)):span('hint',letter(i)+' · No exact match')))
  }
  function pick(e) {
    const scale=plot.width/plot.getBoundingClientRect().width
    const [x,y]=offset(e)
    let best=8*scale, index=-1
    items.forEach((pair,i)=>{
      const points=vertices(pair[0]??pair[1])
      for (let k=1;k<points.length;k++) {
        const [ax,ay]=project(points[k-1]),[bx,by]=project(points[k])
        const ex=bx-ax,ey=by-ay
        const f=Math.max(0,Math.min(1,((x-ax)*ex+(y-ay)*ey)/(ex*ex+ey*ey)))
        const distance=Math.hypot(ax+f*ex-x,ay+f*ey-y)
        if (distance<best) {best=distance;index=i}
      }
    })
    if (index>=0) choose(index)
  }
  list.append(button('Show both layers in 3D',()=>{
    popup.close()
    level.sides.forEach(({index},i)=>s.scrubPair(i,index))
  },{class:'secondary'},glyph('layers',16),'Show both layers in 3D'))
  show(remembered.get(s.docs[0])??peak)
}
