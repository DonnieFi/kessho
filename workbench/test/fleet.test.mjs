import assert from 'node:assert/strict'
import {test} from 'node:test'
import {join} from 'node:path'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {desktop} from '../studio.mjs'
import {footprint,materialBudget,repeated,screenFit} from '../printer-fit.mjs'
import {feedReviewMs,reference} from '../ui/mapping.js'
import {replace} from './machine-samples.mjs'
import {fleetLab} from './fleet-samples.mjs'

const reasons=record=>[...record.conflicts,...record.warnings,...(record.rows??[]).map(reasons)].join(' ')
const first=async(lab,n=1)=>(await lab.check(n)).printers[0]
const edit=(actions,machine,change)=>actions.saveDevice({id:machine.id,base:machine.revision,
  value:{...machine.value,...change}})
const current=async actions=>[await actions.listProjects(),await actions.listDevices(),await actions.listSpools()]

test('one saved plate yields a repeatable fit, duration and material budget with no Workshop or project writes',async t=>{
  const lab=await fleetLab(t)
  const {directory,actions,slice,machine,blue,review,check}=lab
  const readback=await current(actions)
  const files=await readdir(directory,{recursive:true})
  const data=await check()
  assert.deepEqual(data.slice,slice)
  assert.equal(data.schema,'kessho.printer-fit/1')
  assert.deepEqual(data.shape,{sizeMm:[8,4,3],centerMm:[128,128],
    extentMm:[[123.998,132.002],[125.998,130.002],[0,3.002]]})
  assert.deepEqual([data.plates,data.unitsPerPlate,data.seconds,data.batchSeconds],[3,2,612,1836])
  const [p]=data.printers
  assert.equal(p.state,'eligible')
  assert.equal(p.handoff,'file-export-only')
  assert.equal(p.fit.state,'clear')
  assert.deepEqual(reference(p),reference(machine))
  assert.deepEqual(reference(p.mapping),reference(review))
  const [s]=p.rows
  assert.deepEqual(s.spool,reference(blue))
  assert.deepEqual([s.stock.reservedMg,s.requiredMg,s.availableMg,s.headroomMg,s.competing],[2000,6000,7000,1000,false])
  assert.deepEqual(p.cost,{currency:'CAD',unit:'0.0100',plate:'0.0200',batch:'0.0601'})
  assert.doesNotMatch(JSON.stringify(data),/other-job|gcode|transfer|dispatch|upload|remote|capabilities|token|profile|holdId/i)
  const restarted=desktop({},directory)
  const again=await restarted.actions.checkFleet({slice,plates:3,unitsPerPlate:2})
  assert.deepEqual({...again,at:data.at},data)
  assert.deepEqual(await current(restarted.actions),readback)
  assert.deepEqual(await readdir(directory,{recursive:true}),files)
  const later=await first(lab,4)
  assert.equal(later.state,'incompatible')
  assert.equal(later.rows[0].headroomMg,-1000)
  assert.equal(later.rows[0].competing,true)
  assert.match(reasons(later),/Competing material reservations/)
  assert.match(reasons(later),/Batch falls short by 1 g/)
  assert.equal(later.cost.batch,'0.0801')
})

test('one slice across CC2 and P1S keeps exclusions, availability, stale balance and fit independent',async t=>{
  const lab=await fleetLab(t)
  const {p1s,second}=await lab.addMixed()
  const {printers}=await lab.check()
  assert.deepEqual(printers.map(p=>p.state),['eligible','incompatible','unverified'])
  const [,blocked,stale]=printers
  assert.equal(blocked.id,p1s.id)
  assert.equal(blocked.status.value,'unavailable')
  assert.equal(blocked.rows[0].availableMg,2200)
  assert.match(reasons(blocked),/model differs/)
  assert.match(reasons(blocked),/touches exclusion 1 at X 121, Y 124 mm/)
  assert.match(reasons(blocked),/marked unavailable/)
  assert.equal(stale.id,second.id)
  assert.equal(stale.rows[0].stock.remainingMg,25000)
  assert.equal(stale.rows[0].availableMg,null)
  assert.equal(stale.rows[0].feed,'external')
  assert.match(reasons(stale),/Balance is stale/)
  assert.equal(stale.fit.state,'clear')
  assert.ok(printers.every(p=>p.handoff==='file-export-only'))
  const ams=await lab.check(3,1,lab.slices[2])
  assert.deepEqual(ams.tools,[])
  assert.equal(ams.printers[1].mapping,null)
  assert.match(reasons(ams.printers[1]),/AMS channel history is unknown/)
  assert.equal(ams.batchSeconds,null)
  assert.doesNotMatch(JSON.stringify(ams),/other-job|Blue <sample>/)
})

test('stale or future observations cannot qualify, even if the same machine was renamed or marked connected',async t=>{
  const now=Date.now()
  t.mock.timers.enable({apis:['Date'],now})
  const lab=await fleetLab(t)
  await lab.addMixed()
  t.mock.timers.tick(feedReviewMs-1)
  assert.equal((await first(lab)).state,'eligible')
  t.mock.timers.tick(1)
  const stale=await first(lab)
  assert.equal(stale.state,'unverified')
  assert.equal(stale.status.current,false)
  assert.equal(stale.connection.current,false)
  assert.match(reasons(stale),/Availability is stale/)
  assert.match(reasons(stale),/Load confirmation is stale/)
  assert.equal(stale.rows[0].availableMg,null)
  assert.ok(stale.cost.unknown)
  await edit(lab.actions,lab.machine,{name:'01 · New label',connection:'connected'})
  const renamed=await first(lab)
  assert.equal(renamed.connection.current,true)
  assert.equal(renamed.status.current,false)
  assert.equal(renamed.state,'unverified')
  t.mock.timers.setTime(now-1)
  assert.equal((await first(lab)).state,'unverified')
})

test('same-size hardware replacements invalidate linked assignments, even when another printer has the same name',async t=>{
  const lab=await fleetLab(t)
  const {actions,machine,slice,printer,map,route,blue}=lab
  const next=await actions.saveMachineEvent({id:machine.id,base:machine.revision,event:replace})
  const other=await printer(machine.value.name)
  const {printers}=await lab.check()
  const changed=printers.find(p=>p.id===machine.id),twin=printers.find(p=>p.id===other.id)
  assert.equal(changed.nozzleMm,.4)
  assert.equal(changed.state,'unverified')
  assert.match(reasons(changed),/Printer revision changed/)
  assert.equal(changed.rows[0].availableMg,null)
  assert.equal(twin.mapping,null)
  assert.equal(twin.state,'unverified')
  await map(slice,next,[route(blue)])
  assert.equal((await lab.check()).printers.find(p=>p.id===machine.id).state,'eligible')
  await edit(actions,next,{nozzleMm:.6})
  const replaced=(await lab.check()).printers.find(p=>p.id===machine.id)
  assert.equal(replaced.state,'incompatible')
  assert.match(reasons(replaced),/nozzle differs/)
})

test('a concurrent load claim or newer reservation cannot silently supply an old review',async t=>{
  const lab=await fleetLab(t)
  const {blue,slice,printer,map,route,hold,machine}=lab
  const other=await printer('02 · Other')
  await map(slice,other,[route(blue)])
  const ambiguous=await lab.check()
  for (const p of ambiguous.printers) {
    assert.equal(p.state,'unverified')
    assert.match(reasons(p),/Competing load confirmations/)
    assert.equal(p.rows[0].availableMg,null)
    assert.ok(p.cost.unknown)
  }
  const updated=await hold(blue,'second',2000)
  const old=await first(lab,3)
  assert.equal(old.state,'unverified')
  assert.equal(old.rows[0].stock,null)
  assert.equal(old.rows[0].availableMg,null)
  assert.deepEqual(old.rows[0].newerHolds,{revision:updated.revision,reservedMg:4000})
  assert.match(reasons(old),/Spool revision changed/)
  assert.match(reasons(old),/Competing material reservations/)
  await map(slice,machine,[route(updated)])
  assert.equal((await first(lab,3)).state,'incompatible')
  assert.equal((await first(lab,2)).state,'eligible')
})

test('a manual remap, wrong material or missing confirmation stays unresolved, even after acknowledgement',async t=>{
  const lab=await fleetLab(t)
  const {slice,machine,map,spool,route}=lab
  const other=await spool('Twin')
  const change=route(other,0,'tray-2')
  await map(slice,machine,[change])
  const swapped=await first(lab)
  assert.match(reasons(swapped),/Manual remap from Tray 1 to Tray 2/)
  assert.match(reasons(swapped),/Spool changed/)
  assert.equal(swapped.state,'unverified')
  await map(slice,machine,[{...change,confirmed:false}])
  const unchecked=await first(lab)
  assert.equal(unchecked.rows[0].availableMg,null)
  assert.equal(unchecked.state,'unverified')
  await map(slice,machine,[route(await spool('Lookalike',{material:'ABS'}))])
  const wrong=await first(lab)
  assert.equal(wrong.state,'incompatible')
  assert.match(reasons(wrong),/Wrong material/)
  assert.ok(wrong.cost.unknown)
})

test('separate costs preserve per-tool demand, unknowns, mixed currencies and exact final rounding',async t=>{
  const lab=await fleetLab(t)
  const {slices,machine,map,spool,blue,route}=lab
  const second=await spool('Second',{material:'PETG',currency:'USD'})
  await map(slices[1],machine,[route(blue),route(second,1,'tray-2')],13)
  const pair=await lab.check(2,4,slices[1])
  const [p]=pair.printers
  assert.deepEqual(p.rows.map(r=>r.requiredMg),[40,40])
  assert.equal(p.state,'unverified')
  assert.match(reasons(p),/Advance estimate only/)
  assert.match(p.cost.unknown,/Mixed currencies/)
  assert.equal(pair.seconds,null)
  const row={price:'1.2345',currency:'CAD',initialMg:1000,demandMg:100}
  assert.deepEqual(materialBudget([row,row],3,3),{currency:'CAD',unit:'0.0823',plate:'0.2469',batch:'0.7407'})
  assert.equal(materialBudget([row],1,1).unit,'0.1235')
  assert.equal(materialBudget([{...row,price:'0'}],1,1).unit,'0.0000')
  for (const change of [{currency:null},{price:null},{initialMg:0},{initialMg:null},{demandMg:null}])
    assert.ok(materialBudget([row,{...row,...change}],1,1).unknown)
  assert.equal(repeated(Number.MAX_SAFE_INTEGER,2),null)
  assert.equal(repeated(null,2),null)
  assert.equal(repeated(0,2),0)
})

test('stored XY placement governs fit and touching an exclusion fails the envelope screen',async t=>{
  const lab=await fleetLab(t)
  const {actions,machine,project}=lab
  const {transfer}=project.transfers.get('slice0')
  const shape=footprint(transfer,'cc2')
  const missing={...machine.value,exclusionsMm:null}
  assert.equal(screenFit(shape,missing).state,'unknown')
  assert.equal(screenFit(shape,{...missing,exclusionsMm:[]}).state,'clear')
  assert.equal(screenFit(shape,{...missing,buildMm:[256,null,256]}).state,'unknown')
  for (const rect of [[132.002,127,1,1],[118,125,5.998,1],[124,130.002,5,1],[126,124,1,1.998]])
    assert.equal(screenFit(shape,{...missing,exclusionsMm:[rect]}).state,'blocked')
  assert.equal(screenFit(shape,{...missing,exclusionsMm:[[132.003,125,1,2]]}).state,'clear')
  const prusa=structuredClone(transfer)
  Object.assign(prusa.adapter,{format:'kessho-slice/1',settings:{bedShape:'0x0,210x0,210x190,0x190'}})
  delete prusa.adapter.placement
  assert.deepEqual(footprint(prusa,'ender3').centerMm,[105,95])
  prusa.adapter.settings.bedShape='?'
  assert.equal(footprint(prusa,'ender3').extentMm,null)
  await edit(actions,machine,{buildMm:[130,256,2],exclusionsMm:[]})
  const p=await first(lab)
  assert.equal(p.fit.state,'blocked')
  assert.match(reasons(p),/X limit/)
  assert.match(reasons(p),/Z limit/)
  const legacy=await fleetLab(t,{placed:false})
  const unknown=await first(legacy)
  assert.equal(unknown.state,'unverified')
  assert.match(reasons(unknown),/placement unverified/)
  assert.equal(unknown.rows[0].headroomMg,5000)
  assert.equal((await legacy.check()).seconds,null)
})

test('unbound requests and altered project, machine, balance or mapping evidence cannot qualify',async t=>{
  const lab=await fleetLab(t)
  const {actions,slice,slices,project,directory}=lab
  const input={slice,plates:1,unitsPerPlate:1}
  for (const change of [{slice:null},{slice:{...slice,number:2}},{slice:{...slice,sha256:slices[1].sha256}},
    {slice:{...slice,receiptSha256:slices[2].receiptSha256}},{slice:{...slice,path:'file'}},{time:0},
    {slice:{...slice,project:'0'.repeat(64)}},{now:Date.now()},{state:'eligible'},{stock:[]},{devices:[]},
    {plates:2.5},{plates:0},{plates:-1},{plates:'4'},{unitsPerPlate:1001},{unitsPerPlate:NaN}])
    await assert.rejects(actions.checkFleet({...input,...change}))
  const {receipt,transfer}=project.transfers.get('slice0')
  for (const filename of [slice.project+'.json',transfer.sourceSha256+'.blob',slice.sha256+'.blob',receipt.gzipSha256+'.blob']) {
    const path=join(directory,'.kessho-projects',filename)
    const original=await readFile(path)
    await writeFile(path,'damaged')
    await assert.rejects(actions.checkFleet(input))
    await writeFile(path,original)
  }
  const root=join(directory,'.kessho-workshop')
  for (const filename of await readdir(root)) {
    const path=join(root,filename)
    const original=await readFile(path)
    await writeFile(path,'damaged')
    const unreadable=await first(lab)
    assert.equal(unreadable.state,'unverified')
    assert.match(reasons(unreadable),/damaged/i)
    await writeFile(path,original)
  }
  assert.equal((await first(lab)).state,'eligible')
})

test('jobs sharing a receipt or byte-identical slice in another project never inherit physical checks',async t=>{
  const lab=await fleetLab(t)
  const {project,check,slices,slice}=lab
  assert.equal(slices[1].receiptSha256,slice.receiptSha256)
  const sibling=await check(1,1,slices[1])
  assert.equal(sibling.printers[0].mapping,null)
  const child=await project.store.saveProject({...project.input,parent:slice.project,branch:'Child'})
  const other=await check(1,1,{...slice,project:child.id})
  assert.equal(other.printers[0].state,'unverified')
  assert.equal(other.printers[0].mapping,null)
  assert.equal(other.printers[0].rows.length,0)
  assert.equal((await first(lab)).state,'eligible')
})

test('multiple windows see a whole snapshot, then the next read invalidates a replaced assignment',async t=>{
  const lab=await fleetLab(t)
  const peers=Array.from({length:4},()=>desktop({},lab.directory).actions)
  const reads=peers.map(a=>a.checkFleet({slice:lab.slice,plates:3,unitsPerPlate:1}))
  const [reports,later]=await Promise.all([Promise.all(reads),lab.hold(lab.blue,'race',4000)])
  for (const {printers:[p]} of reports) {
    if (p.state==='eligible') assert.equal(p.rows[0].headroomMg,1000)
    else {
      assert.equal(p.state,'unverified')
      assert.equal(p.rows[0].availableMg,null)
      assert.equal(p.rows[0].newerHolds.revision,later.revision)
    }
  }
  const next=await first(lab,3)
  assert.equal(next.state,'unverified')
  assert.equal(next.rows[0].newerHolds.reservedMg,6000)
})

test('a second plan can cite the same load, but cannot confirm a different spool in its place',async t=>{
  const lab=await fleetLab(t)
  const {project,slice,blue,machine,map,route,spool}=lab
  const revision=await project.store.saveProject({...project.input,parent:slice.project,branch:'Alternative'})
  const other={...slice,project:revision.id}
  await map(other,machine,[route(blue)])
  const shared=await first(lab)
  assert.equal(shared.state,'eligible')
  assert.equal(shared.rows[0].availableMg,7000)
  await map(other,machine,[route(await spool('Different spool'))])
  const disputed=await first(lab)
  assert.equal(disputed.state,'unverified')
  assert.match(reasons(disputed),/Competing load confirmations/)
  assert.equal(disputed.rows[0].availableMg,null)
})
