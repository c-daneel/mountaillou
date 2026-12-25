"""
MONTAILLOU: THE SEVEN HEARTHS — Batch 6: Valfoix Civic Buildings & Ruined Sanctum Shrines (Blender 5.2.1)

Builds, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for:
  1. bldg_valfoix_south_bakery        — South Gate Bakery (corner stone/timber, terracotta mansard, twin brick chimneys, arched storefront & bread awning)
  2. bldg_valfoix_tribunal_courthouse — Valfoix Tribunal Courthouse (imposing Gothic civic stone hall, pointed portico, rose window, crenellated side parapets, clock-bell spire & crimson banner)
  3. bldg_valfoix_chancellery         — Magistrate's Chancellery (2-story ashlar limestone, stepped Occitan/Flemish gable, wrought-iron Juliet balcony, crimson wax-seal plaque)
  4. bldg_valfoix_watch_barracks      — Watch Barracks (fortified guardhouse, rooftop crenellations, projecting timber hoarding gallery, halberd/spear rack & glowing torch sconces)
  5. bldg_weeping_river_sanctum       — Weeping River Sanctum (moss-draped arched riverside rotunda, sunken stepped pool basin, 6 columns w/ 2 broken, willow vines & ice-blue votive candles)
  6. bldg_chapterhouse_dais           — Collapsed Chapterhouse Dais (ruined octagonal Gothic abbey dais, broken vault buttress ribs, shattered tracery arch, cracked altar & half-buried bronze bell)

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
# Shared Architectural Sculpting Helpers (Zero Z-Fighting, Watertight Solids)
# ---------------------------------------------------------------------------

def finalize_bmesh_dict(prefix, bm_map, mat_map, smooth_set=None):
    """Convert non-empty BMesh dict entries into Blender mesh objects."""
    if smooth_set is None:
        smooth_set = set()
    objs = []
    for key, bm in bm_map.items():
        if len(bm.verts) == 0:
            bm.free()
            continue
        objs.append(make_bmesh_obj(f"{prefix}_{key}", bm, mat_map[key], smooth=(key in smooth_set)))
    return objs


def bm_add_sphere(bm, center, radius, segs=10, rings=7, scale=(1.0, 1.0, 1.0)):
    """Add an ellipsoidal sphere directly into an existing BMesh."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(tmp, vec=Vector(scale), verts=tmp.verts)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)), verts=tmp.verts)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_oct_prism(bm, center_xy, z_bot, z_top, r_bot, r_top=None, sides=8, rot_z=math.pi / 8.0):
    """Watertight polygonal frustum/prism centered at (cx, cy)."""
    if r_top is None:
        r_top = r_bot
    cx, cy = center_xy
    rb = []
    rt = []
    for k in range(sides):
        a = rot_z + 2.0 * math.pi * k / sides
        ca, sa = math.cos(a), math.sin(a)
        rb.append(bm.verts.new(Vector((cx + ca * r_bot, cy + sa * r_bot, z_bot))))
        rt.append(bm.verts.new(Vector((cx + ca * r_top, cy + sa * r_top, z_top))))
    for k in range(sides):
        nk = (k + 1) % sides
        bm.faces.new((rb[k], rb[nk], rt[nk], rt[k]))
    bm.faces.new(list(reversed(rb)))
    bm.faces.new(rt)


def bm_add_annulus_ring(bm, center_xy, z_bot, z_top, r_in, r_out, segs=24, rot_z=0.0):
    """Watertight hollow cylindrical/polygonal ring wall (for pool basins, rims, turrets)."""
    cx, cy = center_xy
    bo, to, bi, ti = [], [], [], []
    for k in range(segs):
        a = rot_z + 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        bo.append(bm.verts.new(Vector((cx + ca * r_out, cy + sa * r_out, z_bot))))
        to.append(bm.verts.new(Vector((cx + ca * r_out, cy + sa * r_out, z_top))))
        bi.append(bm.verts.new(Vector((cx + ca * r_in, cy + sa * r_in, z_bot))))
        ti.append(bm.verts.new(Vector((cx + ca * r_in, cy + sa * r_in, z_top))))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((bo[k], bo[nk], to[nk], to[k]))   # outer
        bm.faces.new((ti[k], ti[nk], bi[nk], bi[k]))   # inner
        bm.faces.new((to[k], to[nk], ti[nk], ti[k]))   # top
        bm.faces.new((bi[k], bi[nk], bo[nk], bo[k]))   # bottom


def pointed_arch_points(cx, spring_z, half_w, arch_h, half_segs=7):
    """
    Compute (x, z) points along a crisp Gothic pointed ogive arch from right jamb
    (cx + half_w, spring_z) up to apex (cx, spring_z + arch_h) and down to left jamb
    (cx - half_w, spring_z).
    """
    pts = []
    # Right half: t in [0..1] from right jamb to apex
    for i in range(half_segs):
        t = i / float(half_segs)
        # Equilateral-style Gothic curve via circular arc parameterization
        ang = t * (math.pi * 0.5)
        x = cx + half_w * math.cos(ang) ** 1.15
        z = spring_z + arch_h * math.sin(ang) ** 0.85
        pts.append((x, z))
    pts.append((cx, spring_z + arch_h))
    # Left half: apex to left jamb
    for i in range(1, half_segs + 1):
        t = 1.0 - i / float(half_segs)
        ang = t * (math.pi * 0.5)
        x = cx - half_w * math.cos(ang) ** 1.15
        z = spring_z + arch_h * math.sin(ang) ** 0.85
        pts.append((x, z))
    return pts


def bm_add_pointed_arch_wall(bm, x_min, x_max, y_min, y_max, z_bot, z_top, arch_cx, arch_half_w, spring_z, arch_h, half_segs=7):
    """Watertight wall pierced by a full open pointed Gothic arch."""
    # Left & right piers
    if arch_cx - arch_half_w > x_min + 1e-4:
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * (x_min + arch_cx - arch_half_w), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            (arch_cx - arch_half_w - x_min, y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )
    if x_max > arch_cx + arch_half_w + 1e-4:
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * (arch_cx + arch_half_w + x_max), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            (x_max - (arch_cx + arch_half_w), y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )

    pts = pointed_arch_points(arch_cx, spring_z, arch_half_w, arch_h, half_segs=half_segs)
    f_in, f_out, b_in, b_out = [], [], [], []
    for ax, az in pts:
        f_in.append(bm.verts.new(Vector((ax, y_min, az))))
        f_out.append(bm.verts.new(Vector((ax, y_min, z_top))))
        b_in.append(bm.verts.new(Vector((ax, y_max, az))))
        b_out.append(bm.verts.new(Vector((ax, y_max, z_top))))
    n = len(pts) - 1
    for i in range(n):
        bm.faces.new((f_in[i], f_out[i], f_out[i + 1], f_in[i + 1]))
        bm.faces.new((b_in[i + 1], b_out[i + 1], b_out[i], b_in[i]))
        bm.faces.new((f_in[i], f_in[i + 1], b_in[i + 1], b_in[i]))
        bm.faces.new((f_out[i + 1], f_out[i], b_out[i], b_out[i + 1]))
    bm.faces.new((f_in[0], b_in[0], b_out[0], f_out[0]))
    bm.faces.new((f_out[-1], b_out[-1], b_in[-1], f_in[-1]))


def add_pointed_voussoirs(bm, arch_cx, y_face, normal_y, spring_z, arch_half_w, arch_h, stone_w=0.11, stone_d=0.08, half_segs=6):
    """Add sculpted protruding stone voussoir blocks tracing a pointed Gothic arch."""
    pts = pointed_arch_points(arch_cx, spring_z, arch_half_w + stone_w * 0.42, arch_h + stone_w * 0.48, half_segs=half_segs)
    for i in range(len(pts) - 1):
        p0 = Vector((pts[i][0], y_face + normal_y * (stone_d * 0.35), pts[i][1]))
        p1 = Vector((pts[i + 1][0], y_face + normal_y * (stone_d * 0.35), pts[i + 1][1]))
        bm_add_beam_between(bm, p0, p1, stone_d, stone_w * (1.08 if i in (half_segs - 1, half_segs) else 0.96), up_hint=Vector((0, normal_y, 0)), bevel=0.012)


def add_arched_door(bm_frame, bm_wood, bm_iron, center_bot, normal, width=0.66, height=1.24, studded=False, double_leaf=False):
    """Build a proud recessed stone/wood framed arched medieval door with iron hardware."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix(((right.x, n.x, up.x), (right.y, n.y, up.y), (right.z, n.z, up.z)))
    c = Vector(center_bot)
    arch_r = width * 0.5
    spring_h = height - arch_r

    # Stone/wood jamb posts + lintel/voussoir arch surround (+0.042 proud)
    jw = 0.085
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_frame,
            c + right * (sx * (width * 0.5 + jw * 0.45)) + n * 0.036 + up * (spring_h * 0.5),
            (jw, 0.092, spring_h),
            rot3,
            bevel=0.012,
        )
    # Arch voussoir surround stones
    segs = 9
    for i in range(segs):
        a0 = math.pi * (i / float(segs))
        a1 = math.pi * ((i + 1) / float(segs))
        am = 0.5 * (a0 + a1)
        r_mid = arch_r + jw * 0.45
        seg_len = r_mid * (a1 - a0) * 1.06
        pos = c + right * (math.cos(am) * r_mid) + up * (spring_h + math.sin(am) * r_mid) + n * 0.040
        v_rot = rot3 @ Matrix.Rotation(am - math.pi * 0.5, 3, "Y")
        bm_add_chamfer_box(bm_frame, pos, (seg_len, 0.098, jw * 1.12), v_rot, bevel=0.011)

    # Door oak leaf (+0.022 proud of wall, strictly recessed inside jambs)
    bm_add_chamfer_box(bm_wood, c + up * (spring_h * 0.5) + n * 0.020, (width * 0.98, 0.040, spring_h), rot3, bevel=0.005)
    # Arched upper door fan
    bm_add_cyl_between(
        bm_wood,
        c + up * spring_h + n * 0.002,
        c + up * spring_h + n * 0.040,
        arch_r * 0.98,
        arch_r * 0.98,
        segs=14,
        cap=True,
    )

    # Vertical plank grooves / astragal bar for double doors (+0.044)
    if double_leaf:
        bm_add_chamfer_box(bm_wood, c + up * (height * 0.48) + n * 0.044, (0.036, 0.020, height * 0.94), rot3, bevel=0.004)
        for sx in (-1.0, 1.0):
            # Forged iron strap hinges
            for hz in (height * 0.22, height * 0.58):
                bm_add_chamfer_box(
                    bm_iron,
                    c + right * (sx * (width * 0.30)) + up * hz + n * 0.046,
                    (width * 0.38, 0.016, 0.040),
                    rot3,
                    bevel=0.003,
                )
            # Ring pull handles
            bm_add_chamfer_box(
                bm_iron,
                c + right * (sx * 0.075) + up * (height * 0.44) + n * 0.056,
                (0.048, 0.028, 0.068),
                rot3,
                bevel=0.010,
            )
    else:
        for hz in (height * 0.22, height * 0.62):
            bm_add_chamfer_box(
                bm_iron,
                c - right * (width * 0.14) + up * hz + n * 0.045,
                (width * 0.68, 0.016, 0.042),
                rot3,
                bevel=0.003,
            )
        bm_add_chamfer_box(
            bm_iron,
            c + right * (width * 0.30) + up * (height * 0.44) + n * 0.056,
            (0.045, 0.026, 0.075),
            rot3,
            bevel=0.008,
        )

    if studded:
        for rz in (0.18, 0.36, 0.54, 0.72):
            for rx in (-0.34, -0.14, 0.14, 0.34):
                bm_add_chamfer_box(
                    bm_iron,
                    c + right * (width * rx) + up * (spring_h * rz) + n * 0.046,
                    (0.028, 0.020, 0.028),
                    rot3,
                    bevel=0.006,
                )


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
    overhang_x=0.22,
    overhang_y=0.08,
    courses=7,
    shingles_per_row=10,
    shingle_thick=0.028,
    seed=31,
):
    """Pitched shingled roof with ridge running along Y (for front-gabled buildings like the Chancellery)."""
    rng = random.Random(seed)
    dx_half = half_span_x + overhang_x
    dy_half = half_len_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_x
    slope_ang = math.atan2(rise, run)
    z_eave = z_eave + 0.045
    z_peak = z_peak + 0.045
    z_eave_tip = z_eave - overhang_x * (rise / run)
    slope_len = math.hypot(dx_half, z_peak - z_eave_tip)

    sheath_thick = 0.068
    for sx in (-1.0, 1.0):
        mid_x = cx + sx * (dx_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        ry = sx * slope_ang
        rmat = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((mid_x, cy, mid_z)) - n_out * (sheath_thick * 0.52),
            (slope_len + 0.04, dy_half * 2.0 - 0.02, sheath_thick),
            rmat,
            bevel=0.008,
        )

    # Shingle courses along X slopes
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24
    total_l = dy_half * 2.02
    base_sh_w = total_l / float(shingles_per_row)

    for sx in (-1.0, 1.0):
        ry = sx * slope_ang
        rmat_base = Matrix.Rotation(ry, 3, "Y")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((sx * math.cos(slope_ang), 0, -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            step_lift = 0.014 + 0.005 * (ci % 2)
            tilt_extra = -sx * math.radians(3.2)
            rmat_c = Matrix.Rotation(ry + tilt_extra, 3, "Y")

            stagger = (0.5 * base_sh_w) if (ci % 2 == 1) else 0.0
            n_row = shingles_per_row + (1 if ci % 2 == 1 else 0)
            for si in range(n_row):
                y0 = -dy_half * 1.01 - stagger + si * base_sh_w
                y1 = y0 + base_sh_w
                cy0 = max(-dy_half * 1.01, y0)
                cy1 = min(dy_half * 1.01, y1)
                sw = cy1 - cy0
                if sw < 0.05:
                    continue
                sh_y = cy + 0.5 * (cy0 + cy1)
                base_pt = Vector((cx, sh_y, z_peak)) + down_dir * (frac_down * slope_len)
                j_out = rng.uniform(-0.004, 0.007)
                j_rot = Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "X")
                target_bm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(
                    target_bm,
                    base_pt + n_out * (step_lift + j_out),
                    (sh_len, sw * 0.94, shingle_thick),
                    rmat_c @ j_rot,
                    bevel=0.005,
                    segs=1,
                )

    # Ridge cap along Y
    n_ridge = max(6, int(dy_half * 5.2))
    r_step = (dy_half * 2.02) / float(n_ridge)
    for ri in range(n_ridge):
        ry_pos = cy - dy_half * 1.01 + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((cx, ry_pos, z_peak + 0.055 + 0.005 * (ri % 2))),
            (0.19, r_step * 0.96, 0.088),
            bevel=0.022,
        )


def add_half_timber_grid(bm_oak, x0, x1, y0, y1, z0, z1, bays_x=3, bays_y=2, diag_x=True, diag_y=True):
    """Add cleanly proud (+0.030) medieval oak half-timbering posts, rails, and braces around an upper story."""
    out = 0.030
    bw, bt = 0.085, 0.072
    # Horizontal sill & eave plates
    for zb in (z0 + 0.04, z1 - 0.04):
        bm_add_chamfer_box(bm_oak, Vector((0.5 * (x0 + x1), y0 - out, zb)), (x1 - x0 + 0.12, bt, bw), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((0.5 * (x0 + x1), y1 + out, zb)), (x1 - x0 + 0.12, bt, bw), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((x0 - out, 0.5 * (y0 + y1), zb)), (bt, y1 - y0 + 0.12, bw), bevel=0.008)
        bm_add_chamfer_box(bm_oak, Vector((x1 + out, 0.5 * (y0 + y1), zb)), (bt, y1 - y0 + 0.12, bw), bevel=0.008)

    # Corner posts
    for px in (x0 - out * 0.7, x1 + out * 0.7):
        for py in (y0 - out * 0.7, y1 + out * 0.7):
            bm_add_chamfer_box(bm_oak, Vector((px, py, 0.5 * (z0 + z1))), (0.11, 0.11, z1 - z0 + 0.02), bevel=0.010)

    # Intermediate posts & diagonal braces on -Y and +Y
    for iy in range(1, bays_x):
        px = x0 + (x1 - x0) * (iy / float(bays_x))
        for py in (y0 - out, y1 + out):
            bm_add_chamfer_box(bm_oak, Vector((px, py, 0.5 * (z0 + z1))), (bw * 0.9, bt, z1 - z0), bevel=0.008)
    if diag_x:
        step_x = (x1 - x0) / float(bays_x)
        for py in (y0 - out, y1 + out):
            bm_add_beam_between(bm_oak, Vector((x0 + 0.06, py, z0 + 0.08)), Vector((x0 + step_x - 0.04, py, z1 - 0.08)), bt * 0.9, bw * 0.78, up_hint=Vector((0, 1, 0)))
            bm_add_beam_between(bm_oak, Vector((x1 - 0.06, py, z0 + 0.08)), Vector((x1 - step_x + 0.04, py, z1 - 0.08)), bt * 0.9, bw * 0.78, up_hint=Vector((0, 1, 0)))

    # Intermediate posts & diagonal braces on -X and +X
    for ix in range(1, bays_y):
        py = y0 + (y1 - y0) * (ix / float(bays_y))
        for px in (x0 - out, x1 + out):
            bm_add_chamfer_box(bm_oak, Vector((px, py, 0.5 * (z0 + z1))), (bt, bw * 0.9, z1 - z0), bevel=0.008)
    if diag_y:
        step_y = (y1 - y0) / float(bays_y)
        for px in (x0 - out, x1 + out):
            bm_add_beam_between(bm_oak, Vector((px, y0 + 0.06, z0 + 0.08)), Vector((px, y0 + step_y - 0.04, z1 - 0.08)), bt * 0.9, bw * 0.78, up_hint=Vector((1, 0, 0)))
            bm_add_beam_between(bm_oak, Vector((px, y1 - 0.06, z0 + 0.08)), Vector((px, y1 - step_y + 0.04, z1 - 0.08)), bt * 0.9, bw * 0.78, up_hint=Vector((1, 0, 0)))


def add_stone_steps(bm, cx, y_front, z_bot, z_top, width, depth, num_steps=3):
    """Build grounded stepped stone stairways descending toward -Y from y_front."""
    step_h = (z_top - z_bot) / float(num_steps)
    step_d = depth / float(num_steps)
    for i in range(num_steps):
        h = (num_steps - i) * step_h
        w = width + i * 0.10
        y_center = y_front - (i + 0.5) * step_d
        bm_add_chamfer_box(bm, Vector((cx, y_center, z_bot + h * 0.5)), (w, step_d * 1.05, h), bevel=0.015)


def add_torch_sconce(bm_iron, bm_wood, bm_flame, bm_flame_core, pos, normal):
    """Wall-mounted medieval forged-iron torch sconce with glowing flame."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix(((right.x, n.x, up.x), (right.y, n.y, up.y), (right.z, n.z, up.z)))
    p = Vector(pos)

    # Wall mounting backplate (+0.020 proud)
    bm_add_chamfer_box(bm_iron, p + n * 0.022, (0.085, 0.032, 0.22), rot3, bevel=0.008)
    # Forged angled bracket ring
    ring_c = p + n * 0.14 + up * 0.04
    bm_add_beam_between(bm_iron, p + n * 0.02 - up * 0.07, ring_c - up * 0.02, 0.024, 0.024, bevel=0.004)
    bm_add_beam_between(bm_iron, p + n * 0.02 + up * 0.05, ring_c + up * 0.04, 0.024, 0.024, bevel=0.004)
    # Wooden torch shaft angled gently outward
    t_bot = ring_c - n * 0.03 - up * 0.18
    t_top = ring_c + n * 0.07 + up * 0.16
    bm_add_cyl_between(bm_wood, t_bot, t_top, 0.022, 0.034, segs=8)
    # Iron fire basket collar
    bm_add_cyl_between(bm_iron, t_top - (t_top - t_bot).normalized() * 0.04, t_top + (t_top - t_bot).normalized() * 0.03, 0.042, 0.056, segs=8)
    # Glowing flame plume (outer warm orange + bright inner core)
    f_base = t_top + up * 0.055
    bm_add_sphere(bm_flame, f_base, 0.068, segs=8, rings=6, scale=(0.82, 0.82, 1.65))
    bm_add_sphere(bm_flame, f_base + up * 0.085, 0.040, segs=7, rings=5, scale=(0.75, 0.75, 1.55))
    bm_add_sphere(bm_flame_core, f_base + up * 0.015, 0.038, segs=7, rings=5, scale=(0.78, 0.78, 1.35))


def add_hanging_banner(bm_iron, bm_cloth, bm_gold, anchor_pos, normal, width=0.46, length=0.95):
    """Hanging civic cloth banner with forged iron crossbar, golden border & subtle wind ripple."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()
    rot3 = Matrix(((right.x, n.x, up.x), (right.y, n.y, up.y), (right.z, n.z, up.z)))
    a = Vector(anchor_pos)

    # Iron wall bracket + horizontal crossbar spear
    bar_c = a + n * 0.13
    bm_add_beam_between(bm_iron, a + n * 0.01, bar_c, 0.026, 0.026)
    bm_add_cyl_between(bm_iron, bar_c - right * (width * 0.65), bar_c + right * (width * 0.65), 0.018, 0.018, segs=8)
    for sx in (-1.0, 1.0):
        bm_add_sphere(bm_gold, bar_c + right * (sx * (width * 0.68)), 0.030, segs=7, rings=5)

    # Banner cloth body built as 5 subtly rippled overlapping segments tapering to a V swallowtail
    segs_v = 5
    seg_h = length / float(segs_v)
    for i in range(segs_v):
        t0 = i / float(segs_v)
        t1 = (i + 1) / float(segs_v)
        tm = 0.5 * (t0 + t1)
        ripple = math.sin(tm * math.pi * 1.4) * 0.032
        w_cur = width * (1.0 - 0.04 * tm)
        zc = -tm * length
        if i < segs_v - 1:
            bm_add_chamfer_box(bm_cloth, bar_c + n * ripple + up * zc, (w_cur, 0.028, seg_h * 1.12), rot3, bevel=0.005)
        else:
            # Pointed swallowtail tips left & right
            for sx in (-1.0, 1.0):
                bm_add_chamfer_box(
                    bm_cloth,
                    bar_c + right * (sx * w_cur * 0.27) + n * (ripple + 0.01) + up * (zc + 0.02),
                    (w_cur * 0.42, 0.026, seg_h * 1.15),
                    rot3 @ Matrix.Rotation(sx * math.radians(10), 3, "Y"),
                    bevel=0.005,
                )

    # Gold border stripes & central diamond heraldic crest proud by +0.018 on front face
    bm_add_chamfer_box(bm_gold, bar_c + n * 0.020 - up * 0.045, (width * 0.96, 0.018, 0.048), rot3, bevel=0.003)
    bm_add_chamfer_box(
        bm_gold,
        bar_c + n * 0.042 - up * (length * 0.40),
        (width * 0.36, 0.020, width * 0.36),
        rot3 @ Matrix.Rotation(math.radians(45), 3, "Y"),
        bevel=0.004,
    )


def add_mansard_terracotta_roof(bm_tile_a, bm_tile_b, bm_ridge, bm_wood, cx, cy, hx, hy, z_eave, z_break, z_peak, seed=19):
    """
    Build a classic French/Occitan terracotta mansard roof:
    - Steep lower curb slope rising from (hx+0.20, hy+0.20, z_eave) to (hx*0.74, hy*0.72, z_break)
    - Shallower upper hipped cap rising from z_break to a short ridge at z_peak
    - Overlapping staggered terracotta shingles on all 4 lower curb faces + upper hip cap
    """
    rng = random.Random(seed)
    oh = 0.20
    lx0, ly0 = hx + oh, hy + oh
    lx1, ly1 = hx * 0.72, hy * 0.68
    rx_top = hx * 0.36  # short top ridge half-length along X

    # 1. Solid watertight dark timber sheathing core (lower frustum + upper hipped cap)
    v_bot = [
        bm_wood.verts.new(Vector((cx - lx0 + 0.04, cy - ly0 + 0.04, z_eave - 0.03))),
        bm_wood.verts.new(Vector((cx + lx0 - 0.04, cy - ly0 + 0.04, z_eave - 0.03))),
        bm_wood.verts.new(Vector((cx + lx0 - 0.04, cy + ly0 - 0.04, z_eave - 0.03))),
        bm_wood.verts.new(Vector((cx - lx0 + 0.04, cy + ly0 - 0.04, z_eave - 0.03))),
    ]
    v_mid = [
        bm_wood.verts.new(Vector((cx - lx1, cy - ly1, z_break))),
        bm_wood.verts.new(Vector((cx + lx1, cy - ly1, z_break))),
        bm_wood.verts.new(Vector((cx + lx1, cy + ly1, z_break))),
        bm_wood.verts.new(Vector((cx - lx1, cy + ly1, z_break))),
    ]
    v_pk_l = bm_wood.verts.new(Vector((cx - rx_top, cy, z_peak)))
    v_pk_r = bm_wood.verts.new(Vector((cx + rx_top, cy, z_peak)))

    for k in range(4):
        nk = (k + 1) % 4
        bm_wood.faces.new((v_bot[k], v_bot[nk], v_mid[nk], v_mid[k]))
    bm_wood.faces.new(list(reversed(v_bot)))
    # Upper hip faces
    bm_wood.faces.new((v_mid[0], v_mid[1], v_pk_r, v_pk_l))
    bm_wood.faces.new((v_mid[2], v_mid[3], v_pk_l, v_pk_r))
    bm_wood.faces.new((v_mid[1], v_mid[2], v_pk_r))
    bm_wood.faces.new((v_mid[3], v_mid[0], v_pk_l))

    # Helper to tile a trapezoidal roof slope with staggered terracotta tiles
    def tile_quad(p_bl, p_br, p_tr, p_tl, courses, cols):
        e_bot = (p_br - p_bl).normalized()
        up_slope = ((p_tl + p_tr) * 0.5 - (p_bl + p_br) * 0.5)
        slope_len = up_slope.length
        u_dir = up_slope.normalized()
        nrm = e_bot.cross(u_dir).normalized()
        # Ensure normal points outward/upward
        if nrm.z < -0.1:
            nrm = -nrm
        rot3 = Matrix(((e_bot.x, u_dir.x, nrm.x), (e_bot.y, u_dir.y, nrm.y), (e_bot.z, u_dir.z, nrm.z)))
        tile_h = (slope_len / float(courses)) * 1.24
        for ci in range(courses):
            f = (ci + 0.5) / float(courses)
            left_p = p_bl.lerp(p_tl, f)
            right_p = p_br.lerp(p_tr, f)
            row_w = (right_p - left_p).length
            nc = max(2, int(round(cols * (row_w / max(0.3, (p_br - p_bl).length)))))
            step_w = row_w / float(nc)
            for si in range(nc):
                tf = (si + 0.5) / float(nc)
                pos = left_p.lerp(right_p, tf) + nrm * (0.022 + 0.006 * (ci % 2) + rng.uniform(-0.003, 0.005))
                t_bm = bm_tile_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_tile_b
                tilt = Matrix.Rotation(math.radians(-4.5), 3, "X")
                bm_add_chamfer_box(t_bm, pos, (step_w * 0.92, tile_h, 0.028), rot3 @ tilt, bevel=0.006)

    # 2. Lower mansard skirt tiles on all 4 sides
    b0 = Vector((cx - lx0, cy - ly0, z_eave))
    b1 = Vector((cx + lx0, cy - ly0, z_eave))
    b2 = Vector((cx + lx0, cy + ly0, z_eave))
    b3 = Vector((cx - lx0, cy + ly0, z_eave))
    m0 = Vector((cx - lx1, cy - ly1, z_break))
    m1 = Vector((cx + lx1, cy - ly1, z_break))
    m2 = Vector((cx + lx1, cy + ly1, z_break))
    m3 = Vector((cx - lx1, cy + ly1, z_break))
    pl = Vector((cx - rx_top, cy, z_peak))
    pr = Vector((cx + rx_top, cy, z_peak))

    tile_quad(b0, b1, m1, m0, courses=3, cols=7)  # front -Y
    tile_quad(b2, b3, m3, m2, courses=3, cols=7)  # back +Y
    tile_quad(b1, b2, m2, m1, courses=3, cols=6)  # right +X
    tile_quad(b3, b0, m0, m3, courses=3, cols=6)  # left -X

    # 3. Upper hip cap tiles on all 4 sides
    tile_quad(m0, m1, pr, pl, courses=2, cols=5)
    tile_quad(m2, m3, pl, pr, courses=2, cols=5)
    tile_quad(m1, m2, pr, pr + Vector((0, 0.01, 0)), courses=2, cols=3)
    tile_quad(m3, m0, pl, pl - Vector((0, 0.01, 0)), courses=2, cols=3)

    # 4. Terracotta hip curb molding & ridge cap tiles
    for pa, pb in [(m0, m1), (m1, m2), (m2, m3), (m3, m0), (b0, m0), (b1, m1), (b2, m2), (b3, m3), (m0, pl), (m3, pl), (m1, pr), (m2, pr)]:
        bm_add_beam_between(bm_ridge, pa + Vector((0, 0, 0.02)), pb + Vector((0, 0, 0.02)), 0.095, 0.085, bevel=0.018)
    # Crest ridge cap
    for i in range(6):
        t = (i + 0.5) / 6.0
        bm_add_chamfer_box(bm_ridge, pl.lerp(pr, t) + Vector((0, 0, 0.048)), (rx_top * 0.36, 0.16, 0.085), bevel=0.022)


# ===========================================================================
# 1. bldg_valfoix_south_bakery — South Gate Bakery
# ===========================================================================

def build_bldg_valfoix_south_bakery():
    clear_scene()
    rng = random.Random(601)

    mats = {
        "plinth": make_pbr_mat("Bak_Plinth", "#69645c", roughness=0.88, mobile_mat_type=0),
        "stone": make_pbr_mat("Bak_Stone", "#8f816d", roughness=0.86, mobile_mat_type=0),
        "quoin": make_pbr_mat("Bak_Quoin", "#a69882", roughness=0.83, mobile_mat_type=0),
        "plaster": make_pbr_mat("Bak_Plaster", "#dec9a4", roughness=0.85, mobile_mat_type=0),
        "oak": make_pbr_mat("Bak_Oak", "#4a3423", roughness=0.80, mobile_mat_type=0),
        "door": make_pbr_mat("Bak_Door", "#64442b", roughness=0.78, mobile_mat_type=0),
        "shutter": make_pbr_mat("Bak_Shutter", "#4a6147", roughness=0.78, mobile_mat_type=0),
        "brick_a": make_pbr_mat("Bak_BrickA", "#9e4e38", roughness=0.86, mobile_mat_type=0),
        "brick_b": make_pbr_mat("Bak_BrickB", "#823d2b", roughness=0.88, mobile_mat_type=0),
        "terra_a": make_pbr_mat("Bak_TerraA", "#bc5a36", roughness=0.78, mobile_mat_type=0),
        "terra_b": make_pbr_mat("Bak_TerraB", "#a04829", roughness=0.80, mobile_mat_type=0),
        "ridge": make_pbr_mat("Bak_Ridge", "#8c3d23", roughness=0.76, mobile_mat_type=0),
        "awning": make_pbr_mat("Bak_Awning", "#7c4c30", roughness=0.82, mobile_mat_type=0),
        "bread": make_pbr_mat("Bak_Bread", "#cc8c3e", roughness=0.84, mobile_mat_type=0),
        "bread_dk": make_pbr_mat("Bak_BreadDk", "#9c6224", roughness=0.86, mobile_mat_type=0),
        "flour": make_pbr_mat("Bak_Flour", "#ece4d2", roughness=0.90, mobile_mat_type=0),
        "iron": make_pbr_mat("Bak_Iron", "#282b30", metallic=0.76, roughness=0.40, mobile_mat_type=1),
        "glow": make_pbr_mat("Bak_Glow", "#ffb842", roughness=0.28, emission_hex="#ff9f26", emission_strength=2.4, mobile_mat_type=3),
        "soot": make_pbr_mat("Bak_Soot", "#1f1d1c", roughness=0.92, mobile_mat_type=0),
    }
    bms = {k: bmesh.new() for k in mats}

    cx, cy = -0.06, 0.02
    hx, hy = 1.32, 1.04
    z_plinth = 0.20
    z_gnd_top = 1.46
    z_eave = 2.48
    z_break = 3.24
    z_peak = 3.68

    # 1. Grounded cobblestone & flagstone corner plinth (extends front slightly for bread stall & barrels!)
    bm_add_chamfer_box(bms["plinth"], Vector((cx, cy - 0.14, z_plinth * 0.5)), (hx * 2.0 + 0.44, hy * 2.0 + 0.58, z_plinth), bevel=0.036)
    for sx in (-1.0, 1.0):
        for i in range(5):
            fy = cy - hy - 0.20 + (2.0 * hy + 0.18) * (i / 4.0)
            bm_add_chamfer_box(bms["stone"], Vector((cx + sx * (hx + 0.17), fy, 0.10)), (0.12, 0.28, 0.18), bevel=0.018)

    # 2. Ground floor sandstone masonry + corner quoins + wall relief stones
    bm_add_chamfer_box(bms["stone"], Vector((cx, cy, 0.5 * (z_plinth + z_gnd_top))), (hx * 2.0, hy * 2.0, z_gnd_top - z_plinth), bevel=0.016)
    add_corner_quoins(bms["quoin"], cx, cy, hx, hy, z_plinth, z_gnd_top - 0.02, courses=6, q_len=0.28, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bms["quoin"], Vector((cx, cy + hy, 0.85)), Vector((0, 1, 0)), Vector((1, 0, 0)), 2.1, z_plinth + 0.06, z_gnd_top - 0.08, count=12, depth=0.026, rng=rng)
    add_rustic_wall_stones(bms["quoin"], Vector((cx - hx, cy, 0.85)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.6, z_plinth + 0.06, z_gnd_top - 0.08, count=9, depth=0.026, rng=rng)

    # 3. Upper jettied cream-ochre half-timbered story (+0.07 jetty overhang)
    uhx, uhy = hx + 0.07, hy + 0.07
    bm_add_chamfer_box(bms["plaster"], Vector((cx, cy, 0.5 * (z_gnd_top + z_eave))), (uhx * 2.0, uhy * 2.0, z_eave - z_gnd_top), bevel=0.014)
    # Timber jetty corbels supporting upper story
    for ix in range(7):
        bx = cx - hx + 0.18 + (2.0 * hx - 0.36) * (ix / 6.0)
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bms["oak"], Vector((bx, cy + sy * (hy + 0.04), z_gnd_top - 0.06)), (0.075, 0.14, 0.11), bevel=0.008)
    add_half_timber_grid(bms["oak"], cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_gnd_top, z_eave, bays_x=4, bays_y=3, diag_x=True, diag_y=True)

    # 4. Warm terracotta mansard roof + charming front mansard dormer!
    add_mansard_terracotta_roof(bms["terra_a"], bms["terra_b"], bms["ridge"], bms["oak"], cx, cy, uhx, uhy, z_eave, z_break, z_peak, seed=61)
    # Front central mansard dormer projecting from -Y curb slope
    dm_x, dm_y, dm_z = cx - 0.15, cy - uhy + 0.10, z_eave + 0.38
    bm_add_gable_prism(bms["plaster"], dm_x - 0.34, dm_x + 0.34, dm_y - 0.34, dm_y + 0.36, z_eave + 0.05, z_eave + 0.58, z_eave + 0.86, ridge_axis="Y")
    # Dormer pitched mini-roof
    for sx in (-1.0, 1.0):
        ang = sx * math.atan2(0.28, 0.34)
        rm = Matrix.Rotation(ang, 3, "Y")
        bm_add_chamfer_box(bms["terra_a"], Vector((dm_x + sx * 0.21, dm_y - 0.02, z_eave + 0.72)), (0.48, 0.78, 0.055), rm, bevel=0.008)
    bm_add_chamfer_box(bms["ridge"], Vector((dm_x, dm_y - 0.02, z_eave + 0.90)), (0.11, 0.80, 0.065), bevel=0.015)
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((dm_x, dm_y - 0.34, dm_z)), Vector((0, -1, 0)), width=0.38, height=0.40, has_shutters=False)

    # 5. Twin tall brick chimney stacks + domed bakery brick oven bulge on +X!
    oven_x = cx + hx + 0.26
    bm_add_chamfer_box(bms["brick_a"], Vector((oven_x, cy + 0.22, 0.72)), (0.58, 1.08, 1.06), bevel=0.045)
    bm_add_chamfer_box(bms["brick_b"], Vector((oven_x, cy + 0.22, 1.30)), (0.64, 1.12, 0.14), bevel=0.030)
    # Sloped terracotta oven cap
    bm_add_chamfer_box(bms["terra_b"], Vector((oven_x - 0.02, cy + 0.22, 1.48)), (0.66, 1.16, 0.10), Matrix.Rotation(math.radians(24), 3, "Y"), bevel=0.012)
    # Twin tall kiln-brick chimney shafts rising from the oven & back wall
    for chi, (chx, chy, ch_top) in enumerate([(oven_x - 0.02, cy + 0.44, 4.18), (oven_x - 0.02, cy - 0.10, 3.96)]):
        # Shaft
        bm_add_chamfer_box(bms["brick_a"], Vector((chx, chy, 0.5 * (1.35 + ch_top - 0.16))), (0.38, 0.36, ch_top - 1.51), bevel=0.016)
        # Corbeled brick crown bands
        bm_add_chamfer_box(bms["brick_b"], Vector((chx, chy, ch_top - 0.14)), (0.46, 0.44, 0.085), bevel=0.014)
        bm_add_chamfer_box(bms["quoin"], Vector((chx, chy, ch_top - 0.04)), (0.50, 0.48, 0.085), bevel=0.016)
        bm_add_chamfer_box(bms["soot"], Vector((chx, chy, ch_top + 0.012)), (0.28, 0.26, 0.024), bevel=0.0)
        # Brick quoin texture bands along shaft
        for bz in (1.75, 2.25, 2.75, 3.25, 3.60):
            if bz < ch_top - 0.22:
                bm_add_chamfer_box(bms["brick_b"], Vector((chx, chy, bz)), (0.41, 0.39, 0.075), bevel=0.008)

    # 6. Wide arched bakery storefront window (-Y, left-center)
    win_cx = cx - 0.36
    win_y = cy - hy
    win_w, win_h = 1.24, 0.88
    win_z_bot = z_plinth + 0.44
    # Stone sill & jambs
    bm_add_chamfer_box(bms["quoin"], Vector((win_cx, win_y - 0.06, win_z_bot - 0.04)), (win_w + 0.28, 0.18, 0.095), bevel=0.014)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bms["quoin"], Vector((win_cx + sx * (win_w * 0.5 + 0.05), win_y - 0.036, win_z_bot + 0.26)), (0.10, 0.095, 0.54), bevel=0.012)
    # Wide segmented stone arch voussoirs over storefront window
    n_v = 11
    arch_r = win_w * 0.56
    arch_cy_z = win_z_bot + 0.44
    for i in range(n_v):
        a0 = math.radians(22 + i * (136.0 / n_v))
        a1 = math.radians(22 + (i + 1) * (136.0 / n_v))
        am = 0.5 * (a0 + a1)
        pos = Vector((win_cx + math.cos(am) * arch_r, win_y - 0.044, arch_cy_z + math.sin(am) * (arch_r * 0.55)))
        bm_add_chamfer_box(
            bms["quoin" if i % 2 == 0 else "brick_a"],
            pos,
            (0.145, 0.105, 0.115),
            Matrix.Rotation(am - math.pi * 0.5, 3, "Y"),
            bevel=0.012,
        )
    # Warm glowing storefront glass pane (+0.020 proud) + oak mullion grid (+0.040 proud)
    bm_add_chamfer_box(bms["glow"], Vector((win_cx, win_y - 0.020, win_z_bot + 0.34)), (win_w * 0.96, 0.022, 0.68), bevel=0.0)
    for mx in (-0.32, 0.0, 0.32):
        bm_add_chamfer_box(bms["oak"], Vector((win_cx + mx, win_y - 0.038, win_z_bot + 0.34)), (0.032, 0.024, 0.70), bevel=0.004)
    for mz in (0.18, 0.44):
        bm_add_chamfer_box(bms["oak"], Vector((win_cx, win_y - 0.038, win_z_bot + mz)), (win_w * 0.98, 0.024, 0.032), bevel=0.004)

    # 7. Wooden bread-display shelf with crusty loaves + flour barrels under a sloped shingled awning!
    # Sturdy timber display bench/shelf directly below storefront window
    shelf_y = win_y - 0.24
    shelf_z = z_plinth + 0.36
    bm_add_chamfer_box(bms["oak"], Vector((win_cx, shelf_y, shelf_z)), (win_w + 0.10, 0.36, 0.055), bevel=0.008)
    for sx in (-0.54, 0.0, 0.54):
        bm_add_chamfer_box(bms["oak"], Vector((win_cx + sx, shelf_y - 0.10, z_plinth + 0.18)), (0.065, 0.065, 0.36), bevel=0.006)
        bm_add_beam_between(bms["oak"], Vector((win_cx + sx, win_y - 0.02, z_plinth + 0.16)), Vector((win_cx + sx, shelf_y - 0.12, shelf_z - 0.02)), 0.05, 0.05)
    # Sculpted crusty golden bread loaves (round boules & long batards!) on the wooden shelf
    loaf_specs = [
        (win_cx - 0.42, shelf_y - 0.02, 0.11, (1.15, 0.85, 0.68), "bread"),
        (win_cx - 0.20, shelf_y + 0.03, 0.10, (1.25, 0.75, 0.62), "bread_dk"),
        (win_cx + 0.02, shelf_y - 0.03, 0.11, (1.05, 0.95, 0.72), "bread"),
        (win_cx + 0.24, shelf_y + 0.02, 0.10, (1.30, 0.70, 0.60), "bread"),
        (win_cx + 0.44, shelf_y - 0.02, 0.10, (1.00, 0.92, 0.68), "bread_dk"),
        # Second stacked boule
        (win_cx - 0.31, shelf_y + 0.01, 0.085, (1.05, 0.90, 0.65), "bread"),
        (win_cx + 0.14, shelf_y - 0.01, 0.085, (1.10, 0.85, 0.62), "bread_dk"),
    ]
    for idx, (lx, ly, lr, sc, lmat) in enumerate(loaf_specs):
        lz = shelf_z + 0.065 + (0.085 if idx >= 5 else 0.0)
        bm_add_sphere(bms[lmat], Vector((lx, ly, lz)), lr, segs=10, rings=6, scale=sc)
        # Flour dusting ridge on top of bread
        bm_add_chamfer_box(bms["flour"], Vector((lx, ly, lz + lr * sc[2] * 0.86)), (lr * 0.75, lr * 0.28, 0.014), rot_deg(0, 0, rng.uniform(-20, 20)), bevel=0.004)

    # Sloped shingled wooden awning shielding the storefront & bread display (mounted cleanly above the storefront arch!)
    aw_w = win_w + 0.42
    aw_y_back = win_y - 0.02
    aw_y_front = win_y - 0.52
    aw_z_back = z_gnd_top + 0.06
    aw_z_front = z_gnd_top - 0.15
    aw_ang = math.atan2(aw_z_back - aw_z_front, aw_y_back - aw_y_front)
    aw_rot = Matrix.Rotation(aw_ang, 3, "X")
    aw_mid = Vector((win_cx, 0.5 * (aw_y_back + aw_y_front), 0.5 * (aw_z_back + aw_z_front)))
    aw_len = math.hypot(aw_y_back - aw_y_front, aw_z_back - aw_z_front)
    bm_add_chamfer_box(bms["oak"], aw_mid - Vector((0, 0, 0.03)), (aw_w, aw_len, 0.048), aw_rot, bevel=0.006)
    # Awning shingles (2 rows x 6 cols)
    for ci in range(2):
        f = (ci + 0.5) / 2.0
        for si in range(6):
            sx_pos = win_cx - aw_w * 0.46 + (aw_w * 0.92) * ((si + 0.5) / 6.0)
            p_row = Vector((sx_pos, aw_y_front + (aw_y_back - aw_y_front) * f, aw_z_front + (aw_z_back - aw_z_front) * f + 0.024))
            bm_add_chamfer_box(
                bms["awning" if (ci + si) % 2 == 0 else "terra_b"],
                p_row,
                (aw_w / 6.4, aw_len / 1.85, 0.024),
                Matrix.Rotation(aw_ang - math.radians(4.0), 3, "X"),
                bevel=0.005,
            )
    # Diagonal oak awning support brackets
    for sx in (-1.0, 1.0):
        bx = win_cx + sx * (aw_w * 0.44)
        bm_add_beam_between(bms["oak"], Vector((bx, win_y - 0.02, aw_z_front - 0.28)), Vector((bx, aw_y_front + 0.06, aw_z_front - 0.02)), 0.055, 0.055)

    # Two oak flour barrels + overflowing flour mound + plump flour sack at front-left corner
    add_wooden_barrel(bms["door"], bms["iron"], bms["flour"], Vector((cx - hx - 0.06, win_y - 0.22, z_plinth - 0.01)), radius=0.19, height=0.44)
    bm_add_sphere(bms["flour"], Vector((cx - hx - 0.06, win_y - 0.22, z_plinth + 0.41)), 0.135, segs=10, rings=6, scale=(1.0, 1.0, 0.55))
    add_wooden_barrel(bms["door"], bms["iron"], None, Vector((cx - hx + 0.24, win_y - 0.32, z_plinth - 0.01)), radius=0.17, height=0.38)
    # Plump burlap flour sack leaning against barrel
    bm_add_sphere(bms["flour"], Vector((cx - hx - 0.02, win_y + 0.14, z_plinth + 0.19)), 0.16, segs=9, rings=6, scale=(0.88, 0.92, 1.25))

    # 8. Bakery arched entrance door (-Y, right) + wrought-iron hanging bakery sign
    door_x = cx + 0.78
    add_arched_door(bms["quoin"], bms["door"], bms["iron"], Vector((door_x, win_y, z_plinth)), Vector((0, -1, 0)), width=0.64, height=1.12)
    bm_add_chamfer_box(bms["quoin"], Vector((door_x, win_y - 0.14, z_plinth * 0.55)), (0.78, 0.26, 0.14), bevel=0.015)
    # Hanging wrought-iron sign bracket + wooden bread-sign medallion
    sign_p = Vector((cx + 0.34, win_y - 0.02, z_gnd_top + 0.22))
    bm_add_beam_between(bms["iron"], sign_p, sign_p + Vector((0, -0.44, 0)), 0.024, 0.024)
    bm_add_beam_between(bms["iron"], sign_p + Vector((0, 0, -0.22)), sign_p + Vector((0, -0.34, 0)), 0.020, 0.020)
    bm_add_cyl_between(bms["oak"], sign_p + Vector((-0.022, -0.28, -0.20)), sign_p + Vector((0.022, -0.28, -0.20)), 0.15, 0.15, segs=12)
    bm_add_cyl_between(bms["bread"], sign_p + Vector((-0.030, -0.28, -0.20)), sign_p + Vector((0.030, -0.28, -0.20)), 0.095, 0.095, segs=10)

    # 9. Upper-story medieval windows with sage-green shutters on front, left, and back
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((cx - 0.54, cy - uhy, z_gnd_top + 0.50)), Vector((0, -1, 0)), width=0.46, height=0.48, has_shutters=True)
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((cx + 0.68, cy - uhy, z_gnd_top + 0.50)), Vector((0, -1, 0)), width=0.46, height=0.48, has_shutters=True)
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((cx - uhx, cy - 0.18, z_gnd_top + 0.50)), Vector((-1, 0, 0)), width=0.46, height=0.48, has_shutters=True)
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((cx - 0.35, cy + uhy, z_gnd_top + 0.50)), Vector((0, 1, 0)), width=0.46, height=0.48, has_shutters=True)
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((cx + 0.55, cy + uhy, z_gnd_top + 0.50)), Vector((0, 1, 0)), width=0.46, height=0.48, has_shutters=True)
    # Corner ground-floor side window on -X
    add_medieval_window(bms["oak"], bms["glow"], bms["iron"], bms["shutter"], Vector((cx - hx, cy + 0.18, z_plinth + 0.68)), Vector((-1, 0, 0)), width=0.44, height=0.48, has_shutters=True)

    objs = finalize_bmesh_dict("Bakery", bms, mats, smooth_set={"bread", "bread_dk", "flour"})
    export_and_verify_terrain("bldg_valfoix_south_bakery", objs, mobile_target_tris=6500)


# ===========================================================================
# 2. bldg_valfoix_tribunal_courthouse — Valfoix Tribunal Courthouse
# ===========================================================================

def build_bldg_valfoix_tribunal_courthouse():
    clear_scene()
    rng = random.Random(602)

    mats = {
        "plinth": make_pbr_mat("Crt_Plinth", "#6f6b64", roughness=0.88, mobile_mat_type=0),
        "stone": make_pbr_mat("Crt_Stone", "#9a9489", roughness=0.85, mobile_mat_type=0),
        "trim": make_pbr_mat("Crt_Trim", "#b6afa2", roughness=0.81, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("Crt_StoneDk", "#7a756c", roughness=0.87, mobile_mat_type=0),
        "slate_a": make_pbr_mat("Crt_SlateA", "#3a4657", roughness=0.76, mobile_mat_type=0),
        "slate_b": make_pbr_mat("Crt_SlateB", "#2e3847", roughness=0.78, mobile_mat_type=0),
        "ridge": make_pbr_mat("Crt_Ridge", "#556172", roughness=0.78, mobile_mat_type=0),
        "oak": make_pbr_mat("Crt_Oak", "#413022", roughness=0.80, mobile_mat_type=0),
        "iron": make_pbr_mat("Crt_Iron", "#262930", metallic=0.80, roughness=0.38, mobile_mat_type=1),
        "gold": make_pbr_mat("Crt_Gold", "#c99f3c", metallic=0.76, roughness=0.34, mobile_mat_type=1),
        "crimson": make_pbr_mat("Crt_Crimson", "#8f2026", roughness=0.82, mobile_mat_type=0),
        "clock_face": make_pbr_mat("Crt_ClockFace", "#e2dac7", roughness=0.78, mobile_mat_type=0),
        "glow": make_pbr_mat("Crt_Glow", "#ffaf38", roughness=0.28, emission_hex="#ff9a22", emission_strength=2.5, mobile_mat_type=3),
    }
    bms = {k: bmesh.new() for k in mats}

    cx, cy = 0.0, 0.14
    hx, hy = 1.72, 1.18  # Main hall 3.44 x 2.36 + grand projecting front portico -> ~3.9 x 3.2
    z_plinth = 0.28
    z_eave = 2.48
    z_peak = 3.62

    # 1. Imposing stepped civic plinth
    bm_add_chamfer_box(bms["plinth"], Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.36, hy * 2.0 + 0.36, z_plinth), bevel=0.036)
    # Plinth water-table chamfered molding
    bm_add_chamfer_box(bms["trim"], Vector((cx, cy, z_plinth + 0.06)), (hx * 2.0 + 0.14, hy * 2.0 + 0.14, 0.12), bevel=0.025)

    # 2. Main Gothic stone hall volume + horizontal stringcourse + corner buttresses
    bm_add_gable_prism(bms["stone"], cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="X")
    # Horizontal molded stone belt course around hall
    bm_add_chamfer_box(bms["trim"], Vector((cx, cy, 1.38)), (hx * 2.0 + 0.09, hy * 2.0 + 0.09, 0.085), bevel=0.018)
    add_corner_quoins(bms["trim"], cx, cy, hx, hy, z_plinth + 0.08, z_eave - 0.06, courses=9, q_len=0.28, q_short=0.14, q_thick=0.032, rng=rng)

    # Stepped Gothic buttresses along corners & sides
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bx = cx + sx * (hx + 0.10)
            by = cy + sy * (hy - 0.12)
            bm_add_chamfer_box(bms["stone_dk"], Vector((bx, by, z_plinth + 0.52)), (0.28, 0.24, 1.04), bevel=0.018)
            bm_add_chamfer_box(bms["trim"], Vector((bx, by, z_plinth + 1.08)), (0.30, 0.26, 0.09), bevel=0.022)
            bm_add_chamfer_box(bms["stone"], Vector((bx - sx * 0.04, by, z_plinth + 1.56)), (0.20, 0.20, 0.88), bevel=0.015)
            bm_add_chamfer_box(bms["trim"], Vector((bx - sx * 0.04, by, z_plinth + 2.05)), (0.22, 0.22, 0.10), bevel=0.022)

    # 3. Crenellated stone side parapets crowning the east (+X) and west (-X) gable flanks!
    # Plus crenellated civic parapet wall along front & back eaves flanking the steep slate roof
    for sx in (-1.0, 1.0):
        px = cx + sx * (hx + 0.04)
        # Projecting side parapet gallery wall rising proudly to z_eave + 0.36
        bm_add_chamfer_box(bms["stone"], Vector((px, cy, z_eave + 0.04)), (0.22, hy * 2.0 + 0.16, 0.42), bevel=0.014)
        bm_add_chamfer_box(bms["trim"], Vector((px, cy, z_eave + 0.27)), (0.26, hy * 2.0 + 0.20, 0.075), bevel=0.014)
        # Side merlons (5 crenellations per side)
        for mi in range(5):
            my = cy - hy + 0.12 + (2.0 * hy - 0.24) * (mi / 4.0)
            bm_add_chamfer_box(bms["stone"], Vector((px, my, z_eave + 0.43)), (0.20, 0.28, 0.26), bevel=0.012)
            bm_add_chamfer_box(bms["trim"], Vector((px, my, z_eave + 0.58)), (0.24, 0.32, 0.055), bevel=0.012)
        # Corbel stones beneath side parapet
        for ci in range(7):
            my = cy - hy + 0.08 + (2.0 * hy - 0.16) * (ci / 6.0)
            bm_add_chamfer_box(bms["trim"], Vector((px + sx * 0.04, my, z_eave - 0.22)), (0.14, 0.10, 0.14), bevel=0.010)

    # 4. Steep slate gable roof (tucked cleanly between the crenellated side parapets!)
    add_pitched_shingled_roof(
        bms["slate_a"],
        bms["slate_b"],
        bms["ridge"],
        bms["oak"],
        cx,
        cy,
        hx - 0.06,
        hy,
        z_eave,
        z_peak,
        overhang_x=0.04,
        overhang_y=0.22,
        courses=5,
        shingles_per_row=9,
        shingle_thick=0.028,
        seed=62,
    )

    # 5. Grand projecting Gothic pointed-arch stone portico + wide steps (-Y front!)
    port_w = 1.48
    port_d = 0.56
    port_y0 = cy - hy - port_d
    port_y1 = cy - hy + 0.06
    port_z_top = z_eave + 0.14
    port_z_peak = z_peak - 0.14

    # Portico plinth deck + wide monumental stone steps descending to Z=0
    bm_add_chamfer_box(bms["plinth"], Vector((cx, 0.5 * (port_y0 + port_y1), z_plinth * 0.5)), (port_w + 0.24, port_d + 0.16, z_plinth), bevel=0.028)
    add_stone_steps(bms["trim"], cx, port_y0 - 0.04, 0.0, z_plinth, width=port_w + 0.10, depth=0.46, num_steps=3)
    # Flanking low stone stair cheek-walls with carved finials
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bms["stone"], Vector((cx + sx * (port_w * 0.5 + 0.16), port_y0 - 0.20, z_plinth * 0.65)), (0.18, 0.52, z_plinth * 1.3), bevel=0.016)
        bm_add_sphere(bms["trim"], Vector((cx + sx * (port_w * 0.5 + 0.16), port_y0 - 0.36, z_plinth * 1.38)), 0.095, segs=8, rings=6)

    # Open pointed Gothic arch wall forming the front portico
    bm_add_pointed_arch_wall(
        bms["stone"],
        cx - port_w * 0.5,
        cx + port_w * 0.5,
        port_y0,
        port_y1,
        z_plinth,
        port_z_top,
        arch_cx=cx,
        arch_half_w=0.46,
        spring_z=z_plinth + 0.78,
        arch_h=0.72,
        half_segs=7,
    )
    add_pointed_voussoirs(bms["trim"], cx, port_y0, -1.0, z_plinth + 0.78, 0.46, 0.72, stone_w=0.11, stone_d=0.085)
    # Portico gable pedimental triangle + pitched shingled slate roof tying into main roof!
    bm_add_gable_tri(bms["stone"], cx - port_w * 0.5, cx + port_w * 0.5, port_y0, cy + 0.10, port_z_top, port_z_peak, ridge_axis="Y")
    # Portico roof coping & staggered slate shingles matching main roof
    for sx in (-1.0, 1.0):
        ang = sx * math.atan2(port_z_peak - port_z_top, port_w * 0.5)
        rm = Matrix.Rotation(ang, 3, "Y")
        slen = math.hypot(port_w * 0.5 + 0.14, (port_z_peak - port_z_top) * 1.12)
        bm_add_chamfer_box(
            bms["oak"],
            Vector((cx + sx * (port_w * 0.27), 0.5 * (port_y0 + cy), 0.5 * (port_z_top + port_z_peak) + 0.02)),
            (slen, cy - port_y0 + 0.10, 0.065),
            rm,
            bevel=0.008,
        )
        # 3 courses of staggered slate shingles on portico roof slopes
        n_out = rm @ Vector((0, 0, 1))
        for ci in range(3):
            f = (ci + 0.5) / 3.0
            px_s = cx + sx * ((port_w * 0.5 + 0.08) * (1.0 - f))
            pz_s = port_z_top - 0.02 + (port_z_peak - port_z_top + 0.04) * f
            for si in range(5):
                py_s = port_y0 + 0.08 + (cy - port_y0 - 0.04) * ((si + 0.5) / 5.0)
                bm_add_chamfer_box(
                    bms["slate_a" if (ci + si) % 2 == 0 else "slate_b"],
                    Vector((px_s, py_s, pz_s)) + n_out * 0.055,
                    (slen / 2.6, (cy - port_y0) / 4.8, 0.026),
                    rm,
                    bevel=0.005,
                )
        # Carved gable barge-coping stone along portico pediment
        bm_add_beam_between(
            bms["trim"],
            Vector((cx, port_y0 - 0.03, port_z_peak + 0.09)),
            Vector((cx + sx * (port_w * 0.5 + 0.10), port_y0 - 0.03, port_z_top - 0.04)),
            0.12,
            0.11,
            bevel=0.014,
        )
    bm_add_chamfer_box(bms["ridge"], Vector((cx, 0.5 * (port_y0 + cy), port_z_peak + 0.08)), (0.16, cy - port_y0 + 0.08, 0.075), bevel=0.018)
    bm_add_chamfer_box(bms["trim"], Vector((cx, port_y0 - 0.03, port_z_peak + 0.18)), (0.14, 0.14, 0.20), bevel=0.018)

    # Recessed grand double oak courthouse doors inside the portico (-Y main wall face)
    add_arched_door(bms["trim"], bms["oak"], bms["iron"], Vector((cx, cy - hy, z_plinth)), Vector((0, -1, 0)), width=0.88, height=1.34, studded=True, double_leaf=True)

    # 6. Circular carved rose-window medallion over the portico entry!
    rose_c = Vector((cx, port_y0 - 0.035, port_z_top + 0.24))
    rose_r = 0.34
    # Outer carved stone ring (16 segments)
    for k in range(16):
        a0 = 2.0 * math.pi * k / 16.0
        a1 = 2.0 * math.pi * (k + 1) / 16.0
        am = 0.5 * (a0 + a1)
        p = rose_c + Vector((math.cos(am) * rose_r, -0.025, math.sin(am) * rose_r))
        bm_add_chamfer_box(bms["trim"], p, (0.145, 0.095, 0.088), Matrix.Rotation(am, 3, "Y"), bevel=0.012)
    # Glowing amber-gold rose-window glass disk (+0.020 proud of portico wall)
    bm_add_cyl_between(bms["glow"], rose_c + Vector((0, 0.01, 0)), rose_c + Vector((0, -0.028, 0)), rose_r * 0.90, rose_r * 0.90, segs=18)
    # Gothic radial wheel tracery spokes + inner ring + central carved boss (+0.055 proud)
    for k in range(8):
        ang = math.pi * k / 4.0
        p1 = rose_c + Vector((math.cos(ang) * rose_r * 0.88, -0.048, math.sin(ang) * rose_r * 0.88))
        bm_add_cyl_between(bms["trim"], rose_c + Vector((0, -0.048, 0)), p1, 0.018, 0.018, segs=6)
    bm_add_cyl_between(bms["trim"], rose_c + Vector((0, -0.035, 0)), rose_c + Vector((0, -0.068, 0)), 0.095, 0.085, segs=10)
    bm_add_cyl_between(bms["gold"], rose_c + Vector((0, -0.068, 0)), rose_c + Vector((0, -0.085, 0)), 0.048, 0.042, segs=8)

    # 7. Tall pointed Gothic mullioned lancet windows flanking portico & along rear wall
    def add_gothic_lancet(pos, normal, w=0.38, h=0.86):
        n = Vector(normal).normalized()
        up = Vector((0, 0, 1))
        right = up.cross(n).normalized()
        rot3 = Matrix(((right.x, n.x, up.x), (right.y, n.y, up.y), (right.z, n.z, up.z)))
        p = Vector(pos)
        # Sill & side stone jambs
        bm_add_chamfer_box(bms["trim"], p - up * (h * 0.52) + n * 0.045, (w + 0.16, 0.11, 0.075), rot3, bevel=0.010)
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bms["trim"], p + right * (sx * (w * 0.5 + 0.04)) + n * 0.032, (0.075, 0.082, h * 0.86), rot3, bevel=0.008)
        # Pointed stone hood cap
        for sx in (-1.0, 1.0):
            bm_add_beam_between(
                bms["trim"],
                p + up * (h * 0.62) + n * 0.042,
                p + right * (sx * (w * 0.5 + 0.05)) + up * (h * 0.34) + n * 0.042,
                0.085,
                0.075,
                up_hint=n,
            )
        # Glowing glass (+0.020) + iron lancet tracery (+0.038)
        bm_add_chamfer_box(bms["glow"], p + n * 0.020, (w * 0.94, 0.022, h * 0.92), rot3, bevel=0.0)
        bm_add_chamfer_box(bms["iron"], p + n * 0.038, (0.024, 0.020, h * 0.92), rot3, bevel=0.0)
        for hz in (-0.22, 0.12):
            bm_add_chamfer_box(bms["iron"], p + up * (h * hz) + n * 0.038, (w * 0.94, 0.020, 0.024), rot3, bevel=0.0)

    for wx in (-1.30, 1.30):
        add_gothic_lancet(Vector((cx + wx, cy - hy, 1.88)), Vector((0, -1, 0)), w=0.36, h=0.80)
        add_gothic_lancet(Vector((cx + wx, cy - hy, 0.82)), Vector((0, -1, 0)), w=0.36, h=0.64)
        add_gothic_lancet(Vector((cx + wx, cy + hy, 1.86)), Vector((0, 1, 0)), w=0.40, h=0.84)
        add_gothic_lancet(Vector((cx + wx, cy + hy, 0.82)), Vector((0, 1, 0)), w=0.36, h=0.64)
    add_gothic_lancet(Vector((cx, cy + hy, 1.86)), Vector((0, 1, 0)), w=0.46, h=0.92)
    # Side wall windows
    for sx in (-1.0, 1.0):
        add_gothic_lancet(Vector((cx + sx * hx, cy, 1.66)), Vector((sx, 0, 0)), w=0.40, h=0.84)

    # 8. Tall timber-and-slate clock-bell turret spire crowning the ridge! (soaring Gothic needle spire ~5.05u)
    t_z0 = z_peak - 0.34
    t_z_clock = z_peak + 0.34
    t_z_belfry = z_peak + 0.80
    t_z_spire = z_peak + 1.68  # dramatic soaring octagonal slate spire!

    # Square timber-framed clock base straddling the roof ridge
    bm_add_chamfer_box(bms["oak"], Vector((cx, cy, 0.5 * (t_z0 + t_z_clock))), (0.64, 0.64, t_z_clock - t_z0), bevel=0.016)
    bm_add_chamfer_box(bms["slate_a"], Vector((cx, cy, 0.5 * (t_z0 + t_z_clock))), (0.58, 0.58, t_z_clock - t_z0 - 0.04), bevel=0.010)
    bm_add_chamfer_box(bms["oak"], Vector((cx, cy, t_z_clock + 0.03)), (0.74, 0.74, 0.08), bevel=0.014)

    # Gilded civic clockface on front (-Y) and back (+Y) of turret!
    for sy in (-1.0, 1.0):
        cf_c = Vector((cx, cy + sy * 0.34, t_z_clock - 0.16))
        bm_add_cyl_between(bms["gold"], cf_c - Vector((0, sy * 0.01, 0)), cf_c + Vector((0, sy * 0.036, 0)), 0.22, 0.21, segs=16)
        bm_add_cyl_between(bms["clock_face"], cf_c + Vector((0, sy * 0.032, 0)), cf_c + Vector((0, sy * 0.048, 0)), 0.18, 0.18, segs=16)
        # Iron clock hands
        bm_add_beam_between(bms["iron"], cf_c + Vector((0, sy * 0.058, 0)), cf_c + Vector((0.0, sy * 0.058, 0.13)), 0.022, 0.018)
        bm_add_beam_between(bms["iron"], cf_c + Vector((0, sy * 0.058, 0)), cf_c + Vector((0.09, sy * 0.058, 0.04)), 0.022, 0.018)

    # Open 4-post timber belfry lantern + hanging bronze civic bell!
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bms["oak"], Vector((cx + sx * 0.25, cy + sy * 0.25, 0.5 * (t_z_clock + t_z_belfry))), (0.09, 0.09, t_z_belfry - t_z_clock), bevel=0.008)
    # Belfry cornice & bronze bell inside
    bm_add_chamfer_box(bms["oak"], Vector((cx, cy, t_z_belfry + 0.03)), (0.76, 0.76, 0.085), bevel=0.014)
    bm_add_cyl_between(bms["gold"], Vector((cx, cy, t_z_belfry - 0.10)), Vector((cx, cy, t_z_belfry - 0.32)), 0.07, 0.15, segs=12)
    bm_add_cyl_between(bms["iron"], Vector((cx, cy, t_z_belfry - 0.04)), Vector((cx, cy, t_z_belfry - 0.36)), 0.020, 0.020, segs=6)

    # Steep soaring octagonal slate spire + forged iron finial!
    bm_add_oct_prism(bms["slate_a"], (cx, cy), t_z_belfry + 0.05, t_z_spire - 0.10, 0.44, 0.035, sides=8)
    bm_add_oct_prism(bms["slate_b"], (cx, cy), t_z_belfry + 0.05, t_z_belfry + 0.26, 0.47, 0.38, sides=8)
    bm_add_oct_prism(bms["ridge"], (cx, cy), t_z_belfry + 0.26, t_z_belfry + 0.34, 0.39, 0.35, sides=8)
    # Finial orb & iron cross
    bm_add_sphere(bms["gold"], Vector((cx, cy, t_z_spire - 0.08)), 0.068, segs=8, rings=6)
    bm_add_cyl_between(bms["iron"], Vector((cx, cy, t_z_spire - 0.06)), Vector((cx, cy, t_z_spire + 0.24)), 0.018, 0.012, segs=6)
    bm_add_cyl_between(bms["iron"], Vector((cx - 0.12, cy, t_z_spire + 0.10)), Vector((cx + 0.12, cy, t_z_spire + 0.10)), 0.015, 0.015, segs=6)

    # 9. Prominent crimson civic banners hanging proudly off the front portico piers (unobstructed!)
    add_hanging_banner(bms["iron"], bms["crimson"], bms["gold"], Vector((cx - 0.92, port_y0 + 0.04, 2.34)), Vector((0, -1, 0)), width=0.42, length=0.98)
    add_hanging_banner(bms["iron"], bms["crimson"], bms["gold"], Vector((cx + 0.92, port_y0 + 0.04, 2.34)), Vector((0, -1, 0)), width=0.42, length=0.98)

    objs = finalize_bmesh_dict("Courthouse", bms, mats, smooth_set={"gold", "clock_face"})
    export_and_verify_terrain("bldg_valfoix_tribunal_courthouse", objs, mobile_target_tris=6500)


# ===========================================================================
# 3. bldg_valfoix_chancellery — Magistrate's Chancellery
# ===========================================================================

def build_bldg_valfoix_chancellery():
    clear_scene()
    rng = random.Random(603)

    mats = {
        "plinth": make_pbr_mat("Chn_Plinth", "#7d776c", roughness=0.88, mobile_mat_type=0),
        "ashlar": make_pbr_mat("Chn_Ashlar", "#bfb5a2", roughness=0.82, mobile_mat_type=0),
        "ashlar_b": make_pbr_mat("Chn_AshlarB", "#aba08c", roughness=0.84, mobile_mat_type=0),
        "trim": make_pbr_mat("Chn_Trim", "#d2c9b6", roughness=0.79, mobile_mat_type=0),
        "slate_a": make_pbr_mat("Chn_SlateA", "#3c4858", roughness=0.76, mobile_mat_type=0),
        "slate_b": make_pbr_mat("Chn_SlateB", "#303b49", roughness=0.78, mobile_mat_type=0),
        "ridge": make_pbr_mat("Chn_Ridge", "#556172", roughness=0.78, mobile_mat_type=0),
        "wood": make_pbr_mat("Chn_Wood", "#4b3324", roughness=0.78, mobile_mat_type=0),
        "iron": make_pbr_mat("Chn_Iron", "#23262c", metallic=0.82, roughness=0.36, mobile_mat_type=1),
        "wax": make_pbr_mat("Chn_Wax", "#961c24", roughness=0.62, mobile_mat_type=0),
        "gold": make_pbr_mat("Chn_Gold", "#cca03c", metallic=0.76, roughness=0.34, mobile_mat_type=1),
        "glow": make_pbr_mat("Chn_Glow", "#ffb440", roughness=0.28, emission_hex="#ffa026", emission_strength=2.4, mobile_mat_type=3),
        "soot": make_pbr_mat("Chn_Soot", "#1f1d1c", roughness=0.92, mobile_mat_type=0),
    }
    bms = {k: bmesh.new() for k in mats}

    cx, cy = -0.04, 0.0
    hx, hy = 1.24, 1.18  # Formal 2.48 x 2.36 ashlar footprint (+side chimney & front balcony -> ~3.1 x 2.8)
    z_plinth = 0.22
    z_mid = 1.50
    z_eave = 2.66
    z_peak = 3.86

    # 1. Cut-stone foundation plinth + water table
    bm_add_chamfer_box(bms["plinth"], Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.28, hy * 2.0 + 0.28, z_plinth), bevel=0.030)
    bm_add_chamfer_box(bms["trim"], Vector((cx, cy, z_plinth + 0.05)), (hx * 2.0 + 0.12, hy * 2.0 + 0.12, 0.10), bevel=0.020)

    # 2. Main 2-story cut-ashlar limestone box + triangular gable core along Y!
    bm_add_gable_prism(bms["ashlar"], cx - hx, cx + hx, cy - hy, cy + hy, z_plinth, z_eave, z_peak, ridge_axis="Y")
    # Crisp ashlar horizontal stringcourses & corner quoins
    bm_add_chamfer_box(bms["trim"], Vector((cx, cy, z_mid)), (hx * 2.0 + 0.09, hy * 2.0 + 0.09, 0.095), bevel=0.018)
    bm_add_chamfer_box(bms["trim"], Vector((cx, cy, z_eave - 0.04)), (hx * 2.0 + 0.12, hy * 2.0 + 0.12, 0.095), bevel=0.018)
    add_corner_quoins(bms["trim"], cx, cy, hx, hy, z_plinth + 0.08, z_eave - 0.08, courses=10, q_len=0.26, q_short=0.13, q_thick=0.030, rng=rng)

    # Formal recessed ashlar stone block bands across walls for refined masonry relief
    for side_y in (-1.0, 1.0):
        add_rustic_wall_stones(bms["ashlar_b"], Vector((cx, cy + side_y * hy, 0.86)), Vector((0, side_y, 0)), Vector((1, 0, 0)), 1.9, z_plinth + 0.14, z_mid - 0.12, count=8, depth=0.020, rng=rng)
    for side_x in (-1.0, 1.0):
        add_rustic_wall_stones(bms["ashlar_b"], Vector((cx + side_x * hx, cy, 1.45)), Vector((side_x, 0, 0)), Vector((0, 1, 0)), 1.8, z_plinth + 0.14, z_eave - 0.14, count=12, depth=0.020, rng=rng)

    # 3. Distinctive stepped Occitan/Flemish crow-stepped gable parapet on BOTH front (-Y) and back (+Y)!
    # 7 crisp stepped tiers rising cleanly above the roof slope with chamfered coping caps
    n_steps = 4  # 4 steps on each side + 1 central peak crown = 7-tier silhouette!
    step_thick = 0.24
    for sy in (-1.0, 1.0):
        gy = cy + sy * (hy - 0.04)
        for ti in range(n_steps):
            # Width narrows as tier rises from z_eave to z_peak + 0.26
            frac_b = ti / float(n_steps)
            frac_t = (ti + 1) / float(n_steps)
            tier_hw = (hx + 0.12) * (1.0 - frac_b * 0.78)
            tz0 = z_eave - 0.04 + frac_b * (z_peak - z_eave + 0.18)
            tz1 = z_eave - 0.04 + frac_t * (z_peak - z_eave + 0.18)
            bm_add_chamfer_box(
                bms["ashlar"],
                Vector((cx, gy, 0.5 * (tz0 + tz1))),
                (tier_hw * 2.0, step_thick, tz1 - tz0 + 0.04),
                bevel=0.014,
            )
            # Chamfered limestone coping slab capping each horizontal step ledge!
            bm_add_chamfer_box(
                bms["trim"],
                Vector((cx, gy, tz1 + 0.03)),
                (tier_hw * 2.0 + 0.08, step_thick + 0.07, 0.068),
                bevel=0.014,
            )
        # Central crow-stepped apex pinnacle finial
        apex_z = z_peak + 0.14
        bm_add_chamfer_box(bms["ashlar"], Vector((cx, gy, apex_z + 0.12)), (0.44, step_thick, 0.26), bevel=0.014)
        bm_add_chamfer_box(bms["trim"], Vector((cx, gy, apex_z + 0.28)), (0.52, step_thick + 0.08, 0.075), bevel=0.016)
        bm_add_oct_prism(bms["trim"], (cx, gy), apex_z + 0.31, apex_z + 0.54, 0.11, 0.02, sides=6)

    # 4. Steep slate roof tucked neatly between the front & back crow-stepped gables (ridge along Y)
    add_pitched_roof_y(
        bms["slate_a"],
        bms["slate_b"],
        bms["ridge"],
        bms["wood"],
        cx,
        cy,
        hx,
        hy - 0.06,
        z_eave,
        z_peak,
        overhang_x=0.22,
        overhang_y=0.02,
        courses=5,
        shingles_per_row=8,
        shingle_thick=0.026,
        seed=63,
    )

    # Neat ashlar chimney stack rising on +X flank
    add_stone_chimney(bms["ashlar"], bms["trim"], bms["soot"], cx + hx + 0.16, cy + 0.18, z_plinth, 2.30, z_peak + 0.22, wx=0.44, wy=0.48, rng=rng)

    # 5. Formal arched front entrance door (-Y) + stone entry steps
    add_arched_door(bms["trim"], bms["wood"], bms["iron"], Vector((cx, cy - hy, z_plinth)), Vector((0, -1, 0)), width=0.68, height=1.18, double_leaf=True)
    add_stone_steps(bms["trim"], cx, cy - hy - 0.02, 0.0, z_plinth, width=0.92, depth=0.32, num_steps=2)

    # 6. Central wrought-iron Juliet balcony directly over the front door!
    bal_z = z_mid + 0.06
    bal_w = 0.96
    bal_d = 0.38
    bal_y = cy - hy - bal_d * 0.5
    # Sculpted stone balcony slab + 3 carved stone corbel brackets beneath
    bm_add_chamfer_box(bms["trim"], Vector((cx, bal_y, bal_z)), (bal_w, bal_d, 0.10), bevel=0.016)
    for bx in (-0.34, 0.0, 0.34):
        bm_add_chamfer_box(bms["trim"], Vector((cx + bx, cy - hy - 0.14, bal_z - 0.12)), (0.11, 0.26, 0.16), bevel=0.014)
        bm_add_chamfer_box(bms["ashlar_b"], Vector((cx + bx, cy - hy - 0.08, bal_z - 0.24)), (0.09, 0.14, 0.10), bevel=0.012)
    # Wrought-iron Juliet railing (top rail, bottom rail, corner posts, vertical balusters & decorative scroll rings)
    rail_h = 0.44
    ry_front = cy - hy - bal_d + 0.03
    bm_add_chamfer_box(bms["iron"], Vector((cx, ry_front, bal_z + rail_h)), (bal_w - 0.04, 0.032, 0.032), bevel=0.005)
    bm_add_chamfer_box(bms["iron"], Vector((cx, ry_front, bal_z + 0.09)), (bal_w - 0.04, 0.024, 0.024), bevel=0.004)
    for sx in (-1.0, 1.0):
        rx = cx + sx * (bal_w * 0.5 - 0.03)
        bm_add_chamfer_box(bms["iron"], Vector((rx, bal_y, bal_z + rail_h)), (0.032, bal_d - 0.04, 0.032), bevel=0.005)
        bm_add_chamfer_box(bms["iron"], Vector((rx, bal_y, bal_z + 0.09)), (0.024, bal_d - 0.04, 0.024), bevel=0.004)
        # Side balusters
        for sy_f in (0.28, 0.65):
            bm_add_cyl_between(bms["iron"], Vector((rx, cy - hy - bal_d * sy_f, bal_z + 0.05)), Vector((rx, cy - hy - bal_d * sy_f, bal_z + rail_h)), 0.012, 0.012, segs=6)
        # Corner finial posts
        bm_add_cyl_between(bms["iron"], Vector((rx, ry_front, bal_z + 0.04)), Vector((rx, ry_front, bal_z + rail_h + 0.07)), 0.018, 0.016, segs=6)
        bm_add_sphere(bms["gold"], Vector((rx, ry_front, bal_z + rail_h + 0.09)), 0.028, segs=7, rings=5)
    # Front vertical wrought-iron balusters + scrolled X-medallion in center
    n_bal = 9
    for bi in range(n_bal):
        bx = cx - (bal_w * 0.44) + (bal_w * 0.88) * (bi / float(n_bal - 1))
        bm_add_cyl_between(bms["iron"], Vector((bx, ry_front, bal_z + 0.05)), Vector((bx, ry_front, bal_z + rail_h)), 0.011, 0.011, segs=6)
    bm_add_chamfer_box(
        bms["iron"],
        Vector((cx, ry_front - 0.006, bal_z + rail_h * 0.56)),
        (0.18, 0.022, 0.18),
        Matrix.Rotation(math.radians(45), 3, "Y"),
        bevel=0.004,
    )
    bm_add_sphere(bms["gold"], Vector((cx, ry_front - 0.018, bal_z + rail_h * 0.56)), 0.032, segs=8, rings=6)

    # Tall glowing leaded French-casement balcony doorway behind the Juliet balcony!
    def add_chancellery_mullion_window(pos, normal, w=0.44, h=0.84):
        n = Vector(normal).normalized()
        up = Vector((0, 0, 1))
        right = up.cross(n).normalized()
        rot3 = Matrix(((right.x, n.x, up.x), (right.y, n.y, up.y), (right.z, n.z, up.z)))
        p = Vector(pos)
        # Carved limestone lintel hood + protruding sill + stone jambs
        bm_add_chamfer_box(bms["trim"], p + up * (h * 0.52) + n * 0.048, (w + 0.22, 0.12, 0.085), rot3, bevel=0.012)
        bm_add_chamfer_box(bms["trim"], p - up * (h * 0.52) + n * 0.052, (w + 0.20, 0.13, 0.075), rot3, bevel=0.012)
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bms["trim"], p + right * (sx * (w * 0.5 + 0.045)) + n * 0.032, (0.085, 0.085, h), rot3, bevel=0.010)
        # Warm glowing leaded glass (+0.020)
        bm_add_chamfer_box(bms["glow"], p + n * 0.020, (w * 0.94, 0.022, h * 0.96), rot3, bevel=0.0)
        # Stone cross mullion & transom + slim wrought-iron leaded bars (+0.038)
        bm_add_chamfer_box(bms["trim"], p + n * 0.036, (0.042, 0.034, h * 0.96), rot3, bevel=0.005)
        bm_add_chamfer_box(bms["trim"], p + up * (h * 0.16) + n * 0.036, (w * 0.96, 0.034, 0.044), rot3, bevel=0.005)
        for hz in (-0.28, -0.06, 0.34):
            bm_add_chamfer_box(bms["iron"], p + up * (h * hz) + n * 0.038, (w * 0.92, 0.016, 0.016), rot3, bevel=0.0)

    # Upper balcony doorway
    add_chancellery_mullion_window(Vector((cx, cy - hy, z_mid + 0.62)), Vector((0, -1, 0)), w=0.58, h=0.92)
    # Flanking tall leaded mullion windows on front Story 1 & Story 2
    for sx in (-1.0, 1.0):
        add_chancellery_mullion_window(Vector((cx + sx * 0.78, cy - hy, z_plinth + 0.68)), Vector((0, -1, 0)), w=0.38, h=0.76)
        add_chancellery_mullion_window(Vector((cx + sx * 0.78, cy - hy, z_mid + 0.60)), Vector((0, -1, 0)), w=0.38, h=0.78)
        # Back wall tall windows
        add_chancellery_mullion_window(Vector((cx + sx * 0.62, cy + hy, z_plinth + 0.68)), Vector((0, 1, 0)), w=0.40, h=0.76)
        add_chancellery_mullion_window(Vector((cx + sx * 0.62, cy + hy, z_mid + 0.60)), Vector((0, 1, 0)), w=0.40, h=0.78)
    # Side wall windows (-X)
    for wy in (-0.48, 0.48):
        add_chancellery_mullion_window(Vector((cx - hx, cy + wy, z_mid + 0.60)), Vector((-1, 0, 0)), w=0.40, h=0.76)
        add_chancellery_mullion_window(Vector((cx - hx, cy + wy, z_plinth + 0.68)), Vector((-1, 0, 0)), w=0.38, h=0.72)

    # 7. Crimson wax-seal crest plaque mounted proudly in the front stepped gable!
    seal_c = Vector((cx, cy - hy - 0.08, z_eave + 0.52))
    # Carved limestone shield-plaque frame
    bm_add_chamfer_box(bms["trim"], seal_c + Vector((0, 0.02, 0)), (0.58, 0.11, 0.64), bevel=0.024)
    # Thick crimson wax-seal medallion disc + raised wax rim
    bm_add_cyl_between(bms["wax"], seal_c + Vector((0, -0.02, 0.02)), seal_c + Vector((0, -0.068, 0.02)), 0.21, 0.20, segs=18)
    bm_add_cyl_between(bms["wax"], seal_c + Vector((0, -0.065, 0.02)), seal_c + Vector((0, -0.084, 0.02)), 0.175, 0.165, segs=16)
    # Burnished gold heraldic cross/diamond stamp inside the crimson seal
    bm_add_chamfer_box(
        bms["gold"],
        seal_c + Vector((0, -0.088, 0.02)),
        (0.14, 0.024, 0.14),
        Matrix.Rotation(math.radians(45), 3, "Y"),
        bevel=0.005,
    )
    bm_add_chamfer_box(bms["gold"], seal_c + Vector((0, -0.090, 0.02)), (0.18, 0.022, 0.036), bevel=0.004)
    bm_add_chamfer_box(bms["gold"], seal_c + Vector((0, -0.090, 0.02)), (0.036, 0.022, 0.18), bevel=0.004)
    # Two crimson wax-seal ribbon tails dangling from the bottom of the medallion
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bms["wax"],
            seal_c + Vector((sx * 0.08, -0.055, -0.24)),
            (0.08, 0.028, 0.22),
            Matrix.Rotation(sx * math.radians(14), 3, "Y"),
            bevel=0.006,
        )

    objs = finalize_bmesh_dict("Chancellery", bms, mats, smooth_set={"wax", "gold"})
    export_and_verify_terrain("bldg_valfoix_chancellery", objs, mobile_target_tris=6500)


# ===========================================================================
# 4. bldg_valfoix_watch_barracks — Watch Barracks
# ===========================================================================

def build_bldg_valfoix_watch_barracks():
    clear_scene()
    rng = random.Random(604)

    mats = {
        "plinth": make_pbr_mat("Brk_Plinth", "#5a5956", roughness=0.89, mobile_mat_type=0),
        "stone": make_pbr_mat("Brk_Stone", "#7b7974", roughness=0.86, mobile_mat_type=0),
        "quoin": make_pbr_mat("Brk_Quoin", "#92908a", roughness=0.82, mobile_mat_type=0),
        "oak": make_pbr_mat("Brk_Oak", "#443224", roughness=0.81, mobile_mat_type=0),
        "plank": make_pbr_mat("Brk_Plank", "#5c4430", roughness=0.82, mobile_mat_type=0),
        "slate": make_pbr_mat("Brk_Slate", "#3b424c", roughness=0.78, mobile_mat_type=0),
        "iron": make_pbr_mat("Brk_Iron", "#272a30", metallic=0.82, roughness=0.38, mobile_mat_type=1),
        "steel": make_pbr_mat("Brk_Steel", "#a2abb5", metallic=0.85, roughness=0.30, mobile_mat_type=1),
        "blue": make_pbr_mat("Brk_GuardBlue", "#2d4c73", roughness=0.78, mobile_mat_type=0),
        "gold": make_pbr_mat("Brk_Gold", "#cca038", metallic=0.75, roughness=0.35, mobile_mat_type=1),
        "glow": make_pbr_mat("Brk_Glow", "#ffaa32", roughness=0.28, emission_hex="#ff9620", emission_strength=2.3, mobile_mat_type=3),
        "flame": make_pbr_mat("Brk_Flame", "#ff7c1a", roughness=0.25, emission_hex="#ff6a0e", emission_strength=3.4, mobile_mat_type=3),
        "flame_core": make_pbr_mat("Brk_FlameCore", "#ffe078", roughness=0.20, emission_hex="#ffd452", emission_strength=4.2, mobile_mat_type=3),
        "soot": make_pbr_mat("Brk_Soot", "#1c1b1b", roughness=0.92, mobile_mat_type=0),
    }
    bms = {k: bmesh.new() for k in mats}

    cx, cy = -0.14, 0.0
    hx, hy = 1.28, 1.12  # Main fortified stone keep body + projecting +X timber hoarding -> ~3.45 x 2.75
    z_plinth = 0.24
    z_wall = 2.68
    z_parapet = 3.06
    z_merlon = 3.44

    # 1. Heavy battered fortress plinth
    bm_add_chamfer_box(bms["plinth"], Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.34, hy * 2.0 + 0.34, z_plinth), bevel=0.036)
    bm_add_chamfer_box(bms["quoin"], Vector((cx, cy, z_plinth + 0.05)), (hx * 2.0 + 0.16, hy * 2.0 + 0.16, 0.10), bevel=0.022)

    # 2. Fortified stone watchhouse walls + heavy corner quoins + rugged masonry stones
    bm_add_chamfer_box(bms["stone"], Vector((cx, cy, 0.5 * (z_plinth + z_wall))), (hx * 2.0, hy * 2.0, z_wall - z_plinth), bevel=0.018)
    add_corner_quoins(bms["quoin"], cx, cy, hx, hy, z_plinth + 0.06, z_wall - 0.10, courses=10, q_len=0.30, q_short=0.15, q_thick=0.034, rng=rng)
    add_rustic_wall_stones(bms["quoin"], Vector((cx, cy + hy, 1.45)), Vector((0, 1, 0)), Vector((1, 0, 0)), 2.0, z_plinth + 0.14, z_wall - 0.18, count=14, depth=0.028, rng=rng)
    add_rustic_wall_stones(bms["quoin"], Vector((cx - hx, cy, 1.45)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.7, z_plinth + 0.14, z_wall - 0.18, count=12, depth=0.028, rng=rng)
    add_rustic_wall_stones(bms["quoin"], Vector((cx, cy - hy, 2.02)), Vector((0, -1, 0)), Vector((1, 0, 0)), 2.0, 1.60, z_wall - 0.18, count=8, depth=0.026, rng=rng)

    # 3. Machicolated corbel belt & crenellated stone battlements wrapping the entire roofline!
    bhx, bhy = hx + 0.08, hy + 0.08
    # Stone corbel brackets around all 4 upper eaves
    for sy in (-1.0, 1.0):
        for i in range(7):
            bx = cx - hx + 0.12 + (2.0 * hx - 0.24) * (i / 6.0)
            bm_add_chamfer_box(bms["quoin"], Vector((bx, cy + sy * (hy + 0.04), z_wall - 0.10)), (0.12, 0.16, 0.20), bevel=0.012)
    for sx in (-1.0, 1.0):
        for i in range(6):
            by = cy - hy + 0.12 + (2.0 * hy - 0.24) * (i / 5.0)
            bm_add_chamfer_box(bms["quoin"], Vector((cx + sx * (hx + 0.04), by, z_wall - 0.10)), (0.16, 0.12, 0.20), bevel=0.012)

    # Continuous parapet breastwork walls
    pw = 0.22
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bms["stone"], Vector((cx, cy + sy * (bhy - pw * 0.5), 0.5 * (z_wall + z_parapet))), (bhx * 2.0, pw, z_parapet - z_wall), bevel=0.014)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bms["stone"], Vector((cx + sx * (bhx - pw * 0.5), cy, 0.5 * (z_wall + z_parapet))), (pw, bhy * 2.0 - pw * 1.8, z_parapet - z_wall), bevel=0.014)

    # Alternating crenellated merlons with chamfered capstones around all 4 sides!
    def add_merlon(mx, my, wx, wy):
        bm_add_chamfer_box(bms["stone"], Vector((mx, my, 0.5 * (z_parapet + z_merlon))), (wx, wy, z_merlon - z_parapet), bevel=0.012)
        bm_add_chamfer_box(bms["quoin"], Vector((mx, my, z_merlon + 0.03)), (wx + 0.05, wy + 0.05, 0.068), bevel=0.014)

    # 4 corner L-merlons + intermediate merlons
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            add_merlon(cx + sx * (bhx - 0.16), cy + sy * (bhy - 0.16), 0.36, 0.36)
    for sy in (-1.0, 1.0):
        for mx in (-0.64, 0.0, 0.64):
            add_merlon(cx + mx, cy + sy * (bhy - pw * 0.5), 0.36, pw)
    for sx in (-1.0, 1.0):
        for my in (-0.42, 0.42):
            add_merlon(cx + sx * (bhx - pw * 0.5), cy + my, pw, 0.38)

    # Inner recessed timber roof deck + low pitched slate roof hood + plank roof-hatch + watch chimney inside battlements!
    bm_add_chamfer_box(bms["oak"], Vector((cx, cy, z_wall + 0.06)), (hx * 1.88, hy * 1.88, 0.14), bevel=0.010)
    bm_add_gable_tri(bms["slate"], cx - hx * 0.84, cx + hx * 0.84, cy - hy * 0.82, cy + hy * 0.82, z_wall + 0.10, z_merlon + 0.24, ridge_axis="X")
    # Lead standing-seam roof ribs across the inner pitched roof so top-down view looks richly articulated
    for rx_seam in (-0.72, -0.36, 0.0, 0.36, 0.72):
        for sy in (-1.0, 1.0):
            bm_add_beam_between(
                bms["quoin"],
                Vector((cx + rx_seam, cy, z_merlon + 0.23)),
                Vector((cx + rx_seam, cy + sy * (hy * 0.80), z_wall + 0.12)),
                0.045,
                0.036,
                bevel=0.004,
            )
    bm_add_chamfer_box(bms["quoin"], Vector((cx, cy, z_merlon + 0.26)), (hx * 1.70, 0.16, 0.08), bevel=0.018)
    # Barracks hearth chimney rising on back-left roof
    add_stone_chimney(bms["stone"], bms["quoin"], bms["soot"], cx - hx * 0.58, cy + hy * 0.46, z_wall, z_merlon + 0.12, z_merlon + 0.64, wx=0.38, wy=0.38, rng=rng)

    # 4. Projecting medieval timber hoarding gallery (hourd) cantilevered off the +X side!
    hd_x0 = cx + hx - 0.04
    hd_x1 = cx + hx + 0.66
    hd_y0 = cy - hy * 0.84
    hd_y1 = cy + hy * 0.84
    hd_z0 = 1.62
    hd_z1 = 2.52
    # Heavy cantilevered oak floor joists & diagonal diagonal struts braced into stone wall
    for i in range(5):
        jy = hd_y0 + 0.14 + (hd_y1 - hd_y0 - 0.28) * (i / 4.0)
        bm_add_beam_between(bms["oak"], Vector((hd_x0 - 0.10, jy, hd_z0 - 0.04)), Vector((hd_x1 + 0.04, jy, hd_z0 - 0.04)), 0.095, 0.095)
        bm_add_beam_between(bms["oak"], Vector((hd_x0 + 0.02, jy, hd_z0 - 0.64)), Vector((hd_x1 - 0.08, jy, hd_z0 - 0.06)), 0.085, 0.085)
    # Hoarding plank enclosure box
    bm_add_chamfer_box(bms["plank"], Vector((0.5 * (hd_x0 + hd_x1), cy, 0.5 * (hd_z0 + hd_z1))), (hd_x1 - hd_x0, hd_y1 - hd_y0, hd_z1 - hd_z0), bevel=0.014)
    # Vertical oak framing posts & plank ribs + dark arrow-slit loopholes on hoarding face!
    for i in range(6):
        py = hd_y0 + 0.06 + (hd_y1 - hd_y0 - 0.12) * (i / 5.0)
        bm_add_chamfer_box(bms["oak"], Vector((hd_x1 + 0.025, py, 0.5 * (hd_z0 + hd_z1))), (0.065, 0.075, hd_z1 - hd_z0 + 0.02), bevel=0.008)
    for hz in (hd_z0 + 0.05, hd_z1 - 0.05):
        bm_add_chamfer_box(bms["oak"], Vector((hd_x1 + 0.025, cy, hz)), (0.07, hd_y1 - hd_y0 + 0.04, 0.085), bevel=0.008)
    # Recessed defensive arrow-slits (dark soot recess + amber glow peek) on hoarding gallery
    for sy_slit in (-0.55, 0.0, 0.55):
        bm_add_chamfer_box(bms["soot"], Vector((hd_x1 + 0.016, cy + sy_slit, hd_z0 + 0.52)), (0.030, 0.075, 0.34), bevel=0.0)
        bm_add_chamfer_box(bms["oak"], Vector((hd_x1 + 0.032, cy + sy_slit, hd_z0 + 0.72)), (0.045, 0.16, 0.045), bevel=0.006)
    # Sloped shingled lean-to hoarding roof
    hr_ang = math.radians(28.0)
    hr_rot = Matrix.Rotation(hr_ang, 3, "Y")
    bm_add_chamfer_box(bms["oak"], Vector((0.5 * (hd_x0 + hd_x1) + 0.06, cy, hd_z1 + 0.14)), (0.98, hd_y1 - hd_y0 + 0.22, 0.065), hr_rot, bevel=0.008)
    for ci in range(3):
        f = (ci + 0.5) / 3.0
        rx = hd_x1 + 0.10 - f * 0.74
        rz = hd_z1 + 0.02 + f * 0.38
        for si in range(7):
            ry = hd_y0 - 0.04 + (hd_y1 - hd_y0 + 0.08) * ((si + 0.5) / 7.0)
            bm_add_chamfer_box(
                bms["slate" if (ci + si) % 2 == 0 else "oak"],
                Vector((rx, ry, rz + 0.03)),
                (0.30, (hd_y1 - hd_y0) / 7.2, 0.026),
                Matrix.Rotation(hr_ang - math.radians(3.5), 3, "Y"),
                bevel=0.005,
            )

    # 5. Heavy iron-studded arched barracks door (-Y) + stone entry step + city-watch shield crest
    door_x = cx + 0.24
    add_arched_door(bms["quoin"], bms["oak"], bms["iron"], Vector((door_x, cy - hy, z_plinth)), Vector((0, -1, 0)), width=0.76, height=1.22, studded=True, double_leaf=False)
    add_stone_steps(bms["quoin"], door_x, cy - hy - 0.02, 0.0, z_plinth, width=0.98, depth=0.28, num_steps=2)

    # Valfoix City Watch painted heraldic shield plaque above the door
    sh_c = Vector((door_x, cy - hy - 0.048, 1.88))
    bm_add_chamfer_box(bms["iron"], sh_c + Vector((0, 0.012, 0)), (0.40, 0.045, 0.46), bevel=0.016)
    bm_add_chamfer_box(bms["blue"], sh_c + Vector((0, -0.012, 0.02)), (0.34, 0.036, 0.38), bevel=0.014)
    bm_add_chamfer_box(bms["gold"], sh_c + Vector((0, -0.026, 0.02)), (0.065, 0.024, 0.32), bevel=0.005)
    bm_add_chamfer_box(bms["gold"], sh_c + Vector((0, -0.026, 0.06)), (0.26, 0.024, 0.065), bevel=0.005)

    # 6. Glowing wall-mounted forged-iron torch sconces flanking the barracks door!
    add_torch_sconce(bms["iron"], bms["oak"], bms["flame"], bms["flame_core"], Vector((door_x - 0.56, cy - hy, 1.24)), Vector((0, -1, 0)))
    add_torch_sconce(bms["iron"], bms["oak"], bms["flame"], bms["flame_core"], Vector((door_x + 0.56, cy - hy, 1.24)), Vector((0, -1, 0)))

    # 7. Wooden halberd & spear weapon rack beside the front door (front-left on plinth, cleanly clear of upper window!)
    rk_x = cx - 0.78
    rk_y = cy - hy - 0.27
    rk_z = z_plinth
    # Sturdy oak A-frame side uprights + lower rest trough + upper notched crossbar
    for sx in (-0.34, 0.34):
        bm_add_chamfer_box(bms["oak"], Vector((rk_x + sx, rk_y, rk_z + 0.40)), (0.065, 0.24, 0.065), bevel=0.006)
        bm_add_beam_between(bms["oak"], Vector((rk_x + sx, rk_y - 0.10, rk_z + 0.02)), Vector((rk_x + sx, rk_y + 0.08, rk_z + 0.80)), 0.055, 0.055)
        bm_add_beam_between(bms["oak"], Vector((rk_x + sx, rk_y + 0.14, rk_z + 0.02)), Vector((rk_x + sx, rk_y + 0.08, rk_z + 0.80)), 0.055, 0.055)
    bm_add_chamfer_box(bms["plank"], Vector((rk_x, rk_y + 0.02, rk_z + 0.07)), (0.76, 0.24, 0.055), bevel=0.006)
    bm_add_chamfer_box(bms["plank"], Vector((rk_x, rk_y + 0.07, rk_z + 0.72)), (0.76, 0.075, 0.065), bevel=0.006)
    # 4 upright polearms: 2 steel halberds + 2 iron-tipped spears leaning cleanly in rack!
    for wi, wx_off in enumerate((-0.24, -0.08, 0.08, 0.24)):
        p_bot = Vector((rk_x + wx_off, rk_y - 0.02, rk_z + 0.09))
        p_top = Vector((rk_x + wx_off, rk_y + 0.09, rk_z + 1.24 + 0.06 * (wi % 2)))
        bm_add_cyl_between(bms["plank"], p_bot, p_top, 0.020, 0.018, segs=7)
        if wi in (0, 2):
            # Halberd: vertical top spike + crescent axe blade + rear beak fluke
            bm_add_cyl_between(bms["steel"], p_top - Vector((0, 0, 0.04)), p_top + Vector((0, 0, 0.24)), 0.024, 0.004, segs=6)
            bm_add_chamfer_box(bms["steel"], p_top + Vector((0.085, -0.01, -0.03)), (0.16, 0.022, 0.19), rot_deg(0, 8, 0), bevel=0.004)
            bm_add_chamfer_box(bms["steel"], p_top + Vector((-0.065, -0.01, -0.02)), (0.11, 0.018, 0.045), rot_deg(0, -18, 0), bevel=0.004)
        else:
            # Leaf-bladed guard spearhead
            bm_add_cyl_between(bms["steel"], p_top - Vector((0, 0, 0.04)), p_top + Vector((0, 0, 0.26)), 0.032, 0.004, segs=6)
            bm_add_chamfer_box(bms["iron"], p_top - Vector((0, 0, 0.03)), (0.045, 0.045, 0.045), bevel=0.006)

    # 8. Fortified barred windows with warm glow on upper front, left, and back
    for wpos, wnrm in [
        (Vector((cx - 0.68, cy - hy, 2.02)), Vector((0, -1, 0))),
        (Vector((cx + 0.82, cy - hy, 2.02)), Vector((0, -1, 0))),
        (Vector((cx - hx, cy - 0.36, 1.92)), Vector((-1, 0, 0))),
        (Vector((cx - hx, cy + 0.42, 1.92)), Vector((-1, 0, 0))),
        (Vector((cx - hx, cy + 0.04, 0.96)), Vector((-1, 0, 0))),
        (Vector((cx - 0.45, cy + hy, 1.92)), Vector((0, 1, 0))),
        (Vector((cx + 0.48, cy + hy, 1.92)), Vector((0, 1, 0))),
    ]:
        add_medieval_window(bms["quoin"], bms["glow"], bms["iron"], bms["oak"], wpos, wnrm, width=0.38, height=0.46, has_shutters=False)

    objs = finalize_bmesh_dict("Barracks", bms, mats, smooth_set={"flame", "flame_core"})
    export_and_verify_terrain("bldg_valfoix_watch_barracks", objs, mobile_target_tris=6500)


# ===========================================================================
# 5. bldg_weeping_river_sanctum — Weeping River Sanctum
# ===========================================================================

def build_bldg_weeping_river_sanctum():
    clear_scene()
    rng = random.Random(605)

    mats = {
        "stone": make_pbr_mat("San_Stone", "#717771", roughness=0.87, mobile_mat_type=0),
        "stone_lt": make_pbr_mat("San_StoneLt", "#898f87", roughness=0.83, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("San_StoneDk", "#565d58", roughness=0.90, mobile_mat_type=0),
        "water": make_pbr_mat("San_Water", "#244e5c", roughness=0.24, mobile_mat_type=2),
        "moss": make_pbr_mat("San_Moss", "#3f5732", roughness=0.89, mobile_mat_type=0),
        "vine": make_pbr_mat("San_Vine", "#5d7a47", roughness=0.85, mobile_mat_type=0),
        "vine_lt": make_pbr_mat("San_VineLt", "#75925b", roughness=0.84, mobile_mat_type=0),
        "wax": make_pbr_mat("San_Wax", "#ddd7c8", roughness=0.76, mobile_mat_type=0),
        "ice_flame": make_pbr_mat("San_IceFlame", "#8ce8ff", roughness=0.22, emission_hex="#62dbff", emission_strength=3.6, mobile_mat_type=3),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Grounded circular stepped mossy limestone plinth with sunken stepped circular pool basin!
    # Solid bottom floor slab at Z = 0.00..0.14 so water sits recessed cleanly at Z = 0.14
    bm_add_oct_prism(bms["stone_dk"], (0.0, 0.0), 0.0, 0.13, 1.60, 1.58, sides=24, rot_z=0.0)
    # Outer stepped rings rising around the sunken pool (leaving inner basin open!)
    bm_add_annulus_ring(bms["stone"], (0.0, 0.0), 0.0, 0.15, 0.72, 1.60, segs=24)
    bm_add_annulus_ring(bms["stone_lt"], (0.0, 0.0), 0.14, 0.28, 0.84, 1.44, segs=24)
    bm_add_annulus_ring(bms["stone"], (0.0, 0.0), 0.27, 0.42, 0.94, 1.32, segs=24)
    # Carved stone pool coping blocks wrapping the inner rim (18 stones with subtle artisanal variation)
    for k in range(18):
        a = 2.0 * math.pi * k / 18.0
        px = math.cos(a) * 0.99
        py = math.sin(a) * 0.99
        bm_add_chamfer_box(
            bms["stone_lt" if k % 2 == 0 else "stone"],
            Vector((px, py, 0.435 + rng.uniform(-0.006, 0.008))),
            (0.22, 0.34, 0.075),
            Matrix.Rotation(a, 3, "Z"),
            bevel=0.015,
        )

    # Shimmering sunken river-pool water surface at Z=0.17 + central mossy river-stone island / stepping stones
    bm_add_oct_prism(bms["water"], (0.0, 0.0), 0.12, 0.18, 0.86, 0.86, sides=24)
    # Subtle concentric carved stone ripple/basin ring + small half-submerged sacred stepping boulder
    bm_add_oct_prism(bms["stone_dk"], (0.0, 0.0), 0.13, 0.24, 0.24, 0.19, sides=10)
    bm_add_sphere(bms["moss"], Vector((0.02, -0.02, 0.24)), 0.14, segs=8, rings=5, scale=(1.1, 0.95, 0.42))

    # 2. Six weathered stone columns arranged hexagonally around the rim (2 partially broken!)
    # Angles chosen so columns 4 & 5 face -Y (front): make col 4 & col 5 partially broken so the viewer
    # sees straight into the luminous pool, while 4 intact back/side columns support sweeping stone arches!
    col_r = 1.13
    col_z_base = 0.42
    col_angles = [math.radians(a) for a in (30, 90, 150, 210, 270, 330)]
    # Wait: -Y is 270 deg! Let's orient angles at (0, 60, 120, 180, 240, 300) so front -Y is framed between 240° and 300°!
    col_angles = [math.radians(a) for a in (0, 60, 120, 180, 240, 300)]
    # Intact columns: 0 (E), 1 (NE), 2 (NW), 3 (W) -> indices 0,1,2,3
    # Partially broken columns: 4 (SW, 240°) snapped at H=1.42; 5 (SE, 300°) snapped at H=1.08!
    col_heights = {0: 1.88, 1: 1.88, 2: 1.88, 3: 1.88, 4: 1.06, 5: 0.74}
    col_pos = [(math.cos(a) * col_r, math.sin(a) * col_r) for a in col_angles]

    for ci, ((px, py), ang) in enumerate(zip(col_pos, col_angles)):
        h = col_heights[ci]
        # Molded square plinth + torus base
        bm_add_chamfer_box(bms["stone_lt"], Vector((px, py, col_z_base + 0.06)), (0.36, 0.36, 0.13), Matrix.Rotation(ang, 3, "Z"), bevel=0.016)
        bm_add_oct_prism(bms["stone"], (px, py), col_z_base + 0.12, col_z_base + 0.22, 0.17, 0.14, sides=12)
        # Stacked weathered column drums with slight offset wear
        n_drums = 4 if ci < 4 else (3 if ci == 4 else 2)
        z_cur = col_z_base + 0.20
        drum_h = (h - 0.34) / float(n_drums) if ci < 4 else (h - 0.20) / float(n_drums)
        for di in range(n_drums):
            r_b = 0.132 - di * 0.004
            r_t = 0.128 - di * 0.004
            jx = rng.uniform(-0.006, 0.006)
            jy = rng.uniform(-0.006, 0.006)
            bm_add_oct_prism(
                bms["stone" if di % 2 == 0 else "stone_lt"],
                (px + jx, py + jy),
                z_cur,
                z_cur + drum_h * 0.98,
                r_b,
                r_t,
                sides=12,
                rot_z=ang,
            )
            z_cur += drum_h
        if ci < 4:
            # Carved flared rotunda capital + abacus block
            bm_add_oct_prism(bms["stone_lt"], (px, py), z_cur - 0.02, z_cur + 0.14, 0.13, 0.19, sides=12)
            bm_add_chamfer_box(bms["stone_lt"], Vector((px, py, z_cur + 0.18)), (0.38, 0.38, 0.095), Matrix.Rotation(ang, 3, "Z"), bevel=0.015)
        else:
            # Jagged broken column stub cap + moss cushion
            bm_add_chamfer_box(
                bms["stone_dk"],
                Vector((px, py, z_cur + 0.04)),
                (0.22, 0.20, 0.12),
                rot_deg(rng.uniform(-16, 16), rng.uniform(-16, 16), math.degrees(ang)),
                bevel=0.020,
            )
            bm_add_sphere(bms["moss"], Vector((px + 0.03, py - 0.02, z_cur + 0.09)), 0.12, segs=8, rings=5, scale=(1.1, 0.9, 0.55))

    # Fallen broken column drums resting beside the front plinth steps!
    bm_add_cyl_between(bms["stone"], Vector((0.88, -1.24, 0.13)), Vector((1.24, -1.04, 0.15)), 0.13, 0.125, segs=10)
    bm_add_cyl_between(bms["stone_lt"], Vector((-0.96, -1.22, 0.14)), Vector((-1.26, -0.96, 0.13)), 0.13, 0.125, segs=10)

    # 3. Curved arched stone arcade connecting the 4 intact columns + half-collapsed domed rib crown!
    z_cap_top = col_z_base + 1.88 + 0.08  # ~2.38
    # Build 3 full stone semicircular arches between intact pairs (0-1, 1-2, 2-3) + 2 broken arch stubs starting from 0->5 and 3->4!
    def add_rotunda_arch(a0, a1, full=True, stub_frac=0.45):
        segs = 10 if full else 5
        pts = []
        for i in range(segs + 1):
            t = (i / float(segs)) * (1.0 if full else stub_frac)
            ang = a0 + (a1 - a0) * t
            arch_lift = math.sin(t * math.pi) * 0.42
            pts.append(Vector((math.cos(ang) * col_r, math.sin(ang) * col_r, z_cap_top + arch_lift)))
        for i in range(len(pts) - 1):
            bm_add_beam_between(bms["stone" if i % 2 == 0 else "stone_lt"], pts[i], pts[i + 1], 0.24, 0.22, bevel=0.018)
        # Upper curved cornice ring stones crowning full arches
        if full:
            for i in range(6):
                t = (i + 0.5) / 6.0
                ang = a0 + (a1 - a0) * t
                bm_add_chamfer_box(
                    bms["stone_lt"],
                    Vector((math.cos(ang) * col_r, math.sin(ang) * col_r, z_cap_top + 0.46)),
                    (0.32, 0.34, 0.14),
                    Matrix.Rotation(ang, 3, "Z"),
                    bevel=0.018,
                )

    add_rotunda_arch(col_angles[0], col_angles[1], full=True)
    add_rotunda_arch(col_angles[1], col_angles[2], full=True)
    add_rotunda_arch(col_angles[2], col_angles[3], full=True)
    # Broken arch stubs springing from E (0°) toward SE (-60°) and from W (180°) toward SW (240°)
    add_rotunda_arch(col_angles[0], math.radians(-60), full=False, stub_frac=0.42)
    add_rotunda_arch(col_angles[3], col_angles[4], full=False, stub_frac=0.46)

    # Half-collapsed open dome stone ribs rising smoothly from the 4 intact columns into the stone oculus ring at Z ~3.16!
    z_dome = 3.16
    oc_rad = 0.38
    for ci in (0, 1, 2, 3):
        ang = col_angles[ci]
        rib_pts = []
        rib_rads = []
        for s in range(7):
            t = s / 6.0
            r = col_r * (1.0 - t) + oc_rad * t
            z = z_cap_top + 0.42 + math.sin(t * math.pi * 0.50) * (z_dome - z_cap_top - 0.42)
            rib_pts.append(Vector((math.cos(ang) * r, math.sin(ang) * r, z)))
            rib_rads.append(0.105 - 0.018 * t)
        loft_tube(bms["stone_lt"], rib_pts, rib_rads, segs=8)
    # Clean crescent stone oculus ring connecting all 4 ribs at summit (0° to 180°)
    for i in range(6):
        a0 = math.radians(i * 30.0)
        a1 = math.radians((i + 1) * 30.0)
        p0 = Vector((math.cos(a0) * oc_rad, math.sin(a0) * oc_rad, z_dome))
        p1 = Vector((math.cos(a1) * oc_rad, math.sin(a1) * oc_rad, z_dome))
        bm_add_beam_between(bms["stone" if i % 2 == 0 else "stone_lt"], p0, p1, 0.17, 0.14, bevel=0.016)

    # 4. Lush hanging mossy willow-drapery vines & damp moss cushions!
    # Moss pillows draped over arch crowns, cornice, and plinth steps
    for ang_deg in (10, 45, 78, 112, 145, 175):
        a = math.radians(ang_deg)
        bm_add_sphere(bms["moss"], Vector((math.cos(a) * col_r, math.sin(a) * col_r, z_cap_top + 0.52)), 0.18, segs=8, rings=5, scale=(1.2, 0.9, 0.55))
    for ang_deg in (20, 85, 140, 205, 255, 320):
        a = math.radians(ang_deg)
        bm_add_sphere(bms["moss"], Vector((math.cos(a) * 1.38, math.sin(a) * 1.38, 0.22)), 0.17, segs=8, rings=5, scale=(1.25, 0.95, 0.45))

    # Cascading vertical willow-vine garlands hanging gracefully from the arches & broken stubs
    vine_anchors = [
        (math.radians(15), z_cap_top + 0.42, 0.92),
        (math.radians(32), z_cap_top + 0.48, 1.18),
        (math.radians(52), z_cap_top + 0.34, 0.78),
        (math.radians(78), z_cap_top + 0.46, 1.24),
        (math.radians(96), z_cap_top + 0.44, 0.98),
        (math.radians(118), z_cap_top + 0.36, 0.85),
        (math.radians(142), z_cap_top + 0.48, 1.26),
        (math.radians(164), z_cap_top + 0.40, 0.95),
        (math.radians(196), z_cap_top + 0.30, 0.76),
        (math.radians(-18), z_cap_top + 0.28, 0.74),
    ]
    for vi, (va, vz0, vlen) in enumerate(vine_anchors):
        for strand in (-1, 0, 1):
            sa = va + strand * 0.055
            sr = col_r + (0.10 if strand % 2 == 0 else -0.06)
            slen = vlen * (1.0 if strand == 0 else rng.uniform(0.68, 0.88))
            pts = []
            rads = []
            for s in range(6):
                t = s / 5.0
                sway_x = math.sin(t * math.pi * 1.5 + vi) * 0.045
                sway_y = math.cos(t * math.pi * 1.2 + strand) * 0.045
                pts.append(Vector((math.cos(sa) * sr + sway_x, math.sin(sa) * sr + sway_y, vz0 - t * slen)))
                rads.append(0.036 * (1.0 - 0.65 * t))
            loft_tube(bms["vine" if (vi + strand) % 2 == 0 else "vine_lt"], pts, rads, segs=6)

    # 5. Pale ice-blue glowing votive candles clustered around the sunken pool rim!
    candle_clusters = [
        (math.radians(225), 0.98, 0.47, [(0.0, 0.0, 0.14), (0.09, -0.05, 0.10), (-0.08, -0.06, 0.11)]),
        (math.radians(265), 0.97, 0.47, [(0.0, 0.0, 0.15), (0.08, 0.05, 0.09)]),
        (math.radians(315), 0.98, 0.47, [(0.0, 0.0, 0.14), (-0.09, -0.04, 0.11), (0.07, -0.07, 0.09)]),
        (math.radians(40), 0.98, 0.47, [(0.0, 0.0, 0.13), (-0.08, 0.05, 0.10)]),
        (math.radians(140), 0.98, 0.47, [(0.0, 0.0, 0.15), (0.08, 0.05, 0.10)]),
    ]
    for ca, cr, cz, offsets in candle_clusters:
        bx, by = math.cos(ca) * cr, math.sin(ca) * cr
        for ox, oy, ch in offsets:
            cx_p, cy_p = bx + ox, by + oy
            bm_add_cyl_between(bms["wax"], Vector((cx_p, cy_p, cz)), Vector((cx_p, cy_p, cz + ch)), 0.036, 0.032, segs=8)
            # Teardrop pale ice-blue votive flame
            bm_add_sphere(bms["ice_flame"], Vector((cx_p, cy_p, cz + ch + 0.048)), 0.034, segs=8, rings=6, scale=(0.76, 0.76, 1.55))

    objs = finalize_bmesh_dict("Sanctum", bms, mats, smooth_set={"water", "moss", "vine", "vine_lt", "ice_flame"})
    export_and_verify_terrain("bldg_weeping_river_sanctum", objs, mobile_target_tris=6500)


# ===========================================================================
# 6. bldg_chapterhouse_dais — Collapsed Chapterhouse Dais
# ===========================================================================

def build_bldg_chapterhouse_dais():
    clear_scene()
    rng = random.Random(606)

    mats = {
        "stone": make_pbr_mat("Chp_Stone", "#898276", roughness=0.87, mobile_mat_type=0),
        "stone_lt": make_pbr_mat("Chp_StoneLt", "#a19a8d", roughness=0.83, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("Chp_StoneDk", "#666057", roughness=0.90, mobile_mat_type=0),
        "rubble": make_pbr_mat("Chp_Rubble", "#544f48", roughness=0.91, mobile_mat_type=0),
        "moss": make_pbr_mat("Chp_Moss", "#485c36", roughness=0.89, mobile_mat_type=0),
        "bronze": make_pbr_mat("Chp_Bronze", "#7e633f", metallic=0.72, roughness=0.44, mobile_mat_type=1),
        "patina": make_pbr_mat("Chp_Patina", "#527563", metallic=0.28, roughness=0.66, mobile_mat_type=0),
        "oak": make_pbr_mat("Chp_Oak", "#443426", roughness=0.86, mobile_mat_type=0),
        "wax": make_pbr_mat("Chp_Wax", "#d6ceb9", roughness=0.80, mobile_mat_type=0),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Ruined octagonal stepped Gothic abbey chapterhouse dais (~3.4 x 3.4u)
    rot8 = math.pi / 8.0
    bm_add_oct_prism(bms["stone_dk"], (0.0, 0.0), 0.0, 0.16, 1.70, 1.66, sides=8, rot_z=rot8)
    bm_add_oct_prism(bms["stone"], (0.0, 0.0), 0.15, 0.34, 1.48, 1.46, sides=8, rot_z=rot8)
    # Octagonal recessed flagstone paving slabs radiating cleanly around center (zero overlap with altar plinth!)
    for k in range(8):
        a = rot8 + 2.0 * math.pi * k / 8.0
        px, py = math.cos(a) * 1.04, math.sin(a) * 1.04
        bm_add_chamfer_box(
            bms["stone_lt" if k % 2 == 0 else "stone"],
            Vector((px, py, 0.362)),
            (0.36, 0.44, 0.036),
            Matrix.Rotation(a, 3, "Z"),
            bevel=0.010,
        )

    # 2. Soaring broken ribbed-vault buttress piers & curved vault ribs at octagonal corners!
    # Octagon vertex angles (rot8 + k*45°):
    # k=0: 22.5° (ENE), k=1: 67.5° (NNE), k=2: 112.5° (NNW), k=3: 157.5° (WNW),
    # k=4: 202.5° (WSW), k=5: 247.5° (SSW - front-left), k=6: 292.5° (SSE - front-right), k=7: 337.5° (ESE)
    # Keep k=0,1,2,3,4 soaring high with curved broken vault ribs! Break k=5,6,7 down low so front (-Y) opens dramatically!
    pier_r = 1.34
    z_dais = 0.34
    pier_specs = {
        0: (2.25, 0.56),  # ENE: tall pier + soaring rib reaching 56% toward collapsed center
        1: (2.60, 0.72),  # NNE: tallest pier + dramatic rib reaching 72%
        2: (2.60, 0.68),  # NNW: tallest pier + dramatic rib reaching 68%
        3: (2.30, 0.58),  # WNW: tall pier + soaring rib
        4: (1.72, 0.36),  # WSW: medium-ruined pier + short stub rib
        5: (0.78, 0.0),   # SSW (front-left): broken ruin stump
        6: (0.52, 0.0),   # SSE (front-right): low rubble stump beside fallen bell
        7: (1.28, 0.0),   # ESE: half-broken buttress stump
    }

    for k, (pier_h, rib_frac) in pier_specs.items():
        ang = rot8 + 2.0 * math.pi * k / 8.0
        px, py = math.cos(ang) * pier_r, math.sin(ang) * pier_r
        rot_k = Matrix.Rotation(ang, 3, "Z")

        # Stepped exterior Gothic flying buttress fin projecting radially outward
        bm_add_chamfer_box(
            bms["stone"],
            Vector((px, py, z_dais + pier_h * 0.5)),
            (0.34, 0.34, pier_h),
            rot_k,
            bevel=0.018,
        )
        # Outer stepped buttress shoulder
        b_h1 = min(pier_h * 0.72, 1.48)
        bm_add_chamfer_box(
            bms["stone_dk"],
            Vector((math.cos(ang) * (pier_r + 0.16), math.sin(ang) * (pier_r + 0.16), z_dais + b_h1 * 0.5)),
            (0.24, 0.28, b_h1),
            rot_k,
            bevel=0.016,
        )
        bm_add_chamfer_box(
            bms["stone_lt"],
            Vector((math.cos(ang) * (pier_r + 0.16), math.sin(ang) * (pier_r + 0.16), z_dais + b_h1 + 0.04)),
            (0.28, 0.31, 0.09),
            rot_k @ Matrix.Rotation(math.radians(-22), 3, "Y"),
            bevel=0.014,
        )

        # Engaged inner Gothic vault shaft colonnette + capital
        if pier_h >= 1.65:
            ix, iy = math.cos(ang) * (pier_r - 0.18), math.sin(ang) * (pier_r - 0.18)
            bm_add_oct_prism(bms["stone_lt"], (ix, iy), z_dais, z_dais + pier_h - 0.20, 0.085, 0.080, sides=8, rot_z=ang)
            bm_add_oct_prism(bms["stone_lt"], (ix, iy), z_dais + pier_h - 0.22, z_dais + pier_h - 0.08, 0.085, 0.145, sides=8, rot_z=ang)
            # Broken pinnacle stub on top of pier
            bm_add_chamfer_box(bms["stone_lt"], Vector((px, py, z_dais + pier_h + 0.10)), (0.28, 0.26, 0.24), rot_k @ rot_deg(rng.uniform(-8, 8), rng.uniform(-8, 8), 0), bevel=0.018)

        # Soaring broken curved Gothic vault rib springing inward & upward toward center!
        if rib_frac > 0.05:
            z_spring = z_dais + pier_h - 0.14
            z_apex = 3.68
            n_r = 7
            r_pts = []
            r_rads = []
            for s in range(n_r):
                t = (s / float(n_r - 1)) * rib_frac
                rad_xy = (pier_r - 0.16) * (1.0 - t)
                z_val = z_spring + math.sin(t * math.pi * 0.55) * (z_apex - z_spring)
                r_pts.append(Vector((math.cos(ang) * rad_xy, math.sin(ang) * rad_xy, z_val)))
                r_rads.append(0.115 * (1.0 - 0.18 * t))
            loft_tube(bms["stone_lt"], r_pts, r_rads, segs=6)
        else:
            # Jagged broken rubble crown on ruined stumps
            bm_add_chamfer_box(bms["stone_dk"], Vector((px, py, z_dais + pier_h + 0.06)), (0.28, 0.24, 0.16), rot_k @ rot_deg(15, -12, 0), bevel=0.018)

    # 3. Shattered pointed Gothic tracery arch frame standing proudly across the back bay (between piers 1 and 2, facing -Y!)
    p1_ang, p2_ang = rot8 + 2.0 * math.pi * 1 / 8.0, rot8 + 2.0 * math.pi * 2 / 8.0
    bay_y = math.sin(p1_ang) * pier_r  # ~1.24 (+Y north wall)
    bay_hw = abs(math.cos(p1_ang) * pier_r)  # ~0.51
    # Lower ruined chapterhouse back wall sill beneath the tracery window
    bm_add_chamfer_box(bms["stone"], Vector((0.0, bay_y, z_dais + 0.34)), (bay_hw * 2.15, 0.26, 0.68), bevel=0.016)
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, bay_y, z_dais + 0.70)), (bay_hw * 2.22, 0.32, 0.085), bevel=0.015)

    # Soaring pointed Gothic window arch frame spanning between pier 1 and pier 2 (reaches Z ~3.55!)
    # Intact continuous pointed arch from left jamb over apex, broken cleanly on lower-right shoulder (zero floating stones!)
    tr_spring_z = z_dais + 2.15
    tr_arch_h = 0.98
    t_pts = pointed_arch_points(0.0, tr_spring_z, bay_hw + 0.04, tr_arch_h, half_segs=7)
    for i in range(len(t_pts) - 1):
        # Leave shattered upper-right break (i in 3, 4) while keeping left & right halves solidly anchored to piers!
        if i in (3, 4):
            continue
        p0 = Vector((t_pts[i][0], bay_y, t_pts[i][1]))
        p1 = Vector((t_pts[i + 1][0], bay_y, t_pts[i + 1][1]))
        bm_add_beam_between(bms["stone_lt" if i % 2 == 0 else "stone"], p0, p1, 0.24, 0.16, up_hint=Vector((0, -1, 0)), bevel=0.014)

    # Broken Gothic stone tracery mullions + shattered upper rose-ring anchored SOLIDLY into left mullion & left arch rib!
    bm_add_cyl_between(bms["stone_lt"], Vector((-0.20, bay_y, z_dais + 0.72)), Vector((-0.20, bay_y, tr_spring_z + 0.54)), 0.046, 0.042, segs=8)
    bm_add_cyl_between(bms["stone_lt"], Vector((0.20, bay_y, z_dais + 0.72)), Vector((0.20, bay_y, tr_spring_z - 0.12)), 0.046, 0.040, segs=8)
    # Horizontal broken transom stone tying left mullion solidly into pier 2 (-X side)
    bm_add_beam_between(bms["stone_lt"], Vector((-bay_hw - 0.02, bay_y, tr_spring_z + 0.04)), Vector((-0.18, bay_y, tr_spring_z + 0.04)), 0.12, 0.075, up_hint=Vector((0, -1, 0)))
    # Shattered stone oculus tracery C-arc anchored solidly at left mullion (-0.20) & top pointed arch apex!
    oc_c = Vector((0.0, bay_y, tr_spring_z + 0.44))
    oc_r = 0.22
    # Continuous connected arc from k=2 (72°) through top/left to k=7 (252°), solidly bridged into left mullion & upper arch!
    for k in range(2, 7):
        a0 = 2.0 * math.pi * k / 10.0
        a1 = 2.0 * math.pi * (k + 1) / 10.0
        bm_add_beam_between(
            bms["stone_lt"],
            oc_c + Vector((math.cos(a0) * oc_r, 0, math.sin(a0) * oc_r)),
            oc_c + Vector((math.cos(a1) * oc_r, 0, math.sin(a1) * oc_r)),
            0.10,
            0.072,
            up_hint=Vector((0, -1, 0)),
        )
    # Solid tracery tie-strut anchoring oculus crown up to the intact upper-left arch voussoirs
    bm_add_beam_between(bms["stone_lt"], oc_c + Vector((-0.06, 0, oc_r)), Vector((-0.08, bay_y, tr_spring_z + 0.88)), 0.095, 0.068, up_hint=Vector((0, -1, 0)))

    # Ruined flanking side curtain-wall stubs between piers (0-1 and 2-3)
    for (ka, kb, wh) in [(0, 1, 1.38), (2, 3, 1.52), (3, 4, 0.96)]:
        aa = rot8 + 2.0 * math.pi * ka / 8.0
        ab = rot8 + 2.0 * math.pi * kb / 8.0
        pa = Vector((math.cos(aa) * pier_r, math.sin(aa) * pier_r, z_dais + wh * 0.5))
        pb = Vector((math.cos(ab) * pier_r, math.sin(ab) * pier_r, z_dais + wh * 0.5))
        bm_add_beam_between(bms["stone"], pa, pb, 0.24, wh, up_hint=Vector((0, 0, 1)), bevel=0.018)
        # Stepped broken wall top stones
        bm_add_chamfer_box(bms["stone_dk"], pa.lerp(pb, 0.32) + Vector((0, 0, wh * 0.5 + 0.06)), (0.34, 0.24, 0.16), rot_deg(0, 0, math.degrees(0.5 * (aa + ab))), bevel=0.016)

    # 4. Cracked carved-stone abbey altar podium at center!
    alt_z = z_dais + 0.02
    # Inner stepped altar plinth
    bm_add_chamfer_box(bms["stone_dk"], Vector((0.0, 0.02, alt_z + 0.06)), (1.16, 0.80, 0.12), bevel=0.018)
    # Carved altar body with Gothic recessed arcade pillars on front (-Y)
    bm_add_chamfer_box(bms["stone"], Vector((0.0, 0.02, alt_z + 0.42)), (0.94, 0.56, 0.62), bevel=0.018)
    for px_a in (-0.36, -0.12, 0.12, 0.36):
        bm_add_chamfer_box(bms["stone_lt"], Vector((px_a, -0.27, alt_z + 0.42)), (0.075, 0.055, 0.54), bevel=0.010)
    # Cracked overhanging carved-stone mensa top slab — split dramatically into TWO slightly tilted halves!
    bm_add_chamfer_box(
        bms["stone_lt"],
        Vector((-0.26, 0.02, alt_z + 0.78)),
        (0.54, 0.68, 0.11),
        rot_deg(2.0, -3.5, 2.0),
        bevel=0.016,
    )
    bm_add_chamfer_box(
        bms["stone_lt"],
        Vector((0.28, 0.01, alt_z + 0.76)),
        (0.50, 0.66, 0.11),
        rot_deg(-3.0, 4.5, -3.0),
        bevel=0.016,
    )
    # Melted abbey votive candle stubs on the left altar slab
    for cx_c, cy_c, ch_c in [(-0.34, -0.10, 0.12), (-0.25, -0.14, 0.08), (-0.38, 0.08, 0.09)]:
        bm_add_cyl_between(bms["wax"], Vector((cx_c, cy_c, alt_z + 0.82)), Vector((cx_c, cy_c, alt_z + 0.82 + ch_c)), 0.028, 0.024, segs=7)

    # 5. Half-buried weathered bronze abbey bell resting prominently beside front-right rubble!
    bell_origin = Vector((0.72, -1.16, 0.24))
    bell_rot = rot_deg(58.0, 18.0, -38.0)  # tilted half-buried in tumbled stone rubble, clearly visible from front-3/4!
    # Lathe bell profile cleanly along local Z axis
    bell_prof = [
        (0.00, 0.34, 0.29),  # flared mouth lip (outer, inner)
        (0.09, 0.29, 0.24),
        (0.24, 0.22, 0.18),
        (0.44, 0.19, 0.14),
        (0.57, 0.15, 0.11),  # shoulder
        (0.64, 0.08, 0.03),  # crown
    ]
    b_segs = 16
    out_rings, in_rings = [], []
    for bz, ro, ri in bell_prof:
        ro_ring, ri_ring = [], []
        for k in range(b_segs):
            a = 2.0 * math.pi * k / b_segs
            ca, sa = math.cos(a), math.sin(a)
            po = bell_origin + bell_rot @ Vector((ca * ro, sa * ro, bz))
            pi = bell_origin + bell_rot @ Vector((ca * ri, sa * ri, bz))
            ro_ring.append(bms["bronze"].verts.new(po))
            ri_ring.append(bms["bronze"].verts.new(pi))
        out_rings.append(ro_ring)
        in_rings.append(ri_ring)
    for ri_idx in range(len(bell_prof) - 1):
        for k in range(b_segs):
            nk = (k + 1) % b_segs
            bms["bronze"].faces.new((out_rings[ri_idx][k], out_rings[ri_idx][nk], out_rings[ri_idx + 1][nk], out_rings[ri_idx + 1][k]))
            bms["bronze"].faces.new((in_rings[ri_idx + 1][k], in_rings[ri_idx + 1][nk], in_rings[ri_idx][nk], in_rings[ri_idx][k]))
    # Cap mouth rim & crown top
    for k in range(b_segs):
        nk = (k + 1) % b_segs
        bms["bronze"].faces.new((in_rings[0][k], in_rings[0][nk], out_rings[0][nk], out_rings[0][k]))
        bms["bronze"].faces.new((out_rings[-1][k], out_rings[-1][nk], in_rings[-1][nk], in_rings[-1][k]))
    bms["bronze"].faces.new(in_rings[-1])

    # Verdigris patina bands wrapping the weathered bronze bell + broken oak bell-yoke beam!
    for pz_b, pr_b in [(0.11, 0.298), (0.46, 0.195)]:
        p0 = bell_origin + bell_rot @ Vector((0, 0, pz_b - 0.028))
        p1 = bell_origin + bell_rot @ Vector((0, 0, pz_b + 0.028))
        bm_add_cyl_between(bms["patina"], p0, p1, pr_b, pr_b * 0.96, segs=16)
    # Broken wooden headstock yoke attached to crown of bell
    yoke_c = bell_origin + bell_rot @ Vector((0, 0, 0.70))
    bm_add_chamfer_box(bms["oak"], yoke_c, (0.52, 0.15, 0.15), bell_rot, bevel=0.015)

    # 6. Tumbled rubble piles, fractured vault voussoirs & moss tufts grounding the bell and dais!
    rubble_spots = [
        (0.62, -1.18, 0.14, (0.34, 0.28, 0.20)),
        (1.14, -0.82, 0.16, (0.32, 0.26, 0.22)),
        (0.86, -1.32, 0.11, (0.28, 0.24, 0.16)),
        (1.06, -1.16, 0.12, (0.26, 0.22, 0.18)),
        (-0.88, -1.16, 0.16, (0.36, 0.26, 0.22)),
        (-1.14, -0.84, 0.14, (0.30, 0.24, 0.18)),
        (-0.46, -0.86, 0.38, (0.26, 0.18, 0.14)),
        (0.42, 0.78, 0.39, (0.28, 0.22, 0.15)),
        (-0.56, 0.86, 0.39, (0.24, 0.20, 0.14)),
        (1.26, 0.28, 0.14, (0.32, 0.26, 0.18)),
    ]
    for r_i, (rx, ry, rz, rsz) in enumerate(rubble_spots):
        bm_add_chamfer_box(
            bms["rubble" if r_i % 2 == 0 else "stone_dk"],
            Vector((rx, ry, rz)),
            rsz,
            rot_deg(rng.uniform(-18, 18), rng.uniform(-18, 18), rng.uniform(0, 180)),
            bevel=0.022,
        )
    # Moss patches tucked across dais steps, broken stumps, and bell rubble
    for mx, my, mz, mr in [
        (0.72, -1.26, 0.18, 0.18),
        (-1.02, -1.04, 0.18, 0.17),
        (1.36, 0.56, 0.20, 0.18),
        (-1.32, 0.64, 0.22, 0.18),
        (0.05, 1.18, 0.42, 0.19),
        (-0.52, -1.24, 0.38, 0.16),
    ]:
        bm_add_sphere(bms["moss"], Vector((mx, my, mz)), mr, segs=8, rings=5, scale=(1.2, 0.95, 0.48))

    objs = finalize_bmesh_dict("Chapterhouse", bms, mats, smooth_set={"bronze", "patina", "moss"})
    export_and_verify_terrain("bldg_chapterhouse_dais", objs, mobile_target_tris=6500)


# ===========================================================================
# Main Batch Runner (Supports optional CLI building ID filter after '--')
# ===========================================================================

BUILDERS = [
    ("bldg_valfoix_south_bakery", build_bldg_valfoix_south_bakery),
    ("bldg_valfoix_tribunal_courthouse", build_bldg_valfoix_tribunal_courthouse),
    ("bldg_valfoix_chancellery", build_bldg_valfoix_chancellery),
    ("bldg_valfoix_watch_barracks", build_bldg_valfoix_watch_barracks),
    ("bldg_weeping_river_sanctum", build_bldg_weeping_river_sanctum),
    ("bldg_chapterhouse_dais", build_bldg_chapterhouse_dais),
]


if __name__ == "__main__":
    argv = sys.argv
    selected = None
    if "--" in argv:
        extra = [a.strip() for a in argv[argv.index("--") + 1:] if a.strip()]
        if extra:
            selected = set(extra)

    for bldg_id, fn in BUILDERS:
        if selected is not None and bldg_id not in selected:
            continue
        print(f"\n================ BUILDING {bldg_id} ================")
        fn()
