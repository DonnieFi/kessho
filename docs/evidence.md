# Reading a Kessho comparison

**Design contract, not sample measurements.** A receipt should answer four questions: what is being compared, what changed, where is the evidence, and what remains unknown?

## Identity before arithmetic

A design revision identifies the source model, units, transformations and paint. A scenario fixes that revision, part count, orientation, plate arrangement, slicer build, resolved machine/process/material presets, nozzle and overrides. A slice is the exact exported byte stream plus its provenance. An attempt is one physical run with its own machine, firmware, loaded spools and outcomes. Keep them separate.

Record input digests, source licences, analyzer and rule versions, assumptions, price table, currency and units. Distinguish absent metadata from a default. Never assume two files describe the same part from their names. Different models, unverified profiles or multiple changed factors may permit a side-by-side inspection, **not** a causal claim. Normalize batches per plate and per finished unit; do not equate planned copies with good parts.

## Label every quantity

| Evidence | Example | Limit |
|---|---|---|
| Declared | Slicer header duration or a requested flush length | A statement in the input, not a measurement |
| Derived | Ordered, supported tool transitions; extrusion from resolved moves | Valid for the stated interpretation and branch |
| Estimated | Mass from diameter and density, or a model-based ETA | Report assumptions, uncertainty and omissions |
| Measured | A scale reading or timestamp from an identified attempt | State method, units, boundary and uncertainty |
| Unknown | Unresolved macro, missing price or ambiguous tray mapping | Neither zero nor permission to invent a value |

For each metric preserve a stable key, unit, value or explicit unknown, evidence class, input identity, assumptions, warnings and source spans (file plus 1-based lines). A derived total needs links to its terms. Text, JSON and the viewer are projections of **one** result, not separate calculations.

## Keep three ledgers

1. **Requests:** initial loads, tool selections, transition requests and requested flush lengths. Match a paired selection with the same transition. Do not interpret a tool number as a colour or tray without a mapping.
2. **Toolpath:** account for resolved extrusion exactly once by tool and feature. Separate part, support, tower, other and unclassified. Remap extrusion debt on retraction, recovery and coordinate resets without turning a recovery into extra plastic. A flush absorbed by infill is not another quantity to add to that infill.
3. **Observation:** physical consumption, recovered parts, discarded material and measured times are recorded only for a real attempt. Inventory and telemetry can be estimates too. Do not subtract estimates from declarations to manufacture measured waste.

A conditional path has alternatives, not two additive totals. Track unresolved state, report a justified range when possible, otherwise mark affected fields unknown. Keep unaffected evidence. Identify unhandled commands by name and source span, including uncertainty carried into later moves. Never execute embedded scripts or macros. A truncated block or malformed input cannot yield a clean bill of health.

### Retraction at a tool change

If A retracts and B primes, do not pay off A’s outstanding retraction with B’s material. Scope the extrusion origin and recovery state to the supported machine model. Resetting a coordinate is not recovery. If a cut, unload or firmware routine leaves the state uncertain, expose that gap rather than silently resetting it.

### Physical attempts

Link each observation to the exact slice digest, machine, firmware, nozzle, spools and lots. Keep missing identifiers explicitly unknown. Record start and finish events, pause and abort intervals, the scale’s resolution and any tare used. Distinguish planned copies from good parts. Exclude attempts with insufficient provenance from calibration, or label why they are not comparable.

## Time, cost and comparison

Keep slicer duration, independent estimates and actual wall time separate. Name included phases: preparation, heating, calibration, motion, swaps and finish. A motion-only calculation cannot win a whole-job comparison. Feed-rate arithmetic misses how short paths, acceleration and corners affect time. Label it as an idealization unless supported by an independently checked model. Never count a swap allowance twice.

Cost uses explicit per-material prices, compatible units and a currency. Do not sum mixed currencies. A partial sum must say what it omits. Keep unresolved initial and change flush requests beside, not inside, the cost of attributed extrusion. Only price extra consumption if there is evidence it is additional. Show a range only when the bounds are justified. Show absolute changes first; no percentage for a zero, unknown or incomparable baseline. Any ranking must state its objective and assumptions, respect quality constraints and allow “no justified winner”.
