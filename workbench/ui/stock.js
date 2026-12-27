// Manual inventory is separate from the engine's material estimates. Mass is
// integer milligrams throughout. The editor alone converts grams for display.
export const spoolmanBytes=512*1024,maxMassMg=100000000,holdLimit=16,reviewDays=30
export const placements={storage:'In storage',external:'External spool',tray:'Tray feeder'}
export const evidence={unknown:'Unknown',weighed:'Weighed net',gross:'Weighed with spool',estimated:'Estimate'}
export const emptyCatalog=()=>({name:'',material:null,colour:null,hex:null,lot:null,manufacturer:null,
  source:null,location:null,placement:null,diameterMm:null,densityGcm3:null,tareMg:null,initialMg:null,
  price:null,currency:null,archived:false})
export const noObservation=()=>({basis:'unknown',amountMg:null,uncertaintyMg:null,observedAt:null,stale:false,source:null})
export const grams=mg=>mg===null?'Unknown':mg/1000+' g'

function ensure(ok,message='Check the spool details.') {
  if (!ok) throw Error(message)
}
function exact(value,shape) {
  const keys=Object.keys(shape)
  ensure(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)))
}
function label(value,max=64,required=false) {
  if (value===null&&!required) return null
  ensure(typeof value==='string'&&value.length<=max&&value.trim()&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value),
    'Check the length and characters of each entry.')
  return value.trim()
}
function mass(value,required=false) {
  ensure(!required&&value===null||Number.isSafeInteger(value)&&value>=(required?1:0)&&value<=maxMassMg,
    'Enter up to 100,000 g with at most three decimal places.')
  return value
}
function dimension(value,max) {
  ensure(value===null||Number.isFinite(value)&&value>0&&value<=max&&Math.round(value*1000)/1000===value,
    'Check diameter and density. Use at most three decimal places.')
  return value
}
export function checkCatalog(v) {
  exact(v,emptyCatalog())
  const name=label(v.name,80,true),material=label(v.material),colour=label(v.colour),lot=label(v.lot)
  const manufacturer=label(v.manufacturer,80),source=label(v.source,96),location=label(v.location,96)
  const {placement,archived}=v
  ensure((placement===null||typeof placement==='string'&&Object.hasOwn(placements,placement))&&typeof archived==='boolean')
  const hex=label(v.hex,9)?.toUpperCase().replace(/^#/,'')??null
  ensure(hex===null||/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(hex),'Use a six or eight digit hex colour.')
  const currency=label(v.currency,3)?.toUpperCase()??null
  ensure(currency===null||/^[A-Z]{3}$/.test(currency),'Enter a three-letter currency code or leave it unknown.')
  const price=label(v.price,14)
  ensure(price===null||/^(0|[1-9]\d{0,8})(\.\d{1,4})?$/.test(price),
    'Use a price per spool with up to four decimal places.')
  return {name,material,colour,hex,lot,manufacturer,source,location,placement,
    diameterMm:dimension(v.diameterMm,10),densityGcm3:dimension(v.densityGcm3,50),
    tareMg:mass(v.tareMg),initialMg:mass(v.initialMg),price,currency,archived}
}

function checkIdentity(id) {
  if (id===null) return null
  exact(id,{library:0,spoolId:0,filamentId:0,sha256:0,row:0})
  const library=label(id.library,32,true).toLowerCase()
  ensure(/^[a-z0-9][a-z0-9_-]*$/.test(library),'Give the library a short local name using letters, numbers, - or _.')
  const {spoolId,filamentId,sha256,row}=id
  const positive=n=>Number.isSafeInteger(n)&&n>0
  ensure(positive(spoolId)&&(filamentId===null||positive(filamentId)),'Use a positive Spoolman ID.')
  ensure(sha256===null?row===null:typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256)&&
    positive(row)&&row<=128&&filamentId!==null)
  return {library,spoolId,filamentId,sha256,row}
}

function observation(input,at,tareMg,imported=false) {
  exact(input,noObservation())
  const {basis,stale}=input
  ensure(typeof basis==='string'&&Object.hasOwn(evidence,basis)&&typeof stale==='boolean')
  const amountMg=mass(input.amountMg),uncertaintyMg=mass(input.uncertaintyMg)
  const source=label(input.source,96)
  const known=basis!=='unknown'
  ensure(known?amountMg!==null:amountMg===null&&uncertaintyMg===null&&!stale,
    'Enter a balance, or choose Unknown and leave the mass and uncertainty blank.')
  if (imported) ensure((!known||basis==='estimated'&&stale)&&input.observedAt===null&&uncertaintyMg===null)
  const observedAt=known&&!imported?input.observedAt??at:null
  if (observedAt!==null) ensure(typeof observedAt==='string'&&Number.isFinite(Date.parse(observedAt))&&
    new Date(observedAt).toISOString()===observedAt&&Date.parse(observedAt)<=Date.parse(at),
    'Enter a valid observation time no later than now.')
  else ensure(input.observedAt===null)
  const gross=basis==='gross'
  ensure(!gross||tareMg!==null&&tareMg<=amountMg,'Enter the empty spool tare. It must not exceed the scale reading.')
  const reading={basis,amountMg,uncertaintyMg,observedAt,stale,source}
  const balance={...reading,remainingMg:gross?amountMg-tareMg:amountMg,
    tareMg:gross?tareMg:null,observedUncertaintyMg:uncertaintyMg,consumedMg:0,recordedAt:at}
  return {reading,balance}
}

// Planning bounds use an operator-supplied absolute uncertainty. A missing
// tolerance or observation is not zero. A stale reading stays visible but has
// no planning quantity. Reservation references never select a physical feed.
export function stock(record,now=Date.now()) {
  const {id,revision,spool:{catalog,balance,holds}}=record
  const {remainingMg,uncertaintyMg,observedAt}=balance
  const time=Date.parse(observedAt)
  const stale=remainingMg!==null&&(balance.stale||!Number.isFinite(time)||!Number.isFinite(now)||
    now<time||now-time>=reviewDays*86400000)
  const reservedMg=holds.reduce((sum,h)=>sum+h.amountMg,0)
  const blocked=stale||remainingMg===null||catalog.archived
  const unreservedMg=blocked?null:Math.max(0,remainingMg-reservedMg)
  const availableMg=blocked||uncertaintyMg===null?null:Math.max(0,unreservedMg-uncertaintyMg)
  const conflict=remainingMg!==null&&reservedMg>remainingMg
  const atRisk=reservedMg>0&&!conflict&&(blocked||availableMg===null||reservedMg+uncertaintyMg>remainingMg)
  return {id,revision,remainingMg,uncertaintyMg,observedAt,stale,reservedMg,conflict,atRisk,
    unreservedMg,availableMg,archived:catalog.archived,
    basis:balance.consumedMg&&remainingMg!==null?'estimated':balance.basis}
}

// Resolve a prior assignment against a freshly verified catalogue. A current
// revision can still be stale or archived. Keep these independent findings.
export function linkedStock(library,{id,revision},now=Date.now()) {
  const item=library.items.find(item=>item.id===id)
  if (!item) return {status:'missing',stock:null}
  if (item.damaged||!item.latest) return {status:'damaged',stock:null}
  if (item.latest.revision!==revision) return {status:'changed',stock:null}
  return {status:'current',stock:stock(item.latest,now)}
}

function reference(input) {
  const key=label(input,96,true)
  ensure(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(key),'Use letters, numbers, dots, dashes, colons or underscores in the reference.')
  return key
}
export function checkedUsage(input) {
  exact(input,{type:0,eventId:0,amountMg:0,evidence:0,uncertaintyMg:0,holdId:0,source:0})
  const {type,evidence}=input
  ensure(type==='consume'&&['weighed','estimated'].includes(evidence))
  return {type,eventId:reference(input.eventId),amountMg:mass(input.amountMg,true),evidence,
    uncertaintyMg:mass(input.uncertaintyMg),holdId:input.holdId===null?null:reference(input.holdId),
    source:label(input.source,96)}
}

// One event and the deterministic resulting snapshot are signed together.
// No edit can supply a replacement reservation list or recalculate old usage.
export function spoolRevision(input,prior,at) {
  const type=input?.type
  if (!prior) {
    exact(input,{type:0,catalog:0,reading:0,identity:0})
    ensure(type==='create')
    const catalog=checkCatalog(input.catalog),identity=checkIdentity(input.identity)
    const imported=!!identity?.sha256
    const {reading,balance}=observation(input.reading,at,catalog.tareMg,imported)
    return {source:imported?'spoolman':'manual',value:{type,catalog,reading,identity},
      spool:{catalog,identity,balance,holds:[],through:reading.observedAt}}
  }
  const spool=structuredClone(prior.spool)
  const {catalog,balance,holds}=spool
  const current=stock(prior,Date.parse(at))
  let value
  if (type==='edit') {
    exact(input,{type:0,catalog:0})
    const next=checkCatalog(input.catalog)
    ensure(!next.archived||!holds.length,'Release current reservations before archiving this spool.')
    if (balance.basis==='gross'&&next.tareMg!==catalog.tareMg) balance.stale=true
    spool.catalog=next
    value={type,catalog:next}
  } else if (type==='observe') {
    exact(input,{type:0,reading:0})
    const update=observation(input.reading,at,catalog.tareMg)
    ensure(!update.balance.observedAt||!spool.through||Date.parse(update.balance.observedAt)>=Date.parse(spool.through),
      'The new reading must include the previous observation and all recorded usage.')
    spool.balance=update.balance
    spool.through=update.reading.observedAt??spool.through
    value={type,reading:update.reading}
  } else if (type==='reserve'||type==='adjust') {
    exact(input,{type:0,holdId:0,amountMg:0})
    const holdId=reference(input.holdId),amountMg=mass(input.amountMg,true)
    const existing=holds.find(h=>h.holdId===holdId)
    ensure(type==='adjust'?existing:holds.length<holdLimit&&!existing,
      'Check the reference and existing reservations.')
    const limit=current.availableMg??current.unreservedMg
    const increase=amountMg-(existing?.amountMg??0)
    ensure(increase<0||limit!==null&&increase<=limit,'Check the current balance, uncertainty and existing reservations.')
    if (existing) Object.assign(existing,{amountMg,adjustedAt:at})
    else holds.push({holdId,amountMg,at})
    value={type,holdId,amountMg}
  } else if (type==='release') {
    exact(input,{type:0,holdId:0})
    const holdId=reference(input.holdId)
    const index=holds.findIndex(h=>h.holdId===holdId)
    ensure(index>=0,'Reservation no longer active.')
    holds.splice(index,1)
    value={type,holdId}
  } else {
    value=checkedUsage(input)
    const {holdId,amountMg,uncertaintyMg}=value
    ensure(!catalog.archived&&!current.stale,'Review the spool and record a current balance first.')
    const reserved=holds.find(h=>h.holdId===holdId)
    ensure(!holdId||reserved,'Reservation no longer active.')
    const released=Math.min(reserved?.amountMg??0,amountMg)
    if (reserved) {
      reserved.amountMg-=released
      if (!reserved.amountMg) holds.splice(holds.indexOf(reserved),1)
    }
    if (balance.remainingMg!==null) {
      ensure(amountMg<=balance.remainingMg&&amountMg-released<=current.unreservedMg,
        'Usage would exceed this balance or another reservation. Check the amount and reservations.')
      balance.remainingMg-=amountMg
      balance.uncertaintyMg=balance.uncertaintyMg===null||uncertaintyMg===null?null:
        balance.uncertaintyMg+uncertaintyMg
    }
    balance.consumedMg+=amountMg
    spool.through=balance.lastUseAt=at
  }
  return {source:'manual',value,spool}
}
