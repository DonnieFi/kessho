import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {blankDevice,deviceRevision} from '../workbench/ui/devices.js'
import {assessMapping,feedReviewMs,reference} from '../workbench/ui/mapping.js'
import {emptyCatalog,noObservation,spoolRevision} from '../workbench/ui/stock.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))
const now=Date.UTC(2025,2,16),at=new Date(now).toISOString()
const {device:value,entered}=deviceRevision({...blankDevice(),name:'Device',nozzleMm:.4,
  feeder:'canvas',trays:['loaded','loaded'],external:'loaded'},null,at)
const device={id:'printer',revision:'current',value,entered}
const slice={project:'project',number:1,sha256:'slice',receiptSha256:'receipt'}
const plan={slice,printer:'cc2',nozzleMm:.4}
function spool(id,material,amountMg,uncertaintyMg,held,stale) {
  const result={id,revision:'rev-'+id,...spoolRevision({type:'create',identity:null,
    catalog:{...emptyCatalog(),name:'Blue',hex:'123456',material,placement:'tray',diameterMm:1.75},
    reading:{...noObservation(),basis:'weighed',amountMg,uncertaintyMg,stale}},null,at)}
  if (held) result.spool.holds.push({holdId:'another',amountMg:held})
  return {id,latest:result}
}
const item=(tool,material,demandMg)=>({tool,material,colour:'#123456',demandMg,basis:'declared',diameterMm:1.75})
const row=(tool,record,confirmed=true)=>({tool,feed:'tray-'+(tool+1),spool:reference(record.latest),confirmed})
const mass=gen.int({min:0,max:100000000})
propTest('per-tool milligram comparisons use only current unreserved lower bounds and never mutate inventory',
  {seed:5031,maxRuns:300},property(mass,mass,mass,mass,mass,gen.bool(),gen.bool(),gen.bool(),
    (remaining,held,error,demandMg,marginMg,stale,noTolerance,noDemand)=>{
      const sp=spool('one','PLA',remaining,noTolerance?null:error,held,stale)
      const library={items:[sp]},before=structuredClone(library)
      const draft={slice,device:reference(device),marginMg,rows:[row(0,sp)]}
      const setup={...plan,tools:[item(0,'PLA',noDemand?null:demandMg)]}
      const result=assessMapping(setup,device,library,draft,{now})
      const reading=result.rows[0]
      const required=noDemand?null:demandMg+marginMg
      const available=stale||noTolerance?null:Math.max(0,remaining-held-error)
      assert.equal(reading.requiredMg,required)
      assert.equal(reading.availableMg,available)
      assert.equal(reading.headroomMg,available===null||required===null?null:available-required)
      if(stale||noTolerance||noDemand||reading.headroomMg<0) assert.equal(result.requiresAcknowledgement,true)
      assert.deepEqual(library,before)
      assert.deepEqual(assessMapping(setup,device,library,draft,{now}),result)
    }).example([1000,100,50,800,50,false,false,false])
      .example([1000,100,50,800,51,false,false,false]))
propTest('same-colour remaps, reused feeds, stale checks and changed spool identities stay unresolved',
  {seed:5032,maxRuns:200},property(gen.bool(),gen.bool(),gen.bool(),gen.bool(),gen.bool(),gen.bool(),
    (reverse,duplicate,shared,expired,changed,checked)=>{
      const a=spool('a','PLA',9000,100,0,false),b=spool('b','PETG',9000,100,0,false)
      const rows=[row(0,reverse?b:a,checked),row(1,reverse?a:b,checked)]
      if(duplicate) rows[1].spool=rows[0].spool
      if(shared) rows[1].feed=rows[0].feed
      if(changed) a.latest.revision='other'
      const result=assessMapping({...plan,tools:[item(0,'PLA',500),item(1,'PETG',1000)]},
        device,{items:[a,b]},{slice,device:reference(device),marginMg:20,rows},
        {now:expired?now+feedReviewMs:now})
      if(duplicate||shared) for(const line of result.rows) assert.equal(line.availableMg,null)
      if(reverse||duplicate||shared||expired||changed||!checked) assert.equal(result.requiresAcknowledgement,true)
      else assert.equal(result.state,'matched')
    }))
