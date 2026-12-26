"""Private, opt-in Linux integration benchmark. Not a product dependency."""
from pathlib import Path
from time import monotonic
import json
import subprocess


def tree_kib(pid):
    children = set()
    root = Path("/proc") / str(pid)
    try:
        rows = (root / "status").read_text().splitlines()
        rss = sum(int(r.split()[1]) for r in rows if r.startswith("VmRSS:"))
        for path in (root / "task").glob("*/children"):
            try:
                children.update(path.read_text().split())
            except (ProcessLookupError, FileNotFoundError):
                pass
    except (ProcessLookupError, FileNotFoundError):
        return 0
    return rss + sum(tree_kib(child) for child in children)


def measure(layers, mode):
    with subprocess.Popen(["node", "workbench/benchmark.mjs", str(layers), mode],
                          stdout=subprocess.PIPE) as p:
        samples = []
        start = monotonic()
        while p.poll() is None:
            samples.append([round(monotonic()-start, 3), tree_kib(p.pid)])
            try:
                p.wait(timeout=.08)
            except subprocess.TimeoutExpired:
                pass
        assert p.returncode == 0, (layers, mode)
        row = json.load(p.stdout)
    row["rss_samples_s_kib"] = samples
    row["sample_peak_kib"] = max(s[1] for s in samples)
    return row


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--large", action="store_true", help="measure the 960-layer Studio job")
    layers = (960,) if parser.parse_args().large else (4, 384)
    for mode in ("view", "text"):
        for n in layers:
            print(json.dumps(measure(n, mode)), flush=True)
