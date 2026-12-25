"""
MONTAILLOU TABLETOP RPG — Dungeon, Abbey & Crypt 3D Terrain Props (Blender 5.2.1)

Sculpts, grounds (Z=0), applies hand-painted tabletop wash/AO, exports dual
(.glb + WebGL2 .json), and renders 4-angle QA sheets for FOUR dungeon & crypt pieces:
  1. terrain_loot_chest        — Diablo-Style Iron-Bound Treasure Chest (~1.5x1.2, H~1.15)
  2. terrain_abbey_graves      — Gothic Gravestones & Stone Sarcophagus (~2.6x2.0, H~1.55)
  3. terrain_mine_cart_crystals — Roman Ore Minecart & Silver-Vein Crystals (~2.6x1.8, H~1.65)
  4. terrain_crypt_altar       — Black Hearth Ritual Altar & Candelabras (~2.6x2.0, H~2.15)

Scale: 1.0 Blender unit = 1 tactical tile (hero miniature height ~1.65-1.85 units).
Orientation: Front faces -Y, Up is +Z.
Supports CLI filtering via: -- <asset_id> [<asset_id2> ...]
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
# Shared Sculpting, Masonry, Foliage, Candle & Crystal Helpers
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
    wear=0.005,
    flat_top=False,
    flat_bottom=False,
    seed=1,
    subdiv=0,
):
    """Create a chiseled, subtly weathered medieval stone or timber block with beveled edges."""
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


def add_sculpted_rock(name, center, radii, mat, rot_mat3=None, seed=1, subdivs=2, flat_bottom_z=None, chiseled=0.20):
    """Sculpt an angular faceted cavern rock / ore boulder with natural cleavage planes."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = radii
    rng = random.Random(seed * 97 + 13)
    planes = []
    for _ in range(5):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.5, 1.0))).normalized()
        d = rng.uniform(0.66, 0.88)
        planes.append((n, d))

    for v in bm.verts:
        p = v.co.copy()
        nval = _hash_noise(p.x * 1.9, p.y * 1.9, p.z * 1.9, seed)
        strata = math.sin(p.z * 6.5 + p.x * 2.2 + seed) * 0.04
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
        bump = 1.0 + 0.16 * _hash_noise(p.x * 2.2, p.y * 2.2, p.z * 2.2, seed)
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


def add_solid_grass_tuft(name, origin, mat, blades=6, height=0.13, spread=0.08, blade_w=0.016, seed=1):
    """3-sided solid tapered grass tuft (visible from every angle under backface culling)."""
    rng = random.Random(seed)
    bm = bmesh.new()
    o = Vector(origin)
    for bi in range(blades):
        ang = (2.0 * math.pi * bi / blades) + rng.uniform(-0.32, 0.32)
        bh = height * rng.uniform(0.65, 1.18)
        bw = blade_w * rng.uniform(0.8, 1.2)
        lean = spread * rng.uniform(0.55, 1.15)
        b_off = Vector((math.cos(ang), math.sin(ang), 0.0)) * rng.uniform(0.0, spread * 0.32)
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


def add_vigil_candle(objs, name, base_pos, rad, height, mat_wax, mat_wick, mat_flame, mat_flame_core, with_pool=True):
    """Sculpt a drippy medieval wax vigil candle with dark wick and layered glowing teardrop flame."""
    p = Vector(base_pos)
    if with_pool:
        objs.append(add_faceted_cylinder(
            f"{name}_WaxPool",
            Vector((p.x, p.y, p.z + 0.007)),
            rad * 1.55,
            rad * 1.38,
            0.014,
            None,
            mat_wax,
            segs=10,
            bevel=0.004,
            smooth=True,
        ))
    objs.append(add_faceted_cylinder(
        f"{name}_Wax",
        Vector((p.x, p.y, p.z + height * 0.5)),
        rad * 1.04,
        rad * 0.90,
        height,
        None,
        mat_wax,
        segs=10,
        bevel=0.004,
        smooth=True,
    ))
    # Sculpted melted wax drip beads along upper rim
    for di in range(3):
        da = di * 2.1 + 0.4
        dr_h = height * (0.28 + 0.14 * (di % 2))
        objs.append(add_sphere_part(
            f"{name}_Drip_{di}",
            Vector((p.x + math.cos(da) * rad * 0.96, p.y + math.sin(da) * rad * 0.96, p.z + height - dr_h * 0.5)),
            rad * 0.28,
            mat_wax,
            segs=6,
            rings=5,
            scale_vec=(0.8, 0.8, (dr_h / max(0.01, rad * 0.56))),
        ))
    # Dark wick
    objs.append(add_faceted_cylinder(
        f"{name}_Wick",
        Vector((p.x, p.y, p.z + height + 0.012)),
        rad * 0.15,
        rad * 0.10,
        0.024,
        None,
        mat_wick,
        segs=6,
        bevel=0.001,
        smooth=False,
    ))
    # Layered glowing teardrop flame
    fz = p.z + height + 0.018 + rad * 1.65
    objs.append(add_sphere_part(
        f"{name}_FlameOuter",
        Vector((p.x, p.y, fz)),
        rad * 1.18,
        mat_flame,
        segs=8,
        rings=6,
        scale_vec=(0.76, 0.76, 2.05),
    ))
    objs.append(add_sphere_part(
        f"{name}_FlameCore",
        Vector((p.x, p.y, fz - rad * 0.35)),
        rad * 0.62,
        mat_flame_core,
        segs=6,
        rings=5,
        scale_vec=(0.68, 0.68, 1.50),
    ))


def add_hex_crystal(name, base_pos, direction, length, radius, mat, sides=6, tip_ratio=0.28, seed=1):
    """Build a crisp faceted hexagonal mineral crystal prism with asymmetric pyramidal termination."""
    d = Vector(direction).normalized()
    ref = Vector((0, 0, 1)) if abs(d.z) < 0.92 else Vector((1, 0, 0))
    ax = ref.cross(d).normalized()
    ay = d.cross(ax).normalized()
    rng = random.Random(seed * 41 + 7)

    bm = bmesh.new()
    base_ring = []
    shoulder_ring = []
    body_len = length * (1.0 - tip_ratio)
    r_bot = radius * 0.92
    r_top = radius * 1.06
    twist = rng.uniform(0.0, math.pi / sides)

    # Slight asymmetric crystal faces for realistic natural quartz look
    ang_scales = [rng.uniform(0.84, 1.16) for _ in range(sides)]

    for k in range(sides):
        ang = twist + 2.0 * math.pi * k / sides
        ca, sa = math.cos(ang), math.sin(ang)
        sc = ang_scales[k]
        p_bot = Vector(base_pos) + (ax * ca + ay * sa) * (r_bot * sc)
        sh_jit = rng.uniform(-0.04, 0.04) * length
        p_sh = Vector(base_pos) + d * (body_len + sh_jit) + (ax * ca + ay * sa) * (r_top * sc)
        base_ring.append(bm.verts.new(p_bot))
        shoulder_ring.append(bm.verts.new(p_sh))

    tip_off = (ax * rng.uniform(-0.08, 0.08) + ay * rng.uniform(-0.08, 0.08)) * radius
    v_tip = bm.verts.new(Vector(base_pos) + d * length + tip_off)

    for k in range(sides):
        nk = (k + 1) % sides
        bm.faces.new((base_ring[k], base_ring[nk], shoulder_ring[nk], shoulder_ring[k]))
        bm.faces.new((shoulder_ring[k], shoulder_ring[nk], v_tip))
    bm.faces.new(list(reversed(base_ring)))

    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_torus_ring(name, center, major_r, minor_r, mat, rot_mat3=None, major_segs=16, minor_segs=8):
    """Build a crisp forged-iron or brass ring / shackle torus."""
    bm = bmesh.new()
    rings = []
    for i in range(major_segs):
        a = 2.0 * math.pi * i / major_segs
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for j in range(minor_segs):
            b = 2.0 * math.pi * j / minor_segs
            cb, sb = math.cos(b), math.sin(b)
            r = major_r + minor_r * cb
            ring.append(bm.verts.new(Vector((ca * r, sa * r, sb * minor_r))))
        rings.append(ring)

    for i in range(major_segs):
        ni = (i + 1) % major_segs
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


# ===========================================================================
# 1. TERRAIN_LOOT_CHEST — Diablo-Style Iron-Bound Treasure Chest (~1.5x1.2, H~1.15)
# ===========================================================================

def build_terrain_loot_chest():
    clear_scene()
    objs = []

    # Dungeon limestone / slate flagstone palette (matching Montaillou dungeon look)
    mat_mortar = make_pbr_mat("LC_Mortar", "#383a40", metallic=0.0, roughness=0.90, mobile_mat_type=0)
    mat_flag_a = make_pbr_mat("LC_FlagA", "#63666c", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_flag_b = make_pbr_mat("LC_FlagB", "#73767b", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_flag_c = make_pbr_mat("LC_FlagC", "#505359", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_moss = make_pbr_mat("LC_Moss", "#43592c", metallic=0.0, roughness=0.86, mobile_mat_type=0)

    # Rich aged medieval oak planks
    mat_oak = make_pbr_mat("LC_Oak", "#5d3e24", metallic=0.0, roughness=0.78, mobile_mat_type=0)
    mat_oak_d = make_pbr_mat("LC_OakDark", "#472e19", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_oak_l = make_pbr_mat("LC_OakLight", "#704d2f", metallic=0.0, roughness=0.76, mobile_mat_type=0)
    mat_interior = make_pbr_mat("LC_ChestInterior", "#2a1b10", metallic=0.0, roughness=0.88, mobile_mat_type=0)

    # Forged iron, antique brass, gleaming gold coins, gems, leather pouch
    mat_iron = make_pbr_mat("LC_Iron", "#2b2e35", metallic=0.84, roughness=0.40, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("LC_IronHighlight", "#464b55", metallic=0.86, roughness=0.34, mobile_mat_type=1)
    mat_brass = make_pbr_mat("LC_Brass", "#c89938", metallic=0.84, roughness=0.28, mobile_mat_type=1)
    mat_gold = make_pbr_mat("LC_Gold", "#f0be30", metallic=0.72, roughness=0.26, mobile_mat_type=1)
    mat_gold_bright = make_pbr_mat("LC_GoldBright", "#ffd24a", metallic=0.64, roughness=0.24, mobile_mat_type=1)
    mat_silver = make_pbr_mat("LC_Silver", "#d2dce8", metallic=0.82, roughness=0.24, mobile_mat_type=1)
    mat_leather = make_pbr_mat("LC_Leather", "#6c4125", metallic=0.0, roughness=0.74, mobile_mat_type=0)
    mat_cord = make_pbr_mat("LC_Cord", "#a88d5c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_ruby = make_pbr_mat("LC_Ruby", "#e11d48", metallic=0.12, roughness=0.14, emission_hex="#be123c", emission_strength=0.95, mobile_mat_type=3)

    # Diablo-style warm amber-gold treasure sheen inside the ajar lid (rich amber-gold, never white!)
    mat_gold_glow = make_pbr_mat(
        "LC_GoldGlow",
        "#fbbf24",
        metallic=0.0,
        roughness=0.20,
        emission_hex="#f59e0b",
        emission_strength=1.85,
        mobile_mat_type=3,
    )
    mat_gold_hot = make_pbr_mat(
        "LC_GoldHot",
        "#fbbf24",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#fbbf24",
        emission_strength=2.35,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Flagstone Dungeon Tile Base (Footprint ~1.50 x 1.20, Z=0..0.10)
    # ------------------------------------------------------------------
    BASE_TOP_Z = 0.098
    objs.append(add_weathered_block(
        "LC_MortarBed",
        Vector((0.0, 0.0, 0.036)),
        (1.42, 1.12, 0.072),
        mat_mortar,
        bevel=0.018,
        wear=0.006,
        flat_bottom=True,
        flat_top=True,
        seed=10,
    ))

    # Hand-laid grid of beveled dungeon flagstones (4 cols x 3 rows, organic jitter)
    flag_mats = [mat_flag_a, mat_flag_b, mat_flag_c]
    rng = random.Random(108)
    cols = [-0.52, -0.17, 0.18, 0.52]
    rows = [-0.36, 0.0, 0.36]
    idx = 0
    for ri, ry in enumerate(rows):
        for ci, cx in enumerate(cols):
            # Subtle staggered brick-bond shift on middle row
            sx = cx + (0.04 if ri == 1 else -0.02) + rng.uniform(-0.015, 0.015)
            sy = ry + rng.uniform(-0.012, 0.012)
            fw = 0.315 + rng.uniform(-0.018, 0.018)
            fd = 0.325 + rng.uniform(-0.018, 0.018)
            fh = 0.042 + rng.uniform(-0.004, 0.005)
            objs.append(add_weathered_block(
                f"LC_Flag_{idx}",
                Vector((sx, sy, 0.076 + (fh - 0.042) * 0.4)),
                (fw, fd, fh),
                flag_mats[(ri * 3 + ci) % 3],
                rot_mat3=rot_deg(rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2), rng.uniform(-2.5, 2.5)),
                bevel=0.012,
                wear=0.004,
                flat_top=True,
                seed=20 + idx,
            ))
            idx += 1

    # Subtle dungeon crevice moss & pebbles at back/side corners
    objs.append(add_moss_cushion("LC_Moss_0", Vector((-0.62, 0.44, 0.092)), (0.14, 0.11, 0.028), mat_moss, rot_mat3=rot_deg(0, 0, 22), seed=31))
    objs.append(add_moss_cushion("LC_Moss_1", Vector((0.60, 0.42, 0.090)), (0.12, 0.09, 0.024), mat_moss, rot_mat3=rot_deg(0, 0, -35), seed=32))
    objs.append(add_moss_cushion("LC_Moss_2", Vector((-0.61, -0.45, 0.088)), (0.11, 0.09, 0.022), mat_moss, rot_mat3=rot_deg(0, 0, 12), seed=33))
    for pi, (px, py, pr) in enumerate([(-0.56, -0.34, 0.036), (0.61, 0.24, 0.032), (-0.48, 0.46, 0.030)]):
        objs.append(add_sculpted_rock(
            f"LC_Pebble_{pi}",
            Vector((px, py, BASE_TOP_Z + pr * 0.32)),
            (pr * 1.2, pr * 0.9, pr * 0.55),
            mat_flag_c,
            seed=40 + pi,
            subdivs=1,
            flat_bottom_z=BASE_TOP_Z - 0.005,
        ))

    # ------------------------------------------------------------------
    # 2. Heavy Curved-Lid Oak Medieval Treasure Chest (local transform helper)
    # ------------------------------------------------------------------
    CHEST_ORIGIN = Vector((-0.05, 0.07, BASE_TOP_Z))
    CHEST_YAW = rot_deg(0, 0, -7.0).to_4x4()
    CHEST_M = Matrix.Translation(CHEST_ORIGIN) @ CHEST_YAW

    def place_chest_obj(obj, local_mat=None):
        """Transform a mesh built in chest-local space into world chest pose."""
        m = CHEST_M @ (local_mat if local_mat is not None else Matrix.Identity(4))
        for v in obj.data.vertices:
            v.co = m @ v.co
        obj.data.update()
        objs.append(obj)

    # Chest body local coordinates: X in [-0.46, +0.46], Y in [-0.30, +0.30], Z in [0.0, 0.52]
    BODY_W = 0.92
    BODY_D = 0.60
    BODY_Z0 = 0.045  # rests on 4 heavy iron-shod feet
    BODY_H = 0.475
    RIM_Z = BODY_Z0 + BODY_H  # 0.52

    # 4 Stubby Iron-Shod Corner Feet
    for fi, (fx, fy) in enumerate([(-0.40, -0.24), (0.40, -0.24), (-0.40, 0.24), (0.40, 0.24)]):
        foot = add_weathered_block(
            f"LC_ChestFoot_{fi}",
            Vector((fx, fy, 0.025)),
            (0.11, 0.10, 0.055),
            mat_iron,
            bevel=0.009,
            wear=0.002,
            flat_bottom=True,
            seed=50 + fi,
        )
        place_chest_obj(foot)

    # Hollowed Oak Chest Walls (4 separate walls + solid bottom so interior cavity is real!)
    WALL_T = 0.052
    # Bottom floor plank
    place_chest_obj(add_weathered_block(
        "LC_ChestFloor",
        Vector((0.0, 0.0, BODY_Z0 + 0.028)),
        (BODY_W - 0.02, BODY_D - 0.02, 0.056),
        mat_interior,
        bevel=0.006,
        wear=0.002,
        seed=55,
    ))

    # Front (-Y) and Back (+Y) Oak Planks (4 horizontal beveled planks each!)
    oak_mats = [mat_oak, mat_oak_d, mat_oak_l, mat_oak]
    plank_h = BODY_H / 4.0
    for side_lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
        for pi in range(4):
            pz = BODY_Z0 + (pi + 0.5) * plank_h
            # Slight outward flare from bottom to top for sturdy Diablo silhouette!
            flare = 0.022 * (pi / 3.0)
            pw = BODY_W - 0.03 + flare * 2.0
            py = sy_s * (BODY_D * 0.5 - WALL_T * 0.5 + flare * 0.7)
            place_chest_obj(add_weathered_block(
                f"LC_Plank_{side_lbl}_{pi}",
                Vector((0.0, py, pz)),
                (pw, WALL_T, plank_h - 0.005),
                oak_mats[(pi + (1 if sy_s > 0 else 0)) % 4],
                bevel=0.007,
                wear=0.002,
                seed=60 + pi * 3 + (1 if sy_s > 0 else 0),
            ))

    # Left (-X) and Right (+X) End Oak Planks (4 planks each)
    for side_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        for pi in range(4):
            pz = BODY_Z0 + (pi + 0.5) * plank_h
            flare = 0.022 * (pi / 3.0)
            pd = BODY_D - 0.05 + flare * 1.4
            px = sx_s * (BODY_W * 0.5 - WALL_T * 0.5 + flare)
            place_chest_obj(add_weathered_block(
                f"LC_EndPlank_{side_lbl}_{pi}",
                Vector((px, 0.0, pz)),
                (WALL_T, pd, plank_h - 0.005),
                oak_mats[(pi + 2) % 4],
                bevel=0.007,
                wear=0.002,
                seed=80 + pi * 3 + (1 if sx_s > 0 else 0),
            ))

    # Heavy Forged-Iron Rim Collar around top of chest body & bottom rail
    for rz, rname, rthick in [(RIM_Z - 0.024, "TopRim", 0.044), (BODY_Z0 + 0.024, "BotRim", 0.042)]:
        flare = 0.022 if rname == "TopRim" else 0.0
        rw = BODY_W + 0.026 + flare * 2.0
        rd = BODY_D + 0.026 + flare * 1.4
        for s_lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
            place_chest_obj(add_weathered_block(
                f"LC_{rname}_{s_lbl}",
                Vector((0.0, sy_s * (rd * 0.5 - 0.012), rz)),
                (rw, 0.024, rthick),
                mat_iron,
                bevel=0.005,
                wear=0.001,
                seed=90,
            ))
        for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
            place_chest_obj(add_weathered_block(
                f"LC_{rname}_{s_lbl}",
                Vector((sx_s * (rw * 0.5 - 0.012), 0.0, rz)),
                (0.024, rd, rthick),
                mat_iron,
                bevel=0.005,
                wear=0.001,
                seed=91,
            ))

    # 4 Vertical Forged-Iron Corner Brackets + 2 Mid Vertical Straps with Rivets
    strap_xs = [-0.455, -0.19, 0.19, 0.455]
    for si, sx in enumerate(strap_xs):
        is_corner = abs(sx) > 0.40
        sw = 0.068 if is_corner else 0.062
        for s_lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
            place_chest_obj(add_weathered_block(
                f"LC_BodyStrap_{s_lbl}_{si}",
                Vector((sx, sy_s * (BODY_D * 0.5 + 0.024), BODY_Z0 + BODY_H * 0.5)),
                (sw, 0.020, BODY_H + 0.012),
                mat_iron,
                bevel=0.004,
                wear=0.001,
                seed=100 + si,
            ))
            # Forged iron rivet studs along strap
            for ri, rz in enumerate([BODY_Z0 + 0.08, BODY_Z0 + 0.24, BODY_Z0 + 0.40]):
                place_chest_obj(add_sphere_part(
                    f"LC_BodyRivet_{s_lbl}_{si}_{ri}",
                    Vector((sx, sy_s * (BODY_D * 0.5 + 0.036), rz)),
                    0.013,
                    mat_iron_l,
                    segs=7,
                    rings=5,
                    scale_vec=(1.0, 0.65, 1.0),
                ))

    # Side Carrying Rings (Left & Right ends of chest!)
    for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        # Mounting iron plate
        place_chest_obj(add_weathered_block(
            f"LC_RingPlate_{s_lbl}",
            Vector((sx_s * (BODY_W * 0.5 + 0.026), 0.0, BODY_Z0 + BODY_H * 0.54)),
            (0.020, 0.14, 0.14),
            mat_iron,
            bevel=0.004,
            wear=0.001,
            seed=115,
        ))
        # Eye staple
        place_chest_obj(add_faceted_cylinder(
            f"LC_RingStaple_{s_lbl}",
            Vector((sx_s * (BODY_W * 0.5 + 0.044), 0.0, BODY_Z0 + BODY_H * 0.55)),
            0.018, 0.018, 0.038,
            rot_deg(0, 90, 0),
            mat_iron_l,
            segs=8,
            bevel=0.003,
        ))
        # Hanging forged iron carrying ring
        ring_obj = add_torus_ring(
            f"LC_CarryRing_{s_lbl}",
            Vector((sx_s * (BODY_W * 0.5 + 0.056), 0.0, BODY_Z0 + BODY_H * 0.42)),
            major_r=0.072,
            minor_r=0.014,
            mat=mat_iron_l,
            rot_mat3=rot_deg(0, 82 * sx_s, 0),
            major_segs=16,
            minor_segs=8,
        )
        place_chest_obj(ring_obj)

    # ------------------------------------------------------------------
    # 3. Glowing Golden Coin Pile & Amber-Gold Treasure Sheen Inside Chest
    # ------------------------------------------------------------------
    # Sculpted gleaming gold coin mound filling the open chest throat cleanly!
    bm_mound = bmesh.new()
    bmesh.ops.create_icosphere(bm_mound, subdivisions=3, radius=1.0)
    for v in bm_mound.verts:
        p = v.co.copy()
        bump = 1.0 + 0.08 * _hash_noise(p.x * 4.5, p.y * 4.5, p.z * 4.5, 201)
        px = p.x * 0.42 * bump
        py = p.y * 0.25 * bump
        pz = (p.z * 0.165 if p.z > 0 else p.z * 0.08) * bump
        v.co = Vector((px, py, RIM_Z - 0.01 + pz))
    place_chest_obj(make_bmesh_obj("LC_CoinMound", bm_mound, mat_gold, smooth=False))

    # Recessed warm amber-gold Diablo treasure sheen nestled across the coin mound throat (ZERO white blobs!)
    bm_glow = bmesh.new()
    bmesh.ops.create_icosphere(bm_glow, subdivisions=2, radius=1.0)
    for v in bm_glow.verts:
        p = v.co.copy()
        bump = 1.0 + 0.12 * _hash_noise(p.x * 3.8, p.y * 3.8, p.z * 3.8, 209)
        v.co = Vector((p.x * 0.37 * bump, p.y * 0.20 * bump - 0.015, RIM_Z + 0.010 + (p.z * 0.115 if p.z > 0 else p.z * 0.03)))
    place_chest_obj(make_bmesh_obj("LC_TreasureGlowAura", bm_glow, mat_gold_glow, smooth=True))

    # Rich cascading carpet of 68 sculpted gold & glowing amber coins covering the entire visible hoard!
    rng_c = random.Random(303)
    for ci in range(68):
        # Structured + organic spread across front slope & crest of coin pile (extra dense on front slope!)
        if ci < 20:
            cx = rng_c.uniform(-0.36, 0.36)
            cy = rng_c.uniform(-0.23, -0.11)
        else:
            ang = rng_c.uniform(0.0, 2.0 * math.pi)
            rad_u = math.sqrt(rng_c.uniform(0.02, 0.94))
            cx = math.cos(ang) * rad_u * 0.38
            cy = math.sin(ang) * rad_u * 0.22 - 0.015
        dist_f = (cx / 0.42) ** 2 + (cy / 0.255) ** 2
        cz = RIM_Z + 0.158 * max(0.10, math.sqrt(max(0.0, 1.0 - min(0.95, dist_f * 0.85)))) + rng_c.uniform(-0.008, 0.016)
        cmat = mat_gold_hot if (ci % 4 == 0) else (mat_gold_bright if (ci % 2 == 0) else mat_gold)
        place_chest_obj(add_faceted_cylinder(
            f"LC_HoardCoin_{ci}",
            Vector((cx, cy, cz)),
            0.036, 0.036, 0.013,
            rot_deg(rng_c.uniform(-34, 34), rng_c.uniform(-34, 34), rng_c.uniform(0, 180)),
            cmat,
            segs=8,
            bevel=0.002,
            smooth=False,
        ))

    # Gleaming gold bullion bar + tarnished silver goblet + glowing rubies nested in the treasure heap!
    place_chest_obj(add_weathered_block(
        "LC_GoldBar",
        Vector((-0.18, -0.05, RIM_Z + 0.145)),
        (0.14, 0.068, 0.042),
        mat_gold_hot,
        rot_mat3=rot_deg(-12, 16, 24),
        bevel=0.008,
        wear=0.001,
        seed=215,
    ))
    place_chest_obj(add_faceted_cylinder(
        "LC_HoardGobletCup",
        Vector((0.23, -0.04, RIM_Z + 0.135)),
        0.046, 0.024, 0.10,
        rot_deg(24, -32, 15),
        mat_silver,
        segs=10,
        bevel=0.003,
        smooth=True,
    ))
    for ri, (rx, ry, rz) in enumerate([(-0.08, -0.14, RIM_Z + 0.13), (0.11, -0.15, RIM_Z + 0.12)]):
        place_chest_obj(add_sphere_part(
            f"LC_HoardRuby_{ri}",
            Vector((rx, ry, rz)),
            0.030,
            mat_ruby,
            segs=6,
            rings=4,
            scale_vec=(1.1, 0.9, 0.72),
        ))

    # ------------------------------------------------------------------
    # 4. Heavy Curved Barrel-Vault Lid — Propped Slightly Ajar (+26 deg!)
    # ------------------------------------------------------------------
    # Hinge pivot at back top rim: (0, +0.322, RIM_Z)
    HINGE_Y = BODY_D * 0.5 + 0.022
    HINGE_Z = RIM_Z + 0.005
    LID_OPEN_DEG = 26.0  # Opens front (-Y) upward (+Z) -> rotate +26 deg around +X!
    # Check: vector (0, -0.60, 0) rotated around +X by -26 deg -> y' = -0.60*cos, z' = +0.60*sin!
    # Wait: Right-hand rule around +X: (0, y, z) -> (0, y*cos - z*sin, y*sin + z*cos).
    # For y < 0 (front), to lift z' > 0, we need sin(theta) < 0 -> theta = -26 deg!
    LID_M = Matrix.Translation(Vector((0.0, HINGE_Y, HINGE_Z))) @ rot_deg(-LID_OPEN_DEG, 0, 0).to_4x4() @ Matrix.Translation(Vector((0.0, -HINGE_Y, -HINGE_Z)))

    def place_lid_obj(obj):
        place_chest_obj(obj, local_mat=LID_M)

    LID_W = BODY_W + 0.06
    LID_R = BODY_D * 0.5 + 0.025  # 0.325 radius curved vault

    # Twin forged-iron barrel hinges anchored cleanly at back seam (in chest space)
    for hi, hx in enumerate([-0.26, 0.26]):
        place_chest_obj(add_faceted_cylinder(
            f"LC_BackHinge_{hi}",
            Vector((hx, HINGE_Y + 0.015, HINGE_Z)),
            0.024, 0.024, 0.11,
            rot_deg(0, 90, 0),
            mat_iron_l,
            segs=10,
            bevel=0.004,
        ))

    # Solid dark-oak inner barrel-vault liner shell (seals all gaps between exterior oak staves cleanly!)
    bm_liner = bmesh.new()
    l_segs = 14
    lr_in = LID_R - 0.048
    lr_out = LID_R - 0.016
    l_hw = LID_W * 0.5 - 0.022
    l_rings = []
    for k in range(l_segs + 1):
        a = math.pi * k / l_segs
        ca, sa = -math.cos(a), math.sin(a)
        p0 = Vector((-l_hw, ca * lr_in, RIM_Z + sa * lr_in))
        p1 = Vector((l_hw, ca * lr_in, RIM_Z + sa * lr_in))
        p2 = Vector((l_hw, ca * lr_out, RIM_Z + sa * lr_out))
        p3 = Vector((-l_hw, ca * lr_out, RIM_Z + sa * lr_out))
        l_rings.append([bm_liner.verts.new(p) for p in (p0, p1, p2, p3)])
    for k in range(l_segs):
        ra, rb = l_rings[k], l_rings[k + 1]
        for j in range(4):
            nj = (j + 1) % 4
            bm_liner.faces.new((ra[j], ra[nj], rb[nj], rb[j]))
    bm_liner.faces.new(list(reversed(l_rings[0])))
    bm_liner.faces.new(l_rings[-1])
    place_lid_obj(make_bmesh_obj("LC_LidInnerLiner", bm_liner, mat_interior, smooth=False))

    # Sculpted curved oak staves forming the barrel-vault lid (9 individual thick staves!)
    n_staves = 9
    for si in range(n_staves):
        a0 = math.pi * (si + 0.06) / n_staves
        a1 = math.pi * (si + 0.94) / n_staves
        amid = 0.5 * (a0 + a1)
        bm_st = bmesh.new()
        r_in = LID_R - 0.044
        r_out = LID_R
        hw = LID_W * 0.5 - 0.015
        pts_in = [
            Vector((-hw, -math.cos(a0) * r_in, RIM_Z + math.sin(a0) * r_in)),
            Vector((-hw, -math.cos(a1) * r_in, RIM_Z + math.sin(a1) * r_in)),
            Vector((hw, -math.cos(a1) * r_in, RIM_Z + math.sin(a1) * r_in)),
            Vector((hw, -math.cos(a0) * r_in, RIM_Z + math.sin(a0) * r_in)),
        ]
        pts_out = [
            Vector((-hw, -math.cos(a0) * r_out, RIM_Z + math.sin(a0) * r_out)),
            Vector((-hw, -math.cos(a1) * r_out, RIM_Z + math.sin(a1) * r_out)),
            Vector((hw, -math.cos(a1) * r_out, RIM_Z + math.sin(a1) * r_out)),
            Vector((hw, -math.cos(a0) * r_out, RIM_Z + math.sin(a0) * r_out)),
        ]
        vi = [bm_st.verts.new(p) for p in pts_in]
        vo = [bm_st.verts.new(p) for p in pts_out]
        bm_st.faces.new((vo[0], vo[1], vo[2], vo[3]))
        bm_st.faces.new((vi[3], vi[2], vi[1], vi[0]))
        bm_st.faces.new((vi[0], vi[1], vo[1], vo[0]))
        bm_st.faces.new((vi[2], vi[3], vo[3], vo[2]))
        bm_st.faces.new((vi[3], vi[0], vo[0], vo[3]))
        bm_st.faces.new((vi[1], vi[2], vo[2], vo[1]))
        bmesh.ops.bevel(bm_st, geom=list(bm_st.edges), offset=0.004, segments=1, affect="EDGES", clamp_overlap=True)
        place_lid_obj(make_bmesh_obj(f"LC_LidStave_{si}", bm_st, oak_mats[si % 4], smooth=False))

    # Semicircular wooden end-caps on Left & Right ends of barrel lid
    for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        bm_cap = bmesh.new()
        cap_segs = 12
        x_in = sx_s * (LID_W * 0.5 - 0.048)
        x_out = sx_s * (LID_W * 0.5 - 0.006)
        r_cap = LID_R - 0.006
        v_in_ring = []
        v_out_ring = []
        for k in range(cap_segs + 1):
            a = math.pi * k / cap_segs
            y = -math.cos(a) * r_cap
            z = RIM_Z + math.sin(a) * r_cap
            v_in_ring.append(bm_cap.verts.new(Vector((x_in, y, z))))
            v_out_ring.append(bm_cap.verts.new(Vector((x_out, y, z))))
        if sx_s > 0:
            bm_cap.faces.new(v_out_ring)
            bm_cap.faces.new(list(reversed(v_in_ring)))
        else:
            bm_cap.faces.new(list(reversed(v_out_ring)))
            bm_cap.faces.new(v_in_ring)
        for k in range(cap_segs):
            bm_cap.faces.new((v_in_ring[k], v_in_ring[k + 1], v_out_ring[k + 1], v_out_ring[k]))
        bm_cap.faces.new((v_in_ring[-1], v_in_ring[0], v_out_ring[0], v_out_ring[-1]))
        place_lid_obj(make_bmesh_obj(f"LC_LidEndCap_{s_lbl}", bm_cap, mat_oak_d, smooth=False))

    # 4 Arched Forged-Iron Straps wrapping over the curved lid + Rivets!
    lid_strap_xs = [-0.465, -0.19, 0.19, 0.465]
    for si, sx in enumerate(lid_strap_xs):
        is_end = abs(sx) > 0.40
        sw = 0.068 if is_end else 0.062
        bm_arc = bmesh.new()
        arc_segs = 14
        r_in = LID_R - 0.002
        r_out = LID_R + 0.022
        rings_a = []
        for k in range(arc_segs + 1):
            a = math.pi * k / arc_segs
            ca, sa = -math.cos(a), math.sin(a)
            p0 = Vector((sx - sw * 0.5, ca * r_in, RIM_Z + sa * r_in))
            p1 = Vector((sx + sw * 0.5, ca * r_in, RIM_Z + sa * r_in))
            p2 = Vector((sx + sw * 0.5, ca * r_out, RIM_Z + sa * r_out))
            p3 = Vector((sx - sw * 0.5, ca * r_out, RIM_Z + sa * r_out))
            rings_a.append([bm_arc.verts.new(p) for p in (p0, p1, p2, p3)])
        for k in range(arc_segs):
            ra, rb = rings_a[k], rings_a[k + 1]
            for j in range(4):
                nj = (j + 1) % 4
                bm_arc.faces.new((ra[j], ra[nj], rb[nj], rb[j]))
        bm_arc.faces.new(list(reversed(rings_a[0])))
        bm_arc.faces.new(rings_a[-1])
        place_lid_obj(make_bmesh_obj(f"LC_LidIronStrap_{si}", bm_arc, mat_iron, smooth=False))

        # Rivet domes along each curved iron strap
        for ri in range(5):
            a = math.radians(18.0 + ri * 36.0)
            ca, sa = -math.cos(a), math.sin(a)
            place_lid_obj(add_sphere_part(
                f"LC_LidRivet_{si}_{ri}",
                Vector((sx, ca * (r_out + 0.006), RIM_Z + sa * (r_out + 0.006))),
                0.013,
                mat_iron_l,
                segs=7,
                rings=5,
            ))

    # Front & Back Lower Iron Rim Lip on Lid
    for s_lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
        place_lid_obj(add_weathered_block(
            f"LC_LidRim_{s_lbl}",
            Vector((0.0, sy_s * (LID_R + 0.008), RIM_Z + 0.022)),
            (LID_W + 0.04, 0.024, 0.044),
            mat_iron,
            bevel=0.004,
            wear=0.001,
            seed=130,
        ))

    # ------------------------------------------------------------------
    # 5. Ornate Brass Hasp & Heavy Padlock (Front Center!)
    # ------------------------------------------------------------------
    # Brass lockplate mounted on chest front face
    place_chest_obj(add_weathered_block(
        "LC_BrassLockPlate",
        Vector((0.0, -(BODY_D * 0.5 + 0.036), RIM_Z - 0.12)),
        (0.15, 0.022, 0.18),
        mat_brass,
        bevel=0.006,
        wear=0.001,
        seed=140,
    ))
    # Brass staple loop protruding from lockplate
    place_chest_obj(add_torus_ring(
        "LC_BrassStaple",
        Vector((0.0, -(BODY_D * 0.5 + 0.056), RIM_Z - 0.10)),
        major_r=0.026,
        minor_r=0.008,
        mat=mat_brass,
        rot_mat3=rot_deg(0, 90, 0),
        major_segs=12,
        minor_segs=6,
    ))
    # Brass hinged hasp tongue mounted on front edge of ajar lid (hanging open slightly!)
    place_lid_obj(add_weathered_block(
        "LC_LidBrassHaspMount",
        Vector((0.0, -(LID_R + 0.018), RIM_Z + 0.048)),
        (0.11, 0.022, 0.082),
        mat_brass,
        bevel=0.005,
        wear=0.001,
        seed=141,
    ))
    place_lid_obj(add_weathered_block(
        "LC_LidBrassHaspTongue",
        Vector((0.0, -(LID_R + 0.042), RIM_Z - 0.032)),
        (0.072, 0.018, 0.13),
        mat_brass,
        rot_mat3=rot_deg(24, 0, 0),  # swings slightly free due to open lid!
        bevel=0.004,
        wear=0.001,
        seed=142,
    ))
    # Heavy Forged Brass & Iron Padlock hanging from the lockplate staple
    place_chest_obj(add_torus_ring(
        "LC_PadlockShackle",
        Vector((0.0, -(BODY_D * 0.5 + 0.068), RIM_Z - 0.145)),
        major_r=0.036,
        minor_r=0.009,
        mat=mat_iron_l,
        rot_mat3=rot_deg(90, 0, 12),
        major_segs=14,
        minor_segs=6,
    ))
    place_chest_obj(add_weathered_block(
        "LC_PadlockBody",
        Vector((0.0, -(BODY_D * 0.5 + 0.072), RIM_Z - 0.215)),
        (0.095, 0.046, 0.105),
        mat_brass,
        rot_mat3=rot_deg(-6, 0, 10),
        bevel=0.011,
        wear=0.001,
        seed=145,
    ))
    place_chest_obj(add_weathered_block(
        "LC_PadlockKeyhole",
        Vector((0.0, -(BODY_D * 0.5 + 0.098), RIM_Z - 0.215)),
        (0.018, 0.010, 0.038),
        mat_iron,
        rot_mat3=rot_deg(-6, 0, 10),
        bevel=0.002,
        wear=0.0,
        seed=146,
    ))

    # ------------------------------------------------------------------
    # 6. Small Leather Coin Pouch & Scattered Gold Coins on Flagstones
    # ------------------------------------------------------------------
    # Plump cinched leather coin pouch in front-right foreground (X=0.45, Y=-0.34)
    POUCH_C = Vector((0.46, -0.35, BASE_TOP_Z))
    bm_pouch = bmesh.new()
    p_rings = 9
    p_segs = 14
    p_grid = []
    for ir in range(p_rings):
        tr = ir / float(p_rings - 1)
        # Plump bottom -> cinched waist at tr=0.72 -> flared ruffled cloth top mouth
        if tr < 0.72:
            u = tr / 0.72
            rad = 0.108 * math.sin(u * math.pi * 0.80 + 0.28)
        else:
            u = (tr - 0.72) / 0.28
            rad = 0.048 + 0.038 * (u ** 1.1)
        z = tr * 0.195
        ring = []
        for k in range(p_segs):
            a = 2.0 * math.pi * k / p_segs
            fold = 1.0 + 0.10 * math.sin(a * 5.0 + tr * 3.0) * (0.4 + 0.6 * tr)
            rx = math.cos(a) * rad * fold * 1.08
            ry = math.sin(a) * rad * fold * 0.94
            slump_x = 0.018 * tr * tr
            ring.append(bm_pouch.verts.new(Vector((POUCH_C.x + rx + slump_x, POUCH_C.y + ry, POUCH_C.z + z))))
        p_grid.append(ring)
    for ir in range(p_rings - 1):
        ra, rb = p_grid[ir], p_grid[ir + 1]
        for k in range(p_segs):
            nk = (k + 1) % p_segs
            bm_pouch.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_pouch.faces.new(list(reversed(p_grid[0])))
    bm_pouch.faces.new(p_grid[-1])
    objs.append(make_bmesh_obj("LC_CoinPouch", bm_pouch, mat_leather, smooth=True))

    # Hemp cord drawstring cinched around pouch neck
    objs.append(add_torus_ring(
        "LC_PouchCord",
        Vector((POUCH_C.x + 0.009, POUCH_C.y, POUCH_C.z + 0.138)),
        major_r=0.056,
        minor_r=0.010,
        mat=mat_cord,
        rot_mat3=rot_deg(5, 8, 0),
        major_segs=14,
        minor_segs=6,
    ))
    # Gold coins peeking out of the open top of the coin pouch
    for pi, (dx, dy) in enumerate([(-0.012, -0.01), (0.022, 0.008), (0.004, 0.018)]):
        objs.append(add_faceted_cylinder(
            f"LC_PouchTopCoin_{pi}",
            Vector((POUCH_C.x + 0.014 + dx, POUCH_C.y + dy, POUCH_C.z + 0.186)),
            0.024, 0.024, 0.010,
            rot_deg(18 * (pi - 1), 15, pi * 45),
            mat_gold,
            segs=8,
            bevel=0.002,
        ))

    # Scattered Gold Coins & 2 Small Coin Stacks on the front flagstones!
    coin_stacks = [
        (Vector((0.24, -0.42, BASE_TOP_Z)), 4),
        (Vector((-0.34, -0.39, BASE_TOP_Z)), 3),
    ]
    for si, (sc, count) in enumerate(coin_stacks):
        for k in range(count):
            objs.append(add_faceted_cylinder(
                f"LC_CoinStack_{si}_{k}",
                Vector((sc.x + (k % 2) * 0.005, sc.y + ((k + 1) % 2) * 0.004, sc.z + 0.006 + k * 0.011)),
                0.032, 0.032, 0.010,
                rot_deg(0, 0, k * 25),
                mat_gold,
                segs=8,
                bevel=0.002,
            ))

    loose_coins = [
        (-0.46, -0.32), (-0.25, -0.44), (-0.12, -0.37), (0.04, -0.43),
        (0.16, -0.35), (0.31, -0.46), (0.37, -0.25), (0.58, -0.22),
        (-0.52, -0.18), (-0.04, -0.48), (0.28, -0.32), (0.53, -0.44),
        (-0.41, -0.47), (0.11, -0.49),
    ]
    for ci, (cx, cy) in enumerate(loose_coins):
        objs.append(add_faceted_cylinder(
            f"LC_LooseCoin_{ci}",
            Vector((cx, cy, BASE_TOP_Z + 0.006)),
            0.030, 0.030, 0.009,
            rot_deg(0, 0, ci * 31),
            mat_gold,
            segs=8,
            bevel=0.002,
        ))

    # Stray dungeon iron key resting on the front-left flagstone
    KEY_C = Vector((-0.26, -0.31, BASE_TOP_Z + 0.010))
    objs.append(add_torus_ring(
        "LC_KeyBow",
        KEY_C + Vector((-0.055, 0.0, 0.0)),
        major_r=0.025,
        minor_r=0.006,
        mat=mat_brass,
        rot_mat3=rot_deg(0, 0, 28),
        major_segs=10,
        minor_segs=6,
    ))
    objs.append(add_faceted_cylinder(
        "LC_KeyShaft",
        KEY_C + Vector((0.010, 0.0, 0.0)),
        0.006, 0.006, 0.11,
        rot_deg(0, 90, 0),
        mat_brass,
        segs=6,
        bevel=0.001,
    ))
    objs.append(add_weathered_block(
        "LC_KeyTeeth",
        KEY_C + Vector((0.048, -0.014, 0.0)),
        (0.024, 0.022, 0.008),
        mat_brass,
        bevel=0.002,
        wear=0.0,
        seed=150,
    ))

    export_and_verify_terrain("terrain_loot_chest", objs, mobile_target_tris=9000)


# ===========================================================================
# 2. TERRAIN_ABBEY_GRAVES — Gothic Gravestones & Stone Sarcophagus (~2.6x2.0, H~1.55)
# ===========================================================================

def build_terrain_abbey_graves():
    clear_scene()
    objs = []

    # Warm weathered abbey limestone & mossy cemetery earth palette
    mat_earth = make_pbr_mat("AG_Earth", "#443d32", metallic=0.0, roughness=0.90, mobile_mat_type=0)
    mat_stone = make_pbr_mat("AG_Limestone", "#837d72", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("AG_LimestoneLight", "#989284", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("AG_LimestoneDark", "#636058", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_cavity = make_pbr_mat("AG_CryptDark", "#212022", metallic=0.0, roughness=0.92, mobile_mat_type=0)
    mat_bone = make_pbr_mat("AG_Bone", "#cfc3aa", metallic=0.0, roughness=0.74, mobile_mat_type=0)
    mat_moss = make_pbr_mat("AG_Moss", "#43592c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_moss_l = make_pbr_mat("AG_MossLight", "#5a7035", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_grass = make_pbr_mat("AG_Grass", "#50642f", metallic=0.0, roughness=0.85, mobile_mat_type=0)
    mat_iron = make_pbr_mat("AG_WroughtIron", "#272a30", metallic=0.82, roughness=0.44, mobile_mat_type=1)
    mat_wax = make_pbr_mat("AG_Wax", "#e2d7c1", metallic=0.0, roughness=0.68, mobile_mat_type=0)
    mat_wick = make_pbr_mat("AG_Wick", "#1e1a18", metallic=0.0, roughness=0.90, mobile_mat_type=0)
    mat_flame = make_pbr_mat(
        "AG_Flame",
        "#ffaa33",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#ff9922",
        emission_strength=3.6,
        mobile_mat_type=3,
    )
    mat_flame_core = make_pbr_mat(
        "AG_FlameCore",
        "#fff3b0",
        metallic=0.0,
        roughness=0.14,
        emission_hex="#fff0a0",
        emission_strength=4.5,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Mossy Cemetery Earth & Flagstone Patch (~2.56 x 1.96, Z=0..0.11)
    # ------------------------------------------------------------------
    bm_patch = bmesh.new()
    m_rings = 5
    m_segs = 32
    m_grid = []
    for ir in range(m_rings):
        tr = ir / float(m_rings - 1)
        scale_r = 1.0 - tr * 0.78
        z_base = 0.0 if ir == 0 else (0.105 * (tr ** 0.52))
        ring = []
        for k in range(m_segs):
            a = 2.0 * math.pi * k / m_segs
            ca, sa = math.cos(a), math.sin(a)
            # Rounded rectangle superellipse footprint (~2.54 x 1.94)
            p_exp = 0.72
            scx = math.copysign(abs(ca) ** p_exp, ca)
            scy = math.copysign(abs(sa) ** p_exp, sa)
            lobe = 1.0 + 0.035 * math.sin(a * 3.0 + 0.8) + 0.022 * math.cos(a * 5.0 - 0.5)
            px = scx * 1.26 * scale_r * lobe
            py = scy * 0.96 * scale_r * lobe
            pz = 0.0 if ir == 0 else (z_base + 0.012 * _hash_noise(px * 2.0, py * 2.0, 1.0, 19))
            ring.append(bm_patch.verts.new(Vector((px, py, max(0.0, pz)))))
        m_grid.append(ring)

    for ir in range(m_rings - 1):
        ra, rb = m_grid[ir], m_grid[ir + 1]
        for k in range(m_segs):
            nk = (k + 1) % m_segs
            bm_patch.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    v_top = bm_patch.verts.new(Vector((0.0, 0.0, 0.112)))
    v_bot = bm_patch.verts.new(Vector((0.0, 0.0, 0.0)))
    for k in range(m_segs):
        nk = (k + 1) % m_segs
        bm_patch.faces.new((m_grid[-1][k], m_grid[-1][nk], v_top))
        bm_patch.faces.new((m_grid[0][nk], m_grid[0][k], v_bot))
    objs.append(make_bmesh_obj("AG_EarthPatch", bm_patch, mat_earth, smooth=False))

    # Sunken worn abbey cemetery flagstones along front approach & side
    flag_specs = [
        (-0.88, -0.62, 0.34, 0.28, 12, mat_stone_d),
        (-0.48, -0.68, 0.36, 0.30, -8, mat_stone),
        (-0.08, -0.66, 0.34, 0.28, 5, mat_stone_l),
        (0.32, -0.64, 0.35, 0.29, -11, mat_stone_d),
        (0.72, -0.58, 0.32, 0.27, 15, mat_stone),
        (-0.98, -0.18, 0.32, 0.28, -6, mat_stone),
        (-1.02, 0.22, 0.30, 0.26, 9, mat_stone_d),
        (-0.34, 0.56, 0.36, 0.28, -4, mat_stone),
        (0.06, 0.60, 0.34, 0.26, 8, mat_stone_d),
        (0.76, -0.14, 0.30, 0.28, -14, mat_stone_l),
    ]
    for fi, (fx, fy, fw, fd, fyaw, fmat) in enumerate(flag_specs):
        objs.append(add_weathered_block(
            f"AG_Flag_{fi}",
            Vector((fx, fy, 0.098)),
            (fw, fd, 0.048),
            fmat,
            rot_mat3=rot_deg(0, 0, fyaw),
            bevel=0.011,
            wear=0.005,
            flat_top=True,
            seed=200 + fi,
        ))

    # ------------------------------------------------------------------
    # 2. Waist-High Carved Limestone Medieval Sarcophagus (Tactical Cover!)
    # ------------------------------------------------------------------
    SARC_C = Vector((-0.22, -0.06, 0.095))
    SARC_M = Matrix.Translation(SARC_C) @ rot_deg(0, 0, 5.0).to_4x4()

    def place_sarc(obj, extra_m=None):
        m = SARC_M @ (extra_m if extra_m is not None else Matrix.Identity(4))
        for v in obj.data.vertices:
            v.co = m @ v.co
        obj.data.update()
        objs.append(obj)

    # Stepped sarcophagus plinth base (1.50 x 0.84, Z=0..0.14)
    place_sarc(add_weathered_block(
        "AG_SarcPlinth",
        Vector((0.0, 0.0, 0.065)),
        (1.50, 0.84, 0.13),
        mat_stone_d,
        bevel=0.016,
        wear=0.005,
        flat_bottom=True,
        flat_top=True,
        seed=220,
    ))
    place_sarc(add_weathered_block(
        "AG_SarcSubPlinth",
        Vector((0.0, 0.0, 0.15)),
        (1.40, 0.74, 0.055),
        mat_stone,
        bevel=0.010,
        wear=0.004,
        seed=221,
    ))

    # Hollowed Carved Stone Sarcophagus Body (4 thick stone walls + shadowed cavity interior!)
    WALL_Z0 = 0.17
    WALL_H = 0.56
    WALL_Z1 = WALL_Z0 + WALL_H  # 0.73
    S_W, S_D, S_T = 1.32, 0.68, 0.11

    # Front & Back thick walls
    for lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
        place_sarc(add_weathered_block(
            f"AG_SarcWall_{lbl}",
            Vector((0.0, sy_s * (S_D * 0.5 - S_T * 0.5), WALL_Z0 + WALL_H * 0.5)),
            (S_W, S_T, WALL_H),
            mat_stone,
            bevel=0.012,
            wear=0.005,
            seed=224 if sy_s < 0 else 225,
        ))
    # Left & Right thick end walls
    for lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        place_sarc(add_weathered_block(
            f"AG_SarcEnd_{lbl}",
            Vector((sx_s * (S_W * 0.5 - S_T * 0.5), 0.0, WALL_Z0 + WALL_H * 0.5)),
            (S_T, S_D - S_T * 1.6, WALL_H),
            mat_stone,
            bevel=0.012,
            wear=0.005,
            seed=226 if sx_s < 0 else 227,
        ))
    # Shadowed crypt floor + ancient skull/bones dimly visible inside when lid is shifted!
    place_sarc(add_weathered_block(
        "AG_SarcCavityFloor",
        Vector((0.0, 0.0, WALL_Z0 + 0.18)),
        (S_W - S_T * 2.1, S_D - S_T * 2.1, 0.08),
        mat_cavity,
        bevel=0.0,
        wear=0.0,
        seed=228,
    ))
    place_sarc(add_sphere_part(
        "AG_SarcInnerSkull",
        Vector((0.36, -0.02, WALL_Z0 + 0.30)),
        0.085,
        mat_bone,
        segs=10,
        rings=8,
        scale_vec=(1.15, 0.92, 0.95),
    ))
    place_sarc(add_faceted_cylinder(
        "AG_SarcInnerBone",
        Vector((0.12, -0.06, WALL_Z0 + 0.25)),
        0.022, 0.024, 0.34,
        rot_deg(88, 12, 82),
        mat_bone,
        segs=7,
        bevel=0.004,
    ))

    # Gothic Blind-Arcade Colonnettes & Pointed Arch Moldings on Front & Back faces!
    for lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
        face_y = sy_s * (S_D * 0.5 + 0.018)
        # 4 Engaged Gothic colonnettes framing 3 recessed arched bays
        for pi, px in enumerate([-0.57, -0.19, 0.19, 0.57]):
            place_sarc(add_faceted_cylinder(
                f"AG_SarcPillar_{lbl}_{pi}",
                Vector((px, face_y, WALL_Z0 + WALL_H * 0.48)),
                0.036, 0.034, WALL_H - 0.06,
                None,
                mat_stone_l,
                segs=8,
                bevel=0.005,
            ))
            # Pillar capital & base rings
            place_sarc(add_weathered_block(
                f"AG_SarcCap_{lbl}_{pi}",
                Vector((px, face_y, WALL_Z1 - 0.055)),
                (0.095, 0.068, 0.048),
                mat_stone_l,
                bevel=0.006,
                wear=0.002,
                seed=230 + pi,
            ))
        # 3 Recessed dark gothic panel plaques + raised trefoil arch hoods
        for bi, bx in enumerate([-0.38, 0.0, 0.38]):
            place_sarc(add_weathered_block(
                f"AG_SarcBayDark_{lbl}_{bi}",
                Vector((bx, sy_s * (S_D * 0.5 + 0.006), WALL_Z0 + WALL_H * 0.44)),
                (0.26, 0.016, WALL_H * 0.64),
                mat_stone_d,
                bevel=0.005,
                wear=0.002,
                seed=240 + bi,
            ))
            # Pointed Gothic arch lintel hood over each bay
            for side_a in (-1.0, 1.0):
                place_sarc(add_weathered_block(
                    f"AG_SarcArch_{lbl}_{bi}_{int(side_a)}",
                    Vector((bx + side_a * 0.075, face_y + sy_s * 0.005, WALL_Z1 - 0.085)),
                    (0.17, 0.044, 0.036),
                    mat_stone_l,
                    rot_mat3=rot_deg(0, side_a * 28.0, 0),
                    bevel=0.005,
                    wear=0.002,
                    seed=250 + bi,
                ))

    # Molded Upper Cornice Lip around top of sarcophagus chest (Z=0.71..0.77)
    for lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
        place_sarc(add_weathered_block(
            f"AG_SarcCornice_{lbl}",
            Vector((0.0, sy_s * (S_D * 0.5 + 0.012), WALL_Z1 + 0.015)),
            (S_W + 0.08, 0.13, 0.068),
            mat_stone_l,
            bevel=0.010,
            wear=0.004,
            seed=260,
        ))
    for lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        place_sarc(add_weathered_block(
            f"AG_SarcCorniceEnd_{lbl}",
            Vector((sx_s * (S_W * 0.5 + 0.012), 0.0, WALL_Z1 + 0.015)),
            (0.13, S_D + 0.08, 0.068),
            mat_stone_l,
            bevel=0.010,
            wear=0.004,
            seed=261,
        ))

    # Slightly Cracked / Shifted Heavy Lid Slab with Relief Cross Carving!
    # Left half sits mostly squared; right half is cracked diagonally & shifted askew exposing a dark crypt slit!
    LID_Z0 = WALL_Z1 + 0.048  # 0.778 -> top ~0.91

    def build_gabled_lid_half(name, x0, x1, diag_slope, mat):
        """Beveled low-gabled stone sarcophagus lid slab segment with ragged crack edge."""
        bm = bmesh.new()
        hw_y = 0.39
        top_y = 0.25
        h_edge = 0.085
        h_peak = 0.145
        # Create 6-vert cross section at left edge and right edge
        def sec_pts(x_base, apply_diag):
            pts = [
                (-hw_y, 0.0),
                (-hw_y, h_edge),
                (-top_y, h_peak),
                (top_y, h_peak),
                (hw_y, h_edge),
                (hw_y, 0.0),
            ]
            out = []
            for py, pz in pts:
                dx = (py * diag_slope) if apply_diag else 0.0
                out.append(bm.verts.new(Vector((x_base + dx, py, LID_Z0 + pz))))
            return out

        r0 = sec_pts(x0, x0 > -0.1)
        r1 = sec_pts(x1, x1 < 0.1)
        for k in range(6):
            nk = (k + 1) % 6
            bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
        bm.faces.new(list(reversed(r0)))
        bm.faces.new(r1)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.010, segments=1, affect="EDGES", clamp_overlap=True)
        for v in bm.verts:
            v.co.x += _hash_noise(v.co.x * 4.0, v.co.y * 4.0, v.co.z * 4.0, 270) * 0.005
            v.co.y += _hash_noise(v.co.y * 4.0, v.co.z * 4.0, v.co.x * 4.0, 271) * 0.004
        return make_bmesh_obj(name, bm, mat, smooth=False)

    # Left lid half (intact, seated slightly askew -2 deg)
    left_lid_m = rot_deg(0, 0, -2.0).to_4x4()
    place_sarc(build_gabled_lid_half("AG_SarcLidLeft", -0.73, -0.02, 0.22, mat_stone_l), extra_m=left_lid_m)
    # Relief cross head + left arm carved cleanly on left lid slab!
    CROSS_Z = LID_Z0 + 0.162  # cleanly proud of lid peak (0.145 + 0.017)
    place_sarc(add_weathered_block(
        "AG_CrossShaftL",
        Vector((-0.34, 0.0, CROSS_Z)),
        (0.56, 0.078, 0.036),
        mat_stone,
        bevel=0.008,
        wear=0.003,
        seed=275,
    ), extra_m=left_lid_m)
    place_sarc(add_weathered_block(
        "AG_CrossArm",
        Vector((-0.36, 0.0, CROSS_Z)),
        (0.088, 0.38, 0.036),
        mat_stone,
        bevel=0.008,
        wear=0.003,
        seed=276,
    ), extra_m=left_lid_m)
    # Central relief cross nimbus ring
    place_sarc(add_torus_ring(
        "AG_CrossNimbus",
        Vector((-0.36, 0.0, CROSS_Z + 0.004)),
        major_r=0.115,
        minor_r=0.018,
        mat=mat_stone,
        rot_mat3=None,
        major_segs=16,
        minor_segs=6,
    ), extra_m=left_lid_m)

    # Right lid half (cracked & shifted backward +0.10 and rotated +8 deg, exposing clean crypt slit!)
    right_lid_m = Matrix.Translation(Vector((0.05, 0.10, 0.0))) @ rot_deg(0, 0, 8.0).to_4x4()
    place_sarc(build_gabled_lid_half("AG_SarcLidRight", 0.03, 0.73, 0.22, mat_stone_l), extra_m=right_lid_m)
    # Lower half of relief cross shaft continuing onto the shifted right slab!
    place_sarc(add_weathered_block(
        "AG_CrossShaftR",
        Vector((0.32, 0.0, CROSS_Z)),
        (0.52, 0.072, 0.036),
        mat_stone,
        bevel=0.008,
        wear=0.003,
        seed=278,
    ), extra_m=right_lid_m)
    # Stepped cross base foot on right slab
    place_sarc(add_weathered_block(
        "AG_CrossFootR",
        Vector((0.56, 0.0, CROSS_Z)),
        (0.085, 0.20, 0.036),
        mat_stone,
        bevel=0.008,
        wear=0.003,
        seed=279,
    ), extra_m=right_lid_m)

    # ------------------------------------------------------------------
    # 3. Three Weathered Tilted Gothic Headstones & Occitan Wheel-Crosses
    # ------------------------------------------------------------------

    # Headstone A: Tall Gothic Pointed-Arch Headstone (Back-Left, angled cleanly open so front cross shows!)
    HS1_C = Vector((-0.98, 0.46, 0.08))
    HS1_M = Matrix.Translation(HS1_C) @ rot_deg(4.0, -7.0, 24.0).to_4x4()

    def build_gothic_headstone(name, width, depth, h_body, h_tip, mat_main, mat_inlay, m4):
        bm = bmesh.new()
        hw, hd = width * 0.5, depth * 0.5
        # Pointed Gothic lancet arch silhouette
        prof = [
            (-hw, 0.0),
            (-hw, h_body),
            (-hw * 0.72, h_body + (h_tip - h_body) * 0.52),
            (-hw * 0.34, h_body + (h_tip - h_body) * 0.86),
            (0.0, h_tip),
            (hw * 0.34, h_body + (h_tip - h_body) * 0.86),
            (hw * 0.72, h_body + (h_tip - h_body) * 0.52),
            (hw, h_body),
            (hw, 0.0),
        ]
        f_verts = [bm.verts.new(Vector((px, -hd, pz))) for (px, pz) in prof]
        b_verts = [bm.verts.new(Vector((px, hd, pz))) for (px, pz) in prof]
        bm.faces.new(f_verts)
        bm.faces.new(list(reversed(b_verts)))
        n = len(prof)
        for k in range(n):
            nk = (k + 1) % n
            bm.faces.new((f_verts[k], b_verts[k], b_verts[nk], f_verts[nk]))
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.014, segments=1, affect="EDGES", clamp_overlap=True)
        for v in bm.verts:
            v.co.x += _hash_noise(v.co.x * 5.0, v.co.y * 5.0, v.co.z * 3.0, 301) * 0.006
            v.co.z += _hash_noise(v.co.z * 4.0, v.co.x * 4.0, v.co.y * 4.0, 302) * 0.005
        bmesh.ops.transform(bm, matrix=m4, verts=bm.verts)
        objs.append(make_bmesh_obj(name, bm, mat_main, smooth=False))

        # Stepped stone footing plinth
        plinth = add_weathered_block(
            f"{name}_Plinth",
            Vector((0.0, 0.0, 0.06)),
            (width + 0.14, depth + 0.12, 0.12),
            mat_stone_d,
            bevel=0.012,
            wear=0.004,
            flat_bottom=True,
            seed=305,
        )
        for v in plinth.data.vertices:
            v.co = m4 @ v.co
        plinth.data.update()
        objs.append(plinth)

        # Raised Gothic relief cross tablet on front face
        for pn, pos, sz in [
            ("VBar", Vector((0.0, -hd - 0.014, h_body * 0.68)), (0.065, 0.026, 0.42)),
            ("HBar", Vector((0.0, -hd - 0.014, h_body * 0.80)), (0.24, 0.026, 0.062)),
        ]:
            part = add_weathered_block(f"{name}_{pn}", pos, sz, mat_inlay, bevel=0.006, wear=0.002, seed=308)
            for v in part.data.vertices:
                v.co = m4 @ v.co
            part.data.update()
            objs.append(part)

    build_gothic_headstone("AG_GothicHeadstone", 0.50, 0.15, 0.90, 1.32, mat_stone_l, mat_stone_d, HS1_M)

    # Headstone B: Tall Occitan / Cathar Wheel-Cross (Back-Right-Center, clear of shifted lid!)
    WC_C = Vector((0.32, 0.72, 0.07))
    WC_M = Matrix.Translation(WC_C) @ rot_deg(-3.0, 6.0, -10.0).to_4x4()

    def place_wc(obj):
        for v in obj.data.vertices:
            v.co = WC_M @ v.co
        obj.data.update()
        objs.append(obj)

    # Stepped pedestal base
    place_wc(add_weathered_block("AG_WC_Plinth", Vector((0.0, 0.0, 0.07)), (0.46, 0.34, 0.14), mat_stone_d, bevel=0.014, wear=0.005, flat_bottom=True, seed=320))
    # Tapered stone shaft (Z=0.14..1.04)
    bm_sh = bmesh.new()
    s0 = [bm_sh.verts.new(Vector((x, y, 0.12))) for (x, y) in [(-0.11, -0.075), (0.11, -0.075), (0.11, 0.075), (-0.11, 0.075)]]
    s1 = [bm_sh.verts.new(Vector((x, y, 1.06))) for (x, y) in [(-0.075, -0.058), (0.075, -0.058), (0.075, 0.058), (-0.075, 0.058)]]
    for k in range(4):
        nk = (k + 1) % 4
        bm_sh.faces.new((s0[k], s0[nk], s1[nk], s1[k]))
    bm_sh.faces.new(list(reversed(s0)))
    bm_sh.faces.new(s1)
    bmesh.ops.bevel(bm_sh, geom=list(bm_sh.edges), offset=0.010, segments=1, affect="EDGES", clamp_overlap=True)
    place_wc(make_bmesh_obj("AG_WC_Shaft", bm_sh, mat_stone, smooth=False))

    # Occitan Wheel-Cross Head centered at Z=1.18 (top reaches ~1.48 + 0.07 = 1.55!)
    WC_Z = 1.18
    # Sculpted stone wheel halo ring (rotated upright in XZ plane!)
    place_wc(add_torus_ring(
        "AG_WC_Wheel",
        Vector((0.0, 0.0, WC_Z)),
        major_r=0.22,
        minor_r=0.042,
        mat=mat_stone_l,
        rot_mat3=rot_deg(90, 0, 0),
        major_segs=18,
        minor_segs=8,
    ))
    # Flared cross arms (vertical + horizontal) piercing through the wheel
    place_wc(add_weathered_block("AG_WC_VertArm", Vector((0.0, 0.0, WC_Z + 0.02)), (0.12, 0.11, 0.56), mat_stone_l, bevel=0.012, wear=0.004, seed=322))
    place_wc(add_weathered_block("AG_WC_HorizArm", Vector((0.0, 0.0, WC_Z)), (0.56, 0.11, 0.12), mat_stone_l, bevel=0.012, wear=0.004, seed=323))
    # Flared Occitan arm end caps & carved central boss
    for bi, (bx, bz, sw, sh) in enumerate([
        (-0.27, WC_Z, 0.055, 0.165),
        (0.27, WC_Z, 0.055, 0.165),
        (0.0, WC_Z + 0.28, 0.165, 0.055),
    ]):
        place_wc(add_weathered_block(f"AG_WC_Flare_{bi}", Vector((bx, 0.0, bz)), (sw, 0.118, sh), mat_stone, bevel=0.008, wear=0.003, seed=325 + bi))
    place_wc(add_sphere_part("AG_WC_Boss", Vector((0.0, -0.056, WC_Z)), 0.058, mat_stone_d, segs=10, rings=7, scale_vec=(1.0, 0.55, 1.0)))
    place_wc(add_sphere_part("AG_WC_BossB", Vector((0.0, 0.056, WC_Z)), 0.058, mat_stone_d, segs=10, rings=7, scale_vec=(1.0, 0.55, 1.0)))

    # Headstone C: Weathered Crooked Romanesque Abbey Headstone (Back-Right, clean breathing room from fence!)
    HS3_C = Vector((0.96, 0.40, 0.07))
    HS3_M = Matrix.Translation(HS3_C) @ rot_deg(5.0, -10.0, -26.0).to_4x4()
    bm_hs3 = bmesh.new()
    prof3 = [
        (-0.21, 0.0),
        (-0.21, 0.64),
        (-0.15, 0.66),
        (-0.14, 0.80),
        (-0.07, 0.90),
        (0.04, 0.91),
        (0.13, 0.82),  # weathered chipped shoulder on right!
        (0.17, 0.66),
        (0.21, 0.62),
        (0.21, 0.0),
    ]
    f3 = [bm_hs3.verts.new(Vector((px, -0.068, pz))) for (px, pz) in prof3]
    b3 = [bm_hs3.verts.new(Vector((px, 0.068, pz))) for (px, pz) in prof3]
    bm_hs3.faces.new(f3)
    bm_hs3.faces.new(list(reversed(b3)))
    for k in range(len(prof3)):
        nk = (k + 1) % len(prof3)
        bm_hs3.faces.new((f3[k], b3[k], b3[nk], f3[nk]))
    bmesh.ops.bevel(bm_hs3, geom=list(bm_hs3.edges), offset=0.011, segments=1, affect="EDGES", clamp_overlap=True)
    bmesh.ops.transform(bm_hs3, matrix=HS3_M, verts=bm_hs3.verts)
    objs.append(make_bmesh_obj("AG_SmallHeadstone", bm_hs3, mat_stone_d, smooth=False))

    # ------------------------------------------------------------------
    # 4. Broken Wrought-Iron Cemetery Fence Stub (Front-Right Corner!)
    # ------------------------------------------------------------------
    FENCE_C = Vector((0.96, -0.58, 0.06))
    FENCE_M = Matrix.Translation(FENCE_C) @ rot_deg(0, 0, 26.0).to_4x4()

    def place_fence(obj):
        for v in obj.data.vertices:
            v.co = FENCE_M @ v.co
        obj.data.update()
        objs.append(obj)

    # Carved stone corner pier + weathered cap finial
    place_fence(add_weathered_block("AG_FencePier", Vector((0.20, 0.0, 0.34)), (0.24, 0.24, 0.68), mat_stone, bevel=0.014, wear=0.006, flat_bottom=True, seed=340))
    place_fence(add_weathered_block("AG_FenceCap", Vector((0.20, 0.0, 0.70)), (0.29, 0.29, 0.075), mat_stone_l, bevel=0.012, wear=0.004, seed=341))
    place_fence(add_sphere_part("AG_FenceFinial", Vector((0.20, 0.0, 0.79)), 0.075, mat_stone_l, segs=8, rings=6, scale_vec=(0.95, 0.95, 1.35)))
    # Low mossy stone dwarf curb extending left from pier
    place_fence(add_weathered_block("AG_FenceCurb", Vector((-0.18, 0.0, 0.11)), (0.56, 0.16, 0.22), mat_stone_d, bevel=0.012, wear=0.005, flat_bottom=True, seed=342))

    # Horizontal wrought-iron rails (snapped/broken at left end!)
    place_fence(add_weathered_block("AG_IronRailBot", Vector((-0.14, 0.0, 0.29)), (0.48, 0.028, 0.028), mat_iron, bevel=0.004, wear=0.001, seed=345))
    place_fence(add_weathered_block("AG_IronRailTop", Vector((-0.11, 0.0, 0.64)), (0.42, 0.028, 0.028), mat_iron, rot_mat3=rot_deg(0, 6.0, 0), bevel=0.004, wear=0.001, seed=346))

    # 5 Wrought-iron spear-tipped pickets (2 bent/snapped dramatically!)
    picket_specs = [
        (0.02, 0.66, 0.0, 0.0, True),
        (-0.09, 0.65, 3.0, -4.0, True),
        (-0.20, 0.62, -6.0, 12.0, True),
        (-0.31, 0.44, 14.0, -18.0, False),  # snapped halfway!
        (-0.41, 0.30, -10.0, 24.0, False),  # snapped stub!
    ]
    for pi, (px, ph, rx, ry, has_spear) in enumerate(picket_specs):
        pm = rot_deg(rx, ry, 0)
        place_fence(add_faceted_cylinder(
            f"AG_Picket_{pi}",
            Vector((px, 0.0, 0.21 + ph * 0.5)),
            0.013, 0.012, ph,
            pm,
            mat_iron,
            segs=6,
            bevel=0.002,
        ))
        if has_spear:
            # Spear finial tip
            tip_pos = Vector((px, 0.0, 0.21 + ph + 0.055))
            place_fence(add_faceted_cylinder(
                f"AG_Spear_{pi}",
                tip_pos,
                0.024, 0.002, 0.11,
                pm,
                mat_iron,
                segs=4,
                bevel=0.002,
            ))

    # ------------------------------------------------------------------
    # 5. Three Tiny Glowing Wax Vigil Candles (mobile_mat_type=3)
    # ------------------------------------------------------------------
    # Candle 1 & 2 nestled together on the front-left sarcophagus plinth corner
    add_vigil_candle(objs, "AG_Candle_0", Vector((-0.82, -0.45, 0.225)), 0.026, 0.145, mat_wax, mat_wick, mat_flame, mat_flame_core)
    add_vigil_candle(objs, "AG_Candle_1", Vector((-0.74, -0.49, 0.225)), 0.022, 0.095, mat_wax, mat_wick, mat_flame, mat_flame_core)
    # Candle 3 resting cleanly on the front-left flat shoulder of the left sarcophagus lid slab (clear of cross!)
    add_vigil_candle(objs, "AG_Candle_2", Vector((-0.79, -0.22, 1.015)), 0.025, 0.130, mat_wax, mat_wick, mat_flame, mat_flame_core)

    # ------------------------------------------------------------------
    # 6. Creeping Cemetery Moss Pads & Solid Grass Tufts
    # ------------------------------------------------------------------
    moss_specs = [
        (Vector((-0.94, 0.44, 0.12)), (0.20, 0.15, 0.042), rot_deg(4, -5, 18), mat_moss),
        (Vector((0.28, 0.50, 0.12)), (0.22, 0.16, 0.044), rot_deg(-3, 5, -22), mat_moss_l),
        (Vector((0.92, 0.10, 0.11)), (0.18, 0.15, 0.040), rot_deg(3, 6, 35), mat_moss),
        (Vector((-0.78, 0.18, 0.88)), (0.15, 0.11, 0.036), rot_deg(6, -8, 12), mat_moss_l),  # creeping onto sarcophagus lid!
        (Vector((0.68, -0.44, 0.10)), (0.18, 0.14, 0.038), rot_deg(4, 5, -14), mat_moss),
        (Vector((-0.56, -0.78, 0.07)), (0.22, 0.14, 0.036), rot_deg(5, -3, 8), mat_moss_l),
        (Vector((0.22, -0.78, 0.07)), (0.20, 0.14, 0.034), rot_deg(4, 4, -18), mat_moss),
        (Vector((-1.12, -0.32, 0.06)), (0.16, 0.18, 0.036), rot_deg(2, -6, 10), mat_moss),
    ]
    for mi, (mc, mr, mrot, mmat) in enumerate(moss_specs):
        objs.append(add_moss_cushion(f"AG_Moss_{mi}", mc, mr, mmat, rot_mat3=mrot, seed=400 + mi))

    tuft_pts = [
        (-1.14, -0.58, 0.04), (-0.72, -0.82, 0.05), (0.48, -0.80, 0.05),
        (1.12, -0.22, 0.05), (1.10, 0.48, 0.05), (0.64, 0.78, 0.06),
        (-0.26, 0.82, 0.06), (-1.12, 0.62, 0.05), (-0.54, 0.42, 0.09),
    ]
    for ti, (tx, ty, tz) in enumerate(tuft_pts):
        objs.append(add_solid_grass_tuft(
            f"AG_Grass_{ti}",
            Vector((tx, ty, tz)),
            mat_grass if ti % 2 == 0 else mat_moss_l,
            blades=6 + (ti % 2),
            height=0.14 + (ti % 3) * 0.025,
            spread=0.085,
            blade_w=0.016,
            seed=450 + ti,
        ))

    export_and_verify_terrain("terrain_abbey_graves", objs, mobile_target_tris=9000)


# ===========================================================================
# 3. TERRAIN_MINE_CART_CRYSTALS — Roman Ore Minecart & Silver-Vein Crystals (~2.6x1.8, H~1.65)
# ===========================================================================

def build_terrain_mine_cart_crystals():
    clear_scene()
    objs = []

    # Cool subterranean karst cavern slate, weathered mine timber, forged iron, gleaming silver ore
    mat_cavern = make_pbr_mat("MC_CavernRock", "#4c5059", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_cavern_l = make_pbr_mat("MC_CavernLight", "#60656f", metallic=0.02, roughness=0.84, mobile_mat_type=0)
    mat_cavern_d = make_pbr_mat("MC_CavernDark", "#3a3e46", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_gravel = make_pbr_mat("MC_Gravel", "#464544", metallic=0.0, roughness=0.90, mobile_mat_type=0)

    mat_tie_wood = make_pbr_mat("MC_TieWood", "#4b3623", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_cart_wood = make_pbr_mat("MC_CartWood", "#694628", metallic=0.0, roughness=0.80, mobile_mat_type=0)
    mat_cart_wood_d = make_pbr_mat("MC_CartWoodD", "#53351d", metallic=0.0, roughness=0.83, mobile_mat_type=0)
    mat_cart_wood_l = make_pbr_mat("MC_CartWoodL", "#7c5533", metallic=0.0, roughness=0.78, mobile_mat_type=0)

    mat_iron = make_pbr_mat("MC_Iron", "#2f333b", metallic=0.84, roughness=0.40, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("MC_IronRail", "#4c525e", metallic=0.88, roughness=0.30, mobile_mat_type=1)
    mat_silver = make_pbr_mat("MC_SilverOre", "#e8f0f8", metallic=0.74, roughness=0.22, mobile_mat_type=1)
    mat_brass = make_pbr_mat("MC_Brass", "#c89938", metallic=0.86, roughness=0.28, mobile_mat_type=1)

    # Luminous pale-cyan / silver karst mineral crystals (#67e8f9, mobile_mat_type=3 — rich cyan saturation under AgX!)
    mat_crys_cyan = make_pbr_mat(
        "MC_CrystalCyan",
        "#22d3ee",
        metallic=0.05,
        roughness=0.16,
        emission_hex="#22d3ee",
        emission_strength=1.45,
        mobile_mat_type=3,
    )
    mat_crys_ice = make_pbr_mat(
        "MC_CrystalIce",
        "#67e8f9",
        metallic=0.08,
        roughness=0.14,
        emission_hex="#67e8f9",
        emission_strength=1.15,
        mobile_mat_type=3,
    )
    # Warm glowing miner's brass lantern glass
    mat_lantern_glow = make_pbr_mat(
        "MC_LanternGlow",
        "#fbbf24",
        metallic=0.0,
        roughness=0.16,
        emission_hex="#f59e0b",
        emission_strength=2.8,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Cavern Rock Strip Base (~2.56 x 1.76, Z=0..0.13)
    # ------------------------------------------------------------------
    bm_base = bmesh.new()
    m_rings = 5
    m_segs = 32
    m_grid = []
    for ir in range(m_rings):
        tr = ir / float(m_rings - 1)
        sr = 1.0 - tr * 0.78
        zb = 0.0 if ir == 0 else (0.115 * (tr ** 0.55))
        ring = []
        for k in range(m_segs):
            a = 2.0 * math.pi * k / m_segs
            ca, sa = math.cos(a), math.sin(a)
            p_exp = 0.70
            scx = math.copysign(abs(ca) ** p_exp, ca)
            scy = math.copysign(abs(sa) ** p_exp, sa)
            lobe = 1.0 + 0.045 * math.sin(a * 4.0 + 0.4) + 0.025 * math.cos(a * 7.0)
            px = scx * 1.27 * sr * lobe
            py = scy * 0.87 * sr * lobe
            pz = 0.0 if ir == 0 else (zb + 0.015 * _hash_noise(px * 2.5, py * 2.5, 1.0, 501))
            ring.append(bm_base.verts.new(Vector((px, py, max(0.0, pz)))))
        m_grid.append(ring)
    for ir in range(m_rings - 1):
        ra, rb = m_grid[ir], m_grid[ir + 1]
        for k in range(m_segs):
            nk = (k + 1) % m_segs
            bm_base.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    v_t = bm_base.verts.new(Vector((0.0, 0.0, 0.118)))
    v_b = bm_base.verts.new(Vector((0.0, 0.0, 0.0)))
    for k in range(m_segs):
        nk = (k + 1) % m_segs
        bm_base.faces.new((m_grid[-1][k], m_grid[-1][nk], v_t))
        bm_base.faces.new((m_grid[0][nk], m_grid[0][k], v_b))
    objs.append(make_bmesh_obj("MC_CavernBase", bm_base, mat_gravel, smooth=False))

    # Flanking Cavern Rock Outcrops (rear-left crystal host, rear-right crystal host, front-right lantern boulder!)
    rock_specs = [
        # Rear-left primary crystal crag
        ("MC_CragL1", Vector((-0.88, 0.48, 0.24)), (0.38, 0.30, 0.26), rot_deg(6, -12, 20), mat_cavern_d, 510),
        ("MC_CragL2", Vector((-0.56, 0.58, 0.18)), (0.28, 0.24, 0.18), rot_deg(-5, 8, -15), mat_cavern, 511),
        ("MC_CragL3", Vector((-1.06, 0.28, 0.14)), (0.22, 0.20, 0.15), rot_deg(8, -6, 35), mat_cavern_l, 512),
        # Rear-right secondary crystal crag
        ("MC_CragR1", Vector((0.78, 0.48, 0.20)), (0.34, 0.28, 0.22), rot_deg(-4, 10, -24), mat_cavern, 515),
        ("MC_CragR2", Vector((1.02, 0.34, 0.14)), (0.22, 0.20, 0.15), rot_deg(5, 8, 12), mat_cavern_d, 516),
        # Front-left low scree boulders
        ("MC_ScreeFL", Vector((-0.96, -0.58, 0.12)), (0.24, 0.19, 0.13), rot_deg(4, -5, 18), mat_cavern_d, 518),
        ("MC_ScreeFM", Vector((-0.24, -0.66, 0.09)), (0.18, 0.14, 0.09), rot_deg(-3, 6, -30), mat_cavern_l, 519),
    ]
    for rname, rc, rr, rrot, rmat, rseed in rock_specs:
        objs.append(add_sculpted_rock(rname, rc, rr, rmat, rot_mat3=rrot, seed=rseed, subdivs=2, flat_bottom_z=0.02))

    # Flat-topped Front-Right Boulder Pedestal for Miner's Lantern (top flat at Z=0.34!)
    LANTERN_ROCK_C = Vector((0.88, -0.52, 0.18))
    bm_lr = bmesh.new()
    bmesh.ops.create_icosphere(bm_lr, subdivisions=2, radius=1.0)
    for v in bm_lr.verts:
        p = v.co.copy()
        nv = _hash_noise(p.x * 2.1, p.y * 2.1, p.z * 2.1, 525)
        p *= (1.0 + 0.14 * nv)
        wx = LANTERN_ROCK_C.x + p.x * 0.27
        wy = LANTERN_ROCK_C.y + p.y * 0.22
        wz = LANTERN_ROCK_C.z + p.z * 0.19
        if wz > 0.34:
            wz = 0.34
        if wz < 0.02:
            wz = 0.02
        v.co = Vector((wx, wy, wz))
    objs.append(make_bmesh_obj("MC_LanternRock", bm_lr, mat_cavern_l, smooth=False))

    # ------------------------------------------------------------------
    # 2. Wooden Railway Ties & Twin Forged-Iron Rails
    # ------------------------------------------------------------------
    TRACK_Y = -0.10
    RAIL_GAUGE = 0.56  # rails at Y = TRACK_Y +- 0.28 -> -0.38 and +0.18
    TIE_TOP_Z = 0.145
    RAIL_TOP_Z = 0.215

    # 9 Individual beveled wooden railway ties
    for ti in range(9):
        tx = -1.08 + ti * 0.27
        yaw_j = ((ti % 3) - 1) * 1.4
        objs.append(add_weathered_block(
            f"MC_RailTie_{ti}",
            Vector((tx, TRACK_Y + ((ti % 2) - 0.5) * 0.012, TIE_TOP_Z - 0.032)),
            (0.115, 0.84, 0.064),
            mat_tie_wood if ti % 2 == 0 else mat_cart_wood_d,
            rot_mat3=rot_deg(0, 0, yaw_j),
            bevel=0.008,
            wear=0.004,
            flat_top=True,
            seed=540 + ti,
        ))

    # Twin Forged-Iron Rails (foot flange + rail head!)
    for r_lbl, ry_off in [("F", -RAIL_GAUGE * 0.5), ("B", RAIL_GAUGE * 0.5)]:
        ry = TRACK_Y + ry_off
        # Bottom rail foot flange
        objs.append(add_weathered_block(
            f"MC_RailFoot_{r_lbl}",
            Vector((0.0, ry, TIE_TOP_Z + 0.012)),
            (2.38, 0.056, 0.022),
            mat_iron,
            bevel=0.003,
            wear=0.001,
            seed=550,
        ))
        # Upper rail head
        objs.append(add_weathered_block(
            f"MC_RailHead_{r_lbl}",
            Vector((0.0, ry, RAIL_TOP_Z - 0.024)),
            (2.38, 0.032, 0.052),
            mat_iron_l,
            bevel=0.005,
            wear=0.001,
            seed=551,
        ))
        # Forged iron rail tie-spikes along every other tie
        for ti in range(0, 9, 2):
            tx = -1.08 + ti * 0.27
            objs.append(add_weathered_block(
                f"MC_Spike_{r_lbl}_{ti}",
                Vector((tx, ry + (0.036 if ry_off > 0 else -0.036), TIE_TOP_Z + 0.018)),
                (0.022, 0.020, 0.028),
                mat_iron,
                bevel=0.003,
                wear=0.0,
                seed=555,
            ))

    # Timber End-Stop Bumper Block at right track end (X = +1.08)
    objs.append(add_weathered_block(
        "MC_TrackStopBeam",
        Vector((1.08, TRACK_Y, RAIL_TOP_Z + 0.055)),
        (0.11, 0.78, 0.11),
        mat_tie_wood,
        bevel=0.010,
        wear=0.004,
        seed=560,
    ))

    # ------------------------------------------------------------------
    # 3. Trapezoidal Wooden Iron-Banded Minecart with 4 Flanged Wheels
    # ------------------------------------------------------------------
    CART_X = -0.10
    CART_Y = TRACK_Y
    WHEEL_R = 0.132
    AXLE_Z = RAIL_TOP_Z + WHEEL_R  # 0.347 — wheel treads rest directly on rails!

    # Twin Iron Axles & 4 Flanged Cast-Iron Wheels
    for ai, ax_off in enumerate([-0.34, 0.34]):
        ax_x = CART_X + ax_off
        objs.append(add_faceted_cylinder(
            f"MC_Axle_{ai}",
            Vector((ax_x, CART_Y, AXLE_Z)),
            0.028, 0.028, RAIL_GAUGE + 0.14,
            rot_deg(90, 0, 0),
            mat_iron,
            segs=10,
            bevel=0.004,
        ))
        for wi, wy_s in enumerate([-1.0, 1.0]):
            wy = CART_Y + wy_s * (RAIL_GAUGE * 0.5)
            # Outer wheel tread
            objs.append(add_faceted_cylinder(
                f"MC_WheelTread_{ai}_{wi}",
                Vector((ax_x, wy, AXLE_Z)),
                WHEEL_R, WHEEL_R, 0.052,
                rot_deg(90, 0, 0),
                mat_iron,
                segs=16,
                bevel=0.006,
                smooth=True,
            ))
            # Inner wider rail flange hugging inside of rail!
            objs.append(add_faceted_cylinder(
                f"MC_WheelFlange_{ai}_{wi}",
                Vector((ax_x, wy - wy_s * 0.032, AXLE_Z)),
                WHEEL_R + 0.028, WHEEL_R + 0.028, 0.018,
                rot_deg(90, 0, 0),
                mat_iron_l,
                segs=16,
                bevel=0.004,
                smooth=True,
            ))
            # Protruding cast-iron wheel hub cap
            objs.append(add_faceted_cylinder(
                f"MC_WheelHub_{ai}_{wi}",
                Vector((ax_x, wy + wy_s * 0.034, AXLE_Z)),
                0.044, 0.038, 0.032,
                rot_deg(90, 0, 0),
                mat_iron_l,
                segs=10,
                bevel=0.005,
            ))
            # 2 crossed cast-iron wheel spokes on outer wheel face
            for spi in range(2):
                objs.append(add_weathered_block(
                    f"MC_WheelSpoke_{ai}_{wi}_{spi}",
                    Vector((ax_x, wy + wy_s * 0.028, AXLE_Z)),
                    (WHEEL_R * 1.65, 0.016, 0.026),
                    mat_iron_l,
                    rot_mat3=rot_deg(0, spi * 90.0 + ai * 22.0, 0),
                    bevel=0.003,
                    wear=0.0,
                    seed=570,
                ))

    # Heavy Timber Undercarriage Chassis Beams
    CHASSIS_Z = AXLE_Z + 0.045  # 0.392
    for bi, by_s in enumerate([-1.0, 1.0]):
        objs.append(add_weathered_block(
            f"MC_ChassisBeam_{bi}",
            Vector((CART_X, CART_Y + by_s * 0.21, CHASSIS_Z)),
            (1.10, 0.075, 0.075),
            mat_tie_wood,
            bevel=0.008,
            wear=0.003,
            seed=580 + bi,
        ))
    # Cross-beams & front/rear iron coupling rings
    for ci, cx_off in enumerate([-0.46, 0.0, 0.46]):
        objs.append(add_weathered_block(
            f"MC_ChassisCross_{ci}",
            Vector((CART_X + cx_off, CART_Y, CHASSIS_Z)),
            (0.085, 0.56, 0.070),
            mat_tie_wood,
            bevel=0.007,
            wear=0.003,
            seed=584 + ci,
        ))
    for si, sx_s in enumerate([-1.0, 1.0]):
        objs.append(add_torus_ring(
            f"MC_Coupling_{si}",
            Vector((CART_X + sx_s * 0.57, CART_Y, CHASSIS_Z)),
            major_r=0.046,
            minor_r=0.012,
            mat=mat_iron_l,
            rot_mat3=rot_deg(12, 0, 0),
            major_segs=12,
            minor_segs=6,
        ))

    # Trapezoidal Wooden Minecart Tub (Z=0.42..0.94, flared outward!)
    TUB_Z0 = CHASSIS_Z + 0.032  # 0.424
    TUB_Z1 = TUB_Z0 + 0.50      # 0.924
    BOT_HX, BOT_HY = 0.47, 0.25
    TOP_HX, TOP_HY = 0.59, 0.38
    WALL_T = 0.048

    # Build 4 sloped planked trapezoidal sides (3 planks stacked per side!)
    wood_cycle = [mat_cart_wood, mat_cart_wood_d, mat_cart_wood_l]
    for pi in range(3):
        t0 = pi / 3.0
        t1 = (pi + 1) / 3.0
        z0 = TUB_Z0 + (TUB_Z1 - TUB_Z0) * t0 + 0.003
        z1 = TUB_Z0 + (TUB_Z1 - TUB_Z0) * t1 - 0.003
        hx0 = BOT_HX + (TOP_HX - BOT_HX) * t0
        hx1 = BOT_HX + (TOP_HX - BOT_HX) * t1
        hy0 = BOT_HY + (TOP_HY - BOT_HY) * t0
        hy1 = BOT_HY + (TOP_HY - BOT_HY) * t1

        # Front (-Y) and Back (+Y) trapezoidal planks
        for lbl, sgn in [("F", -1.0), ("B", 1.0)]:
            bm_p = bmesh.new()
            v_out = [
                bm_p.verts.new(Vector((CART_X - hx0, CART_Y + sgn * hy0, z0))),
                bm_p.verts.new(Vector((CART_X + hx0, CART_Y + sgn * hy0, z0))),
                bm_p.verts.new(Vector((CART_X + hx1, CART_Y + sgn * hy1, z1))),
                bm_p.verts.new(Vector((CART_X - hx1, CART_Y + sgn * hy1, z1))),
            ]
            v_in = [
                bm_p.verts.new(Vector((CART_X - hx0 + WALL_T, CART_Y + sgn * (hy0 - WALL_T), z0))),
                bm_p.verts.new(Vector((CART_X + hx0 - WALL_T, CART_Y + sgn * (hy0 - WALL_T), z0))),
                bm_p.verts.new(Vector((CART_X + hx1 - WALL_T, CART_Y + sgn * (hy1 - WALL_T), z1))),
                bm_p.verts.new(Vector((CART_X - hx1 + WALL_T, CART_Y + sgn * (hy1 - WALL_T), z1))),
            ]
            bm_p.faces.new(v_out if sgn < 0 else list(reversed(v_out)))
            bm_p.faces.new(list(reversed(v_in)) if sgn < 0 else v_in)
            for k in range(4):
                nk = (k + 1) % 4
                bm_p.faces.new((v_out[k], v_out[nk], v_in[nk], v_in[k]))
            bmesh.ops.bevel(bm_p, geom=list(bm_p.edges), offset=0.005, segments=1, affect="EDGES", clamp_overlap=True)
            objs.append(make_bmesh_obj(f"MC_SidePlank_{lbl}_{pi}", bm_p, wood_cycle[(pi + (1 if sgn > 0 else 0)) % 3], smooth=False))

        # Left (-X) and Right (+X) trapezoidal end planks
        for lbl, sgn in [("L", -1.0), ("R", 1.0)]:
            bm_p = bmesh.new()
            v_out = [
                bm_p.verts.new(Vector((CART_X + sgn * hx0, CART_Y - hy0, z0))),
                bm_p.verts.new(Vector((CART_X + sgn * hx0, CART_Y + hy0, z0))),
                bm_p.verts.new(Vector((CART_X + sgn * hx1, CART_Y + hy1, z1))),
                bm_p.verts.new(Vector((CART_X + sgn * hx1, CART_Y - hy1, z1))),
            ]
            v_in = [
                bm_p.verts.new(Vector((CART_X + sgn * (hx0 - WALL_T), CART_Y - hy0 + WALL_T, z0))),
                bm_p.verts.new(Vector((CART_X + sgn * (hx0 - WALL_T), CART_Y + hy0 - WALL_T, z0))),
                bm_p.verts.new(Vector((CART_X + sgn * (hx1 - WALL_T), CART_Y + hy1 - WALL_T, z1))),
                bm_p.verts.new(Vector((CART_X + sgn * (hx1 - WALL_T), CART_Y - hy1 + WALL_T, z1))),
            ]
            bm_p.faces.new(v_out if sgn > 0 else list(reversed(v_out)))
            bm_p.faces.new(list(reversed(v_in)) if sgn > 0 else v_in)
            for k in range(4):
                nk = (k + 1) % 4
                bm_p.faces.new((v_out[k], v_out[nk], v_in[nk], v_in[k]))
            bmesh.ops.bevel(bm_p, geom=list(bm_p.edges), offset=0.005, segments=1, affect="EDGES", clamp_overlap=True)
            objs.append(make_bmesh_obj(f"MC_EndPlank_{lbl}_{pi}", bm_p, wood_cycle[(pi + 2) % 3], smooth=False))

    # Solid bottom floor inside cart
    objs.append(add_weathered_block(
        "MC_TubFloor",
        Vector((CART_X, CART_Y, TUB_Z0 + 0.025)),
        (BOT_HX * 1.9, BOT_HY * 1.9, 0.05),
        mat_cart_wood_d,
        bevel=0.005,
        wear=0.002,
        seed=590,
    ))

    # Heavy Forged-Iron Rim Collar around top of trapezoidal tub + Sloped Iron Reinforcement Ribs!
    RIM_TH = 0.042
    for lbl, sgn in [("F", -1.0), ("B", 1.0)]:
        objs.append(add_weathered_block(
            f"MC_TubIronRim_{lbl}",
            Vector((CART_X, CART_Y + sgn * (TOP_HY + 0.008), TUB_Z1 - 0.012)),
            (TOP_HX * 2.0 + 0.05, 0.036, RIM_TH),
            mat_iron,
            bevel=0.005,
            wear=0.001,
            seed=595,
        ))
    for lbl, sgn in [("L", -1.0), ("R", 1.0)]:
        objs.append(add_weathered_block(
            f"MC_TubIronRim_{lbl}",
            Vector((CART_X + sgn * (TOP_HX + 0.008), CART_Y, TUB_Z1 - 0.012)),
            (0.036, TOP_HY * 2.0 + 0.05, RIM_TH),
            mat_iron,
            bevel=0.005,
            wear=0.001,
            seed=596,
        ))

    # Sloped forged-iron side strapping ribs (3 per side) + corner iron edge straps
    side_tilt_deg = math.degrees(math.atan2(TOP_HY - BOT_HY, TUB_Z1 - TUB_Z0))  # ~14.5 deg
    rib_len = math.hypot(TOP_HY - BOT_HY, TUB_Z1 - TUB_Z0) + 0.02
    for lbl, sgn in [("F", -1.0), ("B", 1.0)]:
        for ri, rx_off in enumerate([-0.46, 0.0, 0.46]):
            mid_y = CART_Y + sgn * (0.5 * (BOT_HY + TOP_HY) + 0.014)
            mid_z = 0.5 * (TUB_Z0 + TUB_Z1)
            objs.append(add_weathered_block(
                f"MC_IronRib_{lbl}_{ri}",
                Vector((CART_X + rx_off, mid_y, mid_z)),
                (0.052, 0.022, rib_len),
                mat_iron,
                rot_mat3=rot_deg(-sgn * side_tilt_deg, 0, 0),
                bevel=0.004,
                wear=0.001,
                seed=600 + ri,
            ))
            # Rivets on iron ribs
            for rvi, rz_f in enumerate([0.22, 0.50, 0.78]):
                ry_r = CART_Y + sgn * (BOT_HY + (TOP_HY - BOT_HY) * rz_f + 0.027)
                rz_r = TUB_Z0 + (TUB_Z1 - TUB_Z0) * rz_f
                objs.append(add_sphere_part(
                    f"MC_CartRivet_{lbl}_{ri}_{rvi}",
                    Vector((CART_X + rx_off, ry_r, rz_r)),
                    0.012,
                    mat_iron_l,
                    segs=6,
                    rings=4,
                ))

    # ------------------------------------------------------------------
    # 4. Overflowing Rough Dark Rock & Gleaming Silver Ore Chunks inside Cart!
    # ------------------------------------------------------------------
    # Core dark rock heap filling the cart cleanly above rim
    bm_heap = bmesh.new()
    bmesh.ops.create_icosphere(bm_heap, subdivisions=2, radius=1.0)
    for v in bm_heap.verts:
        p = v.co.copy()
        nv = _hash_noise(p.x * 2.5, p.y * 2.5, p.z * 2.5, 620)
        p *= (1.0 + 0.16 * nv)
        px = CART_X + p.x * 0.54
        py = CART_Y + p.y * 0.34
        pz = TUB_Z1 - 0.06 + (p.z * 0.24 if p.z > 0 else p.z * 0.16)
        v.co = Vector((px, py, pz))
    objs.append(make_bmesh_obj("MC_OreHeapCore", bm_heap, mat_cavern_d, smooth=False))

    # Individual chunky rough host rocks + gleaming faceted silver ore chunks overflowing ENTIRE rim!
    ore_chunks = [
        # (dx, dy, dz_above_rim, radii, is_silver, seed)
        (-0.36, -0.14, 0.11, (0.15, 0.12, 0.11), False, 630),
        (-0.14, 0.13, 0.18, (0.16, 0.13, 0.13), False, 631),
        (0.18, -0.11, 0.15, (0.16, 0.12, 0.12), False, 632),
        (0.36, 0.08, 0.11, (0.14, 0.12, 0.11), False, 633),
        (0.02, -0.02, 0.22, (0.17, 0.14, 0.13), False, 634),
        (-0.22, -0.19, 0.09, (0.14, 0.11, 0.10), False, 635),
        (0.04, -0.20, 0.11, (0.14, 0.11, 0.10), False, 636),
        (0.28, -0.18, 0.09, (0.13, 0.10, 0.10), False, 637),
        (-0.34, 0.15, 0.12, (0.14, 0.11, 0.10), False, 638),
        # Gleaming metallic silver-vein ore chunks crowning both front & back of the heap!
        (-0.26, -0.15, 0.18, (0.115, 0.095, 0.098), True, 640),
        (-0.04, -0.16, 0.22, (0.125, 0.100, 0.105), True, 641),
        (0.14, 0.11, 0.23, (0.115, 0.095, 0.098), True, 642),
        (0.30, -0.12, 0.17, (0.105, 0.090, 0.092), True, 643),
        (-0.38, 0.08, 0.15, (0.098, 0.085, 0.088), True, 644),
        (0.04, 0.05, 0.28, (0.115, 0.100, 0.102), True, 645),
        (-0.18, 0.04, 0.25, (0.100, 0.088, 0.092), True, 646),
        (0.24, -0.01, 0.21, (0.102, 0.086, 0.090), True, 647),
        (-0.12, -0.22, 0.14, (0.092, 0.078, 0.080), True, 648),
        (0.16, -0.20, 0.14, (0.090, 0.078, 0.082), True, 649),
    ]
    for ci, (dx, dy, dz, rads, is_silv, cseed) in enumerate(ore_chunks):
        objs.append(add_sculpted_rock(
            f"MC_OreChunk_{ci}",
            Vector((CART_X + dx, CART_Y + dy, TUB_Z1 + dz)),
            rads,
            mat_silver if is_silv else mat_cavern,
            rot_mat3=rot_deg((ci * 23) % 40 - 20, (ci * 37) % 40 - 20, ci * 41),
            seed=cseed,
            subdivs=1,
            chiseled=0.24,
        ))

    # 2 Small glowing pale-cyan crystal shards nestled right inside the ore cart load!
    objs.append(add_hex_crystal("MC_CartCrystal_0", Vector((CART_X - 0.08, CART_Y + 0.04, TUB_Z1 + 0.18)), Vector((-0.25, 0.15, 1.0)), 0.24, 0.042, mat_crys_cyan, seed=650))
    objs.append(add_hex_crystal("MC_CartCrystal_1", Vector((CART_X + 0.16, CART_Y - 0.04, TUB_Z1 + 0.16)), Vector((0.30, -0.18, 1.0)), 0.20, 0.036, mat_crys_ice, seed=651))

    # A couple of spilled silver ore nuggets resting on the cavern floor next to the rails
    for si, (sx, sy) in enumerate([(-0.48, -0.58), (0.34, -0.56), (0.18, 0.42)]):
        objs.append(add_sculpted_rock(
            f"MC_SpilledSilver_{si}",
            Vector((sx, sy, 0.125)),
            (0.068, 0.056, 0.048),
            mat_silver,
            seed=655 + si,
            subdivs=1,
            flat_bottom_z=0.09,
        ))

    # ------------------------------------------------------------------
    # 5. Dramatic Jagged Glowing Pale-Cyan / Silver Karst Crystal Clusters!
    # ------------------------------------------------------------------
    # Primary Hero Crystal Cluster (Rear-Left crag, soaring cleanly up to Z ~ 1.64!)
    crys_hero = [
        # (base_pos, direction, length, radius, mat, seed)
        (Vector((-0.86, 0.46, 0.28)), Vector((0.08, -0.06, 1.0)), 1.36, 0.125, mat_crys_cyan, 701),   # Hero spire -> Z~1.64!
        (Vector((-0.74, 0.54, 0.25)), Vector((0.28, -0.10, 0.94)), 1.06, 0.102, mat_crys_ice, 702),
        (Vector((-0.98, 0.42, 0.22)), Vector((-0.34, -0.18, 0.90)), 0.96, 0.095, mat_crys_cyan, 703),
        (Vector((-0.82, 0.34, 0.20)), Vector((0.12, -0.42, 0.88)), 0.72, 0.078, mat_crys_ice, 704),
        (Vector((-0.66, 0.46, 0.18)), Vector((0.46, -0.14, 0.84)), 0.64, 0.072, mat_crys_cyan, 705),
        (Vector((-0.94, 0.58, 0.22)), Vector((-0.24, 0.36, 0.88)), 0.82, 0.082, mat_crys_ice, 706),
        (Vector((-1.06, 0.34, 0.16)), Vector((-0.48, -0.26, 0.78)), 0.52, 0.065, mat_crys_cyan, 707),
    ]
    for ci, (bp, bdir, blen, brad, bmat, bseed) in enumerate(crys_hero):
        objs.append(add_hex_crystal(f"MC_HeroCrystal_{ci}", bp, bdir, blen, brad, bmat, seed=bseed))

    # Secondary Crystal Cluster (Rear-Right crag, reaching Z ~ 1.18!)
    crys_right = [
        (Vector((0.78, 0.48, 0.24)), Vector((-0.10, -0.08, 1.0)), 0.94, 0.098, mat_crys_cyan, 711),
        (Vector((0.90, 0.42, 0.20)), Vector((0.32, -0.16, 0.92)), 0.72, 0.082, mat_crys_ice, 712),
        (Vector((0.68, 0.54, 0.20)), Vector((-0.36, 0.14, 0.90)), 0.64, 0.075, mat_crys_ice, 713),
        (Vector((0.82, 0.36, 0.18)), Vector((0.12, -0.40, 0.88)), 0.48, 0.064, mat_crys_cyan, 714),
    ]
    for ci, (bp, bdir, blen, brad, bmat, bseed) in enumerate(crys_right):
        objs.append(add_hex_crystal(f"MC_RightCrystal_{ci}", bp, bdir, blen, brad, bmat, seed=bseed))

    # Accent Mini-Crystal Sprout (Front-Left scree rock, balancing the vignette!)
    crys_fl = [
        (Vector((-0.94, -0.56, 0.14)), Vector((-0.18, -0.14, 0.96)), 0.42, 0.056, mat_crys_cyan, 720),
        (Vector((-0.86, -0.60, 0.13)), Vector((0.28, -0.22, 0.92)), 0.30, 0.046, mat_crys_ice, 721),
    ]
    for ci, (bp, bdir, blen, brad, bmat, bseed) in enumerate(crys_fl):
        objs.append(add_hex_crystal(f"MC_FrontCrystal_{ci}", bp, bdir, blen, brad, bmat, seed=bseed))

    # ------------------------------------------------------------------
    # 6. Glowing Miner's Brass Lantern Sitting on the Front-Right Rock!
    # ------------------------------------------------------------------
    LAN_C = Vector((0.88, -0.52, 0.34))  # seated cleanly on flat top of MC_LanternRock!
    # Flared octagonal brass base
    objs.append(add_faceted_cylinder("MC_LanternBase1", LAN_C + Vector((0, 0, 0.022)), 0.105, 0.085, 0.044, None, mat_brass, segs=8, bevel=0.005))
    objs.append(add_faceted_cylinder("MC_LanternBase2", LAN_C + Vector((0, 0, 0.056)), 0.085, 0.076, 0.028, None, mat_brass, segs=8, bevel=0.004))
    # Glowing amber lantern glass core (mobile_mat_type=3)
    objs.append(add_faceted_cylinder("MC_LanternGlass", LAN_C + Vector((0, 0, 0.165)), 0.068, 0.074, 0.195, None, mat_lantern_glow, segs=10, bevel=0.006, smooth=True))
    # 4 vertical brass protective cage struts
    for ci in range(4):
        ca = math.radians(45.0 + ci * 90.0)
        objs.append(add_faceted_cylinder(
            f"MC_LanternStrut_{ci}",
            LAN_C + Vector((math.cos(ca) * 0.084, math.sin(ca) * 0.084, 0.168)),
            0.009, 0.009, 0.205,
            None,
            mat_brass,
            segs=6,
            bevel=0.002,
        ))
    # Upper brass collar, stepped hood cap & chimney dome
    objs.append(add_faceted_cylinder("MC_LanternCollar", LAN_C + Vector((0, 0, 0.275)), 0.095, 0.098, 0.028, None, mat_brass, segs=8, bevel=0.004))
    objs.append(add_faceted_cylinder("MC_LanternHood", LAN_C + Vector((0, 0, 0.322)), 0.092, 0.042, 0.072, None, mat_brass, segs=8, bevel=0.005))
    objs.append(add_faceted_cylinder("MC_LanternChimney", LAN_C + Vector((0, 0, 0.370)), 0.036, 0.032, 0.036, None, mat_brass, segs=8, bevel=0.004))
    # Arched brass carrying bail handle
    bm_bail = bmesh.new()
    bail_pts = []
    for k in range(11):
        a = math.pi * k / 10.0
        bail_pts.append(LAN_C + Vector((math.cos(a) * 0.096, 0.0, 0.295 + math.sin(a) * 0.135)))
    loft_tube(bm_bail, bail_pts, [0.008] * len(bail_pts), segs=6, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("MC_LanternBail", bm_bail, mat_brass, smooth=True))

    export_and_verify_terrain("terrain_mine_cart_crystals", objs, mobile_target_tris=9000)


# ===========================================================================
# 4. TERRAIN_CRYPT_ALTAR — Black Hearth Ritual Altar & Candelabras (~2.6x2.0, H~2.15)
# ===========================================================================

def build_terrain_crypt_altar():
    clear_scene()
    objs = []

    # Dark crypt limestone / basalt palette + wine-crimson cloth + tarnished silver/brass + violet-amber flames
    mat_stone_d = make_pbr_mat("CA_CryptDark", "#3a3d45", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_stone = make_pbr_mat("CA_CryptStone", "#4d515b", metallic=0.02, roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("CA_CryptLight", "#636873", metallic=0.02, roughness=0.82, mobile_mat_type=0)
    mat_cloth = make_pbr_mat("CA_CrimsonCloth", "#6d1727", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_cloth_d = make_pbr_mat("CA_CrimsonDark", "#4f101c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_gold_trim = make_pbr_mat("CA_GoldTrim", "#c49434", metallic=0.84, roughness=0.34, mobile_mat_type=1)
    mat_iron = make_pbr_mat("CA_WroughtIron", "#22252b", metallic=0.84, roughness=0.40, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("CA_IronEdge", "#3e434d", metallic=0.86, roughness=0.34, mobile_mat_type=1)
    mat_silver = make_pbr_mat("CA_TarnishedSilver", "#b0b9c5", metallic=0.88, roughness=0.32, mobile_mat_type=1)
    mat_leather = make_pbr_mat("CA_TomeLeather", "#3a2117", metallic=0.0, roughness=0.76, mobile_mat_type=0)
    mat_parchment = make_pbr_mat("CA_Parchment", "#dfd2b4", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_ink = make_pbr_mat("CA_Ink", "#2a201c", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_bone = make_pbr_mat("CA_SkullBone", "#d5c9ae", metallic=0.0, roughness=0.72, mobile_mat_type=0)
    mat_horn = make_pbr_mat("CA_Horn", "#4a3e35", metallic=0.0, roughness=0.70, mobile_mat_type=0)
    mat_wax = make_pbr_mat("CA_TallowWax", "#d7ccb6", metallic=0.0, roughness=0.72, mobile_mat_type=0)
    mat_wick = make_pbr_mat("CA_Wick", "#1b1716", metallic=0.0, roughness=0.90, mobile_mat_type=0)

    # Eerie violet-amber ritual flames (#c084fc violet flame tip + #fb923c amber-orange lower bulb, mobile_mat_type=3)
    mat_flame_violet = make_pbr_mat(
        "CA_FlameViolet",
        "#c084fc",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#a855f7",
        emission_strength=2.4,
        mobile_mat_type=3,
    )
    mat_flame_amber = make_pbr_mat(
        "CA_FlameAmber",
        "#fb923c",
        metallic=0.0,
        roughness=0.16,
        emission_hex="#f97316",
        emission_strength=3.1,
        mobile_mat_type=3,
    )
    mat_rune_violet = make_pbr_mat(
        "CA_RuneViolet",
        "#c084fc",
        metallic=0.0,
        roughness=0.22,
        emission_hex="#a855f7",
        emission_strength=2.3,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Stepped Dark Flagstone Ritual Dais (~2.56 x 1.96, Z=0..0.28)
    # ------------------------------------------------------------------
    STEP1_Z = 0.135
    STEP2_Z = 0.275

    # Lower Dais Tier Core
    objs.append(add_weathered_block(
        "CA_DaisLowerCore",
        Vector((0.0, 0.02, STEP1_Z * 0.5)),
        (2.48, 1.88, STEP1_Z),
        mat_stone_d,
        bevel=0.018,
        wear=0.006,
        flat_bottom=True,
        flat_top=True,
        seed=801,
    ))
    # Individual beveled dark flagstones paving the exposed rim of Tier 1
    tier1_blocks = [
        # Front border flagstones
        (-0.98, -0.78, 0.44, 0.30), (-0.50, -0.80, 0.44, 0.28), (0.0, -0.80, 0.48, 0.28),
        (0.50, -0.80, 0.44, 0.28), (0.98, -0.78, 0.44, 0.30),
        # Side & back rim stones
        (-1.12, -0.34, 0.26, 0.44), (-1.12, 0.18, 0.26, 0.46), (-1.12, 0.68, 0.26, 0.42),
        (1.12, -0.34, 0.26, 0.44), (1.12, 0.18, 0.26, 0.46), (1.12, 0.68, 0.26, 0.42),
        (-0.62, 0.84, 0.56, 0.24), (0.0, 0.84, 0.56, 0.24), (0.62, 0.84, 0.56, 0.24),
    ]
    for bi, (bx, by, bw, bd) in enumerate(tier1_blocks):
        objs.append(add_weathered_block(
            f"CA_Tier1Flag_{bi}",
            Vector((bx, by, STEP1_Z - 0.015)),
            (bw, bd, 0.056),
            mat_stone if bi % 2 == 0 else mat_stone_l,
            bevel=0.010,
            wear=0.004,
            flat_top=True,
            seed=810 + bi,
        ))

    # Upper Dais Tier Core (2.12 x 1.46, Z=0.135..0.275)
    objs.append(add_weathered_block(
        "CA_DaisUpperCore",
        Vector((0.0, 0.08, STEP1_Z + (STEP2_Z - STEP1_Z) * 0.5)),
        (2.08, 1.42, STEP2_Z - STEP1_Z),
        mat_stone_d,
        bevel=0.016,
        wear=0.005,
        flat_top=True,
        seed=830,
    ))
    # Fitted dark flagstones across the upper ritual platform (5x3 mosaic)
    rng_f = random.Random(835)
    for ri, ry in enumerate([-0.38, 0.08, 0.54]):
        for ci, cx in enumerate([-0.82, -0.41, 0.0, 0.41, 0.82]):
            objs.append(add_weathered_block(
                f"CA_Tier2Flag_{ri}_{ci}",
                Vector((cx + rng_f.uniform(-0.008, 0.008), ry + rng_f.uniform(-0.008, 0.008), STEP2_Z - 0.014)),
                (0.39, 0.44, 0.052),
                [mat_stone, mat_stone_l, mat_stone_d][(ri * 2 + ci) % 3],
                bevel=0.010,
                wear=0.003,
                flat_top=True,
                seed=840 + ri * 5 + ci,
            ))

    # Front ceremonial step bridging Tier 1 to Tier 2
    objs.append(add_weathered_block(
        "CA_FrontStep",
        Vector((0.0, -0.68, STEP1_Z + 0.055)),
        (1.06, 0.24, 0.11),
        mat_stone_l,
        bevel=0.012,
        wear=0.004,
        flat_top=True,
        seed=855,
    ))

    # Subtle glowing Black Hearth ritual chevron inlaid on the dais floor right before the altar
    for si, (p0, p1) in enumerate([
        (Vector((0.0, -0.54, STEP2_Z + 0.012)), Vector((-0.26, -0.34, STEP2_Z + 0.012))),
        (Vector((0.0, -0.54, STEP2_Z + 0.012)), Vector((0.26, -0.34, STEP2_Z + 0.012))),
    ]):
        bm_r = bmesh.new()
        loft_tube(bm_r, [p0, p1], [0.014, 0.014], segs=6, aspect_x=1.0, aspect_y=0.45, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"CA_FloorRune_{si}", bm_r, mat_rune_violet, smooth=False))

    # ------------------------------------------------------------------
    # 2. Carved Dark-Limestone Occult Altar Table (X=0, Y=0.14, Top Z=1.18)
    # ------------------------------------------------------------------
    ALTAR_Y = 0.14
    ALTAR_Z0 = STEP2_Z
    ALTAR_TOP_Z = 1.18

    # Molded altar base plinth
    objs.append(add_weathered_block(
        "CA_AltarBase",
        Vector((0.0, ALTAR_Y, ALTAR_Z0 + 0.065)),
        (1.26, 0.72, 0.13),
        mat_stone_d,
        bevel=0.016,
        wear=0.004,
        flat_bottom=True,
        seed=860,
    ))
    # Main sculpted dark-limestone altar pedestal
    PED_Z0 = ALTAR_Z0 + 0.12
    PED_Z1 = ALTAR_TOP_Z - 0.14
    PED_H = PED_Z1 - PED_Z0
    objs.append(add_weathered_block(
        "CA_AltarPedestal",
        Vector((0.0, ALTAR_Y, PED_Z0 + PED_H * 0.5)),
        (1.10, 0.60, PED_H),
        mat_stone,
        bevel=0.014,
        wear=0.005,
        seed=861,
    ))
    # 4 Gothic Corner Buttress Pilasters on the altar pedestal
    for pi, (px, py) in enumerate([(-0.53, -0.28), (0.53, -0.28), (-0.53, 0.28), (0.53, 0.28)]):
        objs.append(add_weathered_block(
            f"CA_AltarCornerPillar_{pi}",
            Vector((px, ALTAR_Y + py, PED_Z0 + PED_H * 0.5)),
            (0.14, 0.14, PED_H + 0.02),
            mat_stone_l,
            bevel=0.012,
            wear=0.004,
            seed=865 + pi,
        ))
    # Carved Black Hearth Diamond Emblem flanking the crimson runner on the altar front & back
    for lbl, sy_s in [("F", -1.0), ("B", 1.0)]:
        for side_x in (-0.36, 0.36):
            objs.append(add_weathered_block(
                f"CA_AltarPanel_{lbl}_{int(side_x*10)}",
                Vector((side_x, ALTAR_Y + sy_s * 0.312, PED_Z0 + PED_H * 0.5)),
                (0.22, 0.024, PED_H * 0.68),
                mat_stone_d,
                bevel=0.006,
                wear=0.002,
                seed=870,
            ))
            # Glowing recessed diamond occult pip in each side panel
            bm_pip = bmesh.new()
            cy_p = ALTAR_Y + sy_s * 0.328
            cz_p = PED_Z0 + PED_H * 0.52
            d_pts = [
                Vector((side_x, cy_p, cz_p + 0.11)),
                Vector((side_x + 0.055, cy_p, cz_p)),
                Vector((side_x, cy_p, cz_p - 0.11)),
                Vector((side_x - 0.055, cy_p, cz_p)),
                Vector((side_x, cy_p, cz_p + 0.11)),
            ]
            loft_tube(bm_pip, d_pts, [0.011] * len(d_pts), segs=6, aspect_x=1.0, aspect_y=0.55, cap_start=True, cap_end=True)
            objs.append(make_bmesh_obj(f"CA_AltarRune_{lbl}_{int(side_x*10)}", bm_pip, mat_rune_violet, smooth=False))

    # Molded Cornice Under-Slab & Overhanging Beveled Altar Mensa Tabletop
    objs.append(add_weathered_block(
        "CA_AltarCornice",
        Vector((0.0, ALTAR_Y, ALTAR_TOP_Z - 0.13)),
        (1.24, 0.72, 0.068),
        mat_stone_d,
        bevel=0.012,
        wear=0.004,
        seed=875,
    ))
    objs.append(add_weathered_block(
        "CA_AltarMensa",
        Vector((0.0, ALTAR_Y, ALTAR_TOP_Z - 0.052)),
        (1.38, 0.80, 0.104),
        mat_stone_l,
        bevel=0.016,
        wear=0.004,
        flat_top=True,
        seed=876,
    ))

    # ------------------------------------------------------------------
    # 3. Frayed Wine-Crimson Cloth Runner Draped Over Altar Front & Back!
    # ------------------------------------------------------------------
    # Built as a continuous sculpted ribbon mesh cleanly offset +0.018 outside stone (ZERO Z-fighting!)
    def build_draped_cloth_runner(name, half_w, mat, z_drop_front=0.48, z_drop_back=0.52):
        bm = bmesh.new()
        u_segs = 14
        # Path profile in YZ plane from front hem -> up front -> across top -> down back -> back hem
        y_f = ALTAR_Y - 0.422
        y_b = ALTAR_Y + 0.422
        z_t = ALTAR_TOP_Z + 0.018
        path_yz = [
            (y_f - 0.012, z_drop_front),
            (y_f - 0.006, z_drop_front + 0.18),
            (y_f, z_drop_front + 0.36),
            (y_f, ALTAR_TOP_Z - 0.08),
            (y_f + 0.012, z_t),
            (ALTAR_Y - 0.16, z_t),
            (ALTAR_Y + 0.16, z_t),
            (y_b - 0.012, z_t),
            (y_b, ALTAR_TOP_Z - 0.08),
            (y_b, z_drop_back + 0.32),
            (y_b + 0.006, z_drop_back + 0.16),
            (y_b + 0.012, z_drop_back),
        ]
        # Deterministic frayed notches at both ends
        rng_fr = random.Random(888)
        fray_f = [rng_fr.uniform(-0.045, 0.055) for _ in range(u_segs + 1)]
        fray_b = [rng_fr.uniform(-0.045, 0.055) for _ in range(u_segs + 1)]

        grid = []
        n_v = len(path_yz)
        for iv, (py, pz) in enumerate(path_yz):
            row = []
            is_front_hang = iv < 4
            is_back_hang = iv > 7
            hang_t = (3 - iv) / 3.0 if is_front_hang else ((iv - 8) / 3.0 if is_back_hang else 0.0)
            for iu in range(u_segs + 1):
                tu = (iu / float(u_segs)) * 2.0 - 1.0  # -1..+1
                px = tu * half_w
                # Sculpted soft vertical cloth pleats on the hanging drapes!
                pleat = math.sin(tu * math.pi * 3.5) * 0.014 * hang_t
                dy = (-pleat if is_front_hang else (pleat if is_back_hang else 0.0))
                dz = 0.0
                if iv == 0:
                    dz = fray_f[iu]
                elif iv == n_v - 1:
                    dz = fray_b[iu]
                row.append(bm.verts.new(Vector((px, py + dy, pz + dz))))
            grid.append(row)

        for iv in range(n_v - 1):
            for iu in range(u_segs):
                bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

        obj = make_bmesh_obj(name, bm, mat, smooth=True)
        solidify_and_apply(obj, 0.014, offset=1.0, smooth=True)
        return obj

    objs.append(build_draped_cloth_runner("CA_CrimsonRunner", 0.23, mat_cloth))

    # Tarnished gold embroidered border stripes running down both sides of the crimson runner
    for sgn_x in (-1.0, 1.0):
        bx = sgn_x * 0.195
        for lbl, y_pos, z_bot in [("F", ALTAR_Y - 0.436, 0.56), ("B", ALTAR_Y + 0.436, 0.59)]:
            objs.append(add_weathered_block(
                f"CA_ClothTrim_{lbl}_{int(sgn_x)}",
                Vector((bx, y_pos, 0.5 * (z_bot + ALTAR_TOP_Z - 0.02))),
                (0.022, 0.012, (ALTAR_TOP_Z - 0.02) - z_bot),
                mat_gold_trim,
                bevel=0.002,
                wear=0.0,
                seed=890,
            ))

    # ------------------------------------------------------------------
    # 4. Altar Top Ritual Props: Parish Register Tome, Horned Skull & Silver Chalices!
    # ------------------------------------------------------------------
    TABLE_Z = ALTAR_TOP_Z + 0.032  # cleanly above crimson cloth top (1.18 + 0.018 + 0.014 = 1.212)

    # A. Open Brass-Clasped Parish Register Tome (Left-Center, X=-0.34, Y=ALTAR_Y - 0.04)
    TOME_C = Vector((-0.34, ALTAR_Y - 0.04, TABLE_Z + 0.01))
    TOME_M = Matrix.Translation(TOME_C) @ rot_deg(14.0, 0.0, 12.0).to_4x4()  # tilted slightly toward viewer!

    def place_tome(obj):
        for v in obj.data.vertices:
            v.co = TOME_M @ v.co
        obj.data.update()
        objs.append(obj)

    # Low wooden book wedge stand underneath tome
    objs.append(add_weathered_block(
        "CA_TomeStand",
        Vector((-0.34, ALTAR_Y - 0.01, ALTAR_TOP_Z + 0.036)),
        (0.32, 0.22, 0.055),
        mat_leather,
        rot_mat3=rot_deg(12, 0, 12),
        bevel=0.008,
        wear=0.002,
        seed=895,
    ))
    # Spine + Left & Right open leather book boards
    place_tome(add_faceted_cylinder("CA_TomeSpine", Vector((0.0, 0.0, 0.014)), 0.020, 0.020, 0.28, rot_deg(90, 0, 0), mat_leather, segs=8, bevel=0.003))
    for lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        place_tome(add_weathered_block(
            f"CA_TomeCover_{lbl}",
            Vector((sx_s * 0.118, 0.0, 0.028)),
            (0.22, 0.28, 0.018),
            mat_leather,
            rot_mat3=rot_deg(0, -sx_s * 12.0, 0),
            bevel=0.004,
            wear=0.001,
            seed=900,
        ))
        # Curved open parchment page block on each side
        place_tome(add_weathered_block(
            f"CA_TomePages_{lbl}",
            Vector((sx_s * 0.108, 0.0, 0.052)),
            (0.195, 0.252, 0.032),
            mat_parchment,
            rot_mat3=rot_deg(0, -sx_s * 11.0, 0),
            bevel=0.005,
            wear=0.001,
            seed=901,
        ))
        # Subtle dark ink script lines on the open parchment pages
        for li in range(4):
            ly = -0.075 + li * 0.050
            place_tome(add_weathered_block(
                f"CA_TomeInk_{lbl}_{li}",
                Vector((sx_s * 0.108, ly, 0.070)),
                (0.135, 0.012, 0.006),
                mat_ink,
                rot_mat3=rot_deg(0, -sx_s * 11.0, 0),
                bevel=0.001,
                wear=0.0,
                seed=905,
            ))
        # Brass corner bosses & brass clasp tongues!
        for cy_s in (-1.0, 1.0):
            place_tome(add_weathered_block(
                f"CA_TomeCorner_{lbl}_{int(cy_s)}",
                Vector((sx_s * 0.215, cy_s * 0.125, 0.052)),
                (0.032, 0.032, 0.026),
                mat_gold_trim,
                rot_mat3=rot_deg(0, -sx_s * 12.0, 0),
                bevel=0.004,
                wear=0.0,
                seed=908,
            ))
        place_tome(add_weathered_block(
            f"CA_TomeClasp_{lbl}",
            Vector((sx_s * 0.232, 0.0, 0.048)),
            (0.044, 0.036, 0.016),
            mat_gold_trim,
            rot_mat3=rot_deg(0, -sx_s * 18.0, 0),
            bevel=0.003,
            wear=0.0,
            seed=909,
        ))

    # B. Horned Skull Centerpiece (Center-Back of Altar, X=0.04, Y=ALTAR_Y + 0.08, Z~1.22..1.66!)
    SKULL_BASE_Z = TABLE_Z + 0.02
    SKULL_C = Vector((0.05, ALTAR_Y + 0.08, SKULL_BASE_Z + 0.175))
    # Small dark stone ritual plinth beneath skull
    objs.append(add_faceted_cylinder(
        "CA_SkullPlinth",
        Vector((SKULL_C.x, SKULL_C.y, TABLE_Z + 0.035)),
        0.135, 0.115, 0.070,
        None,
        mat_stone_d,
        segs=8,
        bevel=0.008,
    ))
    # Sculpted Cranium Dome
    objs.append(add_sphere_part(
        "CA_SkullCranium",
        SKULL_C + Vector((0.0, 0.015, 0.025)),
        0.112,
        mat_bone,
        segs=14,
        rings=10,
        scale_vec=(0.94, 1.12, 1.04),
    ))
    # Brow ridge & cheekbones + upper jaw snout
    objs.append(add_weathered_block(
        "CA_SkullBrow",
        SKULL_C + Vector((0.0, -0.095, 0.038)),
        (0.155, 0.055, 0.045),
        mat_bone,
        bevel=0.014,
        wear=0.003,
        seed=915,
    ))
    objs.append(add_weathered_block(
        "CA_SkullJaw",
        SKULL_C + Vector((0.0, -0.088, -0.068)),
        (0.112, 0.092, 0.075),
        mat_bone,
        bevel=0.016,
        wear=0.003,
        seed=916,
    ))
    for sgn_x in (-1.0, 1.0):
        # Cheekbone arch
        objs.append(add_sphere_part(
            f"CA_SkullCheek_{int(sgn_x)}",
            SKULL_C + Vector((sgn_x * 0.075, -0.075, -0.025)),
            0.044,
            mat_bone,
            segs=8,
            rings=6,
            scale_vec=(0.85, 1.15, 0.85),
        ))
        # Dark hollow eye socket
        objs.append(add_sphere_part(
            f"CA_SkullEye_{int(sgn_x)}",
            SKULL_C + Vector((sgn_x * 0.044, -0.106, 0.002)),
            0.032,
            mat_wick,
            segs=8,
            rings=6,
            scale_vec=(1.05, 0.55, 0.92),
        ))
        # Tiny eerie violet ember pinpoint inside each eye socket!
        objs.append(add_sphere_part(
            f"CA_SkullEmber_{int(sgn_x)}",
            SKULL_C + Vector((sgn_x * 0.044, -0.118, 0.002)),
            0.011,
            mat_flame_violet,
            segs=6,
            rings=4,
        ))
    # Nasal cavity
    objs.append(add_weathered_block(
        "CA_SkullNose",
        SKULL_C + Vector((0.0, -0.125, -0.038)),
        (0.026, 0.022, 0.038),
        mat_wick,
        bevel=0.004,
        wear=0.0,
        seed=917,
    ))
    # Twin Sweeping Curved Ram/Demon Horns lofted upward & outward (dramatic silhouette!)
    for lbl, sgn_x in [("L", -1.0), ("R", 1.0)]:
        bm_h = bmesh.new()
        h_pts = []
        h_rads = []
        for k in range(11):
            t = k / 10.0
            # Sweep outward -> curl back slightly -> soar high and inward at sharp tip
            hx = SKULL_C.x + sgn_x * (0.075 + 0.165 * math.sin(t * math.pi * 0.72) + 0.04 * t)
            hy = SKULL_C.y - 0.02 + 0.095 * math.sin(t * math.pi * 0.85) - 0.05 * (t ** 2)
            hz = SKULL_C.z + 0.065 + 0.255 * (t ** 1.15) + 0.03 * math.sin(t * math.pi)
            h_pts.append(Vector((hx, hy, hz)))
            # Subtle horn ridge ribbing
            rib = 1.0 + 0.10 * math.sin(t * 28.0) * (1.0 - t * 0.6)
            h_rads.append((0.042 * (1.0 - 0.84 * (t ** 1.15)) + 0.006) * rib)
        loft_tube(bm_h, h_pts, h_rads, segs=8, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"CA_SkullHorn_{lbl}", bm_h, mat_horn, smooth=False))

    # C. Tarnished Silver Ritual Chalices (Right side of altar!)
    def add_silver_chalice(name, base_pos, scale=1.0, tilt_rot=None):
        p = Vector(base_pos)
        bm_ch = bmesh.new()
        # Lathe profile (r, z)
        prof = [
            (0.062, 0.0),
            (0.058, 0.018),
            (0.022, 0.042),
            (0.017, 0.082),
            (0.032, 0.105),  # stem knop
            (0.018, 0.128),
            (0.052, 0.165),
            (0.072, 0.235),  # flared goblet rim
            (0.062, 0.238),
            (0.046, 0.172),  # hollow inner bowl!
            (0.012, 0.155),
        ]
        segs = 14
        rings = []
        for rad, zz in prof:
            ring = []
            for k in range(segs):
                a = 2.0 * math.pi * k / segs
                ring.append(bm_ch.verts.new(Vector((math.cos(a) * rad * scale, math.sin(a) * rad * scale, zz * scale))))
            rings.append(ring)
        for ri in range(len(rings) - 1):
            ra, rb = rings[ri], rings[ri + 1]
            for k in range(segs):
                nk = (k + 1) % segs
                bm_ch.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_ch.faces.new(list(reversed(rings[0])))
        bm_ch.faces.new(rings[-1])
        rm = tilt_rot.to_4x4() if tilt_rot is not None else Matrix.Identity(4)
        bmesh.ops.transform(bm_ch, matrix=Matrix.Translation(p) @ rm, verts=bm_ch.verts)
        objs.append(make_bmesh_obj(name, bm_ch, mat_silver, smooth=True))

    # Primary upright tall ritual chalice with crimson ritual wine surface inside
    CHAL1_P = Vector((0.39, ALTAR_Y - 0.06, ALTAR_TOP_Z))
    add_silver_chalice("CA_Chalice_0", CHAL1_P, scale=1.08)
    objs.append(add_faceted_cylinder(
        "CA_ChaliceWine",
        CHAL1_P + Vector((0.0, 0.0, 0.225)),
        0.064, 0.064, 0.014,
        None,
        mat_cloth,
        segs=12,
        bevel=0.002,
        smooth=True,
    ))
    # Secondary slightly smaller ritual chalice behind-right
    add_silver_chalice("CA_Chalice_1", Vector((0.52, ALTAR_Y + 0.14, ALTAR_TOP_Z)), scale=0.84)

    # ------------------------------------------------------------------
    # 5. Twin Tall Wrought-Iron 3-Branch Spike Candelabras (Z: 0.275..2.14!)
    # ------------------------------------------------------------------
    def add_spike_candelabra(prefix, base_xy, yaw_deg=0.0):
        bx, by = base_xy
        bz = STEP2_Z
        cm = Matrix.Translation(Vector((bx, by, bz))) @ rot_deg(0, 0, yaw_deg).to_4x4()

        def place_c(obj):
            for v in obj.data.vertices:
                v.co = cm @ v.co
            obj.data.update()
            objs.append(obj)

        # Tripod Splayed Forged-Iron Scroll Feet (planted firmly on dais at local Z=0!)
        for fi in range(3):
            fa = math.radians(fi * 120.0 + 30.0)
            ca, sa = math.cos(fa), math.sin(fa)
            bm_leg = bmesh.new()
            leg_pts = [
                Vector((ca * 0.21, sa * 0.21, 0.012)),
                Vector((ca * 0.18, sa * 0.18, 0.065)),
                Vector((ca * 0.11, sa * 0.11, 0.145)),
                Vector((ca * 0.04, sa * 0.04, 0.265)),
                Vector((0.0, 0.0, 0.34)),
            ]
            loft_tube(bm_leg, leg_pts, [0.022, 0.020, 0.018, 0.016, 0.016], segs=7, cap_start=True, cap_end=True)
            place_c(make_bmesh_obj(f"{prefix}_Leg_{fi}", bm_leg, mat_iron, smooth=False))
            # Foot claw pad
            place_c(add_sphere_part(f"{prefix}_Foot_{fi}", Vector((ca * 0.215, sa * 0.215, 0.018)), 0.026, mat_iron_l, segs=7, rings=5, scale_vec=(1.1, 1.1, 0.68)))

        # Central Tall Wrought-Iron Pillar Stem (local Z=0.14..1.52 -> world Z up to 1.80)
        place_c(add_faceted_cylinder(f"{prefix}_Stem", Vector((0, 0, 0.84)), 0.026, 0.020, 1.40, None, mat_iron, segs=8, bevel=0.003))
        # Forged ornamental stem collars/knops
        for ki, (kz, kr) in enumerate([(0.34, 0.052), (0.86, 0.044), (1.28, 0.048)]):
            place_c(add_sphere_part(f"{prefix}_Knop_{ki}", Vector((0, 0, kz)), kr, mat_iron_l, segs=10, rings=7, scale_vec=(1.0, 1.0, 0.65)))
            # Gothic spike ring around upper knop
            if ki == 2:
                for sp in range(4):
                    sa = math.radians(sp * 90.0 + 45.0)
                    place_c(add_faceted_cylinder(
                        f"{prefix}_Spike_{sp}",
                        Vector((math.cos(sa) * 0.058, math.sin(sa) * 0.058, kz + 0.01)),
                        0.011, 0.002, 0.068,
                        rot_deg(0, 72, math.degrees(sa)),
                        mat_iron_l,
                        segs=4,
                        bevel=0.001,
                    ))

        # Twin Sweeping Forged-Iron S-Curve Side Branches (reaching X = +-0.24, local Z = 1.40)
        for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
            bm_br = bmesh.new()
            br_pts = [
                Vector((0.0, 0.0, 1.24)),
                Vector((sx_s * 0.09, 0.0, 1.18)),
                Vector((sx_s * 0.19, 0.0, 1.24)),
                Vector((sx_s * 0.24, 0.0, 1.38)),
            ]
            loft_tube(bm_br, br_pts, [0.018, 0.016, 0.014, 0.014], segs=7, cap_start=True, cap_end=True)
            place_c(make_bmesh_obj(f"{prefix}_Branch_{s_lbl}", bm_br, mat_iron, smooth=False))
            # Decorative forged iron scroll curl underneath each branch
            bm_sc = bmesh.new()
            sc_pts = [
                Vector((0.0, 0.0, 1.08)),
                Vector((sx_s * 0.09, 0.0, 1.09)),
                Vector((sx_s * 0.14, 0.0, 1.17)),
                Vector((sx_s * 0.10, 0.0, 1.22)),
            ]
            loft_tube(bm_sc, sc_pts, [0.011, 0.010, 0.009, 0.008], segs=6, cap_start=True, cap_end=True)
            place_c(make_bmesh_obj(f"{prefix}_Scroll_{s_lbl}", bm_sc, mat_iron_l, smooth=False))

        # 3 Flared Drip Saucers + Tall Ritual Candles + Eerie Violet-Amber Flames!
        cup_specs = [
            ("Center", Vector((0.0, 0.0, 1.52)), 0.032, 0.22),    # world Z top of flame ~ 0.275 + 1.52 + 0.22 + 0.13 = 2.145!
            ("Left", Vector((-0.24, 0.0, 1.38)), 0.028, 0.175),
            ("Right", Vector((0.24, 0.0, 1.38)), 0.028, 0.185),
        ]
        for clbl, cpos, crad, ch in cup_specs:
            # Flared wrought-iron bobeche drip saucer
            place_c(add_faceted_cylinder(
                f"{prefix}_Cup_{clbl}",
                cpos + Vector((0.0, 0.0, 0.014)),
                0.042, 0.068, 0.032,
                None,
                mat_iron_l,
                segs=10,
                bevel=0.004,
            ))
            # Transform cup top to world space to place candle & two-tone violet-amber ritual flame cleanly!
            w_candle_base = cm @ (cpos + Vector((0.0, 0.0, 0.028)))
            # Wax pillar + drips + wick
            objs.append(add_faceted_cylinder(
                f"{prefix}_Candle_{clbl}_Wax",
                w_candle_base + Vector((0.0, 0.0, ch * 0.5)),
                crad * 1.04, crad * 0.90, ch,
                None, mat_wax, segs=10, bevel=0.004, smooth=True,
            ))
            objs.append(add_faceted_cylinder(
                f"{prefix}_Candle_{clbl}_Wick",
                w_candle_base + Vector((0.0, 0.0, ch + 0.012)),
                crad * 0.16, crad * 0.10, 0.024,
                None, mat_wick, segs=6, bevel=0.001, smooth=False,
            ))
            # Two-tone violet-amber flame: warm glowing amber-orange bulb (#fb923c) rising into eerie violet tongue (#c084fc)!
            f_base_z = w_candle_base.z + ch + 0.022
            objs.append(add_sphere_part(
                f"{prefix}_Candle_{clbl}_FlameAmber",
                Vector((w_candle_base.x, w_candle_base.y, f_base_z + crad * 1.05)),
                crad * 1.15,
                mat_flame_amber,
                segs=8,
                rings=6,
                scale_vec=(0.88, 0.88, 1.38),
            ))
            objs.append(add_sphere_part(
                f"{prefix}_Candle_{clbl}_FlameVioletTip",
                Vector((w_candle_base.x, w_candle_base.y, f_base_z + crad * 2.55)),
                crad * 0.96,
                mat_flame_violet,
                segs=8,
                rings=6,
                scale_vec=(0.74, 0.74, 1.95),
            ))

    # Left & Right flanking candelabras angled gently toward the front
    add_spike_candelabra("CA_CandL", (-0.88, 0.06), yaw_deg=14.0)
    add_spike_candelabra("CA_CandR", (0.88, 0.06), yaw_deg=-14.0)

    # 2 Low Floor Vigil Candle Clusters flanking the front ceremonial step (warm violet-amber accent!)
    add_vigil_candle(objs, "CA_StepCandle_L", Vector((-0.68, -0.62, STEP1_Z + 0.012)), 0.026, 0.14, mat_wax, mat_wick, mat_flame_amber, mat_flame_violet)
    add_vigil_candle(objs, "CA_StepCandle_R", Vector((0.68, -0.62, STEP1_Z + 0.012)), 0.025, 0.12, mat_wax, mat_wick, mat_flame_amber, mat_flame_violet)

    export_and_verify_terrain("terrain_crypt_altar", objs, mobile_target_tris=9000)


# ===========================================================================
# Main Entrypoint (Supports CLI filtering via: -- <asset_id> ...)
# ===========================================================================

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if extra:
            only = set(extra)

    builders = [
        ("terrain_loot_chest", build_terrain_loot_chest),
        ("terrain_abbey_graves", build_terrain_abbey_graves),
        ("terrain_mine_cart_crystals", build_terrain_mine_cart_crystals),
        ("terrain_crypt_altar", build_terrain_crypt_altar),
    ]
    for tid, fn in builders:
        if only is not None and tid not in only:
            continue
        print(f"\n=== BUILDING DUNGEON/CRYPT TERRAIN: {tid} ===")
        fn()
    print("\n=== ALL DUNGEON/CRYPT TERRAIN COMPLETE ===")
