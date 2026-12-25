"""
MONTAILLOU TABLETOP RPG — Medieval Town Street & Plaza Props Batch 1 (Blender 5.2.1)

Builds, exports (.glb + mobile WebGL2 .json), and renders 4-angle studio QA sheets for:
  1. prop_stone_wall_hedge       — Low mossy Pyrenean dry-stone courtyard garden wall with picket gate & ivy
  2. prop_timber_fence_pen       — Rustic medieval split-rail oak pasture fence with leaning pitchfork & straw
  3. prop_street_lantern_bench   — Wrought-iron glowing street lantern, carved oak bench & barrel w/ flowerpots
  4. prop_crates_barrels_cluster — Merchant cargo cluster: 3 wine casks (1 on chock), 2 crates, 3 grain sacks & rope
  5. prop_laundry_garden_patch   — Clothesline with colorful wool tunics/linens over raised kitchen garden bed
  6. prop_town_fountain_plaza    — Ornate octagonal carved-limestone plaza fountain w/ bronze lion spouts & water

Scale: 1.0 Blender unit = 1 tactical tile (hero miniatures ~1.65-1.85 units tall).
Front faces -Y; grounded cleanly at Z = 0 on a thin chamfered plinth/skirt.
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
# Shared Prop Sculpting Helpers (Clean Watertight BMesh, Zero Z-Fighting)
# ---------------------------------------------------------------------------

def bm_add_icosphere(bm, center, radius, scale_vec=(1.0, 1.0, 1.0), rot_mat3=None, subdivs=1, jitter=0.0, seed=1):
    """Add a faceted organic blob/moss/foliage/rock icosphere directly into `bm`."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=radius)
    sx, sy, sz = scale_vec
    for v in tmp.verts:
        j = 1.0 + rng.uniform(-jitter, jitter) if jitter > 0.0 else 1.0
        v.co.x *= sx * j
        v.co.y *= sy * j
        v.co.z *= sz * j
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_prism_polygon(bm, cx, cy, z0, z1, r0, r1, sides=8, rot_offset=0.0, cap_bot=True, cap_top=True):
    """Add a watertight N-sided prism or frustum aligned with Z."""
    ring0 = []
    ring1 = []
    for k in range(sides):
        a = rot_offset + 2.0 * math.pi * k / float(sides)
        ca, sa = math.cos(a), math.sin(a)
        ring0.append(bm.verts.new(Vector((cx + ca * r0, cy + sa * r0, z0))))
        ring1.append(bm.verts.new(Vector((cx + ca * r1, cy + sa * r1, z1))))
    for k in range(sides):
        nk = (k + 1) % sides
        bm.faces.new((ring0[k], ring0[nk], ring1[nk], ring1[k]))
    if cap_bot:
        bm.faces.new(list(reversed(ring0)))
    if cap_top:
        bm.faces.new(ring1)


def bm_add_ring_wall(bm, cx, cy, z0, z1, r_in, r_out, sides=8, rot_offset=0.0):
    """Add a watertight hollow N-sided annular wall (for fountain curbs, rims, stone collars)."""
    b_out, t_out, t_in, b_in = [], [], [], []
    for k in range(sides):
        a = rot_offset + 2.0 * math.pi * k / float(sides)
        ca, sa = math.cos(a), math.sin(a)
        b_out.append(bm.verts.new(Vector((cx + ca * r_out, cy + sa * r_out, z0))))
        t_out.append(bm.verts.new(Vector((cx + ca * r_out, cy + sa * r_out, z1))))
        t_in.append(bm.verts.new(Vector((cx + ca * r_in, cy + sa * r_in, z1))))
        b_in.append(bm.verts.new(Vector((cx + ca * r_in, cy + sa * r_in, z0))))
    for k in range(sides):
        nk = (k + 1) % sides
        bm.faces.new((b_out[k], b_out[nk], t_out[nk], t_out[k]))  # outer wall
        bm.faces.new((t_out[k], t_out[nk], t_in[nk], t_in[k]))    # top rim
        bm.faces.new((t_in[k], t_in[nk], b_in[nk], b_in[k]))      # inner wall
        bm.faces.new((b_in[k], b_in[nk], b_out[nk], b_out[k]))    # bottom


def bm_add_grass_tuft(bm, base_pos, count=7, height=0.14, spread=0.08, seed=1):
    """Add a crisp cluster of tapered grass/straw blades radiating from base_pos."""
    rng = random.Random(seed)
    c = Vector(base_pos)
    for i in range(count):
        ang = (2.0 * math.pi * i / float(count)) + rng.uniform(-0.35, 0.35)
        h = height * rng.uniform(0.68, 1.25)
        lean = spread * rng.uniform(0.45, 1.15)
        bw = rng.uniform(0.014, 0.022)
        dx, dy = math.cos(ang), math.sin(ang)
        px, py = -dy, dx
        p0 = c + Vector((dx * 0.015, dy * 0.015, -0.005))
        p_mid = c + Vector((dx * lean * 0.55, dy * lean * 0.55, h * 0.55))
        p_tip = c + Vector((dx * lean, dy * lean, h))
        # Solid triangular-prism blade so it renders crisply from both sides!
        v0 = bm.verts.new(p0 + Vector((px * bw, py * bw, 0)))
        v1 = bm.verts.new(p0 - Vector((px * bw, py * bw, 0)))
        v2 = bm.verts.new(p0 + Vector((dx * bw * 0.8, dy * bw * 0.8, 0)))
        m0 = bm.verts.new(p_mid + Vector((px * bw * 0.55, py * bw * 0.55, 0)))
        m1 = bm.verts.new(p_mid - Vector((px * bw * 0.55, py * bw * 0.55, 0)))
        m2 = bm.verts.new(p_mid + Vector((dx * bw * 0.45, dy * bw * 0.45, 0)))
        vt = bm.verts.new(p_tip)
        for (a, b, d, e) in [(v0, v1, m1, m0), (v1, v2, m2, m1), (v2, v0, m0, m2)]:
            bm.faces.new((a, b, d, e))
        for (a, b) in [(m0, m1), (m1, m2), (m2, m0)]:
            bm.faces.new((a, b, vt))


def bm_add_barrel_oriented(bm_wood, bm_iron, center, radius=0.22, height=0.64, rot_mat3=None, segs=14, hoops=3, add_spigot=False, bm_brass=None):
    """Sculpt a bulging banded oak barrel/wine cask centered at `center` (local Z from -h/2 to +h/2)."""
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    c = Vector(center)
    hh = height * 0.5

    def to_w(pt):
        return c + (rm @ pt)

    # Bulging stave profile
    profile = [
        (-1.00, 0.82),
        (-0.72, 0.94),
        (-0.34, 1.02),
        (0.00, 1.05),
        (0.34, 1.02),
        (0.72, 0.94),
        (1.00, 0.82),
    ]
    v_rings = []
    for zf, rf in profile:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            # Subtle stave flute faceting
            rr = radius * rf
            ring.append(bm_wood.verts.new(to_w(Vector((math.cos(a) * rr, math.sin(a) * rr, zf * hh)))))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_wood.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # Recessed top and bottom barrel heads with bevel chime lip
    r_in = radius * 0.74
    for sign, outer_ring in [(-1.0, v_rings[0]), (1.0, v_rings[-1])]:
        z_rim = sign * hh
        z_head = sign * (hh - 0.042)
        in_rim = [bm_wood.verts.new(to_w(Vector((math.cos(2.0 * math.pi * k / segs) * r_in, math.sin(2.0 * math.pi * k / segs) * r_in, z_rim)))) for k in range(segs)]
        in_hd = [bm_wood.verts.new(to_w(Vector((math.cos(2.0 * math.pi * k / segs) * r_in, math.sin(2.0 * math.pi * k / segs) * r_in, z_head)))) for k in range(segs)]
        for k in range(segs):
            nk = (k + 1) % segs
            if sign > 0:
                bm_wood.faces.new((outer_ring[k], outer_ring[nk], in_rim[nk], in_rim[k]))
                bm_wood.faces.new((in_rim[k], in_rim[nk], in_hd[nk], in_hd[k]))
            else:
                bm_wood.faces.new((outer_ring[nk], outer_ring[k], in_rim[k], in_rim[nk]))
                bm_wood.faces.new((in_rim[nk], in_rim[k], in_hd[k], in_hd[nk]))
        bm_wood.faces.new(in_hd if sign > 0 else list(reversed(in_hd)))

    # Iron hoops proud of staves by +0.014
    if hoops == 4:
        hoop_specs = [(-0.80, 0.915), (-0.34, 1.035), (0.34, 1.035), (0.80, 0.915)]
    else:
        hoop_specs = [(-0.74, 0.945), (0.0, 1.062), (0.74, 0.945)]

    band_h = 0.030
    for zf, rf in hoop_specs:
        za = zf * hh - band_h * 0.5
        zb = zf * hh + band_h * 0.5
        r_outer = radius * rf + 0.013
        r_inner = radius * rf - 0.008
        ra_o = [bm_iron.verts.new(to_w(Vector((math.cos(2.0 * math.pi * k / segs) * r_outer, math.sin(2.0 * math.pi * k / segs) * r_outer, za)))) for k in range(segs)]
        rb_o = [bm_iron.verts.new(to_w(Vector((math.cos(2.0 * math.pi * k / segs) * r_outer, math.sin(2.0 * math.pi * k / segs) * r_outer, zb)))) for k in range(segs)]
        rb_i = [bm_iron.verts.new(to_w(Vector((math.cos(2.0 * math.pi * k / segs) * r_inner, math.sin(2.0 * math.pi * k / segs) * r_inner, zb)))) for k in range(segs)]
        ra_i = [bm_iron.verts.new(to_w(Vector((math.cos(2.0 * math.pi * k / segs) * r_inner, math.sin(2.0 * math.pi * k / segs) * r_inner, za)))) for k in range(segs)]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_iron.faces.new((ra_o[k], ra_o[nk], rb_o[nk], rb_o[k]))
            bm_iron.faces.new((rb_o[k], rb_o[nk], rb_i[nk], rb_i[k]))
            bm_iron.faces.new((ra_i[k], ra_i[nk], ra_o[nk], ra_o[k]))

    # Optional brass wine tap spigot on the +Z head (great for horizontal chocked cask!)
    if add_spigot and bm_brass is not None:
        p_base = to_w(Vector((0.0, -radius * 0.36, hh - 0.045)))
        p_tip = to_w(Vector((0.0, -radius * 0.36, hh + 0.095)))
        bm_add_cyl_between(bm_brass, p_base, p_tip, 0.022, 0.017, segs=8)
        # Tap spout & T-handle
        p_spout = to_w(Vector((0.0, -radius * 0.36 - 0.055, hh + 0.080)))
        bm_add_cyl_between(bm_brass, to_w(Vector((0.0, -radius * 0.36, hh + 0.080))), p_spout, 0.014, 0.011, segs=8)
        p_hdl_l = to_w(Vector((-0.045, -radius * 0.36, hh + 0.055)))
        p_hdl_r = to_w(Vector((0.045, -radius * 0.36, hh + 0.055)))
        bm_add_cyl_between(bm_brass, p_hdl_l, p_hdl_r, 0.010, 0.010, segs=6)


def bm_add_burlap_sack(bm_sack, bm_rope, bm_grain, base_pos, radius=0.18, height=0.40, yaw_deg=0.0, is_open=False, lean=(0.0, 0.0), seed=1):
    """Sculpt a plump medieval cream burlap grain sack (tied closed or open brimming with wheat)."""
    c = Vector(base_pos)
    rm = rot_deg(0, 0, yaw_deg)
    segs = 12

    if is_open:
        stations = [
            (0.00, 0.86),
            (0.18, 1.08),
            (0.46, 1.04),
            (0.74, 0.86),
            (0.88, 0.78),
            (1.00, 0.90),
        ]
    else:
        stations = [
            (0.00, 0.88),
            (0.20, 1.12),
            (0.48, 1.05),
            (0.74, 0.62),
            (0.84, 0.30),
            (0.94, 0.44),
            (1.00, 0.54),
        ]

    v_rings = []
    for zf, rf in stations:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            bulge = 1.0 + 0.08 * math.sin(a * 3.0 + seed * 1.7) + 0.05 * math.cos(a * 5.0 - seed)
            if not is_open and zf > 0.86:
                bulge += 0.16 * math.sin(a * 4.0 + seed)  # pleated tied neck
            rx = radius * rf * bulge
            ry = radius * rf * 0.92 * bulge
            lx = lean[0] * zf * height + 0.020 * math.sin(zf * math.pi)
            ly = lean[1] * zf * height
            p_loc = Vector((math.cos(a) * rx + lx, math.sin(a) * ry + ly, zf * height))
            ring.append(bm_sack.verts.new(c + (rm @ p_loc)))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_sack.faces.new(list(reversed(v_rings[0])))

    if is_open:
        r_in_top, r_in_bot = [], []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            rr = radius * 0.72
            lx = lean[0] * height
            ly = lean[1] * height
            r_in_top.append(bm_sack.verts.new(c + (rm @ Vector((math.cos(a) * rr + lx, math.sin(a) * rr * 0.92 + ly, height * 0.98)))))
            r_in_bot.append(bm_sack.verts.new(c + (rm @ Vector((math.cos(a) * rr * 0.90 + lx, math.sin(a) * rr * 0.84 + ly, height * 0.78)))))
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((v_rings[-1][k], v_rings[-1][nk], r_in_top[nk], r_in_top[k]))
            bm_sack.faces.new((r_in_top[k], r_in_top[nk], r_in_bot[nk], r_in_bot[k]))
        bm_sack.faces.new(r_in_bot)
        # Golden grain mound brimming inside
        if bm_grain is not None:
            mound_c = c + (rm @ Vector((lean[0] * height, lean[1] * height, height * 0.86)))
            bm_add_icosphere(bm_grain, mound_c, radius * 0.72, scale_vec=(1.0, 0.92, 0.44), rot_mat3=rm, subdivs=2, jitter=0.06, seed=seed + 19)
    else:
        # Close top ruff cleanly
        top_c = bm_sack.verts.new(c + (rm @ Vector((lean[0] * height, lean[1] * height, height * 0.94))))
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((v_rings[-1][k], v_rings[-1][nk], top_c))
        # Rope tie wrapped around pinched neck at z = 0.84 * height
        neck_pts = []
        for k in range(13):
            a = 2.0 * math.pi * k / 12.0
            rr = radius * 0.34
            lx = lean[0] * 0.84 * height
            ly = lean[1] * 0.84 * height
            neck_pts.append(c + (rm @ Vector((math.cos(a) * rr + lx, math.sin(a) * rr * 0.92 + ly, height * 0.84))))
        loft_tube(bm_rope, neck_pts, [0.016] * len(neck_pts), segs=6, cap_start=False, cap_end=False)


def bm_add_terracotta_pot(bm_pot, bm_soil, bm_leaf_a, bm_leaf_b, bm_flower, base_pos, radius=0.10, height=0.14, seed=1):
    """Sculpt a hand-thrown flared terracotta flowerpot with rolled rim, soil, lush greenery & flowers."""
    rng = random.Random(seed)
    c = Vector(base_pos)
    segs = 12
    profile = [
        (0.00, 0.64),
        (0.22, 0.72),
        (0.76, 0.95),
        (0.80, 1.06),
        (0.98, 1.06),
        (1.00, 0.94),
    ]
    v_rings = []
    for zf, rf in profile:
        v_rings.append([
            bm_pot.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * radius * rf,
                                         math.sin(2.0 * math.pi * k / segs) * radius * rf,
                                         zf * height)))
            for k in range(segs)
        ])
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_pot.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_pot.faces.new(list(reversed(v_rings[0])))

    # Inner recessed pot cavity + potting soil
    r_in = radius * 0.80
    in_ring = [
        bm_pot.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * r_in,
                                     math.sin(2.0 * math.pi * k / segs) * r_in,
                                     height * 0.84)))
        for k in range(segs)
    ]
    for k in range(segs):
        nk = (k + 1) % segs
        bm_pot.faces.new((v_rings[-1][k], v_rings[-1][nk], in_ring[nk], in_ring[k]))
    bm_pot.faces.new(in_ring)

    # Soil dome
    bm_add_icosphere(bm_soil, c + Vector((0, 0, height * 0.86)), r_in * 0.96, (1.0, 1.0, 0.25), subdivs=1)

    # Leafy plant mound & blossoms
    n_leaves = 7
    for i in range(n_leaves):
        ang = 2.0 * math.pi * i / float(n_leaves) + rng.uniform(-0.25, 0.25)
        dist = radius * rng.uniform(0.18, 0.62)
        lz = height + rng.uniform(0.02, 0.09)
        tbm = bm_leaf_a if (i % 2 == 0) else bm_leaf_b
        bm_add_icosphere(
            tbm,
            c + Vector((math.cos(ang) * dist, math.sin(ang) * dist, lz)),
            radius * rng.uniform(0.32, 0.48),
            (1.15, 0.88, 0.65),
            rot_deg(rng.uniform(-22, 22), rng.uniform(-22, 22), math.degrees(ang)),
            subdivs=1,
            jitter=0.14,
            seed=seed + i * 7,
        )
    # 3 cheerful blossoms crowning the foliage
    for fi in range(3):
        ang = 2.0 * math.pi * fi / 3.0 + seed
        dist = radius * rng.uniform(0.12, 0.45)
        bm_add_icosphere(
            bm_flower,
            c + Vector((math.cos(ang) * dist, math.sin(ang) * dist, height + rng.uniform(0.08, 0.14))),
            radius * 0.22,
            (1.0, 1.0, 0.82),
            subdivs=1,
            jitter=0.12,
            seed=seed + fi * 13,
        )


def bm_add_cobble_plinth(bm_base, bm_cob_a, bm_cob_b, width, depth, height=0.064, nx=6, ny=4, seed=7):
    """Grounded thin chamfered stone plinth with staggered flat chamfered flagstones on top."""
    rng = random.Random(seed)
    bm_add_chamfer_box(bm_base, Vector((0.0, 0.0, height * 0.5)), (width, depth, height), bevel=0.016)
    cw = (width - 0.14) / float(nx)
    cd = (depth - 0.14) / float(ny)
    x0 = -(width - 0.14) * 0.5
    y0 = -(depth - 0.14) * 0.5
    for ri in range(ny):
        py = y0 + (ri + 0.5) * cd
        stagger = (cw * 0.30) if (ri % 2 == 1) else 0.0
        for ci in range(nx):
            px = x0 + (ci + 0.5) * cw + stagger
            if px > width * 0.5 - 0.09:
                continue
            tbm = bm_cob_a if ((ri + ci) % 2 == 0) else bm_cob_b
            bm_add_chamfer_box(
                tbm,
                Vector((px + rng.uniform(-0.008, 0.008), py + rng.uniform(-0.008, 0.008), height + 0.007)),
                (cw * rng.uniform(0.84, 0.94), cd * rng.uniform(0.82, 0.92), 0.020),
                rot_deg(0, 0, rng.uniform(-2.5, 2.5)),
                bevel=0.006,
            )


def bm_add_curved_cloth_sheet(bm, top_pts, bottom_drop, thickness=0.018, rows=6, wind_y=-0.05, sleeve_mode=False):
    """
    Build a watertight thickened hanging medieval cloth/tunic sheet draped from `top_pts` (along X/Z)
    down by `bottom_drop`, with organic vertical wind ripples & optional tunic sleeves!
    """
    cols = len(top_pts)
    if cols < 2:
        return

    def build_grid(pt_list, drop_fn, thick):
        c_n = len(pt_list)
        front_grid = []
        back_grid = []
        for r in range(rows + 1):
            v = r / float(rows)
            f_row = []
            b_row = []
            for ci, tp in enumerate(pt_list):
                u = ci / float(c_n - 1)
                drop = drop_fn(u, v)
                # Gentle natural breeze billow toward -Y (front) + vertical fabric fold ripples
                billow = wind_y * (v ** 1.35) * (0.75 + 0.35 * math.sin(u * math.pi))
                fold = 0.018 * math.sin(u * math.pi * 4.0 + v * 1.4) * (0.30 + 0.70 * v)
                # Slight inward waist taper / hem flare
                p_center = Vector((tp.x, tp.y + billow + fold, tp.z - drop))
                f_row.append(bm.verts.new(p_center + Vector((0.0, -thick * 0.5, 0.0))))
                b_row.append(bm.verts.new(p_center + Vector((0.0, +thick * 0.5, 0.0))))
            front_grid.append(f_row)
            back_grid.append(b_row)

        # Front & back faces
        for r in range(rows):
            for ci in range(c_n - 1):
                bm.faces.new((front_grid[r][ci], front_grid[r + 1][ci], front_grid[r + 1][ci + 1], front_grid[r][ci + 1]))
                bm.faces.new((back_grid[r][ci + 1], back_grid[r + 1][ci + 1], back_grid[r + 1][ci], back_grid[r][ci]))
        # Perimeter seam edges so cloth is 100% solid watertight
        for ci in range(c_n - 1):
            bm.faces.new((back_grid[0][ci], front_grid[0][ci], front_grid[0][ci + 1], back_grid[0][ci + 1]))  # top
            bm.faces.new((front_grid[rows][ci], back_grid[rows][ci], back_grid[rows][ci + 1], front_grid[rows][ci + 1]))  # bot
        for r in range(rows):
            bm.faces.new((back_grid[r][0], back_grid[r + 1][0], front_grid[r + 1][0], front_grid[r][0]))  # left
            bm.faces.new((front_grid[r][c_n - 1], front_grid[r + 1][c_n - 1], back_grid[r + 1][c_n - 1], back_grid[r][c_n - 1]))  # right

    if not sleeve_mode:
        # Rectangular hanging linen sheet / towel with slight scalloped bottom wave
        build_grid(
            top_pts,
            lambda u, v: v * (bottom_drop + 0.022 * math.sin(u * math.pi * 2.5)),
            thickness,
        )
    else:
        # Medieval T-tunic silhouette: wide upper shoulders with short sleeves, narrower torso skirt!
        # Main torso panel (middle 60% of span, full height)
        mid_l = top_pts[0].lerp(top_pts[-1], 0.20)
        mid_r = top_pts[0].lerp(top_pts[-1], 0.80)
        torso_top = [mid_l.lerp(mid_r, i / 6.0) for i in range(7)]
        build_grid(
            torso_top,
            lambda u, v: v * (bottom_drop * (0.96 + 0.05 * math.cos((u - 0.5) * math.pi * 2.0))),
            thickness * 1.15,
        )
        # Left & right short tunic sleeves hanging from outer shoulders (shorter drop, angled slightly outward)
        for is_right in (False, True):
            if not is_right:
                s_a = top_pts[0]
                s_b = mid_l + Vector((0.02, 0.0, 0.0))
            else:
                s_a = mid_r - Vector((0.02, 0.0, 0.0))
                s_b = top_pts[-1]
            sleeve_top = [s_a.lerp(s_b, i / 3.0) for i in range(4)]
            build_grid(
                sleeve_top,
                lambda u, v: v * (bottom_drop * 0.42),
                thickness * 1.05,
            )


# ===========================================================================
# 1. PROP_STONE_WALL_HEDGE — Mossy Pyrenean Dry-Stone Wall & Picket Gate
#    (~2.8u long x 0.45u deep x 0.95u tall)
# ===========================================================================

def build_prop_stone_wall_hedge():
    clear_scene()
    rng = random.Random(301)
    objs = []

    mat_plinth = make_pbr_mat("Wall_Plinth", "#5a554c", roughness=0.90, mobile_mat_type=0)
    mat_stone_a = make_pbr_mat("Wall_StoneA", "#78736a", roughness=0.88, mobile_mat_type=0)
    mat_stone_b = make_pbr_mat("Wall_StoneB", "#8f887b", roughness=0.85, mobile_mat_type=0)
    mat_stone_dk = make_pbr_mat("Wall_StoneDk", "#5e5c57", roughness=0.89, mobile_mat_type=0)
    mat_coping = make_pbr_mat("Wall_Coping", "#9b9384", roughness=0.82, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Wall_GateOak", "#6b4b31", roughness=0.82, mobile_mat_type=0)
    mat_oak_dk = make_pbr_mat("Wall_GateOakDk", "#4c3523", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Wall_Iron", "#2b2d31", metallic=0.78, roughness=0.40, mobile_mat_type=1)
    mat_moss = make_pbr_mat("Wall_Moss", "#506436", roughness=0.90, mobile_mat_type=0)
    mat_ivy_lt = make_pbr_mat("Wall_IvyLt", "#3f6932", roughness=0.82, mobile_mat_type=0)
    mat_ivy_dk = make_pbr_mat("Wall_IvyDk", "#2d4c25", roughness=0.84, mobile_mat_type=0)
    mat_vine = make_pbr_mat("Wall_Vine", "#4f3e2b", roughness=0.88, mobile_mat_type=0)
    mat_bloom = make_pbr_mat("Wall_Lavender", "#8c6ca8", roughness=0.82, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_st_a = bmesh.new()
    bm_st_b = bmesh.new()
    bm_st_dk = bmesh.new()
    bm_cop = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_dk = bmesh.new()
    bm_iron = bmesh.new()
    bm_moss = bmesh.new()
    bm_ivy_lt = bmesh.new()
    bm_ivy_dk = bmesh.new()
    bm_vine = bmesh.new()
    bm_bloom = bmesh.new()

    z0 = 0.055
    # 1. Grounded chamfered earth/stone skirt plinth (2.86 x 0.56 x 0.055)
    bm_add_chamfer_box(bm_plinth, Vector((0.0, 0.0, z0 * 0.5)), (2.86, 0.56, z0), bevel=0.015)

    # Stepping stones leading through the right-hand picket gate (X ~ 0.84)
    for sx, sy, sw, sd in [(0.84, 0.0, 0.62, 0.44), (0.82, -0.22, 0.44, 0.16), (0.86, 0.22, 0.42, 0.16)]:
        bm_add_chamfer_box(bm_cop, Vector((sx, sy, z0 + 0.012)), (sw, sd, 0.028), rot_deg(0, 0, rng.uniform(-3, 3)), bevel=0.008)

    # 2. Dry-stone wall core (Left section: X = -1.32 .. +0.34, Y = -0.17 .. +0.17, Z = z0 .. 0.78)
    wall_x0, wall_x1 = -1.24, 0.32
    wall_h = 0.74
    bm_add_chamfer_box(
        bm_st_dk,
        Vector((0.5 * (wall_x0 + wall_x1), 0.0, z0 + wall_h * 0.5)),
        (wall_x1 - wall_x0, 0.34, wall_h),
        bevel=0.014,
    )

    # Stacked dry-stone courses protruding proudly on BOTH front (-Y) and back (+Y)
    courses = 6
    ch = wall_h / float(courses)
    stone_bms = [bm_st_a, bm_st_b, bm_st_dk]
    for ci in range(courses):
        cz = z0 + (ci + 0.5) * ch
        for side_y in (-1.0, 1.0):
            x_cur = wall_x0 + (0.04 if (ci % 2 == 0) else 0.14)
            while x_cur < wall_x1 - 0.08:
                sw = rng.uniform(0.18, 0.34)
                if x_cur + sw > wall_x1:
                    sw = max(0.10, wall_x1 - x_cur)
                sh = ch * rng.uniform(0.86, 0.98)
                sd = rng.uniform(0.085, 0.125)
                py = side_y * (0.168 + sd * 0.22)
                tbm = stone_bms[(ci + int(x_cur * 7) + (0 if side_y < 0 else 1)) % 3]
                bm_add_chamfer_box(
                    tbm,
                    Vector((x_cur + sw * 0.5, py, cz + rng.uniform(-0.006, 0.006))),
                    (sw * 0.94, sd, sh),
                    rot_deg(rng.uniform(-2.0, 2.0), rng.uniform(-2.5, 2.5), rng.uniform(-2.0, 2.0)),
                    bevel=0.015,
                )
                x_cur += sw + rng.uniform(0.005, 0.016)

    # Heavy overhanging dressed stone coping slabs along top of wall (Z = 0.79 .. 0.89)
    n_cop = 5
    cop_span = (wall_x1 - wall_x0) / float(n_cop)
    for i in range(n_cop):
        cx = wall_x0 + (i + 0.5) * cop_span
        bm_add_chamfer_box(
            bm_cop if (i % 2 == 0) else bm_st_b,
            Vector((cx, 0.0, z0 + wall_h + 0.045)),
            (cop_span * 0.96, 0.44, 0.095),
            rot_deg(rng.uniform(-1.0, 1.0), rng.uniform(-1.2, 1.2), 0.0),
            bevel=0.016,
        )

    # 3. Three square dressed stone gate/end piers: Left (-1.30), Gate-Left (+0.42), Gate-Right (+1.28)
    pier_xs = [-1.28, 0.42, 1.28]
    for pi, px in enumerate(pier_xs):
        pw = 0.26
        ph = 0.88 if pi == 0 else 0.90
        bm_add_chamfer_box(bm_st_a, Vector((px, 0.0, z0 + ph * 0.5)), (pw, 0.38, ph), bevel=0.016)
        # Alternating proud dressed pier quoins
        for q in range(5):
            qz = z0 + 0.10 + q * 0.165
            tbm = bm_st_b if (q % 2 == 0) else bm_st_dk
            bm_add_chamfer_box(tbm, Vector((px, 0.0, qz)), (pw + 0.036, 0.41, 0.11), bevel=0.014)
        # Overhanging dressed stone pier cap + low pyramid finial cap (Z up to ~1.00)
        bm_add_chamfer_box(bm_cop, Vector((px, 0.0, z0 + ph + 0.042)), (pw + 0.08, 0.46, 0.085), bevel=0.016)
        bm_add_prism_polygon(bm_cop, px, 0.0, z0 + ph + 0.082, z0 + ph + 0.145, 0.16, 0.04, sides=4, rot_offset=math.pi * 0.25)

    # 4. Charming arched wooden picket gate (X = +0.55 .. +1.15), swung slightly open (+12 deg toward +Y)
    hinge_pos = Vector((0.56, 0.0, z0 + 0.05))
    gate_rot = rot_deg(0.0, 0.0, 12.0)  # gently ajar!
    gate_w = 0.58

    def g_pt(lx, ly, lz):
        return hinge_pos + (gate_rot @ Vector((lx, ly, lz)))

    # 7 vertical arched wooden pickets following a graceful crown arch
    n_pick = 7
    for i in range(n_pick):
        u = (i + 0.5) / float(n_pick)  # 0..1 across gate width
        lx = u * gate_w
        arch_boost = 0.16 * math.sin(u * math.pi)
        pk_h = 0.64 + arch_boost
        tbm = bm_oak if (i % 2 == 0) else bm_oak_dk
        # Main vertical picket plank
        bm_add_chamfer_box(
            tbm,
            g_pt(lx, 0.0, pk_h * 0.5 + 0.02),
            (0.062, 0.028, pk_h),
            gate_rot,
            bevel=0.006,
        )
        # Pointed medieval gothic picket tip
        bm_add_chamfer_box(
            tbm,
            g_pt(lx, 0.0, pk_h + 0.035),
            (0.044, 0.026, 0.055),
            gate_rot @ rot_deg(0.0, 45.0, 0.0),
            bevel=0.004,
        )

    # Two horizontal cross-rails (front & back proud by 0.022) + rear diagonal Z-brace
    for rz in (0.18, 0.52):
        bm_add_chamfer_box(bm_oak_dk, g_pt(gate_w * 0.5, 0.024, rz), (gate_w * 0.98, 0.026, 0.062), gate_rot, bevel=0.005)
    bm_add_beam_between(bm_oak_dk, g_pt(0.05, 0.038, 0.18), g_pt(gate_w - 0.05, 0.038, 0.52), 0.022, 0.052, bevel=0.004)

    # Forged iron strap hinges anchored into left gate pier & iron ring latch on right
    for rz in (0.18, 0.52):
        # Pintle bracket in stone pier
        bm_add_chamfer_box(bm_iron, Vector((0.545, -0.02, hinge_pos.z + rz)), (0.06, 0.032, 0.036), bevel=0.003)
        # Strap on front of gate
        bm_add_chamfer_box(bm_iron, g_pt(0.16, -0.024, rz), (0.30, 0.014, 0.030), gate_rot, bevel=0.002)
        # Hinge pin cylinder
        bm_add_cyl_between(bm_iron, Vector((0.56, -0.015, hinge_pos.z + rz - 0.025)), Vector((0.56, -0.015, hinge_pos.z + rz + 0.025)), 0.012, 0.012, segs=8)
    # Iron latch bar & ring pull on right side of gate
    bm_add_chamfer_box(bm_iron, g_pt(gate_w - 0.05, -0.024, 0.44), (0.12, 0.018, 0.028), gate_rot, bevel=0.002)
    ring_pts = []
    rc = g_pt(gate_w - 0.08, -0.042, 0.40)
    for k in range(11):
        a = 2.0 * math.pi * k / 10.0
        ring_pts.append(rc + (gate_rot @ Vector((math.cos(a) * 0.036, 0.0, math.sin(a) * 0.036))))
    loft_tube(bm_iron, ring_pts, [0.008] * len(ring_pts), segs=6, cap_start=False, cap_end=False)

    # 5. Leafy green ivy vines, moss tufts & lavender flowers clinging organically to the stones!
    moss_spots = [
        (-1.12, -0.18, 0.89, 0.18, 0.11, 0.055),
        (-0.62, 0.14, 0.89, 0.22, 0.13, 0.060),
        (-0.08, -0.12, 0.89, 0.19, 0.12, 0.052),
        (0.42, -0.16, 0.96, 0.11, 0.09, 0.042),
        (-1.28, 0.16, 0.94, 0.12, 0.10, 0.045),
        (-0.88, -0.24, z0 + 0.04, 0.22, 0.10, 0.075),
        (-0.24, -0.24, z0 + 0.04, 0.20, 0.09, 0.065),
        (0.18, 0.23, z0 + 0.04, 0.22, 0.10, 0.070),
        (1.28, -0.22, z0 + 0.04, 0.16, 0.10, 0.068),
    ]
    for mi, (mx, my, mz, rx, ry, rz) in enumerate(moss_spots):
        bm_add_icosphere(bm_moss, Vector((mx, my, mz)), 1.0, (rx, ry, rz), rot_deg(0, 0, rng.uniform(0, 180)), subdivs=2, jitter=0.16, seed=40 + mi)

    # Climbing ivy vines & dense leaf clusters on front (-Y) and back (+Y) of dry-stone wall
    vine_paths = [
        # Front-left climbing vine draping over coping
        [Vector((-1.02, -0.235, z0 + 0.02)), Vector((-0.96, -0.245, 0.30)), Vector((-0.82, -0.248, 0.56)), Vector((-0.66, -0.235, 0.82)), Vector((-0.56, -0.14, 0.91)), Vector((-0.48, 0.06, 0.90))],
        # Front-center vine reaching toward gate pier
        [Vector((-0.26, -0.238, z0 + 0.02)), Vector((-0.14, -0.246, 0.28)), Vector((0.02, -0.246, 0.52)), Vector((0.18, -0.240, 0.74)), Vector((0.30, -0.225, 0.88))],
        # Back-side climbing ivy vine
        [Vector((-0.72, 0.238, z0 + 0.02)), Vector((-0.60, 0.246, 0.34)), Vector((-0.44, 0.248, 0.62)), Vector((-0.30, 0.235, 0.84)), Vector((-0.18, 0.14, 0.91))],
        # Right pier creeping ivy
        [Vector((1.34, -0.215, z0 + 0.02)), Vector((1.38, -0.215, 0.34)), Vector((1.34, -0.215, 0.64)), Vector((1.28, -0.18, 0.90))],
    ]
    for vi, pts in enumerate(vine_paths):
        rads = [0.018 - 0.008 * (k / max(1, len(pts) - 1)) for k in range(len(pts))]
        loft_tube(bm_vine, pts, rads, segs=6)
        # Cluster crisp leaves along each vine segment
        for k in range(len(pts) - 1):
            for t in (0.15, 0.45, 0.75, 0.98):
                lp = pts[k].lerp(pts[k + 1], t)
                for sub in range(2):
                    off = Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.025, 0.025), rng.uniform(-0.05, 0.06)))
                    tbm = bm_ivy_lt if ((k + sub + vi) % 2 == 0) else bm_ivy_dk
                    bm_add_icosphere(
                        tbm,
                        lp + off,
                        rng.uniform(0.048, 0.078),
                        (1.25, 0.55, 0.95),
                        rot_deg(rng.uniform(-35, 35), rng.uniform(-35, 35), rng.uniform(0, 180)),
                        subdivs=1,
                        jitter=0.18,
                        seed=100 + vi * 31 + k * 7 + sub,
                    )

    # Cozy wildflower/lavender tufts near the piers & gate base
    for fx, fy in [(-1.08, -0.23), (0.28, -0.23), (1.36, -0.22)]:
        bm_add_grass_tuft(bm_ivy_lt, Vector((fx, fy, z0)), count=6, height=0.16, spread=0.09, seed=int((fx + 5) * 19))
        for b in range(3):
            bm_add_icosphere(
                bm_bloom,
                Vector((fx + rng.uniform(-0.06, 0.06), fy + rng.uniform(-0.04, 0.04), z0 + rng.uniform(0.12, 0.19))),
                0.026,
                (0.9, 0.9, 1.35),
                subdivs=1,
                jitter=0.12,
                seed=200 + b,
            )

    parts = [
        ("Wall_Plinth", bm_plinth, mat_plinth, False),
        ("Wall_StoneA", bm_st_a, mat_stone_a, False),
        ("Wall_StoneB", bm_st_b, mat_stone_b, False),
        ("Wall_StoneDk", bm_st_dk, mat_stone_dk, False),
        ("Wall_Coping", bm_cop, mat_coping, False),
        ("Wall_GateOak", bm_oak, mat_oak, False),
        ("Wall_GateOakDk", bm_oak_dk, mat_oak_dk, False),
        ("Wall_Iron", bm_iron, mat_iron, True),
        ("Wall_Moss", bm_moss, mat_moss, False),
        ("Wall_IvyLt", bm_ivy_lt, mat_ivy_lt, False),
        ("Wall_IvyDk", bm_ivy_dk, mat_ivy_dk, False),
        ("Wall_Vine", bm_vine, mat_vine, True),
        ("Wall_Bloom", bm_bloom, mat_bloom, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_stone_wall_hedge", objs, mobile_target_tris=4500)


# ===========================================================================
# 2. PROP_TIMBER_FENCE_PEN — Rustic Split-Rail Oak Pasture Fence, Pitchfork & Straw
#    (~2.8u long x 0.5u deep x 0.9u tall)
# ===========================================================================

def build_prop_timber_fence_pen():
    clear_scene()
    rng = random.Random(302)
    objs = []

    mat_plinth = make_pbr_mat("Fen_Earth", "#594c3a", roughness=0.92, mobile_mat_type=0)
    mat_turf = make_pbr_mat("Fen_Turf", "#4e5f34", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Fen_Stone", "#767168", roughness=0.88, mobile_mat_type=0)
    mat_post = make_pbr_mat("Fen_PostOak", "#4e3926", roughness=0.86, mobile_mat_type=0)
    mat_rail = make_pbr_mat("Fen_RailOak", "#6b5035", roughness=0.84, mobile_mat_type=0)
    mat_ash = make_pbr_mat("Fen_AshHandle", "#96744c", roughness=0.78, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Fen_Rope", "#9c855a", roughness=0.88, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Fen_Iron", "#2e3136", metallic=0.78, roughness=0.40, mobile_mat_type=1)
    mat_straw_a = make_pbr_mat("Fen_StrawA", "#c8a454", roughness=0.88, mobile_mat_type=0)
    mat_straw_b = make_pbr_mat("Fen_StrawB", "#a88338", roughness=0.90, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_turf = bmesh.new()
    bm_stone = bmesh.new()
    bm_post = bmesh.new()
    bm_rail = bmesh.new()
    bm_ash = bmesh.new()
    bm_rope = bmesh.new()
    bm_iron = bmesh.new()
    bm_straw_a = bmesh.new()
    bm_straw_b = bmesh.new()

    z0 = 0.052
    # 1. Grounded chamfered pasture-earth plinth (2.86 x 0.60 x 0.052)
    bm_add_chamfer_box(bm_plinth, Vector((0.0, 0.0, z0 * 0.5)), (2.86, 0.60, z0), bevel=0.016)
    # Soft turf patches & small fieldstones along the base
    for tx, ty, sx, sy in [(-1.05, 0.10, 0.42, 0.22), (-0.18, -0.10, 0.48, 0.20), (0.95, 0.08, 0.44, 0.22)]:
        bm_add_icosphere(bm_turf, Vector((tx, ty, z0)), 1.0, (sx, sy, 0.032), subdivs=1, jitter=0.14, seed=int((tx + 3) * 17))
    for rx, ry, rsz in [(-1.26, -0.15, 0.075), (-0.42, 0.16, 0.082), (0.38, -0.18, 0.068), (1.24, 0.14, 0.078)]:
        bm_add_icosphere(bm_stone, Vector((rx, ry, z0 + rsz * 0.32)), rsz, (1.25, 0.95, 0.62), rot_deg(0, 0, rng.uniform(0, 180)), subdivs=1, jitter=0.18, seed=int((rx + 4) * 23))

    # 2. Four gnarled split-oak fence posts (organic slight bow, bark knots & tapered hewn tops)
    post_specs = [
        (-1.24, 0.02, 0.88, -0.04, 0.02),
        (-0.41, -0.02, 0.92, 0.02, -0.03),
        (0.41, 0.02, 0.90, -0.03, 0.02),
        (1.24, -0.01, 0.86, 0.04, -0.02),
    ]
    post_anchors = []  # store (mid_low, mid_high) for each post
    for pi, (px, py, ph, lean_x, lean_y) in enumerate(post_specs):
        pts = [
            Vector((px, py, z0 - 0.01)),
            Vector((px + lean_x * 0.35 + rng.uniform(-0.015, 0.015), py + lean_y * 0.35, z0 + ph * 0.32)),
            Vector((px + lean_x * 0.72 + rng.uniform(-0.015, 0.015), py + lean_y * 0.72, z0 + ph * 0.66)),
            Vector((px + lean_x, py + lean_y, z0 + ph)),
        ]
        rads = [0.076, 0.064, 0.060, 0.052]
        loft_tube(bm_post, pts, rads, segs=8, aspect_x=1.08, aspect_y=0.92)
        # Small gnarled branch stub on two posts
        if pi in (0, 2):
            sp = pts[2]
            dir_s = Vector((0.08 if pi == 0 else -0.07, -0.06, 0.08))
            bm_add_cyl_between(bm_post, sp, sp + dir_s, 0.030, 0.016, segs=6)
        post_anchors.append((pts[1], pts[2]))

    # 3. Split-rail oak horizontal crossbars (2 tiers across 3 bays + rustic diagonal brace in center bay)
    for bi in range(3):
        p0_lo, p0_hi = post_anchors[bi]
        p1_lo, p1_hi = post_anchors[bi + 1]
        for tier, (pa, pb) in enumerate([(p0_lo, p1_lo), (p0_hi, p1_hi)]):
            y_off = -0.062 if ((bi + tier) % 2 == 0) else 0.062
            # Extend rails slightly past posts for authentic split-rail overlap!
            dir_v = (pb - pa).normalized()
            r_start = pa - dir_v * 0.09 + Vector((0, y_off, rng.uniform(-0.015, 0.015)))
            r_end = pb + dir_v * 0.09 + Vector((0, y_off, rng.uniform(-0.015, 0.015)))
            r_mid = (r_start + r_end) * 0.5 + Vector((0, rng.uniform(-0.01, 0.01), rng.uniform(-0.018, 0.012)))
            loft_tube(bm_rail, [r_start, r_mid, r_end], [0.038, 0.044, 0.036], segs=6, aspect_x=0.72, aspect_y=1.18)

            # Hemp rope lashing wrapping post + rail at both ends
            for l_pt in (pa, pb):
                rope_ring = []
                for k in range(11):
                    a = 2.0 * math.pi * k / 10.0
                    rope_ring.append(l_pt + Vector((math.cos(a) * 0.075, math.sin(a) * 0.098 + y_off * 0.45, math.sin(a * 2.0) * 0.014)))
                loft_tube(bm_rope, rope_ring, [0.012] * len(rope_ring), segs=5, cap_start=False, cap_end=False)

    # Rustic diagonal brace rail across center bay (front side)
    bm_add_beam_between(
        bm_rail,
        post_anchors[1][0] + Vector((0.02, -0.068, -0.05)),
        post_anchors[2][1] + Vector((-0.02, -0.068, 0.02)),
        0.042,
        0.054,
        bevel=0.008,
    )

    # 4. Leaning medieval wooden pitchfork resting against the fence on the front (-Y) right-center!
    # Handle base sits firmly on plinth in the straw pile; 3 curved iron tines rise cleanly above top rail
    pf_bot = Vector((0.68, -0.22, z0 + 0.01))
    pf_rest = Vector((0.46, -0.08, 0.72))  # leans against top rail near right-center post
    pf_dir = (pf_rest - pf_bot).normalized()
    pf_top = pf_bot + pf_dir * 0.94  # socket end at Z ~ 0.96
    pf_mid = (pf_bot + pf_top) * 0.5 + Vector((0.012, -0.008, 0.0))
    loft_tube(bm_ash, [pf_bot, pf_mid, pf_top], [0.020, 0.022, 0.024], segs=8)

    # Iron socket ferrule + forged crossbar + 3 graceful curved iron tines crowning the pitchfork
    side_v = pf_dir.cross(Vector((0, 1, 0))).normalized()
    fwd_v = side_v.cross(pf_dir).normalized()  # curves tines gently forward toward -Y
    ferrule_top = pf_top + pf_dir * 0.09
    bm_add_cyl_between(bm_iron, pf_top - pf_dir * 0.03, ferrule_top, 0.028, 0.022, segs=8)
    # Crossbar shoulder
    bm_add_cyl_between(bm_iron, ferrule_top - side_v * 0.13, ferrule_top + side_v * 0.13, 0.013, 0.013, segs=6)
    for ts in (-1.0, 0.0, 1.0):
        t0 = ferrule_top + side_v * (ts * 0.125)
        t1 = t0 + pf_dir * 0.12 + fwd_v * 0.022
        t2 = t0 + pf_dir * 0.26 + fwd_v * 0.068
        t3 = t0 + pf_dir * 0.35 + fwd_v * 0.115
        loft_tube(bm_iron, [t0, t1, t2, t3], [0.011, 0.0095, 0.007, 0.002], segs=6)

    # 5. Rich shaggy tufts of golden straw & rustic hay piles along the fence base!
    straw_piles = [
        (0.66, -0.18, 0.25, 0.16, 0.072),   # layered straw heap around pitchfork foot
        (0.24, -0.14, 0.22, 0.14, 0.058),
        (-0.56, -0.15, 0.26, 0.15, 0.068),
        (-1.12, 0.12, 0.20, 0.13, 0.055),
        (1.06, -0.12, 0.20, 0.13, 0.055),
    ]
    for si, (sx, sy, rx, ry, rz) in enumerate(straw_piles):
        # Flatter organic overlapping straw-bed clumps instead of round blobs
        for sub in range(3):
            ox = sx + rng.uniform(-rx * 0.35, rx * 0.35)
            oy = sy + rng.uniform(-ry * 0.28, ry * 0.28)
            tbm = bm_straw_a if ((si + sub) % 2 == 0) else bm_straw_b
            bm_add_icosphere(tbm, Vector((ox, oy, z0 + rz * 0.28)), 1.0, (rx * 0.58, ry * 0.58, rz * 0.72), rot_deg(0, 0, rng.uniform(0, 180)), subdivs=1, jitter=0.28, seed=310 + si * 7 + sub)
        # Dense shaggy fan of layered golden straw stalks & upright hay tufts!
        bm_add_grass_tuft(bm_straw_a if (si % 2 == 0) else bm_straw_b, Vector((sx, sy, z0 + 0.01)), count=9, height=0.14 + rz * 0.6, spread=0.14, seed=340 + si)
        for st in range(18):
            ang = rng.uniform(0, 2.0 * math.pi)
            d0 = rng.uniform(0.0, rx * 0.45)
            slen = rng.uniform(0.16, 0.34)
            p_a = Vector((sx + math.cos(ang) * d0, sy + math.sin(ang) * d0, z0 + rng.uniform(0.012, rz * 0.85)))
            p_b = p_a + Vector((math.cos(ang + rng.uniform(-0.4, 0.4)) * slen, math.sin(ang + rng.uniform(-0.4, 0.4)) * slen, rng.uniform(-0.025, 0.065)))
            p_b.z = max(z0 + 0.006, p_b.z)
            s_bm = bm_straw_a if (st % 2 == 0) else bm_straw_b
            bm_add_cyl_between(s_bm, p_a, p_b, 0.0085, 0.0035, segs=5)

    # Small pasture grass tufts tucked near the post bases
    for gx, gy in [(-1.32, -0.16), (-0.42, -0.16), (-0.02, 0.15), (0.86, 0.16), (1.30, -0.14)]:
        bm_add_grass_tuft(bm_turf, Vector((gx, gy, z0)), count=7, height=0.17, spread=0.10, seed=int((gx + 5) * 29))

    parts = [
        ("Fen_Plinth", bm_plinth, mat_plinth, False),
        ("Fen_Turf", bm_turf, mat_turf, False),
        ("Fen_Stone", bm_stone, mat_stone, False),
        ("Fen_Posts", bm_post, mat_post, False),
        ("Fen_Rails", bm_rail, mat_rail, False),
        ("Fen_Ash", bm_ash, mat_ash, True),
        ("Fen_Rope", bm_rope, mat_rope, True),
        ("Fen_Iron", bm_iron, mat_iron, True),
        ("Fen_StrawA", bm_straw_a, mat_straw_a, False),
        ("Fen_StrawB", bm_straw_b, mat_straw_b, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_timber_fence_pen", objs, mobile_target_tris=4500)


# ===========================================================================
# 3. PROP_STREET_LANTERN_BENCH — Street Lantern, Carved Oak Bench & Flower Barrel
#    (~1.8u wide x 1.2u deep x 2.3u tall)
# ===========================================================================

def build_prop_street_lantern_bench():
    clear_scene()
    rng = random.Random(303)
    objs = []

    mat_plinth = make_pbr_mat("St_Plinth", "#5c5953", roughness=0.88, mobile_mat_type=0)
    mat_cob_a = make_pbr_mat("St_CobA", "#777269", roughness=0.86, mobile_mat_type=0)
    mat_cob_b = make_pbr_mat("St_CobB", "#8a8377", roughness=0.84, mobile_mat_type=0)
    mat_pedestal = make_pbr_mat("St_Pedestal", "#968e80", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("St_Iron", "#24262b", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_glow = make_pbr_mat("St_LanternGlow", "#ffaa36", roughness=0.25, emission_hex="#ff9a24", emission_strength=3.0, mobile_mat_type=3)
    mat_oak = make_pbr_mat("St_BenchOak", "#5e4129", roughness=0.80, mobile_mat_type=0)
    mat_oak_dk = make_pbr_mat("St_BenchOakDk", "#442e1d", roughness=0.82, mobile_mat_type=0)
    mat_barrel = make_pbr_mat("St_BarrelOak", "#6c4b2e", roughness=0.82, mobile_mat_type=0)
    mat_terra = make_pbr_mat("St_Terracotta", "#b85c38", roughness=0.82, mobile_mat_type=0)
    mat_soil = make_pbr_mat("St_Soil", "#3d3024", roughness=0.92, mobile_mat_type=0)
    mat_leaf_a = make_pbr_mat("St_LeafA", "#3f6a33", roughness=0.82, mobile_mat_type=0)
    mat_leaf_b = make_pbr_mat("St_LeafB", "#557d3b", roughness=0.84, mobile_mat_type=0)
    mat_fl_red = make_pbr_mat("St_FlowerRed", "#c93f32", roughness=0.78, mobile_mat_type=0)
    mat_fl_gold = make_pbr_mat("St_FlowerGold", "#e0a932", roughness=0.78, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_cob_a = bmesh.new()
    bm_cob_b = bmesh.new()
    bm_ped = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_dk = bmesh.new()
    bm_barrel = bmesh.new()
    bm_terra = bmesh.new()
    bm_soil = bmesh.new()
    bm_leaf_a = bmesh.new()
    bm_leaf_b = bmesh.new()
    bm_fl_red = bmesh.new()
    bm_fl_gold = bmesh.new()

    z0 = 0.068
    # 1. Grounded chamfered Valfoix cobblestone street curb plinth (1.84 x 1.22 x 0.068)
    bm_add_cobble_plinth(bm_plinth, bm_cob_a, bm_cob_b, 1.84, 1.22, height=z0, nx=6, ny=4, seed=33)
    # Beveled front stone street curb border along -Y
    bm_add_chamfer_box(bm_ped, Vector((0.0, -0.57, z0 * 0.55)), (1.82, 0.11, z0 + 0.015), bevel=0.014)

    # 2. Tall wrought-iron street lantern post on left-rear (X = -0.64, Y = +0.22, H ~ 2.28)
    lx, ly = -0.64, 0.22
    # Stepped carved-limestone octagonal pedestal anchoring post
    bm_add_prism_polygon(bm_ped, lx, ly, z0, z0 + 0.10, 0.20, 0.19, sides=8, rot_offset=math.pi / 8)
    bm_add_prism_polygon(bm_ped, lx, ly, z0 + 0.10, z0 + 0.34, 0.155, 0.135, sides=8, rot_offset=math.pi / 8)
    bm_add_prism_polygon(bm_ped, lx, ly, z0 + 0.34, z0 + 0.40, 0.165, 0.145, sides=8, rot_offset=math.pi / 8)

    # Wrought-iron post shaft with forged base collar, mid rings & finial spire
    bm_add_cyl_between(bm_iron, Vector((lx, ly, z0 + 0.39)), Vector((lx, ly, z0 + 0.54)), 0.078, 0.048, segs=10)
    bm_add_cyl_between(bm_iron, Vector((lx, ly, z0 + 0.54)), Vector((lx, ly, 2.12)), 0.044, 0.032, segs=10)
    # Decorative forged iron rings along shaft
    for rz, rr in [(0.92, 0.056), (1.52, 0.050), (2.06, 0.054)]:
        bm_add_cyl_between(bm_iron, Vector((lx, ly, rz - 0.022)), Vector((lx, ly, rz + 0.022)), rr, rr, segs=10)
    # Spire finial top (reaches Z = 2.29)
    bm_add_icosphere(bm_iron, Vector((lx, ly, 2.15)), 0.048, (1.0, 1.0, 1.1), subdivs=1)
    bm_add_cyl_between(bm_iron, Vector((lx, ly, 2.18)), Vector((lx, ly, 2.29)), 0.024, 0.004, segs=8)

    # Graceful S-curved wrought-iron lantern bracket arm extending toward front-right (+X, -Y)
    arm_dir = Vector((0.86, -0.51, 0.0)).normalized()
    arm_pts = [
        Vector((lx, ly, 1.98)),
        Vector((lx, ly, 2.02)) + arm_dir * 0.14,
        Vector((lx, ly, 2.08)) + arm_dir * 0.28,
        Vector((lx, ly, 2.06)) + arm_dir * 0.42,
        Vector((lx, ly, 1.98)) + arm_dir * 0.48,
    ]
    loft_tube(bm_iron, arm_pts, [0.020, 0.018, 0.016, 0.015, 0.013], segs=7)

    # Decorative C-scroll brace underneath the arm
    scroll_pts = [
        Vector((lx, ly, 1.62)),
        Vector((lx, ly, 1.72)) + arm_dir * 0.12,
        Vector((lx, ly, 1.88)) + arm_dir * 0.22,
        Vector((lx, ly, 2.04)) + arm_dir * 0.26,
    ]
    loft_tube(bm_iron, scroll_pts, [0.015, 0.013, 0.012, 0.012], segs=6)
    # Small inner curl scroll accent
    curl_c = Vector((lx, ly, 1.84)) + arm_dir * 0.12
    curl_pts = [curl_c + arm_dir * (math.cos(a) * 0.065) + Vector((0, 0, math.sin(a) * 0.065)) for a in [math.radians(d) for d in range(0, 290, 36)]]
    loft_tube(bm_iron, curl_pts, [0.010] * len(curl_pts), segs=5)

    # Hanging hexagonal medieval wrought-iron lantern with glowing warm amber glass!
    hook_pt = arm_pts[-1]
    bm_add_cyl_between(bm_iron, hook_pt, hook_pt - Vector((0, 0, 0.08)), 0.011, 0.011, segs=6)
    lan_c = hook_pt - Vector((0, 0, 0.26))
    lan_top_z = lan_c.z + 0.14
    lan_bot_z = lan_c.z - 0.14
    # Flared hexagonal lantern roof & chimney cap
    bm_add_prism_polygon(bm_iron, lan_c.x, lan_c.y, lan_top_z - 0.01, lan_top_z + 0.095, 0.155, 0.036, sides=6)
    bm_add_prism_polygon(bm_iron, lan_c.x, lan_c.y, lan_top_z + 0.095, lan_top_z + 0.14, 0.044, 0.022, sides=6)
    # Bottom hexagonal drip base & drop finial
    bm_add_prism_polygon(bm_iron, lan_c.x, lan_c.y, lan_bot_z - 0.035, lan_bot_z + 0.012, 0.088, 0.118, sides=6)
    bm_add_cyl_between(bm_iron, Vector((lan_c.x, lan_c.y, lan_bot_z - 0.035)), Vector((lan_c.x, lan_c.y, lan_bot_z - 0.095)), 0.024, 0.005, segs=6)
    # 6 wrought-iron corner cage ribs proud of glowing glass
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        p_b = Vector((lan_c.x + math.cos(a) * 0.108, lan_c.y + math.sin(a) * 0.108, lan_bot_z))
        p_t = Vector((lan_c.x + math.cos(a) * 0.132, lan_c.y + math.sin(a) * 0.132, lan_top_z))
        bm_add_cyl_between(bm_iron, p_b, p_t, 0.011, 0.011, segs=6)
    # Glowing amber glass hexagonal core cleanly inside the iron cage (radius 0.088..0.108, zero Z-fighting!)
    bm_add_prism_polygon(bm_glow, lan_c.x, lan_c.y, lan_bot_z + 0.012, lan_top_z - 0.008, 0.086, 0.106, sides=6)

    # 3. Heavy carved oak medieval town bench facing -Y (center-left to center-right: X = -0.36 .. +0.58)
    bx, by = 0.08, 0.06
    bw = 0.94
    seat_z = z0 + 0.39
    # Two sculpted thick oak end stanchions with stepped feet & curved armrests
    for sx in (-1.0, 1.0):
        px = bx + sx * (bw * 0.44)
        # Foot plinth pad
        bm_add_chamfer_box(bm_oak_dk, Vector((px, by, z0 + 0.045)), (0.095, 0.46, 0.085), bevel=0.012)
        # Sculpted leg body
        bm_add_chamfer_box(bm_oak_dk, Vector((px, by, z0 + 0.23)), (0.075, 0.38, 0.33), bevel=0.012)
        # Backrest upright post rising behind seat with carved ball finial
        bm_add_chamfer_box(bm_oak_dk, Vector((px, by + 0.19, z0 + 0.56)), (0.076, 0.078, 0.62), bevel=0.010)
        bm_add_icosphere(bm_oak, Vector((px, by + 0.19, z0 + 0.90)), 0.044, (1.0, 1.0, 1.15), subdivs=1)
        # Carved scroll armrest
        bm_add_chamfer_box(bm_oak, Vector((px, by - 0.02, seat_z + 0.19)), (0.086, 0.44, 0.052), bevel=0.012)
        bm_add_chamfer_box(bm_oak_dk, Vector((px, by - 0.18, seat_z + 0.09)), (0.062, 0.068, 0.18), bevel=0.008)

    # Three distinct beveled oak seat planks with crisp gaps
    for pi, py_off in enumerate([-0.145, 0.0, 0.145]):
        bm_add_chamfer_box(bm_oak, Vector((bx, by + py_off, seat_z)), (bw + 0.06, 0.125, 0.048), bevel=0.009)
    # Under-seat stretcher beam & forged iron straps
    bm_add_chamfer_box(bm_oak_dk, Vector((bx, by, z0 + 0.18)), (bw * 0.88, 0.065, 0.075), bevel=0.008)
    for sx in (-1.0, 1.0):
        bm_add_beam_between(bm_oak_dk, Vector((bx + sx * bw * 0.40, by, z0 + 0.19)), Vector((bx + sx * bw * 0.22, by, seat_z - 0.02)), 0.045, 0.052, bevel=0.006)
        # Iron reinforcement bracket on front leg corners
        bm_add_chamfer_box(bm_iron, Vector((bx + sx * bw * 0.44, by - 0.195, seat_z - 0.02)), (0.084, 0.016, 0.036), bevel=0.003)

    # Carved backrest horizontal rails & central decorative shield panel
    bm_add_chamfer_box(bm_oak, Vector((bx, by + 0.175, seat_z + 0.21)), (bw * 0.92, 0.042, 0.115), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((bx, by + 0.175, seat_z + 0.37)), (bw * 0.94, 0.046, 0.125), bevel=0.010)
    # Vertical balusters & carved central crest panel
    for vx in (-0.24, 0.24):
        bm_add_chamfer_box(bm_oak_dk, Vector((bx + vx, by + 0.175, seat_z + 0.24)), (0.052, 0.036, 0.36), bevel=0.007)
    bm_add_chamfer_box(bm_oak_dk, Vector((bx, by + 0.165, seat_z + 0.30)), (0.17, 0.042, 0.25), bevel=0.012)
    bm_add_chamfer_box(bm_iron, Vector((bx, by + 0.140, seat_z + 0.30)), (0.06, 0.016, 0.08), rot_deg(0, 45, 0), bevel=0.004)

    # 4. Banded oak barrel on right-front (X = +0.67, Y = -0.18) topped with terracotta flowerpots!
    bar_x, bar_y = 0.67, -0.18
    bar_h = 0.60
    bm_add_barrel_oriented(bm_barrel, bm_iron, Vector((bar_x, bar_y, z0 + bar_h * 0.5)), radius=0.205, height=bar_h, segs=14, hoops=3)

    # Two terracotta flowerpots sitting solidly on top of barrel lid (Z = z0 + bar_h - 0.038)
    lid_z = z0 + bar_h - 0.038
    bm_add_terracotta_pot(bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_fl_red, Vector((bar_x - 0.055, bar_y + 0.03, lid_z)), radius=0.095, height=0.145, seed=71)
    bm_add_terracotta_pot(bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_fl_gold, Vector((bar_x + 0.078, bar_y - 0.045, lid_z)), radius=0.072, height=0.115, seed=77)
    # Bonus charming small flowerpot resting on the cobblestones beside the barrel foot
    bm_add_terracotta_pot(bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_fl_red, Vector((bar_x - 0.17, bar_y - 0.22, z0 + 0.01)), radius=0.078, height=0.118, seed=83)

    parts = [
        ("St_Plinth", bm_plinth, mat_plinth, False),
        ("St_CobA", bm_cob_a, mat_cob_a, False),
        ("St_CobB", bm_cob_b, mat_cob_b, False),
        ("St_Pedestal", bm_ped, mat_pedestal, False),
        ("St_Iron", bm_iron, mat_iron, True),
        ("St_LanternGlow", bm_glow, mat_glow, False),
        ("St_BenchOak", bm_oak, mat_oak, False),
        ("St_BenchOakDk", bm_oak_dk, mat_oak_dk, False),
        ("St_Barrel", bm_barrel, mat_barrel, True),
        ("St_Terracotta", bm_terra, mat_terra, True),
        ("St_Soil", bm_soil, mat_soil, False),
        ("St_LeafA", bm_leaf_a, mat_leaf_a, False),
        ("St_LeafB", bm_leaf_b, mat_leaf_b, False),
        ("St_FlowerRed", bm_fl_red, mat_fl_red, False),
        ("St_FlowerGold", bm_fl_gold, mat_fl_gold, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_street_lantern_bench", objs, mobile_target_tris=4500)


# ===========================================================================
# 4. PROP_CRATES_BARRELS_CLUSTER — Merchant Cargo Cluster
#    (~1.8u x 1.5u x 1.25u: 3 casks [1 on chock], 2 crates, 3 grain sacks & rope)
# ===========================================================================

def build_prop_crates_barrels_cluster():
    clear_scene()
    rng = random.Random(304)
    objs = []

    mat_plinth = make_pbr_mat("Car_Plinth", "#5a564f", roughness=0.88, mobile_mat_type=0)
    mat_cob_a = make_pbr_mat("Car_CobA", "#746f66", roughness=0.86, mobile_mat_type=0)
    mat_cob_b = make_pbr_mat("Car_CobB", "#857e73", roughness=0.84, mobile_mat_type=0)
    mat_cask_a = make_pbr_mat("Car_CaskOak", "#6b472b", roughness=0.80, mobile_mat_type=0)
    mat_cask_b = make_pbr_mat("Car_CaskDk", "#513521", roughness=0.82, mobile_mat_type=0)
    mat_crate_p = make_pbr_mat("Car_CratePlank", "#8c6840", roughness=0.84, mobile_mat_type=0)
    mat_crate_f = make_pbr_mat("Car_CrateFrame", "#694c2d", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Car_Iron", "#2b2e33", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_brass = make_pbr_mat("Car_Brass", "#b58d3e", metallic=0.80, roughness=0.34, mobile_mat_type=1)
    mat_sack = make_pbr_mat("Car_Burlap", "#cfc09e", roughness=0.90, mobile_mat_type=0)
    mat_sack_b = make_pbr_mat("Car_BurlapB", "#bfa982", roughness=0.90, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Car_Rope", "#a68a58", roughness=0.88, mobile_mat_type=0)
    mat_grain = make_pbr_mat("Car_Wheat", "#d4aa48", roughness=0.86, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_cob_a = bmesh.new()
    bm_cob_b = bmesh.new()
    bm_cask_a = bmesh.new()
    bm_cask_b = bmesh.new()
    bm_crate_p = bmesh.new()
    bm_crate_f = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_sack = bmesh.new()
    bm_sack_b = bmesh.new()
    bm_rope = bmesh.new()
    bm_grain = bmesh.new()

    z0 = 0.058
    # 1. Grounded chamfered market cobble pad (1.82 x 1.50 x 0.058)
    bm_add_cobble_plinth(bm_plinth, bm_cob_a, bm_cob_b, 1.82, 1.50, height=z0, nx=6, ny=5, seed=44)

    # Helper to sculpt a detailed nailed wooden shipping crate with recessed panels, battens & iron nails
    def add_shipping_crate(center, size, yaw_deg=0.0):
        c = Vector(center)
        sx, sy, sz = size
        rm = rot_deg(0.0, 0.0, yaw_deg)
        # Inner solid plank core
        bm_add_chamfer_box(bm_crate_p, c, (sx - 0.036, sy - 0.036, sz - 0.036), rm, bevel=0.008)
        # Proud outer corner frame stiles & rails (+0.022 proud)
        bw = 0.055
        bt = 0.030
        # 4 vertical corner posts
        for ix in (-1.0, 1.0):
            for iy in (-1.0, 1.0):
                p = c + (rm @ Vector((ix * (sx * 0.5 - bw * 0.45), iy * (sy * 0.5 - bw * 0.45), 0.0)))
                bm_add_chamfer_box(bm_crate_f, p, (bw, bw, sz), rm, bevel=0.006)
        # Top & bottom perimeter frame rails + iron corner straps
        for iz in (-1.0, 1.0):
            zf = iz * (sz * 0.5 - bw * 0.45)
            for iy in (-1.0, 1.0):
                bm_add_chamfer_box(bm_crate_f, c + (rm @ Vector((0.0, iy * (sy * 0.5 - bt * 0.45), zf))), (sx, bt, bw), rm, bevel=0.005)
            for ix in (-1.0, 1.0):
                bm_add_chamfer_box(bm_crate_f, c + (rm @ Vector((ix * (sx * 0.5 - bt * 0.45), 0.0, zf))), (bt, sy, bw), rm, bevel=0.005)
            # Corner iron brackets
            for ix in (-1.0, 1.0):
                for iy in (-1.0, 1.0):
                    bp = c + (rm @ Vector((ix * (sx * 0.5 - 0.022), iy * (sy * 0.5 - 0.022), zf)))
                    bm_add_chamfer_box(bm_iron, bp, (0.068, 0.068, 0.034), rm, bevel=0.003)
        # Diagonal cross-braces on all 4 vertical faces + center plank seam strips
        for iy in (-1.0, 1.0):
            p_a = c + (rm @ Vector((-sx * 0.40, iy * (sy * 0.5 - 0.006), -sz * 0.40)))
            p_b = c + (rm @ Vector((+sx * 0.40, iy * (sy * 0.5 - 0.006), +sz * 0.40)))
            bm_add_beam_between(bm_crate_f, p_a, p_b, 0.024, 0.048, bevel=0.004)
        for ix in (-1.0, 1.0):
            p_a = c + (rm @ Vector((ix * (sx * 0.5 - 0.006), -sy * 0.40, -sz * 0.40)))
            p_b = c + (rm @ Vector((ix * (sx * 0.5 - 0.006), +sy * 0.40, +sz * 0.40)))
            bm_add_beam_between(bm_crate_f, p_a, p_b, 0.024, 0.048, bevel=0.004)
        # Top lid planks proud slightly
        for k in (-1, 0, 1):
            bm_add_chamfer_box(bm_crate_p, c + (rm @ Vector((0.0, k * (sy * 0.28), sz * 0.5 - 0.008))), (sx * 0.88, sy * 0.25, 0.026), rm, bevel=0.004)

    # 2. Three banded oak wine casks:
    # Cask 1: Tall upright wine cask rear-left
    c1_h = 0.74
    c1_pos = Vector((-0.52, 0.26, z0 + c1_h * 0.5))
    bm_add_barrel_oriented(bm_cask_a, bm_iron, c1_pos, radius=0.25, height=c1_h, segs=14, hoops=4)

    # Cask 2: Upright wine cask center-rear (slightly darker oak)
    c2_h = 0.66
    c2_pos = Vector((0.02, 0.34, z0 + c2_h * 0.5))
    bm_add_barrel_oriented(bm_cask_b, bm_iron, c2_pos, radius=0.23, height=c2_h, segs=14, hoops=4)

    # Cask 3: Wine cask resting HORIZONTALLY on a notched oak wooden chock cradle at front-left!
    ch_x, ch_y = -0.44, -0.30
    ch_yaw = -18.0
    ch_rm = rot_deg(0.0, 0.0, ch_yaw)
    # Build sturdy wooden chock cradle (2 notched timber cross-bearers + 2 longitudinal runners)
    for dy_s in (-0.17, 0.17):
        # Curved saddle chock blocks (center low, outer wedges high to cradle barrel belly)
        bm_add_chamfer_box(bm_crate_f, Vector((ch_x, ch_y, z0 + 0.036)) + (ch_rm @ Vector((0.0, dy_s, 0.0))), (0.44, 0.075, 0.068), ch_rm, bevel=0.008)
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(
                bm_crate_f,
                Vector((ch_x, ch_y, z0 + 0.092)) + (ch_rm @ Vector((sx * 0.165, dy_s, 0.0))),
                (0.11, 0.072, 0.095),
                ch_rm @ rot_deg(0.0, sx * 22.0, 0.0),
                bevel=0.008,
            )
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_crate_f, Vector((ch_x, ch_y, z0 + 0.028)) + (ch_rm @ Vector((sx * 0.16, 0.0, 0.0))), (0.065, 0.44, 0.048), ch_rm, bevel=0.006)
    # Horizontal cask resting snugly in the chock with brass wine tap facing front (-Y)!
    c3_rot = ch_rm @ rot_deg(90.0, 0.0, 0.0)  # local +Z points along -Y (front)!
    bm_add_barrel_oriented(
        bm_cask_a,
        bm_iron,
        Vector((ch_x, ch_y, z0 + 0.275)),
        radius=0.225,
        height=0.64,
        rot_mat3=c3_rot,
        segs=14,
        hoops=4,
        add_spigot=True,
        bm_brass=bm_brass,
    )

    # 3. Two nailed wooden shipping crates stacked on the right-rear (reaching Z ~ 1.18!)
    add_shipping_crate(Vector((0.52, 0.14, z0 + 0.29)), (0.60, 0.56, 0.58), yaw_deg=-10.0)
    add_shipping_crate(Vector((0.46, 0.16, z0 + 0.58 + 0.22)), (0.44, 0.42, 0.44), yaw_deg=16.0)

    # 4. Three plump cream burlap grain sacks clustered on front-center & front-right!
    # Sack 1: Open rolled-collar burlap sack brimming with golden wheat grain (front-center)
    bm_add_burlap_sack(bm_sack, bm_rope, bm_grain, Vector((0.10, -0.26, z0 + 0.005)), radius=0.185, height=0.40, yaw_deg=-15.0, is_open=True, lean=(0.04, -0.02), seed=51)
    # Sack 2: Plump tied grain sack leaning beside crate (front-right)
    bm_add_burlap_sack(bm_sack_b, bm_rope, None, Vector((0.50, -0.34, z0 + 0.005)), radius=0.18, height=0.44, yaw_deg=24.0, is_open=False, lean=(-0.05, 0.03), seed=57)
    # Sack 3: Plump tied grain sack wedged snugly behind/leaning against the front two sacks
    bm_add_burlap_sack(bm_sack, bm_rope, None, Vector((0.28, -0.08, z0 + 0.005)), radius=0.175, height=0.48, yaw_deg=-38.0, is_open=False, lean=(-0.03, -0.05), seed=63)

    # 5. Thick coiled hemp rope resting cleanly on top of Cask 1 + trailing rope tail draping down!
    rope_z0 = z0 + c1_h - 0.022
    coil_pts = []
    n_turns = 4.2
    n_steps = 64
    for i in range(n_steps + 1):
        t = i / float(n_steps)
        ang = t * n_turns * 2.0 * math.pi
        rad = 0.08 + 0.12 * (1.0 - abs((t * 2.0) % 2.0 - 1.0) * 0.55)
        # 2 neat stacked spiral layers
        layer_z = 0.022 + 0.038 * math.floor(t * 2.15) + 0.012 * t
        coil_pts.append(Vector((c1_pos.x + math.cos(ang) * rad, c1_pos.y + math.sin(ang) * rad, rope_z0 + layer_z)))
    loft_tube(bm_rope, coil_pts, [0.020] * len(coil_pts), segs=6)

    # Loose rope end trailing smoothly over the rim of Cask 1 hugging the curved barrel belly
    tail_pts = [
        coil_pts[-1],
        Vector((c1_pos.x + 0.15, c1_pos.y - 0.14, rope_z0 + 0.048)),
        Vector((c1_pos.x + 0.19, c1_pos.y - 0.18, rope_z0 + 0.012)),
        Vector((c1_pos.x + 0.21, c1_pos.y - 0.20, rope_z0 - 0.14)),
        Vector((c1_pos.x + 0.22, c1_pos.y - 0.20, rope_z0 - 0.32)),
        Vector((c1_pos.x + 0.20, c1_pos.y - 0.19, rope_z0 - 0.46)),
    ]
    loft_tube(bm_rope, tail_pts, [0.019, 0.019, 0.018, 0.018, 0.017, 0.015], segs=6)

    # Small resting coil on top of the stacked shipping crate to crown silhouette nicely at Z ~ 1.18
    top_cr_z = z0 + 0.58 + 0.44 + 0.014
    mini_coil = []
    for i in range(28):
        t = i / 27.0
        a = t * 2.5 * 2.0 * math.pi
        r = 0.055 + 0.065 * t
        mini_coil.append(Vector((0.46 + math.cos(a) * r, 0.16 + math.sin(a) * r, top_cr_z + 0.018)))
    loft_tube(bm_rope, mini_coil, [0.016] * len(mini_coil), segs=6)

    parts = [
        ("Car_Plinth", bm_plinth, mat_plinth, False),
        ("Car_CobA", bm_cob_a, mat_cob_a, False),
        ("Car_CobB", bm_cob_b, mat_cob_b, False),
        ("Car_CaskA", bm_cask_a, mat_cask_a, True),
        ("Car_CaskB", bm_cask_b, mat_cask_b, True),
        ("Car_CratePlank", bm_crate_p, mat_crate_p, False),
        ("Car_CrateFrame", bm_crate_f, mat_crate_f, False),
        ("Car_Iron", bm_iron, mat_iron, True),
        ("Car_Brass", bm_brass, mat_brass, True),
        ("Car_Burlap", bm_sack, mat_sack, True),
        ("Car_BurlapB", bm_sack_b, mat_sack_b, True),
        ("Car_Rope", bm_rope, mat_rope, True),
        ("Car_Wheat", bm_grain, mat_grain, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_crates_barrels_cluster", objs, mobile_target_tris=4500)


# ===========================================================================
# 5. PROP_LAUNDRY_GARDEN_PATCH — Clothesline Tunics over Raised Kitchen Garden
#    (~2.5u x 1.6u x 1.75u)
# ===========================================================================

def build_prop_laundry_garden_patch():
    clear_scene()
    rng = random.Random(305)
    objs = []

    mat_plinth = make_pbr_mat("Lau_Turf", "#4c5c34", roughness=0.90, mobile_mat_type=0)
    mat_step = make_pbr_mat("Lau_StepStone", "#857f74", roughness=0.86, mobile_mat_type=0)
    mat_soil = make_pbr_mat("Lau_Soil", "#3b2d20", roughness=0.92, mobile_mat_type=0)
    mat_timber = make_pbr_mat("Lau_Timber", "#5e432a", roughness=0.84, mobile_mat_type=0)
    mat_post = make_pbr_mat("Lau_Post", "#4b3522", roughness=0.86, mobile_mat_type=0)
    mat_pin = make_pbr_mat("Lau_PinWood", "#9e7c4c", roughness=0.82, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Lau_Rope", "#b09665", roughness=0.88, mobile_mat_type=0)
    mat_crimson = make_pbr_mat("Lau_Crimson", "#9b2b2b", roughness=0.88, mobile_mat_type=0)
    mat_cream = make_pbr_mat("Lau_Cream", "#ded3bb", roughness=0.86, mobile_mat_type=0)
    mat_indigo = make_pbr_mat("Lau_Indigo", "#2f4772", roughness=0.88, mobile_mat_type=0)
    mat_ochre = make_pbr_mat("Lau_Ochre", "#c89d4c", roughness=0.86, mobile_mat_type=0)
    mat_cab_lt = make_pbr_mat("Lau_CabbageLt", "#6f994a", roughness=0.80, mobile_mat_type=0)
    mat_cab_dk = make_pbr_mat("Lau_CabbageDk", "#476e34", roughness=0.82, mobile_mat_type=0)
    mat_herb = make_pbr_mat("Lau_Herb", "#3c5e3a", roughness=0.84, mobile_mat_type=0)
    mat_carrot = make_pbr_mat("Lau_Carrot", "#cc6628", roughness=0.82, mobile_mat_type=0)
    mat_pumpkin = make_pbr_mat("Lau_Squash", "#cf7b2e", roughness=0.78, mobile_mat_type=0)
    mat_bloom = make_pbr_mat("Lau_HerbBloom", "#8a68a6", roughness=0.80, mobile_mat_type=0)
    mat_terra = make_pbr_mat("Lau_Jug", "#b55d3a", roughness=0.82, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_step = bmesh.new()
    bm_soil = bmesh.new()
    bm_timber = bmesh.new()
    bm_post = bmesh.new()
    bm_pin = bmesh.new()
    bm_rope = bmesh.new()
    bm_crimson = bmesh.new()
    bm_cream = bmesh.new()
    bm_indigo = bmesh.new()
    bm_ochre = bmesh.new()
    bm_cab_lt = bmesh.new()
    bm_cab_dk = bmesh.new()
    bm_herb = bmesh.new()
    bm_carrot = bmesh.new()
    bm_pumpkin = bmesh.new()
    bm_bloom = bmesh.new()
    bm_terra = bmesh.new()

    z0 = 0.055
    # 1. Grounded cottage garden grass plinth (2.52 x 1.60 x 0.055)
    bm_add_chamfer_box(bm_plinth, Vector((0.0, 0.0, z0 * 0.5)), (2.52, 1.60, z0), bevel=0.016)
    # Charming flat stepping stones along the front (-Y) edge
    for sx, sy, sw, sd in [(-0.62, -0.66, 0.34, 0.20), (-0.06, -0.68, 0.38, 0.22), (0.52, -0.66, 0.34, 0.20)]:
        bm_add_chamfer_box(bm_step, Vector((sx, sy, z0 + 0.010)), (sw, sd, 0.024), rot_deg(0, 0, rng.uniform(-5, 5)), bevel=0.008)

    # 2. Timber-bordered raised kitchen garden bed (X = -0.96..+0.96, Y = -0.48..+0.52, H = 0.26)
    bx0, bx1 = -0.96, 0.96
    by0, by1 = -0.48, 0.52
    bed_h = 0.25
    # Two stacked courses of chunky chamfered oak border timbers
    for ci in range(2):
        cz = z0 + 0.062 + ci * 0.122
        # Front & back horizontal beams
        bm_add_chamfer_box(bm_timber, Vector((0.0, by0, cz)), (bx1 - bx0 + 0.10, 0.095, 0.116), bevel=0.012)
        bm_add_chamfer_box(bm_timber, Vector((0.0, by1, cz)), (bx1 - bx0 + 0.10, 0.095, 0.116), bevel=0.012)
        # Left & right side beams
        bm_add_chamfer_box(bm_timber, Vector((bx0, 0.5 * (by0 + by1), cz)), (0.095, by1 - by0 + 0.10, 0.116), bevel=0.012)
        bm_add_chamfer_box(bm_timber, Vector((bx1, 0.5 * (by0 + by1), cz)), (0.095, by1 - by0 + 0.10, 0.116), bevel=0.012)

    # Sturdy square corner stakes driven into the 4 corners of the raised bed
    for cx in (bx0 - 0.04, bx1 + 0.04):
        for cy in (by0 - 0.04, by1 + 0.04):
            bm_add_chamfer_box(bm_post, Vector((cx, cy, z0 + bed_h * 0.5 + 0.03)), (0.088, 0.088, bed_h + 0.07), bevel=0.010)

    # Rich tilled dark garden soil base + 3 raised planting furrow ridges
    soil_z = z0 + bed_h - 0.035
    bm_add_chamfer_box(bm_soil, Vector((0.0, 0.5 * (by0 + by1), z0 + (bed_h - 0.035) * 0.5)), (bx1 - bx0 - 0.06, by1 - by0 - 0.06, bed_h - 0.035), bevel=0.012)
    for ry in (-0.25, 0.03, 0.30):
        bm_add_chamfer_box(bm_soil, Vector((0.0, ry, soil_z + 0.022)), (bx1 - bx0 - 0.22, 0.20, 0.055), bevel=0.024)

    # 3. Sculpted kitchen garden crops: cabbages, herbs, carrots & pumpkins!
    # Row 1 (front, Y = -0.24): 4 sculpted layered cabbages + carrot tops peeking out
    for cx in (-0.64, -0.26, 0.14, 0.52):
        cy = -0.24 + rng.uniform(-0.02, 0.02)
        # Tight pale-green cabbage heart
        bm_add_icosphere(bm_cab_lt, Vector((cx, cy, soil_z + 0.095)), 0.085, (1.05, 1.0, 0.88), subdivs=2, jitter=0.08, seed=int((cx + 2) * 31))
        # 5 cupped outer darker cabbage leaves
        for li in range(5):
            ang = 2.0 * math.pi * li / 5.0 + cx * 3.0
            bm_add_icosphere(
                bm_cab_dk,
                Vector((cx + math.cos(ang) * 0.085, cy + math.sin(ang) * 0.085, soil_z + 0.082)),
                0.068,
                (1.15, 0.65, 0.88),
                rot_deg(24.0, 0.0, math.degrees(ang) + 90.0),
                subdivs=1,
                jitter=0.14,
                seed=70 + li,
            )
    # Little carrot tops & orange shoulders tucked at right front corner
    for kx, ky in [(0.76, -0.28), (0.80, -0.16), (0.68, -0.15)]:
        bm_add_cyl_between(bm_carrot, Vector((kx, ky, soil_z + 0.01)), Vector((kx, ky, soil_z + 0.065)), 0.020, 0.028, segs=7)
        bm_add_grass_tuft(bm_cab_lt, Vector((kx, ky, soil_z + 0.06)), count=5, height=0.12, spread=0.06, seed=int((kx + ky) * 41))

    # Row 2 (middle, Y = +0.03): Fragrant medieval herb mounds (rosemary, thyme, lavender blooms)
    for hx in (-0.68, -0.32, 0.04, 0.42, 0.72):
        hy = 0.03 + rng.uniform(-0.03, 0.03)
        for bi in range(4):
            ang = 2.0 * math.pi * bi / 4.0 + hx
            bm_add_icosphere(
                bm_herb if (bi % 2 == 0) else bm_cab_dk,
                Vector((hx + math.cos(ang) * 0.06, hy + math.sin(ang) * 0.06, soil_z + rng.uniform(0.06, 0.12))),
                rng.uniform(0.065, 0.088),
                (1.1, 0.95, 0.85),
                subdivs=1,
                jitter=0.18,
                seed=120 + bi,
            )
        bm_add_grass_tuft(bm_herb, Vector((hx, hy, soil_z + 0.04)), count=6, height=0.17, spread=0.09, seed=int((hx + 3) * 19))
        for fl in range(3):
            bm_add_icosphere(bm_bloom, Vector((hx + rng.uniform(-0.07, 0.07), hy + rng.uniform(-0.06, 0.06), soil_z + rng.uniform(0.14, 0.21))), 0.024, (0.9, 0.9, 1.3), subdivs=1)

    # Row 3 (rear, Y = +0.30): Rustic bean teepee stakes + 2 plump orange squashes/pumpkins!
    for tx in (-0.54, 0.08):
        apex = Vector((tx, 0.30, soil_z + 0.44))
        for k in range(3):
            a = 2.0 * math.pi * k / 3.0 + tx
            base_s = Vector((tx + math.cos(a) * 0.14, 0.30 + math.sin(a) * 0.12, soil_z))
            bm_add_cyl_between(bm_post, base_s, apex + Vector((math.cos(a) * -0.02, math.sin(a) * -0.02, 0.04)), 0.014, 0.009, segs=6)
        # Climbing leafy vines around bean teepee
        for vi in range(5):
            a = vi * 1.4
            h_v = 0.10 + vi * 0.065
            rad_v = 0.12 * (1.0 - vi * 0.15)
            bm_add_icosphere(bm_cab_dk if vi % 2 == 0 else bm_cab_lt, Vector((tx + math.cos(a) * rad_v, 0.30 + math.sin(a) * rad_v, soil_z + h_v)), 0.058, (1.1, 0.8, 0.85), subdivs=1, jitter=0.18, seed=200 + vi)

    # Two ribbed garden pumpkins/squashes at rear-right
    for px, py, pr in [(0.56, 0.30, 0.115), (0.76, 0.26, 0.085)]:
        for lobe in range(5):
            a = 2.0 * math.pi * lobe / 5.0
            bm_add_icosphere(bm_pumpkin, Vector((px + math.cos(a) * pr * 0.26, py + math.sin(a) * pr * 0.26, soil_z + pr * 0.72)), pr * 0.74, (0.88, 0.88, 0.82), subdivs=1)
        bm_add_cyl_between(bm_cab_dk, Vector((px, py, soil_z + pr * 1.22)), Vector((px + 0.02, py, soil_z + pr * 1.55)), 0.016, 0.010, segs=6)

    # Charming terracotta watering jug resting on the front-left timber corner!
    jx, jy, jz = -0.92, -0.46, z0 + bed_h - 0.005
    bm_add_icosphere(bm_terra, Vector((jx, jy, jz + 0.085)), 0.082, (0.95, 0.95, 1.12), subdivs=2)
    bm_add_cyl_between(bm_terra, Vector((jx, jy, jz + 0.14)), Vector((jx, jy, jz + 0.22)), 0.044, 0.052, segs=10)
    # Jug handle
    loft_tube(bm_terra, [Vector((jx + 0.04, jy, jz + 0.19)), Vector((jx + 0.095, jy, jz + 0.16)), Vector((jx + 0.09, jy, jz + 0.10)), Vector((jx + 0.06, jy, jz + 0.07))], [0.011] * 4, segs=6)

    # 4. Two tall peeled-timber clothesline posts flanking the raised bed (X = -1.14 and +1.14, H ~ 1.74)
    post_y = 0.06
    post_h = 1.70
    for sx in (-1.0, 1.0):
        px = sx * 1.14
        pts = [
            Vector((px, post_y, z0 - 0.01)),
            Vector((px - sx * 0.015, post_y + 0.01, z0 + post_h * 0.45)),
            Vector((px + sx * 0.020, post_y - 0.01, z0 + post_h)),
        ]
        loft_tube(bm_post, pts, [0.068, 0.056, 0.048], segs=8)
        # Short angled brace timber tying post base into plinth
        bm_add_beam_between(bm_post, Vector((px - sx * 0.16, post_y, z0 + 0.02)), Vector((px, post_y, z0 + 0.34)), 0.042, 0.046, bevel=0.006)
        # Decorative cross-peg near top of post to hold rope securely
        bm_add_cyl_between(bm_pin, Vector((px, post_y - 0.11, z0 + post_h - 0.12)), Vector((px, post_y + 0.11, z0 + post_h - 0.12)), 0.018, 0.018, segs=6)
        # Rope collar wrapped around post top
        wrap = [Vector((px + math.cos(2.0 * math.pi * k / 10.0) * 0.058, post_y + math.sin(2.0 * math.pi * k / 10.0) * 0.058, z0 + post_h - 0.16 + 0.012 * (k % 2))) for k in range(11)]
        loft_tube(bm_rope, wrap, [0.013] * len(wrap), segs=5, cap_start=False, cap_end=False)

    # 5. Sagging catenary rope clothesline between the two posts (Z = 1.60 at posts, sagging to 1.41 at center!)
    def rope_pos(x_val):
        u = (x_val + 1.14) / 2.28  # 0..1
        sag = 0.20 * 4.0 * u * (1.0 - u)
        return Vector((x_val, post_y, z0 + post_h - 0.15 - sag))

    line_pts = [rope_pos(-1.14 + 2.28 * (i / 24.0)) for i in range(25)]
    loft_tube(bm_rope, line_pts, [0.013] * len(line_pts), segs=6)

    # 6. Colorful dyed medieval wool tunics & linens hanging cleanly FROM the rope with wooden clothespins!
    garments = [
        # (x_start, x_end, drop, bmesh, sleeve_mode, wind_y)
        (-0.96, -0.44, 0.58, bm_crimson, True, -0.065),   # Crimson dyed wool tunic!
        (-0.34, +0.06, 0.62, bm_cream, False, -0.055),    # Natural cream hanging linen sheet!
        (+0.16, +0.68, 0.56, bm_indigo, True, -0.070),    # Indigo dyed wool tunic!
        (+0.76, +0.98, 0.36, bm_ochre, False, -0.048),    # Warm ochre hand-linen/kerchief!
    ]
    for xa, xb, drop, g_bm, is_tunic, wind_y in garments:
        top_pts = [rope_pos(xa + (xb - xa) * (k / 6.0)) + Vector((0.0, 0.0, -0.008)) for k in range(7)]
        bm_add_curved_cloth_sheet(g_bm, top_pts, drop, thickness=0.020, rows=6, wind_y=wind_y, sleeve_mode=is_tunic)
        # Two crisp wooden clothespins clipping each garment onto the sagging rope!
        for pin_u in (0.22, 0.78):
            pp = rope_pos(xa + (xb - xa) * pin_u)
            bm_add_chamfer_box(bm_pin, pp + Vector((0.0, 0.0, 0.022)), (0.022, 0.032, 0.072), bevel=0.004)

    # Small grass tufts around outer garden edges
    for gx, gy in [(-1.16, -0.58), (1.14, -0.56), (-1.18, 0.56), (1.16, 0.58)]:
        bm_add_grass_tuft(bm_cab_dk, Vector((gx, gy, z0)), count=6, height=0.14, spread=0.08, seed=int((gx + gy + 5) * 17))

    parts = [
        ("Lau_Plinth", bm_plinth, mat_plinth, False),
        ("Lau_Step", bm_step, mat_step, False),
        ("Lau_Soil", bm_soil, mat_soil, False),
        ("Lau_Timber", bm_timber, mat_timber, False),
        ("Lau_Posts", bm_post, mat_post, False),
        ("Lau_Pins", bm_pin, mat_pin, False),
        ("Lau_Rope", bm_rope, mat_rope, True),
        ("Lau_Crimson", bm_crimson, mat_crimson, True),
        ("Lau_Cream", bm_cream, mat_cream, True),
        ("Lau_Indigo", bm_indigo, mat_indigo, True),
        ("Lau_Ochre", bm_ochre, mat_ochre, True),
        ("Lau_CabbageLt", bm_cab_lt, mat_cab_lt, False),
        ("Lau_CabbageDk", bm_cab_dk, mat_cab_dk, False),
        ("Lau_Herb", bm_herb, mat_herb, False),
        ("Lau_Carrot", bm_carrot, mat_carrot, True),
        ("Lau_Squash", bm_pumpkin, mat_pumpkin, True),
        ("Lau_Bloom", bm_bloom, mat_bloom, False),
        ("Lau_Jug", bm_terra, mat_terra, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_laundry_garden_patch", objs, mobile_target_tris=4500)


# ===========================================================================
# 6. PROP_TOWN_FOUNTAIN_PLAZA — Ornate Octagonal Carved-Limestone Market Fountain
#    (~2.6u x 2.6u x 2.1u: stepped curb, blue water basin, 4 bronze lion spouts & finial)
# ===========================================================================

def build_prop_town_fountain_plaza():
    clear_scene()
    rng = random.Random(306)
    objs = []

    mat_step = make_pbr_mat("Fnt_StepStone", "#7d776c", roughness=0.84, mobile_mat_type=0)
    mat_limestone = make_pbr_mat("Fnt_Limestone", "#9c9484", roughness=0.78, mobile_mat_type=0)
    mat_carve = make_pbr_mat("Fnt_CarveLight", "#b0a795", roughness=0.76, mobile_mat_type=0)
    mat_wetstone = make_pbr_mat("Fnt_WetStone", "#565a55", roughness=0.74, mobile_mat_type=0)
    mat_water = make_pbr_mat("Fnt_Water", "#3a89ad", roughness=0.08, coat=0.55, coat_roughness=0.04, specular=0.85, mobile_mat_type=0)
    mat_foam = make_pbr_mat("Fnt_Foam", "#b9e4f2", roughness=0.22, coat=0.35, mobile_mat_type=0)
    mat_bronze = make_pbr_mat("Fnt_Bronze", "#7d6438", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_patina = make_pbr_mat("Fnt_Patina", "#4f7264", metallic=0.35, roughness=0.58, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Fnt_Moss", "#4e6338", roughness=0.88, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Fnt_BucketOak", "#6b4c2f", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Fnt_Iron", "#2b2e33", metallic=0.80, roughness=0.40, mobile_mat_type=1)

    bm_step = bmesh.new()
    bm_lime = bmesh.new()
    bm_carve = bmesh.new()
    bm_wet = bmesh.new()
    bm_water = bmesh.new()
    bm_foam = bmesh.new()
    bm_bronze = bmesh.new()
    bm_patina = bmesh.new()
    bm_moss = bmesh.new()
    bm_oak = bmesh.new()
    bm_iron = bmesh.new()

    oct_off = math.pi / 8.0  # Flat octagon sides face -Y, +Y, -X, +X cleanly!

    # 1. Grounded two-tier octagonal stepped plaza curb (Z = 0.0 .. 0.18, outer radius 1.32 -> ~2.64u across)
    bm_add_prism_polygon(bm_step, 0.0, 0.0, 0.00, 0.09, 1.32, 1.30, sides=8, rot_offset=oct_off)
    bm_add_prism_polygon(bm_lime, 0.0, 0.0, 0.09, 0.18, 1.15, 1.13, sides=8, rot_offset=oct_off)

    # 2. Ornate octagonal carved-limestone fountain basin curb (Z = 0.18 .. 0.72)
    bm_add_ring_wall(bm_lime, 0.0, 0.0, 0.18, 0.64, r_in=0.77, r_out=0.98, sides=8, rot_offset=oct_off)
    # Recessed wet dark stone basin floor inside
    bm_add_prism_polygon(bm_wet, 0.0, 0.0, 0.18, 0.28, 0.80, 0.80, sides=8, rot_offset=oct_off)
    # Overhanging molded octagonal stone coping rim (Z = 0.64 .. 0.73)
    bm_add_ring_wall(bm_carve, 0.0, 0.0, 0.64, 0.73, r_in=0.75, r_out=1.05, sides=8, rot_offset=oct_off)
    # Base plinth molding around curb foot
    bm_add_ring_wall(bm_carve, 0.0, 0.0, 0.18, 0.25, r_in=0.96, r_out=1.03, sides=8, rot_offset=oct_off)

    # Exterior carved corner pilasters & recessed decorative relief panels on all 8 octagonal faces!
    for k in range(8):
        # Corner pilaster column at octagon vertex
        ang_v = oct_off + 2.0 * math.pi * k / 8.0
        px = math.cos(ang_v) * 0.99
        py = math.sin(ang_v) * 0.99
        bm_add_chamfer_box(bm_carve, Vector((px, py, 0.44)), (0.11, 0.11, 0.42), rot_deg(0, 0, math.degrees(ang_v)), bevel=0.012)

        # Face midpoint decorative carved stone quatrefoil/framed medallion panel
        ang_f = 2.0 * math.pi * k / 8.0
        n_dir = Vector((math.cos(ang_f), math.sin(ang_f), 0.0))
        face_r = 0.98 * math.cos(math.pi / 8.0)  # apothem ~ 0.905
        fc = n_dir * (face_r + 0.016) + Vector((0.0, 0.0, 0.44))
        f_rot = rot_deg(0.0, 0.0, math.degrees(ang_f) + 90.0)
        # Raised carved stone border frame
        bm_add_chamfer_box(bm_carve, fc, (0.50, 0.032, 0.28), f_rot, bevel=0.008)
        # Inner stepped gothic diamond relief boss
        bm_add_chamfer_box(bm_lime, fc + n_dir * 0.012, (0.38, 0.022, 0.18), f_rot, bevel=0.006)
        bm_add_chamfer_box(bm_carve, fc + n_dir * 0.022, (0.11, 0.020, 0.11), f_rot @ rot_deg(0.0, 45.0, 0.0), bevel=0.005)

    # 3. Reflective clear alpine-blue water basin with sculpted concentric ripples (Z = 0.59)
    z_water = 0.59
    # Multi-ring octagonal water mesh for gentle ripple waves!
    w_rings_r = [0.22, 0.38, 0.54, 0.68, 0.79]
    w_verts = []
    for ri, rr in enumerate(w_rings_r):
        ring = []
        for k in range(16):
            a = oct_off + 2.0 * math.pi * k / 16.0
            # Match octagon contour at outer ring
            eff_r = rr / math.cos((a - oct_off) % (math.pi / 4.0) - math.pi / 8.0) * math.cos(math.pi / 8.0) if ri == len(w_rings_r) - 1 else rr
            ripple = 0.009 * math.sin(ri * 2.2) * (0.6 + 0.4 * math.cos(a * 4.0))
            ring.append(bm_water.verts.new(Vector((math.cos(a) * eff_r, math.sin(a) * eff_r, z_water + ripple))))
        w_verts.append(ring)
    for ri in range(len(w_verts) - 1):
        ra, rb = w_verts[ri], w_verts[ri + 1]
        for k in range(16):
            nk = (k + 1) % 16
            bm_water.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # 4. Central sculpted carved-limestone column rising from basin center (Z = 0.24 .. 2.12!)
    # Submerged octagonal plinth base
    bm_add_prism_polygon(bm_wet, 0.0, 0.0, 0.24, 0.62, 0.34, 0.30, sides=8, rot_offset=oct_off)
    # Molded lower stone collar & fluted drum
    bm_add_prism_polygon(bm_lime, 0.0, 0.0, 0.62, 0.86, 0.29, 0.24, sides=8, rot_offset=oct_off)
    bm_add_prism_polygon(bm_carve, 0.0, 0.0, 0.86, 0.96, 0.31, 0.34, sides=8, rot_offset=oct_off)
    bm_add_prism_polygon(bm_carve, 0.0, 0.0, 0.96, 1.03, 0.34, 0.25, sides=8, rot_offset=oct_off)

    # Main carved central octagonal column shaft (Z = 1.03 .. 1.54)
    bm_add_prism_polygon(bm_lime, 0.0, 0.0, 1.03, 1.54, 0.22, 0.20, sides=8, rot_offset=oct_off)
    # 8 subtle vertical carved stone corner flutes along the shaft
    for k in range(8):
        a = oct_off + 2.0 * math.pi * k / 8.0
        bm_add_cyl_between(bm_carve, Vector((math.cos(a) * 0.21, math.sin(a) * 0.21, 1.03)), Vector((math.cos(a) * 0.195, math.sin(a) * 0.195, 1.54)), 0.022, 0.020, segs=6)

    # Upper carved gothic cornice & frieze capital (Z = 1.54 .. 1.76)
    bm_add_prism_polygon(bm_carve, 0.0, 0.0, 1.54, 1.62, 0.22, 0.30, sides=8, rot_offset=oct_off)
    bm_add_prism_polygon(bm_lime, 0.0, 0.0, 1.62, 1.70, 0.31, 0.31, sides=8, rot_offset=oct_off)
    bm_add_prism_polygon(bm_carve, 0.0, 0.0, 1.70, 1.76, 0.33, 0.24, sides=8, rot_offset=oct_off)

    # Ornate carved stone cupola & pinecone/fleur-de-lis finial spire (Z = 1.76 .. 2.12)
    bm_add_prism_polygon(bm_lime, 0.0, 0.0, 1.76, 1.88, 0.22, 0.11, sides=8, rot_offset=oct_off)
    bm_add_prism_polygon(bm_carve, 0.0, 0.0, 1.88, 1.94, 0.13, 0.08, sides=8, rot_offset=oct_off)
    # Sculpted heraldic finial orb & spire tip
    bm_add_icosphere(bm_carve, Vector((0.0, 0.0, 2.00)), 0.082, (0.92, 0.92, 1.25), subdivs=2)
    bm_add_prism_polygon(bm_carve, 0.0, 0.0, 2.06, 2.14, 0.042, 0.006, sides=8, rot_offset=oct_off)

    # 5. Four sculpted aged-bronze heraldic lion/gargoyle spouts & arcing water jets (at -Y, +X, +Y, -X)!
    spout_z = 1.32
    for si in range(4):
        ang = math.radians(-90.0 + si * 90.0)
        nd = Vector((math.cos(ang), math.sin(ang), 0.0))
        sd = Vector((-math.sin(ang), math.cos(ang), 0.0))
        s_rot = rot_deg(0.0, 0.0, math.degrees(ang) + 90.0)

        # Bronze shield/rosette backplate bolted to column face
        bp_c = nd * 0.195 + Vector((0.0, 0.0, spout_z))
        bm_add_cyl_between(bm_patina, bp_c - nd * 0.01, bp_c + nd * 0.025, 0.095, 0.088, segs=10)
        # Sculpted stylized lion head (mane ruff, brow/snout, ears, open jaws)
        mane_c = bp_c + nd * 0.042
        bm_add_icosphere(bm_bronze, mane_c, 0.078, (1.0, 1.0, 1.08), s_rot, subdivs=1, jitter=0.12, seed=400 + si)
        # Sculpted snout & upper jaw
        bm_add_chamfer_box(bm_bronze, mane_c + nd * 0.052 + Vector((0, 0, 0.014)), (0.072, 0.075, 0.056), s_rot, bevel=0.016)
        # Two alert little lion ears
        for ex in (-0.045, 0.045):
            bm_add_icosphere(bm_bronze, mane_c + sd * ex + nd * 0.018 + Vector((0, 0, 0.068)), 0.024, (0.85, 0.75, 1.1), subdivs=1)
        # Protruding bronze spout pipe emerging from lion jaws
        sp_start = mane_c + nd * 0.055 - Vector((0, 0, 0.012))
        sp_end = sp_start + nd * 0.105 - Vector((0, 0, 0.022))
        bm_add_cyl_between(bm_bronze, sp_start, sp_end, 0.022, 0.016, segs=8)

        # Graceful parabolic arcing water jet pouring from spout into the blue basin!
        jet_pts = []
        splash_r = 0.54
        for step in range(11):
            t = step / 10.0
            jr = sp_end.xy.length + (splash_r - sp_end.xy.length) * t
            # Smooth gravity parabola from sp_end.z down to z_water
            jz = sp_end.z - 0.04 * t - (sp_end.z - 0.04 - z_water + 0.02) * (t * t)
            jet_pts.append(Vector((math.cos(ang) * jr, math.sin(ang) * jr, jz)))
        jet_rads = [0.013 + 0.008 * (k / 10.0) for k in range(11)]
        loft_tube(bm_foam, jet_pts, jet_rads, segs=7)

        # Frothy white-cyan splash ring & droplets where each water jet hits the water!
        splash_c = Vector((math.cos(ang) * splash_r, math.sin(ang) * splash_r, z_water + 0.008))
        splash_ring = [splash_c + Vector((math.cos(2.0 * math.pi * k / 10.0) * 0.078, math.sin(2.0 * math.pi * k / 10.0) * 0.078, 0.0)) for k in range(11)]
        loft_tube(bm_foam, splash_ring, [0.015] * len(splash_ring), segs=6, cap_start=False, cap_end=False)
        bm_add_icosphere(bm_foam, splash_c + Vector((0, 0, 0.012)), 0.036, (1.1, 1.1, 0.55), subdivs=1, jitter=0.18, seed=420 + si)

    # 6. Lived-in medieval plaza touches: wooden water bucket sitting on the front-right step & damp moss tufts!
    bk_x, bk_y, bk_z = 0.72, -0.78, 0.092
    # Tapered oak bucket resting cleanly on the lower octagonal step
    bm_add_prism_polygon(bm_oak, bk_x, bk_y, bk_z, bk_z + 0.23, 0.088, 0.112, sides=10)
    # Recessed water inside the filled bucket
    bm_add_prism_polygon(bm_water, bk_x, bk_y, bk_z + 0.18, bk_z + 0.215, 0.095, 0.098, sides=10)
    # Two iron bucket bands & upright iron bail handle
    for hz, hr in [(0.06, 0.098), (0.18, 0.111)]:
        bm_add_ring_wall(bm_iron, bk_x, bk_y, bk_z + hz - 0.012, bk_z + hz + 0.012, hr - 0.006, hr + 0.006, sides=10)
    bail_pts = [Vector((bk_x + math.cos(a) * 0.115, bk_y, bk_z + 0.22 + math.sin(a) * 0.115)) for a in [math.radians(d) for d in range(0, 181, 20)]]
    loft_tube(bm_iron, bail_pts, [0.007] * len(bail_pts), segs=5)

    # Subtle green moss pads nestled at damp stone curb joints
    for mx, my, mz, rsz in [(-0.78, 0.72, 0.185, 0.095), (-0.92, -0.44, 0.185, 0.082), (0.86, 0.52, 0.185, 0.088), (0.18, 0.96, 0.185, 0.076)]:
        bm_add_icosphere(bm_moss, Vector((mx, my, mz)), rsz, (1.35, 1.0, 0.42), rot_deg(0, 0, rng.uniform(0, 180)), subdivs=1, jitter=0.18, seed=int((mx + my + 4) * 33))

    parts = [
        ("Fnt_Step", bm_step, mat_step, False),
        ("Fnt_Limestone", bm_lime, mat_limestone, False),
        ("Fnt_Carve", bm_carve, mat_carve, False),
        ("Fnt_WetStone", bm_wet, mat_wetstone, False),
        ("Fnt_Water", bm_water, mat_water, True),
        ("Fnt_Foam", bm_foam, mat_foam, True),
        ("Fnt_Bronze", bm_bronze, mat_bronze, True),
        ("Fnt_Patina", bm_patina, mat_patina, False),
        ("Fnt_Moss", bm_moss, mat_moss, False),
        ("Fnt_BucketOak", bm_oak, mat_oak, False),
        ("Fnt_Iron", bm_iron, mat_iron, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_town_fountain_plaza", objs, mobile_target_tris=4500)


# ===========================================================================
# Main Batch Runner (supports optional CLI filter after `--`)
# ===========================================================================

BUILDERS = {
    "prop_stone_wall_hedge": build_prop_stone_wall_hedge,
    "prop_timber_fence_pen": build_prop_timber_fence_pen,
    "prop_street_lantern_bench": build_prop_street_lantern_bench,
    "prop_crates_barrels_cluster": build_prop_crates_barrels_cluster,
    "prop_laundry_garden_patch": build_prop_laundry_garden_patch,
    "prop_town_fountain_plaza": build_prop_town_fountain_plaza,
}

ALIASES = {
    "wall": "prop_stone_wall_hedge",
    "hedge": "prop_stone_wall_hedge",
    "fence": "prop_timber_fence_pen",
    "pen": "prop_timber_fence_pen",
    "lantern": "prop_street_lantern_bench",
    "bench": "prop_street_lantern_bench",
    "crates": "prop_crates_barrels_cluster",
    "barrels": "prop_crates_barrels_cluster",
    "laundry": "prop_laundry_garden_patch",
    "garden": "prop_laundry_garden_patch",
    "fountain": "prop_town_fountain_plaza",
    "plaza": "prop_town_fountain_plaza",
}


def main():
    args = []
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        args = [a.strip().lower() for a in sys.argv[idx + 1:] if a.strip()]

    if not args:
        targets = list(BUILDERS.keys())
    else:
        targets = []
        for a in args:
            t = ALIASES.get(a, a)
            if t in BUILDERS and t not in targets:
                targets.append(t)
        if not targets:
            print(f"[WARN] Unknown filter {args}; building all 6 town street props.")
            targets = list(BUILDERS.keys())

    for tid in targets:
        print(f"\n=== Building {tid} ===")
        BUILDERS[tid]()


if __name__ == "__main__":
    main()
