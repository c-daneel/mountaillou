"""
MONTAILLOU TABLETOP RPG — Valfoix City Life & Architecture Terrain (Blender 5.2.1)

Builds, exports (.glb + mobile WebGL2 .json), and renders 4-angle studio QA sheets for:
  1. terrain_market_stall      — Valfoix Medieval Market Stall (~2.2 x 1.6, H ~2.25)
  2. terrain_city_corner_tower — Valfoix Round Bastion Corner Tower (~2.4 x 2.4, H ~4.3)
  3. terrain_smithy_forge      — Master Guilhem's Outdoor Forge & Anvil (~2.6 x 2.2, H ~2.6)
  4. terrain_bounty_board      — Valfoix Guild Bounty & Noticeboard (~1.5 x 1.0, H ~2.15)

Scale: 1.0 Blender unit = 1 tactical tile (hero miniatures ~1.65-1.85 units tall).
Front faces -Y; grounded cleanly at Z = 0.
Supports CLI filtering via `-- <asset_id>` (or aliases: market, tower, smithy, forge, bounty, board).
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
from terrain_buildings import (
    add_corner_quoins,
    add_pitched_shingled_roof,
    add_rustic_wall_stones,
    add_wooden_barrel,
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
    bm_add_gable_prism,
)
from terrain_nature_props import (
    build_medieval_lantern,
    build_wooden_crate,
)


# ---------------------------------------------------------------------------
# Shared City-Life Sculpting Helpers
# ---------------------------------------------------------------------------

def bm_add_icosphere(bm, center, radius, scale_vec=(1.0, 1.0, 1.0), rot_mat3=None, subdivs=1):
    """Add a low-poly faceted sphere/fruit/coal lump directly into `bm`."""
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


def add_cobble_pad(bm_base, bm_cob_a, bm_cob_b, cx, cy, width, depth, z_h=0.062, nx=7, ny=5, seed=10):
    """Create a grounded beveled limestone base pad topped with staggered flat chamfered cobblestones."""
    rng = random.Random(seed)
    bm_add_chamfer_box(bm_base, Vector((cx, cy, z_h * 0.5)), (width, depth, z_h), bevel=0.016)
    cw = (width - 0.14) / float(nx)
    cd = (depth - 0.14) / float(ny)
    x0 = cx - (width - 0.14) * 0.5
    y0 = cy - (depth - 0.14) * 0.5
    for ri in range(ny):
        py = y0 + (ri + 0.5) * cd
        stagger = (cw * 0.34) if (ri % 2 == 1) else 0.0
        for ci in range(nx):
            px = x0 + (ci + 0.5) * cw + stagger
            if px > cx + width * 0.5 - 0.09:
                continue
            tbm = bm_cob_a if ((ri + ci) % 2 == 0) else bm_cob_b
            bm_add_chamfer_box(
                tbm,
                Vector((px + rng.uniform(-0.01, 0.01), py + rng.uniform(-0.01, 0.01), z_h + 0.008)),
                (cw * rng.uniform(0.84, 0.94), cd * rng.uniform(0.82, 0.92), 0.022),
                rot_deg(0, 0, rng.uniform(-3.0, 3.0)),
                bevel=0.006,
            )


def add_burlap_sack(bm_sack, bm_rope, bm_fill, base_pos, radius=0.17, height=0.38, yaw_deg=0.0, is_open=True, seed=1):
    """Sculpt a slumped medieval burlap grain/spice sack with rolled collar, rope tie, and visible contents."""
    rng = random.Random(seed)
    c = Vector(base_pos)
    rm = rot_deg(0, 0, yaw_deg)
    segs = 12

    if is_open:
        stations = [
            (0.0, 0.88),
            (0.18, 1.06),
            (0.45, 1.02),
            (0.72, 0.84),
            (0.86, 0.72),
            (1.00, 0.84),
        ]
    else:
        stations = [
            (0.0, 0.90),
            (0.22, 1.08),
            (0.55, 0.96),
            (0.80, 0.52),
            (0.90, 0.30),
            (1.00, 0.48),
        ]

    v_rings = []
    for zf, rf in stations:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            bulge = 1.0 + 0.08 * math.sin(a * 3.0 + seed) + 0.05 * math.cos(a * 5.0)
            rx = radius * rf * bulge
            ry = radius * rf * 0.90 * bulge
            slump_x = 0.025 * math.sin(zf * math.pi)
            p_loc = Vector((math.cos(a) * rx + slump_x, math.sin(a) * ry, zf * height))
            ring.append(bm_sack.verts.new(c + (rm @ p_loc)))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_sack.faces.new(list(reversed(v_rings[0])))

    if is_open:
        # Rolled cuff inner rim so open sack looks thick & hollow
        r_in_top = []
        r_in_bot = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            rr = radius * 0.68
            r_in_top.append(bm_sack.verts.new(c + (rm @ Vector((math.cos(a) * rr, math.sin(a) * rr * 0.90, height * 0.98)))))
            r_in_bot.append(bm_sack.verts.new(c + (rm @ Vector((math.cos(a) * rr * 0.92, math.sin(a) * rr * 0.84, height * 0.80)))))
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((v_rings[-1][k], v_rings[-1][nk], r_in_top[nk], r_in_top[k]))
            bm_sack.faces.new((r_in_top[k], r_in_top[nk], r_in_bot[nk], r_in_bot[k]))
        bm_sack.faces.new(r_in_bot)
        # Heaped golden grain or rich spice mound peeking out of open mouth!
        if bm_fill is not None:
            bm_add_icosphere(
                bm_fill,
                c + Vector((0, 0, height * 0.88)),
                radius * 0.72,
                scale_vec=(1.0, 0.92, 0.56),
                rot_mat3=rm,
                subdivs=1,
            )
    else:
        bm_sack.faces.new(v_rings[-1])

    # Hemp twine tie ring cinched cleanly around sack neck
    tie_z = height * (0.85 if is_open else 0.86)
    tie_r = radius * (0.76 if is_open else 0.36)
    pts_tie = [
        c + (rm @ Vector((math.cos(2.0 * math.pi * k / 12.0) * tie_r, math.sin(2.0 * math.pi * k / 12.0) * tie_r * 0.92, tie_z)))
        for k in range(13)
    ]
    loft_tube(bm_rope, pts_tie, [0.014] * len(pts_tie), segs=5, cap_start=False, cap_end=False)


def add_terracotta_amphora(bm_clay, base_pos, scale=1.0, yaw_deg=0.0):
    """Sculpt a graceful double-handled medieval Occitan terracotta wine amphora."""
    c = Vector(base_pos)
    rm = rot_deg(0, 0, yaw_deg)
    s = scale
    segs = 12
    profile = [
        (0.00, 0.068),
        (0.03, 0.062),
        (0.11, 0.108),
        (0.21, 0.132),
        (0.30, 0.115),
        (0.36, 0.056),
        (0.43, 0.050),
        (0.47, 0.066),
        (0.49, 0.060),
    ]
    v_rings = []
    for pz, pr in profile:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / float(segs)
            ring.append(bm_clay.verts.new(c + (rm @ Vector((math.cos(a) * pr * s, math.sin(a) * pr * s, pz * s)))))
        v_rings.append(ring)
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_clay.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_clay.faces.new(list(reversed(v_rings[0])))
    # Recessed top lip into neck
    lip_in = [bm_clay.verts.new(c + (rm @ Vector((math.cos(2.0 * math.pi * k / segs) * 0.042 * s, math.sin(2.0 * math.pi * k / segs) * 0.042 * s, 0.45 * s)))) for k in range(segs)]
    for k in range(segs):
        nk = (k + 1) % segs
        bm_clay.faces.new((v_rings[-1][k], v_rings[-1][nk], lip_in[nk], lip_in[k]))
    bm_clay.faces.new(lip_in)

    # Twin curved loop handles joining upper neck to shoulder
    for side_x in (-1.0, 1.0):
        h_pts = [
            c + (rm @ Vector((side_x * 0.046 * s, 0.0, 0.43 * s))),
            c + (rm @ Vector((side_x * 0.115 * s, 0.0, 0.41 * s))),
            c + (rm @ Vector((side_x * 0.132 * s, 0.0, 0.34 * s))),
            c + (rm @ Vector((side_x * 0.105 * s, 0.0, 0.27 * s))),
        ]
        loft_tube(bm_clay, h_pts, [0.014 * s, 0.013 * s, 0.013 * s, 0.015 * s], segs=6)


def add_open_produce_crate(bm_wood, bm_fruit_a, bm_fruit_b, bm_stem, center, size=(0.34, 0.28, 0.14), rot_mat3=None, seed=1):
    """Build an open wooden market display crate overflowing with faceted red & green apples!"""
    rng = random.Random(seed)
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    w, d, h = size
    thick = 0.022

    # Solid bottom board + 4 slatted wooden side walls
    bm_add_chamfer_box(bm_wood, c + (rm @ Vector((0, 0, thick * 0.5))), (w, d, thick), rm, bevel=0.004)
    for sy in (-1.0, 1.0):
        for rz in (h * 0.30, h * 0.76):
            bm_add_chamfer_box(bm_wood, c + (rm @ Vector((0, sy * (d * 0.5 - thick * 0.5), rz))), (w, thick, h * 0.40), rm, bevel=0.004)
    for sx in (-1.0, 1.0):
        for rz in (h * 0.30, h * 0.76):
            bm_add_chamfer_box(bm_wood, c + (rm @ Vector((sx * (w * 0.5 - thick * 0.5), 0, rz))), (thick, d - thick * 1.4, h * 0.40), rm, bevel=0.004)
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_wood, c + (rm @ Vector((sx * (w * 0.5 - 0.016), sy * (d * 0.5 - 0.016), h * 0.5))), (0.030, 0.030, h), rm, bevel=0.004)

    # Piled faceted apples in 2 layers (lower layer + proud overflowing upper mound!)
    r_app = 0.044
    nx = max(2, int((w - 0.06) / (r_app * 1.75)))
    ny = max(2, int((d - 0.06) / (r_app * 1.75)))
    for ix in range(nx):
        for iy in range(ny):
            lx = -((nx - 1) * 0.5) * (r_app * 1.72) + ix * (r_app * 1.72) + rng.uniform(-0.008, 0.008)
            ly = -((ny - 1) * 0.5) * (r_app * 1.65) + iy * (r_app * 1.65) + rng.uniform(-0.008, 0.008)
            lz = h * 0.62 + rng.uniform(-0.008, 0.012)
            p_w = c + (rm @ Vector((lx, ly, lz)))
            tbm = bm_fruit_a if (bm_fruit_b is None or (ix + iy) % 2 == 0) else bm_fruit_b
            bm_add_icosphere(tbm, p_w, r_app * rng.uniform(0.92, 1.08), (1.0, 1.0, 0.90), rm, subdivs=1)
    # Upper crest layer of overflowing apples with tiny stems
    for ix in range(max(1, nx - 1)):
        for iy in range(max(1, ny - 1)):
            lx = -((max(1, nx - 1) - 1) * 0.5) * (r_app * 1.75) + ix * (r_app * 1.75) + rng.uniform(-0.012, 0.012)
            ly = -((max(1, ny - 1) - 1) * 0.5) * (r_app * 1.60) + iy * (r_app * 1.60) + rng.uniform(-0.012, 0.012)
            lz = h * 0.98 + rng.uniform(0.0, 0.020)
            p_w = c + (rm @ Vector((lx, ly, lz)))
            tbm = bm_fruit_a if (bm_fruit_b is None or rng.random() < 0.65) else bm_fruit_b
            bm_add_icosphere(tbm, p_w, r_app * rng.uniform(0.94, 1.08), (1.0, 1.0, 0.90), rm, subdivs=1)
            if bm_stem is not None:
                st_p0 = p_w + (rm @ Vector((0, 0, r_app * 0.72)))
                st_p1 = p_w + (rm @ Vector((rng.uniform(-0.01, 0.01), rng.uniform(-0.01, 0.01), r_app * 1.24)))
                bm_add_cyl_between(bm_stem, st_p0, st_p1, 0.006, 0.004, segs=5)


def add_garlic_braid(bm_rope, bm_garlic, top_pt, length=0.40, seed=1):
    """Hang a braided hemp string studded with plump medieval garlic bulbs."""
    rng = random.Random(seed)
    tp = Vector(top_pt)
    pts = [
        tp,
        tp + Vector((rng.uniform(-0.012, 0.012), rng.uniform(-0.010, 0.010), -length * 0.35)),
        tp + Vector((rng.uniform(-0.015, 0.015), rng.uniform(-0.012, 0.012), -length * 0.72)),
        tp + Vector((rng.uniform(-0.010, 0.010), rng.uniform(-0.010, 0.010), -length)),
    ]
    loft_tube(bm_rope, pts, [0.013, 0.016, 0.015, 0.010], segs=5)
    # 7 plump ivory garlic bulbs clustered cleanly down the braid
    for bi in range(7):
        t = 0.24 + bi * 0.115
        ang = bi * 2.25 + seed
        rad_off = 0.028
        gp = tp + Vector((math.cos(ang) * rad_off, math.sin(ang) * rad_off, -length * t))
        bm_add_icosphere(bm_garlic, gp, 0.038 * rng.uniform(0.90, 1.12), (1.05, 1.0, 0.86), subdivs=1)


# ===========================================================================
# 1. TERRAIN_MARKET_STALL — Valfoix Medieval Market Stall (~2.2 x 1.6, H ~2.25)
# ===========================================================================

def build_terrain_market_stall():
    clear_scene()
    rng = random.Random(901)
    objs = []

    # Warm Valfoix Market Square Palette
    mat_base = make_pbr_mat("Mkt_BaseStone", "#6e6860", roughness=0.88, mobile_mat_type=0)
    mat_cob_a = make_pbr_mat("Mkt_CobbleA", "#8b8376", roughness=0.85, mobile_mat_type=0)
    mat_cob_b = make_pbr_mat("Mkt_CobbleB", "#766f65", roughness=0.87, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Mkt_OakFrame", "#4c3523", roughness=0.80, mobile_mat_type=0)
    mat_plank = make_pbr_mat("Mkt_CounterWood", "#6e4f33", roughness=0.81, mobile_mat_type=0)
    mat_crate = make_pbr_mat("Mkt_CrateWood", "#856442", roughness=0.83, mobile_mat_type=0)
    mat_crimson = make_pbr_mat("Mkt_AwningRed", "#8e2323", roughness=0.84, mobile_mat_type=0)
    mat_cream = make_pbr_mat("Mkt_AwningCream", "#e5d7be", roughness=0.85, mobile_mat_type=0)
    mat_gold = make_pbr_mat("Mkt_TrimGold", "#d4a43b", roughness=0.72, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Mkt_Iron", "#2b2d33", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_red_app = make_pbr_mat("Mkt_RedApple", "#b0261e", roughness=0.52, mobile_mat_type=0)
    mat_grn_app = make_pbr_mat("Mkt_GreenApple", "#5f8c30", roughness=0.55, mobile_mat_type=0)
    mat_bread = make_pbr_mat("Mkt_BreadCrust", "#c78636", roughness=0.78, mobile_mat_type=0)
    mat_flour = make_pbr_mat("Mkt_BreadFlour", "#e5cba0", roughness=0.86, mobile_mat_type=0)
    mat_burlap = make_pbr_mat("Mkt_Burlap", "#a68d63", roughness=0.90, mobile_mat_type=0)
    mat_grain = make_pbr_mat("Mkt_WheatGrain", "#dbb452", roughness=0.86, mobile_mat_type=0)
    mat_spice = make_pbr_mat("Mkt_SpiceRed", "#b8441e", roughness=0.88, mobile_mat_type=0)
    mat_clay = make_pbr_mat("Mkt_Terracotta", "#a85636", roughness=0.72, mobile_mat_type=0)
    mat_garlic = make_pbr_mat("Mkt_Garlic", "#e8e1d1", roughness=0.76, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Mkt_HempRope", "#bfa372", roughness=0.88, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Mkt_Moss", "#4c6234", roughness=0.88, mobile_mat_type=0)

    bm_base = bmesh.new()
    bm_cob_a = bmesh.new()
    bm_cob_b = bmesh.new()
    bm_oak = bmesh.new()
    bm_plank = bmesh.new()
    bm_crate = bmesh.new()
    bm_crimson = bmesh.new()
    bm_cream = bmesh.new()
    bm_gold = bmesh.new()
    bm_iron = bmesh.new()
    bm_red_app = bmesh.new()
    bm_grn_app = bmesh.new()
    bm_bread = bmesh.new()
    bm_flour = bmesh.new()
    bm_burlap = bmesh.new()
    bm_grain = bmesh.new()
    bm_spice = bmesh.new()
    bm_clay = bmesh.new()
    bm_garlic = bmesh.new()
    bm_rope = bmesh.new()
    bm_moss = bmesh.new()

    # 1. Grounded Cobblestone Base Strip (~2.16 x 1.56, Z = 0.0..0.065)
    z_pad = 0.062
    add_cobble_pad(bm_base, bm_cob_a, bm_cob_b, 0.0, 0.0, 2.16, 1.56, z_h=z_pad, nx=7, ny=5, seed=901)
    for mx, my in [(-0.98, 0.68), (0.98, 0.66), (-0.98, -0.68)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.04)), (0.18, 0.14, 0.06), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.022)

    # 2. Four Rustic Oak Timber Posts with Stone Plinth Shoes & Diagonal Knee-Braces!
    px_l, px_r = -0.90, 0.90
    py_front, py_back = -0.44, 0.56
    z_front_top = 1.74
    z_back_top = 2.16

    for sx in (px_l, px_r):
        # Front post + stone socket + iron strap
        bm_add_chamfer_box(bm_cob_a, Vector((sx, py_front, z_pad + 0.055)), (0.17, 0.17, 0.11), bevel=0.015)
        bm_add_chamfer_box(bm_oak, Vector((sx, py_front, 0.5 * (z_pad + z_front_top))), (0.095, 0.095, z_front_top - z_pad), bevel=0.010)
        bm_add_chamfer_box(bm_iron, Vector((sx, py_front, z_pad + 0.14)), (0.112, 0.112, 0.030), bevel=0.004)
        # Rear post + stone socket + iron strap
        bm_add_chamfer_box(bm_cob_a, Vector((sx, py_back, z_pad + 0.055)), (0.17, 0.17, 0.11), bevel=0.015)
        bm_add_chamfer_box(bm_oak, Vector((sx, py_back, 0.5 * (z_pad + z_back_top))), (0.095, 0.095, z_back_top - z_pad), bevel=0.010)
        bm_add_chamfer_box(bm_iron, Vector((sx, py_back, z_pad + 0.14)), (0.112, 0.112, 0.030), bevel=0.004)
        # Side sloped rafter tucked cleanly BELOW the sagged canvas awning!
        p_raf_f = Vector((sx, py_front - 0.20, z_front_top - 0.11))
        p_raf_b = Vector((sx, py_back + 0.14, z_back_top + 0.02))
        bm_add_beam_between(bm_oak, p_raf_f, p_raf_b, 0.078, 0.080)
        # Side diagonal knee-braces (front & back)
        bm_add_beam_between(bm_oak, Vector((sx, py_front, z_front_top - 0.36)), Vector((sx, py_front + 0.28, z_front_top + 0.04)), 0.056, 0.060)
        bm_add_beam_between(bm_oak, Vector((sx, py_back, z_back_top - 0.36)), Vector((sx, py_back - 0.28, z_back_top - 0.15)), 0.056, 0.060)
        # Side lower tie rail anchoring frame
        bm_add_chamfer_box(bm_oak, Vector((sx, 0.5 * (py_front + py_back), 0.76)), (0.072, py_back - py_front, 0.075), bevel=0.007)

    # Front header beam, rear ridge beam, center purlin (dropped cleanly below cloth sag!), and knee-braces
    bm_add_chamfer_box(bm_oak, Vector((0.0, py_front, z_front_top - 0.05)), (2.06, 0.084, 0.084), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((0.0, py_back, z_back_top - 0.05)), (2.06, 0.084, 0.084), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((0.0, 0.5 * (py_front + py_back), 0.5 * (z_front_top + z_back_top) - 0.095)), (1.92, 0.064, 0.064), bevel=0.007)
    # Center sloped rafter tucked cleanly underneath awning
    bm_add_beam_between(bm_oak, Vector((0.0, py_front - 0.18, z_front_top - 0.11)), Vector((0.0, py_back + 0.12, z_back_top + 0.01)), 0.062, 0.064)
    # Front/rear inward knee-braces
    for sx_s in (-1.0, 1.0):
        px = sx_s * 0.90
        bm_add_beam_between(bm_oak, Vector((px, py_front, z_front_top - 0.38)), Vector((px - sx_s * 0.30, py_front, z_front_top - 0.05)), 0.056, 0.058)
        bm_add_beam_between(bm_oak, Vector((px, py_back, z_back_top - 0.38)), Vector((px - sx_s * 0.30, py_back, z_back_top - 0.05)), 0.056, 0.058)
    # Rear oak cross-bar for stability & hanging wares
    bm_add_chamfer_box(bm_oak, Vector((0.0, py_back, 1.18)), (1.80, 0.064, 0.068), bevel=0.007)

    # 3. Draped Sloped Striped Crimson-and-Cream Medieval Canvas Awning with Scalloped Front Valance!
    # Built as 7 alternating solid cloth stripe strips resting cleanly ABOVE all oak rafters & purlins!
    n_stripes = 7
    aw_x0, aw_x1 = -1.08, 1.08
    aw_y_front = py_front - 0.26   # -0.70
    aw_y_back = py_back + 0.18     # +0.74
    aw_z_front = z_front_top - 0.01  # 1.73
    aw_z_back = z_back_top + 0.13    # 2.29 (H ~2.29 total!)
    cloth_thick = 0.026

    def awning_z(x, tv):
        # tv=0 at back ridge, tv=1 at front eave
        z_lin = aw_z_back + (aw_z_front - aw_z_back) * tv
        # Gentle concave cloth drape across bays that stays cleanly above rafters & purlin (ZERO poke-through!)
        bay_sag = -0.022 * abs(math.sin(x * math.pi / 0.90)) * math.sin(tv * math.pi)
        slope_sag = -0.014 * math.sin(tv * math.pi)
        return z_lin + bay_sag + slope_sag + 0.036

    u_per_stripe = 4
    v_steps = 8
    stripe_w = (aw_x1 - aw_x0) / float(n_stripes)

    for si in range(n_stripes):
        tbm = bm_crimson if (si % 2 == 0) else bm_cream
        sx0 = aw_x0 + si * stripe_w
        sx1 = sx0 + stripe_w

        # A. Sloped main roof stripe mesh (thickened top & bottom grids!)
        top_g, bot_g = [], []
        for iv in range(v_steps + 1):
            tv = iv / float(v_steps)
            vy = aw_y_back + (aw_y_front - aw_y_back) * tv
            rt, rb = [], []
            for iu in range(u_per_stripe + 1):
                tu = iu / float(u_per_stripe)
                vx = sx0 + (sx1 - sx0) * tu
                vz = awning_z(vx, tv)
                rt.append(tbm.verts.new(Vector((vx, vy, vz + cloth_thick * 0.5))))
                rb.append(tbm.verts.new(Vector((vx, vy, vz - cloth_thick * 0.5))))
            top_g.append(rt)
            bot_g.append(rb)

        for iv in range(v_steps):
            for iu in range(u_per_stripe):
                tbm.faces.new((top_g[iv][iu], top_g[iv][iu + 1], top_g[iv + 1][iu + 1], top_g[iv + 1][iu]))
                tbm.faces.new((bot_g[iv][iu + 1], bot_g[iv][iu], bot_g[iv + 1][iu], bot_g[iv + 1][iu + 1]))
        # Stitch outer edges of stripe cleanly
        for iv in range(v_steps):
            tbm.faces.new((top_g[iv][0], top_g[iv + 1][0], bot_g[iv + 1][0], bot_g[iv][0]))
            tbm.faces.new((bot_g[iv][-1], bot_g[iv + 1][-1], top_g[iv + 1][-1], top_g[iv][-1]))
        for iu in range(u_per_stripe):
            tbm.faces.new((top_g[0][iu + 1], top_g[0][iu], bot_g[0][iu], bot_g[0][iu + 1]))
            tbm.faces.new((top_g[-1][iu], top_g[-1][iu + 1], bot_g[-1][iu + 1], bot_g[-1][iu]))

        # B. Scalloped Front Valance Tongue hanging from front eave (Y = aw_y_front)!
        val_rows = 4
        val_h = 0.21
        vf_g, vb_g = [], []
        for ir in range(val_rows + 1):
            tr = ir / float(val_rows)
            rf, rb = [], []
            for iu in range(u_per_stripe + 1):
                tu = iu / float(u_per_stripe)
                vx = sx0 + (sx1 - sx0) * tu
                z_top_v = awning_z(vx, 1.0)
                # Semicircular scallop arch profile at bottom edge of each stripe!
                scallop = math.sin(tu * math.pi)
                drop = tr * (0.08 + (val_h - 0.08) * (0.35 + 0.65 * scallop))
                # Gentle breeze curl outward (-Y) near bottom tip
                vy_f = aw_y_front - 0.018 * (tr ** 1.6)
                vz_f = z_top_v - drop
                rf.append(tbm.verts.new(Vector((vx, vy_f - cloth_thick * 0.45, vz_f))))
                rb.append(tbm.verts.new(Vector((vx, vy_f + cloth_thick * 0.45, vz_f))))
            vf_g.append(rf)
            vb_g.append(rb)

        for ir in range(val_rows):
            for iu in range(u_per_stripe):
                tbm.faces.new((vf_g[ir][iu], vf_g[ir][iu + 1], vf_g[ir + 1][iu + 1], vf_g[ir + 1][iu]))
                tbm.faces.new((vb_g[ir][iu + 1], vb_g[ir][iu], vb_g[ir + 1][iu], vb_g[ir + 1][iu + 1]))
        for ir in range(val_rows):
            tbm.faces.new((vf_g[ir][0], vf_g[ir + 1][0], vb_g[ir + 1][0], vb_g[ir][0]))
            tbm.faces.new((vb_g[ir][-1], vb_g[ir + 1][-1], vf_g[ir + 1][-1], vf_g[ir][-1]))
        for iu in range(u_per_stripe):
            tbm.faces.new((vf_g[-1][iu], vf_g[-1][iu + 1], vb_g[-1][iu + 1], vb_g[-1][iu]))

        # Gold decorative tassel bob at the bottom center of each scalloped tongue!
        cx_s = 0.5 * (sx0 + sx1)
        bm_add_icosphere(bm_gold, Vector((cx_s, aw_y_front - 0.020, awning_z(cx_s, 1.0) - val_h - 0.012)), 0.022, (0.9, 0.9, 1.25), subdivs=1)

    # Gold horizontal braid trim strip running along front valance fold (proud of canvas!)
    bm_add_chamfer_box(bm_gold, Vector((0.0, aw_y_front - 0.018, awning_z(0.0, 1.0) - 0.002)), (2.17, 0.018, 0.026), bevel=0.004)
    # Short rear valance flap closing back edge neatly
    for si in range(n_stripes):
        tbm = bm_crimson if (si % 2 == 0) else bm_cream
        cx_s = aw_x0 + (si + 0.5) * stripe_w
        bm_add_chamfer_box(tbm, Vector((cx_s, aw_y_back + 0.008, awning_z(cx_s, 0.0) - 0.055)), (stripe_w * 0.99, 0.024, 0.13), bevel=0.004)
    # Rope lashings tying awning corners to oak posts
    for sx in (px_l, px_r):
        for py, pz in [(py_front, z_front_top - 0.06), (py_back, z_back_top - 0.06)]:
            bm_add_chamfer_box(bm_rope, Vector((sx, py, pz)), (0.118, 0.118, 0.036), bevel=0.006)

    # 4. Sturdy Oak Display Counter & Lower Shelf (X: -0.84..+0.84, Y: -0.40..+0.14, Z_top = 0.80)
    z_cnt = 0.80
    cnt_w = 1.68
    cnt_y0, cnt_y1 = -0.40, 0.14
    cnt_cy = 0.5 * (cnt_y0 + cnt_y1)
    cnt_d = cnt_y1 - cnt_y0
    # 4 counter corner posts + mid legs
    for lx in (-0.80, 0.0, 0.80):
        for ly in (cnt_y0 + 0.04, cnt_y1 - 0.04):
            bm_add_chamfer_box(bm_oak, Vector((lx, ly, 0.5 * (z_pad + z_cnt - 0.04))), (0.072, 0.072, (z_cnt - 0.04) - z_pad), bevel=0.007)
    # Front slatted wooden apron planks (facing -Y) + forged iron corner straps
    for pi in range(5):
        pz = z_pad + 0.10 + pi * 0.132
        bm_add_chamfer_box(bm_plank, Vector((0.0, cnt_y0 + 0.026, pz)), (cnt_w - 0.04, 0.030, 0.116), bevel=0.005)
    for sx in (-0.80, 0.80):
        for hz in (0.22, 0.66):
            bm_add_chamfer_box(bm_iron, Vector((sx, cnt_y0 + 0.008, hz)), (0.088, 0.020, 0.036), bevel=0.004)
    # Side apron boards
    for sx in (-0.81, 0.81):
        bm_add_chamfer_box(bm_plank, Vector((sx, cnt_cy, 0.44)), (0.032, cnt_d - 0.06, 0.64), bevel=0.005)
    # Planked oak counter tabletop (4 wide beveled planks overhanging cleanly!)
    for ti in range(4):
        ty = cnt_y0 - 0.03 + (ti + 0.5) * ((cnt_d + 0.06) / 4.0)
        bm_add_chamfer_box(bm_plank, Vector((0.0, ty, z_cnt)), (cnt_w + 0.10, ((cnt_d + 0.06) / 4.0) * 0.94, 0.052), bevel=0.008)
    # Lower storage shelf (Z = 0.24)
    bm_add_chamfer_box(bm_oak, Vector((0.0, cnt_cy + 0.04, 0.24)), (cnt_w - 0.08, cnt_d - 0.10, 0.042), bevel=0.006)
    # Rustic slanted counter lip rail along front edge to keep wares from sliding off
    bm_add_chamfer_box(bm_oak, Vector((0.0, cnt_y0 - 0.045, z_cnt + 0.036)), (cnt_w + 0.10, 0.036, 0.046), bevel=0.006)

    # 5. Abundant Sculpted Medieval Market Wares!
    z_top = z_cnt + 0.026

    # A. Two Tilted Open Wooden Crates overflowing with Red & Green Apples on Left-Center Counter!
    # Wooden prop wedges lifting the back edge of the display crates so apples showcase toward -Y!
    add_open_produce_crate(
        bm_crate, bm_red_app, None, bm_oak,
        center=Vector((-0.58, -0.15, z_top + 0.042)),
        size=(0.38, 0.30, 0.14),
        rot_mat3=rot_deg(-15.0, 0.0, 6.0),
        seed=911,
    )
    add_open_produce_crate(
        bm_crate, bm_grn_app, bm_red_app, bm_oak,
        center=Vector((-0.18, -0.15, z_top + 0.040)),
        size=(0.36, 0.30, 0.14),
        rot_mat3=rot_deg(-14.0, 0.0, -5.0),
        seed=912,
    )
    # Extra apple bushel crate resting on the front-left cobblestones!
    add_open_produce_crate(
        bm_crate, bm_red_app, bm_grn_app, bm_oak,
        center=Vector((-0.68, -0.58, z_pad + 0.012)),
        size=(0.36, 0.28, 0.18),
        rot_mat3=rot_deg(0.0, 0.0, 14.0),
        seed=913,
    )

    # B. Golden Crusty Bread Loaves & Rustic Boules on Center-Right Wooden Baker's Tray!
    tray_c = Vector((0.24, -0.14, z_top + 0.014))
    bm_add_chamfer_box(bm_crate, tray_c, (0.42, 0.32, 0.028), rot_deg(0, 0, -4.0), bevel=0.005)
    # 2 plump round crusty boules + 3 oval loaves with flour-dusted scored tops
    loaves = [
        ((0.14, -0.20, z_top + 0.068), 0.072, (1.15, 0.95, 0.72), 12.0),
        ((0.32, -0.19, z_top + 0.068), 0.070, (1.25, 0.85, 0.68), -18.0),
        ((0.16, -0.06, z_top + 0.072), 0.074, (1.30, 0.82, 0.72), 8.0),
        ((0.33, -0.05, z_top + 0.066), 0.068, (1.10, 0.95, 0.70), 22.0),
        ((0.23, -0.13, z_top + 0.122), 0.068, (1.28, 0.82, 0.68), -8.0),
    ]
    for pos, rad, sv, yd in loaves:
        rm_l = rot_deg(0, 0, yd)
        bm_add_icosphere(bm_bread, Vector(pos), rad, sv, rm_l, subdivs=1)
        # Scored flour-dusted crust highlight strip on top of each loaf
        bm_add_chamfer_box(bm_flour, Vector(pos) + Vector((0, 0, rad * sv[2] * 0.78)), (rad * 1.15, rad * 0.36, 0.016), rm_l, bevel=0.006)

    # C. Open Burlap Grain & Spice Sacks (counter spice sack + 2 plump grain sacks on front-right cobbles!)
    add_burlap_sack(bm_burlap, bm_rope, bm_spice, Vector((0.64, -0.18, z_top)), radius=0.135, height=0.26, yaw_deg=-15.0, is_open=True, seed=921)
    add_burlap_sack(bm_burlap, bm_rope, bm_grain, Vector((0.36, -0.59, z_pad + 0.008)), radius=0.185, height=0.40, yaw_deg=18.0, is_open=True, seed=922)
    add_burlap_sack(bm_burlap, bm_rope, None, Vector((0.68, -0.60, z_pad + 0.008)), radius=0.175, height=0.44, yaw_deg=-26.0, is_open=False, seed=923)

    # D. Sculpted Terracotta Wine Amphorae (counter right-rear, lower shelf, and standing tall beside stall!)
    add_terracotta_amphora(bm_clay, Vector((0.66, 0.06, z_top)), scale=0.68, yaw_deg=25.0)
    add_terracotta_amphora(bm_clay, Vector((0.88, -0.22, z_pad + 0.008)), scale=1.08, yaw_deg=-35.0)
    add_terracotta_amphora(bm_clay, Vector((-0.34, -0.02, 0.26)), scale=0.88, yaw_deg=12.0)

    # E. Hanging Braided Garlic Strings dangling prominently in clear view below the front header!
    add_garlic_braid(bm_rope, bm_garlic, Vector((-0.74, py_front - 0.04, z_front_top - 0.08)), length=0.48, seed=931)
    add_garlic_braid(bm_rope, bm_garlic, Vector((-0.56, py_front - 0.02, z_front_top - 0.08)), length=0.42, seed=932)
    add_garlic_braid(bm_rope, bm_garlic, Vector((0.74, py_front - 0.04, z_front_top - 0.08)), length=0.46, seed=933)

    # F. Wooden storage crate tucked neatly behind/under counter on right side for back-angle richness!
    objs.extend(build_wooden_crate("Mkt_RearCrate", (0.48, 0.34, z_pad + 0.008), (0.42, 0.36, 0.34), -10.0, mat_oak, mat_crate, mat_iron))

    parts = [
        ("Mkt_Base", bm_base, mat_base, False),
        ("Mkt_CobbleA", bm_cob_a, mat_cob_a, False),
        ("Mkt_CobbleB", bm_cob_b, mat_cob_b, False),
        ("Mkt_Oak", bm_oak, mat_oak, False),
        ("Mkt_CounterWood", bm_plank, mat_plank, False),
        ("Mkt_CrateWood", bm_crate, mat_crate, False),
        ("Mkt_AwningRed", bm_crimson, mat_crimson, True),
        ("Mkt_AwningCream", bm_cream, mat_cream, True),
        ("Mkt_TrimGold", bm_gold, mat_gold, True),
        ("Mkt_Iron", bm_iron, mat_iron, True),
        ("Mkt_RedApples", bm_red_app, mat_red_app, False),
        ("Mkt_GreenApples", bm_grn_app, mat_grn_app, False),
        ("Mkt_Bread", bm_bread, mat_bread, False),
        ("Mkt_Flour", bm_flour, mat_flour, False),
        ("Mkt_Burlap", bm_burlap, mat_burlap, True),
        ("Mkt_Grain", bm_grain, mat_grain, False),
        ("Mkt_Spice", bm_spice, mat_spice, False),
        ("Mkt_Amphorae", bm_clay, mat_clay, True),
        ("Mkt_Garlic", bm_garlic, mat_garlic, False),
        ("Mkt_Rope", bm_rope, mat_rope, True),
        ("Mkt_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_market_stall", objs, mobile_target_tris=9000)


# ===========================================================================
# 2. TERRAIN_CITY_CORNER_TOWER — Valfoix Round Bastion Corner Tower (~2.4 x 2.4, H ~4.3)
# ===========================================================================

def build_terrain_city_corner_tower():
    clear_scene()
    rng = random.Random(902)
    objs = []

    # EXACT Valfoix Pyrenean Limestone Masonry Palette matching terrain_city_wall & terrain_city_gate!
    mat_limestone = make_pbr_mat("Twr_Limestone", "#958b7b", roughness=0.84, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Twr_StoneDark", "#807768", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Twr_Quoin", "#a69c8b", roughness=0.80, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Twr_SlateA", "#3f4854", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Twr_SlateB", "#313843", roughness=0.78, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Twr_Oak", "#4d3826", roughness=0.80, mobile_mat_type=0)
    mat_door = make_pbr_mat("Twr_DoorWood", "#5d422a", roughness=0.79, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Twr_Iron", "#2b2d33", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_crimson = make_pbr_mat("Twr_PennantRed", "#8e2323", roughness=0.80, mobile_mat_type=0)
    mat_gold = make_pbr_mat("Twr_PennantGold", "#dba83b", roughness=0.70, mobile_mat_type=0)
    mat_slit = make_pbr_mat("Twr_SlitDark", "#1d1b1a", roughness=0.92, mobile_mat_type=0)
    mat_glow = make_pbr_mat("Twr_LucarneGlow", "#f59e0b", roughness=0.28, emission_hex="#f59e0b", emission_strength=2.8, mobile_mat_type=3)
    mat_moss = make_pbr_mat("Twr_Moss", "#4c6234", roughness=0.88, mobile_mat_type=0)

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_quoin = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_iron = bmesh.new()
    bm_crimson = bmesh.new()
    bm_gold = bmesh.new()
    bm_slit = bmesh.new()
    bm_glow = bmesh.new()
    bm_moss = bmesh.new()

    segs = 24

    def add_lathe_shell(bm, z_r_pairs, seg_n=segs, cap_bot=True, cap_top=True):
        v_rings = []
        for rz, rr in z_r_pairs:
            v_rings.append([
                bm.verts.new(Vector((math.cos(2.0 * math.pi * k / seg_n) * rr, math.sin(2.0 * math.pi * k / seg_n) * rr, rz)))
                for k in range(seg_n)
            ])
        for ri in range(len(v_rings) - 1):
            ra, rb = v_rings[ri], v_rings[ri + 1]
            for k in range(seg_n):
                nk = (k + 1) % seg_n
                bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        if cap_bot:
            bm.faces.new(list(reversed(v_rings[0])))
        if cap_top:
            bm.faces.new(v_rings[-1])

    # 1. Stepped Battered Stone Plinth (Footprint ~2.36 x 2.36, Z = 0.0..0.44)
    add_lathe_shell(bm_stone_d, [
        (0.00, 1.18),
        (0.20, 1.16),
        (0.23, 1.10),
        (0.42, 1.07),
        (0.46, 0.99),
    ])
    # Individual dressed chamfered plinth curb stones around the lower tier
    for i in range(16):
        a = 2.0 * math.pi * i / 16.0
        rm_a = Matrix.Rotation(a, 3, "Z")
        tbm = bm_quoin if (i % 2 == 0) else bm_stone_d
        bm_add_chamfer_box(tbm, Vector((math.cos(a) * 1.15, math.sin(a) * 1.15, 0.11)), (0.14, 0.42, 0.21), rm_a, bevel=0.016)
    # Subtle alpine moss tufts nestled along the base footing
    for ma_deg in (-145, -55, 35, 115):
        a = math.radians(ma_deg)
        bm_add_chamfer_box(bm_moss, Vector((math.cos(a) * 1.19, math.sin(a) * 1.19, 0.045)), (0.16, 0.24, 0.085), Matrix.Rotation(a, 3, "Z"), bevel=0.028)

    # 2. Cylindrical Battered Limestone Bastion Shaft (Z = 0.44..2.62, tapering r = 0.99 -> 0.87)
    def shaft_r(z):
        t = max(0.0, min(1.0, (z - 0.44) / (2.62 - 0.44)))
        return 0.99 - 0.12 * t

    add_lathe_shell(bm_stone, [
        (0.44, shaft_r(0.44)),
        (1.32, shaft_r(1.32)),
        (2.62, shaft_r(2.62)),
    ])
    # Horizontal limestone belt molding at Z = 1.32 (matches terrain_city_wall belt height!)
    r_belt = shaft_r(1.32)
    add_lathe_shell(bm_stone_d, [
        (1.27, r_belt + 0.01),
        (1.29, r_belt + 0.052),
        (1.36, r_belt + 0.052),
        (1.38, r_belt + 0.01),
    ])

    # Scattered protruding dressed ashlar masonry relief stones wrapping the cylinder (ZERO Z-fighting!)
    for tier_z, cnt in [(0.74, 9), (1.06, 8), (1.62, 9), (2.06, 8), (2.36, 8)]:
        rr = shaft_r(tier_z)
        for bi in range(cnt):
            a = 2.0 * math.pi * (bi + rng.uniform(-0.18, 0.18)) / float(cnt) + tier_z * 1.3
            # Keep clear of postern door region (around +135 deg at lower tiers)
            ang_d = (math.degrees(a) % 360.0)
            if tier_z < 1.55 and 105.0 < ang_d < 165.0:
                continue
            tbm = bm_quoin if ((bi + int(tier_z * 10)) % 2 == 0) else bm_stone_d
            bm_add_chamfer_box(
                tbm,
                Vector((math.cos(a) * (rr + 0.008), math.sin(a) * (rr + 0.008), tier_z + rng.uniform(-0.04, 0.04))),
                (0.052, rng.uniform(0.22, 0.34), rng.uniform(0.11, 0.16)),
                Matrix.Rotation(a, 3, "Z"),
                bevel=0.012,
            )

    # 3. Narrow Arrow Slits (Cross-Embrasures) on Lower & Upper Tiers!
    def add_curved_arrow_slit(ang_deg, z_c, h_slit=0.52):
        a = math.radians(ang_deg)
        rr = shaft_r(z_c)
        n_dir = Vector((math.cos(a), math.sin(a), 0.0))
        rm_a = Matrix.Rotation(a, 3, "Z")
        # Dressed limestone surround frame (proud of shaft)
        bm_add_chamfer_box(bm_quoin, n_dir * (rr + 0.024) + Vector((0, 0, z_c)), (0.068, 0.24, h_slit + 0.10), rm_a, bevel=0.012)
        # Deep recessed dark cross-embrasure slit proud of frame (offset >= 0.016, zero Z-fighting!)
        bm_add_chamfer_box(bm_slit, n_dir * (rr + 0.056) + Vector((0, 0, z_c)), (0.022, 0.056, h_slit), rm_a, bevel=0.0)
        bm_add_chamfer_box(bm_slit, n_dir * (rr + 0.056) + Vector((0, 0, z_c + 0.045)), (0.022, 0.165, 0.046), rm_a, bevel=0.0)

    # Lower tier arrow slits (facing outer -Y, -X, +X)
    for ang_d in (-90.0, -175.0, -5.0):
        add_curved_arrow_slit(ang_d, 0.94, h_slit=0.46)
    # Upper tier arrow slits (staggered around all 4 quadrants!)
    for ang_d in (-130.0, -45.0, 45.0, 140.0):
        add_curved_arrow_slit(ang_d, 1.94, h_slit=0.52)

    # Recessed Arched Oak Postern Guard Doorway on Inner Corner (+135 deg, Z = 0.20..1.38)
    door_a = math.radians(135.0)
    d_nrm = Vector((math.cos(door_a), math.sin(door_a), 0.0))
    d_tan = Vector((-math.sin(door_a), math.cos(door_a), 0.0))
    d_rm = Matrix.Rotation(door_a, 3, "Z")
    r_door = shaft_r(0.75) + 0.02
    # Entry stone threshold step
    bm_add_chamfer_box(bm_quoin, d_nrm * (r_door + 0.16) + Vector((0, 0, 0.11)), (0.34, 0.80, 0.22), d_rm, bevel=0.016)
    # Dressed stone arch jambs + voussoirs + recessed heavy plank oak door + iron strap hinges
    bm_add_chamfer_box(bm_quoin, d_nrm * (r_door + 0.02) + Vector((0, 0, 0.78)), (0.14, 0.76, 1.12), d_rm, bevel=0.014)
    bm_add_chamfer_box(bm_door, d_nrm * (r_door + 0.068) + Vector((0, 0, 0.74)), (0.055, 0.56, 0.98), d_rm, bevel=0.008)
    for hz in (0.46, 0.98):
        bm_add_chamfer_box(bm_iron, d_nrm * (r_door + 0.100) + d_tan * 0.05 + Vector((0, 0, hz)), (0.020, 0.44, 0.044), d_rm, bevel=0.004)

    # 4. Projecting Machicolation Corbel Ring around Z = 2.52..2.92 (aligns with ~2.9 Valfoix city wall!)
    z_corbel_bot = 2.48
    z_cornice_bot = 2.80
    z_cornice_top = 2.92
    r_shaft_top = shaft_r(2.62)  # 0.87

    # Recessed dark machicolation drop-box ring tucked beneath the cornice overhang
    add_lathe_shell(bm_slit, [
        (2.64, r_shaft_top - 0.02),
        (2.81, 1.00),
    ])

    # 16 Stepped 3-Tier Carved Limestone Corbel Brackets radiating cleanly outward!
    n_corbels = 16
    for ci in range(n_corbels):
        a = 2.0 * math.pi * ci / float(n_corbels)
        rm_a = Matrix.Rotation(a, 3, "Z")
        n_dir = Vector((math.cos(a), math.sin(a), 0.0))
        # Tier 1 (lowest narrow foot)
        bm_add_chamfer_box(bm_stone_d, n_dir * (r_shaft_top + 0.03) + Vector((0, 0, 2.54)), (0.12, 0.11, 0.12), rm_a, bevel=0.010)
        # Tier 2 (middle projection)
        bm_add_chamfer_box(bm_quoin, n_dir * (r_shaft_top + 0.08) + Vector((0, 0, 2.65)), (0.18, 0.125, 0.12), rm_a, bevel=0.010)
        # Tier 3 (upper bracket supporting parapet overhang)
        bm_add_chamfer_box(bm_stone_d, n_dir * (r_shaft_top + 0.13) + Vector((0, 0, 2.75)), (0.24, 0.14, 0.11), rm_a, bevel=0.010)

    # Thick Molded Rampart Cornice Ring right at Z = 2.80..2.92 (matches terrain_city_wall rampart height ~2.9!)
    add_lathe_shell(bm_quoin, [
        (2.79, 1.01),
        (2.82, 1.07),
        (2.90, 1.07),
        (2.92, 1.04),
    ])

    # 5. Crenellated Stone Parapet (Z = 2.92..3.28) + Recessed Turret Drum (r = 0.76, Z = 2.90..3.18)
    # Continuous hollow parapet breastwork (r_out = 1.04, r_in = 0.86, Z = 2.91..3.08)
    z_par_b = 2.91
    z_par_m = 3.08
    v_ob = [bm_stone.verts.new(Vector((math.cos(2.0 * math.pi * k / segs) * 1.04, math.sin(2.0 * math.pi * k / segs) * 1.04, z_par_b))) for k in range(segs)]
    v_ot = [bm_stone.verts.new(Vector((math.cos(2.0 * math.pi * k / segs) * 1.04, math.sin(2.0 * math.pi * k / segs) * 1.04, z_par_m))) for k in range(segs)]
    v_it = [bm_stone.verts.new(Vector((math.cos(2.0 * math.pi * k / segs) * 0.86, math.sin(2.0 * math.pi * k / segs) * 0.86, z_par_m))) for k in range(segs)]
    v_ib = [bm_stone.verts.new(Vector((math.cos(2.0 * math.pi * k / segs) * 0.86, math.sin(2.0 * math.pi * k / segs) * 0.86, z_par_b))) for k in range(segs)]
    for k in range(segs):
        nk = (k + 1) % segs
        bm_stone.faces.new((v_ob[k], v_ob[nk], v_ot[nk], v_ot[k]))
        bm_stone.faces.new((v_ot[k], v_ot[nk], v_it[nk], v_it[k]))
        bm_stone.faces.new((v_it[k], v_it[nk], v_ib[nk], v_ib[k]))

    # 8 Stout Curved-Arc Limestone Merlons with Overhanging Chamfered Capstones!
    n_merlons = 8
    for mi in range(n_merlons):
        a = 2.0 * math.pi * (mi + 0.5) / float(n_merlons)
        rm_a = Matrix.Rotation(a, 3, "Z")
        n_dir = Vector((math.cos(a), math.sin(a), 0.0))
        bm_add_chamfer_box(bm_stone, n_dir * 0.95 + Vector((0, 0, 3.16)), (0.19, 0.44, 0.22), rm_a, bevel=0.012)
        bm_add_chamfer_box(bm_quoin, n_dir * 0.95 + Vector((0, 0, 3.28)), (0.24, 0.50, 0.068), rm_a, bevel=0.014)
        # Subtle loophole notch in alternating merlons
        if mi % 2 == 0:
            bm_add_chamfer_box(bm_slit, n_dir * 1.052 + Vector((0, 0, 3.16)), (0.020, 0.044, 0.14), rm_a, bevel=0.0)

    # Set-back inner turret drum rising cleanly out of the rampart walk to carry the conical roof!
    add_lathe_shell(bm_stone_d, [
        (2.88, 0.87),
        (2.92, 0.77),
        (3.22, 0.76),
    ])
    # Exposed radial oak eave rafter tails beneath the conical turret roof overhang!
    for ri in range(12):
        a = 2.0 * math.pi * ri / 12.0
        bm_add_beam_between(
            bm_oak,
            Vector((math.cos(a) * 0.72, math.sin(a) * 0.72, 3.18)),
            Vector((math.cos(a) * 0.91, math.sin(a) * 0.91, 3.13)),
            0.056, 0.058,
        )

    # 6. Steep Dark-Slate Conical Turret Roof (Z = 3.12..4.12, graceful Pyrenean chateau spire!)
    z_roof_eave = 3.12
    z_roof_peak = 4.12
    r_roof_eave = 0.93

    def cone_r(t):
        # t=0 at eave, t=1 at apex — graceful bell-cast concave sweep for classic French chateau turret silhouette!
        return r_roof_eave * ((1.0 - t) ** 1.12) + 0.045 * t

    def cone_z(t):
        return z_roof_eave + (z_roof_peak - z_roof_eave) * t

    # Solid inner slate roof core cone (prevents ANY gaps between individual shingles!)
    add_lathe_shell(bm_slate_b, [(cone_z(k / 8.0), cone_r(k / 8.0) - 0.016) for k in range(9)])

    # 7 Overlapping Staggered Courses of Individual Chamfered Dark-Slate Shingles wrapping 360 deg!
    n_tiers = 7
    for ti in range(n_tiers):
        t0 = ti / float(n_tiers)
        t1 = (ti + 1.0) / float(n_tiers)
        tm = 0.5 * (t0 + t1)
        rm_r = cone_r(tm)
        zm = cone_z(tm)
        dr = cone_r(t0) - cone_r(t1)
        dz = cone_z(t1) - cone_z(t0)
        slope_len = math.hypot(dr, dz)
        pitch = math.atan2(dr, dz)  # tilt inward toward Z axis
        # Scale shingle count cleanly with circumference so shingles stay uniform miniature size
        n_sh = max(8, int(round(2.0 * math.pi * rm_r / 0.24)))
        sh_w = (2.0 * math.pi * rm_r / float(n_sh)) * 0.95
        for si in range(n_sh):
            a = 2.0 * math.pi * (si + (0.5 if ti % 2 == 1 else 0.0)) / float(n_sh)
            rm_sh = Matrix.Rotation(a, 3, "Z") @ Matrix.Rotation(-pitch + math.radians(3.5), 3, "Y")
            n_rad = Vector((math.cos(a), math.sin(a), 0.0))
            pos = n_rad * (rm_r + 0.008) + Vector((0, 0, zm))
            tbm = bm_slate_a if ((ti + si) % 2 == 0) else bm_slate_b
            bm_add_chamfer_box(tbm, pos, (0.026, sh_w, slope_len * 1.18), rm_sh, bevel=0.005)

    # Charming Miniature Projecting Turret Dormer Lucarne facing front (-Y) at Z = 3.26..3.66!
    luc_y = -0.78
    luc_z0 = 3.26
    luc_z1 = 3.53
    luc_pk = 3.68
    bm_add_gable_prism(bm_oak, -0.17, 0.17, luc_y, -0.30, luc_z0, luc_z1, luc_pk, ridge_axis="Y")
    # Glowing amber watch-window pane proud on dormer front face
    bm_add_chamfer_box(bm_oak, Vector((0.0, luc_y - 0.015, 0.5 * (luc_z0 + luc_z1))), (0.26, 0.04, 0.24), bevel=0.005)
    bm_add_chamfer_box(bm_glow, Vector((0.0, luc_y - 0.032, 0.5 * (luc_z0 + luc_z1))), (0.16, 0.018, 0.17), bevel=0.0)
    bm_add_chamfer_box(bm_iron, Vector((0.0, luc_y - 0.044, 0.5 * (luc_z0 + luc_z1))), (0.022, 0.012, 0.17), bevel=0.0)
    bm_add_chamfer_box(bm_iron, Vector((0.0, luc_y - 0.044, 0.5 * (luc_z0 + luc_z1))), (0.16, 0.012, 0.022), bevel=0.0)
    # Miniature pitched slate dormer roof cap
    for sx in (-1.0, 1.0):
        ang_d = sx * math.atan2(luc_pk - luc_z1, 0.19)
        rm_d = Matrix.Rotation(ang_d, 3, "Y")
        bm_add_chamfer_box(bm_slate_a, Vector((sx * 0.11, luc_y + 0.22, 0.5 * (luc_z1 + luc_pk) + 0.02)), (0.28, 0.56, 0.032), rm_d, bevel=0.006)
    bm_add_chamfer_box(bm_slate_b, Vector((0.0, luc_y + 0.22, luc_pk + 0.035)), (0.085, 0.58, 0.052), bevel=0.012)

    # 7. Wrought-Iron Weathervane Finial & Waving Crimson-Gold Occitan Pennant (Z = 4.02..4.42!)
    # Conical lead/iron turret cap collar hugging upper shingles cleanly
    add_lathe_shell(bm_iron, [
        (3.98, 0.175),
        (4.06, 0.110),
        (4.15, 0.048),
    ], seg_n=12)
    # Vertical iron finial mast + forged orb + cardinal compass cross-arms + spear point
    bm_add_cyl_between(bm_iron, Vector((0, 0, 4.10)), Vector((0, 0, 4.38)), 0.020, 0.014, segs=8)
    bm_add_cyl_between(bm_iron, Vector((0, 0, 4.37)), Vector((0, 0, 4.43)), 0.024, 0.003, segs=6)
    bm_add_icosphere(bm_iron, Vector((0, 0, 4.15)), 0.046, subdivs=1)
    # Cardinal compass arms below pennant
    for ang_c in (0.0, 90.0):
        ca, sa = math.cos(math.radians(ang_c)), math.sin(math.radians(ang_c))
        bm_add_cyl_between(bm_iron, Vector((-ca * 0.16, -sa * 0.16, 4.19)), Vector((ca * 0.16, sa * 0.16, 4.19)), 0.010, 0.010, segs=6)
        bm_add_cyl_between(bm_iron, Vector((ca * 0.15, sa * 0.15, 4.19)), Vector((ca * 0.21, sa * 0.21, 4.19)), 0.018, 0.003, segs=6)
    # Waving Double-Sided Crimson-Gold Occitan Swallowtail Pennant streaming toward +X/-Y!
    pen_cols, pen_rows = 8, 4
    pen_len = 0.52
    pen_h0 = 0.19
    pen_z_mid = 4.30
    pen_yaw = math.radians(-18.0)
    pen_dir = Vector((math.cos(pen_yaw), math.sin(pen_yaw), 0.0))
    pen_perp = Vector((-math.sin(pen_yaw), math.cos(pen_yaw), 0.0))
    p_thick = 0.014

    pg_f, pg_b = [], []
    for ir in range(pen_rows):
        tv = (ir / float(pen_rows - 1)) * 2.0 - 1.0  # -1..+1 vertically
        rf, rb = [], []
        for ic in range(pen_cols):
            tu = ic / float(pen_cols - 1)  # 0 at pole -> 1 at swallowtail tips
            taper = 1.0 - 0.36 * tu
            # Swallowtail notch cutout near center of trailing edge
            notch = 0.16 * (1.0 - abs(tv)) * (tu ** 2.4)
            dist_u = max(0.0, tu * pen_len - notch)
            wave = 0.055 * math.sin(tu * math.pi * 2.1) * (tu ** 0.75)
            droop = -0.025 * (tu ** 1.8)
            pt = pen_dir * (0.022 + dist_u) + pen_perp * wave + Vector((0, 0, pen_z_mid + tv * (pen_h0 * 0.5 * taper) + droop))
            rf.append(bm_crimson.verts.new(pt - pen_perp * (p_thick * 0.5)))
            rb.append(bm_crimson.verts.new(pt + pen_perp * (p_thick * 0.5)))
        pg_f.append(rf)
        pg_b.append(rb)
    for ir in range(pen_rows - 1):
        for ic in range(pen_cols - 1):
            bm_crimson.faces.new((pg_f[ir][ic], pg_f[ir][ic + 1], pg_f[ir + 1][ic + 1], pg_f[ir + 1][ic]))
            bm_crimson.faces.new((pg_b[ir][ic + 1], pg_b[ir][ic], pg_b[ir + 1][ic], pg_b[ir + 1][ic + 1]))
    for ic in range(pen_cols - 1):
        bm_crimson.faces.new((pg_f[0][ic + 1], pg_f[0][ic], pg_b[0][ic], pg_b[0][ic + 1]))
        bm_crimson.faces.new((pg_f[-1][ic], pg_f[-1][ic + 1], pg_b[-1][ic + 1], pg_b[-1][ic]))
    for ir in range(pen_rows - 1):
        bm_crimson.faces.new((pg_f[ir][-1], pg_b[ir][-1], pg_b[ir + 1][-1], pg_f[ir + 1][-1]))

    # Gold trim borders & Occitan golden cross emblem proud on BOTH sides of the pennant!
    for ic in range(pen_cols - 1):
        tu = (ic + 0.5) / float(pen_cols - 1)
        taper = 1.0 - 0.36 * tu
        wave = 0.055 * math.sin(tu * math.pi * 2.1) * (tu ** 0.75)
        droop = -0.025 * (tu ** 1.8)
        for sv in (-1.0, 1.0):
            pt_t = pen_dir * (0.022 + tu * pen_len * 0.92) + pen_perp * wave + Vector((0, 0, pen_z_mid + sv * (pen_h0 * 0.44 * taper) + droop))
            bm_add_chamfer_box(bm_gold, pt_t, (pen_len / float(pen_cols) * 1.05, p_thick + 0.008, 0.024), Matrix.Rotation(pen_yaw, 3, "Z"), bevel=0.003)
    # Miniature Occitan Cross proud near hoist on both sides
    tu_c = 0.28
    wave_c = 0.055 * math.sin(tu_c * math.pi * 2.1) * (tu_c ** 0.75)
    pt_c = pen_dir * (0.022 + tu_c * pen_len) + pen_perp * wave_c + Vector((0, 0, pen_z_mid - 0.004))
    bm_add_chamfer_box(bm_gold, pt_c, (0.095, p_thick + 0.016, 0.028), Matrix.Rotation(pen_yaw, 3, "Z"), bevel=0.004)
    bm_add_chamfer_box(bm_gold, pt_c, (0.028, p_thick + 0.016, 0.095), Matrix.Rotation(pen_yaw, 3, "Z"), bevel=0.004)

    parts = [
        ("Twr_Limestone", bm_stone, mat_limestone, False),
        ("Twr_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Twr_Quoins", bm_quoin, mat_quoin, False),
        ("Twr_SlateA", bm_slate_a, mat_slate_a, False),
        ("Twr_SlateB", bm_slate_b, mat_slate_b, False),
        ("Twr_Oak", bm_oak, mat_oak, False),
        ("Twr_Door", bm_door, mat_door, False),
        ("Twr_Iron", bm_iron, mat_iron, True),
        ("Twr_PennantRed", bm_crimson, mat_crimson, True),
        ("Twr_PennantGold", bm_gold, mat_gold, False),
        ("Twr_Slits", bm_slit, mat_slit, False),
        ("Twr_Glow", bm_glow, mat_glow, False),
        ("Twr_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_city_corner_tower", objs, mobile_target_tris=9000)


# ===========================================================================
# 3. TERRAIN_SMITHY_FORGE — Master Guilhem's Outdoor Forge & Anvil (~2.6 x 2.2, H ~2.6)
# ===========================================================================

def _add_forged_sword(bm_steel, bm_brass, bm_grip, base_pt, tip_pt, blade_w=0.064, guard_w=0.22, curved=False):
    """Sculpt a gleaming medieval sword with tapered diamond-section blade, crossguard, leather grip & pommel."""
    p0 = Vector(base_pt)  # pommel end
    p1 = Vector(tip_pt)   # blade point
    vec = p1 - p0
    L = vec.length
    if L < 1e-4:
        return
    axis = vec.normalized()
    ref = Vector((0, 1, 0)) if abs(axis.y) < 0.90 else Vector((1, 0, 0))
    side = axis.cross(ref).normalized()
    flat = side.cross(axis).normalized()
    rm = Matrix(((side.x, flat.x, axis.x), (side.y, flat.y, axis.y), (side.z, flat.z, axis.z)))

    # Pommel -> Leather grip -> Crossguard -> Blade
    grip_len = L * 0.22
    guard_pos = p0 + axis * grip_len
    # Wheel pommel
    bm_add_icosphere(bm_brass, p0 + axis * 0.022, 0.030, (1.0, 0.72, 1.0), rm, subdivs=1)
    # Leather grip
    bm_add_cyl_between(bm_grip, p0 + axis * 0.036, guard_pos, 0.019, 0.022, segs=8)
    # Cruciform guard with flared quillon tips
    bm_add_chamfer_box(bm_brass, guard_pos, (guard_w, 0.034, 0.032), rm, bevel=0.006)
    for sx in (-1.0, 1.0):
        bm_add_icosphere(bm_brass, guard_pos + side * (sx * guard_w * 0.5), 0.020, subdivs=1)

    # Diamond-section forged steel blade (4-station loft with crisp central ridge!)
    b_start = guard_pos + axis * 0.014
    b_len = L - grip_len - 0.014
    stations = [
        (0.00, blade_w * 0.50, 0.014, 0.0),
        (0.55, blade_w * 0.44, 0.012, 0.018 if curved else 0.0),
        (0.84, blade_w * 0.34, 0.010, 0.032 if curved else 0.0),
    ]
    v_rings = []
    for tf, hw, ht, c_off in stations:
        c_pt = b_start + axis * (b_len * tf) + side * c_off
        ring = [
            bm_steel.verts.new(c_pt + side * hw),
            bm_steel.verts.new(c_pt + flat * ht),
            bm_steel.verts.new(c_pt - side * hw),
            bm_steel.verts.new(c_pt - flat * ht),
        ]
        v_rings.append(ring)
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_steel.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_steel.faces.new(list(reversed(v_rings[0])))
    v_tip = bm_steel.verts.new(p1 + (side * 0.022 if curved else Vector((0, 0, 0))))
    for k in range(4):
        nk = (k + 1) % 4
        bm_steel.faces.new((v_rings[-1][k], v_rings[-1][nk], v_tip))


def _add_forged_halberd(bm_wood, bm_steel, bm_iron, base_pt, top_pt):
    """Sculpt a tall medieval halberd with ash shaft, iron langets, crescent axe blade, beak & spear spike."""
    p0 = Vector(base_pt)
    p1 = Vector(top_pt)
    vec = p1 - p0
    L = vec.length
    axis = vec.normalized()
    ref = Vector((0, 1, 0)) if abs(axis.y) < 0.90 else Vector((1, 0, 0))
    side = axis.cross(ref).normalized()
    flat = side.cross(axis).normalized()
    rm = Matrix(((side.x, flat.x, axis.x), (side.y, flat.y, axis.y), (side.z, flat.z, axis.z)))

    # Ash pole shaft + iron butt cap + upper socket/langets
    head_base = p0 + axis * (L * 0.72)
    bm_add_cyl_between(bm_wood, p0 + axis * 0.04, head_base + axis * 0.08, 0.022, 0.024, segs=8)
    bm_add_cyl_between(bm_iron, p0, p0 + axis * 0.06, 0.024, 0.026, segs=8)
    bm_add_cyl_between(bm_iron, head_base - axis * 0.14, head_base + axis * 0.14, 0.028, 0.028, segs=8)

    # Tall diamond-section spear spike on top
    sp0 = head_base + axis * 0.12
    sp_mid = head_base + axis * 0.24
    ring_sp = [
        bm_steel.verts.new(sp0 + side * 0.032),
        bm_steel.verts.new(sp0 + flat * 0.016),
        bm_steel.verts.new(sp0 - side * 0.032),
        bm_steel.verts.new(sp0 - flat * 0.016),
    ]
    ring_sp2 = [
        bm_steel.verts.new(sp_mid + side * 0.024),
        bm_steel.verts.new(sp_mid + flat * 0.012),
        bm_steel.verts.new(sp_mid - side * 0.024),
        bm_steel.verts.new(sp_mid - flat * 0.012),
    ]
    v_top = bm_steel.verts.new(p1)
    for k in range(4):
        nk = (k + 1) % 4
        bm_steel.faces.new((ring_sp[k], ring_sp[nk], ring_sp2[nk], ring_sp2[k]))
        bm_steel.faces.new((ring_sp2[k], ring_sp2[nk], v_top))
    bm_steel.faces.new(list(reversed(ring_sp)))

    # Crescent broad axe blade projecting toward +side
    axe_c = head_base + axis * 0.02
    bm_add_chamfer_box(bm_steel, axe_c + side * 0.10, (0.19, 0.018, 0.21), rm, bevel=0.006)
    bm_add_chamfer_box(bm_steel, axe_c + side * 0.17 + axis * 0.08, (0.09, 0.014, 0.11), rm @ rot_deg(0, 22, 0), bevel=0.005)
    bm_add_chamfer_box(bm_steel, axe_c + side * 0.17 - axis * 0.08, (0.09, 0.014, 0.11), rm @ rot_deg(0, -22, 0), bevel=0.005)

    # Wicked curved armor-piercing fluke/beak projecting toward -side
    beak_pts = [
        axe_c - side * 0.02 + axis * 0.04,
        axe_c - side * 0.10 + axis * 0.02,
        axe_c - side * 0.18 - axis * 0.05,
    ]
    loft_tube(bm_steel, beak_pts, [0.024, 0.018, 0.004], segs=6, aspect_x=1.0, aspect_y=0.55)


def build_terrain_smithy_forge():
    clear_scene()
    rng = random.Random(903)
    objs = []

    # Master Guilhem's Outdoor Smithy Palette
    mat_pad = make_pbr_mat("Sm_PadStone", "#5f5b55", roughness=0.89, mobile_mat_type=0)
    mat_flag_a = make_pbr_mat("Sm_FlagstoneA", "#827b71", roughness=0.85, mobile_mat_type=0)
    mat_flag_b = make_pbr_mat("Sm_FlagstoneB", "#6b665f", roughness=0.87, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Sm_HearthStone", "#7e776c", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Sm_HearthQuoin", "#978f82", roughness=0.82, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Sm_SootChar", "#201e1d", roughness=0.93, mobile_mat_type=0)
    mat_ember = make_pbr_mat("Sm_EmberGlow", "#ff6b22", roughness=0.30, emission_hex="#ff6b22", emission_strength=3.6, mobile_mat_type=3)
    mat_ember_hot = make_pbr_mat("Sm_EmberHot", "#ffbe3b", roughness=0.22, emission_hex="#ffaa22", emission_strength=4.5, mobile_mat_type=3)
    mat_oak = make_pbr_mat("Sm_OakTimber", "#4b3523", roughness=0.82, mobile_mat_type=0)
    mat_wood_lt = make_pbr_mat("Sm_WoodLight", "#735437", roughness=0.82, mobile_mat_type=0)
    mat_stump_top = make_pbr_mat("Sm_StumpCut", "#9d7b52", roughness=0.84, mobile_mat_type=0)
    mat_shake_a = make_pbr_mat("Sm_ShakeA", "#524135", roughness=0.84, mobile_mat_type=0)
    mat_shake_b = make_pbr_mat("Sm_ShakeB", "#40342c", roughness=0.86, mobile_mat_type=0)
    mat_leather = make_pbr_mat("Sm_BellowsLeather", "#3d281c", roughness=0.76, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Sm_CastIron", "#272a30", metallic=0.84, roughness=0.36, mobile_mat_type=1)
    mat_steel = make_pbr_mat("Sm_ForgedSteel", "#c2ccd6", metallic=0.90, roughness=0.22, mobile_mat_type=1)
    mat_brass = make_pbr_mat("Sm_Brass", "#d4a43c", metallic=0.78, roughness=0.30, mobile_mat_type=1)
    mat_water = make_pbr_mat("Sm_QuenchWater", "#1b3a4a", metallic=0.06, roughness=0.14, coat=0.45, mobile_mat_type=0)
    mat_glow_lan = make_pbr_mat("Sm_LanternGlow", "#f59e0b", roughness=0.26, emission_hex="#f59e0b", emission_strength=3.0, mobile_mat_type=3)
    mat_moss = make_pbr_mat("Sm_Moss", "#4c6234", roughness=0.88, mobile_mat_type=0)

    bm_pad = bmesh.new()
    bm_flag_a = bmesh.new()
    bm_flag_b = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_soot = bmesh.new()
    bm_ember = bmesh.new()
    bm_ember_hot = bmesh.new()
    bm_oak = bmesh.new()
    bm_wood_lt = bmesh.new()
    bm_stump_top = bmesh.new()
    bm_shake_a = bmesh.new()
    bm_shake_b = bmesh.new()
    bm_leather = bmesh.new()
    bm_iron = bmesh.new()
    bm_steel = bmesh.new()
    bm_brass = bmesh.new()
    bm_water = bmesh.new()
    bm_moss = bmesh.new()

    # 1. Grounded Flagstone Workshop Pad (~2.56 x 2.16, Z = 0.0..0.065)
    z_pad = 0.065
    add_cobble_pad(bm_pad, bm_flag_a, bm_flag_b, 0.0, 0.0, 2.56, 2.16, z_h=z_pad, nx=7, ny=6, seed=903)
    for mx, my in [(-1.20, 0.94), (1.18, 0.92), (-1.20, -0.94), (1.18, -0.92)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.042)), (0.20, 0.16, 0.065), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.025)

    # 2. Stepped Fieldstone Forge Chimney Hearth (back-left: X = -0.62, Y = +0.44, rising to Z = 2.60!)
    hx_f, hy_f = -0.62, 0.44
    fw, fd = 0.98, 0.88
    z_hearth_bed = 0.92

    # Hearth lower base walls flanking a recessed vaulted firewood & coal storage bay facing -Y!
    # Rear solid wall + left & right piers + raised hearth table slab
    bm_add_chamfer_box(bm_stone, Vector((hx_f, hy_f + 0.18, 0.5 * (z_pad + z_hearth_bed))), (fw, 0.52, z_hearth_bed - z_pad), bevel=0.016)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone, Vector((hx_f + sx * 0.34, hy_f - 0.20, 0.5 * (z_pad + z_hearth_bed))), (0.30, 0.46, z_hearth_bed - z_pad), bevel=0.015)
    # Recessed dark interior of fuel storage arch + cut oak firewood logs & charcoal pile!
    bm_add_chamfer_box(bm_soot, Vector((hx_f, hy_f - 0.08, 0.38)), (0.40, 0.12, 0.56), bevel=0.0)
    # Dressed stone arch lintel over fuel bay
    bm_add_chamfer_box(bm_quoin, Vector((hx_f, hy_f - 0.43, 0.72)), (0.58, 0.14, 0.12), bevel=0.014)
    # Stacked firewood logs inside lower fuel arch
    for li, (lx, lz) in enumerate([(-0.10, 0.14), (0.0, 0.14), (0.10, 0.14), (-0.05, 0.24), (0.06, 0.24), (0.0, 0.34)]):
        bm_add_cyl_between(bm_wood_lt, Vector((hx_f + lx, hy_f - 0.38, lz)), Vector((hx_f + lx, hy_f - 0.08, lz)), 0.048, 0.046, segs=7)

    # Raised Hearth Tabletop Slab (Z = 0.84..0.94) + Firebox Low Stone Retaining Curb!
    bm_add_chamfer_box(bm_quoin, Vector((hx_f, hy_f, 0.89)), (fw + 0.08, fd + 0.08, 0.11), bevel=0.016)
    # Side & rear firebox cheek walls framing the blazing hearth mouth (Z = 0.94..1.48)
    z_lintel = 1.48
    bm_add_chamfer_box(bm_stone, Vector((hx_f, hy_f + 0.30, 0.5 * (0.92 + z_lintel))), (fw, 0.28, z_lintel - 0.92), bevel=0.014)
    bm_add_chamfer_box(bm_stone, Vector((hx_f - 0.38, hy_f - 0.06, 0.5 * (0.92 + z_lintel))), (0.22, 0.74, z_lintel - 0.92), bevel=0.014)
    # Right firebox corner pier (leaves open tuyere slot on right side for double bellows nozzle!)
    bm_add_chamfer_box(bm_stone, Vector((hx_f + 0.38, hy_f - 0.32, 0.5 * (0.92 + z_lintel))), (0.22, 0.22, z_lintel - 0.92), bevel=0.014)
    # Low front stone hearth curb holding glowing coals in cleanly
    bm_add_chamfer_box(bm_stone, Vector((hx_f, hy_f - 0.40, 0.98)), (0.64, 0.10, 0.09), bevel=0.012)
    # Dark soot-blackened firebox back wall
    bm_add_chamfer_box(bm_soot, Vector((hx_f, hy_f + 0.15, 1.22)), (0.58, 0.04, 0.52), bevel=0.0)

    # BLAZING GLOWING EMBER COAL BED (#ff6b22 + #ffaa22 hot core, mobile_mat_type=3)!
    # Positioned generously forward in the open hearth mouth so the glowing coals blaze brightly from every angle!
    ember_c = Vector((hx_f, hy_f - 0.14, 0.97))
    # Outer dark charred coal ring
    for ci in range(10):
        a = 2.0 * math.pi * ci / 10.0
        r = rng.uniform(0.21, 0.27)
        bm_add_icosphere(bm_soot, ember_c + Vector((math.cos(a) * r, math.sin(a) * r * 0.82, 0.02)), rng.uniform(0.055, 0.075), (1.1, 1.0, 0.68), subdivs=1)
    # Rich heaped blazing ember coal bed (#ff6b22)
    bm_add_icosphere(bm_ember, ember_c + Vector((0, 0, 0.06)), 0.26, (1.18, 0.98, 0.62), subdivs=1)
    for ei in range(11):
        a = rng.uniform(0.0, 2.0 * math.pi)
        r = rng.uniform(0.04, 0.20)
        bm_add_icosphere(bm_ember, ember_c + Vector((math.cos(a) * r, math.sin(a) * r * 0.82, rng.uniform(0.07, 0.17))), rng.uniform(0.050, 0.078), (1.05, 0.95, 0.85), subdivs=1)
    # White-hot blazing ember core coals & licking forge flames (#ffbe3b)
    for hi in range(5):
        a = hi * 1.25
        r = rng.uniform(0.0, 0.11)
        f_base = ember_c + Vector((math.cos(a) * r, math.sin(a) * r * 0.8, 0.12))
        loft_tube(bm_ember_hot, [f_base, f_base + Vector((0, 0, 0.11)), f_base + Vector((rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.02), 0.23))], [0.046, 0.052, 0.008], segs=6)
    # Glowing red-hot iron bar heating inside the coals and sticking prominently out front!
    bm_add_beam_between(bm_ember_hot, ember_c + Vector((0.02, 0.02, 0.13)), ember_c + Vector((0.12, -0.24, 0.16)), 0.032, 0.026)
    bm_add_beam_between(bm_iron, ember_c + Vector((0.10, -0.18, 0.155)), ember_c + Vector((0.22, -0.46, 0.19)), 0.028, 0.024)

    # Heavy Forged-Iron & Oak Hood Lintel + Stepped Fieldstone Chimney Stack rising cleanly to Z = 2.60!
    bm_add_chamfer_box(bm_oak, Vector((hx_f, hy_f - 0.43, z_lintel + 0.04)), (fw + 0.08, 0.14, 0.10), bevel=0.010)
    bm_add_chamfer_box(bm_iron, Vector((hx_f, hy_f - 0.45, z_lintel - 0.01)), (fw + 0.06, 0.10, 0.034), bevel=0.005)
    # 3 Stepped Corbeled Hood Courses (Z = 1.48..1.98) tapering into the tall square chimney stack (Z = 1.98..2.60)!
    bm_add_chamfer_box(bm_stone, Vector((hx_f, hy_f + 0.02, 1.63)), (0.94, 0.84, 0.28), bevel=0.016)
    bm_add_chamfer_box(bm_quoin, Vector((hx_f, hy_f + 0.08, 1.85)), (0.76, 0.70, 0.22), bevel=0.016)
    bm_add_chamfer_box(bm_stone, Vector((hx_f, hy_f + 0.12, 2.24)), (0.58, 0.56, 0.64), bevel=0.016)
    # Crisp stone roof-flashing collar hugging chimney shaft where it punches through the lean-to roof!
    bm_add_chamfer_box(bm_quoin, Vector((hx_f, hy_f + 0.12, 2.22)), (0.68, 0.66, 0.12), bevel=0.014)
    # Projecting dressed stone chimney coping crown + recessed dark soot flue at Z = 2.60!
    bm_add_chamfer_box(bm_quoin, Vector((hx_f, hy_f + 0.12, 2.57)), (0.68, 0.66, 0.095), bevel=0.016)
    bm_add_chamfer_box(bm_soot, Vector((hx_f, hy_f + 0.12, 2.615)), (0.42, 0.40, 0.022), bevel=0.0)

    # Corner quoins & rustic fieldstones around hearth & chimney stack
    add_corner_quoins(bm_quoin, hx_f, hy_f, fw * 0.5, fd * 0.5, z_pad + 0.02, z_hearth_bed - 0.04, courses=4, q_len=0.22, q_short=0.11, q_thick=0.026, rng=rng)
    add_corner_quoins(bm_quoin, hx_f, hy_f + 0.12, 0.29, 0.28, 1.94, 2.52, courses=3, q_len=0.18, q_short=0.10, q_thick=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((hx_f - fw * 0.5, hy_f, 0.90)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 0.72, 0.16, 1.68, count=8, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((hx_f, hy_f + fd * 0.5, 0.90)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.80, 0.16, 1.68, count=9, depth=0.024, rng=rng)

    # 3. Wooden & Leather Double Bellows feeding right into the Forge Hearth (X = +0.26, Y = +0.40)!
    bel_c = Vector((0.32, 0.36, 0.98))
    # Sturdy oak bellows trestle frame grounded on flagstones
    for bx_t in (0.04, 0.58):
        for by_t in (0.16, 0.56):
            bm_add_beam_between(bm_oak, Vector((bx_t, by_t, z_pad)), Vector((bx_t, by_t, 0.88)), 0.068, 0.068)
    bm_add_chamfer_box(bm_oak, Vector((0.31, 0.36, 0.88)), (0.64, 0.46, 0.062), bevel=0.008)
    # Forged iron tuyere nozzle pipe running straight from bellows tip into the stone hearth firebed!
    bm_add_cyl_between(bm_iron, Vector((-0.14, 0.36, 0.98)), Vector((0.02, 0.36, 0.98)), 0.042, 0.056, segs=8)
    bm_add_cyl_between(bm_iron, Vector((-0.16, 0.36, 0.98)), Vector((-0.10, 0.36, 0.98)), 0.064, 0.064, segs=8)

    # Teardrop / pear-shaped 3-paddle double-chamber bellows (bottom, middle, top oak paddles + pleated leather!)
    def add_bellows_board(z_base, tilt_deg, thick=0.036):
        rm_b = rot_deg(0, tilt_deg, 0)
        # Wide rounded rear lobe + tapering snout toward -X
        bm_add_chamfer_box(bm_wood_lt, Vector((0.34, 0.36, z_base)), (0.56, 0.44, thick), rm_b, bevel=0.012)
        bm_add_chamfer_box(bm_wood_lt, Vector((0.12, 0.36, z_base)), (0.30, 0.24, thick), rm_b, bevel=0.010)

    add_bellows_board(0.84, -10.0)   # bottom hinged chamber board
    add_bellows_board(0.98, 0.0)     # fixed middle partition board
    add_bellows_board(1.14, 12.0)    # upper pressurized chamber board
    # Pleated dark-brown leather accordion bellows chambers between boards!
    for lz, l_tilt, lh in [(0.91, -5.0, 0.11), (1.06, 6.0, 0.13)]:
        rm_l = rot_deg(0, l_tilt, 0)
        bm_add_chamfer_box(bm_leather, Vector((0.34, 0.36, lz)), (0.50, 0.39, lh), rm_l, bevel=0.018)
        bm_add_chamfer_box(bm_leather, Vector((0.14, 0.36, lz)), (0.24, 0.21, lh * 0.85), rm_l, bevel=0.014)
    # Brass rivets & iron hinge strap on bellows snout
    for rx_b in (0.18, 0.34, 0.50):
        for sy_b in (-0.19, 0.19):
            bm_add_icosphere(bm_brass, Vector((rx_b, 0.36 + sy_b, 1.15 + (rx_b - 0.34) * 0.21)), 0.015, subdivs=1)
    # Pivoted oak pump lever pole rising cleanly from bellows fulcrum with hanging pull handle!
    bm_add_beam_between(bm_oak, Vector((0.56, 0.36, 0.86)), Vector((0.56, 0.36, 1.48)), 0.062, 0.062)
    bm_add_beam_between(bm_oak, Vector((0.26, 0.36, 1.42)), Vector((0.88, 0.36, 1.54)), 0.052, 0.052)
    bm_add_cyl_between(bm_iron, Vector((0.36, 0.36, 1.18)), Vector((0.36, 0.36, 1.44)), 0.012, 0.012, segs=6)
    bm_add_cyl_between(bm_iron, Vector((0.86, 0.36, 1.53)), Vector((0.86, 0.36, 1.18)), 0.011, 0.011, segs=6)
    bm_add_cyl_between(bm_wood_lt, Vector((0.86, 0.36, 1.18)), Vector((0.86, 0.36, 1.04)), 0.022, 0.020, segs=7)

    # 4. Weathered Timber Lean-To Awning on 4 Oak Posts
    # Shelters the forge hearth & bellows cleanly while leaving the front anvil, quenching barrel,
    # and gleaming weapon rack brightly lit in open outdoor air (ZERO dark shadow or sword clipping)!
    post_xl, post_xr = -1.14, 1.06
    post_yf, post_yb = -0.26, 0.94
    z_eave_f = 1.96
    z_eave_b = 2.30

    for sx in (post_xl, post_xr):
        for sy, zt in [(post_yf, z_eave_f), (post_yb, z_eave_b)]:
            bm_add_chamfer_box(bm_quoin, Vector((sx, sy, z_pad + 0.055)), (0.17, 0.17, 0.11), bevel=0.014)
            bm_add_chamfer_box(bm_oak, Vector((sx, sy, 0.5 * (z_pad + zt))), (0.105, 0.105, zt - z_pad), bevel=0.010)
            bm_add_chamfer_box(bm_iron, Vector((sx, sy, z_pad + 0.14)), (0.122, 0.122, 0.032), bevel=0.004)
        # Side diagonal knee-braces
        bm_add_beam_between(bm_oak, Vector((sx, post_yf, z_eave_f - 0.34)), Vector((sx, post_yf + 0.30, z_eave_f + 0.06)), 0.060, 0.062)
        bm_add_beam_between(bm_oak, Vector((sx, post_yb, z_eave_b - 0.34)), Vector((sx, post_yb - 0.30, z_eave_b - 0.08)), 0.060, 0.062)

    # Front & rear horizontal oak headers + front/rear inward knee-braces
    bm_add_chamfer_box(bm_oak, Vector((-0.04, post_yf, z_eave_f - 0.02)), (2.42, 0.095, 0.095), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((-0.04, post_yb, z_eave_b - 0.02)), (2.42, 0.095, 0.095), bevel=0.009)
    for sx, sdir in [(post_xl, 1.0), (post_xr, -1.0)]:
        bm_add_beam_between(bm_oak, Vector((sx, post_yf, z_eave_f - 0.34)), Vector((sx + sdir * 0.30, post_yf, z_eave_f - 0.02)), 0.058, 0.060)
        bm_add_beam_between(bm_oak, Vector((sx, post_yb, z_eave_b - 0.34)), Vector((sx + sdir * 0.30, post_yb, z_eave_b - 0.02)), 0.058, 0.060)

    # Sloped Lean-To Roof Rafters & Staggered Weathered Timber Shake Shingles (cleanly collared around chimney!)
    rf_y0 = post_yf - 0.22   # -0.48
    rf_y1 = post_yb + 0.12   # +1.06
    rf_z0 = z_eave_f - 0.05  # 1.91
    rf_z1 = z_eave_b + 0.05  # 2.35
    rf_ang = math.atan2(rf_z1 - rf_z0, rf_y1 - rf_y0)
    rf_rm = Matrix.Rotation(rf_ang, 3, "X")
    rf_nrm = rf_rm @ Vector((0, 0, 1))
    rf_len = math.hypot(rf_y1 - rf_y0, rf_z1 - rf_z0)

    for rx in (-1.14, -0.32, 0.38, 1.06):
        bm_add_beam_between(bm_oak, Vector((rx, rf_y0, rf_z0 - 0.02)), Vector((rx, rf_y1, rf_z1 - 0.02)), 0.070, 0.078)

    # Shingle courses across lean-to roof (continuous tight fit right into chimney flashing collar!)
    n_rows_s = 6
    n_cols_s = 10
    x_r0, x_r1 = -1.25, 1.19
    dx_sh = (x_r1 - x_r0) / float(n_cols_s)
    dy_sh = rf_len / float(n_rows_s)

    for ri in range(n_rows_s):
        tf = (ri + 0.5) / float(n_rows_s)
        sy_pos = rf_y0 + (rf_y1 - rf_y0) * tf
        sz_pos = rf_z0 + (rf_z1 - rf_z0) * tf
        rm_tile = Matrix.Rotation(rf_ang - math.radians(2.8), 3, "X")
        for ci in range(n_cols_s):
            sx_pos = x_r0 + (ci + 0.5) * dx_sh
            # Skip only tiles strictly inside the solid chimney core (flashing collar seals perimeter!)
            if abs(sx_pos - hx_f) < 0.22 and abs(sy_pos - (hy_f + 0.12)) < 0.22:
                continue
            pt = Vector((sx_pos, sy_pos, sz_pos)) + rf_nrm * (0.042 + 0.005 * (ri % 2))
            tbm = bm_shake_a if ((ri + ci) % 2 == 0) else bm_shake_b
            bm_add_chamfer_box(tbm, pt, (dx_sh * 0.95, dy_sh * 1.18, 0.028), rm_tile, bevel=0.006)
            bm_add_chamfer_box(bm_oak, pt - rf_nrm * 0.030, (dx_sh * 0.98, dy_sh * 1.02, 0.030), rf_rm, bevel=0.004)

    # Hanging Glowing Warm Lantern suspended from front-left post bracket!
    bm_add_beam_between(bm_iron, Vector((post_xl, post_yf, 1.62)), Vector((post_xl - 0.14, post_yf - 0.22, 1.62)), 0.022, 0.022)
    bm_add_beam_between(bm_iron, Vector((post_xl, post_yf, 1.44)), Vector((post_xl - 0.09, post_yf - 0.15, 1.62)), 0.018, 0.018)
    objs.extend(build_medieval_lantern("Sm_Lantern", (post_xl - 0.13, post_yf - 0.21, 1.60), scale=0.78, mat_iron=mat_iron, mat_glow=mat_glow_lan, yaw_deg=25.0))

    # 5. Heavy Horned Cast-Iron Anvil Seated on Thick Banded Oak Stump (center-front open spotlight: X = -0.10, Y = -0.52)!
    anv_xy = Vector((-0.10, -0.52, 0.0))
    stump_h = 0.50
    z_stump_top = z_pad + stump_h
    # Thick rustic oak stump with flared roots + lighter wood-grain cut top + 2 heavy bolted iron hoops!
    bm_add_cyl_between(bm_oak, anv_xy + Vector((0, 0, z_pad - 0.01)), anv_xy + Vector((0, 0, z_stump_top)), 0.255, 0.220, segs=12)
    bm_add_cyl_between(bm_stump_top, anv_xy + Vector((0, 0, z_stump_top - 0.006)), anv_xy + Vector((0, 0, z_stump_top + 0.008)), 0.205, 0.205, segs=12)
    for hf, hr in [(0.26, 0.246), (0.76, 0.232)]:
        hz = z_pad + stump_h * hf
        bm_add_cyl_between(bm_iron, anv_xy + Vector((0, 0, hz - 0.018)), anv_xy + Vector((0, 0, hz + 0.018)), hr, hr, segs=12, cap=False)
        bm_add_chamfer_box(bm_iron, anv_xy + Vector((0, -hr - 0.012, hz)), (0.048, 0.036, 0.044), bevel=0.006)

    # Authentic Sculpted Horned Cast-Iron Blacksmith Anvil (Z = z_stump_top..z_stump_top + 0.34)!
    anv_c = anv_xy + Vector((0, 0, z_stump_top + 0.006))
    anv_rm = rot_deg(0, 0, -24.0)
    # Flanged wide foot bolted to oak stump
    bm_add_chamfer_box(bm_iron, anv_c + (anv_rm @ Vector((0.0, 0.0, 0.045))), (0.44, 0.25, 0.09), anv_rm, bevel=0.016)
    bm_add_chamfer_box(bm_iron, anv_c + (anv_rm @ Vector((0.0, 0.0, 0.11))), (0.34, 0.20, 0.065), anv_rm, bevel=0.014)
    # Hourglass narrowed waist
    bm_add_chamfer_box(bm_iron, anv_c + (anv_rm @ Vector((0.01, 0.0, 0.18))), (0.24, 0.145, 0.13), anv_rm, bevel=0.014)
    # Broad heavy anvil body & heel
    bm_add_chamfer_box(bm_iron, anv_c + (anv_rm @ Vector((0.03, 0.0, 0.275))), (0.46, 0.195, 0.115), anv_rm, bevel=0.012)
    # Hardened polished steel top face plate (proud 0.006 above cast-iron body!)
    bm_add_chamfer_box(bm_steel, anv_c + (anv_rm @ Vector((0.03, 0.0, 0.336))), (0.44, 0.185, 0.018), anv_rm, bevel=0.005)
    # Dark square hardy hole recess on heel
    bm_add_chamfer_box(bm_soot, anv_c + (anv_rm @ Vector((0.18, 0.0, 0.346))), (0.044, 0.044, 0.012), anv_rm, bevel=0.0)
    # Long Tapered Conical Blacksmith Horn (Bick) projecting proudly toward -X/-Y!
    horn_pts = [
        anv_c + (anv_rm @ Vector((-0.18, 0.0, 0.285))),
        anv_c + (anv_rm @ Vector((-0.30, 0.0, 0.292))),
        anv_c + (anv_rm @ Vector((-0.44, 0.0, 0.300))),
    ]
    loft_tube(bm_iron, horn_pts, [0.072, 0.048, 0.012], segs=10, aspect_x=0.90, aspect_y=1.05)

    # Cross-Peen Blacksmith Forging Hammer resting cleanly across top of the anvil face!
    ham_rm = rot_deg(0, 0, 32.0)
    ham_c = anv_c + Vector((0.02, 0.0, 0.375))
    bm_add_cyl_between(bm_wood_lt, ham_c + (ham_rm @ Vector((-0.02, -0.18, 0.0))), ham_c + (ham_rm @ Vector((-0.02, 0.16, 0.0))), 0.018, 0.016, segs=7)
    bm_add_chamfer_box(bm_iron, ham_c + (ham_rm @ Vector((-0.02, 0.12, 0.0))), (0.145, 0.064, 0.062), ham_rm, bevel=0.008)

    # 6. Water-Quenching Barrel with Forged Iron Tongs (front-left open spotlight: X = -0.84, Y = -0.66)!
    qb_c = Vector((-0.84, -0.66, z_pad + 0.005))
    add_wooden_barrel(bm_wood_lt, bm_iron, bm_water, qb_c, radius=0.22, height=0.52, seed=903)
    # Long forged-iron blacksmith tongs resting across the water barrel rim!
    tg_p0 = qb_c + Vector((-0.18, -0.14, 0.54))
    tg_piv = qb_c + Vector((0.06, 0.04, 0.545))
    tg_jaw = qb_c + Vector((0.18, 0.13, 0.54))
    for off_y in (-0.024, 0.024):
        bm_add_cyl_between(bm_iron, tg_p0 + Vector((0, off_y, 0)), tg_piv, 0.011, 0.011, segs=6)
        bm_add_cyl_between(bm_iron, tg_piv, tg_jaw + Vector((0, -off_y * 0.75, 0)), 0.011, 0.010, segs=6)
    bm_add_icosphere(bm_iron, tg_piv, 0.018, subdivs=1)

    # 7. Wooden Weapon Rack Holding 3 Gleaming Forged Steel Swords & 1 Halberd (front-right open spotlight: X = +0.72, Y = -0.60)!
    rack_c = Vector((0.72, -0.60, z_pad + 0.005))
    rack_rm = rot_deg(0, 0, -20.0)
    rw = 0.76
    rh = 1.06
    # Twin A-frame oak trestle ends + base sword-tip trough + slotted upper crossbar
    for sx in (-rw * 0.5, rw * 0.5):
        bm_add_chamfer_box(bm_oak, rack_c + (rack_rm @ Vector((sx, 0.0, 0.036))), (0.068, 0.42, 0.068), rack_rm, bevel=0.008)
        bm_add_beam_between(bm_oak, rack_c + (rack_rm @ Vector((sx, -0.15, 0.05))), rack_c + (rack_rm @ Vector((sx, 0.04, rh))), 0.056, 0.058)
        bm_add_beam_between(bm_oak, rack_c + (rack_rm @ Vector((sx, 0.17, 0.05))), rack_c + (rack_rm @ Vector((sx, 0.04, rh))), 0.056, 0.058)
        bm_add_chamfer_box(bm_iron, rack_c + (rack_rm @ Vector((sx, 0.04, rh - 0.05))), (0.078, 0.090, 0.052), rack_rm, bevel=0.005)
    # Lower trough & upper weapon rest rail
    bm_add_chamfer_box(bm_wood_lt, rack_c + (rack_rm @ Vector((0.0, -0.05, 0.08))), (rw + 0.08, 0.16, 0.044), rack_rm, bevel=0.006)
    bm_add_chamfer_box(bm_oak, rack_c + (rack_rm @ Vector((0.0, -0.12, 0.12))), (rw + 0.08, 0.034, 0.068), rack_rm, bevel=0.005)
    bm_add_chamfer_box(bm_oak, rack_c + (rack_rm @ Vector((0.0, 0.04, rh - 0.05))), (rw + 0.12, 0.068, 0.072), rack_rm, bevel=0.007)
    bm_add_chamfer_box(bm_oak, rack_c + (rack_rm @ Vector((0.0, 0.04, rh * 0.50))), (rw + 0.04, 0.050, 0.058), rack_rm, bevel=0.006)

    # 3 Gleaming Forged Steel Swords resting cleanly upright/angled on the weapon rack!
    # Sword 1: Broad medieval arming sword (left slot, hilt UP for instant readability!)
    _add_forged_sword(
        bm_steel, bm_brass, bm_leather,
        base_pt=rack_c + (rack_rm @ Vector((-0.26, 0.03, 1.18))),
        tip_pt=rack_c + (rack_rm @ Vector((-0.26, -0.05, 0.10))),
        blade_w=0.068, guard_w=0.22, curved=False,
    )
    # Sword 2: Tall Occitan two-handed bastard sword (center-left slot, hilt UP!)
    _add_forged_sword(
        bm_steel, bm_brass, bm_leather,
        base_pt=rack_c + (rack_rm @ Vector((-0.07, 0.03, 1.34))),
        tip_pt=rack_c + (rack_rm @ Vector((-0.07, -0.05, 0.10))),
        blade_w=0.074, guard_w=0.27, curved=False,
    )
    # Sword 3: Curved-point medieval falchion / shortsword (center-right slot, hilt UP!)
    _add_forged_sword(
        bm_steel, bm_brass, bm_leather,
        base_pt=rack_c + (rack_rm @ Vector((0.12, 0.03, 1.08))),
        tip_pt=rack_c + (rack_rm @ Vector((0.12, -0.05, 0.10))),
        blade_w=0.072, guard_w=0.19, curved=True,
    )
    # 1 Gleaming Forged Steel Halberd standing tall in the outer right rack slot (H ~1.68!)
    _add_forged_halberd(
        bm_wood_lt, bm_steel, bm_iron,
        base_pt=rack_c + (rack_rm @ Vector((0.28, -0.06, 0.08))),
        top_pt=rack_c + (rack_rm @ Vector((0.30, 0.06, 1.70))),
    )

    parts = [
        ("Sm_Pad", bm_pad, mat_pad, False),
        ("Sm_FlagstoneA", bm_flag_a, mat_flag_a, False),
        ("Sm_FlagstoneB", bm_flag_b, mat_flag_b, False),
        ("Sm_HearthStone", bm_stone, mat_stone, False),
        ("Sm_HearthQuoins", bm_quoin, mat_quoin, False),
        ("Sm_Soot", bm_soot, mat_soot, False),
        ("Sm_Embers", bm_ember, mat_ember, False),
        ("Sm_EmbersHot", bm_ember_hot, mat_ember_hot, False),
        ("Sm_Oak", bm_oak, mat_oak, False),
        ("Sm_WoodLight", bm_wood_lt, mat_wood_lt, False),
        ("Sm_StumpTop", bm_stump_top, mat_stump_top, False),
        ("Sm_ShakeA", bm_shake_a, mat_shake_a, False),
        ("Sm_ShakeB", bm_shake_b, mat_shake_b, False),
        ("Sm_Leather", bm_leather, mat_leather, True),
        ("Sm_CastIron", bm_iron, mat_iron, True),
        ("Sm_ForgedSteel", bm_steel, mat_steel, False),
        ("Sm_Brass", bm_brass, mat_brass, True),
        ("Sm_QuenchWater", bm_water, mat_water, True),
        ("Sm_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_smithy_forge", objs, mobile_target_tris=9000)


# ===========================================================================
# 4. TERRAIN_BOUNTY_BOARD — Valfoix Guild Bounty & Noticeboard (~1.5 x 1.0, H ~2.15)
# ===========================================================================

def _add_parchment_notice(bm_paper, bm_ink, bm_wax, bm_brass, center, size, normal_sign=-1.0, tilt_deg=0.0, has_portrait=False, seed=1):
    """
    Create a crisp layered cream parchment bounty notice cleanly proud of the oak noticeboard,
    complete with raised charcoal ink script/sketch lines, subtle curled bottom corner, and crimson wax seal!
    """
    c = Vector(center)
    w, h = size
    rm = rot_deg(0.0, tilt_deg, 0.0)
    ny = float(normal_sign)  # -1 for front (-Y), +1 for back (+Y)

    # Thickened parchment sheet (zero paper-thin coplanar Z-fighting!)
    bm_add_chamfer_box(bm_paper, c, (w, 0.010, h), rm, bevel=0.002)

    # Tiny raised charcoal ink header + text lines (or outlaw portrait sketch box!) cleanly offset by 0.009!
    ink_y = ny * 0.0085
    # Bold title bar near top
    bm_add_chamfer_box(bm_ink, c + (rm @ Vector((0.0, ink_y, h * 0.30))), (w * 0.68, 0.006, h * 0.075), rm, bevel=0.0)
    if has_portrait:
        # Wanted poster portrait frame & silhouette head
        bm_add_chamfer_box(bm_ink, c + (rm @ Vector((0.0, ink_y, h * 0.04))), (w * 0.48, 0.006, h * 0.28), rm, bevel=0.0)
        for rz in (-0.20, -0.32):
            bm_add_chamfer_box(bm_ink, c + (rm @ Vector((0.0, ink_y, h * rz))), (w * 0.66, 0.006, h * 0.045), rm, bevel=0.0)
    else:
        for rz, rw_f in [(0.12, 0.72), (-0.02, 0.64), (-0.16, 0.70), (-0.30, 0.48)]:
            bm_add_chamfer_box(bm_ink, c + (rm @ Vector((-(1.0 - rw_f) * w * 0.15, ink_y, h * rz))), (w * rw_f, 0.006, h * 0.042), rm, bevel=0.0)

    # Crisp crimson wax seal stamped cleanly at top-center or bottom-right corner (+ optional ribbon tail!)
    seal_x = w * 0.24 if (seed % 2 == 0) else 0.0
    seal_z = -h * 0.34 if (seed % 2 == 0) else h * 0.38
    bm_add_icosphere(bm_wax, c + (rm @ Vector((seal_x, ny * 0.012, seal_z))), 0.027, (1.0, 0.52, 1.0), rm, subdivs=1)
    if seed % 2 == 0:
        bm_add_chamfer_box(bm_wax, c + (rm @ Vector((seal_x, ny * 0.009, seal_z - 0.032))), (0.024, 0.006, 0.042), rm, bevel=0.002)
    # Brass tack pin at top center
    bm_add_icosphere(bm_brass, c + (rm @ Vector((0.0, ny * 0.010, h * 0.42))), 0.012, (1.0, 0.65, 1.0), rm, subdivs=1)


def build_terrain_bounty_board():
    clear_scene()
    rng = random.Random(904)
    objs = []

    # Valfoix Guild Square Palette
    mat_base = make_pbr_mat("Bty_BaseStone", "#6e6860", roughness=0.88, mobile_mat_type=0)
    mat_cob_a = make_pbr_mat("Bty_CobbleA", "#8c8478", roughness=0.84, mobile_mat_type=0)
    mat_cob_b = make_pbr_mat("Bty_CobbleB", "#756f66", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Bty_OakFrame", "#4a3422", roughness=0.80, mobile_mat_type=0)
    mat_plank = make_pbr_mat("Bty_BoardPlank", "#684b30", roughness=0.82, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Bty_SlateA", "#46505c", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Bty_SlateB", "#37404c", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Bty_Ridge", "#5c6572", roughness=0.79, mobile_mat_type=0)
    mat_paper_a = make_pbr_mat("Bty_ParchmentA", "#ede1c4", roughness=0.84, mobile_mat_type=0)
    mat_paper_b = make_pbr_mat("Bty_ParchmentB", "#dfcfa6", roughness=0.86, mobile_mat_type=0)
    mat_ink = make_pbr_mat("Bty_InkDark", "#3a3026", roughness=0.88, mobile_mat_type=0)
    mat_wax = make_pbr_mat("Bty_WaxSeal", "#a81d1d", roughness=0.45, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Bty_Iron", "#2b2d33", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_gold = make_pbr_mat("Bty_BrassGold", "#dba83b", metallic=0.76, roughness=0.32, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Bty_LanternGlow", "#f59e0b", roughness=0.26, emission_hex="#f59e0b", emission_strength=3.2, mobile_mat_type=3)
    mat_barrel = make_pbr_mat("Bty_BarrelWood", "#6d4e32", roughness=0.82, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Bty_Moss", "#4c6234", roughness=0.88, mobile_mat_type=0)

    bm_base = bmesh.new()
    bm_cob_a = bmesh.new()
    bm_cob_b = bmesh.new()
    bm_oak = bmesh.new()
    bm_plank = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_paper_a = bmesh.new()
    bm_paper_b = bmesh.new()
    bm_ink = bmesh.new()
    bm_wax = bmesh.new()
    bm_iron = bmesh.new()
    bm_gold = bmesh.new()
    bm_barrel = bmesh.new()
    bm_moss = bmesh.new()

    # 1. Grounded Cobblestone Plinth (~1.48 x 0.96, Z = 0.0..0.065)
    z_pad = 0.062
    add_cobble_pad(bm_base, bm_cob_a, bm_cob_b, 0.0, 0.0, 1.48, 0.96, z_h=z_pad, nx=5, ny=3, seed=904)
    for mx, my in [(-0.66, 0.40), (0.66, 0.38), (-0.64, -0.38)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.042)), (0.16, 0.12, 0.062), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.022)

    # 2. Twin Sturdy Oak Posts + Stone Pier Sockets + Diagonal Braces!
    # Shifted very slightly -X (-0.08) so the hanging lantern + oak ale barrel on +X stay cleanly within 1.5 x 1.0!
    bx_c = -0.08
    px_l, px_r = bx_c - 0.46, bx_c + 0.46   # -0.54 .. +0.38
    py_b = 0.04
    z_eave = 1.78
    z_peak = 2.15

    for sx in (px_l, px_r):
        # Chamfered limestone plinth socket + forged iron base collar
        bm_add_chamfer_box(bm_cob_a, Vector((sx, py_b, z_pad + 0.075)), (0.19, 0.19, 0.15), bevel=0.016)
        bm_add_chamfer_box(bm_oak, Vector((sx, py_b, 0.5 * (z_pad + z_eave - 0.02))), (0.11, 0.11, (z_eave - 0.02) - z_pad), bevel=0.010)
        bm_add_chamfer_box(bm_iron, Vector((sx, py_b, z_pad + 0.18)), (0.126, 0.126, 0.032), bevel=0.004)
        # Eave cross tie-beam + front/rear canopy knee-braces (tucked cleanly BELOW slate roof plane!)
        bm_add_chamfer_box(bm_oak, Vector((sx, py_b, z_eave - 0.08)), (0.092, 0.58, 0.080), bevel=0.008)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((sx, py_b, z_eave - 0.34)), Vector((sx, py_b + sy * 0.24, z_eave - 0.08)), 0.052, 0.056)
        # Miniature gable king-post & rafters tucked cleanly beneath slate roof sheathing (ZERO poke-through!)
        bm_add_beam_between(bm_oak, Vector((sx, py_b, z_eave - 0.08)), Vector((sx, py_b, z_peak - 0.09)), 0.054, 0.058)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((sx, py_b + sy * 0.26, z_eave - 0.08)), Vector((sx, py_b, z_peak - 0.09)), 0.048, 0.052)

    # Top header beam, lower board sill, and longitudinal canopy purlins (cleanly under roof!)
    bm_add_chamfer_box(bm_oak, Vector((bx_c, py_b, 1.56)), (1.06, 0.095, 0.090), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((bx_c, py_b, 0.62)), (1.06, 0.105, 0.095), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((bx_c, py_b, z_peak - 0.09)), (1.14, 0.058, 0.062), bevel=0.007)
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((bx_c, py_b + sy * 0.25, z_eave - 0.08)), (1.14, 0.056, 0.060), bevel=0.007)

    # 3. Pitched Slate-Shingle Mini Canopy Roof (Z = 1.74..2.15, ridge along X — bright open sightline to notices!)
    bm_ridge_tmp = bmesh.new()
    add_pitched_shingled_roof(
        bm_slate_a,
        bm_slate_b,
        bm_ridge_tmp,
        bm_oak,
        cx=bx_c,
        cy=py_b,
        half_len_x=0.52,
        half_span_y=0.27,
        z_eave=z_eave - 0.03,
        z_peak=z_peak - 0.03,
        overhang_x=0.13,
        overhang_y=0.10,
        courses=4,
        shingles_per_row=7,
        shingle_thick=0.022,
        seed=904,
    )
    bm_ridge_tmp.free()
    # Delicate scaled saddle ridge cap tiles crowning the canopy at Z ~2.15!
    dx_can = 0.52 + 0.13
    n_rt = 7
    rt_step = (dx_can * 2.02) / float(n_rt)
    for ri in range(n_rt):
        rx_p = bx_c - dx_can * 1.01 + (ri + 0.5) * rt_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((rx_p, py_b, (z_peak - 0.03) + 0.088 + 0.003 * (ri % 2))),
            (rt_step * 0.95, 0.125, 0.062),
            bevel=0.016,
        )

    # 4. Broad Planked Oak Noticeboard (X: -0.49..+0.33, Z: 0.66..1.52) + Guild Crest Header!
    n_planks = 6
    board_w = 0.84
    pw = board_w / float(n_planks)
    for pi in range(n_planks):
        px = bx_c - board_w * 0.5 + (pi + 0.5) * pw
        bm_add_chamfer_box(bm_plank, Vector((px, py_b, 1.09)), (pw * 0.94, 0.056, 0.86), bevel=0.005)
    # Recessed decorative molding frame & forged iron corner brackets on both faces
    for sy in (-1.0, 1.0):
        for sx in (-1.0, 1.0):
            for sz in (0.68, 1.50):
                bm_add_chamfer_box(bm_iron, Vector((bx_c + sx * 0.42, py_b + sy * 0.042, sz)), (0.090, 0.022, 0.052), bevel=0.004)
    # Rear oak Z-brace battens on back (+Y) face for rich 360-degree diorama craft!
    bm_add_chamfer_box(bm_oak, Vector((bx_c, py_b + 0.036, 0.82)), (0.82, 0.030, 0.064), bevel=0.005)
    bm_add_chamfer_box(bm_oak, Vector((bx_c, py_b + 0.036, 1.38)), (0.82, 0.030, 0.064), bevel=0.005)
    bm_add_beam_between(bm_oak, Vector((bx_c - 0.36, py_b + 0.036, 0.84)), Vector((bx_c + 0.36, py_b + 0.036, 1.36)), 0.052, 0.028)
    # Small sculpted brass guild shield crest centered on the front header lintel!
    bm_add_chamfer_box(bm_gold, Vector((bx_c, py_b - 0.058, 1.56)), (0.13, 0.026, 0.14), bevel=0.012)
    bm_add_chamfer_box(bm_wax, Vector((bx_c, py_b - 0.072, 1.56)), (0.075, 0.012, 0.085), bevel=0.006)

    # 5. Layered Cream Parchment Bounty Notices Pinned with Crimson Wax Seals!
    # Front (-Y) face: 6 varied layered wanted posters & guild decrees cleanly staggered in Y & bathed in light!
    y_board_front = py_b - 0.038  # board front face is at py_b - 0.028 -> >= 0.010 gap!
    notices_front = [
        # (x_off, z_pos, y_layer, (w, h), tilt_deg, paper_bm, has_portrait, seed)
        (-0.26, 1.28, 0.000, (0.24, 0.28), -4.5, bm_paper_a, True, 11),
        (0.02, 1.30, 0.000, (0.26, 0.25), 2.5, bm_paper_b, False, 12),
        (0.26, 1.26, 0.012, (0.22, 0.26), -6.0, bm_paper_a, True, 13),
        (-0.24, 0.92, 0.000, (0.26, 0.27), 3.5, bm_paper_b, False, 14),
        (0.05, 0.89, 0.012, (0.25, 0.30), -2.5, bm_paper_a, True, 15),
        (0.28, 0.91, 0.000, (0.20, 0.23), 5.5, bm_paper_b, False, 16),
    ]
    for xo, zp, yl, sz, td, pbm, port, sd in notices_front:
        _add_parchment_notice(
            pbm, bm_ink, bm_wax, bm_gold,
            center=Vector((bx_c + xo, y_board_front - yl, zp)),
            size=sz, normal_sign=-1.0, tilt_deg=td, has_portrait=port, seed=sd,
        )

    # Miniature forged-iron dagger pinning the top-right outlaw bounty notice at an angle!
    dg_pt = Vector((bx_c + 0.30, y_board_front - 0.022, 1.36))
    bm_add_cyl_between(bm_iron, dg_pt, dg_pt + Vector((0.02, -0.05, 0.02)), 0.010, 0.006, segs=6)
    bm_add_chamfer_box(bm_gold, dg_pt + Vector((0.02, -0.052, 0.02)), (0.055, 0.014, 0.014), rot_deg(15, 0, -20), bevel=0.003)
    bm_add_cyl_between(bm_oak, dg_pt + Vector((0.02, -0.054, 0.02)), dg_pt + Vector((0.04, -0.105, 0.04)), 0.012, 0.010, segs=6)

    # Back (+Y) face: 2 weathered guild decrees tucked cleanly proud of rear Z-bracing
    y_board_back = py_b + 0.062
    _add_parchment_notice(bm_paper_b, bm_ink, bm_wax, bm_gold, Vector((bx_c - 0.16, y_board_back, 1.10)), (0.24, 0.28), normal_sign=1.0, tilt_deg=3.0, has_portrait=False, seed=21)
    _add_parchment_notice(bm_paper_a, bm_ink, bm_wax, bm_gold, Vector((bx_c + 0.16, y_board_back, 1.07)), (0.22, 0.25), normal_sign=1.0, tilt_deg=-4.5, has_portrait=True, seed=22)

    # 6. Wrought-Iron Hanging Glowing Amber Lantern (#f59e0b, mobile_mat_type=3) on Right Post!
    lan_x = px_r + 0.26  # +0.64 (cleanly inside 1.5 footprint!)
    lan_z = 1.54
    bm_add_chamfer_box(bm_iron, Vector((px_r + 0.062, py_b, lan_z - 0.06)), (0.028, 0.062, 0.24), bevel=0.004)
    bm_add_cyl_between(bm_iron, Vector((px_r + 0.05, py_b, lan_z)), Vector((lan_x + 0.04, py_b, lan_z)), 0.016, 0.014, segs=7)
    # Scrolled diagonal iron bracket strut
    scroll_pts = [
        Vector((px_r + 0.06, py_b, lan_z - 0.18)),
        Vector((px_r + 0.16, py_b, lan_z - 0.08)),
        Vector((px_r + 0.22, py_b, lan_z - 0.01)),
    ]
    loft_tube(bm_iron, scroll_pts, [0.013, 0.012, 0.012], segs=6)
    objs.extend(build_medieval_lantern("Bty_Lantern", (lan_x, py_b, lan_z - 0.01), scale=0.82, mat_iron=mat_iron, mat_glow=mat_glow, yaw_deg=22.0))

    # 7. Oak Ale Barrel Flanking the Right Side Beneath the Glowing Lantern (+ rolled parchment scroll atop!)
    bar_c = Vector((0.50, -0.18, z_pad + 0.006))
    add_wooden_barrel(bm_barrel, bm_iron, None, bar_c, radius=0.185, height=0.44, seed=904)
    # Rolled guild proclamation scroll tied with red wax ribbon resting atop barrel lid!
    sc_rm = rot_deg(0, 0, -28.0)
    bm_add_cyl_between(bm_paper_a, bar_c + (sc_rm @ Vector((-0.11, 0.0, 0.455))), bar_c + (sc_rm @ Vector((0.11, 0.0, 0.455))), 0.026, 0.026, segs=8)
    bm_add_cyl_between(bm_wax, bar_c + (sc_rm @ Vector((-0.015, 0.0, 0.455))), bar_c + (sc_rm @ Vector((0.015, 0.0, 0.455))), 0.030, 0.030, segs=8)

    # Small dressed limestone stepping block / curb stone balancing the far-left base
    bm_add_chamfer_box(bm_cob_a, Vector((-0.56, -0.24, z_pad + 0.065)), (0.24, 0.20, 0.13), rot_deg(0, 0, 12.0), bevel=0.016)

    parts = [
        ("Bty_Base", bm_base, mat_base, False),
        ("Bty_CobbleA", bm_cob_a, mat_cob_a, False),
        ("Bty_CobbleB", bm_cob_b, mat_cob_b, False),
        ("Bty_Oak", bm_oak, mat_oak, False),
        ("Bty_BoardPlanks", bm_plank, mat_plank, False),
        ("Bty_SlateA", bm_slate_a, mat_slate_a, False),
        ("Bty_SlateB", bm_slate_b, mat_slate_b, False),
        ("Bty_Ridge", bm_ridge, mat_ridge, False),
        ("Bty_ParchmentA", bm_paper_a, mat_paper_a, False),
        ("Bty_ParchmentB", bm_paper_b, mat_paper_b, False),
        ("Bty_Ink", bm_ink, mat_ink, False),
        ("Bty_WaxSeals", bm_wax, mat_wax, True),
        ("Bty_Iron", bm_iron, mat_iron, True),
        ("Bty_Gold", bm_gold, mat_gold, True),
        ("Bty_Barrel", bm_barrel, mat_barrel, False),
        ("Bty_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_bounty_board", objs, mobile_target_tris=9000)


# ===========================================================================
# CLI Entrypoint (supports `-- <asset_id>` filtering!)
# ===========================================================================

BUILDERS = {
    "terrain_market_stall": build_terrain_market_stall,
    "terrain_city_corner_tower": build_terrain_city_corner_tower,
    "terrain_smithy_forge": build_terrain_smithy_forge,
    "terrain_bounty_board": build_terrain_bounty_board,
}

ALIASES = {
    "market": "terrain_market_stall",
    "stall": "terrain_market_stall",
    "tower": "terrain_city_corner_tower",
    "bastion": "terrain_city_corner_tower",
    "corner_tower": "terrain_city_corner_tower",
    "smithy": "terrain_smithy_forge",
    "forge": "terrain_smithy_forge",
    "bounty": "terrain_bounty_board",
    "board": "terrain_bounty_board",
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

    for asset_id in selected:
        print(f"\n=== Building {asset_id} ===")
        BUILDERS[asset_id]()

    print("\n[TERRAIN VALFOIX LIFE] All requested terrain pieces built & verified!")
