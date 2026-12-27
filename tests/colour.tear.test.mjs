import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'

const resolve = createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT, 'package.json') : import.meta.url).resolve
const { gen, property } = await import(resolve('@anomaly/tear/pbt'))
const { propTest } = await import(resolve('@anomaly/tear/pbt/node'))

function analyse(input, args = [], format = '--json') {
  const r = spawnSync('build/kessho', [format,'--colour-details',...args,'-'], { input, timeout:3000 })
  assert.ok([0,1].includes(r.status),String(r.error || r.stderr))
  return format === '--json' ? JSON.parse(r.stdout).jobs[0] : r.stdout.toString()
}

const roles = ['part','support','tower','other','unclassified']
const markers = ['Sparse infill','Support','Prime tower','Skirt','Unspecified']
const mm = 1e6
const painted = ['; filament_colour = #556677;#556677','; filament_type = PLA;PETG',
  '; filament_diameter = 1.75,1.75','; filament_density = 1.25,1.26',
  '; KESSHO_COLOUR_V1 PAINT T0 border','; KESSHO_COLOUR_V1 PAINT T1 letters',
  '; KESSHO_COLOUR_V1 SLOT T0 A3','; KESSHO_COLOUR_V1 SLOT T1 A1']

// Independent signed-displacement peaks per tool, partitioned at the
// moment of each increase. No E-debt algorithm or command parser here.
propTest('paint, remapped slots and directional flush preserve per-tool advance exactly once',
  { seed: 4206, maxRuns: 128 },
  property(gen.array(gen.int({ min:0, max:219 }), { minLength:1, maxLength:45 }), words => {
    const lines = [...painted,'M83','M6211 A1 T0 L200','T0',';LAYER:1']
    const channels = [0,1].map(() => ({ position:0, peak:0, positive:0, negative:0,
      terms:roles.map(() => 0), flush:roles.map(() => 0) }))
    let tool = 0, repeats = 0
    const directions = [0,0]
    for (const word of words) {
      const target = word % 2
      const delta = Math.floor(word / 2) % 11 - 5
      const role = Math.floor(word / 22) % 5
      const flush = word >= 110
      const request = target === tool ? 13 : target === 1 ? 50 : 85
      if (target === tool) repeats++
      else directions[target]++
      tool = target
      lines.push('M6211 T' + target + ' L' + request,'T' + target,'G92 E0',';TYPE:' + markers[role])
      if (flush) lines.push('; FLUSH_START')
      lines.push('G1 E' + delta)
      if (flush) lines.push('; FLUSH_END')
      const t = channels[tool]
      t.positive += Math.max(delta,0)
      t.negative += Math.max(-delta,0)
      t.position += delta
      const fresh = Math.max(0,t.position-t.peak)
      t.terms[role] += fresh
      if (flush) t.flush[role] += fresh
      t.peak += fresh
    }
    const j = analyse(lines.join('\n'))
    const c = j.colour
    assert.equal(c.schema,'kessho-colour/1')
    assert.equal(c.planned_changes,directions[0] + directions[1])
    assert.equal(c.written_change_nm,(85 * directions[0] + 50 * directions[1]) * mm)
    assert.equal(c.directions.length,directions.filter(Boolean).length)
    for (const e of c.directions) {
      assert.equal(e.previous,1-e.target)
      assert.equal(e.changes,directions[e.target])
      assert.equal(e.requested_nm,directions[e.target] * (e.target ? 50 : 85) * mm)
    }
    assert.equal(j.load_nm,200 * mm)
    assert.equal(j.repeat_nm,13 * repeats * mm)
    assert.equal(c.advance_nm,(channels[0].peak + channels[1].peak) * mm)
    assert.equal(c.advance_nm,j.advance_nm)
    assert.equal(c.channels.length,j.tools.length)
    for (const ch of c.channels) {
      const t = j.tools.find(t => t.id === ch.tool), target = channels[ch.tool]
      assert.equal(ch.slot.value,ch.tool ? 'A1' : 'A3')
      assert.equal(ch.colour.value,'#556677')
      assert.equal(ch.loaded_spool,null)
      assert.equal(t.retracted_nm,target.negative * mm)
      assert.equal(t.positive_nm,target.positive * mm)
      assert.equal(t.recovered_nm,(target.positive-target.peak) * mm)
      assert.equal(t.advance_nm,target.peak * mm)
      assert.equal(ch.roles.reduce((sum,r) => sum + r.advance_nm,0),t.advance_nm)
      for (const [i,group] of roles.entries()) {
        const r = ch.roles.find(r => r.group === group)
        assert.equal(r?.advance_nm ?? 0,target.terms[i] * mm)
        assert.equal(r?.flush_advance_nm ?? 0,target.flush[i] * mm)
        if (!r?.first_flush) continue
        const m = j.moves.find(m => m.line === r.first_flush)
        assert.equal(m.tool,ch.tool)
        assert.equal(lines[m.flush_line-1],'; FLUSH_START')
      }
    }
  }).example([[6,21,136,152,154,182,204]]))

test('text, JSON, mixed rates and missing currency agree on the scope of new advance', () => {
  const input = [...painted,'; filament_cost = 17,99','M83','M6211 A1 T0 L200','T0',';LAYER:1',
    ';TYPE:Sparse infill','; FLUSH_START','G1 E-2','G1 E5','; FLUSH_END',
    'M6211 T1 L30','T1',';TYPE:Support','G1 E2'].join('\n')
  const rate = ['--price','0:CAD:20']
  assert.equal(analyse(input).priced,null)
  const partial = analyse(input,rate)
  assert.equal(partial.pricing,'incomplete')
  assert.equal(partial.priced,null)
  assert.equal(partial.tools[1].priced,null)
  const args = [...rate,'--price','1:USD:19']
  const mixed = analyse(input,args), text = analyse(input,args,'--text')
  assert.equal(mixed.pricing,'mixed-currency')
  assert.equal(mixed.priced,null)
  assert.equal(mixed.colour.advance_nm,5 * mm)
  assert.ok(mixed.tools.every(t => t.priced > 0))
  assert.match(text,/T0 → T1 .*requested 30 mm/)
  assert.match(text,/recorded slot A3 \(L7\) · loaded spool unknown/)
  assert.match(text,/part 3 mm .*includes 3 mm flush-marked/)
  assert.match(text,/20 CAD\/kg/)
  assert.match(text,/19 USD\/kg/)
  assert.match(text,/mixed-currency/)
  const priced = analyse(input,[...rate,'--price','1:CAD:19'])
  assert.equal(priced.priced,mixed.tools[0].priced + mixed.tools[1].priced)
})

test('unsupported matrices, missing L, malformed or oversized notes stay unresolved', () => {
  const plain = [...painted,'M83','T0','T1',';TYPE:Support','G1 E2'].join('\n')
  const raw = '; flush_volumes_matrix = 0,517,231,0\n' + plain
  const [edge] = analyse(raw).colour.directions
  assert.equal(edge.matrix_mm3,null)
  assert.equal(edge.requested_nm,null)
  assert.match(analyse(raw,[],'--text'),/Requested lengths unknown/)
  const volume = ['; generated by ElegooSlicer 1.5.3.5','; printer_model = Elegoo Centauri Carbon 2',
    '; nozzle_diameter = 0.4','; support_mms = 1',raw].join('\n')
  for (const malformed of [volume.replace('517','-2'),volume.replace('PLA;PETG','PLA;'),
    volume.replace('0,517,231,0','0,517,231'),volume.replace('0.4','0.6')]) {
    assert.equal(analyse(malformed).colour.directions[0].matrix_mm3,null)
  }
  for (const extra of ['; KESSHO_COLOUR_V1','; KESSHO_COLOUR_V1 SLOT T0 unsafe/slot',
    '; KESSHO_COLOUR_V1 PART T1 detail\n'.repeat(128),
    '; CONFIG_BLOCK_START\n' + '; filament_map = 1,2\n'.repeat(33) + '; CONFIG_BLOCK_END']) {
    const {colour:c} = analyse(plain + '\n' + extra)
    assert.ok(c.notes.gap_line > 0)
    assert.ok(c.channels.every(t => t.slot == null))
    assert.equal(c.advance_nm,2e6)
  }
})
