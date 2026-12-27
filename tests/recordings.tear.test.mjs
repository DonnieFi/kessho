import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import test from 'node:test'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))
const isolated={timeout:8000,encoding:'utf8',env:{HOME:'/missing',PATH:'/missing',LANG:'C'}}

test('CANVAS packet contracts, denial cases and offline examples',()=>{
  const p=spawnSync('/usr/bin/python3',['-ISB','tests/recordings.py'],isolated)
  assert.equal(p.status,0,String(p.error||p.stderr))
})

const unknown=reason=>({state:'unknown',reason})
const op=gen.int({min:0,max:5})
propTest('CANVAS replay never carries a reading across sessions, expiry or loss',
  {seed:80107,maxRuns:72},property(gen.array(op,{minLength:1,maxLength:28}),
    gen.int({min:0,max:16}),gen.int({min:0,max:35000}),gen.bool(),(words,mask,delay,reverse)=>{
      const events=[]
      let session=0,t=0,connected=false,canvas,job,missing='unavailable'
      const event=kind=>({kind,device:7,session,at_ms:t+=1500})
      const open=()=>{
        session++
        events.push({...event('session'),model:'cc2',firmware:'01.03.02.51'})
        connected=true
        canvas=job=null
        missing=session===1?'missing':'reconnected'
      }
      for(const action of words) {
        if(!connected||action===0) open()
        if(action===1) {
          events.push(event('unavailable'))
          connected=false
          canvas=job=null
          missing='unavailable'
        }
        if(action===2||action===3) {
          const row=event('canvas'),sample=t-700
          const tray_list=[0,1,2,3].map(tray_id=>({tray_id,status:(mask>>tray_id)&1}))
          const active=action===3?tray_list.findIndex(x=>x.status===1):-1
          const trays=tray_list.map(x=>x.status?'loaded':'unknown')
          if(reverse) tray_list.reverse()
          events.push({...row,sample_ms:sample,reply:{error_code:0,canvas_info:{
            active_canvas_id:0,active_tray_id:active,canvas_list:[{tray_list}]}}})
          canvas={sample,values:{trays,selection:active===-1?'none':'reported',
            active_tray_id:active===-1?null:active}}
        }
        if(action===4||action===5) {
          const row=event('job'),sample=t-200,idle=action===4
          const current_layer=idle?0:mask,print_duration=idle?0:t/1500,remaining_time_sec=idle?0:80
          events.push({...row,sample_ms:sample,reply:{error_code:0,machine_status:{status:idle?1:null},
            print_status:{current_layer,print_duration,remaining_time_sec}}})
          job={sample,values:{machine:idle?'idle':'unknown',current_layer,
            reported_elapsed_s:print_duration,estimated_remaining_s:remaining_time_sec}}
        }
      }
      const as_of_ms=t+delay
      const input=JSON.stringify({schema:'kessho.cc2-recording/1',source:'synthetic',device:7,as_of_ms,events})
      const p=spawnSync('tools/replay-canvas',['--stdin'],{...isolated,input})
      assert.equal(p.status,0,String(p.error||p.stderr))
      assert.equal(p.stderr,'')
      assert.ok(Buffer.byteLength(p.stdout)<512)
      function expected(last) {
        if(!last) return unknown(missing)
        const age_ms=as_of_ms-last.sample
        return age_ms<30000?{state:'reported',age_ms,...last.values}:unknown('stale')
      }
      const trays=expected(canvas),progress=expected(job)
      const n=[trays,progress].filter(x=>x.state==='reported').length
      assert.deepEqual(JSON.parse(p.stdout),{schema:'kessho.cc2-status/1',source:'synthetic',
        mode:'offline-replay',verified:false,current:'unknown',state:['unknown','partial','reported'][n],
        canvas:trays,job:progress})
    }).example([[3,5,0,2],5,0,true]).example([[2,4],11,29799,true])
      .example([[3,5,1],2,0,false]).example([[5,3],0,29300,false]))
