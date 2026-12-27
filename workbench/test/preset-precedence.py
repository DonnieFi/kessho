"""Offline Bambu precedence check, using only the pinned slicer and stock data."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from slicers import MIB, encode, read_file, require, sandbox, slice_target


def check(mesh):
    # Generate this 3MF here. No path, project or arguments from the caller.
    work = Path.cwd() / "input"
    work.mkdir()
    (work / "model.stl").write_bytes(mesh)
    first = slice_target("bambu-p1s", "0.15", "15", "0")
    project = read_file(Path("out/project.3mf"), 16*MIB)
    require(sha256(project).hexdigest() == first["project"]["sha256"], "Unverified project.")
    (work / "reference.3mf").write_bytes(project)
    process = json.loads(read_file(work / "process.json", MIB))
    process["layer_height"] = "0.2"
    (work / "process.json").write_bytes(encode(process))

    results = []
    image = Path.cwd() / "engine.AppImage"
    loaded = ["--load-settings", "/input/machine.json;/input/process.json",
              "--load-filaments", "/input/filament.json"]
    cli = ["--layer-height", "0.25"]
    for winner, options, expected in (("cli", cli+loaded, "0.25"),
                                       ("loaded", loaded, "0.2"), ("3mf", [], "0.15")):
        output = Path.cwd() / winner
        output.mkdir()
        command = [
            *sandbox(image, output), "--ro-bind", str(work), "/input", "--",
            "/usr/bin/prlimit", "--cpu=90", "--as=8589934592", "--fsize=268435456",
            "--nofile=512", "--", "/slicer.AppImage", "--appimage-extract-and-run",
            "--datadir", "/tmp/config", "--debug", "1", *options,
            "--outputdir", "/out", "--slice", "1", "--export-3mf", "checked.3mf",
            "--export-settings", "/out/effective.json", "/input/reference.3mf",
        ]
        with open(winner+".log", "xb") as log:
            response = subprocess.run(command, env={}, stdin=subprocess.DEVNULL, stdout=log,
                                      stderr=subprocess.STDOUT, timeout=90)
        require(response.returncode == 0, "Precedence slice failed.")
        effective = json.loads(read_file(output / "effective.json", MIB))
        gcode = read_file(output / "plate_1.gcode", 16*MIB)
        bundle = read_file(output / "checked.3mf", 16*MIB)
        with ZipFile(BytesIO(bundle)) as archive:
            require(archive.read("Metadata/plate_1.gcode") == gcode, "Output mismatch.")
            embedded = json.loads(archive.read("Metadata/project_settings.config"))
        heights = re.findall(rb"(?m)^; layer_height = ([0-9.]+)\r?$", gcode)
        require(effective["layer_height"] == embedded["layer_height"] == expected
                and heights == [expected.encode()], "Layer height precedence mismatch.")
        results.append(dict(winner=winner, layer=effective["layer_height"]))
    return results


if __name__ == "__main__":
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="kessho-precedence-") as temp:
        os.chdir(temp)
        print(json.dumps(check(sys.stdin.buffer.read(8*MIB+1))))
