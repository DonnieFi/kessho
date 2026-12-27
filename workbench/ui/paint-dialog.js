import {$,el,box,button,dialog,mono,row,span,text} from './dom.js'

export const paintName=h=>h?(h.swap?'Swapped · ':'Painted · '):''

export function paintDialog(h,{confirm,change,entry}={}) {
  const {rotation,scale,layer,infill,support}=h.plan
  const lines=h.parts.map((part,i)=>{
    const dot=span('paintSwatch')
    dot.style.backgroundColor=part.assigned
    return box('paintVolume',dot,
      box('stack',text('Volume '+(i+1)+' · source '+part.source),
        mono(part.triangles+' triangles · '+part.colour)),
      box('stack',text('T'+part.logical+' · PLA'),mono(part.assigned)))
  })
  const setup=box('paintHandoff',
    box('between',text('ElegooSlicer 1.5.3.5 · CC2'),mono('Revision '+h.revision.slice(0,10))),
    row('Placed dimensions',h.boundsMm.join(' × ')+' mm'),
    row('Rotation XYZ',rotation.join(' / ')+'° · '+scale+'×'),
    row('Process',layer+' mm · '+infill+'% infill · supports '+(support?'on':'off')),
    span('hint','0.4 mm nozzle · textured PEI · centred at 128, 128 mm · tower at 178, 185 mm'),
    box('eyebrow',h.swap?'Swapped assignments':'Original assignments'),...lines,
    span('hint','Colour on the left is the original display paint. The right shows the selected logical tool and colour.'),
    box('designLoss',text('What changes'),el('p',{},h.loss)),
    el('details',{},el('summary',{},'Revision and file identities'),
      ...[['Revision',h.revision],['Original 3MF',h.originalSha256],['Inspection scene',h.sceneSha256],
        ['Converted mesh',h.sourceSha256],['Posed mesh',h.posedSha256],
        ...(entry?[['Sliced project',entry.projectSha256],['G-code',entry.sha256],['Receipt',entry.receiptSha256]]:[])]
        .map(([key,value])=>box('revisionHash',text(key),mono(value)))),
    entry?span('hint',entry.archived?'Saved evidence · read only':'Save a project revision to keep this result and its native project.'):null)
  const close=()=>$('dialog').close()
  dialog(entry?'Painted handoff':'Review two colours',setup,confirm?box('paintActions',
    button('Cancel handoff',close,{class:'secondary'},'Cancel'),
    button(h.swap?'Restore assignments':'Swap assignments',()=>{close();change()},{class:'secondary'}),
    button('Slice two colours',()=>{close();confirm()},{class:'primary'})):
    button('Done',close,{class:'primary'}))
}
