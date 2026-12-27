// The private launcher exercises the same offline window and host bindings as Studio.
// The probe uses a temporary output directory and never saves or starts a slicer.
import {readFile} from 'node:fs/promises'
import {openWindow} from './host.mjs'

const [mode,directory,...flags]=process.argv.slice(2)
const probe=mode==='probe'
if (!directory || !['probe','launch'].includes(mode)) throw Error('Use tools/desktop or the installed launcher.')
const step=flags.includes('--step')?flags[flags.indexOf('--step')+1]:undefined
const studio=flags.includes('--inspector')?null:{slicers:flags.includes('--slicers'),step}
let browser
try {
  const opened=await openWindow({directory,headless:probe,webgl:!flags.includes('--no-webgl'),studio})
  browser=opened.browser
  const {page,denied}=opened
  const ready=page.getByRole('button',{name:studio?'Local projects':'Choose exports',exact:true})
  await ready.first().waitFor({timeout:12000})
  if ((await page.pageErrors()).length || denied.length) throw Error('Viewer startup failed.')
  if (!probe) {
    console.log('Offline window open. Project and export folder',directory)
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>void browser.close())
  } else {
    const trace=await readFile(new URL('../engine/testdata/worked.txt',import.meta.url))
    await page.locator('#import').setInputFiles({name:'worked.txt',mimeType:'text/plain',buffer:trace})
    await page.locator('#save:enabled').waitFor({timeout:12000})
    await page.locator('#stage canvas, .outline button[data-line]').first().waitFor({timeout:12000})
    const fallback=await page.locator('.outline button[data-line]').count()>0
    const font=await page.evaluate(async()=> (await document.fonts.load('14px Inter')).length>0)
    if (!font || (await page.pageErrors()).length || denied.length) throw Error('Viewer resources failed.')
    console.log('Ready · Chromium '+browser.version()+' · sandbox enabled · Inter loaded · '+
      (fallback?'WebGL 2 unavailable. Use the keyboard path list and source lines.':'WebGL 2 available.'))
  }
} catch (error) {
  const detail=String(error.message)
  if (browser) console.error('The offline viewer did not finish loading. Check the native build, Inter and installed viewer modules.')
  else if (/Socket path too long/i.test(detail))
    console.error('Chromium socket path too long. Choose a shorter private TMPDIR and try again.')
  else if (/sandbox|namespace|zygote|operation not permitted/i.test(detail))
    console.error('Chromium sandbox unavailable. Use a browser and host that permit sandboxed launches by a regular user.')
  else console.error('Cannot start sandboxed Chromium. Check shared libraries and KESSHO_CHROMIUM_EXECUTABLE. Opening a visible window also requires a display.')
  process.exitCode=1
} finally {
  if (probe || process.exitCode) await browser?.close()
}
