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
import { layers, fills, fits } from './ui/plan.js'

const run = promisify(execFile)
const helper = fileURLToPath(new URL('./slicers.py',import.meta.url))
const installed = fileURLToPath(new URL('../.local/slicers/',import.meta.url))
const hash = b => createHash('sha256').update(b).digest('hex')
const printers = {cc2:'Elegoo Centauri Carbon 2', p1s:'Bambu Lab P1S', ender3:'Creality Ender-3'}
const engines = {
  elegoo:['ElegooSlicer','1.5.3.5'], orca:['OrcaSlicer','2.5.4'],
  bambu:['Bambu Studio','02.09.02.65'], prusa:['PrusaSlicer','2.9.2']
}
function describe(id) {
  const [slicer,printer] = id.split('-')
  const [slicerName,version] = engines[slicer]
  const printerName = printers[printer]
  return {id,printer,slicer,printerName,slicerName,version,label:printerName+' · '+slicerName,
    material:'PLA', nozzleMm:0.4, firstLayerMm:0.2, layers:[...layers], fills:[...fills], supports:true,
    envelopeMm:[215,215,250], ...(printer==='ender3'?{}:{
      buildMm:[256,256,printer==='cc2'?256:250], bedType:'Textured PEI Plate'
    })}
}
export const targets = ['elegoo-cc2','orca-cc2','bambu-p1s','orca-p1s'].map(describe)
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
    const args=['-IB',helper,id,String(layer),String(infill),support?'1':'0']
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
    if (manifest.format!=='kessho-slice/2' || manifest.target!==id ||
        manifest.input.sha256!==hash(stl) || manifest.input.triangles!==triangles ||
        manifest.slicer.name!==target.slicerName || manifest.slicer.version!==target.version ||
        manifest.preset.printerModel!==target.printerName || manifest.settings.layerHeight!==layer ||
        manifest.settings.infillPercent!==infill || manifest.settings.support!==support)
      throw Error('Slicer did not preserve the selected profile, settings or model.')
    const gcode=await artifact(join(root,'out/plate_1.gcode'),manifest.output,exportBytes)
    const project=await artifact(join(root,'out/project.3mf'),manifest.project,16*1024**2)
    return {gcode,project,manifest}
  } finally {await rm(root,{recursive:true,force:true})}
}
