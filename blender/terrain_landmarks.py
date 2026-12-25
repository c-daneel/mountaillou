"""
MONTAILLOU TABLETOP RPG — Signature 3D Medieval Landmarks (Blender 5.2.1)

Sculpts, grounds (Z=0), applies hand-painted tabletop wash/AO, exports dual
(.glb + WebGL2 .json), and renders 4-angle QA sheets for THREE landmarks:
  1. terrain_hearth_stone  — Corrupted Hearth-Stone Monolith (~1.5x1.5, H~2.35)
  2. terrain_stone_bridge  — Arched Alpine Stone Bridge (~4.2x2.0, deck H~0.58)
  3. terrain_ruined_shrine — Elevated Mossy Ruined Wayside Shrine (~3.0x2.2, deck Z=0.72, arch H~2.6)

Scale: 1.0 Blender unit = 1 tactical tile (hero miniature height ~1.65-1.85 units).
Orientation: Front faces -Y, Up is +Z.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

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
# Shared Medieval Masonry, Foliage & Sculpting Helpers
# ---------------------------------------------------------------------------

def _hash_noise(x, y, z, seed=0):
    """Deterministic multi-frequency trig pseudo-noise in [-1, 1]."""
    s = float(seed) * 1.37
    a = math.sin(x * 7.3 + y * 5.1 + z * 6.7 + s)
    b = math.cos(x * 13.1 - y * 11.7 + z * 9.3 - s * 1.7)
    c = math.sin(x * 23.7 + y * 19.3 - z * 17.9 + s * 2.3)
    return (a * 0.52 + b * 0.32 + c * 0.16)


def add_weathered_block(
    name,
    center,
    size,
    mat,
    rot_mat3=None,
    bevel=0.012,
    wear=0.006,
    flat_top=False,
    flat_bottom=False,
    seed=1,
    subdiv=0,
):
    """
    Create a chiseled, subtly weathered medieval stone block with crisp beveled edges
    and optional flat walkable top / flat bottom seating.
    """
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if subdiv > 0:
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=subdiv, use_grid_fill=True)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)

    if bevel > 1e-5:
        bv_w = min(bevel, sx * 0.22, sy * 0.22, sz * 0.22)
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bv_w,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )

    half_z = sz * 0.5
    if wear > 1e-5:
        for v in bm.verts:
            nx = _hash_noise(v.co.x * 3.5, v.co.y * 3.5, v.co.z * 3.5, seed)
            ny = _hash_noise(v.co.y * 3.8, v.co.z * 3.2, v.co.x * 3.6, seed + 17)
            nz = _hash_noise(v.co.z * 3.4, v.co.x * 3.7, v.co.y * 3.3, seed + 31)
            v.co.x += nx * wear
            v.co.y += ny * wear
            if not (flat_top and v.co.z > half_z - 0.018) and not (flat_bottom and v.co.z < -half_z + 0.018):
                v.co.z += nz * wear * 0.65

    if flat_top:
        for v in bm.verts:
            if v.co.z > half_z:
                v.co.z = half_z
    if flat_bottom:
        for v in bm.verts:
            if v.co.z < -half_z:
                v.co.z = -half_z

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_sculpted_stone(name, center, radii, mat, rot_mat3=None, seed=1, subdivs=2, flat_bottom_z=None, chiseled=0.18):
    """Sculpt an angular, faceted Pyrenean limestone boulder / cairn stone."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = radii
    rng = random.Random(seed * 97 + 13)
    planes = []
    for _ in range(5):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 1.0))).normalized()
        d = rng.uniform(0.68, 0.90)
        planes.append((n, d))

    for v in bm.verts:
        p = v.co.copy()
        nval = _hash_noise(p.x * 1.7, p.y * 1.7, p.z * 1.7, seed)
        strata = math.sin(p.z * 7.5 + p.x * 2.0 + seed) * 0.040
        p *= (1.0 + chiseled * nval + strata)
        for pn, pd in planes:
            proj = p.dot(pn)
            if proj > pd:
                p -= pn * (proj - pd) * 0.72
        v.co = Vector((p.x * rx, p.y * ry, p.z * rz))

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rm, verts=bm.verts)

    if flat_bottom_z is not None:
        for v in bm.verts:
            if v.co.z < flat_bottom_z:
                v.co.z = flat_bottom_z

    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_moss_cushion(name, center, radii, mat, rot_mat3=None, seed=1, dome_bias=0.52):
    """Low, organically lobed creeping moss pad clinging naturally to stonework."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    rx, ry, rz = radii
    for v in bm.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + 0.18 * math.sin(ang * 3.0 + seed) + 0.12 * math.cos(ang * 5.0 - seed * 1.3)
        bump = 1.0 + 0.18 * _hash_noise(p.x * 2.2, p.y * 2.2, p.z * 2.2, seed)
        px = p.x * rx * lobe * bump
        py = p.y * ry * lobe * bump
        if p.z >= 0.0:
            pz = (p.z ** dome_bias) * rz * bump
        else:
            pz = p.z * rz * 0.22
        v.co = Vector((px, py, pz))
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_solid_grass_tuft(name, origin, mat, blades=7, height=0.14, spread=0.09, blade_w=0.018, seed=1):
    """
    Build a lush alpine grass tuft made of 3-sided tapered solid pyramid blades
    (visible from every angle under backface culling, crisp tabletop silhouette).
    """
    rng = random.Random(seed)
    bm = bmesh.new()
    o = Vector(origin)
    for bi in range(blades):
        ang = (2.0 * math.pi * bi / blades) + rng.uniform(-0.32, 0.32)
        bh = height * rng.uniform(0.65, 1.18)
        bw = blade_w * rng.uniform(0.8, 1.2)
        lean = spread * rng.uniform(0.55, 1.15)
        b_off = Vector((math.cos(ang), math.sin(ang), 0.0)) * rng.uniform(0.0, spread * 0.35)
        fwd = Vector((math.cos(ang), math.sin(ang), 0.0))
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))

        base_c = o + b_off + Vector((0.0, 0.0, -0.008))
        v0 = bm.verts.new(base_c - side * bw - fwd * (bw * 0.45))
        v1 = bm.verts.new(base_c + side * bw - fwd * (bw * 0.45))
        v2 = bm.verts.new(base_c + fwd * (bw * 0.85))

        mid_c = o + b_off + fwd * (lean * 0.42) + Vector((0.0, 0.0, bh * 0.55))
        m0 = bm.verts.new(mid_c - side * (bw * 0.52) - fwd * (bw * 0.22))
        m1 = bm.verts.new(mid_c + side * (bw * 0.52) - fwd * (bw * 0.22))
        m2 = bm.verts.new(mid_c + fwd * (bw * 0.42))

        tip = bm.verts.new(o + b_off + fwd * lean + Vector((0.0, 0.0, bh)))

        bm.faces.new((v0, v1, m1, m0))
        bm.faces.new((v1, v2, m2, m1))
        bm.faces.new((v2, v0, m0, m2))
        bm.faces.new((m0, m1, tip))
        bm.faces.new((m1, m2, tip))
        bm.faces.new((m2, m0, tip))
        bm.faces.new((v2, v1, v0))

    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_broken_fluted_column(name, base_pos, radius, height, mat_col, mat_trim, flutes=12, break_tilt=(18, -12), seed=1):
    """
    Sculpt a medieval/classical fluted stone column with square plinth, double torus base,
    true concave vertical flutes, and a rugged diagonally fractured broken top!
    """
    objs = []
    bx, by, bz = base_pos.x, base_pos.y, base_pos.z

    plinth_h = 0.075
    plinth_w = radius * 2.55
    objs.append(add_weathered_block(
        f"{name}_Plinth",
        Vector((bx, by, bz + plinth_h * 0.5)),
        (plinth_w, plinth_w, plinth_h),
        mat_trim,
        bevel=0.012,
        wear=0.004,
        flat_bottom=True,
        seed=seed * 7 + 1,
    ))

    ring_z = bz + plinth_h
    objs.append(add_faceted_cylinder(
        f"{name}_BaseTorus1",
        Vector((bx, by, ring_z + 0.022)),
        radius * 1.24,
        radius * 1.16,
        0.044,
        None,
        mat_trim,
        segs=18,
        bevel=0.007,
        smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        f"{name}_BaseTorus2",
        Vector((bx, by, ring_z + 0.056)),
        radius * 1.12,
        radius * 1.03,
        0.030,
        None,
        mat_trim,
        segs=18,
        bevel=0.005,
        smooth=True,
    ))

    shaft_z0 = ring_z + 0.068
    shaft_h = max(0.20, height - (shaft_z0 - bz))
    segs = flutes * 3
    rings_n = 10
    bm = bmesh.new()

    tilt_x = math.tan(math.radians(break_tilt[0]))
    tilt_y = math.tan(math.radians(break_tilt[1]))

    v_rings = []
    for ir in range(rings_n + 1):
        tr = ir / float(rings_n)
        taper = 1.0 - 0.06 * tr
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            flute_phase = k % 3
            flute_fade = min(1.0, tr * 7.0) * min(1.0, (1.0 - tr) * 5.0 + 0.35)
            flute_depth = (0.095 if flute_phase == 1 else (0.025 if flute_phase == 2 else 0.0)) * flute_fade
            r_local = radius * taper * (1.0 - flute_depth)

            ca, sa = math.cos(ang), math.sin(ang)
            px = ca * r_local
            py = sa * r_local

            top_h_here = shaft_h + px * tilt_x + py * tilt_y
            jag = _hash_noise(ca * 3.2, sa * 3.2, 1.2, seed + 5) * 0.042 * (tr ** 2.4)
            pz = shaft_z0 + top_h_here * tr + jag
            w_n = _hash_noise(px * 8.0, py * 8.0, pz * 4.5, seed + 11) * 0.0038
            ring.append(bm.verts.new(Vector((bx + px + ca * w_n, by + py + sa * w_n, pz))))
        v_rings.append(ring)

    for ir in range(rings_n):
        ra, rb = v_rings[ir], v_rings[ir + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    bm.faces.new(list(reversed(v_rings[0])))

    top_ring = v_rings[-1]
    inner_ring = []
    avg_z = sum(v.co.z for v in top_ring) / len(top_ring)
    for k, tv in enumerate(top_ring):
        rel = Vector((tv.co.x - bx, tv.co.y - by, 0.0)) * 0.48
        ang = 2.0 * math.pi * k / segs
        iz = tv.co.z * 0.65 + avg_z * 0.35 + _hash_noise(math.cos(ang) * 3.5, math.sin(ang) * 3.5, 2.5, seed + 23) * 0.025
        inner_ring.append(bm.verts.new(Vector((bx + rel.x, by + rel.y, iz))))
    center_v = bm.verts.new(Vector((bx, by, avg_z + 0.015)))

    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((top_ring[k], top_ring[nk], inner_ring[nk], inner_ring[k]))
        bm.faces.new((inner_ring[k], inner_ring[nk], center_v))

    objs.append(make_bmesh_obj(f"{name}_Shaft", bm, mat_col, smooth=False))
    return objs


# ===========================================================================
# 1. TERRAIN_HEARTH_STONE — Corrupted Hearth-Stone Monolith (~1.5x1.5, H~2.35)
# ===========================================================================

def build_terrain_hearth_stone():
    clear_scene()
    objs = []

    mat_limestone = make_pbr_mat("HS_Limestone", "#676b70", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_limestone_l = make_pbr_mat("HS_LimestoneLight", "#7a7e82", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_limestone_d = make_pbr_mat("HS_LimestoneDark", "#4f5359", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_earth = make_pbr_mat("HS_Earth", "#484035", metallic=0.0, roughness=0.90, mobile_mat_type=0)
    mat_moss = make_pbr_mat("HS_Moss", "#43592c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("HS_MossLight", "#5a7035", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_grass = make_pbr_mat("HS_Grass", "#536830", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_groove = make_pbr_mat("HS_RuneGroove", "#251c28", metallic=0.02, roughness=0.88, mobile_mat_type=0)

    # Vivid corrupted crimson-violet magic (tuned for rich saturation under AgX!)
    mat_rune_violet = make_pbr_mat(
        "HS_RuneViolet",
        "#d946ef",
        metallic=0.0,
        roughness=0.22,
        emission_hex="#d946ef",
        emission_strength=2.9,
        mobile_mat_type=3,
    )
    mat_rune_crimson = make_pbr_mat(
        "HS_RuneCrimson",
        "#ff5533",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#ff4422",
        emission_strength=3.4,
        mobile_mat_type=3,
    )

    # 1. Terraced mossy earthen/stone mound pedestal (footprint ~1.48 x 1.48)
    bm_mound = bmesh.new()
    m_rings = 6
    m_segs = 28
    m_grid = []
    for ir in range(m_rings):
        tr = ir / float(m_rings - 1)
        rad_base = 0.74 * (1.0 - tr * 0.78)
        z_base = 0.0 if ir == 0 else (0.165 * (tr ** 0.70))
        ring = []
        for k in range(m_segs):
            ang = 2.0 * math.pi * k / m_segs
            r_j = 1.0 + 0.070 * math.sin(ang * 3.0 + 0.6) + 0.042 * math.cos(ang * 5.0 - 0.9)
            r = rad_base * r_j
            z_j = 0.0 if ir == 0 else (0.015 * _hash_noise(math.cos(ang) * 2.0, math.sin(ang) * 2.0, tr * 2.5, 11))
            ring.append(bm_mound.verts.new(Vector((math.cos(ang) * r, math.sin(ang) * r, max(0.0, z_base + z_j)))))
        m_grid.append(ring)

    for ir in range(m_rings - 1):
        ra, rb = m_grid[ir], m_grid[ir + 1]
        for k in range(m_segs):
            nk = (k + 1) % m_segs
            bm_mound.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    top_c = bm_mound.verts.new(Vector((0.0, 0.0, 0.17)))
    bot_c = bm_mound.verts.new(Vector((0.0, 0.0, 0.0)))
    for k in range(m_segs):
        nk = (k + 1) % m_segs
        bm_mound.faces.new((m_grid[-1][k], m_grid[-1][nk], top_c))
        bm_mound.faces.new((m_grid[0][nk], m_grid[0][k], bot_c))
    objs.append(make_bmesh_obj("HS_TerraceMound", bm_mound, mat_earth, smooth=False))

    # Terraced limestone collar flagstones hugging the monolith socket
    slab_angles = [0.22, 1.18, 2.22, 3.30, 4.35, 5.42]
    for si, ang in enumerate(slab_angles):
        dist = 0.37 + (si % 2) * 0.06
        sx, sy = math.cos(ang) * dist, math.sin(ang) * dist
        objs.append(add_weathered_block(
            f"HS_BaseSlab_{si}",
            Vector((sx, sy, 0.115 + (si % 2) * 0.014)),
            (0.30, 0.23, 0.095),
            mat_limestone_d if si % 2 == 0 else mat_limestone,
            rot_mat3=rot_deg((si - 2.5) * 1.8, (si % 3 - 1) * 2.0, math.degrees(ang) + 22),
            bevel=0.016,
            wear=0.008,
            seed=40 + si,
        ))

    # 2. Cleanly Chiseled Standing Hearth-Stone Monolith (Z=0.04..2.35)
    # Uses broad geological rock planes & clean strata instead of high-freq waffle noise!
    def monolith_profile(tz):
        if tz < 0.72:
            u = tz / 0.72
            hw = 0.44 - 0.09 * (u ** 1.35) + 0.036 * math.sin(u * math.pi)
            hd = 0.265 - 0.055 * (u ** 1.25) + 0.018 * math.sin(u * math.pi * 0.9)
        else:
            u = (tz - 0.72) / 0.28
            # Asymmetric ancient menhir taper up to a bold craggy standing-stone crown!
            dome = math.sqrt(max(0.012, 1.0 - (u ** 1.72)))
            hw = 0.35 * dome
            hd = 0.21 * dome
        cx = 0.032 * math.sin(tz * math.pi * 1.1) - 0.024 * (tz ** 1.7)
        cy = 0.010 * math.sin(tz * math.pi * 0.85)
        return hw, hd, cx, cy

    # Broad angular cleavage planes for genuine chiseled Pyrenean limestone flanks!
    def monolith_surface_point(tz, ang):
        z_min, z_max = 0.04, 2.34
        z = z_min + (z_max - z_min) * tz
        hw, hd, cx, cy = monolith_profile(tz)
        ca, sa = math.cos(ang), math.sin(ang)

        # Clean faceted octagonal-superellipse cross-section (broad flat rune faces, bold chiseled side bevels!)
        p_exp = 0.74
        scx = math.copysign(abs(ca) ** p_exp, ca)
        scy = math.copysign(abs(sa) ** p_exp, sa)

        # Smooth low-frequency geological undulations & broad horizontal strata steps (ZERO waffle grid!)
        face_mask = 1.0 - 0.62 * (abs(sa) ** 3.0) * (1.0 if 0.20 < tz < 0.85 else 0.30)
        broad_wave = (
            0.026 * math.sin(tz * 4.8 + ca * 2.1 + 0.7)
            + 0.016 * math.cos(tz * 9.2 - ca * 1.4 - sa * 1.1)
        ) * face_mask
        strata = 0.008 * math.sin(tz * 16.0 + ca * 0.9) * face_mask

        # Two crisp natural weathering fracture clefts across the stone
        crack1_d = abs((tz - 0.64) - 0.26 * ca)
        crack1 = -0.022 * math.exp(-((crack1_d / 0.032) ** 2)) * (0.35 + 0.65 * abs(ca))
        crack2_d = abs((tz - 0.30) + 0.20 * ca)
        crack2 = -0.018 * math.exp(-((crack2_d / 0.030) ** 2)) * max(0.0, ca)

        # Weathered right shoulder quarry-split chip near top
        chip = -0.048 * max(0.0, ca) * math.exp(-(((tz - 0.79) / 0.11) ** 2))
        left_ledge = 0.024 * max(0.0, -ca) * math.exp(-(((tz - 0.42) / 0.12) ** 2))

        disp = broad_wave + strata + crack1 + crack2 + chip + left_ledge
        px = cx + scx * (hw + disp)
        py = cy + scy * (hd + disp * 0.55)
        pz = z + (0.018 * math.sin(ang * 2.0 + 0.6) if tz > 0.86 else 0.0)
        return Vector((px, py, pz))

    bm_mono = bmesh.new()
    z_steps = 22
    a_segs = 24  # Bold, clean chiseled rock planes!
    mono_rings = []
    for iz in range(z_steps):
        tz = iz / float(z_steps - 1)
        if iz == z_steps - 1:
            tz = 0.985
        ring = []
        for k in range(a_segs):
            ang = 2.0 * math.pi * k / a_segs
            ring.append(bm_mono.verts.new(monolith_surface_point(tz, ang)))
        mono_rings.append(ring)

    for iz in range(z_steps - 1):
        ra, rb = mono_rings[iz], mono_rings[iz + 1]
        for k in range(a_segs):
            nk = (k + 1) % a_segs
            bm_mono.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    peak_pt = monolith_surface_point(1.0, 0.0)
    peak_pt.z = 2.35
    v_peak = bm_mono.verts.new(peak_pt)
    v_bot = bm_mono.verts.new(Vector((0.0, 0.0, 0.04)))
    for k in range(a_segs):
        nk = (k + 1) % a_segs
        bm_mono.faces.new((mono_rings[-1][k], mono_rings[-1][nk], v_peak))
        bm_mono.faces.new((mono_rings[0][nk], mono_rings[0][k], v_bot))

    objs.append(make_bmesh_obj("HS_Monolith", bm_mono, mat_limestone, smooth=False))

    def surface_on_face(xf, zf, side_sign=-1.0, offset=0.016):
        tz = max(0.02, min(0.96, (zf - 0.04) / 2.30))
        hw, hd, cx, cy = monolith_profile(tz)
        u = max(-0.88, min(0.88, (xf - cx) / max(0.08, hw)))
        ang = (-math.pi * 0.5 + math.asin(u)) if side_sign < 0 else (math.pi * 0.5 - math.asin(u))
        pt = monolith_surface_point(tz, ang)
        pt_x = monolith_surface_point(tz, ang + (0.04 if side_sign < 0 else -0.04))
        pt_z = monolith_surface_point(min(0.98, tz + 0.02), ang)
        nrm = (pt_x - pt).cross(pt_z - pt)
        if nrm.length < 1e-6:
            nrm = Vector((0.0, side_sign, 0.0))
        else:
            nrm.normalize()
            if nrm.y * side_sign < 0.0:
                nrm = -nrm
        return pt + nrm * offset

    def add_sigil_stroke(name, pts_2d, side_sign, radius, mat_glow, mat_frame=mat_groove):
        bm_back = bmesh.new()
        back_pts = [surface_on_face(x, z, side_sign, offset=0.009) for (x, z) in pts_2d]
        loft_tube(bm_back, back_pts, [radius * 1.65] * len(back_pts), segs=6, aspect_x=1.0, aspect_y=0.45, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"{name}_Groove", bm_back, mat_frame, smooth=False))

        bm_glow = bmesh.new()
        glow_pts = [surface_on_face(x, z, side_sign, offset=0.022) for (x, z) in pts_2d]
        n = len(glow_pts)
        glow_rads = [radius * (0.65 if min(i, n - 1 - i) == 0 else 1.0) for i in range(n)]
        loft_tube(bm_glow, glow_pts, glow_rads, segs=8, aspect_x=1.0, aspect_y=0.62, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"{name}_Glow", bm_glow, mat_glow, smooth=True))

    # 3. Deeply Carved Vertical Occult Hearth Sigil on BOTH Front (-Y) and Back (+Y) faces!
    for side_label, sgn in [("Front", -1.0), ("Back", 1.0)]:
        # Central vertical Hearth cleft (molten crimson-orange core)
        cleft_pts = [(0.0, 0.56 + i * 0.148) for i in range(10)]
        add_sigil_stroke(f"HS_Sigil_{side_label}_Cleft", cleft_pts, sgn, 0.0175, mat_rune_crimson)

        # Outer Concentric Diamond (corrupted crimson-violet)
        outer_d = [
            (0.0, 1.94), (0.115, 1.76), (0.19, 1.57), (0.115, 1.38),
            (0.0, 1.20), (-0.115, 1.38), (-0.19, 1.57), (-0.115, 1.76), (0.0, 1.94),
        ]
        add_sigil_stroke(f"HS_Sigil_{side_label}_OuterDiamond", outer_d, sgn, 0.016, mat_rune_violet)

        # Inner Concentric Diamond / Hearth Heart (bright crimson-orange)
        inner_d = [
            (0.0, 1.77), (0.098, 1.57), (0.0, 1.37), (-0.098, 1.57), (0.0, 1.77),
        ]
        add_sigil_stroke(f"HS_Sigil_{side_label}_InnerDiamond", inner_d, sgn, 0.0145, mat_rune_crimson)

        # Crown occult horns above the diamond
        add_sigil_stroke(f"HS_Sigil_{side_label}_CrownL", [(-0.02, 1.97), (-0.095, 2.04), (-0.13, 1.99)], sgn, 0.013, mat_rune_violet)
        add_sigil_stroke(f"HS_Sigil_{side_label}_CrownR", [(0.02, 1.97), (0.095, 2.04), (0.13, 1.99)], sgn, 0.013, mat_rune_violet)

        # Ritual side rune bars & lower corrupted fissure veins
        side_bars = [
            [(-0.22, 1.57), (-0.285, 1.52)],
            [(0.22, 1.57), (0.285, 1.52)],
            [(-0.03, 1.12), (-0.138, 1.03), (-0.178, 0.96)],
            [(0.03, 1.12), (0.138, 1.03), (0.178, 0.96)],
            [(-0.03, 0.88), (-0.13, 0.84)],
            [(0.03, 0.88), (0.13, 0.84)],
            [(-0.03, 0.72), (-0.11, 0.65)],
            [(0.03, 0.72), (0.11, 0.65)],
            # Subtle corrupted magic fracture tendrils creeping down near base
            [(-0.015, 0.56), (-0.085, 0.44), (-0.125, 0.34)],
            [(0.015, 0.56), (0.075, 0.43), (0.115, 0.35)],
        ]
        for bi, bpts in enumerate(side_bars):
            bmat = mat_rune_violet if (bi % 2 == 0) else mat_rune_crimson
            add_sigil_stroke(f"HS_Sigil_{side_label}_Bar_{bi}", bpts, sgn, 0.0125 if bi < 8 else 0.009, bmat)

        # Glowing hearth heart node at center
        heart_pt = surface_on_face(0.0, 1.57, sgn, offset=0.025)
        objs.append(add_sphere_part(
            f"HS_Sigil_{side_label}_HeartCore",
            heart_pt,
            0.030,
            mat_rune_crimson,
            segs=10,
            rings=8,
            scale_vec=(0.85, 0.55, 1.38),
        ))

    # 4. Ring of 6 Smaller Tilted Ritual Cairn Stones around the base
    cairn_specs = [
        (-135, 0.56, (0.17, 0.14, 0.29), 14, -10, 15, mat_limestone_d),
        (-52, 0.58, (0.18, 0.14, 0.25), 18, 12, -25, mat_limestone),
        (12, 0.54, (0.16, 0.13, 0.35), -11, 16, 40, mat_limestone_l),
        (78, 0.57, (0.17, 0.14, 0.28), -16, -9, 10, mat_limestone_d),
        (142, 0.56, (0.19, 0.14, 0.32), -12, -15, -30, mat_limestone),
        (-172, 0.53, (0.15, 0.12, 0.22), 10, 14, 55, mat_limestone_l),
    ]
    for ci, (ang_d, dist, rads, tp, tr, yaw_e, cmat) in enumerate(cairn_specs):
        ang = math.radians(ang_d)
        cx, cy = math.cos(ang) * dist, math.sin(ang) * dist
        cz = rads[2] * 0.72 + 0.02
        objs.append(add_sculpted_stone(
            f"HS_Cairn_{ci}",
            Vector((cx, cy, cz)),
            rads,
            cmat,
            rot_mat3=rot_deg(tp, tr, ang_d + yaw_e),
            seed=101 + ci * 13,
            subdivs=2,
            flat_bottom_z=0.0,
            chiseled=0.20,
        ))

    rng = random.Random(2026)
    for pi in range(12):
        ang = (2.0 * math.pi * pi / 12.0) + rng.uniform(-0.20, 0.20)
        dist = rng.uniform(0.55, 0.72)
        pr = rng.uniform(0.048, 0.078)
        objs.append(add_sculpted_stone(
            f"HS_Pebble_{pi}",
            Vector((math.cos(ang) * dist, math.sin(ang) * dist, pr * 0.42)),
            (pr * 1.30, pr * 0.95, pr * 0.62),
            mat_limestone_d if pi % 2 == 0 else mat_limestone,
            rot_mat3=rot_deg(rng.uniform(-10, 10), rng.uniform(-10, 10), rng.uniform(0, 180)),
            seed=300 + pi,
            subdivs=1,
            flat_bottom_z=0.0,
            chiseled=0.16,
        ))

    # 5. Flatter, Organically Draped Moss Pads climbing the monolith base & nestled among cairn stones
    moss_base_patches = [
        # Climbing monolith base seams (hugging stone surface cleanly)
        (Vector((-0.36, -0.14, 0.30)), (0.14, 0.09, 0.14), rot_deg(12, -32, 22), mat_moss),
        (Vector((0.37, -0.10, 0.25)), (0.13, 0.09, 0.12), rot_deg(-8, 34, -18), mat_moss_l),
        (Vector((-0.33, 0.15, 0.48)), (0.12, 0.08, 0.14), rot_deg(-18, -28, 142), mat_moss),
        (Vector((0.34, 0.14, 0.38)), (0.14, 0.08, 0.13), rot_deg(-14, 30, -148), mat_moss_l),
        # Ground moss carpet pads nestled between cairn stones & mound rim
        (Vector((-0.26, -0.45, 0.08)), (0.20, 0.16, 0.042), rot_deg(4, -5, 28), mat_moss),
        (Vector((0.38, -0.34, 0.07)), (0.19, 0.15, 0.040), rot_deg(5, 4, -38), mat_moss_l),
        (Vector((0.22, 0.48, 0.08)), (0.21, 0.16, 0.042), rot_deg(-4, 4, 18), mat_moss),
        (Vector((-0.44, 0.24, 0.07)), (0.19, 0.15, 0.040), rot_deg(-4, -5, 62), mat_moss_l),
        (Vector((-0.02, -0.56, 0.05)), (0.18, 0.13, 0.036), rot_deg(6, 0, 5), mat_moss_l),
        (Vector((-0.18, 0.52, 0.06)), (0.17, 0.14, 0.038), rot_deg(-5, -3, -22), mat_moss),
    ]
    for mi, (mc, mr, mrot, mmat) in enumerate(moss_base_patches):
        objs.append(add_moss_cushion(f"HS_Moss_{mi}", mc, mr, mmat, rot_mat3=mrot, seed=500 + mi))

    tuft_angles = [-155, -108, -74, -22, 24, 58, 110, 152, 185, -42]
    for ti, tang_d in enumerate(tuft_angles):
        ang = math.radians(tang_d)
        dist = 0.45 + (ti % 3) * 0.10
        tx, ty = math.cos(ang) * dist, math.sin(ang) * dist
        tz = 0.09 if dist < 0.56 else 0.04
        objs.append(add_solid_grass_tuft(
            f"HS_GrassTuft_{ti}",
            Vector((tx, ty, tz)),
            mat_grass if ti % 2 == 0 else mat_moss_l,
            blades=6 + (ti % 3),
            height=0.13 + (ti % 3) * 0.032,
            spread=0.085,
            blade_w=0.017,
            seed=600 + ti,
        ))

    export_and_verify_terrain("terrain_hearth_stone", objs, mobile_target_tris=9500)


# ===========================================================================
# 2. TERRAIN_STONE_BRIDGE — Arched Alpine Stone Bridge (~4.2x2.0, deck H~0.58)
# ===========================================================================

def build_terrain_stone_bridge():
    clear_scene()
    objs = []

    mat_stone = make_pbr_mat("BR_Stone", "#847e72", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("BR_StoneLight", "#989182", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("BR_StoneDark", "#67635a", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_cobble_a = make_pbr_mat("BR_CobbleA", "#77736a", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_cobble_b = make_pbr_mat("BR_CobbleB", "#8c8679", metallic=0.01, roughness=0.83, mobile_mat_type=0)
    mat_cobble_c = make_pbr_mat("BR_CobbleC", "#636058", metallic=0.01, roughness=0.86, mobile_mat_type=0)
    mat_vault = make_pbr_mat("BR_VaultDark", "#54514b", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_moss = make_pbr_mat("BR_Moss", "#43592c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("BR_MossLight", "#5a7035", metallic=0.0, roughness=0.84, mobile_mat_type=0)

    HALF_L = 2.10
    DECK_HW = 0.88
    ROAD_HW = 0.72
    PARAPET_Y0 = 0.74
    PARAPET_Y1 = 0.94

    # Twin graceful alpine stone arches centered at X = -0.86 and X = +0.86
    ARCH_CENTERS = (-0.86, 0.86)
    ARCH_RX = 0.56
    ARCH_SPRING_Z = 0.13
    ARCH_RZ = 0.29  # Apex at Z = 0.42 -> vivid, prominent semicircular voussoirs!

    def deck_z(x):
        """
        Smooth classical medieval bridge camber:
        - Gently flat/walkable crown peaking at Z = 0.58 across center
        - Smoothly descends toward Z = 0.42 at X = +-1.60
        - Gentle, natural approach slope down to Z = 0.09 at outer threshold X = +-2.10!
        """
        ax = abs(x)
        if ax <= 1.58:
            t = ax / 1.58
            return 0.58 - 0.15 * (t ** 1.85)  # 0.58 -> 0.43
        else:
            t = min(1.0, (ax - 1.58) / (HALF_L - 1.58))
            s = t * t * (3.0 - 2.0 * t)
            return 0.43 * (1.0 - s) + 0.09 * s

    def arch_underside_z(x):
        for ac in ARCH_CENTERS:
            dx = x - ac
            if abs(dx) < ARCH_RX:
                u = dx / ARCH_RX
                return ARCH_SPRING_Z + ARCH_RZ * math.sqrt(max(0.0, 1.0 - u * u))
        return 0.0

    # 1. Core Arched Masonry Bridge Body & Barrel Vaults
    x_samples = []
    for i in range(7):
        x_samples.append(-HALF_L + (1.42 - HALF_L) * (-i / 6.0))
    for i in range(1, 17):
        ang = math.pi * (1.0 - i / 16.0)
        x_samples.append(ARCH_CENTERS[0] + math.cos(ang) * ARCH_RX)
    for xv in (-0.22, -0.11, 0.0, 0.11, 0.22, 0.30):
        x_samples.append(xv)
    for i in range(1, 17):
        ang = math.pi * (1.0 - i / 16.0)
        x_samples.append(ARCH_CENTERS[1] + math.cos(ang) * ARCH_RX)
    for i in range(1, 7):
        x_samples.append(1.42 + (HALF_L - 1.42) * (i / 6.0))

    xs = []
    for xv in x_samples:
        if not xs or abs(xv - xs[-1]) > 1e-4:
            xs.append(xv)

    bm_body = bmesh.new()
    ring_cols = []
    for xv in xs:
        zt = deck_z(xv) - 0.016
        zb = arch_underside_z(xv)
        if zb > zt - 0.04:
            zb = zt - 0.04
        batter = 0.042 if zb < 0.01 else 0.0
        v_bf = bm_body.verts.new(Vector((xv, -(DECK_HW + batter), zb)))
        v_tf = bm_body.verts.new(Vector((xv, -DECK_HW, zt)))
        v_tb = bm_body.verts.new(Vector((xv, DECK_HW, zt)))
        v_bb = bm_body.verts.new(Vector((xv, DECK_HW + batter, zb)))
        ring_cols.append((v_bf, v_tf, v_tb, v_bb))

    for i in range(len(ring_cols) - 1):
        a0, a1, a2, a3 = ring_cols[i]
        b0, b1, b2, b3 = ring_cols[i + 1]
        bm_body.faces.new((a0, b0, b1, a1))
        bm_body.faces.new((a1, b1, b2, a2))
        bm_body.faces.new((a2, b2, b3, a3))
        bm_body.faces.new((a3, b3, b0, a0))

    a0, a1, a2, a3 = ring_cols[0]
    bm_body.faces.new((a3, a2, a1, a0))
    e0, e1, e2, e3 = ring_cols[-1]
    bm_body.faces.new((e0, e1, e2, e3))
    objs.append(make_bmesh_obj("BR_MainBody", bm_body, mat_stone, smooth=False))

    # Clean beveled threshold apron slabs at X = +-2.10 grounding the roadway entry smoothly to Z=0
    for side, sx in [("L", -HALF_L - 0.03), ("R", HALF_L + 0.03)]:
        objs.append(add_weathered_block(
            f"BR_Threshold_{side}",
            Vector((sx, 0.0, 0.042)),
            (0.14, ROAD_HW * 2.08, 0.084),
            mat_stone_l,
            bevel=0.014,
            wear=0.003,
            flat_bottom=True,
            flat_top=True,
            seed=15,
        ))

    # 2. Barrel Vault Ribs & Radiating Voussoir Arch Rings (both arches, both faces!)
    for ai, ac in enumerate(ARCH_CENTERS):
        for ry in (-0.52, 0.0, 0.52):
            bm_rib = bmesh.new()
            rib_pts = []
            for k in range(13):
                ang = math.radians(172.0 - k * (164.0 / 12.0))
                rx_p = ac + math.cos(ang) * (ARCH_RX - 0.015)
                rz_p = ARCH_SPRING_Z + math.sin(ang) * (ARCH_RZ - 0.015)
                rib_pts.append(Vector((rx_p, ry, rz_p)))
            loft_tube(bm_rib, rib_pts, [0.026] * len(rib_pts), segs=6, aspect_x=1.4, aspect_y=0.7, cap_start=True, cap_end=True)
            objs.append(make_bmesh_obj(f"BR_VaultRib_{ai}_{int(ry*10)}", bm_rib, mat_vault, smooth=False))

        n_vous = 11
        for side_label, sgn in [("F", -1.0), ("B", 1.0)]:
            for vi in range(n_vous):
                a0 = math.radians(178.0 - vi * (176.0 / n_vous))
                a1 = math.radians(178.0 - (vi + 1) * (176.0 / n_vous))
                is_keystone = (vi == n_vous // 2)
                r_in = ARCH_RX - 0.018
                r_out = ARCH_RX + (0.145 if is_keystone else 0.115)
                rz_in = ARCH_RZ - 0.012
                rz_out = ARCH_RZ + (0.125 if is_keystone else 0.095)

                y_in = sgn * (DECK_HW - 0.04)
                y_out = sgn * (DECK_HW + (0.056 if is_keystone else 0.040))

                bm_v = bmesh.new()
                gap = math.radians(0.85)
                aa, ab = a0 - gap, a1 + gap
                p_in_a = Vector((ac + math.cos(aa) * r_in, 0.0, ARCH_SPRING_Z + math.sin(aa) * rz_in))
                p_in_b = Vector((ac + math.cos(ab) * r_in, 0.0, ARCH_SPRING_Z + math.sin(ab) * rz_in))
                p_out_a = Vector((ac + math.cos(aa) * r_out, 0.0, ARCH_SPRING_Z + math.sin(aa) * rz_out))
                p_out_b = Vector((ac + math.cos(ab) * r_out, 0.0, ARCH_SPRING_Z + math.sin(ab) * rz_out))

                for pt in (p_out_a, p_out_b):
                    max_z = deck_z(pt.x) - (0.012 if not is_keystone else -0.010)
                    if pt.z > max_z:
                        pt.z = max_z

                v_i = [bm_v.verts.new(Vector((p.x, y_in, p.z))) for p in (p_in_a, p_in_b, p_out_b, p_out_a)]
                v_o = [bm_v.verts.new(Vector((p.x, y_out, p.z))) for p in (p_in_a, p_in_b, p_out_b, p_out_a)]

                bm_v.faces.new(v_i)
                bm_v.faces.new(list(reversed(v_o)))
                for k in range(4):
                    nk = (k + 1) % 4
                    bm_v.faces.new((v_i[k], v_i[nk], v_o[nk], v_o[k]))
                bmesh.ops.bevel(bm_v, geom=list(bm_v.edges), offset=0.008, segments=1, affect="EDGES", clamp_overlap=True)
                vmat = mat_stone_l if (is_keystone or vi % 2 == 0) else mat_stone_d
                objs.append(make_bmesh_obj(f"BR_Voussoir_{ai}_{side_label}_{vi}", bm_v, vmat, smooth=False))

    # 3. Central & End Triangular Cutwater Piers (central rises into parapet pilaster; end cutwaters cap cleanly under cornice!)
    def add_cutwater_pier(name, px, half_w, proj_y, top_z, pilaster_top_z=None, seed=1):
        for sgn in (-1.0, 1.0):
            bm_cw = bmesh.new()
            y_base = sgn * (DECK_HW - 0.03)
            y_mid = sgn * (DECK_HW + proj_y * 0.56)
            y_tip = sgn * (DECK_HW + proj_y)
            z0 = 0.0
            z1 = top_z * 0.70
            z2 = top_z
            b_ring = [
                bm_cw.verts.new(Vector((px - half_w * 1.08, y_base, z0))),
                bm_cw.verts.new(Vector((px - half_w * 0.96, y_mid, z0))),
                bm_cw.verts.new(Vector((px, y_tip * 1.02, z0))),
                bm_cw.verts.new(Vector((px + half_w * 0.96, y_mid, z0))),
                bm_cw.verts.new(Vector((px + half_w * 1.08, y_base, z0))),
            ]
            m_ring = [
                bm_cw.verts.new(Vector((px - half_w, y_base, z1))),
                bm_cw.verts.new(Vector((px - half_w * 0.86, y_mid * 0.97, z1))),
                bm_cw.verts.new(Vector((px, y_tip * 0.96, z1))),
                bm_cw.verts.new(Vector((px + half_w * 0.86, y_mid * 0.97, z1))),
                bm_cw.verts.new(Vector((px + half_w, y_base, z1))),
            ]
            t_ring = [
                bm_cw.verts.new(Vector((px - half_w * 0.88, y_base, z2))),
                bm_cw.verts.new(Vector((px - half_w * 0.60, y_base + sgn * 0.05, z2))),
                bm_cw.verts.new(Vector((px, y_base + sgn * 0.08, z2))),
                bm_cw.verts.new(Vector((px + half_w * 0.60, y_base + sgn * 0.05, z2))),
                bm_cw.verts.new(Vector((px + half_w * 0.88, y_base, z2))),
            ]
            for ra, rb in ((b_ring, m_ring), (m_ring, t_ring)):
                for k in range(5):
                    nk = (k + 1) % 5
                    bm_cw.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
            bm_cw.faces.new(list(reversed(b_ring)))
            bm_cw.faces.new(t_ring)
            bmesh.ops.bevel(bm_cw, geom=list(bm_cw.edges), offset=0.009, segments=1, affect="EDGES", clamp_overlap=True)
            objs.append(make_bmesh_obj(f"{name}_Cutwater_{'F' if sgn < 0 else 'B'}", bm_cw, mat_stone_d, smooth=False))

            if pilaster_top_z is not None and pilaster_top_z > top_z:
                ph = pilaster_top_z - (z1 - 0.02)
                objs.append(add_weathered_block(
                    f"{name}_Pilaster_{'F' if sgn < 0 else 'B'}",
                    Vector((px, sgn * (PARAPET_Y1 + 0.025), (z1 - 0.02) + ph * 0.5)),
                    (half_w * 1.42, 0.14, ph),
                    mat_stone_l,
                    bevel=0.011,
                    wear=0.004,
                    seed=seed + (3 if sgn < 0 else 7),
                ))

    # Central double-buttressed cutwater pier rising cleanly up into parapet pilaster!
    add_cutwater_pier("BR_CenterPier", 0.0, 0.25, 0.24, 0.45, pilaster_top_z=deck_z(0.0) + 0.30, seed=21)
    # Sturdy end abutment cutwater piers terminating cleanly under the cornice (zero clash with end newels!)
    add_cutwater_pier("BR_LeftPier", -1.62, 0.23, 0.18, 0.37, pilaster_top_z=None, seed=22)
    add_cutwater_pier("BR_RightPier", 1.62, 0.23, 0.18, 0.37, pilaster_top_z=None, seed=23)

    # Projecting chamfered stringcourse cornice belt tracing the bridge deck curve
    for sgn in (-1.0, 1.0):
        n_sc = 16
        for si in range(n_sc):
            x0 = -1.96 + (3.92 * si / n_sc)
            x1 = -1.96 + (3.92 * (si + 1) / n_sc)
            xm = 0.5 * (x0 + x1)
            z0, z1 = deck_z(x0), deck_z(x1)
            zm = 0.5 * (z0 + z1) - 0.010
            slope = math.degrees(math.atan2(z1 - z0, x1 - x0))
            seg_len = math.hypot(x1 - x0, z1 - z0) - 0.010
            objs.append(add_weathered_block(
                f"BR_Cornice_{'F' if sgn < 0 else 'B'}_{si}",
                Vector((xm, sgn * (DECK_HW + 0.045), zm)),
                (seg_len, 0.105, 0.062),
                mat_stone_l if si % 2 == 0 else mat_stone,
                rot_mat3=rot_deg(0.0, -slope, 0.0),
                bevel=0.009,
                wear=0.003,
                seed=70 + si,
            ))

    # 4. Gently Cambered Cobblestone Roadway Deck (flat-topped walkable flagstones & curbs!)
    n_curbs = 14
    for sgn in (-1.0, 1.0):
        for ci in range(n_curbs):
            x0 = -2.02 + (4.04 * ci / n_curbs)
            x1 = -2.02 + (4.04 * (ci + 1) / n_curbs)
            xm = 0.5 * (x0 + x1)
            z0, z1 = deck_z(x0), deck_z(x1)
            zm = 0.5 * (z0 + z1)
            slope = math.degrees(math.atan2(z1 - z0, x1 - x0))
            seg_len = math.hypot(x1 - x0, z1 - z0) - 0.012
            objs.append(add_weathered_block(
                f"BR_Curb_{'F' if sgn < 0 else 'B'}_{ci}",
                Vector((xm, sgn * (ROAD_HW - 0.03), zm + 0.006)),
                (seg_len, 0.11, 0.042),
                mat_stone_l,
                rot_mat3=rot_deg(0.0, -slope, 0.0),
                bevel=0.008,
                wear=0.002,
                flat_top=True,
                seed=120 + ci,
            ))

    cobble_bms = [bmesh.new(), bmesh.new(), bmesh.new()]
    rng = random.Random(404)
    n_rows = 19
    for ri in range(n_rows):
        x0 = -2.04 + (4.08 * ri / n_rows)
        x1 = -2.04 + (4.08 * (ri + 1) / n_rows)
        xm = 0.5 * (x0 + x1)
        z0, z1 = deck_z(x0), deck_z(x1)
        zm = 0.5 * (z0 + z1)
        slope_rad = math.atan2(z1 - z0, x1 - x0)
        row_len = math.hypot(x1 - x0, z1 - z0) - 0.022

        n_cols = 5 if (ri % 2 == 0) else 6
        span_y = (ROAD_HW - 0.09) * 2.0
        step_y = span_y / n_cols
        for ci in range(n_cols):
            yc = -(ROAD_HW - 0.09) + (ci + 0.5) * step_y + rng.uniform(-0.009, 0.009)
            cw = row_len * rng.uniform(0.90, 0.98)
            cd = step_y * rng.uniform(0.84, 0.94)
            ch = 0.034
            camber_y = 0.007 * (1.0 - (yc / ROAD_HW) ** 2)
            bm_c = cobble_bms[(ri * 3 + ci) % 3]
            ret = bmesh.ops.create_cube(bm_c, size=1.0)
            verts = ret["verts"]
            bmesh.ops.scale(bm_c, vec=(cw, cd, ch), verts=verts)
            for v in verts:
                if v.co.z > 0.0:
                    v.co.x *= 0.92
                    v.co.y *= 0.92
            rm = Euler((0.0, -slope_rad, rng.uniform(-0.025, 0.025)), "XYZ").to_matrix().to_4x4()
            bmesh.ops.transform(
                bm_c,
                matrix=Matrix.Translation(Vector((xm, yc, zm + camber_y - 0.004))) @ rm,
                verts=verts,
            )

    for idx, (bm_c, cmat) in enumerate(zip(cobble_bms, (mat_cobble_a, mat_cobble_b, mat_cobble_c))):
        objs.append(make_bmesh_obj(f"BR_Cobbles_{idx}", bm_c, cmat, smooth=False))

    # 5. Low Beveled Stone Parapet Walls with Individual Capstones & 4 Grounded Corner Newel Posts
    parapet_mid_y = 0.5 * (PARAPET_Y0 + PARAPET_Y1)
    parapet_thick = PARAPET_Y1 - PARAPET_Y0
    parapet_h = 0.25

    for sgn in (-1.0, 1.0):
        n_pseg = 12
        for pi in range(n_pseg):
            x0 = -1.92 + (3.84 * pi / n_pseg)
            x1 = -1.92 + (3.84 * (pi + 1) / n_pseg)
            xm = 0.5 * (x0 + x1)
            z0, z1 = deck_z(x0), deck_z(x1)
            zm = 0.5 * (z0 + z1)
            slope = math.degrees(math.atan2(z1 - z0, x1 - x0))
            seg_len = math.hypot(x1 - x0, z1 - z0) - 0.008

            objs.append(add_weathered_block(
                f"BR_ParapetLow_{'F' if sgn < 0 else 'B'}_{pi}",
                Vector((xm, sgn * parapet_mid_y, zm + parapet_h * 0.28)),
                (seg_len, parapet_thick, parapet_h * 0.58),
                mat_stone if pi % 2 == 0 else mat_stone_d,
                rot_mat3=rot_deg(0.0, -slope, 0.0),
                bevel=0.009,
                wear=0.003,
                seed=210 + pi,
            ))
            objs.append(add_weathered_block(
                f"BR_ParapetHigh_{'F' if sgn < 0 else 'B'}_{pi}",
                Vector((xm, sgn * parapet_mid_y, zm + parapet_h * 0.78)),
                (seg_len, parapet_thick * 0.96, parapet_h * 0.48),
                mat_stone_d if pi % 2 == 0 else mat_stone,
                rot_mat3=rot_deg(0.0, -slope, 0.0),
                bevel=0.009,
                wear=0.003,
                seed=240 + pi,
            ))
            objs.append(add_weathered_block(
                f"BR_Capstone_{'F' if sgn < 0 else 'B'}_{pi}",
                Vector((xm, sgn * parapet_mid_y, zm + parapet_h + 0.032)),
                (seg_len + 0.004, parapet_thick + 0.062, 0.064),
                mat_stone_l if pi % 2 == 0 else mat_stone,
                rot_mat3=rot_deg(0.0, -slope, 0.0),
                bevel=0.013,
                wear=0.003,
                seed=280 + pi,
            ))

        # 4 Grounded Entrance Newel Posts (seated solidly down to Z=0!) + Central Refuge Capstone Pier
        for k, px in enumerate((-1.98, 1.98)):
            top_post_z = deck_z(px) + 0.34
            objs.append(add_weathered_block(
                f"BR_EndNewel_{'F' if sgn < 0 else 'B'}_{k}",
                Vector((px, sgn * (parapet_mid_y + 0.015), top_post_z * 0.5)),
                (0.28, parapet_thick + 0.08, top_post_z),
                mat_stone_l,
                bevel=0.013,
                wear=0.004,
                flat_bottom=True,
                seed=320 + k * 7,
            ))
            objs.append(add_faceted_cylinder(
                f"BR_EndNewelCap_{'F' if sgn < 0 else 'B'}_{k}",
                Vector((px, sgn * (parapet_mid_y + 0.015), top_post_z + 0.034)),
                0.20,
                0.12,
                0.068,
                rot_deg(0.0, 0.0, 45.0),
                mat_stone_l,
                segs=4,
                bevel=0.007,
                smooth=False,
            ))

        # Central refuge capstone pillar over central cutwater pilaster
        cz_top = deck_z(0.0) + 0.34
        objs.append(add_weathered_block(
            f"BR_CenterCapPier_{'F' if sgn < 0 else 'B'}",
            Vector((0.0, sgn * (parapet_mid_y + 0.02), deck_z(0.0) + 0.16)),
            (0.36, parapet_thick + 0.085, 0.36),
            mat_stone_l,
            bevel=0.013,
            wear=0.004,
            seed=340,
        ))
        objs.append(add_faceted_cylinder(
            f"BR_CenterCapTop_{'F' if sgn < 0 else 'B'}",
            Vector((0.0, sgn * (parapet_mid_y + 0.02), cz_top + 0.036)),
            0.24,
            0.145,
            0.072,
            rot_deg(0.0, 0.0, 45.0),
            mat_stone_l,
            segs=4,
            bevel=0.008,
            smooth=False,
        ))

    # 6. Flatter Organically Draped Moss Pads & Alpine Tufts along wet cutwaters & parapet corners
    bridge_moss = [
        (Vector((0.0, -1.03, 0.07)), (0.19, 0.12, 0.065), rot_deg(16, 0, 0), mat_moss),
        (Vector((0.0, 1.03, 0.07)), (0.19, 0.12, 0.065), rot_deg(-16, 0, 0), mat_moss),
        (Vector((-1.62, -0.99, 0.06)), (0.18, 0.11, 0.060), rot_deg(12, 6, 8), mat_moss_l),
        (Vector((1.62, -0.99, 0.06)), (0.18, 0.11, 0.060), rot_deg(12, -6, -8), mat_moss),
        (Vector((-1.62, 0.99, 0.06)), (0.18, 0.11, 0.060), rot_deg(-12, 6, -8), mat_moss),
        (Vector((1.62, 0.99, 0.06)), (0.18, 0.11, 0.060), rot_deg(-12, -6, 8), mat_moss_l),
        # Creeping moss along cutwater hoods & parapet ledges
        (Vector((0.0, -0.97, 0.36)), (0.14, 0.07, 0.045), rot_deg(24, 0, 0), mat_moss_l),
        (Vector((0.0, 0.97, 0.36)), (0.14, 0.07, 0.045), rot_deg(-24, 0, 0), mat_moss),
        (Vector((-1.32, -0.90, 0.56)), (0.15, 0.055, 0.038), rot_deg(10, 10, 0), mat_moss_l),
        (Vector((1.28, 0.90, 0.56)), (0.15, 0.055, 0.038), rot_deg(-10, -10, 0), mat_moss),
    ]
    for mi, (mc, mr, mrot, mmat) in enumerate(bridge_moss):
        objs.append(add_moss_cushion(f"BR_Moss_{mi}", mc, mr, mmat, rot_mat3=mrot, seed=700 + mi))

    bridge_tufts = [
        (Vector((-1.88, -0.98, 0.03)), 0.12),
        (Vector((1.88, -0.98, 0.03)), 0.11),
        (Vector((-1.88, 0.98, 0.03)), 0.12),
        (Vector((1.88, 0.98, 0.03)), 0.11),
        (Vector((-0.24, -0.99, 0.04)), 0.10),
        (Vector((0.24, 0.99, 0.04)), 0.10),
    ]
    for ti, (tp, th) in enumerate(bridge_tufts):
        objs.append(add_solid_grass_tuft(
            f"BR_Tuft_{ti}",
            tp,
            mat_moss_l if ti % 2 == 0 else mat_moss,
            blades=6,
            height=th,
            spread=0.065,
            blade_w=0.015,
            seed=750 + ti,
        ))

    export_and_verify_terrain("terrain_stone_bridge", objs, mobile_target_tris=9500)


# ===========================================================================
# 3. TERRAIN_RUINED_SHRINE — Elevated Mossy Ruined Wayside Shrine / Abbey Arch
#    (~3.0 x 2.2 footprint, elevated deck Z=0.72, arch peak ~2.60)
# ===========================================================================

def build_terrain_ruined_shrine():
    clear_scene()
    objs = []

    mat_stone = make_pbr_mat("RS_Stone", "#827e74", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("RS_StoneLight", "#989386", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("RS_StoneDark", "#636159", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_mortar = make_pbr_mat("RS_Mortar", "#525049", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_floor_a = make_pbr_mat("RS_FloorA", "#7d796f", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_floor_b = make_pbr_mat("RS_FloorB", "#8f8a7d", metallic=0.01, roughness=0.83, mobile_mat_type=0)
    mat_moss = make_pbr_mat("RS_Moss", "#43592c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("RS_MossLight", "#5a7035", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_wax = make_pbr_mat("RS_CandleWax", "#e8dec4", metallic=0.0, roughness=0.68, mobile_mat_type=0)

    # Rich warm-amber vigil candle flames (tuned so AgX preserves deep warm golden-amber glow!)
    mat_flame = make_pbr_mat(
        "RS_CandleFlame",
        "#ff9918",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#ff8c14",
        emission_strength=3.1,
        mobile_mat_type=3,
    )
    mat_flame_core = make_pbr_mat(
        "RS_FlameCore",
        "#ffdd66",
        metallic=0.0,
        roughness=0.15,
        emission_hex="#ffdd55",
        emission_strength=3.7,
        mobile_mat_type=3,
    )

    DECK_Z = 0.72
    DAIS_X0, DAIS_X1 = -1.34, 1.34
    DAIS_Y0, DAIS_Y1 = -0.54, 1.06

    # 1. Full-span Solid Dais Masonry Plinth + Sub-Floor Mortar Bed (ZERO gaps/holes between flagstones!)
    objs.append(add_weathered_block(
        "RS_DaisCore",
        Vector((0.0, 0.5 * (DAIS_Y0 + DAIS_Y1), (DECK_Z - 0.028) * 0.5)),
        ((DAIS_X1 - DAIS_X0) - 0.08, (DAIS_Y1 - DAIS_Y0) - 0.08, DECK_Z - 0.028),
        mat_mortar,
        bevel=0.008,
        wear=0.0,
        flat_bottom=True,
        flat_top=True,
    ))

    # 2. Coursed Ashlar Limestone Dais Walls (4 staggered courses from Z=0 to Z=0.66)
    n_courses = 4
    ch = 0.66 / n_courses

    def build_wall_courses(name_prefix, p_start, p_end, normal_dir, thickness, skip_x_range=None):
        vec = p_end - p_start
        length = vec.length
        tang = vec.normalized()
        yaw = math.degrees(math.atan2(tang.y, tang.x))
        for ci in range(n_courses):
            z_mid = (ci + 0.5) * ch
            n_blk = max(3, int(round(length / 0.38)))
            for bi in range(n_blk + (1 if ci % 2 == 1 else 0)):
                u0 = max(0.0, (bi - (0.5 if ci % 2 == 1 else 0.0)) / n_blk)
                u1 = min(1.0, (bi + (0.5 if ci % 2 == 1 else 1.0)) / n_blk)
                if u1 - u0 < 0.04:
                    continue
                um = 0.5 * (u0 + u1)
                pos = p_start.lerp(p_end, um) + normal_dir * (-thickness * 0.5)
                if skip_x_range is not None and skip_x_range[0] < pos.x < skip_x_range[1]:
                    continue
                blen = (u1 - u0) * length - 0.012
                bmat = mat_stone if (ci + bi) % 3 == 0 else (mat_stone_l if (ci + bi) % 3 == 1 else mat_stone_d)
                objs.append(add_weathered_block(
                    f"{name_prefix}_c{ci}_b{bi}",
                    Vector((pos.x, pos.y, z_mid)),
                    (blen, thickness, ch - 0.010),
                    bmat,
                    rot_mat3=rot_deg(0.0, 0.0, yaw),
                    bevel=0.011,
                    wear=0.004,
                    flat_bottom=(ci == 0),
                    seed=100 + ci * 31 + bi * 7,
                ))

    build_wall_courses("RS_WallFront", Vector((DAIS_X0, DAIS_Y0, 0)), Vector((DAIS_X1, DAIS_Y0, 0)), Vector((0, -1, 0)), 0.16, skip_x_range=(-0.56, 0.56))
    build_wall_courses("RS_WallBack", Vector((DAIS_X1, DAIS_Y1, 0)), Vector((DAIS_X0, DAIS_Y1, 0)), Vector((0, 1, 0)), 0.16)
    build_wall_courses("RS_WallLeft", Vector((DAIS_X0, DAIS_Y1, 0)), Vector((DAIS_X0, DAIS_Y0, 0)), Vector((-1, 0, 0)), 0.16)
    build_wall_courses("RS_WallRight", Vector((DAIS_X1, DAIS_Y0, 0)), Vector((DAIS_X1, DAIS_Y1, 0)), Vector((1, 0, 0)), 0.16)

    # 3. Overhanging Beveled Cornice Coping Ledge & Flat Playable Flagstone Platform (exact top Z=0.72!)
    coping_h = 0.062
    coping_z = DECK_Z - coping_h * 0.5

    for side, x0, x1 in [("FL", DAIS_X0 - 0.045, -0.58), ("FR", 0.58, DAIS_X1 + 0.045)]:
        for k in range(3):
            xa = x0 + (x1 - x0) * (k / 3.0)
            xb = x0 + (x1 - x0) * ((k + 1) / 3.0)
            objs.append(add_weathered_block(
                f"RS_Coping_{side}_{k}",
                Vector((0.5 * (xa + xb), DAIS_Y0 + 0.08, coping_z)),
                ((xb - xa) - 0.012, 0.25, coping_h),
                mat_stone_l if k % 2 == 0 else mat_stone,
                bevel=0.012,
                wear=0.003,
                flat_top=True,
                seed=200 + k,
            ))
    for k in range(7):
        xa = (DAIS_X0 - 0.045) + (DAIS_X1 - DAIS_X0 + 0.09) * (k / 7.0)
        xb = (DAIS_X0 - 0.045) + (DAIS_X1 - DAIS_X0 + 0.09) * ((k + 1) / 7.0)
        objs.append(add_weathered_block(
            f"RS_Coping_B_{k}",
            Vector((0.5 * (xa + xb), DAIS_Y1 - 0.08, coping_z)),
            ((xb - xa) - 0.012, 0.25, coping_h),
            mat_stone_l if k % 2 == 0 else mat_stone,
            bevel=0.012,
            wear=0.003,
            flat_top=True,
            seed=220 + k,
        ))
    for side, sx in [("L", DAIS_X0 + 0.08), ("R", DAIS_X1 - 0.08)]:
        for k in range(4):
            ya = (DAIS_Y0 + 0.20) + ((DAIS_Y1 - 0.20) - (DAIS_Y0 + 0.20)) * (k / 4.0)
            yb = (DAIS_Y0 + 0.20) + ((DAIS_Y1 - 0.20) - (DAIS_Y0 + 0.20)) * ((k + 1) / 4.0)
            objs.append(add_weathered_block(
                f"RS_Coping_{side}_{k}",
                Vector((sx, 0.5 * (ya + yb), coping_z)),
                (0.25, (yb - ya) - 0.012, coping_h),
                mat_stone if k % 2 == 0 else mat_stone_l,
                bevel=0.012,
                wear=0.003,
                flat_top=True,
                seed=240 + k,
            ))

    fl_bms = [bmesh.new(), bmesh.new()]
    nx_f, ny_f = 6, 4
    fx0, fx1 = DAIS_X0 + 0.20, DAIS_X1 - 0.20
    fy0, fy1 = DAIS_Y0 + 0.03, DAIS_Y1 - 0.20
    fw = (fx1 - fx0) / nx_f
    fd = (fy1 - fy0) / ny_f
    for iy in range(ny_f):
        for ix in range(nx_f):
            cx = fx0 + (ix + 0.5) * fw
            cy = fy0 + (iy + 0.5) * fd
            if cy < DAIS_Y0 + 0.20 and abs(cx) > 0.57:
                continue
            bm_f = fl_bms[(ix + iy) % 2]
            ret = bmesh.ops.create_cube(bm_f, size=1.0)
            vs = ret["verts"]
            bmesh.ops.scale(bm_f, vec=(fw - 0.016, fd - 0.016, 0.056), verts=vs)
            for v in vs:
                if v.co.z > 0.0:
                    v.co.x *= 0.96
                    v.co.y *= 0.96
            bmesh.ops.transform(bm_f, matrix=Matrix.Translation(Vector((cx, cy, DECK_Z - 0.028))), verts=vs)

    objs.append(make_bmesh_obj("RS_FloorFlags_A", fl_bms[0], mat_floor_a, smooth=False))
    objs.append(make_bmesh_obj("RS_FloorFlags_B", fl_bms[1], mat_floor_b, smooth=False))

    # 4. 4 Crisp Walkable Stone Stairs (Z = 0.18, 0.36, 0.54, 0.72) + Stepped Cheek Walls
    stair_w = 1.12
    n_steps = 4
    step_rise = DECK_Z / n_steps
    step_run = 0.165
    stair_y_front = DAIS_Y0 - step_run * 3.4

    for si in range(n_steps):
        top_z = (si + 1) * step_rise
        y_f = stair_y_front + si * step_run
        y_b = DAIS_Y0 + 0.04
        objs.append(add_weathered_block(
            f"RS_StairBase_{si}",
            Vector((0.0, 0.5 * (y_f + y_b), (top_z - 0.05) * 0.5)),
            (stair_w - 0.02, (y_b - y_f) - 0.01, max(0.06, top_z - 0.05)),
            mat_stone_d,
            bevel=0.007,
            wear=0.002,
            flat_bottom=True,
            seed=300 + si,
        ))
        n_treads = 3
        tw = stair_w / n_treads
        for ti in range(n_treads):
            tx = -stair_w * 0.5 + (ti + 0.5) * tw
            objs.append(add_weathered_block(
                f"RS_StairTread_{si}_{ti}",
                Vector((tx, y_f + step_run * 0.54, top_z - 0.028)),
                (tw - 0.014, step_run + 0.036, 0.056),
                mat_stone_l if (si + ti) % 2 == 0 else mat_stone,
                bevel=0.010,
                wear=0.003,
                flat_top=True,
                seed=310 + si * 7 + ti,
            ))

    for side, sx in [("L", -0.63), ("R", 0.63)]:
        for ci in range(3):
            cy = stair_y_front + (ci + 0.5) * (step_run * 1.16)
            ch_w = (ci + 1) * 0.22 + 0.04
            objs.append(add_weathered_block(
                f"RS_Cheek_{side}_{ci}",
                Vector((sx, cy, ch_w * 0.5)),
                (0.16, step_run * 1.12, ch_w),
                mat_stone if ci % 2 == 0 else mat_stone_d,
                bevel=0.011,
                wear=0.004,
                flat_bottom=True,
                seed=350 + ci,
            ))
            objs.append(add_weathered_block(
                f"RS_CheekCap_{side}_{ci}",
                Vector((sx, cy, ch_w + 0.024)),
                (0.195, step_run * 1.15, 0.048),
                mat_stone_l,
                bevel=0.009,
                wear=0.002,
                seed=360 + ci,
            ))

    # 5. Broken Gothic Limestone Archway (Y = +0.86, arch peak ~2.60!)
    ARCH_Y = 0.86
    PIER_X = 0.56
    PIER_W = 0.30
    PIER_D = 0.28
    CAP_Z = 1.92

    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        px = sgn * PIER_X
        objs.append(add_weathered_block(
            f"RS_ArchPlinth_{side}",
            Vector((px, ARCH_Y, DECK_Z + 0.065)),
            (PIER_W + 0.08, PIER_D + 0.08, 0.13),
            mat_stone_l,
            bevel=0.013,
            wear=0.003,
            flat_bottom=True,
            seed=400 + (0 if sgn < 0 else 1),
        ))
        n_pc = 5
        shaft_z0 = DECK_Z + 0.13
        shaft_h = (CAP_Z - 0.10) - shaft_z0
        p_ch = shaft_h / n_pc
        for k in range(n_pc):
            objs.append(add_weathered_block(
                f"RS_ArchPier_{side}_{k}",
                Vector((px, ARCH_Y, shaft_z0 + (k + 0.5) * p_ch)),
                (PIER_W - (0.014 if k % 2 else 0.0), PIER_D - (0.014 if k % 2 else 0.0), p_ch - 0.008),
                mat_stone if k % 2 == 0 else mat_stone_l,
                bevel=0.011,
                wear=0.004,
                seed=410 + k * 5 + (0 if sgn < 0 else 30),
            ))
        objs.append(add_faceted_cylinder(
            f"RS_ArchJambShaft_{side}",
            Vector((px - sgn * (PIER_W * 0.48), ARCH_Y, shaft_z0 + shaft_h * 0.5)),
            0.052,
            0.048,
            shaft_h,
            None,
            mat_stone_l,
            segs=12,
            bevel=0.005,
            smooth=True,
        ))
        objs.append(add_weathered_block(
            f"RS_ArchCapLow_{side}",
            Vector((px, ARCH_Y, CAP_Z - 0.065)),
            (PIER_W + 0.07, PIER_D + 0.07, 0.075),
            mat_stone_l,
            bevel=0.013,
            wear=0.003,
            seed=450 + (0 if sgn < 0 else 1),
        ))
        objs.append(add_weathered_block(
            f"RS_ArchCapTop_{side}",
            Vector((px, ARCH_Y, CAP_Z)),
            (PIER_W + 0.13, PIER_D + 0.12, 0.075),
            mat_stone_l,
            bevel=0.014,
            wear=0.003,
            seed=452 + (0 if sgn < 0 else 1),
        ))

    # Pointed Gothic Arch Voussoirs (solidly interlocked at every joint; ruined gap at vi==6!)
    arch_spring_z = CAP_Z + 0.02

    def gothic_arch_pt(u, r_off):
        if u <= 0.0:
            t = 1.0 + u
            ang = math.radians(180.0 - t * 68.0)
            cx = 0.16
            rad = (PIER_X - 0.12 + cx) + r_off
            return Vector((cx + math.cos(ang) * rad, ARCH_Y, arch_spring_z + math.sin(ang) * rad * 0.88))
        else:
            t = 1.0 - u
            ang = math.radians(t * 68.0)
            cx = -0.16
            rad = (PIER_X - 0.12 - cx) + r_off
            return Vector((cx + math.cos(ang) * rad, ARCH_Y, arch_spring_z + math.sin(ang) * rad * 0.88))

    n_gv = 9
    for vi in range(n_gv):
        if vi == 6:
            continue  # Authentic ruined Gothic arch breach on upper-right haunch!
        # Slight overlap (+0.004) at joints so every voussoir seats solidly with zero micro-gaps!
        u0 = max(-1.0, -1.0 + 2.0 * (vi / n_gv) - 0.004)
        u1 = min(1.0, -1.0 + 2.0 * ((vi + 1) / n_gv) + 0.004)
        is_key = (vi == 4)
        extra_out = 0.055 if is_key else (0.025 if vi in (3, 5) else 0.0)
        p_in0 = gothic_arch_pt(u0, 0.0)
        p_in1 = gothic_arch_pt(u1, 0.0)
        p_out0 = gothic_arch_pt(u0, 0.21 + extra_out)
        p_out1 = gothic_arch_pt(u1, 0.21 + extra_out)

        bm_g = bmesh.new()
        hd = (PIER_D * 0.5) + (0.022 if is_key else 0.008)
        vf = [bm_g.verts.new(Vector((p.x, ARCH_Y - hd, p.z))) for p in (p_in0, p_in1, p_out1, p_out0)]
        vb = [bm_g.verts.new(Vector((p.x, ARCH_Y + hd, p.z))) for p in (p_in0, p_in1, p_out1, p_out0)]
        bm_g.faces.new(vf)
        bm_g.faces.new(list(reversed(vb)))
        for k in range(4):
            nk = (k + 1) % 4
            bm_g.faces.new((vf[k], vf[nk], vb[nk], vb[k]))
        bmesh.ops.bevel(bm_g, geom=list(bm_g.edges), offset=0.010, segments=1, affect="EDGES", clamp_overlap=True)
        objs.append(make_bmesh_obj(
            f"RS_GothicVoussoir_{vi}",
            bm_g,
            mat_stone_l if is_key or vi % 2 == 0 else mat_stone,
            smooth=False,
        ))

    # Jagged Ruined Masonry Crown solidly seated onto left spandrel & keystone!
    crown_blocks = [
        (Vector((-0.56, ARCH_Y, 2.09)), (0.28, 0.24, 0.16), rot_deg(0, -2, 0), mat_stone),
        (Vector((-0.50, ARCH_Y, 2.24)), (0.23, 0.22, 0.14), rot_deg(1, 4, 2), mat_stone_d),
        (Vector((-0.24, ARCH_Y, 2.46)), (0.25, 0.23, 0.15), rot_deg(-1, -3, 0), mat_stone_l),
        (Vector((0.00, ARCH_Y, 2.55)), (0.24, 0.24, 0.14), rot_deg(0, 2, -1), mat_stone_l),
        (Vector((0.56, ARCH_Y, 2.09)), (0.27, 0.23, 0.15), rot_deg(1, 4, 2), mat_stone),
    ]
    for ci, (cp, cs, cr, cmat) in enumerate(crown_blocks):
        objs.append(add_weathered_block(f"RS_ArchCrown_{ci}", cp, cs, cmat, rot_mat3=cr, bevel=0.011, wear=0.006, seed=480 + ci))

    # Ruined Stepped Wing Walls flanking the Gothic archway
    wing_specs = [
        (Vector((-0.88, ARCH_Y, DECK_Z + 0.16)), (0.34, 0.24, 0.32), mat_stone),
        (Vector((-0.86, ARCH_Y, DECK_Z + 0.46)), (0.30, 0.23, 0.28), mat_stone_l),
        (Vector((-0.82, ARCH_Y, DECK_Z + 0.72)), (0.24, 0.22, 0.24), mat_stone_d),
        (Vector((-1.16, ARCH_Y, DECK_Z + 0.14)), (0.26, 0.23, 0.28), mat_stone_d),
        (Vector((-1.14, ARCH_Y, DECK_Z + 0.38)), (0.22, 0.21, 0.20), mat_stone),
        (Vector((0.88, ARCH_Y, DECK_Z + 0.16)), (0.34, 0.24, 0.32), mat_stone_l),
        (Vector((0.89, ARCH_Y, DECK_Z + 0.47)), (0.31, 0.23, 0.30), mat_stone),
        (Vector((0.85, ARCH_Y, DECK_Z + 0.78)), (0.27, 0.22, 0.30), mat_stone_l),
        (Vector((0.80, ARCH_Y, DECK_Z + 1.04)), (0.22, 0.21, 0.22), mat_stone_d),
        (Vector((1.16, ARCH_Y, DECK_Z + 0.15)), (0.26, 0.23, 0.30), mat_stone),
        (Vector((1.15, ARCH_Y, DECK_Z + 0.43)), (0.24, 0.22, 0.26), mat_stone_d),
        (Vector((1.12, ARCH_Y, DECK_Z + 0.65)), (0.19, 0.20, 0.18), mat_stone_l),
    ]
    for wi, (wp, ws, wmat) in enumerate(wing_specs):
        objs.append(add_weathered_block(
            f"RS_WingWall_{wi}",
            wp,
            ws,
            wmat,
            bevel=0.011,
            wear=0.005,
            flat_bottom=(wp.z - ws[2] * 0.5 < DECK_Z + 0.05),
            seed=520 + wi,
        ))

    # 6. Two Shorter Broken Fluted Stone Columns for Tactical Cover (+ rear stub)
    objs.extend(add_broken_fluted_column(
        "RS_ColFrontL",
        Vector((-1.06, -0.26, DECK_Z)),
        radius=0.125,
        height=0.84,
        mat_col=mat_stone_l,
        mat_trim=mat_stone,
        flutes=12,
        break_tilt=(22, -16),
        seed=601,
    ))
    objs.extend(add_broken_fluted_column(
        "RS_ColFrontR",
        Vector((1.06, -0.26, DECK_Z)),
        radius=0.125,
        height=0.72,
        mat_col=mat_stone,
        mat_trim=mat_stone_l,
        flutes=12,
        break_tilt=(-18, 24),
        seed=602,
    ))
    objs.extend(add_broken_fluted_column(
        "RS_ColMidR",
        Vector((1.08, 0.34, DECK_Z)),
        radius=0.112,
        height=0.46,
        mat_col=mat_stone_d,
        mat_trim=mat_stone,
        flutes=12,
        break_tilt=(15, 20),
        seed=603,
    ))

    # 7. Weathered Stone Altar Slab + Flickering Warm-Amber Vigil Candles
    ALTAR_X, ALTAR_Y = 0.0, 0.50
    ALTAR_BASE_Z = DECK_Z
    objs.append(add_weathered_block(
        "RS_AltarPlinth",
        Vector((ALTAR_X, ALTAR_Y, ALTAR_BASE_Z + 0.045)),
        (0.76, 0.44, 0.09),
        mat_stone_d,
        bevel=0.011,
        wear=0.003,
        flat_bottom=True,
        seed=650,
    ))
    objs.append(add_weathered_block(
        "RS_AltarBody",
        Vector((ALTAR_X, ALTAR_Y, ALTAR_BASE_Z + 0.22)),
        (0.62, 0.32, 0.26),
        mat_stone,
        bevel=0.011,
        wear=0.004,
        seed=651,
    ))
    objs.append(add_weathered_block(
        "RS_AltarPanel",
        Vector((ALTAR_X, ALTAR_Y - 0.165, ALTAR_BASE_Z + 0.22)),
        (0.42, 0.028, 0.15),
        mat_stone_l,
        bevel=0.006,
        wear=0.002,
        seed=652,
    ))
    ALTAR_TOP_Z = ALTAR_BASE_Z + 0.42
    objs.append(add_weathered_block(
        "RS_AltarSlab",
        Vector((ALTAR_X, ALTAR_Y, ALTAR_TOP_Z - 0.036)),
        (0.84, 0.48, 0.072),
        mat_stone_l,
        bevel=0.013,
        wear=0.004,
        flat_top=True,
        seed=653,
    ))

    def add_vigil_candle(name, pos, rad, height):
        objs.append(add_faceted_cylinder(
            f"{name}_Puddle",
            Vector((pos.x, pos.y, pos.z + 0.006)),
            rad * 1.60,
            rad * 1.28,
            0.012,
            None,
            mat_wax,
            segs=10,
            bevel=0.003,
            smooth=True,
        ))
        objs.append(add_faceted_cylinder(
            f"{name}_Wax",
            Vector((pos.x, pos.y, pos.z + height * 0.5)),
            rad * 1.06,
            rad * 0.92,
            height,
            None,
            mat_wax,
            segs=10,
            bevel=0.004,
            smooth=True,
        ))
        # Vivid warm-amber teardrop flame
        fz = pos.z + height + rad * 1.35
        objs.append(add_sphere_part(
            f"{name}_Flame",
            Vector((pos.x, pos.y, fz)),
            rad * 1.15,
            mat_flame,
            segs=8,
            rings=6,
            scale_vec=(0.76, 0.76, 2.05),
        ))
        objs.append(add_sphere_part(
            f"{name}_FlameCore",
            Vector((pos.x, pos.y, fz - rad * 0.18)),
            rad * 0.58,
            mat_flame_core,
            segs=6,
            rings=5,
            scale_vec=(0.68, 0.68, 1.55),
        ))

    candle_specs = [
        (Vector((-0.24, ALTAR_Y - 0.06, ALTAR_TOP_Z)), 0.025, 0.15),
        (Vector((-0.17, ALTAR_Y + 0.03, ALTAR_TOP_Z)), 0.021, 0.10),
        (Vector((-0.30, ALTAR_Y + 0.02, ALTAR_TOP_Z)), 0.019, 0.08),
        (Vector((0.22, ALTAR_Y - 0.04, ALTAR_TOP_Z)), 0.026, 0.16),
        (Vector((0.29, ALTAR_Y + 0.04, ALTAR_TOP_Z)), 0.021, 0.11),
        (Vector((0.15, ALTAR_Y + 0.05, ALTAR_TOP_Z)), 0.018, 0.075),
        (Vector((-0.88, -0.14, DECK_Z)), 0.022, 0.11),
        (Vector((-0.82, -0.19, DECK_Z)), 0.019, 0.075),
    ]
    for ci, (cpos, crad, ch_c) in enumerate(candle_specs):
        add_vigil_candle(f"RS_Candle_{ci}", cpos, crad, ch_c)

    # 8. Fallen Carved Stone Rubble Blocks & Broken Column Drum nestled naturally near corners
    objs.append(add_faceted_cylinder(
        "RS_FallenDrum",
        Vector((1.16, -0.78, 0.105)),
        0.112,
        0.108,
        0.32,
        rot_deg(85, 6, 58),
        mat_stone_l,
        segs=12,
        bevel=0.010,
        smooth=False,
    ))
    rubble_blocks = [
        (Vector((-1.15, -0.76, 0.09)), (0.26, 0.20, 0.18), rot_deg(6, -8, 28), mat_stone),
        (Vector((-0.90, -0.82, 0.065)), (0.18, 0.15, 0.13), rot_deg(-5, 11, -18), mat_stone_d),
        (Vector((0.90, -0.82, 0.075)), (0.21, 0.16, 0.15), rot_deg(8, 7, 42), mat_stone_d),
        # Rubble tucked neatly on platform edges
        (Vector((-1.02, 0.56, DECK_Z + 0.072)), (0.22, 0.18, 0.145), rot_deg(3, -5, 22), mat_stone_l),
        (Vector((-0.84, 0.64, DECK_Z + 0.055)), (0.16, 0.14, 0.11), rot_deg(-5, 7, -35), mat_stone_d),
        (Vector((0.88, 0.62, DECK_Z + 0.065)), (0.19, 0.15, 0.13), rot_deg(4, 6, 15), mat_stone),
    ]
    for ri, (rp, rs, rr, rmat) in enumerate(rubble_blocks):
        objs.append(add_weathered_block(
            f"RS_Rubble_{ri}",
            rp,
            rs,
            rmat,
            rot_mat3=rr,
            bevel=0.011,
            wear=0.007,
            flat_bottom=(rp.z < 0.2),
            seed=710 + ri,
        ))

    # 9. Flatter, Organically Draped Moss Overgrowth & Alpine Tufts
    shrine_moss = [
        (Vector((-0.24, ARCH_Y, 2.53)), (0.18, 0.14, 0.050), rot_deg(5, -8, 0), mat_moss_l),
        (Vector((-0.52, ARCH_Y - 0.03, 2.31)), (0.15, 0.12, 0.048), rot_deg(10, -12, 15), mat_moss),
        (Vector((0.56, ARCH_Y, 2.16)), (0.15, 0.12, 0.048), rot_deg(6, 10, -10), mat_moss_l),
        (Vector((-0.84, ARCH_Y - 0.02, DECK_Z + 0.84)), (0.17, 0.12, 0.046), rot_deg(8, -6, 0), mat_moss),
        (Vector((1.12, ARCH_Y - 0.02, DECK_Z + 0.74)), (0.16, 0.12, 0.045), rot_deg(6, 8, 0), mat_moss_l),
        (Vector((-1.26, -0.46, DECK_Z + 0.005)), (0.17, 0.13, 0.036), rot_deg(3, -4, 25), mat_moss_l),
        (Vector((1.24, -0.45, DECK_Z + 0.005)), (0.17, 0.13, 0.036), rot_deg(4, 5, -20), mat_moss),
        (Vector((-1.25, 0.42, DECK_Z + 0.005)), (0.18, 0.15, 0.036), rot_deg(-2, -4, 10), mat_moss),
        (Vector((1.24, 0.88, DECK_Z + 0.005)), (0.16, 0.14, 0.036), rot_deg(-3, 5, -15), mat_moss_l),
        (Vector((-0.78, -0.96, 0.04)), (0.20, 0.15, 0.042), rot_deg(4, -5, 15), mat_moss),
        (Vector((0.79, -0.94, 0.04)), (0.19, 0.14, 0.042), rot_deg(4, 5, -20), mat_moss_l),
        (Vector((-1.36, -0.10, 0.05)), (0.15, 0.18, 0.048), rot_deg(0, -12, 0), mat_moss),
        (Vector((1.36, 0.24, 0.05)), (0.15, 0.18, 0.048), rot_deg(0, 12, 0), mat_moss_l),
    ]
    for mi, (mc, mr, mrot, mmat) in enumerate(shrine_moss):
        objs.append(add_moss_cushion(f"RS_Moss_{mi}", mc, mr, mmat, rot_mat3=mrot, seed=800 + mi))

    shrine_tufts = [
        (Vector((-1.32, -0.66, 0.02)), 0.14),
        (Vector((-0.78, -1.04, 0.02)), 0.13),
        (Vector((0.78, -1.02, 0.02)), 0.13),
        (Vector((1.36, -0.64, 0.02)), 0.15),
        (Vector((-1.40, 0.56, 0.02)), 0.14),
        (Vector((1.40, 0.68, 0.02)), 0.14),
        (Vector((-0.96, 1.09, 0.02)), 0.13),
        (Vector((0.88, 1.09, 0.02)), 0.14),
    ]
    for ti, (tp, th) in enumerate(shrine_tufts):
        objs.append(add_solid_grass_tuft(
            f"RS_Tuft_{ti}",
            tp,
            mat_moss_l if ti % 2 == 0 else mat_moss,
            blades=6,
            height=th,
            spread=0.075,
            blade_w=0.016,
            seed=860 + ti,
        ))

    export_and_verify_terrain("terrain_ruined_shrine", objs, mobile_target_tris=9500)


# ===========================================================================
# Main Entrypoint
# ===========================================================================

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if extra:
            only = set(extra)

    builders = [
        ("terrain_hearth_stone", build_terrain_hearth_stone),
        ("terrain_stone_bridge", build_terrain_stone_bridge),
        ("terrain_ruined_shrine", build_terrain_ruined_shrine),
    ]
    for tid, fn in builders:
        if only is not None and tid not in only:
            continue
        print(f"\n=== BUILDING LANDMARK: {tid} ===")
        fn()
    print("\n=== ALL LANDMARKS COMPLETE ===")
