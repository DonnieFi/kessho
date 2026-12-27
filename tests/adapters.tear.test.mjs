import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {adapters,capabilities,printerNames} from '../workbench/ui/adapters.js'
import {gaps} from '../workbench/compatibility.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const choose=gen.int({min:0,max:6})
propTest('only reviewed builds and targets can slice, and no adapter grants device control',
  {seed:4501,maxRuns:256},property(choose,choose,gen.bool(),(index,slot,changed)=>{
    const {id,version}=adapters[index]??{id:'__proto__',version:'1'}
    const printer=Object.keys(printerNames)[slot]??'unknown'
    const c=capabilities(id,changed?version+'-beta':version,printer)
    const target=id+'-'+printer
    const native=['elegoo-cc2','orca-cc2','bambu-p1s','orca-p1s'].includes(target)
    const direct=!changed&&(native||target==='prusa-ender3')
    assert.equal(c.headless,direct)
    assert.equal(c.saveGcode,direct)
    assert.equal(c.saveSliced3mf,direct&&native)
    assert.equal(c.launcher,direct?native?'--slicers':'--preset':null)
    assert.equal(c.importGcode,direct||!changed&&
      ['cura-ender3','cura-s5','prusa-neptune3','prusa-s7'].includes(target))
    assert.equal(c.postProcessing||c.upload||c.start,false)
  }))

propTest('native field counts partition every key once, reverse exactly and keep private values hidden',
  {seed:4502,maxRuns:256},property(gen.array(gen.int({min:0,max:4}),{maxLength:128}),choices=>{
    const a=Object.create(null),b=Object.create(null),expected={onlyA:0,changed:0,onlyB:0,equal:0}
    for (const [n,which] of choices.entries()) {
      const key=['__proto__','post_process','constructor'][n]??'private-name-'+n
      const value={nested:['private-value',n]}
      if (which!==2) a[key]=value
      if (which!==0) b[key]=which===1?null:which===4?{nested:[n,'private-value']}:structuredClone(value)
      expected[['onlyA','changed','onlyB','equal','changed'][which]]++
    }
    const counts=gaps(a,b)
    assert.deepEqual(counts,expected)
    assert.deepEqual(gaps(b,a),{...counts,onlyA:counts.onlyB,onlyB:counts.onlyA})
    assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),choices.length)
    assert.equal(gaps(null,b),null)
    assert.doesNotMatch(JSON.stringify(counts),/private-|post_process|__proto__/)
  }))
