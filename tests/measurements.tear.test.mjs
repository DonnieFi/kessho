import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {checkedMeasurements} from '../workbench/ui/measurements.js'
import {compareAttempt,massResult,observationTimes,timingCandidate} from '../workbench/ui/attempt-analysis.js'
import {measurementReport} from '../workbench/measurements.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

// Synthetic fixtures exercise the physical classification without claiming a
// printer was used. No project, spool or machine library is required.
const input={kind:'physical',failurePhase:null,planned:null,good:null,hypothesis:null,consent:false,
  clock:null,coverage:'unknown',spools:[],waste:[],dimensions:[]}
const synthetic=(values,outcome='Completed')=>({outcome,measurement:{
  ...checkedMeasurements(values,outcome),forecast:{declaredS:60,declaredMicroG:1000000}}})
const period=gen.int({min:1,max:3000})
propTest('active times require complete pauses and comparable phases, with no double subtraction',
  {seed:44041,maxRuns:256},property(period,period,period,period,gen.bool(),(a,b,c,d,telemetry)=>{
    const pause={phase:'pause',fromS:a,toS:a+b,uncertaintyS:d,note:'Private'}
    const clock={source:telemetry?'telemetry':'manual',scope:'matched',method:'Test clock',started:null,finished:null,
      durationS:a+b+c,uncertaintyS:1,pauseState:'all',intervals:[pause]}
    const attempt=synthetic({...input,clock})
    const t=observationTimes(attempt)
    assert.equal(t.activeS,a+c)
    assert.equal(t.elapsedS,t.activeS+t.pausedS)
    assert.equal(t.activeUncertaintyS,d+1)
    assert.equal(compareAttempt(attempt).time.differenceS,a+c-60)
    assert.throws(()=>synthetic({...input,clock:{...clock,intervals:[pause,pause]}}))
    const partial=synthetic({...input,clock:{...clock,pauseState:'partial'}})
    assert.equal(observationTimes(partial).activeS,null)
    for (const candidate of [partial,synthetic({...input,clock,kind:'synthetic'}),
      synthetic({...input,clock:{...clock,source:'estimate'}}),synthetic({...input,clock:{...clock,scope:'printing'}}),
      synthetic({...input,clock,failurePhase:'unknown'},'Aborted'),synthetic({...input,clock,failurePhase:'unknown'},'Failed')]) {
      assert.equal(compareAttempt(candidate).time.differenceS,null)
      assert.equal(timingCandidate(candidate).sample,null)
    }
  }))

propTest('integer scale observations respect resolution, preserve missing readings and never publish lot or owner text',
  {seed:44042,maxRuns:256},property(period,period,period,period,(step,tare,remaining,used)=>{
    const reading={source:'manual',scope:'job',method:'Scale',resolutionMg:step,uncertaintyMg:step,
      tareMg:tare*step,beforeMg:(tare+remaining+used)*step,afterMg:(tare+remaining)*step,estimateMg:null}
    const sample=(patch,privateText='Example')=>synthetic({...input,hypothesis:privateText,
      spools:[{ref:null,name:privateText,lot:privateText,material:privateText,reading:{...reading,method:privateText,...patch}}]})
    const result=massResult(sample({}).measurement.spools[0].reading)
    assert.equal(result.amountMg,used*step)
    assert.equal(result.uncertaintyMg,2*step)
    assert.equal(massResult(sample({afterMg:null}).measurement.spools[0].reading).amountMg,null)
    assert.throws(()=>sample({tareMg:null}))
    if (step>1) assert.throws(()=>sample({beforeMg:reading.beforeMg+1}))
    const summary=measurementReport(sample({},'First'+tare))
    assert.equal(summary.comparison.mass.differenceMicroG,null)
    assert.deepEqual(summary,measurementReport(sample({},'Second'+used)))
  }))
