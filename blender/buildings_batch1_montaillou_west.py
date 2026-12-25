"""
MONTAILLOU: THE SEVEN HEARTHS — Batch 1 Medieval Pyrenean Buildings (Upper & West Ostals)
Blender 5.2.1 Studio Diorama Architectural Sculptor

Sculpts, exports (.glb + mobile .json), and renders 4-angle QA sheets for 6 unique buildings:
  1. bldg_maury_shepherd_ostal — Maury Shepherd Ostal (low wide stone + sheep-fold lean-to, terracotta tiles)
  2. bldg_parish_rectory       — Parish Rectory & Chapel House (tall cut-stone, slate bell-cote + bronze bell)
  3. bldg_upper_weaver_ostal   — Upper Weaver's Ostal (jettied 2-story half-timber, indigo/ochre drying rack)
  4. bldg_herbalist_ostal      — Planissoles Herbalist Ostal (mossy-slate, glass conservatory, flower-boxes, herbs)
  5. bldg_woodcutter_cottage   — West Lane Woodcutter Cottage (notched log cabin, wide porch, firewood, stump+axe)
  6. bldg_southwest_ostal      — South-West Ostal (L-shaped stone ostal, exterior stone stairs, covered balcony, wine barrels)

Scale: 1.0 Blender unit = 1 tile. Front entrance faces -Y; grounded cleanly at Z = 0.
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
# Shared Custom Architectural & Prop Helpers (Zero Z-Fighting, Matte PBR)
# ---------------------------------------------------------------------------

def finalize_parts(parts):
    """Convert (name, bm, mat, smooth) tuples into linked scene mesh objects."""
    objs = []
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()
    return objs


def add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=0.20, rng=None, n_x=7, n_y=6):
    """Build a solid beveled fieldstone plinth grounded at Z=0 with perimeter cobbles & moss tufts."""
    if rng is None:
        rng = random.Random(19)
    bm_add_chamfer_box(
        bm_plinth,
        Vector((cx, cy, z_plinth * 0.5)),
        (hx * 2.0 + 0.18, hy * 2.0 + 0.18, z_plinth),
        bevel=0.032,
        segs=1,
    )
    for sy in (-1.0, 1.0):
        for i in range(n_x):
            fx = cx - hx - 0.03 + (2.0 * hx + 0.06) * (i / float(max(1, n_x - 1)))
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 0) else bm_quoin,
                Vector((fx, cy + sy * (hy + 0.082), z_plinth * 0.52)),
                (rng.uniform(0.22, 0.34), 0.105, rng.uniform(z_plinth * 0.78, z_plinth * 1.04)),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.016,
            )
    for sx in (-1.0, 1.0):
        for i in range(n_y):
            fy = cy - hy + (2.0 * hy) * (i / float(max(1, n_y - 1)))
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 1) else bm_quoin,
                Vector((cx + sx * (hx + 0.082), fy, z_plinth * 0.52)),
                (0.105, rng.uniform(0.20, 0.30), rng.uniform(z_plinth * 0.78, z_plinth * 1.04)),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.016,
            )
    if bm_moss is not None:
        for _ in range(5):
            side = rng.choice(["-Y", "+Y", "-X", "+X"])
            if side == "-Y":
                mx = cx + rng.uniform(-hx, hx)
                my = cy - hy - rng.uniform(0.08, 0.14)
            elif side == "+Y":
                mx = cx + rng.uniform(-hx, hx)
                my = cy + hy + rng.uniform(0.08, 0.14)
            elif side == "-X":
                mx = cx - hx - rng.uniform(0.08, 0.14)
                my = cy + rng.uniform(-hy, hy)
            else:
                mx = cx + hx + rng.uniform(0.08, 0.14)
                my = cy + rng.uniform(-hy, hy)
            bm_add_chamfer_box(
                bm_moss,
                Vector((mx, my, 0.042)),
                (rng.uniform(0.18, 0.30), rng.uniform(0.12, 0.22), 0.080),
                rot_deg(0, 0, rng.uniform(0, 90)),
                bevel=0.028,
            )


def add_plank_door(
    bm_frame,
    bm_door,
    bm_iron,
    bm_step,
    center_base,
    normal=Vector((0, -1, 0)),
    width=0.74,
    height=1.20,
    z_step=0.12,
    n_planks=5,
    arched=False,
    double_door=False,
    include_step=True,
):
    """Build a proud-framed beveled plank oak door with iron hinges, pull ring & optional stone step."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix((
        (right.x, n.x, up.x),
        (right.y, n.y, up.y),
        (right.z, n.z, up.z),
    ))
    base = Vector(center_base)  # on wall plane at z_floor (e.g. z_step)

    if include_step and bm_step is not None and z_step > 0.02:
        step_c = Vector((base.x, base.y, z_step * 0.5)) + n * 0.18
        bm_add_chamfer_box(bm_step, step_c, (width + 0.28, 0.38, z_step), rot3, bevel=0.016)

    # Side jambs (+0.036 proud of wall)
    jamb_h = height * (0.72 if arched else 1.0)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_frame,
            base + right * (sx * (width * 0.5 + 0.050)) + n * 0.036 + up * (jamb_h * 0.5),
            (0.098, 0.092, jamb_h),
            rot3,
            bevel=0.010,
        )

    if not arched:
        # Flat heavy lintel
        bm_add_chamfer_box(
            bm_frame,
            base + n * 0.042 + up * (height + 0.046),
            (width + 0.24, 0.105, 0.100),
            rot3,
            bevel=0.010,
        )
        # Individual vertical beveled planks (+0.020 proud, strictly behind frame & hinges)
        pw = width / float(n_planks)
        for pi in range(n_planks):
            u = -width * 0.5 + (pi + 0.5) * pw
            bm_add_chamfer_box(
                bm_door,
                base + right * u + n * 0.020 + up * (height * 0.5),
                (pw * 0.94, 0.044, height - 0.01),
                rot3,
                bevel=0.006,
            )
    else:
        # Arch surround voussoirs + arched plank panel
        r_arch = width * 0.5
        z_spring = height - r_arch
        segs = 10
        for i in range(segs):
            a0 = math.pi * (i / float(segs))
            a1 = math.pi * ((i + 1) / float(segs))
            am = 0.5 * (a0 + a1)
            r_mid = r_arch + 0.052
            pos = base + right * (math.cos(am) * r_mid) + up * (z_spring + math.sin(am) * r_mid) + n * 0.040
            v_rot = rot3 @ Matrix.Rotation(am - math.pi * 0.5, 3, "Y")
            seg_len = (math.pi * r_mid / float(segs)) * 0.94
            bm_add_chamfer_box(bm_frame, pos, (seg_len, 0.098, 0.098), v_rot, bevel=0.008)
        # Vertical planks trimmed to arch curve
        pw = width / float(n_planks)
        for pi in range(n_planks):
            u = -width * 0.5 + (pi + 0.5) * pw
            arch_extra = math.sqrt(max(0.0, r_arch * r_arch - u * u))
            ph = z_spring + arch_extra
            bm_add_chamfer_box(
                bm_door,
                base + right * u + n * 0.020 + up * (ph * 0.5),
                (pw * 0.94, 0.044, ph),
                rot3,
                bevel=0.005,
            )

    # Forged iron strap hinges + pull ring(s) (+0.048 proud, strictly clear of planks)
    if double_door:
        # Central dark vertical split strip
        bm_add_chamfer_box(bm_iron, base + n * 0.044 + up * (height * 0.45), (0.022, 0.016, height * 0.88), rot3, bevel=0.003)
        for sx in (-1.0, 1.0):
            for hf in (0.22, 0.62):
                bm_add_chamfer_box(
                    bm_iron,
                    base + right * (sx * width * 0.30) + n * 0.048 + up * (height * hf),
                    (width * 0.36, 0.018, 0.044),
                    rot3,
                    bevel=0.004,
                )
            hp = base + right * (sx * 0.09) + n * 0.052 + up * (height * 0.42)
            bm_add_chamfer_box(bm_iron, hp, (0.046, 0.020, 0.078), rot3, bevel=0.004)
    else:
        for hf in (0.24, 0.72):
            bm_add_chamfer_box(
                bm_iron,
                base + right * (-width * 0.16) + n * 0.048 + up * (height * hf),
                (width * 0.62, 0.018, 0.048),
                rot3,
                bevel=0.004,
            )
            bm_add_cyl_between(
                bm_iron,
                base + right * (-width * 0.46) + n * 0.054 + up * (height * hf - 0.036),
                base + right * (-width * 0.46) + n * 0.054 + up * (height * hf + 0.036),
                0.016,
                segs=7,
            )
        hp = base + right * (width * 0.32) + n * 0.052 + up * (height * 0.46)
        bm_add_chamfer_box(bm_iron, hp, (0.052, 0.020, 0.088), rot3, bevel=0.005)
        for rk in range(8):
            a0 = 2.0 * math.pi * rk / 8.0
            a1 = 2.0 * math.pi * (rk + 1) / 8.0
            p0 = hp + right * (math.cos(a0) * 0.038) + n * 0.022 + up * (-0.042 + math.sin(a0) * 0.038)
            p1 = hp + right * (math.cos(a1) * 0.038) + n * 0.022 + up * (-0.042 + math.sin(a1) * 0.038)
            bm_add_cyl_between(bm_iron, p0, p1, 0.009, segs=6)


def add_pitched_shingled_roof_y(
    bm_roof_a,
    bm_roof_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_span_x,
    half_len_y,
    z_eave,
    z_peak,
    overhang_x=0.22,
    overhang_y=0.24,
    courses=7,
    shingles_per_row=10,
    shingle_thick=0.028,
    seed=23,
):
    """Pitched shingled roof with ridge running along the Y axis (front-gabled or cross-gable)."""
    rng = random.Random(seed)
    dx_half = half_span_x + overhang_x
    dy_half = half_len_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_x
    slope_ang = math.atan2(rise, run)

    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang_x * (rise / run)
    slope_len = math.hypot(dx_half, z_peak - z_eave_tip)

    # 1. Solid dark timber sheathing slabs
    sheath_thick = 0.070
    for sx in (-1.0, 1.0):
        mid_x = cx + sx * (dx_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        ry = sx * slope_ang
        rmat = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((mid_x, cy, mid_z)) - n_out * (sheath_thick * 0.52),
            (slope_len + 0.04, dy_half * 2.0 - 0.04, sheath_thick),
            rmat,
            bevel=0.008,
        )

    # 2. Eave rafter tails & front/back gable bargeboards
    n_rafters = max(5, int(dy_half * 4.2))
    for i in range(n_rafters):
        ty = -dy_half + 0.10 + (2.0 * dy_half - 0.20) * (i / float(max(1, n_rafters - 1)))
        for sx in (-1.0, 1.0):
            p_top = Vector((cx + sx * (half_span_x * 0.65), cy + ty, z_eave + (z_peak - z_eave) * 0.35 - 0.085))
            p_bot = Vector((cx + sx * (dx_half + 0.05), cy + ty, z_eave_tip - 0.075))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.058, 0.064, bevel=0.006)

    for sy in (-1.0, 1.0):
        by = cy + sy * (dy_half - 0.025)
        for sx in (-1.0, 1.0):
            p_pk = Vector((cx, by, z_peak - 0.045))
            p_ev = Vector((cx + sx * (dx_half + 0.02), by, z_eave_tip - 0.055))
            bm_add_beam_between(bm_wood, p_pk, p_ev, 0.052, 0.102, bevel=0.008)

    # 3. Overlapping staggered courses of hand-laid shingles
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    total_w = dy_half * 2.04
    base_sh_w = total_w / float(shingles_per_row)

    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat_base = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0, -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            step_lift = 0.014 + 0.005 * (ci % 2)
            tilt_extra = -sx * math.radians(3.4)
            rmat_c = Matrix.Rotation(ry + tilt_extra, 3, "Y")

            stagger = (0.5 * base_sh_w) if (ci % 2 == 1) else 0.0
            n_row = shingles_per_row + (1 if ci % 2 == 1 else 0)
            for si in range(n_row):
                y0 = -dy_half * 1.02 - stagger + si * base_sh_w
                y1 = y0 + base_sh_w
                cy0 = max(-dy_half * 1.02, y0)
                cy1 = min(dy_half * 1.02, y1)
                sw = cy1 - cy0
                if sw < 0.05:
                    continue
                sh_y = cy + 0.5 * (cy0 + cy1)
                dist_from_peak = frac_down * slope_len
                base_pt = Vector((cx, sh_y, z_peak)) + down_dir * dist_from_peak
                j_out = rng.uniform(-0.004, 0.008)
                j_rot = Matrix.Rotation(rng.uniform(-0.03, 0.03), 3, "X")
                center = base_pt + n_out * (step_lift + j_out)
                target_bm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(
                    target_bm,
                    center,
                    (sh_len, sw * 0.94, shingle_thick),
                    rmat_c @ j_rot,
                    bevel=0.006,
                    segs=1,
                )

    # 4. Sculpted overlapping ridge cap tiles along Y
    n_ridge = max(7, int(dy_half * 5.6))
    r_step = (dy_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        ry_pos = cy - dy_half * 1.02 + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((cx, ry_pos, z_peak + 0.056 + 0.006 * (ri % 2))),
            (0.20, r_step * 0.96, 0.092),
            Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "X"),
            bevel=0.024,
            segs=1,
        )


def add_terracotta_barrel_roof(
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
    cols=13,
    rows=5,
    seed=31,
):
    """Build a warm Pyrenean terracotta barrel-tile pitched roof (ridge along X) with ribbed curved clay tiles."""
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)

    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_peak - z_eave_tip)

    # Solid timber sheathing + terracotta under-pan layer
    sheath_thick = 0.068
    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * (sheath_thick * 0.55),
            (dx_half * 2.0 - 0.04, slope_len + 0.04, sheath_thick),
            rmat,
            bevel=0.008,
        )
        # Warm under-tile terracotta bed sitting cleanly on sheathing
        bm_add_chamfer_box(
            bm_tile_b,
            Vector((cx, mid_y, mid_z)) + n_out * 0.012,
            (dx_half * 2.02, slope_len + 0.02, 0.028),
            rmat,
            bevel=0.004,
        )

    # Eave rafter tails & bargeboards
    n_rafters = max(6, int(dx_half * 4.4))
    for i in range(n_rafters):
        tx = -dx_half + 0.10 + (2.0 * dx_half - 0.20) * (i / float(max(1, n_rafters - 1)))
        for sy in (-1.0, 1.0):
            p_top = Vector((cx + tx, cy + sy * (half_span_y * 0.65), z_eave + (z_peak - z_eave) * 0.35 - 0.085))
            p_bot = Vector((cx + tx, cy + sy * (dy_half + 0.05), z_eave_tip - 0.075))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.058, 0.064, bevel=0.006)
    for sx in (-1.0, 1.0):
        bx = cx + sx * (dx_half - 0.025)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(
                bm_wood,
                Vector((bx, cy, z_peak - 0.045)),
                Vector((bx, cy + sy * (dy_half + 0.02), z_eave_tip - 0.055)),
                0.050,
                0.098,
                bevel=0.008,
            )

    # Barrel-tile ribs running down both slopes (each rib composed of overlapping tapered cylinders!)
    col_step = (dx_half * 2.00) / float(cols)
    row_len = slope_len / float(rows)
    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()

        for ci in range(cols):
            tx = cx - dx_half + (ci + 0.5) * col_step
            for ri in range(rows):
                d0 = ri * row_len
                d1 = min(slope_len + 0.04, (ri + 1) * row_len + 0.03)
                p0 = Vector((tx, cy, z_peak)) + down_dir * d0 + n_out * (0.044 + rng.uniform(-0.003, 0.005))
                p1 = Vector((tx, cy, z_peak)) + down_dir * d1 + n_out * (0.054 + rng.uniform(-0.003, 0.005))
                target = bm_tile_a if ((ci + ri) % 2 == 0) else bm_tile_b
                rad = col_step * 0.34
                bm_add_cyl_between(target, p0, p1, rad * 0.86, rad * 1.02, segs=6, cap=True)

    # Curved terracotta barrel ridge caps along X
    n_ridge = max(9, int(dx_half * 5.6))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        rx0 = cx - dx_half * 1.02 + ri * r_step
        rx1 = rx0 + r_step * 1.04
        bm_add_cyl_between(
            bm_ridge,
            Vector((rx0, cy, z_peak + 0.055)),
            Vector((rx1, cy, z_peak + 0.062)),
            0.092,
            0.104,
            segs=7,
            cap=True,
        )


def add_lean_to_roof(
    bm_roof_a,
    bm_roof_b,
    bm_wood,
    x_min,
    x_max,
    y_min,
    y_max,
    z_high,
    z_low,
    slope_dir="+X",
    style="shingle",
    courses=4,
    cols=6,
    seed=41,
):
    """Build a crisp sloped lean-to roof sloping toward '+X', '-X', '-Y', or '+Y'."""
    rng = random.Random(seed)
    cx = 0.5 * (x_min + x_max)
    cy = 0.5 * (y_min + y_max)
    wx = x_max - x_min
    wy = y_max - y_min
    mid_z = 0.5 * (z_high + z_low)

    if slope_dir in ("+X", "-X"):
        sx = 1.0 if slope_dir == "+X" else -1.0
        ang = math.atan2(z_high - z_low, wx)
        rmat = Matrix.Rotation(sx * ang, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        slope_len = math.hypot(wx, z_high - z_low)
        down_dir = Vector((sx * math.cos(ang), 0, -math.sin(ang))).normalized()
        top_x = x_min if sx > 0 else x_max

        # Solid sheathing
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, cy, mid_z)) - n_out * 0.028,
            (slope_len + 0.04, wy, 0.055),
            rmat,
            bevel=0.006,
        )
        if style == "terracotta":
            bm_add_chamfer_box(bm_roof_b, Vector((cx, cy, mid_z)) + n_out * 0.012, (slope_len + 0.02, wy + 0.02, 0.022), rmat, bevel=0.004)
            c_step = wy / float(cols)
            r_len = slope_len / float(courses)
            for ci in range(cols):
                ty = y_min + (ci + 0.5) * c_step
                for ri in range(courses):
                    p0 = Vector((top_x, ty, z_high)) + down_dir * (ri * r_len) + n_out * 0.038
                    p1 = Vector((top_x, ty, z_high)) + down_dir * min(slope_len + 0.03, (ri + 1) * r_len + 0.02) + n_out * 0.046
                    bm_add_cyl_between(bm_roof_a if ((ci + ri) % 2 == 0) else bm_roof_b, p0, p1, c_step * 0.30, c_step * 0.36, segs=6, cap=True)
        else:
            r_step = slope_len / float(courses)
            c_step = wy / float(cols)
            for ri in range(courses):
                frac = (ri + 0.5) / float(courses)
                for ci in range(cols):
                    ty = y_min + (ci + 0.5) * c_step
                    pt = Vector((top_x, ty, z_high)) + down_dir * (frac * slope_len) + n_out * (0.018 + 0.005 * (ri % 2))
                    bm_add_chamfer_box(
                        bm_roof_a if ((ri + ci) % 2 == 0) else bm_roof_b,
                        pt,
                        (r_step * 1.18, c_step * 0.94, 0.026),
                        rmat,
                        bevel=0.005,
                    )
    else:
        sy = 1.0 if slope_dir == "+Y" else -1.0
        ang = math.atan2(z_high - z_low, wy)
        rmat = Matrix.Rotation(-sy * ang, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        slope_len = math.hypot(wy, z_high - z_low)
        down_dir = Vector((0, sy * math.cos(ang), -math.sin(ang))).normalized()
        top_y = y_min if sy > 0 else y_max

        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, cy, mid_z)) - n_out * 0.028,
            (wx, slope_len + 0.04, 0.055),
            rmat,
            bevel=0.006,
        )
        r_step = slope_len / float(courses)
        c_step = wx / float(cols)
        for ri in range(courses):
            frac = (ri + 0.5) / float(courses)
            for ci in range(cols):
                tx = x_min + (ci + 0.5) * c_step
                pt = Vector((tx, top_y, z_high)) + down_dir * (frac * slope_len) + n_out * (0.018 + 0.005 * (ri % 2))
                bm_add_chamfer_box(
                    bm_roof_a if ((ri + ci) % 2 == 0) else bm_roof_b,
                    pt,
                    (c_step * 0.94, r_step * 1.18, 0.026),
                    rmat,
                    bevel=0.005,
                )


def add_arched_chapel_window(bm_stone, bm_glow, bm_iron, center, normal, width=0.40, height=0.84):
    """Build a tall Romanesque/Gothic arched warm-amber leaded chapel window with carved stone hood molding."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix((
        (right.x, n.x, up.x),
        (right.y, n.y, up.y),
        (right.z, n.z, up.z),
    ))
    c = Vector(center)
    r_arch = width * 0.5
    rect_h = height - r_arch
    z_bot = -height * 0.5
    z_spring = z_bot + rect_h

    # Protruding stone sill (+0.050 proud)
    bm_add_chamfer_box(bm_stone, c + n * 0.046 + up * (z_bot - 0.036), (width + 0.18, 0.11, 0.068), rot3, bevel=0.010)
    # Stone jambs (+0.032 proud)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_stone,
            c + right * (sx * (width * 0.5 + 0.034)) + n * 0.030 + up * (z_bot + rect_h * 0.5),
            (0.068, 0.072, rect_h),
            rot3,
            bevel=0.008,
        )
    # Stone arch hood voussoirs (+0.036 proud)
    segs = 8
    for i in range(segs):
        a0 = math.pi * (i / float(segs))
        a1 = math.pi * ((i + 1) / float(segs))
        am = 0.5 * (a0 + a1)
        r_mid = r_arch + 0.036
        pos = c + right * (math.cos(am) * r_mid) + up * (z_spring + math.sin(am) * r_mid) + n * 0.034
        v_rot = rot3 @ Matrix.Rotation(am - math.pi * 0.5, 3, "Y")
        seg_len = (math.pi * r_mid / float(segs)) * 0.96
        bm_add_chamfer_box(bm_stone, pos, (seg_len, 0.078, 0.068), v_rot, bevel=0.007)

    # Warm-amber arched leaded glass pane (+0.018 proud, recessed cleanly inside stone frame!)
    bm_add_chamfer_box(bm_glow, c + n * 0.018 + up * (z_bot + rect_h * 0.5), (width * 0.96, 0.022, rect_h), rot3, bevel=0.0)
    # Semicircular glass arch fill
    v_center_f = bm_glow.verts.new(c + n * 0.028 + up * z_spring)
    v_center_b = bm_glow.verts.new(c + n * 0.008 + up * z_spring)
    ring_f, ring_b = [], []
    for i in range(segs + 1):
        ang = math.pi * (i / float(segs))
        pt = c + right * (math.cos(ang) * r_arch * 0.96) + up * (z_spring + math.sin(ang) * r_arch * 0.96)
        ring_f.append(bm_glow.verts.new(pt + n * 0.028))
        ring_b.append(bm_glow.verts.new(pt + n * 0.008))
    for i in range(segs):
        bm_glow.faces.new((v_center_f, ring_f[i], ring_f[i + 1]))
        bm_glow.faces.new((v_center_b, ring_b[i + 1], ring_b[i]))
        bm_glow.faces.new((ring_f[i], ring_b[i], ring_b[i + 1], ring_f[i + 1]))

    # Proud dark iron gothic tracery mullions (+0.034 proud, strictly clear of glass!)
    bm_add_chamfer_box(bm_iron, c + n * 0.034 + up * (z_bot + height * 0.48), (0.022, 0.016, height * 0.94), rot3, bevel=0.002)
    for fz in (0.24, 0.50, 0.72):
        bm_add_chamfer_box(bm_iron, c + n * 0.034 + up * (z_bot + height * fz), (width * 0.92, 0.016, 0.020), rot3, bevel=0.002)
    # Tiny leaded diamond ring at arch crown
    for k in range(6):
        a0 = 2.0 * math.pi * k / 6.0
        a1 = 2.0 * math.pi * (k + 1) / 6.0
        r_ring = r_arch * 0.42
        p0 = c + right * (math.cos(a0) * r_ring) + up * (z_spring + r_arch * 0.44 + math.sin(a0) * r_ring) + n * 0.036
        p1 = c + right * (math.cos(a1) * r_ring) + up * (z_spring + r_arch * 0.44 + math.sin(a1) * r_ring) + n * 0.036
        bm_add_cyl_between(bm_iron, p0, p1, 0.008, segs=5)


def add_wool_sack(bm_sack, bm_twine, pos_bottom, radius=0.17, height=0.38, lean_deg=(0, 0, 0)):
    """Build a plump, hand-tied burlap wool sack with gathered neck and hemp twine."""
    c = Vector(pos_bottom)
    rot3 = rot_deg(*lean_deg)
    segs = 10
    prof = [
        (0.00, radius * 0.78),
        (height * 0.20, radius * 1.04),
        (height * 0.52, radius * 1.00),
        (height * 0.78, radius * 0.72),
        (height * 0.88, radius * 0.34),
        (height * 1.00, radius * 0.46),
    ]
    rings = []
    for rz, rr in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            # Subtle organic lumpiness
            bulge = 1.0 + 0.06 * math.sin(3.0 * a + rz * 6.0)
            local = Vector((math.cos(a) * rr * bulge, math.sin(a) * rr * bulge * 0.88, rz))
            ring.append(bm_sack.verts.new(c + rot3 @ local))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_sack.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_sack.faces.new(list(reversed(rings[0])))
    bm_sack.faces.new(rings[-1])

    # Hemp twine band around the cinched neck
    neck_p0 = c + rot3 @ Vector((0, 0, height * 0.85))
    neck_p1 = c + rot3 @ Vector((0, 0, height * 0.90))
    bm_add_cyl_between(bm_twine, neck_p0, neck_p1, radius * 0.40, radius * 0.40, segs=10, cap=True)


def add_flower_box(bm_wood, bm_soil, bm_leaf, bm_flower_a, bm_flower_b, center, normal, width=0.52, rng=None):
    """Build a rustic wooden window flower-box bursting with herbs and colorful alpine blossoms."""
    if rng is None:
        rng = random.Random(77)
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix((
        (right.x, n.x, up.x),
        (right.y, n.y, up.y),
        (right.z, n.z, up.z),
    ))
    c = Vector(center)
    box_d = 0.16
    box_h = 0.14
    bc = c + n * (box_d * 0.55)

    # Plank trough + corner brackets
    bm_add_chamfer_box(bm_wood, bc, (width, box_d, box_h), rot3, bevel=0.008)
    for sx in (-0.36, 0.36):
        bm_add_chamfer_box(bm_wood, bc + right * (sx * width) - up * (box_h * 0.72) - n * 0.02, (0.045, 0.11, 0.075), rot3, bevel=0.005)
    # Dark soil bed on top
    bm_add_chamfer_box(bm_soil, bc + up * (box_h * 0.48), (width - 0.04, box_d - 0.04, 0.028), rot3, bevel=0.004)
    # Lush herb leaf clumps + blossoms
    n_tufts = 6
    for ti in range(n_tufts):
        u = -width * 0.38 + (width * 0.76) * (ti / float(n_tufts - 1))
        tc = bc + right * u + n * rng.uniform(-0.02, 0.03) + up * (box_h * 0.56 + rng.uniform(0.01, 0.04))
        bm_add_chamfer_box(
            bm_leaf,
            tc,
            (rng.uniform(0.09, 0.13), rng.uniform(0.08, 0.12), rng.uniform(0.07, 0.11)),
            rot3 @ rot_deg(rng.uniform(-14, 14), rng.uniform(-14, 14), rng.uniform(0, 90)),
            bevel=0.028,
        )
        # Tiny colorful blossom buds poking above leaves
        f_bm = bm_flower_a if (ti % 2 == 0) else bm_flower_b
        for bi in range(2):
            fc = tc + right * rng.uniform(-0.03, 0.03) + n * rng.uniform(-0.02, 0.03) + up * rng.uniform(0.045, 0.075)
            bm_add_chamfer_box(f_bm, fc, (0.040, 0.040, 0.042), rot_deg(rng.uniform(0, 45), rng.uniform(0, 45), rng.uniform(0, 90)), bevel=0.014)


def add_hanging_herb_bundle(bm_herb, bm_twine, top_pt, length=0.28, rad=0.052):
    """Build an upside-down drying herb bundle hanging beneath eaves."""
    top = Vector(top_pt)
    bm_add_cyl_between(bm_twine, top, top - Vector((0, 0, 0.05)), 0.010, 0.014, segs=6, cap=True)
    bm_add_cyl_between(bm_herb, top - Vector((0, 0, 0.04)), top - Vector((0, 0, length)), rad * 0.42, rad * 1.15, segs=7, cap=True)
    bm_add_cyl_between(bm_twine, top - Vector((0, 0, 0.07)), top - Vector((0, 0, 0.095)), rad * 0.62, rad * 0.62, segs=7, cap=True)


# ===========================================================================
# 1. BLDG_MAURY_SHEPHERD_OSTAL — Maury Shepherd Ostal
# ===========================================================================

def build_maury_shepherd_ostal():
    clear_scene()
    rng = random.Random(1101)

    # Distinct warm terracotta + cream limewash + sage-green shutter palette
    mat_plinth = make_pbr_mat("Maury_Plinth", "#6e675b", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Maury_Stone", "#857a6b", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Maury_Quoin", "#9c917f", roughness=0.83, mobile_mat_type=0)
    mat_lime = make_pbr_mat("Maury_Limewash", "#e5dac1", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Maury_Oak", "#563f2a", roughness=0.82, mobile_mat_type=0)
    mat_door = make_pbr_mat("Maury_Door", "#6a4c32", roughness=0.80, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("Maury_SageShutter", "#5a7254", roughness=0.78, mobile_mat_type=0)
    mat_terra_a = make_pbr_mat("Maury_TerraA", "#be5f3b", roughness=0.82, mobile_mat_type=0)
    mat_terra_b = make_pbr_mat("Maury_TerraB", "#a44b2c", roughness=0.84, mobile_mat_type=0)
    mat_terra_r = make_pbr_mat("Maury_TerraRidge", "#cc6e48", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Maury_Iron", "#2b2c30", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Maury_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_wool_a = make_pbr_mat("Maury_WoolA", "#d6ccb4", roughness=0.90, mobile_mat_type=0)
    mat_wool_b = make_pbr_mat("Maury_WoolB", "#c0b49a", roughness=0.90, mobile_mat_type=0)
    mat_straw = make_pbr_mat("Maury_Straw", "#cdb063", roughness=0.90, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Maury_Moss", "#52633a", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Maury_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_lime = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_shutter = bmesh.new()
    bm_terra_a = bmesh.new()
    bm_terra_b = bmesh.new()
    bm_terra_r = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_wool_a = bmesh.new()
    bm_wool_b = bmesh.new()
    bm_straw = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    # Main low wide farmhouse body on left, leaving right (+X) for attached sheep-fold lean-to
    cx, cy = -0.36, 0.0
    hx, hy = 1.14, 0.96
    z_plinth = 0.18
    z_stone_top = 1.16
    z_eave = 1.98
    z_peak = 2.82

    # 1. Grounded fieldstone plinth covering house + sheep-fold yard
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng)
    # Low cobbled earth pad under right sheep-fold
    fold_x0 = cx + hx
    fold_x1 = fold_x0 + 0.96
    fold_y0 = cy - 0.84
    fold_y1 = cy + 0.86
    bm_add_chamfer_box(bm_plinth, Vector((0.5 * (fold_x0 + fold_x1), 0.5 * (fold_y0 + fold_y1), 0.075)), (fold_x1 - fold_x0 + 0.16, fold_y1 - fold_y0 + 0.16, 0.15), bevel=0.026)

    # 2. Lower Pyrenees fieldstone story + quoins + rustic masonry relief
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=5, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + 0.35, cy - hy, 0.72)), Vector((0, -1, 0)), Vector((1, 0, 0)), 1.00, z_plinth + 0.05, z_stone_top - 0.08, count=8, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.72)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.90, z_plinth + 0.05, z_stone_top - 0.08, count=12, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.72)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.50, z_plinth + 0.05, z_stone_top - 0.08, count=9, depth=0.028, rng=rng)

    # 3. Cream limewash upper wall & gables + horizontal timber tie-beam & corner posts
    bm_add_gable_prism(bm_lime, cx - hx, cx + hx, cy - hy, cy + hy, z_stone_top, z_eave, z_peak, ridge_axis="X")
    # Timber sill band separating stone & limewash (+0.025 proud)
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy + 0.022), z_stone_top + 0.02)), (hx * 2.0 + 0.12, 0.082, 0.092), bevel=0.010)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx + 0.022), cy, z_stone_top + 0.02)), (0.082, hy * 2.0 + 0.12, 0.092), bevel=0.010)
        # Subtle gable collar beam & king-post in cream gable
        wx = cx + sx * (hx + 0.020)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave + 0.34)), (0.055, hy * 1.10, 0.068), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.04)), Vector((wx, cy, z_peak - 0.08)), 0.055, 0.065)

    # 4. Warm Terracotta Clay-Tile Pitched Roof!
    add_terracotta_barrel_roof(
        bm_terra_a, bm_terra_b, bm_terra_r, bm_oak,
        cx=cx, cy=cy, half_len_x=hx, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.22,
        cols=10, rows=3, seed=1101,
    )

    # 5. Stout Fieldstone Chimney on Left (-X) gable end!
    add_stone_chimney(
        bm_stone, bm_quoin, bm_soot,
        cx=cx - hx - 0.18, cy=cy + 0.16,
        z_bot=0.0, z_mid_step=1.48, z_top=3.10,
        wx=0.52, wy=0.60, rng=rng,
    )

    # 6. Attached Timber Sheep-Fold Lean-To on Right (+X) side!
    # Sloped terracotta lean-to roof dropping from house right wall down to outer timber eaves
    add_lean_to_roof(
        bm_terra_a, bm_terra_b, bm_oak,
        x_min=fold_x0 - 0.04, x_max=fold_x1 + 0.16,
        y_min=fold_y0 - 0.12, y_max=fold_y1 + 0.12,
        z_high=1.68, z_low=1.18,
        slope_dir="+X", style="terracotta", courses=3, cols=7, seed=1102,
    )
    # Corner and mid timber support posts for the sheep-fold lean-to
    post_xs = [fold_x1]
    post_ys = [fold_y0, 0.5 * (fold_y0 + fold_y1), fold_y1]
    for px in post_xs:
        for py in post_ys:
            bm_add_chamfer_box(bm_oak, Vector((px, py, 0.64)), (0.095, 0.095, 1.18), bevel=0.010)
    # Top wall-plate beam running along outer posts + sloped rafters
    bm_add_chamfer_box(bm_oak, Vector((fold_x1, 0.5 * (fold_y0 + fold_y1), 1.19)), (0.095, fold_y1 - fold_y0 + 0.22, 0.095), bevel=0.008)
    for py in post_ys:
        bm_add_beam_between(bm_oak, Vector((fold_x0, py, 1.62)), Vector((fold_x1 + 0.12, py, 1.15)), 0.068, 0.072)
        bm_add_beam_between(bm_oak, Vector((fold_x1, py, 0.88)), Vector((fold_x1 - 0.26, py, 1.24)), 0.052, 0.054)

    # Low stone dwarf wall at back (+Y) of sheep-fold + rustic relief stones + wooden sheep-pen fence rails on +X and -Y!
    bm_add_chamfer_box(bm_stone, Vector((0.5 * (fold_x0 + fold_x1), fold_y1, 0.48)), (fold_x1 - fold_x0 + 0.04, 0.18, 0.72), bevel=0.016)
    add_rustic_wall_stones(bm_quoin, Vector((0.5 * (fold_x0 + fold_x1), fold_y1 + 0.09, 0.48)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.74, 0.18, 0.78, count=4, depth=0.024, rng=rng)
    # 3 rustic horizontal fence rails along outer (+X) side
    for rz in (0.32, 0.56, 0.80):
        bm_add_chamfer_box(bm_door, Vector((fold_x1 + 0.015, 0.5 * (fold_y0 + fold_y1), rz)), (0.045, fold_y1 - fold_y0 - 0.04, 0.078), bevel=0.006)
    # Front (-Y) hinged wooden sheep-fold gate (slightly ajar for storytelling charm!)
    gate_pivot = Vector((fold_x0 + 0.06, fold_y0, 0.0))
    g_rot = rot_deg(0, 0, -18)
    gw = (fold_x1 - fold_x0) - 0.12
    for rz in (0.34, 0.58, 0.80):
        bm_add_chamfer_box(bm_door, gate_pivot + g_rot @ Vector((gw * 0.5, 0.0, rz)), (gw, 0.042, 0.072), g_rot, bevel=0.006)
    for gx in (0.08, gw - 0.08):
        bm_add_chamfer_box(bm_oak, gate_pivot + g_rot @ Vector((gx, 0.0, 0.56)), (0.062, 0.056, 0.62), g_rot, bevel=0.006)
    bm_add_beam_between(bm_oak, gate_pivot + g_rot @ Vector((0.08, 0.0, 0.34)), gate_pivot + g_rot @ Vector((gw - 0.08, 0.0, 0.80)), 0.044, 0.048)

    # Golden straw bedding mound + wooden feed trough inside sheep-fold
    bm_add_chamfer_box(bm_straw, Vector((0.5 * (fold_x0 + fold_x1), cy + 0.18, 0.20)), (0.72, 1.12, 0.14), bevel=0.045)
    bm_add_chamfer_box(bm_straw, Vector((fold_x0 + 0.36, cy + 0.45, 0.30)), (0.44, 0.48, 0.18), rot_deg(0, 0, 14), bevel=0.055)
    # Wooden hay trough against the stone wall inside the fold
    bm_add_chamfer_box(bm_oak, Vector((fold_x0 + 0.18, cy + 0.08, 0.38)), (0.24, 0.72, 0.22), bevel=0.012)
    bm_add_chamfer_box(bm_straw, Vector((fold_x0 + 0.18, cy + 0.08, 0.50)), (0.18, 0.62, 0.10), bevel=0.032)

    # 7. Bundled Wool Sacks stacked beside the front-right corner & shepherd's crook!
    add_wool_sack(bm_wool_a, bm_oak, Vector((fold_x1 + 0.24, fold_y0 + 0.22, 0.0)), radius=0.17, height=0.38, lean_deg=(4, -6, 15))
    add_wool_sack(bm_wool_b, bm_oak, Vector((fold_x1 + 0.26, fold_y0 + 0.56, 0.0)), radius=0.16, height=0.35, lean_deg=(-5, 4, -22))
    add_wool_sack(bm_wool_a, bm_oak, Vector((fold_x0 - 0.14, cy - hy - 0.24, 0.0)), radius=0.18, height=0.40, lean_deg=(6, 5, 10))
    # Leaning wooden shepherd's crook beside the front door!
    crook_bot = Vector((cx - 0.02, cy - hy - 0.16, 0.0))
    crook_top = Vector((cx + 0.08, cy - hy - 0.06, 1.26))
    bm_add_cyl_between(bm_oak, crook_bot, crook_top, 0.018, 0.016, segs=7)
    for k in range(6):
        a0 = math.pi * (k / 6.0)
        a1 = math.pi * ((k + 1) / 6.0)
        p0 = crook_top + Vector((0.06 - math.cos(a0) * 0.06, 0, math.sin(a0) * 0.075))
        p1 = crook_top + Vector((0.06 - math.cos(a1) * 0.06, 0, math.sin(a1) * 0.075))
        bm_add_cyl_between(bm_oak, p0, p1, 0.015, 0.013, segs=6)

    # 8. Front Oak Door (-Y) + Warm Glowing Windows with Sage-Green Shutters!
    add_plank_door(
        bm_oak, bm_door, bm_iron, bm_quoin,
        center_base=Vector((cx - 0.44, cy - hy, 0.12)),
        normal=Vector((0, -1, 0)),
        width=0.72, height=1.12, z_step=0.12, n_planks=5,
    )
    # Front lower window (right of door)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.48, cy - hy, 0.72)),
        normal=Vector((0, -1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0,
    )
    # Front upper limewash window
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - 0.04, cy - hy, 1.54)),
        normal=Vector((0, -1, 0)),
        width=0.40, height=0.38, has_shutters=True, shutter_open_deg=18.0,
    )
    # Left (-X) limewash gable window (beside chimney)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - hx, cy - 0.36, 1.56)),
        normal=Vector((-1, 0, 0)),
        width=0.38, height=0.38, has_shutters=True, shutter_open_deg=14.0,
    )
    # Rear (+Y) warm lower & upper windows
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - 0.34, cy + hy, 0.74)),
        normal=Vector((0, 1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.42, cy + hy, 1.54)),
        normal=Vector((0, 1, 0)),
        width=0.38, height=0.36, has_shutters=True, shutter_open_deg=16.0,
    )

    objs = finalize_parts([
        ("Maury_Plinth", bm_plinth, mat_plinth, False),
        ("Maury_Stone", bm_stone, mat_stone, False),
        ("Maury_Quoins", bm_quoin, mat_quoin, False),
        ("Maury_Limewash", bm_lime, mat_lime, False),
        ("Maury_Oak", bm_oak, mat_oak, False),
        ("Maury_DoorWood", bm_door, mat_door, False),
        ("Maury_SageShutters", bm_shutter, mat_shutter, False),
        ("Maury_TerraA", bm_terra_a, mat_terra_a, True),
        ("Maury_TerraB", bm_terra_b, mat_terra_b, True),
        ("Maury_TerraRidge", bm_terra_r, mat_terra_r, True),
        ("Maury_Iron", bm_iron, mat_iron, True),
        ("Maury_Glow", bm_glow, mat_glow, False),
        ("Maury_WoolA", bm_wool_a, mat_wool_a, True),
        ("Maury_WoolB", bm_wool_b, mat_wool_b, True),
        ("Maury_Straw", bm_straw, mat_straw, True),
        ("Maury_Moss", bm_moss, mat_moss, True),
        ("Maury_Soot", bm_soot, mat_soot, False),
    ])
    export_and_verify_terrain("bldg_maury_shepherd_ostal", objs, mobile_target_tris=6500)


# ===========================================================================
# 2. BLDG_PARISH_RECTORY — Parish Rectory & Chapel House
# ===========================================================================

def build_parish_rectory():
    clear_scene()
    rng = random.Random(1202)

    # Distinct dignified cut-limestone ashlar + deep charcoal-blue slate + cast-bronze bell palette
    mat_plinth = make_pbr_mat("Rect_Plinth", "#6e6c66", roughness=0.86, mobile_mat_type=0)
    mat_ashlar = make_pbr_mat("Rect_Ashlar", "#979184", roughness=0.84, mobile_mat_type=0)
    mat_trim = make_pbr_mat("Rect_CarvedStone", "#b2ab9c", roughness=0.80, mobile_mat_type=0)
    mat_recess = make_pbr_mat("Rect_RecessStone", "#5b5852", roughness=0.88, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Rect_Oak", "#443020", roughness=0.80, mobile_mat_type=0)
    mat_door = make_pbr_mat("Rect_ChapelDoor", "#543824", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Rect_SlateA", "#3f4857", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Rect_SlateB", "#313946", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Rect_Ridge", "#556070", roughness=0.78, mobile_mat_type=0)
    mat_bronze = make_pbr_mat("Rect_BronzeBell", "#9d7a3c", metallic=0.82, roughness=0.34, mobile_mat_type=1)
    mat_iron = make_pbr_mat("Rect_Iron", "#27292e", metallic=0.80, roughness=0.36, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Rect_ChapelGlow", "#ffaa36", roughness=0.28, emission_hex="#ff9a22", emission_strength=2.7, mobile_mat_type=3)
    mat_moss = make_pbr_mat("Rect_Moss", "#4c5c38", roughness=0.88, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_ashlar = bmesh.new()
    bm_trim = bmesh.new()
    bm_recess = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_bronze = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_moss = bmesh.new()

    # Tall peaked front-gabled stone chapel-rectory (ridge along Y!)
    cx, cy = 0.0, 0.08
    hx, hy = 1.06, 1.18
    z_plinth = 0.28
    z_eave = 2.38
    z_peak = 3.54

    # 1. Cut-stone stepped plinth
    add_stone_plinth(bm_plinth, bm_ashlar, bm_trim, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng, n_x=6, n_y=7)
    # Molded stone water-table cornice along top of plinth
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_plinth + 0.04)), (hx * 2.0 + 0.14, hy * 2.0 + 0.14, 0.09), bevel=0.018)

    # 2. Tall peaked cut-stone gable body (ridge along Y!)
    bm_add_gable_prism(bm_ashlar, cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="Y")
    # Crisp limestone stringcourse band at mid-height + eaves stone cornice
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, 1.48)), (hx * 2.0 + 0.08, hy * 2.0 + 0.08, 0.075), bevel=0.012)
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_eave - 0.04)), (hx * 2.0 + 0.10, hy * 2.0 + 0.08, 0.095), bevel=0.012)

    # 4 Stepped Corner Stone Buttresses (classic medieval Pyrenean parish rectory silhouette!)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bx = cx + sx * (hx + 0.08)
            by = cy + sy * (hy + 0.04)
            # Lower buttress tier
            bm_add_chamfer_box(bm_trim, Vector((bx, by, 0.72)), (0.28, 0.26, 1.38), bevel=0.018)
            # Sloped stone cap at mid tier
            bm_add_chamfer_box(bm_trim, Vector((bx, by, 1.43)), (0.31, 0.29, 0.09), bevel=0.020)
            # Upper narrower buttress tier
            bm_add_chamfer_box(bm_trim, Vector((cx + sx * (hx + 0.045), cy + sy * (hy + 0.025), 1.88)), (0.21, 0.20, 0.88), bevel=0.016)

    # Dressed ashlar stone relief blocks on side & rear walls
    add_rustic_wall_stones(bm_trim, Vector((cx - hx, cy, 1.32)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.75, 0.42, 2.22, count=12, depth=0.022, rng=rng)
    add_rustic_wall_stones(bm_trim, Vector((cx + hx, cy, 1.32)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.75, 0.42, 2.22, count=12, depth=0.022, rng=rng)
    add_rustic_wall_stones(bm_trim, Vector((cx, cy + hy, 1.32)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.55, 0.42, 2.22, count=10, depth=0.022, rng=rng)

    # 3. Steep Slate Roof (ridge along Y!)
    add_pitched_shingled_roof_y(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_span_x=hx, half_len_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.24,
        courses=5, shingles_per_row=7, shingle_thick=0.030, seed=1202,
    )

    # 4. Miniature Slate Bell-Cote + Cast-Bronze Bell perched on front roof ridge!
    bc_y = cy - hy + 0.34
    bc_z0 = z_peak - 0.14
    bc_w = 0.56
    bc_d = 0.34
    bc_h = 0.78
    # Stone saddle pedestal gripping roof ridge
    bm_add_chamfer_box(bm_trim, Vector((cx, bc_y, bc_z0 + 0.14)), (bc_w + 0.12, bc_d + 0.10, 0.28), bevel=0.016)
    # Open arched stone belfry wall pierced by semicircular arch (using bm_add_arch_wall!)
    bm_add_arch_wall(
        bm_ashlar,
        x_min=cx - bc_w * 0.5, x_max=cx + bc_w * 0.5,
        y_min=bc_y - bc_d * 0.5, y_max=bc_y + bc_d * 0.5,
        z_bot=bc_z0 + 0.26, z_top=bc_z0 + 0.26 + bc_h,
        arch_cx=cx, arch_half_w=0.16, arch_spring_z=bc_z0 + 0.68, arch_segs=12,
    )
    # Molded stone cornice around belfry top
    bc_top = bc_z0 + 0.26 + bc_h
    bm_add_chamfer_box(bm_trim, Vector((cx, bc_y, bc_top + 0.02)), (bc_w + 0.10, bc_d + 0.10, 0.065), bevel=0.010)
    # Miniature pitched slate cap roof over the bell-cote!
    bc_peak = bc_top + 0.30
    bm_add_gable_tri(bm_trim, cx - bc_w * 0.5, cx + bc_w * 0.5, bc_y - bc_d * 0.5, bc_y + bc_d * 0.5, bc_top + 0.04, bc_peak, ridge_axis="Y")
    for sx in (-1.0, 1.0):
        ang = math.atan2(bc_peak - (bc_top + 0.02), bc_w * 0.5 + 0.08)
        rm = Matrix.Rotation(sx * ang, 3, "Y")
        slen = math.hypot(bc_w * 0.5 + 0.08, bc_peak - (bc_top + 0.02))
        bm_add_chamfer_box(
            bm_slate_a if sx < 0 else bm_slate_b,
            Vector((cx + sx * (bc_w * 0.28), bc_y, 0.5 * (bc_top + 0.02 + bc_peak))) + (rm @ Vector((0, 0, 1))) * 0.022,
            (slen + 0.04, bc_d + 0.18, 0.042),
            rm,
            bevel=0.006,
        )
    # Stone cross finial crowning the bell-cote apex
    bm_add_chamfer_box(bm_trim, Vector((cx, bc_y, bc_peak + 0.13)), (0.052, 0.052, 0.24), bevel=0.008)
    bm_add_chamfer_box(bm_trim, Vector((cx, bc_y, bc_peak + 0.16)), (0.165, 0.050, 0.050), bevel=0.008)

    # Cast-Bronze Bell hanging inside the bell-cote arch!
    yoke_z = bc_z0 + 0.76
    bm_add_chamfer_box(bm_oak, Vector((cx, bc_y, yoke_z)), (0.34, 0.075, 0.068), bevel=0.006)
    bell_top = yoke_z - 0.03
    segs = 12
    bell_prof = [
        (bell_top, 0.045),
        (bell_top - 0.05, 0.075),
        (bell_top - 0.15, 0.095),
        (bell_top - 0.22, 0.132),
        (bell_top - 0.25, 0.140),
    ]
    b_rings = []
    for bz, br in bell_prof:
        b_rings.append([
            bm_bronze.verts.new(Vector((cx + math.cos(2.0 * math.pi * k / segs) * br, bc_y + math.sin(2.0 * math.pi * k / segs) * br, bz)))
            for k in range(segs)
        ])
    for ri in range(len(b_rings) - 1):
        ra, rb = b_rings[ri], b_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_bronze.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bronze.faces.new(list(reversed(b_rings[0])))
    bm_bronze.faces.new(b_rings[-1])
    # Bronze bell clapper
    bm_add_cyl_between(bm_iron, Vector((cx, bc_y, bell_top - 0.12)), Vector((cx, bc_y, bell_top - 0.29)), 0.012, 0.022, segs=6)

    # 5. Carved Stone Cross-Medallion on Front (-Y) Gable Peak!
    med_c = Vector((cx, cy - hy, 2.76))
    # Circular outer carved limestone ring (12 segments proud of gable wall!)
    n_seg = 12
    r_med = 0.28
    for k in range(n_seg):
        a0 = 2.0 * math.pi * k / n_seg
        a1 = 2.0 * math.pi * (k + 1) / n_seg
        am = 0.5 * (a0 + a1)
        pos = med_c + Vector((math.cos(am) * r_med, -0.042, math.sin(am) * r_med))
        rm = Matrix.Rotation(-am, 3, "Y")
        bm_add_chamfer_box(bm_trim, pos, (0.068, 0.068, 2.0 * math.pi * r_med / n_seg * 1.05), rm, bevel=0.008)
    # Recessed dark stone medallion disc (+0.018 proud of wall, cleanly behind cross relief)
    bm_add_cyl_between(bm_recess, med_c + Vector((0, -0.006, 0)), med_c + Vector((0, -0.032, 0)), r_med - 0.025, r_med - 0.025, segs=12)
    # Raised carved cross in the medallion (+0.056 proud)
    bm_add_chamfer_box(bm_trim, med_c + Vector((0, -0.052, 0)), (0.078, 0.048, r_med * 1.65), bevel=0.010)
    bm_add_chamfer_box(bm_trim, med_c + Vector((0, -0.052, 0)), (r_med * 1.65, 0.048, 0.078), bevel=0.010)
    bm_add_chamfer_box(bm_trim, med_c + Vector((0, -0.062, 0)), (0.115, 0.036, 0.115), rot_deg(0, 45, 0), bevel=0.010)

    # 6. Carved Stone Front Steps & Flanking Cheek Walls + Arched Chapel Double Door (-Y)!
    door_y = cy - hy
    # 3 wide carved limestone entrance steps grounded at Z=0
    for si in range(3):
        sh = 0.10
        sw = 1.24 + (2 - si) * 0.16
        sd = 0.24
        sy_pos = door_y - 0.14 - (2 - si) * 0.20
        sz_top = (si + 1) * sh
        bm_add_chamfer_box(bm_trim, Vector((cx, sy_pos, sz_top * 0.5)), (sw, sd + 0.06, sz_top), bevel=0.014)
    # Low flanking carved stone step cheek-walls
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_trim, Vector((cx + sx * 0.72, door_y - 0.34, 0.22)), (0.14, 0.62, 0.44), bevel=0.016)
        bm_add_chamfer_box(bm_trim, Vector((cx + sx * 0.72, door_y - 0.62, 0.26)), (0.18, 0.18, 0.08), bevel=0.014)

    add_plank_door(
        bm_trim, bm_door, bm_iron, None,
        center_base=Vector((cx, door_y, 0.30)),
        normal=Vector((0, -1, 0)),
        width=0.84, height=1.34, z_step=0.0, n_planks=6,
        arched=True, double_door=True, include_step=False,
    )
    # Wrought-iron wall lantern beside the chapel door
    lan_p = Vector((cx + 0.66, door_y - 0.16, 1.38))
    bm_add_beam_between(bm_iron, Vector((cx + 0.66, door_y, 1.48)), lan_p + Vector((0, 0, 0.10)), 0.022, 0.024)
    bm_add_beam_between(bm_iron, Vector((cx + 0.66, door_y, 1.28)), lan_p + Vector((0, 0.04, 0.08)), 0.018, 0.020)
    bm_add_chamfer_box(bm_iron, lan_p + Vector((0, 0, 0.08)), (0.11, 0.11, 0.04), bevel=0.008)
    bm_add_chamfer_box(bm_glow, lan_p, (0.075, 0.075, 0.12), bevel=0.004)
    bm_add_chamfer_box(bm_iron, lan_p - Vector((0, 0, 0.07)), (0.095, 0.095, 0.03), bevel=0.006)

    # 7. Tall Arched Warm-Amber Leaded Chapel Windows!
    # Two tall lancets on Left (-X) wall
    for wy in (cy - 0.48, cy + 0.48):
        add_arched_chapel_window(bm_trim, bm_glow, bm_iron, Vector((cx - hx, wy, 1.38)), Vector((-1, 0, 0)), width=0.38, height=0.92)
    # Two tall lancets on Right (+X) wall
    for wy in (cy - 0.48, cy + 0.48):
        add_arched_chapel_window(bm_trim, bm_glow, bm_iron, Vector((cx + hx, wy, 1.38)), Vector((1, 0, 0)), width=0.38, height=0.92)
    # Tall sanctuary arched window on Back (+Y) gable + smaller upper lancet
    add_arched_chapel_window(bm_trim, bm_glow, bm_iron, Vector((cx, cy + hy, 1.38)), Vector((0, 1, 0)), width=0.48, height=1.02)
    add_arched_chapel_window(bm_trim, bm_glow, bm_iron, Vector((cx, cy + hy, 2.58)), Vector((0, 1, 0)), width=0.30, height=0.58)
    # Flanking narrow arched chapel windows on Front (-Y) upper wall
    for sx in (-0.64, 0.64):
        add_arched_chapel_window(bm_trim, bm_glow, bm_iron, Vector((cx + sx, cy - hy, 1.98)), Vector((0, -1, 0)), width=0.28, height=0.62)

    # Small carved stone baptismal/holy-water basin tucked near the rear-left buttress
    basin_c = Vector((cx - hx - 0.30, cy - 0.02, 0.0))
    bm_add_cyl_between(bm_trim, basin_c, basin_c + Vector((0, 0, 0.42)), 0.11, 0.08, segs=8)
    bm_add_cyl_between(bm_trim, basin_c + Vector((0, 0, 0.40)), basin_c + Vector((0, 0, 0.54)), 0.12, 0.20, segs=8)

    objs = finalize_parts([
        ("Rect_Plinth", bm_plinth, mat_plinth, False),
        ("Rect_Ashlar", bm_ashlar, mat_ashlar, False),
        ("Rect_CarvedStone", bm_trim, mat_trim, False),
        ("Rect_RecessStone", bm_recess, mat_recess, False),
        ("Rect_Oak", bm_oak, mat_oak, False),
        ("Rect_ChapelDoor", bm_door, mat_door, False),
        ("Rect_SlateA", bm_slate_a, mat_slate_a, False),
        ("Rect_SlateB", bm_slate_b, mat_slate_b, False),
        ("Rect_Ridge", bm_ridge, mat_ridge, False),
        ("Rect_BronzeBell", bm_bronze, mat_bronze, True),
        ("Rect_Iron", bm_iron, mat_iron, True),
        ("Rect_ChapelGlow", bm_glow, mat_glow, False),
        ("Rect_Moss", bm_moss, mat_moss, True),
    ])
    export_and_verify_terrain("bldg_parish_rectory", objs, mobile_target_tris=6500)


# ===========================================================================
# 3. BLDG_UPPER_WEAVER_OSTAL — Upper Weaver's Ostal
# ===========================================================================

def build_upper_weaver_ostal():
    clear_scene()
    rng = random.Random(1303)

    # Distinct warm ochre plaster + ebony half-timber + russet-brown shingle + indigo/ochre dyed cloth palette!
    mat_plinth = make_pbr_mat("Weav_Plinth", "#6c655a", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Weav_Stone", "#897b67", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Weav_Quoin", "#a1927b", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Weav_OchrePlaster", "#e0cfa8", roughness=0.84, mobile_mat_type=0)
    mat_timber = make_pbr_mat("Weav_DarkTimber", "#3a291c", roughness=0.80, mobile_mat_type=0)
    mat_wood_lt = make_pbr_mat("Weav_RackWood", "#63462d", roughness=0.80, mobile_mat_type=0)
    mat_russet_a = make_pbr_mat("Weav_RussetA", "#75412b", roughness=0.82, mobile_mat_type=0)
    mat_russet_b = make_pbr_mat("Weav_RussetB", "#5e3321", roughness=0.84, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Weav_Ridge", "#452518", roughness=0.82, mobile_mat_type=0)
    mat_indigo = make_pbr_mat("Weav_IndigoCloth", "#2c4870", roughness=0.88, mobile_mat_type=0)
    mat_ochre = make_pbr_mat("Weav_OchreCloth", "#cc8c2a", roughness=0.88, mobile_mat_type=0)
    mat_dye = make_pbr_mat("Weav_IndigoDye", "#1d3152", roughness=0.25, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Weav_Iron", "#282a2e", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Weav_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_soot = make_pbr_mat("Weav_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Weav_Moss", "#506038", roughness=0.88, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_timber = bmesh.new()
    bm_wood_lt = bmesh.new()
    bm_russet_a = bmesh.new()
    bm_russet_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_indigo = bmesh.new()
    bm_ochre = bmesh.new()
    bm_dye = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()
    bm_moss = bmesh.new()

    # Narrow-tall 2-story house shifted slightly left so exterior drying rack sits comfortably on +X
    cx, cy = -0.34, 0.04
    hx, hy = 0.96, 0.86
    z_plinth = 0.18
    z_ground_top = 1.32
    # Dramatic overhanging jettied upper floor (+0.26u front/back, +0.20u sides)!
    uhx = hx + 0.20
    uhy = hy + 0.26
    z_eave = 2.42
    z_peak = 3.58

    # 1. Grounded stone plinth & lower sandstone walls
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng, n_x=6, n_y=5)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_ground_top))), (hx * 2.0, hy * 2.0, z_ground_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_ground_top - 0.04, courses=5, q_len=0.24, q_short=0.13, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.76)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.50, z_plinth + 0.05, z_ground_top - 0.10, count=9, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.76)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.35, z_plinth + 0.05, z_ground_top - 0.10, count=8, depth=0.026, rng=rng)

    # 2. Overhanging Jettied Upper Half-Timbered Story + Gables!
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_ground_top, z_eave, z_peak, ridge_axis="X")
    # Heavy oak floor deck underside & sill bressummer beams
    bm_add_chamfer_box(bm_timber, Vector((cx, cy, z_ground_top + 0.02)), (uhx * 2.0 + 0.06, uhy * 2.0 + 0.06, 0.11), bevel=0.012)

    # Carved stepped timber corbels + diagonal knee braces supporting the dramatic jetty on all 4 sides!
    for sy in (-1.0, 1.0):
        for ci in range(5):
            bx = cx - hx + 0.12 + (2.0 * hx - 0.24) * (ci / 4.0)
            # Stepped carved corbel block under overhang
            bm_add_chamfer_box(bm_timber, Vector((bx, cy + sy * (hy + 0.12), z_ground_top - 0.08)), (0.095, 0.28, 0.12), bevel=0.012)
            bm_add_chamfer_box(bm_timber, Vector((bx, cy + sy * (hy + 0.07), z_ground_top - 0.18)), (0.088, 0.18, 0.10), bevel=0.010)
            # Angled timber knee strut into lower wall
            bm_add_beam_between(
                bm_timber,
                Vector((bx, cy + sy * (hy + 0.01), z_ground_top - 0.36)),
                Vector((bx, cy + sy * (uhy - 0.04), z_ground_top - 0.04)),
                0.062,
                0.068,
            )
    for sx in (-1.0, 1.0):
        for ci in range(4):
            by = cy - hy + 0.14 + (2.0 * hy - 0.28) * (ci / 3.0)
            bm_add_chamfer_box(bm_timber, Vector((cx + sx * (hx + 0.10), by, z_ground_top - 0.08)), (0.24, 0.092, 0.12), bevel=0.012)
            bm_add_beam_between(
                bm_timber,
                Vector((cx + sx * (hx + 0.01), by, z_ground_top - 0.32)),
                Vector((cx + sx * (uhx - 0.04), by, z_ground_top - 0.04)),
                0.060,
                0.066,
            )

    # Rich Half-Timber Framing on Front (-Y) and Back (+Y) upper jettied walls (with X-bracing!)
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.020)
        # Upper wall plate tucked under roof + mid-rail
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_eave - 0.085)), (uhx * 2.0 + 0.08, 0.080, 0.085), bevel=0.008)
        bm_add_chamfer_box(bm_timber, Vector((cx, wy, z_ground_top + 0.44)), (uhx * 2.0 + 0.04, 0.066, 0.068), bevel=0.007)
        sxs = [cx - uhx, cx - uhx * 0.50, cx, cx + uhx * 0.50, cx + uhx]
        for sxp in sxs:
            bm_add_chamfer_box(bm_timber, Vector((sxp, wy, 0.5 * (z_ground_top + z_eave - 0.06))), (0.084, 0.068, (z_eave - 0.06) - z_ground_top), bevel=0.008)
        # Decorative medieval X-braces in outer upper bays
        for xa, xb in [(sxs[0] + 0.03, sxs[1] - 0.03), (sxs[3] + 0.03, sxs[4] - 0.03)]:
            bm_add_beam_between(bm_timber, Vector((xa, wy, z_ground_top + 0.46)), Vector((xb, wy, z_eave - 0.12)), 0.056, 0.060)
            bm_add_beam_between(bm_timber, Vector((xb, wy, z_ground_top + 0.46)), Vector((xa, wy, z_eave - 0.12)), 0.056, 0.060)
            bm_add_beam_between(bm_timber, Vector((xa, wy, z_ground_top + 0.06)), Vector((xb, wy, z_ground_top + 0.42)), 0.054, 0.058)

    # Half-timber framing + chevron gable timbers on Left (-X) and Right (+X) gables
    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.020)
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_eave - 0.075)), (0.082, uhy * 2.0 + 0.06, 0.084), bevel=0.008)
        for yp in [cy - uhy, cy - uhy * 0.46, cy + uhy * 0.46, cy + uhy]:
            bm_add_chamfer_box(bm_timber, Vector((wx, yp, 0.5 * (z_ground_top + z_eave - 0.06))), (0.068, 0.084, (z_eave - 0.06) - z_ground_top), bevel=0.008)
        bm_add_beam_between(bm_timber, Vector((wx, cy - uhy + 0.04, z_ground_top + 0.06)), Vector((wx, cy - uhy * 0.46, z_eave - 0.11)), 0.058, 0.062)
        bm_add_beam_between(bm_timber, Vector((wx, cy + uhy - 0.04, z_ground_top + 0.06)), Vector((wx, cy + uhy * 0.46, z_eave - 0.11)), 0.058, 0.062)
        z_col = z_eave + (z_peak - z_eave) * 0.45
        hcy = uhy * 0.50
        bm_add_chamfer_box(bm_timber, Vector((wx, cy, z_col)), (0.066, hcy * 2.0, 0.074), bevel=0.007)
        bm_add_beam_between(bm_timber, Vector((wx, cy, z_eave - 0.05)), Vector((wx, cy, z_peak - 0.08)), 0.064, 0.074)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_timber, Vector((wx, cy + sy * (uhy - 0.05), z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.058, 0.068)
            bm_add_beam_between(bm_timber, Vector((wx, cy, z_eave - 0.04)), Vector((wx, cy + sy * (hcy * 0.85), z_col - 0.02)), 0.054, 0.058)

    # 3. Steep Russet-Brown Shingle Roof + Charming Central Front Gable Dormer!
    add_pitched_shingled_roof(
        bm_russet_a, bm_russet_b, bm_ridge, bm_timber,
        cx=cx, cy=cy, half_len_x=uhx, half_span_y=uhy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.22,
        courses=5, shingles_per_row=7, shingle_thick=0.030, seed=1303,
    )
    # Central Front (-Y) Gable Dormer popping cleanly out of the steep front roof slope
    dm_hx, dm_y0, dm_y1 = 0.34, cy - uhy - 0.02, cy - 0.18
    dm_zb, dm_ze, dm_zp = z_eave + 0.14, z_eave + 0.62, z_eave + 0.96
    bm_add_gable_prism(bm_plaster, cx - dm_hx, cx + dm_hx, dm_y0, dm_y1, dm_zb, dm_ze, dm_zp, ridge_axis="Y")
    # Dormer timber corner posts + front gable bargeboards
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_timber, Vector((cx + sx * (dm_hx + 0.01), dm_y0 - 0.01, 0.5 * (dm_zb + dm_ze))), (0.058, 0.058, dm_ze - dm_zb), bevel=0.006)
    add_pitched_shingled_roof_y(
        bm_russet_a, bm_russet_b, bm_ridge, bm_timber,
        cx=cx, cy=0.5 * (dm_y0 + dm_y1), half_span_x=dm_hx, half_len_y=0.5 * (dm_y1 - dm_y0),
        z_eave=dm_ze, z_peak=dm_zp,
        overhang_x=0.12, overhang_y=0.14,
        courses=2, shingles_per_row=3, shingle_thick=0.026, seed=1304,
    )
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx, dm_y0, 0.5 * (dm_zb + dm_ze) + 0.02)), Vector((0, -1, 0)), width=0.34, height=0.34, has_shutters=False)

    # Slim stone chimney rising from rear roof slope
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx - 0.52, cy=cy + 0.42, z_bot=z_eave - 0.30, z_mid_step=z_eave + 0.45, z_top=z_peak + 0.36, wx=0.38, wy=0.40, rng=rng)

    # 4. Exterior Wooden Drying Rack Draped in Dyed Indigo & Ochre Wool Cloth (+X yard)!
    rx0 = cx + hx + 0.24
    rx1 = rx0 + 0.72
    ry_c = cy - 0.08
    r_half_y = 0.76
    # Low stone footing pads under rack posts
    for ry_p in (ry_c - r_half_y, ry_c + r_half_y):
        bm_add_chamfer_box(bm_plinth, Vector((0.5 * (rx0 + rx1), ry_p, 0.05)), (0.88, 0.24, 0.10), bevel=0.018)
        # Sturdy A-frame timber rack legs + cross tie
        bm_add_beam_between(bm_wood_lt, Vector((rx0, ry_p, 0.06)), Vector((0.5 * (rx0 + rx1) - 0.06, ry_p, 1.38)), 0.064, 0.068)
        bm_add_beam_between(bm_wood_lt, Vector((rx1, ry_p, 0.06)), Vector((0.5 * (rx0 + rx1) + 0.06, ry_p, 1.38)), 0.064, 0.068)
        bm_add_beam_between(bm_wood_lt, Vector((rx0 + 0.08, ry_p, 0.52)), Vector((rx1 - 0.08, ry_p, 0.52)), 0.052, 0.056)

    # Two horizontal drying poles (high pole & lower offset pole)
    pole_a_x, pole_a_z = 0.5 * (rx0 + rx1), 1.32
    pole_b_x, pole_b_z = rx1 - 0.14, 0.92
    bm_add_cyl_between(bm_wood_lt, Vector((pole_a_x, ry_c - r_half_y - 0.14, pole_a_z)), Vector((pole_a_x, ry_c + r_half_y + 0.14, pole_a_z)), 0.032, 0.032, segs=8)
    bm_add_cyl_between(bm_wood_lt, Vector((pole_b_x, ry_c - r_half_y - 0.10, pole_b_z)), Vector((pole_b_x, ry_c + r_half_y + 0.10, pole_b_z)), 0.028, 0.028, segs=8)

    # Sculpted wavy draped dyed cloth sheets hanging over the poles!
    def add_draped_bolt(bm_cloth, px, pz, y_start, y_end, hang_len, thick=0.026, seed_c=1):
        n_y = 7
        n_s = 9  # profile arc: down left side -> over pole -> down right side
        # Build thick closed sheet grid
        r_pole = 0.044
        grid_out = []
        grid_in = []
        for yi in range(n_y):
            fy = yi / float(n_y - 1)
            yy = y_start + (y_end - y_start) * fy
            wave = 0.028 * math.sin(fy * math.pi * 2.6 + seed_c)
            row_o, row_i = [], []
            for si in range(n_s):
                # Parameter s from -1 (front/outer hang bottom) -> 0 (pole top) -> +1 (inner hang bottom)
                s = -1.0 + 2.0 * (si / float(n_s - 1))
                if abs(s) <= 0.25:
                    ang = (s / 0.25) * (math.pi * 0.5)
                    dx = math.sin(ang) * r_pole
                    dz = math.cos(ang) * r_pole
                    nx, nz = math.sin(ang), math.cos(ang)
                else:
                    sgn = 1.0 if s > 0 else -1.0
                    t = (abs(s) - 0.25) / 0.75
                    dx = sgn * (r_pole + 0.025 * t + wave * t)
                    dz = -hang_len * t
                    nx, nz = sgn, 0.0
                base_p = Vector((px + dx, yy, pz + dz))
                nrm = Vector((nx, 0.0, nz)).normalized()
                row_o.append(bm_cloth.verts.new(base_p + nrm * (thick * 0.5)))
                row_i.append(bm_cloth.verts.new(base_p - nrm * (thick * 0.5)))
            grid_out.append(row_o)
            grid_in.append(row_i)

        for yi in range(n_y - 1):
            for si in range(n_s - 1):
                bm_cloth.faces.new((grid_out[yi][si], grid_out[yi + 1][si], grid_out[yi + 1][si + 1], grid_out[yi][si + 1]))
                bm_cloth.faces.new((grid_in[yi][si + 1], grid_in[yi + 1][si + 1], grid_in[yi + 1][si], grid_in[yi][si]))
        # Stitch boundary rims so watertight
        for yi in range(n_y - 1):
            bm_cloth.faces.new((grid_out[yi][0], grid_in[yi][0], grid_in[yi + 1][0], grid_out[yi + 1][0]))
            bm_cloth.faces.new((grid_in[yi][-1], grid_out[yi][-1], grid_out[yi + 1][-1], grid_in[yi + 1][-1]))
        for si in range(n_s - 1):
            bm_cloth.faces.new((grid_in[0][si], grid_out[0][si], grid_out[0][si + 1], grid_in[0][si + 1]))
            bm_cloth.faces.new((grid_out[-1][si], grid_in[-1][si], grid_in[-1][si + 1], grid_out[-1][si + 1]))

    # Rich Indigo cloth bolt draped over front half of high pole + Ochre bolt on back half + extra indigo bolt on lower pole!
    add_draped_bolt(bm_indigo, pole_a_x, pole_a_z, ry_c - r_half_y + 0.10, ry_c - 0.04, hang_len=0.72, seed_c=1.2)
    add_draped_bolt(bm_ochre, pole_a_x, pole_a_z, ry_c + 0.06, ry_c + r_half_y - 0.10, hang_len=0.68, seed_c=3.1)
    add_draped_bolt(bm_ochre, pole_b_x, pole_b_z, ry_c - r_half_y + 0.14, ry_c - 0.16, hang_len=0.46, seed_c=4.8)

    # Wooden indigo dye vat barrel tucked right beside the front of the drying rack!
    add_wooden_barrel(bm_wood_lt, bm_iron, bm_dye, Vector((rx0 + 0.12, ry_c - r_half_y - 0.34, 0.0)), radius=0.22, height=0.46)

    # 5. Front Door under Overhanging Jetty + Hanging Weaver's Guild Sign + Warm Windows!
    add_plank_door(
        bm_timber, bm_wood_lt, bm_iron, bm_quoin,
        center_base=Vector((cx - 0.32, cy - hy, 0.12)),
        normal=Vector((0, -1, 0)),
        width=0.68, height=1.12, z_step=0.12, n_planks=5,
    )
    # Wrought-iron hanging weaver's sign bracket projecting off front-left corner (balanced against right drying rack!)
    sgn_y = cy - uhy - 0.26
    sgn_x = cx - uhx + 0.14
    bm_add_beam_between(bm_iron, Vector((sgn_x, cy - uhy, 1.92)), Vector((sgn_x, sgn_y - 0.14, 1.92)), 0.024, 0.026)
    bm_add_beam_between(bm_iron, Vector((sgn_x, cy - uhy, 1.68)), Vector((sgn_x, sgn_y - 0.04, 1.92)), 0.020, 0.022)
    bm_add_chamfer_box(bm_wood_lt, Vector((sgn_x, sgn_y, 1.70)), (0.042, 0.34, 0.26), bevel=0.008)
    bm_add_chamfer_box(bm_ochre, Vector((sgn_x, sgn_y, 1.70)), (0.056, 0.24, 0.16), bevel=0.006)

    # Warm glowing leaded windows (lower & jettied upper stories)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.44, cy - hy, 0.74)), Vector((0, -1, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx - 0.30, cy - uhy, 1.90)), Vector((0, -1, 0)), width=0.42, height=0.44, has_shutters=False)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.30, cy - uhy, 1.90)), Vector((0, -1, 0)), width=0.42, height=0.44, has_shutters=False)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx - uhx, cy, 1.90)), Vector((-1, 0, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=15.0)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx + 0.24, cy + uhy, 1.90)), Vector((0, 1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_timber, bm_glow, bm_iron, bm_wood_lt, Vector((cx - 0.28, cy + hy, 0.74)), Vector((0, 1, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=12.0)

    objs = finalize_parts([
        ("Weav_Plinth", bm_plinth, mat_plinth, False),
        ("Weav_Stone", bm_stone, mat_stone, False),
        ("Weav_Quoins", bm_quoin, mat_quoin, False),
        ("Weav_Plaster", bm_plaster, mat_plaster, False),
        ("Weav_Timber", bm_timber, mat_timber, False),
        ("Weav_RackWood", bm_wood_lt, mat_wood_lt, False),
        ("Weav_RussetA", bm_russet_a, mat_russet_a, False),
        ("Weav_RussetB", bm_russet_b, mat_russet_b, False),
        ("Weav_Ridge", bm_ridge, mat_ridge, False),
        ("Weav_IndigoCloth", bm_indigo, mat_indigo, True),
        ("Weav_OchreCloth", bm_ochre, mat_ochre, True),
        ("Weav_DyeWater", bm_dye, mat_dye, True),
        ("Weav_Iron", bm_iron, mat_iron, True),
        ("Weav_Glow", bm_glow, mat_glow, False),
        ("Weav_Soot", bm_soot, mat_soot, False),
        ("Weav_Moss", bm_moss, mat_moss, True),
    ])
    export_and_verify_terrain("bldg_upper_weaver_ostal", objs, mobile_target_tris=6500)


# ===========================================================================
# 4. BLDG_HERBALIST_OSTAL — Planissoles Herbalist Ostal
# ===========================================================================

def build_herbalist_ostal():
    clear_scene()
    rng = random.Random(1404)

    # Distinct cozy mossy-slate + sage-cream cottage plaster + greenhouse glass + lavender/marigold herb palette!
    mat_plinth = make_pbr_mat("Herb_Plinth", "#5f6258", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Herb_Stone", "#74766b", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Herb_Quoin", "#8a8c7e", roughness=0.84, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Herb_Plaster", "#d4ceb8", roughness=0.86, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Herb_Oak", "#4d3927", roughness=0.82, mobile_mat_type=0)
    mat_door = make_pbr_mat("Herb_Door", "#54694d", roughness=0.80, mobile_mat_type=0)  # herb-green painted cottage door!
    mat_mslate_a = make_pbr_mat("Herb_MossSlateA", "#4a5c4f", roughness=0.80, mobile_mat_type=0)
    mat_mslate_b = make_pbr_mat("Herb_MossSlateB", "#3b4b40", roughness=0.82, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Herb_Ridge", "#5c6d5c", roughness=0.82, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Herb_RoofMoss", "#577038", roughness=0.90, mobile_mat_type=0)
    mat_leaf = make_pbr_mat("Herb_Foliage", "#3f6934", roughness=0.86, mobile_mat_type=0)
    mat_dried = make_pbr_mat("Herb_DriedHerbs", "#6d7a4c", roughness=0.90, mobile_mat_type=0)
    mat_lav = make_pbr_mat("Herb_Lavender", "#845ea6", roughness=0.86, mobile_mat_type=0)
    mat_marig = make_pbr_mat("Herb_Marigold", "#de972c", roughness=0.84, mobile_mat_type=0)
    mat_clay = make_pbr_mat("Herb_TerracottaPot", "#b05c3b", roughness=0.84, mobile_mat_type=0)
    mat_soil = make_pbr_mat("Herb_Soil", "#3b2c20", roughness=0.92, mobile_mat_type=0)
    mat_glass = make_pbr_mat("Herb_ConservGlass", "#9ec6b4", roughness=0.22, emission_hex="#a8d69a", emission_strength=0.45, mobile_mat_type=0)
    mat_glow = make_pbr_mat("Herb_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_iron = make_pbr_mat("Herb_Iron", "#2b2d30", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_soot = make_pbr_mat("Herb_Soot", "#1d1c1b", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_mslate_a = bmesh.new()
    bm_mslate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_moss = bmesh.new()
    bm_leaf = bmesh.new()
    bm_dried = bmesh.new()
    bm_lav = bmesh.new()
    bm_marig = bmesh.new()
    bm_clay = bmesh.new()
    bm_soil = bmesh.new()
    bm_glass = bmesh.new()
    bm_glow = bmesh.new()
    bm_iron = bmesh.new()
    bm_soot = bmesh.new()

    cx, cy = -0.24, 0.10
    hx, hy = 1.06, 0.90
    z_plinth = 0.18
    z_stone_top = 1.04
    z_eave = 2.08
    z_peak = 3.06

    # 1. Cozy cottage plinth + mossy fieldstone base + cream-sage weathered plaster upper walls
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng, n_x=6, n_y=5)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.018)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=4, q_len=0.25, q_short=0.13, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.62)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.65, z_plinth + 0.05, z_stone_top - 0.06, count=10, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.62)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.40, z_plinth + 0.05, z_stone_top - 0.06, count=8, depth=0.028, rng=rng)

    bm_add_gable_prism(bm_plaster, cx - hx, cx + hx, cy - hy, cy + hy, z_stone_top, z_eave, z_peak, ridge_axis="X")
    # Timber belt & corner posts
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy + 0.020), z_stone_top + 0.02)), (hx * 2.0 + 0.10, 0.075, 0.085), bevel=0.008)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx + 0.020), cy, z_stone_top + 0.02)), (0.075, hy * 2.0 + 0.10, 0.085), bevel=0.008)
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx + 0.016), cy + sy * (hy + 0.016), 0.5 * (z_stone_top + z_eave - 0.06))), (0.082, 0.082, (z_eave - 0.06) - z_stone_top), bevel=0.008)

    # 2. Mossy-Slate Pitched Roof + Natural Clustered Moss Tufts tucked along eaves & ridge!
    add_pitched_shingled_roof(
        bm_mslate_a, bm_mslate_b, bm_ridge, bm_oak,
        cx=cx, cy=cy, half_len_x=hx, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.24, overhang_y=0.25,
        courses=5, shingles_per_row=8, shingle_thick=0.030, seed=1404,
    )
    # Organic multi-lobe moss cushions nestled along eaves seams & ridge crest (no boxy squares!)
    slope_ang = math.atan2(z_peak - z_eave, hy)
    for mx, sy, frac in [(-0.88, -1.0, 0.88), (0.38, -1.0, 0.86), (-0.52, 1.0, 0.86), (0.52, 1.0, 0.88), (-0.18, -1.0, 0.16)]:
        rm = Matrix.Rotation(-sy * slope_ang, 3, "X")
        n_out = rm @ Vector((0, 0, 1))
        my = cy + sy * (frac * (hy + 0.22))
        mz = (z_peak + 0.055) - frac * (z_peak - z_eave) * ((hy + 0.22) / hy)
        base_m = Vector((mx, my, mz)) + n_out * 0.036
        for dx_m, dy_m, sx_m, sy_m, sz_m in [
            (0.0, 0.0, 0.18, 0.13, 0.052),
            (0.11, 0.03, 0.12, 0.10, 0.044),
            (-0.10, -0.02, 0.13, 0.09, 0.042),
        ]:
            bm_add_chamfer_box(
                bm_moss,
                base_m + Vector((dx_m, dy_m, 0.0)),
                (sx_m, sy_m, sz_m),
                rm @ rot_deg(0, 0, rng.uniform(-25, 25)),
                bevel=0.030,
            )

    # 3. Lean-To Glass & Timber Herb Conservatory Porch on Right (+X) side!
    gx0 = cx + hx
    gx1 = gx0 + 0.86
    gy0 = cy - 0.84
    gy1 = cy + 0.66
    gz_knee = 0.56
    gz_low = 1.38
    gz_high = 1.78
    # Grounded stone kneewall foundation for conservatory
    bm_add_chamfer_box(bm_plinth, Vector((0.5 * (gx0 + gx1), 0.5 * (gy0 + gy1), 0.09)), (gx1 - gx0 + 0.14, gy1 - gy0 + 0.14, 0.18), bevel=0.024)
    bm_add_chamfer_box(bm_stone, Vector((0.5 * (gx0 + gx1), 0.5 * (gy0 + gy1), 0.5 * (0.16 + gz_knee))), (gx1 - gx0, gy1 - gy0, gz_knee - 0.16), bevel=0.016)
    bm_add_chamfer_box(bm_quoin, Vector((0.5 * (gx0 + gx1), 0.5 * (gy0 + gy1), gz_knee + 0.025)), (gx1 - gx0 + 0.06, gy1 - gy0 + 0.06, 0.065), bevel=0.012)

    # Timber conservatory posts, sill, top rail & sloped roof rafters
    g_ys = [gy0, cy - 0.34, cy + 0.16, gy1]
    for gy_p in g_ys:
        bm_add_chamfer_box(bm_oak, Vector((gx1 - 0.03, gy_p, 0.5 * (gz_knee + gz_low))), (0.068, 0.068, gz_low - gz_knee), bevel=0.006)
        bm_add_beam_between(bm_oak, Vector((gx0, gy_p, gz_high)), Vector((gx1 + 0.06, gy_p, gz_low - 0.02)), 0.055, 0.058)
    # Horizontal outer eaves beam + mid glazing bars
    bm_add_chamfer_box(bm_oak, Vector((gx1 - 0.03, 0.5 * (gy0 + gy1), gz_low)), (0.072, gy1 - gy0 + 0.08, 0.072), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((gx1 - 0.03, 0.5 * (gy0 + gy1), 0.5 * (gz_knee + gz_low))), (0.048, gy1 - gy0, 0.042), bevel=0.005)
    # Front (-Y) & Back (+Y) gable glazing mullions of conservatory
    for sy_g in (gy0, gy1):
        mx_g = 0.5 * (gx0 + gx1)
        bm_add_chamfer_box(bm_oak, Vector((mx_g, sy_g, 0.5 * (gz_knee + 0.5 * (gz_low + gz_high)))), (0.056, 0.056, 0.5 * (gz_low + gz_high) - gz_knee), bevel=0.005)
        bm_add_chamfer_box(bm_oak, Vector((mx_g, sy_g, 0.5 * (gz_knee + gz_low))), (gx1 - gx0, 0.046, 0.042), bevel=0.005)

    # Conservatory glass panes (recessed cleanly inside timber frame — zero Z-fighting!)
    # Outer (+X) glass wall
    bm_add_chamfer_box(bm_glass, Vector((gx1 - 0.03, 0.5 * (gy0 + gy1), 0.5 * (gz_knee + gz_low))), (0.022, gy1 - gy0 - 0.06, gz_low - gz_knee - 0.05), bevel=0.0)
    # Front (-Y) and Back (+Y) trapezoidal glass panels (via clean BMesh quads!)
    for sy_g in (gy0, gy1):
        offs = -0.006 if sy_g == gy0 else 0.006
        for thick_d in (-0.010, 0.010):
            yy = sy_g + offs + thick_d
            v0 = bm_glass.verts.new(Vector((gx0 + 0.02, yy, gz_knee + 0.03)))
            v1 = bm_glass.verts.new(Vector((gx1 - 0.05, yy, gz_knee + 0.03)))
            v2 = bm_glass.verts.new(Vector((gx1 - 0.05, yy, gz_low - 0.03)))
            v3 = bm_glass.verts.new(Vector((gx0 + 0.02, yy, gz_high - 0.04)))
            if thick_d < 0:
                bm_glass.faces.new((v0, v1, v2, v3))
            else:
                bm_glass.faces.new((v3, v2, v1, v0))
    # Sloped glass conservatory roof panes + purlin bar
    g_ang = math.atan2(gz_high - gz_low, gx1 - gx0)
    g_rmat = Matrix.Rotation(g_ang, 3, "Y")
    g_slen = math.hypot(gx1 - gx0, gz_high - gz_low)
    bm_add_chamfer_box(bm_glass, Vector((0.5 * (gx0 + gx1), 0.5 * (gy0 + gy1), 0.5 * (gz_high + gz_low))) + (g_rmat @ Vector((0, 0, 1))) * 0.014, (g_slen + 0.02, gy1 - gy0 - 0.02, 0.022), g_rmat, bevel=0.0)
    bm_add_chamfer_box(bm_oak, Vector((0.5 * (gx0 + gx1), 0.5 * (gy0 + gy1), 0.5 * (gz_high + gz_low))) + (g_rmat @ Vector((0, 0, 1))) * 0.024, (0.046, gy1 - gy0 + 0.06, 0.036), g_rmat, bevel=0.004)

    # Terracotta herb pots & lush green herbs clustered along the outside front of the conservatory!
    for px, py, sc in [(gx1 + 0.14, gy0 + 0.14, 1.0), (gx0 + 0.24, gy0 - 0.20, 0.92), (gx0 + 0.56, gy0 - 0.18, 0.85)]:
        bm_add_cyl_between(bm_clay, Vector((px, py, 0.0)), Vector((px, py, 0.22 * sc)), 0.085 * sc, 0.115 * sc, segs=8)
        bm_add_cyl_between(bm_clay, Vector((px, py, 0.19 * sc)), Vector((px, py, 0.24 * sc)), 0.125 * sc, 0.125 * sc, segs=8)
        bm_add_chamfer_box(bm_leaf, Vector((px, py, 0.30 * sc)), (0.18 * sc, 0.18 * sc, 0.15 * sc), rot_deg(8, -6, rng.uniform(0, 90)), bevel=0.042)
        bm_add_chamfer_box(bm_lav if sc > 0.9 else bm_marig, Vector((px + 0.03, py - 0.02, 0.39 * sc)), (0.06, 0.06, 0.07), rot_deg(12, 12, 30), bevel=0.020)

    # 4. Crooked Fieldstone Chimney on Left (-X) side!
    ch_x, ch_y = cx - hx - 0.18, cy + 0.14
    # Lower sturdy boulder base
    bm_add_chamfer_box(bm_stone, Vector((ch_x, ch_y, 0.68)), (0.56, 0.60, 1.36), bevel=0.026)
    bm_add_chamfer_box(bm_quoin, Vector((ch_x, ch_y, 1.38)), (0.60, 0.64, 0.11), bevel=0.024)
    # Charming slightly crooked mid-shaft segment (tilted 5 deg!)
    bm_add_chamfer_box(bm_stone, Vector((ch_x - 0.04, ch_y + 0.03, 1.96)), (0.44, 0.46, 1.12), rot_deg(3.0, -5.5, 2.0), bevel=0.022)
    # Upper counter-crooked flue segment (tilted back slightly)
    bm_add_chamfer_box(bm_stone, Vector((ch_x - 0.06, ch_y + 0.05, 2.74)), (0.38, 0.40, 0.62), rot_deg(-2.5, 3.5, -2.0), bevel=0.018)
    # Corbeled stone crown + terracotta chimney pot + soot top
    bm_add_chamfer_box(bm_quoin, Vector((ch_x - 0.06, ch_y + 0.05, 3.06)), (0.48, 0.50, 0.095), rot_deg(-2, 3, 0), bevel=0.016)
    bm_add_cyl_between(bm_clay, Vector((ch_x - 0.06, ch_y + 0.05, 3.08)), Vector((ch_x - 0.06, ch_y + 0.05, 3.32)), 0.11, 0.095, segs=8)
    bm_add_cyl_between(bm_soot, Vector((ch_x - 0.06, ch_y + 0.05, 3.31)), Vector((ch_x - 0.06, ch_y + 0.05, 3.34)), 0.075, 0.075, segs=8)
    # Protruding rough boulders along crooked chimney
    add_corner_quoins(bm_quoin, ch_x, ch_y, 0.28, 0.30, 0.12, 1.30, courses=4, q_len=0.18, q_short=0.11, q_thick=0.024, rng=rng)

    # 5. Arched Herb-Green Cottage Door (-Y) + Mossy Stepping Flagstones!
    add_plank_door(
        bm_oak, bm_door, bm_iron, bm_quoin,
        center_base=Vector((cx - 0.42, cy - hy, 0.12)),
        normal=Vector((0, -1, 0)),
        width=0.68, height=1.14, z_step=0.12, n_planks=5, arched=True,
    )
    # Two stepping flagstones in front of door
    bm_add_chamfer_box(bm_quoin, Vector((cx - 0.44, cy - hy - 0.54, 0.032)), (0.44, 0.28, 0.064), rot_deg(0, 0, 8), bevel=0.018)
    bm_add_chamfer_box(bm_stone, Vector((cx - 0.20, cy - hy - 0.78, 0.028)), (0.34, 0.24, 0.056), rot_deg(0, 0, -12), bevel=0.016)

    # 6. Warm Glowing Windows + Wooden Window Flower-Boxes brimming with Herbs & Blossoms!
    w_front = Vector((cx + 0.42, cy - hy, 0.74))
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, w_front, Vector((0, -1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=16.0)
    add_flower_box(bm_oak, bm_soil, bm_leaf, bm_lav, bm_marig, w_front - Vector((0, 0, 0.34)), Vector((0, -1, 0)), width=0.52, rng=rng)

    w_upper = Vector((cx - 0.02, cy - hy, 1.50))
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, w_upper, Vector((0, -1, 0)), width=0.42, height=0.38, has_shutters=False)
    add_flower_box(bm_oak, bm_soil, bm_leaf, bm_marig, bm_lav, w_upper - Vector((0, 0, 0.30)), Vector((0, -1, 0)), width=0.50, rng=rng)

    w_left = Vector((cx - hx, cy - 0.34, 1.54))
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, w_left, Vector((-1, 0, 0)), width=0.38, height=0.40, has_shutters=True, shutter_open_deg=14.0)
    add_flower_box(bm_oak, bm_soil, bm_leaf, bm_lav, bm_marig, w_left - Vector((0, 0, 0.31)), Vector((-1, 0, 0)), width=0.46, rng=rng)

    w_back = Vector((cx - 0.22, cy + hy, 0.78))
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, w_back, Vector((0, 1, 0)), width=0.46, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    add_flower_box(bm_oak, bm_soil, bm_leaf, bm_lav, bm_marig, w_back - Vector((0, 0, 0.34)), Vector((0, 1, 0)), width=0.54, rng=rng)

    # 7. Hanging Dried Herb Bundles suspended cleanly under Front & Back Eaves!
    eave_rail_y = cy - hy - 0.20
    eave_rail_z = z_eave - 0.16
    bm_add_cyl_between(bm_oak, Vector((cx - 1.00, eave_rail_y, eave_rail_z)), Vector((cx + 0.96, eave_rail_y, eave_rail_z)), 0.018, 0.018, segs=6)
    for bi, bx in enumerate([cx - 0.86, cx - 0.66, cx - 0.46, cx + 0.46, cx + 0.66, cx + 0.84]):
        h_bm = bm_lav if (bi % 3 == 0) else (bm_dried if (bi % 3 == 1) else bm_leaf)
        add_hanging_herb_bundle(h_bm, bm_oak, Vector((bx, eave_rail_y, eave_rail_z - 0.01)), length=rng.uniform(0.28, 0.36), rad=rng.uniform(0.050, 0.062))

    # Additional hanging dried herbs along back eave
    for bi, bx in enumerate([cx + 0.26, cx + 0.48, cx + 0.68]):
        add_hanging_herb_bundle(bm_dried if (bi % 2 == 0) else bm_lav, bm_oak, Vector((bx, cy + hy + 0.20, eave_rail_z - 0.01)), length=0.30, rad=0.054)

    objs = finalize_parts([
        ("Herb_Plinth", bm_plinth, mat_plinth, False),
        ("Herb_Stone", bm_stone, mat_stone, False),
        ("Herb_Quoins", bm_quoin, mat_quoin, False),
        ("Herb_Plaster", bm_plaster, mat_plaster, False),
        ("Herb_Oak", bm_oak, mat_oak, False),
        ("Herb_Door", bm_door, mat_door, False),
        ("Herb_MossSlateA", bm_mslate_a, mat_mslate_a, False),
        ("Herb_MossSlateB", bm_mslate_b, mat_mslate_b, False),
        ("Herb_Ridge", bm_ridge, mat_ridge, False),
        ("Herb_Moss", bm_moss, mat_moss, True),
        ("Herb_Foliage", bm_leaf, mat_leaf, True),
        ("Herb_DriedHerbs", bm_dried, mat_dried, True),
        ("Herb_Lavender", bm_lav, mat_lav, True),
        ("Herb_Marigold", bm_marig, mat_marig, True),
        ("Herb_ClayPots", bm_clay, mat_clay, True),
        ("Herb_Soil", bm_soil, mat_soil, False),
        ("Herb_Glass", bm_glass, mat_glass, False),
        ("Herb_Glow", bm_glow, mat_glow, False),
        ("Herb_Iron", bm_iron, mat_iron, True),
        ("Herb_Soot", bm_soot, mat_soot, False),
    ])
    export_and_verify_terrain("bldg_herbalist_ostal", objs, mobile_target_tris=6500)


# ===========================================================================
# 5. BLDG_WOODCUTTER_COTTAGE — West Lane Woodcutter Cottage
# ===========================================================================

def build_woodcutter_cottage():
    clear_scene()
    rng = random.Random(1505)

    # Distinct rough-hewn timber log cabin + dark bark-shingle roof + stacked firewood + stump & axe!
    mat_plinth = make_pbr_mat("Wood_Plinth", "#605c54", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Wood_Stone", "#747068", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Wood_Quoin", "#8a857c", roughness=0.84, mobile_mat_type=0)
    mat_log_a = make_pbr_mat("Wood_LogA", "#68482d", roughness=0.86, mobile_mat_type=0)
    mat_log_b = make_pbr_mat("Wood_LogB", "#563b24", roughness=0.88, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("Wood_LogEnd", "#c3a172", roughness=0.84, mobile_mat_type=0)
    mat_porch = make_pbr_mat("Wood_PorchOak", "#4d3522", roughness=0.82, mobile_mat_type=0)
    mat_bark_a = make_pbr_mat("Wood_BarkA", "#3f352c", roughness=0.86, mobile_mat_type=0)
    mat_bark_b = make_pbr_mat("Wood_BarkB", "#312922", roughness=0.88, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Wood_RidgeLog", "#4c3e32", roughness=0.86, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Wood_Iron", "#2b2e33", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_steel = make_pbr_mat("Wood_AxeBlade", "#868c94", metallic=0.88, roughness=0.28, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Wood_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_moss = make_pbr_mat("Wood_Moss", "#4c5c36", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Wood_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_log_a = bmesh.new()
    bm_log_b = bmesh.new()
    bm_log_end = bmesh.new()
    bm_porch = bmesh.new()
    bm_bark_a = bmesh.new()
    bm_bark_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_steel = bmesh.new()
    bm_glow = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    # Main cabin core shifted slightly +Y to accommodate the wide covered front porch (-Y)!
    cx, cy = 0.04, 0.30
    hx, hy = 1.12, 0.84
    porch_d = 0.72
    z_plinth = 0.24
    z_eave = 1.94
    z_peak = 2.94

    # 1. Fieldstone foundation under cabin + stone piers under wide covered front porch
    add_stone_plinth(bm_plinth, bm_stone, bm_quoin, bm_moss, cx, cy, hx, hy, z_plinth=z_plinth, rng=rng, n_x=6, n_y=5)
    # Porch stone footing blocks grounded at Z=0
    porch_y_front = cy - hy - porch_d
    for px in [cx - hx + 0.08, cx - 0.36, cx + 0.36, cx + hx - 0.08]:
        bm_add_chamfer_box(bm_stone, Vector((px, porch_y_front + 0.08, 0.11)), (0.24, 0.24, 0.22), bevel=0.020)
    # Solid dark under-porch timber deck frame + individual porch deck planks!
    bm_add_chamfer_box(bm_porch, Vector((cx, cy - hy - porch_d * 0.5, 0.17)), (hx * 2.04, porch_d + 0.04, 0.08), bevel=0.010)
    n_deck = 11
    dw = (hx * 2.04) / float(n_deck)
    for di in range(n_deck):
        dx = cx - hx * 1.02 + (di + 0.5) * dw
        bm_add_chamfer_box(bm_log_b if (di % 2 == 0) else bm_porch, Vector((dx, cy - hy - porch_d * 0.5, 0.225)), (dw * 0.92, porch_d + 0.06, 0.045), bevel=0.006)
    # Wide timber porch steps centered on front (-Y)
    bm_add_chamfer_box(bm_log_a, Vector((cx - 0.22, porch_y_front - 0.14, 0.06)), (0.88, 0.26, 0.12), bevel=0.010)
    bm_add_chamfer_box(bm_log_b, Vector((cx - 0.22, porch_y_front - 0.04, 0.15)), (0.88, 0.18, 0.08), bevel=0.008)

    # 2. Inner Solid Cabin Core (seals any log chinks cleanly!) + Stacked Rough-Hewn Horizontal Timber Logs!
    bm_add_gable_prism(bm_porch, cx - hx + 0.04, cx + hx - 0.04, cy - hy + 0.04, cy + hy - 0.04, z_plinth, z_eave, z_peak, ridge_axis="X")
    # Horizontal notched logs wrapping all 4 walls with saddle-notched overhanging corners!
    n_courses = 9
    log_r = 0.102
    c_step = (z_eave - z_plinth) / float(n_courses)
    over = 0.16  # iconic crossed log cabin tails!
    for ci in range(n_courses):
        lz_x = z_plinth + (ci + 0.45) * c_step
        lz_y = lz_x + c_step * 0.42  # half-log stagger for true saddle-notched corners!
        bm_l = bm_log_a if (ci % 2 == 0) else bm_log_b
        # Front (-Y) and Back (+Y) logs running along X
        for sy in (-1.0, 1.0):
            ly = cy + sy * (hy - 0.01)
            p0 = Vector((cx - hx - over, ly, lz_x))
            p1 = Vector((cx + hx + over, ly, lz_x))
            bm_add_cyl_between(bm_l, p0, p1, log_r, log_r * 0.98, segs=7, cap=False)
            # Pale saw-cut log ends on both tails
            bm_add_cyl_between(bm_log_end, p0, p0 + Vector((-0.014, 0, 0)), log_r * 0.94, log_r * 0.90, segs=7, cap=True)
            bm_add_cyl_between(bm_log_end, p1, p1 + Vector((0.014, 0, 0)), log_r * 0.94, log_r * 0.90, segs=7, cap=True)
        # Left (-X) and Right (+X) logs running along Y
        if ci < n_courses - 1:
            for sx in (-1.0, 1.0):
                lx = cx + sx * (hx - 0.01)
                p0 = Vector((lx, cy - hy - over, lz_y))
                p1 = Vector((lx, cy + hy + over, lz_y))
                bm_add_cyl_between(bm_log_b if (ci % 2 == 0) else bm_log_a, p0, p1, log_r, log_r * 0.98, segs=7, cap=False)
                bm_add_cyl_between(bm_log_end, p0, p0 + Vector((0, -0.014, 0)), log_r * 0.94, log_r * 0.90, segs=7, cap=True)
                bm_add_cyl_between(bm_log_end, p1, p1 + Vector((0, 0.014, 0)), log_r * 0.94, log_r * 0.90, segs=7, cap=True)

    # Horizontal gable logs tapering up both Left (-X) and Right (+X) gable triangles!
    for gi in range(5):
        frac = (gi + 0.5) / 5.5
        gz = z_eave + frac * (z_peak - z_eave)
        span_y = hy * (1.0 - frac) + 0.04
        for sx in (-1.0, 1.0):
            lx = cx + sx * (hx - 0.01)
            bm_add_cyl_between(bm_log_a if (gi % 2 == 0) else bm_log_b, Vector((lx, cy - span_y, gz)), Vector((lx, cy + span_y, gz)), 0.088, 0.088, segs=7)

    # 3. Wide Covered Front Porch Posts, Beam, Braces & Railing!
    porch_top_z = 1.62
    post_xs = [cx - hx + 0.08, cx - 0.68, cx + 0.24, cx + hx - 0.08]
    for px in post_xs:
        bm_add_cyl_between(bm_log_a, Vector((px, porch_y_front + 0.08, 0.22)), Vector((px, porch_y_front + 0.08, porch_top_z)), 0.072, 0.066, segs=8)
        # Angled log knee braces supporting porch header
        bm_add_beam_between(bm_porch, Vector((px, porch_y_front + 0.08, porch_top_z - 0.28)), Vector((px, porch_y_front + 0.34, porch_top_z + 0.02)), 0.048, 0.052)
    # Heavy horizontal porch header log
    bm_add_cyl_between(bm_log_b, Vector((cx - hx - 0.16, porch_y_front + 0.08, porch_top_z)), Vector((cx + hx + 0.16, porch_y_front + 0.08, porch_top_z)), 0.078, 0.078, segs=8)
    # Low split-rail porch balustrade on right & left bays (leaving center entry open!)
    for xa, xb in [(post_xs[0], post_xs[1]), (post_xs[2], post_xs[3])]:
        bm_add_cyl_between(bm_log_a, Vector((xa, porch_y_front + 0.08, 0.74)), Vector((xb, porch_y_front + 0.08, 0.74)), 0.036, 0.036, segs=6)
        bm_add_cyl_between(bm_log_b, Vector((xa, porch_y_front + 0.08, 0.46)), Vector((xb, porch_y_front + 0.08, 0.46)), 0.030, 0.030, segs=6)

    # 4. Heavy Dark Bark-Shingle Gable Roof + Sweeping Front Porch Extension!
    add_pitched_shingled_roof(
        bm_bark_a, bm_bark_b, bm_ridge, bm_porch,
        cx=cx, cy=cy, half_len_x=hx + 0.08, half_span_y=hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.22, overhang_y=0.20,
        courses=5, shingles_per_row=7, shingle_thick=0.038, seed=1505,
    )
    # Continuous sloped bark-shingle porch awning roof seamlessly extending from front eave down over the porch!
    add_lean_to_roof(
        bm_bark_a, bm_bark_b, bm_porch,
        x_min=cx - hx - 0.28, x_max=cx + hx + 0.28,
        y_min=porch_y_front - 0.16, y_max=cy - hy + 0.10,
        z_high=z_eave + 0.04, z_low=porch_top_z + 0.02,
        slope_dir="-Y", style="shingle", courses=3, cols=7, seed=1506,
    )
    # Porch rafters underneath awning
    for px in post_xs:
        bm_add_beam_between(bm_porch, Vector((px, cy - hy, z_eave - 0.04)), Vector((px, porch_y_front - 0.06, porch_top_z - 0.04)), 0.056, 0.060)

    # 5. Chunky Fieldstone Hearth Chimney on Right (+X) wall
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx + hx + 0.22, cy=cy + 0.10, z_bot=0.0, z_mid_step=1.54, z_top=3.14, wx=0.48, wy=0.56, rng=rng)

    # 6. Towering Stacked Split-Firewood Racks along Left (-X) wall!
    rack_x = cx - hx - 0.26
    rack_y0, rack_y1 = cy - 0.72, cy + 0.68
    # Ground sill timbers + tall upright timber rack posts + rain hood
    bm_add_chamfer_box(bm_plinth, Vector((rack_x, 0.5 * (rack_y0 + rack_y1), 0.045)), (0.42, rack_y1 - rack_y0 + 0.14, 0.09), bevel=0.014)
    for ry in (rack_y0, 0.5 * (rack_y0 + rack_y1), rack_y1):
        bm_add_chamfer_box(bm_porch, Vector((rack_x - 0.15, ry, 0.70)), (0.062, 0.062, 1.32), bevel=0.006)
        bm_add_chamfer_box(bm_porch, Vector((rack_x + 0.15, ry, 0.76)), (0.062, 0.062, 1.44), bevel=0.006)
    bm_add_chamfer_box(bm_bark_a, Vector((rack_x - 0.02, 0.5 * (rack_y0 + rack_y1), 1.42)), (0.50, rack_y1 - rack_y0 + 0.24, 0.055), rot_deg(0, -15, 0), bevel=0.008)
    # 9 towering stacked rows of split firewood logs with bright saw-cut faces!
    for ri in range(9):
        lz = 0.14 + ri * 0.132
        cnt = 8 if ri < 6 else (7 if ri < 8 else 6)
        span = (cnt - 1) * 0.155
        for li in range(cnt):
            ly = 0.5 * (rack_y0 + rack_y1) - span * 0.5 + li * 0.155 + rng.uniform(-0.012, 0.012)
            lr = rng.uniform(0.056, 0.070)
            p_in = Vector((rack_x + 0.16, ly, lz))
            p_out = Vector((rack_x - 0.17 + rng.uniform(-0.02, 0.02), ly, lz + rng.uniform(-0.006, 0.006)))
            bm_add_cyl_between(bm_log_a if ((ri + li) % 2 == 0) else bm_log_b, p_in, p_out, lr, lr * 0.94, segs=6, cap=False)
            bm_add_cyl_between(bm_log_end, p_out, p_out + Vector((-0.014, 0, 0)), lr * 0.92, lr * 0.88, segs=6, cap=True)

    # 7. Chopping Stump with Embedded Iron Woodcutter's Axe right beside front-right porch step!
    st_c = Vector((cx + 0.62, porch_y_front - 0.34, 0.0))
    # Flared gnarled oak chopping stump
    bm_add_cyl_between(bm_log_b, st_c, st_c + Vector((0, 0, 0.10)), 0.26, 0.21, segs=10, cap=True)
    bm_add_cyl_between(bm_log_a, st_c + Vector((0, 0, 0.09)), st_c + Vector((0, 0, 0.44)), 0.21, 0.195, segs=10, cap=False)
    bm_add_cyl_between(bm_log_end, st_c + Vector((0, 0, 0.435)), st_c + Vector((0, 0, 0.455)), 0.192, 0.192, segs=10, cap=True)
    # Embedded forged iron axe head + curved ash handle angled cleanly out of stump top!
    axe_piv = st_c + Vector((0.02, -0.02, 0.45))
    axe_rot = rot_deg(-22, 26, -32)
    # Iron axe eye + flared steel cutting blade wedged into wood
    bm_add_chamfer_box(bm_iron, axe_piv + axe_rot @ Vector((0.0, 0.0, 0.08)), (0.055, 0.095, 0.085), axe_rot, bevel=0.008)
    bm_add_chamfer_box(bm_steel, axe_piv + axe_rot @ Vector((0.0, 0.0, 0.015)), (0.028, 0.145, 0.115), axe_rot, bevel=0.006)
    # Curved ash axe handle rising upward-right
    bm_add_beam_between(bm_log_end, axe_piv + axe_rot @ Vector((0, -0.02, 0.08)), axe_piv + axe_rot @ Vector((0, -0.48, 0.14)), 0.036, 0.044)
    # Scattered freshly split firewood wedges lying around the chopping stump
    for wx, wy, ang in [(-0.26, -0.14, 28), (0.28, -0.08, -42), (0.16, -0.26, 65)]:
        bm_add_cyl_between(bm_log_a, st_c + Vector((wx, wy, 0.045)), st_c + Vector((wx + math.cos(math.radians(ang)) * 0.24, wy + math.sin(math.radians(ang)) * 0.24, 0.045)), 0.048, 0.044, segs=6)

    # 8. Cabin Door & Warm Glowing Windows (proud of log faces!)
    add_plank_door(
        bm_porch, bm_log_a, bm_iron, None,
        center_base=Vector((cx - 0.24, cy - hy - 0.06, 0.24)),
        normal=Vector((0, -1, 0)),
        width=0.68, height=1.10, z_step=0.0, n_planks=5, include_step=False,
    )
    add_medieval_window(bm_porch, bm_glow, bm_iron, bm_log_b, Vector((cx + 0.54, cy - hy - 0.06, 0.88)), Vector((0, -1, 0)), width=0.42, height=0.42, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_porch, bm_glow, bm_iron, bm_log_b, Vector((cx - 0.34, cy + hy + 0.06, 0.90)), Vector((0, 1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_porch, bm_glow, bm_iron, bm_log_b, Vector((cx + 0.46, cy + hy + 0.06, 0.90)), Vector((0, 1, 0)), width=0.40, height=0.42, has_shutters=True, shutter_open_deg=14.0)
    # Tiny gable attic loft window on Left (-X) above firewood rack
    add_medieval_window(bm_porch, bm_glow, bm_iron, bm_log_b, Vector((cx - hx - 0.04, cy, 2.08)), Vector((-1, 0, 0)), width=0.34, height=0.34, has_shutters=False)

    objs = finalize_parts([
        ("Wood_Plinth", bm_plinth, mat_plinth, False),
        ("Wood_Stone", bm_stone, mat_stone, False),
        ("Wood_Quoins", bm_quoin, mat_quoin, False),
        ("Wood_LogA", bm_log_a, mat_log_a, True),
        ("Wood_LogB", bm_log_b, mat_log_b, True),
        ("Wood_LogEnd", bm_log_end, mat_log_end, False),
        ("Wood_PorchOak", bm_porch, mat_porch, False),
        ("Wood_BarkA", bm_bark_a, mat_bark_a, False),
        ("Wood_BarkB", bm_bark_b, mat_bark_b, False),
        ("Wood_Ridge", bm_ridge, mat_ridge, False),
        ("Wood_Iron", bm_iron, mat_iron, True),
        ("Wood_AxeBlade", bm_steel, mat_steel, False),
        ("Wood_Glow", bm_glow, mat_glow, False),
        ("Wood_Moss", bm_moss, mat_moss, True),
        ("Wood_Soot", bm_soot, mat_soot, False),
    ])
    export_and_verify_terrain("bldg_woodcutter_cottage", objs, mobile_target_tris=6500)


# ===========================================================================
# 6. BLDG_SOUTHWEST_OSTAL — South-West L-Shaped Stone Ostal
# ===========================================================================

def build_southwest_ostal():
    clear_scene()
    rng = random.Random(1606)

    # Distinct warm Pyrenean limestone + blue-grey slate + weathered oak balcony + wine barrels palette!
    mat_plinth = make_pbr_mat("SW_Plinth", "#68645d", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("SW_Stone", "#827c72", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("SW_Quoin", "#9b9487", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("SW_Plaster", "#d9ccb4", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("SW_Oak", "#4d3826", roughness=0.80, mobile_mat_type=0)
    mat_gallery = make_pbr_mat("SW_GalleryWood", "#654930", roughness=0.78, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("SW_SlateShutter", "#48596b", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("SW_SlateA", "#465466", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("SW_SlateB", "#374352", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("SW_Ridge", "#5c6a7d", roughness=0.78, mobile_mat_type=0)
    mat_iron = make_pbr_mat("SW_Iron", "#292b30", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("SW_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.6, mobile_mat_type=3)
    mat_moss = make_pbr_mat("SW_Moss", "#4e5e3a", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("SW_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_gallery = bmesh.new()
    bm_shutter = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    # L-Shaped Envelope:
    # Wing A (Main rear-spanning 2-story wing, ridge along X): x in [-1.42, +1.08], y in [-0.26, +1.26]
    # Wing B (Front-left projecting L-wing, ridge along Y):    x in [-1.42, -0.14], y in [-1.24, +0.36]
    ax0, ax1 = -1.42, 1.08
    ay0, ay1 = -0.26, 1.26
    acx, acy = 0.5 * (ax0 + ax1), 0.5 * (ay0 + ay1)
    ahx, ahy = 0.5 * (ax1 - ax0), 0.5 * (ay1 - ay0)

    bx0, bx1 = -1.42, -0.14
    by0, by1 = -1.24, 0.36
    bcx, bcy = 0.5 * (bx0 + bx1), 0.5 * (by0 + by1)
    bhx, bhy = 0.5 * (bx1 - bx0), 0.5 * (by1 - by0)

    z_plinth = 0.18
    z_floor2 = 1.24
    z_eave_a = 2.34
    z_peak_a = 3.34
    z_eave_b = 2.18
    z_peak_b = 3.06

    # 1. Grounded L-Shaped Stone Plinth + Courtyard Cobble Pad under Stairs & Balcony!
    bm_add_chamfer_box(bm_plinth, Vector((acx, acy, z_plinth * 0.5)), (ahx * 2.0 + 0.18, ahy * 2.0 + 0.18, z_plinth), bevel=0.030)
    bm_add_chamfer_box(bm_plinth, Vector((bcx, bcy, z_plinth * 0.5)), (bhx * 2.0 + 0.18, bhy * 2.0 + 0.18, z_plinth), bevel=0.030)
    # Courtyard cobbled pad in the front-right L-recess (x in [-0.14, 1.48], y in [-1.18, -0.22])
    bm_add_chamfer_box(bm_plinth, Vector((0.68, -0.70, 0.065)), (1.68, 1.04, 0.13), bevel=0.022)
    # Low moss tufts
    for mx, my in [(-1.54, -1.04), (1.18, 1.32), (-1.52, 1.18), (1.46, -0.22)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.042)), (0.26, 0.18, 0.080), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.028)

    # 2. Main Wing A & Front-Left Wing B Stone Walls + Gable Prisms + Quoins!
    # Wing A: full stone lower + upper stone/plaster gable
    bm_add_gable_prism(bm_stone, ax0, ax1, ay0, ay1, z_plinth, z_eave_a, z_peak_a, ridge_axis="X")
    # Wing B: slightly recessed X by 0.008 at shared left wall so ZERO coplanar Z-fighting with Wing A!
    bm_add_gable_prism(bm_stone, bx0 + 0.008, bx1, by0, by1, z_plinth, z_eave_b, z_peak_b, ridge_axis="Y")

    # Alternating limestone corner quoins on outer L-corners!
    add_corner_quoins(bm_quoin, acx, acy, ahx, ahy, z_plinth - 0.02, z_eave_a - 0.08, courses=9, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    # Front-left wing outer corners (front-left & front-right of Wing B)
    for sx_b in (-1.0, 1.0):
        for ci in range(8):
            zc = z_plinth + (ci + 0.5) * ((z_eave_b - 0.08 - z_plinth) / 8.0)
            lx = 0.25 if (ci % 2 == 0) else 0.14
            ly = 0.14 if (ci % 2 == 0) else 0.25
            qx = (bx0 + 0.008 - 0.032 + lx * 0.5) if sx_b < 0 else (bx1 + 0.032 - lx * 0.5)
            qy = by0 - 0.032 + ly * 0.5
            bm_add_chamfer_box(bm_quoin, Vector((qx, qy, zc)), (lx, ly, 0.21), bevel=0.014)

    # Rustic protruding stone courses on large exterior faces
    add_rustic_wall_stones(bm_quoin, Vector((acx, ay1, 1.24)), Vector((0, 1, 0)), Vector((1, 0, 0)), 2.10, 0.30, 2.15, count=16, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((ax1, acy, 1.24)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.20, 0.30, 2.15, count=10, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((ax0, 0.0, 1.24)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 2.10, 0.30, 2.05, count=15, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((bcx, by0, 1.20)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.90, 0.30, 2.02, count=8, depth=0.026, rng=rng)

    # 3. Blue-Grey Slate Intersecting L-Roofs! (Wing B terminates strictly in front of Wing A ridge — ZERO rear poke-through!)
    add_pitched_shingled_roof(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=acx, cy=acy, half_len_x=ahx, half_span_y=ahy,
        z_eave=z_eave_a, z_peak=z_peak_a,
        overhang_x=0.22, overhang_y=0.22,
        courses=5, shingles_per_row=7, shingle_thick=0.030, seed=1606,
    )
    # Wing B roof spans y in [by0 - 0.20, +0.44] (Wing A ridge is at y = +0.50, z = 3.34 > z_peak_b = 3.06!)
    rb_y0, rb_y1 = by0, 0.24
    add_pitched_shingled_roof_y(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=bcx, cy=0.5 * (rb_y0 + rb_y1), half_span_x=bhx, half_len_y=0.5 * (rb_y1 - rb_y0),
        z_eave=z_eave_b, z_peak=z_peak_b,
        overhang_x=0.20, overhang_y=0.18,
        courses=4, shingles_per_row=5, shingle_thick=0.030, seed=1607,
    )

    # 4. Covered Second-Floor Wooden Balcony Gallery (Galerie Pyrénéenne) in the L-Recess!
    gal_x0, gal_x1 = bx1 - 0.02, ax1 - 0.04
    gal_y0, gal_y1 = -0.92, ay0
    gal_head_z = z_eave_a - 0.34
    # Heavy oak floor joists + plank balcony deck at z = z_floor2
    bm_add_chamfer_box(bm_oak, Vector((0.5 * (gal_x0 + gal_x1), 0.5 * (gal_y0 + gal_y1), z_floor2 - 0.06)), (gal_x1 - gal_x0 + 0.08, gal_y1 - gal_y0 + 0.06, 0.10), bevel=0.010)
    # 3 stout oak balcony support posts reaching down to plinth + diagonal knee braces
    for px in (gal_x0 + 0.12, 0.5 * (gal_x0 + gal_x1), gal_x1 - 0.06):
        bm_add_chamfer_box(bm_oak, Vector((px, gal_y0 + 0.06, 0.5 * (0.10 + z_floor2 - 0.08))), (0.105, 0.105, z_floor2 - 0.18), bevel=0.010)
        # Upper gallery roof posts rising from balcony deck to gallery header (tucked strictly under slate roof!)
        bm_add_chamfer_box(bm_oak, Vector((px, gal_y0 + 0.06, 0.5 * (z_floor2 + gal_head_z))), (0.088, 0.088, gal_head_z - z_floor2), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((px, gal_y0 + 0.06, gal_head_z - 0.24)), Vector((px, gal_y0 + 0.34, gal_head_z + 0.02)), 0.048, 0.052)

    # Top gallery header beam + sloped blue-grey slate gallery roof covering the balcony cleanly!
    bm_add_chamfer_box(bm_oak, Vector((0.5 * (gal_x0 + gal_x1), gal_y0 + 0.06, gal_head_z)), (gal_x1 - gal_x0 + 0.14, 0.088, 0.088), bevel=0.008)
    add_lean_to_roof(
        bm_slate_a, bm_slate_b, bm_oak,
        x_min=gal_x0 - 0.04, x_max=gal_x1 + 0.20,
        y_min=gal_y0 - 0.14, y_max=ay0 + 0.06,
        z_high=z_eave_a + 0.02, z_low=gal_head_z + 0.06,
        slope_dir="-Y", style="shingle", courses=3, cols=5, seed=1608,
    )

    # Wooden Gallery Balustrade (front railing from left to stair landing entry, leaving right end open for stairs!)
    rail_x0, rail_x1 = gal_x0 + 0.08, gal_x1 - 0.34
    bm_add_chamfer_box(bm_gallery, Vector((0.5 * (rail_x0 + rail_x1), gal_y0 + 0.06, z_floor2 + 0.48)), (rail_x1 - rail_x0, 0.072, 0.056), bevel=0.008)
    bm_add_chamfer_box(bm_gallery, Vector((0.5 * (rail_x0 + rail_x1), gal_y0 + 0.06, z_floor2 + 0.06)), (rail_x1 - rail_x0, 0.062, 0.052), bevel=0.006)
    n_bal = 7
    for bi in range(n_bal):
        bx_p = rail_x0 + 0.08 + (rail_x1 - rail_x0 - 0.16) * (bi / float(n_bal - 1))
        bm_add_chamfer_box(bm_gallery, Vector((bx_p, gal_y0 + 0.06, z_floor2 + 0.27)), (0.042, 0.042, 0.42), bevel=0.005)

    # 5. Exterior Stone Staircase with Open Vaulted Wine-Barrel Alcove Underneath!
    st_y_min, st_y_max = -1.24, -0.78
    st_y_mid = 0.5 * (st_y_min + st_y_max)
    n_steps = 7
    st_x_bot = 1.50
    st_x_top = 0.68
    step_dx = (st_x_bot - st_x_top) / float(n_steps)
    step_dz = z_floor2 / float(n_steps)
    # Stone landing slab supported cleanly by slim stone corner pier (leaving front alcove WIDE OPEN for wine barrels!)
    bm_add_chamfer_box(bm_stone, Vector((st_x_top + 0.04, -0.98, z_floor2 - 0.10)), (0.38, 0.52, 0.20), bevel=0.014)
    bm_add_chamfer_box(bm_quoin, Vector((st_x_top + 0.04, -0.98, z_floor2 - 0.02)), (0.42, 0.56, 0.07), bevel=0.014)
    # Slim outer stone pier on left edge of landing (at st_x_top - 0.10, NOT blocking front of barrels!)
    bm_add_chamfer_box(bm_stone, Vector((st_x_top - 0.10, st_y_mid, z_floor2 * 0.5)), (0.16, 0.20, z_floor2), bevel=0.014)
    # Stepped stone staircase stringer & limestone tread slabs!
    for si in range(n_steps):
        sx_c = st_x_bot - (si + 0.5) * step_dx
        sz_top = (si + 1) * step_dz
        if si < 2:
            bm_add_chamfer_box(bm_stone, Vector((sx_c, st_y_mid, sz_top * 0.5)), (step_dx + 0.02, st_y_max - st_y_min, sz_top), bevel=0.012)
        else:
            # Open vaulted underside leaving full headroom below for visible wine barrels!
            bm_add_chamfer_box(bm_stone, Vector((sx_c, st_y_mid, sz_top - 0.12)), (step_dx + 0.04, st_y_max - st_y_min, 0.24), bevel=0.012)
        bm_add_chamfer_box(bm_quoin, Vector((sx_c + 0.01, st_y_mid, sz_top - 0.022)), (step_dx + 0.04, st_y_max - st_y_min + 0.05, 0.052), bevel=0.010)
    # Wooden stair handrail climbing alongside the outer (-Y) edge of the stone steps!
    bm_add_beam_between(bm_oak, Vector((st_x_bot, st_y_min + 0.05, 0.08)), Vector((st_x_bot, st_y_min + 0.05, 0.54)), 0.062, 0.062)
    bm_add_beam_between(bm_oak, Vector((st_x_top + 0.04, st_y_min + 0.05, z_floor2)), Vector((st_x_top + 0.04, st_y_min + 0.05, z_floor2 + 0.48)), 0.062, 0.062)
    bm_add_beam_between(bm_gallery, Vector((st_x_bot + 0.02, st_y_min + 0.05, 0.52)), Vector((st_x_top + 0.02, st_y_min + 0.05, z_floor2 + 0.48)), 0.055, 0.062)
    bm_add_beam_between(bm_gallery, Vector((st_x_bot + 0.02, st_y_min + 0.05, 0.30)), Vector((st_x_top + 0.02, st_y_min + 0.05, z_floor2 + 0.26)), 0.042, 0.046)

    # 6. Wine Barrels Clearly Visible Underneath the Open Stone Staircase & Courtyard!
    add_wooden_barrel(bm_gallery, bm_iron, None, Vector((0.92, -1.00, 0.12)), radius=0.20, height=0.45)
    add_wooden_barrel(bm_gallery, bm_iron, None, Vector((0.54, -1.04, 0.12)), radius=0.19, height=0.42)
    add_wooden_barrel(bm_gallery, bm_iron, None, Vector((0.84, -0.56, 0.12)), radius=0.19, height=0.42)

    # 7. Stout Stone Chimney rising on the Left/Rear junction
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=ax0 - 0.16, cy=acy + 0.24, z_bot=0.0, z_mid_step=1.68, z_top=3.58, wx=0.46, wy=0.54, rng=rng)

    # 8. Upper Balcony Door + Lower Cellar Door + Warm Glowing Upper & Lower Casement Windows!
    # Upper-floor plank door opening onto the covered wooden balcony gallery!
    add_plank_door(
        bm_oak, bm_gallery, bm_iron, None,
        center_base=Vector((0.28, ay0, z_floor2)),
        normal=Vector((0, -1, 0)),
        width=0.64, height=1.02, z_step=0.0, n_planks=5, include_step=False,
    )
    # Lower courtyard cellar door recessed under the balcony!
    add_plank_door(
        bm_oak, bm_gallery, bm_iron, bm_quoin,
        center_base=Vector((0.06, ay0, 0.12)),
        normal=Vector((0, -1, 0)),
        width=0.62, height=0.98, z_step=0.12, n_planks=4, arched=True,
    )
    # Front-left Wing B windows (lower & upper warm lit casements!)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((bcx, by0, 0.74)), Vector((0, -1, 0)), width=0.44, height=0.46, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((bcx, by0, 1.68)), Vector((0, -1, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=16.0)
    # Inner L-wing side window overlooking the balcony & courtyard!
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((bx1, -0.76, 1.66)), Vector((1, 0, 0)), width=0.38, height=0.42, has_shutters=False)
    # Balcony upper window beside the balcony door
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((0.78, ay0, 1.72)), Vector((0, -1, 0)), width=0.38, height=0.40, has_shutters=False)
    # Right (+X) gable windows (lower & upper)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((ax1, acy, 1.72)), Vector((1, 0, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    # Rear (+Y) warm casement windows
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((acx - 0.56, ay1, 0.78)), Vector((0, 1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((acx + 0.46, ay1, 1.72)), Vector((0, 1, 0)), width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0)
    # Left (-X) lower casement window
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_shutter, Vector((ax0, -0.58, 0.78)), Vector((-1, 0, 0)), width=0.42, height=0.44, has_shutters=True, shutter_open_deg=14.0)

    objs = finalize_parts([
        ("SW_Plinth", bm_plinth, mat_plinth, False),
        ("SW_Stone", bm_stone, mat_stone, False),
        ("SW_Quoins", bm_quoin, mat_quoin, False),
        ("SW_Plaster", bm_plaster, mat_plaster, False),
        ("SW_Oak", bm_oak, mat_oak, False),
        ("SW_GalleryWood", bm_gallery, mat_gallery, False),
        ("SW_Shutters", bm_shutter, mat_shutter, False),
        ("SW_SlateA", bm_slate_a, mat_slate_a, False),
        ("SW_SlateB", bm_slate_b, mat_slate_b, False),
        ("SW_Ridge", bm_ridge, mat_ridge, False),
        ("SW_Iron", bm_iron, mat_iron, True),
        ("SW_Glow", bm_glow, mat_glow, False),
        ("SW_Moss", bm_moss, mat_moss, True),
        ("SW_Soot", bm_soot, mat_soot, False),
    ])
    export_and_verify_terrain("bldg_southwest_ostal", objs, mobile_target_tris=6500)


# ---------------------------------------------------------------------------
# Batch Runner
# ---------------------------------------------------------------------------

BUILDERS = {
    "bldg_maury_shepherd_ostal": build_maury_shepherd_ostal,
    "bldg_parish_rectory": build_parish_rectory,
    "bldg_upper_weaver_ostal": build_upper_weaver_ostal,
    "bldg_herbalist_ostal": build_herbalist_ostal,
    "bldg_woodcutter_cottage": build_woodcutter_cottage,
    "bldg_southwest_ostal": build_southwest_ostal,
}


def main():
    only = [a for a in sys.argv[sys.argv.index("--") + 1:]] if "--" in sys.argv else []
    targets = only if only else list(BUILDERS.keys())
    for bid in targets:
        if bid not in BUILDERS:
            print(f"[WARN] Unknown building id: {bid}")
            continue
        print(f"\n=== Building {bid} ===")
        BUILDERS[bid]()
    print("\n=== Batch 1 Complete ===")


if __name__ == "__main__":
    main()
