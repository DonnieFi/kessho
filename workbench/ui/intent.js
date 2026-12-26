// Fast offline commands. Other questions can use a local model. No filenames,
// slicer arguments, code or printer commands cross this boundary.
const number = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))'
const units = '(?:\\s*(?:°|degrees?|deg))?'
const turn = /^(?:rotate|spin|turn|tilt|roll|flip)\s+(?:(?:it|this|the (?:model|part|object))\s+)?/
export function request(input, nested=false) {
  if (typeof input !== 'string' || !input.trim() || input.length>600) return {text:'Use a question of 1–600 characters.'}
  let q = input.trim().toLowerCase().replace(/[.?!]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:(?:could|would|can) you |please )+/,'').replace(/ please$/,'')
  if (/\b(?:g-?code|terminal|shell|sudo|upload|execute|download|firmware|credentials?|password|token|start (?:a |the )?print|print (?:it|this)|connect|dispatch|send to|run command|flash|heat (?:the )?(?:nozzle|bed))\b|(?:^|\s)[gm]\d{1,4}\b|https?:\/\//i.test(q))
    return {text:'I can explain the model and preview edits. I can’t run commands, send files or operate a printer.'}
  // A conditional is not a measurement of the live model. Resolve a single
  // literal change against the current plan, without creating an Apply action.
  const conditional=q.match(/(?:^|\s)(?:if|after|when|assuming|once)\s+(?:(?:i|we|you)\s+)?(.+)$/)
  if (!nested && conditional && !/\b(?:what if any|if any)\b/.test(q)) {
    const edit=request(conditional[1].replace(/^it(?:'s| is) (?:laid|placed) flat$/,'lay flat'),true)
    if (edit.action) return {hypothetical:edit.action}
    return {text:'That would be a different plan. Ask “What if I lay it flat?” or give an axis and degrees. Time and material estimates require a matching slice.'}
  }
  if (/^(?:which|what) (?:slicer|printer|profile) (?:am i using|are we using|is (?:selected|active)|did (?:we|i) use)$/.test(q))
    return {topic:'setup'}
  // Comparisons read both current receipts locally. A single active
  // slice is never enough to answer a question about the difference.
  if (/\b(?:compare|comparison|compared|vs|versus|both (?:slices|slicers|plans|estimates)|a (?:and|or) b|b (?:and|or) a|[ab] faster|what (?:changed|differs)|what(?:['’]s| is) the difference)\b/.test(q) ||
      /\b(?:which|what)(?: (?:one|slicer|plan|slice))? (?:is|was|takes|uses|will|prints?|needs?|has)\b.*\b(?:faster|quicker|slower|shorter|longer|less|more|fewest|least|lightest|fastest|slowest|fewer)\b/.test(q) ||
      /\b(?:slicers?|slices|plans|estimates)\b.*\b(?:difference|differ|different|faster|slower|cheaper|less|more)\b/.test(q))
    return {topic:'compare'}
  if (/^(?:what|how|show|tell|which)\b/.test(q) && /\b(?:dimensions?|size|big|wide|large|deep|tall|volume|build area|envelope)\b/.test(q) &&
    /\b(?:bed|build plate|plate|workspace|printer|build volume|build area|envelope)\b/.test(q)) return {topic:'envelope'}
  if (/\b(?:layer height|layer thickness)\b/.test(q) && /\b(?:current|using|configured|set to|our|my)\b/.test(q) &&
    !/\b(?:why|recommend|change|set my|should|switch)\b/.test(q)) return {topic:'setup'}
  if (/^(?:undo|undo (?:that|last change)|go back)$/.test(q)) return {undo:true}
  if (/^(?:reset|reset (?:the )?(?:pose|orientation|rotation|model|part)|restore (?:the )?original(?: pose)?|start over)$/.test(q))
    return {action:{op:'reset_pose'}}
  if (/^(?:lay|place|set|put|make|orient|turn|rotate|stand) (?:it|this|that|(?:the |this )?(?:part|model|impeller|object)) (?:flat|flat on (?:the )?(?:plate|bed)|on (?:its |the )?(?:flat side|base|back)|as low as possible)$|^(?:lay flat|flat|lowest pose|auto[- ]?orient|flatten (?:it|this))$/.test(q))
    return {action:{op:'lay_flat'}}
  if (/^(?:change|adjust|try|switch) (?:the |its |this )?(?:orientation|pose)$/.test(q) || q==='rotate')
    return {choose:true}
  if (turn.test(q)) {
    q=q.replace(turn,'').replace(/(?:the |its )?([xyz])[- ]axis\b/g,'$1').replace(/^(?:on |about |around )/,'')
    let m=q.match(new RegExp('^([xyz]) (?:by )?'+number+units+'$'))
    if (m) return {action:{op:'rotate',axis:m[1].toUpperCase(),degrees:Number(m[2])}}
    m=q.match(new RegExp('^(?:by )?'+number+units+' (?:(?:about|around|on|along|over|in) )?([xyz])$'))
    if (m) return {action:{op:'rotate',axis:m[2].toUpperCase(),degrees:Number(m[1])}}
    if (/^(?:it|this|[xyz]|\d+(?:°| degrees?)?)$/.test(q)) return {choose:true}
  }
  let m=q.match(new RegExp('^(?:set |change |adjust )?(scale|infill)(?: it| the model)? (?:to )?'+number+'\\s*%$'))
  if (m) return {action:{op:m[1],percent:Number(m[2])}}
  m=q.match(new RegExp('^(?:set |change |use )?(?:layer height |layers? )?(?:to )?'+number+'\\s*mm(?: layers?| layer height)?$'))
  if (m) return {action:{op:'layer',mm:Number(m[1])}}
  if (/^(?:turn |set )?supports? (?:on|off)$|^(?:enable|disable|add|remove|turn on|turn off) supports?$/.test(q))
    return {action:{op:'supports',enabled:!/\b(off|remove|disable)\b/.test(q)}}
  if (/^(?:slice|reslice|re-slice)(?: it| this| the (?:part|model|plate))?$/.test(q))
    return {text:'Use Slice plate to run the local slicer and open Inspect. It never starts a print.'}
  // “Without changing its size” constrains an edit; it is not a request
  // for the current dimensions. Keep the whole question for the advisor.
  if (/\b(?:how (?:tall|big|wide|large|high|long is (?:it|this)|thick)|dimensions?|size|bounding box|measurements?)\b/.test(q) &&
      !/\b(why|chang(?:e|ing)|recommend|could|should|improve|reduce|shorter|lower|rotate|turn|orient|flat|make|scale|resiz(?:e|ing))\b/.test(q))
    return {topic:'size'}
  if (/\b(?:will|does|would|can)\b.*\bfit\b|^fit$/.test(q)) return {topic:'fit'}
  if (/^(?:(?:show|what is|how much|what's) )?(?:the )?(?:(?:bed|base|plate) (?:area|contact|footprint)|contact area)(?: area)?$/.test(q)) return {topic:'base'}
  if (/\b(?:how many layers|print time|slice time|how long (?:would|will|does|to)|how much (?:filament|material|plastic)|time estimate|how heavy|weight|slice results?)\b/.test(q) && !/\b(why|reduce|less|change)\b/.test(q)) return {topic:'slice'}
  if (/^(?:(?:show|show me|what are|what is) )?(?:(?:my|the|current|print) )*(?:settings|profile|setup|layer height|nozzle|infill|slicer|printer)$/.test(q)) return {topic:'setup'}
  if (q==='help' || q==='what can you do') return {topic:'help'}
  return {model:true}
}
