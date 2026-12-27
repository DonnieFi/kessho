import { el, box, span, button, text, select, glyph, iconButton, notice, dialog, grams } from './dom.js'
import { answer, propose, mm3, same, round, preview, checkedPlan, compactTime } from './plan.js'
import { request } from './intent.js'

// Present only the native B − A values. Never subtract two display strings
// or use a matching filename as evidence of shared geometry.
export function compareAnswer(pair) {
  if (!pair?.a?.slice || !pair.b?.slice || !pair.sameSource || !pair.delta)
    return 'No comparison matches the current pose and settings. Choose Slice & compare or select two saved slices in Recent slices.'
  const {a,b,delta}=pair
  const across=a.target?.printer!==b.target?.printer
  const detail=({target,slice},i)=>(i?'B':'A')+' · '+(across?(target?.printerName??'Ender-3')+' · ':'')+
    (target?.slicerName??'PrusaSlicer')+
    ' · '+compactTime(slice.declaredSeconds)+' · '+(slice.declaredGrams==null?'mass unknown':grams(slice.declaredGrams))+' · '+slice.layerCount+' layers.'
  const seconds=delta.declared_s, mass=delta.declared_micro_g
  const time=seconds==null?'Time difference unknown':seconds===0?'Equal estimated time':
    'B estimates '+compactTime(Math.abs(seconds))+(seconds>0?' longer':' less time')
  const material=mass==null?'mass difference unknown':mass===0?'equal estimated mass':
    'B estimates '+grams(Math.abs(mass)/1e6)+(mass>0?' more':' less')
  const changed=[]
  if (across) changed.push('printer')
  if (!pair.samePose) changed.push('pose')
  if (!pair.sameSettings) changed.push('requested settings')
  const scope=changed.length?'Also changed · '+changed.join(', ')+'.':'Native profile defaults can differ.'
  const partial=[a,b].some(x=>x.slice.status==='partial')?' Partial analysis.':''
  return [detail(a,0),detail(b,1),time+'. '+material[0].toUpperCase()+material.slice(1)+'.',
    'Slicer estimates only. '+scope+partial,
    ...new Set(pair.preferences?['time','mass'].map(key=>pair.preferences[key].reason):[])].join('\n')
}

export function mountChat(api, capabilities) {
  let messages=[], token=0, thinking=false, pending, controls
  const mode=select('Assistant mode',capabilities.model?'ai':'offline',
    [...(capabilities.model?[['ai','Qwen 3.5 · Local']]:[]),['offline','Offline tools']],()=>{
      invalidate()
      messages=[]
      update()
    })
  const log=el('div',{class:'chatLog',role:'log','aria-label':'Kessho conversation','aria-live':'polite'})
  const edit=el('textarea',{rows:2,maxLength:600,'aria-label':'Ask Kessho',
    placeholder:'Ask about this model…',onkeydown:e=>{
      if (e.key==='Enter'&&!e.shiftKey&&!e.isComposing) {e.preventDefault();submit()}
    }})
  const send=iconButton('send','Send message',submit,{class:'sendQuestion'})
  const cancel=button('Stop local answer',()=>{
    invalidate()
    update()
    edit.focus()
  },{class:'stopAdvice',hidden:true},'Stop')
  const options=box('suggestions')
  const modeText=span('engineStatus')
  const importChange=button('Review agent proposal',paste,{class:'agentPaste'},glyph('source',15),'Agent proposal')
  const composer=box('askComposer',options,box('chatInput',edit,send,cancel),
    box('between',modeText,importChange))
  const help=()=>dialog('About Ask Kessho',
    el('p',{},'Model facts come from mesh geometry. Layer counts and estimates come from Blood’s reading of the current slice.'),
    capabilities.model?el('p',{},'Qwen 3.5 runs in Ollama on this machine. It receives your question, recent conversation and a numerical summary, not the file, filename, source or printer credentials. The first answer may take about 30 seconds. You can stop a request. AI suggestions can be wrong.'):null,
    el('p',{},'Offline tools work without a model. Try “Will it fit?”, “Rotate X by 90°”, “Set infill to 20%”, “Lay it flat” or “How many layers?”'),
    box('hint','No direct printer access. You review each proposed edit before it takes effect.'))
  const head=box('askHead',box('between',box('with-icon',glyph('spark',21),el('h2',{},'Ask Kessho')),
    iconButton('settings','About the assistant',help)),
    box('between',mode,button('Clear conversation',()=>reset(true),{class:'clearChat'},'Clear')))
  const node=box('askPane',head,log,composer)

  function append(body,label='Kessho',role='assistant',remember=true) {
    const msg=el('article',{class:'message '+role},span('speaker',label),
      typeof body==='string'?el('p',{},body):body)
    log.append(msg)
    while (log.childElementCount>48) log.firstElementChild.remove()
    if (remember && typeof body==='string') messages=[...messages.slice(-3),{role,content:body.slice(0,700)}]
    scroll()
    return msg
  }
  function scroll() { requestAnimationFrame(()=>{log.scrollTop=log.scrollHeight}) }
  function invalidate() {
    token++
    if (thinking) void window.cancelAdvice?.().catch(()=>{})
    thinking=false
    if (pending) {
      pending.replaceWith(span('muted','Previous request closed.'))
      pending=null
    }
    if (controls) {
      controls.replaceWith(span('muted','Preview closed · not applied'))
      controls=null
    }
  }
  function update() {
    if (thinking && api.busy()) invalidate()
    cancel.hidden=!thinking
    send.hidden=thinking
    const ready=!!api.current()
    send.disabled=edit.disabled=thinking||!ready||api.busy()
    importChange.disabled=!ready||api.busy()
    edit.placeholder=ready?'Ask about this model…':'Open a model to begin'
    modeText.textContent=thinking?'First reply can take 30 s':mode.value==='ai'?'On this computer':'No model calls'
    const f=api.current()?.facts
    const choices=!ready?[]:api.current().comparison?['Compare both slices','What’s the size?','Lay it flat']:f.slice?['How many layers?','What’s the size?','Lay it flat']:
      ['Will it fit?', 'Lay it flat','Rotate X by 90°']
    options.replaceChildren(...choices.map(q=>button(q,()=>void submit(q),{disabled:send.disabled})))
  }
  function reset(clear=false) {
    invalidate();messages=[];log.replaceChildren();edit.value=''
    const c=api.current()
    if (!c) {
      log.append(box('chatWelcome',glyph('spark',35),el('h2',{},'A second set of eyes'),
        el('p',{},'Ask about size, plate fit or a different orientation. Review changes before you apply them.'),
        ...['Will it fit on the plate?', 'Lay it flat', 'How long will it take?'].map(q=>box('exampleQuery',q))))
    } else append(clear?'Conversation cleared. What would you like to try?':
      'Your model is '+round(c.facts.size[2])+' mm tall. '+(c.facts.bedFaceAreaMm2===0?
        'No flat faces are resting on the plate. Want to try a different orientation?':
        'I can check the fit or preview a different orientation.'),'Kessho · Geometry','assistant',false)
    update()
  }
  function show(action,via='Kessho',undo=false) {
    const c=api.current()
    if (!c) throw Error('Open a model first.')
    if (api.busy()) throw Error('The plate is busy. Try again after processing finishes.')
    let result
    if (undo) {
      const prev=api.previous()
      if (!prev) throw Error('There’s nothing to undo.')
      const target=api.previousTarget()
      const {size,inside,base}=preview(c.mesh,prev,target)
      const title=target&&target!==c.target?'Restore '+target.printerName+' · '+target.slicerName:'Undo last change'
      result={title,plan:prev,changed:true,size:size.map(round),inside,base}
    } else result=propose(c.mesh,c.facts.plan,action,c.target)
    if (!result.changed) {append('This model is already at that setting.',via);return 'unchanged'}
    if (!result.inside) {append(mm3(result.size)+' is outside the preparation envelope. Nothing changed.',via);return 'outside'}
    const current=c.revision
    const next=result.plan
    const before=c.facts
    const changed=!same(next.rotation,before.plan.rotation)||next.scale!==before.plan.scale
    const pose=next.rotation.map((v,i)=>'XYZ'[i]+' '+round(v)+'°').join('   ')
    const ok=button('Apply change',ev=>{
      if (!ev.isTrusted) return
      if (api.current()?.revision!==current || api.busy() || controls!==buttons) {
        notice('That preview expired. Ask again.');return
      }
      controls=null
      buttons.replaceWith(span('approved','Applied · '+result.title))
      if (undo) api.undo()
      else api.apply(next)
      append('Now '+mm3(result.size)+'. '+(api.current()?.facts.slice?'The matching slice is available.':capabilities.slice?'Ready to slice.':'Save this pose as an STL.'),'Kessho · Geometry')
    },{class:'primary applyPlan'},glyph('check',16),'Apply change')
    const buttons=box('proposalButtons',ok,button('Cancel preview',()=>{
      buttons.replaceWith(span('muted','Cancelled · pose unchanged'))
      controls=null
    },{class:'quiet'},'Cancel'))
    controls=buttons
    const body=box('actionPreview',text(result.title),
      changed && box('poseHint',pose),
      changed && box('changeLine',span('','Height'),text(round(before.size[2])+' → '+round(result.size[2])+' mm')),
      changed && box('changeLine',span('','Contact ≈'),text(Math.round(before.bedFaceAreaMm2)+' → '+Math.round(result.base)+' mm²')),
      !changed && span('muted',next.layer+' mm · '+next.infill+'% · supports '+(next.support?'on':'off')),
      action?.op==='lay_flat' && span('muted','Checks the current pose and six axis directions. Height first, then bed contact.'),
      buttons)
    append(body,via+' · Preview','assistant',false)
    return 'review'
  }
  function whatIf(c,action) {
    const alt=propose(c.mesh,c.facts.plan,action,c.target)
    const values={...c.facts,plan:alt.plan,size:alt.size,bedFaceAreaMm2:alt.base,
      fitsEnvelope:alt.inside,slice:api.matching(alt.plan)?.facts ?? null}
    return 'What if: '+alt.title+'? '+mm3(values.size)+' · '+
      (values.fitsEnvelope?'within bounds':'outside the preparation envelope')+
      ' · about '+values.bedFaceAreaMm2+' mm² of flat contact. '+
      (values.slice?answer(values,'slice'):'Slice that setup for a time or material estimate.')+' Nothing changed.'
  }
  async function submit(value) {
    if (send.disabled) return
    const query=(typeof value==='string'?value:edit.value).trim()
    if (!query) return
    const c=api.current()
    if (!c) return
    invalidate()
    edit.value=''
    const thread=messages.slice()
    append(query,'You','user')
    const serial=token
    let result=request(query), via='Kessho'
    if (result.model && mode.value==='ai') {
      thinking=true;update()
      pending=append('Thinking on this computer…','Qwen 3.5 · Local','assistant',false)
      try { result=await window.localAdvice({query,facts:c.facts,thread,target:c.target?.id}) }
      catch { result={unavailable:true} }
      if (serial!==token || c.revision!==api.current()?.revision) return
      pending.remove();pending=null;thinking=false;update()
      via='Qwen 3.5'
    }
    try {
      if (result.hypothetical) append(whatIf(c,result.hypothetical),'Kessho · What if')
      else if (result.choose) append('Which orientation? Try “Lay it flat” or name an axis and angle, such as “Rotate X by 90°”.')
      else if (result.action || result.undo) show(result.action,via,result.undo)
      else if (result.topic==='compare') append(compareAnswer(c.comparison),'Kessho · Comparison','assistant',false)
      else if (result.topic) append(answer(c.facts,result.topic),via+(result.topic==='slice'?' · Slice':' · Model'))
      else if (result.text) append(result.text,via==='Kessho'?via:via+' · AI guidance · no edits')
      else append((result.unavailable?'Local AI didn’t return a usable answer. ':'')+answer(c.facts,'help'),'Offline tools')
    } catch (e) { append(e.message+' No change made.','Kessho') }
    if (!edit.disabled && document.activeElement===document.body) edit.focus({preventScroll:true})
  }
  function external(packet) {
    const c=api.current()
    const target=c?.target?.id ?? 'prusa-ender3'
    const matches=packet?.schema==='kessho.proposal/2'
      ? Object.keys(packet).length===5 && packet.target===target
      : packet?.schema==='kessho.proposal/1' && Object.keys(packet).length===4 && target==='prusa-ender3'
    if (!node.isConnected||api.busy()||!c||!matches||
        packet.sourceSha256!==c.sourceSha256||!same(checkedPlan(packet.from),c.facts.plan))
      throw Error('Proposal does not match the current STL and settings.')
    invalidate()
    try { return {status:show(packet.action,'Agent'),revision:c.revision} }
    finally { update() }
  }
  function paste() {
    const field=el('textarea',{maxLength:4096,rows:7,'aria-label':'Agent proposal JSON',class:'packet'})
    const data=el('textarea',{class:'packet',rows:6,readOnly:true,'aria-label':'Current model summary',
      value:JSON.stringify(window.kesshoAgent.snapshot(),null,2)})
    const context=el('details',{},el('summary',{},'Share context with your agent'),
      box('hint','This summary includes the STL fingerprint, current plan, dimensions and any slice estimates. No filename, mesh or G-code. Select and copy it yourself.'),
      data,button('Select summary',()=>{data.focus();data.select()},{class:'quiet'}))
    const hint=box('hint','Paste the proposal from preview_change for this STL, printer and slicer. You’ll review the change before it can alter the model.')
    const popup=dialog('Review agent proposal',context,hint,field,button('Preview proposal',()=>{
      try {external(JSON.parse(field.value));popup.close()}
      catch {hint.textContent='Invalid or stale proposal. Check the STL, printer, slicer and starting settings.'}
    },{class:'primary'}))
    field.focus()
  }
  reset()
  return {node,reset,update,focus:()=>{edit.focus();scroll()},external,
    changed:(message)=>{
      invalidate()
      messages=[]
      if (message) append(message,'Kessho · Revision','assistant',false)
      update()
    }}
}
