// Pure planning checks shared by the editor and the trusted host. An
// acknowledgement records a decision. It never changes any underlying fact.
import {feeds} from './devices.js'
import {grams,linkedStock,maxMassMg} from './stock.js'

export const feedReviewMs=24*60*60*1000
export const reference=({id,revision})=>({id,revision})
export const sameRef=(a,b)=>!!a&&!!b&&a.id===b.id&&a.revision===b.revision
export const sameSlice=(a,b)=>a.project===b.project&&a.number===b.number&&
  a.sha256===b.sha256&&a.receiptSha256===b.receiptSha256
export const position=key=>key==='external'?'External feed':key?'Tray '+key.slice(5):'No feed'
export const short=id=>id.slice(0,8)
export function check(ok,message='Check the selected slice, printer and assignments.') {
  if (!ok) throw Error(message)
}
export function exact(value,keys) {
  check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&
    keys.every(key=>Object.hasOwn(value,key)))
}
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
export function validReference(ref) {
  exact(ref,['id','revision'])
  check(typeof ref.id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(ref.id)&&digest(ref.revision))
}
export function validSlice(slice) {
  exact(slice,['project','number','sha256','receiptSha256'])
  check(Number.isSafeInteger(slice.number)&&slice.number>0&&[slice.project,slice.sha256,slice.receiptSha256].every(digest))
}
export function validChoices({marginMg,rows}) {
  check(Number.isSafeInteger(marginMg)&&marginMg>=0&&marginMg<=maxMassMg&&
    Array.isArray(rows)&&rows.length>0&&rows.length<=32)
  for (const [i,row] of rows.entries()) {
    exact(row,['tool','feed','spool','confirmed'])
    const {tool,feed,spool,confirmed}=row
    check(Number.isSafeInteger(tool)&&tool>=0&&tool<=31&&(!i||tool>rows[i-1].tool))
    check(feed===null||typeof feed==='string'&&/^(external|tray-([1-9]|1[0-6]))$/.test(feed))
    if (spool!==null) validReference(spool)
    check(typeof confirmed==='boolean'&&(!confirmed||feed&&spool))
  }
}
export function marginFromGrams(value) {
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(value)) return null
  const [whole,decimal='']=value.split('.')
  const mg=Number(whole)*1000+Number(decimal.padEnd(3,'0'))
  return mg<=maxMassMg?mg:null
}

function stale(at,now) {
  const date=Date.parse(at)
  return !Number.isFinite(date)||!Number.isFinite(now)||now<date||now-date>=feedReviewMs
}

const norm=value=>value?.trim().toUpperCase()
function verdict({warnings,conflicts}) {
  return conflicts.length?'conflict':warnings.length?'review':'matched'
}
function findings() {
  return {warnings:[],conflicts:[]}
}

// Call with an exact, verified saved plan and freshly checked catalogues.
// Historical confirmation age and current device revision are independent.
export function assessMapping(plan,device,library,draft,{now=Date.now(),previous,confirmedAt}={}) {
  const result=findings()
  const {warnings,conflicts}=result
  const {rows,marginMg}=draft
  check(sameSlice(plan.slice,draft.slice)&&device?.id===draft.device.id&&rows.length===plan.tools.length)
  const current=sameRef(device,draft.device)
  if (!current) warnings.push('Printer revision changed. Check every feed again.')
  if (device.value.model!==plan.printer) conflicts.push('Printer model differs from the saved target.')
  const nozzle=device.value.nozzleMm
  if (!nozzle||!plan.nozzleMm) warnings.push('Nozzle match unknown.')
  else if (nozzle!==plan.nozzleMm) conflicts.push('Printer nozzle differs from the saved setup.')
  if (plan.problem) warnings.push(plan.problem)
  if (plan.uncertain) warnings.push('Logical tool history is incomplete. Other demand may be missing.')
  if (marginMg===null) warnings.push('Enter 0 to 100,000 g per tool, with up to three decimal places.')
  if (rows.some(r=>r.feed==='external')&&rows.some(r=>r.feed?.startsWith('tray-')))
    warnings.push('Combined external and tray routing is unverified.')
  const availableFeeds=current?feeds(device):[]
  const sources=rows.map(({spool})=>{
    const link=spool&&linkedStock(library,spool,now)
    const record=link?.status==='current'?library.items.find(item=>item.id===spool.id).latest:null
    const identity=record?.spool.identity
    return {link,record,identity:identity&&identity.library+':'+identity.spoolId}
  })
  result.rows=rows.map((row,i)=>{
    const line=findings()
    const {warnings,conflicts}=line
    const {tool,spool,confirmed}=row
    const need=plan.tools[i]
    check(need.tool===tool)
    const {link,record,identity}=sources[i]
    const stock=link?.stock
    const catalog=record?.spool.catalog
    const feed=availableFeeds.find(item=>item.key===row.feed)
    const prior=previous?.rows.find(item=>item.tool===tool)
    const duplicateFeed=row.feed&&rows.some((other,j)=>j!==i&&other.feed===row.feed)
    const shared=spool&&rows.some((other,j)=>j!==i&&
      (other.spool?.id===spool.id||identity&&sources[j].identity===identity))
    if (duplicateFeed) conflicts.push('This feed is selected for more than one tool.')
    if (shared) conflicts.push('This spool is selected twice. Its balance cannot cover two independent claims.')
    if (prior?.feed&&row.feed&&prior.feed!==row.feed)
      warnings.push('Manual remap from '+position(prior.feed)+' to '+position(row.feed)+'.')
    if (prior?.spool&&spool&&prior.spool.id!==spool.id)
      warnings.push('Spool changed from '+short(prior.spool.id)+' to '+short(spool.id)+'.')
    if (need.slotProblem) warnings.push('The recorded slot is ambiguous or unsupported.')
    if (need.requested&&row.feed&&need.requested!==row.feed)
      conflicts.push('Feed differs from the file request for '+position(need.requested)+'. Check for swapped trays.')
    if (!feed) warnings.push(row.feed?'Feed unavailable on this revision.':'No feed selected.')
    else {
      if (feed.key!=='external'&&plan.printer==='cc2'&&device.value.feeder!=='canvas')
        warnings.push('The recorded feeder does not establish a CANVAS position.')
      if (!feed.state) warnings.push('Feed state unknown.')
      else if (feed.state!=='loaded') conflicts.push('Printer record marks this feed '+feed.state+'.')
      if (feed.state&&stale(feed.enteredAt,now)) warnings.push('Feed observation is stale.')
    }
    if (!confirmed) warnings.push('Spool at this feed has not been confirmed.')
    else if (confirmedAt!==undefined&&stale(confirmedAt,now)) warnings.push('Load confirmation is stale.')
    if (!spool) warnings.push('No spool selected.')
    else if (!catalog) warnings.push('Spool revision '+link.status+'. Select a current record.')
    else {
      if (catalog.archived) conflicts.push('Spool is archived.')
      if (stock.stale) warnings.push('Balance is stale. A new observation is needed.')
      if (stock.conflict) conflicts.push('Other reservations exceed the balance.')
      else if (stock.atRisk) warnings.push('Existing reservations are at risk.')
      if (stock.remainingMg===null) warnings.push('Balance unknown.')
      else if (stock.uncertaintyMg===null) warnings.push('Balance uncertainty unknown.')
      if (!catalog.placement) warnings.push('Inventory placement unknown.')
      else if (row.feed&&catalog.placement!==(row.feed==='external'?'external':'tray'))
        conflicts.push('Inventory placement disagrees with this feed.')
      if (!catalog.material||!need.material) warnings.push('Material match unknown.')
      else if (norm(catalog.material)!==norm(need.material))
        conflicts.push('Wrong material. The plan calls for '+need.material+' and this spool is '+catalog.material+'.')
      if (need.diameterMm==null||catalog.diameterMm==null) warnings.push('Filament diameter match unknown.')
      else if (need.diameterMm!==catalog.diameterMm)
        conflicts.push('Filament diameter differs from the plan.')
      if (need.colour) {
        if (!catalog.hex||!/^#[\da-f]{6}([\da-f]{2})?$/i.test(need.colour))
          warnings.push('Colour match unknown. Check the spool label.')
        else if (norm(need.colour)!=='#'+catalog.hex) conflicts.push('Spool colour differs from the assigned colour.')
      }
    }
    if (need.demandMg===null) warnings.push('No supported per-tool mass. Demand is unknown.')
    else if (need.basis==='advance') warnings.push('Advance estimate only. Separate purge requests and physical losses are excluded.')
    if (need.problem) warnings.push(need.problem)
    const requiredMg=need.demandMg===null||marginMg===null?null:need.demandMg+marginMg
    const availableMg=shared||duplicateFeed?null:stock?.availableMg??null
    const headroomMg=requiredMg===null||availableMg===null?null:availableMg-requiredMg
    if (headroomMg!==null&&headroomMg<0)
      conflicts.push('The lower bound falls short by '+grams(-headroomMg)+' after holds, uncertainty and margin.')
    return {...line,tool,stock:stock??null,availableMg,requiredMg,headroomMg,state:verdict(line)}
  })
  const states=[verdict(result),...result.rows.map(item=>item.state)]
  result.state=states.includes('conflict')?'conflict':states.includes('review')||!rows.length?'review':'matched'
  result.requiresAcknowledgement=result.state!=='matched'
  return result
}
