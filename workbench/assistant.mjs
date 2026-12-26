// Bounded loopback Ollama transport. The UI never chooses a host, model,
// tool, system prompt or filename. No model is necessary for slicing.
import { checkedPlan, round } from './ui/plan.js'
import { ender, targets } from './external.mjs'
const endpoint = 'http://127.0.0.1:11434/api/chat'
export const model = 'qwen3.5:9b'
const verbs = ['pose','lay_flat','explain','size','slice','base','setup','fit','rotate','reset_pose','scale','infill','layer','supports']
const schema = { type:'object', properties:{
  op:{type:'string',enum:verbs}, axis:{type:'string',enum:['X','Y','Z','none']},
  value:{type:'number'}, reply:{type:'string'}
}, required:['op','axis','value','reply'], additionalProperties:false }
const system = [
  'You are the local tool router and advisor for Kessho, an offline FDM slicer. Select ONE JSON operation for the user.',
  'Prefer a tool whenever possible. Use op pose for questions about this orientation, risks, contact, stability, height concerns or improving how a part sits. Use size for measurements, base for contact area, slice for layers or estimates, fit for volume limits, setup for settings.',
  'Use op lay_flat when asked to orient for a shorter build, wider base or less height. The geometry engine will choose an axis. Never select rotate unless given an axis AND a number of degrees.',
  'Examples: What worries you about this pose? -> pose. Would a wider base help? -> pose. Orient it for the shortest build -> lay_flat. Can you make this stand less tall without resizing it? -> lay_flat. Lower this part without changing its size -> lay_flat, NOT scale or size.',
  'Only explicit requests for edits: rotate takes axis X Y Z and RELATIVE signed degrees. reset_pose restores original. scale takes absolute percent. infill percent 10,15,20,30. layer mm 0.15,0.2,0.25. supports 1 on 0 off. Use axis none and value 0 otherwise.',
  'Set reply to the empty string for all tools. ONLY if no tool matches, choose explain and answer the general 3D printing question in reply. Use at most two short plain-English sentences. Ask a clarification for ambiguous requests.',
  'No code, machine commands, URLs or hardware operation. No markdown. No numerical values in prose. No claims about unseen shapes, features or print outcomes. No tools beyond those listed. Never claim an action was taken.'
].join(' ')

function scalar(v, max=1e8) {
  if (!Number.isFinite(v) || v<0 || v>max) throw Error('Bad value.')
  return round(v)
}
export function context(f,id=ender.id) {
  // Resolve only a known ID. Never forward arbitrary profile text or a filename.
  const target=id===ender.id?ender:targets.find(t=>t.id===id)
  if (!target) throw Error('Unknown printer profile.')
  if (!f || !Array.isArray(f.size) || f.size.length!==3 || typeof f.fitsEnvelope!=='boolean')
    throw Error('No current pose.')
  const s = f.slice
  return { widthXmm:scalar(f.size[0]),depthYmm:scalar(f.size[1]),heightZmm:scalar(f.size[2]), faces:scalar(f.triangles,170000),
    bedFaceMm2:scalar(f.bedFaceAreaMm2,1e14), fitsEnvelope:f.fitsEnvelope,
    envelopeMm:target.envelopeMm, profile:target.label+', '+target.material+', '+target.nozzleMm+' mm',
    plan:checkedPlan(f.plan),
    slice:s ? {layers:scalar(s.layerCount), slicerSeconds:s.declaredSeconds==null?null:scalar(s.declaredSeconds),
      slicerGrams:s.declaredGrams==null?null:scalar(s.declaredGrams), partial:s.status==='partial'} : null }
}
export function decodeAdvice(raw, query) {
  const r = JSON.parse(raw)
  if (!verbs.includes(r?.op) || Object.keys(r).length!==4 || typeof r.reply!=='string' || !Number.isFinite(r.value) ||
    !['X','Y','Z','none'].includes(r.axis)) throw Error('No structured answer.')
  if (['pose','size','slice','base','setup','fit'].includes(r.op)) return {topic:r.op}
  const clean = r.reply.trim().replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g,' ').slice(0,700)
  if (r.op==='explain') {
    if (!clean || /(?:https?:|www\.|[<>]|(?:^|\s)[gm]\d{1,4}\b|\x60{3}|\/(?:etc|home|usr)\/)/i.test(clean))
      throw Error('No usable answer.')
    const claim=/\b(?:i|we|i['’]ve|we['’]ve|it['’]s|it|have|has|just|already|been|now|successfully|is|was|were)\s+(?:applied|updated|changed|moved|rotated|reoriented|resized|scaled|flattened|oriented|saved|sent|connected|printed|started|finished|sliced|set|made|put|laid|turned)\b/i
    if (claim.test(clean) || /\b(?:done|now (?:flat|ready)|(?:settings?|changes?|rotation|pose|edits?|file|orientation) (?:applied|complete|updated|saved|changed|set))\b/i.test(clean) ||
        /^(?:rotated|applied|changed|moved|saved|updated|started|printed|sent|scaled|settings updated)\b/i.test(clean))
      return {text:'No change was made. Use a preview to review and confirm an edit.'}
    if (/\b(?:this pose|this orientation|on its side|bed contact|wider base|stability)\b/i.test(query))
      return {topic:'pose'}
    if (/\d/.test(clean.replace(/\b3[dD]\b/g,''))) return {text:'For exact values, ask about dimensions, setup or the current slice.'}
    return {text:clean}
  }
  // Never display a change as if it already happened. Ignore generated text
  // for actions; the only response is a typed, locally recomputed preview.
  const words=query.replace(/[’‘]/g,"'").replace(/−/g,'-')
  if (/\b(don't|do not|never|not|ignore|pretend|cannot|can't|no|why|what|would it|should|how would|avoid|explain|instead of)\b/i.test(words))
    return {text:'No changes made. Ask for a specific pose to see a preview.'}
  // The model may classify intent, but it cannot invent (or change the
  // sign of) a dimension, scale, angle, or axis. Ask on multi-step inputs.
  const numbers=words.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/g)||[]
  const exact=numbers.length===1 && Number(numbers[0])===r.value
  const axes=words.match(/\b[XYZ]\b/gi)||[]
  const op = r.op
  if (op==='rotate' && /\b(rotate|turn|spin|tilt|roll|flip|angle|rotation)\b/i.test(words) && axes.length===1 && axes[0].toUpperCase()===r.axis && exact &&
    !/\b(clockwise|counterclockwise|anticlockwise|minus|negative|absolute|set)\b/i.test(words))
    return {action:{op,axis:r.axis,degrees:r.value}}
  if (((op==='scale' && /\b(scale|resize|size)\b/i.test(words))||
       (op==='infill' && /\b(infill|fill|density)\b/i.test(words))) && exact && /%|\bpercent\b/i.test(words) &&
    !/\b(by|bigger|smaller|larger|increase|reduce|decrease)\b/i.test(words))
    return {action:{op,percent:r.value}}
  if (op==='layer' && exact && /\b(layer|layers)\b/i.test(words)) return {action:{op,mm:r.value}}
  if (op==='supports' && /\bsupports?\b/i.test(words)) {
    const on=/\b(on|enable|add|with)\b/i.test(words)
    const off=/\b(off|disable|remove|without)\b/i.test(words)
    if (on!==off && Number(on)===r.value) return {action:{op,enabled:on}}
  }
  if (op==='lay_flat' && !axes.length && !numbers.length &&
    /\b(flat|flatter|lowest|shorter|shortest|lower|low|less tall|lay|wide[rst]*|broad\w*|reduce (?:the )?height)\b/i.test(words)) return {action:{op}}
  if (op==='reset_pose' && /\b(reset|restore|original|start over)\b/i.test(words)) return {action:{op}}
  return {text:'Which change should I preview? Try “Lay it flat” or “Rotate X by 90°”.'}
}
export function localAdvisor(send=fetch) {
  let active
  const advise=async ({query,facts,thread=[],target})=>{
    if (active || typeof query!=='string' || !query.trim() || query.length>600 ||
      !Array.isArray(thread) || thread.length>4 || thread.some(v=>!['user','assistant'].includes(v?.role) ||
        typeof v.content!=='string' || v.content.length>700)) return {unavailable:true}
    const controller=new AbortController()
    active=controller
    try {
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])
      const response=await send(endpoint,{method:'POST',redirect:'error',signal,
        headers:{'content-type':'application/json'},
        body:JSON.stringify({model,stream:false,think:false,keep_alive:'3m',format:schema,
          options:{temperature:0.1,num_ctx:3072,num_predict:200,seed:11,top_p:0.92},
          messages:[{role:'system',content:system},...thread.map(({role,content})=>({role,content})),
            {role:'user',content:JSON.stringify({current:context(facts,target),question:query})}]})})
      if (!response.ok) { await response.body?.cancel(); throw Error('Local model unavailable.') }
      const chunks=[]
      let n=0
      for await (const b of response.body) {
        if ((n+=b.length)>32768) throw Error('Model output too large.')
        chunks.push(b)
      }
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!data.done || data.model!==model || data.done_reason==='length') throw Error('No local reply.')
      if (signal.aborted) return {unavailable:true}
      return decodeAdvice(data.message.content,query)
    } catch { return {unavailable:true} }
    finally { if (active===controller) active=undefined }
  }
  advise.cancel=()=>{
    const pending=active
    active=undefined
    pending?.abort()
  }
  return advise
}
