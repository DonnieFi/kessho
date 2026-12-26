"""Run or verify the fixed synthetic performance checks. All samples stay local."""
import argparse
import json
import math
from pathlib import Path
import re
from statistics import median
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
# Input bytes, SHA-256, minimum median MiB/s, maximum peak KiB.
NATIVE = {
    1024: (16420, "54809096dc45b8420bd35a23987d667210626b76c5b361b67283412a5f507b55", 2, 65536),
    99000: (1584036, "7a5b31ee1d92d472c97524037561b2906652fef39afaf9c40ed10f0839726cbd", 6, 131072),
}
# Input bytes, SHA-256, fixed center pick after 24 alternating orbit keys.
SCENES = {
    4: (27199, "a1d849be525332b44e760b7fae9cd5774e4d3c1a28fe83054d458fdd52838e62", 270),
    384: (2691114, "b598dc8dae0c37b8685e42aa89d162d132eb3e4541d35f194f689925f052b6f0", 49670),
}


def require(condition, field):
    if not condition:
        raise ValueError(field)


def number(value, field, *, allow_zero=False):
    require(type(value) in (int, float) and math.isfinite(value)
            and (value >= 0 if allow_zero else value > 0), f"invalid {field}")
    return value


def limits(label, metrics, bounds):
    for key, cap in bounds.items():
        value = number(metrics[key], key)
        require(value <= cap, f"{label} {key} {value:.2f} exceeds {cap:.2f}")


def native(label, row):
    size, digest, floor, peak = NATIVE[row['moves']]
    require((row['bytes'], row['sha256']) == (size, digest), f"{label} input bytes/sha256")
    require(re.fullmatch(r"[0-9a-f]{64}", row['output']) and row['output_bytes'] > 0,
            f"{label} output")
    samples = row['samples']
    require(len(samples) == 5, f"{label} needs five samples")
    speeds = []
    for sample in samples:
        speed = size / 2**20 / number(sample['seconds'], "seconds")
        require(math.isclose(speed, number(sample['MiB_s'], "MiB_s")), f"{label} MiB_s mismatch")
        speeds.append(speed)
    summary = [min(speeds), median(speeds), max(speeds)]
    require(row['MiB_s_min_median_max'] == summary, f"{label} MiB_s summary")
    require(summary[1] >= floor, f"{label} median MiB_s {summary[1]:.2f} below {floor}")
    high = max(number(s['rss_KiB'], "rss_KiB") for s in samples)
    require(high == row['peak_KiB'], f"{label} peak_KiB mismatch")
    limits(label, row, {"peak_KiB": peak})
    return dict(median_ms=1000*median(s['seconds'] for s in samples), peak_KiB=high)


def viewer(label, row):
    n = row['layers']
    size, digest, line = SCENES[n]
    require((row['bytes'], row['sha256']) == (size, digest), f"{label} input bytes/sha256")
    require(row['moves'] == 256*n, f"{label} moves")
    require(row['line'] == (line if row['webgl'] else 10), f"{label} picked wrong line")
    samples = row['rss_samples_s_kib']
    require(len(samples) >= 2, f"{label} needs RSS samples")
    high = max(number(kib, "RSS", allow_zero=True) for _, kib in samples)
    require(high == row['sample_peak_kib'], f"{label} sample_peak_kib mismatch")
    caps = dict(launch_ms=6000, first_view_ms=3000 if n == 4 else 15000,
                pick_ms=1000 if n == 4 else 2000, source_ms=2000, sample_peak_kib=2621440)
    if row['webgl']:
        require(row['pick_mode'] == ("full" if n == 4 else "sampled"), f"{label} pick_mode")
        require(row['draw_count'] == (1024 if n == 4 else 1200), f"{label} draw_count")
        frames = sorted(number(f, "frame") for f in row['frames_ms'])
        require(len(frames) == 24, f"{label} needs 24 frames")
        require(row['median_ms'] == median(frames), f"{label} median_ms mismatch")
        require(row['p95_ms'] == frames[22], f"{label} p95_ms mismatch")
        caps.update(median_ms=67, p95_ms=150, restore_ms=2000)
    limits(label, row, caps)
    return {key: row[key] for key in caps}


def read(folder):
    document = json.loads((folder / "native-bench.json").read_bytes())
    require(re.fullmatch(r"[0-9a-f]{64}", document['binary']), "binary digest")
    cases = document['cases']
    require(sorted(row['moves'] for row in cases) == sorted(NATIVE), "expected both native cases")
    views = [json.loads(line) for line in (folder / "view-bench.jsonl").read_bytes().splitlines()]
    expected = [(n, gl) for n in SCENES for gl in (False, True)]
    require(all(type(v['webgl']) is bool for v in views) and
            sorted((v['layers'], v['webgl']) for v in views) == expected,
            "expected four distinct scenes")
    identity, costs = {}, {}
    for row in cases:
        label = f"native {row['moves']}"
        costs[label] = native(label, row)
        identity[label] = {key: row[key] for key in ('output', 'output_bytes')}
    for row in views:
        label = f"{'WebGL' if row['webgl'] else 'text'} {row['moves']}"
        costs[label] = viewer(label, row)
        keys = ['cpu', 'system_bytes', 'node', 'chrome']
        if row['webgl']:
            keys.append('renderer')
        identity[label] = {key: row[key] for key in keys}
        require(all(identity[label].values()), f"{label} missing environment")
        if row['webgl']:
            # Older reports timed only the path count, even during reduced resolution motion.
            identity[label]['restore_basis'] = row.get('restore_basis', 'all-paths')
    return identity, costs


def check(folder, baseline=None):
    identity, costs = read(folder)
    if baseline:
        reference, previous = read(baseline)
        for label, fields in identity.items():
            for key, value in fields.items():
                require(value == reference[label][key], f"{label} baseline {key} differs")
        # Demand a meaningful absolute increase as well as a relative slowdown.
        for label, metrics in costs.items():
            noise = (dict(median_ms=1, peak_KiB=12288) if label.startswith("native") else
                     dict(launch_ms=250, first_view_ms=250, pick_ms=100, source_ms=100,
                          restore_ms=250, median_ms=10, p95_ms=20, sample_peak_kib=131072))
            caps = {key: old + max(old*.35, noise[key]) for key, old in previous[label].items()}
            limits(f"{label} vs baseline", metrics, caps)
    return costs


def run(folder):
    for script, filename in [("benchmark", "native-bench.json"), ("view_budget", "view-bench.jsonl")]:
        with (folder / filename).open("xb") as out:
            subprocess.run([sys.executable, "-B", f"tests/{script}.py"], cwd=ROOT,
                           check=True, stdout=out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--output", type=Path, help="write samples to a new private directory")
    mode.add_argument("--verify", type=Path, help="check an existing run without measuring")
    parser.add_argument("--baseline", type=Path, help="also compare with a reviewed local run")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Python assertions must be enabled for benchmark checks")
    try:
        if args.verify:
            costs = check(args.verify, args.baseline)
        elif args.output:
            args.output.mkdir(mode=0o700)
            run(args.output)
            costs = check(args.output, args.baseline)
        else:
            with TemporaryDirectory() as folder:
                run(Path(folder))
                costs = check(Path(folder), args.baseline)
    except KeyError as e:
        parser.exit(1, f"Performance check failed: missing field {e}\n")
    except (OSError, ValueError, TypeError, OverflowError, subprocess.CalledProcessError) as e:
        parser.exit(1, f"Performance check failed: {e}\n")
    for label, metrics in costs.items():
        print(label, *(f"{key}={value:.2f}" for key, value in metrics.items()))
    print("Passed two native and four viewer budgets.")


if __name__ == "__main__":
    main()
