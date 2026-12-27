// The study describes complete existing plates. No option is a slicer
// argument, a tool assignment or an instruction to edit an export.
export const factors={batch:'Batch size',pose:'Orientation',split:'Segmentation',layout:'Colour layout',flush:'Flush policy'}
export const outputs={unknown:'Equivalence unknown',assumed:'Assume equivalent appearance and function',
  appearance:'Appearance changes',function:'Function changes',both:'Appearance and function change'}
export const controls={unknown:'Other factors unchecked',reviewed:'I reviewed one changed factor',mixed:'Other factors also changed'}
export const settings={
  batch:{copies:'Complete units on one plate'},
  pose:{flat:'Face up / flat',edge:'On edge',inverted:'Inverted',other:'Other reviewed orientation'},
  split:{whole:'One piece',split:'Split pieces for assembly'},
  layout:{separate:'Separate colour layers',mixed:'Shared colour layers',inset:'Separate decorative insert'},
  flush:{dedicated:'Infill and support reuse off',infill:'Into infill',support:'Into supports',both:'Into infill and supports'}
}
export const tradeoffs={
  batch:'A shared startup or tower can reduce the amount per unit. Check spacing and the risk of losing several copies in one failed plate.',
  pose:'A different pose can change mixed-colour layers, the visible face, support contact and layer direction. Check adhesion, finish and strength independently.',
  split:'Count one finished set only when every piece is included. Consider seams, fit, fasteners, assembly time and joint strength. Separate missing plates invalidate this comparison.',
  layout:'Moving lettering or an insert can change which layers use both colours. Review contrast, alignment, surface detail and any extra assembly.',
  flush:'A written option cannot establish reuse. Check material compatibility, show-through, support separation and strength. Hidden purge and actual waste stay unknown.'
}
const valid=ok=>{if (!ok) throw Error('Check the scenario choices, counts and minutes.')}
function exact(o,keys) {
  valid(o&&typeof o==='object'&&!Array.isArray(o)&&[Object.prototype,null].includes(Object.getPrototypeOf(o))&&
    Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)))
}
function option(table,key) {valid(typeof key==='string'&&Object.hasOwn(table,key))}
function count(n,max) {valid(n===null||Number.isInteger(n)&&n>=0&&n<=max)}
export function checkedStudy(input) {
  exact(input,['factor','output','controls','compatible_flush','a','b'])
  const {factor,output,controls:review,compatible_flush}=input
  option(factors,factor)
  option(outputs,output)
  option(controls,review)
  valid(typeof compatible_flush==='boolean'&&(!compatible_flush||factor==='flush'))
  function side(v) {
    exact(v,['copies','good','labour_min','setting'])
    const {copies,good,labour_min,setting}=v
    count(copies,10000)
    valid(copies>0)
    count(good,copies)
    count(labour_min,100000)
    option(settings[factor],setting)
    return {copies,good,labour_min,setting}
  }
  return {factor,output,controls:review,compatible_flush,a:side(input.a),b:side(input.b)}
}

export function studyArgs(input) {
  const {factor,output,controls,compatible_flush,a,b}=checkedStudy(input)
  const batch=v=>[v.copies,v.good??'?',v.labour_min??'?',v.setting].join(':')
  return ['--scenario',[factor,output,controls].join(':'),'--batch-a',batch(a),'--batch-b',batch(b),
    ...(compatible_flush?['--compatible-flush']:[])]
}
