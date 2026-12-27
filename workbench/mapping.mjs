// Host-owned proof of which native receipt and physical records were reviewed.
// No mapping operation edits a printer, spool, reservation or project.
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {savedColour} from './bridge.mjs'
import {workshopStore} from './workshop-store.mjs'
import {feeds} from './ui/devices.js'
import {assessMapping,check,exact,sameRef,sameSlice,validChoices,validReference,validSlice} from './ui/mapping.js'

const matches=(v,slice,device)=>sameSlice(v.slice,slice)&&v.device.id===device.id
const label=value=>typeof value==='string'&&value.length<=96&&
  !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value)?value:null
const feedKey=slot=>/^(external|tray-([1-9]|1[0-6]))$/.test(slot)?slot:
  /^A[1-4]$/.test(slot)?'tray-'+slot[1]:null

function demand(job,tool,single) {
  // Use the accepted native estimates as-is. Never apportion a plate total or
  // add a firmware length request to explicit advance. Round upward to mg.
  if (single&&job.changes_known&&Number.isSafeInteger(job.declared_micro_g)&&job.declared_micro_g>=0)
    return {basis:'declared',demandMg:Math.ceil(job.declared_micro_g/1000)}
  const mg=Math.ceil(tool.estimated_g*1000)
  if (job.advances_known&&tool.debt_known&&Number.isFinite(tool.estimated_g)&&
      Number.isSafeInteger(mg)&&mg>=0&&mg<=Number.MAX_SAFE_INTEGER-100000000)
    return {basis:'advance',demandMg:mg}
  return {basis:'unknown',demandMg:null}
}

export async function mappingPlan(slice,{entry,model,target,job,gcode}) {
  const {adapter,handoff,sourceSha256,posedSha256}=entry.transfer
  const plan={slice,model,target:target.label,printer:target.printer,nozzleMm:adapter.settings.nozzleDiameter??null,
    sourceSha256,posedSha256,state:job.state,uncertain:!job.changes_known,tools:[]}
  if (target.printer==='p1s'||job.marked_e) return {...plan,problem:
    'AMS channel history is unknown. Neither the slicer total nor marked extrusion identifies a tool or tray.'}
  if (!job.tools.length) return {...plan,problem:'The receipt does not establish a logical tool.'}
  const colour=target.printer==='cc2'?await savedColour(gcode,job):null
  const indexed=colour?.schema==='kessho-colour/1'&&colour.profile==='cc2'
  if (target.printer==='cc2'&&!indexed) plan.problem='Native assignment details could not be matched to this receipt.'
  const assignments=indexed?colour.notes.assignments:[]
  check(job.tools.length<=32&&new Set(job.tools.map(t=>t.id)).size===job.tools.length)
  const single=job.tools.length===1
  const parts=handoff?.parts??[]
  if (handoff) {
    check(handoff.schema==='kessho.paint/1'&&handoff.target===target.id&&handoff.sourceSha256===sourceSha256&&
      handoff.posedSha256===posedSha256&&Array.isArray(parts)&&parts.length===2)
    if (parts.some(p=>!job.tools.some(t=>t.id===p.logical)))
      plan.problem='The receipt does not establish every painted tool. Check the original transfer.'
  }
  plan.tools=job.tools.toSorted((a,b)=>a.id-b.id).map(t=>{
    check(Number.isInteger(t.id)&&t.id>=0&&t.id<=31)
    const tool=t.id
    const channel=indexed?colour.channels.find(c=>c.tool===tool):null
    const notes=assignments.filter(a=>a.tool===tool)
    const names=parts.filter(p=>p.logical===tool).map(p=>({
      name:label(String(p.source))??'Volume',source:label(p.colour),assigned:label(p.assigned),triangles:p.triangles}))
    const declared=label(channel?.colour?.value)
    const assigned=names[0]?.assigned
    const slot=channel?.slot??null
    const requested=feedKey(slot?.value)
    const events=job.selections.filter(e=>e.target===tool&&e.source==='M6211')
    const conflicts=assigned&&declared&&assigned.toUpperCase()!==declared.toUpperCase()
    const material=label(channel?.material?.value)??(single||handoff?label(adapter.settings.filamentType):null)
    const preset=label(adapter.settings.filamentType)
    return {tool,parts:names,labels:notes.filter(a=>a.kind!=='SLOT'),
      material,materialLine:channel?.material?.line??null,colour:assigned??declared,declared,
      diameterMm:t.diameter_mm??(single?adapter.settings.filamentDiameter??null:null),
      requested,slot,slotProblem:!!(indexed&&colour.notes.gap_line||!requested&&notes.some(a=>a.kind==='SLOT')),
      firstRequest:events[0]?.line??null,requestCount:events.length,...demand(job,t,single),
      problem:conflicts?'Assigned and declared colours disagree. Check the painted transfer.':
        single&&preset&&material&&material.toUpperCase()!==preset.toUpperCase()?'Slicer setup and declared material disagree.':
        !single&&!names.length&&!notes.some(a=>a.kind!=='SLOT')?'Part assignment unknown. Review the logical tool only.':null}
  })
  return plan
}

function normalize(value,prior) {
  exact(value,['slice','device','marginMg','rows','state','acknowledged','quantities'])
  validSlice(value.slice)
  validReference(value.device)
  validChoices(value)
  if (prior) check(matches(prior.value,value.slice,value.device))
  check(['matched','review','conflict'].includes(value.state)&&value.acknowledged===(value.state!=='matched'))
  check(Array.isArray(value.quantities)&&value.quantities.length===value.rows.length)
  for (const pair of value.quantities)
    check(Array.isArray(pair)&&pair.length===2&&pair.every(mg=>mg===null||Number.isSafeInteger(mg)&&mg>=0))
  return {value}
}

function currentInputs(draft,devices,library) {
  const device=devices.items.find(item=>item.id===draft.device.id)?.latest
  check(sameRef(device,draft.device),'Printer changed. Reload the current revision.')
  const positions=feeds(device)
  for (const row of draft.rows) {
    check(!row.feed||positions.some(feed=>feed.key===row.feed))
    check(!row.spool||sameRef(row.spool,library.items.find(s=>s.id===row.spool.id)?.latest),
      'Spool changed. Reload inventory and choose again.')
  }
  return device
}

// Re-evaluate any signed decision with the latest records for fit/eligibility
// consumers. Acknowledging a conflict never promotes this result to matched.
export function mappingStatus(plan,device,library,record,previous,now=Date.now()) {
  if (!record) return {state:'unknown',requiresAcknowledgement:true,rows:[]}
  return assessMapping(plan,device,library,record.value,{now,previous:previous?.value,confirmedAt:record.at})
}

const collection=(directory,reconcile)=>workshopStore(directory,{name:'mappings',schema:'kessho.mapping/1',normalize,reconcile})

// One read of each authenticated history. Keep every printer in the same
// comparison on the same revision of stock, holds and physical assignments.
export function mappingSnapshot(directory,devices,spools) {
  return collection(directory).withSnapshot(async(mappings,token)=>{
    const [printers,library]=await Promise.all([devices.listDevices(token),spools.listSpools(token)])
    return {mappings,printers,library}
  })
}

// Host-only lookup for consumers that must not disturb the editor's review.
// Earlier revisions are available only for the same physical device and slice.
export async function mappingHistory(directory,slice,device) {
  validSlice(slice)
  validReference(device)
  const store=collection(directory)
  const records=await store.list()
  const linked=records.items.filter(i=>i.latest&&matches(i.latest.value,slice,device))
  check(linked.length<=1)
  const history=linked.length?await store.read(linked[0].id):{records:[],damaged:false}
  check(!history.damaged)
  const prior=history.records.at(-1)
  const blocked=records.full||records.items.some(i=>i.damaged)||
    (prior?prior.sequence>=records.maxVersions:!records.canAdd)
  return {history:history.records,blocked}
}

export function mappingReader(directory,devices,spools) {
  return ({savedSlices,readSavedSlice})=>{
    const verified=new WeakMap()
    async function reconcile({id,value},ids,read,token) {
      const context=verified.get(value)
      check(context)
      // All three collections share this exclusive directory lock. A second
      // window cannot change a hold or replace a feed between check and append.
      for (const key of ids) {
        const history=await read(key)
        check(!history.damaged)
        if (matches(history.records.at(-1).value,value.slice,value.device)) check(id===key)
      }
      const [printers,library]=await Promise.all([devices.listDevices(token),spools.listSpools(token)])
      const device=currentInputs(value,printers,library)
      const result=assessMapping(context.plan,device,library,value,{previous:context.prior?.value})
      check(equal(result,context.result))
    }
    const store=collection(directory,reconcile)
    let active,pending,busy=false
    async function openMapping(input) {
      active=pending=null
      exact(input,['slice','device'])
      validSlice(input.slice)
      validReference(input.device)
      const {slice,device:ref}=structuredClone(input)
      const plan=await mappingPlan(slice,await readSavedSlice(slice))
      const [printers,library,{history,blocked}]=await Promise.all([
        devices.listDevices(),spools.listSpools(),mappingHistory(directory,slice,ref)])
      const device=currentInputs({device:ref,rows:[]},printers,library)
      const prior=history.at(-1)
      const token=randomUUID()
      active={token,plan,ref,prior,blocked}
      return structuredClone({token,plan,device,library,blocked,history,
        status:mappingStatus(plan,device,library,prior,history.at(-2))})
    }
    async function reviewMapping(input) {
      pending=null
      exact(input,['token','marginMg','rows'])
      check(active&&!active.blocked&&active.token===input.token)
      const {plan,ref,prior}=active
      const draft=structuredClone({slice:plan.slice,device:ref,marginMg:input.marginMg,rows:input.rows})
      validChoices(draft)
      const [printers,library]=await Promise.all([devices.listDevices(),spools.listSpools()])
      const device=currentInputs(draft,printers,library)
      const result=assessMapping(plan,device,library,draft,{previous:prior?.value})
      const review=randomUUID()
      pending={review,draft,result,plan,prior}
      return {review,result:structuredClone(result)}
    }
    async function saveMapping(input) {
      exact(input,['review','acknowledged'])
      check(pending&&pending.review===input.review&&input.acknowledged===pending.result.requiresAcknowledgement,
        'Review the findings and acknowledge unresolved checks before saving.')
      const approved=pending
      active=pending=null
      const {draft,prior,result}=approved
      // Re-read the signed manifest, pose, slice and exact receipt immediately
      // before publication. The browser cannot submit a replacement summary.
      await readSavedSlice(draft.slice)
      const value={...draft,state:result.state,acknowledged:input.acknowledged,
        quantities:result.rows.map(r=>[r.requiredMg,r.availableMg])}
      verified.set(value,approved)
      return store.append({id:prior?.id??null,base:prior?.revision??null,value})
    }
    const run=fn=>async input=>{
      check(!busy,'A mapping review is already in progress.')
      busy=true
      try {return await fn(input)} finally {busy=false}
    }
    return {mappingSlices:savedSlices,openMapping:run(openMapping),reviewMapping:run(reviewMapping),
      saveMapping:run(saveMapping)}
  }
}
