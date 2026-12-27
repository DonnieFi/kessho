import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {initialPlan} from '../workbench/ui/plan.js'
import {initialChoices,savedDifferences} from '../workbench/ui/revisions.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const index=gen.int({min:0,max:5})
propTest('saved plans default to different byte identities whenever one exists',
  {seed:7306,maxRuns:256},
  property(gen.array(gen.array(index,{minLength:1,maxLength:8}),{minLength:1,maxLength:12}),history=>{
    const rows=history.map((numbers,i)=>({id:i,slots:numbers.map((sha256,k)=>({number:k+1,sha256}))}))
    const [[r,a],[s,b]]=initialChoices(rows)
    assert.ok(rows.includes(r)&&r.slots.includes(a))
    assert.equal(s,rows[0])
    assert.equal(b,rows[0].slots[0])
    assert.equal(a.sha256===b.sha256,new Set(history.flat()).size===1)
  }))

propTest('both sides report the same changed factors in either comparison direction',
  {seed:73061,maxRuns:256},
  property(gen.bool(),gen.bool(),gen.bool(),gen.bool(),gen.bool(),gen.bool(),(turn,swap,material,layer,printer,mesh)=>{
    const a={plan:initialPlan(),target:{printer:'cc2',slicer:'orca'},modelSha:'a',scenario:{version:'v1'}}
    const b=structuredClone(a)
    if (turn) b.plan.rotation[2]=90
    if (swap) b.target.slicer='other'
    if (material) b.handoff={parts:[{logical:1},{logical:0}]}
    if (layer) b.plan.layer=.15
    if (printer) b.target.printer='p1s'
    if (mesh) b.modelSha='b'
    const expected=[mesh&&'source mesh',turn&&'pose or scale',printer&&'printer',swap&&'slicer or build',
      layer&&'layer height',material&&'colour assignment'].filter(Boolean)
    assert.deepEqual(savedDifferences(a,b),expected)
    assert.deepEqual(savedDifferences(b,a),expected)
  }))
