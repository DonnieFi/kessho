// Local stdio only. The operator preselects an STL or two exports at launch.
// Tool calls do not have file I/O, network, code execution or mutation access.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { open } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseSTL } from '../ui/mesh.js'
import { initialPlan, checkedPlan, summary, propose, layers, fills, sliceFacts } from '../ui/plan.js'
import { ender, targets } from '../external.mjs'
import { exportBytes } from '../ui/limits.js'
import { session } from '../bridge.mjs'

async function original(path,max=8*1024**2) {
  const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const s=await fd.stat()
    if (!s.isFile()||!s.size||s.size>max) throw Error('Choose a regular file within the input limit.')
    const b=Buffer.alloc(s.size+1)
    let count=0,n=1
    while(n>0 && count<b.length) {
      n=(await fd.read(b,count,b.length-count,null)).bytesRead
      count+=n
    }
    if (count!==s.size) throw Error('Input size changed.')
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
async function preparation(server,args) {
  const [path,flag,id]=args
  const target=args.length===1 ? ender : args.length===3 && flag==='--target' &&
    [ender,...targets].find(t=>t.id===id)
  if (!target || !/\.stl$/i.test(path)) throw Error('Invalid selection.')
  const bytes=await original(path)
  const mesh=parseSTL(bytes)
  const sourceSha256=createHash('sha256').update(bytes).digest('hex')
  const proposal=target===ender ? {schema:'kessho.proposal/1'} : {schema:'kessho.proposal/2',target:target.id}
  server.registerTool('describe_model',{description:'Read dimensions, approximate bed contact and preparation profile for the selected STL. Not a live printer or slice.',inputSchema:z.strictObject(spec),annotations},
    async ({from=initialPlan()})=>result({...summary(mesh,checkedPlan(from),undefined,null,target),sourceSha256,target:target.id,
      caveat:'Assumes millimetres. Contact is summed mesh faces, not adhesion. No print or slice was performed.'}))
  server.registerTool('preview_change',{description:'Calculate a proposed pose or setting on the selected STL. Paste proposal as JSON into Ask Kessho > Agent proposal for review. Does not apply, slice or print.',
    inputSchema:z.strictObject({...spec,action}),annotations},async ({action,from=initialPlan()})=>{
      const start=checkedPlan(from)
      const change=propose(mesh,start,action,target)
      return result({change,proposal:change.inside&&change.changed?
        {...proposal,sourceSha256,from:start,action}:null,applied:false})
    })
}

// Project only checked identifiers, numbers and source lines. Even a valid
// export can contain arbitrary text in a filename, label, comment or fact.
function side(job) {
  const facts=sliceFacts(job)
  if (!facts) throw Error('Invalid input.')
  const fact=key=>job.facts.find(f=>f.key===key)
  const name=fact('slicer')?.value
  const legacy=name==='ElegooSlicer 1.5.3.5'||name?.startsWith('ElegooSlicer 1.5.3.5 on ')
  const slicer=legacy?'elegoo':fact('import_slicer')?.value
  const printer=legacy?'cc2':fact('import_printer')?.value
  return {...facts,suppressedFindings:job.suppressed,sha256:job.sha256,
    slicer:['prusa','cura','bambu','orca','elegoo'].includes(slicer)?slicer:null,
    printer:['ender3','neptune3','s5','s7','cc2','p1s'].includes(printer)?printer:null,
    timeLine:facts.declaredSeconds==null?null:fact('normal_time')?.line??null,
    massLine:facts.declaredGrams==null?null:fact('total_g')?.line??null}
}
async function comparison(server,paths) {
  if (paths.length!==2 || !paths.every(path=>/\.gcode$/i.test(path))) throw Error('Invalid pair.')
  const inputs=await Promise.all(paths.map(async path=>(await original(path,exportBytes)).toString('base64')))
  const {report:{jobs,comparison:delta},insights}=await session('.',{withInsights:true}).analyze({inputs},result=>result)
  const [a,b]=jobs.map(side)
  const data={schema:'kessho.comparison/1',a,b,direction:'B - A',insights,
    declaredSeconds:delta.declared_s,
    declaredGrams:delta.declared_micro_g==null?null:delta.declared_micro_g/1e6,
    caveat:'Slicer estimates only. Imported files do not establish matching geometry, settings, quality or measured outcomes.'}
  server.registerTool('describe_comparison',{description:'Read the two preselected export summaries and B minus A. Null means unknown. No hardware or live slice.',
    inputSchema:z.strictObject({}),annotations},async()=>result(data))
}
async function main() {
  const server=new McpServer({name:'kessho-local',version:'1.1.0'})
  const args=process.argv.slice(2)
  if (args[0]==='--compare') await comparison(server,args.slice(1))
  else await preparation(server,args)
  await server.connect(new StdioServerTransport())
}
main().catch(()=>{console.error('Kessho: select a regular STL [--target ID] or --compare A.gcode B.gcode with a built analyzer. Use an STL up to 8 MiB or exports up to 16 MiB each.');process.exitCode=1})
