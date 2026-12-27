"""The reviewed two-volume route. Only inspect newly generated isolated output."""
from hashlib import sha256
from io import BytesIO
import json
import math
import re
import struct
from xml.etree import ElementTree
from zipfile import ZipFile

TOWER = dict(wipe_tower_x=["178"], wipe_tower_y=["185"])
UNIT = [1, 0, 0, 0, 1, 0, 0, 0, 1]
MODEL = "/3D/Objects/assemble_1_1.model"
PATH = "{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path"


def require(value, message="Slicer changed the painted handoff. Check both volumes."):
    if not value:
        raise ValueError(message)


def encode(data):
    return (json.dumps(data, ensure_ascii=True, sort_keys=True, separators=(",", ":")) + "\n").encode()


def identity(data):
    return dict(bytes=len(data), sha256=sha256(data).hexdigest())


def prepare(work, original, stock, request, dimensions):
    # The model is already posed as one rigid body. Splitting before rotating
    # or centering each part independently loses relative placement.
    count, = struct.unpack_from("<I", original, 80)
    first = request["first"]
    colours = request["colours"]
    remap = request["remap"]
    require(set(request) == {"first", "colours", "remap"} and type(first) is int and
            0 < first < count <= 25000 and type(colours) is list and len(colours) == 2 and
            all(type(c) is str and re.fullmatch("#[0-9A-F]{6}", c) for c in colours)
            and colours[0] != colours[1] and type(remap) is list and
            all(type(i) is int for i in remap) and remap in ([1, 2], [2, 1]),
            "Expected two distinct colours and a complete assignment.")
    require(all(0 < d <= 80 for d in dimensions), "Keep the badge within eighty millimetres per axis.")
    objects, volumes = [], []
    for index, (lo, hi) in enumerate(((0, first), (first, count))):
        name = f"part-{index}.stl"
        part = bytes(80) + struct.pack("<I", hi-lo) + original[84+lo*50:84+hi*50]
        (work / name).write_bytes(part)
        colour = colours[index]
        profile = encode({**stock["filament"], "filament_colour": [colour]})
        (work / f"filament-{index}.json").write_bytes(profile)
        volumes.append(dict(mesh=identity(part), triangles=hi-lo, colour=colour,
                            logical=remap[index]-1, assigned=colours[remap[index]-1]))
        objects.append(dict(path="/input/" + name, count=1, filaments=[remap[index]],
                            assemble_index=[1], pos_x=[128], pos_y=[128], pos_z=[0]))
    recipe = encode({"plates": [dict(plate_name="Kessho", need_arrange=False, objects=objects)]})
    (work / "assembly.json").write_bytes(recipe)
    process = encode({**stock["process"], **TOWER})
    (work / "process.json").write_bytes(process)
    return dict(volumes=volumes, assembly=identity(recipe), process=identity(process),
                filaments=[identity((work / f"filament-{i}.json").read_bytes()) for i in range(2)],
                tower=TOWER, channels=colours, remap=remap)


def settings(paint):
    return dict(**TOWER, enable_prime_tower="1", prime_tower_width="35",
                filament_colour=paint["channels"], filament_type=["PLA"]*2,
                filament_diameter=["1.75"]*2, filament_density=["1.25"]*2,
                filament_max_volumetric_speed=["21"]*2,
                filament_extruder_variant=["Direct Drive Standard"]*2)


def transform(node):
    matrix = [float(n) for n in node.attrib["transform"].split()]
    require(len(matrix) == 12 and matrix[:9] == UNIT and all(map(math.isfinite, matrix)))
    return matrix[9:]


def verify(bundle, program, actual, original, paint, tolerance):
    # Never run this parser on a user-supplied 3MF. The original build
    # document was read earlier by the bounded, isolated model importer.
    with ZipFile(BytesIO(bundle)) as archive:
        members = archive.infolist()
        require(len(members) <= 64 and len({m.filename for m in members}) == len(members)
                and sum(m.file_size for m in members) <= 64*1024**2)
        require(archive.read("Metadata/plate_1.gcode") == program, "Embedded toolpath differs.")
        embedded = json.loads(archive.read("Metadata/project_settings.config"))
        require({k: v for k, v in actual.items() if k != "version"} ==
                {k: v for k, v in embedded.items() if k != "version"}, "Resolved preset differs.")
        build = ElementTree.fromstring(archive.read("3D/3dmodel.model"))
        parts = ElementTree.fromstring(archive.read(MODEL[1:]))
        spec = ElementTree.fromstring(archive.read("Metadata/model_settings.config"))
    require(build.get("unit") == parts.get("unit") == "millimeter", "Project units changed.")
    item, = build.findall(".//{*}item")
    obj, = build.findall(".//{*}object")
    require(item.get("objectid") == obj.get("id") == spec.find("object").get("id")
            and item.get("printable") == "1" and transform(item) == [0, 0, 0])
    components = obj.findall("./{*}components/{*}component")
    bodies = parts.findall(".//{*}object")
    entries = spec.findall(".//part")
    require(len(components) == len(bodies) == len(entries) == len(paint["volumes"]) == 2)
    checked = 0
    for index, volume in enumerate(paint["volumes"]):
        component, body, entry = components[index], bodies[index], entries[index]
        require(component.get(PATH) == MODEL and entry.get("subtype") == "normal_part")
        require(component.get("objectid") == body.get("id") == entry.get("id") == str(index+1))
        tool, = entry.findall("./metadata[@key='extruder']")
        require(tool.get("value") == str(volume["logical"]+1), "Logical filament assignment changed.")
        position = transform(component)
        local = [v-d for v, d in zip(position, (128, 128, 0), strict=True)]
        mesh, = body.findall("./{*}mesh")
        vertices = [tuple(float(v.attrib[k])+d for k, d in zip("xyz", local, strict=True))
                    for v in mesh.findall("./{*}vertices/{*}vertex")]
        triangles = mesh.findall("./{*}triangles/{*}triangle")
        require(len(triangles) == volume["triangles"] and 0 < len(vertices) <= 3*len(triangles))
        for triangle in triangles:
            expected = struct.unpack_from("<9f", original, 96 + 50*checked)
            for corner, key in enumerate(("v1", "v2", "v3")):
                v = int(triangle.attrib[key])
                require(0 <= v < len(vertices) and
                        all(abs(value-expected[3*corner+axis]) <= tolerance
                            for axis, value in enumerate(vertices[v])),
                        "A placed triangle changed. Review repair or positioning.")
            checked += 1
    require(84 + checked*50 == len(original))
    return checked*3
