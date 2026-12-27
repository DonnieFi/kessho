"""Exercise the offline preparation handoff with original synthetic inputs."""
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "integrations"))
import preparation as api

TOOL = ROOT / "tools/preparation-receipt"
SAMPLE = (ROOT / "engine/testdata/worked.txt").read_bytes()


def descriptor(name, data, **metadata):
    return dict(file=name, bytes=len(data), sha256=sha256(data).hexdigest(), **metadata)


def analyze(*inputs, studio=False, status=1):
    args = [api.READER, "--json"]
    if studio:
        args += ["--process-details"]
    args += ["-"] if len(inputs) == 1 else ["--pair-stdin", str(len(inputs[0]))]
    result = subprocess.run(args, input=b"".join(inputs), capture_output=True, timeout=10)
    assert result.returncode == status and not result.stderr
    return result.stdout


class Handoff(unittest.TestCase):
    def setUp(self):
        files = TemporaryDirectory()
        self.addCleanup(files.cleanup)
        self.root = Path(files.name)
        (self.root / "out").mkdir()
        self.job = "out/part $(literal).gcode"
        self.wire = analyze(SAMPLE)
        self.request = dict(schema="kessho.preparation/1", current="fit.7",
                            prepared=[self.put(self.job, SAMPLE, revision="fit.7")],
                            receipt=self.put("receipt.json", self.wire, revisions=["fit.7"], variant="cli"))

    def put(self, name, data, **metadata):
        (self.root / name).write_bytes(data)
        return descriptor(name, data, **metadata)

    def check(self, query=None):
        return api.review(self.root, json.dumps(self.request if query is None else query).encode())

    def cli(self, status, query=None):
        raw = json.dumps(self.request if query is None else query).encode()
        run = subprocess.run([TOOL, self.root], input=raw, capture_output=True, timeout=10)
        self.assertEqual(run.returncode, status, run.stdout)
        self.assertFalse(run.stderr)
        self.assertNotIn(bytes(self.root), run.stdout)
        reply = json.loads(run.stdout)
        self.assertEqual(reply["authority"], "read-only")
        return reply

    def test_no_provider_does_not_require_blood_or_a_receipt(self):
        del self.request["receipt"]
        (self.root / "receipt.json").unlink()
        with patch.object(api, "READER", self.root / "missing"), patch.object(api, "native") as reader:
            result = self.check()
            reader.assert_not_called()
        self.assertEqual(result, self.cli(0))
        self.assertEqual(result["status"], "no-provider")
        self.assertIsNone(result["attachment"])
        (self.root / self.job).unlink()
        self.assertEqual(self.cli(2)["reason"], "artifact-unavailable")

    def test_exact_receipt_preserves_partial_evidence_and_never_dispatches(self):
        files = [self.root / self.job, self.root / "receipt.json"]
        for path in files:
            path.chmod(0o400)
            os.utime(path, ns=(1, path.stat().st_mtime_ns))
        before = [p.stat().st_ctime_ns for p in files]
        with patch.object(api.subprocess, "Popen", wraps=subprocess.Popen) as child, \
                patch("socket.socket", side_effect=AssertionError("unexpected network")):
            result = self.check()
        child.assert_called_once()
        self.assertEqual(child.call_args.args[0], [api.READER, "--insights-stream", "-"])
        self.assertEqual(child.call_args.kwargs["env"], {"LANG": "C", "TZ": "UTC"})
        self.assertEqual(result, self.cli(0))
        self.assertEqual(result["status"], "attached")
        self.assertEqual(result["selected"]["sha256"], sha256(SAMPLE).hexdigest())
        summary = result["attachment"]["evidence"]
        self.assertEqual(summary["state"], "partial")
        self.assertIsNone(summary["declared_s"])
        self.assertIsNone(summary["measured_s"])
        self.assertIn(19, [issue["line"] for issue in summary["findings"]])
        self.assertEqual(before, [p.stat().st_ctime_ns for p in files])
        self.assertEqual([p.stat().st_atime_ns for p in files], [1, 1])
        self.assertEqual([p.read_bytes() for p in files], [SAMPLE, self.wire])
        self.assertEqual(set(self.root.rglob("*")), {*files, self.root / "out"})

    def test_both_ordered_inputs_must_be_verified_for_a_pair(self):
        peer = SAMPLE + b"; private marker not for output\n"
        self.request["prepared"].append(self.put("peer.gcode", peer, revision="fit.8"))
        self.request["current"] = "fit.8"
        self.request["receipt"] = self.put("receipt.json", analyze(SAMPLE, peer, studio=True),
                                            revisions=["fit.7", "fit.8"], variant="studio")
        result = self.cli(0)
        self.assertEqual(result["attachment"]["job_index"], 1)
        self.assertEqual(result["attachment"]["evidence"]["sha256"], sha256(peer).hexdigest())
        self.assertNotIn("private marker", json.dumps(result))
        self.request["current"] = "fit.7"
        self.assertEqual(self.check()["attachment"]["job_index"], 0)
        self.request["prepared"].reverse()
        self.assertEqual(self.cli(2)["reason"], "stale-receipt")
        self.request["receipt"]["revisions"].reverse()
        self.assertEqual(self.cli(2)["reason"], "receipt-mismatch")
        (self.root / "peer.gcode").unlink()
        self.assertEqual(self.cli(2)["reason"], "artifact-unavailable")

    def test_recomputed_hashes_cannot_validate_modified_or_foreign_evidence(self):
        altered = json.loads(self.wire)
        altered["jobs"][0]["declared_s"] = 1
        variants = [self.wire + b"\n", self.wire.replace(b"kessho/1", b"kessho/9"),
                    json.dumps(altered).encode(), analyze(SAMPLE + b"; changed"),
                    analyze(SAMPLE, SAMPLE), b"{}"]
        for raw in variants:
            self.request["receipt"] = self.put("receipt.json", raw, revisions=["fit.7"], variant="cli")
            with self.assertRaisesRegex(api.Rejected, "receipt-mismatch"):
                self.check()

    def test_partial_and_complete_are_usable_but_invalid_is_refused(self):
        complete = b"".join(line for line in SAMPLE.splitlines(keepends=True)[:12] if not line.startswith(b"M6211"))
        for data, status in [(complete, 0), (b"\x00broken", 2)]:
            self.request["prepared"] = [self.put(self.job, data, revision="fit.7")]
            self.request["receipt"] = self.put("receipt.json", analyze(data, status=status),
                                                revisions=["fit.7"], variant="cli")
            if status == 0:
                self.assertEqual(self.check()["attachment"]["evidence"]["state"], "complete")
            else:
                self.assertEqual(self.cli(2)["reason"], "unsupported-evidence")

    def test_closed_request_shape_and_independent_revision_checks(self):
        fixtures = [dict(current="formerly-selected"), dict(receipt=None), dict(dispatch=True),
                    dict(receipt={**self.request["receipt"], "revisions": ["fit.6"]}),
                    dict(receipt={**self.request["receipt"], "variant": "--other"}),
                    dict(receipt={**self.request["receipt"], "bytes": api.RECEIPT_LIMIT + 1}),
                    dict(receipt={**self.request["receipt"], "file": self.job}),
                    dict(prepared=[])]
        for change in fixtures:
            with self.assertRaises(api.Rejected):
                self.check({**self.request, **change})
        single = self.request["prepared"][0]
        for update in [{"bytes": True}, {"bytes": api.SLICE_LIMIT + 1}, {"sha256": single["sha256"][:12]},
                       {"bytes": len(SAMPLE)+1}, {"revision": "fit.6"}, {"extra": "private"}]:
            with self.assertRaises(api.Rejected):
                self.check({**self.request, "prepared": [{**single, **update}]})
        raw = json.dumps(self.request).encode()
        for bad in [b"x" * (api.REQUEST_LIMIT + 1), b"\xff", b"[]", b'{"current":"fit.7",' + raw[1:],
                    raw.replace(b'"bytes":', b'"bytes":0, "bytes":')]:
            with self.assertRaises(api.Rejected):
                api.review(self.root, bad)
        for index, code in [("fit.7", "ambiguous-revision"), ("fit.8", "ambiguous-artifact")]:
            extra = self.put("extra.gcode", SAMPLE, revision=index)
            duplicate = dict(current="fit.7", prepared=[single, extra], schema=self.request["schema"])
            with self.assertRaisesRegex(api.Rejected, code):
                self.check(duplicate)

    def test_paths_links_fifo_and_replacements(self):
        original = self.root / self.job
        (self.root / "leaf").symlink_to(original)
        (self.root / "tree").symlink_to(original.parent)
        os.mkfifo(self.root / "pipe")
        for path in ["leaf", "tree/" + original.name, "pipe", "out", "out/../" + self.job,
                     "./" + self.job, "/absolute/file", "https://example.invalid", r"out\part", "missing"]:
            request = deepcopy(self.request)
            request["prepared"][0]["file"] = path
            with self.assertRaises(api.Rejected):
                self.check(request)
        (self.root / "hard").hardlink_to(original)
        with self.assertRaisesRegex(api.Rejected, "unsafe-artifact"):
            self.check()
        (self.root / "hard").unlink()
        path = self.root / "receipt.json"
        path.unlink()
        self.assertEqual(self.cli(2)["reason"], "artifact-unavailable")
        path.symlink_to(original)
        self.assertEqual(self.cli(2)["reason"], "unsafe-artifact")

    def test_either_path_changing_during_replay_invalidates_result(self):
        native = api.native
        for name in [self.job, "receipt.json"]:
            path = self.root / name

            def replace(*args):
                result = native(*args)
                tmp = self.root / "replacement"
                tmp.write_bytes(path.read_bytes())
                tmp.replace(path)
                return result

            with patch.object(api, "native", replace), self.assertRaisesRegex(api.Rejected, "artifact-changed"):
                self.check()
        with patch.object(api, "READER", self.root / "missing"):
            with self.assertRaisesRegex(api.Rejected, "reader-unavailable"):
                self.check()
        with patch.object(api, "monotonic", side_effect=[0, 40]):
            with self.assertRaisesRegex(api.Rejected, "reader-timeout"):
                self.check()


if __name__ == "__main__":
    unittest.main(verbosity=2)
