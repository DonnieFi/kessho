import assert from 'node:assert/strict'
import {test} from 'node:test'
import {openWindow} from '../host.mjs'
import {desktop,digest,materialize} from '../studio.mjs'
import {targets,ender} from '../external.mjs'
import {change,lineup,ordered,variants} from '../ui/matrix.js'
import {initialPlan,settings} from '../ui/plan.js'
import {writeSTL} from '../ui/mesh.js'

const plan=initialPlan(), size=[42,42,9.2]
const example=Buffer.from(writeSTL(Float32Array.from([0,0,0,8,0,0,0,4,0,0,0,0,8,0,0,0,0,3])))
const sourceSha256=digest(example)

test('matrix validates every chosen setup, preserves the pose and distinguishes missing estimates',async()=>{
  const specs=variants(plan)
  const rows=lineup(plan,size,targets,specs)
  assert.equal(rows.length,12)
  assert.deepEqual(rows.map(r=>r.target.id),Array(3).fill(targets.map(t=>t.id)).flat())
  assert.deepEqual(rows.map(r=>settings(r.plan)),specs.flatMap(v=>Array(4).fill(v)))
  assert.equal(lineup(plan,size,[...targets,ender],specs).length,15)
  assert.throws(()=>lineup(plan,size,[],specs),/at least one/)
  assert.throws(()=>lineup(plan,size,targets,[specs[0],specs[0]]),/match/)
  assert.throws(()=>lineup(plan,size,targets,Array(4).fill(specs[0])),/three/)
  assert.throws(()=>lineup(plan,[240,1,1],targets,specs),/envelope/)
  assert.throws(()=>lineup(plan,size,[{...targets[0],supports:false}],specs),/supports/)
  assert.throws(()=>lineup(plan,size,targets,[{...specs[0],layer:.11}]),/setup/)
  const a={...rows[0],facts:{declaredGrams:6.08,declaredSeconds:null,layerCount:46}}
  const b={...rows[3],facts:{declaredGrams:5.8,declaredSeconds:0,layerCount:46}}
  assert.deepEqual(change(a,b),{different:['printer','slicer'],grams:-.28,seconds:null,layers:0})
  assert.deepEqual(ordered([{entry:a},{entry:b}],'declaredSeconds').map(x=>x.entry),[b,a])
  assert.equal(desktop({},'.').actions.sliceMatrixRow,undefined)
  const {actions}=desktop({slicers:true},'.')
  await assert.rejects(actions.sliceMatrixRow({target:'bambu-cc2'}),/supported/)
  await assert.rejects(actions.sliceMatrixRow({target:'orca-p1s',plan,data:example.toString('base64'),
    sourceSha256:'wrong'}),/identity/)
})

test('stop between jobs, keep completed rows, reject mixed identities and retry only missing rows',
  {timeout:90000},async t=>{
    const {page,browser,denied}=await openWindow({headless:true,studio:{example}})
    t.after(()=>browser.close())
    page.setDefaultTimeout(12000)
    const errors=[],calls=[]
    const first=Promise.withResolvers()
    page.on('pageerror',e=>errors.push(e.message))
    await page.exposeBinding('rowTest',async(_,input)=>{
      const {manifest}=materialize(input)
      calls.push(input)
      const n=calls.length
      if (n===1) await first.promise
      if (n===2) throw Error('Local test failure.')
      const bytes=Buffer.from('test row '+n)
      const facts={layerCount:2,declaredSeconds:n===1?null:n,declaredGrams:6-.01*n,status:'partial',findings:1}
      return {target:n===3?'orca-p1s':input.target,
        plan:n===4?{...input.plan,infill:10}:input.plan,
        posedSha256:n===5?'wrong pose':manifest.posedSha256,
        sourceSha256:n===6?'wrong source':manifest.sourceSha256,
        sha256:n===7?'wrong output':digest(bytes),link:n===8?'link-1':'link-'+n,
        bytes:bytes.toString('base64'),receiptSha256:digest('receipt-'+n),facts}
    })
    await page.addInitScript(targets=>{
      const config={example:true,slice:true,targets}
      Object.defineProperty(window,'kesshoStudio',{get:()=>config,set:()=>{}})
      window.sliceMatrixRow=window.rowTest
    },targets)
    await page.reload()
    const btn=name=>page.getByRole('button',{name,exact:true})
    const field=name=>page.getByLabel(name,{exact:true})
    const status=page.locator('.matrixTools [role=status]')
    const ready=n=>status.filter({hasText:n+' of 12 ready'}).waitFor()
    await btn('Try Vortex 42').click()
    await btn('Rotate X by 90 degrees').click()
    await btn('Slicer matrix').click()
    await btn('Vary layer height only').click()
    assert.equal(await field('Setup 2 layer height').inputValue(),'0.15')
    assert.equal(await field('Setup 2 supports').inputValue(),'false')
    await field('Setup 2 layer height').selectOption('0.2')
    assert.ok(await btn('Run matrix').isDisabled())
    await btn('Reset matrix setups').click()
    await field('P1S · OrcaSlicer').uncheck()
    assert.equal(await btn('Run matrix').innerText(),'Run 9 jobs')
    await field('P1S · OrcaSlicer').check()
    assert.equal(await btn('Run matrix').innerText(),'Run 12 jobs')
    await btn('Run matrix').click()
    await page.locator('.executing').waitFor()
    assert.ok(await page.locator('main').evaluate(m=>m.inert))
    await page.keyboard.press('Escape')
    assert.ok(await btn('Stop after this job').isDisabled())
    first.resolve()
    await ready(1)
    assert.equal(calls.length,1)
    await btn('Run remaining jobs').click()
    await ready(5)
    assert.equal(calls.length,12)
    assert.equal(await page.locator('td.matrixFail').count(),7)
    assert.equal(await page.locator('.pastSlice').count(),5)
    assert.match(await page.locator('.matrixDelta').innerText(),/Unknown/)
    await btn('Run remaining jobs').click()
    await ready(12)
    assert.equal(calls.length,19)
    assert.deepEqual(calls.slice(12),calls.slice(1,8))
    for (const input of calls) {
      assert.equal(input.sourceSha256,sourceSha256)
      assert.deepEqual(input.plan.rotation,[90,0,0])
    }
    assert.equal(await page.locator('.pastSlice').count(),12)
    const chosen=page.locator('.matrixA').first()
    const before=await chosen.innerText()
    await field('Sort matrix results').selectOption('declaredSeconds')
    assert.equal(await chosen.innerText(),before)
    assert.equal(await page.locator('.matrixScroll tbody tr:last-child').innerText(),before)
    await page.setViewportSize({width:530,height:730})
    assert.ok(await page.locator('.matrixScroll').evaluate(n=>n.scrollWidth<=n.clientWidth))
    await page.locator('[name=matrix-B]').first().check()
    assert.equal(await page.locator('.matrixB').count(),1)
    await page.keyboard.press('Escape')
    await btn('Slicer matrix').click()
    await ready(12)
    await page.keyboard.press('Escape')
    await btn('Rotate X by 90 degrees').click()
    await btn('Slicer matrix').click()
    assert.equal(await status.count(),0)
    assert.equal(calls.length,19)
    assert.deepEqual(errors,[])
    assert.deepEqual(denied,[])
  })
