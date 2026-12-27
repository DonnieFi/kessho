# Private Linux desktop experiment

Build a local copy of Kessho from a trusted source checkout. The native reader and viewer work offline without a model service, account or printer. The program stays in a directory you choose. No system installation, desktop registration, background setup, update service or binary release is involved. Keep the resulting directory private.

## Try it

As a regular user, follow [setup](setup.md) through `tools/check` and `tools/install-workbench` once. If you only have Chromium, set the browser path before running the source setup, for example `export KESSHO_CHROMIUM_EXECUTABLE=/usr/lib/chromium/chromium` on Arch. Keep Blood 0.0.23 on PATH with its adjacent store and notices. Use a fresh checkout with the pinned npm packages. For a non-default browser, set `KESSHO_CHROMIUM_EXECUTABLE` to the **absolute path of the actual trusted Chromium executable**. The launcher uses `/usr/lib/chromium/chromium` when present and otherwise tries the Playwright Chrome channel.

```sh
# From the source checkout, choose a new program directory.
umask 077
mkdir -p "$HOME/.local"
app="$HOME/.local/kessho-preview"
tools/desktop doctor
tools/desktop install "$app"
"$app/kessho" doctor
"$app/kessho-reader" --help
"$app/kessho"
```

Choose **Import G-code** and two existing plain exports. Open **Compare** and **Export report**. To save a model, open an STL in **Prepare**, choose **Local projects** and **Save project**. Quit, run the launcher again and open that revision. Use `"$app/kessho" --inspector` for the G-code inspector alone, or `--no-webgl` for the keyboard path list. The install probe uses a throwaway directory and a synthetic trace. It never starts an engine.

The default output folder is `~/Downloads/Kessho`. Choose a separate private folder with `--output /absolute/path` and use it consistently. The launcher rejects relative paths, links, parent traversal, direct use of backups and output inside the program. Keep user data and external engines outside the application. Open `$app/current/docs/desktop.md` to read the installed guide. Links to files only available in the checkout appear as plain paths.

### Back up and restore the library

Close all Studio windows and any source tools using the same library. From the source checkout run the following commands with absolute paths. Choose an existing, trusted parent directory you own. Each destination must be new.

```sh
umask 077
library="$HOME/Downloads/Kessho"
snapshot="$HOME/Kessho-private-backup"
restored="$HOME/Kessho-restored"
tools/desktop backup "$library" "$snapshot"
tools/desktop restore "$snapshot" "$restored"
"$app/kessho" --output "$restored"
```

Check a saved revision, its attempt log, [printer calibration](machine-history.md) and [spool history](spools.md) before relying on a backup. Keep the original until you have verified your copy. Restoring a snapshot never merges with or replaces an existing library.

| Signed data in the private output folder | Required key |
| --- | --- |
| [Studio projects](projects.md), original assets, archived slices, receipts, [attempts and photos](measurements.md) and [replay notes](attempt-replay.md) in `.kessho-projects/` | `.kessho-project-key` |
| Optional Recall references in `.kessho-recall/` when present | Same project key |
| [Workshop](workshop.md), service history, recipes, spools and [filament mappings](filament-mapping.md) in `.kessho-workshop/` | `.kessho-workshop-key` |

The helper takes shared locks and copies every regular file in the available signed stores with its matching key. It accepts a project-only or Workshop-only library. A missing half of a pair, a link or unsafe permissions stop the operation. Restore checks a fresh SHA-256 inventory against `.kessho-backup.json` in the snapshot before publishing a new folder. This checks for accidental changes since backup. It cannot identify damage that predates the copy or protect you from someone who can change the snapshot and its inventory. Open your own trusted data in Studio to verify the signatures. Standalone reports, exports and source files outside these stores need a separate backup.

**The snapshot and both keys are unencrypted.** Use private storage. Keep the entire snapshot together, including the hidden inventory. Anyone who obtains a key can create records under that identity. Losing a key can make a library unreadable.

### Upgrade, roll back or remove

Close the window and back up the library. From the prepared source revision you intend to use, repeat `tools/check` and the dependency checks. An upgrade stages a fresh build and a real offline browser launch before activation. To enable CC2/P1S, [install the engines separately](setup.md#install-the-cc2-and-p1s-slicers) and explicitly select that installation for the new release.

```sh
# Use the same absolute app path as above.
tools/desktop upgrade "$app" --slicers "$PWD/.local/slicers"
"$app/kessho" doctor
"$app/kessho"
# After closing the window, switch to the other retained build.
tools/desktop rollback "$app"
# To uninstall the program, keeping the external library and keys
tools/desktop remove "$app"
```

- `install` also accepts `--slicers DIR`. Omitting it on install or upgrade gives an offline preparation and inspection setup. A configured release holds an absolute link to the separately installed engines. Moving or deleting that target leaves offline import available. Rollback restores the prior selection. This launcher leaves the Ender-3 preset, Vortex demo, local model advice and agent server to the [source workflow](setup.md).
- 3MF uses the isolated Python reader. For STEP, run [the optional setup](model-import.md#set-up-the-optional-readers) first, then add `--step "$PWD/.local/step"` to `tools/desktop doctor`, `install` or `upgrade`. This records the absolute directory of the trusted wheels in the private release. Keep the original installation available. An unavailable or incompatible STEP reader leaves STL and 3MF independent. Project paths and browser requests cannot select a reader.
- Use an absolute program path without symbolic links. Its existing parent must be yours and protected against writes by other users. Managed program directories use mode 0700. The running window host owns a shared lock until exit. Maintenance requires an exclusive lock. One atomic `current` link selects both the reader and viewer. An unchanged upgrade keeps the same identity. At most two distinct builds are retained after a successful upgrade.
- Rollback requires the same `tools/writer-format` marker in both releases. This protects measurements, replay notes and other fields a prototype could discard on its next save even with the same project schema. An upgrade from an unmarked prototype is possible in one direction. To revisit it, install separately and open a private copy of its own earlier library. A newer writer format requires a new program directory. Use the current maintenance tool and leave the managed links intact.
- Each `release-…` name includes SHA-256 of its `kessho-files.json` inventory. Files have SHA-256 and mode entries. The slicer link records a hash of its target path. This catches accidental changes to a trusted installation. It cannot authenticate a modified source or protect against someone controlling your account. `kessho-reader` executes the ELF directly. Run `doctor` for the full integrity check.
- Removal and rollback verify both trees first. Unexpected files, redirects or altered contents stop maintenance. A failed probe leaves the active build alone. If activation fails before the atomic switch, the tool restores the earlier programs and removes its failed candidate. After an abrupt power loss, forced termination or an unexpected inventory warning, preserve the directory and any adjacent `.kessho-stage-…` or `.kessho-retired-…` directories for inspection. Install into a fresh path if needed. Switching versions never migrates signed records or authorizes printing.

## Prerequisites and remedies

| Phase | Required locally |
| --- | --- |
| Source preparation | Git, Bash, curl, tar, GNU coreutils, npm and the reviewed downloads in [setup](setup.md). The test gate uses Anomaly Tear 0.4.0. |
| Build | Linux x86-64-v3 with visible CPU flags, glibc 2.27+ for Blood, Blood 0.0.23, Clang 16+ and C development tools. Set `BLOOD_CC` for a versioned compiler. Both compiler auto-install and online mode are disabled. |
| Native reading | A compatible Linux CPU, ELF loader and libc. Rebuild on the target if the executable needs newer glibc symbols. Use `kessho-reader` even if Node, a graphical session or a working browser is unavailable. |
| Installation and viewer | Python 3.11+, Node.js 24.4+, sandboxed Chrome or Chromium, pinned Playwright and playwright-core 1.64.1, Three.js 0.188.0 and Inter. The desktop needs a graphical session for a visible window. Restore a working browser sandbox before installing or launching. For a Chromium socket path error, choose a shorter private `TMPDIR`. |
| Optional display and projects | WebGL 2 enables 3D. Without it the viewer offers keyboard paths and source lines. Install fontconfig, DejaVu Sans Mono and Noto Sans CJK JP for coverage. Project saves require util-linux `/usr/bin/flock` and a writable private local filesystem. |
| Optional design inspection | 3MF and STEP need /usr/bin/python3 3.11–3.14, Bubblewrap, user namespaces and prlimit. STEP adds the separately installed cadquery-ocp-novtk and proxy 8.0.1.2.0 wheels for the same system Python. |
| Optional CC2/P1S | `/usr/bin/python3` 3.11+, Bubblewrap, user namespaces, `/usr/bin/prlimit`, runtime libraries including `libOpenGL.so.0` and `libGLU.so.1` for ElegooSlicer, three external images and four preset bundles. Debian packages for those two libraries are `libopengl0` and `libglu1-mesa`. Missing inputs or isolation leave import available. |

The source doctor checks the build tools and current reader. The installed doctor needs no compiler. Both test actual reader startup, font loading, offline view rendering and project locking on a temporary file. With configured engines, checks include all seven input hashes and a benign library load inside the adapter's isolated filesystem and namespaces. Only an explicit slice exercises a vendor binary. Check the target machine with the real opt-in test below.

## Distribution comparison

| Choice | Local result | Tradeoff |
| --- | --- | --- |
| Existing source setup and `tools/studio` | A small launcher operates on the live checkout. | Quick to edit. Needs the prepared tree, runtime packages and configured external engines. Updating in place can mix dependencies. |
| Private source install | About 11 MB for one staged reader and viewer here. The installed modules and assets relocate together. | A regular account can switch releases without rebuilding during launch. The host still supplies Python, Node, a patched browser, its libraries and sandbox support. |
| Self-contained Linux package candidate | A private read-only Debian userspace with the runtime and a separate Chromium mount ran the viewer. Its Node executable alone was 150,348,872 bytes and the Chromium directory about 408 MB, before adding the system libraries and Python. | A fully bundled package needs an inventory of shared libraries, licences, browser security maintenance and compatibility on each target. The CC2/P1S engines stay separate in every design. |

AppImage is one option. Its [packaging guidance](https://docs.appimage.org/reference/best-practices.html) calls for relocatable assets and building against the oldest intended base. Its [testing guidance](https://docs.appimage.org/packaging-guide/testing.html) recommends fresh target systems. The reverse-compatibility failure below is a reason to test the actual payload on each base. No AppImage was built, no package format was selected and no binary is offered here. A distribution decision remains separate.

## Repeat the checks

```sh
tools/check
node --test tests/desktop.test.mjs
# Optional, after separate engine setup, with your own existing exports
KESSHO_DESKTOP_A=/private/A.gcode KESSHO_DESKTOP_B=/private/B.gcode \
  KESSHO_TEST_SLICERS=1 node --test tests/desktop.test.mjs
```

The default test uses a generated pair for smoke coverage, a new temporary home and a private output directory. Provide both input paths to check existing exports. With the optional reader installed, add `KESSHO_TEST_STEP=1` to exercise generated STEP and 3MF assemblies. Use `KESSHO_DESKTOP_WINDOW=1` only in a disposable graphical session to test the visible launcher and lock.

The test injects failures at the atomic switch, checks the installed guides and licence files, and refuses rollback to an incompatible writer. To include a real earlier writer, point `KESSHO_DESKTOP_LEGACY_SOURCE` at a **trusted, prepared source checkout** of the unmarked desktop prototype. This option executes its installer. The [Tear property](../tests/desktop.tear.test.mjs) exercises rollback sequences and damage to installed files, links and manifests against real filesystem operations.

### Reduced runtime and recovery checks · 2026-12-27 UTC

- The local Linux and isolated Debian 13 runs both installed 23 pinned npm files, opened the generated comparison offline and sliced a generated box with the separately installed ElegooSlicer. Debian exercised the visible Studio window under Xvfb without network access. The host additionally inspected STEP and 3MF assemblies. Both produced the synthetic pair receipt SHA-256 `da3902651016dd93e09cae2cdaaa30c9aeab7f8a0e288285ae36b056e1d854a9`. This check uses no owner exports or physical readings.
- A signed synthetic observation included a replay note, private image, calibration, later nozzle change and two spool records. The tests restored both libraries and keys, verified every original digest and saved a child revision only in the restored copy. A separate build with Recall enabled reopened a signed citation after restore. Builds without Recall preserve a sentinel file in its independent directory.
- A private local copy of the earlier prototype created a signed project. After upgrading, both maintenance tools refused to reactivate its unmarked writer. The current Studio opened and branched the restored revision without changing the original files.

### Earlier two-environment experiment · 2026-12-26

The original prototype preceded the expanded stores and reduced runtime. Both fresh environments ran as UID 1000 with separate home, mount and network namespaces on one Ryzen 7 PRO 8840HS host, Linux 7.3.10. Chromium 159.0.8154.112 ran with its sandbox enabled and a private profile. Playwright kept the page offline. These were two userspaces sharing the host kernel and read-only browser executable. Only Debian 13 was evaluated as the older desktop base. No assertion of general compatibility back to glibc 2.27 follows.

| Environment | Checked |
| --- | --- |
| Debian 13.8, glibc 2.41, Clang 19.1.7, Python 3.13.5, Node 26.13.1, util-linux 2.41.5, Bubblewrap 0.12.0 | Source build, install, real window under Xvfb, sealed pair, real ElegooSlicer CC2 slice, saved project, restart, failed and successful upgrade, rollback, removal, missing slicer and WebGL fallback. |
| Omarchy 4.6.1, glibc 2.44, Clang 23.1.5, Python 3.14.10, Node 26.13.1, util-linux 2.42.4, Bubblewrap 0.13.1 | Sandboxed headless lifecycle with the same pair, a real ElegooSlicer CC2 slice of the generated box, 3MF and STEP inspection, save and reopen after restart and rollback. All library files and the key survived removal byte for byte. |
| Relocation | The Debian build ran from a read-only path with spaces in the newer userspace without a checkout or Blood. In the other direction the newer host ELF failed on Debian with a missing GLIBC_2.42 symbol. |
| Missing capabilities | Denying nested user namespaces blocked the browser and slicer probes while the reader still ran. With WebGL disabled the installed viewer opened its path list. Missing Node or a missing browser stopped the viewer with a remedy. A missing browser prevented the staged upgrade. Missing GL libraries reproduced a real CC2 engine failure on Debian and triggered the new probe. |

Debian test dependencies were extracted into a private copy of the test root after verifying the signed Debian 13.8 InRelease and package SHA-256 values. These included libasound2t64 and data 1.2.14-1+deb13u1, libnspr4 4.36-1, libnss3 3.110-1+deb13u5, Xvfb and xserver-common 21.1.16-1.3+deb13u4, xauth 1.1.2-1.1, x11-xkb-utils 7.7+9, libfontenc1 1.1.8-1+b2, libxfont2 2.0.6-1+deb13u1, libxkbfile1 1.1.0-1+b4, libxmuu1 1.1.3-3+b4, libopengl0 1.7.0-1+b2 and libglu1-mesa 9.0.2-1.1+b3. The installer never fetches these files.

### Checksums and notices

These SHA-256 values identify the earlier observed builds and receipts. Rebuilding after source changes can produce a different binary. Compare each local reader with the SHA printed by its doctor.

| Input or output | SHA-256 |
| --- | --- |
| Blood 0.0.23 Linux x86-64 executable | `94a976eface5c6d2aa6e47ecc67791e0efbd041c6cc01b56c430428855e3d654` |
| Debian 13.8 amd64 Packages.xz | `be3d7d96a040eda0505c1808cccc67f183bbc05dff0842c50f88e6c396557412` |
| Chromium executable | `d6ffb84ccab42f91414bb5da36e6a17551b3f4c12b8d4e6df8435afb1b9e7028` |
| Inter OFL notice | `5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57` |
| Inter WOFF2 | `7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90` |
| Debian build of the reader | `1086186bd31bb96f39ff801b5d31775a74653ed2e44aed6530cad3ffe2faf258` |
| Omarchy build of the reader | `5db33f383219d818f70da2f57e18910ed541a55e28ae3cf8e9b3716dd804ad87` |
| Sealed CC2 pair, unpriced native JSON | `d662edf7846c0356cef3fc05512c5d9feaf86e95341c3576d858c5795fde38e6` |
| Same pair, Studio export with process details | `5bfe36c53b90da1c1566c12ffc4525174f4ac12c366da9654a522fad10b4a579` |

Kessho is MIT. Each local tree keeps its own `LICENSE` and the Blood MIT, Unicode and third-party notices in `notices/blood`. Playwright and playwright-core retain Apache-2.0 LICENSE, NOTICE and ThirdPartyNotices.txt. The private runtime keeps only the pinned in-process Playwright entry points, JS bundles, browser metadata and notices. It omits Vite tools and icon fonts, CLI helpers and WebP Wasm. The companion JS and codec licences stay alongside the retained notices. Three.js retains its MIT licence. See the [npm lock](../workbench/package-lock.json) for archive integrity and [runtime pins](../tools/desktop_install.py) for the copied npm subset. [Inter](https://github.com/rsms/inter/blob/master/LICENSE.txt) remains under SIL OFL 1.1. The installer checks the [notice](https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/inter/OFL.txt) and copies it alongside the font in `.local/render/inter-OFL.txt`. The separate STEP reader retains [OCP and Open CASCADE notices](model-import.md#set-up-the-optional-readers). Browser, OS and external engines remain separately installed under their own terms. The adapter [pins](../workbench/slicers.py) ElegooSlicer 1.5.3.5, Bambu Studio 02.09.02.65, OrcaSlicer 2.5.4 and their preset digests. See [source and distribution boundaries](artifacts.md) before considering any redistribution.
