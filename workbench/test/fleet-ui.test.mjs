import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openWindow} from '../host.mjs'
import {fleetLab} from './fleet-samples.mjs'

async function launch(t,directory) {
  const {browser,page,denied}=await openWindow({directory,headless:true,studio:{},viewport:{width:360,height:680}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(7500)
  t.after(async()=>{
    await browser.close()
    assert.deepEqual(errors,[])
    assert.deepEqual(denied,[])
  })
  const dialog=page.getByRole('dialog')
  const button=name=>page.getByRole('button',{name,exact:true})
  const field=name=>page.getByLabel(name,{exact:true})
  const see=s=>dialog.getByText(s,{exact:typeof s==='string'}).first().waitFor()
  const keys=async(...presses)=>{for (const k of presses) await page.keyboard.press(k)}
  const layout=async()=>{
    const metrics=await dialog.evaluate(el=>({
      fits:el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().width<=innerWidth&&
        el.getBoundingClientRect().height<=innerHeight,
      artifact:/(^|\n)(null|undefined|NaN)(\n|$)/.test(el.innerText),
      overflow:[...el.querySelectorAll('.mapCard,.mapStack,.fleetActions,.fleetStock,.fleetCosts')]
        .filter(n=>n.scrollWidth>n.clientWidth+1).length
    }))
    assert.deepEqual(metrics,{fits:true,artifact:false,overflow:0})
  }
  await button('Workshop').click()
  const start=button('Check printers')
  await start.waitFor()
  await start.focus()
  await keys('Enter')
  return {page,dialog,button,field,keys,see,layout}
}

test('keyboard and compact Workshop check an exact slice, stale stock, time and batch pricing',{timeout:60000},async t=>{
  const lab=await fleetLab(t)
  await lab.addMixed()
  const stock=await lab.actions.listSpools()
  const {page,dialog,button,field,keys,see,layout}=await launch(t,lab.directory)
  assert.deepEqual(await page.evaluate(()=>[typeof window.checkFleet,typeof window.withSnapshot,
    typeof window.mappingSnapshot,typeof window.readSavedSlice]),['function','undefined','undefined','undefined'])
  await field('Saved project revision').waitFor()
  await keys('ArrowDown')
  await field('Saved slice').waitFor()
  await keys('ArrowDown','Tab','Control+a','3','Tab','Control+a','2','Tab','Space')
  await see('1 eligible · 1 incompatible · 1 unverified')
  await see('CAD 0.0100')
  await see('CAD 0.0601')
  await see('30m 36s')
  await see('T0 · Tray 1 · Blue <sample>')
  await see(/touches exclusion 1/)
  await see(/Printer marked unavailable/)
  await see(/Balance is stale/)
  await see(/Manual file handoff only/)
  await see(/Match the exported G-code digest/)
  assert.equal(await dialog.locator('.fleetPlate').count(),3)
  assert.deepEqual(await dialog.getByRole('button').allTextContents(),['','Check fit and stock'])
  await layout()
  await keys('Tab','Enter')
  await see(lab.slice.receiptSha256)
  for (const summary of await dialog.getByText('Records and price basis',{exact:true}).all()) await summary.click()
  await layout()
  await page.setViewportSize({width:850,height:410})
  await layout()
  const plates=field('Plates in batch'),run=button('Check fit and stock')
  for (const invalid of ['0','1.5','1001','-1','']) {
    await plates.fill(invalid)
    assert.equal(await run.isDisabled(),true)
    assert.equal(await dialog.locator('.fleetCard').count(),0)
  }
  await plates.fill('4')
  await run.click()
  await see('0 eligible · 2 incompatible · 1 unverified')
  await see(/Competing material reservations/)
  await see('CAD 0.0801')
  await field('Saved slice').selectOption('3')
  assert.equal(await dialog.locator('.fleetCard').count(),0)
  await run.click()
  await see(/AMS channel history is unknown/)
  await see('Stock unknown. No verified tool assignments.')
  await layout()
  await keys('Escape')
  assert.equal(await dialog.isVisible(),false)
  assert.equal(await button('Check printers').evaluate(n=>n===document.activeElement),true)
  assert.deepEqual(await lab.actions.listSpools(),stock)
})

test('a changed assignment and newly competing hold invalidate a refreshed report',{timeout:60000},async t=>{
  const lab=await fleetLab(t)
  const {field,button,see,layout}=await launch(t,lab.directory)
  await field('Saved project revision').selectOption(lab.slice.project)
  await field('Saved slice').selectOption('1')
  await button('Check fit and stock').click()
  await see('Eligible')
  await lab.hold(lab.blue,'new-job',6000)
  await button('Check fit and stock').click()
  await see('Unverified')
  await see(/Spool revision changed/)
  await see(/Newer revision has 8 g held/)
  await see(/Competing material reservations/)
  await layout()
})

test('empty Workshop directs the operator to save a slice before planning',{timeout:60000},async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-empty-fleet-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const {button,see,layout}=await launch(t,directory)
  await see(/Save a Studio project with an accepted slice/)
  assert.equal(await button('Check fit and stock').isDisabled(),true)
  await layout()
})
