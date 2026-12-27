import {$,box,button,dialog,el,mono,select,span,text} from './dom.js'
import {hardwareChanged,modelName} from './devices.js'
import {eventKinds,machineEdit,machineLedger,nozzleLabel,outcomes} from './machine-history.js'

document.head.append(el('link',{rel:'stylesheet',href:'/machine-history.css'}))
const when=at=>new Date(at).toLocaleString()
const pair=(...items)=>box('machinePair',...items)
const field=(title,node)=>el('label',{},title,node)
const input=(maxLength,placeholder,value='')=>el('input',{type:'text',maxLength,placeholder,value,autocomplete:'off'})
const number=(min,max,value='',placeholder='Unknown')=>el('input',{type:'number',min,max,step:.001,value,placeholder})
const secondary=(label,run,attrs={})=>button(label,run,{class:'secondary',...attrs})
const caption=value=>span('hint',value)
const detail=(title,value)=>box('machineDetail',span('muted',title),text(value??'Unknown'))
const activeLabel=run=>run?'#'+run.sequence+' · '+run.event.title:'No accepted run'
const warning=retired=>'Calibration retired at #'+retired.sequence+' · '+retired.reason
const fault=()=>el('div',{role:'alert',tabIndex:-1,class:'caution'})
const show=(title,...items)=>{
  const popup=dialog(title,box('machineBook',...items))
  popup.scrollTop=0
  const heading=popup.querySelector('h2')
  heading.tabIndex=-1
  heading.focus()
  return popup
}

function summary(records) {
  const {current,recipes}=machineLedger(records)
  const stale=recipes.filter(r=>r.retired).length
  return box('machineSummary',caption(activeLabel(current)),
    stale?span('caution',stale+' stale '+(stale===1?'recipe':'recipes')+' · review before reuse'):null)
}

function eventRow(record,prior,ledger,copy) {
  const {value,event,revision,sequence}=record
  const previous=prior?.value
  const kind=event?.kind
  const recipe=ledger.recipes.find(row=>row.record===record)
  const retired=recipe?.retired??ledger.retired.get(revision)
  const title=eventKinds[kind]??(!previous?'Printer added':hardwareChanged(previous,value)?
    'Hardware changed':previous.firmware!==value.firmware?'Firmware changed':'Printer edited')
  const item=el('details',{class:'machineEvent'},
    el('summary',{},mono('#'+sequence),text(title+(event?.title?' · '+event.title:'')),
      retired?span('caution',recipe?'Stale recipe':'Retired'):ledger.current===record?span('approved','Current'):
        caption(event?.day??when(record.at))),
    caption('Entered '+when(record.at)+' · Event date '+(event?.day??'unknown')),
    previous&&(kind==='nozzle'||hardwareChanged(previous,value))?
      detail('Nozzle before → after',nozzleLabel(previous)+' → '+nozzleLabel(value)):detail('Nozzle',nozzleLabel(value)),
    detail('Firmware',value.firmware),detail('Hardware changes',value.modifications),
    detail('Calibration reference',value.calibration),
    kind==='calibration'?box('machineDetails',detail('Method',event.method),detail('Result',event.result),
      detail('Outcome',outcomes[event.outcome])):null,
    kind==='retire'?detail('Reason',event.reason):null,
    kind==='service'?caption(event.retire?'Retired any previous calibration.':'Service recorded without changing the setup.'):null,
    recipe?box('machineDetails',detail('Based on run',activeLabel(recipe.run)),detail('Material',event.material),
      detail('Planned settings',event.layerMm+' mm layers · '+event.infillPct+'% infill · supports '+(event.support?'on':'off')),
      event.from?detail('Copied from',mono(event.from)):null):null,
    retired?span('caution',warning(retired)+'. Create a fresh recipe after calibration.'):null,
    event?pair(detail('Ambient',event.temperatureC===null?null:event.temperatureC+' °C'),
      detail('Humidity',event.humidityPct===null?null:event.humidityPct+'% RH')):null,
    event?.note?detail('Notes',event.note):null,
    detail('Revision',mono(revision)),
    recipe?secondary('Reuse recipe #'+sequence,()=>copy(record),{disabled:!!retired}):null)
  return item
}

function editEvent(kind,records,copy,submit,back) {
  const prior=records.at(-1), {current}=machineLedger(records)
  const old=copy?.event
  const title=input(48,'Short name',old?.title)
  title.required=true
  const note=input(400,'Optional observations, no credentials')
  const day=el('input',{type:'date'})
  const temp=number(-50,100),humidity=number(0,100)
  const fields=[]
  const words=node=>node.value.trim()||null
  const value=node=>node.value===''?null:node.valueAsNumber
  let specific
  if (kind==='nozzle') {
    const diameter=number(.05,5,'','0.05 to 5'),material=input(48,'Unknown')
    fields.push(caption('Replacing '+nozzleLabel(prior.value)+'. Even a replacement of the same size retires the calibration and its recipes.'),
      pair(field('New diameter (mm)',diameter),field('New nozzle material',material)))
    diameter.required=true
    specific=()=>({diameterMm:value(diameter),material:words(material)})
  } else if (kind==='service') {
    const effect=select('Calibration effect','retire',
      [['retire','Retire current calibration'],['keep','Setup unchanged · keep calibration']],()=>{})
    fields.push(field('Service performed',title),field('Calibration effect',effect))
    specific=()=>({title:words(title),retire:effect.value==='retire'})
  } else if (kind==='retire') {
    const reason=input(160,'Why should this reference no longer be used?')
    reason.required=true
    fields.push(span('caution','Retire '+prior.value.calibration+' and flag recipes that depend on it.'),field('Reason',reason))
    specific=()=>({reason:words(reason)})
  } else if (kind==='calibration') {
    const method=input(120,'Procedure and instrument')
    const result=input(160,'Include units and uncertainty, or explain a failed run')
    method.required=result.required=true
    const outcome=select('Run outcome','inconclusive',Object.entries(outcomes),()=>{})
    fields.push(caption('A new run retires the previous calibration. Only a manually accepted run can be cited by a new recipe.'),
      pair(field('Run name',title),field('Run outcome',outcome)),field('Method',method),field('Result',result))
    specific=()=>({title:words(title),method:words(method),result:words(result),outcome:outcome.value})
  } else {
    const material=input(64,'Material or lot',old?.material)
    const layer=number(.01,5,old?.layerMm,'0.01 to 5')
    const infill=number(0,100,old?.infillPct,'0 to 100')
    const support=select('Recipe supports',old?.support?'on':'off',[['off','Off'],['on','On']],()=>{})
    material.required=layer.required=infill.required=true
    fields.push(text('Calibration · '+activeLabel(current)),caption('Manual recipe for this printer. No changes to slicer settings.'),
      pair(field('Recipe name',title),field('Material',material)),pair(field('Layer height (mm)',layer),field('Infill (%)',infill)),
      field('Recipe supports',support))
    specific=()=>({title:words(title),material:words(material),layerMm:value(layer),infillPct:value(infill),
      support:support.value==='on',calibration:current.revision,from:copy?.revision??null})
  }
  const error=fault()
  const save=button('Save '+(kind==='nozzle'?'replacement':kind==='retire'?'retirement':kind),event=>{
    if (!event.isTrusted) return
    const invalid=$('.machineBook input:invalid')
    if (invalid) {
      const group=invalid.closest('details')
      if (group) group.open=true
      return invalid.reportValidity()
    }
    try {
      const {event:entry}=machineEdit(records,{kind,...specific(),note:words(note),day:words(day),
        temperatureC:value(temp),humidityPct:value(humidity)})
      submit(entry,error)
    } catch(e) {error.textContent=e.message;error.focus()}
  },{class:'primary'})
  show(copy?'Reuse recipe #'+copy.sequence:eventKinds[kind],caption(prior.value.name+' · #'+prior.sequence+' · '+nozzleLabel(prior.value)),
    ...fields,el('details',{class:'machineEvent'},el('summary',{},'Date and environment · optional'),
      field('Event date',day),pair(field('Ambient temperature (°C)',temp),field('Relative humidity (%)',humidity))),
    field('Notes',note),error,box('machineActions',secondary('Cancel',back),save))
}

async function openMachineHistory({device,reload}) {
  const waiting=caption('Reading local records…')
  const popup=show('Machine history',waiting)
  const refresh=()=>{popup.close();void reload()}
  const close=()=>popup.close()
  const {id}=device
  let records
  try {
    const history=await window.deviceHistory(id)
    if (history.damaged||history.records.at(-1)?.revision!==device.revision) throw Error()
    records=history.records
  } catch {
    if (popup.open&&waiting.isConnected)
      show('Check printer records',span('caution','This history changed or could not be verified.'),
        secondary('Reload printers',refresh))
    return
  }
  if (!popup.open||!waiting.isConnected) return
  const latest=()=>records.at(-1)
  const prevent=event=>event.preventDefault()
  async function write(error,action) {
    if (popup.inert) return
    popup.inert=true
    popup.addEventListener('cancel',prevent)
    try {
      const next=await action()
      popup.inert=false
      next()
    } catch {
      popup.inert=false
      error.replaceChildren('Could not save. Check for a newer printer revision or a full library. ',
        secondary('Reload printers',refresh))
      error.focus()
    } finally {popup.removeEventListener('cancel',prevent)}
  }
  const edit=(kind,copy)=>editEvent(kind,records,copy,(event,error)=>write(error,async()=>{
    const saved=await window.saveMachineEvent({id,base:latest().revision,event})
    records.push(saved)
    await reload()
    return ()=>home(false,'Saved '+eventKinds[kind].toLowerCase()+' · #'+saved.sequence)
  }),()=>home())
  function exportHistory() {
    const notes=el('input',{type:'checkbox'})
    const error=fault()
    const save=button('Save history JSON',e=>{
      if (!e.isTrusted) return
      void write(error,async()=>{
        const saved=await window.exportMachineHistory({id,base:latest().revision,notes:notes.checked})
        return ()=>show('History saved',text(saved.count+' entries in your local output folder'),mono(saved.name),
          secondary('Back to history',()=>home()))
      })
    },{class:'primary'})
    show('Export history',text(latest().value.name+' · '+records.length+' entries'),
      caption('The summary includes event order, nozzle sizes, temperatures, humidity, outcomes and numeric recipe settings. Names, identifiers, dates and free text stay private.'),
      el('label',{class:'machineConsent'},notes,'Include private notes'),
      span('caution','Including notes adds printer identity, revision IDs, dates, firmware, hardware details and all event text. Review the file before sharing.'),
      error,box('machineActions',secondary('Cancel',()=>home()),save))
  }
  function home(recipesOnly=false,message) {
    const {value,sequence}=latest()
    const ledger=machineLedger(records)
    const rows=recipesOnly?ledger.recipes.map(r=>r.record):records.slice()
    rows.reverse()
    const list=box('machineDetails')
    const more=secondary('Show older',()=>page(true))
    let count=0
    function page(focus) {
      const items=rows.slice(count,count+12).map(record=>
        eventRow(record,records[record.sequence-2],ledger,original=>edit('recipe',original)))
      count+=items.length
      more.hidden=count>=rows.length
      list.append(...items)
      if (focus) items[0]?.firstChild.focus()
    }
    page(false)
    show('Machine history',message?span('approved',message):null,
      box('machinePanel',text(value.name+' · '+modelName(value)),caption(id.slice(0,8)+' · Revision #'+sequence),
        pair(detail('Nozzle',nozzleLabel(value)),detail('Calibration',activeLabel(ledger.current))),
        ledger.recipes.some(r=>r.retired)?span('caution','Stale recipes are read-only.'):null),
      caption('Manual records · No printer or slicer changes.'),
      box('machineActions',secondary('Record service',()=>edit('service')),
        secondary('Replace nozzle',()=>edit('nozzle')),secondary('Record calibration',()=>edit('calibration')),
        value.calibration?secondary('Retire calibration',()=>edit('retire')):null,
        secondary('New recipe',()=>edit('recipe'),{disabled:!ledger.current}),secondary('Export history',exportHistory)),
      ledger.current?null:caption('Recipes require an accepted calibration run.'),
      box('machineActions',secondary('All events',()=>home(),{'aria-pressed':!recipesOnly}),
        secondary('Recipes',()=>home(true),{'aria-pressed':recipesOnly}),caption(rows.length+' entries · newest first')),
      rows.length?list:caption('No recipes for this printer yet.'),more,secondary('Done',close))
  }
  home()
}

export const machineTool={label:'Machine history',requiresDevice:true,summary,show:openMachineHistory}
