import {box,el,select,span,text} from './dom.js'
import {emptyCatalog,evidence,grams,noObservation,placements,reviewDays,stock} from './stock.js'

const label=(title,control)=>el('label',{},title,control)
const grid=(...children)=>box('spoolGrid',...children)
const note=message=>span('hint',message)
const entry=(title,value,maxLength,placeholder='Unknown')=>el('input',{
  type:'text','aria-label':title,maxLength,placeholder,value:value??'',autocomplete:'off'})
const number=(title,value=null,max=100000)=>el('input',{type:'number','aria-label':title,
  value:value??'',min:0,max,step:.001,placeholder:'Unknown'})
const inGrams=(title,value)=>number(title,value==null?null:value/1000)
const choose=(title,value,choices,unknown=false)=>select(title,value??'',
  [...(unknown?[['','Unknown']]:[]),...Object.entries(choices)],()=>{})
const check=(title,checked)=>label(title,el('input',{type:'checkbox',checked,'aria-label':title}))
const group=(title,...children)=>el('details',{},el('summary',{},title),...children)
const words=node=>node.value.trim()||null
const quantity=node=>node.value===''?null:node.valueAsNumber
function mg(node) {
  const g=quantity(node)
  if (g===null) return null
  const n=Math.round(g*1000)
  if (n/1000!==g) throw Error('Use grams with at most three decimal places.')
  return n
}

function measurement(tare,replace=false) {
  const basis=choose('Balance source','unknown',evidence)
  if (replace) {
    basis.prepend(el('option',{value:'',disabled:true},'Choose an observation'))
    basis.value=''
    basis.required=true
  }
  const amount=number('Scale or net reading (g)')
  const uncertainty=number('Uncertainty (± g)')
  const date=el('input',{type:'datetime-local','aria-label':'Observed at',step:1})
  const stale=check('Mark stale',false)
  const source=entry('Observation note',null,96,'e.g. Bench scale')
  const preview=span('hint')
  const massLabel=label('Reading (g)',amount)
  const body=box('spoolReading',grid(massLabel,label('Uncertainty (± g)',uncertainty)),preview,
    grid(label('Observed at · local time',date),label('Observation note',source)),
    note('Leave the date blank for now. Stock needs a fresh check after '+reviewDays+' days. Enter total uncertainty including tare, or leave it unknown.'),
    stale)
  function update() {
    body.hidden=!basis.value||basis.value==='unknown'
    for (const node of body.querySelectorAll('input')) node.disabled=body.hidden
    amount.required=!body.hidden
    const gross=basis.value==='gross',empty=tare()
    massLabel.firstChild.data=gross?'Scale reading incl. spool (g)':'Net remaining (g)'
    const n=quantity(amount)
    preview.textContent=!gross?'Enter filament only. Keep the empty spool out of this reading.':
      empty===null?'A scale reading needs the empty tare. Enter it in Spool details.':
      'Tare '+empty+' g'+(n===null?'':n<empty?' · Check the scale reading.':' · Net '+grams(Math.round((n-empty)*1000)))
  }
  basis.onchange=amount.oninput=update
  update()
  return {fields:[label('Balance source',basis),body],update,read:()=>basis.value==='unknown'?noObservation():{
    basis:basis.value,amountMg:mg(amount),uncertaintyMg:mg(uncertainty),
    observedAt:date.value?new Date(date.value).toISOString():null,stale:stale.querySelector('input').checked,
    source:words(source)}}
}

function catalog(record) {
  const v=record?.spool.catalog??emptyCatalog()
  const titles={name:'Spool name',material:'Material',colour:'Colour',hex:'Colour hex',lot:'Lot',
    manufacturer:'Manufacturer',source:'Purchase source',location:'Storage location',
    price:'Price per spool',currency:'Currency'}
  const fields={}
  const row=key=>{
    const node=entry(titles[key],v[key],({name:80,hex:9,manufacturer:80,source:96,location:96,price:14,currency:3})[key]??64,
      ({name:'e.g. Glacier blue',hex:'#82D4FF',currency:'e.g. CAD'})[key])
    fields[key]=node
    node.required=key==='name'
    return label(titles[key],node)
  }
  const weight=inGrams('Initial net (g)',v.initialMg),tare=inGrams('Empty tare (g)',v.tareMg)
  const diameter=number('Diameter (mm)',v.diameterMm,10),density=number('Density (g/cm³)',v.densityGcm3,50)
  const placement=choose('Placement',v.placement,placements,true)
  const archived=check('Archived',v.archived)
  const identity=record?.spool.identity
  const library=entry('Library alias',identity?.library,32,'e.g. bench')
  const spoolId=number('Spoolman ID',identity?.spoolId,Number.MAX_SAFE_INTEGER)
  spoolId.min=spoolId.step=1
  const reading=measurement(()=>quantity(tare))
  tare.oninput=reading.update
  const content=[
    note('Keep one record per physical spool. Blank fields stay unknown. Keep credentials and addresses out of this library.'),
    grid(row('name'),row('lot'),row('material'),row('colour'),label('Placement',placement),row('location')),
    group('Spool details',grid(label('Initial net (g)',weight),label('Empty tare (g)',tare),
      row('manufacturer'),row('hex'),label('Diameter (mm)',diameter),label('Density (g/cm³)',density),
      row('source'),row('price'),row('currency')),
      record?archived:null,
      record?.spool.balance.basis==='gross'?note('Changing tare marks the existing balance stale. Record a fresh reading afterwards.'):null,
      note('Placement describes the spool. An assignment to a particular printer or position needs a separate check.')),
    record?null:group('Optional Spoolman identity',grid(label('Library alias',library),label('Spoolman ID',spoolId)),
      note('Both fields identify one spool in one library and stay fixed. Use a local nickname, without an address.')),
    ...(record?[]:reading.fields)]
  function read() {
    const catalog={...Object.fromEntries(Object.entries(fields).map(([key,node])=>[key,words(node)])),
      placement:words(placement),initialMg:mg(weight),tareMg:mg(tare),diameterMm:quantity(diameter),
      densityGcm3:quantity(density),archived:archived.querySelector('input').checked}
    if (record) return {type:'edit',catalog}
    const identity=words(library)||words(spoolId)?{library:words(library),spoolId:quantity(spoolId),
      filamentId:null,sha256:null,row:null}:null
    return {type:'create',catalog,identity,reading:reading.read()}
  }
  return {title:record?'Edit spool':'Add spool',submit:record?'Save changes':'Save spool',content,read}
}

export function spoolForm(type,record,holdId) {
  if (type==='catalog') return catalog(record)
  const {remainingMg,unreservedMg,availableMg}=stock(record)
  const {catalog:v,holds}=record.spool
  if (type==='observe') {
    const reading=measurement(()=>v.tareMg===null?null:v.tareMg/1000,true)
    return {title:'Record balance',submit:'Save balance',content:[
      note('Enter what remains after all recorded usage. This replaces the current balance. Reservations stay active and history keeps earlier readings.'),
      text('Prior balance · '+grams(remainingMg)),...reading.fields],
      read:()=>({type:'observe',reading:reading.read()})}
  }
  if (type==='release') {
    const matching=holds.find(hold=>hold.holdId===holdId)
    return {title:'Release reservation',submit:'Confirm release',
      content:[text(holdId+' · '+grams(matching.amountMg)),note('Release the remaining hold. The stock balance will stay the same.')],
      read:()=>({type:'release',holdId})}
  }
  if (type==='adjust') {
    const matching=holds.find(hold=>hold.holdId===holdId)
    const amount=inGrams('New reservation (g)',matching.amountMg)
    amount.min=.001
    amount.required=true
    return {title:'Adjust reservation',submit:'Save reservation',content:[
      text(holdId+' · Currently held '+grams(matching.amountMg)),label('New reservation (g)',amount),
      note('Enter the new total amount for this hold. The stock balance will stay the same.')],
      read:()=>({type:'adjust',holdId,amountMg:mg(amount)})}
  }
  const reserve=type==='reserve'
  const field=reserve?'Reservation reference':'Usage reference'
  const ref=entry(field,null,96,reserve?'e.g. bracket-21':'e.g. attempt-21-blue')
  const amount=number(reserve?'Reserve (g)':'Used (g)')
  ref.required=amount.required=true
  amount.min=.001
  const footnote=note('References accept letters, digits, dots, dashes, underscores and colons.')
  if (reserve) {
    return {title:'Reserve stock',submit:'Confirm reservation',content:[
      text('Reservation limit · '+grams(availableMg??unreservedMg)),
      availableMg===null?span('caution','Uncertainty unknown. This is a tentative hold against the reported mass.'):
        note('The limit accounts for the entered uncertainty and existing reservations.'),
      grid(label(field,ref),label('Reserve (g)',amount)),footnote,
      note('Reserving sets material aside. Only a separate usage entry reduces the balance.')],
      read:()=>({type:'reserve',holdId:words(ref),amountMg:mg(amount)})}
  }
  const hold=select('Apply to reservation','',[['','Unreserved stock'],...holds.map(h=>[h.holdId,h.holdId+' · '+grams(h.amountMg)])],()=>{})
  const method=choose('Usage evidence','estimated',{weighed:'Weighed',estimated:'Estimated'})
  const uncertainty=number('Usage uncertainty (± g)')
  const source=entry('Usage note',null,96,'e.g. Bench scale')
  const after=span('hint')
  amount.oninput=()=>{
    const value=quantity(amount)
    after.textContent=remainingMg===null?'The balance will stay unknown. Usage will still be recorded.':
      value===null?'Current balance · '+grams(remainingMg):'Estimated after use · '+grams(remainingMg-Math.round(value*1000))
  }
  amount.oninput()
  return {title:'Record usage',submit:'Confirm deduction',content:[
    note('Use one unique reference per spool deduction across this library. Reuse the same reference when retrying. Check earlier entries to avoid counting a print twice.'),
    grid(label(field,ref),label('Used (g)',amount)),footnote,
    grid(label('Usage evidence',method),label('Usage uncertainty (± g)',uncertainty)),
    label('Usage note',source),label('Apply to reservation',hold),
    note('Applied grams reduce that hold first. Any unused portion stays reserved. Additional grams use unreserved stock.'),after],
    read:()=>({type:'consume',eventId:words(ref),amountMg:mg(amount),holdId:words(hold),evidence:method.value,
      uncertaintyMg:mg(uncertainty),source:words(source)})}
}
