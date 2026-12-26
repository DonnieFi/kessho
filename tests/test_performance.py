"""Synthetic positive and negative controls for the offline performance gate."""
from pathlib import Path
import json
from tempfile import TemporaryDirectory
import unittest

from performance import NATIVE, SCENES, check


def native(moves):
    size, digest = NATIVE[moves][:2]
    sample = dict(seconds=size/2**20/10, MiB_s=10, rss_KiB=20000)
    return dict(moves=moves, sha256=digest, bytes=size, samples=[sample.copy() for _ in range(5)],
                peak_KiB=20000, MiB_s_min_median_max=[10]*3,
                output="a"*64, output_bytes=300*moves)


def viewer(layers, webgl):
    size, digest, line = SCENES[layers]
    row = dict(cpu="test", system_bytes=2**34, chrome="159", node="26",
               layers=layers, moves=layers*256, bytes=size, sha256=digest,
               webgl=webgl, line=line if webgl else 10, launch_ms=100,
               first_view_ms=800, pick_ms=50, source_ms=30,
               rss_samples_s_kib=[[0, 500], [.1, 1048576]], sample_peak_kib=1048576)
    if webgl:
        row.update(renderer="test", frames_ms=[25]*24, median_ms=25, p95_ms=25,
                   restore_ms=1000, pick_mode="full" if layers == 4 else "sampled",
                   draw_count=1024 if layers == 4 else 1200)
    return row


class PerformanceTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.native = dict(binary="b"*64, cases=[native(1024), native(99000)])
        self.views = [viewer(n, gl) for n in (4, 384) for gl in (True, False)]

    def write(self, name="run"):
        path = self.root / name
        path.mkdir(exist_ok=True)
        (path / "native-bench.json").write_text(json.dumps(self.native))
        (path / "view-bench.jsonl").write_text("".join(json.dumps(v)+"\n" for v in self.views))
        return path

    def test_inclusive_budgets(self):
        self.views[0].update(launch_ms=6000, first_view_ms=3000, pick_ms=1000,
                             source_ms=2000, restore_ms=2000, frames_ms=[67]*22 + [150]*2,
                             median_ms=67, p95_ms=150, sample_peak_kib=2621440,
                             rss_samples_s_kib=[[0, 200], [.1, 2621440]])
        check(self.write())

    def test_missing_or_duplicate_scene(self):
        self.views.pop()
        with self.assertRaisesRegex(ValueError, "scenes"):
            check(self.write())
        self.views.append(self.views[0])
        with self.assertRaisesRegex(ValueError, "scenes"):
            check(self.write())

    def test_identity_and_view_limits(self):
        for change, reason in [
            (dict(line=49671), "line"), (dict(sha256="0"*64), "sha256"),
            (dict(pick_mode="full"), "pick_mode"), (dict(restore_ms=2001), "restore_ms"),
            (dict(first_view_ms=float('nan')), "first_view_ms"),
            (dict(frames_ms=[25]*22+[155]*2, p95_ms=155), "p95_ms"),
            (dict(frames_ms=[25]*22+[155]*2), "p95_ms"),
            (dict(frames_ms=[25]*23), "frames"),
            (dict(sample_peak_kib=2621441, rss_samples_s_kib=[[0,1],[.1,2621441]]), "peak"),
        ]:
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, reason):
                self.views[2] = viewer(384, True) | change
                check(self.write())

    def test_native_cost_from_raw_samples(self):
        large = self.native['cases'][1]
        for sample in large['samples']:
            sample.update(seconds=large['bytes']/2**20/2, MiB_s=2)
        large['MiB_s_min_median_max'] = [2]*3
        with self.assertRaisesRegex(ValueError, "MiB_s"):
            check(self.write())

    def test_reject_stale_summary(self):
        self.native['cases'][0]['MiB_s_min_median_max'][2] = 11
        with self.assertRaisesRegex(ValueError, "MiB_s summary"):
            check(self.write())

    def test_reject_mixed_restore_methods(self):
        base = self.write("base")
        self.views[0]['restore_basis'] = 'idle-all-paths'
        with self.assertRaisesRegex(ValueError, "restore_basis"):
            check(self.write(), base)

    def test_reject_misreported_memory(self):
        self.native['cases'][0]['samples'][0]['rss_KiB'] *= 10
        with self.assertRaisesRegex(ValueError, "peak"):
            check(self.write())

    def test_local_comparison(self):
        base = self.write("base")
        self.views[2]['restore_ms'] = 1100
        check(self.write(), base)
        self.views[2]['restore_ms'] = 1700
        with self.assertRaisesRegex(ValueError, "restore_ms"):
            check(self.write(), base)
        self.views[2].update(restore_ms=1100, renderer="different")
        with self.assertRaisesRegex(ValueError, "renderer"):
            check(self.write(), base)

    def test_unmatched_native_output(self):
        base = self.write("base")
        self.native['cases'][0]['output'] = "c"*64
        with self.assertRaisesRegex(ValueError, "output"):
            check(self.write(), base)


if __name__ == '__main__':
    unittest.main()
