"""Pinned external engines. Local, isolated, one selected STL, no printer I/O.

The desktop starts this using python3 -I in a fresh private directory. The
only arguments are an allowlisted target and three typed process choices.
All motion interpretation and comparison stays in the native analyzer.
"""
from hashlib import sha256
from io import BytesIO
import json
import math
import os
from pathlib import Path
import stat
import struct
import subprocess
import sys
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[1]
INSTALL = ROOT / ".local/slicers"
MIB = 1024 * 1024
IMAGES = {
    "elegoo": ("ElegooSlicer", "1.5.3.5",
               "7b3b3f08e0d0d51bb472c85865d1be9b0c28385423daba1cb0c3b225d0101afc"),
    "bambu": ("Bambu Studio", "02.09.02.65",
              "7a94fed5e851157dd6ec18877a7657dd6d6407284c592736d3144555ed5bc04c"),
    "orca": ("OrcaSlicer", "2.5.4",
             "aea86c5739040cec064a9e39b60ed3ac2eaa9e8955d2f5a72a2dc021cb91f594"),
}
# One digest covers the complete resolved stock triplet and all ancestor digests.
PRESETS = {target: digest for digest, target in
           (line.split("  ") for line in (ROOT / "tools/slicer-presets.sha256").read_text().splitlines())}
PRINTERS = {
    "cc2": ("Elegoo Centauri Carbon 2", "Elegoo", "klipper", "256",
            ["246x0", "256x0", "256x20", "246x20"]),
    "p1s": ("Bambu Lab P1S", "BBL", "marlin", "250",
            ["0x0", "18x0", "18x28", "0x28"]),
}
PLATE = "Textured PEI Plate"
KINDS = ("machine", "process", "filament")
MESH_TOLERANCE_MM = 0.0001


def require(test, message):
    if not test:
        raise ValueError(message)


def encode(obj):
    return (json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False,
                       separators=(",", ":")) + "\n").encode()


def read_file(path, bound):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as file:
        info = os.fstat(file.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= bound, "Unexpected file size or type.")
        data = file.read(info.st_size + 1)
    require(len(data) == info.st_size, "File changed while reading.")
    return data


def image_copy(source, destination, engine):
    """Pin the actual executable bytes in private storage before using them."""
    fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    digest = sha256()
    with os.fdopen(fd, "rb") as src, destination.open("xb") as dest:
        info = os.fstat(src.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 256*MIB, "Unexpected slicer image.")
        remaining = info.st_size
        while remaining:
            chunk = src.read(min(MIB, remaining))
            require(chunk, "Incomplete local slicer.")
            dest.write(chunk)
            digest.update(chunk)
            remaining -= len(chunk)
        require(not src.read(1) and digest.hexdigest() == IMAGES[engine][2], "Local slicer checksum failed.")
    destination.chmod(0o500)


def sandbox(image, output):
    # No user home, displays, devices, network, credentials, system profiles or
    # arbitrary host output paths. Use only the prepared staging directory.
    return [
        "/usr/bin/bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv",
        "--cap-drop", "ALL", "--ro-bind", "/usr", "/usr",
        "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
        "--symlink", "usr/bin", "/bin", "--symlink", "usr/sbin", "/sbin",
        "--ro-bind", "/etc/ld.so.cache", "/etc/ld.so.cache", "--dev", "/dev", "--proc", "/proc",
        "--size", str(1024*MIB), "--tmpfs", "/tmp", "--tmpfs", "/run",
        "--setenv", "HOME", "/tmp", "--setenv", "PATH", "/usr/bin:/bin",
        "--setenv", "LANG", "C", "--setenv", "LC_ALL", "C", "--setenv", "TZ", "UTC",
        "--setenv", "XDG_CACHE_HOME", "/tmp/cache", "--setenv", "XDG_DATA_HOME", "/tmp/data",
        "--setenv", "XDG_CONFIG_HOME", "/tmp/config", "--setenv", "XDG_RUNTIME_DIR", "/tmp",
        "--setenv", "LIBGL_ALWAYS_SOFTWARE", "1",
        "--ro-bind", str(image), "/slicer.AppImage", "--bind", str(output), "/out", "--chdir", "/out",
    ]


def preset(target):
    require(target in PRESETS, "Unsupported local slicing target.")
    raw = read_file(INSTALL / (target + ".json"), MIB)
    require(sha256(raw).hexdigest() == PRESETS[target], "Local printer preset checksum failed.")
    data = json.loads(raw)
    require(all(data[k].get("post_process", []) in ([], "") for k in KINDS),
            "Post-processing is disabled.")
    return data


def prepare(work, target, layer, infill, support):
    data = preset(target)
    require(layer in ("0.15", "0.2", "0.25") and infill in ("10", "15", "20", "30") and
            support in ("0", "1"), "Unsupported process choices.")
    # These are the only process overrides. Both sides retain native settings,
    # vendor templates and defaults for every other quantity.
    overrides = dict(layer_height=layer, initial_layer_print_height="0.2",
                     sparse_infill_density=infill + "%", enable_support=support,
                     enable_arc_fitting="0", curr_bed_type=PLATE)
    data["process"].update(overrides)
    for key in KINDS:
        (work / (key + ".json")).write_bytes(encode(data[key]))
    part = dict(path="/input/model.stl", count=1, filaments=[1], assemble_index=[1],
                pos_x=[128], pos_y=[128], pos_z=[0])
    plate = dict(plate_name="Kessho", need_arrange=False, objects=[part])
    (work / "assembly.json").write_bytes(encode({"plates": [plate]}))
    return data, overrides


def run(engine, work, output, two=False):
    image = Path.cwd() / "engine.AppImage"
    image_copy(INSTALL / (engine + ".AppImage"), image, engine)
    command = [
        *sandbox(image, output), "--ro-bind", str(work), "/input", "--",
        "/usr/bin/prlimit", "--cpu=90", "--as=8589934592", "--fsize=268435456",
        "--nofile=512", "--", "/slicer.AppImage", "--appimage-extract-and-run",
        "--datadir", "/tmp/config", "--debug", "1",
        "--load-settings", "/input/machine.json;/input/process.json",
        "--load-filaments", "/input/filament-0.json;/input/filament-1.json" if two else "/input/filament.json",
        "--load-assemble-list", "/input/assembly.json",
        *(["--allow-multicolor-oneplate"] if two else []),
        *(["--strict"] if engine == "orca" else []),
        "--outputdir", "/out", "--slice", "1", "--export-3mf", "project.3mf",
        "--export-settings", "/out/effective.json",
    ]
    # Logs can contain machine scripts or model information. They never go
    # through chat or the browser. Only result.json is a success receipt.
    with open("slicer.log", "xb") as log:
        response = subprocess.run(command, env={}, stdin=subprocess.DEVNULL, stdout=log,
                                  stderr=subprocess.STDOUT, timeout=90)
    require(response.returncode == 0, "Offline slicing failed. Check Bubblewrap and the printer profile.")


def resolved(target, stock, overrides, actual, painted_settings=None):
    engine, printer = target.split("-")
    model, _, flavor, height, exclusions = PRINTERS[printer]
    expected = dict(overrides, printer_model=model, printer_settings_id=stock["machine"]["name"],
                    print_settings_id=stock["process"]["name"], filament_settings_id=[stock["filament"]["name"]],
                    nozzle_diameter=["0.4"], filament_type=["PLA"], filament_diameter=["1.75"],
                    printable_area=["0x0", "256x0", "256x256", "0x256"],
                    printable_height=height, bed_exclude_area=exclusions, print_sequence="by layer",
                    gcode_flavor=flavor, post_process=[], extruder_type=["Direct Drive"],
                    nozzle_volume_type=["Standard"])
    if engine == "orca":
        expected["enable_arc_fitting"] = "disabled"
    if painted_settings:
        expected.update(painted_settings)
        expected["filament_settings_id"] = [stock["filament"]["name"]]*2
    for key, value in expected.items():
        require(actual.get(key) == value, f"Slicer did not preserve {key}.")
    for key in ("machine_start_gcode", "machine_end_gcode"):
        require(actual.get(key) and actual[key] == stock["machine"][key], "Machine template mismatch.")

    def speed(key):
        # P1S projects also carry unused High Flow profiles. Only display
        # the selected nozzle's value, just as the G-code header does.
        values = actual[key]
        if isinstance(values, list):
            if len(values) == 1 or painted_settings and key == "filament_max_volumetric_speed":
                return float(values[0])
            field = "filament_extruder_variant" if key.startswith("filament_") else "print_extruder_variant"
            variants = actual[field]
            require(len(variants) == len(values) and variants.count("Direct Drive Standard") == 1,
                    "Unrecognized extruder variant.")
            return float(values[variants.index("Direct Drive Standard")])
        return float(values)

    return dict(layerHeight=float(actual["layer_height"]), firstLayerHeight=0.2,
                infillPercent=int(actual["sparse_infill_density"][:-1]), support=actual["enable_support"] == "1",
                nozzleDiameter=0.4, filamentType="PLA", filamentDiameter=1.75,
                filamentDensity=float(actual["filament_density"][0]), bedType=PLATE, gcodeFlavor=flavor,
                bedShape=actual["printable_area"], bedExclusions=exclusions, maxPrintHeight=int(height),
                infillPattern=actual["sparse_infill_pattern"], walls=int(actual["wall_loops"]),
                topLayers=int(actual["top_shell_layers"]), bottomLayers=int(actual["bottom_shell_layers"]),
                outerWallSpeed=speed("outer_wall_speed"), innerWallSpeed=speed("inner_wall_speed"),
                travelSpeed=speed("travel_speed"), maxVolumetricSpeed=speed("filament_max_volumetric_speed"),
                supportType=actual["support_type"], arcFitting=False, seamGap=actual["seam_gap"],
                loadSeconds=float(actual["machine_load_filament_time"]),
                unloadSeconds=float(actual["machine_unload_filament_time"]),
                preciseOuterWall=actual["precise_outer_wall"] == "1", travelJerk=speed("travel_jerk"),
                solidInfill=actual["internal_solid_infill_pattern"],
                accelToDecel=actual["accel_to_decel_enable"] == "1")


def verify_mesh(stream, mesh, triangles, position, object_id):
    """These builds retain input triangle order. Check all corners and winding.

    A silent repair can preserve bounds, triangle count and reported mesh
    statistics while moving vertices. Use the placed project coordinates.
    """
    offset = position[9] - 128, position[10] - 128, position[11]
    vertices = []
    count = objects = meshes = 0
    for _, node in ElementTree.iterparse(stream):
        tag = node.tag.rsplit("}", 1)[-1]
        if tag == "vertex":
            point = tuple(float(node.attrib[k]) + d for k, d in zip("xyz", offset))
            require(len(vertices) < 3*triangles and all(map(math.isfinite, point)), "Invalid project vertex.")
            vertices.append(point)
        elif tag == "triangle":
            require(count < triangles, "Slicer added triangles.")
            expected = struct.unpack_from("<9f", mesh, 84 + count*50 + 12)
            for corner, key in enumerate(("v1", "v2", "v3")):
                index = int(node.attrib[key])
                require(0 <= index < len(vertices), "Invalid project triangle.")
                require(all(abs(x - expected[3*corner+i]) <= MESH_TOLERANCE_MM
                            for i, x in enumerate(vertices[index])),
                        "Slicer changed the mesh or pose. Review the STL before comparing.")
            count += 1
        elif tag == "mesh":
            meshes += 1
        elif tag == "object":
            objects += 1
            require(node.attrib["id"] == object_id, "Unexpected project object.")
        elif tag == "model":
            require(node.get("unit") == "millimeter", "Project units changed.")
        node.clear()
    require(count == triangles and objects == meshes == 1, "Slicer changed project geometry.")


def verify_project(bundle, program, actual, mesh, triangles, dimensions):
    """Only the just-created vendor project is read. Never open arbitrary 3MF input."""
    identity = [1, 0, 0, 0, 1, 0, 0, 0, 1]

    def transform(item):
        return list(map(float, item.attrib["transform"].split()))

    with ZipFile(BytesIO(bundle)) as archive:
        entries = archive.infolist()
        require(len(entries) <= 64 and len({e.filename for e in entries}) == len(entries) and
                sum(e.file_size for e in entries) <= 64*MIB, "Unexpected project archive.")
        require(archive.read("Metadata/plate_1.gcode") == program, "Project toolpath mismatch.")
        embedded = json.loads(archive.read("Metadata/project_settings.config"))
        # Older bundles store a file format version separately from the CLI export.
        embedded.pop("version", None)
        require(embedded == {k: v for k, v in actual.items() if k != "version"},
                "Project and resolved presets do not match.")
        spec = ElementTree.fromstring(archive.read("Metadata/model_settings.config"))
        require([m.get("value") for m in spec.findall('.//part/metadata[@key="extruder"]')] == ["1"],
                "Unexpected project filament assignment.")
        build = ElementTree.fromstring(archive.read("3D/3dmodel.model"))
        item, = build.findall(".//{*}item")
        assembly, = build.findall(".//{*}object")
        part, = build.findall(".//{*}component")
        position = transform(part)
        require(build.get("unit") == "millimeter" and transform(item) == identity + [0, 0, 0] and
                item.attrib["objectid"] == assembly.attrib["id"] and item.get("printable") == "1" and
                position[:9] == identity and len(position) == 12 and
                all(abs(a-b) <= MESH_TOLERANCE_MM for a, b in zip(position[9:], (128, 128, dimensions[2]/2))),
                "Project transform or units changed.")
        obj = part.attrib["{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path"]
        require(obj in ("/3D/Objects/assemble_1_1.model", "/3D/Objects/object_1.model"),
                "Unexpected project model.")
        with archive.open(obj[1:]) as stream:
            verify_mesh(stream, mesh, triangles, position, part.attrib["objectid"])


def input_shape(mesh):
    n, = struct.unpack_from("<I", mesh, 80)
    require(n > 0 and len(mesh) == 84 + n*50, "Invalid binary model.")
    bounds = [[math.inf, -math.inf] for _ in range(3)]
    for triangle in struct.iter_unpack("<12x9f2x", mesh[84:]):
        for axis in range(3):
            values = triangle[axis::3]
            require(all(map(math.isfinite, values)), "Invalid model coordinates.")
            bounds[axis] = [min(bounds[axis][0], *values), max(bounds[axis][1], *values)]
    dimensions = [hi-lo for lo, hi in bounds]
    require(all(0 < n <= limit for n, limit in zip(dimensions, [215, 215, 250])) and
            abs(bounds[2][0]) <= 0.001 and all(abs(lo+hi) <= 0.001 for lo, hi in bounds[:2]),
            "Model outside centered preparation envelope.")
    return n, dimensions


def identity(data):
    return {"sha256": sha256(data).hexdigest(), "bytes": len(data)}


def slice_target(target, layer, infill, support):
    two = target == "elegoo-cc2-painted"
    if two:
        target = "elegoo-cc2"
    work, output = Path.cwd() / "input", Path.cwd() / "out"
    original = read_file(work / "model.stl", 8*MIB)
    triangles, dimensions = input_shape(original)
    stock, overrides = prepare(work, target, layer, infill, support)
    if two:
        # Import only from the trusted application alongside this launcher.
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import painted
        paint = painted.prepare(work, original, stock, json.loads(read_file(work / "paint.json", 1024)), dimensions)
    engine, _ = target.split("-")
    name, version, image_hash = IMAGES[engine]
    output.mkdir()
    run(engine, work, output, two)
    result = json.loads(read_file(output / "result.json", MIB))
    plate, = result["sliced_plates"]
    require(result["return_code"] == 0 and result["plate_index"] == plate["id"] == 1 and
            plate["triangle_count"] == triangles and not plate["warning_message"] and
            not result.get("warnings") and (engine != "orca" or result.get("strict_mode") is True),
            "Slicer reported warnings or changed the plate. Review the mesh in the external slicer.")
    raw = read_file(output / "effective.json", MIB)
    actual = json.loads(raw)
    options = resolved(target, stock, overrides, actual, painted.settings(paint) if two else None)
    program = read_file(output / "plate_1.gcode", 16*MIB)
    project = output / "project.3mf"
    bundle = read_file(project, 16*MIB)
    if two:
        require(painted.verify(bundle, program, actual, original, paint, MESH_TOLERANCE_MM) == 3*triangles,
                "Incomplete placed geometry.")
    else:
        verify_project(bundle, program, actual, original, triangles, dimensions)
    manifest = dict(format="kessho-slice/2", target=target,
                input=dict(**identity(original), triangles=triangles, dimensions=dict(zip("xyz", dimensions))),
                preset=dict(sha256=PRESETS[target], sources=stock["sources"], overrides=overrides,
                            inputs={k: identity(encode(stock[k])) for k in KINDS},
                            printerModel=actual["printer_model"], printerSettingsId=actual["printer_settings_id"],
                            printSettingsId=actual["print_settings_id"], filamentSettingsId=actual["filament_settings_id"][0]),
                slicer=dict(name=name, version=version, sha256=image_hash),
                placement=dict(centerXYmm=[128, 128], zBaseMm=0, copies=1, filamentIndex=1,
                               checkedTriangleCorners=3*triangles, toleranceMm=MESH_TOLERANCE_MM),
                effective=identity(raw), settings=options, output=identity(program), project=identity(bundle))
    if two:
        manifest["format"] = "kessho-painted/1"
        manifest["paint"] = paint
        manifest["placement"].pop("filamentIndex")
        manifest["preset"]["inputs"] = dict(machine=identity(encode(stock["machine"])),
                                              process=paint["process"], filaments=paint["filaments"])
    return manifest


if __name__ == "__main__":
    os.umask(0o077)
    try:
        require(len(sys.argv) == 5, "Expected a local target, layer height, infill and support choice.")
        sys.stdout.buffer.write(encode(slice_target(*sys.argv[1:])))
    except subprocess.TimeoutExpired:
        sys.exit("Offline slicer exceeded the time limit.")
    except (OSError, KeyError, IndexError, TypeError, BadZipFile, ElementTree.ParseError, struct.error):
        sys.exit("Offline slicer or project unavailable. Check the installation and model.")
    except ValueError as error:
        sys.exit(str(error)[:140])
