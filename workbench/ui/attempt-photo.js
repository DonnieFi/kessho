import {box,button,el,span} from './dom.js'
import {ensure} from './measurements.js'

// Inspect dimensions before decoding. Accept only PNG and ordinary or
// progressive JPEG. Reject excessive dimensions even on small compressed files.
const maxBytes=8*1024*1024
function dimensions(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if (bytes.length>=24&&view.getUint32(0)===0x89504e47&&view.getUint32(4)===0x0d0a1a0a&&
      view.getUint32(8)===13&&view.getUint32(12)===0x49484452)
    return [view.getUint32(16),view.getUint32(20)]
  if (bytes[0]===255&&bytes[1]===216) {
    let offset=2
    while (offset+10<bytes.length&&bytes[offset]===255) {
      if (bytes[offset+1]===255) {offset++;continue}
      const marker=bytes[offset+1],length=view.getUint16(offset+2)
      ensure(length>=2&&offset+length+2<=bytes.length&&marker!==218&&marker!==217)
      if ([192,193,194].includes(marker)&&length>=8)
        return [view.getUint16(offset+7),view.getUint16(offset+5)]
      offset+=length+2
    }
  }
  throw Error('Unsupported photograph.')
}

function canvas(width,height) {
  return el('canvas',{width,height,role:'img','aria-label':'Private attempt photograph'})
}

async function decode(file) {
  ensure(file.size>0&&file.size<=maxBytes)
  const raw=new Uint8Array(await file.arrayBuffer())
  const [w,h]=dimensions(raw)
  ensure(w>0&&h>0&&w<=8192&&h<=8192&&w*h<=16000000)
  const image=await createImageBitmap(file)
  try {
    ensure(image.width===w&&image.height===h||image.width===h&&image.height===w)
    const scale=Math.min(1,640/Math.max(w,h))
    const width=Math.max(1,Math.round(image.width*scale)),height=Math.max(1,Math.round(image.height*scale))
    const preview=canvas(width,height)
    const context=preview.getContext('2d',{alpha:false})
    context.fillStyle='#fff'
    context.fillRect(0,0,width,height)
    context.drawImage(image,0,0,width,height)
    const pixels=new Uint8Array(context.getImageData(0,0,width,height).data.buffer).toBase64()
    return {preview,value:{width,height,pixels}}
  } finally {image.close()}
}

export function photoEditor() {
  const upload=el('input',{type:'file',accept:'image/jpeg,image/png','aria-label':'Private photo'})
  const panel=box('photoPreview')
  const message=el('span',{class:'hint',role:'status'})
  let value=null,generation=0
  const clear=button('Clear photo',()=>{
    generation++
    upload.value=''
    value=null
    panel.replaceChildren()
    message.textContent=''
    upload.focus()
  },{class:'secondary'})
  upload.onchange=async()=>{
    const file=upload.files[0]
    if (!file) {clear.click();return}
    const previous=++generation
    panel.replaceChildren()
    value=undefined
    message.textContent='Preparing a private preview…'
    try {
      const data=await decode(file)
      if (previous!==generation) return
      value=data.value
      panel.replaceChildren(data.preview)
      message.textContent='Only the pixels shown here will be kept.'
    } catch {
      if (previous===generation) message.textContent='Unsupported photo. Choose another PNG or JPEG, or clear this photo.'
    }
  }
  const node=el('details',{class:'observationSection'},el('summary',{},'Private photo · optional'),
    span('hint','One JPEG or PNG up to 8 MiB and 16 MP. Studio keeps a preview up to 640 px without the filename or metadata. Check what is visible. Photos stay out of exports.'),
    upload,clear,message,panel)
  return {node,read:()=>{ensure(value!==undefined,'Wait for the preview or clear the unsupported photo.');return value}}
}

export function photoReader(ref) {
  const panel=box('photoPreview')
  const view=button('View private photo',async()=>{
    view.disabled=true
    try {
      const {width,height,pixels}=await window.readObservationPhoto(ref)
      const image=canvas(width,height)
      const bytes=Uint8Array.fromBase64(pixels)
      image.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer),width,height),0,0)
      panel.replaceChildren(image)
    } catch {panel.replaceChildren(span('caution','Photo missing or changed. The saved readings are still available.'))}
    finally {view.disabled=false}
  },{class:'secondary'})
  return box('observationStack',view,panel)
}
