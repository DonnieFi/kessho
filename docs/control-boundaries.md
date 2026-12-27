# Decision 002 · Keep control separate from Studio

**Accepted for this preview.** Studio ends at local review. A saved revision,
receipt, estimate, reservation or recommendation grants no authority over a
device. The [recording reader](canvas-replay.md) reports past observations.
It cannot establish a live machine state. Analysis works without a printer
or account. This decision carries no approval for a new integration.

## What an operator would have to approve

Each row describes an independently disabled capability. Granting one would
leave every other row disabled. No current path requests these grants.

| Capability | What can go wrong | Conditions for any future design |
| --- | --- | --- |
| Read status | A stale slot report is mistaken for a currently loaded spool. | Identify the physical machine, firmware, session and observation time. Clear old values on loss or reconnect. Keep source and uncertainty visible. |
| View camera | Private activity, locations or personal designs leave the workspace. | Require separate consent and a visible, revocable viewing session. Default to no collection, storage or sharing. Keep images out of receipts and agent views. |
| Upload a file | An edited file or wrong destination replaces a reviewed job. | Bind the exact bytes and destination to a one-time operator decision. Verify the remote identity and stored bytes. Never infer permission to start. |
| Start a job | Another operator changes a tray, profile or job after review. | Require a new local decision after checking the current machine, exact staged artifact and current setup. Reject an expired or repeated decision. |
| Pause or cancel | A stale screen interrupts a different job. Cancellation can destroy work. | Treat them as distinct actions. Identify the current job and operator again, show the consequence explicitly, then require a fresh decision for that action. |
| Queue work | A scheduler silently redirects a job or double-books material. | Treat scheduling as a proposal. Recheck conflicts at execution. Require per-job confirmation for the named machine. Substitution, retry or reassignment invalidates it. |

Firmware updates, flashing, configuration writes and arbitrary command
passthrough remain outside scope. An app dialog cannot replace local machine
procedures or establish that a print is safe.

## Required checks before a future write could be considered

1. **Separate authority.** Use a separately reviewed, disabled-by-default
   component outside the analyzer, viewer, assistants and recording reader.
   Constrain its permissions to the chosen machine and operation. Keep
   secrets out of projects, receipts, logs, prompts and clipboard examples.
   File contents, filenames, comments, model metadata and assistant output
   are data. None may select a destination, grant permission or supply a
   confirmation.
2. **Bind the artifact.** Resolve the selected revision and exact exported
   bytes from trusted storage. Recheck length and SHA-256 against the accepted
   receipt and the intended file type. Bind the model, pose, plate, tool
   mapping, slicer build, effective profile and preset digests. A matching
   filename, regenerated export, preview image or edited receipt is
   insufficient. A digest establishes identity only.
3. **Reconcile live state.** Obtain a fresh, independently authenticated
   observation of the selected physical printer, session, firmware, nozzle,
   plate, calibration, current job and relevant tray or external-spool
   assignments. Compare the currently applicable profile and reservations.
   Reject any unsupported, missing, stale or contradictory required value.
   Offline examples and cached telemetry cannot satisfy this step.
4. **Require a deliberate human decision.** Show a local summary of the
   exact action, machine, revision, artifact identity, important differences
   and consequences. The operator must explicitly choose that one action.
   Silence, a timer, a preselected option and an agent reply convey no
   permission. Allow cancellation without a side effect.
5. **Recheck immediately.** Revalidate the bound identities, session,
   authority and relevant state at the point of use. Expire the decision
   after any change, timeout, disconnect, restart or revocation. A queued
   decision cannot survive a changed environment. Fail closed on races.
6. **Resolve uncertainty.** Record minimal local evidence of the decision
   and outcome without secrets or raw payloads. If acknowledgement is lost,
   show the outcome as unknown. Reconcile with the operator before any new
   proposal. Never automatically repeat an action or infer success.

## Review before changing this decision

A future proposal needs explicit scope, privacy and deployment review,
documented supported models and firmware, and independent tests for stale
state, conflicting operators, duplicate requests, substitution, lost replies
and revocation. A separate authorization is required for any device work.
The current preview adds no endpoints, credentials, control routines,
camera access, queue service or hardware test.
