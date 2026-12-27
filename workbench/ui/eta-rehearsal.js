// Fixed, invented jobs. This module has no persistence or Studio bindings.
// Only the analysis functions are shared with the local study.
import {evaluateHoldout} from './eta-model.js'

export function rehearse() {
  const durations=[600,1000,700,800,900,750,950,680,880,820,740,960]
  const rows=durations.map((declaredS,i)=>{
    const started=Date.UTC(2024,0,i+1)
    const readings={heating:54+3*(i%5),calibration:32+i%4,travel:Math.round(.08*declaredS)+i%3,
      printing:Math.round(.73*declaredS)+(i%5-2)*3,finish:16+i%5}
    if (i%3) readings.change=22+(i%4)*7
    const phases=Object.fromEntries(Object.entries(readings).map(([key,seconds])=>[key,{seconds,uncertaintyS:1}]))
    const activeS=Object.values(readings).reduce((total,n)=>total+n,0)+[25,43,8,18][i%4]
    return {source:'model'+i,pose:'pose'+i,slice:'slice'+i,receipt:'receipt'+i,
      declaredS,activeS,uncertaintyS:3,started,finished:started+activeS*1000,recordedAt:started+2*3600000,phases}
  })
  const target={source:'new',pose:'posed',slice:'selected',receipt:'example',declaredS:840}
  return {source:'rehearsal',copies:0,excluded:{},censored:{failed:0,aborted:0},...evaluateHoldout(rows,target)}
}
