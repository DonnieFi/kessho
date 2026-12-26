"""The command-line contract is independent of the renderer."""
from pathlib import Path
import json
import subprocess


def call(args, data, status):
    p = subprocess.run(["build/kessho", *args], input=data, capture_output=True, timeout=10)
    assert p.returncode == status and not p.stderr, (args, p.returncode, p.stderr)
    return p.stdout


fixture = Path("engine/testdata/worked.txt")
before = fixture.read_bytes()
for mode in ("--json", "--text"):
    baseline = call([mode, str(fixture)], b"", 1)
    assert call([mode, "-"], before, 1) == baseline == call([mode, str(fixture)], b"", 1)
    if mode == "--json":
        j = json.loads(baseline)["jobs"][0]
        assert j["state"] == "partial" and j["issues"][0]["severity"] == "warning"
        assert j["changes"] == 1 and j["advance_nm"] == 3250000
    else:
        assert b"L19 layer 1 change T1" in baseline and b"Measurements: unknown" in baseline
assert fixture.read_bytes() == before
complete = call(["--json", "-"], b"T0\nM83\nG92\n;TYPE:Inner wall\nG1 X5 E1 F600", 0)
assert json.loads(complete)["jobs"][0]["state"] == "complete"
for raw in (b"", b"PK\x03\x04", b"not a job", b"; comments only"):
    j = json.loads(call(["--json", "-"], raw, 2))["jobs"][0]
    assert j["state"] == "invalid" and any(d["severity"] == "error" for d in j["issues"])
for flags in (["--price", "0:CAD:-1"], ["--price", "1:CAD:2", "--price", "1:USD:2"],
              ["--tower", "yes"], ["--no-such-option"]):
    p = subprocess.run(["build/kessho", *flags, "-"], input=before, capture_output=True, timeout=5)
    assert p.returncode == 2 and not p.stdout and b"usage:" in p.stderr
print("cli: statuses, read-only file == stdin, deterministic text/JSON, rejected options")
