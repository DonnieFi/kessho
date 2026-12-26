# Interactive budget · local Linux proof

Not a GPU guarantee or a real-job acceptance test. Before measuring, set
these local goals: launch ≤6 s, first responsive job ≤3 s small / ≤15 s large,
median interactive frame ≤67 ms, p95 ≤150 ms, restore every path within
2 s, pick ≤1 / 2 s, exact source access ≤2 s and sampled aggregate peak
resident memory ≤2.5 GiB. Wrong source or receipt identity always fails.

After [setup](../workbench), run from the repository root:

```sh
python3 -B tests/view_budget.py > "$NEW_PRIVATE_RESULTS"
```

Redirect to a fresh private path outside Git. Each case opens a fresh
sandboxed Chrome at 1600×1000. Synthetic (never print): two logical tools
alternating every layer, four or 384 square perimeters of 256 segments.

| Moves | Synthetic SHA-256 |
| --- | --- |
| 1,024 | `a1d849be525332b44e760b7fae9cd5774e4d3c1a28fe83054d458fdd52838e62` |
| 98,304 | `b598dc8dae0c37b8685e42aa89d162d132eb3e4541d35f194f689925f052b6f0` |

Record input to first displayed frame including native analysis and transfer.
Time 24 alternating orbit keys with animation frames plus WebGL pixel
readback; p95 is sample 23 in ascending order. Pick at the selected
segment, require its original source ID and exact text, then wait for all
instances and read back again. Repeat both inputs with WebGL disabled:
use the keyboard-capable path list, verify source and the final line via
direct jump. The verification harness never calculates material or emits
a replacement receipt. Raw observations stay private. Linux /proc is
sampled approximately every 80 ms from a separate process; sum RSS of
the Node tree, including native analyzer and browser descendants. Shared
pages can be counted twice, brief peaks can be missed, VRAM is excluded.

## Results

AMD Ryzen 5 3600, 16 GiB class host, Node 26.15.1, Chrome 159.0.8154.112
headless **ANGLE SwiftShader**, not a hardware GPU benchmark. Milliseconds
unless specified. First fixed-scene run after optimization:

| Moves | Mode | Open job | Median / p95 | Restore | Pick | Source | Peak MiB |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,024 | WebGL2 | 288 | 45.7 / 49.0 | 5 | 112 | 30 | 1,297 |
| 98,304 | WebGL2 | 2,677 | 22.0 / 25.1 | 1,368 | 88 | 28 | 1,793 |
| 1,024 | text | 79 | — | — | 35 | 31 | 1,168 |
| 98,304 | text | 2,622 | — | — | 45 | 30 | 1,910 |

This does **not** say more data is faster. For >12,000 visible paths,
load or interact with a marked lower-resolution preview of about 1,200
original segments plus the selected path, not connected simplification
chords. Restore full resolution and all instances after 220 ms idle.
Large views use a closed, indexed 14-vertex rounded-prism approximation;
disable multisampling above 50,000 paths per job. The small scene stays at
full resolution even while dragging. The large synthetic pick on L49670
resolved to the exact original line from the sampled view. Source-only
access requires no GPU and never samples.

Initial large-scene misses: 74.5 ms median / 2,316 ms restore. Earlier
vertex rejection and a coarser interim view improved those to 36.6 /
2,194 ms. Removing redundant poles/seams and reducing antialiasing on
large views brought restoration within budget. Absolute timings vary with
load. These tests do not bound simultaneous pairs of maximum-size inputs,
very long untrusted lines, device drivers, integrated GPU memory or all
possible occlusion patterns.

A separate repeat met the same thresholds: the large WebGL scene opened
in 2,606 ms, median 21.6 ms, p95 25 ms, restoration 1,348 ms. The same
sampled L49670 and the same fallback L10 were selected. Across all eight
post-optimization measurements, the maximum sampled tree stayed below
2 GiB. Launch time was <400 ms in each of these sessions.
