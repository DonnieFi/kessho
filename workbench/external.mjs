import { exportBytes } from './ui/limits.js'
// Trusted registry. Neither the page nor chat can supply a command, path,
// arbitrary option or native preset. Only tools/install-slicers needs a network.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parseBinaryStl, validateOptions } from './slice.mjs'
import { adapters, printerNames, capabilities } from './ui/adapters.js'
import { layers, fills, fits } from './ui/plan.js'

const run = promisify(execFile)
const helper = fileURLToPath(new URL('./slicers.py',import.meta.url))
const installed = fileURLToPath(new URL('../.local/slicers/',import.meta.url))
const hash = b => createHash('sha256').update(b).digest('hex')
function describe(id) {
  const [slicer,printer] = id.split('-')
  const {name:slicerName,version}=adapters.find(a=>a.id===slicer)
  const printerName=printerNames[printer]
  if (!capabilities(slicer,version,printer).headless) throw Error('Unregistered headless adapter.')
  return {id,printer,slicer,printerName,slicerName,version,label:printerName+' · '+slicerName,
    material:'PLA', nozzleMm:0.4, firstLayerMm:0.2, layers:[...layers], fills:[...fills], supports:true,
    envelopeMm:[215,215,250], ...(printer==='ender3'?{}:{
      buildMm:[256,256,printer==='cc2'?256:250], bedType:'Textured PEI Plate'
    })}
}
export const targets=Object.keys(printerNames).flatMap(printer=>adapters
  .filter(a=>a.launcher==='--slicers'&&a.headless.includes(printer))
  .map(a=>describe(a.id+'-'+printer)))
export const ender = describe('prusa-ender3')

export async function checkInstallation() {
  // Exact digests are checked on private copies at invocation time.
  const files = [...new Set(targets.flatMap(t=>[t.id+'.json',t.slicer+'.AppImage']))]
  for (const file of files) {
    const info=await lstat(join(installed,file)).catch(()=>null)
    if (!info?.isFile() || !info.size)
      throw Error('Missing Studio slicers. Run tools/install-slicers --download first.')
  }
}

async function artifact(path, expected, max) {
  const file=await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const s=await file.stat()
    if (!s.isFile() || s.size<=0 || s.size>max || s.size!==expected.bytes)
      throw Error('Unexpected slicer artifact.')
    const data=await file.readFile()
    if (data.length!==s.size || hash(data)!==expected.sha256)
      throw Error('Slicer artifact identity changed.')
    return data
  } finally {await file.close()}
}

export async function sliceExternal(stl,options,id) {
  return invoke(stl,options,id,null)
}

export async function slicePainted(stl,options,paint) {
  if (!paint) throw Error('Review both volumes first.')
  return invoke(stl,options,'elegoo-cc2',paint)
}

async function invoke(stl,options,id,paint) {
  const target=targets.find(t=>t.id===id)
  if (!target) throw Error('Unsupported printer and slicer combination.')
  const {layer,infill,support}=validateOptions(options)
  const {dimensions,triangles}=parseBinaryStl(stl)
  if (!fits([dimensions.x,dimensions.y,dimensions.z],target))
    throw Error('Model outside the centered preparation envelope.')
  const root=await mkdtemp(join(tmpdir(),'kessho-local-'))
  try {
    await mkdir(join(root,'input'),{mode:0o700})
    await writeFile(join(root,'input/model.stl'),stl,{mode:0o600,flag:'wx'})
    if (paint) await writeFile(join(root,'input/paint.json'),JSON.stringify(paint),{mode:0o600,flag:'wx'})
    const args=['-IB',helper,paint?'elegoo-cc2-painted':id,String(layer),String(infill),support?'1':'0']
    let manifest
    try {
      const {stdout}=await run('/usr/bin/python3',args,{cwd:root,env:{},timeout:100000,
        killSignal:'SIGKILL',maxBuffer:128*1024,encoding:'utf8'})
      manifest=JSON.parse(stdout)
    } catch(e) {
      const detail=String(e.stderr ?? '').trim()
      throw Error(target.slicerName+' · '+(/^[A-Za-z][A-Za-z0-9 ,.\-]{1,139}$/.test(detail)
        ? detail : 'Offline slicing failed. Check the installation and model.'))
    }
    if (manifest.format!==(paint?'kessho-painted/1':'kessho-slice/2') || manifest.target!==id ||
        manifest.input.sha256!==hash(stl) || manifest.input.triangles!==triangles ||
        manifest.slicer.name!==target.slicerName || manifest.slicer.version!==target.version ||
        manifest.preset.printerModel!==target.printerName || manifest.settings.layerHeight!==layer ||
        manifest.settings.infillPercent!==infill || manifest.settings.support!==support)
      throw Error('Slicer did not preserve the selected profile, settings or model.')
    const gcode=await artifact(join(root,'out/plate_1.gcode'),manifest.output,exportBytes)
    const project=await artifact(join(root,'out/project.3mf'),manifest.project,16*1024**2)
    // Keep original native inputs and the complete resolved document on
    // the private side of the bridge. The transfer carries identities only.
    if (paint) {
      const {channels,remap,volumes}=manifest.paint
      if (JSON.stringify(channels)!==JSON.stringify(paint.colours) ||
          JSON.stringify(remap)!==JSON.stringify(paint.remap) ||
          volumes.length!==2||volumes[0].triangles!==paint.first||
          volumes[1].triangles!==triangles-paint.first||manifest.placement.checkedTriangleCorners!==3*triangles)
        throw Error('Painted handoff did not preserve the reviewed volumes.')
      // The verified project embeds every resolved field except its file
      // version. Its two-filament recipe cannot be a single-preset snapshot.
      return {gcode,project,manifest}
    }
    const native={}
    for (const [kind,identity] of Object.entries(manifest.preset.inputs)) {
      if (!['machine','process','filament'].includes(kind)) throw Error('Unexpected profile input.')
      native[kind]=await artifact(join(root,'input',kind+'.json'),identity,1024**2)
    }
    native.effective=await artifact(join(root,'out/effective.json'),manifest.effective,1024**2)
    return {gcode,project,manifest,native}
  } finally {await rm(root,{recursive:true,force:true})}
}
