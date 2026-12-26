import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const resolve = createRequire(process.env.TEAR_ROOT
  ? join(process.env.TEAR_ROOT, 'package.json') : import.meta.url).resolve;
const { gen, property } = await import(resolve('@anomaly/tear/pbt'));
const { propTest } = await import(resolve('@anomaly/tear/pbt/node'));

// The maximum of signed displacement is an independent statement of the
// recovery invariant. No parsing here: compare random intents to the CLI.
propTest('per-channel peaks survive resets and duplicate selections',
  { seed: 630, maxRuns: 128 },
  property(gen.array(gen.int({ min: -9, max: 9 }), { maxLength: 48 }), moves => {
    const rows = ['T0', 'M83', ';TYPE:Outer wall'];
    const position = [0, 0], peak = [0, 0];
    let changes = 0, tool = 0;
    for (const d of moves) {
      if (d === 0) {
        rows.push('G92 E0');
      } else if (Math.abs(d) === 9) {
        const target = +(d > 0);
        changes += +(target !== tool);
        tool = target;
        rows.push('T' + tool, 'T' + tool);
      } else {
        position[tool] += d;
        peak[tool] = Math.max(position[tool], peak[tool]);
        rows.push('G1 E' + d + ' F600');
      }
    }
    const r = spawnSync('build/kessho', ['--json', '-'], { input: rows.join('\n'), timeout: 3000 });
    assert.ok(r.status === 0 || r.status === 1, String(r.stderr));
    const [job] = JSON.parse(r.stdout).jobs;
    assert.ok(job.advances_known && job.changes_known);
    assert.equal(job.changes, changes);
    assert.equal(job.advance_nm, (peak[0] + peak[1]) * 1e6);
    for (const t of job.tools) {
      assert.equal(t.advance_nm, peak[t.id] * 1e6);
      assert.equal(t.debt_nm, (peak[t.id] - position[t.id]) * 1e6);
    }
  }));
