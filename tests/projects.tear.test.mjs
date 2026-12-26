import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {initialPlan} from '../workbench/ui/plan.js'
import {targets} from '../workbench/external.mjs'
import {compatible} from '../workbench/projects.mjs'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

const index=gen.int({min:0,max:3})
propTest('studio compatibility follows the exact model, target, overlay and installed inputs',
  {seed:4311,maxRuns:256},
  property(index,index,gen.bool(),gen.int({min:0,max:6}),(i,j,support,change)=>{
    const t=targets[i],plan={...initialPlan(),support}
    const overrides={layer_height:'0.2',initial_layer_print_height:'0.2',sparse_infill_density:'15%',
      enable_support:String(+support),enable_arc_fitting:'0',curr_bed_type:t.bedType}
    const adapter={target:t.id,input:{sha256:'pose'},preset:{sha256:'stock',overrides},
      slicer:{name:t.slicerName,version:t.version,sha256:'engine'},
      settings:{nozzleDiameter:.4,filamentType:'PLA',firstLayerHeight:.2,layerHeight:.2,infillPercent:15,support}}
    const result={adapter,plan,posedSha256:'pose'}
    const matches=target=>compatible(result,target,'engine','stock')
    assert.equal(matches(targets[j]),i===j)
    assert.equal(matches(t),true)
    switch(change) {
      case 0: adapter.slicer.sha256='changed'; break
      case 1: adapter.preset.sha256='changed'; break
      case 2: adapter.settings.nozzleDiameter=.6; break
      case 3: overrides.enable_arc_fitting='1'; break
      case 4: overrides.extra='ignored?'; break
      case 5: result.posedSha256='changed'; break
      case 6: plan.support=!support; break
    }
    assert.equal(matches(t),false)
  }))
