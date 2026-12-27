import {box,span,text,el,button,select,duration,mono} from './dom.js'
import {events,origins,limits,pauseStates} from './measurements.js'
import {observedIntervals,observationTimes} from './attempt-analysis.js'

const hint=value=>span('hint',value)
const lines=r=>'L'+r.first+'–'+r.last
const offset=t=>t===null?'end unknown':'+'+duration(t)
const bound=t=>t===null?'uncertainty unknown':'±'+t+' s'
const label=r=>events[r.phase]+' · '+offset(r.fromS)+' → '+offset(r.toS)
const field=(name,input)=>el('label',{},name,input)

function sketch(range) {
  const canvas=el('canvas',{width:520,height:260,class:'plannedPath',
    role:'img','aria-label':'Planned XY segments for '+lines(range)+' · no physical positions'})
  const ctx=canvas.getContext('2d')
  if (!ctx||!range.path.length) return hint('No drawable straight paths in this range.')
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
  for (const [,x,y,u,v] of range.path) {
    left=Math.min(left,x,u);right=Math.max(right,x,u)
    bottom=Math.min(bottom,y,v);top=Math.max(top,y,v)
  }
  const fit=Math.min(486/Math.max(1,right-left),226/Math.max(1,top-bottom))
  const X=x=>260+(x-left-(right-left)/2)*fit
  const Y=y=>130-(y-bottom-(top-bottom)/2)*fit
  ctx.lineWidth=1.8
  for (const value of [null,0,1]) {
    ctx.strokeStyle=value===1?'#68e2bb':value===0?'#6b8bbf':'#daa36f'
    ctx.beginPath()
    for (const [,x,y,u,v,advance] of range.path) if (advance===value) {
      ctx.moveTo(X(x),Y(y))
      ctx.lineTo(X(u),Y(v))
    }
    ctx.stroke()
  }
  return canvas
}

export function replayReview(attempt,ref,save) {
  const records=observedIntervals(attempt)
  if (!records.length) return hint('Replay unavailable · No recorded event offsets.')
  const {measurement:m}=attempt
  const pane=box('observationStack')
  const disclosure=el('details',{class:'observationSection'},el('summary',{},'Replay attempt'),pane)
  let loaded=false
  disclosure.ontoggle=async()=>{
    if (!disclosure.open||loaded) return
    loaded=true
    pane.replaceChildren(hint('Checking the archived receipt and G-code…'))
    try {
      const source=await window.readAttemptReplay(ref)
      if (source.id!==m.id||source.sha256!==attempt.sha256||source.receiptSha256!==attempt.receiptSha256||
        source.transferSha256!==m.scenario.transferSha256) throw Error()
      render(source)
    } catch {
      pane.replaceChildren(span('caution','Could not verify this attempt. Open its original saved revision and check the archived files.'))
    }
  }
  function render({ranges,state}) {
    const {elapsedS,activeS}=observationTimes(attempt)
    const status=el('div',{class:'observationStack','aria-live':'polite'})
    const view=box('observationStack')
    const note=el('textarea',{rows:3,maxLength:240,'aria-label':'Replay note'})
    const uncertainty=el('input',{type:'number',min:1,max:limits.seconds,step:1,placeholder:'Unknown',
      'aria-label':'Event offset uncertainty in seconds'})
    const relation=el('input',{type:'checkbox'})
    const decision=el('label',{class:'replayLink'},relation,'Mark this range as a possible match')
    const event=select('Recorded event','0',records.map((r,i)=>[String(i),label(r)]),()=>{stop();showEvent()})
    const source=select('Planned source range','',[['','No match selected'],
      ...ranges.map((r,i)=>[String(i),r.label+' · '+lines(r)])],showPlan)
    const play=button('Play recorded events',toggle,{class:'secondary'})
    const back=button('Previous event',()=>step(-1),{class:'secondary'})
    const next=button('Next event',()=>step(1),{class:'secondary'})
    const action=button('Save replay note',commit,{class:'primary'})
    const error=el('span',{class:'caution',role:'alert'})
    const resume=button('Return to draft',()=>{
      if (!draft) return
      stop()
      event.selectedIndex=draft.index
      showEvent()
      note.focus()
    },{class:'secondary'})
    let timer=null,displayed=-1,draft=null
    const current=()=>records[event.selectedIndex]
    function step(delta) {
      stop()
      event.selectedIndex=Math.max(0,Math.min(records.length-1,event.selectedIndex+delta))
      showEvent()
    }
    function showEvent() {
      const i=event.selectedIndex,r=records[i]
      // Keep the draft on its original event even during automatic playback.
      if (displayed>=0&&!note.disabled)
        draft=note.value||uncertainty.value?{index:displayed,note:note.value,seconds:uncertainty.value}:null
      displayed=i
      const elsewhere=!!draft&&draft.index!==i
      note.value=elsewhere?'':draft?.note??''
      uncertainty.value=elsewhere?'':draft?.seconds??''
      action.disabled=note.disabled=uncertainty.disabled=relation.disabled=elsewhere
      resume.hidden=!elsewhere
      error.textContent=elsewhere?'Finish or clear the draft for '+label(records[draft.index])+' before starting another.':''
      back.disabled=i===0
      next.disabled=i+1===records.length
      relation.checked=false
      status.replaceChildren(text(label(r)),hint('Duration · '+duration(r.durationS)+' · '+bound(r.uncertaintyS)),
        hint(r.note||'No event note.'))
      if (r.phase==='abort') status.append(span('caution','Interrupted · No completion or further motion inferred.'))
      const linked=(attempt.replayNotes??[]).filter(n=>n.event===i)
      for (const n of linked) status.append(box('observationItem',text(n.note),
        hint('Offset · '+bound(n.uncertaintyS)+' · '+(n.anchor?'Possible match '+lines(n.anchor):'No source association'))))
      action.textContent='Save note for '+events[r.phase]+' at '+offset(r.fromS)
    }
    function stop() {
      clearInterval(timer)
      timer=null
      play.textContent='Play recorded events'
      play.setAttribute('aria-label',play.textContent)
    }
    function toggle() {
      if (timer) return stop()
      if (next.disabled||current().phase==='abort') {event.selectedIndex=0;showEvent()}
      play.textContent='Stop event playback'
      play.setAttribute('aria-label',play.textContent)
      timer=setInterval(()=>{
        if (!disclosure.isConnected||!disclosure.open||!disclosure.closest('dialog[open]')||
            disclosure.getClientRects().length===0||document.hidden||current().phase==='abort'||next.disabled)
          return stop()
        event.selectedIndex++
        showEvent()
        if (current().phase==='abort'||next.disabled) stop()
      },1500)
    }
    function showPlan() {
      stop()
      relation.checked=false
      decision.hidden=source.value===''
      view.replaceChildren()
      if (source.value==='') return
      const r=ranges[Number(source.value)]
      view.append(text(r.label+' · '+lines(r)),sketch(r),
        hint('Planned XY · '+r.path.length+' of '+r.resolved+' resolved straight segments · '+r.uncertain+' omitted arcs or gaps.'),
        hint('Mint shows positive advance, blue no advance and amber unresolved extrusion. Each range fits independently.'),
        hint('Source records · '+r.moves+' moves · '+r.requests+' selections · '+r.heating+' heater targets · '+r.waits+' waits.'))
    }
    function commit() {
      stop()
      if (action.disabled||displayed!==event.selectedIndex) return
      const seconds=uncertainty.value===''?null:Number(uncertainty.value)
      if (!note.value.trim()||/[\u0000-\u001f]/.test(note.value)||!uncertainty.validity.valid||
        seconds!==null&&(!Number.isSafeInteger(seconds)||seconds<1||seconds>limits.seconds)) {
        error.textContent='Use one line of text and an optional positive whole-second uncertainty.'
        return
      }
      save({...ref,event:event.selectedIndex,range:relation.checked&&source.value!==''?Number(source.value):null,
        note:note.value.trim(),uncertaintyS:seconds})
    }
    for (const input of [note,uncertainty,relation]) input.addEventListener('focus',stop)
    disclosure.addEventListener('toggle',()=>{if (!disclosure.open) stop()})
    pane.replaceChildren(
      text(m.kind==='synthetic'?'Synthetic rehearsal':'Saved attempt · '+attempt.outcome),
      hint(origins[m.clock.source]+' · '+pauseStates[m.clock.pauseState]),
      hint('Elapsed '+duration(elapsedS)+' · active '+duration(activeS)+' · slicer estimate '+duration(m.forecast.declaredS)),
      hint('Playback advances one recorded event per step. Gaps are unknown. No recorded event identifies nozzle position.'),
      field('Recorded event',event),box('replayControls',back,records.length>1?play:null,next),status,
      text('Planned path · '+state+' receipt'),mono(attempt.sha256),
      hint('Inspect a range independently. The timeline does not align events with G-code.'),
      field('Planned source range',source),view,decision,
      field('Private note',note),field('Event offset uncertainty in seconds',uncertainty),
      hint('A marked range is your hypothesis. Saving creates a revision with current edits. Summary exports omit the note.'),
      error,resume,action)
    showEvent()
    showPlan()
  }
  return disclosure
}
