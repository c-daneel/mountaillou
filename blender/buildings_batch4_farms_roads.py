"""
MONTAILLOU TABLETOP RPG — Batch 4: Countryside Farms & Wayside Buildings (Blender 5.2.1)

Sculpts, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for:
  1. bldg_miller_farmhouse     — Miller's Farmhouse (T-shaped ochre manor-farmhouse, terracotta roof, veranda, flour sacks, brick chimney)
  2. bldg_tenant_farm_ostal    — Tenant Farm Ostal (low fieldstone & golden thatch farmhouse, lean-to woodshed, chicken coop, terracotta pot)
  3. bldg_grain_barn           — Grain Barn Cottage (towering timber tithe barn, ajar double doors + hay inside, hoist pulley, louvers, hay bales)
  4. bldg_west_field_farmhouse — West Field Farmhouse (whitewashed stone, Roman barrel-tile roof, olive shutters, arched door, autumn grapevine pergola)
  5. bldg_wayside_west_house   — West Road Wayfarer's Cottage (stone & half-timber, oak-shingle roof, dormer, horse hitching rail & trough, iron lantern)
  6. bldg_wayside_east_house   — East Road Quarryman's House (rough-hewn pale limestone, hipped dark-slate roof, iron-banded door, stone blocks & wheelbarrow)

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
# Shared Countryside Architectural & Prop Helpers (Zero Z-Fighting)
# ---------------------------------------------------------------------------

def finalize_and_export(building_id, parts, mobile_target_tris=6500):
    objs = []
    for name, bm, mat, smooth in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=smooth))
        else:
            bm.free()
    export_and_verify_terrain(building_id, objs, mobile_target_tris=mobile_target_tris)


def add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=0.20, rng=None):
    """Build a solid chamfered foundation plinth at Z=0 with protruding perimeter foundation stones & moss tufts."""
    if rng is None:
        rng = random.Random(13)
    bm_add_chamfer_box(
        bm_plinth,
        Vector((cx, cy, z_plinth * 0.5)),
        (hx * 2.0 + 0.18, hy * 2.0 + 0.18, z_plinth),
        bevel=0.032,
        segs=1,
    )
    nx = max(5, int(hx * 5.2))
    ny = max(4, int(hy * 5.2))
    for sy in (-1.0, 1.0):
        for i in range(nx):
            fx = cx - hx - 0.03 + (2.0 * hx + 0.06) * (i / float(max(1, nx - 1)))
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 0) else bm_quoin,
                Vector((fx, cy + sy * (hy + 0.082), z_plinth * 0.52)),
                (rng.uniform(0.22, 0.34), 0.105, rng.uniform(z_plinth * 0.78, z_plinth * 1.04)),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.016,
            )
    for sx in (-1.0, 1.0):
        for i in range(ny):
            fy = cy - hy + (2.0 * hy) * (i / float(max(1, ny - 1)))
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 1) else bm_quoin,
                Vector((cx + sx * (hx + 0.082), fy, z_plinth * 0.52)),
                (0.105, rng.uniform(0.22, 0.32), rng.uniform(z_plinth * 0.78, z_plinth * 1.04)),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.016,
            )
    if bm_moss is not None:
        for _ in range(5):
            side = rng.randint(0, 3)
            if side == 0:
                mx = cx + rng.uniform(-hx, hx)
                my = cy - hy - rng.uniform(0.08, 0.14)
            elif side == 1:
                mx = cx + rng.uniform(-hx, hx)
                my = cy + hy + rng.uniform(0.08, 0.14)
            elif side == 2:
                mx = cx - hx - rng.uniform(0.08, 0.14)
                my = cy + rng.uniform(-hy, hy)
            else:
                mx = cx + hx + rng.uniform(0.08, 0.14)
                my = cy + rng.uniform(-hy, hy)
            bm_add_chamfer_box(
                bm_moss,
                Vector((mx, my, 0.042)),
                (rng.uniform(0.20, 0.32), rng.uniform(0.14, 0.22), 0.075),
                rot_deg(0, 0, rng.uniform(0, 90)),
                bevel=0.028,
            )


def add_plank_door(
    bm_frame,
    bm_door,
    bm_iron,
    bm_step,
    door_x,
    door_y,
    z_base=0.12,
    door_w=0.76,
    door_h=1.22,
    n_planks=5,
    iron_bands=2,
    has_step=True,
    normal_y=-1.0,
):
    """Build a crisp framed oak plank door with iron strap hinges & ring latch, strictly layered to avoid Z-fighting."""
    ny = float(normal_y)  # -1.0 for front (-Y) wall
    if has_step and bm_step is not None:
        bm_add_chamfer_box(
            bm_step,
            Vector((door_x, door_y + ny * 0.18, max(0.06, z_base * 0.55))),
            (door_w + 0.28, 0.38, max(0.12, z_base * 1.10)),
            bevel=0.016,
        )
    # Outer frame proud by 0.036
    bm_add_chamfer_box(
        bm_frame,
        Vector((door_x, door_y + ny * 0.038, z_base + door_h + 0.045)),
        (door_w + 0.24, 0.105, 0.105),
        bevel=0.010,
    )
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_frame,
            Vector((door_x + sx * (door_w * 0.5 + 0.055), door_y + ny * 0.034, z_base + door_h * 0.5)),
            (0.105, 0.098, door_h),
            bevel=0.010,
        )
    # Recessed vertical beveled planks (+0.020 proud of wall)
    pw = door_w / float(n_planks)
    for pi in range(n_planks):
        px = door_x - door_w * 0.5 + (pi + 0.5) * pw
        bm_add_chamfer_box(
            bm_door,
            Vector((px, door_y + ny * 0.020, z_base + door_h * 0.5)),
            (pw * 0.93, 0.044, door_h - 0.01),
            bevel=0.006,
        )
    # Forged iron strap hinges (+0.050 proud of wall)
    if iron_bands == 3:
        fracs = (0.18, 0.50, 0.82)
        bw = door_w * 0.86
        bx_off = 0.0
    else:
        fracs = (0.24, 0.76)
        bw = door_w * 0.62
        bx_off = -door_w * 0.15
    for fz in fracs:
        hz = z_base + door_h * fz
        bm_add_chamfer_box(
            bm_iron,
            Vector((door_x + bx_off, door_y + ny * 0.050, hz)),
            (bw, 0.020, 0.054),
            bevel=0.004,
        )
        bm_add_cyl_between(
            bm_iron,
            Vector((door_x - door_w * 0.45, door_y + ny * 0.056, hz - 0.04)),
            Vector((door_x - door_w * 0.45, door_y + ny * 0.056, hz + 0.04)),
            0.018,
            segs=8,
        )
    # Iron pull ring handle
    h_pt = Vector((door_x + door_w * 0.32, door_y + ny * 0.054, z_base + door_h * 0.48))
    bm_add_chamfer_box(bm_iron, h_pt, (0.056, 0.022, 0.092), bevel=0.006)
    for rk in range(8):
        a0 = 2.0 * math.pi * rk / 8.0
        a1 = 2.0 * math.pi * (rk + 1) / 8.0
        p0 = h_pt + Vector((math.cos(a0) * 0.040, ny * 0.022, -0.042 + math.sin(a0) * 0.040))
        p1 = h_pt + Vector((math.cos(a1) * 0.040, ny * 0.022, -0.042 + math.sin(a1) * 0.040))
        bm_add_cyl_between(bm_iron, p0, p1, 0.009, segs=6)


def add_burlap_sack(bm_sack, bm_twine, pos, radius=0.20, height=0.40, rot_z_deg=0.0):
    """Sculpt a plump tied burlap flour/grain sack grounded cleanly at pos.z."""
    spos = Vector(pos)
    segs = 10
    prof = [
        (0.00, radius * 0.72),
        (height * 0.22, radius * 1.06),
        (height * 0.50, radius * 0.96),
        (height * 0.74, radius * 0.58),
        (height * 0.84, radius * 0.34),
        (height * 1.00, radius * 0.48),
    ]
    rm = Matrix.Rotation(math.radians(rot_z_deg), 3, "Z")
    rings = []
    for pz, pr in prof:
        rr = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            wob = 1.0 + 0.07 * math.cos(a * 3.0 + pz * 7.0)
            pt = rm @ Vector((math.cos(a) * pr * 1.12 * wob, math.sin(a) * pr * 0.86 * wob, pz))
            rr.append(bm_sack.verts.new(spos + pt))
        rings.append(rr)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_sack.faces.new(list(reversed(rings[0])))
    bm_sack.faces.new(rings[-1])
    if bm_twine is not None:
        tz = height * 0.84
        tr = radius * 0.38
        for k in range(segs):
            a0 = 2.0 * math.pi * k / segs
            a1 = 2.0 * math.pi * (k + 1) / segs
            p0 = spos + rm @ Vector((math.cos(a0) * tr * 1.12, math.sin(a0) * tr * 0.88, tz))
            p1 = spos + rm @ Vector((math.cos(a1) * tr * 1.12, math.sin(a1) * tr * 0.88, tz))
            bm_add_cyl_between(bm_twine, p0, p1, 0.013, segs=6)


def add_hay_bale(bm_hay, bm_twine, center, size=(0.56, 0.36, 0.32), rot_z_deg=0.0):
    """Build a chunky bound golden hay bale with twin dark twine straps."""
    rm = Matrix.Rotation(math.radians(rot_z_deg), 3, "Z")
    c = Vector(center)
    bm_add_chamfer_box(bm_hay, c, size, rm, bevel=0.042, segs=1)
    if bm_twine is not None:
        lx, ly, lz = size
        for sx in (-0.28, 0.28):
            off = rm @ Vector((lx * sx, 0.0, 0.0))
            bm_add_chamfer_box(bm_twine, c + off, (0.022, ly + 0.016, lz + 0.016), rm, bevel=0.005)


def add_window_flowerbox(bm_wood, bm_leaf, bm_flower, center, normal, width=0.46, rng=None):
    """Attach a charming timber window box with foliage & blooms tucked under a window sill."""
    if rng is None:
        rng = random.Random(33)
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix((
        (right.x, n.x, up.x),
        (right.y, n.y, up.y),
        (right.z, n.z, up.z),
    ))
    c = Vector(center) + n * 0.085
    bm_add_chamfer_box(bm_wood, c, (width + 0.08, 0.14, 0.12), rot3, bevel=0.010)
    for i in range(5):
        u = -width * 0.38 + (width * 0.76) * (i / 4.0)
        lp = c + right * u + up * 0.075 + n * rng.uniform(-0.02, 0.03)
        bm_add_chamfer_box(bm_leaf, lp, (0.11, 0.11, 0.095), rot3 @ rot_deg(rng.uniform(-12, 12), 0, rng.uniform(-25, 25)), bevel=0.032)
        if i % 2 == 0 and bm_flower is not None:
            bm_add_chamfer_box(bm_flower, lp + up * 0.045 + n * 0.02, (0.055, 0.055, 0.055), rot3, bevel=0.020)


def add_pitched_roof_y_clipped(
    bm_roof_a,
    bm_roof_b,
    bm_ridge,
    bm_wood,
    cx,
    y_front,
    y_eave_join,
    half_span_x,
    z_eave,
    z_peak,
    overhang_x=0.20,
    overhang_y=0.22,
    courses=7,
    shingles_per_row=9,
    shingle_thick=0.028,
    seed=21,
):
    """
    Build a watertight cross-gable roof (ridge along Y) projecting toward -Y and joining
    cleanly into an X-ridge main roof along y_eave_join (with exact 45-degree valley clipping!).
    """
    rng = random.Random(seed)
    dx_half = half_span_x + overhang_x
    rise = z_peak - z_eave
    run = half_span_x
    slope_ang = math.atan2(rise, run)
    z_eave_tip = z_eave - overhang_x * (rise / run)
    slope_len = math.hypot(dx_half, z_peak - z_eave_tip)

    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang_x * (rise / run)

    y_min_tip = y_front - overhang_y
    # Solid sloped sheathing clipped to valley at each side
    sheath_thick = 0.068
    for sx in (-1.0, 1.0):
        # Valley line: at x=cx (ridge) extends to y_eave_join + half_span_x; at x=cx+sx*dx_half extends to y_eave_join - overhang_x
        y_top_end = y_eave_join + half_span_x * 0.92
        y_bot_end = y_eave_join - 0.04
        # Build exact trapezoidal sheathing slab in BMesh
        ry = sx * slope_ang
        rmat = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        p_t0 = Vector((cx, y_min_tip, z_peak))
        p_t1 = Vector((cx, y_top_end, z_peak))
        p_b0 = Vector((cx + sx * dx_half, y_min_tip, z_eave_tip))
        p_b1 = Vector((cx + sx * dx_half, y_bot_end, z_eave_tip))
        off = -n_out * sheath_thick
        top_quad = [bm_wood.verts.new(p) for p in (p_t0, p_t1, p_b1, p_b0)]
        bot_quad = [bm_wood.verts.new(p + off) for p in (p_t0, p_t1, p_b1, p_b0)]
        if sx > 0:
            bm_wood.faces.new(top_quad)
            bm_wood.faces.new(list(reversed(bot_quad)))
            for i in range(4):
                ni = (i + 1) % 4
                bm_wood.faces.new((top_quad[ni], top_quad[i], bot_quad[i], bot_quad[ni]))
        else:
            bm_wood.faces.new(list(reversed(top_quad)))
            bm_wood.faces.new(bot_quad)
            for i in range(4):
                ni = (i + 1) % 4
                bm_wood.faces.new((top_quad[i], top_quad[ni], bot_quad[ni], bot_quad[i]))

        # Front gable bargeboard
        bm_add_beam_between(
            bm_wood,
            Vector((cx, y_min_tip + 0.03, z_peak - 0.045)),
            Vector((cx + sx * (dx_half + 0.02), y_min_tip + 0.03, z_eave_tip - 0.055)),
            0.052,
            0.100,
            bevel=0.008,
        )

    # Shingle courses clipped cleanly at the valley line!
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    max_y_span = (y_eave_join + half_span_x) - y_min_tip
    base_sh_w = max_y_span / float(shingles_per_row)

    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat_base = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0.0, -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            dist_from_peak = frac_down * slope_len
            # Exact valley Y limit at this horizontal distance from ridge
            x_dist = dist_from_peak * math.cos(slope_ang)
            y_valley = y_eave_join + max(-0.04, half_span_x - x_dist) + 0.05
            step_lift = 0.014 + 0.005 * (ci % 2)
            tilt_extra = -sx * math.radians(3.2)
            rmat_c = Matrix.Rotation(ry + tilt_extra, 3, "Y")

            stagger = (0.5 * base_sh_w) if (ci % 2 == 1) else 0.0
            for si in range(shingles_per_row + 2):
                y0 = y_min_tip - stagger + si * base_sh_w
                y1 = y0 + base_sh_w
                cy0 = max(y_min_tip, y0)
                cy1 = min(y_valley, y1)
                sw = cy1 - cy0
                if sw < 0.055:
                    continue
                sh_y = 0.5 * (cy0 + cy1)
                base_pt = Vector((cx, sh_y, z_peak)) + down_dir * dist_from_peak
                center = base_pt + n_out * (step_lift + rng.uniform(-0.003, 0.007))
                target_bm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(
                    target_bm,
                    center,
                    (sh_len, sw * 0.94, shingle_thick),
                    rmat_c,
                    bevel=0.006,
                    segs=1,
                )

    # Ridge cap tiles along Y from y_min_tip back into the main roof slope
    y_ridge_end = y_eave_join + half_span_x * 0.96
    n_ridge = max(6, int((y_ridge_end - y_min_tip) * 5.2))
    r_step = (y_ridge_end - y_min_tip) / float(n_ridge)
    for ri in range(n_ridge):
        ry_pos = y_min_tip + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((cx, ry_pos, z_peak + 0.056 + 0.005 * (ri % 2))),
            (0.20, r_step * 0.96, 0.092),
            Matrix.Rotation(rng.uniform(-0.02, 0.02), 3, "X"),
            bevel=0.024,
            segs=1,
        )


def add_thatch_roof(
    bm_thatch_a,
    bm_thatch_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_len_x,
    half_span_y,
    z_eave,
    z_peak,
    overhang_x=0.28,
    overhang_y=0.30,
    tiers=5,
    seed=41,
):
    """Build a thick, sculpted, cozy golden medieval thatch roof with layered organic bundles & braided ridge."""
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)
    z_eave_tip = z_eave - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_peak - z_eave_tip)

    z_eave = z_eave + 0.06
    z_peak = z_peak + 0.06
    z_eave_tip = z_eave - overhang_y * (rise / run)

    # 1. Thick solid watertight thatch inner core (generous depth so eaves look soft & deep!)
    core_thick = 0.165
    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_thatch_b,
            Vector((cx, mid_y, mid_z)) + n_out * 0.015,
            (dx_half * 2.02, slope_len + 0.08, core_thick),
            rmat,
            bevel=0.055,
            segs=1,
        )
        # Exposed eave pole rafters tucked underneath
        for i in range(7):
            rx_pos = cx - dx_half + 0.14 + (dx_half * 2.0 - 0.28) * (i / 6.0)
            bm_add_cyl_between(
                bm_wood,
                Vector((rx_pos, cy + sy * (half_span_y * 0.72), z_eave + 0.06)),
                Vector((rx_pos, cy + sy * (dy_half - 0.04), z_eave_tip - 0.09)),
                0.036,
                0.030,
                segs=7,
            )

    # 2. Overlapping sculpted layered straw-bundle tiers (thick, slightly rounded pillows!)
    bundles_per_row = max(9, int(dx_half * 6.8))
    b_w = (dx_half * 2.06) / float(bundles_per_row)
    tier_step = slope_len / float(tiers)
    tier_len = tier_step * 1.32

    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat_base = Matrix.Rotation(rx, 3, "X")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()

        for ti in range(tiers):
            frac_down = 1.0 - (ti + 0.5) / float(tiers)
            dist_from_peak = frac_down * slope_len
            tilt = sy * math.radians(4.2)
            rmat_t = Matrix.Rotation(rx + tilt, 3, "X")
            stagger = (0.45 * b_w) if (ti % 2 == 1) else 0.0
            for bi in range(bundles_per_row + 1):
                x0 = -dx_half * 1.03 - stagger + bi * b_w
                x1 = x0 + b_w
                cx0 = max(-dx_half * 1.03, x0)
                cx1 = min(dx_half * 1.03, x1)
                sw = cx1 - cx0
                if sw < 0.07:
                    continue
                bx = cx + 0.5 * (cx0 + cx1)
                # Subtle organic eave sag/wave
                wave = 0.018 * math.sin(bx * 3.4 + ti * 1.7)
                pt = Vector((bx, cy, z_peak)) + down_dir * dist_from_peak + n_out * (0.095 + wave + rng.uniform(-0.008, 0.012))
                thick = 0.095 + (0.025 if ti == 0 else 0.0)
                t_bm = bm_thatch_a if ((bi + ti) % 2 == 0) else bm_thatch_b
                bm_add_chamfer_box(
                    t_bm,
                    pt,
                    (sw * 1.04, tier_len, thick),
                    rmat_t @ Matrix.Rotation(rng.uniform(-0.04, 0.04), 3, "Y"),
                    bevel=0.036,
                    segs=1,
                )

    # 3. Thick rounded braided thatch ridge bolster + rustic hazel cross-spar pins!
    n_ridge = max(8, int(dx_half * 5.2))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        rx_pos = cx - dx_half * 1.02 + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((rx_pos, cy, z_peak + 0.125 + 0.010 * math.sin(ri * 1.3))),
            (r_step * 1.08, 0.34, 0.165),
            rot_deg(0, rng.uniform(-2, 2), 0),
            bevel=0.062,
            segs=1,
        )
    # Crossed wooden ridge spars pinning the thatch comb
    for xi in range(5):
        px = cx - dx_half * 0.78 + (dx_half * 1.56) * (xi / 4.0)
        bm_add_cyl_between(bm_wood, Vector((px, cy - 0.22, z_peak + 0.03)), Vector((px, cy + 0.14, z_peak + 0.24)), 0.020, segs=6)
        bm_add_cyl_between(bm_wood, Vector((px, cy + 0.22, z_peak + 0.03)), Vector((px, cy - 0.14, z_peak + 0.24)), 0.020, segs=6)


def add_roman_barrel_tile_roof(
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
    overhang_y=0.26,
    n_cols=15,
    seed=55,
):
    """Build a sunlit southern-Pyrenean curved red-orange Roman barrel-tile (imbrex) roof!"""
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)
    z_eave_tip = z_eave - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_peak - z_eave_tip)

    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang_y * (rise / run)

    # 1. Timber sheathing + terracotta pan-tile deck beneath the curved barrels
    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * 0.042,
            (dx_half * 2.0 - 0.04, slope_len + 0.04, 0.068),
            rmat,
            bevel=0.008,
        )
        bm_add_chamfer_box(
            bm_tile_b,
            Vector((cx, mid_y, mid_z)) + n_out * 0.010,
            (dx_half * 2.02, slope_len + 0.05, 0.036),
            rmat,
            bevel=0.006,
        )
        # Exposed eave rafter tails
        for i in range(8):
            tx = cx - dx_half + 0.12 + (dx_half * 2.0 - 0.24) * (i / 7.0)
            bm_add_beam_between(
                bm_wood,
                Vector((tx, cy + sy * (half_span_y * 0.68), z_eave + (z_peak - z_eave) * 0.25 - 0.08)),
                Vector((tx, cy + sy * (dy_half + 0.04), z_eave_tip - 0.075)),
                0.058,
                0.064,
            )

    # 2. Sculpted overlapping segmented Roman barrel-tile columns running ridge-to-eave!
    col_step = (dx_half * 2.00) / float(n_cols)
    tile_r = col_step * 0.44
    n_tiers = 5
    tier_len = slope_len / float(n_tiers)

    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()

        for ci in range(n_cols):
            tx = cx - dx_half + (ci + 0.5) * col_step
            for ti in range(n_tiers):
                d0 = ti * tier_len
                d1 = (ti + 1) * tier_len + 0.035
                p0 = Vector((tx, cy, z_peak)) + down_dir * d0 + n_out * (0.034 + 0.006 * (ti % 2))
                p1 = Vector((tx, cy, z_peak)) + down_dir * d1 + n_out * (0.042 + 0.006 * (ti % 2))
                t_bm = bm_tile_a if ((ci + ti + rng.randint(0, 1)) % 2 == 0) else bm_tile_b
                bm_add_cyl_between(t_bm, p0, p1, tile_r * 0.88, tile_r * 1.04, segs=8, cap=True)

    # 3. Bold curved cylindrical terracotta ridge cap tiles along X!
    n_ridge = max(9, int(dx_half * 5.8))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        x0 = cx - dx_half * 1.02 + ri * r_step
        x1 = x0 + r_step * 1.06
        bm_add_cyl_between(
            bm_ridge,
            Vector((x0, cy, z_peak + 0.068)),
            Vector((x1, cy, z_peak + 0.072)),
            0.095,
            0.106,
            segs=9,
            cap=True,
        )


def add_hipped_slate_roof(
    bm_slate_a,
    bm_slate_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_x,
    half_y,
    z_eave,
    z_peak,
    overhang=0.24,
    courses=7,
    seed=61,
):
    """
    Build a watertight 4-sided medieval hipped dark-slate roof (equal pitch on all 4 sides,
    ridge along X when half_x > half_y) with trapezoidal/triangular shingle courses and hip ridge caps!
    """
    rng = random.Random(seed)
    ex = half_x + overhang
    ey = half_y + overhang
    # Ensure ridge runs along X cleanly
    ridge_hx = max(0.18, ex - ey)
    rise = z_peak - z_eave
    run = half_y
    slope_ratio = rise / run
    slope_ang = math.atan2(rise, run)
    z_eave_tip = z_eave - overhang * slope_ratio

    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang * slope_ratio
    slope_len = math.hypot(ey, z_peak - z_eave_tip)

    # 1. Solid watertight hipped timber sheathing shell (closed 6-vertex hip frustum + soffit box)
    v_fl = bm_wood.verts.new(Vector((cx - ex, cy - ey, z_eave_tip - 0.05)))
    v_fr = bm_wood.verts.new(Vector((cx + ex, cy - ey, z_eave_tip - 0.05)))
    v_br = bm_wood.verts.new(Vector((cx + ex, cy + ey, z_eave_tip - 0.05)))
    v_bl = bm_wood.verts.new(Vector((cx - ex, cy + ey, z_eave_tip - 0.05)))
    v_rl = bm_wood.verts.new(Vector((cx - ridge_hx, cy, z_peak - 0.02)))
    v_rr = bm_wood.verts.new(Vector((cx + ridge_hx, cy, z_peak - 0.02)))
    bm_wood.faces.new((v_fl, v_fr, v_rr, v_rl))  # front slope
    bm_wood.faces.new((v_br, v_bl, v_rl, v_rr))  # back slope
    bm_wood.faces.new((v_bl, v_fl, v_rl))        # left hip
    bm_wood.faces.new((v_fr, v_br, v_rr))        # right hip
    bm_wood.faces.new((v_bl, v_br, v_fr, v_fl))  # bottom eave soffit

    # Eave fascia trim beams around all 4 eaves
    bm_add_chamfer_box(bm_wood, Vector((cx, cy - ey + 0.04, z_eave_tip - 0.06)), (ex * 2.0, 0.08, 0.085), bevel=0.008)
    bm_add_chamfer_box(bm_wood, Vector((cx, cy + ey - 0.04, z_eave_tip - 0.06)), (ex * 2.0, 0.08, 0.085), bevel=0.008)
    bm_add_chamfer_box(bm_wood, Vector((cx - ex + 0.04, cy, z_eave_tip - 0.06)), (0.08, ey * 2.0, 0.085), bevel=0.008)
    bm_add_chamfer_box(bm_wood, Vector((cx + ex - 0.04, cy, z_eave_tip - 0.06)), (0.08, ey * 2.0, 0.085), bevel=0.008)

    # 2. Front (-Y) and Back (+Y) trapezoidal slate shingle courses
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    base_sh_w = 0.25

    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat_base = Matrix.Rotation(rx, 3, "X")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            dist_from_peak = frac_down * slope_len
            cur_hx = ridge_hx + (ex - ridge_hx) * frac_down
            n_row = max(2, int(math.ceil((cur_hx * 2.0) / base_sh_w)))
            sw = (cur_hx * 2.0) / float(n_row)
            rmat_c = Matrix.Rotation(rx + sy * math.radians(3.0), 3, "X")
            step_lift = 0.016 + 0.005 * (ci % 2)
            for si in range(n_row):
                sh_x = cx - cur_hx + (si + 0.5) * sw
                pt = Vector((sh_x, cy, z_peak)) + down_dir * dist_from_peak + n_out * (step_lift + rng.uniform(-0.003, 0.006))
                t_bm = bm_slate_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_slate_b
                bm_add_chamfer_box(t_bm, pt, (sw * 0.93, sh_len, 0.028), rmat_c, bevel=0.005)

    # 3. Left (-X) and Right (+X) triangular hip slate shingle courses
    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat_base = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0.0, -math.sin(slope_ang))).normalized()
        ridge_x = cx + sx * ridge_hx

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            dist_from_peak = frac_down * slope_len
            cur_hy = max(0.11, ey * frac_down)
            n_row = max(1, int(math.ceil((cur_hy * 2.0) / base_sh_w)))
            sw = (cur_hy * 2.0) / float(n_row)
            rmat_c = Matrix.Rotation(ry - sx * math.radians(3.0), 3, "Y")
            step_lift = 0.016 + 0.005 * (ci % 2)
            for si in range(n_row):
                sh_y = cy - cur_hy + (si + 0.5) * sw
                pt = Vector((ridge_x, sh_y, z_peak)) + down_dir * dist_from_peak + n_out * (step_lift + rng.uniform(-0.003, 0.006))
                t_bm = bm_slate_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_slate_b
                bm_add_chamfer_box(t_bm, pt, (sh_len, sw * 0.93, 0.028), rmat_c, bevel=0.005)

    # 4. Sculpted hip-ridge cap tiles along all 4 diagonal hip edges + central X peak ridge!
    for sx in (-1.0, 1.0):
        p_top = Vector((cx + sx * ridge_hx, cy, z_peak + 0.032))
        for sy in (-1.0, 1.0):
            p_bot = Vector((cx + sx * ex, cy + sy * ey, z_eave_tip + 0.024))
            n_hip = 7
            for hi in range(n_hip):
                t0 = hi / float(n_hip)
                t1 = (hi + 1.05) / float(n_hip)
                bm_add_beam_between(
                    bm_ridge,
                    p_top.lerp(p_bot, t0),
                    p_top.lerp(p_bot, min(1.0, t1)),
                    0.125,
                    0.072,
                    bevel=0.016,
                )
    # Central peak ridge caps
    n_pk = max(3, int(ridge_hx * 9.0))
    r_step = (ridge_hx * 2.10) / float(n_pk)
    for ri in range(n_pk):
        rx_pos = cx - ridge_hx * 1.05 + (ri + 0.5) * r_step
        bm_add_chamfer_box(bm_ridge, Vector((rx_pos, cy, z_peak + 0.056)), (r_step * 0.96, 0.19, 0.088), bevel=0.022)


# ===========================================================================
# 1. BLDG_MILLER_FARMHOUSE — Miller's Farmhouse (~3.5 x 3.0, H ~3.85)
# ===========================================================================

def build_miller_farmhouse():
    clear_scene()
    rng = random.Random(401)

    mat_plinth = make_pbr_mat("MF_Plinth", "#7b7263", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("MF_Stone", "#8f8574", roughness=0.85, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("MF_Quoin", "#a59b88", roughness=0.82, mobile_mat_type=0)
    mat_ochre = make_pbr_mat("MF_OchrePlaster", "#d6ae66", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("MF_Oak", "#493423", roughness=0.80, mobile_mat_type=0)
    mat_porch = make_pbr_mat("MF_PorchWood", "#664a32", roughness=0.80, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("MF_Shutter", "#6e3828", roughness=0.78, mobile_mat_type=0)
    mat_terra_a = make_pbr_mat("MF_TerraA", "#a94b33", roughness=0.78, mobile_mat_type=0)
    mat_terra_b = make_pbr_mat("MF_TerraB", "#913d29", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("MF_Ridge", "#b85a3d", roughness=0.80, mobile_mat_type=0)
    mat_brick = make_pbr_mat("MF_Brick", "#8c4030", roughness=0.86, mobile_mat_type=0)
    mat_brick_lt = make_pbr_mat("MF_BrickLt", "#a0503d", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("MF_Iron", "#2b2d31", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("MF_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.4, mobile_mat_type=3)
    mat_burlap = make_pbr_mat("MF_Burlap", "#cbb892", roughness=0.88, mobile_mat_type=0)
    mat_burlap_d = make_pbr_mat("MF_BurlapD", "#b19c76", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("MF_Soot", "#1f1d1c", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("MF_Moss", "#506039", roughness=0.88, mobile_mat_type=0)
    mat_flower = make_pbr_mat("MF_Flower", "#c94c38", roughness=0.78, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_ochre = bmesh.new()
    bm_oak = bmesh.new()
    bm_porch = bmesh.new()
    bm_shutter = bmesh.new()
    bm_terra_a = bmesh.new()
    bm_terra_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_brick = bmesh.new()
    bm_brick_lt = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_burlap = bmesh.new()
    bm_burlap_d = bmesh.new()
    bm_soot = bmesh.new()
    bm_moss = bmesh.new()
    bm_flower = bmesh.new()

    # Main broad 2-story wing (ridge along X)
    cx, cy = 0.0, 0.18
    hx, hy = 1.46, 0.90  # X: -1.46..1.46, Y: -0.72..1.08
    z_plinth = 0.24
    z_mid = 1.32
    z_eave = 2.26
    z_peak = 3.34  # rise=1.08, run=0.90 -> pitch=1.20

    # Front projecting cross-gable wing on right side (ridge along Y)
    gx_min, gx_max = 0.02, 1.44
    gcx = 0.5 * (gx_min + gx_max)   # 0.73
    ghx = 0.5 * (gx_max - gx_min)   # 0.71
    gy_front = -1.36
    g_z_peak = z_eave + ghx * 1.20  # 3.112 (matches exact main roof pitch!)

    # 1. Grounded Sandstone Plinth wrapping both the main wing and projecting front cross-gable!
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)
    bm_add_chamfer_box(
        bm_plinth,
        Vector((gcx, 0.5 * (gy_front + cy), z_plinth * 0.5)),
        (ghx * 2.0 + 0.18, (cy - gy_front) + 0.14, z_plinth),
        bevel=0.030,
    )

    # 2. Warm Golden-Ochre Plaster Walls (Main Wing + Projecting Cross-Gable Wing)
    bm_add_gable_prism(bm_ochre, cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="X")
    bm_add_gable_prism(bm_ochre, gx_min, gx_max, gy_front, cy + 0.02, z_plinth, z_eave, g_z_peak, ridge_axis="Y")

    # Corner limestone quoins on lower ground story + horizontal oak stringcourse & timber framing!
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_mid, courses=5, q_len=0.25, q_short=0.13, q_thick=0.030, rng=rng)
    add_corner_quoins(bm_quoin, gcx, 0.5 * (gy_front + (cy - hy)), ghx, 0.5 * ((cy - hy) - gy_front), z_plinth, z_mid, courses=5, q_len=0.23, q_short=0.12, q_thick=0.030, rng=rng)

    # Oak belt-course timber beam at 2nd floor + upper half-timber studs & braces
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy + 0.018), z_mid)), (hx * 2.0 + 0.10, 0.095, 0.105), bevel=0.010)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx + 0.018), cy, z_mid)), (0.095, hy * 2.0 + 0.10, 0.105), bevel=0.010)
    # Cross-gable belt-course & front gable timber chevron framing
    bm_add_chamfer_box(bm_oak, Vector((gcx, gy_front - 0.018, z_mid)), (ghx * 2.0 + 0.10, 0.095, 0.105), bevel=0.010)
    bm_add_chamfer_box(bm_oak, Vector((gcx, gy_front - 0.018, z_eave - 0.05)), (ghx * 2.0 + 0.08, 0.085, 0.090), bevel=0.008)
    for xp in (gx_min, gcx, gx_max):
        bm_add_chamfer_box(bm_oak, Vector((xp, gy_front - 0.016, 0.5 * (z_mid + z_eave))), (0.082, 0.068, z_eave - z_mid), bevel=0.008)
    # Front cross-gable triangle decorative king-post & struts
    bm_add_beam_between(bm_oak, Vector((gcx, gy_front - 0.018, z_eave - 0.04)), Vector((gcx, gy_front - 0.018, g_z_peak - 0.08)), 0.064, 0.072)
    for sx in (-1.0, 1.0):
        bm_add_beam_between(bm_oak, Vector((gcx, gy_front - 0.018, z_eave + 0.08)), Vector((gcx + sx * ghx * 0.58, gy_front - 0.018, z_eave + (g_z_peak - z_eave) * 0.44)), 0.056, 0.062)
    # Side & back upper timber studs
    for sx in (-1.0, 1.0):
        wx = cx + sx * (hx + 0.016)
        for yp in (cy - hy, cy, cy + hy):
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_mid + z_eave - 0.06))), (0.068, 0.082, z_eave - z_mid - 0.06), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.04)), Vector((wx, cy, z_peak - 0.08)), 0.064, 0.074)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave + 0.42)), (0.068, hy * 1.15, 0.075), bevel=0.008)
    # Back (+Y) upper timber studs
    for xp in (cx - hx, cx - hx * 0.48, cx, cx + hx * 0.48, cx + hx):
        bm_add_chamfer_box(bm_oak, Vector((xp, cy + hy + 0.016, 0.5 * (z_mid + z_eave - 0.06))), (0.082, 0.068, z_eave - z_mid - 0.06), bevel=0.008)

    # 3. Cross-Gabled (T-Shaped) Red Terracotta Tile Roof!
    add_pitched_shingled_roof(
        bm_terra_a, bm_terra_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_len_x=hx, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.22,
        courses=8, shingles_per_row=14, shingle_thick=0.028, seed=401,
    )
    add_pitched_roof_y_clipped(
        bm_terra_a, bm_terra_b, bm_ridge, bm_oak,
        cx=gcx, y_front=gy_front, y_eave_join=cy - hy,
        half_span_x=ghx, z_eave=z_eave, z_peak=g_z_peak,
        overhang_x=0.18, overhang_y=0.22,
        courses=7, shingles_per_row=9, shingle_thick=0.028, seed=402,
    )

    # 4. Timber Front Veranda Porch with Railings, Steps & Terracotta Lean-To Roof!
    # Spans front-left recess: X in [-1.46, 0.02], Y in [-1.40, -0.72]
    px0, px1 = -1.46, 0.02
    py_front = -1.38
    py_back = cy - hy  # -0.72
    p_deck_z = 0.26
    # Stone pier footings + raised veranda timber deck
    bm_add_chamfer_box(bm_plinth, Vector((0.5 * (px0 + px1), 0.5 * (py_front + py_back), p_deck_z * 0.42)), (px1 - px0 + 0.08, py_back - py_front + 0.06, p_deck_z * 0.84), bevel=0.020)
    bm_add_chamfer_box(bm_porch, Vector((0.5 * (px0 + px1), 0.5 * (py_front + py_back), p_deck_z)), (px1 - px0 + 0.10, py_back - py_front + 0.12, 0.065), bevel=0.008)
    # 2 broad wooden entry steps centered around x = -0.68
    step_x = -0.68
    bm_add_chamfer_box(bm_porch, Vector((step_x, py_front - 0.14, 0.15)), (0.76, 0.22, 0.08), bevel=0.008)
    bm_add_chamfer_box(bm_porch, Vector((step_x, py_front - 0.28, 0.055)), (0.80, 0.22, 0.11), bevel=0.008)
    # Veranda corner & mid posts with chamfered bases and knee braces
    p_top_z = 1.48
    post_xs = [px0 + 0.06, -1.04, -0.32]
    for post_x in post_xs:
        bm_add_chamfer_box(bm_oak, Vector((post_x, py_front + 0.04, 0.5 * (p_deck_z + p_top_z))), (0.095, 0.095, p_top_z - p_deck_z), bevel=0.010)
        bm_add_chamfer_box(bm_quoin, Vector((post_x, py_front + 0.04, p_deck_z + 0.06)), (0.14, 0.14, 0.11), bevel=0.012)
        bm_add_beam_between(bm_oak, Vector((post_x, py_front + 0.04, p_top_z - 0.26)), Vector((post_x, py_front + 0.34, p_top_z - 0.03)), 0.055, 0.060)
    # Veranda front header beam
    bm_add_chamfer_box(bm_oak, Vector((0.5 * (px0 + px1), py_front + 0.04, p_top_z)), (px1 - px0 + 0.14, 0.105, 0.105), bevel=0.010)
    # Veranda railings & balusters (left side + left-front section + right-front section, leaving steps open!)
    rail_z = p_deck_z + 0.52
    # Left end railing
    bm_add_chamfer_box(bm_oak, Vector((px0 + 0.06, 0.5 * (py_front + py_back), rail_z)), (0.065, py_back - py_front, 0.055), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((px0 + 0.06, 0.5 * (py_front + py_back), p_deck_z + 0.12)), (0.052, py_back - py_front, 0.045), bevel=0.005)
    for bi in range(4):
        by = py_front + 0.16 + (py_back - py_front - 0.28) * (bi / 3.0)
        bm_add_chamfer_box(bm_porch, Vector((px0 + 0.06, by, 0.5 * (p_deck_z + 0.12 + rail_z))), (0.036, 0.036, rail_z - (p_deck_z + 0.12)), bevel=0.004)
    # Front-left railing bay (px0+0.06 .. -1.04) & front-right railing bay (-0.32 .. px1)
    for xa, xb in [(px0 + 0.06, -1.04), (-0.32, px1 - 0.02)]:
        bm_add_chamfer_box(bm_oak, Vector((0.5 * (xa + xb), py_front + 0.04, rail_z)), (xb - xa, 0.065, 0.055), bevel=0.006)
        bm_add_chamfer_box(bm_oak, Vector((0.5 * (xa + xb), py_front + 0.04, p_deck_z + 0.12)), (xb - xa, 0.052, 0.045), bevel=0.005)
        for bi in range(3):
            bx = xa + 0.08 + (xb - xa - 0.16) * (bi / 2.0)
            bm_add_chamfer_box(bm_porch, Vector((bx, py_front + 0.04, 0.5 * (p_deck_z + 0.12 + rail_z))), (0.036, 0.036, rail_z - (p_deck_z + 0.12)), bevel=0.004)

    # Sloped terracotta veranda porch roof!
    vr_y0, vr_y1 = py_back - 0.02, py_front - 0.16
    vr_z0, vr_z1 = 1.68, 1.42
    vr_ang = math.atan2(vr_z0 - vr_z1, vr_y0 - vr_y1)
    vr_rm = Matrix.Rotation(vr_ang, 3, "X")
    vr_nrm = vr_rm @ Vector((0, 0, 1))
    vr_len = math.hypot(vr_y0 - vr_y1, vr_z0 - vr_z1)
    vr_mid = Vector((0.5 * (px0 + px1) - 0.04, 0.5 * (vr_y0 + vr_y1), 0.5 * (vr_z0 + vr_z1)))
    bm_add_chamfer_box(bm_oak, vr_mid - vr_nrm * 0.032, ((px1 - px0) + 0.22, vr_len, 0.054), vr_rm, bevel=0.008)
    for ti in range(7):
        tx = px0 - 0.06 + (px1 - px0 + 0.08) * (ti / 6.0)
        for tr in range(3):
            fd = 0.18 + tr * 0.31
            pt = Vector((tx, vr_y0 + (vr_y1 - vr_y0) * fd, vr_z0 + (vr_z1 - vr_z0) * fd)) + vr_nrm * (0.018 + 0.006 * (2 - tr))
            bm_add_chamfer_box(bm_terra_a if ((ti + tr) % 2 == 0) else bm_terra_b, pt, (0.24, vr_len * 0.36, 0.026), vr_rm, bevel=0.005)

    # 5. Tall Stepped Red-Brick Hearth Chimney on Left (-X) Gable with Twin Clay Pots!
    chim_x, chim_y = cx - hx - 0.18, cy + 0.16
    add_stone_chimney(bm_brick, bm_brick_lt, bm_soot, chim_x, chim_y, z_bot=0.0, z_mid_step=1.74, z_top=3.62, wx=0.48, wy=0.58, rng=rng)
    # Stone chimney shoulder weathering cap + twin terracotta chimney pots!
    bm_add_chamfer_box(bm_quoin, Vector((chim_x, chim_y, 3.63)), (0.58, 0.68, 0.065), bevel=0.012)
    for py_off in (-0.12, 0.12):
        bm_add_cyl_between(bm_terra_a, Vector((chim_x, chim_y + py_off, 3.65)), Vector((chim_x, chim_y + py_off, 3.88)), 0.085, 0.068, segs=10)
        bm_add_cyl_between(bm_terra_b, Vector((chim_x, chim_y + py_off, 3.84)), Vector((chim_x, chim_y + py_off, 3.90)), 0.074, 0.082, segs=10)

    # 6. Recessed Heavy Plank Door (under veranda) & Warm Glowing Shuttered Windows + Flowerboxes!
    add_plank_door(bm_oak, bm_porch, bm_iron, None, door_x=-0.68, door_y=py_back, z_base=p_deck_z + 0.02, door_w=0.72, door_h=1.18, has_step=False)

    # Windows on front cross-gable (lower & upper), veranda upper wall, right side, and back!
    win_specs = [
        (Vector((gcx, gy_front, 0.84)), Vector((0, -1, 0)), 0.48, 0.50, True),
        (Vector((gcx, gy_front, 1.80)), Vector((0, -1, 0)), 0.44, 0.46, True),
        (Vector((-0.74, py_back, 1.94)), Vector((0, -1, 0)), 0.42, 0.30, False),
        (Vector((cx + hx, cy + 0.18, 0.84)), Vector((1, 0, 0)), 0.46, 0.48, True),
        (Vector((cx + hx, cy + 0.18, 1.78)), Vector((1, 0, 0)), 0.42, 0.44, True),
        (Vector((cx - 0.55, cy + hy, 0.86)), Vector((0, 1, 0)), 0.46, 0.48, True),
        (Vector((cx + 0.55, cy + hy, 1.66)), Vector((0, 1, 0)), 0.44, 0.40, True),
    ]
    for wpos, wnrm, ww, wh, has_sh in win_specs:
        add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, wpos, wnrm, width=ww, height=wh, has_shutters=has_sh, shutter_open_deg=14.0)
    # Charming flowerboxes under front cross-gable lower window & right window
    add_window_flowerbox(bm_oak, bm_moss, bm_flower, Vector((gcx, gy_front, 0.50)), Vector((0, -1, 0)), width=0.46, rng=rng)
    add_window_flowerbox(bm_oak, bm_moss, bm_flower, Vector((cx + hx, cy + 0.18, 0.52)), Vector((1, 0, 0)), width=0.44, rng=rng)

    # 7. Stacked Plump Burlap Flour Sacks on & beside the Veranda + Wooden Rain Barrel!
    add_burlap_sack(bm_burlap, bm_oak, Vector((-1.22, py_back - 0.24, p_deck_z + 0.03)), radius=0.18, height=0.38, rot_z_deg=14.0)
    add_burlap_sack(bm_burlap_d, bm_oak, Vector((-1.26, py_front - 0.22, 0.0)), radius=0.20, height=0.42, rot_z_deg=-18.0)
    add_burlap_sack(bm_burlap, bm_oak, Vector((-1.00, py_front - 0.34, 0.0)), radius=0.18, height=0.36, rot_z_deg=26.0)
    add_burlap_sack(bm_burlap_d, bm_oak, Vector((0.20, gy_front - 0.24, 0.0)), radius=0.19, height=0.40, rot_z_deg=8.0)
    add_wooden_barrel(bm_porch, bm_iron, None, Vector((1.22, gy_front - 0.24, 0.0)), radius=0.19, height=0.44)

    parts = [
        ("MF_Plinth", bm_plinth, mat_plinth, False),
        ("MF_Stone", bm_stone, mat_stone, False),
        ("MF_Quoins", bm_quoin, mat_quoin, False),
        ("MF_OchrePlaster", bm_ochre, mat_ochre, False),
        ("MF_Oak", bm_oak, mat_oak, False),
        ("MF_PorchWood", bm_porch, mat_porch, False),
        ("MF_Shutters", bm_shutter, mat_shutter, False),
        ("MF_TerraA", bm_terra_a, mat_terra_a, False),
        ("MF_TerraB", bm_terra_b, mat_terra_b, False),
        ("MF_Ridge", bm_ridge, mat_ridge, False),
        ("MF_Brick", bm_brick, mat_brick, False),
        ("MF_BrickLt", bm_brick_lt, mat_brick_lt, False),
        ("MF_Iron", bm_iron, mat_iron, True),
        ("MF_Glow", bm_glow, mat_glow, False),
        ("MF_Burlap", bm_burlap, mat_burlap, True),
        ("MF_BurlapD", bm_burlap_d, mat_burlap_d, True),
        ("MF_Soot", bm_soot, mat_soot, False),
        ("MF_Moss", bm_moss, mat_moss, True),
        ("MF_Flower", bm_flower, mat_flower, True),
    ]
    finalize_and_export("bldg_miller_farmhouse", parts, mobile_target_tris=6500)


# ===========================================================================
# 2. BLDG_TENANT_FARM_OSTAL — Tenant Farm Ostal (~3.6 x 2.3, H ~2.85)
# ===========================================================================

def build_tenant_farm_ostal():
    clear_scene()
    rng = random.Random(402)

    mat_plinth = make_pbr_mat("TFO_Plinth", "#5e5a50", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("TFO_Stone", "#7b7468", roughness=0.88, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("TFO_Quoin", "#90887a", roughness=0.84, mobile_mat_type=0)
    mat_thatch_a = make_pbr_mat("TFO_ThatchA", "#caa558", roughness=0.88, mobile_mat_type=0)
    mat_thatch_b = make_pbr_mat("TFO_ThatchB", "#b38e44", roughness=0.90, mobile_mat_type=0)
    mat_thatch_r = make_pbr_mat("TFO_ThatchRidge", "#997735", roughness=0.90, mobile_mat_type=0)
    mat_oak = make_pbr_mat("TFO_Oak", "#4d3826", roughness=0.82, mobile_mat_type=0)
    mat_pine = make_pbr_mat("TFO_Pine", "#75593d", roughness=0.82, mobile_mat_type=0)
    mat_plank = make_pbr_mat("TFO_Plank", "#624a34", roughness=0.84, mobile_mat_type=0)
    mat_terra = make_pbr_mat("TFO_TerraPot", "#b65a3c", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("TFO_Iron", "#2d2f33", metallic=0.76, roughness=0.40, mobile_mat_type=1)
    mat_glow = make_pbr_mat("TFO_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.4, mobile_mat_type=3)
    mat_log = make_pbr_mat("TFO_Firewood", "#684a31", roughness=0.88, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("TFO_LogEnd", "#c5a271", roughness=0.84, mobile_mat_type=0)
    mat_moss = make_pbr_mat("TFO_Moss", "#506139", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("TFO_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_thatch_a = bmesh.new()
    bm_thatch_b = bmesh.new()
    bm_thatch_r = bmesh.new()
    bm_oak = bmesh.new()
    bm_pine = bmesh.new()
    bm_plank = bmesh.new()
    bm_terra = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_log = bmesh.new()
    bm_log_end = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    # Low wide rural fieldstone ostal main volume (shifted very slightly left so coop & shed balance X!)
    cx, cy = -0.04, 0.0
    hx, hy = 1.08, 0.84  # 2.16 x 1.68 main stone cottage
    z_plinth = 0.18
    z_eave = 1.44
    z_peak = 2.58

    # 1. Grounded rustic fieldstone plinth across main cottage + annex pads!
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)
    # Dirt/stone pad under left woodshed & right chicken coop so nothing floats!
    bm_add_chamfer_box(bm_plinth, Vector((cx - hx - 0.36, cy + 0.02, 0.055)), (0.78, 1.46, 0.11), bevel=0.024)
    bm_add_chamfer_box(bm_plinth, Vector((cx + hx + 0.36, cy - 0.04, 0.055)), (0.76, 1.18, 0.11), bevel=0.024)

    # 2. Low Rural Fieldstone Walls & Gables with Rustic Relief Stones + Corner Quoins
    bm_add_gable_prism(bm_stone, cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="X")
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_eave - 0.04, courses=5, q_len=0.25, q_short=0.13, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy - hy, 0.80)), Vector((0, -1, 0)), Vector((1, 0, 0)), 1.70, z_plinth + 0.08, z_eave - 0.12, count=11, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.80)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.75, z_plinth + 0.08, z_eave - 0.12, count=14, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 1.30)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.20, z_eave - 0.20, z_peak - 0.30, count=8, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 1.30)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.20, z_eave - 0.20, z_peak - 0.30, count=8, depth=0.026, rng=rng)

    # 3. Sloping Thick Golden Thatch Roof!
    add_thatch_roof(
        bm_thatch_a, bm_thatch_b, bm_thatch_r, bm_oak,
        cx=cx, cy=cy, half_len_x=hx, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.24, overhang_y=0.28, tiers=5, seed=402,
    )

    # 4. Fieldstone Chimney Stack on Rear-Right Roof Slope + Flared Terracotta Chimney Pot!
    chim_x, chim_y = cx + 0.52, cy + 0.36
    bm_add_chamfer_box(bm_stone, Vector((chim_x, chim_y, 2.26)), (0.44, 0.44, 0.96), bevel=0.020)
    bm_add_chamfer_box(bm_quoin, Vector((chim_x, chim_y, 2.74)), (0.50, 0.50, 0.085), bevel=0.016)
    bm_add_chamfer_box(bm_soot, Vector((chim_x, chim_y, 2.79)), (0.32, 0.32, 0.022), bevel=0.0)
    # Sculpted flared terracotta chimney pot!
    bm_add_cyl_between(bm_terra, Vector((chim_x, chim_y, 2.78)), Vector((chim_x, chim_y, 3.04)), 0.115, 0.088, segs=12)
    bm_add_cyl_between(bm_terra, Vector((chim_x, chim_y, 3.00)), Vector((chim_x, chim_y, 3.09)), 0.095, 0.116, segs=12)
    bm_add_cyl_between(bm_soot, Vector((chim_x, chim_y, 3.06)), Vector((chim_x, chim_y, 3.10)), 0.075, 0.075, segs=10)

    # 5. Attached Timber Lean-To Woodshed on Left (-X) End!
    ws_x0 = cx - hx - 0.68
    ws_x1 = cx - hx + 0.02
    ws_y0, ws_y1 = cy - 0.62, cy + 0.64
    ws_z_hi = 1.46
    ws_z_lo = 1.06
    # Corner upright posts grounded on plinth
    for py in (ws_y0 + 0.05, ws_y1 - 0.05):
        bm_add_chamfer_box(bm_oak, Vector((ws_x0 + 0.05, py, 0.5 * (0.08 + ws_z_lo))), (0.085, 0.085, ws_z_lo - 0.08), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((ws_x0 + 0.05, py, ws_z_lo - 0.24)), Vector((ws_x0 + 0.34, py, ws_z_lo + 0.06)), 0.052, 0.056)
    bm_add_chamfer_box(bm_oak, Vector((ws_x0 + 0.05, 0.5 * (ws_y0 + ws_y1), ws_z_lo)), (0.085, ws_y1 - ws_y0, 0.085), bevel=0.008)
    # Plank back wall (+Y) of woodshed
    for pi in range(5):
        pz = 0.22 + pi * 0.19
        bm_add_chamfer_box(bm_plank, Vector((0.5 * (ws_x0 + ws_x1), ws_y1 - 0.02, pz)), (ws_x1 - ws_x0, 0.036, 0.165), bevel=0.004)
    # Sloped weathered timber plank lean-to roof!
    ws_ang = math.atan2(ws_z_hi - ws_z_lo, ws_x1 - ws_x0)
    ws_rm = Matrix.Rotation(-ws_ang, 3, "Y")
    ws_nrm = ws_rm @ Vector((0, 0, 1))
    ws_len = math.hypot(ws_x1 - ws_x0 + 0.18, ws_z_hi - ws_z_lo)
    ws_mid = Vector((0.5 * (ws_x0 + ws_x1) - 0.06, 0.5 * (ws_y0 + ws_y1), 0.5 * (ws_z_hi + ws_z_lo) + 0.02))
    bm_add_chamfer_box(bm_oak, ws_mid - ws_nrm * 0.026, (ws_len, (ws_y1 - ws_y0) + 0.20, 0.046), ws_rm, bevel=0.006)
    # Individual overlapping roof planks proud of rafters
    for bi in range(6):
        by = ws_y0 - 0.06 + (ws_y1 - ws_y0 + 0.12) * (bi / 5.0)
        bm_add_chamfer_box(bm_pine if (bi % 2 == 0) else bm_plank, Vector((ws_mid.x, by, ws_mid.z)) + ws_nrm * 0.020, (ws_len + 0.04, 0.22, 0.028), ws_rm, bevel=0.005)
    # Neat stacked firewood rows inside the open-front woodshed + chopping stump!
    for ri, cnt in enumerate([5, 5, 4, 3]):
        lz = 0.16 + ri * 0.13
        for li in range(cnt):
            ly = cy - 0.36 + (li + 0.5 * (5 - cnt)) * 0.16 + rng.uniform(-0.01, 0.01)
            lr = rng.uniform(0.056, 0.068)
            p_in = Vector((ws_x1 - 0.04, ly, lz))
            p_out = Vector((ws_x0 + 0.14 + rng.uniform(-0.02, 0.02), ly, lz))
            bm_add_cyl_between(bm_log, p_in, p_out, lr, lr * 0.94, segs=7, cap=False)
            bm_add_cyl_between(bm_log_end, p_out, p_out + Vector((-0.014, 0, 0)), lr * 0.92, lr * 0.88, segs=7, cap=True)
    # Chopping stump + iron axe head in front of woodshed
    stump_pos = Vector((ws_x0 + 0.22, ws_y0 - 0.26, 0.0))
    bm_add_cyl_between(bm_log, stump_pos, stump_pos + Vector((0, 0, 0.34)), 0.16, 0.145, segs=10)
    bm_add_cyl_between(bm_log_end, stump_pos + Vector((0, 0, 0.335)), stump_pos + Vector((0, 0, 0.355)), 0.142, 0.140, segs=10)
    bm_add_chamfer_box(bm_iron, stump_pos + Vector((0.02, 0.0, 0.39)), (0.11, 0.026, 0.085), rot_deg(0, -18, 22), bevel=0.004)
    bm_add_cyl_between(bm_pine, stump_pos + Vector((0.02, 0.0, 0.40)), stump_pos + Vector((-0.20, -0.14, 0.64)), 0.018, 0.016, segs=7)

    # 6. Small Slatted Wooden Chicken Coop Attached on Right (+X) End!
    cc_x0 = cx + hx + 0.01
    cc_x1 = cx + hx + 0.68
    cc_y0, cc_y1 = cy - 0.46, cy + 0.38
    cc_z_floor = 0.24
    cc_z_hi = 1.06
    cc_z_lo = 0.80
    # 4 coop corner legs + slatted raised floor
    for px in (cc_x0 + 0.04, cc_x1 - 0.04):
        for py in (cc_y0 + 0.04, cc_y1 - 0.04):
            bm_add_chamfer_box(bm_oak, Vector((px, py, 0.5 * (0.08 + cc_z_lo))), (0.062, 0.062, cc_z_lo - 0.08), bevel=0.006)
    bm_add_chamfer_box(bm_plank, Vector((0.5 * (cc_x0 + cc_x1), 0.5 * (cc_y0 + cc_y1), cc_z_floor)), (cc_x1 - cc_x0, cc_y1 - cc_y0, 0.055), bevel=0.006)
    # Solid dark interior backing box (recessed slightly inside slats so coop reads deeply!)
    bm_add_chamfer_box(bm_soot, Vector((0.5 * (cc_x0 + cc_x1) - 0.04, 0.5 * (cc_y0 + cc_y1), 0.5 * (cc_z_floor + cc_z_lo))), (cc_x1 - cc_x0 - 0.14, cc_y1 - cc_y0 - 0.14, cc_z_lo - cc_z_floor - 0.04), bevel=0.0)
    # Slatted wooden cage bars on front (-Y) and right (+X) sides!
    for si in range(6):
        sx_s = cc_x0 + 0.08 + (cc_x1 - cc_x0 - 0.16) * (si / 5.0)
        bm_add_chamfer_box(bm_pine, Vector((sx_s, cc_y0 + 0.025, 0.5 * (cc_z_floor + cc_z_lo))), (0.032, 0.024, cc_z_lo - cc_z_floor), bevel=0.003)
    for si in range(7):
        sy_s = cc_y0 + 0.08 + (cc_y1 - cc_y0 - 0.16) * (si / 6.0)
        bm_add_chamfer_box(bm_pine, Vector((cc_x1 - 0.025, sy_s, 0.5 * (cc_z_floor + cc_z_lo))), (0.024, 0.032, cc_z_lo - cc_z_floor), bevel=0.003)
    # Horizontal rails + solid plank back (+Y)
    bm_add_chamfer_box(bm_oak, Vector((0.5 * (cc_x0 + cc_x1), cc_y0 + 0.025, cc_z_lo - 0.04)), (cc_x1 - cc_x0, 0.048, 0.052), bevel=0.005)
    bm_add_chamfer_box(bm_oak, Vector((cc_x1 - 0.025, 0.5 * (cc_y0 + cc_y1), cc_z_lo - 0.04)), (0.048, cc_y1 - cc_y0, 0.052), bevel=0.005)
    bm_add_chamfer_box(bm_plank, Vector((0.5 * (cc_x0 + cc_x1), cc_y1 - 0.02, 0.5 * (cc_z_floor + cc_z_lo))), (cc_x1 - cc_x0, 0.038, cc_z_lo - cc_z_floor), bevel=0.005)
    # Sloped wooden shingled coop roof
    cc_ang = math.atan2(cc_z_hi - cc_z_lo, cc_x1 - cc_x0)
    cc_rm = Matrix.Rotation(cc_ang, 3, "Y")
    cc_nrm = cc_rm @ Vector((0, 0, 1))
    cc_len = math.hypot(cc_x1 - cc_x0 + 0.16, cc_z_hi - cc_z_lo)
    cc_mid = Vector((0.5 * (cc_x0 + cc_x1) + 0.05, 0.5 * (cc_y0 + cc_y1), 0.5 * (cc_z_hi + cc_z_lo) + 0.03))
    bm_add_chamfer_box(bm_oak, cc_mid - cc_nrm * 0.022, (cc_len, (cc_y1 - cc_y0) + 0.16, 0.042), cc_rm, bevel=0.006)
    for bi in range(5):
        by = cc_y0 - 0.04 + (cc_y1 - cc_y0 + 0.08) * (bi / 4.0)
        bm_add_chamfer_box(bm_pine if (bi % 2 == 0) else bm_plank, Vector((cc_mid.x, by, cc_mid.z)) + cc_nrm * 0.018, (cc_len + 0.03, 0.21, 0.024), cc_rm, bevel=0.004)
    # Cute little chicken ramp plank with wooden cleats descending from coop front!
    ramp_top = Vector((0.5 * (cc_x0 + cc_x1), cc_y0, cc_z_floor + 0.01))
    ramp_bot = Vector((0.5 * (cc_x0 + cc_x1), cc_y0 - 0.42, 0.04))
    bm_add_beam_between(bm_pine, ramp_top, ramp_bot, 0.18, 0.028, bevel=0.004)
    for ci in range(4):
        cp = ramp_top.lerp(ramp_bot, 0.18 + ci * 0.22) + Vector((0, 0, 0.018))
        bm_add_chamfer_box(bm_oak, cp, (0.17, 0.026, 0.020), bevel=0.003)

    # 7. Cozy Cottage Plank Door & Warm Glowing Shuttered Windows!
    add_plank_door(bm_oak, bm_pine, bm_iron, bm_quoin, door_x=cx - 0.34, door_y=cy - hy, z_base=0.14, door_w=0.68, door_h=1.10, n_planks=4, iron_bands=2)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_plank, Vector((cx + 0.48, cy - hy, 0.78)), Vector((0, -1, 0)), width=0.44, height=0.42, has_shutters=True, shutter_open_deg=16.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_plank, Vector((cx - 0.38, cy + hy, 0.78)), Vector((0, 1, 0)), width=0.44, height=0.42, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_plank, Vector((cx + 0.48, cy + hy, 0.78)), Vector((0, 1, 0)), width=0.40, height=0.40, has_shutters=True, shutter_open_deg=12.0)
    # Small cozy attic gable window on right gable above coop
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_plank, Vector((cx + hx, cy, 1.72)), Vector((1, 0, 0)), width=0.34, height=0.34, has_shutters=False)

    parts = [
        ("TFO_Plinth", bm_plinth, mat_plinth, False),
        ("TFO_Stone", bm_stone, mat_stone, False),
        ("TFO_Quoins", bm_quoin, mat_quoin, False),
        ("TFO_ThatchA", bm_thatch_a, mat_thatch_a, True),
        ("TFO_ThatchB", bm_thatch_b, mat_thatch_b, True),
        ("TFO_ThatchRidge", bm_thatch_r, mat_thatch_r, True),
        ("TFO_Oak", bm_oak, mat_oak, False),
        ("TFO_Pine", bm_pine, mat_pine, False),
        ("TFO_Plank", bm_plank, mat_plank, False),
        ("TFO_TerraPot", bm_terra, mat_terra, True),
        ("TFO_Iron", bm_iron, mat_iron, True),
        ("TFO_Glow", bm_glow, mat_glow, False),
        ("TFO_Firewood", bm_log, mat_log, True),
        ("TFO_LogEnd", bm_log_end, mat_log_end, False),
        ("TFO_Moss", bm_moss, mat_moss, True),
        ("TFO_Soot", bm_soot, mat_soot, False),
    ]
    finalize_and_export("bldg_tenant_farm_ostal", parts, mobile_target_tris=6500)


# ===========================================================================
# 3. BLDG_GRAIN_BARN — Grain Barn Cottage / Medieval Tithe Barn (~3.6 x 3.0, H ~4.05)
# ===========================================================================

def build_grain_barn():
    clear_scene()
    rng = random.Random(403)

    mat_plinth = make_pbr_mat("GB_Plinth", "#686259", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("GB_Stone", "#7b746a", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("GB_Quoin", "#90897d", roughness=0.83, mobile_mat_type=0)
    mat_timber = make_pbr_mat("GB_Timber", "#3c2a1d", roughness=0.82, mobile_mat_type=0)
    mat_siding_a = make_pbr_mat("GB_SidingA", "#8a6645", roughness=0.84, mobile_mat_type=0)
    mat_siding_b = make_pbr_mat("GB_SidingB", "#755538", roughness=0.85, mobile_mat_type=0)
    mat_shing_a = make_pbr_mat("GB_ShingleA", "#52453a", roughness=0.82, mobile_mat_type=0)
    mat_shing_b = make_pbr_mat("GB_ShingleB", "#41362d", roughness=0.84, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("GB_Ridge", "#362d26", roughness=0.84, mobile_mat_type=0)
    mat_hay_a = make_pbr_mat("GB_HayA", "#d6ae4f", roughness=0.88, mobile_mat_type=0)
    mat_hay_b = make_pbr_mat("GB_HayB", "#bc943d", roughness=0.90, mobile_mat_type=0)
    mat_iron = make_pbr_mat("GB_Iron", "#292b2f", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_rope = make_pbr_mat("GB_Rope", "#9e855c", roughness=0.88, mobile_mat_type=0)
    mat_dark = make_pbr_mat("GB_InteriorDark", "#211912", roughness=0.94, mobile_mat_type=0)
    mat_glow = make_pbr_mat("GB_BarnLantern", "#ffae3b", roughness=0.30, emission_hex="#ff9a22", emission_strength=2.5, mobile_mat_type=3)
    mat_moss = make_pbr_mat("GB_Moss", "#4c5c36", roughness=0.88, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_timber = bmesh.new()
    bm_siding_a = bmesh.new()
    bm_siding_b = bmesh.new()
    bm_shing_a = bmesh.new()
    bm_shing_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_hay_a = bmesh.new()
    bm_hay_b = bmesh.new()
    bm_iron = bmesh.new()
    bm_rope = bmesh.new()
    bm_dark = bmesh.new()
    bm_glow = bmesh.new()
    bm_moss = bmesh.new()

    cx, cy = 0.0, 0.06
    hx, hy = 1.54, 1.12  # 3.08 x 2.24 core footprint (~3.6 x 3.0 with eaves, doors & hay bales!)
    z_plinth = 0.44
    z_eave = 2.24
    z_peak = 3.92

    # 1. Heavy Dressed Stone Dwarf-Wall Foundation Plinth + Buttress Piers!
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)
    # Stone buttresses along side walls & front/back flanks (clear of central front barn doors!)
    for bx in (-hx + 0.02, -0.78, 0.78, hx - 0.02):
        bm_add_chamfer_box(bm_quoin, Vector((bx, cy - hy - 0.08, z_plinth * 0.56)), (0.24, 0.16, z_plinth * 1.12), bevel=0.018)
        bm_add_chamfer_box(bm_quoin, Vector((bx, cy + hy + 0.08, z_plinth * 0.56)), (0.24, 0.16, z_plinth * 1.12), bevel=0.018)

    # 2. Towering Timber-Framed Barn Volume (with recessed front doorway bay!)
    # Instead of a flat front box blocking the ajar doors, build Left Bay, Right Bay, Upper Spandrel, and Back/Interior Wall!
    door_hw = 0.66  # 1.32u wide tall double barn doorway!
    door_h = 1.72   # z from 0.12 to 1.84
    # Main rear wall box (y from cy-hy+0.48 to cy+hy, up to z_eave ONLY so gable stays strictly centered!)
    rear_y0 = cy - hy + 0.48
    rear_y1 = cy + hy
    bm_add_chamfer_box(bm_siding_a, Vector((cx, 0.5 * (rear_y0 + rear_y1), 0.5 * (z_plinth + z_eave))), (hx * 2.0, rear_y1 - rear_y0, z_eave - z_plinth), bevel=0.010)
    # Front left and right solid flank bays (y from cy-hy to cy-hy+0.50)
    bm_add_chamfer_box(bm_siding_a, Vector((0.5 * (-hx - door_hw), cy - hy + 0.25, 0.5 * (z_plinth + z_eave))), (hx - door_hw, 0.50, z_eave - z_plinth), bevel=0.010)
    bm_add_chamfer_box(bm_siding_a, Vector((0.5 * (door_hw + hx), cy - hy + 0.25, 0.5 * (z_plinth + z_eave))), (hx - door_hw, 0.50, z_eave - z_plinth), bevel=0.010)
    # Front upper spandrel above the doorway (z from door_h+0.12 to z_eave)
    bm_add_chamfer_box(bm_siding_a, Vector((cx, cy - hy + 0.25, 0.5 * (0.12 + door_h + z_eave))), (door_hw * 2.02, 0.50, z_eave - (0.12 + door_h)), bevel=0.010)
    # Single centered watertight gable triangle matching exact roof ridge at y = cy!
    bm_add_gable_tri(bm_siding_a, cx - hx, cx + hx, cy - hy, cy + hy, z_eave, z_peak, ridge_axis="X")

    # Recessed dark barn interior lining + golden hay mound stacked inside doorway!
    bm_add_chamfer_box(bm_dark, Vector((cx, cy - hy + 0.46, 0.96)), (door_hw * 2.02, 0.06, door_h + 0.06), bevel=0.0)
    bm_add_chamfer_box(bm_dark, Vector((cx, cy - hy + 0.24, 0.08)), (door_hw * 2.04, 0.52, 0.16), bevel=0.0)
    # Golden loose & baled hay glowing warmly inside the ajar barn doors!
    add_hay_bale(bm_hay_a, bm_rope, Vector((-0.24, cy - hy + 0.26, 0.30)), size=(0.54, 0.36, 0.30), rot_z_deg=6.0)
    add_hay_bale(bm_hay_b, bm_rope, Vector((0.26, cy - hy + 0.28, 0.30)), size=(0.50, 0.34, 0.30), rot_z_deg=-10.0)
    add_hay_bale(bm_hay_a, bm_rope, Vector((0.02, cy - hy + 0.30, 0.60)), size=(0.58, 0.32, 0.30), rot_z_deg=3.0)
    add_hay_bale(bm_hay_b, bm_rope, Vector((-0.18, cy - hy + 0.32, 0.90)), size=(0.50, 0.30, 0.28), rot_z_deg=-5.0)
    # Warm barn lantern hanging cleanly inside the recessed upper doorway!
    bm_add_chamfer_box(bm_glow, Vector((cx, cy - hy + 0.24, 1.54)), (0.14, 0.14, 0.20), bevel=0.014)
    bm_add_chamfer_box(bm_iron, Vector((cx, cy - hy + 0.24, 1.66)), (0.18, 0.18, 0.045), bevel=0.008)

    # Horizontal weatherboard siding battens proud on exterior walls (zero Z-fighting!)
    for sy in (-1.0, 1.0):
        for bi in range(6):
            bz = z_plinth + 0.18 + bi * 0.28
            if sy < 0:
                # Left & right of barn doorway
                bm_add_chamfer_box(bm_siding_b, Vector((0.5 * (-hx - door_hw), cy - hy - 0.015, bz)), (hx - door_hw - 0.04, 0.026, 0.11), bevel=0.004)
                bm_add_chamfer_box(bm_siding_b, Vector((0.5 * (door_hw + hx), cy - hy - 0.015, bz)), (hx - door_hw - 0.04, 0.026, 0.11), bevel=0.004)
            else:
                bm_add_chamfer_box(bm_siding_b, Vector((cx, cy + hy + 0.015, bz)), (hx * 2.0 - 0.08, 0.026, 0.11), bevel=0.004)

    # Massive Dark-Oak Timber Framing & Diagonal Braces wrapping all 4 walls!
    for sy in (-1.0, 1.0):
        wy = cy + sy * (hy + 0.024)
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_plinth + 0.04)), (hx * 2.0 + 0.12, 0.095, 0.10), bevel=0.010)
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_eave - 0.05)), (hx * 2.0 + 0.12, 0.095, 0.10), bevel=0.010)
        for xp in (-hx, -door_hw - 0.03, door_hw + 0.03, hx):
            bm_add_chamfer_box(bm_timber, Vector((xp, wy, 0.5 * (z_plinth + z_eave))), (0.105, 0.090, z_eave - z_plinth), bevel=0.010)
        # Bold X/diagonal barn braces in outer bays
        bm_add_beam_between(bm_timber, Vector((-hx + 0.04, wy, z_plinth + 0.06)), Vector((-door_hw - 0.06, wy, z_eave - 0.10)), 0.072, 0.082)
        bm_add_beam_between(bm_timber, Vector((hx - 0.04, wy, z_plinth + 0.06)), Vector((door_hw + 0.06, wy, z_eave - 0.10)), 0.072, 0.082)
    # Heavy front doorway lintel & posts
    bm_add_chamfer_box(bm_timber, Vector((cx, cy - hy - 0.026, 0.12 + door_h + 0.05)), (door_hw * 2.0 + 0.26, 0.115, 0.115), bevel=0.012)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_timber, Vector((sx * (door_hw + 0.05), cy - hy - 0.024, 0.12 + door_h * 0.5)), (0.11, 0.11, door_h), bevel=0.010)

    # Side gable timber framing + Slatted Ventilation Louvers on BOTH (-X and +X) gables!
    for sx in (-1.0, 1.0):
        wx = cx + sx * (hx + 0.024)
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_plinth + 0.04)), (0.095, hy * 2.0 + 0.12, 0.10), bevel=0.010)
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_eave - 0.05)), (0.095, hy * 2.0 + 0.12, 0.10), bevel=0.010)
        for yp in (cy - hy, cy - hy * 0.36, cy + hy * 0.36, cy + hy):
            bm_add_chamfer_box(bm_timber, Vector((wx, yp, 0.5 * (z_plinth + z_eave))), (0.090, 0.100, z_eave - z_plinth), bevel=0.010)
        bm_add_beam_between(bm_timber, Vector((wx, cy - hy + 0.05, z_plinth + 0.08)), Vector((wx, cy - hy * 0.36, z_eave - 0.10)), 0.072, 0.078)
        bm_add_beam_between(bm_timber, Vector((wx, cy + hy - 0.05, z_plinth + 0.08)), Vector((wx, cy + hy * 0.36, z_eave - 0.10)), 0.072, 0.078)
        # Gable king-post & collar tie
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_eave + 0.72)), (0.085, hy * 1.05, 0.085), bevel=0.008)
        bm_add_beam_between(bm_timber, Vector((wx, cy, z_eave + 0.72)), Vector((wx, cy, z_peak - 0.08)), 0.076, 0.082)
        # Slatted Ventilation Louver Vent centered in upper gable (z=2.36..2.92)!
        lv_w, lv_h = 0.62, 0.52
        lv_z = z_eave + 0.34
        bm_add_chamfer_box(bm_dark, Vector((wx + sx * 0.010, cy, lv_z)), (0.025, lv_w - 0.06, lv_h - 0.06), bevel=0.0)
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_timber, Vector((wx + sx * 0.024, cy + sy * (lv_w * 0.5), lv_z)), (0.065, 0.062, lv_h + 0.04), bevel=0.006)
        for sz in (-1.0, 1.0):
            bm_add_chamfer_box(bm_timber, Vector((wx + sx * 0.024, cy, lv_z + sz * (lv_h * 0.5))), (0.065, lv_w + 0.08, 0.062), bevel=0.006)
        for li in range(5):
            sl_z = lv_z - lv_h * 0.36 + (lv_h * 0.72) * (li / 4.0)
            bm_add_chamfer_box(bm_siding_b, Vector((wx + sx * 0.032, cy, sl_z)), (0.046, lv_w - 0.06, 0.032), rot_deg(0, sx * 32.0, 0), bevel=0.004)

    # 3. Tall Wide Double Plank Barn Doors — Slightly Ajar Revealing Golden Hay Inside!
    d_leaf_w = door_hw - 0.02
    for side, open_deg in [(-1.0, 32.0), (1.0, -16.0)]:
        hinge = Vector((side * door_hw, cy - hy - 0.035, 0.13 + door_h * 0.5))
        d_rm = Matrix.Rotation(math.radians(open_deg), 3, "Z")
        inward_x = d_rm @ Vector((-side, 0, 0))
        out_nrm = d_rm @ Vector((0, -1, 0))
        # 4 vertical planks per leaf
        pw = d_leaf_w / 4.0
        for pi in range(4):
            pc = hinge + inward_x * ((pi + 0.5) * pw)
            bm_add_chamfer_box(bm_siding_b if (pi % 2 == 0) else bm_siding_a, pc, (pw * 0.94, 0.055, door_h - 0.02), d_rm, bevel=0.006)
        # Bold cross-frame timber ledges & Z-brace proud on outer door face
        leaf_mid = hinge + inward_x * (d_leaf_w * 0.5)
        for sz in (-0.38, 0.0, 0.38):
            bm_add_chamfer_box(bm_timber, leaf_mid + Vector((0, 0, door_h * sz)) + out_nrm * 0.034, (d_leaf_w * 0.94, 0.030, 0.088), d_rm, bevel=0.005)
        bm_add_beam_between(
            bm_timber,
            hinge + inward_x * 0.08 + Vector((0, 0, -door_h * 0.36)) + out_nrm * 0.034,
            hinge + inward_x * (d_leaf_w - 0.08) + Vector((0, 0, door_h * 0.36)) + out_nrm * 0.034,
            0.032,
            0.074,
        )
        # Long forged iron strap hinges!
        for sz in (-0.34, 0.34):
            bm_add_chamfer_box(bm_iron, hinge + inward_x * (d_leaf_w * 0.36) + Vector((0, 0, door_h * sz)) + out_nrm * 0.054, (d_leaf_w * 0.68, 0.018, 0.052), d_rm, bevel=0.003)

    # 4. Heavy Steep Shingled Roof!
    add_pitched_shingled_roof(
        bm_shing_a, bm_shing_b, bm_ridge, bm_timber,
        cx=cx, cy=cy, half_len_x=hx, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.24, overhang_y=0.25,
        courses=9, shingles_per_row=15, shingle_thick=0.030, seed=403,
    )

    # 5. Gabled Hayloft Hoist Dormer Hood + Protruding Oak Hoist Beam & Pulley Wheel!
    hd_hx = 0.54
    hd_y_front = cy - hy - 0.42
    hd_z_bot = 2.16
    hd_z_eave = 2.94
    hd_z_peak = 3.58
    # Hayloft dormer walls + dark recessed hayloft hatch
    bm_add_gable_prism(bm_siding_a, cx - hd_hx, cx + hd_hx, hd_y_front, cy - 0.10, hd_z_bot, hd_z_eave, hd_z_peak, ridge_axis="Y")
    # Recessed dark hayloft door + hay peeking out!
    bm_add_chamfer_box(bm_dark, Vector((cx, hd_y_front - 0.012, 2.58)), (0.64, 0.032, 0.66), bevel=0.0)
    bm_add_chamfer_box(bm_timber, Vector((cx, hd_y_front - 0.028, 2.94)), (0.80, 0.075, 0.080), bevel=0.008)
    bm_add_chamfer_box(bm_timber, Vector((cx, hd_y_front - 0.036, 2.22)), (0.86, 0.110, 0.085), bevel=0.008)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_timber, Vector((cx + sx * 0.35, hd_y_front - 0.026, 2.58)), (0.080, 0.075, 0.68), bevel=0.008)
        # Open hayloft shutter door swung outward!
        bm_add_chamfer_box(bm_siding_b, Vector((cx + sx * 0.56, hd_y_front - 0.06, 2.58)), (0.30, 0.034, 0.64), rot_deg(0, 0, sx * 18.0), bevel=0.005)
    # Hay tuft peeking over hayloft sill
    bm_add_chamfer_box(bm_hay_a, Vector((cx, hd_y_front - 0.04, 2.34)), (0.50, 0.14, 0.18), bevel=0.042)
    # Dormer pitched shingle roof joined cleanly into main front roof slope!
    add_pitched_roof_y_clipped(
        bm_shing_a, bm_shing_b, bm_ridge, bm_timber,
        cx=cx, y_front=hd_y_front, y_eave_join=cy - hy + 0.18,
        half_span_x=hd_hx, z_eave=hd_z_eave, z_peak=hd_z_peak,
        overhang_x=0.14, overhang_y=0.22,
        courses=5, shingles_per_row=6, shingle_thick=0.026, seed=404,
    )
    # Protruding Oak Hoist Beam + Forged Iron Bracket + Wooden Pulley Wheel + Hanging Rope!
    hoist_y = hd_y_front - 0.64
    hoist_z = hd_z_peak - 0.24
    bm_add_chamfer_box(bm_timber, Vector((cx, 0.5 * (hd_y_front + hoist_y) + 0.10, hoist_z)), (0.12, (hd_y_front - hoist_y) + 0.28, 0.12), bevel=0.010)
    bm_add_beam_between(bm_timber, Vector((cx, hd_y_front - 0.02, hoist_z - 0.40)), Vector((cx, hoist_y + 0.14, hoist_z - 0.04)), 0.072, 0.075)
    # Pulley iron stirrup & circular spoked wooden pulley wheel
    pulley_c = Vector((cx, hoist_y + 0.08, hoist_z - 0.20))
    bm_add_chamfer_box(bm_iron, Vector((cx, pulley_c.y, hoist_z - 0.10)), (0.14, 0.05, 0.20), bevel=0.005)
    bm_add_cyl_between(bm_siding_b, pulley_c + Vector((-0.04, 0, 0)), pulley_c + Vector((0.04, 0, 0)), 0.125, 0.125, segs=14)
    bm_add_cyl_between(bm_iron, pulley_c + Vector((-0.07, 0, 0)), pulley_c + Vector((0.07, 0, 0)), 0.026, 0.026, segs=8)
    # Hanging hemp hoist rope + iron hook
    bm_add_cyl_between(bm_rope, pulley_c + Vector((0, -0.09, 0.02)), Vector((cx, pulley_c.y - 0.09, 1.98)), 0.018, 0.016, segs=7)
    bm_add_cyl_between(bm_iron, Vector((cx, pulley_c.y - 0.09, 1.98)), Vector((cx, pulley_c.y - 0.09, 1.84)), 0.022, 0.016, segs=7)

    # 6. Golden Hay Bales Stacked Outside + Leaning Wooden Barn Ladder!
    add_hay_bale(bm_hay_a, bm_rope, Vector((1.16, cy - hy - 0.34, 0.17)), size=(0.60, 0.38, 0.34), rot_z_deg=8.0)
    add_hay_bale(bm_hay_b, bm_rope, Vector((1.58, cy - hy - 0.24, 0.17)), size=(0.54, 0.36, 0.34), rot_z_deg=-22.0)
    add_hay_bale(bm_hay_a, bm_rope, Vector((1.34, cy - hy - 0.30, 0.50)), size=(0.56, 0.36, 0.32), rot_z_deg=-6.0)
    add_hay_bale(bm_hay_b, bm_rope, Vector((-1.36, cy - hy - 0.32, 0.16)), size=(0.58, 0.36, 0.32), rot_z_deg=14.0)
    # Leaning wooden ladder resting cleanly against the front-left barn wall!
    lad_x = -1.16
    lad_bot_y = cy - hy - 0.54
    lad_top_y = cy - hy - 0.06
    for sx in (-0.16, 0.16):
        bm_add_beam_between(bm_siding_b, Vector((lad_x + sx, lad_bot_y, 0.0)), Vector((lad_x + sx, lad_top_y, 2.08)), 0.044, 0.052, bevel=0.005)
    for ri in range(6):
        t = 0.14 + ri * 0.145
        p_l = Vector((lad_x - 0.16, lad_bot_y + (lad_top_y - lad_bot_y) * t, 2.08 * t))
        p_r = Vector((lad_x + 0.16, lad_bot_y + (lad_top_y - lad_bot_y) * t, 2.08 * t))
        bm_add_cyl_between(bm_siding_a, p_l, p_r, 0.018, segs=7)

    parts = [
        ("GB_Plinth", bm_plinth, mat_plinth, False),
        ("GB_Stone", bm_stone, mat_stone, False),
        ("GB_Quoins", bm_quoin, mat_quoin, False),
        ("GB_Timber", bm_timber, mat_timber, False),
        ("GB_SidingA", bm_siding_a, mat_siding_a, False),
        ("GB_SidingB", bm_siding_b, mat_siding_b, False),
        ("GB_ShingleA", bm_shing_a, mat_shing_a, False),
        ("GB_ShingleB", bm_shing_b, mat_shing_b, False),
        ("GB_Ridge", bm_ridge, mat_ridge, False),
        ("GB_HayA", bm_hay_a, mat_hay_a, True),
        ("GB_HayB", bm_hay_b, mat_hay_b, True),
        ("GB_Iron", bm_iron, mat_iron, True),
        ("GB_Rope", bm_rope, mat_rope, True),
        ("GB_InteriorDark", bm_dark, mat_dark, False),
        ("GB_BarnLantern", bm_glow, mat_glow, False),
        ("GB_Moss", bm_moss, mat_moss, True),
    ]
    finalize_and_export("bldg_grain_barn", parts, mobile_target_tris=6500)


# ===========================================================================
# 4. BLDG_WEST_FIELD_FARMHOUSE — West Field Farmhouse (~3.6 x 2.5, H ~3.25)
# ===========================================================================

def build_west_field_farmhouse():
    clear_scene()
    rng = random.Random(404)

    mat_plinth = make_pbr_mat("WFF_Plinth", "#9c9384", roughness=0.88, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("WFF_Quoin", "#c7beac", roughness=0.84, mobile_mat_type=0)
    mat_whitewash = make_pbr_mat("WFF_Whitewash", "#e6decb", roughness=0.86, mobile_mat_type=0)
    mat_tile_a = make_pbr_mat("WFF_BarrelA", "#c65b36", roughness=0.78, mobile_mat_type=0)
    mat_tile_b = make_pbr_mat("WFF_BarrelB", "#ac4a2a", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("WFF_Ridge", "#d16c44", roughness=0.78, mobile_mat_type=0)
    mat_olive = make_pbr_mat("WFF_OliveShutter", "#5a6e44", roughness=0.78, mobile_mat_type=0)
    mat_oak = make_pbr_mat("WFF_Oak", "#59412d", roughness=0.82, mobile_mat_type=0)
    mat_door = make_pbr_mat("WFF_Door", "#6e4e34", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("WFF_Iron", "#2b2d31", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("WFF_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.4, mobile_mat_type=3)
    mat_vine = make_pbr_mat("WFF_VineWood", "#4d3828", roughness=0.88, mobile_mat_type=0)
    mat_leaf_red = make_pbr_mat("WFF_LeafRed", "#a8442a", roughness=0.84, mobile_mat_type=0)
    mat_leaf_gold = make_pbr_mat("WFF_LeafGold", "#d49836", roughness=0.84, mobile_mat_type=0)
    mat_leaf_olive = make_pbr_mat("WFF_LeafOlive", "#6b793e", roughness=0.85, mobile_mat_type=0)
    mat_soot = make_pbr_mat("WFF_Soot", "#1f1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_quoin = bmesh.new()
    bm_white = bmesh.new()
    bm_tile_a = bmesh.new()
    bm_tile_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_olive = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_vine = bmesh.new()
    bm_leaf_red = bmesh.new()
    bm_leaf_gold = bmesh.new()
    bm_leaf_olive = bmesh.new()
    bm_soot = bmesh.new()

    # Sunlit southern-Pyrenean whitewashed house shifted left so side grapevine pergola extends cleanly on +X!
    cx, cy = -0.42, 0.0
    hx, hy = 1.12, 0.90  # X: -1.54..0.70, Y: -0.90..0.90
    z_plinth = 0.24
    z_eave = 2.22
    z_peak = 3.06  # classic shallower southern Mediterranean/Pyrenean Roman-tile pitch!

    # 1. Pale Limestone Plinth + Pergola Patio Flagstone Pad!
    add_stone_plinth(bm_plinth, bm_plinth, bm_quoin, None, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)
    # Flagstone patio pad under right grapevine pergola (X: 0.70..1.76)
    bm_add_chamfer_box(bm_plinth, Vector((1.22, cy, 0.055)), (1.12, 1.72, 0.11), bevel=0.022)
    for fi in range(6):
        fx = 0.86 + (fi % 2) * 0.42 + rng.uniform(-0.04, 0.04)
        fy = -0.56 + (fi // 2) * 0.54 + rng.uniform(-0.04, 0.04)
        bm_add_chamfer_box(bm_quoin, Vector((fx, fy, 0.118)), (0.34, 0.40, 0.030), rot_deg(0, 0, rng.uniform(-4, 4)), bevel=0.008)

    # 2. Sunlit Whitewashed Stone Walls + Limestone Corner Quoins & Exposed Stone Accent Patches
    bm_add_gable_prism(bm_white, cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="X")
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_eave - 0.06, courses=9, q_len=0.25, q_short=0.13, q_thick=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 1.15)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.30, 0.40, 1.85, count=7, depth=0.022, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 1.15)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.65, 0.40, 1.85, count=9, depth=0.022, rng=rng)

    # 3. Curved Red-Orange Roman Barrel-Tile Roof!
    add_roman_barrel_tile_roof(
        bm_tile_a, bm_tile_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_len_x=hx, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.26, n_cols=14, seed=404,
    )

    # Whitewashed plaster chimney with Roman-tile rain cap!
    chim_x, chim_y = cx - 0.56, cy + 0.34
    bm_add_chamfer_box(bm_white, Vector((chim_x, chim_y, 2.74)), (0.44, 0.44, 0.92), bevel=0.018)
    bm_add_chamfer_box(bm_quoin, Vector((chim_x, chim_y, 3.20)), (0.50, 0.50, 0.07), bevel=0.014)
    bm_add_chamfer_box(bm_soot, Vector((chim_x, chim_y, 3.24)), (0.34, 0.34, 0.024), bevel=0.0)
    # Little arched Roman-tile chimney hood on 4 corner stubs
    for sx in (-0.16, 0.16):
        for sy in (-0.16, 0.16):
            bm_add_chamfer_box(bm_quoin, Vector((chim_x + sx, chim_y + sy, 3.30)), (0.075, 0.075, 0.14), bevel=0.008)
    bm_add_cyl_between(bm_tile_a, Vector((chim_x - 0.28, chim_y, 3.38)), Vector((chim_x + 0.28, chim_y, 3.38)), 0.16, 0.16, segs=10)

    # 4. Carved Limestone Arched Doorway on Front (-Y)!
    door_x = cx - 0.34
    door_y = cy - hy
    door_w = 0.76
    door_r = door_w * 0.5
    door_spring_z = 0.98
    # Curved stone threshold step
    bm_add_chamfer_box(bm_quoin, Vector((door_x, door_y - 0.19, 0.085)), (door_w + 0.34, 0.40, 0.17), bevel=0.020)
    # Jamb stone piers
    for sx in (-1.0, 1.0):
        for ji in range(4):
            bm_add_chamfer_box(bm_quoin, Vector((door_x + sx * (door_r + 0.072), door_y - 0.044, 0.24 + ji * 0.20)), (0.145, 0.115, 0.185), bevel=0.012)
    # Radiating limestone arch voussoirs + proud keystone!
    n_vous = 9
    for vi in range(n_vous):
        a = math.pi * ((vi + 0.5) / float(n_vous))
        vx = door_x + math.cos(a) * (door_r + 0.070)
        vz = door_spring_z + math.sin(a) * (door_r + 0.070)
        is_key = (vi == n_vous // 2)
        bm_add_chamfer_box(
            bm_quoin,
            Vector((vx, door_y - (0.056 if is_key else 0.044), vz)),
            (0.145 if is_key else 0.130, 0.125 if is_key else 0.110, 0.175 if is_key else 0.145),
            Matrix.Rotation(a - math.pi * 0.5, 3, "Y"),
            bevel=0.012,
        )
    # Recessed arched wooden plank door + forged iron hinges & latch
    n_dp = 5
    dpw = door_w / float(n_dp)
    for pi in range(n_dp):
        px = door_x - door_r + (pi + 0.5) * dpw
        dx_rel = abs(px - door_x)
        top_z = door_spring_z + math.sqrt(max(0.0, door_r * door_r - dx_rel * dx_rel))
        ph = top_z - 0.14
        bm_add_chamfer_box(bm_door, Vector((px, door_y - 0.018, 0.14 + ph * 0.5)), (dpw * 0.93, 0.045, ph), bevel=0.005)
    for hz in (0.40, 0.92):
        bm_add_chamfer_box(bm_iron, Vector((door_x - 0.14, door_y - 0.048, hz)), (0.50, 0.020, 0.046), bevel=0.004)
    bm_add_chamfer_box(bm_iron, Vector((door_x + 0.24, door_y - 0.052, 0.72)), (0.052, 0.022, 0.088), bevel=0.006)

    # 5. Painted Olive-Green Shuttered Glowing Windows + Terracotta Sill Pots!
    w_list = [
        (Vector((cx + 0.48, cy - hy, 0.84)), Vector((0, -1, 0)), 0.44, 0.46),
        (Vector((cx - 0.34, cy - hy, 1.64)), Vector((0, -1, 0)), 0.42, 0.40),
        (Vector((cx + 0.48, cy - hy, 1.64)), Vector((0, -1, 0)), 0.42, 0.40),
        (Vector((cx - hx, cy, 1.66)), Vector((-1, 0, 0)), 0.44, 0.42),
        (Vector((cx - 0.36, cy + hy, 0.84)), Vector((0, 1, 0)), 0.46, 0.46),
        (Vector((cx + 0.44, cy + hy, 1.64)), Vector((0, 1, 0)), 0.42, 0.40),
        (Vector((cx + hx, cy, 1.72)), Vector((1, 0, 0)), 0.42, 0.40),
    ]
    for wpos, wnrm, ww, wh in w_list:
        add_medieval_window(bm_oak, bm_glow, bm_iron, bm_olive, wpos, wnrm, width=ww, height=wh, has_shutters=True, shutter_open_deg=15.0)
    # Terracotta flower pots on front-right sill & by stone doorway!
    for pot_p in [Vector((cx + 0.48, cy - hy - 0.08, 0.62)), Vector((door_x - 0.56, door_y - 0.20, 0.0)), Vector((door_x + 0.52, door_y - 0.22, 0.0))]:
        bm_add_cyl_between(bm_tile_a, pot_p, pot_p + Vector((0, 0, 0.16)), 0.068, 0.095, segs=9)
        bm_add_chamfer_box(bm_leaf_olive, pot_p + Vector((0, 0, 0.19)), (0.15, 0.15, 0.11), rot_deg(0, 0, rng.uniform(0, 45)), bevel=0.036)

    # 6. Charming Side Timber Grapevine Pergola with Lush Autumn Leaves on Right (+X)!
    pg_x0 = cx + hx  # 0.70
    pg_x1 = 1.66
    pg_y0, pg_y1 = -0.76, 0.76
    pg_z = 1.44
    # 3 outer timber columns on chamfered stone plinth blocks
    for py in (pg_y0, 0.0, pg_y1):
        bm_add_chamfer_box(bm_quoin, Vector((pg_x1, py, 0.16)), (0.16, 0.16, 0.16), bevel=0.015)
        bm_add_chamfer_box(bm_oak, Vector((pg_x1, py, 0.5 * (0.20 + pg_z))), (0.092, 0.092, pg_z - 0.20), bevel=0.009)
        bm_add_beam_between(bm_oak, Vector((pg_x1, py, pg_z - 0.28)), Vector((pg_x1 - 0.28, py, pg_z - 0.02)), 0.052, 0.056)
    # Main side beam + wall ledger beam
    bm_add_chamfer_box(bm_oak, Vector((pg_x1, 0.0, pg_z)), (0.098, pg_y1 - pg_y0 + 0.24, 0.098), bevel=0.010)
    bm_add_chamfer_box(bm_oak, Vector((pg_x0 + 0.04, 0.0, pg_z + 0.06)), (0.085, pg_y1 - pg_y0 + 0.12, 0.085), bevel=0.008)
    # Sloped pergola cross-rafters (6 joists) + lengthwise trellis slats
    for ri in range(6):
        ry = pg_y0 - 0.04 + (pg_y1 - pg_y0 + 0.08) * (ri / 5.0)
        bm_add_beam_between(bm_oak, Vector((pg_x0, ry, pg_z + 0.09)), Vector((pg_x1 + 0.14, ry, pg_z + 0.03)), 0.058, 0.072)
    for si in range(4):
        sx_t = pg_x0 + 0.18 + (pg_x1 - pg_x0 - 0.16) * (si / 3.0)
        bm_add_chamfer_box(bm_oak, Vector((sx_t, 0.0, pg_z + 0.10)), (0.040, pg_y1 - pg_y0 + 0.22, 0.036), bevel=0.005)
    # Twisting woody grapevine trunks climbing the pergola posts + overhead runners!
    for py_v in (pg_y0, pg_y1):
        v_pts = [
            Vector((pg_x1 + 0.05, py_v, 0.10)),
            Vector((pg_x1 - 0.04, py_v + 0.06, 0.52)),
            Vector((pg_x1 + 0.05, py_v - 0.05, 0.96)),
            Vector((pg_x1 - 0.02, py_v + 0.03, pg_z + 0.10)),
            Vector((pg_x0 + 0.25, py_v * 0.45, pg_z + 0.14)),
        ]
        for k in range(len(v_pts) - 1):
            bm_add_cyl_between(bm_vine, v_pts[k], v_pts[k + 1], 0.034 - k * 0.004, 0.030 - k * 0.004, segs=7)
    # Rich sculpted clusters of autumn grapevine leaves draped across the pergola canopy & posts!
    leaf_bms = [bm_leaf_red, bm_leaf_gold, bm_leaf_olive]
    for _ in range(54):
        lx = rng.uniform(pg_x0 + 0.08, pg_x1 + 0.12)
        ly = rng.uniform(pg_y0 - 0.10, pg_y1 + 0.10)
        lz = pg_z + rng.uniform(0.08, 0.21)
        l_bm = leaf_bms[rng.randint(0, 2)]
        bm_add_chamfer_box(
            l_bm,
            Vector((lx, ly, lz)),
            (rng.uniform(0.11, 0.19), rng.uniform(0.11, 0.19), rng.uniform(0.055, 0.10)),
            rot_deg(rng.uniform(-22, 22), rng.uniform(-22, 22), rng.uniform(0, 90)),
            bevel=0.032,
        )
    # Cascading hanging vine leaf clusters draping off front & outer edge of pergola!
    for hy_c in (-0.72, -0.34, 0.16, 0.66):
        for drop in range(3):
            l_bm = leaf_bms[(drop + int(abs(hy_c) * 10)) % 3]
            bm_add_chamfer_box(
                l_bm,
                Vector((pg_x1 + 0.07, hy_c + rng.uniform(-0.05, 0.05), pg_z - 0.05 - drop * 0.12)),
                (0.11, 0.11, 0.095),
                rot_deg(rng.uniform(-22, 22), rng.uniform(-22, 22), rng.uniform(0, 90)),
                bevel=0.030,
            )
    # Wooden wine cask & bench nestled underneath the pergola shade!
    add_wooden_barrel(bm_door, bm_iron, None, Vector((1.08, 0.42, 0.11)), radius=0.20, height=0.46)
    bm_add_chamfer_box(bm_oak, Vector((1.06, -0.34, 0.38)), (0.28, 0.64, 0.052), bevel=0.006)
    for by_leg in (-0.56, -0.12):
        bm_add_chamfer_box(bm_oak, Vector((1.06, by_leg, 0.24)), (0.24, 0.065, 0.26), bevel=0.006)

    parts = [
        ("WFF_Plinth", bm_plinth, mat_plinth, False),
        ("WFF_Quoins", bm_quoin, mat_quoin, False),
        ("WFF_Whitewash", bm_white, mat_whitewash, False),
        ("WFF_BarrelA", bm_tile_a, mat_tile_a, True),
        ("WFF_BarrelB", bm_tile_b, mat_tile_b, True),
        ("WFF_Ridge", bm_ridge, mat_ridge, True),
        ("WFF_OliveShutters", bm_olive, mat_olive, False),
        ("WFF_Oak", bm_oak, mat_oak, False),
        ("WFF_Door", bm_door, mat_door, False),
        ("WFF_Iron", bm_iron, mat_iron, True),
        ("WFF_Glow", bm_glow, mat_glow, False),
        ("WFF_VineWood", bm_vine, mat_vine, True),
        ("WFF_LeafRed", bm_leaf_red, mat_leaf_red, True),
        ("WFF_LeafGold", bm_leaf_gold, mat_leaf_gold, True),
        ("WFF_LeafOlive", bm_leaf_olive, mat_leaf_olive, True),
        ("WFF_Soot", bm_soot, mat_soot, False),
    ]
    finalize_and_export("bldg_west_field_farmhouse", parts, mobile_target_tris=6500)


# ===========================================================================
# 5. BLDG_WAYSIDE_WEST_HOUSE — West Road Wayfarer's Cottage (~3.3 x 2.8, H ~3.28)
# ===========================================================================

def build_wayside_west_house():
    clear_scene()
    rng = random.Random(405)

    mat_plinth = make_pbr_mat("WWH_Plinth", "#5e5a54", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("WWH_Stone", "#746e66", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("WWH_Quoin", "#8d867b", roughness=0.83, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("WWH_Plaster", "#d8cbb2", roughness=0.85, mobile_mat_type=0)
    mat_oak = make_pbr_mat("WWH_Oak", "#443222", roughness=0.80, mobile_mat_type=0)
    mat_door = make_pbr_mat("WWH_Door", "#5f432d", roughness=0.78, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("WWH_BlueShutter", "#3f5666", roughness=0.78, mobile_mat_type=0)
    mat_shing_a = make_pbr_mat("WWH_OakShingleA", "#685542", roughness=0.82, mobile_mat_type=0)
    mat_shing_b = make_pbr_mat("WWH_OakShingleB", "#544434", roughness=0.84, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("WWH_Ridge", "#45372a", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("WWH_Iron", "#27292d", metallic=0.80, roughness=0.36, mobile_mat_type=1)
    mat_glow = make_pbr_mat("WWH_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_water = make_pbr_mat("WWH_TroughWater", "#3a6275", roughness=0.22, mobile_mat_type=0)
    mat_rope = make_pbr_mat("WWH_Rope", "#a68b60", roughness=0.88, mobile_mat_type=0)
    mat_moss = make_pbr_mat("WWH_Moss", "#4e5f38", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("WWH_Soot", "#1f1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_shutter = bmesh.new()
    bm_shing_a = bmesh.new()
    bm_shing_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_water = bmesh.new()
    bm_rope = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    # Shifted slightly back (+Y) so roadside horse hitching rail & stone water trough sit cleanly out front (-Y)!
    cx, cy = 0.04, 0.24
    hx, hy = 1.18, 0.86  # 2.36 x 1.72 lower stone footprint
    z_plinth = 0.20
    z_stone_top = 1.24
    z_eave = 2.06
    z_peak = 3.24  # steep weathered oak-shingle roof!

    # 1. Plinth & Lower Stone Story
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.015)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_stone_top - 0.02, courses=5, q_len=0.25, q_short=0.13, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.72)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.85, 0.28, 1.15, count=12, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 0.72)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.35, 0.28, 1.15, count=9, depth=0.028, rng=rng)

    # 2. Slightly Jettied Half-Timbered Upper Story & Steep Gables
    uhx, uhy = hx + 0.06, hy + 0.06
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy + 0.015), z_stone_top + 0.025)), (uhx * 2.0 + 0.12, 0.105, 0.105), bevel=0.010)
        wy = cy + sy * (uhy + 0.016)
        for xp in (cx - uhx, cx - uhx * 0.45, cx + uhx * 0.45, cx + uhx):
            bm_add_chamfer_box(bm_oak, Vector((xp, wy, 0.5 * (z_stone_top + z_eave - 0.05))), (0.084, 0.068, z_eave - z_stone_top - 0.05), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((cx - uhx + 0.04, wy, z_stone_top + 0.05)), Vector((cx - uhx * 0.45, wy, z_eave - 0.10)), 0.060, 0.066)
        bm_add_beam_between(bm_oak, Vector((cx + uhx - 0.04, wy, z_stone_top + 0.05)), Vector((cx + uhx * 0.45, wy, z_eave - 0.10)), 0.060, 0.066)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.015), cy, z_stone_top + 0.025)), (0.105, uhy * 2.0 + 0.12, 0.105), bevel=0.010)
        wx = cx + sx * (uhx + 0.016)
        for yp in (cy - uhy, cy, cy + uhy):
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.05))), (0.068, 0.084, z_eave - z_stone_top - 0.05), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave + 0.48)), (0.068, uhy * 1.15, 0.078), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.05)), Vector((wx, cy, z_peak - 0.08)), 0.064, 0.072)

    # 3. Steep Weathered Oak-Shingle Roof + Charming Front Shed-Roof Dormer Window!
    add_pitched_shingled_roof(
        bm_shing_a, bm_shing_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_len_x=uhx, half_span_y=uhy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.22,
        courses=9, shingles_per_row=12, shingle_thick=0.028, seed=405,
    )
    # Front-right shed dormer peeking out of the steep front oak-shingle roof!
    dm_x = cx + 0.42
    dm_y_front = cy - uhy + 0.02
    dm_w = 0.68
    dm_z0, dm_z1 = 2.08, 2.66
    bm_add_chamfer_box(bm_plaster, Vector((dm_x, dm_y_front + 0.34, 0.5 * (dm_z0 + dm_z1))), (dm_w, 0.68, dm_z1 - dm_z0), bevel=0.006)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((dm_x + sx * (dm_w * 0.5), dm_y_front - 0.012, 0.5 * (dm_z0 + dm_z1))), (0.068, 0.068, dm_z1 - dm_z0), bevel=0.006)
    # Shed roof over dormer
    dr_y0, dr_y1 = dm_y_front + 0.62, dm_y_front - 0.16
    dr_z0, dr_z1 = 2.82, 2.62
    dr_ang = math.atan2(dr_z0 - dr_z1, dr_y0 - dr_y1)
    dr_rm = Matrix.Rotation(dr_ang, 3, "X")
    dr_nrm = dr_rm @ Vector((0, 0, 1))
    dr_len = math.hypot(dr_y0 - dr_y1, dr_z0 - dr_z1)
    dr_mid = Vector((dm_x, 0.5 * (dr_y0 + dr_y1), 0.5 * (dr_z0 + dr_z1)))
    bm_add_chamfer_box(bm_oak, dr_mid - dr_nrm * 0.026, (dm_w + 0.22, dr_len, 0.048), dr_rm, bevel=0.006)
    for di in range(4):
        tx = dm_x - 0.33 + di * 0.22
        for dr_r in range(3):
            fd = 0.18 + dr_r * 0.32
            pt = Vector((tx, dr_y0 + (dr_y1 - dr_y0) * fd, dr_z0 + (dr_z1 - dr_z0) * fd)) + dr_nrm * (0.016 + 0.005 * (2 - dr_r))
            bm_add_chamfer_box(bm_shing_a if ((di + dr_r) % 2 == 0) else bm_shing_b, pt, (0.20, dr_len * 0.38, 0.024), dr_rm, bevel=0.004)
    # Dormer glowing window
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((dm_x, dm_y_front, 2.37)), Vector((0, -1, 0)), width=0.38, height=0.36, has_shutters=False)

    # 4. Stone Chimney on Left (-X) Side!
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx - hx - 0.18, cy=cy + 0.16, z_bot=0.0, z_mid_step=1.60, z_top=3.34, wx=0.46, wy=0.52, rng=rng)

    # 5. Front Plank Door + Hanging Wrought-Iron Lantern Bracket + Warm Shuttered Windows!
    door_x = cx - 0.42
    door_y = cy - hy
    add_plank_door(bm_oak, bm_door, bm_iron, bm_quoin, door_x=door_x, door_y=door_y, z_base=0.14, door_w=0.72, door_h=1.14, n_planks=5)
    # Hanging Wrought-Iron Lantern Bracket proud right beside the door!
    lan_x = door_x + 0.52
    lan_z = 1.24
    # Wall backplate + projecting scroll arm + diagonal brace
    bm_add_chamfer_box(bm_iron, Vector((lan_x, door_y - 0.024, lan_z - 0.04)), (0.075, 0.024, 0.28), bevel=0.005)
    bm_add_cyl_between(bm_iron, Vector((lan_x, door_y - 0.02, lan_z + 0.06)), Vector((lan_x, door_y - 0.44, lan_z + 0.06)), 0.018, 0.015, segs=7)
    bm_add_cyl_between(bm_iron, Vector((lan_x, door_y - 0.02, lan_z - 0.14)), Vector((lan_x, door_y - 0.34, lan_z + 0.06)), 0.014, 0.014, segs=6)
    # Hanging chain + 4-sided iron lantern cage with glowing amber core!
    lan_c = Vector((lan_x, door_y - 0.40, lan_z - 0.15))
    bm_add_cyl_between(bm_iron, Vector((lan_x, lan_c.y, lan_z + 0.05)), Vector((lan_x, lan_c.y, lan_c.z + 0.12)), 0.012, segs=6)
    bm_add_chamfer_box(bm_iron, lan_c + Vector((0, 0, 0.11)), (0.17, 0.17, 0.055), bevel=0.012)
    bm_add_chamfer_box(bm_iron, lan_c + Vector((0, 0, -0.10)), (0.14, 0.14, 0.035), bevel=0.008)
    bm_add_chamfer_box(bm_glow, lan_c, (0.115, 0.115, 0.175), bevel=0.008)
    for sx in (-0.068, 0.068):
        for sy in (-0.068, 0.068):
            bm_add_cyl_between(bm_iron, lan_c + Vector((sx, sy, -0.09)), lan_c + Vector((sx, sy, 0.09)), 0.010, segs=5)

    # Warm Slate-Blue Shuttered Windows!
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((cx + 0.58, cy - hy, 0.76)), Vector((0, -1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((cx - 0.38, cy - uhy, 1.56)), Vector((0, -1, 0)), width=0.38, height=0.34, has_shutters=True, shutter_open_deg=16.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((cx + uhx, cy, 1.64)), Vector((1, 0, 0)), width=0.42, height=0.40, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((cx + 0.20, cy + hy, 0.78)), Vector((0, 1, 0)), width=0.46, height=0.44, has_shutters=True, shutter_open_deg=12.0)

    # 6. Roadside Exterior Timber Hitching Rail & Carved Stone Horse Water Trough (-Y Front Yard)!
    # A. Timber Hitching Rail on Front-Left roadside (X: -1.32..-0.34, Y: -1.16)
    hr_y = -1.16
    hr_x0, hr_x1 = -1.28, -0.36
    # Grounded stone cobble base strip under hitching posts
    for px in (hr_x0, hr_x1):
        bm_add_chamfer_box(bm_plinth, Vector((px, hr_y, 0.05)), (0.20, 0.20, 0.10), bevel=0.018)
        bm_add_chamfer_box(bm_oak, Vector((px, hr_y, 0.44)), (0.095, 0.095, 0.88), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((px, hr_y, 0.90)), (0.115, 0.115, 0.055), bevel=0.014)
    # Main rounded horizontal hitching rail bar + iron tie rings + looped hitching rope!
    bm_add_cyl_between(bm_door, Vector((hr_x0 - 0.12, hr_y, 0.78)), Vector((hr_x1 + 0.12, hr_y, 0.78)), 0.044, 0.044, segs=10)
    for rx_r in (hr_x0 + 0.24, hr_x1 - 0.24):
        bm_add_cyl_between(bm_iron, Vector((rx_r - 0.02, hr_y, 0.78)), Vector((rx_r + 0.02, hr_y, 0.78)), 0.052, 0.052, segs=10)
    # Draped hemp tie-rope wrapped around rail and hanging loosely
    r_pts = [
        Vector((hr_x0 + 0.36, hr_y - 0.05, 0.81)),
        Vector((hr_x0 + 0.40, hr_y - 0.07, 0.62)),
        Vector((hr_x0 + 0.46, hr_y - 0.05, 0.42)),
        Vector((hr_x0 + 0.52, hr_y - 0.02, 0.56)),
    ]
    for k in range(len(r_pts) - 1):
        bm_add_cyl_between(bm_rope, r_pts[k], r_pts[k + 1], 0.016, 0.015, segs=6)

    # B. Carved Hollow Stone Water Trough for Horses on Front-Right roadside (X: 0.42..1.32, Y: -1.10)!
    tr_cx, tr_cy = 0.88, -1.10
    tr_w, tr_d, tr_h = 0.90, 0.44, 0.40
    # Two stout carved stone feet + hollowed trough basin walls + shimmering water surface!
    for sx in (-0.30, 0.30):
        bm_add_chamfer_box(bm_plinth, Vector((tr_cx + sx, tr_cy, 0.06)), (0.18, 0.38, 0.12), bevel=0.014)
    # Trough bottom slab
    bm_add_chamfer_box(bm_stone, Vector((tr_cx, tr_cy, 0.16)), (tr_w, tr_d, 0.10), bevel=0.014)
    # 4 thick carved stone rim walls creating a true hollow water basin!
    wall_t = 0.085
    bm_add_chamfer_box(bm_quoin, Vector((tr_cx, tr_cy - tr_d * 0.5 + wall_t * 0.5, 0.29)), (tr_w, wall_t, 0.22), bevel=0.012)
    bm_add_chamfer_box(bm_quoin, Vector((tr_cx, tr_cy + tr_d * 0.5 - wall_t * 0.5, 0.29)), (tr_w, wall_t, 0.22), bevel=0.012)
    bm_add_chamfer_box(bm_quoin, Vector((tr_cx - tr_w * 0.5 + wall_t * 0.5, tr_cy, 0.29)), (wall_t, tr_d - wall_t * 1.6, 0.22), bevel=0.012)
    bm_add_chamfer_box(bm_quoin, Vector((tr_cx + tr_w * 0.5 - wall_t * 0.5, tr_cy, 0.29)), (wall_t, tr_d - wall_t * 1.6, 0.22), bevel=0.012)
    # Water fill surface nestled cleanly inside basin!
    bm_add_chamfer_box(bm_water, Vector((tr_cx, tr_cy, 0.335)), (tr_w - wall_t * 1.9, tr_d - wall_t * 1.9, 0.030), bevel=0.0)
    # Cozy wooden supply barrel tucked beside right wall
    add_wooden_barrel(bm_door, bm_iron, bm_water, Vector((cx + hx + 0.24, cy - 0.26, 0.0)), radius=0.20, height=0.46)

    parts = [
        ("WWH_Plinth", bm_plinth, mat_plinth, False),
        ("WWH_Stone", bm_stone, mat_stone, False),
        ("WWH_Quoins", bm_quoin, mat_quoin, False),
        ("WWH_Plaster", bm_plaster, mat_plaster, False),
        ("WWH_Oak", bm_oak, mat_oak, False),
        ("WWH_Door", bm_door, mat_door, False),
        ("WWH_BlueShutters", bm_shutter, mat_shutter, False),
        ("WWH_OakShingleA", bm_shing_a, mat_shing_a, False),
        ("WWH_OakShingleB", bm_shing_b, mat_shing_b, False),
        ("WWH_Ridge", bm_ridge, mat_ridge, False),
        ("WWH_Iron", bm_iron, mat_iron, True),
        ("WWH_Glow", bm_glow, mat_glow, False),
        ("WWH_Water", bm_water, mat_water, False),
        ("WWH_Rope", bm_rope, mat_rope, True),
        ("WWH_Moss", bm_moss, mat_moss, True),
        ("WWH_Soot", bm_soot, mat_soot, False),
    ]
    finalize_and_export("bldg_wayside_west_house", parts, mobile_target_tris=6500)


# ===========================================================================
# 6. BLDG_WAYSIDE_EAST_HOUSE — East Road Quarryman's House (~3.4 x 2.8, H ~3.28)
# ===========================================================================

def build_wayside_east_house():
    clear_scene()
    rng = random.Random(406)

    mat_plinth = make_pbr_mat("WEH_Plinth", "#8d8980", roughness=0.90, mobile_mat_type=0)
    mat_limestone = make_pbr_mat("WEH_Limestone", "#bab5aa", roughness=0.86, mobile_mat_type=0)
    mat_block_lt = make_pbr_mat("WEH_ChiseledStone", "#ccc7bc", roughness=0.82, mobile_mat_type=0)
    mat_block_dk = make_pbr_mat("WEH_RoughStone", "#a19c91", roughness=0.88, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("WEH_DarkSlateA", "#373e47", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("WEH_DarkSlateB", "#2b313a", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("WEH_SlateRidge", "#474f59", roughness=0.80, mobile_mat_type=0)
    mat_oak = make_pbr_mat("WEH_Oak", "#4a3625", roughness=0.82, mobile_mat_type=0)
    mat_wheel_wood = make_pbr_mat("WEH_BarrowWood", "#735438", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("WEH_Iron", "#26282c", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_glow = make_pbr_mat("WEH_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.4, mobile_mat_type=3)
    mat_soot = make_pbr_mat("WEH_Soot", "#1c1b1a", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("WEH_Moss", "#52603c", roughness=0.88, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_lime = bmesh.new()
    bm_blk_lt = bmesh.new()
    bm_blk_dk = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_oak = bmesh.new()
    bm_barrow = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()
    bm_moss = bmesh.new()

    # Shifted slightly left so stacked chiseled blocks & wheelbarrow sit prominently on front-right / right!
    cx, cy = -0.18, 0.14
    hx, hy = 1.14, 0.90  # 2.28 x 1.80 sturdy square-ish quarryman's house
    z_plinth = 0.28
    z_eave = 1.96
    z_peak = 3.04

    # 1. Thick Rough-Hewn Pale Limestone Foundation Plinth & Battered Base!
    add_stone_plinth(bm_plinth, bm_blk_dk, bm_blk_lt, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)

    # 2. Sturdy Pale Limestone Block Walls + Heavy Corner Quoins + Bold Rough-Hewn Ashlar Courses!
    bm_add_chamfer_box(bm_lime, Vector((cx, cy, 0.5 * (z_plinth + z_eave))), (hx * 2.0, hy * 2.0, z_eave - z_plinth), bevel=0.018)
    add_corner_quoins(bm_blk_lt, cx, cy, hx, hy, z_plinth - 0.02, z_eave - 0.04, courses=7, q_len=0.30, q_short=0.16, q_thick=0.036, rng=rng)
    # Generous protruding rough-hewn pale & weathered limestone ashlar blocks (strictly clear of window openings!)
    add_rustic_wall_stones(bm_blk_lt, Vector((cx, cy - hy, 1.62)), Vector((0, -1, 0)), Vector((1, 0, 0)), 1.75, 1.48, 1.84, count=7, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_blk_dk, Vector((cx, cy + hy, 0.48)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.85, 0.36, 0.62, count=8, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_blk_dk, Vector((cx, cy + hy, 1.58)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.85, 1.38, 1.82, count=8, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_blk_lt, Vector((cx - hx, cy, 1.10)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.40, 0.36, 1.84, count=12, depth=0.030, rng=rng)
    add_rustic_wall_stones(bm_blk_dk, Vector((cx + hx, cy, 0.48)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.40, 0.36, 0.62, count=6, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_blk_dk, Vector((cx + hx, cy, 1.58)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.40, 1.38, 1.82, count=6, depth=0.028, rng=rng)
    # Carved limestone cornice belt right below eaves
    bm_add_chamfer_box(bm_blk_lt, Vector((cx, cy, z_eave - 0.04)), (hx * 2.0 + 0.12, hy * 2.0 + 0.12, 0.10), bevel=0.016)

    # 3. Stout 4-Sided Hipped Dark-Slate Roof!
    add_hipped_slate_roof(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_x=hx, half_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang=0.25, courses=7, seed=406,
    )

    # 4. Thick Masonry Quarry-Stone Chimney on Left (-X) Wall!
    add_stone_chimney(
        bm_lime, bm_blk_lt, bm_soot,
        cx=cx - hx - 0.20, cy=cy + 0.14,
        z_bot=0.0, z_mid_step=1.68, z_top=3.28,
        wx=0.58, wy=0.64, rng=rng,
    )

    # 5. Heavy Iron-Banded Oak Door set in Massive Limestone Surround (-Y Front)!
    door_x = cx - 0.36
    door_y = cy - hy
    # Massive dressed limestone lintel & jamb stones
    bm_add_chamfer_box(bm_blk_lt, Vector((door_x, door_y - 0.052, 1.42)), (1.14, 0.15, 0.18), bevel=0.016)
    for sx in (-1.0, 1.0):
        for ji in range(5):
            bm_add_chamfer_box(bm_blk_lt if (ji % 2 == 0) else bm_blk_dk, Vector((door_x + sx * 0.46, door_y - 0.046, 0.28 + ji * 0.24)), (0.18, 0.13, 0.22), bevel=0.014)
    add_plank_door(
        bm_oak, bm_oak, bm_iron, bm_blk_lt,
        door_x=door_x, door_y=door_y, z_base=0.14,
        door_w=0.74, door_h=1.20, n_planks=5, iron_bands=3, has_step=True,
    )
    # Extra forged iron studs along the 3 full-width oak door bands!
    for fz in (0.18, 0.50, 0.82):
        hz = 0.14 + 1.20 * fz
        for sx in (-0.28, 0.0, 0.28):
            bm_add_chamfer_box(bm_iron, Vector((door_x + sx, door_y - 0.064, hz)), (0.030, 0.020, 0.030), bevel=0.005)

    # 6. Sturdy Stone-Framed Warm Lit Windows (thick carved sills & lintels, no shutters)!
    for wpos, wnrm, ww, wh in [
        (Vector((cx + 0.52, cy - hy, 0.96)), Vector((0, -1, 0)), 0.48, 0.50),
        (Vector((cx + hx, cy - 0.10, 0.96)), Vector((1, 0, 0)), 0.46, 0.48),
        (Vector((cx - 0.36, cy + hy, 0.96)), Vector((0, 1, 0)), 0.48, 0.48),
        (Vector((cx + 0.50, cy + hy, 0.96)), Vector((0, 1, 0)), 0.44, 0.46),
    ]:
        add_medieval_window(bm_blk_lt, bm_glow, bm_iron, bm_oak, wpos, wnrm, width=ww, height=wh, has_shutters=False)

    # 7. Piled Chiseled Pale Limestone Blocks + Iron Chisel & Mallet on Right (+X) Side!
    stack_x = cx + hx + 0.38
    stack_y = cy + 0.18
    # Ground-row heavy ashlar blocks
    bm_add_chamfer_box(bm_blk_lt, Vector((stack_x, stack_y - 0.24, 0.14)), (0.44, 0.32, 0.28), rot_deg(0, 0, 4), bevel=0.016)
    bm_add_chamfer_box(bm_blk_dk, Vector((stack_x + 0.04, stack_y + 0.16, 0.14)), (0.42, 0.34, 0.28), rot_deg(0, 0, -6), bevel=0.016)
    bm_add_chamfer_box(bm_blk_lt, Vector((stack_x + 0.02, stack_y + 0.52, 0.13)), (0.38, 0.28, 0.26), rot_deg(0, 0, 8), bevel=0.016)
    # Second tier chiseled blocks
    bm_add_chamfer_box(bm_blk_lt, Vector((stack_x - 0.02, stack_y - 0.04, 0.40)), (0.40, 0.34, 0.24), rot_deg(0, 0, -3), bevel=0.014)
    bm_add_chamfer_box(bm_blk_dk, Vector((stack_x + 0.04, stack_y + 0.34, 0.38)), (0.36, 0.30, 0.24), rot_deg(0, 0, 10), bevel=0.014)
    # Top freshly dressed capstone block + iron quarry chisel & wooden mason's mallet resting on top!
    bm_add_chamfer_box(bm_blk_lt, Vector((stack_x, stack_y + 0.10, 0.62)), (0.34, 0.28, 0.20), rot_deg(0, 0, 12), bevel=0.012)
    bm_add_cyl_between(bm_iron, Vector((stack_x - 0.08, stack_y + 0.04, 0.74)), Vector((stack_x + 0.10, stack_y + 0.14, 0.74)), 0.014, 0.008, segs=6)
    bm_add_cyl_between(bm_barrow, Vector((stack_x - 0.04, stack_y + 0.18, 0.75)), Vector((stack_x + 0.08, stack_y + 0.06, 0.75)), 0.016, 0.014, segs=7)
    bm_add_cyl_between(bm_oak, Vector((stack_x + 0.06, stack_y + 0.02, 0.76)), Vector((stack_x + 0.12, stack_y + 0.10, 0.76)), 0.042, 0.040, segs=8)

    # 8. Handcrafted Wooden Wheelbarrow Loaded with Quarry Stones on Front-Right Yard!
    wb_c = Vector((0.88, -1.04, 0.0))
    wb_rm = Matrix.Rotation(math.radians(-32.0), 3, "Z")  # angled invitingly toward road!

    def wb_pt(lx, ly, lz):
        return wb_c + wb_rm @ Vector((lx, ly, lz))

    # Twin long wooden handles/rails (running along local X from -0.48 handle grip to +0.52 wheel axle)
    for sy in (-0.18, 0.18):
        bm_add_beam_between(bm_barrow, wb_pt(-0.54, sy, 0.34), wb_pt(0.46, sy * 0.55, 0.21), 0.042, 0.046, bevel=0.005)
        # Rear grounded support legs
        bm_add_beam_between(bm_barrow, wb_pt(-0.24, sy * 0.90, 0.28), wb_pt(-0.26, sy * 0.92, 0.0), 0.038, 0.042, bevel=0.004)
    # Angled plank tray box sitting over rails
    tray_rm = wb_rm @ Matrix.Rotation(math.radians(-6.0), 3, "Y")
    bm_add_chamfer_box(bm_barrow, wb_pt(0.02, 0.0, 0.32), (0.56, 0.38, 0.042), tray_rm, bevel=0.005)
    for sy in (-0.20, 0.20):
        bm_add_chamfer_box(bm_barrow, wb_pt(0.02, sy, 0.42), (0.58, 0.036, 0.20), tray_rm @ Matrix.Rotation(math.radians(sy * 35.0), 3, "X"), bevel=0.005)
    bm_add_chamfer_box(bm_barrow, wb_pt(0.28, 0.0, 0.42), (0.040, 0.42, 0.22), tray_rm @ Matrix.Rotation(math.radians(16.0), 3, "Y"), bevel=0.005)
    bm_add_chamfer_box(bm_barrow, wb_pt(-0.24, 0.0, 0.40), (0.038, 0.38, 0.16), tray_rm, bevel=0.005)
    # Iron-rimmed spoked wooden front wheel grounded at Z=0.0 (center z=0.20, r=0.20)!
    wh_c = wb_pt(0.46, 0.0, 0.20)
    wh_r = 0.20
    n_seg = 12
    for k in range(n_seg):
        a0 = 2.0 * math.pi * k / n_seg
        a1 = 2.0 * math.pi * (k + 1) / n_seg
        p0 = wb_pt(0.46 + math.cos(a0) * wh_r, 0.0, 0.20 + math.sin(a0) * wh_r)
        p1 = wb_pt(0.46 + math.cos(a1) * wh_r, 0.0, 0.20 + math.sin(a1) * wh_r)
        bm_add_cyl_between(bm_iron, p0, p1, 0.024, 0.024, segs=6)
    for k in range(6):
        ang = math.pi * k / 6.0
        p0 = wb_pt(0.46 + math.cos(ang) * (wh_r - 0.015), 0.0, 0.20 + math.sin(ang) * (wh_r - 0.015))
        p1 = wb_pt(0.46 - math.cos(ang) * (wh_r - 0.015), 0.0, 0.20 - math.sin(ang) * (wh_r - 0.015))
        bm_add_cyl_between(bm_barrow, p0, p1, 0.015, 0.015, segs=6)
    bm_add_cyl_between(bm_iron, wb_pt(0.46, -0.14, 0.20), wb_pt(0.46, 0.14, 0.20), 0.022, 0.022, segs=8)
    # Rough quarry stone chunks piled inside the wheelbarrow tray!
    bm_add_chamfer_box(bm_blk_lt, wb_pt(0.06, -0.04, 0.44), (0.24, 0.20, 0.18), wb_rm @ rot_deg(8, -12, 18), bevel=0.024)
    bm_add_chamfer_box(bm_blk_dk, wb_pt(-0.08, 0.06, 0.43), (0.20, 0.18, 0.16), wb_rm @ rot_deg(-10, 8, -22), bevel=0.022)
    bm_add_chamfer_box(bm_blk_lt, wb_pt(0.14, 0.06, 0.48), (0.16, 0.16, 0.14), wb_rm @ rot_deg(12, 14, 30), bevel=0.022)

    parts = [
        ("WEH_Plinth", bm_plinth, mat_plinth, False),
        ("WEH_Limestone", bm_lime, mat_limestone, False),
        ("WEH_ChiseledStone", bm_blk_lt, mat_block_lt, False),
        ("WEH_RoughStone", bm_blk_dk, mat_block_dk, False),
        ("WEH_DarkSlateA", bm_slate_a, mat_slate_a, False),
        ("WEH_DarkSlateB", bm_slate_b, mat_slate_b, False),
        ("WEH_SlateRidge", bm_ridge, mat_ridge, False),
        ("WEH_Oak", bm_oak, mat_oak, False),
        ("WEH_BarrowWood", bm_barrow, mat_wheel_wood, False),
        ("WEH_Iron", bm_iron, mat_iron, True),
        ("WEH_Glow", bm_glow, mat_glow, False),
        ("WEH_Soot", bm_soot, mat_soot, False),
        ("WEH_Moss", bm_moss, mat_moss, True),
    ]
    finalize_and_export("bldg_wayside_east_house", parts, mobile_target_tris=6500)


# ===========================================================================
# Main Batch Driver
# ===========================================================================

BUILDERS = {
    "bldg_miller_farmhouse": build_miller_farmhouse,
    "bldg_tenant_farm_ostal": build_tenant_farm_ostal,
    "bldg_grain_barn": build_grain_barn,
    "bldg_west_field_farmhouse": build_west_field_farmhouse,
    "bldg_wayside_west_house": build_wayside_west_house,
    "bldg_wayside_east_house": build_wayside_east_house,
}


def main():
    argv = sys.argv
    targets = []
    if "--" in argv:
        targets = [a for a in argv[argv.index("--") + 1:] if a in BUILDERS]
    if not targets:
        targets = list(BUILDERS.keys())
    for bid in targets:
        print(f"\n=== BUILDING {bid} ===")
        BUILDERS[bid]()
    print("\n=== BATCH 4 COMPLETE ===")


if __name__ == "__main__":
    main()
