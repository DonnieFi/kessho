// The optional index contains authenticated references only. Forgetting a
// reference unlinks one private file. Signed project records are read-only.
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {constants} from 'node:fs'
import {lstat,mkdir,open,opendir,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {publishPrivate,readPrivate} from './projects.mjs'
import {ensure,exact} from './ui/measurements.js'

const schema='kessho.recall/1'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const limit=64
const snapshot=(rows,drafts=0)=>({rows,limit,drafts,version:hash(JSON.stringify(rows.map(r=>[r.id,r.revision])))})
const sameFile=(a,b)=>a.dev===b.dev&&a.ino===b.ino

async function privateEntry(file) {
  const info=await lstat(file,{bigint:true})
  ensure(info.isFile()&&info.uid===BigInt(process.getuid())&&!(info.mode&0o077n)&&
    info.size<=2048n&&(info.nlink===1n||info.nlink===2n))
  return info
}

// A truncated link is damaged evidence, but can still be selected for
// removal. Bind the confirmation to this inode as well as its contents.
async function contents(file,info) {
  const bytes=info.size?await readPrivate(file,2048):Buffer.alloc(0)
  const current=await privateEntry(file)
  ensure(sameFile(info,current)&&current.size===BigInt(bytes.length)&&
    current.mtimeNs===info.mtimeNs&&current.nlink===info.nlink)
  // Link cleanup changes ctime. Keep the identity stable across that step.
  const identity=Buffer.from([info.dev,info.ino,info.mtimeNs].join('/')+'/')
  const revision=hash(Buffer.concat([identity,bytes]))
  return {bytes,revision}
}

export function recallLibrary(directory,seal) {
  const path=join(directory,'.kessho-recall')
  async function decode(id,bytes) {
    const {record,signature}=JSON.parse(bytes)
    exact(record,['schema','id','project','origin','event','nonce'])
    ensure(record.schema===schema&&record.id===id&&uuid(record.nonce)&&
      [record.project,record.origin,record.event].every(digest))
    ensure(bytes.equals(Buffer.from(JSON.stringify({record,signature})))&&
      signature===await seal(JSON.stringify(record)))
    return record
  }
  async function inspect(root) {
    const rows=[],live=new Map(),aliases=new Map()
    let drafts=0
    for await (const entry of await opendir(root)) {
      const [id,ext,nonce,...extra]=entry.name.split('.')
      ensure(uuid(id)&&ext==='json'&&!extra.length&&entry.isFile())
      const file=join(root,entry.name)
      const info=await privateEntry(file)
      if (nonce!==undefined) {
        // publishPrivate writes <id>.json.<nonce> before linking <id>.json.
        // An unlinked draft carries no opt-in. Never promote or remove it.
        ensure(uuid(nonce))
        if (info.nlink===2n) {
          ensure(aliases.size<limit&&!aliases.has(id))
          aliases.set(id,{file,info})
        } else ensure(++drafts<=limit)
      } else {
        ensure(live.size<limit)
        live.set(id,{file,info})
      }
    }
    for (const [id,{file,info}] of live) {
      const alias=aliases.get(id)
      ensure(info.nlink===1n?!alias:alias&&sameFile(info,alias.info))
      aliases.delete(id)
      const {bytes,revision}=await contents(file,info)
      // An unreadable signature still permits explicit removal by exact
      // file identity. It never becomes a usable attempt or export row.
      const record=await decode(id,bytes).catch(()=>null)
      ensure(!alias||record)
      rows.push({id,revision,record,alias})
    }
    ensure(!aliases.size)
    rows.sort((a,b)=>a.id.localeCompare(b.id))
    return snapshot(rows.map((r,i)=>({...r,number:i+1})),drafts)
  }
  async function locked(write,run,create=false) {
    const parent=await lstat(directory).catch(e=>{if (e.code!=='ENOENT') throw e})
    if (!parent&&!write) return run(snapshot([]))
    ensure(parent?.isDirectory()&&parent.uid===process.getuid()&&!(parent.mode&0o022))
    if (create) await mkdir(path,{mode:0o700}).catch(e=>{if (e.code!=='EEXIST') throw e})
    let directoryHandle
    try {
      try {directoryHandle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_DIRECTORY)}
      catch (e) {if (!write&&e.code==='ENOENT') return run(snapshot([]));throw e}
      const info=await directoryHandle.stat()
      ensure(info.uid===process.getuid()&&!(info.mode&0o077))
      const lock=spawn('/usr/bin/flock',[write?'--exclusive':'--shared','--timeout','15','3'],
        {stdio:['ignore','ignore','ignore',directoryHandle.fd],env:{LANG:'C'}})
      const [status]=await once(lock,'exit')
      ensure(status===0)
      const root='/proc/self/fd/'+directoryHandle.fd
      return await run(await inspect(root),root)
    } finally {await directoryHandle?.close()}
  }
  function remember({id,project,origin,event},checkExisting) {
    ensure(uuid(id)&&[project,origin,event].every(digest))
    return locked(true,async({rows,drafts},root)=>{
      // Reserve space for a possible interruption at either publication step.
      ensure(drafts<limit&&rows.length<limit&&rows.every(r=>r.record&&r.id!==id&&r.record.event!==event))
      // Check physical starts inside the same lock as publication. The
      // authenticated link format stays free of clock details.
      for (const row of rows) await checkExisting(row.record)
      const record={schema,id,project,origin,event,nonce:randomUUID()}
      const signature=await seal(JSON.stringify(record))
      await publishPrivate(join(root,id+'.json'),Buffer.from(JSON.stringify({record,signature})))
      return {id}
    },true)
  }
  function forget(input) {
    exact(input,['id','revision','confirmed'])
    const {id,revision,confirmed}=input
    ensure(uuid(id)&&digest(revision)&&confirmed===true)
    return locked(true,async({rows},root)=>{
      const selected=rows.find(r=>r.id===id&&r.revision===revision)
      ensure(selected)
      const file=join(root,id+'.json')
      const {alias}=selected
      if (alias) {
        // Remove only a verified publication alias, and remove it first.
        // A second interruption still leaves the committed link intact.
        const info=await privateEntry(file),temp=await privateEntry(alias.file)
        ensure(info.nlink===2n&&temp.nlink===2n&&sameFile(temp,alias.info)&&sameFile(info,temp)&&
          (await contents(file,info)).revision===revision)
        await unlink(alias.file)
      }
      const info=await privateEntry(file)
      ensure(info.nlink===1n&&(await contents(file,info)).revision===revision)
      await unlink(file)
      return {id}
    })
  }
  return {view:run=>locked(false,run),remember,forget}
}
