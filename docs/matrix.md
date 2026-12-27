# Compare slicers and settings on one STL

Use **Slicer matrix** in **Prepare** to hold the model, scale and rotation
fixed while you vary the printer, slicer or requested settings. Studio
runs the [installed slicers](setup.md#install-the-cc2-and-p1s-slicers)
on this computer. It has no printer connection.

## Run an experiment

1. Start `tools/studio`. Open an STL, set its pose and check its dimensions.
   To reproduce the example below, select **Try Vortex 42**, ask **Lay it
   flat** and accept the change. The plate should show 42 × 42 × 9.2 mm.
2. Choose **Slicer matrix**. If results for this pose already exist, choose
   **New matrix**. The default targets are ElegooSlicer and OrcaSlicer for
   the Centauri Carbon 2, and Bambu Studio and OrcaSlicer for the P1S.
   An additional verified Ender-3 preset enables its own PrusaSlicer row.
3. Choose one to three setups. The first starts with the plate settings.
   To isolate layer height, choose **Vary height only**. To compare just
   the two slicers for one printer, keep that printer and one setup checked.
   All selected combinations must fit and support the requested settings.
4. Review the job count and choose **Run**. Jobs run one at a time. **Stop
   after this job** or Escape lets the current job finish. Successful rows
   stay available even if the next job fails. **Retry / resume** runs only
   unfinished or failed jobs while the same table is active.
5. Sort by estimated time, mass or layer count. Missing values sort last.
   Select **A** and **B** to see **B − A**. Sorting preserves the selection.
   Open **Compare in 3D** or **Inspect** a single result. Use **Prepare**
   and reopen the matrix to change your selection. After a smaller follow-up
   run, choose **All recent** to include other accepted slices of this pose.
   **Last run** takes you back to the jobs you just requested.

A matrix row requires a matching target, source and posed mesh, requested
plan and G-code digest, followed by a native analysis with layers and a
drawable path. A **Partial** row has limits. Inspect the findings and source
lines before interpreting differences. The table compares slicer declarations.
It cannot tell you elapsed wall time, actual consumption or print quality.

## Compare priorities

Open two accepted rows in **Compare in 3D** and choose **Compare priorities**.
The selector starts on **Lower slicer time**. Use the arrow keys to switch
to **Lower slicer mass**. Tab to a linked value and press Enter to read its
first source line. Press Enter again to select the line in the viewer.
The selection is advice only. It leaves the plate and both presets alone.

Studio checks the model, pose, scale, printer, nozzle, material, first layer,
requested settings, reviewed profiles and exact exports. Different engines
and native defaults can still matter. Check **Settings differences** and
vary one setting before drawing a conclusion. **Overlay paths** needs the
same pose and printer plus a shared, unambiguous height. A changed setup
can still support separate inspection. Imported files, incompatible settings,
changed poses or printers, historical profiles and counterfactual tower
policies cannot establish a winner.

A tie stays a tie. A missing or ambiguous estimate blocks that priority.
Time also requires comparable scopes. Kessho never uses model time,
motion-only estimates, support counts or print observations as substitutes
for a slicer's declared duration. **Model paths** and **Support paths**
count resolved XY records in marked layers. P1S counts positive E, which
can include recovery. Other profiles require positive advance. Missing
commands and different segmentation can affect counts. Fewer records
alone say nothing about quality.

Repeat a setup to see recent ranges and the contributing export fingerprints.
This window keeps compact estimates from up to 16 accepted runs, including
replacements, and groups only matching targets, poses, requests and resolved
settings. Reopening starts with that revision's accepted rows. The ranges
describe those runs only. If the observed ranges overlap, Studio withholds
a choice for that priority. Save a revision before replacing a result if
you need its original bytes later.

Press **W** to filter findings by startup, model, shutdown or unclassified
location. The filter preserves the original severity and line. A marker
cannot restore an unresolved machine state. The displayed motion gaps
count retained XYZ records missing endpoints or a required feed. Unsupported
commands can also leave gaps outside those records. Suppressed findings
have no known location.

## Example from Vortex 42

These are the declared times and masses on the same flat example with
the [reviewed versions and profiles](slicer-comparison.md), PLA and a
0.4 mm nozzle. Each row uses the same requested setup across the four
targets. All twelve reports were partial.

| Layer, infill, supports | CC2 · ElegooSlicer | CC2 · OrcaSlicer | P1S · Bambu Studio | P1S · OrcaSlicer |
| --- | --- | --- | --- | --- |
| 0.20 mm, 15%, off | 18m 50s · 6.07 g | 17m 21s · 6.07 g | 20m 50s · 6.08 g | 20m 54s · 5.80 g |
| 0.15 mm, 20%, on | 24m 21s · 6.23 g | 22m 21s · 6.23 g | 24m 28s · 6.25 g | 25m 14s · 6.00 g |
| 0.25 mm, 30%, off | 17m 11s · 6.37 g | 15m 57s · 6.37 g | 19m 47s · 6.43 g | 19m 23s · 6.00 g |

On the first CC2 pair the mass estimates match while the time estimates
differ by 89 seconds. On the first P1S pair OrcaSlicer predicts four more
seconds and 0.28 g less material. In a repeat run, Bambu Studio declared
20m 46s for the first setup and 19m 50s for the third. Small differences
can vary between runs. Save the actual exports you compare.

The saved flat revision used to check **Compare priorities** retained
the same 89 s CC2 gap at 6.07 g. Its P1S pair recorded 20m 45s and 20m 54s.
That gives **+9 s** for total time, **+8 s** for model time and **−0.28 g**
for B minus A. A had the lower declared time and B the lower mass.
[Repeated batches](slicer-comparison.md#one-controlled-example) put the
total time difference between 4 and 9 seconds. Neither slicer measured a
print. All 16 reports across two saved poses were partial. Each CC2 export
had one recorded unsupported arc in shutdown. Each P1S export had eight
during nozzle wiping and further suppressed findings. No P1S export
established the AMS channel or fresh advance. These locations cannot
establish complete model coverage.

For a matched pair, use **Compare slicer
settings** to see the resolved defaults and **Overlay layer paths** to
check where paths diverge at shared heights. Comparing printers changes
the machine profile too. The overlay is unavailable across printers.

## Keep the evidence

Choose **Projects** to [save a revision](projects.md) before starting
another large batch. The window keeps up to 16 recent slice positions.
Rerunning a setup replaces its active result and counts toward that limit.
A saved revision keeps the accepted results and logged failures. Pending
jobs and the current sort order are temporary. Reopening checks the stored
inputs and restores compatible rows for that pose without slicing again.
Changed profiles stay historical in the project log. Inspecting a saved
row runs the current analyzer on its original bytes. Save any desired
3MF separately while its live result is available.
