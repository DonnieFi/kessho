import {advice,states,limits} from './recall-guidance.js'
import {box,button,dialog,el,mono,select,span,text} from './dom.js'
import {coverages,kinds,origins,phases} from './measurements.js'
import {reference,sameRef,short} from './mapping.js'

document.head.append(el('link',{rel:'stylesheet',href:'/recall.css'}))
const hint=message=>span('hint',message)
const caution=message=>span('caution',message)
const field=(label,node)=>el('label',{},label,node)
const action=(label,run,disabled=false)=>button(label,run,{class:'secondary',disabled})
const heading=label=>el('h3',{tabIndex:-1},label)
const code=(name,value)=>box('recallHash',hint(name),mono(value??'Unknown'))
const card=(...content)=>box('recallCard',...content)
const bar=(...content)=>box('recallBar',...content)
const pair=(...content)=>box('recallPair',...content)
const mm=n=>n==null?'Unknown':n/1000+' mm'
const show=(...items)=>items.filter(value=>value!=null).join(' · ')
const identity=r=>show(kinds[r.kind],r.outcome,'log row '+(r.index+1),'slice #'+r.numberOnPlate,short(r.id))
const scope={direct:'Direct match',related:'Context only',excluded:'Outside scope',
  rehearsal:'Rehearsal only',unavailable:'Unavailable'}
function dimension(d) {
  return box('recallReading',text(d.feature),span('',show(mm(d.observedUm),
    d.uncertaintyUm===null?'Uncertainty unknown':'±'+mm(d.uncertaintyUm),'Nominal '+mm(d.targetUm))),
    hint(show(origins[d.source],d.method,d.sample,'Resolution '+mm(d.resolutionUm))))
}

function citation(a,close) {
  const p=a.printer,s=a.scenario
  return card(heading('Original attempt · '+short(a.id)),hint(show(a.name,a.branch,a.at)),
    text(identity(a)),hint(show(phases[a.phase],'Planned '+(a.planned??'?'),'Good '+(a.good??'?'))),
    text('Operator observation'),el('p',{},a.note),
    a.hypothesis?box('recallQuote',hint('Owner hypothesis · unverified'),el('p',{},a.hypothesis)):null,
    ...a.replay.map(r=>box('recallQuote',
      hint('Replay note · event '+(r.event+1)+' · '+r.offsetS+' s'+
        (r.uncertaintyS===null?' · offset uncertainty unknown':' ±'+r.uncertaintyS+' s')+
        (r.anchor?' · operator hypothesis, lines '+r.anchor.first+'–'+r.anchor.last:'')),el('p',{},r.note))),
    ...a.dimensions.map(dimension),text('Recorded setup'),
    p?hint(show(p.name,'Printer #'+p.sequence,p.firmware??'Firmware unknown',
      p.nozzleMm?p.nozzleMm+' mm nozzle':'Nozzle unknown',p.nozzleMaterial)):hint('No Workshop printer link.'),
    hint(coverages[a.coverage]),...a.spools.map(r=>hint(show(r.name,r.material??'Material unknown',r.lot??'Lot unknown'))),
    el('details',{},el('summary',{},'Exact citation and transfer'),box('recallStack',
      code('Selected project revision',a.project),code('Attempt ID',a.id),code('Slice origin',a.origin),
      code('Source geometry',s.sourceSha256),code('Posed mesh',s.posedSha256),code('Slice',s.sha256),
      code('Receipt',s.receiptSha256),code('Transfer',s.transferSha256),
      p?code('Printer',p.id+' / '+p.revision):null,p?code('Calibration',p.calibration):null,
      p?code('Recipe',p.recipe):null,...a.spools.map(r=>code('Spool',r.ref?r.ref.id+' / '+r.ref.revision:null)))),
    action('Close citation',close))
}

function comparison(result,read) {
  const {rows,state,scenario:s}=result
  const cites=ids=>bar(...ids.map(n=>button('Read citation '+n,()=>read(rows.find(r=>r.number===n)),
    {class:'recallLink'},'['+n+']')))
  const finding=f=>box('recallFinding '+f.type,
    f.feature?text(show('Recorded feature “'+f.feature+'”',mm(f.targetUm),'Method “'+f.method+'”',origins[f.source])):null,
    span('',advice[f.type]),cites(f.citations))
  function row(r) {
    const issue=r.kind==='physical'&&r.outcome!=='Completed'
    return card(bar(text('['+r.number+'] '+scope[r.scope]),r.kind?span(issue?'caution':'',show(kinds[r.kind],r.outcome,phases[r.phase])):null),
      r.matches.length?hint('Matched · '+show(...r.matches)):null,
      ...r.reasons.map(hint),...r.fit?.map(dimension)??[],
      issue&&r.note?caution('Failure or interruption note available.'):null,
      r.kind||r.duplicate?action('View attempt '+r.number,()=>read(r)):null)
  }
  const count=rows.filter(r=>r.scope==='direct').length
  return [heading(states[state]),
    hint(show('Slice #'+s.number,short(s.sha256),result.target,result.material??'Material unknown',
      count+' direct of '+rows.length+' saved')),
    caution(limits),
    state==='incomplete'?caution('Check the unavailable links below. Resolve any duplicates or missing evidence before comparing again.'):null,
    state==='abstain'?hint('Check the printer, calibration, exact slice and intended spool. Context and rehearsals cannot support a recommendation.'):null,
    ...result.findings.map(finding),...rows.map(row)]
}

function focus(node) {
  node?.focus({preventScroll:true})
  node?.scrollIntoView({block:node.tagName==='H3'?'start':'nearest'})
}

export function recallDialog(menu,current) {
  const controls=box('recallStack'),report=box('recallStack'),detail=box('recallStack'),shelf=box('recallStack')
  const status=el('div',{role:'status',class:'hint'})
  const panel=box('recallPanel',bar(action('Back to projects',menu),action('Reload recall',()=>reload())),
    hint('Only attempts you choose enter this local library. Search works offline and never edits designs or presets.'),
    controls,status,detail,report,shelf)
  const popup=dialog('Recall attempts',panel)
  const active=()=>panel.isConnected&&popup.open
  let busy=false,projects=[],library,devices=[],spools=[],project=current??'',choices,device,spool,slice
  const clear=()=>{detail.replaceChildren();report.replaceChildren()}
  async function run(label,task) {
    if (busy) return
    busy=true
    const enabled=[...panel.querySelectorAll('button:enabled,select:enabled')]
    enabled.forEach(node=>{node.disabled=true})
    status.textContent=label
    try {await task()}
    catch {
      if (!active()) return
      clear()
      status.replaceChildren(caution('Could not verify this selection. Check the private files, saved revisions and duplicate attempts, then reload.'))
      status.scrollIntoView({block:'nearest'})
    } finally {
      enabled.forEach(node=>{if (node.isConnected) node.disabled=false})
      busy=false
    }
  }
  function read(row) {
    const returnTo=document.activeElement
    void run('Verifying the exact citation…',async()=>{
      const a=await window.readCitation({id:row.id,revision:row.revision})
      if (!active()) return
      detail.replaceChildren(citation(a,()=>{detail.replaceChildren();focus(returnTo)}))
      status.textContent='Original signed observation · private to this workspace.'
      focus(detail.querySelector('h3'))
    })
  }
  function forget(item) {
    detail.replaceChildren(card(heading('Remove link ['+item.number+']?'),
      caution('This deletes the local recall link. Original projects, observations and previous exports remain.'),
      bar(action('Cancel removal',()=>{detail.replaceChildren();focus(shelf.querySelector('h3'))}),
        action('Delete local link',()=>run('Removing the local link…',async()=>{
          await window.forgetAttempt({id:item.id,revision:item.revision,confirmed:true})
          await load('Local link deleted. The original attempt remains in its project.')
        })))))
    focus(detail.querySelector('button'))
  }
  async function exportList() {
    const result=await window.exportRecall({version:library.version})
    status.textContent='Saved '+result.count+' redacted records · '+result.name
    status.scrollIntoView({block:'nearest'})
  }
  function renderLibrary() {
    const {items,limit,draftLimit}=library
    const rows=items.map(r=>card(
      text('['+r.number+'] '+(r.damaged?'Unreadable reference':show(r.name,r.branch))),
      r.damaged?caution('Check the project and saved reference.'):hint(identity(r)),
      r.duplicate?caution('Repeated attempt. Review both citations and forget the repeated link to resume guidance and exports.'):null,
      bar(r.damaged?null:action('Open citation '+r.number,()=>read(r)),
        action('Forget attempt '+r.number,()=>forget(r)))))
    shelf.replaceChildren(heading('Local library · '+items.length+' / '+limit),
      ...(draftLimit?[caution('Too many interrupted saves. Review the private Recall folder before adding links.')]:[]),
      hint('The index stores links only. Removing a link keeps the signed project and any separate exports.'),
      items.length?hint('Redacted JSON keeps outcomes, phase, counts and dimensions. It omits IDs, names, dates, notes and photos.'):
        hint('No saved links. Select a project and remember a measured attempt.'),
      action('Export redacted history',()=>run('Verifying saved records…',exportList),
        !items.length||items.some(item=>item.damaged||item.duplicate)),...rows)
  }
  function setup() {
    const revision=select('Recall project revision',project,[['','Choose a revision'],...projects.map(r=>
      [r.id,show(short(r.id),r.name,r.branch,new Date(r.at).toLocaleString())])],id=>{
      if (busy) return
      project=id
      choices=slice=null
      clear()
      void run('Reading signed observation links…',async()=>{
        controls.replaceChildren()
        if (id) choices=await window.recallChoices({project:id})
        if (!active()) return
        setup()
        status.textContent=''
        focus(controls.querySelector('select[aria-label="Attempt to remember"]:enabled')??
          controls.querySelector('select[aria-label="Saved slice for recall"]:enabled')??controls.querySelector('select'))
      })
    })
    const pick=field('Saved project revision',revision)
    if (!choices) {
      controls.replaceChildren(pick,hint(projects.length?'Choose a revision to add attempts or compare a saved slice.':
        'Save a Studio project and record an attempt with measurements in the project log.'))
      return
    }
    const available=choices.attempts.filter(a=>!library.items.some(r=>r.id===a.id))
    const choose=select('Attempt to remember','',[['',available.length?'Choose an attempt':'No additional measured attempts'],
      ...available.map(a=>[a.id,identity(a)])],v=>{remember.disabled=!v})
    choose.disabled=!available.length||library.items.length>=library.limit||library.draftLimit
    const remember=action('Remember attempt',()=>run('Checking the original receipt…',async()=>{
      await window.rememberAttempt({project,id:choose.value})
      await load('Saved one private reference. No project was changed.')
    }),true)
    const reset=()=>{status.textContent='';clear();search.disabled=!slice||!library.items.length}
    const plates=select('Saved slice for recall',String(slice?.number??''),[['','Choose a saved slice'],
      ...choices.slices.map(s=>[String(s.number),'#'+s.number+' · '+short(s.sha256)+' · receipt '+short(s.receiptSha256)])],
      n=>{slice=choices.slices.find(s=>s.number===Number(n));reset()})
    plates.disabled=!choices.slices.length
    const printer=select('Recall printer',device?.id??'',[['','Printer unknown'],...devices.map(d=>
      [d.id,show(d.value.name,'#'+d.sequence,short(d.id))])],id=>{device=devices.find(d=>d.id===id);reset()})
    const roll=select('Intended spool',spool?.id??'',[['','Spool unknown'],...spools.map(r=>{
      const c=r.spool.catalog
      return [r.id,show(c.name,c.material,c.lot??'Lot unknown',short(r.id))]
    })],id=>{spool=spools.find(r=>r.id===id);reset()})
    const search=button('Compare evidence',()=>run('Comparing the current setup with signed history…',async()=>{
      clear()
      const request={version:library.version,slice,
        device:device?reference(device):null,spool:spool?reference(spool):null}
      const result=await window.compareRecall(request)
      if (!active()) return
      const save=action('Export redacted comparison',()=>run('Rechecking the cited evidence…',async()=>{
        const written=await window.exportRecallComparison(request)
        status.textContent='Saved redacted comparison · '+written.name
        status.scrollIntoView({block:'nearest'})
      }),result.state==='incomplete')
      report.replaceChildren(...comparison(result,read).filter(Boolean),save,
        hint('Includes guidance, numbered citations, checks, gaps and comparable readings. Omits IDs, names, methods and notes.'))
      status.textContent='Snapshot checked. Reload after printer, spool or history changes.'
      focus(report.querySelector('h3'))
    }),{class:'primary',disabled:!slice||!library.items.length})
    controls.replaceChildren(pick,card(box('recallAdd',field('Attempt to remember',choose),remember),
      hint('Choose one attempt at a time. Recall excludes rehearsals from guidance and leaves ETA study consent unchanged.'),
      choices.manual?hint(choices.manual+' manual rows need structured measurements in Project log first.'):null),
      field('Saved slice for recall',plates),pair(field('Workshop printer',printer),field('Intended spool',roll)),
      hint('Use a current printer and a single intended spool to check recorded hardware and lot. This does not confirm a load.'),
      search)
  }
  async function load(message) {
    clear()
    controls.replaceChildren()
    shelf.replaceChildren()
    library=await window.listRecall({})
    // Original history can be unavailable after a move or an incomplete
    // restore. Keep deletion of independently identified local links usable.
    const records=await window.listProjects().catch(()=>null)
    projects=records?.filter(r=>!r.damaged)??[]
    if (!projects.some(r=>r.id===project)) project=''
    choices=project?await window.recallChoices({project}).catch(()=>null):null
    const missing=!records||project&&!choices
    if (missing) project=''
    if (!choices?.slices.some(s=>s.number===slice?.number)) slice=null
    const [printers,inventory]=await Promise.all([window.listDevices().catch(()=>null),window.listSpools().catch(()=>null)])
    devices=printers?.items.map(r=>r.latest).filter(Boolean)
      .sort((a,b)=>a.value.name.localeCompare(b.value.name)||a.id.localeCompare(b.id))??[]
    spools=inventory?.items.map(r=>r.latest).filter(r=>r&&!r.spool.catalog.archived)
      .sort((a,b)=>a.spool.catalog.name.localeCompare(b.spool.catalog.name)||
        (a.spool.catalog.lot??'').localeCompare(b.spool.catalog.lot??'')||a.id.localeCompare(b.id))??[]
    device=devices.find(d=>sameRef(d,device))
    spool=spools.find(s=>sameRef(s,spool))
    if (!active()) return
    renderLibrary()
    setup()
    status.textContent=show(message,missing?'Project history unavailable. Links can still be removed.':null,
      !printers||!inventory?'Some Workshop records are unavailable.':null)
    if (message) {status.tabIndex=-1;focus(status)}
    else focus(controls.querySelector('select'))
  }
  function reload() {void run('Reading local references…',()=>load())}
  reload()
}
