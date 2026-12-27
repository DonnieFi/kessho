// One closed, millimetre design. Dimensions crossing the host boundary are
// integer micrometres. User input never supplies points, faces or code.
export function exactFitFields(value,keys) {
  if (!value||typeof value!=='object'||Array.isArray(value)||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value))||
      Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))
    throw Error('Unexpected fit fields.')
}

export const mm=value=>(value/1000).toFixed(3)
export function microns(text) {
  if (typeof text!=='string'||text.length>6||!/^\d{1,2}(?:\.\d{1,3})?$/.test(text))
    throw Error('Use millimetres with up to three decimal places.')
  const [whole,fraction='']=text.split('.')
  return Number(whole)*1000+Number(fraction.padEnd(3,'0'))
}
function bounded(value,min,max,label) {
  if (!Number.isSafeInteger(value)||value<min||value>max)
    throw Error(label+' must be between '+mm(min)+' and '+mm(max)+' mm.')
  return value
}
export const slotWidth=value=>bounded(value,6000,16000,'Design slot width')

export function slotMesh(widthUm) {
  const half=slotWidth(widthUm)/2000
  function ring(x,y,z) {
    return [[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]]
  }
  const base=ring(16,10,0), top=ring(16,10,4)
  const lower=ring(half,6,0), upper=ring(half,6,4)
  const vertices=[]
  function quad(a,b,c,d) {vertices.push(...a,...b,...c,...a,...c,...d)}
  for (let i=0;i<4;i++) {
    const j=(i+1)%4
    quad(top[i],top[j],upper[j],upper[i])
    quad(base[j],base[i],lower[i],lower[j])
    quad(base[i],base[j],top[j],top[i])
    quad(lower[j],lower[i],upper[i],upper[j])
  }
  return new Float32Array(vertices)
}

function note(value,label) {
  if (typeof value!=='string'||value.length>80||!value.trim()||
      /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value))
    throw Error('Enter '+label+' in 1 to 80 characters.')
}

export function proposeFit(widthUm,reading) {
  slotWidth(widthUm)
  exactFitFields(reading,['source','sample','method','attempt','slotUm','tabUm','targetUm','uncertaintyUm'])
  const {source,sample,method,attempt,slotUm,tabUm,targetUm,uncertaintyUm}=reading
  if (source==='measured') {
    note(sample,'a sample identifier')
    note(method,'the measurement method')
    if (attempt!==null&&(!Number.isInteger(attempt)||attempt<0||attempt>=128))
      throw Error('Choose an existing attempt.')
  } else if (source!=='synthetic'||sample!==null||method!==null||attempt!==null) {
    throw Error('Choose a supported source for the dimensions.')
  }
  bounded(slotUm,widthUm-1000,widthUm+1000,'Sample slot width')
  bounded(tabUm,4000,18000,'Tab width')
  bounded(targetUm,0,1000,'Requested total clearance')
  bounded(uncertaintyUm,1,250,'Uncertainty per reading')
  const clearanceUm=slotUm-tabUm
  const deltaUm=targetUm-clearanceUm
  if (!deltaUm) throw Error('The recorded clearance already matches the request. No mesh change to review.')
  if (Math.abs(deltaUm)>1000) throw Error('The change exceeds 1 mm. Check the sample, units and readings.')
  // Hypothesis only. Hold tab width and the signed print offset fixed.
  const nextUm=slotWidth(widthUm+deltaUm)
  const estimatedSlotUm=nextUm+(slotUm-widthUm)
  return {nextUm,deltaUm,clearanceUm,estimatedSlotUm,
    estimatedClearanceUm:estimatedSlotUm-tabUm,readingBoundUm:2*uncertaintyUm}
}
