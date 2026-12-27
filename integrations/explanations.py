"""One explicitly selected, untrusted recording in. One inert JSON view out."""

from datetime import datetime
import json
import math
import re

SCHEMA = "kessho.explanation/1"
AUDIENCES = ("hamono", "openclaw", "home-assistant")
LIMIT = {"receipt": 16 * 1024 * 1024, "status": 16 * 1024}
MAX_OUTPUT = 4096
STATES = ("complete", "partial", "invalid")
SAFE = 2**53 - 1
LINES = 500_000
DENIED = b'{"schema":"kessho.explanation/1","state":"denied","authority":"none"}\n'


def check(condition):
    if not condition:
        raise ValueError()


def distinct(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs))
    return obj


def number(token):
    check(len(token) <= 48)
    value = int(token) if token.lstrip("-").isdigit() else float(token)
    check(math.isfinite(value))
    return value


def parse(raw, limit):
    check(type(raw) is bytes and len(raw) <= limit)
    # Bound Python container expansion even for dense arrays of tiny objects.
    # Counting punctuation inside strings too is intentionally conservative.
    check(sum(raw.count(mark) for mark in (b",", b"[", b"{")) <= 900_000)
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=distinct,
                     parse_constant=number, parse_float=number, parse_int=number)
    check(type(doc) is dict)
    return doc


def integer(value, maximum=SAFE, minimum=0):
    check(type(value) is int and minimum <= value <= maximum)
    return value


def choice(value, options):
    # The returned string is a program constant, never a source label.
    return options[options.index(value)]


def amount(value, scale, signed=False):
    if value is None:
        return "unknown"
    prefix = "-" if value < 0 else "+" if signed and value else ""
    if scale == "s":
        return f"{prefix}{abs(value)} s"
    whole, fraction = divmod(abs(value), 1_000_000)
    grams = f"{whole}.{fraction:06d}".rstrip("0").rstrip(".")
    return f"{prefix}{grams} g"


def estimates(values, signed=False):
    time = amount(values["declared_s"], "s", signed)
    mass = amount(values["declared_micro_g"], "g", signed)
    if signed:
        if time == mass == "unknown":
            return "Neither estimate can be compared. "
        return f"For B minus A the declared time difference is {time} and the mass difference is {mass}. "
    if time == mass == "unknown":
        return "Both slicer estimates are unknown. "
    return f"The slicer's time estimate is {time} and its mass estimate is {mass}. "


def finding_hint(code):
    if code in ("position-gap", "time-gap", "unsupported-arc", "units-unknown"):
        return "Part of the motion could not be resolved. "
    if code in ("unknown-command", "opaque-machine-routine", "inert-config"):
        return "The reader could not establish every command's effects. "
    if code in ("duplicate-fact", "invalid-declaration"):
        return "A slicer declaration is ambiguous or invalid. "
    if code == "firmware-length-limit":
        return "A requested length may exceed firmware limits. "
    if code in ("unknown-extrusion", "unknown-role"):
        return "Material accounting has gaps. "
    return ""


def declaration(job, compact, key, line_key, fact_key):
    if job["state"] == "invalid":
        return None, None
    value = job[key]
    if compact:
        line = integer(job[line_key], LINES)
        check((line == 0) == (value is None))
    elif value is not None:
        matches = [f["line"] for f in job["facts"] if f["key"] == fact_key]
        check(len(matches) == 1)
        line = integer(matches[0], job["lines"], 1)
    if value is None:
        return None, None
    return integer(value), line


def receipt_side(job, side, compact):
    state = choice(job["state"], STATES)
    check(job["measured_s"] is None and job.get("measured_g") is None)
    if state != "invalid":
        check(re.fullmatch("[0-9a-f]{64}", job["sha256"]))
        if not compact:
            integer(job["lines"], LINES)
            check(type(job["facts"]) is list and len(job["facts"]) <= 128)
            check(job["measured_g"] is None)
    findings = job["findings" if compact else "issues"]
    check(type(findings) is list and len(findings) <= 128)
    suppressed = integer(job["suppressed"])
    check(not suppressed or len(findings) == 128)
    check((state == "complete") == (not findings))
    for item in findings:
        integer(item["line"], LINES + 1)
        check(item["severity"] in ("warning", "error"))
    first = (findings[0]["line"] or None) if findings else None
    seconds, time_line = declaration(job, compact, "declared_s", "time_line", "normal_time")
    mass, mass_line = declaration(job, compact, "declared_micro_g", "mass_line", "total_g")
    scope = "unknown"
    if compact and seconds is not None:
        scope = choice(job["time_scope"], ("unknown", "normal mode", "total", "header"))
    data = {"side": side, "analysis": state, "declared_s": seconds, "time_line": time_line,
            "time_scope": scope, "declared_micro_g": mass, "mass_line": mass_line,
            "findings": len(findings), "first_finding_line": first, "suppressed": suppressed}
    text = f"Analysis for {side} is {state}. "
    if state == "invalid":
        text += "Estimates withheld. "
    else:
        text += estimates(data)
    if findings:
        location = f" at line {first}" if first else ""
        text += finding_hint(findings[0]["code"])
        text += f"Review the first finding{location} in the local receipt. "
    if suppressed:
        text += "Further findings were suppressed. "
    return data, text


def receipt(doc):
    compact = doc["schema"] == "kessho.insights/1"
    if compact:
        check(set(doc) == {"schema", "direction", "scope", "jobs", "comparison"})
        check(doc["direction"] == "B - A")
    else:
        check(set(doc) == {"schema", "analyzer", "rules", "scope", "assumptions", "jobs", "comparison"})
        check(doc["schema"] == "kessho/1" and doc["analyzer"] == "Kessho 0.1.0")
        check(doc["rules"] in ("cc2/1", "exports/1", "exports/2"))
    jobs = doc["jobs"]
    check(type(jobs) is list and 1 <= len(jobs) <= 2)
    sides, explanations = zip(*(receipt_side(job, name, compact) for name, job in zip("AB", jobs)))
    state = max((s["analysis"] for s in sides), key=STATES.index)
    text = "Unverified receipt. " + "".join(explanations)
    comparison = doc["comparison"]
    delta = None
    if len(sides) == 2:
        check(type(comparison) is dict and (compact or comparison["direction"] == "B - A"))
        delta = {}
        for key in ("declared_s", "declared_micro_g"):
            a, b = (s[key] for s in sides)
            value = comparison[key]
            if a is None or b is None:
                check(value is None)
            else:
                # Check the signed native value. Never supply a missing delta.
                check(integer(value, SAFE, -SAFE) == b - a)
            delta[key] = value
        text += estimates(delta, True) + "Slicer assumptions may differ. "
    else:
        check(comparison is None)
    text += "Actual duration and usage are unknown. No print authorization."
    return state, {"plans": sides, "b_minus_a": delta}, text


def stamp(value):
    check(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z", value))
    return datetime.fromisoformat(value[:-1])


def status(doc):
    check(set(doc) <= {"schema", "source", "handoff", "id", "revision", "sequence", "parent",
                       "at", "entered", "value"})
    check(doc["schema"] == "kessho.device/1" and doc["source"] == "manual")
    check(doc["handoff"] == "file-export-only")
    at = stamp(doc["at"])
    value, entered = doc["value"], doc["entered"]

    def observation(item, when, allowed):
        if item is None:
            check(when is None)
            return "unknown"
        check(stamp(when) <= at)
        return choice(item, allowed)

    availability = observation(value["availability"], entered["availability"],
                               ("available", "busy", "service", "unavailable", "retired"))
    connection = observation(value["connection"], entered["connection"], ("offline", "connected", "file"))
    trays, times = value["trays"], entered["trays"]
    counts = None
    if trays is not None or times is not None:
        check(type(trays) is list and type(times) is list and len(times) == len(trays) <= 16)
        counts = {"loaded": 0, "empty": 0, "blocked": 0, "unknown": 0}
        for item, when in zip(trays, times):
            counts[observation(item, when, ("loaded", "empty", "blocked"))] += 1
    data = {"recorded_availability": availability, "recorded_connection": connection,
            "recorded_trays": counts}
    listed = "maintenance" if availability == "service" else availability
    seen = "file handoff only" if connection == "file" else connection
    text = (f"An unverified manual entry lists availability as {listed} "
            f"and connection as {seen}. ")
    if counts is not None:
        text += (f"Recorded trays included {counts['loaded']} loaded, {counts['empty']} empty, "
                 f"{counts['blocked']} blocked and {counts['unknown']} unknown. ")
    text += "Entries can be stale. Current printer status is unknown. No print authorization."
    return "unknown", data, text


def respond(args, stream):
    """Admit only a fixed audience and projection before touching the input."""
    try:
        audience, view = args
        check(audience in AUDIENCES and view in LIMIT)
        limit = LIMIT[view]
        doc = parse(stream.read(limit + 1), limit)
        state, data, text = receipt(doc) if view == "receipt" else status(doc)
        result = {"schema": SCHEMA, "audience": audience, "view": view, "state": state,
                  "source": "unverified-recording", "authority": "none"}
        if audience == "hamono":
            result.update(answer=text, evidence=data)
        elif audience == "openclaw":
            result.update(content=[{"type": "text", "text": text}], structuredContent=data)
        else:
            result.update(attributes={"summary": text, **data})
        output = json.dumps(result, separators=(",", ":"), allow_nan=False).encode("ascii") + b"\n"
        check(len(output) <= MAX_OUTPUT)
        return 0, output
    except (KeyError, ValueError, TypeError, RecursionError, OverflowError, OSError):
        return 2, DENIED
