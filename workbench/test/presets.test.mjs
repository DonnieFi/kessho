import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {targets} from '../external.mjs'
import {desktop,digest} from '../studio.mjs'
import {inspectProfile,presetLibrary} from '../presets.mjs'
import {transferChoice,transferRows} from '../ui/presets.js'
import {initialPlan} from '../ui/plan.js'
import {writeSTL} from '../ui/mesh.js'

const t=targets[0],target=t.id
const raw=v=>Buffer.from(' '+JSON.stringify(v)+'\r\n').toString('base64')
const value=v=>JSON.parse(Buffer.from(v,'base64'))
const name='private-studio-name'
function fixture(layer='0.15') {
  const compatibility={compatible_printers:[name]}
  return [
    {type:'machine',name,printer_model:t.printerName,nozzle_diameter:['0.4'],
      machine_start_gcode:'private-start',machine_end_gcode:'private-end',machine_max_speed:'300'},
    {type:'filament',name,filament_type:['PLA'],filament_diameter:['1.75'],...compatibility,
      nozzle_temperature:['210']},
    {type:'process',name:'base',...compatibility,layer_height:'0.25',sparse_infill_density:'30%',enable_support:'0'},
    {type:'process',name:'template',layer_height:'0.2',enable_support:'1',post_process:['private-hook']},
    {type:'process',name,inherits:'base',include:['template'],layer_height:layer,
      ['__proto__']:{sensitive:true},'private-field':{key:'private-value'}}]
}
const inspect=files=>inspectProfile({target,files:files.map(raw)})
const redacted=value=>assert.doesNotMatch(JSON.stringify(value),/private-|__proto__|sensitive|.json|[\\/]/)

test('inheritance, compatibility and the approved overlay are independent',()=>{
  const files=fixture()
  const {merged,summary}=inspect(files)
  assert.equal(merged.process.post_process[0],'private-hook')
  assert.deepEqual(merged.process.__proto__,{sensitive:true})
  assert.equal({}.sensitive,undefined)
  assert.deepEqual(summary.options,{layer:.15,infill:30,support:true})
  assert.equal(summary.compatible,true)
  assert.equal(summary.missing,false)
  assert.ok(summary.counts.unknown&&summary.counts.temperatures&&summary.counts.motion&&summary.counts.scripts)
  redacted(summary)
  const to={target:targets[2],options:initialPlan()}
  const from={...summary,target:t}
  assert.deepEqual(transferChoice(from,to,['layer','support']),{layer:.15,infill:15,support:true})
  for (const key of ['machine_start_gcode','nozzle_temperature','post_process','speed','__proto__','private-field'])
    assert.throws(()=>transferChoice(from,to,[key]))
  for (const patch of [f=>f[0].nozzle_diameter=['0.6'],f=>f[1].compatible_printers=['other'],
    f=>f[2].compatible_printers=['other'],f=>f.splice(3,1)]) {
    const changed=fixture()
    patch(changed)
    const {summary}=inspect(changed)
    assert.ok(!summary.compatible||summary.missing)
    assert.ok(transferRows({...summary,target:t},to).every(row=>row.status==='Unsupported'))
  }
  const unknown=inspect(fixture('private-unsupported')).summary
  assert.equal(unknown.options.layer,null)
  assert.equal(transferRows({...unknown,target:t},to)[0].status,'Unknown')
  redacted(unknown)
  const cycle=fixture()
  cycle[2].inherits=name
  assert.throws(()=>inspect(cycle))
  assert.throws(()=>inspect([...files,files[2]]))
  assert.throws(()=>inspect([...files,{'type':'process',name:'extra'}]))
})

test('native archival is atomic, bounded and never grants slice authority',async()=>{
  const shelf=presetLibrary(targets)
  const files=fixture().map(raw)
  const add={target,files}
  const [s]=await shelf.capturePresets({keep:[],add:[add]})
  assert.throws(()=>shelf.edition(s.id,target))
  for (const invalid of [{target,files:[]},{target,files:[...files,'!']},
    {target,files:[...files,raw({type:'process',name:'x',x:'a'.repeat(1024**2)})]},
    {target:'../path',files},{target,restore:'absent'},{target:targets[1].id,restore:s.id}]) {
    await assert.rejects(shelf.capturePresets({keep:[s.id],add:[add,invalid]}),/Preset unavailable/)
    assert.equal(shelf.comparePresets({a:s.id,b:s.id}).process.changed,0)
  }
  assert.throws(()=>shelf.comparePresets({a:s.id,b:'invalid'}))
  assert.equal(value(files[0]).machine_start_gcode,'private-start')
})

test('signed projects persist the exact private native bytes through diff, revert, branch and restart',async test=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-preset-'))
  test.after(()=>rm(directory,{recursive:true,force:true}))
  const {actions}=desktop({slicers:true},directory)
  const files=fixture().map(raw)
  const other=fixture('0.25')
  other[4]['private-field'].key='private-change'
  const [a,b]=await actions.capturePresets({keep:[],add:[{target,files},{target,files:other.map(raw)}]})
  const diff=await actions.comparePresets({a:a.id,b:b.id})
  assert.equal(diff.process.changed,2)
  assert.equal(diff.process.unknownChanged,1)
  redacted([a,b,diff])
  const exported=await actions.exportPreferences(a.id)
  const choices=await readFile(join(directory,exported.name))
  assert.equal(digest(choices),exported.sha256)
  assert.deepEqual(JSON.parse(choices),{schema:'kessho.preferences/1',target,version:t.version,
    settings:{layer:.15,infill:30,support:true}})
  redacted(JSON.parse(choices).settings)
  await assert.rejects(actions.exportPreferences('../profile'))
  const mesh=Buffer.from(writeSTL(new Float32Array([0,0,0,8,0,0,0,4,0,0,0,0,8,0,0,0,0,3])))
  const input={target,plan:initialPlan(),entries:[],attempts:[],failures:[],
    sourceSha256:digest(mesh),data:mesh.toString('base64'),modelName:'test.stl',
    name:'Test',branch:'A',presets:[a.id,b.id]}
  await assert.rejects(actions.saveProject({...input,edition:a.id}),/Project unavailable/)
  await assert.rejects(actions.saveProject({...input,presets:['forged']}))
  const saved=await actions.saveProject(input)
  const fresh=desktop({slicers:true},directory).actions
  const doc=await fresh.openProject(saved.id)
  assert.deepEqual(doc.presets,[a,b])
  redacted(doc.presets)
  const all=await fresh.capturePresets({keep:input.presets,add:[{target,restore:a.id}]})
  assert.deepEqual(all.slice(0,2),[a,b])
  assert.equal(all[2].restored,a.id)
  const reverted=await fresh.comparePresets({a:a.id,b:all[2].id})
  assert.equal(reverted.process.changed,0)
  const child=await fresh.saveProject({...input,presets:all.map(s=>s.id),branch:'B',parent:saved.id})
  const root=join(directory,'.kessho-projects')
  const manifest=JSON.parse(await readFile(join(root,child.id+'.json')))
  assert.ok(!JSON.stringify(manifest).includes('private-'))
  for (const i of [0,2]) {
    const path=join(root,manifest.presets[i]+'.blob')
    assert.equal((await stat(path)).mode&0o777,0o600)
    const bytes=await readFile(path)
    assert.equal(digest(bytes),manifest.presets[i])
    assert.deepEqual(JSON.parse(bytes).files,files)
  }
  const offline=desktop({},directory).actions
  assert.deepEqual((await offline.openProject(child.id)).presets,all)
  assert.deepEqual((await offline.openProject(saved.id)).presets,[a,b])
  await writeFile(join(root,manifest.presets[2]+'.blob'),'damaged')
  await assert.rejects(offline.openProject(child.id),/Project unavailable/)
  assert.deepEqual(await offline.comparePresets({a:a.id,b:b.id}),diff)
  assert.deepEqual((await offline.openProject(saved.id)).presets,[a,b])
})

test('a damaged preset cannot replace the active imported design on a failed open',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-preset-design-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const {actions}=desktop({slicers:true},directory)
  const open=async kind=>{
    const bytes=execFileSync('/usr/bin/python3',['-IBS',fileURLToPath(new URL('design-fixtures.py',import.meta.url)),kind])
    const d=await actions.inspectDesign({format:'3mf',data:bytes.toString('base64')})
    actions.useDesign({token:d.token,accept:true})
    return {data:d.data,sourceSha256:d.sourceSha256,design:d.token,plan:initialPlan()}
  }
  const [snapshot]=await actions.capturePresets({keep:[],add:[{target,files:fixture().map(raw)}]})
  const saved=await actions.saveProject({...await open('valid'),target,name:'Parts',branch:'A',
    entries:[],attempts:[],failures:[],modelName:'Parts.3mf',presets:[snapshot.id]})
  const root=join(directory,'.kessho-projects')
  const meta=JSON.parse(await readFile(join(root,saved.id+'.json')))
  const current=await open('mirror')
  await writeFile(join(root,meta.presets[0]+'.blob'),'damaged')
  await assert.rejects(actions.openProject(saved.id),/Project unavailable/)
  const result=await actions.saveMesh(current)
  assert.equal(digest(await readFile(join(directory,result.name))),result.sha256)
})
