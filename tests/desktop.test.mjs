// Run explicitly. Uses the prepared source tree, a real browser sandbox and private staging only.
import assert from 'node:assert/strict'
import {execFile,spawn,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readlink,readdir,realpath,rename,rm,stat,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {promisify} from 'node:util'
import {scenario,photo} from '../workbench/test/measurement-samples.mjs'
import {replace} from '../workbench/test/machine-samples.mjs'

const run=promisify(execFile)
const source=fileURLToPath(new URL('..',import.meta.url))
const tool=join(source,'tools/desktop')
const external=process.env.KESSHO_TEST_SLICERS==='1'
const withStep=process.env.KESSHO_TEST_STEP==='1'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const exists=path=>stat(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error})

// Independent test mesh. The elected slicer must accept it without repairing the pose.
async function part(app) {
  const {writeSTL}=await import(pathToFileURL(join(app,'workbench/ui/mesh.js')))
  const surface=[[0,2,3],[0,3,1],[4,5,7],[4,7,6],[0,1,5],[0,5,4],
    [2,6,7],[2,7,3],[0,4,6],[0,6,2],[1,3,7],[1,7,5]]
  const points=surface.flat().flatMap(i=>[(i&1)*16,((i>>1)&1)*12,(i>>2)*2])
  return Buffer.from(writeSTL(new Float32Array(points)))
}

async function pair() {
  const {KESSHO_DESKTOP_A:a,KESSHO_DESKTOP_B:b}=process.env
  if (a || b) {
    assert.ok(a && b,'Supply both existing exports')
    return Promise.all([readFile(a),readFile(b)])
  }
  const input=await readFile(join(source,'engine/testdata/worked.txt'))
  return [input,Buffer.from(input.toString().replace('X10','X11'))]
}

async function ui(app,directory,slicers,body,step) {
  const {openWindow}=await import(pathToFileURL(join(app,'workbench/host.mjs')))
  const {page,browser,denied}=await openWindow({directory,headless:true,studio:{slicers,step}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try {
    const button=name=>page.getByRole('button',{name,exact:true})
    assert.equal(await page.evaluate(()=>window.kesshoStudio.model),null)
    await body(page,name=>button(name).click())
    assert.deepEqual(errors,[])
    assert.deepEqual(await page.pageErrors(),[])
    assert.deepEqual(denied,[])
  } finally { await browser.close() }
}

// Prepare a real signed source-checkout revision with an invented observation,
// attachment, note, accepted calibration, recipe, two spools and a later nozzle.
async function rehearsal(t,directory) {
  const data=await scenario(t)
  const {actions,saved,plan,spool,draft}=data
  const form=structuredClone(draft)
  Object.assign(form.observation.input,{kind:'synthetic',consent:false})
  const captured=await actions.saveProject(form)
  const {attempt}=captured.observed
  const ref={project:captured.id,id:attempt.measurement.id}
  const annotated=await actions.saveProject({...saved,parent:captured.id,attempts:[attempt],
    replayNote:{...ref,event:1,range:null,index:0,note:'Synthetic note',uncertaintyS:3}})
  const latest={...ref,project:annotated.id}
  if (actions.rememberAttempt) await actions.rememberAttempt(latest)
  await data.add(plan,replace)
  const device=await actions.deviceHistory(plan.id)
  const reel=await actions.spoolHistory(spool.id)
  await mkdir(join(directory,'..'),{recursive:true,mode:0o700})
  await rename(data.directory,directory)
  if (!actions.rememberAttempt) {
    // On pre-Recall builds only, preserve a private owner file instead.
    await mkdir(join(directory,'.kessho-recall'),{mode:0o700})
    await writeFile(join(directory,'.kessho-recall','sentinel'),Buffer.from('private reference'),{mode:0o600})
  }
  return {ref:latest,device,reel,attempt:annotated.observed.attempt,recall:Boolean(actions.rememberAttempt)}
}

async function checkRehearsal(page,sample,fork=false) {
  const {ref,device,reel,attempt}=sample
  const result=await page.evaluate(async({ref,deviceId,spoolId,fork})=>{
    const doc=await window.openProject(ref.project)
    const data={device:await window.deviceHistory(deviceId),reel:await window.spoolHistory(spoolId),
      photo:await window.readObservationPhoto(ref),attempts:doc.attempts}
    if (window.listRecall) {
      const {items:[{id,revision}]}=await window.listRecall({})
      data.citation=await window.readCitation({id,revision})
    }
    if (fork) {
      // Write a child in the restored copy only. Old source records stay intact.
      const child=await window.saveProject({...doc,parent:doc.id,entries:doc.entries.map(({link,number})=>({link,number}))})
      data.fork=(await window.openProject(child.id)).attempts
    }
    return data
  },{ref,deviceId:device.id,spoolId:reel.id,fork})
  assert.deepEqual(result.device,device)
  assert.deepEqual(result.reel,reel)
  assert.deepEqual(result.attempts,[attempt])
  assert.equal(result.photo.pixels,photo.pixels)
  if (sample.recall) {
    assert.equal(result.citation.id,ref.id)
    assert.equal(result.citation.project,ref.project)
  }
  if (fork) assert.deepEqual(result.fork,[attempt])
}

async function contents(directory,all=false) {
  const hashes=new Map()
  for (const path of await readdir(directory,{recursive:true})) {
    if (!all && !/^\.kessho-(?:projects|project-key|workshop|workshop-key|recall)(?:\/|$)/.test(path)) continue
    const file=join(directory,path)
    const info=await stat(file)
    assert.equal(info.mode&0o077,0)
    if (info.isFile()) hashes.set(path,sha(await readFile(file)))
  }
  return hashes
}

async function audit(t,app) {
  const files=await contents(app,true)
  const vendor=[...files.keys()].filter(name=>name.startsWith('workbench/node_modules/'))
  assert.equal(vendor.length,23)
  for (const name of ['playwright','playwright-core']) for(const file of ['LICENSE','NOTICE','ThirdPartyNotices.txt'])
    assert.ok(files.has('workbench/node_modules/'+name+'/'+file))
  for (const file of ['LICENSE','THIRD-PARTY-NOTICES.md','UNICODE-LICENSE.txt'])
    assert.ok(files.has('notices/blood/'+file))
  assert.ok(files.has('workbench/node_modules/three/LICENSE'))
  assert.ok(files.has('workbench/node_modules/playwright-core/lib/utilsBundle.js.LICENSE'))
  assert.ok(!vendor.some(name=>/vite|webp_codec\.wasm|\.ttf$|xdg-open|\/entry\//.test(name)))
  const guides=[...files.keys()].filter(name=>name.startsWith('docs/'))
  for (const guide of ['desktop','workshop','measurements','machine-history','attempt-replay','projects','printer-fit'])
    assert.ok(guides.includes('docs/'+guide+'.md'))
  for (const name of guides) {
    const text=await readFile(join(app,name),'utf8')
    for (const [,url] of text.matchAll(/\]\(([^()\s]+)\)/g)) {
      if (/^(?:https?:|#)/.test(url)) continue
      assert.ok(files.has(join('docs',url.split('#')[0])),name+' -> '+url)
    }
  }
  const bytes=await Promise.all([...files.keys()].map(name=>stat(join(app,name)).then(info=>info.size)))
  t.diagnostic(files.size+' installed files · '+bytes.reduce((a,b)=>a+b,0)+' bytes · '+guides.length+' guides')
}

async function runningHost(launcher,cwd,remove,visible) {
  const env={...process.env}
  if (!visible) {
    // Stop just inside the real Node process to check lock ownership even on
    // headless hosts, independently of the browser lifecycle tests.
    const bin=join(cwd,'shim')
    await mkdir(bin)
    await writeFile(join(bin,'node'),[
      '#!/bin/sh','if [ "$1" = --version ]; then exec "$REAL_NODE" --version; fi',
      'exec "$REAL_NODE" -e \'console.log("Host PID",process.pid); setInterval(()=>{},500)\''
    ].join('\n'),{mode:0o700})
    Object.assign(env,{PATH:bin+':'+env.PATH,REAL_NODE:process.execPath})
  }
  const child=spawn(launcher,visible?[]:['--inspector'],{cwd,env,detached:true})
  const closed=new Promise(resolve=>child.once('close',resolve))
  try {
    await new Promise((resolve,reject)=>{
      let output=''
      const timer=setTimeout(()=>reject(Error('Window timeout '+output)),30000)
      child.stdout.on('data',bytes=>{
        output+=bytes
        if (output.includes(visible?'Offline window open.':'Host PID '+child.pid)){clearTimeout(timer);resolve()}
      })
      child.stderr.on('data',bytes=>output+=bytes)
      child.once('error',reject)
      child.once('close',()=>{clearTimeout(timer);reject(Error('Window closed '+output))})
    })
    await assert.rejects(remove(),error=>/Desktop in use/.test(error.stderr))
  } finally {
    if (child.pid && child.exitCode===null) child.kill('SIGTERM')
    const timer=setTimeout(()=>{
      try {process.kill(-child.pid,'SIGTERM')} catch {}
    },8000)
    try {await closed} finally {clearTimeout(timer)}
  }
}


test('activation failure leaves the prior programs usable and blocks a legacy writer',async()=>{
  const code=String.raw`
import os, sys, tempfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path("tools").resolve()))
import desktop_install as app

os.umask(0o077)
def build(_root, stage, _slicers, _step):
    for name in (*app.LINKS.values(),'current/workbench/host.mjs'):
        file=stage/name.removeprefix('current/')
        file.parent.mkdir(parents=True,exist_ok=True)
        file.write_text(version)
    (stage/app.WRITER).write_bytes(app.FORMAT)
    data=app.encode(app.inventory(stage))
    (stage/app.MANIFEST).write_bytes(data)
    return app.release_name(data)

with tempfile.TemporaryDirectory() as temp, patch.object(app,'build',build):
    directory=Path(temp).resolve()
    prefix=directory/'program'
    def install(upgrade=True):
        app.install(directory,prefix,None,None,upgrade,lambda stage:None)
    def fail(upgrade=True):
        with patch.object(app.os,'replace',side_effect=OSError('interrupted activation')):
            try: install(upgrade)
            except OSError as err: assert 'interrupted activation' in str(err)
            else: raise AssertionError('expected activation failure')
    version='a'
    fail(False)
    assert not prefix.exists()
    install(False)
    version='b'
    install()
    before=app.layout(prefix)
    install()
    assert app.layout(prefix)==before
    version='c'
    fail()
    assert app.layout(prefix)==before
    assert set(directory.iterdir())=={prefix}
    inactive,=before[1].keys()-{before[0]}
    extra=prefix/inactive/'unmanaged'
    try: app.install(directory,prefix,None,None,True,lambda _:extra.write_bytes(b'leave in place'))
    except ValueError: pass
    else: raise AssertionError('changed program was retired')
    assert extra.read_bytes()==b'leave in place'
    extra.unlink()
    assert app.layout(prefix)==before
    with patch.object(app.os,'replace',side_effect=OSError('interrupted rollback')):
        try: app.maintain(prefix,'rollback')
        except OSError as err: assert 'interrupted rollback' in str(err)
        else: raise AssertionError('expected rollback failure')
    assert app.layout(prefix)==before
    app.maintain(prefix,'rollback')
    assert (prefix/'kessho').read_text()=='a'
    install()
    assert (prefix/'kessho').read_text()=='c'
    assert { (prefix/r/'tools/desktop').read_text() for r in app.layout(prefix)[1] } == {'a','c'}
    app.maintain(prefix,'rollback')
    assert (prefix/'kessho').read_text()=='a'
    app.maintain(prefix,'remove')

    # Prototype with the same Studio schema but no compatible writer marker.
    version='legacy'
    prefix.mkdir()
    stage=directory/'stage'
    build(None,stage,None,None)
    (stage/app.WRITER).unlink()
    data=app.encode(app.inventory(stage))
    (stage/app.MANIFEST).write_bytes(data)
    legacy=app.release_name(data)
    stage.rename(prefix/legacy)
    (prefix/'current').symlink_to(legacy)
    for name,link in app.LINKS.items(): (prefix/name).symlink_to(link)
    version='current'
    fail()
    assert app.layout(prefix)[0]==legacy
    install()
    try: app.maintain(prefix,'rollback')
    except ValueError as err: assert 'Incompatible' in str(err)
    else: raise AssertionError('unversioned writer accepted')
    assert (prefix/'kessho').read_text()=='current'
    app.maintain(prefix,'remove')

    # Both independently created libraries must be restorable on their own.
    for folder,key in app.LIBRARIES:
        source=directory/('source'+folder)
        target=directory/('backup'+folder)
        restored=directory/('restored'+folder)
        records=source/folder
        records.mkdir(parents=True)
        def refused():
            try: app.copy_libraries(source,target,False)
            except ValueError: pass
            else: raise AssertionError('unsafe backup accepted')
            assert not target.exists()
        refused()
        (source/key).write_bytes(b'k'*32)
        record=records/'record'
        record.symlink_to(source/key)
        refused()
        record.unlink()
        record.write_bytes(b'opaque')
        record.chmod(0o644)
        refused()
        record.chmod(0o600)
        with app.lock(records): refused()
        app.copy_libraries(source,target,False)
        app.copy_libraries(target,restored,True)
        assert (restored/folder/'record').read_bytes()==b'opaque'
        assert (restored/key).read_bytes()==b'k'*32
`
  await run('python3',['-IB','-c',code],{cwd:source})
})

async function testHome(t) {
  // Chromium also puts its Unix socket under TMPDIR (108 byte sun_path).
  const home=await mkdtemp(join(tmpdir(),'kd-'))
  const paths={HOME:home,XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
    XDG_CACHE_HOME:join(home,'cache'),XDG_RUNTIME_DIR:join(home,'run'),TMPDIR:join(home,'tmp')}
  const prior=new Map([...Object.keys(paths),'KESSHO_CHROMIUM_EXECUTABLE'].map(key=>[key,process.env[key]]))
  Object.assign(process.env,paths)
  t.after(()=>{
    for (const [key,value] of prior) {
      if (value===undefined) delete process.env[key]
      else process.env[key]=value
    }
    return rm(home,{recursive:true,force:true})
  })
  for (const name of ['tmp','run']) await mkdir(join(home,name),{mode:0o700})
  if (!process.env.KESSHO_CHROMIUM_EXECUTABLE && await exists('/usr/lib/chromium/chromium'))
    process.env.KESSHO_CHROMIUM_EXECUTABLE='/usr/lib/chromium/chromium'
  return home
}

// Optional trusted, prepared source of the unmarked desktop prototype.
const prototype=process.env.KESSHO_DESKTOP_LEGACY_SOURCE
if (prototype) test('the earlier desktop writes a signed project readable after a one-way upgrade',async t=>{
  const home=await testHome(t)
  const app=join(home,'prototype'),library=join(home,'old library'),restored=join(home,'new library')
  const snapshot=join(home,'snapshot')
  const previous=join(await realpath(prototype),'tools/desktop')
  const execute=(command,...args)=>run(command,args,{cwd:home,timeout:120000})
  await execute(previous,'install',app)
  const first=await realpath(join(app,'current'))
  assert.equal(await exists(join(first,'tools/writer-format')),false)
  const {desktop}=await import(pathToFileURL(join(first,'workbench/studio.mjs')))
  const {initialPlan}=await import(pathToFileURL(join(first,'workbench/ui/plan.js')))
  const legacy=desktop({},library)
  const mesh=await part(first)
  const saved=await legacy.actions.saveProject({data:mesh.toString('base64'),sourceSha256:sha(mesh),
    plan:initialPlan(),name:'Older revision',modelName:'Plate.stl',branch:'First',target:'elegoo-cc2',
    entries:[],attempts:[],failures:[]})
  legacy.dispose()
  const original=await contents(library,true)
  await execute(tool,'backup',library,snapshot)
  await execute(tool,'upgrade',app)
  const second=await realpath(join(app,'current'))
  assert.notEqual(first,second)
  await assert.rejects(execute(tool,'rollback',app),err=>/Incompatible/.test(err.stderr))
  await assert.rejects(execute(previous,'rollback',app))
  assert.equal(await realpath(join(app,'current')),second)
  await execute(tool,'restore',snapshot,restored)
  await ui(second,restored,false,async page=>{
    const result=await page.evaluate(async id=>{
      const doc=await window.openProject(id)
      return window.saveProject({...doc,parent:id})
    },saved.id)
    assert.equal(result.parent,saved.id)
  })
  await execute(tool,'remove',app)
  assert.deepEqual(await contents(library,true),original)
  const child=await contents(restored,true)
  for (const [file,hash] of original) assert.equal(child.get(file),hash)
})

test('fresh offline desktop · install, compare, upgrade, restart, roll back and remove',{timeout:300000},async t=>{
  const home=await testHome(t)
  const prefix=join(home,'Kessho preview')
  const library=join(home,'Downloads/Kessho')
  const active=()=>realpath(join(prefix,'current'))
  const launcher=join(prefix,'kessho'),reader=join(prefix,'kessho-reader')
  const key=join(library,'.kessho-project-key')
  const projects=join(library,'.kessho-projects')
  const use=(file,args,env={})=>run(file,args,{cwd:home,env:{...process.env,...env},timeout:120000,maxBuffer:1024**2})
  const manage=(action,...args)=>use(tool,[action,prefix,...args])
  const doctor=(...args)=>use(launcher,['doctor',...args])
  const transfer=(action,source,target)=>use(tool,[action,source,target])
  const badBrowser={KESSHO_CHROMIUM_EXECUTABLE:join(home,'missing')}
  const existing=join(home,'prior library')
  const sample=await rehearsal(t,existing)
  const imported=await contents(existing,true)
  await manage('install')
  assert.deepEqual(await contents(existing,true),imported)
  const first=await active()
  await audit(t,first)
  assert.equal(sha(await readFile(join(first,'.local/render/inter-OFL.txt'))),
    '5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57')
  const report=await doctor('--no-webgl')
  assert.match(report.stdout,/WebGL 2 unavailable.*keyboard path list/)
  assert.match(report.stdout,/CC2\/P1S disabled/)
  assert.match((await doctor('--inspector')).stdout,/sandbox enabled/)
  await assert.rejects(manage('install'),error=>/Destination exists/.test(error.stderr))
  await assert.rejects(manage('rollback'),error=>/No other release/.test(error.stderr))
  await assert.rejects(use(launcher,['doctor'],badBrowser),error=>/sandboxed Chrome/.test(error.stderr))
  await symlink('/usr/bin/python3',join(home,'python3'))
  await assert.rejects(use(launcher,['doctor'],{PATH:home}),error=>/Install Node.js 24.4/.test(error.stderr))
  await assert.rejects(use(launcher,['--output',join(first,'user data')]),error=>/outside the program/.test(error.stderr))
  const linkedOutput=join(home,'linked output')
  await symlink(library,linkedOutput)
  await assert.rejects(use(launcher,['--output',linkedOutput]),error=>/without symbolic links/.test(error.stderr))
  await assert.rejects(use(launcher,['--output','relative']),error=>/absolute output/.test(error.stderr))
  assert.match((await use(reader,['--help'],{PATH:'/empty'})).stdout,/usage: kessho/)
  assert.equal(await exists(library),false)
  await runningHost(launcher,home,()=>manage('remove'),false)
  if (process.env.KESSHO_DESKTOP_WINDOW==='1') await runningHost(launcher,home,()=>manage('remove'),true)

  await mkdir(join(home,'Downloads'),{recursive:true,mode:0o700})
  await rename(existing,library)
  const inputs=await pair()
  const step=join(source,'.local/step')
  const fixture=async kind=>(await run('/usr/bin/python3',['-IBS',join(source,'workbench/test/design-fixtures.py'),kind],
    {encoding:'buffer',maxBuffer:16*1024**2})).stdout.toString('base64')
  const assembly=withStep?await fixture('step'):undefined
  await ui(first,library,false,async(page,click)=>{
    await checkRehearsal(page,sample)
    if (withStep) {
      // A page cannot activate an external reader, even with a valid path.
      await assert.rejects(page.evaluate(input=>window.inspectDesign(input),{format:'step',data:assembly,step}),
        /STEP reader unavailable/)
    }
    await page.locator('#import').setInputFiles(inputs.map((buffer,index)=>({
      name:'existing-'+index+'.gcode',mimeType:'text/plain',buffer})))
    await click('Compare')
    await page.locator('.compare-head').waitFor()
    await click('Export report')
    await page.getByRole('heading',{name:'Receipt saved'}).waitFor()
    const receipt=await readFile(join(library,await page.locator('dialog > b').innerText()))
    assert.deepEqual(JSON.parse(receipt).jobs.map(job=>job.sha256),inputs.map(sha))
    // Studio asks for process declarations. Compare with the installed
    // reader in that same mode, without a price or a profile override.
    const native=spawnSync(reader,['--json','--process-details','--pair-stdin',String(inputs[0].length)],{
      cwd:home,input:Buffer.concat(inputs),timeout:30000,maxBuffer:256*1024*1024
    })
    assert.ifError(native.error)
    assert.ok(native.status===0||native.status===1,'Installed reader rejected the test pair')
    assert.ok(receipt.equals(native.stdout),'Studio and the installed reader returned different receipt bytes')
    t.diagnostic((process.env.KESSHO_DESKTOP_A?'existing':'synthetic')+' pair receipt SHA-256 '+sha(receipt))
  })
  const mesh=await part(first)
  let sliceDigest
  async function save(app,slicers,name) {
    await ui(app,library,slicers,async(page,click)=>{
      await page.locator('#stl').setInputFiles({name:'Study.stl',mimeType:'model/stl',buffer:mesh})
      await page.locator('.poseBar').waitFor()
      if (slicers) {
        await click('Slice plate')
        await page.locator('body:not(.building) #save:enabled, dialog[open]').first().waitFor({timeout:105000})
        const message=(await page.locator('dialog').allTextContents()).join(' ')
        assert.equal(await page.locator('#save').isEnabled(),true,message)
        await click('Prepare')
      }
      await click('Local projects')
      await page.getByLabel('Project name',{exact:true}).fill(name)
      await click('Save project')
      await page.locator('body:not(.building) .poseBar').waitFor()
      const saved=(await page.evaluate(()=>window.listProjects())).find(project=>project.name===name)
      const doc=await page.evaluate(id=>window.openProject(id),saved.id)
      assert.equal(doc.sourceSha256,sha(mesh))
      assert.equal(doc.entries.length,Number(slicers))
      if(slicers){
        assert.equal(doc.entries[0].target,'elegoo-cc2')
        assert.equal(doc.entries[0].stale,false)
        sliceDigest=doc.entries[0].sha256
        t.diagnostic('ElegooSlicer CC2 slice SHA-256 '+sliceDigest)
      }
    })
  }
  async function reopen(app,slicers,name,directory=library){
    await ui(app,directory,slicers,async(page,click)=>{
      await checkRehearsal(page,sample,directory!==library)
      await click('Local projects')
      await page.getByRole('button',{name:new RegExp('^Open '+name+' ·')}).first().click()
      await page.locator('body:not(.building) .poseBar').waitFor()
      assert.equal(await page.evaluate(()=>window.kesshoAgent.snapshot().sourceSha256),sha(mesh))
      if(name==='Sliced'){
        const restored=await page.evaluate(async()=>{
          const saved=(await window.listProjects()).find(project=>project.name==='Sliced')
          const {entries:[entry]}=await window.openProject(saved.id)
          return {archived:entry.archived,bytes:await window.readProjectSlice(entry.link)}
        })
        assert.equal(restored.archived,true)
        assert.equal(sha(Buffer.from(restored.bytes,'base64')),sliceDigest)
      }
    })
  }
  await save(first,false,'Original')
  const original=await contents(library,true)
  const originalKey=await readFile(key)
  assert.equal((await stat(key)).mode&0o077,0)
  await assert.rejects(use(tool,['upgrade',prefix],badBrowser),error=>/sandboxed Chrome/.test(error.stderr))
  assert.equal(await active(),first)
  const engines=external?join(source,'.local/slicers'):join(home,'unavailable')
  const redirect=join(home,'redirect')
  await symlink(step,redirect)
  await assert.rejects(manage('upgrade','--step',redirect),error=>/without symbolic links/.test(error.stderr))
  await manage('upgrade','--slicers',engines,...(withStep?['--step',step]:[]))
  const second=await active()
  assert.notEqual(first,second)
  assert.deepEqual(await contents(library,true),original)
  assert.equal(await readlink(join(second,'.local/slicers')),engines)
  const upgraded=await doctor()
  assert.match(upgraded.stdout,external?/isolated Bubblewrap probe/:/CC2\/P1S unavailable/)
  if(withStep){
    assert.match(upgraded.stdout,/isolated STEP reader OCP 8.0.1.2/)
    const selected=JSON.parse(await readFile(join(second,'.local/step.json')))
    assert.equal(selected,step)
    assert.equal(await exists(join(second,'.local/step')),false)
    await ui(second,library,false,async page=>{
      for (const [format,data,parts] of [['3mf',await fixture('valid'),2],['step',assembly,3]]){
        const scene=await page.evaluate(input=>window.inspectDesign(input),{format,data,step:'/untrusted'})
        assert.equal(scene.original,sha(Buffer.from(data,'base64')))
        assert.equal(scene.info.parts.length,parts)
        await page.evaluate(token=>window.useDesign({token,accept:false}),scene.token)
      }
    },selected)
  }
  await reopen(second,external,'Original')
  if (external){
    await save(second,true,'Sliced')
    await reopen(second,true,'Sliced')
  }
  const before=await contents(library,true)
  const signed=await contents(library)
  for (const file of ['.kessho-project-key','.kessho-workshop-key']) assert.ok(signed.has(file))
  assert.ok([...signed.keys()].some(name=>name.startsWith('.kessho-recall/')))
  const snapshot=join(home,'private snapshot'),copy=join(home,'restored library')
  await transfer('backup',library,snapshot)
  assert.deepEqual(await contents(snapshot),signed)
  assert.equal((await contents(snapshot,true)).size,signed.size+1,'excludes separate exports')
  await assert.rejects(transfer('backup',library,snapshot),error=>/fresh destination/.test(error.stderr))
  await assert.rejects(transfer('restore',snapshot,library),error=>/fresh destination/.test(error.stderr))
  await assert.rejects(use(launcher,['--output',snapshot]),error=>/Restore this backup/.test(error.stderr))
  const backupKey=join(snapshot,'.kessho-workshop-key')
  const spareKey=await readFile(backupKey)
  await rm(backupKey)
  await assert.rejects(transfer('restore',snapshot,copy),error=>/Missing library or signing key/.test(error.stderr))
  await writeFile(backupKey,Buffer.alloc(32),{mode:0o600})
  await assert.rejects(transfer('restore',snapshot,copy),error=>/differs from its inventory/.test(error.stderr))
  assert.equal(await exists(copy),false)
  await writeFile(backupKey,spareKey)
  await transfer('restore',snapshot,copy)
  assert.deepEqual(await contents(copy,true),signed)
  assert.deepEqual(await contents(library,true),before)
  await manage('rollback')
  assert.equal(await active(),first)
  await reopen(first,false,external?'Sliced':'Original')
  await reopen(first,false,external?'Sliced':'Original',copy)
  const forked=await contents(copy,true)
  assert.ok(forked.size>signed.size)
  for (const [file,hash] of signed) assert.equal(forked.get(file),hash)
  const intruder=join(first,'unexpected')
  await symlink(projects,intruder)
  await assert.rejects(manage('remove'))
  await rm(intruder)
  const foreign=join(prefix,'foreign')
  await writeFile(foreign,'unmanaged')
  await assert.rejects(manage('remove'))
  await rm(foreign)
  await manage('remove')
  assert.equal(await exists(prefix),false)
  assert.deepEqual(await readFile(key),originalKey)
  assert.deepEqual(await contents(library,true),before)
  assert.deepEqual(await contents(copy,true),forked)
  assert.deepEqual(await contents(snapshot),signed)
  if(external)assert.ok(await exists(join(engines,'elegoo.AppImage')))
  if(withStep)assert.ok(await exists(join(step,'OCP')))
})
