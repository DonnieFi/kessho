"""Opt-in Linux benchmark. One warm-up, five timed CLI runs per corpus."""
import hashlib
import json
import os
from pathlib import Path
from statistics import median
import subprocess
import argparse
from tempfile import TemporaryDirectory
from time import perf_counter_ns


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def run(count, folder):
    source = folder / f"{count}.txt"
    result = folder / f"{count}.json"
    header = b"G21\nG90\nT0\nM83\nG92\n;TYPE:Outer wall\n"
    source.write_bytes(header + b"G1 X1 E.02 F600\nG1 X0 E.02 F600\n"*(count//2))
    raw = {"sha256": digest(source), "bytes": source.stat().st_size,
           "moves": count, "samples": []}
    for i in range(6):
        with result.open("wb") as sink:
            start = perf_counter_ns()
            p = subprocess.Popen(["build/kessho", "--json", source], stdout=sink)
            _, status, usage = os.wait4(p.pid, 0)
            elapsed = (perf_counter_ns()-start)/1e9
            p.returncode = os.waitstatus_to_exitcode(status)
            assert p.returncode == 0
        if not i:
            raw["output"] = digest(result)
            raw["output_bytes"] = result.stat().st_size
            continue
        assert digest(result) == raw["output"]
        raw["samples"].append({"seconds": elapsed, "rss_KiB": usage.ru_maxrss,
                               "MiB_s": raw["bytes"]/2**20/elapsed})
    speeds = [s["MiB_s"] for s in raw["samples"]]
    raw["MiB_s_min_median_max"] = [min(speeds), median(speeds), max(speeds)]
    raw["peak_KiB"] = max(s["rss_KiB"] for s in raw["samples"])
    assert digest(source) == raw["sha256"]
    return raw


def verify(row, folder):
    j = json.loads((folder / f"{row['moves']}.json").read_bytes())["jobs"][0]
    assert j["state"] == "complete" and j["sha256"] == row["sha256"]
    assert j["lines"] == row["moves"]+6 and len(j["moves"]) == row["moves"]
    assert j["timing"]["distance_mm"] == row["moves"]
    assert j["advance_nm"] == j["part_nm"] == 20000*row["moves"]
    assert j["changes"] == 0 and not j["issues"]


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--large", action="store_true", help="measure the 250,000-move boundary")
counts = [250000] if parser.parse_args().large else [1024, 99000]
with TemporaryDirectory(dir="build") as tmp:
    root = Path(tmp)
    rows = [run(n, root) for n in counts]
    for row in rows:
        verify(row, root)
    print(json.dumps(dict(binary=digest(Path("build/kessho")), cases=rows), indent=2))
