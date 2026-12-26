// Local stdio only. One STL preselected by the operator, not the caller.
// Tool calls do not have file I/O, network, code execution or mutation access.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { open } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseSTL } from '../ui/mesh.js'
import { initialPlan, checkedPlan, summary, propose, layers, fills } from '../ui/plan.js'

const max=8*1024**2
async function original() {
  const args=process.argv.slice(2)
  if (args.length!==1||!/\.stl$/i.test(args[0])) throw Error('Usage: kessho-agent path/to/model.stl')
  const fd=await open(args[0],constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const s=await fd.stat()
    if (!s.isFile()||!s.size||s.size>max) throw Error('Choose a regular STL no larger than 8 MiB.')
    const b=Buffer.alloc(s.size+1)
    let count=0,n=1
    while(n>0 && count<b.length) {
      n=(await fd.read(b,count,b.length-count,null)).bytesRead
      count+=n
    }
    if (count!==s.size) throw Error('STL size changed.')
    return b.subarray(0,count)
  } finally {await fd.close()}
}
const angle=z.number().min(-360).max(360)
const state=z.strictObject({rotation:z.tuple([angle,angle,angle]),scale:z.number().min(.01).max(10),
  layer:z.number().refine(n=>layers.includes(n)),infill:z.number().refine(n=>fills.includes(n)),support:z.boolean()})
const action=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('rotate'),axis:z.enum(['X','Y','Z']),degrees:angle}),
  z.strictObject({op:z.literal('lay_flat')}),
  z.strictObject({op:z.literal('scale'),percent:z.number().min(1).max(1000)}),
  z.strictObject({op:z.literal('infill'),percent:z.union(fills.map(x=>z.literal(x)))}),
  z.strictObject({op:z.literal('layer'),mm:z.union(layers.map(x=>z.literal(x)))}),
  z.strictObject({op:z.literal('supports'),enabled:z.boolean()}),
  z.strictObject({op:z.literal('reset_pose')})
])
const result=obj=>({structuredContent:obj,content:[{type:'text',text:JSON.stringify(obj)}]})
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
const spec={from:state.optional().describe('Starting plan, or omit to use the as-opened STL pose.')}
async function main() {
  const bytes=await original()
  const mesh=parseSTL(bytes)
  const sourceSha256=createHash('sha256').update(bytes).digest('hex')
  const server=new McpServer({name:'kessho-local',version:'1.0.0'})
  server.registerTool('describe_model',{description:'Read dimensions, approximate bed contact and preparation profile for the selected STL. Not a live printer or slice.',inputSchema:z.strictObject(spec),annotations},
    async ({from=initialPlan()})=>result({...summary(mesh,checkedPlan(from)),sourceSha256,
      caveat:'Assumes millimetres. Contact is summed mesh faces, not adhesion. No print or slice was performed.'}))
  server.registerTool('preview_change',{description:'Calculate a proposed pose or setting on the selected STL. Paste proposal as JSON into Ask Kessho > Agent proposal for review. Does not apply, slice or print.',
    inputSchema:z.strictObject({...spec,action}),annotations},async ({action,from=initialPlan()})=>{
      const start=checkedPlan(from)
      const change=propose(mesh,start,action)
      return result({change,proposal:change.inside&&change.changed?
        {schema:'kessho.proposal/1',sourceSha256,from:start,action}:null,applied:false})
    })
  await server.connect(new StdioServerTransport())
}
main().catch(()=>{console.error('Kessho: select one valid regular STL (up to 8 MiB) at startup.');process.exitCode=1})
