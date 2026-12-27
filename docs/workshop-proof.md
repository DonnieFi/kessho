# Can I make this job with the stock I have?

**One plate fits the simulated CC2 and leaves 5.930 g of planning stock.**
A fresh Vortex 42 export from ElegooSlicer declares **1,130 seconds** and
**6.070 g** of PLA. A 2.500 g allowance brings the requirement to
**8.570 g**. A spool reading of 15.000 g with 0.500 g uncertainty leaves
**14.500 g** available before other holds.

Only the model, slicer output and native receipt are real. The printers,
calibration, tray positions, inventory and outcomes below are simulated.
The exercise runs locally. It requires no connection to a printer.

## Repeat the check

Follow [setup](setup.md) to build the reader, install the workbench and
install the optional CC2 and P1S slicers. Generate the reference model
once using the Python steps in [the Vortex demo](setup.md#reproduce-the-vortex-demo).
This check does not use the Ender-3 preset. From the repository root run

```sh
tools/install-slicers --check
node workbench/verify-workshop.mjs
```

The [check](../workbench/verify-workshop.mjs) verifies the input digest,
rotates the side-standing model 90° around X and uses the pinned CC2
adapter. The native receipt is **partial**. It identifies a single logical
tool and the slicer declarations. Review the original inspection warnings
before relying on the file.

The script saves a temporary project under `build/`, reopens it in a
fresh session with slicing disabled and removes the project when done.
It never opens your project library. A changed model, unexpected estimate,
missing executable or failed assertion stops the check.

## Review the choice

1. Start with [one printer](workshop.md) and two spools with identical
   colours and balances. Reviewing the PETG spool flags a material conflict.
   Discard that review and confirm 1.75 mm PLA on tray 1 for tool 0.
   The 0.4 mm nozzle matches the saved setup. The check requires a matched
   assignment, clear model bounds and an eligible printer. All handoffs
   are file export only.
2. Add another CC2 with the same display name and a P1S. The two CC2
   records have different identities. The second CC2 has a stale
   [external spool reading](spools.md). Its recorded 10.000 g remains
   visible, but the planning balance is unknown.
   The P1S needs its own slice. Review [printer fit](printer-fit.md)
   before using any file. Model bounds cannot certify clearance for
   supports, a tower, brim or machine motion.
3. Move the [feed assignment](filament-mapping.md) to tray 2. Review the
   remap, return to tray 1 and confirm it again. The inventory is unchanged.
4. Reserve 7.500 g for another job. The previous assignment loses its
   planning balance. Review the new spool revision to see **7.000 g**
   available and a **1.570 g shortage**. Release the hold and confirm the
   updated revision. The printer is eligible again.
5. Replace only the nozzle with another 0.4 mm nozzle. The inventory still
   has 14.500 g available. The feed assignment needs review because the
   printer revision changed. Its previous calibration is retired. Earlier
   attempts retain their original [machine history](machine-history.md).

## Compare two invented outcomes

Both [attempts](measurements.md) use the same source, pose, printer
revision, resolved profile, transfer, G-code and native receipt. The
completed attempt records the exact spool revision and lot before the
hold. The failed attempt leaves spool coverage unknown. Logging an
attempt does not deduct inventory.

| Synthetic outcome | Elapsed | Active | Spool use | Evidence |
| --- | ---: | ---: | ---: | --- |
| Completed | 1,200 ± 1 s | 1,180 ± 3 s | 6.200 ± 0.200 g | A 20 ± 2 s pause and two gross readings on one scale |
| Failed during printing | 300 ± 1 s | Unknown | Unknown | Stop at 290 s with incomplete pause and weight information |

The scale has a 0.100 g resolution. Its two gross readings are 195.000 g
and 188.800 g, each with 0.100 g uncertainty and the same 180.000 g tare.
The uncertainty bounds add for the difference. Both outcomes leave the
original forecast unchanged. The timing input check identifies each as a
synthetic rehearsal and withholds a sample. Both time and mass errors
remain unknown. No timing study runs. Claims about predictive accuracy
need independent physical observations with matched boundaries.

## Check history and privacy

Once an observation is in the selected history, trying to append it again
with the same G-code, receipt, entry time, outcome and printer is rejected,
even if the note changes. The check confirms that no new revision appears.
Resubmitting an older parent can create a sibling branch. Separate histories
and entries with changed identifying fields can also contain repeats.

Restarting preserves both notes and the private test image. The original
saved job still has no attempts. Both [replays](attempt-replay.md) open
the same receipt. The script reads each private summary export and checks
every field and value against the expected outcome. The summaries exclude
notes, identifiers, photos and source hashes. Relative offsets, numeric
readings and outcomes can still identify a job. Review files before sharing.
