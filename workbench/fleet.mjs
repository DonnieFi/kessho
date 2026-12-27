// Workshop planning is a projection of a verified project plus a current
// snapshot. No file link, chosen printer, clock, price or stock from the page.
import {mappingPlan,mappingSnapshot,mappingStatus} from './mapping.mjs'
import {batchStock,footprint,materialBudget,repeated,screenFit} from './printer-fit.mjs'
import {availability,modelName} from './ui/devices.js'
import {check,exact,feedReviewMs,reference,sameRef,sameSlice,validSlice} from './ui/mapping.js'
import {grams,stock} from './ui/stock.js'

const recent=(at,now)=>Number.isFinite(Date.parse(at))&&now>=Date.parse(at)&&now-Date.parse(at)<feedReviewMs
const count=n=>Number.isSafeInteger(n)&&n>0&&n<=1000
const find=(collection,id)=>collection.items.find(item=>item.id===id)?.latest
const observation=(record,key,now)=>({value:record.value[key],at:record.entered[key],
  current:record.value[key]!==null&&recent(record.entered[key],now)})
const handoff='file-export-only'

// One physical spool can be loaded at only one position, and vice versa.
// Matching confirmations on different plans do not reserve material.
function loadChecks({printers,mappings,library},now) {
  const positions=new Map(),spools=new Map()
  const add=(index,k,v)=>{
    if (!index.has(k)) index.set(k,new Set())
    index.get(k).add(v)
  }
  for (const {latest:m} of mappings.items) {
    if (!m||!recent(m.at,now)) continue
    const {device,rows}=m.value
    if (!sameRef(device,find(printers,device.id))) continue
    for (const {confirmed,feed,spool} of rows) {
      if (!confirmed||!sameRef(spool,find(library,spool.id))) continue
      const place=device.id+'/'+feed
      add(positions,place,spool.id)
      add(spools,spool.id,place)
    }
  }
  return (id,{feed,spool})=>positions.get(id+'/'+feed)?.size>1||spools.get(spool?.id)?.size>1
}

function inspectTool({library,now,plates,contested},device,record,need,i,status) {
  const row=record.value.rows[i],line=status.rows[i]
  const current=row.spool&&find(library,row.spool.id)
  const linked=sameRef(current,row.spool)
  const catalog=linked?current.spool.catalog:null
  const changed=current&&!linked
  const warnings=[...line.warnings],conflicts=[...line.conflicts]
  const disputed=contested(device.id,row)
  if (disputed) warnings.push('Competing load confirmations. Recheck this spool and feed across saved mappings.')
  const requiredMg=repeated(line.requiredMg,plates)
  if (requiredMg===null) warnings.push('Batch demand unavailable.')
  // Show newer holds as a reason to revisit a changed link. A newer
  // revision never supplies planning stock or price for an old assignment.
  const balance=changed?stock(current,now):line.stock
  const bound=linked&&sameRef(device,record.value.device)&&row.confirmed&&recent(record.at,now)&&
    !disputed&&line.availableMg!==null
  const batch=batchStock(bound?balance:null,requiredMg)
  const competing=batchStock(balance,requiredMg).competing
  if (competing) warnings.push('Competing material reservations. Review the active holds on this spool.')
  if (batch.headroomMg!==null&&batch.headroomMg<0&&plates>1)
    conflicts.push('Batch falls short by '+grams(-batch.headroomMg)+' after holds, uncertainty and margin.')
  const quote=bound&&line.state!=='conflict'?{demandMg:need.demandMg,initialMg:catalog.initialMg,
    price:catalog.price,currency:catalog.currency}:null
  return {tool:need.tool,feed:row.feed,spool:row.spool,name:catalog?.name??null,confirmed:row.confirmed,
    stock:line.stock,newerHolds:changed?{revision:current.revision,reservedMg:balance.reservedMg}:null,
    ...batch,competing,quote,conflicts,warnings}
}

function assignments(ctx,device) {
  const {plan,library,mappings,now}=ctx
  const records=mappings.items.filter(({latest:m})=>m&&sameSlice(m.value.slice,plan.slice)&&
    m.value.device.id===device.id)
  const warnings=[],conflicts=[]
  if (mappings.items.some(m=>m.damaged)) warnings.push('Damaged mapping history. Restore it before relying on assignments.')
  const m=records[0]?.latest
  if (records.length!==1||m.value.rows.length!==plan.tools.length||
      m.value.rows.some((r,i)=>r.tool!==plan.tools[i].tool)) {
    warnings.push(records.length?'Cannot identify one matching tool assignment.':
      'No mapping for this exact slice and printer. Review the load in Map filament.')
    return {mapping:null,rows:[],warnings,conflicts,cost:materialBudget([])}
  }
  const status=mappingStatus(plan,device,library,m,records[0].previous,now)
  warnings.push(...status.warnings)
  conflicts.push(...status.conflicts)
  if (m.value.state!=='matched')
    warnings.push('Saved mapping has unresolved checks. Review the assignments again.')
  if (status.rows.some((row,i)=>row.requiredMg!==m.value.quantities[i][0]))
    warnings.push('Demand differs from the saved review. Check the mapping again.')
  const rows=plan.tools.map((need,i)=>inspectTool(ctx,device,m,need,i,status))
  const cost=materialBudget(rows.map(r=>r.quote),ctx.plates,ctx.unitsPerPlate)
  const mapping={...reference(m),sequence:m.sequence,at:m.at,device:m.value.device,
    state:m.value.state,marginMg:m.value.marginMg}
  return {mapping,rows,warnings,conflicts,cost}
}

function candidate(item,ctx) {
  const {plan,now,shape}=ctx
  const device=item.latest
  if (!device) return {id:item.id,state:'unverified',damaged:true,handoff,
    warnings:['Damaged printer record. Check the Workshop backup.'],conflicts:[]}
  const {value:v}=device
  const status=observation(device,'availability',now),connection=observation(device,'connection',now)
  const fit=screenFit(shape,v)
  const {mapping,rows,cost,conflicts,warnings}=assignments(ctx,device)
  conflicts.push(...fit.conflicts)
  warnings.push(...fit.warnings)
  if (v.model==='other') warnings.push('Unrecognized printer model. Verify the target.')
  else if (v.model!==plan.printer) conflicts.push('Printer model differs from the saved target.')
  if (!v.nozzleMm||!plan.nozzleMm) warnings.push('Nozzle match unknown.')
  else if (v.nozzleMm!==plan.nozzleMm) conflicts.push('Printer nozzle differs from the saved setup.')
  if (!status.value) warnings.push('Availability unknown. Check this printer.')
  else if (!status.current) warnings.push('Availability is stale or future-dated. Confirm the current state.')
  else if (status.value!=='available') conflicts.push('Printer marked '+availability[status.value].toLowerCase()+'.')
  if (Date.parse(device.at)>now) warnings.push('Printer revision is future-dated.')
  if (plan.problem) warnings.push(plan.problem)
  if (plan.uncertain) warnings.push('Logical tool history is incomplete. Other demand may be missing.')
  const blocked=conflicts.length||rows.some(row=>row.conflicts.length)
  const review=warnings.length||!rows.length||rows.some(row=>row.warnings.length||row.headroomMg===null)
  return {...reference(device),sequence:device.sequence,name:v.name,model:modelName(v),nozzleMm:v.nozzleMm,
    state:blocked?'incompatible':review?'unverified':'eligible',status,connection,handoff,fit,mapping,rows,cost,
    conflicts:[...new Set(conflicts)],warnings:[...new Set(warnings)]}
}

export function fleetReader(directory,devices,spools) {
  return ({readSavedSlice})=>({
    async checkFleet(input) {
      exact(input,['slice','plates','unitsPerPlate'])
      validSlice(input.slice)
      const {slice,plates,unitsPerPlate}=structuredClone(input)
      check(count(plates)&&count(unitsPerPlate),'Use 1 to 1,000 plates and units per plate.')
      const saved=await readSavedSlice(slice)
      const plan=await mappingPlan(slice,saved)
      const shape=footprint(saved.entry.transfer,plan.printer)
      const seconds=repeated(saved.job.declared_s,1)
      const snapshot=await mappingSnapshot(directory,devices,spools)
      const now=Date.now()
      const ctx={...snapshot,shape,plan,plates,unitsPerPlate,now,contested:loadChecks(snapshot,now)}
      const printers=snapshot.printers.items.map(item=>candidate(item,ctx))
        .sort((a,b)=>(a.name??'').localeCompare(b.name??'')||a.id.localeCompare(b.id))
      return {schema:'kessho.printer-fit/1',at:new Date(now).toISOString(),slice,
        sourceSha256:plan.sourceSha256,posedSha256:plan.posedSha256,model:plan.model,
        target:plan.target,nozzleMm:plan.nozzleMm,state:plan.state,shape,plates,unitsPerPlate,
        seconds,batchSeconds:repeated(seconds,plates),printers,
        tools:plan.tools.map(({tool,demandMg,material,basis,colour})=>({tool,demandMg,material,basis,colour}))}
    }
  })
}
