import {box,span,text,button,el,dialog,select,mono,letter,duration,grams} from './dom.js'

const field=(title,input)=>el('label',{},title,input)
const note=msg=>span('hint',msg)
const code=(title,hash)=>box('revisionHash',title,mono(hash))
const options=row=>row.slots.map(slot=>[String(slot.number),
  [slot.colours,slot.target,slot.layer+' mm','#'+slot.number,slot.sha256.slice(0,10)].filter(Boolean).join(' · ')])

export function initialChoices(items) {
  const latest=items[0]
  const b=latest.slots[0]
  const older=items.slice(1).find(row=>row.slots.some(s=>s.sha256!==b.sha256))??latest
  const a=older.slots.find(s=>s.sha256!==b.sha256)??b
  return [[older,a],[latest,b]]
}

export function chooseRevisions(items,back,review) {
  const labels=items.map(r=>[r.id,r.name+' · '+r.branch+' · '+r.id.slice(0,10)])
  const help=box('hint')
  const submit=button('Open saved comparison',()=>review(picks.map(p=>p.value())),{class:'primary'})
  function refresh() {
    const [a,b]=picks.map(p=>p.value())
    submit.disabled=a.sha256===b.sha256
    help.textContent=submit.disabled?'These rows have identical G-code. Choose a different slice.':
      'Read both saved toolpaths again. Differences use B minus A. The current model and edits stay in Prepare.'
  }
  const picks=initialChoices(items).map(([row,slot],i)=>{
    const title='Revision '+letter(i),label='Slice '+letter(i)
    const slices=select(label,String(slot.number),options(row),refresh)
    const detail=note('')
    const update=()=>{
      detail.textContent=new Date(row.at).toLocaleString()+' · '+row.modelName+' · '+row.id.slice(0,12)
    }
    update()
    const revisions=select(title,row.id,labels,id=>{
      row=items.find(r=>r.id===id)
      slices.replaceChildren(...options(row).map(([value,name])=>el('option',{value},name)))
      update()
      refresh()
    })
    return {node:box('savedChoice',field(title,revisions),field(label,slices),detail),
      value:()=>{
        const {number,sha256}=row.slots.find(s=>s.number===Number(slices.value))
        return {revision:row.id,number,sha256}
      }}
  })
  refresh()
  dialog('Compare saved plans',box('projectShelf',
    note('Choose the exact slice on each side. A revision can retain older slices at other poses.'),
    ...picks.map(p=>p.node),help,box('savedActions',button('Back to projects',back,{class:'secondary'}),submit)))
}

export function savedDifferences(a,b) {
  const changes=[]
  if (a.modelSha!==b.modelSha) changes.push('source mesh')
  if (a.plan.scale!==b.plan.scale||a.plan.rotation.some((r,i)=>r!==b.plan.rotation[i])) changes.push('pose or scale')
  if (a.target.printer!==b.target.printer) changes.push('printer')
  if (a.target.slicer!==b.target.slicer||a.scenario.version!==b.scenario.version) changes.push('slicer or build')
  if (a.plan.layer!==b.plan.layer) changes.push('layer height')
  if (a.plan.infill!==b.plan.infill) changes.push('infill')
  if (a.plan.support!==b.plan.support) changes.push('supports')
  if (JSON.stringify(a.handoff?.parts)!==JSON.stringify(b.handoff?.parts)) changes.push('colour assignment')
  if (!changes.length&&a.scenario.posedSha256!==b.scenario.posedSha256) changes.push('placed mesh')
  return changes
}

export function savedPlanEvidence(s,callbacks) {
  const changed=savedDifferences(...s.inputs)
  const cards=s.inputs.map((f,i)=>{
    const {scenario:r,plan:p}=f
    const j=s.docs[i].job
    const parts=f.handoff?.parts
    return box('savedChoice',text(letter(i)+' · '+r.name+' · '+r.branch+' · #'+r.number),
      note('Saved target · '+f.target.label+' · '+(r.version??'Build unknown')),
      f.stale?span('caution','Historical setup · current installation differs or is unavailable.'):null,
      text('Derived bounds · '+r.boundsMm.join(' × ')+' mm'),
      note('Requested rotation XYZ · '+p.rotation.join(' / ')+'° · scale '+p.scale+'×'),
      note('Requested · '+p.layer+' mm layers · '+p.infill+'% infill · supports '+(p.support?'on':'off')),
      note(parts?'Reviewed logical colours · '+parts.map(v=>'T'+v.logical+' '+v.assigned).join(' / '):
        'Standard geometry handoff · no reviewed colour map.'),
      text('Slicer estimate · '+duration(j.declared_s)+' · '+
        (j.declared_micro_g==null?'Mass unknown':grams(j.declared_micro_g/1e6))),
      note('Derived from source markers · '+(j.layers.length?j.layers.length+' layers':'Layer count unknown')),
      el('details',{},el('summary',{},'Sources and assumptions '+letter(i)),
        note('Bounds use the prepared mesh in millimetres. STL units are assumed. Rotation, scale and process requests come from this slice. See resolved settings for applied values.'),
        code('Revision',r.revision),code('Source mesh',f.modelSha),code('Placed mesh',r.posedSha256),
        code('G-code',f.sha256),code('Original receipt',f.receiptSha256),
        f.handoff?code('Original 3MF',f.handoff.originalSha256):null))
  })
  dialog('What changed between saved plans?',box('projectShelf',
    text(changed.length?'Changed · '+changed.join(', '):'The compared requests match. Check resolved settings.'),
    note('The original forecasts stay in their revisions. This comparison reads the archived G-code with the current analyzer. A difference cannot establish cause, print quality, physical use or elapsed time.'),
    ...cards,box('savedActions',
      ...[['Trace time','time'],['Trace mass','mass'],['Trace layers','layers'],['Resolved settings','settings']]
        .map(([title,key])=>button(title,callbacks[key],{class:'secondary'})))))
}
