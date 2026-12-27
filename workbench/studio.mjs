import { exportBytes } from './ui/limits.js'
import { deviceStore } from './workshop-store.mjs'
import { spoolStore } from './spools.mjs'
import { mappingReader } from './mapping.mjs'
import { fleetReader } from './fleet.mjs'
import { machineHistory } from './machine-history.mjs'
import { measurementStore } from './measurements.mjs'
import { etaStudy } from './eta.mjs'
import { recallStore } from './recall.mjs'
// Opt-in support for the prepared-model workflow. The desktop launcher supplies
// the reviewed profile and optional generated model, never the browser or chat.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { projectStore, captureReceipt } from './projects.mjs'
import { compareAdapters } from './compatibility.mjs'
import { presetLibrary, sliceProfile } from './presets.mjs'
import { historyLimit, sliceFacts, checkedPlan, preview, settings, round } from './ui/plan.js'
import { session } from './bridge.mjs'
import { importReason } from './ui/imports.js'
import { parseSTL, writeSTL } from './ui/mesh.js'
import { localAdvisor, model } from './assistant.mjs'
import { hasPreviewPath } from './ui/projection.js'
import { verifyHandoff } from './paint.mjs'
import { ender, targets, sliceExternal, slicePainted } from './external.mjs'
import { sliceModel } from './slice.mjs'
import { designVault } from './design.mjs'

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

export function desktop({preset,example,ai=false,slicers=false,step},directory) {
  if (example && (!Buffer.isBuffer(example) || example.length>limit)) throw Error('Invalid studio example.')
  const allowed=[...(slicers?targets:[]),...(preset?[ender]:[])]
  const config={slice:!!allowed.length,model:ai?model:null,example:Boolean(example)}
  if (slicers) {config.targets=allowed;config.presets=true}
  let busy=false
  const pending=new Map()
  const transfers=new Map()
  const archived=new Map()
  const designs=designVault(step)
  const presets=presetLibrary(allowed,link=>transfers.get(link)??archived.get(link))
  const paintOrigin={}
  let grant
  const devices=deviceStore(directory)
  const spools=spoolStore(directory)
  const history=machineHistory(directory,devices)
  const actions=projectStore(directory,{transfers,materialize,preset,archived,designs,presets,paintOrigin,
    savedReaders:[mappingReader(directory,devices,spools),fleetReader(directory,devices,spools)],
    checkAttempt:history.checkAttempt,exportMachineAttempt:history.exportMachineAttempt,
    measurements:measurementStore(directory,spools),
    timing:etaStudy(devices),recall:recallStore(directory,devices,spools)})
  Object.assign(actions,designs.actions,devices,history.actions)
  Object.assign(actions,spools)
  if (example) actions.exampleMesh=()=>example.toString('base64')
  if (ai) {
    actions.localAdvice=localAdvisor()
    actions.cancelAdvice=actions.localAdvice.cancel
  }

  async function save(name,bytes) {
    await mkdir(directory,{recursive:true,mode:0o700})
    await writeFile(join(directory,name),bytes,{mode:0o600,flag:'wx'})
  }
  if (slicers) actions.exportPreferences=async id=>{
    const data=presets.reviewed(id)
    const name='kessho-preferences-'+randomUUID().slice(0,8)+'.json'
    await save(name,data)
    return {name,sha256:digest(data)}
  }
  actions.saveMesh=async input=>{
    const {bytes,manifest}=materialize(input)
    designs.describe(input,manifest)
    const name='kessho-'+manifest.posedSha256.slice(0,12)+'-'+randomUUID().slice(0,8)+'.stl'
    await save(name,bytes)
    return {name,sha256:manifest.posedSha256}
  }
  if (allowed.length) {
    actions.slicePlate=input=>slice(input,false)
    if (slicers) {
      actions.sliceMatrixRow=input=>slice(input,true)
      const painted=(value,confirm)=>{
        const prior=grant
        grant=null
        if (!value||Array.isArray(value)||Object.keys(value).sort().join(',')!==
            (confirm?'input,revision,swap,token':'input,revision,swap')||
            typeof value.swap!=='boolean'||value.input?.target!=='elegoo-cc2'||
            confirm&&(!prior||prior.token!==value.token))
          throw Error('Choose the CC2 ElegooSlicer route and review both colours first.')
        return slice(value.input,false,{revision:value.revision,swap:value.swap,confirm,prior})
      }
      actions.reviewPainted=async value=>painted(value,false)
      actions.slicePainted=async value=>painted(value,true)
    }
  }
  async function slice(input,matrix,paint=null) {
    if (busy) throw Error('A slice is already running.')
    if (!input||typeof input!=='object'||Array.isArray(input)||
        Object.keys(input).some(k=>!['sourceSha256','data','plan','design','target','edition'].includes(k)))
      throw Error('Unsupported slice request. Only a prepared model and reviewed settings are accepted.')
    const id=!slicers && input.target===undefined ? ender.id : input.target
    const target=allowed.find(item=>item.id===id)
    if (!target) throw Error('Choose a supported printer and slicer.')
    busy=true
    try {
      const {bytes,manifest,inside}=materialize(input,target)
      designs.describe(input,manifest)
      if (!inside) throw Error('Object is outside the preparation envelope.')
      const options=settings(manifest.plan)
      const edition=presets.edition(input.edition,id)
      let reviewed
      if (paint) {
        try {reviewed=await paintOrigin.check(paint.revision,manifest,edition,paint.swap)}
        catch (error) {
          if (/^(Use a build-only|Keep the placed|Each volume|Use two distinct)/.test(error.message)) throw error
          throw Error('Save the current CC2 plan first. Check the original file and project revision.')
        }
        if (!paint.confirm) {
          grant={token:randomUUID(),signature:reviewed.signature,design:input.design}
          return {token:grant.token,review:reviewed.review}
        }
        if (paint.prior.signature!==reviewed.signature||paint.prior.design!==input.design)
          throw Error('The plan or colour assignment changed. Review the saved revision again.')
        manifest.loss=reviewed.review.loss
        manifest.design.warnings=[manifest.loss]
      }
      const {gcode,project,manifest:adapter,native}=paint
        ? await slicePainted(bytes,options,reviewed.request)
        : target===ender?await sliceModel(bytes,options,preset):await sliceExternal(bytes,options,id)
      if (!Buffer.isBuffer(gcode) || !gcode.length || gcode.length>exportBytes) throw Error('Slice outside the analysis limit.')
      const sha256=digest(gcode)
      const transfer={...manifest,gcodeSha256:sha256,adapter}
      if (paint) {
        transfer.handoff=reviewed.review
        verifyHandoff(reviewed,transfer)
        // Avoid pooling a colour job with a single-material repeat.
        adapter.settings.channelColours=[...adapter.paint.channels]
        adapter.settings.volumeTools=adapter.paint.volumes.map(v=>v.logical)
      }
      const link=randomUUID()
      // A/B slices are staged separately. Only a native receipt for the exact
      // bytes on both sides can make a newly analyzed pair exportable.
      let profile
      if (native) {
        try {profile=await sliceProfile(target,manifest.plan,adapter,native)}
        catch {throw Error('Unable to verify the native preset snapshot. Check the slicer installation.')}
      }
      pending.set(link,{transfer,gcode,project,native:profile,edition})
      if (pending.size>2) pending.delete(pending.keys().next().value)
      const result={bytes:gcode.toString('base64'),sha256,link,target:id,native:!!profile,
        settings:adapter.settings,projectSha256:adapter.project?.sha256,
        ...(paint?{handoff:reviewed.review}:{})}
      if (!matrix) return result

      // Each row stands alone. A short-lived native session leaves the open
      // A/B receipt untouched and keeps large motion arrays out of the grid.
      try {
        return await session(directory,{processDetails:true}).analyze({
          inputs:[result.bytes],profiles:[{slicer:target.slicer,printer:target.printer}]
        },({wire,report:{jobs}})=>{
          evidence([link],[sha256],jobs,wire)
          const accepted=transfers.get(link)
          if (!accepted)
            throw Error(importReason(jobs[0]) || 'No supported preview paths. Check the model and analysis limits.')
          return {...result,facts:accepted.facts,receiptSha256:accepted.receipt.sha256,plan:manifest.plan,
            sourceSha256:manifest.sourceSha256,posedSha256:manifest.posedSha256}
        })
      } finally {pending.delete(link)}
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

  function evidence(...args) {return linkedEvidence(...args).items}
  function linkedEvidence(links,hashes,jobs,json) {
    if (!Array.isArray(links) || links.length!==hashes.length) throw Error('Source identity mismatch.')
    const items=links.map((link,i)=>{
      if (link==null) return null
      // An archived link can describe its bytes to a newly verified report.
      // Only pending live slices may become exportable below.
      const saved=archived.get(link)
      const t=(pending.get(link) ?? transfers.get(link) ?? saved)?.transfer
      if (!t || t.gcodeSha256!==hashes[i]) throw Error('Stale transfer. Slice this pose again.')
      if (saved) {
        if (!json || jobs?.[i]?.sha256!==hashes[i]) throw Error('Stale archived input.')
        return {...t,archived:true,originalReceiptSha256:saved.receipt.sha256}
      }
      return t
    })
    const usable=jobs?.length===links.length && jobs.every((job,i)=>job.sha256===hashes[i] &&
      job.state!=='invalid' && job.layers.length && hasPreviewPath(job))
    // Summarize verified private inputs while the exact links are pinned.
    // An ordinary import, even a byte-identical copy, has no native snapshot.
    const adapterComparison=usable?compareAdapters(links.map(link=>
      pending.get(link)??transfers.get(link)??archived.get(link))):undefined
    let receipt
    for (const [index,link] of links.entries()) {
      const item=pending.get(link)
      if (!item) continue
      pending.delete(link)
      if (usable) {
        if (json) {
          receipt??=captureReceipt(json)
          item.receipt=receipt
          item.facts=sliceFacts(jobs[index])
        }
        transfers.set(link,item)
        if (transfers.size>2*historyLimit) {
          const [old,removed]=transfers.entries().next().value
          transfers.delete(old)
          if (![...transfers.values()].some(v=>v.receipt===removed.receipt)) removed.receipt?.close?.()
        }
      }
    }
    return {items,adapterComparison}
  }
  async function companion(receipt,items,adapterComparison) {
    const name=receipt.name.replace(/\.json$/,'.transfer.json')
    const json=JSON.stringify({schema:'kessho.export/1',receiptSha256:receipt.sha256,items,adapterComparison},null,2)+'\n'
    await save(name,json)
    return name
  }
  function dispose() {
    for (const item of transfers.values()) item.receipt?.close?.()
    transfers.clear()
  }
  return {config,actions,evidence,linkedEvidence,companion,dispose}
}
