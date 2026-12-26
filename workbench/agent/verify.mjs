import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const stl=process.argv[2]
const hash=async()=>createHash('sha256').update(await readFile(stl)).digest('hex')
const before=await hash()
const client=new Client({name:'kessho-acceptance',version:'1.0.0'})
const conn=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('server.mjs',import.meta.url)),stl],env:{LANG:'C'}})
try {
  await client.connect(conn)
  const {tools}=await client.listTools()
  assert.deepEqual(tools.map(t=>t.name).sort(),['describe_model','preview_change'])
  assert.ok(tools.every(t=>t.annotations.readOnlyHint && !t.annotations.openWorldHint))
  async function run(name,args={}) {
    const value=await client.callTool({name,arguments:args})
    if (value.isError) throw Error('Rejected call')
    assert.ok(!JSON.stringify(value).includes(stl))
    return value.structuredContent
  }
  const a=await run('describe_model')
  assert.equal(a.sourceSha256,before)
  const b=await run('preview_change',{action:{op:'rotate',axis:'X',degrees:90}})
  assert.equal(b.applied,false)
  assert.equal(b.proposal?.sourceSha256,before)
  assert.deepEqual(b.proposal.from,a.plan)
  assert.equal(b.change.plan.rotation[0],90)
  const next=await run('describe_model',{from:b.change.plan})
  assert.deepEqual(next.size,b.change.size)
  const c=await run('preview_change',{action:{op:'lay_flat'}})
  const tests=[['describe_model',{path:'/unavailable.stl'}],['print',{}],
    ['preview_change',{action:{op:'shell'}}],['preview_change',{action:{op:'scale',percent:2000}}],
    ['preview_change',{action:{op:'lay_flat',uri:'https://example.invalid'}}],
    ['preview_change',{action:{op:'rotate',axis:'Q',degrees:-90}}]]
  for(const [name,args] of tests) await assert.rejects(()=>run(name,args))
  assert.deepEqual(await run('describe_model'),a)
  assert.equal(await hash(),before)
  console.log(JSON.stringify({tools:tools.map(t=>t.name),denied:tests.length,input:a,rotation:b,flat:c},null,2))
} finally { await client.close() }
