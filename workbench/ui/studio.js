import { $,el,box,span,row,section,text,mono,select,button,iconButton,glyph,notice,dialog } from './dom.js'
import { parseSTL } from './mesh.js'
import { initialPlan,checkedPlan,preview,summary,propose,same,mm3,round,compactTime,axes,layers,fills,sliceFacts } from './plan.js'
import { mountChat } from './chat.js'
import { plate } from './plate.js'

async function sha(bytes) {
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
const cleanName=name=>name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,64)||'Model.stl'

export function prepare(main) {
  const capabilities=window.kesshoStudio
  const { state,analyze,render,open,workspace,study,stop }=main
  const input=el('input',{type:'file',id:'stl',accept:'.stl',hidden:true})
  const sliceBtn=button('Slice plate',slice,{class:'primary',id:'sliceNow'})
  document.body.append(input)
  $('.actions').append(sliceBtn)
  let model, revision=0, plan=initialPlan(), view, chart, shown, history=[], future=[], results=[], ordinal=0, inFlight=false
  const matching=p=>results.find(r=>same(r.plan,p))
  const selected=()=>matching(plan)
  const current=()=>model && {
    mesh:model.mesh, sourceSha256:model.sourceSha256, revision,
    facts:summary(model.mesh,plan,view,selected()?.facts)
  }
  const busy=()=>inFlight||state.busy
  const chat=mountChat({current,busy,matching,previous:()=>history.at(-1),apply,undo},capabilities)
  const active=()=>state.mode==='prepare'
  function chooseFile() {if (!busy()) {input.value='';input.click()}}
  function bundle() {
    return {sourceSha256:model.sourceSha256, data:model.raw.toBase64(), plan}
  }
  function wait(flag,caption='') {
    inFlight=flag
    document.body.classList.toggle('building',flag)
    document.body.dataset.operation=caption
    chat.update()
  }
  function release() {
    chart?.dispose()
    chart=null;shown=null
  }
  async function load(file) {
    if (!file||busy()) return
    if (!/\.stl$/i.test(file.name) || file.size>8*1024**2)
      return notice('Choose one binary or ASCII STL up to 8 MiB.')
    wait(true,'Reading the mesh…')
    try {
      const raw=new Uint8Array(await file.arrayBuffer())
      const mesh=parseSTL(raw)
      const sourceSha256=await sha(raw)
      const next=initialPlan()
      const ready=preview(mesh,next)
      stop()
      release()
      model={raw,sourceSha256,mesh,name:cleanName(file.name)}
      plan=next;view=ready
      revision++;history=[];future=[];results=[];ordinal=0
      // A fresh mesh is never silently paired with an old toolpath.
      Object.assign(state,{mode:'prepare',docs:[],inputs:[],token:null,report:null,active:0})
      chat.reset()
      render()
    } catch(e) {
      notice('Couldn’t open STL. '+(e.message||'Check the file.').slice(0,155))
    } finally {wait(false)}
  }
  function openFile(file) {
    if (model) {
      const d=dialog('Replace the model?',el('p',{},'This clears the current pose history, chat and in-memory slices. Your source files and saved reports stay on disk.'),
        button('Replace model',()=>{d.close();void load(file)},{class:'primary'}))
    } else void load(file)
  }
  input.onchange=()=>{if (input.files[0]) openFile(input.files[0])}
  async function demo() {
    if (busy()) return
    try {
      const raw=Uint8Array.fromBase64(await window.exampleMesh())
      openFile(new File([raw],'Vortex-42-side.stl'))
    } catch { notice('Example unavailable. Open a local STL instead.') }
  }
  function step(next,how) {
    if (!model||busy()) return
    try {
      const checked=checkedPlan(next)
      if (same(checked,plan)) {paint();return}
      const nextView=same(checked.rotation,plan.rotation)&&checked.scale===plan.scale?
        view:preview(model.mesh,checked)
      if (how==='undo') {future.push(plan);history.pop()}
      else {
        history=[...history.slice(-49),plan]
        if (how==='redo') future.pop()
        else future=[]
      }
      plan=checked;view=nextView;revision++
      chat.changed(how==='undo'?'Reverted to the previous settings.':how==='redo'?'Restored this change.':null)
      paint()
    } catch(e) {notice(e.message);paint()}
  }
  function apply(next) {step(next,'edit')}
  function undo() {if (history.length) step(history.at(-1),'undo')}
  function redo() {if (future.length) step(future.at(-1),'redo')}
  function rotate(axis,degrees) {
    try {apply(propose(model.mesh,plan,{op:'rotate',axis,degrees}).plan)}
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
  async function inspectEntry(entry,compare=false) {
    if (!entry || state.busy) return false
    const peer=results.find(r=>r!==entry&&!same(r.plan,entry.plan))
    const batch=peer?[peer,entry]:[entry]
    const items=batch.map(r=>({name:r.name,bytes:r.bytes,link:r.link,plan:r.plan,modelSha:model.sourceSha256}))
    const ok=await analyze(items,'profile',state.rate,batch.length-1,compare&&peer?'compare':'inspect')
    if (!ok) return false
    const job=state.docs.at(-1)?.job
    if (!job || job.state==='invalid' || !job.layers.length || !state.docs.at(-1).paths.some(p=>p.fresh) ||
      job.sha256!==entry.sha256) {
      notice('No complete path preview. Review the import findings or try a smaller model.')
      return false
    }
    entry.facts=sliceFacts(job)
    return true
  }
  async function slice() {
    if (!model||busy()||!view.inside||!capabilities.slice) return
    const previous=selected()
    if (previous) {void inspectEntry(previous);return}
    const before=revision
    wait(true,'Slicing locally in PrusaSlicer…')
    try {
      const result=await window.slicePlate(bundle())
      const bytes=Uint8Array.fromBase64(result.bytes)
      if (revision!==before || await sha(bytes)!==result.sha256) throw Error('Stale slice. Try again.')
      const name=plan.layer.toFixed(2)+' mm · #'+(ordinal+1)
      const entry={name,plan,bytes,sha256:result.sha256,link:result.link}
      document.body.dataset.operation='Reading toolpaths in Blood…'
      if (await inspectEntry(entry)) {
        ordinal++
        results=[entry,...results.slice(0,3)]
        chat.changed(entry.facts.layerCount+' layers · '+compactTime(entry.facts.declaredSeconds)+' slicer estimate. Ask about this slice or change the setup to compare.')
      }
    } catch(e) {notice(errorMessage(e))}
    finally {wait(false);if (active()) paint()}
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
        state.inputs.every((f,i)=>f.modelSha===model.sourceSha256 &&
          results.some(v=>v.link===f.link && v.sha256===state.docs[i]?.job.sha256) &&
          state.docs[i]?.job.state!=='invalid')
      if (slot<0 || !clean || (mode==='compare' && state.inputs.length!==2))
        return void inspectEntry(r,mode==='compare')
      state.active=slot
    }
    workspace(mode)
  }
  function copyExport() {
    if (busy()) return
    if (state.playing) state.play()
    state.tape?.pause()
    const d=state.docs[state.active], file=state.inputs[state.active]
    if (!file?.link||!d||!state.token||d.job.state==='invalid') return
    const hash=d.job.sha256
    const save=button('Save unchanged export',async ev=>{
      if (!ev.isTrusted || busy() || file!==state.inputs[state.active]) return
      save.disabled=true
      try {
        const item=await window.exportSlice({link:file.link,sha256:hash})
        dialog('Slicer export saved',text(item.name),box('hint','PrusaSlicer output · byte for byte · saved in the private export folder. Not sent to a printer.'),mono('SHA-256 '+item.sha256))
      } catch { dialog('Export unavailable','The slice is no longer available, or the private folder cannot be written.') }
    },{class:'primary'})
    dialog('Save G-code for review?',text(d.name+' · Ender-3 · PrusaSlicer 2.9.2'),
      el('p',{},'Save an unchanged copy of the local slicer output. Nothing is sent to a printer.'),
      box('hint','Analysis: '+d.job.state+' · '+d.job.issues.length+' findings. This is not print clearance. Verify the printer, material and settings separately.'),
      mono('SHA-256 '+hash),save)
  }
  function askAbout(link) {
    const r=results.find(item=>item.link===link)
    if (!r) return notice('That result is no longer in the plate history.')
    if (!same(plan,r.plan)) {
      history=[...history.slice(-49),plan];future=[]
      plan=r.plan;view=preview(model.mesh,plan);revision++
      chat.changed('Restored '+r.name+'.')
    }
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
  function pane() {
    const group=(label,element)=>el('label',{class:'setupChoice'},span('',label),element)
    const setup=section('Slice settings',
      group('Layer height',select('Layer height',String(plan.layer),layers.map(x=>[String(x),x.toFixed(2)+' mm']),v=>apply({...plan,layer:+v}))),
      group('Infill',select('Infill',String(plan.infill),fills.map(n=>[String(n),n+'%']),v=>apply({...plan,infill:+v}))),
      group('Supports',select('Supports',String(plan.support),[['false','Off'],['true','On']],v=>apply({...plan,support:v==='true'}))),
      span('muted','First layer · 0.20 mm'))
    setup.classList.add('slicingSetup')
    for (const sel of setup.querySelectorAll('select')) sel.disabled=!model
    const object=section('Build plate',box('with-icon',glyph('layers'),'Plate 01'),
      model?button('Replace STL',chooseFile,{class:'partName',title:model.name},glyph('cube'),text(model.name),glyph('down',13)):
        button('Choose a model',chooseFile,{class:'partName'},glyph('plus'),'Add a model'),
      model?box('partInfo',text(mm3(view.size)),span('muted',(model.mesh.length/9).toLocaleString('en-US')+' triangles · STL'),
        span(view.inside?'approved':'caution',view.inside?'Within bounds':'Out of bounds'),
        view.base===0?span('caution','No flat bed contact'):null):span('muted','One STL · up to 8 MiB'))
    const printer=section('Print setup',box('with-icon',glyph('printer'),text('Creality Ender-3')),
      box('with-icon',glyph('layers'),'PrusaSlicer 2.9.2'),row('Nozzle','0.40 mm'),
      box('with-icon',glyph('spool'), 'PLA · 1.75 mm'),
      button('View profile details',()=>dialog('Local slicing profile',text('Creality Ender-3 · PLA · 0.40 mm'),
        el('p',{},'PrusaSlicer 2.9.2 runs as a separate local process. This is a single-printer preset with three perimeters, grid infill and a fixed 0.20 mm first layer.'),
        el('p',{},'STL has no units or verified paint. Geometry is read as millimetres. The origin is centred in XY and the model is seated at Z = 0. Axis angles are applied X, then Y, then Z.'),
        el('p',{},'The 215 × 215 × 250 mm preparation envelope is a conservative part check, not a clearance test for every support. No mesh repair, strength or physical fit is guaranteed. Verify the slicer result.'),
        box('hint','The other G-code profiles under Inspect are import profiles, not slicing presets. No printer is connected.')),
        {class:'setupDetails'},'Profile details',glyph('down',13)))
    const archive=section('Recent slices',...(results.length?results.map(entry=>
      button('Restore '+entry.name,()=>apply(entry.plan),{class:'pastSlice','aria-pressed':entry===selected()},
        box('stack',text(entry.name),span('',entry.facts.layerCount+' layers · '+compactTime(entry.facts.declaredSeconds))),glyph('prev',13))):
      [span('muted','Slices appear here as you work.')]))
    return [object,printer,setup,archive]
  }
  function initial() {
    const mark=box('wirePlate',...Array.from({length:6},()=>el('i')),glyph('plus',38))
    return box('startPlate',mark,box('eyebrow','Local workspace'),
      el('h1',{},'Start with a model'),
      el('p',{},'Drop an STL here to prepare and slice it.'),
      button('Open STL',chooseFile,{class:'primary openStl'},glyph('import',19),'Open STL'),
      capabilities.example?button('Try Vortex 42',demo,{class:'trySample'},glyph('cube',16),'Try Vortex 42'):null)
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
          button('Fit view',()=>chart?.reset(),{},glyph('fit',16),'Fit')),
          box('toolbar prepTurns',...axes.map(a=>button('Rotate '+a+' by 90 degrees',()=>rotate(a,90),{class:a},a+'↻'))),
          box('plateStatus'))
        chart?.set(view,plan,false)
        shown=model
      } else stage.append(initial())
    }
    if (model) {
      chart?.set(view,plan)
      $('.plateStatus').replaceChildren(glyph('cube',15),span('',mm3(view.size)))
    }
    $('#rail').replaceChildren(...pane())
    $('#transport').replaceChildren(model?fields():box('startOptions',
      button('Open G-code',()=>open(),{class:'secondary'},glyph('file'),'Open G-code'),
      button('View UI studies',()=>study('Prepare'),{class:'secondary'},glyph('layers'),'Design studies')))
    if (!chat.node.isConnected) $('#inspector').replaceChildren(chat.node)
    $('#project').replaceChildren(glyph('cube'),text(model?.name||'New project'),glyph('down',14))
    $('#project').onclick=chooseFile
    const r=selected()
    sliceBtn.replaceChildren(glyph(r?'layers':model?'cut':'import'),r?'Inspect slice':model?'Slice plate':'Open STL')
    sliceBtn.setAttribute('aria-label',r?'Inspect slice':model?'Slice plate':'Import STL')
    sliceBtn.onclick=model?slice:chooseFile
    sliceBtn.disabled=!!model&&(!view.inside||!capabilities.slice)
    sliceBtn.title=!model?'Choose an STL':!view.inside?'Outside the preparation envelope':
      !capabilities.slice?'Start with a verified local preset to enable slicing':r?'Reopen the matching slice':'Slice plate with PrusaSlicer'
    if (r && results.length>1) $('.poseBar .eyebrow').replaceChildren(button('Compare slices',()=>go('compare'),{},glyph('compare'),'Compare slices'))
    $('footer').replaceChildren(glyph('branch',16),span('','Kessho · Studio'),span('divider'),
      text(!model?'LOCAL':r?'SLICED':'PREPARE'),span('',!model?'No printer connected':r?'Slicer estimate · '+compactTime(r.facts.declaredSeconds):'STL · millimetres assumed'),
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
  function nav(name) {
    if (name==='Prepare'||!active()) return false
    if (name==='Inspect') return model?!selected():!state.docs.length
    if (name==='Compare') return model?(!selected()||results.length<2):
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
      return c?structuredClone({revision:c.revision,sourceSha256:c.sourceSha256,...c.facts}):null
    },
    propose:packet=>chat.external(structuredClone(packet))
  })})
  return {active,busy,nav,mount,release,sliceBtn,openFile,go,askAbout,copyExport}
}
