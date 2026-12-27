import { box,button,dialog,el,mono,row,span,text } from './dom.js'

const dimensions=p=>p.maxMm.map((x,i)=>Number((x-p.minMm[i]).toFixed(4))).join(' × ')+' mm'
const count=n=>n.toLocaleString('en-US')
const linear=Array.from({length:256},(_,i)=>{
  const v=i/255
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
})

// Mesh transforms preserve the order and winding of the triangle soup.
export function cornerColours(design) {
  if (!design?.colours) return null
  const bytes=Uint8Array.fromBase64(design.colours)
  if (bytes.length!==design.info.triangles*12) throw Error('Incomplete model colours.')
  const colours=new Float32Array(bytes.length/4*3)
  for (let i=0,j=0;i<bytes.length;i+=4,j+=3) {
    const painted=bytes[i+3]
    colours[j]=linear[painted?bytes[i]:188]
    colours[j+1]=linear[painted?bytes[i+1]:30]
    colours[j+2]=linear[painted?bytes[i+2]:6]
  }
  return colours
}

export function designReview(design,confirm=false) {
  const {info,original,size,sourceSha256}=design
  const {format,kind,sourceUnit,reader,tessellation,parts,triangles,colouredCorners,warnings}=info
  const summary=box('designSummary',
    box('between',box('eyebrow',kind),mono(count(size)+' bytes')),
    box('between',text(dimensions(info)),span('muted',sourceUnit+' → mm')),
    row('Instances',count(parts.length)+' · '+count(triangles)+' triangles'),
    row('Display colours',colouredCorners?count(colouredCorners)+' corners':'No supported paint'),
    tessellation?row('Meshing tolerance',tessellation.linearMm+' mm · '+tessellation.angularRad+' rad'):null)
  const list=box('designParts',...parts.map((p,i)=>box('designPart',
    text((i+1)+' · '+(p.name||'Part '+p.source)),mono(dimensions(p)),
    span('muted','Source '+p.source+' · '+count(p.triangles)+' triangles'),
    mono(p.colours.join(' ')+(p.moreColours?' …':'')))))
  const provenance=el('details',{},el('summary',{},'Reader and file identities'),
    el('p',{},reader+' · up to '+count(info.triangleLimit)+' triangles'),
    span('muted','Original '+format+' SHA-256'),mono(original),
    span('muted','Derived inspection mesh SHA-256'),mono(sourceSha256))
  const review=box('designReview',summary,list,provenance,
    box('designLoss',text('Geometry-only handoff'),...warnings.map(message=>el('p',{},message)),
      format==='3MF'&&typeof window.reviewPainted==='function'?el('p',{},
        'After saving, Review two colours can transfer two solid-colour volumes separately to the CC2. Each assignment needs approval.'):null),
    el('p',{class:'muted'},'Save a project revision to keep the original file and inspection colours in your private library.'))
  return new Promise(resolve=>{
    let accepted=false
    const popup=dialog(format+' · '+(confirm?'Review import':'Source details'),review,
      box('between',button(confirm?'Cancel import':'Done',()=>popup.close(),{class:'secondary'}),
        confirm?button('Use geometry only',()=>{accepted=true;popup.close()},{class:'primary'}):null))
    popup.addEventListener('close',()=>resolve(accepted),{once:true})
  })
}
