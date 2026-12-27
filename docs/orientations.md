# Review a build orientation

1. Open a model in **Prepare**. Select **Orientations** beside the camera controls. Orbit, Top and Fit only change the camera.
2. The first row is the current pose. Select a different face to compare it with that row. The study holds the source bytes, scale, selected printer, slicer, nozzle and process choices fixed. It considers the six axis-aligned directions and keeps a distinct current rotation.
3. Check the model height, bed contact and downward surface indicator. Expand **What the areas mean** before interpreting a large difference. A shape with no coplanar base needs a first-layer review.
4. In the top view, dashed lines show the original XY bounds and the solid rectangle shows the proposed bounds. Red marks the profile exclusion. Move the footprint using **X mm** and **Y mm** to check placement limits. This is a layout study. The reviewed slicers centre one object. Return both offsets to zero with **Centre** before choosing **Use orientation**.
5. The plate now reflects the selected rotation. **Undo** and **Redo** include the actual pose change. **Cancel** leaves the plate alone. [Save two branches](projects.md#try-two-orientations) to compare the original and the proposed plan. Reopen either branch to restore that exact revision. Slice both separately to get estimates. A changed rotation rules out the same-pose path overlay.

## Reading the measurements

Contact sums the areas of triangles with all three corners near the bed. The tolerance is the larger of 0.00001 mm and one millionth of the model height. Downward sums the XY projected areas of elevated triangles whose outward normals are within 45° of vertical down. Overlaps count separately, including faces at interfaces. This is a screening measure. It cannot account for bridging, internal cavities, support strategies or support volume. Open or duplicated edges, inconsistent winding, nonpositive shell volume and meshes over 50,000 triangles suppress that measure. No mesh is repaired. Exact edge checks cannot detect all self-intersections.

In the generated Vortex 42 side example, rotating by +90° about X gives 9.2 mm height, 1,300.883 mm² of flat contact and zero elevated downward projection by this rule. Rotating by −90° gives the same height with 59.634 mm² of contact and 950.612 mm² of downward projection. These figures do not establish adhesion, strength or a print result.

The model bounds must pass the 215 × 215 × 250 mm preparation envelope and the reviewed 0.4 mm profile checks. A conservative rectangle includes empty space and touching a zone is flagged. The CC2 profile excludes X 246–256, Y 0–20 mm. The P1S profile excludes X 0–18, Y 0–28 mm. Both use a 256 mm square bed. The pinned Ender-3 reference uses X and Y 3–228 mm with exclusion state unknown. Check physical modifications, brims, supports, purge structures and any separate clearances in the slicer. This view has no printer access.
