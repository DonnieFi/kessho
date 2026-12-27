import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkSizes, maxInput, read, towers } from './reader.mjs';

const resolve = createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT, 'package.json') : import.meta.url).resolve;
const { gen, property } = await import(resolve('@anomaly/tear/pbt'));
const { propTest } = await import(resolve('@anomaly/tear/pbt/node'));
const module = new WebAssembly.Module(readFileSync('build/kessho-reader.wasm'));

test('the module has no imports and its memory cannot exceed 256 MiB', () => {
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const api = WebAssembly.Module.exports(module).filter(e => e.name.startsWith('kessho_'));
  assert.deepEqual(api, [{ name: 'kessho_report', kind: 'function' }]);
  const { memory } = new WebAssembly.Instance(module).exports;
  const pages = memory.buffer.byteLength / 65536;
  assert.ok(pages <= 4096);
  assert.throws(() => memory.grow(4097 - pages), RangeError);
});

test('reject invalid frames before reading or returning any prefix', () => {
  for (const sizes of [[], [1, 2, 3], [-1], [maxInput + 1], [1, maxInput + 1]]) {
    assert.throws(() => checkSizes(sizes));
  }
  assert.throws(() => read(module, [Buffer.alloc(0)], 'bogus'), /policy/);
  const e = new WebAssembly.Instance(module).exports;
  e.__wasm_call_ctors();
  const address = e.blood_alloc(maxInput + 1, 16);
  assert.ok(address);
  assert.equal(e.kessho_report(address, maxInput + 1, 0, 0, 1, 0, 0, 0), -1);
  assert.equal(e.kessho_report(0, 0, address, maxInput + 1, 2, 0, 0, 0), -1);
  assert.equal(e.kessho_report(0, 0, 0, 0, 1, 0, address, 16), -2);
});

// Compare all serialized fields, including raw-byte identities, event lines,
// timing, unresolved tower choices, link eligibility and the terminal LF.
propTest('Wasm and native agree on recovery, tool switches and paired receipts',
  { seed: 4895, maxRuns: 128 },
  property(gen.array(gen.int({ min: -10, max: 10 }), { maxLength: 40 }),
    gen.bool(), gen.bool(), gen.int({ min: 0, max: 3 }), (terms, pair, crlf, policy) => {
      const rows = ['T0', 'G90', 'M83', 'G1 X0 Y0 Z.2 F900', ';LAYER:1', ';TYPE:Outer wall'];
      for (const [i, term] of terms.entries()) {
        if (term === 0) rows.push('G92 E0');
        else if (Math.abs(term) === 10) rows.push('T' + +(term > 0));
        else rows.push('G1 X' + i + ' Y' + term + ' E' + term + '.125');
      }
      const a = Buffer.from(rows.join(crlf ? '\r\n' : '\n'));
      rows.push('SET_CONDITION A=WIPE_TOWER', 'G1 E.75', 'SET_CONDITION_END A=WIPE_TOWER');
      const inputs = pair ? [a, Buffer.from('\ufeff' + rows.join('\n'))] : [a];
      const tower = towers[policy];
      const paths = pair ? ['--pair-stdin', String(a.length)] : ['-'];
      const native = spawnSync('build/kessho', ['--json', '--tower', tower, ...paths],
        { input: Buffer.concat(inputs), timeout: 5000 });
      assert.ok([0, 1].includes(native.status), String(native.error || native.stderr));
      const { receipt } = read(module, inputs, tower);
      assert.ok(native.stdout.equals(receipt), 'complete JSON bytes differ');
    }).example([[10, -3, 0, 4, -10, -1], true, true, 3]));
