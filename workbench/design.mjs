// Local Studio importer. The original file is never a slicer input. The reader
// sees a byte stream, its own temporary filesystem and a fixed toolchain.
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeSTL } from './ui/mesh.js'

const MiB=1024**2
const hash=b=>createHash('sha256').update(b).digest('hex')
const local=name=>fileURLToPath(new URL(name,import.meta.url))
const header='Kessho source '
const maximum=Math.floor((8*MiB-84)/50)
const ensure=ok=>{if (!ok) throw Error('Invalid or stale design. Reopen the original document.')}
const stepMissing='STEP reader unavailable. Run tools/install-step or choose STL or 3MF.'

export async function convert(format,raw,step=local('../.local/step')) {
  ensure(['3mf','step'].includes(format) && Buffer.isBuffer(raw) && raw.length && raw.length<=16*MiB)
  const args=['--unshare-all','--die-with-parent','--new-session','--clearenv','--cap-drop','ALL',
    '--ro-bind','/usr','/usr','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
    '--symlink','usr/bin','/bin','--ro-bind','/etc/ld.so.cache','/etc/ld.so.cache',
    '--dev','/dev','--proc','/proc','--size',String(64*MiB),'--tmpfs','/tmp',
    '--setenv','HOME','/tmp','--setenv','LANG','C.UTF-8','--setenv','TZ','UTC']
  if (format==='step') {
    if (!(await lstat(step).catch(()=>null))?.isDirectory()) throw Error(stepMissing)
    args.push('--ro-bind',step,'/step')
  }
  for (const name of ['read_model.py',format==='3mf'?'three_mf.py':'step_model.py'])
    args.push('--ro-bind',local(name),'/app/'+name)
  args.push('--chdir','/tmp','--','/usr/bin/prlimit','--cpu=20','--as='+1536*MiB,
    '--fsize='+32*MiB,'--core=0','--nofile=128','--','/usr/bin/python3','-IBS','/app/read_model.py',format)
  const output=await new Promise((resolve,reject)=>{
    const child=execFile('/usr/bin/bwrap',args,{encoding:'buffer',env:{LANG:'C'},timeout:30000,
      killSignal:'SIGKILL',maxBuffer:9*MiB},(error,bytes)=>{
      if (error) reject(Error('Design reader stopped. Check bubblewrap, Python 3 and the model limits.'))
      else resolve(bytes)
    })
    child.stdin?.on('error',()=>{}).end(raw)
  })
  return unpack(output,format,hash(raw))
}

// A compact protocol keeps arbitrary archive names out of the renderer and
// never needs a JSON array of millions of untrusted numbers.
export function unpack(output,format,original) {
  const end=output.indexOf(10)
  ensure(end>0&&end<=MiB/2&&/^[a-f0-9]{64}$/.test(original))
  const info=JSON.parse(output.subarray(0,end))
  if (typeof info.error==='string') throw Error(info.error.slice(0,155))
  const n=info.triangles
  ensure(info.format===format.toUpperCase()&&Number.isInteger(n)&&n>0&&n<=maximum&&
    Number.isInteger(info.colouredCorners)&&info.colouredCorners>=0&&info.colouredCorners<=3*n&&
    Array.isArray(info.parts)&&info.parts.length>0&&info.parts.length<=256&&
    info.parts.every(p=>Number.isInteger(p.triangles)&&p.triangles>0)&&
    info.parts.reduce((a,p)=>a+p.triangles,0)===n)
  const start=end+1, split=start+n*36
  ensure(output.length===split+(info.colouredCorners?n*12:0))
  const vertices=new Float32Array(output.buffer.slice(output.byteOffset+start,output.byteOffset+split))
  // Enforce the exact same finite, extent, area and count checks as an STL.
  const mesh=Buffer.from(writeSTL(vertices))
  mesh.write(header+original,0,'ascii')
  const scene=Buffer.concat([output.subarray(0,start),output.subarray(split)])
  return {mesh,scene,original,sourceSha256:hash(mesh),info}
}

function details(item) {
  const {info,original,scene,raw,sourceSha256,token}=item
  const start=scene.indexOf(10)+1
  return {info,original,sourceSha256,token,size:raw.length,colours:scene.toString('base64',start)}
}

// Only the trusted launcher may select an external reader. A page request
// contributes a format and document bytes, never a pathname.
export function designVault(step) {
  let pending,active,busy=false
  async function inspectDesign({format,data}) {
    if (busy) throw Error('Another design is being read.')
    ensure(typeof data==='string'&&data.length<=Math.ceil(16*MiB/3)*4)
    const raw=Buffer.from(data,'base64')
    ensure(raw.toString('base64')===data)
    busy=true
    try {
      const result=await convert(format,raw,step)
      pending={...result,raw,token:randomUUID()}
      return {...details(pending),data:result.mesh.toString('base64')}
    } finally {busy=false}
  }
  function useDesign({token,accept}) {
    ensure(pending?.token&&pending.token===token&&typeof accept==='boolean')
    if (accept) active=pending
    pending=null
  }
  function find({design,sourceSha256,data}) {
    if (design==null) {
      ensure(!Buffer.from(data.slice(0,24),'base64').toString('ascii').startsWith(header))
      return null
    }
    ensure(active&&active.token===design&&active.sourceSha256===sourceSha256)
    return active
  }
  function describe(input,manifest) {
    const item=find(input)
    if (!item) return
    const {info,original,scene}=item
    const {format,sourceUnit,kind,reader,tessellation,colouredCorners,warnings}=info
    manifest.design={format,sourceUnit,kind,reader,tessellation,colouredCorners,
      originalSha256:original,sceneSha256:hash(scene),instances:info.parts.length,warnings}
    manifest.unit='mm converted from '+sourceUnit
    manifest.loss=warnings.join(' ')
  }
  async function save(input,store) {
    const item=find(input)
    if (!item) return
    const {original,raw,scene}=item
    const sceneSha256=hash(scene)
    await store(original,raw,16*MiB)
    await store(sceneSha256,scene,3*MiB)
    return {original,sceneSha256}
  }
  async function reopen({original,sceneSha256},sourceSha256,data,asset) {
    const raw=await asset(original,16*MiB)
    const scene=await asset(sceneSha256,3*MiB)
    const mesh=Buffer.from(data,'base64')
    ensure(mesh.toString('ascii',0,header.length+64)===header+original)
    const end=scene.indexOf(10)
    ensure(end>0&&end<=MiB/2)
    const info=JSON.parse(scene.subarray(0,end))
    ensure(mesh.readUInt32LE(80)===info.triangles&&
      scene.length===end+1+(info.colouredCorners?12*info.triangles:0))
    // Return a commit step. A later damaged preset must leave the active
    // design token and its original bytes usable by the previous revision.
    const next={raw,scene,original,info,sourceSha256,token:randomUUID()}
    return ()=>{active=next;return details(next)}
  }
  return {actions:{inspectDesign,useDesign},describe,save,reopen}
}
