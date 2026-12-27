import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chmod,link,mkdtemp,readFile,readdir,rename,rm,stat,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {desktop} from '../studio.mjs'
import {deviceStore,workshopStore} from '../workshop-store.mjs'
import {blankDevice,checkedDevice,examples,feeds} from '../ui/devices.js'

const setup=async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kessho-workshop-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  return {directory,root:join(directory,'.kessho-workshop'),key:join(directory,'.kessho-workshop-key'),
    ...deviceStore(directory)}
}
const blank=()=>({...blankDevice(),name:'Local printer'})
const create=value=>({id:null,base:null,value})
const edit=(record,changes)=>({id:record.id,base:record.revision,value:{...record.value,...changes}})

test('unconfigured printer is usable offline, separate from profile and project state',async t=>{
  const {directory}=await setup(t)
  const {actions,config}=desktop({},directory)
  assert.deepEqual((await actions.listDevices()).items,[])
  assert.deepEqual(await readdir(directory),[])
  const device=await actions.saveDevice(create(blank()))
  assert.equal(device.schema,'kessho.device/1')
  assert.equal(device.source,'manual')
  assert.equal(device.handoff,'file-export-only')
  assert.equal(device.value.connection,null)
  assert.ok(Object.values(device.value.capabilities).every(v=>v===null))
  assert.deepEqual(device.value.buildMm,[null,null,null])
  assert.deepEqual(feeds(device),[{id:device.id,revision:device.revision,key:'external',state:null,enteredAt:null}])
  assert.equal(config.slice,false)
  assert.equal(actions.slicePlate,undefined)
  const next=desktop({slicers:true},directory)
  assert.ok(next.config.targets.length)
  assert.deepEqual((await next.actions.listDevices()).items.map(x=>x.latest),[device])
  assert.ok(!JSON.stringify(next.config).includes(device.value.name))
  const checked=await next.actions.saveDevice(edit(device,{firmware:'v1',connection:'connected'}))
  const observed=await next.actions.saveDevice(edit(checked,{capabilities:{...device.value.capabilities,start:'supported'}}))
  assert.equal(observed.handoff,'file-export-only')
  assert.equal(observed.entered.capabilities.start,observed.at)
  assert.equal(observed.entered.capabilities.upload,null)
  assert.deepEqual(Object.keys(deviceStore(directory)).sort(),['deviceHistory','listDevices','saveDevice'])
  assert.deepEqual((await readdir(directory)).sort(),['.kessho-workshop','.kessho-workshop-key'])
})

test('two CC2s, P1S and offline Ender-3 keep independent records and dates after restart',async t=>{
  const {directory,root,key,saveDevice}=await setup(t)
  const devices=[]
  for (const {value} of examples()) devices.push(await saveDevice(create({...value,name:'Same label'})))
  assert.equal(new Set(devices.map(d=>d.id)).size,4)
  const [a,b,p,e]=devices
  assert.equal(a.value.nozzleMm,.4)
  assert.equal(b.value.nozzleMm,.6)
  assert.equal(b.value.calibration,null)
  assert.equal(b.value.trays,null)
  assert.equal(p.value.model,'p1s')
  assert.equal(e.value.connection,'file')
  assert.deepEqual(e.value.trays,[])
  const next=await saveDevice(edit(a,{name:'New label',trays:['empty',...a.value.trays.slice(1)]}))
  assert.equal(next.parent,a.revision)
  assert.equal(next.sequence,2)
  assert.equal(next.entered.trays[0],next.at)
  assert.deepEqual(next.entered.trays.slice(1),a.entered.trays.slice(1))
  assert.equal(next.entered.calibration,a.at)
  assert.equal(next.entered.availability,a.at)
  assert.equal(next.entered.capabilities.status,a.at)
  const again=deviceStore(directory)
  for (const record of devices) {
    const {records,damaged}=await again.deviceHistory(record.id)
    assert.equal(damaged,false)
    assert.deepEqual(records,record===a?[a,next]:[record])
  }
  assert.equal((await stat(key)).mode&0o777,0o600)
  assert.equal((await stat(root)).mode&0o777,0o700)
  const files=await readdir(root)
  assert.equal(files.length,5)
  for (const file of files) {
    assert.doesNotMatch(file,/Same label|New label/)
    assert.equal((await stat(join(root,file))).mode&0o777,0o600)
  }
  const separate=await setup(t)
  assert.deepEqual((await separate.listDevices()).items,[])
  await assert.rejects(separate.deviceHistory(a.id))
})

test('concurrent windows cannot fork the same printer or reuse a different printer’s revision',async t=>{
  const first=await setup(t)
  const second=deviceStore(first.directory)
  const [a,b]=await Promise.all([first.saveDevice(create(blank())),second.saveDevice(create(blank()))])
  const results=await Promise.allSettled([first.saveDevice(edit(a,{name:'One'})),second.saveDevice(edit(a,{name:'Two'}))])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const {records,damaged}=await first.deviceHistory(a.id)
  assert.equal(damaged,false)
  assert.equal(records.length,2)
  assert.deepEqual(records[1],results.find(r=>r.status==='fulfilled').value)
  await assert.rejects(first.saveDevice(edit(a,{availability:'service'})))
  await assert.rejects(first.saveDevice({...edit(b,{availability:'service'}),base:a.revision}))
  assert.deepEqual((await second.deviceHistory(b.id)).records,[b])
})

test('host accepts only bounded manual evidence and invalidates stale firmware checks and calibration',async t=>{
  const {directory,saveDevice,deviceHistory}=await setup(t)
  const custom={...blank(),model:'other',otherModel:'Desktop printer'}
  assert.deepEqual(checkedDevice(custom).otherModel,'Desktop printer')
  assert.throws(()=>checkedDevice({...custom,otherModel:'Different model'},custom))
  const value=examples()[0].value
  for (const extra of [{url:'local'},{credential:'fake'},{start:true},{profile:'cc2'},{source:'simulation'},
    {id:'a'},{handoff:'dispatch'},{at:'today'},{name:'  '},{name:'x'.repeat(49)},{name:'one\ntwo'},
    {name:'\u202etest'},{model:'__proto__'},{availability:'constructor'},{connection:'remote'},
    {otherModel:'Different family'},{nozzleMm:0},{nozzleMm:NaN},{nozzleMm:.3001},{buildMm:[1,1,Infinity]},
    {exclusionsMm:[[255,0,2,20]]},{exclusionsMm:Array(13).fill([0,0,1,1])},
    {feeder:'none'},{trays:[]},{trays:Array(17).fill(null)},{trays:['red']},{trays:[,]},
    {firmware:null},{capabilities:{...value.capabilities,control:'supported'}}]) {
    assert.throws(()=>checkedDevice({...value,...extra}))
    await assert.rejects(saveDevice(create({...value,...extra})),/Workshop unavailable/)
  }
  for (const input of [{...create(value),source:'manual'},{...create(value),base:'fake'},
    {id:'00000000-0000-4000-8000-000000000000',base:'0'.repeat(64),value},
    {...create(value),id:'../item'},null]) await assert.rejects(saveDevice(input))
  assert.deepEqual(await readdir(directory),[])
  const saved=await saveDevice(create(value))
  for (const change of [{model:'p1s'},{firmware:'v2'},{nozzleMm:.8},{modifications:'hotend'},{nozzleMaterial:'Steel'}])
    await assert.rejects(saveDevice(edit(saved,change)))
  const update=await saveDevice(edit(saved,{firmware:'v2',capabilities:blank().capabilities,nozzleMm:.8,calibration:null}))
  assert.equal(update.entered.calibration,null)
  assert.equal(update.entered.capabilities.status,null)
  assert.deepEqual((await deviceHistory(saved.id)).records,[saved,update])
  await assert.rejects(deviceHistory('../../file'))
})

test('changed payloads preserve only the verified prefix for review and isolate unrelated records',async t=>{
  const {root,directory,saveDevice}=await setup(t)
  const a=await saveDevice(create(blank())),b=await saveDevice(create(blank()))
  const later=await saveDevice(edit(a,{firmware:'Known'}))
  const path=join(root,(await readdir(root)).find(file=>file.includes(later.revision)))
  const doc=JSON.parse(await readFile(path,'utf8'))
  doc.value.name='Unverified text'
  await writeFile(path,JSON.stringify(doc))
  const again=deviceStore(directory)
  const {items}=await again.listDevices()
  assert.equal(items.length,2)
  assert.deepEqual(items.find(d=>d.id===a.id),{id:a.id,latest:null,damaged:true,count:1})
  assert.deepEqual(await again.deviceHistory(a.id),{id:a.id,records:[a],damaged:true})
  await assert.rejects(again.saveDevice(edit(a,{name:'Hidden'})))
  await assert.rejects(again.saveDevice(edit(later,{name:'Also hidden'})))
  const fresh=await again.saveDevice(edit(b,{name:'Still editable'}))
  assert.deepEqual((await again.deviceHistory(b.id)).records,[b,fresh])
})

test('incomplete chains, linked files, unsafe permissions and missing keys fail closed',async t=>{
  const {root,key,directory,saveDevice,listDevices,deviceHistory}=await setup(t)
  const a=await saveDevice(create(blank()))
  const later=await saveDevice(edit(a,{firmware:'Example'}))
  const file=join(root,(await readdir(root)).find(f=>f.includes(a.revision)))
  const moved=join(directory,'elsewhere')
  await rename(file,moved)
  assert.deepEqual(await deviceHistory(a.id),{id:a.id,records:[],damaged:true})
  await symlink(moved,file)
  assert.equal((await deviceHistory(a.id)).damaged,true)
  await rm(file)
  await link(moved,file)
  assert.equal((await deviceHistory(a.id)).damaged,true)
  await rm(moved)
  await chmod(file,0o644)
  assert.equal((await deviceHistory(a.id)).damaged,true)
  await chmod(file,0o600)
  assert.deepEqual((await deviceHistory(a.id)).records,[a,later])
  await chmod(root,0o755)
  await assert.rejects(listDevices())
  await chmod(root,0o700)
  await rename(root,moved)
  await assert.rejects(listDevices())
  await assert.rejects(saveDevice(create(blank())))
  await symlink(moved,root)
  await assert.rejects(listDevices())
  await rm(root)
  await rename(moved,root)
  await rm(key)
  await assert.rejects(listDevices())
  await assert.rejects(saveDevice(create(blank())))
  await assert.rejects(stat(key),{code:'ENOENT'})
})

test('trusted companion collections are separate and cannot be opened using a device ID',async t=>{
  const {directory,saveDevice,listDevices,deviceHistory}=await setup(t)
  const device=await saveDevice(create(blank()))
  const other=workshopStore(directory,{name:'localtest',schema:'test.only/1',normalize:value=>({value})})
  const entry=await other.append(create({deviceId:device.id,deviceRevision:device.revision}))
  assert.deepEqual((await listDevices()).items.map(d=>d.latest),[device])
  assert.deepEqual((await other.list()).items.map(d=>d.latest),[entry])
  await assert.rejects(other.read(device.id))
  await assert.rejects(deviceHistory(entry.id))
  await assert.rejects(other.append(create('x'.repeat(16*1024))))
  assert.throws(()=>workshopStore(directory,{name:'../outside'}))
})
