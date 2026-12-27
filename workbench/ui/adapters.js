// Tested application routes, independent of which tools happen to be installed.
// Blood still qualifies every import from its actual header and declarations.
export const printerNames=Object.freeze({
  cc2:'Elegoo Centauri Carbon 2',p1s:'Bambu Lab P1S',ender3:'Creality Ender-3',
  neptune3:'Elegoo Neptune-3',s5:'Ultimaker S5',s7:'Ultimaker S7'
})

function adapter(id,name,version,imports,headless=[],launcher=null,project=false) {
  return Object.freeze({id,name,version,imports:Object.freeze(imports),headless:Object.freeze(headless),launcher,
    saveGcode:headless.length>0,saveSliced3mf:project,postProcessing:false,upload:false,start:false})
}
export const adapters=Object.freeze([
  adapter('elegoo','ElegooSlicer','1.5.3.5',['cc2'],['cc2'],'--slicers',true),
  adapter('bambu','Bambu Studio','02.09.02.65',['p1s'],['p1s'],'--slicers',true),
  adapter('orca','OrcaSlicer','2.5.4',['cc2','p1s'],['cc2','p1s'],'--slicers',true),
  adapter('prusa','PrusaSlicer','2.9.2',['ender3','neptune3','s7'],['ender3'],'--preset'),
  adapter('cura','CuraEngine','5.0.0',['ender3','s5']),
  adapter('creality','Creality Print',null,[])
])

// An unknown version, an import-only printer, or a device with a similar name
// cannot silently inherit an executable route or its file export options.
export function capabilities(slicer,version,printer) {
  const entry=adapters.find(a=>a.id===slicer&&a.version&&a.version===version)
  const direct=!!entry?.headless.includes(printer)
  return {importGcode:!!entry?.imports.includes(printer),headless:direct,launcher:direct?entry.launcher:null,
    saveGcode:direct&&entry.saveGcode,saveSliced3mf:direct&&entry.saveSliced3mf,
    postProcessing:false,upload:false,start:false}
}
