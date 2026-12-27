// The host regenerates the mesh from a bounded intent at the same append-only
// commit point as other projects. Never trust page-supplied geometry or history.
import {createHash} from 'node:crypto'
import {exactFitFields,mm,proposeFit,slotMesh} from './ui/fit.js'
import {initialPlan,same} from './ui/plan.js'
import {writeSTL} from './ui/mesh.js'

const schema='kessho.fit-slot/1'
const meshBytes=84+32*50 // Binary STL header plus 32 triangle records.
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const mesh=widthUm=>Buffer.from(writeSTL(slotMesh(widthUm)))
const check=ok=>{if (!ok) throw Error('Inconsistent fit revision.')}

export function fitInput(input) {
  exactFitFields(input,['name','branch','parent','plan','target','presets','edition','fitAction'])
  const action=input.fitAction
  if (action?.kind==='start') {
    exactFitFields(action,['kind','widthUm'])
    check(input.parent===null&&same(input.plan,initialPlan())&&input.edition===null&&
      Array.isArray(input.presets)&&!input.presets.length)
  } else {
    exactFitFields(action,['kind','widthUm','base','fromSha256','reading'])
    check(action.kind==='accept'&&action.base===input.parent&&!!input.parent)
  }
  const bytes=mesh(action.widthUm)
  return {...input,modelName:'Fit slot '+mm(action.widthUm)+' mm.stl',
    data:bytes.toString('base64'),sourceSha256:digest(bytes),entries:[],attempts:[],failures:[]}
}

export function verifyFit(doc) {
  const fit=doc.fit
  if (!fit) return
  check(fit.schema===schema&&!doc.design&&digest(mesh(fit.widthUm))===doc.sourceSha256)
  if (fit.change) {
    const {fromWidthUm,fromSha256,reading}=fit.change
    check(digest(mesh(fromWidthUm))===fromSha256&&proposeFit(fromWidthUm,reading).nextUm===fit.widthUm)
  }
}

export async function fitRevision(action,doc,prior,asset) {
  if (!action) {
    if (prior?.fit&&doc.sourceSha256===prior.sourceSha256&&!doc.design) {
      verifyFit(prior)
      return prior.fit
    }
    return
  }
  const fit={schema,widthUm:action.widthUm,change:null}
  check(digest(mesh(fit.widthUm))===doc.sourceSha256)
  if (action.kind==='start') return fit
  check(prior?.fit&&action.fromSha256===prior.sourceSha256&&prior.plan.scale===1&&
    same(doc.plan,prior.plan)&&doc.target===prior.target&&doc.branch===prior.branch&&
    doc.edition===prior.edition&&same(doc.presets,prior.presets))
  verifyFit(prior)
  await asset(prior.sourceSha256,meshBytes)
  const fromWidthUm=prior.fit.widthUm
  const {base,fromSha256,reading}=action
  check(proposeFit(fromWidthUm,reading).nextUm===fit.widthUm)
  let attempt=null
  if (reading.attempt!==null) {
    attempt=prior.attempts[reading.attempt]
    check(attempt?.outcome==='Completed'&&attempt.measurement?.kind!=='synthetic'&&prior.entries.some(({transfer,receipt})=>
      transfer.gcodeSha256===attempt.sha256&&receipt.sha256===attempt.receiptSha256&&
      transfer.sourceSha256===fromSha256&&same(transfer.plan,prior.plan)&&
      (transfer.adapter.target??'prusa-ender3')===prior.target))
  }
  fit.change={base,fromSha256,fromWidthUm,at:doc.at,reading,attempt}
  return fit
}
