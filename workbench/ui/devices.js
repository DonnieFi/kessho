// Typed manual observations shared by the form and host. No slicer registry,
// connection parameters or control operations belong in this data model.
export const models={cc2:'Elegoo Centauri Carbon 2',p1s:'Bambu Lab P1S',ender3:'Creality Ender-3',other:'Other printer'}
export const modelName=device=>device.otherModel??models[device.model]
export const availability={available:'Available',busy:'In use',service:'Maintenance',unavailable:'Unavailable',retired:'Retired'}
export const connections={offline:'Offline',connected:'Seen connected',file:'File handoff only'}
export const feeders={canvas:'CANVAS',ams:'AMS',other:'Other feeder',none:'No tray feeder'}
export const feedStates={loaded:'Loaded',empty:'Empty',blocked:'Unavailable'}
export const capabilities={status:'Status readback',trays:'Tray readback',upload:'File upload',start:'Remote start'}
export const findings={supported:'Supported',unsupported:'Unsupported'}
export const trayLimit=16,exclusionLimit=12
const checks=()=>Object.fromEntries(Object.keys(capabilities).map(k=>[k,null]))
export function blankDevice(model='cc2') {
  return {name:'',model,otherModel:null,firmware:null,availability:null,connection:null,
    nozzleMm:null,nozzleMaterial:null,modifications:null,calibration:null,
    buildMm:[null,null,null],exclusionsMm:null,feeder:null,trays:null,external:null,capabilities:checks()}
}

function ensure(ok,message='Invalid printer record.') {
  if (!ok) throw Error(message)
}
function exact(value,shape) {
  const keys=Object.keys(shape)
  ensure(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)))
}
function label(value,max) {
  if (value===null) return null
  ensure(typeof value==='string'&&value.length<=max&&value.trim()&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value),
    'Check the length and characters in the record.')
  return value.trim()
}
function choice(value,options) {
  ensure(value===null||typeof value==='string'&&Object.hasOwn(options,value))
  return value
}
function length(value,min=.001,max=5000) {
  ensure(Number.isFinite(value)&&value>=min&&value<=max&&Math.round(value*1000)/1000===value,
    'Use millimetres with at most three decimal places, within the displayed limits.')
  return value
}

export function hardwareChanged(a,b) {
  return a.nozzleMm!==b.nozzleMm||a.nozzleMaterial!==b.nozzleMaterial||a.modifications!==b.modifications
}

export function checkedDevice(d,prior) {
  exact(d,blankDevice())
  ensure(d.name!==null&&d.model!==null,'Enter a local name and choose a printer model.')
  const name=label(d.name,48),model=choice(d.model,models)
  const otherModel=label(d.otherModel,64)
  ensure(model==='other'||otherModel===null)
  ensure(!prior||model===prior.model&&otherModel===prior.otherModel,
    'Create a separate record for a different model.')
  const firmware=label(d.firmware,56)
  const nozzleMm=d.nozzleMm===null?null:length(d.nozzleMm,.05,5)
  const nozzleMaterial=label(d.nozzleMaterial,48),modifications=label(d.modifications,240)
  const calibration=label(d.calibration,96)
  ensure(!prior||!hardwareChanged(prior,{nozzleMm,nozzleMaterial,modifications})||calibration===null,
    'Clear the previous calibration when hardware changes.')
  exact(d.capabilities,capabilities)
  const verified=checks()
  for (const key of Object.keys(verified)) {
    const value=choice(d.capabilities[key],findings)
    ensure(value===null||firmware&&(!prior||prior.firmware===firmware),
      'Save the firmware version before entering new capability checks.')
    verified[key]=value
  }
  ensure(Array.isArray(d.buildMm)&&d.buildMm.length===3)
  const buildMm=Array.from(d.buildMm,v=>v===null?null:length(v))
  let exclusionsMm=null
  if (d.exclusionsMm!==null) {
    ensure(Array.isArray(d.exclusionsMm)&&d.exclusionsMm.length<=exclusionLimit)
    exclusionsMm=Array.from(d.exclusionsMm,rect=>{
      ensure(Array.isArray(rect)&&rect.length===4)
      const values=Array.from(rect,(n,i)=>length(n,i<2?0:.001))
      for (const axis of [0,1]) {
        const end=Math.round(values[axis]*1000)+Math.round(values[axis+2]*1000)
        ensure(buildMm[axis]!==null&&end<=Math.round(buildMm[axis]*1000),
          'Enter X and Y dimensions and keep every exclusion inside the plate.')
      }
      return values
    })
  }
  const feeder=choice(d.feeder,feeders)
  let trays=null
  if (d.trays!==null) {
    ensure(feeder!==null&&Array.isArray(d.trays)&&d.trays.length<=trayLimit&&
      (feeder==='none'?d.trays.length===0:d.trays.length>0))
    trays=Array.from(d.trays,v=>choice(v,feedStates))
  } else ensure(feeder!=='none')
  return {name,model,otherModel,firmware,availability:choice(d.availability,availability),connection:choice(d.connection,connections),
    nozzleMm,nozzleMaterial,modifications,calibration,buildMm,exclusionsMm,feeder,trays,
    external:choice(d.external,feedStates),capabilities:verified}
}

// These dates describe entry of manual evidence. Editing a nickname must
// never make an old tray observation, availability or capability look fresh.
export function deviceRevision(input,previous,at) {
  const before=previous?.device
  const device=checkedDevice(input,before)
  const old=previous?.entered
  const stamp=(v,previousValue,previousDate)=>v===null?null:v===previousValue?previousDate:at
  const entered={}
  for (const k of ['availability','connection','calibration','external'])
    entered[k]=stamp(device[k],before?.[k],old?.[k])
  entered.capabilities=Object.fromEntries(Object.keys(capabilities).map(k=>
    [k,stamp(device.capabilities[k],before?.capabilities[k],old?.capabilities[k])]))
  entered.trays=device.trays?.map((v,i)=>stamp(v,before?.feeder===device.feeder?before?.trays?.[i]:undefined,
    old?.trays?.[i]))??null
  return {device,entered}
}

// Stable references for later tray assignments. A feed is a physical position
// on one revision. It is neither a logical G-code tool nor a spool identity.
export function feeds(record) {
  const {id,revision,value:device,entered}=record
  const feed=(key,state,at)=>({id,revision,key,state,enteredAt:at})
  return [...(device.trays??[]).map((state,i)=>feed('tray-'+(i+1),state,entered.trays[i])),
    feed('external',device.external,entered.external)]
}

export function examples() {
  const rows=[
    {...blankDevice('cc2'),name:'Bench 01',nozzleMm:.4,nozzleMaterial:'Brass',buildMm:[256,256,256],
      exclusionsMm:[[246,0,10,20]],availability:'available',connection:'offline',calibration:'Reference A',
      firmware:'Example 1',feeder:'canvas',trays:['loaded','empty',null,'loaded'],external:'empty',
      capabilities:{...checks(),status:'supported',upload:'unsupported'}},
    {...blankDevice('cc2'),name:'Bench 02',nozzleMm:.6,modifications:'Replacement hotend',availability:'service'},
    {...blankDevice('p1s'),name:'Enclosed',nozzleMm:.4,buildMm:[256,256,250],exclusionsMm:[[0,0,18,28]],
      feeder:'ams',trays:[null,'loaded','empty','loaded']},
    {...blankDevice('ender3'),name:'Offline reference',connection:'file',external:'loaded',feeder:'none',trays:[]}
  ]
  return rows.map((input,i)=>{
    const {device,entered}=deviceRevision(input,null,null)
    return {id:'sample-'+(i+1),revision:'example',sequence:1,at:null,source:'simulation',
      handoff:'file-export-only',value:device,entered}
  })
}
