"""
MONTAILLOU TABLETOP RPG — Volumetric Golden Wheat Farms & Weeping River Gorge Kit (Blender 5.2.1)

Builds, exports (.glb + WebGL2 mobile .json), and renders 4-angle studio QA sheets for:
  1. kit_wheat_field_patch   — 3D volumetric golden wheat field parcel (4.2 x 4.2, H ~0.85)
  2. kit_blight_briar_patch  — Corrupted blighted wheat & glowing thorn briar patch (4.0 x 4.0, H ~1.05)
  3. kit_mill_waterfall_weir — Mossy stone watermill weir & timber mill-race flume (4.4 x 3.2, H ~1.55)
  4. kit_river_cascade_falls — Stepped rocky alpine gorge waterfall cascade (4.6 x 2.6, H ~1.75)
  5. kit_stepping_stone_ford — River crossing stepping-stone ford with cattails (4.4 x 2.4, H ~0.42)
  6. kit_weeping_willow_tree — Gnarled riverside weeping willow with drooping curtains (3.6 x 3.6, H ~4.20)

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y; grounded cleanly at Z = 0.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

BLENDER_DIR = os.path.dirname(os.path.abspath(__file__))
if BLENDER_DIR not in sys.path:
    sys.path.insert(0, BLENDER_DIR)

from fantasy_shared import (
    clear_scene,
    export_and_verify_terrain,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ---------------------------------------------------------------------------
# Shared Watertight Organic Sculpting Primitives (Zero Booleans, Zero Z-Fighting)
# ---------------------------------------------------------------------------

def _merge_bmesh(dst_bm, src_bm):
    """Merge src_bm cleanly into dst_bm and free src_bm."""
    src_bm.verts.ensure_lookup_table()
    vmap = [dst_bm.verts.new(v.co) for v in src_bm.verts]
    for f in src_bm.faces:
        try:
            dst_bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    src_bm.free()


def bm_add_craggy_rock(bm, center, radii, rot_mat3=None, seed=1, subdivs=2, strata=0.16, flat_base=True):
    """Add a crisp faceted limestone/river boulder directly into a BMesh."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)

    planes = []
    for _ in range(5):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.55, 1.0))).normalized()
        cut = rng.uniform(0.62, 0.88)
        planes.append((d, cut))

    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    p3 = rng.uniform(0, 6.28)

    for v in tmp.verts:
        p = v.co.copy()
        for d, cut in planes:
            proj = p.dot(d)
            if proj > cut:
                p -= d * ((proj - cut) * 0.72)
        n1 = math.sin(p.x * 4.2 + p1) * math.cos(p.y * 3.8 + p2)
        n2 = math.sin(p.z * 7.2 + p.x * 2.5 + p3) * strata
        p *= (1.0 + 0.14 * n1 + n2)
        p.x *= radii[0]
        p.y *= radii[1]
        if flat_base:
            z_norm = max(0.0, p.z * 0.5 + 0.5)
            p.z = (z_norm ** 0.90) * radii[2] * 1.12
            if p.z < 0.03:
                p.x *= 1.05
                p.y *= 1.05
        else:
            p.z *= radii[2]
        v.co = p

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    _merge_bmesh(bm, tmp)


def bm_add_moss_pad(bm, center, rx, ry, height, seed=11, rot_z=0.0, subdivs=2, droop=0.22):
    """Add an organic bumpy moss cushion that hugs/drapes snugly over rocks or soil."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in tmp.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        r_xy = math.hypot(p.x, p.y)
        lobe = 1.0 + 0.18 * math.sin(ang * 3.0 + p1) + 0.11 * math.cos(ang * 5.0 + p2)
        p.x *= rx * lobe
        p.y *= ry * lobe
        if p.z < 0.0:
            p.z = p.z * height * 0.35 - droop * height * (r_xy ** 1.5)
        else:
            bump = 1.0 + 0.20 * math.sin(p.x * 7.5 + p1) * math.cos(p.y * 7.5 + p2)
            p.z = (p.z ** 0.78) * height * bump - droop * height * (r_xy ** 1.8)
        v.co = p
    rm = rot_deg(0, 0, rot_z).to_4x4()
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    _merge_bmesh(bm, tmp)


def bm_add_pebble(bm, center, rx, ry, rz, rot_z=0.0, seed=1):
    """Add a smooth rounded river pebble directly into a BMesh."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=1.0)
    p1 = rng.uniform(0, 6.28)
    for v in tmp.verts:
        p = v.co.copy()
        lobe = 1.0 + 0.12 * math.sin(math.atan2(p.y, p.x) * 3.0 + p1)
        p.x *= rx * lobe
        p.y *= ry * lobe
        p.z *= rz
        v.co = p
    rm = rot_deg(rng.uniform(-6, 6), rng.uniform(-6, 6), rot_z).to_4x4()
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    _merge_bmesh(bm, tmp)


def bm_add_foam_blob(bm, center, rx, ry, rz, seed=1, subdivs=1):
    """Add a billowing sculpted white-water foam cushion directly into a BMesh."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in tmp.verts:
        p = v.co.copy()
        wob = 1.0 + 0.22 * math.sin(p.x * 4.5 + p1) * math.cos(p.y * 4.2 + p2)
        p.x *= rx * wob
        p.y *= ry * wob
        p.z = (p.z * 0.42 if p.z < 0 else p.z) * rz * (0.9 + 0.18 * math.sin(p.x * 6.0 + p2))
        v.co = p
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)), verts=tmp.verts)
    _merge_bmesh(bm, tmp)


def bm_add_heightfield_slab(bm, x_min, x_max, y_min, y_max, nx, ny, z_top_fn, z_bot=0.0, taper_edge=0.0):
    """Build a watertight sculpted terrain/water/soil pad with custom top height function."""
    dx = (x_max - x_min) / nx
    dy = (y_max - y_min) / ny
    top_grid = []
    bot_grid = []
    for iy in range(ny + 1):
        ty = iy / ny
        y = y_min + iy * dy
        trow = []
        brow = []
        for ix in range(nx + 1):
            tx = ix / nx
            x = x_min + ix * dx
            zt = z_top_fn(x, y, tx, ty)
            if taper_edge > 0.0:
                ex = min(tx, 1.0 - tx) / taper_edge
                ey = min(ty, 1.0 - ty) / taper_edge
                edge_f = min(1.0, min(ex, ey))
                zt = z_bot + max(0.015, (zt - z_bot) * (0.25 + 0.75 * edge_f))
            trow.append(bm.verts.new(Vector((x, y, zt))))
            brow.append(bm.verts.new(Vector((x, y, z_bot))))
        top_grid.append(trow)
        bot_grid.append(brow)

    for iy in range(ny):
        for ix in range(nx):
            bm.faces.new((
                top_grid[iy][ix],
                top_grid[iy][ix + 1],
                top_grid[iy + 1][ix + 1],
                top_grid[iy + 1][ix],
            ))
            bm.faces.new((
                bot_grid[iy][ix],
                bot_grid[iy + 1][ix],
                bot_grid[iy + 1][ix + 1],
                bot_grid[iy][ix + 1],
            ))
    for ix in range(nx):
        bm.faces.new((bot_grid[0][ix], bot_grid[0][ix + 1], top_grid[0][ix + 1], top_grid[0][ix]))
        bm.faces.new((bot_grid[ny][ix + 1], bot_grid[ny][ix], top_grid[ny][ix], top_grid[ny][ix + 1]))
    for iy in range(ny):
        bm.faces.new((bot_grid[iy + 1][0], bot_grid[iy][0], top_grid[iy][0], top_grid[iy + 1][0]))
        bm.faces.new((bot_grid[iy][nx], bot_grid[iy + 1][nx], top_grid[iy + 1][nx], top_grid[iy][nx]))


def bm_add_waterfall_sheet(bm, x_min, x_max, nx, y_top, z_top, y_bot, z_bot, nz=10, thickness=0.095, phase=0.0):
    """
    Build a SINGLE continuous, watertight, smoothly fluted curved waterfall sheet pouring
    forward toward -Y. Eliminates vertical seam artifacts from overlapping ribbons!
    """
    front_grid = []
    back_grid = []
    for iz in range(nz + 1):
        t = iz / nz
        # Smooth parabolic waterfall arc
        y_base = y_top + (y_bot - y_top) * (t ** 0.72)
        z_base = z_top + (z_bot - z_top) * (t ** 1.62)
        # Approximate outward normal in YZ plane
        dy_dt = (y_bot - y_top) * 0.72 * max(0.05, t) ** (-0.28)
        dz_dt = (z_bot - z_top) * 1.62 * max(0.05, t) ** 0.62
        tang = Vector((0.0, dy_dt, dz_dt)).normalized()
        out_n = Vector((0.0, -tang.z, tang.y)).normalized()
        if out_n.y > 0.0:
            out_n = -out_n

        frow = []
        brow = []
        for ix in range(nx + 1):
            u = ix / nx
            x = x_min + (x_max - x_min) * u
            # Organic vertical water flutes + gentle edge rounding
            edge_soft = math.sin(u * math.pi) ** 0.35
            flute = (0.028 * math.sin(u * math.pi * 7.0 + phase) + 0.016 * math.cos(u * math.pi * 13.0 - phase * 0.7)) * math.sin(t * math.pi)
            ripple = 0.012 * math.sin(t * 11.0 + u * 9.0 + phase)
            p_mid = Vector((x, y_base, z_base))
            frow.append(bm.verts.new(p_mid + out_n * (thickness * 0.55 * edge_soft + flute + ripple)))
            brow.append(bm.verts.new(p_mid - out_n * (thickness * 0.45)))
        front_grid.append(frow)
        back_grid.append(brow)

    for iz in range(nz):
        for ix in range(nx):
            bm.faces.new((front_grid[iz][ix], front_grid[iz][ix + 1], front_grid[iz + 1][ix + 1], front_grid[iz + 1][ix]))
            bm.faces.new((back_grid[iz][ix], back_grid[iz + 1][ix], back_grid[iz + 1][ix + 1], back_grid[iz][ix + 1]))
    # Top, bottom, left, right caps
    for ix in range(nx):
        bm.faces.new((back_grid[0][ix], back_grid[0][ix + 1], front_grid[0][ix + 1], front_grid[0][ix]))
        bm.faces.new((front_grid[nz][ix], front_grid[nz][ix + 1], back_grid[nz][ix + 1], back_grid[nz][ix]))
    for iz in range(nz):
        bm.faces.new((back_grid[iz + 1][0], back_grid[iz][0], front_grid[iz][0], front_grid[iz + 1][0]))
        bm.faces.new((front_grid[iz + 1][nx], front_grid[iz][nx], back_grid[iz][nx], back_grid[iz + 1][nx]))


def bm_add_closed_ribbon(bm, centerline_pts, widths, thickness=0.025, side_hint=Vector((1, 0, 0))):
    """Build a watertight 3D ribbon along centerline_pts."""
    n = len(centerline_pts)
    if n < 2:
        return
    rings = []
    for i in range(n):
        p = Vector(centerline_pts[i])
        if i == 0:
            t = (Vector(centerline_pts[1]) - p).normalized()
        elif i == n - 1:
            t = (p - Vector(centerline_pts[-2])).normalized()
        else:
            t = (Vector(centerline_pts[i + 1]) - Vector(centerline_pts[i - 1])).normalized()
        s = side_hint - t * side_hint.dot(t)
        if s.length < 1e-5:
            alt = Vector((0, 1, 0)) if abs(t.y) < 0.8 else Vector((1, 0, 0))
            s = alt - t * alt.dot(t)
        s.normalize()
        nrm = t.cross(s).normalized()
        hw = widths[i] * 0.5
        ht = thickness * 0.5
        v0 = bm.verts.new(p - s * hw + nrm * ht)
        v1 = bm.verts.new(p + s * hw + nrm * ht)
        v2 = bm.verts.new(p + s * hw - nrm * ht)
        v3 = bm.verts.new(p - s * hw - nrm * ht)
        rings.append((v0, v1, v2, v3))

    for i in range(n - 1):
        ra, rb = rings[i], rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
    bm.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))


def bm_add_irregular_slab(bm, center, rx, ry, height, rot_z=0.0, seed=1, segs=8):
    """Add an irregular jagged polygonal cracked-earth plate (watertight chamfered prism)."""
    rng = random.Random(seed)
    rz = math.radians(rot_z)
    cz, sz = math.cos(rz), math.sin(rz)
    radii_k = [rng.uniform(0.76, 1.18) for _ in range(segs)]
    angles_k = [2.0 * math.pi * k / segs + rng.uniform(-0.14, 0.14) for k in range(segs)]

    def make_ring(scale_xy, z_off):
        pts = []
        for k in range(segs):
            a = angles_k[k]
            rk = radii_k[k]
            lx = math.cos(a) * rx * rk * scale_xy
            ly = math.sin(a) * ry * rk * scale_xy
            wx = center[0] + lx * cz - ly * sz
            wy = center[1] + lx * sz + ly * cz
            pts.append(bm.verts.new(Vector((wx, wy, center[2] + z_off))))
        return pts

    r_bot = make_ring(1.04, 0.0)
    r_mid = make_ring(1.00, height * 0.72)
    r_top = make_ring(0.86, height)
    for ra, rb in [(r_bot, r_mid), (r_mid, r_top)]:
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(r_bot)))
    bm.faces.new(r_top)


def print_bbox(tag, objs):
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for c in o.bound_box:
            w = mw @ Vector(c)
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn
    print(f"[BBOX] {tag}: size=({sz.x:.2f}, {sz.y:.2f}, {sz.z:.2f}) min=({mn.x:.2f},{mn.y:.2f},{mn.z:.2f}) max=({mx.x:.2f},{mx.y:.2f},{mx.z:.2f})")


# ===========================================================================
# 1. kit_wheat_field_patch — 3D Volumetric Golden Wheat Field Parcel
#    Dimensions: 4.2u x 4.2u, 0.85u tall (concept_v2_06a)
# ===========================================================================

def _bm_add_wheat_tuft(bm_stalk, bm_head, base_pos, height, lean_vec, yaw, rng):
    """
    Sculpt a fine, lush miniature-flock wheat tuft:
    4 slender curving golden stalks topped with plump refined nodding wheat ears.
    """
    for k in range(4):
        ang = yaw + k * (math.pi * 0.5) + rng.uniform(-0.32, 0.32)
        spread = rng.uniform(0.04, 0.11)
        h_k = height * rng.uniform(0.84, 1.04)
        p0 = base_pos + Vector((math.cos(ang) * 0.04, math.sin(ang) * 0.04, 0.0))
        p1 = base_pos + Vector((
            math.cos(ang) * spread + lean_vec.x * 0.35,
            math.sin(ang) * spread + lean_vec.y * 0.35,
            h_k * 0.58,
        ))
        ear_dir = Vector((
            math.cos(ang) * 0.28 + lean_vec.x * 1.05,
            math.sin(ang) * 0.28 + lean_vec.y * 1.05,
            0.78,
        )).normalized()
        p2 = p1 + ear_dir * (h_k * 0.24)
        p3 = p2 + (ear_dir + Vector((lean_vec.x * 0.70, lean_vec.y * 0.70, -0.45))).normalized() * (h_k * 0.18)

        # Slender straw stalk
        bm_add_cyl_between(bm_stalk, p0, p1, 0.022, 0.016, segs=4, cap=True)
        # Refined 3-ring nodding golden grain ear
        loft_tube(bm_head, [p1, p2, p3], [0.017, 0.033, 0.008], segs=4, cap_start=True, cap_end=True)


def build_kit_wheat_field_patch():
    clear_scene()
    rng = random.Random(601)
    objs = []

    mat_soil = make_pbr_mat("WF_Soil", "#5a442d", roughness=0.90, mobile_mat_type=0)
    mat_grass = make_pbr_mat("WF_GrassVerge", "#5b7338", roughness=0.86, mobile_mat_type=0)
    mat_straw_bed = make_pbr_mat("WF_StrawFlock", "#b68732", roughness=0.86, mobile_mat_type=0)
    mat_straw = make_pbr_mat("WF_StrawStalks", "#a97b2c", roughness=0.86, mobile_mat_type=0)
    mat_gold_a = make_pbr_mat("WF_WheatGoldA", "#dfa93d", roughness=0.82, mobile_mat_type=0)
    mat_gold_b = make_pbr_mat("WF_WheatGoldB", "#ca8e2d", roughness=0.84, mobile_mat_type=0)
    mat_gold_c = make_pbr_mat("WF_WheatGoldC", "#ecc562", roughness=0.80, mobile_mat_type=0)
    mat_fence = make_pbr_mat("WF_FenceOak", "#5d4631", roughness=0.88, mobile_mat_type=0)
    mat_fence_d = make_pbr_mat("WF_FenceOakD", "#473525", roughness=0.90, mobile_mat_type=0)
    mat_flw_red = make_pbr_mat("WF_PoppyRed", "#c93e2e", roughness=0.78, mobile_mat_type=0)
    mat_flw_blu = make_pbr_mat("WF_Cornflower", "#4d78ba", roughness=0.78, mobile_mat_type=0)
    mat_flw_wht = make_pbr_mat("WF_Chamomile", "#efe4c2", roughness=0.78, mobile_mat_type=0)

    # 1. Furrowed warm soil pad (4.20 x 4.20, Z = 0.0 to 0.11)
    bm_soil = bmesh.new()
    def soil_z(x, y, tx, ty):
        furrow = 0.028 * math.sin((y + 1.92) * (math.pi * 2.0 / 0.34)) if y < 1.56 else 0.0
        undul = 0.012 * math.sin(x * 1.4 + 0.5) * math.cos(y * 1.2)
        return 0.080 + furrow + undul

    bm_add_heightfield_slab(bm_soil, -2.08, 2.08, -2.08, 2.08, 18, 22, soil_z, z_bot=0.0, taper_edge=0.07)
    objs.append(make_bmesh_obj("WF_SoilPad", bm_soil, mat_soil, smooth=False))

    # Grassy verge strip along +Y fence border
    bm_verge = bmesh.new()
    for gi in range(11):
        gx = -1.84 + gi * 0.368 + rng.uniform(-0.05, 0.05)
        gy = 1.82 + rng.uniform(-0.07, 0.07)
        bm_add_moss_pad(bm_verge, (gx, gy, 0.078), rng.uniform(0.22, 0.32), rng.uniform(0.16, 0.24), rng.uniform(0.045, 0.075), seed=70 + gi, rot_z=rng.uniform(0, 180), subdivs=1)
    objs.append(make_bmesh_obj("WF_GrassVerge", bm_verge, mat_grass, smooth=False))

    # 2. Dense volumetric miniature-flock golden wheat rows (10 plowed rows!)
    # Low golden-straw tuft mounds tucked cleanly UNDER the interior rows (never poking out as a smooth log!)
    bm_flock = bmesh.new()
    n_rows = 10
    y_start = -1.78
    y_end = 1.38
    for ri in range(1, n_rows - 1):
        ry = y_start + (y_end - y_start) * (ri / (n_rows - 1))
        for ci in range(9):
            rx = -1.55 + ci * 0.385 + rng.uniform(-0.06, 0.06)
            bm_add_moss_pad(
                bm_flock,
                (rx, ry + rng.uniform(-0.04, 0.04), 0.10),
                rng.uniform(0.18, 0.24),
                rng.uniform(0.14, 0.19),
                rng.uniform(0.11, 0.16),
                seed=900 + ri * 11 + ci,
                rot_z=rng.uniform(0, 180),
                subdivs=1,
                droop=0.10,
            )
    objs.append(make_bmesh_obj("WF_StrawFlockBed", bm_flock, mat_straw_bed, smooth=False))

    # Dense staggered 3D sculpted golden wheat stalk & nodding ear tufts packed tightly along all 10 rows!
    bm_stalk = bmesh.new()
    bm_heads = [bmesh.new(), bmesh.new(), bmesh.new()]
    for ri in range(n_rows):
        ry = y_start + (y_end - y_start) * (ri / (n_rows - 1))
        n_cols = 11
        x_start = -1.80 + (0.10 if ri % 2 == 1 else 0.0)
        x_end = 1.76 - (0.0 if ri % 2 == 1 else 0.10)
        for ci in range(n_cols):
            rx = x_start + (x_end - x_start) * (ci / (n_cols - 1)) + rng.uniform(-0.05, 0.05)
            cy = ry + rng.uniform(-0.05, 0.05)
            cz = soil_z(rx, cy, 0.5, 0.5) - 0.01
            wave = math.sin(rx * 1.15 + cy * 0.75) * 0.04
            lean = Vector((0.12 + wave + rng.uniform(-0.04, 0.04), -0.05 + rng.uniform(-0.05, 0.05), 0.0))
            h = rng.uniform(0.56, 0.72)
            if abs(rx) > 1.65 or cy < -1.62:
                h *= rng.uniform(0.86, 0.94)
            hi = (ri + ci + rng.randint(0, 1)) % 3
            _bm_add_wheat_tuft(bm_stalk, bm_heads[hi], Vector((rx, cy, cz)), h, lean, rng.uniform(0, 6.28), rng)

    objs.append(make_bmesh_obj("WF_WheatStalks", bm_stalk, mat_straw, smooth=False))
    objs.append(make_bmesh_obj("WF_WheatHeadsA", bm_heads[0], mat_gold_a, smooth=False))
    objs.append(make_bmesh_obj("WF_WheatHeadsB", bm_heads[1], mat_gold_b, smooth=False))
    objs.append(make_bmesh_obj("WF_WheatHeadsC", bm_heads[2], mat_gold_c, smooth=False))

    # 3. Weathered wooden post-and-rail fence along +Y border
    bm_posts = bmesh.new()
    bm_rails = bmesh.new()
    post_xs = [-1.92, -0.96, 0.0, 0.96, 1.92]
    post_tops = []
    for pi, px in enumerate(post_xs):
        py = 1.88 + rng.uniform(-0.025, 0.025)
        ph = rng.uniform(0.76, 0.84)
        p0 = Vector((px, py, 0.02))
        p1 = Vector((px + rng.uniform(-0.03, 0.03), py + rng.uniform(-0.03, 0.03), ph))
        post_tops.append((p0, p1))
        bm_add_beam_between(bm_posts, p0, p1, 0.11, 0.11, up_hint=Vector((0, 1, 0)), bevel=0.015)

    for pi in range(len(post_tops) - 1):
        a0, a1 = post_tops[pi]
        b0, b1 = post_tops[pi + 1]
        for frac in (0.40, 0.76):
            pa = a0.lerp(a1, frac) + Vector((0, -0.065, 0))
            pb = b0.lerp(b1, frac) + Vector((0, -0.065, 0))
            bm_add_beam_between(bm_rails, pa, pb, 0.048, 0.088, up_hint=Vector((0, 0, 1)), bevel=0.010)

    objs.append(make_bmesh_obj("WF_FencePosts", bm_posts, mat_fence_d, smooth=False))
    objs.append(make_bmesh_obj("WF_FenceRails", bm_rails, mat_fence, smooth=False))

    # 4. Wildflower tufts along fence edge & front corners
    bm_stems = bmesh.new()
    bm_reds, bm_blus, bm_whts = bmesh.new(), bmesh.new(), bmesh.new()
    flower_spots = [
        (-1.55, 1.76), (-1.10, 1.94), (-0.48, 1.78), (0.38, 1.94), (1.28, 1.78), (1.72, 1.92),
        (-1.90, -1.92), (1.88, -1.90), (0.12, -1.95),
    ]
    for fi, (fx, fy) in enumerate(flower_spots):
        fz = 0.085
        for bi in range(4):
            ang = rng.uniform(0, 6.28)
            rad = rng.uniform(0.03, 0.11)
            bx, by = fx + math.cos(ang) * rad, fy + math.sin(ang) * rad
            bh = rng.uniform(0.14, 0.25)
            top = Vector((bx + math.cos(ang) * 0.035, by + math.sin(ang) * 0.035, fz + bh))
            bm_add_cyl_between(bm_stems, Vector((bx, by, fz)), top, 0.014, 0.008, segs=4, cap=True)
            target_bm = [bm_reds, bm_blus, bm_whts][(fi + bi) % 3]
            bm_add_pebble(target_bm, top + Vector((0, 0, 0.015)), 0.040, 0.040, 0.026, rot_z=rng.uniform(0, 180), seed=90 + fi * 5 + bi)

    objs.append(make_bmesh_obj("WF_FlowerStems", bm_stems, mat_grass, smooth=False))
    objs.append(make_bmesh_obj("WF_Poppies", bm_reds, mat_flw_red, smooth=False))
    objs.append(make_bmesh_obj("WF_Cornflowers", bm_blus, mat_flw_blu, smooth=False))
    objs.append(make_bmesh_obj("WF_Chamomiles", bm_whts, mat_flw_wht, smooth=False))

    print_bbox("kit_wheat_field_patch", objs)
    export_and_verify_terrain("kit_wheat_field_patch", objs, mobile_target_tris=7500)


# ===========================================================================
# 2. kit_blight_briar_patch — Corrupted Blighted Wheat & Thorn Briar Patch
#    Dimensions: 4.0u x 4.0u, 1.05u tall (concept_v2_06b)
# ===========================================================================

def _bm_add_thorn_arch(bm_vine, bm_thorn, pts, r_start, r_end, rng, thorn_count=7):
    """Add a gnarled arching thorn briar vine with sharp conical thorns along its length."""
    n = len(pts)
    rads = [r_start + (r_end - r_start) * (i / (n - 1)) for i in range(n)]
    loft_tube(bm_vine, pts, rads, segs=6, cap_start=True, cap_end=True)

    for ti in range(thorn_count):
        t = (ti + 0.5) / thorn_count
        idx = min(n - 2, int(t * (n - 1)))
        frac = t * (n - 1) - idx
        p = pts[idx].lerp(pts[idx + 1], frac)
        tang = (pts[idx + 1] - pts[idx]).normalized()
        rad = r_start + (r_end - r_start) * t
        ref = Vector((0, 0, 1)) if abs(tang.z) < 0.85 else Vector((1, 0, 0))
        ax = tang.cross(ref).normalized()
        ay = tang.cross(ax).normalized()
        ang = rng.uniform(0, 6.28)
        out_dir = (ax * math.cos(ang) + ay * math.sin(ang) + tang * 0.25).normalized()
        p_base = p + out_dir * (rad * 0.50)
        p_tip = p + out_dir * (rad + rng.uniform(0.075, 0.13))
        bm_add_cyl_between(bm_thorn, p_base, p_tip, rad * 0.44, 0.005, segs=4, cap=True)


def build_kit_blight_briar_patch():
    clear_scene()
    rng = random.Random(602)
    objs = []

    mat_bed = make_pbr_mat("BB_SubSoil", "#1d1524", roughness=0.92, mobile_mat_type=0)
    mat_crust_a = make_pbr_mat("BB_CrustA", "#33273d", roughness=0.90, mobile_mat_type=0)
    mat_crust_b = make_pbr_mat("BB_CrustB", "#2a1f33", roughness=0.90, mobile_mat_type=0)
    # Rich saturated violet-magenta emission (won't clip to white under AgX!)
    mat_fissure = make_pbr_mat("BB_GlowFissure", "#9d22eb", roughness=0.35, emission_hex="#b52aff", emission_strength=2.1, mobile_mat_type=3)
    mat_spore = make_pbr_mat("BB_GlowSpore", "#d64bff", roughness=0.30, emission_hex="#df4dff", emission_strength=2.8, mobile_mat_type=3)
    mat_briar = make_pbr_mat("BB_BriarBark", "#201726", roughness=0.88, mobile_mat_type=0)
    mat_thorn = make_pbr_mat("BB_BriarThorn", "#3c2842", roughness=0.84, mobile_mat_type=0)
    mat_wither_g = make_pbr_mat("BB_WitherWheat", "#a4823c", roughness=0.86, mobile_mat_type=0)
    mat_wither_d = make_pbr_mat("BB_CharredWheat", "#3e3044", roughness=0.90, mobile_mat_type=0)

    # 1. Scorched dark violet-black under-slab (4.0 x 4.0)
    bm_bed = bmesh.new()
    bm_add_heightfield_slab(
        bm_bed, -2.00, 2.00, -2.00, 2.00, 14, 14,
        lambda x, y, tx, ty: 0.068 + 0.016 * math.sin(x * 1.8) * math.cos(y * 1.6),
        z_bot=0.0, taper_edge=0.08,
    )
    objs.append(make_bmesh_obj("BB_ScorchedBed", bm_bed, mat_bed, smooth=False))

    # 2. Irregular jagged polygonal cracked-earth crust plates (organic scorched fissures, NOT neat squares!)
    bm_ca, bm_cb = bmesh.new(), bmesh.new()
    cracked_islands = [
        ((-1.32, -1.32), 0.56, 0.52, 0.065, 18, 11),
        ((-0.08, -1.42), 0.62, 0.48, 0.062, -12, 12),
        (( 1.24, -1.28), 0.58, 0.54, 0.068, 28, 13),
        ((-1.42, -0.04), 0.52, 0.62, 0.072, -22, 14),
        (( 1.38,  0.04), 0.54, 0.60, 0.070, 14, 15),
        ((-1.30,  1.28), 0.58, 0.54, 0.066, 35, 16),
        (( 0.08,  1.40), 0.64, 0.50, 0.068, -8, 17),
        (( 1.32,  1.26), 0.56, 0.52, 0.064, -26, 18),
        ((-0.56, -0.50), 0.40, 0.36, 0.076, 42, 19),
        (( 0.58, -0.44), 0.42, 0.36, 0.074, -30, 20),
        ((-0.52,  0.56), 0.38, 0.40, 0.078, -38, 21),
        (( 0.56,  0.54), 0.38, 0.38, 0.074, 24, 22),
    ]
    for pi, ((px, py), rx, ry, sh, rz, sd) in enumerate(cracked_islands):
        bm_add_irregular_slab(bm_ca if pi % 2 == 0 else bm_cb, (px, py, 0.055), rx, ry, sh, rot_z=rz, seed=sd, segs=8)
    objs.append(make_bmesh_obj("BB_CrackedCrustA", bm_ca, mat_crust_a, smooth=False))
    objs.append(make_bmesh_obj("BB_CrackedCrustB", bm_cb, mat_crust_b, smooth=False))

    # 3. Sinuous branching purple-magenta glowing energy fissures snaking through the cracks!
    bm_fis = bmesh.new()
    bm_add_moss_pad(bm_fis, (0.0, 0.02, 0.082), 0.28, 0.24, 0.048, seed=101, rot_z=18, subdivs=2)

    fissure_specs = [
        [(0.0, 0.02), (-0.28, -0.06), (-0.64, -0.22), (-0.92, -0.58), (-1.28, -0.78), (-1.78, -1.06)],
        [(0.0, 0.02), (0.30, -0.04), (0.62, -0.18), (0.94, -0.56), (1.32, -0.76), (1.76, -0.98)],
        [(0.0, 0.02), (-0.10, 0.34), (-0.42, 0.68), (-0.82, 0.90), (-1.24, 1.04), (-1.68, 1.44)],
        [(0.0, 0.02), (0.20, 0.28), (0.56, 0.64), (0.90, 0.88), (1.32, 0.98), (1.72, 1.42)],
        [(0.0, 0.02), (-0.04, -0.38), (-0.24, -0.78), (-0.60, -1.10), (-0.76, -1.52), (-0.86, -1.84)],
        [(0.0, 0.02), (0.10, 0.42), (0.32, 0.82), (0.62, 1.12), (0.76, 1.54), (0.86, 1.82)],
        [(-0.92, -0.58), (-0.98, -0.18), (-0.94, 0.28), (-0.88, 0.72)],
        [(0.94, -0.56), (0.98, -0.10), (0.94, 0.34), (0.88, 0.76)],
    ]
    for path in fissure_specs:
        pts3 = [Vector((x, y, 0.088)) for (x, y) in path]
        rads = [0.046 * (1.0 - 0.56 * (i / (len(pts3) - 1))) for i in range(len(pts3))]
        loft_tube(bm_fis, pts3, rads, segs=6, aspect_x=1.35, aspect_y=0.52, cap_start=True, cap_end=True)

    objs.append(make_bmesh_obj("BB_EnergyFissures", bm_fis, mat_fissure, smooth=True))

    # 4. Tangled arching blackened thorn briars (peaking ~1.02-1.05u!)
    bm_vine, bm_thorn = bmesh.new(), bmesh.new()
    arch_specs = [
        ((-1.45, -1.15), (0.25, -0.55), 0.90, (-0.25, -0.35), 0.062, 0.022),
        (( 1.42, -1.05), (-0.30, -0.35), 0.94, ( 0.28, -0.25), 0.064, 0.020),
        ((-1.38,  1.05), (0.35,  0.42), 0.92, (-0.18,  0.35), 0.060, 0.020),
        (( 1.35,  1.12), (-0.25,  0.48), 0.86, ( 0.22,  0.30), 0.058, 0.022),
        ((-0.85, -1.48), (-0.95,  0.65), 0.74, (-0.38,  0.05), 0.052, 0.020),
        (( 0.92, -1.42), ( 0.85,  0.78), 0.78, ( 0.35, -0.05), 0.052, 0.020),
        ((-0.45,  0.15), ( 0.55, -0.10), 0.96, ( 0.05,  0.22), 0.056, 0.018),
        ((-0.30, -0.75), ( 0.48,  0.92), 0.84, (-0.22,  0.15), 0.048, 0.018),
        ((-1.62,  0.12), (-0.52, -0.15), 0.64, (-0.10,  0.25), 0.046, 0.018),
        (( 1.62, -0.08), ( 0.48,  0.22), 0.68, ( 0.12, -0.22), 0.046, 0.018),
    ]
    for ai, (sxy, exy, pz, bxy, r0, r1) in enumerate(arch_specs):
        pts = []
        for i in range(9):
            t = i / 8.0
            x = sxy[0] + (exy[0] - sxy[0]) * t + bxy[0] * math.sin(t * math.pi) + math.sin(t * 9.0 + ai) * 0.06
            y = sxy[1] + (exy[1] - sxy[1]) * t + bxy[1] * math.sin(t * math.pi) + math.cos(t * 8.0 + ai) * 0.06
            z = 0.06 + pz * math.sin(t * math.pi) ** 0.82
            pts.append(Vector((x, y, z)))
        _bm_add_thorn_arch(bm_vine, bm_thorn, pts, r0, r1, rng, thorn_count=7)

    # Curling jagged dead shoots rising near center
    for si in range(6):
        ang = si * (2.0 * math.pi / 6.0) + rng.uniform(-0.22, 0.22)
        rad = rng.uniform(0.32, 0.68)
        bx, by = math.cos(ang) * rad, math.sin(ang) * rad
        h = rng.uniform(0.55, 0.88)
        pts = [Vector((bx + math.cos(ang + (k / 5.0) * 1.4) * (0.18 * k / 5.0), by + math.sin(ang + (k / 5.0) * 1.4) * (0.18 * k / 5.0), 0.06 + h * k / 5.0)) for k in range(6)]
        _bm_add_thorn_arch(bm_vine, bm_thorn, pts, 0.040, 0.010, rng, thorn_count=4)

    objs.append(make_bmesh_obj("BB_ThornBriars", bm_vine, mat_briar, smooth=False))
    objs.append(make_bmesh_obj("BB_BriarThorns", bm_thorn, mat_thorn, smooth=False))

    # 5. Fuller iconic bound withered wheat sheaves (matching concept_v2_06b!)
    bm_wg, bm_wd = bmesh.new(), bmesh.new()
    sheaf_spots = [
        (-1.54, -1.48), (-0.72, -1.58), (0.82, -1.56), (1.52, -1.44),
        (-1.58,  1.42), (-0.50,  1.54), (0.68,  1.52), (1.52,  1.40),
        (-1.52, -0.42), ( 1.52,  0.42),
    ]
    for wi, (wx, wy) in enumerate(sheaf_spots):
        lean_ang = math.atan2(wy, wx) + rng.uniform(-0.5, 0.5)
        base = Vector((wx, wy, 0.10))
        waist = base + Vector((math.cos(lean_ang) * 0.05, math.sin(lean_ang) * 0.05, 0.30))
        # Flared hourglass sheaf base + waist binding + flared upper crown
        bm_add_cyl_between(bm_wd, base, waist, 0.145, 0.088, segs=7, cap=True)
        bm_add_cyl_between(bm_wd, waist - Vector((0, 0, 0.03)), waist + Vector((0, 0, 0.03)), 0.105, 0.105, segs=7, cap=True)
        crown_top = waist + Vector((math.cos(lean_ang) * 0.04, math.sin(lean_ang) * 0.04, 0.24))
        bm_add_cyl_between(bm_wg if wi % 2 == 0 else bm_wd, waist, crown_top, 0.085, 0.140, segs=7, cap=True)
        for k in range(7):
            ka = k * (2.0 * math.pi / 7.0) + rng.uniform(-0.22, 0.22)
            sh = rng.uniform(0.32, 0.44)
            mid = waist + Vector((math.cos(ka) * 0.12, math.sin(ka) * 0.12, sh * 0.62))
            tip = mid + Vector((math.cos(ka) * 0.10, math.sin(ka) * 0.10, sh * 0.20 - 0.06))
            bm_add_cyl_between(bm_wd, waist, mid, 0.025, 0.020, segs=4, cap=True)
            bm_add_cyl_between(bm_wg if (wi + k) % 3 != 0 else bm_wd, mid, tip, 0.036, 0.008, segs=4, cap=True)

    objs.append(make_bmesh_obj("BB_WitheredHeads", bm_wg, mat_wither_g, smooth=False))
    objs.append(make_bmesh_obj("BB_CharredStalks", bm_wd, mat_wither_d, smooth=False))

    # 6. Eerie glowing purple blight spores / crystal buds
    bm_sp = bmesh.new()
    spore_spots = [
        (0.0, 0.05, 0.94, 0.052), (-0.42, -0.22, 0.78, 0.046), (0.48, 0.28, 0.84, 0.048),
        (-0.88, -0.58, 0.42, 0.044), (0.86, -0.52, 0.48, 0.046), (-0.75, 0.72, 0.56, 0.045),
        (0.76, 0.76, 0.52, 0.044), (-0.18, 0.55, 0.72, 0.042), (0.22, -0.62, 0.68, 0.044),
        (-1.25, -0.82, 0.34, 0.040), (1.28, 0.85, 0.38, 0.040), (-0.10, -0.05, 0.22, 0.054),
        (0.32, -0.18, 0.26, 0.044), (-0.34, 0.22, 0.28, 0.044),
    ]
    for spi, (sx, sy, sz, sr) in enumerate(spore_spots):
        bm_add_pebble(bm_sp, (sx, sy, sz), sr, sr, sr * 1.32, rot_z=rng.uniform(0, 180), seed=150 + spi)
    objs.append(make_bmesh_obj("BB_GlowSpores", bm_sp, mat_spore, smooth=True))

    print_bbox("kit_blight_briar_patch", objs)
    export_and_verify_terrain("kit_blight_briar_patch", objs, mobile_target_tris=7500)


# ===========================================================================
# 3. kit_mill_waterfall_weir — Mossy Stone Watermill Weir & Timber Mill-Race
#    Dimensions: 4.4u wide X, 3.2u deep Y, 1.55u tall (concept_v2_06b)
# ===========================================================================

def build_kit_mill_waterfall_weir():
    clear_scene()
    rng = random.Random(603)
    objs = []

    mat_bed = make_pbr_mat("MW_RiverBed", "#2c464a", roughness=0.88, mobile_mat_type=0)
    mat_stone_a = make_pbr_mat("MW_StoneA", "#6e726b", roughness=0.86, mobile_mat_type=0)
    mat_stone_b = make_pbr_mat("MW_StoneB", "#5a5f5b", roughness=0.88, mobile_mat_type=0)
    mat_stone_c = make_pbr_mat("MW_StoneC", "#7f8176", roughness=0.84, mobile_mat_type=0)
    mat_moss = make_pbr_mat("MW_Moss", "#4d6e35", roughness=0.88, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("MW_MossLight", "#65843f", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("MW_OakTimber", "#563f2c", roughness=0.84, mobile_mat_type=0)
    mat_oak_d = make_pbr_mat("MW_OakDark", "#3e2d1f", roughness=0.86, mobile_mat_type=0)
    mat_iron = make_pbr_mat("MW_IronStrap", "#36383d", metallic=0.72, roughness=0.42, mobile_mat_type=1)
    # Opaque glossy reflective turquoise water (ZERO EEVEE BLENDED checkerboard artifacts!)
    mat_water = make_pbr_mat("MW_WaterTurq", "#2b8d96", roughness=0.14, coat=0.45, specular=0.62, alpha=1.0, mobile_mat_type=4)
    mat_fall = make_pbr_mat("MW_WaterFall", "#45b2bc", roughness=0.14, coat=0.48, specular=0.65, alpha=1.0, mobile_mat_type=4)
    mat_foam = make_pbr_mat("MW_WaterFoam", "#eef8f9", roughness=0.74, mobile_mat_type=0)

    # 1. Grounded riverbed plinth (4.4 x 3.2)
    bm_bed = bmesh.new()
    bm_add_heightfield_slab(
        bm_bed, -2.20, 2.20, -1.60, 1.60, 16, 12,
        lambda x, y, tx, ty: (0.10 if y < 0.05 else 0.16) + 0.018 * math.sin(x * 2.1 + y * 1.7),
        z_bot=0.0, taper_edge=0.06,
    )
    objs.append(make_bmesh_obj("MW_RiverBed", bm_bed, mat_bed, smooth=False))

    # 2. Mossy dressed-stone dam weir wall (coursed ashlar on ALL visible sides including back!)
    bm_sa, bm_sb, bm_sc = bmesh.new(), bmesh.new(), bmesh.new()
    stone_bms = [bm_sa, bm_sb, bm_sc]

    bm_add_chamfer_box(bm_sb, (-1.65, 0.68, 0.60), (0.86, 1.56, 1.06), bevel=0.03)
    bm_add_chamfer_box(bm_sb, ( 0.55, 0.68, 0.60), (0.60, 1.56, 1.06), bevel=0.03)
    bm_add_chamfer_box(bm_sb, (-0.48, 0.72, 0.48), (1.48, 1.44, 0.84), bevel=0.03)

    courses_z = [0.22, 0.44, 0.66, 0.88, 1.10]
    for ci, cz in enumerate(courses_z):
        # Front left abutment & right pier
        xs_l = [-1.92, -1.56, -1.28] if ci % 2 == 0 else [-1.98, -1.68, -1.34]
        for bi, bx in enumerate(xs_l):
            bm_add_chamfer_box(stone_bms[(ci + bi) % 3], (bx, -0.10, cz), (0.35, 0.28, 0.21), rot_deg(0, 0, rng.uniform(-1.5, 1.5)), bevel=0.018)
        xs_r = [0.38, 0.72] if ci % 2 == 0 else [0.46, 0.76]
        for bi, bx in enumerate(xs_r):
            bm_add_chamfer_box(stone_bms[(ci + bi + 1) % 3], (bx, -0.10, cz), (0.33, 0.28, 0.21), rot_deg(0, 0, rng.uniform(-1.5, 1.5)), bevel=0.018)
        # Side returns
        for sy in [0.25, 0.70, 1.15, 1.44]:
            bm_add_chamfer_box(stone_bms[(ci + int(sy * 3)) % 3], (-2.04, sy, cz), (0.28, 0.40, 0.21), bevel=0.018)
            bm_add_chamfer_box(stone_bms[(ci + int(sy * 3) + 1) % 3], (0.80, sy, cz), (0.26, 0.40, 0.21), bevel=0.018)
        # Back dressed stone wall (+Y = 1.48) so back view is richly detailed masonry too!
        if cz < 0.92:
            for bi, bx in enumerate([-1.78, -1.38, -0.96, -0.52, -0.08, 0.34, 0.68]):
                bm_add_chamfer_box(stone_bms[(ci + bi) % 3], (bx, 1.48, cz), (0.40, 0.22, 0.21), bevel=0.018)
        else:
            for bi, bx in enumerate([-1.78, -1.38, 0.42, 0.70]):
                bm_add_chamfer_box(stone_bms[(ci + bi) % 3], (bx, 1.48, cz), (0.38, 0.22, 0.21), bevel=0.018)

    # Heavy coping flagstones capping both abutments
    for yi, cy in enumerate([-0.06, 0.34, 0.74, 1.14, 1.46]):
        bm_add_chamfer_box(bm_sc, (-1.66, cy, 1.24), (0.98, 0.38, 0.11), rot_deg(0, rng.uniform(-1, 1), rng.uniform(-2, 2)), bevel=0.020)
        bm_add_chamfer_box(bm_sc, ( 0.56, cy, 1.24), (0.68, 0.38, 0.11), rot_deg(0, rng.uniform(-1, 1), rng.uniform(-2, 2)), bevel=0.020)

    # Embankment & basin boulders
    boulders = [
        ((-1.92, -0.58, 0.10), (0.34, 0.36, 0.42), 11),
        ((-1.78, -1.12, 0.08), (0.38, 0.32, 0.32), 12),
        ((-1.32, -1.36, 0.08), (0.30, 0.26, 0.24), 13),
        (( 0.68, -0.52, 0.09), (0.26, 0.28, 0.30), 14),
        (( 1.82, -1.25, 0.08), (0.32, 0.28, 0.26), 15),
        ((-2.02,  0.85, 1.12), (0.24, 0.34, 0.28), 16),
    ]
    for bi, (pos, rads, sd) in enumerate(boulders):
        bm_add_craggy_rock(stone_bms[bi % 3], pos, rads, rot_deg(0, 0, rng.uniform(0, 180)), seed=sd, subdivs=2)

    # Stone footings under trestle posts
    trestle_ys = [1.22, 0.28, -0.66]
    for ty in trestle_ys:
        for sx in [1.14, 1.84]:
            bm_add_chamfer_box(bm_sa, (sx, ty, 0.18), (0.28, 0.28, 0.26), bevel=0.022)

    objs.append(make_bmesh_obj("MW_StoneA", bm_sa, mat_stone_a, smooth=False))
    objs.append(make_bmesh_obj("MW_StoneB", bm_sb, mat_stone_b, smooth=False))
    objs.append(make_bmesh_obj("MW_StoneC", bm_sc, mat_stone_c, smooth=False))

    # 3. Snug moss cushions draping over weir stonework & boulders
    bm_ma, bm_mb = bmesh.new(), bmesh.new()
    moss_spots = [
        (-1.72, 0.02, 1.28, 0.38, 0.26, 0.07), (-1.64, 0.65, 1.28, 0.42, 0.34, 0.08),
        (-1.70, 1.32, 1.28, 0.36, 0.24, 0.07), ( 0.56, 0.06, 1.28, 0.28, 0.24, 0.07),
        ( 0.58, 0.82, 1.28, 0.30, 0.32, 0.08), (-1.88, -0.58, 0.44, 0.26, 0.24, 0.07),
        (-1.74, -1.10, 0.34, 0.26, 0.22, 0.06), ( 1.82, -1.24, 0.29, 0.22, 0.20, 0.06),
        (-1.26, -0.18, 0.84, 0.18, 0.14, 0.06), ( 0.30, -0.18, 0.82, 0.16, 0.14, 0.06),
    ]
    for mi, (mx, my, mz, rx, ry, mh) in enumerate(moss_spots):
        bm_add_moss_pad(bm_ma if mi % 2 == 0 else bm_mb, (mx, my, mz), rx, ry, mh, seed=200 + mi, rot_z=rng.uniform(0, 180), subdivs=2)
    objs.append(make_bmesh_obj("MW_MossA", bm_ma, mat_moss, smooth=False))
    objs.append(make_bmesh_obj("MW_MossB", bm_mb, mat_moss_l, smooth=False))

    # 4. Elevated Timber Wooden Mill-Race Flume Trough on Oak Trestle Posts (+X side)
    bm_oak, bm_oak_d, bm_iron = bmesh.new(), bmesh.new(), bmesh.new()
    flume_z_bot = 1.06
    flume_x_mid = 1.49
    flume_w = 0.78

    for ty in trestle_ys:
        bm_add_beam_between(bm_oak_d, Vector((1.14, ty, 0.26)), Vector((1.14, ty, flume_z_bot + 0.02)), 0.11, 0.11, up_hint=Vector((0, 1, 0)), bevel=0.012)
        bm_add_beam_between(bm_oak_d, Vector((1.84, ty, 0.26)), Vector((1.84, ty, flume_z_bot + 0.02)), 0.11, 0.11, up_hint=Vector((0, 1, 0)), bevel=0.012)
        bm_add_beam_between(bm_oak, Vector((1.02, ty, flume_z_bot - 0.02)), Vector((1.96, ty, flume_z_bot - 0.02)), 0.12, 0.11, up_hint=Vector((0, 0, 1)), bevel=0.012)
        bm_add_beam_between(bm_oak_d, Vector((1.16, ty, 0.36)), Vector((1.82, ty, flume_z_bot - 0.10)), 0.065, 0.065, up_hint=Vector((0, 1, 0)), bevel=0.008)
        bm_add_beam_between(bm_oak_d, Vector((1.82, ty, 0.36)), Vector((1.16, ty, flume_z_bot - 0.10)), 0.065, 0.065, up_hint=Vector((0, 1, 0)), bevel=0.008)

    for sx in [1.14, 1.84]:
        bm_add_beam_between(bm_oak_d, Vector((sx, 1.50, flume_z_bot - 0.12)), Vector((sx, -1.28, flume_z_bot - 0.12)), 0.095, 0.095, up_hint=Vector((0, 0, 1)), bevel=0.010)
        bm_add_beam_between(bm_oak_d, Vector((sx, 0.28, 0.56)), Vector((sx, -0.66, flume_z_bot - 0.12)), 0.065, 0.065, up_hint=Vector((1, 0, 0)), bevel=0.008)

    flume_len = 2.88
    flume_y_mid = 0.08
    for pi in range(4):
        px = (flume_x_mid - flume_w * 0.5 + 0.095) + pi * 0.195
        bm_add_chamfer_box(bm_oak, (px, flume_y_mid, flume_z_bot + 0.055), (0.185, flume_len, 0.065), rot_deg(-1.2, 0, 0), bevel=0.008)
    for side_x in [flume_x_mid - flume_w * 0.5 - 0.02, flume_x_mid + flume_w * 0.5 + 0.02]:
        for sz in [flume_z_bot + 0.16, flume_z_bot + 0.32]:
            bm_add_chamfer_box(bm_oak, (side_x, flume_y_mid, sz), (0.065, flume_len, 0.155), rot_deg(-1.2, 0, 0), bevel=0.008)
        for cy in [1.30, 0.70, 0.10, -0.50, -1.10]:
            off_out = -0.042 if side_x < flume_x_mid else 0.042
            bm_add_chamfer_box(bm_oak_d, (side_x + off_out, cy, flume_z_bot + 0.24), (0.048, 0.075, 0.36), bevel=0.007)
            bm_add_chamfer_box(bm_iron, (side_x + off_out * 1.45, cy, flume_z_bot + 0.24), (0.020, 0.082, 0.045), bevel=0.004)

    gate_y = 0.98
    bm_add_beam_between(bm_oak_d, Vector((1.06, gate_y, flume_z_bot + 0.04)), Vector((1.06, gate_y, 1.54)), 0.085, 0.085, up_hint=Vector((0, 1, 0)), bevel=0.010)
    bm_add_beam_between(bm_oak_d, Vector((1.92, gate_y, flume_z_bot + 0.04)), Vector((1.92, gate_y, 1.54)), 0.085, 0.085, up_hint=Vector((0, 1, 0)), bevel=0.010)
    bm_add_beam_between(bm_oak_d, Vector((0.98, gate_y, 1.51)), Vector((2.00, gate_y, 1.51)), 0.095, 0.085, up_hint=Vector((0, 0, 1)), bevel=0.010)
    bm_add_chamfer_box(bm_oak, (flume_x_mid, gate_y, flume_z_bot + 0.29), (flume_w - 0.04, 0.048, 0.24), bevel=0.006)
    bm_add_cyl_between(bm_iron, Vector((flume_x_mid, gate_y, flume_z_bot + 0.36)), Vector((flume_x_mid, gate_y, 1.55)), 0.022, 0.022, segs=8)
    bm_add_cyl_between(bm_iron, Vector((flume_x_mid - 0.14, gate_y, 1.54)), Vector((flume_x_mid + 0.14, gate_y, 1.54)), 0.018, 0.018, segs=8)

    objs.append(make_bmesh_obj("MW_TimberFlume", bm_oak, mat_oak, smooth=False))
    objs.append(make_bmesh_obj("MW_TimberTrestle", bm_oak_d, mat_oak_d, smooth=False))
    objs.append(make_bmesh_obj("MW_IronHardware", bm_iron, mat_iron, smooth=True))

    # 5. Glossy Turquoise Water Pools (Upper mill-pond, Lower basin, Flume channel)
    bm_water = bmesh.new()
    bm_add_heightfield_slab(
        bm_water, -1.20, 0.26, 0.04, 1.44, 10, 8,
        lambda x, y, tx, ty: 0.99 + 0.012 * math.sin(x * 4.8 + y * 3.2),
        z_bot=0.90,
    )
    bm_add_heightfield_slab(
        bm_water, -2.08, 2.08, -1.52, -0.06, 18, 10,
        lambda x, y, tx, ty: 0.24 + 0.016 * math.sin(x * 3.8 + y * 2.5) * math.cos(y * 4.5),
        z_bot=0.14,
    )
    bm_add_heightfield_slab(
        bm_water, flume_x_mid - flume_w * 0.46, flume_x_mid + flume_w * 0.46, -1.36, 1.50, 6, 12,
        lambda x, y, tx, ty: flume_z_bot + 0.24 + (y * 0.018) + 0.010 * math.sin(y * 6.5 + x * 4.0),
        z_bot=flume_z_bot + 0.10,
    )
    objs.append(make_bmesh_obj("MW_WaterPools", bm_water, mat_water, smooth=True))

    # 6. Continuous Smoothly Fluted Waterfall Sheets (ZERO vertical seam gaps!)
    bm_fall = bmesh.new()
    bm_add_waterfall_sheet(bm_fall, -1.16, 0.24, 16, 0.08, 0.99, -0.56, 0.20, nz=10, thickness=0.11, phase=0.5)
    # Flume spout pouring from front of elevated mill-race
    bm_add_waterfall_sheet(bm_fall, flume_x_mid - 0.26, flume_x_mid + 0.26, 8, -1.34, flume_z_bot + 0.21, -1.52, 0.20, nz=9, thickness=0.085, phase=1.8)
    objs.append(make_bmesh_obj("MW_WaterCascade", bm_fall, mat_fall, smooth=True))

    # 7. Frothy White-Water Crest, Vertical Foam Streaks & Billowing Splash Plumes
    bm_foam = bmesh.new()
    # Continuous crest foam roller across spillway lip
    for fi in range(9):
        fx = -1.12 + fi * 0.165 + rng.uniform(-0.02, 0.02)
        bm_add_foam_blob(bm_foam, (fx, 0.02, 0.99), rng.uniform(0.11, 0.15), rng.uniform(0.08, 0.11), rng.uniform(0.045, 0.065), seed=300 + fi)
    # Vertical frothy white streaks hugging the outer face of the waterfall curtain!
    for si, sx in enumerate([-0.96, -0.68, -0.38, -0.08, 0.14]):
        pts, ws = [], []
        for k in range(8):
            t = k / 7.0
            y = 0.06 - 0.62 * (t ** 0.72) - 0.072
            z = 0.99 - 0.78 * (t ** 1.62)
            pts.append(Vector((sx + 0.02 * math.sin(t * 7.0 + si), y, z)))
            ws.append(0.055 + 0.025 * math.sin(t * math.pi))
        bm_add_closed_ribbon(bm_foam, pts, ws, thickness=0.032, side_hint=Vector((1, 0, 0)))
    # Billowing merged splash plumes at waterfall base
    for fi in range(14):
        fx = -1.16 + fi * 0.11 + rng.uniform(-0.04, 0.04)
        fy = -0.58 + rng.uniform(-0.18, 0.12)
        bm_add_foam_blob(bm_foam, (fx, fy, 0.26), rng.uniform(0.15, 0.26), rng.uniform(0.15, 0.24), rng.uniform(0.07, 0.15), seed=320 + fi, subdivs=2)
    # Downstream curved foam ripples
    for fi in range(6):
        fx = -1.02 + fi * 0.24
        fy = -1.04 + rng.uniform(-0.16, 0.12)
        bm_add_foam_blob(bm_foam, (fx, fy, 0.25), rng.uniform(0.18, 0.26), rng.uniform(0.06, 0.09), 0.024, seed=350 + fi)
    # Flume spout splash foam
    for fi in range(5):
        bm_add_foam_blob(bm_foam, (flume_x_mid + rng.uniform(-0.24, 0.24), -1.46 + rng.uniform(-0.08, 0.08), 0.26), 0.17, 0.13, 0.09, seed=370 + fi)

    objs.append(make_bmesh_obj("MW_WaterFoam", bm_foam, mat_foam, smooth=True))

    print_bbox("kit_mill_waterfall_weir", objs)
    export_and_verify_terrain("kit_mill_waterfall_weir", objs, mobile_target_tris=7500)


# ===========================================================================
# 4. kit_river_cascade_falls — Stepped Rocky Alpine Gorge Waterfall Cascade
#    Dimensions: 4.6u wide X, 2.6u deep Y, 1.75u tall (concept_v2_07a)
# ===========================================================================

def build_kit_river_cascade_falls():
    clear_scene()
    rng = random.Random(604)
    objs = []

    mat_bed = make_pbr_mat("RC_RiverBed", "#2f4d52", roughness=0.88, mobile_mat_type=0)
    mat_rock_a = make_pbr_mat("RC_LimestoneA", "#868b86", roughness=0.86, mobile_mat_type=0)
    mat_rock_b = make_pbr_mat("RC_LimestoneB", "#6f7572", roughness=0.88, mobile_mat_type=0)
    mat_rock_c = make_pbr_mat("RC_LimestoneC", "#9aa098", roughness=0.84, mobile_mat_type=0)
    mat_moss_a = make_pbr_mat("RC_MossA", "#4f7538", roughness=0.86, mobile_mat_type=0)
    mat_moss_b = make_pbr_mat("RC_MossB", "#688c44", roughness=0.86, mobile_mat_type=0)
    mat_water = make_pbr_mat("RC_WaterPool", "#2d949d", roughness=0.14, coat=0.45, specular=0.62, alpha=1.0, mobile_mat_type=4)
    mat_fall = make_pbr_mat("RC_WaterFall", "#4ab8c2", roughness=0.14, coat=0.48, specular=0.65, alpha=1.0, mobile_mat_type=4)
    mat_foam = make_pbr_mat("RC_WaterFoam", "#eef8fa", roughness=0.74, mobile_mat_type=0)

    # 1. Grounded alpine riverbed plinth (4.6 x 2.6)
    bm_bed = bmesh.new()
    def bed_z(x, y, tx, ty):
        base = 1.12 if y > 0.55 else (0.56 if y > -0.35 else 0.11)
        return base + 0.025 * math.sin(x * 2.4 + y * 2.1)
    bm_add_heightfield_slab(bm_bed, -2.28, 2.28, -1.28, 1.28, 18, 14, bed_z, z_bot=0.0, taper_edge=0.05)
    objs.append(make_bmesh_obj("RC_RiverBed", bm_bed, mat_bed, smooth=False))

    # 2. Layered Mossy Limestone Gorge Cliff Boulders (including rocky back cliff cladding!)
    bm_ra, bm_rb, bm_rc = bmesh.new(), bmesh.new(), bmesh.new()
    rock_bms = [bm_ra, bm_rb, bm_rc]

    cliff_specs = [
        # Upper left & right cliff cheeks (Z ~ 1.66-1.74)
        ((-1.78,  0.86, 0.04), (0.58, 0.44, 1.48), 10),
        ((-1.18,  0.92, 0.04), (0.48, 0.40, 1.38), 11),
        ((-1.92,  0.25, 0.04), (0.48, 0.46, 1.15), 12),
        ((-1.42,  0.18, 0.04), (0.46, 0.42, 0.96), 13),
        (( 1.78,  0.84, 0.04), (0.56, 0.46, 1.46), 14),
        (( 1.16,  0.90, 0.04), (0.48, 0.38, 1.36), 15),
        (( 1.90,  0.22, 0.04), (0.46, 0.44, 1.12), 16),
        (( 1.40,  0.16, 0.04), (0.44, 0.40, 0.94), 17),
        # Front lower gorge boulders
        ((-1.82, -0.58, 0.02), (0.48, 0.48, 0.72), 18),
        ((-1.48, -0.98, 0.02), (0.42, 0.32, 0.44), 19),
        (( 1.84, -0.56, 0.02), (0.46, 0.46, 0.70), 20),
        (( 1.48, -0.96, 0.02), (0.40, 0.32, 0.42), 21),
        # Rocky cliff cladding along the +Y back face so back view looks like alpine rock strata!
        ((-0.68,  1.12, 0.02), (0.52, 0.24, 1.18), 30),
        (( 0.02,  1.14, 0.02), (0.56, 0.24, 1.16), 31),
        (( 0.70,  1.12, 0.02), (0.52, 0.24, 1.18), 32),
        # Stratified rocky lip ledges beneath both waterfall steps
        ((-0.45,  0.62, 0.42), (0.56, 0.28, 0.76), 22),
        (( 0.48,  0.62, 0.42), (0.54, 0.28, 0.74), 23),
        ((-0.55, -0.22, 0.04), (0.58, 0.26, 0.64), 24),
        (( 0.55, -0.22, 0.04), (0.58, 0.26, 0.62), 25),
        # Mid-stream boulders splitting the turquoise cascades!
        ((-0.12,  0.66, 0.80), (0.28, 0.24, 0.54), 26),
        (( 0.36, -0.18, 0.42), (0.28, 0.24, 0.46), 27),
        ((-0.82, -0.92, 0.04), (0.26, 0.22, 0.28), 28),
        (( 0.92, -0.88, 0.04), (0.28, 0.22, 0.30), 29),
    ]
    for ci, (pos, rads, sd) in enumerate(cliff_specs):
        bm_add_craggy_rock(rock_bms[ci % 3], pos, rads, rot_deg(0, 0, rng.uniform(0, 180)), seed=sd, subdivs=2, strata=0.20)

    # River pebbles emerging along the lower splash pool margins
    for pi in range(18):
        px = rng.uniform(-1.42, 1.42)
        py = rng.uniform(-1.18, -0.78)
        bm_add_pebble(rock_bms[pi % 3], (px, py, 0.22), rng.uniform(0.08, 0.15), rng.uniform(0.07, 0.12), rng.uniform(0.04, 0.07), rot_z=rng.uniform(0, 180), seed=400 + pi)

    objs.append(make_bmesh_obj("RC_RocksA", bm_ra, mat_rock_a, smooth=False))
    objs.append(make_bmesh_obj("RC_RocksB", bm_rb, mat_rock_b, smooth=False))
    objs.append(make_bmesh_obj("RC_RocksC", bm_rc, mat_rock_c, smooth=False))

    # 3. Snug draping alpine moss caps (seated cleanly into boulder crowns!)
    bm_ma, bm_mb = bmesh.new(), bmesh.new()
    moss_caps = [
        (-1.76,  0.86, 1.56, 0.42, 0.34, 0.11), (-1.18,  0.92, 1.44, 0.34, 0.28, 0.10),
        ( 1.76,  0.84, 1.54, 0.40, 0.34, 0.11), ( 1.16,  0.90, 1.42, 0.34, 0.28, 0.10),
        (-1.88,  0.25, 1.18, 0.36, 0.32, 0.10), ( 1.88,  0.22, 1.14, 0.34, 0.30, 0.10),
        (-1.80, -0.58, 0.72, 0.32, 0.32, 0.09), ( 1.82, -0.56, 0.70, 0.32, 0.30, 0.09),
        (-0.12,  0.66, 1.32, 0.20, 0.18, 0.08), ( 0.36, -0.18, 0.86, 0.20, 0.18, 0.07),
        (-1.46, -0.96, 0.44, 0.26, 0.20, 0.07), ( 1.46, -0.94, 0.42, 0.24, 0.20, 0.07),
    ]
    for mi, (mx, my, mz, rx, ry, mh) in enumerate(moss_caps):
        bm_add_moss_pad(bm_ma if mi % 2 == 0 else bm_mb, (mx, my, mz), rx, ry, mh, seed=450 + mi, rot_z=rng.uniform(0, 180), subdivs=2, droop=0.35)
    objs.append(make_bmesh_obj("RC_MossA", bm_ma, mat_moss_a, smooth=False))
    objs.append(make_bmesh_obj("RC_MossB", bm_mb, mat_moss_b, smooth=False))

    # 4. Glossy Turquoise Pools (Upper -> Mid -> Lower)
    bm_water = bmesh.new()
    bm_add_heightfield_slab(
        bm_water, -1.04, 1.04, 0.66, 1.18, 10, 6,
        lambda x, y, tx, ty: 1.34 + 0.014 * math.sin(x * 5.0),
        z_bot=1.22,
    )
    bm_add_heightfield_slab(
        bm_water, -1.26, 1.26, -0.26, 0.44, 12, 6,
        lambda x, y, tx, ty: 0.78 + 0.016 * math.sin(x * 4.5 + y * 4.0),
        z_bot=0.66,
    )
    bm_add_heightfield_slab(
        bm_water, -1.78, 1.78, -1.24, -0.52, 16, 8,
        lambda x, y, tx, ty: 0.23 + 0.015 * math.sin(x * 4.0) * math.cos(y * 5.0),
        z_bot=0.14,
    )
    objs.append(make_bmesh_obj("RC_WaterPools", bm_water, mat_water, smooth=True))

    # 5. Two Stepped Continuous Fluted Waterfall Cascades (split cleanly around mid-stream boulders!)
    bm_fall = bmesh.new()
    # Upper Drop (left of boulder at -0.12 and right of boulder)
    bm_add_waterfall_sheet(bm_fall, -0.94, -0.26, 9, 0.72, 1.34, 0.22, 0.74, nz=9, thickness=0.10, phase=0.2)
    bm_add_waterfall_sheet(bm_fall,  0.06,  0.98, 11, 0.72, 1.34, 0.22, 0.74, nz=9, thickness=0.10, phase=1.6)
    # Lower Drop (left of boulder at +0.36 and right of boulder)
    bm_add_waterfall_sheet(bm_fall, -1.14,  0.14, 14, -0.18, 0.78, -0.68, 0.20, nz=9, thickness=0.10, phase=0.9)
    bm_add_waterfall_sheet(bm_fall,  0.54,  1.18, 9, -0.18, 0.78, -0.68, 0.20, nz=9, thickness=0.10, phase=2.4)
    objs.append(make_bmesh_obj("RC_WaterCascades", bm_fall, mat_fall, smooth=True))

    # 6. Frothy White-Water Crest, Vertical Streaks & Plunge Foam Plumes
    bm_foam = bmesh.new()
    # Upper drop foam & streaks
    for fi, fx in enumerate([-0.82, -0.58, -0.38, 0.20, 0.48, 0.76]):
        bm_add_foam_blob(bm_foam, (fx, 0.68, 1.34), 0.14, 0.09, 0.05, seed=500 + fi)
        bm_add_foam_blob(bm_foam, (fx + rng.uniform(-0.04, 0.04), 0.18 + rng.uniform(-0.06, 0.06), 0.81), rng.uniform(0.16, 0.24), rng.uniform(0.14, 0.22), rng.uniform(0.08, 0.14), seed=520 + fi, subdivs=2)
        pts = [Vector((fx, 0.70 - 0.50 * ((k / 6.0) ** 0.72) - 0.068, 1.34 - 0.58 * ((k / 6.0) ** 1.62))) for k in range(7)]
        bm_add_closed_ribbon(bm_foam, pts, [0.055] * 7, thickness=0.028, side_hint=Vector((1, 0, 0)))

    # Lower drop foam & streaks
    for fi, fx in enumerate([-0.96, -0.66, -0.34, -0.02, 0.72, 1.00]):
        bm_add_foam_blob(bm_foam, (fx, -0.20, 0.78), 0.15, 0.09, 0.05, seed=540 + fi)
        bm_add_foam_blob(bm_foam, (fx + rng.uniform(-0.05, 0.05), -0.68 + rng.uniform(-0.08, 0.08), 0.26), rng.uniform(0.17, 0.26), rng.uniform(0.15, 0.22), rng.uniform(0.08, 0.15), seed=560 + fi, subdivs=2)
        pts = [Vector((fx, -0.20 - 0.50 * ((k / 6.0) ** 0.72) - 0.068, 0.78 - 0.56 * ((k / 6.0) ** 1.62))) for k in range(7)]
        bm_add_closed_ribbon(bm_foam, pts, [0.058] * 7, thickness=0.028, side_hint=Vector((1, 0, 0)))

    # Lower pool ripples
    for fi in range(6):
        fx = -1.05 + fi * 0.42 + rng.uniform(-0.08, 0.08)
        bm_add_foam_blob(bm_foam, (fx, -1.04 + rng.uniform(-0.08, 0.08), 0.24), rng.uniform(0.18, 0.26), rng.uniform(0.06, 0.09), 0.024, seed=580 + fi)

    objs.append(make_bmesh_obj("RC_WaterFoam", bm_foam, mat_foam, smooth=True))

    print_bbox("kit_river_cascade_falls", objs)
    export_and_verify_terrain("kit_river_cascade_falls", objs, mobile_target_tris=7500)


# ===========================================================================
# 5. kit_stepping_stone_ford — River Crossing Stepping-Stone Ford
#    Dimensions: 4.4u wide X, 2.4u deep Y, 0.42u tall (concept_v2_07a)
# ===========================================================================

def _bm_add_stepping_stone(bm, center, rx, ry, height, rot_z, seed):
    """Add a flat-topped chamfered natural river stepping stone (watertight polygonal prism)."""
    rng = random.Random(seed)
    segs = 8
    p1 = rng.uniform(0, 6.28)
    rz = math.radians(rot_z)
    cz, sz = math.cos(rz), math.sin(rz)

    def ring_pts(scale_xy, z_val):
        pts = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lobe = 1.0 + 0.14 * math.sin(a * 3.0 + p1) + 0.08 * math.cos(a * 2.0 - p1)
            lx = math.cos(a) * rx * scale_xy * lobe
            ly = math.sin(a) * ry * scale_xy * lobe
            wx = center[0] + lx * cz - ly * sz
            wy = center[1] + lx * sz + ly * cz
            pts.append(bm.verts.new(Vector((wx, wy, center[2] + z_val))))
        return pts

    r_bot = ring_pts(1.06, 0.0)
    r_mid = ring_pts(1.00, height * 0.72)
    r_top = ring_pts(0.84, height)
    for ra, rb in [(r_bot, r_mid), (r_mid, r_top)]:
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(r_bot)))
    bm.faces.new(r_top)


def build_kit_stepping_stone_ford():
    clear_scene()
    rng = random.Random(605)
    objs = []

    mat_bed = make_pbr_mat("SF_RiverBed", "#465855", roughness=0.88, mobile_mat_type=0)
    mat_stone_a = make_pbr_mat("SF_StepStoneA", "#8c9088", roughness=0.84, mobile_mat_type=0)
    mat_stone_b = make_pbr_mat("SF_StepStoneB", "#7a7f7a", roughness=0.86, mobile_mat_type=0)
    mat_peb_a = make_pbr_mat("SF_PebbleA", "#787c73", roughness=0.76, mobile_mat_type=0)
    mat_peb_b = make_pbr_mat("SF_PebbleB", "#556460", roughness=0.78, mobile_mat_type=0)
    mat_moss = make_pbr_mat("SF_Moss", "#4e7538", roughness=0.86, mobile_mat_type=0)
    mat_reed = make_pbr_mat("SF_ReedGreen", "#4d7c3a", roughness=0.82, mobile_mat_type=0)
    mat_cattail = make_pbr_mat("SF_CattailBrown", "#5c3922", roughness=0.88, mobile_mat_type=0)
    # Glossy alpine turquoise shallow river surface (alpha=1.0 -> ZERO EEVEE checkerboard!)
    mat_water = make_pbr_mat("SF_ClearWater", "#319ca3", roughness=0.14, coat=0.48, specular=0.65, alpha=1.0, mobile_mat_type=4)
    mat_foam = make_pbr_mat("SF_WaterFoam", "#eef8f9", roughness=0.72, mobile_mat_type=0)

    # 1. Grounded riverbed base (4.4 x 2.4)
    bm_bed = bmesh.new()
    bm_add_heightfield_slab(
        bm_bed, -2.20, 2.20, -1.20, 1.20, 18, 10,
        lambda x, y, tx, ty: 0.060 + 0.032 * (abs(y) / 1.2) ** 2 + 0.012 * math.sin(x * 2.5 + y * 3.0),
        z_bot=0.0, taper_edge=0.05,
    )
    objs.append(make_bmesh_obj("SF_RiverBed", bm_bed, mat_bed, smooth=False))

    # 2. Glossy shallow river water sheet (Z ~ 0.125 with gentle sculpted flow ripples!)
    bm_water = bmesh.new()
    bm_add_heightfield_slab(
        bm_water, -2.14, 2.14, -1.14, 1.14, 20, 12,
        lambda x, y, tx, ty: 0.122 + 0.010 * math.sin(x * 3.4 + y * 2.2) * math.cos(y * 3.8),
        z_bot=0.075,
    )
    objs.append(make_bmesh_obj("SF_ShallowWater", bm_water, mat_water, smooth=True))

    # 3. Glistening river pebbles & cobbles emerging along the shallow ford margins and shoals!
    bm_pa, bm_pb = bmesh.new(), bmesh.new()
    for pi in range(56):
        px = rng.uniform(-2.02, 2.02)
        py = rng.uniform(-1.05, 1.05)
        # Keep clear of the immediate center of the walking stones while richly dotting the shallow ford
        pz = 0.118 if (pi % 3 != 0) else 0.128
        bm_add_pebble(
            bm_pa if pi % 2 == 0 else bm_pb,
            (px, py, pz),
            rng.uniform(0.06, 0.13),
            rng.uniform(0.05, 0.10),
            rng.uniform(0.025, 0.048),
            rot_z=rng.uniform(0, 180),
            seed=600 + pi,
        )
    objs.append(make_bmesh_obj("SF_PebblesA", bm_pa, mat_peb_a, smooth=False))
    objs.append(make_bmesh_obj("SF_PebblesB", bm_pb, mat_peb_b, smooth=False))

    # 4. 9 Flat Chamfered Mossy River Stepping Stones (natural winding walkable S-curve with clean water gaps!)
    bm_sa, bm_sb = bmesh.new(), bmesh.new()
    bm_moss = bmesh.new()
    bm_foam = bmesh.new()

    step_stones = [
        (-1.86, -0.26, 0.22, 0.18, 0.19,  16),
        (-1.38,  0.06, 0.21, 0.17, 0.20, -24),
        (-0.92,  0.34, 0.22, 0.18, 0.19,  30),
        (-0.44,  0.24, 0.23, 0.19, 0.21, -10),
        ( 0.02, -0.02, 0.22, 0.19, 0.20,  20),
        ( 0.48, -0.28, 0.21, 0.17, 0.19, -28),
        ( 0.94, -0.36, 0.23, 0.18, 0.21,  14),
        ( 1.42, -0.08, 0.21, 0.17, 0.20, -18),
        ( 1.88,  0.22, 0.22, 0.18, 0.19,  26),
    ]
    for si, (sx, sy, rx, ry, sh, srot) in enumerate(step_stones):
        _bm_add_stepping_stone(bm_sa if si % 2 == 0 else bm_sb, (sx, sy, 0.04), rx, ry, sh, srot, seed=650 + si)
        ma = rng.uniform(0, 6.28)
        bm_add_moss_pad(bm_moss, (sx + math.cos(ma) * rx * 0.72, sy + math.sin(ma) * ry * 0.72, 0.135), 0.088, 0.078, 0.042, seed=670 + si, subdivs=1)
        # Sculpted white-water crescent wake hugging the upstream (+Y) edge
        bm_add_foam_blob(bm_foam, (sx + rng.uniform(-0.03, 0.03), sy + ry + 0.045, 0.132), rx * 0.80, 0.045, 0.018, seed=690 + si)

    for ei, (ex, ey) in enumerate([(-1.15, -0.44), (-0.22, -0.48), (0.68, 0.36), (1.22, 0.48), (-0.65, 0.72), (0.12, 0.56)]):
        bm_add_foam_blob(bm_foam, (ex, ey, 0.130), rng.uniform(0.15, 0.24), 0.036, 0.014, seed=710 + ei)

    # Flanking bank rocks anchoring the cattail reed clusters
    bank_rocks = [
        ((-1.62,  0.78, 0.04), (0.28, 0.22, 0.22), 720),
        ((-0.28, -0.82, 0.04), (0.26, 0.20, 0.20), 721),
        (( 0.45,  0.80, 0.04), (0.28, 0.22, 0.21), 722),
        (( 1.58, -0.78, 0.04), (0.30, 0.22, 0.22), 723),
    ]
    for bi, (pos, rads, sd) in enumerate(bank_rocks):
        bm_add_craggy_rock(bm_sb if bi % 2 == 0 else bm_sa, pos, rads, rot_deg(0, 0, rng.uniform(0, 180)), seed=sd, subdivs=1)
        bm_add_moss_pad(bm_moss, (pos[0], pos[1], pos[2] + rads[2] * 0.88), rads[0] * 0.76, rads[1] * 0.76, 0.048, seed=730 + bi, subdivs=1)

    objs.append(make_bmesh_obj("SF_StepStonesA", bm_sa, mat_stone_a, smooth=False))
    objs.append(make_bmesh_obj("SF_StepStonesB", bm_sb, mat_stone_b, smooth=False))
    objs.append(make_bmesh_obj("SF_Moss", bm_moss, mat_moss, smooth=False))
    objs.append(make_bmesh_obj("SF_WaterFoam", bm_foam, mat_foam, smooth=True))

    # 5. Lush Flanking Cattail Reed Clusters (rising cleanly to Z ~ 0.42!)
    bm_reed, bm_cat = bmesh.new(), bmesh.new()
    reed_clusters = [
        (-1.74,  0.86), (-1.44,  0.74), (-0.38, -0.84), (-0.12, -0.88),
        ( 0.34,  0.84), ( 0.64,  0.78), ( 1.46, -0.80), ( 1.74, -0.84),
    ]
    for ci, (cx, cy) in enumerate(reed_clusters):
        for bi in range(6):
            ang = rng.uniform(0, 6.28)
            off = rng.uniform(0.02, 0.14)
            bx, by = cx + math.cos(ang) * off, cy + math.sin(ang) * off
            bh = rng.uniform(0.25, 0.35)
            pts = [
                Vector((bx, by, 0.07)),
                Vector((bx + math.cos(ang) * 0.035, by + math.sin(ang) * 0.035, 0.07 + bh * 0.55)),
                Vector((bx + math.cos(ang) * 0.10, by + math.sin(ang) * 0.10, 0.07 + bh)),
            ]
            bm_add_closed_ribbon(bm_reed, pts, [0.038, 0.028, 0.008], thickness=0.012, side_hint=Vector((-math.sin(ang), math.cos(ang), 0)))
        for ki in range(2):
            ang = rng.uniform(0, 6.28)
            bx, by = cx + math.cos(ang) * rng.uniform(0.02, 0.09), cy + math.sin(ang) * rng.uniform(0.02, 0.09)
            top_z = rng.uniform(0.38, 0.42)
            lx, ly = math.cos(ang) * 0.035, math.sin(ang) * 0.035
            bm_add_cyl_between(bm_reed, Vector((bx, by, 0.07)), Vector((bx + lx, by + ly, top_z)), 0.011, 0.006, segs=5, cap=True)
            bm_add_cyl_between(bm_cat, Vector((bx + lx * 0.70, by + ly * 0.70, top_z - 0.10)), Vector((bx + lx * 0.94, by + ly * 0.94, top_z - 0.016)), 0.024, 0.022, segs=6, cap=True)

    objs.append(make_bmesh_obj("SF_ReedBlades", bm_reed, mat_reed, smooth=False))
    objs.append(make_bmesh_obj("SF_Cattails", bm_cat, mat_cattail, smooth=True))

    print_bbox("kit_stepping_stone_ford", objs)
    export_and_verify_terrain("kit_stepping_stone_ford", objs, mobile_target_tris=7500)


# ===========================================================================
# 6. kit_weeping_willow_tree — Gnarled Riverside Medieval Weeping Willow
#    Dimensions: 3.6u x 3.6u, 4.2u tall (concept_v2_07a)
# ===========================================================================

def _bm_add_willow_frond(bm, anchor, out_dir, drop_len, r_base, r_mid, rng):
    """
    Sculpt a delicate, organically curved, tapering willow weeping-frond strand
    (slender 4-sided diamond-section vine tassel — NEVER a wide flat plank!).
    """
    pts = []
    rads = []
    n_seg = 6
    sway_a = rng.uniform(0, 6.28)
    arch_out = rng.uniform(0.18, 0.34)
    perp = Vector((-out_dir.y, out_dir.x, 0.0))
    for i in range(n_seg):
        t = i / (n_seg - 1)
        # Graceful fountain-like outward arch near the bough, then cascading straight down with gentle breeze wave
        out_r = arch_out * (1.0 - math.exp(-t * 3.8))
        sway = math.sin(t * 4.5 + sway_a) * 0.05 * t
        p = anchor + out_dir * out_r + perp * sway - Vector((0, 0, drop_len * (t ** 1.12)))
        pts.append(p)
        if t < 0.28:
            r = r_base + (r_mid - r_base) * (t / 0.28)
        else:
            r = r_mid * (1.0 - 0.86 * ((t - 0.28) / 0.72) ** 1.15)
        rads.append(max(0.014, r))
    loft_tube(bm, pts, rads, segs=4, aspect_x=1.40, aspect_y=0.72, cap_start=True, cap_end=True)


def build_kit_weeping_willow_tree():
    clear_scene()
    rng = random.Random(606)
    objs = []

    mat_turf = make_pbr_mat("WW_GrassPad", "#4c6d35", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("WW_RiverStone", "#7c817a", roughness=0.86, mobile_mat_type=0)
    mat_bark = make_pbr_mat("WW_WillowBark", "#4d3b2b", roughness=0.90, mobile_mat_type=0)
    mat_bark_d = make_pbr_mat("WW_WillowBarkD", "#3c2d20", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("WW_TrunkMoss", "#4b6f34", roughness=0.88, mobile_mat_type=0)
    mat_fol_dark = make_pbr_mat("WW_FoliageDark", "#3a5f2d", roughness=0.84, mobile_mat_type=0)
    mat_fol_mid = make_pbr_mat("WW_FoliageMid", "#558038", roughness=0.82, mobile_mat_type=0)
    mat_fol_light = make_pbr_mat("WW_FoliageLight", "#7ca244", roughness=0.80, mobile_mat_type=0)

    # 1. Grassy river-stone base pad (~2.5u across, grounded cleanly at Z=0)
    bm_pad = bmesh.new()
    segs = 28
    p1, p2 = 1.2, 2.7
    r_rings = [(0.0, 0.22), (0.42, 0.19), (0.78, 0.13), (0.96, 0.05), (1.0, 0.0)]
    c_top = bm_pad.verts.new(Vector((0, 0, 0.23)))
    c_bot = bm_pad.verts.new(Vector((0, 0, 0.0)))
    v_rings = []
    for ri, (rt, rz) in enumerate(r_rings[1:]):
        rv = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lobe = 1.0 + 0.12 * math.sin(a * 3.0 + p1) + 0.07 * math.cos(a * 5.0 + p2)
            px = math.cos(a) * 1.22 * rt * lobe
            py = math.sin(a) * 1.18 * rt * lobe
            pz = 0.0 if ri == len(r_rings) - 2 else rz * (0.92 + 0.14 * math.sin(a * 4.0 + p2))
            rv.append(bm_pad.verts.new(Vector((px, py, pz))))
        v_rings.append(rv)
    for k in range(segs):
        nk = (k + 1) % segs
        bm_pad.faces.new((c_top, v_rings[0][k], v_rings[0][nk]))
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_pad.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    outer = v_rings[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm_pad.faces.new((c_bot, outer[nk], outer[k]))
    objs.append(make_bmesh_obj("WW_GrassyPad", bm_pad, mat_turf, smooth=False))

    bm_stones, bm_moss = bmesh.new(), bmesh.new()
    for si, sa in enumerate([0.2, 1.15, 2.05, 3.1, 4.15, 5.2]):
        dist = rng.uniform(0.62, 0.96)
        sx, sy = math.cos(sa) * dist, math.sin(sa) * dist
        rad = (rng.uniform(0.18, 0.28), rng.uniform(0.15, 0.24), rng.uniform(0.14, 0.22))
        bm_add_craggy_rock(bm_stones, (sx, sy, 0.06), rad, rot_deg(0, 0, rng.uniform(0, 180)), seed=800 + si, subdivs=1)
        bm_add_moss_pad(bm_moss, (sx, sy, 0.06 + rad[2] * 0.90), rad[0] * 0.70, rad[1] * 0.70, 0.045, seed=820 + si, subdivs=1)
    objs.append(make_bmesh_obj("WW_RiverStones", bm_stones, mat_stone, smooth=False))

    # 2. Twisted Mossy Gnarled Oak-Brown Trunk, Spreading Roots & Wide Arching Boughs
    bm_trunk, bm_bark_ribs = bmesh.new(), bmesh.new()
    trunk_pts = [
        Vector((0.00, 0.00, 0.06)),
        Vector((0.06, -0.04, 0.54)),
        Vector((0.11, -0.07, 1.08)),
        Vector((0.07, -0.02, 1.62)),
        Vector((-0.02, 0.04, 2.12)),
        Vector((0.00, 0.02, 2.55)),
    ]
    loft_tube(bm_trunk, trunk_pts, [0.42, 0.34, 0.30, 0.28, 0.25, 0.19], segs=10, cap_start=True, cap_end=True)

    # 6 spiraling gnarled bark ridges flaring into spreading roots
    for ri in range(6):
        ang0 = ri * (2.0 * math.pi / 6.0) + rng.uniform(-0.18, 0.18)
        r_pts, r_rads = [], []
        for k in range(8):
            t = k / 7.0
            ang = ang0 + (1.0 - t) * 0.55
            if t < 0.55:
                u = t / 0.55
                z = 1.90 * (1.0 - u) + 0.45 * u
                rad_c = 0.26 + 0.10 * u
                cx = math.cos(ang) * rad_c + (0.06 if u > 0.3 else 0.0)
                cy = math.sin(ang) * rad_c
                rr = 0.075 + 0.055 * u
            else:
                u = (t - 0.55) / 0.45
                z = 0.45 * ((1.0 - u) ** 1.35) + 0.03
                rad_c = 0.36 + 0.62 * u
                cx = math.cos(ang + u * 0.22) * rad_c
                cy = math.sin(ang + u * 0.22) * rad_c
                rr = 0.130 * (1.0 - 0.68 * u)
            r_pts.append(Vector((cx, cy, z)))
            r_rads.append(max(0.032, rr))
        loft_tube(bm_bark_ribs, r_pts, r_rads, segs=6, cap_start=True, cap_end=True)

    for mi in range(5):
        ma = mi * 1.25 + 0.4
        bm_add_moss_pad(bm_moss, (math.cos(ma) * 0.28, math.sin(ma) * 0.28, rng.uniform(0.32, 1.38)), 0.16, 0.14, 0.065, seed=850 + mi, subdivs=1)

    # 6 wide arching primary boughs + forked sub-boughs
    for bi in range(6):
        ang = bi * (2.0 * math.pi / 6.0) + rng.uniform(-0.18, 0.18)
        out = Vector((math.cos(ang), math.sin(ang), 0.0))
        reach = rng.uniform(1.20, 1.44)
        peak_z = rng.uniform(3.25, 3.60)
        end_z = rng.uniform(2.58, 2.92)
        b_pts = [
            Vector((0.0, 0.02, 2.18)),
            out * (reach * 0.32) + Vector((0, 0, 2.80)),
            out * (reach * 0.68) + Vector((0, 0, peak_z)),
            out * reach + Vector((0, 0, end_z)),
        ]
        loft_tube(bm_trunk, b_pts, [0.16, 0.12, 0.085, 0.048], segs=7, cap_start=True, cap_end=True)
        for side_s in (-1.0, 1.0):
            s_ang = ang + side_s * 0.34
            s_out = Vector((math.cos(s_ang), math.sin(s_ang), 0.0))
            s_start = b_pts[1].lerp(b_pts[2], 0.52)
            s_mid = s_out * (reach * 0.85) + Vector((0, 0, peak_z - 0.12))
            s_end = s_out * (reach * 1.06) + Vector((0, 0, end_z - 0.16))
            loft_tube(bm_bark_ribs, [s_start, s_mid, s_end], [0.072, 0.050, 0.030], segs=5, cap_start=True, cap_end=True)

    for ui in range(3):
        ang = ui * (2.0 * math.pi / 3.0) + 0.5
        out = Vector((math.cos(ang), math.sin(ang), 0.0))
        loft_tube(bm_trunk, [Vector((0.0, 0.02, 2.40)), out * 0.36 + Vector((0, 0, 3.20)), out * 0.68 + Vector((0, 0, 3.72))], [0.12, 0.08, 0.045], segs=6, cap_start=True, cap_end=True)

    objs.append(make_bmesh_obj("WW_TrunkBoughs", bm_trunk, mat_bark, smooth=False))
    objs.append(make_bmesh_obj("WW_BarkRoots", bm_bark_ribs, mat_bark_d, smooth=False))
    objs.append(make_bmesh_obj("WW_Moss", bm_moss, mat_moss, smooth=False))

    # 3. Seamless Domed Crown + 96 Delicate Layered Feathery Weeping Fronds!
    bm_fd, bm_fm, bm_fl = bmesh.new(), bmesh.new(), bmesh.new()
    fol_bms = [bm_fd, bm_fm, bm_fl]

    # Organic dome foliage puffs integrated seamlessly into the arching shoulders (NO mushroom cap rim!)
    crown_puffs = [
        (( 0.00,  0.00, 3.84), 0.74, 0.72, 0.36, 2),
        (( 0.48,  0.34, 3.60), 0.64, 0.60, 0.34, 1),
        ((-0.52,  0.28, 3.62), 0.66, 0.62, 0.34, 2),
        (( 0.12, -0.54, 3.56), 0.66, 0.60, 0.34, 1),
        ((-0.44, -0.46, 3.48), 0.60, 0.58, 0.32, 0),
        (( 0.50, -0.42, 3.46), 0.60, 0.56, 0.32, 2),
        (( 0.02,  0.54, 3.58), 0.64, 0.60, 0.34, 1),
        # Lower shoulder blending tufts where boughs turn downward
        (( 0.92,  0.22, 3.24), 0.52, 0.48, 0.32, 1),
        ((-0.90,  0.26, 3.26), 0.52, 0.48, 0.32, 0),
        (( 0.24, -0.92, 3.22), 0.52, 0.48, 0.32, 2),
        ((-0.34,  0.88, 3.24), 0.50, 0.48, 0.32, 1),
        ((-0.82, -0.58, 3.18), 0.50, 0.46, 0.30, 1),
        (( 0.80, -0.58, 3.16), 0.50, 0.46, 0.30, 0),
    ]
    for ci, (pos, rx, ry, rz, mat_idx) in enumerate(crown_puffs):
        bm_add_moss_pad(fol_bms[mat_idx], pos, rx, ry, rz, seed=880 + ci, rot_z=rng.uniform(0, 180), subdivs=2, droop=0.42)

    # Tier 1: High-crown waterfall fronds spilling smoothly right out of the dome! (20 slender fronds)
    for i in range(20):
        ang = i * (2.0 * math.pi / 20.0) + rng.uniform(-0.12, 0.12)
        out = Vector((math.cos(ang), math.sin(ang), 0.0))
        rad = rng.uniform(0.55, 0.92)
        anc = Vector((out.x * rad, out.y * rad, rng.uniform(3.48, 3.88)))
        drop = rng.uniform(1.10, 1.75)
        _bm_add_willow_frond(bm_fl if (i % 3 != 0) else bm_fm, anc, out, drop, 0.068, 0.088, rng)

    # Tier 2: Inner shaded emerald weeping fronds (22 fronds)
    for i in range(22):
        ang = i * (2.0 * math.pi / 22.0) + rng.uniform(-0.12, 0.12)
        out = Vector((math.cos(ang), math.sin(ang), 0.0))
        rad = rng.uniform(0.74, 1.06)
        anc = Vector((out.x * rad, out.y * rad, rng.uniform(3.05, 3.48)))
        drop = rng.uniform(1.45, 2.25)
        _bm_add_willow_frond(bm_fd, anc, out, drop, 0.072, 0.092, rng)

    # Tier 3: Mid willow-green weeping fronds arching from primary bough shoulders (26 fronds)
    for i in range(26):
        ang = i * (2.0 * math.pi / 26.0) + rng.uniform(-0.10, 0.10)
        out = Vector((math.cos(ang), math.sin(ang), 0.0))
        rad = rng.uniform(1.02, 1.32)
        anc = Vector((out.x * rad, out.y * rad, rng.uniform(2.85, 3.38)))
        # Varied lengths so bottom hemline is feathery and organic!
        drop = rng.uniform(1.30, 2.25)
        _bm_add_willow_frond(bm_fm if (i % 4 != 0) else bm_fd, anc, out, drop, 0.070, 0.095, rng)

    # Tier 4: Outer sunlit olive-green sweeping outer veil fronds (~3.6u canopy spread!) (28 slender fronds)
    for i in range(28):
        ang = i * (2.0 * math.pi / 28.0) + rng.uniform(-0.08, 0.08)
        out = Vector((math.cos(ang), math.sin(ang), 0.0))
        rad = rng.uniform(1.24, 1.48)
        anc = Vector((out.x * rad, out.y * rad, rng.uniform(2.65, 3.18)))
        drop = rng.uniform(1.05, 2.05)
        _bm_add_willow_frond(bm_fl if (i % 3 != 0) else bm_fm, anc, out, drop, 0.064, 0.086, rng)

    objs.append(make_bmesh_obj("WW_CurtainsDark", bm_fd, mat_fol_dark, smooth=False))
    objs.append(make_bmesh_obj("WW_CurtainsMid", bm_fm, mat_fol_mid, smooth=False))
    objs.append(make_bmesh_obj("WW_CurtainsLight", bm_fl, mat_fol_light, smooth=False))

    print_bbox("kit_weeping_willow_tree", objs)
    export_and_verify_terrain("kit_weeping_willow_tree", objs, mobile_target_tris=7500)


# ===========================================================================
# Batch Entrypoint
# ===========================================================================

def main():
    builders = [
        ("kit_wheat_field_patch", build_kit_wheat_field_patch),
        ("kit_blight_briar_patch", build_kit_blight_briar_patch),
        ("kit_mill_waterfall_weir", build_kit_mill_waterfall_weir),
        ("kit_river_cascade_falls", build_kit_river_cascade_falls),
        ("kit_stepping_stone_ford", build_kit_stepping_stone_ford),
        ("kit_weeping_willow_tree", build_kit_weeping_willow_tree),
    ]
    only = set(os.environ.get("KIT_ONLY", "").split(",")) - {""}
    for name, fn in builders:
        if only and name not in only:
            continue
        print(f"\n=== BUILDING {name} ===")
        fn()
    print("\n=== ALL KIT BATCH 4 MODELS COMPLETE ===")


if __name__ == "__main__":
    main()
