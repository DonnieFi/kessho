// Read-only planning math for authenticated Studio transfers and Workshop
// records. None of these helpers inspect G-code, choose a printer or edit stock.
import {parseBedShape} from './slice.mjs'

const finite=n=>Number.isFinite(n)&&n>0
const up=(n,pad)=>(Math.ceil(n*1000)+pad)/1000
const down=(n,pad)=>(Math.floor(n*1000)-pad)/1000

// Screen a conservative posed *model* envelope at the position actually
// requested by this adapter. Never silently re-centre on a different bed.
export function footprint({adapter,triangles,boundsMm},printer) {
  const {format,input,placement:p}=adapter
  const dims=['x','y','z'].map(k=>input.dimensions?.[k])
  const unknown={sizeMm:boundsMm??null,centerMm:null,extentMm:null}
  if (!Array.isArray(boundsMm)||boundsMm.length!==3||!boundsMm.every(finite)||
      !dims.every((n,i)=>finite(n)&&Math.abs(n-boundsMm[i])<=.001)||
      !Number.isSafeInteger(triangles)||triangles<=0||input.triangles!==triangles) return unknown
  let centerMm,pad
  if (format==='kessho-slice/2'&&['cc2','p1s'].includes(printer)&&p?.copies===1&&p.zBaseMm===0&&
      p.checkedTriangleCorners===triangles*3&&p.toleranceMm===.0001&&
      Array.isArray(p.centerXYmm)&&p.centerXYmm.length===2&&p.centerXYmm.every(v=>v===128)) {
    centerMm=p.centerXYmm
    pad=2 // Micrometres. Includes centring, mesh and rounding tolerance.
  } else if (format==='kessho-slice/1'&&printer==='ender3') {
    // Reuse the exact bed parser used to build PrusaSlicer's --center.
    try {centerMm=parseBedShape(adapter.settings.bedShape).center} catch {return unknown}
    if (!centerMm.every(Number.isFinite)) return unknown
    pad=11 // Includes the STL reader's 0.01 mm pose tolerance.
  } else return unknown
  const extentMm=centerMm.map((c,i)=>[down(c-dims[i]/2,pad),up(c+dims[i]/2,pad)])
  extentMm.push([0,up(dims[2],pad)])
  return {sizeMm:boundsMm,centerMm,extentMm}
}

export function screenFit({extentMm,sizeMm},{buildMm,exclusionsMm}) {
  const conflicts=[],warnings=[]
  if (!extentMm) warnings.push('Plate placement unverified. Check the saved transfer and slice again.')
  for (const [i,max] of buildMm.entries()) {
    const axis='XYZ'[i]
    if (max===null) warnings.push(axis+' limit unknown. Enter the build dimensions.')
    else if (extentMm?extentMm[i][0]<0||extentMm[i][1]>max:sizeMm?.[i]>max)
      conflicts.push('Model envelope exceeds the '+axis+' limit of '+max+' mm.')
  }
  if (exclusionsMm===null) warnings.push('Exclusions unknown. Check and record the usable area.')
  else if (extentMm) {
    for (const [i,rect] of exclusionsMm.entries()) {
      if ([0,1].every(a=>rect[a]<=extentMm[a][1]&&Math.round((rect[a]+rect[a+2])*1000)/1000>=extentMm[a][0]))
        conflicts.push('Model envelope touches exclusion '+(i+1)+' at X '+rect[0]+', Y '+rect[1]+
          ' mm ('+rect[2]+' × '+rect[3]+' mm).')
    }
  }
  const state=conflicts.length?'blocked':warnings.length?'unknown':'clear'
  return {buildMm,exclusionsMm,state,conflicts,warnings}
}

export function repeated(amount,count) {
  const total=amount*count
  return amount!==null&&Number.isSafeInteger(total)&&total>=0?total:null
}

// A hold has no authenticated association with this job. All active holds
// reduce the planning balance, even if a free-text reference looks familiar.
export function batchStock(stock,requiredMg) {
  const availableMg=stock?.availableMg??null
  const headroomMg=availableMg===null||requiredMg===null?null:availableMg-requiredMg
  const competing=!!stock?.reservedMg&&(stock.conflict||stock.atRisk||headroomMg!==null&&headroomMg<0)
  return {availableMg,requiredMg,headroomMg,competing}
}

// Prices are entered per spool, to 4 decimals. Sum exact fractions before
// rounding once per displayed amount. Never aggregate unlike currencies.
function formatMoney(n,d) {
  const scaled=(n+d/2n)/d
  return scaled/10000n+'.'+String(scaled%10000n).padStart(4,'0')
}
export function materialBudget(rows,plates,unitsPerPlate) {
  if (!rows.length||rows.some(r=>!r?.price||!r.currency||!r.initialMg||r.demandMg===null))
    return {unknown:'Check each assignment, demand, initial net mass, spool price and currency.'}
  const currency=rows[0].currency
  if (rows.some(r=>r.currency!==currency)) return {unknown:'Mixed currencies. No exchange rate assumed.'}
  let n=0n,d=1n
  for (const {price,demandMg,initialMg} of rows) {
    const [whole,dec='']=price.split('.')
    const scaled=BigInt(whole+dec.padEnd(4,'0'))
    n=n*BigInt(initialMg)+d*scaled*BigInt(demandMg)
    d*=BigInt(initialMg)
  }
  return {currency,unit:formatMoney(n,d*BigInt(unitsPerPlate)),plate:formatMoney(n,d),
    batch:formatMoney(n*BigInt(plates),d)}
}
