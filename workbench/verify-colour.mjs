// Opt-in private replay. No fixture generation, baseline updates or hardware.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openWindow } from './host.mjs'

const [pair,p1s] = process.argv.slice(2)
if (!p1s || process.argv.length !== 4) throw Error('usage: node workbench/verify-colour.mjs PAIR BAMBU_P1S_GCODE')
const inputs = [join(pair,'A/out/plate_1.gcode'),join(pair,'B/out/plate_1.gcode'),p1s]
const hashes = [
  '9a8415eff967c2cc62ccbcf3b3bc87981b58fdab64a480f9f3e82f55ef3167b4',
  '8bebb31f3156c7980cb251345070fb2203ea892ce971e1d169cf256746bf01b0',
  '2279746d481654abb81c7d96c5acbc5e2283cdf59b1108376aa24f189d52c87c'
]
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const examples = await Promise.all(inputs.map(async (path,i) => {
  const bytes = await readFile(path)
  assert.equal(hash(bytes),hashes[i],'Unreviewed input ' + (i+1))
  const name = ['Face up','On edge','P1S'][i]
  return {name,title:name,bytes}
}))
const rates = ['--price','0:CAD:20','--price','1:CAD:20']
function run(paths, options) {
  const r = spawnSync('build/kessho',[...options,'--',...paths],{maxBuffer:128*1024**2,timeout:30000})
  assert.equal(r.status,1)
  assert.equal(r.stderr.length,0)
  return r.stdout
}
const badge = inputs.slice(0,2)
assert.equal(hash(run(badge,['--json'])),'d662edf7846c0356cef3fc05512c5d9feaf86e95341c3576d858c5795fde38e6')
assert.equal(hash(run(badge,['--json',...rates])),'fbad26775a31e8f893a2305a266fac27e49dd32d028e9c21cd9320a2b896c7ef')
assert.equal(hash(run(badge,['--text',...rates])),'6e809236a0ec4efec8dbc830a4fce58feee5e75be55891094926f9065552cdf3')
const read = (paths, ...args) => JSON.parse(run(paths,['--json','--colour-details',...rates,...args]))
const paired = read(badge)
assert.equal(paired.comparison.changes,39)
assert.equal(paired.comparison.tower_nm,793309500)
const [a,b] = paired.jobs
for (const [i,j] of paired.jobs.entries()) {
  assert.equal(j.sha256,hashes[i])
  const c = j.colour
  assert.equal(c.schema,'kessho-colour/1')
  assert.equal(c.planned_changes,i ? 40 : 1)
  assert.equal(c.written_change_nm,i ? 6219652000 : 214944000)
  assert.equal(c.advance_nm,i ? 1572231430 : 740704560)
  assert.equal(j.priced.toFixed(6),i ? '0.094541' : '0.044540')
  assert.deepEqual(c.channels.map(t => [t.material.value,t.colour.value,t.slot,t.loaded_spool]),
    [['PLA','#222936',null,null],['PLA','#FF512E',null,null]])
  assert.equal(c.notes.settings.find(f => f.key === 'filament_map').value,'1,1')
  assert.equal(c.notes.assignments.length,0)
  assert.deepEqual(c.channels.map(t => t.roles.reduce((sum,r) => sum+r.advance_nm,0)),
    i ? [1154254480,417976950] : [677692720,63011840])
  for (const t of c.channels) {
    for (const role of t.roles) {
      const terms = j.buckets.filter(r => r.tool === t.tool && r.group === role.group)
      assert.equal(role.advance_nm,terms.reduce((sum,r) => sum+r.advance_nm,0))
      assert.equal(role.first,Math.min(...terms.map(r => r.first)))
    }
  }
  assert.deepEqual(c.model_runs.map(r => [r.first_layer,r.last_layer,r.tools]),
    i ? [[1,20,[0]],[21,60,[0,1]],[61,80,[0]]] : [[1,12,[0]],[13,16,[1]]])
  assert.deepEqual(c.mixed_model_layers.map(l => l.id),i ? Array.from({length:40},(_,k) => k+21) : [])
  assert.deepEqual(j.selections.filter(e => e.kind === 'change').map(e => e.layer),
    i ? c.mixed_model_layers.map(l => l.id) : [13])
  assert.deepEqual(c.directions.map(d => [d.previous,d.target,d.changes,d.requested_nm,d.matrix_mm3.value]),
    i ? [[0,1,20,4298880000,'517'],[1,0,20,1920772000,'231']] : [[0,1,1,214944000,'517']])
}
const text = run(badge,['--text','--colour-details',...rates]).toString()
assert.match(text,/T0 → T1 .*4298\.88 mm .*517 mm³/)
assert.match(text,/T1 → T0 .*1920\.772 mm .*231 mm³/)
const unknown = read(badge,'--tower','unknown')
for (const j of unknown.jobs) {
  assert.equal(j.tower_basis,'unresolved')
  assert.equal(j.colour.planned_changes,null)
  assert.equal(j.colour.written_change_nm,null)
  assert.equal(j.colour.advance_nm,null)
  assert.equal(j.colour.mixed_model_layers,null)
  assert.equal(j.priced,null)
  assert.equal(j.advance_nm,26800000)
}
for (const key of ['advance_nm','priced','change_nm','changes']) assert.equal(unknown.comparison[key],null)

function checkAMS() {
  const {jobs:[j]} = read([p1s])
  assert.equal(j.sha256,hashes[2])
  assert.equal(j.colour.profile,'p1s')
  assert.equal(j.declared_micro_g,18160000)
  assert.equal(j.marked_e.positive_nm,7781059210)
  assert.equal(j.marked_e.negative_magnitude_nm,1821601330)
  assert.deepEqual(j.colour.channels,[])
  assert.deepEqual(j.colour.directions,[])
  assert.equal(j.colour.planned_changes,null)
  assert.equal(j.colour.written_change_nm,null)
  assert.equal(j.colour.advance_nm,null)
  assert.equal(j.estimated_g,null)
  assert.equal(j.priced,null)
  assert.ok(j.moves.every(m => m.recovered_nm == null && m.advance_nm == null))
  const text = run([p1s],['--text','--colour-details',...rates]).toString()
  assert.match(text,/AMS channel, slot, recovery, advance, change history and cost unknown/)
  assert.match(text,/Conditional P1S_AMS_S0A L698–708 · unknown/)
}
checkAMS()
console.log('Native receipts match the badge reference, unknown tower and unresolved P1S history.')

const {page,browser,denied} = await openWindow({headless:true,examples,initial:{ids:[0,1],rate:'20'}})
const errors = []
page.on('pageerror',e => errors.push(e.message))
page.on('console',m => { if (m.type() === 'error') errors.push(m.text()) })
page.setDefaultTimeout(30000)
const button = name => page.getByRole('button',{ name,exact:true })
const click = name => button(name).click()
const inspect = async () => { await click('Material and purge'); await button('Export material report').waitFor() }
const contents = selector => page.locator(selector).innerText()
try {
  await inspect()
  assert.match(await contents('dialog'),/1 change\s+0 mixed model layers/)
  await click('Material for B')
  assert.match(await contents('dialog'),/40 changes\s+40 mixed model layers/)
  assert.match(await contents('dialog'),/first 21 · last 60/)
  assert.match(await contents('.colour-runs'),/Layers 21–60\s+T0 \+ T1/)
  await click('Inspect B T0 → T1 L8644')
  assert.match(await contents('#inspector'),/L8644/)
  await inspect()
  assert.match(await contents('.colour-selection'),/Requested 214\.944 mm/)
  await click('Material for A')
  await click('Tools and roles')
  await click('Material T1')
  await click('Inspect A Model L8918')
  await inspect()
  const move = a.moves.find(m => m.line === 8918)
  assert.equal(move.tool,1)
  assert.ok((await contents('.colour-selection')).includes('New ' + move.advance_nm/1e6 + ' mm'))
  await click('Material for B')
  await click('Cost basis')
  assert.ok((await contents('.colour-body')).includes('CAD ' + b.priced.toFixed(6)))
  await click('Edit material assumptions')
  await page.getByLabel('Tower policy',{exact:true}).selectOption('unknown')
  await click('Apply and reanalyze')
  await inspect()
  assert.match(await contents('dialog'),/Unknown change history/)
  await click('Close')
  await click('Examples')
  await page.getByLabel('Example A',{exact:true}).selectOption('2')
  await page.getByLabel('Example B',{exact:true}).selectOption('')
  await page.getByRole('dialog').getByRole('button',{name:'Open in Inspect',exact:true}).click()
  await button('Inspect A · P1S').waitFor()
  await inspect()
  assert.match(await contents('dialog'),/AMS channel history is unknown/)
  assert.match(await contents('dialog'),/7781\.05921 mm/)
  await click('Source A AMS start L698')
  assert.equal(await contents('dialog > code'),hashes[2])
  assert.match(await contents('dialog .chosen'),/M620 S0A/)
  assert.deepEqual(denied,[])
  assert.deepEqual(errors,[])
  console.log('Browser traced CC2 requests, a selected path, cost, tower uncertainty and the P1S AMS branch.')
} finally { await browser.close() }
