// Transport only. No G-code parsing or accounting lives in the host.
import { frontierStore } from './frontier.mjs'
import { prepareStudy, studyBinding, verifyStudy } from './scenarios.mjs'
import { adapters, printerNames } from './ui/adapters.js'
import { exportBytes as limit, exportMiB } from './ui/limits.js'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const binary = fileURLToPath(new URL('../build/kessho', import.meta.url))
export const receiptLimit = 256 * 1024 ** 2
// The optional native summary contains at most two bounded issue lists.
// Give it its own budget so the receipt limit and saved bytes stay exact.
const insightLimit = 128 * 1024
const digest = data => createHash('sha256').update(data).digest('hex')

function bytes(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 4 * Math.ceil(limit / 3))
    throw Error(`Choose plain exports up to ${exportMiB} MiB each.`)
  const data = Buffer.from(encoded, 'base64')
  if (data.length > limit || data.toString('base64') !== encoded)
    throw Error('Invalid input transport.')
  return data
}

function native(args, data) {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, {
      encoding: 'buffer', timeout: 30_000, killSignal: 'SIGKILL',
      maxBuffer: args.includes('--scenario') || args.includes('--frontier-stdin') ? insightLimit :
        receiptLimit + (args.includes('--insights-stream') ? insightLimit : 0), env: { LANG: 'C', TZ: 'UTC' }
    }, (error, stdout, stderr) => {
      if (stderr.length || (error && ![1, 2].includes(error.code)))
        reject(Error('Blood analyzer unavailable or over its time/output limit.'))
      else resolve(stdout)
    })
    child.stdin.on('error', () => reject(Error('Analyzer input interrupted.')))
    child.stdin.end(data)
  })
}

export function verify(wire, files) {
  const report = JSON.parse(wire)
  if (report.schema !== 'kessho/1' || !['cc2/1','exports/1','exports/2'].includes(report.rules) ||
      report.jobs.length !== files.length || Boolean(report.comparison) !== (files.length === 2))
    throw Error('Unsupported receipt format.')
  report.jobs.forEach((job, i) => {
    if (job.byte_count !== files[i].length || job.sha256 !== digest(files[i]))
      throw Error('Stale receipt: input identity mismatch.')
  })
  return report
}

// Supplement a verified saved job with native assignment labels. Keep stock
// and demand tied to the original receipt, never a new pricing calculation.
export async function savedColour(file,job) {
  if (job.colour) return job.colour
  const tower=({'explicit-include':'include','explicit-skip':'skip','profile-include':'profile'})[job.tower_basis]??'unknown'
  const wire=await native(['--json','--process-details','--colour-details','--tower',tower,'-'],file)
  const [other]=verify(wire,[file]).jobs
  const basis=j=>JSON.stringify([j.sha256,j.state,j.tower_basis,j.changes_known,j.advances_known,j.selections,
    j.tools.map(t=>[t.id,t.advance_nm,t.debt_known,t.estimated_g])])
  if (basis(job)!==basis(other)) return null
  return other.colour
}

function checkInsights(summary, report) {
  if (summary.schema !== 'kessho.insights/1' || summary.jobs.length !== report.jobs.length ||
      Boolean(summary.comparison) !== Boolean(report.comparison))
    throw Error('Unsupported insight format.')
  if (summary.comparison && (summary.comparison.declared_s !== report.comparison.declared_s ||
      summary.comparison.declared_micro_g !== report.comparison.declared_micro_g))
    throw Error('Insight comparison mismatch.')
  for (const [i,j] of report.jobs.entries()) {
    const side = summary.jobs[i]
    if (side.sha256 !== j.sha256 || side.state !== j.state || side.suppressed !== j.suppressed ||
        (j.state !== 'invalid' && (side.declared_s !== j.declared_s || side.declared_micro_g !== j.declared_micro_g)) ||
        side.findings.length !== j.issues.length || j.issues.some(({line,code,severity},n) => {
          const row = side.findings[n]
          return row.line !== line || row.code !== code || row.severity !== severity
        })) throw Error('Insight identity mismatch.')
  }
  return summary
}

// One exclusive operation and one immutable receipt per window. Browser data
// never supplies filenames, output locations, executable paths or shell text.
export function session(directory,{processDetails=false,withInsights=false}={}) {
  let current, busy = false
  async function analyze({ inputs, tower = 'profile', rate = '', profiles = [] }, project) {
    if (busy) throw Error('Analysis already running.')
    busy = true
    current = undefined
    try {
      if (!Array.isArray(inputs) || ![1, 2].includes(inputs.length) ||
          !['profile', 'unknown', 'include', 'skip'].includes(tower))
        throw Error('Invalid analysis options.')
      const files = inputs.map(bytes)
      const args = ['--json', '--tower', tower]
      if (processDetails) args.push('--process-details')
      if (!Array.isArray(profiles) || (profiles.length && profiles.length !== files.length))
        throw Error('Choose one profile for each input.')
      profiles.forEach((profile,i) => {
        if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
            ![Object.prototype,null].includes(Object.getPrototypeOf(profile)) ||
            Object.keys(profile).some(key => !['slicer','printer'].includes(key)))
          throw Error('Invalid import profile.')
        const {slicer='auto', printer='auto'} = profile
        if (slicer!=='auto'&&!adapters.some(a=>a.id===slicer&&a.imports.length) ||
            printer!=='auto'&&(typeof printer!=='string'||!Object.hasOwn(printerNames,printer)))
          throw Error('Unknown import profile.')
        if (slicer !== 'auto') args.push(i ? '--slicer-b' : '--slicer-a',slicer)
        if (printer !== 'auto') args.push(i ? '--printer-b' : '--printer-a',printer)
      })
      if (rate !== '') {
        if (typeof rate !== 'string' || !/^(?:0|[1-9]\d{0,4})(?:\.\d{1,4})?$/.test(rate))
          throw Error('Use 0–99999 CAD/kg, up to four decimal places.')
        for (const id of [0, 1]) args.push('--price', id + ':CAD:' + rate)
      }
      if (files.length === 2) args.push('--pair-stdin', String(files[0].length))
      else args.push('-')
      const output = await native(withInsights ? ['--insights-stream',...args] : args,
        files.length === 1 ? files[0] : Buffer.concat(files))
      const split = withInsights ? output.indexOf(10) + 1 : 0
      if (withInsights && (!split || split > insightLimit || output.length - split > receiptLimit))
        throw Error('Invalid analysis stream.')
      const wire = output.subarray(split)
      // Only the host supplies a projection. Validate once, then compress
      // the original bytes or derive a summary without parsing a second time.
      const report = verify(wire, files)
      const insights = withInsights ? checkInsights(JSON.parse(output.subarray(0,split)),report) : undefined
      const token = randomUUID()
      const binding=studyBinding(report,{tower,rate,processDetails,profiles})
      const result = project ? project({ token, wire, report, insights }) :
        { token, json: wire.toString('utf8'), ...(withInsights ? { insights } : {}) }
      current = { token, wire, files, args, binding }
      return result
    } finally {
      busy = false
    }
  }

  async function save(token) {
    if (!current || current.token !== token) throw Error('Receipt is no longer current.')
    return writeReceipt(current.wire)
  }

  // Reuse only host-owned bytes and the exact profile, price and tower
  // choices that produced this token. The default receipt stays immutable.
  async function colour(token, saveDetails = false) {
    if (busy) throw Error('Analysis already running.')
    if (!current || current.token !== token) throw Error('Receipt is no longer current.')
    busy = true
    try {
      const { files, args } = current
      const wire = await native(['--colour-details', ...args], files.length === 1 ? files[0] : Buffer.concat(files))
      const { jobs } = verify(wire, files)
      if (!jobs.some(j => j.colour) || jobs.some(j => j.colour && j.colour.schema !== 'kessho-colour/1'))
        throw Error('Material evidence unavailable.')
      if (saveDetails) return await writeReceipt(wire)
      return jobs.map(({ sha256, colour }) => ({ sha256, colour }))
    } finally {
      busy = false
    }
  }

  async function scenario(input,latest) {
    if (busy) throw Error('Analysis already running.')
    const {args,plan,evidence}=prepareStudy(input,current,latest)
    busy=true
    try {
      const {files,binding}=current
      const output=await native([...args,...current.args],Buffer.concat(files))
      const report=verifyStudy(output,binding,plan)
      const record={schema:'kessho.scenario-review/1',receiptSha256:digest(current.wire),evidence,report}
      const wire=Buffer.from(JSON.stringify(record,null,2)+'\n')
      const sha256=digest(wire)
      current.scenario={wire,sha256}
      return {record,sha256}
    } finally {busy=false}
  }
  async function saveScenario(input) {
    if (busy||!current?.scenario||!input||Object.keys(input).length!==2||
        !Object.hasOwn(input,'token')||!Object.hasOwn(input,'sha256')||
        input.token!==current.token||input.sha256!==current.scenario.sha256)
      throw Error('Review this scenario again before saving.')
    return writeReceipt(current.scenario.wire)
  }

  async function writeReceipt(wire) {
    const id = digest(wire)
    const name = 'kessho-' + id.slice(0, 12) + '-' + randomUUID().slice(0, 8) + '.json'
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeFile(join(directory, name), wire, { mode: 0o600, flag: 'wx' })
    return { name, sha256: id }
  }
  const frontier=frontierStore({current:()=>busy?null:current,run:input=>native(['--frontier-stdin'],input),writeReceipt})
  return { analyze, save, colour, scenario, saveScenario, frontier }
}
