import {test} from 'node:test'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {session} from '../bridge.mjs'
import {openWindow} from '../host.mjs'
import {desktop,digest,materialize} from '../studio.mjs'
import {targets,sliceExternal,checkInstallation} from '../external.mjs'
import {initialPlan} from '../ui/plan.js'
import {writeSTL} from '../ui/mesh.js'
import {hasPreviewPath,project} from '../ui/projection.js'
import {commonHeights} from '../ui/path-diff.js'

// Splitting one corner leaves the bounds and triangle count unchanged.
function box(split=false) {
  const vertices=[[-8,-6],[8,-6],[8,6],[-8,6]].map(([x,y])=>[x,y,0])
  vertices.push(...vertices.map(([x,y])=>[x,y,2]))
  const faces=[[0,3,2],[2,1,0],[4,5,6],[6,7,4],[0,1,5],[5,4,0],
    [1,2,6],[6,5,1],[2,3,7],[7,6,2],[3,0,4],[4,7,3]]
  const points=faces.flat().flatMap(i=>vertices[i])
  if (split) points[3]+=1.5
  return Buffer.from(writeSTL(Float32Array.from(points)))
}
const source=box(),plan=initialPlan()
const options={layer:plan.layer,infill:plan.infill,support:plan.support}
const input={data:source.toString('base64'),plan,sourceSha256:digest(source)}

test('external slicing is opt-in and requires a supported combination and exact options',async()=>{
  assert.equal(desktop({},'.').actions.slicePlate,undefined)
  const {actions,config,evidence}=desktop({slicers:true},'.')
  assert.deepEqual(config.targets.map(t=>t.id),['elegoo-cc2','orca-cc2','bambu-p1s','orca-p1s'])
  assert.equal(config.model,null)
  for (const id of [undefined,'orca','bambu-cc2','prusa-ender3','../slicer',{id:'bambu-p1s'}]) {
    await assert.rejects(actions.slicePlate({...input,target:id}),/supported/)
    await assert.rejects(sliceExternal(source,options,id),/Unsupported/)
  }
  for (const bad of [{infill:16},{layer:.19},{support:1},{post_process:'x'}])
    await assert.rejects(sliceExternal(source,{...options,...bad},'orca-p1s'))
  await assert.rejects(sliceExternal(Buffer.from('broken'),options,'bambu-p1s'),/Binary STL/)
  await assert.rejects(actions.slicePlate({...input,target:'orca-p1s',sourceSha256:'unknown'}),/identity/)
  assert.throws(()=>evidence(['fake'],[input.sourceSha256]),/Stale/)
  await assert.rejects(actions.exportProject({link:'fake',sha256:input.sourceSha256}),/Stale/)
})

const real={skip:process.env.KESSHO_TEST_SLICERS==='1'?false:'set KESSHO_TEST_SLICERS=1 with installed engines',timeout:240000}
test('pinned Bambu layer height follows command line, loaded settings, then 3MF',real,()=>{
  const file=fileURLToPath(new URL('./preset-precedence.py',import.meta.url))
  const result=execFileSync('/usr/bin/python3',['-IB',file],{input:source,timeout:240000})
  assert.deepEqual(JSON.parse(result),[{winner:'cli',layer:'0.25'},
    {winner:'loaded',layer:'0.2'},{winner:'3mf',layer:'0.15'}])
})

for (const printer of ['cc2','p1s']) {
  test('real '+printer+' pair verifies a shared pose and saves only accepted artifacts',real,async t=>{
    await checkInstallation()
    const dir=await mkdtemp(join(tmpdir(),'kessho-real-'))
    t.after(()=>rm(dir,{recursive:true,force:true}))
    const {actions,evidence,linkedEvidence,companion,dispose}=desktop({slicers:true},dir)
    t.after(dispose)
    const pose=materialize(input).manifest
    const pair=targets.filter(t=>t.printer===printer)
    const sides=[]
    for (const target of pair) sides.push(await actions.slicePlate({...input,target:target.id}))
    const links=sides.map(s=>s.link),hashes=sides.map(s=>s.sha256)
    assert.equal(sides.length,2)
    assert.notEqual(hashes[0],hashes[1])
    assert.throws(()=>evidence(links,hashes.toReversed()),/Stale/)
    await assert.rejects(actions.exportSlice({link:links[0],sha256:hashes[0]}),/Stale/)
    const viewer=session(dir,{processDetails:true})
    const {token,json}=await viewer.analyze({inputs:sides.map(s=>s.bytes),
      profiles:pair.map(({slicer,printer})=>({slicer,printer}))})
    const {jobs,comparison}=JSON.parse(json)
    const {items,adapterComparison:review}=linkedEvidence(links,hashes,jobs,Buffer.from(json))
    assert.deepEqual(review.scope,{source:true,printer:true,pose:true,requested:true})
    assert.ok(review.sides.every(s=>s.profile==='verified'))
    assert.equal(review.counts.overlays.equal,6)
    for (const group of ['machine','process','filament']) {
      const stock=review.counts.defaults[group]
      assert.ok(stock.changed+stock.onlyA+stock.onlyB>0)
      assert.ok(review.counts.sent[group].equal>0)
    }
    assert.ok(review.counts.effective.changed>0)
    assert.doesNotMatch(JSON.stringify(review),/post_process|gcode|machine_name|\.json/)
    const reversed=linkedEvidence(links.toReversed(),hashes.toReversed(),jobs.toReversed()).adapterComparison
    assert.equal(reversed.counts.effective.onlyA,review.counts.effective.onlyB)
    assert.equal(reversed.counts.effective.changed,review.counts.effective.changed)
    const mixed=linkedEvidence([null,links[1]],hashes,jobs)
    assert.equal(mixed.adapterComparison,undefined)
    const docs=jobs.map((job,i)=>project(job,{bytes:Buffer.from(sides[i].bytes,'base64')}))
    const levels=commonHeights(docs)
    assert.equal(levels.length,10)
    assert.equal(levels[0].z,200000)
    assert.ok(comparison.different.includes(printer==='cc2'?'machine_load_filament_time':'seam_gap'))
    for (const [i,job] of jobs.entries()) {
      const link=links[i],item=items[i],target=pair[i]
      assert.equal(job.sha256,hashes[i])
      assert.equal(job.state,'partial')
      assert.equal(job.layers.length,10)
      assert.ok(hasPreviewPath(job))
      assert.ok(job.declared_s>0 && job.declared_micro_g>0)
      assert.equal(item.sourceSha256,input.sourceSha256)
      assert.equal(item.posedSha256,pose.posedSha256)
      assert.equal(item.adapter.input.sha256,pose.posedSha256)
      assert.equal(item.adapter.placement.checkedTriangleCorners,36)
      assert.equal(item.adapter.preset.printerModel,target.printerName)
      assert.equal(item.adapter.slicer.version,target.version)
      const resolved=item.adapter.settings
      assert.equal(resolved.layerHeight,plan.layer)
      assert.equal(resolved.infillPercent,plan.infill)
      assert.equal(resolved.support,false)
      assert.equal(resolved.arcFitting,false)
      assert.equal(resolved.outerWallSpeed,printer==='cc2'?160:200)
      assert.equal(resolved.innerWallSpeed,printer==='cc2'?200:300)
      assert.equal(resolved.maxVolumetricSpeed,21)
      for (const [key,value] of Object.entries({
        initial_layer_print_height:resolved.firstLayerHeight,sparse_infill_density:plan.infill+'%',
        machine_load_filament_time:resolved.loadSeconds,seam_gap:resolved.seamGap,
        outer_wall_speed:resolved.outerWallSpeed,inner_wall_speed:resolved.innerWallSpeed
      })) {
        const fields=job.facts.filter(f=>f.key===key)
        assert.equal(fields.length,1,key)
        const [f]=fields
        assert.equal(f.value,String(value))
        assert.equal(docs[i].source[f.line-1],'; '+key+' = '+value)
      }
      assert.equal(item.adapter.output.sha256,hashes[i])
      await assert.rejects(actions.exportProject({link,sha256:hashes[i]}),/Stale/)
      for (const [save,sha256] of [[actions.exportSlice,hashes[i]],[actions.exportProject,sides[i].projectSha256]]) {
        const saved=await save({link,sha256})
        const path=join(dir,saved.name)
        assert.equal(digest(await readFile(path)),sha256)
        assert.equal((await stat(path)).mode & 0o777,0o600)
      }
    }
    assert.equal(comparison.declared_s,jobs[1].declared_s-jobs[0].declared_s)
    assert.equal(comparison.declared_micro_g,jobs[1].declared_micro_g-jobs[0].declared_micro_g)
    if (printer==='p1s') for (const key of ['changes','advance_nm','estimated_g','priced'])
      assert.equal(comparison[key],null)
    const receipt=await viewer.save(token)
    const file=await companion(receipt,items,review)
    const summary=JSON.parse(await readFile(join(dir,file)))
    assert.deepEqual(summary.items,items)
    assert.deepEqual(summary.adapterComparison,review)
    assert.equal(summary.receiptSha256,digest(Buffer.from(json)))
    assert.equal(digest(source),input.sourceSha256)
  })
}
test('a silent repair is rejected even at unchanged extents and triangle count',real,async()=>{
  await assert.rejects(sliceExternal(box(true),options,'orca-cc2'),/changed the mesh or pose/)
})

test('real Studio matrix keeps the first and last exports tied to one pose',real,async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-matrix-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const {page,browser,denied}=await openWindow({directory,headless:true,studio:{slicers:true}})
  t.after(()=>browser.close())
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const btn=name=>page.getByRole('button',{name,exact:true})
  await page.locator('#stl').setInputFiles({name:'Box.stl',mimeType:'model/stl',buffer:source})
  await btn('Slicer matrix').click()
  assert.equal(await btn('Run matrix').innerText(),'Run 12 jobs')
  await btn('Run matrix').click()
  const status=page.locator('.matrixTools [role=status]')
  await status.waitFor({timeout:210000})
  assert.equal(await status.innerText(),'12 of 12 ready',await page.locator('dialog').innerText())
  await page.locator('.matrixScroll input[name=matrix-A]').first().check()
  await page.locator('.matrixScroll input[name=matrix-B]').nth(11).check()
  await btn('Compare A and B in 3D').click()
  await btn('Ask about this comparison').waitFor()
  assert.equal(await btn('Overlay layer paths').count(),0)
  await btn('Export report').click()
  await page.getByRole('heading',{name:'Receipt saved'}).waitFor()
  const name=await page.locator('dialog > b').innerText()
  const receipt=await readFile(join(directory,name))
  const meta=JSON.parse(await readFile(join(directory,name.replace('.json','.transfer.json'))))
  assert.equal(digest(receipt),meta.receiptSha256)
  assert.deepEqual(meta.items.map(x=>x.adapter.target),['elegoo-cc2','orca-p1s'])
  assert.deepEqual(meta.items.map(x=>x.plan.layer),[.2,.25])
  assert.deepEqual(meta.items.map(x=>x.sourceSha256),[digest(source),digest(source)])
  assert.equal(meta.items[0].posedSha256,meta.items[1].posedSha256)
  assert.deepEqual(meta.items.map(x=>x.gcodeSha256),JSON.parse(receipt).jobs.map(j=>j.sha256))
  await page.keyboard.press('Escape')
  await btn('Prepare').click()
  await btn('Local projects').click()
  await btn('Save project').click()
  await page.locator('body:not(.building) .poseBar').waitFor()
  await browser.close()
  assert.deepEqual(errors,[])
  assert.deepEqual(denied,[])

  const again=await openWindow({directory,headless:true,studio:{slicers:true}})
  t.after(()=>again.browser.close())
  const other=again.page
  other.on('pageerror',e=>errors.push(e.message))
  const click=name=>other.getByRole('button',{name,exact:true}).click()
  const snapshot=()=>other.evaluate(()=>window.kesshoAgent.snapshot())
  await other.evaluate(()=>{
    window.runs=[]
    const run=window.sliceMatrixRow
    window.sliceMatrixRow=input=>{window.runs.push(input.target);return run(input)}
  })
  await click('Local projects')
  await other.locator('.revisionRow').click()
  await click('Slicer matrix')
  const ready=other.locator('.matrixTools [role=status]')
  assert.equal(await ready.innerText(),'12 of 12 ready')
  await other.locator('[name=matrix-A]').first().check()
  await other.locator('[name=matrix-B]').nth(11).check()
  await click('Compare A and B in 3D')
  await click('Export report')
  await other.getByRole('heading',{name:'Receipt saved'}).waitFor()
  const archive=await other.locator('dialog > b').innerText()
  assert.deepEqual(await readFile(join(directory,archive)),receipt)
  const restored=JSON.parse(await readFile(join(directory,archive.replace('.json','.transfer.json'))))
  assert.ok(restored.items.every(row=>row.archived && row.originalReceiptSha256))
  assert.deepEqual(restored.items.map(x=>x.gcodeSha256),meta.items.map(x=>x.gcodeSha256))
  assert.deepEqual(await other.evaluate(()=>window.runs),[])
  await other.keyboard.press('Escape')
  await click('Prepare')
  assert.equal((await snapshot()).comparison.b.target,'orca-p1s')

  // Replace just B. The previous pair no longer describes the active history.
  await click('Slicer matrix')
  await click('New matrix')
  for (const label of ['CC2 · ElegooSlicer','CC2 · OrcaSlicer','P1S · Bambu Studio','Use setup 1','Use setup 2'])
    await other.getByLabel(label,{exact:true}).uncheck()
  await click('Run matrix')
  await ready.filter({hasText:'1 of 1 ready'}).waitFor({timeout:90000})
  assert.deepEqual(await other.evaluate(()=>window.runs),['orca-p1s'])
  assert.equal((await snapshot()).comparison,undefined)
  await click('Show all recent slices')
  assert.equal(await ready.innerText(),'12 of 12 ready')
  await click('Show last run')
  assert.equal(await ready.innerText(),'1 of 1 ready')
  assert.deepEqual(again.denied,[])
  assert.deepEqual(errors,[])
})

test('preset history, both printer directions and archived native inputs survive a real Studio restart',real,async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-preset-browser-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const errors=[]
  let page
  async function start() {
    const app=await openWindow({directory,headless:true,studio:{slicers:true},viewport:{width:1080,height:720}})
    t.after(()=>app.browser.close())
    page=app.page
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.message))
    return app
  }
  const first=await start()
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const field=name=>page.getByLabel(name,{exact:true})
  const snapshot=()=>page.evaluate(()=>window.kesshoAgent.snapshot())
  const close=()=>page.keyboard.press('Escape')
  const ready=()=>page.locator('body:not(.building) .poseBar').waitFor()
  const assertFit=async()=>assert.ok(await page.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth&&d.scrollHeight<=d.clientHeight))
  const take=async()=>{
    await click('Preset history')
    await click('Take snapshot')
    await field('Selected preset').waitFor()
    await page.getByText(/unknown fields differ/).waitFor()
    await assertFit()
  }
  const confirm=async()=>{
    await click('Confirm transfer')
    await ready()
  }
  await page.locator('#stl').setInputFiles({name:'Box.stl',mimeType:'model/stl',buffer:source})
  await click('Slice plate')
  await page.getByRole('button',{name:'Save G-code',exact:true}).waitFor({timeout:90000})
  await click('Prepare')
  const original=await snapshot()
  assert.equal(original.target,'elegoo-cc2')
  assert.ok(original.slice)
  await take()
  await page.getByText('Verified slicer inputs and resolved settings').waitFor()
  await close()
  await field('Layer height').selectOption('0.15')
  await field('Infill').selectOption('30')
  await field('Supports').selectOption('true')
  await take()
  await page.getByText('Requested overlay · no slice attached').waitFor()
  assert.equal(await field('Selected preset').locator('option').count(),2)
  assert.match(await page.locator('.presetDiff table').first().innerText(),/0\.20 mm.*0\.15 mm/)
  await field('Selected preset').selectOption({index:1})
  await click('Revert to preset')
  const edited=await snapshot()
  await click('Cancel')
  assert.deepEqual(await snapshot(),edited)
  await click('Preset history')
  await field('Selected preset').selectOption({index:1})
  await click('Revert to preset')
  await click('Confirm revert')
  await ready()
  const reverted=await snapshot()
  assert.deepEqual(reverted.plan,original.plan)
  assert.equal(reverted.slice,null,'same plan in a new revision must not revive a prior match')
  await click('Undo')
  assert.deepEqual((await snapshot()).plan,edited.plan)
  await field('Printer').selectOption('p1s')
  await assertFit()
  assert.equal(await field('Printer').inputValue(),'cc2')
  const tentative=await snapshot()
  await field('Transfer Layer height').check()
  await click('Cancel')
  assert.deepEqual(await snapshot(),tentative)
  assert.equal(await field('Printer').inputValue(),'cc2')
  await field('Printer').selectOption('p1s')
  assert.ok(!await field('Transfer Layer height').isChecked())
  await close()
  assert.deepEqual(await snapshot(),tentative)
  await field('Printer').selectOption('p1s')
  await field('Transfer Layer height').check()
  await confirm()
  const p1s=await snapshot()
  assert.equal(p1s.target,'bambu-p1s')
  assert.deepEqual(p1s.plan,{...initialPlan(),layer:.15})
  await field('Infill').selectOption('20')
  await field('Printer').selectOption('cc2')
  await field('Transfer Infill').check()
  await confirm()
  const cc2=await snapshot()
  assert.equal(cc2.target,'elegoo-cc2')
  assert.deepEqual(cc2.plan,{...initialPlan(),layer:.15,infill:20,support:true})
  assert.equal(cc2.slice,null)
  assert.equal(await page.locator('.pastSlice').count(),1)

  // Archive arbitrary content with a private name. No input or filename is
  // handed to a slicer or into the visible history.
  const name='private-machine'
  const json=[{type:'machine',name,printer_model:targets[0].printerName,nozzle_diameter:['0.4']},
    {type:'process',name,compatible_printers:[name],layer_height:'0.25',enable_support:'0',
      sparse_infill_density:'10%',post_process:['private-script'],'private-key':'private-value'},
    {type:'filament',name,compatible_printers:[name],filament_type:['PLA'],filament_diameter:['1.75']}]
  await click('Preset history')
  await page.locator('dialog input[type=file]').setInputFiles(json.map((obj,i)=>
    ({name:'private-'+i+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))})))
  await page.getByText(/Archive only/).waitFor()
  assert.doesNotMatch(await page.locator('dialog').innerText(),/private-/)
  assert.deepEqual(await snapshot(),cc2)
  await click('Restore private archive')
  await click('Confirm archive restore')
  await page.getByText(/Archive only/).waitFor()
  assert.deepEqual(await snapshot(),cc2)
  const size=await field('Selected preset').locator('option').count()
  await click('Export preferences')
  await click('Save reviewed preferences')
  await page.getByRole('heading',{name:'Preferences saved'}).waitFor()
  const exported=await page.locator('dialog > b').innerText()
  assert.deepEqual(JSON.parse(await readFile(join(directory,exported))),
    {schema:'kessho.preferences/1',target:cc2.target,version:targets[0].version,settings:{layer:.25,infill:10,support:false}})
  await close()
  await click('Local projects')
  await click('Save project')
  await ready()
  await first.browser.close()
  assert.deepEqual(first.denied,[])

  const second=await start()
  await click('Local projects')
  await page.locator('.revisionRow').click()
  await ready()
  assert.equal((await snapshot()).slice,null)
  assert.deepEqual((await snapshot()).plan,cc2.plan)
  await click('Preset history')
  assert.equal(await field('Selected preset').locator('option').count(),size)
  assert.doesNotMatch(await page.locator('dialog').innerText(),/private-/)
  await close()
  await page.locator('.pastSlice').click()
  assert.deepEqual((await snapshot()).slice,original.slice)
  await take()
  await page.getByText('Verified slicer inputs and resolved settings').waitFor()
  assert.deepEqual(second.denied,[])
  assert.deepEqual(errors,[])
})
