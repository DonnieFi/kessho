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

for raw in [b"\xff", b"\x00", b"a"*4097, b"", b";xyz\n"]:
    assert run("-", raw)[0] == 2
for raw in [b"G1 E1e50", b"G1 Xnan", b"G1 X1 X2", b"N9 G1 E1*55", b"G1 F0"]:
    code, job = run("-", raw)
    assert code != 0 and job["issues"][0]["line"] == 1
print("reader: chunked file == pipe; bounds, links, invalid bytes & syntax diagnosed")

# Exact byte and line boundaries with plausible line lengths. Keep the final
# motion at EOF so an off-by-one cannot silently turn into an accepted prefix.
def padded(lines, size):
    start = b"T0\nM83\n;TYPE:Support\n"
    end = b"G1 E1"
    rows = lines - 4
    width, extra = divmod(size - len(start) - len(end), rows)
    return start + (b";" + b"x"*(width-2) + b"\n")*(rows-extra) + (
        b";" + b"x"*(width-1) + b"\n")*extra + end


raw = padded(500000, 16 << 20)
assert len(raw) == 16 << 20
status, job = run("-", raw)
assert status == 0 and job["moves"][0]["line"] == job["lines"] == 500000
assert job["sha256"] == hashlib.sha256(raw).hexdigest()
with TemporaryDirectory() as tmp:
    path = Path(tmp) / "large"
    path.write_bytes(raw)
    assert run(path) == (status, job)
    path.write_bytes(raw + b"\n")
    for result, bad in [run(path), run("-", raw + b"\n")]:
        assert result == 2 and bad["issues"][-1]["code"] == "unreadable-or-oversize"
        assert not bad["sha256"] and bad["byte_count"] == 0
print("reader: exact 16 MiB and 500,000 lines, no digest for oversized prefixes")
