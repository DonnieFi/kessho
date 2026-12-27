# Set up Kessho

Run commands from the repository root as a **regular user**. Use a fresh checkout. Installation downloads tools and dependencies. The native reader and workbench then run locally. No printer setup, cloud account or GPU compute service is required.

## Linux prerequisites

- Linux x86-64-v3, glibc 2.27+, Git, Bash, curl, tar, GNU coreutils, a C toolchain, Clang 16+, Python 3.11+, Node.js 24.4+ and npm. Tested with Debian 13, Clang 19 and Node.js 26.
- For the viewer: Google Chrome stable or a compatible Chromium build, a working browser sandbox, a graphical session and preferably WebGL 2. DejaVu Sans Mono and Noto Sans CJK JP are recommended. A keyboard-accessible path list is available if WebGL is unavailable.
- Local project saves require `/usr/bin/flock` from util-linux. Slicing also requires Bubblewrap and permission to create unprivileged user namespaces. For CC2 and P1S use the [optional engines](#install-the-cc2-and-p1s-slicers). For Ender-3 use the tested **Debian 13** build of PrusaSlicer 2.9.2.
- A Debian example for the system prerequisites, after reviewing the packages: `sudo apt install git build-essential clang curl ca-certificates python3 python3-venv fonts-dejavu-core fonts-noto-cjk`. Install a sufficiently new [Node.js](https://nodejs.org/) and [Chrome](https://www.google.com/chrome/) separately.

The default Playwright channel is Google Chrome. To use a trusted local
Chromium installation instead, set its absolute executable path in the
same shell before setup, testing or launch. For example, on Arch Linux
with Chromium installed in `/usr/lib/chromium`, run
`export KESSHO_CHROMIUM_EXECUTABLE=/usr/lib/chromium/chromium`.
The browser sandbox remains enabled. Use the actual browser executable
and avoid wrappers that add profile, extension or sandbox flags.

## Build and verify

```sh
tools/install-blood
export PATH="$PWD/.local/blood-0.0.23:$PATH"
blood version
npm install --ignore-scripts --no-save --no-audit --no-fund @anomaly/tear@0.4.0
tools/check
build/kessho --help
```

The installer checks the pinned Blood 0.0.23 release manifest and archive before extraction. It will not replace an existing installation. For later shells repeat just the PATH export. If your compiler is versioned, set `BLOOD_CC` to its absolute path, for example `export BLOOD_CC=/usr/bin/clang-19`. The [compiler notes](preflight.md) describe the Linux target.

`tools/check` runs the native build, seeded properties, finite-state checks, hostile-input checks and the [Anomaly Tear](https://www.npmjs.com/package/@anomaly/tear) properties listed in [generated invariants](verification.md#generated-invariants). Run it on every PR. To repeat just the properties after a build, use `node --test tests/*.tear.test.mjs`. These tests need no browser.

For one synthetic example run `build/kessho --text engine/testdata/worked.txt`. It intentionally returns exit code **1** for partial evidence. See [CLI exit semantics](../engine/README.md).

## Open the workbench

```sh
tools/install-workbench
tools/check-workbench
node workbench/host.mjs --studio
```

Close the window to quit. Open a single [STL, 3MF or STEP model](model-import.md) or import plain G-code. 3MF and STEP need Python, bubblewrap and prlimit. For STEP, run `tools/install-step` once. For inspection without preparation, omit `--studio`. The viewer uses a local Chrome window, not a web server. Use `--output /absolute/path/to/a/private/directory` to change the default export folder from `~/Downloads/Kessho`.

## Install the CC2 and P1S slicers

Use a regular Linux x86-64 account. The adapter expects `/usr/bin/python3` (3.11+), `/usr/bin/bwrap` and `/usr/bin/prlimit`. Allow space for about 519 MiB of installed engines and temporary extraction. The installer downloads three official AppImages and the matching Orca profile sources. It checks SHA-256 before extraction, resolves stock inheritance and checks all four resulting profile bundles. Everything stays under the ignored `.local/` directory.

```sh
tools/install-slicers --download
tools/install-slicers --check
KESSHO_TEST_SLICERS=1 node --test workbench/test/external.test.mjs
tools/studio
```

Run the download step once. For an offline installation use `tools/install-slicers --from /path/to/assets` with `elegoo.AppImage`, `bambu.AppImage`, `orca.AppImage` and an `orca-profiles/` directory laid out as in [the checksum list](../tools/orca-profiles.sha256). Existing installations are never replaced.

`tools/studio` runs `node workbench/host.mjs --studio --slicers` and enables the Vortex button if the example is present. On Arch Linux it detects the system Chromium binary when no override is set. Add `--preset .local/ender3.ini` for the independently configured Ender-3 adapter. See [the cross-slicer comparison](slicer-comparison.md) for controls and limits.

## Reproduce the Vortex demo

This is an optional reference exercise, not a printer-ready job. On Debian 13 the tested package was `prusa-slicer 2.9.2+dfsg-1`. Check availability with `apt-cache policy prusa-slicer`. The adapter expects `/usr/bin/prusa-slicer`, `/usr/bin/bwrap` and `/usr/bin/prlimit`.

```sh
sudo apt install prusa-slicer bubblewrap util-linux python3-venv
tools/ender3-preset
python3 -m venv .venv
.venv/bin/python -m pip install numpy==2.2.4 manifold3d==3.5.4
.venv/bin/python examples/vortex42.py
node workbench/host.mjs --studio --vortex --preset .local/ender3.ini
```

- [The preset helper](../tools/ender3-preset) resolves the three inherited sections from the locally installed `/usr/share/PrusaSlicer/profiles/Creality.ini`. It verifies both the source and resolved SHA-256 before writing the local preset. No profile is downloaded or supplied here.
- [The generator](../examples/vortex42.py) creates flat and standing meshes in `build/vortex42/`, and refuses to overwrite the directory. The standalone example contains 6,010 triangles. The launcher reserves **Try Vortex 42** for the matching side-standing file. For an edited or differently tessellated model, omit `--vortex` and choose **Open STL** instead.
- Follow the [walkthrough](../README.md#try-vortex-42) with **Offline tools**. The end-to-end example does not require an LLM. The slicer profile starts from a nominal 0.20 mm preset; the UI passes the actual layer height, infill and support choices separately.

| Optional local input | Required SHA-256 for the reference |
| --- | --- |
| Creality.ini | `0c9f3810d8853fdbad11045512f76660810ea2984ec63a826311be9d0bc6bc56` |
| .local/ender3.ini | `36b36d217d83f32de1fdf038b209138ba0a0edfc271a181b8b05941c64f83a9f` |
| Vortex-42-side.stl | `5824ad3ff8addfb329e4056888832a74ba557e6b93316856f9a75e9d5d8b34c9` |

To include the three integration tests that actually invoke the slicer:

```sh
KESSHO_SLICER_PRESET="$PWD/.local/ender3.ini" node --test --test-concurrency=3 workbench/test/*.test.mjs
```

## Troubleshooting

- **Profile differs or the sandbox fails:** keep the guards intact. Use `--studio` without `--preset`, slice externally and import the result. Do not disable Chrome or Bubblewrap isolation.
- **No model response:** offline commands work without Ollama. With `--local-ai`, the optional advisor expects an already-running local instance with `qwen3.5:9b`. It does not fetch model weights. See [agent setup](../workbench/README.md#ask-kessho-and-external-agents).
- **Partial or unsupported:** inspect Issues before drawing conclusions. Plain text only, 16 MiB per input, 250,000 motion records and 500,000 lines per job. Some small files still exceed the move budget. Keep original exports unchanged.
- **Tests time out under load:** close other browser work and rerun the same suite with `node --test --test-concurrency=3 workbench/test/*.test.mjs`. Use the preset environment variable above if testing the slicer.
