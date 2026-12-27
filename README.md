<h1 align="center"><img src="assets/kessho.png" alt="Kessho 結晶" width="100%"></h1>

<p align="center"><strong>Slice one model several ways. Compare any two results. Trace a toolpath back to its G-code.</strong></p>
<p align="center">
  <a href="#run-locally">Quick start</a> ·
  <a href="#try-vortex-42">Try Vortex 42</a> ·
  <a href="#slicer-support">Slicer support</a> ·
  <a href="#preview-4">Preview 4</a> ·
  <a href="engine/README.md">CLI</a> ·
  <a href="workbench/README.md">Workbench</a> ·
  <a href="LICENSE">MIT</a>
</p>

**Kessho 結晶** is a local 3D printing workbench for Linux. Start with a model or open G-code you already have. Orbit the part, scrub through layers, and select a strand to see the exact instruction that drew it. No account or printer connection required.

**[Studio 0.1.0 preview 4](https://github.com/DonnieFi/kessho/releases/tag/v0.1.0-preview.4)** adds 3MF and STEP inspection, preset history, material estimates and [Workshop](docs/workshop.md). Use the [slicer matrix](docs/matrix.md) to compare up to three setups on the Centauri Carbon 2 and Bambu Lab P1S. [Save a project](docs/projects.md) to revisit the same exports without slicing again.

[![Kessho Inspect showing a cutaway of Vortex 42 at layer 23 of 46, with a selected infill path linked to G-code line 57,253](assets/inspect.png)](assets/inspect.png)

### What does a finer layer cost?

We sliced the same Vortex 42 impeller twice with PrusaSlicer 2.9.2, an Ender-3 profile, PLA, a 0.4 mm nozzle and 15% infill. We kept the first layer at 0.20 mm and changed the height of the remaining layers.

| Plan | Layer height | Layers | Slicer estimate |
| :--- | ---: | ---: | ---: |
| A · Standard | 0.20 mm | 46 | 48m 28s |
| B · Fine | 0.15 mm | 61 | 54m 59s |
| **B − A** | **−0.05 mm** | **+15** | **+6m 31s** |

The slicer predicts an extra six minutes and 31 seconds. Actual print time is unknown. Kessho keeps slicer estimates, explicit extrusion, purge requests and physical measurements separate. **Unknown** never means zero.

| Prepare · review a rotation | Compare · follow both estimates |
| :---: | :---: |
| [![Preview a 90-degree turn before applying it](assets/proposal.png)](assets/proposal.png) | [![Two Vortex 42 plans with linked cameras and independent layer controls](assets/compare.png)](assets/compare.png) |

## Run locally

**Experimental source preview.** The clone command downloads the published version. If you already have this checkout, start at `tools/install-blood`. Tested on Debian 13, Linux x86-64-v3. You’ll need Clang 16+, C development tools, Python 3.11+, Node.js 24.4+, npm, curl, Git and a sandboxed Google Chrome or Chromium browser. [Setup and troubleshooting →](docs/setup.md)

```sh
git clone https://github.com/DonnieFi/kessho.git
cd kessho
tools/install-blood
export PATH="$PWD/.local/blood-0.0.23:$PATH"
npm install --ignore-scripts --no-save --no-audit --no-fund @anomaly/tear@0.4.0
tools/check
tools/install-workbench
node workbench/host.mjs --studio
```

Open an [STL, 3MF or STEP design](docs/model-import.md) to explore its pose, or choose **Import G-code**. To try the built-in synthetic trace without any files, run `node workbench/host.mjs` in inspector mode. Only setup needs downloads. The [native CLI](engine/README.md) does not need Chrome.

After setup, the [Linux desktop experiment](docs/desktop.md) can check dependencies, install to a user directory, roll back an upgrade and remove the program while keeping the library.

For small files, the optional [offline browser reader](docs/browser-wasm.md) opens as a local HTML file in Chromium. It accepts up to two 1 MiB G-code files. Build it separately with Blood and an LLVM Wasm linker.

## Try Vortex 42

To reproduce the screenshots, [install the tested PrusaSlicer package and generate the example](docs/setup.md#reproduce-the-vortex-demo). Then launch:

```sh
node workbench/host.mjs --studio --vortex --preset .local/ender3.ini
```

1. Choose **Try Vortex 42**. Type **Lay it flat** in **Ask Kessho**. Review the change from **42 mm to 9.2 mm** high, then click **Apply change**. Nothing is scaled.
2. Select **Slice plate**. In **Inspect**, try **Cutaway**. Select a path and press **S** to see its source.
3. Return to **Prepare**, change the layer height to **0.15 mm** and slice again. Open **Compare** and select **Trace both estimates**.
4. **Export report** saves the native JSON. Saving the slicer’s G-code is a separate, confirmed action. Kessho cannot start a printer.

## Slicer support

**Already have two exports?** Choose **Import G-code** and select both files. [Open the pair](docs/slicer-comparison.md#compare-files-you-already-have) without installing a slicer. Each plain file can contain up to 16 MiB, 250,000 moves and 500,000 lines. A **partial** result flags unsupported commands, incomplete paths or unknown quantities. P1S previews trace positive E commands where geometry is known. AMS history, fresh material and cost stay unresolved. [Profile details](engine/README.md#import-profiles) · [Receipt format](docs/receipt.md)

**Want to slice one model two ways?** After [setup](docs/setup.md), install the optional engines once and launch Studio.

```sh
tools/install-slicers --download
tools/studio
```

1. Open a model, choose **Centauri Carbon 2** or **Bambu Lab P1S**, then **Slice & compare**. Both slicers receive the same posed mesh, layer height, infill and support choice. Their native defaults can still differ.
2. Select **Overlay layer paths** to see where the toolpaths diverge at the same height. **Compare slicer settings** shows the differences in the profiles. Press **W** for startup, model, shutdown or unclassified findings.
3. Open [**Compare priorities**](docs/matrix.md#compare-priorities) to weigh time against grams. In **Prepare**, [**Slicer matrix**](docs/matrix.md) runs up to three setups across both printers. Sort the estimates, then open any pair. [Vortex walkthrough and results](docs/slicer-comparison.md)

| Slicer | Tested G-code imports | Slice a prepared mesh inside Kessho |
| :--- | :--- | :--- |
| ElegooSlicer 1.5.3.5 | Centauri Carbon 2, including the CANVAS reference pair | Centauri Carbon 2 |
| OrcaSlicer 2.5.4 | Centauri Carbon 2, Bambu Lab P1S | Centauri Carbon 2, Bambu Lab P1S |
| Bambu Studio 02.09.02.65 | Bambu Lab P1S | Bambu Lab P1S |
| PrusaSlicer 2.9.2 | Ender-3 including ENDER3BLTOUCH, Neptune 3, Ultimaker S7 | Ender-3 with the reviewed preset |
| Cura 5.0.0 | Ender-3, Ultimaker S5 | Import only |

Studio asks isolated external slicers to generate the toolpaths. The [native Blood engine](engine) analyzes unchanged G-code. Standard slicing uses one prepared mesh, one PLA filament and a 0.4 mm nozzle. The CC2 and P1S adapters can **save** a live sliced 3MF. [**Slicer support**](docs/slicer-comparison.md#adapter-support) in Analysis settings lists each adapter's import, slice and export capabilities.

## Prepare and compare designs

| Design | Support in Prepare |
| --- | --- |
| STL | ASCII or binary up to 8 MiB. Millimetres assumed. |
| 3MF | Build parts, placements and supported display paint up to 16 MiB. Embedded toolpaths and slicer settings stay inert. |
| STEP / STP | Assemblies up to 16 MiB with the optional `tools/install-step` reader. Surfaces become triangles. |

Review [the conversion](docs/model-import.md) before choosing **Use geometry only**. Saved projects retain the original files and inspection colours. Standard slicing flattens parts and omits paint. For a two-volume 3MF, [**Review two colours**](docs/painted-handoff.md) can keep both parts together and swap logical filaments in ElegooSlicer for the CC2.

| What would you like to check? | Where to start |
| --- | --- |
| How would a rotation affect the first layer? | [Orientations](docs/orientations.md) compares height, contact area and downward-facing surfaces. Review shaded exclusions before applying a pose. |
| Can I return to a setup? | [Projects](docs/projects.md) saves a pose and its slices on a branch. [Compare saved plans](docs/projects.md#compare-two-saved-plans) opens two archived results while preserving current edits. [Preset history](docs/presets.md) shows what changed and which settings can transfer. |
| What explains this difference? | [Check paths](docs/path-review.md) links bed conflicts, bridges and material rules to source moves. [Purge & cost](docs/colour.md) separates logical changes, flush requests and priced advance. Actual waste needs separate measurements. |
| Would a different layout cost less per good part? | [Scenario study](docs/scenarios.md) compares each whole plate and the assumed usable output. [Trade-offs](docs/frontier.md) ranks up to eight alternatives. Change priorities, set a plan aside and inspect the source behind each option. |
| Does the slot fit? | [Fit coupon](docs/parametric-fit.md) lets you record a reading and review a proposed dimension before saving a new model. |

## Workshop and outcomes

Try the [Workshop exercise](docs/workshop-proof.md) with a real CC2 export and two simulated outcomes. No printer is required.

1. **Record the equipment.** In [Workshop](docs/workshop.md), keep each printer separate even when two share a name. [Machine history](docs/machine-history.md) tracks service, nozzle changes and calibration. **View examples** opens simulated devices without saving anything.
2. **Check stock.** Record [spools](docs/spools.md) by lot and weight or review an offline Spoolman JSON file. [Map filament](docs/filament-mapping.md) links tools, feeds and spools. [Check printers](docs/printer-fit.md) compares model fit, available stock after reservations and material cost for a part or a batch. Review the whole plate in the slicer before any manual handoff.
3. **Compare the result.** [Project log](docs/measurements.md) attaches a success or failure to the exact slice. Record timing, material, waste or fit alongside the unchanged forecast. [Replay attempt](docs/attempt-replay.md) shows recorded events beside the planned path. A proposed match is a hypothesis.
4. **Check earlier observations.** [Recall attempts](docs/attempt-recall.md) finds comparable outcomes and disagreements in records you select. A local [ETA study](docs/eta.md) compares forecasts with later consented completions. An isolated synthetic trial demonstrates the method. Accuracy on real prints remains unverified.

Studio stores [private records and keys](docs/projects.md#private-storage) locally. It never connects to a printer. Try [offline CANVAS replay](docs/canvas-replay.md) with synthetic CC2 examples to see what stays unknown after a disconnect. Physical tray mapping awaits confirmation.

## Local assistant and agents

**Offline tools** handle measurements, comparisons and edit previews without a language model. Add `--local-ai` to use an existing local Ollama instance with `qwen3.5:9b` for other questions. The optional [stdio MCP interface](workbench/README.md#ask-kessho-and-external-agents) lets Codex or another compatible client inspect one STL and propose edits, or read a summary of two selected exports. All edits need review in Studio. The agent has no slice, save or print tool.

The [CaliClaw preparation harness](docs/preparation-receipt.md) can check an optional receipt against exact files and a local revision after slicing. For Hamono, OpenClaw and Home Assistant, [offline explanations](docs/explanations.md) show selected fields from a local record. Review the output before sharing.

## Preview 4

| What to try | How to start |
| --- | --- |
| Compare plans | [Inspect a 3MF or STEP model](docs/model-import.md), compare native presets and trace colour changes to the G-code. |
| Check materials | Use [Workshop](docs/workshop.md) to match a plan to printers, nozzles and spools. Record time, material use and failed attempts alongside the original forecast. |
| Try a local install | Build the [experimental Linux desktop](docs/desktop.md) on the target system and rehearse rollback and recovery with a separate project library. |

**Validation still open.** Owner usability testing and live CC2 tray validation are pending. The [Workshop example](docs/workshop-proof.md) uses simulated equipment and outcomes. Kessho does not connect to or operate a printer.

In the [Vortex comparison](docs/matrix.md#example-from-vortex-42) both CC2 slicers estimated **6.07 g**, but their times differed by **89 seconds**. Studio shows the estimate scope and source lines. A changed pose, an unverified model or overlapping repeat ranges can rule out a justified choice.

## Explore the evidence

- **[One badge, two orientations](docs/proof.md)** — why the same two colours produced 1 planned filament change face up and 40 on edge.
- **[Verification](docs/verification.md)** — Blood tests, Tear properties, state traces and independent checks.
- **[Architecture](docs/architecture.md)** · **[Contributing](CONTRIBUTING.md)** · **[Safety & privacy](SECURITY.md)** · **[Third-party boundaries](docs/artifacts.md)**

The name is a play on **結晶** (crystal or crystallization) and **血漿** (blood plasma). Both are read *kesshō* in Japanese.

[MIT](LICENSE) covers original Kessho code, documentation, artwork and procedural designs. See [the distribution inventory](docs/artifacts.md) for separately installed tools, notices and what stays local. Your models, jobs and third-party profiles keep their own terms.
