"""Check only the four locally generated binary STL volumes, never user jobs."""
from collections import Counter
from math import isclose
from pathlib import Path
from struct import iter_unpack
from sys import argv


def read(path, expected_volume):
    data = path.read_bytes()
    triangles = int.from_bytes(data[80:84], "little")
    assert 84 + 50 * triangles == len(data) and 0 < triangles < 1000, path
    edges = Counter()
    volume = 0
    for coords in iter_unpack("<12x9f2x", data[84:]):
        a, b, c = (coords[i:i + 3] for i in (0, 3, 6))
        edges.update(((a, b), (b, c), (c, a)))
        volume += sum(a[i] * (b[i - 2]*c[i - 1] - b[i - 1]*c[i - 2]) for i in range(3)) / 6
    assert all(n == edges[y, x] == 1 and x != y for (x, y), n in edges.items()), path
    assert isclose(volume, expected_volume, abs_tol=0.001), (path, volume)
    print(path.name, triangles, "triangles", round(volume, 4), "mm³")
    return {tuple(round(v, 4) for v in p) for p, _ in edges}


if __name__ == "__main__":
    root = Path(argv[1])
    for i, volume in enumerate([1670.4, 110.1069]):
        up = read(root / f"A-{i}.stl", volume)
        edge = read(root / f"B-{i}.stl", volume)
        assert {(x, -z, y + 8) for x, y, z in up} == edge
        assert {z for x, y, z in up} == ({2.4, 3.2} if i else {0, 2.4})
        for points, center in [(up, 128), (edge, 129.6)]:
            assert all(0 < x+128 < 246 and 0 < y+center < 256 and 0 <= z <= 256
                       for x, y, z in points)
            if not i:
                assert min(p[2] for p in points) == 0
