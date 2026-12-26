#!/usr/bin/env python3
"""Vortex-42: an original swept-fin impeller study (not hardware tested).

Units: millimetres. Canonical pose: hub axis +Z, base seated at z=0,
XY centred on the origin. The design is procedural; no external model,
texture, macro or downloaded asset is used.

Run from any directory:
    python3 examples/vortex42.py

Outputs in build/vortex42/ (must not already exist):
    Vortex-42.stl       binary STL, canonical pose (flat, +Z hub)
    Vortex-42-side.stl  binary STL, rotated -90 deg about X and re-seated
    build_info.json     resolved parameters, bounds, counts and transforms
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import manifold3d as mf
import numpy as np

# ---------------------------------------------------------------------------
# Editable design parameters (all millimetres / degrees)
# ---------------------------------------------------------------------------

# Overall
BASE_RADIUS = 21.0              # 42.0 mm diameter
BASE_THICKNESS = 1.8
BASE_BOTTOM_CHAMFER_R = 0.40    # lower rim: 36 deg from vertical (support-free)
BASE_BOTTOM_CHAMFER_Z = 0.55
BASE_TOP_CHAMFER = 0.45         # upper rim, 45 deg

# Hub / centre hole
HOLE_RADIUS = 2.80              # 5.6 mm through hole
HOLE_CHAMFER_RADIUS = 0.30      # bottom mouth: 36.9 deg from vertical
HOLE_CHAMFER_HEIGHT = 0.40
HUB_BARREL_RADIUS = 6.60
HUB_BARREL_START_Z = 3.75       # height where the flared foot meets the barrel
HUB_BARREL_END_Z = 6.85
HUB_CROWN_RADIUS = 5.80
HUB_CROWN_START_Z = 7.60        # end of the 45-odd-degree shoulder
HUB_HEIGHT = 9.20
HUB_TOP_CHAMFER = 0.45
HUB_FLARE_START_RADIUS = 8.80   # tangent to base top at z = BASE_THICKNESS
HUB_FLARE_SEGMENTS = 6          # profile steps for the elliptical cove

# Swept, raked fins
BLADE_COUNT = 11
BLADE_PHASE_DEG = 90.0          # angular position of blade 0 at its root
BLADE_ROOT_RADIUS = 4.60        # buried inside hub; blades emerge smoothly
BLADE_TIP_CENTER_RADIUS = 18.60 # keeps the outer rim land just over 1 mm
BLADE_SWEEP_DEG = -64.0         # clockwise viewed from +Z
BLADE_SWEEP_POWER = 1.50        # radial first near hub, swept toward tip
BLADE_STATIONS = 22
BLADE_Z_ROOT = 8.65
BLADE_Z_TIP = 5.35
BLADE_RAKE_POWER = 1.35         # concave descending ridge line
BLADE_CREST_ROOT = 1.38         # flat top plateau width at hub
BLADE_CREST_BULGE = 0.50        # extra width at mid-span
BLADE_CREST_TAPER = 0.06        # reduction at tip (tip crest = 1.32)
BLADE_TOP_BEVEL = 0.50          # 45 deg bevel, each side, on the crest
BLADE_FOOT_FLARE = 0.20         # extra half-width each side at the foot
BLADE_FOOT_Z = 0.35             # buried in the 1.8 mm base
BLADE_LEAN = 0.80               # top ridge raked forward along the sweep
BLADE_CIRCULAR_STEPS = 64       # radial facet count on circular body


def _profile() -> list[tuple[float, float]]:
    """Closed (radius, z) profile, counter-clockwise in the r-z half-plane."""
    pts: list[tuple[float, float]] = [
        (0.0, 0.0),
        (BASE_RADIUS - BASE_BOTTOM_CHAMFER_R, 0.0),
        (BASE_RADIUS, BASE_BOTTOM_CHAMFER_Z),
        (BASE_RADIUS, BASE_THICKNESS - BASE_TOP_CHAMFER),
        (BASE_RADIUS - BASE_TOP_CHAMFER, BASE_THICKNESS),
        (HUB_FLARE_START_RADIUS, BASE_THICKNESS),
    ]
    # Quarter-ellipse cove: horizontal at the base, vertical at the barrel.
    for k in range(1, HUB_FLARE_SEGMENTS + 1):
        phi = (math.pi / 2) * k / HUB_FLARE_SEGMENTS
        r = HUB_BARREL_RADIUS + (HUB_FLARE_START_RADIUS - HUB_BARREL_RADIUS) * math.cos(phi)
        z = BASE_THICKNESS + (HUB_BARREL_START_Z - BASE_THICKNESS) * math.sin(phi)
        pts.append((r, z))
    pts.extend(
        [
            (HUB_BARREL_RADIUS, HUB_BARREL_END_Z),
            (HUB_CROWN_RADIUS, HUB_CROWN_START_Z),
            (HUB_CROWN_RADIUS, HUB_HEIGHT - HUB_TOP_CHAMFER),
            (HUB_CROWN_RADIUS - HUB_TOP_CHAMFER, HUB_HEIGHT),
            (0.0, HUB_HEIGHT),
        ]
    )
    return pts


def _blade(blade_index: int) -> mf.Manifold:
    """Build one closed swept fin with a beveled crest."""
    phase = math.radians(BLADE_PHASE_DEG) + blade_index * math.tau / BLADE_COUNT
    sweep = math.radians(BLADE_SWEEP_DEG)
    r0 = BLADE_ROOT_RADIUS
    r1 = BLADE_TIP_CENTER_RADIUS
    dr = r1 - r0
    us = np.linspace(0.0, 1.0, BLADE_STATIONS)

    verts: list[list[float]] = []
    for u in us:
        theta = phase + sweep * (u ** BLADE_SWEEP_POWER)
        c, s = math.cos(theta), math.sin(theta)
        r = r0 + dr * u
        cx, cy = r * c, r * s

        dtheta = sweep * BLADE_SWEEP_POWER * (u ** (BLADE_SWEEP_POWER - 1.0))
        dtx = dr * c - r * s * dtheta
        dty = dr * s + r * c * dtheta
        tl = math.hypot(dtx, dty)
        tx, ty = dtx / tl, dty / tl
        nx, ny = -ty, tx  # left of the outward path direction

        z_top = BLADE_Z_TIP + (BLADE_Z_ROOT - BLADE_Z_TIP) * ((1.0 - u) ** BLADE_RAKE_POWER)
        z_shoulder = z_top - BLADE_TOP_BEVEL
        crest = BLADE_CREST_ROOT + BLADE_CREST_BULGE * math.sin(math.pi * u) - BLADE_CREST_TAPER * u
        shoulder = crest + 2.0 * BLADE_TOP_BEVEL
        foot = shoulder + 2.0 * BLADE_FOOT_FLARE

        # Six-point section, left to right on the lower half then back over the top:
        # 0 foot-left, 1 foot-right, 2 shoulder-right, 3 crest-right,
        # 4 crest-left, 5 shoulder-left. Counter-clockwise viewed from +T.
        zs = (BLADE_FOOT_Z, BLADE_FOOT_Z, z_shoulder, z_top, z_top, z_shoulder)
        ws = (-0.5 * foot, 0.5 * foot, 0.5 * shoulder, 0.5 * crest, -0.5 * crest, -0.5 * shoulder)
        for z, w in zip(zs, ws):
            f = (z - BLADE_FOOT_Z) / (z_top - BLADE_FOOT_Z)
            x = cx + nx * w + tx * BLADE_LEAN * f
            y = cy + ny * w + ty * BLADE_LEAN * f
            verts.append([x, y, z])

    faces: list[tuple[int, int, int]] = []
    sec = 6
    for i in range(BLADE_STATIONS - 1):
        a = i * sec
        b = (i + 1) * sec
        for k in range(sec):
            kn = (k + 1) % sec
            # Quad [i,k], [i,k+1], [i+1,k+1], [i+1,k], outward winding.
            faces.append((a + k, a + kn, b + kn))
            faces.append((a + k, b + kn, b + k))
    # End caps: outward-facing fan. The tip (last station) sees the section CCW.
    base = (BLADE_STATIONS - 1) * sec
    for k in range(1, sec - 1):
        faces.append((base, base + k, base + k + 1))
    for k in range(1, sec - 1):
        faces.append((0, k + 1, k))

    mesh = mf.Mesh(
        vert_properties=np.asarray(verts, dtype=np.float32),
        tri_verts=np.asarray(faces, dtype=np.uint32),
    )
    solid = mf.Manifold(mesh)
    if solid.status() != mf.Error.NoError or solid.is_empty():
        raise RuntimeError(f"Blade {blade_index} failed: {solid.status()}")
    return solid


def build():
    profile = _profile()
    body = mf.CrossSection([np.asarray(profile, dtype=np.float64)]).revolve(
        BLADE_CIRCULAR_STEPS
    )
    if body.status() != mf.Error.NoError or body.is_empty():
        raise RuntimeError(f"Body revolve failed: {body.status()}")

    part = body
    for i in range(BLADE_COUNT):
        blade = _blade(i)
        # A blade must be a valid positive-volume shell before union.
        if blade.volume() <= 0.0:
            raise RuntimeError(f"Blade {i} has non-positive volume: {blade.volume()}")
        part = part + blade
        if part.status() != mf.Error.NoError or part.is_empty():
            raise RuntimeError(f"Union failed after blade {i}: {part.status()}")

    # Genuine through hole with bevels at both mouths.
    cut_cyl = mf.Manifold.cylinder(
        HUB_HEIGHT + 2.0,
        HOLE_RADIUS,
        HOLE_RADIUS,
        circular_segments=BLADE_CIRCULAR_STEPS,
    ).translate((0.0, 0.0, -1.0))
    # Extend each chamfer cutter past the outer face by 0.5 mm. This avoids
    # a coplanar cutter cap that can leave a thin lid on the hole mouth.
    ext = 0.5
    cutter_slope = HOLE_CHAMFER_RADIUS / HOLE_CHAMFER_HEIGHT
    cut_bottom = mf.Manifold.cylinder(
        HOLE_CHAMFER_HEIGHT + ext,
        HOLE_RADIUS + HOLE_CHAMFER_RADIUS + cutter_slope * ext,
        HOLE_RADIUS,
        circular_segments=BLADE_CIRCULAR_STEPS,
    ).translate((0.0, 0.0, -ext))
    cut_top = mf.Manifold.cylinder(
        HOLE_CHAMFER_HEIGHT + ext,
        HOLE_RADIUS,
        HOLE_RADIUS + HOLE_CHAMFER_RADIUS + cutter_slope * ext,
        circular_segments=BLADE_CIRCULAR_STEPS,
    ).translate((0.0, 0.0, HUB_HEIGHT - HOLE_CHAMFER_HEIGHT))
    part = part - cut_cyl - cut_bottom - cut_top
    if part.status() != mf.Error.NoError or part.is_empty():
        raise RuntimeError(f"Hole cut failed: {part.status()}")

    # Snap tiny kernel values and verify final topology.
    part = part.simplify(1e-5)
    if part.status() != mf.Error.NoError:
        raise RuntimeError(f"Final simplify failed: {part.status()}")
    mesh = part.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.int64)
    return part, verts, tris, profile


def binary_stl_bytes(vertices: np.ndarray, triangles: np.ndarray, header_text: str) -> bytes:
    """Write an exact, little-endian binary STL with unit face normals."""
    v = np.asarray(vertices, dtype=np.float64)
    t = np.asarray(triangles, dtype=np.int64)
    tri = v[t]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    length = np.linalg.norm(n, axis=1, keepdims=True)
    n = np.divide(n, length, out=np.zeros_like(n), where=length > 0)
    records = np.zeros(
        len(t),
        dtype=[("n", "<f4", (3,)), ("v", "<f4", (3, 3)), ("attr", "<u2")],
    )
    records["n"] = n.astype("<f4")
    records["v"] = tri.astype("<f4")
    header = header_text.encode("ascii", "replace")[:80].ljust(80, b" ")
    if header[:5].lower() == b"solid":
        header = b"binary " + header[7:]
    return header + struct.pack("<I", len(t)) + records.tobytes()


def canonical_metrics(verts, tris, part):
    assert np.all(np.isfinite(verts)), "non-finite vertex"
    return {
        "vertices": int(len(verts)),
        "triangles": int(len(tris)),
        "bounds_min_mm": [round(float(x), 6) for x in verts.min(axis=0)],
        "bounds_max_mm": [round(float(x), 6) for x in verts.max(axis=0)],
        "extents_mm": [round(float(x), 6) for x in (verts.max(axis=0) - verts.min(axis=0))],
        "manifold_volume_mm3": round(float(part.volume()), 6),
        "manifold_surface_area_mm2": round(float(part.surface_area()), 6),
        "manifold_genus": int(part.genus()),
    }


def main() -> None:
    out = Path(__file__).resolve().parents[1] / 'build' / 'vortex42'
    if out.exists() or out.is_symlink():
        raise SystemExit(f"Refusing to overwrite {out}")
    out.mkdir(mode=0o700, parents=True)
    part, verts, tris, profile = build()
    metrics = canonical_metrics(verts, tris, part)

    # Canonical pose: centre XY numerically, keep z seat at zero.
    cxy = 0.5 * (verts[:, :2].min(axis=0) + verts[:, :2].max(axis=0))
    verts = verts - np.array([cxy[0], cxy[1], 0.0])
    verts[:, 2] -= float(verts[:, 2].min())  # exact z=0 seating

    header = "Vortex-42 | Kessho studio demo | mm | +Z hub | canonical | binary STL"
    (out / "Vortex-42.stl").write_bytes(binary_stl_bytes(verts, tris, header))

    # Side pose: Rx(-90) maps (x, y, z) -> (x, z, -y), then centre XY and seat z=0.
    rx = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]])
    side0 = verts @ rx.T
    side_shift = -np.array(
        [
            0.5 * (side0[:, 0].min() + side0[:, 0].max()),
            0.5 * (side0[:, 1].min() + side0[:, 1].max()),
            side0[:, 2].min(),
        ]
    )
    side = side0 + side_shift
    side_header = "Vortex-42 | Kessho studio demo | mm | Rx(-90) | side seated | binary STL"
    (out / "Vortex-42-side.stl").write_bytes(binary_stl_bytes(side, tris, side_header))

    info = {
        "name": "Vortex-42",
        "units": "mm",
        "source": "build_vortex42.py (original procedural design; no external geometry)",
        "parameters": {
            "base_radius_mm": BASE_RADIUS,
            "base_diameter_mm": 2.0 * BASE_RADIUS,
            "base_thickness_mm": BASE_THICKNESS,
            "hole_radius_mm": HOLE_RADIUS,
            "hole_diameter_mm": 2.0 * HOLE_RADIUS,
            "hub_height_mm": HUB_HEIGHT,
            "blade_count": BLADE_COUNT,
            "blade_sweep_deg": BLADE_SWEEP_DEG,
            "blade_top_bevel_mm": BLADE_TOP_BEVEL,
            "blade_lean_mm": BLADE_LEAN,
            "circular_segments": BLADE_CIRCULAR_STEPS,
            "blade_stations": BLADE_STATIONS,
        },
        "profile_rz_mm": [[round(r, 4), round(z, 4)] for r, z in profile],
        "canonical": {
            **metrics,
            "pose": "flat, hub +Z, seated at z=0, XY centred",
            "bounds_after_seating_mm": {
                "min": [round(float(x), 6) for x in verts.min(axis=0)],
                "max": [round(float(x), 6) for x in verts.max(axis=0)],
            },
            "file_bytes": (out / "Vortex-42.stl").stat().st_size,
        },
        "side": {
            "pose": "Rx(-90 deg) applied to canonical geometry, XY centred, min z=0",
            "rotation_deg_x": -90.0,
            "rotation_matrix_row_major": rx.tolist(),
            "rotation_determinant": round(float(np.linalg.det(rx)), 6),
            "translation_after_rotation_mm": [
                0.0 if abs(float(x)) < 1e-12 else round(float(x), 6)
                for x in side_shift
            ],
            "transform": "p_side = Rx(-90) @ p_canonical + translation_after_rotation_mm",
            "bounds_mm": {
                "min": [round(float(x), 6) for x in side.min(axis=0)],
                "max": [round(float(x), 6) for x in side.max(axis=0)],
            },
            "file_bytes": (out / "Vortex-42-side.stl").stat().st_size,
        },
    }
    (out / "build_info.json").write_text(json.dumps(info, indent=2) + "\n")
    print(json.dumps(info["canonical"], indent=2))
    print(json.dumps(info["side"], indent=2))


if __name__ == "__main__":
    main()
