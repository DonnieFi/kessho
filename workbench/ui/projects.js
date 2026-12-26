import {$,el,box,span,text,mono,button,glyph,dialog,select,notice} from './dom.js'
import {revisionLimit} from './plan.js'

const id=t=>t?.id??'prusa-ender3'
const date=at=>new Date(at).toLocaleString()
const setup=p=>p.rotation.join(' / ')+'° · '+Math.round(p.scale*100)+'% · '+p.layer+' mm · '+p.infill+'%'+(p.support?' · supports':'')
const field=(title,input)=>el('label',{},title,input)
const input=(value='',maxLength=48,placeholder='Unknown')=>el('input',{type:'text',value,maxLength,placeholder})
const detail=(title,...body)=>el('details',{},el('summary',{},title),...body)
const digest=(title,value)=>box('revisionHash',title,mono(value))

export function projectMenu({snapshot,restore,busy,wait,paint,chooseFile,inspect}) {
  document.head.append(el('link',{rel:'stylesheet',href:'/projects.css'}))
  let head,attempts=[],failures=[],dirty=false,listing
  function reset(next) {
    head=next
    attempts=[]
    failures=[]
    dirty=false
  }
  function failed(batch,plan,message) {
    failures=[{at:new Date().toISOString(),plan,targets:batch.map(id),
      message:message.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,180)||'Slice failed.'},
      ...failures.slice(0,63)]
    dirty=true
  }
  async function operation(caption,run,keepForm=false) {
    if (busy()) return
    const popup=$('dialog')
    const form=keepForm && popup.querySelector('.projectShelf')
    popup.close()
    wait(true,caption)
    try {await listing;await run()}
    catch {
      const message='Check the private output folder, saved files and project limits. Earlier revisions are unchanged.'
      if (!form || !popup.contains(form)) return dialog('Project unavailable',el('p',{},message))
      form.querySelector('.saveError')?.remove()
      const error=el('p',{role:'alert',tabIndex:-1,class:'saveError caution'},'Save failed. '+message)
      form.prepend(error)
      popup.showModal()
      error.focus()
    }
    finally {wait(false);paint()}
  }
  function save(name,branch,records=attempts) {
    if (!name.trim()||!branch.trim()) return
    return operation('Saving revision…',async()=>{
      const {model,target,bundle,results}=snapshot()
      const entries=results.map(({link,number})=>({link,number}))
      head=await window.saveProject({...bundle(),name,branch,entries,modelName:model.name,target:id(target),
        parent:head?.id??null,attempts:records,failures})
      attempts=records
      dirty=false
      notice('Saved '+head.name+' · '+head.branch+' · '+head.id.slice(0,8))
    },true)
  }
  function open(row) {
    const load=()=>operation('Checking project files…',async()=>{
      const doc=await window.openProject(row.id)
      await restore(doc)
      reset(row)
      attempts=doc.attempts
      failures=doc.failures
    })
    if (dirty) return dialog('Leave unsaved changes?',el('p',{},'Opening '+row.name+' · '+row.branch+' discards edits since your last save.'),
      button('Open without saving',load,{class:'primary'}))
    return load()
  }
  function revision(row) {
    if (row.damaged) return span('caution','Unreadable revision · '+row.id.slice(0,8))
    return button('Open '+row.name+' · '+row.branch+' · '+row.id.slice(0,8),()=>open(row),
      {class:'revisionRow','aria-current':row.id===head?.id?'true':'false'},glyph('branch'),
      box('stack',text(row.name+' · '+row.branch),span('',date(row.at)+' · '+row.count+' slices · '+row.target),
        span('',row.modelName+' · '+setup(row.plan))),mono(row.id.slice(0,8)))
  }
  async function menu() {
    if (busy()) return
    const {model,results}=snapshot()
    const name=input(head?.name??model?.name.replace(/\.stl$/i,'').slice(0,48))
    name.readOnly=!!head
    const branch=input(head?.branch??'Main')
    const submit=button(head?'Save revision':'Save project',()=>save(name.value,branch.value),{class:'primary'})
    function refresh() {
      submit.disabled=!name.value.trim()||!branch.value.trim()
      if (head) {
        const action=branch.value.trim()===head.branch?'Save revision':'Save branch'
        submit.textContent=submit.title=action
        submit.setAttribute('aria-label',action)
      }
    }
    name.oninput=branch.oninput=refresh
    refresh()
    const rows=box('revisionList','Reading revisions…')
    dialog('Local projects',box('projectShelf',
      model?box('revisionFields',field('Project name',name),field('Branch name',branch),submit):null,
      model?span('hint',(head?'Change the branch name to fork this revision. ':'')+
        'Each save keeps a private copy of the STL, slice evidence and log.'):null,
      box('between',button(model?'Replace STL':'Open STL',()=>{$('dialog').close();chooseFile()},{class:'secondary'},glyph('cube'),model?'Replace STL':'Open STL'),
        model?button('Project log',log,{class:'secondary'},glyph('file'),'Project log · '+attempts.length+' attempts · '+failures.length+' errors'):null),
      box('eyebrow','Saved revisions · newest first'),rows,
      model?detail('Current model · '+results.length+' slices',digest('STL SHA-256',model.sourceSha256),
        head?digest('Based on revision',head.id):null):null))
    try {
      listing??=window.listProjects()
      const items=await listing
      rows.replaceChildren(...(items.length?items.map(revision):[span('muted','Save a model to return to its exact pose and results.')]))
      if (items.length>=revisionLimit)
        rows.prepend(span('caution','This library is full. Open Studio with a new output directory for new projects.'))
    } catch {rows.replaceChildren(span('caution','Could not read the project folder.'))}
    finally {listing=null}
  }
  function log() {
    const {results}=snapshot()
    const choices=results.filter(r=>r.receiptSha256)
    const slice=select('Attempt slice','0',choices.map((r,i)=>[String(i),r.name+' · '+r.sha256.slice(0,10)]),()=>{})
    const outcome=select('Outcome','Completed',['Completed','Failed','Aborted'].map(v=>[v,v]),()=>{})
    const fields={machine:input('',80),firmware:input('',80),nozzle:input('',80),spools:input('',120),note:input('',400,'Observation, method, units and uncertainty')}
    function add() {
      const {sha256,receiptSha256}=choices[Number(slice.value)]
      const observation=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()||'Unknown']))
      save(head.name,head.branch,[{at:new Date().toISOString(),outcome:outcome.value,sha256,receiptSha256,...observation},...attempts])
    }
    const saved=results.filter(r=>r.archived)
    const labels=saved.map((r,i)=>[String(i),r.name+' · '+r.sha256.slice(0,10)])
    const a=select('Saved A','0',labels,()=>{})
    const b=select('Saved B',saved.length>1?'1':'',[['','None'],...labels],()=>{})
    async function review() {
      if (listing) await listing.catch(()=>{})
      $('dialog').close()
      const pair=b.value!==''&&b.value!==a.value
      inspect(pair?[saved[a.value],saved[b.value]]:[saved[a.value]],pair?'compare':'inspect',0)
    }
    dialog('Project log',box('projectShelf',
      button('Back to projects',menu,{},glyph('undo',16),'Projects'),
      saved.length?detail('Review saved toolpaths',
        box('hint','Read original G-code again in Blood. Historical setups may differ from this installation.'),
        box('attemptFields',field('Saved A',a),field('Saved B',b)),
        button('Review saved slices',review,{class:'secondary'})):null,
      head&&choices.length?detail('Record a physical attempt',
        box('hint','Manual observation only. Leave missing details blank. Saving creates a revision with all current changes.'),
        field('Exact slice',slice),box('attemptFields',field('Outcome',outcome),field('Machine',fields.machine),
          field('Firmware',fields.firmware),field('Nozzle',fields.nozzle)),
        field('Spools and lots',fields.spools),field('Notes',fields.note),
        button('Save attempt',add,{class:'primary',disabled:attempts.length>=128})):
        span('hint','Save a project with a slice to record a physical attempt.'),
      ...attempts.map(a=>detail(a.outcome+' · '+date(a.at)+' · '+a.sha256.slice(0,10),
        box('hint','Manual entry · machine '+a.machine+' · firmware '+a.firmware+' · nozzle '+a.nozzle+' · spools '+a.spools),
        el('p',{},a.note),digest('Slice SHA-256',a.sha256),digest('Receipt SHA-256',a.receiptSha256))),
      box('eyebrow','Slice failures · '+failures.length),
      ...failures.map(f=>detail(f.targets.join(' + ')+' · '+date(f.at),el('p',{},f.message),span('hint',setup(f.plan)))),
      box('eyebrow','Derived slices · '+results.length),
      ...results.map(r=>detail(r.name+' · '+(r.stale?'Historical setup':r.archived?'Archive':'Live'),
        box('hint',setup(r.plan)),digest('G-code SHA-256',r.sha256),digest('Receipt SHA-256',r.receiptSha256??'Unknown')))))
  }
  return {menu,failed,reset,head:()=>head,changed:()=>{dirty=true},caption:()=>head?head.branch+(dirty?' *':''):null}
}
