// Explicit private regression. Reads the sealed reference without modifying it.
// The optional batch replay requires the isolated, pinned Elegoo adapter.
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {session} from './bridge.mjs'
import {openWindow} from './host.mjs'
import {desktop,digest} from './studio.mjs'
import {parseSTL,poseMesh,writeSTL} from './ui/mesh.js'
import {initialPlan} from './ui/plan.js'

const args=process.argv.slice(2)
if (!(args[0]==='--badge'&&args[1]&&args.length===2||args[0]==='--native'&&args.length===1||
    args[0]==='--badge'&&args[1]&&args.length===3&&args[2]==='--native'))
  throw Error('usage: node workbench/verify-scenarios.mjs --badge DIR [--native] or --native')
const directory=await mkdtemp(join(tmpdir(),'kessho-scenarios-'))
const side=(setting,copies=1)=>({copies,good:copies,labour_min:null,setting})
const assumed={output:'assumed',controls:'reviewed',compatible_flush:false}
const metric=(r,key)=>r.metrics.find(m=>m.key===key)
const close=(v,expected)=>assert.ok(v!=null&&Math.abs(v-expected)<1e-9)
function guard(r) {
  assert.equal(r.schema,'kessho.scenarios/1')
  assert.deepEqual(r.limits,[])
  assert.deepEqual(r.different,[])
  assert.deepEqual(r.jobs.map(j=>j.state),['partial','partial'])
  for (const j of r.jobs) {
    assert.equal(j.printer,'cc2')
    assert.equal(j.slicer,'elegoo')
    assert.equal(j.quality,'unknown')
    assert.equal(j.pricing,'explicit-advance-only')
    assert.equal(j.measured_cost,null)
    assert.equal(j.measured_waste_g,null)
    assert.equal(j.hidden_purge_g,null)
    assert.equal(j.marked_model_support_flush_mm,null)
  }
  for (const p of [r.plan.a,r.plan.b]) {
    assert.equal(p.observed_good,null)
    assert.equal(p.labour_min,null)
  }
}
async function badge(root) {
  const raw=await readFile(join(root,'manifest.json'))
  assert.equal(digest(raw),'52e74b94ab564f20f86886140d6be06742525ef75cb95f17af9d3b1ba5c1aa45')
  const sealed=JSON.parse(raw)
  const examples=[]
  for (const k of ['A','B']) {
    for (const f of ['effective.json','machine.json','process.json','pla-0.json','pla-1.json'])
      assert.equal(sealed.A[f],sealed.B[f])
    // The sealed subset includes these two files per side. Ancestor
    // configuration identities come from the pinned generation manifest.
    for (const name of ['effective.json','out/plate_1.gcode']) {
      const sha=sealed[k][name]
      const bytes=await readFile(join(root,k,name))
      assert.equal(digest(bytes),sha,'Sealed input changed')
      if (name==='out/plate_1.gcode') examples.push({bytes,name:k+'.gcode',title:'Plate '+k})
    }
  }
  assert.equal(examples.length,2)
  const inputs=examples.map(item=>item.bytes.toString('base64'))
  const api=session(directory,{withInsights:true})
  const project=({token,wire})=>({token,hash:digest(wire)})
  const {token,hash}=await api.analyze({inputs,rate:'20'},project)
  assert.equal(hash,'fbad26775a31e8f893a2305a266fac27e49dd32d028e9c21cd9320a2b896c7ef')
  const plan={...assumed,factor:'pose',a:side('flat'),b:side('edge')}
  const {record}=await api.scenario({token,plan})
  assert.equal(record.receiptSha256,hash)
  const r=record.report
  guard(r)
  assert.deepEqual(r.jobs.map(j=>[j.layers,j.mixed_layers,j.change_line,j.flush_into_support.enabled]),
    [[16,0,8585,true],[80,40,8644,true]])
  assert.deepEqual(r.jobs.map(j=>j.request_line),[8585,8644])
  assert.deepEqual(metric(r,'declared_s').per_good,{a:531,b:4952,delta:4421})
  assert.deepEqual(metric(r,'changes').per_good,{a:1,b:40,delta:39})
  for (const [key,d] of Object.entries({tower_mm:793.3095,advance_mm:831.52687,declared_g:20.55,
    request_mm:6004.708,priced:.050001412733})) close(metric(r,key).per_good.delta,d)
  const alternate=await api.analyze({inputs,rate:'20',tower:'unknown'},project)
  const unknown=(await api.scenario({token:alternate.token,plan})).record.report
  assert.equal(unknown.tower_policy,'unknown')
  assert.equal(metric(unknown,'declared_s').plate.delta,4421)
  for (const key of ['changes','advance_mm','request_mm','priced']) assert.equal(metric(unknown,key).plate.delta,null)
  assert.ok(unknown.metrics.every(m=>m.per_good.delta===null))
  const {page,browser,denied}=await openWindow({headless:true,directory,examples,initial:{ids:[0,1],rate:'20'}})
  try {
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(30000)
    const btn=name=>page.getByRole('button',{name,exact:true})
    const field=name=>page.getByLabel(name,{exact:true})
    await btn('Compare').click()
    await btn('Scenario study').click()
    await field('Changed factor').selectOption('pose')
    for (const [name,setting] of [['A','flat'],['B','edge']]) {
      await field('Setting '+name).selectOption(setting)
      await field('Planned units '+name).fill('1')
      await field('Assumed good '+name).fill('1')
    }
    await field('Output equivalence').selectOption('assumed')
    await field('Control review').selectOption('reviewed')
    await field('Confirm both plates').check()
    await btn('Review study').click()
    await btn('Save study').waitFor()
    assert.match(await page.locator('[data-study=changes]').innerText(),/\+39/)
    assert.match(await page.locator('[data-study=priced]').innerText(),/\+0\.050001 CAD/)
    await page.locator('.scenarioBody summary').click()
    assert.ok((await page.locator('dialog').innerText()).includes(hash))
    await btn('See B Tool changes line 8644').click()
    assert.equal(await page.locator('dialog > code').innerText(),r.jobs[1].sha256)
    assert.match(await page.locator('dialog .chosen').innerText(),/M6211/)
    assert.deepEqual(errors,[])
    assert.deepEqual(denied,[])
  } finally {await browser.close()}
  console.log('Badge · sealed profiles and receipt verified · 1 / 40 changes · +4421 s · +0.050001 CAD · browser traced B L8644.')
}

async function batch() {
  const raw=await readFile(fileURLToPath(new URL('../build/vortex42/Vortex-42-side.stl',import.meta.url)))
  assert.equal(digest(raw),'5824ad3ff8addfb329e4056888832a74ba557e6b93316856f9a75e9d5d8b34c9')
  const base=poseMesh(parseSTL(raw),[90,0,0],1).vertices
  const hashes=['d25244a298a4ea9b8064aca6ed9208f08a3a1c03613a4671f542b06e8aa86d7a',
    'f74b683072f8028808721104989803701fc73ca0b97675d20400e42784b42c8d']
  const app=desktop({slicers:true},directory)
  try {
    const slices=[]
    for (const xs of [[0],[-25,25]]) {
      // One STL per plate. Identical disjoint copies are present before
      // slicing, with 8 mm clear between their 42 mm bounding boxes.
      const vertices=new Float32Array(xs.length*base.length)
      for (const [n,x] of xs.entries()) for (let i=0;i<base.length;i++)
        vertices[n*base.length+i]=base[i]+(i%3===0?x:0)
      const plate=Buffer.from(writeSTL(vertices))
      assert.equal(digest(plate),hashes[slices.length])
      const slice=await app.actions.slicePlate({target:'elegoo-cc2',sourceSha256:digest(plate),
        data:plate.toString('base64'),plan:initialPlan()})
      assert.equal(slice.native,true)
      slices.push(slice)
    }
    const api=session(directory,{processDetails:true,withInsights:true})
    const inputs=slices.map(s=>s.bytes)
    const latest=await api.analyze({inputs,rate:'20'},({token,wire,report:{jobs}})=>({
      token,receipt:digest(wire),...app.linkedEvidence(slices.map(s=>s.link),slices.map(s=>s.sha256),jobs,wire)
    }))
    for (const [i,{posedSha256,adapter:a}] of latest.items.entries()) {
      assert.equal(posedSha256,hashes[i])
      assert.equal(a.output.sha256,slices[i].sha256)
      assert.equal(a.preset.sha256,'a3d5dabd510ecc2982618f6ed5ba9e0a068bc5a0271f3b38f72bd6e0cc651f82')
      assert.equal(a.effective.sha256,'5e5d8182d6302458b2f0eeaba1f720a391b1e2d0d108f1ff1fd8fdb5cef51a53')
      assert.deepEqual(a.placement.centerXYmm,[128,128])
      assert.equal(a.placement.zBaseMm,0)
      assert.equal(a.placement.copies,1)
      assert.equal(a.placement.checkedTriangleCorners,(i+1)*18030)
      assert.equal(a.input.triangles,(i+1)*6010)
    }
    assert.deepEqual(latest.items[0].adapter.slicer,latest.items[1].adapter.slicer)
    assert.deepEqual(latest.items[0].adapter.settings,latest.items[1].adapter.settings)
    const plan={...assumed,factor:'batch',a:side('copies'),b:side('copies',2)}
    const inspect=async good=>(await api.scenario({token:latest.token,plan:{...plan,b:{...plan.b,good}}},latest)).record
    const {report:r,receiptSha256,evidence}=await inspect(2)
    guard(r)
    assert.deepEqual(evidence.notes,[])
    assert.equal(receiptSha256,latest.receipt)
    assert.deepEqual(r.jobs.map(j=>j.layers),[46,46])
    assert.deepEqual(metric(r,'declared_s').plate,{a:1130,b:2132,delta:1002})
    assert.deepEqual(metric(r,'declared_s').per_good,{a:1130,b:1066,delta:-64})
    close(metric(r,'declared_g').per_good.delta,-.26)
    close(metric(r,'advance_mm').plate.a,1870.39418)
    close(metric(r,'advance_mm').plate.b,3714.70519)
    close(metric(r,'priced').per_good.delta,-.0007842172)
    assert.equal(metric(r,'tower_mm').plate.delta,null)
    const lost=await inspect(1)
    assert.equal(lost.receiptSha256,receiptSha256)
    assert.equal(metric(lost.report,'declared_s').per_good.delta,1002)
    close(metric(lost.report,'declared_g').per_good.delta,5.55)
    close(metric(lost.report,'priced').per_good.delta,.1109021961)
    const unknown=await inspect(null)
    assert.ok(unknown.report.metrics.every(m=>m.per_good.b===null&&m.per_good.delta===null))
    console.log('Vortex · pinned CC2, 6010 / 12020 triangles · 1130 / 2132 s · two good −64 s, one good +1002 s per unit.')
    console.log('Fresh G-code SHA-256',...slices.map(s=>s.sha256))
  } finally {app.dispose()}
}
try {
  if (args[0]==='--badge') await badge(args[1])
  if (args.at(-1)==='--native') await batch()
  assert.deepEqual(await readdir(directory),[])
} finally {await rm(directory,{recursive:true,force:true})}
