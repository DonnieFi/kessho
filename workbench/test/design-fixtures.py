"""Generate tiny original design documents in memory. No external model files."""
import io
import os
from pathlib import Path
import re
import sys
import tempfile
import zipfile


def step():
    dest = os.dup(1)
    os.dup2(os.open(os.devnull, os.O_WRONLY), 1)
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / '.local/step'))
    from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
    from OCP.gp import gp_Trsf, gp_Vec
    from OCP.Quantity import Quantity_Color, Quantity_TOC_RGB
    from OCP.STEPCAFControl import STEPCAFControl_Writer
    from OCP.TCollection import TCollection_ExtendedString as WithText
    from OCP.TDataStd import TDataStd_Name
    from OCP.TDocStd import TDocStd_Document
    from OCP.TopLoc import TopLoc_Location
    from OCP.XCAFDoc import XCAFDoc_DocumentTool, XCAFDoc_ColorGen
    doc = TDocStd_Document(WithText('BinXCAF'))
    tool = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    colors = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    group = tool.NewShape()
    TDataStd_Name.Set_s(group, WithText('Stepped pair'))
    for name, solid, rgb, offsets in [
        ('Foot', BRepPrimAPI_MakeBox(10., 12., 4.), (1., 0., 0.), [(0, 0, 0), (20, 0, 0)]),
        ('Pin', BRepPrimAPI_MakeCylinder(3., 8.), (0., 0., 1.), [(5, 6, 4)]),
    ]:
        label = tool.AddShape(solid.Shape(), False)
        TDataStd_Name.Set_s(label, WithText(name))
        colors.SetColor(label, Quantity_Color(*rgb, Quantity_TOC_RGB), XCAFDoc_ColorGen)
        for shift in offsets:
            trsf = gp_Trsf()
            trsf.SetTranslation(gp_Vec(*shift))
            tool.AddComponent(group, label, TopLoc_Location(trsf))
    tool.UpdateAssemblies()
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'fixture.step'
        writer = STEPCAFControl_Writer()
        assert writer.Transfer(doc)
        writer.Write(str(path))
        with os.fdopen(dest, 'wb') as output:
            output.write(path.read_bytes())


def package(case):
    core = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'
    prod = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06'
    mat = 'http://schemas.microsoft.com/3dmanufacturing/material/2015/02'
    rel = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'
    rels = 'http://schemas.openxmlformats.org/package/2006/relationships'
    content = 'http://schemas.openxmlformats.org/package/2006/content-types'
    def relationships(path):
        return (f'<Relationships xmlns="{rels}"><Relationship Id="m" '
                f'Type="{rel}" Target="{path}"/></Relationships>')
    serial = 0
    def uuid(match):
        nonlocal serial
        serial += 1
        return match.group(0) + f' p:UUID="10000000-0000-4000-8000-{serial:012x}"'

    def xml(resources, build=''):
        raw = (f'<model xmlns="{core}" xmlns:p="{prod}" xmlns:m="{mat}" '
                'unit="centimeter" requiredextensions="p m"><resources>' +
                resources + '</resources><build>' + build + '</build></model>')
        return re.sub(r'<(object|component|item|build)\b', uuid, raw)
    pts = ((0, 0, 0), (1, 0, 0), (0, 2, 0), (0, 0, 1))
    faces = ((0, 2, 1), (1, 2, 3), (0, 3, 2), (0, 1, 3))
    vertices = ''.join(f'<vertex x="{x}" y="{y}" z="{z}"/>' for x, y, z in pts)
    triangles = ''.join(f'<triangle v1="{x}" v2="{y}" v3="{z}" '
                        'pid="7" p1="0" p2="1" p3="1"/>' for x, y, z in faces)
    part = xml('<m:colorgroup id="7"><m:color color="#FF0000"/>'
               '<m:color color="#0000FF"/></m:colorgroup>'
               '<object id="2" type="model" name="Prism"><mesh><vertices>' +
               vertices + '</vertices><triangles>' + triangles +
               '</triangles></mesh></object>')
    base = '<component objectid="2" p:path="/3D/p.model"'
    group = ('<object id="1"><components>' + base + '/>' + base +
             ' transform="1 0 0 0 1 0 0 0 1 2 0 0"/></components></object>')
    build = '<item objectid="1" transform="0 1 0 -1 0 0 0 0 1 7 2 0"/>'
    if case == 'cycle':
        group = '<object id="1"><components><component objectid="1"/></components></object>'
    index = xml(group, build * (257 if case == 'copies' else 1))
    if case == 'dtd':
        index = '<!DOCTYPE model [<!ENTITY foo SYSTEM "file:///etc/passwd">]>' + index
    if case == 'extension':
        index = index.replace('p m"', 'p m vendor" xmlns:vendor="urn:unknown"')
    if case == 'unit':
        part = part.replace('centimeter', 'furlong')
    if case == 'bad-index':
        part = part.replace('v1="0"', 'v1="4"')
    if case == 'modifier':
        part = part.replace('type="model"', 'type="support"')
    if case == 'base':
        part = re.sub(r'<m:colorgroup.*?</m:colorgroup>',
                      '<basematerials id="7"><base name="Sky" displaycolor="#98BBDD"/></basematerials>', part)
        part = part.replace('name="Prism"', 'name="Prism" pid="7" pindex="0"')
        part = part.replace(' pid="7" p1="0" p2="1" p3="1"', '')
    if case == 'mirror':
        index = index.replace('transform="1 0', 'transform="-1 0')
    extra = {}
    if case == 'duplicate':
        extra['3D/P.model'] = part
    if case == 'path':
        extra['../bad'] = 'unsafe'
    if case == 'script':
        extra['Metadata/setup.js'] = 'never run'
    if case == 'native':
        extra['Metadata/model_settings.config'] = 'inert'
    if case == 'sliced':
        extra.update({'Metadata/plate_1.gcode': 'inert', 'Metadata/model_settings.config': 'inert'})
    if case == 'oversize':
        extra['Metadata/other'] = b'0' * (65 * 1024**2)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', f'<Types xmlns="{content}">'
                   '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>')
        z.writestr('_rels/.rels', relationships('/3D/main.model'))
        z.writestr('3D/main.model', index)
        z.writestr('3D/_rels/main.model.rels', relationships(
            'https://example.invalid/evil' if case == 'external' else '/3D/p.model'))
        if case != 'missing':
            z.writestr('3D/p.model', part)
        for key, value in extra.items():
            z.writestr(key, value)
    sys.stdout.buffer.write(buf.getvalue())


if __name__ == '__main__':
    step() if sys.argv[1] == 'step' else package(sys.argv[1])
