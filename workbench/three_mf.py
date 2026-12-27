"""Small, deliberately limited Core/Production/Materials 3MF inspection reader."""
import io
import math
from pathlib import PurePosixPath
import re
import stat
import sys
import xml.etree.ElementTree as ET
import zipfile

from read_model import MIB, TRIANGLES, Unsupported, require

CORE = '{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}'
PROD = '{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}'
MAT = '{http://schemas.microsoft.com/3dmanufacturing/material/2015/02}'
RELS = '{http://schemas.openxmlformats.org/package/2006/relationships}'
TYPES = '{http://schemas.openxmlformats.org/package/2006/content-types}'
MODEL = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'
MIME = 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml'
MM = dict(micron=0.001, millimeter=1., centimeter=10., inch=25.4, foot=304.8, meter=1000.)


def path(name, base=''):
    # A strict OPC subset. Never extract, decode escapes, follow a URI or use
    # archive names as filesystem paths. Relationship targets may be rooted.
    if base and name.startswith('/'):
        name = name[1:]
    elif base:
        name = str(PurePosixPath(base).parent / name) if name else ''
    require(0 < len(name) <= 512 and not re.search(r'[\\:%?#\x00-\x1f]', name) and
            all(piece not in ('', '.', '..') for piece in name.split('/')),
            'Unsafe archive path or external reference.')
    return name


def xml(data):
    require(b'\0' not in data and not re.search(br'<!DOCTYPE|<!ENTITY', data, re.I),
            'XML entities and DTDs are unsupported.')
    text = data.decode('utf-8-sig')
    require(not re.match(r'''<\?xml[^?]+encoding\s*=\s*['"](?!utf-8['"])''', text, re.I),
            'Choose UTF-8 model XML.')
    namespaces = {}
    count = depth = 0
    stream = ET.iterparse(io.StringIO(text), events=('start-ns', 'start', 'end'))
    for event, node in stream:
        if event == 'start-ns':
            if not count:
                namespaces[node[0]] = '{' + node[1] + '}'
        elif event == 'start':
            count += 1
            depth += 1
            require(count <= 750000 and depth <= 64, 'Model XML limits exceeded.')
        else:
            depth -= 1
    return stream.root, namespaces


def package(scene, z):
    names = set()
    members = z.infolist()
    require(0 < len(members) <= 256 and sum(m.file_size for m in members) <= 64 * MIB,
            '3MF archive exceeds 256 entries or 64 MiB expanded.')
    for m in members:
        name = path(m.orig_filename.removesuffix('/')).casefold()
        require(name not in names, 'Duplicate paths in 3MF archive.')
        names.add(name)
        mode = stat.S_IFMT(m.external_attr >> 16)
        require(mode in (0, stat.S_IFDIR if m.is_dir() else stat.S_IFREG) and
                not (m.flag_bits & 1) and m.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                'Unsupported link, compression or encrypted content.')
        require(not name.endswith(('.exe', '.dll', '.sh', '.py', '.js', '.bat', '.cmd',
                                   '.ps1', '.vbs', '.jar', '.so', '.appimage', '.wasm')),
                'Embedded programs are prohibited.')
    require('[Content_Types].xml' in z.namelist(), 'Missing 3MF content types.')
    types, _ = xml(z.read('[Content_Types].xml'))
    require(types.tag == TYPES + 'Types', 'Invalid 3MF content types.')
    default = any(t.get('Extension', '').lower() == 'model' and t.get('ContentType') == MIME
                  for t in types.findall(TYPES + 'Default'))
    overrides = {path(t.attrib['PartName'], 'root'): t.get('ContentType')
                 for t in types.findall(TYPES + 'Override')}
    links = {}
    for n in z.namelist():
        if not n.lower().endswith('.rels'):
            continue
        source = PurePosixPath(n)
        require(source.parent.name == '_rels', 'Invalid relationship file.')
        base = str(source.parent.parent / source.name[:-5]) if n != '_rels/.rels' else 'root'
        links[base] = []
        root, _ = xml(z.read(n))
        require(root.tag == RELS + 'Relationships', 'Invalid 3MF relationships.')
        for rel in root:
            require(rel.tag == RELS + 'Relationship' and rel.get('TargetMode', 'Internal') == 'Internal',
                    'External 3MF references are unsupported.')
            dest = path(rel.attrib['Target'], base)
            if rel.get('Type') == MODEL:
                require(dest.endswith('.model') and dest in z.namelist(), 'Missing model part.')
                require(overrides.get(dest, MIME if default else '') == MIME, 'Invalid model content type.')
                links[base].append(dest)
    require(len(links.get('root', [])) == 1, 'Expected one 3MF start part.')
    native = any(n.endswith(('.config', '.ini', '.json')) for n in names)
    sliced = any(n.endswith(('.gcode', '.bgcode', '.gco', '.gcode.gz')) for n in names)
    if sliced:
        scene.warn('Contains a sliced plate. Embedded toolpaths and machine instructions are ignored.')
    if native:
        scene.warn('Native project settings, plate selection, modifiers and vendor paint are ignored. Verify the visible geometry.')
    kind = 'Sliced plate' if sliced else 'Native project' if native else 'Build mesh'
    scene.info.update(format='3MF', kind=kind, reader='Kessho 3MF subset 1 / Python ' +
                      '.'.join(map(str, sys.version_info[:3])), settings=native, embeddedToolpaths=sliced)
    return links


def number(s):
    require(len(s) <= 48 and '_' not in s and s.isascii() and math.isfinite(float(s)),
            'Invalid numeric value in 3MF.')
    return float(s)


def index(s, limit=2**31):
    require(len(s) <= 10 and s.isascii() and s.isdecimal() and int(s) < limit,
            'Invalid 3MF index or reference.')
    return int(s)


def transform(item):
    values = item.get('transform', '1 0 0 0 1 0 0 0 1 0 0 0').split()
    require(len(values) == 12, 'Invalid 3MF placement.')
    matrix = tuple(map(number, values))
    a, b, c, d, e, f, g, h, i = matrix[:9]
    det = a * (e*i-f*h) + b * (f*g-d*i) + c * (d*h-e*g)
    require(math.isfinite(det) and det, 'Singular 3MF placement.')
    return matrix, det < 0


def place(point, chain, scale):
    # 3MF row vectors. Apply local components before their parents and convert
    # the entire placement, including its translation, to mm exactly once.
    x, y, z = point
    for m in chain:
        x, y, z = (x*m[0] + y*m[3] + z*m[6] + m[9],
                   x*m[1] + y*m[4] + z*m[7] + m[10],
                   x*m[2] + y*m[5] + z*m[8] + m[11])
    return x*scale, y*scale, z*scale


def palette(scene, group):
    colours = []
    for entry in group:
        if group.tag == CORE + 'basematerials' and entry.tag == CORE + 'base':
            value = entry.attrib['displaycolor']
            scene.info['baseMaterials'] = True
        elif group.tag == MAT + 'colorgroup' and entry.tag == MAT + 'color':
            value = entry.attrib['color']
        else:
            raise Unsupported('Unsupported 3MF property type.')
        require(re.fullmatch(r'#[A-Fa-f0-9]{6}([A-Fa-f0-9]{2})?', value), 'Invalid 3MF colour.')
        if len(value) == 9 and value[-2:].lower() != 'ff':
            scene.warn('Transparent display colours are shown opaque.')
        colours.append(bytes.fromhex(value[1:7]))
    require(0 < len(colours) <= 65536, 'Invalid 3MF colour group.')
    return colours


def read_mesh(scene, obj, mesh, palettes, chain, flip, key):
    require([child.tag for child in mesh] == [CORE + 'vertices', CORE + 'triangles'],
            'Unsupported 3MF mesh structure or modifier.')
    vertices, faces = mesh
    require(0 < len(vertices) <= 3 * TRIANGLES and 0 < len(faces) <= TRIANGLES,
            'Invalid 3MF mesh or too many faces.')
    scene.start(key, obj.get('name', ''))
    points = []
    for v in vertices:
        require(v.tag == CORE + 'vertex', 'Invalid 3MF vertex.')
        point = [number(v.attrib[k]) for k in 'xyz']
        points.append(place(point, chain, MM[scene.info['sourceUnit']]))
    for face in faces:
        require(face.tag == CORE + 'triangle', 'Invalid 3MF face.')
        ids = [index(face.attrib['v' + i], len(points)) for i in '123']
        if any(k not in {'v1', 'v2', 'v3', 'pid', 'p1', 'p2', 'p3'} for k in face.attrib):
            scene.warn('Unrecognized triangle properties, including vendor painting, are omitted.')
        pid = face.get('pid', obj.get('pid'))
        first = face.get('p1', obj.get('pindex'))
        require((pid is None) == (first is None) and
                (first is not None or not {'p2', 'p3'}.intersection(face.attrib)),
                'Missing 3MF material or colour index.')
        colours = [None] * 3
        if pid is not None:
            group = palettes.get(index(pid))
            require(group, 'Missing or unsupported 3MF colour or material group.')
            colours = [group[index(i, len(group))]
                       for i in [first, face.get('p2', first), face.get('p3', first)]]
        if flip:
            ids.reverse()
            colours.reverse()
        scene.face([points[i] for i in ids], colours)


def read(scene, data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        links = package(scene, archive)
        start = links['root'][0]
        documents = {}

        def document(name):
            if name in documents:
                return documents[name]
            root, prefixes = xml(archive.read(name))
            require(root.tag == CORE + 'model', 'Unsupported 3MF Core namespace.')
            for prefix in root.get('requiredextensions', '').split():
                require(prefixes.get(prefix) in (PROD, MAT), 'Unsupported required 3MF extension.')
            unit = root.get('unit', 'millimeter')
            require(unit in MM and scene.info.setdefault('sourceUnit', unit) == unit,
                    'Unknown or mixed 3MF length units.')
            require(len(root.findall(CORE + 'resources')) == len(root.findall(CORE + 'build')) == 1,
                    'Missing or duplicate 3MF resources or build.')
            objects, palettes, resources = {}, {}, set()
            for res in root.find(CORE + 'resources'):
                rid = index(res.attrib['id'])
                require(rid and rid not in resources, 'Invalid or duplicate 3MF resource.')
                resources.add(rid)
                if res.tag == CORE + 'object':
                    objects[rid] = res
                elif res.tag in {CORE + 'basematerials', MAT + 'colorgroup'}:
                    palettes[rid] = palette(scene, res)
                else:
                    require(res.tag not in (MAT + 'texture2d', MAT + 'texture2dgroup',
                                            MAT + 'compositematerials', MAT + 'multiproperties'),
                            'Textures and composite materials need a different reader.')
                    scene.warn('Unsupported optional resources are omitted.')
            doc = (objects, palettes, root.find(CORE + 'build'), len(documents) + 1)
            documents[name] = doc
            return doc

        def visit(item, name, chain=(), flip=False, ancestors=()):
            scene.visit(len(ancestors))
            matrix, mirrored = transform(item)
            chain = (matrix,) + chain
            flip ^= mirrored
            if PROD + 'path' in item.attrib:
                dest = path(item.attrib[PROD + 'path'], name)
                require(dest in links.get(name, ()), 'Missing 3MF part relationship.')
                name = dest
            objects, palettes, _, part = document(name)
            oid = index(item.attrib['objectid'])
            key = f'{part}/{oid}'
            require(key not in ancestors, 'Cyclic 3MF assembly.')
            require(oid in objects, 'Missing 3MF object.')
            obj = objects[oid]
            require(obj.get('type', 'model') == 'model', 'Unsupported 3MF modifier or non-model object.')
            body = [child for child in obj if child.tag != CORE + 'metadatagroup']
            require(len(body) == 1, 'Unsupported 3MF object structure.')
            if body[0].tag == CORE + 'components':
                require(len(body[0]) and not {'pindex', 'pid'}.intersection(obj.attrib),
                        'Empty assembly or unsupported assembly paint.')
                for child in body[0]:
                    require(child.tag == CORE + 'component', 'Invalid 3MF component.')
                    visit(child, name, chain, flip, ancestors + (key,))
            elif body[0].tag == CORE + 'mesh':
                read_mesh(scene, obj, body[0], palettes, chain, flip, key)
            else:
                raise Unsupported('Missing printable 3MF mesh or unsupported extension.')

        for item in document(start)[2]:
            require(item.tag == CORE + 'item' and item.get('printable', '1') in ('true', '1'),
                    'Unsupported or non-printing build item. Export only printable parts.')
            visit(item, start)
