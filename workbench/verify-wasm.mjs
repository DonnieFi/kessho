// Optional browser experiment. Compare actual downloads, never a UI projection
// or JSON re-encoding. The native executable is only the test oracle.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { maxInput, maxReceipt, towers } from '../experiments/wasm/reader.mjs';

const [pair, extra] = process.argv.slice(2);
if (extra !== undefined) throw Error('Usage: node workbench/verify-wasm.mjs [PAIR]');
const executablePath = process.env.KESSHO_CHROMIUM_EXECUTABLE;
if (executablePath && !isAbsolute(executablePath)) throw Error('Use an absolute path for Chromium.');
using scratch = mkdtempDisposableSync('build/wasm-parity-');
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  headless: true, chromiumSandbox: true,
  args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-extensions'],
});
try {
  const context = await browser.newContext({
    offline: true, serviceWorkers: 'block', permissions: [], acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const url = pathToFileURL('build/kessho-reader.html').href;
  const failures = [];
  let workers = 0, matched = 0;
  context.on('request', request => {
    if (request.url() !== url && !request.url().startsWith('blob:')) failures.push('unexpected request');
  });
  page.on('pageerror', error => failures.push(error.message));
  page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
  page.on('worker', worker => {
    if (!worker.url().startsWith('blob:')) failures.push('unexpected worker');
    workers++;
  });
  await page.goto(url);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  const a = page.locator('#a'), b = page.locator('#b'), save = page.locator('#save');
  const start = page.locator('#start'), cancel = page.locator('#cancel');
  const status = () => page.getByRole('status').innerText();

  async function select(paths, tower = 'profile') {
    await a.setInputFiles(paths[0]);
    await b.setInputFiles(paths[1] || []);
    await page.locator('#tower').selectOption(tower);
    assert.equal(await save.getAttribute('href'), null, 'stale download');
  }

  async function compare(name, paths, tower = 'profile') {
    for (const path of paths) {
      const stat = lstatSync(path);
      assert.ok(stat.isFile() && stat.size <= maxInput, 'Need regular files within the browser limit.');
    }
    const native = spawnSync('build/kessho', ['--json', '--tower', tower, '--', ...paths],
      { timeout: 15000, maxBuffer: maxReceipt });
    assert.ok([0, 1, 2].includes(native.status) && !native.stderr.length, name);
    await select(paths, tower);
    const before = workers;
    await start.click();
    await cancel.waitFor({ state: 'hidden' });
    assert.equal(workers, before + 1, 'one isolated worker per report');
    assert.ok(await save.isVisible(), name + ' · ' + await status());
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    assert.equal(download.suggestedFilename(), 'kessho-receipt.json');
    const bytes = readFileSync(await download.path());
    await download.delete();
    assert.ok(native.stdout.equals(bytes), name + ' · different native and browser JSON bytes');
    const report = JSON.parse(bytes);
    assert.equal(report.jobs.length, paths.length);
    assert.equal(await page.locator('#output article').count(), paths.length * 2 - 1);
    matched++;
    return report;
  }

  function synthetic(...values) {
    return values.map((data, i) => {
      const path = join(scratch.path, 'AB'[i] + '.gcode');
      writeFileSync(path, data, { mode: 0o600 });
      return path;
    });
  }

  const worked = 'engine/testdata/worked.txt';
  await compare('worked', [worked]);
  await compare('replay', [worked, worked]);
  await compare('probe', ['engine/testdata/probe.txt']);
  for (const fixture of JSON.parse(readFileSync('engine/testdata/cases.json'))) {
    await compare(fixture.case, synthetic(fixture.lines.join('\n')));
  }
  const conditional = 'M83\nT0\nSET_CONDITION A=WIPE_TOWER\nG1 E1\nSET_CONDITION_END A=WIPE_TOWER';
  for (const policy of towers) await compare(policy, synthetic(conditional), policy);
  await compare('empty B', [worked, ...synthetic('')]);
  await compare('binary and invalid UTF-8', synthetic(Buffer.from([0]), Buffer.from([0xff])));
  await compare('BOM, CRLF, inert markup', synthetic('\ufeff; </script><img src=x>\r\nT0\r\nM83\r\nG1 E1\r\n'));
  const cura = ';FLAVOR:Marlin\n;Generated with Cura_SteamEngine 5.0.0\n; Ender 3 Custom Start G-code\nM83\n;LAYER:0\nG1 E1';
  const prusa = '; generated by PrusaSlicer 2.9.2\n; printer_model = NEPTUNE3\n; gcode_flavor = marlin\nM83\n;LAYER_CHANGE\nG1 E1';
  const imports = await compare('foreign profiles', synthetic(cura, prusa));
  assert.ok(imports.rules === 'exports/1' && imports.jobs.every(job => job.state !== 'invalid'));
  const p1s = ['; BambuStudio 02.09.02.65', '; printer_model = Bambu Lab P1S',
    '; gcode_flavor = marlin', 'G90', 'G21', 'M83', 'G17', '; CHANGE_LAYER', '; Z_HEIGHT: .2',
    'G1 X1 Y2 Z.2 F600', '; FEATURE: Support', 'G2 X3 Y2 I1 J0 E.2', 'G1 X4 Y3 E.1'].join('\n');
  const arcs = await compare('P1S arc', synthetic(p1s));
  assert.equal(arcs.rules, 'exports/2');
  assert.equal(arcs.jobs[0].advances_known, false);
  assert.match(await page.locator('#output').innerText(), /Derived advance\s+Unknown/);
  await page.setViewportSize({ width: 360, height: 760 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 800 });

  const boundary = (';'.padEnd(255) + '\n').repeat(4095) + 'T0\nM83\nG1 E.1\n;'.padEnd(256);
  assert.equal(boundary.length, maxInput);
  const accepted = await compare('exact limit', synthetic(boundary));
  assert.notEqual(accepted.jobs[0].state, 'invalid');
  for (const i of [0, 1]) {
    const big = synthetic(boundary + '\n');
    await select(i ? [worked, ...big] : big);
    await start.click();
    await cancel.waitFor({ state: 'hidden' });
    assert.ok((await status()).includes('File ' + 'AB'[i] + ' exceeds the 1 MiB'));
    assert.equal(await save.getAttribute('href'), null);
  }

  // Force output overflow using a valid, sub-1 MiB input. Count animation
  // frames while the worker is busy, then interrupt a second run in flight.
  const dense = synthetic('T0\nM83\nG1 X1 Y2 Z.2 F800\n' + 'G1 E1\n'.repeat(150000));
  await select(dense);
  const ticks = await page.evaluate(() => new Promise(resolve => {
    let count = 0;
    document.getElementById('start').click();
    function frame() {
      if (document.getElementById('cancel').hidden) return resolve(count);
      count++;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
  assert.ok(ticks > 0, 'UI did not repaint during dense analysis');
  assert.match(await status(), /Receipt exceeds the 32 MiB/);
  assert.equal(await save.getAttribute('href'), null);
  await page.evaluate(() => new Promise(resolve => {
    document.getElementById('start').click();
    requestAnimationFrame(() => {
      document.getElementById('cancel').click();
      resolve();
    });
  }));
  assert.match(await status(), /Canceled/);
  await compare('after cancellation', [worked]);
  await page.locator('#clear').click();
  assert.ok(await start.isDisabled());
  assert.equal(await save.getAttribute('href'), null);

  if (pair) {
    const paths = ['A', 'B'].map(side => join(resolve(pair), side, 'out/plate_1.gcode'));
    const result = await compare('private CC2 pair', paths);
    assert.ok(result.rules === 'cc2/1' && result.comparison && !result.comparison.same_bytes);
    for (const [i, path] of paths.entries()) {
      const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
      assert.equal(result.jobs[i].sha256, digest);
      assert.notEqual(result.jobs[i].state, 'invalid');
    }
    console.log('Private pair matched · ' + await page.locator('#output > code').innerText());
  }
  assert.deepEqual(failures, []);
  console.log('Offline Chromium ' + browser.version() + ' · ' + matched +
    ' byte-identical downloads · limits, cancellation and repaint passed');
} finally {
  await browser.close();
}
