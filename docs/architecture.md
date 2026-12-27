# Decision 001 · One workbench, an independent analysis engine

**Status:** architectural intent and working source preview, not hardware validation.

The implemented pipeline is **STL → local slicers → plain G-code → native Blood analysis → viewer**. Existing exports enter directly at the analysis step. The [support matrix](../README.md#slicer-support) distinguishes import, slicing and export. External executables generate toolpaths. The local host checks their output before handing it to Blood.

A new workbench should be useful without buying a printer, signing in to a cloud service, or running an agent. The smallest part that can prove this is a reader for two exported jobs. Building a motion controller or another dashboard first would not answer the comparison question.

```text
design revision ──┬── scenario A ── slicer export A ──┐
                  └── scenario B ── slicer export B ──┤
                                                     ▼
                                  Blood: parse → account → compare
                                                     │
                                    evidence + warnings + timeline
                                       ╱             │            ╲
                                text / JSON    3D workbench    optional tools

physical attempt ── measured outcomes ── linked by exact slice, never inferred
```

[Decision 002](control-boundaries.md) keeps local evidence and recorded observations separate from device control. It documents the approval and revalidation a future proposal would need.

## What must be Blood-native

The offline library owns bounded parsing, typed events, machine state, accounting, uncertainty propagation and comparisons. The CLI supplies local file I/O and renders the result. No delegation of the actual analysis to another interpreter. Keep unknown dialect commands visible. Avoid tying the common event model to CC2 opcodes.

Preserve source spans and a way to resolve tool, feature, geometry and path order from the beginning. The first visual proof should reuse the same events as the CLI: inspect a transition in a layer and find the responsible moves. Keep the text receipt compact; a large geometry stream can be a separate, digest-linked artifact. Compare by physical height only where that alignment makes sense. Differently oriented parts need a model-space transform or explicitly independent views.

[Blood by Anomaly](https://github.com/anomalyco/blood) is early pre-alpha. Pin and test a known compiler before depending on its APIs. [Native and Wasm targets](https://github.com/anomalyco/blood/blob/dev/docs/targets.md) are distinct build and verification gates. A GPU interface is not a proven interactive renderer. Keep the library independent of the desktop or browser host.

## What stays outside the engine

- **Slicers.** The host fixes the input mesh, pose, target and allowed overrides before each run. Matching fingerprints bind each artifact to its source. **Slice & compare** adds a pair to history only after both results pass. The [slicer matrix](matrix.md) keeps each successful result even if a later job fails. The [adapter matrix](slicer-comparison.md) lists versions and export capabilities. Upload and start remain outside the application.
- **Workbench:** owns project history, scenario selection, visual editing and comparisons. A change to a mesh, pose, profile, slicer or output invalidates the corresponding current result without deleting history.
- **Workshop:** owns equipment, spool identity, inventory and calibration. A logical tool, a CANVAS tray and a spool are independent identities. A stale reading is not an available spool.
- **Optional consumers:** Local tools can read structured results. No model-generated G-code, printer credentials in receipts or authority to print. No device access, dispatch or flashing in the first proof.

## Two different demonstrations

The offline proof checks a native reader and its two receipts before showing a layer-level explanation. It can be developed with synthetic fragments, but the demonstration requires the real pair. A CLI comparison can pass its own checks without a renderer.

A workbench preview has a higher bar: edit an actual plan, verify the handoff to a compatible slicer, bring the export back, inspect linked 3D differences and reopen the evidence. Preserve the native project or provide an explicit transfer manifest. Warn about any lost units, paint, pose or settings instead of silently accepting a different plan. Test owner comprehension with real examples and measure interaction on large plates. Every visible total must expose its evidence class, assumptions, warnings and source.

## What the alpha taught us

[CaliClaw](https://github.com/DonnieFi/caliclaw) was the alpha. Its [slicing boundary](https://github.com/DonnieFi/caliclaw/blob/main/backend/app/slicer.py) isolates a slicer and reads estimates. Its [preparation flow](https://github.com/DonnieFi/caliclaw/blob/main/backend/app/poc_api.py) ties the current slice to checked artifacts. Carry forward provenance, revision checks, explicit human confirmation and measured fit notes. Replace the single-current-slice assumption with multiple immutable scenarios and attempts. An optional bridge could attach a receipt after preparation, keyed by the exact slice. Never make CaliClaw a runtime dependency.

## Source boundaries

These are reference points for independent implementation and testing, not vendored dependencies or permissions to redistribute files.

| Reference | Why it matters | Licence at review |
|---|---|---|
| [Anomaly Blood](https://github.com/anomalyco/blood) · [verify](https://github.com/anomalyco/blood/tree/dev/pkg/verify) | Compiler, property tests, finite models | MIT |
| [CaliClaw](https://github.com/DonnieFi/caliclaw) | Preparation and user-confirmation patterns | MIT |
| [ELEGOO firmware](https://github.com/elegooofficial/CentauriCarbon2/tree/5a2ea7fc03e7) | Dialect research, not evidence of installed firmware | GPL-3.0 |
| [ElegooSlicer](https://github.com/elegooofficial/ElegooSlicer/tree/2d507e39a96a) · [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer) | Sliced artifacts, preset semantics and behavioural comparisons | AGPL-3.0 |
| [OctoPrint interpreter](https://github.com/OctoPrint/OctoPrint/blob/main/src/octoprint/util/gcodeInterpreter.py) | Differential checks on the supported common subset | AGPL-3.0 |
| [Klipper planner](https://github.com/Klipper3d/klipper/blob/master/klippy/toolhead.py) | Motion estimation reference, not a CC2 simulator | GPL-3.0 |
| [pycentauri](https://github.com/bjan/pycentauri) | Candidate read-only CC2 telemetry adapter, later | Apache-2.0 |

Record exact commits and per-file terms before using any material. Do not copy or translate GPL/AGPL implementation code into a proposed permissive core. A process boundary alone does not resolve licensing. Review code, assets, presets, model rights, generated data and distribution separately before release.
