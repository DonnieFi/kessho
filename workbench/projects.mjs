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
import {gzipSync,gunzipSync} from 'node:zlib'
import {isDeepStrictEqual} from 'node:util'
import {checkedPlan,same,historyLimit,revisionLimit,sliceFacts} from './ui/plan.js'
import {attemptReplay} from './attempt-replay.mjs'
import {targets,ender} from './external.mjs'
import {paintPlan,verifyHandoff} from './paint.mjs'
import {presetLibrary,profileLimit} from './presets.mjs'
import {fitInput,fitRevision,verifyFit} from './fit.mjs'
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
export function projectStore(directory,{transfers,materialize,preset,archived=new Map(),designs,presets=presetLibrary([]),
  savedReaders=[],paintOrigin={},checkAttempt,exportMachineAttempt,measurements,timing,recall}) {
  const root=join(directory,'.kessho-projects')
  const keyPath=join(directory,'.kessho-project-key')
  const replay=attemptReplay({read:async id=>read(id,await key()),readSavedSlice})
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
  // This capability stays inside the host. Read a signed revision and all
  // three source identities again at review, use, save and reopen.
  paintOrigin.check=async (revision,manifest,edition,swap)=>{
    const doc=await read(revision,await key())
    const {original,sceneSha256}=doc.design??{}
    check(original&&doc.target==='elegoo-cc2'&&doc.edition===edition&&
      doc.sourceSha256===manifest.sourceSha256&&doc.posedSha256===manifest.posedSha256&&
      original===manifest.design?.originalSha256&&sceneSha256===manifest.design?.sceneSha256&&
      same(doc.plan,manifest.plan))
    await asset(original,16*MiB)
    const data=(await asset(doc.sourceSha256,8*MiB)).toString('base64')
    check(materialize({data,sourceSha256:doc.sourceSha256,plan:doc.plan}).manifest.posedSha256===doc.posedSha256)
    return paintPlan(await asset(sceneSha256,3*MiB),manifest,revision,edition,swap)
  }
  async function checkPaint({transfer,edition},project) {
    const {adapter,handoff}=transfer
    if (!handoff) {check(adapter.format!=='kessho-painted/1');return}
    verifyHandoff(await paintOrigin.check(handoff.revision,transfer,edition,handoff.swap),transfer)
    if (project) await store(adapter.project.sha256,project,16*MiB)
    else await asset(adapter.project.sha256,16*MiB)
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
      try {
        const doc=await read(id,sign)
        const slots=doc.entries.map(({number,transfer:t})=>({
          number,sha256:t.gcodeSha256,layer:t.plan.layer,target:target(t.adapter.target??ender.id).label,
          colours:t.handoff?(t.handoff.swap?'Swapped':'Painted'):null}))
        rows.push({...info(id,doc),slots})
      }
      catch {rows.push({id,damaged:true,at:''})}
    }
    return rows.sort((a,b)=>b.at.localeCompare(a.at))
  }
  // The window lock alone cannot protect the final slot in a shared library.
  // On Linux the child locks our open directory description. Closing it (or
  // exiting) releases the lock, including after an interrupted first save.
  async function saveProject(input) {
    if (Object.hasOwn(input,'fitAction')) input=fitInput(input)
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
      check(item?.receipt&&!item.comparisonOnly&&item.transfer.sourceSha256===sourceSha256&&Number.isSafeInteger(number)&&number>0)
      sources.push(item)
      const {transfer,receipt:{sha256,gzipSha256},facts}=item
      const nativeSha256=item.native?hash(item.native):undefined
      return {number,transfer,receipt:{sha256,gzipSha256},facts,nativeSha256,edition:item.edition??null}
    })
    check(new Set(entries.map(e=>e.number)).size===entries.length&&new Set(sources).size===entries.length)
    const attempts=list(input.attempts,128,row=>({...attempt(row),
      ...(Object.hasOwn(row,'workshop')?{workshop:row.workshop}:{}),
      ...(Object.hasOwn(row,'measurement')?{measurement:row.measurement}:{}),
      ...(Object.hasOwn(row,'replayNotes')?{replayNotes:row.replayNotes}:{})}))
    const observations=new Map(),inherited=prior?.attempts.slice()??[]
    // The host adds an ID and evidence when it signs a reading. A retry
    // can contain the original unenriched row, even with a new note.
    const eventKey=a=>JSON.stringify([a.sha256,a.receiptSha256,a.at,a.outcome,
      a.workshop?['device',a.workshop.id]:['manual',a.machine]])
    const seen=new Set(inherited.map(eventKey))
    for (const [index,a] of attempts.entries()) {
      // Compare the values, then carry forward the original signed row.
      // Object key order can change as the UI round-trips replay notes.
      const previous=inherited.findIndex(old=>isDeepStrictEqual(a,old))
      if (previous>=0) {
        attempts[index]=inherited.splice(previous,1)[0]
        continue
      }
      const event=eventKey(a)
      check(!seen.has(event))
      seen.add(event)
      check(!Object.hasOwn(a,'measurement')&&!Object.hasOwn(a,'replayNotes'))
      check(entries.some(e=>e.transfer.gcodeSha256===a.sha256&&e.receipt.sha256===a.receiptSha256))
      if (Object.hasOwn(a,'workshop')) {
        check(checkAttempt)
        await checkAttempt(a,observations)
      }
    }
    // An ordinary branch retains its history. Accepting a new fit coupon
    // creates a different model with its own attempts.
    if (prior?.sourceSha256===sourceSha256&&!input.fitAction) check(inherited.length===0)
    const ids=input.presets??[]
    const edition=presets.edition(input.edition,input.target)
    check(Array.isArray(ids)&&(!edition||ids.includes(edition))&&entries.every(e=>!e.edition||ids.includes(e.edition)))
    const doc={schema:'kessho.studio/1',edition,presets:await presets.save(ids,store),name,branch:label(input.branch),parent,at:new Date().toISOString(),
      modelName:label(input.modelName,64),sourceSha256,posedSha256:manifest.posedSha256,plan,
      target:target(input.target).id,setup:target(input.target),entries,attempts,failures:list(input.failures,64,failure)}
    const design=await designs?.save(input,store)
    if (design) doc.design=design
    const fit=await fitRevision(Object.hasOwn(input,'fitAction')?input.fitAction:null,doc,prior,asset)
    if (fit) doc.fit=fit
    let capture
    if (Object.hasOwn(input,'observation')) {
      check(measurements&&!input.fitAction&&attempts.length<=128)
      capture=await measurements.bind(input.observation,doc,prior,input.entries)
    }
    if (Object.hasOwn(input,'replayNote')) {
      check(measurements&&!capture&&!input.fitAction)
      capture=await replay.bind(input.replayNote,doc,prior)
    }
    const data=Buffer.from(JSON.stringify(doc))
    check(data.length<=MiB&&(await listProjects()).length<revisionLimit)
    await store(sourceSha256,Buffer.from(input.data,'base64'),8*MiB)
    for (const item of sources) {
      const {transfer,receipt,gcode,native}=item
      if (transfer.handoff) await checkPaint(item,item.project)
      if (native) await store(hash(native),native,profileLimit)
      if (!gcode) {
        await asset(transfer.gcodeSha256,exportBytes)
        await verifyReceipt(receipt.gzipSha256)
      } else {
        await store(transfer.gcodeSha256,gcode,exportBytes)
        await saveReceipt(receipt)
      }
    }
    await capture?.savePhoto?.(store)
    const id=sign(data)
    await publish(join(root,id+'.json'),data)
    return {...info(id,doc),...(capture?{observed:capture.observed}:{})}
  }
  async function verifiedEntries(id,numberToRead) {
    const doc=await read(id,await key())
    verifyFit(doc)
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
      if (numberToRead!==undefined&&number!==numberToRead) continue
      const {adapter,gcodeSha256:sha256}=transfer
      const plan=checkedPlan(transfer.plan)
      const t=target(adapter.target??ender.id)
      check(transfer.sourceSha256===sourceSha256&&pose(plan)===transfer.posedSha256&&adapter.output.sha256===sha256)
      await asset(sha256,exportBytes)
      await checkPaint(item)
      await verifyReceipt(receipt.gzipSha256)
      const link=randomUUID()
      const native=item.nativeSha256?await asset(item.nativeSha256,profileLimit):undefined
      next.set(link,{...item,native})
      entries.push({number,link,plan,sha256,facts,target:t.id,settings:adapter.settings,edition:item.edition??null,native:!!native,
        ...(transfer.handoff?{handoff:transfer.handoff,projectSha256:adapter.project.sha256}:{}),
        receiptSha256:receipt.sha256,archived:true,stale:!await current(transfer,t)})
    }
    const activate=doc.design?await designs.reopen(doc.design,sourceSha256,data,asset):undefined
    return {doc,sourceSha256,data,entries,next,activate}
  }
  async function openProject(id) {
    const {doc,sourceSha256,data,entries,next,activate}=await verifiedEntries(id)
    // Only publish links after every file and pose in the revision passed.
    const snapshots=await presets.load(doc.presets??[],asset)
    const design=activate?.()
    archived.clear()
    for (const [link,item] of next) archived.set(link,item)
    return {...info(id,doc),data,sourceSha256,entries,attempts:doc.attempts,failures:doc.failures,
      presets:snapshots,edition:doc.edition??null,
      ...(design?{design}:{}),...(doc.fit?{fit:doc.fit}:{})}
  }
  // A cross-revision preview has two separate, read-only links. Never
  // activate the source designs, replace the editor's archived rows or
  // grant either result permission to export or become a project entry.
  async function compareRevisions(input) {
    check(Array.isArray(input)&&input.length===2)
    const fresh=new Map(),rows=[]
    for (const choice of input) {
      check(choice&&Object.keys(choice).sort().join(',')==='number,revision,sha256')
      const {revision,number,sha256}=choice
      check(Number.isSafeInteger(number)&&number>0)
      const {entries,next,sourceSha256,doc}=await verifiedEntries(identifier(revision),number)
      check(entries.length===1&&entries[0].sha256===identifier(sha256))
      const row=entries[0],item=next.get(row.link)
      const {name,branch}=doc
      const {posedSha256,boundsMm,adapter}=item.transfer
      check(adapter.input.sha256===posedSha256)
      fresh.set(row.link,{...item,comparisonOnly:true})
      rows.push({...row,target:target(row.target),modelSha:sourceSha256,
        scenario:{revision,number,name,branch,posedSha256,boundsMm,version:adapter.slicer.version??null}})
    }
    check(rows[0].sha256!==rows[1].sha256)
    for (const [link,item] of archived) if (item.comparisonOnly) archived.delete(link)
    for (const [link,item] of fresh) archived.set(link,item)
    return rows
  }
  // Avoid a single base64 transfer of up to 16 × 16 MiB through Chromium.
  // Recheck each digest at point of use, even after a successful open.
  async function readProjectSlice(link) {
    const item=archived.get(link)
    check(item)
    await key()
    if (item.transfer.handoff||item.comparisonOnly) {
      await checkPaint(item)
      await verifyReceipt(item.receipt.gzipSha256)
    }
    return (await asset(item.transfer.gcodeSha256,exportBytes)).toString('base64')
  }
  // Host-only readers inspect one immutable entry without opening a project,
  // replacing live links or granting export authority. Never expose a raw
  // receipt, link, path or transfer through these extension points.
  async function savedSlices(project) {
    const doc=await read(project,await key())
    return list(doc.entries,historyLimit,({number,transfer,receipt})=>({
      slice:{project,number,sha256:transfer.gcodeSha256,receiptSha256:receipt.sha256},
      target:target(transfer.adapter.target??ender.id).label,model:doc.modelName}))
  }
  async function readSavedSlice({project,number,sha256,receiptSha256}) {
    const doc=await read(project,await key())
    const matches=doc.entries.filter(e=>e.number===number)
    check(matches.length===1)
    const entry=matches[0],{transfer,receipt}=entry
    await checkPaint(entry)
    const {adapter,sourceSha256,posedSha256,plan}=transfer
    check(sourceSha256===doc.sourceSha256&&adapter.input.sha256===posedSha256&&
      adapter.output.sha256===sha256&&transfer.gcodeSha256===sha256&&receipt.sha256===receiptSha256)
    const data=(await asset(sourceSha256,8*MiB)).toString('base64')
    check(materialize({data,sourceSha256,plan}).manifest.posedSha256===posedSha256)
    if (entry.nativeSha256) await asset(entry.nativeSha256,profileLimit)
    const gcode=await asset(sha256,exportBytes)
    const wire=gunzipSync(await asset(receipt.gzipSha256,packedLimit),{maxOutputLength:wireLimit})
    check(hash(wire)===receiptSha256)
    const report=JSON.parse(wire)
    check(report.schema==='kessho/1'&&['cc2/1','exports/1','exports/2'].includes(report.rules)&&
      Array.isArray(report.jobs)&&[1,2].includes(report.jobs.length)&&!!report.comparison===(report.jobs.length===2))
    const sides=report.jobs.filter(j=>j.sha256===sha256&&j.byte_count===gcode.length)
    const job=sides[0]
    check(job&&['complete','partial'].includes(job.state)&&isDeepStrictEqual(sliceFacts(job),entry.facts)&&
      sides.every(candidate=>isDeepStrictEqual(job,candidate)))
    return {entry,target:target(adapter.target??ender.id),model:doc.modelName,job,gcode}
  }
  const exclusive=fn=>async input=>{
    check(!busy)
    busy=true
    try {return await fn(input)}
    catch {throw Error('Project unavailable. Check the private folder, revision limits and saved files.')}
    finally {busy=false}
  }
  async function evaluateTiming(input) {
    const sign=await key()
    const saved=id=>read(id,sign)
    // Stream one signed manifest at a time. Do not open projects, activate
    // their slice links or let the page supply an observation or a path.
    async function visit(consume) {
      const ids=[]
      for await (const file of await opendir(root)) {
        if (!/^[a-f0-9]{64}\.json$/.test(file.name)) continue
        check(ids.length<revisionLimit)
        ids.push(file.name.slice(0,-5))
      }
      for (const id of ids.sort()) await consume(await saved(id).catch(()=>null))
    }
    async function verify({transfer,receipt}) {
      const id=identifier(transfer.gcodeSha256)
      check(await fingerprint(join(root,id+'.blob'),exportBytes,true)===id)
      await verifyReceipt(receipt.gzipSha256)
    }
    return timing(input,{read:saved,visit,verify})
  }
  const reviewed=Object.assign({},...savedReaders.map(register=>register({
    savedSlices:exclusive(savedSlices),readSavedSlice:exclusive(readSavedSlice)})))
  const savedAttempts=async id=>(await read(id,await key())).attempts
  const readers={...measurements?.readers(savedAttempts,asset),
    ...recall?.({read:async id=>read(id,await key()),readSavedSlice,
      seal:async data=>(await key())('kessho.recall/1\0'+data)})}
  return {...reviewed,saveProject:exclusive(saveProject),openProject:exclusive(openProject),
    readAttemptReplay:exclusive(replay.open),
    ...(timing?{evaluateTiming:exclusive(evaluateTiming)}:{}),
    ...Object.fromEntries(Object.entries(readers).map(([key,fn])=>[key,exclusive(fn)])),
    ...(exportMachineAttempt?{exportMachineAttempt:exclusive(input=>
      exportMachineAttempt(input,savedAttempts))}:{}),
    capturePresets:exclusive(presets.capturePresets),comparePresets:exclusive(presets.comparePresets),
    compareRevisions:exclusive(compareRevisions),listProjects:exclusive(listProjects),readProjectSlice:exclusive(readProjectSlice)}
}

// The Workshop uses the same owner, mode, link and no-replace checks. Its
// signing key, record format, history and browser bindings are independent.
export {bytes as readPrivate,publish as publishPrivate}
