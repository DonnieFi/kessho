import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {blankDevice} from '../workbench/ui/devices.js'
import {captureMachine,machineEdit,machineLedger} from '../workbench/ui/machine-history.js'
import {historyReport} from '../workbench/machine-history.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

// Synthetic ordinals stand in for authenticated revisions. Storage, native
// receipts and cross-window checks are exercised by the Workshop tests.
function history(nozzleMm,privateText) {
  const records=[]
  const append=(value,event)=>{
    const sequence=records.length+1
    const record={id:'example',at:'2024-02-29',parent:records.at(-1)?.revision??null,
      sequence,revision:String(sequence).padStart(64,'0'),value,event}
    records.push(record)
    return record
  }
  const change=fields=>append({...records.at(-1).value,...fields})
  const add=input=>{
    const {value,event}=machineEdit(records,{day:'2024-02-29',temperatureC:21,humidityPct:40,note:privateText,...input})
    return append(value,event)
  }
  append({...blankDevice(),name:privateText,firmware:privateText,nozzleMm,nozzleMaterial:privateText})
  const run=()=>add({kind:'calibration',title:privateText,method:privateText,result:privateText,outcome:'accepted'})
  const recipe=(calibration,from=null)=>add({kind:'recipe',title:privateText,material:privateText,
    layerMm:.2,infillPct:25,support:false,calibration,from})
  const first=run(),plan=recipe(first.revision)
  return {records,add,change,run,recipe,first,plan,view:{records,id:first.id,damaged:false}}
}

const size=gen.int({min:50,max:5000})
const edits=gen.array(gen.int({min:0,max:6}),{maxLength:22})
propTest('nozzle replacement retires exactly the old run even when diameter, name and material are restored',
  {seed:43041,maxRuns:256},property(size,size,gen.bool(),edits,(a,b,same,changes)=>{
    const {records,add,change,run,recipe,first,plan,view}=history(a/1000,'Local')
    const snapshot=captureMachine(view,plan.revision)
    const original=structuredClone(snapshot)
    for (const code of changes) {
      if (code===0) change({name:'Other'})
      else if (code===1) change({availability:'busy'})
      else if (code===2) change({external:'empty'})
      else if (code===3) add({kind:'service',title:'Clean',retire:false})
      else if (code===4) change({feeder:'canvas',trays:['loaded',null]})
      else if (code===5) change({connection:'offline'})
      else recipe(first.revision,plan.revision)
    }
    assert.equal(machineLedger(records).current,first)
    assert.equal(captureMachine(view,plan.revision).recipe.revision,plan.revision)
    const replacement=add({kind:'nozzle',diameterMm:(same?a:b)/1000,material:'Local'})
    assert.equal(machineLedger(records).current,null)
    add({kind:'nozzle',diameterMm:a/1000,material:'Local'})
    const newRun=run()
    assert.throws(()=>captureMachine(view,plan.revision))
    assert.throws(()=>recipe(first.revision))
    assert.throws(()=>recipe(newRun.revision,plan.revision))
    for (const row of machineLedger(records).recipes)
      assert.deepEqual(row.retired,{sequence:replacement.sequence,reason:'Nozzle replaced'})
    const newPlan=recipe(newRun.revision)
    assert.equal(captureMachine(view,newPlan.revision).run.revision,newRun.revision)
    assert.deepEqual(snapshot,original)
    assert.deepEqual(captureMachine({...view,records:records.slice(0,3)},plan.revision),original)
  }))

propTest('changing private text, device IDs and entry dates leaves the default offline summary identical',
  {seed:43042,maxRuns:256},property(size,gen.int({min:1,max:1000000}),gen.bool(),(diameter,suffix,retire)=>{
    const reports=['A','B'].map(tag=>{
      const secret=tag+suffix
      const {records,add}=history(diameter/1000,secret)
      add({kind:'service',title:secret,retire})
      for (const record of records) {record.id=secret;record.at=secret}
      const privateCopy=historyReport(records,true)
      assert.equal(privateCopy.events[1].details.event.note,secret)
      return historyReport(records,false)
    })
    assert.deepEqual(...reports)
    assert.equal(reports[0].events[2].nozzleMm,diameter/1000)
    assert.equal(!!reports[0].events[2].retired,retire)
  }))
