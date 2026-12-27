// A stored receipt describes proposed motion. There is no correspondence
// between its source lines and a physical clock until a person marks one.
import {createHash} from 'node:crypto'
import {same,revisionLimit} from './ui/plan.js'
import {exact,ensure,limits} from './ui/measurements.js'

const sha=data=>createHash('sha256').update(data).digest('hex')
const rangesLimit=1024,segmentsLimit=16384
const point=p=>p&&[p.x,p.y].every(Number.isSafeInteger)
const actual=(records,line)=>records.filter(r=>r.line>0&&r.line<=line)
const last=rows=>rows.at(-1)?.line??0

// Group consecutive layer markers for unusually long programs. Never join
// non-adjacent endpoints or draw arcs as chords. Time is not an input.
export function sourceRanges(job) {
  const lines=job.lines
  ensure(Number.isSafeInteger(lines)&&lines>0&&lines<=500000)
  const layers=actual(job.layers,lines)
  const step=Math.max(1,Math.ceil(layers.length/(rangesLimit-2)))
  const spans=[]
  function add(start,label) {
    if (spans.length) {
      ensure(start>spans.at(-1).first)
      spans.at(-1).last=start-1
    }
    spans.push({first:start,last:lines,label,requests:0,heating:0,waits:0,moves:0,
      path:[],uncertain:0,resolved:0})
  }
  if (layers[0]?.line!==1) add(1,layers.length?'Before first marker':'No layer markers')
  for (let i=0;i<layers.length;i+=step) {
    const n=Math.min(layers.length,i+step)
    add(layers[i].line,n>i+1?'Markers '+(i+1)+'–'+n:'Marker '+(i+1))
  }
  const end=Math.max(last(job.moves),last(layers))
  if (end>0&&end<lines&&spans.at(-1).first<end) add(end+1,'After final recorded move or marker')
  const count=(records,apply)=>{
    let i=0
    for (const r of records) {
      if (!r.line||r.line>lines) continue
      while (i+1<spans.length&&r.line>=spans[i+1].first) i++
      ensure(r.line>=spans[i].first)
      apply(spans[i],r)
    }
  }
  count(job.selections,s=>s.requests++)
  count(job.targets,s=>s.heating++)
  count(job.waits,s=>s.waits++)
  count(job.moves,(s,r)=>{
    s.moves++
    if (r.xyz) {
      if (r.arc||!point(r.from_nm)||!point(r.to_nm)) s.uncertain++
      else s.resolved++
    }
  })
  const cap=Math.floor(segmentsLimit/spans.length)
  count(job.moves,(s,r)=>{
    if (!r.xyz||r.arc||!point(r.from_nm)||!point(r.to_nm)) return
    const stride=Math.ceil(s.resolved/cap)
    if (s.visited===undefined) s.visited=0
    if (s.visited++%stride===0)
      s.path.push([r.line,r.from_nm.x,r.from_nm.y,r.to_nm.x,r.to_nm.y,
        r.advance_nm>0?1:r.advance_nm===0?0:null])
  })
  return spans
}

export function attemptReplay({read,readSavedSlice}) {
  async function resolve(project,id) {
    ensure(typeof id==='string'&&id.length===36)
    const doc=await read(project)
    const attempt=doc.attempts.find(r=>r.measurement?.id===id)
    const m=attempt?.measurement
    ensure(m?.clock?.intervals.length)
    const s=m.scenario
    ensure(s.sha256===attempt.sha256&&s.receiptSha256===attempt.receiptSha256)
    const matches=e=>e.number===s.number&&e.receipt.sha256===s.receiptSha256&&
      e.transfer.gcodeSha256===s.sha256&&sha(JSON.stringify(e.transfer))===s.transferSha256
    let origin=doc,revision=project,item
    for (let n=0;n<revisionLimit;n++) {
      item=origin.entries.find(matches)
      if (item||!origin.parent) break
      revision=origin.parent
      origin=await read(revision)
    }
    ensure(item)
    const {job,entry}=await readSavedSlice({project:revision,number:s.number,sha256:s.sha256,
      receiptSha256:s.receiptSha256})
    ensure(matches(entry))
    return {ranges:sourceRanges(job),lines:job.lines,state:job.state,sha256:s.sha256,
      receiptSha256:s.receiptSha256,transferSha256:s.transferSha256,id}
  }
  async function open(input) {
    exact(input,['project','id'])
    return resolve(input.project,input.id)
  }
  async function bind(input,doc,prior) {
    exact(input,['index','id','project','event','range','note','uncertaintyS'])
    const {index,id,project,event,range,note,uncertaintyS}=input
    ensure(prior&&doc.parent===project&&same(prior.attempts,doc.attempts))
    const a=doc.attempts[index]
    ensure(Number.isSafeInteger(index)&&index>=0&&a?.measurement?.id===id)
    const m=a.measurement,record=m.clock?.intervals[event]
    ensure(Number.isSafeInteger(event)&&event>=0&&record)
    ensure(typeof note==='string'&&note.trim()&&note.length<=240&&
      !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(note))
    ensure(uncertaintyS===null||Number.isSafeInteger(uncertaintyS)&&uncertaintyS>0&&uncertaintyS<=limits.seconds)
    const plan=await resolve(project,id)
    let anchor=null
    if (range!==null) {
      ensure(Number.isSafeInteger(range)&&range>=0&&plan.ranges[range])
      const {first,last}=plan.ranges[range]
      anchor={first,last,basis:'operator-hypothesis'}
    }
    const previous=a.replayNotes??[]
    ensure(previous.length<32)
    const entry={at:doc.at,project,id,event,offsetS:record.fromS,phase:record.phase,anchor,
      uncertaintyS,note:note.trim(),sha256:a.sha256,receiptSha256:a.receiptSha256,
      transferSha256:m.scenario.transferSha256}
    a.replayNotes=[...previous,entry]
    return {observed:{index,attempt:a}}
  }
  return {open,bind}
}
