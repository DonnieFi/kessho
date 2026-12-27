import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spoolStore,reviewSpoolman} from '../spools.mjs'
import {deviceStore} from '../workshop-store.mjs'
import {desktop,digest} from '../studio.mjs'
import {emptyCatalog,noObservation,linkedStock,stock,reviewDays,spoolmanBytes} from '../ui/stock.js'

async function library(t) {
  const directory=await mkdtemp(join(tmpdir(),'kessho-spools-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  return {directory,root:join(directory,'.kessho-workshop'),...spoolStore(directory)}
}
const create=(catalog={},reading={},identity=null)=>({id:null,base:null,value:{type:'create',
  catalog:{...emptyCatalog(),name:'Sky',material:'PLA',colour:'Blue',hex:'89c3f0',...catalog},
  reading:{...noObservation(),...reading},identity}})
const change=(r,value)=>({id:r.id,base:r.revision,value})
const usage=(eventId='sample-01',amountMg=2100,holdId=null)=>({type:'consume',eventId,amountMg,holdId,
  evidence:'weighed',uncertaintyMg:50,source:'Scale'})
const reserve=(holdId,amountMg)=>({type:'reserve',holdId,amountMg})
const release=holdId=>({type:'release',holdId})
const known={basis:'weighed',amountMg:125000,uncertaintyMg:1000}
const observe=reading=>({type:'observe',reading:{...noObservation(),...reading}})
const encode=data=>Buffer.from(typeof data==='string'?data:JSON.stringify(data)).toString('base64')

test('identical colours keep distinct lots, tare, purchase currency, placement and unknowns on restart',async t=>{
  const {directory,root,saveSpool}=await library(t)
  const {actions,config}=desktop({},directory)
  assert.deepEqual((await actions.listSpools()).items,[])
  assert.deepEqual(await readdir(directory),[])
  const a=await saveSpool(create({lot:'L-42',source:'Local shop',location:'Box 3',manufacturer:'Mill',
    placement:'external',initialMg:1000000,price:'19.75',currency:'cad',tareMg:205500},
    {...known,basis:'gross',amountMg:330500,source:'Bench scale'}))
  const b=await saveSpool(create({lot:'L-43',placement:'storage',price:'11.00',currency:'USD'}))
  const c=await saveSpool(create({lot:'L-43'}, {...known,amountMg:0}))
  assert.equal(new Set([a.id,b.id,c.id]).size,3)
  assert.equal(a.spool.catalog.currency,'CAD')
  assert.equal(a.spool.catalog.placement,'external')
  assert.equal(a.spool.catalog.hex,b.spool.catalog.hex)
  assert.equal(stock(a).remainingMg,125000)
  assert.equal(stock(a).availableMg,124000)
  assert.equal(stock(b).remainingMg,null)
  assert.equal(stock(b).availableMg,null)
  assert.equal(stock(c).remainingMg,0)
  assert.equal(stock(c).availableMg,0)
  assert.equal(stock(b).basis,'unknown')
  assert.deepEqual((await deviceStore(directory).listDevices()).items,[])
  assert.doesNotMatch(JSON.stringify(config),/L-42|Sky|spool/i)
  const edit=await actions.saveSpool(change(a,{type:'edit',catalog:{...a.spool.catalog,location:'Drawer'}}))
  assert.deepEqual(edit.spool.balance,a.spool.balance)
  const tare=await actions.saveSpool(change(edit,{type:'edit',catalog:{...edit.spool.catalog,tareMg:201000}}))
  assert.equal(stock(tare).stale,true)
  assert.equal(stock(tare).remainingMg,125000)
  assert.equal(tare.spool.balance.tareMg,205500)
  const reopened=spoolStore(directory)
  assert.deepEqual((await reopened.spoolHistory(a.id)).records,[a,edit,tare])
  assert.deepEqual((await reopened.spoolHistory(b.id)).records,[b])
  const inventory=await reopened.listSpools()
  assert.equal(inventory.items.length,3)
  assert.deepEqual(linkedStock(inventory,a),{status:'changed',stock:null})
  assert.deepEqual(linkedStock(inventory,tare),{status:'current',stock:stock(tare)})
  assert.deepEqual(linkedStock(inventory,{id:'missing'}),{status:'missing',stock:null})
  for (const file of await readdir(root)) assert.doesNotMatch(file,/Blue|Sky|L-4|shop/)
})

test('reservations, usage, release and explicit corrections keep separate evidence; only consumption debits stock',async t=>{
  const {saveSpool,spoolHistory}=await library(t)
  const first=await saveSpool(create({},known))
  const a=await saveSpool(change(first,reserve('part-a',100000)))
  assert.equal(stock(a).remainingMg,125000)
  assert.equal(stock(a).reservedMg,100000)
  assert.equal(stock(a).availableMg,24000)
  for (const value of [reserve('part-a',100),reserve('other',24001),usage('unlinked',25001),
    usage('unlinked',3000,'elsewhere'),release('missing'),{type:'edit',catalog:{...a.spool.catalog,archived:true}}])
    await assert.rejects(saveSpool(change(a,value)))
  const b=await saveSpool(change(a,reserve('part-b',24000)))
  const used=await saveSpool(change(b,usage('piece-01',92500,'part-a')))
  assert.equal(stock(used).basis,'estimated')
  assert.equal(stock(used).remainingMg,32500)
  assert.equal(stock(used).uncertaintyMg,1050)
  assert.equal(stock(used).reservedMg,31500)
  assert.equal(stock(used).availableMg,0)
  assert.equal(stock(used).atRisk,true)
  assert.equal(stock(used).observedAt,first.at)
  assert.equal(used.spool.balance.amountMg,125000)
  const freed=await saveSpool(change(used,release('part-a')))
  assert.equal(stock(freed).reservedMg,24000)
  assert.equal(stock(freed).remainingMg,32500)
  const correction=await saveSpool(change(freed,observe({...known,amountMg:13000})))
  assert.equal(stock(correction).basis,'weighed')
  assert.equal(stock(correction).conflict,true)
  assert.equal(stock(correction).availableMg,0)
  await assert.rejects(saveSpool(change(correction,reserve('part-c',1))))
  const last=await saveSpool(change(correction,release('part-b')))
  assert.equal(stock(last).conflict,false)
  assert.equal(stock(last).availableMg,12000)
  const archived=await saveSpool(change(last,{type:'edit',catalog:{...last.spool.catalog,archived:true}}))
  assert.equal(stock(archived).availableMg,null)
  await assert.rejects(saveSpool(change(archived,usage())))
  assert.equal((await spoolHistory(first.id)).records.length,8)
})

test('a consumption retry returns the original result despite restarts, later usage or new observations',async t=>{
  const {saveSpool,directory,spoolHistory}=await library(t)
  const a=await saveSpool(create({},known)),b=await saveSpool(create({},known))
  const second=spoolStore(directory)
  const input=change(a,usage())
  const pair=await Promise.all([saveSpool(input),second.saveSpool(input)])
  const original=pair.find(r=>!r.replayed)
  assert.deepEqual(pair.find(r=>r.replayed),{...original,replayed:true})
  const more=await saveSpool(change(original,usage('sample-02')))
  assert.equal(stock(more).remainingMg,120800)
  const correction=await saveSpool(change(more,observe({...known,amountMg:120000})))
  const reopened=spoolStore(directory)
  assert.deepEqual(await reopened.saveSpool(input),{...original,replayed:true})
  assert.equal((await reopened.saveSpool(change(correction,usage()))).replayed,true)
  for (const retry of [change(correction,usage('sample-01',2200)),change(correction,{...usage(),evidence:'estimated'}),
    change(b,usage()),change(a,usage('fresh')), {...input,base:b.revision}])
    await assert.rejects(reopened.saveSpool(retry))
  assert.deepEqual((await spoolHistory(a.id)).records,[a,original,more,correction])
  assert.deepEqual((await spoolHistory(b.id)).records,[b])
  const race=await Promise.allSettled([saveSpool(change(correction,usage('contested'))),
    second.saveSpool(change(b,usage('contested')))])
  assert.equal(race.filter(result=>result.status==='fulfilled').length,1)
})

test('stale, unknown and estimated stock never invents a weighing, available mass or zero error',async t=>{
  const {saveSpool}=await library(t)
  const a=await saveSpool(create())
  const used=await saveSpool(change(a,usage()))
  assert.equal(stock(used).remainingMg,null)
  assert.equal(stock(used).availableMg,null)
  assert.equal(used.spool.balance.consumedMg,2100)
  assert.equal(stock(used).basis,'unknown')
  await assert.rejects(saveSpool(change(used,reserve('A',1))))
  const estimate=await saveSpool(change(used,observe({basis:'estimated',amountMg:180000})))
  assert.equal(stock(estimate).uncertaintyMg,null)
  assert.equal(stock(estimate).unreservedMg,180000)
  assert.equal(stock(estimate).availableMg,null)
  const expires=Date.parse(estimate.at)+reviewDays*86400000
  assert.equal(stock(estimate,expires-1).stale,false)
  assert.equal(stock(estimate,expires).stale,true)
  assert.equal(stock(estimate,expires).unreservedMg,null)
  const stale=await saveSpool(change(estimate,observe({...known,stale:true})))
  assert.equal(stock(stale).availableMg,null)
  await assert.rejects(saveSpool(change(stale,reserve('A',1))))
  await assert.rejects(saveSpool(change(stale,usage('stale'))))
  const reset=await saveSpool(change(stale,observe({})))
  await assert.rejects(saveSpool(change(reset,observe({...known,observedAt:'2001-01-01T00:00:00.000Z'}))))
})

const snapshot=[{id:4,archived:false,registered:'2026-01-01T00:00:00Z',last_used:'2026-05-20T15:12:43Z',
  filament:{id:31,name:'Cloud',material:'PLA',density:1.24,diameter:1.75,color_hex:'F8F6F2',
    vendor:{name:'Fixture'},weight:1000,spool_weight:160},lot_nr:'F-1',spool_weight:191.2,
  price:23.25,remaining_weight:281.56789,used_weight:718.43211,location:'Dry box',
  extra:{active_tray:'never-import'},comment:'never-import',tags:[{uid:'never-import'}]},
  {id:5,archived:true,filament:{id:31,weight:1000,spool_weight:160},used_weight:150}]

test('review a bounded read-only Spoolman copy and confirm one identity per library without implicit sync',async t=>{
  const {directory,importSpoolman,saveSpool,listSpools}=await library(t)
  const data=encode(snapshot)
  const result=reviewSpoolman(data)
  assert.deepEqual(await readdir(directory),[])
  assert.equal(result.items.length,2)
  assert.equal(result.sha256,digest(Buffer.from(data,'base64')))
  assert.doesNotMatch(JSON.stringify(result),/never-import|last_used|tags|extra|registered/)
  assert.equal(result.items[0].catalog.price,'23.25')
  assert.equal(result.items[0].catalog.tareMg,191200)
  assert.equal(result.items[0].catalog.currency,null)
  assert.equal(result.items[1].catalog.tareMg,null)
  assert.equal(result.items[1].reading.amountMg,null)
  const input={data,sha256:result.sha256,row:1,library:'Main',currency:'EUR'}
  for (const bad of [{row:0},{row:3},{sha256:'0'.repeat(64)},{data:encode(snapshot.toReversed())},
    {library:'https://localhost'},{currency:'$'},{path:'x'},{sync:true}]) await assert.rejects(importSpoolman({...input,...bad}))
  assert.deepEqual(await readdir(directory),[])
  const race=await Promise.allSettled([importSpoolman(input),spoolStore(directory).importSpoolman(input)])
  const [record]=race.filter(r=>r.status==='fulfilled').map(r=>r.value)
  assert.equal(race.filter(r=>r.status==='rejected').length,1)
  assert.equal(record.source,'spoolman')
  assert.equal(record.spool.catalog.currency,'EUR')
  assert.equal(record.spool.identity.library,'main')
  assert.equal(record.spool.identity.sha256,result.sha256)
  assert.equal(record.spool.identity.spoolId,4)
  assert.equal(record.spool.identity.filamentId,31)
  assert.equal(record.spool.catalog.placement,null)
  assert.equal(stock(record).basis,'estimated')
  assert.equal(stock(record).remainingMg,281568)
  assert.equal(stock(record).observedAt,null)
  assert.equal(stock(record).stale,true)
  assert.equal(stock(record).availableMg,null)
  await assert.rejects(saveSpool(create({},known,record.spool.identity)))
  const manual={...record.spool.identity,sha256:null,row:null}
  await assert.rejects(saveSpool(create({},known,manual)))
  await assert.rejects(importSpoolman({...input,library:'MAIN'}))
  const separate=await saveSpool(create({},known,{...manual,library:'other'}))
  assert.notEqual(separate.id,record.id)
  assert.equal((await listSpools()).items.length,2)
})

test('invalid snapshots and forged edits cannot create records or replace derived values',async t=>{
  const {directory,saveSpool}=await library(t)
  const row=snapshot[0]
  for (const bad of ['','file:///tmp','/w==',encode('{}'),encode(Array(129).fill(row)),encode([row,row]),
    encode([{...row,id:-1}]),encode([{...row,remaining_weight:'300g'}]),encode([{...row,price:1e12}]),
    encode([{...row,filament:{...row.filament,color_hex:'url(attack)'}}]),
    encode([{...row,extra:Array.from({length:50010},()=>0)}]),
    encode('[{"id":9,"\\u0069d":2,"filament":{"id":1},"archived":false}]'),
    encode([{...row,extra:JSON.parse('['.repeat(16)+'0'+']'.repeat(16))}]),encode(' '.repeat(spoolmanBytes+1))])
    assert.throws(()=>reviewSpoolman(bad),/valid Spoolman/)
  for (const extra of [{id:'a'},{url:'address'},{start:true},{balance:known},{name:' '},{source:'\u202ehidden'},
    {initialMg:1.2},{tareMg:-1},{hex:'gggggg'},{price:'2e5'},{currency:'EUR.'},{placement:'AMS 5'},
    {densityGcm3:0},{diameterMm:NaN},{lot:'L'.repeat(65)},{archived:'false'}])
    await assert.rejects(saveSpool(create(extra)))
  for (const r of [{amountMg:1},{basis:'gross',amountMg:1000},{basis:'weighed'},{basis:'bad'},{uncertaintyMg:0},
    {basis:'weighed',amountMg:100,observedAt:'2999-10-03T14:00:00.000Z'}]) await assert.rejects(saveSpool(create({},r)))
  assert.deepEqual(await readdir(directory),[])
  const a=await saveSpool(create({},known))
  for (const value of [create().value,{type:'erase'}, {...usage(),eventId:'bad id'}, {...usage(),amountMg:0},
    {...usage(),evidence:'requested'},{...usage(),holdId:'missing'},{...usage(),uncertaintyMg:-1},
    {...usage(),remainingMg:1},{...reserve('A',-5)},{type:'edit',catalog:{...a.spool.catalog,holds:[]}}])
    await assert.rejects(saveSpool(change(a,value)))
})

test('damaged stock leaves verified history readable, independent edits available and usage blocked',async t=>{
  const {root,saveSpool,spoolHistory,listSpools}=await library(t)
  const a=await saveSpool(create({},known)),b=await saveSpool(create({},known))
  const used=await saveSpool(change(a,usage()))
  const path=join(root,(await readdir(root)).find(file=>file.includes(used.revision)))
  const raw=await readFile(path,'utf8')
  await writeFile(path,raw.replace('122900','122901'))
  assert.deepEqual(await spoolHistory(a.id),{id:a.id,damaged:true,records:[a]})
  const damaged=await listSpools()
  assert.equal(damaged.items.find(item=>item.id===a.id).latest,null)
  assert.deepEqual(linkedStock(damaged,used),{status:'damaged',stock:null})
  await assert.rejects(saveSpool(change(a,reserve('A',100))))
  await assert.rejects(saveSpool(change(b,usage())))
  assert.equal((await saveSpool(change(b,observe(known)))).sequence,2)
})
