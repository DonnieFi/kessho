"""Read-only evidence handoff after a caller selects an immutable preparation."""
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import selectors
import stat
import subprocess
from time import monotonic

REQUEST_LIMIT = 16 * 1024
SLICE_LIMIT = 16 * 1024**2
RECEIPT_LIMIT = 256 * 1024**2
SUMMARY_LIMIT = 128 * 1024
READER = Path(__file__).resolve().parents[1] / "build/kessho"
SCHEMA = "kessho.preparation-result/1"


class Rejected(Exception):
    """Only fixed reason codes cross the integration boundary."""


def require(ok, code="invalid-request"):
    if not ok:
        raise Rejected(code)


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate-field")
    return result


def artifact(record, keys, limit):
    require(type(record) is dict and set(record) == {"file", "bytes", "sha256"} | keys)
    name = record["file"]
    require(isinstance(name, str) and name and len(name.encode()) <= 1024 and
            not re.search(r"[\x00-\x1f\x7f:\\]", name) and
            all(part not in {"", ".", ".."} for part in name.split("/")), "invalid-path")
    require(type(record["bytes"]) is int and 0 < record["bytes"] <= limit, "invalid-size")
    require(isinstance(record["sha256"], str) and re.fullmatch("[0-9a-f]{64}", record["sha256"]),
            "invalid-digest")


def decode(raw):
    require(type(raw) is bytes and len(raw) <= REQUEST_LIMIT)
    request = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    fields = {"schema", "current", "prepared"}
    require(type(request) is dict and set(request) in (fields, fields | {"receipt"}))
    require(request["schema"] == "kessho.preparation/1")
    prepared = request["prepared"]
    require(type(prepared) is list and 1 <= len(prepared) <= 2)
    revisions = []
    for item in prepared:
        artifact(item, {"revision"}, SLICE_LIMIT)
        revision = item["revision"]
        require(isinstance(revision, str) and re.fullmatch("[A-Za-z0-9][A-Za-z0-9._-]{0,95}", revision))
        revisions.append(revision)
    require(request["current"] in revisions, "stale-selection")
    if "receipt" in request:
        receipt = request["receipt"]
        artifact(receipt, {"revisions", "variant"}, RECEIPT_LIMIT)
        require(receipt["revisions"] == revisions, "stale-receipt")
        require(receipt["variant"] in ("cli", "studio"))
    else:
        receipt = None
    require(len(set(revisions)) == len(prepared), "ambiguous-revision")
    records = prepared + ([receipt] if receipt else [])
    for key in ("file", "sha256"):
        require(len({item[key] for item in records}) == len(records), "ambiguous-artifact")
    return prepared, revisions.index(request["current"]), receipt


@contextmanager
def regular(root, name):
    # Pin every component. O_PATH lets us reject devices and FIFOs before
    # opening for data, including when an entry changes during lookup.
    path = Path(root).absolute() / name
    require(".." not in path.parts, "invalid-path")
    flags = os.O_PATH | os.O_NOFOLLOW
    fd = os.open("/", flags | os.O_DIRECTORY)
    try:
        for part in path.parts[1:]:
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "unsafe-artifact")
        # Preserve access time for the caller's own files as well as content.
        read_flags = os.O_RDONLY | (os.O_NOATIME if info.st_uid == os.geteuid() else 0)
        with os.fdopen(os.open(f"/proc/self/fd/{fd}", read_flags), "rb") as source:
            yield source
    finally:
        os.close(fd)


def stamp(file):
    info = os.fstat(file.fileno())
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def snapshot(root, record, *, capture=False, previous=None):
    with regular(root, record["file"]) as source:
        identity = stamp(source)
        require(previous is None or identity == previous, "artifact-changed")
        remaining = record["bytes"]
        require(identity[2] == remaining, "size-mismatch")
        digest = sha256()
        data = bytearray()
        while remaining:
            chunk = source.read(min(remaining, 128 * 1024))
            require(chunk, "artifact-changed")
            remaining -= len(chunk)
            digest.update(chunk)
            if capture:
                data.extend(chunk)
        require(not source.read(1) and stamp(source) == identity, "artifact-changed")
        require(digest.hexdigest() == record["sha256"], "digest-mismatch")
        return identity, data


def native(inputs, receipt):
    # The first line is Blood's bounded evidence projection. Hash the rest
    # as it arrives. Untrusted on-disk JSON is never interpreted or rendered.
    args = [READER, "--insights-stream"]
    if receipt["variant"] == "studio":
        args.append("--process-details")
    args.extend(["--pair-stdin", str(len(inputs[0]))] if len(inputs) == 2 else ["-"])
    data = memoryview(b"".join(inputs))
    deadline = monotonic() + 30
    digest = sha256()
    length = 0
    header = bytearray()
    found = False
    try:
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, env={"LANG": "C", "TZ": "UTC"},
                              bufsize=0) as child, selectors.DefaultSelector() as stream:
            try:
                os.set_blocking(child.stdin.fileno(), False)
                stream.register(child.stdin, selectors.EVENT_WRITE)
                stream.register(child.stdout, selectors.EVENT_READ)
                while stream.get_map():
                    left = deadline - monotonic()
                    require(left > 0, "reader-timeout")
                    for key, _ in stream.select(left):
                        if key.fileobj is child.stdin:
                            sent = child.stdin.write(data[:65536])
                            if sent:
                                data = data[sent:]
                            if not data:
                                stream.unregister(child.stdin)
                                child.stdin.close()
                            continue
                        chunk = child.stdout.read(65536)
                        if not chunk:
                            stream.unregister(child.stdout)
                            continue
                        if not found:
                            before, newline, chunk = chunk.partition(b"\n")
                            header.extend(before)
                            require(len(header) <= SUMMARY_LIMIT, "unsupported-evidence")
                            found = bool(newline)
                        length += len(chunk)
                        require(length <= receipt["bytes"], "receipt-mismatch")
                        digest.update(chunk)
                status = child.wait(timeout=max(0, deadline - monotonic()))
            finally:
                if child.poll() is None:
                    child.kill()
    except subprocess.TimeoutExpired as exc:
        raise Rejected("reader-timeout") from exc
    except OSError as exc:
        raise Rejected("reader-unavailable") from exc
    require(status in (0, 1) and found, "unsupported-evidence")
    require(length == receipt["bytes"] and digest.hexdigest() == receipt["sha256"], "receipt-mismatch")
    try:
        summary = json.loads(header)
        require(summary["schema"] == "kessho.insights/1" and len(summary["jobs"]) == len(inputs)
                and (summary["comparison"] is not None) == (len(inputs) == 2), "unsupported-evidence")
        for job, data in zip(summary["jobs"], inputs, strict=True):
            require(job["state"] in ("complete", "partial") and job["sha256"] == sha256(data).hexdigest(),
                    "unsupported-evidence")
        require(status == int(any(job["state"] == "partial" for job in summary["jobs"])), "unsupported-evidence")
    except (ValueError, KeyError, TypeError, RecursionError) as exc:
        raise Rejected("unsupported-evidence") from exc
    return summary


def review(root, raw):
    """Check one preparation snapshot. No receipt field means no provider call."""
    try:
        prepared, index, receipt = decode(raw)
        records = prepared + ([receipt] if receipt else [])
        identities, inputs = [], []
        for item in records:
            identity, data = snapshot(root, item, capture=bool(receipt and item is not receipt))
            identities.append(identity)
            if item is not receipt:
                inputs.append(data)
        selection = [{k: item[k] for k in ("revision", "sha256", "bytes")} for item in prepared]
        attachment = None
        if receipt:
            evidence = native(inputs, receipt)
            attachment = {"sha256": receipt["sha256"], "bytes": receipt["bytes"], "variant": receipt["variant"],
                          "inputs": selection, "job_index": index, "evidence": evidence["jobs"][index],
                          "evidence_schema": evidence["schema"], "scope": evidence["scope"]}
        # Validate the same names and file identities after the provider
        # finishes. A replacement with the same bytes also invalidates this read.
        for item, identity in zip(records, identities, strict=True):
            snapshot(root, item, previous=identity)
        return {"schema": SCHEMA, "status": "attached" if receipt else "no-provider",
                "selected": selection[index], "attachment": attachment, "authority": "read-only"}
    except OSError as exc:
        raise Rejected("artifact-unavailable") from exc
    except (ValueError, KeyError, TypeError, RecursionError) as exc:
        raise Rejected("invalid-request") from exc
