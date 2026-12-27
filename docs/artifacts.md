# Source, data and distribution

The owner confirmed the existing [MIT licence](../LICENSE) on 26 December 2026 for original Kessho code, documentation, artwork and procedural designs. Keep the copyright and permission notice with copies as described in the [MIT text](https://opensource.org/license/mit). The release inventory covers **source previews**. Each external component and each job retains its own terms.

## Included

- Original Blood analysis code, browser workbench, command-line tools, test code, labelled synthetic fixtures and documentation.
- [Vortex 42](../examples/vortex42.py), a procedural swept-fin study, and [Mark 01](../experiments/cc2), an original OpenSCAD badge with polygonal lettering. No third-party model downloads or traced font outlines.
- The Kessho masthead, adapted from the project's original impeller artwork with an image model, and three unedited workbench screenshots. The screenshots use our generated Vortex 42, the local Ender-3 preset, offline pose tools and actual PrusaSlicer output. They do not depict a physical print or include a customer job. The masthead is an illustration, not slicing evidence.
- Reviewed descriptions, numerical results, source line references and hashes. A fingerprint is not a bundled fixture. See [the paired experiment](proof.md) and [the upstream audit](sources.md).

## Installed separately

| Component | Boundary |
| --- | --- |
| [Anomaly Blood](https://github.com/anomalyco/blood/tree/v0.0.23) | MIT toolchain. The installer verifies upstream release checksums; neither compiler nor standard library is committed here. |
| [PrusaSlicer](https://github.com/prusa3d/PrusaSlicer/tree/version_2.9.2) | AGPL-3.0 upstream project. The optional adapter invokes an independently installed executable. The preset helper reads an exact local vendor bundle. Neither the executable nor any profile is shipped. |
| [ElegooSlicer](https://github.com/elegooofficial/ElegooSlicer/releases/tag/v1.5.3.5), [Bambu Studio](https://github.com/bambulab/BambuStudio/releases/tag/v02.09.02.65) and [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer/releases/tag/v2.5.4) | The optional [installer](../tools/install-slicers) checks official AppImages and the [Orca profile sources](../tools/orca-profiles.sha256). Binaries, resolved presets, native templates and resulting sliced projects stay local under their own terms. |
| [Playwright](https://github.com/microsoft/playwright), [Three.js](https://github.com/mrdoob/three.js), [Tear](https://www.npmjs.com/package/@anomaly/tear) | Browser automation (Apache-2.0), 3D rendering (MIT) and test tools (Tear 0.4.0, MIT), installed from npm. Chrome is separately installed under its own terms. |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Zod](https://github.com/colinhacks/zod) | Optional local agent dependencies. Both use MIT. Check their dependency notices separately. |
| [Inter](https://github.com/rsms/inter/blob/master/LICENSE.txt) | SIL Open Font License 1.1. The setup helper fetches the font and its [copyright and licence](https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/inter/OFL.txt) separately and verifies both digests. |
| [NumPy](https://numpy.org/), [Manifold](https://github.com/elalish/manifold), [OpenSCAD](https://openscad.org/) | Optional local geometry tools. No implementation or binaries bundled. |
| [CadQuery OCP](https://github.com/CadQuery/OCP) and [Open CASCADE Technology](https://occt3d.com/dev/doc/overview/html/occt_public_license.html) | Optional STEP reader. Apache 2.0 bindings and LGPL 2.1 with OCCT exception. [Installer, wheel notices and source-only scope](model-import.md). No reader binaries distributed. |
| [Ollama](https://ollama.com/) and Qwen | Optional user-managed service and model. No weights or account required for deterministic tools. |

## What a local build adds

The source tree includes dependency declarations, hashes and our own
adapters. A private desktop install copies a local native reader, Inter
and its licence, and the required npm runtime files. It preserves Blood's
licence, Unicode notice and third-party notices. Playwright 1.64.1 and its
core retain the [Apache licence](https://github.com/microsoft/playwright/blob/main/LICENSE),
NOTICE and third-party notices. Three.js 0.188.0 retains its
[MIT licence](https://github.com/mrdoob/three.js/blob/dev/LICENSE).
The system browser, Node.js, Python, optional STEP packages and external
slicers remain separate installations.

The browser experiment builds a Wasm module and a self-contained HTML
file locally. Keep both local along with desktop installation directories.
Redistributing any compiled build needs its own review of runtime sources,
licences, notices, assets and exact package contents.

Original test generators and recipe descriptions can travel with the
source. Generated STEP models, toolpaths, painted projects, screenshots
of user jobs, inventory and attempt records stay outside the source list.
Imported data from another application keeps its original provenance.
An integration protocol does not grant rights to the connected software
or to its recordings.

## What stays local

Do not commit G-code, slicer projects or profiles, machine identifiers, paid content, customer models, browser state, credentials, original annotation files, derived receipts or captured source panels from real jobs. Check images and metadata as well as text. Third-party terms apply to your own generated artifacts. No upstream slicing implementation has been copied or translated into the MIT engine.

`tools/audit-artifacts` inspects **staged Git objects**. It checks reviewed hashes in [the manifest](../tools/reviewed.sha256), rejects unexpected types and quarantine paths and checks for slicer signatures and the generated HTML reader. Keep desktop backups and compiled readers outside the checkout. Review rights and sensitive content separately. Review new bytes before adding a pin. Do not bypass the checks to ship a fixture.
