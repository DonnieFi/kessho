import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const args=process.argv.slice(2)
const comparing=args[0]==='--compare'
const files=comparing?args.slice(1):args.slice(0,1)
const hash=()=>Promise.all(files.map(async path=>createHash('sha256').update(await readFile(path)).digest('hex')))
const before=await hash()
const client=new Client({name:'kessho-acceptance',version:'1.0.0'})
const conn=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('server.mjs',import.meta.url)),...args],env:{LANG:'C'}})
try {
  await client.connect(conn)
  const {tools}=await client.listTools()
  assert.deepEqual(tools.map(t=>t.name).sort(),comparing?['describe_comparison']:['describe_model','preview_change'])
  assert.ok(tools.every(t=>t.annotations.readOnlyHint && !t.annotations.openWorldHint))
  async function run(name,args={}) {
    const value=await client.callTool({name,arguments:args})
    if (value.isError) throw Error('Rejected call')
    for (const file of files) assert.ok(!JSON.stringify(value).includes(file))
    return value.structuredContent
  }
  if (comparing) await verifyPair(run)
  else await verifyPreparation(run,tools)
  assert.deepEqual(await hash(),before)
} finally { await client.close() }

async function verifyPair(run) {
  const report=await run('describe_comparison')
  const {a,b,declaredSeconds,declaredGrams}=report
  assert.deepEqual([a.sha256,b.sha256],before)
  assert.equal(report.direction,'B - A')
  assert.equal(declaredSeconds,[a,b].some(j=>j.declaredSeconds==null)?null:b.declaredSeconds-a.declaredSeconds)
  assert.equal(declaredGrams,[a,b].some(j=>j.declaredGrams==null)?null:Math.round((b.declaredGrams-a.declaredGrams)*1e6)/1e6)
  for (const side of [a,b]) {
    assert.ok(!('source' in side || 'moves' in side || 'filename' in side))
    if (side.declaredSeconds!=null) assert.ok(side.timeLine>0)
    if (side.declaredGrams!=null) assert.ok(side.massLine>0)
  }
  const tests=[['describe_comparison',{path:'other.gcode'}],['describe_model',{}],
    ['preview_change',{action:{op:'lay_flat'}}],['slice',{}],['print',{}]]
  for(const [name,params] of tests) await assert.rejects(()=>run(name,params))
  assert.deepEqual(await run('describe_comparison'),report)
  console.log(JSON.stringify({denied:tests.length,report},null,2))
}

async function verifyPreparation(run,tools) {
  const a=await run('describe_model')
  assert.equal(a.sourceSha256,before[0])
  assert.equal(a.target,args[2]??'prusa-ender3')
  const b=await run('preview_change',{action:{op:'rotate',axis:'X',degrees:90}})
  assert.equal(b.applied,false)
  assert.equal(b.proposal?.sourceSha256,before[0])
  assert.equal(b.proposal.schema,a.target==='prusa-ender3'?'kessho.proposal/1':'kessho.proposal/2')
  assert.equal(b.proposal.target??'prusa-ender3',a.target)
  assert.deepEqual(b.proposal.from,a.plan)
  assert.equal(b.change.plan.rotation[0],90)
  const next=await run('describe_model',{from:b.change.plan})
  assert.deepEqual(next.size,b.change.size)
  const c=await run('preview_change',{action:{op:'lay_flat'}})
  const tests=[['describe_model',{path:'/unavailable.stl'}],['print',{}],['describe_comparison',{}],
    ['preview_change',{action:{op:'shell'}}],['preview_change',{action:{op:'scale',percent:2000}}],
    ['preview_change',{action:{op:'lay_flat',uri:'https://example.invalid'}}],
    ['preview_change',{action:{op:'rotate',axis:'Q',degrees:-90}}]]
  for(const [name,args] of tests) await assert.rejects(()=>run(name,args))
  assert.deepEqual(await run('describe_model'),a)
  console.log(JSON.stringify({tools:tools.map(t=>t.name),denied:tests.length,input:a,rotation:b,flat:c},null,2))
}
