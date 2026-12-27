# Map filament to a saved slice

Open **Workshop**, choose the latest verified revision of a physical printer
and select **Map filament**. This is a planning review. It creates no
reservation, deduction, load, device change or print command.

1. Choose the **Saved project revision** and **Saved slice**. If the list
   is empty, save a Studio project after slicing. The current workspace stays
   open. Expand **Slice and receipt identity** to check the project revision,
   source mesh, posed mesh, G-code, native receipt and printer revision.
2. Enter an explicit **Margin per tool (g)**. Use 0 for no margin. This same
   allowance applies separately to each tool. Leave the field blank until
   you have chosen a value.
3. Follow each part or volume to its logical tool. Choose a tray or the
   **External feed**, then a specific spool from [Spool inventory](spools.md).
   Check the lot and short ID even if two labels or colours match. The colour
   never selects a feed or spool.
4. Mark **I checked the selected spool** only after checking that particular
   load. Changing either selection clears the check. Unknowns can stay blank.
   **Review mapping** shows the assignment, warnings, balance and lower bound.
5. Use **Back to edit** to correct a proposal. A conflict or an uncertain
   match needs a separate acknowledgement before **Save mapping**. Saving
   preserves those findings as unresolved. A matched review still cannot
   certify a print.
6. Reopen the same project revision, slice and printer to check the saved
   decision against current evidence. **Mapping history** shows original
   revisions, confirmations and quantities. **Edit mapping** preserves only
   unchanged selections and requires new load checks. **Reload mapping**
   refreshes the list after edits elsewhere.

Use Tab to reach the fields, arrows to choose, Space to check, Enter to
activate a button and Escape to close. The dialog scrolls on small screens.

## Reading a mismatch

Suppose the file requests tray 1 for T0, a blue PLA border, and tray 2 for
T1, blue PETG letters. Suppose the operator selects the PETG spool in tray 2
for T0. Studio reports both the changed feed and the wrong material. It
leaves the selections intact. A remap or spool change from the previous
review is also visible. Inspect physical loads independently before relying
on the plan. Reusing a feed, the same spool or the same external inventory
identity for two tools withholds both available quantities.

- A [native colour receipt](colour.md) supplies declared tool labels, source
  lines, and any explicit part, paint or slot annotations. In the synthetic
  convention only, `tray-1` through `tray-16` identify the correspondingly
  numbered feed, `external` identifies the external position and `A1`–`A4`
  denote the first four numbered trays. Other or ambiguous labels remain
  unresolved. A CANVAS request is file evidence only. No vendor vector,
  logical tool index or colour establishes a physical load.
- For a reviewed painted handoff, each volume follows its recorded logical
  tool even after a remap. Source and assigned colours remain distinct. A
  disagreement with the declared colour is flagged. A multi-tool slice
  without an explicit part reference leaves the part unknown.
- An unresolved P1S AMS channel produces no assignable row. The plate total
  cannot recover its channel history. A slicer setup alone cannot supply
  missing multi-tool material identities.
- Material names are compared after trimming and uppercasing. The review
  also checks stated diameters, recorded placement, colour where supplied,
  nozzle, model, feed state and conflicting holds. It does not infer
  equivalent materials, prove combined external and tray routing, verify
  material condition or assess the full machine setup.

## Quantities and age

Use up to 100,000 g of margin with at most three decimal places. The host
keeps integer milligrams. A single identified tool with known change history
can use the slicer's declared total. Otherwise the host uses each tool's
native mass estimate only with known advance and recovery debt. These
estimates describe explicit advance. They exclude separate firmware
requests and cannot establish physical losses. The host never adds a
requested purge length to extrusion or divides a plate total among tools.
Unsupported mass stays unknown.

| Figure | Calculation |
| --- | --- |
| Required | Per-tool estimate rounded up to the next milligram, plus the margin |
| Lower bound | Current net remaining less all active holds and absolute uncertainty, floored at zero |
| Headroom | Lower bound minus required, with a negative result displayed as a shortfall |

For example, 1.0001 g becomes 1.001 g. A margin of 1.999 g makes the
requirement 3 g. A 5 g balance with 1 g held and ±1 g uncertainty has a
3 g lower bound. An estimated balance stays an estimate. A missing
uncertainty, stale observation, changed spool revision or damaged record
cannot establish the lower bound.

The [printer record](workshop.md) and operator confirmation have separate
timestamps. This planning check flags either at 24 hours or if its clock is
in the future. Spool observations use the existing 30-day stock rule. These
are local review conventions. Editing a name never refreshes an observation.
No live printer state is available.

## Local storage and reuse

Reviews are private, unencrypted, signed `kessho.mapping/1` Workshop
revisions. Back up both the Workshop and project libraries with their keys.
A revision pins the full project revision, slice number, G-code and receipt
digests, physical device ID and revision, feed keys, spool IDs and revisions,
load checks, margin, decision, acknowledgement and the original required
and available milligrams. The project, inventory and receipts are unchanged.
One chain covers one exact slice and physical printer. A new branch or
different printer starts separately. A damaged mapping history blocks new
writes until recovery.

The host checks the saved source, pose, G-code, original compressed and
uncompressed receipt digests and accepted native side. Supplemental colour
details must agree with the original tool accounting. A single-use review
is rechecked before publication, with printer, inventory and mapping
histories under the same Workshop lock. A concurrent edit requires another
review. Like other Workshop records, the history can be lost if files are
deleted or an older backup replaces it.

For host consumers, `projectStore` accepts trusted `savedReaders` factories
with `savedSlices(project)` and `readSavedSlice(slice)`. Only return bounded
projections to the page. In `workbench/mapping.mjs`, use
`mappingPlan(slice, await readSavedSlice(slice))`, then
`mappingHistory(directory, slice, {id, revision})`. Pass verified records to
`mappingStatus(plan, device, spoolLibrary, latest, previous, nowMs)`. No
prior record yields unknown. Treat unavailable or damaged evidence as
unknown and handle `blocked` separately. Acknowledgement grants no authority.

Run after desktop setup and a native build.

```sh
node --test workbench/test/mapping.test.mjs workbench/test/mapping-ui.test.mjs
node --test tests/mapping.tear.test.mjs
```

The tests use synthetic mapping cases, including a painted handoff, and
the native reader. No physical printer or private capture is required.
