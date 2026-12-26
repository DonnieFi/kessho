# Reading Kessho v1

A report has `schema: kessho/1` and one or two ordered jobs. Legacy
ElegooSlicer CC2 jobs and unqualified traces use `rules: cc2/1`.
OrcaSlicer (including CC2), Bambu Studio, Cura, PrusaSlicer and rejected
inputs select `rules: exports/1` unless either job has a resolved arc.
Those reports require `rules: exports/2` for both sides. Reject unsupported
rules before drawing or comparing paths. Check [per-job profiles](../engine/README.md#import-profiles).
Reject an unfamiliar major schema. Ignore extra fields within v1; a changed
accounting rule requires a new rules ID and reviewed replay. Don't compare
across rules or reuse a path selection if its job digest changed. JSON order
inside arrays matters. Text and the workbench project this same report.

**Identity.** SHA-256 of exact bytes (including comments, BOM if present and
line endings), byte count and physical line count, not an inferred filename,
design or print. Lines are one-based, inclusive. LF terminates a line, CRLF
counts once, a terminal newline does not create a phantom row. An explicit
blank line counts. A source link is (job digest, line); no file paths. A zero
line reference means no source marker or a file-level issue. Raw input is a
separate, user-held artifact. Nothing is measured: `measured_g` and
`measured_s` remain null. Physical attempts require separate evidence.

**Plan events.** The public [Blood types](../engine/receipt.blood) define the
wire fields. Coordinates, E and request lengths use signed integer nanometres
(1 mm = 1,000,000 nm); feed is nm/min. Positions, feed and tool start unknown;
CC2 default modes are absolute XYZ, absolute E, mm. An E origin must be
established for absolute deltas. Movement events preserve source, layer,
nearest condition's opening line, tool, role and object provenance. A null
endpoint is **not** the origin: don't draw across gaps. Bound geometry to
250,000 motion records per file. A further move invalidates that job.
The receipt retains its input identity and fatal line but omits the
truncated move list. A branch references its parent's opening
line, closing line and outcome. Unknown alternatives are not two executed
paths. Zero layer denotes preamble/no layer; Z refers to a marker, not a
travel hop. A selection event links a confirmation back to its request via
`pair`. T0 is a valid logical target, not “unset” or a verified tray.

**Evidence.** Facts record input declarations with their line, key and raw
value, not effects of settings templates. Selection `request_nm` is the
literal L or null, never a measurement. Per-tool positive, retracted,
recovered, advance and remaining debt are derived from explicit E commands
under the printed assumptions. The same terms grouped by (tool, feature)
carry first/last bounds; filter moves by the key for exact contributing lines.
Requests and deposits are separate, including flushing into another role.
A zero counter under a false `*_known` flag is **not** a known zero. Keep the
supported subtotal, show unknown for the full metric and withhold its delta.
`partial` means read the affected fields in issues; `invalid` is not an
analyzable job. Suppressed diagnostics are counted. Estimates must list their
basis and cannot stand in for the declared job time or actual consumption.

## A synthetic receipt by hand

[Trace](../engine/testdata/worked.txt) · [expected receipt projection](../engine/testdata/worked.expected.json).
Never print it. The projection lists selected fields, not a second wire format.

- L5 establishes the origin. L6–7 is one initial load (200 mm requested)
  followed by confirmation, no change. L9–10 sets layer 1 to 0.20 mm.
- L12 advances 1 mm. L13 retracts 0.5; L14 changes the coordinate only.
  L15 repays 0.5 of 0.75, leaving 0.25 new. T0 now totals 1.25 mm.
- L16–18 is explicitly skipped under the reviewed model C predicate.
  T3 does not take effect. Replacing the key with an unknown attribute makes
  the next transition uncertain, not an extra definite swap.
- L19–20 is a single T0→T1 change with a written **zero** request. L20 has
  no L at all. L22 adds 2 mm to T1's prime tower, giving 3.25 mm total
  advance, not 203.25. Neither a price nor wall time nor measured consumption
  can be inferred. This is not a real badge or an estimate of savings.

## P1S curves and commanded E

A resolved G2 or G3 is **one** entry in `moves`. Its optional `arc` field
gives the XY centre offset from `from_nm` as `i_nm` and `j_nm`.
`sweep_rad` is negative for clockwise G2 and positive for counterclockwise
G3, viewed from +Z. Timing uses the start radius times the absolute sweep,
with the modal feed and one stop in the rest model. No chord is timed.

Only the pinned P1S profiles qualify. The reader requires explicit G17,
millimetres, known XYZ, absolute XY with zero offsets, relative E, no
branch frame and exactly X Y I J E in order with positive E. G90.1,
ambiguous numbered or checksummed records and unqualified G90/G91
variants disqualify later curves, even after G17. Rejected planar
arcs retain known G92 offsets. The XY and IJ grid is 1 µm. Both radii
must be at least 2.829 µm and agree within 2.829 µm and 1% of each radius.
Coincident bearings, full circles, helical hops, extra words, start radius
or arc length over 1,024 mm, and unsupported forms leave gaps.

`pieces` is the display subdivision count. Each step spans at most 0.25 rad
and limits nominal circular sagitta to 0.01 mm. Studio interpolates the
accepted radial discrepancy and pins the commanded endpoints. A curve
that would exceed 40,000 display pieces across the job is omitted in full.
Each piece retains the same source ID. Count the E term once.

When supported E commands occur in marked layers, P1S jobs and the
relevant layer occurrences carry `marked_e`. Within the inclusive
`first`–`last` source span, sum resolved `e_nm` on movements with nonzero
layer by sign. `positive_nm` includes `arc_positive_nm` from `arc_count`
curves. `first_arc` cites the first such command (zero if absent).
`negative_magnitude_nm` is the magnitude of negative terms.
Standalone primes and terms with missing geometry qualify. A final
layer can include commands from the end routine. Unresolved
branches and omitted moves do not. Missing subtotals mean no supported
terms. Keep slicer declarations separate. Neither positive E nor the
signed balance establishes fresh filament, recovery, mass, waste or cost.

## CC2 modal subset

Each active row contains a single opcode. Ignored planner, status and fan
rows still have a bounded argument grammar; foreign words and mixed rows
such as `M400 G1 E3` invalidate downstream attribution, not just the wait.
A macro beginning with T is not a tool confirmation. Homing or unsupported
units invalidate motion coverage even if no further moves follow. Skipped
conditions cannot clear an outer feature, and conflicting layer headers
do not stop validation of other declarations.

The coordinate model accepts space/tab separated uppercase G0/G1/G92 words,
including signed decimals of at most six places. Unknowns are not replaced
with zero. G90/G91 controls XYZ, M82/M83 independently records E mode;
relative XYZ forces relative E until G90. No inch support on this dialect.
G92 rebases specified coordinates (all when empty); known XYZ rebase offsets
preserve geometry, and E is local to the selected logical tool. Unknown
absolute origin means the first endpoint can re-establish the next delta but
not its own. A relative word can specify a delta without an origin. A job
does not know the actual firmware's hidden unload/reload effects.

G28 and unsupported G2/G3 break path continuity. E-bearing arcs also break
material certainty. A target event is a requested bed/nozzle setpoint in
millionths of a degree Celsius, not a sensor reading; a wait is not a known
duration. Repeated heater selectors and repeated bed flags are ambiguous;
no target is picked. Modal feed is retained for subsequent supported motion. The model
rejects explicit extrusion steps above 10,000 mm; it cannot sum enough
bounded records to overflow the signed nanometre ledger.

## Branches are not independent additions

Unique **unconditional** declarations for the CC2, its 0.4 printer profile and nozzle, support_mms
and an enabled prime tower select the **tower-inclusive written plan**. This
is an assumption, not a runtime probe. Otherwise WIPE_TOWER is unresolved,
unless the caller explicitly requests a scenario. Every included path keeps a
branch/feature source. For the frozen CC2 firmware source, MACHINE_MODEL B=C
is true and a different single uppercase ASCII letter is false. Other predicates are unknown.
Track nesting structurally, not as a claim about the device's skip flag.

No branch can supply its own profile evidence, even when explicitly included.
Only unconditional positive layer IDs choose the explicit-marker convention.
Layer zero is a preamble. A malformed ID stops attribution to the previous
layer; subsequent advances remain unlayered until a sound marker. Layer
zero and superseded layer changes consume their own pending height, and
conflicting heights leave Z unknown. Numbered layers take precedence over
pre-change retracts and wipes. Positive E between a change and its missing
or late number is still accounted for but not binned on the previous layer.

Only comment rows belong in configuration blocks. A bare command in such a
block is reported at its own line and is neither interpreted as an ordinary
move nor assumed harmless: dependent state and deltas become uncertain.
An unresolved branch can also end a feature or layer attribution without
establishing a new one. Ordinary comments do not clear either. A possible
switch to inches or an opaque command requires an explicit G21 before further
motion is interpreted as mm. A possible heater, dwell or fan setting alone
cannot invalidate an independent material count.

An unknown branch contributes no speculative terms. A possibly overwritten
mode becomes unknown; a possible selection invalidates transition certainty;
possible E movement invalidates recovery. Subsequent anchors can establish a
new local frame but not restore missing history. Completely opaque macros
affect all these domains. A non-E arc loses geometry, not the E ledger.
Unmatched, malformed, unclosed or over-depth conditions cannot yield a clean
result. Limits: 16 nested, 4096 each of branches/layers/targets/selections,
128 recognized declarations up to 512 bytes and 128 retained diagnostics.

## Explicit material

For each identified logical tool, a negative E delta adds to retraction debt.
A positive one pays that tool's debt first. Only the remainder advances. The
cursor, debt and advances are separate. Absolute origin reset is never payment.
The invariants on a known channel are positive = recovered + advance and
retracted = recovered + remaining debt. A channel with unknown recovery keeps
raw supported deltas, flags its debt unknown and omits unsafe advances.
A firmware routine can change the physical result; this is **not** a mass sensor.

Every fresh term is in exactly one role bucket, also grouped as part, support,
tower, other or unclassified. A flush marker on infill is an annotation, not
an additional length. Literal M6211 L requests stay separate even when a tower
is present. Matching confirmations link in both directions; a subsequent
different T is a separate change unless it contradicts a pending request.
Conflicts make counts uncertain. Repeated requests retain their literal length
apart from startup and change lengths. Tool colours and trays never drive state.

## Timing (estimate, not wall time)

Read `declared_s` and the original first-layer/normal-mode facts separately.
Never add startup, tool or motion allowances to the slicer's estimate.
`timing` handles resolved XYZ straight segments only. Distance d in mm,
modal speed v = F/60 mm/s; the idealized feed contribution is d/v.
The second sensitivity calculation assumes a fixed a = 1000 mm/s² and a
**full stop at every vertex**, including collinear junctions. For d ≤ v²/a
use 2√(d/a); otherwise d/v + v/a. Neither value brackets physical performance.
Example: 3–4–5 mm at F600 gives 0.5 s and 0.51 s. Two perpendicular 0.1 mm
segments at F6000 give 0.002 s and 0.040 s, not one blended segment.

Counts of unresolved XYZ, E-only moves and thermal waits are explicit. G4
S seconds or P milliseconds are reported separately as requested dwell.
Do not sum these contributions into a whole-job ranking. No lookahead, curves,
calibration, heating, cooling, channel swaps, pauses, acceleration overrides,
jerk, limits or finish routines are simulated. Start and end commands count
only to the extent they contain resolved literal XYZ moves.

## Price scope

Repeat `--price 0:CAD:20 --price 1:CAD:20` to explicitly model that example
currency and price per kg for the two logical tools. These are assumptions,
not a currency inferred from `filament_cost`, a purchase record or a spool
mapping. Amounts are non-negative with up to six decimals; zero is valid.
Use one three-letter uppercase currency per price, once per tool. Each
priced tool records its rate, diameter and density with their original
declaration lines. Index those vectors by logical tool, never extrapolate
from T0. A missing, contradictory or nonpositive factor makes a nonzero
term unpriced. Retain separate terms but no grand total for mixed currencies,
unknown advances or unpriced active material.

Estimated grams = advance mm × π × (diameter mm / 2)² × density g/cm³ ÷ 1000.
Price = grams × rate / 1000. Use float64 with no intermediate monetary rounding;
round only for display. These numbers apply only to explicit advance, including
attributed tower and startup paths. Do **not** add L, subtract slicer cost,
invent measured waste, or treat a subtotal as an all-in bill. An identified
zero advance estimates zero mass even when density is absent.

## Two-job report

Studio enables `--process-details` to collect extra source-linked process
facts in delimited configuration sections. The native comparison keeps
vendor keys separate and compares their literal values. A duplicate
field or a declaration found on just one side goes into `missing`.
P1S reports can include `model_time` alongside `normal_time` on the same
source line. Only the total contributes to `declared_s`. Positive E with
unknown recovery can have a signed `e_nm` and a null `advance_nm`. Those
commands remain ineligible for derived material and price comparisons.

All deltas are **B minus A**, in the same units as their job fields. No
percentage, ranking or assumption that files represent the same part. Compare
`different` and `missing` keys, not just the displayed printer name. Matching
selected declarations (ignoring only a generator timestamp in its version)
are not proof of matching models or settings: verify an external project
manifest. A price difference requires complete explicit-advance terms in a
common currency. Profile changes are descriptive, not evidence of causation.
`links` associate source lines only for compatible observations of the same
logical selection ordinal, previous tool and target. They never equate two
layers or align geometry. Conditional ambiguity suppresses dependent
differences and links; unaffected declarations remain available.

### Native layer ledger (additive v1 fields)

Each marker occurrence carries its own supported `advance_nm` and per-tool,
per-role `buckets` with one-based first/last contributing lines. A repeated
label retains separate spans and a diagnostic. Use marker order and source
bounds, not the printed layer ID as an array index. Preamble and explicit
layer zero terms go to `unlayered_nm`. These plus all layer subtotals equal
the job's supported advances. They obey the same `advances_known` qualification;
neither a travel path nor the chart measures material consumption.
