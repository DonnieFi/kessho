# Mark 01 · a two-volume badge

An original model made here for the Kessho orientation experiment. Coordinates and
glyph outlines are in [badge.scad](badge.scad); no fonts, machine data, customer
meshes or downloaded geometry. The source is [MIT-licensed](../../LICENSE). Generate only in a fresh
private directory. OpenSCAD 2021.01, Python 3.11+ (standard library), Bash:

```sh
experiments/cc2/mesh.sh "$OUT"
python3 experiments/cc2/check_mesh.py "$OUT"
```

One assembly, **one** copy, units mm. Base 44 × 16, clipped corners, 2.4 thick.
Raised lettering 0.8 thick, interface z=2.4, no gap or overlap. Map part 0 to
logical T0 (Obsidian #222936) and part 1 to T1 (Ember #FF512E), both Elegoo
PLA @ECC2. A slicer filament index is one-based. No verified physical slot.
Do not independently centre, rotate or arrange the parts.

| Scenario | Same transform applied to both volumes | Placed envelope (mm, XYZ) |
| --- | --- | --- |
| A face up | (x+128, y+128, z) | 106–150, 120–136, 0–3.2 |
| B on long edge | +90° about X then (128, 129.6, 8) translation | 106–150, 126.4–129.6, 0–16 |

Both sit on z=0 inside the stock 256 mm cube, clear of the front-right exclusion.
Run the checker to verify matched vertex sets, closed oriented edges, positive
volume, seating and envelope limits. The fixed no-support policy makes B a
deliberate trade-off: narrow contact, chamfers and overhanging text can fail.
Bed fit and a successful slice are **not** evidence of adhesion, appearance or
printability. Use [the experiment protocol](../../docs/experiment.md).

## Regenerate both stock CC2 CANVAS plates

Obtain [ElegooSlicer_Linux_V1.5.3.5.AppImage](https://github.com/elegooofficial/ElegooSlicer/releases/tag/v1.5.3.5)
separately. It is not vendored. Tested with Python 3.13.5, Bubblewrap 0.12,
OpenSCAD 2021.01 and GNU coreutils on x86-64 Linux with user namespaces. Set
`APPIMAGE` to the local file and `PAIR` to a **new** directory outside the
checkout (parent must exist). No network, device or special privileges needed.

```sh
chmod u+x "$APPIMAGE"
python3 -B experiments/cc2/export_pair.py "$APPIMAGE" "$PAIR"
sha256sum "$PAIR"/{A,B}/out/plate_1.gcode "$PAIR"/{A,B}/effective.json
```

[Generator](export_pair.py) checks the official release asset SHA-256 **before**
running it, extracts on a private mount and invokes the CLI twice in fresh
namespaces with a private config and no network, printer devices, home or
desktop mounted. It takes no untrusted model or settings arguments. If isolation
or vendor validation fails, reject the run. Do not rely on a half-written plate.
Only a complete run writes `manifest.json` with both projects, STL, G-code,
settings, model, vendor ancestor, release and script digests. Verify that file
against the original inputs each time you resume. Do not open arbitrary archives
with this tool; it reads only projects it just generated.

Fixed on both plates: [exact profile chains and limits](../../docs/sources.md);
one assembled part, by layer, 0.20 mm first and subsequent heights, Cool Plate,
two walls, 15% infill, no supports, prime tower **on** at (178,185), stock flush
matrix (0,517;231,0) mm³ × 1, relative E, same two PLA definitions and colours,
no post-processing. Do not let the CLI arrange either object independently.
The position and two colour keys are explicit overrides. No physical
material, print attempt or currency is implied by this profile.

### Reviewed identification facts · private proof only

| Item | SHA-256 |
| --- | --- |
| Vendor AppImage | `7b3b3f08e0d0d51bb472c85865d1be9b0c28385423daba1cb0c3b225d0101afc` |
| Source model | `f7491d89cb047799f83153240d47689c5241152e86a2f006b53e9c13ea7e9e6f` |
| Resolved settings, both | `b4b44037f1e20ae3ebb6a3c185dcb102aec6c5774c7e003e3e8f32cf6c0a6d90` |
| Sealed manifest | `52e74b94ab564f20f86886140d6be06742525ef75cb95f17af9d3b1ba5c1aa45` |
| Plain A | `9a8415eff967c2cc62ccbcf3b3bc87981b58fdab64a480f9f3e82f55ef3167b4` |
| Plain B | `8bebb31f3156c7980cb251345070fb2203ea892ce971e1d169cf256746bf01b0` |

Do not expect fresh digests to equal a prior job. A multi-CPU trial produced
different travel ordering and progress records on B. The generator restricts
itself and its children to one available CPU. Two fresh paired runs here then
differed only at line 2 (timestamp), not a portability guarantee. Compare exact
bytes for replay; **never rewrite** the file or mask new differences. Re-annotate
new inputs. Both return codes must be 0, embedded and plain streams identical,
assigned volumes intact (checked against every transformed vertex) and both
effective settings digests as above. Check the CC2 identity and actual
transitions in the text, not just the filenames.

Rights disposition: only original source and reviewed fingerprint facts here.
Both raw files, both 3MFs, all presets, meshes, screenshots of vendor software,
annotations and generated baselines stay in private evidence storage. No
personal paths or credentials found by sanitizer on plain jobs or manifest;
all 13 members of each project checked for private path/token patterns. This
is not permission to redistribute any of those files.

## Independent annotation before analysis

Keep each fresh job and its reference outside Git. Open the **plain** file in
the same offline release's Preview, never Device. Record Model/Flushed/Tower
and total columns, displayed rounding, filament changes versus nozzle changes,
layer and time labels. Capture both previews locally. Review the original with
`nl -ba` (including blank lines), not a regenerated viewer or Kessho output.

1. Hash each file. Identify the machine, process, diameter, material, layer and
   actual version from the header and configuration. Verify volume assignments
   against the project. Mark the executable span; never expand settings.
2. Make a line table of all M6211 targets, L values and immediately following
   selections. Distinguish startup, repeat and change. Check the sequence against
   the badge dimensions, layer heights, tower markers and preview. Record each
   marker pair, feature start, unknown macro, ending arc and possible invalidation.
3. For this relative-E pair only, independently accumulate signed E in decimal
   per tool. Increases in each channel's running maximum are explicit advances;
   annotate their lines, layers and roles. Do not reset sums on G92, transfer
   debt or charge requests again. This checks recovery by a different method
   than a debt ledger. Preserve preview, requested and footer quantities even
   when they disagree. No inferred physical results.
4. Freeze the written rationale, per-line terms, source identities and preview
   hashes **before** analysis. A different file requires a new record. The
   internal reference followed these steps; it is not a golden file generated
   by the program. Raw derivatives remain private.
