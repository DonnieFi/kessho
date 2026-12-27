# Offline Workshop

Open **Workshop** in Studio. It works with a single printer, no account and
no slicer installed. To use a separate local library, launch Studio with
`node workbench/host.mjs --studio --output PRIVATE_DIRECTORY` after
[desktop setup](setup.md). The standalone inspector retains the static
design study. Studio also offers **Design study** in the Workshop footer.

Choose [**Spool inventory**](spools.md) under **Tools** to record lots,
weighings, reservations and usage independently of any printer. The
catalogue also accepts a reviewed copy of a saved Spoolman response.

Use [Machine history](machine-history.md) for maintenance notes, calibration
runs, nozzle replacements, reusable recipes and saved attempt comparisons.

## Try it

1. Choose **View examples**. Compare the two Centauri Carbon 2
   records. They differ in nozzle, availability, calibration and tray
   information. Inspect the P1S and the Ender-3 with file handoff only.
   These read-only simulations stay in memory. Their dimensions, exclusions
   and capability findings are illustrative.
2. **My printers** and **Add printer**. Give the physical unit a
   local name, choose the model and **Save printer**. Two machines can
   share a name and model. The short ID beside each name distinguishes
   them. Their hardware, tray observations and firmware checks start unknown.
3. Choose **Edit printer**. Enter the details you know, then **Save
   revision**. Select an older entry under **History** to review it.
   **Latest revision** returns to the editable record. **Cancel** discards
   unsaved input. Use **Reload** after changes in another window.
4. Switch back to Prepare, Inspect or Compare. Workshop does not change the
   selected slicing profile, current project, agent summary or Blood receipt.

## What the record means

The operator supplies each observation. Availability and connection state
describe the last entry. Times shown in the inspector and feed cards record
when the value was entered. Changing a nickname leaves those dates intact.
Studio does no discovery, polling or dispatch. A profile, a supported
capability or an earlier successful print grants no control. File export
remains the only handoff through Studio.

- **Hardware** records nozzle diameter in millimetres, material, modifications
  and an optional calibration reference. A change to any of those hardware
  fields or the firmware clears the active calibration reference on save. Enter a new
  reference in a later revision. Earlier records retain theirs.
- **Build volume** accepts X, Y and Z independently up to 5,000 mm, with
  three decimal places. A known XY plate can include up to 12 rectangular
  exclusions. Measure X and Y from the front left, then enter positive width
  and depth. Check the red rectangles in **Top view**. Missing exclusion
  information stays unknown. Choose **No exclusions** only when verified.
  The scaled diagram makes no fit or clearance decision.
- **Feeds** distinguish an unknown tray count, no tray feeder, and up to
  16 individual positions on a recorded feeder. The external feed has its
  own observation. A loaded position alone establishes no material, colour,
  tool assignment, spool identity or remaining weight.
- **Capabilities** describe the operator's independent checks of status
  readback, tray readback, file upload and remote start for that particular
  printer and firmware version. Each starts unknown. Enter a firmware
  version to record a finding. Changing it clears existing checks on save.
  Record fresh checks in a later revision. Switching to a different model
  requires a new printer record.

## Storage and recovery

Keep the output directory private. Avoid addresses, passwords and other
secrets in free text. Back up the owner-only `.kessho-workshop/` directory
and its sibling `.kessho-workshop-key` together. Both are **unencrypted**.
The local key authenticates the saved records while the key remains trusted.
Keep separate backups to recover accidentally deleted files. A surviving
chain alone cannot prove that a later revision was never removed.

The host creates a UUID for each printer and appends a link to its previous
revision on every save. Files are published without replacement. Linux
`/usr/bin/flock` serializes writes between windows. A stale editor cannot
overwrite another window's changes. Cancel, reload and review the latest
revision before retrying. A broken link or invalid record leaves the
verified earlier entries available for read-only review. The other intact
printers remain usable. A missing key for an existing collection, unsafe
directory permissions or unreadable library metadata block access. Restore
your own trusted backup with Studio closed.

Each collection supports up to 128 identities, 256 revisions per identity
and 1,024 revisions total. A revision is limited to 16 KiB and the shared
directory to 8,192 entries. Use a new private output directory for another
library. Workshop files are separate from [Studio projects](projects.md).

## Integration points

- `workbench/workshop-store.mjs` exposes `deviceStore(directory)` to the
  Studio host. Its three operations are `listDevices()`, `deviceHistory(id)`
  and `saveDevice({id, base, value})`. New records use null ID and base.
  Edits supply the full ID and current revision digest. Cite both when
  linking a calibration, service entry, assignment or attempt. Check for
  damage and changes since that revision before reusing the observation.
- `workshopStore(directory, {name, schema, normalize, replay})` creates another
  private collection with `list`, `read` and `append`. Use a fixed name and
  versioned schema in trusted host code. A synchronous, deterministic
  `normalize(value, prior, at, records)` must validate every field and return the
  canonical value in `{value}` plus any derived evidence. The host reruns it
  when reading history. The optional `replay(doc)` reconstructs an operation
  from a signed record and defaults to `doc.value`. The record list is the
  already verified prefix. Expose only named, bounded operations to Studio.
  Keep lot, stock and reservation histories separate from physical devices.
  An optional trusted `reconcile(input, ids, readLocked)` callback runs
  under the write lock before the base check. It can reject a conflict
  or return a previously committed result for an exact retry.
- `feeds(record)` in `workbench/ui/devices.js` returns device ID, revision,
  position key (`tray-1` through `tray-16` or `external`), state and entry
  time. Connect an explicit assignment to a separate spool ID and logical
  tool. Preserve unknown, stale and conflicting evidence. For fit checks,
  use the recorded build dimensions, exclusions, hardware and individual
  observation dates. Keep unknowns visible.
- `workshop({active, study, extensions})` accepts local tools as
  `{label, requiresDevice, show}`. The callback receives `{device, reload}`
  with a copy of the selected current record or null. Requiring a device
  disables that tool on historical or damaged selections. Examples expose
  no tools. Optional `summary(records)` supplies a read-only caption on the
  latest verified selection. The host must recheck any record before saving
  a dependent edit.
