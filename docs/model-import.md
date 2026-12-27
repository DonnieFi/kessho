# Open a design in Studio

Choose **Open model** in **Prepare**, or drop one file. Studio never writes back to the source. Use **Source details** to revisit the imported size, units, part names, colour samples, reader version and file identities.

| Input | What Studio keeps for inspection | Limits and losses |
| --- | --- | --- |
| STL | The original ASCII or binary triangles. Coordinates are assumed to be millimetres. | 8 MiB. No reliable units, material assignment or settings. |
| 3MF | Printable build items, nested and repeated parts, declared units, placements, Core base display colours and Materials colour groups, including per-corner display paint. | 16 MiB. Only the subset below. No vendor profiles, modifiers, toolpaths, material recipes, textures or vendor paint. |
| STEP / STP | A single-file assembly, part names, repeated instances, placements and available part or face colours. Open CASCADE Technology converts the declared length unit to millimetres. | 16 MiB. Requires the optional reader. A tessellated inspection mesh has no parametric history, annotations or CAD editing. |

For 3MF and STEP the review shows the source-space extents before any plate preparation. Choose **Cancel import** to keep the current model, plan and results. **Use geometry only** accepts a single flattened mesh for positioning and ordinary external slicing. This seats the object at Z = 0 and centres it in XY. The viewer retains inspection colours. The posed STL and the standard one-filament adapters discard them. A colour on screen is never a tray assignment. Inspect a sliced 3MF's **model** here. Use its separately exported plain G-code for **Inspect** or **Compare**.

Choose **Projects → Save project** to preserve the original bytes, the millimetre inspection mesh and the scene, including part identity, bounds and corner colours. The mesh header binds it to the original SHA-256. Two designs with identical coordinates and different source bytes remain distinct. Reopening verifies all three assets and needs no installed converter. A transfer companion records the source and scene digests, reader, units, meshing parameters and losses without including the source filename or part names. The original may include sensitive customer metadata. Keep the whole project library and key private.

## Set up the optional readers

On x86-64 Linux, 3MF and STEP require bubblewrap with unprivileged namespaces, util-linux `prlimit` and system Python 3.11–3.14. STL needs none of these readers. For STEP add Python's venv support and run one of the following from the source checkout.

```sh
tools/install-step
# Or install entirely from previously obtained wheels
tools/install-step --from /path/to/wheels
```

[The installer](../tools/install-step) pins the hashes of the x86-64 manylinux 2.28 CPython wheels for [cadquery-ocp-novtk 8.0.1.2.0](https://pypi.org/project/cadquery-ocp-novtk/8.0.1.2.0/) and the matching proxy. It uses no source builds and leaves an existing installation untouched. The installed reader takes about 408 MiB on the tested CPython 3.14 system. Uninstall by moving `.local/step` out of the checkout with Studio closed. Keep the wheel's notices and libraries together. The application never downloads a reader in response to opening a file.

**STEP.** Studio uses the [XDE reader](https://dev.opencascade.org/doc/overview/html/occt_user_guides__step.html) and [surface mesher](https://dev.opencascade.org/doc/overview/html/occt_user_guides__mesh.html). Absolute linear deflection is 0.05 mm and angular deflection is 0.35 rad. These are meshing inputs, not a dimensional accuracy guarantee. Missing, mixed or unrecognized length units, external documents and incomplete meshes stop the import. Check features and clearances against your CAD source. The [CadQuery OCP bindings](https://github.com/CadQuery/OCP) use Apache 2.0. Open CASCADE Technology uses [LGPL 2.1 with its additional exception](https://occt3d.com/dev/doc/overview/html/occt_public_license.html). The wheel retains both texts under its `dist-info/licenses/OpenCASCADE-OCCT` directory and includes separate notices for supporting libraries. The source export contains no wheel, linked runtime or third-party models.

**3MF.** The reader uses Python ZIP and XML support for a narrow [Core](https://github.com/3MFConsortium/spec_core/blob/master/3MF%20Core%20Specification.md), [Production and Materials](https://3mf.io/spec/) subset. It resolves internal part relationships, composes child-to-parent placements, reverses mirrored winding and converts the entire build to millimetres. Supported units are micron, millimeter, centimeter, meter, inch and foot. Names and display colours are descriptive. Opaque RGB is shown for transparent paint. The part list samples up to 16 display colours per instance. Native settings and embedded toolpaths are identified by package entries, never loaded or executed. A sliced container without printable model geometry is rejected.

We evaluated the BSD-2-Clause [lib3mf](https://github.com/3MFConsortium/lib3mf) 2.5.0 binding against the generated examples. It recovered both object definitions, one build item and one colour group or base-material group with zero warnings. It rejected a missing part and an invalid vertex. Its default mode returned a model with a warning for an unknown required extension and a bad component unit, and returned no attachment for our unreferenced sliced payload. Studio needs to reject those first two inputs and disclose the last one. The explicit subset keeps those decisions visible and avoids a second native runtime. We reviewed [the consortium's conformance suite coverage](https://github.com/3MFConsortium/test_suites) separately. This is not a conformance claim. No upstream test models are bundled.

## Limits and verification

The readers receive file bytes on stdin inside an isolated process with no network, home directory, printer or writable host paths. Resource ceilings are 20 CPU seconds, 30 seconds wall time, 1.5 GiB address space, 64 MiB scratch, 256 instances, 32 levels, 4,096 visits and 167,770 finite non-collapsed triangles. Archives are never extracted. The reader permits at most 256 entries and 64 MiB expanded. It rejects ambiguous paths, external relationships, links, encryption, DTDs, entity declarations, unsupported required extensions, non-printing items, unsupported object types and cycles. Damaged, over-budget or unsupported designs leave the previous model in place.

After desktop setup, run `node --test workbench/test/design.test.mjs` and `tools/check`. [Original generated cases](../workbench/test/design-fixtures.py) include a centimetre assembly measuring 20 × 30 × 10 mm, a mirrored variant, and a 30 × 12 × 12 mm STEP assembly with two red feet and a curved blue pin. The CAD test needs the optional reader. The missing-reader test always runs. The browser test covers deliberate acceptance, cancellation, rejected replacement, source review and reopening at 1280 × 720.
