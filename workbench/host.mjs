import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { exportBytes } from './ui/limits.js'
import { session } from './bridge.mjs'

const origin = 'https://kessho.invalid/'
const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'",
  "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  "connect-src 'none'", "object-src 'none'"
].join('; ')

async function resources(studio) {
  const files = new Map()
  function provide(url, body, contentType) {
    files.set(origin + url, { body, contentType, headers: {
      'Content-Security-Policy': policy, 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'
    } })
  }
  async function add(url, path, contentType) {
    provide(url, await readFile(new URL(path, import.meta.url)), contentType)
  }
  await add('', 'ui/index.html', 'text/html; charset=utf-8')
  await add('ui.css', 'ui/ui.css', 'text/css')
  await add('adapters.js','ui/adapters.js','text/javascript')
  await add('frontier-plan.js','ui/frontier-plan.js','text/javascript')
  await add('frontier.js','ui/frontier.js','text/javascript')
  await add('frontier.css','ui/frontier.css','text/css')
  await add('scenario-plan.js','ui/scenario-plan.js','text/javascript')
  await add('scenarios.js','ui/scenarios.js','text/javascript')
  await add('scenarios.css','ui/scenarios.css','text/css')
  await add('insights.js', 'ui/insights.js', 'text/javascript')
  await add('priorities.js', 'ui/priorities.js', 'text/javascript')
  await add('insights.css', 'ui/insights.css', 'text/css')
  await add('colour.js', 'ui/colour.js', 'text/javascript')
  await add('colour.css', 'ui/colour.css', 'text/css')
  await add('review.css', 'ui/review.css', 'text/css')
  for (const name of ['machine-limits','path-review','review-dialog'])
    await add(name+'.js','ui/'+name+'.js','text/javascript')
  await add('inter.woff2', '../.local/render/inter.woff2', 'font/woff2')
  for (const name of ['main', 'limits', 'dom', 'compare', 'path-diff', 'panels', 'replay', 'scene', 'stack', 'projection', 'timeline', 'motion', 'imports'])
    await add(name + '.js', 'ui/' + name + '.js', 'text/javascript')
  if (studio) {
    await add('fit.js','ui/fit.js','text/javascript')
    await add('fit-dialog.js','ui/fit-dialog.js','text/javascript')
    await add('fit.css','ui/fit.css','text/css')
    await add('presets.js','ui/presets.js','text/javascript')
    await add('presets.css','ui/presets.css','text/css')
    await add('workshop.css','ui/workshop.css','text/css')
    await add('mapping.css','ui/mapping.css','text/css')
    await add('fleet.css','ui/fleet.css','text/css')
    for (const module of ['mapping','mapping-dialog','fleet-dialog'])
      await add(module+'.js','ui/'+module+'.js','text/javascript')
    await add('spools.css','ui/spools.css','text/css')
    await add('machine-history.css','ui/machine-history.css','text/css')
    await add('measurements.css','ui/measurements.css','text/css')
    await add('eta.css','ui/eta.css','text/css')
    for (const module of ['eta-model','eta-dialog','eta-rehearsal'])
      await add(module+'.js','ui/'+module+'.js','text/javascript')
    await add('recall.css','ui/recall.css','text/css')
    await add('recall.js','ui/recall.js','text/javascript')
    await add('recall-guidance.js','ui/recall-guidance.js','text/javascript')
    for (const module of ['measurements','measurement-form','measurement-review','attempt-analysis','attempt-photo','attempt-replay'])
      await add(module+'.js','ui/'+module+'.js','text/javascript')
    for (const module of ['stock','spool-forms','spools','machine-history','machine-dialog','machine-attempt'])
      await add(module+'.js','ui/'+module+'.js','text/javascript')
    for (const module of ['devices','device-form','workshop'])
      await add(module+'.js','ui/'+module+'.js','text/javascript')
    await add('projects.css','ui/projects.css','text/css')
    await add('studio.css','ui/studio.css','text/css')
    await add('matrix.css','ui/matrix.css','text/css')
    for (const name of ['studio','design','orientations','study-pose','paint-dialog','projects','revisions','matrix','matrix-dialog','plate','chat','mesh','plan','intent'])
      await add(name+'.js', 'ui/'+name+'.js', 'text/javascript')
  }
  for (const name of ['core', 'module'])
    await add('three.' + name + '.js', 'node_modules/three/build/three.' + name + '.js', 'text/javascript')
  // Never load a local illustration unless its bytes are pinned in the manifest.
  const pins = new Set((await readFile(new URL('../tools/reviewed.sha256', import.meta.url), 'utf8')).split('\n'))
  const studies = []
  for (const name of ['Prepare', 'Inspect', 'Compare', 'Workshop', 'Import', 'Empty', 'Unsupported']) {
    const file = name.toLowerCase() + '.png'
    const path = 'design/kessho/stills/' + file
    const url = new URL('../' + path, import.meta.url)
    let bytes
    try { bytes = await readFile(url) }
    catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
    if (!pins.has(createHash('sha256').update(bytes).digest('hex') + '  ' + path)) continue
    provide('study/' + file, bytes, 'image/png')
    studies.push(name)
  }
  return { files, studies }
}

// Compress only the browser transport. Saving always uses the original native bytes.
const gzip = data => gzipSync(data, { level: 1 }).toString('base64')

function pack({ token, wire, insights }) {
  if (wire.length < 65536) return { token, insights, json: wire.toString('utf8') }
  return { token, insights, gzip: gzip(wire) }
}

export async function openWindow({
  directory = join(homedir(), 'Downloads/Kessho'), headless = false, webgl = true,
  examples = [], initial = null, studio = null,
  viewport = headless ? { width: 1600, height: 1000 } : null
} = {}) {
  const executablePath = process.env.KESSHO_CHROMIUM_EXECUTABLE
  if (executablePath && !isAbsolute(executablePath))
    throw Error('KESSHO_CHROMIUM_EXECUTABLE must be an absolute path.')
  if (studio?.slicers) await (await import('./external.mjs')).checkInstallation()
  const viewer = session(directory,{processDetails:Boolean(studio),withInsights:true})
  const extension=studio && (await import('./studio.mjs')).desktop(studio,directory)
  // The launcher may supply reviewed buffers, never a browser-controlled path.
  const titles = examples.map(({ name, title, bytes, pair }) => {
    if (!Buffer.isBuffer(bytes) || bytes.length > exportBytes || !name || !title)
      throw Error('Invalid local example.')
    return { name, title, pair }
  })
  function checkIds(ids) {
    if (!Array.isArray(ids) || ![1,2].includes(ids.length) ||
        !Array.from(ids).every(i => Number.isInteger(i) && i >= 0 && i < examples.length))
      throw Error('Unknown example.')
  }
  if (initial !== null) {
    checkIds(initial.ids)
    initial = { ids:[...initial.ids], rate:initial.rate ?? '', inspect: Boolean(initial.inspect) }
  }
  const load = async ({ ids, rate = '' }) => {
    checkIds(ids)
    const inputs = ids.map(i => examples[i].bytes.toString('base64'))
    const pending = viewer.analyze({ inputs, rate }, pack)
    const sources = ids.map(i => gzip(examples[i].bytes))
    return { ...await pending, sources }
  }
  // Start native analysis alongside launch, avoiding a second analysis just to set labels.
  let ready = initial && load(initial)
  ready?.catch(() => {}) // handled by the first read, even when launch itself fails
  const [{ files, studies }, example] = await Promise.all([
    resources(extension), readFile(new URL('../engine/testdata/worked.txt', import.meta.url))
  ])
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    headless, chromiumSandbox: true,
    args: [...(webgl ? [] : ['--disable-webgl']), '--disable-background-networking', '--disable-sync', '--no-first-run',
      '--window-size=1600,1000', '--disable-extensions']
  })
  try {
    const context = await browser.newContext({
      viewport, offline: true, colorScheme: 'dark', serviceWorkers: 'block',
      acceptDownloads: false, permissions: []
    })
    const denied = []
    await context.route('**/*', route => {
      const req = route.request()
      const file = files.get(req.url())
      if (file && req.method() === 'GET') return route.fulfill(file)
      denied.push(req.resourceType())
      return route.abort()
    })
    const page = await context.newPage()
    context.on('page', other => { if (other !== page) void other.close() })
    let latest
    const actions = { readPlan: data => viewer.analyze(data, pack), saveReceipt: viewer.save,
      pinStudy: viewer.frontier.pin, pinnedStudies: viewer.frontier.list, unpinStudy: viewer.frontier.remove,
      compareFrontier: viewer.frontier.compare, saveFrontier: viewer.frontier.save, frontierSource: viewer.frontier.source,
      compareScenarios: data => viewer.scenario(data,latest), saveScenario: viewer.saveScenario,
      colourDetails: token => viewer.colour(token),
      saveColourReceipt: token => viewer.colour(token, true),
      workedExample: () => example.toString('base64') }
    if (extension) {
      Object.assign(actions, extension.actions)
      actions.readPlan=async data=>{
        return viewer.analyze(data, result => {
          // A rejected concurrent read cannot detach a still-current transfer.
          latest=null
          if (data.links?.some?.(v=>v!=null)) {
            const { jobs } = result.report
            latest={token:result.token,...extension.linkedEvidence(data.links,jobs.map(j=>j.sha256),jobs,result.wire)}
            return {...pack(result),adapterComparison:latest.adapterComparison,receiptSha256:createHash('sha256').update(result.wire).digest('hex')}
          }
          return pack(result)
        })
      }
      actions.saveReceipt=async token=>{
        const attached=latest?.token===token && latest
        const receipt=await viewer.save(token)
        if (!attached) return receipt
        try { return {...receipt,companion:await extension.companion(receipt,attached.items,attached.adapterComparison)} }
        catch { return {...receipt,missingCompanion:true} }
      }
    }
    if (examples.length) actions.loadExamples = async data => {
      const first = ready
      ready = null
      if (first && (data.rate ?? '') === initial.rate && JSON.stringify(data.ids) === JSON.stringify(initial.ids))
        return first
      if (first) await first
      return load(data)
    }
    for (const [name, fn] of Object.entries(actions)) {
      await page.exposeBinding(name, async ({ frame }, data) => {
        if (frame !== page.mainFrame() || frame.url() !== origin) throw Error('Not a viewer page.')
        return fn(data)
      })
    }
    page.on('close', () => {extension?.actions.cancelAdvice?.();void browser.close()})
    if (extension) browser.on('disconnected',extension.dispose)
    if (extension?.actions.cancelAdvice) browser.on('disconnected',extension.actions.cancelAdvice)
    await page.addInitScript(({ studies, titles, initial, capabilities }) => {
      window.kesshoStudies = studies
      window.kesshoExamples = titles
      window.kesshoInitial = initial
      window.kesshoStudio = capabilities
    }, { studies, titles, initial, capabilities:extension?.config || null })
    await page.goto(origin)
    return { page, browser, denied }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// The demo label is reserved for the exact generated study, not arbitrary STLs.
async function vortexExample() {
  const path = new URL('../build/vortex42/Vortex-42-side.stl', import.meta.url)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (stat.isFile() && stat.size === 300584) {
      const bytes = Buffer.alloc(stat.size)
      await file.read(bytes)
      if (createHash('sha256').update(bytes).digest('hex') ===
          '5824ad3ff8addfb329e4056888832a74ba557e6b93316856f9a75e9d5d8b34c9') return bytes
    }
    throw Error('Vortex 42 differs from the reference. Use Open STL for custom meshes.')
  } finally {
    await file.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const usage='usage: node workbench/host.mjs [--output PRIVATE_DIRECTORY] [--studio [--vortex] [--slicers] [--preset PINNED_PROFILE] [--local-ai]]'
  const options=new Map()
  const args=process.argv.slice(2)
  while (args.length) {
    const opt=args.shift()
    if (options.has(opt)) throw Error(usage)
    if (['--studio', '--local-ai', '--vortex', '--slicers'].includes(opt)) options.set(opt,true)
    else if (['--output','--preset'].includes(opt) && args[0] && !args[0].startsWith('--'))
      options.set(opt,resolve(args.shift()))
    else throw Error(usage)
  }
  if (!options.has('--studio') && (options.has('--preset') || options.has('--slicers') || options.has('--local-ai') || options.has('--vortex'))) throw Error(usage)
  const directory=options.get('--output') || join(homedir(),'Downloads/Kessho')
  const studio = options.has('--studio') ? {
    preset: options.get('--preset'),
    slicers: options.has('--slicers'),
    ai: options.has('--local-ai'),
    example: options.has('--vortex') ? await vortexExample() : undefined
  } : null
  const { browser } = await openWindow({ directory,studio })
  console.log('Local only. Export destination:', directory)
  if (studio && !studio.preset && !studio.slicers) console.log('Preparation and inspection only. Enable --slicers for CC2 and P1S or --preset for Ender-3.')
  process.once('SIGINT', () => void browser.close())
}
