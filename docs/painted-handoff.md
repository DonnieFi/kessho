# Review two colours on a CC2

For a build-only 3MF with two solid-colour volumes, the optional ElegooSlicer
1.5.3.5 adapter can preserve their relative placement and assign two logical
PLA channels. The standard geometry workflow still makes one unpainted mesh.

1. Start [Studio with local slicers](setup.md). Choose **Open model** and
   inspect the [3MF conversion](model-import.md). **Use geometry only** prepares
   the initial mesh. Its original file and inspection scene stay available.
2. Select **Centauri Carbon 2** and **ElegooSlicer**. Set the pose, layer
   height, infill and supports. Save the current plan in **Local projects**.
3. Choose **Review two colours**. Check placement, process settings, each
   original colour and the logical assignments. Use **Swap assignments** to
   exchange them. Confirm with **Slice two colours** or cancel. A changed
   source, revision or pose needs a fresh review.
4. Inspect both toolpaths. In **Prepare**, review assignments beside the
   corresponding recent slice. Save a revision to keep the sliced project,
   native receipt and toolpath. Restoring this row from a saved project
   inspects the archived bytes. It cannot export them as a new live slice.

## What crosses the boundary

The importer converts source coordinates to millimetres. Each volume needs
one distinct opaque display colour at every triangle corner. Both parts
move together. This route accepts up to 25,000 triangles total and 80 mm
per placed axis. Gradients, mixed faces, missing properties, additional
import warnings, embedded settings and toolpaths block this transfer.
The reviewed adapter centres one copy at 128, 128 mm with the base at zero
and requests a tower at 178, 185 mm. Verify the sliced project before use.

The source names, metadata, material properties, native presets and original
placement do not move to the new project. The reviewed pose and pinned PLA
profiles replace them. The receipt identifies the machine, process and both
filament inputs. The adapter compares the newly embedded G-code and resolved
settings, matches the assembly and build transforms, and checks every placed
triangle corner within 0.0001 mm per axis. A changed ordering or a slicer
repair can stop the transfer. The regular one-filament preset comparison
is unavailable here. A missing field count means unknown.

Studio displays **T0** and **T1**. The native project uses filament indices
**1** and **2**. A colour describes an intended assignment. It cannot identify
a physical spool, a loaded tray or a successful print. Nothing is uploaded
or sent to a printer.

## Reproduce the local check

With OpenSCAD and the [verified desktop dependencies](setup.md) installed,
build the current analyzer and generate the project's own badge outside the
checkout. Keep generated files private.

```sh
tools/check
badge=$(mktemp -d)
experiments/cc2/mesh.sh "$badge"
python3 -IB workbench/test/badge-source.py "$badge" > "$badge/Badge.3mf"
node workbench/verify-painted.mjs "$badge"
node workbench/verify-painted-ui.mjs "$badge"
```

The two poses check all 972 corners. With this pinned setup the face-up
example gives 16 layers and one planned change. The rotated example with
exchanged assignments gives 80 layers and 40 planned changes. This experiment
changes two variables. Use separate runs to isolate either effect. The checks
also exercise stale approvals, altered native project members, corrupted
saved files, keyboard confirmation and a fresh window. The results are
slicer predictions. There is no physical attempt in this test.
