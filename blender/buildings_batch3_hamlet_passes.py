"""
MONTAILLOU: THE SEVEN HEARTHS — Batch 3 Highland & River Pass Buildings (Blender 5.2.1)

Builds, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for 6 unique
Pyrenean highland & riverside diorama buildings:
  1. bldg_switchback_ostal      — Steep alpine A-frame shepherd ostal with snow-guard logs & lantern post
  2. bldg_tollkeeper_cottage    — Semi-fortified road-toll house with watch-dormer, barrier post & brazier
  3. bldg_abandoned_shepherd_hut — Half-ruined alpine stone bothy with collapsed roof, rubble & cold interior
  4. bldg_cheesemaker_bothy     — Curved-corner stone buron with mossy turf roof, cheese shelves & cauldron
  5. bldg_forester_cabin        — Notched dark-pine log lodge with stag antlers, pelt frame & river chimney
  6. bldg_ferryman_tollhouse    — Stilted riverside boathouse with plank dock, mooring ropes, oars & lantern

Scale: 1.0 Blender unit = 1 tactical tile. Front entrance faces -Y; grounded cleanly at Z = 0.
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
# Reusable Architectural Helpers (Zero Booleans, Zero Z-Fighting)
# ---------------------------------------------------------------------------

def add_plank_door(
    bm_frame,
    bm_door,
    bm_iron,
    center_bot,
    normal=Vector((0, -1, 0)),
    width=0.74,
    height=1.20,
    planks=5,
    arched=False,
    bm_arch_stone=None,
):
    """Add a recessed beveled plank door with oak surround, iron strap hinges, and pull ring."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix((
        (right.x, n.x, up.x),
        (right.y, n.y, up.y),
        (right.z, n.z, up.z),
    ))
    cb = Vector(center_bot)

    # Frame posts & lintel (+0.040 proud of wall)
    fw = 0.095
    if not arched:
        bm_add_chamfer_box(bm_frame, cb + n * 0.040 + up * (height + fw * 0.45), (width + fw * 2.2, 0.10, fw * 1.05), rot3, bevel=0.010)
    else:
        # Stone arch voussoirs around top half-circle
        r_arch = width * 0.5 + 0.055
        spring_z = height - width * 0.44
        target_arch = bm_arch_stone if bm_arch_stone is not None else bm_frame
        n_vous = 9
        for vi in range(n_vous):
            a = math.pi * ((vi + 0.5) / float(n_vous))
            v_off = right * (math.cos(a) * r_arch) + up * (spring_z + math.sin(a) * r_arch)
            v_rot = rot3 @ Matrix.Rotation(a - math.pi * 0.5, 3, "Y")
            bm_add_chamfer_box(target_arch, cb + v_off + n * 0.044, (0.12, 0.105, 0.14), v_rot, bevel=0.014)

    jamb_h = height if not arched else (height - width * 0.44)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_frame,
            cb + right * (sx * (width * 0.5 + fw * 0.48)) + n * 0.036 + up * (jamb_h * 0.5),
            (fw, 0.095, jamb_h),
            rot3,
            bevel=0.010,
        )

    # Individual vertical oak planks (+0.020 proud, strictly recessed behind frame)
    pw = width / float(planks)
    for pi in range(planks):
        px = -width * 0.5 + (pi + 0.5) * pw
        ph = height
        if arched:
            dx = abs(px)
            r_in = width * 0.5
            if dx < r_in:
                ph = (height - width * 0.44) + math.sqrt(max(0.0, r_in * r_in - dx * dx)) * 0.88
        bm_add_chamfer_box(
            bm_door,
            cb + right * px + n * 0.020 + up * (ph * 0.5),
            (pw * 0.93, 0.046, ph - 0.01),
            rot3,
            bevel=0.006,
        )

    # Iron strap hinges & pull ring (+0.052 proud, clear of planks)
    for hf in (0.24, 0.70 if not arched else 0.58):
        hz = height * hf
        bm_add_chamfer_box(bm_iron, cb - right * (width * 0.16) + n * 0.050 + up * hz, (width * 0.62, 0.020, 0.048), rot3, bevel=0.004)
        bm_add_cyl_between(
            bm_iron,
            cb - right * (width * 0.46) + n * 0.056 + up * (hz - 0.038),
            cb - right * (width * 0.46) + n * 0.056 + up * (hz + 0.038),
            0.016,
            segs=8,
        )
    h_pt = cb + right * (width * 0.32) + n * 0.054 + up * (height * 0.46)
    bm_add_chamfer_box(bm_iron, h_pt, (0.054, 0.022, 0.090), rot3, bevel=0.006)
    for rk in range(8):
        a0 = 2.0 * math.pi * rk / 8.0
        a1 = 2.0 * math.pi * (rk + 1) / 8.0
        p0 = h_pt + n * 0.020 + right * (math.cos(a0) * 0.038) + up * (-0.042 + math.sin(a0) * 0.038)
        p1 = h_pt + n * 0.020 + right * (math.cos(a1) * 0.038) + up * (-0.042 + math.sin(a1) * 0.038)
        bm_add_cyl_between(bm_iron, p0, p1, 0.009, segs=6)


def add_hanging_lantern(bm_iron, bm_glow, hook_pos, scale=1.0):
    """Build a hanging medieval wrought-iron lantern with glowing amber glass core below hook_pos."""
    hp = Vector(hook_pos)
    s = scale
    # Short iron chain link
    bm_add_cyl_between(bm_iron, hp, hp - Vector((0, 0, 0.08 * s)), 0.011 * s, segs=6)
    top_z = hp.z - 0.08 * s
    # Peaked iron cap
    bm_add_cyl_between(bm_iron, Vector((hp.x, hp.y, top_z)), Vector((hp.x, hp.y, top_z - 0.08 * s)), 0.022 * s, 0.125 * s, segs=6)
    # Glowing glass core
    body_h = 0.18 * s
    body_mid = top_z - 0.08 * s - body_h * 0.5
    bm_add_chamfer_box(bm_glow, Vector((hp.x, hp.y, body_mid)), (0.145 * s, 0.145 * s, body_h), bevel=0.012 * s)
    # 4 iron corner cage bars
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            p0 = Vector((hp.x + sx * 0.082 * s, hp.y + sy * 0.082 * s, top_z - 0.075 * s))
            p1 = Vector((hp.x + sx * 0.068 * s, hp.y + sy * 0.068 * s, top_z - 0.085 * s - body_h))
            bm_add_cyl_between(bm_iron, p0, p1, 0.011 * s, segs=6)
    # Bottom iron tray + finial
    bot_z = top_z - 0.08 * s - body_h
    bm_add_cyl_between(bm_iron, Vector((hp.x, hp.y, bot_z)), Vector((hp.x, hp.y, bot_z - 0.04 * s)), 0.095 * s, 0.055 * s, segs=6)
    bm_add_cyl_between(bm_iron, Vector((hp.x, hp.y, bot_z - 0.04 * s)), Vector((hp.x, hp.y, bot_z - 0.08 * s)), 0.020 * s, 0.006 * s, segs=6)


def add_pitched_roof_y(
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
    overhang_x=0.28,
    overhang_y=0.30,
    courses=11,
    shingles_per_row=12,
    shingle_thick=0.032,
    seed=21,
):
    """Pitched shingled roof whose ridge runs along the Y axis (front gable faces -Y!)."""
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

    # Solid timber sheathing slabs
    sheath_thick = 0.072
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

    # Exposed rafter tails along -X and +X eaves + front/back gable bargeboards
    n_rafters = max(6, int(dy_half * 4.5))
    for i in range(n_rafters):
        ty = -dy_half + 0.12 + (2.0 * dy_half - 0.24) * (i / float(max(1, n_rafters - 1)))
        for sx in (-1.0, 1.0):
            p_top = Vector((cx + sx * (half_span_x * 0.70), cy + ty, z_eave + (z_peak - z_eave) * 0.30 - 0.085))
            p_bot = Vector((cx + sx * (dx_half + 0.05), cy + ty, z_eave_tip - 0.075))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.060, 0.066, bevel=0.006)

    for sy in (-1.0, 1.0):
        by = cy + sy * (dy_half - 0.025)
        for sx in (-1.0, 1.0):
            p_pk = Vector((cx, by, z_peak - 0.045))
            p_ev = Vector((cx + sx * (dx_half + 0.02), by, z_eave_tip - 0.055))
            bm_add_beam_between(bm_wood, p_pk, p_ev, 0.054, 0.115, bevel=0.008)

    # Staggered overlapping slate/shingle courses
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    total_w = dy_half * 2.04
    base_sh_w = total_w / float(shingles_per_row)

    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat_base = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0.0, -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            step_lift = 0.015 + 0.005 * (ci % 2)
            tilt_extra = -sx * math.radians(3.2)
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
                j_rot = Matrix.Rotation(rng.uniform(-0.028, 0.028), 3, "X")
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

    # Ridge cap tiles along Y
    n_ridge = max(8, int(dy_half * 6.0))
    r_step = (dy_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        ry_pos = cy - dy_half * 1.02 + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((cx, ry_pos, z_peak + 0.062 + 0.005 * (ri % 2))),
            (0.22, r_step * 0.96, 0.098),
            Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "X"),
            bevel=0.026,
            segs=1,
        )
    return slope_ang, z_eave, z_peak, z_eave_tip, slope_len


def add_split_log_stack(bm_bark, bm_end, center_bot, axis="Y", length=0.52, cols=4, rows=4, r_log=0.058, seed=31):
    """Stack split firewood logs neatly along axis ('X' or 'Y')."""
    rng = random.Random(seed)
    cb = Vector(center_bot)
    for row in range(rows):
        n_c = cols - (row % 2)
        z = cb.z + r_log + row * (r_log * 1.72)
        for ci in range(n_c):
            off = (ci - 0.5 * (n_c - 1)) * (r_log * 2.08) + rng.uniform(-0.008, 0.008)
            lr = r_log * rng.uniform(0.88, 1.08)
            hlen = length * 0.5 * rng.uniform(0.92, 1.08)
            if axis == "Y":
                p0 = Vector((cb.x + off, cb.y - hlen, z))
                p1 = Vector((cb.x + off, cb.y + hlen, z))
                e0 = p0 - Vector((0, 0.008, 0))
                e1 = p1 + Vector((0, 0.008, 0))
            else:
                p0 = Vector((cb.x - hlen, cb.y + off, z))
                p1 = Vector((cb.x + hlen, cb.y + off, z))
                e0 = p0 - Vector((0.008, 0, 0))
                e1 = p1 + Vector((0.008, 0, 0))
            bm_add_cyl_between(bm_bark, p0, p1, lr, lr * rng.uniform(0.92, 1.04), segs=7, cap=True)
            # Pale split end caps slightly proud so zero Z-fighting!
            bm_add_cyl_between(bm_end, e0, p0 + (p1 - p0).normalized() * 0.004, lr * 0.80, lr * 0.80, segs=7, cap=True)
            bm_add_cyl_between(bm_end, p1 - (p1 - p0).normalized() * 0.004, e1, lr * 0.80, lr * 0.80, segs=7, cap=True)


def add_rope_coil(bm_rope, center_bot, inner_r=0.07, turns=3.2, rope_r=0.022, segs_per_turn=14):
    """Build a realistic spiral coiled hemp mooring rope lying flat on a dock/surface."""
    cb = Vector(center_bot)
    total_pts = int(turns * segs_per_turn) + 1
    pts = []
    rads = []
    for i in range(total_pts):
        t = i / float(segs_per_turn)
        ang = t * 2.0 * math.pi
        rad = inner_r + t * (rope_r * 2.12)
        z = cb.z + rope_r + (0.004 * math.sin(ang * 3.0))
        pts.append(Vector((cb.x + math.cos(ang) * rad, cb.y + math.sin(ang) * rad, z)))
        rads.append(rope_r)
    loft_tube(bm_rope, pts, rads, segs=7, cap_start=True, cap_end=True, up_hint=Vector((0, 0, 1)))


def add_rounded_rect_prism(bm, cx, cy, hx, hy, corner_r, z_bot, z_top, corner_segs=5):
    """Watertight extruded prism with smooth rounded corners (for Pyrenean buron/bothy!)."""
    cr = min(corner_r, hx * 0.85, hy * 0.85)
    pts_2d = []
    corners = [
        (cx + hx - cr, cy + hy - cr, 0.0, math.pi * 0.5),
        (cx - hx + cr, cy + hy - cr, math.pi * 0.5, math.pi),
        (cx - hx + cr, cy - hy + cr, math.pi, math.pi * 1.5),
        (cx + hx - cr, cy - hy + cr, math.pi * 1.5, math.pi * 2.0),
    ]
    for ccx, ccy, a0, a1 in corners:
        for k in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (k / float(corner_segs))
            pts_2d.append((ccx + math.cos(a) * cr, ccy + math.sin(a) * cr))

    vb = [bm.verts.new(Vector((px, py, z_bot))) for px, py in pts_2d]
    vt = [bm.verts.new(Vector((px, py, z_top))) for px, py in pts_2d]
    n = len(pts_2d)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((vb[i], vb[ni], vt[ni], vt[i]))
    bm.faces.new(list(reversed(vb)))
    bm.faces.new(vt)
    return pts_2d


# ===========================================================================
# 1. BLDG_SWITCHBACK_OSTAL — Steep Alpine A-Frame Shepherd Ostal
# ===========================================================================

def build_bldg_switchback_ostal():
    clear_scene()
    rng = random.Random(301)

    mat_plinth = make_pbr_mat("Ostal_Plinth", "#5a5d62", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Ostal_Stone", "#707378", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Ostal_Quoin", "#878a90", roughness=0.82, mobile_mat_type=0)
    mat_larch = make_pbr_mat("Ostal_Larch", "#6b4b30", roughness=0.80, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Ostal_DarkOak", "#443021", roughness=0.82, mobile_mat_type=0)
    mat_door = make_pbr_mat("Ostal_Door", "#573b26", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Ostal_SlateA", "#36404d", roughness=0.78, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Ostal_SlateB", "#2b333e", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Ostal_Ridge", "#4b5563", roughness=0.82, mobile_mat_type=0)
    mat_snow = make_pbr_mat("Ostal_Snow", "#dce3ea", roughness=0.86, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Ostal_Iron", "#27292e", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Ostal_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_log = make_pbr_mat("Ostal_LogBark", "#5c3f28", roughness=0.86, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("Ostal_LogEnd", "#c8a97a", roughness=0.84, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Ostal_Soot", "#1d1d1f", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_larch = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_snow = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_log = bmesh.new()
    bm_log_end = bmesh.new()
    bm_soot = bmesh.new()

    cx, cy = 0.0, 0.06
    hx, hy = 1.18, 1.05
    z_plinth = 0.22
    z_eave = 1.12
    z_peak = 3.76  # Dramatic steep alpine A-frame pitch!

    # 1. Heavy granite alpine plinth + perimeter foundation stones + drifted snow banks
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy - 0.08, z_plinth * 0.5)), (hx * 2.0 + 0.56, hy * 2.0 + 0.52, z_plinth), bevel=0.040)
    for sy in (-1.0, 1.0):
        for i in range(7):
            fx = cx - hx - 0.16 + (hx * 2.0 + 0.32) * (i / 6.0)
            bm_add_chamfer_box(
                bm_stone if i % 2 == 0 else bm_quoin,
                Vector((fx, cy - 0.08 + sy * (hy + 0.22), 0.11)),
                (rng.uniform(0.24, 0.36), 0.14, rng.uniform(0.16, 0.23)),
                rot_deg(0, 0, rng.uniform(-4, 4)),
                bevel=0.022,
            )
    for sx in (-1.0, 1.0):
        for i in range(6):
            fy = cy - hy - 0.12 + (hy * 2.0 + 0.18) * (i / 5.0)
            bm_add_chamfer_box(
                bm_stone if i % 2 == 1 else bm_quoin,
                Vector((cx + sx * (hx + 0.24), fy, 0.11)),
                (0.14, rng.uniform(0.24, 0.34), rng.uniform(0.16, 0.23)),
                rot_deg(0, 0, rng.uniform(-4, 4)),
                bevel=0.022,
            )
    # Soft alpine snow drifts tucked around plinth corners
    for sxp, syp, sw, sd, sh in [
        (-1.38, -0.95, 0.44, 0.32, 0.13),
        (1.32, -0.88, 0.38, 0.28, 0.11),
        (-1.32, 1.12, 0.52, 0.34, 0.15),
        (1.24, 1.08, 0.48, 0.36, 0.14),
        (0.15, 1.24, 0.65, 0.26, 0.12),
    ]:
        bm_add_chamfer_box(bm_snow, Vector((sxp, syp, z_plinth + sh * 0.35 - 0.02)), (sw, sd, sh), rot_deg(0, 0, rng.uniform(-18, 18)), bevel=0.045)

    # 2. Low stone base wall (z_plinth..z_eave) + timber-planked A-frame gable attic (z_eave..z_peak)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_eave))), (hx * 2.0, hy * 2.0, z_eave - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_eave - 0.02, courses=4, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.68)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.9, z_plinth + 0.06, z_eave - 0.06, count=12, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + 0.55, cy - hy, 0.68)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.78, z_plinth + 0.06, z_eave - 0.06, count=5, depth=0.026, rng=rng)

    # Watertight A-frame larch timber gable volume (ridge along Y!)
    bm_add_gable_tri(bm_larch, cx - hx, cx + hx, cy - hy, cy + hy, z_eave - 0.02, z_peak, ridge_axis="Y")

    # Horizontal weathered larch gable planking relief + heavy dark-oak A-frame timber collar/posts on Front (-Y) and Back (+Y)
    for sy in (-1.0, 1.0):
        wy = cy + sy * (hy + 0.024)
        # Heavy stone-to-timber sill beam
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_eave + 0.02)), (hx * 2.06, 0.095, 0.105), bevel=0.010)
        # Collar beam & king post + diagonal alpine braces
        z_col1 = z_eave + (z_peak - z_eave) * 0.36
        z_col2 = z_eave + (z_peak - z_eave) * 0.68
        hw1 = hx * (1.0 - 0.36) - 0.05
        hw2 = hx * (1.0 - 0.68) - 0.04
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_col1)), (hw1 * 2.0, 0.082, 0.088), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_col2)), (hw2 * 2.0, 0.074, 0.078), bevel=0.008)
        # Vertical posts framing the upper gable center
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bm_oak, Vector((cx + sx * 0.38, wy, 0.5 * (z_eave + z_col1))), (0.080, 0.076, z_col1 - z_eave), bevel=0.008)
            bm_add_beam_between(bm_oak, Vector((cx + sx * (hx - 0.08), wy, z_eave + 0.02)), Vector((cx + sx * 0.38, wy, z_col1)), 0.068, 0.072)
            bm_add_beam_between(bm_oak, Vector((cx + sx * (hw1 - 0.04), wy, z_col1)), Vector((cx, wy, z_col2)), 0.064, 0.068)
        bm_add_beam_between(bm_oak, Vector((cx, wy, z_col2)), Vector((cx, wy, z_peak - 0.12)), 0.068, 0.074)

    # 3. Steep Alpine Dark Slate A-Frame Roof (ridge along Y!)
    slope_ang, z_ev_eff, z_pk_eff, z_ev_tip, slope_len = add_pitched_roof_y(
        bm_slate_a,
        bm_slate_b,
        bm_ridge,
        bm_oak,
        cx=cx,
        cy=cy,
        half_span_x=hx,
        half_len_y=hy,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.30,
        overhang_y=0.34,
        courses=12,
        shingles_per_row=11,
        shingle_thick=0.032,
        seed=301,
    )

    # 4. Signature Alpine Timber Snow-Guard Logs pinned along BOTH steep roof slopes!
    # Plus crisp drifted snow pillows trapped behind each snow-guard log!
    # Split the upper-right (+X) log cleanly around the chimney (cy + 0.34, wy=0.48) so ZERO clipping!
    dy_log = hy + 0.24
    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0.0, -math.sin(slope_ang))).normalized()
        for frac in (0.48, 0.80):
            base_pt = Vector((cx, cy, z_pk_eff)) + down_dir * (frac * slope_len)
            log_c = base_pt + n_out * 0.088
            # Determine Y-segments (split upper-right log cleanly before chimney!)
            if sx > 0 and frac < 0.65:
                y_spans = [(-dy_log, 0.04)]
            else:
                y_spans = [(-dy_log, dy_log)]
            for ya, yb in y_spans:
                p0 = Vector((log_c.x, cy + ya, log_c.z))
                p1 = Vector((log_c.x, cy + yb, log_c.z))
                bm_add_cyl_between(bm_log, p0, p1, 0.056, 0.054, segs=8, cap=True)
                bm_add_cyl_between(bm_log_end, p0 - Vector((0, 0.008, 0)), p0 + Vector((0, 0.004, 0)), 0.045, 0.045, segs=8)
                bm_add_cyl_between(bm_log_end, p1 - Vector((0, 0.004, 0)), p1 + Vector((0, 0.008, 0)), 0.045, 0.045, segs=8)
                span_len = yb - ya
                n_br = max(2, int(span_len * 1.6))
                for bi in range(n_br):
                    by = ya + span_len * (0.14 + 0.72 * (bi / float(max(1, n_br - 1))))
                    bp = Vector((log_c.x, cy + by, log_c.z))
                    bm_add_chamfer_box(bm_oak, bp - n_out * 0.042 + down_dir * 0.045, (0.14, 0.068, 0.075), rmat, bevel=0.008)
                    bm_add_chamfer_box(bm_iron, bp + n_out * 0.010, (0.13, 0.032, 0.13), rmat, bevel=0.005)
                # Soft snow bank caught right upslope behind the snow-guard log!
                snow_c = Vector((base_pt.x, cy + 0.5 * (ya + yb), base_pt.z)) - down_dir * 0.12 + n_out * 0.062
                bm_add_chamfer_box(bm_snow, snow_c, (0.20, span_len * 0.94, 0.082), rmat, bevel=0.032)

    # Ridge snow cap dusting along top of ridge tiles
    for ri in range(5):
        ry_p = cy - dy_log * 0.75 + (dy_log * 1.50) * (ri / 4.0)
        bm_add_chamfer_box(bm_snow, Vector((cx, ry_p, z_pk_eff + 0.115)), (0.22, rng.uniform(0.32, 0.48), 0.068), bevel=0.028)

    # 5. Chunky Alpine Stone Chimney piercing the right (+X) slope!
    add_stone_chimney(
        bm_stone,
        bm_quoin,
        bm_soot,
        cx=cx + 0.72,
        cy=cy + 0.34,
        z_bot=z_plinth,
        z_mid_step=2.55,
        z_top=4.04,
        wx=0.44,
        wy=0.48,
        rng=rng,
    )
    # Little snow collar on chimney shoulder
    bm_add_chamfer_box(bm_snow, Vector((cx + 0.72, cy + 0.34, 2.66)), (0.56, 0.60, 0.065), bevel=0.026)

    # 6. Front (-Y) Entrance: Heavy plank door, stone front step, small upper alpine balcony & glowing windows
    door_x = cx - 0.34
    door_y = cy - hy
    # Stone front doorstep grounded cleanly on plinth
    bm_add_chamfer_box(bm_quoin, Vector((door_x, door_y - 0.20, z_plinth + 0.055)), (0.96, 0.42, 0.11), bevel=0.018)
    add_plank_door(bm_oak, bm_door, bm_iron, Vector((door_x, door_y, z_plinth + 0.06)), Vector((0, -1, 0)), width=0.70, height=1.12)

    # Lower right glowing leaded window on front wall
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_door,
        center=Vector((cx + 0.48, door_y, 0.74)),
        normal=Vector((0, -1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0,
    )
    # Upper gable loft glowing window + miniature alpine wooden balcony!
    z_balc = z_eave + (z_peak - z_eave) * 0.36
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_door,
        center=Vector((cx, door_y - 0.02, z_balc + 0.42)),
        normal=Vector((0, -1, 0)),
        width=0.44, height=0.48, has_shutters=True, shutter_open_deg=18.0,
    )
    # Carved wooden alpine balcony platform + rail beneath upper gable window
    balc_w = 0.96
    bm_add_chamfer_box(bm_oak, Vector((cx, door_y - 0.18, z_balc - 0.02)), (balc_w, 0.34, 0.065), bevel=0.008)
    for sx in (-0.36, 0.0, 0.36):
        bm_add_beam_between(bm_oak, Vector((cx + sx, door_y - 0.02, z_balc - 0.24)), Vector((cx + sx, door_y - 0.30, z_balc - 0.04)), 0.052, 0.058)
    bm_add_chamfer_box(bm_oak, Vector((cx, door_y - 0.32, z_balc + 0.30)), (balc_w, 0.055, 0.055), bevel=0.007)
    for bi in range(7):
        bx = cx - balc_w * 0.45 + (balc_w * 0.90) * (bi / 6.0)
        bm_add_chamfer_box(bm_larch, Vector((bx, door_y - 0.32, z_balc + 0.14)), (0.046, 0.032, 0.28), bevel=0.005)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (balc_w * 0.47), door_y - 0.18, z_balc + 0.30)), (0.052, 0.32, 0.052), bevel=0.006)

    # Rear (+Y) gable glowing window
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_door,
        center=Vector((cx, cy + hy + 0.02, z_balc + 0.36)),
        normal=Vector((0, 1, 0)),
        width=0.42, height=0.46, has_shutters=True, shutter_open_deg=15.0,
    )

    # 7. Warm Iron Lantern Post at the front step (-Y, left-front of door)!
    lp_x, lp_y = door_x - 0.62, door_y - 0.24
    # Stone collar base + stout chamfered oak post + curved iron hanging arm
    bm_add_chamfer_box(bm_quoin, Vector((lp_x, lp_y, z_plinth + 0.08)), (0.24, 0.24, 0.18), bevel=0.022)
    bm_add_chamfer_box(bm_oak, Vector((lp_x, lp_y, z_plinth + 0.72)), (0.105, 0.105, 1.24), bevel=0.012)
    bm_add_chamfer_box(bm_oak, Vector((lp_x, lp_y, z_plinth + 1.36)), (0.145, 0.145, 0.065), bevel=0.012)
    # Iron bracket arm extending forward-right toward step
    p_arm0 = Vector((lp_x, lp_y, z_plinth + 1.28))
    p_arm1 = Vector((lp_x + 0.26, lp_y - 0.14, z_plinth + 1.32))
    bm_add_cyl_between(bm_iron, p_arm0, p_arm1, 0.016, 0.014, segs=6)
    bm_add_cyl_between(bm_iron, Vector((lp_x, lp_y, z_plinth + 1.06)), Vector((lp_x + 0.16, lp_y - 0.08, z_plinth + 1.30)), 0.013, 0.013, segs=6)
    add_hanging_lantern(bm_iron, bm_glow, p_arm1, scale=1.05)

    # 8. Stacked Split Logs clearly visible along the front-right stone wall & under the left snow-sheltered eave!
    add_split_log_stack(bm_log, bm_log_end, Vector((cx + 0.56, door_y - 0.18, z_plinth)), axis="Y", length=0.32, cols=4, rows=3, r_log=0.048, seed=3012)
    add_split_log_stack(bm_log, bm_log_end, Vector((cx - hx - 0.16, cy - 0.12, z_plinth)), axis="X", length=0.40, cols=5, rows=4, r_log=0.052, seed=301)
    # Chopping block stump at front-right corner
    stump_pos = Vector((cx + hx + 0.08, door_y - 0.14, z_plinth))
    bm_add_cyl_between(bm_log, stump_pos, stump_pos + Vector((0, 0, 0.30)), 0.14, 0.13, segs=9)
    bm_add_cyl_between(bm_log_end, stump_pos + Vector((0, 0, 0.29)), stump_pos + Vector((0, 0, 0.312)), 0.122, 0.122, segs=9)

    objs = [
        make_bmesh_obj("Ostal_Plinth", bm_plinth, mat_plinth, smooth=False),
        make_bmesh_obj("Ostal_Stone", bm_stone, mat_stone, smooth=False),
        make_bmesh_obj("Ostal_Quoin", bm_quoin, mat_quoin, smooth=False),
        make_bmesh_obj("Ostal_Larch", bm_larch, mat_larch, smooth=False),
        make_bmesh_obj("Ostal_Oak", bm_oak, mat_oak, smooth=False),
        make_bmesh_obj("Ostal_Door", bm_door, mat_door, smooth=False),
        make_bmesh_obj("Ostal_SlateA", bm_slate_a, mat_slate_a, smooth=False),
        make_bmesh_obj("Ostal_SlateB", bm_slate_b, mat_slate_b, smooth=False),
        make_bmesh_obj("Ostal_Ridge", bm_ridge, mat_ridge, smooth=False),
        make_bmesh_obj("Ostal_Snow", bm_snow, mat_snow, smooth=True),
        make_bmesh_obj("Ostal_Iron", bm_iron, mat_iron, smooth=False),
        make_bmesh_obj("Ostal_Glow", bm_glow, mat_glow, smooth=False),
        make_bmesh_obj("Ostal_Logs", bm_log, mat_log, smooth=False),
        make_bmesh_obj("Ostal_LogEnds", bm_log_end, mat_log_end, smooth=False),
        make_bmesh_obj("Ostal_Soot", bm_soot, mat_soot, smooth=False),
    ]
    export_and_verify_terrain("bldg_switchback_ostal", objs, mobile_target_tris=6500)


# ===========================================================================
# 2. BLDG_TOLLKEEPER_COTTAGE — Semi-Fortified Stone Road-Toll House
# ===========================================================================

def build_bldg_tollkeeper_cottage():
    clear_scene()
    rng = random.Random(302)

    mat_plinth = make_pbr_mat("Toll_Plinth", "#6e685e", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Toll_Stone", "#8a8071", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Toll_Quoin", "#a39886", roughness=0.82, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Toll_Oak", "#423023", roughness=0.80, mobile_mat_type=0)
    mat_wood_lt = make_pbr_mat("Toll_WoodLt", "#6a4c32", roughness=0.78, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Toll_Plaster", "#cfc1a5", roughness=0.84, mobile_mat_type=0)
    mat_terra_a = make_pbr_mat("Toll_TerraA", "#9e4c32", roughness=0.78, mobile_mat_type=0)
    mat_terra_b = make_pbr_mat("Toll_TerraB", "#853d27", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Toll_Ridge", "#b05a3e", roughness=0.80, mobile_mat_type=0)
    mat_red = make_pbr_mat("Toll_RedPaint", "#a82d24", roughness=0.76, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Toll_Iron", "#26282d", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_dark = make_pbr_mat("Toll_DarkSlit", "#16171a", roughness=0.92, mobile_mat_type=0)
    mat_glow = make_pbr_mat("Toll_WindowGlow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_ember = make_pbr_mat("Toll_Embers", "#d93208", roughness=0.52, emission_hex="#ff3c08", emission_strength=2.3, mobile_mat_type=3)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_oak = bmesh.new()
    bm_wood_lt = bmesh.new()
    bm_plaster = bmesh.new()
    bm_terra_a = bmesh.new()
    bm_terra_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_red = bmesh.new()
    bm_iron = bmesh.new()
    bm_dark = bmesh.new()
    bm_glow = bmesh.new()
    bm_ember = bmesh.new()

    cx, cy = -0.10, 0.12
    hx, hy = 1.15, 0.96
    z_plinth = 0.24
    z_eave = 2.18
    z_peak = 3.36

    # 1. Heavy fortified battered stone plinth (extended toward -Y for brazier & toll post)
    bm_add_chamfer_box(bm_plinth, Vector((cx + 0.08, cy - 0.14, z_plinth * 0.5)), (hx * 2.0 + 0.72, hy * 2.0 + 0.72, z_plinth), bevel=0.042)
    # Stone cobble border blocks
    for i in range(8):
        fx = cx - hx - 0.18 + (hx * 2.0 + 0.52) * (i / 7.0)
        for sy in (-1.0, 1.0):
            by = cy - 0.14 + sy * (hy + 0.34)
            bm_add_chamfer_box(bm_stone if i % 2 == 0 else bm_quoin, Vector((fx, by, 0.11)), (0.28, 0.12, 0.19), bevel=0.020)

    # 2. Stout two-story fortified stone walls + gable ends (ridge along X)
    bm_add_gable_prism(bm_stone, cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="X")
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_eave - 0.04, courses=8, q_len=0.30, q_short=0.16, q_thick=0.036, rng=rng)
    # Dressed stone belt stringcourse wrapping entire fortress cottage at z=1.32
    bm_add_chamfer_box(bm_quoin, Vector((cx, cy, 1.32)), (hx * 2.0 + 0.09, hy * 2.0 + 0.09, 0.11), bevel=0.016)
    # Rustic protruding masonry relief stones
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 1.15)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.9, z_plinth + 0.10, z_eave - 0.15, count=16, depth=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 1.15)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.5, z_plinth + 0.10, z_eave - 0.15, count=12, depth=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 1.15)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.5, z_plinth + 0.10, z_eave - 0.15, count=12, depth=0.030, rng=rng)

    # 3. Narrow Fortified Arrow-Slit Side Windows (recessed dressed stone embrasures on -X, +X, +Y!)
    def add_arrow_slit(pos, normal, lit=False):
        n = Vector(normal).normalized()
        up = Vector((0, 0, 1))
        right = up.cross(n).normalized()
        rot3 = Matrix(((right.x, n.x, up.x), (right.y, n.y, up.y), (right.z, n.z, up.z)))
        p = Vector(pos)
        # Stone chamfered surround (+0.034 proud)
        bm_add_chamfer_box(bm_quoin, p + n * 0.032 + up * 0.30, (0.34, 0.075, 0.095), rot3, bevel=0.012)
        bm_add_chamfer_box(bm_quoin, p + n * 0.032 - up * 0.30, (0.36, 0.095, 0.095), rot3, bevel=0.012)
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bm_quoin, p + right * (sx * 0.115) + n * 0.030, (0.11, 0.072, 0.54), rot3, bevel=0.010)
        # Dark arrow slit aperture (+0.022 proud, strictly inside stone surround)
        bm_add_chamfer_box(bm_glow if lit else bm_dark, p + n * 0.022, (0.11, 0.026, 0.50), rot3, bevel=0.0)
        # Iron cross-bar inside slit (+0.038 proud)
        bm_add_chamfer_box(bm_iron, p + n * 0.038, (0.12, 0.018, 0.026), rot3, bevel=0.002)

    add_arrow_slit(Vector((cx - hx, cy - 0.32, 1.72)), Vector((-1, 0, 0)), lit=True)
    add_arrow_slit(Vector((cx - hx, cy + 0.38, 1.72)), Vector((-1, 0, 0)), lit=False)
    add_arrow_slit(Vector((cx + hx, cy - 0.30, 1.72)), Vector((1, 0, 0)), lit=True)
    add_arrow_slit(Vector((cx + hx, cy + 0.36, 1.72)), Vector((1, 0, 0)), lit=False)
    add_arrow_slit(Vector((cx - 0.45, cy + hy, 1.74)), Vector((0, 1, 0)), lit=False)
    add_arrow_slit(Vector((cx + 0.45, cy + hy, 1.74)), Vector((0, 1, 0)), lit=True)

    # 4. Steep Weathered Terracotta Tiled Main Roof (ridge along X)
    add_pitched_shingled_roof(
        bm_terra_a,
        bm_terra_b,
        bm_ridge,
        bm_oak,
        cx=cx,
        cy=cy,
        half_len_x=hx,
        half_span_y=hy,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.16,
        overhang_y=0.22,
        courses=8,
        shingles_per_row=12,
        shingle_thick=0.032,
        seed=302,
    )

    # 5. Signature Projecting Timber Watch-Dormer Overhang (Bretèche) above the -Y Entrance!
    dx_c = cx
    d_hw = 0.62
    d_y_back = cy - hy + 0.25   # anchored solidly into main roof/wall
    d_y_front = cy - hy - 0.56  # projects boldly out over the entrance!
    d_z_bot = 1.80
    d_z_eave = 2.66
    d_z_peak = 3.16

    # Solid projecting watch-box prism (plaster & dark timber framing)
    bm_add_gable_prism(bm_plaster, dx_c - d_hw, dx_c + d_hw, d_y_front, d_y_back, d_z_bot, d_z_eave, d_z_peak, ridge_axis="Y")
    # Heavy oak floor deck & corbeled diagonal timber struts supporting the overhang!
    bm_add_chamfer_box(bm_oak, Vector((dx_c, 0.5 * (d_y_front + d_y_back), d_z_bot - 0.03)), (d_hw * 2.0 + 0.12, (d_y_back - d_y_front) + 0.10, 0.11), bevel=0.012)
    for sx in (-0.48, 0.0, 0.48):
        bm_add_beam_between(
            bm_oak,
            Vector((dx_c + sx, cy - hy - 0.02, d_z_bot - 0.46)),
            Vector((dx_c + sx, d_y_front + 0.08, d_z_bot - 0.04)),
            0.082,
            0.088,
        )
    # Half-timber studs & braces on watch-dormer front & sides (+0.025 proud of plaster)
    for sx in (-1.0, 1.0):
        # Corner posts
        bm_add_chamfer_box(bm_oak, Vector((dx_c + sx * (d_hw + 0.015), d_y_front - 0.015, 0.5 * (d_z_bot + d_z_eave))), (0.085, 0.085, d_z_eave - d_z_bot), bevel=0.008)
        # Side sills & braces
        bm_add_chamfer_box(bm_oak, Vector((dx_c + sx * (d_hw + 0.018), 0.5 * (d_y_front + d_y_back), d_z_eave - 0.04)), (0.068, d_y_back - d_y_front, 0.080), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((dx_c + sx * (d_hw + 0.02), d_y_front + 0.04, d_z_bot + 0.04)), Vector((dx_c + sx * (d_hw + 0.02), cy - hy - 0.02, d_z_eave - 0.08)), 0.060, 0.064)
    # Front horizontal timber beam at dormer eave
    bm_add_chamfer_box(bm_oak, Vector((dx_c, d_y_front - 0.02, d_z_eave - 0.03)), (d_hw * 2.0 + 0.10, 0.082, 0.085), bevel=0.008)
    # Warm glowing horizontal watch-window across the front of the projecting watch-dormer!
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_red,
        center=Vector((dx_c, d_y_front, 2.24)),
        normal=Vector((0, -1, 0)),
        width=0.72, height=0.40, has_shutters=True, shutter_open_deg=18.0,
    )
    # Watch-dormer pitched terracotta roof (ridge along Y!)
    add_pitched_roof_y(
        bm_terra_a,
        bm_terra_b,
        bm_ridge,
        bm_oak,
        cx=dx_c,
        cy=0.5 * (d_y_front + d_y_back),
        half_span_x=d_hw,
        half_len_y=0.5 * (d_y_back - d_y_front),
        z_eave=d_z_eave,
        z_peak=d_z_peak,
        overhang_x=0.16,
        overhang_y=0.18,
        courses=4,
        shingles_per_row=6,
        shingle_thick=0.028,
        seed=3021,
    )

    # 6. Stone Chimney at rear-right (+X, +Y)
    add_stone_chimney(bm_stone, bm_quoin, bm_dark, cx=cx + hx + 0.14, cy=cy + 0.36, z_bot=0.0, z_mid_step=1.65, z_top=3.58, wx=0.42, wy=0.48, rng=rng)

    # 7. Stout Iron-Studded Fortified Plank Door under the Watch-Dormer + Small Toll Pay-Window!
    door_x = cx - 0.18
    door_y = cy - hy
    bm_add_chamfer_box(bm_quoin, Vector((door_x, door_y - 0.16, z_plinth + 0.05)), (0.94, 0.36, 0.10), bevel=0.016)
    add_plank_door(bm_quoin, bm_wood_lt, bm_iron, Vector((door_x, door_y, z_plinth + 0.04)), Vector((0, -1, 0)), width=0.74, height=1.22, arched=True, bm_arch_stone=bm_quoin)
    # Small glowing toll-clerk booth window beside the door (+X side of front wall)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_red,
        center=Vector((cx + 0.64, door_y, 0.86)),
        normal=Vector((0, -1, 0)),
        width=0.38, height=0.40, has_shutters=True, shutter_open_deg=20.0,
    )

    # 8. Red-and-Timber Toll Barrier Post beside the door (Front-Right: +X, -Y)!
    bp_x, bp_y = cx + hx + 0.14, door_y - 0.34
    # Stone footing + stout vertical oak fulcrum post with red heraldic band + iron pivot
    bm_add_chamfer_box(bm_quoin, Vector((bp_x, bp_y, z_plinth + 0.10)), (0.28, 0.28, 0.22), bevel=0.022)
    bm_add_chamfer_box(bm_oak, Vector((bp_x, bp_y, z_plinth + 0.64)), (0.14, 0.14, 0.96), bevel=0.014)
    bm_add_chamfer_box(bm_red, Vector((bp_x, bp_y, z_plinth + 0.92)), (0.156, 0.156, 0.20), bevel=0.010)
    # Forked iron pivot yoke on top of post
    p_piv = Vector((bp_x, bp_y, z_plinth + 1.14))
    bm_add_chamfer_box(bm_iron, p_piv, (0.17, 0.10, 0.12), bevel=0.010)
    # Striped red-and-timber counterweighted toll barrier pole angled cleanly forward-outward (~34° up)
    pole_dir = Vector((-math.cos(math.radians(34)), -0.34, math.sin(math.radians(34)))).normalized()
    pole_segs = 6
    pole_total = 1.56
    p_tail = p_piv - pole_dir * 0.34
    for si in range(pole_segs):
        t0 = si / float(pole_segs)
        t1 = (si + 1) / float(pole_segs)
        pa = p_tail + pole_dir * (t0 * pole_total)
        pb = p_tail + pole_dir * (t1 * pole_total)
        r0 = 0.056 - 0.016 * t0
        r1 = 0.056 - 0.016 * t1
        bm_add_cyl_between(bm_red if si % 2 == 0 else bm_wood_lt, pa, pb, r0, r1, segs=8)
    # Heavy banded counterweight box at tail end of barrier pole
    bm_add_chamfer_box(bm_oak, p_tail, (0.20, 0.18, 0.20), bevel=0.016)
    bm_add_chamfer_box(bm_iron, p_tail, (0.22, 0.20, 0.05), bevel=0.006)
    # Companion low striped toll marker bollard on the front-right plinth edge (clear of toll window!)
    cp_x, cp_y = cx + 0.36, door_y - 0.44
    bm_add_chamfer_box(bm_oak, Vector((cp_x, cp_y, z_plinth + 0.28)), (0.10, 0.10, 0.56), bevel=0.010)
    bm_add_chamfer_box(bm_red, Vector((cp_x, cp_y, z_plinth + 0.50)), (0.115, 0.115, 0.12), bevel=0.008)

    # 9. Glowing Iron Coal Brazier at the Front-Left (-X, -Y) beside the entrance!
    bz_x, bz_y = cx - 0.92, door_y - 0.30
    bz_z = z_plinth
    # Forged iron tripod legs
    for k in range(3):
        a = math.radians(30 + k * 120)
        foot = Vector((bz_x + math.cos(a) * 0.22, bz_y + math.sin(a) * 0.22, bz_z))
        top_leg = Vector((bz_x + math.cos(a) * 0.13, bz_y + math.sin(a) * 0.13, bz_z + 0.50))
        bm_add_cyl_between(bm_iron, foot, top_leg, 0.022, 0.018, segs=6)
    # Riveted fire-basket bowl (flared octagonal iron cage + solid pan)
    bm_add_cyl_between(bm_iron, Vector((bz_x, bz_y, bz_z + 0.44)), Vector((bz_x, bz_y, bz_z + 0.66)), 0.15, 0.23, segs=8)
    bm_add_cyl_between(bm_iron, Vector((bz_x, bz_y, bz_z + 0.64)), Vector((bz_x, bz_y, bz_z + 0.70)), 0.245, 0.245, segs=8)
    # Deep glowing red-orange ember bed topped with dark charred coal chunks!
    bm_add_cyl_between(bm_ember, Vector((bz_x, bz_y, bz_z + 0.62)), Vector((bz_x, bz_y, bz_z + 0.72)), 0.20, 0.13, segs=8)
    for ci in range(11):
        ang = 2.0 * math.pi * ci / 11.0 + rng.uniform(-0.2, 0.2)
        dist = rng.uniform(0.02, 0.15)
        cpos = Vector((bz_x + math.cos(ang) * dist, bz_y + math.sin(ang) * dist, bz_z + rng.uniform(0.69, 0.76)))
        bm_add_chamfer_box(bm_dark if ci % 3 != 0 else bm_ember, cpos, (0.075, 0.068, 0.064), rot_deg(rng.uniform(0, 45), rng.uniform(0, 45), rng.uniform(0, 45)), bevel=0.022)

    objs = [
        make_bmesh_obj("Toll_Plinth", bm_plinth, mat_plinth, smooth=False),
        make_bmesh_obj("Toll_Stone", bm_stone, mat_stone, smooth=False),
        make_bmesh_obj("Toll_Quoin", bm_quoin, mat_quoin, smooth=False),
        make_bmesh_obj("Toll_Oak", bm_oak, mat_oak, smooth=False),
        make_bmesh_obj("Toll_WoodLt", bm_wood_lt, mat_wood_lt, smooth=False),
        make_bmesh_obj("Toll_Plaster", bm_plaster, mat_plaster, smooth=False),
        make_bmesh_obj("Toll_TerraA", bm_terra_a, mat_terra_a, smooth=False),
        make_bmesh_obj("Toll_TerraB", bm_terra_b, mat_terra_b, smooth=False),
        make_bmesh_obj("Toll_Ridge", bm_ridge, mat_ridge, smooth=False),
        make_bmesh_obj("Toll_Red", bm_red, mat_red, smooth=False),
        make_bmesh_obj("Toll_Iron", bm_iron, mat_iron, smooth=False),
        make_bmesh_obj("Toll_Dark", bm_dark, mat_dark, smooth=False),
        make_bmesh_obj("Toll_Glow", bm_glow, mat_glow, smooth=False),
        make_bmesh_obj("Toll_Embers", bm_ember, mat_ember, smooth=False),
    ]
    export_and_verify_terrain("bldg_tollkeeper_cottage", objs, mobile_target_tris=6500)


# ===========================================================================
# 3. BLDG_ABANDONED_SHEPHERD_HUT — Weathered Half-Ruined Alpine Stone Bothy
# ===========================================================================

def build_bldg_abandoned_shepherd_hut():
    clear_scene()
    rng = random.Random(303)

    # Strictly cold, weathered, uninhabited palette — ZERO emissive materials!
    mat_plinth = make_pbr_mat("Ruin_Plinth", "#4f5358", roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Ruin_Stone", "#64686d", roughness=0.88, mobile_mat_type=0)
    mat_stone_lt = make_pbr_mat("Ruin_StoneLt", "#7a7e84", roughness=0.85, mobile_mat_type=0)
    mat_interior = make_pbr_mat("Ruin_ColdInt", "#1e2024", roughness=0.94, mobile_mat_type=0)
    mat_wood = make_pbr_mat("Ruin_RottenWood", "#4b4239", roughness=0.88, mobile_mat_type=0)
    mat_door = make_pbr_mat("Ruin_DoorWood", "#574b3e", roughness=0.86, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Ruin_SlateA", "#383f48", roughness=0.82, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Ruin_SlateB", "#2c323b", roughness=0.84, mobile_mat_type=0)
    mat_snow = make_pbr_mat("Ruin_Snow", "#cfd8e0", roughness=0.88, mobile_mat_type=0)
    mat_lichen = make_pbr_mat("Ruin_Lichen", "#535d44", roughness=0.90, mobile_mat_type=0)
    mat_rust = make_pbr_mat("Ruin_RustIron", "#4c3328", metallic=0.65, roughness=0.58, mobile_mat_type=1)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_stone_lt = bmesh.new()
    bm_interior = bmesh.new()
    bm_wood = bmesh.new()
    bm_door = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_snow = bmesh.new()
    bm_lichen = bmesh.new()
    bm_rust = bmesh.new()

    cx, cy = -0.06, 0.0
    hx, hy = 1.18, 0.90
    wt = 0.24  # Thick drystone walls so the ruined hollow interior is genuinely visible!
    z_plinth = 0.20
    z_eave = 1.54
    z_peak = 2.48

    # 1. Weathered alpine turf/rock plinth + dark cold earth interior floor
    bm_add_chamfer_box(bm_plinth, Vector((cx + 0.06, cy, z_plinth * 0.5)), (hx * 2.0 + 0.56, hy * 2.0 + 0.48, z_plinth), bevel=0.042)
    bm_add_chamfer_box(bm_interior, Vector((cx, cy, z_plinth + 0.02)), ((hx - wt + 0.04) * 2.0, (hy - wt + 0.04) * 2.0, 0.05), bevel=0.0)

    # 2. Hollow Ruined Drystone Walls (Left -X stands high with intact gable; Right +X is partially collapsed!)
    # Left (-X) wall + full gable triangle
    bm_add_gable_prism(bm_stone, cx - hx, cx - hx + wt, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="X")
    # Back (+Y) wall: intact on left 60%, crumbling lower toward right (+X)
    bm_add_chamfer_box(bm_stone, Vector((cx - 0.36, cy + hy - wt * 0.5, 0.5 * (z_plinth + z_eave))), (1.64, wt, z_eave - z_plinth), bevel=0.018)
    bm_add_chamfer_box(bm_stone, Vector((cx + 0.80, cy + hy - wt * 0.5, 0.5 * (z_plinth + 1.05))), (0.76, wt, 1.05 - z_plinth), bevel=0.022)
    # Jagged stepped masonry stones crowning the broken back-right wall
    for si, (sx, sz) in enumerate([(cx + 0.52, 1.38), (cx + 0.72, 1.18), (cx + 0.94, 1.08), (cx + 1.10, 0.92)]):
        bm_add_chamfer_box(bm_stone_lt if si % 2 == 0 else bm_stone, Vector((sx, cy + hy - wt * 0.5, sz)), (0.24, wt * 0.98, 0.22), rot_deg(0, rng.uniform(-5, 5), 0), bevel=0.022)

    # Right (+X) wall: heavily collapsed jagged ruin wall (low front-right corner, higher rear-right)
    bm_add_chamfer_box(bm_stone, Vector((cx + hx - wt * 0.5, cy + 0.26, 0.5 * (z_plinth + 0.96))), (wt, 1.24, 0.96 - z_plinth), bevel=0.022)
    bm_add_chamfer_box(bm_stone, Vector((cx + hx - wt * 0.5, cy - 0.56, 0.5 * (z_plinth + 0.62))), (wt, 0.68, 0.62 - z_plinth), bevel=0.024)

    # Front (-Y) wall: split around an open doorway (door_x = cx - 0.26, door_w = 0.68) and an unglazed cold window (win_x = cx + 0.52)!
    fy = cy - hy + wt * 0.5
    door_x = cx - 0.26
    door_w = 0.68
    door_top = z_plinth + 1.14
    # Left front wall pier (cx - hx .. door_x - door_w*0.5)
    lx0, lx1 = cx - hx, door_x - door_w * 0.5
    bm_add_chamfer_box(bm_stone, Vector((0.5 * (lx0 + lx1), fy, 0.5 * (z_plinth + z_eave))), (lx1 - lx0, wt, z_eave - z_plinth), bevel=0.016)
    # Stone lintel & wall above doorway
    bm_add_chamfer_box(bm_stone_lt, Vector((door_x, fy, door_top + 0.08)), (door_w + 0.24, wt + 0.03, 0.16), bevel=0.016)
    bm_add_chamfer_box(bm_stone, Vector((door_x, fy, 0.5 * (door_top + 0.16 + z_eave))), (door_w + 0.12, wt, z_eave - (door_top + 0.16)), bevel=0.014)
    # Center pier between door and broken front-right window
    px0 = door_x + door_w * 0.5
    px1 = cx + 0.34
    bm_add_chamfer_box(bm_stone, Vector((0.5 * (px0 + px1), fy, 0.5 * (z_plinth + z_eave - 0.06))), (px1 - px0, wt, (z_eave - 0.06) - z_plinth), bevel=0.018)
    # Lower wall sill under cold unglazed front-right window + crumbled right corner
    bm_add_chamfer_box(bm_stone, Vector((cx + 0.76, fy, 0.5 * (z_plinth + 0.68))), (0.84, wt, 0.68 - z_plinth), bevel=0.020)
    # Dark cold recessed window frame on Left (-X) wall (NO lit glass!)
    wl_pos = Vector((cx - hx, cy + 0.06, 0.96))
    bm_add_chamfer_box(bm_stone_lt, wl_pos + Vector((-0.03, 0, 0.24)), (0.09, 0.48, 0.09), bevel=0.012)
    bm_add_chamfer_box(bm_stone_lt, wl_pos + Vector((-0.03, 0, -0.24)), (0.10, 0.50, 0.09), bevel=0.012)
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone_lt, wl_pos + Vector((-0.03, sy * 0.20, 0)), (0.08, 0.09, 0.42), bevel=0.010)
    bm_add_chamfer_box(bm_interior, wl_pos + Vector((-0.02, 0, 0)), (0.03, 0.32, 0.40), bevel=0.0)
    # Broken hanging shutter dangling crookedly on left window
    bm_add_chamfer_box(bm_wood, wl_pos + Vector((-0.065, -0.28, -0.05)), (0.032, 0.20, 0.38), rot_deg(12, 0, 14), bevel=0.005)

    # Rustic corner quoins on surviving corners + wall relief stones
    add_rustic_wall_stones(bm_stone_lt, Vector((cx - hx, cy, 0.90)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.5, z_plinth + 0.08, z_eave - 0.08, count=11, depth=0.030, rng=rng)
    add_rustic_wall_stones(bm_stone_lt, Vector((cx - 0.35, cy + hy, 0.90)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.4, z_plinth + 0.08, z_eave - 0.08, count=10, depth=0.030, rng=rng)

    # Small tumbled stone hearth chimney stub on rear-left (+Y, -X)
    add_stone_chimney(bm_stone, bm_stone_lt, bm_interior, cx=cx - 0.72, cy=cy + hy + 0.14, z_bot=0.0, z_mid_step=1.35, z_top=2.36, wx=0.40, wy=0.42, rng=rng)

    # 3. Partially Collapsed Dark Timber Roof Rafters & Broken Sagging Slate Patches!
    # Main ridge beam: intact from left gable (cx - hx - 0.18) to mid-right (cx + 0.48), then snapped & sagging into the hut!
    p_ridge_l = Vector((cx - hx - 0.18, cy, z_peak))
    p_ridge_m = Vector((cx + 0.42, cy, z_peak - 0.08))
    p_ridge_fall = Vector((cx + 0.98, cy + 0.08, z_plinth + 0.56))
    bm_add_beam_between(bm_wood, p_ridge_l, p_ridge_m, 0.095, 0.105)
    bm_add_beam_between(bm_wood, p_ridge_m, p_ridge_fall, 0.088, 0.095)

    # Wall plate beams (intact on left half, broken on right)
    for sy in (-1.0, 1.0):
        bm_add_beam_between(bm_wood, Vector((cx - hx - 0.14, cy + sy * (hy - 0.08), z_eave + 0.02)), Vector((cx + 0.36, cy + sy * (hy - 0.08), z_eave - 0.04)), 0.085, 0.085)

    # Exposed timber rafters across both slopes (some intact, some snapped/missing, one fallen inside!)
    slope_ang = math.atan2(z_peak - z_eave, hy)
    rafter_xs = [cx - hx - 0.12, cx - 0.88, cx - 0.52, cx - 0.16, cx + 0.20, cx + 0.54]
    for ri, rx in enumerate(rafter_xs):
        frac_x = max(0.0, (rx - (cx - hx)) / (2.0 * hx))
        sag = 0.06 * (frac_x ** 2) * 3.0
        for sy in (-1.0, 1.0):
            if ri == 5 and sy == -1.0:
                # Snapped rafter hanging down into the ruined front-right bay!
                bm_add_beam_between(bm_wood, Vector((rx, cy, z_peak - 0.18)), Vector((rx + 0.18, cy - 0.62, z_plinth + 0.35)), 0.062, 0.068)
                continue
            p_top = Vector((rx, cy, z_peak - sag))
            span_f = 1.18 if ri <= 3 else rng.uniform(0.55, 0.88)
            p_bot = Vector((rx, cy + sy * (hy * span_f), z_peak - sag - (z_peak - z_eave) * span_f))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.062, 0.068)

    # Horizontal roof purlins on the surviving left section
    for sy in (-1.0, 1.0):
        for pf in (0.35, 0.72):
            py = cy + sy * (hy * pf)
            pz = z_peak - (z_peak - z_eave) * pf + 0.04
            x_end = cx + (0.34 if sy > 0 else 0.18)
            bm_add_beam_between(bm_wood, Vector((cx - hx - 0.16, py, pz)), Vector((x_end, py, pz - 0.06)), 0.048, 0.052)

    # Broken Sagging Slate Roof Patches (covering left-back ~62% and left-front ~48% with ragged missing tiles!)
    slope_len = math.hypot(hy + 0.18, (z_peak - z_eave) * ((hy + 0.18) / hy))
    for sy in (-1.0, 1.0):
        rx_ang = -sy * slope_ang
        rmat_base = Matrix.Rotation(rx_ang, 3, "X")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()
        courses = 6
        c_step = slope_len / float(courses)
        for ci in range(courses):
            frac_d = 1.0 - (ci + 0.5) / float(courses)
            # Ragged broken right edge per course!
            max_cols = (6 if sy > 0 else 5) - (1 if ci in (0, 5) else 0)
            for si in range(max_cols):
                # Skip a couple interior tiles to create authentic weathered roof holes!
                if (sy < 0 and ci == 2 and si == 3) or (sy > 0 and ci == 1 and si == 4):
                    continue
                sh_x = cx - hx - 0.14 + (si + 0.5 + 0.35 * (ci % 2)) * 0.25
                dist_pk = frac_d * slope_len
                # Sagging tilt toward the broken right side
                sag_z = -0.05 * max(0.0, (sh_x - (cx - 0.45))) ** 1.4
                base_pt = Vector((sh_x, cy, z_peak + 0.05 + sag_z)) + down_dir * dist_pk
                sag_rot = Matrix.Rotation(rng.uniform(-0.09, 0.09) + (0.08 if si == max_cols - 1 else 0.0), 3, "Y")
                tilt_c = Matrix.Rotation(rx_ang + sy * math.radians(3.5), 3, "X")
                bm_add_chamfer_box(
                    bm_slate_a if (ci + si) % 2 == 0 else bm_slate_b,
                    base_pt + n_out * (0.045 + rng.uniform(-0.006, 0.012)),
                    (0.235, c_step * 1.22, 0.028),
                    tilt_c @ sag_rot,
                    bevel=0.005,
                )
        # Organic clustered windblown snow drifts clinging along lower slate eaves & gable edge!
        for sp_x, sp_f in [(cx - 0.92, 0.78), (cx - 0.52, 0.84), (cx - 0.78, 0.22)]:
            for dk in range(3):
                jx = sp_x + rng.uniform(-0.14, 0.14)
                jf = max(0.10, min(0.92, sp_f + rng.uniform(-0.08, 0.08)))
                sp_pt = Vector((jx, cy, z_peak + 0.05)) + down_dir * (jf * slope_len) + n_out * 0.062
                bm_add_chamfer_box(
                    bm_snow,
                    sp_pt,
                    (rng.uniform(0.18, 0.30), rng.uniform(0.15, 0.24), 0.044),
                    rmat_base @ Matrix.Rotation(rng.uniform(-0.4, 0.4), 3, "Z"),
                    bevel=0.022,
                    segs=2,
                )

    # 4. Crooked Unhinged Wooden Door hanging askew in the front doorway (-Y)!
    # Hinged only at bottom-left, tilted 12° crooked and swung ajar 26° outward!
    hinge_origin = Vector((door_x - door_w * 0.46, cy - hy + 0.02, z_plinth + 0.04))
    d_rot = Matrix.Rotation(math.radians(-26.0), 3, "Z") @ Matrix.Rotation(math.radians(11.0), 3, "Y")
    for pi in range(4):
        local_x = (pi + 0.5) * (door_w / 4.0)
        p_c = hinge_origin + d_rot @ Vector((local_x, -0.02, 0.54))
        bm_add_chamfer_box(bm_door, p_c, (door_w / 4.0 * 0.92, 0.045, 1.06), d_rot, bevel=0.006)
    # Cross battens & rusted crooked hinges on door
    for bz in (0.24, 0.82):
        bm_add_chamfer_box(bm_wood, hinge_origin + d_rot @ Vector((door_w * 0.48, -0.052, bz)), (door_w * 0.88, 0.032, 0.072), d_rot, bevel=0.005)
    bm_add_chamfer_box(bm_rust, hinge_origin + d_rot @ Vector((door_w * 0.22, -0.055, 0.24)), (0.36, 0.018, 0.046), d_rot, bevel=0.003)
    # Broken upper hinge hanging off the door jamb
    bm_add_chamfer_box(bm_rust, Vector((door_x - door_w * 0.50, cy - hy - 0.02, z_plinth + 0.86)), (0.24, 0.022, 0.046), rot_deg(0, 32, 0), bevel=0.003)

    # 5. Snow-Dusted Rock Rubble Mound spilling from the collapsed right (+X, -Y) corner + fallen slates!
    rubble_centers = [
        (cx + 0.95, cy - 0.72, 0.22), (cx + 1.16, cy - 0.48, 0.20), (cx + 0.72, cy - 0.88, 0.16),
        (cx + 1.24, cy - 0.05, 0.18), (cx + 0.86, cy - 0.25, 0.24), (cx + 0.58, cy + 0.12, 0.20),
        (cx + 1.18, cy + 0.52, 0.17), (cx + 0.42, cy - 0.52, 0.18), (cx + 0.98, cy - 0.92, 0.14),
        (cx + 0.65, cy - 0.38, 0.28), (cx + 1.05, cy - 0.62, 0.30), (cx + 0.82, cy - 0.60, 0.32),
        (cx + 0.18, cy + 0.22, 0.16), (cx + 0.38, cy + 0.48, 0.18),
    ]
    for ri, (rx, ry, rz) in enumerate(rubble_centers):
        sw, sd, sh = rng.uniform(0.18, 0.36), rng.uniform(0.16, 0.30), rng.uniform(0.12, 0.24)
        bm_add_chamfer_box(
            bm_stone if ri % 2 == 0 else bm_stone_lt,
            Vector((rx, ry, z_plinth + rz * 0.55)),
            (sw, sd, sh),
            rot_deg(rng.uniform(-22, 22), rng.uniform(-22, 22), rng.uniform(0, 90)),
            bevel=0.025,
        )
    # Fallen loose slate tiles scattered among the rubble
    for fi in range(6):
        fx = cx + rng.uniform(0.45, 1.32)
        fy = cy + rng.uniform(-0.98, 0.35)
        bm_add_chamfer_box(
            bm_slate_a if fi % 2 == 0 else bm_slate_b,
            Vector((fx, fy, z_plinth + rng.uniform(0.14, 0.26))),
            (0.24, 0.20, 0.026),
            rot_deg(rng.uniform(-18, 18), rng.uniform(-18, 18), rng.uniform(0, 90)),
            bevel=0.005,
        )
    # Snow-dusting caps on top of rubble mound, crumbling wall tops, and interior floor drift
    for snx, sny, snz, snw, snd, snh in [
        (cx + 0.92, cy - 0.62, z_plinth + 0.26, 0.58, 0.48, 0.10),
        (cx + 1.18, cy - 0.18, z_plinth + 0.18, 0.42, 0.50, 0.09),
        (cx + 0.50, cy - 0.12, z_plinth + 0.12, 0.62, 0.54, 0.11),
        (cx - 0.62, cy - 1.02, z_plinth + 0.06, 0.56, 0.28, 0.09),
        (cx + 0.84, cy + hy - wt * 0.5, 1.10, 0.52, 0.22, 0.07),
    ]:
        bm_add_chamfer_box(bm_snow, Vector((snx, sny, snz)), (snw, snd, snh), rot_deg(0, 0, rng.uniform(-12, 12)), bevel=0.035)
    # Dead lichen/moss tufts around ruined base
    for lx, ly in [(cx - 1.24, cy - 0.72), (cx - 1.22, cy + 0.62), (cx - 0.25, cy + 1.02)]:
        bm_add_chamfer_box(bm_lichen, Vector((lx, ly, z_plinth + 0.04)), (0.28, 0.22, 0.08), bevel=0.030)

    objs = [
        make_bmesh_obj("Ruin_Plinth", bm_plinth, mat_plinth, smooth=False),
        make_bmesh_obj("Ruin_Stone", bm_stone, mat_stone, smooth=False),
        make_bmesh_obj("Ruin_StoneLt", bm_stone_lt, mat_stone_lt, smooth=False),
        make_bmesh_obj("Ruin_ColdInt", bm_interior, mat_interior, smooth=False),
        make_bmesh_obj("Ruin_Wood", bm_wood, mat_wood, smooth=False),
        make_bmesh_obj("Ruin_Door", bm_door, mat_door, smooth=False),
        make_bmesh_obj("Ruin_SlateA", bm_slate_a, mat_slate_a, smooth=False),
        make_bmesh_obj("Ruin_SlateB", bm_slate_b, mat_slate_b, smooth=False),
        make_bmesh_obj("Ruin_Snow", bm_snow, mat_snow, smooth=True),
        make_bmesh_obj("Ruin_Lichen", bm_lichen, mat_lichen, smooth=True),
        make_bmesh_obj("Ruin_Rust", bm_rust, mat_rust, smooth=False),
    ]
    export_and_verify_terrain("bldg_abandoned_shepherd_hut", objs, mobile_target_tris=6500)


# ===========================================================================
# 4. BLDG_CHEESEMAKER_BOTHY — Squat Curved-Corner Pyrenean Stone Buron
# ===========================================================================

def build_bldg_cheesemaker_bothy():
    clear_scene()
    rng = random.Random(304)

    mat_plinth = make_pbr_mat("Buron_Plinth", "#69645b", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Buron_Stone", "#857d70", roughness=0.86, mobile_mat_type=0)
    mat_stone_lt = make_pbr_mat("Buron_StoneLt", "#9b9284", roughness=0.82, mobile_mat_type=0)
    mat_flag = make_pbr_mat("Buron_Flagstone", "#5c6268", roughness=0.82, mobile_mat_type=0)
    mat_turf_a = make_pbr_mat("Buron_TurfA", "#4f6a35", roughness=0.90, mobile_mat_type=0)
    mat_turf_b = make_pbr_mat("Buron_TurfB", "#647e40", roughness=0.88, mobile_mat_type=0)
    mat_pine = make_pbr_mat("Buron_Pine", "#8a623c", roughness=0.78, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Buron_Oak", "#543b27", roughness=0.80, mobile_mat_type=0)
    mat_cheese = make_pbr_mat("Buron_Cheese", "#ecd9a4", roughness=0.74, mobile_mat_type=0)
    mat_cheese_r = make_pbr_mat("Buron_CheeseRind", "#d9bc7a", roughness=0.80, mobile_mat_type=0)
    mat_copper = make_pbr_mat("Buron_Copper", "#bd6a3b", metallic=0.84, roughness=0.34, mobile_mat_type=1)
    mat_milk = make_pbr_mat("Buron_Milk", "#f2ece0", roughness=0.45, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Buron_Iron", "#2b2d32", metallic=0.78, roughness=0.40, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Buron_WindowGlow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.4, mobile_mat_type=3)
    mat_ember = make_pbr_mat("Buron_HearthFire", "#dc380a", roughness=0.52, emission_hex="#ff420c", emission_strength=2.2, mobile_mat_type=3)
    mat_flower = make_pbr_mat("Buron_Flower", "#e8cf58", roughness=0.82, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_stone_lt = bmesh.new()
    bm_flag = bmesh.new()
    bm_turf_a = bmesh.new()
    bm_turf_b = bmesh.new()
    bm_pine = bmesh.new()
    bm_oak = bmesh.new()
    bm_cheese = bmesh.new()
    bm_cheese_r = bmesh.new()
    bm_copper = bmesh.new()
    bm_milk = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_ember = bmesh.new()
    bm_flower = bmesh.new()

    cx, cy = -0.06, 0.14
    hx, hy = 1.12, 0.88
    cr = 0.42  # Charming curved Pyrenean buron corners!
    z_plinth = 0.20
    z_eave = 1.44
    z_roof_top = 2.28

    # 1. Rounded-corner pasture stone plinth (roomy in front-left for hearth & right for cheese racks)
    add_rounded_rect_prism(bm_plinth, cx + 0.06, cy - 0.16, hx + 0.56, hy + 0.48, 0.55, 0.0, z_plinth, corner_segs=6)

    # 2. Squat Curved-Corner Pyrenean Stone Buron Body + Rugged Drystone Relief Bands!
    wall_pts = add_rounded_rect_prism(bm_stone, cx, cy, hx, hy, cr, z_plinth, z_eave, corner_segs=5)
    # Scatter sculpted protruding drystone masonry stones smoothly around the curved perimeter!
    n_wp = len(wall_pts)
    for row in range(5):
        rz = z_plinth + 0.14 + row * 0.23
        for idx in range(0, n_wp, 1):
            if (idx + row) % 2 == 0:
                continue
            p0 = Vector((wall_pts[idx][0], wall_pts[idx][1], 0.0))
            p1 = Vector((wall_pts[(idx + 1) % n_wp][0], wall_pts[(idx + 1) % n_wp][1], 0.0))
            tang = (p1 - p0)
            if tang.length < 0.05:
                continue
            u_dir = tang.normalized()
            n_dir = Vector((u_dir.y, -u_dir.x, 0.0)).normalized()
            mid = 0.5 * (p0 + p1)
            # Ensure normal points outward from (cx, cy)
            if n_dir.dot(mid - Vector((cx, cy, 0.0))) < 0:
                n_dir = -n_dir
            # Keep door & front window zone clean!
            if mid.y < cy - hy + 0.15 and abs(mid.x - (cx - 0.28)) < 0.48:
                continue
            if mid.y < cy - hy + 0.15 and abs(mid.x - (cx + 0.42)) < 0.34:
                continue
            rot3 = Matrix(((u_dir.x, n_dir.x, 0.0), (u_dir.y, n_dir.y, 0.0), (0.0, 0.0, 1.0)))
            sw = min(0.32, tang.length * 0.92)
            bm_add_chamfer_box(
                bm_stone_lt if (idx + row) % 3 == 0 else bm_stone,
                Vector((mid.x, mid.y, rz)) + n_dir * 0.018,
                (sw, 0.058, rng.uniform(0.12, 0.17)),
                rot3,
                bevel=0.014,
            )

    # 3. Thick Mossy Turf-and-Flagstone Roof (Layered overhanging flagstones + mounded lush green turf dome!)
    # Tier A: Projecting flat slate/lauze eave flagstones ringing the curved perimeter
    eave_pts = add_rounded_rect_prism(bm_flag, cx, cy, hx + 0.24, hy + 0.22, cr + 0.16, z_eave - 0.04, z_eave + 0.10, corner_segs=6)
    # Individual overlapping perimeter stone slabs around the eaves for rich hand-laid silhouette
    for i in range(len(eave_pts)):
        p0 = Vector((eave_pts[i][0], eave_pts[i][1], 0.0))
        p1 = Vector((eave_pts[(i + 1) % len(eave_pts)][0], eave_pts[(i + 1) % len(eave_pts)][1], 0.0))
        tang = p1 - p0
        if tang.length < 0.06:
            continue
        u_dir = tang.normalized()
        mid = 0.5 * (p0 + p1)
        n_dir = (mid - Vector((cx, cy, 0.0))).normalized()
        rot3 = Matrix(((u_dir.x, n_dir.x, 0.0), (u_dir.y, n_dir.y, 0.0), (0.0, 0.0, 1.0)))
        bm_add_chamfer_box(
            bm_flag if i % 2 == 0 else bm_stone_lt,
            Vector((mid.x, mid.y, z_eave + 0.06 + 0.012 * (i % 2))) + n_dir * 0.04,
            (max(0.24, tang.length * 1.12), 0.34, 0.068),
            rot3 @ Matrix.Rotation(math.radians(14.0), 3, "X"),
            bevel=0.014,
        )

    # Tier B: Stepped mounded lush alpine turf roof built as a smooth lofted rounded-rect dome!
    dome_layers = [
        (0.0, hx + 0.20, hy + 0.18, cr + 0.14, z_eave + 0.09),
        (0.22, hx + 0.04, hy + 0.02, cr + 0.06, z_eave + 0.32),
        (0.50, hx * 0.78, hy * 0.72, cr * 0.85, z_eave + 0.56),
        (0.78, hx * 0.48, hy * 0.40, cr * 0.55, z_eave + 0.74),
        (1.00, hx * 0.20, hy * 0.12, cr * 0.20, z_roof_top),
    ]
    rings_dome = []
    for _, rx, ry, rcr, rz in dome_layers:
        pts_l = []
        ccorners = [
            (cx + rx - rcr, cy + ry - rcr, 0.0, math.pi * 0.5),
            (cx - rx + rcr, cy + ry - rcr, math.pi * 0.5, math.pi),
            (cx - rx + rcr, cy - ry + rcr, math.pi, math.pi * 1.5),
            (cx + rx - rcr, cy - ry + rcr, math.pi * 1.5, math.pi * 2.0),
        ]
        for ccx, ccy, a0, a1 in ccorners:
            for k in range(5):
                a = a0 + (a1 - a0) * (k / 4.0)
                j = rng.uniform(-0.018, 0.018)
                pts_l.append(bm_turf_a.verts.new(Vector((ccx + math.cos(a) * rcr, ccy + math.sin(a) * rcr, rz + j))))
        rings_dome.append(pts_l)
    n_d = len(rings_dome[0])
    for li in range(len(rings_dome) - 1):
        ra, rb = rings_dome[li], rings_dome[li + 1]
        for k in range(n_d):
            nk = (k + 1) % n_d
            bm_turf_a.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_turf_a.faces.new(rings_dome[-1])

    # Soft organic mossy turf cushions + embedded grey roof flagstones proudly visible on the mossy turf roof!
    for ti in range(12):
        ang = rng.uniform(0, 2.0 * math.pi)
        rf = rng.uniform(0.28, 0.84)
        tx = cx + math.cos(ang) * hx * rf
        ty = cy + math.sin(ang) * hy * rf
        tz = z_eave + 0.10 + (z_roof_top - z_eave - 0.10) * max(0.0, 1.0 - rf * rf) ** 0.72
        bm_add_chamfer_box(
            bm_turf_b,
            Vector((tx, ty, tz - 0.01)),
            (rng.uniform(0.26, 0.40), rng.uniform(0.22, 0.34), 0.055),
            rot_deg(rng.uniform(-10, 10), rng.uniform(-10, 10), rng.uniform(0, 90)),
            bevel=0.026,
            segs=2,
        )
        if ti % 3 == 0:
            bm_add_chamfer_box(bm_flower, Vector((tx + 0.05, ty - 0.04, tz + 0.032)), (0.058, 0.058, 0.036), bevel=0.016)
    # Proud weathered grey roof-weight flagstones resting visibly across the curved mossy turf slopes!
    for fx, fy, fz, rx_d, ry_d in [
        (cx - 0.56, cy - 0.46, z_eave + 0.44, 28, -16),
        (cx + 0.48, cy - 0.48, z_eave + 0.44, 28, 16),
        (cx - 0.06, cy - 0.54, z_eave + 0.40, 30, 0),
        (cx + 0.08, cy + 0.50, z_eave + 0.45, -28, 4),
        (cx - 0.64, cy + 0.30, z_eave + 0.44, -18, -22),
        (cx + 0.62, cy + 0.16, z_eave + 0.45, -8, 24),
        (cx + 0.12, cy - 0.06, z_roof_top - 0.01, 4, 6),
    ]:
        bm_add_chamfer_box(bm_flag, Vector((fx, fy, fz)), (0.38, 0.30, 0.058), rot_deg(rx_d, ry_d, rng.uniform(-12, 12)), bevel=0.016)

    # Low squat stone chimney emerging cleanly from the rear-left turf slope
    add_stone_chimney(bm_stone, bm_stone_lt, bm_iron, cx=cx - 0.46, cy=cy + 0.42, z_bot=z_eave, z_mid_step=2.12, z_top=2.72, wx=0.40, wy=0.42, rng=rng)

    # 4. Warm Arched Low Buron Door + Glowing Cottage Window on -Y Front!
    door_x = cx - 0.28
    door_y = cy - hy
    bm_add_chamfer_box(bm_flag, Vector((door_x, door_y - 0.18, z_plinth + 0.04)), (0.86, 0.36, 0.08), bevel=0.016)
    add_plank_door(bm_oak, bm_oak, bm_iron, Vector((door_x, door_y, z_plinth + 0.04)), Vector((0, -1, 0)), width=0.66, height=1.06, arched=True, bm_arch_stone=bm_stone_lt)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_pine,
        center=Vector((cx + 0.42, door_y, 0.86)),
        normal=Vector((0, -1, 0)),
        width=0.40, height=0.42, has_shutters=True, shutter_open_deg=16.0,
    )
    # Back window for visual warmth from rear 3/4 view
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_pine,
        center=Vector((cx + 0.22, cy + hy, 0.88)),
        normal=Vector((0, 1, 0)),
        width=0.40, height=0.40, has_shutters=True, shutter_open_deg=15.0,
    )

    # 5. Signature Exterior Wooden Cheese-Aging Shelves lined with Pale Cream Cheese Wheels (+X side)!
    sh_x = cx + hx + 0.26
    sh_y = cy - 0.04
    sh_len = 1.08
    sh_dep = 0.36
    # 4 corner pine posts + 3 horizontal plank shelves + small protective lean-to flagstone awning!
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_oak, Vector((sh_x + sx * (sh_dep * 0.44), sh_y + sy * (sh_len * 0.46), z_plinth + 0.56)), (0.056, 0.056, 1.12), bevel=0.007)
    shelf_zs = [z_plinth + 0.28, z_plinth + 0.60, z_plinth + 0.92]
    for si, sz in enumerate(shelf_zs):
        bm_add_chamfer_box(bm_pine, Vector((sh_x, sh_y, sz)), (sh_dep, sh_len, 0.042), bevel=0.006)
        # 4 pale cream/butter tomme cheese wheels resting cleanly on every shelf!
        for wi in range(4):
            wy = sh_y - sh_len * 0.37 + (sh_len * 0.74) * (wi / 3.0)
            wx = sh_x + rng.uniform(-0.03, 0.04)
            wr = rng.uniform(0.095, 0.115)
            wh = rng.uniform(0.088, 0.112)
            # Outer rind & pale cream top wheel
            bm_add_cyl_between(bm_cheese_r if (si + wi) % 2 == 0 else bm_cheese, Vector((wx, wy, sz + 0.022)), Vector((wx, wy, sz + 0.022 + wh)), wr, wr * 0.98, segs=12)
            bm_add_cyl_between(bm_cheese, Vector((wx, wy, sz + 0.020 + wh)), Vector((wx, wy, sz + 0.028 + wh)), wr * 0.88, wr * 0.88, segs=12)
            # Occasional stacked double-wheel!
            if (si == 0 and wi == 1) or (si == 1 and wi == 2):
                bm_add_cyl_between(bm_cheese, Vector((wx, wy, sz + 0.024 + wh)), Vector((wx, wy, sz + 0.024 + wh + 0.085)), wr * 0.86, wr * 0.84, segs=12)
    # Protective sloped wooden awning over the cheese-aging rack
    aw_rmat = Matrix.Rotation(math.radians(20.0), 3, "Y")
    bm_add_chamfer_box(bm_oak, Vector((sh_x + 0.02, sh_y, z_plinth + 1.18)), (sh_dep + 0.28, sh_len + 0.18, 0.048), aw_rmat, bevel=0.008)
    for fi in range(4):
        fy = sh_y - sh_len * 0.38 + (sh_len * 0.76) * (fi / 3.0)
        bm_add_chamfer_box(bm_flag, Vector((sh_x + 0.03, fy, z_plinth + 1.22)), (sh_dep + 0.24, 0.25, 0.032), aw_rmat, bevel=0.006)

    # 6. Copper Milk Cauldron suspended over an Outdoor Stone Hearth (Front-Left: -X, -Y)!
    hc_x, hc_y = cx - hx - 0.04, cy - hy - 0.14
    hc_z = z_plinth
    # Ring of 8 fire-stones forming the outdoor hearth pit
    for ki in range(8):
        a = 2.0 * math.pi * ki / 8.0
        sx = hc_x + math.cos(a) * 0.29
        sy = hc_y + math.sin(a) * 0.29
        bm_add_chamfer_box(bm_stone if ki % 2 == 0 else bm_stone_lt, Vector((sx, sy, hc_z + 0.095)), (0.17, 0.14, 0.19), rot_deg(0, 0, math.degrees(a)), bevel=0.022)
    # Glowing hearth embers + crossed firewood sticks inside the stone ring
    bm_add_cyl_between(bm_ember, Vector((hc_x, hc_y, hc_z + 0.02)), Vector((hc_x, hc_y, hc_z + 0.10)), 0.21, 0.13, segs=8)
    bm_add_cyl_between(bm_oak, Vector((hc_x - 0.22, hc_y - 0.14, hc_z + 0.08)), Vector((hc_x + 0.20, hc_y + 0.16, hc_z + 0.12)), 0.032, 0.028, segs=6)
    bm_add_cyl_between(bm_oak, Vector((hc_x - 0.18, hc_y + 0.16, hc_z + 0.08)), Vector((hc_x + 0.22, hc_y - 0.12, hc_z + 0.12)), 0.030, 0.028, segs=6)
    # Sturdy timber tripod over the stone hearth supporting the hanging copper cauldron
    apex = Vector((hc_x, hc_y, hc_z + 0.96))
    for k in range(3):
        a = math.radians(25 + k * 120)
        foot = Vector((hc_x + math.cos(a) * 0.44, hc_y + math.sin(a) * 0.44, hc_z))
        bm_add_cyl_between(bm_oak, foot, apex + Vector((math.cos(a) * 0.03, math.sin(a) * 0.03, 0.06)), 0.032, 0.026, segs=7)
    # Iron chain + hammered Copper Milk Cauldron filled with pale creamy milk!
    bm_add_cyl_between(bm_iron, apex, Vector((hc_x, hc_y, hc_z + 0.56)), 0.014, 0.014, segs=6)
    # Bulged copper cauldron profile via lofted rings
    caul_z = [0.22, 0.29, 0.42, 0.52, 0.56]
    caul_r = [0.14, 0.23, 0.255, 0.235, 0.260]
    segs = 14
    v_crings = []
    for rz, rr in zip(caul_z, caul_r):
        v_crings.append([bm_copper.verts.new(Vector((hc_x + math.cos(2.0 * math.pi * k / segs) * rr, hc_y + math.sin(2.0 * math.pi * k / segs) * rr, hc_z + rz))) for k in range(segs)])
    for ri in range(len(v_crings) - 1):
        ra, rb = v_crings[ri], v_crings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_copper.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_copper.faces.new(list(reversed(v_crings[0])))
    bm_copper.faces.new(v_crings[-1])
    # Creamy warm milk surface inside top of copper cauldron!
    bm_add_cyl_between(bm_milk, Vector((hc_x, hc_y, hc_z + 0.54)), Vector((hc_x, hc_y, hc_z + 0.568)), 0.222, 0.222, segs=12)
    # Arched iron bail handle + wooden curd-stirring paddle
    bm_add_cyl_between(bm_iron, Vector((hc_x - 0.24, hc_y, hc_z + 0.54)), Vector((hc_x, hc_y, hc_z + 0.72)), 0.012, 0.012, segs=6)
    bm_add_cyl_between(bm_iron, Vector((hc_x + 0.24, hc_y, hc_z + 0.54)), Vector((hc_x, hc_y, hc_z + 0.72)), 0.012, 0.012, segs=6)
    bm_add_cyl_between(bm_pine, Vector((hc_x + 0.08, hc_y - 0.06, hc_z + 0.48)), Vector((hc_x + 0.24, hc_y - 0.24, hc_z + 0.86)), 0.016, 0.014, segs=6)

    # 7. Small Rustic Wooden Bench + Wooden Milk Pail at Front-Right (-Y)!
    bn_x, bn_y = cx + 0.56, door_y - 0.34
    bm_add_chamfer_box(bm_pine, Vector((bn_x, bn_y, z_plinth + 0.26)), (0.76, 0.26, 0.055), rot_deg(0, 0, -6), bevel=0.008)
    for sx in (-0.28, 0.28):
        bm_add_chamfer_box(bm_oak, Vector((bn_x + sx, bn_y, z_plinth + 0.13)), (0.065, 0.22, 0.26), rot_deg(0, 0, -6), bevel=0.008)
    bm_add_chamfer_box(bm_oak, Vector((bn_x, bn_y, z_plinth + 0.11)), (0.58, 0.045, 0.055), rot_deg(0, 0, -6), bevel=0.005)
    # Small wooden milk pail beside bench
    add_wooden_barrel(bm_pine, bm_iron, bm_milk, Vector((bn_x + 0.52, bn_y + 0.06, z_plinth)), radius=0.13, height=0.26, seed=304)

    objs = [
        make_bmesh_obj("Buron_Plinth", bm_plinth, mat_plinth, smooth=False),
        make_bmesh_obj("Buron_Stone", bm_stone, mat_stone, smooth=False),
        make_bmesh_obj("Buron_StoneLt", bm_stone_lt, mat_stone_lt, smooth=False),
        make_bmesh_obj("Buron_Flagstone", bm_flag, mat_flag, smooth=False),
        make_bmesh_obj("Buron_TurfA", bm_turf_a, mat_turf_a, smooth=True),
        make_bmesh_obj("Buron_TurfB", bm_turf_b, mat_turf_b, smooth=True),
        make_bmesh_obj("Buron_Pine", bm_pine, mat_pine, smooth=False),
        make_bmesh_obj("Buron_Oak", bm_oak, mat_oak, smooth=False),
        make_bmesh_obj("Buron_Cheese", bm_cheese, mat_cheese, smooth=True),
        make_bmesh_obj("Buron_CheeseRind", bm_cheese_r, mat_cheese_r, smooth=True),
        make_bmesh_obj("Buron_Copper", bm_copper, mat_copper, smooth=True),
        make_bmesh_obj("Buron_Milk", bm_milk, mat_milk, smooth=True),
        make_bmesh_obj("Buron_Iron", bm_iron, mat_iron, smooth=False),
        make_bmesh_obj("Buron_Glow", bm_glow, mat_glow, smooth=False),
        make_bmesh_obj("Buron_Ember", bm_ember, mat_ember, smooth=False),
        make_bmesh_obj("Buron_Flower", bm_flower, mat_flower, smooth=True),
    ]
    export_and_verify_terrain("bldg_cheesemaker_bothy", objs, mobile_target_tris=6500)


# ===========================================================================
# 5. BLDG_FORESTER_CABIN — Deep-Woods Dark-Pine Log Lodge
# ===========================================================================

def build_bldg_forester_cabin():
    clear_scene()
    rng = random.Random(305)

    mat_plinth = make_pbr_mat("For_Plinth", "#4e473d", roughness=0.90, mobile_mat_type=0)
    mat_river_a = make_pbr_mat("For_RiverStoneA", "#6c7074", roughness=0.84, mobile_mat_type=0)
    mat_river_b = make_pbr_mat("For_RiverStoneB", "#827f78", roughness=0.82, mobile_mat_type=0)
    mat_log = make_pbr_mat("For_DarkPine", "#3e2b1d", roughness=0.84, mobile_mat_type=0)
    mat_log_b = make_pbr_mat("For_MidPine", "#4d3624", roughness=0.82, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("For_LogEnd", "#ba9666", roughness=0.84, mobile_mat_type=0)
    mat_chink = make_pbr_mat("For_Chinking", "#786954", roughness=0.90, mobile_mat_type=0)
    mat_cedar_a = make_pbr_mat("For_CedarA", "#70442c", roughness=0.80, mobile_mat_type=0)
    mat_cedar_b = make_pbr_mat("For_CedarB", "#5a3521", roughness=0.82, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("For_Ridge", "#482b1b", roughness=0.82, mobile_mat_type=0)
    mat_deck = make_pbr_mat("For_Deck", "#664930", roughness=0.82, mobile_mat_type=0)
    mat_antler = make_pbr_mat("For_Antler", "#e0d6bf", roughness=0.72, mobile_mat_type=0)
    mat_pelt = make_pbr_mat("For_Pelt", "#8f542d", roughness=0.86, mobile_mat_type=0)
    mat_pelt_lt = make_pbr_mat("For_PeltEdge", "#b58556", roughness=0.88, mobile_mat_type=0)
    mat_iron = make_pbr_mat("For_Iron", "#282a2f", metallic=0.78, roughness=0.40, mobile_mat_type=1)
    mat_glow = make_pbr_mat("For_WindowGlow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.5, mobile_mat_type=3)
    mat_moss = make_pbr_mat("For_Moss", "#3f562e", roughness=0.90, mobile_mat_type=0)
    mat_soot = make_pbr_mat("For_Soot", "#1b1b1d", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_river_a = bmesh.new()
    bm_river_b = bmesh.new()
    bm_log = bmesh.new()
    bm_log_b = bmesh.new()
    bm_log_end = bmesh.new()
    bm_chink = bmesh.new()
    bm_cedar_a = bmesh.new()
    bm_cedar_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_deck = bmesh.new()
    bm_antler = bmesh.new()
    bm_pelt = bmesh.new()
    bm_pelt_lt = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    cx, cy = 0.04, 0.24
    hx, hy = 1.08, 0.86  # Log core 2.16 x 1.72 (+ overhanging log corners + front porch + chimney + pelt frame -> ~3.45 x 2.75!)
    z_plinth = 0.22
    z_eave = 1.84
    z_peak = 3.24

    # 1. Deep-woods earthy river-cobble plinth + mossy forest floor accents
    bm_add_chamfer_box(bm_plinth, Vector((cx - 0.04, cy - 0.22, z_plinth * 0.5)), (hx * 2.0 + 1.12, hy * 2.0 + 0.96, z_plinth), bevel=0.044)
    for mx, my in [(-1.35, -0.78), (1.38, -0.68), (-1.42, 0.85), (1.32, 0.98), (0.05, 1.24)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, z_plinth + 0.03)), (rng.uniform(0.28, 0.44), rng.uniform(0.20, 0.34), 0.075), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.032)

    # 2. Inner dark chinking core + True Stacked Notched Horizontal Dark-Pine Log Walls!
    # Keep inner core recessed slightly inside log centerlines so logs protrude round & crisp with zero gaps!
    bm_add_gable_prism(bm_chink, cx - hx + 0.04, cx + hx - 0.04, cy - hy + 0.04, cy + hy - 0.04, z_plinth, z_eave, z_peak, ridge_axis="X")

    n_courses = 9
    log_step = (z_eave - z_plinth) / float(n_courses)
    log_r = log_step * 0.56
    tail = 0.24  # Iconic overhanging notched log corners!

    for ci in range(n_courses):
        target_log = bm_log if ci % 2 == 0 else bm_log_b
        # Front (-Y) and Back (+Y) horizontal logs along X
        zx = z_plinth + (ci + 0.5) * log_step
        for sy in (-1.0, 1.0):
            p0 = Vector((cx - hx - tail, cy + sy * hy, zx))
            p1 = Vector((cx + hx + tail, cy + sy * hy, zx))
            bm_add_cyl_between(target_log, p0, p1, log_r, log_r, segs=8)
            bm_add_cyl_between(bm_log_end, p0 - Vector((0.008, 0, 0)), p0 + Vector((0.004, 0, 0)), log_r * 0.82, log_r * 0.82, segs=8)
            bm_add_cyl_between(bm_log_end, p1 - Vector((0.004, 0, 0)), p1 + Vector((0.008, 0, 0)), log_r * 0.82, log_r * 0.82, segs=8)

        # Left (-X) and Right (+X) horizontal logs along Y (offset half a log height for authentic saddle-notch interlocking!)
        zy = zx + log_step * 0.48
        if zy < z_eave + 0.04:
            for sx in (-1.0, 1.0):
                p0 = Vector((cx + sx * hx, cy - hy - tail, zy))
                p1 = Vector((cx + sx * hx, cy + hy + tail, zy))
                bm_add_cyl_between(bm_log_b if ci % 2 == 0 else bm_log, p0, p1, log_r, log_r, segs=8)
                bm_add_cyl_between(bm_log_end, p0 - Vector((0, 0.008, 0)), p0 + Vector((0, 0.004, 0)), log_r * 0.82, log_r * 0.82, segs=8)
                bm_add_cyl_between(bm_log_end, p1 - Vector((0, 0.004, 0)), p1 + Vector((0, 0.008, 0)), log_r * 0.82, log_r * 0.82, segs=8)

    # Stacked horizontal logs tapering cleanly up inside the Left (-X) and Right (+X) gable triangles!
    n_glogs = 7
    for gi in range(n_glogs):
        frac = (gi + 0.5) / float(n_glogs)
        gz = z_eave + frac * (z_peak - z_eave - 0.10)
        g_hy = hy * (1.0 - frac * 0.92)
        if g_hy < 0.14:
            continue
        for sx in (-1.0, 1.0):
            p0 = Vector((cx + sx * hx, cy - g_hy, gz))
            p1 = Vector((cx + sx * hx, cy + g_hy, gz))
            bm_add_cyl_between(bm_log if gi % 2 == 0 else bm_log_b, p0, p1, log_r * 0.88, log_r * 0.88, segs=7)

    # 3. Steep Cedar-Shingle Gable Roof (ridge along X) + Protruding Ridge & Purlin Log Ends!
    add_pitched_shingled_roof(
        bm_cedar_a,
        bm_cedar_b,
        bm_ridge,
        bm_log,
        cx=cx,
        cy=cy,
        half_len_x=hx + 0.08,
        half_span_y=hy + 0.04,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.28,
        overhang_y=0.24,
        courses=9,
        shingles_per_row=12,
        shingle_thick=0.028,
        seed=305,
    )
    # Protruding peeled-pine purlin log ends tucked cleanly UNDER the cedar roof sheathing!
    for pf in (0.0, 0.48):
        pz = z_peak - 0.18 - (z_peak - z_eave) * pf
        py_off = (hy + 0.04) * pf
        for sy in ([-1.0, 1.0] if pf > 0.01 else [0.0]):
            bm_add_cyl_between(bm_log, Vector((cx - hx - 0.42, cy + sy * py_off, pz)), Vector((cx + hx + 0.42, cy + sy * py_off, pz)), 0.060, 0.060, segs=8)

    # 4. Covered Front Timber Porch Deck + Gabled Porch Hood + Mounted Stag Antlers above the Doorway (-Y)!
    pr_x = cx - 0.06
    pr_y0 = cy - hy - 0.02
    pr_y1 = cy - hy - 0.68
    pr_hw = 0.82
    # Raised plank porch deck & front timber step
    bm_add_chamfer_box(bm_deck, Vector((pr_x, 0.5 * (pr_y0 + pr_y1), z_plinth + 0.09)), (pr_hw * 2.0 + 0.14, (pr_y0 - pr_y1) + 0.10, 0.14), bevel=0.014)
    for pi in range(5):
        py_p = pr_y1 + 0.06 + (pr_y0 - pr_y1 - 0.08) * (pi / 4.0)
        bm_add_chamfer_box(bm_deck, Vector((pr_x, py_p, z_plinth + 0.17)), (pr_hw * 2.0 + 0.10, 0.11, 0.032), bevel=0.005)
    bm_add_chamfer_box(bm_deck, Vector((pr_x, pr_y1 - 0.14, z_plinth + 0.055)), (0.94, 0.24, 0.11), bevel=0.012)
    # Two stout peeled-pine porch columns + rail stubs
    for sx in (-1.0, 1.0):
        px = pr_x + sx * (pr_hw - 0.06)
        bm_add_cyl_between(bm_log, Vector((px, pr_y1 + 0.06, z_plinth + 0.16)), Vector((px, pr_y1 + 0.06, 1.66)), 0.068, 0.064, segs=8)
        bm_add_beam_between(bm_log, Vector((px, pr_y1 + 0.06, 1.34)), Vector((px - sx * 0.24, pr_y1 + 0.06, 1.64)), 0.052, 0.056)
    # Front porch gable lintel beam + triangular cedar porch roof (ridge along Y!)
    bm_add_chamfer_box(bm_log, Vector((pr_x, pr_y1 + 0.06, 1.68)), (pr_hw * 2.0 + 0.12, 0.12, 0.12), bevel=0.012)
    bm_add_gable_tri(bm_log_b, pr_x - pr_hw, pr_x + pr_hw, pr_y1 + 0.02, pr_y0 + 0.26, 1.66, 2.26, ridge_axis="Y")
    add_pitched_roof_y(
        bm_cedar_a,
        bm_cedar_b,
        bm_ridge,
        bm_log,
        cx=pr_x,
        cy=0.5 * (pr_y1 + pr_y0 + 0.22),
        half_span_x=pr_hw,
        half_len_y=0.5 * (pr_y0 + 0.22 - pr_y1),
        z_eave=1.66,
        z_peak=2.26,
        overhang_x=0.14,
        overhang_y=0.16,
        courses=4,
        shingles_per_row=6,
        shingle_thick=0.026,
        seed=3051,
    )

    # SIGNATURE MOUNTED STAG ANTLERS on a wooden trophy shield right above the porch doorway!
    ant_c = Vector((pr_x, pr_y1 - 0.07, 1.92))
    bm_add_chamfer_box(bm_deck, ant_c, (0.28, 0.055, 0.30), bevel=0.018)
    # Small bone skull plate
    bm_add_chamfer_box(bm_antler, ant_c + Vector((0, -0.045, -0.02)), (0.12, 0.075, 0.14), bevel=0.024)
    # Sweeping multi-tined symmetric stag antler beams (left & right) via loft_tube!
    for sx in (-1.0, 1.0):
        # Main sweeping antler beam curving outward, forward, and upward!
        main_pts = [
            ant_c + Vector((sx * 0.04, -0.06, 0.02)),
            ant_c + Vector((sx * 0.18, -0.11, 0.08)),
            ant_c + Vector((sx * 0.34, -0.12, 0.18)),
            ant_c + Vector((sx * 0.44, -0.08, 0.32)),
            ant_c + Vector((sx * 0.42, -0.04, 0.46)),
        ]
        main_r = [0.026, 0.023, 0.020, 0.015, 0.008]
        loft_tube(bm_antler, main_pts, main_r, segs=7, cap_start=True, cap_end=True)
        # Brow tine (pointing forward-up)
        loft_tube(
            bm_antler,
            [main_pts[1], main_pts[1] + Vector((sx * 0.04, -0.10, 0.07)), main_pts[1] + Vector((sx * 0.02, -0.15, 0.16))],
            [0.017, 0.013, 0.006],
            segs=6,
        )
        # Trez tine (branching upward-inward)
        loft_tube(
            bm_antler,
            [main_pts[2], main_pts[2] + Vector((sx * 0.03, -0.07, 0.11)), main_pts[2] + Vector((-sx * 0.02, -0.09, 0.21))],
            [0.016, 0.012, 0.006],
            segs=6,
        )
        # Crown fork tine
        loft_tube(
            bm_antler,
            [main_pts[3], main_pts[3] + Vector((sx * 0.08, -0.05, 0.09)), main_pts[3] + Vector((sx * 0.11, -0.06, 0.17))],
            [0.014, 0.010, 0.005],
            segs=6,
        )

    # Heavy plank door on front log wall (shifted slightly past log radius so zero Z-fighting!)
    add_plank_door(bm_log, bm_deck, bm_iron, Vector((pr_x - 0.18, cy - hy - 0.08, z_plinth + 0.16)), Vector((0, -1, 0)), width=0.68, height=1.18)

    # Warm Amber Glowing Windows on Front-Right, Back, and Right Gable!
    add_medieval_window(
        bm_log, bm_glow, bm_iron, bm_deck,
        center=Vector((cx + 0.56, cy - hy - 0.08, 0.96)),
        normal=Vector((0, -1, 0)),
        width=0.40, height=0.44, has_shutters=True, shutter_open_deg=14.0,
    )
    add_medieval_window(
        bm_log, bm_glow, bm_iron, bm_deck,
        center=Vector((cx - 0.36, cy + hy + 0.08, 1.02)),
        normal=Vector((0, 1, 0)),
        width=0.46, height=0.46, has_shutters=True, shutter_open_deg=15.0,
    )
    add_medieval_window(
        bm_log, bm_glow, bm_iron, bm_deck,
        center=Vector((cx - hx - 0.08, cy + 0.04, 2.38)),
        normal=Vector((-1, 0, 0)),
        width=0.38, height=0.42, has_shutters=False,
    )

    # 5. Chunky Tumbled River-Stone Chimney on the Right (+X) wall!
    ch_x, ch_y = cx + hx + 0.28, cy + 0.06
    add_stone_chimney(bm_river_a, bm_river_b, bm_soot, cx=ch_x, cy=ch_y, z_bot=0.0, z_mid_step=1.68, z_top=3.54, wx=0.50, wy=0.62, rng=rng)
    # Extra rounded tumbled river cobbles protruding around the chimney breast for rich river-stone character!
    for ci in range(22):
        cz = rng.uniform(0.28, 3.28)
        is_lo = cz < 1.65
        rx_h = 0.31 if is_lo else 0.23
        ry_h = 0.37 if is_lo else 0.28
        side = ci % 3
        if side == 0:
            cp = Vector((ch_x + rx_h, ch_y + rng.uniform(-ry_h * 0.78, ry_h * 0.78), cz))
        elif side == 1:
            cp = Vector((ch_x + rng.uniform(-rx_h * 0.75, rx_h * 0.75), ch_y - ry_h, cz))
        else:
            cp = Vector((ch_x + rng.uniform(-rx_h * 0.75, rx_h * 0.75), ch_y + ry_h, cz))
        bm_add_chamfer_box(
            bm_river_b if ci % 2 == 0 else bm_river_a,
            cp,
            (rng.uniform(0.14, 0.24), rng.uniform(0.14, 0.24), rng.uniform(0.10, 0.16)),
            rot_deg(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(-15, 15)),
            bevel=0.045,
        )

    # 6. Wooden Pelt-Drying Frame beside the House on the Left (-X) Side!
    pf_x, pf_y = cx - hx - 0.36, cy - 0.12
    pf_rot = Matrix.Rotation(math.radians(14.0), 3, "Z")
    # Upright rectangular sapling rack slightly leaned back on two rear struts
    f_w, f_h = 0.74, 1.04
    base_c = Vector((pf_x, pf_y, z_plinth))
    for sx in (-1.0, 1.0):
        p0 = base_c + pf_rot @ Vector((sx * f_w * 0.5, 0.0, 0.0))
        p1 = base_c + pf_rot @ Vector((sx * f_w * 0.5, 0.12, f_h))
        bm_add_cyl_between(bm_log_b, p0, p1, 0.032, 0.028, segs=7)
        # Rear angled support leg
        p_rear = base_c + pf_rot @ Vector((sx * f_w * 0.46, 0.42, 0.0))
        bm_add_cyl_between(bm_log_b, p_rear, p1 - Vector((0, 0, 0.14)), 0.026, 0.024, segs=6)
    # Top & bottom crossbars
    for bz, by_o in [(0.16, 0.02), (f_h - 0.08, 0.11)]:
        pa = base_c + pf_rot @ Vector((-f_w * 0.58, by_o, bz))
        pb = base_c + pf_rot @ Vector((f_w * 0.58, by_o, bz))
        bm_add_cyl_between(bm_log_b, pa, pb, 0.028, 0.028, segs=7)
    # Stretched sculpted animal hide pelt suspended taut inside the drying frame!
    p_mid = base_c + pf_rot @ Vector((0.0, 0.06, f_h * 0.54))
    p_rmat = pf_rot @ Matrix.Rotation(math.radians(-6.5), 3, "X")
    # Main pelt torso + 4 stretched corner leg flaps + pale hide backing rim
    bm_add_chamfer_box(bm_pelt, p_mid, (0.44, 0.036, 0.58), p_rmat, bevel=0.014)
    bm_add_chamfer_box(bm_pelt_lt, p_mid + p_rmat @ Vector((0, 0.012, 0)), (0.48, 0.020, 0.62), p_rmat, bevel=0.008)
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            # Corner stretched hide legs + taut lacing cords tying to frame corners!
            leg_c = p_mid + p_rmat @ Vector((sx * 0.24, 0.0, sz * 0.28))
            bm_add_chamfer_box(bm_pelt, leg_c, (0.14, 0.032, 0.12), p_rmat @ Matrix.Rotation(math.radians(sx * sz * 32), 3, "Y"), bevel=0.010)
            frame_pt = p_mid + p_rmat @ Vector((sx * (f_w * 0.48), 0.0, sz * (f_h * 0.40)))
            bm_add_cyl_between(bm_pelt_lt, leg_c, frame_pt, 0.009, 0.009, segs=5)

    objs = [
        make_bmesh_obj("For_Plinth", bm_plinth, mat_plinth, smooth=False),
        make_bmesh_obj("For_RiverA", bm_river_a, mat_river_a, smooth=True),
        make_bmesh_obj("For_RiverB", bm_river_b, mat_river_b, smooth=True),
        make_bmesh_obj("For_Log", bm_log, mat_log, smooth=True),
        make_bmesh_obj("For_LogB", bm_log_b, mat_log_b, smooth=True),
        make_bmesh_obj("For_LogEnd", bm_log_end, mat_log_end, smooth=False),
        make_bmesh_obj("For_Chink", bm_chink, mat_chink, smooth=False),
        make_bmesh_obj("For_CedarA", bm_cedar_a, mat_cedar_a, smooth=False),
        make_bmesh_obj("For_CedarB", bm_cedar_b, mat_cedar_b, smooth=False),
        make_bmesh_obj("For_Ridge", bm_ridge, mat_ridge, smooth=False),
        make_bmesh_obj("For_Deck", bm_deck, mat_deck, smooth=False),
        make_bmesh_obj("For_Antler", bm_antler, mat_antler, smooth=True),
        make_bmesh_obj("For_Pelt", bm_pelt, mat_pelt, smooth=True),
        make_bmesh_obj("For_PeltEdge", bm_pelt_lt, mat_pelt_lt, smooth=True),
        make_bmesh_obj("For_Iron", bm_iron, mat_iron, smooth=False),
        make_bmesh_obj("For_Glow", bm_glow, mat_glow, smooth=False),
        make_bmesh_obj("For_Moss", bm_moss, mat_moss, smooth=True),
        make_bmesh_obj("For_Soot", bm_soot, mat_soot, smooth=False),
    ]
    export_and_verify_terrain("bldg_forester_cabin", objs, mobile_target_tris=6500)


# ===========================================================================
# 6. BLDG_FERRYMAN_TOLLHOUSE — Stilted Riverside Stone-and-Timber Boathouse
# ===========================================================================

def build_bldg_ferryman_tollhouse():
    clear_scene()
    rng = random.Random(306)

    mat_water = make_pbr_mat("Ferry_Water", "#2a4954", roughness=0.34, mobile_mat_type=0)
    mat_riverbed = make_pbr_mat("Ferry_BankStone", "#5d645f", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Ferry_Stone", "#717771", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Ferry_Quoin", "#898e86", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Ferry_Plaster", "#ccc09f", roughness=0.84, mobile_mat_type=0)
    mat_piling = make_pbr_mat("Ferry_Piling", "#3d3024", roughness=0.86, mobile_mat_type=0)
    mat_plank = make_pbr_mat("Ferry_DeckPlank", "#624d38", roughness=0.82, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Ferry_Oak", "#4a3828", roughness=0.80, mobile_mat_type=0)
    mat_oar = make_pbr_mat("Ferry_OarWood", "#916b42", roughness=0.76, mobile_mat_type=0)
    mat_teal_a = make_pbr_mat("Ferry_TealSlateA", "#355861", roughness=0.78, mobile_mat_type=0)
    mat_teal_b = make_pbr_mat("Ferry_TealSlateB", "#29464f", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Ferry_Ridge", "#476972", roughness=0.80, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Ferry_Moss", "#4d6b38", roughness=0.88, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Ferry_HempRope", "#ba9e6a", roughness=0.86, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Ferry_Iron", "#272a2f", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Ferry_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.6, mobile_mat_type=3)
    mat_soot = make_pbr_mat("Ferry_Soot", "#1c1d1f", roughness=0.92, mobile_mat_type=0)

    bm_water = bmesh.new()
    bm_riverbed = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_piling = bmesh.new()
    bm_plank = bmesh.new()
    bm_oak = bmesh.new()
    bm_oar = bmesh.new()
    bm_teal_a = bmesh.new()
    bm_teal_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_moss = bmesh.new()
    bm_rope = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()

    cx, cy = 0.22, 0.28
    hx, hy = 1.08, 0.84
    z_water = 0.14
    z_deck = 0.68
    z_stone_top = 1.48
    z_eave = 2.24
    z_peak = 3.30

    # 1. Grounded Riverbank & Shallow Water Plinth (Z = 0.0 .. z_water)
    bm_add_chamfer_box(bm_riverbed, Vector((0.0, -0.06, 0.06)), (3.34, 2.86, 0.12), bevel=0.030)
    # Recessed water surface across the front-left river half under the stilted dock!
    bm_add_chamfer_box(bm_water, Vector((-0.18, -0.44, z_water - 0.02)), (2.94, 2.02, 0.06), bevel=0.010)
    # Sturdy mossy stone riverbank quay wall supporting the rear-right of the boathouse (Z = 0.0 .. z_deck)
    bm_add_chamfer_box(bm_stone, Vector((cx + 0.04, cy + 0.14, z_deck * 0.5)), (hx * 2.0 + 0.24, hy * 2.0 + 0.18, z_deck), bevel=0.032)
    add_corner_quoins(bm_quoin, cx + 0.04, cy + 0.14, hx + 0.12, hy + 0.09, 0.04, z_deck - 0.02, courses=3, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + 0.04, cy + hy + 0.23, 0.36)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.9, 0.10, z_deck - 0.08, count=10, depth=0.030, rng=rng)
    # Mossy waterline clumps along the stone pier
    for mx, my in [(cx - 0.95, cy - 0.78), (cx + 0.15, cy - 0.78), (cx + 1.15, cy - 0.65), (cx + 1.20, cy + 0.55)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, z_water + 0.06)), (rng.uniform(0.24, 0.38), rng.uniform(0.18, 0.26), 0.14), bevel=0.036)

    # 2. Projecting Stilted Wooden Plank Dock Deck on Pilings (Front -Y and Left -X)!
    # L-shaped dock wrapping Front (-Y down to y=-1.36) and Left (-X out to x=-1.50)!
    dock_x_min, dock_x_max = -1.50, cx + hx + 0.18
    dock_y_min, dock_y_max = -1.36, cy + hy + 0.12

    # Heavy tarred timber pilings driven cleanly to Z = 0.0 with diagonal X-bracing underneath!
    piling_coords = [
        (-1.38, -1.24), (-0.52, -1.24), (0.38, -1.24), (1.28, -1.24),
        (-1.38, -0.42), (-1.38, 0.42), (-1.38, 1.06),
        (-0.52, -0.58), (0.38, -0.58), (1.28, -0.58),
    ]
    for px, py in piling_coords:
        # Front-left mooring pilings rise slightly above the deck as mooring bollards!
        is_bollard = (py < -1.15 and px < 0.5) or (px < -1.30 and py < 0.0)
        top_z = z_deck + (0.34 if is_bollard else -0.02)
        bm_add_cyl_between(bm_piling, Vector((px, py, 0.0)), Vector((px, py, top_z)), 0.095, 0.085, segs=8)
        if is_bollard:
            # Iron cap band & rope wrap around bollard top!
            bm_add_cyl_between(bm_iron, Vector((px, py, top_z - 0.04)), Vector((px, py, top_z + 0.01)), 0.092, 0.092, segs=8)
            bm_add_cyl_between(bm_rope, Vector((px, py, z_deck + 0.12)), Vector((px, py, z_deck + 0.21)), 0.105, 0.105, segs=9)

    # Under-deck heavy stringer beams & diagonal water-braces
    for sy_b in (-1.24, -0.58):
        bm_add_chamfer_box(bm_piling, Vector((-0.05, sy_b, z_deck - 0.09)), (dock_x_max - dock_x_min - 0.14, 0.11, 0.12), bevel=0.010)
    for sx_b in (-1.38, -0.52, 0.38, 1.28):
        bm_add_chamfer_box(bm_piling, Vector((sx_b, -0.88, z_deck - 0.09)), (0.11, 0.84, 0.12), bevel=0.010)
    bm_add_chamfer_box(bm_piling, Vector((-1.38, -0.08, z_deck - 0.09)), (0.11, 2.38, 0.12), bevel=0.010)
    # Cross-bracing struts visible above waterline
    bm_add_beam_between(bm_piling, Vector((-1.38, -1.24, z_water + 0.06)), Vector((-0.52, -1.24, z_deck - 0.12)), 0.058, 0.062)
    bm_add_beam_between(bm_piling, Vector((-0.52, -1.24, z_water + 0.06)), Vector((0.38, -1.24, z_deck - 0.12)), 0.058, 0.062)
    bm_add_beam_between(bm_piling, Vector((0.38, -1.24, z_water + 0.06)), Vector((1.28, -1.24, z_deck - 0.12)), 0.058, 0.062)
    bm_add_beam_between(bm_piling, Vector((-1.38, -1.24, z_water + 0.06)), Vector((-1.38, -0.42, z_deck - 0.12)), 0.058, 0.062)
    bm_add_beam_between(bm_piling, Vector((-1.38, -0.42, z_water + 0.06)), Vector((-1.38, 0.42, z_deck - 0.12)), 0.058, 0.062)

    # Individual weathered wooden dock planks covering the Front dock (-Y) and Left dock (-X)!
    # Front dock deck (y = -1.36 .. cy - hy + 0.04)
    n_fplanks = 17
    fw_step = (dock_x_max - dock_x_min) / float(n_fplanks)
    f_len = (cy - hy + 0.04) - dock_y_min
    f_mid_y = 0.5 * (dock_y_min + (cy - hy + 0.04))
    for i in range(n_fplanks):
        px = dock_x_min + (i + 0.5) * fw_step
        bm_add_chamfer_box(bm_plank, Vector((px, f_mid_y, z_deck + rng.uniform(-0.004, 0.005))), (fw_step * 0.90, f_len, 0.052), bevel=0.007)
    # Left side dock apron (x = -1.50 .. cx - hx + 0.04, y = cy - hy .. dock_y_max)
    n_lplanks = 11
    l_start_y = cy - hy + 0.04
    l_step = (dock_y_max - l_start_y) / float(n_lplanks)
    l_mid_x = 0.5 * (dock_x_min + (cx - hx + 0.04))
    l_span_x = (cx - hx + 0.04) - dock_x_min
    for i in range(n_lplanks):
        py = l_start_y + (i + 0.5) * l_step
        bm_add_chamfer_box(bm_plank, Vector((l_mid_x, py, z_deck + rng.uniform(-0.004, 0.005))), (l_span_x, l_step * 0.90, 0.052), bevel=0.007)
    # Side timber landing steps descending toward the river on the left dock edge (-X, +Y)
    for si in range(2):
        bm_add_chamfer_box(bm_plank, Vector((-1.54 - si * 0.14, 0.72, z_deck - 0.18 - si * 0.18)), (0.24, 0.58, 0.055), bevel=0.008)

    # 3. Boathouse Cottage Structure perched on Pier & Deck (Stone Lower + Timber/Plaster Upper)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_deck + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_deck), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_deck, z_stone_top - 0.02, courses=4, q_len=0.25, q_short=0.13, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 1.08)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.7, z_deck + 0.06, z_stone_top - 0.06, count=10, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 1.08)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.3, z_deck + 0.06, z_stone_top - 0.06, count=8, depth=0.028, rng=rng)

    # Upper jettied timber-framed plaster story + gable prism (ridge along X)
    uhx, uhy = hx + 0.06, hy + 0.06
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")
    # Half-timber framing beams + braces (+0.022 proud of plaster)
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.018)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_stone_top + 0.02)), (uhx * 2.0 + 0.14, 0.10, 0.105), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_eave - 0.085)), (uhx * 2.0 + 0.08, 0.082, 0.082), bevel=0.008)
        for sxp in (cx - uhx, cx - uhx * 0.45, cx + uhx * 0.45, cx + uhx):
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.07))), (0.082, 0.064, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((cx - uhx + 0.03, wy, z_stone_top + 0.04)), Vector((cx - uhx * 0.45, wy, z_eave - 0.11)), 0.058, 0.062)
        bm_add_beam_between(bm_oak, Vector((cx + uhx - 0.03, wy, z_stone_top + 0.04)), Vector((cx + uhx * 0.45, wy, z_eave - 0.11)), 0.058, 0.062)
    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.018)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_stone_top + 0.02)), (0.10, uhy * 2.0 + 0.14, 0.105), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave - 0.075)), (0.082, uhy * 2.0 + 0.08, 0.082), bevel=0.008)
        for syp in (cy - uhy, cy, cy + uhy):
            bm_add_chamfer_box(bm_oak, Vector((wx, syp, 0.5 * (z_stone_top + z_eave - 0.07))), (0.064, 0.082, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.05)), Vector((wx, cy, z_peak - 0.08)), 0.064, 0.072)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy * 0.88), z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.060, 0.066)

    # 4. Mossy Blue-Teal Slate Roof + Charming Front Boathouse Dormer!
    add_pitched_shingled_roof(
        bm_teal_a,
        bm_teal_b,
        bm_ridge,
        bm_oak,
        cx=cx,
        cy=cy,
        half_len_x=uhx,
        half_span_y=uhy,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.22,
        overhang_y=0.24,
        courses=8,
        shingles_per_row=11,
        shingle_thick=0.030,
        seed=306,
    )
    # Organic clustered mossy roof tufts clinging along the weathered blue-teal slates!
    slope_ang = math.atan2(z_peak - z_eave, uhy)
    for sy, mx, mf in [(-1.0, cx - 0.68, 0.80), (-1.0, cx + 0.72, 0.84), (1.0, cx - 0.48, 0.74), (1.0, cx + 0.56, 0.82)]:
        rmat_m = Matrix.Rotation(-sy * slope_ang, 3, "X")
        n_m = rmat_m @ Vector((0, 0, 1))
        d_m = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()
        s_len = math.hypot(uhy + 0.24, (z_peak - z_eave) * ((uhy + 0.24) / uhy))
        for tk in range(4):
            jx = mx + rng.uniform(-0.18, 0.18)
            jf = max(0.15, min(0.94, mf + rng.uniform(-0.08, 0.08)))
            mp = Vector((jx, cy, z_peak + 0.06)) + d_m * (jf * s_len) + n_m * 0.042
            bm_add_chamfer_box(
                bm_moss,
                mp,
                (rng.uniform(0.16, 0.28), rng.uniform(0.14, 0.22), 0.042),
                rmat_m @ Matrix.Rotation(rng.uniform(-0.45, 0.45), 3, "Z"),
                bevel=0.020,
                segs=2,
            )

    # Small projecting boathouse attic dormer facing -Y over the dock
    dm_x = cx - 0.22
    dm_hw = 0.44
    dm_y0 = cy - uhy - 0.14
    dm_y1 = cy - 0.12
    bm_add_gable_prism(bm_plaster, dm_x - dm_hw, dm_x + dm_hw, dm_y0, dm_y1, z_eave - 0.10, z_eave + 0.48, z_eave + 0.84, ridge_axis="Y")
    add_pitched_roof_y(
        bm_teal_a, bm_teal_b, bm_ridge, bm_oak,
        cx=dm_x, cy=0.5 * (dm_y0 + dm_y1), half_span_x=dm_hw, half_len_y=0.5 * (dm_y1 - dm_y0),
        z_eave=z_eave + 0.48, z_peak=z_eave + 0.84, overhang_x=0.14, overhang_y=0.16, courses=4, shingles_per_row=5, shingle_thick=0.026, seed=3061,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_teal_a,
        center=Vector((dm_x, dm_y0, z_eave + 0.22)),
        normal=Vector((0, -1, 0)),
        width=0.38, height=0.38, has_shutters=True, shutter_open_deg=14.0,
    )

    # Small stone chimney on rear-right (+X, +Y)
    add_stone_chimney(bm_stone, bm_quoin, bm_soot, cx=cx + hx + 0.14, cy=cy + 0.28, z_bot=0.0, z_mid_step=1.82, z_top=3.54, wx=0.40, wy=0.44, rng=rng)

    # 5. Front Dock Entrance Door + Glowing River-Watch Windows!
    door_x = cx - 0.32
    door_y = cy - hy
    add_plank_door(bm_oak, bm_plank, bm_iron, Vector((door_x, door_y, z_deck + 0.02)), Vector((0, -1, 0)), width=0.68, height=1.18)
    # Small timber rain awning over front door
    aw_rmat = Matrix.Rotation(math.radians(-22.0), 3, "X")
    bm_add_chamfer_box(bm_oak, Vector((door_x, door_y - 0.24, z_deck + 1.32)), (0.96, 0.48, 0.048), aw_rmat, bevel=0.008)
    for ti in range(4):
        bm_add_chamfer_box(bm_teal_a if ti % 2 == 0 else bm_teal_b, Vector((door_x - 0.34 + ti * 0.225, door_y - 0.24, z_deck + 1.355)), (0.21, 0.46, 0.026), aw_rmat, bevel=0.005)
    # Glowing lower-right window & left-dock window
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_teal_a,
        center=Vector((cx + 0.52, door_y, z_deck + 0.64)),
        normal=Vector((0, -1, 0)),
        width=0.42, height=0.44, has_shutters=True, shutter_open_deg=16.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_teal_a,
        center=Vector((cx - uhx, cy + 0.06, 1.84)),
        normal=Vector((-1, 0, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=15.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_teal_a,
        center=Vector((cx + 0.08, cy + uhy, 1.84)),
        normal=Vector((0, 1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0,
    )

    # 6. Signature Riverside Storytelling Props!
    # A. Hanging River Lantern on a tall dock-corner timber davit post (-X, -Y corner of the dock!)
    dp_x, dp_y = -1.38, -1.24
    bm_add_cyl_between(bm_piling, Vector((dp_x, dp_y, z_deck + 0.28)), Vector((dp_x, dp_y, z_deck + 1.56)), 0.072, 0.062, segs=8)
    # Cantilevered cross-arm & knee brace reaching out over the water
    p_davit_end = Vector((dp_x + 0.34, dp_y - 0.16, z_deck + 1.54))
    bm_add_beam_between(bm_oak, Vector((dp_x - 0.08, dp_y + 0.04, z_deck + 1.48)), p_davit_end, 0.064, 0.068)
    bm_add_beam_between(bm_oak, Vector((dp_x, dp_y, z_deck + 1.18)), Vector((dp_x + 0.22, dp_y - 0.10, z_deck + 1.50)), 0.050, 0.054)
    add_hanging_lantern(bm_iron, bm_glow, p_davit_end, scale=1.12)

    # B. Coiled Hemp Mooring Ropes lying cleanly on the front & side wooden dock planks!
    add_rope_coil(bm_rope, Vector((-0.78, -1.04, z_deck + 0.025)), inner_r=0.065, turns=3.2, rope_r=0.022)
    add_rope_coil(bm_rope, Vector((-1.18, -0.18, z_deck + 0.025)), inner_r=0.055, turns=2.8, rope_r=0.020)
    # Loose mooring line draping from front-left bollard into the first rope coil
    loft_tube(
        bm_rope,
        [
            Vector((-0.52, -1.24, z_deck + 0.18)),
            Vector((-0.62, -1.16, z_deck + 0.08)),
            Vector((-0.72, -1.08, z_deck + 0.04)),
        ],
        [0.020, 0.020, 0.020],
        segs=6,
    )

    # C. Pair of Wooden Oars leaning cleanly against the front-right cottage wall!
    for oi, (ox_b, ox_t, lean_y) in enumerate([(cx + 0.86, cx + 0.72, -0.32), (cx + 1.02, cx + 0.84, -0.26)]):
        p_bot = Vector((ox_b, door_y + lean_y, z_deck + 0.04))
        p_top = Vector((ox_t, door_y - 0.04, z_deck + 1.38))
        # Tapered oar shaft
        bm_add_cyl_between(bm_oar, p_bot, p_top, 0.024, 0.020, segs=7)
        # Flattened broad wooden oar paddle blade near the top (or bottom)
        oar_dir = (p_top - p_bot).normalized()
        blade_c = p_bot + oar_dir * 0.24
        ref_x = Vector((1, 0, 0))
        side_y = oar_dir.cross(ref_x).normalized()
        real_x = side_y.cross(oar_dir).normalized()
        oar_rot = Matrix(((real_x.x, side_y.x, oar_dir.x), (real_x.y, side_y.y, oar_dir.y), (real_x.z, side_y.z, oar_dir.z)))
        bm_add_chamfer_box(bm_oar, blade_c, (0.145, 0.024, 0.44), oar_rot, bevel=0.008)

    # D. River Barrel & Timber Freight Crate on the left dock apron!
    add_wooden_barrel(bm_plank, bm_iron, None, Vector((-1.16, 0.34, z_deck + 0.025)), radius=0.19, height=0.42, seed=306)
    bm_add_chamfer_box(bm_oak, Vector((-1.12, -0.58, z_deck + 0.19)), (0.34, 0.34, 0.32), rot_deg(0, 0, 12), bevel=0.014)

    objs = [
        make_bmesh_obj("Ferry_Water", bm_water, mat_water, smooth=False),
        make_bmesh_obj("Ferry_BankStone", bm_riverbed, mat_riverbed, smooth=False),
        make_bmesh_obj("Ferry_Stone", bm_stone, mat_stone, smooth=False),
        make_bmesh_obj("Ferry_Quoin", bm_quoin, mat_quoin, smooth=False),
        make_bmesh_obj("Ferry_Plaster", bm_plaster, mat_plaster, smooth=False),
        make_bmesh_obj("Ferry_Piling", bm_piling, mat_piling, smooth=True),
        make_bmesh_obj("Ferry_DeckPlank", bm_plank, mat_plank, smooth=False),
        make_bmesh_obj("Ferry_Oak", bm_oak, mat_oak, smooth=False),
        make_bmesh_obj("Ferry_Oar", bm_oar, mat_oar, smooth=False),
        make_bmesh_obj("Ferry_TealA", bm_teal_a, mat_teal_a, smooth=False),
        make_bmesh_obj("Ferry_TealB", bm_teal_b, mat_teal_b, smooth=False),
        make_bmesh_obj("Ferry_Ridge", bm_ridge, mat_ridge, smooth=False),
        make_bmesh_obj("Ferry_Moss", bm_moss, mat_moss, smooth=True),
        make_bmesh_obj("Ferry_Rope", bm_rope, mat_rope, smooth=True),
        make_bmesh_obj("Ferry_Iron", bm_iron, mat_iron, smooth=False),
        make_bmesh_obj("Ferry_Glow", bm_glow, mat_glow, smooth=False),
        make_bmesh_obj("Ferry_Soot", bm_soot, mat_soot, smooth=False),
    ]
    export_and_verify_terrain("bldg_ferryman_tollhouse", objs, mobile_target_tris=6500)


# ===========================================================================
# Main Entrypoint
# ===========================================================================

BUILDERS = {
    "bldg_switchback_ostal": build_bldg_switchback_ostal,
    "bldg_tollkeeper_cottage": build_bldg_tollkeeper_cottage,
    "bldg_abandoned_shepherd_hut": build_bldg_abandoned_shepherd_hut,
    "bldg_cheesemaker_bothy": build_bldg_cheesemaker_bothy,
    "bldg_forester_cabin": build_bldg_forester_cabin,
    "bldg_ferryman_tollhouse": build_bldg_ferryman_tollhouse,
}

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        if idx + 1 < len(sys.argv):
            only = set(sys.argv[idx + 1:])
    for bid, fn in BUILDERS.items():
        if only and bid not in only:
            continue
        print(f"\n=== Sculpting & Exporting {bid} ===")
        fn()
    print("\n[DONE] Batch 3 highland & river pass buildings complete!")
