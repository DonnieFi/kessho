import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp,readFile,writeFile,rm,stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { desktop,digest } from '../studio.mjs'
import { convert } from '../design.mjs'
import { cornerColours } from '../ui/design.js'
import { initialPlan,summary } from '../ui/plan.js'
import { parseSTL } from '../ui/mesh.js'
import { openWindow } from '../host.mjs'

const fixture=kind=>execFileSync('/usr/bin/python3',['-IBS',
  fileURLToPath(new URL('design-fixtures.py',import.meta.url)),kind])
const tmp=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'studio-design-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
const hasStep=existsSync(new URL('../../.local/step',import.meta.url))
const input=d=>({plan:initialPlan(),target:'elegoo-cc2',sourceSha256:d.sourceSha256,
  data:d.data,design:d.token,name:'Original',branch:'A',modelName:'Assembly',
  entries:[],attempts:[],failures:[]})

test('3MF production parts, chained placements, units and per-corner paint',async()=>{
  const {mesh,info,scene}=await convert('3mf',fixture('valid'))
  assert.equal(info.parts.length,2)
  assert.equal(info.parts[0].source,info.parts[1].source)
  assert.equal(info.sourceUnit,'centimeter')
  assert.equal(info.kind,'Build mesh')
  assert.deepEqual(info.minMm,[50,20,0])
  assert.deepEqual(info.maxMm,[70,50,10])
  assert.deepEqual(info.parts[1].colours,['#FF0000','#0000FF'])
  assert.equal(info.triangles,8)
  assert.equal(info.colouredCorners,24)
  assert.deepEqual(summary(parseSTL(mesh),initialPlan()).size,[20,30,10])
  assert.deepEqual([...scene.subarray(-12)],[255,0,0,1,0,0,255,1,0,0,255,1])
  const mirrored=await convert('3mf',fixture('mirror'))
  assert.deepEqual([...mirrored.scene.subarray(-12)],[0,0,255,1,0,0,255,1,255,0,0,1])
  assert.deepEqual(mirrored.info.parts[1].minMm,[50,30,0])
  const base=await convert('3mf',fixture('base'))
  assert.equal(base.info.baseMaterials,true)
  assert.deepEqual(base.info.parts.map(p=>p.colours),[['#98BBDD'],['#98BBDD']])
  assert.equal((await convert('3mf',fixture('native'))).info.kind,'Native project')
})

test('3MF rejects unsafe containers, reference errors, resource abuse and unsupported geometry',async()=>{
  for (const [kind,reason] of Object.entries({
    missing:/Missing model part/,duplicate:/Duplicate paths/,path:/Unsafe archive/,dtd:/DTD/,script:/programs/,
    unit:/length units/,extension:/required 3MF extension/,cycle:/Cyclic/,external:/external/i,
    'bad-index':/Invalid 3MF index/,modifier:/modifier/,copies:/instances/,oversize:/64 MiB/
  })) await assert.rejects(convert('3mf',fixture(kind)),reason,kind)
  await assert.rejects(convert('3mf',Buffer.alloc(16*1024**2+1)),/Invalid/)
  await assert.rejects(convert('3mf',Buffer.from('not a package')),/Damaged/)
  await assert.rejects(convert('step',Buffer.from('data'),'/nonexistent/kessho/step'),/tools\/install-step/)
})

async function roundTrip(t,format,raw) {
  const dir=await tmp(t)
  const store=desktop({},dir).actions
  const imported=await store.inspectDesign({format,data:raw.toString('base64')})
  const {token,info}=imported
  assert.equal(imported.original,digest(raw))
  await assert.rejects(store.saveProject(input(imported)),/Project unavailable/)
  store.useDesign({token,accept:true})
  const saved=await store.saveProject(input(imported))
  const immutable=join(dir,'.kessho-projects',imported.original+'.blob')
  assert.deepEqual(await readFile(immutable),raw)
  assert.equal((await stat(immutable)).mode&0o777,0o600)
  const fresh=desktop({},dir).actions
  const opened=await fresh.openProject(saved.id)
  assert.deepEqual(opened.design.info,info)
  assert.equal(opened.data,imported.data)
  assert.equal(opened.design.original,imported.original)
  assert.equal(opened.design.colours,imported.colours)
  assert.equal(opened.design.sourceSha256,imported.sourceSha256)
  assert.notEqual(opened.design.token,token)
  await assert.rejects(fresh.saveMesh(input(imported)),/stale design/)
  const current={...input(imported),design:opened.design.token}
  await assert.rejects(fresh.saveMesh({...current,design:undefined}),/stale design/)
  const model=await fresh.saveMesh(current)
  assert.equal(digest(await readFile(join(dir,model.name))),model.sha256)
  const pending=await fresh.inspectDesign({format:'3mf',data:fixture('valid').toString('base64')})
  fresh.useDesign({token:pending.token,accept:false})
  assert.throws(()=>fresh.useDesign({token:pending.token,accept:true}),/stale design/)
  await fresh.saveMesh(current)
  await writeFile(immutable,'modified')
  await assert.rejects(fresh.openProject(saved.id),/Project unavailable/)
  await fresh.saveMesh(current)
  return imported
}

test('native sliced 3MF is inert and the original and exact inspection scene survive a restart',async t=>{
  const design=await roundTrip(t,'3mf',fixture('sliced'))
  assert.equal(design.info.kind,'Sliced plate')
  assert.equal(design.info.settings,true)
  assert.equal(design.info.embeddedToolpaths,true)
  assert.deepEqual([...cornerColours(design).subarray(0,9)],[1,0,0,0,0,1,0,0,1])
})

test('optional XDE reader preserves STEP instances, colour and curved features on reopen',
  {skip:!hasStep&&'Run tools/install-step for the optional CAD checks.'},async t=>{
    const raw=fixture('step')
    const {info,data}=await roundTrip(t,'step',raw)
    assert.equal(info.sourceUnit,'millimetre')
    assert.deepEqual(info.parts.map(p=>p.name),['Foot','Foot','Pin'])
    assert.equal(info.parts[0].source,info.parts[1].source)
    assert.deepEqual(info.parts.map(p=>p.colours),[['#FF0000'],['#FF0000'],['#0000FF']])
    assert.deepEqual(info.parts[1].minMm,[20,0,0])
    assert.deepEqual(info.parts[2].minMm,[2,3,4])
    assert.deepEqual(info.parts[2].maxMm,[8,9,12])
    assert.ok(info.parts[2].triangles>64)
    assert.deepEqual(info.tessellation,{linearMm:.05,angularRad:.35,relative:false})
    assert.deepEqual(summary(parseSTL(Buffer.from(data,'base64')),initialPlan()).size,[30,12,12])
    assert.deepEqual((await convert('step',raw)).mesh,Buffer.from(data,'base64'))
    await assert.rejects(convert('step',Buffer.from('ISO-10303-21;REFERENCE;END-ISO-10303-21;')),/External/)
    await assert.rejects(convert('step',Buffer.from('not CAD')),/Part 21/)
  })

test('Studio reviews losses before switching designs and reopens the saved scene at 720p',
  {timeout:75000},async t=>{
    const directory=await tmp(t)
    const {browser,page,denied}=await openWindow({headless:true,directory,studio:{},
      viewport:{width:1280,height:720}})
    t.after(()=>browser.close())
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(15000)
    const btn=name=>page.getByRole('button',{name,exact:true})
    const upload=(name,buffer)=>page.locator('#stl').setInputFiles({name,mimeType:'application/octet-stream',buffer})
    const snapshot=()=>page.evaluate(()=>window.kesshoAgent.snapshot())
    const original=fixture('sliced')
    await btn('Open model').waitFor()
    await upload('pair.3mf',original)
    await btn('Use geometry only').waitFor()
    const popup=page.locator('dialog[open]')
    assert.match(await popup.innerText(),/Embedded toolpaths/)
    assert.match(await popup.innerText(),/#FF0000 #0000FF/)
    assert.equal(await popup.evaluate(e=>e.scrollWidth<=e.clientWidth),true)
    assert.ok(await btn('Use geometry only').evaluate(e=>e.getBoundingClientRect().bottom<=e.closest('dialog').getBoundingClientRect().bottom))
    assert.equal(await snapshot(),null)
    await btn('Use geometry only').click()
    await page.locator('.plate-view[data-ready=true]').waitFor()
    const before=await snapshot()
    assert.deepEqual(before.size,[20,30,10])
    assert.equal(JSON.stringify(before).includes('Prism'),false)
    await btn('Local projects').click()
    assert.equal(await page.getByLabel('Project name',{exact:true}).inputValue(),'pair')
    await btn('Save project').click()
    await page.getByText(/Saved pair/).waitFor()
    await upload('other.3mf',fixture('valid'))
    await btn('Replace model').click()
    await btn('Cancel import').click()
    assert.deepEqual(await snapshot(),before)
    await upload('broken.3mf',fixture('external'))
    await btn('Replace model').click()
    await page.getByText(/Couldn’t open 3MF/).waitFor()
    assert.deepEqual(await snapshot(),before)
    if (hasStep) {
      await upload('sample.stp',fixture('step'))
      await btn('Replace model').click()
      await btn('Use geometry only').waitFor()
      assert.match(await popup.innerText(),/0.05 mm/)
      await btn('Use geometry only').click()
      await page.locator('.partInfo').getByText(/triangles · STEP/).waitFor()
      assert.deepEqual((await snapshot()).size,[30,12,12])
    }
    await btn('Local projects').click()
    await page.locator('.revisionRow').first().click()
    if (hasStep) await btn('Open without saving').click()
    await page.locator('.partInfo').getByText(/triangles · 3MF/).waitFor()
    await btn('Source details').click()
    assert.equal((await snapshot()).sourceSha256,before.sourceSha256)
    assert.match(await popup.innerText(),/Embedded toolpaths/)
    await popup.locator('summary').click()
    assert.ok((await popup.innerText()).includes(digest(original)))
    await btn('Done').click()
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
  })
