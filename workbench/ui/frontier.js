// User interface for one bounded window of pinned studies. This code only
// presents Blood's ordering, component costs and reasons for abstention.
import {$,box,button,dialog,el,letter,mono,select,span,text} from './dom.js'
import {factors,settings} from './scenario-plan.js'
import {appearances,bindSide,defaultAppraisal,defaultObjectives,frontierQuery,optionName,priorities,variants} from './frontier-plan.js'

const axes={time:'Time',material:'Material',cost:'Cost',removal:'Support removal'}
const hint=(...items)=>box('hint',...items)
const action=(name,click,disabled=false)=>button(name,click,{class:'secondary',disabled})
const field=(name,node)=>el('label',{},name,node)
const check=(name,checked)=>el('input',{type:'checkbox',checked,'aria-label':name})
const amount=(name,value,step='0.000001')=>el('input',{type:'number',step,min:0,max:100000,
  value:value??'',placeholder:'Unknown','aria-label':name})
const read=node=>node.value===''?null:node.valueAsNumber
// Match Blood's round-half-up display precision even at half a micro-unit.
const measure=(n,unit='')=>n===null?'Unknown':Math.floor(n*1e6+.5)/1e6+(unit?' '+unit:'')
const choices=(name,current,values,fn=()=>{})=>select(name,current,Object.entries(values),fn)
const key=source=>source.study+'-'+source.side
const labels=list=>list.map(k=>axes[k]).join(', ')||'None'
const status=(message='')=>el('div',{class:'frontierStatus',role:'status','aria-live':'polite'},message)
const prefs={objectives:defaultObjectives(),reviews:new Map(),anchor:null}
const assessment=source=>prefs.reviews.get(key(source))??defaultAppraisal()

function show(title,content,focus) {
  const popup=dialog(title,content)
  popup.scrollTop=0
  focus?.focus({preventScroll:true})
}
const current=node=>node.isConnected&&$('dialog').open
function message(error) {
  return error.message.includes('64 MiB')?'Remove a study first. This window can retain 64 MiB of unique exports.':
    error.message.includes('Seven studies')?'Remove a study first. Up to seven exact pairs fit in a window.':
      'This review is unavailable. Reopen the source study and check your assumptions.'
}
function adopt(entries) {
  const ids=new Set(entries.map(e=>e.sha256))
  for (const id of prefs.reviews.keys()) if(!ids.has(id.slice(0,64))) prefs.reviews.delete(id)
  if (!ids.has(prefs.anchor)) prefs.anchor=entries[0]?.sha256??null
  if (!entries.length) prefs.objectives=defaultObjectives()
  const anchor=entries.find(e=>e.sha256===prefs.anchor)
  return anchor?[anchor,...entries.filter(e=>e!==anchor)]:[]
}
function request(studies,objectives=prefs.objectives,reviews=prefs.reviews) {
  return {studies:studies.map(s=>s.sha256),settings:objectives,
    assumptions:variants(studies).map(v=>({...v,...(reviews.get(key(v))??defaultAppraisal())}))}
}
function describe(source,i) {
  const {plan}=source.record.report
  const side=i?plan.b:plan.a
  return (plan.factor==='batch'?factors.batch:settings[plan.factor][side.setting])+
    ' · '+side.copies+' planned · '+(side.good??'Unknown')+' assumed good'
}

export async function openFrontier(pin,sourceStudy,back) {
  const note=status('Opening pinned studies…')
  show('Trade-offs',box('frontierBody',note))
  try {
    const entries=pin?await window.pinStudy(pin):await window.pinnedStudies()
    if (!current(note)) return
    const state={studies:adopt(entries),sourceStudy,back}
    await refresh(state)
  } catch (error) {
    if (current(note)) show('Trade-offs',box('frontierBody',hint(message(error)),action('Back to study',back)))
  }
}
async function refresh(state) {
  if (!state.studies.length) {
    const review=action('Review current pair',state.back)
    show('Trade-offs',box('frontierBody',text('Pin a reviewed pair to start.'),
      hint('Open Scenario study, review your assumptions and choose Pin for trade-offs. To add alternatives, keep the same A export with the same planned units and assumed yield. Only explicitly pinned studies stay in memory until removed or this window closes.'),review),review)
    return
  }
  const note=status('Comparing pinned studies…')
  show('Trade-offs',box('frontierBody',note))
  try {
    const {result,sha256}=await window.compareFrontier(request(state.studies))
    if (!current(note)) return
    state.current={result,sha256}
    render(state)
  } catch (error) {
    if (current(note)) show('Trade-offs',box('frontierBody',hint(message(error)),
      action('Manage studies',()=>manage(state)),action('Back to study',state.back)))
  }
}
function openSource(state,row) {
  state.sourceStudy(state.studies[row.study],row.side,optionName(row.index),()=>render(state))
}

function table(state,result) {
  const head=(name,k)=>el('th',{scope:'col',class:k===result.settings.priority?'priority':''},name)
  const cell=(v,k)=>el('td',{class:result.axes.includes(k)?'':'absent'},measure(v))
  return el('table',{class:'frontierTable','aria-label':'Per assumed good unit'},
    el('thead',{},el('tr',{},head('Option · open study'),head('Time (s)','time'),head('Mass (g)','material'),
      head('Cost (CAD)','cost'),head('Removal (min)','removal'),head('Standing'))),
    el('tbody',{},result.rows.map(r=>{
      const name=optionName(r.index)
      const paired=state.studies[r.study]
      const place=r.excluded.length?'Excluded':r.disputed_by.length?'Disputed':r.frontier?'On frontier':
        r.dominated_by.length?'Dominated by '+r.dominated_by.map(optionName).join(', '):'Unranked'
      const review=button('Open study for '+name,()=>openSource(state,r),{class:'frontierLink'},
        text(name+' · '+r.sha256.slice(0,10)),span('hint',describe(paired,r.side)))
      return el('tr',{'data-option':name,class:result.choice===r.index?'recommended':''},
        el('th',{scope:'row'},review),cell(r.time_s,'time'),cell(r.material_g,'material'),
        cell(r.cost_cad,'cost'),cell(r.removal_min,'removal'),
        el('td',{},r.rank===null?null:text('Rank '+r.rank),span('hint',place)))
    })))
}

function disputes(state,result) {
  const groups=new Map()
  for (const row of result.rows) {
    if (!row.disputed_by.length) continue
    const {plan}=state.studies[row.study].record.report
    const details=groups.get(plan.factor)??[]
    details.push(optionName(row.index)+' records A as '+settings[plan.factor][plan.a.setting])
    groups.set(plan.factor,details)
  }
  if (!groups.size) return null
  return box('frontierReasons',
    Array.from(groups,([factor,details])=>hint(text('Disputed reference · '+factors[factor]+' · '),details.join('. ')+'.')),
    hint('Open the disputed rows to compare the source studies. In Conditions and costs, set aside the studies with the wrong setting for A.'))
}

function breakdown(state,result) {
  const {settings:o}=result
  return el('details',{},el('summary',{},'Cost components and evidence'),
    hint('CAD per assumed good unit. Material covers priced explicit advance. Machine rate excludes electricity. Labour, purge outside explicit E and actual consumption remain unpriced.'),
    hint('Machine '+(o.machine_cad_h===null?'off':measure(o.machine_cad_h,'CAD/h'))+
      ' · Energy '+(o.power_w===null?'off':measure(o.power_w,'W')+' at '+measure(o.electricity_cad_kwh,'CAD/kWh'))),
    result.rows.map(r=>{
      const a=result.assumptions[r.index]
      const source=state.studies[r.study]
      const job=source.record.report.jobs[r.side]
      return box('frontierNote',text(optionName(r.index)+' · '+job.state+' · '+job.time_scope+' · '+job.findings+' findings · '+job.suppressed+' suppressed'),
        hint('Filament '+measure(r.filament_cad,'CAD')+' · Machine '+(o.machine_cad_h===null?'Off':measure(r.machine_cad,'CAD'))+
          ' · Energy '+(o.power_w===null?'Off':measure(r.energy_kwh,'kWh')+' · '+measure(r.energy_cad,'CAD'))),
        hint('Appearance · '+appearances[a.appearance]+' · Removal '+measure(a.removal_min,'min per plate')+
          ' · Support advance '+measure(job.support_advance_mm,'mm per plate')),
        hint('Study '+source.sha256.slice(0,12)+' · Plate '+letter(r.side)+' · '+factors[source.record.report.plan.factor]),
        mono(r.sha256))
    }))
}
function render(state) {
  const {result,sha256}=state.current
  const chosen=result.choice===null?null:result.rows[result.choice]
  const priority=choices('Priority',result.settings.priority,priorities,value=>{
    prefs.objectives={...prefs.objectives,priority:value}
    void refresh(state)
  })
  const note=status(state.current.saved?'Saved locally · '+state.current.saved:'')
  const save=action('Save comparison',async()=>{
    save.disabled=true
    try {
      const saved=await window.saveFrontier({sha256})
      if (sha256!==saved.sha256||sha256!==state.current.sha256) return
      state.current.saved=saved.name
      note.textContent='Saved locally · '+saved.name
    } catch {
      save.disabled=false
      note.textContent='Reopen the comparison before saving.'
    }
  },!!state.current.saved)
  const grouped=new Map()
  const lower=[]
  for (const r of result.rows) {
    if (r.lower_on.length) lower.push('Option '+optionName(r.index)+' is lower on '+labels(r.lower_on)+'.')
    const source=state.studies[r.study].record.report
    const issues=r.excluded.length?r.excluded:r.gaps
    for (const reason of [...issues,...(source.jobs[r.side].state==='partial'?['Partial export. Review its findings.']:[])]) {
      const ids=grouped.get(reason)??[]
      ids.push(optionName(r.index))
      grouped.set(reason,ids)
    }
  }
  const reasons=Array.from(grouped,([reason,ids])=>hint(text(ids.join(', ')+' · '),reason))
  const o=result.settings
  const assumptions=['Explicit filament cost']
  if (o.machine_cad_h!==null) assumptions.push(measure(o.machine_cad_h,'CAD/h'))
  if (o.power_w!==null) assumptions.push(measure(o.power_w,'W')+' at '+measure(o.electricity_cad_kwh,'CAD/kWh'))
  if (o.require_appearance) assumptions.push('Appearance review required')
  const shared=box('frontierScope',hint('Compared · '+labels(result.axes)),
    result.unavailable.length?hint('Outside ranking · '+labels(result.unavailable)):null)
  const panel=box('frontierBody',
    box('frontierActions',field('Priority',priority),action('Conditions and costs',()=>conditions(state)),
      action('Manage studies',()=>manage(state)),save),
    note,
    box('frontierVerdict'+(chosen?' picked':''),
      chosen?box('between',text('Option '+optionName(chosen.index)+' · '+priorities[result.settings.priority]),
        action('Open recommended study',()=>openSource(state,chosen))):text(result.reason),
      chosen?hint(result.reason+' '+lower.join(' ')):null,
      shared,hint(assumptions.join(' · '))),
    box('eyebrow','Per assumed good unit'),
    table(state,result),
    disputes(state,result),
    reasons.length?box('frontierReasons',reasons):null,
    hint('A is the reference. An option is on the frontier if no eligible alternative is at least as good on every shared measure and better on one. A missing value removes that measure from ranking. Values are rounded to six decimal places for ranking and display.'),
    hint(result.scope+' Set aside any option in Conditions and costs.'),breakdown(state,result),
    hint('To add a variant, review another pair with the same reference A and pin it here. This collection is temporary.'),
    box('frontierActions',action('Back to current study',state.back),action('Close trade-offs',()=>$('dialog').close())))
  show('Trade-offs · '+result.rows.length+' options',panel,priority)
}

function conditions(state) {
  const {objectives}=prefs
  const require=check('Require reviewed appearance',objectives.require_appearance)
  const machine=amount('Machine CAD per hour',objectives.machine_cad_h)
  const watts=amount('Average power in watts',objectives.power_w)
  watts.min='0.000001'
  const tariff=amount('Electricity CAD per kWh',objectives.electricity_cad_kwh)
  const note=status()
  const inputs=variants(state.studies).map((source,i)=>{
    const review=assessment(source),name=optionName(i)
    const appearance=choices('Appearance '+name,review.appearance,appearances)
    const time=amount('Removal minutes '+name,review.removal_min,1)
    const omit=check('Set aside '+name,review.omit)
    const paired=state.studies.find(p=>p.sha256===source.study)
    const job=paired.record.report.jobs[source.side]
    return {source,appearance,time,omit,node:box('frontierReview',
      box('',text(name+' · '+source.sha256.slice(0,10)),
        hint('Support E · '+measure(job.support_advance_mm,'mm'))),
      field('Appearance',appearance),field('Removal (min)',time),field('Set aside',omit))}
  })
  function apply(event) {
    event.preventDefault()
    const proposed={...objectives,require_appearance:require.checked,
      machine_cad_h:read(machine),power_w:read(watts),electricity_cad_kwh:read(tariff)}
    const reviews=new Map(prefs.reviews)
    for (const {source,appearance,time,omit} of inputs)
      reviews.set(key(source),{appearance:appearance.value,removal_min:read(time),omit:omit.checked})
    try {frontierQuery(request(state.studies,proposed,reviews),state.studies)}
    catch {
      note.textContent='Enter both the average power and tariff, or leave both blank. Use up to six decimals.'
      return
    }
    prefs.objectives=proposed
    prefs.reviews=reviews
    void refresh(state)
  }
  show('Conditions and costs',el('form',{class:'frontierBody',onsubmit:apply},
    el('label',{class:'frontierCheck'},require,'Require reviewed appearance for every eligible option'),
    hint('Mark each option against the same finish or colour requirement. A failure always excludes the option. These are your assessments. No quality is inferred.'),
    hint('Estimate support removal minutes for each whole plate. Leave unknowns blank. Support advance cannot predict labour. Set aside any proposal to exclude it temporarily.'),
    inputs.map(v=>v.node),
    box('eyebrow','Optional charges on declared time'),
    hint('Use one machine rate excluding electricity. For energy, enter average watts and a CAD/kWh tariff together. Blank charges stay off. A missing filament price still prevents cost ranking.'),
    box('frontierRates',field('Machine (CAD/h)',machine),field('Mean load (W)',watts),field('Tariff (CAD/kWh)',tariff)),
    note,box('frontierActions',action('Cancel',()=>render(state)),
      el('button',{type:'submit',class:'primary'},'Apply assumptions'))),require)
}

function manage(state) {
  const note=status()
  const entries=state.studies.map((source,i)=>{
    const anchor=action(i?'Use as reference':'Reference study',()=>{
      prefs.anchor=source.sha256
      state.studies=adopt(state.studies)
      void refresh(state)
    },!i)
    const remove=action('Remove study '+(i+1),async()=>{
      remove.disabled=true
      try {
        const updated=await window.unpinStudy({sha256:source.sha256})
        if (!current(note)) return
        state.studies=adopt(updated)
        void refresh(state)
      } catch (error) {note.textContent=message(error);remove.disabled=false}
    })
    const {jobs,plan}=source.record.report
    return box('frontierNote',text('Study '+(i+1)+' · '+factors[plan.factor]+' · '+source.sha256.slice(0,12)),
      jobs.map((job,k)=>hint('Plate '+letter(k)+' · '+job.sha256.slice(0,12)+' · '+describe(source,k))),
      box('frontierActions',anchor,remove))
  })
  const back=action('Back to trade-offs',()=>state.current?render(state):void refresh(state))
  show('Pinned studies',box('frontierBody',
    hint('Each pair contributes plate B. The reference study also contributes A. Keep the same A export, setup and yield for all pairs. Changing the reference changes the option letters and loads that study’s own appearance, removal and set-aside choices for A.'),
    hint('Remove only the temporary copy. The original receipt and saved files stay intact. This window retains up to seven studies and 64 MiB of unique exports.'),note,entries,back),back)
}

// A pinned source can outlive the active pair. This viewer only requests
// bounded surrounding lines from the exact in-memory export.
export async function sourceLines(pair,side,line,back) {
  const note=status('Opening original lines…')
  const close=action('Back to source study',back)
  show('Pinned source · plate '+letter(side),box('frontierBody',note,close),close)
  try {
    const ref=bindSide(pair,side)
    const frame=await window.frontierSource({...ref,line})
    if (!current(note)||frame.sha256!==ref.sha256||frame.line!==line) return
    const chosen=el('input',{type:'number',min:1,max:frame.count,step:1,required:true,'aria-label':'Pinned line',value:line})
    const rows=box('frontierLines',frame.lines.map(r=>box(r.number===line?'selected':'',mono(r.number),
      mono(r.text+(r.clipped?' … [line clipped]':'')))))
    const form=el('form',{class:'frontierActions',onsubmit:e=>{
      e.preventDefault()
      void sourceLines(pair,side,chosen.valueAsNumber,back)
    }},field('Line',chosen),span('hint','of '+frame.count),el('button',{type:'submit',class:'secondary'},'Go'),close)
    show('Pinned source · plate '+letter(side),box('frontierBody',mono(frame.sha256),form,rows),close)
    const selected=rows.querySelector('.selected')
    rows.scrollTop=selected.offsetTop-rows.clientHeight/2
  } catch (error) {note.textContent=message(error)}
}
