import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {initialPlan} from '../workbench/ui/plan.js'
import {candidate,checkNormals,clearance,reviewBed,orientations} from '../workbench/ui/orientations.js'

const resolve=createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT,'package.json') : import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))
const side=gen.int({min:1,max:240}),shift=gen.int({min:-128,max:128})

propTest('axis choices keep box volume, true seated area, scale and exact exclusion boundaries',
  {seed:8033,maxRuns:256},property(side,side,side,shift,shift,gen.bool(),(w,d,h,x,y,p1)=>{
    const xyz=[[0,2,3],[0,3,1],[4,5,7],[4,7,6],[0,1,5],[0,5,4],
      [2,6,7],[2,7,3],[0,4,6],[0,6,2],[1,3,7],[1,7,5]]
    const mesh=new Float32Array(xyz.flat().flatMap(i=>[x+(i&1)*w,y+((i>>1)&1)*d,(i>>2)*h]))
    const plan={...initialPlan(),scale:p1?.5:1}
    assert.equal(checkNormals(mesh),null)
    const rows=orientations(plan).map(row=>candidate(mesh,row,null,null))
    for (const [i,r] of rows.entries()) {
      assert.equal(r.plan.scale,plan.scale)
      assert.equal(r.size[2],[h,h,d,d,w,w][i]*plan.scale)
      assert.equal(r.contact,[w*d,w*d,w*h,w*h,d*h,d*h][i]*plan.scale**2)
      assert.equal(r.downward,0)
      assert.equal(r.contact*r.size[2],w*d*h*plan.scale**3)
    }
    const bed=reviewBed({printer:p1?'p1s':'cc2'})
    const test=clearance([w,d,h],bed,[x,y])
    const x1=128+x-w/2,y1=128+y-d/2
    const [a,b,c,e]=p1?[0,0,18,28]:[246,0,256,20]
    assert.equal(!!test.zone,Math.max(x1,a)<=Math.min(c,x1+w)&&Math.max(y1,b)<=Math.min(e,y1+d))
    assert.equal(test.inside,Math.abs(x)+w/2<=128&&Math.abs(y)+d/2<=128)
  }).example([20,20,12,-100,-100,true]))
