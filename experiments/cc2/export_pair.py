"""Regenerate two local slices. Tooling only: never interpret or modify commands."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

from check_mesh import read

HERE = Path(__file__).resolve().parent
APP = "7b3b3f08e0d0d51bb472c85865d1be9b0c28385423daba1cb0c3b225d0101afc"
EFFECTIVE = "b4b44037f1e20ae3ebb6a3c185dcb102aec6c5774c7e003e3e8f32cf6c0a6d90"
MACHINE = "Elegoo Centauri Carbon 2 0.4 nozzle"
COLORS = ["#222936", "#FF512E"]


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def save(path, obj):
    path.write_text(json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=False) + "\n")


def isolated(work, image, dest, *args):
    for d in ["config", "cache", "out"]:
        (work / d).mkdir()
    with (work / "cli.log").open("wb") as log:
        subprocess.run([
            "timeout", "120", "bwrap", "--die-with-parent", "--new-session", "--unshare-all",
            "--clearenv", "--ro-bind", "/usr", "/usr", "--ro-bind", "/etc", "/etc",
            "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
            "--symlink", "usr/bin", "/bin", "--symlink", "usr/sbin", "/sbin",
            "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp", "--tmpfs", "/run",
            "--setenv", "PATH", "/usr/bin:/bin:/usr/sbin", "--setenv", "XDG_RUNTIME_DIR", "/tmp",
            "--setenv", "LIBGL_ALWAYS_SOFTWARE", "1", "--setenv", "XDG_CACHE_HOME", "/work/cache",
            "--setenv", "XDG_CONFIG_HOME", "/work/config", "--setenv", "XDG_DATA_HOME", "/work/data",
            "--ro-bind", image, dest, "--bind", work, "/work", "--chdir", "/work", *args,
        ], check=True, stdout=log, stderr=subprocess.STDOUT)


def resolve(vendor, kind, name, pins):
    table = {}
    for path in (vendor / kind).rglob("*.json"):
        item = json.loads(path.read_bytes())
        if "name" in item:
            table.setdefault(item["name"], []).append((path, item))
    merged = {}
    while name:
        ((path, item),) = table[name]
        key = str(path.relative_to(vendor))
        assert key not in pins, "cycle"
        pins[key] = digest(path)
        merged = {**item, **merged}
        name = item.get("inherits")
    merged.pop("inherits", None)
    assert not any(merged.get("post_process", []))
    return merged


def inspect_project(path, y):
    """Only for archives just emitted from this recipe by the pinned executable."""
    with ZipFile(path / "out/kessho.3mf") as z:
        assert z.read("Metadata/plate_1.gcode") == (path / "out/plate_1.gcode").read_bytes()
        model = ElementTree.fromstring(z.read("3D/3dmodel.model"))
        parts = ElementTree.fromstring(z.read("3D/Objects/assemble_1_1.model"))
        settings = ElementTree.fromstring(z.read("Metadata/model_settings.config"))
        items = model.findall(".//{*}item")
        assert len(items) == 1 and items[0].get("transform") == "1 0 0 0 1 0 0 0 1 0 0 0"
        assert model.get("unit") == parts.get("unit") == "millimeter"
        assert [m.get("value") for m in settings.findall(".//part/metadata[@key='extruder']")] == ["1", "2"]
        components = model.findall(".//{*}component")
        assert [c.get("objectid") for c in components] == ["1", "2"]
        for i, c in enumerate(components):
            transform = list(map(float, c.get("transform").split()))
            assert transform[:9] == [1, 0, 0, 0, 1, 0, 0, 0, 1]
            vertices = parts.findall(f".//{{*}}object[@id='{i+1}']//{{*}}vertex")
            original = read(path / f"part-{i}.stl", [1670.4, 110.1069][i])
            shift = [a - b for a, b in zip(transform[9:], [128, y, 0], strict=True)]
            assert {tuple(round(float(v.get(k)) + offset, 4)
                          for k, offset in zip("xyz", shift)) for v in vertices} == original


def generate(image, root):
    if not __debug__ or digest(image) != APP:
        raise SystemExit("Require Python assertions and the official Linux 1.5.3.5 AppImage")
    if root.is_relative_to(HERE.parents[1]):
        raise SystemExit("Keep exports outside the checkout")
    os.umask(0o077)
    # Reduce nondeterministic ordering of equivalent islands in threaded slicing.
    os.sched_setaffinity(0, {min(os.sched_getaffinity(0))})
    root.mkdir(mode=0o700)  # Must not exist; never overwrite an earlier experiment.
    meshes = root / "meshes"
    subprocess.run([HERE / "mesh.sh", meshes], check=True)
    subprocess.run([sys.executable, HERE / "check_mesh.py", meshes], check=True)
    unpack = root / "release"
    unpack.mkdir()
    isolated(unpack, image, "/slicer", "/slicer", "--appimage-extract")
    app = unpack / "squashfs-root"
    vendor = app / "resources/profiles/Elegoo"
    pins = {}
    machine = resolve(vendor, "machine", MACHINE, pins)
    process = resolve(vendor, "process", machine["default_print_profile"], pins)
    filament = resolve(vendor, "filament", machine["default_filament_profile"][0], pins)
    assert [item["setting_id"] for item in [machine, process, filament]] == ["ECC204", "PECC204020", "EPLAECC2"]
    process.update(wipe_tower_x=["178"], wipe_tower_y=["185"])
    manifest = {"slicer": "ElegooSlicer 1.5.3.5", "appimage": APP, "vendor": pins,
                "model": digest(HERE / "badge.scad"), "recipe": digest(Path(__file__)),
                "rights": "Private local regeneration. No redistribution or device operation."}
    for pose, y in [("A", 128), ("B", 129.6)]:
        work = root / pose
        work.mkdir()
        save(work / "machine.json", machine)
        save(work / "process.json", process)
        objects = []
        for i, color in enumerate(COLORS):
            save(work / f"pla-{i}.json", {**filament, "filament_colour": [color]})
            name = f"part-{i}.stl"
            shutil.copyfile(meshes / f"{pose}-{i}.stl", work / name)
            objects.append(dict(path="/work/" + name, count=1, filaments=[i+1],
                                assemble_index=[1], pos_x=[128], pos_y=[y], pos_z=[0]))
        save(work / "assembly.json", {"plates": [dict(plate_name="Kessho", need_arrange=False, objects=objects)]})
        isolated(work, app, "/app", "/app/AppRun", "--datadir", "/work/config", "--debug", "3",
                 "--load-settings", "/work/machine.json;/work/process.json",
                 "--load-filaments", "/work/pla-0.json;/work/pla-1.json",
                 "--load-assemble-list", "/work/assembly.json", "--allow-multicolor-oneplate",
                 "--outputdir", "/work/out", "--slice", "1", "--export-3mf", "kessho.3mf",
                 "--export-settings", "/work/effective.json")
        result = json.loads((work / "out/result.json").read_bytes())
        only, = result["sliced_plates"]
        assert result["return_code"] == 0 and only["triangle_count"] == 324 and not only["warning_message"]
        assert digest(work / "effective.json") == EFFECTIVE, "investigate profile drift"
        inspect_project(work, y)
        names = ["machine.json", "process.json", "pla-0.json", "pla-1.json", "assembly.json",
                 "part-0.stl", "part-1.stl", "effective.json", "out/kessho.3mf",
                 "out/result.json", "out/plate_1.gcode"]
        manifest[pose] = {name: digest(work / name) for name in names}
        print(pose, manifest[pose]["out/plate_1.gcode"])
    assert manifest["A"]["out/plate_1.gcode"] != manifest["B"]["out/plate_1.gcode"]
    save(root / "manifest.json", manifest)


if __name__ == "__main__":
    image, root = sys.argv[1:]
    generate(Path(image).resolve(strict=True), Path(root).resolve())
