// A shelf belongs to one Studio window. Only signed project revisions persist
// it. A browser handle names private bytes, never a file path or a command.
import {createHash,randomUUID} from 'node:crypto'
import {constants,readFileSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {targets} from './external.mjs'
import {checkedPlan,settings,setupIssue} from './ui/plan.js'
import {difference,kinds,parseObject,requireProfile as check,resolveProfiles,review} from './preset-data.mjs'

const MiB=1024**2
export const profileLimit=6*MiB
const installed=fileURLToPath(new URL('../.local/slicers/',import.meta.url))
const pins=new Map(readFileSync(new URL('../tools/slicer-presets.sha256',import.meta.url),'utf8')
  .trim().split('\n').map(line=>line.split('  ').reverse()))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const decode=value=>{
  check(typeof value==='string'&&value.length>0&&value.length<=profileLimit)
  const bytes=Buffer.from(value,'base64')
  check(bytes.toString('base64')===value)
  return bytes
}
function targetOf(id) {
  const t=targets.find(t=>t.id===id)
  check(t)
  return t
}
async function read(path,max) {
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const info=await file.stat()
    check(info.isFile()&&info.size>0&&info.size<=max)
    const bytes=Buffer.alloc(info.size)
    check((await file.read(bytes)).bytesRead===bytes.length)
    return bytes
  } finally {await file.close()}
}

// Previously installed packs contain the resolved triplet and ancestor hashes.
// New installs also retain the original files. Do not infer missing ancestry.
export async function stockProfile(id,root=installed) {
  targetOf(id)
  const raw=await read(join(root,id+'.json'),MiB)
  check(hash(raw)===pins.get(id))
  let originals
  try {originals=parseObject(await read(join(root,id+'.native'),2*MiB))}
  catch(e) {if (e.code!=='ENOENT') throw e}
  return {raw:raw.toString('base64'),sha256:pins.get(id),originals}
}
function stockData(stock) {
  // Authenticated history may predate the installed pin. Check its own bytes
  // here and gate activation against the current pin separately.
  const raw=decode(stock.raw)
  check(hash(raw)===stock.sha256)
  const resolved=parseObject(raw)
  if (!stock.originals) return {profiles:resolved,missing:false}
  const paths=Object.keys(resolved.sources).filter(path=>path.includes('/'))
  check(paths.length===Object.keys(stock.originals).length)
  return resolveProfiles(paths.map(path=>{
    const bytes=decode(stock.originals[path])
    check(hash(bytes)===resolved.sources[path])
    return {kind:path.split('/')[1],bytes}
  }),resolved)
}

function overlays(plan,t) {
  const p=checkedPlan(plan)
  check(!setupIssue(p,t))
  return {layer_height:String(p.layer),initial_layer_print_height:String(t.firstLayerMm),
    sparse_infill_density:p.infill+'%',enable_support:String(+p.support),enable_arc_fitting:'0',
    curr_bed_type:t.bedType}
}

function imported(files) {
  check(Array.isArray(files)&&files.length>=3&&files.length<=64)
  let total=0
  return resolveProfiles(files.map(value=>{
    const bytes=decode(value)
    check((total+=bytes.length)<=MiB)
    return {bytes}
  }))
}

// 'sent' is present only for a verified slice. Before slicing we can show
// intended overlays but cannot claim these were the settings a slicer used.
export function inspectProfile(doc) {
  const t=targetOf(doc.target)
  const input=doc.files?imported(doc.files):stockData(doc.stock)
  const {profiles}=input
  const summary=review(input,t,doc.overrides)
  const merged={...profiles,process:{...profiles.process,...doc.overrides}}
  let actual
  if (doc.sent) {
    for (const kind of kinds) check(equal(parseObject(decode(doc.sent[kind])),merged[kind]))
    actual=parseObject(decode(doc.sent.effective))
    check(equal(actual.post_process,[]))
    for (const key of ['layer_height','sparse_infill_density','enable_support'])
      check(actual[key]===doc.overrides[key])
  }
  return {profiles,inherited:input.inherited,merged,effective:actual,summary:{...summary,target:t.id,version:doc.version,imported:!!doc.files,
    historical:doc.version!==t.version||!!doc.stock&&doc.stock.sha256!==pins.get(t.id),
    sliced:!!doc.sent,at:doc.at,id:doc.id,restored:doc.restored}}
}

function encode(doc) {
  const data=Buffer.from(JSON.stringify(doc))
  check(data.length<=profileLimit)
  return data
}
// Reverify exact private bytes against the accompanying transfer. Old
// signed revisions may carry a different pin. Preserve that distinction.
export function verifiedInputs(doc,adapter,plan) {
  const target=targetOf(doc.target)
  check(doc.stock&&!doc.files&&doc.sent&&doc.target===adapter.target&&doc.version===adapter.slicer.version&&
    adapter.slicer.name===target.slicerName&&doc.stock.sha256===adapter.preset.sha256&&
    equal(doc.overrides,adapter.preset.overrides)&&equal(doc.overrides,overlays(plan,target)))
  for (const kind of [...kinds,'effective']) {
    const identity=kind==='effective'?adapter.effective:adapter.preset.inputs[kind]
    const bytes=decode(doc.sent[kind])
    check(bytes.length===identity.bytes&&hash(bytes)===identity.sha256)
  }
  const result=inspectProfile(doc)
  check(result.summary.compatible&&!result.summary.missing)
  return result
}
export async function sliceProfile(t,plan,adapter,native) {
  const stock=await stockProfile(t.id)
  const overrides=overlays(plan,t)
  check(adapter.preset.sha256===pins.get(t.id)&&equal(overrides,adapter.preset.overrides))
  const sent=Object.fromEntries([...kinds,'effective'].map(k=>[k,native[k].toString('base64')]))
  const doc={target:t.id,version:t.version,stock,overrides,sent}
  verifiedInputs(doc,adapter,plan)
  return encode(doc)
}

export function presetLibrary(allowed,lookup) {
  let shelf=new Map(),busy=false
  const known=id=>{
    const item=shelf.get(id)
    check(item)
    return item
  }
  const select=ids=>{
    check(Array.isArray(ids)&&ids.length<=64&&new Set(ids).size===ids.length)
    return ids.map(known)
  }
  function entry(data) {
    const doc=parseObject(data)
    const {summary}=inspectProfile(doc)
    check(doc.schema==='kessho.preset/1'&&typeof doc.id==='string')
    return {data,summary}
  }
  function replace(records) {
    check(records.length<=64&&records.reduce((sum,r)=>sum+r.data.length,0)<=32*MiB)
    const next=new Map(records.map(r=>[r.summary.id,r]))
    check(next.size===records.length)
    shelf=next
    return records.map(r=>structuredClone(r.summary))
  }
  async function capture(input) {
    const t=targetOf(input.target)
    check(allowed.includes(t))
    let value
    if (input.restore) {
      const old=known(input.restore)
      check(old.summary.target===t.id&&old.summary.version===t.version)
      value=parseObject(old.data)
      if (!value.files) {
        const stock=await stockProfile(t.id)
        stockData(stock)
        check(stock.raw===value.stock.raw)
      }
      value.restored=input.restore
    } else if (input.files) {
      imported(input.files)
      value={files:input.files}
    } else if (input.link) {
      const item=lookup(input.link)
      check(item?.native&&item.transfer.adapter.target===t.id&&equal(item.transfer.plan,checkedPlan(input.plan)))
      value=parseObject(item.native)
      check(value.target===t.id&&value.version===t.version&&value.sent)
    } else {
      value={stock:await stockProfile(t.id),overrides:overlays(input.plan,t)}
    }
    return entry(encode({...value,schema:'kessho.preset/1',id:randomUUID(),target:t.id,
      version:t.version,at:new Date().toISOString()}))
  }
  async function capturePresets({keep,add}) {
    check(!busy)
    busy=true
    try {
      const records=select(keep)
      check(Array.isArray(add)&&add.length>=1&&add.length<=2)
      for (const input of add) records.push(await capture(input))
      // All additions publish together. Failed batches keep the old shelf.
      return replace(records)
    } catch {throw Error('Preset unavailable. Check profile files, installed versions and limits.')}
    finally {busy=false}
  }
  function comparePresets({a,b}) {
    const inspect=id=>inspectProfile(parseObject(known(id).data)).merged
    return difference(inspect(a),inspect(b))
  }
  function edition(id,target) {
    if (id==null) return null
    const {summary}=known(id)
    check(!summary.imported&&!summary.historical&&summary.target===target&&summary.compatible&&!summary.missing)
    return id
  }
  function reviewed(id) {
    const {summary:s}=known(id)
    check(s.compatible&&!s.missing&&Object.values(s.options).every(value=>value!==null))
    return encode({schema:'kessho.preferences/1',target:s.target,version:s.version,settings:settings(s.options)})
  }
  async function save(ids,store) {
    const refs=[]
    for (const {data} of select(ids)) {
      const id=hash(data)
      await store(id,data,profileLimit)
      refs.push(id)
    }
    return refs
  }
  async function load(refs,asset) {
    check(!busy&&Array.isArray(refs)&&refs.length<=64)
    const records=[]
    let size=0
    for (const ref of refs) {
      const data=await asset(ref,profileLimit)
      check((size+=data.length)<=32*MiB)
      records.push(entry(data))
    }
    return replace(records)
  }
  return {capturePresets,comparePresets,save,load,edition,reviewed}
}
