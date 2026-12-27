# Kessho 結晶 · local workbench

The workbench uses the [native Blood application](../engine/README.md) as its
only analyzer. Build it with `tools/check` first. Use Node 24.4+ with the
locked dependencies (`npm ci --prefix workbench --ignore-scripts --no-audit
--no-fund`). Run `npm test --prefix workbench` for the local tests.

## Studio · prepare a model, slice locally, inspect and compare

The Studio host uses the offline inspector, native analyzer and receipt
format. To slice for the Centauri Carbon 2 or Bambu Lab P1S, follow
[setup](../docs/setup.md#install-the-cc2-and-p1s-slicers). Once the
engines are installed, start Studio with

    tools/studio

The wrapper enables `--studio --slicers`. For Ender-3, derive the separate
[PrusaSlicer preset](../docs/setup.md#reproduce-the-vortex-demo) and pass
`--preset .local/ender3.ini`. Run `node workbench/host.mjs --studio`
for geometry, G-code imports and comparison alone. Add `--vortex` if
you generated the example. The wrapper detects that file automatically.
See the [slicer walkthrough](../docs/slicer-comparison.md) for results,
engine versions and caveats.

In **Prepare**, choose [**Slicer matrix**](../docs/matrix.md) to try up
to three setups on the same posed mesh, sort by the slicers' estimates
and send any two accepted rows to **Compare**. Open
[**Compare priorities**](../docs/matrix.md#compare-priorities) for a
source-linked comparison of time, mass, model paths and supports.
Use **W** to review findings by phase.

1. **Open model** or drop a single ASCII or binary STL (8 MiB, mm assumed).
   To inspect a [3MF or STEP design](../docs/model-import.md) up to 16 MiB,
   check its unit, dimensions, parts and losses. Choose **Use geometry only**
   to prepare one mesh. Dragging changes the camera, not the part.
   Edit the axis fields or use **Ask Kessho**. Choose **Apply change** to
   accept a proposal. Undo/redo keeps up to 50 edits. Save STL writes a new
   geometry-only mesh, centred in X/Y and seated at zero. It doesn't repair
   the mesh or modify the original. The flat-pose heuristic tries six
   axis-aligned directions plus the current pose, preferring lower height
   then more coplanar triangle area. Neither result predicts adhesion.
2. **Slice plate** materializes that precise pose again on the host.
   **Slice & compare** runs two isolated engines on the same pose and
   printer. CC2 offers ElegooSlicer and OrcaSlicer. P1S offers Bambu Studio
   and OrcaSlicer. Both use PLA, a 0.40 mm nozzle and 0.20 mm first layer.
   Available layer heights are 0.15, 0.20 and 0.25 mm with infill of 10,
   15, 20 or 30 percent and supports on or off. The 215 × 215 × 250 mm
   preparation envelope checks part size only. See [external.mjs](external.mjs)
   and [slicers.py](slicers.py) for the handoff. The Ender-3 adapter in
   [slice.mjs](slice.mjs) uses a separate PrusaSlicer 2.9.2 installation.
   Its optional tests use `KESSHO_SLICER_PRESET` pointing to the reviewed file.
   The analyzer also limits a job to 250,000 moves and 500,000 lines. A
   generated export can reach those limits well below 16 MiB. Failed slices
   leave the model and earlier accepted slices in place.
3. **Inspect** reads unchanged output bytes with Blood. Play layers, choose
   Cutaway, click a strand, press S. **Ask** returns to the matching pose to
   ask about the slice. Back in **Prepare**, change one setting, slice again
   and **Compare**. A revision without a corresponding slice has no estimate.
   Up to 16 recent slices are kept in this window. Use **Projects** in Prepare
   to [save, branch and reopen your work](../docs/projects.md). **Overlay layer paths**
   shows exact segment matches at common heights for the same printer
   and pose. Choose **Compare slicer settings** for resolved defaults.
   For existing plain G-code choose **Compare declared settings** to
   trace available fields to source lines. Studio requests extra native
   facts via `--process-details`. For single-colour jobs, try **Next
   bridge A** and **Next bridge B** independently.
4. **Save G-code** deliberately saves a byte-identical external slicer export
   for review only, after a separate confirmation. **Save 3MF** preserves
   the corresponding sliced CC2 or P1S project. **Export report** writes
   the unmodified native JSON plus a separate .transfer.json when there is
   a local slice. It records original, posed, preset, program and G-code
   hashes, requested and resolved settings and the receipt hash. Review
   partial analysis and unknown commands. No printer connection or start
   command is provided. Existing files are never overwritten.

### Revisit a plan

In **Projects**, [compare saved plans](../docs/projects.md#compare-two-saved-plans)
to trace a difference to its original slice. In **Compare**, open
[Scenario study](../docs/scenarios.md) to compare whole plates or cost per
assumed good part. [Trade-offs](../docs/frontier.md) shows when the fastest
option and the cheapest one differ. Recheck the result with a lower yield.

Try the [Workshop exercise](../docs/workshop-proof.md) to follow a single
CC2 export from [stock and printer checks](../docs/printer-fit.md) through
two different [outcomes](../docs/measurements.md). The exercise uses
simulated records. You can [replay an attempt](../docs/attempt-replay.md)
against its original path, [recall selected attempts](../docs/attempt-recall.md)
or [evaluate elapsed time](../docs/eta.md) on later jobs you agree to include.
All three views keep the original slicer forecast.

### Material and purge

Open **Logical tools → Purge & cost** in Inspect or Compare to see
[which model layers use each tool](../docs/colour.md), follow change
requests to source and trace the price of explicit advance. P1S shows
conditional AMS actions and signed E with unresolved material history.
The dialog can save a separate expanded JSON report.

### Ask Kessho and external agents

Examples: “Will it fit?”, “What’s the size?”, “Lay it flat”, “Rotate X by
90°”, “Use 0.15 mm layers”, “Set infill to 20%”, “How many layers?”. Facts
and edit previews are calculated by tools, not taken from model prose.
**Compare both slices** explains time and mass differences offline.
Use `--local-ai` to offer model advice on other questions.
The optional local advisor runs Qwen 3.5 (qwen3.5:9b) through an existing
Ollama on 127.0.0.1:11434. No model download, service start or cloud API.
It gets the question, a bounded recent dialogue and numerical model summary
only. As with any prompt, don't include secrets. Its guidance may be wrong.
Choose **Offline tools** to prevent model calls. Exact commands, pose math,
slicing and inspection don't need the model.

For an agent, install the optional dependencies in workbench/agent using
npm ci --prefix workbench/agent --ignore-scripts --no-audit --no-fund.
Register one of these stdio commands in your own MCP client. Use absolute
paths and choose the input files before launch.

    node /absolute/path/workbench/agent/server.mjs /absolute/path/to/part.stl --target bambu-p1s
    node /absolute/path/workbench/agent/server.mjs --compare /absolute/a.gcode /absolute/b.gcode

For example, to register a model in [Codex CLI](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
from the repository root, substitute your file path and run

    codex mcp add kessho -- node "$PWD/workbench/agent/server.mjs" /absolute/path/to/part.stl --target bambu-p1s

Registration persists in the client. Replace or remove it when switching
files. The bridge is local, but a client can send summaries, estimates and
fingerprints to its provider. Review that client's settings before use.
Neither MCP mode requires Ollama.

In model mode choose a single regular, non-symlink STL up to 8 MiB.
Supported targets are `bambu-p1s`, `orca-p1s`, `elegoo-cc2`, `orca-cc2`
and `prusa-ender3` (default). Choose the same target in Studio.
**describe_model** returns a geometry summary. **preview_change** accepts
an action such as {"op":"lay_flat"} and, optionally, a checked starting
plan in *from*. To match an edited pose, select **Agent proposal → Share
context** and use the summary's plan. Paste the returned *proposal* object,
not the whole response, to preview it on the desktop. A stale fingerprint
or different starting plan or target is rejected. The original proposal
schema applies only to Ender-3. Other targets require a target-bound
`kessho.proposal/2` packet.

In `--compare` mode choose two regular, non-symlink G-code files up to
16 MiB each. The built native analyzer reads them at startup. The sole
tool **describe_comparison** takes no arguments. It returns a filtered
summary of each export, estimate source lines and B minus A. Missing
values remain null. Paths, free-form comments and G-code stay out of the
result. The `insights` field matches the native `--insights` projection
and includes phase locations, partial state and suppressed counts. The
client cannot select another file through a tool call. Studio's read-only
snapshot also exposes `comparison.preferences` for verified local pairs.
It carries the selected priority, both decisions and matched recent runs.

Neither mode can save, apply, slice or send to a printer. For accessibility clients
already driving this window, window.kesshoAgent.snapshot() and
.propose(packet) expose the same review boundary without a listening port.
Do not grant agents general desktop control just to use this interface.

## Why this host

Studio uses a sandboxed Chromium window and the native Blood CLI. A
Playwright binding carries the receipt without a listening socket.
Three.js (MIT) renders paths and Playwright (Apache-2.0) drives the window.
The optional [offline Wasm reader](../docs/browser-wasm.md) runs the same
receipt logic on byte buffers in a browser worker. It can download JSON
for small inputs. Use Studio for slicing, linked views and saved projects.

The bridge sends one or two immutable byte sequences to the native process
through stdin, verifies returned SHA-256 identities, rule/schema and cardinality,
and retains only the latest unmodified JSON for export. Large responses
are compressed on the way to the viewer. A layer change selects paths by
marker occurrence, so repeated layer numbers remain distinct. Replay clips
the drawing by source line even when the current motion has no known layer.
The browser cannot provide executable or output paths. Each plain export
can use up to 16 MiB. The analyzer has a 30 s timeout and a 256 MiB output
ceiling for the whole receipt. A nonzero native status can carry usable
evidence. Invalid sides must not become zero or be drawn as valid plans.

## Run

Use a desktop Linux account with a functional Chrome sandbox, WebGL2 and
Google Chrome stable or [a local Chromium executable](../docs/setup.md#linux-prerequisites)
(tested on version 159). Install DejaVu Sans Mono and Noto
Sans CJK JP for the reference typography. The setup command obtains the
locked Node dependencies and verifies [Inter](../tools/install-workbench);
never run an untrusted browser with its sandbox disabled.

```sh
tools/install-workbench     # online setup only
tools/check                 # pinned Blood environment; see docs/preflight.md
tools/check-workbench       # no printer, network service or external uploads
node workbench/host.mjs --output private/receipts
```

Output path is chosen by the local operator, not by the page. The default is
Downloads/Kessho. Save writes a new mode-0600 JSON file without overwriting an
existing one. Input filenames are display labels, not model, pose or hardware
identities. Browser resources are fulfilled from a fixed in-process allowlist
under an invalid origin in an offline, ephemeral context. No HTTP listener.
Chrome and the local OS remain trusted desktop dependencies. Close the window
to stop. Keep exports, application captures and logs outside version control.

- Drop a plain G-code file or select two in A/B order. Switch the left scenario
  card, replace one side, or open the **synthetic** trace with no files.
  Archives, projects and binary streams are not supported.
- **Print setup → Analysis settings** has separate slicer and printer choices
  for A and B. Leave them on Detect unless you know a missing printer.
  Explicit choices check the original bytes, never convert or reslice them.
  A conflict blocks the affected view; use **Review import options** to
  correct the setting without losing the other input. See the
  [tested import combinations](../engine/README.md#import-profiles).
- No personal jobs or cached receipts ship in this checkout. The browser
  decompresses large responses locally; **Export report** saves the exact
  native bytes. Design studies and Workshop are not live features.
  Start with `--studio` for functional Prepare.
- Inspect: drag to orbit, Shift/right drag to pan, scroll to zoom. On a focused
  canvas use arrow keys, Shift, +/− and 0. Solid is the whole supported bead
  drawing; Toolpaths shows up to the selected marker. Cutaway moves a model-X
  section plane, showing the selected layer on the cut side. Colours are
  styling, not verified filament colours. The scale follows the camera.
- Click a strand or use S for exact line navigation; E lists logical events;
  W shows findings; F filters features and tools. Layer numbers are **not**
  array indexes. Use brackets or the timeline; Play is a visual sweep,
  not time simulation. Click the inspector settings for scope and conditions.
  The layer ledger, job quantities and exported receipt remain unfiltered.
- Explicit E contributions render as stylized rounded strands. A close-up of
  the model is the default when available; use the plate selector for the
  tower or whole plate. Hidden command effects, E-only events and unresolved
  paths are not invented as XYZ geometry. The floor shading only aids framing.
  Tool selections have no fabricated location: the highlight, if present,
  marks the next resolved positive segment before the next logical selection.
  Inspect the event and its paired line separately.
- Print setup settings allow optional illustrative CAD/kg for logical tools
  0 and 1, tower policy and local display labels. Apply invokes Blood again.
  No measurements, inventory changes, score or print recommendation.

## Compare

With two valid jobs select Compare. Each side starts with the model when
available and shows its own source identity. Select a side to filter it, click
a difference to see the evidence class, both raw values, source ranges,
assumptions and affected fields. The + opens the full difference list:
requested lengths are **not** part of the explicit-E amount. No measurement
is available. An unavailable amount stays unknown even when other metrics
can still be compared. Profile comparison explains missing and different
declarations. Identical declarations do not prove a controlled experiment.

Orbit, pan and zoom link in normalized viewport space. Each camera centers
and fits its own scope, with the same plate axes by default. For a **known**
on-edge B pose, the camera menu offers an explicit −90° X display rotation
about the centered model. This does not assert a rigid mesh registration,
modify a command or align layers. Select **Reset model views** to reset both.
The two height scrubbers remain independent. Native occurrence, not layer ID,
drives clipping. If either file lacks layer markers or has a change without a
layer, both change tracks switch to relative source-line positions. Events
after the first marker without a known layer are labelled **Unlayered**.
Select a red change mark or use Events by keyboard; amber
marks and the paired source labels highlight only a link supplied by Blood.
Without one, the other selection clears. Event links are logical ordinals
and directions, not physical or geometric matches. Click Open in Inspect for
the current side. No automatic motion. Reduced-motion settings are honored.

The scene indexes native motion by source line, preserves absolute endpoints
and packs visible instances into typed arrays. No path joins an unknown
endpoint. GPU selection rerenders a 3×3 window with the same clip and depth
test, encoding the original line number instead of colour. Scale and strand
thickness are presentation choices. Source lookup works without WebGL;
receipts and costs are **never** computed from rendered vertices.

### Real-export gate (opt-in, not CI)

After local [regeneration and independent annotation](../experiments/cc2),
set `PAIR` to the sealed generator directory, `ANNOTATIONS` to separate
reviewed expectations and `NEW` to a **nonexistent private** output path.

```sh
python3 -B tests/replay.py --pair "$PAIR" --lock "$ANNOTATIONS/replay.lock.json"
node workbench/verify-pair.mjs "$PAIR" "$ANNOTATIONS" "$NEW"
```

Use the [reviewed lock shape](../docs/verification.md) and independent files
`A.expected.json`, `B.expected.json`. Required arrays, in source order:

- `selections`: [line, confirmation line, previous tool or null, target,
  layer (0 before the model), Z mm or null, initial/repeat/change, L mm,
  branch opener or 0]. Initial is the independent term for a native load.
- `tower`: [opening, closing] inclusive line pairs.
- `terms`: [line, tool, signed E mm, fresh advance mm], from independent
  high-water arithmetic. Store decimals as strings. Also record input
  `sha256` and `declared_s`. Do **not** bootstrap these files from Kessho.

The gate is for this controlled experiment, not arbitrary job pairs. It
checks identity before opening the files; selects both initial loads, repeats,
first changes and B's last change; checks exact branch and confirmation
lines, heights and warnings; reconciles linked positive paths and the unknown
tower alternative; and requires the exported priced JSON to be byte-identical
to native output. Ten 1600×1000 PNGs, a private evidence record and the
actual receipt stay in the fresh directory. Do not upload those files.

## Large files and text access

Press V or use the text-path tool in Inspect for paged, keyboard-selectable
resolved paths. This view also activates if WebGL2 is unavailable. S still
opens the full source. Large scenes initially display a marked sample with
exact line IDs during interaction. The complete drawing returns after
settling. Sampling never changes the report. See [measured targets and
limitations](../docs/view-budget.md).

### Play layers

In Inspect, choose Toolpaths and use Home on the layer slider to return to
the first marker. Select **Play layers** (or Space with the stage focused).
The display sweeps along resolved paths in source order, weighted by their
length within a layer. Speed is 0.5×, 1×, 2× or 4×; 1× means 420 ms per
layer, **not** printer time. Gaps remain gaps. Pause preserves the position
inside a strand. Dragging the slider goes directly to a marker. A hidden
tab pauses playback; reduced motion uses whole-layer steps.

On software WebGL, a moving preview uses simpler strand shading. Finished
layers may be retained with their depth while the camera is stationary.
Changing direction, projection, filters or size invalidates incompatible
state. Picking always uses native source IDs. The detailed mesh returns
after motion settles. Layer counts, quantities and exported bytes never
depend on the mesh, camera, display speed or filter.

### Step through a plan

Use Replay (R) in Inspect. The cursor follows the source order of native
moves, markers, tool events, temperatures, requested dwells, conditions
and findings. Brackets step backwards/forwards, the slider seeks, and the
play control starts or pauses. Switch tracks to isolate a kind of event.
The first view includes the plate, not just the model. A motion line
reveals its role, logical tool, feed if known and original text; blue is
motion without a confirmed advance. Setpoints are not sensor readings.

Playback displays a number of **events per second**, not machine dynamics.
At higher rates it can advance multiple events per frame; the selected
track pauses on an unknown heater wait, unresolved condition or unknown
dwell. Use single-step for exact intervening records. Motion estimates
shows the native job-wide idealizations, separate dwell requests and unknown
waits. No flow, strength or observed duration is inferred. The inspector's
layer and job totals always refer to the original receipt. Exiting replay
restores the previous view. Opening a dialog pauses progression.

The opt-in real gate also checks **20 direct jumps** (both sides of every
metric with contributions), including byte identity, the initially selected
line without manually retyping it and exact original source text.
