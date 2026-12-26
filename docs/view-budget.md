# Performance checks on Linux

After [building the analyzer and installing the workbench](setup.md), run
the synthetic gate on an idle machine. It uses no printer or external jobs.

```sh
tools/check-performance
```

A successful run prints six summaries and discards temporary samples.
The command exits nonzero on a threshold breach, missing measurement,
wrong source selection or failed benchmark. Keep any retained samples
private. These tests describe one machine and two synthetic scenes. The
[real-export checks](verification.md) cover different evidence.

## Budgets

| Metric | Small | Large |
| --- | ---: | ---: |
| Native moves | 1,024 | 99,000 |
| Minimum median input throughput | 2 MiB/s | 6 MiB/s |
| Maximum native peak RSS | 64 MiB | 128 MiB |
| Viewer moves | 1,024 | 98,304 |
| Maximum browser launch | 6 s | 6 s |
| First view, including analysis and transfer | 3 s | 15 s |
| WebGL median / p95 frame time | 67 / 150 ms | 67 / 150 ms |
| WebGL full restoration | 2 s | 2 s |
| Pick | 1 s | 2 s |
| Source jump | 2 s | 2 s |
| Sampled aggregate viewer RSS | 2.5 GiB | 2.5 GiB |

The native limits leave headroom against the [historical CLI
measurements](verification.md#native-end-to-end-baseline), including launch
overhead for the short input. The existing [native harness](../tests/benchmark.py)
warms up each file, then times five processes through full JSON output.
It checks replay bytes, source hashes, counts, distance and advances.
The [gate](../tests/performance.py) recomputes throughput, peak RSS and
frame statistics from raw observations. Limits are inclusive.

## Larger jobs in Studio

Run these separately from the six fixed regression cases. Both use only
generated inputs. Set `KESSHO_CHROMIUM_EXECUTABLE` to an absolute path
when using Chromium.

```sh
python3 -B tests/benchmark.py --large
python3 -B tests/view_budget.py --large
```

The native profile exercises exactly 250,000 moves. The Studio profile
imports 245,760 drawable moves across 960 layers with inert comments to
cross both 8 MiB and 250,000 lines. Check the full-detail restore time
as well as first view. Studio samples during motion, then restores the
full model when idle. The browser profile verifies the selected source
line, source text and digest in WebGL and text modes. The separate
[paired test](../workbench/test/large.test.mjs) exercises two full
250,000-record receipts with sparse geometry.

One Linux run on a Ryzen 7 PRO 8840HS with Node 26.13.1, Chromium
159.0.8154.112 and ANGLE SwiftShader measured the following.

| Profile | Throughput or latency | Peak RSS |
| --- | --- | --- |
| Native 250,000 | 14.70 MiB/s median across five runs | 129,580 KiB |
| Studio WebGL | 3.39 s to first view, 3.02 s to restore after pick | 2,088,644 KiB sampled |
| Studio text | 3.10 s to first view | 2,049,484 KiB sampled |

The 8,963,383-byte WebGL case drew 1,200 strands during orbit. Median
and p95 frame times were 33.35 and 37.10 ms. Picking line 124,550 took
94 ms and jumping to line 250,629 took 60 ms. These are observations on
one synthetic plate. They do not set new limits for the fixed gate.

### Larger slicer exports

For a real-file check, lay [Vortex 42](setup.md#reproduce-the-vortex-demo)
flat, scale it uniformly to 160% and request 0.15 mm layers, 20% infill
and supports. All four [local targets](slicer-comparison.md) received the
same 67.2 × 67.2 × 14.72 mm pose. In one run the CC2 exports contained
171,406 and 171,657 moves. The P1S exports contained 172,977 and 162,182.
The previous reader rejected all four at its move limit. Studio opened
both pairs, reached the final layer on side B and selected the matching
source instruction and file digest. All four exports had 98 layers and
partial analysis. Slicer reruns can change the exact counts.

## Comparing revisions

For a local comparison, measure a known-good build in a new directory.
Review its results before using them as a reference. Then rebuild the
candidate and run the second command under the same conditions.

```sh
tools/check-performance --output .local/perf-reference
tools/check-performance --output .local/perf-candidate --baseline .local/perf-reference
```

Each directory holds `native-bench.json` and `view-bench.jsonl`. An existing
directory is never overwritten. To check saved reports without launching a
browser, use `tools/check-performance --verify .local/perf-candidate`.
This checks the recorded observations. It cannot repeat live byte or pixel checks.
The optional `--baseline` also works with `--verify`. Both runs must pass
absolute limits and match CPU description, system memory, Node and browser
versions, WebGL renderer, restoration method and native receipt hashes and sizes. Re-establish
a reference after an intentional output change or environment upgrade.

Relative checks fail when a cost increases by **more than 35%** and exceeds
the following noise allowance. Native median elapsed time gets 1 ms and
native peak RSS gets 12 MiB. Viewer launch, opening and restoration get
250 ms each, pick and source jump 100 ms each, median and p95 frames
10 ms and 20 ms respectively, and sampled aggregate RSS 128 MiB.
These allowances handle ordinary run variation. Investigate a breach on
the same idle machine and keep the original evidence.

## What the viewer measures

[The harness](../tests/view_budget.py) uses four fresh sandboxed browser
windows at 1600×1000. Two logical tools alternate across four or 384
square perimeters of 256 segments. The fixtures are synthetic and must
never be printed.

| Moves | Synthetic SHA-256 |
| --- | --- |
| 1,024 | `a1d849be525332b44e760b7fae9cd5774e4d3c1a28fe83054d458fdd52838e62` |
| 98,304 | `b598dc8dae0c37b8685e42aa89d162d132eb3e4541d35f194f689925f052b6f0` |

The [browser benchmark](../workbench/benchmark.mjs) times 24 alternating
orbit keys with animation frames and WebGL pixel readback. The p95 is
sample 23 in ascending order. The small scene draws 1,024 strands and
picks L270. The large preview draws 1,200 original strands and picks
L49670. Restoration must finish motion, draw every instance and complete
a readback. With WebGL disabled, the path list must select L10 in each
scene. Every case checks the selected source text, jumps to the final
line and verifies the complete input digest. The harness samples Linux
`/proc` approximately every 80 ms and sums RSS across the Node process
tree including the analyzer and browser. Shared pages can count twice,
short peaks can be missed and VRAM is excluded.

## Running the regression controls

`python3 -B tests/test_performance.py` exercises both valid and deliberately
broken reports offline. The gate runs these controls automatically. The workbench suite also counts full-list visits
during a [64-layer seek test](../workbench/test/seek-budget.test.mjs),
so a whole-job scan on every layer fails even on fast machines.

The [CI template](ci/blood.yml) runs the report tests on each enabled
build. Select the performance option on a manual dispatch or set
`KESSHO_PERFORMANCE=enabled` to run the full gate on a suitable runner.
Hosted PR builds still require `KESSHO_HOSTED_CI=enabled`.

## Earlier results before Studio

The following observations predate the current viewer. The original
restoration timer checked path count and detail. The new timer also waits
for motion to end, including on software renderers at reduced resolution.

AMD Ryzen 5 3600, 16 GiB class host, Node 26.15.1, Chrome 159.0.8154.112
headless **ANGLE SwiftShader**. The first run after optimization used
software rendering. Times below are milliseconds.

| Moves | Mode | Open job | Median / p95 | Restore | Pick | Source | Peak MiB |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,024 | WebGL2 | 288 | 45.7 / 49.0 | 5 | 112 | 30 | 1,297 |
| 98,304 | WebGL2 | 2,677 | 22.0 / 25.1 | 1,368 | 88 | 28 | 1,793 |
| 1,024 | text | 79 | — | — | 35 | 31 | 1,168 |
| 98,304 | text | 2,622 | — | — | 45 | 30 | 1,910 |

The two scenes used different rendering strategies. The earlier viewer
showed about 1,200 original segments during interaction above 12,000 paths,
including the selected path. It restored all instances after 220 ms idle.
The small scene drew all paths even while dragging. The large synthetic pick on L49670
resolved to the exact original line from the sampled view. Source-only
access requires no GPU and never samples.

The large scene initially took 74.5 ms per frame at the median and
2,316 ms to restore. Earlier
vertex rejection and a coarser interim view improved those to 36.6 /
2,194 ms. Removing redundant poles/seams and reducing antialiasing on
large views brought restoration within budget. Absolute timings vary with
load. These tests do not bound simultaneous pairs of maximum-size inputs,
very long untrusted lines, device drivers, integrated GPU memory or all
possible occlusion patterns.

On a separate run, the large WebGL scene opened in 2,606 ms. The median
was 21.6 ms, p95 was 25 ms and full restoration took 1,348 ms. The same
sampled L49670 and the same fallback L10 were selected. Across all eight
post-optimization measurements, the maximum sampled tree stayed below
2 GiB. Launch time was <400 ms in each of these sessions.
