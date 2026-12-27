import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {frontierQuery,variants} from './ui/frontier-plan.js'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const check=ok=>{if (!ok) throw Error('This trade-off review is no longer available.')}
const accepts=(input,keys)=>input&&typeof input==='object'&&Object.keys(input).length===keys.length&&keys.every(k=>Object.hasOwn(input,k))

// Pure request construction is separate from storage. A history consumer can
// supply another set of independently verified, pinned reviews to this helper.
export async function compareFrontier(input,pinned,run) {
  const query=frontierQuery(input,pinned)
  const sources=query.studies.map(s=>pinned.find(p=>p.sha256===s.sha256))
  const raw=Buffer.from(JSON.stringify(query))
  if (raw.length>256*1024) throw Error('Fewer source studies are needed for this comparison.')
  const output=await run(raw)
  check(output.length>0&&output.length<=128*1024)
  const result=JSON.parse(output)
  const options=variants(sources)
  check(result.schema==='kessho.frontier/1'&&equal(result.studies,input.studies)&&
    equal(result.settings,query.settings)&&equal(result.assumptions,query.assumptions)&&
    result.rows.length===options.length)
  const index=i=>Number.isInteger(i)&&i>=0&&i<options.length
  for (const [i,row] of result.rows.entries()) {
    const source=options[i]
    check(row.index===i&&row.sha256===source.sha256&&row.side===source.side&&
      source.study===result.studies[row.study]&&row.dominated_by.every(index))
    check(Array.isArray(row.disputed_by)&&new Set(row.disputed_by).size===row.disputed_by.length)
    if (row.disputed_by.length) {
      check(i>0&&!row.excluded.length&&!query.assumptions[i].omit)
      for (const peer of row.disputed_by) {
        check(index(peer)&&peer>0&&peer!==i&&result.rows[peer].disputed_by.includes(i))
        const left=query.studies[row.study].report.plan,right=query.studies[peer-1].report.plan
        check(left.factor===right.factor&&left.a.setting!==right.a.setting)
      }
    }
    if (row.excluded.length||row.disputed_by.length||query.assumptions[i].omit)
      check(!row.frontier&&row.rank===null&&!row.dominated_by.length&&!row.lower_on.length)
  }
  if (result.choice!==null) {
    check(index(result.choice)&&result.axes.includes(query.settings.priority))
    const choice=result.rows[result.choice]
    check(choice.frontier&&choice.rank===1&&!choice.excluded.length&&!choice.disputed_by.length&&
      result.rows.filter(r=>r.rank===1).length===1)
  }
  return {schema:'kessho.frontier-review/1',sources,result}
}

// The only retained raw bytes are immutable exports pinned by the operator.
// Keep a shared export once. No history, device or file lookup by path.
export function frontierStore({current,run,writeReceipt}) {
  const pinned=new Map()
  let last,busy=false
  const list=()=>Array.from(pinned,([sha256,{wire}])=>({sha256,record:JSON.parse(wire)}))
  function pin(input) {
    const active=current()
    check(!busy&&accepts(input,['token','sha256'])&&active?.scenario&&active.token===input.token&&
      active.scenario.sha256===input.sha256)
    const {sha256,wire}=active.scenario
    if (!pinned.has(sha256)) {
      if (pinned.size===7) throw Error('Seven studies are already pinned. Remove one first.')
      const retained=new Map()
      for (const entry of pinned.values())
        entry.ids.forEach((id,i)=>retained.set(id,entry.files[i]))
      const ids=active.binding.jobs.map(j=>j.sha256)
      const files=active.files.map((bytes,i)=>{
        check(hash(bytes)===ids[i])
        if (!retained.has(ids[i])) retained.set(ids[i],bytes)
        return retained.get(ids[i])
      })
      if (Array.from(retained.values()).reduce((n,b)=>n+b.length,0)>64*1024**2)
        throw Error('These studies would exceed 64 MiB of retained exports. Remove one first.')
      pinned.set(sha256,{wire,files,ids,counts:active.binding.jobs.map(j=>j.lines)})
      last=null
    }
    return list()
  }
  function remove(input) {
    check(!busy&&accepts(input,['sha256'])&&pinned.delete(input.sha256))
    last=null
    return list()
  }
  async function compare(input) {
    check(!busy)
    busy=true
    last=null
    try {
      const review=await compareFrontier(input,list(),run)
      const wire=Buffer.from(JSON.stringify(review,null,2)+'\n')
      const sha256=hash(wire)
      last={sha256,wire}
      return {sha256,result:review.result}
    } finally {busy=false}
  }
  function save(input) {
    check(!busy&&last&&accepts(input,['sha256'])&&input.sha256===last.sha256)
    return writeReceipt(last.wire)
  }
  function source(input) {
    check(accepts(input,['study','side','sha256','line']))
    const {study,side,sha256,line}=input
    const entry=pinned.get(study)
    check(entry&&(side===0||side===1)&&entry.ids[side]===sha256&&Number.isInteger(line)&&
      line>=1&&line<=entry.counts[side])
    const bytes=entry.files[side],count=entry.counts[side],lines=[]
    let start=0
    for (let n=1;n<=Math.min(count,line+5);n++) {
      let end=bytes.indexOf(10,start)
      if (end===-1) end=bytes.length
      if (n>=line-5) {
        const last=bytes[end-1]===13?end-1:end
        const text=bytes.toString('utf8',start,Math.min(start+4096,last))
        lines.push({number:n,text,clipped:last-start>4096})
      }
      start=end+1
    }
    return {sha256,line,count,lines}
  }
  return {pin,list,compare,remove,source,save}
}
