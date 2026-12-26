# Source, data and distribution

The [MIT licence](../LICENSE) covers the original Kessho software, documentation and procedural designs in this repository. It is not a licence to redistribute other projects, printer presets, models, fonts, model weights, or slicer output. This is a **source preview**, not a binary distribution or a printer profile pack.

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
| [Playwright](https://github.com/microsoft/playwright), [Three.js](https://github.com/mrdoob/three.js), [Tear](https://www.npmjs.com/package/@anomaly/tear) | Browser automation (Apache-2.0), 3D rendering (MIT) and test tools, installed from npm. Chrome is separately installed under its own terms. |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Zod](https://github.com/colinhacks/zod) | Optional local agent dependencies. Both MIT; see each package for dependency notices. |
| [Inter](https://github.com/rsms/inter/blob/master/LICENSE.txt) | SIL Open Font License 1.1. Downloaded separately for display, checked by digest. No font files included. |
| [NumPy](https://numpy.org/), [Manifold](https://github.com/elalish/manifold), [OpenSCAD](https://openscad.org/) | Optional local geometry tools. No implementation or binaries bundled. |
| [Ollama](https://ollama.com/) and Qwen | Optional user-managed service and model. No weights or account required for deterministic tools. |

## What stays local

Do not commit G-code, slicer projects or profiles, machine identifiers, paid content, customer models, browser state, credentials, original annotation files, derived receipts or captured source panels from real jobs. Check images and metadata as well as text. Third-party terms apply to your own generated artifacts. No upstream slicing implementation has been copied or translated into the MIT engine.

`tools/audit-artifacts` inspects **staged Git objects**. It checks reviewed hashes in [the manifest](../tools/reviewed.sha256), rejects unexpected types and quarantine paths and checks for slicer signatures. It is a backstop, not a rights or secret detector. Review new bytes before adding a pin. Do not bypass the checks to ship a fixture.
