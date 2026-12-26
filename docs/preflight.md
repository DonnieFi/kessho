# Kessho 結晶 · native boundary

This first milestone was a **lexical probe**, not the [subsequent CC2 reader](../engine/README.md). It reads a small local UTF-8 file, not a printer. `engine/scan.blood` is a pure library; the preflight entry point reads the requested file and writes only stdout/stderr. It serializes `Probe` with `@derive(std.Json)`. No interpreter, native plugin or package dependency implements parsing.

## Repeat on Linux x86-64

Install Clang 16+, a C development environment, curl, tar, GNU coreutils, Python 3.11+, Node 24.4+ and npm. Blood needs glibc 2.27+ and x86-64-v3. From the checkout root:

```sh
tools/install-blood
export PATH="$PWD/.local/blood-0.0.23:$PATH"
# Set BLOOD_CC to the absolute path of clang-19 if clang is not on PATH.
npm install --ignore-scripts --no-save --no-audit --no-fund @anomaly/tear@0.4.0
tools/check
build/probe engine/testdata/probe.txt
```

The installer verifies the pinned manifest, then the archive against the matching entry before extraction. It refuses to overwrite an existing installation. Keep the adjacent std-store. `engine/package.blood` pins 0.0.23; the check script disallows automatic compiler downloads. After installation the checks work offline. Node is for tests and the optional viewer, not the native binary. An optional [Ubuntu 24.04 Actions template](ci/blood.yml) uses these same steps. It is **inactive** in this repository. A maintainer can install it in a fork as `.github/workflows/blood.yml`, review its permissions and dispatch it manually. Automatic PR runs also require the repository variable `KESSHO_HOSTED_CI=enabled`. No hosted run is claimed.

## Evidence · 2026-12-25

- [Release v0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23), [coding skill](https://github.com/anomalyco/blood/blob/f3fc22cb0beab5bef698feaf274a7d472deb61af/skills/blood/SKILL.md), [language](https://github.com/anomalyco/blood/blob/f3fc22cb0beab5bef698feaf274a7d472deb61af/docs/guide/language.md). The source skill's example still says 0.0.22; the release skill, manifest, executable and project pin here are **0.0.23**. Compiler and std: MIT; see the release notices for included third-party and Unicode terms. No compiler binaries or upstream implementation sources vendored.
- Debian 13.8, Linux 6.12.121+deb13-amd64, AMD Ryzen 5 3600, glibc 2.41, Debian Clang 19.1.7 (3+b1), GNU binutils, Node 26.15.1, Tear 0.4.0. Repeated from staged files in a fresh Linux mount/network namespace with no repository, home, network, compiler cache or release credentials. Identical native binary and JSON on these two local builds, not a cross-toolchain reproducibility guarantee.
- SHA-256:

```text
94ebc7de3960f5c4b0279d58216e9520788a4a682a566a12838d08e8ea55ffbb  SHA256SUMS.txt
22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a  blood-0.0.23-linux-x86_64.tar.gz
94a976eface5c6d2aa6e47ecc67791e0efbd041c6cc01b56c430428855e3d654  blood
829707a8d5254fb4e2a1d00d65be13f6ab2bbe1a58224b9a49ae0b68e2d84394  engine/testdata/probe.txt
e4acf24898009102fbca12dd4eb6a661488fa5e1645df065f667d339d5848c4e  build/probe
f026c36fb58c383540e463818d7aee7269508fd661cce43c88febc630cc7b3e0  build/probe.json
```

Selected output (Blood commands run in `engine/`):

```text
$ blood version
blood 0.0.23 (#304e45c1, store vintage #ce5d0f30)
$ blood check
ok: check
$ blood test
ok listed=0 picked=2 executed=2 passed=2 failed=0 skipped=0 refused=0
$ blood test --seeds 0:128
  pass cases=128
ok listed=0 picked=1 executed=1 passed=1 failed=0 skipped=1 refused=0
$ blood lint
ok: 0 lint findings
$ blood build -o ../build/probe
ok: built kessho.main -> ../build/probe
$ ../build/probe testdata/probe.txt
{"schema":"kessho.probe/1","selections":[{"line":2,"tool":0},{"line":4,"tool":1}],"linear_records":2,"unsupported":[6]}
```

The seed sweep skips only the unseeded unit already run. Tape runs in Blood's test VM. The ELF binary was exercised separately: 64 generated selection traces via `node --test tests/probe.tear.test.mjs`. Rejecting T3 in an isolated mutant shrank to [3] and failed replay; replay passed on the original. A system-call trace showed the fixture opened read-only, nonblocking and no-follow; no network calls or child exec. Symlink and invalid UTF-8 failed (1); 65,537 bytes failed (2), all with empty stdout.

Only whitespace-delimited G1 and T0–T3 opcodes are recognized; parameters are **not validated**. The cap is 64 KiB. A count of G1 records is not material, and a T token is not a swap. No other host, browser, slicer, hardware or performance claim follows from this probe.
