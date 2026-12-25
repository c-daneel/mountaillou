"""
MONTAILLOU TABLETOP RPG — Wave 2 Major Medieval Landmark Terrain (Blender 5.2.1)

Sculpts, grounds (Z=0), applies hand-painted tabletop wash/AO, exports dual
(.glb + WebGL2 .json), and renders 4-angle QA sheets for THREE major landmarks:
  1. terrain_chateau_ruin   — Hilltop Château de Montaillou (~3.8 x 3.6, H ~4.5)
  2. terrain_abbey_cloister — Sunken Abbey of Sainte-Croix  (~3.8 x 3.0, H ~4.2)
  3. terrain_watchtower     — Cliffside Signal Watchtower   (~2.2 x 2.2, H ~4.8)

Scale: 1.0 Blender unit = 1 tactical tile (hero miniature height ~1.65-1.85 units;
doors ~1.55 tall x 0.85 wide). Front faces -Y, Up is +Z.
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
    AUDIT_DIR,
    MOBILE_DIR,
    MODELS_DIR,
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
# Fast, Clean Architectural & Ruin BMesh Primitives (Zero Booleans, Zero Z-Fight)
# ---------------------------------------------------------------------------

def _hash_noise(x, y, z, seed=0):
    s = float(seed) * 1.37
    a = math.sin(x * 7.3 + y * 5.1 + z * 6.7 + s)
    b = math.cos(x * 13.1 - y * 11.7 + z * 9.3 - s * 1.7)
    c = math.sin(x * 23.7 + y * 19.3 - z * 17.9 + s * 2.3)
    return a * 0.52 + b * 0.32 + c * 0.16


def bm_add_chamfer_box(bm, center, size, rot_mat3=None, bevel=0.012, segs=1, wear=0.0, seed=1):
    """Safely add a chamfered (and optionally subtly weathered) box directly to `bm`."""
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    if sx <= 1e-5 or sy <= 1e-5 or sz <= 1e-5:
        return
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.scale(tmp, vec=Vector((sx, sy, sz)), verts=tmp.verts)
    if bevel > 1e-5:
        eff_b = min(bevel, sx * 0.28, sy * 0.28, sz * 0.28)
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
    if wear > 1e-5:
        for v in tmp.verts:
            v.co.x += _hash_noise(v.co.x * 3.5, v.co.y * 3.5, v.co.z * 3.5, seed) * wear
            v.co.y += _hash_noise(v.co.y * 3.7, v.co.z * 3.2, v.co.x * 3.5, seed + 17) * wear
            v.co.z += _hash_noise(v.co.z * 3.3, v.co.x * 3.6, v.co.y * 3.4, seed + 31) * wear * 0.65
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
    """Add a tapered cylinder/column/beam directly between 3D points p0 and p1."""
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

    ring0, ring1 = [], []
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
    """Add a chamfered rectangular timber beam running cleanly from p0 to p1."""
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
    bm_add_chamfer_box(bm, (p0 + p1) * 0.5, (length, width, thickness), rot3, bevel=bevel, segs=1)


def bm_add_rock(bm, center, radii, rot_mat3=None, seed=1, subdivs=2, flat_bottom_z=None, chiseled=0.18):
    """Add an angular chiseled Pyrenean limestone crag/boulder directly into `bm`."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = radii
    rng = random.Random(seed * 97 + 13)
    planes = []
    for _ in range(5):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.4, 1.0))).normalized()
        d = rng.uniform(0.68, 0.90)
        planes.append((n, d))
    for v in tmp.verts:
        p = v.co.copy()
        nval = _hash_noise(p.x * 1.7, p.y * 1.7, p.z * 1.7, seed)
        strata = math.sin(p.z * 7.2 + p.x * 1.8 + seed) * 0.042
        p *= (1.0 + chiseled * nval + strata)
        for pn, pd in planes:
            proj = p.dot(pn)
            if proj > pd:
                p -= pn * (proj - pd) * 0.70
        v.co = Vector((p.x * rx, p.y * ry, p.z * rz))
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    if flat_bottom_z is not None:
        for v in tmp.verts:
            if v.co.z < flat_bottom_z:
                v.co.z = flat_bottom_z
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_moss_pad(bm, center, radii, rot_mat3=None, seed=1, dome_bias=0.55):
    """Add a low, organically lobed moss cushion clinging to stonework."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=1.0)
    rx, ry, rz = radii
    for v in tmp.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + 0.18 * math.sin(ang * 3.0 + seed) + 0.12 * math.cos(ang * 5.0 - seed * 1.3)
        bump = 1.0 + 0.15 * _hash_noise(p.x * 2.2, p.y * 2.2, p.z * 2.2, seed)
        px = p.x * rx * lobe * bump
        py = p.y * ry * lobe * bump
        pz = ((p.z ** dome_bias) * rz * bump) if p.z >= 0.0 else (p.z * rz * 0.25)
        v.co = Vector((px, py, pz))
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_grass_tuft(bm, origin, blades=6, height=0.14, spread=0.08, blade_w=0.017, seed=1):
    """Add a 3-sided solid alpine grass tuft into `bm` (backface-cull safe)."""
    rng = random.Random(seed)
    o = Vector(origin)
    for bi in range(blades):
        ang = (2.0 * math.pi * bi / blades) + rng.uniform(-0.30, 0.30)
        bh = height * rng.uniform(0.68, 1.18)
        bw = blade_w * rng.uniform(0.85, 1.2)
        lean = spread * rng.uniform(0.55, 1.15)
        fwd = Vector((math.cos(ang), math.sin(ang), 0.0))
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))
        b_off = fwd * rng.uniform(0.0, spread * 0.30)

        base_c = o + b_off + Vector((0.0, 0.0, -0.006))
        v0 = bm.verts.new(base_c - side * bw - fwd * (bw * 0.45))
        v1 = bm.verts.new(base_c + side * bw - fwd * (bw * 0.45))
        v2 = bm.verts.new(base_c + fwd * (bw * 0.85))
        mid_c = o + b_off + fwd * (lean * 0.45) + Vector((0.0, 0.0, bh * 0.55))
        m0 = bm.verts.new(mid_c - side * (bw * 0.50) - fwd * (bw * 0.20))
        m1 = bm.verts.new(mid_c + side * (bw * 0.50) - fwd * (bw * 0.20))
        m2 = bm.verts.new(mid_c + fwd * (bw * 0.40))
        tip = bm.verts.new(o + b_off + fwd * lean + Vector((0.0, 0.0, bh)))

        bm.faces.new((v0, v1, m1, m0))
        bm.faces.new((v1, v2, m2, m1))
        bm.faces.new((v2, v0, m0, m2))
        bm.faces.new((m0, m1, tip))
        bm.faces.new((m1, m2, tip))
        bm.faces.new((m2, m0, tip))
        bm.faces.new((v2, v1, v0))


def bm_add_ivy_vine(bm_stem, bm_leaf_a, bm_leaf_b, pts, rng, leaf_size=0.075, leaves_per_seg=4):
    """Sculpt a climbing ivy vine with organic woody stem and layered 3D leaf clusters."""
    if len(pts) < 2:
        return
    rads = [0.022 * (1.0 - 0.55 * (i / float(len(pts) - 1))) for i in range(len(pts))]
    loft_tube(bm_stem, pts, rads, segs=6, cap_start=True, cap_end=True)
    for i in range(len(pts) - 1):
        p0, p1 = Vector(pts[i]), Vector(pts[i + 1])
        tang = (p1 - p0).normalized()
        for li in range(leaves_per_seg):
            t = (li + 0.5) / float(leaves_per_seg)
            base = p0.lerp(p1, t)
            off = Vector((rng.uniform(-0.07, 0.07), rng.uniform(-0.07, 0.07), rng.uniform(-0.04, 0.05)))
            lbm = bm_leaf_a if ((i + li) % 2 == 0) else bm_leaf_b
            rad = leaf_size * rng.uniform(0.75, 1.25)
            bm_add_moss_pad(
                lbm,
                base + off,
                (rad, rad * 0.78, rad * 0.52),
                rot_deg(rng.uniform(-35, 35), rng.uniform(-35, 35), rng.uniform(0, 180)),
                seed=rng.randint(1, 999),
                dome_bias=0.65,
            )


def add_corner_quoins_tapered(
    bm,
    cx,
    cy,
    half_x_bot,
    half_y_bot,
    half_x_top,
    half_y_top,
    z_bot,
    z_top,
    courses=8,
    q_len=0.25,
    q_short=0.14,
    q_thick=0.030,
    corners=None,
    max_z_by_corner=None,
    rng=None,
):
    """Add alternating long-and-short limestone corner quoins wrapping straight OR tapered tower corners."""
    if rng is None:
        rng = random.Random(42)
    if corners is None:
        corners = [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)]
    h_step = (z_top - z_bot) / float(courses)
    for sx, sy in corners:
        c_max_z = max_z_by_corner.get((sx, sy), z_top) if max_z_by_corner else z_top
        for ci in range(courses):
            zc = z_bot + (ci + 0.5) * h_step
            if zc + h_step * 0.35 > c_max_z:
                continue
            tz = max(0.0, min(1.0, (zc - z_bot) / max(1e-5, z_top - z_bot)))
            hx = half_x_bot + (half_x_top - half_x_bot) * tz
            hy = half_y_bot + (half_y_top - half_y_bot) * tz
            sh = h_step * 0.88
            if ci % 2 == 0:
                lx = q_len * rng.uniform(0.92, 1.08)
                ly = q_short * rng.uniform(0.92, 1.08)
            else:
                lx = q_short * rng.uniform(0.92, 1.08)
                ly = q_len * rng.uniform(0.92, 1.08)
            qx = cx + sx * (hx + q_thick - lx * 0.5)
            qy = cy + sy * (hy + q_thick - ly * 0.5)
            bm_add_chamfer_box(bm, Vector((qx, qy, zc)), (lx, ly, sh), bevel=0.014, segs=1)


def add_rustic_wall_stones(bm, wall_center, wall_normal, u_axis, span_u, z_bot, z_top, count=12, depth=0.028, rng=None, skip_fn=None):
    """Scatter sculpted protruding masonry stones across a wall face for miniature drybrush relief."""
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
        pos = Vector(wall_center) + u_vec * u_off + Vector((0, 0, z_off - wall_center.z))
        if skip_fn is not None and skip_fn(pos):
            continue
        sw = rng.uniform(0.16, 0.34)
        sh = rng.uniform(0.09, 0.16)
        sd = depth * rng.uniform(0.85, 1.35)
        bm_add_chamfer_box(bm, pos + n_vec * (sd * 0.38), (sw, sd, sh), rot3, bevel=0.012, segs=1)


def add_arrow_slit(bm_frame, bm_dark, center, normal, height=0.52, width=0.20, cross=True):
    """Add a recessed stone-framed medieval arrow-slit embrasure (+0.022 frame, +0.044 dark void)."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    rt = up.cross(n).normalized()
    rm = Matrix(((rt.x, n.x, up.x), (rt.y, n.y, up.y), (rt.z, n.z, up.z)))
    c = Vector(center)
    bm_add_chamfer_box(bm_frame, c + n * 0.020, (width, 0.056, height), rm, bevel=0.010)
    bm_add_chamfer_box(bm_dark, c + n * 0.044, (0.052, 0.020, height - 0.10), rm, bevel=0.0)
    if cross:
        bm_add_chamfer_box(bm_dark, c + n * 0.044 + up * (height * 0.08), (width * 0.72, 0.020, 0.044), rm, bevel=0.0)


def add_wall_lantern(bm_iron, bm_glow, mount_pt, normal):
    """Add a forged iron medieval wall bracket sconce with warm glowing amber glass lantern."""
    n = Vector(normal).normalized()
    up = Vector((0, 0, 1))
    rt = up.cross(n).normalized()
    rm = Matrix(((rt.x, n.x, up.x), (rt.y, n.y, up.y), (rt.z, n.z, up.z)))
    p = Vector(mount_pt)
    # Wall plate + horizontal crane arm + angled brace
    bm_add_chamfer_box(bm_iron, p + n * 0.018, (0.08, 0.032, 0.22), rm, bevel=0.005)
    p_hook = p + n * 0.22 + up * 0.06
    bm_add_cyl_between(bm_iron, p + n * 0.02 + up * 0.06, p_hook, 0.014, 0.012, segs=6)
    bm_add_cyl_between(bm_iron, p + n * 0.02 - up * 0.07, p + n * 0.15 + up * 0.06, 0.012, 0.012, segs=6)
    # Hanging ring + lantern cap + base + 4 corner iron ribs
    lc = p_hook - up * 0.14
    bm_add_cyl_between(bm_iron, p_hook, lc + up * 0.10, 0.010, 0.010, segs=6)
    bm_add_cyl_between(bm_iron, lc + up * 0.075, lc + up * 0.13, 0.088, 0.022, segs=6)
    bm_add_cyl_between(bm_iron, lc - up * 0.095, lc - up * 0.065, 0.056, 0.072, segs=6)
    # Warm glowing lantern core
    bm_add_cyl_between(bm_glow, lc - up * 0.068, lc + up * 0.076, 0.055, 0.066, segs=6)
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        off = (rt * math.cos(ang) + n * math.sin(ang)) * 0.068
        bm_add_cyl_between(bm_iron, lc + off - up * 0.072, lc + off + up * 0.080, 0.009, 0.009, segs=5)


def add_vigil_candle(bm_wax, bm_flame, bm_core, pos, rad=0.024, height=0.14):
    """Add a melted vigil candle with warm teardrop flame directly into BMeshes."""
    p = Vector(pos)
    bm_add_cyl_between(bm_wax, p, p + Vector((0, 0, 0.012)), rad * 1.55, rad * 1.25, segs=8)
    bm_add_cyl_between(bm_wax, p + Vector((0, 0, 0.006)), p + Vector((0, 0, height)), rad * 1.04, rad * 0.90, segs=8)
    f0 = p + Vector((0, 0, height))
    loft_tube(
        bm_flame,
        [f0, f0 + Vector((0, 0, rad * 1.1)), f0 + Vector((0, 0, rad * 2.5)), f0 + Vector((0, 0, rad * 3.6))],
        [rad * 0.45, rad * 0.92, rad * 0.56, rad * 0.08],
        segs=7,
    )
    loft_tube(
        bm_core,
        [f0 + Vector((0, 0, rad * 0.25)), f0 + Vector((0, 0, rad * 1.15)), f0 + Vector((0, 0, rad * 2.0))],
        [rad * 0.30, rad * 0.48, rad * 0.08],
        segs=6,
    )


def bm_add_pointed_arch_voussoirs(
    bm_light,
    bm_mid,
    center_x,
    center_y,
    spring_z,
    half_w,
    apex_rise,
    thickness_y,
    ring_thick=0.17,
    n_per_side=5,
    skip_indices=None,
    axis="X",
    bevel=0.011,
):
    """
    Build interlocking Gothic pointed arch voussoirs along X (facing -Y/+Y) or along Y (facing -X/+X).
    Indices run 0 .. 2*n_per_side - 1 from negative side up to apex and down to positive side.
    """
    if skip_indices is None:
        skip_indices = set()
    # Two-center Gothic arch curve: center offset inward so arc meets at pointed apex!
    # Solve R^2 = (half_w + off)^2 and R^2 = off^2 + apex_rise^2 -> off = (apex_rise^2 - half_w^2) / (2*half_w)
    off = max(0.05, (apex_rise * apex_rise - half_w * half_w) / max(0.1, 2.0 * half_w))
    R = half_w + off
    ang_top = math.atan2(apex_rise, off)  # angle from horizontal up to apex

    def pt_side(side_sign, frac, r_extra):
        # frac=0 at spring, frac=1 at apex
        ang = frac * ang_top
        cx_loc = -side_sign * off
        rr = R + r_extra
        u = cx_loc + side_sign * math.cos(ang) * rr
        z = spring_z + math.sin(ang) * rr
        return u, z

    def make_block(bm, u0_in, z0_in, u1_in, z1_in, u0_out, z0_out, u1_out, z1_out, hd):
        tmp = bmesh.new()
        pts2 = [(u0_in, z0_in), (u1_in, z1_in), (u1_out, z1_out), (u0_out, z0_out)]
        if axis == "X":
            vf = [tmp.verts.new(Vector((center_x + u, center_y - hd, z))) for u, z in pts2]
            vb = [tmp.verts.new(Vector((center_x + u, center_y + hd, z))) for u, z in pts2]
        else:
            vf = [tmp.verts.new(Vector((center_x - hd, center_y + u, z))) for u, z in pts2]
            vb = [tmp.verts.new(Vector((center_x + hd, center_y + u, z))) for u, z in pts2]
        tmp.faces.new(vf)
        tmp.faces.new(list(reversed(vb)))
        for k in range(4):
            nk = (k + 1) % 4
            tmp.faces.new((vf[k], vf[nk], vb[nk], vb[k]))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if bevel > 1e-5:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
        vmap = [bm.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()

    hd = thickness_y * 0.5
    # Left / negative side: indices 0 .. n_per_side-1 (bottom to apex)
    for i in range(n_per_side):
        if i in skip_indices:
            continue
        f0 = max(0.0, i / float(n_per_side) - 0.01)
        f1 = min(1.0, (i + 1) / float(n_per_side) + 0.01)
        is_top = (i == n_per_side - 1)
        re = ring_thick + (0.032 if is_top else 0.0)
        u0i, z0i = pt_side(-1.0, f0, 0.0)
        u1i, z1i = pt_side(-1.0, f1, 0.0)
        u0o, z0o = pt_side(-1.0, f0, re)
        u1o, z1o = pt_side(-1.0, f1, re)
        if is_top:
            u1o = 0.0  # crisp Gothic apex miter
        target = bm_light if (i % 2 == 0 or is_top) else bm_mid
        make_block(target, u0i, z0i, u1i, z1i, u0o, z0o, u1o, z1o, hd + (0.012 if is_top else 0.0))

    # Right / positive side: indices n_per_side .. 2*n_per_side-1 (apex down to spring)
    for i in range(n_per_side):
        idx = n_per_side + i
        if idx in skip_indices:
            continue
        # i=0 is top (apex), i=n_per_side-1 is spring
        f1 = min(1.0, 1.0 - i / float(n_per_side) + 0.01)
        f0 = max(0.0, 1.0 - (i + 1) / float(n_per_side) - 0.01)
        is_top = (i == 0)
        re = ring_thick + (0.032 if is_top else 0.0)
        u0i, z0i = pt_side(1.0, f0, 0.0)
        u1i, z1i = pt_side(1.0, f1, 0.0)
        u0o, z0o = pt_side(1.0, f0, re)
        u1o, z1o = pt_side(1.0, f1, re)
        if is_top:
            u1o = 0.0
        target = bm_light if (idx % 2 == 0 or is_top) else bm_mid
        make_block(target, u0i, z0i, u1i, z1i, u0o, z0o, u1o, z1o, hd + (0.012 if is_top else 0.0))


def bm_add_coursed_ruin_wall(
    bm_a,
    bm_b,
    bm_c,
    p_start,
    p_end,
    thickness,
    z_bot,
    height_fn,
    course_h=0.24,
    block_w=0.38,
    rng=None,
    skip_fn=None,
):
    """
    Build a rugged coursed ruined stone wall between p_start and p_end whose jagged top
    profile follows `height_fn(t)` (t in 0..1), optionally skipping an archway opening via `skip_fn(t, z)`.
    """
    if rng is None:
        rng = random.Random(77)
    p0 = Vector((p_start[0], p_start[1], 0.0))
    p1 = Vector((p_end[0], p_end[1], 0.0))
    vec = p1 - p0
    length = vec.length
    if length < 1e-4:
        return
    tang = vec.normalized()
    yaw = math.degrees(math.atan2(tang.y, tang.x))
    rm = rot_deg(0.0, 0.0, yaw)

    max_h = max(height_fn(i / 20.0) for i in range(21))
    n_courses = max(1, int(math.ceil((max_h - z_bot) / course_h)))
    n_cols = max(2, int(round(length / block_w)))

    for ci in range(n_courses):
        z_mid = z_bot + (ci + 0.5) * course_h
        stagger = 0.5 if (ci % 2 == 1) else 0.0
        for bi in range(n_cols + (1 if ci % 2 == 1 else 0)):
            u0 = max(0.0, (bi - stagger) / float(n_cols))
            u1 = min(1.0, (bi + 1.0 - stagger) / float(n_cols))
            if u1 - u0 < 0.04:
                continue
            um = 0.5 * (u0 + u1)
            top_h = height_fn(um)
            if z_mid - course_h * 0.35 >= top_h:
                continue
            if skip_fn is not None and skip_fn(um, z_mid):
                continue
            # Trim top-most jagged ruin course smoothly
            eff_h = min(course_h - 0.008, max(0.11, top_h - (z_mid - course_h * 0.5)))
            eff_z = (z_mid - course_h * 0.5) + eff_h * 0.5
            blen = (u1 - u0) * length - 0.010
            pos = p0.lerp(p1, um) + Vector((0.0, 0.0, eff_z))
            bthick = thickness + rng.uniform(-0.012, 0.014)
            target = bm_a if ((ci + bi) % 3 == 0) else (bm_b if ((ci + bi) % 3 == 1) else bm_c)
            bm_add_chamfer_box(
                target,
                pos,
                (blen, bthick, eff_h),
                rm,
                bevel=0.012,
                wear=0.005,
                seed=ci * 37 + bi * 13 + 5,
            )


# ===========================================================================
# 1. TERRAIN_CHATEAU_RUIN — Hilltop Château de Montaillou (~3.8 x 3.6, H ~4.5)
# ===========================================================================

def build_terrain_chateau_ruin():
    clear_scene()
    rng = random.Random(501)
    objs = []

    # Authentic 14th-century Pyrenean limestone & dark-fantasy palette
    mat_rock = make_pbr_mat("Ch_Rock", "#5c5953", roughness=0.90, mobile_mat_type=0)
    mat_rock_l = make_pbr_mat("Ch_RockLight", "#706c64", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Ch_Stone", "#857f73", roughness=0.85, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("Ch_StoneLight", "#9a9385", roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Ch_StoneDark", "#67635a", roughness=0.87, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Ch_Oak", "#5c432e", roughness=0.80, mobile_mat_type=0)
    mat_oak_lt = make_pbr_mat("Ch_OakLight", "#75573c", roughness=0.78, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Ch_Iron", "#2b2d32", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_dark = make_pbr_mat("Ch_VoidDark", "#181717", roughness=0.95, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Ch_Moss", "#43592c", roughness=0.87, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("Ch_MossLight", "#5b7137", roughness=0.85, mobile_mat_type=0)
    mat_ivy = make_pbr_mat("Ch_Ivy", "#334d26", roughness=0.84, mobile_mat_type=0)
    mat_vine = make_pbr_mat("Ch_Vine", "#423728", roughness=0.88, mobile_mat_type=0)
    mat_glow = make_pbr_mat(
        "Ch_LanternGlow",
        "#ffaa33",
        roughness=0.22,
        emission_hex="#ff941a",
        emission_strength=3.2,
        mobile_mat_type=3,
    )

    bm_rock = bmesh.new()
    bm_rock_l = bmesh.new()
    bm_stone = bmesh.new()
    bm_stone_l = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_lt = bmesh.new()
    bm_iron = bmesh.new()
    bm_dark = bmesh.new()
    bm_moss = bmesh.new()
    bm_moss_l = bmesh.new()
    bm_ivy = bmesh.new()
    bm_vine = bmesh.new()
    bm_glow = bmesh.new()

    PLINTH_Z = 0.42

    # 1. Low Rocky Hilltop Plinth & Flagstone Courtyard (footprint ~3.75 x 3.45, top Z=0.42)
    # Main battered rocky hill platform (notched cleanly at front-right for the recessed crypt staircase!)
    # Left & back rocky core (X: -1.62..+1.58, Y: -0.45..+1.45)
    bm_add_chamfer_box(bm_rock, Vector((-0.02, 0.50, PLINTH_Z * 0.5)), (3.24, 1.92, PLINTH_Z), bevel=0.055)
    # Front-left courtyard extension (X: -1.60..+0.26, Y: -1.42..-0.40)
    bm_add_chamfer_box(bm_rock, Vector((-0.67, -0.91, PLINTH_Z * 0.5)), (1.88, 1.06, PLINTH_Z), bevel=0.050)
    # Front-right rocky cheek flank east of the crypt stairwell (X: +1.18..+1.62, Y: -1.35..-0.40)
    bm_add_chamfer_box(bm_rock, Vector((1.40, -0.88, PLINTH_Z * 0.5)), (0.48, 0.98, PLINTH_Z), bevel=0.045)

    # Sculpted rocky cliff boulders framing the plinth perimeter so it reads as an alpine hillcrest!
    crag_specs = [
        ((-1.62, 1.25, 0.24), (0.36, 0.34, 0.28), 11),
        ((-1.68, 0.45, 0.22), (0.34, 0.42, 0.26), 12),
        ((-1.62, -0.45, 0.20), (0.35, 0.38, 0.24), 13),
        ((-1.42, -1.28, 0.19), (0.40, 0.32, 0.22), 14),
        ((-0.65, -1.42, 0.18), (0.46, 0.28, 0.20), 15),
        ((0.05, -1.36, 0.19), (0.32, 0.28, 0.22), 16),
        ((1.56, -1.16, 0.20), (0.30, 0.34, 0.24), 17),
        ((1.66, -0.25, 0.22), (0.32, 0.40, 0.26), 18),
        ((1.62, 0.68, 0.24), (0.34, 0.38, 0.28), 19),
        ((1.28, 1.42, 0.22), (0.44, 0.32, 0.26), 20),
        ((0.35, 1.50, 0.23), (0.50, 0.30, 0.26), 21),
        ((-0.72, 1.48, 0.24), (0.52, 0.30, 0.27), 22),
    ]
    for ci, (cpos, crads, cseed) in enumerate(crag_specs):
        bm_add_rock(
            bm_rock if ci % 2 == 0 else bm_rock_l,
            Vector(cpos),
            crads,
            rot_deg(rng.uniform(-6, 6), rng.uniform(-6, 6), rng.uniform(0, 180)),
            seed=cseed,
            subdivs=2,
            flat_bottom_z=0.0,
            chiseled=0.20,
        )

    # Weathered courtyard flagstones on top of the plinth (Z = 0.42..0.46)
    flag_coords = [
        (-1.20, -1.02, 0.46, 0.38), (-0.68, -1.04, 0.48, 0.36), (-0.16, -0.98, 0.44, 0.40),
        (-1.16, -0.56, 0.44, 0.38), (-0.64, -0.58, 0.48, 0.40), (-0.12, -0.54, 0.42, 0.38),
        (0.42, 0.04, 0.46, 0.40), (0.94, 0.06, 0.48, 0.40), (1.30, 0.14, 0.34, 0.38),
        (0.44, 0.52, 0.46, 0.40), (0.96, 0.54, 0.48, 0.42), (0.46, 1.00, 0.48, 0.40),
        (0.98, 1.02, 0.46, 0.38),
    ]
    for fi, (fx, fy, fw, fd) in enumerate(flag_coords):
        bm_add_chamfer_box(
            bm_stone if fi % 2 == 0 else bm_stone_d,
            Vector((fx, fy, PLINTH_Z + 0.016)),
            (fw, fd, 0.048),
            rot_deg(0, 0, rng.uniform(-2.5, 2.5)),
            bevel=0.008,
        )

    # 2. Recessed Dark Crypt Entrance Staircase & Arched Portal (front-right base, X = +0.72, Y = -1.42..-0.36)
    CRYPT_X = 0.72
    CRYPT_PORTAL_Y = -0.46
    CRYPT_HW = 0.38   # inner opening 0.76 wide
    # Flanking stone cheek walls descending with the crypt stairs
    for sx in (-1.0, 1.0):
        wx = CRYPT_X + sx * (CRYPT_HW + 0.11)
        bm_add_chamfer_box(bm_stone_d, Vector((wx, -0.98, 0.32)), (0.22, 0.96, 0.64), bevel=0.016)
        bm_add_chamfer_box(bm_stone_l, Vector((wx, -0.98, 0.65)), (0.26, 0.98, 0.06), bevel=0.012)
    # Recessed stone crypt portal frame + semicircular stone archway + vaulted stone tunnel hood!
    bm_add_chamfer_box(bm_stone, Vector((CRYPT_X - CRYPT_HW - 0.11, CRYPT_PORTAL_Y, 0.78)), (0.22, 0.34, 1.56), bevel=0.015)
    bm_add_chamfer_box(bm_stone, Vector((CRYPT_X + CRYPT_HW + 0.11, CRYPT_PORTAL_Y, 0.78)), (0.22, 0.34, 1.56), bevel=0.015)
    # Solid stone crypt vault hood behind & over the dark recessed crypt portal (leaving arch opening deep & dark!)
    bm_add_chamfer_box(bm_stone_d, Vector((CRYPT_X, CRYPT_PORTAL_Y + 0.42, 0.92)), (1.14, 0.42, 1.12), bevel=0.024)
    bm_add_chamfer_box(bm_stone, Vector((CRYPT_X, CRYPT_PORTAL_Y + 0.28, 1.50)), (1.06, 0.62, 0.18), bevel=0.022)
    bm_add_chamfer_box(bm_stone_l, Vector((CRYPT_X, CRYPT_PORTAL_Y + 0.26, 1.60)), (0.88, 0.56, 0.08), bevel=0.016)
    # Radiating stone arch voussoirs over crypt entrance (spring Z=1.08, crown Z=1.46)
    n_cv = 9
    for vi in range(n_cv):
        ang = math.pi * (vi + 0.5) / float(n_cv)
        is_key = (vi == n_cv // 2)
        rv = CRYPT_HW + (0.11 if is_key else 0.09)
        vx = CRYPT_X + math.cos(ang) * rv
        vz = 1.08 + math.sin(ang) * rv
        bm_add_chamfer_box(
            bm_stone_l if (is_key or vi % 2 == 0) else bm_stone,
            Vector((vx, CRYPT_PORTAL_Y - (0.032 if is_key else 0.014), vz)),
            (0.16 if is_key else 0.14, 0.36 if is_key else 0.33, 0.19 if is_key else 0.15),
            Matrix.Rotation(ang - math.pi * 0.5, 3, "Y"),
            bevel=0.011,
        )
    # Deep dark recessed crypt tunnel void tucked cleanly in front of the rear vault wall!
    bm_add_chamfer_box(bm_dark, Vector((CRYPT_X, CRYPT_PORTAL_Y + 0.18, 0.72)), (CRYPT_HW * 1.96, 0.08, 1.38), bevel=0.0)
    # Partially ajar iron crypt gate grating inside the dark arched portal
    for gx in (-0.24, -0.08, 0.08, 0.24):
        bm_add_cyl_between(bm_iron, Vector((CRYPT_X + gx, CRYPT_PORTAL_Y + 0.04, 0.10)), Vector((CRYPT_X + gx, CRYPT_PORTAL_Y + 0.04, 1.34)), 0.016, 0.016, segs=6)
    for gz in (0.42, 0.88, 1.18):
        bm_add_chamfer_box(bm_iron, Vector((CRYPT_X, CRYPT_PORTAL_Y + 0.04, gz)), (0.68, 0.028, 0.030), bevel=0.004)
    # Descending stone crypt steps stepping DOWN from ground/forecourt into the dark crypt!
    for si in range(4):
        sy = -1.36 + si * 0.22
        sh = 0.26 - si * 0.055
        bm_add_chamfer_box(
            bm_stone_l if si % 2 == 0 else bm_stone,
            Vector((CRYPT_X, sy, sh * 0.5)),
            (CRYPT_HW * 2.0 - 0.02, 0.21, sh),
            bevel=0.010,
        )
    # Forged iron wall lantern sconce with warm amber glow flanking the crypt entrance!
    add_wall_lantern(bm_iron, bm_glow, Vector((CRYPT_X - CRYPT_HW - 0.12, CRYPT_PORTAL_Y - 0.17, 1.14)), Vector((0, -1, 0)))

    # 3. Half-Ruined Square Stone Keep Tower (left-rear quadrant, hollow open interior!)
    KX, KY = -0.68, 0.42
    KHX, KHY = 0.82, 0.82   # outer footprint 1.64 x 1.64
    WT = 0.28               # thick fortress wall 0.28
    K_BASE_Z = PLINTH_Z - 0.02

    # Battered stone foundation skirt wrapping keep base (Z = 0.36..0.86)
    bm_add_chamfer_box(bm_stone_d, Vector((KX, KY, 0.60)), (KHX * 2.0 + 0.14, KHY * 2.0 + 0.14, 0.48), bevel=0.032)
    # Clean stone interior floor inside the keep (Z = 0.82) so looking into the ruined top reads crisply!
    bm_add_chamfer_box(bm_stone, Vector((KX, KY, 0.82)), (KHX * 2.0 - 0.16, KHY * 2.0 - 0.16, 0.12), bevel=0.010)
    # Interior ruined stone hearth breast against back wall inside keep
    bm_add_chamfer_box(bm_stone, Vector((KX - 0.10, KY + KHY - WT - 0.10, 1.75)), (0.64, 0.24, 1.85), bevel=0.014)
    bm_add_chamfer_box(bm_dark, Vector((KX - 0.10, KY + KHY - WT - 0.20, 1.14)), (0.38, 0.06, 0.46), bevel=0.0)

    # Build 4 thick keep walls with authentic jagged ruined upper heights!
    # Back (+Y) wall: intact left corner up to Z=4.06, stepping down gently toward right (+X) to Z=3.35
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (KX - KHX, KY + KHY - WT * 0.5),
        (KX + KHX, KY + KHY - WT * 0.5),
        WT, 0.84,
        height_fn=lambda t: 4.08 if t < 0.58 else (4.08 - (t - 0.58) * 1.95 + 0.12 * math.sin(t * 14.0)),
        course_h=0.25, block_w=0.38, rng=rng,
    )
    # Left (-X) wall: tall intact fortress corner at rear (t=1 -> Z=4.08), stepping down to Z=3.40 at front-left
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (KX - KHX + WT * 0.5, KY - KHY),
        (KX - KHX + WT * 0.5, KY + KHY),
        WT, 0.84,
        height_fn=lambda t: 3.42 + 0.66 * (t ** 0.85) + 0.08 * math.sin(t * 11.0),
        course_h=0.25, block_w=0.38, rng=rng,
    )
    # Front (-Y) wall: high on left (Z=3.45), dramatically breached down to Z=2.35 on right, plus keep doorway!
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (KX - KHX, KY - KHY + WT * 0.5),
        (KX + KHX, KY - KHY + WT * 0.5),
        WT, 0.84,
        height_fn=lambda t: (3.44 - 1.18 * (t ** 1.1)) + 0.14 * math.sin(t * 13.0),
        course_h=0.25, block_w=0.38, rng=rng,
        skip_fn=lambda t, z: (0.44 < t < 0.78 and z < 1.92),  # Keep doorway opening!
    )
    # Right (+X) wall: breached dramatically in center (Z=2.15..3.30) facing the courtyard
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (KX + KHX - WT * 0.5, KY - KHY),
        (KX + KHX - WT * 0.5, KY + KHY),
        WT, 0.84,
        height_fn=lambda t: 2.38 + 0.98 * (t ** 1.25) - 0.32 * math.sin(t * math.pi),
        course_h=0.25, block_w=0.38, rng=rng,
    )

    # Keep Ground-Floor Arched Doorway (on -Y keep face at X = KX + 0.18, hero-scale 1.54 tall!)
    KD_X = KX + 0.18
    KD_Y = KY - KHY
    # Dressed stone jamb quoins flanking the keep doorway
    for sx_j in (-1.0, 1.0):
        for ji in range(4):
            bm_add_chamfer_box(bm_stone_l if ji % 2 == 0 else bm_stone_d, Vector((KD_X + sx_j * 0.36, KD_Y - 0.01, 0.98 + ji * 0.26)), (0.14, 0.32, 0.24), bevel=0.012)
    bm_add_chamfer_box(bm_stone_l, Vector((KD_X, KD_Y - 0.02, 1.98)), (0.90, 0.35, 0.16), bevel=0.015)  # heavy stone lintel
    bm_add_chamfer_box(bm_dark, Vector((KD_X, KD_Y + 0.18, 1.38)), (0.64, 0.10, 1.12), bevel=0.0)
    # Heavy weathered studded oak door recessed cleanly inside doorway
    bm_add_chamfer_box(bm_oak, Vector((KD_X, KD_Y + 0.06, 1.38)), (0.60, 0.06, 1.08), bevel=0.008)
    for hz in (1.06, 1.38, 1.70):
        bm_add_chamfer_box(bm_iron, Vector((KD_X, KD_Y + 0.022, hz)), (0.56, 0.020, 0.042), bevel=0.004)
    # Two stone steps up from courtyard to keep door threshold
    bm_add_chamfer_box(bm_stone_l, Vector((KD_X, KD_Y - 0.18, 0.56)), (0.84, 0.24, 0.28), bevel=0.012)
    bm_add_chamfer_box(bm_stone, Vector((KD_X, KD_Y - 0.36, 0.49)), (0.88, 0.20, 0.14), bevel=0.010)

    # Corner Quoins on all 4 corners of the Keep (capped cleanly to each corner's jagged ruin height!)
    add_corner_quoins_tapered(
        bm_stone_l, KX, KY, KHX, KHY, KHX, KHY,
        0.86, 4.02, courses=11, q_len=0.28, q_short=0.14, q_thick=0.032,
        max_z_by_corner={(-1.0, 1.0): 4.04, (-1.0, -1.0): 3.38, (1.0, 1.0): 3.28, (1.0, -1.0): 2.34},
        rng=rng,
    )

    # Surviving Corbeled Battlements & Jagged Broken Merlons on the Tall Rear-Left Keep Crown (reaching Z ~4.48!)
    corb_z = 4.04
    # Surviving stringcourse & stone machicolation corbels along tall back-left L-corner!
    bm_add_chamfer_box(bm_stone_d, Vector((KX - 0.34, KY + KHY + 0.04, corb_z)), (1.12, 0.36, 0.13), bevel=0.016)
    bm_add_chamfer_box(bm_stone_d, Vector((KX - KHX - 0.04, KY + 0.24, corb_z)), (0.36, 1.30, 0.13), bevel=0.016)
    for ci in range(4):
        bm_add_chamfer_box(bm_stone_d, Vector((KX - KHX + 0.12 + ci * 0.28, KY + KHY + 0.05, corb_z - 0.15)), (0.11, 0.12, 0.15), bevel=0.012)
        bm_add_chamfer_box(bm_stone_d, Vector((KX - KHX - 0.05, KY + KHY - 0.12 - ci * 0.32, corb_z - 0.15)), (0.12, 0.11, 0.15), bevel=0.012)
    # Jagged surviving merlons peaking at Z = 4.48!
    merlon_specs = [
        # Rear-left corner L-merlon (tallest peak Z=4.48!)
        (Vector((KX - KHX + 0.10, KY + KHY - 0.08, 4.26)), (0.38, 0.36, 0.34), True, 4.46),
        # Back wall second intact merlon
        (Vector((KX - 0.16, KY + KHY - 0.08, 4.24)), (0.34, 0.28, 0.30), True, 4.42),
        # Left wall middle merlon (partially chipped!)
        (Vector((KX - KHX + 0.08, KY + 0.18, 4.21)), (0.28, 0.34, 0.26), True, 4.37),
        # Left wall front broken tooth
        (Vector((KX - KHX + 0.08, KY - 0.34, 3.88)), (0.26, 0.28, 0.22), False, 0.0),
    ]
    for mpos, msz, has_cap, cap_z in merlon_specs:
        bm_add_chamfer_box(bm_stone, mpos, msz, bevel=0.014)
        if has_cap:
            bm_add_chamfer_box(bm_stone_l, Vector((mpos.x, mpos.y, cap_z)), (msz[0] + 0.06, msz[1] + 0.06, 0.075), bevel=0.016)

    # Recessed Arrow-Slit Windows on intact keep flanks
    add_arrow_slit(bm_stone_l, bm_dark, Vector((KX - KHX, KY + 0.06, 2.02)), Vector((-1, 0, 0)), height=0.56)
    add_arrow_slit(bm_stone_l, bm_dark, Vector((KX - KHX, KY + 0.22, 3.16)), Vector((-1, 0, 0)), height=0.52)
    add_arrow_slit(bm_stone_l, bm_dark, Vector((KX - 0.18, KY + KHY, 2.10)), Vector((0, 1, 0)), height=0.56)
    add_arrow_slit(bm_stone_l, bm_dark, Vector((KX - 0.32, KY + KHY, 3.22)), Vector((0, 1, 0)), height=0.50)
    add_arrow_slit(bm_stone_l, bm_dark, Vector((KX - 0.36, KY - KHY, 2.48)), Vector((0, -1, 0)), height=0.50)

    # 4. Exposed Timber Floor Joist Stubs inside the Ruined Keep (Z = 2.08 and Z = 3.16)
    joist_specs = [
        # Lower story broken joists spanning out from left (-X) wall toward breached right edge
        (Vector((KX - KHX + 0.16, KY - 0.34, 2.08)), Vector((KX + 0.06, KY - 0.34, 2.06)), 0.11, 0.13),
        (Vector((KX - KHX + 0.16, KY + 0.04, 2.08)), Vector((KX + 0.46, KY + 0.04, 2.04)), 0.11, 0.14),
        (Vector((KX - KHX + 0.16, KY + 0.42, 2.08)), Vector((KX + KHX - 0.14, KY + 0.42, 2.08)), 0.12, 0.14),  # intact spanning joist!
        # Broken joist stub protruding slightly across the breached +X edge!
        (Vector((KX + 0.26, KY - 0.28, 2.08)), Vector((KX + KHX + 0.14, KY - 0.28, 2.05)), 0.11, 0.13),
        # Upper story prominent timber joist stubs projecting cleanly into open ruined sky!
        (Vector((KX - KHX + 0.16, KY + 0.36, 3.16)), Vector((KX + 0.26, KY + 0.36, 3.13)), 0.11, 0.13),
        (Vector((KX - KHX + 0.16, KY - 0.04, 3.16)), Vector((KX - 0.04, KY - 0.04, 3.11)), 0.11, 0.13),
        (Vector((KX - 0.22, KY + KHY - 0.16, 3.16)), Vector((KX - 0.22, KY + 0.24, 3.14)), 0.11, 0.13),
        (Vector((KX + 0.14, KY + KHY - 0.16, 3.16)), Vector((KX + 0.14, KY + 0.36, 3.12)), 0.10, 0.12),
        # Dramatic collapsed timber beam resting diagonally inside keep!
        (Vector((KX - 0.12, KY - 0.22, 0.88)), Vector((KX + 0.50, KY + 0.44, 2.08)), 0.12, 0.12),
    ]
    for p0, p1, w, t in joist_specs:
        bm_add_beam_between(bm_oak_lt, p0, p1, w, t, bevel=0.010)
    # 4 surviving weathered wooden floorboards resting on the upper & rear spanning joists
    for pi in range(4):
        bm_add_chamfer_box(bm_oak_lt if pi % 2 == 0 else bm_oak, Vector((KX - 0.36 + pi * 0.19, KY + 0.32, 2.16)), (0.165, 0.62, 0.045), rot_deg(0, 0, rng.uniform(-2, 2)), bevel=0.006)

    # 5. Attached Crumbling Curtain Wall with Broken Archway (extending +X from Keep to X = +1.48!)
    CW_Y = 0.46
    CW_T = 0.36
    ARCH_CX = 0.78
    ARCH_HW = 0.44
    ARCH_SPRING = 1.48
    # Main east curtain wall with open archway breach (X = +0.10 .. +1.48)
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (0.08, CW_Y), (1.50, CW_Y),
        CW_T, PLINTH_Z,
        height_fn=lambda t: (2.98 - 1.05 * (t ** 1.15)) + 0.16 * math.cos(t * 9.0),
        course_h=0.23, block_w=0.34, rng=rng,
        skip_fn=lambda t, z: (abs((0.08 + t * 1.42) - ARCH_CX) < (ARCH_HW if z < ARCH_SPRING else max(0.0, ARCH_HW * math.sqrt(max(0.0, 1.0 - ((z - ARCH_SPRING) / 0.52) ** 2)))) and z < ARCH_SPRING + 0.54),
    )
    # Broken Pointed/Medieval Arch Voussoirs on the curtain archway (upper-right stones crumbled away!)
    bm_add_pointed_arch_voussoirs(
        bm_stone_l, bm_stone,
        center_x=ARCH_CX, center_y=CW_Y,
        spring_z=ARCH_SPRING, half_w=ARCH_HW, apex_rise=0.52,
        thickness_y=CW_T + 0.05, ring_thick=0.16, n_per_side=4,
        skip_indices={4, 5},  # Authentic broken archway breach on upper-right haunch!
        axis="X", bevel=0.011,
    )
    # Surviving wall-walk corbels on intact left stretch of curtain wall
    for cx_c in (0.24, 0.48):
        bm_add_chamfer_box(bm_stone_d, Vector((cx_c, CW_Y - CW_T * 0.5 - 0.05, 2.66)), (0.12, 0.12, 0.14), bevel=0.012)
    bm_add_chamfer_box(bm_stone_l, Vector((0.36, CW_Y - 0.04, 2.86)), (0.48, 0.42, 0.08), bevel=0.014)

    # Crumbling East Corner Return Wall (X = +1.42, Y = +0.52 .. -0.42) connecting curtain down to crypt corner!
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (1.42, 0.54), (1.42, -0.50),
        0.32, PLINTH_Z,
        height_fn=lambda t: 1.98 - 0.85 * (t ** 1.1) + 0.12 * math.sin(t * 10.0),
        course_h=0.22, block_w=0.34, rng=rng,
    )
    # Low Ruined Front-Left Courtyard Curtain Corner (shifted west so the Keep doorway stays clearly visible!)
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (-1.50, -1.18), (-0.82, -1.18),
        0.28, PLINTH_Z,
        height_fn=lambda t: 1.38 - 0.52 * (t ** 1.2) + 0.08 * math.sin(t * 9.0),
        course_h=0.22, block_w=0.30, rng=rng,
    )
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (-1.46, -1.16), (-1.46, -0.44),
        0.28, PLINTH_Z,
        height_fn=lambda t: 1.32 - 0.35 * (t ** 1.1),
        course_h=0.22, block_w=0.30, rng=rng,
    )

    # 6. Climbing Ivy Vines, Moss Pads, Scattered Fallen Masonry & Alpine Grass Tufts
    # Ivy climbing up the front-left corner of the keep + creeping over the broken curtain arch!
    ivy_paths = [
        [
            Vector((KX - KHX - 0.03, KY - 0.55, 0.48)),
            Vector((KX - KHX - 0.04, KY - 0.42, 1.18)),
            Vector((KX - KHX - 0.04, KY - 0.24, 1.92)),
            Vector((KX - KHX - 0.03, KY - 0.10, 2.68)),
            Vector((KX - KHX - 0.02, KY + 0.08, 3.32)),
        ],
        [
            Vector((KX - 0.52, KY - KHY - 0.03, 0.52)),
            Vector((KX - 0.46, KY - KHY - 0.04, 1.28)),
            Vector((KX - 0.62, KY - KHY - 0.04, 2.15)),
            Vector((KX - 0.74, KY - KHY - 0.03, 2.95)),
        ],
        [
            Vector((0.26, CW_Y - CW_T * 0.5 - 0.03, 0.50)),
            Vector((0.32, CW_Y - CW_T * 0.5 - 0.04, 1.32)),
            Vector((0.44, CW_Y - CW_T * 0.5 - 0.03, 2.02)),
            Vector((0.68, CW_Y - CW_T * 0.5 - 0.02, 2.18)),
        ],
        [
            Vector((KX + 0.36, KY + KHY + 0.03, 0.54)),
            Vector((KX + 0.24, KY + KHY + 0.04, 1.48)),
            Vector((KX + 0.14, KY + KHY + 0.03, 2.45)),
        ],
    ]
    for path in ivy_paths:
        bm_add_ivy_vine(bm_vine, bm_ivy, bm_moss_l, path, rng, leaf_size=0.095, leaves_per_seg=4)

    # Moss pads perched on broken battlements, arch top, crypt coping & rocky ledges
    moss_spots = [
        (Vector((KX - KHX + 0.10, KY + KHY - 0.08, 4.50)), (0.16, 0.14, 0.045)),
        (Vector((KX - 0.16, KY + KHY - 0.08, 4.46)), (0.14, 0.11, 0.040)),
        (Vector((KX - KHX + 0.08, KY - 0.34, 3.98)), (0.14, 0.13, 0.044)),
        (Vector((0.36, CW_Y, 2.91)), (0.18, 0.14, 0.046)),
        (Vector((1.42, 0.10, 1.82)), (0.15, 0.16, 0.046)),
        (Vector((-1.22, -1.14, 1.38)), (0.18, 0.12, 0.045)),
        (Vector((CRYPT_X + 0.49, -0.92, 0.69)), (0.15, 0.20, 0.042)),
        (Vector((-1.42, -0.62, PLINTH_Z + 0.02)), (0.24, 0.20, 0.048)),
        (Vector((0.18, -0.35, PLINTH_Z + 0.02)), (0.22, 0.18, 0.045)),
        (Vector((1.22, 1.12, PLINTH_Z + 0.02)), (0.24, 0.20, 0.048)),
        (Vector((-0.92, -1.52, 0.05)), (0.24, 0.18, 0.048)),
        (Vector((1.62, -0.65, 0.05)), (0.20, 0.22, 0.048)),
    ]
    for mi, (mp, mr) in enumerate(moss_spots):
        bm_add_moss_pad(bm_moss if mi % 2 == 0 else bm_moss_l, mp, mr, rot_deg(0, 0, rng.uniform(0, 180)), seed=200 + mi)

    # Scattered fallen masonry blocks in courtyard & around rocky plinth
    rubble_specs = [
        (Vector((0.92, 0.10, PLINTH_Z + 0.10)), (0.28, 0.22, 0.20), rot_deg(8, -12, 26)),
        (Vector((0.72, 0.84, PLINTH_Z + 0.09)), (0.24, 0.20, 0.18), rot_deg(-6, 9, -32)),
        (Vector((1.16, 0.72, PLINTH_Z + 0.08)), (0.22, 0.16, 0.16), rot_deg(5, 11, 48)),
        (Vector((-0.92, -0.82, PLINTH_Z + 0.09)), (0.25, 0.20, 0.18), rot_deg(-8, 5, 18)),
        (Vector((-0.24, -1.24, PLINTH_Z + 0.08)), (0.22, 0.18, 0.16), rot_deg(6, -9, -20)),
        (Vector((0.20, -1.52, 0.09)), (0.28, 0.22, 0.18), rot_deg(5, -6, 35)),
        (Vector((-1.54, -1.48, 0.10)), (0.30, 0.24, 0.20), rot_deg(-7, 10, -25)),
        (Vector((1.62, 0.22, 0.10)), (0.26, 0.22, 0.20), rot_deg(9, 6, 62)),
        # Rubble inside the keep floor
        (Vector((KX + 0.25, KY - 0.12, 0.96)), (0.24, 0.20, 0.18), rot_deg(12, -8, 22)),
        (Vector((KX - 0.30, KY + 0.18, 0.94)), (0.22, 0.18, 0.16), rot_deg(-9, 11, -40)),
    ]
    for ri, (rp, rs, rr) in enumerate(rubble_specs):
        tbm = bm_stone_l if ri % 3 == 0 else (bm_stone if ri % 3 == 1 else bm_stone_d)
        bm_add_chamfer_box(tbm, rp, rs, rr, bevel=0.014, wear=0.006, seed=310 + ri)

    # Alpine grass tufts around plinth base
    tuft_pts = [
        (-1.68, -1.24, 0.02), (-1.12, -1.58, 0.02), (-0.18, -1.54, 0.02),
        (1.48, -1.42, 0.02), (1.76, -0.68, 0.02), (1.78, 0.44, 0.02),
        (1.48, 1.48, 0.02), (0.12, 1.62, 0.02), (-1.42, 1.54, 0.02), (-1.80, 0.12, 0.02),
    ]
    for ti, tp in enumerate(tuft_pts):
        bm_add_grass_tuft(bm_moss_l if ti % 2 == 0 else bm_moss, tp, blades=6, height=0.16, spread=0.09, seed=400 + ti)

    parts = [
        ("Ch_Rock", bm_rock, mat_rock, False),
        ("Ch_RockLight", bm_rock_l, mat_rock_l, False),
        ("Ch_Stone", bm_stone, mat_stone, False),
        ("Ch_StoneLight", bm_stone_l, mat_stone_l, False),
        ("Ch_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Ch_Oak", bm_oak, mat_oak, False),
        ("Ch_OakLight", bm_oak_lt, mat_oak_lt, False),
        ("Ch_Iron", bm_iron, mat_iron, True),
        ("Ch_DarkVoid", bm_dark, mat_dark, False),
        ("Ch_Moss", bm_moss, mat_moss, True),
        ("Ch_MossLight", bm_moss_l, mat_moss_l, True),
        ("Ch_Ivy", bm_ivy, mat_ivy, True),
        ("Ch_Vine", bm_vine, mat_vine, True),
        ("Ch_LanternGlow", bm_glow, mat_glow, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_chateau_ruin", objs, mobile_target_tris=9500)


# ===========================================================================
# 2. TERRAIN_ABBEY_CLOISTER — Sunken Abbey of Sainte-Croix (~3.8 x 3.0, H ~4.2)
# ===========================================================================

def build_terrain_abbey_cloister():
    clear_scene()
    rng = random.Random(602)
    objs = []

    mat_stone = make_pbr_mat("Ab_Stone", "#8a8477", roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("Ab_StoneLight", "#9e988a", roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Ab_StoneDark", "#6c675d", roughness=0.86, mobile_mat_type=0)
    mat_mortar = make_pbr_mat("Ab_Mortar", "#504d46", roughness=0.90, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Ab_Oak", "#493524", roughness=0.82, mobile_mat_type=0)
    mat_bronze = make_pbr_mat("Ab_BronzeBell", "#7c6e46", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_verdigris = make_pbr_mat("Ab_Verdigris", "#587662", metallic=0.45, roughness=0.56, mobile_mat_type=1)
    mat_iron = make_pbr_mat("Ab_Iron", "#2b2d32", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_dark = make_pbr_mat("Ab_SlitDark", "#1b1a19", roughness=0.94, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Ab_Moss", "#445a2d", roughness=0.86, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("Ab_MossLight", "#5d7438", roughness=0.84, mobile_mat_type=0)
    mat_wax = make_pbr_mat("Ab_CandleWax", "#e8dec2", roughness=0.68, mobile_mat_type=0)
    mat_flame = make_pbr_mat(
        "Ab_CandleFlame",
        "#ff9918",
        roughness=0.18,
        emission_hex="#ff8c14",
        emission_strength=3.2,
        mobile_mat_type=3,
    )
    mat_flame_core = make_pbr_mat(
        "Ab_FlameCore",
        "#ffdd66",
        roughness=0.15,
        emission_hex="#ffdd55",
        emission_strength=3.8,
        mobile_mat_type=3,
    )

    bm_stone = bmesh.new()
    bm_stone_l = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_mortar = bmesh.new()
    bm_oak = bmesh.new()
    bm_bronze = bmesh.new()
    bm_verdigris = bmesh.new()
    bm_iron = bmesh.new()
    bm_dark = bmesh.new()
    bm_moss = bmesh.new()
    bm_moss_l = bmesh.new()
    bm_wax = bmesh.new()
    bm_flame = bmesh.new()
    bm_core = bmesh.new()

    DECK_Z = 0.24
    # 1. Sunken Abbey Mossy Flagstone Plinth (footprint ~3.72 x 2.86, top Z=0.24)
    bm_add_chamfer_box(bm_mortar, Vector((0.0, 0.02, (DECK_Z - 0.03) * 0.5)), (3.62, 2.74, DECK_Z - 0.03), bevel=0.018)
    # Beveled perimeter kerb stones wrapping the plinth
    for k in range(9):
        kx = -1.64 + k * 0.41
        for sy in (-1.34, 1.38):
            bm_add_chamfer_box(bm_stone_d if k % 2 == 0 else bm_stone, Vector((kx, sy, DECK_Z * 0.5)), (0.39, 0.14, DECK_Z), bevel=0.012)
    for k in range(6):
        ky = -1.10 + k * 0.44
        for sx in (-1.78, 1.78):
            bm_add_chamfer_box(bm_stone if k % 2 == 0 else bm_stone_d, Vector((sx, ky, DECK_Z * 0.5)), (0.14, 0.42, DECK_Z), bevel=0.012)

    # Individual weathered nave & cloister flagstones (Z = 0.20..0.242)
    nx_f, ny_f = 8, 6
    fw, fd = 3.36 / nx_f, 2.48 / ny_f
    for iy in range(ny_f):
        for ix in range(nx_f):
            fx = -1.68 + (ix + 0.5) * fw
            fy = -1.22 + (iy + 0.5) * fd
            # Skip a couple of cracked sunken slabs for ruined character (mortar bed shows cleanly underneath!)
            if (ix == 4 and iy == 3) or (ix == 2 and iy == 4):
                continue
            target = bm_stone if ((ix + iy) % 2 == 0) else bm_stone_l
            bm_add_chamfer_box(
                target,
                Vector((fx, fy, DECK_Z - 0.022 + rng.uniform(-0.005, 0.005))),
                (fw - 0.022, fd - 0.022, 0.048),
                rot_deg(rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), rng.uniform(-1.5, 1.5)),
                bevel=0.008,
            )

    # Broad entry steps in front of the West Gothic Portal (X = -0.26, Y = -1.46)
    PORTAL_X = -0.26
    FACADE_Y = -0.96
    FACADE_T = 0.34
    bm_add_chamfer_box(bm_stone_l, Vector((PORTAL_X, -1.36, 0.06)), (1.36, 0.26, 0.12), bevel=0.012)
    bm_add_chamfer_box(bm_stone, Vector((PORTAL_X, -1.20, 0.12)), (1.26, 0.26, 0.24), bevel=0.012)

    # 2. Weathered West Facade with Pointed Gothic Portal Arch & Pierced Broken Rose Window!
    PORTAL_HW = 0.54
    PORTAL_SPRING = 1.24  # apex at 1.24 + 0.68 = 1.92 (tall enough for heroes!)
    PORTAL_RISE = 0.68

    # Lower facade piers flanking the portal (X: -1.48..-0.80 and +0.28..+1.10, Z = DECK_Z .. 2.12)
    bm_add_chamfer_box(bm_stone, Vector((-1.14, FACADE_Y, 0.5 * (DECK_Z + 2.14))), (0.68, FACADE_T, 2.14 - DECK_Z), bevel=0.016)
    bm_add_chamfer_box(bm_stone, Vector((0.68, FACADE_Y, 0.5 * (DECK_Z + 2.14))), (0.80, FACADE_T, 2.14 - DECK_Z), bevel=0.016)
    # Recessed inner jamb colonnettes flanking the Gothic portal!
    for sx in (-1.0, 1.0):
        jx = PORTAL_X + sx * (PORTAL_HW + 0.04)
        for dy_j in (-0.09, 0.09):
            bm_add_cyl_between(bm_stone_l, Vector((jx, FACADE_Y + dy_j, DECK_Z + 0.08)), Vector((jx, FACADE_Y + dy_j, PORTAL_SPRING - 0.06)), 0.052, 0.048, segs=8)
        # Jamb plinth & capital
        bm_add_chamfer_box(bm_stone_l, Vector((jx, FACADE_Y, DECK_Z + 0.06)), (0.16, FACADE_T + 0.06, 0.12), bevel=0.012)
        bm_add_chamfer_box(bm_stone_l, Vector((jx, FACADE_Y, PORTAL_SPRING - 0.02)), (0.18, FACADE_T + 0.08, 0.10), bevel=0.012)

    # Outer & inner layered Gothic pointed portal archivolts!
    bm_add_pointed_arch_voussoirs(
        bm_stone_l, bm_stone,
        center_x=PORTAL_X, center_y=FACADE_Y,
        spring_z=PORTAL_SPRING, half_w=PORTAL_HW, apex_rise=PORTAL_RISE,
        thickness_y=FACADE_T + 0.06, ring_thick=0.17, n_per_side=5,
        axis="X", bevel=0.011,
    )
    bm_add_pointed_arch_voussoirs(
        bm_stone_d, bm_stone_l,
        center_x=PORTAL_X, center_y=FACADE_Y,
        spring_z=PORTAL_SPRING + 0.02, half_w=PORTAL_HW + 0.16, apex_rise=PORTAL_RISE + 0.14,
        thickness_y=FACADE_T + 0.12, ring_thick=0.085, n_per_side=5,
        axis="X", bevel=0.009,
    )
    # Spandrel masonry triangles left & right of portal arch up to horizontal stringcourse at Z = 2.14
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone, Vector((PORTAL_X + sx * 0.56, FACADE_Y, 1.92)), (0.42, FACADE_T - 0.01, 0.44), bevel=0.012)
    # Horizontal molded stringcourse separating Portal from Rose Window zone (Z = 2.14)
    bm_add_chamfer_box(bm_stone_l, Vector((-0.24, FACADE_Y, 2.15)), (2.42, FACADE_T + 0.10, 0.10), bevel=0.014)

    # 3. PIERCED STONE ROSE-WINDOW TRACERY RING (PARTIALLY BROKEN!) above Portal (Z = 2.74, R = 0.46)
    ROSE_X = PORTAL_X
    ROSE_Z = 2.74
    ROSE_R_IN = 0.44
    ROSE_R_OUT = 0.55

    # Build true pierced circular wall aperture around the rose window!
    # 16 angular sectors around the circle; sectors 1..3 (upper-right ~22°..68°) are authentically crumbled away!
    rose_segs = 16
    broken_sectors = {1, 2}  # upper-right breach in the rose window & gable!
    y_f = FACADE_Y - FACADE_T * 0.5
    y_b = FACADE_Y + FACADE_T * 0.5

    def facade_outer_pt(ang):
        # Maps circular angle cleanly to the gabled west facade outer boundary!
        ca, sa = math.cos(ang), math.sin(ang)
        # Left edge at X = -1.04 (meets bell tower), right edge at X = +0.96, bottom at Z = 2.18, pitched gable roof peaking at (-0.26, 3.68)
        t_candidates = []
        if ca < -1e-4:
            t_candidates.append((-1.04 - ROSE_X) / ca)
        if ca > 1e-4:
            t_candidates.append((0.96 - ROSE_X) / ca)
        if sa < -1e-4:
            t_candidates.append((2.18 - ROSE_Z) / sa)
        # Gable roof lines: Z = 3.68 - 0.72 * |X - ROSE_X|
        # -> ROSE_Z + t*sa = 3.68 - 0.72 * t*|ca| -> t*(sa + 0.72*|ca|) = 3.68 - ROSE_Z
        denom = sa + 0.72 * abs(ca)
        if denom > 1e-4:
            t_candidates.append((3.68 - ROSE_Z) / denom)
        t = min([tc for tc in t_candidates if tc > ROSE_R_IN + 0.04], default=0.72)
        return ROSE_X + ca * t, ROSE_Z + sa * t

    for k in range(rose_segs):
        if k in broken_sectors:
            continue
        a0 = 2.0 * math.pi * k / rose_segs
        a1 = 2.0 * math.pi * (k + 1) / rose_segs
        # Inner aperture ring vertices
        ix0, iz0 = ROSE_X + math.cos(a0) * ROSE_R_IN, ROSE_Z + math.sin(a0) * ROSE_R_IN
        ix1, iz1 = ROSE_X + math.cos(a1) * ROSE_R_IN, ROSE_Z + math.sin(a1) * ROSE_R_IN
        ox0, oz0 = facade_outer_pt(a0)
        ox1, oz1 = facade_outer_pt(a1)
        # Clip outer right side down slightly to create asymmetric ruined gable profile
        if ox0 > 0.45 and oz0 > 2.82:
            oz0 = 2.82
        if ox1 > 0.45 and oz1 > 2.82:
            oz1 = 2.82

        tbm = bm_stone if (k % 2 == 0) else bm_stone_d
        tmp = bmesh.new()
        vf = [
            tmp.verts.new(Vector((ix0, y_f, iz0))),
            tmp.verts.new(Vector((ix1, y_f, iz1))),
            tmp.verts.new(Vector((ox1, y_f, oz1))),
            tmp.verts.new(Vector((ox0, y_f, oz0))),
        ]
        vb = [
            tmp.verts.new(Vector((ix0, y_b, iz0))),
            tmp.verts.new(Vector((ix1, y_b, iz1))),
            tmp.verts.new(Vector((ox1, y_b, oz1))),
            tmp.verts.new(Vector((ox0, y_b, oz0))),
        ]
        tmp.faces.new(vf)
        tmp.faces.new(list(reversed(vb)))
        for e in range(4):
            ne = (e + 1) % 4
            tmp.faces.new((vf[e], vf[ne], vb[ne], vb[e]))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        vmap = [tbm.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                tbm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()

        # Sculpted proud stone rose-window frame voussoir around inner ring!
        am = 0.5 * (a0 + a1)
        bm_add_chamfer_box(
            bm_stone_l,
            Vector((ROSE_X + math.cos(am) * (ROSE_R_IN + 0.045), FACADE_Y, ROSE_Z + math.sin(am) * (ROSE_R_IN + 0.045))),
            (0.11, FACADE_T + 0.07, 0.19),
            Matrix.Rotation(-am, 3, "Y"),
            bevel=0.010,
        )

    # Interior Stone Rose-Window Wheel Tracery: central oculus ring + 8 radial spokes (2 upper-right broken!)
    oc_segs = 12
    oc_r = 0.125
    for k in range(oc_segs):
        a0 = 2.0 * math.pi * k / oc_segs
        a1 = 2.0 * math.pi * (k + 1) / oc_segs
        p0 = Vector((ROSE_X + math.cos(a0) * oc_r, FACADE_Y, ROSE_Z + math.sin(a0) * oc_r))
        p1 = Vector((ROSE_X + math.cos(a1) * oc_r, FACADE_Y, ROSE_Z + math.sin(a1) * oc_r))
        bm_add_cyl_between(bm_stone_l, p0, p1, 0.026, 0.026, segs=6)

    for si in range(8):
        ang = math.radians(si * 45.0)
        ca, sa = math.cos(ang), math.sin(ang)
        is_broken_spoke = (si == 1)  # 45 deg upper-right spoke snapped short!
        r_end = 0.24 if is_broken_spoke else (ROSE_R_IN + 0.02)
        p_in = Vector((ROSE_X + ca * oc_r, FACADE_Y, ROSE_Z + sa * oc_r))
        p_out = Vector((ROSE_X + ca * r_end, FACADE_Y, ROSE_Z + sa * r_end))
        bm_add_cyl_between(bm_stone_l, p_in, p_out, 0.024, 0.022, segs=6)
        # Gothic cusp archlets connecting intact adjacent spokes near outer rim!
        if not is_broken_spoke and ((si + 1) % 8 != 1):
            a_next = math.radians(((si + 1) % 8) * 45.0)
            a_mid = math.radians(si * 45.0 + 22.5)
            p_a = Vector((ROSE_X + math.cos(ang) * 0.34, FACADE_Y, ROSE_Z + math.sin(ang) * 0.34))
            p_m = Vector((ROSE_X + math.cos(a_mid) * 0.41, FACADE_Y, ROSE_Z + math.sin(a_mid) * 0.41))
            p_b = Vector((ROSE_X + math.cos(a_next) * 0.34, FACADE_Y, ROSE_Z + math.sin(a_next) * 0.34))
            bm_add_cyl_between(bm_stone_l, p_a, p_m, 0.019, 0.019, segs=6)
            bm_add_cyl_between(bm_stone_l, p_m, p_b, 0.019, 0.019, segs=6)

    # Weathered coping stones strictly seated ON the intact left gable slope (ZERO floating overhang!)
    for gi in range(3):
        t = gi / 2.0
        gx = -0.94 + t * 0.44
        gz = 3.20 + t * 0.32
        bm_add_chamfer_box(bm_stone_l, Vector((gx, FACADE_Y, gz)), (0.25, FACADE_T + 0.08, 0.09), Matrix.Rotation(math.radians(-35), 3, "Y"), bevel=0.012)
    # Organic jagged ruined stone blocks stepping along the broken upper-right rose-window gable breach!
    breach_stones = [
        (Vector((-0.34, FACADE_Y, 3.52)), (0.24, FACADE_T + 0.02, 0.16), rot_deg(0, -14, 0)),
        (Vector((0.28, FACADE_Y, 2.86)), (0.24, FACADE_T + 0.02, 0.16), rot_deg(0, 6, 0)),
        (Vector((0.54, FACADE_Y, 2.84)), (0.26, FACADE_T + 0.02, 0.18), rot_deg(0, -4, 0)),
        (Vector((0.80, FACADE_Y, 2.74)), (0.26, FACADE_T + 0.02, 0.20), rot_deg(0, 3, 0)),
    ]
    for bpos, bsz, brot in breach_stones:
        bm_add_chamfer_box(bm_stone_l, bpos, bsz, brot, bevel=0.012)
    # Subtle rustic relief stones on lower right facade pier so texture matches the bell-cote tower
    add_rustic_wall_stones(bm_stone_l, Vector((0.72, FACADE_Y - FACADE_T * 0.5, 1.25)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.55, 0.45, 2.00, count=6, depth=0.026, rng=rng)
    add_rustic_wall_stones(bm_stone_l, Vector((0.72, FACADE_Y + FACADE_T * 0.5, 1.25)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.55, 0.45, 2.00, count=6, depth=0.026, rng=rng)

    # 4. Stepped Gothic Stone Buttresses flanking West Facade!
    buttress_xs = [-0.94, 0.42, 1.06]
    for bi, bx in enumerate(buttress_xs):
        top_h = 3.12 if bi == 0 else (2.78 if bi == 1 else 2.38)
        # Lower deep plinth buttress tier (Z = DECK_Z .. 1.32)
        bm_add_chamfer_box(bm_stone_d, Vector((bx, FACADE_Y - 0.28, 0.5 * (DECK_Z + 1.32))), (0.26, 0.34, 1.32 - DECK_Z), bevel=0.014)
        # Sloped drip weathering cap 1
        bm_add_chamfer_box(bm_stone_l, Vector((bx, FACADE_Y - 0.30, 1.35)), (0.30, 0.38, 0.09), Matrix.Rotation(math.radians(18), 3, "X"), bevel=0.012)
        # Mid stepped buttress tier (Z = 1.34 .. 2.16)
        bm_add_chamfer_box(bm_stone, Vector((bx, FACADE_Y - 0.22, 0.5 * (1.34 + 2.16))), (0.24, 0.24, 0.82), bevel=0.013)
        bm_add_chamfer_box(bm_stone_l, Vector((bx, FACADE_Y - 0.23, 2.19)), (0.28, 0.28, 0.08), Matrix.Rotation(math.radians(18), 3, "X"), bevel=0.012)
        # Upper slender buttress tier
        if top_h > 2.30:
            bm_add_chamfer_box(bm_stone, Vector((bx, FACADE_Y - 0.18, 0.5 * (2.20 + top_h))), (0.20, 0.16, top_h - 2.20), bevel=0.012)
            bm_add_chamfer_box(bm_stone_l, Vector((bx, FACADE_Y - 0.19, top_h + 0.03)), (0.24, 0.20, 0.08), Matrix.Rotation(math.radians(20), 3, "X"), bevel=0.012)

    # 5. Asymmetric Stone Bell-Cote Tower with Hanging Bronze Bell (left-front, X=-1.36, Y=-0.88, H ~4.20!)
    BT_X, BT_Y = -1.36, -0.88
    BT_HX, BT_HY = 0.40, 0.38  # 0.80 x 0.76
    # Battered lower tower shaft (Z = DECK_Z .. 2.74)
    bm_add_chamfer_box(bm_stone_d, Vector((BT_X, BT_Y, 0.50)), (BT_HX * 2.0 + 0.10, BT_HY * 2.0 + 0.10, 0.54), bevel=0.022)
    bm_add_chamfer_box(bm_stone, Vector((BT_X, BT_Y, 1.74)), (BT_HX * 2.0, BT_HY * 2.0, 2.02), bevel=0.016)
    add_corner_quoins_tapered(
        bm_stone_l, BT_X, BT_Y, BT_HX, BT_HY, BT_HX, BT_HY,
        0.78, 2.70, courses=7, q_len=0.22, q_short=0.12, q_thick=0.026, rng=rng,
    )
    # Tall Gothic lancet slit on bell-tower front & outer left face
    add_arrow_slit(bm_stone_l, bm_dark, Vector((BT_X, BT_Y - BT_HY, 1.78)), Vector((0, -1, 0)), height=0.68, width=0.22, cross=False)
    add_arrow_slit(bm_stone_l, bm_dark, Vector((BT_X - BT_HX, BT_Y, 1.78)), Vector((-1, 0, 0)), height=0.68, width=0.22, cross=False)
    # Belfry cornice stringcourse (Z = 2.76)
    bm_add_chamfer_box(bm_stone_l, Vector((BT_X, BT_Y, 2.76)), (BT_HX * 2.0 + 0.14, BT_HY * 2.0 + 0.14, 0.11), bevel=0.016)

    # Open Gothic Bell-Cote Belfry (4 slender corner piers from Z = 2.80..3.64 so the bell is visible from ALL 4 angles!)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bm_add_chamfer_box(bm_stone, Vector((BT_X + sx * 0.28, BT_Y + sy * 0.26, 3.22)), (0.20, 0.20, 0.84), bevel=0.012)
    # Pointed belfry arches on front (-Y) and back (+Y)
    for sy in (-1.0, 1.0):
        bm_add_pointed_arch_voussoirs(
            bm_stone_l, bm_stone,
            center_x=BT_X, center_y=BT_Y + sy * 0.26,
            spring_z=3.34, half_w=0.19, apex_rise=0.28,
            thickness_y=0.22, ring_thick=0.11, n_per_side=3,
            axis="X", bevel=0.008,
        )
    # Side belfry lintels + weathered stone pyramidal gable cap (Z = 3.64..4.02)
    bm_add_chamfer_box(bm_stone_l, Vector((BT_X, BT_Y, 3.66)), (BT_HX * 2.0 + 0.14, BT_HY * 2.0 + 0.14, 0.10), bevel=0.014)
    # Tapered stone spirelet cap (3 stepped chamfered pyramid courses)
    bm_add_chamfer_box(bm_stone_d, Vector((BT_X, BT_Y, 3.79)), (0.72, 0.68, 0.16), bevel=0.025)
    bm_add_chamfer_box(bm_stone, Vector((BT_X, BT_Y, 3.93)), (0.48, 0.45, 0.14), bevel=0.022)
    bm_add_chamfer_box(bm_stone_l, Vector((BT_X, BT_Y, 4.03)), (0.26, 0.24, 0.10), bevel=0.018)
    # Slightly weathered tilted stone cross finial crowning the bell-cote at Z = 4.22!
    cross_rot = rot_deg(3, -5, 0)
    bm_add_chamfer_box(bm_stone_l, Vector((BT_X, BT_Y, 4.15)), (0.065, 0.065, 0.22), cross_rot, bevel=0.008)
    bm_add_chamfer_box(bm_stone_l, Vector((BT_X, BT_Y, 4.17)), (0.18, 0.060, 0.058), cross_rot, bevel=0.008)

    # Heavy Oak Yoke Beam & Hanging Weathered Patinated Bronze Bell inside the open Belfry!
    bm_add_beam_between(bm_oak, Vector((BT_X - 0.30, BT_Y, 3.46)), Vector((BT_X + 0.30, BT_Y, 3.46)), 0.09, 0.09, bevel=0.008)
    bm_add_chamfer_box(bm_iron, Vector((BT_X, BT_Y, 3.42)), (0.11, 0.11, 0.10), bevel=0.006)
    # Sculpted flared bronze church bell (lathed rings!)
    bell_z_top = 3.38
    bell_prof = [
        (0.00, 0.055),
        (-0.05, 0.088),
        (-0.14, 0.108),
        (-0.24, 0.132),
        (-0.31, 0.172),  # iconic flared bell lip!
        (-0.33, 0.164),
    ]
    b_segs = 14
    b_rings = []
    for dz, rr in bell_prof:
        b_rings.append([
            bm_bronze.verts.new(Vector((BT_X + math.cos(2.0 * math.pi * k / b_segs) * rr, BT_Y + math.sin(2.0 * math.pi * k / b_segs) * rr, bell_z_top + dz)))
            for k in range(b_segs)
        ])
    for ri in range(len(b_rings) - 1):
        ra, rb = b_rings[ri], b_rings[ri + 1]
        for k in range(b_segs):
            nk = (k + 1) % b_segs
            bm_bronze.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bronze.faces.new(list(reversed(b_rings[0])))
    bm_bronze.faces.new(b_rings[-1])
    # Verdigris patina ring around bell shoulder + iron clapper peeking out bottom!
    bm_add_cyl_between(bm_verdigris, Vector((BT_X, BT_Y, bell_z_top - 0.12)), Vector((BT_X, BT_Y, bell_z_top - 0.05)), 0.108, 0.092, segs=12)
    bm_add_cyl_between(bm_iron, Vector((BT_X, BT_Y, bell_z_top - 0.30)), Vector((BT_X, BT_Y, bell_z_top - 0.39)), 0.015, 0.028, segs=8)

    # 6. Crumbling Side Cloister Arcade of 3 Pointed Arches on Slender Columns (right side, X = +1.34!)
    CL_X = 1.34
    # Low beveled cloister parapet wall running from Y = -0.86 to Y = +1.18 (Z = DECK_Z .. 0.72)
    bm_add_chamfer_box(bm_stone, Vector((CL_X, 0.16, 0.47)), (0.28, 2.08, 0.46), bevel=0.014)
    bm_add_chamfer_box(bm_stone_l, Vector((CL_X, 0.16, 0.71)), (0.34, 2.12, 0.07), bevel=0.012)

    # 4 Cloister Piers / Slender Columns spacing 3 Pointed Gothic Arches (span = 0.64 each!)
    col_ys = [-0.82, -0.16, 0.50, 1.16]
    COL_TOP_Z = 1.62
    for ci, cy in enumerate(col_ys):
        is_end_pier = (ci == 0 or ci == 3)
        if is_end_pier:
            # Sturdier square end piers at front & rear corners of cloister arcade
            h_p = 2.48 if ci == 0 else 1.98
            bm_add_chamfer_box(bm_stone, Vector((CL_X, cy, 0.5 * (DECK_Z + h_p))), (0.30, 0.28, h_p - DECK_Z), bevel=0.014)
            bm_add_chamfer_box(bm_stone_l, Vector((CL_X, cy, COL_TOP_Z)), (0.34, 0.32, 0.09), bevel=0.012)
        else:
            # Slender paired Gothic cloister columns on molded plinth + flared foliate capitals!
            bm_add_chamfer_box(bm_stone_l, Vector((CL_X, cy, 0.79)), (0.26, 0.24, 0.10), bevel=0.010)
            bm_add_cyl_between(bm_stone_l, Vector((CL_X, cy, 0.84)), Vector((CL_X, cy, COL_TOP_Z - 0.10)), 0.088, 0.082, segs=10)
            # Molded necking ring + flared Gothic capital
            bm_add_cyl_between(bm_stone_l, Vector((CL_X, cy, COL_TOP_Z - 0.12)), Vector((CL_X, cy, COL_TOP_Z - 0.03)), 0.086, 0.132, segs=10)
            bm_add_chamfer_box(bm_stone_l, Vector((CL_X, cy, COL_TOP_Z + 0.01)), (0.28, 0.26, 0.07), bevel=0.010)

    # 3 Pointed Gothic Cloister Arches spanning between the 4 columns (3rd rear arch partially broken!)
    for ai in range(3):
        cy_mid = 0.5 * (col_ys[ai] + col_ys[ai + 1])
        skip_set = {4, 5} if (ai == 2) else None  # 3rd cloister arch crumbling at rear!
        bm_add_pointed_arch_voussoirs(
            bm_stone_l, bm_stone,
            center_x=CL_X, center_y=cy_mid,
            spring_z=COL_TOP_Z + 0.03, half_w=0.25, apex_rise=0.40,
            thickness_y=0.26, ring_thick=0.13, n_per_side=3,
            skip_indices=skip_set, axis="Y", bevel=0.009,
        )
    # Crumbling spandrel masonry & cornice topping the first two intact cloister arches
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (CL_X, -0.82), (CL_X, 0.72),
        0.26, 2.02,
        height_fn=lambda t: 2.52 - 0.42 * (t ** 1.4),
        course_h=0.20, block_w=0.32, rng=rng,
    )
    # Exposed dark timber cloister lean-to rafter stubs projecting inward from cornice!
    for ry in (-0.54, -0.16, 0.22):
        bm_add_beam_between(bm_oak, Vector((CL_X - 0.06, ry, 2.38)), Vector((CL_X - 0.54, ry, 2.24)), 0.072, 0.078, bevel=0.006)

    # Low crumbling rear & left nave boundary wall ruins enclosing the abbey yard
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (-1.44, -0.52), (-1.44, 1.16),
        0.28, DECK_Z,
        height_fn=lambda t: 1.56 - 0.65 * math.sin(t * math.pi * 0.85) + 0.14 * math.cos(t * 9.0),
        course_h=0.22, block_w=0.34, rng=rng,
    )
    bm_add_coursed_ruin_wall(
        bm_stone, bm_stone_l, bm_stone_d,
        (-1.42, 1.18), (0.68, 1.18),
        0.28, DECK_Z,
        height_fn=lambda t: 1.32 - 0.58 * math.sin(t * math.pi * 0.85) - 0.25 * t,
        course_h=0.22, block_w=0.36, rng=rng,
    )

    # 7. Broken Reliquary Plinth & Flickering Vigil Candles in the Sanctuary Nave!
    REL_X, REL_Y = -0.26, 0.48
    # Stepped sanctuary dais (2 low steps)
    bm_add_chamfer_box(bm_stone_d, Vector((REL_X, REL_Y, DECK_Z + 0.055)), (1.12, 0.88, 0.11), bevel=0.012)
    bm_add_chamfer_box(bm_stone, Vector((REL_X, REL_Y, DECK_Z + 0.155)), (0.86, 0.64, 0.10), bevel=0.012)
    # Carved stone reliquary pedestal with Gothic recessed side panels
    REL_BASE = DECK_Z + 0.205
    bm_add_chamfer_box(bm_stone_l, Vector((REL_X, REL_Y, REL_BASE + 0.20)), (0.58, 0.40, 0.40), bevel=0.014)
    bm_add_chamfer_box(bm_stone_d, Vector((REL_X, REL_Y - 0.205, REL_BASE + 0.20)), (0.38, 0.026, 0.24), bevel=0.006)
    # Cracked & slightly shifted/tilted upper reliquary slab!
    REL_TOP = REL_BASE + 0.44
    bm_add_chamfer_box(bm_stone_l, Vector((REL_X - 0.14, REL_Y, REL_TOP - 0.035)), (0.44, 0.48, 0.08), rot_deg(2, -3, 2), bevel=0.012)
    bm_add_chamfer_box(bm_stone, Vector((REL_X + 0.20, REL_Y + 0.02, REL_TOP - 0.05)), (0.32, 0.44, 0.075), rot_deg(-6, 12, -8), bevel=0.012)
    # Small weathered bronze/verdigris Gothic reliquary shrine casket resting on intact half!
    bm_add_chamfer_box(bm_bronze, Vector((REL_X - 0.14, REL_Y + 0.02, REL_TOP + 0.065)), (0.22, 0.14, 0.12), rot_deg(0, -2, 8), bevel=0.010)
    bm_add_chamfer_box(bm_verdigris, Vector((REL_X - 0.14, REL_Y + 0.02, REL_TOP + 0.145)), (0.24, 0.15, 0.07), rot_deg(0, -2, 8), bevel=0.022)

    # 7 Flickering Warm-Amber Vigil Candles clustered on the broken reliquary plinth & dais steps!
    candle_list = [
        (Vector((REL_X - 0.28, REL_Y - 0.12, REL_TOP + 0.01)), 0.025, 0.16),
        (Vector((REL_X - 0.22, REL_Y - 0.16, REL_TOP + 0.01)), 0.020, 0.10),
        (Vector((REL_X - 0.02, REL_Y - 0.14, REL_TOP + 0.005)), 0.024, 0.14),
        (Vector((REL_X + 0.34, REL_Y - 0.22, DECK_Z + 0.205)), 0.023, 0.13),
        (Vector((REL_X + 0.40, REL_Y - 0.16, DECK_Z + 0.205)), 0.019, 0.085),
        (Vector((REL_X - 0.46, REL_Y - 0.28, DECK_Z + 0.11)), 0.024, 0.12),
        (Vector((PORTAL_X + 0.56, FACADE_Y - 0.22, DECK_Z)), 0.023, 0.11),
    ]
    for cpos, crad, ch in candle_list:
        add_vigil_candle(bm_wax, bm_flame, bm_core, cpos, rad=crad, height=ch)

    # 8. Fallen Stone Rubble, Broken Column Drum, Moss Cushions & Alpine Tufts
    # Fallen broken cloister column drum resting inside abbey yard
    bm_add_cyl_between(bm_stone_l, Vector((0.84, 0.72, DECK_Z + 0.09)), Vector((1.16, 0.88, DECK_Z + 0.085)), 0.095, 0.092, segs=10)
    rubble_ab = [
        (Vector((0.76, -0.34, DECK_Z + 0.09)), (0.26, 0.20, 0.18), rot_deg(5, -8, 28)),
        (Vector((0.52, -0.44, DECK_Z + 0.07)), (0.18, 0.16, 0.14), rot_deg(-6, 10, -18)),
        (Vector((0.92, 1.06, DECK_Z + 0.09)), (0.28, 0.22, 0.18), rot_deg(8, 6, 42)),
        (Vector((-1.02, 0.82, DECK_Z + 0.08)), (0.24, 0.18, 0.16), rot_deg(-5, -9, 15)),
        (Vector((0.36, -1.46, 0.08)), (0.26, 0.20, 0.16), rot_deg(4, -7, 34)),
        (Vector((-1.58, -1.36, 0.09)), (0.24, 0.20, 0.18), rot_deg(-8, 6, -24)),
        (Vector((1.58, 1.28, 0.08)), (0.25, 0.20, 0.16), rot_deg(6, 8, 52)),
    ]
    for ri, (rp, rs, rr) in enumerate(rubble_ab):
        tbm = bm_stone_l if ri % 2 == 0 else bm_stone_d
        bm_add_chamfer_box(tbm, rp, rs, rr, bevel=0.012, wear=0.006, seed=510 + ri)

    # Organic moss cushions draped over buttresses, broken rose-window breach, cloister cornice & flagstones
    abbey_moss = [
        (Vector((0.26, FACADE_Y, 2.86)), (0.16, 0.14, 0.048)),
        (Vector((-0.94, FACADE_Y - 0.28, 1.40)), (0.15, 0.14, 0.042)),
        (Vector((0.42, FACADE_Y - 0.24, 2.23)), (0.14, 0.12, 0.040)),
        (Vector((CL_X, 0.44, 2.24)), (0.15, 0.18, 0.046)),
        (Vector((CL_X, 1.16, 2.02)), (0.14, 0.14, 0.044)),
        (Vector((-1.44, 0.36, 1.24)), (0.15, 0.22, 0.046)),
        (Vector((-0.64, 1.18, 1.38)), (0.22, 0.15, 0.046)),
        (Vector((0.46, 0.18, DECK_Z + 0.01)), (0.24, 0.20, 0.040)),
        (Vector((-1.12, 0.12, DECK_Z + 0.01)), (0.22, 0.18, 0.038)),
        (Vector((1.56, -0.52, 0.04)), (0.18, 0.22, 0.044)),
        (Vector((-1.78, 0.28, 0.04)), (0.16, 0.24, 0.044)),
    ]
    for mi, (mp, mr) in enumerate(abbey_moss):
        bm_add_moss_pad(bm_moss if mi % 2 == 0 else bm_moss_l, mp, mr, rot_deg(0, 0, rng.uniform(0, 180)), seed=610 + mi)

    abbey_tufts = [
        (-1.82, -1.12, 0.02), (-1.12, -1.46, 0.02), (0.86, -1.46, 0.02),
        (1.82, -0.94, 0.02), (1.84, 0.44, 0.02), (1.42, 1.46, 0.02),
        (-0.24, 1.48, 0.02), (-1.74, 1.36, 0.02),
    ]
    for ti, tp in enumerate(abbey_tufts):
        bm_add_grass_tuft(bm_moss_l if ti % 2 == 0 else bm_moss, tp, blades=6, height=0.14, spread=0.08, seed=680 + ti)

    parts = [
        ("Ab_Stone", bm_stone, mat_stone, False),
        ("Ab_StoneLight", bm_stone_l, mat_stone_l, False),
        ("Ab_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Ab_Mortar", bm_mortar, mat_mortar, False),
        ("Ab_Oak", bm_oak, mat_oak, False),
        ("Ab_Bronze", bm_bronze, mat_bronze, True),
        ("Ab_Verdigris", bm_verdigris, mat_verdigris, True),
        ("Ab_Iron", bm_iron, mat_iron, True),
        ("Ab_Dark", bm_dark, mat_dark, False),
        ("Ab_Moss", bm_moss, mat_moss, True),
        ("Ab_MossLight", bm_moss_l, mat_moss_l, True),
        ("Ab_Wax", bm_wax, mat_wax, True),
        ("Ab_Flame", bm_flame, mat_flame, True),
        ("Ab_FlameCore", bm_core, mat_flame_core, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_abbey_cloister", objs, mobile_target_tris=9500)


# ===========================================================================
# 3. TERRAIN_WATCHTOWER — Cliffside Signal Watchtower (~2.2 x 2.2, H ~4.8)
# ===========================================================================

def build_terrain_watchtower():
    clear_scene()
    rng = random.Random(703)
    objs = []

    mat_rock = make_pbr_mat("WT_Rock", "#5c5952", roughness=0.90, mobile_mat_type=0)
    mat_rock_l = make_pbr_mat("WT_RockLight", "#726d64", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("WT_Stone", "#857e71", roughness=0.85, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("WT_StoneLight", "#9b9384", roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("WT_StoneDark", "#676258", roughness=0.87, mobile_mat_type=0)
    mat_oak = make_pbr_mat("WT_Oak", "#523b28", roughness=0.80, mobile_mat_type=0)
    mat_oak_lt = make_pbr_mat("WT_OakLight", "#6f5138", roughness=0.78, mobile_mat_type=0)
    mat_slate = make_pbr_mat("WT_Slate", "#434b55", roughness=0.78, mobile_mat_type=0)
    mat_iron = make_pbr_mat("WT_Iron", "#27292e", metallic=0.84, roughness=0.36, mobile_mat_type=1)
    mat_char = make_pbr_mat("WT_CharredWood", "#1e1a18", roughness=0.92, mobile_mat_type=0)
    mat_dark = make_pbr_mat("WT_SlitDark", "#191817", roughness=0.94, mobile_mat_type=0)
    mat_moss = make_pbr_mat("WT_Moss", "#43592c", roughness=0.86, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("WT_MossLight", "#5b7137", roughness=0.84, mobile_mat_type=0)

    # Eerie Coven Signal Brazier glowing violet-orange flames (tuned for rich AgX saturation!)
    mat_flame_violet = make_pbr_mat(
        "WT_CovenViolet",
        "#7e12cc",
        roughness=0.22,
        emission_hex="#9318eb",
        emission_strength=2.3,
        mobile_mat_type=3,
    )
    mat_flame_orange = make_pbr_mat(
        "WT_CovenOrange",
        "#ff5808",
        roughness=0.20,
        emission_hex="#ff5e08",
        emission_strength=3.0,
        mobile_mat_type=3,
    )
    mat_flame_core = make_pbr_mat(
        "WT_CovenCore",
        "#ff9e1a",
        roughness=0.18,
        emission_hex="#ff9e18",
        emission_strength=3.2,
        mobile_mat_type=3,
    )

    bm_rock = bmesh.new()
    bm_rock_l = bmesh.new()
    bm_stone = bmesh.new()
    bm_stone_l = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_lt = bmesh.new()
    bm_slate = bmesh.new()
    bm_iron = bmesh.new()
    bm_char = bmesh.new()
    bm_dark = bmesh.new()
    bm_moss = bmesh.new()
    bm_moss_l = bmesh.new()
    bm_fv = bmesh.new()
    bm_fo = bmesh.new()
    bm_fc = bmesh.new()

    def bm_add_square_frustum(bm, z0, z1, h0, h1):
        """Clean watertight tapering square masonry frustum from z0 (half-size h0) to z1 (half-size h1)."""
        v0 = [
            bm.verts.new(Vector((-h0, -h0, z0))),
            bm.verts.new(Vector((h0, -h0, z0))),
            bm.verts.new(Vector((h0, h0, z0))),
            bm.verts.new(Vector((-h0, h0, z0))),
        ]
        v1 = [
            bm.verts.new(Vector((-h1, -h1, z1))),
            bm.verts.new(Vector((h1, -h1, z1))),
            bm.verts.new(Vector((h1, h1, z1))),
            bm.verts.new(Vector((-h1, h1, z1))),
        ]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((v0[k], v0[nk], v1[nk], v1[k]))
        bm.faces.new(list(reversed(v0)))
        bm.faces.new(v1)

    # 1. Splayed Rocky Cliff Foundation & Battered Masonry Plinth (footprint ~2.18 x 2.18, Z = 0.0 .. 0.86)
    bm_add_square_frustum(bm_stone_d, 0.0, 0.86, 0.88, 0.72)
    # Chamfered limestone drip stringcourse topping the splayed plinth!
    bm_add_chamfer_box(bm_stone_l, Vector((0.0, 0.88, 0.0) if False else (0.0, 0.0, 0.86)), (1.52, 1.52, 0.095), bevel=0.018)

    # Sculpted cliff-top rocky outcrop crags hugging the splayed base (leaving -Y doorway steps clear!)
    base_crags = [
        ((-0.86, -0.78, 0.24), (0.34, 0.30, 0.28), 31),
        ((0.86, -0.78, 0.25), (0.34, 0.32, 0.29), 32),
        ((-0.94, 0.04, 0.30), (0.32, 0.44, 0.35), 33),
        ((0.94, 0.08, 0.28), (0.32, 0.42, 0.33), 34),
        ((-0.84, 0.84, 0.32), (0.38, 0.36, 0.38), 35),
        ((0.84, 0.84, 0.30), (0.38, 0.36, 0.36), 36),
        ((0.02, 0.94, 0.28), (0.48, 0.30, 0.34), 37),
        # Bridging cliff ledge stones binding the outcrop into a unified rocky hilltop!
        ((-0.92, -0.42, 0.16), (0.28, 0.26, 0.20), 38),
        ((0.92, -0.40, 0.16), (0.28, 0.26, 0.20), 39),
        ((-0.92, 0.48, 0.18), (0.28, 0.28, 0.22), 40),
        ((0.92, 0.48, 0.18), (0.28, 0.28, 0.22), 41),
        ((-0.44, 0.92, 0.18), (0.30, 0.26, 0.22), 42),
        ((0.46, 0.92, 0.18), (0.30, 0.26, 0.22), 43),
    ]
    for ci, (cpos, crads, cseed) in enumerate(base_crags):
        bm_add_rock(
            bm_rock if ci % 2 == 0 else bm_rock_l,
            Vector(cpos), crads,
            rot_deg(rng.uniform(-6, 6), rng.uniform(-6, 6), rng.uniform(0, 180)),
            seed=cseed, subdivs=2, flat_bottom_z=0.0, chiseled=0.20,
        )

    # 2. Tall Tapering Square Pyrenean Limestone Tower Shaft (Z = 0.86 .. 3.84)
    SHAFT_Z0, SHAFT_Z1 = 0.86, 3.84
    H_BOT, H_TOP = 0.70, 0.58  # crisp medieval taper: 1.40 wide -> 1.16 wide!
    bm_add_square_frustum(bm_stone, SHAFT_Z0, SHAFT_Z1, H_BOT, H_TOP)

    def shaft_h(z):
        t = max(0.0, min(1.0, (z - SHAFT_Z0) / (SHAFT_Z1 - SHAFT_Z0)))
        return H_BOT + (H_TOP - H_BOT) * t

    # Mid-height stone belt stringcourse at Z = 2.18
    h_mid = shaft_h(2.18)
    bm_add_chamfer_box(bm_stone_l, Vector((0.0, 0.0, 2.18)), (h_mid * 2.0 + 0.09, h_mid * 2.0 + 0.09, 0.085), bevel=0.014)

    # Alternating Dressed Corner Quoins wrapping all 4 tapered corners from Z = 0.90 to Z = 3.04!
    add_corner_quoins_tapered(
        bm_stone_l, 0.0, 0.0, H_BOT, H_BOT, shaft_h(3.04), shaft_h(3.04),
        0.92, 3.02, courses=9, q_len=0.24, q_short=0.13, q_thick=0.030, rng=rng,
    )

    # Protruding rustic masonry relief stones scattered cleanly across all 4 tapered walls
    for face_n, face_u, skip_front in [
        (Vector((0, -1, 0)), Vector((1, 0, 0)), True),
        (Vector((0, 1, 0)), Vector((1, 0, 0)), False),
        (Vector((-1, 0, 0)), Vector((0, 1, 0)), False),
        (Vector((1, 0, 0)), Vector((0, 1, 0)), False),
    ]:
        for _ in range(9):
            zz = rng.uniform(1.05, 2.95)
            hh = shaft_h(zz)
            uu = rng.uniform(-(hh - 0.24), hh - 0.24)
            if skip_front and zz < 2.08 and abs(uu) < 0.48:
                continue
            pos = face_n * hh + face_u * uu + Vector((0, 0, zz))
            up = Vector((0, 0, 1))
            rot3 = Matrix(((face_u.x, face_n.x, up.x), (face_u.y, face_n.y, up.y), (face_u.z, face_n.z, up.z)))
            bm_add_chamfer_box(bm_stone_l if rng.random() > 0.4 else bm_stone_d, pos + face_n * 0.012, (rng.uniform(0.15, 0.28), 0.030, rng.uniform(0.08, 0.14)), rot3, bevel=0.010)

    # 3. Heavy Studded Oak Ground Doorway with Stone Lintel (-Y front, hero scale ~1.54 tall x 0.80 wide!)
    # Threshold at Z = 0.30, top of oak door at Z = 1.84 -> height = 1.54!
    # Two rough stone entry steps leading from ground Z=0 up to doorway threshold
    bm_add_chamfer_box(bm_stone_l, Vector((0.0, -0.98, 0.075)), (0.98, 0.24, 0.15), bevel=0.014)
    bm_add_chamfer_box(bm_stone, Vector((0.0, -0.84, 0.15)), (0.92, 0.24, 0.30), bevel=0.014)

    DOOR_Y = -0.76  # sits cleanly proud of the splayed plinth & lower tapered wall!
    # Stone doorway surround jambs + heavy chamfered stone lintel + carved relieving arch stone above
    for sx in (-1.0, 1.0):
        for ji in range(5):
            jz = 0.44 + ji * 0.28
            bm_add_chamfer_box(bm_stone_l if ji % 2 == 0 else bm_stone_d, Vector((sx * 0.43, DOOR_Y, jz)), (0.16, 0.22, 0.26), bevel=0.013)
    bm_add_chamfer_box(bm_stone_l, Vector((0.0, DOOR_Y - 0.02, 1.88)), (1.06, 0.26, 0.18), bevel=0.016)  # chunky lintel!
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, DOOR_Y + 0.02, 2.02)), (0.76, 0.18, 0.14), bevel=0.018)  # relieving cap

    # Recessed Heavy Vertical Studded Oak Planks
    for pi in range(5):
        px = -0.29 + pi * 0.145
        bm_add_chamfer_box(bm_oak if pi % 2 == 0 else bm_oak_lt, Vector((px, DOOR_Y + 0.03, 1.06)), (0.136, 0.07, 1.50), bevel=0.006)
    # 3 Forged Iron Horizontal Hinge Straps + Iron Ring Pull + Iron Studs!
    for hz in (0.62, 1.06, 1.52):
        bm_add_chamfer_box(bm_iron, Vector((0.0, DOOR_Y - 0.015, hz)), (0.70, 0.020, 0.052), bevel=0.004)
        for sx_stud in (-0.28, -0.14, 0.0, 0.14, 0.28):
            bm_add_chamfer_box(bm_iron, Vector((sx_stud, DOOR_Y - 0.028, hz)), (0.024, 0.016, 0.024), bevel=0.004)
    # Iron door ring handle
    bm_add_chamfer_box(bm_iron, Vector((0.20, DOOR_Y - 0.028, 1.00)), (0.065, 0.028, 0.075), bevel=0.006)
    # Small warm iron sconce lantern beside the watchtower entrance
    add_wall_lantern(bm_iron, bm_fo, Vector((-0.56, -0.73, 1.52)), Vector((0, -1, 0)))

    # Narrow Recessed Arrow-Slit Windows staggered around all 4 tapered faces!
    slit_defs = [
        (0.0, 2.58, Vector((0, -1, 0))),
        (0.0, 1.58, Vector((1, 0, 0))),
        (0.0, 2.66, Vector((1, 0, 0))),
        (0.0, 1.72, Vector((0, 1, 0))),
        (0.0, 2.58, Vector((0, 1, 0))),
        (0.0, 1.58, Vector((-1, 0, 0))),
        (0.0, 2.66, Vector((-1, 0, 0))),
    ]
    for u_off, sz, nrm in slit_defs:
        hh = shaft_h(sz)
        add_arrow_slit(bm_stone_l, bm_dark, nrm * hh + Vector((0, 0, sz)), nrm, height=0.48, width=0.18, cross=True)

    # 4. Overhanging Weathered Timber Defensive Hoarding / Gallery (Z = 3.04 .. 3.74) with Timber Corbels!
    H_HOARD_Z0 = 3.04
    H_HOARD_Z1 = 3.68
    HOARD_HW = 0.85   # cantilevered well outside the 0.60 stone shaft!
    shaft_h_corb = shaft_h(3.04)

    # 16 Heavy Timber Corbel Beams + Angled Knee-Braces (4 per face!) anchoring hoarding to stone tower
    for face_i in range(4):
        ang_z = face_i * (math.pi * 0.5)
        rm_f = Matrix.Rotation(ang_z, 3, "Z")
        n_dir = rm_f @ Vector((0, -1, 0))
        u_dir = rm_f @ Vector((1, 0, 0))
        for ci in range(4):
            u_pos = -0.54 + ci * 0.36
            # Horizontal timber cantilever beam projecting from inside stone wall out under hoarding floor
            p_in = u_dir * u_pos + n_dir * (shaft_h_corb - 0.08) + Vector((0, 0, H_HOARD_Z0))
            p_out = u_dir * u_pos + n_dir * (HOARD_HW + 0.04) + Vector((0, 0, H_HOARD_Z0))
            bm_add_beam_between(bm_oak, p_in, p_out, 0.088, 0.10, bevel=0.008)
            # Angled wooden knee-brace strut from lower stone wall up to outer beam tip!
            p_wall = u_dir * u_pos + n_dir * (shaft_h(2.68) - 0.02) + Vector((0, 0, 2.68))
            p_tip = u_dir * u_pos + n_dir * (HOARD_HW - 0.04) + Vector((0, 0, H_HOARD_Z0 - 0.02))
            bm_add_beam_between(bm_oak, p_wall, p_tip, 0.072, 0.078, bevel=0.007)
            # Stone corbel pocket stone supporting the knee-brace foot
            bm_add_chamfer_box(bm_stone_l, p_wall + n_dir * 0.03 - Vector((0, 0, 0.05)), (0.13, 0.13, 0.11), rm_f, bevel=0.010)

    # Solid timber floor deck of the hoarding gallery
    bm_add_chamfer_box(bm_oak, Vector((0.0, 0.0, H_HOARD_Z0 + 0.055)), (HOARD_HW * 2.02, HOARD_HW * 2.02, 0.085), bevel=0.010)

    # Vertical planked hoarding walls, corner posts, girdle rails, iron straps & open defensive shutter ports!
    for face_i in range(4):
        ang_z = face_i * (math.pi * 0.5)
        rm_f = Matrix.Rotation(ang_z, 3, "Z")
        n_dir = rm_f @ Vector((0, -1, 0))
        u_dir = rm_f @ Vector((1, 0, 0))
        wall_c = n_dir * (HOARD_HW - 0.03)

        # Lower & upper horizontal timber girdle rails
        bm_add_chamfer_box(bm_oak, wall_c + Vector((0, 0, H_HOARD_Z0 + 0.14)), (HOARD_HW * 2.04, 0.095, 0.085), rm_f, bevel=0.008)
        bm_add_chamfer_box(bm_oak, wall_c + Vector((0, 0, H_HOARD_Z1 - 0.04)), (HOARD_HW * 2.04, 0.095, 0.085), rm_f, bevel=0.008)
        # Corner timber posts + iron reinforcement bands
        bm_add_chamfer_box(bm_oak, u_dir * (HOARD_HW - 0.03) + n_dir * (HOARD_HW - 0.03) + Vector((0, 0, 0.5 * (H_HOARD_Z0 + H_HOARD_Z1))), (0.115, 0.115, H_HOARD_Z1 - H_HOARD_Z0), rm_f, bevel=0.009)
        bm_add_chamfer_box(bm_iron, u_dir * (HOARD_HW - 0.02) + n_dir * (HOARD_HW - 0.02) + Vector((0, 0, H_HOARD_Z0 + 0.16)), (0.135, 0.135, 0.038), rm_f, bevel=0.004)
        bm_add_chamfer_box(bm_iron, u_dir * (HOARD_HW - 0.02) + n_dir * (HOARD_HW - 0.02) + Vector((0, 0, H_HOARD_Z1 - 0.08)), (0.135, 0.135, 0.038), rm_f, bevel=0.004)

        # Vertical weathered oak wall planks (10 per face, leaving 2 crisp hooded archer embrasure openings!)
        n_planks = 10
        pw = (HOARD_HW * 2.0 - 0.16) / float(n_planks)
        for pi in range(n_planks):
            u_p = -(HOARD_HW - 0.08) + (pi + 0.5) * pw
            is_port = (pi in (2, 7))
            if is_port:
                # Lower breastwork plank + dark open shooting port + propped-open wooden storm shutter!
                bm_add_chamfer_box(bm_oak_lt, wall_c + u_dir * u_p + Vector((0, 0, H_HOARD_Z0 + 0.24)), (pw * 0.92, 0.065, 0.22), rm_f, bevel=0.006)
                bm_add_chamfer_box(bm_dark, wall_c + u_dir * u_p - n_dir * 0.02 + Vector((0, 0, H_HOARD_Z0 + 0.45)), (pw * 0.96, 0.04, 0.22), rm_f, bevel=0.0)
                # Propped wooden shutter angled outward
                sh_rm = rm_f @ Matrix.Rotation(math.radians(-38.0), 3, "X")
                bm_add_chamfer_box(bm_oak_lt, wall_c + u_dir * u_p + n_dir * 0.09 + Vector((0, 0, H_HOARD_Z0 + 0.52)), (pw * 1.15, 0.032, 0.21), sh_rm, bevel=0.005)
            else:
                bm_add_chamfer_box(
                    bm_oak_lt if pi % 2 == 0 else bm_oak,
                    wall_c + u_dir * u_p + Vector((0, 0, 0.5 * (H_HOARD_Z0 + 0.10 + H_HOARD_Z1))),
                    (pw * 0.92, 0.065, H_HOARD_Z1 - H_HOARD_Z0 - 0.10),
                    rm_f, bevel=0.006,
                )

    # Clean Watertight Mitered 4-Sided Hipped Slate Hoarding Skirt Roof (ZERO protruding corner wings!)
    r_out = HOARD_HW + 0.09
    r_in = H_TOP - 0.01
    z_eave_b = H_HOARD_Z1 - 0.02
    z_eave_t = H_HOARD_Z1 + 0.04
    z_top_t = 3.88
    v_eb = [bm_slate.verts.new(Vector((sx * r_out, sy * r_out, z_eave_b))) for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    v_et = [bm_slate.verts.new(Vector((sx * r_out, sy * r_out, z_eave_t))) for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    v_tt = [bm_slate.verts.new(Vector((sx * r_in, sy * r_in, z_top_t))) for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    for k in range(4):
        nk = (k + 1) % 4
        bm_slate.faces.new((v_eb[k], v_eb[nk], v_et[nk], v_et[k]))   # outer eave fascia edge
        bm_slate.faces.new((v_et[k], v_et[nk], v_tt[nk], v_tt[k]))   # mitered hipped slate slope
    bm_slate.faces.new(list(reversed(v_eb)))
    bm_slate.faces.new(v_tt)
    # 4 crisp timber hip-ridge strips accenting the mitered slate hip seams
    for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]:
        bm_add_beam_between(
            bm_oak,
            Vector((sx * r_out, sy * r_out, z_eave_t + 0.015)),
            Vector((sx * (r_in + 0.02), sy * (r_in + 0.02), z_top_t + 0.01)),
            0.055, 0.048, bevel=0.006,
        )

    # 5. Crenellated Stone Parapet Crown rising cleanly above the Hoarding (Z = 3.82 .. 4.34!)
    DECK_TOP_Z = 3.90
    P_HW = 0.65   # stone parapet ring 1.30 x 1.30
    P_T = 0.20
    # Stone parapet cornice collar + solid interior stone flagstone roof deck
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, 0.0, 3.84)), (P_HW * 2.0 + 0.08, P_HW * 2.0 + 0.08, 0.12), bevel=0.016)
    bm_add_chamfer_box(bm_stone_d, Vector((0.0, 0.0, DECK_TOP_Z)), (P_HW * 1.80, P_HW * 1.80, 0.06), bevel=0.008)
    # Low parapet breastwork walls
    for sy in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone, Vector((0.0, sy * (P_HW - P_T * 0.5), DECK_TOP_Z + 0.10)), (P_HW * 2.0, P_T, 0.20), bevel=0.010)
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_stone, Vector((sx * (P_HW - P_T * 0.5), 0.0, DECK_TOP_Z + 0.10)), (P_T, P_HW * 2.0 - P_T * 1.8, 0.20), bevel=0.010)

    # 4 Bold Corner L-Merlons + 4 Center Merlons with Chamfered Capstones (peaking at Z = 4.35!)
    m_h = 0.24
    m_z = DECK_TOP_Z + 0.20 + m_h * 0.5
    cap_z = DECK_TOP_Z + 0.20 + m_h + 0.032
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            mx, my = sx * (P_HW - 0.15), sy * (P_HW - 0.15)
            bm_add_chamfer_box(bm_stone, Vector((mx, my, m_z)), (0.30, 0.30, m_h), bevel=0.012)
            bm_add_chamfer_box(bm_stone_l, Vector((mx, my, cap_z)), (0.35, 0.35, 0.068), bevel=0.015)
    for sx, sy, wx, wy in [
        (0.0, -(P_HW - P_T * 0.5), 0.28, P_T),
        (0.0, (P_HW - P_T * 0.5), 0.28, P_T),
        (-(P_HW - P_T * 0.5), 0.0, P_T, 0.28),
        ((P_HW - P_T * 0.5), 0.0, P_T, 0.28),
    ]:
        bm_add_chamfer_box(bm_stone, Vector((sx, sy, m_z)), (wx, wy, m_h), bevel=0.012)
        bm_add_chamfer_box(bm_stone_l, Vector((sx, sy, cap_z)), (wx + 0.05, wy + 0.05, 0.068), bevel=0.015)

    # 6. Iron Cauldron COVEN SIGNAL BRAZIER burning with Eerie Violet-Orange Flames (Z = 3.92 .. 4.86!)
    BZ_Z = DECK_TOP_Z + 0.06
    # Heavy forged iron 4-legged cauldron stand + bracing ring
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        bm_add_cyl_between(bm_iron, Vector((ca * 0.34, sa * 0.34, DECK_TOP_Z + 0.01)), Vector((ca * 0.24, sa * 0.24, BZ_Z + 0.34)), 0.030, 0.024, segs=6)
    bm_add_cyl_between(bm_iron, Vector((0, 0, BZ_Z + 0.14)), Vector((0, 0, BZ_Z + 0.19)), 0.28, 0.28, segs=12)

    # Sculpted Deep Riveted Forged-Iron Signal Cauldron Bowl (rim at Z = 4.46, peeking proudly above merlons!)
    c_prof = [
        (BZ_Z + 0.18, 0.12),
        (BZ_Z + 0.22, 0.23),
        (BZ_Z + 0.32, 0.31),
        (BZ_Z + 0.44, 0.35),
        (BZ_Z + 0.50, 0.38),  # heavy rolled rim lip
        (BZ_Z + 0.50, 0.32),
        (BZ_Z + 0.36, 0.25),
    ]
    c_segs = 14
    c_rings = []
    for cz, cr in c_prof:
        c_rings.append([
            bm_iron.verts.new(Vector((math.cos(2.0 * math.pi * k / c_segs) * cr, math.sin(2.0 * math.pi * k / c_segs) * cr, cz)))
            for k in range(c_segs)
        ])
    for ri in range(len(c_rings) - 1):
        ra, rb = c_rings[ri], c_rings[ri + 1]
        for k in range(c_segs):
            nk = (k + 1) % c_segs
            bm_iron.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_iron.faces.new(list(reversed(c_rings[0])))
    bm_iron.faces.new(c_rings[-1])
    # Side iron lug handles on cauldron
    for sx in (-1.0, 1.0):
        bm_add_chamfer_box(bm_iron, Vector((sx * 0.39, 0.0, BZ_Z + 0.42)), (0.08, 0.12, 0.06), bevel=0.012)

    # Charred signal-fire logs heaped inside cauldron
    log_z = BZ_Z + 0.44
    for li, (a_d, dz) in enumerate([(15, 0.0), (75, 0.03), (135, 0.05), (45, 0.07)]):
        ca, sa = math.cos(math.radians(a_d)), math.sin(math.radians(a_d))
        bm_add_cyl_between(bm_char, Vector((-ca * 0.24, -sa * 0.24, log_z + dz)), Vector((ca * 0.24, sa * 0.24, log_z + dz + 0.03)), 0.042, 0.038, segs=7)

    # Eerie Layered Glowing Violet-Orange Coven Signal Flames! (peaking cleanly at Z ~4.88!)
    fl_base_z = BZ_Z + 0.46
    # Glowing molten ember bed
    bm_add_moss_pad(bm_fo, Vector((0, 0, fl_base_z + 0.02)), (0.26, 0.26, 0.08), seed=71)
    # Central towering fiery ember-orange flame heart (vividly visible between violet tongues!)
    loft_tube(
        bm_fo,
        [
            Vector((0.0, 0.0, fl_base_z)),
            Vector((0.02, -0.02, fl_base_z + 0.16)),
            Vector((-0.03, 0.02, fl_base_z + 0.34)),
            Vector((0.01, -0.01, fl_base_z + 0.48)),
        ],
        [0.14, 0.15, 0.088, 0.012],
        segs=8,
    )
    loft_tube(
        bm_fc,
        [
            Vector((0.0, 0.0, fl_base_z + 0.02)),
            Vector((0.01, -0.01, fl_base_z + 0.14)),
            Vector((-0.01, 0.01, fl_base_z + 0.28)),
        ],
        [0.082, 0.088, 0.010],
        segs=7,
    )
    # 5 Distinct Twisting Eerie Coven Royal-Violet Flame Tongues curving gracefully around the orange core!
    for fi in range(5):
        ang = math.radians(fi * 72.0 + 18.0)
        ca, sa = math.cos(ang), math.sin(ang)
        h_tip = 0.36 + (fi % 2) * 0.12
        f_pts = [
            Vector((ca * 0.18, sa * 0.18, fl_base_z)),
            Vector((ca * 0.24 - sa * 0.06, sa * 0.24 + ca * 0.06, fl_base_z + h_tip * 0.38)),
            Vector((ca * 0.17 - sa * 0.09, sa * 0.17 + ca * 0.09, fl_base_z + h_tip * 0.74)),
            Vector((ca * 0.11 - sa * 0.04, sa * 0.11 + ca * 0.04, fl_base_z + h_tip)),
        ]
        loft_tube(bm_fv, f_pts, [0.056, 0.068, 0.042, 0.007], segs=7)
    # 3 Bold Fiery Orange Side Flame Licks weaving outward between the violet flames!
    for fi in range(3):
        ang = math.radians(fi * 120.0 + 54.0)
        ca, sa = math.cos(ang), math.sin(ang)
        f_pts = [
            Vector((ca * 0.13, sa * 0.13, fl_base_z + 0.01)),
            Vector((ca * 0.19 + sa * 0.05, sa * 0.19 - ca * 0.05, fl_base_z + 0.18)),
            Vector((ca * 0.12 + sa * 0.03, sa * 0.12 - ca * 0.03, fl_base_z + 0.34)),
        ]
        loft_tube(bm_fo, f_pts, [0.060, 0.068, 0.008], segs=7)

    # 7. Ground Details: Signal-Firewood Stack, Moss Pads & Alpine Grass Tufts around Rocky Base
    # Stacked spare signal logs tucked beside the front-right crag
    for li, (lx, lz) in enumerate([(0.66, 0.14), (0.76, 0.14), (0.71, 0.22)]):
        bm_add_cyl_between(bm_oak_lt, Vector((lx, -0.96, lz)), Vector((lx, -0.58, lz)), 0.046, 0.044, segs=7)

    wt_moss = [
        (Vector((-0.86, -0.68, 0.44)), (0.18, 0.16, 0.044)),
        (Vector((0.88, 0.76, 0.56)), (0.20, 0.18, 0.046)),
        (Vector((-0.82, 0.82, 0.58)), (0.18, 0.18, 0.046)),
        (Vector((0.04, 0.94, 0.50)), (0.22, 0.16, 0.045)),
        (Vector((-0.98, 0.04, 0.48)), (0.16, 0.20, 0.045)),
    ]
    for mi, (mp, mr) in enumerate(wt_moss):
        bm_add_moss_pad(bm_moss if mi % 2 == 0 else bm_moss_l, mp, mr, rot_deg(0, 0, rng.uniform(0, 180)), seed=760 + mi)

    wt_tufts = [
        (-1.02, -0.88, 0.02), (-0.64, -1.04, 0.02), (0.64, -1.04, 0.02),
        (1.06, -0.78, 0.02), (1.10, 0.14, 0.02), (0.98, 0.98, 0.02),
        (-0.08, 1.12, 0.02), (-1.02, 0.94, 0.02), (-1.12, 0.02, 0.02),
    ]
    for ti, tp in enumerate(wt_tufts):
        bm_add_grass_tuft(bm_moss_l if ti % 2 == 0 else bm_moss, tp, blades=6, height=0.15, spread=0.08, seed=820 + ti)

    parts = [
        ("WT_Rock", bm_rock, mat_rock, False),
        ("WT_RockLight", bm_rock_l, mat_rock_l, False),
        ("WT_Stone", bm_stone, mat_stone, False),
        ("WT_StoneLight", bm_stone_l, mat_stone_l, False),
        ("WT_StoneDark", bm_stone_d, mat_stone_d, False),
        ("WT_Oak", bm_oak, mat_oak, False),
        ("WT_OakLight", bm_oak_lt, mat_oak_lt, False),
        ("WT_Slate", bm_slate, mat_slate, False),
        ("WT_Iron", bm_iron, mat_iron, True),
        ("WT_CharredWood", bm_char, mat_char, False),
        ("WT_Dark", bm_dark, mat_dark, False),
        ("WT_Moss", bm_moss, mat_moss, True),
        ("WT_MossLight", bm_moss_l, mat_moss_l, True),
        ("WT_FlameViolet", bm_fv, mat_flame_violet, True),
        ("WT_FlameOrange", bm_fo, mat_flame_orange, True),
        ("WT_FlameCore", bm_fc, mat_flame_core, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("terrain_watchtower", objs, mobile_target_tris=9500)


# ===========================================================================
# Main Entrypoint (supports `-- <asset_id>` filtering)
# ===========================================================================

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if extra:
            only = set(extra)

    builders = [
        ("terrain_chateau_ruin", {"terrain_chateau_ruin", "chateau_ruin", "chateau"}, build_terrain_chateau_ruin),
        ("terrain_abbey_cloister", {"terrain_abbey_cloister", "abbey_cloister", "abbey"}, build_terrain_abbey_cloister),
        ("terrain_watchtower", {"terrain_watchtower", "watchtower"}, build_terrain_watchtower),
    ]
    for tid, aliases, fn in builders:
        if only is not None and not (only & aliases):
            continue
        print(f"\n=== BUILDING WAVE-2 LANDMARK: {tid} ===")
        fn()
    print("\n=== ALL WAVE-2 LANDMARKS COMPLETE ===")
