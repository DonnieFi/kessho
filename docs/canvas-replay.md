# Replay CC2 and CANVAS observations offline

This prototype reads one explicitly selected, sanitized fixture. All included
examples are synthetic. No printer, network, account, pycentauri installation,
Workshop library or running service is needed. The result describes the end
of a recording. Live status is always unknown.

**Physical device confirmation is outstanding.** Neither a passing
test nor a source label establishes that the mapping works on a physical
Centauri Carbon 2. No device access, validation or control is implied.

## Try it

From the repository root on Linux with Python 3.11 or later, run

```sh
tools/replay-canvas --example fresh
tools/replay-canvas --example reconnect
tools/replay-canvas --example resumed
```

The first example reports loaded indications for tray IDs 0 and 2. The
reported layer is 16, with 510 seconds remaining **estimated**. Reconnecting
clears both reports. The last example has a new CANVAS sample only, so the
job stays unknown. Also try `stale` or `unavailable`. The negative examples
`wrong-firmware` and `malformed` return unknown with exit status 2.

To replay a single sanitized fixture, supply its JSON on standard input.
Here is an invented example with no CANVAS sample.

```sh
tools/replay-canvas --stdin <<'JSON'
{
  "schema":"kessho.cc2-recording/1","source":"synthetic","device":1,
  "as_of_ms":1500,
  "events":[
    {"kind":"session","device":1,"session":1,"at_ms":0,
     "model":"cc2","firmware":"01.03.02.51"},
    {"kind":"job","device":1,"session":1,"at_ms":1000,"sample_ms":900,
     "reply":{"error_code":0,"machine_status":{"status":null},
              "print_status":{"current_layer":16,"print_duration":387,"remaining_time_sec":510}}}
  ]
}
JSON
```

Expect `partial` with a job sample aged 600 ms and a missing CANVAS report.
The [named fixtures](../integrations/canvas_examples.py) show both reply shapes.
The program takes no filenames or connection settings. Never feed it a raw
trace. Keep any private source material outside the repository.

## Why a separate reader

[ELEGOO's CC2 FAQ](https://wiki.elegoo.com/en/faq/centauri-carbon-2-combo)
describes LAN operation, channel selection and automatic refill. A tray
observation alone cannot identify the spool consumed by a job.
[pycentauri's release notes](https://github.com/bjan/pycentauri/releases)
describe distinct CC1 and CC2 transports and a client that combines status
with operations that change the printer. Its [CANVAS example](https://github.com/bjan/pycentauri)
shows four tray IDs starting at zero. Importing that client would introduce
connection and control capabilities this replay does not need.

The [maintainer's CC2 protocol notes](https://github.com/bjan/pycentauri/blob/main/docs/PROTOCOL.md#centauri-carbon-2-cc2-protocol-notes)
describe a CANVAS reply, a job status reply and evolving firmware behavior.
These are third-party observations. The mapping below is deliberately narrow.
The session records, clock, expiry rule, limits and redactions are local
fixture conventions. No third-party implementation or captured payload ships.

## Accepted fields for `kessho.cc2-recording/1`

The example above shows every envelope field. Source is `synthetic` or
`sanitized-recording`. Device is a recording-local ordinal from 1 to 128.
It must match on every event, including after reconnect. It is never
exported. All times use one relative millisecond clock from 0 through
2,147,483,647. The replay uses `as_of_ms`, never the host clock.

Each event requires `kind`, `device`, `session` and strictly increasing
`at_ms` no later than the replay time. Only these additions are allowed.

| Kind | Additional fields and interpretation |
| --- | --- |
| `session` | `model` must be `cc2` and `firmware` must be `01.03.02.51`. Sessions start at 1 and increment by one. Opening one discards both prior readings. |
| `unavailable` | No extra fields. Forget both readings and require another session before any new reports. |
| `canvas` | `sample_ms` and `reply`. A successful `error_code` of 0 and `canvas_info` with `active_canvas_id` 0, `active_tray_id` and one `canvas_list` entry. That entry contains only `tray_list`. |
| `job` | `sample_ms` and `reply`. A successful `error_code` of 0, `machine_status` and `print_status` in the shape above. |

Four distinct `tray_id` values from 0 to 3 are required, in any order.
Each row has only its ID and `status`. Only 1 means reported loaded. A 0
stays unknown. An active tray must have a loaded indication. An active ID
of −1 denotes no selection. A tray cannot establish a logical tool, spool,
remaining mass or suitability for a print.

The only mapped machine code is 1 for idle, accepted with zero counters.
Undocumented machine states must be redacted to null and stay unknown.
Current layer is an integer from 0 to 500,000. Elapsed and estimated remaining
seconds are integers from 0 to 31,536,000. No total layer count, progress
percentage, actual duration, completion or print identity is inferred.

## Invalidations and output

A sample must belong to the open session and fall between its start and
receipt time. Sample times must strictly increase within each channel.
Each reading expires independently at **30,000 ms** after its sample time.
A delayed delivery cannot make it fresh. This is a replay policy with no
claim about the printer's reporting cadence.

The single `kessho.cc2-status/1` JSON line has fixed offline mode,
`verified: false`, `current: "unknown"` and two channels. A retained
channel includes its age and the fields above in display form. Tray
positions are ordered by ID. An unknown channel contains only state and
reason. Overall state is `reported` for two retained reports, `partial`
for one and `unknown` for neither. Private recordings are always labelled
`unverified-recording`. No sample is written back to Workshop or a receipt.

A valid replay exits 0, even for stale or missing reports. Invalid arguments,
extra keys at any depth, duplicate fields, bad clocks, unsupported firmware,
wrong devices, contradictory readings or malformed packets discard the
whole recording and exit 2 with both channels unknown. Input is capped at
128 KiB of UTF-8 JSON and 256 events. Output excludes addresses,
credentials, commands, serials, file data and raw replies. The reader
cannot authenticate the supplied source or timestamps.

Run `node --test tests/recordings.tear.test.mjs` with the pinned Anomaly
Tear dependency to check the CLI, packet contracts and generated histories.
