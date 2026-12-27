import {box,button,dialog,el,glyph,mono,select,span,text} from './dom.js'
import {spoolForm} from './spool-forms.js'
import {evidence,grams,holdLimit,placements,reviewDays,spoolmanBytes,spoolRevision,stock} from './stock.js'

const when=value=>value?new Date(value).toLocaleString():'Unknown'
const code=record=>record.id.slice(0,8)
const lot=c=>c.lot?'Lot '+c.lot:'Lot unknown'
const title=(c,id)=>[c.name,lot(c),id.slice(0,8)].join(' · ')
const note=message=>span('hint',message)
const flag=message=>span('caution',message)
const secondary=(label,click,disabled=false)=>button(label,click,{class:'secondary',disabled})
const field=(name,value)=>box('spoolField',span('',name),text(value??'Unknown'))
const group=(title,...items)=>el('section',{class:'stockSection'},box('eyebrow',title),...items)
const fields=(...items)=>box('spoolFacts',...items)
const signed=mg=>mg===null?'Unknown':'±'+grams(mg)
const state=s=>s.archived?'Archived':s.stale?'Stale · '+evidence[s.basis]:evidence[s.basis]
const which=record=>{
  const v=record.value
  return ({create:record.source==='spoolman'?'Copied from Spoolman':'Added spool',edit:'Edited details',
    observe:'New balance',consume:'Usage · '+v.eventId,reserve:'Held · '+v.holdId,adjust:'Adjusted · '+v.holdId,release:'Released · '+v.holdId})[v.type]
}

function swatch(c) {
  // Only validated RRGGBB[AA] data is used for the fill. The printed label
  // and lot remain independent of this purely illustrative colour sample.
  if (!c.hex) return glyph('spool',24)
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg'),circle=document.createElementNS(ns,'circle')
  for (const [k,v] of Object.entries({width:24,height:24,viewBox:'0 0 24 24','aria-hidden':'true'})) svg.setAttribute(k,v)
  for (const [k,v] of Object.entries({cx:12,cy:12,r:8,fill:'none',stroke:'#'+c.hex,'stroke-width':6})) circle.setAttribute(k,v)
  svg.append(circle)
  return svg
}

function details(c,identity) {
  return group('Spool details',
    fields(field('Material',c.material),field('Colour',c.colour),field('Colour hex',c.hex&&'#'+c.hex),
      field('Lot',c.lot),field('Placement',placements[c.placement]),field('Storage',c.location),
      field('Manufacturer',c.manufacturer),field('Source',c.source),
      field('Initial net',grams(c.initialMg)),field('Empty tare',grams(c.tareMg)),
      field('Diameter',c.diameterMm&&c.diameterMm+' mm'),field('Density',c.densityGcm3&&c.densityGcm3+' g/cm³'),
      field('Price per spool',c.price),field('Currency',c.currency)),
    identity?fields(field('Spoolman library',identity.library),field('Spool ID',identity.spoolId),
      field('Filament ID',identity.filamentId),field('Snapshot row',identity.row)):null,
    identity?.sha256?mono('File SHA-256 '+identity.sha256):null)
}

function reading(record) {
  const b=record.spool.balance
  return group('Balance evidence',fields(field('Observation',evidence[b.basis]),
    field(b.basis==='gross'?'Gross reading':'Net reading',grams(b.amountMg)),
    b.basis==='gross'?field('Applied tare',grams(b.tareMg)):null,
    field('Original uncertainty',signed(b.observedUncertaintyMg)),field('Observed',when(b.observedAt)),field('Entered',when(b.recordedAt)),
    b.lastUseAt?field('Last usage entry',when(b.lastUseAt)):null,
    field('Source',b.source),field('Usage since entry',grams(b.consumedMg))),
    note('A deduction leaves an estimated balance. Review readings after '+reviewDays+' days. A missing uncertainty leaves the lower bound unknown.'))
}

function event(record) {
  const v=record.value
  if (v.type==='consume') return group('Recorded usage',fields(
    field('Usage reference',v.eventId),field('Amount',grams(v.amountMg)),
    field('Evidence',v.evidence==='weighed'?'Weighed':'Estimated'),field('Uncertainty',signed(v.uncertaintyMg)),
    field('Applies to',v.holdId??'Unreserved stock'),field('Note',v.source)))
  if (v.type==='reserve'||v.type==='adjust') return text('Reserved '+grams(v.amountMg)+' · '+v.holdId)
  if (v.type==='release') return text('Released '+v.holdId)
  return null
}

export function openSpools() {
  const root=box('spoolPane')
  const popup=dialog('Spool inventory',root)
  const heading=popup.querySelector('h2')
  const close=popup.querySelector('.dialog-head button')
  let library,history,index,selection,editing=false,busy=false,filter=''
  const current=()=>popup.open&&root.isConnected
  function lock(state) {
    busy=state
    root.inert=state
    close.disabled=state
    root.setAttribute('aria-busy',String(state))
  }
  const cancel=e=>{
    if (busy||editing) e.preventDefault()
    if (editing&&!busy) show()
  }
  popup.addEventListener('cancel',cancel)
  popup.addEventListener('close',()=>{
    popup.removeEventListener('cancel',cancel)
    root.remove()
  },{once:true})

  async function load(id,refresh=true,message='') {
    if (busy||!current()) return
    lock(true)
    try {
      if (refresh) {
        library=await window.listSpools()
        library.items.sort((a,b)=>{
          const ca=a.latest?.spool.catalog,cb=b.latest?.spool.catalog
          return Number(!!ca?.archived)-Number(!!cb?.archived)||
            (ca?.name??'').localeCompare(cb?.name??'')||(ca?.lot??'').localeCompare(cb?.lot??'')||a.id.localeCompare(b.id)
        })
      }
      const item=library.items.find(row=>row.id===id)??library.items[0]
      selection=item?.id
      history=selection?await window.spoolHistory(selection):null
      index=(history?.records.length??0)-1
      if (item) {
        item.damaged=history.damaged
        item.latest=item.damaged?null:history.records[index]
      }
      if (current()) {lock(false);show(message)}
    } catch {
      if (!current()) return
      editing=false
      root.replaceChildren(flag('Could not read the private spool library. Check the Workshop folder and key.'),
        secondary('Reload inventory',()=>load()))
    } finally {lock(false)}
  }

  function editor(spec,save,identity) {
    editing=true
    heading.textContent=spec.title
    const alert=el('div',{role:'alert',class:'spoolError caution',hidden:true})
    const accept=el('button',{type:'submit',class:'primary'},spec.submit)
    const body=box('spoolScroll',identity?text(identity):null,...spec.content)
    const form=el('form',{class:'spoolForm',autocomplete:'off'},body,alert,
      box('spoolEnd',secondary('Cancel',()=>show()),accept))
    root.replaceChildren(form)
    const report=message=>{alert.textContent=message;alert.hidden=false}
    form.addEventListener('invalid',e=>{
      const group=e.target.closest('details')
      if (group) group.open=true
    },true)
    form.onsubmit=async e=>{
      e.preventDefault()
      if (!e.isTrusted||busy) return
      let input
      try {input=spec.read()} catch (e) {return report(e.message)}
      lock(true)
      let saved
      try {saved=await save(input)}
      catch {
        report('No change confirmed. Check for an existing reference or Spoolman ID, or reload to check for newer revisions and storage limits.')
      } finally {lock(false)}
      if (!saved||!current()) return
      filter=''
      await load(saved.id,true,saved.replayed?'Already recorded. No additional deduction.':'Saved revision '+saved.sequence+'.')
    }
    body.querySelector('input:not(:disabled),select')?.focus()
    body.scrollTop=0
  }

  function edit(type,record=null,holdId) {
    const spec=spoolForm(type,record,holdId)
    const read=spec.read
    spec.read=()=>{
      const value=read()
      // An exact retry can be valid even if the resulting balance is now
      // too small for a new deduction. Only the locked host decides replay.
      const retry=value.type==='consume'&&history.records.some(r=>r.value.type==='consume'&&r.value.eventId===value.eventId)
      if (!retry) spoolRevision(value,record,new Date().toISOString())
      return {id:record?.id??null,base:record?.revision??null,value}
    }
    editor(spec,v=>window.saveSpool(v),record&&title(record.spool.catalog,record.id))
  }

  async function review(file) {
    if (!file||busy) return
    lock(true)
    let result,data
    try {
      if (!file.size||file.size>spoolmanBytes) throw Error()
      const bytes=new Uint8Array(await file.arrayBuffer())
      let binary=''
      for (let start=0;start<bytes.length;start+=8192) binary+=String.fromCharCode(...bytes.subarray(start,start+8192))
      data=btoa(binary)
      result=await window.reviewSpoolman(data)
    } catch {
      if (current()) show('Choose a Spoolman v1 JSON list with 1–128 unique spools, up to 512 KiB.',true)
      return
    } finally {lock(false)}
    if (!current()) return
    const alias=el('input',{type:'text',required:true,maxLength:32,placeholder:'e.g. bench','aria-label':'Library alias'})
    const currency=el('input',{type:'text',maxLength:3,placeholder:'Unknown','aria-label':'Library currency'})
    const sample=box('spoolReading')
    function preview(row) {
      const {catalog:c,spoolId,filamentId,reading}=result.items[Number(row)-1]
      const duplicate=library.items.some(({latest})=>{
        const id=latest?.spool.identity
        return id?.library===alias.value.trim().toLowerCase()&&id.spoolId===spoolId
      })
      sample.replaceChildren(box('spoolLine',swatch(c),text(c.name),span('hint',lot(c))),
        duplicate?flag('This library and ID are already recorded. Existing balances are never overwritten.'):null,
        c.archived?flag('Archived spool'):null,
        text('Remaining · '+grams(reading.amountMg)),
        note('Any imported weight is a stale estimate until checked. Confirm currency independently. Masses round to 0.001 g and prices to four decimal places.'),
        details({...c,currency:currency.value.trim().toUpperCase()||null},
          {library:alias.value.trim()||null,spoolId,filamentId,row,sha256:result.sha256}))
    }
    const choice=select('Spoolman row','1',result.items.map(r=>[String(r.row),
      '#'+r.spoolId+' · '+r.catalog.name+' · '+lot(r.catalog)]),preview)
    alias.oninput=currency.oninput=()=>preview(choice.value)
    preview('1')
    editor({title:'Review Spoolman snapshot',submit:'Copy selected spool',content:[
      note('Copy a single record into this private library. The source stays unchanged. No sync, tags, comments or assignments.'),
      el('label',{},'Spoolman row',choice),
      box('spoolGrid',el('label',{},'Library alias',alias),el('label',{},'Library currency',currency)),
      note('Use a short local nickname for this library every time. Leave currency blank if unknown.'),sample],
      read:()=>{
        const library=alias.value.trim().toLowerCase(),unit=currency.value.trim().toUpperCase()
        if (!/^[a-z0-9][a-z0-9_-]*$/.test(library)) throw Error('Use letters, digits, underscores and dashes for the library alias.')
        if (unit&&!/^[A-Z]{3}$/.test(unit)) throw Error('Use a three-letter currency code.')
        return {library,currency:unit||null,data,sha256:result.sha256,row:Number(choice.value)}
      }},v=>window.importSpoolman(v))
  }

  function inspector() {
    const r=history?.records[index]
    if (!r) return box('spoolEmpty',glyph('spool',44),text(history?'Unreadable spool record':'Start a spool inventory'),
      note(history?'Restore the private backup to review this spool.':'Add one physical spool, or choose a saved Spoolman v1 JSON list. No printer or account is needed.'))
    const s=stock(r),{catalog:c,identity,holds}=r.spool
    const historical=history.damaged||index!==history.records.length-1
    const damage=library.items.some(item=>item.damaged)
    const full=library.full||r.sequence>=library.maxVersions
    const disabled=historical||full
    const historySelect=select('Spool revision',String(index),history.records.map((item,i)=>[String(i),
      '#'+item.sequence+' · '+which(item)+' · '+when(item.at)]).reverse(),
    value=>{index=Number(value);show();root.querySelector('[aria-label="Spool revision"]').focus()})
    historySelect.disabled=history.records.length<2
    const max=s.availableMg??s.unreservedMg
    return el('div',{class:'spoolDetail',tabIndex:0,role:'region','aria-label':'Selected spool'},
      box('spoolLine',swatch(c),el('h3',{},c.name),mono(code(r)),span('grow'),
        secondary('Edit spool',()=>edit('catalog',r),disabled)),
      box('spoolLine',text(lot(c)),note(c.material??'Material unknown'),note(c.colour??(c.hex?'#'+c.hex:'Colour unknown'))),
      el('label',{},'History',historySelect),
      history.damaged?flag('Damaged history · read only. Restore a trusted backup.'):
        historical?box('spoolLine',flag('Historical revision · read only'),
          secondary('Latest spool revision',()=>{index=history.records.length-1;show()})):
        full?flag('Storage limit reached. Use a new private output directory.'):null,
      box('spoolFigures',
        box('',span('eyebrow','Remaining'),text(grams(s.remainingMg)),span(s.stale||s.archived?'caution':'hint',state(s))),
        box('',span('eyebrow','Reserved'),text(grams(s.reservedMg)),note(holds.length+' active')),
        box('',span('eyebrow','Unreserved'),text(grams(s.unreservedMg)),note('Before uncertainty'))),
      fields(field('Uncertainty',signed(s.uncertaintyMg)),field('Lower bound after holds',grams(s.availableMg))),
      s.stale?flag('Check the balance before reserving or deducting stock.'):null,
      s.conflict?flag('Reservations exceed the current balance. Review the holds below.'):
        s.atRisk?flag('The current evidence cannot confirm enough stock for these reservations.'):null,
      damage?flag('A damaged spool history prevents duplicate checks. Usage recording is paused.'):null,
      box('spoolLine',secondary('Record balance',()=>edit('observe',r),disabled||c.archived),
        secondary('Reserve stock',()=>edit('reserve',r),disabled||!max||holds.length>=holdLimit),
        secondary('Record usage',()=>edit('consume',r),disabled||damage||c.archived||s.stale)),
      event(r),
      holds.length?group('Reservations',...holds.map(h=>box('spoolLine',text(h.holdId),note(grams(h.amountMg)),
        note(when(h.adjustedAt??h.at)),span('grow'),
        button('Adjust '+h.holdId,()=>edit('adjust',r,h.holdId),{class:'secondary',disabled},'Adjust'),
        button('Release '+h.holdId,()=>edit('release',r,h.holdId),
          {class:'secondary',disabled},'Release')))):null,
      reading(r),details(c,identity),
      group('Local identity',mono('Spool '+r.id),mono('Revision '+r.revision)))
  }

  function show(message='',error=false) {
    editing=false
    heading.textContent='Spool inventory'
    const search=el('input',{type:'text','aria-label':'Find spools',value:filter,maxLength:96,placeholder:'Find spools'})
    const detail=inspector()
    const hidden=box('spoolEmpty',text('Choose another spool'),note('Select a match or clear the search to review the current spool.'))
    const rows=box('spoolList')
    const compact=box('spoolChoice')
    function choices() {
      const query=search.value.trim().toLowerCase()
      const matches=library.items.filter(({id,latest})=>{
        const c=latest?.spool.catalog
        return [id,c?.name,c?.lot,c?.colour,c?.material,c?.source,c?.manufacturer,c?.location,
          latest?.spool.identity?.spoolId].some(v=>v!=null&&String(v).toLowerCase().includes(query))
      })
      const options=[]
      rows.replaceChildren(...matches.map(({id,latest})=>{
        const c=latest?.spool.catalog
        const label=c?title(c,id):'Damaged · '+id.slice(0,8)
        const s=latest&&stock(latest)
        options.push([id,label])
        return button('Select '+label,()=>load(id,false),{class:'spoolRow','aria-pressed':selection===id},
          c?swatch(c):glyph('warning',18),
          box('',text(c?.name??'Damaged'),note(c?lot(c)+' · '+id.slice(0,8):id.slice(0,8)),
            span(s?.stale?'caution':'hint',s?[s.remainingMg===null?null:grams(s.remainingMg),state(s)].filter(Boolean).join(' · '):'Review only')))
      }))
      const selected=matches.some(i=>i.id===selection)
      detail.hidden=!selected
      hidden.hidden=selected
      if (!selected&&matches.length) options.unshift(['','Choose a matching spool'])
      const choose=select('Choose spool',selected?selection:'',options,id=>{if (id) void load(id,false)})
      compact.replaceChildren(matches.length?choose:note('No matches'))
      if (!matches.length) rows.append(note('No matches'))
      rows.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
    }
    search.oninput=()=>{filter=search.value;choices()}
    const file=el('input',{type:'file',hidden:true,accept:'.json,application/json','aria-label':'Spoolman JSON file'})
    file.onchange=()=>{const chosen=file.files[0];file.value='';void review(chosen)}
    root.replaceChildren(box('spoolBar',
      button('Add spool',()=>edit('catalog'),{class:'primary',disabled:!library.canAdd},glyph('plus',16),'Add spool'),
      secondary('Import Spoolman',()=>file.click(),!library.canAdd),file,
      secondary('Reload inventory',()=>load(selection),false)),
      ...(message?[el('div',{role:'status',class:error?'caution':'approved'},message)]:[]),
      ...(!library.canAdd?[flag('Inventory limit reached. Use a new private directory for additional spools.')]:[]),
      box('spoolBody',library.items.length?box('spoolSidebar',search,compact,rows):null,detail,library.items.length?hidden:null))
    if (library.items.length) choices()
    root.querySelector('button:not(:disabled)')?.focus()
  }
  root.append(note('Reading private inventory…'))
  void load()
}

export const spoolTool={label:'Spool inventory',requiresDevice:false,show:openSpools}
