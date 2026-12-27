import { $,el,box,span,row,section,text,mono,select,button,iconButton,glyph,notice,dialog } from './dom.js'
import { savedPlanEvidence } from './revisions.js'
import { projectMenu } from './projects.js'
import { presetMenu } from './presets.js'
import { parseSTL,writeSTL } from './mesh.js'
import { initialPlan,checkedPlan,preview,summary,propose,same,mm3,round,compactTime,axes,layers,fills,sliceFacts,
  settings,setupIssue,fits,historyLimit } from './plan.js'
import { matches,recent,samePose } from './matrix.js'
import { preferenceSummary,recordRuns,repeats } from './priorities.js'
import { openMatrix } from './matrix-dialog.js'
import { mountChat } from './chat.js'
import { plate } from './plate.js'
import { paintDialog,paintName } from './paint-dialog.js'
import { studyPose } from './study-pose.js'
import { cornerColours,designReview } from './design.js'

async function sha(bytes) {
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
const cleanName=name=>name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,64)||'Model.stl'

export function prepare(main) {
  const capabilities=window.kesshoStudio
  const { state,analyze,render,open,workspace,study,stop }=main
  const targets=capabilities.targets ?? []
  let target=targets[0], otherId
  const alternatives=()=>targets.filter(t=>t.printer===target.printer&&t.slicer!==target.slicer)
  const secondary=()=>alternatives().find(t=>t.id===otherId) ?? alternatives()[0]
  const engine=t=>t ? t.slicerName+' '+t.version : 'PrusaSlicer 2.9.2'
  const printer=t=>t?.printerName ?? 'Creality Ender-3'
  const input=el('input',{type:'file',id:'stl',accept:'.stl,.3mf,.step,.stp',hidden:true})
  const sliceBtn=el('button',{type:'button',class:'primary',id:'sliceNow'})
  document.body.append(input)
  $('.actions').append(sliceBtn)
  let model, revision=0, plan=initialPlan(), view, chart, shown, history=[], future=[], results=[], ordinal=0, inFlight=false
  let edition=null
  let lastMatrix, trials=[]
  const matching=p=>results.find(r=>matches(r,p,target,edition))
  let displayedPaint
  const selected=()=>results.find(r=>r.handoff&&r.link===displayedPaint&&matches(r,plan,target,edition,r.handoff))??matching(plan)
  const retained=(f,i)=>!f.stale && f.modelSha===model.sourceSha256 &&
    results.some(v=>v.link===f.link && v.sha256===state.docs[i]?.job.sha256) &&
    state.docs[i]?.job.state!=='invalid'
  // Only host-linked slices from this mesh qualify. Identical declarations
  // on two imports would not establish model identity or a shared pose.
  function comparison() {
    const saved=state.inputs.every(f=>f.scenario&&f.archived)
    const source=saved?state.inputs[0]?.modelSha:model?.sourceSha256
    if (!source || !state.token || !state.report?.comparison || state.inputs.length!==2 ||
        !state.inputs.every((f,i)=>f.link && !f.stale && f.modelSha===source && f.plan &&
          f.sha256===state.docs[i]?.job.sha256 && state.docs[i].job.state!=='invalid')) return null
    const [a,b]=state.inputs.map((f,i)=>({target:f.target,plan:f.plan,settings:f.settings,
      sha256:f.sha256,repeats:saved?[]:repeats(trials,f),
      slice:sliceFacts(state.docs[i].job)}))
    return {a,b,policy:state.tower,sameSource:true,samePose:same(a.plan.rotation,b.plan.rotation)&&a.plan.scale===b.plan.scale,
      sameSettings:same(settings(a.plan),settings(b.plan))&&
        same(a.settings?.volumeTools,b.settings?.volumeTools)&&same(a.settings?.channelColours,b.settings?.channelColours),delta:state.report.comparison}
  }
  state.sliceComparison=comparison
  state.savedPlanEvidence=callbacks=>savedPlanEvidence(state,callbacks)
  state.askComparison=()=>askAbout(state.inputs[state.active].link)
  function current() {
    if (!model) return
    const entry=selected()
    const slot=entry?state.inputs.findIndex(f=>f.link===entry.link):-1
    const facts=slot<0?entry?.facts:sliceFacts(state.docs[slot].job)
    const pair=slot<0 || !state.inputs.every(retained)?null:comparison()
    if (pair) pair.preferences=preferenceSummary(pair,state.insights,state.priority)
    return {mesh:model.mesh, sourceSha256:model.sourceSha256, revision, target,comparison:pair,
      facts:summary(model.mesh,plan,view,facts,target)}
  }
  const busy=()=>inFlight||state.busy
  const chat=mountChat({current,busy,matching,previous:()=>history.at(-1)?.plan,
    previousTarget:()=>history.at(-1)?.target,apply,undo},capabilities)
  const active=()=>state.mode==='prepare'
  function chooseFile() {if (!busy()) {input.value='';input.click()}}
  function bundle() {
    return {sourceSha256:model.sourceSha256, data:model.raw.toBase64(), plan,design:model.design?.token}
  }
  const presets=presetMenu({targets,enabled:capabilities.presets,busy,wait,paint,step,
    state:()=>({target,plan,model,entry:selected()}),changed:()=>projects.changed()})
  const projects=projectMenu({snapshot:()=>({model,target,plan,results,bundle,presets:presets.ids(),edition}),
    busy,wait,paint,chooseFile,restore,inspect:inspectBatch})
  async function restore(doc) {
    const raw=Uint8Array.fromBase64(doc.data)
    const mesh=parseSTL(raw)
    const next=checkedPlan(doc.plan)
    const find=id=>targets.find(t=>t.id===id)
    const chosen=find(doc.target)??targets[0]
    const ready=preview(mesh,next,chosen)
    const rows=doc.entries.map(r=>{
      const t=find(r.target)
      const stale=r.stale||(!t&&(targets.length>0||r.target!=='prusa-ender3'))
      const name=paintName(r.handoff)+(t?t.slicerName+' · ':stale?r.target+' · ':'')+r.plan.layer.toFixed(2)+' mm · #'+r.number
      return {...r,stale,name,target:t}
    })
    stop()
    release()
    model={raw,mesh,sourceSha256:doc.sourceSha256,name:doc.modelName,
      design:doc.design,fit:doc.fit,colours:cornerColours(doc.design)}
    plan=next;view=ready;target=chosen;otherId=undefined
    presets.reset(doc.presets)
    edition=chosen?.id===doc.target&&doc.presets?.some(s=>s.id===doc.edition&&!s.historical)?doc.edition:null
    revision++;history=[];future=[];results=rows;trials=recordRuns([],rows,historyLimit);ordinal=Math.max(0,...rows.map(r=>r.number))
    lastMatrix=null
    Object.assign(state,{mode:'prepare',docs:[],inputs:[],token:null,report:null,insights:null,active:0})
    chat.reset()
    render()
    if ((chosen?.id??'prusa-ender3')!==doc.target) notice('Saved target unavailable. Open with the original slicer setup to restore it.')
    else if (rows.some(r=>r.stale)) notice('Some saved setups changed. Historical slices remain in the project log.')
  }
  function lock() {
    // The progress overlay blocks the pointer. Also lock the keyboard and
    // native selectors until all pending reads have committed or failed.
    const flag=busy()
    for (const node of document.querySelectorAll('header,main,footer')) node.inert=flag
    for (const node of document.querySelectorAll('.preparing #rail select,.preparing .pairStart,.preparing .matrixStart')) {
      if (flag && !node.disabled) {node.dataset.paused='true';node.disabled=true}
      else if (!flag && node.dataset.paused) {delete node.dataset.paused;node.disabled=false}
    }
    if (active()) sliceBtn.disabled=flag||!!model&&!selected()&&!!blocked(target)
  }
  function wait(flag,caption='') {
    inFlight=flag
    lock()
    document.body.classList.toggle('building',flag)
    document.body.dataset.operation=caption
    chat.update()
  }
  function release() {
    chart?.dispose()
    chart=null;shown=null
  }
  async function load(file,revisionOfProject=false) {
    if (!file||busy()) return
    const ext=/\.(stl|3mf|step|stp)$/i.exec(file.name)?.[1].toLowerCase()
    if (!ext || file.size>(ext==='stl'?8:16)*1024**2)
      return notice('Choose an STL up to 8 MiB, or a 3MF or STEP up to 16 MiB.')
    wait(true,'Reading the mesh…')
    try {
      let raw=new Uint8Array(await file.arrayBuffer()),design
      if (ext!=='stl') {
        const {data,...details}=await window.inspectDesign({format:ext==='stp'?'step':ext,data:raw.toBase64()})
        design=details
        raw=Uint8Array.fromBase64(data)
      }
      const mesh=parseSTL(raw)
      const sourceSha256=await sha(raw)
      const colours=cornerColours(design)
      const next=initialPlan()
      const ready=preview(mesh,next,target)
      if (design) {
        if (sourceSha256!==design.sourceSha256) throw Error('Derived mesh identity mismatch.')
        const accept=await designReview(design,true)
        await window.useDesign({token:design.token,accept})
        if (!accept) return
      }
      stop()
      release()
      projects.reset(revisionOfProject?projects.head():undefined)
      presets.reset()
      edition=null
      projects.changed()
      model={raw,sourceSha256,mesh,design,colours,name:cleanName(file.name).trim()||'Model'}
      plan=next;view=ready
      revision++;history=[];future=[];results=[];trials=[];ordinal=0;lastMatrix=null
      // A fresh mesh is never silently paired with an old toolpath.
      Object.assign(state,{mode:'prepare',docs:[],inputs:[],token:null,report:null,insights:null,active:0})
      chat.reset()
      render()
    } catch(e) {
      notice('Couldn’t open '+ext.toUpperCase()+'. '+(e.message||'Check the file.').slice(0,155))
    } finally {wait(false)}
  }
  function openFile(file) {
    if (model) {
      const d=dialog('Replace the model?',el('p',{},'This clears unsaved edits, slices and chat. Saved revisions stay on disk. Replace model starts a new project.'),
        projects.head()?button('New design revision',()=>{d.close();void load(file,true)},{class:'secondary'}):null,
        button('Replace model',()=>{d.close();void load(file)},{class:'primary'}))
    } else void load(file)
  }
  input.onchange=()=>{if (input.files[0]) openFile(input.files[0])}
  async function demo() {
    if (busy()) return
    let file
    wait(true,'Opening the example…')
    try {
      const raw=Uint8Array.fromBase64(await window.exampleMesh())
      file=new File([raw],'Vortex-42-side.stl')
    } catch { notice('Example unavailable. Open a local STL instead.') }
    finally {wait(false)}
    if (file) openFile(file)
  }
  function step(next,how,to=target,version=edition) {
    if (busy()) return
    if (!model) {target=to;paint();return}
    try {
      const checked=checkedPlan(next)
      if (same(checked,plan)&&to===target&&edition===version) {paint();return}
      const nextView=same(checked.rotation,plan.rotation)&&checked.scale===plan.scale?
        {...view,inside:fits(view.size,to)}:preview(model.mesh,checked,to)
      if (how==='undo') {future.push({plan,target,edition});history.pop()}
      else {
        history=[...history.slice(-49),{plan,target,edition}]
        if (how==='redo') future.pop()
        else future=[]
      }
      projects.changed()
      plan=checked;view=nextView;target=to;edition=version;displayedPaint=null;revision++
      chat.changed(how==='undo'?'Reverted to the previous settings.':how==='redo'?'Restored this change.':null)
      paint()
    } catch(e) {notice(e.message);paint()}
  }
  function apply(next) {step(next,'edit')}
  function undo() {if (history.length) step(history.at(-1).plan,'undo',history.at(-1).target,history.at(-1).edition)}
  function redo() {if (future.length) step(future.at(-1).plan,'redo',future.at(-1).target,future.at(-1).edition)}
  function studyOrientations() {
    if (busy()||!model) return
    const before=revision
    void studyPose({mesh:model.mesh,plan,target,apply,current:()=>before===revision&&active()&&!busy()})
  }
  function rotate(axis,degrees) {
    try {apply(propose(model.mesh,plan,{op:'rotate',axis,degrees},target).plan)}
    catch(e){notice(e.message)}
  }
  async function exportModel() {
    if (!model||busy()) return
    try {
      const result=await window.saveMesh(bundle())
      dialog('Posed STL saved',text(result.name),box('hint','New binary STL · millimetres assumed. The original has not been changed. The export folder is shown by the launcher.'),mono('SHA-256 '+result.sha256))
    } catch {notice('Couldn’t save the posed STL. Check the output folder.')}
  }
  function errorMessage(error) {
    const line=String(error.message).split('\n')[0].replace(/^.*?Error:\s*/,'')
    return !line.includes('/')&&line.length<160?line:'The slicer could not complete this job. Check the mesh and limits.'
  }
  async function inspectBatch(batch,mode,slot) {
    if (state.busy) return false
    const items=batch.map(({name,bytes,link,plan,target,sha256,projectSha256,settings,stale,archived,receiptSha256,
      modelSha,scenario,handoff})=>({name,bytes,link,plan,target,sha256,projectSha256,settings,stale,
        archived,receiptSha256,modelSha:scenario?modelSha:model.sourceSha256,scenario,handoff}))
    if (items.some(f=>f.archived)) {
      const alreadyBusy=inFlight
      if (!alreadyBusy) wait(true,'Checking saved toolpaths…')
      try {
        for (const f of items) if (f.archived)
          f.bytes=Uint8Array.fromBase64(await window.readProjectSlice(f.link))
      } catch {
        notice('Saved toolpath unavailable. Check the project files.')
        return false
      } finally {if (!alreadyBusy) wait(false)}
    }
    if (!await analyze(items,'profile',state.rate,slot,mode)) return false
    batch.forEach((r,i)=>{r.receiptSha256??=items[i].receiptSha256;r.facts=sliceFacts(state.docs[i].job)})
    return true
  }
  function inspectEntry(entry,compare=false,peer=results.find(r=>r!==entry&&!r.stale)) {
    return inspectBatch(peer?[peer,entry]:[entry],compare&&peer?'compare':'inspect',peer?1:0)
  }
  function blocked(t) {
    if (!capabilities.slice) return 'Start with a verified local preset to enable slicing.'
    if (model && !fits(view.size,t)) return 'Outside the preparation envelope.'
    return setupIssue(plan,t)
  }
  function slice() {
    if (!model || busy()) return
    const previous=selected()
    if (previous) return inspectEntry(previous)
    return run([target])
  }
  async function colours(swap=false) {
    if (busy()||!model) return
    const origin=projects.saved()
    if (target?.id!=='elegoo-cc2') return dialog('Choose the CC2 profile',
      el('p',{},'Select ElegooSlicer for the Centauri Carbon 2. Only this two-colour route has been verified.'))
    if (!origin) return dialog('Save the current plan',
      el('p',{},'A two-colour handoff starts from a saved revision. Save the model, pose and CC2 settings first.'),
      button('Open projects',()=>projects.menu(),{class:'primary'}))
    const before=revision
    wait(true,'Checking both colour assignments…')
    try {
      const request={revision:origin.id,swap,input:{...bundle(),target:target.id,edition}}
      const {review,token}=await window.reviewPainted(request)
      if (before!==revision||!active()||review.revision!==origin.id) return
      paintDialog(review,{change:()=>colours(!swap),confirm:()=>{
        if (revision===before&&projects.saved()?.id===origin.id)
          void run([target],{revision:origin.id,swap,token})
      }})
    } catch(error) {
      dialog('Colour handoff unavailable',el('p',{},errorMessage(error)),
        box('hint','Standard slicing uses one flattened mesh without paint. The original design stays in the project.'))
    } finally {wait(false)}
  }
  function restoreSlice(entry) {
    step(entry.plan,'restore',entry.target,entry.edition??null)
    displayedPaint=entry.handoff?entry.link:null
    paint()
  }
  async function run(batch,painted=null) {
    if (!model || busy() || batch[0]!==target || batch.some(blocked)) return
    const pair=batch.length===2
    if (pair && batch[1]!==secondary()) return
    const before=revision, data=bundle(), entries=[]
    wait(true)
    try {
      // Lock one source and plan across both calls. Neither goes into history
      // until a single native analysis has accepted both links and hashes.
      for (const t of batch) {
        const label=pair?(entries.length?'B':'A')+' · ':''
        document.body.dataset.operation=label+'Slicing locally in '+engine(t)+'…'
        const version=t===target?edition:null
        const input=t?{...data,target:t.id,edition:version}:data
        const result=painted?await window.slicePainted({...painted,input}):await window.slicePlate(input)
        const bytes=Uint8Array.fromBase64(result.bytes)
        if (revision!==before || !result.link || (t && result.target!==t.id) ||
            await sha(bytes)!==result.sha256) throw Error('Slice identity mismatch. Try again.')
        const number=ordinal+entries.length+1
        const name=paintName(result.handoff)+(t?t.slicerName+' · ':'')+plan.layer.toFixed(2)+' mm · #'+number
        const {sha256,link,projectSha256,settings}=result
        entries.push({number,name,plan,target:t,bytes,sha256,link,projectSha256,settings,
          edition:version,native:result.native,handoff:result.handoff})
      }
      document.body.dataset.operation='Reading toolpaths in Blood…'
      const ok=pair?await inspectBatch(entries,'compare',0):await inspectEntry(entries[0])
      if (!ok) {
        projects.failed(batch,plan,'Native analysis did not accept this slice.')
        return
      }
      projects.changed()
      displayedPaint=painted?entries[0].link:null
      ordinal+=entries.length
      results=recent(results,entries)
      trials=recordRuns(trials,entries,historyLimit)
      lastMatrix=null
      const f=entries[0].facts
      chat.changed(pair?'Compared '+engine(batch[0])+' and '+engine(batch[1])+' for '+printer(target)+'.':
        f.layerCount+' layers · '+compactTime(f.declaredSeconds)+' slicer estimate. Ask about this slice or change the setup to compare.')
    } catch(e) {projects.failed(batch,plan,errorMessage(e));notice((pair?'Comparison stopped. ':'')+errorMessage(e))}
    finally {wait(false);if (active()) paint()}
  }

  function matrix() {
    if (!model || busy()) return
    // Rebuild the table from accepted slices without running the engines.
    // Never carry a failed retry into a different pose.
    const available=()=>results.filter(r=>!r.handoff&&!r.stale && r.target && samePose(r.plan,plan))
      .sort((a,b)=>a.number-b.number)
    const current=available()
    const retain=lastMatrix?.model===model && lastMatrix.ordinal===ordinal &&
      samePose(lastMatrix.plan,plan) && lastMatrix.rows.every(r=>!r.entry || current.includes(r.entry))
    const previous=retain?lastMatrix.rows:current
      .map(entry=>({entry,plan:entry.plan,target:entry.target}))
    openMatrix({name:model.name,size:view.size,targets,plan,previous,available,run:runMatrix,
      inspect:entries=>{
        const a=entries[0]
        step(a.plan,'restore',a.target,a.edition??null)
        return inspectBatch(entries,entries.length===2?'compare':'inspect',0)
      }})
  }
  async function runMatrix(rows,stopped,started) {
    if (!model || busy() || !rows.length || rows.length>historyLimit) return
    const before=revision
    wait(true,'Running the slicer matrix…')
    try {
      const data=bundle()
      const posed=await sha(writeSTL(view.vertices))
      for (const row of rows) {
        if (stopped() || revision!==before) break
        if (row.entry) continue
        const {target:t,plan:choice}=row
        row.error=null
        started(row)
        try {
          const version=t===target?edition:null
          const item=await window.sliceMatrixRow({...data,plan:choice,target:t.id,edition:version})
          const {facts,link,sha256,projectSha256,receiptSha256,settings}=item
          const bytes=Uint8Array.fromBase64(item.bytes)
          if (before!==revision || !link || item.target!==t.id || item.posedSha256!==posed ||
              item.sourceSha256!==model.sourceSha256 || !same(item.plan,choice) ||
              !/^[a-f0-9]{64}$/.test(receiptSha256) || await sha(bytes)!==sha256 ||
              !facts?.layerCount || results.some(r=>r.link===link))
            throw Error('Slice identity mismatch. Try again.')
          const number=++ordinal
          const name=t.slicerName+' · '+choice.layer.toFixed(2)+' mm · #'+number
          row.entry={number,name,plan:choice,target:t,bytes,sha256,link,projectSha256,receiptSha256,settings,facts,
            edition:version,native:item.native}
          results=recent(results,[row.entry])
          trials=recordRuns(trials,[row.entry],historyLimit)
          projects.changed()
        } catch(e) {
          row.error=errorMessage(e)
          projects.failed([t],choice,row.error)
        }
      }
      lastMatrix={model,plan,ordinal,rows}
      chat.changed('Slicer matrix · '+rows.filter(row=>row.entry).length+' of '+rows.length+' jobs ready.')
    } catch(e) {
      for (const row of rows) if (!row.entry && !row.error) {
        row.error=errorMessage(e)
        projects.failed([row.target],row.plan,row.error)
      }
      lastMatrix={model,plan,ordinal,rows}
    } finally {wait(false);paint()}
  }

  function go(mode) {
    if (busy()) return
    const r=selected()
    if (mode!=='prepare' && active() && model) {
      if (!r) return
      // External imports can temporarily replace either side in Inspect.
      // Returning through Prepare must restore the chosen plate's slices,
      // not reuse an unrelated file that happens to occupy the other slot.
      const slot=state.inputs.findIndex(f=>f.link===r.link)
      const clean=!!state.token && state.inputs.length===state.docs.length &&
        state.inputs.every(retained)
      if (slot<0 || !clean || (mode==='compare' && state.inputs.length!==2))
        return void inspectEntry(r,mode==='compare')
      state.active=slot
    }
    workspace(mode)
  }
  function copyExport(project=false) {
    if (busy()) return
    if (state.playing) state.play()
    state.tape?.pause()
    const d=state.docs[state.active], file=state.inputs[state.active]
    if (file?.archived||!file?.link||!d||!state.token||d.job.state==='invalid') return
    const hash=project?file.projectSha256:d.job.sha256
    if (!hash) return
    const save=button(project?'Save unchanged 3MF':'Save unchanged export',async ev=>{
      if (!ev.isTrusted || busy() || file!==state.inputs[state.active]) return
      save.disabled=true
      try {
        const copy=project?window.exportProject:window.exportSlice
        const item=await copy({link:file.link,sha256:hash})
        dialog(project?'Slicer project saved':'Slicer export saved',text(item.name),box('hint',engine(file.target)+' output · byte for byte · saved in the private export folder. No printer connected.'),mono('SHA-256 '+item.sha256))
      } catch { dialog('Export unavailable','The slice is no longer available, or the private folder cannot be written.') }
    },{class:'primary'})
    dialog(project?'Save 3MF for review?':'Save G-code for review?',text(d.name+' · '+printer(file.target)+' · '+engine(file.target)),
      project?box('hint','This slicer project can contain geometry, settings, metadata and toolpaths. Check its contents before sharing.'):null,
      el('p',{},'Save an unchanged copy of the local slicer output. Nothing is sent to a printer.'),
      box('hint','Analysis: '+d.job.state+' · '+d.job.issues.length+' findings. This is not print clearance. Verify the printer, material and settings separately.'),
      mono('SHA-256 '+hash),save)
  }
  function askAbout(link) {
    const r=results.find(item=>item.link===link)
    if (!r) return notice('That result is no longer in the plate history.')
    if (r.stale) return notice('Historical setup unavailable. Return to Prepare for the active model.')
    if (r!==selected()) step(r.plan,'restore',r.target,r.edition??null)
    go('prepare')
    chat.focus()
  }
  function fields() {
    const field=(label,v,min,max,on)=>{
      const elem=el('input',{type:'number',min,max,step:'any',value:round(v),'aria-label':label,
        onchange:()=>{
          if (elem.value===''||!elem.checkValidity()) {notice('Enter a value between '+min+' and '+max+'.');elem.value=round(v);return}
          on(elem.valueAsNumber)
        },onkeydown:e=>{if (e.key==='Enter')elem.blur()}})
      return elem
    }
    const inputs=axes.map((a,i)=>el('label',{class:'axisItem '+a},a,
      field('Rotation '+a+' degrees',plan.rotation[i],-360,360,n=>{
        const rotation=plan.rotation.slice();rotation[i]=n;apply({...plan,rotation})
      }),span('','°')))
    return box('poseBar',
      box('between',box('eyebrow','Model transform'),
        box('tools',button('Undo',undo,{disabled:!history.length},glyph('undo',16),'Undo'),
          iconButton('redo','Redo',redo,{disabled:!future.length}),
          button('Reset model',()=>apply({...plan,rotation:[0,0,0],scale:1}),{},'Reset'))),
      box('poseValues',...inputs,el('label',{class:'axisItem scaleItem'},'Scale',
        field('Uniform scale percent',plan.scale*100,1,1000,n=>apply({...plan,scale:n/100})),span('','%')),
        button('Save posed STL',exportModel,{class:'secondary saveStl'},glyph('export',16),'Save STL')))
  }
  function profileDetails() {
    if (!target) return dialog('Local slicing profile',text('Creality Ender-3 · PLA · 0.40 mm'),
      el('p',{},'PrusaSlicer 2.9.2 uses three perimeters, grid infill and a fixed 0.20 mm first layer.'),
      el('p',{},'Studio treats STL coordinates as millimetres, turns the model around X, Y and Z in order, centers it in XY and seats it at Z = 0.'),
      el('p',{},'The 215 × 215 × 250 mm preparation envelope checks the part. Verify supports and clearance separately.'),
      box('hint','Import profiles are separate. No printer is connected.'))
    const peer=secondary()
    dialog('Local slicing profile',
      text(printer(target)+' · '+target.material+' · '+target.nozzleMm.toFixed(2)+' mm nozzle'),
      ...[target,...(peer?[peer]:[])].map((t,i)=>box('stack',
        text((peer?(i?'B · ':'A · '):'')+engine(t)),
        span('hint','First layer '+t.firstLayerMm.toFixed(2)+' mm · layers '+
          t.layers.join(', ')+' mm · infill '+t.fills.join(', ')+'% · '+
          (t.supports?'supports optional':'supports unavailable')))),
      target.buildMm?row('Printer build volume',mm3(target.buildMm)):null,
      target.bedType?row('Plate',target.bedType):null,
      row('Preparation envelope',mm3(target.envelopeMm)),
      el('p',{},'The centered envelope checks the part only. Verify exclusions, supports and clearance in the exported job.'),
      el('p',{},'Studio treats STL coordinates as millimetres, turns the model around X, Y and Z in order, centers it in XY and seats it at Z = 0.'),
      el('p',{},peer?'Both external slicers receive the same posed STL and requested settings. Each uses its own printer and process profiles, which can also affect the result.':
        'The selected slicer runs as a separate local process.'),
      box('hint','Import profiles are separate. No printer is connected.'))
  }
  function targetPane() {
    const details=button('View profile details',profileDetails,{class:'setupDetails'},'Profile details',glyph('down',13))
    if (!target) return section('Print setup',
      box('with-icon',glyph('printer'),text(printer())),box('with-icon',glyph('layers'),engine()),
      row('Nozzle','0.40 mm'),box('with-icon',glyph('spool'),'PLA · 1.75 mm'),details,presets.control(target,model))
    const peer=secondary()
    const changePrinter=value=>{
      const available=targets.filter(t=>t.printer===value)
      const next=available.find(t=>t.slicer===target.slicer) ?? available[0]
      presets.switchTarget(next)
    }
    const field=(label,input)=>el('label',{class:'setupChoice targetChoice'},span('',label),input)
    const printers=[...new Map(targets.map(t=>[t.printer,printer(t)]))]
    const primary=targets.filter(t=>t.printer===target.printer)
    const choices=ts=>ts.map(t=>[t.id,t.slicerName])
    const issue=blocked(target) || (peer && blocked(peer))
    return section('Print setup',
      field('Printer · '+target.printer.toUpperCase(),select('Printer',target.printer,printers,changePrinter)),
      field(peer?'Slicer A · single slice':'Slicer',select(peer?'Slicer A':'Slicer',target.id,choices(primary),id=>
        presets.switchTarget(primary.find(t=>t.id===id)))),
      peer?field('Slicer B',select('Slicer B',peer.id,choices(alternatives()),id=>{
        if (!busy()) {otherId=id;paint()}
      })):null,
      peer?button('Slice & compare',()=>run([target,peer]),{class:'pairStart secondary',disabled:!model||!!issue},
        glyph('compare',16),'Slice & compare'):null,
      capabilities.slice && targets.length?button('Slicer matrix',matrix,
        {class:'matrixStart secondary',disabled:!model},glyph('workshop',16),'Slicer matrix'):null,
      span(issue?'caution':'muted',issue || (peer?'Same pose and settings':'One local slicer available')),
      box('between profileSummary',span('',target.material+' · '+target.nozzleMm.toFixed(2)+' mm'),details),
      presets.control(target,model))
  }
  function pane() {
    function field(label,key,options,format) {
      const values=options.includes(plan[key])?options:[...options,plan[key]]
      const control=select(label,String(plan[key]),values.map(v=>[String(v),format(v)]),
        value=>apply({...plan,[key]:values.find(v=>String(v)===value)}))
      if (values!==options) {
        control.lastChild.disabled=true
        control.setAttribute('aria-invalid','true')
      }
      control.disabled=!model || values.length===1
      return el('label',{class:'setupChoice'},span('',label),control)
    }
    const setup=section('Slice settings',
      field('Layer height','layer',target?.layers??layers,x=>x.toFixed(2)+' mm'),
      field('Infill','infill',target?.fills??fills,n=>n+'%'),
      field('Supports','support',target?.supports===false?[false]:[false,true],b=>b?'On':'Off'),
      span('muted','First layer · '+(target?.firstLayerMm??.2).toFixed(2)+' mm'))
    setup.classList.add('slicingSetup')
    const object=section('Build plate',box('with-icon',glyph('layers'),'Plate 01'),
      model?button('Choose replacement',chooseFile,{class:'partName',title:model.name},glyph('cube'),text(model.name),glyph('down',13)):
        button('Choose a model',chooseFile,{class:'partName'},glyph('plus'),'Add a model'),
      model?box('partInfo',text(mm3(view.size)),span('muted',(model.mesh.length/9).toLocaleString('en-US')+' triangles · '+(model.design?.info.format??'STL')),
        model.design?button('Source details',()=>designReview(model.design),{class:'sourceDetails'},'Geometry only · Source details'):null,
        model.design?.info.format==='3MF'&&typeof window.reviewPainted==='function'?
          button('Review two colours',()=>colours(),{class:'sourceDetails'},'Review two colours'):null,
        model.fit?button('Review fit',projects.fit,{class:'sourceDetails'},'Review fit · '+(model.fit.widthUm/1000).toFixed(3)+' mm slot'):null,
        span(view.inside?'approved':'caution',view.inside?'Within bounds':'Out of bounds'),
        view.base===0?span('caution','No flat bed contact'):null):span('muted','STL ≤ 8 MiB · 3MF or STEP ≤ 16 MiB'))
    const r=selected()
    const recent=results.filter(r=>!r.stale)
    const archive=section('Recent slices',...(recent.length?recent.map(entry=>
      box('historyLine',button('Restore '+entry.name,()=>restoreSlice(entry),
        {class:'pastSlice','aria-pressed':entry===r},
        box('stack',text(entry.name),entry.target?span('',printer(entry.target)):null,
          span('',entry.facts.layerCount+' layers · '+compactTime(entry.facts.declaredSeconds)))),
        entry.handoff?iconButton('file','Review assignments for '+entry.name,()=>paintDialog(entry.handoff,{entry})):null,
        r&&entry!==r?iconButton('compare','Compare current slice with '+entry.name,()=>inspectEntry(r,true,entry)):null)):
      [span('muted','Slices appear here as you work.')]))
    return [object,targetPane(),setup,archive]
  }
  function initial() {
    const mark=box('wirePlate',...Array.from({length:6},()=>el('i')),glyph('plus',38))
    return box('startPlate',mark,box('eyebrow','Local workspace'),
      el('h1',{},'Start with a model'),
      el('p',{},'Drop an STL, 3MF or STEP here to prepare a plate.'),
      button('Open model',chooseFile,{class:'primary openStl'},glyph('import',19),'Open model'),
      box('tools',
        capabilities.example?button('Try Vortex 42',demo,{class:'trySample'},glyph('cube',16),'Try Vortex 42'):null,
        button('Fit coupon',projects.fit,{class:'trySample'},glyph('fit',16),'Fit coupon')))
  }
  function paint() {
    if (!active()) return
    const stage=$('#stage')
    if (shown!==model) {
      release()
      stage.replaceChildren()
      if (model) {
        const viewport=box('plateCanvas')
        stage.append(viewport)
        try {chart=plate(viewport)}
        catch {
          viewport.replaceChildren(box('startPlate',glyph('cube',86),text('3D preview unavailable'),span('muted','Dimensions and local slicing remain available.')))
        }
        stage.append(box('modes prepModes',
          button('Reset orbit',()=>chart?.reset(),{},glyph('orbit'),'Orbit'),
          button('Top view',()=>chart?.top(),{},'Top'),
          button('Fit view',()=>chart?.reset(),{},glyph('fit',16),'Fit'),
          button('Compare orientations',studyOrientations,{},glyph('cube',16),'Orientations')),
          box('toolbar prepTurns',...axes.map(a=>button('Rotate '+a+' by 90 degrees',()=>rotate(a,90),{class:a},a+'↻'))),
          box('plateStatus'))
        chart?.set(view,plan,false,target?.envelopeMm,model.colours)
        shown=model
      } else stage.append(initial())
    }
    if (model) {
      chart?.set(view,plan,true,target?.envelopeMm,model.colours)
      $('.plateStatus').replaceChildren(glyph('cube',15),span('',mm3(view.size)))
    }
    $('#rail').replaceChildren(...pane())
    $('#transport').replaceChildren(model?fields():box('startOptions',
      button('Open G-code',()=>open(),{class:'secondary'},glyph('file'),'Open G-code'),
      button('View UI studies',()=>study('Prepare'),{class:'secondary'},glyph('layers'),'Design studies')))
    if (!chat.node.isConnected) $('#inspector').replaceChildren(chat.node)
    $('#project').replaceChildren(glyph('cube'),text(projects.caption()||model?.name||'Projects'),glyph('down',14))
    $('#project').onclick=projects.menu
    const r=selected()
    sliceBtn.replaceChildren(glyph(r?'layers':model?'cut':'import'),r?'Inspect slice':model?'Slice plate':'Open model')
    sliceBtn.setAttribute('aria-label',r?'Inspect slice':model?'Slice plate':'Import model')
    sliceBtn.onclick=model?slice:chooseFile
    lock()
    sliceBtn.title=!model?'Choose an STL, 3MF or STEP':blocked(target)||
      (r?'Reopen the matching slice':'Slice plate with '+engine(target))
    if (r && recentCount()>1) $('.poseBar .eyebrow').replaceChildren(button('Compare slices',()=>go('compare'),{},glyph('compare'),'Compare slices'))
    $('footer').replaceChildren(glyph('branch',16),button('Local projects',projects.menu,{},projects.caption()?'Projects · '+projects.caption().slice(0,18):'Projects'),span('divider'),
      text(!model?'LOCAL':r?'SLICED':'PREPARE'),span('',!model?'No printer connected':r?'Slicer estimate · '+compactTime(r.facts.declaredSeconds):
        model.design?model.design.info.format+' · geometry only':'STL · millimetres assumed'),
      span('grow'),button('Import G-code',()=>open(),{},glyph('import',15),'Import G-code'),mono('PREPARE / mm'))
    chat.update()
    main.header()
  }
  function mount() {
    // Reattach the same conversation, but release graphics across workspaces.
    shown=undefined
    if (!model) shown=null
    paint()
  }
  function recentCount() {return results.filter(r=>!r.stale).length}
  function nav(name) {
    if (name==='Prepare'||!active()) return false
    if (name==='Inspect') return model?!selected():!state.docs.length
    if (name==='Compare') return model?(!selected()||recentCount()<2):
      !(state.docs.length===2&&state.docs.every(d=>d.job.state!=='invalid'))
    return false
  }
  window.addEventListener('keydown',e=>{
    if (!active()||busy()||$('dialog').open||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)) return
    if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z') {e.preventDefault();if(e.shiftKey)redo();else undo()}
  })
  // A running desktop can be driven by accessibility tools without exposing
  // a local service, a printer, raw source, credentials or an apply method.
  Object.defineProperty(window,'kesshoAgent',{value:Object.freeze({
    version:1,
    snapshot:()=>{
      const c=current()
      if (!c) return null
      const snapshot={revision:c.revision,sourceSha256:c.sourceSha256,...c.facts}
      if (c.target) snapshot.target=c.target.id
      if (c.comparison) {
        const {a,b,samePose,sameSettings,delta}=c.comparison
        const side=({target,plan,slice})=>({target:target?.id??'prusa-ender3',plan,slice})
        snapshot.comparison={a:side(a),b:side(b),samePose,sameSettings,
          insights:state.insights,preferences:c.comparison.preferences,
          bMinusA:{declaredSeconds:delta.declared_s,declaredMicrograms:delta.declared_micro_g}}
      }
      return structuredClone(snapshot)
    },
    propose:packet=>chat.external(structuredClone(packet))
  })})
  return {active,busy,lock,nav,mount,release,sliceBtn,openFile,go,askAbout,copyExport}
}
