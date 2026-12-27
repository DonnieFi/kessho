import {$,box,button,dialog,el,mono,select,span,text} from './dom.js'
import {mm,microns,slotWidth,slotMesh,proposeFit} from './fit.js'
import {same} from './plan.js'

const field=(label,control)=>el('label',{},label,control)
const number=(value,placeholder)=>el('input',{type:'text',inputMode:'decimal',maxLength:16,
  value:value==null?'':mm(value),placeholder})
const note=(placeholder,maxLength=80)=>el('input',{type:'text',maxLength,placeholder})
const action=(label,click)=>button(label,click,{class:'primary'})
const accept=(label,commit)=>action(label,event=>{if (event.isTrusted) commit()})
const back=(label,click=()=>$('dialog').close())=>button(label,click,{class:'secondary'})
const signed=n=>(n>0?'+':'')+mm(n)+' mm'
const width=n=>mm(n)+' mm'
const hash=(label,value)=>box('revisionHash',label,mono(value))

function show(title,...items) {
  const popup=dialog(title,box('projectShelf fitLab',...items))
  popup.scrollTop=0
  return popup
}

// Draw the actual eight top triangles. This comparison works without WebGL.
function drawing(widthUm,accent,oldWidth) {
  const canvas=el('canvas',{width:720,height:440,role:'img',
    'aria-label':'Top of the 32 by 20 mm coupon with a '+width(widthUm)+' slot'})
  const ctx=canvas.getContext('2d')
  const vertices=slotMesh(widthUm)
  ctx.translate(360,220)
  ctx.scale(20,-20)
  ctx.fillStyle=accent
  ctx.beginPath()
  for (let i=0;i<vertices.length;i+=9) {
    if (vertices[i+2]!==4||vertices[i+5]!==4||vertices[i+8]!==4) continue
    ctx.moveTo(vertices[i],vertices[i+1])
    ctx.lineTo(vertices[i+3],vertices[i+4])
    ctx.lineTo(vertices[i+6],vertices[i+7])
    ctx.closePath()
  }
  ctx.fill()
  ctx.strokeStyle='#dbe7f3'
  ctx.lineWidth=.22
  ctx.beginPath()
  const half=widthUm/2000-.4
  for (const side of [-1,1]) {
    ctx.moveTo(0,0)
    ctx.lineTo(side*half,0)
    ctx.lineTo(side*(half-.8),.55)
    ctx.moveTo(side*half,0)
    ctx.lineTo(side*(half-.8),-.55)
  }
  ctx.stroke()
  if (oldWidth) {
    ctx.strokeStyle='#ff8059'
    ctx.setLineDash([.75,.45])
    ctx.lineWidth=.3
    for (const x of [-oldWidth/2000,oldWidth/2000]) {
      ctx.beginPath()
      ctx.moveTo(x,-6)
      ctx.lineTo(x,6)
      ctx.stroke()
    }
  }
  return canvas
}

// Signed gaps use one scale, with a centered zero on both cards.
function gapBar(gap,limit) {
  const canvas=el('canvas',{class:'gapBar',width:600,height:24,'aria-hidden':'true'})
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#343b45'
  ctx.fillRect(0,8,600,8)
  const end=300+285*gap/limit
  ctx.fillStyle=gap<0?'#ffbb65':'#68dabb'
  ctx.fillRect(300,5,end-300,14)
  ctx.fillStyle='#eff2f6'
  ctx.fillRect(298,0,4,24)
  return canvas
}

function baseline(commit) {
  const name=note('Project name',48), input=number(10000)
  name.value='Fit coupon'
  const preview=box('fitPreview')
  const issue=box('caution')
  issue.role='alert'
  function validate() {
    issue.textContent=''
    try {
      const widthUm=slotWidth(microns(input.value))
      preview.replaceChildren(drawing(widthUm,'#98b1c7'))
      submit.disabled=!name.value.trim()
      return widthUm
    } catch(e) {
      issue.textContent=e.message
      preview.replaceChildren()
      submit.disabled=true
    }
  }
  const submit=accept('Save baseline',()=>{
    const widthUm=validate()
    if (widthUm&&name.value.trim()) commit({kind:'start',widthUm},name.value.trim())
  })
  input.oninput=name.oninput=validate
  validate()
  show('Fit coupon',box('hint','Controlled example · A 32 × 20 × 4 mm block with a centered 12 mm long through-slot. Change only its width along X.'),
    box('fitPair',preview,box('fitFields',field('Project name',name),field('Slot width (mm)',input),
      span('hint','6 to 16 mm · 32 triangles'),issue)),
    span('hint','Save the original mesh in a separate private project. Then choose Review fit to try synthetic readings or enter your own measurements.'),
    box('between',back('Cancel'),submit))
}

function comparison(from,reading,accepted) {
  const result=proposeFit(from,reading)
  const {nextUm,deltaUm,estimatedSlotUm,estimatedClearanceUm,clearanceUm,readingBoundUm}=result
  const measured=reading.source==='measured'
  const limit=Math.max(500,Math.abs(clearanceUm),Math.abs(estimatedClearanceUm))
  const card=(name,n,colour,previous,label,value,gap)=>box('fitCard',
    box('between',text(name),mono(width(n))),drawing(n,colour,previous),
    span('hint',label+' slot · '+width(value)),
    text((previous?'Estimated':'Total')+' clearance · '+signed(gap)),gapBar(gap,limit))
  return [
    box('between',text('Slot change · '+signed(deltaUm)),span('hint','Requested gap · '+width(reading.targetUm))),
    box('fitPair',
      card('Original',from,'#98b1c7',null,measured?'Measured':'Synthetic',reading.slotUm,clearanceUm),
      card(accepted?'Saved mesh':'Proposal',nextUm,'#68dabb',from,'Estimated',estimatedSlotUm,estimatedClearanceUm)),
    span('hint','Dashes mark previous slot edges. Both bars show overlap ← zero → gap at the same scale.'),
    box('fitNote',text(measured?'Manual measurement · '+(reading.attempt===null?
      'unlinked sample, process unknown':'linked attempt'):'Synthetic example'),
      span('','Tab '+width(reading.tabUm)+' · ±'+width(reading.uncertaintyUm)+
        ' per reading · ±'+width(readingBoundUm)+' on the difference.'),
      span('','Clearance = sample slot − tab. Slot change = requested gap − clearance.'),
      span('','Assumes the same slot error and tab width. Actual fit is unknown until measured again.'),
      Math.abs(deltaUm)<=readingBoundUm?span('caution','This change is within reading uncertainty. Consider measuring again.'):null),
  ]
}

function source(reading,attempt) {
  if (reading.source==='synthetic') return null
  return el('details',{},el('summary',{},'Sample · '+reading.sample),
    box('hint','Method · '+reading.method),
    attempt?box('fitFields',text('Completed attempt · '+new Date(attempt.at).toLocaleString()),
      span('hint','Machine '+attempt.machine+' · firmware '+attempt.firmware+' · nozzle '+attempt.nozzle+' · spools '+attempt.spools),
      hash('Slice SHA-256',attempt.sha256),hash('Receipt SHA-256',attempt.receiptSha256)):
      span('caution','Unlinked observation. Exact slice and process conditions are unknown.'))
}

export function fitDialog({model,plan,target,results,attempts,head,dirty,commit,menu,openBase}) {
  if (!model) return baseline(commit)
  const {widthUm,change}=model.fit
  const ready=!dirty&&plan.scale===1&&head.target===(target?.id??'prusa-ender3')
  const reason=plan.scale!==1?'Restore 100% scale and save a revision before recording fit.':
    dirty?'Save current changes before recording fit.':'Reopen with the saved target to preserve its setup.'
  const prompt=()=>ready?action('Enter readings',()=>form('synthetic')):
    box('fitFields',span('caution',reason),back('Local projects',menu))
  function overview() {
    if (!change) return show('Review fit',
      box('fitPair',drawing(widthUm,'#98b1c7'),box('fitFields',
        text('Original slot · '+width(widthUm)),
        span('hint','32 × 20 × 4 mm · Measure across X. The reference tab is separate from this mesh.'),
        span('hint','Unscaled dimensions only. This example tests clearance along one axis.'))),
      hash('Mesh SHA-256',model.sourceSha256),box('between',back('Close coupon'),prompt()))
    const {fromWidthUm,fromSha256,reading,attempt,base}=change
    show('Saved fit change',...comparison(fromWidthUm,reading,true),source(reading,attempt),
      el('details',{},el('summary',{},'Mesh identities · '+new Date(change.at).toLocaleString()),
        hash('Original SHA-256',fromSha256),hash('Revised SHA-256',model.sourceSha256),
        back('Open original revision',()=>openBase(base))),
      box('between',back('View on plate'),prompt()))
  }
  function form(mode) {
    const measured=mode==='measured'
    const reverse=widthUm>15700
    const slot=number(measured?null:widthUm+(reverse?200:-200),'Across X')
    const tab=number(measured?null:widthUm-(reverse?300:100),'Reference part')
    const targetGap=number(measured?null:200,'0 to 1 mm')
    const uncertainty=number(measured?null:20,'0.001 to 0.250 mm')
    const sample=note('Sample or part ID'),method=note('Instrument and measurement location')
    const matches=attempts.flatMap((a,i)=>a.outcome==='Completed'&&a.measurement?.kind!=='synthetic'&&results.some(r=>
      r.sha256===a.sha256&&r.receiptSha256===a.receiptSha256&&same(r.plan,plan)&&
      (r.target?.id??'prusa-ender3')===head.target)?
      [[String(i),new Date(a.at).toLocaleString()+' · '+a.sha256.slice(0,10)]]:[])
    const attempt=select('Physical attempt','',[['','Unlinked · exact slice unknown'],...matches],()=>{})
    const origin=select('Reading source',mode,[['synthetic','Synthetic example'],['measured','My measurements']],form)
    const issue=box('caution')
    issue.role='alert'
    function review() {
      try {
        const reading={source:mode,sample:measured?sample.value.trim():null,method:measured?method.value.trim():null,
          attempt:measured&&attempt.value!==''?Number(attempt.value):null,slotUm:microns(slot.value),
          tabUm:microns(tab.value),targetUm:microns(targetGap.value),uncertaintyUm:microns(uncertainty.value)}
        const {nextUm}=proposeFit(widthUm,reading)
        const intent={kind:'accept',widthUm:nextUm,base:head.id,fromSha256:model.sourceSha256,reading}
        show('Review slot change',...comparison(widthUm,reading,false),source(reading,attempts[reading.attempt]),
          span('hint','Save a new revision on '+head.branch+'. Existing slices and attempts stay on '+head.id.slice(0,8)+'.'),
          box('between',back('Edit readings',editor),accept('Accept and save revision',()=>commit(intent))))
      } catch(e) {issue.textContent=e.message}
    }
    function editor() {
      show('Fit feedback · '+width(widthUm)+' slot',field('Reading source',origin),
        span(measured?'hint':'caution',measured?'Enter readings for this exact coupon at 100% scale, taken across the slot along model X.':
          'Synthetic readings stay labeled as examples even if edited.'),
        measured?box('fitPair',field('Sample ID',sample),field('Measurement method',method)):null,
        measured?field('Completed attempt for this setup (optional)',attempt):null,
        box('fitPair',field('Sample slot width (mm)',slot),field('Tab width (mm)',tab),
          field('Requested total clearance (mm)',targetGap),field('Uncertainty per reading (± mm)',uncertainty)),
        span('hint','Use up to three decimal places. Positive clearance means a gap. Maximum change per revision is 1 mm.'),
        issue,box('between',back('Back',overview),action('Review change',review)))
    }
    editor()
  }
  overview()
}
