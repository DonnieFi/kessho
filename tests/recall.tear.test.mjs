import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {evidenceRow,recallFindings,redactedGuidance} from '../workbench/recall-evidence.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

// Invented setup. No physical measurements, profile or owner data.
const scenario={model:'cc2',nozzleMm:.4,material:'PLA',sourceSha256:'source',posedSha256:'posed',
  sha256:'slice',receiptSha256:'receipt',transferSha256:'transfer',nativeSha256:'profile',edition:null}
const device={id:'fixture',revision:'current',calibration:'accepted'}
const machine={...device,model:'cc2',nozzleMm:.4,firmware:'PrivateFirmware',run:{revision:'accepted'}}
const spool={id:'roll',revision:'current',lot:'PrivateLot',material:'PLA'}
const query={machine,spool,scenario,material:'PLA'}
const dimension=(observedUm,uncertaintyUm)=>({source:'manual',method:'PrivateMethod',feature:'PrivateFeature',
  resolutionUm:1,targetUm:10000,observedUm,uncertaintyUm})
function attempt(kind,dimensions) {
  return {workshop:machine,note:'PrivateNote',outcome:'Completed',measurement:{id:'PrivateID',kind,
    scenario:{...scenario},device:{...device},coverage:'matched',dimensions,hypothesis:'PrivateTheory',
    spools:[{ref:{id:spool.id,revision:spool.revision},lot:spool.lot,material:spool.material}]}}
}

propTest('geometry, printer, calibration, spool, lot and receipt gates cannot compensate for one another',
  {seed:40701,maxRuns:300},property(gen.int({min:0,max:4095}),flags=>{
    const a=attempt(flags&1?'synthetic':'physical',[dimension(10100,5)])
    const {scenario:s,device:d,spools:[supply]}=a.measurement
    if (flags&2) s.sourceSha256='other'
    if (flags&4) s.posedSha256='other'
    if (flags&8) s.receiptSha256='other'
    if (flags&16) s.transferSha256='other'
    if (flags&32) d.id='same name'
    if (flags&64) d.revision='same nozzle size'
    if (flags&128) d.calibration=null
    if (flags&256) supply.lot=null
    if (flags&512) supply.ref.revision='older'
    if (flags&1024) supply.material='PETG'
    if (flags&2048) s.nativeSha256=null
    const before=structuredClone(a)
    const result=recallFindings([evidenceRow(a,query,{number:1})])
    assert.equal(result.state,flags?'abstain':'review')
    assert.equal(result.findings.length,flags?0:1)
    assert.deepEqual(a,before)
  }).example([0]).example([1]).example([2]).example([4]).example([8]).example([16]).example([32])
    .example([64]).example([128]).example([256]).example([512]).example([1024]).example([2048]))

const value=gen.int({min:9000,max:11000}),error=gen.int({min:1,max:400})
propTest('fit intervals include boundaries and citations follow only physical evidence through reordering and redaction',
  {seed:40702,maxRuns:350},property(value,error,value,error,(a,u,b,v)=>{
    const row=(number,kind,x,e)=>evidenceRow(attempt(kind,[dimension(x,e)]),query,{number})
    const items=[row(3,'physical',a,u),row(2,'synthetic',11000,1),row(1,'physical',b,v)]
    const report=recallFindings(items)
    const expected=Math.abs(a-b)>u+v?'conflict':a-u>10000&&b-v>10000?'above':
      a+u<10000&&b+v<10000?'below':'uncertain'
    assert.equal(report.findings[0].type,expected)
    assert.deepEqual(report.findings[0].citations,[1,3])
    assert.deepEqual(recallFindings(items.toReversed()),report)
    const redacted=redactedGuidance(report)
    assert.doesNotMatch(JSON.stringify(redacted),/Private/)
    assert.deepEqual(redacted.findings[0].citations,[1,3])
    assert.equal(redacted.attempts.find(r=>r.number===2).readings.length,0)
  }).example([9999,1,10001,1]).example([9998,1,10001,1]).example([10009,1,10010,2]))

propTest('calibration, entry dates, known diameter and identifiers independently gate fit advice regardless of ETA opt-in',
  {seed:40703,maxRuns:256},property(gen.int({min:0,max:127}),gen.int({min:0,max:4}),gen.bool(),(flags,index,consent)=>{
    const unknown=['N/A','unknown','UNVERIFIED','unsupported','?'][index]
    const a=structuredClone(attempt('physical',[dimension(10100,5)]))
    const q=structuredClone(query)
    const m=a.measurement
    m.consent=consent
    m.recordedAt='2025-01-03T12:00:00Z'
    q.asOf=Date.parse(m.recordedAt)-(flags&32?1:0)
    q.machine.run.at='2025-01-02T12:00:00Z'
    q.machine.run.event={day:flags&64?'2025-01-04':'2025-01-02'}
    m.clock={started:flags&1?'2025-01-02T11:59:59Z':q.machine.run.at,
      finished:flags&2?'2025-01-03T12:00:01Z':m.recordedAt}
    q.diameterMm=1.75
    q.spool.diameterMm=flags&4?2.85:1.75
    if (flags&8) q.machine.firmware=a.workshop.firmware=unknown
    if (flags&16) q.spool.lot=m.spools[0].lot=unknown
    const result=recallFindings([evidenceRow(a,q,{number:1})])
    assert.equal(result.state,flags?'abstain':'review')
    assert.equal(result.findings.length,flags?0:1)
    assert.doesNotMatch(JSON.stringify(redactedGuidance(result)),/Private|2025|consent|started|finished/)
  }).example([0,0,false]).example([0,1,true]).example([1,2,false]).example([2,3,true])
    .example([4,4,true]).example([8,0,false]).example([16,0,false]).example([32,1,true]).example([64,2,false]))
