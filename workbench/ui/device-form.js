import {$,box,button,dialog,el,glyph,select,span} from './dom.js'
import {availability,blankDevice,capabilities,checkedDevice,connections,exclusionLimit,
  feeders,feedStates,findings,hardwareChanged,models,trayLimit} from './devices.js'

const group=(title,...children)=>el('details',{},el('summary',{},title),...children)
const label=(title,control)=>el('label',{},title,control)
const grid=(...children)=>box('deviceGrid',...children)
const text=(title,value,maxLength,placeholder='Unknown')=>el('input',{
  type:'text','aria-label':title,maxLength,placeholder,value:value??'',autocomplete:'off'})
const number=(title,value,min=.001,max=5000)=>el('input',{
  type:'number','aria-label':title,min,max,step:.001,placeholder:'Unknown',value:value??''})
const choose=(title,value,items,unknown=true)=>select(title,value??'',
  [...(unknown?[['','Unknown']]:[]),...Object.entries(items)],()=>{})
const words=node=>node.value.trim()||null
const quantity=node=>node.value===''?null:node.valueAsNumber

export function editPrinter(record,saved) {
  const previous=record?.value
  const data=previous??blankDevice()
  const name=text('Printer name',data.name,48,'e.g. Bench 01')
  name.required=true
  const model=choose('Printer model',data.model,models,false)
  const other=text('Other model name',data.otherModel,64)
  const otherField=label('Other model name',other)
  model.disabled=other.disabled=!!record
  model.onchange=()=>{otherField.hidden=model.value!=='other'}
  model.onchange()
  const firmware=text('Firmware version',data.firmware,56)
  const status=choose('Availability',data.availability,availability)
  const connection=choose('Connection state',data.connection,connections)
  const nozzle=number('Nozzle diameter (mm)',data.nozzleMm,.05,5)
  const material=text('Nozzle material',data.nozzleMaterial,48)
  const hardware=text('Hardware modifications',data.modifications,240)
  const calibration=text('Calibration reference',data.calibration,96)
  const hardwareNote=span('caution','Setup changed. Save this update before recording a new calibration.')
  const checks=Object.fromEntries(Object.entries(capabilities).map(([key,title])=>
    [key,choose(title,data.capabilities[key],findings)]))
  const firmwareNote=span('hint')
  const changes=span('caution')
  function refresh() {
    const changed=previous&&hardwareChanged(previous,{nozzleMm:quantity(nozzle),nozzleMaterial:words(material),
      modifications:words(hardware)})
    const different=!!previous&&previous.firmware!==words(firmware)
    calibration.disabled=!!changed||different
    hardwareNote.hidden=!calibration.disabled
    for (const node of Object.values(checks)) node.disabled=different||!words(firmware)
    firmwareNote.textContent=different?'Firmware changed. Saving clears prior checks. Record new findings after saving.':
      !words(firmware)?'Enter a firmware version to record checks for that build.':
      'Select only capabilities you have checked for this printer and firmware. No device connection or control is enabled.'
    firmwareNote.className=different?'caution':'hint'
    const clearing=[]
    if (calibration.disabled&&previous.calibration) clearing.push('calibration')
    if (different&&Object.values(previous.capabilities).some(Boolean)) clearing.push('firmware checks')
    changes.hidden=!clearing.length
    changes.textContent='Saving clears prior '+clearing.join(' and ')+'.'
  }
  for (const node of [nozzle,material,hardware,firmware]) node.oninput=refresh
  refresh()

  const size=data.buildMm.map((n,i)=>number('Build '+'XYZ'[i]+' (mm)',n))
  const areas=choose('Exclusion information',data.exclusionsMm===null?null:data.exclusionsMm.length?'rect':'clear',
    {clear:'No exclusions',rect:'Rectangles'})
  const rectangles=box('deviceRects')
  const rows=[]
  function addRect(values=[null,null,null,null]) {
    if (rows.length===exclusionLimit) return
    rows.push(values.map((v,i)=>number('Coordinate',v,i<2?0:.001)))
    drawRects()
  }
  const add=button('Add rectangle',()=>addRect(),{class:'secondary'},glyph('plus',14),'Add rectangle')
  function drawRects() {
    const visible=areas.value==='rect'
    rectangles.hidden=!visible
    rectangles.replaceChildren(...rows.map((inputs,index)=>box('deviceRect',
      ...inputs.map((node,i)=>{
        const title=['X','Y','Width','Depth'][i]
        node.required=visible
        node.disabled=!visible
        node.setAttribute('aria-label','Exclusion '+(index+1)+' '+title+' (mm)')
        return label(title,node)
      }),button('Remove exclusion '+(index+1),()=>{
        rows.splice(index,1)
        if (!rows.length) areas.value=''
        drawRects()
      },{},glyph('close')))),add)
    add.disabled=rows.length>=exclusionLimit
  }
  for (const rect of data.exclusionsMm??[]) addRect(rect)
  areas.onchange=()=>{if (areas.value==='rect'&&!rows.length) addRect();else drawRects()}
  drawRects()

  const feeder=choose('Tray feeder',data.feeder,feeders)
  const count=choose('Tray count',data.trays?.length||null,Object.fromEntries(
    Array.from({length:trayLimit},(_,i)=>[i+1,String(i+1)])))
  const external=choose('External feed',data.external,feedStates)
  const trayGrid=grid()
  let trays=[]
  function drawTrays(first=false) {
    count.disabled=!feeder.value||feeder.value==='none'
    trays=Array.from({length:count.disabled?0:Number(count.value)},(_,i)=>
      trays[i]??choose('Tray '+(i+1),first?data.trays[i]:null,feedStates))
    trayGrid.replaceChildren(...trays.map((node,i)=>label('Tray '+(i+1),node)))
  }
  feeder.onchange=()=>{trays=[];count.value='';drawTrays()}
  count.onchange=()=>drawTrays()
  drawTrays(true)

  function value() {
    return checkedDevice({name:words(name),model:model.value,otherModel:model.value==='other'?words(other):null,
      firmware:words(firmware),
      availability:words(status),connection:words(connection),nozzleMm:quantity(nozzle),
      nozzleMaterial:words(material),modifications:words(hardware),calibration:calibration.disabled?null:words(calibration),
      buildMm:size.map(quantity),exclusionsMm:areas.value==='rect'?rows.map(row=>row.map(quantity)):areas.value?[]:null,
      feeder:words(feeder),trays:feeder.value==='none'?[]:trays.length?trays.map(words):null,external:words(external),
      capabilities:Object.fromEntries(Object.entries(checks).map(([key,node])=>[key,node.disabled?null:words(node)]))
    },previous)
  }
  const error=el('div',{role:'alert',class:'caution',hidden:true})
  const submit=el('button',{type:'submit',class:'primary'},record?'Save revision':'Save printer')
  const form=el('form',{class:'deviceForm',autocomplete:'off'},
    span('hint','Manual observations only. Leave unchecked details unknown. Keep addresses and credentials out of this private record.'),
    grid(label('Printer name',name),label('Printer model',model),otherField,label('Firmware version',firmware),
      label('Availability',status),label('Connection state',connection)),
    group('Hardware and calibration',
      grid(label('Nozzle diameter (mm)',nozzle),label('Nozzle material',material)),
      label('Hardware modifications',hardware),label('Calibration reference',calibration),hardwareNote),
    group('Build volume and exclusions',
      box('deviceSize',...size.map((node,i)=>label('Build '+'XYZ'[i]+' (mm)',node))),
      label('Exclusion information',areas),
      span('hint','Enter X and Y from the front left of the plate, then width and depth in millimetres.'),
      rectangles),
    group('Trays and external feed',grid(label('Tray feeder',feeder),label('Tray count',count)),
      trayGrid,label('External feed',external),
      span('hint','These are physical positions. A loaded tray does not identify a particular spool or logical tool.')),
    group('Connection capabilities',firmwareNote,grid(...Object.entries(checks).map(([key,node])=>label(capabilities[key],node)))),
    box('deviceSave',box('stack',changes,error),button('Cancel',()=>$('dialog').close(),{class:'secondary'}),submit))
  const popup=dialog(record?'Edit printer':'Add printer',form)
  const block=e=>{if (submit.disabled) e.preventDefault()}
  popup.addEventListener('cancel',block)
  popup.addEventListener('close',()=>{
    popup.removeEventListener('cancel',block)
    form.remove()
  },{once:true})
  const close=popup.querySelector('.dialog-head button')
  function report(message) {
    error.textContent=message
    error.hidden=false
  }
  form.addEventListener('invalid',e=>{
    const group=e.target.closest('details')
    if (group) group.open=true
  },true)
  form.onsubmit=async e=>{
    e.preventDefault()
    if (!e.isTrusted||submit.disabled) return
    let device
    try {device=value()} catch(e) {return report(e.message)}
    form.inert=submit.disabled=close.disabled=true
    try {
      const result=await window.saveDevice({id:record?.id??null,base:record?.revision??null,value:device})
      popup.close()
      saved(result)
    } catch {
      report('Could not save. Check storage and limits. If another window saved changes, reload the list and try again.')
    } finally {form.inert=submit.disabled=close.disabled=false}
  }
  name.focus()
}
