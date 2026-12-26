# Kessho · evidence boundary for a stock CC2 Combo

Review: 2026-12-25. Pins below are observations, not floating runtime dependencies.
Release metadata checked on GitHub; only Blood and ElegooSlicer were installed
for this audit. No running printer or installed firmware was inspected. The
original Kessho software is [MIT-licensed](../LICENSE). No upstream implementation
or preset is copied into the core. A licence on one file is not a licence on
bundled models, fonts, output files, devices or third-party libraries.

## Native boundary

**anomalyco/blood** · [v0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23) · [`f3fc22cb0beab5bef698feaf274a7d472deb61af`](https://github.com/anomalyco/blood/tree/f3fc22cb0beab5bef698feaf274a7d472deb61af) · [MIT](https://github.com/anomalyco/blood/blob/f3fc22cb0beab5bef698feaf274a7d472deb61af/LICENSE).
Read the [coding skill](https://github.com/anomalyco/blood/blob/f3fc22cb0beab5bef698feaf274a7d472deb61af/skills/blood/SKILL.md), guides and
[verification package](https://github.com/anomalyco/blood/blob/f3fc22cb0beab5bef698feaf274a7d472deb61af/pkg/verify/README.md). Use a pure
typed library, bounded file capabilities at the entry point and repeatable
seeds, not a host-language analyzer. [Executed preflight](preflight.md) records
the release binary, manifest, compiler and native tests. No dependency on a
moving development compiler.

## What the vendor emits

**elegooofficial/ElegooSlicer** · [v1.5.3.5](https://github.com/elegooofficial/ElegooSlicer/releases/tag/v1.5.3.5) · [`3f1042e9e44c4ad10a721d7c9432c8fe15205202`](https://github.com/elegooofficial/ElegooSlicer/tree/3f1042e9e44c4ad10a721d7c9432c8fe15205202) · [AGPL-3.0](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/LICENSE.txt).
Behavioral reference and separately installed slicer only. The Linux AppImage
identifies as 1.5.3.5 in generated files. Its help banner reports the Orca
compatibility version 2.4.2: see [version.inc](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/version.inc) and
[banner](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/ElegooSlicer.cpp#L7271). Do not identify an export by banner or filename.

- Compared **all eleven** preset files in the image to the pinned Git tree by
  blob ID. Resolve by exact name, overlaying parents **first**, omitting only
  the resolved inherits link. From the [ECC204 leaf](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/resources/profiles/Elegoo/machine/ECC2/Elegoo%20Centauri%20Carbon%202%200.4%20nozzle.json)
  (SHA-256 `06ce79b9ad2d9e40bffa786f2df5199ec33add8d31b70cd4e5ea687c9fcc2039`):
  `Elegoo Centauri Carbon 2 0.4 nozzle` → fdm_elegoo_3dp_001_common →
  fdm_machine_common. Klipper flavor, support_mms=1, 256 mm cube, front-right
  exclusion. This is a multi-material **single nozzle**, not two nozzles.
- Default process PECC204020: `0.20mm Standard @Elegoo CC2 0.4 nozzle` →
  fdm_process_elegoo_04020 → fdm_process_elegoo_common → fdm_process_common.
  Prime tower on, supports off, arc fitting off (an end macro can still use G2).
- Default filament EPLAECC2: `Elegoo PLA @ECC2` → Elegoo PLA @base →
  fdm_filament_pla → fdm_filament_common. Diameter 1.75 mm, density 1.25 g/cm³;
  cost 20 does not establish a currency or a purchase price.
- [Assembly input](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/ElegooSlicer.hpp#L20-L39) groups both parts
  with one assemble index, one-based filament IDs and a common translation. Do
  not combine that [mode](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/ElegooSlicer.cpp#L1596) with transforms.
  Tested locally: two isolated single-plate slices wrote plain G-code, a
  project containing that stream and resolved JSON. Rejected the first trial:
  default tower at (165,250) extended beyond y=256, [area bit 4](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/libslic3r/GCode/GCodeProcessor.cpp#L1952)
  and [CLI -102](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/ElegooSlicer.cpp#L6216-L6225). Moving the **tower**
  to (178,185) identically on both plates passed. Never bypass that check.
- [Purge conversion](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/libslic3r/GCode.cpp#L885-L959) divides
  volume by filament area to get requested filament length. Example: 517 mm³
  ÷ (π × 0.875² mm²) ≈ 214.944 mm. Do not add it to E or the slicer total.
  [Change count and mass](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/libslic3r/GCode.cpp#L3594-L3599)
  and [normal time](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/libslic3r/GCode/GCodeProcessor.cpp#L1113)
  are separate declarations. [Viewer](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/slic3r/GUI/GCodeViewer.cpp#L1601)
  links the current vertex to a G-code ID. Retain explicit one-based source
  lines rather than guessing indices from tessellated geometry.

## What the file cannot prove

**elegooofficial/CentauriCarbon2** · [v1](https://github.com/elegooofficial/CentauriCarbon2/releases/tag/v1) · [`5a2ea7fc03e707552701b1a69f463699cbd39230`](https://github.com/elegooofficial/CentauriCarbon2/tree/5a2ea7fc03e707552701b1a69f463699cbd39230) · [GPL-3.0](https://github.com/elegooofficial/CentauriCarbon2/blob/5a2ea7fc03e707552701b1a69f463699cbd39230/LICENSE).
Firmware **source** for reasoning only. Not installed or probed.

- [Canvas handler](https://github.com/elegooofficial/CentauriCarbon2/blob/5a2ea7fc03e707552701b1a69f463699cbd39230/elegoo/extras/mmu.cpp#L3229-L3383) reads T
  (0–31 logical), A (extrusion check, **not** by itself a swap or startup
  flag), K (single flush length), L (length), M/N (old/new E rates),
  I/J (fan), P (cooling), Q/S (old/new temperatures), R (high limit),
  C/D (old/new retract). There are defaults, limit checks (L 10–1000)
  and a same-channel early return. Preserve literal L0 as written, not 10.
  Tool-to-channel remapping, hidden movements, actual flushing, loading,
  temperatures, recovery and consumption cannot be recovered from this file.
- Stock pattern: startup M6211 with A1, T0 and L200 followed by T0 means **one
  planned load**, zero swaps. A same-target request with L0 and another T0
  means no swap. A later T1 target with L214.944 and a matching T1 means
  **one planned change**. Count the pair once. Preserve conflicting evidence,
  unknown previous tools, repeated confirmations and missing lengths.
- [Tower tags](https://github.com/elegooofficial/ElegooSlicer/blob/3f1042e9e44c4ad10a721d7c9432c8fe15205202/src/libslic3r/GCode.cpp#L1186-L1201) enclose more than
  deposition: travel, resets and tool decisions can also be inside.
  [Condition dispatcher](https://github.com/elegooofficial/CentauriCarbon2/blob/5a2ea7fc03e707552701b1a69f463699cbd39230/elegoo/gcode.cpp#L753-L937) has runtime
  predicates including ENABLE_CANVAS and PRINT_TOOL. No WIPE_TOWER predicate
  was found at this pin; the [skip flag](https://github.com/elegooofficial/CentauriCarbon2/blob/5a2ea7fc03e707552701b1a69f463699cbd39230/elegoo/gcode.cpp#L1174-L1185)
  is not a general nesting stack. For the **as-written plan** report the
  tower-inclusive trace with an explicit assumption, never assert it ran.
  Unknown conditions or nested constructs cannot be summed as both alternatives.
- [Modal moves](https://github.com/elegooofficial/CentauriCarbon2/blob/5a2ea7fc03e707552701b1a69f463699cbd39230/elegoo/extras/gcode_move.cpp#L376-L427) use relative E
  when XYZ is relative **or** M83 is active. G90 restores the separately
  stored E mode. [G20 through G92](https://github.com/elegooofficial/CentauriCarbon2/blob/5a2ea7fc03e707552701b1a69f463699cbd39230/elegoo/extras/gcode_move.cpp#L557-L618):
  inches rejected, G21 mm, coordinate rebase is not physical recovery. Keep
  per-tool debt and distinguish observed commands from hidden macro effects.

## Cross-checks, not code imports

- **OrcaSlicer/OrcaSlicer** · [v2.5.4](https://github.com/OrcaSlicer/OrcaSlicer/releases/tag/v2.5.4) · [`74449c731fb5ebcbb13dd950aa2016feef83a76c`](https://github.com/OrcaSlicer/OrcaSlicer/tree/74449c731fb5ebcbb13dd950aa2016feef83a76c) · [AGPL-3.0](https://github.com/OrcaSlicer/OrcaSlicer/blob/74449c731fb5ebcbb13dd950aa2016feef83a76c/LICENSE.txt). Reviewed
  [CLI assembly](https://github.com/OrcaSlicer/OrcaSlicer/blob/74449c731fb5ebcbb13dd950aa2016feef83a76c/src/libslic3r/Format/AssembleList.cpp),
  [viewer path IDs](https://github.com/OrcaSlicer/OrcaSlicer/blob/74449c731fb5ebcbb13dd950aa2016feef83a76c/src/slic3r/GUI/GCodeViewer.cpp#L544-L547) and
  [time and motion](https://github.com/OrcaSlicer/OrcaSlicer/blob/74449c731fb5ebcbb13dd950aa2016feef83a76c/src/libslic3r/GCode/GCodeProcessor.cpp#L1306).
  Multiple vertices may share a source ID; preserve their provenance. Not a
  substitute slicer or a claim of identical vendor behavior.
- **OctoPrint/OctoPrint** · [2.0.3](https://github.com/OctoPrint/OctoPrint/releases/tag/2.0.3) · [`7bcf9431e3d9fa06484fcebc24dda7fb41ac2c5e`](https://github.com/OctoPrint/OctoPrint/tree/7bcf9431e3d9fa06484fcebc24dda7fb41ac2c5e) · [AGPL-3.0](https://github.com/OctoPrint/OctoPrint/blob/7bcf9431e3d9fa06484fcebc24dda7fb41ac2c5e/LICENSE.txt).
  [Interpreter](https://github.com/OctoPrint/OctoPrint/blob/7bcf9431e3d9fa06484fcebc24dda7fb41ac2c5e/src/octoprint/util/gcodeInterpreter.py#L704-L824)
  tracks modes and a per-tool extrusion high-water mark. Use an independent
  process on the common linear subset, not a CC2 oracle or runtime import.
- **Klipper3d/klipper** · no latest GitHub release returned · [`f80637c298f8cfe7bf4c3fe57b5dbf7d40266e19`](https://github.com/Klipper3d/klipper/tree/f80637c298f8cfe7bf4c3fe57b5dbf7d40266e19) · [GPL-3.0](https://github.com/Klipper3d/klipper/blob/f80637c298f8cfe7bf4c3fe57b5dbf7d40266e19/COPYING).
  [Planner](https://github.com/Klipper3d/klipper/blob/f80637c298f8cfe7bf4c3fe57b5dbf7d40266e19/klippy/toolhead.py#L66-L190) has junction bounds, acceleration
  and lookahead. Length/feed is only an idealized contribution, not a job ETA.
  A rest-to-rest sensitivity model will differ at short segments and corners.
- **bjan/pycentauri** · [v0.9.0](https://github.com/bjan/pycentauri/releases/tag/v0.9.0) · [`2f6d9ed53922ea1d733394706ce2bafd875ae5b4`](https://github.com/bjan/pycentauri/tree/2f6d9ed53922ea1d733394706ce2bafd875ae5b4) · [Apache-2.0](https://github.com/bjan/pycentauri/blob/2f6d9ed53922ea1d733394706ce2bafd875ae5b4/LICENSE).
  [Status mapping](https://github.com/bjan/pycentauri/blob/2f6d9ed53922ea1d733394706ce2bafd875ae5b4/src/pycentauri/cc2.py#L87) and
  [CANVAS status](https://github.com/bjan/pycentauri/blob/2f6d9ed53922ea1d733394706ce2bafd875ae5b4/src/pycentauri/cc2.py#L579) suggest a future separate
  observation boundary. No network calls, telemetry, tray inference or device
  library in this application.
- **DonnieFi/caliclaw** · no latest GitHub release returned · [`d3940b7d753eeb5539c3c61db47aadf855a8a117`](https://github.com/DonnieFi/caliclaw/tree/d3940b7d753eeb5539c3c61db47aadf855a8a117) · [MIT](https://github.com/DonnieFi/caliclaw/blob/d3940b7d753eeb5539c3c61db47aadf855a8a117/LICENSE). Reviewed
  [path validation, hashes and estimates](https://github.com/DonnieFi/caliclaw/blob/d3940b7d753eeb5539c3c61db47aadf855a8a117/backend/app/slicer.py#L26-L100)
  and [revision selection](https://github.com/DonnieFi/caliclaw/blob/d3940b7d753eeb5539c3c61db47aadf855a8a117/backend/app/poc_api.py#L78). Apply the
  evidence pattern to two immutable slices, not a single mutable “current”
  artifact. No service dependency or remote automation.

Review per-file notices, derivative assets, release archives and distribution
obligations afresh before sharing. References above are technical observations,
not a relicensing decision. Roll the pins only with new evidence.
