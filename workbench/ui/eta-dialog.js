import {box,button,dialog,duration,el,select,span,text} from './dom.js'
import {modelName} from './devices.js'
import {nozzleLabel} from './machine-history.js'
import {phaseNames,protocol} from './eta-model.js'
import {rehearse} from './eta-rehearsal.js'

const action=(name,fn)=>button(name,fn,{class:'secondary'})
const hint=value=>span('hint',value)
const warning=value=>span('caution',value)
const field=(name,node)=>el('label',{},name,node)
const section=(name,...body)=>el('details',{},el('summary',{},name),box('etaStack',...body))
const stat=(label,value)=>box('etaStat',span('',label),text(value))
const valueCard=(name,value,detail)=>box('etaCard',hint(name),el('strong',{},value),detail)
const instant=ms=>new Date(ms).toISOString().replace('T',' ').replace('.000Z','Z')
const signed=n=>(n>0?'+':'')+n+' s'

function method() {
  return section('How the study works',
    hint('Use completed, consented physical observations. Start and finish must share the slicer’s timing boundary. Recorded pauses are subtracted. Incomplete pauses, estimates and unresolved readings are excluded.'),
    hint('The baseline is the original slicer declaration, even on a partial receipt. The study never extrapolates from a partial motion estimate.'),
    hint('Save the slice before printing. Match the printer, firmware, nozzle, accepted calibration, slicer build, target and material. Record a Workshop link and identified spool lots in Project log.'),
    hint('Retries match on the original entry or the same printer and UTC start. Conflicting identity, outcome or consent excludes the group. For withheld jobs the host checks only for a matching attempt.'),
    hint('Reserve the newest quarter by start time, at least '+protocol.test+' jobs. Older entries signed during or after the holdout cannot move the cutoff or affect the fit. Exclude overlapping or disputed timings separately on each side. Never replace a lost holdout job.'),
    hint('Require '+protocol.test+' held-out jobs on '+protocol.testDesigns+' designs and '+protocol.train+' earlier jobs on '+protocol.trainDesigns+' designs. Exclude training jobs sharing a design, pose, toolpath or receipt with any reserved job or the selection.'),
    hint('Use fixed median seconds for preparation, warm-up, calibration and finishing. Scale travel, printing and colour changes by median seconds per declared second. Only phases timed on every training attempt enter the total. Fit remaining active time separately, after subtracting those phases.'),
    hint('Use the slicer estimate outside the training range. At least '+protocol.test+' in-range holdout attempts are required for a study estimate. All results are read-only.'))
}

function score(name,s) {
  return valueCard(name,s.maeS+' s',box('etaStack',
    hint('Mean absolute error · '+s.n+' attempts'),
    stat('Mean bias',signed(s.biasS)),stat('Median error',signed(s.medianS)),
    stat('Middle half',signed(s.q1S)+' to '+signed(s.q3S)),
    stat('Clock bounds',s.lowS+' to '+s.highS+' s')))
}

function performance({performance:p,held,model,phases}) {
  return [
    box('eyebrow','Held-out errors'),
    box('etaPair',score('Original slicer',p.baseline),score('Phase study',p.study)),
    hint('Positive errors mean a longer prediction than observed. Clock bounds show how the entered uncertainty could affect mean absolute error. They are not confidence intervals.'),
    section('Held-out jobs · '+held.length,
      hint(p.covered+' of '+held.length+' within the training range. Both columns use the original time outside that range. Actual times exclude recorded pauses.'),
      ...held.map((job,i)=>box('etaCard',text('Job '+(i+1)+(job.candidateS===null?' · Baseline retained':'')),
        stat('Slicer',duration(job.declaredS)),stat('Study',duration(job.predictedS)),
        stat('Observed active',duration(job.activeS)+' ±'+job.uncertaintyS+' s')))),
    section('Phase estimates',
      hint('The training range is '+duration(model.minS)+' to '+duration(model.maxS)+'. The total uses '+model.interceptS+' fixed seconds plus '+model.ratio.toFixed(4)+' × slicer time, including '+model.remainder.toFixed(4)+' × for remaining active time.'),
      hint('A conditional value applies only where the phase occurs and stays out of the sum. A phase needs '+protocol.phase+' readings. Missing, unresolved and pause-crossing intervals do not count.'),
      hint('Colour changes use the total time in recorded material-change intervals per job. No switch count or printer routine is inferred.'),
      ...phases.map(({key,n,included,perJob,metrics,seconds})=>box('etaCard',
        stat(phaseNames[key],duration(seconds)),
        hint(n+' training · '+(seconds===null?'Unavailable':included?'In total':'Conditional only')+
          ' · '+(perJob?'Fixed':'Scaled by duration')),
        metrics?hint(metrics.n+' held out · Mean absolute error '+metrics.maeS+' s · Middle half '+signed(metrics.q1S)+' to '+signed(metrics.q3S)):
          hint('No held-out score'))))]
}

function audit({split:s,excluded,censored,copies}) {
  return section('Eligibility and exclusions',
    stat('Eligible before split',s.eligible),
    s.lastTrainingEntry!==null?stat('Last training entry',instant(s.lastTrainingEntry)):null,
    s.cutoff!==null?stat('Holdout starts',instant(s.cutoff)):null,
    stat('Overlapping jobs',s.removed.overlap),stat('Late entries',s.removed.late),
    stat('Disputed timings',s.removed.conflict),
    stat('Shared designs or files',s.removed.shared),stat('Inherited copies ignored',copies),
    stat('Aborted · censored',censored.aborted),stat('Failed · censored',censored.failed),
    ...Object.entries(excluded).map(([reason,count])=>stat(reason,count)),
    hint('Counts include local project revisions. Retry counts refer to extra entries. Disputed timings count excluded jobs. Only disagreements signed before the cutoff affect training times. Failed and aborted attempts never supply completion times.'))
}

function report(result,again,selection) {
  const {declaredS,candidateS,reason,split}=result
  const demo=result.source==='rehearsal'
  render(demo?'Synthetic rehearsal':'Local ETA study',
    demo?warning('Invented timings only. No saved observations or printer data used.'):hint(selection),
    hint('Historical replay cannot establish future accuracy. Your original estimate stays unchanged.'),
    box('etaPair',valueCard('Slicer baseline',duration(declaredS)),
      candidateS===null?valueCard('Study',declaredS>0?'Baseline retained':'Unavailable'):valueCard('Phase study',duration(candidateS))),
    reason?warning(reason):null,
    split?box('etaPair',stat('Training',split.train+' jobs · '+split.trainDesigns+' designs'),
      stat('Holdout',split.test+' jobs · '+split.testDesigns+' designs')):null,
    result.performance?performance(result):null,
    split?audit(result):null,method(),action('Back to ETA study',again))
}

function render(title,...content) {
  const node=box('etaStudy',...content)
  const popup=dialog(title,node)
  popup.scrollTop=0
  const heading=popup.querySelector('h2')
  heading.tabIndex=-1
  heading.focus({preventScroll:true})
  return ()=>node.isConnected&&popup.open
}

export function etaDialog({project,choices,back,ready}) {
  const previous=()=>action('Back to ETA study',menu)
  function menu() {
    render('ETA study',
      hint('Compare a saved slicer time with active print times from this computer. Results stay here and never change a receipt.'),
      box('etaCard',text('Local attempts'),
        choices.length?hint('Choose a printer first. Run the study to check signed project records for eligible timings.'):
          hint('Open or save a project revision with a slice to evaluate local attempts.'),
        choices.length?action('Choose printer',choose):null),
      box('etaCard',text('Synthetic rehearsal'),hint('Explore the same calculations with 12 invented print jobs.'),
        action('Try synthetic rehearsal',()=>report(rehearse(),menu))),
      method(),action('Back to projects',back))
  }
  async function choose() {
    const open=render('Local ETA study',hint('Reading Workshop printers…'),previous())
    let items
    try {
      const list=await window.listDevices()
      items=list.items.filter(item=>!item.damaged)
    } catch {items=[]}
    if (!open()) return
    if (!items.length) return render('Local ETA study',warning('No verified printer record available. Check Workshop or save a printer there.'),previous())
    const slice=select('Study slice','0',choices.map((r,i)=>[String(i),r.name+' · '+r.sha256.slice(0,10)]),refresh)
    const device=select('Study printer',items[0].id,items.map(({id,latest})=>[id,latest.value.name+' · '+id.slice(0,8)]),refresh)
    const support=select('Firmware timing support','unknown',[['unknown','Unverified'],['unsupported','Unsupported'],
      ['verified','I verified the timing boundaries']],()=>{})
    const context=box('etaCard')
    function refresh() {
      support.value='unknown'
      const {latest:{value,sequence}}=items.find(item=>item.id===device.value)
      context.replaceChildren(text(modelName(value)+' · Revision #'+sequence),
        stat('Firmware',value.firmware??'Unknown'),stat('Nozzle',nozzleLabel(value)),
        stat('Calibration reference',value.calibration??'Unknown'),
        stat('Slicer baseline',duration(choices[slice.value].facts?.declaredSeconds)))
    }
    async function calculate(event) {
      if (!event.isTrusted) return
      const {sha256,receiptSha256,number}=choices[slice.value]
      const {latest}=items.find(item=>item.id===device.value)
      const payload={project,sha256,receiptSha256,number,device:device.value,revision:latest.revision,support:support.value}
      const label=slice.selectedOptions[0].text+' · '+device.selectedOptions[0].text+' · Revision #'+latest.sequence
      const active=render('Local ETA study',hint('Checking saved evidence…'))
      try {
        await ready
        if (!active()) return
        const result=await window.evaluateTiming(payload)
        if (active()) report(result,menu,label)
      } catch {
        if (active()) render('Local ETA study',warning('Could not verify the selected revision. Reopen the saved project to try again.'),previous())
      }
    }
    refresh()
    render('Local ETA study',field('Saved slice',slice),field('Workshop printer',device),context,
      field('Firmware timing support',support),
      hint('Choose verified only if you checked how this firmware counts phases and pauses against the slicer. This applies to this study only. Studio does not connect to a printer.'),
      hint('Unverified or unsupported timing keeps the slicer baseline. When verified, Studio scans local project records and uses only consented observations.'),
      button('Run local study',calculate,{class:'primary'}),previous())
  }
  menu()
}
