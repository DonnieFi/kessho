import {$,box,button,el,glyph,mono,notice,select,span,text} from './dom.js'
import {availability,capabilities,connections,examples,feeders,feeds,feedStates,findings,modelName} from './devices.js'
import {editPrinter} from './device-form.js'

const when=date=>date?new Date(date).toLocaleString():''
const unknown='Unknown'
const mm=n=>n===null?unknown:n+' mm'
const field=(label,value,at)=>box('deviceField',span('',label),text(value??unknown),
  at?span('deviceDate','Entered '+when(at)):null)
const section=(label,...body)=>el('section',{class:'block'},box('eyebrow',label),...body)
const short=id=>id.slice(0,8)

// Front-left origin. Draw only dimensions supplied by this physical record.
// No stock printer dimensions, profile defaults or implicit free areas.
function diagram(device,top) {
  const [x,y,z]=device.buildMm
  if (!(x&&y)) return box('unknownPlate',glyph('printer',72),text('Plate dimensions unknown'),
    span('hint','Enter X and Y to see the usable area and exclusions.'))
  const height=top?0:z??0
  const project=(u,v,w=0)=>top?[u,-v]:[(u+v)*.866,(u-v)*.45-w]
  const min=project(0,y,height)[1],max=project(x,0)[1],width=project(x,y)[0]
  const scale=Math.min(476/width,324/(max-min))
  const point=(...args)=>{
    const [px,py]=project(...args)
    return [280+(px-width/2)*scale,195+(py-(max+min)/2)*scale]
  }
  const svg=(tag,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v)
    return node
  }
  const image=svg('svg',{viewBox:'0 0 560 400',role:'img',
    'aria-label':(top?'Top view':'Build volume')+' · '+device.buildMm.map(mm).join(' × ')})
  const line=(a,b,cls)=>image.append(svg('polyline',{class:cls,points:[point(...a),point(...b)].join(' ')}))
  const rect=(u,v,w,d,h,cls)=>{
    const points=[[u,v],[u+w,v],[u+w,v+d],[u,v+d]].map(([a,b])=>point(a,b,h))
    image.append(svg('polygon',{class:cls,points:points.join(' ')}))
  }
  rect(0,0,x,y,0,'bedShape')
  const grid=[1,2,5,10,20,25,50,100,200,500].find(step=>Math.max(x,y)<=16*step)
  for (let a=grid;a<x;a+=grid) line([a,0],[a,y],'bedGrid')
  for (let b=grid;b<y;b+=grid) line([0,b],[x,b],'bedGrid')
  for (const [u,v,w,d] of device.exclusionsMm??[]) {
    rect(u,v,w,d,0,'bedExclusion')
    line([u,v],[u+w,v+d],'bedCross')
    line([u+w,v],[u,v+d],'bedCross')
  }
  if (height) {
    for (const [u,v] of [[0,0],[x,0],[0,y],[x,y]]) line([u,v],[u,v,height],'bedWall')
    rect(0,0,x,y,height,'bedWall')
  }
  const [cx,cy]=point(0,0)
  image.append(svg('circle',{cx,cy,r:4,fill:'var(--mint)'}))
  const origin=svg('text',{x:cx,y:cy+21,fill:'var(--mint)'})
  origin.textContent='0, 0'
  image.append(origin)
  return image
}

export function workshop({active,study,extensions=[]}) {
  let library,selection,history,index,loading=false,simulation=false,top=false
  const add=button('Add printer',()=>editPrinter(null,saved),{class:'primary',id:'addDevice',hidden:true},
    glyph('plus',17),'Add printer')
  $('.actions').append(add)

  function saved(record) {
    notice('Saved printer revision '+record.sequence+'.')
    void load(record.id)
  }
  function rail() {
    const root=$('#rail')
    const refresh=button('Reload printers',()=>load(selection),{class:'deviceLink',disabled:loading},'Reload')
    const choices=[]
    const items=library.items.map(({id,latest,damaged},i)=>{
      const name=damaged?'Damaged record':latest.value.name
      choices.push([id,name+' · '+short(id)])
      return button('Select '+name+' · '+short(id),()=>load(id,false),
        {class:'scenario deviceRow','aria-pressed':selection===id,disabled:loading},text(String(i+1).padStart(2,'0')),
        box('stack',text(name),span('',damaged?'Review only':modelName(latest.value)),mono(short(id))))
    })
    const toggle=button(simulation?'My printers':'View examples',()=>{
      if (loading) return
      simulation=!simulation
      void load()
    },{class:'secondary',disabled:loading})
    root.replaceChildren(section(simulation?'Simulated records':'Equipment · '+items.length,
      ...(items.length?[select('Choose printer',selection,choices,id=>load(id,false)),...items]:
        [span('hint','No printers saved yet.')])),
      section('Local workshop',toggle,
        simulation?span('caution','Simulated data. Your own printers stay separate.'):
          span('hint','Printer records are independent of slicing profiles.'),
        simulation?null:refresh))
    if (!simulation&&extensions.length) {
      const current=history&&!history.damaged&&index===history.records.length-1?history.records[index]:null
      root.prepend(section('Tools',...extensions.flatMap(({label,show,requiresDevice,summary})=>[
        button(label,()=>show({device:structuredClone(current||null),reload:()=>load(selection)}),
          {class:'secondary',disabled:loading||requiresDevice&&!current}),
        current&&summary?summary(history.records):null])))
    }
    if (library.full||!simulation&&!library.canAdd)
      root.append(section('Storage',span('caution','Library limit reached. Use a new private output directory for more records.')))
  }
  function feedControls() {
    const list=$('#transport .feedList'),nav=$('#transport .feedNav')
    if (!list||!nav) return
    const end=list.scrollWidth-list.clientWidth
    nav.hidden=end<=0
    nav.firstChild.disabled=list.scrollLeft<=0
    nav.lastChild.disabled=list.scrollLeft>=end-1
  }
  window.addEventListener('resize',feedControls)
  function show() {
    if (!active()) return
    add.disabled=loading||simulation||!library?.canAdd
    const stage=$('#stage'),inspector=$('#inspector'),transport=$('#transport')
    const record=history?.records[index]
    const historical=record&&(history.damaged||index<history.records.length-1)
    rail()
    inspector.replaceChildren()
    transport.replaceChildren()
    if (!record) {
      const damaged=history?.damaged
      stage.replaceChildren(box('workshopEmpty',glyph(damaged?'warning':'printer',72),
        el('h1',{},damaged?'Unreadable printer record':'Build your workshop'),
        el('p',{},damaged?'Check your private backup. This printer cannot be edited. Other verified records remain available.':
          'Record a physical printer, its build area and what you last checked. Start with a name and model.'),
        damaged?null:button('Record a printer',()=>editPrinter(null,saved),{class:'primary',disabled:!library.canAdd},
          glyph('plus'),'Record a printer')))
      inspector.append(section('How it works',text('Manual entries'),
        el('p',{},'Every printer gets its own nozzle, tray state and calibration history.'),
        text('File export only'),el('p',{},'No account or printer connection. Studio cannot start a print.')))
      transport.append(section('Feed positions',span('hint','Add a printer to record trays and an external feed.')))
      return
    }
    const {id,value:d,entered,sequence}=record
    const status=simulation?'Simulation':history.damaged?'Damaged history · review only':
      historical?'Earlier revision · review only':'Manual record'
    const map=box('bedMap',diagram(d,top))
    const view=button('Change plate view',()=>{
      top=!top
      map.replaceChildren(diagram(d,top))
      view.textContent=top?'Isometric':'Top view'
    },{class:'secondary',disabled:!d.buildMm[0]||!d.buildMm[1]},top?'Isometric':'Top view')
    const exclusions=d.exclusionsMm
    stage.replaceChildren(box('workshopPlate',
      box('between',box('deviceIdentity',
        span(historical||simulation?'caution':'eyebrow',status+' · '+short(id)),
        el('h1',{},d.name),span('',modelName(d))),view),
      map,box('bedLegend',
        ...d.buildMm.map((v,i)=>box('stack',span('eyebrow','XYZ'[i]),text(mm(v)))),
        box('stack',span('eyebrow','Exclusions'),span(exclusions===null?'caution':'',
          exclusions===null?unknown:exclusions.length?exclusions.length+' recorded':'None')))))
    const revision=select('Printer revision',String(index),history.records.map((item,i)=>
      [String(i),'#'+item.sequence+' · '+(simulation?'Example':when(item.at))]).reverse(),
    value=>{index=Number(value);show()})
    revision.disabled=history.records.length<2
    const edit=button('Edit printer',()=>editPrinter(record,saved),
      {class:'secondary',disabled:simulation||historical||loading||library.full||sequence>=library.maxVersions},
      glyph('settings',15),'Edit printer')
    inspector.append(box('deviceTitle',text('Printer record'),edit),
      section('History',revision,
        history.damaged?span('caution','Later records could not be verified. Restore your backup to resume edits.'):
          historical?button('Latest revision',()=>{index=history.records.length-1;show()},{class:'deviceLink'}):
          sequence>=library.maxVersions?span('caution','Revision limit reached.'):null,
        field('Availability',availability[d.availability],entered.availability),
        field('Connection',connections[d.connection],entered.connection)),
      section('Hardware',field('Nozzle',mm(d.nozzleMm)),field('Material',d.nozzleMaterial),
        field('Changes',d.modifications),field('Calibration',d.calibration,entered.calibration),
        field('Firmware',d.firmware),
        exclusions?.length?el('details',{},el('summary',{},'Excluded rectangles'),
          span('hint','X, Y · width × depth in mm'),
          ...exclusions.map(([x,y,w,h])=>mono([x,y].join(', ')+' · '+w+' × '+h))):null),
      section('Connection checks',
        ...Object.entries(capabilities).map(([key,title])=>field(title,findings[d.capabilities[key]],entered.capabilities[key])),
        span('hint','Recorded for this printer and firmware. Kessho has no device controls.')))
    const feedList=box('feedList',d.trays===null?span('hint','Tray count unknown'):null,
      ...feeds(record).map((feed,i)=>box('feedState',glyph('spool',18),
        box('stack',text(feed.key==='external'?'External':'Tray '+(i+1)),
          span(feed.state==='loaded'?'approved':'hint',feedStates[feed.state]??unknown),
          feed.enteredAt?span('deviceDate',when(feed.enteredAt)):null))))
    const scroll=sign=>feedList.scrollBy({left:sign*feedList.clientWidth*.8})
    transport.append(box('feedPanel',
      box('between',box('eyebrow','Feed positions'),span('hint',feeders[d.feeder]??'Feeder unknown'),
        box('feedNav',button('Previous feeds',()=>scroll(-1),{},glyph('prev',15)),
          button('Next feeds',()=>scroll(1),{},glyph('next',15)))),feedList))
    feedList.onscroll=feedControls
    feedControls()
    inspector.scrollTop=0
  }
  async function load(id,refresh=true) {
    if (loading||!active()) return
    loading=add.disabled=true
    const stage=$('#stage')
    stage.setAttribute('aria-busy','true')
    for (const button of document.querySelectorAll('main button,main select')) button.disabled=true
    try {
      if (simulation) {
        const items=examples().map(record=>({id:record.id,latest:record,damaged:false}))
        library={items,canAdd:false}
      } else if (refresh) {
        library=await window.listDevices()
        library.items.sort((a,b)=>(a.latest?.value.name??'').localeCompare(b.latest?.value.name??'')||a.id.localeCompare(b.id))
      }
      const row=library.items.find(item=>item.id===id)??library.items[0]
      selection=row?.id
      history=!row?null:simulation?{records:[row.latest],damaged:false}:await window.deviceHistory(selection)
      index=(history?.records.length??0)-1
      if (row) {
        row.damaged=history.damaged
        row.latest=history.damaged?null:history.records[index]
      }
      loading=false
      show()
    } catch {
      if (!active()) return
      for (const selector of ['#rail','#inspector','#transport']) $(selector).replaceChildren()
      stage.replaceChildren(box('workshopEmpty',glyph('warning',60),el('h2',{},'Workshop unavailable'),
        el('p',{},'Check the private output folder, saved records and Workshop key.'),
        button('Reload printers',()=>load(),{class:'secondary'})))
    } finally {
      loading=false
      stage.removeAttribute('aria-busy')
    }
  }
  function mount() {
    for (const selector of ['#rail','#inspector','#transport']) $(selector).replaceChildren()
    $('#stage').append(box('workshopEmpty',span('hint','Reading local records…')))
    $('footer').replaceChildren(glyph('workshop',16),text('WORKSHOP'),span('divider'),
      span('','File export only · No printer connected'),span('grow'),
      button('Workshop design study',()=>study('Workshop'),{},'Design study'))
    void load(selection)
  }
  return {mount,add}
}
