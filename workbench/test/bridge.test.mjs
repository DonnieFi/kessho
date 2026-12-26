import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { session, verify } from '../bridge.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const example = await readFile(join(root, 'engine/testdata/worked.txt'))
const b64 = example.toString('base64')

test('exact native single/pair bytes, invalid peer, stale identity and export permissions', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'kessho-test-'))
  t.after(() => rm(folder, { recursive: true }))
  const client = session(folder)
  const first = await client.analyze({ inputs: [b64] })
  assert.equal(JSON.parse(first.json).jobs[0].selections[2].line, 19)
  const pending = client.analyze({ inputs: [b64, b64], rate: '20' })
  await assert.rejects(client.analyze({ inputs: [b64] }), /already running/)
  const pair = await pending
  await assert.rejects(client.save(first.token), /no longer current/)
  const { name } = await client.save(pair.token)
  const saved = join(folder, name)
  assert.equal((await stat(saved)).mode & 0o777, 0o600)
  const file = 'engine/testdata/worked.txt'
  const args = ['--json', '--price', '0:CAD:20', '--price', '1:CAD:20', file, file]
  // Exit 1 is a usable partial receipt, not success.
  assert.throws(() => execFileSync(join(root, 'build/kessho'), args, { cwd: root }),
    err => err.status === 1 && err.stdout.toString() === pair.json)
  assert.equal(await readFile(saved, 'utf8'), pair.json)
  assert.throws(() => verify(pair.json, [example, Buffer.from(example).fill(0)]), /Stale/)
  assert.throws(() => verify(first.json.replace('cc2/1', 'cc2/2'), [example]), /Unsupported/)
  const bad = await client.analyze({ inputs: [b64, 'AA=='] })
  assert.deepEqual(JSON.parse(bad.json).jobs.map(j => j.state), ['partial', 'invalid'])
})

test('options and byte limits reject before launch; no arbitrary save path', async () => {
  const client = session('.')
  for (const bad of [{ inputs: [] }, { inputs: ['?'] }, { inputs: [b64, b64, b64] },
    { tower: '--help' }, { rate: '1;echo' }, { rate: -1 },
    { inputs: [Buffer.alloc(16 * 1024 ** 2 + 1).toString('base64')] }])
    await assert.rejects(client.analyze({ inputs: [b64], ...bad }))
  await assert.rejects(client.save('../x'), /no longer current/)
})
