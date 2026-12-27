import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const fixture=readFileSync('engine/testdata/worked.txt','utf8')
const digest=data=>createHash('sha256').update(data).digest('hex')
const record=(file,data)=>({file,bytes:data.length,sha256:digest(data)})
const position=gen.int({min:0,max:65535})

test('offline preparation harness rejects stale selections, file replacements and unsupported evidence',()=>{
  const result=spawnSync('python3',['-IB','tests/preparation.py'],{timeout:30000})
  assert.ifError(result.error)
  assert.equal(result.status,0,String(result.stderr))
})

propTest('preparation evidence follows the selected exact revision and the order of every native input',
  {seed:8303,maxRuns:48},
  property(position,gen.bool(),gen.bool(),gen.bool(),gen.int({min:0,max:8}),(number,pair,chooseB,studio,change)=>{
    const root=mkdtempSync(join(tmpdir(),'prepare-'))
    try {
      // Newline conventions and comments are part of identity even when all motion is unchanged.
      const a=Buffer.from(fixture+'; '+number+'\n')
      const inputs=pair?[a,Buffer.from(fixture.replaceAll('\n','\r\n'))]:[a]
      const current=+(pair&&chooseB)
      const prepared=inputs.map((raw,i)=>{
        const file=i+'.gcode'
        writeFileSync(join(root,file),raw)
        return {...record(file,raw),revision:'revision-'+number+'-'+i}
      })
      const flags=['--json',...(studio?['--process-details']:[]),...(pair?['--pair-stdin',String(a.length)]:['-'])]
      const job=spawnSync('build/kessho',flags,{input:Buffer.concat(inputs),timeout:5000})
      assert.ifError(job.error)
      assert.equal(job.status,1,String(job.stderr))
      const wire=job.stdout
      const receipt={...record('native.json',wire),variant:studio?'studio':'cli',revisions:prepared.map(p=>p.revision)}
      const request={schema:'kessho.preparation/1',current:prepared[current].revision,prepared,receipt}
      switch (change) {
        case 0: break
        case 1: delete request.receipt;break
        case 2: request.current='old';break
        case 3: receipt.revisions[current]='old';break
        case 4: prepared[current].sha256='0'.repeat(64);break
        case 5: inputs[0][number%a.length]^=1;writeFileSync(join(root,prepared[0].file),a);break
        case 6: wire[number%wire.length]^=1;break
        case 7: wire[number%wire.length]^=1;receipt.sha256=digest(wire);break
        case 8:
          if (pair) {prepared.reverse();receipt.revisions.reverse()}
          else prepared[0].bytes++
      }
      writeFileSync(join(root,receipt.file),wire)
      const checked=spawnSync('tools/preparation-receipt',[root],{input:JSON.stringify(request),timeout:10000})
      assert.ifError(checked.error)
      assert.equal(checked.status,change<2?0:2,String(checked.stderr))
      const result=JSON.parse(checked.stdout)
      assert.equal(result.authority,'read-only')
      assert.equal(result.status,['attached','no-provider'][change]??'rejected')
      if (!change) {
        assert.equal(result.attachment.job_index,current)
        assert.equal(result.attachment.evidence.sha256,digest(inputs[current]))
        assert.equal(result.attachment.sha256,digest(wire))
      } else assert.equal(result.attachment,null)
      assert.deepEqual(readFileSync(join(root,receipt.file)),wire)
      for (const [i,input] of inputs.entries())assert.deepEqual(readFileSync(join(root,i+'.gcode')),input)
    } finally {rmSync(root,{recursive:true,force:true})}
  }))
