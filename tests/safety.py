"""Linux: local synthetic inputs, no external sample, file or printer."""
import hashlib
import json
import os
from pathlib import Path
import resource
import subprocess
from tempfile import TemporaryDirectory


def limits():
    resource.setrlimit(resource.RLIMIT_AS, (384 << 20, 384 << 20))
    resource.setrlimit(resource.RLIMIT_CPU, (6, 6))


def read(status, raw=b"", name="-"):
    p = subprocess.run(["build/kessho", "--json", "--", name], input=raw,
                       capture_output=True, timeout=10, preexec_fn=limits)
    assert p.returncode == status and not p.stderr, (p.returncode, p.stderr)
    assert len(p.stdout) <= 64 << 20
    j = json.loads(p.stdout)["jobs"][0]
    assert len(j["issues"]) <= 128
    if status == 2:
        assert j["state"] == "invalid" and any(i["severity"] == "error" for i in j["issues"])
    return j


for raw, reason in [
    (b"G1 X0\nG1 X\xfe", "invalid-utf8"),
    (b"PK\x03\x04T0\nG1 E8", "control-byte"),
    (b"\x1f\x8b\x08\x00", "control-byte"),
    (b";\n"*250001, "line-limit"),
    (b"T0\n" + b"SET_CONDITION A=UNKNOWN\n"*5000, "condition-limit"),
    (b"T0\n"*4097, "selection-limit"),
    (b"T0\nM83\n;TYPE:Support\n" + b"G1 E.1\n"*100001, "move-limit"),
    (b"T0\n" + b"; layer_height = 1\n"*129, "metadata-limit"),
    (b"T0\n" + b"BAD\n"*500 + b"SET_CONDITION_END A=X", "unexpected-end"),
]:
    result = read(2, raw)
    assert any(i["code"] == reason for i in result["issues"]), reason
    if reason == "invalid-utf8":
        assert result["issues"][0]["line"] == 2
    del result

malformed = [b"+", b"-inf", b"NaN", b"0x10", b"1e+300", b"--4", b"9"*4090]
for value in malformed:
    j = read(1, b"T0\nM83\nG1 E"+value)
    assert not j["advances_known"] and j["issues"][0]["code"] == "invalid-parameter"
noise = ("結晶"*100 + "\n").encode()
flood = read(1, b"T0\n"+noise*500)
assert len(flood["issues"]) == 128 and flood["suppressed"] >= 372
assert all(len(item["command"].encode()) <= 48 for item in flood["issues"])

with TemporaryDirectory(dir="build") as tmp:
    base = Path(tmp)
    regular = base / "bad ; $(echo data) [x].txt"
    marker = base / "not-created"
    fifo = base / "pipe"
    os.mkfifo(fifo)
    regular.write_text(f'T0\n; T2\n; post_process = {marker}\nRUN_MACRO FILE="{marker}"\n')
    os.chmod(regular, 0o400)
    before = regular.read_bytes()
    assert read(1, name=regular)["sha256"] == hashlib.sha256(before).hexdigest()
    assert regular.read_bytes() == before and not marker.exists()
    link = base / "symlink"
    link.symlink_to(regular.name)
    for path in (base, link, fifo, marker):
        read(2, name=path)
    assert not marker.exists()
print("safety: bounds, hostile text, unknown macros, read-only path, FIFO and symlink")
