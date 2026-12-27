import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile,readdir,rename,stat,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {captureMachine,checkedEvent,checkMachineLink,machineFields,machineLedger} from '../ui/machine-history.js'
import {desktop} from '../studio.mjs'
import {entry,project,recipe,replace,run,service,workshop} from './machine-samples.mjs'

test('manual events accept bounded measurements, explicit unknowns and closed fields only',async t=>{
  const {actions,first,add,read}=await workshop(t)
  for (const e of [entry,null,{}, {...run,extra:true},{...run,source:'sensor'},{...run,day:'2023-02-29'},
    {...run,day:'2024-04-31'},{...run,day:'0000-01-01'},{...run,day:123},{...run,outcome:'supported'},{...run,method:''},{...run,result:null},
    {...run,note:'a'.repeat(401)},{...run,note:'\u202e'},{...run,kind:'constructor'},{...run,title:'a\nb'},
    {...service,retire:'yes'},{...replace,diameterMm:.049},{...replace,diameterMm:.4001},{...replace,material:42},
    {...run,humidityPct:100.01},{...run,humidityPct:-1},{...run,temperatureC:NaN},{...run,temperatureC:-50.1},
    {...run,temperatureC:101},{...recipe(first.revision),calibration:'unknown'},
    {...recipe(first.revision),support:1},{...recipe(first.revision),layerMm:0}]) {
    assert.throws(()=>checkedEvent(e))
    await assert.rejects(add(first,e))
  }
  const attempt={id:first.id,base:first.revision,event:run}
  await assert.rejects(actions.saveMachineEvent({...attempt,at:'forged'}))
  await assert.rejects(actions.saveMachineEvent({...attempt,id:null,base:null}))
  await assert.rejects(actions.saveDevice({id:first.id,base:first.revision,value:{...first.value,event:run}}))
  await assert.rejects(add(first,recipe(first.revision)))
  await assert.rejects(add(first,{...entry,kind:'retire',reason:'Unknown'}))
  assert.deepEqual((await read(first)).records,[first])
  const saved=await add(first,{...run,day:null,note:null,temperatureC:null,humidityPct:null})
  assert.equal(saved.event.temperatureC,null)
  assert.deepEqual(saved.entered.trays,first.entered.trays)
})

test('only one physical printer is affected, including same-size replacements and intervening edits',async t=>{
  const {actions,first,create,add,read}=await workshop(t)
  const a=await add(first,run),b=await add(await create(),run)
  const old=await add(a,recipe(a.revision))
  await assert.rejects(add(b,recipe(a.revision)))
  await assert.rejects(add(a,service))
  const clean=await add(old,service)
  const update=await actions.saveDevice({id:first.id,base:clean.revision,value:{
    ...clean.value,name:'Different nickname',trays:['empty','blocked'],availability:'busy'}})
  const copy=await add(update,{...recipe(a.revision),from:old.revision})
  const before=await read(first)
  assert.deepEqual(machineLedger(before.records).current,a)
  const snapshot=captureMachine(before,old.revision)
  assert.equal(snapshot.revision,copy.revision)
  assert.deepEqual(snapshot.recipe.event,old.event)
  assert.deepEqual(snapshot.run.event,run)
  const swap=await add(copy,replace)
  assert.equal(swap.value.nozzleMm,first.value.nozzleMm)
  assert.equal(swap.value.calibration,null)
  const after=await read(first)
  const {current,recipes}=machineLedger(after.records)
  assert.equal(current,null)
  assert.deepEqual(recipes.map(row=>row.retired),Array(2).fill({sequence:swap.sequence,reason:'Nozzle replaced'}))
  assert.throws(()=>captureMachine(after,old.revision))
  assert.throws(()=>captureMachine(after,copy.revision))
  assert.throws(()=>captureMachine({...before,damaged:true}))
  assert.throws(()=>captureMachine({...before,id:b.id}))
  assert.match(checkMachineLink(snapshot,after),/Nozzle replaced/)
  assert.deepEqual(machineLedger((await read(b)).records).current,b)
  const fresh=await add(swap,run)
  await assert.rejects(add(fresh,{...recipe(fresh.revision),from:copy.revision}))
  await assert.rejects(add(fresh,recipe(a.revision)))
  const next=await add(fresh,recipe(fresh.revision))
  assert.equal(captureMachine(await read(first),next.revision).run.revision,fresh.revision)
  assert.deepEqual((await read(first)).records.slice(0,before.records.length),before.records)
})

test('retirement, later unsuccessful runs, service, firmware and direct hardware changes invalidate plans',async t=>{
  const {actions,first,add,read}=await workshop(t)
  let prior=first
  for (const change of [{...entry,kind:'retire',reason:'New test needed'},{...service,retire:true},
    {...run,outcome:'failed'},{...run,outcome:'inconclusive'}, {firmware:'Firmware B'},
    {modifications:'New fan',calibration:null},{nozzleMm:.6,calibration:null},{calibration:'Manual reference'}]) {
    const calibration=await add(prior,run)
    const plan=await add(calibration,recipe(calibration.revision))
    prior=change.kind?await add(plan,change):await actions.saveDevice({id:plan.id,base:plan.revision,value:{...plan.value,...change}})
    assert.equal(prior.value.calibration,change.calibration??null)
    const history=await read(prior)
    assert.equal(machineLedger(history.records).current,null)
    assert.throws(()=>captureMachine(history,plan.revision))
    await assert.rejects(add(prior,recipe(calibration.revision)))
  }
})

test('offline reports require a current chain, explicit notes and a generated private destination',async t=>{
  const {actions,first,directory,add,read}=await workshop(t)
  const calibration=await add(first,run)
  const plan=await add(calibration,recipe(calibration.revision))
  const current=await add(plan,replace)
  const request={id:first.id,base:current.revision,notes:false}
  const save=actions.exportMachineHistory
  for (const patch of [{base:plan.revision},{path:'forged'},{notes:'yes'},{notes:null},{id:'../elsewhere'}])
    await assert.rejects(save({...request,...patch}))
  const files=[]
  for (const notes of [false,true]) {
    const {name,count}=await save({...request,notes})
    assert.equal(count,4)
    assert.match(name,/^kessho-machine-(summary|with-notes)-[0-9a-f-]{36}\.json$/)
    files.push(name)
    const path=join(directory,name)
    assert.equal((await stat(path)).mode&0o777,0o600)
    const raw=await readFile(path,'utf8')
    const result=JSON.parse(raw)
    assert.equal(result.schema,'kessho.machine-history/1')
    assert.equal(result.events[2].calibrationSequence,calibration.sequence)
    assert.deepEqual(result.events[2].retired,{reason:'Nozzle replaced',sequence:4})
    assert.equal(result.events[2].humidityPct,48)
    assert.doesNotMatch(raw,/capabilities|trays|workshop-key|loaded|\.blob/)
    if (notes) {
      assert.equal(result.device,first.id)
      assert.deepEqual(result.events[1].details.event,run)
      assert.equal(result.events[2].details.revision,plan.revision)
    } else {
      assert.doesNotMatch(raw,/[0-9a-f]{12}|Private|Brass|2024|Flow|Clip|Synthetic|details|\.id/i)
      assert.ok(!raw.includes(first.id))
    }
  }
  assert.notEqual(files[0],files[1])
  const root=join(directory,'.kessho-workshop')
  const tail=(await readdir(root)).find(file=>file.includes(current.revision))
  await writeFile(join(root,tail),'tamper')
  const history=await read(first)
  assert.equal(history.damaged,true)
  assert.equal(history.records.length,3)
  await assert.rejects(save({...request,base:plan.revision}))
  await assert.rejects(add(plan,service))
  assert.throws(()=>captureMachine(history,plan.revision))
})

test('a native receipt and the exact printer observations survive restart, replacement and a later branch',async t=>{
  const {directory,first,add,read}=await workshop(t)
  const calibration=await add(first,run)
  const plan=await add(calibration,recipe(calibration.revision))
  const snapshot=captureMachine(await read(first),plan.revision)
  const {store,input,sha256,receiptSha256}=await project(directory)
  const observation={at:new Date().toISOString(),outcome:'Completed',sha256,receiptSha256,...machineFields(snapshot),
    spools:'Lot 1',note:'Private completed attempt',workshop:snapshot}
  const save=patch=>store.saveProject({...input,attempts:[{...observation,...patch}]})
  for (const patch of [{machine:'Renamed'},{firmware:'unset'},{nozzle:'Wrong'},{workshop:null},
    {workshop:{...snapshot,extra:'x'}},{workshop:{...snapshot,run:null}},
    {workshop:{...snapshot,recipe:{...snapshot.recipe,event:{...snapshot.recipe.event,note:'Forged'}}}},
    {receiptSha256:'a'.repeat(64)}]) await assert.rejects(save(patch))
  const initial=await save({})
  await add(plan,{...replace,diameterMm:.6})
  await assert.rejects(save({note:'New attempt with retired recipe'}))
  await assert.rejects(store.saveProject({...input,parent:initial.id,attempts:[observation,observation]}))
  const {actions}=desktop({},directory)
  const old=await actions.openProject(initial.id)
  assert.deepEqual(old.attempts,[observation])
  assert.equal(old.attempts[0].workshop.nozzleMm,.4)
  assert.match(checkMachineLink(snapshot,await read(first)),/Nozzle replaced.*0\.6 mm/)
  // A project backup can be reviewed without restoring the Workshop library.
  await rename(join(directory,'.kessho-workshop'),join(directory,'offline-workshop'))
  await assert.rejects(read(first))
  const request={project:initial.id,index:0,notes:false}
  for (const patch of [{project:'../x'},{project:input.parent},{index:1},{index:null},{notes:'yes'},{name:'forged'}])
    await assert.rejects(actions.exportMachineAttempt({...request,...patch}))
  const output=await actions.exportMachineAttempt(request)
  const report=JSON.parse(await readFile(join(directory,output.name)))
  assert.deepEqual(report,{schema:'kessho.machine-attempt/1',source:'manual',disclosure:'summary',
    outcome:'Completed',nozzleMm:.4,calibrationSequence:2,recipeSequence:3})
  const saved=await actions.exportMachineAttempt({...request,notes:true})
  const full=JSON.parse(await readFile(join(directory,saved.name)))
  assert.equal(full.details.note,observation.note)
  assert.equal(full.details.sha256,sha256)
  assert.equal(full.details.receiptSha256,receiptSha256)
  assert.deepEqual(full.details.workshop,snapshot)
  assert.ok(await actions.readProjectSlice(old.entries[0].link))
  const branch=await store.saveProject({...input,parent:initial.id,entries:[],branch:'Later',attempts:old.attempts})
  assert.deepEqual((await actions.openProject(branch.id)).attempts,old.attempts)
  assert.deepEqual((await actions.openProject(initial.id)).attempts,old.attempts)
})
