"""Test only: match a priced Mark 01 receipt to separately sealed annotations.

No G-code input, no parser, no reference writer. Do not produce an oracle
from the receipt. Decimal strings are the reviewer's per-channel high-water
reference, not the reader's retraction algorithm.
"""
from collections import Counter
from decimal import Decimal
from itertools import groupby
import json
from math import isclose
from pathlib import Path
import sys

from replay import require


def nm(mm):
    value = Decimal(mm) * 1_000_000
    if not value.is_finite() or value != value.to_integral_value():
        raise ValueError("expected finite millimetres with nanometre resolution")
    return int(value)


def verify(tag, job, ref):
    def check(field, actual, expected):
        require(f"{tag}.{field}", actual, expected)

    for name in ("sha256", "lines", "declared_s"):
        check(name, job[name], ref[name])
    for name in ("requests_known", "advances_known", "changes_known"):
        check(name, job[name], True)
    for name in ("measured_g", "measured_s"):
        check(name, job[name], None)
    check("state", job["state"], "partial")
    check("suppressed", job["suppressed"], 0)
    check("motion gap", job["motion_known"], False)
    check("basis", job["tower_basis"], "profile-include")
    check("tower", [[b["line"], b["end_line"]] for b in job["branches"]], ref["tower"])
    for branch in job["branches"]:
        check(f"branch L{branch['line']}", (branch["label"], branch["outcome"]), ("WIPE_TOWER", "include"))

    layers = job["layers"]
    check("layers", len(layers), 16 if tag == "A" else 80)
    for number, layer in enumerate(layers, 1):
        check(f"layer {number}", (layer["id"], layer["z_nm"]), (number, number*200_000))
    picks = job["selections"]
    check("pairs", len(picks), 2*len(ref["selections"]))
    for pair, confirm, exp in zip(picks[::2], picks[1::2], ref["selections"], strict=True):
        line, mate, previous, target, layer, z, kind, length, branch = exp
        check(f"request L{line}", [pair[k] for k in ("line", "pair", "previous", "target",
              "layer", "branch", "kind", "request_nm", "source")],
              [line, mate, previous, target, layer, branch, "load" if kind == "initial" else kind,
               nm(length), "M6211"])
        check(f"confirmation L{mate}", [confirm[k] for k in ("line", "pair", "kind", "target",
              "request_nm", "source")], [mate, line, "confirm", target, None, "T"])
        if layer:
            check(f"selection height L{line}", layers[layer-1]["z_nm"], nm(z))

    moves = (m for m in job["moves"] if m["e_nm"] is not None)
    for m, (line, tool, delta, fresh) in zip(moves, ref["terms"], strict=True):
        check(f"E at L{line}", (m["line"], m["tool"], m["e_nm"], m["advance_nm"]),
              (line, tool, nm(delta), nm(fresh)))
    advances = (m for m in job["moves"] if m["advance_nm"])
    groups = groupby(advances, lambda m: (m["tool"], m["layer"], m["feature"]))
    buckets = Counter()
    for (key, group), expected in zip(groups, ref["features"], strict=True):
        tool, layer, feature, first, last, qty = expected
        events = list(group)
        check(f"feature L{first}", (key, events[0]["line"], events[-1]["line"],
              sum(m["advance_nm"] for m in events)), ((tool, layer, feature), first, last, nm(qty)))
        buckets[layer, tool, feature] += nm(qty)

    check("preamble", job["unlayered_nm"], sum(q for (n, _, _), q in buckets.items() if not n))
    count = 0
    for layer in layers:
        n = layer["id"]
        for b in layer["buckets"]:
            key = n, b["tool"], b["feature"]
            check(f"bucket {key}", b["advance_nm"], buckets.pop(key, None))
            count += 1
        check(f"subtotal {n}", layer["advance_nm"], sum(b["advance_nm"] for b in layer["buckets"]))
    check("omitted buckets", [k for k in buckets if k[0]], [])
    check("advance", job["advance_nm"], nm(ref["sum_mm"]))
    check("tools", [t["id"] for t in job["tools"]], [0, 1])
    for t in job["tools"]:
        key = str(t["id"])
        for field, name in (("advance", "commanded"), ("debt", "debt"), ("change", "requests"),
                            ("positive", "positive"), ("retracted", "retracted")):
            check(f"T{key} {field}", t[field+"_nm"], nm(ref[name+"_mm"].get(key, "0")))
        check(f"T{key} recovered", t["positive_nm"]-t["advance_nm"], t["recovered_nm"])
        check(f"T{key} debt", t["retracted_nm"]-t["recovered_nm"], t["debt_nm"])
        check(f"T{key} price basis", (t["currency"], t["price_per_kg"]), ("CAD", 20.0))
    for field, name in (("estimated_g", "estimated_grams"), ("priced", "estimated_CAD")):
        check(field, isclose(job[field], float(ref[name]), rel_tol=1e-10), True)
    print(f"{tag}: {len(ref['terms'])} E words, {len(ref['features'])} spans, "
          f"{len(picks)//2} pairs, {len(job['branches'])} towers, {len(layers)} layers, {count} bins")


def main(directory, receipt):
    lock = json.loads((directory / "replay.lock.json").read_bytes())
    result = json.loads(receipt.read_bytes())
    for key in ("schema", "analyzer", "rules"):
        require(key, result[key], lock[key])
    for tag, job, approved in zip("AB", result["jobs"], lock["jobs"], strict=True):
        ref = json.loads((directory / f"{tag}.expected.json").read_bytes())
        require(f"{tag} annotated identity", ref["sha256"], approved["sha256"])
        for field in ("sha256", "changes", "change_nm", "load_nm", "part_nm", "tower_nm",
                      "advance_nm", "declared_micro_g", "declared_s"):
            require(f"{tag}.{field}", job[field], approved[field])
        verify(tag, job, ref)
    comparison = result["comparison"]
    for key, value in lock["comparison"].items():
        require("comparison." + key, comparison[key], value)
    require("direction", comparison["direction"], "B - A")
    require("currency", comparison["currency"], "CAD")
    a, b = result["jobs"]
    for key in ("tower_nm", "part_nm", "support_nm", "estimated_g", "priced"):
        require("delta." + key, comparison[key], b[key] - a[key])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: python3 -B tests/reconcile.py ANNOTATIONS PRICED_RECEIPT")
    try:
        main(*map(Path, sys.argv[1:]))
    except (OSError, ValueError, KeyError, TypeError, IndexError, ArithmeticError) as error:
        sys.exit(f"Reconciliation rejected: {error}")
