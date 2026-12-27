// Orientation review uses the same centre-and-seat transform as slicing.
// Geometry alone does not tell us which features a slicer will support.
import { references } from './machine-limits.js'
import { poseMesh } from './mesh.js'
import { checkedPlan, fits, round, same, setupIssue } from './plan.js'

// The reviewed machine profiles also check these zones against the actual
// exported settings. Each rectangle is [minX,minY,maxX,maxY] in bed space.
export function reviewBed(target) {
  const reference=target?.printer??'ender3'
  if (Object.hasOwn(references,reference)) {
    const {buildMm,exclusionsMm}=references[reference]
    return {size:buildMm.slice(0,2),origin:[0,0],exclusions:exclusionsMm.map(([x,y,w,h])=>[x,y,x+w,y+h])}
  }
  if (reference==='ender3')
    return {size:[225,225],origin:[3,3],exclusions:null}
  return {size:(target.envelopeMm??[215,215]).slice(0,2),origin:[0,0],exclusions:null}
}

export function clearance(size,bed,offset=[0,0]) {
  const {origin,size:plate,exclusions}=bed
  const centre=plate.map((n,i)=>origin[i]+n/2+offset[i])
  const [x,y]=centre.map((n,i)=>n-size[i]/2)
  const [u,v]=centre.map((n,i)=>n+size[i]/2)
  const inside=x>=origin[0]&&y>=origin[1]&&u<=origin[0]+plate[0]&&v<=origin[1]+plate[1]
  // Deliberately conservative. Even a tangency of the *bounds* merits review.
  const zone=exclusions?.find(([a,b,c,d])=>x<=c&&u>=a&&y<=d&&v>=b)??null
  return {centre,inside,zone,known:exclusions!=null,
    status:!inside?'Outside bed':zone?'Bounds touch exclusion':exclusions?'Clear of exclusions':'Exclusions unknown'}
}

export function orientations(plan) {
  const checked=checkedPlan(plan)
  const choices=[['Current',checked.rotation],['Base',[0,0,0]],['Inverted',[180,0,0]],
    ['X +90°',[90,0,0]],['X −90°',[-90,0,0]],['Y +90°',[0,90,0]],['Y −90°',[0,-90,0]]]
  return choices.filter(([,r],i)=>i===0||!same(r,checked.rotation))
    .map(([label,rotation])=>({label,plan:{...checked,rotation:[...rotation]}}))
}

// A downward normal is meaningful only if each exact edge has an opposite
// neighbour and each connected shell has positive signed volume. Withhold
// the indicator on ambiguous or very large meshes. No automatic repair.
export function checkNormals(vertices) {
  const n=vertices.length/9
  if (n>50000) return 'Normal check limited to 50,000 triangles.'
  const parent=Int32Array.from({length:n},(_,i)=>i)
  const root=i=>{
    while (parent[i]!==i) {parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  const points=new Map(),edges=new Map(),volume=new Float64Array(n)
  function point(o) {
    const key=vertices[o]+','+vertices[o+1]+','+vertices[o+2]
    if (!points.has(key)) points.set(key,points.size)
    return points.get(key)
  }
  const message='Open, duplicate or inconsistent edges. The downward area is unknown.'
  // Point IDs fit in 18 bits, so the combined edge ID is exact.
  for (let i=0,o=0;i<n;i++,o+=9) {
    const a=point(o),b=point(o+3),c=point(o+6)
    for (const [u,v] of [[a,b],[b,c],[c,a]]) {
      if (u===v) return message
      const id=Math.min(u,v)*262144+Math.max(u,v)
      const signed=u<v?i+1:-i-1
      const twin=edges.get(id)
      if (twin===undefined) {edges.set(id,signed);continue}
      if (!twin||Math.sign(signed)===Math.sign(twin)) return message
      edges.set(id,0)
      parent[root(i)]=root(Math.abs(twin)-1)
    }
    // Shift the reference to reduce cancellation for translated assemblies.
    const ax=vertices[o]-vertices[0],ay=vertices[o+1]-vertices[1],az=vertices[o+2]-vertices[2]
    const bx=vertices[o+3]-vertices[0],by=vertices[o+4]-vertices[1],bz=vertices[o+5]-vertices[2]
    const cx=vertices[o+6]-vertices[0],cy=vertices[o+7]-vertices[1],cz=vertices[o+8]-vertices[2]
    volume[i]=ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx)
  }
  for (const e of edges.values()) if (e!==0) return message
  for (let i=0;i<n;i++) if (root(i)!==i) volume[root(i)]+=volume[i]
  for (let i=0;i<n;i++) if (root(i)===i&&!(volume[i]>0))
    return 'Shell direction is uncertain. The downward area is unknown.'
  return null
}

// Sum projected area, counting overlaps, not an estimate of supports or waste.
// A face qualifies if its normal is within 45 degrees of negative Z and it is
// not itself seated on the bed. Vertical walls do not qualify.
export function downward(vertices,height) {
  let projected=0
  const epsilon=Math.max(1e-5,height*1e-6)
  for (let i=0;i<vertices.length;i+=9) {
    const a=vertices[i],b=vertices[i+1],z=vertices[i+2]
    if (Math.max(z,vertices[i+5],vertices[i+8])<=epsilon) continue
    const u=vertices[i+3]-a,v=vertices[i+4]-b,w=vertices[i+5]-z
    const p=vertices[i+6]-a,q=vertices[i+7]-b,r=vertices[i+8]-z
    const nz=u*q-v*p
    if (nz<0 && nz*nz>=(v*r-w*q)**2+(w*p-u*r)**2) projected-=nz/2
  }
  return round(projected)
}

export function candidate(mesh,row,target,uncertain) {
  const {rotation,scale}=row.plan
  const {vertices,size,metrics}=poseMesh(mesh,rotation,scale)
  const bed=reviewBed(target)
  const check=clearance(size,bed)
  const profile=setupIssue(row.plan,target)
  const issue=!fits(size,target)?'Outside preparation envelope':!check.inside||check.zone?
    check.status:target&&target.nozzleMm!==0.4?'Unreviewed nozzle':profile
  return {...row,size,check,issue,contact:round(metrics.contactArea),
    downward:uncertain?null:downward(vertices,size[2])}
}
