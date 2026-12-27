// Local Studio inventory. No URL, file path, credentials or remote client.
// A Spoolman copy is a selected, reviewed row of a bounded file response.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {workshopStore} from './workshop-store.mjs'
import {checkCatalog,checkedUsage,emptyCatalog,maxMassMg,noObservation,spoolRevision,spoolmanBytes} from './ui/stock.js'

const check=ok=>{if (!ok) throw Error('Invalid spool data.')}
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
const id=n=>Number.isSafeInteger(n)&&n>0
const utf8=new TextDecoder('utf-8',{fatal:true})
function mg(grams) {
  if (grams==null) return null
  check(Number.isFinite(grams)&&grams>=0&&grams<=maxMassMg/1000)
  const n=Math.round(grams*1000)
  check(!grams||n>0)
  return n
}

const optional=value=>typeof value==='string'&&!value.trim()?null:value??null
function readRow(row,index) {
  check(object(row)&&id(row.id)&&object(row.filament)&&typeof row.archived==='boolean')
  const f=row.filament
  check(id(f.id)&&(f.vendor==null||object(f.vendor)))
  if (row.price!=null) check(Number.isFinite(row.price)&&row.price>=0&&row.price<=999999999&&(!row.price||Math.round(row.price*10000)>0))
  const catalog=checkCatalog({...emptyCatalog(),name:optional(f.name)??'Spoolman #'+row.id,
    material:optional(f.material),hex:optional(f.color_hex),manufacturer:optional(f.vendor?.name),
    location:optional(row.location),lot:optional(row.lot_nr),diameterMm:f.diameter??null,densityGcm3:f.density??null,
    price:row.price==null?null:String(Math.round(row.price*10000)/10000),
    tareMg:mg(row.spool_weight),initialMg:mg(row.initial_weight),archived:row.archived})
  const amountMg=mg(row.remaining_weight)
  // No observation time is guaranteed by the v1 spool response. Registration,
  // last usage and import time are not measurements of the remaining stock.
  const reading={...noObservation(),source:'Spoolman v1'}
  if (amountMg!==null) Object.assign(reading,{basis:'estimated',amountMg,stale:true})
  return {row:index+1,spoolId:row.id,filamentId:f.id,catalog,reading}
}

export function reviewSpoolman(data) {
  try {
    check(typeof data==='string'&&data.length<=4*Math.ceil(spoolmanBytes/3))
    const bytes=Buffer.from(data,'base64')
    check(bytes.length&&bytes.length<=spoolmanBytes&&bytes.toString('base64')===data)
    const source=utf8.decode(bytes)
    const rows=JSON.parse(source)
    check(Array.isArray(rows)&&rows.length>0&&rows.length<=128)
    // Check structure only after the JSON grammar has been validated. Reject
    // ambiguous duplicate members (including escaped names) on every object.
    const stack=[]
    let count=0
    for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[[\]{}]|[\w.+-]+/g)) {
      check(++count<=50000)
      if (token==='{'||token==='[') {
        stack.push(new Set())
        check(stack.length<=16)
      } else if (token==='}'||token===']') stack.pop()
      else if (token.endsWith(':')) {
        const keys=stack.at(-1),key=JSON.parse(token.slice(0,-1))
        check(!keys.has(key))
        keys.add(key)
      }
    }
    const items=rows.map(readRow)
    check(new Set(items.map(r=>r.spoolId)).size===items.length)
    return {sha256:createHash('sha256').update(bytes).digest('hex'),items}
  } catch {throw Error('Choose a valid Spoolman v1 JSON list of up to 128 spools and 512 KiB.')}
}

// An event reference identifies exactly one deduction across the library.
// A repeated request returns the original signed result even after a later
// balance correction or restart. Reusing the key with different evidence fails.
export async function reconcileSpool({id,base,value},ids,read) {
  const usage=value?.type==='consume'?checkedUsage(value):null
  const external=value?.type==='create'&&value.identity
  if (!usage&&!external) return
  check(usage?id!==null:id===null)
  for (const key of ids) {
    const {records,damaged}=await read(key)
    if (external) {
      const identity=records[0]?.spool.identity
      check(records.length&&!(identity?.library===external.library.trim().toLowerCase()&&identity.spoolId===external.spoolId))
    } else {
      // An unreadable event could already have consumed this reference.
      check(!damaged)
      const match=records.find(r=>r.value.type==='consume'&&r.value.eventId===usage.eventId)
      if (match) {
        check(key===id&&records.some(r=>r.revision===base)&&equal(match.value,usage))
        return {...match,replayed:true}
      }
    }
  }
}

export function spoolStore(directory) {
  const store=workshopStore(directory,{name:'spools',schema:'kessho.spool/1',normalize:spoolRevision,reconcile:reconcileSpool})
  async function saveSpool(input) {
    // Only importSpoolman can claim file provenance.
    check(input?.value?.identity?.sha256==null)
    return store.append(input)
  }
  async function importSpoolman(input) {
    check(object(input)&&Object.keys(input).length===5&&
      ['data','sha256','row','library','currency'].every(k=>Object.hasOwn(input,k)))
    const {data,sha256,row,library,currency}=input
    const result=reviewSpoolman(data)
    check(result.sha256===sha256&&id(row)&&row<=result.items.length)
    const {catalog,reading,spoolId,filamentId}=result.items[row-1]
    return store.append({id:null,base:null,value:{type:'create',catalog:{...catalog,currency},reading,
      identity:{library,spoolId,filamentId,sha256,row}}})
  }
  return {listSpools:store.list,spoolHistory:store.read,saveSpool,reviewSpoolman,importSpoolman}
}
