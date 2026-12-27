import {box,button,el,select,span,text} from './dom.js'
import {checkedMeasurements,clockScopes,coverages,ensure,events,kinds,limits,origins,
  parseReading,pauseStates,phases,streams,weightScopes} from './measurements.js'
import {photoEditor} from './attempt-photo.js'
import {observationTimes} from './attempt-analysis.js'

const hint=value=>span('hint',value)
const field=(label,node)=>el('label',{},label,node)
const pair=(...nodes)=>box('observationPair',...nodes)
const stack=(...nodes)=>box('observationStack',...nodes)
const section=(label,...items)=>el('details',{class:'observationSection'},el('summary',{},label),stack(...items))
const action=(label,run)=>button(label,run,{class:'secondary'})
const note=(placeholder='Unknown',maxLength=80)=>el('input',{type:'text',maxLength,placeholder,autocomplete:'off'})
const numeric=()=>el('input',{type:'text',inputMode:'decimal',maxLength:14,placeholder:'Unknown',autocomplete:'off'})
const choose=(name,initial,options)=>select(name,initial,Object.entries(options),()=>{})
const words=node=>node.value.trim()||null
const grams=node=>parseReading(node.value,'g')
const mm=node=>parseReading(node.value,'mm')
const seconds=node=>parseReading(node.value,'s')
const timestamp=()=>el('input',{type:'datetime-local',step:1})
const utc=node=>!node.value?null:node.value+(node.value.length===16?':00Z':'Z')

function repeat(label,limit,editor) {
  const rows=[]
  const list=stack()
  const add=action('Add '+label,()=>{
    if (rows.length>=limit) return
    const row=editor()
    rows.push(row)
    const remove=action('Remove '+label,()=>{
      rows.splice(rows.indexOf(row),1)
      panel.remove()
      add.disabled=false
      add.focus()
    })
    const panel=box('observationItem',row.node,remove)
    list.append(panel)
    add.disabled=rows.length===limit
    panel.querySelector('input,select,button')?.focus()
  })
  return {node:stack(list,add),read:()=>rows.map(row=>row.read())}
}

function interval() {
  const phase=choose('Event type','pause',events)
  const start=numeric(),end=numeric(),uncertainty=numeric(),comment=note('Optional description',160)
  return {node:stack(field('Event type',phase),
    pair(field('From second',start),field('To second',end)),
    field('Duration uncertainty (±s)',uncertainty),field('Event note',comment)),
    read:()=>({phase:phase.value,fromS:seconds(start),toS:seconds(end),
      uncertaintyS:seconds(uncertainty),note:words(comment)})}
}

function timeEditor() {
  const enabled=el('input',{type:'checkbox'})
  const source=choose('Time evidence','manual',origins),method=note('Clock or copied log')
  const scope=choose('Time boundary','unknown',clockScopes)
  const started=timestamp(),finished=timestamp(),duration=numeric(),uncertainty=numeric()
  const pause=choose('Pause coverage','unknown',pauseStates)
  const events=repeat('interval',limits.intervals,interval)
  const panel=stack(pair(field('Time evidence',source),field('Time method',method)),
    field('Time boundary',scope),
    hint('All dates are UTC. Use whole seconds. Enter both timestamps, elapsed time, or whichever details you know.'),
    pair(field('Started (UTC)',started),field('Finished (UTC)',finished)),
    pair(field('Elapsed (s)',duration),field('Elapsed uncertainty (±s)',uncertainty)),
    field('Pause coverage',pause),
    hint('Add pauses, an abort or observed phases as seconds since start. Include pauses in the elapsed time. Only an abort can have an unknown end.'),
    events.node)
  panel.hidden=true
  enabled.onchange=()=>{panel.hidden=!enabled.checked}
  return {node:stack(el('label',{class:'observationCheck'},enabled,'Record timing and interruptions'),panel),
    read:()=>enabled.checked?{source:source.value,method:words(method),scope:scope.value,
      started:utc(started),finished:utc(finished),durationS:seconds(duration),uncertaintyS:seconds(uncertainty),
      pauseState:pause.value,intervals:events.read()}:null}
}

function weight(spool) {
  const prefix=spool?'Spool':'Waste'
  const source=choose(prefix+' evidence','manual',origins),method=note('Scale, log or estimate basis')
  const scope=choose(prefix+' boundary','unknown',weightScopes)
  const before=numeric(),after=numeric(),gross=numeric(),tare=numeric(),resolution=numeric(),estimate=numeric(),u=numeric()
  const scale=stack(spool?pair(field('Gross before (g)',before),field('Gross after (g)',after)):field('Gross waste (g)',gross),
    pair(field(prefix+' tare (g)',tare),field(prefix+' resolution (g)',resolution)),
    hint('Enter an explicit tare, including 0 for a tared scale. Use multiples of the scale resolution. Include tare error in each bound.'))
  const guess=field(prefix+' estimate (g)',estimate)
  function draw() {
    guess.hidden=source.value!=='estimate'
    scale.hidden=!guess.hidden
  }
  source.onchange=draw
  draw()
  return {node:stack(pair(field(prefix+' evidence',source),field(prefix+' method',method)),
    field(prefix+' boundary',scope),scale,guess,field(prefix+' uncertainty per reading (±g)',u)),
    read:()=>{
      const estimated=source.value==='estimate'
      const measured=node=>estimated?null:grams(node)
      return {source:source.value,method:words(method),scope:scope.value,estimateMg:estimated?grams(estimate):null,
        tareMg:measured(tare),resolutionMg:measured(resolution),uncertaintyMg:grams(u),
        ...(spool?{beforeMg:measured(before),afterMg:measured(after)}:{grossMg:measured(gross)})}
    }}
}

function spool() {
  const label=note(),lot=note('Unknown',64),material=note('Unknown',64)
  const manual=pair(field('Spool ID or name',label),field('Lot',lot),field('Material',material))
  const linked=stack()
  let ref=null,selecting=false
  const load=action('Choose inventory spool',async()=>{
    ref=null
    selecting=load.disabled=manual.hidden=true
    clear.hidden=true
    linked.replaceChildren(hint('Reading the local inventory…'))
    try {
      const {items}=await window.listSpools()
      const available=items.filter(i=>!i.damaged)
      ensure(available.length)
      const options=available.map(({id,latest})=>{
        const {name,lot,archived}=latest.spool.catalog
        return [id,name+' · '+(lot??'Lot unknown')+' · '+id.slice(0,8)+(archived?' · archived':'')]
      })
      const summary=hint('')
      const choices=select('Inventory spool','',[['','Choose a spool'],...options],value=>{
        const item=available.find(i=>i.id===value)
        ref=item?{id:item.id,revision:item.latest.revision}:null
        const catalog=item?.latest.spool.catalog
        summary.textContent=item?'Revision #'+item.latest.sequence+' · '+(catalog.material??'Material unknown')+
          ' · '+(catalog.lot??'Lot unknown'):''
      })
      linked.replaceChildren(field('Inventory spool',choices),summary)
      choices.focus()
    } catch {linked.replaceChildren(span('caution','Inventory unavailable or empty. Enter spool details manually.'))}
    finally {load.disabled=false;clear.hidden=false}
  })
  const clear=action('Enter spool manually',()=>{
    ref=null
    selecting=manual.hidden=false
    clear.hidden=true
    linked.replaceChildren()
    label.focus()
  })
  clear.hidden=true
  const reading=weight(true),enabled=el('input',{type:'checkbox'})
  reading.node.hidden=true
  enabled.onchange=()=>{reading.node.hidden=!enabled.checked}
  return {node:stack(load,linked,clear,manual,
    el('label',{class:'observationCheck'},enabled,'Record spool weight'),reading.node),
    read:()=>{
      ensure(!selecting||ref,'Choose an inventory spool or enter it manually.')
      return {ref,name:ref?null:words(label),lot:ref?null:words(lot),material:ref?null:words(material),
        reading:enabled.checked?reading.read():null}
    }}
}

function waste() {
  const stream=choose('Waste stream','mixed',streams),reading=weight(false)
  return {node:stack(field('Waste stream',stream),reading.node),
    read:()=>({stream:stream.value,reading:reading.read()})}
}
function dimension() {
  const source=choose('Dimension evidence','manual',origins)
  const sample=note('Part or coupon ID'),feature=note('e.g. slot width'),method=note('Instrument or estimate basis')
  const measured=numeric(),target=numeric(),step=numeric(),uncertainty=numeric()
  const resolution=field('Instrument resolution (mm)',step)
  source.onchange=()=>{resolution.hidden=source.value==='estimate'}
  return {node:stack(pair(field('Dimension evidence',source),field('Dimension method',method)),
    pair(field('Sample',sample),field('Feature',feature)),pair(field('Nominal (mm)',target),field('Result (mm)',measured)),
    pair(resolution,field('Uncertainty (±mm)',uncertainty))),
    read:()=>({source:source.value,sample:words(sample),feature:words(feature),method:words(method),targetUm:mm(target),
      observedUm:mm(measured),resolutionUm:source.value==='estimate'?null:mm(step),uncertaintyUm:mm(uncertainty)})}
}

function form(outcome) {
  const kind=choose('Attempt type','',{'':'Choose a type',...kinds})
  const phase=choose('Failure phase','unknown',phases)
  const failed=field('Failure phase',phase)
  const planned=numeric(),good=numeric(),hypothesis=note('Hypothesis only',240)
  const clock=timeEditor()
  const coverage=choose('Material coverage','unknown',coverages)
  const spools=repeat('spool',limits.spools,spool)
  const discarded=repeat('waste',limits.waste,waste)
  const dimensions=repeat('dimension',limits.dimensions,dimension)
  const photo=photoEditor()
  const consent=el('input',{type:'checkbox'})
  const allow=el('label',{class:'observationCheck'},consent,'Allow consideration for local timing studies')
  const typeNote=span('caution')
  function refresh() {
    failed.hidden=outcome.value==='Completed'
    allow.hidden=!(failed.hidden&&kind.value==='physical')
    if (allow.hidden) consent.checked=false
    typeNote.textContent=kind.value==='synthetic'?'Rehearsal only. Excluded from physical comparisons and fit feedback.':''
  }
  kind.onchange=refresh
  outcome.addEventListener('change',refresh)
  refresh()
  const contents=stack(text('Structured readings'),
    hint('Missing readings remain unknown. Use the stated units, whole seconds and up to three decimals for grams and mm.'),
    pair(field('Attempt type',kind),failed),typeNote,pair(field('Planned copies',planned),field('Good parts',good)),
    clock.node,section('Material and waste',
      hint('Record spools used on this attempt. Inventory links preserve identity only. No balances or holds will change.'),
      field('Material coverage',coverage),spools.node,
      hint('Weigh separate waste streams or a single mixed bin. No waste is inferred from spool readings.'),discarded.node),
    section('Fit and dimensions',dimensions.node),photo.node,field('Possible cause',hypothesis),allow)
  function read() {
    const input={kind:kind.value,failurePhase:failed.hidden?null:phase.value,
      planned:parseReading(planned.value,'count'),good:parseReading(good.value,'count'),
      hypothesis:words(hypothesis),consent:consent.checked,clock:clock.read(),coverage:coverage.value,
      spools:spools.read(),waste:discarded.read(),dimensions:dimensions.read()}
    const checked=checkedMeasurements(input,outcome.value)
    const image=photo.read()
    return {input,photo:image,times:observationTimes({measurement:checked,outcome:outcome.value})}
  }
  return {contents,read,focus:()=>kind.focus(),dispose:()=>outcome.removeEventListener('change',refresh)}
}

export function measurementEditor(outcome,attach) {
  const node=stack()
  const message=el('div',{role:'alert',class:'caution',tabIndex:-1})
  let editor
  function read() {
    if (!editor) return undefined
    try {
      const {input,photo,times}=editor.read()
      const seconds=n=>n===null?'unknown':n+' s'
      message.textContent='Checked entries · Elapsed '+seconds(times.elapsedS)+' · Active '+seconds(times.activeS)+
        '. Save to compare with the original forecast.'
      return {input,photo}
    } catch(e) {message.textContent=e.message;message.focus();return null}
  }
  const start=action(attach?'Attach measurements':'Add measurements',()=>{
    editor=form(outcome)
    message.textContent=''
    const cancel=action('Discard readings',()=>{
      editor.dispose()
      editor=undefined
      node.replaceChildren(start)
      start.focus()
    })
    const check=action('Check readings',()=>{read();message.focus()})
    const save=attach?button('Save readings',event=>{
      if (!event.isTrusted) return
      const data=read()
      if (data) attach(data)
    },{class:'primary'}):null
    node.replaceChildren(box('observationPanel',editor.contents,message,pair(cancel,check),save))
    editor.focus()
  })
  node.append(start)
  return {node,read}
}
