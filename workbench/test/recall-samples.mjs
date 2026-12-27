// Invented evidence, including the physical classification. These are signed
// Studio fixtures for the local retrieval and conflict tests only.
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {scenario,dimension,clock} from './measurement-samples.mjs'
import {reference} from '../ui/mapping.js'

export async function timedLab(t) {
  t.mock.timers.enable({apis:['Date'],now:Date.parse(clock.started)-1000})
  const lab=await recallLab(t)
  t.mock.timers.setTime(Date.parse(clock.finished)+3600000)
  return lab
}

// Simulate an older library restored from two authentic backups.
export async function restoredDuplicates(t) {
  const lab=await timedLab(t)
  const first=await lab.record('Completed',{clock})
  const repeat=await lab.record('Completed',{clock})
  await lab.remember(first)
  const original=join(lab.directory,'.kessho-recall',first.id+'.json')
  const backup=await readFile(original)
  const {id,revision}=(await lab.list()).items[0]
  await lab.actions.forgetAttempt({id,revision,confirmed:true})
  await lab.remember(repeat)
  await writeFile(original,backup,{flag:'wx',mode:0o600})
  t.mock.timers.reset()
  return {...lab,first,repeat}
}

export async function recallLab(t) {
  const data=await scenario(t)
  const {actions,draft,plan,spool,saved,values}=data
  const [slice]=(await actions.recallChoices({project:saved.parent})).slices
  const device=reference(plan),stock=reference(spool)
  let parent=saved.parent,attempts=[]
  async function record(outcome='Completed',input={},changes={}) {
    const next=structuredClone(draft)
    next.parent=parent
    next.attempts=[{...next.attempts[0],outcome,at:new Date(Date.UTC(2025,1,1,0,attempts.length)).toISOString(),
      ...changes},...attempts]
    next.observation.input={...values,consent:false,clock:null,good:outcome==='Completed'?2:0,
      failurePhase:outcome==='Completed'?null:'heating',dimensions:outcome==='Completed'?[dimension]:[],...input}
    const result=await actions.saveProject(next)
    const attempt=result.observed.attempt
    attempts=[attempt,...attempts]
    parent=result.id
    return {id:attempt.measurement.id,project:result.id}
  }
  const list=()=>actions.listRecall({})
  const remember=ref=>actions.rememberAttempt(ref)
  const query=async(patch={})=>actions.compareRecall({slice,device,spool:stock,version:(await list()).version,...patch})
  async function mixed() {
    const high=await record()
    const low=await record('Completed',{dimensions:[{...dimension,observedUm:9900}]})
    const failure=await record('Failed',{hypothesis:'Private theory'},{note:'Private interruption <img src=x>'})
    const rehearsal=await record('Aborted',{kind:'synthetic'})
    return {high,low,failure,rehearsal,project:parent}
  }
  return {...data,slice,device,stock,record,remember,list,query,mixed}
}
