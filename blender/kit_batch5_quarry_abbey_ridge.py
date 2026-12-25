"""
MONTAILLOU: THE SEVEN HEARTHS — Kit Batch 5: Quarry, Sunken Abbey & Watchtower Ridge Centerpieces (Blender 5.2.1)

Builds, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for:
  1. kit_quarry_winch_crane     — Roman wooden quarry jib crane, hoist winch, lashed limestone block, timbers & kegs (3.2u x 2.6u, H 3.8u)
  2. kit_mine_scaffolding_chute — Multi-level timber mining scaffolding tower, ladder, silver-ore chute & iron gibbet cage (4.4u x 3.0u, H 4.2u)
  3. kit_abbey_cloister_arcade  — Playable L-shaped Gothic pointed-arch cloister arcade, ivy & 4-bed sunken herb garden (8.2u x 7.0u, H 4.2u)
  4. kit_abbey_rose_window_wall — Soaring ruined Gothic Rose-Window gable altar wall on 3-tier stepped sanctuary dais (6.8u x 3.8u, H 5.8u)
  5. kit_iron_cemetery_fence    — Mossy ashlar stone curb wall, twin stone end-piers w/ glowing grave lanterns & iron spears (4.2u x 0.65u, H 1.75u)
  6. kit_ridge_parapet_wall     — Crenellated alpine stone battlement wall, iron fire-brazier & tattered Coven war banner (4.2u x 1.05u, H ~2.0u)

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
    add_wooden_barrel,
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ===========================================================================
# Shared Sculpting & Gothic Architectural Helpers (Zero Z-Fighting, Watertight)
# ===========================================================================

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


def bm_add_sphere(bm, center, radius, segs=10, rings=6, scale=(1.0, 1.0, 1.0), rot_mat3=None):
    """Add an ellipsoidal sphere directly into an existing BMesh."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(tmp, vec=Vector(scale), verts=tmp.verts)
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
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
    rb, rt = [], []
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


def bm_add_annulus_ring(bm, center, normal, u_axis, r_in, r_out, thickness, segs=24):
    """Watertight hollow circular ring oriented in plane spanned by (u_axis, v_axis) around center."""
    c = Vector(center)
    n = Vector(normal).normalized()
    u = Vector(u_axis).normalized()
    v = n.cross(u).normalized()
    ht = thickness * 0.5

    fo, bo, fi, bi = [], [], [], []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        rad_dir = u * math.cos(a) + v * math.sin(a)
        fo.append(bm.verts.new(c + rad_dir * r_out + n * ht))
        bo.append(bm.verts.new(c + rad_dir * r_out - n * ht))
        fi.append(bm.verts.new(c + rad_dir * r_in + n * ht))
        bi.append(bm.verts.new(c + rad_dir * r_in - n * ht))

    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((fo[k], fo[nk], bo[nk], bo[k]))   # outer rim
        bm.faces.new((bi[k], bi[nk], fi[nk], fi[k]))   # inner rim
        bm.faces.new((fi[k], fi[nk], fo[nk], fo[k]))   # front face
        bm.faces.new((bo[k], bo[nk], bi[nk], bi[k]))   # back face


def pointed_arch_curve_pts(hw, rise, segs_per_side=6):
    """
    Compute exact two-centered Gothic pointed-arch curve points (u, dz) from right (+hw, 0)
    over pointed apex (0, rise) to left (-hw, 0).
    """
    r_arc = (hw * hw + rise * rise) / (2.0 * hw)
    u_center = hw - r_arc
    ang_max = math.atan2(rise, r_arc - hw)

    pts = []
    # Right arc: angle 0 -> ang_max (from (+hw, 0) to (0, rise))
    for i in range(segs_per_side + 1):
        t = i / float(segs_per_side)
        ang = ang_max * t
        u = u_center + r_arc * math.cos(ang)
        dz = r_arc * math.sin(ang)
        pts.append((u, dz))
    # Left arc: mirror excluding duplicate apex
    for i in range(segs_per_side - 1, -1, -1):
        u_r, dz_r = pts[i]
        pts.append((-u_r, dz_r))
    return pts


def bm_add_pointed_arch_spandrel(
    bm_wall,
    bm_trim,
    center_xy,
    u_dir,
    thickness,
    z_spring,
    z_top_fn,
    arch_hw,
    arch_rise,
    segs_per_side=6,
    trim_proud=0.036,
    trim_width=0.11,
):
    """
    Build a watertight Gothic pointed-arch spandrel spanning u in [-arch_hw, +arch_hw]
    from the pointed arch curve up to z_top_fn(u), plus optional proud chamfered Gothic archivolt trim.
    """
    c = Vector((center_xy[0], center_xy[1], 0.0))
    u = Vector((u_dir[0], u_dir[1], 0.0)).normalized()
    n = Vector((-u.y, u.x, 0.0)).normalized()
    ht = thickness * 0.5

    pts = pointed_arch_curve_pts(arch_hw, arch_rise, segs_per_side=segs_per_side)
    f_in, f_out, b_in, b_out = [], [], [], []
    for pu, pdz in pts:
        z_a = z_spring + pdz
        z_t = max(z_a + 0.06, z_top_fn(pu))
        base = c + u * pu
        f_in.append(bm_wall.verts.new(base - n * ht + Vector((0, 0, z_a))))
        f_out.append(bm_wall.verts.new(base - n * ht + Vector((0, 0, z_t))))
        b_in.append(bm_wall.verts.new(base + n * ht + Vector((0, 0, z_a))))
        b_out.append(bm_wall.verts.new(base + n * ht + Vector((0, 0, z_t))))

    m = len(pts) - 1
    for i in range(m):
        bm_wall.faces.new((f_in[i], f_out[i], f_out[i + 1], f_in[i + 1]))
        bm_wall.faces.new((b_in[i + 1], b_out[i + 1], b_out[i], b_in[i]))
        bm_wall.faces.new((f_in[i], f_in[i + 1], b_in[i + 1], b_in[i]))
        bm_wall.faces.new((f_out[i + 1], f_out[i], b_out[i], b_out[i + 1]))

    # Side caps connecting flush to piers
    bm_wall.faces.new((f_in[0], b_in[0], b_out[0], f_out[0]))
    bm_wall.faces.new((f_out[-1], b_out[-1], b_in[-1], f_in[-1]))

    # Proud sculpted Gothic archivolt moulding wrapping the pointed arch opening
    if bm_trim is not None:
        arch_depth = thickness + trim_proud * 2.0
        for i in range(m):
            u0, dz0 = pts[i]
            u1, dz1 = pts[i + 1]
            p0 = c + u * u0 + Vector((0, 0, z_spring + dz0))
            p1 = c + u * u1 + Vector((0, 0, z_spring + dz1))
            seg_dir = (p1 - p0).normalized()
            # Outward radial direction in the (u, z) plane (perpendicular to seg_dir, pointing away from arch interior)
            out_dir = seg_dir.cross(n).normalized()
            if out_dir.z < 0.0 and abs(u0 + u1) < 0.05:
                out_dir = -out_dir
            # Ensure outward points away from (0, z_spring)
            mid_rel = u * (0.5 * (u0 + u1)) + Vector((0, 0, 0.5 * (dz0 + dz1)))
            if out_dir.dot(mid_rel) < 0.0:
                out_dir = -out_dir
            mid = (p0 + p1) * 0.5 + out_dir * (trim_width * 0.42)
            seg_len = (p1 - p0).length + 0.025
            rot3 = Matrix((
                (seg_dir.x, n.x, out_dir.x),
                (seg_dir.y, n.y, out_dir.y),
                (seg_dir.z, n.z, out_dir.z),
            ))
            bm_add_chamfer_box(bm_trim, mid, (seg_len, arch_depth, trim_width), rot3, bevel=0.012, segs=1)


def bm_add_ivy_drape(bm_vine, bm_leaf_a, bm_leaf_b, pts, rng, leaf_scale=1.0, vine_r=0.024, spacing=0.22):
    """Sculpt a woody creeping ivy vine with overlapping dense foliage leaf clumps along a 3D polyline."""
    if len(pts) < 2:
        return
    rads = [vine_r * (1.05 - 0.35 * (i / float(max(1, len(pts) - 1)))) for i in range(len(pts))]
    loft_tube(bm_vine, pts, rads, segs=5, cap_start=True, cap_end=True)

    for i in range(len(pts) - 1):
        pa, pb = pts[i], pts[i + 1]
        seg_len = (pb - pa).length
        n_clumps = max(2, int(seg_len / (spacing * leaf_scale)))
        for k in range(n_clumps):
            t = (k + rng.uniform(0.15, 0.85)) / float(n_clumps)
            base = pa.lerp(pb, t)
            for _ in range(2):
                off = Vector((
                    rng.uniform(-0.09, 0.09) * leaf_scale,
                    rng.uniform(-0.09, 0.09) * leaf_scale,
                    rng.uniform(-0.06, 0.06) * leaf_scale,
                ))
                rad = rng.uniform(0.065, 0.115) * leaf_scale
                rot3 = rot_deg(rng.uniform(-35, 35), rng.uniform(-35, 35), rng.uniform(0, 180))
                bm_l = bm_leaf_a if rng.random() < 0.55 else bm_leaf_b
                bm_add_sphere(bm_l, base + off, rad, segs=5, rings=4, scale=(1.30, 0.95, 0.45), rot_mat3=rot3)


def bm_add_chain_between(bm_iron, p0, p1, link_len=0.092, link_w=0.048, wire_r=0.012):
    """Build interlocking alternating 90-degree forged-iron chain links between p0 and p1."""
    p0, p1 = Vector(p0), Vector(p1)
    vec = p1 - p0
    dist = vec.length
    if dist < 0.04:
        return
    axis = vec.normalized()
    ref = Vector((1, 0, 0)) if abs(axis.x) < 0.85 else Vector((0, 1, 0))
    u = axis.cross(ref).normalized()
    v = axis.cross(u).normalized()

    pitch = link_len * 0.68
    n_links = max(2, int(round(dist / pitch)))
    for i in range(n_links):
        c = p0 + axis * ((i + 0.5) * (dist / float(n_links)))
        side_dir = u if (i % 2 == 0) else v
        hl = link_len * 0.44
        hw = link_w * 0.46
        # Oval link made of 4 crisp forged bar segments
        a_top = c - axis * hl
        a_bot = c + axis * hl
        bm_add_cyl_between(bm_iron, a_top - side_dir * hw, a_bot - side_dir * hw, wire_r, wire_r, segs=6)
        bm_add_cyl_between(bm_iron, a_top + side_dir * hw, a_bot + side_dir * hw, wire_r, wire_r, segs=6)
        bm_add_cyl_between(bm_iron, a_top - side_dir * hw, a_top + side_dir * hw, wire_r, wire_r, segs=6)
        bm_add_cyl_between(bm_iron, a_bot - side_dir * hw, a_bot + side_dir * hw, wire_r, wire_r, segs=6)


def bm_add_flagstone_pad(bm_stone_a, bm_stone_b, bm_dirt, x_min, x_max, y_min, y_max, z_bot, z_top, nx, ny, rng, inset=0.025):
    """Build a solid earthen/stone plinth base topped by individual staggered bevelled flagstones."""
    cx = 0.5 * (x_min + x_max)
    cy = 0.5 * (y_min + y_max)
    w = x_max - x_min
    d = y_max - y_min
    h = z_top - z_bot
    bm_add_chamfer_box(bm_dirt, Vector((cx, cy, z_bot + h * 0.44)), (w, d, h * 0.88), bevel=0.024)

    dx = w / float(nx)
    dy = d / float(ny)
    for iy in range(ny):
        row_shift = (0.28 * dx) if (iy % 2 == 1) else 0.0
        for ix in range(nx):
            sx = x_min + (ix + 0.5) * dx + row_shift
            if sx > x_max - dx * 0.25:
                sx -= w
            sy = y_min + (iy + 0.5) * dy
            # Keep strictly inside footprint
            sw = min(dx - inset * 2.0, 2.0 * min(sx - x_min, x_max - sx) - inset)
            sd = dy - inset * 2.0
            if sw < 0.14 or sd < 0.14:
                continue
            sh = rng.uniform(0.055, 0.082)
            bm_s = bm_stone_a if ((ix + iy + rng.randint(0, 1)) % 2 == 0) else bm_stone_b
            bm_add_chamfer_box(
                bm_s,
                Vector((sx, sy, z_top - sh * 0.35 + rng.uniform(-0.008, 0.010))),
                (sw, sd, sh),
                rot_deg(rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), rng.uniform(-1.5, 1.5)),
                bevel=0.014,
                segs=1,
            )


def bm_add_boulder_rock(bm, center, rx, ry, rz, rng):
    """Add an angular chiseled/quarried rock chunk (low-poly faceted ellipsoid)."""
    rot3 = rot_deg(rng.uniform(-25, 25), rng.uniform(-25, 25), rng.uniform(0, 180))
    bm_add_sphere(bm, center, 1.0, segs=7, rings=5, scale=(rx, ry, rz), rot_mat3=rot3)


# ===========================================================================
# 1. kit_quarry_winch_crane — Roman Wooden Quarry Jib Crane & Hoist Winch
#    Dimensions: 3.2u x 2.6u, H = 3.8u (ref: concept_v2_08a)
# ===========================================================================

def build_kit_quarry_winch_crane():
    clear_scene()
    rng = random.Random(501)

    mats = {
        "dirt": make_pbr_mat("QCr_Dirt", "#8c775c", roughness=0.90, mobile_mat_type=0),
        "stone": make_pbr_mat("QCr_Stone", "#b9a687", roughness=0.86, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("QCr_StoneDk", "#968366", roughness=0.88, mobile_mat_type=0),
        "block": make_pbr_mat("QCr_CutBlock", "#cfc0a2", roughness=0.83, mobile_mat_type=0),
        "oak": make_pbr_mat("QCr_Oak", "#6b4b2f", roughness=0.82, mobile_mat_type=0),
        "oak_dk": make_pbr_mat("QCr_OakDk", "#4d3420", roughness=0.84, mobile_mat_type=0),
        "keg": make_pbr_mat("QCr_Keg", "#785132", roughness=0.80, mobile_mat_type=0),
        "rope": make_pbr_mat("QCr_Rope", "#bfa36f", roughness=0.88, mobile_mat_type=0),
        "iron": make_pbr_mat("QCr_Iron", "#2b2e33", metallic=0.78, roughness=0.42, mobile_mat_type=1),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Grounded quarry flagstone & compacted limestone earth pad (3.2u x 2.6u, Z=0.0..0.14)
    z_gnd = 0.14
    bm_add_flagstone_pad(bms["stone"], bms["stone_dk"], bms["dirt"], -1.56, 1.56, -1.26, 1.26, 0.0, z_gnd, nx=5, ny=4, rng=rng)

    # 2. Heavy Roman timber cross-sill base anchored on stone footing blocks
    mast_x, mast_y = -0.36, 0.08
    # Main longitudinal & transverse base sills
    bm_add_chamfer_box(bms["oak_dk"], Vector((mast_x + 0.06, mast_y, z_gnd + 0.085)), (1.56, 0.22, 0.17), bevel=0.015)
    bm_add_chamfer_box(bms["oak_dk"], Vector((mast_x, mast_y, z_gnd + 0.085)), (0.24, 1.44, 0.17), bevel=0.015)
    # Four corner stone ballast blocks holding down the crane sill tips
    for sx, sy in [(-1.08, mast_y), (0.36, mast_y), (mast_x, mast_y - 0.66), (mast_x, mast_y + 0.66)]:
        bm_add_chamfer_box(bms["stone_dk"], Vector((sx, sy, z_gnd + 0.095)), (0.28, 0.26, 0.19), bevel=0.018)
    # Iron corner anchor straps & bolts at sill cross junction
    bm_add_chamfer_box(bms["iron"], Vector((mast_x, mast_y, z_gnd + 0.175)), (0.38, 0.38, 0.025), bevel=0.005)
    for bx in (-0.13, 0.13):
        for by in (-0.13, 0.13):
            bm_add_cyl_between(bms["iron"], Vector((mast_x + bx, mast_y + by, z_gnd + 0.17)), Vector((mast_x + bx, mast_y + by, z_gnd + 0.21)), 0.022, 0.022, segs=6)

    # 3. Heavy braced oak A-frame mast uprights & knee braces
    # Twin sturdy vertical cheek posts flanking the jib boom & windlass drum
    p_left_bot = Vector((mast_x, mast_y + 0.26, z_gnd + 0.14))
    p_left_top = Vector((mast_x, mast_y + 0.22, 2.72))
    p_right_bot = Vector((mast_x, mast_y - 0.26, z_gnd + 0.14))
    p_right_top = Vector((mast_x, mast_y - 0.22, 2.72))
    bm_add_beam_between(bms["oak"], p_left_bot, p_left_top, 0.17, 0.17, bevel=0.012)
    bm_add_beam_between(bms["oak"], p_right_bot, p_right_top, 0.17, 0.17, bevel=0.012)

    # Top oak cap header & mid cross-tie beams between cheek posts
    bm_add_chamfer_box(bms["oak_dk"], Vector((mast_x, mast_y, 2.72)), (0.26, 0.72, 0.18), bevel=0.014)
    bm_add_chamfer_box(bms["oak_dk"], Vector((mast_x, mast_y, 1.56)), (0.20, 0.62, 0.14), bevel=0.012)

    # Heavy angled A-frame back struts & lateral stabilizers
    bm_add_beam_between(bms["oak"], Vector((mast_x - 0.66, mast_y + 0.18, z_gnd + 0.14)), Vector((mast_x - 0.02, mast_y + 0.20, 2.48)), 0.14, 0.14, bevel=0.010)
    bm_add_beam_between(bms["oak"], Vector((mast_x - 0.66, mast_y - 0.18, z_gnd + 0.14)), Vector((mast_x - 0.02, mast_y - 0.20, 2.48)), 0.14, 0.14, bevel=0.010)
    # Side splayed knee braces to the transverse sill
    bm_add_beam_between(bms["oak_dk"], Vector((mast_x, mast_y + 0.64, z_gnd + 0.14)), Vector((mast_x, mast_y + 0.22, 1.62)), 0.13, 0.13, bevel=0.010)
    bm_add_beam_between(bms["oak_dk"], Vector((mast_x, mast_y - 0.64, z_gnd + 0.14)), Vector((mast_x, mast_y - 0.22, 1.62)), 0.13, 0.13, bevel=0.010)
    # Front thrust strut supporting base of jib boom
    bm_add_beam_between(bms["oak_dk"], Vector((mast_x + 0.68, mast_y, z_gnd + 0.14)), Vector((mast_x + 0.08, mast_y, 1.25)), 0.14, 0.14, bevel=0.010)

    # Iron binding collar bands around A-frame mast head
    for bz in (1.56, 2.48, 2.72):
        bm_add_chamfer_box(bms["iron"], Vector((mast_x, mast_y + 0.22, bz)), (0.21, 0.21, 0.055), bevel=0.005)
        bm_add_chamfer_box(bms["iron"], Vector((mast_x, mast_y - 0.22, bz)), (0.21, 0.21, 0.055), bevel=0.005)

    # 4. Sweeping Diagonal Jib Boom rising to Z = 3.74 (tip aimed toward front-right +X, -Y)
    jib_foot = Vector((mast_x - 0.08, mast_y, 0.72))
    jib_tip = Vector((0.88, -0.34, 3.68))
    bm_add_beam_between(bms["oak"], jib_foot, jib_tip, 0.18, 0.20, bevel=0.014)

    # Twin upper tension tie-beams connecting mast head to upper jib boom
    jib_mid_hi = jib_foot.lerp(jib_tip, 0.72)
    bm_add_beam_between(bms["oak_dk"], Vector((mast_x, mast_y + 0.18, 2.66)), jib_mid_hi + Vector((0, 0.09, 0)), 0.11, 0.12, bevel=0.008)
    bm_add_beam_between(bms["oak_dk"], Vector((mast_x, mast_y - 0.18, 2.66)), jib_mid_hi - Vector((0, 0.09, 0)), 0.11, 0.12, bevel=0.008)
    # Forged-iron collar strap at jib-tie junction
    bm_add_chamfer_box(bms["iron"], jib_mid_hi, (0.24, 0.28, 0.24), rot_deg(0, -45, -18), bevel=0.008)

    # Jib tip iron pulley fork cheek-plates + carved wooden sheave pulley wheel
    jib_dir = (jib_tip - jib_foot).normalized()
    jib_side = Vector((-jib_dir.y, jib_dir.x, 0.0)).normalized()
    pulley_c = jib_tip + jib_dir * 0.12 - Vector((0, 0, 0.08))
    for sgn in (-1.0, 1.0):
        bm_add_beam_between(
            bms["iron"],
            jib_tip - jib_dir * 0.20 + jib_side * (sgn * 0.11),
            pulley_c + jib_side * (sgn * 0.11),
            0.032,
            0.13,
            bevel=0.004,
        )
    # Sheave pulley wheel + groove + axle pin
    bm_add_cyl_between(bms["oak_dk"], pulley_c - jib_side * 0.085, pulley_c + jib_side * 0.085, 0.17, 0.17, segs=14)
    bm_add_cyl_between(bms["iron"], pulley_c - jib_side * 0.145, pulley_c + jib_side * 0.145, 0.036, 0.036, segs=8)
    # Guide pulley at mast top
    guide_c = Vector((mast_x + 0.04, mast_y, 2.52))
    bm_add_cyl_between(bms["oak_dk"], guide_c - Vector((0, 0.10, 0)), guide_c + Vector((0, 0.10, 0)), 0.13, 0.13, segs=12)
    bm_add_cyl_between(bms["iron"], guide_c - Vector((0, 0.30, 0)), guide_c + Vector((0, 0.30, 0)), 0.032, 0.032, segs=8)

    # 5. Iron-Bound Wooden Windlass Drum with Coiled Hemp Rope & Hand Cranks
    drum_x, drum_y, drum_z = mast_x - 0.24, mast_y, 1.08
    drum_l = 0.56
    # Drum timber core
    bm_add_cyl_between(
        bms["oak_dk"],
        Vector((drum_x, drum_y - drum_l * 0.5, drum_z)),
        Vector((drum_x, drum_y + drum_l * 0.5, drum_z)),
        0.135, 0.135, segs=14,
    )
    # Iron end flanges & ratchet wheel
    for sy in (-1.0, 1.0):
        fy = drum_y + sy * (drum_l * 0.5)
        bm_add_cyl_between(bms["iron"], Vector((drum_x, fy - 0.025, drum_z)), Vector((drum_x, fy + 0.025, drum_z)), 0.195, 0.195, segs=14)
        # Bearing brackets tying drum to rear struts
        bm_add_chamfer_box(bms["iron"], Vector((drum_x, fy + sy * 0.06, drum_z)), (0.14, 0.06, 0.14), bevel=0.008)
    # Iron axle extending both sides with twin hand cranks
    bm_add_cyl_between(bms["iron"], Vector((drum_x, drum_y - 0.46, drum_z)), Vector((drum_x, drum_y + 0.46, drum_z)), 0.036, 0.036, segs=8)
    for sy, ang_off in [(-1.0, 0.2), (1.0, math.pi + 0.2)]:
        cy = drum_y + sy * 0.45
        arm_tip = Vector((drum_x + math.cos(ang_off) * 0.26, cy, drum_z + math.sin(ang_off) * 0.26))
        bm_add_beam_between(bms["iron"], Vector((drum_x, cy, drum_z)), arm_tip, 0.045, 0.032, bevel=0.004)
        bm_add_cyl_between(bms["oak"], arm_tip, arm_tip + Vector((0, sy * 0.19, 0)), 0.028, 0.026, segs=8)

    # Coiled hemp rope wrapped tightly around the windlass drum (9 coils)
    coil_pts = []
    n_turns = 8
    steps_per_turn = 10
    for i in range(n_turns * steps_per_turn + 1):
        t = i / float(n_turns * steps_per_turn)
        ang = t * n_turns * 2.0 * math.pi
        ry = (drum_y - 0.22) + t * 0.44
        r_coil = 0.155
        coil_pts.append(Vector((drum_x + math.cos(ang) * r_coil, ry, drum_z + math.sin(ang) * r_coil)))
    loft_tube(bms["rope"], coil_pts, [0.024] * len(coil_pts), segs=6, cap_start=True, cap_end=True)

    # 6. Taut Hoist Rope -> Forged-Iron Hook -> Suspended Lashed Cut Limestone Block
    drop_x = pulley_c.x + jib_dir.x * 0.10
    drop_y = pulley_c.y + jib_dir.y * 0.10
    hook_z = 1.76
    rope_path = [
        Vector((drum_x + 0.14, drum_y, drum_z + 0.06)),
        Vector((guide_c.x - 0.08, guide_c.y, guide_c.z + 0.11)),
        Vector((guide_c.x + 0.08, guide_c.y, guide_c.z + 0.12)),
        pulley_c + Vector((0, 0, 0.16)) - jib_dir * 0.04,
        Vector((drop_x, drop_y, pulley_c.z + 0.05)),
        Vector((drop_x, drop_y, hook_z + 0.12)),
    ]
    loft_tube(bms["rope"], rope_path, [0.025] * len(rope_path), segs=7, cap_start=True, cap_end=True)

    # Forged-iron lifting tackle block & hook at hook_z
    bm_add_chamfer_box(bms["iron"], Vector((drop_x, drop_y, hook_z + 0.06)), (0.11, 0.09, 0.14), bevel=0.012)
    bm_add_cyl_between(bms["iron"], Vector((drop_x, drop_y, hook_z)), Vector((drop_x, drop_y, hook_z - 0.12)), 0.026, 0.020, segs=8)
    # Curved hook J-loop
    hook_pts = [
        Vector((drop_x, drop_y, hook_z - 0.08)),
        Vector((drop_x + 0.05, drop_y, hook_z - 0.15)),
        Vector((drop_x, drop_y, hook_z - 0.21)),
        Vector((drop_x - 0.06, drop_y, hook_z - 0.17)),
    ]
    loft_tube(bms["iron"], hook_pts, [0.020, 0.020, 0.019, 0.014], segs=6)

    # Suspended cut quarry limestone ashlar block (Z = 0.88..1.38)
    blk_c = Vector((drop_x, drop_y, 1.12))
    blk_sz = Vector((0.66, 0.52, 0.48))
    bm_add_chamfer_box(bms["block"], blk_c, blk_sz, rot_deg(1.5, -1.0, -14.0), bevel=0.026, segs=1)
    # 4-strand rope sling + horizontal lashing belt wrapping the suspended stone block
    sling_top = Vector((drop_x, drop_y, hook_z - 0.17))
    blk_rot = rot_deg(1.5, -1.0, -14.0)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            corner_top = blk_c + blk_rot @ Vector((sx * (blk_sz.x * 0.46), sy * (blk_sz.y * 0.46), blk_sz.z * 0.50))
            corner_bot = blk_c + blk_rot @ Vector((sx * (blk_sz.x * 0.48), sy * (blk_sz.y * 0.48), -blk_sz.z * 0.48))
            bm_add_cyl_between(bms["rope"], sling_top, corner_top, 0.020, 0.020, segs=6)
            bm_add_cyl_between(bms["rope"], corner_top, corner_bot, 0.020, 0.020, segs=6)
    # Bottom & waist horizontal rope lashing bands around the stone block
    for rz_f in (-0.48, 0.04, 0.48):
        b_pts = []
        for cx_s, cy_s in [(-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1)]:
            b_pts.append(blk_c + blk_rot @ Vector((cx_s * (blk_sz.x * 0.51), cy_s * (blk_sz.y * 0.51), rz_f * blk_sz.z)))
        loft_tube(bms["rope"], b_pts, [0.021] * len(b_pts), segs=6)

    # Pair of timber roller skids resting on the stone pad directly below the suspended block
    for off_y in (-0.18, 0.18):
        bm_add_cyl_between(
            bms["oak"],
            Vector((drop_x - 0.42, drop_y + off_y, z_gnd + 0.055)),
            Vector((drop_x + 0.42, drop_y + off_y, z_gnd + 0.055)),
            0.055, 0.055, segs=8,
        )

    # 7. Flanking Storytelling Props: Stacked Quarry Timber Beams (Rear-Left) & Powder Kegs (Right/Rear-Right)
    # Neat stacked cut oak beams at X in [-1.42..-0.65], Y in [+0.62..+1.16]
    beam_cx, beam_cy = -1.04, 0.90
    for layer in range(3):
        n_b = 4 if layer < 2 else 3
        lz = z_gnd + 0.065 + layer * 0.125
        for bi in range(n_b):
            by = beam_cy - (n_b - 1) * 0.072 + bi * 0.144 + rng.uniform(-0.008, 0.008)
            bm_add_chamfer_box(
                bms["oak" if (bi + layer) % 2 == 0 else "oak_dk"],
                Vector((beam_cx + rng.uniform(-0.04, 0.04), by, lz)),
                (0.92 + rng.uniform(-0.06, 0.06), 0.125, 0.118),
                rot_deg(0, 0, rng.uniform(-3.0, 3.0)),
                bevel=0.010,
            )

    # Cluster of 3 iron-hooped powder kegs / quarry barrels on right-rear (+X, +Y)
    add_wooden_barrel(bms["keg"], bms["iron"], None, Vector((0.88, 0.72, z_gnd - 0.01)), radius=0.22, height=0.52)
    add_wooden_barrel(bms["keg"], bms["iron"], None, Vector((1.28, 0.48, z_gnd - 0.01)), radius=0.20, height=0.46)
    add_wooden_barrel(bms["oak"], bms["iron"], None, Vector((0.46, 0.88, z_gnd - 0.01)), radius=0.19, height=0.44)

    # Small iron-banded quarry tool crate & spare chiseled stone blocks near front-left
    bm_add_chamfer_box(bms["oak"], Vector((-1.15, -0.78, z_gnd + 0.19)), (0.48, 0.36, 0.38), rot_deg(0, 0, 14), bevel=0.012)
    for cz in (0.08, 0.30):
        bm_add_chamfer_box(bms["iron"], Vector((-1.15, -0.78, z_gnd + cz)), (0.50, 0.38, 0.032), rot_deg(0, 0, 14), bevel=0.004)
    bm_add_chamfer_box(bms["block"], Vector((-0.62, -0.94, z_gnd + 0.15)), (0.44, 0.32, 0.30), rot_deg(0, 0, -8), bevel=0.018)
    bm_add_boulder_rock(bms["stone_dk"], Vector((1.32, -0.88, z_gnd + 0.10)), 0.18, 0.15, 0.12, rng)
    bm_add_boulder_rock(bms["stone"], Vector((-1.36, -0.32, z_gnd + 0.09)), 0.16, 0.13, 0.10, rng)

    objs = finalize_bmesh_dict("QCr", bms, mats, smooth_set={"rope"})
    export_and_verify_terrain("kit_quarry_winch_crane", objs, mobile_target_tris=8500)


# ===========================================================================
# 2. kit_mine_scaffolding_chute — Two-Story Timber Mine Scaffolding, Ore Chute & Iron Gibbet Cage
#    Dimensions: 4.4u wide X, 3.0u deep Y, 4.2u tall (ref: concept_v2_08b)
# ===========================================================================

def build_kit_mine_scaffolding_chute():
    clear_scene()
    rng = random.Random(502)

    mats = {
        "rock_dk": make_pbr_mat("MSc_RockDk", "#43474e", roughness=0.88, mobile_mat_type=0),
        "rock_lt": make_pbr_mat("MSc_RockLt", "#5c616a", roughness=0.86, mobile_mat_type=0),
        "dirt": make_pbr_mat("MSc_Dirt", "#4a4036", roughness=0.90, mobile_mat_type=0),
        "oak_dk": make_pbr_mat("MSc_OakDk", "#3e2c1e", roughness=0.84, mobile_mat_type=0),
        "oak": make_pbr_mat("MSc_Oak", "#563e2a", roughness=0.82, mobile_mat_type=0),
        "plank": make_pbr_mat("MSc_Plank", "#6b543f", roughness=0.84, mobile_mat_type=0),
        "silver": make_pbr_mat("MSc_SilverOre", "#b4c3d4", metallic=0.68, roughness=0.34, mobile_mat_type=1),
        "crystal": make_pbr_mat("MSc_Crystal", "#72c2f0", roughness=0.28, emission_hex="#4eb0f0", emission_strength=1.4, mobile_mat_type=3),
        "iron": make_pbr_mat("MSc_Iron", "#24272c", metallic=0.80, roughness=0.40, mobile_mat_type=1),
        "glow": make_pbr_mat("MSc_Glow", "#ffb842", roughness=0.28, emission_hex="#ff9a22", emission_strength=2.5, mobile_mat_type=3),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Grounded dark mine slate-floor plinth (4.4u x 3.0u, Z = 0.0..0.14)
    z_gnd = 0.14
    bm_add_flagstone_pad(bms["rock_lt"], bms["rock_dk"], bms["dirt"], -2.16, 2.16, -1.46, 1.46, 0.0, z_gnd, nx=7, ny=5, rng=rng)

    # 2. Two-Story Braced Dark-Oak Mine Scaffolding Tower
    #    Left Lower Bay: X in [-1.92, -0.58], Y in [-0.35, +1.15], Z deck = 1.62
    #    Right Two-Story Bay: X in [-0.58, +0.62], Y in [-0.35, +1.15], Z deck1 = 1.62, Z deck2 = 3.08
    xs = [-1.92, -0.58, 0.62]
    ys = [-0.35, 1.15]
    z_d1 = 1.62
    z_d2 = 3.08

    # Vertical heavy oak scaffolding posts
    post_heights = {
        (-1.92, -0.35): z_d1 + 0.72,
        (-1.92,  1.15): z_d1 + 0.72,
        (-0.58, -0.35): z_d2 + 0.78,
        (-0.58,  1.15): z_d2 + 0.78,
        ( 0.62, -0.35): z_d2 + 0.78,
        ( 0.62,  1.15): z_d2 + 0.78,
    }
    for (px, py), ph in post_heights.items():
        bm_add_chamfer_box(bms["oak_dk"], Vector((px, py, 0.5 * (z_gnd + ph))), (0.145, 0.145, ph - z_gnd), bevel=0.012)
        # Stone & timber footing shoe at base
        bm_add_chamfer_box(bms["rock_dk"], Vector((px, py, z_gnd + 0.06)), (0.24, 0.24, 0.12), bevel=0.014)
        # Iron collar rings at deck levels
        bm_add_chamfer_box(bms["iron"], Vector((px, py, z_d1 - 0.06)), (0.175, 0.175, 0.055), bevel=0.005)
        if ph > z_d2:
            bm_add_chamfer_box(bms["iron"], Vector((px, py, z_d2 - 0.06)), (0.175, 0.175, 0.055), bevel=0.005)

    # Horizontal ledger beams at Deck 1 (both bays) & Deck 2 (right bay)
    for py in ys:
        bm_add_beam_between(bms["oak"], Vector((xs[0] - 0.08, py, z_d1 - 0.08)), Vector((xs[2] + 0.08, py, z_d1 - 0.08)), 0.12, 0.14)
        bm_add_beam_between(bms["oak"], Vector((xs[1] - 0.08, py, z_d2 - 0.08)), Vector((xs[2] + 0.08, py, z_d2 - 0.08)), 0.12, 0.14)
    for px in xs:
        bm_add_beam_between(bms["oak"], Vector((px, ys[0] - 0.08, z_d1 - 0.08)), Vector((px, ys[1] + 0.08, z_d1 - 0.08)), 0.12, 0.14)
    for px in (xs[1], xs[2]):
        bm_add_beam_between(bms["oak"], Vector((px, ys[0] - 0.08, z_d2 - 0.08)), Vector((px, ys[1] + 0.08, z_d2 - 0.08)), 0.12, 0.14)

    # Structural diagonal X-bracing across lower & upper bays (back, sides & front right bay)
    def add_x_brace(p_bl, p_br, p_tl, p_tr):
        bm_add_beam_between(bms["oak_dk"], p_bl, p_tr, 0.075, 0.075, bevel=0.006)
        bm_add_beam_between(bms["oak_dk"], p_br, p_tl, 0.075, 0.075, bevel=0.006)

    # Back wall X-braces (Y = 1.15)
    add_x_brace(Vector((xs[0], ys[1], z_gnd + 0.12)), Vector((xs[1], ys[1], z_gnd + 0.12)), Vector((xs[0], ys[1], z_d1 - 0.12)), Vector((xs[1], ys[1], z_d1 - 0.12)))
    add_x_brace(Vector((xs[1], ys[1], z_gnd + 0.12)), Vector((xs[2], ys[1], z_gnd + 0.12)), Vector((xs[1], ys[1], z_d1 - 0.12)), Vector((xs[2], ys[1], z_d1 - 0.12)))
    add_x_brace(Vector((xs[1], ys[1], z_d1 + 0.06)), Vector((xs[2], ys[1], z_d1 + 0.06)), Vector((xs[1], ys[1], z_d2 - 0.12)), Vector((xs[2], ys[1], z_d2 - 0.12)))
    # Side wall X-braces
    add_x_brace(Vector((xs[0], ys[0], z_gnd + 0.12)), Vector((xs[0], ys[1], z_gnd + 0.12)), Vector((xs[0], ys[0], z_d1 - 0.12)), Vector((xs[0], ys[1], z_d1 - 0.12)))
    add_x_brace(Vector((xs[2], ys[0], z_gnd + 0.12)), Vector((xs[2], ys[1], z_gnd + 0.12)), Vector((xs[2], ys[0], z_d1 - 0.12)), Vector((xs[2], ys[1], z_d1 - 0.12)))
    add_x_brace(Vector((xs[2], ys[0], z_d1 + 0.06)), Vector((xs[2], ys[1], z_d1 + 0.06)), Vector((xs[2], ys[0], z_d2 - 0.12)), Vector((xs[2], ys[1], z_d2 - 0.12)))
    # Front right bay X-braces (keeps left bay open for chute & under-deck props)
    add_x_brace(Vector((xs[1], ys[0], z_gnd + 0.12)), Vector((xs[2], ys[0], z_gnd + 0.12)), Vector((xs[1], ys[0], z_d1 - 0.12)), Vector((xs[2], ys[0], z_d1 - 0.12)))
    add_x_brace(Vector((xs[1], ys[0], z_d1 + 0.06)), Vector((xs[2], ys[0], z_d1 + 0.06)), Vector((xs[1], ys[0], z_d2 - 0.12)), Vector((xs[2], ys[0], z_d2 - 0.12)))

    # Individual timber plank decks (Deck 1 spanning full width, Deck 2 spanning right bay)
    def add_plank_deck(x0, x1, y0, y1, z_surf, n_planks):
        w = x1 - x0
        step_y = (y1 - y0) / float(n_planks)
        for i in range(n_planks):
            py = y0 + (i + 0.5) * step_y
            bm_p = bms["plank"] if (i % 2 == 0) else bms["oak"]
            bm_add_chamfer_box(
                bm_p,
                Vector((0.5 * (x0 + x1) + rng.uniform(-0.03, 0.03), py, z_surf + rng.uniform(-0.006, 0.006))),
                (w + rng.uniform(-0.04, 0.04), step_y * 0.88, 0.062),
                bevel=0.008,
            )

    add_plank_deck(xs[0] - 0.08, xs[2] + 0.08, ys[0] - 0.06, ys[1] + 0.06, z_d1, n_planks=8)
    add_plank_deck(xs[1] - 0.08, xs[2] + 0.08, ys[0] - 0.06, ys[1] + 0.06, z_d2, n_planks=8)

    # Timber safety railings on Deck 1 (left & rear) and Deck 2 (front, right, rear)
    for rz in (z_d1 + 0.36, z_d1 + 0.66):
        bm_add_beam_between(bms["oak"], Vector((xs[0], ys[0], rz)), Vector((xs[0], ys[1], rz)), 0.065, 0.070)
        bm_add_beam_between(bms["oak"], Vector((xs[0], ys[1], rz)), Vector((xs[1], ys[1], rz)), 0.065, 0.070)
    for rz in (z_d2 + 0.38, z_d2 + 0.70):
        bm_add_beam_between(bms["oak"], Vector((xs[1], ys[0], rz)), Vector((xs[2], ys[0], rz)), 0.065, 0.070)
        bm_add_beam_between(bms["oak"], Vector((xs[2], ys[0], rz)), Vector((xs[2], ys[1], rz)), 0.065, 0.070)
        bm_add_beam_between(bms["oak"], Vector((xs[1], ys[1], rz)), Vector((xs[2], ys[1], rz)), 0.065, 0.070)

    # 3. Wooden Climbing Ladders (1: Lower deck up to Upper deck; 2: Upper rear mine-face ladder reaching Z=4.18)
    def add_wooden_ladder(p_bot, p_top, width, n_rungs, side_axis):
        sa = side_axis.normalized() * (width * 0.5)
        bm_add_beam_between(bms["oak"], p_bot - sa, p_top - sa, 0.055, 0.072, bevel=0.006)
        bm_add_beam_between(bms["oak"], p_bot + sa, p_top + sa, 0.055, 0.072, bevel=0.006)
        for ri in range(n_rungs):
            f = (ri + 0.5) / float(n_rungs)
            rc = p_bot.lerp(p_top, f)
            bm_add_cyl_between(bms["plank"], rc - sa * 0.96, rc + sa * 0.96, 0.024, 0.024, segs=7)

    # Ladder 1: angled stair-ladder from Deck 1 up onto Deck 2 left edge (matching concept_v2_08b!)
    add_wooden_ladder(
        Vector((-1.32, 0.42, z_d1 + 0.02)),
        Vector((-0.56, 0.42, z_d2 + 0.14)),
        width=0.52, n_rungs=7, side_axis=Vector((0, 1, 0)),
    )
    # Ladder 2: steep climbing ladder rising from Deck 2 rear up to peak Z = 4.18
    add_wooden_ladder(
        Vector((0.18, 0.96, z_d2 + 0.02)),
        Vector((0.18, 1.18, 4.18)),
        width=0.44, n_rungs=5, side_axis=Vector((1, 0, 0)),
    )

    # 4. Angled Timber Ore Chute dumping Silver Ore Rocks down to Front-Center (-Y)
    chute_top = Vector((-1.26, -0.34, z_d1 + 0.08))
    chute_bot = Vector((-0.26, -1.24, z_gnd + 0.18))
    chute_vec = chute_bot - chute_top
    chute_len = chute_vec.length
    c_dir = chute_vec.normalized()
    c_side = Vector((-c_dir.y, c_dir.x, 0.0)).normalized()
    c_up = c_side.cross(c_dir).normalized()
    if c_up.z < 0.0:
        c_up = -c_up
    c_rot = Matrix((
        (c_dir.x, c_side.x, c_up.x),
        (c_dir.y, c_side.y, c_up.y),
        (c_dir.z, c_side.z, c_up.z),
    ))
    chute_w = 0.56
    chute_mid = (chute_top + chute_bot) * 0.5

    # Chute floor planks (3 parallel heavy planks)
    for pi in (-1, 0, 1):
        bm_add_chamfer_box(
            bms["plank" if pi == 0 else "oak"],
            chute_mid + c_side * (pi * 0.175),
            (chute_len, 0.165, 0.055),
            c_rot,
            bevel=0.008,
        )
    # Raised chute timber side rails (0.20 tall)
    for sgn in (-1.0, 1.0):
        bm_add_chamfer_box(
            bms["oak_dk"],
            chute_mid + c_side * (sgn * (chute_w * 0.50)) + c_up * 0.11,
            (chute_len + 0.04, 0.062, 0.22),
            c_rot,
            bevel=0.008,
        )
    # Transverse underside oak cleats & stout timber support trestle legs
    for f in (0.25, 0.55, 0.85):
        cp = chute_top.lerp(chute_bot, f)
        bm_add_chamfer_box(bms["oak_dk"], cp - c_up * 0.055, (0.085, chute_w + 0.10, 0.075), c_rot, bevel=0.006)
        if f > 0.35:
            for sgn in (-1.0, 1.0):
                leg_top = cp + c_side * (sgn * (chute_w * 0.45)) - c_up * 0.05
                leg_bot = Vector((leg_top.x, leg_top.y, z_gnd))
                if leg_top.z > z_gnd + 0.12:
                    bm_add_beam_between(bms["oak_dk"], leg_bot, leg_top, 0.085, 0.085, bevel=0.006)

    # Tumbling Silver Ore & Mine Slate Rocks sliding down the chute & piled at the mouth!
    # Rocks inside chute
    for f in (0.22, 0.44, 0.65, 0.84):
        rp = chute_top.lerp(chute_bot, f) + c_side * rng.uniform(-0.14, 0.14) + c_up * 0.08
        bm_add_boulder_rock(bms["silver" if rng.random() < 0.65 else "rock_lt"], rp, rng.uniform(0.08, 0.13), rng.uniform(0.07, 0.11), rng.uniform(0.06, 0.10), rng)
    # Mounded ore pile at mouth of chute (X ~ -0.25..+0.45, Y ~ -1.30..-0.75)
    pile_c = Vector((0.02, -1.16, z_gnd))
    for i in range(18):
        ang = rng.uniform(0.0, 2.0 * math.pi)
        dist = rng.uniform(0.0, 0.44)
        rx = pile_c.x + math.cos(ang) * dist
        ry = pile_c.y + math.sin(ang) * dist * 0.62
        rz = z_gnd + max(0.05, (0.44 - dist) * 0.58) + rng.uniform(-0.02, 0.06)
        r_sz = rng.uniform(0.08, 0.16)
        pick = rng.random()
        b_mat = bms["silver"] if pick < 0.46 else (bms["rock_dk"] if pick < 0.82 else bms["rock_lt"])
        bm_add_boulder_rock(b_mat, Vector((rx, ry, rz)), r_sz * 1.15, r_sz, r_sz * 0.78, rng)
    # 3 subtle shimmering icy-blue quartz/silver crystal shards peeking from the ore mound (concept_v2_08b!)
    for cx_o, cy_o, cz_o, tilt in [(0.08, -1.14, z_gnd + 0.28, 16), (-0.10, -1.24, z_gnd + 0.22, -22), (0.24, -1.06, z_gnd + 0.19, 28)]:
        p_b = Vector((cx_o, cy_o, cz_o - 0.05))
        p_t = Vector((cx_o + math.sin(math.radians(tilt)) * 0.14, cy_o - 0.04, cz_o + 0.18))
        bm_add_cyl_between(bms["crystal"], p_b, p_t, 0.042, 0.008, segs=5)

    # 5. Dramatic Hanging Forged-Iron Miner Gibbet Cage on Braced Timber Gallows (Right side X ~ +1.05..+2.05)
    gib_x, gib_y = 1.82, 0.42
    gib_top_z = 3.56
    # Cross-timber sill & stone socket anchoring the gibbet post
    bm_add_chamfer_box(bms["oak_dk"], Vector((gib_x, gib_y, z_gnd + 0.08)), (0.68, 0.22, 0.16), bevel=0.012)
    bm_add_chamfer_box(bms["oak_dk"], Vector((gib_x, gib_y, z_gnd + 0.08)), (0.22, 0.86, 0.16), bevel=0.012)
    bm_add_chamfer_box(bms["rock_dk"], Vector((gib_x, gib_y, z_gnd + 0.16)), (0.38, 0.38, 0.26), bevel=0.018)
    # Main heavy upright gibbet post + angled base struts
    bm_add_chamfer_box(bms["oak_dk"], Vector((gib_x, gib_y, 0.5 * (z_gnd + gib_top_z))), (0.18, 0.18, gib_top_z - z_gnd), bevel=0.014)
    bm_add_beam_between(bms["oak"], Vector((gib_x, gib_y + 0.40, z_gnd + 0.12)), Vector((gib_x, gib_y + 0.06, 1.05)), 0.10, 0.10)
    bm_add_beam_between(bms["oak"], Vector((gib_x - 0.30, gib_y, z_gnd + 0.12)), Vector((gib_x - 0.06, gib_y, 0.96)), 0.10, 0.10)
    # Overhanging horizontal timber jib arm aimed forward-left toward (+1.30, -0.45)
    arm_start = Vector((gib_x + 0.08, gib_y + 0.08, gib_top_z - 0.12))
    arm_tip = Vector((1.30, -0.48, gib_top_z - 0.12))
    bm_add_beam_between(bms["oak"], arm_start, arm_tip, 0.15, 0.16, bevel=0.012)
    # Heavy 45-degree timber knee brace under the jib arm + iron reinforcement straps
    brace_top = arm_start.lerp(arm_tip, 0.56) - Vector((0, 0, 0.06))
    bm_add_beam_between(bms["oak_dk"], Vector((gib_x - 0.04, gib_y - 0.04, gib_top_z - 0.92)), brace_top, 0.12, 0.12, bevel=0.008)
    bm_add_chamfer_box(bms["iron"], Vector((gib_x, gib_y, gib_top_z - 0.12)), (0.22, 0.22, 0.08), bevel=0.006)
    bm_add_chamfer_box(bms["iron"], arm_tip - (arm_tip - arm_start).normalized() * 0.08, (0.18, 0.18, 0.18), rot_deg(0, 0, -28), bevel=0.006)

    # Iron chain hanging from jib arm tip down to the forged-iron miner gibbet cage
    cage_cx, cage_cy = arm_tip.x + 0.04, arm_tip.y + 0.06
    chain_top = Vector((cage_cx, cage_cy, gib_top_z - 0.20))
    cage_top_z = 2.48
    cage_bot_z = 1.18
    cage_r = 0.36
    bm_add_chain_between(bms["iron"], chain_top, Vector((cage_cx, cage_cy, cage_top_z + 0.18)), link_len=0.11, link_w=0.056, wire_r=0.015)

    # Suspension top ring & domed iron crown ribs (Z = 2.48..2.66)
    bm_add_annulus_ring(bms["iron"], Vector((cage_cx, cage_cy, cage_top_z + 0.18)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.045, 0.085, 0.028, segs=12)
    n_bars = 10
    for k in range(n_bars):
        a = 2.0 * math.pi * k / n_bars
        bx = cage_cx + math.cos(a) * cage_r
        by = cage_cy + math.sin(a) * cage_r
        # Vertical iron bar
        bm_add_cyl_between(bms["iron"], Vector((bx, by, cage_bot_z)), Vector((bx, by, cage_top_z)), 0.016, 0.016, segs=6)
        # Domed top rib curving into crown apex
        mid_dome = Vector((cage_cx + math.cos(a) * (cage_r * 0.62), cage_cy + math.sin(a) * (cage_r * 0.62), cage_top_z + 0.12))
        bm_add_cyl_between(bms["iron"], Vector((bx, by, cage_top_z)), mid_dome, 0.016, 0.015, segs=6)
        bm_add_cyl_between(bms["iron"], mid_dome, Vector((cage_cx, cage_cy, cage_top_z + 0.16)), 0.015, 0.015, segs=6)
    # 4 horizontal riveted iron bands around cage circumference
    for bz in (cage_bot_z, cage_bot_z + 0.42, cage_bot_z + 0.86, cage_top_z):
        bm_add_annulus_ring(
            bms["iron"],
            Vector((cage_cx, cage_cy, bz)),
            Vector((0, 0, 1)),
            Vector((1, 0, 0)),
            cage_r - 0.018,
            cage_r + 0.022,
            0.046,
            segs=16,
        )
    # Grated iron floor bars inside cage bottom
    for f_off in (-0.20, -0.07, 0.07, 0.20):
        half_c = math.sqrt(max(0.01, cage_r * cage_r - f_off * f_off))
        bm_add_cyl_between(bms["iron"], Vector((cage_cx - half_c, cage_cy + f_off, cage_bot_z)), Vector((cage_cx + half_c, cage_cy + f_off, cage_bot_z)), 0.014, 0.014, segs=6)
    # Bottom heavy iron cross strap
    bm_add_beam_between(bms["iron"], Vector((cage_cx, cage_cy - cage_r, cage_bot_z - 0.015)), Vector((cage_cx, cage_cy + cage_r, cage_bot_z - 0.015)), 0.045, 0.022)

    # 6. Warm Mine Lantern hanging from Scaffolding Corner + Mine Props underneath
    lan_c = Vector((xs[2] + 0.18, ys[0] - 0.08, z_d1 + 0.42))
    bm_add_beam_between(bms["iron"], Vector((xs[2], ys[0], z_d1 + 0.56)), Vector((lan_c.x, lan_c.y, z_d1 + 0.56)), 0.032, 0.032)
    bm_add_cyl_between(bms["iron"], Vector((lan_c.x, lan_c.y, z_d1 + 0.56)), lan_c + Vector((0, 0, 0.10)), 0.012, 0.012, segs=6)
    bm_add_oct_prism(bms["iron"], (lan_c.x, lan_c.y), lan_c.z + 0.06, lan_c.z + 0.12, 0.085, 0.025, sides=6)
    bm_add_oct_prism(bms["glow"], (lan_c.x, lan_c.y), lan_c.z - 0.08, lan_c.z + 0.06, 0.062, 0.068, sides=6)
    bm_add_oct_prism(bms["iron"], (lan_c.x, lan_c.y), lan_c.z - 0.11, lan_c.z - 0.08, 0.075, 0.078, sides=6)

    # Crate & barrel tucked beneath the scaffolding & beside the gibbet base
    bm_add_chamfer_box(bms["oak"], Vector((-1.58, -0.82, z_gnd + 0.20)), (0.44, 0.40, 0.40), rot_deg(0, 0, -12), bevel=0.012)
    bm_add_chamfer_box(bms["iron"], Vector((-1.58, -0.82, z_gnd + 0.34)), (0.46, 0.42, 0.028), rot_deg(0, 0, -12), bevel=0.004)
    add_wooden_barrel(bms["oak"], bms["iron"], None, Vector((0.46, -0.78, z_gnd - 0.01)), radius=0.19, height=0.46)
    # Spare dark mine boulders near rear corners
    bm_add_boulder_rock(bms["rock_dk"], Vector((-1.92, -1.16, z_gnd + 0.14)), 0.24, 0.18, 0.15, rng)
    bm_add_boulder_rock(bms["rock_lt"], Vector((1.72, -1.12, z_gnd + 0.12)), 0.22, 0.19, 0.14, rng)

    objs = finalize_bmesh_dict("MSc", bms, mats, smooth_set={"glow", "crystal"})
    export_and_verify_terrain("kit_mine_scaffolding_chute", objs, mobile_target_tris=8500)


# ===========================================================================
# 3. kit_abbey_cloister_arcade — L-Shaped Gothic Pointed-Arch Cloister Arcade & 4-Bed Sunken Herb Garden
#    Dimensions: 8.2u wide X, 7.0u deep Y, 4.2u tall (ref: concept_v2_09a)
# ===========================================================================

def build_kit_abbey_cloister_arcade():
    clear_scene()
    rng = random.Random(503)

    mats = {
        "stone": make_pbr_mat("AbbC_Stone", "#a9a397", roughness=0.86, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("AbbC_StoneDk", "#868177", roughness=0.88, mobile_mat_type=0),
        "stone_lt": make_pbr_mat("AbbC_StoneLt", "#c0bab0", roughness=0.84, mobile_mat_type=0),
        "moss_st": make_pbr_mat("AbbC_MossStone", "#6b755d", roughness=0.88, mobile_mat_type=0),
        "soil": make_pbr_mat("AbbC_Soil", "#433426", roughness=0.92, mobile_mat_type=0),
        "vine": make_pbr_mat("AbbC_Vine", "#463a2a", roughness=0.86, mobile_mat_type=0),
        "ivy_a": make_pbr_mat("AbbC_IvyA", "#3c582b", roughness=0.82, mobile_mat_type=0),
        "ivy_b": make_pbr_mat("AbbC_IvyB", "#547238", roughness=0.82, mobile_mat_type=0),
        "herb": make_pbr_mat("AbbC_HerbSage", "#5a744d", roughness=0.84, mobile_mat_type=0),
        "flower_p": make_pbr_mat("AbbC_Lavender", "#8066a8", roughness=0.80, mobile_mat_type=0),
        "flower_y": make_pbr_mat("AbbC_Marigold", "#d6a438", roughness=0.78, mobile_mat_type=0),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Grounded Monastery Flagstone Terrace Base (8.2u x 7.0u, Z = 0.0..0.18)
    z_gnd = 0.18
    bm_add_flagstone_pad(bms["stone"], bms["stone_dk"], bms["moss_st"], -4.08, 4.08, -3.48, 3.48, 0.0, z_gnd, nx=8, ny=7, rng=rng, inset=0.032)

    # Helper to build a modular Gothic pointed-arch colonnade run along a line
    # West Inner Arcade: X = -2.25, Y from -2.85 to +1.65 (3 full pointed bays, pitch = 1.50)
    # North Inner Arcade: Y = +1.65, X from -2.25 to +3.75 (4 full pointed bays, pitch = 1.50)
    # West Outer Ruined Wall: X = -3.82, Y from -3.05 to +3.22
    # North Outer Ruined Wall: Y = +3.22, X from -3.82 to +3.82
    w_in_x = -2.25
    w_out_x = -3.82
    n_in_y = 1.65
    n_out_y = 3.22

    def add_gothic_pier(px, py, z_bot, z_cap, half_w=0.22, is_corner=False):
        r_b = half_w * (1.24 if is_corner else 1.15)
        # Moulded square plinth base
        bm_add_chamfer_box(bms["stone_dk"], Vector((px, py, z_bot + 0.12)), (r_b * 2.1, r_b * 2.1, 0.24), bevel=0.018)
        bm_add_chamfer_box(bms["stone_lt"], Vector((px, py, z_bot + 0.27)), (r_b * 1.9, r_b * 1.9, 0.08), bevel=0.016)
        # Shaft (octagonal for inner piers, heavier square+chamfer for corner piers)
        if is_corner:
            bm_add_chamfer_box(bms["stone"], Vector((px, py, 0.5 * (z_bot + 0.30 + z_cap - 0.16))), (half_w * 2.1, half_w * 2.1, z_cap - z_bot - 0.46), bevel=0.032)
        else:
            bm_add_oct_prism(bms["stone"], (px, py), z_bot + 0.30, z_cap - 0.16, half_w * 0.96, half_w * 0.94, sides=8)
        # Carved Gothic stepped capital
        bm_add_chamfer_box(bms["stone_lt"], Vector((px, py, z_cap - 0.11)), (r_b * 1.95, r_b * 1.95, 0.10), bevel=0.016)
        bm_add_chamfer_box(bms["stone_lt"], Vector((px, py, z_cap - 0.02)), (r_b * 2.25, r_b * 2.25, 0.10), bevel=0.016)

    def add_arcade_bay(p0, p1, thickness, z_bot, z_spring, arch_rise, z_top0, z_top1, has_dwarf_wall=True, broken_end=False):
        """Build one Gothic pointed-arch bay between pier centers p0 and p1."""
        p0_v = Vector((p0[0], p0[1], 0.0))
        p1_v = Vector((p1[0], p1[1], 0.0))
        span_v = p1_v - p0_v
        span = span_v.length
        u_dir = span_v.normalized()
        mid = (p0_v + p1_v) * 0.5
        pier_hw = 0.22
        arch_hw = span * 0.5 - pier_hw

        # Low stone dwarf curb wall between piers (omitted on entrance bays!)
        if has_dwarf_wall:
            n_dir = Vector((-u_dir.y, u_dir.x, 0.0))
            rot3 = Matrix(((u_dir.x, n_dir.x, 0), (u_dir.y, n_dir.y, 0), (0, 0, 1)))
            bm_add_chamfer_box(bms["stone_dk"], Vector((mid.x, mid.y, z_bot + 0.18)), (arch_hw * 2.04, thickness * 0.88, 0.36), rot3, bevel=0.016)
            bm_add_chamfer_box(bms["stone_lt"], Vector((mid.x, mid.y, z_bot + 0.38)), (arch_hw * 2.08, thickness * 1.06, 0.075), rot3, bevel=0.014)

        # Pier upper spandrel blocks above capital up to top
        for end_p, zt in [(p0_v, z_top0), (p1_v, z_top1)]:
            if zt > z_spring + 0.06:
                n_dir = Vector((-u_dir.y, u_dir.x, 0.0))
                rot3 = Matrix(((u_dir.x, n_dir.x, 0), (u_dir.y, n_dir.y, 0), (0, 0, 1)))
                bm_add_chamfer_box(
                    bms["stone"],
                    Vector((end_p.x, end_p.y, 0.5 * (z_spring + zt))),
                    (pier_hw * 2.02, thickness, zt - z_spring),
                    rot3,
                    bevel=0.010,
                )

        # Pointed arch spandrel + proud Gothic archivolt moulding
        def z_top_fn(u_val):
            t = (u_val + arch_hw) / (2.0 * arch_hw)
            zt_lin = z_top0 * (1.0 - t) + z_top1 * t
            if broken_end:
                # Slight organic stepped ruin dip
                zt_lin -= 0.14 * math.sin(t * math.pi)
            return zt_lin

        bm_add_pointed_arch_spandrel(
            bms["stone"],
            bms["stone_lt"],
            (mid.x, mid.y),
            u_dir,
            thickness,
            z_spring,
            z_top_fn,
            arch_hw,
            arch_rise,
            segs_per_side=6,
            trim_proud=0.036,
            trim_width=0.105,
        )

        # Continuous weathered Gothic cornice molding + occasional organic ruined coping stone (NOT uniform crenellation teeth!)
        n_dir = Vector((-u_dir.y, u_dir.x, 0.0))
        slope_ang = math.atan2(z_top1 - z_top0, span)
        rot_flat = Matrix(((u_dir.x, n_dir.x, 0), (u_dir.y, n_dir.y, 0), (0, 0, 1)))
        z_mid_top = 0.5 * (z_top0 + z_top1)
        # Continuous cornice ledge just below broken parapet edge
        if not broken_end:
            p_c0 = Vector((p0_v.x, p0_v.y, z_top0 - 0.02))
            p_c1 = Vector((p1_v.x, p1_v.y, z_top1 - 0.02))
            bm_add_beam_between(bms["stone_lt"], p_c0, p_c1, thickness + 0.09, 0.10, up_hint=Vector((0, 0, 1)), bevel=0.014)
        # 2-3 broad irregular ruined ashlar blocks sitting organically along the broken wall top
        for ci, frac in enumerate((0.24, 0.54, 0.80)):
            if broken_end and ci == 2:
                continue
            if rng.random() < 0.25:
                continue
            u_val = -arch_hw + frac * (2.0 * arch_hw)
            zt = z_top_fn(u_val)
            cw = rng.uniform(0.34, 0.52)
            ch = rng.uniform(0.08, 0.15)
            bm_c = bms["moss_st"] if (ci == 1) else bms["stone"]
            bm_add_chamfer_box(bm_c, Vector((mid.x + u_dir.x * u_val, mid.y + u_dir.y * u_val, zt + ch * 0.42)), (cw, thickness + 0.02, ch), rot_flat, bevel=0.015)

    # 2. Build Inner Cloister Arcade Piers & Gothic Pointed-Arch Bays
    z_spring = 1.98
    arch_rise = 0.92
    # West inner piers (Y = -2.85, -1.35, +0.15, +1.65)
    w_ys = [-2.85, -1.35, 0.15, 1.65]
    # North inner piers (X = -2.25, -0.75, +0.75, +2.25, +3.75)
    n_xs = [-2.25, -0.75, 0.75, 2.25, 3.75]

    for wy in w_ys:
        add_gothic_pier(w_in_x, wy, z_gnd, z_spring, half_w=0.21, is_corner=(abs(wy - n_in_y) < 0.05 or abs(wy - w_ys[0]) < 0.05))
    for nx_p in n_xs[1:]:
        add_gothic_pier(nx_p, n_in_y, z_gnd, z_spring, half_w=0.21, is_corner=(abs(nx_p - n_xs[-1]) < 0.05))

    # West inner bays (South-to-North; middle bay open walk-through into courtyard!)
    w_tops = [3.22, 3.68, 3.84, 3.92]
    for i in range(3):
        add_arcade_bay(
            (w_in_x, w_ys[i]), (w_in_x, w_ys[i + 1]),
            thickness=0.38, z_bot=z_gnd, z_spring=z_spring, arch_rise=arch_rise,
            z_top0=w_tops[i], z_top1=w_tops[i + 1],
            has_dwarf_wall=(i != 1),
            broken_end=(i == 0),
        )
    # North inner bays (West-to-East; bay 1 open walk-through!)
    n_tops = [3.92, 3.86, 3.78, 3.55, 3.18]
    for i in range(4):
        add_arcade_bay(
            (n_xs[i], n_in_y), (n_xs[i + 1], n_in_y),
            thickness=0.38, z_bot=z_gnd, z_spring=z_spring, arch_rise=arch_rise,
            z_top0=n_tops[i], z_top1=n_tops[i + 1],
            has_dwarf_wall=(i != 1),
            broken_end=(i == 3),
        )

    # 3. Outer Ruined Cloister Perimeter Wall (West at X = -3.82, North at Y = +3.22) with Pierced Pointed Arches & Buttresses!
    # Outer West wall piers & pointed bays (mirroring inner bay spacing so transverse vault ribs align!)
    outer_w_ys = [-2.85, -1.35, 0.15, 1.65, 3.22]
    outer_n_xs = [-3.82, -2.25, -0.75, 0.75, 2.25, 3.75]

    for wy in outer_w_ys:
        add_gothic_pier(w_out_x, wy, z_gnd, z_spring, half_w=0.23, is_corner=True)
    for nx_p in outer_n_xs[1:]:
        add_gothic_pier(nx_p, n_out_y, z_gnd, z_spring, half_w=0.23, is_corner=True)

    # Outer West ruined arcade wall (higher, dramatic 4.05u ruins!)
    ow_tops = [3.40, 3.88, 4.04, 4.10, 4.06]
    for i in range(4):
        add_arcade_bay(
            (w_out_x, outer_w_ys[i]), (w_out_x, outer_w_ys[i + 1]),
            thickness=0.42, z_bot=z_gnd, z_spring=z_spring, arch_rise=arch_rise,
            z_top0=ow_tops[i], z_top1=ow_tops[i + 1],
            has_dwarf_wall=True,
            broken_end=(i == 0),
        )
    # Outer North ruined arcade wall (stepping organically down to east ruin)
    on_tops = [4.06, 4.12, 4.05, 3.85, 3.50, 2.95]
    for i in range(5):
        add_arcade_bay(
            (outer_n_xs[i], n_out_y), (outer_n_xs[i + 1], n_out_y),
            thickness=0.42, z_bot=z_gnd, z_spring=z_spring, arch_rise=arch_rise,
            z_top0=on_tops[i], z_top1=on_tops[i + 1],
            has_dwarf_wall=True,
            broken_end=(i == 4),
        )

    # Stepped External Gothic Buttresses along outer West & North walls
    for wy in (-1.35, 0.15, 1.65, 3.22):
        bm_add_chamfer_box(bms["stone_dk"], Vector((w_out_x - 0.24, wy, z_gnd + 0.72)), (0.34, 0.38, 1.44), bevel=0.018)
        bm_add_chamfer_box(bms["stone"], Vector((w_out_x - 0.18, wy, z_gnd + 2.02)), (0.24, 0.34, 1.25), bevel=0.016)
        bm_add_chamfer_box(bms["stone_lt"], Vector((w_out_x - 0.20, wy, z_gnd + 1.44)), (0.36, 0.42, 0.10), rot_deg(0, -16, 0), bevel=0.012)
    for nx_p in (-2.25, -0.75, 0.75, 2.25):
        bm_add_chamfer_box(bms["stone_dk"], Vector((nx_p, n_out_y + 0.24, z_gnd + 0.72)), (0.38, 0.34, 1.44), bevel=0.018)
        bm_add_chamfer_box(bms["stone"], Vector((nx_p, n_out_y + 0.18, z_gnd + 2.02)), (0.34, 0.24, 1.25), bevel=0.016)
        bm_add_chamfer_box(bms["stone_lt"], Vector((nx_p, n_out_y + 0.20, z_gnd + 1.44)), (0.42, 0.36, 0.10), rot_deg(16, 0, 0), bevel=0.012)

    # 4. Dramatic Open Transverse Pointed Vault Arches Bridging the Cloister Walkway (concept_v2_09a!)
    def add_transverse_vault_rib(p_a, p_b, z_sp, rise_h, broken=False):
        pa = Vector((p_a[0], p_a[1], 0.0))
        pb = Vector((p_b[0], p_b[1], 0.0))
        mid = (pa + pb) * 0.5
        u = (pb - pa).normalized()
        hw = (pb - pa).length * 0.5 - 0.18
        pts = pointed_arch_curve_pts(hw, rise_h, segs_per_side=6)
        n = Vector((-u.y, u.x, 0.0))
        for i in range(len(pts) - 1):
            if broken and i in (5, 6, 7):
                continue  # dramatic broken center rib!
            u0, dz0 = pts[i]
            u1, dz1 = pts[i + 1]
            v0 = mid + u * u0 + Vector((0, 0, z_sp + dz0))
            v1 = mid + u * u1 + Vector((0, 0, z_sp + dz1))
            bm_add_beam_between(bms["stone_lt"], v0, v1, 0.24, 0.22, up_hint=Vector((0, 0, 1)), bevel=0.014)

    # Transverse ribs across West corridor & North corridor
    add_transverse_vault_rib((w_out_x, -1.35), (w_in_x, -1.35), z_spring + 0.05, 0.96, broken=True)
    add_transverse_vault_rib((w_out_x,  0.15), (w_in_x,  0.15), z_spring + 0.05, 0.96, broken=False)
    add_transverse_vault_rib((w_out_x,  1.65), (w_in_x,  1.65), z_spring + 0.05, 0.96, broken=False)
    add_transverse_vault_rib((-2.25, n_in_y), (-2.25, n_out_y), z_spring + 0.05, 0.96, broken=False)
    add_transverse_vault_rib((-0.75, n_in_y), (-0.75, n_out_y), z_spring + 0.05, 0.96, broken=False)
    add_transverse_vault_rib(( 0.75, n_in_y), ( 0.75, n_out_y), z_spring + 0.05, 0.96, broken=False)
    add_transverse_vault_rib(( 2.25, n_in_y), ( 2.25, n_out_y), z_spring + 0.05, 0.96, broken=True)

    # 5. Crisp Low-Walled 4-Quadrant Sunken Monastery Herb & Wildflower Garden (Inner Courtyard!)
    # Centered around (+0.78, -0.92), spanning X: -1.45..+3.02, Y: -2.92..+1.08
    gcx, gcy = 0.78, -0.92
    bed_w, bed_d = 1.62, 1.38
    path_w = 0.62
    curb_h = 0.24
    curb_t = 0.14

    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bx = gcx + sx * (path_w * 0.5 + bed_w * 0.5)
            by = gcy + sy * (path_w * 0.5 + bed_d * 0.5)
            # Rich dark herb soil bed inside the low limestone curb
            bm_add_chamfer_box(bms["soil"], Vector((bx, by, z_gnd + curb_h * 0.42)), (bed_w - curb_t * 1.4, bed_d - curb_t * 1.4, curb_h * 0.76), bevel=0.015)
            # 4 crisp bevelled limestone curb walls enclosing each rectangular herb bed
            bm_add_chamfer_box(bms["stone_lt"], Vector((bx, by - bed_d * 0.5 + curb_t * 0.5, z_gnd + curb_h * 0.5)), (bed_w, curb_t, curb_h), bevel=0.014)
            bm_add_chamfer_box(bms["stone_lt"], Vector((bx, by + bed_d * 0.5 - curb_t * 0.5, z_gnd + curb_h * 0.5)), (bed_w, curb_t, curb_h), bevel=0.014)
            bm_add_chamfer_box(bms["stone"], Vector((bx - bed_w * 0.5 + curb_t * 0.5, by, z_gnd + curb_h * 0.5)), (curb_t, bed_d - curb_t * 1.8, curb_h), bevel=0.014)
            bm_add_chamfer_box(bms["stone"], Vector((bx + bed_w * 0.5 - curb_t * 0.5, by, z_gnd + curb_h * 0.5)), (curb_t, bed_d - curb_t * 1.8, curb_h), bevel=0.014)

            # Lush monastery herb tufts & wildflowers planted in neat medieval rows inside each bed!
            soil_top = z_gnd + curb_h * 0.78
            for rx in (-0.42, 0.0, 0.42):
                for ry in (-0.34, 0.0, 0.34):
                    px = bx + rx + rng.uniform(-0.08, 0.08)
                    py = by + ry + rng.uniform(-0.06, 0.06)
                    h_rad = rng.uniform(0.12, 0.18)
                    bm_h = bms["herb"] if ((int((rx + 1) * 3) + int((ry + 1) * 3)) % 2 == 0) else bms["ivy_b"]
                    bm_add_sphere(bm_h, Vector((px, py, soil_top + h_rad * 0.48)), h_rad, segs=6, rings=4, scale=(1.15, 1.05, 0.72), rot_mat3=rot_deg(0, 0, rng.uniform(0, 180)))
                    # Wildflower blossoms (lavender purple in 2 quadrants, golden marigold in 2 quadrants)
                    if rng.random() < 0.75:
                        fl_bm = bms["flower_p"] if ((sx * sy) > 0) else bms["flower_y"]
                        for _ in range(2):
                            fx = px + rng.uniform(-0.09, 0.09)
                            fy = py + rng.uniform(-0.09, 0.09)
                            bm_add_sphere(fl_bm, Vector((fx, fy, soil_top + h_rad * 0.88 + rng.uniform(0.0, 0.05))), rng.uniform(0.042, 0.062), segs=5, rings=4, scale=(1.0, 1.0, 1.25))

    # Central low carved octagonal stone monastery well-plinth / sundial pedestal at garden cross-path center
    bm_add_oct_prism(bms["stone_dk"], (gcx, gcy), z_gnd, z_gnd + 0.14, 0.34, 0.30, sides=8)
    bm_add_oct_prism(bms["stone"], (gcx, gcy), z_gnd + 0.14, z_gnd + 0.56, 0.18, 0.16, sides=8)
    bm_add_oct_prism(bms["stone_lt"], (gcx, gcy), z_gnd + 0.56, z_gnd + 0.66, 0.25, 0.27, sides=8)

    # 6. Lush Creeping Ivy Cascading over the Ruined Gothic Arches & Broken Wall Tops!
    ivy_trails = [
        # West outer wall top draping down arches
        [Vector((w_out_x + 0.22, -2.50, 3.55)), Vector((w_out_x + 0.24, -1.65, 3.85)), Vector((w_out_x + 0.25, -0.85, 3.25)), Vector((w_out_x + 0.24, -0.45, 2.35))],
        [Vector((w_out_x - 0.24, -0.55, 4.02)), Vector((w_out_x - 0.25, 0.25, 4.10)), Vector((w_out_x - 0.24, 0.95, 3.45)), Vector((w_out_x - 0.22, 1.35, 2.55))],
        # West inner arcade ivy waterfall
        [Vector((w_in_x + 0.21, -2.25, 3.48)), Vector((w_in_x + 0.22, -1.38, 3.72)), Vector((w_in_x + 0.22, -1.32, 2.55)), Vector((w_in_x + 0.22, -1.35, 1.45))],
        [Vector((w_in_x + 0.21, 0.55, 3.88)), Vector((w_in_x + 0.22, 1.45, 3.92)), Vector((w_in_x + 0.21, 1.65, 3.15)), Vector((w_in_x + 0.21, 1.65, 2.15))],
        # North inner arcade ivy cascade
        [Vector((-1.55, n_in_y - 0.21, 3.90)), Vector((-0.65, n_in_y - 0.22, 3.85)), Vector((0.25, n_in_y - 0.22, 3.62)), Vector((0.75, n_in_y - 0.22, 2.65))],
        [Vector((1.65, n_in_y - 0.21, 3.68)), Vector((2.35, n_in_y - 0.22, 3.45)), Vector((2.95, n_in_y - 0.22, 2.75))],
        # North outer wall top ivy
        [Vector((-2.65, n_out_y - 0.22, 4.10)), Vector((-1.45, n_out_y - 0.24, 4.06)), Vector((-0.45, n_out_y - 0.24, 3.65)), Vector((0.55, n_out_y - 0.23, 3.88))],
        [Vector((1.85, n_out_y - 0.22, 3.55)), Vector((2.85, n_out_y - 0.22, 3.18)), Vector((3.45, n_out_y - 0.22, 2.45))],
    ]
    for trail in ivy_trails:
        bm_add_ivy_drape(bms["vine"], bms["ivy_a"], bms["ivy_b"], trail, rng, leaf_scale=1.35, vine_r=0.028, spacing=0.28)

    # Fallen broken limestone rubble blocks near the ruined SW and NE ends
    rubble_spots = [
        (-2.65, -3.12, 0.28, 0.22, 0.18), (-3.35, -3.18, 0.34, 0.24, 0.22),
        (-1.72, -3.10, 0.24, 0.19, 0.16), (3.65, 1.25, 0.30, 0.22, 0.20),
        (3.82, 2.45, 0.32, 0.26, 0.22), (3.42, 2.95, 0.26, 0.20, 0.18),
    ]
    for rx, ry, rw, rd, rh in rubble_spots:
        bm_add_chamfer_box(bms["stone_dk"], Vector((rx, ry, z_gnd + rh * 0.44)), (rw, rd, rh), rot_deg(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 180)), bevel=0.022)

    objs = finalize_bmesh_dict("AbbC", bms, mats, smooth_set={"vine"})
    export_and_verify_terrain("kit_abbey_cloister_arcade", objs, mobile_target_tris=8500)


# ===========================================================================
# 4. kit_abbey_rose_window_wall — Soaring Ruined Gothic Rose-Window Gable Altar Wall
#    Dimensions: 6.8u wide X, 3.8u deep Y, 5.8u tall (ref: concept_v2_09a)
# ===========================================================================

def build_kit_abbey_rose_window_wall():
    clear_scene()
    rng = random.Random(504)

    mats = {
        "stone": make_pbr_mat("AbbR_Stone", "#aea89b", roughness=0.86, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("AbbR_StoneDk", "#868176", roughness=0.88, mobile_mat_type=0),
        "stone_lt": make_pbr_mat("AbbR_StoneLt", "#c4beb1", roughness=0.83, mobile_mat_type=0),
        "tracery": make_pbr_mat("AbbR_Tracery", "#cec8ba", roughness=0.81, mobile_mat_type=0),
        "moss_st": make_pbr_mat("AbbR_MossStone", "#6b755d", roughness=0.88, mobile_mat_type=0),
        "vine": make_pbr_mat("AbbR_Vine", "#463928", roughness=0.86, mobile_mat_type=0),
        "ivy_a": make_pbr_mat("AbbR_IvyA", "#3d592c", roughness=0.82, mobile_mat_type=0),
        "ivy_b": make_pbr_mat("AbbR_IvyB", "#56743a", roughness=0.82, mobile_mat_type=0),
        "wood": make_pbr_mat("AbbR_ChestWood", "#5d3e24", roughness=0.80, mobile_mat_type=0),
        "gold": make_pbr_mat("AbbR_Gold", "#c89c3a", metallic=0.82, roughness=0.34, mobile_mat_type=1),
        "wax": make_pbr_mat("AbbR_Wax", "#e6dcc2", roughness=0.72, mobile_mat_type=0),
        "flame": make_pbr_mat("AbbR_Flame", "#ffbc42", roughness=0.25, emission_hex="#ff9a20", emission_strength=2.8, mobile_mat_type=3),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Stepped 3-Tier Weathered Stone Sanctuary Dais with Wide Ceremonial Front Steps (-Y)
    # Tier 1: Z = 0.00..0.32 (6.76u x 3.55u)
    # Tier 2: Z = 0.32..0.64 (6.16u x 2.95u)
    # Tier 3: Z = 0.64..0.96 (5.56u x 2.32u)
    z1, z2, z3 = 0.32, 0.64, 0.96
    bm_add_flagstone_pad(bms["stone"], bms["stone_dk"], bms["moss_st"], -3.38, 3.38, -1.68, 1.88, 0.0, z1, nx=9, ny=5, rng=rng, inset=0.025)
    bm_add_flagstone_pad(bms["stone_lt"], bms["stone"], bms["stone_dk"], -3.08, 3.08, -1.12, 1.82, z1 - 0.02, z2, nx=8, ny=4, rng=rng, inset=0.025)
    bm_add_flagstone_pad(bms["stone_lt"], bms["stone"], bms["stone_dk"], -2.78, 2.78, -0.56, 1.76, z2 - 0.02, z3, nx=7, ny=4, rng=rng, inset=0.025)

    # Wide Ceremonial Front Steps (-Y center, X: -1.42..+1.42) descending cleanly from Z=0.96 to Z=0.0
    step_w = 2.84
    steps = [
        (-1.82, 0.16, 0.34),
        (-1.46, 0.32, 0.38),
        (-1.14, 0.48, 0.38),
        (-0.84, 0.64, 0.36),
        (-0.58, 0.80, 0.34),
    ]
    for sy, sz_top, sd in steps:
        bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, sy, sz_top * 0.5)), (step_w, sd, sz_top), bevel=0.016)
    # Chunky stepped stone cheek walls flanking the front steps
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bms["stone_dk"], Vector((sx * 1.56, -1.58, 0.24)), (0.30, 0.62, 0.48), bevel=0.018)
        bm_add_chamfer_box(bms["stone"], Vector((sx * 1.56, -1.04, 0.42)), (0.30, 0.58, 0.84), bevel=0.018)
        bm_add_chamfer_box(bms["stone_lt"], Vector((sx * 1.56, -1.58, 0.50)), (0.36, 0.66, 0.08), bevel=0.014)
        bm_add_chamfer_box(bms["stone_lt"], Vector((sx * 1.56, -1.04, 0.86)), (0.36, 0.62, 0.08), bevel=0.014)

    # 2. Carved Gothic Stone Altar Table on Tier 3 (centered at X=0.0, Y=+0.26, Z=0.96)
    alt_y = 0.24
    # Altar footpace step
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, alt_y, z3 + 0.07)), (1.96, 1.08, 0.14), bevel=0.016)
    # Carved stone altar pedestal body
    bm_add_chamfer_box(bms["stone"], Vector((0.0, alt_y, z3 + 0.48)), (1.52, 0.72, 0.72), bevel=0.018)
    # 3 recessed Gothic blind-arcade panel ribs on front face of altar (-Y)
    for ax in (-0.54, -0.18, 0.18, 0.54):
        bm_add_chamfer_box(bms["stone_lt"], Vector((ax, alt_y - 0.37, z3 + 0.48)), (0.08, 0.06, 0.62), bevel=0.010)
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, alt_y - 0.37, z3 + 0.76)), (1.42, 0.06, 0.08), bevel=0.010)
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, alt_y - 0.37, z3 + 0.19)), (1.42, 0.06, 0.08), bevel=0.010)
    # Projecting moulded mensa altar tabletop slab (top at Z = 1.92)
    bm_add_chamfer_box(bms["tracery"], Vector((0.0, alt_y, z3 + 0.89)), (1.72, 0.90, 0.12), bevel=0.020)

    # Votive beeswax candles with warm amber flames on the altar + small gilded abbey reliquary chest on Tier 3 right (concept_v2_09a!)
    for cx_c, cy_c, ch in [(-0.62, alt_y - 0.18, 0.18), (-0.52, alt_y - 0.10, 0.12), (0.60, alt_y - 0.15, 0.16)]:
        bm_add_cyl_between(bms["wax"], Vector((cx_c, cy_c, z3 + 0.94)), Vector((cx_c, cy_c, z3 + 0.94 + ch)), 0.032, 0.028, segs=8)
        bm_add_sphere(bms["flame"], Vector((cx_c, cy_c, z3 + 0.94 + ch + 0.045)), 0.028, segs=7, rings=5, scale=(0.75, 0.75, 1.55))

    # Gilded abbey reliquary chest resting on Tier 2/3 right step (like the golden chest in concept_v2_09a!)
    ch_x, ch_y, ch_z = 1.66, -0.05, z3
    bm_add_chamfer_box(bms["wood"], Vector((ch_x, ch_y, ch_z + 0.16)), (0.64, 0.40, 0.32), rot_deg(0, 0, -10), bevel=0.014)
    # Domed chest lid
    lid_rot = rot_deg(0, 0, -10)
    bm_add_cyl_between(
        bms["wood"],
        Vector((ch_x, ch_y, ch_z + 0.31)) + lid_rot @ Vector((-0.31, 0, 0)),
        Vector((ch_x, ch_y, ch_z + 0.31)) + lid_rot @ Vector(( 0.31, 0, 0)),
        0.195, 0.195, segs=10,
    )
    # Gold lock plate & banding straps
    for sx in (-0.22, 0.0, 0.22):
        bm_add_chamfer_box(bms["gold"], Vector((ch_x, ch_y, ch_z + 0.22)) + lid_rot @ Vector((sx, 0, 0)), (0.048, 0.43, 0.44), lid_rot, bevel=0.006)
    bm_add_chamfer_box(bms["gold"], Vector((ch_x, ch_y, ch_z + 0.26)) + lid_rot @ Vector((0, -0.21, 0)), (0.12, 0.04, 0.11), lid_rot, bevel=0.006)

    # 3. Soaring Ruined Gothic Limestone Gable End Wall (Y = +1.36, thick = 0.56, X = -3.05..+3.05, Peak Z = 5.78!)
    wall_y = 1.36
    wall_t = 0.56
    z_sill = 1.72
    # Solid lower dado stone wall beneath all windows (Z = z3..z_sill)
    bm_add_chamfer_box(bms["stone"], Vector((0.0, wall_y, 0.5 * (z3 + z_sill))), (6.10, wall_t, z_sill - z3), bevel=0.016)
    # Moulded stone string-course window sill ledge running across wall at z_sill
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, wall_y, z_sill + 0.04)), (6.24, wall_t + 0.12, 0.10), bevel=0.018)

    # Central Grand Rose-Window Gothic Pierced Opening: X in [-1.18, +1.18], Z from z_sill+0.08 to crown Z=5.12!
    # Piers flanking central grand window:
    #   Inner piers: X in [-1.62, -1.18] and [+1.18, +1.62], rising up to the gable slope!
    #   Flanking narrow lancet windows: X in [-2.34, -1.62] (center -1.98, hw=0.36) and [+1.62, +2.34] (center +1.98, hw=0.36)
    #   Outer corner piers: X in [-3.05, -2.34] and [+2.34, +3.05]

    # Exact gable roofline height function z_gable(x): steep Gothic gable peaking at Z=5.68 at x=0, sloping down to ~3.0 at x=±3.05
    def z_gable_profile(x_val):
        ax = abs(x_val)
        z_raw = 5.66 - ax * 0.88
        # Organic ruined jagged crumble on the outer shoulders
        if ax > 2.35:
            z_raw -= (ax - 2.35) * 0.42
        return max(2.45, z_raw)

    # Central grand pointed arch spandrel (X in [-1.18, +1.18], spring at Z=3.78, rise=1.34 -> crown at Z=5.12!)
    rose_hw = 1.18
    rose_spring = 3.78
    rose_rise = 1.34
    bm_add_pointed_arch_spandrel(
        bms["stone"],
        bms["stone_lt"],
        (0.0, wall_y),
        Vector((1, 0, 0)),
        wall_t,
        rose_spring,
        z_gable_profile,
        rose_hw,
        rose_rise,
        segs_per_side=8,
        trim_proud=0.055,
        trim_width=0.15,
    )

    # Inner piers flanking the grand rose window (X = ±1.40, width 0.44, from z_sill up to gable slope)
    for sx in (-1.0, 1.0):
        px = sx * 1.40
        zt_in = z_gable_profile(1.22)
        zt_out = z_gable_profile(1.62)
        zt_mid = 0.5 * (zt_in + zt_out)
        bm_add_chamfer_box(bms["stone"], Vector((px, wall_y, 0.5 * (z_sill + zt_mid))), (0.46, wall_t, zt_mid - z_sill), bevel=0.012)
        # Moulded Gothic jamb colonnettes framing the rose-window opening
        bm_add_oct_prism(bms["stone_lt"], (sx * (rose_hw + 0.04), wall_y - wall_t * 0.42), z_sill + 0.06, rose_spring, 0.085, 0.085, sides=8)
        bm_add_oct_prism(bms["stone_lt"], (sx * (rose_hw + 0.04), wall_y + wall_t * 0.42), z_sill + 0.06, rose_spring, 0.085, 0.085, sides=8)

    # Flanking narrow pointed Lancet Windows (centered at X = ±1.98, hw = 0.36, spring = 2.98, rise = 0.52 -> crown = 3.50)
    for sx in (-1.0, 1.0):
        lx = sx * 1.98
        bm_add_pointed_arch_spandrel(
            bms["stone"],
            bms["stone_lt"],
            (lx, wall_y),
            Vector((1, 0, 0)),
            wall_t,
            2.98,
            lambda u_val, cx_l=lx: z_gable_profile(cx_l + u_val),
            0.36,
            0.52,
            segs_per_side=5,
            trim_proud=0.036,
            trim_width=0.095,
        )
        # Outer corner stone piers (X = ±2.70, width 0.72, organically ruined height)
        ox = sx * 2.70
        z_out_top = 3.35 if sx > 0 else 3.05
        bm_add_chamfer_box(bms["stone"], Vector((ox, wall_y, 0.5 * (z_sill + z_out_top))), (0.72, wall_t, z_out_top - z_sill), bevel=0.014)

    # 4. BREATHTAKING INTACT STONE RADIAL TRACERY ROSE WINDOW + TRIPLE LANCET MULLIONS!
    # Positioned inside the central pointed opening (X in [-1.18, +1.18], Y = wall_y)
    rose_cz = 4.02
    rose_r_out = 0.94
    rose_r_mid = 0.78
    rose_r_hub = 0.22
    trac_t = 0.24

    # Outer concentric moulded Gothic Rose Window stone ring
    bm_add_annulus_ring(bms["tracery"], Vector((0.0, wall_y, rose_cz)), Vector((0, 1, 0)), Vector((1, 0, 0)), rose_r_out - 0.10, rose_r_out + 0.04, trac_t + 0.05, segs=24)
    # Inner oculus hub ring + central carved stone boss
    bm_add_annulus_ring(bms["tracery"], Vector((0.0, wall_y, rose_cz)), Vector((0, 1, 0)), Vector((1, 0, 0)), rose_r_hub - 0.06, rose_r_hub + 0.04, trac_t + 0.04, segs=16)
    bm_add_cyl_between(bms["stone_lt"], Vector((0.0, wall_y - 0.14, rose_cz)), Vector((0.0, wall_y + 0.14, rose_cz)), 0.095, 0.095, segs=10)

    # 12 Crisp Radial Gothic Stone Spokes + Petal Cusp Arches around the Rose Wheel!
    n_spokes = 12
    for k in range(n_spokes):
        a = 2.0 * math.pi * k / n_spokes
        p_in = Vector((math.cos(a) * rose_r_hub, wall_y, rose_cz + math.sin(a) * rose_r_hub))
        p_out = Vector((math.cos(a) * (rose_r_out - 0.04), wall_y, rose_cz + math.sin(a) * (rose_r_out - 0.04)))
        bm_add_beam_between(bms["tracery"], p_in, p_out, 0.056, trac_t * 0.76, up_hint=Vector((0, 1, 0)), bevel=0.006)

        # Gothic trefoil petal cusp arch linking spoke k to spoke k+1 near the outer rim!
        a_next = 2.0 * math.pi * (k + 1) / n_spokes
        a_mid = 0.5 * (a + a_next)
        p_a = Vector((math.cos(a) * rose_r_mid, wall_y, rose_cz + math.sin(a) * rose_r_mid))
        p_m = Vector((math.cos(a_mid) * (rose_r_out - 0.07), wall_y, rose_cz + math.sin(a_mid) * (rose_r_out - 0.07)))
        p_b = Vector((math.cos(a_next) * rose_r_mid, wall_y, rose_cz + math.sin(a_next) * rose_r_mid))
        bm_add_beam_between(bms["tracery"], p_a, p_m, 0.048, trac_t * 0.72, up_hint=Vector((0, 1, 0)), bevel=0.005)
        bm_add_beam_between(bms["tracery"], p_m, p_b, 0.048, trac_t * 0.72, up_hint=Vector((0, 1, 0)), bevel=0.005)

    # Small upper spandrel trefoil ring perched above the Rose Window inside the pointed apex (Z = 4.94)
    bm_add_annulus_ring(bms["tracery"], Vector((0.0, wall_y, 4.92)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.06, 0.14, trac_t * 0.85, segs=12)
    # Stone bridge struts locking the Rose Window firmly to the outer Gothic arch jambs (zero floating!)
    for a_lock in (math.radians(15), math.radians(165), math.radians(200), math.radians(340)):
        p_r = Vector((math.cos(a_lock) * rose_r_out, wall_y, rose_cz + math.sin(a_lock) * rose_r_out))
        p_j = Vector((math.copysign(rose_hw + 0.04, math.cos(a_lock)), wall_y, p_r.z))
        bm_add_beam_between(bms["tracery"], p_r, p_j, 0.095, trac_t * 0.90, up_hint=Vector((0, 1, 0)), bevel=0.008)

    # Horizontal stone transom bar beneath the Rose Window (Z = 3.04) + Triple Tall Lancet Mullions (Z = z_sill..3.04)!
    z_transom = 3.04
    bm_add_chamfer_box(bms["tracery"], Vector((0.0, wall_y, z_transom)), (rose_hw * 2.04, trac_t + 0.04, 0.11), bevel=0.012)
    # 2 vertical slender stone mullions dividing the lower opening into 3 tall Gothic lancets
    for mx in (-0.39, 0.39):
        bm_add_oct_prism(bms["tracery"], (mx, wall_y), z_sill + 0.04, z_transom + 0.14, 0.065, 0.065, sides=8)
    # Pointed lancet sub-arches inside each of the 3 lower lancet lights
    for lx_c in (-0.78, 0.0, 0.78):
        l_pts = pointed_arch_curve_pts(0.37, 0.36, segs_per_side=4)
        for i in range(len(l_pts) - 1):
            u0, dz0 = l_pts[i]
            u1, dz1 = l_pts[i + 1]
            bm_add_beam_between(
                bms["tracery"],
                Vector((lx_c + u0, wall_y, 2.66 + dz0)),
                Vector((lx_c + u1, wall_y, 2.66 + dz1)),
                0.065, trac_t * 0.80, up_hint=Vector((0, 1, 0)), bevel=0.006,
            )

    # 5. Sleek Sloped Gothic Gable Coping with Organically Crumbled Ruined Crown, Heavy Buttresses & Ruined Return Walls
    # Continuous sloped Gothic limestone gable verge coping along both diagonal roof pitches (matching concept_v2_09a!)
    p_apex = Vector((0.0, wall_y, 5.70))
    p_left_eave = Vector((-2.42, wall_y, 3.55))
    p_right_eave = Vector((2.46, wall_y, 3.52))
    bm_add_beam_between(bms["stone_lt"], p_left_eave, p_apex + Vector((-0.08, 0, -0.05)), wall_t + 0.10, 0.18, up_hint=Vector((0, 0, 1)), bevel=0.018)
    bm_add_beam_between(bms["stone_lt"], p_right_eave, p_apex + Vector((0.08, 0, -0.05)), wall_t + 0.10, 0.18, up_hint=Vector((0, 0, 1)), bevel=0.018)
    # Carved broken stone apex finial saddle block + organic weathered ruin chunks on the outer shoulders
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, wall_y, 5.72)), (0.48, wall_t + 0.12, 0.22), bevel=0.022)
    bm_add_chamfer_box(bms["stone"], Vector((0.0, wall_y, 5.84)), (0.24, 0.28, 0.14), bevel=0.018)
    for gx, gz, gw, gh, mk in [
        (-2.82, 3.12, 0.44, 0.18, "moss_st"), (-2.55, 3.36, 0.38, 0.18, "stone"),
        ( 2.84, 3.38, 0.46, 0.18, "stone_lt"), ( 2.58, 3.48, 0.36, 0.16, "moss_st"),
        (-1.18, 4.68, 0.34, 0.12, "moss_st"), ( 1.24, 4.62, 0.34, 0.12, "stone"),
    ]:
        bm_add_chamfer_box(bms[mk], Vector((gx, wall_y, gz)), (gw, wall_t + 0.06, gh), bevel=0.016)

    # Heavy stepped Gothic buttresses flanking the central gable bay & outer corners
    for sx in (-1.0, 1.0):
        for bx, h_bot, h_top in [(sx * 1.44, 2.60, 4.28), (sx * 2.94, 2.25, 3.30)]:
            # Rear buttress projection (+Y) & subtle front pilaster (-Y)
            bm_add_chamfer_box(bms["stone_dk"], Vector((bx, wall_y + 0.36, 0.5 * (z3 + h_bot))), (0.42, 0.38, h_bot - z3), bevel=0.018)
            bm_add_chamfer_box(bms["stone"], Vector((bx, wall_y + 0.28, 0.5 * (h_bot + h_top))), (0.36, 0.26, h_top - h_bot), bevel=0.016)
            bm_add_chamfer_box(bms["stone_lt"], Vector((bx, wall_y + 0.32, h_bot)), (0.46, 0.44, 0.11), rot_deg(18, 0, 0), bevel=0.012)
            bm_add_chamfer_box(bms["stone_lt"], Vector((bx, wall_y - 0.31, 0.5 * (z3 + h_bot - 0.15))), (0.32, 0.16, h_bot - z3 - 0.15), bevel=0.014)

    # Ruined side sanctuary return walls stepping down forward along X = ±2.82 (framing the altar dais just like concept_v2_09a!)
    for sx in (-1.0, 1.0):
        rx = sx * 2.84
        segs_ret = [
            (0.86, 0.72, 2.72 if sx > 0 else 2.52),
            (0.18, 0.68, 2.08 if sx > 0 else 1.88),
            (-0.46, 0.64, 1.46 if sx > 0 else 1.32),
            (-1.04, 0.56, 0.96),
        ]
        for ry, rd, r_top in segs_ret:
            z_base_r = z3 if ry > -0.5 else z2
            if r_top > z_base_r + 0.12:
                bm_add_chamfer_box(bms["stone"], Vector((rx, ry, 0.5 * (z_base_r + r_top))), (0.44, rd, r_top - z_base_r), bevel=0.018)
                bm_add_chamfer_box(bms["stone_lt"], Vector((rx, ry, r_top + 0.06)), (0.48, rd * 0.92, 0.12), bevel=0.016)

    # 6. Creeping Ivy Vines & Fallen Ruin Stones
    ivy_paths = [
        [Vector((-2.72, wall_y - 0.30, 3.25)), Vector((-2.35, wall_y - 0.30, 3.45)), Vector((-1.95, wall_y - 0.30, 3.72)), Vector((-1.48, wall_y - 0.30, 4.18))],
        [Vector((2.76, wall_y - 0.30, 3.18)), Vector((2.68, 0.72, 2.75)), Vector((2.66, 0.12, 2.15)), Vector((2.66, -0.45, 1.55))],
        [Vector((-2.64, 0.85, 2.55)), Vector((-2.64, 0.15, 1.92)), Vector((-2.66, -0.52, 1.38))],
        [Vector((1.36, wall_y + 0.32, 4.35)), Vector((1.75, wall_y + 0.32, 3.85)), Vector((2.25, wall_y + 0.32, 3.25))],
    ]
    for path in ivy_paths:
        bm_add_ivy_drape(bms["vine"], bms["ivy_a"], bms["ivy_b"], path, rng, leaf_scale=1.18, vine_r=0.025, spacing=0.25)

    for rx, ry, rz, rw, rd, rh in [
        (-2.96, -1.42, z1, 0.34, 0.24, 0.22), (-2.42, -1.52, z1, 0.26, 0.22, 0.16),
        ( 2.92, -1.36, z1, 0.32, 0.26, 0.20), ( 2.38, -1.50, z1, 0.24, 0.20, 0.15),
    ]:
        bm_add_chamfer_box(bms["stone_dk"], Vector((rx, ry, rz + rh * 0.42)), (rw, rd, rh), rot_deg(rng.uniform(-6, 6), rng.uniform(-6, 6), rng.uniform(0, 180)), bevel=0.020)

    objs = finalize_bmesh_dict("AbbR", bms, mats, smooth_set={"vine", "flame"})
    export_and_verify_terrain("kit_abbey_rose_window_wall", objs, mobile_target_tris=8500)


# ===========================================================================
# 5. kit_iron_cemetery_fence — Mossy Ashlar Stone Plinth, Twin Lantern Piers & Wrought-Iron Spears
#    Dimensions: 4.2u wide X, 0.65u deep Y, 1.75u tall (ref: concept_v2_09b)
# ===========================================================================

def build_kit_iron_cemetery_fence():
    clear_scene()
    rng = random.Random(505)

    mats = {
        "stone": make_pbr_mat("CemF_Stone", "#84878c", roughness=0.86, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("CemF_StoneDk", "#666a70", roughness=0.88, mobile_mat_type=0),
        "stone_lt": make_pbr_mat("CemF_StoneLt", "#9ea2a6", roughness=0.84, mobile_mat_type=0),
        "moss": make_pbr_mat("CemF_Moss", "#4b5e39", roughness=0.86, mobile_mat_type=0),
        "iron": make_pbr_mat("CemF_Iron", "#202329", metallic=0.82, roughness=0.38, mobile_mat_type=1),
        "glow": make_pbr_mat("CemF_Glow", "#ffbc44", roughness=0.25, emission_hex="#ff9a20", emission_strength=2.9, mobile_mat_type=3),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Grounded Mossy Ashlar Stone Curb Wall (X: -2.08..+2.08, Y: -0.32..+0.32, Z: 0.0..0.52)
    bm_add_chamfer_box(bms["stone_dk"], Vector((0.0, 0.0, 0.075)), (4.16, 0.58, 0.15), bevel=0.018)
    # 2 staggered courses of individual chamfered ashlar curb blocks between end piers (X in [-1.52, +1.52])
    n_blocks = 7
    blk_w = 3.06 / float(n_blocks)
    for row in range(2):
        rz = 0.21 + row * 0.155
        shift = (blk_w * 0.35) if (row == 1) else 0.0
        for i in range(n_blocks):
            bx = -1.53 + (i + 0.5) * blk_w + (shift if i < n_blocks - 1 else 0.0)
            bx = max(-1.42, min(1.42, bx))
            bw = blk_w * 0.94
            bm_b = bms["stone"] if ((i + row) % 2 == 0) else bms["stone_dk"]
            bm_add_chamfer_box(bm_b, Vector((bx, rng.uniform(-0.006, 0.006), rz)), (bw, 0.42, 0.148), bevel=0.016)
    # Projecting bevelled stone coping slabs topping the curb wall (Z = 0.44..0.52)
    for i in range(5):
        cx = -1.52 + (i + 0.5) * (3.04 / 5.0)
        bm_add_chamfer_box(bms["stone_lt"], Vector((cx, 0.0, 0.48)), (0.585, 0.50, 0.085), bevel=0.016)

    # 2. Twin Square Carved Gothic Stone End-Piers (at X = -1.80 and X = +1.80, Z = 0.0..1.24)
    for sx in (-1.0, 1.0):
        px = sx * 1.80
        # Stepped base plinth
        bm_add_chamfer_box(bms["stone_dk"], Vector((px, 0.0, 0.12)), (0.64, 0.64, 0.24), bevel=0.018)
        bm_add_chamfer_box(bms["stone"], Vector((px, 0.0, 0.27)), (0.56, 0.56, 0.08), bevel=0.015)
        # Main carved pier shaft (Z = 0.30..1.08)
        bm_add_chamfer_box(bms["stone"], Vector((px, 0.0, 0.69)), (0.50, 0.50, 0.78), bevel=0.020)
        # Subtle protruding quoin corner relief stones along shaft
        for ci, cz in enumerate((0.42, 0.60, 0.78, 0.96)):
            for cx_s in (-1.0, 1.0):
                for cy_s in (-1.0, 1.0):
                    qx = px + cx_s * 0.21
                    qy = cy_s * 0.21
                    lx, ly = (0.16, 0.11) if (ci % 2 == 0) else (0.11, 0.16)
                    bm_add_chamfer_box(bms["stone_lt"], Vector((qx, qy, cz)), (lx, ly, 0.14), bevel=0.012)
        # Moulded flared Gothic stone cap (Z = 1.08..1.24)
        bm_add_chamfer_box(bms["stone_lt"], Vector((px, 0.0, 1.12)), (0.58, 0.58, 0.09), bevel=0.016)
        bm_add_chamfer_box(bms["stone_lt"], Vector((px, 0.0, 1.20)), (0.63, 0.63, 0.085), bevel=0.018)

        # 3. Glowing Amber Forged-Iron Grave Lantern perched atop each Stone Pier (Z = 1.24..1.75)
        # Square forged-iron pedestal base
        bm_add_chamfer_box(bms["iron"], Vector((px, 0.0, 1.27)), (0.28, 0.28, 0.06), bevel=0.008)
        # Glowing warm-amber leaded glass lantern core (tapered slightly wider at top)
        bm_add_oct_prism(bms["glow"], (px, 0.0), 1.30, 1.56, 0.092, 0.118, sides=4, rot_z=math.pi * 0.25)
        # 4 slender forged-iron corner lantern mullions framing the glowing glass
        for cx_s in (-1.0, 1.0):
            for cy_s in (-1.0, 1.0):
                bm_add_cyl_between(
                    bms["iron"],
                    Vector((px + cx_s * 0.096, cy_s * 0.096, 1.29)),
                    Vector((px + cx_s * 0.124, cy_s * 0.124, 1.57)),
                    0.016, 0.016, segs=6,
                )
        # Iron top collar + pyramidal sloped iron hood + finial spear reaching Z = 1.75!
        bm_add_chamfer_box(bms["iron"], Vector((px, 0.0, 1.57)), (0.30, 0.30, 0.036), bevel=0.006)
        bm_add_oct_prism(bms["iron"], (px, 0.0), 1.585, 1.69, 0.175, 0.032, sides=4, rot_z=math.pi * 0.25)
        bm_add_cyl_between(bms["iron"], Vector((px, 0.0, 1.68)), Vector((px, 0.0, 1.75)), 0.022, 0.005, segs=6)

    # 4. Dark Forged-Iron Spear-Tipped Cemetery Railings (X: -1.56..+1.56, Z: 0.52..1.48)
    # Bottom, upper-mid, and top horizontal forged-iron rails anchored into both stone piers
    for rz, rh in [(0.62, 0.044), (1.12, 0.038), (1.26, 0.046)]:
        bm_add_chamfer_box(bms["iron"], Vector((0.0, 0.0, rz)), (3.18, 0.054, rh), bevel=0.006)
    # 2 stout intermediate forged-iron vertical support posts at X = ±0.76
    for spx in (-0.76, 0.76):
        bm_add_chamfer_box(bms["iron"], Vector((spx, 0.0, 0.94)), (0.056, 0.056, 0.88), bevel=0.008)
        bm_add_oct_prism(bms["iron"], (spx, 0.0), 1.38, 1.54, 0.042, 0.006, sides=4, rot_z=math.pi * 0.25)

    # 15 evenly spaced vertical forged-iron pickets crowned with sharp diamond spearhead finials!
    n_pickets = 15
    for i in range(n_pickets):
        fx = -1.40 + (2.80 * i / float(n_pickets - 1))
        if abs(abs(fx) - 0.76) < 0.06:
            continue
        is_center = (i == n_pickets // 2)
        p_top = 1.44 if is_center else 1.36
        # Vertical square iron picket rod
        bm_add_chamfer_box(bms["iron"], Vector((fx, 0.0, 0.5 * (0.50 + p_top))), (0.030, 0.030, p_top - 0.50), bevel=0.004)
        # Sculpted forged-iron diamond/fleur spearhead finial!
        bm_add_oct_prism(bms["iron"], (fx, 0.0), p_top - 0.02, p_top + 0.04, 0.018, 0.038, sides=4, rot_z=math.pi * 0.25)
        bm_add_oct_prism(bms["iron"], (fx, 0.0), p_top + 0.04, p_top + (0.17 if is_center else 0.13), 0.038, 0.004, sides=4, rot_z=math.pi * 0.25)
        # Side spear barbs (fleur-de-lis accent)
        bm_add_chamfer_box(bms["iron"], Vector((fx, 0.0, p_top + 0.025)), (0.088, 0.022, 0.024), bevel=0.004)

    # Decorative wrought-iron ring scrolls nestled cleanly between the upper rails (Z = 1.12..1.26)
    for i in range(n_pickets - 1):
        rx = -1.40 + (2.80 * (i + 0.5) / float(n_pickets - 1))
        bm_add_annulus_ring(bms["iron"], Vector((rx, 0.0, 1.19)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.038, 0.062, 0.024, segs=10)

    # 5. Graveyard Moss & Turf Clumps tucked along the Ashlar Curb Base & Pier Shoulders
    moss_spots = [
        (-1.98, -0.26, 0.12, 0.12), (-1.48, -0.25, 0.16, 0.11), (-0.72, 0.25, 0.18, 0.10),
        ( 0.18, -0.24, 0.15, 0.09), ( 1.05, 0.25, 0.17, 0.11), ( 1.62, -0.26, 0.14, 0.11),
        (-1.20, -0.22, 0.49, 0.08), ( 0.85,  0.20, 0.49, 0.09), (-1.62,  0.20, 1.24, 0.07),
    ]
    for mx, my, mz, mr in moss_spots:
        bm_add_sphere(bms["moss"], Vector((mx, my, mz)), mr, segs=7, rings=5, scale=(1.35, 0.85, 0.48), rot_mat3=rot_deg(0, 0, rng.uniform(0, 180)))

    objs = finalize_bmesh_dict("CemF", bms, mats, smooth_set={"glow"})
    export_and_verify_terrain("kit_iron_cemetery_fence", objs, mobile_target_tris=8500)


# ===========================================================================
# 6. kit_ridge_parapet_wall — Crenellated Alpine Stone Battlement Wall, Fire-Brazier & Coven War Banner
#    Dimensions: 4.2u wide X, 1.05u deep Y, 1.65u tall parapet/brazier + tall war banner (ref: concept_v2_10a / 10b)
# ===========================================================================

def build_kit_ridge_parapet_wall():
    clear_scene()
    rng = random.Random(506)

    mats = {
        "stone": make_pbr_mat("RPar_Stone", "#878b90", roughness=0.87, mobile_mat_type=0),
        "stone_dk": make_pbr_mat("RPar_StoneDk", "#686c72", roughness=0.89, mobile_mat_type=0),
        "stone_lt": make_pbr_mat("RPar_StoneLt", "#a4a8ad", roughness=0.84, mobile_mat_type=0),
        "snow_moss": make_pbr_mat("RPar_AlpineFrost", "#cad0d4", roughness=0.88, mobile_mat_type=0),
        "oak": make_pbr_mat("RPar_Oak", "#4a3524", roughness=0.82, mobile_mat_type=0),
        "iron": make_pbr_mat("RPar_Iron", "#22252a", metallic=0.82, roughness=0.38, mobile_mat_type=1),
        "coal": make_pbr_mat("RPar_Embers", "#b82406", roughness=0.58, emission_hex="#d42c04", emission_strength=1.5, mobile_mat_type=3),
        "flame_out": make_pbr_mat("RPar_FlameOut", "#e64a06", roughness=0.30, emission_hex="#f25204", emission_strength=1.8, mobile_mat_type=3),
        "flame_in": make_pbr_mat("RPar_FlameIn", "#ffba1c", roughness=0.24, emission_hex="#ffa812", emission_strength=2.4, mobile_mat_type=3),
        "banner_blk": make_pbr_mat("RPar_BannerBlk", "#1e1f26", roughness=0.86, mobile_mat_type=0),
        "banner_gld": make_pbr_mat("RPar_BannerGld", "#d2a238", metallic=0.72, roughness=0.38, mobile_mat_type=1),
    }
    bms = {k: bmesh.new() for k in mats}

    # 1. Grounded Alpine Summit Flagstone & Battlement Footing Plinth (4.2u x 1.05u, Z = 0.0..0.18)
    z_gnd = 0.18
    bm_add_flagstone_pad(bms["stone"], bms["stone_dk"], bms["stone_dk"], -2.08, 2.08, -0.52, 0.52, 0.0, z_gnd, nx=7, ny=2, rng=rng, inset=0.022)

    # 2. Weathered Limestone Crenellated Parapet Wall (front edge faces -Y; firing walkway behind at +Y!)
    wall_y = -0.16
    wall_t = 0.52
    z_embrasure = 0.88
    z_merlon = 1.32

    # Solid core breastwork wall (Z = z_gnd..z_embrasure)
    bm_add_chamfer_box(bms["stone"], Vector((0.0, wall_y, 0.5 * (z_gnd + z_embrasure))), (4.08, wall_t, z_embrasure - z_gnd), bevel=0.016)
    # Chunky individual staggered ashlar courses protruding proudly on front (-Y) and rear (+Y) faces (zero Z-fighting!)
    for row in range(3):
        rz = z_gnd + 0.12 + row * 0.225
        n_b = 7
        bw = 4.04 / float(n_b)
        for i in range(n_b):
            bx = -2.02 + (i + 0.5) * bw + ((0.14 if (row % 2 == 1) else 0.0) if i < n_b - 1 else 0.0)
            bx = max(-1.82, min(1.82, bx))
            bm_b = bms["stone_lt"] if ((i + row) % 3 == 0) else (bms["stone_dk"] if ((i + row) % 3 == 1) else bms["stone"])
            bm_add_chamfer_box(bm_b, Vector((bx, wall_y, rz)), (bw * 0.90, wall_t + 0.055, 0.195), bevel=0.016)

    # Moulded stone string-course sill capping the embrasures (Z = 0.88..0.94)
    bm_add_chamfer_box(bms["stone_lt"], Vector((0.0, wall_y, z_embrasure + 0.03)), (4.14, wall_t + 0.08, 0.07), bevel=0.014)

    # 4 Stepped Battlement Merlons with Bevelled Coping Slabs (X centers at -1.66, -0.56, +0.56, +1.66)
    merlon_xs = [-1.66, -0.56, 0.56, 1.66]
    merlon_w = 0.72
    for mi, mx in enumerate(merlon_xs):
        # Lower merlon course
        bm_add_chamfer_box(bms["stone"], Vector((mx, wall_y, z_embrasure + 0.16)), (merlon_w, wall_t + 0.02, 0.24), bevel=0.016)
        # Upper stepped merlon course (slightly inset for authentic medieval stepped silhouette)
        bm_add_chamfer_box(bms["stone_dk" if mi % 2 == 0 else "stone"], Vector((mx, wall_y, z_embrasure + 0.34)), (merlon_w * 0.92, wall_t - 0.02, 0.18), bevel=0.016)
        # Projecting bevelled coping capstone (top at Z = 1.40)
        bm_add_chamfer_box(bms["stone_lt"], Vector((mx, wall_y, z_merlon + 0.07)), (merlon_w * 1.02, wall_t + 0.08, 0.09), bevel=0.018)
        # Subtle patch of wind-blown alpine frost/snow on 2 merlon ledges (matching concept_v2_10b!)
        if mi in (0, 3):
            bm_add_sphere(bms["snow_moss"], Vector((mx + 0.08, wall_y + 0.04, z_merlon + 0.12)), 0.14, segs=7, rings=4, scale=(1.55, 0.95, 0.22))

    # Rear low stone firing step along inner side (+Y)
    bm_add_chamfer_box(bms["stone_dk"], Vector((0.0, 0.28, z_gnd + 0.08)), (3.92, 0.42, 0.16), bevel=0.016)

    # 3. Mounted Forged-Iron Fire-Brazier with Glowing Orange-Gold Flames (Mounted cleanly in the Right Embrasure at X = +1.11!)
    br_x, br_y = 1.11, 0.14
    br_base_z = z_gnd + 0.16
    bowl_z = 1.16
    # Low stone pedestal under brazier on firing step so the iron fire-bowl rises visibly above the embrasure sill!
    bm_add_oct_prism(bms["stone_dk"], (br_x, br_y), br_base_z - 0.02, br_base_z + 0.24, 0.28, 0.24, sides=8)
    ped_top = br_base_z + 0.24
    # 3 sturdy curved forged-iron tripod legs bolted to the stone pedestal + central bracing ring
    for k in range(3):
        a = math.radians(30 + k * 120)
        p_foot = Vector((br_x + math.cos(a) * 0.22, br_y + math.sin(a) * 0.22, ped_top - 0.01))
        p_mid = Vector((br_x + math.cos(a) * 0.14, br_y + math.sin(a) * 0.14, ped_top + 0.34))
        p_rim = Vector((br_x + math.cos(a) * 0.24, br_y + math.sin(a) * 0.24, bowl_z + 0.14))
        bm_add_beam_between(bms["iron"], p_foot, p_mid, 0.036, 0.036, bevel=0.005)
        bm_add_beam_between(bms["iron"], p_mid, p_rim, 0.036, 0.036, bevel=0.005)
    bm_add_annulus_ring(bms["iron"], Vector((br_x, br_y, ped_top + 0.34)), Vector((0, 0, 1)), Vector((1, 0, 0)), 0.11, 0.16, 0.038, segs=12)

    # Flared forged-iron brazier fire-bowl + ribbed basket bars
    bm_add_oct_prism(bms["iron"], (br_x, br_y), bowl_z - 0.10, bowl_z + 0.06, 0.16, 0.26, sides=10)
    bm_add_annulus_ring(bms["iron"], Vector((br_x, br_y, bowl_z + 0.16)), Vector((0, 0, 1)), Vector((1, 0, 0)), 0.25, 0.30, 0.046, segs=14)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        bm_add_cyl_between(
            bms["iron"],
            Vector((br_x + math.cos(a) * 0.22, br_y + math.sin(a) * 0.22, bowl_z + 0.02)),
            Vector((br_x + math.cos(a) * 0.28, br_y + math.sin(a) * 0.28, bowl_z + 0.21)),
            0.018, 0.014, segs=6,
        )
    # Glowing red-orange coal ember mound inside brazier
    bm_add_sphere(bms["coal"], Vector((br_x, br_y, bowl_z + 0.12)), 0.21, segs=9, rings=5, scale=(1.0, 1.0, 0.45))

    # Sculpted layered tongues of rich blazing orange-gold flames (Z = 1.28..1.74)!
    flame_tongues = [
        # (dx, dy, base_r, height, lean_x, lean_y, mat_key)
        ( 0.00,  0.00, 0.115, 0.48,  0.07, -0.02, "flame_out"),
        (-0.08,  0.05, 0.085, 0.38,  0.09, -0.03, "flame_out"),
        ( 0.08, -0.05, 0.082, 0.36,  0.10, -0.02, "flame_out"),
        (-0.04, -0.07, 0.072, 0.32,  0.06, -0.04, "flame_out"),
        ( 0.01,  0.01, 0.072, 0.34,  0.05, -0.01, "flame_in"),
        (-0.05,  0.02, 0.054, 0.25,  0.06, -0.02, "flame_in"),
    ]
    for fdx, fdy, fr, fh, flx, fly, fmat in flame_tongues:
        p0 = Vector((br_x + fdx, br_y + fdy, bowl_z + 0.12))
        p1 = p0 + Vector((flx * 0.35, fly * 0.35, fh * 0.42))
        p2 = p0 + Vector((flx * 0.78, fly * 0.78, fh * 0.76))
        p3 = p0 + Vector((flx * 1.15, fly * 1.15, fh))
        loft_tube(bms[fmat], [p0, p1, p2, p3], [fr * 0.85, fr, fr * 0.56, 0.008], segs=7, cap_start=True, cap_end=True)

    # 4. Tall Timber Banner Pole Flying a Tattered Black-and-Gold Coven War Banner (Clear above Merlons at Z = 1.48..2.46!)
    pole_x, pole_y = -1.16, 0.22
    pole_top_z = 2.48
    # Iron-banded stone socket anchoring the pole solidly into the firing step & parapet back
    bm_add_oct_prism(bms["stone_dk"], (pole_x, pole_y), z_gnd + 0.12, z_gnd + 0.44, 0.16, 0.14, sides=8)
    bm_add_annulus_ring(bms["iron"], Vector((pole_x, pole_y, z_gnd + 0.44)), Vector((0, 0, 1)), Vector((1, 0, 0)), 0.045, 0.095, 0.06, segs=10)
    # Iron wall clamps anchoring pole to parapet wall at Z = 0.82 and Z = 1.24
    bm_add_beam_between(bms["iron"], Vector((pole_x, wall_y + 0.18, 0.82)), Vector((pole_x, pole_y, 0.82)), 0.055, 0.045)

    # Tall tapered dark-oak banner pole + forged-iron spearhead finial
    bm_add_cyl_between(bms["oak"], Vector((pole_x, pole_y, z_gnd + 0.25)), Vector((pole_x, pole_y, pole_top_z - 0.16)), 0.052, 0.036, segs=10)
    bm_add_oct_prism(bms["iron"], (pole_x, pole_y), pole_top_z - 0.18, pole_top_z - 0.10, 0.044, 0.060, sides=4, rot_z=math.pi * 0.25)
    bm_add_oct_prism(bms["iron"], (pole_x, pole_y), pole_top_z - 0.10, pole_top_z + 0.08, 0.058, 0.005, sides=4, rot_z=math.pi * 0.25)

    # Horizontal banner crossbar at Z = 2.26 extending to the right (+X) cleanly above the battlements!
    bar_z = 2.26
    bar_len = 1.22
    bm_add_cyl_between(bms["oak"], Vector((pole_x - 0.08, pole_y, bar_z)), Vector((pole_x + bar_len + 0.08, pole_y, bar_z)), 0.028, 0.024, segs=8)
    # Gold finial caps on crossbar tips + suspension rings
    bm_add_sphere(bms["banner_gld"], Vector((pole_x - 0.09, pole_y, bar_z)), 0.042, segs=8, rings=6)
    bm_add_sphere(bms["banner_gld"], Vector((pole_x + bar_len + 0.09, pole_y, bar_z)), 0.042, segs=8, rings=6)
    for rx_f in (0.14, 0.42, 0.70, 0.92):
        bm_add_annulus_ring(bms["banner_gld"], Vector((pole_x + bar_len * rx_f, pole_y, bar_z - 0.01)), Vector((1, 0, 0)), Vector((0, 1, 0)), 0.026, 0.044, 0.018, segs=8)

    # Sculpted Billowing, Tattered Black-and-Gold Coven War Banner (Watertight Double-Sided Solid Cloth!)
    # Runs horizontally from pole_x + 0.08 to pole_x + bar_len, fluttering in +X and gently curving in -Y/+Y wind!
    nu = 9
    nv = 6
    cloth_thick = 0.024
    # Swallowtail / tattered jagged bottom-edge drop profile along u in [0..1]
    tatter_drops = [0.64, 0.78, 0.56, 0.74, 0.46, 0.68, 0.50, 0.76, 0.38, 0.26]

    grid_f = []
    grid_b = []
    for iv in range(nv + 1):
        vf = iv / float(nv)
        row_f, row_b = [], []
        for iu in range(nu + 1):
            uf = iu / float(nu)
            bx = pole_x + 0.08 + uf * (bar_len - 0.04) + vf * 0.14 * math.sin(uf * math.pi * 0.8 + 0.3)
            # Graceful alpine wind ripple wave
            wave_y = math.sin(uf * 4.4 + vf * 1.4) * (0.045 + 0.085 * vf)
            by = pole_y + wave_y
            drop_here = tatter_drops[iu]
            bz = bar_z - 0.03 - vf * drop_here
            # Local normal approx along Y
            row_f.append(bms["banner_blk"].verts.new(Vector((bx, by - cloth_thick * 0.5, bz))))
            row_b.append(bms["banner_blk"].verts.new(Vector((bx, by + cloth_thick * 0.5, bz))))
        grid_f.append(row_f)
        grid_b.append(row_b)

    for iv in range(nv):
        for iu in range(nu):
            bms["banner_blk"].faces.new((grid_f[iv][iu], grid_f[iv][iu + 1], grid_f[iv + 1][iu + 1], grid_f[iv + 1][iu]))
            bms["banner_blk"].faces.new((grid_b[iv][iu + 1], grid_b[iv][iu], grid_b[iv + 1][iu], grid_b[iv + 1][iu + 1]))
    # Watertight side & top/bottom edge rims
    for iu in range(nu):
        bms["banner_blk"].faces.new((grid_f[0][iu], grid_b[0][iu], grid_b[0][iu + 1], grid_f[0][iu + 1]))
        bms["banner_blk"].faces.new((grid_f[nv][iu + 1], grid_b[nv][iu + 1], grid_b[nv][iu], grid_f[nv][iu]))
    for iv in range(nv):
        bms["banner_blk"].faces.new((grid_f[iv + 1][0], grid_b[iv + 1][0], grid_b[iv][0], grid_f[iv][0]))
        bms["banner_blk"].faces.new((grid_f[iv][nu], grid_b[iv][nu], grid_b[iv + 1][nu], grid_f[iv + 1][nu]))

    # Proud Metallic-Gold Coven Border Trim & Raised Arcane Eye-Crescent Sigil on BOTH Faces (Zero Z-Fighting!)
    def banner_pt(uf, vf):
        idx_f = uf * nu
        i0 = min(nu - 1, int(idx_f))
        t_u = idx_f - i0
        drop_here = tatter_drops[i0] * (1.0 - t_u) + tatter_drops[i0 + 1] * t_u
        bx = pole_x + 0.08 + uf * (bar_len - 0.04) + vf * 0.14 * math.sin(uf * math.pi * 0.8 + 0.3)
        by = pole_y + math.sin(uf * 4.4 + vf * 1.4) * (0.045 + 0.085 * vf)
        bz = bar_z - 0.03 - vf * drop_here
        return Vector((bx, by, bz))

    # Top & bottom-ish gold border stripes hugging both faces cleanly
    for sgn_y in (-1.0, 1.0):
        off_y = Vector((0, sgn_y * (cloth_thick * 0.5 + 0.012), 0))
        top_pts = [banner_pt(iu / float(nu), 0.07) + off_y for iu in range(nu + 1)]
        loft_tube(bms["banner_gld"], top_pts, [0.014] * len(top_pts), segs=6)
        # Raised Coven Sigil (outer gold ring + vertical rune bar + diagonal cross horns) centered at (uf=0.44, vf=0.46)
        sig_c = banner_pt(0.44, 0.46) + off_y
        bm_add_annulus_ring(bms["banner_gld"], sig_c, Vector((0, 1, 0)), Vector((1, 0, 0)), 0.078, 0.112, 0.018, segs=12)
        bm_add_beam_between(bms["banner_gld"], sig_c - Vector((0, 0, 0.16)), sig_c + Vector((0, 0, 0.16)), 0.026, 0.018, up_hint=Vector((0, 1, 0)), bevel=0.003)
        bm_add_beam_between(bms["banner_gld"], sig_c + Vector((-0.14, 0, 0.06)), sig_c + Vector((0.14, 0, -0.06)), 0.022, 0.018, up_hint=Vector((0, 1, 0)), bevel=0.003)
        bm_add_beam_between(bms["banner_gld"], sig_c + Vector((-0.14, 0, -0.06)), sig_c + Vector((0.14, 0, 0.06)), 0.022, 0.018, up_hint=Vector((0, 1, 0)), bevel=0.003)

    objs = finalize_bmesh_dict("RPar", bms, mats, smooth_set={"coal", "flame_out", "flame_in", "banner_blk"})
    export_and_verify_terrain("kit_ridge_parapet_wall", objs, mobile_target_tris=8500)


# ===========================================================================
# Main Entrypoint
# ===========================================================================

def main():
    builders = [
        ("kit_quarry_winch_crane", build_kit_quarry_winch_crane),
        ("kit_mine_scaffolding_chute", build_kit_mine_scaffolding_chute),
        ("kit_abbey_cloister_arcade", build_kit_abbey_cloister_arcade),
        ("kit_abbey_rose_window_wall", build_kit_abbey_rose_window_wall),
        ("kit_iron_cemetery_fence", build_kit_iron_cemetery_fence),
        ("kit_ridge_parapet_wall", build_kit_ridge_parapet_wall),
    ]
    only = None
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1:]
        if args:
            only = set(args)

    for name, fn in builders:
        if only and name not in only:
            continue
        print(f"\n=== BUILDING {name} ===")
        fn()


if __name__ == "__main__":
    main()
