import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {chmod,link,lstat,readFile,readdir,rename,symlink,unlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {desktop,materialize} from '../studio.mjs'
import {projectStore} from '../projects.mjs'
import {recallStore} from '../recall.mjs'
import {reference} from '../ui/mapping.js'
import {machineFields,captureMachine} from '../ui/machine-history.js'
import {clock,dimension,spoolRow} from './measurement-samples.mjs'
import {replace} from './machine-samples.mjs'
import {recallLab,restoredDuplicates,timedLab} from './recall-samples.mjs'

const key=({id,revision})=>({id,revision})
const file=(lab,id)=>join(lab.directory,'.kessho-recall',id+'.json')
const revision=(lab,id)=>join(lab.directory,'.kessho-projects',id+'.json')
const traces=async actions=>[await actions.listProjects(),await actions.listDevices(),await actions.listSpools()]

test('only chosen attempts persist, and opening a citation resolves the signed origin through a later branch',async t=>{
  const lab=await recallLab(t)
  const {actions,directory,record,remember,list,query}=lab
  const first=await record()
  const next=await record('Failed')
  const {attempts}=await actions.recallChoices({project:next.project})
  assert.deepEqual(attempts.map(r=>r.id),[next.id,first.id])
  assert.equal((await list()).items.length,0)
  assert.equal((await query()).state,'abstain')
  await assert.rejects(lstat(join(directory,'.kessho-recall')),{code:'ENOENT'})
  const before=await traces(actions)
  const owner=await readFile(revision(lab,next.project))
  await remember({project:next.project,id:first.id})
  await assert.rejects(remember(first))
  const {actions:reopened}=desktop({},directory)
  const {items:[row],version}=await reopened.listRecall({})
  const detail=await reopened.readCitation(key(row))
  assert.equal(detail.project,next.project)
  assert.equal(detail.index,1)
  assert.equal(detail.origin,first.project)
  assert.equal(detail.id,first.id)
  assert.equal(detail.note,'Private note')
  assert.equal(detail.printer.revision,lab.plan.revision)
  assert.equal(detail.scenario.receiptSha256,lab.slice.receiptSha256)
  assert.equal(detail.scenario.sha256,lab.slice.sha256)
  assert.equal(detail.dimensions[0].uncertaintyUm,20)
  const report=await reopened.compareRecall({slice:lab.slice,device:lab.device,spool:lab.stock,version})
  assert.equal(report.state,'review')
  assert.deepEqual(report.findings.map(f=>[f.type,f.citations]),[['above',[1]]])
  assert.doesNotMatch(JSON.stringify(report),/Private note|suspicion|theory|photo|pixels|gcode|instructions/i)
  assert.deepEqual(await traces(reopened),before)
  assert.deepEqual(await readFile(revision(lab,next.project)),owner)
  const storage=file(lab,row.id)
  assert.equal((await lstat(storage)).mode&0o777,0o600)
  assert.equal((await lstat(join(directory,'.kessho-recall'))).mode&0o777,0o700)
  assert.doesNotMatch(await readFile(storage,'utf8'),/Private|Completed|Failed|Lot-90|measurement|nozzle|PLA/)
})

test('opposing measurements and interrupted runs cite every direct observation and exclude rehearsals',async t=>{
  const lab=await recallLab(t)
  const {high,low,failure,rehearsal}=await lab.mixed()
  await lab.remember(rehearsal)
  const simulation=await lab.query()
  assert.equal(simulation.state,'abstain')
  assert.deepEqual(simulation.findings,[])
  for (const row of [failure,high,low]) await lab.remember(row)
  const report=await lab.query()
  const [top]=report.rows
  assert.equal(top.id,failure.id)
  assert.equal(top.note,true)
  assert.equal(top.phase,'heating')
  assert.equal(report.rows.at(-1).scope,'rehearsal')
  assert.equal(report.state,'conflict')
  assert.deepEqual(report.findings.map(f=>f.type),['mixed','conflict'])
  const ids=f=>new Set(f.citations.map(n=>report.rows.find(r=>r.number===n).id))
  assert.deepEqual(ids(report.findings[0]),new Set([high.id,low.id,failure.id]))
  assert.deepEqual(ids(report.findings[1]),new Set([high.id,low.id]))
  const trace=await lab.actions.readCitation(key(top))
  assert.equal(trace.note,'Private interruption <img src=x>')
  assert.equal(trace.hypothesis,'Private theory')
  assert.doesNotMatch(JSON.stringify(report),/img|Private theory/)
  assert.deepEqual(await lab.query(),report)
})

test('changed hardware, another physical printer, a new spool, manual links and unknown lots cannot substitute',async t=>{
  const lab=await recallLab(t)
  const {actions,record,remember,query,values,plan,other,create,read}=lab
  const original=await record()
  await remember(original)
  const partial=await record('Completed',{coverage:'partial'})
  await remember(partial)
  const hand=await record('Completed',{spools:[{...spoolRow,material:'PLA',name:'Private reel',lot:'Lot-901'}]})
  await remember(hand)
  const twin=await create()
  const link=captureMachine(await read(twin))
  const match=await record('Completed',values,{workshop:link,...machineFields(link)})
  await remember(match)
  const exact=await query()
  assert.deepEqual(exact.rows.filter(r=>r.scope==='direct').map(r=>r.id),[original.id])
  assert.match(exact.rows.find(r=>r.id===match.id).reasons.join(' '),/Different physical printer/)
  assert.match(exact.rows.find(r=>r.id===partial.id).reasons.join(' '),/single-spool scope/)
  for (const change of [{spool:null},{spool:reference(other)},{device:null},{device:reference(twin)}])
    assert.equal((await query(change)).state,'abstain')
  const next=await actions.saveMachineEvent({id:plan.id,base:plan.revision,event:replace})
  assert.equal(next.value.nozzleMm,plan.value.nozzleMm)
  await assert.rejects(query())
  const changed=await query({device:reference(next)})
  assert.equal(changed.state,'abstain')
  assert.match(changed.rows.find(r=>r.id===original.id).reasons.join(' '),/revision changed/)
  const again=await actions.saveSpool({id:lab.spool.id,base:lab.spool.revision,value:{type:'edit',
    catalog:{...lab.spool.spool.catalog,lot:null}}})
  await assert.rejects(query({device:reference(next)}))
  assert.equal((await query({device:reference(next),spool:reference(again)})).state,'abstain')
})

test('estimates, absent uncertainty and nominal values and incomplete attempts never yield fit advice',async t=>{
  const lab=await recallLab(t)
  const dimensions=[{...dimension,source:'estimate',resolutionUm:null},
    {...dimension,uncertaintyUm:null},{...dimension,targetUm:null}]
  await lab.remember(await lab.record('Completed',{dimensions}))
  const report=await lab.query()
  assert.deepEqual(report.rows[0].fit,[])
  assert.equal(report.findings[0].type,'insufficient')
  await lab.remember(await lab.record('Aborted',{dimensions:[dimension]}))
  const next=await lab.query()
  assert.equal(next.state,'conflict')
  assert.deepEqual(next.findings.map(f=>f.type),['mixed'])
  assert.equal(next.rows[0].fit.length,0)
  assert.equal((await lab.actions.readCitation(key(report.rows[0]))).dimensions.length,3)
})

test('manual enrichment and replay notes remain pinned, and sibling retries cannot inflate the sample',async t=>{
  const {actions,draft,saved,list,remember}=await recallLab(t)
  const {observation,...manual}=draft
  const base=await actions.saveProject(manual)
  const choices=await actions.recallChoices({project:base.id})
  assert.equal(choices.manual,1)
  assert.equal(choices.attempts.length,0)
  const value={...draft,parent:base.id,observation:{...observation,existing:true,number:null,link:null}}
  const first=await actions.saveProject(value)
  const sibling=await actions.saveProject({...value,branch:'Duplicate'})
  const a=first.observed.attempt
  const annotated=await actions.saveProject({...saved,parent:first.id,attempts:[a],entries:[],
    replayNote:{index:0,id:a.measurement.id,project:first.id,event:1,range:0,note:'Private hypothesis',uncertaintyS:null}})
  await remember({project:annotated.id,id:a.measurement.id})
  await assert.rejects(remember({project:sibling.id,id:sibling.observed.attempt.measurement.id}))
  const detail=await actions.readCitation(key((await list()).items[0]))
  assert.equal(detail.origin,base.id)
  assert.equal(detail.project,annotated.id)
  assert.equal(detail.replay[0].anchor.basis,'operator-hypothesis')
  assert.equal(detail.replay[0].note,'Private hypothesis')
  assert.equal(detail.replay[0].uncertaintyS,null)
})

test('concurrent re-entry of one physical start creates one link, independent of ETA consent',async t=>{
  const lab=await timedLab(t)
  const {record,actions,directory,query,remember,list}=lab
  const peer=desktop({},directory).actions
  const first=await record('Completed',{clock,consent:false})
  const second=await record('Completed',{clock:{...clock,finished:'2024-02-29T00:12:00Z'},consent:true})
  const failed=await record('Failed',{clock})
  const race=await Promise.allSettled([remember(first),peer.rememberAttempt(second)])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  const {items,version}=await list()
  assert.equal(items.length,1)
  for (const retry of [first,second,failed]) await assert.rejects(remember(retry))
  assert.equal((await list()).version,version)
  assert.deepEqual((await query()).findings[0].citations,[1])
  const data=await readFile(file(lab,items[0].id),'utf8')
  assert.doesNotMatch(data,/\d{4}-\d\d-\d\dT|consent|started|finished|telemetry|Private/)
  await actions.forgetAttempt({...key(items[0]),confirmed:true})
  await remember(first)
  assert.equal((await query()).state,'review')
  for (const [row,expected] of [[first,false],[second,true]]) {
    const doc=await actions.openProject(row.project)
    assert.equal(doc.attempts[0].measurement.consent,expected)
  }
})

test('restored duplicate starts withhold guidance and both exports until one link is forgotten',async t=>{
  const lab=await restoredDuplicates(t)
  const {actions,list,query}=lab
  const {items,version}=await list()
  const result=await query()
  assert.ok(items.every(r=>r.duplicate))
  assert.equal(result.state,'incomplete')
  assert.deepEqual(result.findings,[])
  assert.ok(result.rows.every(r=>r.scope==='unavailable'&&r.reasons[0].includes('Duplicate')))
  await assert.rejects(actions.exportRecall({version}))
  await assert.rejects(actions.exportRecallComparison({version,slice:lab.slice,device:lab.device,spool:lab.stock}))
  for (const item of items) assert.equal((await actions.readCitation(key(item))).id,item.id)
  await actions.forgetAttempt({...key(items[0]),confirmed:true})
  assert.equal((await query()).state,'review')
})

test('concurrent starts on another physical printer and rehearsals remain independent',async t=>{
  const {record,remember,list,query,create,read}=await timedLab(t)
  const first=await record('Completed',{clock})
  const twin=captureMachine(await read(await create()))
  const other=await record('Failed',{clock},{workshop:twin,...machineFields(twin)})
  const rehearsal=await record('Completed',{kind:'synthetic',clock})
  for (const item of [first,other,rehearsal]) await remember(item)
  assert.equal((await list()).items.length,3)
  const {state,rows,findings}=await query()
  assert.equal(state,'review')
  assert.deepEqual(rows.map(r=>[r.id,r.scope]),[[first.id,'direct'],[other.id,'related'],[rehearsal.id,'rehearsal']])
  assert.deepEqual(findings[0].citations,[rows[0].number])
})

test('a contradictory clock cannot support fit advice while absent timing remains independent',async t=>{
  const lab=await timedLab(t)
  const {record,remember,query}=lab
  for (const day of ['2024-02-27','2099-05-01']) {
    const changed={...clock,started:day+'T00:00:00Z',finished:day+'T00:11:00Z'}
    await remember(await record('Completed',{clock:changed}))
  }
  const report=await query()
  assert.equal(report.state,'abstain')
  assert.deepEqual(report.findings,[])
  const reasons=report.rows.flatMap(r=>r.reasons).join(' ')
  assert.match(reasons,/predates the accepted calibration/)
  assert.match(reasons,/outside the signed observation/)
  const untimed=await record()
  await remember(untimed)
  const matched=await query()
  assert.equal(matched.state,'review')
  assert.deepEqual(matched.rows.filter(r=>r.scope==='direct').map(r=>r.id),[untimed.id])
  t.mock.timers.setTime(Date.parse(clock.finished)+1000)
  const rollback=await query()
  assert.equal(rollback.state,'abstain')
  assert.match(rollback.rows.find(r=>r.id===untimed.id).reasons.join(' '),/future/)
})

test('an inventory placeholder cannot establish a material lot',async t=>{
  const {actions,spool,query,record,remember}=await recallLab(t)
  const edited=await actions.saveSpool({id:spool.id,base:spool.revision,value:{type:'edit',
    catalog:{...spool.spool.catalog,lot:'N/A'}}})
  const ref=reference(edited)
  await remember(await record('Completed',{spools:[{...spoolRow,ref}]}))
  const result=await query({spool:ref})
  assert.equal(result.state,'abstain')
  assert.match(result.rows[0].reasons.join(' '),/lot or revision/)
})

test('interleaved Workshop edits invalidate comparison and export without publishing a stale result',async t=>{
  for (const changing of ['deviceHistory','spoolHistory']) {
    const {actions,directory,record,remember,list,device,spool,stock,slice,plan}=await recallLab(t)
    await remember(await record())
    const request={version:(await list()).version,device,spool:stock,slice}
    const peer=desktop({},directory).actions
    let edited=false
    const reader={...actions,async [changing](id) {
      const snapshot=await actions[changing](id)
      if (!edited) {
        if (changing==='deviceHistory') await peer.saveMachineEvent({id:plan.id,base:plan.revision,event:replace})
        else await peer.saveSpool({id:spool.id,base:spool.revision,value:{type:'edit',
          catalog:{...spool.spool.catalog,archived:true}}})
        edited=true
      }
      return snapshot
    }}
    const local=projectStore(directory,{transfers:new Map(),materialize,recall:recallStore(directory,reader,reader)})
    await assert.rejects(local.exportRecallComparison(request))
    assert.ok(edited)
    await assert.rejects(local.compareRecall(request))
    assert.equal((await readdir(directory)).some(name=>name.startsWith('kessho-recall-redacted-')),false)
  }
})

test('export permits only fixed outcomes, phases, counts and dimensions for the reviewed snapshot',async t=>{
  const lab=await recallLab(t)
  const {actions,directory,list,remember}=lab
  const {failure,high,rehearsal}=await lab.mixed()
  await assert.rejects(actions.exportRecall({version:(await list()).version}))
  await remember(failure)
  const old=await list()
  await remember(high)
  await remember(rehearsal)
  await assert.rejects(actions.exportRecall({version:old.version}))
  const {version}=await list()
  for (const extra of [{notes:true},{path:'elsewhere'},{items:[]},{project:failure.project}])
    await assert.rejects(actions.exportRecall({version,...extra}))
  const {name,count}=await actions.exportRecall({version})
  assert.equal(count,3)
  const path=join(directory,name)
  assert.equal((await lstat(path)).mode&0o777,0o600)
  const json=await readFile(path,'utf8')
  assert.doesNotMatch(json,/Private|History|Sample|Work[sS]hop|\bPLA\b|Lot-90|img|src=|controller|\b[0-9a-f]{8}\b|\d{4}-\d{2}|\.gcode|pixels|note|printer|method|feature/i)
  const report=JSON.parse(json)
  assert.deepEqual(Object.keys(report),['schema','disclosure','attempts'])
  assert.equal(report.disclosure,'redacted')
  for (const a of report.attempts) assert.deepEqual(Object.keys(a),
    ['number','kind','outcome','failurePhase','planned','good','dimensions'])
  assert.equal(report.attempts.find(r=>r.kind==='synthetic').outcome,'Aborted')
  assert.deepEqual(report.attempts.find(r=>r.outcome==='Completed').dimensions,
    [{source:'manual',targetUm:10000,observedUm:10100,resolutionUm:10,uncertaintyUm:20}])
  const request={version,device:lab.device,spool:lab.stock,slice:lab.slice}
  await assert.rejects(actions.exportRecallComparison({...request,findings:[]}))
  const result=await actions.exportRecallComparison(request)
  const guidance=await readFile(join(directory,result.name),'utf8')
  assert.doesNotMatch(guidance,/Private|History|Lot-90|<img|\b[0-9a-f]{8}\b|\d{4}-\d{2}|\.gcode|pixels|\bPLA\b/i)
  const redacted=JSON.parse(guidance)
  assert.equal(redacted.schema,'kessho.recall-guidance/1')
  const physical=redacted.attempts.filter(r=>r.kind==='physical')
  const fit=redacted.findings.find(f=>f.type==='above')
  const completed=physical.find(r=>r.outcome==='Completed')
  assert.equal(completed.readings[0].group,fit.group)
  assert.deepEqual(fit.citations,[completed.number])
  assert.equal(redacted.state,'conflict')
  assert.match(redacted.limits,/cannot establish a cause/)
  await remember(await lab.record('Aborted'))
  await assert.rejects(actions.exportRecallComparison(request))
})

test('exact local deletion removes one real file and rejects a stale request after re-enrollment',async t=>{
  const {directory,record,remember,list,actions}=await recallLab(t)
  const first=await record(),other=await record('Failed')
  const peer=desktop({},directory).actions
  const result=await Promise.allSettled([actions.rememberAttempt(first),peer.rememberAttempt(first)])
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1)
  await remember(other)
  const {items,version}=await list()
  const selected=items.find(r=>r.id===first.id)
  const remove={...key(selected),confirmed:true}
  const recordFile=join(directory,'.kessho-recall',first.id+'.json')
  const bytes=await readFile(recordFile)
  for (const extra of [{confirmed:false},{confirmed:1},{id:'../other'},{id:other.id},{revision:'0'.repeat(64)},
    {path:recordFile},{project:first.project}])
    await assert.rejects(actions.forgetAttempt({...remove,...extra}))
  assert.deepEqual(await readFile(recordFile),bytes)
  await actions.forgetAttempt(remove)
  await assert.rejects(lstat(recordFile),{code:'ENOENT'})
  await assert.rejects(peer.readCitation(key(selected)))
  assert.deepEqual((await peer.listRecall({})).items.map(r=>r.id),[other.id])
  const source=await actions.openProject(first.project)
  assert.equal(source.attempts[0].measurement.id,first.id)
  await remember(first)
  assert.notEqual((await list()).version,version)
  await assert.rejects(peer.forgetAttempt(remove))
  assert.notDeepEqual(await readFile(recordFile),bytes)
})

test('an unpublished draft grants no consent and a committed temporary alias is removed with its exact link',async t=>{
  const lab=await recallLab(t)
  const {actions,record,remember,list,query}=lab
  const first=await record(),other=await record('Failed')
  await remember(first)
  const path=file(lab,first.id)
  const draft=path+'.'+randomUUID()
  // Interruption before publishing. An orphan, even a complete signed one,
  // cannot authorize a citation, a comparison or removal of unrelated data.
  await rename(path,draft)
  const draftBytes=await readFile(draft)
  assert.equal((await list()).items.length,0)
  assert.equal((await query()).state,'abstain')
  await remember(first)
  await remember(other)
  // Interruption after link() but before cleanup by publishPrivate.
  const alias=path+'.'+randomUUID()
  await link(path,alias)
  const selected=(await list()).items.find(r=>r.id===first.id)
  assert.equal((await actions.readCitation(key(selected))).id,first.id)
  assert.equal((await query()).state,'conflict')
  const remove={...key(selected),confirmed:true}
  await assert.rejects(actions.forgetAttempt({...remove,confirmed:false}))
  assert.equal((await lstat(alias)).nlink,2)
  await actions.forgetAttempt(remove)
  for (const name of [alias,path]) await assert.rejects(lstat(name),{code:'ENOENT'})
  assert.deepEqual(await readFile(draft),draftBytes)
  assert.deepEqual((await list()).items.map(r=>r.id),[other.id])
  await remember(first)
  await assert.rejects(actions.forgetAttempt(remove))
})

test('an empty reference can be forgotten explicitly without accepting unauthenticated alias pairs',async t=>{
  const lab=await recallLab(t)
  const {actions,record,remember,list,query}=lab
  const first=await record(),second=await record('Failed')
  await remember(first)
  await remember(second)
  const prior=(await list()).items.find(r=>r.id===first.id)
  const path=file(lab,first.id)
  const alias=path+'.'+randomUUID()
  await writeFile(path,'')
  const damaged=(await list()).items.find(r=>r.id===first.id)
  assert.ok(damaged.damaged)
  assert.equal((await query()).state,'incomplete')
  await assert.rejects(actions.forgetAttempt({...key(prior),confirmed:true}))
  await link(path,alias)
  const remove={...key(damaged),confirmed:true}
  await assert.rejects(actions.forgetAttempt(remove))
  assert.equal((await lstat(alias)).nlink,2)
  await unlink(alias)
  await actions.forgetAttempt(remove)
  assert.deepEqual((await list()).items.map(r=>r.id),[second.id])
})

test('an interrupted deletion leaves a verifiable link and a full set of drafts cannot block its removal',async t=>{
  const lab=await recallLab(t)
  const {actions,record,remember,list}=lab
  const first=await record(),next=await record('Failed')
  await remember(first)
  const path=file(lab,first.id)
  const alias=path+'.'+randomUUID()
  await link(path,alias)
  const {items:[selected],limit}=await list()
  const confirmation={...key(selected),confirmed:true}
  // Simulate a stop between removing the matched alias and the live link.
  await unlink(alias)
  assert.equal((await actions.readCitation(key(selected))).id,first.id)
  for (let i=0;i<limit;i++)
    await writeFile(path+'.'+randomUUID(),'',{flag:'wx',mode:0o600})
  assert.equal((await list()).draftLimit,true)
  await assert.rejects(remember(next))
  await actions.forgetAttempt(confirmation)
  assert.deepEqual((await list()).items,[])
  await assert.rejects(actions.forgetAttempt(confirmation))
})

test('a mismatched or indirect temporary alias never authorizes deletion',async t=>{
  const lab=await recallLab(t)
  const ref=await lab.record()
  await lab.remember(ref)
  const remove={...key((await lab.list()).items[0]),confirmed:true}
  const path=file(lab,ref.id)
  const other=file(lab,randomUUID())+'.'+randomUUID()
  const before=await readFile(path)
  for (const alias of [link,symlink]) {
    await alias(path,other)
    await assert.rejects(lab.actions.forgetAttempt(remove))
    assert.deepEqual(await readFile(path),before)
    await unlink(other)
  }
  assert.equal((await lab.list()).items.length,1)
})

test('altered references or missing signed sources withhold recommendations and exports without changing projects',async t=>{
  const lab=await recallLab(t)
  const {record,remember,list,query,actions}=lab
  const first=await record(),next=await record('Failed')
  await remember(first)
  await remember(next)
  const selected=(await list()).items.find(r=>r.id===first.id)
  const data=JSON.parse(await readFile(file(lab,first.id),'utf8'))
  data.record.project=next.project
  for (const path of [revision(lab,first.project),file(lab,first.id)]) {
    const before=await readFile(path)
    await writeFile(path,JSON.stringify(data))
    const changed=await list()
    assert.ok(changed.items.find(r=>r.id===first.id).damaged)
    await assert.rejects(actions.readCitation(key(selected)))
    await assert.rejects(actions.exportRecall({version:changed.version}))
    const report=await query()
    assert.equal(report.state,'incomplete')
    assert.deepEqual(report.findings,[])
    assert.ok(report.rows.some(r=>r.scope==='unavailable'))
    await writeFile(path,before)
  }
  const original=JSON.parse(await readFile(revision(lab,first.project),'utf8'))
  for (const digest of [original.sourceSha256,original.entries[0].receipt.gzipSha256,lab.slice.sha256]) {
    const path=join(lab.directory,'.kessho-projects',digest+'.blob')
    const before=await readFile(path)
    await writeFile(path,'corrupt')
    await assert.rejects(actions.readCitation(key(selected)))
    await assert.rejects(actions.exportRecall({version:(await list()).version}))
    await assert.rejects(query())
    await writeFile(path,before)
  }
  assert.equal((await query()).state,'conflict')
})

test('the recall directory and each removable link must be private regular files without aliases',async t=>{
  const lab=await recallLab(t)
  const ref=await lab.record()
  await lab.remember(ref)
  const index=join(lab.directory,'.kessho-recall'),filePath=file(lab,ref.id)
  const remove={...key((await lab.list()).items[0]),confirmed:true}
  const attacker=join(lab.directory,'copied')
  await chmod(index,0o755)
  await assert.rejects(lab.list())
  await chmod(index,0o700)
  await chmod(filePath,0o644)
  await assert.rejects(lab.list())
  await chmod(filePath,0o600)
  await link(filePath,attacker)
  await assert.rejects(lab.actions.forgetAttempt(remove))
  await unlink(attacker)
  await rename(filePath,attacker)
  await symlink(attacker,filePath)
  await assert.rejects(lab.actions.forgetAttempt(remove))
  await assert.rejects(lab.list())
  await unlink(filePath)
  await rename(attacker,filePath)
  await rename(index,attacker)
  await symlink(attacker,index)
  await assert.rejects(lab.actions.forgetAttempt(remove))
  await assert.rejects(lab.list())
  assert.deepEqual(await readdir(attacker),[ref.id+'.json'])
})

test('renderer values cannot forge a recommendation, select uncertain provenance, or activate a project',async t=>{
  const lab=await recallLab(t)
  const {record,list,remember,query,actions,slice}=lab
  const first=await record()
  for (const change of [{project:'../fake'},{id:'not-an-id'},{kind:'physical'},{attempt:{}},{source:0}])
    await assert.rejects(remember({...first,...change}))
  await remember(first)
  const version=(await list()).version
  for (const patch of [{device:{...lab.device,revision:'a'.repeat(64)}},{device:false},
    {spool:lab.device},{feature:'body'},{kind:'physical'},{matches:true},{id:first.id},
    {slice:{...slice,number:2}},{slice:{...slice,receiptSha256:'0'.repeat(64)}},{version:'wrong'}])
    await assert.rejects(query(patch))
  const current=await actions.openProject(first.project)
  const untouched=current.entries[0].link
  const before=await actions.readProjectSlice(untouched)
  await query({version})
  assert.equal(await actions.readProjectSlice(untouched),before)
  assert.equal(actions.seal,undefined)
  assert.equal(actions.readSavedSlice,undefined)
})
