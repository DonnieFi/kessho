// Receipt viewer only. Blood owns all quantities, denominators and comparisons.
import { $,box,button,dialog,el,glyph,letter,mono,select,span,text } from './dom.js'
import { openFrontier,sourceLines } from './frontier.js'
import { checkedStudy,controls,factors,outputs,settings,tradeoffs } from './scenario-plan.js'

const cache=new WeakMap()
const hint=(...children)=>box('hint',...children)
const label=(name,node)=>el('label',{},name,node)
const side=i=>i?'b':'a'
const options=(name,choice,values,change=()=>{})=>select(name,choice,Object.entries(values),change)
const check=(name,required)=>el('input',{type:'checkbox','aria-label':name,required})
const numeric=(name,value,min,max,required=false)=>el('input',{type:'number',inputMode:'numeric',
  'aria-label':name,min,max,step:1,value:value??'',required,placeholder:required?'Count':'Unknown'})
const value=node=>node.value===''?null:node.valueAsNumber
const status=()=>box('scenarioStatus',el('span',{role:'status','aria-live':'polite'}))
function show(title,body,focus) {
  const popup=dialog(title,body)
  popup.scrollTop=0
  focus.focus({preventScroll:true})
}
function heading(s,i) {
  const j=s.report.jobs[i]
  const source=s.pinnedSide===i?'selected':s.inputs[i].link?'linked':'imported'
  return box('between',text('Plate '+letter(i)+' · '+j.state+' · '+source),mono(j.sha256.slice(0,12)))
}
function plate(s,i,old) {
  const name=letter(i)
  const copies=numeric('Planned units '+name,old?.copies,1,10000,true)
  const good=numeric('Assumed good '+name,old?.good,0,old?.copies??10000)
  const labour=numeric('Labour minutes '+name,old?.labour_min,0,100000)
  copies.oninput=()=>{good.max=copies.value||10000}
  const field=box('')
  let setting
  function change(key,from) {
    setting=options('Setting '+name,from??(key==='batch'?'copies':''),{'':'Choose a setting',...settings[key]})
    setting.required=true
    field.hidden=key==='batch'
    field.replaceChildren(label('Setting',setting))
  }
  return {node:box('scenarioSide',heading(s,i),field,box('scenarioCounts',label('Planned units',copies),
    label('Assumed good',good),label('Labour (min)',labour))),change,
    read:()=>({copies:value(copies),good:value(good),labour_min:value(labour),setting:setting.value})}
}

function edit(s,previous) {
  const {token,report}=s
  const old=previous?.plan
  const sides=[0,1].map(i=>plate(s,i,old?.[side(i)]))
  const hintText=hint()
  const compatible=check('Confirm compatible materials',false)
  const approval=check('Confirm both plates',true)
  const caution=el('label',{class:'scenarioCheck'},compatible,
    'I checked that the materials are compatible and reviewed visible bleed and support separation.')
  const result=status()
  const output=options('Output equivalence',old?.output??'unknown',outputs)
  const review=options('Control review',old?.controls??'unknown',controls)
  const factor=options('Changed factor',old?.factor??'batch',factors,key=>{
    update(key)
    review.value='unknown'
    output.value='unknown'
    compatible.checked=false
  })
  function update(key,from) {
    hintText.textContent=tradeoffs[key]
    sides.forEach((p,i)=>p.change(key,from?.[side(i)].setting))
    caution.hidden=key!=='flush'
  }
  update(factor.value,old)
  const submit=el('button',{class:'primary',type:'submit'},'Review study')
  const cancel=button('Cancel',()=>previous?view(s,previous):$('dialog').close(),{class:'secondary'})
  const form=el('form',{class:'scenarioBody',onsubmit:run},
    hint('Use two existing exports. Check model, scale, printer, profiles, materials and placement. This study cannot slice, edit or send a job.'),
    box('scenarioQuestion',label('Changed factor',factor),hintText),
    hint('Count complete units on each plate, including every piece for assembly. Assume a good count or leave it blank. Enter total hands-on minutes per plate.'),
    box('scenarioPair',sides.map(p=>p.node)),
    box('scenarioPair',label('Output equivalence',output),label('Control review',review)),
    caution,
    el('label',{class:'scenarioCheck'},approval,'I checked the counts and settings against both plates.'),
    result,box('scenarioActions',cancel,submit))
  form.addEventListener('input',e=>{if(e.target!==approval) approval.checked=false})
  show('Scenario study',form,factor)
  async function run(event) {
    event.preventDefault()
    if (submit.disabled||!approval.checked||token!==s.token) return
    let plan
    try {
      plan=checkedStudy({factor:factor.value,output:output.value,controls:review.value,
        compatible_flush:factor.value==='flush'&&compatible.checked,a:sides[0].read(),b:sides[1].read()})
    } catch {result.firstChild.textContent='Check each setting, count and whole minute value.';return}
    for (const node of form.elements) node.disabled=true
    result.firstChild.textContent='Checking the two original exports…'
    try {
      const {record,sha256}=await window.compareScenarios({token,plan})
      if (token!==s.token||report!==s.report) return
      if (record.report.jobs.some((j,i)=>j.sha256!==report.jobs[i].sha256)) throw Error()
      const study={record,sha256,plan,mode:'per_good'}
      cache.set(report,study)
      if (form.isConnected&&$('dialog').open) view(s,study)
    } catch {
      for (const node of form.elements) node.disabled=false
      result.firstChild.textContent='Could not verify this pair. Reopen both original exports and try again.'
    }
  }
}

const names={
  declared_s:'Declared time',declared_g:'Declared mass',priced:'Estimated cost',labour_min:'Labour',
  changes:'Tool changes',request_mm:'Requested length',advance_mm:'Filament advance',
  tower_mm:'Tower advance',estimated_g:'Estimated mass'
}
const lines={declared_s:'time_line',declared_g:'mass_line',changes:'change_line',request_mm:'request_line',
  advance_mm:'advance_line',tower_mm:'tower_line'}
function formatted(v,unit,signed=false) {
  if (v==null) return 'Unknown'
  const n=Math.abs(v)
  // Match the native half-up rule at the middle of a micro-unit.
  const number=n>0&&n<.000001?n.toExponential(3):String(Math.floor(n*1e6+.5)/1e6)
  return (v<0?'−':signed&&v>0?'+':'')+number+(unit?' '+unit:'')
}
function link(s,i,line,name,value) {
  if (!line) return value
  return button('See '+letter(i)+' '+name+' line '+line,()=>s.source(i,line),
    {class:'scenarioLine'},value,mono('L'+line))
}
function ledger(s,report,mode) {
  const row=m=>{
    const v=m[mode]
    const unit=i=>m.key==='priced'?report.jobs[i].currency:m.unit==='changes'?'':m.unit
    return el('tr',{'data-study':m.key},el('th',{scope:'row'},names[m.key],span('hint',m.basis)),
      report.jobs.map((j,i)=>el('td',{},link(s,i,j[lines[m.key]],names[m.key],formatted(v[side(i)],unit(i))))),
      el('td',{},v.delta===null&&mode==='per_good'&&report.limits.length?'Withheld':formatted(v.delta,unit(0),true)))
  }
  return el('table',{class:'scenarioLedger','aria-label':mode==='plate'?'Whole plates':'Per assumed good unit'},
    el('thead',{},el('tr',{},['Measure','Plate A','Plate B','B − A'].map(v=>el('th',{scope:'col'},v)))),
    el('tbody',{},Object.keys(names).map(key=>row(report.metrics.find(m=>m.key===key)))))
}

function evidence(s,j,i,attachment) {
  const field=(label,line,shown)=>box('between',span('hint',label),link(s,i,line,label,shown))
  const flag=(label,f)=>field(label,f.line,f.enabled==null?'Unknown':f.enabled?'On':'Off')
  return box('scenarioSide',heading(s,i),
    mono(j.sha256),
    text((j.slicer||'Unknown slicer')+' · '+(j.printer||'Unknown printer')+' · '+j.state),
    hint(j.findings+' findings · '+j.suppressed+' suppressed · time scope '+j.time_scope),
    field('Tower interpretation',0,j.tower_basis),
    field('Support advance',j.support_line,formatted(j.support_advance_mm,'mm')),
    field('Mixed model layers',j.mixed_line,(j.mixed_layers??'Unknown')+' / '+(j.layers||'Unknown')),
    flag('Flush into infill',j.flush_into_infill),flag('Flush into supports',j.flush_into_support),
    flag('Flush into objects',j.flush_into_objects),
    field('Marked in model or supports',j.marked_line,formatted(j.marked_model_support_flush_mm,'mm')),
    text('Price basis · '+(j.pricing||'Unknown')),
    j.rates.map(t=>box('scenarioRate',hint('T'+t.tool+' · '+formatted(t.rate_per_kg,t.currency+'/kg')),
      field('Diameter',t.diameter_line,formatted(t.diameter_mm,'mm')),
      field('Density',t.density_line,formatted(t.density_g_cm3,'g/cm³')))),
    attachment?hint('Linked '+attachment.target+' · '+attachment.version+' · source '+attachment.sourceSha256.slice(0,12)
      +' · posed '+attachment.posedSha256.slice(0,12)):hint('Imported export · no linked Studio transfer.'))
}

function pinnedView(pair,side,option,back) {
  const {record}=pair
  const state={report:record.report,inputs:record.evidence.sides.map(link=>({link})),pinnedSide:side,
    source:(i,line)=>sourceLines(pair,i,line,()=>pinnedView(pair,side,option,back))}
  view(state,{...pair,mode:'per_good'},{option,back})
}

function view(s,study,pinned) {
  const {token}=s
  const {record,sha256}=study
  const {report,evidence:attached}=record
  const {plan,limits}=report
  const result=status()
  const table=box('')
  const per=button('Per assumed good unit',()=>switchMode('per_good'))
  const plate=button('Whole plate',()=>switchMode('plate'))
  function switchMode(mode) {
    study.mode=mode
    per.setAttribute('aria-pressed',mode==='per_good')
    plate.setAttribute('aria-pressed',mode==='plate')
    table.replaceChildren(ledger(s,report,mode))
  }
  switchMode(study.mode)
  const revise=button('Change assumptions',()=>edit(s,study),{class:'secondary'})
  const save=button('Save study',async()=>{
    save.disabled=true
    try {
      const receipt=await window.saveScenario({token,sha256})
      if (receipt.sha256!==sha256) throw Error()
      study.saved=receipt.name
      result.firstChild.textContent='Saved locally · '+receipt.name
    } catch {
      save.disabled=false
      result.firstChild.textContent='Review this pair again before saving.'
    }
  },{class:'primary',disabled:!!study.saved})
  if(study.saved) result.firstChild.textContent='Saved locally · '+study.saved
  const pin=button('Pin for trade-offs',()=>openFrontier({token,sha256},pinnedView,()=>view(s,study)),
    {class:'secondary',title:'Keep this study and both original exports in memory until removed or this window closes.'})
  const panel=box('scenarioBody',
    pinned?box('scenarioActions',button('Back to trade-offs',pinned.back,{class:'secondary'}),
      hint('Option '+pinned.option+' · pinned plate '+letter(s.pinnedSide)+' · read only')):
      box('scenarioActions',revise,save,pin,button('Close study',()=>$('dialog').close(),{class:'secondary'})),
    result,
    box('scenarioPair',[0,1].map(i=>{
      const p=plan[side(i)]
      return box('scenarioSide',heading(s,i),plan.factor==='batch'?null:text(settings[plan.factor][p.setting]),
        hint(p.copies+' planned · '+(p.good??'Unknown')+' assumed good · Labour '+formatted(p.labour_min,'min')))
    })),
    box('scenarioCaveat',text(outputs[plan.output]+' · '+controls[plan.controls]),
      limits.length?el('ul',{},[...attached.notes,...limits].map(v=>el('li',{},v))):null,
      hint(tradeoffs[plan.factor]),
      hint('Yield and quality are unobserved. Labour is unpriced. Hidden purge, physical waste and actual cost are unknown.')),
    box('scenarioModes',per,plate),table,
    hint('Blank or zero good counts have no unit result. Unknown differences lack a shared basis or evidence. Select a line to inspect the original.'),
    hint('The estimated price covers resolved filament advance only. Tower and marked material are subsets. Keep requested L and declared totals separate.'),
    !report.jobs.every(j=>j.pricing==='explicit-advance-only')?hint('Use Edit assumptions in Compare to set the filament rate. Missing evidence can still prevent pricing.'):null,
    el('details',{},el('summary',{},'Evidence, flush settings and receipt identity'),
      hint(report.scope+' A written flush setting alone cannot show how much material was reused.'),
      box('scenarioPair',report.jobs.map((j,i)=>evidence(s,j,i,attached.sides[i]))),
      hint('Tower policy · '+report.tower_policy+' · Process details '+(report.process_details?'on':'off')),
      hint('Requested rates · '+(report.requested_rates.map(t=>'T'+t.tool+' '+formatted(t.per_kg,t.currency+'/kg')).join(' · ')||'None')),
      plan.factor==='flush'?hint('Compatibility confirmed by operator · '+(plan.compatible_flush?'Yes':'No')):null,
      hint('Different declarations · '+(report.different.join(', ')||'None found')),
      hint('Missing or ambiguous declarations · '+(report.missing.join(', ')||'None found')),
      hint('Original receipt SHA-256'),mono(record.receiptSha256),hint('Study SHA-256'),mono(sha256)))
  show('Scenario study · '+factors[plan.factor],panel,study.mode==='plate'?plate:per)
}
export function scenarioButton(s) {
  if (!s.token||s.report.jobs.some(j=>j.state==='invalid')) return null
  function open() {
    if (s.playing) s.play()
    s.tape?.pause()
    const previous=cache.get(s.report)
    if (previous) view(s,previous)
    else edit(s)
  }
  return box('scenarioLaunch',button('Scenario study',open,{class:'secondary scenarioOpen'},glyph('branch',15),'Scenario study'),
    button('Trade-offs',()=>{
      if (s.playing) s.play()
      s.tape?.pause()
      void openFrontier(null,pinnedView,open)
    },{class:'secondary scenarioOpen'}))
}
