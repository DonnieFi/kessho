"""Mutate only in-memory copies of a project from the verification recipe."""
from io import BytesIO
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import painted


def exercise(source, model, paint):
    with ZipFile(source) as bundle:
        files = {p: bundle.read(p) for p in bundle.namelist()}
    program = files["Metadata/plate_1.gcode"]
    original = json.loads(files["Metadata/project_settings.config"])
    mesh = Path(model).read_bytes()

    def check(data):
        return painted.verify(data, program, original, mesh, paint, .0001)

    if check(Path(source).read_bytes()) != 972:
        raise ValueError("Incomplete reference")
    spec = "Metadata/model_settings.config"
    build = "3D/3dmodel.model"
    obj = painted.MODEL[1:]
    settings = "Metadata/project_settings.config"
    for key, selector, field, new in [
            (spec, ".//part/metadata[@key='extruder']", "value", "3"),
            (spec, ".//part", "id", "2"),
            (build, ".//{*}component", "transform", "1 0 0 0 1 0 0 0 1 128 128 2.5"),
            (build, ".//{*}item", "transform", "1 0 0 0 1 0 0 0 1 1 0 0"),
            (obj, ".", "unit", "inch"),
            (obj, ".//{*}vertex", "x", "0.031"),
            (obj, ".//{*}triangle", "v1", "-1"),
            (settings, None, "layer_height", "0.01"),
            ("Metadata/plate_1.gcode", None, None, None)]:
        if selector:
            root = ET.fromstring(files[key])
            root.find(selector).set(field, new)
            replacement = ET.tostring(root)
        elif key == settings:
            replacement = json.dumps({**original, field: new}).encode()
        else:
            replacement = program[:-1]
        out = BytesIO()
        with ZipFile(out, "w", ZIP_DEFLATED) as altered:
            for name, data in files.items():
                altered.writestr(name, replacement if key == name else data)
        try:
            check(out.getvalue())
        except ValueError:
            continue
        raise AssertionError((key, selector, field))


if __name__ == "__main__":
    exercise(sys.argv[1], sys.argv[2], json.loads(sys.stdin.buffer.read()))
