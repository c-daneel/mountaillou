"""
MONTAILLOU TABLETOP RPG — Batch 2: Montaillou Village (East & Pasture Ostals)
Blender 5.2.1 architectural sculpt, GLB + mobile JSON export, and 4-angle QA sheets.

Builds 5 unique medieval Pyrenean buildings (front facing -Y, grounded at Z = 0):
  1. bldg_village_bakery     — Village Baker's Ostal (domed red-brick bread oven, striped awning & loaves, terracotta roof)
  2. bldg_east_lane_ostal    — East Lane Ostal (tall narrow 2-story slate house, front dormer, X-timbering, casks & autumn vine)
  3. bldg_southeast_ostal    — South-East Ostal (stout 4-sided hipped mossy-slate roof, twin vents, cellar bulkhead doors, barrels)
  4. bldg_west_pasture_ostal — West Pasture Ostal (thick layered golden thatch roof, hay-loft pulley beam, dry-stone paddock fence)
  5. bldg_east_pasture_ostal — East Pasture Ostal (asymmetric saltbox roof over rear goat-shed, mossy cobble plinth, recessed firewood alcove)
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
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    add_corner_quoins,
    add_medieval_window,
    add_pitched_shingled_roof,
    add_rustic_wall_stones,
    add_stone_chimney,
    add_wooden_barrel,
    bm_add_arch_wall,
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
    bm_add_gable_prism,
    bm_add_gable_tri,
)


# ---------------------------------------------------------------------------
# Shared Architectural Helpers for Batch 2
# ---------------------------------------------------------------------------

def finish_building(bldg_id, parts, mobile_target_tris=6500):
    """Convert BMesh batches to scene objects and run dual export + 4-angle QA sheet."""
    objs = []
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()
    export_and_verify_terrain(bldg_id, objs, mobile_target_tris=mobile_target_tris)


def add_plinth_cobbles(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth, rng, mossy=False):
    """Build a solid chamfered plinth ringed with perimeter cobbles and optional moss clumps."""
    bm_add_chamfer_box(
        bm_plinth,
        Vector((cx, cy, z_plinth * 0.5)),
        (hx * 2.0 + 0.18, hy * 2.0 + 0.18, z_plinth),
        bevel=0.036,
        segs=1,
    )
    nx = max(5, int(round(hx * 5.2)))
    ny = max(5, int(round(hy * 5.2)))
    for sy in (-1.0, 1.0):
        for i in range(nx):
            fx = cx - hx - 0.04 + (2.0 * hx + 0.08) * (i / float(max(1, nx - 1)))
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 0) else bm_quoin,
                Vector((fx, cy + sy * (hy + 0.085), z_plinth * 0.52)),
                (rng.uniform(0.22, 0.34), 0.115, rng.uniform(z_plinth * 0.80, z_plinth * 1.08)),
                rot_deg(0, 0, rng.uniform(-3.5, 3.5)),
                bevel=0.022 if mossy else 0.016,
            )
    for sx in (-1.0, 1.0):
        for i in range(ny):
            fy = cy - hy + (2.0 * hy) * (i / float(max(1, ny - 1)))
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 1) else bm_quoin,
                Vector((cx + sx * (hx + 0.085), fy, z_plinth * 0.52)),
                (0.115, rng.uniform(0.20, 0.32), rng.uniform(z_plinth * 0.80, z_plinth * 1.08)),
                rot_deg(0, 0, rng.uniform(-3.5, 3.5)),
                bevel=0.022 if mossy else 0.016,
            )
    if bm_moss is not None:
        m_count = 14 if mossy else 5
        for mi in range(m_count):
            side = mi % 4
            if side == 0:
                mx = cx + rng.uniform(-hx, hx)
                my = cy - hy - rng.uniform(0.08, 0.15)
            elif side == 1:
                mx = cx + rng.uniform(-hx, hx)
                my = cy + hy + rng.uniform(0.08, 0.15)
            elif side == 2:
                mx = cx - hx - rng.uniform(0.08, 0.15)
                my = cy + rng.uniform(-hy, hy)
            else:
                mx = cx + hx + rng.uniform(0.08, 0.15)
                my = cy + rng.uniform(-hy, hy)
            bm_add_chamfer_box(
                bm_moss,
                Vector((mx, my, 0.055 if mossy else 0.042)),
                (rng.uniform(0.18, 0.36), rng.uniform(0.14, 0.26), rng.uniform(0.07, 0.12) if mossy else 0.075),
                rot_deg(0, 0, rng.uniform(0, 90)),
                bevel=0.032,
            )


def add_plank_door(
    bm_frame,
    bm_door,
    bm_iron,
    bm_step,
    door_x,
    door_y,
    z_base=0.11,
    door_w=0.72,
    door_h=1.22,
    normal_y=-1.0,
    carved_lintel_bm=None,
    dutch_split=False,
):
    """Build a detailed recessed plank medieval door on a -Y or +Y wall with zero Z-fighting."""
    ny = normal_y  # -1 for front (-Y), +1 for rear (+Y)
    # Grounded stone threshold step
    if bm_step is not None:
        bm_add_chamfer_box(
            bm_step,
            Vector((door_x, door_y + ny * 0.18, z_base * 0.56)),
            (door_w + 0.28, 0.38, z_base * 1.12),
            bevel=0.018,
        )
    # Jambs + lintel proud of wall
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_frame,
            Vector((door_x + sx * (door_w * 0.5 + 0.055), door_y + ny * 0.034, z_base + door_h * 0.5)),
            (0.105, 0.095, door_h),
            bevel=0.010,
        )
    if carved_lintel_bm is not None:
        # Carved pale stone lintel block with raised medallion centerpiece & corbels
        lz = z_base + door_h + 0.075
        bm_add_chamfer_box(
            carved_lintel_bm,
            Vector((door_x, door_y + ny * 0.048, lz)),
            (door_w + 0.34, 0.125, 0.165),
            bevel=0.014,
        )
        # Carved raised stone hood molding above lintel
        bm_add_chamfer_box(
            carved_lintel_bm,
            Vector((door_x, door_y + ny * 0.070, lz + 0.092)),
            (door_w + 0.42, 0.088, 0.048),
            bevel=0.008,
        )
        # Carved diamond/rosette relief emblem in the center of the lintel
        bm_add_chamfer_box(
            carved_lintel_bm,
            Vector((door_x, door_y + ny * 0.115, lz)),
            (0.11, 0.032, 0.11),
            rot_deg(0, 45, 0),
            bevel=0.008,
        )
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(
                carved_lintel_bm,
                Vector((door_x + sx * (door_w * 0.32), door_y + ny * 0.108, lz)),
                (0.08, 0.022, 0.045),
                bevel=0.005,
            )
    else:
        bm_add_chamfer_box(
            bm_frame,
            Vector((door_x, door_y + ny * 0.038, z_base + door_h + 0.045)),
            (door_w + 0.24, 0.105, 0.105),
            bevel=0.010,
        )

    # Vertical oak planks recessed cleanly behind jambs
    n_planks = 5
    pw = door_w / float(n_planks)
    for pi in range(n_planks):
        px = door_x - door_w * 0.5 + (pi + 0.5) * pw
        bm_add_chamfer_box(
            bm_door,
            Vector((px, door_y + ny * 0.018, z_base + door_h * 0.5)),
            (pw * 0.94, 0.045, door_h - 0.01),
            bevel=0.006,
        )
    if dutch_split:
        # Horizontal Dutch stable-door split rail & shelf ledge at mid-height
        bm_add_chamfer_box(
            bm_frame,
            Vector((door_x, door_y + ny * 0.048, z_base + door_h * 0.52)),
            (door_w + 0.02, 0.056, 0.052),
            bevel=0.006,
        )

    # Forged iron strap hinges + pull ring
    for hz in (z_base + door_h * 0.24, z_base + door_h * 0.76):
        bm_add_chamfer_box(
            bm_iron,
            Vector((door_x - door_w * 0.16, door_y + ny * 0.048, hz)),
            (door_w * 0.62, 0.020, 0.048),
            bevel=0.004,
        )
        bm_add_cyl_between(
            bm_iron,
            Vector((door_x - door_w * 0.46, door_y + ny * 0.055, hz - 0.04)),
            Vector((door_x - door_w * 0.46, door_y + ny * 0.055, hz + 0.04)),
            0.017,
            segs=8,
        )
    h_pt = Vector((door_x + door_w * 0.32, door_y + ny * 0.052, z_base + door_h * 0.46))
    bm_add_chamfer_box(bm_iron, h_pt, (0.055, 0.022, 0.090), bevel=0.006)
    for rk in range(8):
        a0 = 2.0 * math.pi * rk / 8.0
        a1 = 2.0 * math.pi * (rk + 1) / 8.0
        p0 = h_pt + Vector((math.cos(a0) * 0.040, ny * 0.022, -0.042 + math.sin(a0) * 0.040))
        p1 = h_pt + Vector((math.cos(a1) * 0.040, ny * 0.022, -0.042 + math.sin(a1) * 0.040))
        bm_add_cyl_between(bm_iron, p0, p1, 0.009, segs=6)


def add_horizontal_barrel(bm_wood, bm_iron, center, axis="Y", radius=0.20, length=0.46):
    """Add a horizontal banded oak cask resting along X or Y (for stacked cask pyramids)."""
    c = Vector(center)
    segs = 14
    t_vals = [-0.5, -0.28, 0.0, 0.28, 0.5]
    r_vals = [radius * 0.85, radius * 0.98, radius * 1.03, radius * 0.98, radius * 0.85]
    ax = Vector((1, 0, 0)) if axis == "X" else Vector((0, 1, 0))
    u = Vector((0, 1, 0)) if axis == "X" else Vector((1, 0, 0))
    v = Vector((0, 0, 1))

    rings = []
    for tv, rv in zip(t_vals, r_vals):
        pt = c + ax * (tv * length)
        rings.append([
            bm_wood.verts.new(pt + (u * math.cos(2.0 * math.pi * k / segs) + v * math.sin(2.0 * math.pi * k / segs)) * rv)
            for k in range(segs)
        ])
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_wood.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_wood.faces.new(list(reversed(rings[0])))
    bm_wood.faces.new(rings[-1])

    # 3 forged iron hoops around horizontal cask
    for tv, rv in [(-0.34, radius * 0.985), (0.0, radius * 1.055), (0.34, radius * 0.985)]:
        p0 = c + ax * (tv * length - 0.015)
        p1 = c + ax * (tv * length + 0.015)
        bm_add_cyl_between(bm_iron, p0, p1, rv, rv, segs=segs, cap=True)


def add_flour_sack(bm_sack, bm_tie, pos_bottom, radius=0.17, height=0.40, tilt_deg=(0, 0, 0)):
    """Add a plump tied medieval burlap flour/grain sack grounded at pos_bottom."""
    c = Vector(pos_bottom)
    rm = rot_deg(*tilt_deg)
    segs = 10
    profile = [
        (0.0, radius * 0.78, 1.0, 0.88),
        (height * 0.24, radius * 1.06, 1.05, 0.92),
        (height * 0.56, radius * 0.96, 1.02, 0.90),
        (height * 0.80, radius * 0.42, 0.92, 0.92),
        (height * 0.88, radius * 0.30, 0.95, 0.95),
        (height * 1.02, radius * 0.54, 1.05, 0.86),
    ]
    rings = []
    for rz, rr, sx, sy in profile:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lp = Vector((math.cos(a) * rr * sx, math.sin(a) * rr * sy, rz))
            ring.append(bm_sack.verts.new(c + (rm @ lp)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_sack.faces.new(list(reversed(rings[0])))
    bm_sack.faces.new(rings[-1])
    # Twine rope tie around sack neck
    p_a = c + (rm @ Vector((0, 0, height * 0.84)))
    p_b = c + (rm @ Vector((0, 0, height * 0.90)))
    bm_add_cyl_between(bm_tie, p_a, p_b, radius * 0.36, radius * 0.36, segs=segs, cap=True)


def add_terracotta_roof(
    bm_tile_a,
    bm_tile_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_len_x,
    half_span_y,
    z_eave,
    z_peak,
    overhang_x=0.22,
    overhang_y=0.24,
    courses=5,
    cols=9,
    seed=31,
):
    """
    Build a warm Mediterranean/Pyrenean pitched terracotta pan-and-barrel tile roof (ridge along X).
    Uses flat under-pans + crisp half-round cover barrel tiles for unmistakable silhouette!
    """
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)
    z_eave_tip = z_eave - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_peak - z_eave_tip)

    # 1. Watertight wooden deck sheathing underneath
    sheath_thick = 0.072
    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        rmat = Matrix.Rotation(-sy * slope_ang, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * (sheath_thick * 0.52),
            (dx_half * 2.0 - 0.04, slope_len + 0.04, sheath_thick),
            rmat,
            bevel=0.008,
        )

    # Exposed timber eaves rafters & gable bargeboards
    n_rafters = max(6, int(dx_half * 4.2))
    for i in range(n_rafters):
        tx = -dx_half + 0.10 + (2.0 * dx_half - 0.20) * (i / float(max(1, n_rafters - 1)))
        for sy in (-1.0, 1.0):
            p_top = Vector((cx + tx, cy + sy * (half_span_y * 0.65), z_eave + rise * 0.35 - 0.085))
            p_bot = Vector((cx + tx, cy + sy * (dy_half + 0.04), z_eave_tip - 0.075))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.060, 0.065, bevel=0.0)
    for sx in (-1.0, 1.0):
        bx = cx + sx * (dx_half - 0.025)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(
                bm_wood,
                Vector((bx, cy, z_peak - 0.045)),
                Vector((bx, cy + sy * (dy_half + 0.02), z_eave_tip - 0.055)),
                0.052,
                0.100,
                bevel=0.006,
            )

    # 2. Terracotta pan beds + staggered curved barrel cover tiles running down the slope!
    total_w = dx_half * 2.04
    col_w = total_w / float(cols)
    course_step = slope_len / float(courses)
    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()

        # Under-pan layer
        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            base_pt = Vector((cx, cy, z_peak)) + down_dir * (frac_down * slope_len) + n_out * 0.012
            bm_add_chamfer_box(
                bm_tile_b if (ci % 2 == 0) else bm_tile_a,
                base_pt,
                (total_w * 0.99, course_step * 1.08, 0.024),
                rmat,
                bevel=0.0,
            )

        # Raised semicircular terracotta barrel cover tiles (imbrices)
        for col_i in range(cols + 1):
            tx = cx - dx_half * 1.0 + col_i * col_w
            for ci in range(courses):
                d0 = (1.0 - (ci + 1.0) / float(courses)) * slope_len
                d1 = (1.0 - ci / float(courses)) * slope_len + 0.035
                p0 = Vector((tx, cy, z_peak)) + down_dir * d0 + n_out * (0.040 + rng.uniform(-0.003, 0.005))
                p1 = Vector((tx, cy, z_peak)) + down_dir * d1 + n_out * (0.054 + rng.uniform(-0.003, 0.005))
                t_bm = bm_tile_a if ((col_i + ci + rng.randint(0, 1)) % 2 == 0) else bm_tile_b
                bm_add_cyl_between(t_bm, p0, p1, col_w * 0.25, col_w * 0.30, segs=6, cap=True)

    # 3. Heavy curved terracotta ridge cap tiles
    n_ridge = max(7, int(dx_half * 5.2))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        x0 = cx - dx_half * 1.02 + ri * r_step
        x1 = x0 + r_step * 1.06
        bm_add_cyl_between(
            bm_ridge,
            Vector((x0, cy, z_peak + 0.068)),
            Vector((x1, cy, z_peak + 0.074)),
            0.095,
            0.108,
            segs=7,
            cap=True,
        )


def add_clean_pitched_slate_roof(
    bm_roof_a,
    bm_roof_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_len_x,
    half_span_y,
    z_eave,
    z_peak,
    overhang_x=0.22,
    overhang_y=0.24,
    courses=7,
    shingles_per_row=9,
    seed=22,
):
    """Crisp low-poly watertight pitched slate roof (clean 12-tri flat-shaded shingles for sharp edges)."""
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)
    z_eave_tip = z_eave - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_peak - z_eave_tip)

    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        rmat = Matrix.Rotation(-sy * slope_ang, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * 0.038,
            (dx_half * 2.0 - 0.04, slope_len + 0.04, 0.072),
            rmat,
            bevel=0.0,
        )

    n_rafters = max(6, int(dx_half * 4.4))
    for i in range(n_rafters):
        tx = -dx_half + 0.10 + (2.0 * dx_half - 0.20) * (i / float(max(1, n_rafters - 1)))
        for sy in (-1.0, 1.0):
            p_top = Vector((cx + tx, cy + sy * (half_span_y * 0.65), z_eave + rise * 0.35 - 0.085))
            p_bot = Vector((cx + tx, cy + sy * (dy_half + 0.05), z_eave_tip - 0.075))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.060, 0.065, bevel=0.0)
    for sx in (-1.0, 1.0):
        bx = cx + sx * (dx_half - 0.025)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_wood, Vector((bx, cy, z_peak - 0.045)), Vector((bx, cy + sy * (dy_half + 0.02), z_eave_tip - 0.055)), 0.052, 0.100, bevel=0.006)

    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    total_w = dx_half * 2.04
    base_sh_w = total_w / float(shingles_per_row)
    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat_base = Matrix.Rotation(rx, 3, "X")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()
        rmat_c = Matrix.Rotation(rx + sy * math.radians(3.4), 3, "X")
        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            step_lift = 0.015 + 0.005 * (ci % 2)
            stagger = (0.5 * base_sh_w) if (ci % 2 == 1) else 0.0
            n_row = shingles_per_row + (1 if ci % 2 == 1 else 0)
            for si in range(n_row):
                x0 = -dx_half * 1.02 - stagger + si * base_sh_w
                x1 = x0 + base_sh_w
                cx0 = max(-dx_half * 1.02, x0)
                cx1 = min(dx_half * 1.02, x1)
                sw = cx1 - cx0
                if sw < 0.05:
                    continue
                sh_x = cx + 0.5 * (cx0 + cx1)
                base_pt = Vector((sh_x, cy, z_peak)) + down_dir * (frac_down * slope_len)
                j_out = rng.uniform(-0.003, 0.007)
                j_rot = Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "Y")
                target_bm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(target_bm, base_pt + n_out * (step_lift + j_out), (sw * 0.94, sh_len, 0.028), rmat_c @ j_rot, bevel=0.0)

    n_ridge = max(7, int(dx_half * 5.4))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        rx_pos = cx - dx_half * 1.02 + (ri + 0.5) * r_step
        bm_add_chamfer_box(bm_ridge, Vector((rx_pos, cy, z_peak + 0.058 + 0.005 * (ri % 2))), (r_step * 0.96, 0.21, 0.092), Matrix.Rotation(rng.uniform(-0.02, 0.02), 3, "Y"), bevel=0.022)


def add_hipped_shingled_roof(
    bm_roof_a,
    bm_roof_b,
    bm_roof_moss,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_x,
    half_y,
    z_eave,
    z_peak,
    ridge_half_x=0.44,
    overhang=0.24,
    courses=7,
    seed=303,
):
    """
    Build a true watertight 4-sided hipped (pyramidal-ridge) slate roof with:
    - Solid hipped frustum/prism core sheathing underneath
    - Exposed rafters around all 4 eaves
    - Staggered overlapping chamfered slate shingles clipped cleanly to each trapezoidal/triangular hip face
    - Sculpted hip-ridge cap stones along all 4 diagonal hip lines + top central ridge!
    """
    rng = random.Random(seed)
    ex = half_x + overhang
    ey = half_y + overhang
    z_eave_eff = z_eave + 0.05
    z_peak_eff = z_peak + 0.05
    # Drop eaves slightly along overhang slope
    slope_y = (z_peak_eff - z_eave_eff) / max(0.2, half_y)
    z_tip = z_eave_eff - overhang * slope_y

    # 1. Solid watertight hipped wooden roof deck (flat bottom at z_tip - 0.04, ridge at z_peak_eff)
    v_b = [
        bm_wood.verts.new(Vector((cx - ex, cy - ey, z_tip - 0.05))),
        bm_wood.verts.new(Vector((cx + ex, cy - ey, z_tip - 0.05))),
        bm_wood.verts.new(Vector((cx + ex, cy + ey, z_tip - 0.05))),
        bm_wood.verts.new(Vector((cx - ex, cy + ey, z_tip - 0.05))),
    ]
    v_t = [
        bm_wood.verts.new(Vector((cx - ex, cy - ey, z_tip))),
        bm_wood.verts.new(Vector((cx + ex, cy - ey, z_tip))),
        bm_wood.verts.new(Vector((cx + ex, cy + ey, z_tip))),
        bm_wood.verts.new(Vector((cx - ex, cy + ey, z_tip))),
    ]
    v_rl = bm_wood.verts.new(Vector((cx - ridge_half_x, cy, z_peak_eff)))
    v_rr = bm_wood.verts.new(Vector((cx + ridge_half_x, cy, z_peak_eff)))

    # Bottom cap + eaves fascia rim
    bm_wood.faces.new(list(reversed(v_b)))
    for i in range(4):
        ni = (i + 1) % 4
        bm_wood.faces.new((v_b[i], v_b[ni], v_t[ni], v_t[i]))
    # 4 hipped roof slope faces
    bm_wood.faces.new((v_t[0], v_t[1], v_rr, v_rl))  # Front (-Y) trapezoid
    bm_wood.faces.new((v_t[2], v_t[3], v_rl, v_rr))  # Back (+Y) trapezoid
    bm_wood.faces.new((v_t[3], v_t[0], v_rl))        # Left (-X) triangle
    bm_wood.faces.new((v_t[1], v_t[2], v_rr))        # Right (+X) triangle

    # Eaves rafter tails around all 4 sides
    for sy in (-1.0, 1.0):
        for i in range(8):
            tx = cx - ex + 0.14 + (2.0 * ex - 0.28) * (i / 7.0)
            bm_add_beam_between(
                bm_wood,
                Vector((tx, cy + sy * (half_y - 0.08), z_eave - 0.05)),
                Vector((tx, cy + sy * (ey + 0.02), z_tip - 0.06)),
                0.056,
                0.060,
                bevel=0.0,
            )
    for sx in (-1.0, 1.0):
        for i in range(6):
            ty = cy - ey + 0.14 + (2.0 * ey - 0.28) * (i / 5.0)
            bm_add_beam_between(
                bm_wood,
                Vector((cx + sx * (half_x - 0.08), ty, z_eave - 0.05)),
                Vector((cx + sx * (ex + 0.02), ty, z_tip - 0.06)),
                0.056,
                0.060,
                bevel=0.0,
            )

    # Helper to tile a quad/triangle slope face cleanly with staggered overlapping slate shingles
    def tile_hip_face(p_bl, p_br, p_tr, p_tl, is_rear_or_low_moss=False):
        bot_dir = (p_br - p_bl).normalized()
        mid_bot = 0.5 * (p_bl + p_br)
        mid_top = 0.5 * (p_tl + p_tr)
        up_vec = mid_top - mid_bot
        slope_len = up_vec.length
        up_dir = up_vec.normalized()
        n_out = bot_dir.cross(up_dir).normalized()
        # Ensure outward normal points upward
        if n_out.z < 0:
            n_out = -n_out
            bot_dir = -bot_dir
        rot_base = Matrix((
            (bot_dir.x, up_dir.x, n_out.x),
            (bot_dir.y, up_dir.y, n_out.y),
            (bot_dir.z, up_dir.z, n_out.z),
        ))
        # Slight outward tilt so bottom edge of each shingle course steps proudly!
        tilt = Matrix.Rotation(math.radians(-3.2), 3, "X")
        rot_c = rot_base @ tilt

        sh_len = (slope_len / float(courses)) * 1.24
        base_sh_w = 0.30
        for ci in range(courses):
            t0 = (ci + 0.48) / float(courses)
            left_pt = p_bl.lerp(p_tl, t0)
            right_pt = p_br.lerp(p_tr, t0)
            row_vec = right_pt - left_pt
            row_w = row_vec.length
            if row_w < 0.08:
                continue
            n_sh = max(1, int(round(row_w / base_sh_w)))
            stagger = 0.5 if (ci % 2 == 1 and n_sh > 2) else 0.0
            step_w = row_w / float(n_sh)
            for si in range(n_sh + (1 if stagger > 0 else 0)):
                u0 = max(0.0, (si - stagger) * step_w)
                u1 = min(row_w, (si + 1.0 - stagger) * step_w)
                sw = u1 - u0
                if sw < 0.055:
                    continue
                um = 0.5 * (u0 + u1) / row_w
                pt = left_pt.lerp(right_pt, um)
                step_lift = 0.022 + 0.005 * (ci % 2) + rng.uniform(-0.003, 0.006)
                # Mossy slate accent mostly on lower 3 courses & rear/side slopes
                moss_prob = 0.28 if (ci <= 2 and is_rear_or_low_moss) else (0.14 if ci <= 1 else 0.04)
                if bm_roof_moss is not None and rng.random() < moss_prob:
                    tbm = bm_roof_moss
                else:
                    tbm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(
                    tbm,
                    pt + n_out * step_lift,
                    (sw * 0.94, sh_len, 0.028),
                    rot_c,
                    bevel=0.0,
                )

    p_fl = Vector((cx - ex, cy - ey, z_tip))
    p_fr = Vector((cx + ex, cy - ey, z_tip))
    p_br = Vector((cx + ex, cy + ey, z_tip))
    p_bl = Vector((cx - ex, cy + ey, z_tip))
    p_rl = Vector((cx - ridge_half_x, cy, z_peak_eff))
    p_rr = Vector((cx + ridge_half_x, cy, z_peak_eff))

    tile_hip_face(p_fl, p_fr, p_rr, p_rl, is_rear_or_low_moss=False)  # Front (-Y)
    tile_hip_face(p_br, p_bl, p_rl, p_rr, is_rear_or_low_moss=True)   # Back (+Y)
    tile_hip_face(p_bl, p_fl, p_rl, p_rl, is_rear_or_low_moss=True)   # Left (-X)
    tile_hip_face(p_fr, p_br, p_rr, p_rr, is_rear_or_low_moss=False)  # Right (+X)

    # 4 diagonal hip ridge cap chains + top central ridge cap tiles!
    for h_bot, h_top in [(p_fl, p_rl), (p_bl, p_rl), (p_fr, p_rr), (p_br, p_rr)]:
        n_hc = 7
        for i in range(n_hc):
            qa = h_bot.lerp(h_top, i / float(n_hc)) + Vector((0, 0, 0.048))
            qb = h_bot.lerp(h_top, (i + 1.04) / float(n_hc)) + Vector((0, 0, 0.048))
            bm_add_beam_between(bm_ridge, qa, qb, 0.145, 0.072, bevel=0.018)

    n_top = max(4, int(round(ridge_half_x * 9.0)))
    for i in range(n_top):
        qa = p_rl.lerp(p_rr, i / float(n_top)) + Vector((0, 0, 0.056))
        qb = p_rl.lerp(p_rr, (i + 1.04) / float(n_top)) + Vector((0, 0, 0.056))
        bm_add_beam_between(bm_ridge, qa, qb, 0.19, 0.085, bevel=0.022)


def add_thatched_roof_y(
    bm_thatch_a,
    bm_thatch_b,
    bm_thatch_dark,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_span_x,
    half_len_y,
    z_eave,
    z_peak,
    overhang_x=0.30,
    overhang_y=0.28,
    seed=404,
):
    """
    Build a thick, organic, layered golden thatched roof with RIDGE ALONG Y (gable facing -Y & +Y).
    Features pillowy rounded eaves, 6 stepped straw-bundle tiers, thick overhanging gable verges,
    and a sculpted braided straw ridge roll pinned with crossed wooden hazel spars!
    """
    rng = random.Random(seed)
    dx = half_span_x + overhang_x
    dy = half_len_y + overhang_y
    z_e = z_eave + 0.04
    z_p = z_peak + 0.06
    rise = z_p - z_e
    run = half_span_x
    slope_ang = math.atan2(rise, run)
    z_tip = z_e - overhang_x * (rise / run)

    # 1. Watertight dark timber roof sheathing core underneath thatch
    slope_len = math.hypot(dx, z_p - z_tip)
    for sx in (-1.0, 1.0):
        mid_x = cx + sx * (dx * 0.5)
        mid_z = 0.5 * (z_p + z_tip)
        rmat = Matrix.Rotation(sx * slope_ang, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((mid_x, cy, mid_z)) - n_out * 0.04,
            (slope_len + 0.04, dy * 2.0 - 0.06, 0.075),
            rmat,
            bevel=0.010,
        )

    # 2. Thick rounded pillowy thatch shell extruded along Y (soft organic barrel-curved profile!)
    # Inset strictly by r_inset=0.055 so outer overlapping straw bundle tiers sit cleanly PROUD with zero intersection mottling!
    ny_slices = 9
    n_prof_half = 5
    thick_base = 0.24
    thick_eave = 0.28

    def build_thatch_blanket(bm_target, y_start, y_end, r_inset=0.055, wavy_amp=0.008):
        rings = []
        for yi in range(ny_slices):
            fy = yi / float(ny_slices - 1)
            yp = y_start + (y_end - y_start) * fy
            # Soft rounded droop at front & rear gable verges!
            end_droop = -0.055 * (1.0 - math.sin(fy * math.pi)) ** 2
            pts = []
            # Outer surface from left eave (-X) over peak to right eave (+X)
            for k in range(n_prof_half + 1):
                t = k / float(n_prof_half)  # 0 at eave, 1 at peak
                x_s = cx - dx * (1.0 - t)
                z_s = z_tip + (z_p - z_tip) * t
                bulge = thick_eave * (1.0 - t) + thick_base * t + 0.032 * math.sin(t * math.pi)
                wob = wavy_amp * math.sin(fy * math.pi * 4.0 + k * 1.2)
                nx_o = -math.sin(slope_ang)
                nz_o = math.cos(slope_ang)
                pts.append(Vector((x_s + nx_o * (bulge - r_inset + wob), yp, z_s + nz_o * (bulge - r_inset + wob) + end_droop)))
            for k in range(1, n_prof_half + 1):
                t = 1.0 - k / float(n_prof_half)  # 1 near peak down to 0 at right eave
                x_s = cx + dx * (1.0 - t)
                z_s = z_tip + (z_p - z_tip) * t
                bulge = thick_eave * (1.0 - t) + thick_base * t + 0.032 * math.sin(t * math.pi)
                wob = wavy_amp * math.cos(fy * math.pi * 4.0 + k * 1.2)
                nx_o = math.sin(slope_ang)
                nz_o = math.cos(slope_ang)
                pts.append(Vector((x_s + nx_o * (bulge - r_inset + wob), yp, z_s + nz_o * (bulge - r_inset + wob) + end_droop)))
            # Thick rounded eave underside return (+X -> peak underside -> -X)
            pts.append(Vector((cx + dx + 0.04, yp, z_tip - 0.03 + end_droop)))
            pts.append(Vector((cx + dx * 0.85, yp, z_tip - 0.05 + end_droop)))
            pts.append(Vector((cx, yp, z_p - 0.06)))
            pts.append(Vector((cx - dx * 0.85, yp, z_tip - 0.05 + end_droop)))
            pts.append(Vector((cx - dx - 0.04, yp, z_tip - 0.03 + end_droop)))
            rings.append([bm_target.verts.new(p) for p in pts])

        m = len(rings[0])
        for ri in range(len(rings) - 1):
            ra, rb = rings[ri], rings[ri + 1]
            for k in range(m):
                nk = (k + 1) % m
                bm_target.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_target.faces.new(list(reversed(rings[0])))
        bm_target.faces.new(rings[-1])

    build_thatch_blanket(bm_thatch_dark, cy - dy, cy + dy, r_inset=0.058, wavy_amp=0.008)

    # 3. Sculpted overlapping thick rounded straw bundle tiers sitting cleanly PROUD of the inner blanket!
    tiers = 5
    bundles_per_row = 6
    tier_step = slope_len / float(tiers)
    for sx in (-1.0, 1.0):
        rmat = Matrix.Rotation(sx * slope_ang, 3, "Y")
        rmat_step = Matrix.Rotation(sx * (slope_ang - math.radians(3.0)), 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0, -math.sin(slope_ang))).normalized()
        for ti in range(tiers):
            frac_down = 1.0 - (ti + 0.45) / float(tiers)
            base_d = frac_down * slope_len
            stagger = 0.08 if (ti % 2 == 1) else -0.04
            for bi in range(bundles_per_row):
                by = cy - dy * 0.90 + (dy * 1.80) * ((bi + 0.5) / float(bundles_per_row)) + stagger
                by = max(cy - dy * 0.92, min(cy + dy * 0.92, by))
                bw = (dy * 1.98 / float(bundles_per_row)) * rng.uniform(0.98, 1.08)
                b_thick = 0.115 if ti == 0 else rng.uniform(0.086, 0.102)
                offset_out = 0.258 + ti * 0.005 + (0.008 if bi % 2 == 0 else 0.0)
                pt = Vector((cx, by, z_p)) + down_dir * base_d + n_out * offset_out
                if ti == 0:
                    tbm = bm_thatch_dark
                else:
                    tbm = bm_thatch_b if ((ti + bi) % 2 == 0) else bm_thatch_a
                bm_add_chamfer_box(
                    tbm,
                    pt,
                    (tier_step * 1.24, bw, b_thick),
                    rmat_step,
                    bevel=0.040,
                    segs=1,
                )

    # 4. Thick rounded braided straw ridge roll + crossed wooden hazel ridge-pins!
    bm_add_cyl_between(
        bm_ridge,
        Vector((cx, cy - dy - 0.05, z_p + 0.24)),
        Vector((cx, cy + dy + 0.05, z_p + 0.24)),
        0.165,
        0.165,
        segs=10,
        cap=True,
    )
    # Scalloped thatch ridge collar bands & crossed hazel spars
    n_spars = 7
    for si in range(n_spars):
        sy_pos = cy - dy * 0.84 + (dy * 1.68) * (si / float(n_spars - 1))
        bm_add_cyl_between(
            bm_thatch_b,
            Vector((cx, sy_pos - 0.04, z_p + 0.24)),
            Vector((cx, sy_pos + 0.04, z_p + 0.24)),
            0.185,
            0.185,
            segs=10,
            cap=True,
        )
        # Crossed wooden hazel pegs straddling the thatch ridge
        bm_add_cyl_between(
            bm_wood,
            Vector((cx - 0.22, sy_pos, z_p + 0.14)),
            Vector((cx + 0.12, sy_pos, z_p + 0.44)),
            0.020,
            0.016,
            segs=6,
        )
        bm_add_cyl_between(
            bm_wood,
            Vector((cx + 0.22, sy_pos, z_p + 0.14)),
            Vector((cx - 0.12, sy_pos, z_p + 0.44)),
            0.020,
            0.016,
            segs=6,
        )


def bm_add_saltbox_prism(bm, x_min, x_max, y_front, y_peak, y_back, z_bot, z_front_eave, z_peak, z_back_eave):
    """Watertight asymmetric saltbox house prism (high front eave at y_front, peak at y_peak, low back eave at y_back)."""
    prof = [
        (y_front, z_bot),
        (y_back, z_bot),
        (y_back, z_back_eave),
        (y_peak, z_peak),
        (y_front, z_front_eave),
    ]
    v_l = [bm.verts.new(Vector((x_min, py, pz))) for py, pz in prof]
    v_r = [bm.verts.new(Vector((x_max, py, pz))) for py, pz in prof]
    n = len(prof)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((v_l[i], v_l[ni], v_r[ni], v_r[i]))
    bm.faces.new(list(reversed(v_l)))
    bm.faces.new(v_r)


def add_saltbox_shingled_roof(
    bm_roof_a,
    bm_roof_b,
    bm_roof_moss,
    bm_ridge,
    bm_wood,
    cx,
    half_len_x,
    y_front,
    y_peak,
    y_back,
    z_front_eave,
    z_peak,
    z_back_eave,
    overhang_x=0.22,
    overhang_front=0.24,
    overhang_back=0.26,
    seed=505,
):
    """Build a watertight asymmetric saltbox roof (steep short front slope, long sweeping rear cat-slide slope)."""
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    z_pk = z_peak + 0.055
    z_fe = z_front_eave + 0.055
    z_be = z_back_eave + 0.055

    # Front slope geometry (from y_peak toward -Y)
    run_f = y_peak - y_front
    rise_f = z_pk - z_fe
    ang_f = math.atan2(rise_f, run_f)
    y_f_tip = y_front - overhang_front
    z_f_tip = z_fe - overhang_front * (rise_f / run_f)
    len_f = math.hypot(y_peak - y_f_tip, z_pk - z_f_tip)

    # Rear sweeping slope geometry (from y_peak toward +Y)
    run_b = y_back - y_peak
    rise_b = z_pk - z_be
    ang_b = math.atan2(rise_b, run_b)
    y_b_tip = y_back + overhang_back
    z_b_tip = z_be - overhang_back * (rise_b / run_b)
    len_b = math.hypot(y_b_tip - y_peak, z_pk - z_b_tip)

    def build_slope(y_tip, z_tip, ang, slope_len, sy, courses, moss_boost):
        rmat = Matrix.Rotation(-sy * ang, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        mid_y = 0.5 * (y_peak + y_tip)
        mid_z = 0.5 * (z_pk + z_tip)
        # Solid deck sheathing
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * 0.038,
            (dx_half * 2.0 - 0.04, slope_len + 0.04, 0.072),
            rmat,
            bevel=0.008,
        )
        # Rafters
        n_raf = max(6, int(dx_half * 4.6))
        for i in range(n_raf):
            tx = cx - dx_half + 0.10 + (2.0 * dx_half - 0.20) * (i / float(n_raf - 1))
            p_top = Vector((tx, y_peak + sy * (abs(y_tip - y_peak) * 0.25), z_pk - abs(z_pk - z_tip) * 0.25 - 0.075))
            p_bot = Vector((tx, y_tip + sy * 0.04, z_tip - 0.070))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.058, 0.064, bevel=0.006)
        # Gable bargeboards
        for sx in (-1.0, 1.0):
            bx = cx + sx * (dx_half - 0.025)
            bm_add_beam_between(
                bm_wood,
                Vector((bx, y_peak, z_pk - 0.045)),
                Vector((bx, y_tip + sy * 0.02, z_tip - 0.055)),
                0.052,
                0.100,
                bevel=0.008,
            )

        # Overlapping staggered shingles (clean 12-tri flat-shaded shingles for crisp edges!)
        shingles_per_row = 9
        course_step = slope_len / float(courses)
        sh_len = course_step * 1.24
        total_w = dx_half * 2.04
        base_sh_w = total_w / float(shingles_per_row)
        down_dir = Vector((0, sy * math.cos(ang), -math.sin(ang))).normalized()
        rmat_c = Matrix.Rotation(-sy * ang + sy * math.radians(3.2), 3, "X")

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            step_lift = 0.015 + 0.005 * (ci % 2)
            stagger = (0.5 * base_sh_w) if (ci % 2 == 1) else 0.0
            n_row = shingles_per_row + (1 if ci % 2 == 1 else 0)
            for si in range(n_row):
                x0 = -dx_half * 1.02 - stagger + si * base_sh_w
                x1 = x0 + base_sh_w
                cx0 = max(-dx_half * 1.02, x0)
                cx1 = min(dx_half * 1.02, x1)
                sw = cx1 - cx0
                if sw < 0.05:
                    continue
                sh_x = cx + 0.5 * (cx0 + cx1)
                base_pt = Vector((sh_x, y_peak, z_pk)) + down_dir * (frac_down * slope_len)
                j_out = rng.uniform(-0.004, 0.007)
                j_rot = Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "Y")
                moss_p = 0.30 if (moss_boost and ci <= 3) else (0.12 if ci <= 1 else 0.03)
                if bm_roof_moss is not None and rng.random() < moss_p:
                    tbm = bm_roof_moss
                else:
                    tbm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(
                    tbm,
                    base_pt + n_out * (step_lift + j_out),
                    (sw * 0.94, sh_len, 0.028),
                    rmat_c @ j_rot,
                    bevel=0.0,
                )

    build_slope(y_f_tip, z_f_tip, ang_f, len_f, -1.0, courses=4, moss_boost=False)
    build_slope(y_b_tip, z_b_tip, ang_b, len_b, +1.0, courses=8, moss_boost=True)

    # Sculpted ridge cap stones along peak
    n_ridge = max(8, int(dx_half * 5.8))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        rx_pos = cx - dx_half * 1.02 + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((rx_pos, y_peak, z_pk + 0.056 + 0.005 * (ri % 2))),
            (r_step * 0.96, 0.21, 0.092),
            Matrix.Rotation(rng.uniform(-0.02, 0.02), 3, "Y"),
            bevel=0.024,
        )


# ===========================================================================
# 1. BLDG_VILLAGE_BAKERY — Village Baker's Ostal
# ===========================================================================

def build_bldg_village_bakery():
    clear_scene()
    rng = random.Random(2101)

    mat_plinth = make_pbr_mat("Bak_Plinth", "#867b69", roughness=0.88, mobile_mat_type=0)
    mat_limestone = make_pbr_mat("Bak_Limestone", "#a89880", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Bak_Quoin", "#c4b498", roughness=0.82, mobile_mat_type=0)
    mat_ochre = make_pbr_mat("Bak_OchrePlaster", "#d8b06c", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Bak_Oak", "#4a3322", roughness=0.80, mobile_mat_type=0)
    mat_wood_lt = make_pbr_mat("Bak_CounterWood", "#6f4e32", roughness=0.78, mobile_mat_type=0)
    mat_terra_a = make_pbr_mat("Bak_TerraA", "#b55233", roughness=0.78, mobile_mat_type=0)
    mat_terra_b = make_pbr_mat("Bak_TerraB", "#cb6940", roughness=0.80, mobile_mat_type=0)
    mat_terra_r = make_pbr_mat("Bak_TerraRidge", "#913d24", roughness=0.80, mobile_mat_type=0)
    mat_brick_a = make_pbr_mat("Bak_BrickA", "#9e3f2d", roughness=0.86, mobile_mat_type=0)
    mat_brick_b = make_pbr_mat("Bak_BrickB", "#823123", roughness=0.88, mobile_mat_type=0)
    mat_burgundy = make_pbr_mat("Bak_Burgundy", "#7b2028", roughness=0.86, mobile_mat_type=0)
    mat_cream = make_pbr_mat("Bak_CreamCanvas", "#e2d6bc", roughness=0.86, mobile_mat_type=0)
    mat_bread = make_pbr_mat("Bak_Bread", "#cf8834", roughness=0.78, mobile_mat_type=0)
    mat_bread_hi = make_pbr_mat("Bak_BreadCrust", "#e2a54f", roughness=0.76, mobile_mat_type=0)
    mat_sack = make_pbr_mat("Bak_FlourSack", "#cfc3a8", roughness=0.90, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Bak_Iron", "#2b2c30", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Bak_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.4, mobile_mat_type=3)
    mat_ember = make_pbr_mat("Bak_Ember", "#ff5e18", roughness=0.35, emission_hex="#ff5210", emission_strength=3.0, mobile_mat_type=3)
    mat_soot = make_pbr_mat("Bak_Soot", "#1e1b1a", roughness=0.92, mobile_mat_type=0)
    mat_log = make_pbr_mat("Bak_Log", "#64462c", roughness=0.86, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_ochre = bmesh.new()
    bm_oak = bmesh.new()
    bm_wood_lt = bmesh.new()
    bm_terra_a = bmesh.new()
    bm_terra_b = bmesh.new()
    bm_terra_r = bmesh.new()
    bm_brick_a = bmesh.new()
    bm_brick_b = bmesh.new()
    bm_burgundy = bmesh.new()
    bm_cream = bmesh.new()
    bm_bread = bmesh.new()
    bm_bread_hi = bmesh.new()
    bm_sack = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_ember = bmesh.new()
    bm_soot = bmesh.new()
    bm_log = bmesh.new()

    # Main ostal envelope shifted slightly left so domed brick oven on +X centers overall footprint
    cx, cy = -0.32, 0.0
    hx, hy = 1.18, 0.96
    z_plinth = 0.20
    z_stone_top = 1.30
    z_eave = 2.12
    z_peak = 3.06

    # 1. Warm limestone plinth & lower walls + quoins
    add_plinth_cobbles(bm_plinth, bm_stone, bm_quoin, None, cx, cy, hx, hy, z_plinth, rng, mossy=False)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=6, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.78)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.90, z_plinth + 0.05, z_stone_top - 0.08, count=12, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.78)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.48, z_plinth + 0.05, z_stone_top - 0.08, count=9, depth=0.026, rng=rng)

    # 2. Upper warm ochre-plaster jettied story + chestnut timber framing
    uhx, uhy = hx + 0.055, hy + 0.055
    bm_add_gable_prism(bm_ochre, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy + 0.016), z_stone_top + 0.025)), (uhx * 2.0 + 0.12, 0.105, 0.105), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.09)), (uhx * 2.0 + 0.06, 0.085, 0.082), bevel=0.008)
        wy = cy + sy * (uhy + 0.018)
        sxs = [cx - uhx, cx - uhx * 0.45, cx + uhx * 0.10, cx + uhx * 0.56, cx + uhx]
        for sxp in sxs:
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.07))), (0.082, 0.065, (z_eave - 0.07) - z_stone_top), bevel=0.007)
        bm_add_beam_between(bm_oak, Vector((sxs[0] + 0.02, wy, z_stone_top + 0.05)), Vector((sxs[1] - 0.02, wy, z_eave - 0.12)), 0.058, 0.062)
        bm_add_beam_between(bm_oak, Vector((sxs[4] - 0.02, wy, z_stone_top + 0.05)), Vector((sxs[3] + 0.02, wy, z_eave - 0.12)), 0.058, 0.062)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.016), cy, z_stone_top + 0.025)), (0.105, uhy * 2.0 + 0.12, 0.105), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.010), cy, z_eave - 0.075)), (0.085, uhy * 2.0 + 0.06, 0.082), bevel=0.008)
        wx = cx + sx * (uhx + 0.018)
        for yp in [cy - uhy, cy - uhy * 0.48, cy + uhy * 0.48, cy + uhy]:
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.07))), (0.065, 0.082, (z_eave - 0.07) - z_stone_top), bevel=0.007)
        z_col = z_eave + (z_peak - z_eave) * 0.46
        h_cy = uhy * 0.48
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_col)), (0.065, h_cy * 2.0, 0.074), bevel=0.007)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.062, 0.072)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy - 0.05), z_eave - 0.07)), Vector((wx, cy, z_peak - 0.08)), 0.058, 0.068)

    # 3. Pitched Terracotta Barrel-Tile Roof!
    add_terracotta_roof(
        bm_terra_a, bm_terra_b, bm_terra_r, bm_oak,
        cx=cx, cy=cy, half_len_x=uhx, half_span_y=uhy,
        z_eave=z_eave, z_peak=z_peak, overhang_x=0.22, overhang_y=0.23,
        courses=5, cols=9, seed=2101,
    )

    # 4. PROMINENT PROJECTING DOMED RED-BRICK BREAD OVEN + TALL SMOKING FLUE ON RIGHT (+X)!
    ov_x = cx + hx + 0.40
    ov_y = cy + 0.04
    ov_z_hearth = 0.88
    ov_r = 0.60

    # Solid limestone hearth pedestal under the brick dome (extended forward so oven mouth sits 100% solidly ON hearth!)
    bm_add_chamfer_box(bm_plinth, Vector((ov_x + 0.04, ov_y - 0.08, 0.10)), (1.14, 1.44, 0.20), bevel=0.028)
    # Back & side piers of oven hearth pedestal creating an open front kindling vault
    bm_add_chamfer_box(bm_stone, Vector((ov_x + 0.04, ov_y + 0.26, 0.50)), (1.04, 0.66, 0.68), bevel=0.018)
    bm_add_chamfer_box(bm_stone, Vector((ov_x - 0.30, ov_y - 0.30, 0.50)), (0.34, 0.72, 0.68), bevel=0.016)
    bm_add_chamfer_box(bm_stone, Vector((ov_x + 0.38, ov_y - 0.30, 0.50)), (0.34, 0.72, 0.68), bevel=0.016)
    # Thick limestone oven hearth slab cantilevered cleanly beneath dome AND front oven mouth!
    bm_add_chamfer_box(bm_quoin, Vector((ov_x + 0.04, ov_y - 0.09, ov_z_hearth)), (1.14, 1.46, 0.12), bevel=0.022)
    # Stacked firewood logs tucked inside the hearth vault niche
    for ri, cnt in enumerate([4, 3, 2]):
        lz = 0.24 + ri * 0.115
        for li in range(cnt):
            lx = ov_x + 0.04 + (li - (cnt - 1) * 0.5) * 0.125
            bm_add_cyl_between(bm_log, Vector((lx, ov_y - 0.02, lz)), Vector((lx, ov_y - 0.56, lz)), 0.052, 0.048, segs=6)

    # Sculpted beehive red-brick dome with clean flush horizontal brick banding rings (no spiky tabs!)
    dome_rings = 7
    dome_segs = 14
    d_v_rings = []
    for ri in range(dome_rings):
        ang = (math.pi * 0.5) * (ri / float(dome_rings - 1))
        rr = ov_r * math.cos(ang) * (1.0 if ri < dome_rings - 1 else 0.16)
        rz = ov_z_hearth + 0.05 + math.sin(ang) * (ov_r * 1.06)
        ring = []
        for k in range(dome_segs):
            a = 2.0 * math.pi * k / dome_segs
            ring.append(bm_brick_a.verts.new(Vector((ov_x + math.cos(a) * rr, ov_y + math.sin(a) * rr, rz))))
        d_v_rings.append(ring)
    for ri in range(dome_rings - 1):
        ra, rb = d_v_rings[ri], d_v_rings[ri + 1]
        for k in range(dome_segs):
            nk = (k + 1) % dome_segs
            bm_brick_a.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_brick_a.faces.new(d_v_rings[-1])

    # Alternating slightly-proud concentric darker brick masonry courses hugging the dome cleanly!
    for ri in (1, 3):
        ang0 = (math.pi * 0.5) * (ri / 6.0)
        ang1 = (math.pi * 0.5) * ((ri + 0.85) / 6.0)
        r0 = ov_r * math.cos(ang0) + 0.018
        r1 = ov_r * math.cos(ang1) + 0.018
        z0 = ov_z_hearth + 0.05 + math.sin(ang0) * (ov_r * 1.06)
        z1 = ov_z_hearth + 0.05 + math.sin(ang1) * (ov_r * 1.06)
        bm_add_cyl_between(bm_brick_b, Vector((ov_x, ov_y, z0)), Vector((ov_x, ov_y, z1)), r0, r1, segs=dome_segs, cap=True)
    # Brick dome base collar ring
    bm_add_cyl_between(bm_brick_b, Vector((ov_x, ov_y, ov_z_hearth + 0.05)), Vector((ov_x, ov_y, ov_z_hearth + 0.14)), ov_r + 0.032, ov_r + 0.022, segs=dome_segs, cap=True)

    # Projecting brick oven mouth arch + cast-iron fire door + glowing ember slit sitting cleanly ON hearth slab!
    mouth_y = ov_y - ov_r + 0.04
    bm_add_chamfer_box(bm_brick_b, Vector((ov_x + 0.04, mouth_y - 0.06, ov_z_hearth + 0.27)), (0.46, 0.24, 0.44), bevel=0.020)
    # Iron oven fire-door plate + glowing ember slit
    bm_add_chamfer_box(bm_iron, Vector((ov_x + 0.04, mouth_y - 0.18, ov_z_hearth + 0.27)), (0.30, 0.036, 0.32), bevel=0.008)
    bm_add_chamfer_box(bm_ember, Vector((ov_x + 0.04, mouth_y - 0.20, ov_z_hearth + 0.22)), (0.20, 0.018, 0.055), bevel=0.0)
    # Iron handle bar on oven door
    bm_add_cyl_between(bm_iron, Vector((ov_x + 0.13, mouth_y - 0.21, ov_z_hearth + 0.29)), Vector((ov_x + 0.13, mouth_y - 0.21, ov_z_hearth + 0.38)), 0.012, segs=6)

    # Tall Red-Brick Smoking Flue rising cleanly from the oven crown past the terracotta eaves!
    flue_x = cx + hx + 0.26
    flue_y = ov_y + 0.04
    z_flue_base = ov_z_hearth + ov_r * 0.78
    z_flue_top = 3.42
    # Lower brick collar box joining dome & wall
    bm_add_chamfer_box(bm_brick_a, Vector((flue_x, flue_y, 0.5 * (z_flue_base + 2.05))), (0.50, 0.52, 2.05 - z_flue_base), bevel=0.018)
    # Stepped stone weather collar
    bm_add_chamfer_box(bm_quoin, Vector((flue_x, flue_y, 2.08)), (0.56, 0.58, 0.095), bevel=0.016)
    # Tall tapered brick flue shaft
    bm_add_chamfer_box(bm_brick_a, Vector((flue_x, flue_y, 0.5 * (2.12 + z_flue_top - 0.18))), (0.42, 0.44, z_flue_top - 0.18 - 2.12), bevel=0.016)
    add_corner_quoins(bm_brick_b, flue_x, flue_y, 0.21, 0.22, 2.16, z_flue_top - 0.20, courses=5, q_len=0.14, q_short=0.08, q_thick=0.018, rng=rng)
    # Corbeled brick flue crown + terracotta chimney pot + dark soot interior
    bm_add_chamfer_box(bm_brick_b, Vector((flue_x, flue_y, z_flue_top - 0.12)), (0.52, 0.54, 0.09), bevel=0.014)
    bm_add_chamfer_box(bm_quoin, Vector((flue_x, flue_y, z_flue_top - 0.03)), (0.56, 0.58, 0.08), bevel=0.014)
    bm_add_cyl_between(bm_terra_a, Vector((flue_x, flue_y, z_flue_top)), Vector((flue_x, flue_y, z_flue_top + 0.22)), 0.14, 0.115, segs=10, cap=True)
    bm_add_cyl_between(bm_soot, Vector((flue_x, flue_y, z_flue_top + 0.21)), Vector((flue_x, flue_y, z_flue_top + 0.23)), 0.088, 0.088, segs=10, cap=True)

    # 5. FRONT (-Y) BAKERY DOOR + HANGING BAKER'S SIGN + WOODEN BREAD COUNTER WITH GOLDEN LOAVES + STRIPED AWNING!
    door_x = cx - 0.58
    door_y = cy - hy
    add_plank_door(bm_oak, bm_wood_lt, bm_iron, bm_quoin, door_x, door_y, z_base=0.11, door_w=0.68, door_h=1.18, normal_y=-1.0)

    # Wrought-iron hanging bakery sign bracket beside the front door (-X front corner)
    sg_x = cx - hx - 0.02
    sg_y = door_y - 0.22
    bm_add_beam_between(bm_iron, Vector((sg_x + 0.04, door_y - 0.02, 1.56)), Vector((sg_x + 0.04, door_y - 0.44, 1.56)), 0.024, 0.026)
    bm_add_beam_between(bm_iron, Vector((sg_x + 0.04, door_y - 0.02, 1.38)), Vector((sg_x + 0.04, door_y - 0.34, 1.56)), 0.018, 0.018)
    # Wooden plaque sign suspended on two iron rings with golden loaf emblem
    bm_add_chamfer_box(bm_wood_lt, Vector((sg_x + 0.04, door_y - 0.28, 1.34)), (0.040, 0.30, 0.24), bevel=0.008)
    bm_add_chamfer_box(bm_bread_hi, Vector((sg_x + 0.04, door_y - 0.28, 1.34)), (0.056, 0.16, 0.10), bevel=0.022)

    # Front Wooden Bread Counter lined with Golden Loaves (right of bakery door, facing -Y!)
    cnt_x = cx + 0.44
    cnt_y = door_y - 0.34
    cnt_w = 1.18
    cnt_d = 0.52
    cnt_h = 0.78
    # Sturdy timber legs + lower shelf + counter top
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(
                bm_oak,
                Vector((cnt_x + sx * (cnt_w * 0.44), cnt_y + sy * (cnt_d * 0.38), cnt_h * 0.5)),
                (0.08, 0.08, cnt_h),
                bevel=0.008,
            )
    bm_add_chamfer_box(bm_wood_lt, Vector((cnt_x, cnt_y, 0.24)), (cnt_w * 0.92, cnt_d * 0.80, 0.048), bevel=0.008)
    bm_add_chamfer_box(bm_wood_lt, Vector((cnt_x, cnt_y, cnt_h + 0.025)), (cnt_w, cnt_d, 0.068), bevel=0.010)
    # Cream linen runner cloth draped over front edge of bread counter
    bm_add_chamfer_box(bm_cream, Vector((cnt_x, cnt_y, cnt_h + 0.064)), (cnt_w * 0.86, cnt_d * 0.78, 0.018), bevel=0.004)
    bm_add_chamfer_box(bm_cream, Vector((cnt_x, cnt_y - cnt_d * 0.42, cnt_h - 0.06)), (cnt_w * 0.86, 0.024, 0.22), bevel=0.005)

    # 6 sculpted golden-brown boules & crusty loaves lined cleanly along the counter top!
    z_top_cnt = cnt_h + 0.085
    loaf_specs = [
        (cnt_x - 0.40, cnt_y - 0.04, 0.16, 0.14, 0.095, 8.0, True),
        (cnt_x - 0.18, cnt_y + 0.02, 0.17, 0.15, 0.100, -12.0, False),
        (cnt_x + 0.06, cnt_y - 0.05, 0.22, 0.11, 0.088, 6.0, True),
        (cnt_x + 0.06, cnt_y + 0.10, 0.22, 0.11, 0.088, -4.0, False),
        (cnt_x + 0.34, cnt_y - 0.02, 0.17, 0.15, 0.102, 15.0, True),
        (cnt_x + 0.34, cnt_y + 0.14, 0.15, 0.13, 0.090, -8.0, False),
    ]
    for lx, ly, lw, ld, lh, yaw, alt in loaf_specs:
        l_bm = bm_bread if alt else bm_bread_hi
        bm_add_chamfer_box(l_bm, Vector((lx, ly, z_top_cnt + lh * 0.42)), (lw, ld, lh), rot_deg(0, 0, yaw), bevel=min(lw, ld, lh) * 0.38, segs=1)
        # Golden slash score mark on top of loaf
        bm_add_chamfer_box(bm_bread_hi if alt else bm_bread, Vector((lx, ly, z_top_cnt + lh * 0.86)), (lw * 0.52, 0.022, 0.018), rot_deg(0, 0, yaw + 20), bevel=0.005)

    # Two plump tied flour sacks resting beside/under the counter
    add_flour_sack(bm_sack, bm_oak, Vector((cnt_x - cnt_w * 0.22, cnt_y + 0.02, 0.27)), radius=0.14, height=0.34, tilt_deg=(4, -6, 12))
    add_flour_sack(bm_sack, bm_oak, Vector((cnt_x + cnt_w * 0.56, cnt_y + 0.10, 0.0)), radius=0.18, height=0.42, tilt_deg=(-5, 8, -18))

    # Striped Burgundy-and-Cream Canvas Awning over the Front Bread Counter!
    aw_y0 = door_y - 0.04
    aw_y1 = cnt_y - cnt_d * 0.56
    aw_z0 = 1.66
    aw_z1 = 1.32
    aw_w = cnt_w + 0.22
    aw_ang = math.atan2(aw_z0 - aw_z1, aw_y0 - aw_y1)
    aw_rmat = Matrix.Rotation(aw_ang, 3, "X")
    aw_nrm = aw_rmat @ Vector((0, 0, 1))
    aw_len = math.hypot(aw_y0 - aw_y1, aw_z0 - aw_z1)
    n_stripes = 7
    st_w = aw_w / float(n_stripes)
    for si in range(n_stripes):
        sx_pos = cnt_x - aw_w * 0.5 + (si + 0.5) * st_w
        s_bm = bm_burgundy if (si % 2 == 0) else bm_cream
        mid_pt = Vector((sx_pos, 0.5 * (aw_y0 + aw_y1), 0.5 * (aw_z0 + aw_z1)))
        # Main sloped awning stripe
        bm_add_chamfer_box(s_bm, mid_pt + aw_nrm * 0.012, (st_w * 0.99, aw_len, 0.036), aw_rmat, bevel=0.006)
        # Hanging scalloped front valance flap
        bm_add_chamfer_box(s_bm, Vector((sx_pos, aw_y1 - 0.01, aw_z1 - 0.085)), (st_w * 0.92, 0.030, 0.17), bevel=0.012)
    # Timber awning support posts rising from front counter corners up to the awning rail!
    for sx in (-1.0, 1.0):
        px = cnt_x + sx * (cnt_w * 0.45)
        bm_add_beam_between(bm_oak, Vector((px, cnt_y - cnt_d * 0.40, cnt_h + 0.02)), Vector((px, aw_y1 + 0.06, aw_z1 - 0.02)), 0.056, 0.056)
        bm_add_beam_between(bm_oak, Vector((px, door_y - 0.02, 1.18)), Vector((px, aw_y1 + 0.06, aw_z1 - 0.02)), 0.050, 0.052)
    bm_add_chamfer_box(bm_oak, Vector((cnt_x, aw_y1 + 0.05, aw_z1 - 0.03)), (aw_w + 0.04, 0.058, 0.058), bevel=0.006)

    # 6. Warm Glowing Windows (serving window behind counter, upper front, left gable, rear)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_wood_lt, Vector((cnt_x, door_y, 1.06)), Vector((0, -1, 0)), width=0.56, height=0.38, has_shutters=False)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_wood_lt, Vector((cx - 0.18, cy - uhy, 1.74)), Vector((0, -1, 0)), width=0.44, height=0.40, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_wood_lt, Vector((cx - uhx, cy, 1.72)), Vector((-1, 0, 0)), width=0.44, height=0.42, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.15, cy + hy, 0.80)), Vector((0, 1, 0)), width=0.44, height=0.46, has_shutters=True, shutter_open_deg=12.0)

    parts = [
        ("Bak_Plinth", bm_plinth, mat_plinth, False),
        ("Bak_Limestone", bm_stone, mat_limestone, False),
        ("Bak_Quoins", bm_quoin, mat_quoin, False),
        ("Bak_OchrePlaster", bm_ochre, mat_ochre, False),
        ("Bak_Oak", bm_oak, mat_oak, False),
        ("Bak_CounterWood", bm_wood_lt, mat_wood_lt, False),
        ("Bak_TerraA", bm_terra_a, mat_terra_a, True),
        ("Bak_TerraB", bm_terra_b, mat_terra_b, True),
        ("Bak_TerraRidge", bm_terra_r, mat_terra_r, True),
        ("Bak_BrickA", bm_brick_a, mat_brick_a, False),
        ("Bak_BrickB", bm_brick_b, mat_brick_b, False),
        ("Bak_Burgundy", bm_burgundy, mat_burgundy, False),
        ("Bak_Cream", bm_cream, mat_cream, False),
        ("Bak_Bread", bm_bread, mat_bread, True),
        ("Bak_BreadCrust", bm_bread_hi, mat_bread_hi, True),
        ("Bak_FlourSacks", bm_sack, mat_sack, True),
        ("Bak_Iron", bm_iron, mat_iron, True),
        ("Bak_Glow", bm_glow, mat_glow, False),
        ("Bak_Ember", bm_ember, mat_ember, False),
        ("Bak_Soot", bm_soot, mat_soot, False),
        ("Bak_Logs", bm_log, mat_log, True),
    ]
    finish_building("bldg_village_bakery", parts, mobile_target_tris=6500)


# ===========================================================================
# 2. BLDG_EAST_LANE_OSTAL — Tall Narrow 2-Story Mountain House
# ===========================================================================

def build_bldg_east_lane_ostal():
    clear_scene()
    rng = random.Random(2202)

    mat_plinth = make_pbr_mat("EL_Plinth", "#5d5b59", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("EL_Stone", "#6d6a66", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("EL_Quoin", "#8d8880", roughness=0.82, mobile_mat_type=0)
    mat_lintel = make_pbr_mat("EL_CarvedStone", "#b2aa9c", roughness=0.80, mobile_mat_type=0)
    mat_ochre = make_pbr_mat("EL_OchreGold", "#d4a44e", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("EL_Oak", "#3d2b1d", roughness=0.80, mobile_mat_type=0)
    mat_cask = make_pbr_mat("EL_CaskWood", "#66472d", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("EL_SlateA", "#3c4552", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("EL_SlateB", "#4c5664", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("EL_Ridge", "#5f6875", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("EL_Iron", "#292b30", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("EL_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_vine_wood = make_pbr_mat("EL_VineStem", "#4b3828", roughness=0.88, mobile_mat_type=0)
    mat_leaf_red = make_pbr_mat("EL_AutumnRed", "#8e3122", roughness=0.84, mobile_mat_type=0)
    mat_leaf_org = make_pbr_mat("EL_AutumnOrg", "#c06226", roughness=0.84, mobile_mat_type=0)
    mat_leaf_gld = make_pbr_mat("EL_AutumnGold", "#d49430", roughness=0.84, mobile_mat_type=0)
    mat_soot = make_pbr_mat("EL_Soot", "#1d1c1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_lintel = bmesh.new()
    bm_ochre = bmesh.new()
    bm_oak = bmesh.new()
    bm_cask = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_vine_wood = bmesh.new()
    bm_leaf_red = bmesh.new()
    bm_leaf_org = bmesh.new()
    bm_leaf_gld = bmesh.new()
    bm_soot = bmesh.new()

    # Tall narrow 2-story proportions!
    cx, cy = 0.08, 0.0
    hx, hy = 1.02, 1.04
    z_plinth = 0.22
    z_stone_top = 1.38
    z_eave = 2.66
    z_peak = 3.88

    # 1. Ground stone story + quoins
    add_plinth_cobbles(bm_plinth, bm_stone, bm_quoin, None, cx, cy, hx, hy, z_plinth, rng, mossy=False)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=6, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.80)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.65, z_plinth + 0.05, z_stone_top - 0.08, count=11, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.80)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.65, z_plinth + 0.05, z_stone_top - 0.08, count=10, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 0.80)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.65, z_plinth + 0.05, z_stone_top - 0.08, count=10, depth=0.026, rng=rng)

    # 2. Tall Jettied Warm Ochre-Gold Stucco Upper Story + Criss-Cross Oak Timbering (X-Braces)!
    uhx, uhy = hx + 0.075, hy + 0.070
    bm_add_gable_prism(bm_ochre, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")
    z_mid_rail = 0.5 * (z_stone_top + z_eave - 0.08)

    # Jetty sill beams, carved brackets, mid-height horizontal rail, and upper wall-plate
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.020)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_stone_top + 0.025)), (uhx * 2.0 + 0.14, 0.11, 0.115), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_mid_rail)), (uhx * 2.0 + 0.06, 0.072, 0.076), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.095)), (uhx * 2.0 + 0.06, 0.085, 0.085), bevel=0.008)
        # Carved jetty corbels under sill
        for ci in range(4):
            bx = cx - uhx + 0.22 + (uhx * 2.0 - 0.44) * (ci / 3.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy + 0.038), z_stone_top - 0.085)), (0.088, 0.135, 0.14), bevel=0.010)
        # Vertical studs
        sxs = [cx - uhx, cx - uhx * 0.34, cx + uhx * 0.34, cx + uhx]
        for sxp in sxs:
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.08))), (0.084, 0.068, (z_eave - 0.08) - z_stone_top), bevel=0.007)
        # Signature CRISS-CROSS (St. Andrew's X) oak timbering in outer lower & upper bays!
        for bay_a, bay_b in [(sxs[0], sxs[1]), (sxs[2], sxs[3])]:
            for zb, zt in [(z_stone_top + 0.06, z_mid_rail - 0.02), (z_mid_rail + 0.02, z_eave - 0.12)]:
                bm_add_beam_between(bm_oak, Vector((bay_a + 0.02, wy, zb)), Vector((bay_b - 0.02, wy, zt)), 0.052, 0.056)
                bm_add_beam_between(bm_oak, Vector((bay_b - 0.02, wy, zb)), Vector((bay_a + 0.02, wy, zt)), 0.052, 0.056)
        # Lower center bay X-brace beneath the central upper window
        bm_add_beam_between(bm_oak, Vector((sxs[1] + 0.02, wy, z_stone_top + 0.06)), Vector((sxs[2] - 0.02, wy, z_mid_rail - 0.02)), 0.050, 0.054)
        bm_add_beam_between(bm_oak, Vector((sxs[2] - 0.02, wy, z_stone_top + 0.06)), Vector((sxs[1] + 0.02, wy, z_mid_rail - 0.02)), 0.050, 0.054)

    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.020)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_stone_top + 0.025)), (0.11, uhy * 2.0 + 0.14, 0.115), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_mid_rail)), (0.072, uhy * 2.0 + 0.06, 0.076), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave - 0.075)), (0.085, uhy * 2.0 + 0.06, 0.082), bevel=0.008)
        yps = [cy - uhy, cy - uhy * 0.36, cy + uhy * 0.36, cy + uhy]
        for yp in yps:
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.08))), (0.068, 0.084, (z_eave - 0.08) - z_stone_top), bevel=0.007)
        for ya, yb in [(yps[0], yps[1]), (yps[2], yps[3])]:
            bm_add_beam_between(bm_oak, Vector((wx, ya + 0.02, z_stone_top + 0.06)), Vector((wx, yb - 0.02, z_mid_rail - 0.02)), 0.052, 0.056)
            bm_add_beam_between(bm_oak, Vector((wx, yb - 0.02, z_stone_top + 0.06)), Vector((wx, ya + 0.02, z_mid_rail - 0.02)), 0.052, 0.056)
            bm_add_beam_between(bm_oak, Vector((wx, ya + 0.02, z_mid_rail + 0.02)), Vector((wx, yb - 0.02, z_eave - 0.12)), 0.052, 0.056)
            bm_add_beam_between(bm_oak, Vector((wx, yb - 0.02, z_mid_rail + 0.02)), Vector((wx, ya + 0.02, z_eave - 0.12)), 0.052, 0.056)
        # Tall gable triangle timbering
        z_col = z_eave + (z_peak - z_eave) * 0.45
        h_cy = uhy * 0.50
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_col)), (0.068, h_cy * 2.0, 0.076), bevel=0.007)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.064, 0.076)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy - 0.05), z_eave - 0.07)), Vector((wx, cy, z_peak - 0.08)), 0.058, 0.068)
            bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.05)), Vector((wx, cy + sy * (h_cy * 0.84), z_col - 0.02)), 0.054, 0.058)

    # 3. Steep Blue-Black Slate Pitched Roof!
    add_clean_pitched_slate_roof(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_len_x=uhx, half_span_y=uhy,
        z_eave=z_eave, z_peak=z_peak, overhang_x=0.22, overhang_y=0.24,
        courses=7, shingles_per_row=9, seed=2202,
    )

    # 4. CHARMING PROJECTING FRONT ATTIC DORMER WINDOW breaking through the -Y slate slope!
    dm_x = cx
    dm_hw = 0.40
    dm_y_front = cy - uhy + 0.04
    dm_y_back = cy - 0.08  # extends deeply into main roof so zero holes!
    dm_z_bot = z_eave + 0.08
    dm_z_eave = z_eave + 0.68
    dm_z_peak = z_eave + 1.06
    # Watertight ochre plaster dormer body (gable along Y so front gable faces -Y!)
    bm_add_gable_prism(bm_ochre, dm_x - dm_hw, dm_x + dm_hw, dm_y_front, dm_y_back, dm_z_bot, dm_z_eave, dm_z_peak, ridge_axis="Y")
    # Dormer front timber framing
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((dm_x + sx * dm_hw, dm_y_front - 0.012, 0.5 * (dm_z_bot + dm_z_eave))), (0.062, 0.058, dm_z_eave - dm_z_bot), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((dm_x, dm_y_front - 0.014, dm_z_eave - 0.02)), (dm_hw * 2.0 + 0.04, 0.060, 0.060), bevel=0.006)
    # Dormer miniature pitched slate roof (ridge along Y)
    dm_ov_x = 0.14
    dm_ov_y = 0.16
    dm_rise = dm_z_peak - dm_z_eave
    dm_run = dm_hw
    dm_ang = math.atan2(dm_rise, dm_run)
    dm_dx = dm_hw + dm_ov_x
    dm_z_tip = (dm_z_eave + 0.04) - dm_ov_x * (dm_rise / dm_run)
    dm_slen = math.hypot(dm_dx, (dm_z_peak + 0.04) - dm_z_tip)
    dm_yl = (dm_y_back - dm_y_front) + dm_ov_y
    dm_ym = 0.5 * ((dm_y_front - dm_ov_y) + dm_y_back)
    for sx in (-1.0, 1.0):
        rm = Matrix.Rotation(sx * dm_ang, 3, "Y")
        n_o = rm @ Vector((0, 0, 1))
        bm_add_chamfer_box(bm_oak, Vector((dm_x + sx * dm_dx * 0.5, dm_ym, 0.5 * (dm_z_peak + 0.04 + dm_z_tip))) - n_o * 0.028, (dm_slen + 0.02, dm_yl, 0.052), rm, bevel=0.006)
        # Bargeboard on front gable of dormer
        bm_add_beam_between(bm_oak, Vector((dm_x, dm_y_front - dm_ov_y + 0.02, dm_z_peak + 0.01)), Vector((dm_x + sx * dm_dx, dm_y_front - dm_ov_y + 0.02, dm_z_tip - 0.02)), 0.042, 0.072)
        # Mini overlapping dormer slate courses
        dd = Vector((sx * math.cos(dm_ang), 0, -math.sin(dm_ang))).normalized()
        for ci in range(4):
            fd = 1.0 - (ci + 0.5) / 4.0
            for si in range(4):
                sy_t = (dm_y_front - dm_ov_y) + (dm_yl) * ((si + 0.5) / 4.0)
                pt = Vector((dm_x, sy_t, dm_z_peak + 0.04)) + dd * (fd * dm_slen) + n_o * (0.018 + 0.004 * (ci % 2))
                bm_add_chamfer_box(bm_slate_a if ((ci + si) % 2 == 0) else bm_slate_b, pt, (dm_slen / 4.0 * 1.24, dm_yl / 4.0 * 0.94, 0.022), rm, bevel=0.004)
    # Dormer ridge cap + finial spike
    bm_add_chamfer_box(bm_ridge, Vector((dm_x, dm_ym, dm_z_peak + 0.088)), (0.14, dm_yl + 0.04, 0.068), bevel=0.018)
    bm_add_cyl_between(bm_oak, Vector((dm_x, dm_y_front - dm_ov_y + 0.02, dm_z_peak + 0.04)), Vector((dm_x, dm_y_front - dm_ov_y + 0.02, dm_z_peak + 0.28)), 0.032, 0.012, segs=6)
    # Dormer glowing window
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_cask, Vector((dm_x, dm_y_front, dm_z_bot + 0.32)), Vector((0, -1, 0)), width=0.38, height=0.40, has_shutters=True, shutter_open_deg=18.0)

    # 5. Front Door with CARVED STONE LINTEL (given crisp breathing room below jetty sill!) + Warm Glowing Windows
    add_plank_door(bm_oak, bm_cask, bm_iron, bm_quoin, cx - 0.24, cy - hy, z_base=0.11, door_w=0.68, door_h=1.06, normal_y=-1.0, carved_lintel_bm=bm_lintel)
    # Lower front window right of door
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_cask, Vector((cx + 0.52, cy - hy, 0.80)), Vector((0, -1, 0)), width=0.38, height=0.44, has_shutters=True, shutter_open_deg=12.0)
    # Upper front center window (above mid rail)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_cask, Vector((cx, cy - uhy, 2.26)), Vector((0, -1, 0)), width=0.44, height=0.46, has_shutters=True, shutter_open_deg=16.0)
    # Side & rear windows
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_cask, Vector((cx - uhx, cy, 2.26)), Vector((-1, 0, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_cask, Vector((cx + uhx, cy, 2.26)), Vector((1, 0, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_cask, Vector((cx - 0.16, cy + hy, 0.82)), Vector((0, 1, 0)), width=0.44, height=0.46, has_shutters=True, shutter_open_deg=12.0)

    # 6. Slim Pyrenean Stone Chimney on rear-right slope (+X, +Y)
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx + hx - 0.10, cy=cy + hy - 0.16, z_bot=0.0, z_mid_step=2.10, z_top=4.12, wx=0.40, wy=0.44, rng=rng)

    # 7. STACKED WOODEN CASKS (3 banded oak casks in a wooden cradle on the left -X side!)
    ck_x = cx - hx - 0.34
    ck_y = cy - 0.24
    # Timber skid rails on the ground
    for sx in (-0.16, 0.16):
        bm_add_chamfer_box(bm_oak, Vector((ck_x + sx, ck_y, 0.045)), (0.075, 0.96, 0.09), bevel=0.008)
    # Two horizontal casks on the bottom cradle + one stacked neatly atop them!
    add_horizontal_barrel(bm_cask, bm_iron, Vector((ck_x, ck_y - 0.23, 0.27)), axis="X", radius=0.20, length=0.46)
    add_horizontal_barrel(bm_cask, bm_iron, Vector((ck_x, ck_y + 0.23, 0.27)), axis="X", radius=0.20, length=0.46)
    add_horizontal_barrel(bm_cask, bm_iron, Vector((ck_x, ck_y, 0.62)), axis="X", radius=0.19, length=0.44)
    # Upright spare barrel tucked slightly behind
    add_wooden_barrel(bm_cask, bm_iron, None, Vector((ck_x + 0.02, ck_y + 0.72, 0.0)), radius=0.19, height=0.44)

    # 8. CLIMBING AUTUMN VINE FOLIAGE along Front-Right (+X, -Y) corner!
    vc_x = cx + hx + 0.06
    vc_y = cy - hy - 0.06
    # Sinuous woody main vine trunks climbing up the stone quoins onto the ochre stucco!
    vine_paths = [
        [Vector((vc_x + 0.02, vc_y - 0.02, 0.04)), Vector((vc_x + 0.05, vc_y + 0.08, 0.55)), Vector((vc_x + 0.02, vc_y + 0.02, 1.12)), Vector((vc_x + 0.09, vc_y - 0.04, 1.62)), Vector((vc_x + 0.08, vc_y + 0.24, 2.15))],
        [Vector((vc_x - 0.06, vc_y - 0.04, 0.04)), Vector((vc_x - 0.14, vc_y - 0.04, 0.65)), Vector((vc_x - 0.04, vc_y - 0.03, 1.26)), Vector((vc_x - 0.18, vc_y - 0.08, 1.82)), Vector((vc_x - 0.42, vc_y - 0.08, 2.28))],
    ]
    leaf_bms = [bm_leaf_red, bm_leaf_org, bm_leaf_gld]
    for path in vine_paths:
        for i in range(len(path) - 1):
            p0, p1 = path[i], path[i + 1]
            r0 = 0.034 * (1.0 - i * 0.14)
            r1 = 0.034 * (1.0 - (i + 1) * 0.14)
            bm_add_cyl_between(bm_vine_wood, p0, p1, r0, r1, segs=6)
            # Dense flat-faceted autumn foliage clumps hugging the corner & spilling under the sill!
            for li in range(4):
                t = (li + 0.5) / 4.0
                lp = p0.lerp(p1, t) + Vector((rng.uniform(-0.10, 0.10), rng.uniform(-0.10, 0.10), rng.uniform(-0.06, 0.07)))
                if lp.x < cx + hx + 0.04 and lp.y > cy - hy - 0.04:
                    lp.y = cy - hy - 0.07
                sw = rng.uniform(0.14, 0.24)
                sd = rng.uniform(0.06, 0.11)
                sh = rng.uniform(0.09, 0.15)
                bm_add_chamfer_box(
                    leaf_bms[(i + li) % 3],
                    lp,
                    (sw, sd, sh),
                    rot_deg(rng.uniform(-32, 32), rng.uniform(-32, 32), rng.uniform(0, 180)),
                    bevel=0.0,
                )

    parts = [
        ("EL_Plinth", bm_plinth, mat_plinth, False),
        ("EL_Stone", bm_stone, mat_stone, False),
        ("EL_Quoins", bm_quoin, mat_quoin, False),
        ("EL_CarvedLintel", bm_lintel, mat_lintel, False),
        ("EL_OchreGold", bm_ochre, mat_ochre, False),
        ("EL_Oak", bm_oak, mat_oak, False),
        ("EL_CaskWood", bm_cask, mat_cask, False),
        ("EL_SlateA", bm_slate_a, mat_slate_a, False),
        ("EL_SlateB", bm_slate_b, mat_slate_b, False),
        ("EL_Ridge", bm_ridge, mat_ridge, False),
        ("EL_Iron", bm_iron, mat_iron, True),
        ("EL_Glow", bm_glow, mat_glow, False),
        ("EL_VineStem", bm_vine_wood, mat_vine_wood, True),
        ("EL_AutumnRed", bm_leaf_red, mat_leaf_red, False),
        ("EL_AutumnOrg", bm_leaf_org, mat_leaf_org, False),
        ("EL_AutumnGold", bm_leaf_gld, mat_leaf_gld, False),
        ("EL_Soot", bm_soot, mat_soot, False),
    ]
    finish_building("bldg_east_lane_ostal", parts, mobile_target_tris=6500)


# ===========================================================================
# 3. BLDG_SOUTHEAST_OSTAL — Stout Hipped-Roof Stone Residence
# ===========================================================================

def build_bldg_southeast_ostal():
    clear_scene()
    rng = random.Random(2303)

    mat_plinth = make_pbr_mat("SE_Plinth", "#7b6e5c", roughness=0.88, mobile_mat_type=0)
    mat_sand_stone = make_pbr_mat("SE_SandStone", "#9d886c", roughness=0.86, mobile_mat_type=0)
    mat_sand_quoin = make_pbr_mat("SE_SandQuoin", "#b8a07e", roughness=0.82, mobile_mat_type=0)
    mat_sand_plaster = make_pbr_mat("SE_SandPlaster", "#ccb38e", roughness=0.84, mobile_mat_type=0)
    mat_wood = make_pbr_mat("SE_Timber", "#543c28", roughness=0.80, mobile_mat_type=0)
    mat_wood_lt = make_pbr_mat("SE_BulkheadWood", "#6c4e34", roughness=0.80, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("SE_SlateA", "#525b5e", roughness=0.78, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("SE_SlateB", "#424a4d", roughness=0.80, mobile_mat_type=0)
    mat_slate_moss = make_pbr_mat("SE_SlateMoss", "#526344", roughness=0.84, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("SE_Ridge", "#666e6c", roughness=0.82, mobile_mat_type=0)
    mat_moss = make_pbr_mat("SE_Moss", "#4b5e36", roughness=0.88, mobile_mat_type=0)
    mat_iron = make_pbr_mat("SE_Iron", "#2b2d32", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("SE_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_soot = make_pbr_mat("SE_Soot", "#1d1c1b", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_wood = bmesh.new()
    bm_wood_lt = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_slate_moss = bmesh.new()
    bm_ridge = bmesh.new()
    bm_moss = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()

    # Stout, wide residence shifted slightly right so cellar bulkhead on -X balances barrels on +X
    cx, cy = 0.14, 0.0
    hx, hy = 1.38, 1.12
    z_plinth = 0.24
    z_belt = 1.36
    z_eave = 2.24
    z_peak = 3.38

    # 1. Plinth + Lower Warm Sandstone Ashlar + Upper Sandstone Plaster + Stringcourse Molding
    add_plinth_cobbles(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth, rng, mossy=False)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_belt))), (hx * 2.0, hy * 2.0, z_belt - z_plinth), bevel=0.016)
    # Recessed upper sandstone plaster box slightly inset by 0.015 or flush with proud stone belt
    bm_add_chamfer_box(bm_plaster, Vector((cx, cy, 0.5 * (z_belt + z_eave))), (hx * 2.0 - 0.02, hy * 2.0 - 0.02, z_eave - z_belt), bevel=0.014)
    # Carved sandstone belt-course molding wrapping all 4 walls between stories!
    bm_add_chamfer_box(bm_quoin, Vector((cx, cy, z_belt)), (hx * 2.0 + 0.09, hy * 2.0 + 0.09, 0.10), bevel=0.018)
    # Sandstone quoins running full height from plinth to eaves!
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_eave - 0.06, courses=10, q_len=0.28, q_short=0.15, q_thick=0.036, rng=rng)
    # Rustic lower masonry relief
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.80)), Vector((0, 1, 0)), Vector((1, 0, 0)), 2.20, z_plinth + 0.06, z_belt - 0.10, count=14, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 0.80)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.75, z_plinth + 0.06, z_belt - 0.10, count=10, depth=0.028, rng=rng)

    # 2. TRUE 4-SIDED HIPPED MOSSY GREY SLATE ROOF!
    add_hipped_shingled_roof(
        bm_slate_a, bm_slate_b, bm_slate_moss, bm_ridge, bm_wood,
        cx=cx, cy=cy, half_x=hx, half_y=hy,
        z_eave=z_eave, z_peak=z_peak, ridge_half_x=0.46,
        overhang=0.24, courses=6, seed=2303,
    )

    # 3. TWIN TINY ROOF DORMER VENTS symmetrically perched on the Front (-Y) Hipped Roof Slope!
    for sx in (-1.0, 1.0):
        vx = cx + sx * 0.56
        vy_front = cy - hy * 0.60
        vy_back = cy - hy * 0.06
        vz_bot = z_eave + 0.30
        vz_eave = vz_bot + 0.34
        vz_peak = vz_eave + 0.26
        vhw = 0.22
        # Watertight plaster/timber tiny dormer vent body
        bm_add_gable_prism(bm_wood, vx - vhw, vx + vhw, vy_front, vy_back, vz_bot, vz_eave, vz_peak, ridge_axis="Y")
        # Dark recessed vent back + 3 slanted warm cedar louver slats on front face!
        bm_add_chamfer_box(bm_soot, Vector((vx, vy_front - 0.010, vz_bot + 0.20)), (vhw * 1.50, 0.020, 0.26), bevel=0.0)
        for li in range(3):
            lz = vz_bot + 0.11 + li * 0.082
            bm_add_chamfer_box(bm_quoin, Vector((vx, vy_front - 0.026, lz)), (vhw * 1.44, 0.044, 0.024), rot_deg(-28, 0, 0), bevel=0.004)
        # Tiny pitched slate hood over vent
        v_ov_x = 0.08
        v_ov_y = 0.09
        v_dx = vhw + v_ov_x
        v_ang = math.atan2(vz_peak - vz_eave, vhw)
        v_ztip = (vz_eave + 0.025) - v_ov_x * ((vz_peak - vz_eave) / vhw)
        v_slen = math.hypot(v_dx, (vz_peak + 0.025) - v_ztip)
        v_yl = (vy_back - vy_front) + v_ov_y
        v_ym = 0.5 * ((vy_front - v_ov_y) + vy_back)
        for dsx in (-1.0, 1.0):
            vrm = Matrix.Rotation(dsx * v_ang, 3, "Y")
            bm_add_chamfer_box(
                bm_slate_a if (dsx < 0) else bm_slate_b,
                Vector((vx + dsx * v_dx * 0.5, v_ym, 0.5 * (vz_peak + 0.025 + v_ztip))),
                (v_slen + 0.02, v_yl, 0.042),
                vrm,
                bevel=0.006,
            )
        bm_add_chamfer_box(bm_ridge, Vector((vx, v_ym, vz_peak + 0.055)), (0.095, v_yl + 0.02, 0.052), bevel=0.014)

    # 4. ANGLED WOODEN CELLAR BULKHEAD DOORS ON THE LEFT (-X) WALL!
    bh_x0 = cx - hx - 0.02       # wall contact
    bh_x1 = cx - hx - 0.72       # outer ground toe
    bh_y = cy - 0.06
    bh_w = 0.92                  # width along Y
    bh_z_wall = 0.76
    bh_z_toe = 0.24
    # Low mortared sandstone cellar curb walls (watertight wedge box)
    v_w = [
        bm_stone.verts.new(Vector((bh_x1, bh_y - bh_w * 0.5, 0.0))),
        bm_stone.verts.new(Vector((bh_x0, bh_y - bh_w * 0.5, 0.0))),
        bm_stone.verts.new(Vector((bh_x0, bh_y - bh_w * 0.5, bh_z_wall))),
        bm_stone.verts.new(Vector((bh_x1, bh_y - bh_w * 0.5, bh_z_toe))),
    ]
    v_e = [
        bm_stone.verts.new(Vector((bh_x1, bh_y + bh_w * 0.5, 0.0))),
        bm_stone.verts.new(Vector((bh_x0, bh_y + bh_w * 0.5, 0.0))),
        bm_stone.verts.new(Vector((bh_x0, bh_y + bh_w * 0.5, bh_z_wall))),
        bm_stone.verts.new(Vector((bh_x1, bh_y + bh_w * 0.5, bh_z_toe))),
    ]
    for i in range(4):
        ni = (i + 1) % 4
        bm_stone.faces.new((v_w[i], v_w[ni], v_e[ni], v_e[i]))
    bm_stone.faces.new(list(reversed(v_w)))
    bm_stone.faces.new(v_e)
    # Stone coping corners along bulkhead base
    bm_add_chamfer_box(bm_quoin, Vector((bh_x1 - 0.02, bh_y, 0.12)), (0.14, bh_w + 0.10, 0.24), bevel=0.018)

    # Twin angled timber bulkhead leaf doors resting cleanly on top of the cellar curb!
    bh_ang = math.atan2(bh_z_wall - bh_z_toe, bh_x0 - bh_x1)
    bh_rmat = Matrix.Rotation(-bh_ang, 3, "Y")
    bh_nrm = bh_rmat @ Vector((0, 0, 1))
    bh_len = math.hypot(bh_x0 - bh_x1, bh_z_wall - bh_z_toe) + 0.08
    bh_mid = Vector((0.5 * (bh_x0 + bh_x1) - 0.02, bh_y, 0.5 * (bh_z_wall + bh_z_toe)))
    # Outer timber frame rim
    bm_add_chamfer_box(bm_wood, bh_mid + bh_nrm * 0.024, (bh_len, bh_w + 0.08, 0.056), bh_rmat, bevel=0.008)
    # Twin paneled bulkhead door leaves (left & right along Y) with center seam + iron strap hinges!
    for sy in (-1.0, 1.0):
        leaf_y = bh_y + sy * (bh_w * 0.255)
        leaf_c = Vector((bh_mid.x, leaf_y, bh_mid.z)) + bh_nrm * 0.058
        bm_add_chamfer_box(bm_wood_lt, leaf_c, (bh_len * 0.94, bh_w * 0.47, 0.036), bh_rmat, bevel=0.006)
        # Cross battens
        for fx in (-0.30, 0.30):
            bm_add_chamfer_box(
                bm_wood,
                leaf_c + (bh_rmat @ Vector((fx * bh_len, 0, 0.022))),
                (0.065, bh_w * 0.43, 0.022),
                bh_rmat,
                bevel=0.004,
            )
            # Forged iron strap hinges on outer edges of each leaf
            bm_add_chamfer_box(
                bm_iron,
                leaf_c + (bh_rmat @ Vector((fx * bh_len, sy * bh_w * 0.12, 0.034))),
                (0.042, bh_w * 0.24, 0.016),
                bh_rmat,
                bevel=0.003,
            )
    # Iron pull handle & padlock hasp at center seam
    bm_add_chamfer_box(bm_iron, bh_mid + (bh_rmat @ Vector((-0.26, 0.0, 0.092))), (0.095, 0.055, 0.024), bh_rmat, bevel=0.005)

    # 5. Recessed Front Stone Doorway + Warm Glowing Casement Windows
    add_plank_door(bm_wood, bm_wood_lt, bm_iron, bm_quoin, cx - 0.36, cy - hy, z_base=0.11, door_w=0.72, door_h=1.18, normal_y=-1.0, carved_lintel_bm=bm_quoin)
    # Front windows (1 lower right, 2 upper seated cleanly below eaves!)
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.56, cy - hy, 0.80)), Vector((0, -1, 0)), width=0.46, height=0.46, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_wood_lt, Vector((cx - 0.56, cy - hy + 0.01, 1.71)), Vector((0, -1, 0)), width=0.40, height=0.35, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.56, cy - hy + 0.01, 1.71)), Vector((0, -1, 0)), width=0.40, height=0.35, has_shutters=True, shutter_open_deg=14.0)
    # Right, Left upper & Back windows
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_wood_lt, Vector((cx + hx - 0.01, cy, 1.71)), Vector((1, 0, 0)), width=0.42, height=0.36, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_wood_lt, Vector((cx - hx + 0.01, cy, 1.71)), Vector((-1, 0, 0)), width=0.42, height=0.36, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_wood_lt, Vector((cx - 0.32, cy + hy, 0.82)), Vector((0, 1, 0)), width=0.46, height=0.46, has_shutters=True, shutter_open_deg=12.0)

    # 6. Chunky Sandstone Chimney poking cleanly out of the back hipped slope!
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx + 0.34, cy=cy + 0.42, z_bot=2.10, z_mid_step=2.76, z_top=3.74, wx=0.48, wy=0.48, rng=rng)

    # 7. STACKED BARRELS on the Right-Front (+X, -Y) corner + Rustic Stone/Timber Bench!
    add_wooden_barrel(bm_wood_lt, bm_iron, None, Vector((cx + hx + 0.24, cy - 0.58, 0.0)), radius=0.22, height=0.48)
    add_wooden_barrel(bm_wood_lt, bm_iron, None, Vector((cx + hx + 0.24, cy - 0.12, 0.0)), radius=0.21, height=0.46)
    add_horizontal_barrel(bm_wood_lt, bm_iron, Vector((cx + hx + 0.24, cy - 0.35, 0.66)), axis="Y", radius=0.19, length=0.44)
    # Small rustic timber bench under the front-right window
    bm_add_chamfer_box(bm_wood_lt, Vector((cx + 0.56, cy - hy - 0.26, 0.34)), (0.76, 0.26, 0.055), bevel=0.008)
    for sx in (-0.28, 0.28):
        bm_add_chamfer_box(bm_wood, Vector((cx + 0.56 + sx, cy - hy - 0.26, 0.17)), (0.075, 0.22, 0.34), bevel=0.008)

    parts = [
        ("SE_Plinth", bm_plinth, mat_plinth, False),
        ("SE_SandStone", bm_stone, mat_sand_stone, False),
        ("SE_SandQuoins", bm_quoin, mat_sand_quoin, False),
        ("SE_SandPlaster", bm_plaster, mat_sand_plaster, False),
        ("SE_Timber", bm_wood, mat_wood, False),
        ("SE_BulkheadWood", bm_wood_lt, mat_wood_lt, False),
        ("SE_SlateA", bm_slate_a, mat_slate_a, False),
        ("SE_SlateB", bm_slate_b, mat_slate_b, False),
        ("SE_SlateMoss", bm_slate_moss, mat_slate_moss, False),
        ("SE_Ridge", bm_ridge, mat_ridge, False),
        ("SE_Moss", bm_moss, mat_moss, True),
        ("SE_Iron", bm_iron, mat_iron, True),
        ("SE_Glow", bm_glow, mat_glow, False),
        ("SE_Soot", bm_soot, mat_soot, False),
    ]
    finish_building("bldg_southeast_ostal", parts, mobile_target_tris=6500)


# ===========================================================================
# 4. BLDG_WEST_PASTURE_OSTAL — Golden Thatched-Roof Shepherd Dwelling
# ===========================================================================

def build_bldg_west_pasture_ostal():
    clear_scene()
    rng = random.Random(2404)

    mat_plinth = make_pbr_mat("WP_Plinth", "#6e6a62", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("WP_FieldStone", "#7e7a72", roughness=0.88, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("WP_LightStone", "#959086", roughness=0.84, mobile_mat_type=0)
    mat_cob = make_pbr_mat("WP_CobPlaster", "#c9b898", roughness=0.86, mobile_mat_type=0)
    mat_timber = make_pbr_mat("WP_WeatheredTimber", "#5a422d", roughness=0.84, mobile_mat_type=0)
    mat_wood_lt = make_pbr_mat("WP_Shutters", "#725539", roughness=0.82, mobile_mat_type=0)
    mat_thatch_a = make_pbr_mat("WP_ThatchGold", "#c69e4a", roughness=0.88, mobile_mat_type=0)
    mat_thatch_b = make_pbr_mat("WP_ThatchHoney", "#b28738", roughness=0.90, mobile_mat_type=0)
    mat_thatch_d = make_pbr_mat("WP_ThatchDark", "#8c6b2d", roughness=0.90, mobile_mat_type=0)
    mat_thatch_r = make_pbr_mat("WP_ThatchRidge", "#d4af5e", roughness=0.86, mobile_mat_type=0)
    mat_hay = make_pbr_mat("WP_Hay", "#dab556", roughness=0.88, mobile_mat_type=0)
    mat_rope = make_pbr_mat("WP_Rope", "#a88f64", roughness=0.90, mobile_mat_type=0)
    mat_moss = make_pbr_mat("WP_Moss", "#506338", roughness=0.88, mobile_mat_type=0)
    mat_iron = make_pbr_mat("WP_Iron", "#2b2d30", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("WP_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_soot = make_pbr_mat("WP_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_cob = bmesh.new()
    bm_timber = bmesh.new()
    bm_wood_lt = bmesh.new()
    bm_thatch_a = bmesh.new()
    bm_thatch_b = bmesh.new()
    bm_thatch_d = bmesh.new()
    bm_thatch_r = bmesh.new()
    bm_hay = bmesh.new()
    bm_rope = bmesh.new()
    bm_moss = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()

    # Shifted slightly right so the dry-stone paddock fence stub on -X keeps centered diorama balance!
    # Ridge runs along Y so the tall FRONT GABLE (with hay-loft & pulley hoist!) faces -Y!
    cx, cy = 0.30, 0.0
    hx, hy = 1.12, 1.14
    z_plinth = 0.22
    z_stone_top = 0.88
    z_eave = 1.88
    z_peak = 3.16

    # 1. Rustic dry-stone plinth + low stone wainscot + warm cob-plaster gable walls
    add_plinth_cobbles(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth, rng, mossy=True)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.018)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=4, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    bm_add_gable_prism(bm_cob, cx - hx, cx + hx, cy - hy, cy + hy, z_stone_top, z_eave, z_peak, ridge_axis="Y")

    # 2. Weathered Brown Timber Framing on all 4 walls & front/rear gables!
    for sy in (-1.0, 1.0):
        wy = cy + sy * (hy + 0.018)
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_stone_top + 0.02)), (hx * 2.0 + 0.12, 0.095, 0.095), bevel=0.010)
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_eave - 0.04)), (hx * 2.0 + 0.08, 0.085, 0.085), bevel=0.008)
        for sxp in [cx - hx, cx - hx * 0.42, cx + hx * 0.42, cx + hx]:
            bm_add_chamfer_box(bm_timber, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.04))), (0.084, 0.068, (z_eave - 0.04) - z_stone_top), bevel=0.007)
        # Diagonal braces in outer ground-upper bays
        bm_add_beam_between(bm_timber, Vector((cx - hx + 0.03, wy, z_stone_top + 0.05)), Vector((cx - hx * 0.42, wy, z_eave - 0.08)), 0.058, 0.064)
        bm_add_beam_between(bm_timber, Vector((cx + hx - 0.03, wy, z_stone_top + 0.05)), Vector((cx + hx * 0.42, wy, z_eave - 0.08)), 0.058, 0.064)
        # Gable triangle framing around hay-loft
        z_col = z_eave + (z_peak - z_eave) * 0.56
        h_cx = hx * 0.42
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_col)), (h_cx * 2.0, 0.068, 0.076), bevel=0.007)
        for dsx in (-1.0, 1.0):
            bm_add_beam_between(bm_timber, Vector((cx + dsx * (hx - 0.05), wy, z_eave - 0.04)), Vector((cx, wy, z_peak - 0.06)), 0.062, 0.070)
            bm_add_beam_between(bm_timber, Vector((cx + dsx * 0.34, wy, z_eave - 0.04)), Vector((cx + dsx * 0.34, wy, z_col)), 0.060, 0.064)

    for sx in (-1.0, 1.0):
        wx = cx + sx * (hx + 0.018)
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_stone_top + 0.02)), (0.095, hy * 2.0 + 0.12, 0.095), bevel=0.010)
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_eave - 0.08)), (0.084, hy * 2.0 + 0.06, 0.084), bevel=0.008)
        for yp in [cy - hy, cy - hy * 0.36, cy + hy * 0.36, cy + hy]:
            bm_add_chamfer_box(bm_timber, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.08))), (0.068, 0.084, (z_eave - 0.08) - z_stone_top), bevel=0.007)
        bm_add_beam_between(bm_timber, Vector((wx, cy - hy + 0.03, z_stone_top + 0.05)), Vector((wx, cy - hy * 0.36, z_eave - 0.12)), 0.058, 0.064)
        bm_add_beam_between(bm_timber, Vector((wx, cy + hy - 0.03, z_stone_top + 0.05)), Vector((wx, cy + hy * 0.36, z_eave - 0.12)), 0.058, 0.064)

    # 3. LAYERED THICK ROUNDED GOLDEN THATCHED ROOF (Ridge along Y!)
    add_thatched_roof_y(
        bm_thatch_a, bm_thatch_b, bm_thatch_d, bm_thatch_r, bm_timber,
        cx=cx, cy=cy, half_span_x=hx, half_len_y=hy,
        z_eave=z_eave, z_peak=z_peak, overhang_x=0.30, overhang_y=0.26, seed=2404,
    )

    # 4. UPPER HAY-LOFT SHUTTER DOORWAY + PROJECTING TIMBER HOIST PULLEY BEAM ON FRONT (-Y) GABLE!
    hl_y = cy - hy
    hl_z = z_eave + 0.34
    hl_w = 0.56
    hl_h = 0.54
    # Dark interior recess behind loft opening
    bm_add_chamfer_box(bm_soot, Vector((cx, hl_y - 0.015, hl_z)), (hl_w, 0.028, hl_h), bevel=0.0)
    # Chunky oak hay-loft surround & projecting loading sill
    bm_add_chamfer_box(bm_timber, Vector((cx, hl_y - 0.038, hl_z - hl_h * 0.5 - 0.03)), (hl_w + 0.18, 0.12, 0.075), bevel=0.008)
    bm_add_chamfer_box(bm_timber, Vector((cx, hl_y - 0.032, hl_z + hl_h * 0.5 + 0.03)), (hl_w + 0.14, 0.085, 0.068), bevel=0.008)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_timber, Vector((cx + sx * (hl_w * 0.5 + 0.032), hl_y - 0.030, hl_z)), (0.068, 0.080, hl_h), bevel=0.007)
        # Twin open hay-loft barn shutters swung wide with iron hinges!
        h_pt = Vector((cx + sx * (hl_w * 0.5 + 0.055), hl_y - 0.045, hl_z))
        s_ang = math.radians(-sx * 24.0)
        s_rm = Matrix.Rotation(s_ang, 3, "Z")
        s_dir = s_rm @ Vector((sx, 0, 0))
        s_nrm = s_rm @ Vector((0, -1, 0))
        sh_w = hl_w * 0.48
        sh_c = h_pt + s_dir * (sh_w * 0.52) + s_nrm * 0.012
        bm_add_chamfer_box(bm_wood_lt, sh_c, (sh_w, 0.030, hl_h * 0.96), s_rm, bevel=0.005)
        for sz in (-0.30, 0.30):
            bm_add_chamfer_box(bm_timber, sh_c + Vector((0, 0, hl_h * sz)) + s_nrm * 0.018, (sh_w * 0.90, 0.018, 0.038), s_rm, bevel=0.004)
            bm_add_chamfer_box(bm_iron, h_pt + s_dir * (sh_w * 0.24) + Vector((0, 0, hl_h * sz)) + s_nrm * 0.026, (sh_w * 0.44, 0.014, 0.022), s_rm, bevel=0.0)
    # Golden bundled hay peeking right out over the loft sill!
    bm_add_chamfer_box(bm_hay, Vector((cx - 0.04, hl_y - 0.06, hl_z - 0.14)), (0.42, 0.20, 0.22), rot_deg(8, 0, 5), bevel=0.045)
    bm_add_chamfer_box(bm_hay, Vector((cx + 0.10, hl_y - 0.08, hl_z - 0.18)), (0.28, 0.18, 0.16), rot_deg(12, 0, -14), bevel=0.038)

    # Projecting Timber Hoist Pulley Beam jutting boldly out past the thick thatch gable verge!
    hb_z = hl_z + hl_h * 0.5 + 0.28
    hb_y_out = hl_y - 0.82
    bm_add_chamfer_box(bm_timber, Vector((cx, 0.5 * (hl_y + 0.15 + hb_y_out), hb_z)), (0.12, (hl_y + 0.15 - hb_y_out), 0.12), bevel=0.012)
    # Angled diagonal knee brace supporting the hoist beam
    bm_add_beam_between(bm_timber, Vector((cx, hl_y - 0.02, hb_z - 0.34)), Vector((cx, hb_y_out + 0.22, hb_z - 0.03)), 0.078, 0.078)
    # Forged iron pulley clevis + wooden sheave wheel + hanging hemp hoist rope + iron hook!
    pul_pt = Vector((cx, hb_y_out + 0.09, hb_z - 0.13))
    bm_add_chamfer_box(bm_iron, Vector((cx, hb_y_out + 0.09, hb_z - 0.06)), (0.105, 0.060, 0.13), bevel=0.006)
    bm_add_cyl_between(bm_wood_lt, pul_pt + Vector((-0.036, 0, 0)), pul_pt + Vector((0.036, 0, 0)), 0.105, 0.105, segs=12, cap=True)
    bm_add_cyl_between(bm_iron, pul_pt + Vector((-0.060, 0, 0)), pul_pt + Vector((0.060, 0, 0)), 0.024, 0.024, segs=8, cap=True)
    # Hanging braided hoist rope descending visibly with a forged iron hoist hook!
    bm_add_cyl_between(bm_rope, pul_pt + Vector((0, -0.08, -0.02)), Vector((cx, hb_y_out + 0.01, hl_z - 0.24)), 0.020, 0.018, segs=6)
    bm_add_cyl_between(bm_rope, pul_pt + Vector((0, 0.08, -0.02)), Vector((cx + 0.04, hl_y - 0.10, hl_z - 0.18)), 0.018, 0.018, segs=6)
    bm_add_cyl_between(bm_iron, Vector((cx, hb_y_out + 0.01, hl_z - 0.24)), Vector((cx, hb_y_out + 0.01, hl_z - 0.38)), 0.018, 0.014, segs=6)
    bm_add_cyl_between(bm_iron, Vector((cx, hb_y_out + 0.01, hl_z - 0.38)), Vector((cx + 0.06, hb_y_out + 0.01, hl_z - 0.32)), 0.014, 0.010, segs=6)

    # 5. Front Dutch Stable Door + Warm Glowing Casement Windows + Stone Chimney
    add_plank_door(bm_timber, bm_wood_lt, bm_iron, bm_quoin, cx - 0.34, cy - hy, z_base=0.11, door_w=0.68, door_h=1.18, normal_y=-1.0, dutch_split=True)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.50, cy - hy, 1.18)), Vector((0, -1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx + hx, cy - 0.10, 1.24)), Vector((1, 0, 0)), width=0.44, height=0.42, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx - hx, cy + 0.24, 1.24)), Vector((-1, 0, 0)), width=0.42, height=0.42, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx, cy + hy, 1.24)), Vector((0, 1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=12.0)

    # Rustic fieldstone hearth chimney emerging on the right-rear slope (+X, +Y)
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx + hx - 0.16, cy=cy + 0.38, z_bot=0.0, z_mid_step=1.68, z_top=3.54, wx=0.44, wy=0.48, rng=rng)

    # 6. LOW DRY-STONE PADDOCK FENCE STUB ON THE LEFT (-X) SIDE + HAY BALES & TIMBER TROUGH!
    # L-shaped dry-stone alpine sheep paddock wall projecting left from rear-left corner & turning forward!
    def add_drystone_segment(p0, p1, h=0.58, thick=0.28):
        p0, p1 = Vector(p0), Vector(p1)
        vec = p1 - p0
        seg_len = vec.length
        dir_v = vec.normalized()
        yaw = math.atan2(dir_v.y, dir_v.x)
        # Solid core wall slightly recessed so stacked cobble stones bulge cleanly out
        mid = 0.5 * (p0 + p1)
        bm_add_chamfer_box(bm_plinth, Vector((mid.x, mid.y, h * 0.45)), (seg_len, thick * 0.78, h * 0.88), Matrix.Rotation(yaw, 3, "Z"), bevel=0.025)
        # 3 courses of irregular chamfered dry-laid fieldstones
        n_cols = max(3, int(round(seg_len / 0.24)))
        for row in range(3):
            rz = 0.10 + row * 0.165
            for col in range(n_cols):
                t = (col + 0.5 + (0.18 if row % 2 == 1 else -0.10)) / float(n_cols)
                t = max(0.08, min(0.92, t))
                sp = p0.lerp(p1, t)
                sw = (seg_len / float(n_cols)) * rng.uniform(0.84, 1.04)
                st = thick * rng.uniform(0.92, 1.12)
                sh = rng.uniform(0.14, 0.18)
                tbm = bm_stone if ((row + col) % 2 == 0) else bm_quoin
                bm_add_chamfer_box(tbm, Vector((sp.x, sp.y, rz)), (sw, st, sh), Matrix.Rotation(yaw + rng.uniform(-0.06, 0.06), 3, "Z"), bevel=0.028)
        # Flat alpine coping stones along top of dry-stone fence
        n_cap = max(3, int(round(seg_len / 0.28)))
        for ci in range(n_cap):
            t = (ci + 0.5) / float(n_cap)
            sp = p0.lerp(p1, t)
            bm_add_chamfer_box(bm_quoin, Vector((sp.x, sp.y, h + 0.02)), (seg_len / float(n_cap) * 0.94, thick * 1.08, 0.095), Matrix.Rotation(yaw + rng.uniform(-0.03, 0.03), 3, "Z"), bevel=0.022)

    pf_x_wall = cx - hx - 0.04
    pf_x_out = cx - hx - 0.94
    pf_y_back = cy + 0.58
    pf_y_front = cy - 0.62
    add_drystone_segment(Vector((pf_x_wall, pf_y_back, 0)), Vector((pf_x_out, pf_y_back, 0)), h=0.56, thick=0.28)
    add_drystone_segment(Vector((pf_x_out, pf_y_back, 0)), Vector((pf_x_out, pf_y_front, 0)), h=0.56, thick=0.28)
    # Weathered wooden paddock gate post + horizontal timber fence rail stub at front end!
    bm_add_chamfer_box(bm_timber, Vector((pf_x_out, pf_y_front - 0.14, 0.42)), (0.12, 0.12, 0.84), bevel=0.015)
    bm_add_chamfer_box(bm_timber, Vector((pf_x_wall - 0.10, pf_y_front - 0.14, 0.42)), (0.12, 0.12, 0.84), bevel=0.015)
    for rz in (0.32, 0.60):
        bm_add_beam_between(bm_wood_lt, Vector((pf_x_out, pf_y_front - 0.14, rz)), Vector((pf_x_out + 0.46, pf_y_front - 0.24, rz)), 0.048, 0.072)

    # Golden tied hay bales + rustic wooden sheep water trough nestled inside the paddock corner!
    bm_add_chamfer_box(bm_hay, Vector((pf_x_out + 0.46, pf_y_back - 0.34, 0.17)), (0.48, 0.34, 0.34), rot_deg(0, 0, 10), bevel=0.045)
    bm_add_chamfer_box(bm_hay, Vector((pf_x_out + 0.44, pf_y_back - 0.32, 0.48)), (0.44, 0.30, 0.30), rot_deg(0, 0, -14), bevel=0.042)
    # Wooden trough
    tr_x, tr_y = pf_x_out + 0.46, cy - 0.26
    bm_add_chamfer_box(bm_timber, Vector((tr_x, tr_y, 0.14)), (0.28, 0.56, 0.24), bevel=0.016)
    bm_add_chamfer_box(bm_soot, Vector((tr_x, tr_y, 0.24)), (0.18, 0.44, 0.05), bevel=0.0)

    parts = [
        ("WP_Plinth", bm_plinth, mat_plinth, False),
        ("WP_FieldStone", bm_stone, mat_stone, False),
        ("WP_LightStone", bm_quoin, mat_quoin, False),
        ("WP_CobPlaster", bm_cob, mat_cob, False),
        ("WP_WeatheredTimber", bm_timber, mat_timber, False),
        ("WP_Shutters", bm_wood_lt, mat_wood_lt, False),
        ("WP_ThatchGold", bm_thatch_a, mat_thatch_a, True),
        ("WP_ThatchHoney", bm_thatch_b, mat_thatch_b, True),
        ("WP_ThatchDark", bm_thatch_d, mat_thatch_d, True),
        ("WP_ThatchRidge", bm_thatch_r, mat_thatch_r, True),
        ("WP_Hay", bm_hay, mat_hay, True),
        ("WP_Rope", bm_rope, mat_rope, True),
        ("WP_Moss", bm_moss, mat_moss, True),
        ("WP_Iron", bm_iron, mat_iron, True),
        ("WP_Glow", bm_glow, mat_glow, False),
        ("WP_Soot", bm_soot, mat_soot, False),
    ]
    finish_building("bldg_west_pasture_ostal", parts, mobile_target_tris=6500)


# ===========================================================================
# 5. BLDG_EAST_PASTURE_OSTAL — Asymmetric Saltbox-Roof Pyrenean Cottage
# ===========================================================================

def build_bldg_east_pasture_ostal():
    clear_scene()
    rng = random.Random(2505)

    mat_plinth = make_pbr_mat("EP_CobblePlinth", "#5a5d58", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("EP_Stone", "#716d64", roughness=0.88, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("EP_Quoin", "#8c867a", roughness=0.84, mobile_mat_type=0)
    mat_lime = make_pbr_mat("EP_LimePlaster", "#d2c6b0", roughness=0.84, mobile_mat_type=0)
    mat_ash_wood = make_pbr_mat("EP_AshTimber", "#524335", roughness=0.82, mobile_mat_type=0)
    mat_door_wood = make_pbr_mat("EP_DoorWood", "#664c34", roughness=0.80, mobile_mat_type=0)
    mat_roof_a = make_pbr_mat("EP_ShingleA", "#5a534a", roughness=0.80, mobile_mat_type=0)
    mat_roof_b = make_pbr_mat("EP_ShingleB", "#4a453e", roughness=0.82, mobile_mat_type=0)
    mat_roof_moss = make_pbr_mat("EP_RoofMoss", "#555f42", roughness=0.86, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("EP_Ridge", "#6b645a", roughness=0.82, mobile_mat_type=0)
    mat_moss = make_pbr_mat("EP_Moss", "#4b6234", roughness=0.88, mobile_mat_type=0)
    mat_moss_hi = make_pbr_mat("EP_MossBright", "#607840", roughness=0.88, mobile_mat_type=0)
    mat_log = make_pbr_mat("EP_Firewood", "#6b4b30", roughness=0.86, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("EP_LogEnd", "#c8a674", roughness=0.84, mobile_mat_type=0)
    mat_straw = make_pbr_mat("EP_Straw", "#cfb05c", roughness=0.88, mobile_mat_type=0)
    mat_iron = make_pbr_mat("EP_Iron", "#2b2d30", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("EP_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_soot = make_pbr_mat("EP_Soot", "#1c1b1a", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_lime = bmesh.new()
    bm_wood = bmesh.new()
    bm_door = bmesh.new()
    bm_roof_a = bmesh.new()
    bm_roof_b = bmesh.new()
    bm_roof_moss = bmesh.new()
    bm_ridge = bmesh.new()
    bm_moss = bmesh.new()
    bm_moss_hi = bmesh.new()
    bm_log = bmesh.new()
    bm_log_end = bmesh.new()
    bm_straw = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()

    # Asymmetric saltbox geometry!
    cx = 0.0
    hx = 1.28
    y_front = -1.04
    y_peak = -0.34      # peak shifted boldly forward => steep short front, long sweeping rear!
    y_shed_join = 0.36  # where main living house ends & attached lower stone goat-shed begins
    y_back = 1.26       # rear wall of the attached goat-shed!
    cy_mid = 0.5 * (y_front + y_back)
    hy_total = 0.5 * (y_back - y_front)

    z_plinth = 0.24
    z_stone_front = 1.18
    z_front_eave = 2.24
    z_peak = 3.28
    z_back_eave = 1.16  # low sweeping saltbox rear eave covering the attached stone goat-shed!

    # 1. CHUNKY MOSSY COBBLE PLINTH ringing the entire house + goat-shed!
    add_plinth_cobbles(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy_mid, hx, hy_total, z_plinth, rng, mossy=True)
    # Extra lush bright-moss cushion patches hugging the cobble base & low rear wall!
    for mx, my, mz in [
        (-1.38, -0.88, 0.06), (1.36, -0.74, 0.06), (1.38, 0.72, 0.06),
        (-1.36, 0.96, 0.06), (-0.44, 1.38, 0.06), (0.62, 1.38, 0.06),
        (0.10, 1.36, 0.08), (-1.34, 0.14, 0.06),
    ]:
        bm_add_chamfer_box(bm_moss_hi, Vector((mx, my, mz)), (rng.uniform(0.20, 0.34), rng.uniform(0.16, 0.26), rng.uniform(0.08, 0.13)), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.036)

    # 2. Main Cottage Lower Stone Base + Attached Rear Stone Goat-Shed + Upper Warm Lime Plaster Saltbox Volume!
    # Lower stone mass covering front base (up to z_stone_front) + full rear goat-shed (up to rear roof slope!)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy_mid, 0.5 * (z_plinth + z_stone_front))), (hx * 2.0, hy_total * 2.0, z_stone_front - z_plinth), bevel=0.016)
    # Upper lime-plaster saltbox body cleanly from z_stone_front up into the asymmetric gables!
    # Compute roof height at y_shed_join so goat-shed rear triangle is stone while front house upper wall is warm lime plaster!
    z_slope_at_join = z_peak - (z_peak - z_back_eave) * ((y_shed_join - y_peak) / (y_back - y_peak))
    bm_add_saltbox_prism(bm_lime, cx - hx + 0.01, cx + hx - 0.01, y_front, y_peak, y_back - 0.02, z_stone_front, z_front_eave, z_peak, z_back_eave)
    # Stone overlay sheath wrapping the attached rear goat-shed (+Y from y_shed_join to y_back, up to z_slope_at_join)
    bm_add_chamfer_box(
        bm_stone,
        Vector((cx, 0.5 * (y_shed_join + y_back), 0.5 * (z_plinth + z_back_eave + 0.02))),
        (hx * 2.0 + 0.03, (y_back - y_shed_join) + 0.03, (z_back_eave + 0.02) - z_plinth),
        bevel=0.018,
    )
    # Quoins on all 4 corners + vertical stone pier articulating the junction between main house and goat-shed!
    add_corner_quoins(bm_quoin, cx, cy_mid, hx, hy_total, z_plinth - 0.02, z_stone_front - 0.02, courses=5, q_len=0.26, q_short=0.14, q_thick=0.034, rng=rng)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_quoin, Vector((cx + sx * (hx + 0.028), y_shed_join, 0.5 * (z_plinth + z_slope_at_join - 0.08))), (0.09, 0.16, (z_slope_at_join - 0.08) - z_plinth), bevel=0.014)
    add_rustic_wall_stones(bm_quoin, Vector((cx, y_back + 0.015, 0.68)), Vector((0, 1, 0)), Vector((1, 0, 0)), 2.10, z_plinth + 0.05, z_back_eave - 0.08, count=14, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx - 0.015, 0.80, 0.68)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 0.72, z_plinth + 0.05, z_back_eave - 0.08, count=6, depth=0.028, rng=rng)

    # Subtle weathered ash-grey timber framing on front & side gables of main saltbox cottage
    wy_f = y_front - 0.016
    bm_add_chamfer_box(bm_wood, Vector((cx, wy_f, z_stone_front + 0.02)), (hx * 2.0 + 0.10, 0.092, 0.092), bevel=0.009)
    bm_add_chamfer_box(bm_wood, Vector((cx, wy_f + 0.01, z_front_eave - 0.085)), (hx * 2.0 + 0.06, 0.082, 0.082), bevel=0.008)
    for sxp in [cx - hx, cx - hx * 0.44, cx + hx * 0.14, cx + hx]:
        bm_add_chamfer_box(bm_wood, Vector((sxp, wy_f, 0.5 * (z_stone_front + z_front_eave - 0.08))), (0.080, 0.064, (z_front_eave - 0.08) - z_stone_front), bevel=0.007)
    bm_add_beam_between(bm_wood, Vector((cx - hx + 0.02, wy_f, z_stone_front + 0.05)), Vector((cx - hx * 0.44, wy_f, z_front_eave - 0.12)), 0.056, 0.060)
    bm_add_beam_between(bm_wood, Vector((cx + hx - 0.02, wy_f, z_stone_front + 0.05)), Vector((cx + hx * 0.14, wy_f, z_front_eave - 0.12)), 0.056, 0.060)
    # Side saltbox gable framing (-X and +X)
    for sx in (-1.0, 1.0):
        wx = cx + sx * (hx + 0.016)
        bm_add_chamfer_box(bm_wood, Vector((wx, 0.5 * (y_front + y_shed_join), z_stone_front + 0.02)), (0.086, (y_shed_join - y_front) + 0.08, 0.088), bevel=0.009)
        bm_add_beam_between(bm_wood, Vector((wx, y_peak, z_stone_front + 0.04)), Vector((wx, y_peak, z_peak - 0.08)), 0.062, 0.072)
        bm_add_beam_between(bm_wood, Vector((wx, y_front + 0.04, z_front_eave - 0.06)), Vector((wx, y_peak, z_peak - 0.08)), 0.058, 0.066)
        bm_add_beam_between(bm_wood, Vector((wx, y_shed_join - 0.02, z_slope_at_join - 0.06)), Vector((wx, y_peak, z_peak - 0.08)), 0.058, 0.066)
        bm_add_chamfer_box(bm_wood, Vector((wx, y_peak + 0.12, z_front_eave - 0.06)), (0.066, 1.18, 0.076), bevel=0.007)

    # 3. ASYMMETRIC SALTBOX ROOF (Steep short front slope, long sweeping rear cat-slide slope!)
    add_saltbox_shingled_roof(
        bm_roof_a, bm_roof_b, bm_roof_moss, bm_ridge, bm_wood,
        cx=cx, half_len_x=hx, y_front=y_front, y_peak=y_peak, y_back=y_back,
        z_front_eave=z_front_eave, z_peak=z_peak, z_back_eave=z_back_eave,
        overhang_x=0.22, overhang_front=0.24, overhang_back=0.28, seed=2505,
    )

    # 4. RECESSED FIREWOOD ALCOVE built into the Left (-X) Stone Wall + Chopping Stump!
    alc_x = cx - hx - 0.14
    alc_y = -0.34
    alc_w = 0.96
    alc_h = 0.88
    # Projecting stone cheek piers + thick oak lintel beam framing a true dark recessed alcove bay!
    bm_add_chamfer_box(bm_stone, Vector((alc_x - 0.08, alc_y - alc_w * 0.5 - 0.10, 0.5 * (alc_h + 0.16))), (0.34, 0.22, alc_h + 0.16), bevel=0.018)
    bm_add_chamfer_box(bm_stone, Vector((alc_x - 0.08, alc_y + alc_w * 0.5 + 0.10, 0.5 * (alc_h + 0.16))), (0.34, 0.22, alc_h + 0.16), bevel=0.018)
    bm_add_chamfer_box(bm_wood, Vector((alc_x - 0.08, alc_y, alc_h + 0.10)), (0.36, alc_w + 0.44, 0.13), bevel=0.012)
    # Sloped stone rain-cap above alcove lintel
    bm_add_chamfer_box(bm_quoin, Vector((alc_x - 0.08, alc_y, alc_h + 0.21)), (0.38, alc_w + 0.48, 0.09), rot_deg(0, -14, 0), bevel=0.016)
    # Dark interior recess shadow backplate
    bm_add_chamfer_box(bm_soot, Vector((cx - hx - 0.02, alc_y, 0.5 * (alc_h + 0.04))), (0.04, alc_w * 0.96, alc_h), bevel=0.0)
    # 5 neat rows of stacked split firewood logs with bright pale cut log-ends facing -X!
    for ri, cnt in enumerate([6, 6, 5, 5, 4]):
        lz = 0.16 + ri * 0.125
        span = (cnt - 1) * 0.136
        for li in range(cnt):
            ly = alc_y - span * 0.5 + li * 0.136 + rng.uniform(-0.012, 0.012)
            lr = rng.uniform(0.054, 0.066)
            p_in = Vector((cx - hx - 0.02, ly, lz))
            p_out = Vector((alc_x - 0.20 + rng.uniform(-0.02, 0.02), ly, lz + rng.uniform(-0.008, 0.008)))
            bm_add_cyl_between(bm_log, p_in, p_out, lr, lr * 0.94, segs=7, cap=False)
            bm_add_cyl_between(bm_log_end, p_out, p_out + Vector((-0.014, 0, 0)), lr * 0.92, lr * 0.86, segs=7, cap=True)
    # Oak chopping stump beside the alcove with an iron hand-hatchet embedded in top!
    st_pt = Vector((alc_x - 0.34, alc_y - 0.68, 0.0))
    bm_add_cyl_between(bm_log, st_pt, st_pt + Vector((0, 0, 0.34)), 0.17, 0.15, segs=9, cap=True)
    bm_add_cyl_between(bm_log_end, st_pt + Vector((0, 0, 0.335)), st_pt + Vector((0, 0, 0.352)), 0.145, 0.142, segs=9, cap=True)
    bm_add_chamfer_box(bm_iron, st_pt + Vector((0.02, 0.0, 0.40)), (0.11, 0.022, 0.10), rot_deg(0, 14, 22), bevel=0.004)
    bm_add_beam_between(bm_door, st_pt + Vector((0.02, 0.0, 0.42)), st_pt + Vector((-0.18, 0.06, 0.56)), 0.028, 0.036)

    # 5. ATTACHED STONE GOAT-SHED DETAILS (Right-Rear Stable Door, Hay Trough & Barred Vent!)
    gs_x = cx + hx + 0.02
    gs_y = 0.80
    # Timber stable door frame on right side of the stone goat-shed (+X)
    bm_add_chamfer_box(bm_wood, Vector((gs_x + 0.02, gs_y, 0.98)), (0.09, 0.72, 0.085), bevel=0.008)
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_wood, Vector((gs_x + 0.02, gs_y + sy * 0.32, 0.54)), (0.085, 0.085, 0.88), bevel=0.008)
    # Recessed dark shed interior + half-height slatted wooden goat gate door!
    bm_add_chamfer_box(bm_soot, Vector((gs_x + 0.005, gs_y, 0.54)), (0.03, 0.56, 0.84), bevel=0.0)
    for pi in range(4):
        py = gs_y - 0.21 + pi * 0.14
        bm_add_chamfer_box(bm_door, Vector((gs_x + 0.032, py, 0.36)), (0.036, 0.12, 0.54), bevel=0.005)
    bm_add_chamfer_box(bm_wood, Vector((gs_x + 0.048, gs_y, 0.58)), (0.032, 0.56, 0.055), bevel=0.005)
    bm_add_chamfer_box(bm_iron, Vector((gs_x + 0.054, gs_y - 0.14, 0.48)), (0.016, 0.32, 0.035), bevel=0.003)
    # Wooden goat feed trough overflowing with golden straw outside the goat-shed door!
    bm_add_chamfer_box(bm_wood, Vector((gs_x + 0.24, gs_y + 0.02, 0.18)), (0.28, 0.62, 0.26), bevel=0.014)
    bm_add_chamfer_box(bm_straw, Vector((gs_x + 0.24, gs_y + 0.02, 0.32)), (0.22, 0.52, 0.12), rot_deg(4, -5, 2), bevel=0.035)
    bm_add_chamfer_box(bm_straw, Vector((gs_x + 0.24, gs_y - 0.54, 0.18)), (0.34, 0.42, 0.34), rot_deg(0, 0, 12), bevel=0.042)
    # Barred small stone air vent window on rear (+Y) goat-shed wall
    bm_add_chamfer_box(bm_quoin, Vector((cx + 0.26, y_back + 0.035, 0.72)), (0.48, 0.08, 0.36), bevel=0.010)
    bm_add_chamfer_box(bm_soot, Vector((cx + 0.26, y_back + 0.055, 0.72)), (0.34, 0.04, 0.22), bevel=0.0)
    for bx in (-0.09, 0.0, 0.09):
        bm_add_cyl_between(bm_iron, Vector((cx + 0.26 + bx, y_back + 0.070, 0.60)), Vector((cx + 0.26 + bx, y_back + 0.070, 0.84)), 0.012, segs=6)

    # 6. Front Door + Warm Glowing Casement Windows (with timber flowerbox on front sill!) + Chimney!
    add_plank_door(bm_wood, bm_door, bm_iron, bm_quoin, cx - 0.44, y_front, z_base=0.11, door_w=0.68, door_h=1.14, normal_y=-1.0)
    # Front lower glowing casement window + mossy herb flowerbox
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_door, Vector((cx + 0.50, y_front, 0.78)), Vector((0, -1, 0)), width=0.46, height=0.46, has_shutters=True, shutter_open_deg=15.0)
    bm_add_chamfer_box(bm_wood, Vector((cx + 0.50, y_front - 0.10, 0.48)), (0.50, 0.15, 0.12), bevel=0.008)
    bm_add_chamfer_box(bm_moss_hi, Vector((cx + 0.50, y_front - 0.10, 0.56)), (0.44, 0.12, 0.09), bevel=0.030)
    # Front upper glowing casement window (clears front steep eave 100% cleanly!)
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_door, Vector((cx + 0.08, y_front, 1.62)), Vector((0, -1, 0)), width=0.44, height=0.36, has_shutters=True, shutter_open_deg=16.0)
    # Right (+X) gable glowing casement window overlooking the yard
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_door, Vector((cx + hx, -0.34, 1.68)), Vector((1, 0, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=15.0)
    # Left (-X) upper glowing casement window above the firewood alcove
    add_medieval_window(bm_wood, bm_glow, bm_iron, bm_door, Vector((cx - hx, -0.34, 1.70)), Vector((-1, 0, 0)), width=0.42, height=0.42, has_shutters=True, shutter_open_deg=15.0)

    # Rustic stone hearth chimney rising near the saltbox peak!
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx + 0.54, cy=y_peak + 0.24, z_bot=2.10, z_mid_step=2.76, z_top=3.62, wx=0.44, wy=0.46, rng=rng)

    parts = [
        ("EP_CobblePlinth", bm_plinth, mat_plinth, False),
        ("EP_Stone", bm_stone, mat_stone, False),
        ("EP_Quoins", bm_quoin, mat_quoin, False),
        ("EP_LimePlaster", bm_lime, mat_lime, False),
        ("EP_AshTimber", bm_wood, mat_ash_wood, False),
        ("EP_DoorWood", bm_door, mat_door_wood, False),
        ("EP_ShingleA", bm_roof_a, mat_roof_a, False),
        ("EP_ShingleB", bm_roof_b, mat_roof_b, False),
        ("EP_RoofMoss", bm_roof_moss, mat_roof_moss, False),
        ("EP_Ridge", bm_ridge, mat_ridge, False),
        ("EP_Moss", bm_moss, mat_moss, True),
        ("EP_MossBright", bm_moss_hi, mat_moss_hi, True),
        ("EP_Firewood", bm_log, mat_log, True),
        ("EP_LogEnds", bm_log_end, mat_log_end, False),
        ("EP_Straw", bm_straw, mat_straw, True),
        ("EP_Iron", bm_iron, mat_iron, True),
        ("EP_Glow", bm_glow, mat_glow, False),
        ("EP_Soot", bm_soot, mat_soot, False),
    ]
    finish_building("bldg_east_pasture_ostal", parts, mobile_target_tris=6500)


# ===========================================================================
# Main Batch Runner
# ===========================================================================

def main():
    builders = [
        ("bldg_village_bakery", build_bldg_village_bakery),
        ("bldg_east_lane_ostal", build_bldg_east_lane_ostal),
        ("bldg_southeast_ostal", build_bldg_southeast_ostal),
        ("bldg_west_pasture_ostal", build_bldg_west_pasture_ostal),
        ("bldg_east_pasture_ostal", build_bldg_east_pasture_ostal),
    ]
    # Optional CLI filter after `--` so individual buildings can be rebuilt fast
    only = set()
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        only = set(sys.argv[idx + 1:])
    for bid, fn in builders:
        if only and bid not in only:
            continue
        print(f"\n=== BUILDING {bid} ===")
        fn()


if __name__ == "__main__":
    main()
