// Trust the authenticated scene and recomputed placement. Neither a browser
// palette nor a label, path or file extension establishes an assignment.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
const hash=value=>createHash('sha256').update(value).digest('hex')
const check=(ok,message)=>{if (!ok) throw Error(message??'Painted plan changed. Save and review the revision again.')}

export function palette(info,bytes) {
  check(info.format==='3MF'&&info.kind==='Build mesh'&&!info.settings&&!info.embeddedToolpaths&&
    info.warnings.length===1&&info.warnings[0].startsWith('The posed STL and standard slice ')&&
    info.parts.length===2&&info.unit==='mm'&&Number.isInteger(info.triangles)&&info.triangles<=25000&&info.triangles*3===info.colouredCorners&&
    bytes.length===info.triangles*12,
    'Use a build-only 3MF with two fully painted volumes, no omitted properties and up to 25,000 triangles.')
  let offset=0
  const colours=info.parts.map(p=>{
    check(Number.isInteger(p.triangles)&&p.triangles>0&&p.colours.length===1&&!p.moreColours&&/^#[A-F0-9]{6}$/.test(p.colours[0]),
      'Each volume needs a single opaque colour. Gradients and mixed faces cannot be transferred.')
    const rgb=Number.parseInt(p.colours[0].slice(1),16)
    for (let i=0;i<p.triangles*3;i++,offset+=4)
      check(offset+4<=bytes.length&&bytes.readUIntBE(offset,3)===rgb&&bytes[offset+3]===1)
    return p.colours[0]
  })
  check(offset===bytes.length&&colours[0]!==colours[1],'Use two distinct opaque colours.')
  return colours
}

export function paintPlan(scene,manifest,revision,edition,swap) {
  check(typeof swap==='boolean'&&manifest.design?.sceneSha256===hash(scene))
  const end=scene.indexOf(10)
  check(end>0&&end<=512*1024)
  const info=JSON.parse(scene.subarray(0,end))
  const colours=palette(info,scene.subarray(end+1))
  check(info.triangles===manifest.triangles&&manifest.boundsMm.length===3&&
    manifest.boundsMm.every(v=>Number.isFinite(v)&&v>0&&v<=80),
    'Keep the placed badge within 80 mm on each axis for this tower placement.')
  const remap=swap?[2,1]:[1,2]
  const review={schema:'kessho.paint/1',revision,edition,target:'elegoo-cc2',swap,
    plan:manifest.plan,originalSha256:manifest.design.originalSha256,sceneSha256:manifest.design.sceneSha256,
    sourceSha256:manifest.sourceSha256,posedSha256:manifest.posedSha256,
    sourceUnit:info.sourceUnit,boundsMm:manifest.boundsMm,triangles:manifest.triangles,
    parts:info.parts.map((p,i)=>({source:p.source,triangles:p.triangles,
      colour:colours[i],logical:remap[i]-1,assigned:colours[remap[i]-1]})),
    loss:'Two rigid mesh volumes and their logical PLA assignments only. Source names, material properties, metadata and source placements are replaced by the reviewed pose and pinned CC2 settings. Physical trays are unknown.'}
  return {review,signature:hash(JSON.stringify(review)),request:{first:info.parts[0].triangles,colours,remap}}
}

export function verifyHandoff(plan,transfer) {
  const {adapter,handoff}=transfer
  check(equal(plan.review,handoff)&&adapter.format==='kessho-painted/1'&&
    adapter.target===handoff.target&&adapter.input.sha256===handoff.posedSha256&&
    adapter.output.sha256===transfer.gcodeSha256&&adapter.placement.checkedTriangleCorners===3*handoff.triangles&&
    equal(adapter.paint.remap,plan.request.remap)&&equal(adapter.paint.channels,plan.request.colours)&&
    adapter.paint.volumes.length===2)
  for (const [i,p] of handoff.parts.entries()) {
    const actual=adapter.paint.volumes[i]
    check(['triangles','colour','logical','assigned'].every(k=>p[k]===actual[k]))
  }
}
