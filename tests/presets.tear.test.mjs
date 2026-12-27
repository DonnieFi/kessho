import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {targets} from '../workbench/external.mjs'
import {inspectProfile,presetLibrary} from '../workbench/presets.mjs'
import {difference} from '../workbench/preset-data.mjs'
import {transferChoice,transferRows} from '../workbench/ui/presets.js'
import {initialPlan,layers,fills} from '../workbench/ui/plan.js'
import {matches,recent} from '../workbench/ui/matrix.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const index=gen.int({min:0,max:3})
const n=gen.int({min:0,max:65535})
propTest('native unknown keys survive untouched and never become transfer fields or public values',
  {seed:4417,maxRuns:256},property(index,n,gen.array(n,{maxLength:8}),gen.bool(),async(i,key,values,broken)=>{
    const t=targets[i]
    const name='private-'+key
    const hidden=key%5===0?'__proto__':name
    const original=[{type:'machine',name,printer_model:t.printerName,nozzle_diameter:['0.4']},
      {type:'process',name:'base',layer_height:'0.25',sparse_infill_density:'20%',enable_support:'1'},
      {type:'process',name,inherits:broken?'missing':'base',layer_height:'0.15',
        [hidden]:{name,values},post_process:name,compatible_printers:[name]},
      {type:'filament',name,filament_type:['PLA'],filament_diameter:['1.75'],compatible_printers:[name]}]
    if (broken) original.splice(1,1)
    const files=original.map(raw=>Buffer.from(JSON.stringify(raw)+'\r\n').toString('base64'))
    const bytes=JSON.stringify({target:t.id,files})
    const doc=JSON.parse(bytes),{summary,merged}=inspectProfile(doc)
    assert.equal(JSON.stringify(doc),bytes)
    assert.deepEqual(merged.process[hidden],{name,values})
    assert.equal(Object.hasOwn(merged.process,hidden),true)
    assert.equal(summary.missing,broken)
    assert.equal(summary.options.layer,.15)
    const altered={...merged,process:{...merged.process,[hidden]:null}}
    const diff=difference(merged,altered)
    assert.equal(diff.process.unknownChanged,1)
    const from={...summary,target:t},to={target:targets[(i+2)%4],options:initialPlan()}
    const keys=transferRows(from,to).filter(r=>r.status==='Compatible').map(r=>r.key)
    assert.deepEqual(keys,broken?[]:['layer','infill','support'])
    assert.throws(()=>transferChoice(from,to,[hidden]))
    assert.ok(!JSON.stringify([summary,diff,transferChoice(from,to,keys)]).includes(name))
    const shelf=presetLibrary(targets),objects=new Map()
    const [first]=await shelf.capturePresets({keep:[],add:[doc]})
    const ids=await shelf.save([first.id],(id,data)=>objects.set(id,data))
    const reopened=presetLibrary(targets)
    assert.deepEqual(await reopened.load(ids,id=>objects.get(id)),[first])
    const restored=await reopened.capturePresets({keep:[first.id],add:[{target:t.id,restore:first.id}]})
    const [old,revert]=await reopened.save(restored.map(s=>s.id),(id,data)=>objects.set(id,data))
    assert.equal(old,ids[0])
    assert.deepEqual(JSON.parse(objects.get(revert)).files,files)
    if (broken) assert.throws(()=>reopened.reviewed(restored[1].id))
    else assert.ok(!reopened.reviewed(restored[1].id).toString().includes(name))
  }).example([0,0,[],false]))

propTest('selective transfer only changes chosen preferences and isolates same-plan historical slices',
  {seed:4418,maxRuns:256},property(index,index,n,n,gen.bool(),(i,j,choice,mask,wrongNozzle)=>{
    const source={target:targets[i],options:{layer:layers[choice%3],infill:fills[choice%4],support:!!(choice&4)}}
    const to={target:{...targets[j],nozzleMm:wrongNozzle ? .6 : .4},options:initialPlan()}
    const before=structuredClone([source,to])
    const keys=Object.keys(source.options).filter((k,z)=>!wrongNozzle&&(mask&(1<<z))&&source.options[k]!==to.options[k])
    const next=transferChoice(source,to,keys)
    for (const [k,value] of Object.entries(next))
      assert.equal(value,keys.includes(k)?source.options[k]:to.options[k])
    assert.deepEqual([source,to],before)
    const plan={...to.options,...next}
    const past={target:to.target,number:1,edition:'first',plan,archived:true}
    const fresh={...past,number:2,edition:'next',archived:false}
    assert.equal(matches(past,plan,to.target,'next'),false)
    assert.equal(matches(past,plan,to.target,'first'),true)
    assert.deepEqual(recent([past],[fresh]),[fresh,past])
    assert.deepEqual(recent([past],[{...fresh,edition:'first'}]),[{...fresh,edition:'first'}])
  }))
