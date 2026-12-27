import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {reconcileSpool,reviewSpoolman} from '../workbench/spools.mjs'
import {emptyCatalog,noObservation,reviewDays,spoolRevision,stock} from '../workbench/ui/stock.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const amount=gen.int({min:1,max:1000000})
const at='2026-05-20T12:00:00.000Z',now=Date.parse(at)
const catalog={...emptyCatalog(),name:'Blue',colour:'Blue',placement:'external'}
const create=(lot,reading,tareMg=null)=>({type:'create',catalog:{...catalog,lot,tareMg},reading,identity:null})

propTest('gross minus tare and each unique use conserve stock independently of holds, corrections and retries',
  {seed:44021,maxRuns:256},property(amount,amount,amount,amount,gen.bool(),gen.bool(),
    async(tareMg,hold,free,used,hasError,measured)=>{
      const net=hold+free
      const error=hasError?Math.min(free,1000):null
      const reading={...noObservation(),basis:'gross',amountMg:net+tareMg,uncertaintyMg:error}
      const first={id:'a',revision:'r1',...spoolRevision(create('one',reading,tareMg),null,at)}
      const other={id:'b',revision:'r2',...spoolRevision(create('two',noObservation()),null,at)}
      assert.equal(stock(first,now).remainingMg,net)
      assert.equal(stock(other,now).remainingMg,null)
      assert.equal(stock(first,now+reviewDays*86400000).unreservedMg,null)
      const held={id:'a',revision:'r3',...spoolRevision({type:'reserve',holdId:'fixture',amountMg:hold},first,at)}
      assert.equal(stock(first,now).reservedMg,0)
      assert.equal(stock(held,now).remainingMg,net)
      assert.equal(stock(held,now).availableMg,hasError?free-error:null)
      const reduced=spoolRevision({type:'adjust',holdId:'fixture',amountMg:Math.ceil(hold/2)},held,at)
      assert.equal(stock(reduced,now).remainingMg,net)
      assert.equal(stock(reduced,now).reservedMg,Math.ceil(hold/2))
      const refs=new Map([['b',{records:[other]}],['a',{records:[first,held]}]])
      const save=async(id,base,value)=>{
        const request={id,base,value}
        const replay=await reconcileSpool(request,refs.keys(),key=>refs.get(key))
        if (replay) return replay
        const {records}=refs.get(id)
        const result={id,revision:'r'+(records.length+2),...spoolRevision(value,records.at(-1),at)}
        records.push(result)
        return result
      }
      const amountMg=Math.min(used,net)
      const value={type:'consume',amountMg,uncertaintyMg:measured?10:null,holdId:'fixture',
        source:null,eventId:'usage-'+used,evidence:measured?'weighed':'estimated'}
      const result=await save('a',held.revision,value)
      const after=stock(result,now)
      assert.equal(after.remainingMg+amountMg,net)
      assert.equal(after.reservedMg,Math.max(0,hold-amountMg))
      assert.equal(after.uncertaintyMg,hasError&&measured?error+10:null)
      assert.equal(after.basis,'estimated')
      const correction=await save('a',result.revision,{type:'observe',reading:{...reading,amountMg:tareMg+free}})
      for (const base of [held.revision,result.revision,correction.revision]) {
        assert.deepEqual(await save('a',base,value),{...result,replayed:true})
        await assert.rejects(save('a',base,{...value,amountMg:amountMg+1}))
      }
      await assert.rejects(save('b',other.revision,value))
      assert.equal(refs.get('a').records.length,4)
      assert.equal(stock(refs.get('a').records.at(-1),now).remainingMg,free)
      assert.equal(refs.get('b').records.length,1)
    }))

propTest('Spoolman snapshot copies keep distinct same-colour lots, source uncertainty and missing weights',
  {seed:44022,maxRuns:256},property(amount,amount,gen.bool(),gen.bool(),
    (id,n,known,archived)=>{
      const common={filament:{id,name:'Blue',color_hex:'5555ff',weight:1000,spool_weight:200},
        archived,used_weight:500,extra:{active_tray:'ignore-me'}}
      const rows=[{...common,id,lot_nr:'A',remaining_weight:known?n/1000:null},{...common,id:id+1,lot_nr:'B'}]
      const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64')
      const result=reviewSpoolman(encode(rows))
      const spools=result.items.map(({row,spoolId,filamentId,catalog,reading})=>spoolRevision({
        type:'create',catalog,reading,identity:{row,spoolId,filamentId,library:'example',sha256:result.sha256}},null,at))
      assert.equal(spools[0].spool.catalog.hex,spools[1].spool.catalog.hex)
      assert.notEqual(spools[0].spool.catalog.lot,spools[1].spool.catalog.lot)
      assert.notEqual(spools[0].spool.identity.spoolId,spools[1].spool.identity.spoolId)
      assert.equal(stock(spools[0],now).remainingMg,known?n:null)
      assert.equal(stock(spools[0],now).stale,known)
      assert.equal(stock(spools[1],now).remainingMg,null)
      for (const spool of spools) {
        assert.equal(stock(spool,now).availableMg,null)
        assert.equal(stock(spool,now).observedAt,null)
        assert.equal(spool.spool.catalog.tareMg,null)
        assert.equal(spool.spool.catalog.placement,null)
        assert.equal(spool.spool.catalog.currency,null)
        assert.throws(()=>spoolRevision({type:'reserve',holdId:'x',amountMg:1},spool,at))
        assert.doesNotMatch(JSON.stringify(spool),/ignore-me|active_tray/)
      }
      assert.throws(()=>reviewSpoolman(encode([rows[0],rows[0]])))
    }))
