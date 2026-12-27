import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {scenario} from './measurement-samples.mjs'
import {measurementReport} from '../measurements.mjs'
import {sourceRanges} from '../attempt-replay.mjs'
import {openWindow} from '../host.mjs'

async function rehearsal(t) {
  const data=await scenario(t)
  const {actions,draft}=data
  const form=structuredClone(draft)
  form.attempts[0].outcome='Aborted'
  const m=form.observation.input
  Object.assign(m,{kind:'synthetic',consent:false,failurePhase:'printing',good:0})
  m.clock.intervals.push({phase:'abort',fromS:220,toS:null,uncertaintyS:null,note:null})
  const result=await actions.saveProject(form)
  const attempt=result.observed.attempt
  return {...data,attempt,ref:{project:result.id,id:attempt.measurement.id}}
}

test('a private note is pinned to the receipt, interruption and uncertainty and never changes the prior forecast',async t=>{
  const {directory,ref,attempt,saved,actions}=await rehearsal(t)
  const details=await actions.readAttemptReplay(ref)
  const input={...saved,parent:ref.project,attempts:[attempt]}
  const marker=details.ranges.findIndex(s=>s.label==='Marker 1')
  assert.ok(marker>=0&&details.ranges[marker].path.length>0)
  const note={...ref,event:1,range:marker,index:0,note:'Private recovery hypothesis',uncertaintyS:3}
  const save=n=>actions.saveProject({...input,replayNote:n})
  for (const changed of [{event:9},{event:1.5},{project:saved.parent},{id:'a'.repeat(36)},{range:-1},
    {range:details.ranges.length},{uncertaintyS:0},{uncertaintyS:1.2},{note:'   '},{note:'x\ny'},{sha256:attempt.sha256}])
    await assert.rejects(save({...note,...changed}))
  const before=measurementReport(attempt)
  const next=await save(note)
  const updated=next.observed.attempt
  assert.deepEqual(updated.measurement,attempt.measurement)
  assert.deepEqual(measurementReport(updated),before)
  assert.ok(!JSON.stringify(measurementReport(updated)).includes('Private'))
  const [annotation]=updated.replayNotes
  assert.equal(annotation.phase,'pause')
  assert.equal(annotation.offsetS,50)
  assert.equal(annotation.anchor.basis,'operator-hypothesis')
  assert.equal(annotation.receiptSha256,attempt.receiptSha256)
  assert.equal(annotation.transferSha256,attempt.measurement.scenario.transferSha256)
  assert.equal(annotation.uncertaintyS,3)
  const fork=await save({...note,event:2,range:null,uncertaintyS:null})
  assert.equal(fork.observed.attempt.replayNotes[0].anchor,null)
  await assert.rejects(actions.saveProject({...input,attempts:[updated]}))
  const manifest=JSON.parse(await readFile(join(directory,'.kessho-projects',ref.project+'.json')))
  for (const id of [attempt.sha256,manifest.entries[0].receipt.gzipSha256]) {
    const path=join(directory,'.kessho-projects',id+'.blob')
    const original=await readFile(path)
    await writeFile(path,Buffer.from([5,2,1]))
    await assert.rejects(actions.readAttemptReplay(ref))
    await assert.rejects(save(note))
    await writeFile(path,original)
  }
  const old=await actions.openProject(ref.project)
  assert.equal(old.attempts[0].replayNotes,undefined)
  const current=await actions.openProject(next.id)
  assert.deepEqual(current.attempts[0].replayNotes,[annotation])
})

test('undrawn gaps and arcs never turn into a straight connection or a physical clock',()=>{
  const a={x:0,y:0},b={x:1,y:2},c={x:20,y:10}
  const move={line:1,from_nm:a,to_nm:b,xyz:true,advance_nm:500}
  const spans=sourceRanges({lines:12,layers:[{line:1},{line:10}],selections:[],targets:[],waits:[],
    moves:[move,{...move,line:2,arc:{pieces:8}},{...move,line:4,from_nm:null},
      {...move,line:6,from_nm:c,to_nm:a,advance_nm:null}]})
  assert.equal(spans[0].uncertain,2)
  assert.deepEqual(spans[0].path,[[1,0,0,1,2,1],[6,20,10,0,0,null]])
  assert.equal(spans[0].first,1)
  assert.equal(spans[0].last,9)
  assert.equal(spans.at(-1).last,12)
})

test('keyboard playback stops at an abort and notes survive restart without a device',{timeout:60000},async t=>{
  const {directory,ref}=await rehearsal(t)
  for (const reopened of [false,true]) {
    const {browser,page,denied}=await openWindow({directory,studio:{},headless:true,viewport:{width:1080,height:720}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(12000)
    const modal=page.getByRole('dialog')
    const button=name=>page.getByRole('button',{name,exact:true})
    const key=name=>button(name).press('Enter')
    const summary=name=>modal.locator('summary:visible').filter({hasText:name}).first().press('Enter')
    try {
      await button('Open model').waitFor()
      await key('Local projects')
      await page.getByRole('button',{name:/^Open Sample · History/}).first().press('Enter')
      await page.locator('body:not(.building) .poseBar').waitFor()
      await key('Local projects')
      await key('Project log')
      await summary('Rehearsal · Aborted')
      await summary('Replay attempt')
      const selector=modal.getByLabel('Recorded event',{exact:true})
      await selector.waitFor()
      if (!reopened) {
        await key('Play recorded events')
        await modal.getByText(/Interrupted · No completion/).waitFor()
        assert.equal(await selector.inputValue(),'2')
        await key('Previous event')
        await modal.getByLabel('Planned source range',{exact:true}).selectOption('1')
        await modal.locator('canvas.plannedPath').waitFor()
        const check=modal.getByRole('checkbox',{name:/Mark this range/})
        await check.press('Space')
        await page.setViewportSize({width:360,height:680})
        assert.equal(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true)
        await modal.getByLabel('Replay note',{exact:true}).fill('Recheck this interruption')
        await modal.getByLabel('Event offset uncertainty in seconds').fill('4')
        await key('Next event')
        const note=modal.getByLabel('Replay note',{exact:true})
        const seconds=modal.getByLabel('Event offset uncertainty in seconds')
        assert.equal(await note.inputValue(),'')
        assert.equal(await seconds.inputValue(),'')
        assert.equal(await check.isChecked(),false)
        assert.equal(await button('Save replay note').isDisabled(),true)
        await selector.selectOption('0')
        await key('Return to draft')
        assert.equal(await selector.inputValue(),'1')
        assert.equal(await note.inputValue(),'Recheck this interruption')
        assert.equal(await seconds.inputValue(),'4')
        assert.equal(await check.isChecked(),false)
        await check.press('Space')
        await key('Save replay note')
        await modal.waitFor({state:'hidden'})
      } else {
        await key('Next event')
        await modal.getByText('Recheck this interruption').waitFor()
        assert.match(await modal.innerText(),/Offset · ±4 s · Possible match L/)
        assert.equal((await page.evaluate(()=>window.listProjects()))[0].parent,ref.project)
      }
      assert.deepEqual(errors,[])
      assert.deepEqual(denied,[])
    } catch (e) {
      console.error((await page.locator('body').innerText()).slice(-500),errors)
      throw e
    } finally {await browser.close()}
  }
})

test('a reopened note can be saved again, extended and followed by a different attempt',async t=>{
  const {ref,attempt,saved,actions,draft}=await rehearsal(t)
  const replayNote={...ref,event:1,range:null,index:0,note:'First note',uncertaintyS:2}
  const first=await actions.saveProject({...saved,parent:ref.project,attempts:[attempt],replayNote})
  const initial=await actions.openProject(first.id)
  const resume=doc=>({...saved,parent:doc.id,attempts:doc.attempts,
    entries:doc.entries.map(({link,number})=>({link,number}))})
  await assert.rejects(actions.saveProject({...resume(initial),attempts:[]}))
  const rows=structuredClone(initial.attempts)
  rows[0].measurement=Object.fromEntries(Object.entries(rows[0].measurement).reverse())
  const clean=await actions.saveProject({...resume(initial),attempts:rows})
  const unchanged=await actions.openProject(clean.id)
  assert.deepEqual(unchanged.attempts,initial.attempts)
  const second=await actions.saveProject({...resume(unchanged),
    replayNote:{...replayNote,project:clean.id,event:2,note:'Second note'}})
  const current=await actions.openProject(second.id)
  assert.deepEqual(current.attempts[0].replayNotes.map(r=>r.note),['First note','Second note'])
  assert.deepEqual(current.attempts[0].measurement,attempt.measurement)
  const changed=structuredClone(current.attempts)
  changed[0].replayNotes[0].note='Altered note'
  await assert.rejects(actions.saveProject({...resume(current),attempts:changed}))
  const resumed=resume(current)
  const next=await actions.saveProject({...resumed,attempts:[...draft.attempts,...current.attempts],
    observation:{...draft.observation,...resumed.entries[0]}})
  const reopened=await actions.openProject(next.id)
  assert.equal(reopened.attempts.length,2)
  assert.deepEqual(reopened.attempts[1],current.attempts[0])
  assert.deepEqual((await actions.openProject(first.id)).attempts,initial.attempts)
})
