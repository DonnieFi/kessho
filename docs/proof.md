# Kessho 結晶 · one badge, two orientations

**An offline comparison, not a print recommendation.** Turning the same raised
letters onto their edge placed both colours on 40 consecutive layers. The
face-up plan changes once. The on-edge plan adds 39 logical changes and
831.52687 mm of explicit filament advance. Of that difference, **793.30950 mm
is in the prime tower**. This is not the mass of discarded plastic.

## Read the result

[Mark 01](../experiments/cc2) · 44 × 16 × 3.2 mm, one assembly, identical two
PLA definitions, colours and tool assignment. ElegooSlicer 1.5.3.5, Centauri
Carbon 2 Combo with CANVAS, stock 0.4 mm, 0.20 mm Standard, tower on, supports
off. Only the rigid pose differs. Each project contains the same command
bytes as its plain export. The matching settings digest comes from the
[controlled generation record](../experiments/cc2/README.md), not a guess
from filenames or matching headers.

| Quantity and evidence | A · Face up | B · On edge | B − A |
| --- | ---: | ---: | ---: |
| Layer markers | 16 | 80 | +64 |
| Logical changes, derived | 1 | 40 | +39 |
| Advance attributed to part, mm | 567.10656 | 605.32393 | +38.21737 |
| Advance attributed to tower, mm | 146.79800 | 940.10750 | +793.30950 |
| Other explicit advance, mm | 26.80000 | 26.80000 | 0 |
| **Total explicit advance, mm** | **740.70456** | **1,572.23143** | **+831.52687** |
| Initial load request, mm | 200 | 200 | 0 |
| Change requests, mm | 214.944 | 6,219.652 | +6,004.708 |
| Slicer-declared time | 8m 51s | 1h 22m 32s | +1h 13m 41s |
| Slicer-declared mass, g | 3.32 | 23.87 | +20.55 |
| Estimated mass of explicit advance, g | 2.227004 | 4.727075 | +2.500071 |
| Estimated cost of explicit advance, CAD | 0.044540 | 0.094541 | +0.050001 |
| Measured time, consumption, waste, cost, quality | Unknown | Unknown | Unknown |

The mass model uses circular 1.75 mm filament at 1.25 g/cm³ on both channels;
the price example assumes **CAD 20/kg** for both. It prices only new explicit
advance after retraction recovery. No price is supplied by default. The
written L parameters are requests, not sensor readings or additional E.
No support advance was identified. This does not show that an unsupported
on-edge print is stable, adheres, or even completes.

The slicer preview allocates model / flushed / tower lengths of 0.59 / 0.37 /
0.14 m (A) and 0.63 / 6.38 / 0.94 m (B), rounded. Its total masses agree with
the footer. Its displayed per-filament lengths (A 0.75 / 0.36 m, B 3.04 /
4.90 m) differ from the footer (A 871.69 / 231.47 mm, B 3224.54 / 4714.86 mm).
Per-tool explicit E in the native ledger is different again: A 677.69272 /
63.01184 mm, B 1154.25448 / 417.97695 mm. **Do not reconcile by addition,
averaging or invention.** The precise allocation difference is unresolved.
The files cannot establish what firmware consumed.

## Follow one difference

1. [Launch locally](../README.md#run-locally). **Add export A** from
   `A/out/plate_1.gcode` and **Add export B** from `B/out/plate_1.gcode`.
   Use the SHA-256 identities, not the identical basenames. Under **Analysis
   settings**, optionally label them Face up and On edge and enter 20 CAD/kg.
2. **Compare → Trace first linked change**. Check A L8585–8586 (layer 13,
   Z 2.6 mm) against B L8644–8645 (layer 21, Z 4.2 mm). The tower spans are
   A L8549–8908 and B L8612–8968. The highlighted paths at L8603 and L8662
   follow those transitions. They are not invented coordinates for a swap.
3. **Open in Inspect**. Press **E** for selection events or **S** for source.
   Both jobs start with a load and confirmation at L43–44. The same-tool
   zero-length repeat at A L76–77 or B L75–76 is not another load or change.
   On edge, the alternating run ends with T0 at B L30887–30888 on layer 60.
   Compare links matching logical events only, not layer numbers or geometry.
4. **Export report** saves unmodified native JSON. Then change the tower
   interpretation to **Unknown** and reanalyze. Check that change, requested
   length, advance and cost differences become unknown. The footer declarations
   do not disappear. The two analyses have different receipts.

| Layer range | Earlier layers | Letters begin | Later layers |
| --- | --- | --- | --- |
| A · 16 layers | 1–12 · base | 13 · T0 → T1 | 14–16 · lettering |
| B · 80 layers | 1–20 · base | 21–60 · 40 alternating changes | 61–80 · base |

## Reproduce and challenge the result

Run from the [workbench checkout](../workbench) root after setup. `PAIR`
denotes a pair generated with the [offline recipe](../experiments/cc2).
First, review and freeze independent expectations for those exact bytes.
Fresh exports can have different timestamps and identities. Do not reuse
an earlier lock or automatically accept a new baseline.

```sh
tools/check && tools/check-workbench
a="$PAIR/A/out/plate_1.gcode"
b="$PAIR/B/out/plate_1.gcode"
build/kessho --text --price 0:CAD:20 --price 1:CAD:20 -- "$a" "$b"
build/kessho --json -- "$a" "$b" > "$NEW_PRIVATE_JSON"
```

Both CLI invocations return **1** for these jobs. This is intentional:
`profile-include` models WIPE_TOWER only under the reviewed declarations.
Homing, machine routines, missing positions, a final unsupported arc, incomplete
motion time and hidden channel effects remain flagged. There are 16 diagnostics
per job. [Command and unit rules](receipt.md) · [upstream audit](sources.md).

For one repeatable local acceptance run, see [the full gate](verification.md#one-command-private-proof).
It includes the regression, mutation, reference, benchmark and UI checks.
It does not run on hosted CI and does not grant distribution permission.

For the sealed internal pair, `ORACLE` holds the private independently reviewed
tables and [replay lock](verification.md#reviewed-replay-not-snapshot-regeneration).
`NEW_CAPTURES` must not already exist.

```sh
python3 -B tests/replay.py --pair "$PAIR" --lock "$ORACLE/replay.lock.json"
node workbench/verify-pair.mjs "$PAIR" "$ORACLE" "$NEW_CAPTURES"
# Negative control: this must reject at A.tower_basis.
python3 -B tests/replay.py --pair "$PAIR" --lock "$ORACLE/replay.lock.json" --tower unknown
```

Before the first native analysis we froze both identities, source annotations,
the slicer preview and a separate decimal high-water calculation per tool.
Blood independently maintains retraction debt. Reconciliation on the exported
browser receipt covered **31,200 E words**, 473 feature spans, 45 selection
pairs, 75 tower blocks, 96 layer markers and 409 layer/tool/feature buckets.
Repeated file and framed stdin results were identical. Reversing the inputs
reversed the numeric deltas. The browser exercise checked seven events, both
linked paths, 20 direct evidence jumps, ten 1600 × 1000 views and the unknown
policy. Full jobs, screenshots, raw measurements and oracle are
[private evidence](artifacts.md), not part of this checkout.

| SHA-256 · reviewed pair | Digest |
| --- | --- |
| A · 303,057 bytes | `9a8415eff967c2cc62ccbcf3b3bc87981b58fdab64a480f9f3e82f55ef3167b4` |
| B · 876,081 bytes | `8bebb31f3156c7980cb251345070fb2203ea892ce971e1d169cf256746bf01b0` |
| JSON · unpriced | `d662edf7846c0356cef3fc05512c5d9feaf86e95341c3576d858c5795fde38e6` |
| JSON · CAD 20/kg, CLI and viewer | `fbad26775a31e8f893a2305a266fac27e49dd32d028e9c21cd9320a2b896c7ef` |
| Text · CAD 20/kg | `6e809236a0ec4efec8dbc830a4fce58feee5e75be55891094926f9065552cdf3` |
