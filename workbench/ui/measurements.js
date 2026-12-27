// Shared by the editor, signed project writer and offline evidence readers.
// Numeric inputs cross the host boundary as integer seconds, mg or µm.
export const origins={manual:'Manual measurement',telemetry:'Transcribed telemetry',estimate:'Owner estimate'}
export const kinds={physical:'Physical attempt',synthetic:'Synthetic rehearsal'}
export const phases={unknown:'Unknown phase',setup:'Preparation',heating:'Heating',calibration:'Calibration',
  printing:'Printing',travel:'Travel',change:'Material change',finish:'Finishing'}
export const events={pause:'Pause',abort:'Abort',...phases}
export const pauseStates={unknown:'Pauses unknown',none:'No pauses confirmed',partial:'Some pauses recorded',all:'All pauses recorded'}
export const clockScopes={unknown:'Time boundary unknown',wall:'Whole session',printing:'Printing only',
  matched:'Same phases as slicer time, excluding pauses'}
export const weightScopes={unknown:'Boundary unknown',job:'Only this attempt, start through finish',partial:'Part of this attempt'}
export const coverages={unknown:'Coverage unknown',partial:'Some material only',matched:'All spools, same scope as slicer mass'}
export const streams={purge:'Purge',tower:'Tower',support:'Supports',failed:'Failed parts',other:'Other waste',mixed:'Mixed waste'}
export const limits={seconds:31*86400,massMg:100000000,dimensionUm:5000000,spools:16,waste:6,dimensions:8,intervals:48}
export function ensure(ok,message='Invalid observation.') {
  if (!ok) throw Error(message)
}
export function exact(value,keys) {
  ensure(value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value))&&
    Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key)),'Unexpected observation fields.')
}
function array(items,max,read) {
  ensure(Array.isArray(items)&&items.length<=max,'Too many observations.')
  return Array.from(items,read)
}
function word(value,label,max=80,optional=false) {
  if (optional&&value===null) return null
  ensure(typeof value==='string'&&value.trim()&&value.length<=max&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value),
    'Enter '+label+' using up to '+max+' characters.')
  return value.trim()
}
function choice(options,key,label) {
  ensure(typeof key==='string'&&Object.hasOwn(options,key),'Choose '+label+'.')
  return key
}
function integer(n,label,max,min=0,required=false) {
  if (n===null&&!required) return null
  ensure(Number.isSafeInteger(n)&&n>=min&&n<=max,'Check '+label+' and its units.')
  return n
}
const seconds=(n,label,min=0,required=false)=>integer(n,label,limits.seconds,min,required)
const mass=(n,min=0,required=false)=>integer(n,'mass in grams',limits.massMg,min,required)
const dimension=(n,min=0,required=false)=>integer(n,'dimension in mm',limits.dimensionUm,min,required)

export function parseReading(raw,unit) {
  ensure(['s','g','mm','count'].includes(unit)&&typeof raw==='string')
  if (!raw.trim()) return null
  const decimal=unit==='g'||unit==='mm'
  const match=/^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(raw.trim())
  ensure(match&&(decimal||!match[2]),decimal?'Use '+unit+' with up to three decimal places.':'Use whole numbers for '+unit+'.')
  return decimal?Number(match[1])*1000+Number((match[2]??'').padEnd(3,'0')):Number(match[1])
}

function utc(s) {
  if (s===null) return null
  ensure(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s)&&
    new Date(s).getUTCFullYear()>0&&new Date(s).toISOString()===s.slice(0,-1)+'.000Z',
    'Use valid UTC dates and whole seconds.')
  return s
}
function interval(item) {
  exact(item,['phase','fromS','toS','uncertaintyS','note'])
  const phase=choice(events,item.phase,'an event')
  const fromS=seconds(item.fromS,'interval start',0,true)
  const toS=seconds(item.toS,'interval end',0,phase!=='abort')
  ensure(toS===null||toS>fromS,'An interval must end after it starts.')
  return {phase,fromS,toS,uncertaintyS:seconds(item.uncertaintyS,'interval uncertainty',1),
    note:word(item.note,'an interval note',160,true)}
}

function timing(input,outcome) {
  if (input===null) return null
  exact(input,['source','method','scope','started','finished','durationS','uncertaintyS','pauseState','intervals'])
  const source=choice(origins,input.source,'time evidence')
  const method=word(input.method,'the clock or log used')
  const scope=choice(clockScopes,input.scope,'a time boundary')
  const started=utc(input.started),finished=utc(input.finished)
  const durationS=seconds(input.durationS,'elapsed seconds',1)
  const uncertaintyS=seconds(input.uncertaintyS,'elapsed uncertainty',1)
  const elapsedS=started&&finished?(Date.parse(finished)-Date.parse(started))/1000:durationS
  seconds(elapsedS,'elapsed time from 1 second to 31 days',1)
  ensure(durationS===null||elapsedS===durationS,'Elapsed seconds disagree with the timestamps.')
  ensure(started||finished||elapsedS!==null,'Enter a timestamp or elapsed seconds.')
  const pauseState=choice(pauseStates,input.pauseState,'pause coverage')
  const intervals=array(input.intervals,limits.intervals,interval).sort((a,b)=>a.fromS-b.fromS)
  const stops=intervals.filter(r=>r.phase==='abort')
  ensure(stops.length<=1&&(!stops.length||outcome!=='Completed'),'Check the outcome and abort interval.')
  const pauses=intervals.filter(r=>r.phase==='pause')
  ensure((pauses.length>0)===(pauseState==='all'||pauseState==='partial'),'Check the pause count and coverage.')
  const last=stops[0]?.fromS??elapsedS??limits.seconds
  let pausedUntil=0,phaseUntil=0
  for (const i of intervals) {
    if (elapsedS!==null) ensure((i.toS??i.fromS)<=elapsedS,'An event is outside the recorded time.')
    if (i.phase==='abort') continue
    const pause=i.phase==='pause'
    ensure(i.toS<=last&&i.fromS>=(pause?pausedUntil:phaseUntil),
      'Pauses cannot overlap each other. Keep phase spans separate and end them before abort.')
    if (pause) pausedUntil=i.toS
    else phaseUntil=i.toS
  }
  return {source,method,scope,started,finished,durationS,elapsedS,uncertaintyS,pauseState,intervals}
}

function precision(values,resolution,uncertainty) {
  ensure(values.every(n=>n===null||n%resolution===0),
    'Readings and tare must be multiples of the instrument resolution.')
  ensure(uncertainty===null||2*uncertainty>=resolution,'Allow at least half a resolution step for uncertainty.')
}

function weighing(input,spool) {
  exact(input,['source','method','scope','estimateMg','tareMg','resolutionMg','uncertaintyMg',
    ...(spool?['beforeMg','afterMg']:['grossMg'])])
  const source=choice(origins,input.source,'mass evidence')
  const method=word(input.method,'the weighing method or estimate basis')
  const scope=choice(weightScopes,input.scope,'a mass boundary')
  const estimate=source==='estimate'
  const estimateMg=mass(input.estimateMg,0,estimate)
  const tareMg=mass(input.tareMg,0,!estimate),resolutionMg=mass(input.resolutionMg,1,!estimate)
  const uncertaintyMg=mass(input.uncertaintyMg,1)
  const readings=spool?{beforeMg:mass(input.beforeMg),afterMg:mass(input.afterMg)}:{grossMg:mass(input.grossMg)}
  const gross=Object.values(readings).filter(n=>n!==null)
  if (estimate) {
    ensure(!gross.length&&tareMg===null&&resolutionMg===null,'Keep an estimate separate from scale readings.')
  } else {
    ensure(gross.length&&estimateMg===null&&gross.every(n=>n>=tareMg),'Enter a gross weight at or above the tare.')
    precision([...gross,tareMg],resolutionMg,uncertaintyMg)
  }
  return {source,method,scope,estimateMg,tareMg,resolutionMg,uncertaintyMg,...readings}
}

function spool(item) {
  exact(item,['ref','name','lot','material','reading'])
  let ref=null
  if (item.ref!==null) {
    exact(item.ref,['id','revision'])
    const {id,revision}=item.ref
    ensure(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)&&typeof revision==='string'&&/^[a-f0-9]{64}$/.test(revision))
    ensure(item.name===null&&item.lot===null&&item.material===null,'Use the selected inventory revision for this spool.')
    ref={id,revision}
  }
  return {ref,name:word(item.name,'a spool name',80,true),lot:word(item.lot,'a lot',64,true),
    material:word(item.material,'a material',64,true),reading:item.reading===null?null:weighing(item.reading,true)}
}
function waste(item) {
  exact(item,['stream','reading'])
  return {stream:choice(streams,item.stream,'a waste stream'),reading:weighing(item.reading,false)}
}
function fit(item) {
  exact(item,['source','sample','feature','method','targetUm','observedUm','resolutionUm','uncertaintyUm'])
  const source=choice(origins,item.source,'dimensional evidence')
  const estimate=source==='estimate'
  const observedUm=dimension(item.observedUm,0,true),resolutionUm=dimension(item.resolutionUm,1,!estimate)
  const uncertaintyUm=dimension(item.uncertaintyUm,1)
  if (estimate) ensure(resolutionUm===null,'An estimated dimension has no instrument resolution.')
  else precision([observedUm],resolutionUm,uncertaintyUm)
  return {source,sample:word(item.sample,'a sample ID'),feature:word(item.feature,'the measured feature'),
    method:word(item.method,'a method'),targetUm:dimension(item.targetUm),observedUm,resolutionUm,uncertaintyUm}
}

export function checkedMeasurements(input,outcome) {
  exact(input,['kind','failurePhase','planned','good','hypothesis','consent','clock','coverage','spools','waste','dimensions'])
  ensure(['Completed','Failed','Aborted'].includes(outcome))
  const kind=choice(kinds,input.kind,'a physical attempt or a synthetic rehearsal')
  const failurePhase=outcome==='Completed'?null:choice(phases,input.failurePhase,'the failure phase or unknown')
  ensure(outcome!=='Completed'||input.failurePhase===null,'A completed attempt cannot have a failure phase.')
  const planned=integer(input.planned,'planned copies',100000,1),good=integer(input.good,'good parts',100000)
  ensure(planned===null||good===null||good<=planned,'Good parts cannot exceed planned copies.')
  const hypothesis=word(input.hypothesis,'a possible cause',240,true)
  const {consent}=input
  ensure(typeof consent==='boolean'&&(!consent||kind==='physical'&&outcome==='Completed'),
    'Only a completed physical attempt can be considered for local timing studies.')
  const coverage=choice(coverages,input.coverage,'which spools were recorded')
  const spools=array(input.spools,limits.spools,spool)
  ensure(spools.length||coverage==='unknown','Add a spool or leave coverage unknown.')
  const ids=spools.filter(s=>s.ref).map(s=>s.ref.id)
  ensure(ids.length===new Set(ids).size,'Record each physical spool only once.')
  const discarded=array(input.waste,limits.waste,waste)
  ensure(new Set(discarded.map(w=>w.stream)).size===discarded.length&&
    (discarded.length<2||!discarded.some(w=>w.stream==='mixed')),'Weigh disjoint waste streams once or record one mixed bin.')
  return {kind,failurePhase,planned,good,hypothesis,consent,clock:timing(input.clock,outcome),
    coverage,spools,waste:discarded,dimensions:array(input.dimensions,limits.dimensions,fit)}
}
