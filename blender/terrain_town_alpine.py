"""
MONTAILLOU TABLETOP RPG — Modular 3D Town & Alpine Terrain (Blender 5.2.1)

Builds, exports (.glb + mobile WebGL2 .json), and renders 4-angle studio QA sheets for:
  1. terrain_tavern_inn     — Valfoix Golden Fleece Tavern (~3.2 x 3.0, H ~3.7)
  2. terrain_stone_well     — Montaillou Village Well (~1.6 x 1.6, H ~2.2)
  3. terrain_city_wall      — Valfoix Modular City Wall (~4.0 x 1.2, H ~2.9)
  4. terrain_boulder_outcrop — Alpine Limestone Crag & Sheepfold (~3.0 x 2.2, H ~2.1)

Scale: 1.0 Blender unit = 1 tactical tile (hero miniatures ~1.65-1.85 units tall).
Front faces -Y; grounded cleanly at Z = 0.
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
    add_medieval_window,
    add_pitched_shingled_roof,
    add_rustic_wall_stones,
    add_stone_chimney,
    add_wooden_barrel,
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
    bm_add_gable_prism,
    bm_add_gable_tri,
)
from terrain_nature_props import (
    _build_pine_bough_frond,
    add_craggy_rock,
    add_fern_cluster,
    add_grass_tuft,
    add_ground_turf_pad,
    add_moss_cap,
    build_alpine_pine,
    build_medieval_lantern,
    build_wooden_crate,
)


# ---------------------------------------------------------------------------
# Extra Sculpting Helpers for Town & Alpine Props
# ---------------------------------------------------------------------------

def add_horizontal_barrel(bm_wood, bm_iron, bm_brass, center, radius=0.22, length=0.52, yaw_deg=0.0):
    """Build a coopered ale cask lying horizontally on a timber cradle with forged iron hoops & brass tap."""
    c = Vector(center)
    rm = rot_deg(0, 0, yaw_deg)
    segs = 14
    t_stations = [-0.50, -0.28, 0.0, 0.28, 0.50]
    r_mults = [0.85, 0.97, 1.02, 0.97, 0.85]

    v_rings = []
    for tf, rf in zip(t_stations, r_mults):
        lx = length * tf
        rr = radius * rf
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            p_loc = Vector((lx, math.cos(a) * rr, math.sin(a) * rr))
            ring.append(bm_wood.verts.new(c + (rm @ p_loc)))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_wood.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_wood.faces.new(list(reversed(v_rings[0])))
    bm_wood.faces.new(v_rings[-1])

    # 3 proud forged iron hoops
    for tf, rf in [(-0.34, 0.985), (0.0, 1.045), (0.34, 0.985)]:
        hx = length * tf
        hr = radius * rf
        p0 = c + (rm @ Vector((hx - 0.016, 0, 0)))
        p1 = c + (rm @ Vector((hx + 0.016, 0, 0)))
        bm_add_cyl_between(bm_iron, p0, p1, hr, hr, segs=segs, cap=True)

    # Little brass ale tap spigot protruding cleanly from the front (-X) barrel head
    tap_p0 = c + (rm @ Vector((-length * 0.49, 0, -radius * 0.28)))
    tap_p1 = c + (rm @ Vector((-length * 0.50 - 0.085, 0, -radius * 0.28)))
    bm_add_cyl_between(bm_brass, tap_p0, tap_p1, 0.022, 0.016, segs=8)
    bm_add_cyl_between(bm_brass, tap_p1 + Vector((0, 0, 0.032)), tap_p1 + Vector((0, 0, -0.042)), 0.014, 0.011, segs=6)


def add_wall_torch_sconce(bm_iron, bm_flame, bm_flame_core, mount_pt, normal, scale=1.0):
    """Build a forged iron medieval wall-torch sconce with caged fire cup & layered warm glowing flame."""
    tpt = Vector(mount_pt)
    tnrm = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    rt = up.cross(tnrm).normalized()
    rm = Matrix(((rt.x, tnrm.x, up.x), (rt.y, tnrm.y, up.y), (rt.z, tnrm.z, up.z)))
    s = scale

    # Wrought-iron wall backplate + decorative iron rivets
    bm_add_chamfer_box(bm_iron, tpt + tnrm * (0.022 * s), (0.10 * s, 0.036 * s, 0.26 * s), rm, bevel=0.006 * s)
    # Curved lower brace + angled iron torch shaft
    p_bot = tpt + tnrm * (0.04 * s) - up * (0.09 * s)
    p_mid = tpt + tnrm * (0.14 * s) + up * (0.03 * s)
    p_head = tpt + tnrm * (0.24 * s) + up * (0.20 * s)
    bm_add_cyl_between(bm_iron, p_bot, p_head, 0.018 * s, 0.024 * s, segs=8)
    bm_add_cyl_between(bm_iron, tpt + tnrm * (0.04 * s) + up * (0.06 * s), p_mid, 0.014 * s, 0.014 * s, segs=6)
    # Iron brazier cup + top collar ring
    bm_add_cyl_between(bm_iron, p_head - up * (0.04 * s), p_head + up * (0.075 * s), 0.038 * s, 0.078 * s, segs=8)
    bm_add_cyl_between(bm_iron, p_head + up * (0.065 * s), p_head + up * (0.092 * s), 0.084 * s, 0.084 * s, segs=8)
    # Sculpted glowing teardrop flame + bright inner core
    f_base = p_head + up * (0.065 * s)
    flame_pts = [
        f_base,
        f_base + up * (0.075 * s),
        f_base + rt * (0.015 * s) + up * (0.165 * s),
        f_base - rt * (0.010 * s) + up * (0.265 * s),
    ]
    loft_tube(bm_flame, flame_pts, [0.050 * s, 0.072 * s, 0.042 * s, 0.006 * s], segs=8)
    core_pts = [
        f_base + up * (0.015 * s),
        f_base + up * (0.090 * s),
        f_base + up * (0.165 * s),
    ]
    loft_tube(bm_flame_core, core_pts, [0.028 * s, 0.038 * s, 0.006 * s], segs=7)


def add_occitan_banner(bm_iron, bm_crimson, bm_gold, bx, wall_y, z_bar, b_len=1.22, b_half_w=0.29):
    """
    Hang a wind-rippled crimson-and-gold Occitan banner proud of the outer (-Y) stone wall face,
    complete with wrought-iron spear crossbar, gold trim borders, and sculpted 12-point Occitan cross!
    """
    by = wall_y - 0.115  # cleanly proud of outer wall + belt moldings (zero Z-fighting!)

    # Forged iron crossbar, wall brackets, hanging loops, and pointed spear finials
    bm_add_cyl_between(bm_iron, Vector((bx - b_half_w - 0.14, by, z_bar)), Vector((bx + b_half_w + 0.14, by, z_bar)), 0.020, 0.020, segs=8)
    for sx_b in (-1.0, 1.0):
        bm_add_cyl_between(bm_iron, Vector((bx + sx_b * (b_half_w + 0.05), wall_y + 0.02, z_bar)), Vector((bx + sx_b * (b_half_w + 0.05), by, z_bar)), 0.018, 0.018, segs=6)
        bm_add_cyl_between(bm_iron, Vector((bx + sx_b * (b_half_w + 0.14), by, z_bar)), Vector((bx + sx_b * (b_half_w + 0.24), by, z_bar)), 0.032, 0.004, segs=6)
    for rx_l in (-0.21, -0.07, 0.07, 0.21):
        bm_add_chamfer_box(bm_iron, Vector((bx + rx_l, by, z_bar)), (0.026, 0.048, 0.056), bevel=0.004)

    # Top gold hem bar
    bm_add_chamfer_box(bm_gold, Vector((bx, by - 0.022, z_bar - 0.038)), (b_half_w * 1.98, 0.016, 0.044), bevel=0.003)

    # Double-sided thickened swallowtail crimson banner cloth
    rows, cols = 10, 7
    thick = 0.022
    front_g, back_g = [], []
    for r in range(rows):
        tv = r / float(rows - 1)
        rf, rb = [], []
        for c in range(cols):
            tu = (c / float(cols - 1)) * 2.0 - 1.0
            notch = 0.20 * (1.0 - abs(tu)) * (tv ** 2.6)
            vx = bx + tu * b_half_w * (1.0 - 0.05 * tv)
            billow = -0.048 * math.sin(tv * math.pi * 1.32) * (tv ** 0.72) - 0.018 * math.cos(tu * math.pi) * tv
            vy = by + billow
            vz = z_bar - tv * (b_len - notch)
            rf.append(bm_crimson.verts.new(Vector((vx, vy - thick * 0.5, vz))))
            rb.append(bm_crimson.verts.new(Vector((vx, vy + thick * 0.5, vz))))
        front_g.append(rf)
        back_g.append(rb)

    for r in range(rows - 1):
        for c in range(cols - 1):
            bm_crimson.faces.new((front_g[r][c], front_g[r][c + 1], front_g[r + 1][c + 1], front_g[r + 1][c]))
            bm_crimson.faces.new((back_g[r][c + 1], back_g[r][c], back_g[r + 1][c], back_g[r + 1][c + 1]))
    for r in range(rows - 1):
        bm_crimson.faces.new((front_g[r][0], front_g[r + 1][0], back_g[r + 1][0], back_g[r][0]))
        bm_crimson.faces.new((back_g[r][-1], back_g[r + 1][-1], front_g[r + 1][-1], front_g[r][-1]))
    for c in range(cols - 1):
        bm_crimson.faces.new((front_g[0][c + 1], front_g[0][c], back_g[0][c], back_g[0][c + 1]))
        bm_crimson.faces.new((front_g[-1][c], front_g[-1][c + 1], back_g[-1][c + 1], back_g[-1][c]))

    # Vertical gold side trim borders tracking the banner ripple
    for r in range(rows - 1):
        tvm = (r + 0.5) / float(rows - 1)
        billow_m = -0.048 * math.sin(tvm * math.pi * 1.32) * (tvm ** 0.72)
        ym = by + billow_m - thick * 0.5 - 0.015
        zm = z_bar - tvm * (b_len - 0.05)
        for sx_t in (-0.84, 0.84):
            bm_add_chamfer_box(bm_gold, Vector((bx + sx_t * b_half_w, ym, zm)), (0.044, 0.014, b_len / float(rows - 1) + 0.012), bevel=0.002)

    # Sculpted Golden Occitan Cross (Croix de Toulouse / Languedoc!) proud on banner center!
    tvm_c = 0.42
    billow_c = -0.048 * math.sin(tvm_c * math.pi * 1.32) * (tvm_c ** 0.72) - 0.016 * tvm_c
    ym_c = by + billow_c - thick * 0.5 - 0.022
    zc = z_bar - b_len * tvm_c

    # 4 flared hollow-feel cross arms + 12 iconic golden pearl pommels at the arm tips!
    arm_r = 0.145
    bm_add_chamfer_box(bm_gold, Vector((bx, ym_c, zc)), (0.072, 0.018, arm_r * 2.0), bevel=0.005)
    bm_add_chamfer_box(bm_gold, Vector((bx, ym_c, zc)), (arm_r * 2.0, 0.018, 0.072), bevel=0.005)
    # Flared diamond hub + outer triangular cleats on each of 4 arms
    bm_add_chamfer_box(bm_gold, Vector((bx, ym_c - 0.004, zc)), (0.105, 0.020, 0.105), rot_deg(0, 45, 0), bevel=0.005)
    for ang_deg in (0, 90, 180, 270):
        a = math.radians(ang_deg)
        dx, dz = math.cos(a), math.sin(a)
        px, pz = -dz, dx
        # Flared tip crossbar
        bm_add_chamfer_box(
            bm_gold,
            Vector((bx + dx * (arm_r * 0.82), ym_c - 0.002, zc + dz * (arm_r * 0.82))),
            (0.052 if ang_deg in (0, 180) else 0.125, 0.018, 0.125 if ang_deg in (0, 180) else 0.052),
            bevel=0.005,
        )
        # 3 golden pearl balls at each arm tip (4 x 3 = 12 Occitan pearls!)
        for off in (-0.056, 0.0, 0.056):
            tip_dist = arm_r + (0.028 if abs(off) < 0.01 else 0.010)
            pt_b = Vector((bx + dx * tip_dist + px * off, ym_c - 0.006, zc + dz * tip_dist + pz * off))
            bm_add_chamfer_box(bm_gold, pt_b, (0.032, 0.022, 0.032), rot_deg(0, 45, 0), bevel=0.010)


def add_dormer_window(bm_plaster, bm_oak, bm_glow, bm_iron, bm_roof_a, bm_roof_b, bm_ridge, cx, y_front, z_sill, w=0.68, h=0.58, depth=0.72, seed=55):
    """
    Sculpt a crisp projecting medieval roof dormer on the -Y roof slope:
    watertight plaster cheek/front volume, timber corner framing, warm glowing leaded window,
    and overlapping miniature terracotta-slate shingled gable roof!
    """
    rng = random.Random(seed)
    hw = w * 0.5
    z_eave = z_sill + h
    z_peak = z_eave + 0.36
    y_back = y_front + depth  # extends deep into main roof slope so zero gaps!

    # 1. Watertight plaster dormer box + front gable triangle (ridge runs along Y!)
    bm_add_gable_prism(bm_plaster, cx - hw, cx + hw, y_front, y_back, z_sill - 0.16, z_eave, z_peak, ridge_axis="Y")

    # 2. Front oak timber framing posts, sill & gable rafters
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * hw, y_front - 0.012, 0.5 * (z_sill + z_eave))), (0.064, 0.056, h + 0.04), bevel=0.006)
        bm_add_beam_between(bm_oak, Vector((cx + sx * (hw + 0.08), y_front - 0.10, z_eave - 0.04)), Vector((cx, y_front - 0.10, z_peak + 0.02)), 0.048, 0.072)
    bm_add_chamfer_box(bm_oak, Vector((cx, y_front - 0.022, z_sill)), (w + 0.12, 0.085, 0.062), bevel=0.008)
    bm_add_chamfer_box(bm_oak, Vector((cx, y_front - 0.014, z_eave)), (w + 0.08, 0.060, 0.062), bevel=0.007)

    # 3. Warm glowing leaded dormer window (proud of front plaster face, zero Z-fighting!)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_oak,
        center=Vector((cx, y_front, z_sill + h * 0.50)),
        normal=Vector((0, -1, 0)),
        width=w * 0.64,
        height=h * 0.66,
        has_shutters=False,
    )

    # 4. Miniature pitched dormer roof (ridge along Y, slopes toward -X and +X)
    ov_x = 0.13
    ov_y = 0.12
    rise = z_peak - z_eave
    run = hw
    slope_ang = math.atan2(rise, run)
    z_pk_r = z_peak + 0.048
    z_ev_tip = (z_eave + 0.048) - ov_x * (rise / run)
    slope_len = math.hypot(hw + ov_x, z_pk_r - z_ev_tip)
    len_y = depth + ov_y
    mid_y = 0.5 * ((y_front - ov_y) + y_back)

    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        mid_x = cx + sx * (0.5 * (hw + ov_x))
        mid_z = 0.5 * (z_pk_r + z_ev_tip)
        # Timber under-sheathing
        bm_add_chamfer_box(bm_oak, Vector((mid_x, mid_y, mid_z)) - n_out * 0.026, (slope_len + 0.03, len_y, 0.048), rmat, bevel=0.006)
        # 4 staggered rows of miniature terracotta-slate shingles
        n_courses = 4
        n_cols = 5
        c_step = slope_len / float(n_courses)
        y_step = len_y / float(n_cols)
        down_dir = Vector((sx * math.cos(slope_ang), 0.0, -math.sin(slope_ang))).normalized()
        for ci in range(n_courses):
            frac_d = 1.0 - (ci + 0.5) / float(n_courses)
            rmat_c = Matrix.Rotation(ry - sx * math.radians(3.0), 3, "Y")
            for yi in range(n_cols):
                sy_pos = (y_front - ov_y) + (yi + 0.5) * y_step
                pt = Vector((cx, sy_pos, z_pk_r)) + down_dir * (frac_d * slope_len) + n_out * (0.016 + 0.004 * (ci % 2))
                tbm = bm_roof_a if ((ci + yi) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(tbm, pt, (c_step * 1.24, y_step * 0.94, 0.024), rmat_c, bevel=0.005)

    # Ridge cap tiles running along Y back into main roof
    for ri in range(5):
        ry_p = (y_front - ov_y) + (ri + 0.5) * (len_y / 5.0)
        bm_add_chamfer_box(bm_ridge, Vector((cx, ry_p, z_pk_r + 0.048 + 0.004 * (ri % 2))), (0.145, (len_y / 5.0) * 0.96, 0.072), bevel=0.018)


def add_golden_fleece_sign(bm_iron, bm_oak, bm_sign_bg, bm_gold, wall_pt, out_dir):
    """
    Build the iconic 'Valfoix Golden Fleece Tavern' hanging wooden signboard on a
    scrolled wrought-iron bracket with a sculpted 3D golden fleece emblem on BOTH sides!
    """
    wp = Vector(wall_pt)
    od = Vector(out_dir).normalized()  # horizontal arm direction projecting from wall
    up = Vector((0, 0, 1))
    side = up.cross(od).normalized()   # face normal of hanging signboard
    rm = Matrix(((od.x, side.x, up.x), (od.y, side.y, up.y), (od.z, side.z, up.z)))

    arm_len = 0.72
    # 1. Forged-iron wall mounting plate & horizontal projecting arm + finial scroll
    bm_add_chamfer_box(bm_iron, wp + od * 0.02, (0.036, 0.095, 0.42), rm, bevel=0.006)
    p_arm0 = wp + od * 0.02 + up * 0.14
    p_arm1 = wp + od * arm_len + up * 0.14
    bm_add_cyl_between(bm_iron, p_arm0, p_arm1, 0.018, 0.016, segs=8)
    # Pointed iron spear finial at outer tip
    bm_add_cyl_between(bm_iron, p_arm1, p_arm1 + od * 0.10, 0.026, 0.004, segs=6)
    # Curved scrolled diagonal iron support strut below arm
    scroll_pts = [
        wp + od * 0.03 - up * 0.16,
        wp + od * 0.24 - up * 0.02,
        wp + od * 0.48 + up * 0.12,
    ]
    loft_tube(bm_iron, scroll_pts, [0.015, 0.014, 0.014], segs=6)
    # Decorative curled wrought-iron S-scroll tucked inside bracket triangle
    curl_pts = [
        wp + od * 0.12 + up * 0.13,
        wp + od * 0.20 + up * 0.05,
        wp + od * 0.15 - up * 0.02,
        wp + od * 0.28 + up * 0.02,
    ]
    loft_tube(bm_iron, curl_pts, [0.011, 0.011, 0.011, 0.010], segs=6)

    # 2. Hanging twin iron rings & chains suspending the signboard
    sign_w = 0.50
    sign_h = 0.36
    sign_c = wp + od * 0.43 - up * 0.16
    for su in (-0.16, 0.16):
        top_r = wp + od * (0.43 + su) + up * 0.13
        bot_r = sign_c + od * su + up * (sign_h * 0.50)
        bm_add_cyl_between(bm_iron, top_r, bot_r, 0.014, 0.014, segs=6)
        bm_add_chamfer_box(bm_iron, top_r, (0.034, 0.034, 0.044), rm, bevel=0.005)

    # 3. Framed wooden signboard (dark crimson/oak backing recessed inside proud oak frame!)
    bm_add_chamfer_box(bm_sign_bg, sign_c, (sign_w - 0.06, 0.032, sign_h - 0.06), rm, bevel=0.004)
    # Outer oak molding frame rails (proud of sign background!)
    bm_add_chamfer_box(bm_oak, sign_c + up * (sign_h * 0.5 - 0.022), (sign_w + 0.04, 0.058, 0.052), rm, bevel=0.008)
    bm_add_chamfer_box(bm_oak, sign_c - up * (sign_h * 0.5 - 0.022), (sign_w + 0.04, 0.058, 0.052), rm, bevel=0.008)
    for su in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, sign_c + od * (su * (sign_w * 0.5 - 0.022)), (0.052, 0.056, sign_h), rm, bevel=0.008)
        # Iron corner braces
        for sv in (-1.0, 1.0):
            bm_add_chamfer_box(bm_iron, sign_c + od * (su * (sign_w * 0.5 - 0.016)) + up * (sv * (sign_h * 0.5 - 0.016)), (0.065, 0.066, 0.055), rm, bevel=0.004)

    # 4. Sculpted 3D Golden Fleece Emblem proud on BOTH faces of the signboard!
    for sn in (-1.0, 1.0):
        fc = sign_c + side * (sn * 0.026)  # cleanly proud of sign_bg (half-thick 0.016)!
        # Golden fleece slung silhouette: central gold strap + plump curled wool pelt + ram head & curled horns + 4 drooping legs!
        # Central waist strap
        bm_add_chamfer_box(bm_gold, fc + up * 0.045, (0.052, 0.022, 0.095), rm, bevel=0.008)
        # Hanging woolly fleece body lobes (left & right curved halves)
        for lu in (-0.068, 0.068):
            bm_add_chamfer_box(bm_gold, fc + od * lu + up * 0.018, (0.115, 0.024, 0.105), rm, bevel=0.018)
        # 4 drooping fleece legs at bottom corners
        for lu, lh in [(-0.115, 0.095), (-0.048, 0.085), (0.048, 0.085), (0.115, 0.095)]:
            bm_add_chamfer_box(bm_gold, fc + od * lu - up * 0.065, (0.036, 0.020, lh), rm, bevel=0.008)
        # Ram head & curled golden horns at left/top
        bm_add_chamfer_box(bm_gold, fc - od * 0.135 + up * 0.045, (0.065, 0.026, 0.058), rm, bevel=0.014)
        bm_add_chamfer_box(bm_gold, fc - od * 0.145 + up * 0.085, (0.048, 0.024, 0.038), rm, bevel=0.010)
        # Subtle gold corner stars / studs
        for su in (-0.17, 0.17):
            for sv in (-0.095, 0.095):
                bm_add_chamfer_box(bm_gold, fc + od * su + up * sv, (0.024, 0.014, 0.024), rm, bevel=0.004)


# ===========================================================================
# 1. TERRAIN_TAVERN_INN — Valfoix Golden Fleece Tavern (~3.2 x 3.0, H ~3.7)
# ===========================================================================

def build_terrain_tavern_inn():
    clear_scene()
    rng = random.Random(501)
    objs = []

    # Warm Valfoix Market Town Palette (distinct terracotta-slate roof & golden tavern accents!)
    mat_plinth = make_pbr_mat("Tav_Plinth", "#6e6860", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Tav_Stone", "#827a6e", roughness=0.85, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Tav_Quoin", "#9c9385", roughness=0.81, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Tav_Plaster", "#ddd0b8", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Tav_Oak", "#473322", roughness=0.79, mobile_mat_type=0)
    mat_door = make_pbr_mat("Tav_DoorWood", "#63432b", roughness=0.77, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("Tav_Shutter", "#5c3428", roughness=0.78, mobile_mat_type=0)
    mat_roof_a = make_pbr_mat("Tav_RoofTerraA", "#7b4538", roughness=0.78, mobile_mat_type=0)
    mat_roof_b = make_pbr_mat("Tav_RoofTerraB", "#5d3b37", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Tav_RidgeTile", "#4d3532", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Tav_Iron", "#292b30", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_gold = make_pbr_mat("Tav_GoldFleece", "#e3b23c", metallic=0.72, roughness=0.32, mobile_mat_type=1)
    mat_sign_bg = make_pbr_mat("Tav_SignBg", "#6b2220", roughness=0.80, mobile_mat_type=0)
    mat_glow = make_pbr_mat("Tav_WindowGlow", "#f59e0b", roughness=0.28, emission_hex="#f59e0b", emission_strength=2.9, mobile_mat_type=3)
    mat_barrel = make_pbr_mat("Tav_BarrelWood", "#694a30", roughness=0.82, mobile_mat_type=0)
    mat_crate_f = make_pbr_mat("Tav_CrateFrame", "#5a412a", roughness=0.85, mobile_mat_type=0)
    mat_crate_p = make_pbr_mat("Tav_CratePlank", "#7c5e3f", roughness=0.84, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Tav_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Tav_Moss", "#4c6234", roughness=0.88, mobile_mat_type=0)
    mat_cobble = make_pbr_mat("Tav_Cobble", "#767067", roughness=0.86, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_shutter = bmesh.new()
    bm_roof_a = bmesh.new()
    bm_roof_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_gold = bmesh.new()
    bm_sign_bg = bmesh.new()
    bm_glow = bmesh.new()
    bm_barrel = bmesh.new()
    bm_soot = bmesh.new()
    bm_moss = bmesh.new()
    bm_cobble = bmesh.new()

    # Main Tavern Dimensions:
    # Lower stone wall footprint: 2.38 x 1.98 (hx=1.19, hy=0.99), shifted slightly +Y so front porch + barrels stay within ~3.2 x 3.0!
    cx, cy = -0.06, 0.14
    hx, hy = 1.19, 0.99
    z_plinth = 0.22
    z_stone_top = 1.46
    z_eave = 2.48
    z_peak = 3.64

    # 1. Grounded Foundation Plinth + Front Market Cobble Apron (Z = 0.0)
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.18, hy * 2.0 + 0.18, z_plinth), bevel=0.036)
    # Front cobblestone tavern yard strip under porch, crates & ale barrels (Z = 0.0..0.05)
    bm_add_chamfer_box(bm_cobble, Vector((cx + 0.04, cy - hy - 0.36, 0.025)), (hx * 2.0 + 0.56, 0.86, 0.050), bevel=0.014)
    # Individual flat market cobblestones across the front apron
    for ri in range(3):
        ry = cy - hy - 0.16 - ri * 0.22
        for ci in range(8):
            rx = cx - hx - 0.14 + ci * 0.37 + (0.09 if ri % 2 == 1 else 0.0)
            bm_add_chamfer_box(
                bm_quoin if ((ri + ci) % 2 == 0) else bm_plinth,
                Vector((rx, ry, 0.054)),
                (0.30, 0.18, 0.016),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.006,
            )

    # Perimeter foundation stones around plinth
    for side_y in (-1.0, 1.0):
        for i in range(7):
            fx = cx - hx + (2.0 * hx) * (i / 6.0)
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 0) else bm_quoin,
                Vector((fx, cy + side_y * (hy + 0.085), 0.11)),
                (rng.uniform(0.26, 0.36), 0.11, rng.uniform(0.18, 0.23)),
                bevel=0.018,
            )
    for side_x in (-1.0, 1.0):
        for i in range(6):
            fy = cy - hy + (2.0 * hy) * (i / 5.0)
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 1) else bm_quoin,
                Vector((cx + side_x * (hx + 0.085), fy, 0.11)),
                (0.11, rng.uniform(0.24, 0.34), rng.uniform(0.18, 0.23)),
                bevel=0.018,
            )
    for mx, my in [(cx - hx - 0.14, cy + 0.65), (cx + hx + 0.14, cy - 0.72), (cx - 0.35, cy + hy + 0.12)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.05)), (0.28, 0.20, 0.09), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.032)

    # 2. Ground Story Pyrenean Limestone Masonry + Corner Quoins + Rustic Ashlar Stones
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=6, q_len=0.28, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + 0.58, cy - hy, 0.88)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.90, z_plinth + 0.06, z_stone_top - 0.08, count=8, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.88)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.95, z_plinth + 0.06, z_stone_top - 0.08, count=14, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.88)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.55, z_plinth + 0.06, z_stone_top - 0.08, count=10, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 0.88)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.55, z_plinth + 0.06, z_stone_top - 0.08, count=9, depth=0.028, rng=rng)

    # 3. Overhanging Jettied Half-Timbered Second Story & Gables (+0.15 jetty front/back, +0.11 sides!)
    uhx = hx + 0.11
    uhy = hy + 0.15
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")

    # Heavy oak jetty floor sill beams, projecting floor joist ends & carved oak corbel brackets!
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.016)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_stone_top + 0.032)), (uhx * 2.0 + 0.16, 0.125, 0.125), bevel=0.012)
        # Recessed underside jetty soffit timber plate bridging stone wall to jetty sill cleanly!
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy + 0.075), z_stone_top - 0.022)), (uhx * 2.0 + 0.04, 0.18, 0.065), bevel=0.008)
        # Upper wall-plate beam tucked cleanly beneath roof sheathing
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.095)), (uhx * 2.0 + 0.08, 0.088, 0.088), bevel=0.008)
        # 6 sculpted wooden jetty corbels + diagonal brackets supporting the overhang!
        for ci in range(6):
            bx = cx - uhx + 0.16 + (uhx * 2.0 - 0.32) * (ci / 5.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy + 0.085), z_stone_top - 0.088)), (0.088, 0.19, 0.13), bevel=0.012)
            bm_add_beam_between(bm_oak, Vector((bx, cy + sy * (hy + 0.01), z_stone_top - 0.24)), Vector((bx, cy + sy * (uhy - 0.01), z_stone_top - 0.04)), 0.062, 0.068)

        # Vertical oak studs + horizontal mid-rail + crisp diagonal oak braces on Front (-Y) and Back (+Y)!
        stud_xs = [cx - uhx, cx - uhx * 0.52, cx, cx + uhx * 0.52, cx + uhx]
        for sxp in stud_xs:
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.07))), (0.090, 0.072, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        # Mid-height timber rail (broken cleanly around window bays or full rail under sills)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_stone_top + 0.32)), (uhx * 2.0 + 0.06, 0.066, 0.068), bevel=0.007)
        # Diagonal oak braces in outer bays (V-chevron / X-brace medieval tavern charm!)
        bm_add_beam_between(bm_oak, Vector((stud_xs[0] + 0.03, wy, z_stone_top + 0.05)), Vector((stud_xs[1] - 0.03, wy, z_eave - 0.12)), 0.064, 0.070)
        bm_add_beam_between(bm_oak, Vector((stud_xs[0] + 0.03, wy, z_stone_top + 0.34)), Vector((stud_xs[1] - 0.03, wy, z_stone_top + 0.06)), 0.054, 0.060)
        bm_add_beam_between(bm_oak, Vector((stud_xs[4] - 0.03, wy, z_stone_top + 0.05)), Vector((stud_xs[3] + 0.03, wy, z_eave - 0.12)), 0.064, 0.070)
        bm_add_beam_between(bm_oak, Vector((stud_xs[4] - 0.03, wy, z_stone_top + 0.34)), Vector((stud_xs[3] + 0.03, wy, z_stone_top + 0.06)), 0.054, 0.060)

    # Side (-X, +X) half-timber framing, jetty corbels & iconic gable chevron trusses!
    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.016)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_stone_top + 0.032)), (0.12, uhy * 2.0 + 0.16, 0.12), bevel=0.012)
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx + 0.055), cy, z_stone_top - 0.022)), (0.15, uhy * 2.0 + 0.04, 0.065), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave - 0.075)), (0.090, uhy * 2.0 + 0.06, 0.088), bevel=0.008)
        for ci in range(4):
            by_c = cy - uhy + 0.24 + (uhy * 2.0 - 0.48) * (ci / 3.0)
            bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx + 0.06), by_c, z_stone_top - 0.085)), (0.16, 0.085, 0.12), bevel=0.010)
        for yp in [cy - uhy, cy - uhy * 0.46, cy + uhy * 0.46, cy + uhy]:
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.07))), (0.072, 0.088, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy - uhy + 0.04, z_stone_top + 0.06)), Vector((wx, cy - uhy * 0.46, z_eave - 0.12)), 0.064, 0.068)
        bm_add_beam_between(bm_oak, Vector((wx, cy + uhy - 0.04, z_stone_top + 0.06)), Vector((wx, cy + uhy * 0.46, z_eave - 0.12)), 0.064, 0.068)
        # Gable triangle chevron framing tucked cleanly beneath roof plane!
        z_collar = z_eave + (z_peak - z_eave) * 0.46
        half_col_y = uhy * 0.50 - 0.04
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_collar)), (0.070, half_col_y * 2.0, 0.080), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.068, 0.080)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy - 0.05), z_eave - 0.07)), Vector((wx, cy, z_peak - 0.08)), 0.064, 0.072)
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy * 0.50), z_eave - 0.05)), Vector((wx, cy + sy * (half_col_y * 0.88), z_collar)), 0.058, 0.064)
            bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.04)), Vector((wx, cy + sy * (half_col_y * 0.84), z_collar - 0.02)), 0.058, 0.062)

    # 4. Steep Pitched Terracotta-Slate Shingled Roof + Front Gable Dormer + Stone Chimney!
    add_pitched_shingled_roof(
        bm_roof_a,
        bm_roof_b,
        bm_ridge,
        bm_oak,
        cx=cx,
        cy=cy,
        half_len_x=uhx,
        half_span_y=uhy,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.25,
        overhang_y=0.22,
        courses=9,
        shingles_per_row=13,
        shingle_thick=0.030,
        seed=501,
    )

    # Charming projecting roof dormer on front (-Y) roof slope!
    add_dormer_window(
        bm_plaster, bm_oak, bm_glow, bm_iron, bm_roof_a, bm_roof_b, bm_ridge,
        cx=cx + 0.36,
        y_front=cy - uhy + 0.14,
        z_sill=z_eave + 0.22,
        w=0.68,
        h=0.56,
        depth=0.78,
        seed=509,
    )

    # Rugged stepped stone hearth chimney rising on right-rear (+X, +Y) to H ~3.74!
    add_stone_chimney(
        bm_stone,
        bm_quoin,
        bm_soot,
        cx=cx + hx + 0.20,
        cy=cy + 0.22,
        z_bot=0.0,
        z_mid_step=1.74,
        z_top=3.74,
        wx=0.46,
        wy=0.56,
        rng=rng,
    )

    # 5. Covered Timber Porch + Heavy Arched Oak Door (door height ~1.46 + step = 1.58!)
    door_x = cx - 0.34
    door_y = cy - hy
    door_w = 0.86
    door_r = door_w * 0.5
    door_spring_z = 1.06  # crown at 1.06 + 0.43 = 1.49 (from step z=0.12 -> ~1.37 clear leaf, 1.56 arch!)
    # Wide stone entry step grounded at Z = 0.0
    bm_add_chamfer_box(bm_quoin, Vector((door_x, door_y - 0.22, 0.068)), (door_w + 0.40, 0.46, 0.136), bevel=0.018)
    # Arched dressed-stone door jambs + radiating limestone voussoirs
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_quoin, Vector((door_x + sx * (door_r + 0.072), door_y - 0.040, 0.5 * (0.12 + door_spring_z))), (0.145, 0.11, door_spring_z - 0.12), bevel=0.014)
    for vi in range(7):
        a = math.pi * (vi + 0.5) / 7.0
        vx = door_x + math.cos(a) * (door_r + 0.072)
        vz = door_spring_z + math.sin(a) * (door_r + 0.072)
        bm_add_chamfer_box(bm_quoin, Vector((vx, door_y - 0.044, vz)), (0.14, 0.115, 0.15), Matrix.Rotation(a - math.pi * 0.5, 3, "Y"), bevel=0.012)
    # 5 recessed beveled vertical oak planks shaping the arched heavy door
    n_dp = 5
    dpw = door_w / float(n_dp)
    for pi in range(n_dp):
        px = door_x - door_r + (pi + 0.5) * dpw
        dx_rel = abs(px - door_x)
        top_z = door_spring_z + math.sqrt(max(0.0, door_r * door_r - dx_rel * dx_rel))
        ph = top_z - 0.12
        bm_add_chamfer_box(bm_door, Vector((px, door_y - 0.018, 0.12 + ph * 0.5)), (dpw * 0.94, 0.046, ph), bevel=0.006)
    # Forged black iron strap hinges + door ring handle + iron bolt studs
    for hz in (0.40, 0.96):
        bm_add_chamfer_box(bm_iron, Vector((door_x - 0.14, door_y - 0.050, hz)), (0.58, 0.020, 0.052), bevel=0.004)
        bm_add_cyl_between(bm_iron, Vector((door_x - door_r - 0.02, door_y - 0.056, hz - 0.04)), Vector((door_x - door_r - 0.02, door_y - 0.056, hz + 0.04)), 0.018, segs=8)
    h_pt = Vector((door_x + 0.28, door_y - 0.054, 0.72))
    bm_add_chamfer_box(bm_iron, h_pt, (0.060, 0.024, 0.095), bevel=0.006)
    for rk in range(8):
        a0 = 2.0 * math.pi * rk / 8.0
        a1 = 2.0 * math.pi * (rk + 1) / 8.0
        bm_add_cyl_between(bm_iron, h_pt + Vector((math.cos(a0) * 0.042, -0.022, -0.045 + math.sin(a0) * 0.042)),
                           h_pt + Vector((math.cos(a1) * 0.042, -0.022, -0.045 + math.sin(a1) * 0.042)), 0.010, segs=6)

    # Sturdy Covered Timber Porch with twin oak posts, stone pier feet, knee braces & terracotta-slate canopy!
    p_y_out = door_y - 0.66
    p_half_w = 0.66
    for sx in (-1.0, 1.0):
        px = door_x + sx * p_half_w
        bm_add_chamfer_box(bm_quoin, Vector((px, p_y_out, 0.12)), (0.20, 0.20, 0.24), bevel=0.018)
        bm_add_chamfer_box(bm_oak, Vector((px, p_y_out, 0.88)), (0.10, 0.10, 1.38), bevel=0.010)
        bm_add_beam_between(bm_oak, Vector((px, p_y_out, 1.24)), Vector((px, door_y, 1.48)), 0.064, 0.068)
        bm_add_beam_between(bm_oak, Vector((px, p_y_out, 1.26)), Vector((px - sx * 0.28, p_y_out, 1.54)), 0.058, 0.062)
    bm_add_chamfer_box(bm_oak, Vector((door_x, p_y_out, 1.54)), (p_half_w * 2.0 + 0.18, 0.105, 0.105), bevel=0.010)
    # Porch pitched terracotta-slate canopy tucked cleanly beneath the second-story jetty!
    can_y0, can_y1 = door_y - 0.08, p_y_out - 0.14
    can_z0, can_z1 = 1.76, 1.54
    can_ang = math.atan2(can_z0 - can_z1, can_y0 - can_y1)
    can_rm = Matrix.Rotation(can_ang, 3, "X")
    can_nrm = can_rm @ Vector((0, 0, 1))
    can_mid = Vector((door_x, 0.5 * (can_y0 + can_y1), 0.5 * (can_z0 + can_z1)))
    bm_add_chamfer_box(bm_oak, can_mid - can_nrm * 0.032, (p_half_w * 2.0 + 0.34, 0.78, 0.052), can_rm, bevel=0.008)
    for ci in range(7):
        tx = door_x - 0.69 + ci * 0.23
        for cr in range(3):
            fd = 0.18 + cr * 0.31
            pt = Vector((tx, can_y0 + (can_y1 - can_y0) * fd, can_z0 + (can_z1 - can_z0) * fd)) + can_nrm * (0.018 + 0.005 * (2 - cr))
            bm_add_chamfer_box(bm_roof_a if ((ci + cr) % 2 == 0) else bm_roof_b, pt, (0.215, 0.27, 0.026), can_rm, bevel=0.005)

    # Warm Hanging Porch Lantern suspended from right porch beam!
    objs.extend(build_medieval_lantern("Tav_PorchLantern", (door_x + p_half_w - 0.18, p_y_out, 1.49), scale=0.82, mat_iron=mat_iron, mat_glow=mat_glow, yaw_deg=18.0))

    # 6. Warm Glowing Tavern Leaded Windows (#f59e0b, mobile_mat_type=3) on all stories!
    # Ground front right window (above barrels)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.62, cy - hy, 0.90)),
        normal=Vector((0, -1, 0)),
        width=0.50, height=0.50, has_shutters=True, shutter_open_deg=15.0,
    )
    # Upper front twin warm tavern windows showcasing half-timbering!
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - 0.34, cy - uhy, 2.02)),
        normal=Vector((0, -1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=16.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.34, cy - uhy, 2.02)),
        normal=Vector((0, -1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=16.0,
    )
    # Left (-X) upper & lower windows
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - uhx, cy, 2.02)),
        normal=Vector((-1, 0, 0)),
        width=0.46, height=0.46, has_shutters=True, shutter_open_deg=15.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - hx, cy + 0.12, 0.88)),
        normal=Vector((-1, 0, 0)),
        width=0.44, height=0.46, has_shutters=True, shutter_open_deg=14.0,
    )
    # Back (+Y) warm windows
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - 0.32, cy + hy, 0.88)),
        normal=Vector((0, 1, 0)),
        width=0.46, height=0.46, has_shutters=True, shutter_open_deg=14.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.34, cy + uhy, 2.02)),
        normal=Vector((0, 1, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=14.0,
    )

    # 7. ICONIC HANGING 'GOLDEN FLEECE' TAVERN SIGNBOARD on Wrought-Iron Bracket!
    # Mounted cleanly on the front-right upper timber corner, jutting into open air above the ale barrels
    # so it NEVER overlaps the porch roof or window shutters from any angle!
    sign_mount = Vector((cx + uhx, cy - uhy + 0.04, 2.22))
    add_golden_fleece_sign(bm_iron, bm_oak, bm_sign_bg, bm_gold, sign_mount, Vector((0.82, -0.57, 0.0)))

    # 8. Stacked Ale Barrels (upright + cradled horizontal cask with brass spigot!) on Front-Right!
    add_wooden_barrel(bm_barrel, bm_iron, None, Vector((cx + hx - 0.14, cy - hy - 0.34, 0.045)), radius=0.20, height=0.46)
    add_wooden_barrel(bm_barrel, bm_iron, None, Vector((cx + hx + 0.24, cy - hy - 0.22, 0.045)), radius=0.19, height=0.44)
    # Timber cask cradle + horizontal ale barrel resting cleanly on top!
    cradle_c = Vector((cx + hx + 0.06, cy - hy - 0.64, 0.045))
    for sx_cr in (-0.16, 0.16):
        bm_add_chamfer_box(bm_oak, cradle_c + Vector((sx_cr, 0.0, 0.075)), (0.065, 0.34, 0.15), rot_deg(0, 0, -18.0), bevel=0.008)
    add_horizontal_barrel(bm_barrel, bm_iron, bm_gold, cradle_c + Vector((0.0, 0.0, 0.28)), radius=0.185, length=0.46, yaw_deg=72.0)

    # 9. Stacked Wooden Market Crates beside the Left-Front Porch & Flank!
    objs.extend(build_wooden_crate("Tav_CrateA", (cx - hx - 0.18, cy - hy - 0.28, 0.045), (0.44, 0.40, 0.38), 12.0, mat_crate_f, mat_crate_p, mat_iron))
    objs.extend(build_wooden_crate("Tav_CrateB", (cx - hx - 0.16, cy - hy - 0.26, 0.425), (0.34, 0.32, 0.30), -16.0, mat_crate_f, mat_crate_p, mat_iron))
    objs.extend(build_wooden_crate("Tav_CrateC", (cx - hx - 0.26, cy - hy + 0.22, 0.0), (0.40, 0.38, 0.36), 6.0, mat_crate_f, mat_crate_p, mat_iron))

    parts = [
        ("Tav_Plinth", bm_plinth, mat_plinth, False),
        ("Tav_Cobble", bm_cobble, mat_cobble, False),
        ("Tav_Stone", bm_stone, mat_stone, False),
        ("Tav_Quoins", bm_quoin, mat_quoin, False),
        ("Tav_Plaster", bm_plaster, mat_plaster, False),
        ("Tav_OakBeams", bm_oak, mat_oak, False),
        ("Tav_DoorWood", bm_door, mat_door, False),
        ("Tav_Shutters", bm_shutter, mat_shutter, False),
        ("Tav_RoofTerraA", bm_roof_a, mat_roof_a, False),
        ("Tav_RoofTerraB", bm_roof_b, mat_roof_b, False),
        ("Tav_RidgeTiles", bm_ridge, mat_ridge, False),
        ("Tav_Iron", bm_iron, mat_iron, True),
        ("Tav_GoldFleece", bm_gold, mat_gold, True),
        ("Tav_SignBg", bm_sign_bg, mat_sign_bg, False),
        ("Tav_GlowWindows", bm_glow, mat_glow, False),
        ("Tav_Barrels", bm_barrel, mat_barrel, False),
        ("Tav_Soot", bm_soot, mat_soot, False),
        ("Tav_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_tavern_inn", objs, mobile_target_tris=9500)


# ===========================================================================
# 2. TERRAIN_STONE_WELL — Montaillou Village Well (~1.6 x 1.6, H ~2.2)
# ===========================================================================

def build_terrain_stone_well():
    clear_scene()
    rng = random.Random(602)
    objs = []

    mat_apron = make_pbr_mat("Well_Apron", "#64605a", roughness=0.88, mobile_mat_type=0)
    mat_stone_a = make_pbr_mat("Well_StoneA", "#7e786f", roughness=0.85, mobile_mat_type=0)
    mat_stone_b = make_pbr_mat("Well_StoneB", "#6a655d", roughness=0.87, mobile_mat_type=0)
    mat_coping = make_pbr_mat("Well_Coping", "#938d82", roughness=0.81, mobile_mat_type=0)
    mat_mortar = make_pbr_mat("Well_Mortar", "#4a4640", roughness=0.92, mobile_mat_type=0)
    mat_water = make_pbr_mat("Well_Water", "#1b3a4a", metallic=0.08, roughness=0.14, coat=0.45, mobile_mat_type=0)
    mat_ripple = make_pbr_mat("Well_Ripple", "#2f5a6e", roughness=0.20, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Well_Oak", "#4c3725", roughness=0.80, mobile_mat_type=0)
    mat_bucket = make_pbr_mat("Well_BucketWood", "#6b4d32", roughness=0.80, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Well_SlateA", "#47505c", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Well_SlateB", "#39414c", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Well_Ridge", "#5c6470", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Well_Iron", "#2b2d33", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_rope = make_pbr_mat("Well_HempRope", "#c7ab76", roughness=0.86, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Well_Moss", "#4b6632", roughness=0.88, mobile_mat_type=0)

    bm_apron = bmesh.new()
    bm_stone_a = bmesh.new()
    bm_stone_b = bmesh.new()
    bm_coping = bmesh.new()
    bm_mortar = bmesh.new()
    bm_water = bmesh.new()
    bm_ripple = bmesh.new()
    bm_oak = bmesh.new()
    bm_bucket = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_rope = bmesh.new()
    bm_moss = bmesh.new()

    # 1. Circular Cobblestone Apron Plinth (radius ~0.79 -> ~1.58 x 1.58 footprint, Z=0.0..0.065)
    apron_r = 0.78
    apron_h = 0.062
    bm_add_cyl_between(bm_apron, Vector((0, 0, 0.0)), Vector((0, 0, apron_h)), apron_r, apron_r * 0.96, segs=24, cap=True)
    # Two concentric radial rings of individual chamfered village cobblestones on top of apron!
    for ring_r, count, cw, cd in [(0.64, 16, 0.21, 0.17), (0.49, 12, 0.20, 0.15)]:
        for i in range(count):
            a = 2.0 * math.pi * (i + (0.5 if ring_r < 0.55 else 0.0)) / float(count)
            px = math.cos(a) * ring_r
            py = math.sin(a) * ring_r
            tbm = bm_stone_a if ((i + int(ring_r * 10)) % 2 == 0) else bm_stone_b
            bm_add_chamfer_box(
                tbm,
                Vector((px, py, apron_h + 0.008)),
                (cd * rng.uniform(0.90, 1.06), cw * rng.uniform(0.88, 1.05), 0.028),
                Matrix.Rotation(a + rng.uniform(-0.04, 0.04), 3, "Z"),
                bevel=0.008,
            )

    # 2. Mortared Cylindrical Fieldstone Well Curb (open hollow well shaft with visible water inside!)
    r_in = 0.34
    r_core_out = 0.44
    z_well_bot = apron_h - 0.01
    z_well_top = 0.72
    segs = 20

    # Hollow annular mortar cylinder core (outer cylinder + inner dark well shaft wall!)
    v_ob, v_ot, v_ib, v_it = [], [], [], []
    for k in range(segs):
        a = 2.0 * math.pi * k / float(segs)
        ca, sa = math.cos(a), math.sin(a)
        v_ob.append(bm_mortar.verts.new(Vector((ca * r_core_out, sa * r_core_out, z_well_bot))))
        v_ot.append(bm_mortar.verts.new(Vector((ca * r_core_out, sa * r_core_out, z_well_top))))
        v_ib.append(bm_mortar.verts.new(Vector((ca * r_in, sa * r_in, z_well_bot + 0.05))))
        v_it.append(bm_mortar.verts.new(Vector((ca * r_in, sa * r_in, z_well_top))))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_mortar.faces.new((v_ob[k], v_ob[nk], v_ot[nk], v_ot[k]))
        bm_mortar.faces.new((v_it[k], v_it[nk], v_ib[nk], v_ib[k]))
        bm_mortar.faces.new((v_ot[k], v_ot[nk], v_it[nk], v_it[k]))
    bm_mortar.faces.new(list(reversed(v_ob)))
    bm_mortar.faces.new(v_ib)

    # 5 Staggered Courses of Hand-Laid Protruding Fieldstones wrapping exterior of well curb!
    n_courses = 5
    c_h = (z_well_top - z_well_bot - 0.02) / float(n_courses)
    for ci in range(n_courses):
        n_st = 12
        zc = z_well_bot + 0.01 + (ci + 0.5) * c_h
        for si in range(n_st):
            a = 2.0 * math.pi * (si + (0.5 if ci % 2 == 1 else 0.0)) / float(n_st)
            st_r = r_core_out - 0.015 + rng.uniform(-0.006, 0.012)
            st_arc = (2.0 * math.pi * r_core_out / float(n_st)) * rng.uniform(0.88, 0.98)
            st_d = rng.uniform(0.088, 0.112)
            st_h = c_h * rng.uniform(0.86, 0.96)
            tbm = bm_stone_a if ((ci + si) % 2 == 0) else bm_stone_b
            bm_add_chamfer_box(
                tbm,
                Vector((math.cos(a) * st_r, math.sin(a) * st_r, zc)),
                (st_d, st_arc, st_h),
                Matrix.Rotation(a, 3, "Z") @ rot_deg(rng.uniform(-2, 2), rng.uniform(-2, 2), 0),
                bevel=0.014,
            )

    # Ring of 10 Sculpted Overhanging Limestone Coping Capstones crowning the well rim (z = 0.71..0.81)!
    n_cap = 10
    for ki in range(n_cap):
        a = 2.0 * math.pi * ki / float(n_cap)
        r_mid = 0.415
        cap_w = (2.0 * math.pi * r_mid / float(n_cap)) * 0.95
        bm_add_chamfer_box(
            bm_coping,
            Vector((math.cos(a) * r_mid, math.sin(a) * r_mid, z_well_top + 0.045)),
            (0.195, cap_w, 0.095),
            Matrix.Rotation(a, 3, "Z"),
            bevel=0.016,
        )

    # 3. Visible Dark Reflective Water Surface + Subtle Concentric Ripples inside Well Shaft (z = 0.56)!
    z_water = 0.56
    bm_add_cyl_between(bm_water, Vector((0, 0, z_water - 0.03)), Vector((0, 0, z_water)), r_in * 1.02, r_in * 1.02, segs=20, cap=True)
    # Crisp raised subtle water ripples where bucket drips
    for r_rip in (0.11, 0.21):
        rpts = [Vector((math.cos(2.0 * math.pi * k / 16.0) * r_rip, math.sin(2.0 * math.pi * k / 16.0) * r_rip, z_water + 0.007)) for k in range(17)]
        loft_tube(bm_ripple, rpts, [0.009] * len(rpts), segs=5, cap_start=False, cap_end=False)

    # 4. Two Sturdy Vertical Oak Support Posts with Iron Base Straps & Diagonal Knee-Braces!
    # Elevated eave height (z_eave = 1.78) keeps the windlass, coiled hemp rope, and suspended bucket
    # brightly lit and completely visible beneath the canopy from all 4 angles!
    post_x = 0.455
    z_eave = 1.78
    z_peak = 2.24
    for sx in (-1.0, 1.0):
        px = sx * post_x
        # Stone plinth socket anchoring post cleanly to apron
        bm_add_chamfer_box(bm_coping, Vector((px, 0.0, 0.14)), (0.17, 0.18, 0.17), bevel=0.016)
        # Main vertical chamfered oak post rising from apron through curb rim up to roof tie-beam
        bm_add_chamfer_box(bm_oak, Vector((px, 0.0, 0.5 * (apron_h + z_eave + 0.05))), (0.115, 0.115, (z_eave + 0.05) - apron_h), bevel=0.010)
        # Forged iron mounting collar bands binding post to stone curb
        for bz in (0.58, 0.77):
            bm_add_chamfer_box(bm_iron, Vector((px, 0.0, bz)), (0.132, 0.132, 0.032), bevel=0.004)
        # Cross tie-beam spanning Y at eave level + diagonal knee-braces supporting roof overhang!
        bm_add_chamfer_box(bm_oak, Vector((px, 0.0, z_eave - 0.03)), (0.095, 0.80, 0.088), bevel=0.008)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((px, 0.0, z_eave - 0.34)), Vector((px, sy * 0.31, z_eave - 0.04)), 0.060, 0.062)
        # Inward diagonal knee-brace supporting central longitudinal ridge beam!
        bm_add_beam_between(bm_oak, Vector((px, 0.0, z_eave - 0.30)), Vector((px - sx * 0.22, 0.0, z_eave + 0.04)), 0.058, 0.062)
        # Miniature gable king-post & pitched timber rafters at each end
        bm_add_beam_between(bm_oak, Vector((px, 0.0, z_eave - 0.02)), Vector((px, 0.0, z_peak - 0.02)), 0.058, 0.068)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((px, sy * 0.37, z_eave - 0.02)), Vector((px, 0.0, z_peak - 0.02)), 0.054, 0.064)

    # Longitudinal eave purlins & top ridge purlin linking the two posts
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((0.0, sy * 0.35, z_eave - 0.01)), (post_x * 2.0 + 0.28, 0.068, 0.072), bevel=0.007)
    bm_add_chamfer_box(bm_oak, Vector((0.0, 0.0, z_peak - 0.02)), (post_x * 2.0 + 0.28, 0.068, 0.072), bevel=0.007)

    # 5. Pitched Miniature Slate-Shingle Canopy Roof (ridge along X, H ~2.25) with slender ridge tiles!
    bm_ridge_discard = bmesh.new()
    add_pitched_shingled_roof(
        bm_slate_a,
        bm_slate_b,
        bm_ridge_discard,
        bm_oak,
        cx=0.0,
        cy=0.0,
        half_len_x=post_x + 0.06,
        half_span_y=0.37,
        z_eave=z_eave - 0.04,
        z_peak=z_peak - 0.04,
        overhang_x=0.14,
        overhang_y=0.14,
        courses=5,
        shingles_per_row=7,
        shingle_thick=0.022,
        seed=602,
    )
    bm_ridge_discard.free()
    # Delicate scaled saddle ridge cap tiles proportioned specifically for the miniature well canopy!
    dx_can = post_x + 0.06 + 0.14
    n_wr = 7
    wr_step = (dx_can * 2.04) / float(n_wr)
    for ri in range(n_wr):
        rx_p = -dx_can * 1.02 + (ri + 0.5) * wr_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((rx_p, 0.0, (z_peak - 0.04) + 0.055 + 0.045 + 0.004 * (ri % 2))),
            (wr_step * 0.96, 0.135, 0.068),
            Matrix.Rotation(rng.uniform(-0.02, 0.02), 3, "Y"),
            bevel=0.018,
        )

    # 6. Wooden Crank Windlass with Coiled Hemp Rope & Suspended Oak Water Bucket!
    z_wind = 1.32
    # Horizontal oak windlass drum + iron axle rod + journal brackets on both posts
    bm_add_cyl_between(bm_oak, Vector((-post_x + 0.07, 0.0, z_wind)), Vector((post_x - 0.07, 0.0, z_wind)), 0.074, 0.074, segs=10)
    bm_add_cyl_between(bm_iron, Vector((-post_x - 0.08, 0.0, z_wind)), Vector((post_x + 0.16, 0.0, z_wind)), 0.024, 0.024, segs=8)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_iron, Vector((sx * (post_x - 0.072), 0.0, z_wind)), (0.046, 0.100, 0.100), bevel=0.006)
        bm_add_cyl_between(bm_iron, Vector((sx * (post_x - 0.11), 0.0, z_wind)), Vector((sx * (post_x - 0.078), 0.0, z_wind)), 0.084, 0.084, segs=10)

    # Prominent S-shaped forged iron crank handle + turned oak hand grip on +X side!
    cx0 = post_x + 0.15
    bm_add_beam_between(bm_iron, Vector((cx0, 0.0, z_wind)), Vector((cx0, -0.17, z_wind + 0.12)), 0.028, 0.026)
    bm_add_cyl_between(bm_oak, Vector((cx0, -0.17, z_wind + 0.12)), Vector((cx0 + 0.16, -0.17, z_wind + 0.12)), 0.026, 0.024, segs=8)
    bm_add_cyl_between(bm_iron, Vector((cx0 - 0.01, -0.17, z_wind + 0.12)), Vector((cx0 + 0.175, -0.17, z_wind + 0.12)), 0.014, 0.014, segs=6)

    # Thick coiled hemp rope wrapped 7 turns around windlass barrel + taut drop line!
    n_turns = 7
    r_coil = 0.090
    coil_pts = []
    for k in range(n_turns * 12 + 1):
        t = k / float(n_turns * 12)
        ang = t * n_turns * 2.0 * math.pi
        rx = -0.20 + t * 0.40
        coil_pts.append(Vector((rx, math.cos(ang) * r_coil, z_wind + math.sin(ang) * r_coil)))
    loft_tube(bm_rope, coil_pts, [0.018] * len(coil_pts), segs=6)

    # Vertical hemp rope hanging cleanly from center of windlass down to bucket bail!
    buck_z_bot = 0.86
    buck_h = 0.21
    buck_top_z = buck_z_bot + buck_h
    bail_top_z = buck_top_z + 0.095
    drop_pts = [
        Vector((0.0, -r_coil * 0.85, z_wind - 0.02)),
        Vector((0.0, -0.025, z_wind - 0.10)),
        Vector((0.0, 0.0, bail_top_z)),
    ]
    loft_tube(bm_rope, drop_pts, [0.016, 0.015, 0.016], segs=6)
    # Rope knot around iron bail apex
    bm_add_chamfer_box(bm_rope, Vector((0.0, 0.0, bail_top_z + 0.008)), (0.048, 0.048, 0.042), bevel=0.015)

    # Suspended Tapered Oak Water Bucket (visible right above well rim at z = 0.84..1.05!)
    def add_oak_bucket(c_bot, r_bot=0.095, r_top=0.125, h=0.21, has_water=True, has_bail=True):
        cb = Vector(c_bot)
        b_segs = 12
        rb_o = [bm_bucket.verts.new(cb + Vector((math.cos(2.0 * math.pi * k / b_segs) * r_bot, math.sin(2.0 * math.pi * k / b_segs) * r_bot, 0.0))) for k in range(b_segs)]
        rt_o = [bm_bucket.verts.new(cb + Vector((math.cos(2.0 * math.pi * k / b_segs) * r_top, math.sin(2.0 * math.pi * k / b_segs) * r_top, h))) for k in range(b_segs)]
        rt_i = [bm_bucket.verts.new(cb + Vector((math.cos(2.0 * math.pi * k / b_segs) * (r_top - 0.018), math.sin(2.0 * math.pi * k / b_segs) * (r_top - 0.018), h))) for k in range(b_segs)]
        rb_i = [bm_bucket.verts.new(cb + Vector((math.cos(2.0 * math.pi * k / b_segs) * (r_bot - 0.016), math.sin(2.0 * math.pi * k / b_segs) * (r_bot - 0.016), 0.025))) for k in range(b_segs)]
        for k in range(b_segs):
            nk = (k + 1) % b_segs
            bm_bucket.faces.new((rb_o[k], rb_o[nk], rt_o[nk], rt_o[k]))
            bm_bucket.faces.new((rt_o[k], rt_o[nk], rt_i[nk], rt_i[k]))
            bm_bucket.faces.new((rt_i[k], rt_i[nk], rb_i[nk], rb_i[k]))
        bm_bucket.faces.new(list(reversed(rb_o)))
        bm_bucket.faces.new(rb_i)
        if has_water:
            bm_add_cyl_between(bm_water, cb + Vector((0, 0, h - 0.045)), cb + Vector((0, 0, h - 0.028)), r_top - 0.016, r_top - 0.016, segs=b_segs, cap=True)
        # 2 proud forged iron hoops
        for hf in (0.24, 0.78):
            hr = r_bot + (r_top - r_bot) * hf + 0.008
            bm_add_cyl_between(bm_iron, cb + Vector((0, 0, h * hf - 0.010)), cb + Vector((0, 0, h * hf + 0.010)), hr, hr, segs=b_segs, cap=False)
        if has_bail:
            bail_pts = []
            for bk in range(9):
                ba = math.pi * (bk / 8.0)
                bail_pts.append(cb + Vector((math.cos(ba) * (r_top + 0.008), 0.0, h + math.sin(ba) * 0.095)))
            loft_tube(bm_iron, bail_pts, [0.009] * len(bail_pts), segs=5)

    add_oak_bucket(Vector((0.0, 0.0, buck_z_bot)), r_bot=0.098, r_top=0.130, h=buck_h, has_water=True, has_bail=True)

    # 7. Mossy Carved Stone Watering Trough + Extra Oak Bucket beside Well on Apron!
    tr_c = Vector((0.30, -0.56, apron_h))
    tr_rm = rot_deg(0, 0, 26.0)
    tr_w, tr_d, tr_h = 0.44, 0.25, 0.22
    # Hollow carved stone trough (base + 4 thick walls + water inside)
    bm_add_chamfer_box(bm_stone_a, tr_c + Vector((0, 0, 0.04)), (tr_w, tr_d, 0.08), tr_rm, bevel=0.014)
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_coping, tr_c + (tr_rm @ Vector((0, sy * (tr_d * 0.5 - 0.032), tr_h * 0.55))), (tr_w, 0.064, tr_h * 0.90), tr_rm, bevel=0.012)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_coping, tr_c + (tr_rm @ Vector((sx * (tr_w * 0.5 - 0.032), 0, tr_h * 0.55))), (0.064, tr_d - 0.08, tr_h * 0.90), tr_rm, bevel=0.012)
    bm_add_chamfer_box(bm_water, tr_c + Vector((0, 0, tr_h - 0.045)), (tr_w - 0.11, tr_d - 0.11, 0.035), tr_rm, bevel=0.004)
    # Moss clinging to damp trough & well curb base
    for mx, my, mz, mw in [
        (0.48, -0.48, apron_h + 0.04, 0.14),
        (-0.36, -0.34, apron_h + 0.04, 0.18),
        (0.28, 0.42, apron_h + 0.04, 0.19),
        (-0.26, 0.42, apron_h + 0.14, 0.14),
    ]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, mz)), (mw, mw * 0.78, 0.068), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.025)

    # Extra standing oak bucket on front-left of apron
    add_oak_bucket(Vector((-0.44, -0.44, apron_h + 0.01)), r_bot=0.095, r_top=0.122, h=0.20, has_water=True, has_bail=False)

    parts = [
        ("Well_Apron", bm_apron, mat_apron, False),
        ("Well_StoneA", bm_stone_a, mat_stone_a, False),
        ("Well_StoneB", bm_stone_b, mat_stone_b, False),
        ("Well_Coping", bm_coping, mat_coping, False),
        ("Well_Mortar", bm_mortar, mat_mortar, False),
        ("Well_Water", bm_water, mat_water, True),
        ("Well_Ripple", bm_ripple, mat_ripple, True),
        ("Well_Oak", bm_oak, mat_oak, False),
        ("Well_BucketWood", bm_bucket, mat_bucket, False),
        ("Well_SlateA", bm_slate_a, mat_slate_a, False),
        ("Well_SlateB", bm_slate_b, mat_slate_b, False),
        ("Well_Ridge", bm_ridge, mat_ridge, False),
        ("Well_Iron", bm_iron, mat_iron, True),
        ("Well_HempRope", bm_rope, mat_rope, True),
        ("Well_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_stone_well", objs, mobile_target_tris=9500)


# ===========================================================================
# 3. TERRAIN_CITY_WALL — Valfoix Modular City Wall (~4.0 x 1.2, H ~2.9)
# ===========================================================================

def build_terrain_city_wall():
    clear_scene()
    rng = random.Random(703)
    objs = []

    # EXACT Valfoix limestone palette matching terrain_city_gate!
    mat_limestone = make_pbr_mat("Wall_Limestone", "#958b7b", roughness=0.84, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Wall_StoneDark", "#807768", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Wall_Quoin", "#a69c8b", roughness=0.80, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Wall_Oak", "#4d3826", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Wall_Iron", "#2b2d33", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_flame = make_pbr_mat("Wall_TorchFlame", "#ffaa22", roughness=0.25, emission_hex="#ff9918", emission_strength=3.6, mobile_mat_type=3)
    mat_flame_core = make_pbr_mat("Wall_FlameCore", "#ffea70", roughness=0.20, emission_hex="#ffde55", emission_strength=4.2, mobile_mat_type=3)
    mat_crimson = make_pbr_mat("Wall_BannerRed", "#8e2323", roughness=0.82, mobile_mat_type=0)
    mat_gold = make_pbr_mat("Wall_BannerGold", "#dba83b", roughness=0.74, mobile_mat_type=0)
    mat_slit = make_pbr_mat("Wall_SlitDark", "#1d1b1a", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Wall_Moss", "#4c6234", roughness=0.88, mobile_mat_type=0)

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_quoin = bmesh.new()
    bm_oak = bmesh.new()
    bm_iron = bmesh.new()
    bm_flame = bmesh.new()
    bm_flame_core = bmesh.new()
    bm_crimson = bmesh.new()
    bm_gold = bmesh.new()
    bm_slit = bmesh.new()
    bm_moss = bmesh.new()

    # Dimensions: Total X = 4.00 (-2.00..+2.00), Total Y ~1.22 (-0.54..+0.68), Total Z ~2.92!
    hx = 1.98
    y_front = -0.50
    y_back = 0.36       # stone core thickness = 0.86; rear corbeled timber walkway extends to y=+0.66 -> total Y ~1.20!
    cy_wall = 0.5 * (y_front + y_back)
    hy_wall = 0.5 * (y_back - y_front)

    z_foot = 0.36
    z_deck = 2.38
    z_breast = 2.58
    z_merlon_top = 2.92

    # 1. Stepped Limestone Footing Base (Z = 0.0..0.36)
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, cy_wall, 0.11)), (hx * 2.0 + 0.04, hy_wall * 2.0 + 0.16, 0.22), bevel=0.026)
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, cy_wall, 0.29)), (hx * 2.0 + 0.02, hy_wall * 2.0 + 0.09, 0.16), bevel=0.020)
    # Subtle moss tufts tucked along damp footing edge
    for mx in (-1.42, 0.48, 1.56):
        bm_add_chamfer_box(bm_moss, Vector((mx, y_front - 0.09, 0.045)), (0.28, 0.14, 0.085), rot_deg(0, 0, rng.uniform(-12, 12)), bevel=0.030)

    # 2. Main Limestone Curtain Rampart Shaft (Z = 0.36..2.38)
    bm_add_chamfer_box(bm_stone, Vector((0.0, cy_wall, 0.5 * (z_foot + z_deck))), (hx * 2.0, hy_wall * 2.0, z_deck - z_foot), bevel=0.016)
    # Mid-height horizontal limestone belt molding
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, cy_wall, 1.32)), (hx * 2.0 + 0.03, hy_wall * 2.0 + 0.07, 0.095), bevel=0.014)

    # Dressed Alternating Limestone Quoins wrapping BOTH ends (-X and +X)!
    add_corner_quoins(bm_quoin, 0.0, cy_wall, hx, hy_wall, z_foot + 0.02, z_deck - 0.14, courses=8, q_len=0.28, q_short=0.14, q_thick=0.028, rng=rng)

    # Scattered subtle protruding ashlar relief stones on outer (-Y) and inner (+Y) walls
    add_rustic_wall_stones(bm_quoin, Vector((0.0, y_front, 1.38)), Vector((0, -1, 0)), Vector((1, 0, 0)), 3.30, z_foot + 0.10, z_deck - 0.26, count=20, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((0.0, y_back, 1.38)), Vector((0, 1, 0)), Vector((1, 0, 0)), 3.30, z_foot + 0.10, z_deck - 0.38, count=18, depth=0.024, rng=rng)

    # 3. Upper Corbeled Machicolation Stringcourse + 4 Crisp Merlons with Stone Capstones!
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, y_front - 0.045, z_deck - 0.06)), (hx * 2.0 + 0.04, 0.15, 0.12), bevel=0.015)
    # 11 carved limestone corbels rhythmically supporting the outer battlement overhang!
    for ci in range(11):
        mx = -1.75 + ci * 0.35
        bm_add_chamfer_box(bm_stone_d, Vector((mx, y_front - 0.045, z_deck - 0.19)), (0.12, 0.13, 0.15), bevel=0.012)

    # Paved limestone wall-walk deck slab on top of main wall (Z = 2.34..2.40, flush to rear edge!)
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, cy_wall + 0.08, z_deck - 0.01)), (hx * 2.0 - 0.02, hy_wall * 1.84, 0.065), bevel=0.008)

    # Stone rainwater drainage weep-spouts projecting subtly under the outer stringcourse
    for sp_x in (-1.00, 1.00):
        bm_add_chamfer_box(bm_quoin, Vector((sp_x, y_front - 0.13, z_deck - 0.06)), (0.11, 0.16, 0.085), bevel=0.012)

    # Front parapet breastwork (Z = 2.38..2.58)
    par_y = y_front + 0.09
    bm_add_chamfer_box(bm_stone, Vector((0.0, par_y, 0.5 * (z_deck + z_breast))), (hx * 2.0, 0.26, z_breast - z_deck), bevel=0.012)
    # 4 Crisp Crenellated Merlons with Overhanging Chamfered Capstones (x = -1.50, -0.50, +0.50, +1.50)!
    merlon_h = (z_merlon_top - 0.06) - z_breast
    merlon_zc = z_breast + merlon_h * 0.5
    for mx in (-1.50, -0.50, 0.50, 1.50):
        bm_add_chamfer_box(bm_stone, Vector((mx, par_y, merlon_zc)), (0.56, 0.26, merlon_h), bevel=0.012)
        bm_add_chamfer_box(bm_quoin, Vector((mx, par_y, z_merlon_top - 0.032)), (0.63, 0.33, 0.075), bevel=0.016)
        # Decorative narrow arrow-loop notch in middle merlons
        if abs(mx) < 1.0:
            bm_add_chamfer_box(bm_slit, Vector((mx, par_y - 0.132, merlon_zc + 0.01)), (0.048, 0.018, 0.18), bevel=0.0)

    # 4. Recessed Arrow-Slit Cross-Embrasures on Outer (-Y) Wall Face!
    for sx_slit in (-1.28, 1.38):
        spt = Vector((sx_slit, y_front, 1.66))
        bm_add_chamfer_box(bm_quoin, spt + Vector((0, -0.018, 0)), (0.22, 0.055, 0.56), bevel=0.010)
        bm_add_chamfer_box(bm_slit, spt + Vector((0, -0.044, 0)), (0.055, 0.018, 0.45), bevel=0.0)
        bm_add_chamfer_box(bm_slit, spt + Vector((0, -0.044, 0.05)), (0.155, 0.018, 0.046), bevel=0.0)

    # 5. Rear Timber Parapet Walkway Supported on Stone Corbels & Oak Braces (+Y inner side)!
    # Positioned slightly stepped down (walk_z = 2.28) with handrail top at 2.75 (cleanly BELOW the 2.92 merlons!)
    walk_z = z_deck - 0.10
    walk_y_outer = y_back + 0.32  # y = +0.68 -> total wall+walkway depth = 1.22!
    # 6 heavy carved limestone corbels + angled oak diagonal struts
    for cx_b in (-1.65, -0.99, -0.33, 0.33, 0.99, 1.65):
        bm_add_chamfer_box(bm_stone_d, Vector((cx_b, y_back + 0.14, walk_z - 0.13)), (0.14, 0.34, 0.18), bevel=0.014)
        bm_add_beam_between(bm_oak, Vector((cx_b, y_back, walk_z - 0.42)), Vector((cx_b, walk_y_outer - 0.04, walk_z - 0.05)), 0.070, 0.072)
    # 4 Longitudinal Oak Walkway Planks seated flush against the masonry (zero slit gap!)
    for pi in range(4):
        py = y_back - 0.03 + pi * 0.112
        bm_add_chamfer_box(bm_oak, Vector((0.0, py, walk_z)), (hx * 2.0 - 0.02, 0.106, 0.060), bevel=0.006)
    # Sturdy Rear Oak Safety Railing Posts + Double Handrails (cleanly below front crenellations!)
    rail_y = walk_y_outer - 0.02
    for rx in (-1.82, -0.91, 0.0, 0.91, 1.82):
        bm_add_chamfer_box(bm_oak, Vector((rx, rail_y, walk_z + 0.24)), (0.068, 0.068, 0.48), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((0.0, rail_y, walk_z + 0.47)), (hx * 2.0 - 0.02, 0.078, 0.064), bevel=0.008)
    bm_add_chamfer_box(bm_oak, Vector((0.0, rail_y, walk_z + 0.24)), (hx * 2.0 - 0.02, 0.052, 0.048), bevel=0.006)

    # Small weathered oak arrow barrel resting neatly on the inner rampart walkway
    add_wooden_barrel(bm_oak, bm_iron, None, Vector((-1.32, y_back + 0.06, walk_z + 0.030)), radius=0.14, height=0.34)

    # 6. Hanging Crimson-and-Gold Occitan Banner on Outer Face (-Y)!
    add_occitan_banner(bm_iron, bm_crimson, bm_gold, bx=-0.26, wall_y=y_front, z_bar=2.14, b_len=1.22, b_half_w=0.30)

    # 7. Glowing Forged-Iron Wall-Torch Sconce (#ff9918, mobile_mat_type=3) on Outer Face (-Y)!
    add_wall_torch_sconce(bm_iron, bm_flame, bm_flame_core, Vector((0.68, y_front - 0.01, 1.66)), Vector((0, -1, 0)), scale=1.08)

    parts = [
        ("Wall_Limestone", bm_stone, mat_limestone, False),
        ("Wall_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Wall_Quoins", bm_quoin, mat_quoin, False),
        ("Wall_Oak", bm_oak, mat_oak, False),
        ("Wall_Iron", bm_iron, mat_iron, True),
        ("Wall_Flame", bm_flame, mat_flame, True),
        ("Wall_FlameCore", bm_flame_core, mat_flame_core, True),
        ("Wall_BannerCrimson", bm_crimson, mat_crimson, True),
        ("Wall_BannerGold", bm_gold, mat_gold, False),
        ("Wall_Slits", bm_slit, mat_slit, False),
        ("Wall_Moss", bm_moss, mat_moss, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_city_wall", objs, mobile_target_tris=9500)


# ===========================================================================
# 4. TERRAIN_BOULDER_OUTCROP — Alpine Limestone Crag & Sheepfold (~3.0 x 2.2, H ~2.1)
# ===========================================================================

def add_limestone_crag_tier(name, base_xy, z_bot, z_top, rx_bot, ry_bot, rx_top, ry_top, mat, yaw_deg=0.0, top_tilt=(0.0, 0.0), seed=1, segs=9):
    """
    Sculpt a true tabular/chiseled Pyrenean karst limestone cliff block:
    - Broad, firmly planted base widening smoothly downward (ZERO pinched bulbous waists!)
    - Steep angular vertical fracture facets with subtle horizontal geological strata steps
    - Chiseled, slightly sloped rocky plateau top ideal for alpine grass ledges & scrub pines!
    """
    rng = random.Random(seed)
    bm = bmesh.new()

    # Pre-generate irregular angular polygon profile (crisp chiseled faces, NOT a smooth circle)
    angles = []
    rad_jitter = []
    for k in range(segs):
        a = (2.0 * math.pi * k / float(segs)) + rng.uniform(-0.18, 0.18)
        angles.append(a)
        rad_jitter.append(rng.uniform(0.78, 1.22))

    # 5 vertical strata stations from z_bot to z_top with crisp sedimentary rock ledges
    z_fracs = [0.0, 0.28, 0.60, 0.86, 1.0]
    r_prof =  [1.06, 0.96, 0.92, 0.84, 0.70]
    v_rings = []
    h = z_top - z_bot
    tx, ty = top_tilt

    for ri, (zf, rf) in enumerate(zip(z_fracs, r_prof)):
        ring = []
        # Blend smoothly from bottom radii to top radii + horizontal strata jag
        cur_rx = (rx_bot + (rx_top - rx_bot) * (zf ** 0.85)) * rf
        cur_ry = (ry_bot + (ry_top - ry_bot) * (zf ** 0.85)) * rf
        strata_shift_x = rng.uniform(-0.04, 0.04) * (1.0 - abs(zf - 0.5))
        strata_shift_y = rng.uniform(-0.04, 0.04) * (1.0 - abs(zf - 0.5))
        for k in range(segs):
            a = angles[k]
            # Slight per-tier crack offset along vertical joint lines
            j = rad_jitter[k] * rng.uniform(0.92, 1.08)
            px = math.cos(a) * cur_rx * j + strata_shift_x
            py = math.sin(a) * cur_ry * j + strata_shift_y
            # Top ring slopes slightly along karst bedding plane for authentic alpine cliff look
            tilt_z = (px * tx + py * ty) * (zf ** 1.2)
            pz = z_bot + h * zf + tilt_z + (rng.uniform(-0.035, 0.035) * h if 0 < ri < len(z_fracs) - 1 else 0.0)
            if ri == 0:
                pz = z_bot
            ring.append(bm.verts.new(Vector((px, py, pz))))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # Cap bottom flat; cap top with a slightly raised angular summit vertex for crisp faceted ridge!
    bm.faces.new(list(reversed(v_rings[0])))
    top_ring = v_rings[-1]
    top_center = sum((v.co for v in top_ring), Vector()) / float(len(top_ring))
    v_peak = bm.verts.new(top_center + Vector((rng.uniform(-0.05, 0.05) * rx_top, rng.uniform(-0.05, 0.05) * ry_top, h * 0.08)))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((top_ring[k], top_ring[nk], v_peak))

    rm = rot_deg(0, 0, yaw_deg).to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector((base_xy[0], base_xy[1], 0.0))) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def _add_wildflower_tuft(bm_grass, bm_flower, pos, seed=1, scale=1.0):
    """Add a 3D alpine grass tuft crowned with crisp faceted highland wildflower blossoms."""
    rng = random.Random(seed)
    c = Vector(pos)
    add_grass_tuft(bm_grass, c, height=0.14 * scale, spread=0.095 * scale, blades=6, seed=seed)
    for fi in range(3):
        a = rng.uniform(0.0, 2.0 * math.pi)
        r = rng.uniform(0.025, 0.075) * scale
        fh = rng.uniform(0.10, 0.16) * scale
        fp = c + Vector((math.cos(a) * r, math.sin(a) * r, fh))
        bm_add_chamfer_box(bm_flower, fp, (0.042 * scale, 0.042 * scale, 0.028 * scale), rot_deg(rng.uniform(-18, 18), rng.uniform(-18, 18), rng.uniform(0, 90)), bevel=0.010 * scale)


def build_terrain_boulder_outcrop():
    clear_scene()
    rng = random.Random(804)
    objs = []

    # Pyrenean Grey-White Karst Limestone & Alpine Pasture Palette!
    mat_earth = make_pbr_mat("Crag_Earth", "#4e4334", roughness=0.90, mobile_mat_type=0)
    mat_turf = make_pbr_mat("Crag_AlpineTurf", "#536e36", roughness=0.86, mobile_mat_type=0)
    mat_moss_d = make_pbr_mat("Crag_DarkMoss", "#374f28", roughness=0.88, mobile_mat_type=0)
    mat_rock_hi = make_pbr_mat("Crag_LimestonePale", "#a6a8a5", roughness=0.82, mobile_mat_type=0)
    mat_rock_mid = make_pbr_mat("Crag_LimestoneMid", "#888c8d", roughness=0.84, mobile_mat_type=0)
    mat_rock_d = make_pbr_mat("Crag_LimestoneDark", "#696e72", roughness=0.86, mobile_mat_type=0)
    mat_wall_a = make_pbr_mat("Crag_WallStoneA", "#86847d", roughness=0.85, mobile_mat_type=0)
    mat_wall_b = make_pbr_mat("Crag_WallStoneB", "#6f6e68", roughness=0.87, mobile_mat_type=0)
    mat_wall_c = make_pbr_mat("Crag_WallStoneC", "#9a978e", roughness=0.83, mobile_mat_type=0)
    mat_wood = make_pbr_mat("Crag_GateWood", "#5d442e", roughness=0.85, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Crag_Iron", "#2d3036", metallic=0.78, roughness=0.40, mobile_mat_type=1)
    mat_bark = make_pbr_mat("Crag_PineBark", "#4a3625", roughness=0.88, mobile_mat_type=0)
    mat_pine_d = make_pbr_mat("Crag_PineDark", "#253b24", roughness=0.84, mobile_mat_type=0)
    mat_pine_m = make_pbr_mat("Crag_PineMid", "#304d2c", roughness=0.82, mobile_mat_type=0)
    mat_pine_hi = make_pbr_mat("Crag_PineHi", "#406137", roughness=0.80, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Crag_Grass", "#547635", roughness=0.84, mobile_mat_type=0)
    mat_fl_white = make_pbr_mat("Crag_Edelweiss", "#ebe6d8", roughness=0.72, mobile_mat_type=0)
    mat_fl_gold = make_pbr_mat("Crag_Buttercup", "#e4bc3b", roughness=0.72, mobile_mat_type=0)
    mat_fl_blue = make_pbr_mat("Crag_Gentian", "#566fc4", roughness=0.72, mobile_mat_type=0)
    mat_hay = make_pbr_mat("Crag_Hay", "#bfa04c", roughness=0.86, mobile_mat_type=0)

    # 1. Organic Earth & Alpine Turf Base Patch (~3.0 x 2.2 footprint, cleanly grounded at Z = 0)
    objs.append(add_ground_turf_pad("Crag_EarthBase", (0.0, 0.0, 0.0), rx=1.48, ry=1.08, height=0.080, mat=mat_earth, seed=81))
    objs.append(add_moss_cap("Crag_TurfLeft", (-0.64, -0.34, 0.055), 0.76, 0.58, 0.052, mat_turf, seed=82, rot_z=14))
    objs.append(add_moss_cap("Crag_TurfRight", (0.58, 0.06, 0.052), 0.70, 0.56, 0.048, mat_turf, seed=83, rot_z=-24))
    objs.append(add_moss_cap("Crag_TurfRear", (-0.22, 0.56, 0.055), 0.68, 0.46, 0.050, mat_turf, seed=84, rot_z=38))

    # 2. Stepped Pyrenean Grey-White Tabular Limestone Crag Outcrop (H ~2.08!)
    # Every tier widens solidly down to Z=0 or nests deeply into the tier below — crisp fractured alpine cliffs!
    # Tier 1: Wide interlocking basal karst ledges (grounded solidly at Z=0!)
    objs.append(add_limestone_crag_tier("Crag_ButtressSW", (-0.68, -0.38), 0.0, 0.56, 0.56, 0.44, 0.44, 0.34, mat_rock_hi, yaw_deg=18, top_tilt=(-0.12, -0.14), seed=810, segs=8))
    objs.append(add_limestone_crag_tier("Crag_ButtressW", (-0.84, 0.22), 0.0, 0.92, 0.58, 0.52, 0.44, 0.40, mat_rock_mid, yaw_deg=-24, top_tilt=(-0.15, 0.08), seed=811, segs=9))
    objs.append(add_limestone_crag_tier("Crag_ButtressE", (0.24, 0.42), 0.0, 0.78, 0.48, 0.44, 0.38, 0.34, mat_rock_hi, yaw_deg=32, top_tilt=(0.14, 0.06), seed=812, segs=8))
    objs.append(add_limestone_crag_tier("Crag_CoreMassif", (-0.32, 0.28), 0.0, 1.38, 0.78, 0.66, 0.54, 0.46, mat_rock_d, yaw_deg=12, top_tilt=(-0.08, 0.10), seed=813, segs=10))

    # Tier 2: Mid-elevation stepped fractured limestone terrace rising cleanly out of CoreMassif!
    objs.append(add_limestone_crag_tier("Crag_MidStepFront", (-0.28, 0.06), 0.10, 1.12, 0.52, 0.44, 0.38, 0.32, mat_rock_hi, yaw_deg=-15, top_tilt=(0.08, -0.16), seed=814, segs=8))
    objs.append(add_limestone_crag_tier("Crag_MidStepNorth", (-0.60, 0.44), 0.15, 1.48, 0.52, 0.44, 0.36, 0.30, mat_rock_mid, yaw_deg=44, top_tilt=(-0.18, 0.12), seed=815, segs=8))

    # Tier 3: Dramatic chiseled Pyrenean summit peak & twin ridge spur rising cleanly to H ~2.08!
    objs.append(add_limestone_crag_tier("Crag_PeakSpire", (-0.36, 0.32), 0.55, 2.04, 0.52, 0.46, 0.24, 0.20, mat_rock_hi, yaw_deg=22, top_tilt=(-0.22, -0.14), seed=816, segs=8))
    objs.append(add_limestone_crag_tier("Crag_PeakRidgeE", (-0.06, 0.44), 0.45, 1.66, 0.40, 0.36, 0.22, 0.18, mat_rock_mid, yaw_deg=-32, top_tilt=(0.20, -0.10), seed=817, segs=7))

    # Angular fallen limestone scree blocks around crag foot
    for si, (sx, sy, sr, smat) in enumerate([
        (-1.18, -0.18, (0.22, 0.18, 0.22), mat_rock_hi),
        (-0.24, -0.58, (0.20, 0.16, 0.20), mat_rock_mid),
        (-1.02, 0.66, (0.24, 0.20, 0.26), mat_rock_d),
        (0.06, -0.34, (0.16, 0.13, 0.15), mat_rock_hi),
        (-0.88, -0.68, (0.17, 0.14, 0.16), mat_rock_d),
    ]):
        objs.append(add_craggy_rock(f"Crag_Scree_{si}", (sx, sy, 0.0), sr, smat, rot_deg(0, 0, rng.uniform(0, 180)), seed=820 + si, subdivs=1, strata=0.14))

    # Grassy Alpine Ledges & Dark Moss Patches sitting FLUSH on the chiseled horizontal rock shelves!
    objs.append(add_moss_cap("Crag_LedgeTurfSW", (-0.68, -0.38, 0.56), 0.34, 0.25, 0.058, mat_turf, seed=830, rot_z=18))
    objs.append(add_moss_cap("Crag_LedgeTurfW", (-0.84, 0.22, 0.91), 0.34, 0.28, 0.062, mat_turf, seed=831, rot_z=-20))
    objs.append(add_moss_cap("Crag_LedgeTurfE", (0.24, 0.42, 0.77), 0.30, 0.25, 0.058, mat_turf, seed=832, rot_z=30))
    objs.append(add_moss_cap("Crag_LedgeTurfMid", (-0.28, 0.04, 1.11), 0.28, 0.22, 0.055, mat_turf, seed=833, rot_z=-12))
    # Dark damp highland moss cushions tucked along strata crevices & cliff shoulders
    for mi, (mx, my, mz, rx, ry) in enumerate([
        (-0.56, 0.44, 1.46, 0.24, 0.18),
        (-0.08, 0.42, 1.62, 0.16, 0.13),
        (-0.96, -0.06, 0.32, 0.20, 0.15),
        (0.08, 0.14, 0.36, 0.20, 0.16),
        (-0.46, -0.46, 0.26, 0.18, 0.14),
    ]):
        objs.append(add_moss_cap(f"Crag_DarkMoss_{mi}", (mx, my, mz), rx, ry, 0.052, mat_moss_d, seed=840 + mi, rot_z=mi * 37))

    # 3. Low Curved Dry-Stone Shepherd Pen Wall (Sheepfold) wrapping East & South-East flank!
    wall_arcs = [
        [
            Vector((0.46, 0.52, 0.0)),
            Vector((0.92, 0.46, 0.0)),
            Vector((1.24, 0.16, 0.0)),
            Vector((1.26, -0.28, 0.0)),
            Vector((1.06, -0.58, 0.0)),
        ],
        [
            Vector((0.42, -0.78, 0.0)),
            Vector((0.02, -0.72, 0.0)),
            Vector((-0.30, -0.52, 0.0)),
        ],
    ]
    bm_wa, bm_wb, bm_wc = bmesh.new(), bmesh.new(), bmesh.new()
    wall_bms = [bm_wa, bm_wb, bm_wc]
    wall_mats = [mat_wall_a, mat_wall_b, mat_wall_c]

    st_idx = 0
    for arc_i, pts in enumerate(wall_arcs):
        arc_len = sum((pts[k + 1] - pts[k]).length for k in range(len(pts) - 1))

        def sample_arc(u, p_list=pts):
            sf = u * (len(p_list) - 1)
            idx = min(len(p_list) - 2, int(sf))
            lt = sf - idx
            p = p_list[idx].lerp(p_list[idx + 1], lt)
            tang = (p_list[idx + 1] - p_list[idx]).normalized()
            norm = Vector((-tang.y, tang.x, 0.0))
            return p, tang, norm

        courses = [
            (0.085, 0.150, 0.02, 0.98, max(5, int(arc_len * 5.8))),
            (0.228, 0.140, 0.04, 0.96, max(5, int(arc_len * 5.4))),
            (0.365, 0.132, 0.06, 0.94, max(4, int(arc_len * 5.0))),
            (0.492, 0.118, 0.10, 0.90, max(4, int(arc_len * 4.5))),
        ]
        for ci, (cz, ch, u0, u1, cnt) in enumerate(courses):
            for si in range(cnt):
                u = u0 + (u1 - u0) * ((si + 0.5) / float(cnt)) + rng.uniform(-0.014, 0.014)
                u = max(u0, min(u1, u))
                wp, tang, norm = sample_arc(u)
                yaw = math.atan2(tang.y, tang.x)
                sl = ((u1 - u0) * arc_len / float(cnt)) * rng.uniform(0.86, 1.06)
                sw = rng.uniform(0.24, 0.30) * (1.0 - ci * 0.05)
                sh = ch * rng.uniform(0.88, 1.10)
                sub = bmesh.new()
                bmesh.ops.create_cube(sub, size=1.0)
                bmesh.ops.bevel(sub, geom=list(sub.edges), offset=0.18, segments=1, affect="EDGES")
                for v in sub.verts:
                    v.co.x *= sl
                    v.co.y *= sw
                    v.co.z *= sh
                rm_s = Euler((math.radians(rng.uniform(-4, 4)), math.radians(rng.uniform(-4, 4)), yaw + rng.uniform(-0.08, 0.08)), "XYZ").to_matrix().to_4x4()
                off_n = norm * rng.uniform(-0.020, 0.020)
                bmesh.ops.transform(sub, matrix=Matrix.Translation(wp + off_n + Vector((0, 0, cz))) @ rm_s, verts=sub.verts)
                tbm = wall_bms[st_idx % 3]
                vmap = [tbm.verts.new(v.co) for v in sub.verts]
                for f in sub.faces:
                    tbm.faces.new([vmap[v.index] for v in f.verts])
                sub.free()
                st_idx += 1

        for mu in (0.30, 0.70):
            mp, _, _ = sample_arc(mu)
            objs.append(add_moss_cap(f"Crag_WallMoss_{arc_i}_{int(mu*10)}", (mp.x, mp.y, 0.555), 0.16, 0.12, 0.048, mat_moss_d, seed=850 + arc_i * 10 + int(mu * 10), rot_z=mu * 90))

    for bi, (tbm, smat) in enumerate(zip(wall_bms, wall_mats)):
        objs.append(make_bmesh_obj(f"Crag_SheepWall_{bi}", tbm, smat, smooth=False))

    # 4. Wooden Shepherd Gate Posts & Half-Open Split-Rail Hurdle Gate + Hay Trough inside Pen!
    bm_wood = bmesh.new()
    bm_iron = bmesh.new()
    post_r = Vector((1.00, -0.62, 0.0))
    post_l = Vector((0.46, -0.78, 0.0))
    for p_pt, tilt in [(post_r, (2, -2, 18)), (post_l, (-2, 3, -12))]:
        bm_add_chamfer_box(bm_wood, p_pt + Vector((0, 0, 0.42)), (0.11, 0.11, 0.84), rot_deg(*tilt), bevel=0.012)
        bm_add_chamfer_box(bm_iron, p_pt + Vector((0, 0, 0.78)), (0.122, 0.122, 0.032), rot_deg(*tilt), bevel=0.004)

    g_len = 0.54
    g_dir = Vector((-0.68, -0.73, 0.0)).normalized()
    g_yaw = math.atan2(g_dir.y, g_dir.x)
    g_rm = Matrix.Rotation(g_yaw, 3, "Z")
    g_mid = post_r + g_dir * (g_len * 0.52)
    for rz in (0.18, 0.40, 0.62):
        bm_add_chamfer_box(bm_wood, g_mid + Vector((0, 0, rz)), (g_len, 0.038, 0.068), g_rm, bevel=0.006)
    for su in (0.08, g_len - 0.06):
        bm_add_chamfer_box(bm_wood, post_r + g_dir * su + Vector((0, 0, 0.40)), (0.062, 0.052, 0.58), g_rm, bevel=0.006)
    bm_add_beam_between(bm_wood, post_r + g_dir * 0.08 + Vector((0, 0, 0.18)), post_r + g_dir * (g_len - 0.06) + Vector((0, 0, 0.62)), 0.042, 0.046)
    for hz in (0.20, 0.60):
        bm_add_chamfer_box(bm_iron, post_r + g_dir * 0.08 + Vector((0, 0, hz)), (0.14, 0.056, 0.034), g_rm, bevel=0.004)

    ft_c = Vector((0.76, -0.02, 0.055))
    ft_rm = rot_deg(0, 0, -28.0)
    bm_add_chamfer_box(bm_wood, ft_c + Vector((0, 0, 0.09)), (0.42, 0.22, 0.14), ft_rm, bevel=0.010)
    for sx in (-0.16, 0.16):
        bm_add_chamfer_box(bm_wood, ft_c + (ft_rm @ Vector((sx, 0, 0.04))), (0.05, 0.24, 0.09), ft_rm, bevel=0.006)
    objs.append(make_bmesh_obj("Crag_GateWood", bm_wood, mat_wood, smooth=False))
    objs.append(make_bmesh_obj("Crag_GateIron", bm_iron, mat_iron, True))
    objs.append(add_moss_cap("Crag_TroughHay", (0.76, -0.02, 0.19), 0.19, 0.11, 0.095, mat_hay, seed=860, rot_z=-28))

    # 5. Wind-Sculpted Scrub Alpine Pine Saplings positioned clearly OUTSIDE cliff walls!
    # Sapling 1: gnarled alpine pine rooted cleanly on the west grassy turf shoulder (x=-1.26, y=0.34)
    objs.extend(build_alpine_pine(
        "Crag_ScrubPineA", (-1.26, 0.34), height=1.34,
        mat_bark=mat_bark, mat_pine_dark=mat_pine_d, mat_pine_mid=mat_pine_m, mat_pine_hi=mat_pine_hi,
        lean_xy=(-0.10, -0.04), seed=871,
    ))
    # Sapling 2: hardy miniature scrub pine rooted cleanly atop the grassy eastern rock ledge (z = 0.77)!
    sp2_objs = build_alpine_pine(
        "Crag_ScrubPineB", (0.28, 0.44), height=0.96,
        mat_bark=mat_bark, mat_pine_dark=mat_pine_d, mat_pine_mid=mat_pine_m, mat_pine_hi=mat_pine_hi,
        lean_xy=(0.08, 0.04), seed=872,
    )
    for o in sp2_objs:
        for v in o.data.vertices:
            v.co.z += 0.75
        o.data.update()
    objs.extend(sp2_objs)

    # Sapling 3: low wind-bent alpine sapling rooted in the front-west meadow clearly in front of crag!
    objs.extend(build_alpine_pine(
        "Crag_ScrubPineC", (-1.04, -0.58), height=0.84,
        mat_bark=mat_bark, mat_pine_dark=mat_pine_d, mat_pine_mid=mat_pine_m, mat_pine_hi=mat_pine_hi,
        lean_xy=(-0.06, -0.06), seed=873,
    ))

    # 6. Alpine Grass Tufts, Ferns & Colorful Pyrenean Wildflower Clusters!
    bm_grass = bmesh.new()
    bm_fl_w = bmesh.new()
    bm_fl_y = bmesh.new()
    bm_fl_b = bmesh.new()

    for wi, (wx, wy, wz, bm_f, sc) in enumerate([
        (-0.84, 0.22, 0.93, bm_fl_w, 1.08),   # Edelweiss on west crag terrace!
        (-0.68, -0.38, 0.58, bm_fl_b, 1.05),  # Alpine gentian on lower front rock shelf!
        (-0.28, 0.04, 1.13, bm_fl_w, 0.98),   # High edelweiss on mid karst shelf!
        (-0.46, -0.82, 0.045, bm_fl_y, 1.12), # Buttercups in front alpine turf!
        (0.24, -0.82, 0.042, bm_fl_b, 1.08),  # Gentian beside pen gate!
        (1.18, -0.44, 0.040, bm_fl_y, 1.02),  # Buttercups outside dry-stone wall!
        (0.62, 0.52, 0.045, bm_fl_w, 0.98),   # Edelweiss beside northern pen corner!
        (0.84, 0.24, 0.048, bm_fl_y, 0.96),   # Inside sheepfold meadow!
    ]):
        _add_wildflower_tuft(bm_grass, bm_f, (wx, wy, wz), seed=880 + wi, scale=sc)

    for gi, (gx, gy, gz) in enumerate([
        (-1.26, -0.04, 0.035),
        (-0.08, -0.48, 0.045),
        (0.42, 0.12, 0.050),
        (1.06, 0.32, 0.042),
        (-0.34, 0.74, 0.042),
    ]):
        add_grass_tuft(bm_grass, (gx, gy, gz), height=0.18, spread=0.12, blades=7, seed=890 + gi)
    add_fern_cluster(bm_grass, (-0.98, -0.22, 0.05), scale=0.88, fronds=6, seed=898)
    add_fern_cluster(bm_grass, (0.38, 0.56, 0.05), scale=0.82, fronds=6, seed=899)

    objs.append(make_bmesh_obj("Crag_AlpineGrass", bm_grass, mat_grass, smooth=False))
    objs.append(make_bmesh_obj("Crag_FlowersWhite", bm_fl_w, mat_fl_white, False))
    objs.append(make_bmesh_obj("Crag_FlowersGold", bm_fl_y, mat_fl_gold, False))
    objs.append(make_bmesh_obj("Crag_FlowersBlue", bm_fl_b, mat_fl_blue, False))

    export_and_verify_terrain("terrain_boulder_outcrop", objs, mobile_target_tris=9500)


# ===========================================================================
# CLI Entrypoint (supports `-- <asset_id>` filtering!)
# ===========================================================================

BUILDERS = {
    "terrain_tavern_inn": build_terrain_tavern_inn,
    "terrain_stone_well": build_terrain_stone_well,
    "terrain_city_wall": build_terrain_city_wall,
    "terrain_boulder_outcrop": build_terrain_boulder_outcrop,
}

ALIASES = {
    "tavern": "terrain_tavern_inn",
    "inn": "terrain_tavern_inn",
    "well": "terrain_stone_well",
    "wall": "terrain_city_wall",
    "boulder": "terrain_boulder_outcrop",
    "outcrop": "terrain_boulder_outcrop",
    "crag": "terrain_boulder_outcrop",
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

    print("\n[TERRAIN TOWN & ALPINE] All requested terrain pieces built & verified!")
