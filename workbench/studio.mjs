// Opt-in support for the prepared-model workflow. The desktop launcher supplies
// the reviewed profile and optional generated model, never the browser or chat.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checkedPlan, preview, settings, round } from './ui/plan.js'
import { parseSTL, writeSTL } from './ui/mesh.js'
import { localAdvisor, model } from './assistant.mjs'
import { hasSegment } from './ui/projection.js'

export const digest = b => createHash('sha256').update(b).digest('hex')
const limit = 8*1024**2
export function materialize({data,plan,sourceSha256}) {
  if (typeof data!=='string' || !data || data.length>4*Math.ceil(limit/3)) throw Error('Choose an STL up to 8 MiB.')
  const raw=Buffer.from(data,'base64')
  if (raw.length>limit || raw.toString('base64')!==data || digest(raw)!==sourceSha256)
    throw Error('Original STL identity mismatch.')
  const mesh=parseSTL(raw)
  const checked=checkedPlan(plan)
  const view=preview(mesh,checked)
  const bytes=Buffer.from(writeSTL(view.vertices))
  const manifest={schema:'kessho.transfer/1', sourceSha256, posedSha256:digest(bytes), plan:checked,
    boundsMm:view.size.map(round), unit:'mm assumed', triangles:mesh.length/9,
    transform:'Uniform scale · X, Y, Z degrees · centre in XY · seat at Z=0',
    loss:'Geometry only. STL does not establish units, material, paint or native print settings.'}
  return {bytes,manifest,inside:view.inside}
}

export function desktop({preset,example,ai=false},directory) {
  if (example && (!Buffer.isBuffer(example) || example.length>limit)) throw Error('Invalid studio example.')
  const config={slice:Boolean(preset),model:ai?model:null,example:Boolean(example)}
  let busy=false, pending
  const transfers=new Map()
  const actions={}
  if (example) actions.exampleMesh=()=>example.toString('base64')
  if (ai) {
    actions.localAdvice=localAdvisor()
    actions.cancelAdvice=actions.localAdvice.cancel
  }

  async function save(name,bytes) {
    await mkdir(directory,{recursive:true,mode:0o700})
    await writeFile(join(directory,name),bytes,{mode:0o600,flag:'wx'})
  }
  actions.saveMesh=async input=>{
    const {bytes,manifest}=materialize(input)
    const name='kessho-'+manifest.posedSha256.slice(0,12)+'-'+randomUUID().slice(0,8)+'.stl'
    await save(name,bytes)
    return {name,sha256:manifest.posedSha256}
  }
  if (preset) actions.slicePlate=async input=>{
    if (busy) throw Error('A slice is already running.')
    busy=true
    try {
      const {bytes,manifest,inside}=materialize(input)
      if (!inside) throw Error('Object is outside the preparation envelope.')
      const {sliceModel}=await import('./slice.mjs')
      const {gcode,manifest:adapter}=await sliceModel(bytes,settings(manifest.plan),preset)
      if (!Buffer.isBuffer(gcode) || !gcode.length || gcode.length>limit) throw Error('Slice outside the analysis limit.')
      const sha256=digest(gcode)
      const transfer={...manifest,gcodeSha256:sha256,adapter}
      const link=randomUUID()
      // A new attempt cannot evict a previously usable export. Only promote
      // the candidate after the native analyzer has accepted its exact bytes.
      pending={link,transfer,gcode}
      return {bytes:gcode.toString('base64'),sha256,link}
    } finally { busy=false }
  }

  // The only G-code a user can save here is an unchanged, externally
  // generated slicer export, never browser text or an assistant response.
  actions.exportSlice=async ({link,sha256})=>{
    const item=transfers.get(link)
    if (!item || item.transfer.gcodeSha256!==sha256 || digest(item.gcode)!==sha256)
      throw Error('Stale slice. Reopen the model.')
    const name='kessho-review-'+sha256.slice(0,12)+'-'+randomUUID().slice(0,8)+'.gcode'
    await save(name,item.gcode)
    return {name,sha256}
  }

  // Ask for a companion manifest separately. The original receipt is never
  // rewritten, and no path is accepted from the renderer.
  function evidence(links,hashes,jobs) {
    if (!Array.isArray(links) || links.length!==hashes.length) throw Error('Source identity mismatch.')
    const items=links.map((link,i)=>{
      if (link==null) return null
      const t=link===pending?.link?pending.transfer:transfers.get(link)?.transfer
      if (!t || t.gcodeSha256!==hashes[i]) throw Error('Stale transfer. Slice this pose again.')
      return t
    })
    if (pending && links.includes(pending.link)) {
      if (jobs?.length===links.length && jobs.every((job,i)=>job.sha256===hashes[i] &&
          job.state!=='invalid' && job.layers.length &&
          job.moves.some(m=>m.advance_nm>0 && hasSegment(m)))) {
        transfers.set(pending.link,pending)
        if (transfers.size>8) transfers.delete(transfers.keys().next().value)
      }
      pending=undefined
    }
    return items
  }
  async function companion(receipt,items) {
    const name=receipt.name.replace(/\.json$/,'.transfer.json')
    const json=JSON.stringify({schema:'kessho.export/1',receiptSha256:receipt.sha256,items},null,2)+'\n'
    await save(name,json)
    return name
  }
  return {config,actions,evidence,companion}
}
