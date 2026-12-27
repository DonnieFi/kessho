"""Build a local Core 3MF from two aligned, opaque badge volumes."""
from io import BytesIO
from pathlib import Path
from struct import unpack_from
import sys
from xml.etree.ElementTree import Element, SubElement, tostring
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def badge(meshes):
    model = Element("model", {"xmlns": "http://schemas.microsoft.com/3dmanufacturing/core/2015/02",
                              "unit": "millimeter", "xml:lang": "en-US"})
    resources = SubElement(model, "resources")
    build = SubElement(model, "build")
    palette = SubElement(resources, "basematerials", id="1")
    for i, (name, colour, expected) in enumerate((("Tile", "#222936", 28), ("Letters", "#FF512E", 296))):
        raw = (meshes / f"A-{i}.stl").read_bytes()
        if len(raw) != 84 + expected*50 or unpack_from("<I", raw, 80)[0] != expected:
            raise ValueError("Expected the two original badge volumes.")
        SubElement(palette, "base", name=name, displaycolor=colour)
        obj = SubElement(resources, "object", id=str(i+2), type="model", name=name,
                         pid="1", pindex=str(i))
        mesh = SubElement(obj, "mesh")
        vertices = SubElement(mesh, "vertices")
        triangles = SubElement(mesh, "triangles")
        ids = {}
        for t in range(expected):
            corners = {}
            for j in range(3):
                xyz = unpack_from("<3f", raw, 84 + t*50 + 12*(j+1))
                if xyz not in ids:
                    ids[xyz] = len(ids)
                    SubElement(vertices, "vertex", dict(zip("xyz", map(str, xyz))))
                corners["v"+str(j+1)] = str(ids[xyz])
            SubElement(triangles, "triangle", corners)
        SubElement(build, "item", objectid=str(i+2))
    files = {"[Content_Types].xml": (
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
        "_rels/.rels": (
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"'
        ' Target="/3D/3dmodel.model"/></Relationships>'),
        "3D/3dmodel.model": tostring(model, encoding="UTF-8", xml_declaration=True)}
    bundle = BytesIO()
    with ZipFile(bundle, "w") as z:
        for path, data in files.items():
            z.writestr(ZipInfo(path), data, compress_type=ZIP_DEFLATED)
    return bundle.getvalue()


if __name__ == "__main__":
    sys.stdout.buffer.write(badge(Path(sys.argv[1])))
