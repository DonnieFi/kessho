// Opt-in local proof. Exports, independently frozen annotations and output
// directory are private. No synthetic substitute, update mode or printer.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { openWindow } from './host.mjs'

const [pair, oracle, out] = process.argv.slice(2)
if (!out) throw Error('usage: node workbench/verify-pair.mjs PAIR ANNOTATIONS NEW_PRIVATE_DIR')
const directory = resolve(out)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const json = async path => JSON.parse(await readFile(path))
const paths = ['A','B'].map(tag => join(resolve(pair),tag,'out/plate_1.gcode'))
const ref = []
const lines = []
const lock = await json(join(oracle,'replay.lock.json'))
assert.equal(lock.manifest_sha256, hash(await readFile(join(pair,'manifest.json'))))
assert.equal(lock.slicer, 'ElegooSlicer 1.5.3.5')
for (const [i,tag] of ['A','B'].entries()) {
  const bytes = await readFile(paths[i])
  const approved = await json(join(oracle,tag + '.expected.json'))
  assert.equal(hash(bytes), approved.sha256)
  assert.equal(approved.sha256, lock.jobs[i].sha256)
  assert.equal(approved.selections.length, i ? 42 : 3)
  ref.push(approved)
  lines.push(bytes.toString('utf8').split(/\r?\n/))
}
assert.notEqual(ref[0].sha256,ref[1].sha256)
const cli = spawnSync('build/kessho', ['--json', '--price','0:CAD:20','--price','1:CAD:20', '--', ...paths],
  { maxBuffer: 96 * 1024 ** 2, timeout: 30000 })
assert.equal(cli.status, 1)
assert.equal(cli.stderr.length, 0)
const report = JSON.parse(cli.stdout)
assert.deepEqual(report.comparison.links, lock.comparison.links)
assert.equal(report.comparison.changes, lock.comparison.changes)
assert.equal(report.comparison.advance_nm, lock.comparison.advance_nm)
assert.equal(report.comparison.declared_s, lock.comparison.declared_s)
await mkdir(directory, { mode: 0o700 })
const {page,browser,denied} = await openWindow({ directory, headless: true })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
const btn = name => page.getByRole('button',{ name, exact:true })
const key = k => page.keyboard.press(k)
const read = selector => page.locator(selector).innerText()
const evidence = { browser: browser.version(), schema: report.schema, rules: report.rules,
  inputs: ref.map(o => o.sha256), captures: {}, anchors: [], linked: [] }

async function settle() {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

async function capture(name, count = 1) {
  if (count) await page.locator('canvas[data-ready=true]').nth(count-1).waitFor()
  await page.mouse.move(0,0)
  await settle()
  assert.equal(await page.locator('canvas').count(), count)
  assert.deepEqual(await page.locator('#stage').boundingBox(), { x:252, y:68, width:1040, height:744 })
  assert.equal(await page.evaluate(() => document.fonts.check('600 14px Inter')), true)
  const bytes = await page.screenshot({ path: join(directory,name + '.png'), animations:'disabled' })
  evidence.captures[name] = hash(bytes)
}

async function jump(i, line) {
  await btn('View source lines').click()
  const field = page.getByLabel('Source line',{ exact:true })
  await field.fill(String(line))
  await key('Enter')
  assert.equal(await page.locator('dialog .chosen code:last-child').textContent(),lines[i][line-1])
  assert.equal(await page.locator('dialog > code').textContent(),ref[i].sha256)
  await key('Escape')
}

async function event(i, n) {
  const [line,pair,from,to,layer,z,verb,length,branch] = ref[i].selections.at(n)
  const kind = verb === 'initial' ? 'load' : verb
  const view = report.jobs[i]
  const e = view.selections.find(v => v.line === line)
  assert.deepEqual([e.kind,e.target,e.previous,e.layer,e.branch,e.pair], [kind,to,from,layer,branch,pair])
  assert.equal(e.request_nm, Math.round(Number(length)*1e6))
  await key('e')
  await page.locator('dialog button[data-line="' + line + '"]').click()
  assert.equal(await page.locator('.codebox .chosen').getAttribute('data-line'),String(line))
  assert.equal(await page.locator('.codebox .chosen code:last-child').textContent(),lines[i][line-1])
  assert.equal(await read('.layer-num b'), layer === 0 ? '—' : String(layer))
  const detail = await read('#inspector')
  assert.ok(detail.includes(kind + ' · M6211'))
  assert.ok(detail.includes('T'+to))
  assert.ok(detail.includes('L'+pair))
  assert.ok(detail.includes(Number(length).toFixed(4)+' mm'))
  if (z != null) assert.equal(await read('.layer-num .chip'), 'Z ' + Number(z).toFixed(2) + ' mm')
  if (branch) {
    const range = ref[i].tower.find(([first]) => first === branch)
    const inJob = view.branches.find(b => b.line === branch)
    assert.deepEqual([inJob.line,inJob.end_line],range)
    assert.equal(inJob.outcome,'include')
    assert.ok(detail.includes('include · L' + branch))
    await jump(i,range[0])
    await jump(i,range[1])
  }
  await jump(i,pair)
  evidence.anchors.push({ input:i,line,pair,kind,to,layer,z,branch })
}

// Exercise the direct route, without typing a line number into the dialog.
async function verifyMetricJumps() {
  const inspected = []
  await btn('All differences').click()
  const keys = await page.locator('dialog [data-metric]').evaluateAll(nodes => nodes.map(n => n.dataset.metric))
  await key('Escape')
  for (const field of keys) {
    for (const [i,tag] of ['A','B'].entries()) {
      await btn('All differences').click()
      await page.locator('dialog [data-metric="' + field + '"]').click()
      const links = page.locator('.evidence-table .list').nth(i).locator('button')
      const count = await links.count()
      if (!count) {
        assert.ok(['support_nm','measured_g'].includes(field),field)
        await key('Escape')
        continue
      }
      const link = links.first()
      const label = await link.getAttribute('aria-label')
      const n = Number(label.split(' ').at(-1))
      assert.ok(label.startsWith('See ' + tag + ' line '))
      const j = report.jobs[i]
      if (field.startsWith('declared_'))
        assert.equal(n,j.facts.find(f => f.key === (field === 'declared_s' ? 'normal_time' : 'total_g')).line)
      else if (['load_nm','changes','change_nm'].includes(field))
        assert.equal(n,ref[i].selections[field === 'load_nm' ? 0 : 2][0])
      else if (field === 'estimated_g' || field === 'priced')
        assert.ok(j.tools.some(t => t.density_line === n || t.diameter_line === n))
      else
        assert.ok(j.buckets.some(b => b.first === n && (field === 'advance_nm' || field === b.group + '_nm')))
      await link.click()
      assert.equal(await page.locator('dialog > code').textContent(),ref[i].sha256)
      assert.equal(await page.locator('dialog .chosen').getAttribute('data-line'),String(n))
      assert.equal(await page.locator('dialog .chosen code:last-child').textContent(),lines[i][n-1])
      inspected.push([tag,field,n])
      await key('Escape')
    }
  }
  assert.equal(inspected.length,20)
  evidence.metric_jumps = inspected
}

async function save() {
  await btn('Export report').click()
  const name = await read('dialog > b')
  const raw = await readFile(join(directory,name))
  assert.ok(raw.equals(cli.stdout), 'saved JSON differs from native CLI bytes')
  evidence.receipt = { name,sha256:hash(raw) }
  await key('Escape')
}

try {
  await capture('empty',0)
  await page.locator('#import').setInputFiles(paths)
  await btn('Analysis settings').click()
  for (const [tag,value] of [['A','Face up'],['B','On edge']])
    await page.getByLabel('Label ' + tag,{exact:true}).fill(value)
  await page.getByLabel('CAD per kg for T0 and T1').fill('20')
  await btn('Apply and reanalyze').click()
  await page.locator('[data-side="0"]').filter({ hasText:'Face up' }).waitFor()
  await capture('inspect')
  const clip = page.getByLabel('Cut plane X',{exact:true})
  await clip.press('End')
  await capture('section')
  assert.notEqual(evidence.captures.inspect,evidence.captures.section)
  await btn('Solid').click()
  await capture('solid')
  for (const i of [0,1]) {
    await page.locator('[data-side="' + i + '"]').click()
    await btn('Evidence and assumptions').click()
    assert.equal(await read('dialog > code'),ref[i].sha256)
    assert.match(await read('dialog'),/profile-include/)
    await key('Escape')
    await event(i,0)
    await event(i,1)
    await event(i,2)
    await capture(i ? 'first-change-B' : 'first-change-A')
    if (i) await event(i,-1)
    const [first] = ref[i].tower[0]
    await key('w')
    await page.locator('dialog button[data-line="' + first + '"]').filter({hasText:'tower-assumption'}).click()
    assert.equal(await read('.codebox .chosen code:last-child'),lines[i][first-1])
    assert.match(await read('.feature'), /tower-assumption/)
  }
  await page.locator('[data-side="0"]').click()
  await btn('Compare').click()
  await capture('compare',2)
  assert.equal(await read('.headline b'), '+'+lock.comparison.changes)
  assert.equal(await page.locator('.marker-strip button').count(),41)
  await btn('Trace first linked change').click()
  await capture('linked',2)
  for (const i of [0,1]) {
    const line = ref[i].selections[2][0]
    const card = page.locator('.pane').nth(i)
    assert.equal(await card.locator('.micro').getAttribute('data-line'),String(line))
    const path = Number(await card.locator('canvas').getAttribute('data-focus'))
    const term = ref[i].terms.find(([l]) => l === path)
    assert.ok(term && path > line && term[1] === ref[i].selections[2][3] && Number(term[3]) > 0)
    assert.equal(await card.locator('.pair-slider span').innerText(),
      Number(ref[i].selections[2][5]).toFixed(2)+' mm')
    evidence.linked.push({line,path})
  }
  await btn('Explain Slicer time').click()
  assert.match(await read('dialog'),/Declared duration/)
  for (const [i,job] of report.jobs.entries()) {
    const fact = job.facts.find(f => f.key === 'normal_time')
    assert.equal(job.declared_s,ref[i].declared_s)
    assert.ok((await read('dialog')).includes(fact.value))
  }
  await key('Escape')
  await btn('Explain Estimated cost').click()
  assert.match(await read('dialog'), /20 CAD\/kg/)
  assert.equal(await page.locator('.evidence-table > code').count(),2)
  await key('Escape')
  await verifyMetricJumps()
  await save()
  await btn('Edit assumptions').click()
  await page.getByLabel('Tower policy').selectOption('unknown')
  await btn('Apply and reanalyze').click()
  await page.locator('.headline').filter({hasText:'Unknown'}).waitFor()
  await capture('unknown',2)
  assert.equal(await page.locator('.micro[data-line]').count(),0)
  assert.equal(await page.locator('.marker-strip button').count(),0)
  assert.match(await read('#inspector [data-metric="advance_nm"]'),/Unknown/)
  await btn('Open in Inspect').click()
  await key('w')
  const [first] = ref[0].tower[0]
  await page.locator('dialog button[data-line="' + first + '"]').filter({hasText:'unknown-condition'}).click()
  assert.match(await read('.feature'), /unknown-condition/)
  assert.equal(await read('.codebox .chosen code:last-child'),lines[0][first-1])
  await capture('unresolved')
  for (const [i,path] of paths.entries()) assert.equal(hash(await readFile(path)),ref[i].sha256)
  assert.deepEqual(denied,[])
  assert.deepEqual(errors,[])
  await writeFile(join(directory,'evidence.json'),JSON.stringify(evidence,null,2),{flag:'wx',mode:0o600})
  console.log('real pair verified:',evidence.anchors.length,'events,',evidence.linked,
    Object.keys(evidence.captures).length,'captures, JSON',evidence.receipt.sha256)
} finally {
  await browser.close()
}
