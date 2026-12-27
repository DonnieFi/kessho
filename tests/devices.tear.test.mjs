import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {blankDevice,checkedDevice,deviceRevision,feeds} from '../workbench/ui/devices.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const small=gen.int({min:0,max:3})
propTest('same-model hardware, tray and firmware evidence stays attached to one physical revision',
  {seed:43001,maxRuns:256},property(small,small,small,gen.int({min:1,max:16}),gen.bool(),
    (m,state,status,count,checked)=>{
      const model=['cc2','p1s','ender3','other'][m]
      const newPrinter=()=>({...blankDevice(model),name:'Station'})
      const second=newPrinter()
      const value={...newPrinter(),nozzleMm:[.2,.4,.6,.8][state],calibration:'A',firmware:'Build A',
        availability:[null,'available','busy','service'][status],feeder:'other',
        trays:Array.from({length:count},(_,i)=>[null,'loaded','empty','blocked'][(i+state)%4])}
      value.capabilities.upload=checked?'supported':'unsupported'
      const first=deviceRevision(value,null,'first')
      const changed=deviceRevision({...value,name:'Station B'},first,'second')
      assert.deepEqual(changed.entered,first.entered)
      const positions=feeds({id:'physical-A',revision:'second',value:changed.device,entered:changed.entered})
      assert.equal(positions.length,count+1)
      for (const [i,v] of [...value.trays,null].entries()) {
        assert.deepEqual(positions[i],{id:'physical-A',revision:'second',
          key:i===count?'external':'tray-'+(i+1),state:v,enteredAt:v===null?null:'first'})
      }
      assert.throws(()=>deviceRevision({...value,firmware:'Build B'},first,'second'))
      assert.throws(()=>deviceRevision({...value,nozzleMm:1},first,'second'))
      const reset=deviceRevision({...value,firmware:'Build B',capabilities:newPrinter().capabilities,
        nozzleMm:1,calibration:null},first,'second')
      assert.equal(reset.entered.capabilities.upload,null)
      assert.equal(reset.entered.calibration,null)
      assert.equal(reset.device.nozzleMm,1)
      assert.equal(first.device.calibration,'A')
      value.trays.fill('blocked')
      value.capabilities.upload=null
      assert.equal(first.device.capabilities.upload,checked?'supported':'unsupported')
      assert.deepEqual(second,newPrinter())
      const other=deviceRevision(second,null,'third')
      assert.equal(other.device.nozzleMm,null)
      assert.equal(other.device.trays,null)
      assert.equal(other.device.availability,null)
      assert.equal(other.device.calibration,null)
      assert.ok(Object.values(other.device.capabilities).every(v=>v===null))
    }))

const dimension=gen.int({min:1,max:2500000})
propTest('plate exclusions fit known X and Y exactly, with no rounding beyond a boundary',
  {seed:43002,maxRuns:256},property(dimension,dimension,dimension,dimension,gen.bool(),
    (x,y,width,depth,vertical)=>{
      const rect=[x,y,width,depth].map(v=>v/1000)
      const buildMm=[(x+width)/1000,(y+depth)/1000,null]
      const value={...blankDevice(),name:'Plate',buildMm,exclusionsMm:[rect]}
      assert.deepEqual(checkedDevice(value).exclusionsMm,[rect])
      const axis=Number(vertical)
      buildMm[axis]=Math.round(buildMm[axis]*1000-1)/1000
      assert.throws(()=>checkedDevice(value))
      buildMm[axis]=null
      assert.throws(()=>checkedDevice(value))
      for (const exclusionsMm of [null,[]])
        assert.deepEqual(checkedDevice({...value,exclusionsMm}).exclusionsMm,exclusionsMm)
    }))
