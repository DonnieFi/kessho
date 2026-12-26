// Append-only Studio history. The page supplies no paths, transfers, receipts
// or output bytes. Reopening never repopulates live export authority.
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {constants,openSync,closeSync,unlinkSync,writeFileSync,readSync} from 'node:fs'
import {lstat,mkdir,open,opendir,link,unlink} from 'node:fs/promises'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {checkedPlan,same,historyLimit,revisionLimit} from './ui/plan.js'
import {targets,ender} from './external.mjs'
import {exportBytes} from './ui/limits.js'
import {receiptLimit as wireLimit} from './bridge.mjs'

const MiB=1024**2
const registry=[ender,...targets]
const installed=fileURLToPath(new URL('../.local/slicers/',import.meta.url))
const hash=data=>createHash('sha256').update(data).digest('hex')
const check=ok=>{if (!ok) throw Error('Invalid or incomplete Studio revision.')}
const identifier=id=>{check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id));return id}
function label(value,max=48) {
  check(typeof value==='string'&&value.trim()&&value.length<=max&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value))
  return value.trim()
}
function target(id) {
  const t=registry.find(t=>t.id===id)
  check(t)
  return t
}
function list(items,max,fn) {
  check(Array.isArray(items)&&items.length<=max)
  return Array.from(items,fn)
}
function failure({at,plan,targets,message}) {
  check(targets?.length)
  return {at:label(at,32),plan:checkedPlan(plan),targets:list(targets,2,id=>target(id).id),message:label(message,180)}
}
function attempt({at,sha256,receiptSha256,outcome,machine,firmware,nozzle,spools,note}) {
  check(['Completed','Failed','Aborted'].includes(outcome))
  return {at:label(at,32),sha256:identifier(sha256),receiptSha256:identifier(receiptSha256),outcome,
    machine:label(machine,80),firmware:label(firmware,80),nozzle:label(nozzle,80),spools:label(spools,120),note:label(note,400)}
}

// Account for incompressible output plus gzip overhead at the native wire
// limit. Keep small receipts in RAM. Large ones use a private, immediately
// unlinked file until the last referencing transfer leaves this window.
const packedLimit=wireLimit+Math.ceil(wireLimit/100)+1024
export function captureReceipt(json) {
  check(Buffer.byteLength(json)<=wireLimit)
  const packed=gzipSync(json,{level:1})
  check(packed.length<=packedLimit)
  const identity={sha256:hash(json),gzipSha256:hash(packed)}
  if (packed.length<=4*MiB) return {...identity,packed}
  const path=join(tmpdir(),'kessho-'+randomUUID())
  let fd=openSync(path,'wx+',0o600)
  try {
    unlinkSync(path)
    writeFileSync(fd,packed)
  } catch(e) {closeSync(fd);throw e}
  const size=packed.length
  return {...identity,close(){if (fd!==null) {closeSync(fd);fd=null}},
    *chunks(){
      let offset=0
      while (offset<size) {
        const chunk=Buffer.allocUnsafe(Math.min(MiB,size-offset))
        const n=readSync(fd,chunk,0,chunk.length,offset)
        check(n)
        offset+=n
        yield chunk.subarray(0,n)
      }
    }}
}

export function compatible({adapter,plan,posedSha256},t,build,preset) {
  const {slicer,settings:s}=adapter
  if (slicer.sha256!==build || slicer.name!==t.slicerName || slicer.version!==t.version ||
      adapter.preset.sha256!==preset || adapter.input.sha256!==posedSha256 ||
      s.nozzleDiameter!==t.nozzleMm || s.filamentType!==t.material || s.firstLayerHeight!==t.firstLayerMm ||
      s.layerHeight!==plan.layer || s.infillPercent!==plan.infill || s.support!==plan.support) return false
  if (t.id===ender.id) return !adapter.target && !adapter.preset.overrides
  const o=adapter.preset.overrides
  return adapter.target===t.id && o && Object.keys(o).length===6 &&
    o.layer_height===String(plan.layer) && o.initial_layer_print_height===String(t.firstLayerMm) &&
    o.sparse_infill_density===plan.infill+'%' && o.enable_support===String(+plan.support) &&
    o.enable_arc_fitting==='0' && o.curr_bed_type===t.bedType
}

async function regular(path,max,read) {
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const info=await f.stat()
    check(info.isFile()&&info.size>0&&info.size<=max)
    return await read(f,info)
  } finally {await f.close()}
}
// link() is the no-replace commit point. A crash just before unlink()
// can leave exactly one extra name for this inode. Accept only the matching
// private publication temporary file, never arbitrary hard links.
async function privateFile(path,info) {
  check(info.uid===process.getuid()&&!(info.mode&0o077))
  if (info.nlink===1) return
  check(info.nlink===2)
  const prefix=basename(path)+'.'
  for await (const entry of await opendir(dirname(path))) {
    if (!entry.name.startsWith(prefix)||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(entry.name.slice(prefix.length))) continue
    const alias=await lstat(join(dirname(path),entry.name))
    if (alias.dev===info.dev&&alias.ino===info.ino) return
  }
  // The publisher may have finished during the scan.
  const current=await lstat(path)
  check(current.dev===info.dev&&current.ino===info.ino&&current.nlink===1)
}
function bytes(path,max) {
  return regular(path,max,async(f,info)=>{
    await privateFile(path,info)
    const {size}=info
    const b=Buffer.alloc(size)
    let offset=0
    while (offset<size) {
      const {bytesRead}=await f.read(b,offset,size-offset)
      check(bytesRead)
      offset+=bytesRead
    }
    return b
  })
}
async function fingerprint(path,max,privateOnly=false) {
  try {
    return await regular(path,max,async(f,info)=>{
      if (privateOnly) await privateFile(path,info)
      const {size}=info
      const h=createHash('sha256')
      for await (const chunk of f.createReadStream({end:size-1,autoClose:false})) h.update(chunk)
      return h.digest('hex')
    })
  } catch {return null}
}
function installation(preset) {
  const cache=new Map()
  function pin(path,max) {
    if (!cache.has(path)) cache.set(path,fingerprint(path,max))
    return cache.get(path)
  }
  return async (transfer,t)=>{
    const {slicer,preset:stock}=transfer.adapter
    // A known profile mismatch is already historical. Avoid reading an
    // entire AppImage when its fingerprint cannot change that conclusion.
    if (!compatible(transfer,t,slicer.sha256,stock.sha256)) return false
    const prusa=t===ender
    const image=prusa?'/usr/bin/prusa-slicer':join(installed,t.slicer+'.AppImage')
    const profile=prusa?preset:join(installed,t.id+'.json')
    return stock.sha256===await pin(profile,MiB)&&slicer.sha256===await pin(image,256*MiB)
  }
}

// Publish only complete files. A crash before publishing the manifest can
// leave an unreferenced asset, never a partially updated earlier revision.
async function publish(path,data) {
  const tmp=path+'.'+randomUUID()
  const file=await open(tmp,'wx',0o600)
  try {
    try {await file.writeFile(data)}
    finally {await file.close()}
    await link(tmp,path)
  } finally {await unlink(tmp)}
}
export function projectStore(directory,{transfers,materialize,preset,archived=new Map()}) {
  const root=join(directory,'.kessho-projects')
  const keyPath=join(directory,'.kessho-project-key')
  let busy=false
  async function key(create=false) {
    const stat=await lstat(root)
    check(stat.isDirectory()&&stat.uid===process.getuid()&&!(stat.mode&0o077))
    let secret
    try {secret=await bytes(keyPath,32)}
    catch(e) {
      if (e.code!=='ENOENT') throw e
      // An interrupted first save may have created only the directory.
      // Never create a replacement key for an existing library.
      const dir=await opendir(root)
      try {check(await dir.read()===null)}
      finally {await dir.close()}
      if (!create) return null
      try {await publish(keyPath,randomBytes(32))}
      catch(e) {if (e.code!=='EEXIST') throw e}
      secret=await bytes(keyPath,32)
    }
    check(secret.length===32)
    return data=>createHmac('sha256',secret).update(data).digest('hex')
  }
  async function read(id,sign) {
    const data=await bytes(join(root,identifier(id)+'.json'),MiB)
    check(sign(data)===id)
    const doc=JSON.parse(data)
    check(doc.schema==='kessho.studio/1')
    return doc
  }
  async function asset(id,max) {
    const b=await bytes(join(root,identifier(id)+'.blob'),max)
    check(hash(b)===id)
    return b
  }
  async function store(id,data,max) {
    check(data&&data.length<=max&&hash(data)===identifier(id))
    try {await publish(join(root,id+'.blob'),data)}
    catch(e) {if (e.code!=='EEXIST') throw e;await asset(id,max)}
  }
  async function verifyReceipt(id) {
    const path=join(root,identifier(id)+'.blob')
    check(await fingerprint(path,packedLimit,true)===id)
  }
  async function saveReceipt(receipt) {
    const path=join(root,identifier(receipt.gzipSha256)+'.blob')
    try {await publish(path,receipt.packed??receipt.chunks())}
    catch(e) {if (e.code!=='EEXIST') throw e}
    await verifyReceipt(receipt.gzipSha256)
  }
  function info(id,{name,branch,parent,at,modelName,entries,plan,target}) {
    return {id,name,branch,parent,at,modelName,count:entries.length,plan,target}
  }
  async function listProjects() {
    try {await lstat(root)} catch(e) {if (e.code==='ENOENT') return [];throw e}
    const sign=await key()
    if (!sign) return []
    const rows=[]
    for await (const file of await opendir(root)) {
      if (!/^[a-f0-9]{64}\.json$/.test(file.name)) continue
      // Retain a bounded listing even if an older build exceeded capacity.
      if (rows.length>revisionLimit) break
      const id=file.name.slice(0,-5)
      try {rows.push(info(id,await read(id,sign)))}
      catch {rows.push({id,damaged:true,at:''})}
    }
    return rows.sort((a,b)=>b.at.localeCompare(a.at))
  }
  // The window lock alone cannot protect the final slot in a shared library.
  // On Linux the child locks our open directory description. Closing it (or
  // exiting) releases the lock, including after an interrupted first save.
  async function saveProject(input) {
    const {manifest}=materialize(input)
    await mkdir(root,{recursive:true,mode:0o700})
    const dir=await open(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW)
    try {
      const lock=spawn('/usr/bin/flock',['--exclusive','--timeout','15','3'],{
        stdio:['ignore','ignore','ignore',dir.fd],env:{LANG:'C'}})
      const [code]=await once(lock,'exit')
      check(code===0)
      return await saveRevision(input,manifest)
    } finally {await dir.close()}
  }
  async function saveRevision(input,manifest) {
    const {sourceSha256,plan}=manifest
    const {parent=null}=input
    const sign=await key(true)
    const prior=parent&&await read(parent,sign)
    const name=label(input.name)
    check(parent===null || prior?.name===name)
    const sources=[]
    const entries=list(input.entries,historyLimit,({link,number})=>{
      const item=transfers.get(link)??archived.get(link)
      check(item?.receipt&&item.transfer.sourceSha256===sourceSha256&&Number.isSafeInteger(number)&&number>0)
      sources.push(item)
      const {transfer,receipt:{sha256,gzipSha256},facts}=item
      return {number,transfer,receipt:{sha256,gzipSha256},facts}
    })
    check(new Set(entries.map(e=>e.number)).size===entries.length&&new Set(sources).size===entries.length)
    const attempts=list(input.attempts,128,attempt)
    for (const a of attempts) check(entries.some(e=>e.transfer.gcodeSha256===a.sha256&&e.receipt.sha256===a.receiptSha256)||
      prior?.attempts.some(old=>same(a,old)))
    const doc={schema:'kessho.studio/1',name,branch:label(input.branch),parent,at:new Date().toISOString(),
      modelName:label(input.modelName,64),sourceSha256,posedSha256:manifest.posedSha256,plan,
      target:target(input.target).id,setup:target(input.target),entries,attempts,failures:list(input.failures,64,failure)}
    const data=Buffer.from(JSON.stringify(doc))
    check(data.length<=MiB&&(await listProjects()).length<revisionLimit)
    await store(sourceSha256,Buffer.from(input.data,'base64'),8*MiB)
    for (const {transfer,receipt,gcode} of sources) {
      if (!gcode) {
        await asset(transfer.gcodeSha256,exportBytes)
        await verifyReceipt(receipt.gzipSha256)
      } else {
        await store(transfer.gcodeSha256,gcode,exportBytes)
        await saveReceipt(receipt)
      }
    }
    const id=sign(data)
    await publish(join(root,id+'.json'),data)
    return info(id,doc)
  }
  async function openProject(id) {
    const doc=await read(id,await key())
    const {sourceSha256,plan,posedSha256}=doc
    const data=(await asset(sourceSha256,8*MiB)).toString('base64')
    const poses=new Map()
    function pose(p) {
      const key=JSON.stringify([p.rotation,p.scale])
      if (!poses.has(key)) poses.set(key,materialize({sourceSha256,data,plan:p}).manifest.posedSha256)
      return poses.get(key)
    }
    check(pose(plan)===posedSha256)
    const current=installation(preset),next=new Map(),entries=[]
    check(doc.entries.length<=historyLimit)
    for (const item of doc.entries) {
      const {transfer,receipt,facts,number}=item
      const {adapter,gcodeSha256:sha256}=transfer
      const plan=checkedPlan(transfer.plan)
      const t=target(adapter.target??ender.id)
      check(transfer.sourceSha256===sourceSha256&&pose(plan)===transfer.posedSha256&&adapter.output.sha256===sha256)
      await asset(sha256,exportBytes)
      await verifyReceipt(receipt.gzipSha256)
      const link=randomUUID()
      next.set(link,item)
      entries.push({number,link,plan,sha256,facts,target:t.id,settings:adapter.settings,
        receiptSha256:receipt.sha256,archived:true,stale:!await current(transfer,t)})
    }
    // Only publish links after every file and pose in the revision passed.
    archived.clear()
    for (const [link,item] of next) archived.set(link,item)
    return {...info(id,doc),data,sourceSha256,entries,attempts:doc.attempts,failures:doc.failures}
  }
  // Avoid a single base64 transfer of up to 16 × 16 MiB through Chromium.
  // Recheck each digest at point of use, even after a successful open.
  async function readProjectSlice(link) {
    const item=archived.get(link)
    check(item)
    await key()
    return (await asset(item.transfer.gcodeSha256,exportBytes)).toString('base64')
  }
  const exclusive=fn=>async input=>{
    check(!busy)
    busy=true
    try {return await fn(input)}
    catch {throw Error('Project unavailable. Check the private folder, revision limits and saved files.')}
    finally {busy=false}
  }
  return {saveProject:exclusive(saveProject),openProject:exclusive(openProject),
    listProjects:exclusive(listProjects),readProjectSlice:exclusive(readProjectSlice)}
}
