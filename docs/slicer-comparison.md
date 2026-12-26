# Compare two slicers on one part

Choose a printer, keep the part and pose fixed, then compare what two
slicers actually wrote. Studio can also compare two existing G-code exports
without installing a slicer.

## Tested combinations

| Printer | Local engines | Import | Save from a local slice |
|---|---|---|---|
| Elegoo Centauri Carbon 2 | [ElegooSlicer 1.5.3.5](https://github.com/elegooofficial/ElegooSlicer/releases/tag/v1.5.3.5) and [OrcaSlicer 2.5.4](https://github.com/OrcaSlicer/OrcaSlicer/releases/tag/v2.5.4) | Plain G-code | Original G-code and sliced 3MF |
| Bambu Lab P1S | [Bambu Studio 02.09.02.65](https://github.com/bambulab/BambuStudio/releases/tag/v02.09.02.65) and OrcaSlicer 2.5.4 | Plain G-code | Original G-code and sliced 3MF |
| Creality Ender-3 | [PrusaSlicer 2.9.2](https://github.com/prusa3d/PrusaSlicer/tree/version_2.9.2) with the separate reviewed preset | PrusaSlicer including ENDER3BLTOUCH and Cura 5.0.0 | Original G-code |

The [import matrix](../engine/README.md#import-profiles) also covers Neptune 3
and Ultimaker examples. BLTouch support applies to import. Studio has no
Creality Print adapter, generic 3MF importer, device upload or print action.
These combinations were checked offline. Every export needs independent review
for the printer, firmware, plate and material.

## Try a pair

1. Follow [setup](setup.md#install-the-cc2-and-p1s-slicers) once, then run
   `tools/studio`. **Open STL** accepts a single ASCII or binary STL in
   millimetres. For the example below, generate [Vortex 42](setup.md#reproduce-the-vortex-demo),
   choose **Try Vortex 42**, ask “Lay it flat” and review **Apply change**.
2. Select **Printer** and check **Slicer A** and **Slicer B**. Choose
   **Slice & compare**. The host sends the same posed STL to each program
   in sequence. It only adds the pair to history once both results have
   passed analysis and identity checks. **Slice plate** runs A alone.
3. Compare A, B and **B − A**. Select time or mass for source lines. Use
   **Compare slicer settings** for selected resolved defaults, with differences
   first. A slicer's total can include startup time. Its model-only time is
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

The flat Vortex measured 42 × 42 × 9.2 mm. Each slicer received one mesh,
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

## Handoff checks

The CC2 and P1S adapters use stock machine, process and PLA profiles.
The supported overrides are 0.15, 0.20 or 0.25 mm layers, 10, 15, 20 or
30% infill and supports on or off. Arc fitting is disabled. The centered
preparation envelope is 215 × 215 × 250 mm to stay inside both stock
profiles and their corner exclusions. It is a part-size check only.
There is no paint, assembly, custom G-code or multi-filament input.

The [installer](../tools/install-slicers) verifies pinned downloads and
resolves preset inheritance. The [adapter](../workbench/slicers.py)
runs each external program in a fresh offline Bubblewrap sandbox. It
checks the exported settings, archive contents, plate transform and
every placed triangle corner against the input in order, within 0.0001 mm.
A repair or reordering can therefore cause rejection even at unchanged
bounds. Review the mesh independently. The analyzer receives the original
G-code unchanged. The [Bambu CLI guide](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)
describes the underlying vendor interface.

For checks with all four installed combinations run

```sh
tools/install-slicers --check
KESSHO_TEST_SLICERS=1 node --test workbench/test/external.test.mjs
```
