import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {initialPlan,layers,fills,historyLimit} from '../workbench/ui/plan.js'
import {lineup,variants,recent,ordered,change} from '../workbench/ui/matrix.js'

const resolve=createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT,'package.json') : import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const targets=['elegoo-cc2','orca-cc2','bambu-p1s','orca-p1s','prusa-ender3'].map(id=>{
  const [slicer,printer]=id.split('-')
  return {id,slicer,printer,layers,fills,supports:true,envelopeMm:[215,215,250]}
})
const pick=gen.int({min:0,max:23})
const key=({target,plan:p})=>[target.id,p.layer,p.infill,p.support].join('/')

propTest('matrix requests keep one pose and retain only the newest accepted result per setup',
  {seed:6027,maxRuns:256},property(pick,gen.bool(),gen.int({min:1,max:31}),
    gen.array(pick,{minLength:1,maxLength:48}), (n,oneFactor,mask,runs)=>{
      const input={...initialPlan(),rotation:[90,n,0],scale:1+n/10,
        layer:layers[n%3],infill:fills[Math.floor(n/3)%4],support:n>=12}
      const selected=targets.filter((_,i)=>mask&(1<<i))
      const choices=variants(input,oneFactor)
      const rows=lineup(input,[40,25,9],selected,choices)
      assert.equal(new Set(rows.map(key)).size,selected.length*3)
      assert.deepEqual(rows.slice(0,selected.length).map(r=>r.target),selected)
      assert.deepEqual(rows[0].plan,input)
      for (const row of rows) {
        assert.deepEqual(row.plan.rotation,input.rotation)
        assert.notEqual(row.plan.rotation,input.rotation)
        assert.equal(row.plan.scale,input.scale)
        if (oneFactor) {
          assert.equal(row.plan.infill,input.infill)
          assert.equal(row.plan.support,input.support)
        }
      }
      const log=[]
      let retained=[]
      for (const v of runs) {
        const entry={...rows[v%rows.length],number:log.length+1,
          facts:{declaredGrams:v%4===0?null:v/10,declaredSeconds:v%7===0?null:20*v,layerCount:10+v}}
        log.push(entry)
        retained=recent(retained,[entry])
      }
      const expected=new Map(log.slice(-historyLimit).map(r=>[key(r),r.number]))
      assert.equal(retained.length,expected.size)
      assert.deepEqual(new Map(retained.map(r=>[key(r),r.number])),expected)
      const sorted=ordered(retained.map(entry=>({entry})),'declaredGrams')
      const first=sorted[0].entry,last=sorted.at(-1).entry
      const delta=change(first,last)
      assert.equal(delta.grams==null,last.facts.declaredGrams==null)
      if (delta.grams!=null) assert.ok(delta.grams>=0)
      assert.equal(delta.seconds==null,first.facts.declaredSeconds==null||last.facts.declaredSeconds==null)
    }).example([0,false,31,[0,15,1,23,22,2,3,4,5,6,7,8,9,10,11,12,13,14,0]]))
