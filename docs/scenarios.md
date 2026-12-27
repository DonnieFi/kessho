# Compare complete plates per assumed good unit

A second copy can make a plate slower and each usable piece faster. On
the Vortex 42 test, the two-copy plate takes **1,002 more declared seconds**.
If both pieces pass inspection, that is **64 fewer seconds per good unit**.
If only one passes, it is **1,002 more seconds per good unit**. No pieces
were printed. Both outcomes are assumptions about the same two exports.

## Run a study in Compare

1. Prepare and slice each complete plate separately with reviewed settings,
   or open the two original plain exports. Keep an independent record of
   model identity, scale, posed geometry, tools, printer, nozzle, bed, stock,
   resolved profiles and slicer version. Check all unintended differences.
2. Open **Compare**. Use **Edit assumptions** first for import profiles,
   the default tower policy and an optional CAD/kg rate for T0 and T1.
   Reanalysis starts a fresh comparison. Open **Scenario study** in the
   Difference inspector.
3. Choose the changed factor. Count planned complete units and assumed good
   units per plate. One assembled item counts once, even if it needs several
   pieces. Include all those pieces in that plate. Leave the assumed good
   count or hands-on minutes blank when unknown. Zero means none.
4. State whether appearance and function can be treated as equivalent for
   this question. Record whether one factor was isolated. Both choices
   start unknown. Check the inputs against each plate, then choose
   **Review study**. Selecting a different factor resets the review.
5. Switch between **Per assumed good unit** and **Whole plate**. Follow a
   line number to the original export. Close the source and reopen
   **Scenario study** for the same study. **Change assumptions** allows a
   second yield or labour assumption. **Cancel** abandons that edit.
6. **Save study** explicitly writes a separate private JSON record.
   **Export report** remains available for the unchanged standard receipt
   and any linked transfer. Keep the study, original exports and receipt
   together. Replacing the pair or changing analysis settings invalidates
   the previous review for saving.

The study only reads accepted exports. It cannot modify a model, change a
slicer profile, run a slicer, patch G-code, reserve material or contact a
printer. If the desired preparation is outside the installed adapter's
capabilities, make the two plates in a suitable local slicer, review its
preview and import the original plain exports.

### Isolate one change

| Factor | Example of a controlled test | Also review |
| --- | --- | --- |
| Batch size | Compare one copy with two disjoint copies at the same pose, spacing policy and print order. Keep any shared startup or tower in the original totals. | Clearances, bed use, concurrent failure and cleanup |
| Orientation | Rotate the complete assembly rigidly. Keep the artwork and its tool assignments fixed. | Contact, overhangs, layer direction, surface finish and strength |
| Segmentation | Compare a whole part with all pieces for the same finished item on one plate. | Seams, fit, bonding, fasteners, assembly time and joint strength |
| Colour layout | Move lettering to dedicated colour layers, or make a decorative insert while keeping the underlying part, palette and pose fixed. | Contrast, alignment, legibility and assembly. Record other changed factors if the split also affects structure. |
| Flush policy | Hold geometry, materials, tower and purge volumes fixed. Change only the written infill or support destination. | Material compatibility, bleed, support separation, strength and the actual sliced paths |

Use **Other factors also changed** for a combined redesign. If a missing
plate, assembly step or purchased component changes the output, leave
equivalence unknown or record the appearance or function change. There is
no multi-plate aggregation or prediction of print quality.

## What the numbers mean

Blood projects two ordinary jobs into `kessho.scenarios/1`. For each
available quantity `q`, a positive assumed good count `g` gives `q / g`.
The signed unit difference is `qB / gB − qA / gA`. Each side uses its
own independently sliced total. A fractional change count is an average
share of whole events on a plate. Integer micrograms and nanometres retain
their original scale until division. A blank or zero denominator yields
an unknown unit amount on that side. An observed good count is always
unknown. Hand labour is an assumed number of minutes for the whole plate,
including finishing and assembly. It never enters the filament estimate.

**Withheld** means a shared per-unit difference would be misleading. Check
the displayed reasons. Both positive yields, assumed equivalent output,
reviewed controls, distinct valid exports and a matching printer and slicer
are required. Copy count must be the only changed factor for a batch test.
For other factors use equal counts and distinct settings. Additional
profile differences, mixed layers contradicting a claimed colour layout,
changed flush declarations outside a flush study and counterfactual tower
policies also block unit deltas. Comparable whole-plate differences and
individual unit amounts can remain visible.

**Unknown** includes quantities without enough evidence or a shared
accounting basis. A partial export can support individual quantities.
Different time scopes or model times exceeding declared totals withhold the
time difference. Missing declarations are listed. Matching declarations
alone cannot establish a controlled experiment. Imported files depend
on the operator's review. With linked Studio transfers the host checks
source and pose where applicable, scale, requested settings, target,
build and pinned native profile identities. Incomplete or conflicting
linked evidence downgrades a one-factor review and records the reason.

* Slicer-declared time and mass retain their original scope. The separate
  [estimated cost](receipt.md#price-scope) prices only resolved explicit
  filament advance after tool-local recovery. Missing density, diameter,
  applicable rates or a common currency can leave price unknown. P1S AMS
  history stays unresolved even with a rate.
* Tower advance and any marked model or support flush advance are subsets
  of explicit E. Change-request L is a separate written request. Never
  add these numbers together. See [material and purge](colour.md).
* A flush comparison requires explicit operator compatibility review and
  unique supported `0` or `1` declarations for both `flush_into_infill`
  and `flush_into_support` on each side. Missing, duplicated, conflicting
  or incomplete settings cannot confirm the policy. An independent change
  to `flush_into_objects` blocks isolation. The marked subset uses only
  classified, resolved explicit advance in a marked model or support role.
  Without a marker the amount stays unknown. An enabled setting cannot prove
  reuse, hidden purge or the mass of discarded plastic.

### Experiment 1 · Mark 01 orientation

The [sealed badge](proof.md) holds one assembly, PLA definitions, palette,
tool assignments, 0.4 mm nozzle, 0.20 mm process, tower on and supports off
constant. A is face up. B is on edge. The [controlled generation
record](../experiments/cc2/README.md) establishes the pose change.
Both resolved configurations hash to
`b4b44037f1e20ae3ebb6a3c185dcb102aec6c5774c7e003e3e8f32cf6c0a6d90`.
Assume one good item per plate and equivalent output for this calculation
only. Hands-on time is unknown. Both partial reports use CAD 20/kg.

| Quantity | A | B | B − A |
| --- | ---: | ---: | ---: |
| Model layers using both colours | 0 | 40 | +40 |
| Logical changes | 1 | 40 | +39 |
| Declared seconds | 531 | 4,952 | +4,421 |
| Declared grams | 3.32 | 23.87 | +20.55 |
| Explicit advance, mm | 740.70456 | 1,572.23143 | +831.52687 |
| Of which tower, mm | 146.798 | 940.1075 | +793.3095 |
| Estimated filament cost, CAD | 0.044540 | 0.094541 | +0.050001 |

The edge pose puts lettering and base together on layers 21–60. Trace
the first changes to A L8585 and B L8644. Both exports enable flushing
into support at L11209 and L33189, yet neither shows a marked model or
support contribution. Leave that amount unknown. The edge orientation
also changes bed contact and exposed surfaces. Assume neither stability
nor acceptable finish without inspection. Recording an appearance change
withholds the equivalent-unit difference. Repeating with tower policy
**Unknown** retains declared times and loses the affected advance and price.

### Experiment 2 · Vortex 42 copy count

The [Vortex 42 source](setup.md#reproduce-the-vortex-demo) is rotated +90°
about X once at unit scale. Plate A contains the flat 42 × 42 × 9.2 mm
mesh. Plate B contains two identical, disjoint copies translated by −25
and +25 mm on X. Their 42 mm boxes have an 8 mm gap. Each plate is one
composite STL, so the adapter's placement count remains one. The centered
footprints are 42 × 42 and 92 × 42 mm. The adapter checked 18,030 and
36,060 triangle corners at the same plate centre (128, 128) mm, Z = 0.

Both plates use the same pinned ElegooSlicer 1.5.3.5 CC2 adapter, 0.4 mm
nozzle, PLA, 0.20 mm layers, 15% infill, supports off and 46 layers.
The resolved settings hash is
`5e5d8182d6302458b2f0eeaba1f720a391b1e2d0d108f1ff1fd8fdb5cef51a53`.
Both results are partial. Assume equivalent output, one good A, CAD 20/kg
and unknown labour. The B columns vary only the assumed yield.

| Quantity | A plate and unit | B plate | B per unit if two good | B per unit if one good |
| --- | ---: | ---: | ---: | ---: |
| Declared seconds | 1,130 | 2,132 | 1,066 | 2,132 |
| Declared grams | 6.07 | 11.62 | 5.81 | 11.62 |
| Explicit advance, mm | 1,870.39418 | 3,714.70519 | 1,857.352595 | 3,714.70519 |
| Estimated cost, CAD | 0.112471 | 0.223373 | 0.111686 | 0.223373 |

At full assumed yield the unit cost difference is about −CAD 0.000784.
One rejected B changes it to about +CAD 0.110902. Differences use the
unrounded values. The role evidence cannot establish a tower delta for
this pair. Shared work, spacing, finishing time and correlated failure
risk can matter more than the small estimated material difference.

## Reproduce the studies

Follow [setup](setup.md) for the pinned toolchain, browser, installed
native profiles and local Vortex generation. From the repository root,
with `PAIR` pointing to the private sealed badge directory, run

```sh
tools/check
node --test workbench/test/scenarios.test.mjs tests/scenarios.tear.test.mjs
node workbench/verify-scenarios.mjs --badge "$PAIR" --native
```

Run `--badge "$PAIR"` or `--native` individually when only one data set
is available. The first checks the sealed manifest, matching recorded
profile hashes, both effective settings files and both raw exports. It
verifies the original priced receipt digest and follows B L8644 through
Chromium. The second makes two fresh isolated adapter calls and compares
the accepted paired receipt at three yields. It prints the new G-code
hashes. Timestamps can change the bytes. A different result needs review.
The checks do not keep generated jobs or refresh the sealed reference.

For another pair use the native JSON interface directly. The following
example describes an existing pair of batch exports.

```sh
build/kessho --scenario batch:assumed:reviewed \
  --batch-a '1:1:?:copies' --batch-b '2:2:?:copies' \
  --process-details --price 0:CAD:20 --price 1:CAD:20 -- "$A" "$B"
```

`--scenario FACTOR:OUTPUT:CONTROLS` requires both `--batch-a` and
`--batch-b`. Each side takes `COPIES:GOOD:MINUTES:SETTING`. Copies range
from 1 to 10,000. Good ranges from zero to copies. Minutes range from zero
to 100,000. Use whole numbers or `?` for an unknown good count or time.
`OUTPUT` accepts `unknown`, `assumed`, `appearance`, `function` or `both`.
`CONTROLS` accepts `unknown`, `reviewed` or `mixed`.

| Factor | Allowed settings |
| --- | --- |
| `batch` | `copies` on both sides |
| `pose` | `flat`, `edge`, `inverted`, `other` |
| `split` | `whole`, `split` |
| `layout` | `separate`, `mixed`, `inset` |
| `flush` | `dedicated` (infill and support reuse off), `infill`, `support`, `both` |

Use `--compatible-flush` only with `flush` after reviewing compatibility.
The [standard exit codes](../engine/README.md) still apply. Partial
evidence returns 1. The projection accepts `--pair-stdin BYTES_A` or two
inputs and uses its own JSON output. Keep `--insights`, `--colour-details`
and `--text` for separate reads.

The native projection includes source digests, selected profiles, process
detail mode, tower policy, requested and applicable rates, line anchors,
the plan, limits and both scopes of each metric. **Tool changes** links
to the first logical change. **Requested length** links to the first change
that carries an explicit length, which can occur later. If no change carries
a length, there is no request link. Initial loads are separate.

The saved Studio wrapper
`kessho.scenario-review/1` also binds the original receipt SHA-256 and any
linked transfer identities. It omits raw G-code, file paths and private
preset names. Each save uses a new exclusive mode-0600 file. A later
comparison can reuse the recorded evidence and assumptions while keeping
missing quantities, changed output and unpriced work visible. There is
no automatic ranking or claim of physical savings.
