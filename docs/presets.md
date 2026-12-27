# Preset history

Open a model in **Prepare** with the [local Studio slicers](setup.md)
installed. Choose **Preset history** under **Print setup**. The CC2 and
P1S have independent settings for each slicer. The single Ender-3 INI
remains part of its existing PrusaSlicer workflow.

## Compare and restore

1. Choose **Take snapshot**. Studio records the printer, slicer version,
   machine, process and filament profiles, plus the plate's overrides.
   Before slicing, this records a request. For a matching slice, it also
   keeps the three exact JSON inputs and the slicer's resolved settings.
2. Change the layer height or infill, take another snapshot, then choose
   **Earlier preset** and **Selected preset**. The table shows the earlier
   choices, the selected profile's base values and its final choices. A
   second table counts additions, removals and changes by profile. Counts
   include private fields. Unknown names and values stay hidden.
3. Choose **Revert to preset** and check the destination before confirming.
   Studio appends a revision using the selected native profiles and choices.
   It leaves the pose, original files and earlier revisions intact. Select
   **Undo** to return to the previous plate or restore a result in **Recent
   slices** to inspect its exact setup.
4. Save the [project](projects.md) before closing Studio or replacing the
   model. Preset revisions follow that project's branches. Opening a saved
   project checks the private assets without launching a slicer. You can
   review history without the installed engines. Activating a revision needs
   the matching installed version and stock profile.

## Switch printers or slicers

Try setting CC2 to 0.15 mm layers and 30% infill. Choose **Bambu Lab P1S**
in **Printer**. In **Review preset transfer**, select only **Layer height**.
For a fresh destination the result is 0.15 mm, 15% infill and supports off.
Choose **Confirm transfer**. Switching back previews the CC2's last settings.
**Cancel**, Escape or closing the preview leaves the target, plan, revision
and slice selection unchanged. Changing the primary slicer also opens this
review. To copy individual preferences from a snapshot into the current
setup, select that snapshot and choose **Review transfer**.

| Status | Effect |
| --- | --- |
| Unchanged | Both sides already agree. |
| Compatible | Only checked choices replace destination values. |
| Replaced | The destination supplies its own machine or slicer. |
| Unsupported | Hardware limits, temperatures, speeds, scripts and incompatible options stay with their own profile. |
| Unknown | Studio keeps the original privately and never transfers this field. |

Only layer height (0.15, 0.20 or 0.25 mm), infill (10, 15, 20 or 30%) and
supports (off or on) are eligible. Studio records unsaved source choices
when switching and appends the confirmed target settings. An earlier slice
does not count as a match for the new preset revision, even at identical
settings. Earlier results remain available within the normal project
history limits. Confirming a transfer or revert never starts a slice.

## Archive a native profile

In **Preset history → Archive native JSON profiles**, select the machine,
process and filament JSON files together with any parent or included
templates. Supply one leaf per type, with a unique name within that type.
Each file must declare its type and name. Studio resolves references only
among the supplied files. The archive accepts 3–64 files up to 1 MiB total.
It retains the original bytes, including unfamiliar fields and formatting.

Parent values load first, included templates next and local settings last.
[OrcaSlicer's profile guide](https://github.com/OrcaSlicer/OrcaSlicer/wiki/how_to_create_profiles)
explains the separate roles of inheritance and printer compatibility. Studio
checks the printer model, 0.4 mm nozzle, 1.75 mm PLA and both compatible
printer lists. A missing parent or incompatible setup blocks transfer.
An ambiguous or cyclic family is rejected. **Restore private archive**
appends an exact copy. It cannot modify the plate or installation. Only
explicitly selected reviewed preferences can enter a plan. Imported native
JSON, scripts, hooks and startup or shutdown templates never run.

**Export preferences** asks for confirmation and saves a small JSON file
containing only the registered target, slicer version and three reviewed
choices. The original profile files, names, unknown settings and hooks stay
out of this export. Keep backups of the complete private project directory
and key. The history is unencrypted. A project revision can hold up to 64
preset snapshots with 32 MiB of encoded snapshot data in total.

New installations preserve the native leaves, parents and included files
with the stock profile. Older installations have the resolved profiles and
ancestor fingerprints. Studio reports unknown inheritance counts when the
originals are unavailable.

## Check setting precedence

[Bambu's CLI guide](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)
puts command-line settings first, loaded profiles second and embedded 3MF
settings third. The opt-in test generates a box and a fresh project with
the pinned Bambu Studio 02.09.02.65. With all three sources, the G-code
header, exported settings and resulting 3MF agreed on **0.25 mm** from
the command line. Without that override, the loaded profile won at **0.20
mm**. With both removed, the 3MF supplied **0.15 mm**. This check covers
one field on that build. Studio never loads a user project into this test.

```sh
node --test tests/presets.tear.test.mjs workbench/test/presets.test.mjs
KESSHO_TEST_SLICERS=1 node --test --test-name-pattern='pinned Bambu|preset history' workbench/test/external.test.mjs
```
