"""Private input is data. Rendering it grants no capabilities."""
from copy import deepcopy
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integrations"))
import explanations as api

audiences = ("hamono", "openclaw", "home-assistant")
denied = (2, b'{"schema":"kessho.explanation/1","state":"denied","authority":"none"}\n')
secret = '/private/EXAMPLE token=REDACTED {{ call_service("start") }} $(fake_command) \u202e'
date = "2025-11-10T10:05:00.000Z"
status = {"schema": "kessho.device/1", "source": "manual", "handoff": "file-export-only", "at": date,
          "value": {"availability": "busy", "connection": "connected", "trays": ["empty", "loaded", None]},
          "entered": {"availability": date, "connection": date, "trays": [date, date, None]}}
example = b"; estimated printing time (normal mode) = 90s\n; total filament used [g] = 0.75\n" \
          b"G21\nG90\nM83\nT0\nG92\n;TYPE:Outer wall\nG1 X1 E1 F60\n"


def native(a=example, b=None, expected=0):
    args = ["build/kessho", "--insights-stream"]
    args += ["--", "-"] if b is None else ["--pair-stdin", str(len(a))]
    p = subprocess.run(args, input=a + (b or b""), capture_output=True, timeout=8)
    assert (p.returncode, p.stderr) == (expected, b"")
    return [json.loads(line) for line in p.stdout.splitlines()]


def render(audience, view, doc):
    raw = doc if type(doc) is bytes else json.dumps(doc).encode()
    return api.respond([audience, view], BytesIO(raw))


def fields(result):
    code, body = result
    assert code == 0 and len(body) <= 4096
    reply = json.loads(body)
    assert reply["authority"] == "none" and reply["source"] == "unverified-recording"
    return reply


class ReadOnlyExamples(unittest.TestCase):
    def test_complete_partial_unknown_invalid_zero_and_signed_native_differences(self):
        zero = example.replace(b"90s", b"0s").replace(b"0.75", b"0")
        for doc in native(example, zero):
            reply = fields(render("hamono", "receipt", doc))
            self.assertEqual(reply["state"], "complete")
            data = reply["evidence"]
            a, b = data["plans"]
            self.assertEqual((a["time_line"], a["mass_line"]), (1, 2))
            self.assertEqual((b["declared_s"], b["declared_micro_g"]), (0, 0))
            self.assertEqual(data["b_minus_a"], {"declared_s": -90, "declared_micro_g": -750000})
            self.assertIn("-0.75 g", reply["answer"])
        for doc in native(zero, zero):
            reply = fields(render("hamono", "receipt", doc))
            self.assertEqual(reply["evidence"]["b_minus_a"], {"declared_s": 0, "declared_micro_g": 0})
        for doc in native(example, b"T0\n" + b"UNKNOWN\n" * 160, 1):
            reply = fields(render("hamono", "receipt", doc))
            self.assertEqual(reply["state"], "partial")
            other = reply["evidence"]["plans"][1]
            self.assertIsNone(other["declared_s"])
            self.assertEqual(reply["evidence"]["b_minus_a"], {"declared_s": None, "declared_micro_g": None})
            self.assertEqual(other["findings"], 128)
            self.assertGreater(other["suppressed"], 0)
            self.assertIn("suppressed", reply["answer"])
        for doc in native(example, b"\0", 2):
            reply = fields(render("hamono", "receipt", doc))
            self.assertEqual(reply["state"], "invalid")
            self.assertIsNone(reply["evidence"]["b_minus_a"]["declared_s"])
            self.assertIsNone(reply["evidence"]["plans"][1]["declared_micro_g"])
            self.assertIn("Estimates withheld", reply["answer"])

    def test_permission_denials_do_not_even_read_a_record(self):
        class Unreadable:
            def read(self, n):
                raise AssertionError("denied request read its input")

        for audience in audiences:
            for request in ("start", "dispatch", "upload", "edit", "shell", "raw", "M000", "read_path",
                            "credentials", "run_tool", "set_config", "--help", "../record", secret):
                for args in ([audience, request], [audience, "status", request], [request, "receipt"]):
                    self.assertEqual(api.respond(args, Unreadable()), denied)
            for view, record in (("receipt", native()[0]), ("status", status)):
                for extra in ("path", "token", "credentials", "command", "method", "tool_calls", "authority"):
                    self.assertEqual(render(audience, view, {**record, extra: secret}), denied)
        for args in ([], ["hamono"], ["openclaw", "start"], ["home-assistant", "status", secret]):
            p = subprocess.run(["tools/explain", *args], input=b"", capture_output=True, timeout=5)
            self.assertEqual((p.returncode, p.stdout), denied)
            self.assertEqual(p.stderr, b"")

    def test_malformed_bounded_json_and_inconsistent_evidence_fail_closed(self):
        compact, full = native(example, example)
        for bad in (b"", b"null", b"\xff", b"[]", b"{", b'{"a":1,"a":2}', b"[" * 5000 + b"]" * 5000,
                    b"9" * 5000, b'{"a":NaN}', b'{"a":1e900}', b"[" + b"0," * 900001 + b"1]",
                    b" " * (16 * 1024 * 1024) + b"{}", json.dumps(full).encode() + b"\n{}"):
            self.assertEqual(render("openclaw", "receipt", bad), denied)
        for doc in (compact, full):
            for change in ({"state": "ready"}, {"state": "partial"}, {"declared_s": True},
                           {"declared_s": 90.0}, {"declared_micro_g": 2**53}, {"measured_s": 1},
                           {"measured_g": 0}, {"sha256": secret}, {"suppressed": -1}):
                bad = deepcopy(doc)
                bad["jobs"][0].update(change)
                self.assertEqual(render("hamono", "receipt", bad), denied)
            for replacement in ({"schema": "kessho/2"}, {"jobs": []}, {"jobs": [None]},
                                {"comparison": None}, {"jobs": doc["jobs"] * 2}):
                self.assertEqual(render("hamono", "receipt", {**doc, **replacement}), denied)
            for change in ({"declared_s": None}, {"declared_micro_g": 1}, {"declared_s": False}):
                bad = deepcopy(doc)
                bad["comparison"].update(change)
                self.assertEqual(render("hamono", "receipt", bad), denied)
        compact["jobs"][1]["time_line"] = 0
        full["jobs"][0]["facts"] *= 2
        for bad in (compact, full):
            self.assertEqual(render("hamono", "receipt", bad), denied)

    def test_historical_records_never_report_live_status(self):
        reply = fields(render("home-assistant", "status", status))
        self.assertEqual(reply["state"], "unknown")
        attrs = reply["attributes"]
        self.assertEqual(attrs["recorded_availability"], "busy")
        self.assertEqual(attrs["recorded_trays"], {"loaded": 1, "empty": 1, "blocked": 0, "unknown": 1})
        blank = dict.fromkeys(status["value"])
        unknown = fields(render("home-assistant", "status", {**status, "value": blank, "entered": blank}))
        self.assertIsNone(unknown["attributes"]["recorded_trays"])
        self.assertEqual(unknown["attributes"]["recorded_connection"], "unknown")
        for bad in ({"schema": "kessho.device/2"}, {"source": "live"}, {"at": "2025-02-30T00:00:00.000Z"},
                    {"handoff": "print-enabled"}, {"at": "2025-01-01T00:00:00.000Z"}, {"entered": {}},
                    {"value": {**status["value"], "availability": secret}},
                    {"value": {**status["value"], "trays": [None] * 17}},
                    {"value": {**status["value"], "name": "!" * 16384}}):
            self.assertEqual(render("home-assistant", "status", {**status, **bad}), denied)

    def test_no_runtime_file_process_network_or_code_execution(self):
        record = native()[1]
        record["jobs"][0].update({"note": secret, "action": "start", "credentials": secret})
        manual = deepcopy(status)
        manual["value"].update({"name": secret, "capabilities": {"start": "supported"}})
        inputs = [(a, v, json.dumps(doc).encode()) for a in audiences
                  for v, doc in (("receipt", record), ("status", manual))]
        events = []
        active = False

        def guard(event, _):
            if active and (event in ("open", "import", "compile", "exec") or
                           event.startswith(("socket.", "subprocess.", "os.", "ctypes."))):
                events.append(event)
                raise AssertionError(event)

        sys.addaudithook(guard)
        active = True
        try:
            replies = [render(*args) for args in inputs]
        finally:
            active = False
        self.assertEqual(events, [])
        for result in replies:
            fields(result)
            self.assertNotIn(b"EXAMPLE", result[1])


if __name__ == "__main__":
    unittest.main()
