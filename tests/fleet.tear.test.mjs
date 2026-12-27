import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {batchStock,materialBudget,repeated,screenFit} from '../workbench/printer-fit.mjs'
import {stock} from '../workbench/ui/stock.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const amount=gen.int({min:0,max:100000000})
const count=gen.int({min:1,max:1000})
const now=Date.UTC(2025,5,4)
propTest('a repeated plate never reuses held stock or multiplies the remaining balance',
  {seed:50501,maxRuns:300},property(amount,amount,amount,count,count,count,gen.bool(),
    (remainingMg,held,uncertaintyMg,demand,margin,plates,stale)=>{
      const record={spool:{holds:held?[{amountMg:held}]:[],catalog:{archived:false},
        balance:{remainingMg,uncertaintyMg,observedAt:new Date(now).toISOString(),stale,basis:'weighed'}}}
      const before=structuredClone(record)
      const balance=stock(record,now)
      const result=batchStock(balance,repeated(demand+margin,plates))
      const bound=stale?null:Math.max(0,remainingMg-held-uncertaintyMg)
      const headroom=stale?null:bound-plates*(demand+margin)
      assert.equal(result.availableMg,bound)
      assert.equal(result.headroomMg,headroom)
      if (!stale) assert.equal(result.competing,held>0&&headroom<0)
      assert.equal(batchStock(balance,null).headroomMg,null)
      assert.deepEqual(record,before)
    }).example([10000,2000,1000,1000,1000,4,false])
      .example([9001,2000,1000,1000,1000,3,false])
      .example([9000,2000,1000,1000,1000,3,false]))
const position=gen.int({min:0,max:245000})
propTest('front-left exclusions include edge contact and missing surveys never prove fit',
  {seed:50502,maxRuns:300},property(position,position,count,count,(x,y,w,d)=>{
    const shape={sizeMm:[42,42,9.2],extentMm:[[106.998,149.002],[106.998,149.002],[0,9.202]]}
    const rect=[x,y,w,d].map(n=>n/1000)
    const device={buildMm:[256,256,256],exclusionsMm:[rect]}
    const hit=x<=149002&&y<=149002&&x+w>=106998&&y+d>=106998
    assert.equal(screenFit(shape,device).state,hit?'blocked':'clear')
    assert.equal(screenFit(shape,{...device,exclusionsMm:null}).state,'unknown')
    assert.equal(screenFit({...shape,extentMm:null},device).state,'unknown')
  }).example([106997,106997,1,1]).example([149002,149002,1,1])
    .example([149003,149002,1,1]))
propTest('single-spool costs round from exact demand once and never split a rounded total',
  {seed:50503,maxRuns:250},property(count,count,count,count,count,(mg,price,net,units,plates)=>{
    const row={currency:'CAD',demandMg:mg,price:String(price),initialMg:net}
    const expected=(n,d)=>String(Math.floor((2*n*10000+d)/(2*d))).padStart(5,'0').replace(/(\d{4})$/,'.$1')
    assert.deepEqual(materialBudget([row],plates,units),{currency:'CAD',unit:expected(mg*price,net*units),
      plate:expected(mg*price,net),batch:expected(mg*price*plates,net)})
    assert.ok(materialBudget([row,{...row,currency:'USD'}],plates,units).unknown)
  }))
