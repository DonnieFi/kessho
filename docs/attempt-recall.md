# Recall attempts locally

Open **Studio → Local projects → Recall attempts**. Recall is optional and
starts empty. It works offline without an agent, a service or model training.
It cannot change a design, preset, calibration, spool or printer.

## Choose evidence

1. Select a saved project revision. Choose **Attempt to remember**, then
   **Remember attempt**. Review the physical or rehearsal label. A manual
   log row needs [structured measurements](measurements.md) before it can be
   linked. Remembering an attempt never grants permission for an
   [ETA study](eta.md). An attempt without timing consent can still be
   selected explicitly for Recall.
2. Repeat for other attempts. A project can inherit observations from an
   earlier branch. A link keeps the exact revision you chose, including its
   notes at that time. A second reference to the same observation is refused.
3. Select the revision and **Saved slice for recall** you want to examine.
   Choose the current **Workshop printer** and one **Intended spool**, then
   **Compare evidence**. This selection checks comparability and makes no
   assertion that the spool is loaded. Unknown choices allow browsing.
4. Activate a numbered citation to inspect the original attempt. Check the
   feature and method, its stated uncertainty, the failure phase and the
   operator's own words. Replay notes retain the operator’s start offset
   uncertainty or explicitly show it as unknown. A proposed G-code range
   remains an operator hypothesis. **Exact citation and transfer** identifies the
   selected project, log row, observation ID, source revision, source and
   posed geometry, slice, receipt, transfer, printer and inventory revisions.
   Later branches can retain a measurement after dropping its plate.
5. Use **Reload recall** after changing equipment or inventory elsewhere.
   Numbers identify links within one snapshot. Full IDs identify the
   original evidence across snapshots. Tab reaches controls, arrows select,
   Enter or Space activates, and Escape closes the dialog.

## Repeated entries

Recall checks for the same measurement ID and for the same original log
entry on a sibling branch. Two physical entries for one linked printer with
the same UTC start second also count as one attempt, even when the entry
time, outcome or finish time differs. The host compares starts only for
the selected entries inside the library lock. Clock values stay out of
the index. A second window cannot enroll a matching retry in between.

The comparison depends on accurate records. If both the entry time and
start changed, or a re-entry lacks its original start, Recall may miss a
duplicate. Check the original entries. If an older library already has a
matching pair, the citations stay accessible and both exports and guidance
are withheld. Open each flagged citation, check its observation ID and
forget the repeated link.

## What can support guidance

| Evidence | Conditions for a direct match |
| --- | --- |
| Attempt | Physical classification with a structured measurement and a verified source. Rehearsals remain separate. |
| Geometry and process | Same source and posed mesh, signed transfer, exact G-code and native receipt, native profile and edition. |
| Printer | Same physical Workshop ID and revision, model and nozzle matching the plan, matching firmware and an accepted calibration on that revision. Known run dates must agree with the calibration and the signed entry. |
| Material | One identified logical material and a recorded single spool with matched coverage. Material, lot, inventory ID and revision must match the selected current unarchived spool. A known filament diameter mismatch rules out a direct match. |

These rules are deliberately narrow. A renamed printer, a same-size nozzle
replacement, a balance edit, a new receipt or an unresolved AMS channel
can move a result to context only. A similarly named printer or material
cannot replace a missing identity. No generalisation is made across
multi-spool loads. A missing or damaged cited source withholds guidance
until the owner restores the files or removes that reference.

A clock is optional for fit observations. Recall checks the signed entry
and any reported start or finish against calibration acceptance and the
stated calibration day. Earlier dates leave the attempt as context, as
does a start or finish after the signed entry. An entry dated ahead of the
local clock also stays out of guidance. Recall does not reconstruct missing
timestamps. A placeholder such as “N/A” cannot establish a firmware version
or a lot identity.

Both the printer and spool revisions are checked twice when comparing or
exporting a pair. A change between checks requires a fresh selection. The
result describes that snapshot. Use [material mapping](filament-mapping.md) for
feed assignments, load checks, known stock, holds and shortages. Recall
does not establish that the material is loaded or sufficient.

Within each level of relevance, inspect failed or aborted attempts with
notes and completed attempts with measured fit first. A failure note is an
observation. A possible cause and any [replay association](attempt-replay.md)
remain operator hypotheses. Recall does not interpret note text or treat it
as instructions.

Fit checks use completed physical runs with an identified feature, method,
nominal dimension, instrument resolution and stated uncertainty. Owner
estimates and incomplete readings remain in the citation. Equal feature
names, methods, evidence types and targets form one comparison group.
Check the recorded sample IDs yourself. Each reading contributes the closed
interval from observed minus uncertainty to observed plus uncertainty.
Touching intervals overlap. A missing common intersection flags conflict.
A directional remeasurement suggestion requires all intervals to lie
strictly on the same side of the nominal value. No manufacturing tolerance
or required correction follows from a reading.

For example, two readings of 10.10 ± 0.02 mm and 9.90 ± 0.02 mm on the
same nominal 10 mm feature conflict. A third record reporting failure
during heating adds a separate outcome conflict. Open the cited readings
and failure note to decide what to check. Neither the average nor the
operator's theory establishes which setting to change.

## Privacy, deletion and export

Each opt-in creates one signed reference inside the private output
directory's `.kessho-recall/` folder. The limit is 64 links. They contain
opaque references and a duplicate check. The observations, hypotheses,
replay notes and photos remain in their original signed projects. The
library is local and unencrypted. Protect the directory and its backups.

Choose **Forget attempt** and confirm **Delete local link** to remove the
selected file. This also removes the attempt from later recall checks.
The original project, older backups, timing-study consent and previously
exported files remain. The owner can opt in again. A stale deletion
request cannot remove a newly created link.

An interrupted save may leave a temporary name in the index. A draft with
no published link grants no consent. Recall ignores these private drafts
and leaves them alone. At 64 unpublished drafts, adding links pauses
while review and removal remain available. When a signed link and its
temporary name still refer to the same file, confirmed removal deletes
the temporary name first. An interruption at that point leaves the
signed link intact. Studio windows coordinate through a directory lock.
Close them before restoring files from backup.
An empty link can be removed after reviewing it as damaged. Unexpected
aliases, permissions or file types block access. Restore a trusted backup
before proceeding if the index cannot be verified.

Two private, redacted JSON exports are available for inspection by a
person or a separately chosen offline tool. No report is sent automatically.

- **Export redacted history** writes `kessho.recall-report/1` with per-report
  numbers, attempt class, outcomes, failure phases, counts and numeric
  dimensions with units in micrometres.
- **Export redacted comparison** rechecks the exact query and writes
  `kessho.recall-guidance/1` with the same guidance, citation numbers,
  checks, gaps and comparable readings. Numbered groups preserve which
  readings support each finding.

Both omit persistent IDs, project and device names, dates, owner notes,
photos, feature names and instrument methods. Numeric readings and unusual
outcomes may still identify work. Review files before sharing. Reload and
compare again if a selected record changed.

## Offline checks

After [setup](setup.md) and a native build, run the following from the
repository root.

```sh
node --test workbench/test/recall.test.mjs workbench/test/recall-ui.test.mjs
node --test tests/recall.tear.test.mjs
```

The fixture uses invented observations, including its physical
classification, with the native reader and signed Studio stores. It covers
direct matches, opposing readings, an interruption and a separate rehearsal.
It makes no physical measurement or accuracy claim.
