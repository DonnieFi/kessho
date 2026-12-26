"""Offline regression gate only. No command parsing, estimates or auto-bless."""
import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def require(label, actual, expected):
    if type(actual) != type(expected) or actual != expected:
        raise ValueError(f"{label}: expected {expected!r}, got {actual!r}")


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def inputs(lock, root):
    require("firmware", lock["firmware"], "unknown")
    if root is None:
        require("slicer", lock["slicer"], "synthetic")
        return [Path("engine/testdata/worked.txt")] * 2
    manifest = root / "manifest.json"
    require("manifest", digest(manifest), lock["manifest_sha256"])
    profile = json.loads(manifest.read_bytes())
    require("slicer", profile["slicer"], lock["slicer"])
    paths = []
    for tag, expected in zip("AB", lock["jobs"], strict=True):
        for name, identity in [("effective.json", lock["profile_sha256"]),
                               ("out/plate_1.gcode", expected["sha256"])]:
            require(f"manifest {tag}/{name}", profile[tag][name], identity)
            require(f"disk {tag}/{name}", digest(root / tag / name), identity)
        paths.append(root / tag / "out/plate_1.gcode")
    return paths


def replay(lock, root=None, tower="profile"):
    paths = inputs(lock, root)
    args = ["build/kessho", "--json", "--tower", tower, "--", *paths]

    def run():
        p = subprocess.run(args, capture_output=True, timeout=30)
        require("native status (partial)", p.returncode, 1)
        require("native stderr", p.stderr, b"")
        return p.stdout

    raw = run()
    if raw != run():
        raise ValueError("non-deterministic receipt bytes")
    report = json.loads(raw)
    for key in ["schema", "rules", "analyzer"]:
        require(key, report[key], lock[key])
    for tag, job, expected in zip("AB", report["jobs"], lock["jobs"], strict=True):
        for key in ("sha256", "state", "tower_basis", "advances_known", "changes_known",
                    "requests_known", "changes", "load_nm", "change_nm", "advance_nm",
                    "part_nm", "tower_nm", "declared_s", "declared_micro_g"):
            require(f"{tag}.{key}", job[key], expected[key])
        for key in ("measured_g", "measured_s", "priced"):
            require(f"{tag}.{key}", job[key], None)
        require(f"{tag}.estimate available", job["estimated_g"] is not None,
                expected["estimate_available"])
        for line, kind, target, pair in expected["anchors"]:
            match = [(e["kind"], e["target"], e["pair"]) for e in job["selections"]
                     if e["line"] == line]
            require(f"{tag}.selection L{line}", match, [(kind, target, pair)])
    for key in ("changes", "change_nm", "advance_nm", "declared_s", "declared_micro_g", "links"):
        require(f"B-A.{key}", report["comparison"][key], lock["comparison"][key])
    return hashlib.sha256(raw).hexdigest()


def selftest():
    example = json.loads(Path("engine/testdata/replay.json").read_bytes())
    result = replay(example)
    for key, value in [("sha256", "0" * 64), ("changes_known", False), ("declared_s", 0)]:
        changed = deepcopy(example)
        changed["jobs"][0][key] = value
        try:
            replay(changed)
        except ValueError as error:
            require("localized drift", str(error).startswith(f"A.{key}:"), True)
        else:
            raise AssertionError(f"drift missed: {key}")
    print("synthetic deterministic replay, digest, certainty and missing-vs-zero:", result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pair", type=Path)
    parser.add_argument("--lock", type=Path)
    parser.add_argument("--tower", choices=["profile", "include", "skip", "unknown"], default="profile")
    options = parser.parse_args()
    if options.pair and options.lock:
        try:
            approved = json.loads(options.lock.read_bytes())
            print("reviewed replay:", replay(approved, options.pair, options.tower))
        except (ValueError, KeyError, OSError, subprocess.TimeoutExpired) as error:
            sys.exit(f"Replay rejected: {error}. Review independent annotations; no updates made.")
    elif options.pair or options.lock or options.tower != "profile":
        parser.error("--pair and --lock are required together")
    else:
        selftest()
