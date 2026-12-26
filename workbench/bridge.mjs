// Transport only. No G-code parsing or accounting lives in the host.
import { exportBytes as limit, exportMiB } from './ui/limits.js'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const binary = fileURLToPath(new URL('../build/kessho', import.meta.url))
export const receiptLimit = 256 * 1024 ** 2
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
      maxBuffer: receiptLimit, env: { LANG: 'C', TZ: 'UTC' }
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

// One exclusive operation and one immutable receipt per window. Browser data
// never supplies filenames, output locations, executable paths or shell text.
export function session(directory,{processDetails=false}={}) {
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
        if (!['auto','elegoo','cura','prusa','orca','bambu'].includes(slicer) ||
            !['auto','cc2','p1s','ender3','neptune3','s5','s7'].includes(printer))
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
      const wire = await native(args, files.length === 1 ? files[0] : Buffer.concat(files))
      // Only the host supplies a projection. Validate once, then compress
      // the original bytes or derive a summary without parsing a second time.
      const report = verify(wire, files)
      const token = randomUUID()
      const result = project ? project({ token, wire, report }) : { token, json: wire.toString('utf8') }
      current = { token, wire }
      return result
    } finally {
      busy = false
    }
  }

  async function save(token) {
    if (!current || current.token !== token) throw Error('Receipt is no longer current.')
    const { wire } = current
    const id = digest(wire)
    const name = 'kessho-' + id.slice(0, 12) + '-' + randomUUID().slice(0, 8) + '.json'
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeFile(join(directory, name), wire, { mode: 0o600, flag: 'wx' })
    return { name, sha256: id }
  }
  return { analyze, save }
}
