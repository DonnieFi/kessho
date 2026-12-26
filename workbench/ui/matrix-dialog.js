import { box, button, dialog, duration, el, glyph, grams, select, span, text } from './dom.js'
import { fills, layers, mm3 } from './plan.js'
import { change, lineup, ordered, variants } from './matrix.js'

const printer=t=>t.printer==='ender3'?'Ender-3':t.printer.toUpperCase()
const printerLabel=t=>printer(t)+' · '+t.slicerName
const height=value=>value.toFixed(2)+' mm'
const describe=p=>height(p.layer)+' · '+p.infill+'% · '+(p.support?'On':'Off')
const mark=(v,format)=>v==null?'Unknown':(v>0?'+':v<0?'−':'')+format(Math.abs(v))
const count=n=>n+(n===1?' job':' jobs')
const check=(label,initial,onchange)=>el('input',{type:'checkbox',checked:initial,'aria-label':label,onchange})

// One native session per row. The modal stays interactive for cancellation,
// while the plate (including undo, keyboard shortcuts and drops) stays locked.
export function openMatrix({name,size,targets,plan,previous,available,run,inspect}) {
  const body=box('matrixBody')
  const popup=dialog('Slicer matrix',body)
  const close=popup.querySelector('.dialog-head button')
  let rows=previous, running=false, stopping=false, left, right, sort=''
  let showAll=false, listed=rows
  const identity=box('matrixSource',glyph('cube',17),text(name),span('',mm3(size)),span('','PLA · 0.40 mm nozzle'))
  const enabled=new Set(targets)
  let specs=variants(plan)
  const use=[true,true,true]
  const cancel=event=>{
    if (running) {event.preventDefault();stop()}
  }
  popup.addEventListener('cancel',cancel)
  popup.addEventListener('close',()=>{
    popup.removeEventListener('cancel',cancel)
    // This dialog is shared. Release listeners holding old jobs without
    // clearing another dialog that may already have replaced this one.
    if (!popup.open && body.parentNode===popup) body.remove()
  },{once:true})

  function configure() {
    const prompt=el('p',{class:'matrixPrompt',role:'status'})
    const start=button('Run matrix',()=>{rows=ready;left=right=null;sort='';void execute()},{class:'primary'})
    let ready
    function update() {
      try {
        ready=lineup(plan,size,targets.filter(t=>enabled.has(t)),specs.filter((_,i)=>use[i]))
        const setups=ready.length/enabled.size
        prompt.textContent='One pose · '+enabled.size+' target'+(enabled.size===1?'':'s')+
          ' × '+setups+' setup'+(setups===1?'':'s')
        prompt.classList.remove('caution')
      } catch(e) {
        ready=null
        prompt.textContent=e.message
        prompt.classList.add('caution')
      }
      start.disabled=!ready
      start.replaceChildren(glyph('cut',17),ready?'Run '+count(ready.length):'Run matrix')
    }
    const groups=[...new Set(targets.map(t=>t.printer))].map(id=>{
      const list=targets.filter(t=>t.printer===id)
      return box('matrixPrinter',box('with-icon',glyph('printer',16),text(list[0].printerName)),
        ...list.map(t=>el('label',{},check(printerLabel(t),enabled.has(t),e=>{
          if (e.target.checked) enabled.add(t)
          else enabled.delete(t)
          update()
        }),span('',t.slicerName),span('muted',t.version))))
    })
    const grid=box('matrixOptions')
    function options() {
      grid.replaceChildren(box('matrixOption',...['Use','Layer height','Infill','Supports'].map(s=>span('muted',s))),
        ...specs.map((p,i)=>{
          const label='Setup '+(i+1)
          const field=(key,title,values,format)=>select(label+' '+title,String(p[key]),
            values.map(v=>[String(v),format(v)]),v=>{p[key]=values.find(x=>String(x)===v);update()})
          const inputs=[field('layer','layer height',layers,height),field('infill','infill',fills,v=>v+'%'),
            field('support','supports',[false,true],v=>v?'On':'Off')]
          inputs.forEach(node=>{node.disabled=!use[i]})
          return box('matrixOption',el('label',{},check('Use setup '+(i+1),use[i],e=>{
            use[i]=e.target.checked
            inputs.forEach(node=>{node.disabled=!use[i]})
            update()
          }),text(String(i+1).padStart(2,'0'))),...inputs)
        }))
      update()
    }
    const reset=onlyLayer=>{specs=variants(plan,onlyLayer);use.fill(true);options()}
    options()
    body.replaceChildren(identity,
      box('matrixChoices',box('matrixColumn',box('eyebrow','Printers and slicers'),...groups),
        box('matrixColumn',box('between',box('eyebrow','Requested settings'),
          button('Vary layer height only',()=>reset(true),{class:'matrixLink'},'Vary height only'),
          button('Reset matrix setups',()=>reset(false),{class:'matrixLink'},'Reset')),grid,
          span('hint','Setup 01 starts with the plate settings. Each slicer keeps its own profile defaults.'))),
      box('hint','Jobs run one at a time on this computer. You can stop after any job. Review the resulting estimates and compare any two successful slices.'),
      box('matrixActions',prompt,rows.length?button('View results',review,{class:'secondary'}):null,start))
    if (ready) start.focus()
  }

  function stop() {
    stopping=true
    halt.disabled=true
    halt.textContent='Finishing this job…'
    status.textContent='Stopping after the current job'
  }
  const status=el('span',{role:'status','aria-live':'polite'})
  const halt=button('Stop after this job',stop,{class:'secondary'})
  const meter=el('progress',{'aria-label':'Jobs processed'})
  const table=el('table',{'aria-label':'Slicer results'})
  const viewport=box('matrixScroll',table)
  const actions=box('matrixActions')
  async function execute() {
    if (running) return
    showAll=false
    running=close.disabled=true
    stopping=halt.disabled=false
    halt.textContent='Stop after this job'
    meter.max=rows.length
    let processed=rows.filter(r=>r.entry).length
    body.replaceChildren(identity,box('matrixProgress',status,meter,halt),viewport)
    halt.focus()
    try {
      await run(rows,()=>stopping,row=>{
        meter.value=processed++
        status.textContent='Job '+processed+' of '+rows.length+' · '+printerLabel(row.target)
        draw(row)
        table.querySelector('tr.executing')?.scrollIntoView({block:'nearest'})
      })
    } finally {
      running=close.disabled=false
      review()
    }
  }

  function review() {
    const recent=available()
    const hasOthers=recent.some(entry=>!rows.some(r=>r.entry===entry))
    listed=showAll?recent.map(entry=>rows.find(r=>r.entry===entry) ??
      {entry,plan:entry.plan,target:entry.target}):rows
    const complete=listed.filter(r=>r.entry)
    const outstanding=listed.length-complete.length
    if (!complete.includes(left)) left=complete[0]
    if (!complete.includes(right)||right===left) right=complete.find(row=>row!==left)
    status.textContent=complete.length+' of '+listed.length+' ready'
    const choices=select('Sort matrix results',sort,[
      ['','Run order'],['declaredSeconds','Shortest estimate'],['declaredGrams','Least material'],['layerCount','Fewest layers']
    ],key=>{sort=key;draw();viewport.scrollTop=0})
    const toolbar=box('matrixTools',status,
      outstanding?button('Run remaining jobs',execute,{class:'secondary'},'Retry / resume '+outstanding):null,
      hasOthers?button(showAll?'Show last run':'Show all recent slices',()=>{
        showAll=!showAll
        review()
      },{class:'matrixLink'},showAll?'Last run':'All recent ('+recent.length+')'):null,
      span('grow'),choices,button('New matrix',configure,{class:'secondary'},glyph('plus',16),'New matrix'))
    body.replaceChildren(identity,toolbar,viewport,
      box('hint','Time and mass are slicer estimates. Partial rows have unresolved commands. Inspect a row for evidence and source lines.'),actions)
    draw()
    viewport.scrollTop=0
    choices.focus({preventScroll:true})
  }

  const controls=new Map()
  function selectRow(row,side) {
    if (side==='A') { if (right===row) right=left; left=row }
    else { if (left===row) left=right; right=row }
    compare()
  }
  function compare() {
    for (const [row,{a,b,tr}] of controls) {
      a.checked=left===row
      b.checked=right===row
      tr.classList.toggle('matrixA',a.checked)
      tr.classList.toggle('matrixB',b.checked)
    }
    if (!left||!right) {
      actions.replaceChildren(span('hint','Two successful slices are needed for a comparison.'))
      return
    }
    const delta=change(left.entry,right.entry)
    const scope=delta.different.length===1 && delta.different[0]==='slicer'?
      'Same printer and requested settings.':
      delta.different.length?'Changes in '+delta.different.join(', ')+'.':'Same requested setup.'
    actions.replaceChildren(box('stack',
      box('matrixDelta',text('B − A'),span('',mark(delta.seconds,duration)),
        span('',mark(delta.grams,grams)),span('',delta.layers===0?'Same layer count':
          mark(delta.layers,String)+(Math.abs(delta.layers)===1?' layer':' layers'))),
      span('hint',scope+' Native defaults can differ.')),
      button('Compare A and B in 3D',()=>open([left.entry,right.entry]),{class:'primary'},
        glyph('compare',16),'Compare in 3D'))
  }
  function open(entries) {
    popup.close()
    inspect(entries)
  }
  function draw(active) {
    controls.clear()
    const headers=['Printer / slicer','Layer · infill · supports','Time','Mass','Layers','Analysis']
    if (!running) headers.push('A','B','View')
    const heading=el('thead',{},el('tr',{},headers.map(h=>el('th',{scope:'col'},h))))
    const rendered=ordered(running?rows:listed,sort).map(row=>{
      const {target,plan,entry,error}=row
      const label=printerLabel(target)+' · '+describe(plan)
      const tr=el('tr',{class:active===row?'executing':''},
        el('th',{scope:'row'},span('matrixPrinterCode',printer(target)),' ',target.slicerName),
        el('td',{},describe(plan)))
      if (!entry) {
        const state=error || (row===active?'Slicing and analyzing…':running?'Queued':'Waiting')
        tr.append(el('td',{colSpan:headers.length-2,class:error?'matrixFail':'matrixWaiting'},state))
        return tr
      }
      const f=entry.facts
      tr.append(el('td',{},duration(f.declaredSeconds)),
        el('td',{},f.declaredGrams==null?'Unknown':grams(f.declaredGrams)),
        el('td',{},String(f.layerCount)),
        el('td',{},span(f.status==='partial'?'caution':'approved',
          f.status==='partial'?'Partial':'Ready')))
      if (!running) {
        const radio=side=>el('input',{type:'radio',name:'matrix-'+side,'aria-label':side+' · '+label,
          onchange:()=>selectRow(row,side)})
        const a=radio('A'), b=radio('B')
        controls.set(row,{a,b,tr})
        tr.append(el('td',{},a),el('td',{},b),
          el('td',{},button('Inspect '+label,()=>open([entry]),{class:'matrixLink'},'Inspect')))
      }
      return tr
    })
    table.replaceChildren(heading,el('tbody',{},rendered))
    if (!running) compare()
  }
  if (rows.length) review()
  else configure()
}
