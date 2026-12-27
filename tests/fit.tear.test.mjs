import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {mm,microns,proposeFit,slotMesh} from '../workbench/ui/fit.js'
import {parseSTL,writeSTL} from '../workbench/ui/mesh.js'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

// Independent checks on the serialized triangles. Every directed edge has
// precisely one reverse, and the oriented volume excludes the through-slot.
function inspect(widthUm) {
  const bytes=writeSTL(slotMesh(widthUm))
  const v=parseSTL(bytes)
  assert.equal(bytes.byteLength,1684)
  assert.equal(v.length,32*9)
  const edges=new Set(), inner=new Set()
  let volume=0
  for (let i=0;i<v.length;i+=9) {
    const [a,b,c]=[0,3,6].map(j=>v.slice(i+j,i+j+3))
    for (const [p,q] of [[a,b],[b,c],[c,a]]) {
      const edge=p+'|'+q
      assert.ok(!edges.has(edge))
      edges.add(edge)
      if (Math.abs(p[1])===6) inner.add(p[0])
      else assert.ok(Math.abs(p[0])===16&&Math.abs(p[1])===10)
      assert.ok(p[2]===0||p[2]===4)
    }
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6
  }
  for (const edge of edges) assert.ok(edges.has(edge.split('|').reverse().join('|')))
  assert.equal(inner.size,2)
  assert.equal(Math.round((Math.max(...inner)-Math.min(...inner))*1000),widthUm)
  assert.ok(Math.abs(volume-(32*20-12*widthUm/1000)*4)<.0001)
  return volume
}

propTest('bounded fit changes alter only the slot and keep both meshes closed',
  {seed:7307,maxRuns:256},
  property(gen.int({min:7000,max:15000}),gen.int({min:-400,max:400}),
    gen.int({min:1,max:1000}),gen.bool(),gen.int({min:0,max:500}),gen.int({min:1,max:250}),
    (original,offset,amount,widen,targetUm,uncertaintyUm)=>{
      assert.equal(microns(mm(original)),original)
      const delta=widen?amount:-amount
      const slotUm=original+offset,tabUm=slotUm-targetUm+delta
      const reading={source:'synthetic',sample:null,method:null,attempt:null,slotUm,tabUm,targetUm,uncertaintyUm}
      const result=proposeFit(original,reading)
      assert.equal(result.nextUm,original+delta)
      assert.equal(result.estimatedSlotUm-tabUm,targetUm)
      assert.equal(result.readingBoundUm,2*uncertaintyUm)
      assert.equal(result.clearanceUm,slotUm-tabUm)
      const before=inspect(original),after=inspect(result.nextUm)
      assert.ok(Math.abs(after-before+delta/1000*12*4)<.0001)
    }).example([7000,0,1000,false,0,1]).example([15000,0,1000,true,0,250]))
