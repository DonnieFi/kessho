import {box,button,dialog,el,mono,span,text} from './dom.js'
import {mm3,round} from './plan.js'
import {orientations,checkNormals,reviewBed,candidate,clearance} from './orientations.js'

const area=v=>v==null?'Unknown':v.toLocaleString('en-US',{maximumFractionDigits:2})+' mm²'
const delta=(a,b,unit)=>a==null||b==null?'Unknown':(a>b?'+':'')+round(a-b)+unit

// Top view of the conservative XY *bounds*. Show every exclusion at the
// same scale. The origin is at bottom left in machine coordinates.
function draw(canvas,bed,current,proposed,check) {
  const c=canvas.getContext('2d')
  if (!c) return
  const [w,h]=bed.size,[ox,oy]=bed.origin
  const k=400/Math.max(w,h)
  c.resetTransform()
  c.clearRect(0,0,440,440)
  c.translate(20-k*ox,420+k*oy)
  c.scale(k,-k)
  c.fillStyle='#1c2531'
  c.fillRect(ox,oy,w,h)
  c.lineWidth=1/k
  c.strokeStyle='#333f4d'
  for (let x=ox;x<=ox+w;x+=20) {c.beginPath();c.moveTo(x,oy);c.lineTo(x,oy+h);c.stroke()}
  for (let y=oy;y<=oy+h;y+=20) {c.beginPath();c.moveTo(ox,y);c.lineTo(ox+w,y);c.stroke()}
  c.strokeStyle='#8794a6'
  c.strokeRect(ox,oy,w,h)
  c.fillStyle='#f26957'
  for (const [x,y,u,v] of bed.exclusions??[]) c.fillRect(x,y,u-x,v-y)
  c.setLineDash([5/k,4/k])
  c.strokeStyle='#e3ebfb'
  c.lineWidth=2/k
  c.strokeRect(ox+(w-current[0])/2,oy+(h-current[1])/2,current[0],current[1])
  c.setLineDash([])
  const [a,b]=check.centre
  const rect=[a-proposed[0]/2,b-proposed[1]/2,proposed[0],proposed[1]]
  c.fillStyle=check.inside&&!check.zone?'#45d9b74d':'#f8bc684d'
  c.strokeStyle=check.inside&&!check.zone?'#66e2c7':'#ffbf73'
  c.lineWidth=3/k
  c.fillRect(...rect)
  c.strokeRect(...rect)
}

export async function studyPose({mesh,plan,target,apply,current}) {
  const bed=reviewBed(target)
  const table=box('poseRows',box('poseHead',...'Pose,Height,Contact,Downward'.split(',').map(v=>span('',v))))
  const caption=box('poseCaption')
  const footprint=el('canvas',{width:440,height:440,role:'img','aria-label':'Bed and model bounds from above'})
  const context=box('poseContext')
  const info=box('poseResult',el('p',{},'Checking the mesh…'))
  const reset=button('Centre on bed',()=>{x.value=y.value='0';show()},{class:'secondary'},'Centre')
  const axis=key=>el('input',{type:'number','aria-label':key+' offset in mm',min:-256,max:256,
    step:'any',value:'0',oninput:show})
  const x=axis('X'),y=axis('Y')
  const detail=el('details',{},el('summary',{},'What the areas mean'),
    el('p',{},'Contact sums faces on Z = 0. Downward sums XY projections of elevated faces pointing within 45° of straight down. Overlapping projections count separately. Neither value predicts support volume, adhesion or strength. Check the sliced first layer and overhangs.'),
    el('p',{},'The bed sketch checks a rectangle around the whole model. Brims, supports, moving parts and your machine modifications can require extra clearance.'))
  let selected=0
  const rows=[],buttons=[]
  const action=button('Use orientation',()=>{
    if (action.disabled||!current()) return
    popup.close()
    apply(rows[selected].plan)
  },{class:'primary',disabled:true})
  const hint=span('muted','Only the centred placement can be applied.')
  const screen=box('poseStudy',
    box('poseBlurb',text(target?.printerName??'Ender-3 reference'),
      span('muted',(target?.nozzleMm??.4).toFixed(2)+' mm nozzle · '+plan.layer+' mm layers · '+
        plan.infill+'% infill · supports '+(plan.support?'on':'off')+' · '+round(plan.scale*100)+'% scale')),
    box('poseBody',box('poseChoice',table,info,context,detail),
      box('poseDiagram',footprint,caption,box('poseOffsets',
        el('label',{},'X mm',x),el('label',{},'Y mm',y),reset))),
    box('poseNote',hint),box('between',button('Cancel orientation',()=>popup.close(),{class:'secondary'},'Cancel'),action))
  const popup=dialog('Compare orientations',screen)
  function alive(){return popup.open&&screen.isConnected&&current()}
  function show() {
    if (!rows.length||!alive()) return
    const row=rows[selected],before=rows[0]
    const offset=[x.valueAsNumber,y.valueAsNumber]
    const valid=offset.every(v=>Number.isFinite(v)&&Math.abs(v)<=256)
    const centred=valid&&offset.every(v=>v===0)
    const check=clearance(row.size,bed,valid?offset:[0,0])
    draw(footprint,bed,before.size,row.size,check)
    caption.replaceChildren(text(valid?check.status:'Enter valid offsets'),
      mono('Centre '+check.centre.map(round).join(', ')+' mm'),
      span('muted','Dashed current · solid proposed'+(bed.exclusions?.length?' · red excluded':'')))
    for (const [i,b] of buttons.entries()) b.setAttribute('aria-pressed',String(i===selected))
    info.replaceChildren(text(mm3(row.size)),mono('X / Y / Z · '+row.plan.rotation.join('° / ')+'°'),
      span('muted','Change from current'),
      text('Height '+delta(row.size[2],before.size[2],' mm')+' · Contact '+delta(row.contact,before.contact,' mm²')+
        ' · Downward '+delta(row.downward,before.downward,' mm²')))
    const reason=!valid?'Enter offsets from −256 to 256 mm.':!centred?
      'Offset preview only. Centre the part to match the slicer placement.':row.issue||
      (!row.contact?'No measurable flat contact. Review the bed face before applying.':
        'Save a branch in Projects to keep this pose. Orbit changes the view only.')
    hint.textContent=reason
    action.disabled=!selected||!centred||!!row.issue
  }
  // Yield between large meshes. Do not retain seven copies of the vertices.
  const yieldFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  await yieldFrame()
  if (!alive()) return
  const uncertain=checkNormals(mesh)
  context.replaceChildren(...[uncertain,'Geometry only. Support need, adhesion and strength are unknown.']
    .filter(Boolean).map(v=>span('muted',v)))
  for (const option of orientations(plan)) {
    if (!alive()) return
    let choice
    try {choice=candidate(mesh,option,target,uncertain)}
    catch {table.append(span('caution',option.label+' · invalid transform'));continue}
    const index=rows.length
    const control=button('Preview '+choice.label,()=>{selected=index;show()},{class:'poseOption'},
      text(choice.label),mono(round(choice.size[2])+' mm'),mono(area(choice.contact)),mono(area(choice.downward)))
    if (choice.issue) control.append(span('caution',choice.issue))
    rows.push(choice)
    buttons.push(control)
    table.append(control)
    if (index===0) show()
    else control.setAttribute('aria-pressed','false')
    if (mesh.length>180000) await yieldFrame()
  }
}
