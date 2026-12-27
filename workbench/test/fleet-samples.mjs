// Synthetic planning data for a NEW private test directory only. The native
// reader, signed project, Workshop records and all review steps are real.
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {desktop} from '../studio.mjs'
import {blankDevice} from '../ui/devices.js'
import {reference} from '../ui/mapping.js'
import {emptyCatalog,noObservation} from '../ui/stock.js'
import {prepareProject} from './mapping-samples.mjs'

export function workshopFixture(actions) {
  const printer=(name,model='cc2',changes={})=>actions.saveDevice({id:null,base:null,value:{
    ...blankDevice(model),name,nozzleMm:.4,nozzleMaterial:'Brass',firmware:'Fixture 1',
    feeder:model==='p1s'?'ams':'canvas',trays:['loaded','loaded'],external:'loaded',
    buildMm:[256,256,256],exclusionsMm:[[0,0,8,22]],availability:'available',connection:'file',...changes}})
  const spool=(name,changes={},balance={})=>actions.saveSpool({id:null,base:null,value:{type:'create',
    catalog:{...emptyCatalog(),name,material:'PLA',hex:'556677',placement:'tray',diameterMm:1.75,
      initialMg:1000000,currency:'CAD',price:'20.0000',...changes},identity:null,
    reading:{...noObservation(),basis:'weighed',amountMg:10000,uncertaintyMg:1000,...balance}}})
  const hold=(record,holdId,amountMg)=>actions.saveSpool({id:record.id,base:record.revision,
    value:{type:'reserve',holdId,amountMg}})
  const route=(record,tool=0,feed='tray-1')=>({tool,feed,confirmed:true,spool:reference(record)})
  async function map(slice,device,rows,marginMg=999) {
    const data=await actions.openMapping({slice,device:reference(device)})
    const {review,result}=await actions.reviewMapping({token:data.token,rows,marginMg})
    return actions.saveMapping({review,acknowledged:result.requiresAcknowledgement})
  }
  return {printer,spool,hold,route,map}
}

export async function fleetFixture(directory,{placed=true}={}) {
  const {actions}=desktop({},directory)
  const project=await prepareProject(directory,{placed})
  const slices=(await actions.mappingSlices(project.saved.id)).map(s=>s.slice)
  const slice=slices[0]
  const helpers=workshopFixture(actions)
  const {printer,spool,hold,route,map}=helpers
  const machine=await printer('01 · Studio')
  const blue=await hold(await spool('Blue <sample>'),'other-job',2000)
  const review=await map(slice,machine,[route(blue)])
  const check=(plates=3,unitsPerPlate=2,selection=slice)=>actions.checkFleet({slice:selection,plates,unitsPerPlate})
  async function addMixed() {
    const p1s=await printer('02 · Enclosed','p1s',{buildMm:[256,256,250],exclusionsMm:[[121,124,10,10]],
      availability:'unavailable',connection:'offline'})
    const white=await spool('White',{hex:'FFFFFF'},{amountMg:2300,uncertaintyMg:100})
    await map(slice,p1s,[route(white)])
    const second=await printer('03 · Spare')
    const old=await spool('Unverified',{placement:'external'},{amountMg:25000,stale:true})
    await map(slice,second,[route(old,0,'external')])
    return {p1s,white,second,old}
  }
  return {actions,directory,project,slices,slice,machine,blue,review,check,addMixed,...helpers}
}

export async function fleetLab(t,options) {
  const directory=await mkdtemp(join(tmpdir(),'kessho-fleet-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  return fleetFixture(directory,options)
}
