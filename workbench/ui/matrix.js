import { checkedPlan, fits, historyLimit, layers, same, settings, setupIssue } from './plan.js'

// Keep the plate's pose and scale fixed. The first row starts at the current
// settings, even if they happen to be one of the two usual alternatives.
export function variants(plan, layerOnly=false) {
  const current=settings(plan)
  const choices=layerOnly ? layers.map(layer=>({...current,layer})) : [
    {layer:.15,infill:20,support:true}, {layer:.25,infill:30,support:false},
    {layer:.20,infill:15,support:false}
  ]
  return [current,...choices.filter(v=>!same(v,current))].slice(0,3)
}

export function lineup(plan, size, targets, options) {
  if (!targets.length || !options.length) throw Error('Choose at least one slicer and one setup.')
  if (options.length>3 || targets.length*options.length>historyLimit)
    throw Error('Choose up to three setups for the installed slicers.')
  const rows=[], seen=new Set()
  for (const option of options) {
    const next=checkedPlan({...plan,...settings(option)})
    for (const target of targets) {
      const key=JSON.stringify([target.id,settings(next)])
      if (seen.has(key)) throw Error('Two setups match. Change one or clear its checkbox.')
      seen.add(key)
      const issue=fits(size,target) ? setupIssue(next,target) : 'Part exceeds the preparation envelope.'
      if (issue) throw Error(target.printerName+' · '+target.slicerName+' · '+issue)
      rows.push({target,plan:next})
    }
  }
  return rows
}

export const samePose=(a,b)=>a.scale===b.scale && same(a.rotation,b.rotation)

export function matches(r,plan,target,edition,handoff=null) {
  const paintMatches=handoff?r.handoff?.revision===handoff.revision&&r.handoff.swap===handoff.swap:!r.handoff
  return paintMatches&&!r.stale&&r.target===target&&(r.edition??null)===(edition??null)&&same(r.plan,plan)
}

// Count replacements toward the window so even repeated pairs cannot leave
// stale links to evicted host artifacts. The UI stores only compact facts
// and G-code. Full receipts are loaded for the one or two selected rows.
export function recent(previous, entries) {
  const last=entries.at(-1).number
  return [...entries,...previous.filter(r=>r.number>last-historyLimit &&
    !entries.some(e=>matches(r,e.plan,e.target,e.edition,e.handoff)))]
}

export function ordered(rows, key) {
  if (!key) return [...rows]
  // Missing declarations sort after every known quantity, including zero.
  const value=row=>row.entry?.facts[key] ?? Infinity
  return [...rows].sort((a,b)=>value(a)-value(b))
}

export function change(a,b) {
  const different=[]
  if (a.target.printer!==b.target.printer) different.push('printer')
  if (a.target.slicer!==b.target.slicer) different.push('slicer')
  if (a.plan.layer!==b.plan.layer) different.push('layer height')
  if (a.plan.infill!==b.plan.infill) different.push('infill')
  if (a.plan.support!==b.plan.support) different.push('supports')
  const delta=(key,scale=1)=>{
    const x=a.facts[key],y=b.facts[key]
    return x==null || y==null ? null : (Math.round(y*scale)-Math.round(x*scale))/scale
  }
  return {different,seconds:delta('declaredSeconds'),grams:delta('declaredGrams',1e6),
    layers:delta('layerCount')}
}
