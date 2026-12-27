"""Hand-authored synthetic status fixtures. No device data or external files."""
import json

NAMES = ("fresh", "stale", "unavailable", "reconnect", "resumed", "wrong-firmware", "malformed")


def example(name):
    if name not in NAMES:
        return b""
    opening = {"kind": "session", "device": 1, "session": 1, "at_ms": 0,
               "model": "cc2", "firmware": "01.03.02.51"}
    trays = [{"tray_id": 2, "status": 1}, {"tray_id": 1, "status": 0},
             {"tray_id": 0, "status": 1}, {"tray_id": 3, "status": 0}]
    canvas = {"kind": "canvas", "device": 1, "session": 1, "at_ms": 800, "sample_ms": 700,
              "reply": {"error_code": 0, "canvas_info": {"active_canvas_id": 0, "active_tray_id": 2,
                                                         "canvas_list": [{"tray_list": trays}]}}}
    job = {"kind": "job", "device": 1, "session": 1, "at_ms": 1000, "sample_ms": 900,
           "reply": {"error_code": 0, "machine_status": {"status": None},
                     "print_status": {"current_layer": 16, "print_duration": 387, "remaining_time_sec": 510}}}
    events = [opening, canvas, job]
    if name == "unavailable":
        events.append({"kind": "unavailable", "device": 1, "session": 1, "at_ms": 1200})
    if name in ("reconnect", "resumed"):
        events.append({**opening, "session": 2, "at_ms": 1200})
    if name == "resumed":
        events.append({**canvas, "session": 2, "sample_ms": 1300, "at_ms": 1400})
    if name == "wrong-firmware":
        opening["firmware"] = "unsupported"
    if name == "malformed":
        trays[0]["tray_id"] = 0  # Duplicate slot, ambiguous report.
    return json.dumps({"schema": "kessho.cc2-recording/1", "source": "synthetic", "device": 1,
                       "as_of_ms": 31_000 if name == "stale" else 1500, "events": events}).encode()
