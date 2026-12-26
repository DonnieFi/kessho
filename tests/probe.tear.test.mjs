import { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const resolve = createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT, 'package.json') : import.meta.url).resolve;
const { gen, property } = await import(resolve('@anomaly/tear/pbt'));
const { propTest } = await import(resolve('@anomaly/tear/pbt/node'));
const tmp = mkdtempDisposableSync(join(tmpdir(), 'kessho-'));
after(() => tmp.remove());
const fixture = join(tmp.path, 'fragment.txt');

propTest('probe preserves selection order and ignores comment text', { seed: 23, maxRuns: 64 },
  property(gen.array(gen.int({ min: 0, max: 3 }), { maxLength: 24 }), tools => {
    const rows = tools.map(t => '; T2\r\n T' + t + '; T0\r\nG1 X1');
    writeFileSync(fixture, rows.join('\r\n'));
    const json = execFileSync('build/probe', [fixture], { timeout: 3000 });
    assert.deepEqual(JSON.parse(json), {
      schema: 'kessho.probe/1',
      selections: tools.map((tool, i) => ({ line: i * 3 + 2, tool })),
      linear_records: tools.length, unsupported: [],
    });
  }));
