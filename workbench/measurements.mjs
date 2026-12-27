// Host-only evidence binding. Never accept forecasts, photos by filesystem
// path, arbitrary attachment references, or inventory details from the editor.
import {createHash,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {publishPrivate} from './projects.mjs'
import {same} from './ui/plan.js'
import {checkedMeasurements,ensure,exact} from './ui/measurements.js'
import {compareAttempt,observationTimes,massResult} from './ui/attempt-analysis.js'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const photoLimit=640*640*4
const validSide=n=>Number.isSafeInteger(n)&&n>0&&n<=640
function photoAsset(input) {
  if (input===null) return null
  exact(input,['width','height','pixels'])
  const {width,height,pixels}=input
  ensure(validSide(width)&&validSide(height)&&typeof pixels==='string'&&pixels.length===4*Math.ceil(width*height*4/3))
  const bytes=Buffer.from(pixels,'base64')
  ensure(bytes.length===width*height*4&&bytes.toString('base64')===pixels)
  for (let i=3;i<bytes.length;i+=4) ensure(bytes[i]===255)
  return {info:{width,height,sha256:sha(bytes)},bytes}
}

export function signedScenario(entry) {
  const {number,transfer,receipt,facts,nativeSha256,edition}=entry
  const {adapter,sourceSha256,posedSha256,plan,gcodeSha256}=transfer
  ensure(adapter.output.sha256===gcodeSha256)
  const declaredS=facts?.declaredSeconds??null
  const declaredMicroG=facts?.declaredGrams==null?null:Math.round(facts.declaredGrams*1000000)
  for (const n of [declaredS,declaredMicroG]) ensure(n===null||Number.isSafeInteger(n)&&n>=0)
  const target=adapter.target??'prusa-ender3'
  return {scenario:{number,sourceSha256,posedSha256,plan,sha256:gcodeSha256,receiptSha256:receipt.sha256,
    target,model:target.split('-')[1]??null,nozzleMm:adapter.settings?.nozzleDiameter??null,
    material:adapter.settings?.filamentType??null,transferSha256:sha(JSON.stringify(transfer)),
    nativeSha256:nativeSha256??null,edition:edition??null},
    forecast:{basis:'slicer-declared',status:facts?.status??null,declaredS,declaredMicroG}}
}

async function identifySpools(rows,inventory) {
  if (!rows.some(r=>r.ref)) return
  const {items}=await inventory.listSpools()
  for (const row of rows) {
    if (!row.ref) continue
    const found=items.find(item=>item.id===row.ref.id)
    ensure(found&&!found.damaged&&found.latest.revision===row.ref.revision,'Check the selected spool revision.')
    const {name,material,lot}=found.latest.spool.catalog
    Object.assign(row,{name,material,lot})
  }
}

const matches=(entry,a)=>entry.transfer.gcodeSha256===a.sha256&&entry.receipt.sha256===a.receiptSha256
export function measurementStore(directory,inventory) {
  // New readings select a concrete current transfer, including its ordinal.
  // Enriching an earlier manual entry requires a single unambiguous match
  // on the exact saved parent. It creates no duplicate attempt.
  async function bind(action,doc,prior,links) {
    exact(action,['index','existing','link','number','input','photo'])
    const {index,existing,link,number}=action
    const a=doc.attempts[index]
    ensure(Number.isSafeInteger(index)&&index>=0&&a&&!a.measurement&&prior&&typeof existing==='boolean')
    let entry
    if (existing) {
      ensure(link===null&&number===null&&doc.sourceSha256===prior.sourceSha256&&same(doc.attempts,prior.attempts))
      const rows=prior.entries.filter(e=>matches(e,a))
      ensure(rows.length===1)
      entry=rows[0]
    } else {
      ensure(index===0&&typeof link==='string'&&Number.isSafeInteger(number)&&
        same(doc.attempts.slice(1),prior.attempts)&&!prior.attempts.some(old=>same(old,a)))
      entry=doc.entries.find((item,i)=>item.number===number&&links[i].link===link&&matches(item,a))
    }
    ensure(entry&&entry.transfer.sourceSha256===doc.sourceSha256)
    const input=checkedMeasurements(action.input,a.outcome)
    await identifySpools(input.spools,inventory)
    const photo=photoAsset(action.photo)
    const printer=a.workshop
    const device={id:printer?.id??null,revision:printer?.revision??null,
      calibration:printer?.run?.revision??null,recipe:printer?.recipe?.revision??null}
    a.measurement={schema:'kessho.measurement/1',id:randomUUID(),recordedAt:doc.at,base:doc.parent,
      priorIndex:existing?index:null,...signedScenario(entry),device,...input,photo:photo?.info??null}
    return {observed:{index,attempt:a},savePhoto:store=>photo?store(photo.info.sha256,photo.bytes,photoLimit):null}
  }

  function readers(readAttempts,asset) {
    async function find({project,id}) {
      ensure(typeof id==='string'&&id.length===36)
      const attempt=(await readAttempts(project)).find(a=>a.measurement?.id===id)
      ensure(attempt?.measurement?.schema==='kessho.measurement/1')
      return attempt
    }
    async function readObservationPhoto(input) {
      exact(input,['project','id'])
      const {measurement:{photo}}=await find(input)
      ensure(photo&&validSide(photo.width)&&validSide(photo.height))
      const bytes=await asset(photo.sha256,photoLimit)
      ensure(bytes.length===photo.width*photo.height*4)
      return {...photo,pixels:bytes.toString('base64')}
    }
    async function exportObservation(input) {
      exact(input,['project','id','notes'])
      ensure(typeof input.notes==='boolean')
      const a=await find(input)
      const report=measurementReport(a)
      if (input.notes) {
        report.disclosure='with-notes'
        report.details={project:input.project,attempt:a}
      }
      const name='kessho-observation-'+report.disclosure+'-'+randomUUID()+'.json'
      await publishPrivate(join(directory,name),Buffer.from(JSON.stringify(report,null,2)+'\n'))
      return {name}
    }
    return {readObservationPhoto,exportObservation}
  }
  return {bind,readers}
}

// Allow-list only units, bounded readings and fixed vocabulary. Even clock
// offsets stay relative. No dates, IDs, free text, paths or photo metadata.
export function measurementReport(attempt) {
  const m=attempt.measurement
  const {kind,failurePhase,planned,good,clock,spools,coverage,waste,dimensions}=m
  function mass(reading) {
    if (!reading) return null
    const {source,scope,resolutionMg}=reading
    return {source,scope,resolutionMg,...massResult(reading)}
  }
  return {schema:'kessho.observation-report/1',disclosure:'summary',kind,outcome:attempt.outcome,
    forecast:{basis:'slicer-declared',status:m.forecast.status??null},
    failurePhase,planned,good,comparison:compareAttempt(attempt),
    clock:clock?{source:clock.source,scope:clock.scope,pauseState:clock.pauseState,...observationTimes(attempt),
      intervals:clock.intervals.map(({phase,fromS,toS,uncertaintyS})=>({phase,fromS,toS,uncertaintyS}))}:null,
    coverage,spools:spools.map(({reading})=>mass(reading)),
    waste:waste.map(({stream,reading})=>({stream,...mass(reading)})),
    dimensions:dimensions.map(({source,targetUm,observedUm,resolutionUm,uncertaintyUm})=>
      ({source,targetUm,observedUm,resolutionUm,uncertaintyUm}))}
}
