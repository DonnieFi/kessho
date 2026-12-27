# Check a print time against earlier attempts

Open **Projects → ETA study** in Studio. **Try synthetic rehearsal** uses
12 invented jobs in memory. It works without a project, reads no printer or
attempt records and saves nothing. The example demonstrates the calculations.
No real observation set or improvement in prediction accuracy is claimed.

## Run a local study

1. Before printing, save the slice and register the physical printer,
   firmware, nozzle and an accepted calibration in
   [Workshop](machine-history.md). Give each physical printer its own record.
2. For each [completed attempt](measurements.md), link the exact slice,
   current printer and inventory spools with matching material and lots.
   Record UTC start and finish, the measured clock source, uncertainty and
   all pauses, or confirm that there were none. The timed phases must
   match the slicer declaration. Give each measured interval a duration
   uncertainty. Tick **Allow consideration for local timing studies** only
   for observations you want included.
3. Open or save the revision you want to check. Choose **Projects → ETA
   study → Choose printer** and select a saved slice and Workshop printer.
   Confirm matching phase boundaries and pause accounting only if you
   verified them for this firmware. This operator check applies to one
   study. Studio cannot certify a firmware version or connect to a device.
4. **Run local study** compares the original slicer declaration with a
   phase estimate. Open **Eligibility and exclusions**, **Held-out jobs**
   and **Phase estimates** to audit the result.

The original estimate remains unchanged. This read-only replay never
updates an ETA, receipt, project, inventory or printer. Studio reads signed
metadata in the local project library on request. It verifies the selected
G-code and packed receipt digests. Historical forecasts come from signed
manifests, without reopening old toolpaths. The report stays in memory.
Dates, times and the selected printer are visible on screen.

## Which attempts count

Only consented physical completions with resolved active time enter the
study. The exact forecast must already appear in a signed revision before
the start. The run must start after calibration acceptance and finish by
the observation's entry date. These checks depend on the local clock and
accurate manual records. Unreadable origins, guesses, synthetic entries and
partial pause histories are excluded. Failed and aborted runs are counted
separately and never supply completion times.

The printer identity, firmware, nozzle, accepted calibration, slicer build,
target and material must match. Replacing a nozzle, even with the same
diameter, retires the old calibration. A new accepted run starts a separate
group. Unsupported or unknown timing, changed hardware, missing provenance
or too few comparable attempts keep the original estimate. If no positive
slicer declaration exists, the study cannot produce an estimate.

## Retries and consent

Inherited measurements count once by original ID. A measurement needs its
original signed revision. Across branches the host groups new IDs when they
share either the same slice, receipt, printer and original entry time or
the same linked printer and UTC start second. A branch linking two groups
joins them. A printer cannot start independent jobs in the same second.
Changing the finish, outcome or consent cannot turn a matching start into
a new attempt.

Conflicting slice or start identities, outcomes or consent exclude the
whole group, even if the disagreement was entered later. The host uses a
withheld start only for a temporary equality check on this computer. No
withheld times or labels enter the model, cutoff or report. Counts can
include withheld attempts. A surviving signed copy of a refusal still
blocks a matching retry if the original is unreadable. The study cannot
check for records lost from every branch. Private notes, photos, weighing
results and descriptions have no role in comparing timings.

The earliest signed entry supplies the only possible timing. A later
reading never replaces it. Differences in timing evidence, setup or
material provenance are recorded as disagreements. If known before the
holdout, they exclude the training job. Later disagreements count in the
audit and leave that historical fit alone. Any timing disagreement on a
held job removes its score. A changed entry time **and** changed or absent
start may defeat matching. Preserve the original start when entering a
retry. Separate attempts with the same entered start can also be excluded.

## How the comparison is calculated

- Sort eligible attempts by UTC start. Reserve the newest three starts,
  then extend the holdout backwards until it covers at least a quarter of
  the available jobs. At each possible cutoff, count the reserved jobs
  plus earlier jobs whose observations were signed strictly before that
  cutoff. With timely entries, this reserves the newest quarter rounded
  up. The first reserved start is the cutoff even if that job later loses
  its score. With fewer than three starts, reserve all of them.
- Before checking overlaps, remove training jobs finished or signed at
  or after the cutoff. A backfilled older job cannot displace a job known
  at the cutoff. Remove disputed timings, then drop all members of each
  overlapping chain separately in training and holdout. Never refill a
  lost test slot. Exclude training jobs sharing a source mesh, posed mesh,
  G-code or receipt identity with **any** reserved job or the selected
  slice. Different files can still describe similar parts.
- Require six training jobs on three designs and three held-out jobs on
  two designs. For a fixed eligible cohort, starts, signed entry dates
  and identities, held-out durations, pauses and phase readings cannot
  change the training set or coefficients. They can change the scores or
  leave too few test jobs. This is a fresh local study each time. Changed
  consent, eligibility, lost origins or new attempts can change the cohort.
- Subtract known pauses once. Sum each phase's reported intervals per job.
  Exclude that phase if any span crosses a pause, lacks a bound or is no
  longer than its uncertainty. Unrecorded time stays in the remainder.
  Colour changes mean total recorded material-change time per job.
  The study does not infer switch count, tray mapping or hidden routines.
- Use only training jobs to fit median seconds for preparation, warm-up,
  calibration and finishing. Scale travel, printing and material changes
  by their median ratio to declared seconds. A phase needs three timed
  examples. Only phases timed on **every** training job enter the total.
  Other reported phase estimates apply conditionally and stay out of the sum.
  Subtract the included intervals before fitting the remaining active time
  as a median ratio to declared seconds. Round the total to whole seconds.
- Freeze the fit and use the original slicer time outside the training
  duration range. Require at least three in-range holdout jobs and a shared
  phase before showing an estimate for the selected slice. A partial
  toolpath never supplies a whole-job motion estimate.
- Score both forecasts on the same held-out active times. Signed error is
  prediction minus observation. Positive bias means overprediction. The
  middle half runs from the 25th to the 75th percentile. Clock bounds show
  mean absolute error after subtracting each clock bound (floor zero) or
  adding it. Bounds include elapsed and pause uncertainty. They describe
  measurement precision only. Future accuracy requires independent
  observations collected after forecasts are fixed.
