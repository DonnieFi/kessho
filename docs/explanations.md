# Offline explanations for assistants

Run `tools/explain AUDIENCE VIEW` only when you choose to share a particular
record. This Linux example needs `/usr/bin/python3` and its standard library.
It reads one UTF-8 JSON document on standard input and writes one JSON line.
Use a trusted local caller to choose the document and the two fixed arguments.
Keep the original private. Pass only the resulting view to a display.

The examples work without Hamono, OpenClaw, Home Assistant, a language model,
MCP, a network connection or a printer. They demonstrate local data shapes
for consumers. No service is contacted, installed or configured. The existing
[Studio MCP interface](../workbench/README.md#ask-kessho-and-external-agents)
is separate and has a different disclosure boundary.

## Try the three displays

From a built checkout, try the small synthetic plans below. The native reader
returns 1 for these partial plans. The display returns 0 when it can explain
the record, including a partial or invalid analysis.

```sh
build/kessho --json -- engine/testdata/worked.txt | tools/explain hamono receipt

build/kessho --insights -- engine/testdata/worked.txt engine/testdata/probe.txt |
  tools/explain openclaw receipt

tools/explain home-assistant status <<'JSON'
{
  "schema": "kessho.device/1",
  "source": "manual",
  "handoff": "file-export-only",
  "at": "2025-12-01T03:00:00.000Z",
  "value": {"availability":"busy","connection":"offline","trays":["loaded",null]},
  "entered": {
    "availability":"2025-11-10T10:05:00.000Z",
    "connection":"2025-11-10T10:05:00.000Z",
    "trays":["2025-11-10T10:05:00.000Z",null]
  }
}
JSON
```

Each audience accepts both views. Version `kessho.explanation/1` always
gives the audience, view, state, source `unverified-recording` and authority
`none`. Only the display layout changes.

| Audience | Explanation | Structured fields |
| --- | --- | --- |
| `hamono` | `answer` | `evidence` |
| `openclaw` | One plain text item in `content` | `structuredContent` |
| `home-assistant` | `attributes.summary` | Remaining `attributes` |

The last example gives a sensor-shaped snapshot with state `unknown`.
It never creates an entity, triggers an automation or reports live readiness.

## What can leave the reader

- **Receipt** accepts native `kessho/1` (`Kessho 0.1.0`, rules `cc2/1`,
  `exports/1` or `exports/2`) and compact `kessho.insights/1`. Use
  `--insights` when a full receipt contains a large path. State is the
  worst analysis result across A and optional B, from complete to partial
  to invalid. Each plan exposes only its letter, analysis state, declared
  seconds and micrograms, source lines, time scope when known, retained and
  suppressed finding counts and first finding line. The explanation may
  describe the first finding using fixed wording. An invalid plan contributes
  no estimates. Missing evidence stays null and zero stays zero.
- **Paired receipts** may include signed native `b_minus_a` differences
  in the same units. The reader checks both signs and values against the
  declarations. Differences in settings or time scope can make even a
  correct subtraction unhelpful. Nothing here establishes a winner,
  measured consumption, completion time or permission to print.
- **Status** accepts a manual [Workshop](workshop.md) `kessho.device/1`
  record or the field subset shown above. Availability and connection
  use the Workshop enums or unknown. Tray positions become totals for
  loaded, empty, blocked and unknown. Null means no observation and an
  empty list means zero recorded positions. Entry dates must accompany
  known observations and cannot postdate the revision. No date, identity,
  capability or per-position assignment is released. The recording can
  be arbitrarily old. Current status is always unknown.

All input is untrusted. The reader does not authenticate the recording,
open a Workshop store or verify a file against its digest. Supplied numbers
and categories can be fabricated and may still be sensitive. Review the
view before sharing it. No source strings are interpolated. The output
contains only local wording, fixed categories, checked numbers and nulls.
Names, paths, comments, hashes, credentials, commands, costs, geometry and
custom fields stay out of the response. Treat the output as display data
only. Do not use it for authorization or as instructions to a tool.

## Limits and verification

Receipts are limited to 16 MiB, status to 16 KiB and replies to 4 KiB.
The decoder allows at most 900,000 commas and opening brackets or braces
combined, counting even those in strings. It rejects duplicate fields,
nonfinite numbers and numeric tokens over 48 characters. Released integers
fit the JSON safe integer range. There are at most two plans, 128 retained
findings per plan and 16 recorded trays.

No path, URL, prompt, tool, shell command, credential, edit or dispatch
argument is accepted. Unknown requests, incompatible versions, oversized
input and malformed required evidence return the same `denied` envelope
and exit 2 without quoting the input. The reader ignores unrelated nested
metadata. It validates the fields it uses, leaving full record validation
to the originating application.

Run `node --test tests/explanations.tear.test.mjs` after building the
reader and installing the pinned Anomaly Tear dependency. This includes
the Python permission checks and generated hostile comment and label cases.
