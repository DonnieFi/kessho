"""Black-box interoperability test. Only run via tools/differential."""
from math import isclose
from pathlib import Path
import json
import runpy
import subprocess

reference = runpy.run_path("/reference.py")["GcodeInterpreter"]
cases = {
    "3-4-5": "M83\nG1 X3 Y4 E1 F600\nG1 Y14 E2",
    "absolute": "M82\nG1 X12 E1.2 F1200\nG1 X18 Y8 E2.1",
    "relative": "M83\nG91\nG1 X12 E1.2 F1200\nG1 X6 Y8 E.9",
    "negative": "M83\nG1 X-4 Y-3 E1.25 F600\nG1 X-2 Y8 E.125 F300",
    "retract": "M83\nG1 X12 E2 F600\nG1 E-1\nG1 E.7\nG1 X17 E1.3",
    "reset": "M82\nG1 X12 E2 F600\nG92 E0\nG1 X17 E1",
    "two tools": "M83\nG1 X12 E2 F600\nT1\nG1 X17 E1\nT0\nG1 X19 E.25",
}

for name, fragment in cases.items():
    sample = Path("synthetic.txt")
    sample.write_text("G21\nG90\nT0\nG92 X0 Y0 Z0 E0\n;TYPE:Inner wall\n" + fragment + "\n")
    interpreter = reference()
    interpreter.load(str(sample))
    other = interpreter.get_result()
    job = json.loads(subprocess.check_output(["/kessho", "--json", str(sample)]))["jobs"][0]
    assert job["advances_known"] and job["motion_known"]
    for t, mm in zip(job["tools"], other["extrusion_length"], strict=True):
        assert isclose(t["advance_nm"]/1e6, mm, rel_tol=0, abs_tol=1e-6), (name, t, mm)
    path = [m[endpoint] for m in job["moves"] for endpoint in ("from_nm", "to_nm")]
    for axis in "xyz":
        for f in (min, max):
            key = f.__name__ + axis.upper()
            found = f(p[axis] for p in path)/1e6
            assert isclose(found, other["travel_area"][key], abs_tol=1e-6), (name, key, found, other)
    # Only compare F-based durations for planar extrusion moves without
    # separate extruder travel; neither result models actual wall time.
    if name in ("3-4-5", "absolute", "relative", "negative"):
        assert isclose(60*other["total_time"], job["timing"]["feed_s"], abs_tol=1e-6), name
    print(name, other["travel_area"], other["extrusion_length"], "ok")
