# Spool inventory

Open **Workshop → Spool inventory** in Studio. You can use the catalogue
with no printer, slicer, account or server. A physical spool has its own
local ID, history and balance. Its colour, lot, manufacturer and storage
location help identify it. None of those fields chooses a printer, tray,
logical tool or project.

## Try two lots

1. Choose **Add spool**. Enter a name, material and lot. Select **External
   spool** under **Placement** if appropriate. Under **Spool details**,
   enter a purchase source, price per spool, three-letter currency code and
   empty tare if known. Leave missing details blank.
2. For a partial spool with an empty tare of 196.25 g, choose **Weighed with
   spool** and enter a scale reading of 346.25 g. The net is 150 g. Enter
   the total uncertainty including the tare, for example ±1 g. Choose
   **Save spool**.
3. Add the same colour again with a different lot and an unknown balance.
   Search either lot under **Find spools**. The short IDs distinguish even
   two identical labels. The unweighed spool has no available grams.
4. Select the weighed spool and choose **Reserve stock**. Hold 100 g under
   a reference such as `bracket-01`. The balance stays 150 g. The nominal
   unreserved mass is 50 g. Its lower bound is 49 g under the entered
   uncertainty.
5. Choose **Record usage** after an actual use. Enter a unique reference
   such as `attempt-01-blue`, the evidence type and 63.125 g with ±0.2 g
   uncertainty. Apply it to `bracket-01`. Confirm the deduction. The new
   balance is an estimate of 86.875 g with ±1.2 g uncertainty. The hold
   has 36.875 g left. **Adjust** changes its total and **Release** removes
   it. Neither changes the balance.
6. Use **History** to review any earlier state. **Latest spool revision**
   returns to the editable version. **Edit spool** changes the catalogue.
   To retire a spool, release outstanding holds, then select **Archived**
   under **Spool details**. The record and history stay accessible.
   **Record balance** replaces the current reading and retains holds.
   **Reload inventory** picks up changes made in another window.

Use Tab to move between controls. The selected spool panel also accepts
keyboard scrolling. Escape cancels an open form, then closes the inventory.
On small screens, **Choose spool** replaces the list.

## How to read a balance

| Quantity | Meaning |
| --- | --- |
| Initial net | Original filament mass in grams. It does not fill in a missing balance. |
| Empty tare | Empty spool mass. A gross observation records the specific tare used. Editing it marks the existing gross-based reading stale. |
| Remaining | Filament only. A measured net, gross less tare, or estimate becomes an estimate after a deduction. Unknown remains unknown, including when usage is logged. A recorded 0 g is empty. |
| Uncertainty | Absolute uncertainty in grams. For a deduction the two entered uncertainties add. A missing term leaves the bound unknown. |
| Reserved | Sum of all active holds. A hold is a local planning entry. No action is taken on the printer or in a project. |
| Unreserved | Current remaining mass less all holds, floored at zero. A shortfall is flagged separately. |
| Lower bound after holds | Unreserved less uncertainty, floored at zero. This is only as reliable as the entered values. It cannot certify a print. |

Enter up to 100,000 g with three decimal places. Stored mass is integer
milligrams. Dimensions use mm and densities use g/cm³. Price is per spool,
with up to four decimals. No currency conversion, mixed-currency totals,
length-to-mass conversion or estimated print cost is implied.

A blank observation time uses the time of entry. Times are stored in UTC
and shown locally. A new observation must cover all earlier recorded uses.
Editing a label, adding a hold or deducting usage does not renew the
observation. **Mark stale** records doubt immediately. Studio also asks
for a check after 30 days or if the clock precedes the reading. Thirty days
is a planning convention. It says nothing about filament quality.

Stale or archived balances have no planning quantity. Check a stale reading
before recording usage or increasing a reservation. **Unknown** accepts a
usage entry but cannot yield a new balance or a reservation. With a current
balance and unknown uncertainty, a tentative reservation can use nominal
unreserved grams. A known uncertainty reduces the limit. The screen flags
reservations that lack enough evidence or exceed a corrected balance.

### Avoid duplicate deductions

Use one stable, case-sensitive **Usage reference** per deduction across this
library. For one attempt using two spools, give each deduction a different
reference. A retry with the same reference, spool, amount, evidence, note
and reservation returns the original event, even after later readings or a
restart. Changed details under the same reference are refused. A new
reference means a new event. Check **History** before entering a replacement.
Correct a balance with a fresh observation.

A deduction against a reservation consumes its grams first. Extra usage
can only take unreserved stock. There is no automatic deduction from
G-code, a slice estimate, an attempted print or an import. Enter separately
confirmed usage only once, including when another system tracks that print.

## Copy a Spoolman snapshot

[Spoolman](https://github.com/Donkie/Spoolman) already provides a shared
inventory, API and web client. [Moonraker](https://moonraker.readthedocs.io/en/latest/configuration/#spoolman)
can report usage automatically. [SpoolmanSync](https://github.com/gibz104/SpoolmanSync)
associates feed positions with spools through Home Assistant and warns
about duplicate deductions from independent trackers. Studio keeps a
private working copy. It makes no requests, writes nothing back and
requires no service configuration.

1. Choose **Import Spoolman** and select a saved JSON response from
   [the v1 spool list](https://github.com/Donkie/Spoolman/blob/master/spoolman/api/v1/spool.py)
   (`GET /api/v1/spool`). Use a UTF-8 JSON array with 1–128 distinct
   spool IDs, at most 512 KiB. No CSV, database backup or URL is accepted.
2. Select one row. Check the displayed lot, weight and ID. Give the
   source library a short local alias such as `garage`. Use the same alias
   for later imports. Enter the currency only if known.
3. **Copy selected spool** creates one new local record. Cancel leaves
   storage untouched. The same alias and spool ID cannot be added twice,
   even from another file or after archival. Different libraries can use
   the same number. An optional manual identity can also be supplied
   when adding a spool. Library aliases are case-insensitive and fixed.
4. Use **Record balance** to enter a current estimate or weighing.
   Reimporting cannot overwrite a balance or erase usage history.

The [v1 model](https://github.com/Donkie/Spoolman/blob/master/spoolman/api/v1/models.py)
defines `remaining_weight` as an estimate in grams and `price` in the
system currency. The list supplies no verified weighing date or currency
code. A copied balance starts stale, with unknown uncertainty and observation
time. Registration and last use are separate events. Missing remaining
weight stays unknown even with a nominal filament weight or used length.

The copy retains the file digest, one-based row, spool and filament IDs,
archive flag, lot, location, spool price, spool-specific tare and initial
net, plus supported filament name, material, colour hex, manufacturer,
diameter and density. Grams round to 0.001 g and prices to four decimal
places. Positive values too small to represent are refused. Review the
preview before copying. The source name, raw file, tags, comments,
custom fields, multicolour patterns and remote assignments are omitted.
Duplicate object fields, unreadable text, unsupported field shapes, missing
IDs, absent archive flags and excessive nesting or token counts reject the
snapshot. No hooks or commands are interpreted.

## Storage and reuse

Follow the [Workshop backup and recovery instructions](workshop.md#storage-and-recovery).
The catalogue shares the private directory and key, with a separate
authenticated append-only collection. It is unencrypted. The limits are
128 spools, 256 revisions per spool, 1,024 revisions overall in this
collection and 16 active holds per spool. Damaged histories expose verified
earlier entries for review. An unreadable usage reference could already
have been charged, so any damaged spool history pauses new deductions.
Restore a trusted backup before retrying. Deleting the newest files or
restoring an older backup can remove evidence of completed deductions.

The Studio host's `spoolStore(directory)` in `workbench/spools.mjs` exposes
`listSpools()`, `spoolHistory(id)`, `saveSpool({id, base, value})`,
`reviewSpoolman(base64)` and `importSpoolman({data, sha256, row, library, currency})`.
New manual records use null ID and base. An edit supplies the full spool
ID and current revision digest. The host validates each event under the
Workshop lock and reconstructs the resulting state on read. A retry returns
the original event with `replayed: true`. Read the latest history again
before showing a current balance.

For a mapping or attempt, keep the full `{id, revision}` alongside the
separate device, feed, tool and job identities. Call
`linkedStock(await listSpools(), reference)` from `workbench/ui/stock.js`.
A missing, damaged or changed revision yields no stock. A current reference
still needs its `stale`, `archived`, `basis`, `conflict` and `atRisk` checks.
`availableMg` can be null even when `unreservedMg` is known. Read
`record.spool.catalog` for material, lot and price, `record.spool.holds`
for individual reservations and `record.value` for the event. Use
`stock(record, timeInMilliseconds)` to review a snapshot at an explicit
time. Keep private inventory details out of receipts and agent summaries.

### Offline checks

After [desktop setup](setup.md), run from the repository root.

```sh
node --test workbench/test/{spools,spools-ui,devices,workshop}.test.mjs
node tests/spools.tear.test.mjs
```

The tests use invented local records and saved-response fixtures. They
exercise repeated events, simultaneous windows, damaged and stale state,
duplicate colours, external placement, keyboard controls and small windows.
They do not contact a Spoolman instance or a printer.
