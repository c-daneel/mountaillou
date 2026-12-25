"""
MONTAILLOU TABLETOP RPG — Batch 5: Valfoix Guild & Merchant Urban Buildings (Blender 5.2.1)

Builds, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for:
  1. bldg_valfoix_carters_guildhall — Wide 2.5-story half-timbered Carters' Guildhall (~3.7x3.0, H~4.1)
  2. bldg_valfoix_armorer_house     — Tall narrow 3-story jettied Armorer's Townhouse (~2.8x2.8, H~4.3)
  3. bldg_valfoix_counting_house    — Pale-sandstone Occitan Merchant Counting-House (~3.5x2.7, H~3.9)
  4. bldg_valfoix_apothecary        — Cream-and-plum Valfoix Apothecary Shop (~2.9x2.7, H~4.1)
  5. bldg_valfoix_silk_weaver       — Crimson-and-cream Silk Weaver's House with Mansard Roof (~3.2x2.7, H~4.1)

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
    add_corner_quoins,
    add_medieval_window,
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
# Clean Architectural Helpers (Zero Booleans, Zero Z-Fighting, Balanced Tris)
# ---------------------------------------------------------------------------

def bm_add_plain_box(bm, center, size, rot_mat3=None):
    """Fast 12-tri oriented box (no bevel) ideal for small shingles, dentils, balusters & mullions."""
    bm_add_chamfer_box(bm, center, size, rot_mat3=rot_mat3, bevel=0.0, segs=1)


def bm_add_multi_arch_wall(bm, x_min, x_max, y_min, y_max, z_bot, z_top, arches, arch_segs=14):
    """
    Create a watertight masonry arcade wall along X with 1 or more clean open semicircular arches.
    `arches`: sorted list of (arch_cx, arch_half_w, arch_spring_z). Zero overlapping piers!
    """
    arches = sorted(arches, key=lambda a: a[0])

    def add_pier(xa, xb):
        if xb - xa < 1e-4:
            return
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * (xa + xb), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            (xb - xa, y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )

    cur_x = x_min
    for cx, r, sp_z in arches:
        add_pier(cur_x, cx - r)
        # Spandrel quad strip over this arch
        f_in, f_out, b_in, b_out = [], [], [], []
        for i in range(arch_segs + 1):
            ang = math.pi * (i / float(arch_segs))
            ax = cx + math.cos(ang) * r
            az = sp_z + math.sin(ang) * r
            f_in.append(bm.verts.new(Vector((ax, y_min, az))))
            f_out.append(bm.verts.new(Vector((ax, y_min, z_top))))
            b_in.append(bm.verts.new(Vector((ax, y_max, az))))
            b_out.append(bm.verts.new(Vector((ax, y_max, z_top))))
        for i in range(arch_segs):
            bm.faces.new((f_in[i], f_out[i], f_out[i + 1], f_in[i + 1]))
            bm.faces.new((b_in[i + 1], b_out[i + 1], b_out[i], b_in[i]))
            bm.faces.new((f_in[i], f_in[i + 1], b_in[i + 1], b_in[i]))
            bm.faces.new((f_out[i + 1], f_out[i], b_out[i], b_out[i + 1]))
        bm.faces.new((f_in[0], b_in[0], b_out[0], f_out[0]))
        bm.faces.new((f_out[-1], b_out[-1], b_in[-1], f_in[-1]))
        cur_x = cx + r
    add_pier(cur_x, x_max)


def add_arch_voussoirs(bm_trim, arch_cx, wall_y, arch_r, arch_spring_z, count=9, depth=0.065, radial_w=0.11, normal_y=-1.0):
    """Sculpted stone voussoir wedges + proud central keystone framing a semicircular arch."""
    for i in range(count):
        ang = math.pi * ((i + 0.5) / float(count))
        is_key = (i == count // 2)
        rw = radial_w * (1.28 if is_key else 1.0)
        dp = depth * (1.30 if is_key else 1.0)
        rc = arch_r + rw * 0.48
        vx = arch_cx + math.cos(ang) * rc
        vz = arch_spring_z + math.sin(ang) * rc
        # Tangent along arch
        arc_len = (math.pi * rc / float(count)) * (0.94 if is_key else 0.86)
        rot_y = -(ang - math.pi * 0.5)
        rmat = Matrix.Rotation(rot_y, 3, "Y")
        bm_add_chamfer_box(
            bm_trim,
            Vector((vx, wall_y + normal_y * (dp * 0.42), vz)),
            (arc_len, dp, rw),
            rmat,
            bevel=0.008,
            segs=1,
        )


def add_pitched_shingled_roof_clean(
    bm_roof_a,
    bm_roof_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_len,
    half_span,
    z_eave,
    z_peak,
    ridge_axis="X",
    overhang_ridge=0.22,
    overhang_eave=0.22,
    courses=7,
    shingles_per_row=11,
    shingle_thick=0.028,
    seed=11,
):
    """
    Watertight pitched medieval roof supporting ridge along 'X' OR 'Y'!
    Uses crisp 12-tri staggered overlapping shingles to keep triangle budget clean (~2k tris).
    """
    rng = random.Random(seed)
    d_ridge = half_len + overhang_ridge
    d_eave = half_span + overhang_eave
    rise = z_peak - z_eave
    run = half_span
    slope_ang = math.atan2(rise, run)

    # Lift roof plane +0.055 so gable walls & wall-plates stay cleanly beneath sheathing
    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang_eave * (rise / run)
    slope_len = math.hypot(d_eave, z_peak - z_eave_tip)
    sheath_thick = 0.068

    def to_world(r_coord, s_coord, z_coord):
        if ridge_axis == "X":
            return Vector((cx + r_coord, cy + s_coord, z_coord))
        return Vector((cx + s_coord, cy + r_coord, z_coord))

    def slope_rot(side_sign, extra_tilt=0.0, jitter_ang=0.0):
        # Local X = along ridge, Local Y = down-slope outward, Local Z = slope normal
        if ridge_axis == "X":
            rx = -side_sign * slope_ang + extra_tilt
            return Matrix.Rotation(rx, 3, "X") @ Matrix.Rotation(jitter_ang, 3, "Y")
        else:
            # Rotate +90 around Z first so local X maps to +Y (ridge) and local Y maps to -X
            # Actually construct explicit orthonormal basis for crystal clarity!
            r_dir = Vector((0.0, 1.0, 0.0))
            eff_ang = slope_ang - side_sign * extra_tilt
            s_dir = Vector((side_sign * math.cos(eff_ang), 0.0, -math.sin(eff_ang))).normalized()
            n_dir = r_dir.cross(s_dir).normalized()
            if n_dir.z < 0:
                n_dir = -n_dir
                s_dir = -s_dir
            base = Matrix((
                (r_dir.x, s_dir.x, n_dir.x),
                (r_dir.y, s_dir.y, n_dir.y),
                (r_dir.z, s_dir.z, n_dir.z),
            ))
            return base @ Matrix.Rotation(jitter_ang, 3, "Y")

    # 1. Solid timber sheathing slabs
    for ss in (-1.0, 1.0):
        rmat = slope_rot(ss)
        n_out = rmat @ Vector((0, 0, 1))
        mid = to_world(0.0, ss * (d_eave * 0.5), 0.5 * (z_peak + z_eave_tip))
        bm_add_chamfer_box(
            bm_wood,
            mid - n_out * (sheath_thick * 0.52),
            (d_ridge * 2.0 - 0.03, slope_len + 0.03, sheath_thick),
            rmat,
            bevel=0.006,
        )

    # 2. Exposed rafter tails along both eaves + gable bargeboards
    n_rafters = max(5, int(d_ridge * 3.8))
    for i in range(n_rafters):
        tr = -d_ridge + 0.10 + (2.0 * d_ridge - 0.20) * (i / float(max(1, n_rafters - 1)))
        for ss in (-1.0, 1.0):
            p_top = to_world(tr, ss * (half_span * 0.65), z_eave + (z_peak - z_eave) * 0.35 - 0.08)
            p_bot = to_world(tr, ss * (d_eave + 0.04), z_eave_tip - 0.07)
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.058, 0.064, bevel=0.004)

    for sr in (-1.0, 1.0):
        br = sr * (d_ridge - 0.025)
        for ss in (-1.0, 1.0):
            p_pk = to_world(br, 0.0, z_peak - 0.04)
            p_ev = to_world(br, ss * (d_eave + 0.02), z_eave_tip - 0.05)
            bm_add_beam_between(bm_wood, p_pk, p_ev, 0.048, 0.098, bevel=0.006)

    # 3. Staggered courses of overlapping hand-laid shingles
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    total_w = d_ridge * 2.04
    base_sh_w = total_w / float(shingles_per_row)

    for ss in (-1.0, 1.0):
        rmat_base = slope_rot(ss)
        n_out = rmat_base @ Vector((0, 0, 1))
        if ridge_axis == "X":
            down_dir = Vector((0.0, ss * math.cos(slope_ang), -math.sin(slope_ang))).normalized()
        else:
            down_dir = Vector((ss * math.cos(slope_ang), 0.0, -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            step_lift = 0.015 + 0.005 * (ci % 2)
            tilt_extra = ss * math.radians(3.2)
            stagger = (0.5 * base_sh_w) if (ci % 2 == 1) else 0.0
            n_row = shingles_per_row + (1 if ci % 2 == 1 else 0)
            for si in range(n_row):
                r0 = -d_ridge * 1.02 - stagger + si * base_sh_w
                r1 = r0 + base_sh_w
                cr0 = max(-d_ridge * 1.02, r0)
                cr1 = min(d_ridge * 1.02, r1)
                sw = cr1 - cr0
                if sw < 0.045:
                    continue
                sh_r = 0.5 * (cr0 + cr1)
                dist_from_peak = frac_down * slope_len
                base_pt = to_world(sh_r, 0.0, z_peak) + down_dir * dist_from_peak
                j_out = rng.uniform(-0.003, 0.007)
                rmat_c = slope_rot(ss, extra_tilt=tilt_extra, jitter_ang=rng.uniform(-0.025, 0.025))
                target_bm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_plain_box(
                    target_bm,
                    base_pt + n_out * (step_lift + j_out),
                    (sw * 0.94, sh_len, shingle_thick),
                    rmat_c,
                )

    # 4. Overlapping ridge cap tiles
    n_ridge = max(7, int(d_ridge * 5.2))
    r_step = (d_ridge * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        rr = -d_ridge * 1.02 + (ri + 0.5) * r_step
        pos = to_world(rr, 0.0, z_peak + 0.056 + 0.005 * (ri % 2))
        if ridge_axis == "X":
            bm_add_chamfer_box(bm_ridge, pos, (r_step * 0.95, 0.19, 0.090), bevel=0.022)
        else:
            bm_add_chamfer_box(bm_ridge, pos, (0.19, r_step * 0.95, 0.090), bevel=0.022)


def add_gable_dormer(
    bm_wall,
    bm_wood,
    bm_glow,
    bm_iron,
    bm_roof_a,
    bm_roof_b,
    bm_ridge,
    cx,
    front_y,
    back_y,
    z_bot,
    z_eave,
    z_peak,
    half_w=0.34,
    normal_y=-1.0,
    tilt_deg=0.0,
    seed=33,
):
    """
    Build a watertight roof dormer projecting out from a front (-Y) or back (+Y) roof slope.
    Supports playful tilt_deg (e.g. crooked apothecary dormer!) around its base front pivot.
    """
    rng = random.Random(seed)
    pivot = Vector((cx, front_y, z_bot))
    tilt_m = Matrix.Rotation(math.radians(tilt_deg), 3, "Y")

    def xform_bm(tmp_bm, target_bm):
        bmesh.ops.transform(
            tmp_bm,
            matrix=Matrix.Translation(pivot) @ tilt_m.to_4x4() @ Matrix.Translation(-pivot),
            verts=tmp_bm.verts,
        )
        vmap = [target_bm.verts.new(v.co) for v in tmp_bm.verts]
        for f in tmp_bm.faces:
            try:
                target_bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp_bm.free()

    t_wall = bmesh.new()
    t_wood = bmesh.new()
    t_glow = bmesh.new()
    t_iron = bmesh.new()
    t_ra = bmesh.new()
    t_rb = bmesh.new()
    t_rg = bmesh.new()

    y0 = min(front_y, back_y)
    y1 = max(front_y, back_y)
    # Dormer solid prism (extends cleanly deep into the main roof so zero holes!)
    bm_add_gable_prism(t_wall, cx - half_w, cx + half_w, y0, y1, z_bot, z_eave, z_peak, ridge_axis="Y")

    # Corner timber posts & front sill + gable frame
    fy = front_y
    n_off = normal_y * 0.018
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(t_wood, Vector((cx + sx * (half_w + 0.01), fy + n_off, 0.5 * (z_bot + z_eave))), (0.065, 0.055, z_eave - z_bot), bevel=0.006)
    bm_add_chamfer_box(t_wood, Vector((cx, fy + n_off, z_eave - 0.02)), (half_w * 2.0 + 0.08, 0.060, 0.065), bevel=0.006)
    bm_add_chamfer_box(t_wood, Vector((cx, fy + normal_y * 0.036, z_bot + 0.04)), (half_w * 2.0 + 0.10, 0.095, 0.065), bevel=0.006)

    # Glowing dormer window on the front face
    win_w = half_w * 1.42
    win_h = (z_eave - z_bot) * 0.72
    win_z = z_bot + 0.08 + win_h * 0.5
    bm_add_plain_box(t_glow, Vector((cx, fy + normal_y * 0.018, win_z)), (win_w, 0.022, win_h))
    # Crisp mullions
    bm_add_plain_box(t_iron, Vector((cx, fy + normal_y * 0.034, win_z)), (0.022, 0.018, win_h))
    bm_add_plain_box(t_iron, Vector((cx, fy + normal_y * 0.034, win_z)), (win_w, 0.018, 0.022))

    # Mini pitched shingled roof along Y over the dormer
    add_pitched_shingled_roof_clean(
        t_ra, t_rb, t_rg, t_wood,
        cx=cx,
        cy=0.5 * (y0 + y1),
        half_len=0.5 * (y1 - y0),
        half_span=half_w,
        z_eave=z_eave,
        z_peak=z_peak,
        ridge_axis="Y",
        overhang_ridge=0.14,
        overhang_eave=0.13,
        courses=4,
        shingles_per_row=5,
        shingle_thick=0.022,
        seed=seed,
    )

    xform_bm(t_wall, bm_wall)
    xform_bm(t_wood, bm_wood)
    xform_bm(t_glow, bm_glow)
    xform_bm(t_iron, bm_iron)
    xform_bm(t_ra, bm_roof_a)
    xform_bm(t_rb, bm_roof_b)
    xform_bm(t_rg, bm_ridge)


def add_hipped_terracotta_roof(
    bm_tile_a,
    bm_tile_b,
    bm_ridge,
    bm_soffit,
    cx,
    cy,
    half_x,
    half_y,
    z_eave,
    z_peak,
    ridge_half_x=0.58,
    seed=303,
):
    """
    Build a watertight shallow Mediterranean Occitan hipped roof with solid core deck,
    ribbed barrel terracotta tiles (imbrices) running down all 4 slopes, hip ridge caps, and top ridge!
    """
    rng = random.Random(seed)
    z0 = z_eave
    zp = z_peak

    # 1. Watertight solid hipped prism roof deck (sits cleanly beneath terracotta tiles)
    b0 = bm_soffit.verts.new(Vector((cx - half_x, cy - half_y, z0)))
    b1 = bm_soffit.verts.new(Vector((cx + half_x, cy - half_y, z0)))
    b2 = bm_soffit.verts.new(Vector((cx + half_x, cy + half_y, z0)))
    b3 = bm_soffit.verts.new(Vector((cx - half_x, cy + half_y, z0)))
    t0 = bm_soffit.verts.new(Vector((cx - ridge_half_x, cy, zp)))
    t1 = bm_soffit.verts.new(Vector((cx + ridge_half_x, cy, zp)))
    bm_soffit.faces.new((b0, b3, b2, b1))  # bottom deck
    bm_soffit.faces.new((b0, b1, t1, t0))  # front (-Y) slope
    bm_soffit.faces.new((b2, b3, t0, t1))  # back (+Y) slope
    bm_soffit.faces.new((b1, b2, t1))      # right (+X) hip triangle
    bm_soffit.faces.new((b3, b0, t0))      # left (-X) hip triangle

    # Helper to place terracotta barrel rib rows along any trapezoidal or triangular roof slope
    # Front (-Y) and Back (+Y) trapezoid slopes
    n_cols_fb = 15
    rise = zp - z0
    slope_fb_ang = math.atan2(rise, half_y)
    for sy in (-1.0, 1.0):
        n_out = Vector((0.0, sy * math.sin(slope_fb_ang), math.cos(slope_fb_ang))).normalized()
        for ci in range(n_cols_fb):
            u = (ci + 0.5) / float(n_cols_fb)
            x_pos = cx - half_x + 0.08 + (half_x * 2.0 - 0.16) * u
            # Compute top intersection with hip diagonal
            dist_from_center = abs(x_pos - cx)
            if dist_from_center <= ridge_half_x:
                frac_top = 1.0
            else:
                frac_top = max(0.08, 1.0 - (dist_from_center - ridge_half_x) / max(0.01, half_x - ridge_half_x))
            p_bot = Vector((x_pos, cy + sy * half_y, z0)) + n_out * 0.036
            y_top = cy + sy * (half_y * (1.0 - frac_top))
            z_top = z0 + rise * frac_top
            p_top = Vector((x_pos, y_top, z_top)) + n_out * 0.036
            if (p_top - p_bot).length < 0.14:
                continue
            # Split into 2-3 overlapped barrel tile segments for crisp terracotta texture
            n_seg = max(1, int((p_top - p_bot).length / 0.42))
            for si in range(n_seg):
                f0 = si / float(n_seg)
                f1 = (si + 1) / float(n_seg)
                q0 = p_bot.lerp(p_top, f0) + n_out * (0.008 * (1 - si % 2))
                q1 = p_bot.lerp(p_top, f1) + n_out * (0.008 * (1 - si % 2))
                tbm = bm_tile_a if ((ci + si) % 2 == 0) else bm_tile_b
                bm_add_cyl_between(tbm, q0, q1, 0.066, 0.058, segs=6, cap=True)

    # Left (-X) and Right (+X) triangular hip slopes
    n_cols_lr = 11
    run_x = half_x - ridge_half_x
    slope_lr_ang = math.atan2(rise, run_x)
    for sx in (-1.0, 1.0):
        n_out = Vector((sx * math.sin(slope_lr_ang), 0.0, math.cos(slope_lr_ang))).normalized()
        for ci in range(n_cols_lr):
            u = (ci + 0.5) / float(n_cols_lr)
            y_pos = cy - half_y + 0.08 + (half_y * 2.0 - 0.16) * u
            frac_top = max(0.08, 1.0 - abs(y_pos - cy) / max(0.01, half_y))
            p_bot = Vector((cx + sx * half_x, y_pos, z0)) + n_out * 0.036
            x_top = cx + sx * (ridge_half_x + run_x * (1.0 - frac_top))
            z_top = z0 + rise * frac_top
            p_top = Vector((x_top, y_pos, z_top)) + n_out * 0.036
            if (p_top - p_bot).length < 0.14:
                continue
            n_seg = max(1, int((p_top - p_bot).length / 0.42))
            for si in range(n_seg):
                f0 = si / float(n_seg)
                f1 = (si + 1) / float(n_seg)
                q0 = p_bot.lerp(p_top, f0) + n_out * (0.008 * (1 - si % 2))
                q1 = p_bot.lerp(p_top, f1) + n_out * (0.008 * (1 - si % 2))
                tbm = bm_tile_a if ((ci + si + 1) % 2 == 0) else bm_tile_b
                bm_add_cyl_between(tbm, q0, q1, 0.066, 0.058, segs=6, cap=True)

    # 4 Diagonal hip-ridge caps + horizontal top ridge cap
    hip_corners = [
        (Vector((cx - half_x, cy - half_y, z0 + 0.05)), Vector((cx - ridge_half_x, cy, zp + 0.06))),
        (Vector((cx + half_x, cy - half_y, z0 + 0.05)), Vector((cx + ridge_half_x, cy, zp + 0.06))),
        (Vector((cx + half_x, cy + half_y, z0 + 0.05)), Vector((cx + ridge_half_x, cy, zp + 0.06))),
        (Vector((cx - half_x, cy + half_y, z0 + 0.05)), Vector((cx - ridge_half_x, cy, zp + 0.06))),
    ]
    for ha, hb in hip_corners:
        bm_add_cyl_between(bm_ridge, ha, hb, 0.082, 0.074, segs=6, cap=True)
    # Main horizontal ridge cap + decorative terracotta finials at ridge ends
    bm_add_cyl_between(
        bm_ridge,
        Vector((cx - ridge_half_x - 0.04, cy, zp + 0.065)),
        Vector((cx + ridge_half_x + 0.04, cy, zp + 0.065)),
        0.088, 0.088, segs=7, cap=True,
    )
    for sx in (-1.0, 1.0):
        fx = cx + sx * ridge_half_x
        bm_add_cyl_between(bm_ridge, Vector((fx, cy, zp + 0.06)), Vector((fx, cy, zp + 0.24)), 0.052, 0.018, segs=7, cap=True)


def add_mansard_slate_roof(
    bm_slate_a,
    bm_slate_b,
    bm_lead,
    bm_soffit,
    cx,
    cy,
    bot_hx,
    bot_hy,
    curb_hx,
    curb_hy,
    z_eave,
    z_curb,
    z_peak,
    ridge_hx=0.62,
    seed=505,
):
    """
    Build a watertight Parisian/Occitan two-tier Mansard dark-slate roof:
      - Steep lower curb slopes (all 4 sides) covered in overlapping staggered slate shingles
      - Projecting pale lead/zinc curb cornice & hip flashing ribs
      - Shallower upper hipped crown roof with overlapping slates & decorative lead cresting!
    """
    rng = random.Random(seed)

    # 1. Watertight solid inner frustum (lower mansard) + upper hipped cap
    def add_frustum(bm, hx0, hy0, z0, hx1, hy1, z1):
        v0 = [
            bm.verts.new(Vector((cx - hx0, cy - hy0, z0))),
            bm.verts.new(Vector((cx + hx0, cy - hy0, z0))),
            bm.verts.new(Vector((cx + hx0, cy + hy0, z0))),
            bm.verts.new(Vector((cx - hx0, cy + hy0, z0))),
        ]
        v1 = [
            bm.verts.new(Vector((cx - hx1, cy - hy1, z1))),
            bm.verts.new(Vector((cx + hx1, cy - hy1, z1))),
            bm.verts.new(Vector((cx + hx1, cy + hy1, z1))),
            bm.verts.new(Vector((cx - hx1, cy + hy1, z1))),
        ]
        for i in range(4):
            ni = (i + 1) % 4
            bm.faces.new((v0[i], v0[ni], v1[ni], v1[i]))
        bm.faces.new(list(reversed(v0)))
        bm.faces.new(v1)

    add_frustum(bm_soffit, bot_hx, bot_hy, z_eave, curb_hx, curb_hy, z_curb)
    # Upper hipped solid deck
    ub = [
        bm_soffit.verts.new(Vector((cx - curb_hx, cy - curb_hy, z_curb))),
        bm_soffit.verts.new(Vector((cx + curb_hx, cy - curb_hy, z_curb))),
        bm_soffit.verts.new(Vector((cx + curb_hx, cy + curb_hy, z_curb))),
        bm_soffit.verts.new(Vector((cx - curb_hx, cy + curb_hy, z_curb))),
    ]
    ut0 = bm_soffit.verts.new(Vector((cx - ridge_hx, cy, z_peak)))
    ut1 = bm_soffit.verts.new(Vector((cx + ridge_hx, cy, z_peak)))
    bm_soffit.faces.new((ub[0], ub[1], ut1, ut0))
    bm_soffit.faces.new((ub[2], ub[3], ut0, ut1))
    bm_soffit.faces.new((ub[1], ub[2], ut1))
    bm_soffit.faces.new((ub[3], ub[0], ut0))

    # 2. Staggered slate shingle courses on all 4 steep lower mansard faces!
    def tile_trapezoid_face(p_bl, p_br, p_tr, p_tl, courses, cols):
        edge_bot = p_br - p_bl
        edge_mid = 0.5 * (p_tl + p_tr) - 0.5 * (p_bl + p_br)
        u_dir = edge_bot.normalized()
        v_dir = edge_mid.normalized()
        n_dir = u_dir.cross(v_dir).normalized()
        # Ensure normal points outward from building center
        face_mid = 0.25 * (p_bl + p_br + p_tl + p_tr)
        if n_dir.dot(face_mid - Vector((cx, cy, z_eave))) < 0:
            n_dir = -n_dir
            u_dir = -u_dir
        v_dir = n_dir.cross(u_dir).normalized()
        rot_base = Matrix((
            (u_dir.x, v_dir.x, n_dir.x),
            (u_dir.y, v_dir.y, n_dir.y),
            (u_dir.z, v_dir.z, n_dir.z),
        ))
        slope_h = edge_mid.length
        sh_h = (slope_h / float(courses)) * 1.22
        for ci in range(courses):
            fv = (ci + 0.5) / float(courses)
            left_pt = p_bl.lerp(p_tl, fv)
            right_pt = p_br.lerp(p_tr, fv)
            row_w = (right_pt - left_pt).length
            step_w = row_w / float(cols)
            stagger = 0.5 * step_w if (ci % 2 == 1) else 0.0
            n_c = cols + (1 if ci % 2 == 1 else 0)
            for si in range(n_c):
                u0 = max(0.0, (si * step_w - stagger) / row_w)
                u1 = min(1.0, ((si + 1) * step_w - stagger) / row_w)
                if u1 - u0 < 0.03:
                    continue
                sh_w = (u1 - u0) * row_w * 0.94
                pt = left_pt.lerp(right_pt, 0.5 * (u0 + u1))
                lift = 0.022 + 0.006 * (ci % 2) + rng.uniform(-0.002, 0.004)
                tbm = bm_slate_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_slate_b
                bm_add_plain_box(tbm, pt + n_dir * lift, (sh_w, sh_h, 0.026), rot_base)

    # Lower 4 steep mansard slopes
    c_bl = Vector((cx - bot_hx, cy - bot_hy, z_eave))
    c_br = Vector((cx + bot_hx, cy - bot_hy, z_eave))
    c_tr = Vector((cx + bot_hx, cy + bot_hy, z_eave))
    c_tl = Vector((cx - bot_hx, cy + bot_hy, z_eave))
    k_bl = Vector((cx - curb_hx, cy - curb_hy, z_curb))
    k_br = Vector((cx + curb_hx, cy - curb_hy, z_curb))
    k_tr = Vector((cx + curb_hx, cy + curb_hy, z_curb))
    k_tl = Vector((cx - curb_hx, cy + curb_hy, z_curb))

    tile_trapezoid_face(c_bl, c_br, k_br, k_bl, courses=5, cols=10)  # Front (-Y)
    tile_trapezoid_face(c_tr, c_tl, k_tl, k_tr, courses=5, cols=10)  # Back (+Y)
    tile_trapezoid_face(c_br, c_tr, k_tr, k_br, courses=5, cols=8)   # Right (+X)
    tile_trapezoid_face(c_tl, c_bl, k_bl, k_tl, courses=5, cols=8)   # Left (-X)

    # Upper 4 shallow crown slopes
    p_l = Vector((cx - ridge_hx, cy, z_peak))
    p_r = Vector((cx + ridge_hx, cy, z_peak))
    tile_trapezoid_face(k_bl, k_br, p_r, p_l, courses=3, cols=8)
    tile_trapezoid_face(k_tr, k_tl, p_l, p_r, courses=3, cols=8)
    tile_trapezoid_face(k_br, k_tr, p_r, p_r + Vector((0, 0.02, 0)), courses=3, cols=6)
    tile_trapezoid_face(k_tl, k_bl, p_l, p_l - Vector((0, 0.02, 0)), courses=3, cols=6)

    # 3. Crisp pale lead/zinc curb molding, 4 lower hip ribs, 4 upper hip ribs & ridge cresting!
    bm_add_chamfer_box(bm_lead, Vector((cx, cy, z_curb + 0.015)), (curb_hx * 2.0 + 0.10, curb_hy * 2.0 + 0.10, 0.068), bevel=0.014)
    for a, b in [(c_bl, k_bl), (c_br, k_br), (c_tr, k_tr), (c_tl, k_tl)]:
        bm_add_cyl_between(bm_lead, a, b, 0.045, 0.040, segs=6, cap=True)
    for a, b in [(k_bl, p_l), (k_br, p_r), (k_tr, p_r), (k_tl, p_l)]:
        bm_add_cyl_between(bm_lead, a + Vector((0, 0, 0.03)), b + Vector((0, 0, 0.04)), 0.042, 0.038, segs=6, cap=True)
    bm_add_chamfer_box(bm_lead, Vector((cx, cy, z_peak + 0.045)), (ridge_hx * 2.0 + 0.10, 0.13, 0.085), bevel=0.016)
    # Delicate decorative finial spikes along the mansard crest
    for fx in (cx - ridge_hx, cx, cx + ridge_hx):
        bm_add_cyl_between(bm_lead, Vector((fx, cy, z_peak + 0.07)), Vector((fx, cy, z_peak + 0.28)), 0.032, 0.008, segs=6, cap=True)


def add_wrought_iron_bracket(bm_iron, wall_pt, out_dir, length=0.58, height=0.38):
    """Build an ornate wrought-iron hanging signboard bracket projecting from wall_pt along out_dir."""
    p = Vector(wall_pt)
    d = Vector(out_dir).normalized()
    up = Vector((0, 0, 1))
    # Wall mounting backplate
    side = up.cross(d).normalized()
    rot3 = Matrix((
        (side.x, d.x, up.x),
        (side.y, d.y, up.y),
        (side.z, d.z, up.z),
    ))
    bm_add_chamfer_box(bm_iron, p + d * 0.015, (0.065, 0.028, height + 0.10), rot3, bevel=0.005)
    # Top horizontal iron arm + tip curl
    top_start = p + up * (height * 0.45)
    top_end = top_start + d * length
    bm_add_cyl_between(bm_iron, top_start, top_end, 0.018, 0.016, segs=7)
    bm_add_cyl_between(bm_iron, top_end, top_end + d * 0.05 + up * 0.05, 0.016, 0.010, segs=6)
    # Diagonal lower support strut + decorative scroll arc
    bot_start = p - up * (height * 0.45)
    strut_end = top_start + d * (length * 0.68)
    bm_add_cyl_between(bm_iron, bot_start, strut_end, 0.015, 0.014, segs=7)
    # Curved scroll under arm
    scroll_pts = []
    for k in range(7):
        t = k / 6.0
        ang = t * math.pi * 1.15
        sp = top_start + d * (length * 0.25 + math.sin(ang) * 0.14) - up * (0.06 + (1.0 - math.cos(ang)) * 0.09)
        scroll_pts.append(sp)
    for k in range(len(scroll_pts) - 1):
        bm_add_cyl_between(bm_iron, scroll_pts[k], scroll_pts[k + 1], 0.011, 0.011, segs=6)
    # Return two attachment rings along the top arm
    h1 = top_start + d * (length * 0.34)
    h2 = top_start + d * (length * 0.80)
    return h1, h2


def add_plank_door(bm_frame, bm_plank, bm_iron, center_bot, width=0.72, height=1.18, normal_y=-1.0, arched=False):
    """Build a crisp recessed plank wooden door with oak frame, iron strap hinges, and iron ring handle."""
    c = Vector(center_bot)
    n = normal_y
    # Timber jambs & lintel
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_frame, c + Vector((sx * (width * 0.5 + 0.048), n * 0.032, height * 0.5)), (0.095, 0.088, height), bevel=0.008)
    bm_add_chamfer_box(bm_frame, c + Vector((0.0, n * 0.036, height + 0.042)), (width + 0.20, 0.096, 0.092), bevel=0.008)
    # Vertical chamfered oak planks
    n_planks = 5
    pw = width / float(n_planks)
    for pi in range(n_planks):
        px = -width * 0.5 + (pi + 0.5) * pw
        bm_add_chamfer_box(bm_plank, c + Vector((px, n * 0.018, height * 0.5)), (pw * 0.93, 0.040, height - 0.01), bevel=0.005)
    # Iron strap hinges + ring pull
    for hz in (height * 0.24, height * 0.76):
        bm_add_plain_box(bm_iron, c + Vector((-width * 0.16, n * 0.046, hz)), (width * 0.58, 0.018, 0.046))
    h_pt = c + Vector((width * 0.32, n * 0.048, height * 0.48))
    bm_add_plain_box(bm_iron, h_pt, (0.052, 0.018, 0.085))
    bm_add_cyl_between(bm_iron, h_pt + Vector((0, n * 0.022, -0.045)), h_pt + Vector((0, n * 0.022, 0.005)), 0.028, 0.028, segs=7)


def add_cargo_crate(bm_wood, bm_trim, center_bot, w=0.42, d=0.38, h=0.38, yaw_deg=0.0):
    """Build a braced medieval shipping crate grounded cleanly at center_bot.z."""
    rm = rot_deg(0, 0, yaw_deg)
    c = Vector(center_bot) + Vector((0, 0, h * 0.5))
    bm_add_chamfer_box(bm_wood, c, (w, d, h), rm, bevel=0.008)
    # Corner framing slats proud by 0.016
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            off = rm @ Vector((sx * (w * 0.47), sy * (d * 0.47), 0.0))
            bm_add_plain_box(bm_trim, c + off, (0.045, 0.045, h + 0.015), rm)
    for sz in (-1.0, 1.0):
        off = Vector((0, 0, sz * (h * 0.44)))
        bm_add_plain_box(bm_trim, c + off, (w + 0.026, d + 0.026, 0.046), rm)


def add_herb_planter(bm_box, bm_soil, bm_leaf_a, bm_leaf_b, bm_flower, center, normal, width=0.52, depth=0.18, height=0.16, rng=None):
    """Build a charming apothecary window/street herb planter box brimming with foliage & blossoms."""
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
    bm_add_chamfer_box(bm_box, c, (width, depth, height), rot3, bevel=0.008)
    bm_add_chamfer_box(bm_box, c + up * (height * 0.46), (width + 0.03, depth + 0.03, 0.032), rot3, bevel=0.005)
    bm_add_plain_box(bm_soil, c + up * (height * 0.42), (width * 0.88, depth * 0.80, 0.03), rot3)
    # Sculpted leafy herb tufts + lavender/flower clusters
    n_tufts = max(4, int(width * 10))
    for i in range(n_tufts):
        u = -width * 0.38 + (width * 0.76) * (i / float(max(1, n_tufts - 1)))
        v = rng.uniform(-depth * 0.22, depth * 0.22)
        base = c + right * u + n * v + up * (height * 0.46)
        h_tuft = rng.uniform(0.08, 0.16)
        w_tuft = rng.uniform(0.065, 0.115)
        tbm = bm_leaf_a if (i % 2 == 0) else bm_leaf_b
        bm_add_chamfer_box(
            tbm,
            base + up * (h_tuft * 0.45),
            (w_tuft, w_tuft * 0.85, h_tuft),
            rot3 @ rot_deg(rng.uniform(-16, 16), rng.uniform(-16, 16), rng.uniform(0, 75)),
            bevel=0.024,
        )
        if bm_flower is not None and (i % 2 == 1):
            bm_add_cyl_between(bm_flower, base + up * (h_tuft * 0.65), base + up * (h_tuft * 1.35), 0.022, 0.010, segs=5)


def finalize_and_export(building_id, part_defs, mobile_target_tris=6500):
    """Convert non-empty (name, bm, mat, smooth) tuples to scene objects and run export + QA sheet."""
    objs = []
    for name, bm, mat, sm in part_defs:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()
    export_and_verify_terrain(building_id, objs, mobile_target_tris=mobile_target_tris)


# ===========================================================================
# 1. BLDG_VALFOIX_CARTERS_GUILDHALL — Carters' Guildhall (~3.7x3.0, H~4.1)
# ===========================================================================

def build_carters_guildhall():
    clear_scene()
    rng = random.Random(501)

    mat_plinth = make_pbr_mat("CG_Plinth", "#5e5a53", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("CG_Stone", "#787268", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("CG_Quoin", "#938c7f", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("CG_Plaster", "#d8c49e", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("CG_Oak", "#4a3321", roughness=0.80, mobile_mat_type=0)
    mat_door = make_pbr_mat("CG_DoorWood", "#6b4a2e", roughness=0.78, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("CG_Shutter", "#405249", roughness=0.80, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("CG_SlateA", "#3c4b5e", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("CG_SlateB", "#2f3d4f", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("CG_Ridge", "#536274", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("CG_Iron", "#27292e", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_brass = make_pbr_mat("CG_Brass", "#bd9138", metallic=0.84, roughness=0.32, mobile_mat_type=1)
    mat_glow = make_pbr_mat("CG_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.2, mobile_mat_type=3)
    mat_soot = make_pbr_mat("CG_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_shutter = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()

    cx, cy = 0.0, 0.0
    hx, hy = 1.68, 1.20     # Ground footprint 3.36 x 2.40
    z_plinth = 0.18
    z_stone_top = 1.48
    z_eave = 2.66
    z_peak = 4.06

    # 1. Ground stone plinth + cobblestone wagon-port apron
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.22, hy * 2.0 + 0.22, z_plinth), bevel=0.032)
    # Recessed stone driveway ramp at wagon-port (-Y)
    arch_cx = -0.44
    arch_r = 0.62
    arch_sp = 0.80
    bm_add_chamfer_box(bm_quoin, Vector((arch_cx, -hy - 0.16, 0.055)), (arch_r * 2.35, 0.36, 0.11), bevel=0.018)

    # 2. Ground stone walls with REAL recessed wide arched wagon-port entrance!
    # Front arched facade wall thickness = 0.44u (from -hy to -hy + 0.44)
    bm_add_multi_arch_wall(
        bm_stone,
        cx - hx, cx + hx,
        cy - hy, cy - hy + 0.44,
        z_plinth, z_stone_top,
        [(arch_cx, arch_r, arch_sp)],
        arch_segs=16,
    )
    # Main solid stone rear body behind the wagon-port alcove
    bm_add_chamfer_box(
        bm_stone,
        Vector((cx, cy + 0.20, 0.5 * (z_plinth + z_stone_top))),
        (hx * 2.0, hy * 2.0 - 0.40, z_stone_top - z_plinth),
        bevel=0.014,
    )
    # Dressed stone voussoirs framing the wide wagon-port arch
    add_arch_voussoirs(bm_quoin, arch_cx, cy - hy, arch_r, arch_sp, count=11, depth=0.075, radial_w=0.13, normal_y=-1.0)
    # Heavy stone wheel-guard bollards flanking the wagon-port jambs
    for sx in (-1.0, 1.0):
        bx = arch_cx + sx * (arch_r + 0.06)
        bm_add_cyl_between(bm_quoin, Vector((bx, cy - hy - 0.10, z_plinth * 0.5)), Vector((bx, cy - hy - 0.10, 0.58)), 0.095, 0.068, segs=8)

    # Heavy arched double wooden wagon-port gates recessed cleanly inside the alcove!
    gate_y = cy - hy + 0.32
    for sx in (-1.0, 1.0):
        # Slightly ajar right leaf? Keep both firmly recessed & proud-hinged for clean solid look
        leaf_w = arch_r * 0.96
        lx = arch_cx + sx * (leaf_w * 0.51)
        bm_add_chamfer_box(bm_door, Vector((lx, gate_y, 0.5 * (z_plinth + arch_sp + arch_r))), (leaf_w, 0.06, (arch_sp + arch_r) - z_plinth), bevel=0.008)
        # Cross oak framing & forged iron straps on each gate leaf
        for hz in (0.44, 0.86, 1.18):
            bm_add_plain_box(bm_oak, Vector((lx, gate_y - 0.036, hz)), (leaf_w * 0.94, 0.026, 0.075))
            bm_add_plain_box(bm_iron, Vector((lx + sx * 0.06, gate_y - 0.052, hz)), (leaf_w * 0.72, 0.016, 0.038))
        # Diagonal brace on lower gate
        bm_add_beam_between(bm_oak, Vector((lx - sx * (leaf_w * 0.42), gate_y - 0.036, 0.24)), Vector((lx + sx * (leaf_w * 0.42), gate_y - 0.036, 0.86)), 0.045, 0.055, bevel=0.004)
    # Central vertical astragal post between double gates + twin brass pulls
    bm_add_plain_box(bm_oak, Vector((arch_cx, gate_y - 0.042, 0.80)), (0.065, 0.035, 1.24))
    for sx in (-1.0, 1.0):
        bm_add_cyl_between(bm_brass, Vector((arch_cx + sx * 0.11, gate_y - 0.065, 0.72)), Vector((arch_cx + sx * 0.11, gate_y - 0.065, 0.82)), 0.022, 0.022, segs=7)

    # Corner quoins & rustic masonry relief on ground floor
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_stone_top - 0.02, courses=6, q_len=0.28, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.82)), Vector((0, 1, 0)), Vector((1, 0, 0)), 2.6, z_plinth + 0.06, z_stone_top - 0.08, count=14, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.82)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.8, z_plinth + 0.06, z_stone_top - 0.08, count=10, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 0.82)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.8, z_plinth + 0.06, z_stone_top - 0.08, count=10, depth=0.026, rng=rng)

    # Ground-floor clerk office door & window on front-right (+X side of wagon-port)
    add_plank_door(bm_oak, bm_door, bm_iron, Vector((0.88, cy - hy, z_plinth)), width=0.62, height=1.12, normal_y=-1.0)
    bm_add_chamfer_box(bm_quoin, Vector((0.88, cy - hy - 0.14, 0.09)), (0.82, 0.28, 0.18), bevel=0.015)

    # 3. Grand Jettied 2nd Story Half-Timbered Hall (warm timber bays!)
    uhx = hx + 0.095
    uhy = hy + 0.095
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")

    # Heavy jetty bressummer beams + carved timber corbels + upper wall-plates
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy + 0.018), z_stone_top + 0.03)), (uhx * 2.0 + 0.16, 0.12, 0.12), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.085)), (uhx * 2.0 + 0.10, 0.09, 0.09), bevel=0.008)
        for ci in range(7):
            bx = -uhx + 0.20 + (uhx * 2.0 - 0.40) * (ci / 6.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy + 0.045), z_stone_top - 0.085)), (0.09, 0.15, 0.15), bevel=0.010)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.018), cy, z_stone_top + 0.03)), (0.12, uhy * 2.0 + 0.16, 0.12), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.012), cy, z_eave - 0.075)), (0.09, uhy * 2.0 + 0.08, 0.09), bevel=0.008)

    # Front (-Y) and Back (+Y) 5-bay half-timber framing with mid-rail & diagonal St. Andrew braces
    z_mid_rail = z_stone_top + 0.44
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.018)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_mid_rail)), (uhx * 2.0 + 0.06, 0.068, 0.072), bevel=0.006)
        stud_xs = [-uhx, -uhx * 0.60, -uhx * 0.20, uhx * 0.20, uhx * 0.60, uhx]
        for sxp in stud_xs:
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.07))), (0.088, 0.070, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        # Decorative X-braces below windows in bays 0, 2, 4
        for bi in (0, 2, 4):
            xa, xb = stud_xs[bi] + 0.04, stud_xs[bi + 1] - 0.04
            bm_add_beam_between(bm_oak, Vector((xa, wy, z_stone_top + 0.06)), Vector((xb, wy, z_mid_rail - 0.02)), 0.048, 0.056, bevel=0.004)
            bm_add_beam_between(bm_oak, Vector((xb, wy, z_stone_top + 0.06)), Vector((xa, wy, z_mid_rail - 0.02)), 0.048, 0.056, bevel=0.004)
        # Upper corner braces in outer bays
        bm_add_beam_between(bm_oak, Vector((stud_xs[0] + 0.04, wy, z_mid_rail + 0.02)), Vector((stud_xs[1] - 0.04, wy, z_eave - 0.11)), 0.052, 0.060, bevel=0.004)
        bm_add_beam_between(bm_oak, Vector((stud_xs[5] - 0.04, wy, z_mid_rail + 0.02)), Vector((stud_xs[4] + 0.04, wy, z_eave - 0.11)), 0.052, 0.060, bevel=0.004)

    # Side (-X, +X) gable walls half-timber framing + king-post gable trusses
    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.018)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_mid_rail)), (0.068, uhy * 2.0 + 0.06, 0.072), bevel=0.006)
        for yp in (-uhy, -uhy * 0.46, 0.0, uhy * 0.46, uhy):
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.07))), (0.070, 0.086, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        # Gable attic collar & chevron struts tucked cleanly inside roof slope
        z_col = z_eave + (z_peak - z_eave) * 0.46
        h_col = uhy * 0.52 - 0.05
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_col)), (0.068, h_col * 2.0, 0.076), bevel=0.006)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.06)), Vector((wx, cy, z_peak - 0.09)), 0.064, 0.074, bevel=0.004)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, sy * (uhy - 0.05), z_eave - 0.07)), Vector((wx, 0.0, z_peak - 0.09)), 0.058, 0.068, bevel=0.004)
            bm_add_beam_between(bm_oak, Vector((wx, 0.0, z_eave - 0.05)), Vector((wx, sy * h_col * 0.85, z_col - 0.02)), 0.052, 0.058, bevel=0.004)

    # 4. Steep Blue-Slate Roof (ridge along X) + Twin Front Dormer Windows!
    add_pitched_shingled_roof_clean(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=cx, cy=cy,
        half_len=uhx, half_span=uhy,
        z_eave=z_eave, z_peak=z_peak,
        ridge_axis="X",
        overhang_ridge=0.22, overhang_eave=0.22,
        courses=7, shingles_per_row=12, shingle_thick=0.028, seed=501,
    )

    # Twin symmetrical roof dormer windows on front (-Y) roof slope!
    for d_i, dx in enumerate((-0.78, 0.78)):
        add_gable_dormer(
            bm_plaster, bm_oak, bm_glow, bm_iron,
            bm_slate_a, bm_slate_b, bm_ridge,
            cx=dx, front_y=-uhy + 0.16, back_y=-0.12,
            z_bot=2.84, z_eave=3.42, z_peak=3.86,
            half_w=0.34, normal_y=-1.0, tilt_deg=0.0, seed=520 + d_i,
        )

    # Tall stone guildhall chimney on back-right roof slope
    add_stone_chimney(
        bm_stone, bm_quoin, bm_soot,
        cx=1.22, cy=0.72, z_bot=2.20, z_mid_step=3.12, z_top=4.22,
        wx=0.44, wy=0.44, rng=rng,
    )

    # 5. Glowing Guildhall Windows (front upper bays, side gables, rear)
    for wx in (-0.70, 0.0, 0.70):
        add_medieval_window(
            bm_oak, bm_glow, bm_iron, bm_shutter,
            center=Vector((wx, -uhy, 2.18)), normal=Vector((0, -1, 0)),
            width=0.44, height=0.52, has_shutters=(wx != 0.0), shutter_open_deg=14.0,
        )
    # Rear upper & lower windows
    for wx in (-0.72, 0.72):
        add_medieval_window(
            bm_oak, bm_glow, bm_iron, bm_shutter,
            center=Vector((wx, uhy, 2.18)), normal=Vector((0, 1, 0)),
            width=0.44, height=0.48, has_shutters=True, shutter_open_deg=12.0,
        )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((0.0, hy, 0.88)), normal=Vector((0, 1, 0)),
        width=0.50, height=0.48, has_shutters=True, shutter_open_deg=14.0,
    )
    # Side (-X, +X) upper windows + gable attic small window
    for sx in (-1.0, 1.0):
        add_medieval_window(
            bm_oak, bm_glow, bm_iron, bm_shutter,
            center=Vector((sx * uhx, 0.0, 2.16)), normal=Vector((sx, 0, 0)),
            width=0.46, height=0.48, has_shutters=True, shutter_open_deg=15.0,
        )

    # 6. SIGNATURE PROP: Projecting Iron-Rimmed Cartwheel Signboard on Wrought-Iron Bracket!
    # Mounted proudly on front-right upper timber corner (-Y)
    h1, h2 = add_wrought_iron_bracket(
        bm_iron,
        wall_pt=Vector((1.44, -uhy - 0.02, 2.18)),
        out_dir=Vector((0.0, -1.0, 0.0)),
        length=0.66, height=0.38,
    )
    wheel_c = Vector((1.44, -uhy - 0.42, 1.90))
    wheel_r = 0.27
    # Twin iron hanging chains from bracket to top of cartwheel rim
    bm_add_cyl_between(bm_iron, h1, wheel_c + Vector((0, 0.14, wheel_r - 0.02)), 0.011, 0.011, segs=6)
    bm_add_cyl_between(bm_iron, h2, wheel_c + Vector((0, -0.14, wheel_r - 0.02)), 0.011, 0.011, segs=6)
    # Sculpted wooden wheel felloe + outer forged iron tire rim (oriented in YZ plane so readable from front & side!)
    segs_w = 14
    for k in range(segs_w):
        a0 = 2.0 * math.pi * k / segs_w
        a1 = 2.0 * math.pi * (k + 1) / segs_w
        p0 = wheel_c + Vector((0.0, math.cos(a0) * wheel_r, math.sin(a0) * wheel_r))
        p1 = wheel_c + Vector((0.0, math.cos(a1) * wheel_r, math.sin(a1) * wheel_r))
        bm_add_cyl_between(bm_door, p0, p1, 0.032, 0.032, segs=6)
        # Outer iron tire band
        q0 = wheel_c + Vector((0.0, math.cos(a0) * (wheel_r + 0.028), math.sin(a0) * (wheel_r + 0.028)))
        q1 = wheel_c + Vector((0.0, math.cos(a1) * (wheel_r + 0.028), math.sin(a1) * (wheel_r + 0.028)))
        bm_add_cyl_between(bm_iron, q0, q1, 0.016, 0.016, segs=6)
    # 8 radial wooden spokes + brass nave hub
    for sk in range(8):
        ang = 2.0 * math.pi * sk / 8.0
        sp_end = wheel_c + Vector((0.0, math.cos(ang) * (wheel_r - 0.01), math.sin(ang) * (wheel_r - 0.01)))
        bm_add_cyl_between(bm_door, wheel_c, sp_end, 0.018, 0.014, segs=6)
    bm_add_cyl_between(bm_brass, wheel_c + Vector((-0.055, 0, 0)), wheel_c + Vector((0.055, 0, 0)), 0.055, 0.055, segs=8)

    # 7. Courtyard Freight Props: wooden crates, barrels, leaning spare wheel
    add_cargo_crate(bm_door, bm_oak, Vector((-1.42, -hy - 0.24, 0.0)), w=0.40, d=0.36, h=0.36, yaw_deg=12.0)
    add_wooden_barrel(bm_door, bm_iron, None, Vector((1.52, -hy - 0.24, 0.0)), radius=0.19, height=0.42)
    add_cargo_crate(bm_door, bm_oak, Vector((-hx - 0.24, 0.30, 0.0)), w=0.38, d=0.42, h=0.38, yaw_deg=-6.0)
    add_wooden_barrel(bm_door, bm_iron, None, Vector((-hx - 0.24, -0.22, 0.0)), radius=0.20, height=0.44)

    parts = [
        ("CG_Plinth", bm_plinth, mat_plinth, False),
        ("CG_Stone", bm_stone, mat_stone, False),
        ("CG_Quoins", bm_quoin, mat_quoin, False),
        ("CG_Plaster", bm_plaster, mat_plaster, False),
        ("CG_Oak", bm_oak, mat_oak, False),
        ("CG_DoorWood", bm_door, mat_door, False),
        ("CG_Shutters", bm_shutter, mat_shutter, False),
        ("CG_SlateA", bm_slate_a, mat_slate_a, False),
        ("CG_SlateB", bm_slate_b, mat_slate_b, False),
        ("CG_Ridge", bm_ridge, mat_ridge, False),
        ("CG_Iron", bm_iron, mat_iron, True),
        ("CG_Brass", bm_brass, mat_brass, True),
        ("CG_Glow", bm_glow, mat_glow, False),
        ("CG_Soot", bm_soot, mat_soot, False),
    ]
    finalize_and_export("bldg_valfoix_carters_guildhall", parts, mobile_target_tris=6500)


# ===========================================================================
# 2. BLDG_VALFOIX_ARMORER_HOUSE — Tall 3-Story Armorer's Townhouse (~2.8x2.8, H~4.3)
# ===========================================================================

def build_armorer_house():
    clear_scene()
    rng = random.Random(502)

    mat_plinth = make_pbr_mat("AH_Plinth", "#4e5056", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("AH_Stone", "#62656b", roughness=0.86, mobile_mat_type=0)
    mat_trim = make_pbr_mat("AH_StoneTrim", "#82858c", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("AH_Plaster", "#cbc3b4", roughness=0.85, mobile_mat_type=0)
    mat_oak = make_pbr_mat("AH_DarkOak", "#2e221a", roughness=0.80, mobile_mat_type=0)
    mat_door = make_pbr_mat("AH_DoorWood", "#4b3423", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("AH_CharSlateA", "#2d3139", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("AH_CharSlateB", "#22262d", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("AH_Ridge", "#454a54", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("AH_Iron", "#24272d", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_steel = make_pbr_mat("AH_Steel", "#8e96a0", metallic=0.86, roughness=0.28, mobile_mat_type=1)
    mat_crimson = make_pbr_mat("AH_Crimson", "#8c2224", roughness=0.72, mobile_mat_type=0)
    mat_gold = make_pbr_mat("AH_Gold", "#cca038", metallic=0.84, roughness=0.30, mobile_mat_type=1)
    mat_glow = make_pbr_mat("AH_Glow", "#ff9e30", roughness=0.30, emission_hex="#ff8c1e", emission_strength=2.3, mobile_mat_type=3)
    mat_soot = make_pbr_mat("AH_Soot", "#19191b", roughness=0.92, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_steel = bmesh.new()
    bm_crimson = bmesh.new()
    bm_gold = bmesh.new()
    bm_glow = bmesh.new()
    bm_soot = bmesh.new()

    cx, cy = 0.0, 0.0
    # Narrow tall urban townhouse: 3 progressively wider stories!
    hx1, hy1 = 1.08, 1.12
    hx2, hy2 = 1.18, 1.22
    hx3, hy3 = 1.28, 1.32
    z_plinth = 0.18
    z1_top = 1.38
    z2_top = 2.34
    z3_eave = 3.24
    z_peak = 4.32

    # 1. Plinth + front stone arcade threshold
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx1 * 2.0 + 0.22, hy1 * 2.0 + 0.24, z_plinth), bevel=0.032)

    # 2. Ground Floor: Sturdy Twin-Arch Stone Arcade + Recessed Shopfront + Iron-Grated Windows!
    # Front twin-arch arcade wall (0.40u thick)
    arches = [(-0.46, 0.36, 0.84), (0.46, 0.36, 0.84)]
    bm_add_multi_arch_wall(
        bm_stone,
        cx - hx1, cx + hx1,
        cy - hy1, cy - hy1 + 0.40,
        z_plinth, z1_top,
        arches,
        arch_segs=14,
    )
    # Recessed main stone core behind the arcade
    bm_add_chamfer_box(
        bm_stone,
        Vector((cx, cy + 0.18, 0.5 * (z_plinth + z1_top))),
        (hx1 * 2.0, hy1 * 2.0 - 0.36, z1_top - z_plinth),
        bevel=0.014,
    )
    # Dressed stone voussoirs over both arcade arches + stone impost blocks
    for acx, ar, asp in arches:
        add_arch_voussoirs(bm_trim, acx, cy - hy1, ar, asp, count=7, depth=0.060, radial_w=0.10, normal_y=-1.0)
    # Molded impost caps on arcade piers
    for px in (-0.96, 0.0, 0.96):
        bm_add_chamfer_box(bm_trim, Vector((px, cy - hy1 - 0.02, 0.84)), (0.28, 0.46, 0.075), bevel=0.010)
    add_corner_quoins(bm_trim, cx, cy, hx1, hy1, z_plinth, z1_top - 0.02, courses=5, q_len=0.24, q_short=0.13, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_trim, Vector((cx - hx1, cy, 0.78)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.6, z_plinth + 0.06, z1_top - 0.08, count=9, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_trim, Vector((cx + hx1, cy, 0.78)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.6, z_plinth + 0.06, z1_top - 0.08, count=9, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_trim, Vector((cx, cy + hy1, 0.78)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.5, z_plinth + 0.06, z1_top - 0.08, count=9, depth=0.024, rng=rng)

    # Rear (+Y) ground iron-grated workshop window so back view is rich and lived-in
    bm_add_plain_box(bm_glow, Vector((0.0, hy1 + 0.018, 0.84)), (0.52, 0.024, 0.44))
    bm_add_chamfer_box(bm_trim, Vector((0.0, hy1 + 0.036, 0.60)), (0.62, 0.09, 0.062), bevel=0.008)
    bm_add_chamfer_box(bm_trim, Vector((0.0, hy1 + 0.036, 1.08)), (0.62, 0.09, 0.062), bevel=0.008)
    for gx in (-0.18, -0.06, 0.06, 0.18):
        bm_add_cyl_between(bm_iron, Vector((gx, hy1 + 0.048, 0.62)), Vector((gx, hy1 + 0.048, 1.06)), 0.012, 0.012, segs=6)
    bm_add_cyl_between(bm_iron, Vector((-0.26, hy1 + 0.050, 0.84)), Vector((0.26, hy1 + 0.050, 0.84)), 0.012, 0.012, segs=6)

    # Inside Left Arcade Arch: heavy studded oak armorer's door
    add_plank_door(bm_oak, bm_door, bm_iron, Vector((-0.46, cy - hy1 + 0.36, z_plinth)), width=0.58, height=1.00, normal_y=-1.0)

    # Inside Right Arcade Arch: Iron-Grated Shop Display Window + stone sill counter!
    shop_y = cy - hy1 + 0.36
    bm_add_chamfer_box(bm_trim, Vector((0.46, shop_y - 0.14, 0.38)), (0.70, 0.30, 0.40), bevel=0.012)
    # Glowing shop window recessed inside right arch
    bm_add_plain_box(bm_glow, Vector((0.46, shop_y - 0.02, 0.84)), (0.60, 0.025, 0.52))
    # Heavy black wrought-iron security grating proud of the glowing pane!
    for gx in (-0.22, -0.07, 0.08, 0.22):
        bm_add_cyl_between(bm_iron, Vector((0.46 + gx, shop_y - 0.055, 0.58)), Vector((0.46 + gx, shop_y - 0.055, 1.12)), 0.013, 0.013, segs=6)
    for gz in (0.72, 0.96):
        bm_add_cyl_between(bm_iron, Vector((0.16, shop_y - 0.058, gz)), Vector((0.76, shop_y - 0.058, gz)), 0.013, 0.013, segs=6)
    # Miniature polished steel helm sitting on the stone display sill!
    bm_add_cyl_between(bm_steel, Vector((0.46, shop_y - 0.16, 0.58)), Vector((0.46, shop_y - 0.16, 0.72)), 0.075, 0.062, segs=8)
    bm_add_chamfer_box(bm_steel, Vector((0.46, shop_y - 0.16, 0.74)), (0.12, 0.13, 0.06), bevel=0.022)

    # Side (-X) iron-grated shop window on ground floor too!
    bm_add_plain_box(bm_glow, Vector((-hx1 - 0.018, -0.10, 0.84)), (0.024, 0.52, 0.48))
    bm_add_chamfer_box(bm_trim, Vector((-hx1 - 0.036, -0.10, 0.58)), (0.09, 0.62, 0.065), bevel=0.008)
    bm_add_chamfer_box(bm_trim, Vector((-hx1 - 0.036, -0.10, 1.10)), (0.09, 0.62, 0.065), bevel=0.008)
    for gy in (-0.30, -0.17, -0.03, 0.10):
        bm_add_cyl_between(bm_iron, Vector((-hx1 - 0.048, gy, 0.60)), Vector((-hx1 - 0.048, gy, 1.08)), 0.012, 0.012, segs=6)
    bm_add_cyl_between(bm_iron, Vector((-hx1 - 0.050, -0.36, 0.84)), Vector((-hx1 - 0.050, 0.16, 0.84)), 0.012, 0.012, segs=6)

    # 3. Story 2 (1st Progressive Jetty) — dark-timber half-timbering
    bm_add_chamfer_box(bm_plaster, Vector((cx, cy, 0.5 * (z1_top + z2_top))), (hx2 * 2.0, hy2 * 2.0, z2_top - z1_top), bevel=0.010)
    # Heavy dark-oak bressummer sill + carved jetty corbels
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy2 + 0.018), z1_top + 0.03)), (hx2 * 2.0 + 0.14, 0.11, 0.11), bevel=0.010)
        for ci in range(5):
            bx = -hx2 + 0.18 + (hx2 * 2.0 - 0.36) * (ci / 4.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy1 + 0.045), z1_top - 0.085)), (0.085, 0.14, 0.14), bevel=0.010)
        wy = cy + sy * (hy2 + 0.018)
        for sxp in (-hx2, -hx2 * 0.48, 0.0, hx2 * 0.48, hx2):
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z1_top + z2_top))), (0.084, 0.068, z2_top - z1_top), bevel=0.007)
        bm_add_beam_between(bm_oak, Vector((-hx2 + 0.04, wy, z1_top + 0.06)), Vector((-hx2 * 0.48, wy, z2_top - 0.06)), 0.052, 0.058, bevel=0.004)
        bm_add_beam_between(bm_oak, Vector((hx2 - 0.04, wy, z1_top + 0.06)), Vector((hx2 * 0.48, wy, z2_top - 0.06)), 0.052, 0.058, bevel=0.004)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx2 + 0.018), cy, z1_top + 0.03)), (0.11, hy2 * 2.0 + 0.14, 0.11), bevel=0.010)
        for ci in range(5):
            by = -hy2 + 0.18 + (hy2 * 2.0 - 0.36) * (ci / 4.0)
            bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx1 + 0.045), by, z1_top - 0.085)), (0.14, 0.085, 0.14), bevel=0.010)
        wx = cx + sx * (hx2 + 0.018)
        for syp in (-hy2, -hy2 * 0.45, hy2 * 0.45, hy2):
            bm_add_chamfer_box(bm_oak, Vector((wx, syp, 0.5 * (z1_top + z2_top))), (0.068, 0.084, z2_top - z1_top), bevel=0.007)

    # 4. Story 3 (2nd Progressive Jetty) + Tall Front/Back Gables (ridge along Y!)
    bm_add_gable_prism(bm_plaster, cx - hx3, cx + hx3, cy - hy3, cy + hy3, z2_top, z3_eave, z_peak, ridge_axis="Y")
    # Heavy 2nd jetty bressummer beams + stepped corbels
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy3 + 0.018), z2_top + 0.03)), (hx3 * 2.0 + 0.14, 0.115, 0.115), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (hy3 + 0.015), z3_eave - 0.04)), (hx3 * 2.0 + 0.10, 0.090, 0.090), bevel=0.008)
        for ci in range(6):
            bx = -hx3 + 0.18 + (hx3 * 2.0 - 0.36) * (ci / 5.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy2 + 0.045), z2_top - 0.085)), (0.088, 0.145, 0.145), bevel=0.010)
        wy = cy + sy * (hy3 + 0.018)
        for sxp in (-hx3, -hx3 * 0.50, 0.0, hx3 * 0.50, hx3):
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z2_top + z3_eave))), (0.086, 0.070, z3_eave - z2_top), bevel=0.007)
        # Dramatic front/back gable triangle dark-oak framing (tucked cleanly inside roof slopes!)
        z_col = z3_eave + (z_peak - z3_eave) * 0.45
        h_col = hx3 * 0.52 - 0.05
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_col)), (h_col * 2.0, 0.068, 0.078), bevel=0.006)
        bm_add_beam_between(bm_oak, Vector((cx, wy, z3_eave - 0.03)), Vector((cx, wy, z_peak - 0.09)), 0.066, 0.078, bevel=0.004)
        for sx in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((sx * (hx3 - 0.05), wy, z3_eave - 0.05)), Vector((0.0, wy, z_peak - 0.09)), 0.060, 0.070, bevel=0.004)
            bm_add_beam_between(bm_oak, Vector((0.0, wy, z3_eave - 0.02)), Vector((sx * h_col * 0.84, wy, z_col - 0.02)), 0.052, 0.058, bevel=0.004)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx3 + 0.018), cy, z2_top + 0.03)), (0.115, hy3 * 2.0 + 0.14, 0.115), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx3 - 0.005), cy, z3_eave - 0.085)), (0.088, hy3 * 2.0 + 0.08, 0.088), bevel=0.008)
        for ci in range(5):
            by = -hy3 + 0.18 + (hy3 * 2.0 - 0.36) * (ci / 4.0)
            bm_add_chamfer_box(bm_oak, Vector((cx + sx * (hx2 + 0.045), by, z2_top - 0.085)), (0.145, 0.088, 0.145), bevel=0.010)
        wx = cx + sx * (hx3 + 0.018)
        for syp in (-hy3, -hy3 * 0.45, hy3 * 0.45, hy3):
            bm_add_chamfer_box(bm_oak, Vector((wx, syp, 0.5 * (z2_top + z3_eave - 0.06))), (0.070, 0.086, (z3_eave - 0.06) - z2_top), bevel=0.007)

    # 5. Steep Pitched Charcoal-Slate Roof (ridge along Y — dramatic tall front gable!)
    add_pitched_shingled_roof_clean(
        bm_slate_a, bm_slate_b, bm_ridge, bm_oak,
        cx=cx, cy=cy,
        half_len=hy3, half_span=hx3,
        z_eave=z3_eave, z_peak=z_peak,
        ridge_axis="Y",
        overhang_ridge=0.26, overhang_eave=0.22,
        courses=7, shingles_per_row=10, shingle_thick=0.028, seed=502,
    )

    # Projecting wooden attic hoist crane beam + hanging iron pulley under front gable peak!
    bm_add_chamfer_box(bm_oak, Vector((0.0, -hy3 - 0.22, z_peak - 0.30)), (0.095, 0.58, 0.095), bevel=0.008)
    bm_add_beam_between(bm_oak, Vector((0.0, -hy3 - 0.02, z_peak - 0.62)), Vector((0.0, -hy3 - 0.42, z_peak - 0.32)), 0.065, 0.065, bevel=0.005)
    bm_add_cyl_between(bm_iron, Vector((0.0, -hy3 - 0.45, z_peak - 0.34)), Vector((0.0, -hy3 - 0.45, z_peak - 0.54)), 0.015, 0.015, segs=6)
    bm_add_cyl_between(bm_iron, Vector((-0.03, -hy3 - 0.45, z_peak - 0.56)), Vector((0.03, -hy3 - 0.45, z_peak - 0.56)), 0.048, 0.048, segs=8)

    # Tall stone forge flue chimney rising up the +X flank cleanly past the eaves!
    add_stone_chimney(
        bm_stone, bm_trim, bm_soot,
        cx=hx1 + 0.16, cy=0.42, z_bot=0.0, z_mid_step=2.40, z_top=4.44,
        wx=0.40, wy=0.44, rng=rng,
    )

    # 6. Glowing Medieval Casement Windows across all upper floors
    # Floor 2 front (-Y) twin narrow windows
    for wx in (-0.38, 0.38):
        add_medieval_window(
            bm_oak, bm_glow, bm_iron, bm_door,
            center=Vector((wx, -hy2, 1.88)), normal=Vector((0, -1, 0)),
            width=0.38, height=0.46, has_shutters=False,
        )
    # Floor 3 front (-Y) wide double-mullioned burgher window + attic loading hatch/window
    for wx in (-0.42, 0.42):
        add_medieval_window(
            bm_oak, bm_glow, bm_iron, bm_door,
            center=Vector((wx, -hy3, 2.82)), normal=Vector((0, -1, 0)),
            width=0.40, height=0.46, has_shutters=False,
        )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_door,
        center=Vector((0.0, -hy3, 3.48)), normal=Vector((0, -1, 0)),
        width=0.34, height=0.34, has_shutters=False,
    )
    # Side (-X, +X) and Back (+Y) windows
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, Vector((-hx2, 0.0, 1.88)), Vector((-1, 0, 0)), 0.42, 0.44, True, 14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, Vector((-hx3, 0.0, 2.82)), Vector((-1, 0, 0)), 0.42, 0.44, False)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, Vector((hx2, -0.36, 1.88)), Vector((1, 0, 0)), 0.38, 0.42, False)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, Vector((0.0, hy2, 1.88)), Vector((0, 1, 0)), 0.46, 0.46, True, 14.0)
    add_medieval_window(bm_oak, bm_glow, bm_iron, bm_door, Vector((0.0, hy3, 2.82)), Vector((0, 1, 0)), 0.46, 0.46, False)

    # 7. SIGNATURE PROP: Hanging Heraldic Shield Signboard on Front-Left Corner!
    h1, h2 = add_wrought_iron_bracket(
        bm_iron,
        wall_pt=Vector((-1.02, -hy2 - 0.02, 2.12)),
        out_dir=Vector((0.0, -1.0, 0.0)),
        length=0.60, height=0.36,
    )
    sh_c = Vector((-1.02, -hy2 - 0.38, 1.82))
    bm_add_cyl_between(bm_iron, h1, sh_c + Vector((0, 0.12, 0.24)), 0.011, 0.011, segs=6)
    bm_add_cyl_between(bm_iron, h2, sh_c + Vector((0, -0.12, 0.24)), 0.011, 0.011, segs=6)
    # Sculpted heraldic heater shield (oriented in YZ plane so readable from Front-3/4 and Side!)
    sh_prof = [
        (-0.20, 0.24),
        (0.20, 0.24),
        (0.19, 0.02),
        (0.12, -0.14),
        (0.0, -0.26),
        (-0.12, -0.14),
        (-0.19, 0.02),
    ]
    v_l = [bm_crimson.verts.new(sh_c + Vector((-0.026, py, pz))) for py, pz in sh_prof]
    v_r = [bm_crimson.verts.new(sh_c + Vector((0.026, py, pz))) for py, pz in sh_prof]
    n_sp = len(sh_prof)
    for i in range(n_sp):
        ni = (i + 1) % n_sp
        bm_crimson.faces.new((v_l[i], v_l[ni], v_r[ni], v_r[i]))
    bm_crimson.faces.new(list(reversed(v_l)))
    bm_crimson.faces.new(v_r)
    # Steel border rivets + proud golden heraldic chevron & boss on BOTH faces of shield!
    for sx in (-1.0, 1.0):
        px = sh_c.x + sx * 0.032
        bm_add_beam_between(bm_gold, Vector((px, sh_c.y - 0.14, sh_c.z - 0.04)), Vector((px, sh_c.y, sh_c.z + 0.11)), 0.016, 0.044, bevel=0.003)
        bm_add_beam_between(bm_gold, Vector((px, sh_c.y + 0.14, sh_c.z - 0.04)), Vector((px, sh_c.y, sh_c.z + 0.11)), 0.016, 0.044, bevel=0.003)
        bm_add_chamfer_box(bm_steel, Vector((px, sh_c.y, sh_c.z + 0.21)), (0.018, 0.39, 0.042), bevel=0.004)
        bm_add_cyl_between(bm_gold, Vector((px, sh_c.y, sh_c.z - 0.10)), Vector((px + sx * 0.018, sh_c.y, sh_c.z - 0.10)), 0.038, 0.024, segs=7)

    # Street props: quenching water barrel & stacked iron-bound crates on left flank
    add_wooden_barrel(bm_door, bm_iron, None, Vector((-hx1 - 0.26, -0.78, 0.0)), radius=0.19, height=0.42)
    add_cargo_crate(bm_door, bm_iron, Vector((-hx1 - 0.26, 0.56, 0.0)), w=0.34, d=0.38, h=0.34, yaw_deg=8.0)

    parts = [
        ("AH_Plinth", bm_plinth, mat_plinth, False),
        ("AH_Stone", bm_stone, mat_stone, False),
        ("AH_StoneTrim", bm_trim, mat_trim, False),
        ("AH_Plaster", bm_plaster, mat_plaster, False),
        ("AH_DarkOak", bm_oak, mat_oak, False),
        ("AH_DoorWood", bm_door, mat_door, False),
        ("AH_CharSlateA", bm_slate_a, mat_slate_a, False),
        ("AH_CharSlateB", bm_slate_b, mat_slate_b, False),
        ("AH_Ridge", bm_ridge, mat_ridge, False),
        ("AH_Iron", bm_iron, mat_iron, True),
        ("AH_Steel", bm_steel, mat_steel, True),
        ("AH_Crimson", bm_crimson, mat_crimson, False),
        ("AH_Gold", bm_gold, mat_gold, True),
        ("AH_Glow", bm_glow, mat_glow, False),
        ("AH_Soot", bm_soot, mat_soot, False),
    ]
    finalize_and_export("bldg_valfoix_armorer_house", parts, mobile_target_tris=6500)


# ===========================================================================
# 3. BLDG_VALFOIX_COUNTING_HOUSE — Pale-Sandstone Occitan Counting-House (~3.5x2.7, H~3.9)
# ===========================================================================

def build_counting_house():
    clear_scene()
    rng = random.Random(503)

    mat_plinth = make_pbr_mat("CH_Plinth", "#a4947a", roughness=0.86, mobile_mat_type=0)
    mat_sand = make_pbr_mat("CH_Sandstone", "#d9c9ad", roughness=0.82, mobile_mat_type=0)
    mat_trim = make_pbr_mat("CH_TrimStone", "#eadfc9", roughness=0.78, mobile_mat_type=0)
    mat_recess = make_pbr_mat("CH_RecessStone", "#b8a688", roughness=0.85, mobile_mat_type=0)
    mat_walnut = make_pbr_mat("CH_Walnut", "#4a3322", roughness=0.78, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("CH_Shutter", "#38534a", roughness=0.78, mobile_mat_type=0)
    mat_terra_a = make_pbr_mat("CH_TerraA", "#b85836", roughness=0.78, mobile_mat_type=0)
    mat_terra_b = make_pbr_mat("CH_TerraB", "#9c4628", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("CH_TerraRidge", "#cc6d46", roughness=0.76, mobile_mat_type=0)
    mat_iron = make_pbr_mat("CH_Iron", "#24262b", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_brass = make_pbr_mat("CH_GildedBrass", "#dba938", metallic=0.88, roughness=0.26, mobile_mat_type=1)
    mat_glow = make_pbr_mat("CH_Glow", "#ffba42", roughness=0.28, emission_hex="#ffa828", emission_strength=2.2, mobile_mat_type=3)

    bm_plinth = bmesh.new()
    bm_sand = bmesh.new()
    bm_trim = bmesh.new()
    bm_recess = bmesh.new()
    bm_walnut = bmesh.new()
    bm_shutter = bmesh.new()
    bm_terra_a = bmesh.new()
    bm_terra_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_glow = bmesh.new()

    cx, cy = 0.0, 0.0
    hx, hy = 1.62, 1.22    # Footprint 3.24 x 2.44
    z_plinth = 0.22
    z_loggia_top = 1.56
    z_upper_top = 2.94
    z_cornice_top = 3.16
    z_peak = 3.86

    # 1. Refined sandstone plinth + wide front entry steps leading into the 3-arch loggia
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.18, hy * 2.0 + 0.18, z_plinth), bevel=0.024)
    bm_add_chamfer_box(bm_trim, Vector((cx, -hy - 0.14, 0.06)), (hx * 1.92, 0.26, 0.12), bevel=0.014)

    # 2. Ground Story: OPEN 3-ARCH STONE LOGGIA / COLONNADE on Front (-Y)!
    # Front colonnade screen wall (0.30u deep), leaving a genuine 0.54u covered vaulted gallery!
    arches = [(-0.96, 0.36, 0.96), (0.0, 0.36, 0.96), (0.96, 0.36, 0.96)]
    bm_add_multi_arch_wall(
        bm_sand,
        cx - hx, cx + hx,
        cy - hy, cy - hy + 0.30,
        z_plinth, z_loggia_top,
        arches,
        arch_segs=14,
    )
    # Recessed inner counting-house ground volume behind the open loggia!
    inner_front_y = cy - hy + 0.64
    bm_add_chamfer_box(
        bm_recess,
        Vector((cx, 0.5 * (inner_front_y + cy + hy), 0.5 * (z_plinth + z_loggia_top))),
        (hx * 2.0 - 0.02, (cy + hy) - inner_front_y, z_loggia_top - z_plinth),
        bevel=0.010,
    )
    # Side loggia end-walls connecting colonnade cleanly to inner wall
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_sand,
            Vector((cx + sx * (hx - 0.14), cy - hy + 0.46, 0.5 * (z_plinth + z_loggia_top))),
            (0.28, 0.38, z_loggia_top - z_plinth),
            bevel=0.010,
        )
    # Classical stone pier bases, molded capitals & sculpted voussoirs on all 3 arches!
    for px in (-1.47, -0.48, 0.48, 1.47):
        pw = 0.28 if abs(px) > 1.0 else 0.26
        bm_add_chamfer_box(bm_trim, Vector((px, cy - hy + 0.14, z_plinth + 0.07)), (pw + 0.05, 0.38, 0.14), bevel=0.012)
        bm_add_chamfer_box(bm_trim, Vector((px, cy - hy + 0.14, 0.96)), (pw + 0.06, 0.38, 0.095), bevel=0.010)
    for acx, ar, asp in arches:
        add_arch_voussoirs(bm_trim, acx, cy - hy, ar, asp, count=7, depth=0.055, radial_w=0.095, normal_y=-1.0)

    # Inside the open loggia: central arched iron-bound vault door + flanking warm glowing teller windows!
    add_plank_door(bm_walnut, bm_walnut, bm_iron, Vector((0.0, inner_front_y, z_plinth)), width=0.66, height=1.12, normal_y=-1.0)
    for wx in (-0.96, 0.96):
        add_medieval_window(
            bm_trim, bm_glow, bm_iron, bm_shutter,
            center=Vector((wx, inner_front_y, 0.88)), normal=Vector((0, -1, 0)),
            width=0.44, height=0.52, has_shutters=False,
        )
    # Merchant iron-bound strongbox chest tucked inside left loggia bay
    add_cargo_crate(bm_walnut, bm_iron, Vector((-1.14, inner_front_y - 0.24, z_plinth)), w=0.38, d=0.28, h=0.28, yaw_deg=14.0)

    # 3. Piano Nobile (Upper Pale-Sandstone Ashlar Floor) + Molded Belt Stringcourse!
    bm_add_chamfer_box(
        bm_sand,
        Vector((cx, cy, 0.5 * (z_loggia_top + z_upper_top))),
        (hx * 2.0, hy * 2.0, z_upper_top - z_loggia_top),
        bevel=0.014,
    )
    # Molded belt course dividing ground loggia from piano nobile
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_loggia_top)), (hx * 2.0 + 0.14, hy * 2.0 + 0.14, 0.11), bevel=0.016)
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_loggia_top - 0.075)), (hx * 2.0 + 0.08, hy * 2.0 + 0.08, 0.055), bevel=0.010)
    # Refined rusticated corner quoins rising full height
    add_corner_quoins(bm_trim, cx, cy, hx, hy, z_plinth, z_upper_top - 0.04, courses=11, q_len=0.26, q_short=0.14, q_thick=0.026, rng=rng)

    # 4. Ornate Stepped Molded Sandstone Cornice + Carved Dentil Brackets wrapping all 4 sides!
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_upper_top + 0.035)), (hx * 2.0 + 0.12, hy * 2.0 + 0.12, 0.07), bevel=0.010)
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_upper_top + 0.12)), (hx * 2.0 + 0.24, hy * 2.0 + 0.24, 0.08), bevel=0.012)
    bm_add_chamfer_box(bm_trim, Vector((cx, cy, z_cornice_top - 0.03)), (hx * 2.0 + 0.34, hy * 2.0 + 0.34, 0.075), bevel=0.014)
    # Crisp row of carved sandstone dentil blocks tucked under upper cornice!
    for sy in (-1.0, 1.0):
        for i in range(15):
            dx = -hx + 0.08 + (hx * 2.0 - 0.16) * (i / 14.0)
            bm_add_plain_box(bm_trim, Vector((dx, cy + sy * (hy + 0.115), z_upper_top + 0.08)), (0.068, 0.08, 0.068))
    for sx in (-1.0, 1.0):
        for i in range(11):
            dy = -hy + 0.08 + (hy * 2.0 - 0.16) * (i / 10.0)
            bm_add_plain_box(bm_trim, Vector((cx + sx * (hx + 0.115), dy, z_upper_top + 0.08)), (0.08, 0.068, 0.068))

    # 5. Tall Refined Upper Windows with Stone Pediments & Wrought-Iron Juliet Railings!
    def add_occitan_balcony_window(w_center, w_normal, has_railing=True):
        n = Vector(w_normal).normalized()
        up = Vector((0, 0, 1))
        right = up.cross(n).normalized()
        rot3 = Matrix((
            (right.x, n.x, up.x),
            (right.y, n.y, up.y),
            (right.z, n.z, up.z),
        ))
        c = Vector(w_center)
        ww, wh = 0.48, 0.72
        # Stone architrave surround & projecting lintel pediment
        bm_add_chamfer_box(bm_trim, c + n * 0.032 + up * (wh * 0.5 + 0.055), (ww + 0.22, 0.095, 0.075), rot3, bevel=0.010)
        bm_add_chamfer_box(bm_trim, c + n * 0.048 + up * (wh * 0.5 + 0.115), (ww + 0.28, 0.125, 0.055), rot3, bevel=0.010)
        bm_add_chamfer_box(bm_trim, c + n * 0.055 - up * (wh * 0.5 + 0.045), (ww + 0.26, 0.145, 0.075), rot3, bevel=0.010)
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bm_trim, c + right * (sx * (ww * 0.5 + 0.045)) + n * 0.026, (0.075, 0.065, wh), rot3, bevel=0.008)
        # Warm glowing glass + slender mullions
        bm_add_plain_box(bm_glow, c + n * 0.018, (ww * 0.96, 0.022, wh * 0.96), rot3)
        bm_add_plain_box(bm_iron, c + n * 0.036, (0.022, 0.018, wh * 0.96), rot3)
        for sz in (-0.18, 0.18):
            bm_add_plain_box(bm_iron, c + n * 0.036 + up * (wh * sz), (ww * 0.96, 0.018, 0.020), rot3)
        # Open Venetian olive-teal louvered shutters flanking the stone surround
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(
                bm_shutter,
                c + right * (sx * (ww * 0.5 + 0.175)) + n * 0.036,
                (0.18, 0.028, wh * 0.96),
                rot3,
                bevel=0.005,
            )
        # Wrought-iron Juliet balcony railing protruding cleanly across lower window!
        if has_railing:
            rail_d = 0.14
            rail_h = 0.28
            rail_z0 = -wh * 0.5 - 0.01
            rail_z1 = rail_z0 + rail_h
            rail_w = ww + 0.16
            # Top & bottom horizontal iron bars + side returns
            for rz in (rail_z0 + 0.03, rail_z1):
                p_l = c - right * (rail_w * 0.5) + n * rail_d + up * rz
                p_r = c + right * (rail_w * 0.5) + n * rail_d + up * rz
                bm_add_cyl_between(bm_iron, p_l, p_r, 0.013, 0.013, segs=6)
                bm_add_cyl_between(bm_iron, p_l, p_l - n * (rail_d - 0.02), 0.012, 0.012, segs=6)
                bm_add_cyl_between(bm_iron, p_r, p_r - n * (rail_d - 0.02), 0.012, 0.012, segs=6)
            # 7 crisp vertical iron balusters
            for bi in range(7):
                u = -rail_w * 0.48 + (rail_w * 0.96) * (bi / 6.0)
                bp0 = c + right * u + n * rail_d + up * (rail_z0 + 0.02)
                bp1 = c + right * u + n * rail_d + up * rail_z1
                bm_add_cyl_between(bm_iron, bp0, bp1, 0.009, 0.009, segs=5)

    # Front 3 grand piano-nobile windows aligned over the 3 loggia arches!
    for wx in (-0.96, 0.0, 0.96):
        add_occitan_balcony_window(Vector((wx, -hy, 2.26)), Vector((0, -1, 0)), has_railing=True)
    # Side (-X, +X) upper windows with wrought-iron railings
    for sx in (-1.0, 1.0):
        for wy in (-0.42, 0.42):
            add_occitan_balcony_window(Vector((sx * hx, wy, 2.26)), Vector((sx, 0, 0)), has_railing=True)
        # Ground side small iron-grated counting room window
        add_medieval_window(bm_trim, bm_glow, bm_iron, bm_shutter, Vector((sx * hx, 0.36, 0.88)), Vector((sx, 0, 0)), 0.44, 0.50, False)
    # Back (+Y) windows
    for wx in (-0.74, 0.74):
        add_occitan_balcony_window(Vector((wx, hy, 2.26)), Vector((0, 1, 0)), has_railing=False)
        add_medieval_window(bm_trim, bm_glow, bm_iron, bm_shutter, Vector((wx, hy, 0.88)), Vector((0, 1, 0)), 0.44, 0.50, True, 12.0)

    # 6. Shallow Occitan Terracotta Hipped Roof (ribbed Mediterranean barrel tiles!)
    add_hipped_terracotta_roof(
        bm_terra_a, bm_terra_b, bm_ridge, bm_walnut,
        cx=cx, cy=cy,
        half_x=hx + 0.24, half_y=hy + 0.24,
        z_eave=z_cornice_top, z_peak=z_peak,
        ridge_half_x=0.62,
        seed=503,
    )
    # Refined sandstone chimney with twin terracotta chimney pots
    bm_add_chamfer_box(bm_sand, Vector((0.88, 0.52, 3.68)), (0.36, 0.36, 0.72), bevel=0.014)
    bm_add_chamfer_box(bm_trim, Vector((0.88, 0.52, 4.02)), (0.44, 0.44, 0.08), bevel=0.012)
    for sx in (-0.08, 0.08):
        bm_add_cyl_between(bm_terra_a, Vector((0.88 + sx, 0.52, 4.05)), Vector((0.88 + sx, 0.52, 4.22)), 0.048, 0.036, segs=7)

    # 7. SIGNATURE PROP: Gilded Brass Scales Signboard on Front-Right Colonnade Pier!
    h1, h2 = add_wrought_iron_bracket(
        bm_iron,
        wall_pt=Vector((1.46, -hy - 0.02, 1.56)),
        out_dir=Vector((0.0, -1.0, 0.0)),
        length=0.58, height=0.34,
    )
    sc_pivot = Vector((1.46, -hy - 0.36, 1.56))
    # Central brass suspension rod + sculpted balanced beam (oriented in YZ plane)
    bm_add_cyl_between(bm_brass, sc_pivot + Vector((0, 0, 0.14)), sc_pivot + Vector((0, 0, -0.10)), 0.018, 0.018, segs=7)
    bm_add_cyl_between(bm_brass, sc_pivot + Vector((0, -0.24, -0.08)), sc_pivot + Vector((0, 0.24, -0.08)), 0.018, 0.018, segs=7)
    # Central finial pointer needle above beam
    bm_add_cyl_between(bm_brass, sc_pivot + Vector((0, 0, -0.08)), sc_pivot + Vector((0, 0, 0.06)), 0.022, 0.008, segs=6)
    # Twin suspended golden brass weighing pans with 3 suspension chains each!
    for sy in (-1.0, 1.0):
        arm_pt = sc_pivot + Vector((0, sy * 0.22, -0.08))
        pan_c = arm_pt + Vector((0, 0, -0.22))
        bm_add_cyl_between(bm_brass, pan_c + Vector((0, 0, -0.028)), pan_c + Vector((0, 0, 0.012)), 0.052, 0.095, segs=10)
        for ck in range(3):
            ca = 2.0 * math.pi * ck / 3.0
            rim_pt = pan_c + Vector((math.cos(ca) * 0.082, math.sin(ca) * 0.082, 0.010))
            bm_add_cyl_between(bm_brass, arm_pt, rim_pt, 0.007, 0.007, segs=5)

    # Ornate wrought-iron wall lantern on front-left colonnade pier
    lan_p = Vector((-1.46, -hy - 0.16, 1.24))
    bm_add_cyl_between(bm_iron, Vector((-1.46, -hy, 1.32)), lan_p + Vector((0, 0, 0.08)), 0.014, 0.014, segs=6)
    bm_add_cyl_between(bm_glow, lan_p + Vector((0, 0, -0.07)), lan_p + Vector((0, 0, 0.05)), 0.052, 0.064, segs=6)
    bm_add_cyl_between(bm_iron, lan_p + Vector((0, 0, 0.05)), lan_p + Vector((0, 0, 0.12)), 0.082, 0.015, segs=6)

    parts = [
        ("CH_Plinth", bm_plinth, mat_plinth, False),
        ("CH_Sandstone", bm_sand, mat_sand, False),
        ("CH_TrimStone", bm_trim, mat_trim, False),
        ("CH_RecessStone", bm_recess, mat_recess, False),
        ("CH_Walnut", bm_walnut, mat_walnut, False),
        ("CH_Shutters", bm_shutter, mat_shutter, False),
        ("CH_TerraA", bm_terra_a, mat_terra_a, True),
        ("CH_TerraB", bm_terra_b, mat_terra_b, True),
        ("CH_TerraRidge", bm_ridge, mat_ridge, True),
        ("CH_Iron", bm_iron, mat_iron, True),
        ("CH_GildedBrass", bm_brass, mat_brass, True),
        ("CH_Glow", bm_glow, mat_glow, False),
    ]
    finalize_and_export("bldg_valfoix_counting_house", parts, mobile_target_tris=6500)


# ===========================================================================
# 4. BLDG_VALFOIX_APOTHECARY — Valfoix Apothecary Shop (~2.9x2.7, H~4.1)
# ===========================================================================

def build_apothecary():
    clear_scene()
    rng = random.Random(504)

    mat_plinth = make_pbr_mat("AP_Plinth", "#605a52", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("AP_Stone", "#7d766b", roughness=0.86, mobile_mat_type=0)
    mat_cream = make_pbr_mat("AP_CreamPlaster", "#e6dac0", roughness=0.84, mobile_mat_type=0)
    mat_plum = make_pbr_mat("AP_PlumTimber", "#54293f", roughness=0.78, mobile_mat_type=0)
    mat_plum_lt = make_pbr_mat("AP_PlumAccent", "#6f3652", roughness=0.76, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("AP_MossSlateA", "#3d4a48", roughness=0.78, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("AP_MossSlateB", "#495649", roughness=0.80, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("AP_Ridge", "#5c5358", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("AP_Iron", "#27282d", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_brass = make_pbr_mat("AP_Brass", "#cc9f3a", metallic=0.86, roughness=0.28, mobile_mat_type=1)
    mat_copper = make_pbr_mat("AP_Verdigris", "#4a8474", metallic=0.45, roughness=0.52, mobile_mat_type=0)
    mat_glow_amb = make_pbr_mat("AP_GlowAmber", "#ffb23a", roughness=0.28, emission_hex="#ffa224", emission_strength=2.2, mobile_mat_type=3)
    mat_glow_em = make_pbr_mat("AP_GlowEmerald", "#36e092", roughness=0.26, emission_hex="#26d482", emission_strength=2.4, mobile_mat_type=3)
    mat_pot_ruby = make_pbr_mat("AP_PotRuby", "#d83044", roughness=0.28, emission_hex="#b81e30", emission_strength=0.9, mobile_mat_type=3)
    mat_pot_cobalt = make_pbr_mat("AP_PotCobalt", "#3c78e0", roughness=0.28, emission_hex="#285ec8", emission_strength=0.9, mobile_mat_type=3)
    mat_terra = make_pbr_mat("AP_PlanterTerra", "#a85c3a", roughness=0.84, mobile_mat_type=0)
    mat_soil = make_pbr_mat("AP_Soil", "#3b2c20", roughness=0.92, mobile_mat_type=0)
    mat_leaf_a = make_pbr_mat("AP_HerbSage", "#4d6f3d", roughness=0.86, mobile_mat_type=0)
    mat_leaf_b = make_pbr_mat("AP_HerbRosemary", "#6d8c4c", roughness=0.86, mobile_mat_type=0)
    mat_lavender = make_pbr_mat("AP_Lavender", "#8660b8", roughness=0.82, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_cream = bmesh.new()
    bm_plum = bmesh.new()
    bm_plum_lt = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_copper = bmesh.new()
    bm_glow_amb = bmesh.new()
    bm_glow_em = bmesh.new()
    bm_pot_ruby = bmesh.new()
    bm_pot_cobalt = bmesh.new()
    bm_terra = bmesh.new()
    bm_soil = bmesh.new()
    bm_leaf_a = bmesh.new()
    bm_leaf_b = bmesh.new()
    bm_lavender = bmesh.new()

    cx, cy = 0.0, 0.0
    hx, hy = 1.24, 1.08    # Ground footprint 2.48 x 2.16
    uhx, uhy = 1.34, 1.18  # Jettied upper story 2.68 x 2.36
    z_plinth = 0.18
    z_ground_top = 1.44
    z_eave = 2.48
    z_peak = 3.96          # Very steep quirky gable!

    # 1. Plinth + front cobblestone step
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.22, hy * 2.0 + 0.22, z_plinth), bevel=0.032)

    # 2. Ground Floor: Warm stone wainscot + cream plaster upper shopfront + plum timber pilasters
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + 0.58))), (hx * 2.0 + 0.02, hy * 2.0 + 0.02, 0.58 - z_plinth), bevel=0.014)
    bm_add_chamfer_box(bm_cream, Vector((cx, cy, 0.5 * (0.58 + z_ground_top))), (hx * 2.0, hy * 2.0, z_ground_top - 0.58), bevel=0.012)
    # Plum-painted timber framing on ground story
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_plum, Vector((sx * (hx + 0.016), sy * (hy + 0.016), 0.5 * (z_plinth + z_ground_top))), (0.10, 0.10, z_ground_top - z_plinth), bevel=0.008)
    bm_add_chamfer_box(bm_plum, Vector((cx, -hy - 0.016, 0.58)), (hx * 2.0 + 0.06, 0.068, 0.070), bevel=0.006)

    # Front-Left Shop Door (plum plank door with glowing diamond window & brass knob)
    door_x = -0.64
    add_plank_door(bm_plum, bm_plum_lt, bm_iron, Vector((door_x, -hy, z_plinth)), width=0.62, height=1.10, normal_y=-1.0)
    bm_add_plain_box(bm_glow_amb, Vector((door_x, -hy - 0.042, z_plinth + 0.78)), (0.20, 0.018, 0.20), rot_deg(0, 45, 0))
    bm_add_chamfer_box(bm_stone, Vector((door_x, -hy - 0.16, 0.085)), (0.80, 0.30, 0.17), bevel=0.015)

    # 3. SIGNATURE FEATURE: Projecting Bay Display Window Glowing Warm Emerald & Amber with 3D Potion Bottles!
    bay_cx = 0.44
    bay_w = 0.96
    bay_d = 0.40
    bay_z0 = 0.50
    bay_z1 = 1.32
    bay_y_front = -hy - bay_d
    # Solid sculpted plum-timber base pedestal under the bay window
    bm_add_chamfer_box(bm_plum, Vector((bay_cx, -hy - bay_d * 0.48, 0.5 * (z_plinth + bay_z0))), (bay_w * 0.94, bay_d * 0.96, bay_z0 - z_plinth), bevel=0.012)
    bm_add_chamfer_box(bm_plum, Vector((bay_cx, -hy - bay_d * 0.52, bay_z0)), (bay_w + 0.10, bay_d + 0.08, 0.075), bevel=0.010)
    # Recessed luminous interior backdrop inside the bay window (dual glowing emerald & warm amber panels!)
    bm_add_plain_box(bm_glow_em, Vector((bay_cx - bay_w * 0.22, -hy - 0.04, 0.5 * (bay_z0 + bay_z1))), (bay_w * 0.44, 0.03, (bay_z1 - bay_z0) - 0.06))
    bm_add_plain_box(bm_glow_amb, Vector((bay_cx + bay_w * 0.22, -hy - 0.04, 0.5 * (bay_z0 + bay_z1))), (bay_w * 0.44, 0.03, (bay_z1 - bay_z0) - 0.06))
    # Interior glowing side return panes tucked cleanly inside outer timber side mullions!
    bm_add_plain_box(bm_glow_em, Vector((bay_cx - bay_w * 0.42, -hy - bay_d * 0.46, 0.5 * (bay_z0 + bay_z1))), (0.024, bay_d * 0.84, (bay_z1 - bay_z0) - 0.06))
    bm_add_plain_box(bm_glow_amb, Vector((bay_cx + bay_w * 0.42, -hy - bay_d * 0.46, 0.5 * (bay_z0 + bay_z1))), (0.024, bay_d * 0.84, (bay_z1 - bay_z0) - 0.06))

    # Two horizontal wooden display shelves inside the bay window + MINIATURE GLASS POTION BOTTLES!
    shelf_zs = (bay_z0 + 0.06, bay_z0 + 0.40)
    bottle_mats = [bm_glow_em, bm_pot_ruby, bm_glow_amb, bm_pot_cobalt, bm_glow_em, bm_pot_ruby]
    for si, sz in enumerate(shelf_zs):
        bm_add_plain_box(bm_plum, Vector((bay_cx, -hy - bay_d * 0.50, sz)), (bay_w * 0.88, bay_d * 0.72, 0.028))
        # Row of 5 sculpted miniature glass potion flasks/phials on each shelf!
        for bi in range(5):
            bx = bay_cx - bay_w * 0.34 + (bay_w * 0.68) * (bi / 4.0)
            by = bay_y_front + 0.14 + rng.uniform(-0.02, 0.02)
            b_bm = bottle_mats[(bi + si * 2) % len(bottle_mats)]
            b_r = rng.uniform(0.034, 0.048)
            b_h = rng.uniform(0.095, 0.145)
            # Round belly + narrow neck + tiny cork stopper!
            bm_add_cyl_between(b_bm, Vector((bx, by, sz + 0.014)), Vector((bx, by, sz + 0.014 + b_h * 0.65)), b_r, b_r * 0.85, segs=7)
            bm_add_cyl_between(b_bm, Vector((bx, by, sz + 0.014 + b_h * 0.65)), Vector((bx, by, sz + 0.014 + b_h)), b_r * 0.36, b_r * 0.42, segs=6)
            bm_add_cyl_between(bm_terra, Vector((bx, by, sz + 0.014 + b_h)), Vector((bx, by, sz + 0.014 + b_h + 0.022)), b_r * 0.30, b_r * 0.34, segs=5)

    # Outer plum-timber bay window corner posts + crisp open mullion lattice framing front AND sides!
    for sx in (-1.0, 1.0):
        px = bay_cx + sx * (bay_w * 0.48)
        bm_add_chamfer_box(bm_plum, Vector((px, bay_y_front, 0.5 * (bay_z0 + bay_z1))), (0.062, 0.062, bay_z1 - bay_z0), bevel=0.006)
        bm_add_chamfer_box(bm_plum, Vector((px, -hy - 0.02, 0.5 * (bay_z0 + bay_z1))), (0.056, 0.056, bay_z1 - bay_z0), bevel=0.005)
        bm_add_plain_box(bm_plum, Vector((px, -hy - bay_d * 0.50, 0.5 * (bay_z0 + bay_z1))), (0.028, 0.028, bay_z1 - bay_z0))
        bm_add_plain_box(bm_plum, Vector((px, -hy - bay_d * 0.50, bay_z0 + 0.40)), (0.032, bay_d, 0.028))
        bm_add_plain_box(bm_plum, Vector((px, -hy - bay_d * 0.50, bay_z1)), (0.056, bay_d + 0.04, 0.058))
    bm_add_chamfer_box(bm_plum, Vector((bay_cx, bay_y_front, bay_z1)), (bay_w + 0.08, 0.072, 0.065), bevel=0.006)
    # Thin vertical & horizontal window glazing bars across the front of the bay
    for mx in (-0.18, 0.18):
        bm_add_plain_box(bm_plum, Vector((bay_cx + mx, bay_y_front, 0.5 * (bay_z0 + bay_z1))), (0.024, 0.026, bay_z1 - bay_z0))
    bm_add_plain_box(bm_plum, Vector((bay_cx, bay_y_front, bay_z0 + 0.40)), (bay_w * 0.94, 0.028, 0.026))
    # Mini sloped verdigris-copper rain skirt roof topping the bay window!
    bay_roof_ang = math.radians(24.0)
    bm_add_chamfer_box(
        bm_copper,
        Vector((bay_cx, -hy - bay_d * 0.54, bay_z1 + 0.10)),
        (bay_w + 0.16, bay_d + 0.16, 0.045),
        Matrix.Rotation(bay_roof_ang, 3, "X"),
        bevel=0.008,
    )

    # 4. Upper Cream-and-Plum Half-Timbered Story + Steep Gables (ridge along X)
    bm_add_gable_prism(bm_cream, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_ground_top, z_eave, z_peak, ridge_axis="X")
    # Plum jetty beams + corbels + half-timber studding & curved/diagonal braces
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_plum, Vector((cx, cy + sy * (uhy + 0.018), z_ground_top + 0.03)), (uhx * 2.0 + 0.14, 0.11, 0.11), bevel=0.010)
        bm_add_chamfer_box(bm_plum, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.08)), (uhx * 2.0 + 0.08, 0.085, 0.085), bevel=0.008)
        for ci in range(5):
            bx = -uhx + 0.18 + (uhx * 2.0 - 0.36) * (ci / 4.0)
            bm_add_chamfer_box(bm_plum, Vector((bx, cy + sy * (hy + 0.042), z_ground_top - 0.075)), (0.085, 0.135, 0.135), bevel=0.010)
        wy = cy + sy * (uhy + 0.018)
        for sxp in (-uhx, -uhx * 0.46, 0.0, uhx * 0.46, uhx):
            bm_add_chamfer_box(bm_plum, Vector((sxp, wy, 0.5 * (z_ground_top + z_eave - 0.06))), (0.084, 0.066, (z_eave - 0.06) - z_ground_top), bevel=0.007)
        bm_add_beam_between(bm_plum, Vector((-uhx + 0.04, wy, z_ground_top + 0.06)), Vector((-uhx * 0.46, wy, z_eave - 0.10)), 0.052, 0.058, bevel=0.004)
        bm_add_beam_between(bm_plum, Vector((uhx - 0.04, wy, z_ground_top + 0.06)), Vector((uhx * 0.46, wy, z_eave - 0.10)), 0.052, 0.058, bevel=0.004)

    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_plum, Vector((cx + sx * (uhx + 0.018), cy, z_ground_top + 0.03)), (0.11, uhy * 2.0 + 0.14, 0.11), bevel=0.010)
        bm_add_chamfer_box(bm_plum, Vector((cx + sx * (uhx + 0.014), cy, z_eave - 0.07)), (0.085, uhy * 2.0 + 0.06, 0.085), bevel=0.008)
        wx = cx + sx * (uhx + 0.018)
        for yp in (-uhy, -uhy * 0.45, uhy * 0.45, uhy):
            bm_add_chamfer_box(bm_plum, Vector((wx, yp, 0.5 * (z_ground_top + z_eave - 0.06))), (0.066, 0.084, (z_eave - 0.06) - z_ground_top), bevel=0.007)
        # Steep gable plum-timber chevron truss
        z_col = z_eave + (z_peak - z_eave) * 0.44
        h_col = uhy * 0.52 - 0.05
        bm_add_chamfer_box(bm_plum, Vector((wx, cy, z_col)), (0.065, h_col * 2.0, 0.075), bevel=0.006)
        bm_add_beam_between(bm_plum, Vector((wx, cy, z_eave - 0.05)), Vector((wx, cy, z_peak - 0.09)), 0.062, 0.072, bevel=0.004)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_plum, Vector((wx, sy * (uhy - 0.05), z_eave - 0.06)), Vector((wx, 0.0, z_peak - 0.09)), 0.056, 0.066, bevel=0.004)
            bm_add_beam_between(bm_plum, Vector((wx, 0.0, z_eave - 0.04)), Vector((wx, sy * h_col * 0.85, z_col - 0.02)), 0.050, 0.056, bevel=0.004)

    # 5. Steep Moss-Tinted Slate Roof + Quirky CROOKED Roof Dormer!
    add_pitched_shingled_roof_clean(
        bm_slate_a, bm_slate_b, bm_ridge, bm_plum,
        cx=cx, cy=cy,
        half_len=uhx, half_span=uhy,
        z_eave=z_eave, z_peak=z_peak,
        ridge_axis="X",
        overhang_ridge=0.24, overhang_eave=0.22,
        courses=7, shingles_per_row=10, shingle_thick=0.028, seed=504,
    )

    # CROOKED front roof dormer tilted playfully by +5.8 degrees!
    add_gable_dormer(
        bm_cream, bm_plum, bm_glow_amb, bm_iron,
        bm_slate_a, bm_slate_b, bm_ridge,
        cx=-0.22, front_y=-uhy + 0.14, back_y=-0.10,
        z_bot=2.66, z_eave=3.26, z_peak=3.84,
        half_w=0.35, normal_y=-1.0, tilt_deg=5.8, seed=544,
    )

    # Slender quirky stone chimney with verdigris-copper alembic rain cowl on right-rear roof!
    bm_add_chamfer_box(bm_stone, Vector((0.86, 0.42, 3.30)), (0.34, 0.34, 1.56), bevel=0.016)
    bm_add_chamfer_box(bm_stone, Vector((0.86, 0.42, 4.06)), (0.42, 0.42, 0.09), bevel=0.014)
    # Verdigris copper witch-hat chimney cowl
    for sk in range(4):
        ca = math.pi * 0.25 + sk * math.pi * 0.5
        p0 = Vector((0.86 + math.cos(ca) * 0.12, 0.42 + math.sin(ca) * 0.12, 4.10))
        bm_add_cyl_between(bm_iron, p0, p0 + Vector((0, 0, 0.16)), 0.012, 0.012, segs=5)
    bm_add_cyl_between(bm_copper, Vector((0.86, 0.42, 4.24)), Vector((0.86, 0.42, 4.44)), 0.24, 0.02, segs=8)

    # 6. Upper Windows + Lush Herb Planters!
    for wx in (-0.54, 0.54):
        add_medieval_window(
            bm_plum, bm_glow_amb if wx < 0 else bm_glow_em, bm_iron, bm_plum_lt,
            center=Vector((wx, -uhy, 1.98)), normal=Vector((0, -1, 0)),
            width=0.42, height=0.46, has_shutters=True, shutter_open_deg=16.0,
        )
        # Hanging terracotta herb planter right under each upper front window!
        add_herb_planter(
            bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_lavender,
            center=Vector((wx, -uhy - 0.11, 1.62)), normal=Vector((0, -1, 0)),
            width=0.52, depth=0.17, height=0.14, rng=rng,
        )
    # Side & rear windows
    add_medieval_window(bm_plum, bm_glow_amb, bm_iron, bm_plum_lt, Vector((-uhx, 0.0, 1.98)), Vector((-1, 0, 0)), 0.44, 0.46, True, 14.0)
    add_medieval_window(bm_plum, bm_glow_em, bm_iron, bm_plum_lt, Vector((uhx, 0.0, 1.98)), Vector((1, 0, 0)), 0.44, 0.46, True, 14.0)
    add_medieval_window(bm_plum, bm_glow_amb, bm_iron, bm_plum_lt, Vector((0.0, uhy, 1.98)), Vector((0, 1, 0)), 0.46, 0.46, True, 12.0)
    add_medieval_window(bm_plum, bm_glow_amb, bm_iron, bm_plum_lt, Vector((-0.44, hy, 0.92)), Vector((0, 1, 0)), 0.42, 0.44, False)

    # Ground street-side herb planters flanking both sides of the shop + small side window!
    add_medieval_window(bm_plum, bm_glow_em, bm_iron, bm_plum_lt, Vector((hx, 0.14, 0.98)), Vector((1, 0, 0)), 0.40, 0.40, True, 14.0)
    add_herb_planter(
        bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_lavender,
        center=Vector((hx + 0.18, 0.14, 0.12)), normal=Vector((1, 0, 0)),
        width=0.62, depth=0.22, height=0.22, rng=rng,
    )
    add_herb_planter(
        bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_lavender,
        center=Vector((-1.14, -hy - 0.18, 0.12)), normal=Vector((0, -1, 0)),
        width=0.46, depth=0.22, height=0.22, rng=rng,
    )
    add_herb_planter(
        bm_terra, bm_soil, bm_leaf_a, bm_leaf_b, bm_lavender,
        center=Vector((-hx - 0.18, -0.30, 0.12)), normal=Vector((-1, 0, 0)),
        width=0.68, depth=0.22, height=0.22, rng=rng,
    )

    # 7. SIGNATURE PROP: Hanging Brass Mortar-and-Pestle Sign on Front-Left Corner!
    h1, h2 = add_wrought_iron_bracket(
        bm_iron,
        wall_pt=Vector((-1.16, -uhy - 0.02, 2.04)),
        out_dir=Vector((0.0, -1.0, 0.0)),
        length=0.58, height=0.34,
    )
    mp_c = Vector((-1.16, -uhy - 0.36, 1.72))
    bm_add_cyl_between(bm_iron, h1, mp_c + Vector((0, 0.10, 0.14)), 0.010, 0.010, segs=6)
    bm_add_cyl_between(bm_iron, h2, mp_c + Vector((0, -0.10, 0.14)), 0.010, 0.010, segs=6)
    # Sculpted heavy flared brass mortar bowl (pedestal foot + rounded body + flared rim)
    bm_add_cyl_between(bm_brass, mp_c + Vector((0, 0, -0.14)), mp_c + Vector((0, 0, -0.09)), 0.095, 0.070, segs=10)
    bm_add_cyl_between(bm_brass, mp_c + Vector((0, 0, -0.09)), mp_c + Vector((0, 0, 0.08)), 0.075, 0.135, segs=10)
    bm_add_cyl_between(bm_brass, mp_c + Vector((0, 0, 0.08)), mp_c + Vector((0, 0, 0.12)), 0.148, 0.142, segs=10)
    # Diagonal brass pestle resting proudly inside the mortar bowl!
    bm_add_cyl_between(bm_brass, mp_c + Vector((0, -0.03, -0.02)), mp_c + Vector((0, 0.11, 0.24)), 0.034, 0.022, segs=8)
    bm_add_cyl_between(bm_brass, mp_c + Vector((0, 0.11, 0.24)), mp_c + Vector((0, 0.13, 0.27)), 0.030, 0.018, segs=8)

    parts = [
        ("AP_Plinth", bm_plinth, mat_plinth, False),
        ("AP_Stone", bm_stone, mat_stone, False),
        ("AP_CreamPlaster", bm_cream, mat_cream, False),
        ("AP_PlumTimber", bm_plum, mat_plum, False),
        ("AP_PlumAccent", bm_plum_lt, mat_plum_lt, False),
        ("AP_MossSlateA", bm_slate_a, mat_slate_a, False),
        ("AP_MossSlateB", bm_slate_b, mat_slate_b, False),
        ("AP_Ridge", bm_ridge, mat_ridge, False),
        ("AP_Iron", bm_iron, mat_iron, True),
        ("AP_Brass", bm_brass, mat_brass, True),
        ("AP_Copper", bm_copper, mat_copper, True),
        ("AP_GlowAmber", bm_glow_amb, mat_glow_amb, False),
        ("AP_GlowEmerald", bm_glow_em, mat_glow_em, False),
        ("AP_PotRuby", bm_pot_ruby, mat_pot_ruby, True),
        ("AP_PotCobalt", bm_pot_cobalt, mat_pot_cobalt, True),
        ("AP_PlanterTerra", bm_terra, mat_terra, False),
        ("AP_Soil", bm_soil, mat_soil, False),
        ("AP_HerbSage", bm_leaf_a, mat_leaf_a, True),
        ("AP_HerbRosemary", bm_leaf_b, mat_leaf_b, True),
        ("AP_Lavender", bm_lavender, mat_lavender, True),
    ]
    finalize_and_export("bldg_valfoix_apothecary", parts, mobile_target_tris=6500)


# ===========================================================================
# 5. BLDG_VALFOIX_SILK_WEAVER — Crimson-and-Cream Silk Weaver's House (~3.2x2.7, H~4.1)
# ===========================================================================

def build_silk_weaver():
    clear_scene()
    rng = random.Random(505)

    mat_plinth = make_pbr_mat("SW_Plinth", "#8d8272", roughness=0.86, mobile_mat_type=0)
    mat_stone = make_pbr_mat("SW_Stone", "#c6b9a2", roughness=0.84, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("SW_Quoin", "#dfd3bc", roughness=0.80, mobile_mat_type=0)
    mat_cream = make_pbr_mat("SW_CreamPlaster", "#ebe0c8", roughness=0.82, mobile_mat_type=0)
    mat_crimson = make_pbr_mat("SW_CrimsonTimber", "#7d2128", roughness=0.76, mobile_mat_type=0)
    mat_walnut = make_pbr_mat("SW_Walnut", "#3e281d", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("SW_MansardSlateA", "#2a3340", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("SW_MansardSlateB", "#212834", roughness=0.78, mobile_mat_type=0)
    mat_lead = make_pbr_mat("SW_LeadTrim", "#6e7784", metallic=0.45, roughness=0.50, mobile_mat_type=0)
    mat_iron = make_pbr_mat("SW_Iron", "#24262b", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("SW_Glow", "#ffba44", roughness=0.28, emission_hex="#ffa828", emission_strength=2.2, mobile_mat_type=3)
    # Rich dyed silk fabrics under the front awning!
    mat_silk_scarlet = make_pbr_mat("SW_SilkScarlet", "#ba222a", roughness=0.66, sheen=0.45, mobile_mat_type=0)
    mat_silk_indigo = make_pbr_mat("SW_SilkIndigo", "#243b7c", roughness=0.66, sheen=0.45, mobile_mat_type=0)
    mat_silk_gold = make_pbr_mat("SW_SilkGold", "#d6a232", roughness=0.64, sheen=0.45, mobile_mat_type=0)
    mat_silk_ivory = make_pbr_mat("SW_SilkIvory", "#e5d8bc", roughness=0.72, mobile_mat_type=0)

    bm_plinth = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_cream = bmesh.new()
    bm_crimson = bmesh.new()
    bm_walnut = bmesh.new()
    bm_slate_a = bmesh.new()
    bm_slate_b = bmesh.new()
    bm_lead = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_scarlet = bmesh.new()
    bm_indigo = bmesh.new()
    bm_gold = bmesh.new()
    bm_ivory = bmesh.new()

    cx, cy = 0.0, 0.0
    hx, hy = 1.44, 1.12      # Ground footprint 2.88 x 2.24
    uhx, uhy = 1.52, 1.20    # Upper loom-gallery story 3.04 x 2.40
    z_plinth = 0.18
    z_ground_top = 1.44
    z_eave = 2.66
    z_curb = 3.52
    z_peak = 3.98

    # 1. Ground Stone Plinth & Dressed Limestone Lower Story
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.22, hy * 2.0 + 0.22, z_plinth), bevel=0.030)
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_ground_top))), (hx * 2.0, hy * 2.0, z_ground_top - z_plinth), bevel=0.014)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth, z_ground_top - 0.02, courses=6, q_len=0.24, q_short=0.13, q_thick=0.028, rng=rng)

    # Front-Left Elegant Arched Shop Entrance + stone step
    door_x = -0.88
    add_plank_door(bm_walnut, bm_crimson, bm_iron, Vector((door_x, -hy, z_plinth)), width=0.66, height=1.12, normal_y=-1.0)
    bm_add_chamfer_box(bm_quoin, Vector((door_x, -hy - 0.16, 0.09)), (0.86, 0.30, 0.18), bevel=0.016)
    # Shop window behind silk stall (gives warm backdrop glow under awning!)
    add_medieval_window(bm_walnut, bm_glow, bm_iron, bm_crimson, Vector((0.46, -hy, 0.96)), Vector((0, -1, 0)), 0.96, 0.56, False)

    # 2. SIGNATURE FEATURE 1: Front Timber Awning Sheltering Draped Bolts of Scarlet, Indigo & Gold Dyed Silk!
    awn_x = 0.46
    awn_w = 1.54
    awn_y0 = -hy - 0.02
    awn_y1 = -hy - 0.72
    awn_z0 = 1.42
    awn_z1 = 1.14
    awn_ang = math.atan2(awn_z0 - awn_z1, awn_y0 - awn_y1)
    a_rmat = Matrix.Rotation(awn_ang, 3, "X")
    a_nrm = a_rmat @ Vector((0, 0, 1))
    # Front timber support posts grounded at Z=0 + horizontal front header beam + diagonal knee braces
    for sx in (-1.0, 1.0):
        px = awn_x + sx * (awn_w * 0.46)
        bm_add_chamfer_box(bm_walnut, Vector((px, awn_y1 + 0.08, 0.5 * awn_z1)), (0.075, 0.075, awn_z1), bevel=0.008)
        bm_add_beam_between(bm_walnut, Vector((px, awn_y1 + 0.08, awn_z1 - 0.24)), Vector((px, awn_y0, awn_z0 - 0.10)), 0.055, 0.060, bevel=0.004)
    bm_add_chamfer_box(bm_walnut, Vector((awn_x, awn_y1 + 0.08, awn_z1 - 0.03)), (awn_w + 0.08, 0.080, 0.080), bevel=0.008)
    # Timber awning deck + alternating crimson & ivory striped awning panels + scalloped valance!
    bm_add_chamfer_box(bm_walnut, Vector((awn_x, 0.5 * (awn_y0 + awn_y1), 0.5 * (awn_z0 + awn_z1))) - a_nrm * 0.025, (awn_w + 0.10, 0.78, 0.044), a_rmat, bevel=0.006)
    n_stripes = 7
    st_w = (awn_w + 0.08) / float(n_stripes)
    for si in range(n_stripes):
        sx_pos = awn_x - (awn_w + 0.08) * 0.5 + (si + 0.5) * st_w
        tbm = bm_scarlet if (si % 2 == 0) else bm_ivory
        bm_add_plain_box(tbm, Vector((sx_pos, 0.5 * (awn_y0 + awn_y1), 0.5 * (awn_z0 + awn_z1))) + a_nrm * 0.015, (st_w * 0.96, 0.78, 0.028), a_rmat)
        # Hanging scalloped cloth valance tab along front edge of awning
        bm_add_chamfer_box(tbm, Vector((sx_pos, awn_y1 - 0.01, awn_z1 - 0.055)), (st_w * 0.90, 0.026, 0.12), bevel=0.008)

    # Wooden Silk-Merchant Display Counter + Draped Bolts of Scarlet, Indigo & Gold Silk!
    tbl_y = -hy - 0.38
    bm_add_chamfer_box(bm_walnut, Vector((awn_x, tbl_y, 0.24)), (1.36, 0.44, 0.48), bevel=0.010)
    bm_add_chamfer_box(bm_walnut, Vector((awn_x, tbl_y, 0.49)), (1.44, 0.50, 0.045), bevel=0.008)
    # 3 lush rolled cylindrical bolts of dyed silk stacked & angled on the display table,
    # each with a sculpted flowing drape cascading down the front of the stall!
    silk_specs = [
        (awn_x - 0.42, bm_scarlet, 0.095),
        (awn_x + 0.00, bm_indigo, 0.095),
        (awn_x + 0.42, bm_gold, 0.095),
    ]
    for sx_b, s_bm, rad in silk_specs:
        # Horizontal rolled silk bolt cylinder resting on counter
        bm_add_cyl_between(s_bm, Vector((sx_b - 0.16, tbl_y + 0.04, 0.59)), Vector((sx_b + 0.16, tbl_y + 0.04, 0.59)), rad, rad, segs=10)
        # Second smaller bolt stacked behind/above it
        bm_add_cyl_between(s_bm, Vector((sx_b - 0.14, tbl_y + 0.14, 0.72)), Vector((sx_b + 0.14, tbl_y + 0.14, 0.72)), rad * 0.80, rad * 0.80, segs=9)
        # Sculpted draped silk swag flowing over the front counter edge!
        drape_pts = [
            Vector((sx_b, tbl_y + 0.02, 0.64)),
            Vector((sx_b, tbl_y - 0.22, 0.58)),
            Vector((sx_b, tbl_y - 0.27, 0.38)),
            Vector((sx_b, tbl_y - 0.25, 0.14)),
        ]
        # Build flat ribbon drape across width 0.28 using clean quad strip!
        r_hw = 0.14
        thick = 0.024
        for di in range(len(drape_pts) - 1):
            p0, p1 = drape_pts[di], drape_pts[di + 1]
            mid = 0.5 * (p0 + p1)
            seg_v = p1 - p0
            seg_len = seg_v.length
            ang_x = math.atan2(seg_v.z, -seg_v.y)
            bm_add_chamfer_box(s_bm, mid, (r_hw * 2.0, seg_len + 0.02, thick), Matrix.Rotation(ang_x, 3, "X"), bevel=0.006)
        # Gentle vertical cloth fold pleat ribs on the hanging front drape
        for pf in (-0.07, 0.0, 0.07):
            bm_add_cyl_between(s_bm, Vector((sx_b + pf, tbl_y - 0.275, 0.52)), Vector((sx_b + pf, tbl_y - 0.265, 0.14)), 0.016, 0.014, segs=6)

    # 3. Upper Crimson-and-Cream Loom-Gallery Story (Wide Continuous Mullioned Windows!)
    bm_add_chamfer_box(bm_cream, Vector((cx, cy, 0.5 * (z_ground_top + z_eave))), (uhx * 2.0, uhy * 2.0, z_eave - z_ground_top), bevel=0.012)
    # Molded jetty bressummer + crimson painted pilasters & apron panels
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_walnut, Vector((cx, cy + sy * (uhy + 0.018), z_ground_top + 0.03)), (uhx * 2.0 + 0.14, 0.11, 0.11), bevel=0.010)
        bm_add_chamfer_box(bm_walnut, Vector((cx, cy + sy * (uhy + 0.020), z_eave - 0.04)), (uhx * 2.0 + 0.18, 0.12, 0.095), bevel=0.010)
        for ci in range(6):
            bx = -uhx + 0.18 + (uhx * 2.0 - 0.36) * (ci / 5.0)
            bm_add_chamfer_box(bm_crimson, Vector((bx, cy + sy * (hy + 0.04), z_ground_top - 0.075)), (0.085, 0.135, 0.135), bevel=0.010)
        wy = cy + sy * (uhy + 0.018)
        # Crimson decorative apron panels beneath the wide loom-gallery sill
        bm_add_chamfer_box(bm_crimson, Vector((cx, wy, z_ground_top + 0.25)), (uhx * 2.0 - 0.14, 0.044, 0.28), bevel=0.008)
        bm_add_chamfer_box(bm_walnut, Vector((cx, wy + sy * 0.012, z_ground_top + 0.40)), (uhx * 2.0 + 0.06, 0.095, 0.068), bevel=0.008)
        # Corner crimson timber posts
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bm_crimson, Vector((sx * uhx, wy, 0.5 * (z_ground_top + z_eave))), (0.11, 0.075, z_eave - z_ground_top), bevel=0.008)

    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_walnut, Vector((cx + sx * (uhx + 0.018), cy, z_ground_top + 0.03)), (0.11, uhy * 2.0 + 0.14, 0.11), bevel=0.010)
        bm_add_chamfer_box(bm_walnut, Vector((cx + sx * (uhx + 0.020), cy, z_eave - 0.04)), (0.12, uhy * 2.0 + 0.18, 0.095), bevel=0.010)
        wx = cx + sx * (uhx + 0.018)
        bm_add_chamfer_box(bm_crimson, Vector((wx, cy, z_ground_top + 0.25)), (0.044, uhy * 2.0 - 0.14, 0.28), bevel=0.008)
        bm_add_chamfer_box(bm_walnut, Vector((wx + sx * 0.012, cy, z_ground_top + 0.40)), (0.095, uhy * 2.0 + 0.06, 0.068), bevel=0.008)

    # SIGNATURE FEATURE 2: Wide Continuous 5-Bay Mullioned Loom-Gallery Window on Front (-Y)!
    def add_loom_gallery_window(w_center, w_normal, total_w, height, bays=5):
        n = Vector(w_normal).normalized()
        up = Vector((0, 0, 1))
        right = up.cross(n).normalized()
        rot3 = Matrix((
            (right.x, n.x, up.x),
            (right.y, n.y, up.y),
            (right.z, n.z, up.z),
        ))
        c = Vector(w_center)
        # Outer walnut header & sill
        bm_add_chamfer_box(bm_walnut, c + n * 0.030 + up * (height * 0.5 + 0.035), (total_w + 0.14, 0.088, 0.070), rot3, bevel=0.008)
        bm_add_chamfer_box(bm_walnut, c + n * 0.044 - up * (height * 0.5 + 0.035), (total_w + 0.18, 0.110, 0.072), rot3, bevel=0.008)
        # Continuous warm atelier glowing glass band (+0.018 proud of wall)
        bm_add_plain_box(bm_glow, c + n * 0.018, (total_w, 0.022, height), rot3)
        # Bold vertical timber mullions dividing the bays (+0.036 proud)
        for bi in range(bays + 1):
            u = -total_w * 0.5 + total_w * (bi / float(bays))
            mw = 0.062 if (bi == 0 or bi == bays) else 0.044
            bm_add_chamfer_box(bm_crimson if (bi == 0 or bi == bays) else bm_walnut, c + right * u + n * 0.036, (mw, 0.052, height + 0.02), rot3, bevel=0.005)
        # Horizontal transom bar + leaded iron glazing bars
        bm_add_plain_box(bm_walnut, c + n * 0.038 + up * (height * 0.14), (total_w, 0.036, 0.038), rot3)
        bm_add_plain_box(bm_iron, c + n * 0.034 - up * (height * 0.18), (total_w, 0.018, 0.016), rot3)

    # Front (-Y) grand 5-bay loom gallery!
    add_loom_gallery_window(Vector((0.0, -uhy, 2.18)), Vector((0, -1, 0)), total_w=2.48, height=0.64, bays=5)
    # Back (+Y) wide 4-bay loom gallery!
    add_loom_gallery_window(Vector((0.0, uhy, 2.18)), Vector((0, 1, 0)), total_w=2.16, height=0.60, bays=4)
    # Left (-X) and Right (+X) 3-bay side loom galleries!
    for sx in (-1.0, 1.0):
        add_loom_gallery_window(Vector((sx * uhx, 0.0, 2.18)), Vector((sx, 0, 0)), total_w=1.64, height=0.60, bays=3)
    # Ground rear & side windows
    add_medieval_window(bm_walnut, bm_glow, bm_iron, bm_crimson, Vector((0.0, hy, 0.88)), Vector((0, 1, 0)), 0.54, 0.50, True, 14.0)
    add_medieval_window(bm_walnut, bm_glow, bm_iron, bm_crimson, Vector((-hx, 0.10, 0.88)), Vector((-1, 0, 0)), 0.46, 0.48, True, 12.0)
    add_medieval_window(bm_walnut, bm_glow, bm_iron, bm_crimson, Vector((hx, 0.30, 0.88)), Vector((1, 0, 0)), 0.46, 0.48, True, 12.0)

    # 4. SIGNATURE FEATURE 3: Mansard Dark-Slate Roof + Ornate Central Timber Gable Trim!
    add_mansard_slate_roof(
        bm_slate_a, bm_slate_b, bm_lead, bm_walnut,
        cx=cx, cy=cy,
        bot_hx=uhx + 0.14, bot_hy=uhy + 0.14,
        curb_hx=uhx - 0.18, curb_hy=uhy - 0.22,
        z_eave=z_eave, z_curb=z_curb, z_peak=z_peak,
        ridge_hx=0.68,
        seed=505,
    )

    # Ornate central front lucarne gable dormer sitting cleanly flush at mansard eave (ZERO slate clipping!)
    add_gable_dormer(
        bm_cream, bm_crimson, bm_glow, bm_iron,
        bm_slate_a, bm_slate_b, bm_lead,
        cx=0.0, front_y=-(uhy + 0.14), back_y=-(uhy - 0.34),
        z_bot=2.66, z_eave=3.20, z_peak=3.62,
        half_w=0.44, normal_y=-1.0, tilt_deg=0.0, seed=555,
    )
    # Ornate decorative carved gable trim & finial spire adorning the front lucarne!
    gy = -(uhy + 0.27)
    bm_add_cyl_between(bm_crimson, Vector((0.0, gy, 3.60)), Vector((0.0, gy, 4.08)), 0.036, 0.010, segs=7)
    bm_add_cyl_between(bm_gold, Vector((0.0, gy, 3.86)), Vector((0.0, gy, 3.94)), 0.044, 0.044, segs=7)
    # Carved gothic collar brace & gold fretwork inside the front gable triangle
    bm_add_beam_between(bm_crimson, Vector((-0.44, gy + 0.05, 3.22)), Vector((0.0, gy + 0.05, 3.64)), 0.052, 0.072, bevel=0.005)
    bm_add_beam_between(bm_crimson, Vector((0.44, gy + 0.05, 3.22)), Vector((0.0, gy + 0.05, 3.64)), 0.052, 0.072, bevel=0.005)
    bm_add_chamfer_box(bm_gold, Vector((0.0, gy + 0.04, 3.40)), (0.42, 0.040, 0.046), bevel=0.006)
    bm_add_cyl_between(bm_gold, Vector((0.0, gy + 0.04, 3.40)), Vector((0.0, gy + 0.04, 3.62)), 0.022, 0.022, segs=6)
    # Matching rear (+Y) lucarne dormer flush at rear mansard eave (zero slate clipping!)
    add_gable_dormer(
        bm_cream, bm_crimson, bm_glow, bm_iron,
        bm_slate_a, bm_slate_b, bm_lead,
        cx=0.0, front_y=uhy + 0.14, back_y=uhy - 0.34,
        z_bot=2.66, z_eave=3.18, z_peak=3.58,
        half_w=0.38, normal_y=1.0, tilt_deg=0.0, seed=556,
    )

    # Slim dressed-stone chimneys flanking the mansard crown
    for sx in (-1.0, 1.0):
        chx = sx * 0.96
        bm_add_chamfer_box(bm_stone, Vector((chx, 0.34, 3.74)), (0.30, 0.30, 0.82), bevel=0.012)
        bm_add_chamfer_box(bm_quoin, Vector((chx, 0.34, 4.14)), (0.38, 0.38, 0.075), bevel=0.010)

    # 5. Hanging Weaver's Shuttle Signboard beside front-left entrance + indigo dye tub!
    h1, h2 = add_wrought_iron_bracket(
        bm_iron,
        wall_pt=Vector((-1.32, -hy - 0.02, 1.38)),
        out_dir=Vector((0.0, -1.0, 0.0)),
        length=0.46, height=0.28,
    )
    sh_p = Vector((-1.32, -hy - 0.28, 1.14))
    bm_add_cyl_between(bm_iron, h1, sh_p + Vector((0, 0.12, 0.04)), 0.009, 0.009, segs=5)
    bm_add_cyl_between(bm_iron, h2, sh_p + Vector((0, -0.12, 0.04)), 0.009, 0.009, segs=5)
    # Pointed wooden weaver's shuttle with gold silk spool inside!
    bm_add_cyl_between(bm_walnut, sh_p + Vector((0, -0.22, 0)), sh_p + Vector((0, 0.0, 0)), 0.012, 0.056, segs=7)
    bm_add_cyl_between(bm_walnut, sh_p + Vector((0, 0.0, 0)), sh_p + Vector((0, 0.22, 0)), 0.056, 0.012, segs=7)
    bm_add_cyl_between(bm_gold, sh_p + Vector((0, -0.08, 0)), sh_p + Vector((0, 0.08, 0)), 0.062, 0.062, segs=8)

    # Indigo silk-dye wooden vat beside the right (+X) wall
    add_wooden_barrel(bm_walnut, bm_iron, bm_indigo, Vector((hx + 0.28, -0.24, 0.0)), radius=0.22, height=0.40)

    parts = [
        ("SW_Plinth", bm_plinth, mat_plinth, False),
        ("SW_Stone", bm_stone, mat_stone, False),
        ("SW_Quoins", bm_quoin, mat_quoin, False),
        ("SW_CreamPlaster", bm_cream, mat_cream, False),
        ("SW_CrimsonTimber", bm_crimson, mat_crimson, False),
        ("SW_Walnut", bm_walnut, mat_walnut, False),
        ("SW_MansardSlateA", bm_slate_a, mat_slate_a, False),
        ("SW_MansardSlateB", bm_slate_b, mat_slate_b, False),
        ("SW_LeadTrim", bm_lead, mat_lead, False),
        ("SW_Iron", bm_iron, mat_iron, True),
        ("SW_Glow", bm_glow, mat_glow, False),
        ("SW_SilkScarlet", bm_scarlet, mat_silk_scarlet, True),
        ("SW_SilkIndigo", bm_indigo, mat_silk_indigo, True),
        ("SW_SilkGold", bm_gold, mat_silk_gold, True),
        ("SW_SilkIvory", bm_ivory, mat_silk_ivory, False),
    ]
    finalize_and_export("bldg_valfoix_silk_weaver", parts, mobile_target_tris=6500)


if __name__ == "__main__":
    build_carters_guildhall()
    build_armorer_house()
    build_counting_house()
    build_apothecary()
    build_silk_weaver()
    print("[BATCH 5 VALFOIX GUILDS] ALL 5 BUILDINGS EXPORTED & QA-RENDERED!")
