"""
MONTAILLOU TABLETOP RPG — Village Life, Trade & Farmyard Props Batch 2 (Blender 5.2.1)

Sculpts, exports (.glb + mobile WebGL2 .json), and renders 4-angle studio QA sheets for:
  1. prop_woodpile_shed           — Rustic open-front lean-to timber woodshed (~2.0 x 1.3 x 1.75)
  2. prop_medieval_cart_ox        — Two-wheeled spoked medieval farmer's handcart with harvest cargo (~2.1 x 1.3 x 1.25)
  3. prop_haystack_pitchfork      — Tall layered golden farm haystack with ladder & pitchfork (~2.2 x 2.2 x 2.0)
  4. prop_tavern_tables_patio     — Cozy outdoor oak tavern table, benches, feast & glowing lantern (~2.1 x 1.6 x 1.1)
  5. prop_livestock_chickens_pigs — Barnyard spotted pig, slop trough, 3 pecking chickens & bales (~2.0 x 1.6 x 0.9)
  6. prop_flowerbed_shrub_planter — Ornate limestone courtyard planter with rosemary, boxwood & blossoms (~1.8 x 1.2 x 1.15)

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y; grounded cleanly at Z = 0.
Supports CLI filtering via `-- <prop_id>` (or short aliases).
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
    add_wooden_barrel,
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ---------------------------------------------------------------------------
# Shared Village-Prop Sculpting Primitives (Zero Z-Fighting, Clean Topology)
# ---------------------------------------------------------------------------

def bm_add_icosphere(bm, center, radius, scale_vec=(1.0, 1.0, 1.0), rot_mat3=None, subdivs=1):
    """Add a sculpted faceted or smooth ellipsoid/sphere directly into `bm`."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=radius)
    sx, sy, sz = scale_vec
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_organic_pad(bm, cx, cy, rx, ry, height=0.055, segs=28, seed=1, squarish=0.0):
    """
    Create a grounded beveled earth/cobble diorama base pad sitting cleanly at Z = 0..height.
    squarish in [0, 1]: 0 = organic oval, 0.7 = rounded rectangular diorama pad.
    """
    rng = random.Random(seed)
    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    rings_z = [0.0, height * 0.25, height * 0.84, height]
    rings_s = [1.0, 0.995, 0.955, 0.905]

    def contour(ang):
        ca, sa = math.cos(ang), math.sin(ang)
        if squarish > 1e-4:
            # Superellipse blend for rounded-rect pads
            exp = 2.0 / (1.0 + squarish * 2.2)
            bx = math.copysign(abs(ca) ** exp, ca)
            by = math.copysign(abs(sa) ** exp, sa)
        else:
            bx, by = ca, sa
        wob = 1.0 + 0.032 * math.sin(ang * 3.0 + p1) + 0.020 * math.cos(ang * 5.0 + p2)
        return bx * rx * wob, by * ry * wob

    v_rings = []
    for rz, rs in zip(rings_z, rings_s):
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            px, py = contour(a)
            ring.append(bm.verts.new(Vector((cx + px * rs, cy + py * rs, rz))))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(v_rings[0])))
    bm.faces.new(v_rings[-1])


def add_grass_tuft(bm, pos, height=0.11, spread=0.075, blades=6, seed=1):
    """Add a sculpted 3D grass/straw tuft with tapered arched blades."""
    rng = random.Random(seed)
    base = Vector(pos)
    for i in range(blades):
        a = (2.0 * math.pi * i / float(blades)) + rng.uniform(-0.32, 0.32)
        h = height * rng.uniform(0.72, 1.18)
        w = max(0.010, height * 0.135)
        lean = spread * rng.uniform(0.55, 1.15)
        bdir = Vector((math.cos(a), math.sin(a), 0.0))
        sdir = Vector((-math.sin(a), math.cos(a), 0.0))
        p0 = base + bdir * (spread * 0.10) - sdir * w
        p1 = base + bdir * (spread * 0.10) + sdir * w
        pm0 = base + bdir * (lean * 0.48) - sdir * (w * 0.58) + Vector((0, 0, h * 0.56))
        pm1 = base + bdir * (lean * 0.48) + sdir * (w * 0.58) + Vector((0, 0, h * 0.56))
        pt = base + bdir * lean + Vector((0, 0, h))
        v0, v1, vm0, vm1, vt = (bm.verts.new(p) for p in (p0, p1, pm0, pm1, pt))
        bm.faces.new((v0, v1, vm1, vm0))
        bm.faces.new((vm0, vm1, vt))


def add_split_log(bm_bark, bm_cut, center, length, radius, rot_mat3=None, is_split=True):
    """
    Build a firewood log (aligned along local Y so cut end-grain faces -Y / +Y).
    If is_split=True: half-round split firewood billet with curved bark top and flat pale split belly!
    If is_split=False: full round bark log with pale cut end-grain caps!
    """
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    hl = length * 0.5

    if is_split:
        # Half-cylinder profile: curved bark arc from 0..pi, flat pale heartwood underside
        segs = 6
        arc_pts = [(math.cos(math.pi * k / segs) * radius, math.sin(math.pi * k / segs) * radius) for k in range(segs + 1)]
        # Shift downward slightly so center is near visual centroid
        z_off = -radius * 0.36
        ring_f = [bm_bark.verts.new(c + (rm @ Vector((px, -hl, pz + z_off)))) for px, pz in arc_pts]
        ring_b = [bm_bark.verts.new(c + (rm @ Vector((px, +hl, pz + z_off)))) for px, pz in arc_pts]
        for k in range(segs):
            bm_bark.faces.new((ring_f[k], ring_f[k + 1], ring_b[k + 1], ring_b[k]))
        # Flat split pale wood face underneath (in bm_cut)
        p_fl = c + (rm @ Vector((arc_pts[0][0], -hl, arc_pts[0][1] + z_off)))
        p_fr = c + (rm @ Vector((arc_pts[-1][0], -hl, arc_pts[-1][1] + z_off)))
        p_bl = c + (rm @ Vector((arc_pts[0][0], +hl, arc_pts[0][1] + z_off)))
        p_br = c + (rm @ Vector((arc_pts[-1][0], +hl, arc_pts[-1][1] + z_off)))
        vf0, vf1, vb1, vb0 = (bm_cut.verts.new(p) for p in (p_fl, p_fr, p_br, p_bl))
        bm_cut.faces.new((vf0, vb0, vb1, vf1))
        # Pale cut end-grain caps at -hl and +hl (slightly proud by 0.002 to avoid any overlap)
        ef = [bm_cut.verts.new(c + (rm @ Vector((px, -hl - 0.002, pz + z_off)))) for px, pz in arc_pts]
        eb = [bm_cut.verts.new(c + (rm @ Vector((px, +hl + 0.002, pz + z_off)))) for px, pz in arc_pts]
        bm_cut.faces.new(list(reversed(ef)))
        bm_cut.faces.new(eb)
    else:
        segs = 8
        pts = [(math.cos(2.0 * math.pi * k / segs) * radius, math.sin(2.0 * math.pi * k / segs) * radius) for k in range(segs)]
        rf = [bm_bark.verts.new(c + (rm @ Vector((px, -hl, pz)))) for px, pz in pts]
        rb = [bm_bark.verts.new(c + (rm @ Vector((px, +hl, pz)))) for px, pz in pts]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_bark.faces.new((rf[k], rf[nk], rb[nk], rb[k]))
        ef = [bm_cut.verts.new(c + (rm @ Vector((px, -hl - 0.002, pz)))) for px, pz in pts]
        eb = [bm_cut.verts.new(c + (rm @ Vector((px, +hl + 0.002, pz)))) for px, pz in pts]
        bm_cut.faces.new(list(reversed(ef)))
        bm_cut.faces.new(eb)


def add_burlap_sack(bm_sack, bm_rope, base_pos, radius=0.155, height=0.34, yaw_deg=0.0, tilt_deg=0.0, seed=1):
    """Sculpt a tied plump medieval burlap grain sack with cinched neck and hemp twine tie."""
    c = Vector(base_pos)
    rm = rot_deg(tilt_deg, 0.0, yaw_deg)
    segs = 10
    stations = [
        (0.0, 0.88),
        (0.22, 1.06),
        (0.55, 0.96),
        (0.80, 0.48),
        (0.90, 0.28),
        (1.00, 0.44),
    ]
    v_rings = []
    for zf, rf in stations:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            bulge = 1.0 + 0.07 * math.sin(a * 3.0 + seed) + 0.04 * math.cos(a * 4.0)
            rx = radius * rf * bulge
            ry = radius * rf * 0.90 * bulge
            slump = 0.020 * math.sin(zf * math.pi)
            p_loc = Vector((math.cos(a) * rx + slump, math.sin(a) * ry, zf * height))
            ring.append(bm_sack.verts.new(c + (rm @ p_loc)))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_sack.faces.new(list(reversed(v_rings[0])))
    bm_sack.faces.new(v_rings[-1])

    tie_z = height * 0.86
    tie_r = radius * 0.34
    pts_tie = [
        c + (rm @ Vector((math.cos(2.0 * math.pi * k / 10.0) * tie_r, math.sin(2.0 * math.pi * k / 10.0) * tie_r * 0.92, tie_z)))
        for k in range(11)
    ]
    loft_tube(bm_rope, pts_tie, [0.013] * 11, segs=5, cap_start=False, cap_end=False)


def add_ribbed_pumpkin(bm_body, bm_stem, center, radius=0.115, height_ratio=0.78, yaw_deg=0.0, seed=1):
    """Sculpt a charming plump 8-lobed fluted medieval harvest pumpkin with curved green stem."""
    c = Vector(center)
    rm = rot_deg(0.0, 0.0, yaw_deg)
    lobes = 8
    segs = lobes * 3  # 24 smooth segments so ribs are softly rounded, never spiky!
    rings = [
        (-0.82, 0.24),
        (-0.62, 0.74),
        (-0.22, 0.99),
        (0.18, 1.00),
        (0.56, 0.78),
        (0.78, 0.36),
        (0.70, 0.14),
    ]
    v_rings = []
    for zf, rf in rings:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            # Rounded botanical pumpkin ribs (broad plump lobes, soft narrow creases)
            flute = 1.0 + 0.055 * (abs(math.sin(a * lobes * 0.5)) ** 0.7 - 0.5)
            rr = radius * rf * flute
            p = Vector((math.cos(a) * rr, math.sin(a) * rr, zf * radius * height_ratio + radius * height_ratio * 0.82))
            ring.append(bm_body.verts.new(c + (rm @ p)))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_body.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_body.faces.new(list(reversed(v_rings[0])))
    bm_body.faces.new(v_rings[-1])

    # Twisted dark-green stem rising out of the dimpled crown
    top_z = radius * height_ratio * 1.50
    stem_pts = [
        c + (rm @ Vector((0.0, 0.0, top_z - 0.010))),
        c + (rm @ Vector((0.012, 0.008, top_z + 0.032))),
        c + (rm @ Vector((0.032, -0.010, top_z + 0.056))),
    ]
    loft_tube(bm_stem, stem_pts, [radius * 0.14, radius * 0.095, radius * 0.065], segs=5)


def add_straw_bale(bm_hay, bm_rope, center, dims=(0.52, 0.32, 0.28), yaw_deg=0.0, tilt_deg=0.0, seed=1):
    """Sculpt a textured bound rectangular medieval straw bale with twin hemp twine ties."""
    rng = random.Random(seed)
    c = Vector(center)
    rm = rot_deg(tilt_deg, 0.0, yaw_deg)
    w, d, h = dims

    # Main chamfered hay core with slight waist indentation via 3 stacked sub-blocks or chamfer box
    bm_add_chamfer_box(bm_hay, c + (rm @ Vector((0, 0, h * 0.5))), (w, d, h), rm, bevel=0.032, segs=2)

    # Organic protruding straw tufts along ends and top corners so it doesn't look like a smooth brick
    for _ in range(10):
        sx = rng.choice((-1.0, 1.0)) * (w * 0.48)
        sy = rng.uniform(-d * 0.36, d * 0.36)
        sz = rng.uniform(h * 0.18, h * 0.85)
        p0 = c + (rm @ Vector((sx, sy, sz)))
        p1 = c + (rm @ Vector((sx + math.copysign(rng.uniform(0.035, 0.065), sx), sy + rng.uniform(-0.02, 0.02), sz + rng.uniform(-0.02, 0.03))))
        bm_add_cyl_between(bm_hay, p0, p1, 0.016, 0.006, segs=5)

    # Twin braided hemp twine bands cinched cleanly around the bale
    for bx in (-w * 0.24, w * 0.24):
        pts = [
            c + (rm @ Vector((bx, -d * 0.512, 0.012))),
            c + (rm @ Vector((bx, -d * 0.512, h - 0.012))),
            c + (rm @ Vector((bx, +d * 0.512, h - 0.012))),
            c + (rm @ Vector((bx, +d * 0.512, 0.012))),
            c + (rm @ Vector((bx, -d * 0.512, 0.012))),
        ]
        loft_tube(bm_rope, pts, [0.011] * 5, segs=5, cap_start=False, cap_end=False)


# ===========================================================================
# 1. PROP_WOODPILE_SHED (~2.0u x 1.3u x 1.75u)
# ===========================================================================

def build_prop_woodpile_shed():
    clear_scene()
    rng = random.Random(2101)
    objs = []

    # Matte medieval woodyard palette
    mat_earth = make_pbr_mat("Wsh_Earth", "#4c3f31", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Wsh_Stone", "#747169", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Wsh_OakFrame", "#533a25", roughness=0.84, mobile_mat_type=0)
    mat_slat = make_pbr_mat("Wsh_WallSlat", "#6a4c32", roughness=0.85, mobile_mat_type=0)
    mat_shing_a = make_pbr_mat("Wsh_ShingleA", "#5a534b", roughness=0.86, mobile_mat_type=0)
    mat_shing_b = make_pbr_mat("Wsh_ShingleB", "#6c5f51", roughness=0.85, mobile_mat_type=0)
    mat_bark = make_pbr_mat("Wsh_LogBark", "#473324", roughness=0.90, mobile_mat_type=0)
    mat_bark_b = make_pbr_mat("Wsh_LogBarkB", "#5e432d", roughness=0.88, mobile_mat_type=0)
    mat_cut = make_pbr_mat("Wsh_WoodCut", "#cca872", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Wsh_Iron", "#3a3d42", metallic=0.72, roughness=0.44, mobile_mat_type=1)
    mat_moss = make_pbr_mat("Wsh_Moss", "#4b6232", roughness=0.88, mobile_mat_type=0)

    bm_earth = bmesh.new()
    bm_stone = bmesh.new()
    bm_oak = bmesh.new()
    bm_slat = bmesh.new()
    bm_shing_a = bmesh.new()
    bm_shing_b = bmesh.new()
    bm_bark = bmesh.new()
    bm_bark_b = bmesh.new()
    bm_cut = bmesh.new()
    bm_iron = bmesh.new()
    bm_moss = bmesh.new()

    # 1. Grounded Packed-Earth & Flagstone Workyard Pad (2.00 x 1.28, Z=0..0.055)
    z_pad = 0.055
    add_organic_pad(bm_earth, 0.0, 0.0, 0.99, 0.63, height=z_pad, segs=30, seed=11, squarish=0.58)
    # Stone footing piers under shed posts + rustic flat stones in chopping yard
    pier_pts = [
        (-0.82, -0.22), (-0.30, -0.22), (+0.22, -0.22),
        (-0.82, +0.40), (-0.30, +0.40), (+0.22, +0.40),
    ]
    for px, py in pier_pts:
        bm_add_chamfer_box(bm_stone, Vector((px, py, z_pad + 0.025)), (0.16, 0.16, 0.065), bevel=0.014)
    for sx, sy, sw, sd, yaw in [
        (0.56, -0.34, 0.28, 0.22, 12.0),
        (0.76, -0.06, 0.24, 0.20, -18.0),
        (0.42, -0.44, 0.20, 0.18, 25.0),
        (-0.56, -0.46, 0.26, 0.18, -8.0),
    ]:
        bm_add_chamfer_box(bm_stone, Vector((sx, sy, z_pad + 0.008)), (sw, sd, 0.024), rot_deg(0, 0, yaw), bevel=0.007)

    # 2. Open-Front Lean-To Timber Woodshed Frame (x = -0.82..+0.22, y = -0.22..+0.40)
    x_l, x_m, x_r = -0.82, -0.30, +0.22
    y_f, y_b = -0.22, +0.40
    z_base = z_pad + 0.045
    z_front_top = 1.50
    z_back_top = 1.14

    # 4 corner posts + 1 rear-center divider post (open front!)
    for px in (x_l, x_r):
        bm_add_chamfer_box(bm_oak, Vector((px, y_f, 0.5 * (z_base + z_front_top))), (0.095, 0.095, z_front_top - z_base), bevel=0.009)
    for px in (x_l, x_m, x_r):
        bm_add_chamfer_box(bm_oak, Vector((px, y_b, 0.5 * (z_base + z_back_top))), (0.092, 0.092, z_back_top - z_base), bevel=0.009)
    # Short center divider stud inside log bay
    bm_add_chamfer_box(bm_oak, Vector((x_m, y_f + 0.08, 0.5 * (z_base + 1.12))), (0.072, 0.072, 1.12 - z_base), bevel=0.008)

    # Floor sill skids keeping logs off the dirt
    for sy in (y_f + 0.06, y_b - 0.06):
        bm_add_chamfer_box(bm_oak, Vector(((x_l + x_r) * 0.5, sy, z_base + 0.032)), (x_r - x_l + 0.04, 0.075, 0.064), bevel=0.008)

    # Top wall plates (front & back) + sloped side header beams
    bm_add_chamfer_box(bm_oak, Vector(((x_l + x_r) * 0.5, y_f, z_front_top)), (x_r - x_l + 0.18, 0.10, 0.095), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector(((x_l + x_r) * 0.5, y_b, z_back_top)), (x_r - x_l + 0.18, 0.10, 0.095), bevel=0.009)
    for px in (x_l, x_r):
        bm_add_beam_between(bm_oak, Vector((px, y_f, z_front_top - 0.02)), Vector((px, y_b, z_back_top - 0.02)), 0.082, 0.085, bevel=0.008)

    # Front diagonal knee braces (proud craftsmanship silhouette)
    bm_add_beam_between(bm_oak, Vector((x_l + 0.03, y_f, z_front_top - 0.28)), Vector((x_l + 0.28, y_f, z_front_top - 0.03)), 0.060, 0.062, bevel=0.006)
    bm_add_beam_between(bm_oak, Vector((x_r - 0.03, y_f, z_front_top - 0.28)), Vector((x_r - 0.28, y_f, z_front_top - 0.03)), 0.060, 0.062, bevel=0.006)
    # Side diagonal braces
    for px in (x_l, x_r):
        bm_add_beam_between(bm_oak, Vector((px, y_f + 0.03, z_front_top - 0.30)), Vector((px, y_f + 0.26, z_front_top - 0.12)), 0.056, 0.056, bevel=0.006)

    # Horizontal slatted siding boards on Back (+Y) and Left/Right sides (offset cleanly outside posts!)
    for bi in range(6):
        bz = z_base + 0.12 + bi * 0.165
        bm_add_chamfer_box(bm_slat, Vector(((x_l + x_r) * 0.5, y_b + 0.058, bz)), (x_r - x_l + 0.10, 0.026, 0.125), bevel=0.004)
    for px, side_s in ((x_l, -1.0), (x_r, +1.0)):
        for bi in range(6):
            bz = z_base + 0.12 + bi * 0.165
            bm_add_chamfer_box(bm_slat, Vector((px + side_s * 0.058, 0.5 * (y_f + y_b), bz)), (0.026, y_b - y_f + 0.06, 0.122), bevel=0.004)

    # 3. Sloped Weathered Shingle Roof (Front higher z~1.73 sloping cleanly to Rear z~1.12)
    y_roof_f = y_f - 0.22
    y_roof_b = y_b + 0.20
    slope = (z_front_top - z_back_top) / (y_b - y_f)  # positive drop per +Y
    z_rf = z_front_top + 0.095 + slope * (y_f - y_roof_f)
    z_rb = z_back_top + 0.095 - slope * (y_roof_b - y_b)
    roof_ang = math.atan2(z_rf - z_rb, y_roof_b - y_roof_f)  # pitch angle
    rm_roof = Matrix.Rotation(-roof_ang, 3, "X")
    n_roof = rm_roof @ Vector((0, 0, 1))
    down_roof = (Vector((0, y_roof_b, z_rb)) - Vector((0, y_roof_f, z_rf))).normalized()
    slope_len = math.hypot(y_roof_b - y_roof_f, z_rf - z_rb)
    roof_cx = (x_l + x_r) * 0.5
    roof_w = (x_r - x_l) + 0.36

    # Exposed sloped rafters beneath sheathing
    n_raf = 6
    for ri in range(n_raf):
        rx = roof_cx - roof_w * 0.46 + (roof_w * 0.92) * (ri / float(n_raf - 1))
        bm_add_beam_between(
            bm_oak,
            Vector((rx, y_roof_f + 0.03, z_rf - 0.055)),
            Vector((rx, y_roof_b - 0.02, z_rb - 0.055)),
            0.052, 0.062, bevel=0.006,
        )

    # Solid timber sheathing deck
    mid_roof = Vector((roof_cx, 0.5 * (y_roof_f + y_roof_b), 0.5 * (z_rf + z_rb)))
    bm_add_chamfer_box(bm_oak, mid_roof - n_roof * 0.018, (roof_w - 0.02, slope_len, 0.048), rm_roof, bevel=0.006)
    # Front drip fascia board
    bm_add_chamfer_box(bm_oak, Vector((roof_cx, y_roof_f - 0.01, z_rf - 0.02)), (roof_w + 0.02, 0.038, 0.090), rm_roof, bevel=0.006)

    # 5 staggered courses of weathered hand-split wooden shingles (built from rear eave upward to front crest!)
    courses = 5
    per_row = 8
    sh_w = roof_w / float(per_row)
    sh_len = (slope_len / float(courses)) * 1.26
    for ci in range(courses):
        # ci=0 at back lower eave, ci=courses-1 at front upper crest
        frac_from_front = 1.0 - (ci + 0.55) / float(courses)
        stagger = (sh_w * 0.5) if (ci % 2 == 1) else 0.0
        rm_c = Matrix.Rotation(-roof_ang + math.radians(2.8), 3, "X")
        for si in range(per_row + 1):
            x0 = roof_cx - roof_w * 0.5 - stagger + si * sh_w
            x1 = x0 + sh_w
            cx0 = max(roof_cx - roof_w * 0.51, x0)
            cx1 = min(roof_cx + roof_w * 0.51, x1)
            sw = cx1 - cx0
            if sw < 0.05:
                continue
            sx = 0.5 * (cx0 + cx1)
            base_pt = Vector((sx, y_roof_f, z_rf)) + down_roof * (frac_from_front * slope_len)
            j_out = rng.uniform(-0.003, 0.007)
            j_rot = Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "Y")
            tbm = bm_shing_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_shing_b
            bm_add_chamfer_box(
                tbm,
                base_pt + n_roof * (0.026 + ci * 0.004 + j_out),
                (sw * 0.94, sh_len, 0.026),
                rm_c @ j_rot,
                bevel=0.005,
            )
    # Front ridge crest cap plank
    bm_add_chamfer_box(
        bm_shing_a,
        Vector((roof_cx, y_roof_f + 0.04, z_rf + 0.056)),
        (roof_w + 0.04, 0.13, 0.042),
        rm_roof,
        bevel=0.010,
    )
    # Organic asymmetric weathered moss clusters tucked near the lower rear roof eaves
    for mx, my_f, mr in [(-0.66, 0.86, 0.058), (-0.58, 0.89, 0.042), (0.04, 0.84, 0.052), (0.11, 0.88, 0.036)]:
        mp = Vector((mx, y_roof_f, z_rf)) + down_roof * (my_f * slope_len) + n_roof * 0.040
        bm_add_icosphere(bm_moss, mp, mr, (1.25, 0.95, 0.26), rm_roof, subdivs=1)

    # 4. Neatly Stacked Rows of Split Firewood Logs Inside Both Bays!
    bays = [(-0.75, -0.36, 7), (-0.23, +0.16, 6)]
    log_y_center = 0.5 * (y_f + y_b) - 0.01
    for bx0, bx1, n_rows in bays:
        bay_w = bx1 - bx0
        for row in range(n_rows):
            rz = z_base + 0.115 + row * 0.125
            n_cols = 4 if (row % 2 == 0) else 3
            step_x = bay_w / float(n_cols)
            for col in range(n_cols):
                lx = bx0 + (col + 0.5) * step_x + rng.uniform(-0.010, 0.010)
                if row == n_rows - 1 and rng.random() < 0.25:
                    continue  # natural slightly uneven top row
                l_len = rng.uniform(0.50, 0.58)
                l_rad = rng.uniform(0.052, 0.066)
                ly = log_y_center + rng.uniform(-0.025, 0.020)
                is_sp = rng.random() < 0.72
                l_rm = rot_deg(rng.uniform(-2.5, 2.5), rng.uniform(-160, 160) if is_sp else 0.0, rng.uniform(-3.0, 3.0))
                t_bark = bm_bark if ((row + col) % 2 == 0) else bm_bark_b
                add_split_log(t_bark, bm_cut, Vector((lx, ly, rz)), l_len, l_rad, l_rm, is_split=is_sp)

    # 5. Chopping Stump with Driven Iron Wedge, Hatchet & Split Billets (Right-Front Yard)
    st_c = Vector((0.66, -0.26, z_pad - 0.005))
    st_h = 0.42
    # Gnarled flared stump trunk (lofted organic rings)
    st_segs = 12
    st_rings_z = [0.0, 0.10, 0.26, st_h]
    st_rings_r = [0.225, 0.192, 0.178, 0.184]
    sv_rings = []
    for rz, rr in zip(st_rings_z, st_rings_r):
        ring = []
        for k in range(st_segs):
            a = 2.0 * math.pi * k / float(st_segs)
            flute = 1.0 + (0.12 if rz < 0.12 else 0.04) * math.sin(a * 5.0 + 0.6)
            ring.append(bm_bark.verts.new(st_c + Vector((math.cos(a) * rr * flute, math.sin(a) * rr * flute, rz))))
        sv_rings.append(ring)
    for ri in range(len(sv_rings) - 1):
        ra, rb = sv_rings[ri], sv_rings[ri + 1]
        for k in range(st_segs):
            nk = (k + 1) % st_segs
            bm_bark.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bark.faces.new(list(reversed(sv_rings[0])))
    # Pale cut stump top surface (proud by 0.004)
    st_top = [
        bm_cut.verts.new(st_c + Vector((math.cos(2.0 * math.pi * k / st_segs) * 0.172, math.sin(2.0 * math.pi * k / st_segs) * 0.172, st_h + 0.004)))
        for k in range(st_segs)
    ]
    bm_cut.faces.new(st_top)

    # Upright firewood billet being split cleanly atop the stump + Forged Iron Splitting Wedge driven into the cleft!
    billet_c = st_c + Vector((-0.02, 0.01, st_h + 0.125))
    # Rotate local Y -> world Z (90° around X) so half-round billets stand vertically with flat split faces facing each other!
    add_split_log(bm_bark_b, bm_cut, billet_c + Vector((-0.042, 0.0, 0.0)), 0.25, 0.072, rot_deg(90, 0, 82) @ rot_deg(0, -10, 0), is_split=True)
    add_split_log(bm_bark_b, bm_cut, billet_c + Vector((+0.042, 0.0, 0.0)), 0.25, 0.072, rot_deg(90, 0, -98) @ rot_deg(0, 10, 0), is_split=True)
    # Forged iron wedge (tapered chisel prism driven right down into the central vertical split!)
    bm_add_chamfer_box(bm_iron, billet_c + Vector((0.0, 0.0, 0.135)), (0.036, 0.086, 0.155), rot_deg(0, 5.0, 8.0), bevel=0.007)
    bm_add_chamfer_box(bm_iron, billet_c + Vector((0.0, 0.0, 0.212)), (0.052, 0.092, 0.032), rot_deg(0, 5.0, 8.0), bevel=0.006)

    # Woodcutter's hand-axe resting embedded in front-right rim of stump
    axe_head = st_c + Vector((0.11, -0.07, st_h + 0.038))
    bm_add_chamfer_box(bm_iron, axe_head, (0.036, 0.125, 0.082), rot_deg(-26, 8, -32), bevel=0.006)
    bm_add_cyl_between(
        bm_oak,
        axe_head + Vector((0.01, -0.03, 0.01)),
        axe_head + Vector((0.20, -0.22, 0.22)),
        0.020, 0.017, segs=7,
    )

    # Freshly split firewood billets & scattered pale woodchips on the ground around the stump
    for lx, ly, yaw, sp in [
        (0.42, -0.36, 22.0, True),
        (0.50, -0.46, -42.0, True),
        (0.84, -0.38, 68.0, True),
        (0.36, -0.08, -14.0, False),
    ]:
        add_split_log(bm_bark_b, bm_cut, Vector((lx, ly, z_pad + 0.045)), 0.36, 0.048, rot_deg(0, 0, yaw), is_split=sp)
    for _ in range(10):
        wx = 0.64 + rng.uniform(-0.28, 0.24)
        wy = -0.28 + rng.uniform(-0.22, 0.22)
        bm_add_chamfer_box(bm_cut, Vector((wx, wy, z_pad + 0.008)), (rng.uniform(0.035, 0.068), rng.uniform(0.018, 0.032), 0.010), rot_deg(0, 0, rng.uniform(0, 180)), bevel=0.002)

    # 6. Wooden Sawhorse with Fresh Timber Log Ready to Cut (Right-Back Yard)
    sh_c = Vector((0.62, 0.24, z_pad))
    sh_rm = rot_deg(0, 0, -14.0)
    def sh_w(p):
        return sh_c + (sh_rm @ Vector(p))

    # Twin X-frame legs at local x = -0.20 and +0.20
    for sx in (-0.20, 0.20):
        bm_add_beam_between(bm_oak, sh_w((sx, -0.20, 0.0)), sh_w((sx, +0.12, 0.56)), 0.046, 0.046, bevel=0.006)
        bm_add_beam_between(bm_oak, sh_w((sx, +0.20, 0.0)), sh_w((sx, -0.12, 0.56)), 0.046, 0.046, bevel=0.006)
    # Horizontal ledger rail joining both X-frames + lower stretcher
    bm_add_beam_between(bm_oak, sh_w((-0.24, 0.0, 0.36)), sh_w((+0.24, 0.0, 0.36)), 0.052, 0.056, bevel=0.006)
    bm_add_beam_between(bm_oak, sh_w((-0.21, -0.12, 0.16)), sh_w((+0.21, -0.12, 0.16)), 0.036, 0.036, bevel=0.005)
    bm_add_beam_between(bm_oak, sh_w((-0.21, +0.12, 0.16)), sh_w((+0.21, +0.12, 0.16)), 0.036, 0.036, bevel=0.005)
    # Long unsawn timber log resting neatly in the sawhorse V-cradle!
    add_split_log(bm_bark, bm_cut, sh_w((0.02, 0.0, 0.485)), 0.70, 0.068, sh_rm @ rot_deg(0, 0, 90), is_split=False)

    # Corner grass tufts anchoring base
    for gx, gy in [(-0.88, -0.44), (-0.90, 0.34), (0.88, 0.44), (0.86, -0.46), (-0.12, -0.52)]:
        add_grass_tuft(bm_moss, Vector((gx, gy, z_pad - 0.005)), height=0.11, spread=0.075, blades=6, seed=rng.randint(1, 999))

    parts = [
        ("Wsh_Earth", bm_earth, mat_earth, True),
        ("Wsh_Stone", bm_stone, mat_stone, False),
        ("Wsh_Oak", bm_oak, mat_oak, False),
        ("Wsh_Slat", bm_slat, mat_slat, False),
        ("Wsh_ShingleA", bm_shing_a, mat_shing_a, False),
        ("Wsh_ShingleB", bm_shing_b, mat_shing_b, False),
        ("Wsh_Bark", bm_bark, mat_bark, False),
        ("Wsh_BarkB", bm_bark_b, mat_bark_b, False),
        ("Wsh_WoodCut", bm_cut, mat_cut, False),
        ("Wsh_Iron", bm_iron, mat_iron, True),
        ("Wsh_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_woodpile_shed", objs, mobile_target_tris=4500)


# ===========================================================================
# 2. PROP_MEDIEVAL_CART_OX (~2.1u x 1.3u x 1.25u)
# ===========================================================================

def _add_spoked_wheel(bm_wood, bm_iron, center, radius=0.405, width=0.064, n_spokes=10):
    """Build a crisp medieval spoked cart wheel oriented in the XZ plane (axle along Y)."""
    c = Vector(center)
    # 1. Turned wooden hub along Y
    bm_add_cyl_between(bm_wood, c + Vector((0, -0.078, 0)), c + Vector((0, +0.078, 0)), 0.082, 0.082, segs=12)
    bm_add_cyl_between(bm_iron, c + Vector((0, -0.092, 0)), c + Vector((0, +0.092, 0)), 0.044, 0.044, segs=10)

    # 2. Tapered wooden spokes radiating cleanly from hub to inner felloe
    r_in = radius - 0.072
    r_wood_out = radius - 0.018
    for i in range(n_spokes):
        a = 2.0 * math.pi * i / float(n_spokes)
        p0 = c + Vector((math.cos(a) * 0.068, 0.0, math.sin(a) * 0.068))
        p1 = c + Vector((math.cos(a) * (r_in + 0.014), 0.0, math.sin(a) * (r_in + 0.014)))
        bm_add_cyl_between(bm_wood, p0, p1, 0.022, 0.017, segs=6, cap=False)

    # 3. Thick wooden felloe ring + outer forged iron tire rim (20 segments around XZ)
    segs = 20
    def add_ring(bm_t, r_a, r_b, hw):
        rings = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            ca, sa = math.cos(a), math.sin(a)
            pts = [
                c + Vector((ca * r_a, -hw, sa * r_a)),
                c + Vector((ca * r_b, -hw, sa * r_b)),
                c + Vector((ca * r_b, +hw, sa * r_b)),
                c + Vector((ca * r_a, +hw, sa * r_a)),
            ]
            rings.append([bm_t.verts.new(p) for p in pts])
        for k in range(segs):
            nk = (k + 1) % segs
            ra, rb = rings[k], rings[nk]
            for j in range(4):
                nj = (j + 1) % 4
                bm_t.faces.new((ra[j], ra[nj], rb[nj], rb[j]))

    add_ring(bm_wood, r_in, r_wood_out, width * 0.48)
    add_ring(bm_iron, r_wood_out - 0.002, radius, width * 0.52)

    # Iron tire rivets around outer rim
    for i in range(10):
        a = 2.0 * math.pi * (i + 0.5) / 10.0
        rp = c + Vector((math.cos(a) * (radius + 0.005), 0.0, math.sin(a) * (radius + 0.005)))
        bm_add_icosphere(bm_iron, rp, 0.011, (1.0, 1.0, 1.0), subdivs=1)


def build_prop_medieval_cart_ox():
    clear_scene()
    rng = random.Random(2102)
    objs = []

    mat_earth = make_pbr_mat("Crt_Earth", "#524536", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Crt_Cobble", "#7a766d", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Crt_CartOak", "#614229", roughness=0.83, mobile_mat_type=0)
    mat_oak_lt = make_pbr_mat("Crt_PlankLt", "#7c5938", roughness=0.82, mobile_mat_type=0)
    mat_barrel = make_pbr_mat("Crt_BarrelWood", "#543822", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Crt_Iron", "#36393f", metallic=0.74, roughness=0.42, mobile_mat_type=1)
    mat_burlap = make_pbr_mat("Crt_Burlap", "#a8916b", roughness=0.90, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Crt_Rope", "#8a7248", roughness=0.90, mobile_mat_type=0)
    mat_pump = make_pbr_mat("Crt_Pumpkin", "#d6721f", roughness=0.76, mobile_mat_type=0)
    mat_pump_b = make_pbr_mat("Crt_PumpkinGold", "#e09224", roughness=0.76, mobile_mat_type=0)
    mat_leaf = make_pbr_mat("Crt_LeafGreen", "#496931", roughness=0.84, mobile_mat_type=0)
    mat_turn_w = make_pbr_mat("Crt_TurnipCream", "#dfd4b8", roughness=0.80, mobile_mat_type=0)
    mat_turn_p = make_pbr_mat("Crt_TurnipPurple", "#7d3e69", roughness=0.80, mobile_mat_type=0)

    bm_earth = bmesh.new()
    bm_stone = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_lt = bmesh.new()
    bm_barrel = bmesh.new()
    bm_iron = bmesh.new()
    bm_burlap = bmesh.new()
    bm_rope = bmesh.new()
    bm_pump = bmesh.new()
    bm_pump_b = bmesh.new()
    bm_leaf = bmesh.new()
    bm_turn_w = bmesh.new()
    bm_turn_p = bmesh.new()

    # 1. Grounded Rustic Road Earth & Cobble Strip (2.06 x 1.24, Z=0..0.044)
    z_pad = 0.044
    add_organic_pad(bm_earth, 0.0, 0.0, 1.03, 0.62, height=z_pad, segs=30, seed=21, squarish=0.52)
    for sx, sy, sw, sd, yaw in [
        (-0.62, -0.34, 0.22, 0.16, 15.0),
        (-0.18, -0.44, 0.26, 0.18, -10.0),
        (0.58, -0.46, 0.24, 0.17, 22.0),
        (0.74, 0.42, 0.22, 0.16, -16.0),
        (-0.74, 0.34, 0.24, 0.16, 8.0),
    ]:
        bm_add_chamfer_box(bm_stone, Vector((sx, sy, z_pad + 0.006)), (sw, sd, 0.018), rot_deg(0, 0, yaw), bevel=0.006)

    # 2. Spoked Iron-Rimmed Wheels + Heavy Timber Axle (wheels grounded cleanly into pad at z=0.036!)
    wx = 0.30
    w_rad = 0.405
    wz = z_pad + w_rad - 0.008  # 0.441
    for sy in (-0.48, +0.48):
        _add_spoked_wheel(bm_oak, bm_iron, Vector((wx, sy, wz)), radius=w_rad, width=0.064, n_spokes=10)
    # Heavy oak axle beam connecting both hubs
    bm_add_chamfer_box(bm_oak, Vector((wx, 0.0, wz)), (0.095, 0.90, 0.095), bevel=0.010)
    # Iron axle bolster brackets
    for sy in (-0.32, +0.32):
        bm_add_chamfer_box(bm_iron, Vector((wx, sy, wz + 0.04)), (0.115, 0.042, 0.115), bevel=0.005)

    # 3. Cart Chassis, Resting Wooden Shafts, Grounded Prop Leg & Slatted Bed
    x_bed0, x_bed1 = -0.22, 0.88
    y_bed = 0.38
    z_deck = wz + 0.075  # 0.516

    # Two long longitudinal chassis beams extending forward (-X) as resting shafts!
    for sy in (-0.29, +0.29):
        # Under-bed rail
        bm_add_chamfer_box(bm_oak, Vector(((x_bed0 + x_bed1) * 0.5, sy, z_deck - 0.038)), (x_bed1 - x_bed0 + 0.06, 0.068, 0.072), bevel=0.008)
        # Forward sloping shaft curving gently down to resting height (x=-0.98, z=0.16)
        sh_pts = [
            Vector((x_bed0 + 0.02, sy, z_deck - 0.035)),
            Vector((-0.56, sy * 1.02, 0.36)),
            Vector((-0.96, sy * 0.96, 0.15)),
        ]
        loft_tube(bm_oak, sh_pts, [0.038, 0.034, 0.028], segs=8)
        # Iron ferrule tip on shaft end
        bm_add_cyl_between(bm_iron, Vector((-0.91, sy * 0.96, 0.175)), Vector((-0.98, sy * 0.95, 0.140)), 0.031, 0.029, segs=8)

    # Crossbar yoke near front of shafts + twin grounded wooden resting prop-legs at x = -0.34!
    bm_add_beam_between(bm_oak, Vector((-0.78, -0.32, 0.25)), Vector((-0.78, +0.32, 0.25)), 0.044, 0.044, bevel=0.006)
    for sy in (-0.29, +0.29):
        bm_add_beam_between(bm_oak, Vector((-0.34, sy, z_deck - 0.04)), Vector((-0.38, sy, z_pad - 0.004)), 0.048, 0.048, bevel=0.006)
        # Diagonal prop brace
        bm_add_beam_between(bm_oak, Vector((-0.36, sy, 0.20)), Vector((-0.18, sy, z_deck - 0.05)), 0.036, 0.036, bevel=0.005)
    bm_add_beam_between(bm_oak, Vector((-0.36, -0.30, 0.18)), Vector((-0.36, +0.30, 0.18)), 0.036, 0.036, bevel=0.005)

    # Planked oak bed floor deck (6 longitudinal planks with crisp seams)
    n_pl = 6
    pw = (y_bed * 2.0) / float(n_pl)
    for pi in range(n_pl):
        py = -y_bed + (pi + 0.5) * pw
        tbm = bm_oak_lt if (pi % 2 == 0) else bm_oak
        bm_add_chamfer_box(tbm, Vector(((x_bed0 + x_bed1) * 0.5, py, z_deck)), (x_bed1 - x_bed0, pw * 0.93, 0.036), bevel=0.005)

    # Flared slatted wooden side rails (left -Y, right +Y, front bulkhead -X, lower rear tailgate +X)
    rail_h = 0.36
    z_rail_top = z_deck + rail_h
    for sy in (-1.0, 1.0):
        # 4 slightly flared vertical stanchion posts per side
        for px in (x_bed0 + 0.03, x_bed0 + 0.38, x_bed0 + 0.72, x_bed1 - 0.03):
            bm_add_beam_between(
                bm_oak,
                Vector((px, sy * (y_bed - 0.02), z_deck)),
                Vector((px, sy * (y_bed + 0.055), z_rail_top + 0.02)),
                0.046, 0.046, bevel=0.006,
            )
        # 3 horizontal slatted rails on outside of stanchions
        for rf in (0.28, 0.60, 0.92):
            ry = sy * (y_bed + 0.055 * rf)
            rz = z_deck + rail_h * rf
            bm_add_chamfer_box(
                bm_oak_lt,
                Vector(((x_bed0 + x_bed1) * 0.5, ry, rz)),
                (x_bed1 - x_bed0 + 0.04, 0.026, 0.072),
                rot_deg(-sy * 8.0, 0, 0),
                bevel=0.004,
            )
    # Front solid-slatted bulkhead (-X) + lower rear tailgate (+X)
    for rf in (0.26, 0.58, 0.90):
        bm_add_chamfer_box(bm_oak_lt, Vector((x_bed0 - 0.015, 0.0, z_deck + rail_h * rf)), (0.028, y_bed * 2.0 + 0.06 * rf, 0.078), bevel=0.004)
    for rf in (0.26, 0.58):
        bm_add_chamfer_box(bm_oak_lt, Vector((x_bed1 + 0.015, 0.0, z_deck + rail_h * rf)), (0.028, y_bed * 2.0 + 0.04 * rf, 0.078), bevel=0.004)
    # Forged iron corner straps at all 4 bed corners
    for sx_p in (x_bed0 - 0.022, x_bed1 + 0.022):
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_iron, Vector((sx_p, sy * (y_bed + 0.025), z_deck + 0.16)), (0.036, 0.036, 0.24), bevel=0.004)

    # 4. Overflowing Medieval Harvest Cargo! (Z = 0.53 .. 1.24)
    z_floor = z_deck + 0.018

    # (a) Large oak wine cask lying horizontally across the rear of the cart!
    tmp_b = bmesh.new()
    tmp_i = bmesh.new()
    add_wooden_barrel(tmp_b, tmp_i, None, Vector((0, 0, -0.22)), radius=0.185, height=0.44, seed=22)
    rm_cask = rot_deg(88.0, 0.0, 14.0)
    cask_pos = Vector((0.58, 0.08, z_floor + 0.19))
    for src, dst in ((tmp_b, bm_barrel), (tmp_i, bm_iron)):
        bmesh.ops.transform(src, matrix=Matrix.Translation(cask_pos) @ rm_cask.to_4x4(), verts=src.verts)
        vm = [dst.verts.new(v.co) for v in src.verts]
        for f in src.faces:
            try:
                dst.faces.new([vm[v.index] for v in f.verts])
            except ValueError:
                pass
        src.free()

    # (b) Second smaller upright wine cask nestled at rear-left (-Y/+X)
    add_wooden_barrel(bm_barrel, bm_iron, None, Vector((0.60, -0.19, z_floor)), radius=0.145, height=0.36, seed=23)

    # (c) Wooden slatted produce crate angled in the front-left of the bed, overflowing with turnips!
    cr_c = Vector((0.02, -0.12, z_floor))
    cr_rm = rot_deg(0, 0, 12.0)
    cw, cd, ch = 0.38, 0.30, 0.20
    bm_add_chamfer_box(bm_oak_lt, cr_c + (cr_rm @ Vector((0, 0, 0.012))), (cw, cd, 0.024), cr_rm, bevel=0.003)
    for sy in (-1.0, 1.0):
        for rz in (0.06, 0.15):
            bm_add_chamfer_box(bm_oak_lt, cr_c + (cr_rm @ Vector((0, sy * (cd * 0.5 - 0.012), rz))), (cw, 0.022, 0.065), cr_rm, bevel=0.003)
    for sx in (-1.0, 1.0):
        for rz in (0.06, 0.15):
            bm_add_chamfer_box(bm_oak_lt, cr_c + (cr_rm @ Vector((sx * (cw * 0.5 - 0.012), 0, rz))), (0.022, cd - 0.03, 0.065), cr_rm, bevel=0.003)
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_oak, cr_c + (cr_rm @ Vector((sx * (cw * 0.5 - 0.016), sy * (cd * 0.5 - 0.016), ch * 0.5))), (0.032, 0.032, ch), cr_rm, bevel=0.004)
    # Piled purple-topped white turnips & green leafy crowns spilling out of the crate!
    turnip_pts = [
        (-0.10, -0.06, 0.17), (0.02, -0.08, 0.19), (0.11, -0.04, 0.18),
        (-0.08, 0.06, 0.18), (0.04, 0.05, 0.21), (0.12, 0.06, 0.17),
        (-0.01, -0.01, 0.26), (0.07, 0.00, 0.25),
    ]
    for tx, ty, tz in turnip_pts:
        tp = cr_c + (cr_rm @ Vector((tx, ty, tz)))
        bm_add_icosphere(bm_turn_w, tp, 0.046, (1.0, 1.0, 0.88), cr_rm, subdivs=1)
        bm_add_icosphere(bm_turn_p, tp + Vector((0, 0, 0.022)), 0.038, (1.0, 1.0, 0.58), cr_rm, subdivs=1)
        add_grass_tuft(bm_leaf, tp + Vector((0, 0, 0.036)), height=0.075, spread=0.045, blades=4, seed=rng.randint(1, 999))

    # (d) Two plump rope-tied burlap grain sacks stacked at front-right & center-top
    add_burlap_sack(bm_burlap, bm_rope, Vector((0.06, +0.18, z_floor)), radius=0.165, height=0.38, yaw_deg=-24.0, tilt_deg=4.0, seed=31)
    add_burlap_sack(bm_burlap, bm_rope, Vector((0.30, +0.12, z_floor + 0.14)), radius=0.155, height=0.36, yaw_deg=52.0, tilt_deg=-18.0, seed=32)

    # (e) Golden Ribbed Harvest Pumpkins piled high on the cargo + 1 resting by front wheel!
    add_ribbed_pumpkin(bm_pump, bm_leaf, Vector((0.34, -0.14, z_floor + 0.34)), radius=0.135, height_ratio=0.76, yaw_deg=18.0, seed=41)
    add_ribbed_pumpkin(bm_pump_b, bm_leaf, Vector((0.16, -0.04, z_floor + 0.38)), radius=0.118, height_ratio=0.80, yaw_deg=-35.0, seed=42)
    add_ribbed_pumpkin(bm_pump, bm_leaf, Vector((0.46, +0.08, z_floor + 0.42)), radius=0.120, height_ratio=0.75, yaw_deg=62.0, seed=43)
    # One plump golden pumpkin resting on the dirt beside the front shaft/wheel
    add_ribbed_pumpkin(bm_pump_b, bm_leaf, Vector((-0.56, -0.34, z_pad - 0.004)), radius=0.125, height_ratio=0.76, yaw_deg=12.0, seed=44)

    # Grass tufts along road pad edge
    for gx, gy in [(-0.88, -0.38), (-0.82, 0.42), (0.88, -0.44), (0.86, 0.42)]:
        add_grass_tuft(bm_leaf, Vector((gx, gy, z_pad - 0.005)), height=0.10, spread=0.07, blades=5, seed=rng.randint(1, 999))

    parts = [
        ("Crt_Earth", bm_earth, mat_earth, True),
        ("Crt_Cobble", bm_stone, mat_stone, False),
        ("Crt_Oak", bm_oak, mat_oak, False),
        ("Crt_PlankLt", bm_oak_lt, mat_oak_lt, False),
        ("Crt_Barrel", bm_barrel, mat_barrel, False),
        ("Crt_Iron", bm_iron, mat_iron, True),
        ("Crt_Burlap", bm_burlap, mat_burlap, True),
        ("Crt_Rope", bm_rope, mat_rope, True),
        ("Crt_Pumpkin", bm_pump, mat_pump, True),
        ("Crt_PumpkinGold", bm_pump_b, mat_pump_b, True),
        ("Crt_Leaf", bm_leaf, mat_leaf, True),
        ("Crt_TurnipW", bm_turn_w, mat_turn_w, True),
        ("Crt_TurnipP", bm_turn_p, mat_turn_p, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_medieval_cart_ox", objs, mobile_target_tris=4500)


# ===========================================================================
# 3. PROP_HAYSTACK_PITCHFORK (~2.2u x 2.2u x 2.0u)
# ===========================================================================

def _add_hay_tier(bm_hay, bm_tuft, cx, cy, z_bot, z_top, r_bot, r_mid, r_top, segs=22, n_tufts=18, seed=1):
    """Build one sculpted organic thatched straw tier with fluted eaves and hanging straw tufts."""
    rng = random.Random(seed)
    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)

    zs = [z_bot, z_bot + (z_top - z_bot) * 0.20, z_bot + (z_top - z_bot) * 0.58, z_top]
    rs = [r_bot, r_mid, 0.5 * (r_mid + r_top) * 1.03, r_top]

    v_rings = []
    for ri, (rz, rr) in enumerate(zip(zs, rs)):
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            lobe = 1.0 + 0.055 * math.sin(a * 5.0 + p1) + 0.032 * math.cos(a * 9.0 + p2)
            # Slight downward scalloped skirt wave at bottom edge
            z_j = (0.022 * math.sin(a * 8.0 + p2)) if (ri == 0) else 0.0
            ring.append(bm_hay.verts.new(Vector((cx + math.cos(a) * rr * lobe, cy + math.sin(a) * rr * lobe, rz + z_j))))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_hay.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_hay.faces.new(list(reversed(v_rings[0])))
    if r_top > 0.02:
        bm_hay.faces.new(v_rings[-1])

    # Softly draped overlapping golden straw thatch bunches hugging the tier slope (zero spiky icicles!)
    if bm_tuft is not None and n_tufts > 0:
        slope_tilt = math.atan2(max(0.05, r_mid - r_top), max(0.15, z_top - z_bot))
        for ti in range(n_tufts):
            a = (2.0 * math.pi * ti / float(n_tufts)) + rng.uniform(-0.08, 0.08)
            lobe = 1.0 + 0.048 * math.sin(a * 5.0 + p1)
            r_e = r_mid * lobe * 0.995
            tc = Vector((cx + math.cos(a) * r_e, cy + math.sin(a) * r_e, z_bot + (z_top - z_bot) * 0.14))
            rm_t = Matrix.Rotation(a, 3, "Z") @ Matrix.Rotation(-slope_tilt * 0.55, 3, "Y")
            bm_add_icosphere(
                bm_tuft,
                tc,
                0.068,
                (0.42, 1.15, 1.35),
                rm_t,
                subdivs=1,
            )


def build_prop_haystack_pitchfork():
    clear_scene()
    rng = random.Random(2103)
    objs = []

    mat_earth = make_pbr_mat("Hay_Earth", "#504231", roughness=0.90, mobile_mat_type=0)
    mat_hay_g = make_pbr_mat("Hay_Gold", "#cca142", roughness=0.88, mobile_mat_type=0)
    mat_hay_w = make_pbr_mat("Hay_Warm", "#b48632", roughness=0.89, mobile_mat_type=0)
    mat_hay_p = make_pbr_mat("Hay_Pale", "#d9b760", roughness=0.87, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Hay_Rope", "#7c633c", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Hay_Stone", "#716e67", roughness=0.86, mobile_mat_type=0)
    mat_wood = make_pbr_mat("Hay_AshWood", "#6b4d31", roughness=0.84, mobile_mat_type=0)
    mat_wood_dk = make_pbr_mat("Hay_SkidWood", "#4c3622", roughness=0.86, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Hay_Iron", "#3a3d42", metallic=0.72, roughness=0.44, mobile_mat_type=1)
    mat_grass = make_pbr_mat("Hay_Grass", "#536932", roughness=0.86, mobile_mat_type=0)

    bm_earth = bmesh.new()
    bm_hay_g = bmesh.new()
    bm_hay_w = bmesh.new()
    bm_hay_p = bmesh.new()
    bm_rope = bmesh.new()
    bm_stone = bmesh.new()
    bm_wood = bmesh.new()
    bm_wood_dk = bmesh.new()
    bm_iron = bmesh.new()
    bm_grass = bmesh.new()

    # 1. Wide Organic Circular Farmyard Earth & Straw Pad (~2.16u diameter, Z=0..0.055)
    z_pad = 0.055
    add_organic_pad(bm_earth, 0.0, 0.0, 1.08, 1.06, height=z_pad, segs=32, seed=31, squarish=0.0)

    # Rustic brushwood log skids peeking out from under the haystack base (authentic medieval dry-footing!)
    cx, cy = 0.04, 0.14
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0 + 0.25
        p0 = Vector((cx + math.cos(a) * 0.42, cy + math.sin(a) * 0.42, z_pad + 0.024))
        p1 = Vector((cx + math.cos(a) * 0.82, cy + math.sin(a) * 0.82, z_pad + 0.018))
        bm_add_cyl_between(bm_wood_dk, p0, p1, 0.040, 0.034, segs=7)

    # 2. Tall Layered Rounded Thatched Golden Haystack (5 overlapping tiers up to Z ~ 1.98!)
    _add_hay_tier(bm_hay_w, bm_hay_g, cx, cy, z_pad + 0.01, 0.50, 0.68, 0.78, 0.81, segs=24, n_tufts=14, seed=301)
    _add_hay_tier(bm_hay_g, bm_hay_p, cx, cy, 0.36, 0.90, 0.84, 0.86, 0.73, segs=24, n_tufts=16, seed=302)
    _add_hay_tier(bm_hay_p, bm_hay_g, cx, cy, 0.76, 1.28, 0.76, 0.77, 0.57, segs=22, n_tufts=14, seed=303)
    _add_hay_tier(bm_hay_w, bm_hay_p, cx, cy, 1.16, 1.62, 0.61, 0.60, 0.34, segs=20, n_tufts=12, seed=304)
    _add_hay_tier(bm_hay_g, bm_hay_p, cx, cy, 1.50, 1.94, 0.38, 0.36, 0.06, segs=18, n_tufts=10, seed=305)

    # Bound upright twisted straw topknot finial crowning the peak (Z = 1.88..2.02)
    bm_add_cyl_between(bm_hay_p, Vector((cx, cy, 1.86)), Vector((cx + 0.01, cy - 0.01, 2.02)), 0.080, 0.046, segs=8)
    # Rope tie around topknot neck
    knot_pts = [
        Vector((cx + math.cos(2.0 * math.pi * k / 10.0) * 0.070, cy + math.sin(2.0 * math.pi * k / 10.0) * 0.070, 1.92))
        for k in range(11)
    ]
    loft_tube(bm_rope, knot_pts, [0.014] * 11, segs=5, cap_start=False, cap_end=False)

    # 3. Woven Hemp Rope Ties & Weighted Wind-Anchor Cobble Stones!
    for rz, rr in [(0.84, 0.79), (1.22, 0.62), (1.55, 0.39)]:
        ring_pts = []
        for k in range(25):
            a = 2.0 * math.pi * k / 24.0
            rad_eff = rr * (1.01 + 0.025 * math.sin(a * 5.0))
            ring_pts.append(Vector((cx + math.cos(a) * rad_eff, cy + math.sin(a) * rad_eff, rz)))
        loft_tube(bm_rope, ring_pts, [0.016] * 25, segs=5, cap_start=False, cap_end=False)

    # 4 crossing vertical anchor ropes draped from crown down to tied hanging cobble stones
    for ai in range(4):
        ang = ai * (math.pi * 0.5) + 0.42
        ca, sa = math.cos(ang), math.sin(ang)
        r_pts = [
            Vector((cx + ca * 0.06, cy + sa * 0.06, 1.92)),
            Vector((cx + ca * 0.40, cy + sa * 0.40, 1.54)),
            Vector((cx + ca * 0.64, cy + sa * 0.64, 1.18)),
            Vector((cx + ca * 0.82, cy + sa * 0.82, 0.80)),
            Vector((cx + ca * 0.85, cy + sa * 0.85, 0.56)),
        ]
        loft_tube(bm_rope, r_pts, [0.015] * 5, segs=5)
        # Tied hanging counterweight river stone at the end of each anchor rope
        sp = Vector((cx + ca * 0.86, cy + sa * 0.86, 0.52))
        bm_add_icosphere(bm_stone, sp, 0.068, (1.0, 0.88, 1.12), rot_deg(0, 0, math.degrees(ang)), subdivs=1)

    # 4. Leaning Wooden Farm Ladder — Resting 100% Cleanly OUTSIDE the Front-Left Haystack Contour!
    u_lad = Vector((-0.66, -0.75, 0.0)).normalized()
    lad_bot_c = Vector((cx + u_lad.x * 1.04, cy + u_lad.y * 1.04, z_pad - 0.005))
    lad_top_c = Vector((cx + u_lad.x * 0.44, cy + u_lad.y * 0.44, 1.68))
    lad_dir = (lad_top_c - lad_bot_c).normalized()
    lad_side = lad_dir.cross(Vector((0, 0, 1))).normalized()
    half_w = 0.175
    for sgn in (-1.0, 1.0):
        bm_add_beam_between(
            bm_wood,
            lad_bot_c + lad_side * (sgn * half_w),
            lad_top_c + lad_side * (sgn * half_w),
            0.046, 0.054, bevel=0.006,
        )
    # 7 mortised wooden rungs cleanly visible from top to bottom!
    n_rungs = 7
    for ri in range(n_rungs):
        t = 0.10 + 0.80 * (ri / float(n_rungs - 1))
        rc = lad_bot_c.lerp(lad_top_c, t)
        bm_add_cyl_between(
            bm_wood,
            rc - lad_side * (half_w + 0.014),
            rc + lad_side * (half_w + 0.014),
            0.021, 0.021, segs=7,
        )

    # 5. Forged Iron-Tined Pitchfork Stuck Into the Golden Hay (Ferrule & Curved Tines Clearly Visible!)
    u_pf = Vector((0.76, -0.65, 0.0)).normalized()
    pf_ferrule = Vector((cx + u_pf.x * 0.98, cy + u_pf.y * 0.98, 0.94))
    pf_handle_end = Vector((cx + u_pf.x * 1.24, cy + u_pf.y * 1.24, 1.68))
    pf_axis = (pf_handle_end - pf_ferrule).normalized()
    pf_right = pf_axis.cross(Vector((0, 0, 1))).normalized()
    pf_up = pf_right.cross(pf_axis).normalized()

    # Tapered smooth ash handle + gleaming iron ferrule socket
    bm_add_cyl_between(bm_wood, pf_ferrule, pf_handle_end, 0.024, 0.021, segs=8)
    bm_add_cyl_between(bm_iron, pf_ferrule - pf_axis * 0.06, pf_ferrule + pf_axis * 0.07, 0.030, 0.027, segs=8)
    # Forged iron crossbar shoulder + 3 wide curved iron tines plunging visibly into the golden hay!
    bm_add_cyl_between(
        bm_iron,
        pf_ferrule - pf_axis * 0.11 - pf_right * 0.115,
        pf_ferrule - pf_axis * 0.11 + pf_right * 0.115,
        0.014, 0.014, segs=6,
    )
    for t_off in (-0.105, 0.0, +0.105):
        tine_pts = [
            pf_ferrule - pf_axis * 0.05 + pf_right * (t_off * 0.30),
            pf_ferrule - pf_axis * 0.12 + pf_right * t_off + pf_up * 0.026,
            pf_ferrule - pf_axis * 0.28 + pf_right * t_off + pf_up * 0.028,
            pf_ferrule - pf_axis * 0.46 + pf_right * (t_off * 0.92) - pf_up * 0.010,
        ]
        loft_tube(bm_iron, tine_pts, [0.013, 0.012, 0.010, 0.004], segs=5)
    # Loose tuft of hay snagged near the tine tips
    bm_add_icosphere(bm_hay_p, pf_ferrule - pf_axis * 0.26, 0.072, (1.1, 0.85, 0.55), subdivs=1)

    # 6. Bound Rectangular Hay Bale + Loose Ground Straw Tufts
    add_straw_bale(bm_hay_p, bm_rope, Vector((0.66, -0.34, z_pad - 0.004)), dims=(0.48, 0.28, 0.25), yaw_deg=-26.0, seed=310)
    # Scattered loose golden straw tufts & grass around the base perimeter
    for i in range(14):
        a = 2.0 * math.pi * i / 14.0 + rng.uniform(-0.14, 0.14)
        dist = rng.uniform(0.76, 0.96)
        tp = Vector((math.cos(a) * dist, math.sin(a) * dist, z_pad - 0.004))
        tbm = bm_hay_p if (i % 3 != 0) else bm_grass
        add_grass_tuft(tbm, tp, height=rng.uniform(0.09, 0.14), spread=0.095, blades=6, seed=320 + i)

    parts = [
        ("Hay_Earth", bm_earth, mat_earth, True),
        ("Hay_Gold", bm_hay_g, mat_hay_g, True),
        ("Hay_Warm", bm_hay_w, mat_hay_w, True),
        ("Hay_Pale", bm_hay_p, mat_hay_p, True),
        ("Hay_Rope", bm_rope, mat_rope, True),
        ("Hay_Stone", bm_stone, mat_stone, True),
        ("Hay_Wood", bm_wood, mat_wood, False),
        ("Hay_SkidWood", bm_wood_dk, mat_wood_dk, False),
        ("Hay_Iron", bm_iron, mat_iron, True),
        ("Hay_Grass", bm_grass, mat_grass, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_haystack_pitchfork", objs, mobile_target_tris=4500)


# ===========================================================================
# 4. PROP_TAVERN_TABLES_PATIO (~2.1u x 1.6u x 1.1u)
# ===========================================================================

def _add_ale_tankard(bm_body, bm_trim, bm_foam, base_pos, yaw_deg=0.0, scale=1.0):
    """Sculpt a medieval banded pewter/brass ale tankard with C-handle and creamy foam head."""
    c = Vector(base_pos)
    rm = rot_deg(0, 0, yaw_deg)
    s = scale
    segs = 12
    h = 0.145 * s
    rings = [
        (0.0, 0.056 * s),
        (0.015 * s, 0.058 * s),
        (0.075 * s, 0.050 * s),
        (h, 0.044 * s),
    ]
    v_rings = []
    for rz, rr in rings:
        v_rings.append([
            bm_body.verts.new(c + (rm @ Vector((math.cos(2.0 * math.pi * k / segs) * rr, math.sin(2.0 * math.pi * k / segs) * rr, rz))))
            for k in range(segs)
        ])
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_body.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_body.faces.new(list(reversed(v_rings[0])))
    # Recessed lip rim
    r_in = 0.036 * s
    lip_in = [
        bm_body.verts.new(c + (rm @ Vector((math.cos(2.0 * math.pi * k / segs) * r_in, math.sin(2.0 * math.pi * k / segs) * r_in, h - 0.012 * s))))
        for k in range(segs)
    ]
    for k in range(segs):
        nk = (k + 1) % segs
        bm_body.faces.new((v_rings[-1][k], v_rings[-1][nk], lip_in[nk], lip_in[k]))
    bm_body.faces.new(lip_in)

    # Raised decorative bands
    for bz, br in [(0.032 * s, 0.057 * s), (0.112 * s, 0.049 * s)]:
        pts = [
            c + (rm @ Vector((math.cos(2.0 * math.pi * k / 12.0) * br, math.sin(2.0 * math.pi * k / 12.0) * br, bz)))
            for k in range(13)
        ]
        loft_tube(bm_trim, pts, [0.0055 * s] * 13, segs=4, cap_start=False, cap_end=False)

    # Curved C-handle
    h_pts = [
        c + (rm @ Vector((0.044 * s, 0.0, 0.122 * s))),
        c + (rm @ Vector((0.088 * s, 0.0, 0.115 * s))),
        c + (rm @ Vector((0.092 * s, 0.0, 0.068 * s))),
        c + (rm @ Vector((0.054 * s, 0.0, 0.034 * s))),
    ]
    loft_tube(bm_trim, h_pts, [0.009 * s, 0.008 * s, 0.008 * s, 0.009 * s], segs=5)

    # Creamy ale foam head mounded atop the tankard
    bm_add_icosphere(bm_foam, c + (rm @ Vector((0, 0, h + 0.004 * s))), 0.039 * s, (1.0, 1.0, 0.56), rm, subdivs=1)


def _add_table_lantern(bm_brass, bm_glow, bm_wax, base_pos, yaw_deg=0.0):
    """Sculpt an ornate tabletop medieval brass candle lantern with glowing amber glass & candle!"""
    c = Vector(base_pos)
    rm = rot_deg(0, 0, yaw_deg)
    segs = 6

    # Stepped hexagonal brass pedestal base
    bm_add_cyl_between(bm_brass, c, c + Vector((0, 0, 0.026)), 0.082, 0.074, segs=6)
    bm_add_cyl_between(bm_brass, c + Vector((0, 0, 0.026)), c + Vector((0, 0, 0.046)), 0.072, 0.066, segs=6)

    # Glowing warm amber lantern glass chamber (slightly inset from corner brass mullions!)
    z_g0, z_g1 = 0.044, 0.215
    bm_add_cyl_between(bm_glow, c + Vector((0, 0, z_g0)), c + Vector((0, 0, z_g1)), 0.056, 0.062, segs=6)

    # Tiny tallow wax candle rim & bright glow accent inside (visible above base)
    bm_add_cyl_between(bm_wax, c + Vector((0, 0, z_g0)), c + Vector((0, 0, z_g0 + 0.042)), 0.024, 0.022, segs=8)

    # 6 slim vertical brass mullions framing the glass panels (proud outside glass!)
    for k in range(segs):
        a = 2.0 * math.pi * k / float(segs) + math.radians(yaw_deg)
        p0 = c + Vector((math.cos(a) * 0.064, math.sin(a) * 0.064, z_g0 - 0.004))
        p1 = c + Vector((math.cos(a) * 0.071, math.sin(a) * 0.071, z_g1 + 0.006))
        bm_add_cyl_between(bm_brass, p0, p1, 0.0075, 0.0075, segs=5)

    # Upper brass cornice + vented domed chimney hood + finial
    bm_add_cyl_between(bm_brass, c + Vector((0, 0, z_g1)), c + Vector((0, 0, z_g1 + 0.022)), 0.082, 0.078, segs=6)
    bm_add_cyl_between(bm_brass, c + Vector((0, 0, z_g1 + 0.022)), c + Vector((0, 0, z_g1 + 0.078)), 0.072, 0.032, segs=6)
    bm_add_cyl_between(bm_brass, c + Vector((0, 0, z_g1 + 0.078)), c + Vector((0, 0, z_g1 + 0.102)), 0.034, 0.018, segs=6)

    # Arched brass carry ring atop finial (reaching Z ~ +0.36 above tabletop -> ~1.09 total!)
    r_pts = []
    for k in range(11):
        a = -math.pi * 0.15 + math.pi * 1.30 * (k / 10.0)
        p = Vector((math.cos(a) * 0.036, 0.0, z_g1 + 0.118 + math.sin(a) * 0.036))
        r_pts.append(c + (rm @ p))
    loft_tube(bm_brass, r_pts, [0.0065] * 11, segs=5)


def build_prop_tavern_tables_patio():
    clear_scene()
    rng = random.Random(2104)
    objs = []

    mat_bed = make_pbr_mat("Tav_MortarBed", "#4c4842", roughness=0.90, mobile_mat_type=0)
    mat_flag_a = make_pbr_mat("Tav_FlagA", "#868176", roughness=0.84, mobile_mat_type=0)
    mat_flag_b = make_pbr_mat("Tav_FlagB", "#6f6b63", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Tav_Oak", "#573923", roughness=0.80, mobile_mat_type=0)
    mat_oak_lt = make_pbr_mat("Tav_OakLight", "#6f4b2f", roughness=0.80, mobile_mat_type=0)
    mat_pewter = make_pbr_mat("Tav_Pewter", "#7b8087", metallic=0.72, roughness=0.38, mobile_mat_type=1)
    mat_brass = make_pbr_mat("Tav_Brass", "#d4a13a", metallic=0.78, roughness=0.32, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Tav_LanternGlow", "#f5a524", roughness=0.26, emission_hex="#f59e0b", emission_strength=3.0, mobile_mat_type=3)
    mat_foam = make_pbr_mat("Tav_AleFoam", "#ede3c8", roughness=0.85, mobile_mat_type=0)
    mat_bread = make_pbr_mat("Tav_BreadCrust", "#b36b2c", roughness=0.84, mobile_mat_type=0)
    mat_crumb = make_pbr_mat("Tav_BreadCrumb", "#e2cfa6", roughness=0.86, mobile_mat_type=0)
    mat_cheese_r = make_pbr_mat("Tav_CheeseRind", "#d4982a", roughness=0.78, mobile_mat_type=0)
    mat_cheese_i = make_pbr_mat("Tav_CheeseIn", "#f0d473", roughness=0.76, mobile_mat_type=0)
    mat_clay = make_pbr_mat("Tav_ClayJug", "#9e4d30", roughness=0.74, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Tav_Iron", "#3a3d42", metallic=0.74, roughness=0.42, mobile_mat_type=1)
    mat_moss = make_pbr_mat("Tav_Moss", "#4e6434", roughness=0.88, mobile_mat_type=0)

    bm_bed = bmesh.new()
    bm_flag_a = bmesh.new()
    bm_flag_b = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_lt = bmesh.new()
    bm_pewter = bmesh.new()
    bm_brass = bmesh.new()
    bm_glow = bmesh.new()
    bm_foam = bmesh.new()
    bm_bread = bmesh.new()
    bm_crumb = bmesh.new()
    bm_cheese_r = bmesh.new()
    bm_cheese_i = bmesh.new()
    bm_clay = bmesh.new()
    bm_iron = bmesh.new()
    bm_moss = bmesh.new()

    # 1. Beveled Courtyard Flagstone Slab Pad (2.08 x 1.58, Z = 0..0.072)
    z_bed = 0.048
    z_top = 0.068
    bm_add_chamfer_box(bm_bed, Vector((0.0, 0.0, z_bed * 0.5)), (2.06, 1.56, z_bed), bevel=0.016)
    # 5 x 4 staggered hand-laid limestone flagstones
    nx, ny = 5, 4
    fw = 1.94 / float(nx)
    fd = 1.44 / float(ny)
    for ri in range(ny):
        py = -0.72 + (ri + 0.5) * fd
        stag = (fw * 0.28) if (ri % 2 == 1) else 0.0
        for ci in range(nx):
            px = -0.97 + (ci + 0.5) * fw + stag
            if px > 0.88:
                continue
            tbm = bm_flag_a if ((ri + ci) % 2 == 0) else bm_flag_b
            bm_add_chamfer_box(
                tbm,
                Vector((px + rng.uniform(-0.008, 0.008), py + rng.uniform(-0.008, 0.008), z_bed + 0.010)),
                (fw * rng.uniform(0.88, 0.94), fd * rng.uniform(0.86, 0.94), 0.024),
                rot_deg(0, 0, rng.uniform(-2.0, 2.0)),
                bevel=0.006,
            )

    # 2. Sturdy Oak Plank Trestle Tavern Table (1.54 x 0.72, top surface Z = 0.735)
    z_tbl = 0.735
    tbl_len = 1.54
    tbl_w = 0.72
    plank_h = 0.052

    # Heavy trestle legs at x = -0.54 and +0.54
    for sx in (-0.54, +0.54):
        # Wide floor foot runner grounded solidly on flagstones
        bm_add_chamfer_box(bm_oak, Vector((sx, 0.0, z_top + 0.036)), (0.095, 0.66, 0.072), bevel=0.010)
        # Upper top bolster supporting tabletop planks
        bm_add_chamfer_box(bm_oak, Vector((sx, 0.0, z_tbl - plank_h - 0.035)), (0.090, 0.64, 0.070), bevel=0.009)
        # Twin angled A-trestle leg struts per end
        for sy in (-1.0, 1.0):
            bm_add_beam_between(
                bm_oak,
                Vector((sx, sy * 0.24, z_top + 0.055)),
                Vector((sx, sy * 0.14, z_tbl - plank_h - 0.04)),
                0.074, 0.078, bevel=0.008,
            )
    # Heavy mortised lower stretcher beam with protruding wooden wedge pegs!
    bm_add_chamfer_box(bm_oak, Vector((0.0, 0.0, z_top + 0.20)), (1.28, 0.068, 0.088), bevel=0.009)
    for sx in (-0.61, +0.61):
        bm_add_chamfer_box(bm_oak_lt, Vector((sx, 0.0, z_top + 0.205)), (0.026, 0.026, 0.135), rot_deg(0, 8.0 * math.copysign(1, sx), 0), bevel=0.004)

    # 4 thick chamfered oak tabletop planks with crisp dark seams + iron cleat studs
    n_pl = 4
    pw = tbl_w / float(n_pl)
    for pi in range(n_pl):
        py = -tbl_w * 0.5 + (pi + 0.5) * pw
        tbm = bm_oak_lt if (pi % 2 == 0) else bm_oak
        bm_add_chamfer_box(tbm, Vector((0.0, py, z_tbl - plank_h * 0.5)), (tbl_len, pw * 0.94, plank_h), bevel=0.008)
        for sx in (-0.54, +0.54):
            bm_add_icosphere(bm_iron, Vector((sx, py, z_tbl + 0.002)), 0.011, (1.0, 1.0, 0.45), subdivs=1)

    # 3. Twin Sturdy Oak Benches Flanking the Table (y = -0.56 and y = +0.56)
    def add_bench(cy, yaw_d):
        bc = Vector((0.0, cy, z_top))
        brm = rot_deg(0, 0, yaw_d)
        def bw(p):
            return bc + (brm @ Vector(p))
        seat_z = 0.365
        # 2-plank bench seat
        for s_off in (-0.072, +0.072):
            bm_add_chamfer_box(bm_oak_lt, bw((0.0, s_off, seat_z - 0.022)), (1.42, 0.134, 0.044), brm, bevel=0.007)
        # Splayed trestle leg pairs at x = ±0.50
        for sx in (-0.50, +0.50):
            bm_add_chamfer_box(bm_oak, bw((sx, 0.0, seat_z - 0.062)), (0.068, 0.25, 0.042), brm, bevel=0.006)
            for sy in (-1.0, 1.0):
                bm_add_beam_between(bm_oak, bw((sx, sy * 0.14, 0.0)), bw((sx, sy * 0.08, seat_z - 0.05)), 0.052, 0.052, bevel=0.006)
        # Central bench stretcher rail
        bm_add_chamfer_box(bm_oak, bw((0.0, 0.0, 0.145)), (1.06, 0.046, 0.058), brm, bevel=0.006)

    add_bench(-0.56, 3.2)   # front bench slightly askew for lived-in tavern feel
    add_bench(+0.56, -1.8)  # rear bench

    # 4. Tabletop Cozy Tavern Feast & Warm Glowing Brass Candle Lantern (resting cleanly at Z = z_tbl!)
    # (a) Glowing Brass Candle Lantern (center-back-left)
    _add_table_lantern(bm_brass, bm_glow, bm_foam, Vector((-0.14, +0.08, z_tbl)), yaw_deg=18.0)

    # (b) 3 Ale Tankards (2 pewter with brass bands, 1 burnished brass!)
    _add_ale_tankard(bm_pewter, bm_brass, bm_foam, Vector((-0.44, -0.18, z_tbl)), yaw_deg=-42.0, scale=1.02)
    _add_ale_tankard(bm_brass, bm_pewter, bm_foam, Vector((+0.20, +0.18, z_tbl)), yaw_deg=135.0, scale=0.96)
    _add_ale_tankard(bm_pewter, bm_brass, bm_foam, Vector((+0.58, -0.16, z_tbl)), yaw_deg=-118.0, scale=1.00)

    # (c) Oak Trencher Platter with Crusty Round Country Bread Loaf, Cut Slices & Bread Knife
    tr_c = Vector((0.36, -0.04, z_tbl))
    tr_rm = rot_deg(0, 0, -14.0)
    bm_add_chamfer_box(bm_oak, tr_c + (tr_rm @ Vector((0, 0, 0.011))), (0.36, 0.25, 0.022), tr_rm, bevel=0.006)
    # Domed golden-brown country boule loaf
    loaf_c = tr_c + (tr_rm @ Vector((-0.045, 0.01, 0.020)))
    bm_add_icosphere(bm_bread, loaf_c + Vector((0, 0, 0.024)), 0.098, (1.05, 0.94, 0.66), tr_rm, subdivs=2)
    # 3 crisp crust score slash ridges atop the boule
    for sc_x in (-0.036, 0.0, +0.036):
        bm_add_chamfer_box(bm_crumb, loaf_c + (tr_rm @ Vector((sc_x, 0.0, 0.080))), (0.012, 0.095, 0.010), tr_rm @ rot_deg(0, 0, 22.0), bevel=0.003)
    # 2 cut bread slices leaning beside the loaf
    for si, sx in enumerate((0.085, 0.118)):
        sl_p = tr_c + (tr_rm @ Vector((sx, 0.01, 0.056)))
        sl_r = tr_rm @ rot_deg(0, -18.0 - si * 8.0, 0)
        bm_add_chamfer_box(bm_crumb, sl_p, (0.018, 0.125, 0.072), sl_r, bevel=0.005)
        bm_add_chamfer_box(bm_bread, sl_p + (sl_r @ Vector((0, 0, 0.036))), (0.021, 0.130, 0.012), sl_r, bevel=0.004)
    # Small forged iron bread knife resting on the front rim of the trencher
    kn_c = tr_c + (tr_rm @ Vector((0.02, -0.095, 0.028)))
    bm_add_chamfer_box(bm_iron, kn_c + (tr_rm @ Vector((-0.045, 0, 0))), (0.125, 0.022, 0.006), tr_rm, bevel=0.002)
    bm_add_chamfer_box(bm_oak_lt, kn_c + (tr_rm @ Vector((+0.058, 0, 0.004))), (0.085, 0.022, 0.018), tr_rm, bevel=0.005)

    # (d) Waxed Golden Cheese Wheel with Neat Cut Wedge! (front-center)
    ch_c = Vector((-0.06, -0.17, z_tbl))
    ch_r = 0.092
    ch_h = 0.062
    # Main 300-degree cheese wheel (start angle 30° to 330°)
    n_arc = 12
    a0, a1 = math.radians(28.0), math.radians(332.0)
    bot_v = [bm_cheese_r.verts.new(ch_c)]
    top_v = [bm_cheese_r.verts.new(ch_c + Vector((0, 0, ch_h)))]
    for k in range(n_arc + 1):
        a = a0 + (a1 - a0) * (k / float(n_arc))
        bot_v.append(bm_cheese_r.verts.new(ch_c + Vector((math.cos(a) * ch_r, math.sin(a) * ch_r, 0.0))))
        top_v.append(bm_cheese_r.verts.new(ch_c + Vector((math.cos(a) * ch_r, math.sin(a) * ch_r, ch_h))))
    for k in range(1, n_arc + 1):
        bm_cheese_r.faces.new((bot_v[k], bot_v[k + 1], top_v[k + 1], top_v[k]))
    bm_cheese_r.faces.new(list(reversed(bot_v)))
    bm_cheese_r.faces.new(top_v)
    # Exposed creamy pale-yellow cut interior walls (proud by 0.002!)
    for ang in (a0, a1):
        p_in0 = ch_c + Vector((0, 0, 0.001))
        p_in1 = ch_c + Vector((0, 0, ch_h - 0.001))
        p_out0 = ch_c + Vector((math.cos(ang) * ch_r, math.sin(ang) * ch_r, 0.001))
        p_out1 = ch_c + Vector((math.cos(ang) * ch_r, math.sin(ang) * ch_r, ch_h - 0.001))
        vs = [bm_cheese_i.verts.new(p) for p in (p_in0, p_out0, p_out1, p_in1)]
        bm_cheese_i.faces.new(vs if ang == a0 else list(reversed(vs)))
    # Separate cut 55° cheese wedge resting right beside the wheel!
    w_c = ch_c + Vector((0.075, -0.025, 0.0))
    wa0, wa1 = math.radians(-30.0), math.radians(24.0)
    wb = [bm_cheese_i.verts.new(w_c)]
    wt = [bm_cheese_i.verts.new(w_c + Vector((0, 0, ch_h)))]
    for k in range(4):
        a = wa0 + (wa1 - wa0) * (k / 3.0)
        wb.append(bm_cheese_i.verts.new(w_c + Vector((math.cos(a) * ch_r, math.sin(a) * ch_r, 0.0))))
        wt.append(bm_cheese_i.verts.new(w_c + Vector((math.cos(a) * ch_r, math.sin(a) * ch_r, ch_h))))
    for k in range(1, 4):
        bm_cheese_i.faces.new((wb[k], wb[k + 1], wt[k + 1], wt[k]))
    bm_cheese_i.faces.new((wb[0], wb[1], wt[1], wt[0]))
    bm_cheese_i.faces.new((wb[4], wb[0], wt[0], wt[4]))
    bm_cheese_i.faces.new(list(reversed(wb)))
    bm_cheese_i.faces.new(wt)

    # (e) Glazed Terracotta Tavern Wine Pitcher (left end of table)
    jug_c = Vector((-0.56, +0.12, z_tbl))
    jug_rm = rot_deg(0, 0, -28.0)
    j_segs = 12
    j_prof = [(0.0, 0.056), (0.045, 0.082), (0.115, 0.088), (0.175, 0.046), (0.220, 0.036), (0.248, 0.048)]
    jv = []
    for rz, rr in j_prof:
        jv.append([
            bm_clay.verts.new(jug_c + (jug_rm @ Vector((math.cos(2.0 * math.pi * k / j_segs) * rr, math.sin(2.0 * math.pi * k / j_segs) * rr, rz))))
            for k in range(j_segs)
        ])
    for ri in range(len(jv) - 1):
        ra, rb = jv[ri], jv[ri + 1]
        for k in range(j_segs):
            nk = (k + 1) % j_segs
            bm_clay.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_clay.faces.new(list(reversed(jv[0])))
    bm_clay.faces.new(jv[-1])
    # Curved pitcher handle
    jh_pts = [
        jug_c + (jug_rm @ Vector((0.038, 0.0, 0.228))),
        jug_c + (jug_rm @ Vector((0.105, 0.0, 0.215))),
        jug_c + (jug_rm @ Vector((0.118, 0.0, 0.145))),
        jug_c + (jug_rm @ Vector((0.082, 0.0, 0.105))),
    ]
    loft_tube(bm_clay, jh_pts, [0.011, 0.010, 0.010, 0.012], segs=5)

    # Subtle moss tufts tucked into flagstone pad corners
    for mx, my in [(-0.96, -0.70), (0.95, -0.71), (-0.95, 0.70), (0.96, 0.69)]:
        add_grass_tuft(bm_moss, Vector((mx, my, z_bed)), height=0.075, spread=0.06, blades=5, seed=rng.randint(1, 999))

    parts = [
        ("Tav_MortarBed", bm_bed, mat_bed, False),
        ("Tav_FlagA", bm_flag_a, mat_flag_a, False),
        ("Tav_FlagB", bm_flag_b, mat_flag_b, False),
        ("Tav_Oak", bm_oak, mat_oak, False),
        ("Tav_OakLight", bm_oak_lt, mat_oak_lt, False),
        ("Tav_Pewter", bm_pewter, mat_pewter, True),
        ("Tav_Brass", bm_brass, mat_brass, True),
        ("Tav_LanternGlow", bm_glow, mat_glow, True),
        ("Tav_AleFoam", bm_foam, mat_foam, True),
        ("Tav_BreadCrust", bm_bread, mat_bread, True),
        ("Tav_BreadCrumb", bm_crumb, mat_crumb, True),
        ("Tav_CheeseRind", bm_cheese_r, mat_cheese_r, False),
        ("Tav_CheeseIn", bm_cheese_i, mat_cheese_i, False),
        ("Tav_ClayJug", bm_clay, mat_clay, True),
        ("Tav_Iron", bm_iron, mat_iron, True),
        ("Tav_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_tavern_tables_patio", objs, mobile_target_tris=4500)


# ===========================================================================
# 5. PROP_LIVESTOCK_CHICKENS_PIGS (~2.0u x 1.6u x 0.9u)
# ===========================================================================

def _build_spotted_pig(center_ground, yaw_deg, mat_pink, mat_spot, mat_hoof, mat_eye):
    """
    Sculpt a plump medieval pink-brown spotted pig with seamless multi-material coat spots
    (ZERO Z-fighting!), snout with nostrils, floppy ears, 4 grounded legs & curly tail!
    Returns list of Blender objects.
    """
    c = Vector(center_ground)
    rm = rot_deg(0, 0, yaw_deg)
    def pw(p):
        return c + (rm @ Vector(p))

    objs = []
    # Main pig body + head + snout + ears + legs in one multi-material smooth mesh (slot 0=pink, 1=brown spot)
    bm = bmesh.new()

    # 1. Plump oval lofted torso + smooth rounded pig cranium + cute upturned snout
    stations = [
        # (x, z_center, rad_y, rad_z)
        (-0.34, 0.34, 0.05, 0.05),   # rump tip
        (-0.29, 0.35, 0.13, 0.13),   # rear ham
        (-0.22, 0.36, 0.172, 0.165), # mid ham
        (-0.12, 0.36, 0.192, 0.182), # rear barrel
        (-0.02, 0.35, 0.198, 0.188), # plump belly
        (+0.08, 0.35, 0.192, 0.184), # mid ribs
        (+0.18, 0.36, 0.175, 0.172), # shoulders
        (+0.27, 0.37, 0.148, 0.146), # sturdy neck
        (+0.36, 0.40, 0.142, 0.138), # round plump pig cranium/cheeks
        (+0.44, 0.39, 0.118, 0.112), # cute broad forehead
        (+0.49, 0.37, 0.092, 0.084), # smooth upper snout taper
        (+0.54, 0.36, 0.068, 0.058), # snout collar
        (+0.58, 0.36, 0.054, 0.046), # upturned snout rim
        (+0.60, 0.36, 0.048, 0.040), # flat oval nose disc
    ]
    segs = 18
    v_rings = []
    for sx, sz, ry, rz in stations:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            ly = math.cos(a) * ry
            lz = math.sin(a) * rz
            ring.append(bm.verts.new(pw((sx, ly, sz + lz))))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(v_rings[0])))
    bm.faces.new(v_rings[-1])

    # Smooth organic contoured brown coat spots hugging the pig torso cleanly (+0.008 proud, ZERO stair-stepping!)
    def _eval_torso(x_q):
        if x_q <= stations[0][0]:
            return stations[0][1], stations[0][2], stations[0][3]
        if x_q >= stations[-1][0]:
            return stations[-1][1], stations[-1][2], stations[-1][3]
        for i in range(len(stations) - 1):
            x0, z0, ry0, rz0 = stations[i]
            x1, z1, ry1, rz1 = stations[i + 1]
            if x0 <= x_q <= x1:
                t = (x_q - x0) / max(1e-5, x1 - x0)
                return z0 + (z1 - z0) * t, ry0 + (ry1 - ry0) * t, rz0 + (rz1 - rz0) * t
        return 0.36, 0.18, 0.18

    bm_spot = bmesh.new()
    # Each spot: (center_x, center_angle_rad, half_len_x, half_ang_rad)
    spot_specs = [
        (-0.16, math.radians(118.0), 0.115, 0.68),  # big round left-rump saddle spot
        (+0.05, math.radians(52.0),  0.125, 0.72),  # big round right-back spot
        (-0.02, math.radians(168.0), 0.080, 0.45),  # charming lower left-flank spot
        (+0.18, math.radians(115.0), 0.075, 0.50),  # shoulder spot
        (-0.22, math.radians(32.0),  0.085, 0.52),  # rear right ham spot
    ]
    for scx, sca, hrx, hra in spot_specs:
        # Build a smooth 2-ring domed circular patch conforming tightly to the lofted pig contour!
        p_segs = 14
        sz_c, ry_c, rz_c = _eval_torso(scx)
        vc = bm_spot.verts.new(pw((scx, math.cos(sca) * (ry_c + 0.011), sz_c + math.sin(sca) * (rz_c + 0.011))))
        r_mid, r_out = [], []
        for k in range(p_segs):
            a = 2.0 * math.pi * k / float(p_segs)
            ca, sa = math.cos(a), math.sin(a)
            for frac, lift, dst in ((0.58, 0.009, r_mid), (1.0, 0.002, r_out)):
                px = scx + ca * hrx * frac
                pa = sca + sa * hra * frac
                sz_p, ry_p, rz_p = _eval_torso(px)
                dst.append(bm_spot.verts.new(pw((px, math.cos(pa) * (ry_p + lift), sz_p + math.sin(pa) * (rz_p + lift)))))
        for k in range(p_segs):
            nk = (k + 1) % p_segs
            bm_spot.faces.new((vc, r_mid[k], r_mid[nk]))
            bm_spot.faces.new((r_mid[k], r_out[k], r_out[nk], r_mid[nk]))

    # 2. Twin Cute Perky-Floppy Forward-Tipped Pig Ears (mostly pink, one cute brown-tipped ear!)
    for sy in (-1.0, 1.0):
        e_pts = [
            pw((0.35, sy * 0.095, 0.500)),
            pw((0.39, sy * 0.145, 0.545)),
            pw((0.44, sy * 0.142, 0.505)),
            pw((0.47, sy * 0.115, 0.470)),
        ]
        target_ear_bm = bm_spot if (sy > 0) else bm
        loft_tube(target_ear_bm, e_pts, [0.034, 0.042, 0.032, 0.015], segs=6, aspect_x=0.42, aspect_y=1.12)

    # 3. Four Sturdy Tapered Legs grounded cleanly to Z = 0
    leg_coords = [
        (-0.20, -0.095), (-0.20, +0.095),
        (+0.18, -0.090), (+0.18, +0.090),
    ]
    bm_hoof = bmesh.new()
    for lx, ly in leg_coords:
        bm_add_cyl_between(bm, pw((lx, ly, 0.26)), pw((lx, ly, 0.065)), 0.054, 0.036, segs=8)
        bm_add_cyl_between(bm_hoof, pw((lx, ly, 0.072)), pw((lx + 0.008, ly, -0.004)), 0.037, 0.033, segs=8)

    # 4. Cute Curled Corkscrew Pig Tail!
    tail_pts = []
    for k in range(11):
        t = k / 10.0
        a = t * 2.2 * math.pi
        tx = -0.33 - 0.075 * t + 0.014 * math.sin(a)
        ty = 0.030 * math.cos(a) * (0.4 + 0.6 * t)
        tz = 0.395 + 0.030 * math.sin(a) * (0.4 + 0.6 * t) + 0.025 * t
        tail_pts.append(pw((tx, ty, tz)))
    loft_tube(bm, tail_pts, [0.016 * (1.0 - 0.45 * k / 10.0) for k in range(11)], segs=5)

    objs.append(make_bmesh_obj("Liv_PigBody", bm, mat_pink, smooth=True))
    objs.append(make_bmesh_obj("Liv_PigSpots", bm_spot, mat_spot, smooth=True))

    # Dark eyes + twin nostrils on upturned nose disc
    bm_eye = bmesh.new()
    for sy in (-1.0, 1.0):
        bm_add_icosphere(bm_eye, pw((0.445, sy * 0.098, 0.432)), 0.016, (1.0, 1.0, 1.0), subdivs=1)
        bm_add_icosphere(bm_eye, pw((0.604, sy * 0.018, 0.362)), 0.011, (0.7, 1.0, 1.2), subdivs=1)
    objs.append(make_bmesh_obj("Liv_PigHooves", bm_hoof, mat_hoof, True))
    objs.append(make_bmesh_obj("Liv_PigEyes", bm_eye, mat_eye, True))
    return objs


def _add_chicken(bm_body, bm_comb, bm_beak, bm_eye, base_pos, yaw_deg=0.0, pose="alert", scale=1.0):
    """
    Sculpt a charming plump medieval village chicken (pecking, alert, or perched pose!)
    with teardrop body, side wings, fanned tail, curved neck, red comb/wattle, beak & grounded legs.
    """
    c = Vector(base_pos)
    rm = rot_deg(0, 0, yaw_deg)
    s = scale
    pitch = math.radians(32.0) if pose == "pecking" else math.radians(-6.0)
    rm_b = rm @ Matrix.Rotation(pitch, 3, "Y")

    def bw(p):
        return c + Vector((0, 0, 0.145 * s)) + (rm_b @ (Vector(p) * s))

    def gw(p):
        return c + (rm @ (Vector(p) * s))

    # 1. Plump teardrop hen torso (local +X = chest/front, -X = tail)
    bm_add_icosphere(bm_body, bw((0.0, 0.0, 0.0)), 0.095 * s, (1.28, 0.88, 0.96), rm_b, subdivs=2)

    # Tucked side wings
    for sy in (-1.0, 1.0):
        bm_add_icosphere(bm_body, bw((-0.01, sy * 0.072, 0.005)), 0.068 * s, (1.18, 0.36, 0.72), rm_b @ rot_deg(0, 8.0, -sy * 10.0), subdivs=1)

    # Fanned upright tail feathers
    for ti, ty in enumerate((-0.024, 0.0, +0.024)):
        tz_off = 0.015 if ti == 1 else 0.0
        bm_add_chamfer_box(
            bm_body,
            bw((-0.125, ty, 0.068 + tz_off)),
            (0.088 * s, 0.022 * s, 0.078 * s),
            rm_b @ rot_deg(ty * 140.0, -34.0, 0.0),
            bevel=0.008 * s,
        )

    # 2. Curved neck + round head
    if pose == "pecking":
        neck_pts = [bw((0.075, 0.0, 0.035)), bw((0.145, 0.0, 0.020)), bw((0.185, 0.0, -0.028))]
        head_p = bw((0.195, 0.0, -0.042))
        beak_dir = (rm_b @ Vector((0.85, 0.0, -0.55))).normalized()
        comb_up = (rm_b @ Vector((0.35, 0.0, 0.92))).normalized()
    else:
        neck_pts = [bw((0.072, 0.0, 0.035)), bw((0.098, 0.0, 0.105)), bw((0.112, 0.0, 0.155))]
        head_p = bw((0.118, 0.0, 0.168))
        beak_dir = (rm_b @ Vector((1.0, 0.0, -0.10))).normalized()
        comb_up = (rm_b @ Vector((0.0, 0.0, 1.0))).normalized()

    loft_tube(bm_body, neck_pts, [0.052 * s, 0.038 * s, 0.034 * s], segs=7)
    bm_add_icosphere(bm_body, head_p, 0.044 * s, (1.08, 0.92, 0.98), rm_b, subdivs=1)

    # Sharp golden-yellow beak + bright red scalloped comb & twin wattles + bead eyes
    bm_add_cyl_between(bm_beak, head_p + beak_dir * (0.032 * s), head_p + beak_dir * (0.082 * s), 0.017 * s, 0.003 * s, segs=6)
    for ci, cf in enumerate((-0.015, 0.0, 0.016)):
        cp = head_p + comb_up * ((0.044 + (0.010 if ci == 1 else 0.0)) * s) + beak_dir * (cf * s)
        bm_add_icosphere(bm_comb, cp, 0.016 * s, (1.0, 0.45, 1.15), rm_b, subdivs=1)
    # Wattle under beak
    bm_add_icosphere(bm_comb, head_p + beak_dir * (0.028 * s) - comb_up * (0.032 * s), 0.014 * s, (0.9, 0.65, 1.1), rm_b, subdivs=1)
    # Dark bead eyes
    side_v = (rm_b @ Vector((0, 1, 0))).normalized()
    for sy in (-1.0, 1.0):
        bm_add_icosphere(bm_eye, head_p + beak_dir * (0.018 * s) + side_v * (sy * 0.036 * s) + comb_up * (0.010 * s), 0.009 * s, (1, 1, 1), subdivs=1)

    # 3. Grounded twin yellow legs + 3-toed chicken feet!
    for sy in (-0.036, +0.036):
        top_leg = gw((0.00, sy, 0.11))
        ankle = gw((-0.01, sy, 0.012))
        bm_add_cyl_between(bm_beak, top_leg, ankle, 0.012 * s, 0.009 * s, segs=5)
        for ta in (-0.42, 0.0, +0.42):
            toe_end = ankle + (rm @ Vector((math.cos(ta) * 0.042 * s, math.sin(ta) * 0.042 * s, -0.006 * s)))
            bm_add_cyl_between(bm_beak, ankle, toe_end, 0.007 * s, 0.004 * s, segs=4)


def build_prop_livestock_chickens_pigs():
    clear_scene()
    rng = random.Random(2105)
    objs = []

    mat_earth = make_pbr_mat("Liv_Earth", "#524333", roughness=0.90, mobile_mat_type=0)
    mat_mud = make_pbr_mat("Liv_Mud", "#3a2d22", roughness=0.72, mobile_mat_type=0)
    mat_hay = make_pbr_mat("Liv_Straw", "#cfa548", roughness=0.88, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Liv_Rope", "#7e643e", roughness=0.90, mobile_mat_type=0)
    mat_wood = make_pbr_mat("Liv_FenceWood", "#5d432c", roughness=0.86, mobile_mat_type=0)
    mat_trough = make_pbr_mat("Liv_TroughWood", "#6d4e31", roughness=0.84, mobile_mat_type=0)
    mat_slop = make_pbr_mat("Liv_SlopMash", "#8b6d43", roughness=0.68, mobile_mat_type=0)
    mat_pig_pink = make_pbr_mat("Liv_PigPink", "#d89c8c", roughness=0.78, mobile_mat_type=0)
    mat_pig_spot = make_pbr_mat("Liv_PigSpot", "#634130", roughness=0.82, mobile_mat_type=0)
    mat_hoof = make_pbr_mat("Liv_HoofDark", "#2b2725", roughness=0.72, mobile_mat_type=0)
    mat_eye = make_pbr_mat("Liv_EyeDark", "#1b1a1c", roughness=0.28, mobile_mat_type=0)
    mat_hen_br = make_pbr_mat("Liv_HenBrown", "#9e5c30", roughness=0.84, mobile_mat_type=0)
    mat_hen_wh = make_pbr_mat("Liv_HenWhite", "#e4dcc8", roughness=0.84, mobile_mat_type=0)
    mat_hen_ru = make_pbr_mat("Liv_HenRusset", "#b44a24", roughness=0.84, mobile_mat_type=0)
    mat_comb = make_pbr_mat("Liv_CombRed", "#c62a28", roughness=0.74, mobile_mat_type=0)
    mat_beak = make_pbr_mat("Liv_BeakGold", "#dfa028", roughness=0.76, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Liv_Grass", "#536933", roughness=0.86, mobile_mat_type=0)

    bm_earth = bmesh.new()
    bm_mud = bmesh.new()
    bm_hay = bmesh.new()
    bm_rope = bmesh.new()
    bm_wood = bmesh.new()
    bm_trough = bmesh.new()
    bm_slop = bmesh.new()
    bm_hen_br = bmesh.new()
    bm_hen_wh = bmesh.new()
    bm_hen_ru = bmesh.new()
    bm_comb = bmesh.new()
    bm_beak = bmesh.new()
    bm_eye = bmesh.new()
    bm_grass = bmesh.new()

    # 1. Grounded Straw-and-Earth Barnyard Pad (1.96 x 1.54, Z = 0..0.055)
    z_pad = 0.055
    add_organic_pad(bm_earth, 0.0, 0.0, 0.98, 0.77, height=z_pad, segs=30, seed=51, squarish=0.32)
    # Damp mud patch beneath pig & trough (proud by 0.008)
    bm_add_icosphere(bm_mud, Vector((0.08, -0.06, z_pad - 0.002)), 0.44, (1.18, 0.82, 0.032), rot_deg(0, 0, -14.0), subdivs=2)

    # 2. Low Rustic Split-Rail Barnyard Fence Corner framing Back-Left (+Y/-X, H ~ 0.88u!)
    f_posts = [(-0.82, 0.06, 0.80), (-0.82, 0.58, 0.86), (-0.12, 0.60, 0.82)]
    for px, py, ph in f_posts:
        bm_add_chamfer_box(bm_wood, Vector((px, py, z_pad + ph * 0.5 - 0.01)), (0.095, 0.095, ph), rot_deg(rng.uniform(-2, 2), rng.uniform(-2, 2), rng.uniform(-5, 5)), bevel=0.012)
    # 2 horizontal split rails connecting the fence posts
    for rz in (0.36, 0.66):
        bm_add_beam_between(bm_wood, Vector((-0.82, 0.00, rz)), Vector((-0.82, 0.63, rz + 0.02)), 0.052, 0.072, bevel=0.008)
        bm_add_beam_between(bm_wood, Vector((-0.86, 0.59, rz + 0.02)), Vector((-0.06, 0.60, rz)), 0.052, 0.072, bevel=0.008)

    # 3. Sculpted Plump Pink-Brown Spotted Medieval Pig!
    objs.extend(_build_spotted_pig(
        Vector((-0.24, -0.02, z_pad)),
        yaw_deg=-16.0,
        mat_pink=mat_pig_pink,
        mat_spot=mat_pig_spot,
        mat_hoof=mat_hoof,
        mat_eye=mat_eye,
    ))

    # 4. Wooden Slop Trough Filled with Mash Right in Front of the Pig's Snout!
    tr_c = Vector((0.52, -0.18, z_pad))
    tr_rm = rot_deg(0, 0, -18.0)
    def tw(p):
        return tr_c + (tr_rm @ Vector(p))

    t_len = 0.62
    # Slanted V/trapezoidal oak planks
    bm_add_chamfer_box(bm_trough, tw((0.0, 0.0, 0.065)), (t_len, 0.14, 0.032), tr_rm, bevel=0.005)
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_trough, tw((0.0, sy * 0.105, 0.145)), (t_len, 0.032, 0.175), tr_rm @ rot_deg(-sy * 26.0, 0, 0), bevel=0.005)
    # Solid end boards + sturdy X-frame end legs grounding trough firmly
    for sx in (-t_len * 0.46, +t_len * 0.46):
        bm_add_chamfer_box(bm_trough, tw((sx, 0.0, 0.135)), (0.036, 0.27, 0.165), tr_rm, bevel=0.005)
        bm_add_beam_between(bm_wood, tw((sx, -0.15, 0.0)), tw((sx, +0.13, 0.21)), 0.038, 0.038, bevel=0.005)
        bm_add_beam_between(bm_wood, tw((sx, +0.15, 0.0)), tw((sx, -0.13, 0.21)), 0.038, 0.038, bevel=0.005)
    # Chunky mash/slop filling inside the trough
    bm_add_chamfer_box(bm_slop, tw((0.0, 0.0, 0.155)), (t_len - 0.06, 0.19, 0.075), tr_rm, bevel=0.018)
    for mx in (-0.16, -0.02, 0.14):
        bm_add_icosphere(bm_slop, tw((mx, rng.uniform(-0.03, 0.03), 0.192)), 0.036, (1.2, 0.9, 0.55), tr_rm, subdivs=1)

    # 5. Bound Golden Straw Bales (Back-Right) + Scattered Loose Straw Tufts
    add_straw_bale(bm_hay, bm_rope, Vector((0.50, 0.36, z_pad - 0.004)), dims=(0.54, 0.32, 0.29), yaw_deg=-16.0, seed=501)
    add_straw_bale(bm_hay, bm_rope, Vector((0.06, 0.42, z_pad - 0.004)), dims=(0.38, 0.26, 0.22), yaw_deg=24.0, seed=502)

    # 6. Three Charming Pecking Brown & White Chickens!
    # Chicken 1: Brown hen pecking at scattered grain in front-right
    _add_chicken(bm_hen_br, bm_comb, bm_beak, bm_eye, Vector((0.28, -0.50, z_pad)), yaw_deg=128.0, pose="pecking", scale=1.02)
    # Chicken 2: Cream-white hen walking alertly at front-left
    _add_chicken(bm_hen_wh, bm_comb, bm_beak, bm_eye, Vector((-0.56, -0.44, z_pad)), yaw_deg=-32.0, pose="alert", scale=0.98)
    # Chicken 3: Russet-gold hen perched proudly atop the large straw bale!
    _add_chicken(bm_hen_ru, bm_comb, bm_beak, bm_eye, Vector((0.52, 0.35, z_pad + 0.282)), yaw_deg=-138.0, pose="alert", scale=1.04)

    # Scattered golden grain kernels near the pecking brown hen
    for _ in range(9):
        bm_add_icosphere(bm_beak, Vector((0.16 + rng.uniform(-0.10, 0.12), -0.42 + rng.uniform(-0.09, 0.09), z_pad + 0.008)), 0.011, (1.3, 0.9, 0.7), subdivs=1)

    # Scattered loose golden straw tufts & barnyard grass tufts
    for sx, sy, is_hay in [
        (-0.72, -0.26, True), (-0.30, -0.56, True), (0.68, -0.48, True),
        (0.76, 0.06, True), (-0.42, 0.48, True), (-0.86, 0.34, False),
        (0.84, 0.46, False), (-0.78, -0.54, False),
    ]:
        add_grass_tuft(bm_hay if is_hay else bm_grass, Vector((sx, sy, z_pad - 0.004)), height=0.10, spread=0.08, blades=6, seed=rng.randint(1, 999))

    parts = [
        ("Liv_Earth", bm_earth, mat_earth, True),
        ("Liv_Mud", bm_mud, mat_mud, True),
        ("Liv_Straw", bm_hay, mat_hay, True),
        ("Liv_Rope", bm_rope, mat_rope, True),
        ("Liv_FenceWood", bm_wood, mat_wood, False),
        ("Liv_TroughWood", bm_trough, mat_trough, False),
        ("Liv_Slop", bm_slop, mat_slop, True),
        ("Liv_HenBrown", bm_hen_br, mat_hen_br, True),
        ("Liv_HenWhite", bm_hen_wh, mat_hen_wh, True),
        ("Liv_HenRusset", bm_hen_ru, mat_hen_ru, True),
        ("Liv_Comb", bm_comb, mat_comb, True),
        ("Liv_Beak", bm_beak, mat_beak, True),
        ("Liv_ChickenEyes", bm_eye, mat_eye, True),
        ("Liv_Grass", bm_grass, mat_grass, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_livestock_chickens_pigs", objs, mobile_target_tris=4500)


# ===========================================================================
# 6. PROP_FLOWERBED_SHRUB_PLANTER (~1.8u x 1.2u x 1.15u)
# ===========================================================================

def _add_foliage_cushion(bm, center, radius, scale_vec=(1.0, 1.0, 0.85), lobes=5, seed=1):
    """Build a lush sculpted multi-lobed botanical shrub cushion (organic boxwood/rosemary volume)."""
    rng = random.Random(seed)
    c = Vector(center)
    sx, sy, sz = scale_vec
    bm_add_icosphere(bm, c, radius, scale_vec, subdivs=1)
    for i in range(lobes):
        a = (2.0 * math.pi * i / float(lobes)) + rng.uniform(-0.25, 0.25)
        dist = radius * rng.uniform(0.42, 0.64)
        off = Vector((math.cos(a) * dist * sx, math.sin(a) * dist * sy, rng.uniform(-0.18, 0.26) * radius * sz))
        bm_add_icosphere(bm, c + off, radius * rng.uniform(0.56, 0.74), (sx, sy, sz * rng.uniform(0.85, 1.1)), subdivs=1)


def _add_rosemary_sprig(bm_leaf, bm_stem, base_pos, height=0.28, lean_vec=(0.04, -0.05), seed=1):
    """Add an upright aromatic rosemary branch with tiny whorled foliage tufts."""
    c = Vector(base_pos)
    lx, ly = lean_vec
    p_top = c + Vector((lx, ly, height))
    p_mid = c + Vector((lx * 0.45, ly * 0.45, height * 0.55))
    if bm_stem is not None:
        loft_tube(bm_stem, [c, p_mid, p_top], [0.011, 0.008, 0.005], segs=5)
    for t in (0.35, 0.58, 0.80, 0.98):
        sp = c.lerp(p_top, t)
        bm_add_icosphere(bm_leaf, sp, 0.040 * (1.15 - 0.35 * t), (1.0, 1.0, 1.25), subdivs=1)


def _add_blossom_rosette(bm_petal, bm_center, pos, radius=0.042, normal=Vector((0, 0, 1)), petals=5):
    """Add a sculpted 3D multi-petal flower blossom (marigold or crimson rose!) oriented along normal."""
    p = Vector(pos)
    n = normal.normalized()
    ref = Vector((1, 0, 0)) if abs(n.x) < 0.85 else Vector((0, 1, 0))
    ax = ref.cross(n).normalized()
    ay = n.cross(ax).normalized()
    rot3 = Matrix(((ax.x, ay.x, n.x), (ax.y, ay.y, n.y), (ax.z, ay.z, n.z)))

    for k in range(petals):
        a = 2.0 * math.pi * k / float(petals)
        pp = p + (ax * math.cos(a) + ay * math.sin(a)) * (radius * 0.58) + n * (radius * 0.14)
        bm_add_icosphere(bm_petal, pp, radius * 0.48, (1.15, 0.92, 0.56), rot3 @ rot_deg(0, 0, math.degrees(a)), subdivs=1)
    if bm_center is not None:
        bm_add_icosphere(bm_center, p + n * (radius * 0.28), radius * 0.34, (1.0, 1.0, 0.72), rot3, subdivs=1)


def _add_lavender_spike(bm_stem, bm_lav_a, bm_lav_b, base_pos, height=0.30, lean=(0.03, -0.02)):
    """Add a slender Pyrenean lavender stalk crowned with tiered purple floret whorls."""
    p0 = Vector(base_pos)
    p1 = p0 + Vector((lean[0], lean[1], height))
    bm_add_cyl_between(bm_stem, p0, p1, 0.008, 0.005, segs=5)
    for wi, t in enumerate((0.56, 0.70, 0.84, 0.98)):
        wp = p0.lerp(p1, t)
        tbm = bm_lav_a if (wi % 2 == 0) else bm_lav_b
        r = 0.028 * (1.12 - 0.35 * (wi / 3.0))
        bm_add_icosphere(tbm, wp, r, (1.0, 1.0, 1.35), subdivs=1)


def build_prop_flowerbed_shrub_planter():
    clear_scene()
    rng = random.Random(2106)
    objs = []

    mat_stone_a = make_pbr_mat("Flw_StoneMain", "#9a9386", roughness=0.84, mobile_mat_type=0)
    mat_stone_b = make_pbr_mat("Flw_StoneTrim", "#817a6e", roughness=0.86, mobile_mat_type=0)
    mat_stone_c = make_pbr_mat("Flw_StoneCarve", "#aca597", roughness=0.82, mobile_mat_type=0)
    mat_soil = make_pbr_mat("Flw_DarkSoil", "#33261b", roughness=0.92, mobile_mat_type=0)
    mat_stem = make_pbr_mat("Flw_WoodyStem", "#4b3e28", roughness=0.88, mobile_mat_type=0)
    mat_box_dk = make_pbr_mat("Flw_BoxwoodDark", "#2b4a24", roughness=0.84, mobile_mat_type=0)
    mat_ros_md = make_pbr_mat("Flw_RosemarySage", "#4a6c3a", roughness=0.84, mobile_mat_type=0)
    mat_leaf_lt = make_pbr_mat("Flw_LeafSprout", "#668440", roughness=0.82, mobile_mat_type=0)
    mat_mari_a = make_pbr_mat("Flw_Marigold", "#e6961c", roughness=0.76, mobile_mat_type=0)
    mat_mari_b = make_pbr_mat("Flw_MarigoldGold", "#f4be34", roughness=0.74, mobile_mat_type=0)
    mat_crim_a = make_pbr_mat("Flw_Crimson", "#b8222a", roughness=0.76, mobile_mat_type=0)
    mat_crim_b = make_pbr_mat("Flw_CrimsonHi", "#d83f44", roughness=0.74, mobile_mat_type=0)
    mat_lav_a = make_pbr_mat("Flw_Lavender", "#7857a8", roughness=0.80, mobile_mat_type=0)
    mat_lav_b = make_pbr_mat("Flw_LavenderHi", "#9f7fd2", roughness=0.78, mobile_mat_type=0)

    bm_stone_a = bmesh.new()
    bm_stone_b = bmesh.new()
    bm_stone_c = bmesh.new()
    bm_soil = bmesh.new()
    bm_stem = bmesh.new()
    bm_box_dk = bmesh.new()
    bm_ros_md = bmesh.new()
    bm_leaf_lt = bmesh.new()
    bm_mari_a = bmesh.new()
    bm_mari_b = bmesh.new()
    bm_crim_a = bmesh.new()
    bm_crim_b = bmesh.new()
    bm_lav_a = bmesh.new()
    bm_lav_b = bmesh.new()

    # 1. Ornate Medieval Stepped Limestone Courtyard Planter Box (1.80 x 1.20, Z = 0..0.56)
    # Stepped beveled ground plinth (Z = 0..0.11)
    bm_add_chamfer_box(bm_stone_b, Vector((0.0, 0.0, 0.036)), (1.80, 1.20, 0.072), bevel=0.014)
    bm_add_chamfer_box(bm_stone_a, Vector((0.0, 0.0, 0.092)), (1.72, 1.12, 0.044), bevel=0.012)

    # Retaining box ashlar walls (outer 1.62 x 1.02, Z = 0.11..0.49)
    w_box, d_box = 1.62, 1.02
    wall_t = 0.13
    z_w0, z_w1 = 0.11, 0.49
    wall_h = z_w1 - z_w0
    zc_w = 0.5 * (z_w0 + z_w1)

    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone_a, Vector((0.0, sy * (d_box * 0.5 - wall_t * 0.5), zc_w)), (w_box, wall_t, wall_h), bevel=0.008)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone_a, Vector((sx * (w_box * 0.5 - wall_t * 0.5), 0.0, zc_w)), (wall_t, d_box - wall_t * 2.02, wall_h), bevel=0.008)

    # Dressed Corner Pilaster Quoins (proud by +0.030 outside walls — ZERO Z-fighting!)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            for qi, qz in enumerate((0.175, 0.300, 0.425)):
                qw = 0.20 if (qi % 2 == 0) else 0.15
                qd = 0.15 if (qi % 2 == 0) else 0.20
                bm_add_chamfer_box(
                    bm_stone_c,
                    Vector((sx * (w_box * 0.5 - qw * 0.5 + 0.028), sy * (d_box * 0.5 - qd * 0.5 + 0.028), qz)),
                    (qw, qd, 0.115),
                    bevel=0.010,
                )

    # Decorative Medieval Gothic Relief Moldings & Carved Medallion Bosses on Front/Back & Sides!
    for sy in (-1.0, 1.0):
        fy = sy * (d_box * 0.5 + 0.020)
        # Twin recessed-look framed relief panels per long side
        for px in (-0.34, +0.34):
            # Outer raised molding frame (top, bottom, left, right rails)
            bm_add_chamfer_box(bm_stone_c, Vector((px, fy, 0.415)), (0.50, 0.036, 0.038), bevel=0.006)
            bm_add_chamfer_box(bm_stone_c, Vector((px, fy, 0.185)), (0.50, 0.036, 0.038), bevel=0.006)
            for dx in (-0.23, +0.23):
                bm_add_chamfer_box(bm_stone_c, Vector((px + dx, fy, 0.300)), (0.042, 0.036, 0.22), bevel=0.006)
            # Carved central medieval diamond / quatrefoil stone medallion
            bm_add_chamfer_box(bm_stone_c, Vector((px, fy + sy * 0.010, 0.300)), (0.125, 0.032, 0.125), rot_deg(0, 45.0, 0), bevel=0.008)
            bm_add_icosphere(bm_stone_b, Vector((px, fy + sy * 0.024, 0.300)), 0.036, (1.0, 0.55, 1.0), subdivs=1)

    for sx in (-1.0, 1.0):
        fx = sx * (w_box * 0.5 + 0.020)
        bm_add_chamfer_box(bm_stone_c, Vector((fx, 0.0, 0.415)), (0.036, 0.54, 0.038), bevel=0.006)
        bm_add_chamfer_box(bm_stone_c, Vector((fx, 0.0, 0.185)), (0.036, 0.54, 0.038), bevel=0.006)
        bm_add_chamfer_box(bm_stone_c, Vector((fx + sx * 0.010, 0.0, 0.300)), (0.032, 0.135, 0.135), rot_deg(45.0, 0, 0), bevel=0.008)

    # Generous Overhanging Beveled Limestone Coping Rim split into dressed masonry slabs (ZERO coplanar overlap!)
    rim_t = 0.175
    for sy in (-1.0, 1.0):
        for sx_seg in (-0.585, 0.0, +0.585):
            bm_add_chamfer_box(bm_stone_c, Vector((sx_seg, sy * (0.58 - rim_t * 0.5), 0.525)), (0.582, rim_t, 0.082), bevel=0.014)
    for sx in (-1.0, 1.0):
        for sy_seg in (-0.20, +0.20):
            bm_add_chamfer_box(bm_stone_c, Vector((sx * (0.88 - rim_t * 0.5), sy_seg, 0.525)), (rim_t, 0.396, 0.082), bevel=0.014)

    # 2. Brimming Rich Dark Garden Soil Mound Filling Planter Cleanly (Z = 0.44..0.60)
    bm_add_chamfer_box(bm_soil, Vector((0.0, 0.0, 0.485)), (1.42, 0.82, 0.10), bevel=0.024)
    for sx, sy, sr in [(-0.42, 0.02, 0.28), (0.0, 0.0, 0.34), (0.42, -0.02, 0.28), (-0.18, -0.16, 0.22), (0.22, 0.16, 0.22)]:
        bm_add_icosphere(bm_soil, Vector((sx, sy, 0.535)), sr, (1.15, 0.95, 0.26), subdivs=1)

    # 3. Lush Multi-Tiered Leafy Boxwood & Rosemary Shrubs (Z = 0.54..1.06)
    # Deep emerald boxwood core cushions forming an organic undulating medieval courtyard hedge
    box_clusters = [
        (-0.54, +0.06, 0.70, 0.23, (1.08, 0.98, 0.85)),
        (-0.22, +0.16, 0.78, 0.27, (1.12, 1.00, 0.94)),
        (+0.10, +0.14, 0.82, 0.28, (1.14, 1.02, 0.96)),
        (+0.42, +0.16, 0.76, 0.25, (1.08, 0.98, 0.90)),
        (+0.58, -0.02, 0.69, 0.21, (1.02, 0.96, 0.82)),
        (-0.38, -0.18, 0.67, 0.20, (1.05, 0.94, 0.78)),
        (+0.02, -0.20, 0.70, 0.22, (1.10, 0.94, 0.80)),
        (+0.36, -0.18, 0.68, 0.20, (1.05, 0.92, 0.78)),
        (-0.08, +0.26, 0.68, 0.20, (1.15, 0.90, 0.78)),
        (+0.26, +0.26, 0.67, 0.19, (1.12, 0.88, 0.76)),
    ]
    for ci, (cx, cy, cz, cr, sc) in enumerate(box_clusters):
        _add_foliage_cushion(bm_box_dk, Vector((cx, cy, cz)), cr, sc, lobes=5, seed=600 + ci)

    # Sunlit sage-rosemary mid-tier leaf clusters & bright fresh top sprouts
    ros_clusters = [
        (-0.56, -0.14, 0.67, 0.16, (1.02, 0.96, 0.85)),
        (-0.28, -0.04, 0.82, 0.18, (1.05, 0.95, 0.90)),
        (+0.04, +0.14, 0.92, 0.19, (1.05, 0.96, 0.92)),
        (+0.28, -0.04, 0.84, 0.18, (1.04, 0.94, 0.88)),
        (+0.54, +0.16, 0.74, 0.16, (1.0, 0.95, 0.85)),
        (-0.10, -0.24, 0.65, 0.16, (1.05, 0.92, 0.76)),
        (+0.48, -0.22, 0.65, 0.15, (1.02, 0.92, 0.76)),
        (-0.34, +0.24, 0.68, 0.16, (1.04, 0.92, 0.78)),
        (+0.12, +0.28, 0.72, 0.16, (1.06, 0.90, 0.80)),
    ]
    for ci, (cx, cy, cz, cr, sc) in enumerate(ros_clusters):
        tbm = bm_ros_md if (ci % 2 == 0) else bm_leaf_lt
        _add_foliage_cushion(tbm, Vector((cx, cy, cz)), cr, sc, lobes=4, seed=630 + ci)

    # Upright woody rosemary sprigs rising gracefully through the foliage
    for rx, ry, rz, rh, lx, ly in [
        (-0.46, 0.16, 0.72, 0.28, -0.05, 0.03),
        (-0.14, 0.22, 0.78, 0.30, -0.02, 0.05),
        (+0.18, 0.20, 0.80, 0.29, +0.03, 0.04),
        (+0.44, 0.18, 0.74, 0.26, +0.05, 0.03),
        (-0.34, -0.12, 0.68, 0.24, -0.04, -0.05),
        (+0.22, -0.14, 0.70, 0.25, +0.04, -0.05),
    ]:
        _add_rosemary_sprig(bm_ros_md, bm_stem, Vector((rx, ry, rz)), height=rh, lean_vec=(lx, ly), seed=rng.randint(1, 999))

    # Continuous lush trailing rosemary/ivy sprigs cascading gracefully over the coping rim!
    for tx, ty, dx, dy in [
        (-0.48, -0.36, -0.04, -0.24),
        (+0.14, -0.38, +0.02, -0.22),
        (+0.56, -0.32, +0.08, -0.22),
        (-0.66, +0.06, -0.22, +0.02),
        (+0.66, +0.08, +0.22, -0.02),
        (-0.16, +0.36, -0.02, +0.24),
    ]:
        for step in range(5):
            t = step / 4.0
            tp = Vector((tx + dx * t, ty + dy * t, 0.64 - 0.22 * (t ** 1.35)))
            bm_add_icosphere(bm_leaf_lt if step % 2 == 0 else bm_ros_md, tp, 0.068 * (1.0 - 0.26 * t), (1.15, 0.95, 0.72), subdivs=1)

    # 4. Vibrant Clusters of Warm Marigold, Crimson, and Lavender Blossoms on ALL 4 sides!
    # (a) Warm Marigold clusters (front-left, front-right, back-left & back-right — cleanly proud of foliage!)
    marigold_pts = [
        (-0.58, -0.30, 0.72, (-0.3, -0.6, 0.7)),
        (-0.46, -0.34, 0.76, (-0.2, -0.6, 0.75)),
        (-0.52, -0.20, 0.80, (-0.1, -0.3, 0.9)),
        (-0.36, -0.32, 0.72, (0.0, -0.7, 0.7)),
        (+0.46, -0.30, 0.74, (0.2, -0.6, 0.75)),
        (+0.56, -0.22, 0.76, (0.4, -0.5, 0.75)),
        (+0.38, -0.24, 0.80, (0.1, -0.4, 0.9)),
        (+0.54, +0.34, 0.82, (0.3, 0.65, 0.70)),
        (+0.42, +0.40, 0.78, (0.1, 0.75, 0.65)),
        (+0.32, +0.42, 0.74, (0.0, 0.80, 0.60)),
        (-0.42, +0.40, 0.76, (-0.2, 0.75, 0.65)),
        (-0.54, +0.32, 0.78, (-0.3, 0.65, 0.70)),
    ]
    for mx, my, mz, mn in marigold_pts:
        _add_blossom_rosette(bm_mari_a, bm_mari_b, Vector((mx, my, mz)), radius=0.056, normal=Vector(mn), petals=5)

    # (b) Crimson medieval rose/poppy clusters (front-center, upper crown, and lush back face!)
    crimson_pts = [
        (-0.14, -0.32, 0.76, (-0.1, -0.65, 0.75)),
        (-0.02, -0.35, 0.78, (0.0, -0.7, 0.7)),
        (+0.10, -0.30, 0.82, (0.1, -0.5, 0.85)),
        (-0.24, -0.10, 0.93, (-0.2, -0.2, 0.95)),
        (-0.34, +0.02, 0.89, (-0.3, 0.1, 0.9)),
        (+0.22, +0.00, 0.96, (0.2, -0.1, 0.95)),
        (+0.16, +0.42, 0.82, (0.1, 0.75, 0.65)),
        (+0.02, +0.44, 0.80, (0.0, 0.80, 0.60)),
        (-0.12, +0.43, 0.82, (-0.1, 0.78, 0.62)),
        (-0.26, +0.38, 0.86, (-0.2, 0.65, 0.72)),
    ]
    for rx, ry, rz, rn in crimson_pts:
        _add_blossom_rosette(bm_crim_a, bm_mari_b, Vector((rx, ry, rz)), radius=0.055, normal=Vector(rn), petals=5)
        # Tiny inner highlight petals
        bm_add_icosphere(bm_crim_b, Vector((rx, ry, rz)) + Vector(rn).normalized() * 0.012, 0.024, (1.0, 1.0, 0.7), subdivs=1)

    # (c) Upright Pyrenean Lavender Spikes rising gracefully up to Z ~ 1.14!
    lavender_pts = [
        (-0.48, +0.18, 0.76, 0.30, (-0.05, 0.04)),
        (-0.38, +0.26, 0.78, 0.32, (-0.03, 0.05)),
        (-0.22, +0.22, 0.84, 0.30, (-0.02, 0.03)),
        (-0.08, +0.16, 0.86, 0.28, (0.00, 0.02)),
        (+0.06, +0.18, 0.88, 0.27, (0.02, 0.03)),
        (+0.20, +0.24, 0.84, 0.30, (0.04, 0.04)),
        (+0.34, +0.20, 0.80, 0.31, (0.05, 0.03)),
        (+0.58, +0.06, 0.74, 0.28, (0.06, 0.00)),
        (-0.60, +0.02, 0.72, 0.28, (-0.06, -0.02)),
        (-0.18, -0.18, 0.78, 0.26, (-0.03, -0.05)),
        (+0.26, -0.16, 0.80, 0.26, (0.03, -0.05)),
        (+0.02, -0.04, 0.88, 0.26, (0.01, -0.02)),
    ]
    for lx, ly, lz, lh, lean in lavender_pts:
        _add_lavender_spike(bm_stem, bm_lav_a, bm_lav_b, Vector((lx, ly, lz)), height=lh, lean=lean)

    # Tiny mossy base accents along outer plinth corners
    for mx, my in [(-0.84, -0.54), (0.84, -0.54), (-0.84, 0.54), (0.84, 0.54)]:
        bm_add_icosphere(bm_box_dk, Vector((mx, my, 0.08)), 0.052, (1.2, 1.0, 0.45), subdivs=1)

    parts = [
        ("Flw_StoneMain", bm_stone_a, mat_stone_a, False),
        ("Flw_StoneTrim", bm_stone_b, mat_stone_b, False),
        ("Flw_StoneCarve", bm_stone_c, mat_stone_c, False),
        ("Flw_DarkSoil", bm_soil, mat_soil, True),
        ("Flw_Stems", bm_stem, mat_stem, True),
        ("Flw_Boxwood", bm_box_dk, mat_box_dk, True),
        ("Flw_Rosemary", bm_ros_md, mat_ros_md, True),
        ("Flw_LeafSprout", bm_leaf_lt, mat_leaf_lt, True),
        ("Flw_Marigold", bm_mari_a, mat_mari_a, True),
        ("Flw_MarigoldGold", bm_mari_b, mat_mari_b, True),
        ("Flw_Crimson", bm_crim_a, mat_crim_a, True),
        ("Flw_CrimsonHi", bm_crim_b, mat_crim_b, True),
        ("Flw_Lavender", bm_lav_a, mat_lav_a, True),
        ("Flw_LavenderHi", bm_lav_b, mat_lav_b, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("prop_flowerbed_shrub_planter", objs, mobile_target_tris=4500)


# ===========================================================================
# CLI Entrypoint (supports `-- <prop_id>` filtering!)
# ===========================================================================

BUILDERS = {
    "prop_woodpile_shed": build_prop_woodpile_shed,
    "prop_medieval_cart_ox": build_prop_medieval_cart_ox,
    "prop_haystack_pitchfork": build_prop_haystack_pitchfork,
    "prop_tavern_tables_patio": build_prop_tavern_tables_patio,
    "prop_livestock_chickens_pigs": build_prop_livestock_chickens_pigs,
    "prop_flowerbed_shrub_planter": build_prop_flowerbed_shrub_planter,
}

ALIASES = {
    "woodpile": "prop_woodpile_shed",
    "woodshed": "prop_woodpile_shed",
    "shed": "prop_woodpile_shed",
    "cart": "prop_medieval_cart_ox",
    "handcart": "prop_medieval_cart_ox",
    "haystack": "prop_haystack_pitchfork",
    "hay": "prop_haystack_pitchfork",
    "tavern": "prop_tavern_tables_patio",
    "patio": "prop_tavern_tables_patio",
    "table": "prop_tavern_tables_patio",
    "livestock": "prop_livestock_chickens_pigs",
    "pig": "prop_livestock_chickens_pigs",
    "chickens": "prop_livestock_chickens_pigs",
    "flowerbed": "prop_flowerbed_shrub_planter",
    "planter": "prop_flowerbed_shrub_planter",
    "flowers": "prop_flowerbed_shrub_planter",
}


if __name__ == "__main__":
    raw_args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(BUILDERS.keys())
    selected = []
    for arg in raw_args:
        key = ALIASES.get(arg.lower(), arg)
        if key in BUILDERS and key not in selected:
            selected.append(key)
    if not selected:
        selected = list(BUILDERS.keys())

    for prop_id in selected:
        print(f"\n=== Building {prop_id} ===")
        BUILDERS[prop_id]()

    print("\n[PROPS BATCH 2 VILLAGE LIFE] All requested props built & verified!")
