// Opt-in support for the prepared-model workflow. The desktop launcher supplies
// the reviewed profile and optional generated model, never the browser or chat.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checkedPlan, preview, settings, round } from './ui/plan.js'
import { parseSTL, writeSTL } from './ui/mesh.js'
import { localAdvisor, model } from './assistant.mjs'
import { hasPreviewPath } from './ui/projection.js'
import { ender, targets, sliceExternal } from './external.mjs'
import { sliceModel } from './slice.mjs'

export const digest = b => createHash('sha256').update(b).digest('hex')
const limit = 8*1024**2
export function materialize({data,plan,sourceSha256},target) {
  if (typeof data!=='string' || !data || data.length>4*Math.ceil(limit/3)) throw Error('Choose an STL up to 8 MiB.')
  const raw=Buffer.from(data,'base64')
  if (raw.length>limit || raw.toString('base64')!==data || digest(raw)!==sourceSha256)
    throw Error('Original STL identity mismatch.')
  const mesh=parseSTL(raw)
  const checked=checkedPlan(plan)
  const view=preview(mesh,checked,target)
  const bytes=Buffer.from(writeSTL(view.vertices))
  const manifest={schema:'kessho.transfer/1', sourceSha256, posedSha256:digest(bytes), plan:checked,
    boundsMm:view.size.map(round), unit:'mm assumed', triangles:mesh.length/9,
    transform:'Uniform scale · X, Y, Z degrees · centre in XY · seat at Z=0',
    loss:'Geometry only. STL does not establish units, material, paint or native print settings.'}
  return {bytes,manifest,inside:view.inside}
}

export function desktop({preset,example,ai=false,slicers=false},directory) {
  if (example && (!Buffer.isBuffer(example) || example.length>limit)) throw Error('Invalid studio example.')
  const allowed=[...(slicers?targets:[]),...(preset?[ender]:[])]
  const config={slice:!!allowed.length,model:ai?model:null,example:Boolean(example)}
  if (slicers) config.targets=allowed
  let busy=false
  const pending=new Map()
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
  if (allowed.length) actions.slicePlate=async input=>{
    if (busy) throw Error('A slice is already running.')
    const id=!slicers && input.target===undefined ? ender.id : input.target
    const target=allowed.find(item=>item.id===id)
    if (!target) throw Error('Choose a supported printer and slicer.')
    busy=true
    try {
      const {bytes,manifest,inside}=materialize(input,target)
      if (!inside) throw Error('Object is outside the preparation envelope.')
      const options=settings(manifest.plan)
      const {gcode,project,manifest:adapter}=target===ender
        ? await sliceModel(bytes,options,preset)
        : await sliceExternal(bytes,options,id)
      if (!Buffer.isBuffer(gcode) || !gcode.length || gcode.length>limit) throw Error('Slice outside the analysis limit.')
      const sha256=digest(gcode)
      const transfer={...manifest,gcodeSha256:sha256,adapter}
      const link=randomUUID()
      // A/B slices are staged separately. Only a native receipt for the exact
      // bytes on both sides can make a newly analyzed pair exportable.
      pending.set(link,{transfer,gcode,project})
      if (pending.size>2) pending.delete(pending.keys().next().value)
      return {bytes:gcode.toString('base64'),sha256,link,target:id,
        settings:adapter.settings,projectSha256:adapter.project?.sha256}
    } finally { busy=false }
  }

  // Only save an accepted, byte-identical external export. The caller never
  // supplies file contents, a filename or an output directory.
  const saveArtifact=project=>async ({link,sha256})=>{
    const item=transfers.get(link)
    const bytes=project?item?.project:item?.gcode
    const expected=project?item?.transfer.adapter.project?.sha256:item?.transfer.gcodeSha256
    if (!bytes || expected!==sha256 || digest(bytes)!==sha256)
      throw Error('Stale slice. Reopen the model.')
    const name='kessho-review-'+sha256.slice(0,12)+'-'+randomUUID().slice(0,8)+(project?'.3mf':'.gcode')
    await save(name,bytes)
    return {name,sha256}
  }
  actions.exportSlice=saveArtifact(false)
  if (slicers) actions.exportProject=saveArtifact(true)

  function evidence(links,hashes,jobs) {
    if (!Array.isArray(links) || links.length!==hashes.length) throw Error('Source identity mismatch.')
    const items=links.map((link,i)=>{
      if (link==null) return null
      const t=(pending.get(link) ?? transfers.get(link))?.transfer
      if (!t || t.gcodeSha256!==hashes[i]) throw Error('Stale transfer. Slice this pose again.')
      return t
    })
    const usable=jobs?.length===links.length && jobs.every((job,i)=>job.sha256===hashes[i] &&
      job.state!=='invalid' && job.layers.length && hasPreviewPath(job))
    for (const link of links) {
      const item=pending.get(link)
      if (!item) continue
      pending.delete(link)
      if (usable) {
        transfers.set(link,item)
        if (transfers.size>8) transfers.delete(transfers.keys().next().value)
      }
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
