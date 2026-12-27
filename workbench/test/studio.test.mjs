import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openWindow} from '../host.mjs'
import {desktop,digest,materialize} from '../studio.mjs'
import {context,decodeAdvice,localAdvisor,model} from '../assistant.mjs'
import {request} from '../ui/intent.js'
import {compareAnswer} from '../ui/chat.js'
import {targets} from '../external.mjs'
import {parseSTL,writeSTL} from '../ui/mesh.js'
import {initialPlan,checkedPlan,preview,summary,answer,sliceFacts,propose} from '../ui/plan.js'

// Asymmetric precisely measured box. Shortest dimension starts along Y.
function part() {
  const surface=[[0,2,3],[0,3,1],[4,5,7],[4,7,6],[0,1,5],[0,5,4],
    [2,6,7],[2,7,3],[0,4,6],[0,6,2],[1,3,7],[1,7,5]]
  const p=surface.flat().flatMap(i=>[11+(i&1)*26,-7+((i>>1)&1)*4,2+(i>>2)*20])
  return Buffer.from(writeSTL(new Float32Array(p)))
}
const example=part(), mesh=parseSTL(example)
const sourceSha256=digest(example)
const plan=initialPlan()
const facts=summary(mesh,plan)
const input={data:example.toString('base64'),sourceSha256,plan}
const tmp=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kessho-studio-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('deterministic orientation, placement, support and settings share a strict contract',()=>{
  assert.deepEqual(facts.size,[26,4,20])
  assert.equal(facts.bedFaceAreaMm2,104)
  const change=propose(mesh,plan,{op:'lay_flat'})
  assert.deepEqual(change.plan.rotation,[90,0,0])
  assert.deepEqual(change.size,[26,20,4])
  assert.equal(change.base,520)
  assert.equal(propose(mesh,change.plan,{op:'lay_flat'}).changed,false)
  assert.deepEqual(plan,initialPlan())
  assert.equal(propose(mesh,plan,{op:'scale',percent:900}).inside,false)
  for (const [k,v] of Object.entries({rotation:[0,Infinity,0],support:1,infill:12,layer:0,scale:0,cmd:1}))
    assert.throws(()=>checkedPlan({...plan,[k]:v}))
  for (const action of [{op:'scale',percent:0},{op:'infill',percent:71},{op:'layer',mm:.1},
    {op:'supports',enabled:'1'},{op:'rotate',axis:'x',degrees:1},{op:'lay_flat',mode:'auto'},
    {op:'run'},{op:'rotate',axis:'Z',degrees:361}])
    assert.throws(()=>propose(mesh,plan,action))
  const reversed=Object.fromEntries(Object.entries(plan).reverse())
  assert.equal(propose(mesh,reversed,{op:'scale',percent:100}).changed,false)
})

test('STL round trip re-derives the pose on the host and never overwrites inputs',async t=>{
  const directory=await tmp(t)
  const {actions,evidence}=desktop({example},directory)
  assert.equal(actions.localAdvice,undefined)
  assert.equal(actions.slicePlate,undefined)
  assert.equal(await actions.exampleMesh(),input.data)
  assert.throws(()=>materialize({...input,sourceSha256:'0'.repeat(64)}),/identity/)
  assert.throws(()=>materialize({...input,data:input.data+'!'}),/identity/)
  assert.throws(()=>evidence(['bogus'],[sourceSha256]),/Stale/)
  await assert.rejects(actions.exportSlice({link:'bogus',sha256:sourceSha256}),/Stale/)
  const posed={...input,plan:propose(mesh,plan,{op:'lay_flat'}).plan}
  const a=await actions.saveMesh(posed), b=await actions.saveMesh(posed)
  assert.notEqual(a.name,b.name)
  assert.match(a.name,/^kessho-[a-f0-9]{12}-[a-f0-9]{8}\.stl$/)
  const path=join(directory,a.name)
  const bytes=await readFile(path)
  assert.equal((await stat(path)).mode&0o077,0)
  assert.equal(digest(bytes),a.sha256)
  assert.equal(digest(example),sourceSha256)
  assert.deepEqual(summary(parseSTL(bytes),plan).size,[26,20,4])
  assert.equal(materialize(posed).manifest.posedSha256,a.sha256)
})

test('offline requests parse signed axes and distinguish physical size from slicing',()=>{
  for (const q of ['rotate x by -90°','Can you turn the model -90 degrees about the X axis?',
    'please tilt it on the x-axis by -90 degrees'])
    assert.deepEqual(request(q),{action:{op:'rotate',axis:'X',degrees:-90}})
  for(const [q,op] of [['lay it flat','lay_flat'],['set infill to 20%','infill'],
    ['Use .15 mm layers','layer'],['enable supports','supports'],['scale to 80%','scale']])
    assert.equal(request(q).action.op,op)
  assert.equal(request('change the orientation').choose,true)
  assert.equal(request('Will it fit?').topic,'fit')
  assert.equal(request('What size is it?').topic,'size')
  assert.equal(request('How many layers?').topic,'slice')
  assert.equal(request('What worries you about this pose?').model,true)
  assert.match(request('Start a print').text,/can’t/)
  assert.match(answer(facts,'slice'),/No slice/)
  const slice=sliceFacts({state:'partial',declared_s:615,declared_micro_g:6543210,layers:[{},{}],issues:[{}]})
  assert.match(answer({...facts,slice},'slice'),/2 layers.*10m 15s.*6\.54321 g.*partial/)
  assert.equal(sliceFacts({state:'invalid'}),null)
  assert.equal(sliceFacts(null),null)
})

test('comparison questions use both receipts locally and keep missing quantities unknown',()=>{
  for (const question of ['Compare both slices','Which is faster?', 'A vs B', 'Which slicer uses less PLA?',
    'What’s the difference?', 'What changed?', 'Compare the print time and material'])
    assert.equal(request(question).topic,'compare',question)
  assert.equal(request('Which slicer am I using?').topic,'setup')
  assert.equal(request('Which is faster if I lay it flat?').hypothetical.op,'lay_flat')
  assert.match(compareAnswer(null),/No comparison/)
  const slice={layerCount:46,status:'partial',declaredSeconds:1130,declaredGrams:6.07}
  const a={target:targets[0],slice}
  const b={target:targets[1],slice:{...slice,declaredSeconds:1041}}
  const pair={a,b,sameSource:true,samePose:true,sameSettings:true,delta:{declared_s:-89,declared_micro_g:0}}
  assert.match(compareAnswer(pair),/A · ElegooSlicer · 18m 50s.*\nB · OrcaSlicer · 17m 21s.*\nB estimates 1m 29s less time. Equal estimated mass/)
  assert.match(compareAnswer({...pair,sameSource:false}),/No comparison/)
  assert.match(compareAnswer({...pair,delta:{declared_s:null,declared_micro_g:null}}),/Time difference unknown. Mass difference unknown/)
  const cross=compareAnswer({...pair,b:{...b,target:targets[3]},samePose:false,sameSettings:false})
  assert.match(cross,/Bambu Lab P1S/)
  assert.match(cross,/Also changed · printer, pose, requested settings/)
  assert.match(compareAnswer({...pair,delta:{declared_micro_g:10}}),/0.00001 g more/)
})

test('advisor labels come from the selected approved profile',async()=>{
  const data={...facts,profile:'untrusted text'}
  const safe=context(data,'bambu-p1s')
  assert.match(safe.profile,/Bambu Lab P1S · Bambu Studio/)
  assert.doesNotMatch(JSON.stringify(safe),/untrusted text/)
  assert.throws(()=>context(data,'unknown'),/Unknown printer/)
  let calls=0
  const ask=localAdvisor(async()=>{calls++})
  assert.deepEqual(await ask({query:'Please advise',facts:data,target:'unknown'}),{unavailable:true})
  assert.equal(calls,0)
})

test('local advice receives only the bounded context, not the file or ambient fields',async()=>{
  const current={...facts,filename:'secret.stl',bytes:input.data,sourceSha256,extra:'private'}
  assert.equal(context(current).heightZmm,20)
  let count=0
  const ask=localAdvisor(async(url,options)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/chat')
    assert.equal(options.redirect,'error')
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.method,'POST')
    assert.ok(!options.body.includes(sourceSha256))
    assert.ok(!options.body.includes(input.data))
    assert.doesNotMatch(options.body,/secret\.stl|private/)
    const body=JSON.parse(options.body)
    assert.equal(body.model,model)
    assert.equal(body.stream,false)
    assert.equal(body.tools,undefined)
    assert.equal(JSON.parse(body.messages.at(-1).content).current.heightZmm,20)
    count++
    return Response.json({model,done:true,message:{content:JSON.stringify({op:'pose',value:0,axis:'none',reply:'fabricated'})}})
  })
  const data={query:'What worries you?',facts:current,thread:[{role:'user',content:'Hi',other:'private'}]}
  assert.deepEqual(await ask(data),{topic:'pose'})
  assert.deepEqual(await ask({...data,query:'x'.repeat(601)}),{unavailable:true})
  assert.deepEqual(await ask({...data,thread:[{role:'system',content:'x'}]}),{unavailable:true})
  assert.equal(count,1)
  const no=localAdvisor(async()=>new Response('x'.repeat(33000)))
  assert.deepEqual(await no(data),{unavailable:true})
  const fail=localAdvisor(async()=>{throw Error('not running')})
  assert.deepEqual(await fail(data),{unavailable:true})
})

test('untrusted model output cannot supply a different turn, issue commands or bypass review',()=>{
  const decode=(q,fields)=>decodeAdvice(JSON.stringify({op:'rotate',value:90,axis:'Y',reply:'Done.',...fields}),q)
  assert.deepEqual(decode('Please turn 90 on Y'),{action:{op:'rotate',degrees:90,axis:'Y'}})
  assert.ok(!decode('Please turn 60 on Y').action)
  assert.ok(!decode('Please turn -90 on Y').action)
  assert.ok(!decode('Please turn 90 on X').action)
  assert.ok(!decode('Don’t turn Y by 90').action)
  assert.ok(!decode('What if we turn Y by 90?').action)
  assert.throws(()=>decode('q',{op:'operate'}))
  assert.throws(()=>decode('q',{op:'explain',reply:'https://invalid.test'}))
  assert.match(decode('q',{op:'explain',reply:'This weighs 123 grams.'}).text,/exact values/)
})

test('desktop proposal lifecycle: preview, explicit apply, undo, invalidation and file replacement',{timeout:60000},async t=>{
  const directory=await tmp(t)
  const {browser,page,denied}=await openWindow({headless:true,directory,studio:{example}})
  t.after(()=>browser.close())
  page.setDefaultTimeout(9000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const btn=name=>page.getByRole('button',{name,exact:true})
  const get=()=>page.evaluate(()=>window.kesshoAgent.snapshot())
  const propose=p=>page.evaluate(packet=>window.kesshoAgent.propose(packet),p)
  const ask=async query=>{
    const input=page.getByLabel('Ask Kessho',{exact:true})
    await input.fill(query)
    await input.press('Enter')
  }
  await btn('Open model').waitFor()
  assert.equal(await get(),null)
  await btn('Try Vortex 42').click()
  await page.locator('.plate-view[data-ready=true]').waitFor()
  const original=await get()
  assert.deepEqual(original.size,facts.size)
  assert.equal(original.sourceSha256,sourceSha256)
  assert.ok(await btn('Slice plate').isDisabled())
  const packet={schema:'kessho.proposal/1',sourceSha256,from:Object.fromEntries(Object.entries(plan).reverse()),action:{op:'lay_flat'}}
  await assert.rejects(propose({...packet,sourceSha256:'bad'}),/does not match/)
  assert.equal((await propose(packet)).status,'review')
  assert.deepEqual(await get(),original)
  await btn('Apply change').evaluate(e=>e.click())
  assert.deepEqual(await get(),original,'synthetic clicks cannot accept a proposal')
  await btn('Cancel preview').click()
  await btn('Review agent proposal').click()
  await page.getByLabel('Agent proposal JSON').fill(JSON.stringify(packet))
  await btn('Preview proposal').click()
  await btn('Apply change').click()
  assert.deepEqual((await get()).size,[26,20,4])
  await assert.rejects(propose(packet),/does not match/)
  await btn('Undo').click()
  assert.deepEqual((await get()).plan,plan)
  await btn('Redo').click()
  assert.deepEqual((await get()).size,[26,20,4])
  await ask('Set infill to 30%')
  await btn('Apply change').waitFor()
  await page.getByLabel('Layer height',{exact:true}).selectOption('0.15')
  assert.equal(await btn('Apply change').count(),0)
  await ask('How many layers?')
  assert.match(await page.getByRole('log').innerText(),/No slice/)
  const latest=await get()
  await page.locator('#stl').setInputFiles({name:'bad.stl',mimeType:'model/stl',buffer:Buffer.from('invalid')})
  await btn('Replace model').click()
  await page.getByText(/Couldn’t open STL/).waitFor()
  assert.deepEqual(await get(),latest)
  await btn('Save posed STL').click()
  await page.locator('dialog[open] > b').waitFor()
  const bytes=await readFile(join(directory,await page.locator('dialog > b').innerText()))
  assert.deepEqual(summary(parseSTL(bytes),plan).size,latest.size)
  assert.deepEqual(denied,[])
  assert.deepEqual(errors,[])
})

test('conditional pose questions and build-area questions are not current measurements',()=>{
  assert.equal(request('What is the plate size?').topic,'envelope')
  assert.match(answer(facts,'envelope'),/215 × 215 × 250/)
  assert.equal(request('How big is the bed?').topic,'envelope')
  assert.equal(request('What layer height am I using?').topic,'setup')
  const h=request('How tall will it be if I lay it flat?')
  assert.deepEqual(h.hypothetical,{op:'lay_flat'})
  assert.deepEqual(request('Will it fit if I rotate X by 90?').hypothetical,{op:'rotate',axis:'X',degrees:90})
  assert.equal(request('How long will it take if I rotate it?').topic,undefined)
  assert.equal(request('Will it fit after I scale it to 90%?').hypothetical.percent,90)
  assert.equal(request('What does layer height mean?').model,true)
  assert.equal(request('Does it fit the plate?').topic,'fit')
})

test('advice distinguishes explanations, proposed changes and untrue completed edits',()=>{
  const check=(query,op,reply='',value=0)=>decodeAdvice(JSON.stringify({op,value,axis:'none',reply}),query)
  const explanation='Layer height is the thickness of each printed layer.'
  assert.deepEqual(check('What does layer height mean?','explain',explanation),{text:explanation})
  for (const reply of ['The model is now flat.', 'I’ve rotated it.', 'Done.', 'Settings applied.'])
    assert.doesNotMatch(check('Can you help?','explain',reply).text||'',/is now flat|rotated it|Done|applied/i)
  assert.equal(check('What worries you about this pose?','lay_flat').action,undefined)
  assert.equal(check('Scale to 20%','infill','',20).action,undefined)
  assert.equal(check('Set infill to 20%','scale','',20).action,undefined)
  assert.equal(check('Make this stand less tall without resizing it','lay_flat').action.op,'lay_flat')
  assert.equal(check('Can you turn on supports?','supports','',1).action.enabled,true)
})

test('cancelling slow local advice releases the request and does not drop the next question',async()=>{
  let calls=0, stopped=false
  const ask=localAdvisor(async (url,{signal})=>{
    if (calls++) return Response.json({done:true,model,message:{content:JSON.stringify({op:'size',axis:'none',value:0,reply:''})}})
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
      stopped=true
      reject(Error('cancelled'))
    },{once:true}))
  })
  const data={query:'help with this pose',facts}
  const slow=ask(data)
  assert.deepEqual(await ask(data),{unavailable:true})
  assert.equal(calls,1)
  ask.cancel()
  const next=ask(data)
  assert.deepEqual(await slow,{unavailable:true})
  assert.ok(stopped)
  assert.deepEqual(await next,{topic:'size'})
  assert.equal(calls,2)
  ask.cancel()
})

test('preserving size while asking for a new orientation is not a measurements query',()=>{
  for (const q of ['Can you lower the part without changing its size?',
    'Make this shorter but keep the same size','Can we reduce the height without changing the dimensions?'])
    assert.equal(request(q).model,true,q)
  assert.equal(request('What is the current size?').topic,'size')
})
