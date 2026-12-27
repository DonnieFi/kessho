"""Replay a bounded, sanitized CC2 fixture. No transport or retained state."""
import json

LIMIT = 128 * 1024
MAX_EVENTS = 256
EXPIRES_MS = 30_000
FIRMWARE = "01.03.02.51"
MAX_CLOCK = 2_147_483_647


class Rejected(ValueError):
    pass


def require(ok, reason="malformed"):
    if not ok:
        raise Rejected(reason)


def shape(value, *keys):
    require(type(value) is dict and set(value) == set(keys))


def integer(value, high, low=0):
    require(type(value) is int and low <= value <= high)
    return value


def unique(pairs):
    data = dict(pairs)
    require(len(data) == len(pairs))
    return data


def number(token):
    require(len(token) <= 10 and token.lstrip("-").isdigit())
    return int(token)


def canvas(reply):
    shape(reply, "error_code", "canvas_info")
    require(integer(reply["error_code"], MAX_CLOCK) == 0, "unavailable")
    info = reply["canvas_info"]
    shape(info, "active_canvas_id", "active_tray_id", "canvas_list")
    # This contract deliberately supports one unit at index zero only.
    integer(info["active_canvas_id"], 0)
    active = integer(info["active_tray_id"], 3, -1)
    units = info["canvas_list"]
    require(type(units) is list and len(units) == 1)
    shape(units[0], "tray_list")
    rows = units[0]["tray_list"]
    require(type(rows) is list and len(rows) == 4)
    trays = [None] * 4
    for row in rows:
        shape(row, "tray_id", "status")
        slot = integer(row["tray_id"], 3)
        require(trays[slot] is None)
        # The documented positive indication is the only load claim.
        trays[slot] = "loaded" if integer(row["status"], 1) == 1 else "unknown"
    if active != -1:
        require(trays[active] == "loaded", "conflict")
    return {"trays": trays, "selection": "none" if active == -1 else "reported",
            "active_tray_id": None if active == -1 else active}


def job(reply):
    shape(reply, "error_code", "machine_status", "print_status")
    require(integer(reply["error_code"], MAX_CLOCK) == 0, "unavailable")
    shape(reply["machine_status"], "status")
    code = reply["machine_status"]["status"]
    # Other machine states have no reviewed mapping. Use null in a sanitized copy.
    if code is not None:
        integer(code, 1, 1)
    details = reply["print_status"]
    shape(details, "current_layer", "print_duration", "remaining_time_sec")
    layer = integer(details["current_layer"], 500_000)
    elapsed = integer(details["print_duration"], 31_536_000)
    estimate = integer(details["remaining_time_sec"], 31_536_000)
    require(code is None or (layer == elapsed == estimate == 0), "conflict")
    return {"machine": "idle" if code == 1 else "unknown", "current_layer": layer,
            "reported_elapsed_s": elapsed, "estimated_remaining_s": estimate}


def unknown(reason):
    return {"state": "unknown", "reason": reason}


def snapshot(source, trays, progress):
    count = sum(record["state"] == "reported" for record in (trays, progress))
    return {"schema": "kessho.cc2-status/1", "source": source, "mode": "offline-replay",
            "verified": False, "current": "unknown", "state": ("unknown", "partial", "reported")[count],
            "canvas": trays, "job": progress}


def timeline(doc):
    shape(doc, "schema", "source", "device", "as_of_ms", "events")
    require(doc["schema"] == "kessho.cc2-recording/1", "unsupported-format")
    device = integer(doc["device"], 128, 1)
    now = integer(doc["as_of_ms"], MAX_CLOCK)
    events = doc["events"]
    require(type(events) is list and len(events) <= MAX_EVENTS)
    common = ("kind", "device", "session", "at_ms")
    previous = -1
    session = 0
    opened = None
    reports = {}
    missing = "unavailable"
    for event in events:
        require(type(event) is dict)
        kind = event["kind"]
        require(integer(event["device"], 128, 1) == device, "different-device")
        epoch = integer(event["session"], MAX_EVENTS, 1)
        at = integer(event["at_ms"], MAX_CLOCK)
        require(previous < at <= now, "clock")
        previous = at
        if kind == "session":
            shape(event, *common, "model", "firmware")
            require(epoch == session + 1, "wrong-session")
            require(event["model"] == "cc2", "unsupported-model")
            require(event["firmware"] == FIRMWARE, "unsupported-firmware")
            # Even a reconnect to the same physical unit loses both readings.
            session, opened = epoch, at
            reports.clear()
            missing = "reconnected" if epoch > 1 else "missing"
            continue
        require(opened is not None and epoch == session, "wrong-session")
        if kind == "unavailable":
            shape(event, *common)
            reports.clear()
            opened = None
            missing = "unavailable"
            continue
        shape(event, *common, "sample_ms", "reply")
        require(kind in ("canvas", "job"))
        sampled = integer(event["sample_ms"], MAX_CLOCK)
        require(opened <= sampled <= at, "clock")
        require(kind not in reports or sampled > reports[kind][0], "repeated-sample")
        data = canvas(event["reply"]) if kind == "canvas" else job(event["reply"])
        reports[kind] = (sampled, data)

    def latest(kind):
        if kind not in reports:
            return unknown(missing)
        sampled, values = reports[kind]
        age = now - sampled
        if age >= EXPIRES_MS:
            return unknown("stale")
        return {"state": "reported", "age_ms": age, **values}

    return latest("canvas"), latest("job")


def replay(raw):
    """Return (exit code, redacted snapshot). Never fall back to a prior report."""
    source = "unknown"
    try:
        require(type(raw) is bytes and len(raw) <= LIMIT)
        doc = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_int=number,
                         parse_constant=number, parse_float=number)
        require(type(doc) is dict)
        if doc["source"] == "synthetic":
            source = "synthetic"
        elif doc["source"] == "sanitized-recording":
            source = "unverified-recording"
        else:
            raise Rejected("unsupported-source")
        return 0, snapshot(source, *timeline(doc))
    except Rejected as error:
        reason = str(error)
    except (KeyError, TypeError, ValueError, RecursionError, OverflowError):
        reason = "malformed"
    return 2, snapshot(source, unknown(reason), unknown(reason))
