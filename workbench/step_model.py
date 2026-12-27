"""A single Part 21 file to a millimetre XDE assembly and a bounded mesh."""
from pathlib import Path
import re
import sys

from read_model import require, Unsupported


def read(scene, data):
    require(data.lstrip().startswith(b'ISO-10303-21;') and
            data.rstrip().endswith(b'END-ISO-10303-21;') and b'\x00' not in data,
            'Choose a single STEP Part 21 document.')
    # Deliberately conservative. Never follow a referenced drawing or assembly.
    require(not re.search(br'EXTERNAL_|EXTERNALLY_|DOCUMENT_FILE|DOCUMENT_REFERENCE|'
                          br'APPLIED_DOCUMENT|(?:REFERENCE|ANCHOR|SIGNATURE)\s*;|://',
                          data, re.IGNORECASE),
            'External STEP references are unsupported. Export a self-contained assembly.')
    sys.path.insert(0, '/step')
    try:
        import OCP
        from OCP.BRep import BRep_Tool
        from OCP.BRepMesh import BRepMesh_IncrementalMesh
        from OCP.collections import Sequence_TDF_Label as Labels, Sequence_TCollection_AsciiString as Strings
        from OCP.IFSelect import IFSelect_RetDone
        from OCP.Quantity import Quantity_Color, Quantity_TOC_sRGB
        from OCP.STEPCAFControl import STEPCAFControl_Reader
        from OCP.TCollection import TCollection_ExtendedString
        from OCP.TDataStd import TDataStd_Name
        from OCP.TDF import TDF_Label
        from OCP.TDocStd import TDocStd_Document
        from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
        from OCP.TopExp import TopExp_Explorer
        from OCP.TopLoc import TopLoc_Location
        from OCP.TopoDS import TopoDS
        from OCP.XCAFDoc import (XCAFDoc_DocumentTool, XCAFDoc_ColorGen, XCAFDoc_ColorSurf,
                                 XCAFDoc_ShapeTool as Shape, XCAFDoc_ColorTool as Colour)
    except ImportError:
        raise Unsupported('STEP reader unavailable. Install it with tools/install-step or choose STL or 3MF.')
    require(OCP.__version__ == '8.0.1.2', 'Unexpected STEP reader version. Check tools/install-step.')
    Path('design.step').write_bytes(data)
    doc = TDocStd_Document(TCollection_ExtendedString('BinXCAF'))
    reader = STEPCAFControl_Reader()
    require(reader.ReadFile('design.step') == IFSelect_RetDone, 'Cannot read this STEP document.')
    units = Strings()
    reader.Reader().FileUnits(units, Strings(), Strings())
    unit = {units.Value(i + 1).ToCString().lower() for i in range(units.Length())}
    require(len(unit) == 1 and unit <= {'millimetre', 'centimetre', 'metre', 'inch', 'foot',
                                         'millimeter', 'centimeter', 'meter'},
            'Missing, mixed or unsupported STEP length units.')
    reader.Reader().SetSystemLengthUnit(1.)
    require(reader.Transfer(doc), 'STEP transfer failed.')
    require(reader.ExternFiles().IsEmpty(), 'External STEP documents are unsupported.')
    shapes = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    colours = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    distance, angle = 0.05, 0.35
    scene.info.update(format='STEP', kind='CAD mesh', sourceUnit=unit.pop(),
                      reader='CadQuery OCP ' + OCP.__version__ + ' / Open CASCADE Technology XDE',
                      tessellation=dict(linearMm=distance, angularRad=angle, relative=False))
    scene.warn('Tessellated surfaces only. Parametric history, tolerances, annotations, curves, materials and hidden-state rules are omitted. Face and part colours are best effort.')

    def colour(t):
        c = Quantity_Color()
        for kind in (XCAFDoc_ColorSurf, XCAFDoc_ColorGen):
            if (Colour.GetColor_s(t, kind, c) if isinstance(t, TDF_Label)
                    else colours.GetColor(t, kind, c)):
                return bytes(round(max(0, min(v, 1)) * 255) for v in c.Values(Quantity_TOC_sRGB))

    def visit(item, location, inherited=None, depth=0):
        scene.visit(depth)
        if Shape.IsReference_s(item):
            target = TDF_Label()
            require(Shape.GetReferredShape_s(item, target), 'Missing STEP component.')
            visit(target, location.Multiplied(Shape.GetLocation_s(item)),
                  colour(item) or inherited, depth + 1)
            return
        base = inherited or colour(item)
        if Shape.IsAssembly_s(item):
            components = Labels()
            require(Shape.GetComponents_s(item, components) and components.Length(),
                    'STEP assembly has no components.')
            for i in range(components.Length()):
                visit(components.Value(i + 1), location, base, depth + 1)
            return
        name = TDataStd_Name()
        title = name.Get().ToExtString() if item.FindAttribute(TDataStd_Name.GetID_s(), name) else ''
        scene.start('shape-' + str(item.Tag()), title)
        solid = Shape.GetShape_s(item)
        require(not solid.IsNull() and
                BRepMesh_IncrementalMesh(solid, distance, False, angle, False).IsDone(),
                'STEP surface meshing failed.')
        explorer = TopExp_Explorer(solid, TopAbs_FACE)
        while explorer.More():
            face = TopoDS.Face(explorer.Current())
            loc = TopLoc_Location()
            mesh = BRep_Tool.Triangulation_s(face, loc)
            require(mesh and mesh.NbTriangles(), 'Incomplete STEP surface mesh.')
            pose = location.Multiplied(loc).Transformation()
            flip = (face.Orientation() == TopAbs_REVERSED) != pose.IsNegative()
            paint = [colour(face) or base] * 3
            for i in range(mesh.NbTriangles()):
                a, b, c = mesh.Triangle(i + 1).Get()
                indexes = (a, c, b) if flip else (a, b, c)
                scene.face([mesh.Node(j).Transformed(pose).Coord() for j in indexes], paint)
            explorer.Next()

    roots = Labels()
    shapes.GetFreeShapes(roots)
    for i in range(roots.Length()):
        visit(roots.Value(i + 1), TopLoc_Location())
