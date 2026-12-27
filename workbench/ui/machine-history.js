// Device revisions are the clock for hardware and calibration. Equal nozzle
// diameters cannot establish that an earlier nozzle is still installed.
import {hardwareChanged} from './devices.js'

export const eventKinds={nozzle:'Nozzle replacement',service:'Service',calibration:'Calibration run',
  retire:'Calibration retired',recipe:'Recipe'}
export const outcomes={accepted:'Accepted for reuse',failed:'Failed',inconclusive:'Inconclusive'}
const fields={
  nozzle:['diameterMm','material'],
  service:['title','retire'],
  calibration:['title','method','result','outcome'],
  retire:['reason'],
  recipe:['title','material','layerMm','infillPct','support','calibration','from']
}
export function requireHistory(ok,message='Invalid machine history entry.') {
  if (!ok) throw Error(message)
}
export function exactHistory(value,keys) {
  requireHistory(value&&typeof value==='object'&&!Array.isArray(value)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(value))&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)))
}
const ref=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
function words(value,max) {
  requireHistory(typeof value==='string'&&value.length<=max&&value.trim()&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value),
  'Check required text, lengths and control characters.')
  return value.trim()
}
function amount(value,min,max,label) {
  requireHistory(Number.isFinite(value)&&min<=value&&value<=max&&Math.round(value*1000)/1000===value,
    label+' must be between '+min+' and '+max+' with up to three decimal places.')
  return value
}
function flag(value) {
  requireHistory(typeof value==='boolean')
  return value
}

export function checkedEvent(input) {
  const kind=input?.kind
  requireHistory(typeof kind==='string'&&Object.hasOwn(fields,kind))
  exactHistory(input,['kind','day','temperatureC','humidityPct','note',...fields[kind]])
  const {day,temperatureC,humidityPct,note}=input
  if (day!==null) {
    const date=typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&new Date(day+'T00:00:00Z')
    requireHistory(date&&date.getUTCFullYear()>0&&date.toISOString().slice(0,10)===day,
      'Use an actual calendar date or leave the date unknown.')
  }
  const common={kind,day,temperatureC:temperatureC===null?null:amount(temperatureC,-50,100,'Ambient temperature'),
    humidityPct:humidityPct===null?null:amount(humidityPct,0,100,'Relative humidity'),
    note:note===null?null:words(note,400)}
  if (kind==='nozzle') return {...common,diameterMm:amount(input.diameterMm,.05,5,'Nozzle diameter'),
    material:input.material===null?null:words(input.material,48)}
  if (kind==='retire') return {...common,reason:words(input.reason,160)}
  const title=words(input.title,48)
  if (kind==='service') return {...common,title,retire:flag(input.retire)}
  if (kind==='calibration') {
    requireHistory(typeof input.outcome==='string'&&Object.hasOwn(outcomes,input.outcome))
    return {...common,title,method:words(input.method,120),result:words(input.result,160),outcome:input.outcome}
  }
  requireHistory(ref(input.calibration)&&(input.from===null||ref(input.from)))
  return {...common,title,material:words(input.material,64),
    layerMm:amount(input.layerMm,.01,5,'Layer height'),infillPct:amount(input.infillPct,0,100,'Infill'),
    support:flag(input.support),calibration:input.calibration,from:input.from}
}

function retirement(before,record) {
  const {event,value}=record
  if (event?.kind==='nozzle') return 'Nozzle replaced'
  if (event?.kind==='retire') return 'Retired manually'
  if (event?.kind==='service'&&event.retire) return 'Service changed the setup'
  if (event?.kind==='calibration') return 'Later calibration run'
  if (before&&hardwareChanged(before,value)) return 'Hardware changed'
  if (before&&before.firmware!==value.firmware) return 'Firmware changed'
  if (before&&before.calibration!==value.calibration) return 'Reference changed'
  return null
}

// A recipe points to one accepted run on this device, never to a name or a
// diameter. Once retired it stays retired even if all settings are restored.
export function machineLedger(records) {
  const retired=new Map(), recipes=[], runs=new Map()
  let previous,current=null
  for (const record of records) {
    requireHistory(record.sequence===(previous?.sequence??0)+1&&record.parent===(previous?.revision??null)&&
      ref(record.revision)&&(!previous||record.id===previous.id),'Incomplete printer history.')
    const reason=retirement(previous?.value,record)
    if (current&&reason) {
      retired.set(current.revision,{reason,sequence:record.sequence})
      current=null
    }
    if (record.event?.kind==='calibration') {
      runs.set(record.revision,record)
      if (record.event.outcome==='accepted') current=record
    }
    if (record.event?.kind==='recipe') {
      requireHistory(current&&current.revision===record.event.calibration)
      recipes.push(record)
    }
    previous=record
  }
  return {current,retired,runs,recipes:recipes.map(record=>({
    record,run:runs.get(record.event.calibration),retired:retired.get(record.event.calibration)??null
  }))}
}

// Called in the Workshop write lock and again when replaying each signed
// record. The caller supplies only event fields. Copy all hardware from the
// exact predecessor, including any unknown observations and original dates.
export function machineEdit(records,input) {
  const prior=records.at(-1)
  requireHistory(prior,'Save a printer first.')
  const event=checkedEvent(input)
  const value={...prior.value}
  if (event.kind==='nozzle') {
    value.nozzleMm=event.diameterMm
    value.nozzleMaterial=event.material
    value.calibration=null
  } else if (event.kind==='service') {
    if (event.retire) value.calibration=null
  } else if (event.kind==='retire') {
    requireHistory(value.calibration,'There is no current calibration reference.')
    value.calibration=null
  } else if (event.kind==='calibration') {
    value.calibration=event.outcome==='accepted'?'Run #'+(prior.sequence+1)+' · '+event.title:null
  } else {
    const {current,recipes}=machineLedger(records)
    requireHistory(current&&event.calibration===current.revision,'Choose a current, accepted calibration.')
    requireHistory(event.from===null||recipes.some(row=>row.record.revision===event.from&&!row.retired),
      'Retired recipes cannot be reused. Review the new setup and create a fresh recipe.')
  }
  return {value,event}
}

export const nozzleLabel=value=>value.nozzleMm===null&&value.nozzleMaterial===null?'Unknown':
  (value.nozzleMm===null?'Unknown size':value.nozzleMm+' mm')+' · '+(value.nozzleMaterial??'Unknown material')
export const machineFields=snapshot=>({machine:snapshot.name,firmware:snapshot.firmware??'Unknown',
  nozzle:nozzleLabel(snapshot)})

export function captureMachine(history,recipeId=null) {
  const {records,damaged}=history
  const latest=records.at(-1)
  requireHistory(!damaged&&latest&&latest.id===history.id&&ref(latest.revision),'Check the printer history.')
  const {current,recipes}=machineLedger(records)
  const recipe=recipes.find(row=>row.record.revision===recipeId)
  requireHistory(recipeId===null||recipe&&!recipe.retired,'Recipe calibration retired or unavailable.')
  const link=r=>r?{revision:r.revision,sequence:r.sequence,at:r.at,event:structuredClone(r.event)}:null
  const {name,model,otherModel,firmware,nozzleMm,nozzleMaterial,modifications,calibration}=latest.value
  return {schema:'kessho.machine-link/1',id:latest.id,revision:latest.revision,sequence:latest.sequence,
    at:latest.at,name,model,otherModel,firmware,nozzleMm,nozzleMaterial,modifications,
    reference:calibration,run:link(current),recipe:link(recipe?.record)}
}

export function checkMachineLink(snapshot,history) {
  const {id,records,damaged}=history
  const index=records.findIndex(r=>r.revision===snapshot.revision)
  if (damaged||id!==snapshot.id||index<0) return 'Printer history unavailable. Original observation retained.'
  const latest=records.at(-1)
  if (latest.revision===snapshot.revision) return 'Same recorded printer revision.'
  const retirement=snapshot.run&&machineLedger(records).retired.get(snapshot.run.revision)
  const change=retirement?'Calibration retired at #'+retirement.sequence+' · '+retirement.reason+'. ':
    records.slice(index+1).some((r,i)=>r.event?.kind==='nozzle'||hardwareChanged(records[index+i].value,r.value))
      ?'Hardware changed. ':''
  return change+'Latest #'+latest.sequence+' · '+nozzleLabel(latest.value)+'. Original observation retained.'
}
