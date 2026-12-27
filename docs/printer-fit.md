# Check a saved slice against Workshop printers

In **Workshop → Check printers**, choose a **Saved project revision** and
**Saved slice**. Enter **Plates in batch** and **Units per plate**, then
choose **Check fit and stock**. Both counts accept whole numbers from 1 to
1,000. Repeating a plate keeps its existing pose and toolpath. The unit
count describes planned output for dividing costs. It changes no geometry.

With one printer the report still shows the saved placement, exclusions,
stock, headroom and costs. With several, each card considers the **whole**
batch on that printer. Treat them as alternatives. Use Tab, the arrow keys,
Space or Enter and Escape. Expand **Saved placement and identities** and
**Records and price basis** for geometry, digests, revisions and dates.

The report is a manual planning snapshot. Run it again after edits or
before relying on a previous observation. It does not switch the active
project, reserve or consume stock, queue work, export a file or contact a
printer. File handoff is a separate manual step. Compare the SHA-256 of a
separately exported G-code file with the slice digest. [Archived slices](projects.md)
are for inspection. Only live outputs offer **Save G-code**. Check a new slice
again if you need to regenerate it. A recorded connection grants no control.

## How to read the result

| Result | Planning rule |
| --- | --- |
| Eligible | Known matching target and nozzle, clear model envelope, current manual availability and a matched assignment with enough verified stock for each tool. |
| Incompatible | A known conflict blocks this batch. Examples include another target model, a nozzle mismatch, an exclusion, a current unavailable state or a shortfall under the selected stock policy. |
| Unverified | No known blocker, but required evidence is missing, stale, contradictory, changed or damaged. Review the named checks. |

A conflict takes priority over gaps. Both remain visible. A partial native
receipt can support a declared estimate when its own required fields are
known. Review the original inspection warnings independently. Eligibility
does not certify slicing quality, printer readiness or safety.

- **Fit.** Enter the actual [printer dimensions and excluded rectangles](workshop.md)
  from the front-left origin. Explicitly recording no exclusions differs from
  leaving them unknown. Gold shows the posed model envelope and red shows
  exclusions. Studio keeps the verified CC2 or P1S placement, or reconstructs
  the reviewed PrusaSlicer centre from its signed bed polygon. It checks a
  single copy seated at Z zero. Bounds round outward to a thousandth of a
  millimetre with 0.002 mm allowance for the checked project adapter or
  0.011 mm for the PrusaSlicer STL reader. Touching an excluded rectangle
  blocks the envelope. This conservative box can exclude an irregular part
  that might fit. Check supports, brim, purge tower, motion and toolhead
  clearance separately. A different model or nozzle calls for another slice.
- **Availability.** The status, connection and feed dates are independent
  manual entries. Availability, feed and load checks expire after 24 hours.
  Future dates also fail freshness. A nickname edit cannot refresh an old
  observation. A changed printer revision, including a same-size nozzle
  replacement in [machine history](machine-history.md), requires another
  mapping review. A fresh availability entry can coexist with offline file
  handoff.
- **Assignments.** Use [Map filament](filament-mapping.md) for this project
  revision, slice, receipt and physical printer. Each saved spool and
  printer revision must still match. Acknowledged issues remain unresolved.
  Recent confirmed assignments to two positions for one spool, or two
  spools at the same position, withhold the planning balance. Review the
  conflicting loads. Colour alone establishes no identity. Unresolved AMS
  channels stay unknown.
- **Stock.** Each tool needs the reviewed milligram estimate plus its own
  margin on every plate. Subtract all active holds and absolute uncertainty
  from the [recorded balance](spools.md), flooring at zero. An unknown
  tolerance, archived spool or stale balance withholds the lower bound.
  Readings expire after 30 days or earlier if marked stale. A hold label
  cannot assign that stock to this batch. A newer hold can flag competition
  on a changed spool without rebinding the saved assignment. Verify it in
  inventory and review the mapping again.
- **Cost and time.** The material estimate uses each current quoted spool's
  price × per-plate demand / initial net mass. Sum exact fractions in a single
  currency. Divide by planned units per plate or multiply by plates, rounding
  each displayed amount once to four decimals. Margin is a stock allowance.
  The quote excludes taxes, labour, energy, losses beyond the file's estimate
  and failed units. Slicer time repeats per plate with no setup, cooling or
  handoff adjustment. Missing prices, unlike currencies, unknown weights and
  absent duration stay unknown. Missing cost or duration alone does not
  determine fit.

## Reproduce a private demonstration

After [desktop setup](setup.md) and a native build, run the following checks.
They use synthetic evidence and the real native reader, signed stores and
Studio host. No device, service, active slicer or external profile is needed.

```sh
node --test workbench/test/fleet.test.mjs workbench/test/fleet-ui.test.mjs
node --test tests/fleet.tear.test.mjs
```

For a combined Workshop demonstration, call
`const lab = await fleetFixture(directory)` from
[`workbench/test/fleet-samples.mjs`](../workbench/test/fleet-samples.mjs)
with a **new private scratch directory**. This test helper writes invented
projects, printer records, inventory, a hold and confirmed mappings. Never
use an operator's directory. Open Studio on that same directory and select
slice 1. The fixture's `await lab.check(3,2)` checks three plates with two
planned units each. `await lab.addMixed()` adds an unavailable P1S with an
overlapping exclusion and a second CC2 with stale external stock. Repeat
the check, then try four plates. These are illustrative fixture values.

| Three plates | Four plates |
| --- | --- |
| 7 g lower bound, 6 g required, 1 g left | 7 g lower bound, 8 g required, 1 g short |
| 30m 36s, CAD 0.0601 per batch | 40m 48s, CAD 0.0801 per batch |

The first CC2 has 10 g remaining, 2 g held and 1 g uncertainty. Its declared
1.0001 g rounds up to 1.001 g per plate with a further 0.999 g margin.
Only the three-plate plan fits the available stock.

The host exposes `checkFleet({slice, plates, unitsPerPlate})` in Studio.
Use the exact `slice` from `mappingSlices(projectId)`. The native receipt,
G-code and posed source are authenticated again. A single Workshop read
lock covers all three collections. The returned `kessho.printer-fit/1`
projection contains no export link or dispatch operation. A broken project
or missing Workshop key fails the read. A damaged individual record cannot
qualify as current. As with all local history, deletion of a complete record
or restoration of an older backup may be undetectable.
