// Compare the actual inputs and outputs attached to accepted transfers. Do
// not infer a profile from a current installation, edited plan or file name.
import {isDeepStrictEqual as equal} from 'node:util'
import {fieldCounts,kinds,parseObject} from './preset-data.mjs'
import {verifiedInputs} from './presets.mjs'
import {targets,ender} from './external.mjs'
import {settings} from './ui/plan.js'

function side({transfer,native}) {
  const {adapter,plan,posedSha256,gcodeSha256}=transfer
  const target=adapter.format==='kessho-slice/1'&&!adapter.target?ender:targets.find(t=>t.id===adapter.target)
  if (!target||adapter.input.sha256!==posedSha256||adapter.output.sha256!==gcodeSha256)
    throw Error('Inconsistent adapter evidence.')
  const facts={target:target.id,version:adapter.slicer.version,
    profile:target===ender?'ini':'unavailable',originals:null}
  if (!native||target===ender) return {target,facts}
  const profile=verifiedInputs(parseObject(native),adapter,plan)
  facts.profile=profile.summary.historical?'historical':'verified'
  facts.originals=!!profile.inherited
  return {target,facts,profile}
}

// Field names and values never cross the private boundary. Equality is
// structural JSON equality of a single key, with array order preserved.
export function gaps(left,right) {
  if (!left||!right) return null
  const {added,removed,changed,unchanged}=fieldCounts(left,right)
  return {onlyA:removed,changed,onlyB:added,equal:unchanged}
}
export function compareAdapters(records) {
  if (records.length!==2 || !records.every(Boolean)) return
  const [a,b]=records.map(side)
  const [first,second]=records.map(r=>r.transfer)
  const scope={source:first.sourceSha256===second.sourceSha256,
    pose:first.posedSha256===second.posedSha256&&first.plan.scale===second.plan.scale&&
      equal(first.plan.rotation,second.plan.rotation),
    printer:a.target.printer===b.target.printer,requested:equal(settings(first.plan),settings(second.plan))&&
      equal(first.handoff?.parts,second.handoff?.parts)}
  let counts=null
  if (a.profile&&b.profile) {
    const stage=name=>Object.fromEntries(kinds.map(k=>[k,gaps(a.profile[name]?.[k],b.profile[name]?.[k])]))
    counts={inherited:stage('inherited'),defaults:stage('profiles'),
      overlays:gaps(first.adapter.preset.overrides,second.adapter.preset.overrides),
      sent:stage('merged'),effective:gaps(a.profile.effective,b.profile.effective)}
  }
  return {schema:'kessho.adapter-comparison/1',scope,sides:[a.facts,b.facts],counts}
}
