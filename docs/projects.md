# Local Studio projects

In **Prepare**, choose **Projects** in the footer. After opening an STL, give
the project and branch a name, then choose **Save project**. This writes a
private snapshot in the launcher's output directory. Saves are explicit.
An asterisk next to a branch means changes since the last save. Unsaved work
is lost when you close the window.

## Try two orientations

1. Save your first pose and any accepted slices as branch **A**.
2. Open **Projects**, change the branch name to **B**, then choose **Save
   branch**. Rotate the model. Estimates only appear for matching results.
   Select **Save revision** to keep the new pose.
3. Select the **A** row in **Projects**. Use the time, setup, and short
   revision ID to distinguish earlier saves. Open **B** again to restore its
   own pose. Saving always adds a revision with a link to its parent.
4. For a revised mesh, open a replacement STL. Choose **New design revision**
   to keep the project lineage, or **Replace model** to start a separate
   project. The new mesh starts with fresh settings and a new log. Save the
   new revision. Older results and observations stay with the earlier mesh.

## Read the evidence

Reopen Studio with the same output directory. The project contains the STL,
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
and enter the outcome, machine, firmware, nozzle, spools and lots. Use notes
for observed times, pauses, measurements, methods, units and uncertainty.
Blank fields remain unknown. The timestamp records entry time. **Save
attempt** saves a revision with the current edits, observation and slice and
receipt digests. Observations are manual, never inferred from slicer estimates.
No hardware connection is involved.

## Private storage

Keep the output directory local and private. Back up both
`.kessho-projects/` and its sibling `.kessho-project-key` together. Studio
uses the private key to authenticate each immutable JSON manifest and checks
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
