"""Transport tests only. No reference parsing here."""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import subprocess


def run(path, data=None):
    child = subprocess.run(["build/kessho", "--json", str(path)], input=data,
                           capture_output=True, timeout=10)
    assert child.returncode in (0, 1, 2) and not child.stderr, child
    return child.returncode, json.loads(child.stdout)["jobs"][0]


with TemporaryDirectory() as tmp:
    source = Path(tmp) / "a ; $ whitespace"
    # The decimal for X spans two 64 KiB input reads. No newline at EOF.
    fragment = b"; padding\n"*6553 + b"G1 X12.50 E1\r\nG1 Y2"
    source.write_bytes(fragment)
    link = Path(tmp) / "link"
    link.symlink_to(source)
    code, job = run(source)
    assert code < 2 and (code, job) == run("-", fragment)
    assert job["sha256"] == hashlib.sha256(fragment).hexdigest()
    assert job["lines"] == 6555 and job["byte_count"] == len(fragment)
    assert run(link)[0] == run(tmp)[0] == 2
    assert source.read_bytes() == fragment

for raw in [b"\xff", b"\x00", b"a"*4097, b"", b";xyz\n", b"a"*8388609]:
    assert run("-", raw)[0] == 2
for raw in [b"G1 E1e50", b"G1 Xnan", b"G1 X1 X2", b"N9 G1 E1*55", b"G1 F0"]:
    code, job = run("-", raw)
    assert code != 0 and job["issues"][0]["line"] == 1
print("reader: chunked file == pipe; bounds, links, invalid bytes & syntax diagnosed")
