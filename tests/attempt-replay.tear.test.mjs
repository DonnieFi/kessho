import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {sourceRanges} from '../workbench/attempt-replay.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

propTest('predicted ranges cover every source line once and never join across unknown paths or arcs',
  {seed:4461,maxRuns:256},property(gen.int({min:1,max:4800}),gen.int({min:1,max:61}),
    gen.int({min:1,max:17}),(lines,marker,skip)=>{
      const moves=[],layers=[],selections=[],targets=[],waits=[]
      for (let line=1;line<=lines;line++) {
        if (line%marker===0) layers.push({line,id:1})
        if (line%5===1) selections.push({line})
        if (line%7===0) targets.push({line})
        if (line%19===0) waits.push({line})
        moves.push({line,xyz:true,from_nm:line%skip===0?null:{x:line,y:-line},
          to_nm:{x:line+3,y:7},arc:line%13===0?{}:undefined,advance_nm:line%2})
      }
      const summary=sourceRanges({lines,layers,moves,selections,targets,waits})
      assert.ok(summary.length>=1&&summary.length<=1024)
      let last=0,shown=0,requests=0,heating=0,dwells=0
      for (const s of summary) {
        assert.equal(s.first,last+1)
        assert.equal(s.moves,s.last-s.first+1)
        assert.equal(s.resolved+s.uncertain,s.moves)
        last=s.last
        requests+=s.requests
        heating+=s.heating
        dwells+=s.waits
        for (const [line,...segment] of s.path) {
          assert.ok(line>=s.first&&line<=s.last&&line%skip&&line%13)
          assert.deepEqual(segment,[line,-line,line+3,7,line%2])
          shown++
        }
      }
      assert.equal(last,lines)
      assert.ok(shown<=16384)
      assert.equal(requests,selections.length)
      assert.equal(heating,targets.length)
      assert.equal(dwells,waits.length)
    }))
