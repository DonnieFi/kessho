# Printer service, calibration and attempts

In Studio, choose **Workshop**, select the physical printer and open
**Machine history** under **Tools**. Match the short ID as well as the
name. Two printers of the same model can have different histories. Only
the latest verified record offers this tool. Examples have no history
editor. See [Workshop](workshop.md) for setup and recovery.

Everything here is a manual record. The tool never polls a printer,
changes its settings, applies a slicer preset or issues a command.

## Keep a setup and its recipes together

1. **Record calibration**. Enter a run name, method or instrument, and
   result. Include units and uncertainty where known. Choose **Accepted
   for reuse** only if you have reviewed the result for this setup.
   **Inconclusive** is the default. A failed or inconclusive run also
   retires the previous run and leaves no current accepted run.
2. **New recipe**. Record material or lot, layer height, infill and
   supports. Add any other conditions in **Notes**. This manual plan
   cites the exact accepted run and its printer revision. The free-text
   reference in **Edit printer** alone cannot qualify a run.
3. In **Recipes**, expand a row to review its conditions and the run
   it uses. **Reuse recipe** copies the settings for review. Saving
   creates a separate recipe that cites the source. Dates, ambient
   conditions and notes start blank. A planned setting does not establish
   what the slicer emitted or what was printed.
4. **Record service** records what was done. The default retires the
   calibration. Choose **Setup unchanged** only when the existing run
   still applies. Use **Retire calibration** to record another reason.
5. **Replace nozzle** records the new diameter and optional material
   and retires the calibration, even for an identical replacement. Use
   this action for a physical swap. Editing the same values in the
   ordinary printer form cannot tell Studio that a swap occurred.
   Expand the entry to compare before and after.

Changes to nozzle dimensions, material, hardware modifications, firmware
or calibration reference also retire an accepted run. A rename, feed
observation or availability update preserves it. Retired recipes remain
visible with the reason and revision of the change. They cannot be copied
or linked to a new attempt, even after a return to the original diameter.
Review the new setup, record a fresh accepted run and create a new recipe.
Other physical printers are unaffected.

Use **All events** to review entries in reverse revision order. **Show
older** adds another twelve. Use Tab, Enter or Space for controls and
Escape to dismiss the dialog. Each save appends one revision. The optional
event date records when work happened. Entry time is saved separately.
Entering an older date still appends a new revision and can retire the
current run. Unknown dates and ambient readings stay unknown.

| Field | Accepted range |
| --- | --- |
| Nozzle diameter | 0.05 to 5 mm |
| Layer height | 0.01 to 5 mm |
| Infill and relative humidity | 0 to 100% |
| Ambient temperature | −50 to 100 °C |
| Event date | Valid calendar date or blank |
| Notes | Up to 400 characters, single line |

Numbers accept up to three decimal places. These limits bound the record.
They do not validate a process, material, printer or operating condition.

## Attach an observation to a saved slice

In [Prepare → Projects → Project log](projects.md), expand **Record a
physical attempt**. Choose the exact slice and outcome. **Link Workshop
printer** lets you pick a current printer and, optionally, a current
recipe. Check the printer identity and revision before saving. If the
physical setup differed, **Unlink printer** restores your manual fields.
Record what actually happened, including spool lots and observed results.

**Save attempt** preserves the slice and receipt digests along with the
recorded printer ID and revision, nozzle, firmware, modifications, accepted
run and selected recipe, including their notes. A new link must match the
verified record when checked during the save. If another window edited it,
review the new setup using **Change printer**. Reopening a saved attempt
uses its original snapshot, even if the Workshop folder is unavailable.
**Check current setup** compares that snapshot to the latest local history
without changing the project. No live printer check occurs.

## Export one record at a time

Both exports write owner-only JSON files with generated names in the local
output folder. Each starts in summary mode. They are unencrypted. Review
even a summary before sharing because numbers can identify a particular
job. Never enter credentials, addresses or secrets.

- **Machine history → Export history → Save history JSON** writes one
  printer's ordered events, nozzle diameters, ambient readings, retirement
  information, outcomes and numeric recipe settings. **Include private
  notes** adds printer identity, revision IDs, dates, hardware and firmware,
  and event text. Project data, tray state and capability checks stay out.
- In a linked manual attempt, **Export this attempt → Save attempt JSON** writes
  its outcome, nozzle size and the calibration and recipe numbers, if
  known. **Include private observations** adds that observation's saved
  identifiers, original snapshot, timestamps, slice and receipt digests,
  spools and notes. The exporter reads just the saved project manifest.
  It never rescans or exports the model, toolpath, receipt or other attempts.
- Attempts with [structured readings](measurements.md) use **Export
  observation** instead. That report also distinguishes synthetic
  rehearsals, physical observations and estimates.

Reports are for review. For recovery, back up the original private
Workshop and project folders with their respective keys. Keep the same
or a newer Studio version. Older builds without the event reader can mark
extended printer histories unreadable and may drop links in new saves.

## Integration and verification

The existing Workshop lock, base revision check and per-printer chain
cover both the event and its resulting hardware state. Each event consumes
one of the [Workshop revision slots](workshop.md#storage-and-recovery).
No new collection or device connection is needed. The host replays events
against the verified prefix and rejects a damaged or stale chain on save.
Earlier ordinary printer records keep their original shape.

- Pass a full, undamaged history from `deviceHistory(id)` to the shared
  helpers in `workbench/ui/machine-history.js`. `machineLedger(records)` returns the current accepted
  run, runs by revision, retirement reasons and recipes with their
  referenced run. Check retirement before offering reuse.
- `captureMachine(history, recipeRevision = null)` produces a `kessho.machine-link/1` snapshot with the
  exact physical revision, current accepted run and optional recipe.
  Combine its ID and revision with `feeds(record)` for an explicit
  tray assignment. Keep spool identity and logical tool evidence separate.
  `checkMachineLink(snapshot, history)` compares an old observation to the latest history.
- `saveMachineEvent({id, base, event})` accepts only typed manual fields. The host supplies identity,
  dates of entry and links to prior revisions. Typed revisions extend
  `kessho.device/1` with an optional `event`. `attempt.workshop` stores a
  verified link on a project attempt. A subsequent save preserves an
  inherited link without recapturing newer hardware.
- `kessho.machine-history/1` and `kessho.machine-attempt/1` reports distinguish
  `summary` and `with-notes` disclosure explicitly.
  The host generates filenames and accepts no paths from the page.

The automated checks use synthetic devices, a synthetic slice processed
by the native reader and isolated temporary directories. They cover
same-size replacement, separate printers, stale writes, tampering, offline
restart, keyboard use and narrow windows. No physical calibration or print
has been performed by these checks.

```sh
node tests/machine-history.tear.test.mjs
node --test --test-concurrency=1 workbench/test/machine-history*.test.mjs
```
