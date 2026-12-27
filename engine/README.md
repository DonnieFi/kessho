# Kessho · native offline reader

From the repository root, use [the pinned Blood 0.0.23 setup](../docs/preflight.md)
and `tools/check`. To build only the local application with that environment:

```sh
mkdir -p build
(cd engine && blood check && blood test && blood lint && blood build -o ../build/kessho)
build/kessho --help
build/kessho --json engine/testdata/worked.txt
build/kessho --text --price 0:CAD:20 --price 1:CAD:20 -- "$PAIR/A/out/plate_1.gcode"
```

The worked example is synthetic. Set `PAIR` only after [local regeneration](../experiments/cc2).
Use `-` to read a pipe, `--` before filenames beginning with a dash. Default
text and versioned JSON are projections of one native Blood result. Stdout
contains only the selected format. There is no printer, network, scripting,
slicer or rewrite operation here. Do not treat a clean result as printability.

Use [`--colour-details`](../docs/colour.md) to trace directional purge
requests, model layers, tool assignments and cost assumptions in a CC2 or
P1S file. Both text and JSON keep unresolved terms explicit. The default
report stays suitable for sealed replay.

For an opt-in, offline browser build of the same parser and receipt rules,
see the [Wasm reader experiment](../docs/browser-wasm.md).

Use [`--scenario`](../docs/scenarios.md#reproduce-the-studies) for a
controlled comparison of two complete plates. With independently reviewed
inputs, [`--frontier-stdin`](../docs/frontier.md#verification-and-reuse)
compares up to eight options on time, cost and other declared priorities.
Both calculations keep assumptions about yield separate from observed results.

### Import profiles

Use `--slicer-a auto|elegoo|cura|prusa|orca|bambu` and
`--printer-a auto|cc2|ender3|neptune3|s5|s7|p1s`. The corresponding
`--slicer-b` and `--printer-b` apply only to the second export.
Auto is the default. A supplied slicer must match its header. An explicit
printer can fill a missing identity, not override a contradictory one.
An unknown generator, a conflicting firmware declaration, or foreign
profile evidence without a generator header is not a CC2 fallback.
Use the original unmodified export. Headerless worked traces remain
unqualified examples, not evidence of a supported printer.

| Observed exporter | Verified input combinations (offline) |
| --- | --- |
| ElegooSlicer 1.5.3.5 | Centauri Carbon 2 Combo / CANVAS, stock 0.4 mm |
| OrcaSlicer 2.5.4 | Elegoo Centauri Carbon 2 and Bambu Lab P1S, 0.4 mm |
| BambuStudio 02.09.02.65 | Bambu Lab P1S, 0.4 mm |
| Cura 5.0.0 | Creality Ender-3 (Marlin); Ultimaker S5 (Griffin) |
| PrusaSlicer 2.9.2 | Ender-3 including ENDER3BLTOUCH and Elegoo Neptune-3 (Marlin), S5/S7 preset with an explicit Ultimaker S7 target |

These are tested combinations, not blanket firmware compatibility. In the
Cura Ender-3 example the start-comment is a hint, not hardware evidence.
Accepted foreign profiles use `rules: exports/1` (or `exports/2` with resolved arcs) and include `import_slicer`
and `import_printer` facts; line 0 on the latter means operator assumption.
Rejected inputs also use the export envelope, marked invalid per side
without inventing an accepted profile. Legacy ElegooSlicer CC2 receipts
retain `cc2/1`. Orca uses `exports/1` with the same CC2 accounting model
for that printer. All use `kessho/1` envelopes.

```sh
build/kessho --json --slicer-a cura --printer-a ender3 \
  --slicer-b prusa --printer-b ender3 -- cura.gcode prusa.gcode
build/kessho --json --slicer-a orca --printer-a p1s \
  --slicer-b bambu --printer-b p1s -- orca.gcode bambu.gcode
build/kessho --process-details --json -- a.gcode b.gcode
```

Studio enables `--process-details` to retain selected process declarations
inside delimited configuration blocks. The extra facts cite their source
line. Differences compare exact field names and strings. A repeated or
missing declaration has no unique value. Plain CLI and inspector runs
retain the original compact fact set for replay.

On the P1S, `normal_time` cites the total estimated time and `model_time`
keeps the separate model estimate. A single declared Orca filament and
one scalar grams value supply `total_g` when a separate total is absent.
For BambuStudio, `total_g` cites the header weight. P1S reports retain
signed relative E, layer heights and source roles even when the active
AMS channel and retraction debt are unknown. A `role:<feature>` fact
points to the first feature marker. These jobs withhold tool changes,
fresh material, mass estimates, prices and their derived deltas.
Firmware flags and AMS blocks stay unresolved. Unsupported arcs and
startup routines leave gaps in geometry and motion estimates. The
tested comparisons used single-material exports with arc fitting off.
Some support moves still contained G2/G3. After explicit G17, the reader
can resolve [qualified XY curves](../docs/receipt.md#p1s-curves-and-commanded-e)
with signed sweep, source line and one E term. The CLI shows derived
positive and negative E subtotals across marked layers. These include
primes and possible recovery. Unresolved terms stay out.

The exact `printer_model = ENDER3BLTOUCH` declaration qualifies only with
PrusaSlicer 2.9.2 and Marlin. A bare G29 on that profile leaves position
and probe behavior unresolved. Unknown variants and conflicting identities
still fail. PrusaSlicer can omit a repeated feature at a layer boundary.
Eligible advancing paths keep the prior feature and its original marker
line. A layer change alone supplies no evidence for an ambiguous path.
See the [regression cases](prusa_tests.blood).

Single-tool profiles assume T0, not an observed tool change. G90/G91 also
set E mode for those Marlin profiles. Cura layer zero is displayed as layer
one. Z uses the first resolved, nonstationary advancing segment. A stationary
prime still contributes material without supplying layer height. PrusaSlicer
uses LAYER_CHANGE; a startup layer comment is not another printed layer.
The pinned Prusa version also accepts a bounded platform label such as
`2.9.2+linux-x64-GTK3`, not a different patch or prerelease. The S5/S7
preset emits both a Griffin header with an S7 target and a Marlin config.
The shared Ultimaker family constrains both automatic and manual bindings.
The preset name alone cannot distinguish S5 from S7.
Prusa overhang perimeters count as part, Cura support interfaces as support.
Machine limits including M204 retract acceleration are not extrusion.
A raw CuraEngine 5 export can retain inverted placeholder bounds. When
both X sentinels are present, retain the header as evidence but withhold
slicer time and its delta. Neither an elapsed marker nor a template
variable is a substitute. A real 6666-second duration is not itself a flag.
A single delimited PrusaSlicer 2.9.2 start-template comment can be up to
8192 bytes. In the pinned P1S formats the same bound applies to one
`machine_start_gcode` and one `change_filament_gcode` comment in a delimited
configuration block. Commands retain the 4096-byte limit. Templates are never run.
Griffin machine priming is not explicit E. Missing T1 origin, unknown
material or missing prices must not become zero. Compare declared times
and resolved commands as written plans, not measured outcomes or a ranking.
The export envelope names the accounting model for each side.
If the models differ (CC2, P1S, single-tool Marlin or Griffin), it preserves
the individual jobs and comparable slicer declarations. It does not
subtract derived material, tool, price or mass, or attempt to link
transition events. A tower counterfactual applies to explicit WIPE_TOWER
branches only, never to foreign machine-model conditions.

| Exit | Meaning |
| --- | --- |
| 0 | All observed commands within supported scope. Not a claim of physical accuracy. |
| 1 | Usable **partial** evidence. Inspect per-field certainty and issues. Expected for both stock exports and the worked example. |
| 2 | Invalid/unreadable input (diagnostics in the receipt), or usage error (stderr only). |

Always check the exit status **and** that the result parses. Host I/O failure
may interrupt output. A read refused before hashing has an empty identity;
do not cache it. A profile-qualified WIPE_TOWER is included in the written
plan; `--tower unknown` withholds branch-dependent results. `include` and
`skip` explicitly model counterfactuals. Prices are optional assumptions, never
guessed. No totals in a missing currency. Full terms, source addressing,
accounting rules and limits: [receipt](../docs/receipt.md).

Read-only local regular file, final path component must not be a symlink. Use
a trusted input directory or a pipe; this CLI is not a filesystem sandbox
for a hostile caller. The file's **contents** are untrusted. Reads are capped
at 64 KiB each; 16 MiB per file, 4096 bytes per line except the inert
comments described above, 500,000 lines and 250,000 moves. Buffer
one bounded stream for hashing, validity and the late profile footer. Reject
binary/control data, oversized records and invalid UTF-8. No container,
checksum dialect, packed command or expression evaluation. See
[verification](../docs/verification.md) for independent coverage.

### Uncertain state

When a selection may have changed tools, a subsequent G92 can rebase either
channel. A known E origin survives only if the reset leaves it unchanged.
Recovery debt survives a coordinate reset. An explicit selection followed by
a fresh reset can anchor later absolute deltas. For CC2 machine conditions
the supported model code is one uppercase letter. Unrecognized predicates
remain unresolved.

### Compare

```sh
a="$PAIR/A/out/plate_1.gcode"
b="$PAIR/B/out/plate_1.gcode"
build/kessho --price 0:CAD:20 --price 1:CAD:20 "$a" "$b"
build/kessho --json "$a" "$b" > "$PAIR/local-comparison.json"
```

Choose a fresh private output name. Both examples produce exit 1 for the
known vendor macros. The worse of two input statuses wins. One invalid side
retains the other job but comparison fields stay null. One path can be `-`.
A local UI may alternatively send **exactly** A bytes followed by B bytes to
`--pair-stdin BYTES_A`, with no paths. No separate host calculation or path
upload. Each input remains independently bounded and hashed. If B exceeds
the cap the complete A is retained and B is unreadable; a partial prefix
never gets a digest representing a whole file.

### Comparison summary

```sh
build/kessho --insights -- a.gcode b.gcode
```

The compact JSON projection `kessho.insights/1` uses the same reader,
exit statuses, input identities, flags and B minus A convention as the
regular receipt. Add `--process-details` to match Studio. Normal-mode time,
total time, a separate model estimate, ideal-feed motion and an observation
have distinct scopes. `lower_time` and `lower_mass` order declarations
only. An unverified pair has no justified winner. The
[Studio comparison](../docs/matrix.md#compare-priorities) also checks
the reviewed transfers before advising on a priority.

Each job gives 1-based addresses, SHA-256, state, original finding codes,
severities and suppressed count. A line of zero means no source address.
Motion and path records include a count and the first and last contributing
lines. The full receipt retains the individual terms. `xyz_gaps` and
`model_xyz_gaps` count retained moves with missing endpoints or feed.
They cannot count every rejected command. Counts of marked XY records
are subtotals, including one record per resolved arc. No path delta is
available across printers or when either ledger has no qualifying paths.

Startup and shutdown require ordered fences from the pinned CC2 or P1S
dialect outside configuration and conditional blocks. Model scope starts
with a layer marker and requires a resolved model or support path. Without
a qualified end routine the model span stops at its last such record.
Unlocated findings stay unclassified. A phase locates a recorded issue
only. It never restores position, tool, units, feed or recovery state.

The desktop transport uses `--insights-stream` to emit two JSON lines in
one native pass, first the summary and then the unchanged receipt. The
host checks the summaries against the receipt and saves just the original
receipt bytes. The regular `--json` and `--text` formats are unchanged.
