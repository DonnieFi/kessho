// Separate from slicer profiles and design revisions. Host-created IDs and
// immutable, authenticated links let consumers cite a particular observation.
import {createHmac,randomBytes,randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {mkdir,open,opendir,lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readPrivate,publishPrivate} from './projects.mjs'
import {normalizeDevice,replayDevice} from './machine-history.mjs'

const maxEntries=1024,maxRecords=128,maxVersions=256,maxBytes=16*1024,maxFiles=8192
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const digest=/^[a-f0-9]{64}$/
const check=ok=>{if (!ok) throw Error('Invalid Workshop record.')}
const encode=doc=>Buffer.from(JSON.stringify(doc))
// Only trusted host hooks can inspect sibling collections under one shared
// or exclusive Workshop lock. A temporary capability cannot survive JSON.
const held=new WeakMap()

// Collections are registered by trusted modules only. Neither filesystem paths
// nor the collection name, source, timestamp or signing key come from the UI.
export function workshopStore(directory,{name,schema,normalize,reconcile,replay=doc=>doc.value}) {
  check(/^[a-z]{1,24}$/.test(name))
  const root=join(directory,'.kessho-workshop')
  const keyPath=join(directory,'.kessho-workshop-key')
  const prefix=name+'.'
  const unavailable='Workshop unavailable. Check the private folder, key and saved records.'
  let pending=false

  async function locked(write,run,create=false,token) {
    if (pending) throw Error('Workshop is busy.')
    pending=true
    let dir
    try {
      const getDir=()=>open(root,constants.O_DIRECTORY|constants.O_NOFOLLOW|constants.O_RDONLY)
      try {dir=await getDir()}
      catch (e) {
        if (e.code!=='ENOENT') throw e
        // A surviving key is evidence of a missing library. Never silently
        // start a new one under that key. Allow an overlapping first save.
        try {await lstat(keyPath)}
        catch (err) {
          if (err.code!=='ENOENT') throw err
          if (!create) return await run(new Map(),0)
          await mkdir(root,{recursive:true,mode:0o700})
        }
        dir=await getDir()
      }
      const info=await dir.stat()
      check(info.uid===process.getuid()&&!(info.mode&0o077))
      if (write||held.get(token)!==root) {
        const lock=spawn('/usr/bin/flock',[write?'--exclusive':'--shared','--timeout','15','3'],
          {stdio:['ignore','ignore','ignore',dir.fd],env:{LANG:'C'}})
        const [status]=await once(lock,'exit')
        check(status===0)
      }
      const groups=new Map()
      let files=0,count=0
      for await (const item of await opendir(root)) {
        check(++files<=maxFiles)
        if (!item.name.startsWith(prefix)||!item.name.endsWith('.json')) continue
        const [id,n,revision,extension,...extra]=item.name.slice(prefix.length).split('.')
        check(!extra.length&&extension==='json'&&uuid.test(id)&&/^[1-9][0-9]{0,2}$/.test(n)&&digest.test(revision))
        if (!groups.has(id)) groups.set(id,[])
        groups.get(id).push({path:join(root,item.name),n:Number(n),revision})
        check(++count<=maxEntries&&groups.size<=maxRecords)
      }
      if (files===maxFiles) count=maxEntries
      let key
      try {key=await readPrivate(keyPath,32)}
      catch (e) {
        if (e.code!=='ENOENT'||files) throw e
        if (!create) return await run(groups,count)
        key=randomBytes(32)
        await publishPrivate(keyPath,key)
      }
      check(key.length===32)
      const sign=bytes=>createHmac('sha256',key).update(bytes).digest('hex')
      return await run(groups,count,sign)
    } catch {throw Error(unavailable)}
    finally {
      pending=false
      await dir?.close()
    }
  }

  function revision(id,prior,input,at,records) {
    return {schema,id,sequence:(prior?.sequence??0)+1,parent:prior?.revision??null,
      at,source:'manual',...normalize(input,prior,at,records)}
  }

  // Stop at the first broken link. An earlier verified prefix can still be
  // inspected, but it can never silently become current or accept an edit.
  async function history(id,files,sign) {
    const records=[]
    for (const file of files.toSorted((a,b)=>a.n-b.n)) {
      try {
        check(file.n===records.length+1&&file.n<=maxVersions)
        const data=await readPrivate(file.path,maxBytes)
        check(sign(data)===file.revision)
        const doc=JSON.parse(data)
        check(new Date(doc.at).toISOString()===doc.at)
        const expected=revision(id,records.at(-1),replay(doc),doc.at,records)
        check(data.equals(encode(expected)))
        records.push({...expected,revision:file.revision})
      } catch {return {id,records,damaged:true}}
    }
    return {id,records,damaged:false}
  }
  async function snapshot(groups,count,sign,withPrior=false) {
    const items=[]
    for (const [id,files] of groups) {
      const {records,damaged}=await history(id,files,sign)
      items.push({id,damaged,latest:damaged?null:records.at(-1),count:records.length,
        ...(withPrior&&!damaged?{previous:records.at(-2)}:{})})
    }
    return {items,full:count>=maxEntries,canAdd:count<maxEntries&&items.length<maxRecords,maxVersions}
  }
  const list=token=>locked(false,snapshot,false,token)
  // Never expose this hook to the renderer. The callback can only reuse a
  // shared read lock, never append. No root yet means no lock to reuse.
  const withSnapshot=inspect=>locked(false,async(groups,count,sign)=>{
    const collection=await snapshot(groups,count,sign,true)
    const token={}
    if (sign) held.set(token,root)
    try {return await inspect(collection,token)} finally {held.delete(token)}
  })
  const read=id=>locked(false,(groups,count,sign)=>{
    check(typeof id==='string'&&uuid.test(id)&&groups.has(id))
    return history(id,groups.get(id),sign)
  })
  async function append(input) {
    try {
      check(input&&Object.keys(input).length===3&&['id','base','value'].every(k=>Object.hasOwn(input,k)))
      const {id,base,value}=input
      if (id===null) {
        check(base===null)
        // Reject invalid new records before creating even an empty library.
        normalize(value,undefined,new Date().toISOString(),[])
      } else check(typeof id==='string'&&uuid.test(id)&&typeof base==='string'&&digest.test(base))
    } catch {throw Error(unavailable)}
    return locked(true,(groups,count,sign)=>save(input,groups,count,sign),input.id===null)
  }
  async function save({id,base,value},groups,count,sign) {
    // A trusted collection may need to recognize a retry before rejecting
    // an old base. Keep that decision and publication under the same lock.
    const cache=new Map()
    async function readLocked(key) {
      check(groups.has(key))
      if (!cache.has(key)) cache.set(key,await history(key,groups.get(key),sign))
      return cache.get(key)
    }
    if (reconcile) {
      const token={}
      held.set(token,root)
      try {
        const result=await reconcile({id,base,value},groups.keys(),readLocked,token)
        if (result) return result
      } finally {held.delete(token)}
    }
    check(count<maxEntries)
    let prior,chain=[]
    if (id===null) check(groups.size<maxRecords)
    else {
      const {records,damaged}=await readLocked(id)
      chain=records
      prior=records.at(-1)
      check(!damaged&&prior?.revision===base&&records.length<maxVersions)
    }
    const doc=revision(id??randomUUID(),prior,value,new Date().toISOString(),chain)
    const data=encode(doc)
    check(data.length<=maxBytes)
    const revisionId=sign(data)
    await publishPrivate(join(root,prefix+doc.id+'.'+doc.sequence+'.'+revisionId+'.json'),data)
    return {...doc,revision:revisionId}
  }
  return {list,read,append,withSnapshot}
}

export function deviceStore(directory) {
  const store=workshopStore(directory,{name:'devices',schema:'kessho.device/1',
    normalize:normalizeDevice,replay:replayDevice})
  return {listDevices:store.list,deviceHistory:store.read,saveDevice:store.append}
}
