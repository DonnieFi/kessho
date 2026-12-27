# Record and compare an attempt

In Studio, open [Projects](projects.md) with a saved slice. Open **Project
log → Record a physical attempt**. Choose the exact slice and outcome.
Use **Link Workshop printer** when the current [physical revision and
calibration](machine-history.md) match the attempt. Otherwise enter only
the details you know. The original manual form still works on its own.

1. Choose **Add measurements**. Select **Physical attempt** for a real
   run or **Synthetic rehearsal** for invented data. Record planned copies
   and good parts separately. For a failure or abort, select the observed
   phase. **Possible cause** is a hypothesis. Use **Notes** for observations.
2. Choose **Record timing and interruptions**. Name the clock, copied log
   or basis of your estimate. Enter UTC times, elapsed seconds or the
   available subset. Choose the boundary and pause coverage. Add intervals
   in seconds from start. A transcribed log is entered manually.
3. Under **Material and waste**, add each spool once. Choose the exact
   [inventory revision](spools.md) or record a manual name, material and
   lot. Weights are optional. No stock, reservation or usage entry changes.
   Weigh waste separately by stream or use one mixed bin.
4. Under **Fit and dimensions**, identify the sample, feature and method.
   Record the nominal and resulting dimensions, resolution and uncertainty.
   An optional private photo stays in the project.
5. **Check readings** validates the inputs. **Save attempt** creates a
   project revision containing the current edits. To add readings to an
   earlier manual row, open it, choose **Attach measurements** and **Save
   readings**. This needs one unambiguous slice and receipt in the saved
   parent. The original revision stays available and the new revision
   retains one row for that attempt.

For an offline rehearsal, enter two attempts on the same slice. Mark
both **Synthetic rehearsal**. Try a completed run of 660 seconds with
one pause from second 50 to 70. Select **All pauses recorded**. Active
time is 640 seconds. Try a second run that failed during heating with no
scale readings. Reopen the project and expand both rows. The forecast is
the same and the failed run has unknown consumption. Rehearsals are
excluded from physical comparisons, fit feedback and timing studies.

## Read the evidence

- **Time** accepts whole seconds up to 31 days. When both UTC timestamps
  are present they must agree with any supplied duration. Active time
  subtracts all known pauses from elapsed time, stopping at an abort
  request. An unknown pause history, incomplete pause list or missing
  abort offset for an aborted run leaves active time unknown. Pauses
  cannot overlap each other. Phase spans may include pauses. Only an
  abort can have an open end.
- **Weight** uses grams up to 100,000. Enter gross readings, explicit
  tare (0 on a tared scale), scale resolution and, if known, the absolute
  uncertainty per reading including tare error. Use the same spool and
  tare before and after. A missing endpoint or mass gain gives no usage.
  A waste bin's net is gross less tare. Studio never infers waste from a
  discrepancy with the slicer.
- **Dimensions** use mm up to 5,000. Weights and dimensions accept at most
  three decimal places. Every instrument reading and tare must be a
  multiple of its resolution. Entered uncertainty must cover at least
  half a resolution step. Bounds add across differences and sums.
  Leave unavailable values blank. Unknown uncertainty stays unknown.
- **Difference** is observed minus the original slicer declaration. Select
  matching boundaries only if you checked that the same phases or
  material are covered. A completed run needs a comparable clock with
  known active-time uncertainty, or complete, identified spool pairs
  with lots and known uncertainties. Time and mass are assessed separately.
  Estimates, unknown scope, known setup mismatches and incomplete runs
  cannot establish a difference. The slicer's declaration remains an
  estimate even when the receipt is partial.

## Privacy and limits

**Export observation → Save observation JSON** writes an owner-only file
in the local output folder. The summary contains numbers, relative event
offsets, evidence types, outcome and comparison. It omits names, dates,
digests, lot and device identities, free text and photos. **Include
identifying details and notes** adds the selected signed observation and
its references. Review even a summary before sharing.

One JPEG or PNG up to 8 MiB, 16 megapixels and 8,192 pixels per side is
accepted. Studio keeps an opaque preview at most 640 pixels per side.
The filename and original image metadata are discarded. Visible details
may still identify you. Photos load on demand after a digest check. No
photo pixels enter either export. The private project is unencrypted.

Each observation supports 48 intervals, 16 spools, six waste streams and
eight dimensional readings, within the existing project limits. Changing
a printer or lot leaves earlier signed observations intact. Back up the
project and key together. Use a Studio build that understands readings
when saving a new branch.

## Local analysis

The signed attempt carries a stable ID, source and posed mesh identities,
transfer, slice and original receipt digests, the original declarations,
and any verified printer, calibration and spool references. Missing links
stay explicit. Deduplicate inherited rows by measurement ID.

The helpers in [attempt-analysis.js](../workbench/ui/attempt-analysis.js)
return comparisons, observed intervals without inferred motion, and
physical evidence for local history search. Timing candidates require
explicit consent, complete timestamps, matching boundaries and verified
setup and lot details. Phases overlapping pauses or lacking uncertainty
are excluded. Recording measurements never trains a model. Use the optional
[ETA study](eta.md) to check firmware support, hardware continuity and
held-out errors without changing the original slicer estimate.

## Repeated attempts

A new row in the same project history must distinguish its G-code and
receipt, entry time, outcome or printer. A manual machine label substitutes
for a Workshop identity when unlinked. This prevents a retry with different
notes from counting the same reading twice. A later attempt on the same
slice has a new entry time. Existing signed entries stay unchanged.
