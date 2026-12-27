import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {paintPlan,verifyHandoff} from '../workbench/paint.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

const count=gen.int({min:1,max:16})
propTest('two solid volumes keep build order and reviewed assignments under a swap',
  {seed:7838,maxRuns:256},property(count,count,gen.bool(),gen.int({min:0,max:65535}),
    (a,b,swap,n)=>{
      const parts=[a,b].map((triangles,i)=>({triangles,source:'part '+i,
        colours:[i?'#011011':'#A77900']}))
      const colours=parts.map(p=>p.colours[0])
      const info={format:'3MF',kind:'Build mesh',warnings:['The posed STL and standard slice omit colour.'],
        parts,triangles:a+b,colouredCorners:3*(a+b),sourceUnit:'millimeter',unit:'mm'}
      const scene=Buffer.concat([Buffer.from(JSON.stringify(info)+'\n'),
        ...parts.map(p=>Buffer.alloc(12*p.triangles,Buffer.from(p.colours[0].slice(1)+'01','hex')))])
      const manifest={triangles:a+b,boundsMm:[20,40,3],plan:{rotation:[0,90,0]},
        design:{sceneSha256:hash(scene),originalSha256:hash('original')},
        sourceSha256:hash('source'),posedSha256:hash('posed')}
      const plan=(revision,reverse=swap)=>paintPlan(scene,manifest,revision,null,reverse)
      const original=plan('r')
      const volumes=parts.map(({triangles},index)=>{
        const logical=swap?1-index:index
        return {triangles,logical,assigned:colours[logical],colour:colours[index]}
      })
      assert.deepEqual(original.request,{first:a,colours,remap:swap?[2,1]:[1,2]})
      const transfer={handoff:original.review,gcodeSha256:hash('job'),
        adapter:{format:'kessho-painted/1',target:'elegoo-cc2',
          input:{sha256:manifest.posedSha256},output:{sha256:hash('job')},
          placement:{checkedTriangleCorners:info.colouredCorners},
          paint:{volumes,channels:colours,remap:[...original.request.remap]}}}
      verifyHandoff(original,transfer)
      for (const stale of [plan('new'),plan('r',!swap)]) {
        assert.notEqual(original.signature,stale.signature)
        assert.throws(()=>verifyHandoff(stale,transfer))
      }
      volumes[n%2].logical^=1
      assert.throws(()=>verifyHandoff(original,transfer))
      scene[scene.length-1-n%(12*(a+b))]^=1
      assert.throws(()=>plan('r'))
      manifest.design.sceneSha256=hash(scene)
      assert.throws(()=>plan('r'))
    }))
