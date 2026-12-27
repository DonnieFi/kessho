# Fit a slot to a reference tab

This Studio example changes one dimension of a small coupon. The block is
32 × 20 × 4 mm with a centered, 12 mm long through-slot. Its width runs
along the model X axis. Use a separate reference tab. The example models
total clearance along one axis only. Surface finish, taper, force, warping,
other dimensions and physical outcomes remain unknown.

## Try it without a printer

1. In **Prepare**, select **Fit coupon**, or open **Projects → New fit coupon**.
   Choose a project name and slot width. **Save baseline** keeps the first
   mesh in your private library and opens it on the plate.
2. Choose **Review fit → Enter readings** in the Build plate panel. Keep
   **Synthetic example** selected for a walkthrough. Edits in this mode
   always stay labeled synthetic.
3. Choose **Review change**. Compare the two top views and the signed gaps.
   Dashes show the previous slot edges. The bars share a centered zero.
   A negative gap means overlap along X. **Edit readings** returns to the
   same draft. Close the dialog to discard the draft.
4. **Accept and save revision** creates a new STL and a child revision.
   The previous mesh, paths, attempts and failure log remain in the earlier
   revision. The new mesh keeps the setup and saved preset history and starts
   with no slice or attempt. **View on plate** opens the new geometry.
5. After a restart, reopen the revision in **Projects** and select
   **Review fit** on the Build plate panel.
   Expand **Mesh identities** to compare the two SHA-256 values or open
   the original revision. To test another change, enter fresh readings.

## Record your own sample

Use the exact saved, 100% scale design. Save pending changes first. If you
have a matching completed run, record it in the [project log](projects.md)
with its machine, firmware, nozzle and spools. In **Reading source** select
**My measurements**. This clears all synthetic values. Enter a sample ID,
instrument and measurement location, slot and tab widths, requested total
clearance and uncertainty per reading. Choose the matching physical attempt
when available.

An attempt must match the saved source, plan, target, G-code and original
receipt. An unlinked sample is a manual observation with unknown exact slice
and process conditions. The example never applies it to other designs or
uses it as a printer calibration. Project timestamps record entry time.
Notes stay in the signed, unencrypted local history. The agent summary and
mesh export omit these observations. No device is queried.

### Worked calculation with synthetic readings

| Quantity | Value |
| --- | ---: |
| Original design width | 10.000 mm |
| Sample slot and tab widths | 9.800 and 9.900 mm |
| Derived gap, slot minus tab | −0.100 mm |
| Requested total gap | +0.200 mm |
| Proposed width change, request minus gap | +0.300 mm |
| Revised design width | 10.300 mm |
| Estimated slot if the signed −0.200 mm offset repeats | 10.100 mm |
| Estimated clearance with unchanged tab | +0.200 mm |
| Actual fit after revision | Unknown |

With ±0.020 mm on each reading, the worst-case contribution to the gap
from those two readings is ±0.040 mm. Process variation is additional.
The review flags changes within that bound. Measure another sample to
check the result.

## What the host accepts

The fixed `kessho.fit-slot/1` recipe accepts dimensions in whole
micrometres. The form takes millimetres with at most three decimal places.

| Input | Bound |
| --- | --- |
| Original and revised slot width | 6–16 mm |
| Sample slot | Within 1 mm of the saved design |
| Tab | 4–18 mm |
| Requested total gap | 0–1 mm |
| Per-reading uncertainty | 0.001–0.250 mm |
| Width change | Nonzero, at most 1 mm per revision |
| Sample ID and method | 1–80 characters each |

The host checks the exact parent and previous mesh, recomputes the
proposal and generates 32 triangles in four fixed iterations. Each
binary STL is 1,684 bytes. User and agent inputs cannot supply executable
code, geometry arrays, paths, tessellation counts or CAD commands to the
recipe. The normal [project limits](projects.md#private-storage) apply.
Imported models keep their own workflows. This tool does not modify an
arbitrary STL, STEP or 3MF.

## Why a fixed recipe

The [alpha workflow](architecture.md#what-the-alpha-taught-us) centered on
human review, checked handoff and measured notes. Here the review must
identify one parameter, bind it to the previous design and retain both
meshes across restarts. The following is a design evaluation of the
documented tools. Only the fixed recipe was implemented and exercised.

| Candidate | Suitability for this workflow |
| --- | --- |
| [OpenSCAD](https://openscad.org/about.html) | A reviewed constructive solid geometry template can subtract a slot from a block. Running a general design script would add a compiler, file dependencies and variable rendering costs. A future adapter would need a pinned renderer, closed template inputs and resource isolation. |
| [CadQuery](https://cadquery.readthedocs.io/en/latest/intro.html) · [releases](https://github.com/CadQuery/cadquery/releases) | Python and OpenCascade support richer parametric features and STEP handoff. A trusted helper would have to own every modeling operation, control tessellation and exclude user Python. That cost is more useful for curved or editable solids. |
| [Manifold](https://github.com/elalish/manifold) · [releases](https://github.com/elalish/manifold/releases) | Mesh Booleans and compiled bindings could support a larger catalog of shapes. They would add another kernel and need bounds on intermediate meshes as well as checks after STL serialization. |
| Fixed rectangular mesh | The slot needs four walls, four outer faces and two planar rings. The host can regenerate identical bytes with the existing STL writer, independent of CAD installations. The tradeoff is a single design and parameter. |

## Repeat the checks

From the repository root after [setup](setup.md), run the focused tests.

```sh
tools/check
node --test workbench/test/fit*.test.mjs
```

The pinned Tear property checks 256 generated cases plus boundary examples.
It verifies closed, consistently wound edges, serialized slot width and
signed volume. Browser tests exercise review, cancellation, manual notes,
synthetic clicks, reopening and a restart without WebGL.

With the [local slicers](setup.md#install-the-cc2-and-p1s-slicers) installed,
`node workbench/verify-fit.mjs` runs a separate integration check in a
temporary private folder. The synthetic 10.000 and 10.300 mm designs
produced distinct meshes and toolpaths with ElegooSlicer 1.5.3.5, a CC2
profile, PLA, 0.20 mm layers and 15% infill. Blood read 20 layers on each
and the earlier receipt reopened unchanged. This check involves no printing.
