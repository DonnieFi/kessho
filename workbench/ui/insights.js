import { $,box,button,dialog,el,glyph,grams,letter,mono,select,span,text } from './dom.js'
import { preferenceSummary } from './priorities.js'
import { warnings } from './panels.js'

const phases=['startup','model','shutdown','unclassified']
const hint=value=>box('hint',value)
const signed=(n,format,delta=false)=>n==null?'Unknown':
  (n<0?'−':delta && n>0?'+':'')+format(Math.abs(n))
const seconds=n=>n+' s'
const mass=n=>grams(n/1e6)
const motion=n=>n.toFixed(3)+' s'
const count=n=>n+(n===1?' path':' paths')
const sideName=(j,i)=>letter(i)+' · '+({bambu:'Bambu Studio',orca:'OrcaSlicer',
  elegoo:'ElegooSlicer',cura:'Cura',prusa:'PrusaSlicer'}[j.slicer]??'Unverified export')

function trace(s,i,line,label,...children) {
  return button('Trace '+letter(i)+' '+label+' at line '+line,()=>{
    s.source(i,line)
    $('dialog .chosen')?.focus({preventScroll:true})
  },{class:'insightSource','data-line':line},...children,mono('L'+line))
}

function quantities(s,priority) {
  const {jobs,comparison:d}=s.insights
  const positive=jobs.some(j=>j.path_basis==='positive E')
  const scopes=[...new Set(jobs.map(j=>j.time_scope))].join(' / ')
  const role=positive?'P1S uses positive E, which can include recovery. Other profiles use positive advance.':
    'Only marked moves with known positive advance qualify.'
  const rows=[
    ['time','Slicer time',scopes+' · phase coverage may differ','declared_s',seconds,j=>j.time_line],
    ['mass','Slicer mass','Declared for the job','declared_micro_g',mass,j=>j.mass_line],
    ['model','Model time','Separate slicer estimate','model_s',seconds,j=>j.model_line],
    ['motion','Motion only','Ideal feed on resolved XYZ','feed_s',motion,j=>j.motion.first],
    ['measured','Observed time','Requires a physical attempt','measured_s',seconds],
    ...['part','support'].map(key=>[key,key==='part'?'Model paths':'Support paths',
      'Resolved XY records only',key+'_paths',count,j=>j[key].first,
      j=>j.part.count+j.support.count?j[key].count:null])
  ]
  const table=el('table',{class:'insightValues','aria-label':'Comparison evidence, B minus A'},
    el('thead',{},el('tr',{},...[text('Evidence'),...jobs.map((j,i)=>text(sideName(j,i))),text('B − A')]
      .map(title=>el('th',{scope:'col'},title)))),
    el('tbody',{},rows.map(([key,label,note,field,format,line,value])=>
      el('tr',{'data-kind':key,class:key===priority?'chosenPriority':''},
        el('th',{scope:'row'},label,span('hint',note)),...jobs.map((j,i)=>{
          const display=signed(value?value(j):j[field],format)
          return el('td',{},line?.(j)?trace(s,i,line(j),label,text(display)):display)
        }),el('td',{},text(signed(d[field],format,true)))))))
  return box('insightLedger',table,
    hint('Select a value to see its first source line. Motion excludes waits and gaps. A motion delta requires complete XYZ estimates for the same printer.'),
    hint(role+' One supported curve counts once. Splitting a move can change counts. Zero recorded support paths cannot rule out gaps.'))
}

function limitations(s,j,i) {
  const gaps=j.model_xyz_gaps
  const arcs=j.findings.filter(f=>f.code==='unsupported-arc')
  const groups=phases.flatMap(phase=>{
    const here=arcs.filter(f=>f.phase===phase)
    if (!here.length) return []
    const wipe=j.regions.wipe
    const name=phase==='startup' && wipe && here.every(f=>f.line>=wipe.first && f.line<=wipe.last)
      ?'startup · nozzle wipe':phase
    return [trace(s,i,here[0].line,'unsupported arc in '+phase,
      span('',here.length+' unsupported arc'+(here.length===1?'':'s')+' · '+name))]
  })
  return box('insightSide',text(sideName(j,i)+' · '+j.state),
    span('hint',j.findings.length+' recorded · '+j.suppressed+' suppressed'),
    groups,
    gaps.count?trace(s,i,gaps.first,'model motion gap',span('',gaps.count+' model moves missing XYZ or feed')):
      hint(j.regions.model?'No XYZ or feed gaps on retained model moves. Coverage may still be incomplete.':'Model boundaries unresolved.'),
    !j.advances_known?hint(j.printer==='p1s'?'AMS channel and fresh advance unknown.':'Fresh advance unknown.'):null,
    button('Review findings '+letter(i),()=>{s.activate(i);warnings(s)},{class:'secondary'},glyph('warning',15),'Review findings '+letter(i)))
}

function variation(samples,i) {
  if (!samples.length) return null
  const range=(key,format)=>{
    const ns=samples.map(r=>r[key]).filter(Number.isFinite)
    if (!ns.length) return 'Unknown'
    const lo=Math.min(...ns),hi=Math.max(...ns)
    return lo===hi?format(lo):format(lo)+' – '+format(hi)
  }
  return el('details',{},el('summary',{},letter(i)+' · '+samples.length+' recent runs · '+
    range('seconds',seconds)+' · '+range('grams',grams)),samples.map(r=>
    box('insightRun',mono(r.sha256),span('',signed(r.seconds,seconds)+' · '+signed(r.grams,grams)))))
}

// A reviewed transfer may contain fields the export does not reproduce.
// Link a declaration only when the unique source value agrees exactly.
const declarations={loadSeconds:'machine_load_filament_time',unloadSeconds:'machine_unload_filament_time',
  seamGap:'seam_gap',solidInfill:'internal_solid_infill_pattern',travelJerk:'travel_jerk',
  infillPattern:'sparse_infill_pattern',walls:'wall_loops',outerWallSpeed:'outer_wall_speed',
  innerWallSpeed:'inner_wall_speed',travelSpeed:'travel_speed',supportType:'support_type',
  maxVolumetricSpeed:'filament_max_volumetric_speed'}
function setup(s,pair,labels) {
  if (!pair) return hint('Exact pose and requested settings are unavailable on import. Compare the source declarations separately.')
  const sides=[pair.a,pair.b]
  const describe=({target,plan},i)=>letter(i)+' · '+(target?.printerName??'Ender-3')+' · '+
    (target?target.slicerName+' '+target.version:'PrusaSlicer 2.9.2')+' · '+plan.layer.toFixed(2)+' mm · '+
    plan.infill+'% infill · supports '+(plan.support?'on':'off')
  const changed=Object.entries(labels).flatMap(([key,label])=>{
    if (['layerHeight','infillPercent','support'].includes(key)) return []
    const [a,b]=sides.map(side=>side.settings?.[key])
    if (a==null || b==null || JSON.stringify(a)===JSON.stringify(b)) return []
    const [name,units]=label.split(' · ')
    return [box('insightDefault',span('hint',name),...[a,b].map((value,i)=>{
      const facts=s.docs[i].job.facts.filter(f=>f.key===declarations[key])
      const display=typeof value==='boolean'?value?'On':'Off':String(value)+(units?' '+units:'')
      const title=letter(i)+' · '+display
      return facts.length===1 && facts[0].value===String(value)?
        trace(s,i,facts[0].line,name,span('',title)):span('',title)
    }))]
  })
  return box('insightSetup',...sides.map((v,i)=>hint(describe(v,i))),
    !pair.samePose?hint(sides.map(({plan:p},i)=>letter(i)+' · XYZ '+p.rotation.join('°, ')+'° · ×'+p.scale).join(' / ')):null,
    ...(changed.length?[hint('Reviewed preset differences · line links show matching export declarations.'),...changed]:
      [hint('No differences found among the available reviewed defaults.')]))
}

export function showInsights(s,pair,{labels,settings,profiles,overlay}) {
  const {jobs,comparison:d}=s.insights
  const choices=preferenceSummary(pair,s.insights,s.priority)
  const verdict=el('div',{class:'insightVerdict','aria-live':'polite'})
  const selector=select('Comparison priority',choices.priority,
    [['time','Lower slicer time'],['mass','Lower slicer mass']],update)
  const ledger=quantities(s,choices.priority)
  function update(key) {
    s.priority=key
    const selected=choices[key]
    verdict.dataset.outcome=selected.outcome
    verdict.replaceChildren(text(selected.reason),
      span('hint','B − A · '+signed(d.declared_s,seconds,true)+' · '+signed(d.declared_micro_g,mass,true)))
    for (const row of ledger.querySelectorAll('tr[data-kind]'))
      row.classList.toggle('chosenPriority',row.dataset.kind===key)
  }
  update(choices.priority)
  const root=box('insights',
    box('insightHeader',el('label',{},span('eyebrow','Your priority'),selector),verdict),
    hint('Advice for these estimates only. No preset changes. Quality, actual use and the cause of differences remain unknown.'),
    ledger,
    box('eyebrow','What changed'),setup(s,pair,labels),
    hint('Slicer methods and native defaults can differ. Vary one setting and repeat the slice to investigate a cause.'),
    box('insightActions',button('Review comparison scope',profiles,{class:'secondary'},'Review setup'),
      settings?button('Review settings differences',settings,{class:'secondary'},'Settings differences'):null,
      !choices.overlayLimit?button('Check paths at shared heights',overlay,{class:'secondary'},'Overlay paths'):null),
    choices.overlayLimit?hint(choices.overlayLimit):null,
    ...choices.repeats.map(variation),
    pair?hint('Rule of thumb · Repeat the same setup in this window to check variation. A narrow lead can change on another run.'):null,
    box('eyebrow','Known limits'),
    box('insightLimits',...jobs.map((j,i)=>limitations(s,j,i))),
    hint('Motion gaps count retained moves only. Phase labels locate recorded findings. A marker cannot restore missing machine state. Suppressed findings have no known location.'))
  const popup=dialog('Compare priorities',root)
  popup.scrollTop=0
  selector.focus({preventScroll:true})
}
