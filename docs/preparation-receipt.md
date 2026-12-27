# Optional receipt after preparation

This [offline harness](../tools/preparation-receipt) demonstrates the [CaliClaw preparation boundary](architecture.md#what-the-alpha-taught-us) inside Kessho. It consumes a caller's snapshot after slicing and returns read-only evidence on stdout. It requires no CaliClaw installation, desktop, model service, account or printer. The alpha remains independent. No request can upload, confirm, dispatch or modify a prepared file.

## Try it

Use Linux, Python 3.11+ and the [native build](setup.md). This example stages the synthetic trace in a new private folder. The reader's exit 1 is expected for partial evidence.

```sh
umask 077
demo=$(mktemp -d)
cp engine/testdata/worked.txt "$demo/plan.gcode"
build/kessho --json -- "$demo/plan.gcode" > "$demo/native.json" || test "$?" = 1
tools/preparation-receipt "$demo" <<'JSON'
{
  "schema": "kessho.preparation/1",
  "current": "r7",
  "prepared": [
    {"revision": "r7", "file": "plan.gcode", "bytes": 304,
     "sha256": "2b127398188eda849e5b64ad7f35ddcfb4d6311e79c156295808bb4800c9b6cc"}
  ],
  "receipt": {
    "revisions": ["r7"], "variant": "cli", "file": "native.json", "bytes": 4595,
    "sha256": "f9afcc81bbd409b4d25ac47e3670fd73b24747dfa6f45b2692db05c353e01d70"
  }
}
JSON
```

- **Attached** returns `status: attached` and exit 0. Inspect `attachment.evidence` for the selected job's state, slicer declarations, source lines, motion gaps and warnings. A zero source line means no unique marker. Unknown values stay null. The worked example retains the warning at line 19.
- **No provider** works with just Python. Omit the entire `receipt` field and the preceding comma. The checked preparation returns `status: no-provider`, exit 0 and a null attachment. The harness neither seeks a receipt nor starts the native reader.
- **Rejected** returns `status: rejected`, exit 2, a reason and a null attachment. Try changing only `receipt.revisions` to `["r6"]`. Missing or changed files, missing requested evidence, duplicate identities, invalid native input and a failed reader also reject the attachment. Preserve the preparation and clear any previous attachment.

## Caller contract

Pass the trusted artifact directory as the sole argument. Send a single UTF-8 snapshot of at most 16 KiB on stdin. The Python interface is `integrations.preparation.review(directory, request_bytes)`. Rejections raise `Rejected`.

1. Supply the current immutable revision ID and one or two ordered preparation records. Use opaque IDs of 1–96 ASCII letters, digits, periods, hyphens or underscores starting with a letter or digit. Assign a new revision on any change to design, settings, slicer, profile or output. Record byte counts and full lowercase SHA-256 digests when preparing the files.
2. If a receipt is available, supply its independently retained identity and originating revision IDs in job order. Use `cli` for unpriced native `--json`, or `studio` for `--json --process-details`, both with automatic profiles and the default tower policy. Keep the original JSON bytes including the final newline. Other variants need separate review.
3. For an A/B receipt include both exact exports and both revisions. The selected ID must occur once. Repeated IDs, equal digests, reused paths and duplicate JSON keys are ambiguous. Use separate one-job reports for byte-identical slices. The result's `job_index` is zero-based. Match `selected` and `attachment.inputs` to the still-current records before displaying or storing the link. Discard it if the selection changed.

Paths must be relative to the trusted directory. Use ordinary files without links or traversal. The [consumer](../integrations/preparation.py) checks file identity, size and SHA-256 before and after replay. Limits are 16 MiB per export and 256 MiB per receipt. It streams the checked exports over stdin to the fixed local reader with a 30-second timeout. Both the length and digest of the fresh native JSON must match the supplied file. Only the reader's compact evidence is decoded. A forged estimate fails even if someone updates the supplied receipt hash.

This check binds a snapshot to exact bytes. It relies on the caller for genuine revision history and on the local build for analysis. A preparation or receipt cannot establish measured results, printability or approval.

Run `node --test tests/preparation.tear.test.mjs` for the offline harness and pinned [Tear property](../tests/preparation.tear.test.mjs). Both are included in `tools/check`.
