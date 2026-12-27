import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {openWindow} from '../host.mjs'
import {clock} from './measurement-samples.mjs'
import {recallLab,restoredDuplicates,timedLab} from './recall-samples.mjs'

async function launch(t,directory) {
  const {browser,page,denied}=await openWindow({directory,studio:{},headless:true,viewport:{width:360,height:680}})
  page.setDefaultTimeout(7500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  t.after(async()=>{
    await browser.close()
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
  })
  const dialog=page.getByRole('dialog')
  const press=label=>page.getByRole('button',{name:label,exact:true,disabled:false}).press('Enter')
  const key=k=>page.keyboard.press(k)
  const field=name=>page.getByLabel(name,{exact:true})
  const see=s=>dialog.getByText(s,{exact:typeof s==='string'}).first().waitFor()
  async function layout() {
    const data=await dialog.evaluate(d=>({
      fits:d.getBoundingClientRect().width<=innerWidth&&d.getBoundingClientRect().height<=innerHeight,
      overflow:[d,...d.querySelectorAll('.recallPanel,.recallCard,.recallFinding,.recallStack,.recallHash')]
        .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className),
      bad:/(^|\n)(null|undefined|NaN)(\n|$)/.test(d.innerText)
    }))
    assert.deepEqual(data,{fits:true,overflow:[],bad:false})
  }
  await press('Local projects')
  await press('Recall attempts')
  await field('Recall project revision').waitFor()
  return {browser,page,dialog,press,key,field,see,layout}
}

test('compact keyboard-only opt-in, exact citations, redacted export and explicit local deletion',{timeout:75000},async t=>{
  const lab=await recallLab(t)
  const high=await lab.record()
  const {dialog,page,press,key,field,see,layout}=await launch(t,lab.directory)
  await see(/No saved links/)
  await layout()
  await field('Recall project revision').focus()
  // Newest revision first.
  await key('ArrowDown')
  await field('Attempt to remember').waitFor()
  await key('ArrowDown')
  await key('Tab')
  await key('Space')
  await see(/Saved one private reference/)
  await see('Local library · 1 / 64')
  await field('Saved slice for recall').focus()
  await key('ArrowDown')
  await key('Tab')
  await key('ArrowDown')
  await key('Tab')
  await key('ArrowDown')
  await key('Tab')
  await key('Enter')
  await see('Checks to repeat')
  await see(/above the nominal value/)
  await see(/cannot establish a cause/)
  await key('Tab')
  await key('Enter')
  await see('Private note')
  await see('Owner hypothesis · unverified')
  await see('Private suspicion')
  await dialog.locator('summary').filter({hasText:'Exact citation and transfer'}).press('Enter')
  await see(high.id)
  await see(high.project)
  await see(lab.slice.receiptSha256)
  await layout()
  await page.setViewportSize({width:850,height:410})
  await layout()
  await press('Close citation')
  await press('Export redacted history')
  await see(/Saved 1 redacted records/)
  assert.equal((await readdir(lab.directory)).filter(s=>s.startsWith('kessho-recall-redacted-')).length,1)
  await press('Export redacted comparison')
  await see(/Saved redacted comparison/)
  assert.equal((await readdir(lab.directory)).filter(s=>s.startsWith('kessho-recall-redacted-')).length,2)
  await press('Forget attempt 1')
  await see(/This deletes the local recall link/)
  await press('Cancel removal')
  assert.equal((await lab.list()).items.length,1)
  await press('Forget attempt 1')
  await press('Delete local link')
  await see(/Local link deleted/)
  assert.equal((await lab.list()).items.length,0)
  assert.equal(await dialog.getByText('Private note').count(),0)
  await key('Escape')
  assert.equal(await dialog.isVisible(),false)
  assert.equal((await lab.actions.openProject(high.project)).attempts.length,1)
})

test('mixed histories show cited conflicts and rehearse separately without interpreting private text as HTML',
  {timeout:60000},async t=>{
    const lab=await recallLab(t)
    const {high,low,failure,rehearsal,project}=await lab.mixed()
    for (const row of [high,low,failure,rehearsal]) await lab.remember(row)
    const {dialog,press,field,see,layout}=await launch(t,lab.directory)
    await field('Recall project revision').selectOption(project)
    await field('Saved slice for recall').selectOption('1')
    await press('Compare evidence')
    await see('No direct physical match')
    await field('Recall printer').selectOption(lab.device.id)
    await field('Intended spool').selectOption(lab.stock.id)
    assert.equal(await dialog.getByText('No direct physical match').count(),0)
    await press('Compare evidence')
    await see('Conflicting evidence')
    await see(/Both completion and interruption/)
    await see(/intervals do not overlap/)
    await see(/Rehearsal only/)
    await layout()
    const {number}=(await lab.list()).items.find(r=>r.id===failure.id)
    await press('View attempt '+number)
    await see('Private interruption <img src=x>')
    assert.equal(await dialog.locator('img').count(),0)
    await layout()
    await press('Back to projects')
    await see('Saved revisions · newest first')
  })

test('restored duplicates remain individually reviewable until the owner removes one link',async t=>{
  const lab=await restoredDuplicates(t)
  const {dialog,field,press,see,layout}=await launch(t,lab.directory)
  const disabled=name=>dialog.getByRole('button',{name,exact:true}).isDisabled()
  await see(/Repeated attempt/)
  assert.ok(await disabled('Export redacted history'))
  await field('Recall project revision').selectOption(lab.repeat.project)
  await field('Saved slice for recall').selectOption('1')
  await field('Recall printer').selectOption(lab.device.id)
  await field('Intended spool').selectOption(lab.stock.id)
  await press('Compare evidence')
  await see('Evidence unavailable')
  assert.ok(await disabled('Export redacted comparison'))
  for (const {number,id} of (await lab.list()).items) {
    await press('View attempt '+number)
    await dialog.locator('summary').filter({hasText:'Exact citation and transfer'}).press('Enter')
    await see(id)
    await press('Close citation')
  }
  await layout()
  await press('Forget attempt 2')
  await press('Delete local link')
  await see(/Local link deleted/)
  assert.equal(await disabled('Export redacted history'),false)
  await press('Compare evidence')
  await see('Checks to repeat')
  assert.equal(await disabled('Export redacted comparison'),false)
})

test('private replay citations retain known and unknown offset bounds without exposing them in exports',
  {timeout:60000},async t=>{
    const lab=await timedLab(t)
    const {actions,record,remember,directory,saved,slice,device,stock}=lab
    const original=await record('Completed',{clock})
    const {id}=original
    let {project}=original
    let {attempts}=await actions.openProject(project)
    for (const [event,uncertaintyS] of [[0,3],[1,null]]) {
      const result=await actions.saveProject({...saved,parent:project,entries:[],attempts,
        replayNote:{project,id,index:0,event,uncertaintyS,range:0,note:'Private replay <img src=x>'}})
      project=result.id
      attempts=[result.observed.attempt]
    }
    await remember({project,id})
    t.mock.timers.reset()
    const {dialog,press,see,layout}=await launch(t,directory)
    await press('Open citation 1')
    await see(/Replay note · event 1 · 0 s ±3 s · operator hypothesis, lines/)
    await see(/Replay note · event 2 · 50 s · offset uncertainty unknown/)
    await see('Private replay <img src=x>')
    assert.equal(await dialog.locator('img').count(),0)
    await layout()
    const {version}=await lab.list()
    const history=await actions.exportRecall({version})
    const comparison=await actions.exportRecallComparison({version,slice,device,spool:stock})
    for (const {name} of [history,comparison]) {
      const data=await readFile(join(directory,name),'utf8')
      assert.doesNotMatch(data,/Private|uncertaintyS|offsetS|hypothesis|anchor|<img|\d{4}-\d\d-\d\dT/)
    }
  })
