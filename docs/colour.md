# Material and purge from a file

**What changes when both colours appear on the same layers?** On the
[reviewed CC2 badge](proof.md), turning the part on edge moves the lettering
onto 40 layers that also contain the base. The plan changes tools once on
each of those layers. Face up, the lettering begins after the base ends.

| Evidence in the two ElegooSlicer exports | A · Face up | B · On edge |
| --- | ---: | ---: |
| Model layers using T0 alone | 1–12 | 1–20 and 61–80 |
| Model layers using T0 and T1 | None | 21–60 |
| Model layers using T1 alone | 13–16 | None |
| T0 → T1 changes and written L | 1 · 214.944 mm | 20 · 4,298.88 mm |
| T1 → T0 changes and written L | No change | 20 · 1,920.772 mm |
| New explicit advance, all roles | 740.70456 mm | 1,572.23143 mm |
| Of which tower | 146.798 mm | 940.1075 mm |
| Cost of new advance at CAD 20/kg | CAD 0.044540 | CAD 0.094541 |
| Loaded spool, measured use, waste and actual cost | Unknown | Unknown |

The controlled experiment establishes the common design and poses. An
arbitrary pair of imports cannot establish those facts by itself. This
feature reads existing exports. Studio still slices a single PLA filament.
There is no printer connection, inventory lookup or multicolour generation.

## Trace a result

1. Import one or two plain G-code files. From **Inspect** or **Compare**,
   open **Purge & cost** beside **Logical tools**. Choose a side to see its
   evidence. Select a layer range to visit its first marker.
2. Under **Purge requests**, follow the first or last change in one direction.
   **Logical events** includes the initial load and repeats with their own
   lengths. A paired confirmation adds no second change. For the badge,
   the first changes are A L8585 and B L8644. The last B change is L30887.
3. Select a strand in Inspect and reopen **Purge & cost**. The selected
   command shows signed E, recovered length and new advance. An available
   object or flush marker opens its source line. Under **Tools and roles**,
   select a tool, then a first term to inspect the corresponding move.
4. **Cost basis** shows the diameter and density lines, price per kg,
   estimated grams and amount per tool. **Analysis settings** can apply
   one illustrative CAD rate to T0 and T1. Use the CLI for independent
   rates. Missing rates and mixed currencies withhold the combined cost.
5. **File declarations** keeps the raw values and their source lines.
   **Export JSON** inside this dialog saves a separate native report with
   material details. **Export report** outside it keeps the original format
   and any Studio transfer manifest. Reanalysis replaces the input identity
   and assumptions used by the dialog.

## How to read the quantities

The two directions have different matrix cells. On the reviewed Centauri
Carbon 2 Combo, ElegooSlicer 1.5.3.5 records 517 mm³ for T0 → T1 and
231 mm³ for T1 → T0 before the multiplier. The multiplier is 1. The actual
written requests are 214.944 mm and 96.0386 mm per change. An initial
200 mm load and same-tool 0 mm repeat are separate. An absent L stays
absent. The [source review](sources.md) explains the conversion and
the limits of the file evidence.

**Never add L to E.** New advance is positive E after paying that tool's
outstanding retractions. Resetting the E coordinate does not clear debt.
Each new term belongs to one role. If a flush marker covers 3 mm of infill,
those 3 mm already belong to the model. A flush-into-support setting alone
cannot show that this happened. A role subtotal can survive an unknown
job total. Under **Tower policy → Unknown** the badge loses its change,
request, advance and cost totals. The 26.8 mm of supported startup terms
and the slicer declarations remain visible.

The mass estimate assumes circular filament at the declared diameter and
density for that tool. See the [formula and price rules](receipt.md#price-scope).
No price or currency is inferred from a profile cost field. A slicer's
declared mass covers a different scope. Differences cannot establish waste.

**P1S AMS history stays unknown.** In the reviewed Bambu Studio 02.09.02.65
Vortex export, L698–708 and L203221–203228 surround conditional AMS actions.
The slicer declares 18.16 g. The analyzer resolves 7,781.05921 mm of positive E
and 1,821.60133 mm of negative magnitude in marked layers. Positive terms can
include primes and recovery. Neither the signed balance nor a colour establishes
a channel, new material or cost. The real P1S example is single-material.
Any wider CANVAS or AMS support requires separate reviewed multi-material files.

## File identities and the optional receipt

Run after the [native setup](../engine/README.md). The reviewed inputs
return status 1 for usable partial evidence.

```sh
build/kessho --colour-details --text --price 0:CAD:20 --price 1:CAD:20 -- "$a" "$b"
build/kessho --colour-details --json --tower unknown -- "$a" "$b"
build/kessho --colour-details --json -- "$p1s"
```

The optional `job.colour` object uses `schema = kessho-colour/1`. It indexes
the original [v1 receipt](receipt.md) by logical tool and one-based line.
The standard accounting rules, comparisons and default bytes are unchanged.
Invalid jobs and profiles outside CC2, P1S and unqualified traces omit it.

- `planned_changes`, `written_change_nm` and `advance_nm` are null when the
  respective total is unknown. The written total covers change L terms only.
  A `directions` row indexes the corresponding `kind = change` selections by
  previous and target tool. `written` counts literal L terms and `written_nm`
  sums them. `requested_nm` needs complete history and an L for every change
  in that direction. `matrix_mm3` preserves the declared decimal text and
  line only for the qualified two-colour CC2 matrix.
- `model_runs` groups consecutive layer IDs with the same set of tools
  advancing model material. `first` and `last` are marker lines.
  `mixed_model_layers` lists each occurrence with multiple model tools.
  Both fields are null for unresolved advance, unknown roles, unlayered
  model terms or missing layers.
- `channels[].tool` joins `tools[].id`, never the position in the tool array.
  The logical number indexes the semicolon-separated colour and material
  vectors from zero. Duplicate colours keep their own tool IDs. Missing
  declarations or ambiguous vectors do not supply a label. A raw
  `filament_map = 1,1` in the badge files cannot identify physical slots.
  `loaded_spool`, `measured_cost` and `measured_waste_g` are null.
- `roles` lists supported positive advances by group. `first` and `last`
  bound contributing moves. `flush_advance_nm` is a subset and
  `first_flush` identifies its first move, or zero when absent. Follow the
  move's `flush_line` to the marker. Use `advances_known` and `debt_known`
  before treating subtotals as complete.
- `notes.settings` keeps selected unconditional configuration values. The
  independent limit is 32 settings of at most 512 bytes and 128 assignments.
  A malformed assignment or overflow sets `gap_line` and withholds all slot
  links. Conditional annotations and executable content cannot assign slots.

### Synthetic assignment convention

The reviewed vendor files contain no verified part-to-slot assignments.
For a file that explicitly records intent, the reader recognizes only the
following Kessho comment convention outside configuration and conditions.
These synthetic annotations are independent of vendor firmware. Keep
original exports unchanged for replay.

```text
; filament_colour = #556677;#556677
; filament_type = PLA;PETG
; KESSHO_COLOUR_V1 PAINT T0 border
; KESSHO_COLOUR_V1 PAINT T1 letters
; KESSHO_COLOUR_V1 SLOT T0 A3
; KESSHO_COLOUR_V1 SLOT T1 A1
```

The kind is `PART`, `PAINT` or `SLOT`, then T0 through T31 and a label
of 1–64 ASCII letters, digits, dots, hyphens or underscores.
`notes.assignments` retains the individual lines. A repeated slot record
for one tool or the same slot assigned to different tools leaves the
affected links unresolved. A recorded assignment cannot select a tool,
change its recovery debt, verify a loaded spool or prove that a particular
triangle received paint.

## Private acceptance replay

```sh
tools/check
node --test workbench/test/colour.test.mjs
node workbench/verify-colour.mjs "$PAIR" "$p1s"
```

The last command requires the [sealed Mark 01 pair](proof.md) and the
reviewed 5,391,526-byte Bambu Studio P1S file with SHA-256
`2279746d481654abb81c7d96c5acbc5e2283cdf59b1108376aa24f189d52c87c`.
It verifies the original receipt hashes, native detail records, unknown
tower case and source jumps in the offline viewer. The exports remain
[private](artifacts.md). The generated Tear cases exercise conservation
independently of this real-file gate.
