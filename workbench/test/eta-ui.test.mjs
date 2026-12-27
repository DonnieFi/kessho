import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openWindow} from '../host.mjs'
import {etaFolder} from './eta-samples.mjs'
import {replace} from './machine-samples.mjs'

async function launch(t,directory) {
  const {browser,page,denied}=await openWindow({directory,studio:{},headless:true,viewport:{width:1100,height:740}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(6500)
  t.after(async()=>{
    await browser.close()
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
  })
  const modal=page.getByRole('dialog')
  const press=name=>page.getByRole('button',{name,exact:true,disabled:false}).press('Enter')
  const summary=name=>modal.locator('summary:visible').filter({hasText:name}).press('Enter')
  const matches=pattern=>modal.getByText(pattern).first().waitFor()
  const fits=async width=>{
    await page.setViewportSize({width,height:680})
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll(
      'dialog[open],.projectShelf button,.etaStudy,.etaPair,.etaCard,.etaStat,.etaStudy details[open],.etaStudy select'
    )].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className||n.tagName,n.scrollWidth,n.clientWidth])),[])
  }
  return {page,press,summary,matches,fits,modal}
}

test('keyboard rehearsal works without a project, printer access or saved observations',{timeout:30000},async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-eta-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const {page,press,summary,matches,fits,modal}=await launch(t,directory)
  await press('Local projects')
  await page.evaluate(()=>{
    window.reads=0
    window.listDevices=window.evaluateTiming=()=>{window.reads++;throw Error('Unexpected local study call')}
  })
  await press('ETA study')
  await matches(/Open or save a project/)
  await fits(360)
  await press('Try synthetic rehearsal')
  await matches(/Invented timings only/)
  await matches(/9 jobs · 9 designs/)
  await matches(/3 jobs · 3 designs/)
  await matches(/Historical replay cannot establish future accuracy/)
  await summary('Phase estimates')
  await matches(/Warm-up/)
  await matches(/Colour changes/)
  await matches(/Conditional only/)
  await summary('Held-out jobs')
  await summary('Eligibility and exclusions')
  await summary('How the study works')
  await fits(360)
  await fits(1100)
  assert.equal(await page.evaluate(()=>window.reads),0)
  assert.deepEqual(await readdir(directory),[])
  await press('Back to ETA study')
  await press('Back to projects')
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
})

test('local study requires explicit firmware support and notices a concurrent hardware edit',{timeout:45000},async t=>{
  const {directory,request,calibration,add}=await etaFolder(t)
  t.mock.timers.reset()
  const {page,press,summary,matches,fits,modal}=await launch(t,directory)
  await press('Local projects')
  await modal.getByRole('button',{name:new RegExp(request.project.slice(0,8))}).press('Enter')
  await page.locator('body:not(.building) .poseBar').waitFor()
  await press('Local projects')
  await modal.locator('.revisionRow').first().waitFor()
  await fits(360)
  await press('ETA study')
  await press('Choose printer')
  const support=modal.getByLabel('Firmware timing support',{exact:true})
  await support.waitFor()
  assert.equal(await support.inputValue(),'unknown')
  await fits(360)
  await press('Run local study')
  await matches(/Timing boundaries .* unverified/)
  await matches(/Baseline retained/)
  await press('Back to ETA study')
  await press('Choose printer')
  await support.selectOption('verified')
  await press('Run local study')
  await matches(/9 jobs · 9 designs/)
  await matches(/10m 41s/)
  await matches(/41 s/)
  await summary('Eligibility and exclusions')
  await matches('Inherited copies ignored')
  await summary('Phase estimates')
  await matches('Travel')
  await fits(360)
  await press('Back to ETA study')
  await press('Choose printer')
  await support.waitFor()
  assert.equal(await support.inputValue(),'unknown')
  await support.selectOption('verified')
  await add(calibration,replace)
  await press('Run local study')
  await matches(/Printer changed/)
  await matches(/Baseline retained/)
  await fits(360)
})
