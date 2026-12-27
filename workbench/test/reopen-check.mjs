// Browser acceptance against verified, locally sliced, original badge revisions.
import assert from 'node:assert/strict'
import {openWindow} from '../host.mjs'

export async function verifyReopen(directory,ids) {
  const {page,browser,denied}=await openWindow({directory,headless:true,studio:{slicers:true},
    viewport:{width:1024,height:640}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(14000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const dialog=page.locator('dialog[open]')
  const key=async name=>{
    await button(name).focus()
    await page.keyboard.press('Enter')
  }
  const fits=async()=>assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
  try {
    await button('Open model').waitFor()
    await click('Local projects')
    await page.getByRole('button',{name:/^Open Badge · Face/}).first().click()
    await click('Rotate Z by 90 degrees')
    const snapshot=()=>page.evaluate(()=>window.kesshoAgent.snapshot())
    const before=await snapshot()
    await click('Local projects')
    await key('Compare saved plans')
    await fits()
    const choice=axis=>page.getByRole('combobox',{name:'Revision '+axis})
    await choice('A').selectOption(ids[0])
    await choice('B').selectOption(ids[0])
    assert.equal(await button('Open saved comparison').isDisabled(),true)
    await choice('B').selectOption(ids[1])
    await key('Open saved comparison')
    await button('Explain saved plans').waitFor({timeout:50000})
    await key('Explain saved plans')
    await fits()
    const content=await dialog.innerText()
    assert.match(content,/pose or scale, colour assignment/)
    assert.match(content,/A · Badge · Face/)
    assert.match(content,/B · Badge · Edge/)
    assert.match(content,/16 layers/)
    assert.match(content,/80 layers/)
    assert.match(content,/Slicer estimate/)
    await dialog.getByText('Sources and assumptions A').click()
    assert.match(await dialog.innerText(),new RegExp(ids[0]))
    await key('Trace time')
    await dialog.getByRole('button',{name:/^See A line /}).first().waitFor()
    await page.keyboard.press('Escape')
    await key('Explain saved plans')
    await key('Trace mass')
    await dialog.getByRole('button',{name:/^See B line /}).first().waitFor()
    await page.keyboard.press('Escape')
    await key('Explain saved plans')
    await key('Resolved settings')
    await dialog.getByText('Slicer settings',{exact:true}).waitFor()
    await page.keyboard.press('Escape')
    await click('Inspect')
    assert.equal(await button('Save 3MF').count(),0)
    assert.equal(await button('Save G-code').count(),0)
    await click('Prepare')
    assert.deepEqual((await snapshot()).plan,before.plan)
    await click('Local projects')
    await dialog.getByText(/^Current model · /).click()
    assert.match(await dialog.innerText(),new RegExp(ids[0]))
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
    console.log('Reopened both saved plans at 1024 × 640 via keyboard and traced both declarations. Unsaved pose preserved.')
  } catch (e) {
    console.error((await page.locator('body').innerText()).slice(-770),errors)
    throw e
  } finally {await browser.close()}
}
