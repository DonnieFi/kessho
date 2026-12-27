import assert from 'node:assert/strict'
import {readFile,writeFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import test from 'node:test'
import {desktop} from '../studio.mjs'
import {mappingHistory,mappingStatus,mappingPlan} from '../mapping.mjs'
import {assessMapping,feedReviewMs,marginFromGrams,reference} from '../ui/mapping.js'
import {noObservation} from '../ui/stock.js'
import {mappingLab} from './mapping-samples.mjs'

const review=(api,session,rows,marginMg=0)=>api.reviewMapping({token:session.token,rows,marginMg})
const save=(api,{review},acknowledged)=>api.saveMapping({review,acknowledged})
const finding=r=>[...r.conflicts,...r.warnings].join(' ')

test('the exact native side determines part, tool, declaration, demand and external stock',async t=>{
  const {directory,actions:api,open,slices,device,external,row,addDevice}=await mappingLab(t)
  const [a,b]=slices
  assert.equal(a.receiptSha256,b.receiptSha256)
  assert.notEqual(a.sha256,b.sha256)
  const held=await api.saveSpool({id:external.id,base:external.revision,value:{type:'reserve',holdId:'other',amountMg:1000}})
  const data=await open(0)
  assert.deepEqual(data.plan.tools.map(n=>[n.tool,n.material,n.basis,n.demandMg]),[[0,'PLA','declared',1001]])
  const rows=[row(0,held,'external')]
  const checked=await review(api,data,rows,1999)
  assert.equal(checked.result.state,'matched')
  const line=checked.result.rows[0]
  assert.deepEqual([line.availableMg,line.requiredMg,line.headroomMg],[3000,3000,0])
  await assert.rejects(save(api,checked,true))
  const saved=await save(api,checked,false)
  assert.deepEqual(saved.value.quantities,[[3000,3000]])
  assert.deepEqual(saved.value.device,device)
  assert.deepEqual(saved.value.slice,a)
  assert.deepEqual(saved.value.rows,rows)
  assert.equal((await api.spoolHistory(held.id)).records.length,2)
  assert.deepEqual((await mappingHistory(directory,a,device)).history,[saved])
  const twin=reference(await addDevice())
  assert.deepEqual((await mappingHistory(directory,a,twin)).history,[])
  assert.equal((await api.openMapping({slice:a,device:twin})).status.state,'unknown')
  const host=desktop({},directory).actions
  const archived=await host.openMapping({slice:a,device})
  assert.equal(archived.status.state,'matched')
  assert.equal(archived.history[0].revision,saved.revision)
  const shortage=await review(host,archived,rows,2000)
  assert.equal(shortage.result.state,'conflict')
  assert.equal(shortage.result.rows[0].headroomMg,-1)
  assert.match(finding(shortage.result.rows[0]),/0.001 g/)
  const next=await save(host,shortage,true)
  assert.equal(next.parent,saved.revision)
  assert.equal((await open(1)).history.length,0)
  const file=join(directory,'.kessho-workshop','mappings.'+next.id+'.2.'+next.revision+'.json')
  await writeFile(file,Buffer.from('broken'))
  const broken=await open(0)
  assert.equal(broken.blocked,true)
  await assert.rejects(review(api,broken,rows))
})

test('duplicate colours retain distinct identities and wrong-material tray swaps remain conflicts after acknowledgement',async t=>{
  const {actions:api,open,row,a,b,machine,project}=await mappingLab(t)
  const data=await open()
  const tools=data.plan.tools
  assert.deepEqual(tools.map(n=>[n.tool,n.colour,n.material,n.labels[0].value,n.requested,n.requestCount,n.demandMg]),
    [[0,'#556677','PLA','border','tray-1',1,7],[1,'#556677','PETG','letters','tray-2',1,7]])
  const before=await api.listSpools()
  const records=await api.listProjects()
  const swapped=[row(0,b,'tray-2'),row(1,a,'tray-1')]
  const approved=await review(api,data,swapped,500)
  assert.equal(approved.result.state,'conflict')
  for (const r of approved.result.rows) {
    assert.match(finding(r),/swapped trays/)
    assert.match(finding(r),/Wrong material/)
    assert.match(finding(r),/purge requests/)
    assert.equal(r.requiredMg,507)
  }
  await assert.rejects(save(api,approved,false))
  assert.equal(approved.result.requiresAcknowledgement,true)
  const first=await save(api,approved,true)
  assert.equal(first.value.state,'conflict')
  assert.equal(first.value.acknowledged,true)
  await assert.rejects(save(api,approved,true))
  const again=await open()
  assert.equal(again.status.state,'conflict')
  const proposed=await review(api,again,[row(0),row(1)])
  assert.equal(proposed.result.state,'review')
  for (const r of proposed.result.rows) {
    assert.match(finding(r),/Manual remap/)
    assert.match(finding(r),/Spool changed/)
  }
  assert.deepEqual(await api.listSpools(),before)
  assert.deepEqual(await api.listProjects(),records)
  assert.deepEqual((await api.deviceHistory(machine.id)).records,[machine])
  const [{slots,...head}]=records
  assert.equal(records.length,1)
  assert.deepEqual(head,project.saved)
  assert.deepEqual(slots.map(s=>s.sha256),[...project.transfers.values()].map(e=>e.transfer.gcodeSha256))
})

test('missing, duplicated, archived and stale stock never produce independent available quantities',async t=>{
  const {actions:api,open,row,a,b,addSpool}=await mappingLab(t)
  const stale=await addSpool('PLA','Old',{}, {stale:true})
  const unknown=await addSpool('PLA','Missing',{},noObservation())
  const archived=await addSpool('PLA','Retired',{archived:true})
  const data=await open()
  for (const rows of [[row(0,a),row(1,a)],[row(0,a),row(1,b,'tray-1')]]) {
    const {result}=await review(api,data,rows)
    assert.equal(result.state,'conflict')
    for (const r of result.rows) assert.deepEqual([r.availableMg,r.headroomMg],[null,null])
  }
  for (const [spool,word] of [[stale,/stale/],[unknown,/Balance unknown/],[archived,/archived/]]) {
    const {result}=await review(api,data,[row(0,spool),row(1)])
    assert.equal(result.rows[0].availableMg,null)
    assert.match(finding(result.rows[0]),word)
  }
  const {result}=await review(api,data,[{...row(0,a,'tray-3'),confirmed:false},row(1,b,'tray-4')])
  assert.match(finding(result.rows[0]),/empty/)
  assert.match(finding(result.rows[0]),/not been confirmed/)
  assert.match(finding(result.rows[1]),/Feed state unknown/)
  const unassigned=await review(api,data,[{tool:0,feed:null,spool:null,confirmed:false},row(1)])
  assert.equal(unassigned.result.requiresAcknowledgement,true)
  assert.equal(unassigned.result.rows[0].availableMg,null)
})

test('changed holds, expired observations and device revisions require a new check without rebinding a saved review',async t=>{
  const {actions:api,open,slices,device,machine,row,a}=await mappingLab(t)
  const data=await open(0)
  const approval=await review(api,data,[row(0)])
  const first=await save(api,approval,false)
  const day=Date.parse(first.at)+feedReviewMs
  const expired=mappingStatus(data.plan,machine,data.library,first,null,day)
  assert.match(finding(expired.rows[0]),/observation is stale/)
  assert.match(finding(expired.rows[0]),/confirmation is stale/)
  const token=await review(api,await open(0),[row(0)])
  const reserved=await api.saveSpool({id:a.id,base:a.revision,value:{type:'reserve',holdId:'elsewhere',amountMg:4000}})
  await assert.rejects(save(api,token,false))
  const changed=await open(0)
  assert.equal(changed.status.rows[0].availableMg,null)
  assert.match(finding(changed.status.rows[0]),/revision changed/)
  await assert.rejects(review(api,changed,[row(0)]))
  const check=await review(api,changed,[row(0,reserved)])
  assert.equal(check.result.rows[0].availableMg,0)
  const edited=await api.saveDevice({id:device.id,base:device.revision,value:{...machine.value,trays:['empty','loaded']}})
  await assert.rejects(save(api,check,true))
  await assert.rejects(open(0))
  const newData=await api.openMapping({slice:slices[0],device:reference(edited)})
  assert.equal(newData.history.length,1)
  assert.match(finding(newData.status),/Printer revision changed/)
  assert.equal(newData.history[0].value.rows[0].spool.revision,a.revision)
  assert.equal(newData.history[0].value.device.revision,machine.revision)
})

test('painted volume references follow the logical remap while unsupported AMS stays unknown',async t=>{
  const {open,row,project,device,actions:api}=await mappingLab(t)
  const data=await open()
  // A deliberate contradiction can be tested only as a projection. A
  // manufactured transfer cannot become an authenticated painted revision.
  const {transfer,gcode}=project.transfers.get('slice1')
  const handoff={schema:'kessho.paint/1',sourceSha256:transfer.sourceSha256,
    posedSha256:transfer.posedSha256,target:transfer.adapter.target,
    parts:[{source:'Face',triangles:1,colour:'#112233',logical:1,assigned:'#556677'},
      {source:'Base',triangles:1,colour:'#556677',logical:0,assigned:'#112233'}]}
  const plan=await mappingPlan(data.plan.slice,{entry:{transfer:{...transfer,handoff}},job:project.pairJob,
    target:{printer:'cc2',id:transfer.adapter.target,label:data.plan.target},gcode,model:data.plan.model})
  const [a,b]=plan.tools
  assert.deepEqual(a.parts,[{name:'Base',triangles:1,source:'#556677',assigned:'#112233'}])
  assert.equal(b.parts[0].name,'Face')
  assert.equal(b.colour,'#556677')
  assert.match(a.problem,/disagree/)
  const result=assessMapping(plan,data.device,data.library,
    {device,rows:[row(0),row(1)],slice:plan.slice,marginMg:0})
  transfer.handoff=handoff
  await assert.rejects(project.store.saveProject(project.input))
  assert.match(finding(result.rows[0]),/colour differs/)
  const ams=await open(2)
  assert.deepEqual(ams.plan.tools,[])
  assert.match(ams.plan.problem,/AMS channel history is unknown/)
  await assert.rejects(review(api,ams,[row(0)]))
})

test('the browser cannot forge links, quantities, approvals, tools or assignments',async t=>{
  const {open,slices,device,actions:api,row}=await mappingLab(t)
  for (const patch of [{project:'../private'},{number:2},{sha256:slices[1].sha256},
    {receiptSha256:slices[2].receiptSha256},{tool:0}])
    await assert.rejects(api.openMapping({slice:{...slices[0],...patch},device}))
  const data=await open()
  data.plan.tools[0].demandMg=0
  const rows=[row(0),row(1)]
  for (const extra of [{marginMg:-1},{marginMg:0.5},{marginMg:100000001},{marginMg:'1'},{token:'forged'},
    {rows:[]},{rows:[row(0)]},{rows:[row(1),row(0)]},{rows:[row(0),row(0)]},{stock:[]},
    {rows:[{...row(0),material:'PLA'},row(1)]},{rows:[row(0,undefined,'tray-8'),row(1)]},
    {rows:[{...row(0),feed:null},row(1)]}])
    await assert.rejects(api.reviewMapping({token:data.token,rows,marginMg:1,...extra}))
  const {review:id,result}=await review(api,data,rows)
  assert.equal(result.rows[0].requiredMg,7)
  await assert.rejects(api.saveMapping({review:id,acknowledged:true,rows}))
  await assert.rejects(api.saveMapping({review:id,acknowledged:1}))
  await open(0)
  await assert.rejects(api.saveMapping({review:id,acknowledged:true}))
  assert.deepEqual(['0','0.005','10.2','100000','100000.1','-1','1e2','.5','5.1234',''].map(marginFromGrams),
    [0,5,10200,100000000,null,null,null,null,null,null])
})

test('signed but unrelated receipts and altered private assets cannot support a mapping',async t=>{
  const broken=await mappingLab(t,{invalid:true})
  await assert.rejects(broken.open())
  const {directory,open,actions:api,row,project}=await mappingLab(t)
  const {transfer,receipt}=project.transfers.get('slice1')
  const root=join(directory,'.kessho-projects')
  for (const filename of [project.saved.id+'.json',...[transfer.sourceSha256,transfer.gcodeSha256,receipt.gzipSha256].map(s=>s+'.blob')]) {
    const proof=await review(api,await open(),[row(0),row(1)])
    const path=join(root,filename)
    const original=await readFile(path)
    await writeFile(path,'changed')
    await assert.rejects(save(api,proof,true))
    await assert.rejects(open())
    await writeFile(path,original)
  }
  const files=await readdir(join(directory,'.kessho-workshop'))
  assert.ok(files.every(f=>!f.startsWith('mappings.')))
})

test('simultaneous windows cannot publish duplicate histories or edit from a stale base',async t=>{
  const {directory,slices,device,row}=await mappingLab(t)
  const hosts=[desktop({},directory).actions,desktop({},directory).actions]
  for (const margin of [0,50]) {
    const checked=await Promise.all(hosts.map(async api=>review(api,
      await api.openMapping({slice:slices[0],device}),[row(0)],margin)))
    const saved=await Promise.allSettled(hosts.map((api,i)=>save(api,checked[i],false)))
    assert.equal(saved.filter(s=>s.status==='fulfilled').length,1)
  }
  const data=await hosts[0].openMapping({slice:slices[0],device})
  assert.equal(data.history.length,2)
  assert.equal(data.history[1].parent,data.history[0].revision)
  const second={...data.device,value:{...data.device.value,nozzleMm:.6}}
  const result=assessMapping(data.plan,second,data.library,data.history[1].value)
  assert.match(finding(result),/nozzle differs/)
})
