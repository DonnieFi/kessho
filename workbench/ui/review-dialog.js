import { $,box,button,dialog,el,letter,mono,select,span,text,tool } from './dom.js'
import { printerFor,references,reviewPaths } from './path-review.js'
import { current,layer } from './projection.js'

export function reviewButton(s) {
  const i=s.active,d=s.docs[i]
  if (!d||d.job.state==='invalid') return null
  return button('Check paths and materials',()=>open(s,i,d),
    {class:'reviewOpen edit-profiles',disabled:!s.token},'Check paths')
}

function open(s,i,d) {
  const {job}=d
  const originalToken=s.token
  const scope=layer(d)
  const object=current(d)?.object_line
  const choices=[['','No geometry check'],['cc2','CC2 · reviewed profile'],['p1s','P1S · reviewed profile']]
  const pick=select('Reference printer',printerFor(job)??'',choices,update)
  const material=select('Declared material rule','',[['','No material rule'],...['PLA','PETG','ABS','ASA','TPU']
    .map(v=>[v,v+' only'])],update)
  const area=select('Path scope','',[['','All marked moves'],
    ...(scope?[['layer','Layer '+scope.id+' · L'+scope.line]]:[]),
    ...(object?[['object','Selected object · L'+object]]:[])],update)
  const list=box('reviewResults')
  const result=el('div',{class:'reviewStats',role:'status'})
  const reference=box('reviewBasis')
  const controls=box('reviewControls',
    el('label',{},'Compare with',pick),el('label',{},'Material rule',material),el('label',{},'Paths',area))
  const panel=box('pathReview',
    box('between',text(letter(i)+' · '+d.name),mono(job.sha256.slice(0,14))),
    controls,reference,result,list,
    box('hint','Only marked XYZ moves with '+(d.positive?'positive E':'known positive advance')+
      ' are included. Centrelines omit line width, travel, hardware clearance and unmodelled routines. '+
      'Material rules compare written types across the file. They do not identify the loaded spools.'),
    button('All native findings',s.warnings,{class:'secondary'},'All analyzer issues'))
  dialog('Check paths & materials',panel)
  const devices=new Map()
  let unavailable=false
  const active=()=>panel.isConnected&&$('dialog').open&&s.docs[i]===d&&s.token===originalToken
  function trace(line,what) {
    if (!line) return null
    return button('Show '+what+' at line '+line,()=>{
      if (!active()) return
      s.source(i,line)
      $('dialog .chosen')?.focus({preventScroll:true})
    },{'data-line':line},what+' · L'+line)
  }
  function addresses(item) {
    if (item.lines.length<=1) return null
    const links=box('reviewLinks')
    let index=0
    function updatePage() {
      const start=12*index,end=Math.min(start+12,item.lines.length)
      links.replaceChildren(...item.lines.slice(start,end).map(n=>trace(n,'Source')),
        button('Previous group of lines',()=>{index--;updatePage()},{disabled:index===0},'Previous'),
        mono((start+1)+'–'+end+' of '+item.lines.length),
        button('Next group of lines',()=>{index++;updatePage()},{disabled:end===item.lines.length},'Next'))
    }
    const panel=el('details',{},el('summary',{},'All '+item.lines.length+' occurrences'),links)
    panel.addEventListener('toggle',()=>{if (panel.open) updatePage()})
    return panel
  }
  function update() {
    if (!active()) return
    const record=devices.get(pick.value)
    const ref=record?.value??references[pick.value]??null
    const {items,paths,gaps}=reviewPaths(job,{reference:ref,material:material.value,positive:d.positive,
      marker:area.value==='layer'?d.index:null,object:area.value==='object'?object:null})
    const note=ref?.exclusionsMm?.map(([x,y,w,h])=>[x,y].join(', ')+' + '+w+' × '+h+' mm')
    const details=el('details',{},el('summary',{},record?'Manual printer record · revision '+record.sequence:'Selected limits'),
      ref?box('hint','XYZ from zero · '+ref.buildMm.map(v=>v??'?').join(' × ')+' mm · nozzle '+(ref.nozzleMm??'?')+' mm'):null,
      ref?box('hint','Exclusions (XY + width × depth) · '+(note==null?'Unknown':note.join(' / ')||'None recorded')):null,
      record?mono(record.revision+' · '+record.at):null,
      ...job.facts.filter(f=>['printer_model','import_printer'].includes(f.key))
        .slice(0,4).map(f=>trace(f.line,'Printer')))
    reference.replaceChildren(...(ref?[details]:[]))
    if (unavailable) reference.append(box('hint','Some Workshop records are unavailable. Review them in Workshop.'))
    result.replaceChildren(text(paths.toLocaleString('en-US')+(paths===1?' move checked':' moves checked')),
      span('',items.length?items.length+(items.length===1?' finding group':' finding groups'):'No findings in the checked scope'))
    list.replaceChildren(...items.map(item=>{
      const channel=item.tool==null?'Tool unknown':tool(item.tool)
      return box('reviewCard '+item.status.toLowerCase(),
        box('between',span('eyebrow',item.status),mono(item.layer?'Layer '+item.layer.id+' · '+channel:'Whole file')),
        text(item.label),item.detail?span('muted',item.detail):null,
        span('',item.check),
        box('reviewLinks',
          trace(item.line,item.count>1?'First of '+item.count:'Source'),
          trace(item.object,'Object'),trace(item.layer?.line,'Layer'),trace(item.feature,'Feature')),addresses(item))
    }))
    if (gaps.length) list.append(box('reviewCard unknown',span('eyebrow','Limits of this check'),
      ...gaps.map(gap=>span('',gap))))
  }
  update()
  if (typeof window.listDevices==='function') window.listDevices().then(({items})=>{
    if (!active()) return
    for (const {id,latest,damaged} of items) {
      if (damaged||!latest) {unavailable=true;continue}
      devices.set(id,latest)
      pick.append(el('option',{value:id},latest.value.name+' · '+id.slice(0,8)))
    }
    if (unavailable) update()
  }).catch(()=>{unavailable=true;update()})
}
