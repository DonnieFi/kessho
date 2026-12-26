# Contributing to Kessho

Start with [setup](docs/setup.md), the [architecture](docs/architecture.md) and [evidence rules](docs/evidence.md). Use a focused branch and explain what failed, what changed and how you tested it. Use GitHub Issues for public reports; no external project tracker is required.

## Before a change lands

1. Keep G-code parsing, material accounting, comparison and uncertainty in the native Blood engine. The UI projects the same events. Never use a second parser to manufacture missing evidence.
2. Add a failing regression case first. Preserve the boundary between slicer declarations, explicit instructions, requests, estimates and actual measurements. Keep file identities and line numbers attached.
3. Stage only intended sources. Run `git diff --cached --check`, `tools/audit-artifacts` and `tools/check` on the final revision of every PR. The last command includes Blood check, tests, seeded properties, lint, builds, finite traces, CLI checks and **@anomaly/tear**. Use the pinned versions in [setup](docs/setup.md). Report the result and any replayable failures.
4. For viewer or adapter changes run `tools/check-workbench`, and the [real preset tests](docs/setup.md#reproduce-the-vortex-demo) where supported. Do not replace a real-input check with a synthetic result. State skipped checks explicitly.
5. Inspect the staged diff for unnecessary code, personal data and licensing issues. Read [artifact boundaries](docs/artifacts.md) and [security guidance](SECURITY.md) before attaching any file.

### Local pre-commit hook

After setup, `tools/pre-commit` can be run directly. For a standard checkout with no existing hooks manager or pre-commit hook, opt in with:

```sh
hook=$(git rev-parse --git-path hooks/pre-commit)
test ! -e "$hook" && test ! -L "$hook" && install -m 755 tools/pre-commit "$hook"
```

If you already use hooks, call the script from your existing workflow instead of overwriting it. It expects no unstaged tracked edits and checks the project-local Tear version before the suite. Set `BLOOD_CC` if needed. Only run trusted changes.

## Scope

No raw jobs, exported vendor profiles, third-party models, hardware operations or unlicensed implementation code. Reference slicers through tested behavior, versioned facts and independently reproducible input. New code and original design contributions must be available under the [MIT licence](LICENSE).
