import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {touches} from '../workbench/ui/path-review.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

// Independent orientation predicates in integer nanometres for proper
// crossings, collinear edges, tangency and fully enclosed segments.
function intersects(a,b,rect) {
  const [x,y,u,v]=rect
  const corners=[{x,y},{x:u,y},{x:u,y:v},{x,y:v}]
  const inside=p=>p.x>=x&&p.x<=u&&p.y>=y&&p.y<=v
  const turn=(p,q,r)=>BigInt(q.x-p.x)*BigInt(r.y-p.y)-BigInt(q.y-p.y)*BigInt(r.x-p.x)
  return inside(a)||inside(b)||corners.some((c,i)=>{
    const d=corners[(i+1)%4]
    return ['x','y'].every(k=>Math.max(Math.min(a[k],b[k]),Math.min(c[k],d[k]))<=
      Math.min(Math.max(a[k],b[k]),Math.max(c[k],d[k])))&&
      turn(a,b,c)*turn(a,b,d)<=0n&&turn(c,d,a)*turn(c,d,b)<=0n
  })
}

const coordinate=gen.int({min:-20,max:280})
propTest('moving either direction agrees with exact closed rectangle intersections',
  {seed:4701,maxRuns:512},property(coordinate,coordinate,coordinate,coordinate,gen.bool(),(x,y,u,v,p1)=>{
    const a={x:x*1e6,y:y*1e6},b={x:u*1e6,y:v*1e6}
    const rect=(p1?[0,0,18,28]:[246,0,256,20]).map(n=>n*1e6)
    const expected=intersects(a,b,rect)
    assert.equal(touches(a,b,rect),expected)
    assert.equal(touches(b,a,rect),expected)
  }).example([240,14,250,24,false]).example([10,28,18,28,true]).example([200,0,200,0,false]))
