# Replay an interruption beside the plan

1. Save a [recorded attempt](measurements.md) with at least one clock interval.
   Open the saved revision in **Local projects → Project log**, expand the
   attempt and choose **Replay attempt**. The original receipt and G-code
   must still be available in the local project history.
2. Use **Recorded event**, **Previous event** and **Next event** to review
   entries in order. **Play recorded events** steps every 1.5 seconds and
   stops at an abort. It never advances a nozzle. Time between observations
   has no known position, layer or event unless recorded separately.
3. Choose a **Planned source range** to inspect the original instructions.
   Starting or stepping through events leaves this view unchanged. Arcs
   and unresolved positions are omitted. The plan can extend beyond a
   recorded failure. It provides no evidence that a move actually happened.
4. To keep a note, select the event, enter a short description and add the
   uncertainty of its start offset in whole seconds if known. Leave it blank
   when unknown. To propose an association, explicitly mark a source range
   as a possible match. Changing either selection clears the check.
   A draft stays with its event while you step through this replay.
   **Return to draft** restores the text and uncertainty. Save the note
   or clear both fields before starting a different note. Unsaved drafts
   disappear when you leave the project log.
   Saving creates a revision with current edits. Earlier revisions, including
   the original prediction and recorded intervals, remain unchanged.

## Reading the evidence

Elapsed time, active time and the slicer's declaration describe different
boundaries. Incomplete pauses can leave active time unknown. An interval's
duration uncertainty does not establish the uncertainty of its start.
Rehearsals and owner estimates keep their labels. No measured position,
quality verdict or reason for a failure is inferred.

Source ranges partition the original lines using layer markers in file
order, even when layer IDs repeat. Long programs group successive markers
into at most 1,024 ranges. The XY sketch fits the selected range separately
and samples at most 16,384 straight segments across the program. Each
displayed segment uses its own two resolved endpoints. Counts include
records outside the sample. Source lines are one-based.

Notes attach to the exact attempt, event, project, slice, transfer and
original receipt. Up to 32 one-line notes of 240 characters each can travel
with an attempt. They stay in the unencrypted private library and are omitted
from default observation reports. A report saved with identifying details
and notes can include them. Recheck it before sharing.
