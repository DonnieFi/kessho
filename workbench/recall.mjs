// Host-only retrieval. The page selects identities, never observations,
// features, rankings, thresholds, a filesystem path or report bytes.
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {publishPrivate} from './projects.mjs'
import {measurementReport,signedScenario} from './measurements.mjs'
import {mappingPlan} from './mapping.mjs'
import {recallLibrary} from './recall-library.mjs'
import {evidenceRow,recallFindings,redactedGuidance} from './recall-evidence.mjs'
import {ensure,exact} from './ui/measurements.js'
import {revisionLimit,same} from './ui/plan.js'
import {captureMachine} from './ui/machine-history.js'
import {sameRef,validReference,validSlice} from './ui/mapping.js'

const ref=({id,revision,number})=>({id,revision,number})
// Compare only explicitly remembered observations. A physical printer
// cannot begin two jobs at the same UTC second, even on different slices.
// This key is transient and independent of permission for ETA studies.
const physicalStart=({measurement:m})=>m.kind==='physical'&&m.device?.id&&m.clock?.started?
  JSON.stringify([m.device.id,m.clock.started]):null
function flagDuplicates(seen,record,attempt,item) {
  for (const key of [record.event,physicalStart(attempt)]) {
    if (!key) continue
    const prior=seen.get(key)
    if (prior) item.duplicate=prior.duplicate=true
    else seen.set(key,item)
  }
}
function locate(doc,id) {
  ensure(typeof id==='string'&&id.length===36)
  const matches=doc.attempts.filter(a=>a.measurement?.id===id)
  const a=matches[0],m=a?.measurement
  ensure(matches.length===1&&m.schema==='kessho.measurement/1'&&
    m.scenario.sha256===a.sha256&&m.scenario.receiptSha256===a.receiptSha256)
  return {a,m,index:doc.attempts.indexOf(a)}
}
function describe(doc,project,{a,m,index}) {
  return {id:m.id,project,index,name:doc.name,branch:doc.branch,outcome:a.outcome,
    kind:m.kind,at:a.at,numberOnPlate:m.scenario.number}
}
function detail({record},{doc,a,m,index}) {
  const printer=a.workshop
  return {...describe(doc,record.project,{a,m,index}),origin:record.origin,scenario:m.scenario,
    printer:printer?{id:printer.id,revision:printer.revision,sequence:printer.sequence,name:printer.name,
      model:printer.model,firmware:printer.firmware,nozzleMm:printer.nozzleMm,nozzleMaterial:printer.nozzleMaterial,
      calibration:m.device.calibration,recipe:m.device.recipe}:null,
    note:a.note,hypothesis:m.hypothesis,phase:m.failurePhase,planned:m.planned,good:m.good,coverage:m.coverage,
    spools:m.spools.map(({ref,name,material,lot})=>({ref,name,material,lot})),dimensions:m.dimensions,
    replay:(a.replayNotes??[]).map(({event,offsetS,phase,note,anchor,uncertaintyS})=>
      ({event,offsetS,phase,note,anchor,uncertaintyS:uncertaintyS??null}))}
}

export function recallStore(directory,devices,spools) {
  return ({read,seal,readSavedSlice})=>{
    const library=recallLibrary(directory,seal)
    async function recallChoices(input) {
      exact(input,['project'])
      const {project}=input
      const doc=await read(project)
      const attempts=doc.attempts.filter(a=>a.measurement).map(a=>describe(doc,project,locate(doc,a.measurement.id)))
      const slices=doc.entries.map(({number,transfer,receipt})=>({project,number,sha256:transfer.gcodeSha256,
        receiptSha256:receipt.sha256}))
      return {attempts,slices,manual:doc.attempts.length-attempts.length}
    }
    // Follow the selected revision to the original measurement attachment.
    // Later branches can drop the plate or reuse an ordinal for another job.
    async function source(project,id) {
      let origin=project
      for (let n=0;n<revisionLimit;n++) {
        const doc=await read(origin)
        const {m}=locate(doc,id)
        if (doc.parent===m.base&&doc.at===m.recordedAt)
          return m.priorIndex===null?origin:m.base
        ensure(doc.parent)
        origin=doc.parent
      }
      throw Error('Missing observation origin.')
    }
    // Compare a signed immutable scenario with its authenticated transfer.
    // Re-check each unique set of source, native profile, receipt and G-code
    // assets once per query. Keep no large motion or geometry arrays.
    async function verified(record,checked=new Set()) {
      const {project,id,origin}=record
      const doc=await read(project)
      const row=locate(doc,id)
      const {scenario:s,forecast}=row.m
      const saved=project===origin?doc:await read(origin)
      const matches=saved.entries.filter(e=>e.number===s.number)
      ensure(matches.length===1&&saved.sourceSha256===s.sourceSha256&&
        same(signedScenario(matches[0]),{scenario:s,forecast}))
      const key=JSON.stringify([s.transferSha256,s.nativeSha256,s.receiptSha256,matches[0].receipt.gzipSha256])
      if (!checked.has(key)) {
        const {entry}=await readSavedSlice({project:origin,number:s.number,sha256:s.sha256,
          receiptSha256:s.receiptSha256})
        ensure(same(signedScenario(entry),{scenario:s,forecast}))
        checked.add(key)
      }
      return {doc,...row}
    }
    async function rememberAttempt(input) {
      exact(input,['project','id'])
      const {project,id}=input
      const origin=await source(project,id)
      const {a,m}=await verified({project,id,origin})
      // Inherited rows share their ID. Separate measurement attachments
      // to the same manual attempt on sibling branches may have new IDs.
      const event=await seal(JSON.stringify([m.kind,a.sha256,a.receiptSha256,a.at,
        a.workshop?['device',a.workshop.id]:['manual',a.machine]]))
      const start=physicalStart(a)
      return library.remember({project,id,origin,event},async record=>{
        if (!start) return
        const previous=locate(await read(record.project),record.id)
        ensure(start!==physicalStart(previous.a))
      })
    }
    async function listRecall(input) {
      exact(input,[])
      return library.view(async({rows,limit,version,drafts})=>{
        const items=[],seen=new Map()
        for (const r of rows) {
          try {
            const {project,id}=r.record
            const doc=await read(project),entry=locate(doc,id)
            const item={...ref(r),...describe(doc,project,entry)}
            flagDuplicates(seen,r.record,entry.a,item)
            items.push(item)
          } catch {items.push({...ref(r),damaged:true})}
        }
        return {items,limit,version,draftLimit:drafts>=limit}
      })
    }
    async function readCitation(input) {
      exact(input,['id','revision'])
      const {id,revision}=input
      return library.view(async({rows})=>{
        const row=rows.find(r=>r.id===id&&r.revision===revision)
        ensure(row?.record)
        return detail(row,await verified(row.record))
      })
    }
    async function targetSetup(query) {
      const {device,spool}=query
      async function printer() {
        if (!device) return
        const current=captureMachine(await devices.deviceHistory(device.id))
        ensure(sameRef(device,current))
        return current
      }
      async function roll() {
        if (!spool) return null
        const {records,damaged}=await spools.spoolHistory(spool.id)
        const current=records.at(-1)
        ensure(!damaged&&sameRef(spool,current))
        const {material,lot,archived,diameterMm}=current.spool.catalog
        ensure(!archived)
        return {...spool,material,lot,diameterMm}
      }
      // Two reads of both immutable heads establish a common snapshot.
      // A concurrent edit between the independent reads fails closed.
      const [machine,stock]=await Promise.all([printer(),roll()])
      if (device&&spool) await Promise.all([printer(),roll()])
      query.machine=machine
      query.spool=stock
    }
    async function planFor(slice) {
      const saved=await readSavedSlice(slice)
      const plan=await mappingPlan(slice,saved)
      const material=plan.tools.length===1&&!plan.uncertain&&!plan.problem&&!plan.tools[0].problem?
        plan.tools[0].material:null
      return {scenario:signedScenario(saved.entry).scenario,target:plan.target,material,
        diameterMm:material?plan.tools[0].diameterMm:null}
    }
    async function publish(report,count) {
      const name='kessho-recall-redacted-'+randomUUID()+'.json'
      await publishPrivate(join(directory,name),Buffer.from(JSON.stringify(report,null,2)+'\n'))
      return {name,count}
    }
    // Older libraries may contain a re-entry with another measurement ID.
    // Keep both citations accessible for review. Neither may inflate a
    // comparison or export, and no winner is chosen by directory order.
    async function reviewed(rows) {
      const checked=new Set(),items=[],seen=new Map()
      for (const row of rows) {
        const data=await verified(row.record,checked).catch(()=>null)
        const attempt=data?.a
        const item={row,attempt}
        items.push(item)
        if (attempt) flagDuplicates(seen,row.record,attempt,item)
      }
      return items
    }
    async function compare(input,exporting=false) {
      exact(input,['slice','device','spool','version'])
      validSlice(input.slice)
      if (input.device!==null) validReference(input.device)
      if (input.spool!==null) validReference(input.spool)
      const {slice,device,spool,version}=structuredClone(input)
      const query={device,spool,...await planFor(slice)}
      return library.view(async snapshot=>{
        ensure(version===snapshot.version)
        const items=await reviewed(snapshot.rows)
        await targetSetup(query)
        query.asOf=Date.now()
        const result=recallFindings(items.map(({row,attempt,duplicate})=>attempt&&!duplicate?
          evidenceRow(attempt,query,ref(row)):{...ref(row),scope:'unavailable',duplicate:!!duplicate,matches:[],reasons:[duplicate?
            'Duplicate attempt. Review the citations and remove the repeated link.':
            'Original evidence unavailable. Check the project and its files.']}))
        if (exporting) {
          ensure(result.state!=='incomplete'&&result.rows.length)
          return publish(redactedGuidance(result),result.rows.length)
        }
        return {schema:'kessho.recall-comparison/1',version,slice,target:query.target,device,spool,
          material:query.material,scenario:query.scenario,...result}
      })
    }
    async function exportRecall(input) {
      exact(input,['version'])
      const {version}=input
      return library.view(async snapshot=>{
        ensure(version===snapshot.version&&snapshot.rows.length)
        const attempts=[]
        for (const {row,attempt,duplicate} of await reviewed(snapshot.rows)) {
          ensure(attempt&&!duplicate)
          const {kind,outcome,failurePhase,planned,good,dimensions}=measurementReport(attempt)
          attempts.push({number:row.number,kind,outcome,failurePhase,planned,good,dimensions})
        }
        const report={schema:'kessho.recall-report/1',disclosure:'redacted',attempts}
        return publish(report,attempts.length)
      })
    }
    return {listRecall,recallChoices,rememberAttempt,forgetAttempt:library.forget,readCitation,
      compareRecall:input=>compare(input),exportRecallComparison:input=>compare(input,true),exportRecall}
  }
}
