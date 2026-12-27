# Offline Wasm reader experiment

Use this opt-in build to inspect one or two small G-code exports in a local
Chromium tab. The native CLI and Studio remain the defaults. This page has
no slicer, device access, account, upload, local server or native backend.

## Build and open

Start from the repository root with the [pinned Blood setup](setup.md#build-and-verify),
Python 3.11+, Clang with its wasm32 backend and LLVM `wasm-ld` on PATH.
If the linker has another name or location, set `BLOOD_WASM_LD` to its
absolute executable path. For the installed Linux x86-64 stable Rust
toolchain used in this test, that was
`$HOME/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/lib/rustlib/x86_64-unknown-linux-gnu/bin/gcc-ld/wasm-ld`.
The build itself runs with Blood's downloads and automatic toolchain switching disabled.

```sh
export PATH="$PWD/.local/blood-0.0.23:$PATH"
tools/build-wasm
```

Open **build/kessho-reader.html** directly with Chromium's Open File command.
It embeds the Wasm module and all page and worker sources. Keep both this
file and the standalone `build/kessho-reader.wasm` test artifact local.
Neither belongs in a source release.

Select file A, optionally select B, then choose **Analyze**. The default
tower policy uses profile evidence. All four CLI policies are available.
**Download JSON** saves the original receipt bytes. Review private metadata
before sharing. **Cancel** stops the active worker. Changing a selection
discards its previous result. **Clear** also releases the selected files.

The matching native invocation is
`build/kessho --json --tower profile -- FILE_A [FILE_B]`, with the selected
tower policy. The page uses automatic imports, no price rates and the
default level of process detail. Use the [CLI](../engine/README.md) for
explicit profile choices and additional options. Invalid input within the
limits still produces the native diagnostic receipt. Unknown quantities
stay unknown. These are written plans, without measured usage or duration.

## Isolation and limits

Blood 0.0.23's WASI target cannot link the filesystem calls in this CLI.
[The builder](../tools/build-wasm) lists the unchanged reader modules
it stages under a zero-capability manifest. Scenario and frontier commands,
CLI options, text renderers and tests stay outside that package. When a
shared reader gains a dependency, review its capabilities before adding
it to the list and running `tools/check-wasm`.
It compiles the [byte buffer entry](../experiments/wasm/browser.blood) as
`wasm32-unknown-unknown --emit cdylib`. Both paths use Blood's `interpret`,
`finish_report` and JSON encoder. No Wasm host imports are accepted.

A disposable classic worker reads the original bytes, runs Wasm, decodes
the summary and sends back a small display projection plus an immutable
JSON Blob. Classic workers work from `file://` where Chromium rejected
module workers. The page uses hashed inline resources and permits blob
workers and WebAssembly. Its content policy denies connections, forms and
external resources. No service worker, persistent storage or credentials
are required. Filenames and file data are never treated as code.

| Boundary | Behaviour |
| --- | --- |
| One or two files, 1 MiB each | Check both sizes before reading either file. Oversized input stops the entire attempt, with the affected side identified. No truncated analysis. |
| 32 MiB JSON including final LF | The transport reserves this much output space. Dense traces can exceed it even below the input limit. No partial download is offered. |
| 256 MiB Wasm linear memory | Enforced by the linker on each instance. The page displays the instance size after analysis. Browser, worker, JS heap, decoded JSON and Blob storage are additional. |
| 15-second page timer | Terminate the worker on timeout. Browser throttling can delay the timer. A trap or worker failure also leaves no download. |

Use the native reader for larger inputs within its own limits. The browser
does not automatically retry or transfer files elsewhere.

## Reproduce parity checks

With the project's Node, Anomaly Tear and [Playwright dependencies](setup.md#open-the-workbench)
installed, run the optional gate. Set `KESSHO_CHROMIUM_EXECUTABLE` to the
absolute path of a trusted Chromium executable if needed.

```sh
tools/check-wasm
# Optionally include the two private A/B exports from the CC2 experiment
tools/check-wasm "$PAIR"
```

The gate builds both targets. A seeded Tear property compares complete
JSON bytes across 128 generated cases. It covers resets, signed E, tool
changes, tower policy, BOM, line endings and paired frames. Separate checks
reject imports, excess memory growth and invalid ABI sizes.

[The browser check](../workbench/verify-wasm.mjs) opens the self-contained
file with Chromium's sandbox enabled, offline and with extensions and
service workers disabled. It compares actual downloads byte for byte with
the CLI, including the worked example, all twelve synthetic traces, Cura,
PrusaSlicer, a P1S arc, malformed inputs and the exact size boundary. It
also checks cancellation, recovery, repaint during a dense read, both
oversized-file positions, receipt overflow and unexpected requests.

Verified on Linux x86-64 with Anomaly Blood 0.0.23 (#304e45c1), Clang
23.1.5, LLD 23.1.1, Node 26.13.1, Playwright 1.64.1 and Chromium
159.0.8154.112. The 26 local checks that produce downloads matched
exactly. An additional private CC2 pair (303,057 and 876,081 bytes)
matched all 10,827,115 receipt bytes and used 55.4 MiB of Wasm linear
memory. This comparison supplements the [paired proof](proof.md).
Other browsers, toolchains and larger datasets were outside this check.
