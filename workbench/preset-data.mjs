// Private profile data. Return only review(), difference() and opaque IDs to
// Studio. Native JSON, profile names and user keys must never become arguments.
import {isDeepStrictEqual as equal} from 'node:util'
import {layers,fills} from './ui/plan.js'

export const kinds=['machine','process','filament']
export const requireProfile=ok=>{if (!ok) throw Error('Invalid native profile.')}
const record=value=>value&&typeof value==='object'&&!Array.isArray(value)
const list=value=>Array.isArray(value)&&value.length<=64&&value.every(v=>typeof v==='string')
const utf8=new TextDecoder('utf-8',{fatal:true})

export function parseObject(bytes) {
  let count=0
  function walk(value,depth) {
    requireProfile(++count<=50000 && depth<=32 && (typeof value!=='number'||Number.isFinite(value)))
    if (value && typeof value==='object')
      for (const child of Object.values(value)) walk(child,depth+1)
  }
  const value=JSON.parse(utf8.decode(bytes))
  requireProfile(record(value))
  walk(value,0)
  return value
}

// Resolve explicitly supplied JSON only. References are Map keys, never paths.
// Missing parents stay visible and block any transfer, even when all three
// reviewed values are locally present. Keep the original bytes separately.
export function resolveProfiles(files,stock) {
  const groups=Object.fromEntries(kinds.map(k=>[k,new Map()]))
  for (const {kind,bytes} of files) {
    const profile=parseObject(bytes)
    const type=kind??profile.type
    const {name,inherits,include=[]}=profile
    requireProfile(kinds.includes(type)&&typeof name==='string'&&name.trim()&&
      (inherits===undefined||typeof inherits==='string')&&list(include)&&new Set(include).size===include.length&&
      !groups[type].has(name))
    groups[type].set(name,profile)
  }
  const profiles={},inherited={}
  let missing=false
  for (const kind of kinds) {
    let unresolved=false
    const byName=groups[kind]
    const roots=new Set(byName.keys())
    for (const p of byName.values()) {
      roots.delete(p.inherits)
      for (const name of p.include??[]) roots.delete(name)
    }
    requireProfile(roots.size===1)
    const [root]=roots
    const visiting=new Set(),resolved=new Map()
    function read(name) {
      requireProfile(!visiting.has(name)&&visiting.size<16)
      if (resolved.has(name)) return resolved.get(name)
      if (!byName.has(name)) {unresolved=true;return {}}
      visiting.add(name)
      const {inherits,include=[],...local}=byName.get(name)
      let base=inherits?read(inherits):{}
      for (const part of include) base={...base,...read(part)}
      if (name===root) inherited[kind]=base
      const merged={...base,...local}
      visiting.delete(name)
      resolved.set(name,merged)
      return merged
    }
    profiles[kind]=read(root)
    if (unresolved) {missing=true;inherited[kind]=null}
    requireProfile(resolved.size===byName.size)
    if (stock) requireProfile(!missing&&equal(profiles[kind],stock[kind]))
  }
  return {profiles,inherited,missing}
}

// Matching the inheritance chain does not imply compatibility.
export function compatibleProfiles({machine,process,filament},target) {
  return machine.printer_model===target.printerName&&equal(machine.nozzle_diameter,[String(target.nozzleMm)])&&
    equal(filament.filament_type,[target.material])&&equal(filament.filament_diameter,['1.75'])&&
    [process,filament].every(p=>list(p.compatible_printers)&&p.compatible_printers.includes(machine.name))
}
function choices(process) {
  return {layer:layers.find(v=>String(v)===process.layer_height)??null,
    infill:fills.find(v=>v+'%'===process.sparse_infill_density)??null,
    support:process.enable_support==='1'?true:process.enable_support==='0'?false:null}
}

function category(kind,key) {
  if (kind==='process'&&['layer_height','sparse_infill_density','enable_support'].includes(key)) return 'reviewed'
  if (/gcode|script|post_process|hook|macro/i.test(key)) return 'scripts'
  if (/temperature|_temp($|_)/i.test(key)) return 'temperatures'
  if (/speed|jerk|acceleration|feedrate/i.test(key)) return 'motion'
  if (/^machine_|nozzle|printable|plate|bed_|filament_diameter/.test(key)) return 'hardware'
  return 'unknown'
}

export function review({profiles,inherited,missing},target,overrides) {
  const counts={scripts:0,temperatures:0,motion:0,hardware:0,unknown:0,reviewed:0}
  const sections={}
  for (const kind of kinds) {
    const keys=Object.keys(profiles[kind])
    for (const key of keys) counts[category(kind,key)]++
    sections[kind]={fields:keys.length,inherited:inherited?.[kind]?Object.keys(inherited[kind]).length:null}
  }
  return {compatible:compatibleProfiles(profiles,target),missing,sections,counts,
    base:choices(profiles.process),options:choices({...profiles.process,...overrides})}
}

// Never send unknown keys, values, code, paths or the contents of a native
// template through a diff. A difference is evidence, not a transfer rule.
export function fieldCounts(left,right,kind) {
  const row={added:0,removed:0,changed:0,unchanged:0,unknownChanged:0}
  for (const key of new Set([...Object.keys(left),...Object.keys(right)])) {
    const change=!Object.hasOwn(left,key)?'added':!Object.hasOwn(right,key)?'removed':
      equal(left[key],right[key])?'unchanged':'changed'
    row[change]++
    if (change!=='unchanged'&&category(kind,key)==='unknown') row.unknownChanged++
  }
  return row
}
export function difference(a,b) {
  return Object.fromEntries(kinds.map(kind=>[kind,fieldCounts(a[kind],b[kind],kind)]))
}
