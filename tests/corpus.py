"""Check the native engine against projections written before implementation."""
import json
from pathlib import Path
import subprocess

data = Path("engine/testdata")


def analyze(raw):
    r = subprocess.run(["build/kessho", "--json", "-"], input=raw,
                       capture_output=True, timeout=5)
    assert r.returncode in (0, 1) and not r.stderr, r
    return json.loads(r.stdout)


def matches(expected, actual, path="root"):
    if isinstance(expected, dict):
        for key, value in expected.items():
            matches(value, actual[key], f"{path}.{key}")
    elif isinstance(expected, list):
        assert len(expected) == len(actual), (path, len(expected), len(actual))
        for i, value in enumerate(expected):
            matches(value, actual[i], f"{path}[{i}]")
    else:
        assert expected == actual, (path, expected, actual)


matches(json.loads((data / "worked.expected.json").read_bytes()),
        analyze((data / "worked.txt").read_bytes()))

cases = json.loads((data / "cases.json").read_bytes())
for c in cases:
    job = analyze("\n".join(c["lines"]).encode())["jobs"][0]
    if "changes" in c:
        if c["changes"] is None:
            assert not job["changes_known"], c["case"]
        else:
            assert job["changes"] == c["changes"], c["case"]
    if "issue" in c:
        assert c["issue"] in [[i["line"], i["code"]] for i in job["issues"]], c["case"]
    if "advances_mm" in c:
        assert job["advances_known"]
        assert [t["advance_nm"] for t in job["tools"]] == [x*10**6 for x in c["advances_mm"]], c["case"]
    if "events" in c:
        assert [e["kind"] for e in job["selections"]] == c["events"], c["case"]
    assert job["measured_g"] is None and job["measured_s"] is None
print(f"native: worked projection + {len(cases)} synthetic traces")
