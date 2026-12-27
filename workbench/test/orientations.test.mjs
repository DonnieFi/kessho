import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openWindow} from '../host.mjs'
import {targets,ender} from '../external.mjs'
import {initialPlan} from '../ui/plan.js'
import {writeSTL} from '../ui/mesh.js'
import {candidate,checkNormals,orientations,clearance,reviewBed} from '../ui/orientations.js'

function block(w,d,h,base=0) {
  const triangles=[[0,2,3],[0,3,1],[4,5,7],[4,7,6],[0,1,5],[0,5,4],
    [2,6,7],[2,7,3],[0,4,6],[0,6,2],[1,3,7],[1,7,5]]
  return triangles.flat().flatMap(i=>[(i&1)*w-w/2,((i>>1)&1)*d-d/2,(i>>2)*h+base])
}
const part=new Float32Array([...block(20,20,8),...block(40,20,4,8)])
const p1s=targets.find(t=>t.id==='bambu-p1s'),cc2=targets.find(t=>t.id==='elegoo-cc2')

test('orientation metrics are conservative and retain all non-pose choices',()=>{
  const plan={...initialPlan(),support:true,infill:30,layer:.25}
  const before=structuredClone(part)
  const uncertain=checkNormals(part)
  assert.equal(uncertain,null)
  const rows=orientations(plan).map(r=>candidate(part,r,p1s,uncertain))
  assert.equal(rows.length,6)
  assert.deepEqual(rows.map(r=>[r.contact,r.downward]),[[400,800],[800,400],[320,0],[320,0],[80,160],[80,160]])
  for (const row of rows) {
    assert.deepEqual({...row.plan,rotation:plan.rotation},plan)
    assert.equal(row.check.status,'Clear of exclusions')
    assert.ok(!row.issue)
  }
  const open=part.subarray(9)
  assert.equal(candidate(open,rows[0],p1s,checkNormals(open)).downward,null)
  assert.match(checkNormals(new Float32Array([...part,...part])),/duplicate/)
  assert.match(checkNormals(new Float32Array(50001*9)),/50,000/)
  assert.equal(checkNormals(part),null)
  assert.deepEqual(part,before)
  assert.match(candidate(part,rows[0],{...p1s,nozzleMm:.6},null).issue,/nozzle/)
  assert.match(candidate(part,rows[0],{...p1s,supports:false},null).issue,/supports/)
  assert.match(candidate(part,{...rows[0],plan:{...plan,scale:10}},p1s,null).issue,/envelope/)
})

test('centred bounds, tangencies, offset layout and reviewed machine exclusions',()=>{
  for (const [target,corner,expected] of [[cc2,[118,-118],[246,0,256,20]],[p1s,[-118,-118],[0,0,18,28]]]) {
    const bed=reviewBed(target)
    assert.deepEqual(clearance([20,20,1],bed,corner).zone,expected)
    assert.equal(clearance([215,215,215],bed).zone,null)
    assert.equal(clearance([20,20,1],bed,[119,0]).inside,false)
  }
  assert.ok(clearance([20,20,1],reviewBed(p1s),[-100,-100]).zone)
  assert.equal(clearance([20,20,1],reviewBed(p1s),[-99,-100]).zone,null)
  const end=clearance([215,215,100],reviewBed(ender))
  assert.equal(end.known,false)
  assert.deepEqual(end.centre,[115.5,115.5])
})

test('Studio reviews a layout, applies only a centred orientation, restores two exact branches',
  {timeout:60000},async t=>{
    const directory=await mkdtemp(join(tmpdir(),'studio-pose-'))
    t.after(()=>rm(directory,{recursive:true,force:true}))
    const {browser,page,denied}=await openWindow({headless:true,directory,viewport:{width:1280,height:720},
      studio:{example:Buffer.from(writeSTL(part))}})
    t.after(()=>browser.close())
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(12000)
    const btn=name=>page.getByRole('button',{name,exact:true})
    const field=name=>page.getByLabel(name,{exact:true})
    const snapshot=()=>page.evaluate(()=>window.kesshoAgent.snapshot())
    const save=async branch=>{
      await btn('Local projects').click()
      if (branch==='A') await field('Project name').fill('Stand')
      await field('Branch name').fill(branch)
      await btn(branch==='A'?'Save project':'Save branch').click()
      await page.getByText(new RegExp('Saved Stand · '+branch)).waitFor()
    }
    await btn('Try Vortex 42').click()
    await btn('Compare orientations').waitFor()
    const before=await snapshot()
    await btn('Top view').click()
    assert.deepEqual(await snapshot(),before)
    await save('A')
    await btn('Compare orientations').click()
    await btn('Preview X +90°').click()
    await field('X offset in mm').fill('110')
    await page.getByText('Outside bed',{exact:true}).waitFor()
    assert.ok(await btn('Use orientation').isDisabled())
    await btn('Centre on bed').click()
    assert.equal(await btn('Use orientation').isDisabled(),false)
    const modal=page.locator('dialog[open]')
    assert.match(await modal.innerText(),/strength are unknown/)
    assert.ok(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth&&e.scrollHeight<=e.clientHeight))
    await btn('Cancel orientation').click()
    assert.deepEqual(await snapshot(),before)
    await btn('Compare orientations').click()
    await btn('Preview X +90°').click()
    await btn('Use orientation').click()
    const after=await snapshot()
    assert.deepEqual(after.size,[40,12,20])
    assert.deepEqual(after.plan.rotation,[90,0,0])
    assert.equal(before.sourceSha256,after.sourceSha256)
    await btn('Undo').click()
    assert.deepEqual((await snapshot()).plan,before.plan)
    await btn('Redo').click()
    assert.deepEqual((await snapshot()).plan,after.plan)
    await save('B')
    for (const [branch,expected] of [['A',before],['B',after]]) {
      await btn('Local projects').click()
      await page.getByRole('button',{name:new RegExp('^Open Stand · '+branch)}).click()
      await page.locator('body:not(.building) .poseBar').waitFor()
      const opened=await snapshot()
      for (const key of ['plan','size','bedFaceAreaMm2','sourceSha256']) assert.deepEqual(opened[key],expected[key])
    }
    assert.deepEqual(errors,[])
    assert.deepEqual(denied,[])
  })
