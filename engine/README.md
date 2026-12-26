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

### Import profiles

Use `--slicer-a auto|elegoo|cura|prusa` and
`--printer-a auto|cc2|ender3|neptune3|s5|s7`. The corresponding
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
| Cura 5.0.0 | Creality Ender-3 (Marlin); Ultimaker S5 (Griffin) |
| PrusaSlicer 2.9.2 | Ender-3 and Elegoo Neptune-3 (Marlin); S5/S7 preset with an explicit Ultimaker S7 target |

These are tested combinations, not blanket firmware compatibility. In the
Cura Ender-3 example the start-comment is a hint, not hardware evidence.
Accepted foreign profiles use `rules: exports/1` and include `import_slicer`
and `import_printer` facts; line 0 on the latter means operator assumption.
Rejected inputs also use the export envelope, marked invalid per side
without inventing an accepted profile. Accepted CC2-only receipts retain
`cc2/1`. All are `kessho/1` envelopes. Example:

```sh
build/kessho --json --slicer-a cura --printer-a ender3 \
  --slicer-b prusa --printer-b ender3 -- cura.gcode prusa.gcode
```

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
8192 bytes. Commands retain the 4096-byte limit. Templates are never run.
Griffin machine priming is not explicit E. Missing T1 origin, unknown
material or missing prices must not become zero. Compare declared times
and resolved commands as written plans, not measured outcomes or a ranking.
The `exports/1` envelope names the accounting model for each side.
If the models differ (CC2, single-tool Marlin or Griffin), it preserves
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
at 64 KiB each; 8 MiB per file, 4096 bytes per line except the single inert
comment described above, 250,000 lines. Buffer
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
