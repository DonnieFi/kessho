import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {publishPrivate} from './projects.mjs'
import {deviceRevision,hardwareChanged} from './ui/devices.js'
import {captureMachine,checkedEvent,exactHistory,machineEdit,machineFields,machineLedger,
  requireHistory} from './ui/machine-history.js'

// Keep the original device value schema intact. Only this host module can
// create the typed operation. The signed event and resulting hardware state
// are one immutable device revision, under the same lock and base check.
class Entry {
  constructor(event) {this.event=checkedEvent(event)}
}
export const replayDevice=doc=>Object.hasOwn(doc,'event')?new Entry(doc.event):doc.value

export function normalizeDevice(input,prior,at,records) {
  const {value,event}=input instanceof Entry?machineEdit(records,input.event):{value:input}
  // Retiring a structured run must clear its visible printer reference.
  // Legacy free-text references retain their original replay rules.
  const clear=prior&&value?.firmware!==prior.value.firmware&&machineLedger(records).current
  const {device,entered}=deviceRevision(clear?{...value,calibration:null}:value,
    prior&&{device:prior.value,entered:prior.entered},at)
  return {value:device,entered,handoff:'file-export-only',...(event?{event}:{})}
}

// Default export uses local ordinals. It intentionally excludes identifiers,
// dates, firmware, names and every free-text field, including failed results.
export function historyReport(records,notes=false) {
  requireHistory(typeof notes==='boolean')
  const {runs,retired}=machineLedger(records)
  const events=records.map((record,i)=>{
    const {value,event,sequence}=record
    const kind=event?.kind??(!i?'created':hardwareChanged(records[i-1].value,value)?'hardware':'edit')
    const row={sequence,kind,nozzleMm:value.nozzleMm}
    if (event) {
      row.temperatureC=event.temperatureC
      row.humidityPct=event.humidityPct
      if (kind==='service') row.retire=event.retire
      if (kind==='calibration') {
        row.outcome=event.outcome
        row.retired=retired.get(record.revision)??null
      }
      if (kind==='recipe') {
        row.calibrationSequence=runs.get(event.calibration).sequence
        row.retired=retired.get(event.calibration)??null
        row.layerMm=event.layerMm
        row.infillPct=event.infillPct
        row.support=event.support
      }
    }
    if (notes) {
      const {name,model,otherModel,firmware,nozzleMaterial,modifications,calibration}=value
      row.details={name,model,otherModel,firmware,nozzleMaterial,modifications,calibration,
        entered:record.at,revision:record.revision,event:event??null}
    }
    return row
  })
  return {schema:'kessho.machine-history/1',source:'manual',disclosure:notes?'with-notes':'summary',
    ...(notes?{device:records[0].id}:{}),events}
}

export function machineHistory(directory,devices) {
  async function publish(name,report) {
    const filename='kessho-'+name+'-'+report.disclosure+'-'+randomUUID()+'.json'
    await publishPrivate(join(directory,filename),Buffer.from(JSON.stringify(report,null,2)+'\n'))
    return filename
  }
  async function saveMachineEvent(input) {
    exactHistory(input,['id','base','event'])
    const {id,base,event}=input
    requireHistory(id&&base)
    return devices.saveDevice({id,base,value:new Entry(event)})
  }
  async function exportMachineHistory(input) {
    exactHistory(input,['id','base','notes'])
    const {id,base,notes}=input
    requireHistory(typeof notes==='boolean')
    const {records,damaged}=await devices.deviceHistory(id)
    requireHistory(!damaged&&records.at(-1)?.revision===base,'Printer changed. Reload the history.')
    const report=historyReport(records,notes)
    return {name:await publish('machine',report),count:records.length}
  }
  // Read one observation from an authenticated manifest, without opening the
  // project or activating any of its assets. A Workshop backup is optional.
  async function exportMachineAttempt(input,readAttempts) {
    exactHistory(input,['project','index','notes'])
    const {project,index,notes}=input
    requireHistory(Number.isSafeInteger(index)&&index>=0&&index<128&&typeof notes==='boolean')
    const attempt=(await readAttempts(project))[index]
    requireHistory(attempt?.workshop?.schema==='kessho.machine-link/1'&&!attempt.measurement)
    const {at,sha256,receiptSha256,outcome,machine,firmware,nozzle,spools,note,workshop}=attempt
    const report={schema:'kessho.machine-attempt/1',source:'manual',disclosure:notes?'with-notes':'summary',
      outcome,nozzleMm:workshop.nozzleMm,calibrationSequence:workshop.run?.sequence??null,
      recipeSequence:workshop.recipe?.sequence??null}
    if (notes) report.details={project,index,at,sha256,receiptSha256,machine,firmware,nozzle,spools,note,workshop}
    return {name:await publish('machine-attempt',report)}
  }
  async function checkAttempt(attempt,observations) {
    const snapshot=attempt.workshop
    if (!observations.has(snapshot.id)) observations.set(snapshot.id,await devices.deviceHistory(snapshot.id))
    const history=observations.get(snapshot.id)
    const expected=captureMachine(history,snapshot.recipe?.revision??null)
    requireHistory(JSON.stringify(snapshot)===JSON.stringify(expected))
    for (const [key,value] of Object.entries(machineFields(expected))) requireHistory(attempt[key]===value)
  }
  return {actions:{saveMachineEvent,exportMachineHistory},checkAttempt,exportMachineAttempt}
}
