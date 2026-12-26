"""Use synthetic bytes in CI. Test native transport and comparison, no parser."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def call(args, data=b"", status=1):
    p = subprocess.run(["build/kessho", *args], input=data, capture_output=True, timeout=10)
    assert p.returncode == status and not p.stderr, p
    return p.stdout


with TemporaryDirectory() as folder:
    a, b = Path(folder) / "a", Path(folder) / "b"
    left = b"T0\nM83\n;TYPE:Support\nG1 E0"
    right = Path("engine/testdata/worked.txt").read_bytes()
    a.write_bytes(left)
    b.write_bytes(right)
    wire = call(["--json", a, b])
    assert wire == call(["--json", a, b])
    assert wire == call(["--json", "--pair-stdin", str(len(left))], left+right)
    assert wire == call(["--json", "-", b], left)
    d = json.loads(wire)["comparison"]
    assert d["changes"] == 1 and d["advance_nm"] == 3250000
    assert d["declared_s"] is None and d["priced"] is None
    assert d["links"] == []
    reverse = json.loads(call(["--json", b, a]))["comparison"]
    assert reverse["advance_nm"] == -d["advance_nm"]
    same = json.loads(call(["--json", b, b]))["comparison"]
    assert same["same_bytes"] and same["changes"] == 0
    text = call([a, b])
    assert b"B - A" in text and b"advance 3.25 mm" in text and b"No justified winner" in text
    broken = json.loads(call(["--json", b, "-"], b"PK\x03\x04", 2))
    assert broken["comparison"]["changes"] is None and broken["jobs"][0]["advance_nm"] == 3250000
    assert left == a.read_bytes() and right == b.read_bytes()
print("comparison: order, zero, identical, invalid peer, file/pipe/framed parity")

# Framed stdin keeps a usable side when the other exceeds a resource cap.
peer = b"T0\nM83\n;TYPE:Support\n" + b"G1 E.1\n"*250001
wire = call(["--json", "--pair-stdin", str(len(peer))], peer+right, 2)
report = json.loads(wire)
bad, good = report["jobs"]
assert bad["issues"][-1]["code"] == "move-limit" and bad["issues"][-1]["line"] == 250004
assert not bad["moves"] and not bad["advances_known"] and good["advance_nm"] == 3250000
assert report["comparison"]["advance_nm"] is None
wire = call(["--json", "--pair-stdin", str(len(right))], right + b"x"*((16 << 20)+1), 2)
good, bad = json.loads(wire)["jobs"]
assert good["advance_nm"] == 3250000 and bad["state"] == "invalid" and not bad["sha256"]
