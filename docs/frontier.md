# Trade-offs across reviewed studies

**The fastest eligible plate can differ from the one with the lowest
filament estimate.** For Vortex 42, two flat copies share one startup.
At full assumed yield, that option has the lowest declared seconds and
grams per unit. An inverted single copy has the lowest estimated cost
of explicit filament advance. Adding an illustrative machine and
electricity charge changes the cost recommendation.

## Compare alternatives

1. Open two exports in **Compare** and complete a [Scenario study](scenarios.md).
   Set the planned and assumed good counts independently. Check equivalence,
   control of the changed factor and any assembly or appearance trade-offs.
   For filament cost, set the CAD/kg rate under **Edit assumptions** before
   reviewing the pair.
2. Choose **Pin for trade-offs**. This keeps both original exports and the
   exact review in this window. The initial view shows the non-dominated
   options. Select a **Priority** for an optional recommendation.
3. To add option C, close the dialog, keep A exactly as it was and replace
   B with a new export. Review and pin the new pair. Each subsequent pair
   contributes its own B. Reopen **Trade-offs** from Compare at any time.
   Every row opens the corresponding pair. **Open recommended study** goes
   directly to the selected source. Use the line buttons for a read-only
   excerpt of that original export. **Back to trade-offs** restores the
   comparison and leaves the active workbench pair intact.
4. In **Conditions and costs**, supply any extra assumptions, then choose
   **Apply assumptions**. Use **Cancel** to abandon an edit. **Set aside**
   excludes an option until you uncheck it. No proposal applies a pose,
   changes a preset, starts a slicer or contacts a printer.
5. **Manage studies** lets you choose another reference pair or remove a
   pinned pair. Changing the reference can change the option letters.
   A’s appearance, removal estimate and set-aside choice come from the
   selected study. A new reference starts unchecked until reviewed. Follow
   the export hash to identify the actual source. Up to seven pairs
   fit in one window, subject to a 64 MiB limit on distinct exports. Closing
   the window clears this collection.
6. **Save comparison** writes a separate local JSON file with the source
   reviews, assumptions, ranking and provenance. No file is saved by
   opening or pinning a study. Original G-code and private preset names stay
   out of this file. Keep the original exports separately for line review.

### What qualifies

A is a repeated reference, never a synthetic average. Its original byte
digest, printer, slicer, analyzer, rules, selected import profiles, tower
basis, process detail mode, time scope, declared totals, planned units,
assumed good units and labour must align. Its setting also has to agree
when two studies cover the same factor. Each A/B study must pass its own
scenario controls and assume equivalent appearance and function. Entries
with missing yield, changed output, uncontrolled factors or incompatible
references remain visible with reasons. Duplicate B exports need one active
set of assumptions. Remove or set aside the duplicate. A repeated export
does not establish repeatability.

The selected pair fixes A’s setting for its factor. A study contradicting
that setting is **Excluded**. Other factors can still be disputed. For
example, a batch study gives no orientation for A. If C describes that
same A as face up and D describes it as on edge, both are **Disputed**.
Only A and B can rank in that example. Open C and D to check the exact
sources. In **Conditions and costs**, set aside the incorrect study.
Excluded options do not create further disputes. The saved result’s
`disputed_by` array identifies conflicting rows by zero-based index.

Two comparisons against A can cover different factors. Comparing their B
alternatives permits a conditional choice, without identifying a cause for
the difference. Direct imports still depend on the operator's review of the
model and controlled setup. Partial evidence stays labelled. This view
does not estimate failure probability, compensate for variation across
different runs or predict surface finish.

* Use the same finish or colour requirement for all candidates. Mark each
  as **Meets requirement**, **Fails requirement** or **Unchecked**. A failure
  always excludes the option. **Require reviewed appearance** also excludes
  unchecked options. These assessments cannot override a recorded change to
  appearance or function in the source study.
* Enter support removal as whole hands-on **minutes per plate**. Blood
  divides by the assumed number of good units. Zero is an explicit
  estimate. Blank means unknown. Removal beyond the stated total hands-on
  minutes is conflicting evidence. **Support E** is resolved support
  advance in millimetres per plate when the role accounting is complete.
  The source button traces its first term. No removal time is inferred
  from presence, absence or length of a support path.
* Machine and electricity inputs apply to all eligible options. Leave the
  machine rate blank to omit that charge. Enter both the mean power and
  tariff for the electricity charge, or leave both blank. Use a machine
  rate that excludes electricity. Inputs are nonnegative, up to 100,000
  with at most six decimal places. Mean power must be positive.

## Read the frontier

All objectives are minimized **per assumed good unit**. The table keeps
one stable option letter per row while priorities change.

| Measure | Evidence and scope |
| --- | --- |
| Time | Comparable slicer declarations in seconds with source lines and matching scope |
| Material | Declared grams, separate from mass estimated from explicit E |
| Cost | CAD for priced explicit advance, plus only the selected time-based charges |
| Support removal | Operator estimate in minutes, kept separate from machine time |

For declared seconds per unit `t`, machine rate `r` in CAD/h, mean power
`p` in watts and tariff `e` in CAD/kWh, the optional machine charge is
`t × r / 3600`. Estimated electricity is `t × p / 3,600,000` kWh. Multiply
that quantity by `e` for its CAD cost. Cost remains unknown without
comparable explicit filament prices even if both time-based terms are
available. Different price tables, currencies outside CAD, uncovered
tools or unresolved fresh advance prevent a shared cost ranking. A
time-based charge also requires a usable time scope. No exchange rate,
missing purge, labour price or physical consumption is inferred.

On replay, both the plate and unit differences must agree with the two
amounts. The rate for each priced tool must match the requested table.
A single rate fixes the expected filament charge from estimated explicit
grams. With several rates, the review only contains combined mass, so the
check can bound the charge between the lowest and highest applicable rates.
It cannot recover each tool’s share or verify an edited review’s origin.

Only measures known on **every eligible option** influence the frontier.
A missing value or inconsistent unit normalization removes that measure
for the group. Other measures remain available. The panel lists excluded
measures and gaps, including contradictions between removal and total
labour. Look under **Cost components and evidence** for the rate inputs,
energy, material, occupancy, appearance, source and findings per option.

An option dominates another if it is at least as good on every shared
measure and strictly better on at least one. An option with no dominator
is on the frontier. Comparisons and the ranking table use six decimal
places in displayed units, with halfway values rounded up.
Tied values share a priority rank. A recommendation requires at least two
eligible options and a unique minimum on the selected shared priority.
There is no hidden tie-break, weighted score or preference for an option
with fewer observations. The verdict also identifies alternatives that
are lower on other measures. A missing priority, unresolved evidence or
a tie can leave no justified winner.

## Replayed examples

The [sealed two-colour badge](proof.md) uses the original face-up and
on-edge exports and one assumed good unit per plate. A is lower on all
three comparable objectives. At CAD 20/kg the explicit cost difference is
about CAD 0.050001. Selecting support removal without operator estimates
withholds a recommendation. Requiring checked appearance before either
face is reviewed also withholds it. The original B change remains at
L8644.

### Vortex 42 · one reference, two alternatives

The [generated source](setup.md#reproduce-the-vortex-demo) is the same
6,010-triangle standing mesh throughout. The first study compares one
flat copy at +90° X against two disjoint copies at the same rotation
and ±25 mm X offsets. The second reuses the *same accepted A bytes*
against a single inverted copy at +270° X. Each export uses the pinned
ElegooSlicer 1.5.3.5 Centauri Carbon 2 adapter, PLA, 0.4 mm nozzle,
0.20 mm layers, 15% infill and supports off. The adapter checks 18,030,
36,060 and 18,030 placed triangle corners. All three jobs have 46 layers
and partial evidence.

Assume each complete unit is acceptable and CAD 20/kg for T0 and T1.
The two-copy plate contributes two assumed good units. All removal
estimates are blank.

| Per assumed good unit | A · Flat | B · Two flat copies | C · Inverted |
| --- | ---: | ---: | ---: |
| Declared seconds | 1,130 | 1,066 | 1,086 |
| Declared grams | 6.07 | 5.81 | 5.93 |
| Estimated explicit filament cost, CAD | 0.112471 | 0.111686 | 0.109678 |
| With optional charges, CAD | 0.432010 | 0.413128 | 0.416774 |

B and C form the initial frontier. B leads on time and declared grams.
C leads on estimated explicit filament cost. The cost and material figures
cover different scopes. The last row adds an illustrative CAD 1/h machine
rate, 120 W mean load and CAD 0.15/kWh tariff. B then leads on cost too.
A separate appearance exercise marks C unacceptable and excludes it,
without changing the saved forecast. No actual appearance, energy,
support effort, yield or price was measured. The inverted face and batch
failure risk require independent review before treating outputs as
equivalent. A separate standing trial was rejected by the adapter's
warning or plate-integrity gate and supplied no candidate.

## Verification and reuse

After [setup](setup.md), build the analyzer and generate Vortex 42.
Use `PAIR` for the private sealed badge directory. Each real replay flag
can also run separately.

```sh
tools/check
node --test workbench/test/frontier.test.mjs tests/frontier.tear.test.mjs
node workbench/verify-frontier.mjs --badge "$PAIR" --native
```

The [pure Blood comparison](../engine/frontier.blood) takes
`kessho.frontier-input/1`, one to seven native scenario projections with
study digests and one appraisal per option. Its `kessho.frontier/1` result
contains the row source indexes, component amounts, shared objectives,
dominators, ranks, conflicts and optional choice. The native input is
bounded to 256 KiB. Invalid requests exit with code 2. A valid no-choice
result is still a successful comparison.

To replay a private `kessho.frontier-review/1` saved as `REVIEW`, use

```sh
node --input-type=module - "$REVIEW" <<'JS' | build/kessho --frontier-stdin
import {readFileSync} from 'node:fs'
const {sources,result}=JSON.parse(readFileSync(process.argv[2],'utf8'))
const studies=sources.map(({sha256,record})=>({sha256,report:record.report}))
process.stdout.write(JSON.stringify({schema:'kessho.frontier-input/1',
  studies,settings:result.settings,assumptions:result.assumptions}))
JS
```

Use independently verified source reviews. This calculation cannot
authenticate arbitrary JSON or recover the original G-code. The
[session bridge](../workbench/frontier.mjs) pins only a current,
digest-matched native review. The [request helper](../workbench/ui/frontier-plan.js)
binds each appraisal to a study digest, source side and export digest.
A future history reader can use the same request helper with verified
reviews. Neither browser-supplied metrics nor arbitrary file paths are
accepted by the workbench.
