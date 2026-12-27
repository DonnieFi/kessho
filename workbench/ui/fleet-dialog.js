import {box,button,dialog,duration,el,mono,select,span,text} from './dom.js'
import {availability,connections} from './devices.js'
import {position,short} from './mapping.js'
import {evidence,grams} from './stock.js'

document.head.append(el('link',{rel:'stylesheet',href:'/fleet.css'}))
const hint=s=>span('hint',s)
const when=at=>at?new Date(at).toLocaleString():'Unknown date'
const field=(label,control)=>el('label',{},label,control)
const summary=(label,...body)=>el('details',{},el('summary',{},label),box('mapStack',...body))
const stat=(label,value)=>box('mapFigure',hint(label),text(value))
const mm=n=>n===null?'Unknown':n+' mm'
const size=a=>a?a.map(n=>n??'?').join(' × ')+' mm':'Unknown'
const ref=record=>mono(record.id+' / '+record.revision)
const alerts=r=>[...r.conflicts.map(s=>span('mapConflict',s)),...r.warnings.map(s=>span('caution',s))]
const states={eligible:'Eligible',incompatible:'Incompatible',unverified:'Unverified'}
const basis={declared:'Declared',advance:'Advance estimate',unknown:'Unknown demand'}
const label=(obs,choices,missing)=>obs.value?(obs.current?'':'Stale · ')+choices[obs.value]:missing
const money=(cost,k)=>cost.currency?cost.currency+' '+cost[k]:'Unknown'

// Same front-left origin as the Workshop plate diagram. Keep the complete
// model in view when the entered build area is smaller than the saved pose.
function plate({buildMm:[w,d],exclusionsMm},{extentMm}) {
  if (!w||!d||!extentMm) return null
  const svg=(name,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',name)
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v)
    return node
  }
  const [[x,x2],[y,y2]]=extentMm
  const width=Math.max(w,x2)-Math.min(0,x),height=Math.max(d,y2)-Math.min(0,y)
  const gap=Math.max(width,height)/18
  const image=svg('svg',{'aria-hidden':true,class:'fleetPlate',
    viewBox:[Math.min(0,x)-gap,-Math.max(d,y2)-gap,width+2*gap,height+2*gap].join(' ')})
  const rect=(kind,x,y,width,height)=>image.append(svg('rect',{class:kind,x,y:-y-height,width,height,
    'vector-effect':'non-scaling-stroke'}))
  rect('bedShape',0,0,w,d)
  for (const r of exclusionsMm??[]) rect('bedExclusion',...r)
  rect('fleetModel',x,y,x2-x,y2-y)
  return image
}

function material(row,marginMg) {
  const s=row.stock
  const shortfall=row.headroomMg<0
  return box('fleetStock',
    box('mapBar',text('T'+row.tool+' · '+position(row.feed)+' · '+(row.name??'Unverified spool')),
      row.spool?mono(short(row.spool.id)):null),
    box('mapFigures',stat('Batch + margin',grams(row.requiredMg)),stat('Lower bound',grams(row.availableMg)),
      stat(shortfall?'Short by':'Headroom',grams(row.headroomMg===null?null:Math.abs(row.headroomMg))),
      stat('Held',grams(s?.reservedMg??null)),stat('Margin / plate',grams(marginMg))),
    s?hint([evidence[s.basis],grams(s.remainingMg)+' remaining',
      s.uncertaintyMg===null?'Uncertainty unknown':'±'+grams(s.uncertaintyMg),when(s.observedAt)].join(' · ')):null,
    row.newerHolds?hint('Newer revision has '+grams(row.newerHolds.reservedMg)+' held. Review this mapping again.'):null,
    ...alerts(row))
}

function printer(item,shape) {
  const {fit,cost,mapping,status,connection}=item
  const title=box('mapBar',text((item.name??'Damaged printer')+' · '+short(item.id)),
    span('mapFlag fleetState '+item.state,states[item.state]))
  if (item.damaged) return box('mapCard',title,...alerts(item))
  const diagram=plate(fit,shape)
  const id=box('mapStack',hint('Printer revision '+item.sequence),ref(item))
  const sources=[id,hint('Availability entered '+when(status.at)),hint('Connection entered '+when(connection.at))]
  if (mapping) {
    sources.push(hint('Mapping #'+mapping.sequence+' · '+mapping.state+' · '+when(mapping.at)),
      ref(mapping),hint('Printer at review'),ref(mapping.device))
    for (const row of item.rows) if (row.spool) {
      sources.push(hint('T'+row.tool+' spool at review'),ref(row.spool))
      if (row.newerHolds) sources.push(hint('Newer spool revision'),mono(row.newerHolds.revision))
      if (row.quote) sources.push(hint([row.quote.currency??'Currency unknown',row.quote.price??'Price unknown',
        'per spool · initial net',grams(row.quote.initialMg)].join(' ')))
    }
  }
  const count=fit.exclusionsMm?.length
  const excluded=count===undefined?'Exclusions unknown':count+(count===1?' exclusion':' exclusions')
  const fitLabel={clear:'Envelope clear',blocked:'Envelope blocked',unknown:'Fit unverified'}[fit.state]
  return el('section',{class:'mapCard fleetCard','aria-label':item.name+' · '+states[item.state]},title,
    box('fleetMachine',diagram,box('mapStack',
      text(item.model+' · '+mm(item.nozzleMm)+' nozzle'),
      span('',label(status,availability,'Availability unknown')+' · '+label(connection,connections,'Connection unknown')),
      span('',fitLabel+' · '+size(fit.buildMm)+' · '+excluded),
      diagram?hint('Top view · model in gold · recorded exclusions in red'):null)),
    item.state==='eligible'?span('approved','Target, nozzle, envelope, availability and assigned stock pass these checks.'):null,
    ...alerts(item),
    ...item.rows.map(row=>material(row,mapping.marginMg)),
    !item.rows.length?hint('Stock unknown. No verified tool assignments.'):null,
    box('fleetCosts',stat('Material / unit',money(cost,'unit')),stat('Per plate',money(cost,'plate')),
      stat('Per batch',money(cost,'batch'))),
    cost.unknown?hint(cost.unknown):null,
    summary('Records and price basis',...sources))
}

function report(r) {
  const {slice,shape,printers}=r
  const counts=Object.entries(states).map(([key,name])=>printers.filter(p=>p.state===key).length+' '+name.toLowerCase())
  const heading=el('h3',{tabIndex:-1},printers.length?counts.join(' · '):'No saved printers')
  const position=shape.extentMm?.map(([lo,hi],i)=>'XYZ'[i]+' '+lo+'–'+hi+' mm').join(' · ')
  return [heading,
    hint('Manual planning snapshot · '+when(r.at)+' · Eligibility applies to these checks only.'),
    text(r.model+' · #'+slice.number+' · '+r.target+' · '+mm(r.nozzleMm)+' nozzle'),
    box('mapFigures',stat('Plates',r.plates),stat('Planned units',r.plates*r.unitsPerPlate),
      stat('Time / plate',duration(r.seconds)),stat('Time / batch',duration(r.batchSeconds)),
      stat('Receipt',r.state)),
    hint('Slicer time excludes handoffs. Material costs use estimated demand. Only the stock check includes margin.'),
    ...r.tools.map(t=>span('fleetTool','T'+t.tool+' · '+(t.material??'Material unknown')+
      (t.colour?' · '+t.colour:'')+' · '+basis[t.basis]+' · '+grams(t.demandMg)+' per plate')),
    summary('Saved placement and identities',text('Model · '+size(shape.sizeMm)),
      hint(position??'Plate placement unverified'),hint('Project'),mono(slice.project),hint('Source'),mono(r.sourceSha256),
      hint('Posed STL'),mono(r.posedSha256),hint('Slice'),mono(slice.sha256),hint('Native receipt'),mono(slice.receiptSha256)),
    span('caution','Manual file handoff only. Match the exported G-code digest to this slice. Check supports, brim, tower, motion clearance and actual loads separately.'),
    ...printers.map(item=>printer(item,shape)),
    printers.length?null:hint('Use Add printer in Workshop, then Map filament for this slice.')]
}

function show() {
  const inputs=box('mapPair'),output=box('mapStack')
  const status=el('div',{class:'hint',role:'status'},'Reading saved projects…')
  const number=name=>el('input',{type:'text',inputMode:'numeric',value:'1',maxLength:4,'aria-label':name,
    oninput:change})
  const plates=number('Plates in batch'),units=number('Units per plate')
  const calculate=button('Check fit and stock',run,{class:'primary',disabled:true})
  const panel=box('mappingPanel fleetPanel',hint('Compare one saved slice across Workshop. No stock is reserved or used.'),
    inputs,box('fleetActions',field('Plates in batch',plates),field('Units per plate',units),calculate),
    hint('Repeat the saved plate. Planned units divide material costs without changing placement.'),
    status,output)
  const popup=dialog('Check printers',panel)
  const active=()=>panel.isConnected&&popup.open
  let slice,serial=0
  const valid=control=>/^[1-9]\d{0,2}$|^1000$/.test(control.value)
  function change() {
    serial++
    output.replaceChildren()
    const ok=valid(plates)&&valid(units)
    calculate.disabled=!slice||!ok
    status.textContent=!ok?'Enter whole numbers from 1 to 1,000.':slice?'Ready to check the latest records.':'Choose a saved slice.'
  }
  function error() {
    status.textContent='Unable to verify these files or Workshop records. Check the private folder and try again.'
  }
  async function run() {
    if (calculate.disabled||!slice) return
    calculate.disabled=true
    output.replaceChildren()
    const token=++serial
    status.textContent='Checking saved receipt, printers and current inventory…'
    try {
      const data=await window.checkFleet({slice,plates:Number(plates.value),unitsPerPlate:Number(units.value)})
      if (!active()||token!==serial) return
      output.replaceChildren(...report(data).filter(Boolean))
      status.textContent='Report ready. Check again to refresh.'
      output.firstChild.focus()
      output.firstChild.scrollIntoView({block:'start'})
    } catch {if (active()&&token===serial) error()}
    finally {if (active()&&token===serial) calculate.disabled=false}
  }
  let loading=0
  async function choose(id) {
    const token=++loading
    slice=null
    change()
    inputs.children[1]?.remove()
    if (!id) return
    status.textContent='Reading saved slices…'
    try {
      const entries=await window.mappingSlices(id)
      if (!active()||token!==loading) return
      if (!entries.length) {status.textContent='This revision has no saved slices.'; return}
      const picker=select('Saved slice','',[['','Choose a slice'],...entries.map(({slice:s,target})=>
        [String(s.number),'#'+s.number+' · '+short(s.sha256)+' · '+target])],n=>{
          slice=entries.find(item=>item.slice.number===Number(n))?.slice
          change()
        })
      inputs.append(field('Saved slice',picker))
      change()
      picker.focus()
    } catch {if (active()&&token===loading) error()}
  }
  window.listProjects().then(records=>{
    if (!active()) return
    const choices=records.filter(r=>!r.damaged&&r.count>0)
    if (!choices.length) {
      status.textContent='Save a Studio project with an accepted slice, then return to Check printers.'
      plates.disabled=units.disabled=true
      return
    }
    const picker=select('Saved project revision','',[['','Choose a revision'],...choices.map(r=>
      [r.id,short(r.id)+' · '+r.name+' · '+r.branch+' · '+when(r.at)])],choose)
    inputs.append(field('Saved project revision',picker))
    status.textContent='Choose a saved revision. Your open project stays unchanged.'
    picker.focus()
  }).catch(error)
}

export const fleetTool={label:'Check printers',show,requiresDevice:false}
