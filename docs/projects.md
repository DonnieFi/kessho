# Local Studio projects

In **Prepare**, choose **Projects** in the footer. After opening a model, give
the project and branch a name, then choose **Save project**. This writes a
private snapshot in the launcher's output directory. Saves are explicit.
An asterisk next to a branch means changes since the last save. Unsaved work
is lost when you close the window.

## Compare two saved plans

Open **Local projects → Compare saved plans**. Choose a revision and a slice
for each side. A revision can contain multiple earlier poses. B minus A uses
the selected slices. The button stays disabled if both point to identical
G-code. No printer library or connected printer is required.

**Explain saved plans** lists the differences, including pose, scale, slicer,
printer, process choices and logical colour assignments. Expand **Sources and
assumptions** for the exact file and original receipt identities. Use **Trace
time** or **Trace mass** to inspect a declaration at its source. **Trace
layers** explains the derived count. **Resolved settings** shows what the
adapter could verify. A missing declaration stays unknown. Physical duration,
quality and usage cannot be inferred from either forecast.

This review rechecks the original files and runs the current analyzer on the
selected bytes. It does not slice, activate a saved design, save a preset or
replace your unsaved edits. Historical setups and different source meshes
limit the comparison. Only compatible poses and printers offer the path
overlay. Choose **Prepare** to resume your current model.

To reproduce the keyboard check at 1024 × 640, run the
[painted badge check](painted-handoff.md#reproduce-the-local-check).
`node workbench/verify-adapters.mjs --native` also saves and reopens the
[Vortex](matrix.md) CC2 and P1S pairs in separate branches and checks both
original receipt digests.

## Try two orientations

Use [Orientations](orientations.md) beside the camera controls to compare contact, height, downward area and bed exclusions before changing a pose.

1. Save your first pose and any accepted slices as branch **A**.
2. Open **Projects**, change the branch name to **B**, then choose **Save
   branch**. Rotate the model. Estimates only appear for matching results.
   Select **Save revision** to keep the new pose.
3. Select the **A** row in **Projects**. Use the time, setup, and short
   revision ID to distinguish earlier saves. Open **B** again to restore its
   own pose. Saving always adds a revision with a link to its parent.
4. For a revised mesh, open a replacement model. Choose **New design revision**
   to keep the project lineage, or **Replace model** to start a separate
   project. The new mesh starts with fresh settings and a new log. Save the
   new revision. Older results and observations stay with the earlier mesh.

## Revise a slot from measured fit

Choose **Projects → New fit coupon** to [compare a bounded slot change](parametric-fit.md).
Try synthetic readings or enter a measured sample and link its completed
attempt. Accepting the change creates a separate revision with a new mesh.

## Keep the native settings

Use **Preset history** to [compare, restore and transfer settings](presets.md)
between the supported CC2 and P1S setups. These snapshots are part of a
saved project. New CC2 and P1S slices also keep their exact native profile
inputs and resolved settings privately.

## Read the evidence

Reopen Studio with the same output directory. For [3MF and STEP imports](model-import.md), a revision also preserves the
unchanged design and inspection scene with separate verified hashes.
The project contains the input or derived STL,
its digest, the requested plan, posed digest, target, and up to 16 recent
results. Each result includes the adapter manifest, resolved settings, exact
G-code, and its first accepted Blood receipt. A paired receipt covers both
sides. Reopening checks the saved bytes and the original pose. It never
starts a slicer. **Inspect** and **Compare** run the current Blood analyzer
on those bytes, so a new report may differ from the original receipt.
When you export a new report, the transfer file marks each archived input
and includes its original receipt hash alongside the saved pose, preset and
G-code identities. The new report carries its own digest.

Use the original launcher options to restore the same targets. If a required
target, build, preset, nozzle or process override no longer matches, that
result stays historical. **Projects → Project log → Review saved toolpaths**
lets you inspect one or compare two archived exports even without the
original slicers. Historical paths are for review only. Only live, accepted
slicer outputs offer **Save G-code** or **Save 3MF**. The project retains
the 3MF identity when available. Save the actual 3MF separately during the
original session.

**Project log** separates slice failures from physical attempts. To record
an actual run, choose **Record a physical attempt**, select the exact slice,
and enter the outcome, machine, firmware, nozzle, spools and lots. Use the
measurement fields for readings, timing boundaries, methods, units and
uncertainty. Reserve notes for context or a possible explanation.
Blank fields remain unknown. The timestamp records entry time. **Save
attempt** saves a revision with the current edits, observation and slice and
receipt digests. Observations are manual, never inferred from slicer estimates.
No hardware connection is involved.

**Link Workshop printer** optionally keeps the physical printer revision,
accepted calibration and selected recipe with that observation. See
[Machine history](machine-history.md) to compare later hardware changes
and export one linked attempt offline.

Choose **Add measurements** to [record timing, interruptions, spool
weigh-ins, waste, fit and a private photo](measurements.md). An existing
manual row can also receive readings on a new revision. Ordinary branches
keep the existing log. A replacement fit coupon has a new mesh and starts
its own log. A [replay note](attempt-replay.md) can associate an event with
a planned range while keeping that association explicitly hypothetical.

[Recall](attempt-recall.md) and the [ETA study](eta.md) are independent.
Removing a Recall reference leaves the original attempt, previously
exported files and timing consent unchanged.

## Private storage

Keep the output directory local and private. Close Studio before taking a
backup. Preserve each directory with its original sibling key and file
permissions, including hidden files.

| Records | Directory | Matching key |
| --- | --- | --- |
| Saved revisions, original models, archived slices, notes and photos | `.kessho-projects/` | `.kessho-project-key` |
| [Workshop](workshop.md), printers, calibration, spools and mappings | `.kessho-workshop/` | `.kessho-workshop-key` |
| Optional [Recall](attempt-recall.md) references | `.kessho-recall/` | The same `.kessho-project-key` and saved projects |

Restore a copy to a separate private directory and use `--output` to
check it before relying on it. Restore related records from the same
backup. Use a Studio version that understands all the stored observations.
A backup can contain previously forgotten Recall links. Keep any separate
exported reports, G-code or 3MF files you need in addition to the library.

Studio uses the private key to authenticate each immutable JSON manifest and checks
binary assets against their SHA-256 digests. The key protects against a
changed manifest only while the key itself is trusted. Files are private by
permissions, **unencrypted**, and may include sensitive model geometry,
slicer metadata and notes. This is local history, not an exchange format.
Never replace the folder or key with someone else's files. Losing the key
prevents reopening the history.

STLs are limited to 8 MiB and G-code to 16 MiB per file. Studio stores
receipts up to the full 256 MiB native output limit. Receipts larger than
4 MiB after compression use anonymous temporary storage until their last
transfer leaves the window. Metadata is limited to 1 MiB per revision. Saves
share identical assets. Saving uses Linux `/usr/bin/flock` from util-linux
to serialize writes across Studio windows. Each output directory supports 512 revisions. Use a
new private output directory for a new library. A revision can include 128
manual entries and the latest 64 slice failures. The window keeps the latest
16 slice positions, counting replacements. Save before repeating large
batches. Chat, camera, undo history and separately imported G-code stay
outside the project.
