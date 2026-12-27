"""Contract and isolation checks for the CC2 fixture reader. All data is synthetic."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integrations"))
from canvas import LIMIT, replay
from canvas_examples import example


def sample(name="fresh"):
    return json.loads(example(name))


def rendered(doc):
    return replay(json.dumps(doc).encode())


def channel(doc, key):
    code, status = rendered(doc)
    assert code == 0
    return status[key]


def structures(value):
    if isinstance(value, dict):
        yield value
        for field in value.values():
            yield from structures(field)
    if isinstance(value, list):
        for field in value:
            yield from structures(field)


class OfflineReplay(unittest.TestCase):
    def rejected(self, doc, reason=None):
        code, result = replay(doc) if isinstance(doc, bytes) else rendered(doc)
        self.assertEqual((code, result["state"], result["current"]), (2, "unknown", "unknown"))
        self.assertEqual(result["canvas"], result["job"])
        self.assertEqual(set(result["job"]), {"state", "reason"})
        self.assertEqual(result["job"]["state"], "unknown")
        self.assertNotIn("PRIVATE", json.dumps(result))
        if reason:
            self.assertEqual(result["job"]["reason"], reason)

    def test_examples_and_cli_exit_codes(self):
        for name, state, code in (("fresh", "reported", 0), ("stale", "unknown", 0),
                                  ("reconnect", "unknown", 0), ("unavailable", "unknown", 0),
                                  ("resumed", "partial", 0), ("wrong-firmware", "unknown", 2),
                                  ("malformed", "unknown", 2)):
            p = subprocess.run(["tools/replay-canvas", "--example", name], input=b"",
                               timeout=4, capture_output=True)
            self.assertEqual((p.returncode, p.stderr), (code, b""))
            out = json.loads(p.stdout)
            self.assertEqual(out["state"], state)
            self.assertEqual(out["source"], "synthetic")
            self.assertEqual(out["current"], "unknown")
            self.assertIs(out["verified"], False)
            self.assertEqual((code, out), replay(example(name)))
        for args in ([], ["--example", "PRIVATE"], ["--stdin", "PRIVATE"], ["--connect", "PRIVATE"]):
            p = subprocess.run(["tools/replay-canvas", *args], input=example("fresh"),
                               timeout=4, capture_output=True)
            self.assertEqual((p.returncode, p.stderr), (2, b""))
            self.assertNotIn(b"PRIVATE", p.stdout)
            self.assertEqual(json.loads(p.stdout)["state"], "unknown")

    def test_expiry_uses_original_samples_and_independent_clocks(self):
        doc = sample()
        doc["as_of_ms"] = 30_699
        self.assertEqual(channel(doc, "canvas")["age_ms"], 29_999)
        doc["as_of_ms"] += 1
        self.assertEqual(channel(doc, "canvas"), {"state": "unknown", "reason": "stale"})
        self.assertEqual(channel(doc, "job")["age_ms"], 29_800)
        doc["as_of_ms"] = 30_900
        doc["events"][2]["at_ms"] = 30_899  # A delayed delivery cannot renew the sample.
        self.assertEqual(channel(doc, "job"), {"state": "unknown", "reason": "stale"})
        doc["events"][2]["sample_ms"] = 30_898
        self.assertEqual(channel(doc, "job")["age_ms"], 2)
        self.assertEqual(channel(doc, "canvas")["state"], "unknown")

    def test_a_source_label_cannot_establish_device_verification(self):
        # Exercise the other input tag on invented data. No private recording is used.
        doc = {**sample(), "source": "sanitized-recording"}
        code, output = rendered(doc)
        self.assertEqual(code, 0)
        self.assertEqual(output["source"], "unverified-recording")
        self.assertEqual(output["current"], "unknown")
        self.assertIs(output["verified"], False)
        doc["events"].append({**doc["events"][1], "at_ms": 1450, "sample_ms": 1350,
                              "reply": {"error_code": 0, "canvas_info": {}}})
        self.rejected(doc, "malformed")

    def test_reconnect_loss_and_invalid_history_cannot_restore_cached_values(self):
        self.assertEqual(channel(sample("resumed"), "job"), {"state": "unknown", "reason": "reconnected"})
        for name in ("unavailable", "reconnect"):
            doc = sample(name)
            doc["events"].append({**doc["events"][1], "at_ms": 1400})
            self.rejected(doc, "wrong-session")
        late = sample("resumed")
        late["events"][-1]["sample_ms"] = 1199
        self.rejected(late, "clock")
        for change, reason in (({}, "repeated-sample"), ({"device": 2}, "different-device"),
                               ({"at_ms": 1000}, "clock"), ({"session": 2}, "wrong-session"),
                               ({"sample_ms": 1301}, "clock"), ({"at_ms": 1600}, "clock")):
            doc = sample()
            doc["events"].append({**doc["events"][2], "at_ms": 1300, **change})
            self.rejected(doc, reason)
        for change, reason in (({"firmware": "PRIVATE"}, "unsupported-firmware"),
                               ({"model": "cc1"}, "unsupported-model"), ({"session": 3}, "wrong-session")):
            doc = sample("resumed")
            doc["events"][3].update(change)
            self.rejected(doc, reason)
        self.assertEqual(channel({**sample(), "events": []}, "canvas")["reason"], "unavailable")

    def test_physical_slot_order_none_idle_and_zero_survive_without_inference(self):
        doc = sample()
        self.assertEqual(channel(doc, "canvas"), {"state": "reported", "age_ms": 800,
                         "trays": ["loaded", "unknown", "loaded", "unknown"],
                         "selection": "reported", "active_tray_id": 2})
        info = doc["events"][1]["reply"]["canvas_info"]
        info["active_tray_id"] = -1
        self.assertEqual(channel(doc, "canvas")["selection"], "none")
        self.assertIsNone(channel(doc, "canvas")["active_tray_id"])
        job = doc["events"][2]["reply"]
        job["machine_status"]["status"] = 1
        self.rejected(doc, "conflict")
        job["print_status"] = dict.fromkeys(job["print_status"], 0)
        self.assertEqual(channel(doc, "job"), {"state": "reported", "age_ms": 600,
                         "machine": "idle", "current_layer": 0, "reported_elapsed_s": 0,
                         "estimated_remaining_s": 0})
        info["active_tray_id"] = 3
        self.rejected(doc, "conflict")

    def test_packet_schema_and_identity_require_exact_types(self):
        for which in (1, 2):
            doc = sample()
            doc["events"][which]["reply"]["error_code"] = 1
            self.rejected(doc, "unavailable")
        for key, value in (("source", "live"), ("schema", "kessho.cc2-recording/2"),
                           ("device", True), ("events", [None] * 257), ("as_of_ms", -1)):
            self.rejected({**sample(), key: value})
        for info_change in ({"active_canvas_id": 1}, {"active_tray_id": True},
                            {"active_tray_id": 4}, {"canvas_list": [None, None]}):
            doc = sample()
            doc["events"][1]["reply"]["canvas_info"].update(info_change)
            self.rejected(doc)
        for row in ({"status": 5}, {"status": False}, {"tray_id": -1}, {"tray_id": 0}):
            doc = sample()
            doc["events"][1]["reply"]["canvas_info"]["canvas_list"][0]["tray_list"][0].update(row)
            self.rejected(doc)
        for field, bad in (("current_layer", -1), ("current_layer", 500001), ("print_duration", 0.0),
                           ("remaining_time_sec", None), ("remaining_time_sec", 31536001)):
            doc = sample()
            doc["events"][2]["reply"]["print_status"][field] = bad
            self.rejected(doc)

    def test_no_extension_can_smuggle_private_data_or_operations(self):
        doc = sample()
        for parent in structures(doc):
            for name in ("raw", "command", "upload", "action", "url", "path", "token", "secret", "serial",
                         "filename", "uuid", "tool", "spool", "metadata", "__proto__"):
                parent[name] = {"PRIVATE": "PRIVATE"}
                self.rejected(doc, "malformed")
                del parent[name]
        for raw in (b"", b"null", b"\xff", b"\x1f\x8b", b"[" * 2000 + b"]" * 2000,
                    b" " * LIMIT + example("fresh"), example("fresh") + b"{}",
                    example("fresh").replace(b'"device": 1', b'"device": 1, "device": 1', 1),
                    example("fresh").replace(b"387", b"NaN"), example("fresh").replace(b"387", b"9" * 500)):
            self.rejected(raw)

    def test_no_transport_storage_callbacks_or_processes_during_replay(self):
        calls = []
        active = False

        def guard(event, _):
            if active and (event in ("open", "import", "compile", "exec") or
                           event.startswith(("os.", "subprocess.", "socket.", "ctypes."))):
                calls.append(event)
                raise AssertionError(event)

        docs = [example(name) for name in ("fresh", "malformed", "stale", "reconnect")]
        sys.addaudithook(guard)
        active = True
        try:
            for raw in docs:
                replay(raw)
        finally:
            active = False
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
