import {box,button,el,mono,select,span,text} from './dom.js'
import {modelName} from './devices.js'
import {captureMachine,checkMachineLink,machineFields,machineLedger,nozzleLabel} from './machine-history.js'

const action=(name,run)=>button(name,run,{class:'secondary'})
const field=(title,node)=>el('label',{},title,node)
const hint=value=>span('hint',value)
const attention=value=>span('caution',value)
const runLabel=run=>run?'Run #'+run.sequence+' · '+run.event.title:'No accepted run'
const recipeLabel=recipe=>'#'+recipe.sequence+' · '+recipe.event.title
const settings=event=>event.material+' · '+event.layerMm+' mm layers · '+event.infillPct+'% infill · supports '+(event.support?'on':'off')

// The optional link fills only observed printer fields. Manual entries remain
// available when a current record wouldn't match a past physical attempt.
export function attemptPrinter(fields) {
  const node=box('machineLink')
  const connect=action('Link Workshop printer',list)
  const unlink=action('Unlink printer',clear)
  let original,snapshot
  function clear() {
    if (original) for (const [key,value] of Object.entries(original)) {
      fields[key].value=value
      fields[key].readOnly=false
    }
    original=snapshot=undefined
    node.replaceChildren(connect)
    connect.focus()
  }
  function unavailable() {
    node.replaceChildren(attention('Printer unavailable. Reload the list or unlink to enter details manually.'),
      action('Reload printer list',list),unlink)
    unlink.focus()
  }
  async function list() {
    snapshot=null
    original??=Object.fromEntries(['machine','firmware','nozzle'].map(k=>[k,fields[k].value]))
    for (const key of Object.keys(original)) {
      fields[key].value=''
      fields[key].readOnly=true
    }
    node.replaceChildren(hint('Reading Workshop…'))
    try {
      const {items}=await window.listDevices()
      const choices=items.filter(item=>!item.damaged).map(({id,latest})=>[id,latest.value.name+' · '+id.slice(0,8)])
      if (!choices.length) return unavailable()
      const printer=select('Workshop printer','',[['','Choose a printer'],...choices],load)
      node.replaceChildren(field('Workshop printer',printer),unlink)
      printer.focus()
    } catch {unavailable()}
  }
  async function load(id) {
    if (!id) return
    node.replaceChildren(hint('Checking printer revisions…'))
    try {
      const history=await window.deviceHistory(id)
      snapshot=captureMachine(history)
      for (const [key,value] of Object.entries(machineFields(snapshot))) fields[key].value=value
      const {recipes}=machineLedger(history.records)
      const detail=box('machineDetails')
      const recipe=select('Referenced recipe','',[['','No recipe'],...recipes.map(({record,retired})=>
        [record.revision,recipeLabel(record)+(retired?' · stale':'')])],value=>{
          snapshot=captureMachine(history,value||null)
          detail.replaceChildren(...(snapshot.recipe?[hint(settings(snapshot.recipe.event))]:[]))
        })
      recipes.forEach(({retired},i)=>{recipe.options[i+1].disabled=!!retired})
      node.replaceChildren(text(snapshot.name+' · #'+snapshot.sequence+' · '+id.slice(0,8)),
        hint(modelName(snapshot)+' · '+nozzleLabel(snapshot)+' · '+runLabel(snapshot.run)),
        hint('Use only if this setup matches the attempt. The revision, accepted run and selected recipe, including their notes, will be saved in the project.'),
        ...(recipes.some(r=>r.retired)?[attention('Recipes using retired calibrations are unavailable.')]:[]),
        field('Referenced recipe',recipe),detail,box('machineActions',action('Change printer',list),unlink))
      recipe.focus()
    } catch {snapshot=null;unavailable()}
  }
  node.append(connect)
  return {node,read:()=>{
    if (snapshot===null) node.querySelector('select,button')?.focus()
    return snapshot
  }}
}

function linkDetails(link) {
  const {event}=link
  return box('machineDetails',text(event.kind==='recipe'?'Recipe '+recipeLabel(link):runLabel(link)),
    event.kind==='recipe'?hint(settings(event)):hint(event.method+' · '+event.result),
    hint('Event date '+(event.day??'unknown')+' · '+(event.temperatureC===null?'Temperature unknown':event.temperatureC+' °C')+
      ' · '+(event.humidityPct===null?'Humidity unknown':event.humidityPct+'% RH')),
    event.note?el('p',{},event.note):null,mono(link.revision))
}

function exportAttempt(project,index) {
  const notes=el('input',{type:'checkbox'})
  const result=el('div',{role:'status'})
  const save=action('Save attempt JSON',async event=>{
    if (!event.isTrusted||save.disabled) return
    save.disabled=notes.disabled=true
    try {
      const {name}=await window.exportMachineAttempt({project,index,notes:notes.checked})
      result.replaceChildren(hint('Saved in the local output folder'),mono(name))
      notes.checked=false
    } catch {result.replaceChildren(attention('Check the saved project and private output folder.'))}
    finally {save.disabled=notes.disabled=false}
  })
  return el('details',{},el('summary',{},'Export this attempt'),
    box('machineDetails',hint('The summary includes the outcome, nozzle size, and calibration and recipe numbers.'),
      el('label',{class:'machineConsent'},notes,'Include private observations'),
      attention('This adds identifiers, timestamps, machine details, slice and receipt digests, spools and notes. Review before sharing.'),
      save,result))
}

export function attemptEvidence(snapshot,project,index) {
  if (!snapshot) return null
  const result=el('div',{role:'status'})
  const check=action('Check current setup',async()=>{
    check.disabled=true
    try {
      const history=await window.deviceHistory(snapshot.id)
      const message=checkMachineLink(snapshot,history)
      result.replaceChildren(history.records.at(-1)?.revision===snapshot.revision&&!history.damaged?hint(message):attention(message))
    } catch {result.replaceChildren(attention('Printer history unavailable. Original observation retained.'))}
    finally {check.disabled=false}
  })
  return box('machineLink',text('Workshop at entry · #'+snapshot.sequence+' · '+modelName(snapshot)),
    hint('Hardware changes · '+(snapshot.modifications??'Unknown')),
    mono(snapshot.id),mono(snapshot.revision),
    snapshot.run?linkDetails(snapshot.run):hint('Calibration reference · '+(snapshot.reference??'Unknown')),
    snapshot.recipe?linkDetails(snapshot.recipe):null,check,result,project?exportAttempt(project,index):null)
}
