// Private Chromium acceptance using locally generated original volumes.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempDisposableSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {openWindow} from './host.mjs'

const [meshes]=process.argv.slice(2)
if (!meshes||process.argv.length!==3) throw Error('Usage: node workbench/verify-painted-ui.mjs BADGE_MESH_DIRECTORY')
const script=fileURLToPath(new URL('./test/badge-source.py',import.meta.url))
const buffer=execFileSync('/usr/bin/python3',['-IB',script,meshes])
using tmp=mkdtempDisposableSync('build/paint-ui-')
for (const reopen of [false,true]) {
  const {browser,page,denied}=await openWindow({directory:tmp.path,headless:true,studio:{slicers:true},
    viewport:{width:1220,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=label=>button(label).click()
  const popup=page.locator('dialog[open]')
  try {
    await button('Open model').waitFor()
    if (!reopen) {
      await page.locator('#stl').setInputFiles({name:'Badge.3mf',mimeType:'application/octet-stream',buffer})
      await click('Use geometry only')
      await click('Review two colours')
      await click('Open projects')
      await click('Save project')
      await page.getByText(/Saved Badge/).waitFor()
      await click('Review two colours')
      await popup.locator('.paintVolume').last().waitFor()
      const volumes=()=>popup.locator('.paintVolume').allInnerTexts()
      assert.match((await volumes())[0],/T0/)
      await click('Swap assignments')
      await button('Restore assignments').waitFor()
      assert.match((await volumes())[0],/T1/)
      assert.equal(await popup.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true)
      await page.locator('#notice').evaluate(node=>{
        node.textContent=''
        const observer=new MutationObserver(()=>{if(node.textContent)node.dataset.seen=node.textContent})
        observer.observe(node,{childList:true,characterData:true,subtree:true})
      })
      await button('Slice two colours').focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(()=>document.querySelectorAll('#rail .tool-row').length>1||
        document.querySelector('#notice').dataset.seen,null,{timeout:110000})
      const message=await page.locator('#notice').getAttribute('data-seen')
      assert.equal(message,null)
      await page.locator('#rail .tool-row').nth(1).waitFor()
      await click('Prepare')
      await click('Local projects')
      await click('Save revision')
      await page.getByText(/Saved Badge/).waitFor()
    } else {
      await click('Local projects')
      await page.getByRole('button',{name:/^Open Badge · /}).first().click()
      await page.getByRole('button',{name:/^Review assignments for Swapped/}).click()
      assert.match(await popup.innerText(),/Saved evidence/)
      assert.match((await popup.locator('.paintVolume').allInnerTexts())[0],/T1/)
      await click('Done')
      await page.getByRole('button',{name:/^Restore Swapped/}).click()
      await page.locator('#sliceNow').click()
      await page.locator('#rail .tool-row').nth(1).waitFor()
    }
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
    console.log(reopen?'Reopened without live export or slicing.':'Confirmed a swapped two-volume job and saved the native receipt.')
  } catch(e) {
    console.error((await page.locator('body').innerText()).slice(-730),errors)
    throw e
  } finally {await browser.close()}
}
