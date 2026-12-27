# Safety and responsible reporting

Kessho is an experimental offline analysis and preparation tool. It does not control a printer, validate firmware, certify G-code or guarantee a safe print.

- Treat STL, G-code, settings and embedded comments as untrusted. The native reader does not run macros. It reports unknowns and rejects unsupported or oversized inputs.
- Keep browser sandboxing enabled. Optional slicers run as separate isolated processes using reviewed presets. Keep the installed engines and dependencies under your control. Do not pass arbitrary configuration, post-processors or commands into that boundary.
- The optional advisor contacts a local Ollama endpoint. Only enable it on a machine you trust. Do not put secrets in chat. External MCP clients can share tool results with their own model provider, including job fingerprints and estimates. Review their settings first. Agent proposals require review. Avoid granting agents general desktop control.
- Use a private output folder outside source checkouts and shared drives. Project and Workshop records, reference images and opt-in Recall entries are unencrypted. Protect the library keys and back them up with the [corresponding records](docs/projects.md#private-storage). The keys let Studio check integrity. They do not conceal a file's contents.
- Exports can include source information, material choices and file fingerprints. Keep jobs, screenshots of private files, reports and local profiles out of public issues.
- Before using an exported plan anywhere else, review it independently for the actual machine, material, nozzle and firmware. A complete receipt is not authorization to print.

## Report a problem

For a suspected security issue, use **Security → Report a vulnerability** on GitHub if available. Otherwise ask a maintainer for a private reporting channel without disclosing the vulnerability. Do not post credentials, original customer data or exploit details in a public issue.

For ordinary defects, use a minimal original or synthetic example, the affected component and version, expected versus observed behavior, and whether the operation was import, slicing, inspection or comparison. Only the current development version is maintained.
