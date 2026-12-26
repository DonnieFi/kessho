// Linux, opt-in. Save stdout to private storage. Only synthetic input.
import { createHash } from 'node:crypto'
import { cpus, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { openWindow } from './host.mjs'

const now = () => performance.now()
function fixture(layers) {
  const lines = ['; Synthetic visualization only, never print', 'G21','G90','G92 X0 Y0 Z0 E0','M83']
  const loop = []
  for (let s = 1; s <= 64; s++) loop.push([s,0])
  for (let s = 1; s <= 64; s++) loop.push([64,s])
  for (let s = 1; s <= 64; s++) loop.push([64-s,64])
  for (let s = 1; s <= 64; s++) loop.push([0,64-s])
  for (let k = 1; k <= layers; k++) {
    const z = (k/5).toFixed(1)
    lines.push(';Z:' + z,';LAYER:' + k, 'T' + (k%2), ';TYPE:Outer wall')
    for (const [x,y] of loop) lines.push('G1 X' + x + ' Y' + y + ' Z' + z + ' E.04 F1200')
  }
  if (layers === 960) {
    // Cross 8 MiB and put the final source jump beyond line 250,000.
    const final = lines.pop()
    for (let i=0; i<1024; i++) lines.push(';' + 'x'.repeat(2047))
    lines.push(final)
  }
  const buffer = Buffer.from(lines.join('\n'))
  return { lines, sha256: createHash('sha256').update(buffer).digest('hex'),
    file: { buffer, name:'Synthetic.txt', mimeType:'text/plain' } }
}

async function run(layers, webgl) {
  const data = fixture(layers)
  const launch = now()
  const {page, browser, denied} = await openWindow({headless:true, webgl, studio: layers===960 ? {} : null})
  const metrics = { layers, webgl, moves: layers*256, sha256: data.sha256,
    launch_ms: now()-launch, chrome: browser.version(), bytes: data.file.buffer.length }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.setDefaultTimeout(45000)
  try {
    const start = now()
    await page.locator('#import').setInputFiles(data.file)
    await page.locator(webgl ? 'canvas[data-ready=true]' : '.outline').waitFor()
    assert.equal(await page.locator('#rail code').innerText(),data.sha256.slice(0,12))
    if (webgl) {
      const canvas = page.locator('canvas')
      metrics.renderer = await canvas.evaluate(c => {
        const gl = c.getContext('webgl2'), ext = gl.getExtension('WEBGL_debug_renderer_info')
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      })
      metrics.first_view_ms = now() - start
      assert.equal(Number(await canvas.getAttribute('data-paths')), metrics.moves)
      const timing = await canvas.evaluate(async c => {
        const gl = c.getContext('webgl2')
        const samples = []
        const next = () => new Promise(resolve => requestAnimationFrame(() => {
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
          resolve()
        }))
        for (let i=0; i<24; i++) {
          const start = performance.now()
          c.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 ? 'ArrowRight' : 'ArrowLeft', bubbles:true }))
          await next()
          samples.push(performance.now()-start)
        }
        c.addEventListener('pointerdown', () => { c.dataset.atPick = c.dataset.detail }, { once:true })
        c.addEventListener('pointerup', () => { c.dataset.atRelease = c.dataset.detail },
          { once:true, capture:true })
        return { draw_count:+c.dataset.drawn, frames_ms:samples }
      })
      Object.assign(metrics,timing)
      const sorted = [...metrics.frames_ms].sort((a,b) => a-b)
      metrics.median_ms = (sorted[11]+sorted[12])/2
      metrics.p95_ms = sorted[22]
      const flag = await page.locator('.flag').boundingBox()
      assert.ok(flag,'the selected segment must be visible')
      const pick = now()
      await page.mouse.click(flag.x+flag.width/2,flag.y+flag.height/2)
      await page.locator('canvas[data-picked]').waitFor()
      metrics.pick_ms = now()-pick
      metrics.pick_mode = await canvas.getAttribute('data-at-pick')
      assert.equal(metrics.pick_mode, layers > 4 ? 'sampled' : 'full')
      assert.equal(await canvas.getAttribute('data-at-release'), metrics.pick_mode,
        'the pick must use the detail level visible when the pointer went down')
      metrics.line = Number(await canvas.getAttribute('data-picked'))
      const settle = now()
      // Software motion can draw all paths at reduced resolution until idle.
      await page.locator('canvas[data-detail=full][data-motion=false]').waitFor()
      await canvas.evaluate(c => {
        const gl = c.getContext('webgl2')
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
      })
      metrics.restore_ms = now()-settle
      metrics.restore_basis = 'idle-all-paths'
      assert.equal(Number(await canvas.getAttribute('data-drawn')), metrics.moves)
    } else {
      metrics.first_view_ms = now()-start
      const pick = now()
      const first = page.locator('.outline button[data-line]').first()
      metrics.line = Number(await first.getAttribute('data-line'))
      await first.click()
      metrics.pick_ms = now()-pick
    }
    // A self-consistent but wrong source pick must fail as well.
    assert.equal(metrics.line, webgl ? {4:270, 384:49670, 960:124550}[layers] : 10)
    assert.equal(await page.locator('.codebox .chosen').getAttribute('data-line'),String(metrics.line))
    assert.equal(await page.locator('.codebox .chosen code:last-child').textContent(),data.lines[metrics.line-1])
    const jump = now()
    await page.keyboard.press('s')
    const field = page.getByLabel('Source line',{ exact:true })
    await field.fill(String(data.lines.length))
    await field.press('Enter')
    assert.equal(await page.locator('dialog .chosen code:last-child').textContent(),data.lines.at(-1))
    assert.equal(await page.locator('dialog > code').textContent(),data.sha256)
    metrics.source_ms = now()-jump
    assert.deepEqual(denied,[])
    assert.deepEqual(errors,[])
    return metrics
  } finally { await browser.close() }
}

const layers = Number(process.argv[2])
if (![4,384,960].includes(layers)) throw Error('Specify 4, 384 or 960 layers')
const result = await run(layers,process.argv[3] !== 'text')
console.log(JSON.stringify({cpu:cpus()[0].model, system_bytes:totalmem(), node:process.version,...result}))
