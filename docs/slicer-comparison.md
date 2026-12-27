# Compare two slicers on one part

Choose a printer, keep the part and pose fixed, then compare what two
slicers actually wrote. Studio can also compare two existing G-code exports
without installing a slicer.

## Adapter support

Blood can inspect plain G-code without a local slicer installation. Studio
only invokes the headless routes below after an explicit slice request.
The export columns describe unchanged copies of accepted live slices.
**Export report** is available separately for inspected files.

| Tested build | Plain G-code import | Headless slicing in Studio | Save G-code | Save sliced 3MF |
| --- | --- | --- | --- | --- |
| [ElegooSlicer 1.5.3.5](https://github.com/elegooofficial/ElegooSlicer/releases/tag/v1.5.3.5) | Centauri Carbon 2 (CC2), including the CANVAS reference | CC2 with `--slicers` | Yes | Yes |
| [OrcaSlicer 2.5.4](https://github.com/OrcaSlicer/OrcaSlicer/releases/tag/v2.5.4) | CC2 and Bambu Lab P1S | CC2 and P1S with `--slicers` | Yes | Yes |
| [Bambu Studio 02.09.02.65](https://github.com/bambulab/BambuStudio/releases/tag/v02.09.02.65) | P1S | P1S with `--slicers` | Yes | Yes |
| [PrusaSlicer 2.9.2](https://github.com/prusa3d/PrusaSlicer/tree/version_2.9.2) | Ender-3 including ENDER3BLTOUCH, Neptune-3 and Ultimaker S7 | Ender-3 only with the separate reviewed `--preset` INI | Ender-3 only | No |
| CuraEngine 5.0.0 | Ender-3 (Marlin) and Ultimaker S5 (Griffin) | None | No | No |
| Creality Print | No adapter | None | No | No |

Open **Analysis settings → Slicer support** for this table inside Studio.
For a machine-readable list use `node workbench/verify-adapters.mjs`.
Listing routes does not install or launch any engine. Each file still
needs a matching [header, profile and dialect](../engine/README.md#import-profiles).
The Prusa S5/S7 family label needs an explicit S7 target. The Ender-3
BLTouch variant is covered on import only.

The [model reader](model-import.md) can inspect supported 3MF and STEP
geometry. **Use geometry only** makes the conversion explicit. Embedded
settings and machine instructions remain inert. Saving a sliced 3MF
preserves a reviewed local output, without enabling painted project editing
or slicing an arbitrary imported archive. No route enables post-processing
hooks, device upload or print start.

## Try a pair

1. Follow [setup](setup.md#install-the-cc2-and-p1s-slicers) once, then run
   `tools/studio`. For this check, **Open model** accepts an ASCII or
   binary STL in millimetres. For the example below, generate [Vortex 42](setup.md#reproduce-the-vortex-demo),
   choose **Try Vortex 42**, ask “Lay it flat” and review **Apply change**.
2. Select **Printer** and check **Slicer A** and **Slicer B**. Confirm any
   [preset transfer](presets.md) after reviewing the destination. Choose
   **Slice & compare**. The host sends the same posed STL to each program
   in sequence. It only adds the pair to history once both results have
   passed analysis and identity checks. **Slice plate** runs A alone.
3. Compare A, B and **B − A**. Select time or mass for source lines. Use
   **Compare slicer settings** for selected resolved defaults, with differences
   first. Open **Native profile gaps** for the complete field counts.
   A slicer's total can include startup time. Its model-only time is
   listed separately where available. **Ask about this comparison** can
   explain the estimate differences offline.
4. Select **Overlay layer paths** to inspect the same Z on the same printer
   and pose. Cyan marks A, orange marks B and grey marks shared segments.
   Toggle groups, scroll to zoom, drag to pan and click a segment to trace
   its source. Select the zoom percentage to fit the view. **Show both
   layers in 3D** brings the two layer sliders to that height. Orbit together
   or move each layer independently.
5. For a second experiment change one setting, slice again, then compare
   with a recent result. History can also compare printers. The scope note
   lists changes to pose, printer or requested settings. A different
   printer or pose disables the exact XY overlay.
6. Choose A or B before **Save G-code** or **Save 3MF**. The 3MF contains
   geometry, native settings and the same G-code used for analysis.
   Headless slicers can omit previews. **Export report** writes the native
   receipt and a separate transfer record with file identities and settings.
   The source STL, imported G-code and prior saved files are left intact.

### Read the native profile comparison

**Compare slicer settings** lists selected effective settings with their
units. Known differences come first, followed by any one-sided fields.
Load and unload allowances are values used by the estimator. A missing
field stays unknown. For the written declarations and their lines in the
actual G-code, choose **View profile evidence → Compare declared settings**.

**Native profile gaps** counts every top-level key in the verified private
inputs. It keeps the following stages separate.

| Stage | What the counts compare |
| --- | --- |
| Inherited | Parent and included values before each leaf. A dash means the original source files are unavailable. |
| Stock | The resolved machine, process and filament profiles before Studio edits. |
| Studio overrides | Layer height, first layer, infill, supports, plate and arc fitting. |
| Sent | The three actual input documents, including the process overrides. |
| Resolved by slicer | The whole effective settings document that the engine exported. This can include additional defaults. |

**A only** and **B only** count keys absent from the other document.
**Changed** counts shared keys with different JSON values. **Equal** uses
structural equality, including array order and value types. A numeric string
and a number differ. Different spellings stay separate. Counts include
metadata, machine templates and opaque fields. Do not add the rows or
interpret the totals as the number of toolpath changes. Two equal values
can have different meanings across engines.

The transfer companion's optional `adapterComparison` records the scope and
counts separately from the original Blood receipt. Studio checks the exact
input and effective document digests before computing them. Reopening
a project compares the archived bytes. The comparison does not read a
newly installed preset as a substitute. A legacy entry without the native
documents, or the separate Ender-3 INI, cannot provide the full comparison.
[Preset history](presets.md) explains how to keep and review individual
versions. The field counts never disclose private keys or values.

### What the overlay counts

Only horizontal model and support segments with resolved endpoints at
unambiguous shared heights qualify. Equal endpoints in either direction
match one to one, including repeats. Two shorter moves do not match one
longer move. Rounding, subdivision and missing commands can change the
counts. A match says nothing about speed, order, bead width or quality.
Blank regions may include unresolved paths.

The CC2 overlay uses known positive advance. P1S firmware and conditional
AMS operations can leave channel selection and retraction recovery unknown.
Its preview shows resolved **positive E commands**, which can include
recovery. Derived fresh material, cost and tool changes remain unknown.
Even with arc fitting disabled, startup and support paths can contain arcs.
Studio draws qualified P1S XY arcs after explicit G17. An arc counts once
and matches only another arc with the same endpoints, centre and bend,
including the reverse traversal. Unsupported curves leave gaps.

In **Inspect**, select the **Positive E** row under layer filament.
Review slicer declarations beside the derived layer and job subtotals.
Choose **Inspect first arc** to jump to the curve and check its source. These subtotals include
standalone primes, so the chart of drawable commands has a narrower scope.
See [receipt limits](receipt.md#p1s-curves-and-commanded-e).

### Compare files you already have

Import two plain G-code files together. Studio checks each header, model
and flavor against the selected profiles. Use **Compare declared settings**
to compare source values, including infill or first-layer fields where
present. Select a value to see its original line. An absent or duplicated
declaration has no single comparable value. Similar names from different
slicers stay separate. Imported files cannot establish identical geometry
or pose. The same restrictions apply if they happen to be byte-identical
to a previous local slice.

For single-colour prints the comparison leads with slicer estimates when
available. Use **Next bridge A** and **Next bridge B** to compare the same
feature at different heights. A bridge summary counts straight XY segments
over 5 mm with known positive advance and gives the dominant axis. Lengths
include anchors. The number of segments cannot tell you the unsupported
span or whether the bridge will print well.

## One controlled example

The flat reference mesh spans 42 × 42 × 9.2 mm. Each slicer received one mesh,
PLA, a 0.4 mm nozzle, a textured PEI plate, a 0.20 mm first layer, 0.20 mm
layers, 15% infill and supports off. The time ranges below cover two
batches of five runs per target. We also checked mass and layer count
on every run of the second batch. Each had 46 layers.

| Printer | A | B | B − A |
|---|---|---|---|
| CC2 | ElegooSlicer 18m 50s, 6.07 g | OrcaSlicer 17m 21s, 6.07 g | −1m 29s, 0.00 g |
| P1S | Bambu Studio 20m 45s–20m 50s, 6.08 g | OrcaSlicer 20m 54s, 5.80 g | +4s to +9s, −0.28 g |

Bambu Studio's estimated time and path layout varied on repeated runs with
the same settings. Each saved result identifies the exact export. The CC2
profiles differed in load and unload allowances. The P1S presets differed
in solid infill, seam gap and other defaults. These comparisons include
the effects of native presets and estimation methods. They cannot isolate
one algorithm or predict actual duration, consumption or surface finish.

### Field counts from one native replay

The [headless replay](#reproduce-the-checks-offline) ran the same
6,010-triangle Vortex source, rotated
+90° around X at unit scale, through all four installed combinations. Each
adapter checked 18,030 placed triangle corners. The posed STL SHA-256 was
`d25244a298a4ea9b8064aca6ed9208f08a3a1c03613a4671f542b06e8aa86d7a`.
The six Studio overrides matched in both pairs. These are the independent
profile counts for that run, with A and B ordered as above.

| Printer and stage | A only | Changed | B only | Equal |
| --- | ---: | ---: | ---: | ---: |
| CC2 stock machine | 2 | 4 | 1 | 88 |
| CC2 stock process | 3 | 1 | 0 | 140 |
| CC2 stock filament | 0 | 2 | 0 | 61 |
| CC2 resolved by slicer | 4 | 51 | 121 | 587 |
| P1S stock machine | 6 | 3 | 1 | 107 |
| P1S stock process | 25 | 0 | 2 | 193 |
| P1S stock filament | 10 | 8 | 0 | 131 |
| P1S resolved by slicer | 161 | 49 | 286 | 426 |

The P1S stock process profiles agreed on all 193 shared fields. They also
had 27 fields present on just one side. After resolution, Bambu Studio
reported zig-zag solid infill and OrcaSlicer reported monotonic solid
infill. Treating a zero in the **Changed** column alone as profile parity
would miss both the one-sided keys and the effects of engine defaults.

| Export SHA-256 prefix | Engine and printer | Declared estimate | Selected source check |
| --- | --- | --- | --- |
| `c14ce5c9e0d8` | ElegooSlicer CC2 | 18m 50s · 6.07 g | L77087 · `machine_load_filament_time` 51 s |
| `ce66a7ceec1f` | OrcaSlicer CC2 | 17m 21s · 6.07 g | L77468 · `machine_load_filament_time` 29 s |
| `d4dcf7988f2b` | Bambu Studio P1S | 20m 46s · 6.08 g | L481 · `seam_gap` 15% |
| `f76ca731eb7a` | OrcaSlicer P1S | 20m 54s · 5.80 g | L532 · `seam_gap` 10% |

All four analyses were partial. The P1S exports left channel history,
fresh material and price unresolved. The selected source checks agree with
the resolved profiles. Neither field isolates the cause of the time or
mass difference. Export hashes, source lines and estimates can vary on
another run. After reopening a project, check the displayed A and B
identities before interpreting the sign or the one-sided counts.

## Handoff checks

The CC2 and P1S adapters use stock machine, process and PLA profiles.
The supported overrides are 0.15, 0.20 or 0.25 mm layers, 10, 15, 20 or
30% infill and supports on or off. Arc fitting is disabled. The centered
preparation envelope is 215 × 215 × 250 mm to stay inside both stock
profiles and their corner exclusions. It is a part-size check only.
The prepared mesh contains no paint or assembly metadata. These adapters
accept no custom G-code or multi-filament input.

Headless access is explicit for each supported printer and build. The
host rejects unrecognized arguments and checks the reviewed engine and
profile identities. Studio excludes post-processing hooks before launching
the engine and checks that the effective configuration reports none. The
reviewed vendor templates can appear in a file. Studio never sends those
instructions to a device. Imported native profiles stay in private history
and cannot become slicer arguments.

The [installer](../tools/install-slicers) verifies pinned downloads and
resolves preset inheritance. The [adapter](../workbench/slicers.py)
runs each external program in a fresh offline Bubblewrap sandbox. It
checks the exported settings, archive contents, plate transform and
every placed triangle corner against the input in order, within 0.0001 mm.
A repair or reordering can therefore cause rejection even at unchanged
bounds. Review the mesh independently. The analyzer receives the original
G-code unchanged. The [Bambu CLI guide](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)
describes the underlying vendor interface.

### Reproduce the checks offline

Use the [setup steps](setup.md) to install the required local tools,
build Blood and generate Vortex 42. Only the Ender-3 route needs the
separate PrusaSlicer installation. Run the following from the repository
root with the CC2 and P1S engines and original native profiles installed.

```sh
tools/install-slicers --check
node workbench/verify-adapters.mjs --native
KESSHO_TEST_SLICERS=1 node --test workbench/test/adapters.test.mjs
KESSHO_TEST_SLICERS=1 node --test --test-name-pattern='^real (cc2|p1s) pair|^a silent repair' workbench/test/external.test.mjs
node --test tests/adapters.tear.test.mjs
```

The headless replay prints JSON with the source and posed digests, engine
and profile identities, hashes of each sent and resolved document, selected
effective settings, field counts, output and receipt digests, and one
source check per side. It verifies the same G-code inside each sliced 3MF
and in Blood's input. It discards the staged files. To keep actual
artifacts, use the confirmed save actions in Studio during the live run.

The optional Ender-3 check uses the [reviewed preset](setup.md#reproduce-the-vortex-demo).

```sh
KESSHO_SLICER_PRESET="$PWD/.local/ender3.ini" node --test workbench/test/slice.test.mjs
```
