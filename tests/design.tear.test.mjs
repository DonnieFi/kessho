import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {parseSTL} from '../workbench/ui/mesh.js'
import {unpack} from '../workbench/design.mjs'
import {cornerColours} from '../workbench/ui/design.js'

const resolve=createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT,'package.json') : import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const length=gen.int({min:1,max:50000})
const channel=gen.int({min:0,max:255})
const sha=b=>createHash('sha256').update(b).digest('hex')

propTest('inspection preserves corners and binds identical derived coordinates to distinct originals',
  {seed:3371,maxRuns:512},property(length,length,channel,channel,channel,gen.bool(),
    (x,y,r,g,b,paint)=>{
      const points=new Float32Array([0,0,0,x,0,0,0,y,0])
      const meta=Buffer.from(JSON.stringify({triangles:1,parts:[{triangles:1}],
        colouredCorners:paint?3:0,format:'3MF'})+'\n')
      const rgb=Buffer.from(paint?[r,g,b,1,g,b,r,1,b,r,g,1]:[])
      const wire=Buffer.concat([meta,Buffer.from(points.buffer),rgb])
      const {mesh,scene,sourceSha256,info}=unpack(wire,'3mf',sha(wire))
      assert.deepEqual(parseSTL(mesh),points)
      assert.equal(sourceSha256,sha(mesh))
      assert.deepEqual(scene,Buffer.concat([meta,rgb]))
      assert.notEqual(sourceSha256,unpack(wire,'3mf',sha(meta)).sourceSha256)
      const colours=cornerColours({info,colours:rgb.toString('base64')})
      if (paint) {
        assert.equal(colours.length,points.length)
        for (const v of colours) assert.ok(v>=0&&v<=1)
        assert.equal(colours[0],colours[5])
        assert.equal(colours[5],colours[7])
      } else assert.equal(colours,null)
      assert.throws(()=>unpack(wire.subarray(0,-1),'3mf',sha(wire)))
      assert.throws(()=>unpack(wire,'step',sha(wire)))
    }).example([1,1,0,0,0,true]))
