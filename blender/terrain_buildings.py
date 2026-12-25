"""
MONTAILLOU TABLETOP RPG — Modular 3D Medieval Buildings (Blender 5.2.1)

Builds, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for:
  1. terrain_cottage   — Montaillou Pyrenean Stone & Half-Timbered Cottage (~3.0 x 2.8, H ~3.1)
  2. terrain_watermill — Countryside Timber Watermill with Sculpted Waterwheel (~3.2 x 2.8, H ~3.2)
  3. terrain_city_gate — Valfoix Walled Gatehouse & Curtain Wall with Open Arch (~4.2 x 2.0, H ~3.6)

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


# ---------------------------------------------------------------------------
# Fast, Clean Architectural BMesh Primitives (Zero Booleans, Zero Z-Fighting)
# ---------------------------------------------------------------------------

def bm_add_box(bm, center, size, rot_mat3=None, bevel=0.0, bevel_segs=1):
    """Add an oriented box (optionally chamfered) directly into an existing BMesh."""
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    bmesh.ops.scale(bm, vec=Vector(size), verts=verts)
    if bevel > 1e-5:
        vset = set(verts)
        edges = [e for e in bm.edges if e.verts[0] in vset and e.verts[1] in vset]
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=min(bevel, min(size) * 0.32),
            offset_type="OFFSET",
            segments=bevel_segs,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        # Re-gather vertices belonging to this new box component
        # (Simpler: build in temp bm if bevel is used, then merge!)
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    if bevel <= 1e-5:
        bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=verts)


def bm_add_chamfer_box(bm, center, size, rot_mat3=None, bevel=0.012, segs=1):
    """Safely add a chamfered box to `bm` without disturbing existing geometry."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.scale(tmp, vec=Vector(size), verts=tmp.verts)
    if bevel > 1e-5:
        eff_b = min(bevel, min(size) * 0.30)
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=eff_b,
            offset_type="OFFSET",
            segments=segs,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_cyl_between(bm, p0, p1, r0, r1=None, segs=10, cap=True):
    """Add a tapered cylinder/beam/log/spoke directly between 3D points p0 and p1."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    if r1 is None:
        r1 = r0
    vec = p1 - p0
    length = vec.length
    if length < 1e-5:
        return
    z_axis = vec.normalized()
    ref = Vector((0, 0, 1)) if abs(z_axis.z) < 0.92 else Vector((1, 0, 0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    ring0 = []
    ring1 = []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        ring0.append(bm.verts.new(p0 + (x_axis * ca + y_axis * sa) * r0))
        ring1.append(bm.verts.new(p1 + (x_axis * ca + y_axis * sa) * r1))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((ring0[k], ring0[nk], ring1[nk], ring1[k]))
    if cap:
        bm.faces.new(list(reversed(ring0)))
        bm.faces.new(ring1)


def bm_add_beam_between(bm, p0, p1, width, thickness, up_hint=Vector((0, 0, 1)), bevel=0.008):
    """Add a chamfered rectangular oak beam running cleanly from p0 to p1."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    vec = p1 - p0
    length = vec.length
    if length < 1e-5:
        return
    axis = vec.normalized()
    ref = up_hint.normalized()
    if abs(axis.dot(ref)) > 0.96:
        ref = Vector((1, 0, 0)) if abs(axis.x) < 0.9 else Vector((0, 1, 0))
    side = axis.cross(ref).normalized()
    up = side.cross(axis).normalized()
    rot3 = Matrix((
        (axis.x, side.x, up.x),
        (axis.y, side.y, up.y),
        (axis.z, side.z, up.z),
    ))
    mid = (p0 + p1) * 0.5
    bm_add_chamfer_box(bm, mid, (length, width, thickness), rot3, bevel=bevel, segs=1)


def bm_add_gable_prism(bm, x_min, x_max, y_min, y_max, z_bot, z_eave, z_peak, ridge_axis="X"):
    """
    Create a watertight pentagonal gable house volume (rectangular walls up to z_eave,
    triangular gables rising to z_peak along ridge_axis 'X' or 'Y').
    """
    if ridge_axis == "X":
        ym = 0.5 * (y_min + y_max)
        # Profile in YZ plane extruded along X from x_min to x_max
        prof = [
            (y_min, z_bot),
            (y_max, z_bot),
            (y_max, z_eave),
            (ym, z_peak),
            (y_min, z_eave),
        ]
        v_l = [bm.verts.new(Vector((x_min, py, pz))) for py, pz in prof]
        v_r = [bm.verts.new(Vector((x_max, py, pz))) for py, pz in prof]
    else:
        xm = 0.5 * (x_min + x_max)
        prof = [
            (x_min, z_bot),
            (x_max, z_bot),
            (x_max, z_eave),
            (xm, z_peak),
            (x_min, z_eave),
        ]
        v_l = [bm.verts.new(Vector((px, y_min, pz))) for px, pz in prof]
        v_r = [bm.verts.new(Vector((px, y_max, pz))) for px, pz in prof]

    n = len(prof)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((v_l[i], v_l[ni], v_r[ni], v_r[i]))
    bm.faces.new(list(reversed(v_l)))
    bm.faces.new(v_r)


def bm_add_gable_tri(bm, x_min, x_max, y_min, y_max, z_base, z_peak, ridge_axis="X"):
    """Watertight triangular attic prism (z_base to z_peak) matching a pitched roof."""
    if ridge_axis == "X":
        ym = 0.5 * (y_min + y_max)
        prof = [(y_min, z_base), (y_max, z_base), (ym, z_peak)]
        v_l = [bm.verts.new(Vector((x_min, py, pz))) for py, pz in prof]
        v_r = [bm.verts.new(Vector((x_max, py, pz))) for py, pz in prof]
    else:
        xm = 0.5 * (x_min + x_max)
        prof = [(x_min, z_base), (x_max, z_base), (xm, z_peak)]
        v_l = [bm.verts.new(Vector((px, y_min, pz))) for px, pz in prof]
        v_r = [bm.verts.new(Vector((px, y_max, pz))) for px, pz in prof]
    n = 3
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((v_l[i], v_l[ni], v_r[ni], v_r[i]))
    bm.faces.new(list(reversed(v_l)))
    bm.faces.new(v_r)


def bm_add_arch_wall(bm, x_min, x_max, y_min, y_max, z_bot, z_top, arch_cx, arch_half_w, arch_spring_z, arch_segs=18):
    """
    Create an exact watertight stone wall pierced by a full open semicircular arch!
    Produces front face, back face, inner barrel-vault soffit, side jambs, and top deck.
    """
    r = arch_half_w
    # Build arch curve points from right jamb (angle=0) over crown (pi/2) to left jamb (pi)
    arch_pts = []
    # Bottom right jamb
    arch_pts.append((arch_cx + r, z_bot))
    for i in range(arch_segs + 1):
        ang = math.pi * (i / float(arch_segs))
        ax = arch_cx + math.cos(ang) * r
        az = arch_spring_z + math.sin(ang) * r
        arch_pts.append((ax, az))
    # Bottom left jamb
    arch_pts.append((arch_cx - r, z_bot))

    # Build matching outer perimeter points mapped cleanly for quad fan strips
    # Left pier: x_min .. arch_cx - r, Right pier: arch_cx + r .. x_max, Spandrel above arch up to z_top
    # Cleanest non-overlapping quad decomposition:
    # 1. Left solid pier block: [x_min, arch_cx - r] x [z_bot, z_top]
    # 2. Right solid pier block: [arch_cx + r, x_max] x [z_bot, z_top]
    # 3. Spandrel arch ring above [arch_cx - r, arch_cx + r]: quad strip from arch curve up to z_top!
    def add_pier(xa, xb):
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * (xa + xb), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            (xb - xa, y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )

    add_pier(x_min, arch_cx - r)
    add_pier(arch_cx + r, x_max)

    # Spandrel quad strip over the arch
    f_in = []
    f_out = []
    b_in = []
    b_out = []
    for i in range(arch_segs + 1):
        ang = math.pi * (i / float(arch_segs))  # 0 (right) -> pi (left)
        ax = arch_cx + math.cos(ang) * r
        az = arch_spring_z + math.sin(ang) * r
        # Top edge projects cleanly straight up to z_top at the same X!
        tx = ax
        tz = z_top
        f_in.append(bm.verts.new(Vector((ax, y_min, az))))
        f_out.append(bm.verts.new(Vector((tx, y_min, tz))))
        b_in.append(bm.verts.new(Vector((ax, y_max, az))))
        b_out.append(bm.verts.new(Vector((tx, y_max, tz))))

    for i in range(arch_segs):
        # Front spandrel face
        bm.faces.new((f_in[i], f_out[i], f_out[i + 1], f_in[i + 1]))
        # Back spandrel face
        bm.faces.new((b_in[i + 1], b_out[i + 1], b_out[i], b_in[i]))
        # Underside barrel-vault soffit
        bm.faces.new((f_in[i], f_in[i + 1], b_in[i + 1], b_in[i]))
        # Top deck face
        bm.faces.new((f_out[i + 1], f_out[i], b_out[i], b_out[i + 1]))

    # Side caps of spandrel at i=0 and i=arch_segs (connects flush to piers)
    bm.faces.new((f_in[0], b_in[0], b_out[0], f_out[0]))
    bm.faces.new((f_out[-1], b_out[-1], b_in[-1], f_in[-1]))


def add_corner_quoins(bm, cx, cy, half_x, half_y, z_bot, z_top, courses=6, q_len=0.26, q_short=0.14, q_thick=0.032, rng=None):
    """Add alternating long-and-short medieval limestone quoin blocks wrapping all 4 corners."""
    if rng is None:
        rng = random.Random(42)
    h_step = (z_top - z_bot) / float(courses)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            for ci in range(courses):
                zc = z_bot + (ci + 0.5) * h_step
                sh = h_step * 0.88
                # Alternate long arm along X vs Y each course
                if ci % 2 == 0:
                    lx = q_len * rng.uniform(0.92, 1.08)
                    ly = q_short * rng.uniform(0.92, 1.08)
                else:
                    lx = q_short * rng.uniform(0.92, 1.08)
                    ly = q_len * rng.uniform(0.92, 1.08)
                # Protrude cleanly outside wall corner by q_thick (zero Z-fighting!)
                qx = cx + sx * (half_x + q_thick - lx * 0.5)
                qy = cy + sy * (half_y + q_thick - ly * 0.5)
                bm_add_chamfer_box(bm, Vector((qx, qy, zc)), (lx, ly, sh), bevel=0.014, segs=1)


def add_rustic_wall_stones(bm, wall_center, wall_normal, u_axis, span_u, z_bot, z_top, count=14, depth=0.030, rng=None):
    """Scatter sculpted protruding masonry stones across a stone wall face for miniature drybrush relief."""
    if rng is None:
        rng = random.Random(17)
    n_vec = Vector(wall_normal).normalized()
    u_vec = Vector(u_axis).normalized()
    v_vec = Vector((0, 0, 1))
    rot3 = Matrix((
        (u_vec.x, n_vec.x, v_vec.x),
        (u_vec.y, n_vec.y, v_vec.y),
        (u_vec.z, n_vec.z, v_vec.z),
    ))
    for _ in range(count):
        u_off = rng.uniform(-span_u * 0.44, span_u * 0.44)
        z_off = rng.uniform(z_bot + 0.08, z_top - 0.08)
        sw = rng.uniform(0.16, 0.34)
        sh = rng.uniform(0.09, 0.16)
        sd = depth * rng.uniform(0.85, 1.35)
        pos = Vector(wall_center) + u_vec * u_off + n_vec * (sd * 0.36) + Vector((0, 0, z_off - wall_center.z))
        bm_add_chamfer_box(bm, pos, (sw, sd, sh), rot3, bevel=0.012, segs=1)


def add_medieval_window(
    bm_wood,
    bm_glow,
    bm_iron,
    bm_shutter,
    center,
    normal,
    width=0.46,
    height=0.52,
    has_shutters=True,
    shutter_open_deg=15.0,
):
    """
    Build a detailed recessed medieval leaded-glass glowing window protruding cleanly
    off a wall surface with ZERO Z-fighting (strictly layered normal offsets!).
    """
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(n).normalized()  # right when looking out, or consistent horizontal tangent
    rot3 = Matrix((
        (right.x, n.x, up.x),
        (right.y, n.y, up.y),
        (right.z, n.z, up.z),
    ))
    c = Vector(center)
    fw = 0.055  # frame timber width

    # 1. Outer timber surround frame (+0.025 proud of wall)
    bm_add_chamfer_box(bm_wood, c + n * 0.024 + up * (height * 0.5 + fw * 0.4), (width + fw * 2.2, 0.068, fw * 1.1), rot3, bevel=0.008)
    # Chunky protruding oak sill (+0.052 proud of wall)
    bm_add_chamfer_box(bm_wood, c + n * 0.044 - up * (height * 0.5 + fw * 0.45), (width + fw * 2.8, 0.115, fw * 1.25), rot3, bevel=0.010)
    # Two little sill corbel brackets underneath
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_wood,
            c + right * (sx * (width * 0.36)) + n * 0.036 - up * (height * 0.5 + fw * 1.35),
            (0.055, 0.085, 0.070),
            rot3,
            bevel=0.006,
        )
    # Side jamb timbers
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(
            bm_wood,
            c + right * (sx * (width * 0.5 + fw * 0.4)) + n * 0.022,
            (fw, 0.064, height),
            rot3,
            bevel=0.007,
        )

    # 2. Glowing warm-amber leaded glass pane (+0.018 proud of wall, strictly recessed behind mullions!)
    bm_add_chamfer_box(bm_glow, c + n * 0.018, (width * 0.96, 0.022, height * 0.96), rot3, bevel=0.0)

    # 3. Proud dark iron/wood leaded mullions (+0.036 proud of wall, clear of glass!)
    bm_add_chamfer_box(bm_iron, c + n * 0.036, (0.026, 0.020, height * 0.96), rot3, bevel=0.003)
    bm_add_chamfer_box(bm_iron, c + n * 0.036, (width * 0.96, 0.020, 0.026), rot3, bevel=0.003)
    # Secondary thin leaded bars
    for sy in (-0.25, 0.25):
        bm_add_chamfer_box(bm_iron, c + n * 0.034 + up * (height * sy), (width * 0.96, 0.014, 0.014), rot3, bevel=0.0)

    # 4. Open hinged wooden plank shutters flanking both sides
    if has_shutters:
        sh_w = width * 0.47
        sh_h = height * 0.96
        for sx in (-1.0, 1.0):
            hinge_pt = c + right * (sx * (width * 0.5 + fw * 0.85)) + n * 0.036
            ang = math.radians(-sx * shutter_open_deg)
            s_rot = rot3 @ Matrix.Rotation(ang, 3, "Z")
            # Shutter center offset outward from hinge
            s_dir = s_rot @ Vector((sx, 0, 0))
            s_nrm = s_rot @ Vector((0, 1, 0))
            sh_center = hinge_pt + s_dir * (sh_w * 0.52) + s_nrm * 0.010
            bm_add_chamfer_box(bm_shutter, sh_center, (sh_w, 0.028, sh_h), s_rot, bevel=0.005)
            # Shutter horizontal cross ledges & tiny iron hinges
            for sz in (-0.30, 0.30):
                bm_add_chamfer_box(
                    bm_wood,
                    sh_center + up * (sh_h * sz) + s_nrm * 0.016,
                    (sh_w * 0.90, 0.016, 0.038),
                    s_rot,
                    bevel=0.003,
                )
                bm_add_chamfer_box(
                    bm_iron,
                    hinge_pt + s_dir * (sh_w * 0.22) + up * (sh_h * sz) + s_nrm * 0.024,
                    (sh_w * 0.42, 0.012, 0.020),
                    s_rot,
                    bevel=0.0,
                )


def add_pitched_shingled_roof(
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
    overhang_x=0.24,
    overhang_y=0.26,
    courses=8,
    shingles_per_row=12,
    shingle_thick=0.030,
    seed=11,
):
    """
    Build a watertight pitched medieval roof (ridge along X) with:
    - Solid timber under-sheathing deck
    - Exposed eaves rafter tails + gable bargeboards
    - Overlapping staggered courses of hand-laid chamfered slate/wood shingles
    - Sculpted overlapping ridge cap tiles
    """
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)
    # Full eave drop along overhang_y
    z_eave_tip = z_eave - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_peak - z_eave_tip)

    # 1. Solid watertight dark timber sheathing slabs on both slopes (sits cleanly beneath shingles)
    # Lift roof plane cleanly by +0.055 so wall-plate & gable framing beams stay strictly underneath!
    z_eave = z_eave + 0.055
    z_peak = z_peak + 0.055
    z_eave_tip = z_eave - overhang_y * (rise / run)
    sheath_thick = 0.072
    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_peak + z_eave_tip)
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * (sheath_thick * 0.52),
            (dx_half * 2.0 - 0.04, slope_len + 0.04, sheath_thick),
            rmat,
            bevel=0.008,
        )

    # 2. Exposed wooden rafter tails along both eaves + gable fascia bargeboards!
    n_rafters = max(6, int(dx_half * 4.6))
    for i in range(n_rafters):
        tx = -dx_half + 0.10 + (2.0 * dx_half - 0.20) * (i / float(max(1, n_rafters - 1)))
        for sy in (-1.0, 1.0):
            p_top = Vector((cx + tx, cy + sy * (half_span_y * 0.65), z_eave + (z_peak - z_eave) * 0.35 - 0.085))
            p_bot = Vector((cx + tx, cy + sy * (dy_half + 0.05), z_eave_tip - 0.075))
            bm_add_beam_between(bm_wood, p_top, p_bot, 0.062, 0.068, bevel=0.006)

    # Gable bargeboards framing both roof ends (-X and +X) strictly below the shingle surface!
    for sx in (-1.0, 1.0):
        bx = cx + sx * (dx_half - 0.025)
        for sy in (-1.0, 1.0):
            p_pk = Vector((bx, cy, z_peak - 0.045))
            p_ev = Vector((bx, cy + sy * (dy_half + 0.02), z_eave_tip - 0.055))
            bm_add_beam_between(bm_wood, p_pk, p_ev, 0.052, 0.105, bevel=0.008)

    # 3. Overlapping staggered courses of hand-laid shingles!
    course_step = slope_len / float(courses)
    sh_len = course_step * 1.24  # generous overlap down-slope
    total_w = dx_half * 2.04
    base_sh_w = total_w / float(shingles_per_row)

    for sy in (-1.0, 1.0):
        rx = -sy * slope_ang
        rmat_base = Matrix.Rotation(rx, 3, "X")
        n_out = rmat_base @ Vector((0, 0, 1))
        down_dir = Vector((0, sy * math.cos(slope_ang), -math.sin(slope_ang))).normalized()

        for ci in range(courses):
            # Course 0 at bottom eave, course courses-1 at peak
            frac_down = 1.0 - (ci + 0.5) / float(courses)
            # Tilt each course slightly outward at bottom edge for realistic overlapping shingle steps!
            step_lift = 0.014 + 0.005 * (ci % 2)
            tilt_extra = sy * math.radians(3.4)
            rmat_c = Matrix.Rotation(rx + tilt_extra, 3, "X")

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
                dist_from_peak = frac_down * slope_len
                base_pt = Vector((sh_x, cy, z_peak)) + down_dir * dist_from_peak
                # Subtle artisanal hand-laid jitter
                j_out = rng.uniform(-0.004, 0.008)
                j_rot = Matrix.Rotation(rng.uniform(-0.03, 0.03), 3, "Y")
                center = base_pt + n_out * (step_lift + j_out)
                target_bm = bm_roof_a if ((ci + si + rng.randint(0, 1)) % 2 == 0) else bm_roof_b
                bm_add_chamfer_box(
                    target_bm,
                    center,
                    (sw * 0.94, sh_len, shingle_thick),
                    rmat_c @ j_rot,
                    bevel=0.006,
                    segs=1,
                )

    # 4. Sculpted overlapping stone/slate ridge cap tiles along peak!
    n_ridge = max(8, int(dx_half * 6.0))
    r_step = (dx_half * 2.04) / float(n_ridge)
    for ri in range(n_ridge):
        rx_pos = cx - dx_half * 1.02 + (ri + 0.5) * r_step
        # Two angled cap plates forming an inverted V over the peak, or thick chamfered saddle block
        bm_add_chamfer_box(
            bm_ridge,
            Vector((rx_pos, cy, z_peak + 0.058 + 0.006 * (ri % 2))),
            (r_step * 0.96, 0.21, 0.095),
            Matrix.Rotation(rng.uniform(-0.025, 0.025), 3, "Y"),
            bevel=0.026,
            segs=1,
        )


def add_wooden_barrel(bm_wood, bm_iron, bm_water, center_bottom, radius=0.22, height=0.46, seed=5):
    """Add a handcrafted medieval oak rain barrel with bulged staves & 3 forged iron hoops."""
    c = Vector(center_bottom)
    segs = 14
    rings_z = [0.0, height * 0.22, height * 0.50, height * 0.78, height]
    rings_r = [radius * 0.86, radius * 0.98, radius * 1.02, radius * 0.98, radius * 0.86]

    v_rings = []
    for rz, rr in zip(rings_z, rings_r):
        v_rings.append([
            bm_wood.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * rr, math.sin(2.0 * math.pi * k / segs) * rr, rz)))
            for k in range(segs)
        ])
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_wood.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_wood.faces.new(list(reversed(v_rings[0])))

    # Recessed inner rim + water/lid surface at top
    r_in = radius * 0.76
    rim_in_top = [
        bm_wood.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * r_in, math.sin(2.0 * math.pi * k / segs) * r_in, height)))
        for k in range(segs)
    ]
    rim_in_bot = [
        bm_wood.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * r_in, math.sin(2.0 * math.pi * k / segs) * r_in, height - 0.06)))
        for k in range(segs)
    ]
    for k in range(segs):
        nk = (k + 1) % segs
        bm_wood.faces.new((v_rings[-1][k], v_rings[-1][nk], rim_in_top[nk], rim_in_top[k]))
        bm_wood.faces.new((rim_in_top[k], rim_in_top[nk], rim_in_bot[nk], rim_in_bot[k]))
    bm_wood.faces.new(rim_in_bot)

    if bm_water is not None:
        w_ring = [
            bm_water.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * (r_in * 0.98), math.sin(2.0 * math.pi * k / segs) * (r_in * 0.98), height - 0.035)))
            for k in range(segs)
        ]
        bm_water.faces.new(w_ring)

    # 3 forged iron barrel hoops protruding cleanly outside staves
    for hf, hr in [(0.16, radius * 0.97), (0.50, radius * 1.045), (0.84, radius * 0.97)]:
        hz = height * hf
        hh = 0.028
        bm_add_cyl_between(bm_iron, c + Vector((0, 0, hz - hh * 0.5)), c + Vector((0, 0, hz + hh * 0.5)), hr, hr, segs=segs, cap=False)
        # Slight outer thickness ring (extruded hoop band)
        r_a = [bm_iron.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * (hr + 0.012), math.sin(2.0 * math.pi * k / segs) * (hr + 0.012), hz - hh * 0.5))) for k in range(segs)]
        r_b = [bm_iron.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * (hr + 0.012), math.sin(2.0 * math.pi * k / segs) * (hr + 0.012), hz + hh * 0.5))) for k in range(segs)]
        r_c = [bm_iron.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * (hr - 0.015), math.sin(2.0 * math.pi * k / segs) * (hr - 0.015), hz + hh * 0.5))) for k in range(segs)]
        r_d = [bm_iron.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * (hr - 0.015), math.sin(2.0 * math.pi * k / segs) * (hr - 0.015), hz - hh * 0.5))) for k in range(segs)]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_iron.faces.new((r_a[k], r_a[nk], r_b[nk], r_b[k]))
            bm_iron.faces.new((r_b[k], r_b[nk], r_c[nk], r_c[k]))
            bm_iron.faces.new((r_d[k], r_d[nk], r_a[nk], r_a[k]))


def add_stone_chimney(bm_stone, bm_stone_lt, bm_soot, cx, cy, z_bot, z_mid_step, z_top, wx=0.52, wy=0.58, rng=None):
    """Build a rugged stepped medieval Pyrenean stone hearth chimney with corbeled crown & soot flue."""
    if rng is None:
        rng = random.Random(29)
    # Lower wide hearth breast
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_bot + z_mid_step))), (wx * 1.18, wy * 1.18, z_mid_step - z_bot), bevel=0.022)
    # Stepped stone shoulder cap
    bm_add_chamfer_box(bm_stone_lt, Vector((cx, cy, z_mid_step + 0.05)), (wx * 1.24, wy * 1.24, 0.11), bevel=0.025)
    # Upper tapered flue shaft
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_mid_step + z_top - 0.16))), (wx * 0.90, wy * 0.90, z_top - 0.16 - z_mid_step), bevel=0.018)
    # Corbeled stone crown molding
    bm_add_chamfer_box(bm_stone_lt, Vector((cx, cy, z_top - 0.12)), (wx * 1.08, wy * 1.08, 0.095), bevel=0.016)
    bm_add_chamfer_box(bm_stone_lt, Vector((cx, cy, z_top - 0.03)), (wx * 1.16, wy * 1.16, 0.085), bevel=0.014)
    # Recessed dark soot chimney flue top (proud by 0.008 inside top cap)
    bm_add_chamfer_box(bm_soot, Vector((cx, cy, z_top + 0.012)), (wx * 0.66, wy * 0.66, 0.024), bevel=0.0)
    # Corner relief stones along chimney shaft
    add_corner_quoins(bm_stone_lt, cx, cy, wx * 0.45, wy * 0.45, z_mid_step + 0.12, z_top - 0.18, courses=5, q_len=0.16, q_short=0.09, q_thick=0.022, rng=rng)
    add_corner_quoins(bm_stone_lt, cx, cy, wx * 0.59, wy * 0.59, z_bot + 0.16, z_mid_step - 0.04, courses=4, q_len=0.20, q_short=0.11, q_thick=0.024, rng=rng)


# ===========================================================================
# 1. TERRAIN_COTTAGE — Montaillou Pyrenean Stone Cottage (~3.0 x 2.8, H ~3.1)
# ===========================================================================

def build_terrain_cottage():
    clear_scene()
    rng = random.Random(101)
    objs = []

    # Materials (matte-satin medieval tabletop palette matching Montaillou concept art!)
    mat_plinth = make_pbr_mat("Cot_Plinth", "#64605a", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Cot_Stone", "#76716a", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Cot_Quoin", "#8a847b", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Cot_Plaster", "#d2c3a8", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Cot_Oak", "#473526", roughness=0.80, mobile_mat_type=0)
    mat_door = make_pbr_mat("Cot_DoorWood", "#5d422d", roughness=0.78, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("Cot_Shutter", "#4f3a29", roughness=0.78, mobile_mat_type=0)
    mat_slate_a = make_pbr_mat("Cot_SlateA", "#474f5a", roughness=0.76, mobile_mat_type=0)
    mat_slate_b = make_pbr_mat("Cot_SlateB", "#3a424c", roughness=0.78, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Cot_Ridge", "#5c646f", roughness=0.80, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Cot_Iron", "#2b2d32", metallic=0.78, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Cot_WindowGlow", "#ffaa38", roughness=0.30, emission_hex="#ff9a24", emission_strength=2.6, mobile_mat_type=3)
    mat_log = make_pbr_mat("Cot_Firewood", "#6b4c32", roughness=0.86, mobile_mat_type=0)
    mat_log_end = make_pbr_mat("Cot_LogEnd", "#c2a070", roughness=0.84, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Cot_Moss", "#4e5e38", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Cot_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)
    mat_water = make_pbr_mat("Cot_BarrelWater", "#3a5664", roughness=0.28, mobile_mat_type=0)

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
    bm_glow = bmesh.new()
    bm_log = bmesh.new()
    bm_log_end = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()
    bm_water = bmesh.new()

    # Core building envelope (centered slightly left so chimney on +X keeps total X ~3.0)
    cx, cy = -0.08, 0.0
    hx, hy = 1.18, 0.94  # lower wall footprint 2.36 x 1.88
    z_plinth = 0.20
    z_stone_top = 1.32
    z_eave = 2.16        # generous half-timbered upper story clearly visible below eaves!
    z_peak = 3.16

    # 1. Chamfered fieldstone plinth + scattered perimeter cobbles & moss patches
    bm_add_chamfer_box(bm_plinth, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.18, hy * 2.0 + 0.18, z_plinth), bevel=0.036, segs=1)
    # Rugged plinth foundation stones wrapping edges
    for side_y in (-1.0, 1.0):
        for i in range(7):
            fx = cx - hx - 0.04 + (2.0 * hx + 0.08) * (i / 6.0)
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 0) else bm_quoin,
                Vector((fx, cy + side_y * (hy + 0.085), 0.105)),
                (rng.uniform(0.24, 0.34), 0.11, rng.uniform(0.16, 0.22)),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.018,
            )
    for side_x in (-1.0, 1.0):
        for i in range(6):
            fy = cy - hy + (2.0 * hy) * (i / 5.0)
            bm_add_chamfer_box(
                bm_stone if (i % 2 == 1) else bm_quoin,
                Vector((cx + side_x * (hx + 0.085), fy, 0.105)),
                (0.11, rng.uniform(0.22, 0.32), rng.uniform(0.16, 0.22)),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.018,
            )
    # Subtle low moss tufts tucked along plinth base
    for mx, my in [(-1.32, -0.82), (1.02, -1.04), (1.28, 0.85), (-1.22, 0.96), (-0.18, 1.08)]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.045)), (rng.uniform(0.22, 0.34), rng.uniform(0.14, 0.24), 0.085), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.032)

    # 2. Lower Pyrenean limestone walls + rustic stone relief + alternating corner quoins
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=6, q_len=0.28, q_short=0.14, q_thick=0.032, rng=rng)

    # Protruding rustic masonry courses on all 4 lower walls
    add_rustic_wall_stones(bm_quoin, Vector((cx + 0.52, cy - hy, 0.82)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.85, z_plinth + 0.05, z_stone_top - 0.08, count=7, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.82)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.90, z_plinth + 0.05, z_stone_top - 0.08, count=14, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.82)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.50, z_plinth + 0.05, z_stone_top - 0.08, count=10, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx + hx, cy, 0.82)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.45, z_plinth + 0.05, z_stone_top - 0.08, count=9, depth=0.028, rng=rng)

    # 3. Upper half-timbered plaster story + gables (slightly jettied outward by +0.06!)
    uhx = hx + 0.065
    uhy = hy + 0.065
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")

    # Heavy oak floor sill beams + supporting timber corbels under the jetty
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy + 0.015), z_stone_top + 0.025)), (uhx * 2.0 + 0.14, 0.11, 0.115), bevel=0.012)
        # Tuck upper wall-plate beam cleanly beneath the roof sheathing!
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.095)), (uhx * 2.0 + 0.08, 0.085, 0.085), bevel=0.008)
        # Carved wooden jetty corbels underneath front/back sill
        for ci in range(5):
            bx = cx - uhx + 0.22 + (uhx * 2.0 - 0.44) * (ci / 4.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy + 0.032), z_stone_top - 0.075)), (0.085, 0.125, 0.125), bevel=0.010)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.015), cy, z_stone_top + 0.025)), (0.11, uhy * 2.0 + 0.14, 0.115), bevel=0.012)
        bm_add_chamfer_box(bm_oak, Vector((cx + sx * (uhx + 0.010), cy, z_eave - 0.075)), (0.088, uhy * 2.0 + 0.06, 0.085), bevel=0.008)

    # Half-timber vertical studs + diagonal oak braces on Front (-Y) and Back (+Y) upper walls
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.016)
        stud_xs = [cx - uhx, cx - uhx * 0.50, cx, cx + uhx * 0.50, cx + uhx]
        for sxp in stud_xs:
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.07))), (0.086, 0.068, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        # Diagonal oak braces in outer bays
        bm_add_beam_between(bm_oak, Vector((stud_xs[0] + 0.02, wy, z_stone_top + 0.05)), Vector((stud_xs[1] - 0.02, wy, z_eave - 0.12)), 0.062, 0.068)
        bm_add_beam_between(bm_oak, Vector((stud_xs[4] - 0.02, wy, z_stone_top + 0.05)), Vector((stud_xs[3] + 0.02, wy, z_eave - 0.12)), 0.062, 0.068)

    # Half-timber framing + iconic diagonal gable chevron braces on Left (-X) and Right (+X) gables!
    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.016)
        # Lower upper-story studs (z_stone_top .. z_eave - 0.07)
        for yp in [cy - uhy, cy - uhy * 0.48, cy + uhy * 0.48, cy + uhy]:
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.07))), (0.068, 0.086, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        # Diagonal braces in side bays
        bm_add_beam_between(bm_oak, Vector((wx, cy - uhy + 0.04, z_stone_top + 0.05)), Vector((wx, cy - uhy * 0.48, z_eave - 0.12)), 0.064, 0.068)
        bm_add_beam_between(bm_oak, Vector((wx, cy + uhy - 0.04, z_stone_top + 0.05)), Vector((wx, cy + uhy * 0.48, z_eave - 0.12)), 0.064, 0.068)
        # Gable triangle framing tucked cleanly inside/below roof slope!
        z_collar = z_eave + (z_peak - z_eave) * 0.46
        half_collar_y = uhy * (1.0 - 0.48) - 0.04
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_collar)), (0.068, half_collar_y * 2.0, 0.078), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.066, 0.078)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy - 0.05), z_eave - 0.07)), Vector((wx, cy, z_peak - 0.08)), 0.062, 0.072)
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy * 0.52), z_eave - 0.05)), Vector((wx, cy + sy * (half_collar_y * 0.88), z_collar)), 0.058, 0.064)
            bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.04)), Vector((wx, cy + sy * (half_collar_y * 0.84), z_collar - 0.02)), 0.056, 0.060)

    # 4. Steep Pitched Layered Weathered Blue-Grey Slate Roof!
    add_pitched_shingled_roof(
        bm_slate_a,
        bm_slate_b,
        bm_ridge,
        bm_oak,
        cx=cx,
        cy=cy,
        half_len_x=uhx,
        half_span_y=uhy,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.24,
        overhang_y=0.23,
        courses=8,
        shingles_per_row=12,
        shingle_thick=0.030,
        seed=101,
    )

    # 5. Rugged Stone Hearth Chimney on the Right (+X) side!
    add_stone_chimney(
        bm_stone,
        bm_quoin,
        bm_soot,
        cx=cx + hx + 0.18,
        cy=cy + 0.10,
        z_bot=0.0,
        z_mid_step=1.62,
        z_top=3.44,
        wx=0.46,
        wy=0.56,
        rng=rng,
    )

    # 6. Recessed Heavy Plank Wooden Door + Iron Strap Hinges + Stone Step + Porch Awning (-Y front)
    door_x = cx - 0.42
    door_y = cy - hy
    door_w = 0.78
    door_h = 1.24
    # Stone threshold step grounded at Z = 0.0
    bm_add_chamfer_box(bm_quoin, Vector((door_x, door_y - 0.18, 0.065)), (door_w + 0.28, 0.38, 0.13), bevel=0.018)
    # Stone/timber door surround frame protruding +0.055 out from wall
    bm_add_chamfer_box(bm_oak, Vector((door_x, door_y - 0.036, 0.11 + door_h + 0.045)), (door_w + 0.24, 0.10, 0.105), bevel=0.010)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_oak, Vector((door_x + sx * (door_w * 0.5 + 0.055), door_y - 0.032, 0.11 + door_h * 0.5)), (0.105, 0.095, door_h), bevel=0.010)
    # 5 individual beveled vertical oak planks (recessed cleanly behind frame at door_y - 0.018!)
    n_planks = 5
    pw = door_w / float(n_planks)
    for pi in range(n_planks):
        px = door_x - door_w * 0.5 + (pi + 0.5) * pw
        bm_add_chamfer_box(bm_door, Vector((px, door_y - 0.018, 0.11 + door_h * 0.5)), (pw * 0.94, 0.045, door_h - 0.01), bevel=0.006)
    # Forged black iron strap hinges + iron ring handle (+0.046 proud, zero Z-fighting!)
    for hz in (0.11 + door_h * 0.24, 0.11 + door_h * 0.76):
        bm_add_chamfer_box(bm_iron, Vector((door_x - door_w * 0.16, door_y - 0.048, hz)), (door_w * 0.62, 0.020, 0.052), bevel=0.004)
        bm_add_cyl_between(bm_iron, Vector((door_x - door_w * 0.46, door_y - 0.055, hz - 0.04)), Vector((door_x - door_w * 0.46, door_y - 0.055, hz + 0.04)), 0.018, segs=8)
    # Iron pull ring handle on right side of door
    h_pt = Vector((door_x + door_w * 0.33, door_y - 0.052, 0.11 + door_h * 0.48))
    bm_add_chamfer_box(bm_iron, h_pt, (0.058, 0.022, 0.095), bevel=0.006)
    for rk in range(8):
        a0 = 2.0 * math.pi * rk / 8.0
        a1 = 2.0 * math.pi * (rk + 1) / 8.0
        p0 = h_pt + Vector((math.cos(a0) * 0.042, -0.022, -0.045 + math.sin(a0) * 0.042))
        p1 = h_pt + Vector((math.cos(a1) * 0.042, -0.022, -0.045 + math.sin(a1) * 0.042))
        bm_add_cyl_between(bm_iron, p0, p1, 0.010, segs=6)

    # Small sloped slate porch rain-hood over the front door supported by knee braces!
    hood_y0 = door_y - 0.04
    hood_y1 = door_y - 0.54
    hood_z0 = 1.56
    hood_z1 = 1.35
    hood_ang = math.atan2(hood_z0 - hood_z1, hood_y0 - hood_y1)
    h_rmat = Matrix.Rotation(hood_ang, 3, "X")
    h_nrm = h_rmat @ Vector((0, 0, 1))
    h_mid = Vector((door_x, 0.5 * (hood_y0 + hood_y1), 0.5 * (hood_z0 + hood_z1)))
    bm_add_chamfer_box(bm_oak, h_mid - h_nrm * 0.032, (door_w + 0.42, 0.58, 0.052), h_rmat, bevel=0.008)
    # Crisp slate tiles sitting cleanly ON TOP of the rain-hood sheathing!
    for hi in range(5):
        hx_tile = door_x - 0.46 + hi * 0.23
        for hr in range(2):
            f_d = 0.25 + hr * 0.46
            pt = Vector((hx_tile, hood_y0 + (hood_y1 - hood_y0) * f_d, hood_z0 + (hood_z1 - hood_z0) * f_d)) + h_nrm * (0.018 + 0.006 * (1 - hr))
            bm_add_chamfer_box(bm_slate_a if ((hi + hr) % 2 == 0) else bm_slate_b, pt, (0.21, 0.29, 0.028), h_rmat, bevel=0.005)
    # Knee brace brackets under porch hood
    for sx in (-1.0, 1.0):
        kx = door_x + sx * (door_w * 0.5 + 0.13)
        bm_add_beam_between(bm_oak, Vector((kx, door_y - 0.02, 1.04)), Vector((kx, hood_y1 + 0.08, hood_z1 - 0.04)), 0.060, 0.064)
        bm_add_beam_between(bm_oak, Vector((kx, door_y - 0.02, hood_z1 - 0.04)), Vector((kx, hood_y1 + 0.06, hood_z1 - 0.04)), 0.060, 0.064)

    # 7. Glowing Warm-Amber Leaded-Glass Windows (#ffaa38, mobile_mat_type=3) with Shutters!
    # Window 1: Front (-Y) lower stone wall, right of door
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.54, cy - hy, 0.78)),
        normal=Vector((0, -1, 0)),
        width=0.46, height=0.48, has_shutters=True, shutter_open_deg=14.0,
    )
    # Window 2: Front (-Y) upper half-timbered story (showcases cream plaster + timber frame!)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx + 0.34, cy - uhy, 1.72)),
        normal=Vector((0, -1, 0)),
        width=0.40, height=0.38, has_shutters=True, shutter_open_deg=16.0,
    )
    # Window 3: Left (-X) upper half-timbered gable wall (clearly visible in Front-3/4 and Top-3/4!)
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - uhx, cy, 1.74)),
        normal=Vector((-1, 0, 0)),
        width=0.44, height=0.44, has_shutters=True, shutter_open_deg=16.0,
    )
    # Window 4: Back (+Y) lower stone wall so the rear angle also feels warm and lived-in!
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((cx - 0.36, cy + hy, 0.80)),
        normal=Vector((0, 1, 0)),
        width=0.44, height=0.46, has_shutters=True, shutter_open_deg=12.0,
    )

    # 8. Neat Stacked Firewood Pile under timber rack beside Left (-X) wall!
    rack_x = cx - hx - 0.24
    rack_y0, rack_y1 = cy - 0.54, cy + 0.34
    # Two end-post timber uprights + lean-to rain plank cap
    for ry in (rack_y0, rack_y1):
        bm_add_chamfer_box(bm_oak, Vector((rack_x - 0.14, ry, 0.34)), (0.055, 0.055, 0.68), bevel=0.006)
        bm_add_chamfer_box(bm_oak, Vector((rack_x + 0.14, ry, 0.40)), (0.055, 0.055, 0.80), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((rack_x, 0.5 * (rack_y0 + rack_y1), 0.74)), (0.38, (rack_y1 - rack_y0) + 0.16, 0.042), rot_deg(0, -14, 0), bevel=0.006)
    # 4 neat stacked rows of split firewood logs
    row_counts = [6, 5, 4, 3]
    for ri, cnt in enumerate(row_counts):
        lz = 0.08 + ri * 0.125
        span = (cnt - 1) * 0.132
        for li in range(cnt):
            ly = 0.5 * (rack_y0 + rack_y1) - span * 0.5 + li * 0.132 + rng.uniform(-0.012, 0.012)
            lr = rng.uniform(0.054, 0.068)
            p_in = Vector((rack_x + 0.16, ly, lz))
            p_out = Vector((rack_x - 0.16 + rng.uniform(-0.02, 0.02), ly, lz + rng.uniform(-0.008, 0.008)))
            bm_add_cyl_between(bm_log, p_in, p_out, lr, lr * 0.94, segs=7, cap=False)
            # Pale cut-wood log end cap facing outward
            bm_add_cyl_between(bm_log_end, p_out, p_out + Vector((-0.014, 0, 0)), lr * 0.92, lr * 0.88, segs=7, cap=True)

    # 9. Wooden Rain Barrel nestled beside the front-right stone corner under the eaves!
    add_wooden_barrel(bm_door, bm_iron, bm_water, Vector((cx + hx - 0.10, cy - hy - 0.30, 0.0)), radius=0.22, height=0.48)

    # Convert all BMesh batches to scene objects
    parts = [
        ("Cot_Plinth", bm_plinth, mat_plinth, False),
        ("Cot_Stone", bm_stone, mat_stone, False),
        ("Cot_Quoins", bm_quoin, mat_quoin, False),
        ("Cot_Plaster", bm_plaster, mat_plaster, False),
        ("Cot_OakBeams", bm_oak, mat_oak, False),
        ("Cot_DoorWood", bm_door, mat_door, False),
        ("Cot_Shutters", bm_shutter, mat_shutter, False),
        ("Cot_SlateA", bm_slate_a, mat_slate_a, False),
        ("Cot_SlateB", bm_slate_b, mat_slate_b, False),
        ("Cot_Ridge", bm_ridge, mat_ridge, False),
        ("Cot_Iron", bm_iron, mat_iron, True),
        ("Cot_GlowWindows", bm_glow, mat_glow, False),
        ("Cot_Firewood", bm_log, mat_log, True),
        ("Cot_LogEnds", bm_log_end, mat_log_end, False),
        ("Cot_Moss", bm_moss, mat_moss, True),
        ("Cot_Soot", bm_soot, mat_soot, False),
        ("Cot_Water", bm_water, mat_water, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_cottage", objs, mobile_target_tris=9500)


# ===========================================================================
# 2. TERRAIN_WATERMILL — Countryside Timber Watermill (~3.2 x 2.8, H ~3.2)
# ===========================================================================

def build_terrain_watermill():
    clear_scene()
    rng = random.Random(202)
    objs = []

    # Materials matching concept_fullbleed_exploration_1798169916680.jpg
    mat_moss_stone = make_pbr_mat("Mill_MossStone", "#626a5b", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Mill_Stone", "#7a756b", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Mill_Quoin", "#8e887c", roughness=0.82, mobile_mat_type=0)
    mat_plaster = make_pbr_mat("Mill_Plaster", "#d2c0a3", roughness=0.84, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Mill_Oak", "#4a3624", roughness=0.80, mobile_mat_type=0)
    mat_wheel_wood = make_pbr_mat("Mill_WheelWood", "#634830", roughness=0.78, mobile_mat_type=0)
    mat_shingle_a = make_pbr_mat("Mill_ShingleA", "#5a4a3c", roughness=0.80, mobile_mat_type=0)
    mat_shingle_b = make_pbr_mat("Mill_ShingleB", "#493c30", roughness=0.82, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Mill_Ridge", "#3f3328", roughness=0.82, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Mill_Iron", "#2b2d31", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat("Mill_Glow", "#ffaa38", roughness=0.30, emission_hex="#ff9a22", emission_strength=2.6, mobile_mat_type=3)
    mat_millstone = make_pbr_mat("Mill_CarvedStone", "#a29c90", roughness=0.82, mobile_mat_type=0)
    mat_burlap = make_pbr_mat("Mill_Burlap", "#b59e76", roughness=0.88, mobile_mat_type=0)
    mat_burlap_d = make_pbr_mat("Mill_BurlapD", "#9a835e", roughness=0.88, mobile_mat_type=0)
    mat_water = make_pbr_mat("Mill_Water", "#5c8fa6", roughness=0.26, mobile_mat_type=0)
    mat_foam = make_pbr_mat("Mill_Foam", "#dce8ee", roughness=0.58, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Mill_Moss", "#4b6135", roughness=0.88, mobile_mat_type=0)
    mat_soot = make_pbr_mat("Mill_Soot", "#1e1d1c", roughness=0.92, mobile_mat_type=0)

    bm_mstone = bmesh.new()
    bm_stone = bmesh.new()
    bm_quoin = bmesh.new()
    bm_plaster = bmesh.new()
    bm_oak = bmesh.new()
    bm_wheel = bmesh.new()
    bm_shing_a = bmesh.new()
    bm_shing_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    bm_mwheel_stone = bmesh.new()
    bm_burlap = bmesh.new()
    bm_burlap_d = bmesh.new()
    bm_water = bmesh.new()
    bm_foam = bmesh.new()
    bm_moss = bmesh.new()
    bm_soot = bmesh.new()

    # Main millhouse shifted slightly left (-X) so the iconic waterwheel on +X centers the ~3.2 footprint!
    cx, cy = -0.38, -0.06
    hx, hy = 1.02, 0.94  # main millhouse 2.04 x 1.88
    z_plinth = 0.28
    z_stone_top = 1.32
    z_eave = 2.18
    z_peak = 3.22

    # 1. Mossy cut-stone river foundation & wheel-pit apron!
    bm_add_chamfer_box(bm_mstone, Vector((cx, cy, z_plinth * 0.5)), (hx * 2.0 + 0.22, hy * 2.0 + 0.22, z_plinth), bevel=0.042)
    # Cut stone foundation blocks around river base
    for sy in (-1.0, 1.0):
        for i in range(6):
            fx = cx - hx + (2.0 * hx) * (i / 5.0)
            bm_add_chamfer_box(
                bm_mstone if (i % 2 == 0) else bm_stone,
                Vector((fx, cy + sy * (hy + 0.10), 0.14)),
                (rng.uniform(0.28, 0.38), 0.14, rng.uniform(0.22, 0.29)),
                bevel=0.022,
            )
    # Lush moss cushions hugging the damp river foundation
    for mx, my, mw in [
        (cx + hx + 0.12, cy - 0.88, 0.34),
        (cx + hx + 0.14, cy + 0.84, 0.36),
        (cx - hx - 0.12, cy - 0.65, 0.28),
        (cx + 0.52, cy - hy - 0.14, 0.26),
        (cx + hx + 0.78, cy - 0.24, 0.28),
    ]:
        bm_add_chamfer_box(bm_moss, Vector((mx, my, 0.06)), (mw, mw * 0.72, 0.11), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.04)

    # 2. Lower stone mill walls + corner quoins + rustic masonry relief
    bm_add_chamfer_box(bm_stone, Vector((cx, cy, 0.5 * (z_plinth + z_stone_top))), (hx * 2.0, hy * 2.0, z_stone_top - z_plinth), bevel=0.016)
    add_corner_quoins(bm_quoin, cx, cy, hx, hy, z_plinth - 0.02, z_stone_top - 0.02, courses=5, q_len=0.26, q_short=0.14, q_thick=0.032, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx, cy + hy, 0.86)), Vector((0, 1, 0)), Vector((1, 0, 0)), 1.65, z_plinth + 0.06, z_stone_top - 0.08, count=11, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((cx - hx, cy, 0.86)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.50, z_plinth + 0.06, z_stone_top - 0.08, count=9, depth=0.028, rng=rng)
    add_rustic_wall_stones(bm_mstone, Vector((cx + hx, cy, 0.86)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.50, z_plinth + 0.06, z_stone_top - 0.08, count=9, depth=0.030, rng=rng)

    # 3. Upper half-timbered millhouse story & gables
    uhx = hx + 0.06
    uhy = hy + 0.06
    bm_add_gable_prism(bm_plaster, cx - uhx, cx + uhx, cy - uhy, cy + uhy, z_stone_top, z_eave, z_peak, ridge_axis="X")

    # Heavy oak framing beams, corbels, diagonal braces & gable trusses (tucked cleanly beneath roof!)
    for sy in (-1.0, 1.0):
        wy = cy + sy * (uhy + 0.016)
        bm_add_chamfer_box(bm_oak, Vector((cx, wy, z_stone_top + 0.025)), (uhx * 2.0 + 0.14, 0.11, 0.11), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((cx, cy + sy * (uhy - 0.005), z_eave - 0.095)), (uhx * 2.0 + 0.08, 0.085, 0.085), bevel=0.008)
        for ci in range(4):
            bx = cx - uhx + 0.24 + (uhx * 2.0 - 0.48) * (ci / 3.0)
            bm_add_chamfer_box(bm_oak, Vector((bx, cy + sy * (hy + 0.032), z_stone_top - 0.07)), (0.085, 0.12, 0.12), bevel=0.010)
        for sxp in [cx - uhx, cx - uhx * 0.45, cx + uhx * 0.45, cx + uhx]:
            bm_add_chamfer_box(bm_oak, Vector((sxp, wy, 0.5 * (z_stone_top + z_eave - 0.07))), (0.086, 0.068, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((cx - uhx + 0.03, wy, z_stone_top + 0.05)), Vector((cx - uhx * 0.45, wy, z_eave - 0.12)), 0.062, 0.068)
        bm_add_beam_between(bm_oak, Vector((cx + uhx - 0.03, wy, z_stone_top + 0.05)), Vector((cx + uhx * 0.45, wy, z_eave - 0.12)), 0.062, 0.068)

    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.016)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_stone_top + 0.025)), (0.11, uhy * 2.0 + 0.14, 0.11), bevel=0.010)
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_eave - 0.075)), (0.088, uhy * 2.0 + 0.06, 0.085), bevel=0.008)
        for yp in [cy - uhy, cy - uhy * 0.45, cy + uhy * 0.45, cy + uhy]:
            bm_add_chamfer_box(bm_oak, Vector((wx, yp, 0.5 * (z_stone_top + z_eave - 0.07))), (0.068, 0.086, (z_eave - 0.07) - z_stone_top), bevel=0.008)
        z_col = z_eave + (z_peak - z_eave) * 0.46
        hc_y = uhy * 0.48 - 0.04
        bm_add_chamfer_box(bm_oak, Vector((wx, cy, z_col)), (0.068, hc_y * 2.0, 0.078), bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.06)), Vector((wx, cy, z_peak - 0.08)), 0.066, 0.078)
        for sy in (-1.0, 1.0):
            bm_add_beam_between(bm_oak, Vector((wx, cy + sy * (uhy - 0.05), z_eave - 0.07)), Vector((wx, cy, z_peak - 0.08)), 0.062, 0.072)
            bm_add_beam_between(bm_oak, Vector((wx, cy, z_eave - 0.04)), Vector((wx, cy + sy * (hc_y * 0.85), z_col - 0.02)), 0.056, 0.062)

    # 4. Pitched Weathered Wooden Shingle Roof + Stone Chimney on Left-Rear (-X, +Y)!
    add_pitched_shingled_roof(
        bm_shing_a,
        bm_shing_b,
        bm_ridge,
        bm_oak,
        cx=cx,
        cy=cy,
        half_len_x=uhx,
        half_span_y=uhy,
        z_eave=z_eave,
        z_peak=z_peak,
        overhang_x=0.24,
        overhang_y=0.22,
        courses=9,
        shingles_per_row=11,
        shingle_thick=0.028,
        seed=202,
    )
    add_stone_chimney(
        bm_stone,
        bm_quoin,
        bm_soot,
        cx=cx - hx - 0.18,
        cy=cy + 0.24,
        z_bot=0.0,
        z_mid_step=1.65,
        z_top=3.48,
        wx=0.44,
        wy=0.52,
        rng=rng,
    )

    # 5. Arched Heavy Wooden Mill Door + Timber Loading Porch Overhang (-Y Front)!
    door_x = cx - 0.32
    door_y = cy - hy
    door_w = 0.82
    door_spring_z = 0.94
    door_r = door_w * 0.5
    # Stone step
    bm_add_chamfer_box(bm_quoin, Vector((door_x, door_y - 0.18, 0.07)), (door_w + 0.30, 0.40, 0.14), bevel=0.018)
    # Arched stone/timber door jambs + voussoir arch surround!
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_quoin, Vector((door_x + sx * (door_r + 0.07), door_y - 0.04, 0.5 * (0.12 + door_spring_z))), (0.14, 0.11, door_spring_z - 0.12), bevel=0.014)
    for vi in range(7):
        a = math.pi * (vi + 0.5) / 7.0
        vx = door_x + math.cos(a) * (door_r + 0.068)
        vz = door_spring_z + math.sin(a) * (door_r + 0.068)
        bm_add_chamfer_box(bm_quoin, Vector((vx, door_y - 0.042, vz)), (0.135, 0.115, 0.145), Matrix.Rotation(a - math.pi * 0.5, 3, "Y"), bevel=0.012)
    # Recessed arched wooden plank door inside surround
    n_dp = 5
    dpw = door_w / float(n_dp)
    for pi in range(n_dp):
        px = door_x - door_r + (pi + 0.5) * dpw
        dx_rel = abs(px - door_x)
        top_z = door_spring_z + math.sqrt(max(0.0, door_r * door_r - dx_rel * dx_rel))
        ph = top_z - 0.12
        bm_add_chamfer_box(bm_wheel, Vector((px, door_y - 0.018, 0.12 + ph * 0.5)), (dpw * 0.94, 0.045, ph), bevel=0.005)
    # Forged iron strap hinges + ring latch
    for hz in (0.36, 0.86):
        bm_add_chamfer_box(bm_iron, Vector((door_x - 0.14, door_y - 0.048, hz)), (0.54, 0.020, 0.048), bevel=0.004)
    bm_add_chamfer_box(bm_iron, Vector((door_x + 0.25, door_y - 0.052, 0.68)), (0.055, 0.024, 0.085), bevel=0.006)

    # Small rustic timber porch canopy over front door (2 front posts + crisp shingled porch roof!)
    p_y_out = door_y - 0.62
    for sx in (-1.0, 1.0):
        px = door_x + sx * 0.58
        bm_add_chamfer_box(bm_oak, Vector((px, p_y_out, 0.72)), (0.095, 0.095, 1.44), bevel=0.010)
        bm_add_chamfer_box(bm_mstone, Vector((px, p_y_out, 0.09)), (0.18, 0.18, 0.18), bevel=0.018)
        bm_add_beam_between(bm_oak, Vector((px, p_y_out, 1.18)), Vector((px, door_y, 1.42)), 0.065, 0.068)
    # Canopy front header beam + sloped wooden shingle porch roof (shingles strictly proud above sheathing!)
    bm_add_chamfer_box(bm_oak, Vector((door_x, p_y_out, 1.42)), (1.32, 0.095, 0.095), bevel=0.010)
    can_y0, can_y1 = door_y - 0.02, p_y_out - 0.12
    can_z0, can_z1 = 1.72, 1.44
    can_ang = math.atan2(can_z0 - can_z1, can_y0 - can_y1)
    can_rm = Matrix.Rotation(can_ang, 3, "X")
    can_nrm = can_rm @ Vector((0, 0, 1))
    can_mid = Vector((door_x, 0.5 * (can_y0 + can_y1), 0.5 * (can_z0 + can_z1)))
    bm_add_chamfer_box(bm_oak, can_mid - can_nrm * 0.032, (1.40, 0.80, 0.052), can_rm, bevel=0.008)
    for ci in range(6):
        tx = door_x - 0.58 + ci * 0.232
        for cr in range(3):
            fd = 0.18 + cr * 0.31
            pt = Vector((tx, can_y0 + (can_y1 - can_y0) * fd, can_z0 + (can_z1 - can_z0) * fd)) + can_nrm * (0.018 + 0.005 * (2 - cr))
            bm_add_chamfer_box(bm_shing_a if ((ci + cr) % 2 == 0) else bm_shing_b, pt, (0.215, 0.28, 0.026), can_rm, bevel=0.005)

    # 6. Warm Glowing Hearth Windows!
    # Front (-Y) upper timbered window (clearly visible above porch & millstone!) + Front right lower window raised slightly
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_wheel,
        center=Vector((cx + 0.48, cy - hy, 0.94)),
        normal=Vector((0, -1, 0)),
        width=0.40, height=0.40, has_shutters=True, shutter_open_deg=15.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_wheel,
        center=Vector((cx + 0.16, cy - uhy, 1.74)),
        normal=Vector((0, -1, 0)),
        width=0.42, height=0.40, has_shutters=True, shutter_open_deg=18.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_wheel,
        center=Vector((cx - uhx, cy - 0.12, 1.74)),
        normal=Vector((-1, 0, 0)),
        width=0.42, height=0.42, has_shutters=True, shutter_open_deg=14.0,
    )
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_wheel,
        center=Vector((cx + 0.20, cy + hy, 0.88)),
        normal=Vector((0, 1, 0)),
        width=0.42, height=0.44, has_shutters=True, shutter_open_deg=12.0,
    )

    # 7. Leaning Circular Carved Stone Millstone + Plump Burlap Grain Sacks outside (zero overlap!)
    ms_pos = Vector((cx + 0.72, cy - hy - 0.22, 0.34))
    ms_rot = rot_deg(76.0, 0.0, -14.0)  # leaning cleanly against right corner stonework below window!
    ms_r = 0.32
    ms_t = 0.12
    ms_segs = 18
    tmp_ms = bmesh.new()
    bmesh.ops.create_cone(tmp_ms, cap_ends=True, cap_tris=False, segments=ms_segs, radius1=ms_r, radius2=ms_r, depth=ms_t)
    bmesh.ops.bevel(tmp_ms, geom=list(tmp_ms.edges), offset=0.016, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
    bmesh.ops.transform(tmp_ms, matrix=Matrix.Translation(ms_pos) @ ms_rot.to_4x4(), verts=tmp_ms.verts)
    vmap = [bm_mwheel_stone.verts.new(v.co) for v in tmp_ms.verts]
    for f in tmp_ms.faces:
        bm_mwheel_stone.faces.new([vmap[v.index] for v in f.verts])
    tmp_ms.free()
    ms_nrm = ms_rot @ Vector((0, 0, 1))
    bm_add_chamfer_box(bm_soot, ms_pos + ms_nrm * (ms_t * 0.50), (0.10, 0.10, 0.024), ms_rot, bevel=0.0)
    for gi in range(8):
        ga = gi * (math.pi / 4.0)
        g_dir = ms_rot @ Vector((math.cos(ga), math.sin(ga), 0))
        g_rot = ms_rot @ Matrix.Rotation(ga, 3, "Z")
        bm_add_chamfer_box(bm_stone, ms_pos + g_dir * 0.18 + ms_nrm * (ms_t * 0.51), (0.17, 0.018, 0.016), g_rot, bevel=0.003)

    # 3 Plump Tied Burlap Grain Sacks nestled cleanly beside front-left porch & right porch post!
    sack_specs = [
        (Vector((cx - hx - 0.02, cy - hy - 0.34, 0.0)), 0.21, 0.42, 12.0, True),
        (Vector((cx - hx + 0.26, cy - hy - 0.48, 0.0)), 0.19, 0.36, -18.0, False),
        (Vector((cx + 0.12, cy - hy - 0.42, 0.0)), 0.18, 0.35, 24.0, True),
    ]
    for spos, sr, sh, srot, light_b in sack_specs:
        target_s = bm_burlap if light_b else bm_burlap_d
        # Sculpt a plump cinched burlap sack via lofted rings (bulging belly -> cinched neck -> flared top ears!)
        s_segs = 12
        prof = [
            (0.00, sr * 0.72),
            (sh * 0.20, sr * 1.05),
            (sh * 0.48, sr * 0.96),
            (sh * 0.74, sr * 0.56),
            (sh * 0.84, sr * 0.34),  # twine cinch
            (sh * 1.00, sr * 0.50),  # flared cloth mouth
        ]
        s_rings = []
        rm_s = Matrix.Rotation(math.radians(srot), 3, "Z")
        for pz, pr in prof:
            rr = []
            for k in range(s_segs):
                a = 2.0 * math.pi * k / s_segs
                # Oval slump + subtle cloth wrinkle
                wob = 1.0 + 0.08 * math.cos(a * 3.0 + pz * 8.0)
                pt = rm_s @ Vector((math.cos(a) * pr * 1.10 * wob, math.sin(a) * pr * 0.88 * wob, pz))
                rr.append(target_s.verts.new(spos + pt))
            s_rings.append(rr)
        for ri in range(len(s_rings) - 1):
            ra, rb = s_rings[ri], s_rings[ri + 1]
            for k in range(s_segs):
                nk = (k + 1) % s_segs
                target_s.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        target_s.faces.new(list(reversed(s_rings[0])))
        target_s.faces.new(s_rings[-1])
        # Twine tie collar at cinched neck
        bm_add_cyl_between(bm_oak, spos + Vector((0, 0, sh * 0.81)), spos + Vector((0, 0, sh * 0.87)), sr * 0.40, sr * 0.40, segs=10)

    # =======================================================================
    # 8. ICONIC SCULPTED WOODEN WATERWHEEL (radius ~0.95) ON RIGHT (+X) WALL!
    # =======================================================================
    wh_x = cx + hx + 0.44   # center of waterwheel along X (~+1.08)
    wh_y = cy + 0.02
    wh_z = 1.02             # bottom reaches Z ~0.07 (clears Z=0 cleanly!), top reaches Z ~1.97
    wh_r_outer = 0.94
    wh_r_inner = 0.78
    wh_half_w = 0.21        # twin rims spaced 0.42 apart along X

    # Heavy oak axle beam piercing the +X stone wall -> wheel hub -> outboard stone bearing pier!
    axle_x0 = cx + hx - 0.14
    axle_x1 = wh_x + wh_half_w + 0.30
    bm_add_cyl_between(bm_oak, Vector((axle_x0, wh_y, wh_z)), Vector((axle_x1, wh_y, wh_z)), 0.125, 0.120, segs=10)
    # Stone wall axle collar + iron bearing rings
    bm_add_cyl_between(bm_quoin, Vector((cx + hx - 0.02, wh_y, wh_z)), Vector((cx + hx + 0.12, wh_y, wh_z)), 0.22, 0.20, segs=12)
    bm_add_cyl_between(bm_iron, Vector((wh_x - wh_half_w - 0.06, wh_y, wh_z)), Vector((wh_x + wh_half_w + 0.06, wh_y, wh_z)), 0.155, 0.155, segs=12)

    # Sturdy mossy cut-stone outboard axle bearing pier (grounded cleanly at Z=0!)
    pier_x = wh_x + wh_half_w + 0.26
    bm_add_chamfer_box(bm_mstone, Vector((pier_x, wh_y, 0.48)), (0.34, 0.56, 0.96), bevel=0.028)
    bm_add_chamfer_box(bm_quoin, Vector((pier_x, wh_y, 0.96)), (0.38, 0.60, 0.12), bevel=0.018)
    # Timber pillow block cradle gripping outer end of axle
    bm_add_chamfer_box(bm_oak, Vector((pier_x, wh_y, wh_z - 0.06)), (0.24, 0.34, 0.14), bevel=0.010)
    bm_add_chamfer_box(bm_iron, Vector((pier_x, wh_y, wh_z + 0.04)), (0.26, 0.26, 0.08), bevel=0.008)

    # Twin Wooden Outer Rims (16 crisp timber segments per rim!) + iron splice brackets
    rim_segs = 16
    for sx_rim in (-1.0, 1.0):
        rx_c = wh_x + sx_rim * wh_half_w
        r_thick_x = 0.072
        # Build true closed annular ring of 16 segments in YZ plane!
        v_in_l, v_in_r, v_out_l, v_out_r = [], [], [], []
        for k in range(rim_segs):
            a = 2.0 * math.pi * k / rim_segs
            cy_a, cz_a = math.cos(a), math.sin(a)
            v_in_l.append(bm_wheel.verts.new(Vector((rx_c - r_thick_x * 0.5, wh_y + cy_a * wh_r_inner, wh_z + cz_a * wh_r_inner))))
            v_in_r.append(bm_wheel.verts.new(Vector((rx_c + r_thick_x * 0.5, wh_y + cy_a * wh_r_inner, wh_z + cz_a * wh_r_inner))))
            v_out_l.append(bm_wheel.verts.new(Vector((rx_c - r_thick_x * 0.5, wh_y + cy_a * wh_r_outer, wh_z + cz_a * wh_r_outer))))
            v_out_r.append(bm_wheel.verts.new(Vector((rx_c + r_thick_x * 0.5, wh_y + cy_a * wh_r_outer, wh_z + cz_a * wh_r_outer))))
        for k in range(rim_segs):
            nk = (k + 1) % rim_segs
            bm_wheel.faces.new((v_out_l[k], v_out_l[nk], v_out_r[nk], v_out_r[k]))  # outer tread
            bm_wheel.faces.new((v_in_r[k], v_in_r[nk], v_in_l[nk], v_in_l[k]))      # inner rim
            bm_wheel.faces.new((v_in_l[k], v_in_l[nk], v_out_l[nk], v_out_l[k]))    # -X face
            bm_wheel.faces.new((v_out_r[k], v_out_r[nk], v_in_r[nk], v_in_r[k]))    # +X face

        # Wooden hub flange collar on each rim plane
        bm_add_cyl_between(bm_oak, Vector((rx_c - 0.05, wh_y, wh_z)), Vector((rx_c + 0.05, wh_y, wh_z)), 0.24, 0.24, segs=12)

        # 8 Heavy Radial Oak Spokes per rim!
        for sp in range(8):
            ang = 2.0 * math.pi * sp / 8.0 + math.pi / 8.0
            p_hub = Vector((rx_c, wh_y + math.cos(ang) * 0.14, wh_z + math.sin(ang) * 0.14))
            p_rim = Vector((rx_c, wh_y + math.cos(ang) * (wh_r_inner + 0.05), wh_z + math.sin(ang) * (wh_r_inner + 0.05)))
            bm_add_beam_between(bm_oak, p_hub, p_rim, 0.068, 0.058, up_hint=Vector((1, 0, 0)), bevel=0.006)
            # Iron spoke splice plate on outer rim face
            p_plate = Vector((rx_c + sx_rim * (r_thick_x * 0.54), wh_y + math.cos(ang) * 0.86, wh_z + math.sin(ang) * 0.86))
            bm_add_chamfer_box(bm_iron, p_plate, (0.018, 0.085, 0.135), Matrix.Rotation(ang, 3, "X"), bevel=0.003)

    # 16 Angled Wooden Water Paddles / Buckets spanning cleanly between the twin rims!
    n_paddles = 16
    for pi in range(n_paddles):
        ang = 2.0 * math.pi * pi / n_paddles
        r_mid = 0.5 * (wh_r_inner + wh_r_outer) + 0.01
        pc = Vector((wh_x, wh_y + math.cos(ang) * r_mid, wh_z + math.sin(ang) * r_mid))
        # Pitch paddle at +26 deg relative to radial direction so buckets scoop water cleanly!
        # Radial angle in YZ is `ang`; rotate around X by `ang + 26 deg`
        p_rmat = Matrix.Rotation(ang + math.radians(26.0), 3, "X")
        bm_add_chamfer_box(bm_wheel, pc, (wh_half_w * 2.0 + 0.04, 0.21, 0.036), p_rmat, bevel=0.005)
        # Inner bucket backing plank so overshot water visibly collects
        p_back = Vector((wh_x, wh_y + math.cos(ang) * (wh_r_inner + 0.015), wh_z + math.sin(ang) * (wh_r_inner + 0.015)))
        bm_add_chamfer_box(bm_oak, p_back, (wh_half_w * 1.92, 0.030, 0.12), Matrix.Rotation(ang, 3, "X"), bevel=0.004)

    # 9. Weathered Timber Mill-Race Sluice Trough feeding the top of the wheel!
    sl_y_back = cy + hy + 0.42
    sl_y_tip = wh_y + 0.16
    sl_z_back = 2.22
    sl_z_tip = 2.08
    sl_len = sl_y_back - sl_y_tip
    sl_ang = math.atan2(sl_z_back - sl_z_tip, sl_len)
    sl_rm = Matrix.Rotation(sl_ang, 3, "X")
    sl_mid = Vector((wh_x, 0.5 * (sl_y_back + sl_y_tip), 0.5 * (sl_z_back + sl_z_tip)))

    # U-shaped wooden sluice flume: bottom plank + 2 side boards + cross-yokes
    bm_add_chamfer_box(bm_oak, sl_mid, (0.44, sl_len, 0.055), sl_rm, bevel=0.006)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_wheel, sl_mid + Vector((sx * 0.21, 0, 0.125)), (0.048, sl_len, 0.22), sl_rm, bevel=0.006)
    # Two iron-bound wooden cross-yokes clamping the flume
    for fy in (0.25, 0.72):
        yc = sl_y_tip + sl_len * fy
        zc = sl_z_tip + (sl_z_back - sl_z_tip) * fy
        bm_add_chamfer_box(bm_oak, Vector((wh_x, yc, zc - 0.055)), (0.56, 0.075, 0.075), sl_rm, bevel=0.006)
        bm_add_chamfer_box(bm_iron, Vector((wh_x, yc, zc + 0.235)), (0.50, 0.036, 0.025), sl_rm, bevel=0.003)

    # Sturdy A-frame timber trestle legs supporting the sluice cleanly to Z = 0!
    trestle_y = sl_y_back - 0.26
    trestle_z = sl_z_back - 0.06
    for sx in (-1.0, 1.0):
        bm_add_beam_between(bm_oak, Vector((wh_x + sx * 0.18, trestle_y, trestle_z)), Vector((wh_x + sx * 0.34, trestle_y, 0.02)), 0.082, 0.082)
        bm_add_chamfer_box(bm_mstone, Vector((wh_x + sx * 0.34, trestle_y, 0.08)), (0.18, 0.20, 0.16), bevel=0.02)
    # Cross-bracing on sluice trestle + angled strut to mill wall
    bm_add_beam_between(bm_oak, Vector((wh_x - 0.27, trestle_y, 0.85)), Vector((wh_x + 0.27, trestle_y, 0.85)), 0.065, 0.065)
    bm_add_beam_between(bm_oak, Vector((wh_x - 0.23, trestle_y, 1.55)), Vector((wh_x + 0.23, trestle_y, 1.55)), 0.065, 0.065)
    bm_add_beam_between(bm_oak, Vector((cx + hx, sl_y_tip + 0.28, 1.48)), Vector((wh_x + 0.14, sl_y_tip + 0.28, sl_z_tip - 0.04)), 0.075, 0.075)

    # Flowing water ribbon inside the sluice trough + cascading arc onto upper paddles + frothy splash below!
    bm_add_chamfer_box(bm_water, sl_mid + Vector((0, 0, 0.085)), (0.34, sl_len - 0.02, 0.095), sl_rm, bevel=0.014)
    # Graceful arched waterfall stream pouring out of sluice lip onto top of waterwheel!
    fall_pts = [
        Vector((wh_x, sl_y_tip + 0.02, sl_z_tip + 0.08)),
        Vector((wh_x, sl_y_tip - 0.16, sl_z_tip + 0.02)),
        Vector((wh_x, sl_y_tip - 0.36, sl_z_tip - 0.16)),
        Vector((wh_x, sl_y_tip - 0.50, sl_z_tip - 0.44)),
    ]
    loft_tube(bm_water, fall_pts, [0.13, 0.12, 0.11, 0.13], segs=8, aspect_x=1.25, aspect_y=0.45, up_hint=Vector((1, 0, 0)))
    # Frothy river tailrace pool & white foam crest underneath the waterwheel (sits cleanly at Z=0.03)
    bm_add_chamfer_box(bm_water, Vector((wh_x, wh_y, 0.035)), (0.68, 1.92, 0.065), bevel=0.022)
    for fi, (fx, fy, fr) in enumerate([
        (wh_x, wh_y - 0.45, 0.14),
        (wh_x + 0.08, wh_y - 0.72, 0.12),
        (wh_x - 0.06, wh_y - 0.12, 0.15),
        (wh_x, sl_y_tip - 0.34, 0.09),
    ]):
        fz = 0.065 if fi < 3 else (sl_z_tip - 0.14)
        bm_add_chamfer_box(bm_foam, Vector((fx, fy, fz)), (fr * 1.9, fr * 1.6, 0.075), rot_deg(0, 0, rng.uniform(0, 90)), bevel=0.028)

    parts = [
        ("Mill_MossStone", bm_mstone, mat_moss_stone, False),
        ("Mill_Stone", bm_stone, mat_stone, False),
        ("Mill_Quoins", bm_quoin, mat_quoin, False),
        ("Mill_Plaster", bm_plaster, mat_plaster, False),
        ("Mill_Oak", bm_oak, mat_oak, False),
        ("Mill_WheelWood", bm_wheel, mat_wheel_wood, False),
        ("Mill_ShingleA", bm_shing_a, mat_shingle_a, False),
        ("Mill_ShingleB", bm_shing_b, mat_shingle_b, False),
        ("Mill_Ridge", bm_ridge, mat_ridge, False),
        ("Mill_Iron", bm_iron, mat_iron, True),
        ("Mill_GlowWindows", bm_glow, mat_glow, False),
        ("Mill_CarvedMillstone", bm_mwheel_stone, mat_millstone, False),
        ("Mill_Burlap", bm_burlap, mat_burlap, True),
        ("Mill_BurlapDark", bm_burlap_d, mat_burlap_d, True),
        ("Mill_Water", bm_water, mat_water, True),
        ("Mill_Foam", bm_foam, mat_foam, True),
        ("Mill_Moss", bm_moss, mat_moss, True),
        ("Mill_Soot", bm_soot, mat_soot, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_watermill", objs, mobile_target_tris=9500)


# ===========================================================================
# 3. TERRAIN_CITY_GATE — Valfoix Walled Gatehouse (~4.2 x 2.0, H ~3.6)
# ===========================================================================

def build_terrain_city_gate():
    clear_scene()
    rng = random.Random(303)
    objs = []

    # Materials matching concept_open_world_city_1798167211852.jpg (Valfoix warm limestone!)
    mat_limestone = make_pbr_mat("Gate_Limestone", "#958b7b", roughness=0.84, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Gate_StoneDark", "#807768", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Gate_Quoin", "#a69c8b", roughness=0.80, mobile_mat_type=0)
    mat_cobble = make_pbr_mat("Gate_Cobble", "#736e65", roughness=0.88, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Gate_Oak", "#4d3826", roughness=0.80, mobile_mat_type=0)
    mat_door_wood = make_pbr_mat("Gate_DoorWood", "#5a402a", roughness=0.78, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Gate_Iron", "#2b2d33", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_flame = make_pbr_mat("Gate_TorchFlame", "#ffaa22", roughness=0.25, emission_hex="#ff9918", emission_strength=3.6, mobile_mat_type=3)
    mat_flame_core = make_pbr_mat("Gate_FlameCore", "#ffea70", roughness=0.20, emission_hex="#ffde55", emission_strength=4.2, mobile_mat_type=3)
    mat_crimson = make_pbr_mat("Gate_BannerRed", "#8e2323", roughness=0.82, mobile_mat_type=0)
    mat_ochre = make_pbr_mat("Gate_BannerGold", "#dba83b", roughness=0.76, mobile_mat_type=0)
    mat_dark_slit = make_pbr_mat("Gate_SlitDark", "#1d1b1a", roughness=0.92, mobile_mat_type=0)

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_quoin = bmesh.new()
    bm_cobble = bmesh.new()
    bm_oak = bmesh.new()
    bm_door = bmesh.new()
    bm_iron = bmesh.new()
    bm_flame = bmesh.new()
    bm_flame_core = bmesh.new()
    bm_crimson = bmesh.new()
    bm_ochre = bmesh.new()
    bm_slit = bmesh.new()

    # Dimensions: Total X = ~4.18, Total Y = ~1.92, Total Z = ~3.58
    tower_cx = 1.46
    tw_hx = 0.58   # each tower 1.16 wide
    tw_hy = 0.78   # each tower 1.56 deep
    tw_deck_z = 3.06
    tw_merlon_top = 3.58

    wall_hy = 0.58  # central curtain wall thickness 1.16
    wall_deck_z = 2.86
    wall_merlon_top = 3.30

    # Generous Open Arched Gateway (width 1.46, crown height 2.18 -> heroes ~1.7 tall march right through!)
    arch_half_w = 0.73
    arch_spring_z = 1.45  # crown = 1.45 + 0.73 = 2.18!

    # 1. Cobblestone Roadway Apron through the open gateway (low Z=0.0..0.045 so heroes walk smoothly)
    bm_add_chamfer_box(bm_cobble, Vector((0.0, 0.0, 0.022)), (1.76, 1.94, 0.044), bevel=0.012)
    # Individual flat road flagstones in the passage
    for ri in range(6):
        ry = -0.78 + ri * 0.31
        for ci in range(4):
            rx = -0.54 + ci * 0.36 + (0.08 if ri % 2 == 1 else -0.06)
            bm_add_chamfer_box(
                bm_stone_d if ((ri + ci) % 2 == 0) else bm_cobble,
                Vector((rx, ry, 0.046)),
                (0.31, 0.26, 0.018),
                rot_deg(0, 0, rng.uniform(-3, 3)),
                bevel=0.006,
            )

    # 2. Central Stone Curtain Wall pierced by the TRUE OPEN ARCHED GATEWAY!
    # Connects cleanly into left and right towers (x = -0.92 to +0.92)
    bm_add_arch_wall(
        bm_stone,
        x_min=-0.94,
        x_max=0.94,
        y_min=-wall_hy,
        y_max=wall_hy,
        z_bot=0.0,
        z_top=wall_deck_z,
        arch_cx=0.0,
        arch_half_w=arch_half_w,
        arch_spring_z=arch_spring_z,
        arch_segs=18,
    )

    # Sculpted Archway Voussoir Stones + Keystone on BOTH Front (-Y) and Back (+Y) faces!
    n_vous = 13
    for sy in (-1.0, 1.0):
        vy_pos = sy * (wall_hy + 0.024)
        # Jamb column blocks below spring line
        for sx in (-1.0, 1.0):
            for ji in range(5):
                jz = 0.16 + ji * 0.28
                bm_add_chamfer_box(
                    bm_quoin if (ji % 2 == 0) else bm_stone_d,
                    Vector((sx * (arch_half_w + 0.085), vy_pos, jz)),
                    (0.18, 0.085, 0.25),
                    bevel=0.014,
                )
        # Radiating stone voussoirs around the arch curve
        for vi in range(n_vous):
            ang = math.pi * (vi + 0.5) / float(n_vous)
            is_key = (vi == n_vous // 2)
            r_v = arch_half_w + (0.115 if is_key else 0.092)
            vx = math.cos(ang) * r_v
            vz = arch_spring_z + math.sin(ang) * r_v
            vw = 0.22 if is_key else 0.175
            vh = 0.25 if is_key else 0.185
            vd = 0.115 if is_key else 0.082
            bm_add_chamfer_box(
                bm_quoin if (is_key or vi % 2 == 0) else bm_stone_d,
                Vector((vx, vy_pos + sy * (0.016 if is_key else 0.0), vz)),
                (vw, vd, vh),
                Matrix.Rotation(ang - math.pi * 0.5, 3, "Y"),
                bevel=0.014,
            )

    # Central Curtain Wall Corbel Stringcourse & Crenellated Battlements (front -Y face)
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, -wall_hy - 0.045, wall_deck_z - 0.08)), (1.82, 0.13, 0.12), bevel=0.015)
    # Stone machicolation corbels under front curtain stringcourse
    for ci in range(7):
        mx = -0.78 + ci * 0.26
        bm_add_chamfer_box(bm_stone_d, Vector((mx, -wall_hy - 0.045, wall_deck_z - 0.20)), (0.11, 0.12, 0.14), bevel=0.012)
    # Front curtain parapet breastwork + 3 merlons with chamfered capstones
    bm_add_chamfer_box(bm_stone, Vector((0.0, -wall_hy + 0.06, wall_deck_z + 0.12)), (1.82, 0.26, 0.24), bevel=0.012)
    for mx in (-0.60, 0.0, 0.60):
        bm_add_chamfer_box(bm_stone, Vector((mx, -wall_hy + 0.06, wall_deck_z + 0.30)), (0.36, 0.26, 0.28), bevel=0.012)
        bm_add_chamfer_box(bm_quoin, Vector((mx, -wall_hy + 0.06, wall_merlon_top - 0.02)), (0.42, 0.32, 0.075), bevel=0.016)
    # Decorative recessed shield crest plaque above the archway keystone
    bm_add_chamfer_box(bm_quoin, Vector((0.0, -wall_hy - 0.032, 2.52)), (0.30, 0.075, 0.34), bevel=0.018)
    bm_add_chamfer_box(bm_crimson, Vector((0.0, -wall_hy - 0.058, 2.52)), (0.20, 0.035, 0.24), bevel=0.010)
    bm_add_chamfer_box(bm_ochre, Vector((0.0, -wall_hy - 0.074, 2.52)), (0.06, 0.016, 0.18), bevel=0.004)
    bm_add_chamfer_box(bm_ochre, Vector((0.0, -wall_hy - 0.074, 2.54)), (0.14, 0.016, 0.05), bevel=0.004)

    # 3. Twin Sturdy Medieval Flanking Towers (Left & Right) with Quoins, Arrow Slits & Battlements!
    for side in (-1.0, 1.0):
        tx = side * tower_cx
        # Battered / stepped stone plinth base (Z = 0.0..0.40)
        bm_add_chamfer_box(bm_stone_d, Vector((tx, 0.0, 0.20)), (tw_hx * 2.0 + 0.16, tw_hy * 2.0 + 0.16, 0.40), bevel=0.032)
        # Main tower masonry shaft (Z = 0.38..3.06)
        bm_add_chamfer_box(bm_stone, Vector((tx, 0.0, 0.5 * (0.38 + tw_deck_z))), (tw_hx * 2.0, tw_hy * 2.0, tw_deck_z - 0.38), bevel=0.018)
        # Mid-height limestone belt stringcourse molding
        bm_add_chamfer_box(bm_stone_d, Vector((tx, 0.0, 1.62)), (tw_hx * 2.0 + 0.08, tw_hy * 2.0 + 0.08, 0.095), bevel=0.014)
        # Alternating corner quoin stones wrapping all 4 edges of each tower!
        add_corner_quoins(bm_quoin, tx, 0.0, tw_hx, tw_hy, 0.42, tw_deck_z - 0.16, courses=9, q_len=0.26, q_short=0.14, q_thick=0.028, rng=rng)
        # Scattered subtle relief ashlar stones
        add_rustic_wall_stones(bm_quoin, Vector((tx, -tw_hy, 1.70)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.72, 0.55, 2.75, count=8, depth=0.024, rng=rng)
        add_rustic_wall_stones(bm_quoin, Vector((tx, tw_hy, 1.70)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.72, 0.55, 2.75, count=8, depth=0.024, rng=rng)
        add_rustic_wall_stones(bm_quoin, Vector((tx + side * tw_hx, 0.0, 1.70)), Vector((side, 0, 0)), Vector((0, 1, 0)), 1.05, 0.55, 2.75, count=10, depth=0.024, rng=rng)

        # Corbeled upper battlement overhang + machicolation brackets!
        bm_add_chamfer_box(bm_stone_d, Vector((tx, 0.0, tw_deck_z - 0.06)), (tw_hx * 2.0 + 0.18, tw_hy * 2.0 + 0.18, 0.14), bevel=0.018)
        # Corbel teeth around tower top
        for sy in (-1.0, 1.0):
            for ci in range(4):
                cx_c = tx - tw_hx + 0.14 + (tw_hx * 2.0 - 0.28) * (ci / 3.0)
                bm_add_chamfer_box(bm_stone_d, Vector((cx_c, sy * (tw_hy + 0.045), tw_deck_z - 0.20)), (0.11, 0.11, 0.15), bevel=0.012)
        for sx in (-1.0, 1.0):
            for ci in range(5):
                cy_c = -tw_hy + 0.14 + (tw_hy * 2.0 - 0.28) * (ci / 4.0)
                bm_add_chamfer_box(bm_stone_d, Vector((tx + sx * (tw_hx + 0.045), cy_c, tw_deck_z - 0.20)), (0.11, 0.11, 0.15), bevel=0.012)

        # Tower parapet walls + Crenellated Merlons with chamfered capstones!
        p_hx = tw_hx + 0.07
        p_hy = tw_hy + 0.07
        p_t = 0.22
        # Low parapet breastwork ring (Z = tw_deck_z .. tw_deck_z + 0.22)
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_stone, Vector((tx, sy * (p_hy - p_t * 0.5), tw_deck_z + 0.11)), (p_hx * 2.0, p_t, 0.22), bevel=0.010)
        for sx in (-1.0, 1.0):
            bm_add_chamfer_box(bm_stone, Vector((tx + sx * (p_hx - p_t * 0.5), 0.0, tw_deck_z + 0.11)), (p_t, p_hy * 2.0 - p_t * 1.8, 0.22), bevel=0.010)
        # Clean raised stone floor deck inside tower roof (zero coplanar seam!) + timber hatch on left tower
        bm_add_chamfer_box(bm_stone_d, Vector((tx, 0.0, tw_deck_z + 0.045)), (p_hx * 2.0 - p_t * 1.9, p_hy * 2.0 - p_t * 1.9, 0.065), bevel=0.008)
        if side < 0:
            bm_add_chamfer_box(bm_oak, Vector((tx, 0.16, tw_deck_z + 0.095)), (0.48, 0.44, 0.045), bevel=0.006)
            bm_add_chamfer_box(bm_iron, Vector((tx, 0.16, tw_deck_z + 0.122)), (0.36, 0.04, 0.015), bevel=0.0)

        # Corner L-merlons + center merlons around tower roof (Z = tw_deck_z + 0.22 .. tw_merlon_top)
        m_h = tw_merlon_top - (tw_deck_z + 0.22) - 0.06
        m_z = tw_deck_z + 0.22 + m_h * 0.5
        cap_z = tw_merlon_top - 0.035
        # 4 corner merlons
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                mx = tx + sx * (p_hx - 0.17)
                my = sy * (p_hy - 0.17)
                bm_add_chamfer_box(bm_stone, Vector((mx, my, m_z)), (0.34, 0.34, m_h), bevel=0.012)
                bm_add_chamfer_box(bm_quoin, Vector((mx, my, cap_z)), (0.40, 0.40, 0.075), bevel=0.016)
        # Mid-wall merlons on Front/Back and Left/Right
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_stone, Vector((tx, sy * (p_hy - p_t * 0.5), m_z)), (0.34, p_t, m_h), bevel=0.012)
            bm_add_chamfer_box(bm_quoin, Vector((tx, sy * (p_hy - p_t * 0.5), cap_z)), (0.40, p_t + 0.06, 0.075), bevel=0.016)
        for sx in (-1.0, 1.0):
            for my in (-0.30, 0.30):
                bm_add_chamfer_box(bm_stone, Vector((tx + sx * (p_hx - p_t * 0.5), my, m_z)), (p_t, 0.32, m_h), bevel=0.012)
                bm_add_chamfer_box(bm_quoin, Vector((tx + sx * (p_hx - p_t * 0.5), my, cap_z)), (p_t + 0.06, 0.38, 0.075), bevel=0.016)

        # Recessed Arrow-Slit Embrasures (cross-loops) on outer sides, front lower, and back!
        slit_specs = [
            (Vector((tx, -tw_hy, 1.04)), Vector((0, -1, 0))),
            (Vector((tx + side * tw_hx, 0.0, 1.10)), Vector((side, 0, 0))),
            (Vector((tx + side * tw_hx, 0.0, 2.24)), Vector((side, 0, 0))),
            (Vector((tx, tw_hy, 1.12)), Vector((0, 1, 0))),
            (Vector((tx, tw_hy, 2.26)), Vector((0, 1, 0))),
        ]
        for spt, snrm in slit_specs:
            up = Vector((0, 0, 1))
            rt = up.cross(snrm).normalized()
            srm = Matrix(((rt.x, snrm.x, up.x), (rt.y, snrm.y, up.y), (rt.z, snrm.z, up.z)))
            # Stone embrasure surround (+0.022 proud)
            bm_add_chamfer_box(bm_quoin, spt + snrm * 0.018, (0.20, 0.055, 0.54), srm, bevel=0.010)
            # Deep dark vertical & horizontal arrow cross-slit (+0.044 proud of stone backing)
            bm_add_chamfer_box(bm_slit, spt + snrm * 0.044, (0.055, 0.018, 0.44), srm, bevel=0.0)
            bm_add_chamfer_box(bm_slit, spt + snrm * 0.044 + up * 0.05, (0.145, 0.018, 0.045), srm, bevel=0.0)

        # Small arched guardroom wooden door on back (+Y) tower base!
        if side < 0:
            gd_y = tw_hy
            bm_add_chamfer_box(bm_quoin, Vector((tx, gd_y + 0.025, 0.72)), (0.64, 0.08, 1.06), bevel=0.014)
            bm_add_chamfer_box(bm_door, Vector((tx, gd_y + 0.055, 0.70)), (0.48, 0.036, 0.94), bevel=0.005)
            bm_add_chamfer_box(bm_iron, Vector((tx - 0.06, gd_y + 0.075, 0.48)), (0.32, 0.016, 0.035), bevel=0.0)
            bm_add_chamfer_box(bm_iron, Vector((tx - 0.06, gd_y + 0.075, 0.92)), (0.32, 0.016, 0.035), bevel=0.0)

    # 4. Raised Forged Iron Portcullis Grate tucked cleanly in the upper arch!
    # Spikes hang down to Z = 1.84 (tall enough for ~1.7 hero minis to march cleanly underneath!)
    port_y = -0.34
    port_z_bot = 1.86
    port_z_top = 2.24
    # 7 vertical iron bars clipped cleanly to arch contour + forged downward spikes
    for pi in range(7):
        px = -0.60 + pi * 0.20
        top_arch_z = arch_spring_z + math.sqrt(max(0.01, arch_half_w * arch_half_w - px * px))
        bar_top = min(port_z_top, top_arch_z + 0.04)
        bar_bot = min(port_z_bot, bar_top - 0.14)
        bm_add_chamfer_box(bm_iron, Vector((px, port_y, 0.5 * (bar_bot + bar_top))), (0.038, 0.038, bar_top - bar_bot), bevel=0.005)
        # Pointed portcullis spike below bottom rail
        bm_add_cyl_between(bm_iron, Vector((px, port_y, bar_bot)), Vector((px, port_y, bar_bot - 0.11)), 0.026, 0.004, segs=4)
    # 2 horizontal forged iron crossbars spanning arch width
    for hz in (1.90, 2.08):
        if hz > arch_spring_z:
            hw = math.sqrt(max(0.02, arch_half_w * arch_half_w - (hz - arch_spring_z) ** 2))
            bm_add_chamfer_box(bm_iron, Vector((0.0, port_y, hz)), (hw * 2.0 + 0.04, 0.046, 0.042), bevel=0.005)

    # 5. Heavy Open Wooden Gate Doors bound with Iron Bands pinned back inside the arch!
    # Swung wide open (~85 deg inward) flush against the left/right inner passage walls so the arch is wide open!
    door_h = 1.72
    door_w = 0.68
    for sx in (-1.0, 1.0):
        # Hinged at x = sx * (arch_half_w - 0.05), y = +0.02, swinging back toward +Y
        hinge = Vector((sx * (arch_half_w - 0.06), 0.04, 0.04))
        ang = math.radians(-sx * 84.0)  # swings inward toward +Y, slightly splayed outward at back
        drm = Matrix.Rotation(ang, 3, "Z")
        # Local door extends along -sx * X (toward center when closed)
        d_dir = drm @ Vector((-sx, 0, 0))
        d_nrm = drm @ Vector((0, -1, 0))
        # Center of door leaf
        d_mid = hinge + d_dir * (door_w * 0.50) + Vector((0, 0, door_h * 0.50))
        # 4 heavy vertical oak planks per leaf
        for pli in range(4):
            u_off = -door_w * 0.375 + pli * (door_w * 0.25)
            p_pos = d_mid + d_dir * u_off
            bm_add_chamfer_box(bm_door, p_pos, (door_w * 0.235, 0.068, door_h), drm, bevel=0.006)
        # 3 heavy forged iron horizontal hinge straps & bolt heads on both faces of each gate door!
        for hz_f in (0.20, 0.52, 0.82):
            for n_sign in (-1.0, 1.0):
                bm_add_chamfer_box(
                    bm_iron,
                    d_mid + Vector((0, 0, (hz_f - 0.5) * door_h)) + d_nrm * (n_sign * 0.040),
                    (door_w * 0.94, 0.018, 0.062),
                    drm,
                    bevel=0.004,
                )
        # Heavy iron hinge pins anchored into stone jamb
        for hz_f in (0.20, 0.82):
            bm_add_cyl_between(bm_iron, hinge + Vector((0, 0, hz_f * door_h - 0.06)), hinge + Vector((0, 0, hz_f * door_h + 0.06)), 0.032, segs=8)

    # 6. Wooden Parapet Walkway behind the Central Curtain Wall Battlements (+Y back side)!
    # Raised cleanly to walk_z = 2.74 so it clears the back arch keystone generously & meets curtain deck!
    walk_z = 2.74
    walk_y = wall_hy + 0.26
    # Clean unified top flagstone deck slab across central curtain wall (hides spandrel/pier seam!)
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, 0.08, wall_deck_z + 0.025)), (1.84, wall_hy * 1.75, 0.055), bevel=0.008)
    # Heavy stone corbels supporting timber walkway from back curtain wall
    for cx_b in (-0.66, -0.22, 0.22, 0.66):
        bm_add_chamfer_box(bm_stone_d, Vector((cx_b, wall_hy + 0.14, walk_z - 0.13)), (0.14, 0.34, 0.18), bevel=0.014)
        bm_add_beam_between(bm_oak, Vector((cx_b, wall_hy, walk_z - 0.34)), Vector((cx_b, walk_y + 0.16, walk_z - 0.04)), 0.072, 0.072)
    # Planked oak walkway deck (5 longitudinal planks)
    for pi in range(5):
        py = wall_hy - 0.02 + pi * 0.115
        bm_add_chamfer_box(bm_oak, Vector((0.0, py, walk_z)), (1.84, 0.102, 0.055), bevel=0.006)
    # Rear wooden safety railing posts & top handrail along the walkway!
    rail_y = walk_y + 0.19
    for rx in (-0.80, -0.27, 0.27, 0.80):
        bm_add_chamfer_box(bm_oak, Vector((rx, rail_y, walk_z + 0.28)), (0.068, 0.068, 0.56), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((0.0, rail_y, walk_z + 0.54)), (1.84, 0.078, 0.068), bevel=0.008)
    bm_add_chamfer_box(bm_oak, Vector((0.0, rail_y, walk_z + 0.28)), (1.84, 0.055, 0.050), bevel=0.006)
    # Arched timber parapet doorway openings into both towers from walkway
    for sx in (-1.0, 1.0):
        dx = sx * (tower_cx - tw_hx)
        bm_add_chamfer_box(bm_door, Vector((dx - sx * 0.02, 0.08, wall_deck_z + 0.16)), (0.06, 0.44, 0.72), bevel=0.006)

    # 7. Iron Wall Torches with Warm Glowing Flames (#ff9922, mobile_mat_type=3) flanking the Gate!
    torch_specs = [
        (Vector((-0.94, -tw_hy - 0.01, 1.66)), Vector((0, -1, 0))),
        (Vector((0.94, -tw_hy - 0.01, 1.66)), Vector((0, -1, 0))),
        (Vector((-0.94, tw_hy + 0.01, 1.66)), Vector((0, 1, 0))),
        (Vector((0.94, tw_hy + 0.01, 1.66)), Vector((0, 1, 0))),
    ]
    for tpt, tnrm in torch_specs:
        # Forged wall mounting plate
        bm_add_chamfer_box(bm_iron, tpt + tnrm * 0.02, (0.09, 0.036, 0.22), bevel=0.006)
        # Angled iron torch shaft + fire basket rings
        p_base = tpt + tnrm * 0.04 - Vector((0, 0, 0.08))
        p_head = tpt + tnrm * 0.22 + Vector((0, 0, 0.20))
        bm_add_cyl_between(bm_iron, p_base, p_head, 0.018, 0.024, segs=8)
        # Iron fire cup / cage
        bm_add_cyl_between(bm_iron, p_head - Vector((0, 0, 0.04)), p_head + Vector((0, 0, 0.07)), 0.038, 0.075, segs=8)
        # Sculpted layered glowing teardrop flame tongues!
        f_base = p_head + Vector((0, 0, 0.05))
        flame_pts = [
            f_base,
            f_base + Vector((0, 0, 0.07)),
            f_base + Vector((0.015, 0, 0.16)),
            f_base + Vector((-0.01, 0, 0.25)),
        ]
        loft_tube(bm_flame, flame_pts, [0.048, 0.068, 0.040, 0.006], segs=8)
        core_pts = [
            f_base + Vector((0, 0, 0.01)),
            f_base + Vector((0, 0, 0.08)),
            f_base + Vector((0, 0, 0.15)),
        ]
        loft_tube(bm_flame_core, core_pts, [0.026, 0.036, 0.005], segs=7)

    # 8. Two Weathered Crimson-and-Ochre Heraldic Banners hanging gracefully from BOTH Towers!
    for side in (-1.0, 1.0):
        bx = side * tower_cx
        by = -tw_hy - 0.105  # clearly proud of tower front stone wall (ZERO clipping/Z-fighting!)
        z_bar = 2.66
        b_len = 1.12
        b_half_w = 0.25

        # Forged horizontal iron banner crossbar + wall brackets + spear finials + hanging loops
        bm_add_cyl_between(bm_iron, Vector((bx - b_half_w - 0.12, by, z_bar)), Vector((bx + b_half_w + 0.12, by, z_bar)), 0.018, 0.018, segs=8)
        for sx_b in (-1.0, 1.0):
            bm_add_cyl_between(bm_iron, Vector((bx + sx_b * (b_half_w + 0.04), -tw_hy, z_bar)), Vector((bx + sx_b * (b_half_w + 0.04), by, z_bar)), 0.016, 0.016, segs=6)
            bm_add_cyl_between(bm_iron, Vector((bx + sx_b * (b_half_w + 0.12), by, z_bar)), Vector((bx + sx_b * (b_half_w + 0.20), by, z_bar)), 0.028, 0.004, segs=6)
        for rx_loop in (-0.18, -0.06, 0.06, 0.18):
            bm_add_chamfer_box(bm_iron, Vector((bx + rx_loop, by, z_bar)), (0.024, 0.046, 0.052), bevel=0.004)
        # Ochre-gold top hem trim band
        bm_add_chamfer_box(bm_ochre, Vector((bx, by - 0.018, z_bar - 0.035)), (b_half_w * 1.96, 0.014, 0.042), bevel=0.0)

        # Sculpted wind-rippled crimson swallowtail banner sheet (true thickened double-sided cloth!)
        rows, cols = 10, 7
        thick = 0.020
        front_g = []
        back_g = []
        for r in range(rows):
            tv = r / float(rows - 1)
            row_f, row_b = [], []
            for c in range(cols):
                tu = (c / float(cols - 1)) * 2.0 - 1.0  # -1..+1
                # Swallowtail V-notch at bottom edge
                notch = 0.18 * (1.0 - abs(tu)) * (tv ** 2.6)
                vx = bx + tu * b_half_w * (1.0 - 0.06 * tv)
                # Gentle natural breeze billow strictly outward away from wall (-Y)!
                billow = -0.045 * math.sin(tv * math.pi * 1.35 + side * 0.5) * (tv ** 0.7) - 0.018 * math.cos(tu * math.pi) * tv
                vy = by + billow
                vz = z_bar - tv * (b_len - notch)
                row_f.append(bm_crimson.verts.new(Vector((vx, vy - thick * 0.5, vz))))
                row_b.append(bm_crimson.verts.new(Vector((vx, vy + thick * 0.5, vz))))
            front_g.append(row_f)
            back_g.append(row_b)

        for r in range(rows - 1):
            for c in range(cols - 1):
                bm_crimson.faces.new((front_g[r][c], front_g[r][c + 1], front_g[r + 1][c + 1], front_g[r + 1][c]))
                bm_crimson.faces.new((back_g[r][c + 1], back_g[r][c], back_g[r + 1][c], back_g[r + 1][c + 1]))
        # Stitch outer cloth borders
        for r in range(rows - 1):
            bm_crimson.faces.new((front_g[r][0], front_g[r + 1][0], back_g[r + 1][0], back_g[r][0]))
            bm_crimson.faces.new((back_g[r][-1], back_g[r + 1][-1], front_g[r + 1][-1], front_g[r][-1]))
        for c in range(cols - 1):
            bm_crimson.faces.new((front_g[0][c + 1], front_g[0][c], back_g[0][c], back_g[0][c + 1]))
            bm_crimson.faces.new((front_g[-1][c], front_g[-1][c + 1], back_g[-1][c + 1], back_g[-1][c]))

        # Ochre-gold heraldic border strips + central cross/chevron emblem proud of banner front!
        for r in range(rows - 1):
            tv0 = r / float(rows - 1)
            tv1 = (r + 1) / float(rows - 1)
            tvm = 0.5 * (tv0 + tv1)
            billow_m = -0.045 * math.sin(tvm * math.pi * 1.35 + side * 0.5) * (tvm ** 0.7)
            ym = by + billow_m - thick * 0.5 - 0.014
            # Left & right vertical gold trim bands
            for sx_t in (-0.82, 0.82):
                zm = z_bar - tvm * (b_len - 0.04)
                bm_add_chamfer_box(bm_ochre, Vector((bx + sx_t * b_half_w, ym, zm)), (0.042, 0.014, b_len / float(rows - 1) + 0.01), bevel=0.0)
        # Central heraldic Valfoix golden tower/cross sigil on banner chest
        tvm_c = 0.42
        ym_c = by - 0.045 * math.sin(tvm_c * math.pi * 1.35 + side * 0.5) * (tvm_c ** 0.7) - thick * 0.5 - 0.022
        zc_sig = z_bar - b_len * tvm_c
        bm_add_chamfer_box(bm_ochre, Vector((bx, ym_c, zc_sig)), (0.068, 0.016, 0.34), bevel=0.004)
        bm_add_chamfer_box(bm_ochre, Vector((bx, ym_c, zc_sig + 0.04)), (0.22, 0.016, 0.062), bevel=0.004)
        bm_add_chamfer_box(bm_ochre, Vector((bx, ym_c, zc_sig - 0.14)), (0.14, 0.016, 0.048), bevel=0.004)

    parts = [
        ("Gate_Limestone", bm_stone, mat_limestone, False),
        ("Gate_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Gate_Quoins", bm_quoin, mat_quoin, False),
        ("Gate_Cobble", bm_cobble, mat_cobble, False),
        ("Gate_Oak", bm_oak, mat_oak, False),
        ("Gate_DoorWood", bm_door, mat_door_wood, False),
        ("Gate_Iron", bm_iron, mat_iron, True),
        ("Gate_Flame", bm_flame, mat_flame, True),
        ("Gate_FlameCore", bm_flame_core, mat_flame_core, True),
        ("Gate_BannerCrimson", bm_crimson, mat_crimson, True),
        ("Gate_BannerOchre", bm_ochre, mat_ochre, False),
        ("Gate_Slits", bm_slit, mat_dark_slit, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_city_gate", objs, mobile_target_tris=9500)


if __name__ == "__main__":
    targets = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["cottage", "watermill", "city_gate"]
    if "cottage" in targets:
        build_terrain_cottage()
    if "watermill" in targets:
        build_terrain_watermill()
    if "city_gate" in targets:
        build_terrain_city_gate()
    print("[TERRAIN BUILDINGS] All requested medieval buildings built & verified!")
