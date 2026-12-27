# Check paths and materials

Open **Inspect → Build plate → Check paths**. The report belongs
to the active export. Check its file name, SHA-256 prefix and letter before
reading a finding. Use **All analyzer issues** for other warnings.

1. Choose the CC2 or P1S reference profile or, in Studio, a physical
   [Workshop record](workshop.md). The initial choice follows one
   unambiguous supported printer declaration or import profile. Expand
   **Selected limits** or the printer revision to check the dimensions.
   Workshop records are manual snapshots. Reopen this view to refresh them.
2. Optionally choose one permitted material type. This rule checks all
   declared channels, including potentially unused ones. It makes no
   claim about adhesion, temperature, loaded spools or material safety.
3. Limit path findings to a layer, or select a path in the viewer first
   to review its object marker when the file supplies one. The same layer
   number may be used more than once. Each occurrence has its own line.
   Hardware, material and macro findings remain scoped to the entire file.
4. Follow **Source**, **Feature**, **Layer** or **Object** to open the
   original lines. Expand a group for more occurrences. A repeated object
   marker identifies a section of the file. It cannot establish the source
   CAD part or its owner.

## How to read the result

- **Conflict** means the written path or declaration contradicts the
  selected rule. A linear centreline can cross an exclusion even with both
  endpoints clear. Touching the rectangle counts. A path endpoint exactly
  on the outer build limit counts as inside.
- **Review** marks a question to check in the original slicer. Bridge,
  overhang and support labels are indicators. The full circle bounding an
  arc can extend beyond the commanded turn. A conditional branch may never
  execute. These checks cannot predict strength or print failure.
- **Unknown** marks missing coordinates, ambiguous material declarations
  or machine routines whose effects the analyzer cannot model. No named
  routine is executed.

The check uses Blood's marked XYZ moves with positive advance. P1S files
with unresolved recovery use marked positive E instead. Exclusions use
the same reference geometry as [Orientations](orientations.md) or the
selected physical record in millimetres from zero. No check covers travel,
line width, clearance for a tool, machine coordinates outside the recorded
frame or motion hidden inside firmware. A view without conflicts is limited
to those tests and the selected scope. It grants no permission to print.
