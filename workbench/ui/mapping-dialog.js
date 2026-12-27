import {box,button,dialog,el,mono,select,span,text} from './dom.js'
import {feeds,feeders,feedStates,modelName} from './devices.js'
import {evidence,grams,placements} from './stock.js'
import {assessMapping,marginFromGrams,position,reference,sameRef,short} from './mapping.js'

document.head.append(el('link',{rel:'stylesheet',href:'/mapping.css'}))
const hint=value=>span('hint',value)
const warning=value=>span('caution',value)
const when=at=>at?new Date(at).toLocaleString():'Unknown date'
const field=(title,node)=>el('label',{},title,node)
const secondary=(title,run)=>button(title,run,{class:'secondary'})
const states={matched:'Checks matched',review:'Needs review',conflict:'Conflict',unknown:'Unknown'}
const stateLabel=state=>span('mapFlag '+state,states[state])
const checked=(title,node)=>el('label',{class:'mapCheck'},node,title)
const detail=(label,value)=>box('mapFigure',hint(label),text(value))
const alerts=r=>[...r.conflicts.map(s=>span('mapConflict',s)),...r.warnings.map(warning)]
const spoolTitle=({id,spool:{catalog:c}})=>[c.name,c.material,c.lot?'Lot '+c.lot:null,short(id)].filter(Boolean).join(' · ')
const title=feed=>position(feed.key)+' · '+(feedStates[feed.state]??'Unknown')
const findSpool=(data,ref)=>ref&&data.library.items.find(item=>sameRef(ref,item.latest))?.latest
const identity=ref=>ref?mono(ref.id+' / '+ref.revision):hint('Unknown spool')
const details=(label,...children)=>el('details',{},el('summary',{},label),box('mapStack',...children))

function source(plan,need) {
  const labels=need.parts.length?need.parts.map(p=>
    text('Volume '+p.name+' · '+p.triangles+' triangles · '+p.source+(p.source===p.assigned?'':' → '+p.assigned))):
    need.labels.length?need.labels.map(a=>text(a.value+' · '+a.kind+' L'+a.line)):
      [text(plan.tools.length===1?plan.model:'Part unknown')]
  return box('mapSource',box('mapNames',...labels),span('mapArrow','→'),
    mono('T'+need.tool),text(need.material??'Material unknown'),
    need.colour?mono(need.colour):null,need.diameterMm?hint(need.diameterMm+' mm'):null)
}

function intent(need) {
  const request=need.requestCount?need.requestCount+' CANVAS request'+(need.requestCount===1?'':'s')+
    ' · first L'+need.firstRequest:'No CANVAS request identified'
  const slot=need.slot?'Slot label '+need.slot.value+' · L'+need.slot.line:'No verified slot label'
  return hint([request,slot,need.materialLine?'Material L'+need.materialLine:null].filter(Boolean).join(' · '))
}

function quantities(need,line,marginMg) {
  const s=line.stock
  const demand=need.basis==='declared'?'Declared total':need.basis==='advance'?'Advance estimate':'Tool demand'
  return box('mapStack',box('mapFigures',detail(demand,grams(need.demandMg)),detail('Margin',grams(marginMg)),
    detail('Required',grams(line.requiredMg)),detail('Lower bound',grams(line.availableMg)),
    detail(line.headroomMg<0?'Short by':'Headroom',grams(line.headroomMg===null?null:Math.abs(line.headroomMg)))),
    s?hint(evidence[s.basis]+' · '+grams(s.remainingMg)+' remaining · '+
      (s.uncertaintyMg===null?'Uncertainty unknown':'±'+grams(s.uncertaintyMg))+' · '+grams(s.reservedMg)+
      ' held · '+when(s.observedAt)):null)
}

function evidenceRows(data,need,row,line,marginMg) {
  const feed=sameRef(data.device,data.showDevice)?feeds(data.device).find(f=>f.key===row.feed):null
  const spool=findSpool(data,row.spool)
  const c=spool?.spool.catalog
  return [box('mapPair',
    hint(feed?title(feed)+' · '+when(feed.enteredAt):'No current feed observation'),
    c?hint([c.colour,c.hex?'#'+c.hex:null,placements[c.placement]??'Placement unknown','Lot '+(c.lot??'unknown')].filter(Boolean).join(' · ')):hint('No current spool record')),
    quantities(need,line,marginMg),...alerts(line)]
}

function readOnlyRows(data,draft,report) {
  return data.plan.tools.map((need,i)=>{
    const row=draft.rows[i],line=report.rows[i],spool=findSpool(data,row.spool)
    return el('section',{class:'mapCard','aria-label':'Review T'+need.tool},
      box('mapBar',source(data.plan,need),stateLabel(line.state)),intent(need),
      box('mapRoute',text(position(row.feed)),span('mapArrow','→'),text(spool?spoolTitle(spool):
        row.spool?'Earlier spool · '+short(row.spool.id):'Spool unknown'),
      hint(row.confirmed?'Operator checked this load':'Load unconfirmed')),
      ...evidenceRows({...data,showDevice:draft.device},need,row,line,draft.marginMg),
      row.spool?details('Spool ID and revision',identity(row.spool)):null)
  })
}

function recordHistory(history) {
  const body=box('mapStack')
  const selectRecord=select('Saved mapping revision',String(history.length-1),history.map((r,i)=>
    [String(i),'#'+r.sequence+' · '+states[r.value.state]+' · '+when(r.at)]).reverse(),show)
  function show(i) {
    const record=history[i],v=record.value
    body.replaceChildren(hint('Recorded at '+when(record.at)+' · '+grams(v.marginMg)+' margin per tool'+
      (v.acknowledged?' · Unresolved checks acknowledged':'')),
      text('Printer at review'),identity(v.device),...v.rows.map((row,n)=>box('mapPast',
        text('T'+row.tool+' → '+position(row.feed)+' · '+(row.confirmed?'Checked':'Unconfirmed')),
        identity(row.spool),hint('Required '+grams(v.quantities[n][0])+' · Lower bound '+grams(v.quantities[n][1])))),
      hint('Mapping revision'),mono(record.revision))
  }
  show(history.length-1)
  return details('Mapping history · '+history.length,selectRecord,body)
}

function open({device,reload}) {
  const projects=box('mapPair')
  const body=box('mapStack')
  const area=box('mappingPanel',box('mapBar',text(device.value.name+' · '+short(device.id)),
    hint(modelName(device.value)+' · #'+device.sequence+' · '+(feeders[device.value.feeder]??'Feeder unknown'))),
    projects,body)
  const popup=dialog('Map filament',area)
  const active=()=>area.isConnected&&popup.open
  let serial=0
  function busy(value) {
    for (const control of projects.querySelectorAll('select')) control.disabled=value
  }
  function display(...items) {
    if (!active()) return
    body.replaceChildren(...items.filter(Boolean))
    body.tabIndex=-1
    body.focus({preventScroll:true})
    popup.scrollTop=0
  }
  function failed(message) {
    busy(false)
    display(el('div',{class:'caution',role:'alert'},message),
      secondary('Reload Workshop',()=>{popup.close();void reload()}))
  }
  async function chooseProject(id) {
    const attempt=++serial
    projects.querySelector('.mapSlices')?.remove()
    body.replaceChildren(hint(id?'Reading saved slices…':'Choose a saved revision to check its slices.'))
    if (!id) return
    try {
      const entries=await window.mappingSlices(id)
      if (!active()||attempt!==serial) return
      if (!entries.length) return display(hint('No slices in this revision. Save a project with an accepted Studio slice first.'))
      const choice=select('Saved slice','',[['','Choose a saved slice'],...entries.map(({slice,target})=>
        [String(slice.number),'#'+slice.number+' · '+short(slice.sha256)+' · '+target])],number=>{
          if (number) void load(entries.find(e=>e.slice.number===Number(number)).slice)
          else body.replaceChildren()
        })
      projects.append(el('label',{class:'mapSlices'},'Saved slice',choice))
      body.replaceChildren(hint('The original receipt and saved bytes are checked without switching the open project.'))
      choice.focus()
    } catch {if (attempt===serial) failed('Saved revision unavailable. Check the private project folder.')}
  }
  async function load(slice,message) {
    const attempt=++serial
    busy(true)
    body.replaceChildren(hint('Checking the saved receipt, printer and inventory…'))
    try {
      const data=await window.openMapping({slice,device:reference(device)})
      if (!active()||attempt!==serial) return
      busy(false)
      const {plan,history,status}=data
      const prior=history.at(-1)
      const proof=()=>details('Slice and receipt identity',text(plan.model+' · '+plan.target+' · '+plan.state+' analysis'),
        hint('Project revision'),mono(slice.project),hint('Source mesh'),mono(plan.sourceSha256),
        hint('Posed mesh'),mono(plan.posedSha256),hint('G-code'),mono(slice.sha256),hint('Original receipt'),mono(slice.receiptSha256),
        hint('Selected printer'),identity(data.device))
      const refresh=()=>secondary('Reload mapping',()=>void load(slice))
      const blocked=()=>data.blocked?warning('Mapping history is full or damaged. Restore a verified backup before adding reviews.'):null
      if (!plan.tools.length) return display(proof(),warning(plan.problem),hint('No supported assignments to save.'))
      function saved() {
        display(message?el('div',{role:'status',class:'mapNotice'},message):null,proof(),
          box('mapBar',text('Saved review #'+prior.sequence+' · '+when(prior.at)),stateLabel(status.state)),
          hint('Checked against the latest records. Saved decisions never reserve or deduct stock.'),
          ...alerts(status),...readOnlyRows(data,prior.value,status),recordHistory(history),blocked(),
          box('mapActions',refresh(),data.blocked?null:button('Edit mapping',()=>edit(),{class:'primary'})))
      }
      function edit(last) {
        const draft=last??{slice,device:reference(device),marginMg:prior?.value.marginMg??null,rows:plan.tools.map(({tool})=>{
          const old=prior?.value.rows.find(r=>r.tool===tool)
          return {tool,feed:old&&sameRef(prior.value.device,device)?old.feed:null,
            spool:old&&findSpool(data,old.spool)?.spool.catalog.archived===false?old.spool:null,confirmed:false}
        })}
        const margin=el('input',{type:'text',inputMode:'decimal',maxLength:10,placeholder:'Enter grams',
          value:draft.marginMg===null?'':String(draft.marginMg/1000)})
        const errors=el('div',{role:'status',class:'mapStack'})
        const editor=box('mapStack')
        const chooseSpools=data.library.items.filter(s=>s.latest&&!s.damaged&&!s.latest.spool.catalog.archived)
          .map(s=>s.latest).sort((a,b)=>spoolTitle(a).localeCompare(spoolTitle(b)))
        const update=[]
        const start=button('Review mapping',async()=>{
          if (draft.marginMg===null) {margin.focus();return}
          busy(true)
          const current=structuredClone(draft)
          display(hint('Checking these exact assignments…'))
          try {
            const {review,result}=await window.reviewMapping({token:data.token,marginMg:current.marginMg,rows:current.rows})
            if (!active()) return
            busy(false)
            const acknowledgement=el('input',{type:'checkbox'})
            const save=button('Save mapping',async e=>{
              if (!e.isTrusted||save.disabled) return
              busy(true)
              display(hint('Rechecking revisions…'))
              try {
                const entry=await window.saveMapping({review,acknowledged:acknowledgement.checked})
                if (active()) await load(slice,'Saved mapping #'+entry.sequence+'. Stock is unchanged.')
              } catch {failed('Review expired or records changed. Reload and check all assignments again.')}
            },{class:'primary',disabled:result.requiresAcknowledgement})
            acknowledgement.onchange=()=>{save.disabled=!acknowledgement.checked}
            display(box('mapBar',text('Review assignments'),stateLabel(result.state)),proof(),...alerts(result),
              ...readOnlyRows(data,current,result),
              hint('This saves an assignment review only. No stock is held or deducted. No printer action is available.'),
              result.requiresAcknowledgement?checked('I reviewed the warnings and conflicts. Save them unresolved.',acknowledgement):null,
              box('mapActions',secondary('Back to edit',()=>edit(current)),save))
          } catch {failed('The printer, spool or slice changed. Reload and review the exact records again.')}
        },{class:'primary'})
        function refreshRows() {
          draft.marginMg=marginFromGrams(margin.value.trim())
          const result=assessMapping(plan,device,data.library,draft,{previous:prior?.value})
          errors.replaceChildren(...alerts(result))
          update.forEach((render,i)=>render(result.rows[i]))
          start.disabled=data.blocked||draft.marginMg===null
        }
        margin.oninput=refreshRows
        for (const [i,need] of plan.tools.entries()) {
          const row=draft.rows[i],name='T'+row.tool
          const summary=box('mapStack'),flag=box('mapBar')
          const confirmed=el('input',{type:'checkbox',checked:row.confirmed})
          const reset=()=>{confirmed.checked=row.confirmed=false;refreshRows()}
          const feed=select(name+' feed',row.feed??'',[['','Choose feed'],...feeds(device).map(f=>[f.key,title(f)])],
            value=>{row.feed=value||null;reset()})
          const spool=select(name+' spool',row.spool?.id??'',[['','Choose spool'],...chooseSpools.map(s=>[s.id,spoolTitle(s)])],
            id=>{row.spool=id?reference(chooseSpools.find(s=>s.id===id)):null;reset()})
          confirmed.onchange=()=>{row.confirmed=confirmed.checked;refreshRows()}
          update.push(line=>{
            flag.replaceChildren(stateLabel(line.state))
            confirmed.disabled=!row.feed||!row.spool
            summary.replaceChildren(...evidenceRows({...data,showDevice:draft.device},need,row,line,draft.marginMg))
          })
          editor.append(el('section',{class:'mapCard','aria-label':'Assign '+name},
            box('mapBar',source(plan,need),flag),intent(need),
            box('mapPair',field(name+' feed',feed),field(name+' spool',spool)),
            checked('I checked the selected spool at this feed for '+name,confirmed),summary))
        }
        refreshRows()
        display(proof(),box('mapSetup',field('Margin per tool (g)',margin),
          hint('Added to each tool after rounding demand up to 0.001 g. Use 0 for no margin. Lower bound excludes holds and uncertainty.')),
          hint('A file request cannot confirm a load. Check each physical spool by its ID and lot.'),
          prior?warning('Previous selections are shown only for unchanged records. Confirm each load again.'):null,
          !chooseSpools.length?warning('No current spools. Add records in Workshop → Spool inventory.'):null,
          errors,editor,blocked(),box('mapActions',prior?secondary('Saved review',saved):refresh(),start))
      }
      if (prior) saved()
      else edit()
    } catch {if (attempt===serial) failed('Unable to verify this slice, printer or inventory. Check the saved files and reload.')}
  }
  body.replaceChildren(hint('Reading local projects…'))
  window.listProjects().then(records=>{
    if (!active()) return
    const choices=records.filter(r=>!r.damaged&&r.count>0)
    if (!choices.length) return display(hint('Save a Studio project with at least one accepted slice, then return to Map filament.'))
    const choose=select('Saved project revision','',[['','Choose a revision'],...choices.map(r=>
      [r.id,short(r.id)+' · '+r.name+' · '+r.branch+' · '+when(r.at)])],chooseProject)
    projects.append(field('Saved project revision',choose))
    body.replaceChildren(hint('Choose an exact saved slice. Your open project and stock will stay unchanged.'))
    choose.focus()
  }).catch(()=>failed('Project history unavailable. Check the private folder.'))
}

export const mappingTool={label:'Map filament',requiresDevice:true,show:open}
