"""
MONTAILLOU TABLETOP RPG — Extra Pyrenean Nature & Riverside 3D Terrain Props (Blender 5.2.1)

Builds, exports (.glb + WebGL2 mobile .json), and renders 4-angle studio QA sheets for:
  1. terrain_autumn_birch  — Golden Autumn Birch & Mossy Fallen Log (~2.6x2.2, H ~3.25)
  2. terrain_river_rowboat — Moored Wooden Rowboat & River Dock (~3.0x1.8, H ~1.15)
  3. terrain_cliff_arch    — Natural Pyrenean Limestone Cliff Arch (~3.6x2.0, H ~3.25, arch ~1.7W x 2.1H)

Scale: 1.0 Blender unit = 1 tactical tile (hero height ~1.65–1.85 units).
All pieces grounded cleanly at Z=0 with hand-painted tabletop wash/drybrush/AO.
Supports CLI filtering via `-- <asset_id>`.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from fantasy_shared import (
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    clear_scene,
    export_and_verify_terrain,
    link_obj,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
    set_smooth,
    solidify_and_apply,
)


def log_scene_bounds(label, objs):
    """Print exact world bounding box dimensions for precision scale QA."""
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            w = mw @ v.co
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn
    print(f"[BOUNDS] {label}: X={sz.x:.2f} [{mn.x:.2f}..{mx.x:.2f}], Y={sz.y:.2f} [{mn.y:.2f}..{mx.y:.2f}], Z={sz.z:.2f} [{mn.z:.2f}..{mx.z:.2f}]")


# ---------------------------------------------------------------------------
# Shared Handcrafted Nature & Diorama Sculpting Helpers
# ---------------------------------------------------------------------------

def add_craggy_rock(name, center, radii, mat, rot_mat3=None, seed=1, subdivs=2, strata=0.14, flat_base=True, sink=0.0):
    """
    Sculpt a crisp, faceted Pyrenean limestone/slate boulder or cliff crag with planar
    cleavage facets and clean sedimentary strata (NEVER a smooth stretched sphere!).
    """
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)

    planes = []
    for _ in range(5):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.5, 1.0))).normalized()
        cut = rng.uniform(0.64, 0.88)
        planes.append((d, cut))

    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    p3 = rng.uniform(0, 6.28)

    for v in bm.verts:
        p = v.co.copy()
        for d, cut in planes:
            proj = p.dot(d)
            if proj > cut:
                p -= d * ((proj - cut) * 0.72)
        n1 = math.sin(p.x * 3.8 + p1) * math.cos(p.y * 3.5 + p2)
        n2 = math.sin(p.z * 6.2 + p.x * 1.8 + p3) * strata
        disp = 1.0 + 0.13 * n1 + n2
        p *= disp

        p.x *= radii[0]
        p.y *= radii[1]
        if flat_base:
            z_norm = max(0.0, p.z * 0.5 + 0.5)
            p.z = max(-sink, (z_norm ** 0.92) * radii[2] * 1.12 - sink)
            if p.z < 0.03:
                p.x *= 1.06
                p.y *= 1.06
        else:
            p.z *= radii[2]
        v.co = p

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_karst_strata_slab(name, center, dims, mat, rot_mat3=None, seed=1, taper_top=0.88, bevel_amt=0.06):
    """
    Sculpt an angular, flat-topped stratified Pyrenean karst limestone rock block with
    fractured chamfered edges and subtle geological shear (ideal for stepped cliff arches!).
    """
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True)

    wx, wy, wz = dims
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in bm.verts:
        p = v.co.copy()
        # Slight upward taper for authentic stepped limestone shelf stability
        t_z = p.z + 0.5  # 0 at bottom, 1 at top
        tap = 1.0 + (taper_top - 1.0) * t_z
        # Crisp angular rock fracture offsets along side faces
        jx = 0.10 * math.sin(p.y * 5.0 + p.z * 4.0 + p1) + rng.uniform(-0.045, 0.045)
        jy = 0.10 * math.cos(p.x * 5.0 - p.z * 3.5 + p2) + rng.uniform(-0.045, 0.045)
        jz = 0.06 * math.sin(p.x * 4.5 + p.y * 4.5 + p1) + rng.uniform(-0.03, 0.03)
        p.x = (p.x * tap + jx) * wx
        p.y = (p.y * tap + jy) * wy
        p.z = (p.z + jz) * wz
        v.co = p

    if bevel_amt > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel_amt, segments=1, affect='EDGES', clamp_overlap=True)

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_moss_cap(name, center, rx, ry, height, mat, seed=11, rot_z=0.0, subdivs=2):
    """Organic bumpy moss pad / cushion that hugs rocks, logs, or forest floor."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in bm.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + 0.22 * math.sin(ang * 3.0 + p1) + 0.14 * math.cos(ang * 5.0 + p2)
        p.x *= rx * lobe
        p.y *= ry * lobe
        if p.z < 0.0:
            p.z *= height * 0.18
        else:
            bump = 1.0 + 0.25 * math.sin(p.x * 9.0 + p1) * math.cos(p.y * 9.0 + p2)
            p.z = (p.z ** 0.78) * height * bump
        v.co = p
    rm = rot_deg(0, 0, rot_z).to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_ground_turf_pad(name, center, rx, ry, height, mat, seed=5):
    """Subtle irregular low earthy diorama pad tapering smoothly to Z=0 at its edges."""
    rng = random.Random(seed)
    bm = bmesh.new()
    segs = 28
    rings_t = [0.0, 0.35, 0.70, 0.92, 1.0]
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)

    center_top = bm.verts.new(Vector((0.0, 0.0, height)))
    center_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))

    ring_verts = []
    for ri, t in enumerate(rings_t[1:]):
        rv = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lobe = (
                1.0
                + 0.12 * math.sin(a * 3.0 + p1)
                + 0.08 * math.cos(a * 5.0 + p2)
                + 0.05 * math.sin(a * 7.0 + p3)
            )
            px = math.cos(a) * rx * t * lobe
            py = math.sin(a) * ry * t * lobe
            if ri == len(rings_t) - 2:
                pz = 0.0
            else:
                z_prof = math.cos(t * math.pi * 0.5) ** 0.85
                pz = height * z_prof * (0.90 + 0.16 * math.sin(a * 4.0 + p2))
            rv.append(bm.verts.new(Vector((px, py, max(0.0, pz)))))
        ring_verts.append(rv)

    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_top, ring_verts[0][k], ring_verts[0][nk]))
    for ri in range(len(ring_verts) - 1):
        ra, rb = ring_verts[ri], ring_verts[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    outer = ring_verts[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_bot, outer[nk], outer[k]))

    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)), verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_grass_tuft(bm, pos, height=0.14, spread=0.09, blades=7, seed=1):
    """Add a sculpted 3D grass tuft with curved blades into an existing bmesh."""
    rng = random.Random(seed)
    base = Vector(pos)
    for i in range(blades):
        a = (2.0 * math.pi * i / blades) + rng.uniform(-0.35, 0.35)
        h = height * rng.uniform(0.68, 1.18)
        w = max(0.012, height * 0.13)
        lean = spread * rng.uniform(0.55, 1.15)
        bdir = Vector((math.cos(a), math.sin(a), 0.0))
        sdir = Vector((-math.sin(a), math.cos(a), 0.0))
        p0 = base + bdir * (spread * 0.12) - sdir * w
        p1 = base + bdir * (spread * 0.12) + sdir * w
        pm0 = base + bdir * (lean * 0.48) - sdir * (w * 0.62) + Vector((0, 0, h * 0.56))
        pm1 = base + bdir * (lean * 0.48) + sdir * (w * 0.62) + Vector((0, 0, h * 0.56))
        pt = base + bdir * lean + Vector((0, 0, h))
        v0, v1, vm0, vm1, vt = (bm.verts.new(p) for p in (p0, p1, pm0, pm1, pt))
        bm.faces.new((v0, v1, vm1, vm0))
        bm.faces.new((vm0, vm1, vt))


def add_fern_cluster(bm, center, scale=1.0, fronds=7, seed=1):
    """Add a lush arched alpine forest fern rosette with 3D diamond-segmented drooping fronds."""
    rng = random.Random(seed)
    c = Vector(center)
    for fi in range(fronds):
        a = (2.0 * math.pi * fi / fronds) + rng.uniform(-0.22, 0.22)
        f_len = rng.uniform(0.24, 0.34) * scale
        f_w = rng.uniform(0.068, 0.092) * scale
        arch_h = rng.uniform(0.11, 0.17) * scale
        rad_dir = Vector((math.cos(a), math.sin(a), 0.0))
        side_dir = Vector((-math.sin(a), math.cos(a), 0.0))

        ts = [0.0, 0.24, 0.52, 0.78, 1.0]
        ws = [0.16, 0.85, 1.0, 0.58, 0.0]
        zs = [0.01, 0.68, 1.0, 0.78, 0.34]
        rows = []
        for t, wf, zf in zip(ts, ws, zs):
            spine = c + rad_dir * (f_len * t) + Vector((0, 0, arch_h * zf))
            if wf <= 1e-4:
                rows.append([bm.verts.new(spine)])
            else:
                v_l = bm.verts.new(spine - side_dir * (f_w * wf) + Vector((0, 0, -0.008 * scale)))
                v_m = bm.verts.new(spine + Vector((0, 0, 0.009 * scale)))
                v_r = bm.verts.new(spine + side_dir * (f_w * wf) + Vector((0, 0, -0.008 * scale)))
                rows.append([v_l, v_m, v_r])
        for ri in range(len(rows) - 2):
            ra, rb = rows[ri], rows[ri + 1]
            bm.faces.new((ra[0], ra[1], rb[1], rb[0]))
            bm.faces.new((ra[1], ra[2], rb[2], rb[1]))
        rl = rows[-2]
        vt = rows[-1][0]
        bm.faces.new((rl[0], rl[1], vt))
        bm.faces.new((rl[1], rl[2], vt))


def _add_leaf_cluster(bm, center, rx, ry, rz, seed=1, airiness=0.22):
    """Add a sculpted bumpy multi-lobed foliage bough cluster (NEVER a smooth sphere!)."""
    rng = random.Random(seed)
    sub = bmesh.new()
    bmesh.ops.create_icosphere(sub, subdivisions=2, radius=1.0)
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in sub.verts:
        p = v.co.copy()
        n = (
            airiness * math.sin(p.x * 5.2 + p1) * math.cos(p.y * 4.8 + p2)
            + (airiness * 0.75) * math.sin(p.z * 6.0 - p.x * 3.5 + p3)
            + (airiness * 0.48) * math.cos((p.x + p.y) * 7.5 + p1)
        )
        f = 1.0 + n
        p.x *= rx * f
        p.y *= ry * f
        if p.z < 0.0:
            p.z *= rz * 0.72 * f
        else:
            p.z *= rz * 1.08 * f
        v.co = p + Vector(center)

    vmap = [bm.verts.new(v.co) for v in sub.verts]
    for f in sub.faces:
        bm.faces.new([vmap[v.index] for v in f.verts])
    sub.free()


def _build_pine_bough_frond(bm, root_pt, yaw_rad, length, width, droop, curl_up, thick, rng, wind_vec=None):
    """
    Sculpt a jagged drooping evergreen pine bough frond with serrated lateral sub-frond lobes.
    Optional wind_vec bends tips naturally downwind (for alpine cliff saplings!).
    """
    fwd = Vector((math.cos(yaw_rad), math.sin(yaw_rad), 0.0))
    side = Vector((-math.sin(yaw_rad), math.cos(yaw_rad), 0.0))
    up = Vector((0.0, 0.0, 1.0))

    ts =     [0.00, 0.16, 0.30, 0.46, 0.62, 0.78, 0.90, 1.00]
    w_mult = [0.30, 0.96, 0.66, 1.04, 0.64, 0.82, 0.36, 0.00]
    h_mult = [1.00, 0.88, 0.78, 0.70, 0.56, 0.44, 0.28, 0.00]

    rings = []
    for i, (t, wm, hm) in enumerate(zip(ts, w_mult, h_mult)):
        z_curve = -droop * (t ** 1.35) + curl_up * (max(0.0, t - 0.62) ** 1.8) * 3.2
        sway = math.sin(t * 4.5 + yaw_rad) * width * 0.06
        w_off = (wind_vec * (t ** 1.5)) if wind_vec is not None else Vector((0.0, 0.0, 0.0))
        c_pt = root_pt + fwd * (length * t) + side * sway + up * z_curve + w_off
        if i == len(ts) - 1:
            rings.append([bm.verts.new(c_pt)])
            continue
        jw_l = width * wm * rng.uniform(0.88, 1.14)
        jw_r = width * wm * rng.uniform(0.88, 1.14)
        th = thick * hm
        v_top = bm.verts.new(c_pt + up * (th * 0.68))
        v_r   = bm.verts.new(c_pt + side * jw_r - up * (th * 0.38))
        v_bot = bm.verts.new(c_pt - up * (th * 0.52))
        v_l   = bm.verts.new(c_pt - side * jw_l - up * (th * 0.38))
        rings.append([v_top, v_r, v_bot, v_l])

    r0 = rings[0]
    bm.faces.new((r0[0], r0[3], r0[2], r0[1]))
    for ri in range(len(rings) - 2):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    rl = rings[-2]
    vt = rings[-1][0]
    for k in range(4):
        nk = (k + 1) % 4
        bm.faces.new((rl[k], rl[nk], vt))


# ---------------------------------------------------------------------------
# PIECE 1: terrain_autumn_birch (Golden Autumn Birch & Mossy Fallen Log)
# ---------------------------------------------------------------------------

def _add_birch_striations(bm_dark, spine_pts, spine_rads, rng, count=16, min_t=0.14, max_t=0.90):
    """
    Add sleek, crisp horizontal dark-charcoal birch bark lenticel dashes hugging a curved
    white birch trunk. Cleanly offset (+0.006..+0.009) so they NEVER Z-fight or bulge!
    """
    n_seg = len(spine_pts) - 1
    for i in range(count):
        tf = min_t + (max_t - min_t) * ((i + 0.5) / count) + rng.uniform(-0.022, 0.022)
        tf = max(min_t, min(max_t, tf))
        f_idx = tf * n_seg
        idx = min(n_seg - 1, int(f_idx))
        lt = f_idx - idx
        p_c = spine_pts[idx].lerp(spine_pts[idx + 1], lt)
        r_c = spine_rads[idx] * (1.0 - lt) + spine_rads[idx + 1] * lt
        tang = (spine_pts[idx + 1] - spine_pts[idx]).normalized()

        ref = Vector((0.0, 1.0, 0.0)) if abs(tang.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        ax = (ref - tang * ref.dot(tang)).normalized()
        ay = tang.cross(ax).normalized()

        # Staggered horizontal lenticel dashes (75..155 degrees) — authentic silver birch look!
        start_a = (i * 2.15) + rng.uniform(-0.4, 0.4)
        arc_span = math.radians(rng.uniform(80.0, 155.0))
        band_h = rng.uniform(0.016, 0.030) * (0.85 + 0.35 * (1.0 - tf))
        r_in = r_c - 0.002
        r_out = r_c + rng.uniform(0.007, 0.010)
        n_arc = 6

        ring_lo_in, ring_hi_in = [], []
        ring_lo_out, ring_hi_out = [], []
        for k in range(n_arc + 1):
            tk = k / float(n_arc)
            a = start_a + arc_span * tk
            taper = math.sin(tk * math.pi) ** 0.55
            rad_dir = ax * math.cos(a) + ay * math.sin(a)
            hh = band_h * 0.5 * (0.30 + 0.70 * taper)
            ro = r_in + (r_out - r_in) * (0.25 + 0.75 * taper)
            ring_lo_in.append(bm_dark.verts.new(p_c + rad_dir * r_in - tang * hh))
            ring_hi_in.append(bm_dark.verts.new(p_c + rad_dir * r_in + tang * hh))
            ring_lo_out.append(bm_dark.verts.new(p_c + rad_dir * ro - tang * hh))
            ring_hi_out.append(bm_dark.verts.new(p_c + rad_dir * ro + tang * hh))

        for k in range(n_arc):
            bm_dark.faces.new((ring_lo_out[k], ring_lo_out[k + 1], ring_hi_out[k + 1], ring_hi_out[k]))
            bm_dark.faces.new((ring_hi_in[k], ring_hi_out[k], ring_hi_out[k + 1], ring_hi_in[k + 1]))
            bm_dark.faces.new((ring_lo_out[k], ring_lo_in[k], ring_lo_in[k + 1], ring_lo_out[k + 1]))
        bm_dark.faces.new((ring_lo_in[0], ring_lo_out[0], ring_hi_out[0], ring_hi_in[0]))
        bm_dark.faces.new((ring_lo_out[-1], ring_lo_in[-1], ring_hi_in[-1], ring_hi_out[-1]))


def build_birch_tree(prefix, base_xy, height, lean_xy, mat_white, mat_dark, seed=1):
    """
    Build a slender white-barked Pyrenean birch tree with dark fissured basal collar,
    graceful upward-forking pale branches, and sleek horizontal dark bark striations.
    """
    rng = random.Random(seed)
    bx, by = base_xy
    lx, ly = lean_xy
    objs = []

    bm_white = bmesh.new()
    bm_dark = bmesh.new()

    n_seg = 10
    pts = []
    rads = []
    base_r = height * 0.036
    for i in range(n_seg):
        t = i / float(n_seg - 1)
        sway_x = math.sin(t * math.pi * 1.45 + seed * 0.7) * 0.055 * (t ** 0.75)
        sway_y = math.cos(t * math.pi * 1.25 - seed * 0.5) * 0.042 * (t ** 0.75)
        wx = bx + lx * (t ** 1.15) + sway_x
        wy = by + ly * (t ** 1.15) + sway_y
        wz = -0.02 + height * 0.76 * t
        pts.append(Vector((wx, wy, wz)))
        flare = 1.48 if i == 0 else (1.14 if i == 1 else 1.0)
        rads.append(max(0.022, base_r * (1.0 - 0.70 * (t ** 0.82)) * flare))

    loft_tube(bm_white, pts, rads, segs=10, cap_start=True, cap_end=True)

    # Dark rough fissured basal bark collar & flaring roots
    collar_pts = [pts[0], pts[0].lerp(pts[1], 0.65), pts[1].lerp(pts[2], 0.30)]
    collar_rads = [rads[0] + 0.012, rads[1] + 0.009, rads[1] * 0.94]
    loft_tube(bm_dark, collar_pts, collar_rads, segs=10, cap_start=True, cap_end=True)

    for ri in range(4):
        ra = (2.0 * math.pi * ri / 4.0) + rng.uniform(-0.30, 0.30)
        rlen = base_r * rng.uniform(2.8, 3.8)
        rdir = Vector((math.cos(ra), math.sin(ra), 0.0))
        r_pts = [
            Vector((bx, by, height * 0.065)) + rdir * (base_r * 0.55),
            Vector((bx, by, height * 0.030)) + rdir * (rlen * 0.55),
            Vector((bx, by, -0.015)) + rdir * rlen,
        ]
        loft_tube(bm_dark, r_pts, [base_r * 0.50, base_r * 0.32, base_r * 0.14], segs=6)

    # Crisp horizontal dark birch bark lenticel dashes
    _add_birch_striations(bm_dark, pts, rads, rng, count=18 if height > 2.8 else 14, min_t=0.14, max_t=0.90)

    # Graceful ascending white birch limbs & forks
    n_limbs = 5 if height > 2.8 else 4
    for bi in range(n_limbs):
        t_start = rng.uniform(0.54, 0.88) if bi < n_limbs - 1 else 0.95
        f_idx = t_start * (n_seg - 1)
        idx = min(n_seg - 2, int(f_idx))
        lt = f_idx - idx
        p0 = pts[idx].lerp(pts[idx + 1], lt)
        r0 = max(0.020, (rads[idx] * (1.0 - lt) + rads[idx + 1] * lt) * 0.68)

        ang = (2.0 * math.pi * bi / n_limbs) + rng.uniform(-0.30, 0.30) + seed * 0.3
        spread = height * rng.uniform(0.17, 0.26) if bi < n_limbs - 1 else height * 0.08
        rise = height * rng.uniform(0.19, 0.28)
        bdir = Vector((math.cos(ang), math.sin(ang), 0.0))

        pm = p0 + bdir * (spread * 0.54) + Vector((0, 0, rise * 0.56))
        pe = p0 + bdir * spread + Vector((0, 0, rise))
        loft_tube(bm_white, [p0, pm, pe], [r0, r0 * 0.62, max(0.012, r0 * 0.34)], segs=7)

        ang2 = ang + rng.choice([-1.0, 1.0]) * rng.uniform(0.45, 0.82)
        bdir2 = Vector((math.cos(ang2), math.sin(ang2), 0.0))
        pf = pm + bdir2 * (spread * 0.58) + Vector((0, 0, rise * 0.42))
        loft_tube(bm_white, [pm, pm.lerp(pf, 0.5) + Vector((0, 0, 0.03)), pf], [r0 * 0.52, r0 * 0.34, 0.011], segs=5)

        _add_birch_striations(bm_dark, [p0, pm, pe], [r0, r0 * 0.62, max(0.012, r0 * 0.34)], rng, count=2, min_t=0.22, max_t=0.68)

    objs.append(make_bmesh_obj(f"{prefix}_WhiteBark", bm_white, mat_white, smooth=False))
    objs.append(make_bmesh_obj(f"{prefix}_DarkStriations", bm_dark, mat_dark, smooth=False))
    return objs


def build_hollow_fallen_log(prefix, spine_pts, outer_rads, inner_rads, mat_bark, mat_inner, mat_endgrain, seed=1):
    """
    Sculpt a thick, genuinely HOLLOW fallen woodland log with furrowed outer bark,
    dark hollow tunnel cavity inside, and beveled annular wooden end-grain rims!
    """
    rng = random.Random(seed)
    n = len(spine_pts)
    segs = 14

    tangents = []
    for i in range(n):
        if i == 0:
            t = spine_pts[1] - spine_pts[0]
        elif i == n - 1:
            t = spine_pts[-1] - spine_pts[-2]
        else:
            t = spine_pts[i + 1] - spine_pts[i - 1]
        tangents.append(t.normalized())

    up_hint = Vector((0.0, 0.0, 1.0))
    ax = (up_hint - tangents[0] * up_hint.dot(tangents[0])).normalized()
    ay = tangents[0].cross(ax).normalized()

    outer_rings = []
    inner_rings = []
    bm_outer = bmesh.new()
    bm_inner = bmesh.new()
    bm_ends = bmesh.new()

    p1 = rng.uniform(0, 6.28)
    for i in range(n):
        if i > 0:
            q = tangents[i - 1].rotation_difference(tangents[i])
            ax = q @ ax
            ax = (ax - tangents[i] * ax.dot(tangents[i])).normalized()
            ay = tangents[i].cross(ax).normalized()
        ro_ring = []
        ri_ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            bark_n = 1.0 + 0.085 * math.sin(a * 5.0 + i * 1.1 + p1) + 0.045 * math.cos(a * 3.0 - i * 0.7)
            ro = outer_rads[i] * bark_n
            ri = inner_rads[i] * (0.95 + 0.06 * math.sin(a * 4.0 + i))
            ca, sa = math.cos(a), math.sin(a)
            po = spine_pts[i] + ax * (ca * ro) + ay * (sa * ro)
            pi = spine_pts[i] + ax * (ca * ri) + ay * (sa * ri)
            if po.z < 0.015:
                po.z = 0.015
            ro_ring.append(po)
            ri_ring.append(pi)
        outer_rings.append(ro_ring)
        inner_rings.append(ri_ring)

    ov = [[bm_outer.verts.new(p) for p in ring] for ring in outer_rings]
    for ri in range(n - 1):
        ra, rb = ov[ri], ov[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_outer.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # Broken branch stub jutting off the top-rear flank of the log
    stub_base = spine_pts[1].lerp(spine_pts[2], 0.35) + Vector((0.0, 0.06, 0.14))
    loft_tube(
        bm_outer,
        [stub_base, stub_base + Vector((0.08, 0.14, 0.16)), stub_base + Vector((0.14, 0.22, 0.24))],
        [0.068, 0.046, 0.022],
        segs=7,
    )

    iv = [[bm_inner.verts.new(p) for p in ring] for ring in inner_rings]
    for ri in range(n - 1):
        ra, rb = iv[ri], iv[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_inner.faces.new((ra[k], rb[k], rb[nk], ra[nk]))

    for end_i, flip in [(0, True), (n - 1, False)]:
        eo = [bm_ends.verts.new(p) for p in outer_rings[end_i]]
        ei = [bm_ends.verts.new(p) for p in inner_rings[end_i]]
        for k in range(segs):
            nk = (k + 1) % segs
            if flip:
                bm_ends.faces.new((eo[k], ei[k], ei[nk], eo[nk]))
            else:
                bm_ends.faces.new((eo[k], eo[nk], ei[nk], ei[k]))

    return [
        make_bmesh_obj(f"{prefix}_OuterBark", bm_outer, mat_bark, smooth=False),
        make_bmesh_obj(f"{prefix}_HollowInner", bm_inner, mat_inner, smooth=False),
        make_bmesh_obj(f"{prefix}_EndGrain", bm_ends, mat_endgrain, smooth=False),
    ]


def add_toadstool(bm_stem, bm_cap, bm_spots, base_pos, scale=1.0, tilt_deg=(0.0, 0.0), seed=1):
    """Add a charming crimson-and-white toadstool mushroom with stalk, dome cap & proud white spots."""
    rng = random.Random(seed)
    c = Vector(base_pos)
    rm = rot_deg(tilt_deg[0], tilt_deg[1], rng.uniform(0, 360))
    s = scale

    stalk_h = 0.095 * s
    s_pts = [
        c + (rm @ Vector((0.0, 0.0, -0.008 * s))),
        c + (rm @ Vector((0.006 * s, 0.0, stalk_h * 0.50))),
        c + (rm @ Vector((0.0, 0.0, stalk_h))),
    ]
    loft_tube(bm_stem, s_pts, [0.020 * s, 0.015 * s, 0.017 * s], segs=7)

    cap_r = 0.068 * s
    cap_h = 0.048 * s
    cap_center = c + (rm @ Vector((0.0, 0.0, stalk_h - 0.004 * s)))

    sub = bmesh.new()
    bmesh.ops.create_icosphere(sub, subdivisions=2, radius=1.0)
    for v in sub.verts:
        p = v.co.copy()
        if p.z < 0.0:
            p.z *= 0.14 * cap_h
        else:
            p.z = (p.z ** 0.78) * cap_h
        p.x *= cap_r
        p.y *= cap_r
        v.co = cap_center + (rm @ p)
    vmap = [bm_cap.verts.new(v.co) for v in sub.verts]
    for f in sub.faces:
        bm_cap.faces.new([vmap[v.index] for v in f.verts])
    sub.free()

    spot_angles = [
        (0.0, 0.0),
        (0.58, 0.3),
        (0.62, 1.55),
        (0.56, 2.85),
        (0.64, 4.15),
        (0.58, 5.40),
    ]
    for sr, sa in spot_angles:
        lx = math.cos(sa) * cap_r * sr
        ly = math.sin(sa) * cap_r * sr
        z_dome = math.sqrt(max(0.05, 1.0 - sr * sr))
        lz = (z_dome ** 0.78) * cap_h + 0.003 * s
        sp_pos = cap_center + (rm @ Vector((lx, ly, lz)))
        sub_s = bmesh.new()
        bmesh.ops.create_icosphere(sub_s, subdivisions=1, radius=0.011 * s)
        for v in sub_s.verts:
            v.co.z *= 0.55
            v.co = sp_pos + (rm @ v.co)
        vmap_s = [bm_spots.verts.new(v.co) for v in sub_s.verts]
        for f in sub_s.faces:
            bm_spots.faces.new([vmap_s[v.index] for v in f.verts])
        sub_s.free()


def build_terrain_autumn_birch():
    clear_scene()
    objs = []

    mat_earth = make_pbr_mat("Birch_Earth", "#4c3d2c", roughness=0.90, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Birch_Moss", "#4b6b2f", roughness=0.86, mobile_mat_type=0)
    mat_moss_hi = make_pbr_mat("Birch_MossHi", "#5e7f37", roughness=0.84, mobile_mat_type=0)
    mat_bark_w = make_pbr_mat("Birch_WhiteBark", "#dfd9cc", roughness=0.82, mobile_mat_type=0)
    mat_bark_d = make_pbr_mat("Birch_DarkBark", "#2d2823", roughness=0.88, mobile_mat_type=0)

    mat_leaf_gold = make_pbr_mat("Birch_LeafGold", "#e0a228", roughness=0.78, mobile_mat_type=0)
    mat_leaf_ochre = make_pbr_mat("Birch_LeafOchre", "#eec244", roughness=0.76, mobile_mat_type=0)
    mat_leaf_russet = make_pbr_mat("Birch_LeafRusset", "#cc6424", roughness=0.80, mobile_mat_type=0)
    mat_leaf_burnt = make_pbr_mat("Birch_LeafBurnt", "#a43e1e", roughness=0.82, mobile_mat_type=0)

    mat_log_bark = make_pbr_mat("Birch_LogBark", "#503927", roughness=0.88, mobile_mat_type=0)
    mat_log_inner = make_pbr_mat("Birch_LogHollow", "#1d150f", roughness=0.95, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("Birch_LogEndGrain", "#8c6d48", roughness=0.86, mobile_mat_type=0)

    mat_mush_stem = make_pbr_mat("Birch_MushStem", "#e5dcc8", roughness=0.78, mobile_mat_type=0)
    mat_mush_cap = make_pbr_mat("Birch_MushCrimson", "#be2420", roughness=0.68, mobile_mat_type=0)
    mat_mush_spot = make_pbr_mat("Birch_MushSpot", "#f5f0e4", roughness=0.72, mobile_mat_type=0)

    mat_fern = make_pbr_mat("Birch_Fern", "#3f692b", roughness=0.82, mobile_mat_type=0)
    mat_rock = make_pbr_mat("Birch_Rock", "#66696d", roughness=0.86, mobile_mat_type=0)

    # 1. Organic forest-floor turf patch (~2.6 x 2.2 footprint)
    objs.append(add_ground_turf_pad("Birch_TurfPad", (0.0, 0.0, 0.0), rx=1.26, ry=1.06, height=0.078, mat=mat_earth, seed=111))
    objs.append(add_moss_cap("Birch_FloorMossA", (-0.42, 0.28, 0.056), 0.56, 0.44, 0.048, mat_moss, seed=112, rot_z=22))
    objs.append(add_moss_cap("Birch_FloorMossB", (0.48, 0.16, 0.054), 0.50, 0.40, 0.044, mat_moss_hi, seed=113, rot_z=-34))
    objs.append(add_moss_cap("Birch_FloorMossC", (-0.06, -0.44, 0.052), 0.62, 0.36, 0.042, mat_moss, seed=114, rot_z=12))

    # Scattered fallen autumn leaf-litter drift patches on forest floor
    for li, (lx, ly, lrx, lry, lmat, lsd) in enumerate([
        (-0.82, 0.10, 0.26, 0.20, mat_leaf_gold, 115),
        (0.76, -0.18, 0.28, 0.20, mat_leaf_russet, 116),
        (0.18, 0.60, 0.26, 0.22, mat_leaf_ochre, 117),
        (-0.34, -0.78, 0.24, 0.18, mat_leaf_russet, 118),
        (0.54, 0.52, 0.22, 0.18, mat_leaf_gold, 119),
    ]):
        objs.append(add_moss_cap(f"Birch_LeafLitter_{li}", (lx, ly, 0.044), lrx, lry, 0.026, lmat, seed=lsd, rot_z=li * 41))

    # 2. Two Slender White-Barked Pyrenean Birch Trees
    objs.extend(build_birch_tree(
        "Birch_Tall", (-0.34, 0.30), height=3.16, lean_xy=(-0.09, 0.05),
        mat_white=mat_bark_w, mat_dark=mat_bark_d, seed=201,
    ))
    objs.extend(build_birch_tree(
        "Birch_Med", (0.48, 0.24), height=2.42, lean_xy=(0.14, -0.04),
        mat_white=mat_bark_w, mat_dark=mat_bark_d, seed=202,
    ))

    # 3. Airy, Organically Blended Golden-Amber, Russet-Orange & Warm-Ochre Autumn Canopies
    bm_gold = bmesh.new()
    bm_ochre = bmesh.new()
    bm_russet = bmesh.new()
    bm_burnt = bmesh.new()

    ox1, oy1 = -0.40, 0.34
    tall_clusters = [
        # Blended lower bough tiers (russet + golden-amber interspersed organically!)
        (bm_burnt,  (-0.58, -0.26, 1.98), 0.34, 0.30, 0.22, 301),
        (bm_gold,   (0.38, -0.34, 2.02),  0.36, 0.32, 0.24, 302),
        (bm_russet, (-0.48, 0.44, 2.08),  0.35, 0.32, 0.24, 303),
        (bm_burnt,  (0.44, 0.36, 2.12),   0.34, 0.30, 0.23, 304),
        # Mid billowing autumn gold & fiery orange crown
        (bm_gold,   (-0.56, 0.06, 2.28),  0.40, 0.36, 0.27, 305),
        (bm_russet, (0.34, -0.08, 2.34),  0.40, 0.36, 0.27, 306),
        (bm_gold,   (-0.12, -0.44, 2.30), 0.36, 0.32, 0.25, 307),
        (bm_ochre,  (-0.08, 0.46, 2.38),  0.38, 0.36, 0.27, 308),
        (bm_gold,   (-0.06, 0.02, 2.52),  0.46, 0.42, 0.31, 309),
        (bm_russet, (-0.42, -0.24, 2.58), 0.33, 0.30, 0.24, 310),
        # Feathery outer bough accents breaking up silhouette cleanly!
        (bm_ochre,  (-0.74, -0.08, 2.36), 0.24, 0.22, 0.18, 315),
        (bm_russet, (0.56, 0.14, 2.46),   0.25, 0.22, 0.18, 316),
        # Upper sunlit ochre & amber crown
        (bm_ochre,  (0.24, 0.24, 2.66),   0.34, 0.32, 0.25, 311),
        (bm_gold,   (-0.32, 0.22, 2.74),  0.35, 0.32, 0.25, 312),
        (bm_ochre,  (0.14, -0.22, 2.76),  0.32, 0.28, 0.24, 313),
        (bm_ochre,  (-0.06, 0.04, 2.98),  0.36, 0.32, 0.25, 314),
    ]
    for tbm, (dx, dy, cz), rx, ry, rz, sd in tall_clusters:
        _add_leaf_cluster(tbm, (ox1 + dx, oy1 + dy, cz), rx, ry, rz, seed=sd, airiness=0.26)

    ox2, oy2 = 0.58, 0.22
    med_clusters = [
        (bm_russet, (0.40, -0.26, 1.62),  0.30, 0.26, 0.21, 321),
        (bm_gold,   (-0.28, -0.32, 1.68), 0.31, 0.27, 0.22, 322),
        (bm_burnt,  (0.36, 0.30, 1.74),   0.32, 0.28, 0.22, 323),
        (bm_russet, (-0.18, 0.26, 1.82),  0.34, 0.30, 0.24, 324),
        (bm_gold,   (0.26, -0.02, 1.92),  0.36, 0.32, 0.25, 325),
        (bm_ochre,  (-0.22, -0.10, 1.98), 0.32, 0.28, 0.23, 326),
        (bm_gold,   (0.46, -0.04, 1.94),  0.22, 0.20, 0.17, 329),
        (bm_ochre,  (0.06, 0.04, 2.16),   0.36, 0.32, 0.25, 327),
        (bm_russet, (0.20, -0.14, 2.26),  0.26, 0.24, 0.20, 328),
    ]
    for tbm, (dx, dy, cz), rx, ry, rz, sd in med_clusters:
        _add_leaf_cluster(tbm, (ox2 + dx, oy2 + dy, cz), rx, ry, rz, seed=sd, airiness=0.26)

    objs.append(make_bmesh_obj("Birch_CanopyGold", bm_gold, mat_leaf_gold, smooth=False))
    objs.append(make_bmesh_obj("Birch_CanopyOchre", bm_ochre, mat_leaf_ochre, smooth=False))
    objs.append(make_bmesh_obj("Birch_CanopyRusset", bm_russet, mat_leaf_russet, smooth=False))
    objs.append(make_bmesh_obj("Birch_CanopyBurnt", bm_burnt, mat_leaf_burnt, smooth=False))

    # 4. Thick Mossy Fallen Hollow Log (angled gently so hollow end-opening reads clearly from front-3/4!)
    log_pts = [
        Vector((-0.68, -0.22, 0.23)),
        Vector((-0.24, -0.38, 0.24)),
        Vector((0.22, -0.46, 0.23)),
        Vector((0.66, -0.44, 0.20)),
    ]
    log_r_out = [0.245, 0.250, 0.235, 0.205]
    log_r_in  = [0.150, 0.142, 0.135, 0.122]
    objs.extend(build_hollow_fallen_log(
        "Birch_FallenLog", log_pts, log_r_out, log_r_in,
        mat_bark=mat_log_bark, mat_inner=mat_log_inner, mat_endgrain=mat_log_end, seed=401,
    ))

    # Plush moss blankets draped naturally along the upper spine of the hollow log
    objs.append(add_moss_cap("Birch_LogMoss1", (-0.42, -0.32, 0.43), 0.30, 0.15, 0.068, mat_moss, seed=411, rot_z=-20))
    objs.append(add_moss_cap("Birch_LogMoss2", (0.04, -0.44, 0.43), 0.34, 0.16, 0.072, mat_moss_hi, seed=412, rot_z=-6))
    objs.append(add_moss_cap("Birch_LogMoss3", (0.44, -0.45, 0.38), 0.26, 0.13, 0.058, mat_moss, seed=413, rot_z=6))

    # Small mossy woodland stones anchoring the log & birch roots
    objs.append(add_craggy_rock("Birch_StoneA", (-0.86, 0.04, 0.0), (0.24, 0.20, 0.24), mat_rock, rot_deg(0, 0, 28), seed=421, subdivs=1))
    objs.append(add_craggy_rock("Birch_StoneB", (0.86, 0.08, 0.0), (0.22, 0.18, 0.20), mat_rock, rot_deg(0, 0, -44), seed=422, subdivs=1))
    objs.append(add_craggy_rock("Birch_StoneC", (-0.04, 0.68, 0.0), (0.20, 0.17, 0.18), mat_rock, rot_deg(0, 0, 14), seed=423, subdivs=1))

    # 5. Charming Crimson-and-White Toadstool Mushrooms around the mossy log & birch roots!
    bm_ms, bm_mc, bm_mp = bmesh.new(), bmesh.new(), bmesh.new()
    toadstools = [
        ((-0.44, -0.62, 0.042), 1.32, (8, -6), 501),
        ((-0.33, -0.68, 0.038), 0.94, (-6, 10), 502),
        ((-0.53, -0.56, 0.045), 0.80, (12, 8), 503),
        ((0.06, -0.46, 0.465), 0.84, (-10, 6), 504),
        ((0.17, -0.45, 0.455), 0.66, (8, -12), 505),
        ((0.64, -0.66, 0.040), 1.18, (-8, -8), 506),
        ((0.75, -0.58, 0.038), 0.86, (10, 6), 507),
        ((-0.58, 0.44, 0.048), 1.05, (-6, 8), 508),
    ]
    for mpos, msc, mtilt, msd in toadstools:
        add_toadstool(bm_ms, bm_mc, bm_mp, mpos, scale=msc, tilt_deg=mtilt, seed=msd)

    objs.append(make_bmesh_obj("Birch_ToadstoolStems", bm_ms, mat_mush_stem, smooth=False))
    objs.append(make_bmesh_obj("Birch_ToadstoolCaps", bm_mc, mat_mush_cap, smooth=False))
    objs.append(make_bmesh_obj("Birch_ToadstoolSpots", bm_mp, mat_mush_spot, smooth=False))

    # 6. Lush Woodland Ferns & Grass Tufts framing the hollow log & tree roots
    bm_ferns = bmesh.new()
    for fi, (fx, fy, fz, fsc) in enumerate([
        (-0.84, -0.48, 0.038, 1.15),
        (0.24, -0.76, 0.036, 1.10),
        (0.84, -0.26, 0.040, 1.05),
        (-0.10, 0.02, 0.052, 1.00),
        (0.22, 0.56, 0.044, 0.98),
        (-0.74, 0.42, 0.044, 1.02),
    ]):
        add_fern_cluster(bm_ferns, (fx, fy, fz), scale=fsc, fronds=7, seed=600 + fi)

    for gi, (gx, gy, gz) in enumerate([
        (-0.18, -0.76, 0.030),
        (0.48, -0.74, 0.030),
        (0.88, 0.36, 0.032),
        (-0.66, 0.68, 0.032),
    ]):
        add_grass_tuft(bm_ferns, (gx, gy, gz), height=0.19, spread=0.12, blades=6, seed=620 + gi)

    objs.append(make_bmesh_obj("Birch_FernsGrass", bm_ferns, mat_fern, smooth=False))

    log_scene_bounds("terrain_autumn_birch", objs)
    export_and_verify_terrain("terrain_autumn_birch", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# PIECE 2: terrain_river_rowboat (Moored Wooden Rowboat & River Dock)
# ---------------------------------------------------------------------------

def build_clinker_rowboat(prefix, center, yaw_deg, mat_hull, mat_trim, mat_bench, mat_oar, mat_iron, mat_wicker, mat_fish):
    """
    Handcrafted clinker-built (lapstrake) medieval wooden rowboat:
      - Authentic stepped overlapping hull strakes, curved stempost & transom stern
      - Interior timber ribs, bilge floorboards, proud gunwale cap rail & solidly seated iron oarlocks
      - Fore & midship bench thwarts + triangular bow deck with forged-iron mooring ring
      - Twin sculpted wooden oars resting neatly diagonally inside across the thwarts
      - Woven wicker fish basket with sculpted river trout tucked in the stern!
    Returns (boat_objs, bow_ring_world_pos).
    """
    objs = []
    c = Vector(center)
    rm = rot_deg(0, 0, yaw_deg)

    def to_w(lp):
        return c + (rm @ Vector(lp))

    # Compact graceful medieval river skiff (~1.62 long, ~0.74 beam, ~0.44 sheer height)
    stations = [
        (-0.82, 0.015, 0.14, 0.43),
        (-0.62, 0.190, 0.03, 0.39),
        (-0.36, 0.320, 0.01, 0.36),
        (-0.06, 0.370, 0.00, 0.35),
        (0.26,  0.355, 0.01, 0.36),
        (0.54,  0.295, 0.03, 0.38),
        (0.75,  0.220, 0.07, 0.40),
    ]

    bm_hull = bmesh.new()
    strake_u = [0.00, 0.24, 0.26, 0.50, 0.52, 0.76, 0.78, 1.00]
    strake_step = [0.000, 0.000, 0.014, 0.000, 0.014, 0.000, 0.014, 0.006]

    outer_rows = []
    inner_rows = []
    wall_t = 0.028

    for sx, hb, kz, sz in stations:
        o_row = []
        i_row = []
        pts_half = []
        for u, step in zip(strake_u, strake_step):
            y_frac = math.sin(u * math.pi * 0.5) ** 0.74
            z_frac = 1.0 - math.cos(u * math.pi * 0.5) ** 1.25
            y_out = hb * y_frac + (step if hb > 0.03 else 0.0)
            z_out = kz + (sz - kz) * z_frac
            y_in = max(0.0, hb * y_frac - wall_t * (0.4 + 0.6 * u))
            z_in = kz + 0.026 + (sz - kz - 0.026) * z_frac
            pts_half.append((y_out, z_out, y_in, z_in))

        full_profile = []
        for y_o, z_o, y_i, z_i in reversed(pts_half[1:]):
            full_profile.append((-y_o, z_o, -y_i, z_i))
        for y_o, z_o, y_i, z_i in pts_half:
            full_profile.append((y_o, z_o, y_i, z_i))

        for y_o, z_o, y_i, z_i in full_profile:
            o_row.append(bm_hull.verts.new(to_w((sx, y_o, z_o))))
            i_row.append(bm_hull.verts.new(to_w((sx, y_i, z_i))))
        outer_rows.append(o_row)
        inner_rows.append(i_row)

    n_st = len(stations)
    n_p = len(outer_rows[0])
    for si in range(n_st - 1):
        oa, ob = outer_rows[si], outer_rows[si + 1]
        ia, ib = inner_rows[si], inner_rows[si + 1]
        for pi in range(n_p - 1):
            bm_hull.faces.new((oa[pi], ob[pi], ob[pi + 1], oa[pi + 1]))
            bm_hull.faces.new((ia[pi], ia[pi + 1], ib[pi + 1], ib[pi]))
        bm_hull.faces.new((oa[0], ia[0], ib[0], ob[0]))
        bm_hull.faces.new((oa[-1], ob[-1], ib[-1], ia[-1]))

    for pi in range(n_p - 1):
        bm_hull.faces.new((outer_rows[0][pi], outer_rows[0][pi + 1], inner_rows[0][pi + 1], inner_rows[0][pi]))
    bm_hull.faces.new(list(reversed(outer_rows[-1])))
    bm_hull.faces.new(inner_rows[-1])
    for pi in range(n_p - 1):
        bm_hull.faces.new((outer_rows[-1][pi], inner_rows[-1][pi], inner_rows[-1][pi + 1], outer_rows[-1][pi + 1]))

    objs.append(make_bmesh_obj(f"{prefix}_ClinkerHull", bm_hull, mat_hull, smooth=False))

    # Proud Oak Gunwale Cap Rails, External Keel Spine & Curved Stempost + Interior Ribs
    bm_trim = bmesh.new()
    for side_s in (-1.0, 1.0):
        g_pts = [to_w((sx, side_s * (hb + 0.008), sz + 0.008)) for sx, hb, _, sz in stations]
        loft_tube(bm_trim, g_pts, [0.022] * len(g_pts), segs=5)
    keel_pts = [to_w((-0.84, 0.0, 0.45))] + [to_w((sx, 0.0, max(0.005, kz))) for sx, _, kz, _ in stations] + [to_w((0.76, 0.0, 0.40))]
    loft_tube(bm_trim, keel_pts, [0.024] * len(keel_pts), segs=5)

    for rib_idx in (1, 2, 3, 4, 5):
        sx, hb, kz, sz = stations[rib_idx]
        rib_pts = []
        for k in range(7):
            a = -1.0 + 2.0 * (k / 6.0)
            ry = a * (hb - 0.030)
            rz = kz + 0.032 + (sz - kz - 0.045) * (abs(a) ** 1.75)
            rib_pts.append(to_w((sx, ry, rz)))
        loft_tube(bm_trim, rib_pts, [0.015] * len(rib_pts), segs=4)
    objs.append(make_bmesh_obj(f"{prefix}_TrimAndRibs", bm_trim, mat_trim, smooth=False))

    # Bilge Floorboards, Fore & Midship Bench Thwarts, Stern Seat & Bow Foredeck
    for fi, fy in enumerate([-0.12, 0.0, 0.12]):
        flen = 0.96 if abs(fy) < 0.05 else 0.80
        objs.append(add_faceted_box(
            f"{prefix}_FloorPlank_{fi}", to_w((0.04, fy, 0.045)), (flen, 0.092, 0.020), rm, mat_bench, bevel=0.003,
        ))

    objs.append(add_faceted_box(f"{prefix}_ThwartMid", to_w((-0.05, 0.0, 0.245)), (0.20, 0.68, 0.032), rm, mat_bench, bevel=0.005))
    objs.append(add_faceted_box(f"{prefix}_ThwartFore", to_w((-0.41, 0.0, 0.260)), (0.17, 0.56, 0.032), rm, mat_bench, bevel=0.005))
    objs.append(add_faceted_box(f"{prefix}_ThwartStern", to_w((0.60, 0.0, 0.270)), (0.20, 0.46, 0.032), rm, mat_bench, bevel=0.005))

    bm_bow = bmesh.new()
    b_pts = [
        to_w((-0.79, 0.0, 0.365)),
        to_w((-0.57, -0.20, 0.345)),
        to_w((-0.57, 0.20, 0.345)),
    ]
    b_top = [bm_bow.verts.new(p + Vector((0, 0, 0.014))) for p in b_pts]
    b_bot = [bm_bow.verts.new(p - Vector((0, 0, 0.014))) for p in b_pts]
    bm_bow.faces.new(b_top)
    bm_bow.faces.new(list(reversed(b_bot)))
    for k in range(3):
        nk = (k + 1) % 3
        bm_bow.faces.new((b_top[k], b_bot[k], b_bot[nk], b_top[nk]))
    objs.append(make_bmesh_obj(f"{prefix}_BowDeck", bm_bow, mat_bench, smooth=False))

    # Forged-iron bow mooring ring & twin solidly seated oarlocks (embedded deep into gunwale rail!)
    bow_ring_pos = to_w((-0.80, 0.0, 0.448))
    objs.append(add_faceted_cylinder(
        f"{prefix}_BowRing", bow_ring_pos, 0.032, 0.032, 0.014,
        rm @ rot_deg(0, 90, 0), mat_iron, segs=10, bevel=0.002, smooth=True,
    ))
    for side_s, tag in [(-1.0, "Port"), (1.0, "Stbd")]:
        # Seated cleanly at x=-0.10 where gunwale is at y=±0.370, z=0.358
        ol_base = to_w((-0.10, side_s * 0.372, 0.364))
        objs.append(add_faceted_box(f"{prefix}_OarlockSocket_{tag}", ol_base, (0.068, 0.036, 0.032), rm, mat_iron, bevel=0.003))
        objs.append(add_faceted_cylinder(f"{prefix}_OarlockPin_{tag}", ol_base + Vector((0, 0, 0.020)), 0.011, 0.011, 0.044, rm, mat_iron, segs=6, bevel=0.002))
        # U-fork prongs
        for dx_p in (-0.018, 0.018):
            objs.append(add_faceted_box(
                f"{prefix}_OarlockProng_{tag}_{int(dx_p*100)}",
                to_w((-0.10 + dx_p, side_s * 0.372, 0.402)), (0.012, 0.016, 0.032), rm, mat_iron, bevel=0.002,
            ))

    # Twin Sculpted Wooden Oars Resting Neatly Inside Boat Across the Thwarts
    for oi, (p_handle, p_blade) in enumerate([
        (Vector((-0.52, -0.14, 0.292)), Vector((0.44, -0.20, 0.302))),
        (Vector((-0.46,  0.14, 0.292)), Vector((0.46,  0.16, 0.305))),
    ]):
        w_h = to_w(p_handle)
        w_b = to_w(p_blade)
        d_vec = w_b - w_h
        olen = d_vec.length
        dir_n = d_vec.normalized()
        q_o = Vector((1, 0, 0)).rotation_difference(dir_n)
        rm_o = q_o.to_matrix()

        bm_oar = bmesh.new()
        o_pts = [
            w_h,
            w_h + dir_n * (olen * 0.14),
            w_h + dir_n * (olen * 0.68),
            w_h + dir_n * (olen * 0.74),
        ]
        loft_tube(bm_oar, o_pts, [0.014, 0.020, 0.019, 0.016], segs=8)
        objs.append(make_bmesh_obj(f"{prefix}_OarShaft_{oi}", bm_oar, mat_oar, smooth=True))

        blade_c = w_h + dir_n * (olen * 0.87)
        objs.append(add_faceted_box(
            f"{prefix}_OarBlade_{oi}", blade_c, (olen * 0.30, 0.088, 0.016),
            rm_o @ rot_deg(12 if oi == 0 else -14, 0, 0), mat_oar, bevel=0.004,
        ))
        objs.append(add_faceted_cylinder(
            f"{prefix}_OarCollar_{oi}", w_h + dir_n * (olen * 0.36), 0.024, 0.024, 0.075,
            rm_o @ rot_deg(0, 90, 0), mat_trim, segs=8, bevel=0.002, smooth=True,
        ))

    # Woven Wicker Fish Basket (Creel) with Sculpted Silver River Trout Tucked in Boat Stern!
    bask_c = to_w((0.33, 0.02, 0.062))
    bm_wk = bmesh.new()
    b_segs = 10
    b_prof = [
        (0.00, 0.115),
        (0.07, 0.148),
        (0.15, 0.154),
        (0.22, 0.138),
        (0.26, 0.125),
    ]
    v_rings = []
    for bz, br in b_prof:
        ring = []
        for k in range(b_segs):
            a = 2.0 * math.pi * k / b_segs
            weave = 1.0 + 0.035 * math.sin(a * b_segs * 0.5 + bz * 40.0)
            ring.append(bm_wk.verts.new(bask_c + Vector((math.cos(a) * br * weave, math.sin(a) * br * weave, bz))))
        v_rings.append(ring)
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(b_segs):
            nk = (k + 1) % b_segs
            bm_wk.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_wk.faces.new(list(reversed(v_rings[0])))
    in_top = [bm_wk.verts.new(bask_c + Vector((math.cos(2 * math.pi * k / b_segs) * 0.105,
                                               math.sin(2 * math.pi * k / b_segs) * 0.105, 0.255))) for k in range(b_segs)]
    in_bot = [bm_wk.verts.new(bask_c + Vector((math.cos(2 * math.pi * k / b_segs) * 0.090,
                                               math.sin(2 * math.pi * k / b_segs) * 0.090, 0.160))) for k in range(b_segs)]
    for k in range(b_segs):
        nk = (k + 1) % b_segs
        bm_wk.faces.new((v_rings[-1][k], v_rings[-1][nk], in_top[nk], in_top[k]))
        bm_wk.faces.new((in_top[k], in_top[nk], in_bot[nk], in_bot[k]))
    bm_wk.faces.new(in_bot)
    for rz, rr in [(0.08, 0.155), (0.16, 0.160), (0.255, 0.132)]:
        rpts = [bask_c + Vector((math.cos(2 * math.pi * k / 10) * rr, math.sin(2 * math.pi * k / 10) * rr, rz)) for k in range(11)]
        loft_tube(bm_wk, rpts, [0.011] * len(rpts), segs=4, cap_start=False, cap_end=False)
    h_pts = [
        bask_c + (rm @ Vector((0.0, -0.125, 0.25))),
        bask_c + (rm @ Vector((0.0, -0.095, 0.36))),
        bask_c + (rm @ Vector((0.0,  0.000, 0.40))),
        bask_c + (rm @ Vector((0.0,  0.095, 0.36))),
        bask_c + (rm @ Vector((0.0,  0.125, 0.25))),
    ]
    loft_tube(bm_wk, h_pts, [0.012] * len(h_pts), segs=5)
    objs.append(make_bmesh_obj(f"{prefix}_WickerBasket", bm_wk, mat_wicker, smooth=False))

    bm_fish = bmesh.new()
    for foff, fyaw, fpitch in [
        (Vector((-0.03, -0.02, 0.22)), 25.0, 38.0),
        (Vector((0.04, 0.03, 0.21)), -52.0, 44.0),
    ]:
        rf = rm @ rot_deg(0, -fpitch, fyaw)
        fc = bask_c + foff
        f_pts = [fc + (rf @ Vector((x, 0, 0))) for x in (-0.09, -0.04, 0.02, 0.07, 0.11)]
        loft_tube(bm_fish, f_pts, [0.010, 0.024, 0.028, 0.016, 0.006], segs=6, aspect_x=0.65, aspect_y=1.20)
        t0 = fc + (rf @ Vector((0.095, 0.0, 0.0)))
        t1 = fc + (rf @ Vector((0.140, 0.0, 0.032)))
        t2 = fc + (rf @ Vector((0.122, 0.0, 0.0)))
        t3 = fc + (rf @ Vector((0.140, 0.0, -0.032)))
        vt0, vt1, vt2, vt3 = (bm_fish.verts.new(p) for p in (t0, t1, t2, t3))
        bm_fish.faces.new((vt0, vt1, vt2))
        bm_fish.faces.new((vt0, vt2, vt3))
    objs.append(make_bmesh_obj(f"{prefix}_RiverFish", bm_fish, mat_fish, smooth=False))

    return objs, bow_ring_pos


def add_reeds_and_cattails(bm_reeds, bm_cattails, center, n_blades=10, n_cattails=3, max_h=1.08, seed=1):
    """Add tall curved riverside reed blades and plump velvet-brown cattails on slender stalks."""
    rng = random.Random(seed)
    c = Vector(center)

    for i in range(n_blades):
        a = (2.0 * math.pi * i / n_blades) + rng.uniform(-0.28, 0.28)
        h = max_h * rng.uniform(0.58, 0.96)
        w = rng.uniform(0.022, 0.032)
        lean = rng.uniform(0.10, 0.26)
        bdir = Vector((math.cos(a), math.sin(a), 0.0))
        sdir = Vector((-math.sin(a), math.cos(a), 0.0))
        r0 = rng.uniform(0.01, 0.09)
        p0 = c + bdir * r0 - sdir * w
        p1 = c + bdir * r0 + sdir * w
        pm0 = c + bdir * (r0 + lean * 0.42) - sdir * (w * 0.72) + Vector((0, 0, h * 0.56))
        pm1 = c + bdir * (r0 + lean * 0.42) + sdir * (w * 0.72) + Vector((0, 0, h * 0.56))
        pt = c + bdir * (r0 + lean) + Vector((0, 0, h))
        v0, v1, vm0, vm1, vt = (bm_reeds.verts.new(p) for p in (p0, p1, pm0, pm1, pt))
        bm_reeds.faces.new((v0, v1, vm1, vm0))
        bm_reeds.faces.new((vm0, vm1, vt))

    for ci in range(n_cattails):
        a = rng.uniform(0.0, 2.0 * math.pi)
        r0 = rng.uniform(0.02, 0.08)
        h = max_h * rng.uniform(0.80, 1.02)
        lean = rng.uniform(0.06, 0.16)
        bdir = Vector((math.cos(a), math.sin(a), 0.0))
        p_bot = c + bdir * r0
        p_mid = c + bdir * (r0 + lean * 0.45) + Vector((0, 0, h * 0.52))
        p_cat0 = c + bdir * (r0 + lean * 0.84) + Vector((0, 0, h * 0.76))
        p_cat1 = c + bdir * (r0 + lean * 0.96) + Vector((0, 0, h * 0.94))
        p_tip = c + bdir * (r0 + lean * 1.03) + Vector((0, 0, h * 1.03))

        loft_tube(bm_reeds, [p_bot, p_mid, p_cat0, p_cat1, p_tip], [0.011, 0.009, 0.008, 0.007, 0.003], segs=4)
        cat_pts = [
            p_cat0,
            p_cat0.lerp(p_cat1, 0.15),
            p_cat0.lerp(p_cat1, 0.50),
            p_cat0.lerp(p_cat1, 0.85),
            p_cat1,
        ]
        loft_tube(bm_cattails, cat_pts, [0.011, 0.025, 0.027, 0.025, 0.011], segs=6)


def build_terrain_river_rowboat():
    clear_scene()
    objs = []
    rng = random.Random(2202)

    mat_mud = make_pbr_mat("Dock_RiverMud", "#4a3f30", roughness=0.90, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("Dock_RiverStoneL", "#74787c", roughness=0.80, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Dock_RiverStoneD", "#585d63", roughness=0.82, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Dock_Moss", "#43642c", roughness=0.86, mobile_mat_type=0)

    mat_piling = make_pbr_mat("Dock_OakPiling", "#4b3827", roughness=0.88, mobile_mat_type=0)
    mat_plank1 = make_pbr_mat("Dock_PlankA", "#6c5239", roughness=0.84, mobile_mat_type=0)
    mat_plank2 = make_pbr_mat("Dock_PlankB", "#5e4630", roughness=0.86, mobile_mat_type=0)
    mat_plank3 = make_pbr_mat("Dock_PlankC", "#785d42", roughness=0.84, mobile_mat_type=0)

    mat_boat_hull = make_pbr_mat("Dock_BoatHull", "#6a472b", roughness=0.80, mobile_mat_type=0)
    mat_boat_trim = make_pbr_mat("Dock_BoatTrim", "#472f1d", roughness=0.82, mobile_mat_type=0)
    mat_boat_bench = make_pbr_mat("Dock_BoatBench", "#825d3b", roughness=0.80, mobile_mat_type=0)
    mat_oar = make_pbr_mat("Dock_OarWood", "#98744a", roughness=0.78, mobile_mat_type=0)

    mat_rope = make_pbr_mat("Dock_Rope", "#a3885c", roughness=0.88, mobile_mat_type=0)
    mat_wicker = make_pbr_mat("Dock_Wicker", "#9c7c48", roughness=0.86, mobile_mat_type=0)
    mat_fish = make_pbr_mat("Dock_RiverTrout", "#7f96a6", metallic=0.35, roughness=0.36, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Dock_Iron", "#2b3036", metallic=0.82, roughness=0.38, mobile_mat_type=1)

    mat_reeds = make_pbr_mat("Dock_Reeds", "#4a6e30", roughness=0.82, mobile_mat_type=0)
    mat_cattail = make_pbr_mat("Dock_Cattail", "#4c2c1c", roughness=0.88, mobile_mat_type=0)

    # 1. Organic Riverbank Shore Edge on Left (-X) with River Stones & Mossy Bank Shelf
    objs.append(add_ground_turf_pad("Dock_BankEdge", (-1.12, 0.06, 0.0), rx=0.40, ry=0.82, height=0.22, mat=mat_mud, seed=211))
    objs.append(add_moss_cap("Dock_BankMoss1", (-1.16, 0.44, 0.16), 0.30, 0.28, 0.055, mat_moss, seed=212, rot_z=20, subdivs=1))
    objs.append(add_moss_cap("Dock_BankMoss2", (-1.14, -0.34, 0.15), 0.28, 0.26, 0.050, mat_moss, seed=213, rot_z=-18, subdivs=1))

    bank_stones = [
        ("Dock_Stone1", (-1.30, -0.58, 0.0), (0.23, 0.19, 0.22), mat_stone_l, 18, 221, 2),
        ("Dock_Stone2", (-1.04, -0.72, 0.0), (0.19, 0.16, 0.16), mat_stone_d, -32, 222, 1),
        ("Dock_Stone3", (-0.82, -0.54, 0.0), (0.16, 0.14, 0.13), mat_stone_l, 45, 223, 1),
        ("Dock_Stone4", (-1.32,  0.62, 0.0), (0.24, 0.20, 0.24), mat_stone_d, -14, 224, 2),
        ("Dock_Stone5", (-1.04,  0.76, 0.0), (0.19, 0.16, 0.18), mat_stone_l, 36, 225, 1),
        ("Dock_Stone6", (-0.86,  0.14, 0.0), (0.17, 0.15, 0.14), mat_stone_d, 10, 226, 1),
        ("Dock_Stone7", (-1.30,  0.04, 0.0), (0.21, 0.18, 0.20), mat_stone_l, -26, 227, 1),
    ]
    for sname, spos, srad, smat, syaw, ssd, ssub in bank_stones:
        objs.append(add_craggy_rock(sname, spos, srad, smat, rot_deg(0, 0, syaw), seed=ssd, subdivs=ssub, strata=0.10))

    # 2. Low Weathered Timber River Dock Built on 6 Mossy Oak Pilings
    dock_y_center = 0.43
    piling_xs = [-0.94, -0.32, 0.26]
    piling_ys = [0.14, 0.72]

    p_idx = 0
    for xi, px in enumerate(piling_xs):
        for yi, py in enumerate(piling_ys):
            is_bollard = (xi == 2 and yi == 0)
            ph = 0.72 if is_bollard else (0.58 if xi == 2 else 0.50)
            pr = 0.072 if is_bollard else 0.058
            tilt = (rng.uniform(-2.2, 2.2), rng.uniform(-2.2, 2.2), rng.uniform(0, 180)) if not is_bollard else (0.0, 0.0, 15.0)

            objs.append(add_faceted_cylinder(
                f"Dock_Piling_{p_idx}", Vector((px, py, ph * 0.5)), pr * 1.06, pr * 0.94, ph,
                rot_deg(*tilt), mat_piling, segs=9, bevel=0.008, smooth=False,
            ))
            objs.append(add_moss_cap(
                f"Dock_PilingMoss_{p_idx}", (px, py, 0.07), pr * 1.48, pr * 1.45, 0.065,
                mat_moss, seed=240 + p_idx, rot_z=p_idx * 55, subdivs=1,
            ))
            if is_bollard:
                objs.append(add_faceted_cylinder(
                    "Dock_BollardIronBand", Vector((px, py, 0.675)), pr * 1.02, pr * 1.02, 0.032,
                    None, mat_iron, segs=12, bevel=0.003, smooth=True,
                ))
                objs.append(add_faceted_cylinder(
                    "Dock_BollardCap", Vector((px, py, 0.725)), pr * 0.96, pr * 0.72, 0.032,
                    None, mat_piling, segs=9, bevel=0.004, smooth=False,
                ))
            p_idx += 1

    for xi, px in enumerate(piling_xs):
        objs.append(add_faceted_box(
            f"Dock_CrossBearer_{xi}", Vector((px, dock_y_center, 0.31)), (0.092, 0.70, 0.095),
            None, mat_piling, bevel=0.008,
        ))
    for yi, py in enumerate([0.21, 0.65]):
        objs.append(add_faceted_box(
            f"Dock_Stringer_{yi}", Vector((-0.34, py, 0.355)), (1.36, 0.082, 0.075),
            None, mat_piling, bevel=0.006,
        ))

    plank_mats = [mat_plank1, mat_plank2, mat_plank3]
    n_planks = 9
    x_start, x_end = -1.04, 0.34
    step_x = (x_end - x_start) / n_planks
    for pi in range(n_planks):
        px = x_start + (pi + 0.5) * step_x
        pw = step_x * rng.uniform(0.84, 0.90)
        plen = rng.uniform(0.74, 0.80)
        py_off = rng.uniform(-0.025, 0.025)
        pz_off = rng.uniform(-0.004, 0.004)
        objs.append(add_faceted_box(
            f"Dock_Plank_{pi}", Vector((px, dock_y_center + py_off, 0.408 + pz_off)),
            (pw, plen, 0.038), rot_deg(rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), rng.uniform(-1.4, 1.4)),
            plank_mats[pi % 3], bevel=0.006,
        ))
        for ny in (0.21, 0.65):
            objs.append(add_faceted_box(
                f"Dock_Nail_{pi}_{int(ny*100)}", Vector((px, ny, 0.431 + pz_off)),
                (0.018, 0.018, 0.010), None, mat_iron, bevel=0.0,
            ))

    objs.append(add_faceted_box(
        "Dock_ShoreRamp", Vector((-1.14, dock_y_center, 0.30)), (0.34, 0.54, 0.044),
        rot_deg(0, -24, 0), mat_plank2, bevel=0.007,
    ))

    # 3. Clinker-Built Medieval Wooden Rowboat Moored Snugly Alongside the Dock!
    # Positioned so its bow ring sits cleanly right in front of the bollard with zero rope collision!
    boat_center = Vector((0.64, -0.34, 0.0))
    boat_objs, bow_ring_pos = build_clinker_rowboat(
        "Dock_Rowboat", boat_center, yaw_deg=-14.0,
        mat_hull=mat_boat_hull, mat_trim=mat_boat_trim, mat_bench=mat_boat_bench,
        mat_oar=mat_oar, mat_iron=mat_iron, mat_wicker=mat_wicker, mat_fish=mat_fish,
    )
    objs.extend(boat_objs)

    # 4. Coiled Mooring Rope on Dock Deck + Bollard Wraps + Clean Catenary Line to Bow Ring!
    bollard_xy = Vector((0.26, 0.14, 0.0))
    bm_rope = bmesh.new()

    wrap_pts = []
    for k in range(25):
        tk = k / 24.0
        a = tk * 3.0 * 2.0 * math.pi
        rr = 0.086
        wrap_pts.append(Vector((bollard_xy.x + math.cos(a) * rr, bollard_xy.y + math.sin(a) * rr, 0.495 + tk * 0.088)))
    loft_tube(bm_rope, wrap_pts, [0.0145] * len(wrap_pts), segs=5)

    # Clean catenary line sweeping smoothly in open air from bollard front-left down to bow ring!
    p_bollard_exit = Vector((bollard_xy.x - 0.04, bollard_xy.y - 0.075, 0.535))
    cat_pts = []
    for k in range(9):
        t = k / 8.0
        pt = p_bollard_exit.lerp(bow_ring_pos, t)
        pt.z -= math.sin(t * math.pi) * 0.068
        cat_pts.append(pt)
    loft_tube(bm_rope, cat_pts, [0.0135] * len(cat_pts), segs=5)

    coil_c = Vector((-0.02, 0.36, 0.440))
    coil_pts = []
    for k in range(32):
        tk = k / 31.0
        a = tk * 3.6 * 2.0 * math.pi
        rr = 0.038 + tk * 0.105
        cz = coil_c.z + (0.014 * (1.0 - tk) if tk < 0.35 else 0.0)
        coil_pts.append(Vector((coil_c.x + math.cos(a) * rr, coil_c.y + math.sin(a) * rr, cz)))
    loft_tube(bm_rope, coil_pts, [0.0135] * len(coil_pts), segs=5)
    loft_tube(bm_rope, [coil_pts[-1], Vector((0.14, 0.22, 0.442)), Vector((bollard_xy.x - 0.06, bollard_xy.y + 0.05, 0.495))],
              [0.0135, 0.0135, 0.0135], segs=5)

    objs.append(make_bmesh_obj("Dock_MooringRope", bm_rope, mat_rope, smooth=True))

    # 5. Tall Riverside Reeds & Cattails Along the Bank Edge (H up to ~1.14, framing dock cleanly!)
    bm_reeds = bmesh.new()
    bm_cats = bmesh.new()
    reed_sites = [
        ((-1.26, -0.44, 0.12), 11, 3, 1.00, 261),
        ((-0.94, -0.60, 0.06), 10, 3, 1.04, 262),
        ((-1.28,  0.54, 0.12), 11, 3, 1.02, 263),
        ((-0.96,  0.74, 0.05), 10, 3, 1.06, 264),
        ((-1.02, -0.22, 0.06),  8, 2, 0.92, 265),
    ]
    for rpos, nb, nc, mh, rsd in reed_sites:
        add_reeds_and_cattails(bm_reeds, bm_cats, rpos, n_blades=nb, n_cattails=nc, max_h=mh, seed=rsd)

    objs.append(make_bmesh_obj("Dock_RiversideReeds", bm_reeds, mat_reeds, smooth=False))
    objs.append(make_bmesh_obj("Dock_Cattails", bm_cats, mat_cattail, smooth=False))

    log_scene_bounds("terrain_river_rowboat", objs)
    export_and_verify_terrain("terrain_river_rowboat", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# PIECE 3: terrain_cliff_arch (Natural Pyrenean Limestone Cliff Arch)
# ---------------------------------------------------------------------------

def build_windbent_alpine_sapling(prefix, base_pos, height, wind_dir_xy, mat_bark, mat_pine_dark, mat_pine_mid, mat_pine_hi, seed=1):
    """
    Build a rugged, dramatic wind-bent Pyrenean alpine pine sapling rooted atop a cliff arch,
    with exposed gripping roots, curved windswept trunk, and lush downwind evergreen boughs.
    """
    rng = random.Random(seed)
    bp = Vector(base_pos)
    wdir = Vector((wind_dir_xy[0], wind_dir_xy[1], 0.0)).normalized()
    objs = []

    bm_tr = bmesh.new()
    n_seg = 9
    pts = []
    rads = []
    base_r = height * 0.064
    for i in range(n_seg):
        t = i / float(n_seg - 1)
        bend = height * 0.48 * (t ** 1.55)
        wz = -0.05 + height * 0.88 * (t ** 0.90)
        pts.append(bp + wdir * bend + Vector((0.0, math.sin(t * 3.2) * 0.035, wz)))
        flare = 1.48 if i == 0 else 1.0
        rads.append(max(0.013, base_r * (1.0 - 0.78 * (t ** 0.85)) * flare))
    loft_tube(bm_tr, pts, rads, segs=7)

    # 4 exposed gnarled roots clutching down over the limestone arch top
    for ri in range(4):
        ra = (2.0 * math.pi * ri / 4.0) + rng.uniform(-0.28, 0.28)
        rdir = Vector((math.cos(ra), math.sin(ra), 0.0))
        rlen = base_r * rng.uniform(3.4, 5.0)
        r_pts = [
            bp + Vector((0, 0, 0.045)) + rdir * (base_r * 0.4),
            bp + Vector((0, 0, 0.010)) + rdir * (rlen * 0.55),
            bp + Vector((0, 0, -0.090)) + rdir * rlen,
        ]
        loft_tube(bm_tr, r_pts, [base_r * 0.50, base_r * 0.32, 0.011], segs=5)
    objs.append(make_bmesh_obj(f"{prefix}_Trunk", bm_tr, mat_bark, smooth=False))

    bm_d, bm_m, bm_h = bmesh.new(), bmesh.new(), bmesh.new()
    wind_yaw = math.atan2(wdir.y, wdir.x)

    n_tiers = 6
    for ti in range(n_tiers):
        tf = ti / float(n_tiers - 1)
        f_idx = (0.30 + 0.66 * tf) * (n_seg - 1)
        idx = min(n_seg - 2, int(f_idx))
        lt = f_idx - idx
        c_pt = pts[idx].lerp(pts[idx + 1], lt)

        tier_len = height * (0.44 * (1.0 - 0.62 * tf) + 0.09)
        n_boughs = 7 if tf < 0.65 else 5
        for bi in range(n_boughs):
            ang = wind_yaw + (2.0 * math.pi * bi / n_boughs) + ti * 0.55 + rng.uniform(-0.18, 0.18)
            align = math.cos(ang - wind_yaw)
            wind_scale = 1.0 + 0.48 * align
            blen = tier_len * wind_scale * rng.uniform(0.85, 1.15)
            bw = blen * rng.uniform(0.24, 0.34)
            droop = blen * rng.uniform(0.18, 0.28)
            curl = blen * 0.09
            thick = max(0.024, blen * 0.18)

            target_bm = bm_d if (tf < 0.30 and bi % 2 == 0) else (bm_h if tf > 0.65 else bm_m)
            _build_pine_bough_frond(
                target_bm, c_pt, ang, blen, bw, droop, curl, thick, rng,
                wind_vec=wdir * (blen * 0.32),
            )

    top_p = pts[-1]
    _build_pine_bough_frond(bm_h, top_p, wind_yaw, height * 0.24, height * 0.08, droop=-0.03, curl_up=0.02, thick=0.030, rng=rng, wind_vec=wdir * 0.10)
    loft_tube(bm_h, [top_p, top_p + wdir * 0.08 + Vector((0, 0, height * 0.08)), top_p + wdir * 0.16 + Vector((0, 0, height * 0.15))],
              [0.036, 0.024, 0.005], segs=5)

    objs.append(make_bmesh_obj(f"{prefix}_BoughsDark", bm_d, mat_pine_dark, smooth=False))
    objs.append(make_bmesh_obj(f"{prefix}_BoughsMid", bm_m, mat_pine_mid, smooth=False))
    objs.append(make_bmesh_obj(f"{prefix}_BoughsHi", bm_h, mat_pine_hi, smooth=False))
    return objs


def build_terrain_cliff_arch():
    clear_scene()
    objs = []

    # Crisp Pyrenean grey-white stratified karst limestone palette
    mat_lime_l = make_pbr_mat("Arch_LimestoneLight", "#9b9e9f", roughness=0.82, mobile_mat_type=0)
    mat_lime_m = make_pbr_mat("Arch_LimestoneMid", "#81868a", roughness=0.84, mobile_mat_type=0)
    mat_lime_d = make_pbr_mat("Arch_LimestoneDark", "#676c72", roughness=0.86, mobile_mat_type=0)
    mat_lime_w = make_pbr_mat("Arch_LimestoneWarm", "#918c7f", roughness=0.84, mobile_mat_type=0)

    mat_earth = make_pbr_mat("Arch_ScreeEarth", "#50473c", roughness=0.90, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Arch_Moss", "#4a6c2f", roughness=0.86, mobile_mat_type=0)
    mat_moss_hi = make_pbr_mat("Arch_MossHi", "#608239", roughness=0.84, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Arch_Grass", "#4f7332", roughness=0.84, mobile_mat_type=0)

    mat_pine_bark = make_pbr_mat("Arch_PineBark", "#4d3827", roughness=0.88, mobile_mat_type=0)
    mat_pine_d = make_pbr_mat("Arch_PineDark", "#253b24", roughness=0.84, mobile_mat_type=0)
    mat_pine_m = make_pbr_mat("Arch_PineMid", "#304d2c", roughness=0.82, mobile_mat_type=0)
    mat_pine_h = make_pbr_mat("Arch_PineHi", "#406338", roughness=0.80, mobile_mat_type=0)

    # 1. Walkable Archway Clearance Guard (strictly >= 1.74W x 2.12H clear hero passage!)
    ARCH_HALF_W = 0.87
    ARCH_LEG_Z  = 1.32
    ARCH_PEAK_Z = 2.12

    def enforce_arch_clearance(obj, role="pillar"):
        mw = obj.matrix_world
        inv = mw.inverted()
        for v in obj.data.vertices:
            wp = mw @ v.co
            if role == "pillar":
                if wp.z < ARCH_LEG_Z:
                    if abs(wp.x) < ARCH_HALF_W:
                        wp.x = ARCH_HALF_W if wp.x >= 0.0 else -ARCH_HALF_W
                        v.co = inv @ wp
                elif wp.z < ARCH_PEAK_Z:
                    dz = (wp.z - ARCH_LEG_Z) / (ARCH_PEAK_Z - ARCH_LEG_Z)
                    min_x = ARCH_HALF_W * math.sqrt(max(0.0, 1.0 - dz * dz))
                    if abs(wp.x) < min_x:
                        wp.x = min_x if wp.x >= 0.0 else -min_x
                        v.co = inv @ wp
            elif role == "span":
                if abs(wp.x) < ARCH_HALF_W:
                    dx = abs(wp.x) / ARCH_HALF_W
                    min_z = ARCH_LEG_Z + (ARCH_PEAK_Z - ARCH_LEG_Z) * math.sqrt(max(0.0, 1.0 - dx * dx))
                    if wp.z < min_z:
                        wp.z = min_z
                        v.co = inv @ wp
            elif role == "scree":
                if abs(wp.x) < 0.84 and wp.z > 0.02:
                    wp.x = 0.84 if wp.x >= 0.0 else -0.84
                    v.co = inv @ wp
        obj.data.update()

    # 2. Separate Grounded Scree Aprons Under Left & Right Pillars (Central walkable path 100% clear!)
    for side_s, tag in [(-1.0, "L"), (1.0, "R")]:
        apron = add_ground_turf_pad(f"Arch_ScreePad_{tag}", (side_s * 1.34, 0.0, 0.0), rx=0.56, ry=0.98, height=0.072, mat=mat_earth, seed=310 + int(side_s))
        enforce_arch_clearance(apron, role="scree")
        objs.append(apron)

    # 3. Bold Stratified Karst Limestone Stepped Pillars (Built from cohesive angular limestone strata slabs!)
    # Each tier steps slightly inward as it climbs, giving authentic Pyrenean sedimentary cliff geology!
    karst_slabs = [
        # --- LEFT PILLAR (x ~ -1.34, broad rugged stepped footing -> sturdy mid -> corbeled haunch) ---
        ("Arch_L_Tier1A", (-1.36,  0.02, 0.24), (0.86, 1.48, 0.50), mat_lime_m, ( 0,  2,  4), 401, 0.94, "pillar"),
        ("Arch_L_Tier1B", (-1.52, -0.34, 0.34), (0.58, 0.78, 0.68), mat_lime_w, ( 2, -4, 14), 402, 0.90, "pillar"),
        ("Arch_L_Tier1C", (-1.48,  0.46, 0.40), (0.60, 0.74, 0.80), mat_lime_d, (-2,  3,-12), 403, 0.88, "pillar"),

        ("Arch_L_Tier2A", (-1.30,  0.00, 0.76), (0.76, 1.24, 0.56), mat_lime_l, ( 0, -2, -6), 404, 0.92, "pillar"),
        ("Arch_L_Tier2B", (-1.42,  0.22, 1.04), (0.64, 0.92, 0.32), mat_lime_w, ( 1,  3, 10), 405, 0.94, "pillar"),

        ("Arch_L_Tier3A", (-1.22, -0.02, 1.32), (0.68, 1.06, 0.52), mat_lime_m, ( 0,  4,  5), 406, 0.90, "pillar"),
        ("Arch_L_Tier3B", (-1.14,  0.06, 1.76), (0.68, 0.96, 0.44), mat_lime_l, (-1, 10, -4), 407, 0.92, "pillar"),

        # Corbeled left arch haunch canting dramatically inward over the passage
        ("Arch_L_Haunch", (-0.86,  0.02, 2.14), (0.84, 0.92, 0.46), mat_lime_w, ( 0, 22,  3), 408, 0.92, "span"),

        # --- RIGHT PILLAR (x ~ +1.34, naturally asymmetrical stepped karst buttresses!) ---
        ("Arch_R_Tier1A", ( 1.36, -0.02, 0.24), (0.86, 1.46, 0.50), mat_lime_d, ( 0, -2, -5), 411, 0.94, "pillar"),
        ("Arch_R_Tier1B", ( 1.50,  0.36, 0.32), (0.56, 0.76, 0.64), mat_lime_m, (-2,  4,-14), 412, 0.90, "pillar"),
        ("Arch_R_Tier1C", ( 1.48, -0.44, 0.38), (0.58, 0.74, 0.76), mat_lime_w, ( 2, -3, 12), 413, 0.88, "pillar"),

        ("Arch_R_Tier2A", ( 1.30,  0.02, 0.74), (0.76, 1.22, 0.54), mat_lime_l, ( 0,  2,  6), 414, 0.92, "pillar"),
        ("Arch_R_Tier2B", ( 1.40, -0.20, 1.00), (0.62, 0.88, 0.30), mat_lime_d, (-1, -3, -9), 415, 0.94, "pillar"),

        ("Arch_R_Tier3A", ( 1.22,  0.02, 1.30), (0.68, 1.04, 0.52), mat_lime_w, ( 0, -4, -4), 416, 0.90, "pillar"),
        ("Arch_R_Tier3B", ( 1.12, -0.06, 1.74), (0.66, 0.94, 0.44), mat_lime_m, ( 1,-10,  5), 417, 0.92, "pillar"),

        # Corbeled right arch haunch
        ("Arch_R_Haunch", ( 0.86, -0.02, 2.12), (0.82, 0.90, 0.44), mat_lime_l, ( 0,-22, -4), 418, 0.92, "span"),

        # --- SPANNING KEYSTONE LIMESTONE ARCH BRIDGE (Z = 2.12..2.58, rugged natural crest!) ---
        ("Arch_Span_L",   (-0.42,  0.02, 2.34), (0.78, 0.88, 0.38), mat_lime_l, ( 0,  8,  2), 421, 0.92, "span"),
        ("Arch_Span_C",   ( 0.00,  0.00, 2.36), (0.82, 0.86, 0.36), mat_lime_m, ( 0, -2, -3), 422, 0.92, "span"),
        ("Arch_Span_R",   ( 0.44, -0.02, 2.32), (0.76, 0.86, 0.36), mat_lime_l, ( 0, -8,  4), 423, 0.92, "span"),
        # Upper stepped karst capstone shelves on arch bridge top (creating dramatic ridge ledges!)
        ("Arch_Cap_L",    (-0.46,  0.06, 2.52), (0.72, 0.70, 0.20), mat_lime_w, ( 1,  4, -6), 424, 0.88, "span"),
        ("Arch_Cap_C",    (-0.04, -0.02, 2.53), (0.74, 0.72, 0.18), mat_lime_l, (-1, -2,  5), 425, 0.88, "span"),
        ("Arch_Cap_R",    ( 0.42,  0.04, 2.47), (0.66, 0.66, 0.18), mat_lime_d, ( 1, -5, -4), 426, 0.88, "span"),
    ]
    for sname, spos, sdims, smat, srot, ssd, stap, srole in karst_slabs:
        sobj = add_karst_strata_slab(sname, spos, sdims, smat, rot_deg(*srot), seed=ssd, taper_top=stap, bevel_amt=0.055)
        enforce_arch_clearance(sobj, role=srole)
        objs.append(sobj)

    # 4. Lush Mossy Terraces Hugging the Stepped Karst Ledges & Broad Arch Crown!
    moss_ledges = [
        ("Arch_MossCrestL",  (-0.50,  0.06, 2.61), 0.36, 0.28, 0.064, mat_moss,    441,  12),
        ("Arch_MossCrestC",  (-0.08, -0.02, 2.61), 0.40, 0.30, 0.068, mat_moss_hi, 442,  -8),
        ("Arch_MossCrestR",  ( 0.40,  0.04, 2.55), 0.34, 0.26, 0.060, mat_moss,    443,  18),
        ("Arch_MossLedgeL1", (-1.52, -0.34, 0.68), 0.28, 0.32, 0.058, mat_moss_hi, 444,  22),
        ("Arch_MossLedgeL2", (-1.44,  0.22, 1.19), 0.28, 0.32, 0.058, mat_moss,    445, -15),
        ("Arch_MossLedgeL3", (-1.48,  0.46, 0.80), 0.26, 0.28, 0.054, mat_moss_hi, 446,  32),
        ("Arch_MossLedgeR1", ( 1.48, -0.44, 0.76), 0.28, 0.30, 0.058, mat_moss,    447, -24),
        ("Arch_MossLedgeR2", ( 1.42, -0.20, 1.15), 0.26, 0.30, 0.055, mat_moss_hi, 448,  14),
        ("Arch_MossLedgeR3", ( 1.50,  0.36, 0.64), 0.26, 0.28, 0.054, mat_moss,    449, -18),
    ]
    for mname, mpos, mrx, mry, mh, mmat, msd, mrz in moss_ledges:
        objs.append(add_moss_cap(mname, mpos, mrx, mry, mh, mmat, seed=msd, rot_z=mrz))

    # 5. Heroic Wind-Bent Alpine Pine Sapling Growing Atop the Arch (Z ~ 2.55 -> 3.30!)
    objs.extend(build_windbent_alpine_sapling(
        "Arch_PineSapling",
        base_pos=(-0.28, 0.04, 2.56),
        height=0.82,
        wind_dir_xy=(0.94, -0.24),
        mat_bark=mat_pine_bark,
        mat_pine_dark=mat_pine_d,
        mat_pine_mid=mat_pine_m,
        mat_pine_hi=mat_pine_h,
        seed=460,
    ))

    # 6. Rocky Scree Boulders & Fractured Limestone Talus Around Both Pillar Bases (Clear of Archway!)
    scree_rocks = [
        ("Arch_ScreeL1", (-1.66, -0.60, 0.0), (0.24, 0.20, 0.24), mat_lime_l,  22, 471),
        ("Arch_ScreeL2", (-1.18, -0.82, 0.0), (0.22, 0.17, 0.18), mat_lime_d, -34, 472),
        ("Arch_ScreeL3", (-1.72,  0.26, 0.0), (0.20, 0.17, 0.20), mat_lime_m,  48, 473),
        ("Arch_ScreeL4", (-1.22,  0.80, 0.0), (0.23, 0.19, 0.20), mat_lime_w, -18, 474),
        ("Arch_ScreeL5", (-0.98, -0.66, 0.0), (0.14, 0.12, 0.12), mat_lime_l,  12, 475),
        ("Arch_ScreeR1", ( 1.66,  0.58, 0.0), (0.24, 0.20, 0.22), mat_lime_m, -26, 476),
        ("Arch_ScreeR2", ( 1.18, -0.82, 0.0), (0.22, 0.18, 0.19), mat_lime_l,  38, 477),
        ("Arch_ScreeR3", ( 1.70, -0.24, 0.0), (0.20, 0.17, 0.19), mat_lime_d, -42, 478),
        ("Arch_ScreeR4", ( 1.24,  0.78, 0.0), (0.22, 0.18, 0.18), mat_lime_w,  16, 479),
        ("Arch_ScreeR5", ( 0.98,  0.64, 0.0), (0.14, 0.12, 0.12), mat_lime_l, -14, 480),
    ]
    for sname, spos, srad, smat, syaw, ssd in scree_rocks:
        so = add_craggy_rock(sname, spos, srad, smat, rot_deg(0, 0, syaw), seed=ssd, subdivs=1, strata=0.12)
        enforce_arch_clearance(so, role="scree")
        objs.append(so)

    # 7. Hardy Alpine Grass Tufts & Rock Ferns Around Both Pillar Bases & Arch Crest Ledges
    bm_veg = bmesh.new()
    for gi, (gx, gy, gz, gh) in enumerate([
        (-1.42, -0.78, 0.032, 0.20),
        (-1.68, -0.14, 0.030, 0.18),
        (-1.04,  0.74, 0.032, 0.18),
        ( 1.44, -0.76, 0.032, 0.20),
        ( 1.68,  0.14, 0.030, 0.18),
        ( 1.06, -0.72, 0.032, 0.18),
        (-0.56,  0.14, 2.61,  0.18),
        ( 0.46,  0.04, 2.55,  0.17),
        (-1.48,  0.22, 1.20,  0.15),
        ( 1.44, -0.20, 1.16,  0.15),
    ]):
        add_grass_tuft(bm_veg, (gx, gy, gz), height=gh, spread=0.12, blades=7, seed=490 + gi)

    for fi, (fx, fy, fz, fsc) in enumerate([
        (-1.02, -0.44, 0.040, 0.96),
        ( 1.04,  0.42, 0.040, 0.96),
        (-1.54,  0.56, 0.038, 0.92),
        ( 1.56, -0.54, 0.038, 0.92),
    ]):
        add_fern_cluster(bm_veg, (fx, fy, fz), scale=fsc, fronds=6, seed=510 + fi)

    objs.append(make_bmesh_obj("Arch_AlpineVegetation", bm_veg, mat_grass, smooth=False))

    log_scene_bounds("terrain_cliff_arch", objs)
    export_and_verify_terrain("terrain_cliff_arch", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# CLI Entrypoint (supports `-- <asset_id> ...`)
# ---------------------------------------------------------------------------

def main():
    targets = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()
    builders = [
        ("terrain_autumn_birch", build_terrain_autumn_birch),
        ("terrain_river_rowboat", build_terrain_river_rowboat),
        ("terrain_cliff_arch", build_terrain_cliff_arch),
    ]
    for tid, fn in builders:
        if targets and tid not in targets:
            continue
        print(f"\n================ BUILDING {tid} ================")
        fn()


if __name__ == "__main__":
    main()
