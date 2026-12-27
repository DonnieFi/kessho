// Invented observations exercise both source classifications. No hardware
// readings or accuracy claims. All files live in the test's private directory.
import {captureMachine,machineFields} from '../ui/machine-history.js'
import {emptyCatalog,noObservation} from '../ui/stock.js'
import {project,recipe,run,workshop} from './machine-samples.mjs'

export const pause={phase:'pause',fromS:50,toS:70,uncertaintyS:2,note:'Private interruption'}
export const clock={source:'telemetry',method:'Private local display',scope:'matched',
  started:'2024-02-29T00:00:00Z',finished:'2024-02-29T00:11:00Z',durationS:null,uncertaintyS:1,
  pauseState:'all',intervals:[pause,{phase:'heating',fromS:0,toS:30,uncertaintyS:2,note:null}]}
export const reading={source:'manual',method:'Private scale',scope:'job',estimateMg:null,tareMg:180000,
  resolutionMg:100,uncertaintyMg:100,beforeMg:245000,afterMg:232000}
export const waste={stream:'purge',reading:{source:'manual',method:'Private waste scale',scope:'job',estimateMg:null,
  tareMg:1500,resolutionMg:100,uncertaintyMg:100,grossMg:2500}}
export const dimension={source:'manual',sample:'Private clip',feature:'Private slot',method:'Private caliper',
  targetUm:10000,observedUm:10100,resolutionUm:10,uncertaintyUm:20}
export const empty={kind:'physical',failurePhase:null,planned:null,good:null,hypothesis:null,consent:false,
  clock:null,coverage:'unknown',spools:[],waste:[],dimensions:[]}
export const spoolRow={ref:null,name:null,material:null,lot:null,reading}
export const photo={width:1,height:1,pixels:Buffer.from([85,99,21,255]).toString('base64')}
export const manual={at:'2024-02-29T01:00:00Z',outcome:'Completed',machine:'Unknown',firmware:'Unknown',
  nozzle:'Unknown',spools:'Unknown',note:'Private note'}

export async function scenario(t,declared=true) {
  const workshopData=await workshop(t)
  const {directory,actions,add,first,read}=workshopData
  const calibration=await add(first,run),plan=await add(calibration,recipe(calibration.revision))
  const snapshot=captureMachine(await read(first),plan.revision)
  const create=lot=>actions.saveSpool({id:null,base:null,value:{type:'create',identity:null,
    reading:noObservation(),catalog:{...emptyCatalog(),name:'Private reel',material:'PLA',colour:'Blue',lot}}})
  const spool=await create('Lot-901'),other=await create('Lot-902')
  const {input,sha256,receiptSha256}=await project(directory,declared?
    ['; estimated printing time (normal mode) = 10m 0s','; total filament used [g] = 12.5']:[])
  const base=await actions.openProject(input.parent)
  const {link,number}=base.entries[0]
  const saved={...input,entries:[{link,number}]}
  const attempt={...manual,...machineFields(snapshot),sha256,receiptSha256,workshop:snapshot}
  const values={...empty,planned:2,good:1,clock,consent:true,coverage:'matched',hypothesis:'Private suspicion',
    spools:[{...spoolRow,ref:{id:spool.id,revision:spool.revision}}],waste:[waste],dimensions:[dimension]}
  const observation={existing:false,index:0,link,number,input:values,photo}
  const draft={...saved,attempts:[attempt],observation}
  return {...workshopData,base,plan,spool,other,draft,values,observation,attempt,saved}
}
