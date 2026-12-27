import assert from 'node:assert/strict'
import test from 'node:test'
import {palette} from '../paint.mjs'
import {compareAdapters} from '../compatibility.mjs'
import {matches,recent} from '../ui/matrix.js'
import {initialPlan} from '../ui/plan.js'

const first=Buffer.alloc(12,Buffer.from('FFE10001','hex'))
const second=Buffer.alloc(12,Buffer.from('001ABE01','hex'))
const data=Buffer.concat([first,second])
const info={format:'3MF',kind:'Build mesh',warnings:['The posed STL and standard slice omit colour.'],
  parts:['#FFE100','#001ABE'].map(c=>({triangles:1,colours:[c]})),triangles:2,colouredCorners:6,unit:'mm'}
const plan=initialPlan()
const target='elegoo-cc2'

test('accept only complete solid paint in build order, with no omitted source features',()=>{
  assert.deepEqual(palette(info,data),['#FFE100','#001ABE'])
  for (const changes of [{format:'STL'},{unit:'inch'},{settings:1},{embeddedToolpaths:1},{colouredCorners:5},
    {warnings:[...info.warnings,'extra']},{parts:info.parts.slice(0,1)},{parts:[...info.parts,info.parts[0]]}])
    assert.throws(()=>palette({...info,...changes},data))
  for (const changes of [{triangles:0},{triangles:2},{triangles:0.5},
    {colours:[]},{moreColours:true},{colours:['#FFE100','#001ABE']},{colours:['#FFE10080']}])
    assert.throws(()=>palette({...info,parts:[{...info.parts[0],...changes},info.parts[1]]},data))
  assert.throws(()=>palette({...info,parts:[info.parts[0],info.parts[0]]},Buffer.concat([first,first])))
  for (const bytes of [data.subarray(1),Buffer.concat([second,first]),Buffer.concat([data,first])])
    assert.throws(()=>palette(info,bytes))
})

test('normal, painted, reversed and revised rows coexist and only exact repeats replace them',()=>{
  const basic={target,plan,number:1}
  const painted={...basic,number:2,handoff:{revision:'face',swap:false}}
  const swapped={...basic,number:3,handoff:{revision:'face',swap:true}}
  const edge={...basic,number:4,handoff:{revision:'edge',swap:false}}
  assert.ok(!matches(painted,plan,target))
  assert.ok(!matches(basic,plan,target,null,painted.handoff))
  for (const variant of [swapped,edge]) assert.ok(!matches(painted,plan,target,null,variant.handoff))
  const rows=[basic,painted,swapped,edge].reduce((prev,r)=>recent(prev,[r]),[])
  assert.equal(rows.length,4)
  assert.deepEqual(recent(rows,[{...painted,number:5}]).map(r=>r.number),[5,4,3,1])
})

test('a volume remap changes the requested comparison, even at the same pose and layer height',()=>{
  const row=parts=>({transfer:{sourceSha256:'one',posedSha256:'two',gcodeSha256:'g',plan,
    handoff:parts?{parts}:undefined,adapter:{target,format:parts?'kessho-painted/1':'kessho-slice/2',
      input:{sha256:'two'},output:{sha256:'g'},slicer:{version:'test'}}}})
  const a=row([{logical:1},{logical:0}])
  for (const b of [row(),row([{logical:0},{logical:1}])]) {
    const {scope,counts}=compareAdapters([a,b])
    assert.equal(scope.requested,false)
    assert.equal(scope.pose,true)
    assert.equal(counts,null)
  }
  assert.equal(compareAdapters([a,structuredClone(a)]).scope.requested,true)
})
