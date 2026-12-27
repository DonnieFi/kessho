import {$,button,dialog,box,el,glyph,notice,select,span,text} from './dom.js'
import {checkedPlan,initialPlan,same,settings} from './plan.js'

const fields=[['layer','Layer height'],['infill','Infill'],['support','Supports']]
const label=t=>t.printer.toUpperCase()+' · '+t.slicerName
const format=(key,value)=>value==null?'Unknown':key==='layer'?value.toFixed(2)+' mm':
  key==='infill'?value+'%':value?'On':'Off'
const description=p=>format('layer',p.layer)+' · '+format('infill',p.infill)+' infill · supports '+
  format('support',p.support).toLowerCase()
const table=(header,rows)=>el('table',{},el('thead',{},el('tr',{},
  header.map(s=>el('th',{scope:'col'},s)))),el('tbody',{},rows.map(([name,...cells])=>
  el('tr',{},el('th',{scope:'row'},name),cells.map(c=>el('td',{},c))))))
const cancel=()=>button('Cancel',()=>$('dialog').close(),{class:'secondary'})
const actions=(...items)=>box('presetActions',...items)

// The destination starts with its own choices. Source and destination can
// differ in printer, slicer or nozzle. Never copy a bag of native options.
export function transferRows(from,to) {
  const {target:t}=to
  const blocked=from.missing||from.compatible===false||from.target.nozzleMm!==t.nozzleMm||
    from.target.material!==t.material
  return fields.map(([key,name])=>{
    const value=from.options[key],current=to.options[key]
    const allowed=key==='layer'?t.layers.includes(value):key==='infill'?t.fills.includes(value):
      value===false||value===true&&t.supports
    const status=value==null?'Unknown':blocked||!allowed?'Unsupported':
      value===current?'Unchanged':'Compatible'
    return {key,name,value,current,status}
  })
}

export function transferChoice(from,to,keys) {
  const choices=settings(to.options)
  const remaining=new Set(keys)
  for (const {key,value,status} of transferRows(from,to)) {
    if (!remaining.has(key)||status!=='Compatible') continue
    choices[key]=value
    remaining.delete(key)
  }
  if (remaining.size) throw Error('Choose compatible fields only.')
  return settings(checkedPlan({...initialPlan(),...choices}))
}

export function presetMenu({targets,enabled,state,busy,wait,paint,step,changed}) {
  document.head.append(el('link',{rel:'stylesheet',href:'/presets.css'}))
  let records=[]
  const ids=()=>records.map(s=>s.id)
  const reset=items=>{records=items??[]}
  const number=s=>'#'+(records.indexOf(s)+1)
  const canCapture=t=>enabled&&['cc2','p1s'].includes(t?.printer)
  const targetOf=s=>!s.historical&&targets.find(t=>t.id===s.target&&t.version===s.version)
  const latest=t=>records.findLast(s=>!s.imported&&targetOf(s)===t)
  const title=s=>number(s)+' · '+(targetOf(s)?label(targetOf(s)):s.target)+' · '+
    (s.imported?'Archive':s.restored?'Revert':s.sliced?'Slice':'Plan')
  function now() {
    const {target,plan,entry}=state()
    return {target:target.id,plan,link:entry?.native?entry.link:null}
  }

  async function capture(add,done) {
    if (busy()) return
    $('dialog').close()
    wait(true,'Checking private presets…')
    let ok=false
    try {
      records=await window.capturePresets({keep:ids(),add:await add()})
      changed()
      ok=true
    } catch {
      dialog('Could not keep this preset',el('p',{},'Check the installed profiles, JSON files and project limits. Earlier revisions are unchanged.'))
    } finally {wait(false);paint()}
    if (ok) done(records.at(-1))
  }

  function menu() {
    if (busy()) return
    const {target,plan}=state()
    const importFiles=el('input',{type:'file',multiple:true,hidden:true,accept:'.json'})
    const problem=span('caution')
    importFiles.onchange=()=>{
      const files=[...importFiles.files]
      if (!files.length) return
      if (files.length<3||files.length>64||files.reduce((n,f)=>n+f.size,0)>1024**2) {
        problem.textContent='Choose 3 to 64 native JSON files up to 1 MiB in total.'
        return
      }
      capture(async()=>[{target:target.id,files:await Promise.all(files.map(async file=>
        new Uint8Array(await file.arrayBuffer()).toBase64()))}],menu)
    }
    const can=canCapture(target)&&records.length<64
    const body=box('presetBody',box('presetIntro',
      box('stack',text(target?label(target):'Saved profiles · review only'),span('hint',description(plan))),
      button('Take snapshot',()=>capture(()=>[now()],menu),{class:'primary',disabled:!can},
        glyph('plus',17),'Take snapshot')),
      box('hint','Snapshots stay in this window until you save a project. Each revision keeps the original native profiles privately.'),
      el('details',{},el('summary',{},'Archive native JSON profiles'),
        el('p',{},'Choose one machine, process and filament profile for this target, including any parents and templates. Up to 64 files and 1 MiB total.'),
        el('p',{},'Only compatible layer height, infill and support choices can transfer. Names, scripts and other native data stay private. No uploaded file runs in a slicer.'),
        importFiles,problem,button('Choose profile files',()=>importFiles.click(),{class:'secondary',disabled:!can})))
    dialog('Preset history',body)
    if (records.length===64) body.append(span('caution','Snapshot limit reached. Earlier revisions remain available.'))
    if (!records.length) return body.append(span('muted','Take two snapshots to compare revisions.'))
    const options=records.map(s=>[s.id,title(s)]).reverse()
    const first=select('Earlier preset',records.at(-2)?.id??records[0].id,options,draw)
    const second=select('Selected preset',records.at(-1).id,options,draw)
    const details=box('presetDiff')
    body.append(box('presetSelectors',el('label',{},'Earlier preset',first),
      el('label',{},'Selected preset',second)),details)
    function draw() {
      const [a,b]=[first,second].map(node=>records.find(s=>s.id===node.value))
      const to=targetOf(b),available=to&&b.compatible&&!b.missing
      const counts=box('hint','Comparing private native fields…')
      const ancestry=b.sections.machine.inherited!=null
      details.replaceChildren(
        box('between',span(available?'approved':'caution',b.missing?'Missing parent · review only':
          !b.compatible?'Incompatible machine, nozzle or filament · review only':
          !to?'Slicer unavailable · review only':b.sliced?'Verified slicer inputs and resolved settings':
          b.imported?'Archive only · eligible choices can transfer':'Requested overlay · no slice attached'),
          span('hint',b.version+' · '+new Date(b.at).toLocaleString())),
        table(['Preference',number(a),number(b)+' base',number(b)+' result'],fields.map(([key,name])=>[
          name,format(key,a.options[key]),format(key,b.base[key]),format(key,b.options[key])])),
        counts,
        box('hint',b.missing?'Some parents were absent. Their inherited field counts are unknown.':ancestry?'Inherited values count parent and template fields before local overrides.':
          'This installation kept resolved profiles and ancestor hashes. Original parent files are unavailable.'),
        actions(button('Export preferences',()=>exportChoices(b),
          {class:'secondary',disabled:!available||Object.values(b.options).includes(null)}),
        button('Review transfer',()=>transfer({...b,target:to},target),
          {class:'secondary',disabled:!available||!can}),
        button(b.imported?'Restore private archive':'Revert to preset',()=>revert(b,to),
          {class:'primary',disabled:!to||!can||!b.imported&&!available})))
      window.comparePresets({a:a.id,b:b.id}).then(rows=>{
        counts.replaceChildren(table(['Native profile','Inherited','Added','Removed','Changed','Unchanged'],
          Object.entries(rows).map(([key,r])=>[key==='machine'?'Machine':key==='filament'?'Filament':'Process',
            b.sections[key].inherited??'Unknown',r.added,r.removed,r.changed,r.unchanged])),
          span('hint',Object.values(rows).reduce((n,r)=>n+r.unknownChanged,0)+' unknown fields differ. Names and values remain private.'))
      }).catch(()=>{counts.textContent='Native comparison unavailable. Reopen this project.'})
    }
    draw()
  }

  function exportChoices(record) {
    const save=button('Save reviewed preferences',async e=>{
      if (!e.isTrusted||save.disabled) return
      save.disabled=true
      try {
        const saved=await window.exportPreferences(record.id)
        if (save.isConnected&&$('dialog').open) dialog('Preferences saved',text(saved.name),
          box('hint','Saved in your private export folder.'))
      } catch {notice('Could not save these preferences. Check the output folder.')}
      finally {save.disabled=false}
    },{class:'primary'})
    dialog('Export preferences?',box('presetBody',text(title(record)),text(description(record.options)),
      box('hint','Save only the target, slicer version and these three preferences as JSON. Native profile data stays private.'),
      actions(cancel(),save)))
  }

  function revert(record,t) {
    const {plan}=state()
    const confirm=button(record.imported?'Confirm archive restore':'Confirm revert',e=>{
      if (!e.isTrusted) return
      capture(()=>[{target:t.id,restore:record.id}],s=>{
        if (s.imported) return menu()
        step({...plan,...s.options},'preset',t,s.id)
      })
    },{class:'primary'})
    dialog('Restore '+number(record)+'?',box('presetBody',
      text(label(t)),table(['Preference','Current','Restored'],fields.map(([k,name])=>[
        name,format(k,plan[k]),format(k,record.options[k])])),
      box('hint',record.imported?'Append an exact private copy. The plate and installed profiles stay unchanged.':
        'Append a revision and restore these settings for the selected slicer. The pose and earlier slices stay in the project.'),
      actions(cancel(),confirm)))
  }

  function switchTarget(to) {
    const {target,plan}=state()
    paint() // Restore the native selector before opening a tentative choice.
    if (!busy()&&to!==target) transfer({target,options:settings(plan)},to)
  }

  function transfer(from,t) {
    const {target,plan,model}=state()
    const saved=latest(t)
    const to={target:t,options:t===target?settings(plan):saved?.options??settings(initialPlan())}
    const rows=transferRows(from,to)
    const selected=new Set()
    const result=box('hint')
    const confirm=button('Confirm transfer',e=>{
      if (!e.isTrusted||busy()) return
      const next={...plan,...transferChoice(from,to,selected)}
      const add=[]
      // Remember unsnapshotted source choices without editing that profile.
      if (model&&t!==target&&canCapture(target)&&!same(latest(target)?.options,settings(plan))) add.push(now())
      if (model&&canCapture(t)) add.push({target:t.id,plan:next})
      const finish=s=>{
        $('dialog').close()
        step(next,'preset',t,canCapture(t)?s?.id??null:null)
      }
      if (add.length) capture(()=>add,finish)
      else finish()
    },{class:'primary'})
    function update() {
      const p=transferChoice(from,to,selected)
      result.textContent='After confirmation · '+description(p)
      confirm.disabled=t===target&&!selected.size
    }
    const choices=rows.map(({key,name,value,current,status})=>{
      const check=status==='Compatible'?el('input',{type:'checkbox','aria-label':'Transfer '+name,
        onchange:e=>{if (e.target.checked) selected.add(key);else selected.delete(key);update()}}):null
      return [name,format(key,value),format(key,current),check?el('label',{},check,status):status]
    })
    const fixed=(name,a,b)=>[name,a,b,a===b?'Unchanged':'Replaced']
    const hardware=[
      fixed('Printer',from.target.printer.toUpperCase(),t.printer.toUpperCase()),
      fixed('Slicer',from.target.slicerName,t.slicerName),
      fixed('Nozzle',from.target.nozzleMm+' mm',t.nozzleMm+' mm'),
      fixed('Material',from.target.material,t.material),
      ['Temperatures, speeds and limits','Private','Keep target','Unsupported'],
      ['Scripts and hooks','Private','Keep target','Unsupported'],
      ['Other native fields','Private','Keep target','Unknown']]
    dialog('Review preset transfer',box('presetBody',
      box('presetIntro',text(label(from.target)),glyph('redo'),text(label(t))),
      box('hint','Select compatible preferences to copy. Unchecked values keep the destination’s '+
        (t===target?'current settings.':saved?'last snapshot.':'defaults.')),
      table(['Setting','Source','Destination','Transfer'],[...choices,...hardware]),
      result,actions(cancel(),confirm)))
    update()
  }
  function control(target,model) {
    if (!canCapture(target)&&!records.length) return null
    return button('Preset history',menu,{class:'secondary',disabled:!model},glyph('branch',15),'Preset history')
  }
  return {control,switchTarget,ids,reset}
}
