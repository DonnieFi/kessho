# Experiment 01 · Raised lettering

**Question:** Which layers of a two-colour badge account for differences in tool changes when we rotate the badge? This is a test protocol, not an observed result.

## Controlled pair

Use an original or clearly licensed small two-colour design. Preserve the model, paint and project metadata. Export A with the lettering face up and B on edge. Change only pose and the translation needed to seat it on the bed. Use a single badge per plate. Keep automatic support policy fixed; different generated supports are an outcome. If an orientation cannot be sliced legitimately, report that constraint instead of relaxing a limit in secret.

Record the same stock 0.4 mm CC2 machine profile, nozzle, process, material settings, tool order, layer settings, purge policy, slicer build and price basis for both. Save resolved preset identifiers and digests, overrides, transforms, export settings and input/output digests. Include units and material density sources. Keep the slicer’s own estimates as a separate baseline.

## Three levels of proof

| Level | Enough to demonstrate | Not enough to demonstrate |
|---|---|---|
| Hand-authored fragments | Parser states, unsupported input behaviour, accounting and display | CC2 compatibility or savings |
| Two real exports from a pinned slicer | Job-specific command ordering and comparable declared or derived quantities | Actual waste, quality or wall time |
| Identified physical attempts | Measured outcomes for those attempts under recorded conditions | Universal claims about other printers or materials |

A printer purchase is not a prerequisite for the first two levels. No hardware operation is part of this protocol.

## Independent checks

Read the headers and annotate startup, at least one real transition across the pair, tool confirmations, tower conditions and unsupported macros **before** comparing analyzer results. Review these against the slicer preview. Preserve line references and the reason for each expected value. A generated golden file is not an independent oracle.

For the stock [ECC2 profile](https://github.com/elegooofficial/ElegooSlicer/blob/2d507e39a96a/resources/profiles/Elegoo/machine/ECC2/Elegoo%20Centauri%20Carbon%202%200.4%20nozzle.json), startup uses `M6211 A1 L200` with the initial tool; a later change uses `M6211` with a selected tool and a calculated length. Each is followed by a tool selection. Those facts describe a template, not observed execution. Do not count every command as a swap or use the requested length as measured waste.

Beware of plausible filenames. The [sample XYZ file](https://github.com/elegooofficial/CentauriCarbon2/blob/main/gcodefile/EEB001_PLA_xyz_10m15s.gcode) declares the original Centauri Carbon, not the CC2. Check the actual header and provenance. A stock profile revision and a firmware revision are different things.

## What a credible demo shows

Inspect A and B offline with identical accounting rules. Compare the transition sequence, per-tool requirements, model/support/tower quantities, requested flushes, declared times and priced estimates. Explain unknowns and differences with input locations. Show the corresponding layers and trade-offs, including where the files say nothing about appearance or adhesion. An honest tie or an unavailable metric is a valid result.

Never commit customer parts, machine identifiers or private paths. Fixture redistribution requires cleared rights; for restricted files, retain a regeneration procedure and safe manifest instead of redistributing the bytes. Follow the [evidence rules](evidence.md).
