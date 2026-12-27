import {$,el,box,span,text,mono,button,glyph,dialog,select,notice} from './dom.js'
import {chooseRevisions} from './revisions.js'
import {initialPlan,revisionLimit} from './plan.js'
import {fitDialog} from './fit-dialog.js'
import {attemptEvidence,attemptPrinter} from './machine-attempt.js'
import {measurementEditor} from './measurement-form.js'
import {measurementReview} from './measurement-review.js'
import {etaDialog} from './eta-dialog.js'
import {recallDialog} from './recall.js'

const id=t=>t?.id??'prusa-ender3'
const date=at=>new Date(at).toLocaleString()
const setup=p=>p.rotation.join(' / ')+'° · '+Math.round(p.scale*100)+'% · '+p.layer+' mm · '+p.infill+'%'+(p.support?' · supports':'')
const field=(title,input)=>el('label',{},title,input)
const input=(value='',maxLength=48,placeholder='Unknown')=>el('input',{type:'text',value,maxLength,placeholder})
const detail=(title,...body)=>el('details',{},el('summary',{},title),...body)
const digest=(title,value)=>box('revisionHash',title,mono(value))

export function projectMenu({snapshot,restore,busy,wait,paint,chooseFile,inspect}) {
  document.head.append(el('link',{rel:'stylesheet',href:'/projects.css'}))
  document.head.append(el('link',{rel:'stylesheet',href:'/fit.css'}))
  document.head.append(el('link',{rel:'stylesheet',href:'/measurements.css'}))
  document.head.append(el('link',{rel:'stylesheet',href:'/eta.css'}))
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
      const advice=form.querySelector('.observationPanel')?' Review the exact slice and current printer and spool revisions.':
        form.querySelector('.machineLink select')?' Check the Workshop printer and recipe for changes.':''
      const error=el('p',{role:'alert',tabIndex:-1,class:'saveError caution'},'Save failed. '+message+advice)
      form.prepend(error)
      popup.showModal()
      error.focus()
    }
    finally {wait(false);paint()}
  }
  function save(name,branch,records=attempts,observation,replayNote) {
    if (!name.trim()||!branch.trim()) return
    return operation('Saving revision…',async()=>{
      const {model,target,bundle,results,presets,edition}=snapshot()
      const entries=results.map(({link,number})=>({link,number}))
      const {observed,...revision}=await window.saveProject({...bundle(),name,branch,entries,presets,edition,modelName:model.name,target:id(target),
        parent:head?.id??null,attempts:records,failures,...(observation?{observation}:{}),...(replayNote?{replayNote}:{})})
      head=revision
      attempts=observed?records.with(observed.index,observed.attempt):records
      dirty=false
      notice('Saved '+head.name+' · '+head.branch+' · '+head.id.slice(0,8))
    },true)
  }
  function open(row) {
    const load=()=>operation('Checking project files…',async()=>{
      const doc=await window.openProject(row.id)
      await restore(doc)
      reset({...row,name:doc.name,branch:doc.branch,plan:doc.plan,target:doc.target})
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
  function fit() {startFit(false)}
  function newCoupon() {
    if (!dirty) return startFit(true)
    dialog('Start a separate coupon?',
      el('p',{},'Saving a new coupon discards current unsaved edits and chat. Saved revisions stay available.'),
      button('Back to projects',menu,{class:'secondary'}),
      button('Continue without saving',()=>startFit(true),{class:'primary'}))
  }
  function startFit(fresh) {
    if (busy()) return
    const state=snapshot(), previous=head
    const {target,plan,presets,edition}=state
    const model=fresh?null:state.model
    if (model&&!model.fit) return
    async function commit(fitAction,name) {
      let saved
      await operation('Saving fit revision…',async()=>{
        if (previous!==head||state.model!==snapshot().model||model&&dirty) throw Error('Stale revision.')
        const row=await window.saveProject({fitAction,target:id(target),
          name:model?head.name:name,branch:model?head.branch:'Main',parent:model?head.id:null,
          plan:model?plan:initialPlan(),presets:model?presets:[],edition:model?edition:null})
        const doc=await window.openProject(row.id)
        await restore(doc)
        reset(row)
        saved=row
      },true)
      if (saved) {
        notice(model?'Saved fit revision · '+saved.id.slice(0,8):'Baseline saved. Choose Review fit to enter readings.')
        if (model) fit()
      }
    }
    fitDialog({...state,model,head,dirty,attempts,commit,menu,openBase:id=>open({...head,id})})
  }
  async function menu() {
    if (busy()) return
    const {model,results}=snapshot()
    const name=input(head?.name??model?.name.replace(/\.(stl|3mf|step|stp)$/i,'').slice(0,48))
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
    const compare=box('revisionPicker')
    const recall=button('Recall attempts',()=>recallDialog(menu,head?.id),{class:'secondary',disabled:true},
      glyph('link',16),'Recall attempts')
    dialog('Local projects',box('projectShelf',
      model?box('revisionFields',field('Project name',name),field('Branch name',branch),submit):null,
      model?span('hint',(head?'Change the branch name to fork this revision. ':'')+
        'Each save keeps the original model, derived mesh, slice evidence and log in this private folder.'):null,
      box('between',button(model?'Replace model':'Open model',()=>{$('dialog').close();chooseFile()},{class:'secondary'},glyph('cube'),model?'Replace model':'Open model'),
        button('New fit coupon',newCoupon,{class:'secondary'}),
        model?button('Project log',log,{class:'secondary'},glyph('file'),'Project log · '+attempts.length+' attempts · '+failures.length+' errors'):null),
      button('ETA study',()=>etaDialog({project:head?.id,choices:!dirty&&head?results.filter(r=>r.receiptSha256):[],
        ready:listing,back:menu}),{class:'secondary etaLink'},glyph('wave'),'ETA study · Check print times'),
      box('savedActions',recall),compare,box('eyebrow','Saved revisions · newest first'),rows,
      model?detail('Current model · '+results.length+(results.length===1?' slice':' slices'),digest('Mesh SHA-256',model.sourceSha256),
        model.design?digest('Original SHA-256',model.design.original):null,
        head?digest('Based on revision',head.id):null):null))
    try {
      listing??=window.listProjects()
      const items=await listing
      const saved=items.filter(row=>row.slots?.length)
      if (saved.length>1||saved[0]?.slots.length>1)
        compare.replaceChildren(button('Compare saved plans',()=>chooseRevisions(saved,menu,
          choices=>operation('Checking both saved plans…',async()=>{
            const pair=await window.compareRevisions(choices)
            await inspect(pair.map(r=>({...r,name:r.scenario.branch+' · '+r.target.slicerName+' · #'+r.number})),
              'compare',0)
          })),{class:'secondary'},glyph('compare'),'Compare saved plans'))
      rows.replaceChildren(...(items.length?items.map(revision):[span('muted','Save a model to return to its exact pose and results.')]))
      if (items.length>=revisionLimit)
        rows.prepend(span('caution','This library is full. Open Studio with a new output directory for new projects.'))
    } catch {rows.replaceChildren(span('caution','Could not read the project folder.'))}
    finally {listing=null;recall.disabled=false}
  }
  function log() {
    const {results}=snapshot()
    const choices=results.filter(r=>r.receiptSha256)
    const slice=select('Attempt slice','0',choices.map((r,i)=>[String(i),r.name+' · '+r.sha256.slice(0,10)]),()=>{})
    const outcome=select('Outcome','Completed',['Completed','Failed','Aborted'].map(v=>[v,v]),()=>{})
    const fields={machine:input('',80),firmware:input('',80),nozzle:input('',80),spools:input('',120),note:input('',400,'Observation, method, units and uncertainty')}
    const printer=attemptPrinter(fields)
    const readings=measurementEditor(outcome)
    function add() {
      const workshop=printer.read()
      if (workshop===null) return
      const data=readings.read()
      if (data===null) return
      const {sha256,receiptSha256,link,number}=choices[Number(slice.value)]
      const observation=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()||'Unknown']))
      save(head.name,head.branch,[{at:new Date().toISOString(),outcome:outcome.value,sha256,receiptSha256,
        ...observation,...(workshop?{workshop}:{})},...attempts],data?{index:0,existing:false,link,number,...data}:undefined)
    }
    function reviewMeasurements(attempt,index) {
      if (attempt.measurement) return measurementReview(attempt,head.id,
        data=>save(head.name,head.branch,attempts,undefined,{...data,index}))
      const match=choices.filter(r=>r.sha256===attempt.sha256&&r.receiptSha256===attempt.receiptSha256)
      if (!head||match.length!==1) return span('hint','Open a saved revision with one matching slice and receipt to attach readings.')
      const fixed=el('input',{type:'hidden',value:attempt.outcome})
      return measurementEditor(fixed,data=>save(head.name,head.branch,attempts,
        {index,existing:true,link:null,number:null,...data})).node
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
        printer.node,field('Exact slice',slice),box('attemptFields',field('Outcome',outcome),field('Machine',fields.machine),
          field('Firmware',fields.firmware),field('Nozzle',fields.nozzle)),
        field('Spools and lots',fields.spools),field('Notes',fields.note),readings.node,
        button('Save attempt',add,{class:'primary',disabled:attempts.length>=128})):
        span('hint','Save a project with a slice to record a physical attempt.'),
      ...attempts.map((a,index)=>detail((a.measurement?.kind==='synthetic'?'Rehearsal · ':'')+a.outcome+' · '+date(a.at)+' · '+a.sha256.slice(0,10),
        box('hint','Manual entry · machine '+a.machine+' · firmware '+a.firmware+' · nozzle '+a.nozzle+
          (a.measurement?.spools.length&&a.spools==='Unknown'?' · See recorded spools below.':' · spools '+a.spools)),
        el('p',{},a.note),reviewMeasurements(a,index),attemptEvidence(a.workshop,a.measurement?null:head?.id,index),
        digest('Slice SHA-256',a.sha256),digest('Receipt SHA-256',a.receiptSha256))),
      box('eyebrow','Slice failures · '+failures.length),
      ...failures.map(f=>detail(f.targets.join(' + ')+' · '+date(f.at),el('p',{},f.message),span('hint',setup(f.plan)))),
      box('eyebrow','Derived slices · '+results.length),
      ...results.map(r=>detail(r.name+' · '+(r.stale?'Historical setup':r.archived?'Archive':'Live'),
        box('hint',setup(r.plan)),digest('G-code SHA-256',r.sha256),digest('Receipt SHA-256',r.receiptSha256??'Unknown')))))
  }
  return {menu,fit,failed,reset,head:()=>head,saved:()=>!dirty&&head,changed:()=>{dirty=true},caption:()=>head?head.branch+(dirty?' *':''):null}
}
