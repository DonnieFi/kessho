# Verification boundary

## Local slicer comparison

After [installing the optional slicers](setup.md#install-the-cc2-and-p1s-slicers),
run `KESSHO_TEST_SLICERS=1 node --test workbench/test/external.test.mjs`.
The opt-in tests run the four real engine and printer combinations, check
saved project and G-code identities, and exercise rejection of silent
mesh repair. They also run [a 12-job matrix](matrix.md), reopen the
project and replace just one side of a comparison. With
`KESSHO_TEST_SLICERS=1 tools/check-workbench`, the installed engine
tests run separately from the larger memory and browser cases.
The [browser cases](../workbench/test/multislice.test.mjs)
use short synthetic exports through the native reader to check atomic
pair acceptance, profile changes, layers, source selection and partial
results. The [bridge cases](../workbench/test/pocket-compare.test.mjs)
exercise independent navigation for single-colour jobs. Private models and
exports are excluded. See [the controlled example](slicer-comparison.md#one-controlled-example).

## Studio source preview

From a [clean setup](setup.md), run `tools/check` and `tools/check-workbench`.
The original Studio reference run passed 89 native tests, 11,110 selection/condition
traces, and both Tear properties. With the [local preset](setup.md#reproduce-the-vortex-demo)
all 56 workbench tests ran; three slicer tests skip when it is absent.
The [hosted CI example](ci/blood.yml) requires opt-in for PR runs. These are checks of plans, not physical prints.

The two reference exports from ElegooSlicer and five Cura / PrusaSlicer
controls all produced **partial** receipts. The independent comparison
checked the original file identities, layer and feature attribution,
declared versus derived quantities, and unknowns. The S7 input has an
unresolved tool origin, so the UI cannot present a complete total.
The reference jobs are not part of the distribution.

### Studio 0.1.0 preview 1

The follow-up run passed 95 native tests, three properties over 128 seeds
each, the 11,110 traces and all four Tear properties. The default browser run
passed 60 tests. The three tests that require the pinned PrusaSlicer preset
passed separately on Debian 13. The two Vortex 42 plans reproduced 46 and
61 layers and a 391-second difference in slicer estimates. The CC2 pair
reproduced its original replay digest. The CLI and viewer exported identical
priced JSON and the independent ledger matched both jobs.

For the 99,000-move [synthetic input](../tests/benchmark.py), median time
from launching the CLI through JSON output fell from 114.0 to 94.6 ms
against `3f9e836`. Each build ran once to warm up and 12 times on the same
logical CPU, alternating order. Output bytes matched. On a Radeon 780M,
48 layer changes after warm-up in a 98,304-move scene created zero WebGL
buffers, down from 288. The calls uploaded 1,880 bytes instead of 2,327,000.
Across three paired runs, median time through pixel readback remained about
33 ms. The [scrubbing test](../workbench/test/scrubbing.test.mjs) holds
the first frame for 300 ms to exercise a slow compositor. It checks the
exact selected source line in all 13 preview draws, zero extra buffers
after warm-up and restoration of all 12,800 paths at idle. A 500 ms
pointer hold verifies that selection uses the preview visible on press.
This covers a race found while investigating a 1,483 ms pick in the large
software-rendered scene. An idle redraw could switch to full geometry
between press and release. The benchmark now compares both detail levels.

One small SwiftShader run reached a 65 ms p95, above the local relative
limit of 55.6 ms and within the 150 ms absolute budget. During a concurrent
build, the 1,024-move native case took 4.09 ms at the median against a
2.95 ms relative limit. The same binary took 1.70, 1.73 and 2.09 ms
in isolation. Both checks passed three repeats with the original limits.
See [timing methodology](view-budget.md)
for what these synthetic checks measure.

### Studio 0.1.0 previews 2 and 3

[Preview 2](https://github.com/DonnieFi/kessho/releases/tag/v0.1.0-preview.2)
introduced the [same-pose slicer pairs](slicer-comparison.md) for CC2 and
P1S. [Preview 3](https://github.com/DonnieFi/kessho/releases/tag/v0.1.0-preview.3)
added the matrix, saved revisions, larger exports and qualified P1S curves.
Its local release checks passed 115 native tests, nine [Tear properties](#generated-invariants)
and six [performance checks](view-budget.md). The 90 distinct workbench
cases comprised 81 regular passes, five installed-engine passes and four
preset cases that skipped on the host and passed on Debian 13. The reference
pair reproduced preview 2’s JSON and text reports byte for byte.

#### What a partial report can mean

We checked the saved [12 flat Vortex exports](matrix.md#example-from-vortex-42)
and four more at 160% scale. All 16 reports were partial. We matched the
recorded unsupported arcs to the original G-code lines and the surrounding
slicer comments.

| Exports | Unsupported arcs listed per report | Where the listed arcs occurred |
| --- | ---: | --- |
| 8 CC2 | 1 | End routine |
| 8 P1S | 8 | Nozzle wipe during startup |

These counts cover the reported warnings in this sample. All eight P1S
reports also had suppressed findings. A routine label alone cannot establish
that later moves are fully resolved. An unknown state can persist into the
model. The P1S exports still leave channel history and fresh material use
unknown. No physical print was measured.

The sections below retain the development experiments and their original
scope, not a claim that every checkout will reproduce the timings.

## Workshop and comparison checks

Run the regular tests from [setup](setup.md) first. With the CC2 and P1S
engines installed and the original [Vortex model](setup.md#reproduce-the-vortex-demo)
generated, these commands work offline without the private badge pair.

```sh
tools/install-slicers --check
KESSHO_TEST_SLICERS=1 tools/check-workbench
node workbench/verify-adapters.mjs --native
node workbench/verify-scenarios.mjs --native
node workbench/verify-frontier.mjs --native
node workbench/verify-workshop.mjs
```

| Check | What it demonstrates | What stays uncertain |
| --- | --- | --- |
| [Adapters](slicer-comparison.md#adapter-support) | Two slicers on each of the CC2 and P1S, with both pairs reopened | Unexposed settings, hidden routines and machine readiness |
| [Batch](scenarios.md) | One Vortex at 1,130 s or two at 2,132 s. Two good units save 64 s per unit against the single plate. One good unit adds 1,002 s. | Actual success rate, quality, labour and hidden waste |
| [Trade-offs](frontier.md) | The quickest option per unit at full yield differs from the one with the lowest explicit filament cost. Additional charges can change the ranking. | Appearance, support removal and actual machine costs |
| [Workshop](workshop-proof.md) | One real export, simulated stock and two simulated attempts. The original prediction survives both. | Live tray state, measured mass and actual timing accuracy |

For another printer, slice for that target before comparing the result.
Keep generated jobs and local study records private. The [painted project
check](painted-handoff.md) needs the separate source volumes. The reviewed
paired proof below needs the original exports and independent annotations.
None of these checks measures owner comprehension.

### Optional browser and desktop checks

The main suite tests the reader and the desktop version switch. It can
pass while a separate compiler target or installer still fails. Run these
checks after installing the corresponding local dependencies.

- [Offline Wasm](browser-wasm.md) uses `tools/check-wasm`. Its separate
  [Tear property](../experiments/wasm/reader.tear.test.mjs) uses seed
  `4895` for 128 native versus Wasm comparisons. The browser check compares
  the downloaded JSON bytes and exercises size limits and cancellation.
  For a private repeat with the sealed exports, run `tools/check-wasm "$PAIR"`.
- [Desktop lifecycle](desktop.md#repeat-the-checks) uses
  `node --test tests/desktop.test.mjs` on Linux. Check the preflight,
  signed history, backup and recovery, rollback and removal. Provide both
  input paths for the existing-export test. A generated pair, an isolated
  userspace and a physical install on another machine give different evidence.

## Selection model

`tools/check` builds and runs a [separate Blood entry](../engine/finite.blood).
Enumerate **all 11,110 nonempty words** of length 1–4 over an alphabet of
ten actions, shortest first. Low decimal digit first, left pad the printed
number with zeroes to the given size. 0/1: direct T0/T1; 2/3: A1 request with
a matching selection; 4/5: ordinary request with a matching selection; 6:
a false model branch containing T2; 7: an unknown PRINT_TOOL condition
containing T1; 8: T0 under a true model predicate; 9: two T1 selections.

The independent model observes only the previous known channel, counts of
changes, initial loads and confirmations and a monotone certainty flag. It
does not parse commands. Compare that result with the production interpreter,
including every prefix in the bound. This checks initial loading cannot add a
swap, repeated selections and confirmations are idempotent, and unknown
conditions never restore false certainty. A checked logical ID refinement
restricts the wire decoder to 0–31. Larger schedules, malformed inputs, E
accounting, nested scopes and physical devices are **not** proved by this
enumeration.

Run `tools/check-mutation` after the normal check. It copies only Blood source
to a new ignored build directory, deliberately increments changes for a matching
confirmation and keeps the specification byte-identical. A failing build alone
does not count: the executable must return 1 and produce the one-action
counterexample **size=1 digits=2**: startup T0 with L200 followed by its
confirmation. The unmodified checker must pass. This negative control is not
linked into the product.

## Generated invariants

`blood test --seeds 0:128` exercises two equivalent absolute/relative
encodings of a sequence of 24 actions, unknown branch joins, malformed
endings and the preflight comment property. Compare exact integers, not
rounded display values. Separately Tear seed 630 generates signed traces
of up to 48 actions, rebases and duplicate selections. The independent
expectation is the maximum cumulative displacement per tool. A minimized
regression for unidentified retraction is M83 → G1 E−1 → T1 → G1 E.5:
no prior channel is known, so the new channel cannot safely assert clean
recovery. See `engine/invariants_tests.blood`.

Run `tools/check` on each PR to exercise the Anomaly Tear properties.
The table lists generated runs per property. The source also contains fixed examples. Browser tests cover GPU rendering separately.

| Check | Seed | Generated cases | Invariant |
| --- | ---: | ---: | --- |
| [Probe](../tests/probe.tear.test.mjs) | 23 | 64 | Comments leave the selection order unchanged. |
| [Material](../tests/material.tear.test.mjs) | 630 | 128 | Each channel retains its own peak displacement through resets and repeated selections. |
| [Tool resets](../tests/studio.tear.test.mjs) | 4262 | 256 | An ambiguous reset requires agreeing origins or an explicit rebase for an exact delta. |
| [Playback](../tests/studio.tear.test.mjs) | 4263 | 256 | Source order, picks and playback prefixes survive gaps in both scrub directions. |
| [Source jumps](../tests/studio.tear.test.mjs) | 4264 | 128 | Jumps near line 500,000 resolve the exact instruction, including gaps and E-only moves. |
| [P1S channels](../tests/p1s.tear.test.mjs) | 6254 | 128 | Source geometry and declarations survive unknown channel history. |
| [P1S curves](../tests/p1s.tear.test.mjs) | 2917 | 96 | A resolved turn has one source event and one E term. |
| [Projects](../tests/projects.tear.test.mjs) | 4311 | 256 | Changed input, profile, build or override invalidates the matching setup. |
| [Matrix](../tests/matrix.tear.test.mjs) | 6027 | 256 | Every row keeps the pose and the active history keeps the latest result per setup. |
| [Design import](../tests/design.tear.test.mjs) | 3371 | 512 | Inspect colours and coordinates without confusing identical geometry from different files. |
| [Compare priorities](../tests/insights.tear.test.mjs) | 4089 | 128 | Check aligned choices, ties and abstention with phase and source evidence. |
| [Colour evidence](../tests/colour.tear.test.mjs) | 4206 | 128 | Remapping and directional flush partition new advance exactly once. |
| [Preset inheritance](../tests/presets.tear.test.mjs) | 4417 | 256 | Retain native inheritance and unknown settings without execution. |
| [Transfer](../tests/presets.tear.test.mjs) | 4418 | 256 | Only selected compatible process choices cross a preset boundary. |
| [Device history](../tests/devices.tear.test.mjs) | 43001 | 256 | Preserve independently dated observations and invalidate affected hardware and firmware checks. |
| [Plate limits](../tests/devices.tear.test.mjs) | 43002 | 256 | Test exclusion boundaries against known dimensions without rounding. |
| [Orientations](../tests/orientations.tear.test.mjs) | 8033 | 256 | Keep scaled volume and contact area across all six poses. Include tangencies at CC2 and P1S exclusions. |
| [Adapter routes](../tests/adapters.tear.test.mjs) | 4501 | 256 | Permit only reviewed builds and printer pairs. Keep device actions unavailable. |
| [Setting counts](../tests/adapters.tear.test.mjs) | 4502 | 256 | Partition every native key once, respect A/B order and keep private values local. |
| [Parametric fit](../tests/fit.tear.test.mjs) | 7307 | 256 | Preserve the closed slot mesh and change only the reviewed fit dimension. |
| [Centreline review](../tests/path-review.tear.test.mjs) | 4701 | 512 | Compare segment and exclusion intersections in both directions with an independent integer predicate. |
| [Spool balance](../tests/spools.tear.test.mjs) | 44021 | 256 | Keep tare, measured stock, reservations and unique usage events distinct on retry. |
| [Spoolman snapshot](../tests/spools.tear.test.mjs) | 44022 | 256 | Preserve same-colour lots and surface uncertain or missing weights. |
| [Nozzle replacement](../tests/machine-history.tear.test.mjs) | 43041 | 256 | Retire the previous run, including an identical nozzle swap. |
| [Machine history export](../tests/machine-history.tear.test.mjs) | 43042 | 256 | Omit device IDs, private notes and entry dates from a shared summary. |
| [Two-volume handoff](../tests/paint.tear.test.mjs) | 7838 | 256 | Preserve build order and logical assignments, rejecting changed corners or a stale revision. |
| [CANVAS replay](../tests/recordings.tear.test.mjs) | 80107 | 72 | Expire recorded state and discard samples across reconnects and loss. |
| [Preparation identity](../tests/preparation.tear.test.mjs) | 8303 | 48 | Reject a changed revision or a substituted or reordered input before attaching evidence. |
| [Read-only explanations](../tests/explanations.tear.test.mjs) | 80444 | 48 | Keep comments, private fields and invented capabilities outside the selected view. |
| [Saved plan selection](../tests/revisions.tear.test.mjs) | 7306 | 256 | Prefer different files across branches, including histories with repeated entries. |
| [Changed factors](../tests/revisions.tear.test.mjs) | 73061 | 256 | Swapping A and B preserves the set of changed requests and assignments. |
| [Mapped stock](../tests/mapping.tear.test.mjs) | 5031 | 300 | Compare per-tool milligrams against current, unreserved lower bounds without changing inventory. |
| [Feed identity](../tests/mapping.tear.test.mjs) | 5032 | 200 | Preserve stale and uncertain states when a lot, tray or spool changes. |
| [Attempt clock](../tests/measurements.tear.test.mjs) | 44041 | 256 | Keep pause coverage and source boundaries explicit when deriving active time. |
| [Recorded weight](../tests/measurements.tear.test.mjs) | 44042 | 256 | Respect scale resolution, retain unknowns and omit identifying text. |
| [Replay ranges](../tests/attempt-replay.tear.test.mjs) | 4461 | 256 | Cover each line once, preserving original endpoints and gaps across skipped paths. |
| [Batch stock](../tests/fleet.tear.test.mjs) | 50501 | 300 | Repeat demand per plate while keeping available stock and prior holds separate. |
| [Plate exclusions](../tests/fleet.tear.test.mjs) | 50502 | 300 | Treat touching an exclusion as a conflict and unreviewed limits as unknown. |
| [Material price](../tests/fleet.tear.test.mjs) | 50503 | 250 | Round from the original demand for each quantity on a single spool. |
| [Batch differences](../tests/scenarios.tear.test.mjs) | 4421 | 128 | Preserve total plate comparisons and account for each side’s assumed good-unit count. |
| [Unit comparability](../tests/scenarios.tear.test.mjs) | 8644 | 96 | Withhold unit differences without a denominator or equivalent output. |
| [Trade-off ranking](../tests/frontier.tear.test.mjs) | 1066 | 96 | Preserve non-dominated choices on common criteria without rewarding missing evidence. |
| [Optional charges](../tests/frontier.tear.test.mjs) | 1086 | 64 | Count time charges once and withhold totals when material cost is missing. |
| [Shared reference](../tests/frontier.tear.test.mjs) | 4067 | 48 | Disputed orientations for the same reference cannot supply ranked proposals across studies. |
| [Held-out attempts](../tests/eta.tear.test.mjs) | 44051 | 256 | Changing held-out observations cannot change the training fit, forecast or baseline. |
| [Time and identity](../tests/eta.tear.test.mjs) | 44052 | 256 | Exclude late observations and shared model, mesh, G-code and receipt identities from training. |
| [Late entries](../tests/eta.tear.test.mjs) | 44053 | 256 | Discard late timing conflicts before comparing overlapping training jobs. |
| [Holdout boundaries](../tests/eta.tear.test.mjs) | 44054 | 256 | Preserve reserved identities and training boundaries when held-out jobs overlap. |
| [Recall eligibility](../tests/recall.tear.test.mjs) | 40701 | 300 | Hardware, calibration, geometry and stock mismatches cannot compensate for one another. |
| [Recall references](../tests/recall.tear.test.mjs) | 40702 | 350 | Include fit interval endpoints and preserve the link through ordering and redaction. |
| [Recall evidence](../tests/recall.tear.test.mjs) | 40703 | 256 | Reject contradictory dates, hardware and identifiers independently of ETA consent. |
| [Desktop rollback](../tests/desktop.tear.test.mjs) | 7774 | 48 | Keep reader and viewer together, protecting the external library across removal. |

## Optional external reference

Obtain [the unmodified interpreter](https://github.com/OctoPrint/OctoPrint/blob/7bcf9431e3d9fa06484fcebc24dda7fb41ac2c5e/src/octoprint/util/gcodeInterpreter.py)
separately. Do not redistribute it in this project. `tools/differential "$REF"`
checks SHA-256 and uses a disposable Bubblewrap namespace, Python 3.13 in
isolated mode and a separate native executable. Only the seven original,
short planar test fragments in `tests/differential.py` are used. No vendor job
is sent to the reference.

Observed all seven match per-tool explicit advance and six travel bounds:
3–4–5, absolute and equivalent relative motion, negative coordinates,
retraction/recovery, E reset and two logical tools. For example the first
case travels 15 mm at F600 (1.5 s) and advances 3 mm. The two encodings
both reach X18 Y8 with 2.1 mm. Feed-only duration also matches on the four
single-channel continuous extrusion cases. Absolute tolerance one millionth
of a mm (one ledger unit), or one microsecond for these short idealized
moves. No disagreements on this restricted corpus. OctoPrint includes
separate E-only time and has independent modal options. No comparison of
vendor macros, tower predicates, machine dynamics, firmware, startup, blob
extraction or physical totals. There is no OctoPrint dependency at runtime.

## Native end-to-end baseline

Run `python3 -B tests/benchmark.py` after a normal native build. Synthetic
repeated 1 mm segments, same feed and 0.02 mm explicit advance each. One
warmup then five launches per file on Linux x86-64 (Ryzen 5 3600, Debian
13, Blood 0.0.23 and Clang 19). Wall time from before spawn through exit:
file read, hash, validation, events, accounting, motion, full JSON to a
local file. Warm filesystem cache, no fsync. Input MiB/s, **not** UI speed
or a comparison with a different parser. Linux wait4 peak RSS in KiB for
each child (may include pre-exec memory). Hash every input and each output.
Verify line/move counts, geometry, changes and exact advances outside the
timed section before reporting either case. No real model or vendor data.

Binary SHA-256: `76288df00d58021c9738936b116b3cefc7edb02baacfbe1be210f8aecd1d4f8c` (one local build).

**1,024 moves** · 16,420 input / 270,283 output bytes.
Input SHA-256 `54809096dc45b8420bd35a23987d667210626b76c5b361b67283412a5f507b55`.
Output SHA-256 `6d4877ac07c848516aed266fd0a1d0987273bcf44cd899fdbaeb0515542368bc`.
Min / median / max: 6.62 / 7.57 / 7.77 MiB/s.

| Run | Seconds | Peak KiB | MiB/s |
| --- | ---: | ---: | ---: |
| 1 | 0.002366353 | 18380 | 6.6175 |
| 2 | 0.002263296 | 18380 | 6.9188 |
| 3 | 0.002067455 | 18380 | 7.5742 |
| 4 | 0.002016067 | 18380 | 7.7673 |
| 5 | 0.002026115 | 18380 | 7.7287 |

**99,000 moves** · 1,584,036 input / 26,126,995 output bytes.
Input SHA-256 `7a5b31ee1d92d472c97524037561b2906652fef39afaf9c40ed10f0839726cbd`.
Output SHA-256 `bdd9413301d72be1ebcc22c013fcd411f2011c1d7e678db49fc34b4d743145cb`.
Min / median / max: 12.48 / 12.61 / 12.71 MiB/s.

| Run | Seconds | Peak KiB | MiB/s |
| --- | ---: | ---: | ---: |
| 1 | 0.118875746 | 52236 | 12.7078 |
| 2 | 0.119802209 | 52020 | 12.6096 |
| 3 | 0.120006017 | 51968 | 12.5882 |
| 4 | 0.121048940 | 52164 | 12.4797 |
| 5 | 0.119461451 | 52128 | 12.6455 |

## Offline boundary

`tests/safety.py` runs via `tools/check` on Linux. Each child is limited to
384 MiB address space, six CPU seconds and a ten-second timeout. Checked
500,001 lines, 250,001 moves, excess selections/metadata, deep or malformed
conditions, invalid UTF-8, containers, control bytes, giant numeric words,
Unicode diagnostics, literal shell metacharacters, a read-only fixture, FIFO,
symlink and missing file. Assert refusal or affected-field uncertainty, at
most 128 diagnostics and 64 MiB of output on each case, correct late fatal
diagnosis, and an unchanged source hash. Limits on the test subprocess are
not claimed to be enforced by every possible CLI caller.

Optional `tools/trace-reader` (strace 6.13 here) checks an isolated synthetic
stdin invocation with a macro and profile text: only the initial executable,
read-only loader cache/libc and exit were observed for the selected file,
process and network calls. No spawned interpreter, socket, extra file or
device. This is a runtime observation, not a proof about a compromised host.
Library code has no effects. Entry code needs only argument access, read-only
input and stdio; the host supplies those capabilities. Use an isolated input
directory, not an adversarial filesystem. External programs in this document
are test tools, not runtime dependencies.

### Reviewed replay, not snapshot regeneration

Run `python3 -B tests/replay.py` for the synthetic worked example and
negative checks. After independent review of **local, read-only** exports:

```sh
python3 -B tests/replay.py --pair "$PAIR" --lock "$LOCK"
python3 -B tests/replay.py --pair "$PAIR" --lock "$LOCK" --tower unknown
```

`LOCK` is a private JSON file in the shape of [this synthetic
example](../engine/testdata/replay.json). Add the exact generator manifest
SHA-256 as `manifest_sha256`, both effective settings' common digest as
`profile_sha256`, use the manifest's slicer name/version and the offline
firmware sentinel `unknown`. Anchor tuples are [line, selection kind, target,
confirmation line]. Fill from separately annotated inputs, **not** from the
executable under test. The harness checks bytes against the reviewed manifest,
runs native Blood twice, requires exact output stability, and tests identities,
certainty, derived advances, literal requests, declarations, unavailable
measurements, estimate presence and source correspondence. It is not a parser.
There is no accept/update mode. New inputs or semantics require a new review,
including rechecking the per-event independent ledger before changing the lock.

For the controlled pair the first run passed; unpriced JSON SHA-256
`1e070ed5fcdb28d9ee01662fe3646dc0d96df4074b19650d6555418d075a77f2`.
The counterfactual correctly failed at A.tower_basis (profile-include versus
unresolved). The local suite also rejects a changed digest, changed certainty and replacing
an absent declaration with zero. Nothing in this check authorizes publishing
private fixtures, baselines, or an unreviewed replacement.

The subsequent additive v1 layer breakdown intentionally changes JSON bytes.
Its unpriced SHA-256 is `d662edf7846c0356cef3fc05512c5d9feaf86e95341c3576d858c5795fde38e6`.
Compared every old field to the prior priced receipt: identical. Independent
pre-analysis spans reconciled to 68 + 341 new (layer, tool, feature) buckets.
The original aggregate/anchor lock still passes without changes.

## One-command private proof

Use this only with the two **reviewed Mark 01** exports. It is not a
general importer. Follow [local setup](../README.md#run-locally), install
Bubblewrap and strace, and stage the separately obtained pinned OctoPrint
reference above. No service, printer, login or network is used during
analysis. Run as a regular user with the Chrome sandbox enabled. Choose a
**new** output directory outside the checkout and the input pair.

```sh
tools/check-proof "$PAIR" "$ORACLE" "$OCTOPRINT_REFERENCE" "$NEW_PRIVATE_DIR"
(cd "$NEW_PRIVATE_DIR" && sha256sum --quiet -c files.sha256)
```

- `PAIR` is the sealed [generator output](../experiments/cc2).
  `OCTOPRINT_REFERENCE` is the actual pinned `gcodeInterpreter.py` file,
  not an installation directory. The test rejects different source bytes.
- `ORACLE` is a separate private directory containing the reviewed replay
  lock and independent A/B annotations. Never derive an expectation from
  Kessho. The [viewer contract](../workbench/README.md#real-export-gate-opt-in-not-ci)
  specifies `A.expected.json` and `B.expected.json`. The full check also
  needs `lines`, `features` (source-ordered runs of [tool, layer, feature,
  first line, last line, advance mm] over positive advances), `sum_mm` and
  per-tool decimal maps `positive_mm`, `retracted_mm`, `commanded_mm`
  (new high water), `debt_mm`, `requests_mm` (change requests only).
  Supply independently estimated `estimated_grams` and `estimated_CAD`
  using the [stated trial rates](proof.md#read-the-result). Missing files
  are a failed gate. There is no fixture download or accept/update mode.
- [The runner](../tools/check-proof) executes the native suite, deterministic
  model and mutation check, process trace, independent reference comparison,
  viewer tests, frozen replay and **expected** tower-policy rejection. It
  requires priced file, framed stdin and browser JSON to be byte-identical.
  [The ledger check](../tests/reconcile.py) reads only annotations and JSON,
  never G-code. It checks every E term, request, confirmation, tower interval,
  layer/role bin, tool ledger and priced delta on the exported viewer receipt.
- The directory contains the two priced receipts, screenshots and browser
  evidence in `ui/`, negative-control output, binary/input identities, raw
  native samples in `native-bench.json`, and GUI samples in `view-bench.jsonl`.
  Keep it private. The proof runs `tools/check-performance --verify "$out"`
  against these samples to enforce [the performance budgets](view-budget.md).
  Repeat on an idle machine to investigate a missed timing or memory limit.
  The suite's small synthetic checks remain runnable without private evidence.

This is an internal review of written plans. The real-pair files,
independent expectations and screenshots are [not licensed for distribution](artifacts.md).
Neither this check nor a passing build verifies quality, waste or physical operation.

## Earlier integrated baseline · 2026-12-26 UTC

These historical results precede Studio. They are not current test counts.
The original check used a fresh export of the integrated Git index;
no checkout metadata, home, credentials, external network interface or warm
Blood cache inside the test namespace. Restored locked host dependencies
offline. Verified the release manifest, archive and installed binary before
running the command above with read-only jobs, annotations and reference.
This is a local run, not a hosted CI result.

- Debian 13.8, Ryzen 5 3600, Clang 19.1.7, Blood 0.0.23, Node 26.15.1,
  Chrome 159.0.8154.112 with its sandbox enabled. Native `build/kessho`
  SHA-256 `f1a3a342f636058276194c50e1e3c6cd8a8b1506578ee3ca7b565d7d72159daf`,
  identical in the working build and the isolated build on this host.
- 61/61 Blood tests from cold, three generated properties × 128 seeds,
  clean check/lint/build, 11,110 finite traces, two Tear checks, rejected
  double-count mutation, seven common-subset reference cases and the
  offline process trace passed. 13/13 host and browser tests passed.
- The [real pair](proof.md) reconciled on all 31,200 E words, 45 selection
  pairs, 473 feature spans, 75 tower blocks and 409 layer buckets. File,
  framed input and viewer JSON agreed byte for byte. The unknown-tower
  counterfactual failed the sealed replay at `A.tower_basis` as required.
  Verified seven annotated events, 20 source jumps, both linked paths
  and ten private 1600 × 1000 captures.

| Synthetic case | Observation |
| --- | --- |
| CLI · 1,024 / 99,000 moves | Median 7.78 / 11.84 MiB/s, peak 18,688 / 52,048 KiB |
| WebGL2 · 98,304 paths | First view 2,872 ms, interactive median / p95 26.65 / 35.2 ms, full restore 1,462 ms |
| Same input · no WebGL | First view 2,552 ms, source access 29 ms |
| All four UI cases | Maximum sampled aggregate RSS 1,964,412 KiB |

These repeat samples met the [predeclared targets](view-budget.md) using
ANGLE SwiftShader. They do not measure a physical GPU, two maximum-size
jobs at once, or print speed. Raw samples and manifests remain private.

A separate fresh, CPU-pinned [re-slice](../experiments/cc2) reproduced
all 11,662 and 33,642 lines except the generated timestamp at L2 in each
file. Each embedded stream matched its plain export. The only changed
project members were the command stream and its checksum. Two B sidecar
fields (`sliced_time`, `sliced_time_with_cache`) changed from 1 to 0;
these are [slicer runtime fields](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/ElegooSlicer.cpp#L6270-L6271),
not the declared print duration. Regeneration did **not** replace the
reviewed inputs or their independent expectations.
