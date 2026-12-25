"""
MONTAILLOU TABLETOP RPG — Batch 6: Roman Silver Mines Cutaway Cavern Architecture (Blender 5.2.1)

Sculpts, grounds (Z=0), applies hand-painted tabletop wash/AO, exports dual
(.glb + WebGL2 .json), and renders 4-angle studio QA sheets for FIVE Full-3D
Cutaway Roman Silver Mines Cavern Architecture models matching concept_v2_11a & 11b:
  1. dng_mine_cavern_wall_straight — Cutaway limestone cavern perimeter wall (6.0u x 2.8u x 4.6u)
  2. dng_mine_cavern_wall_adit     — Cutaway limestone cavern wall w/ timber mine adit (6.0u x 3.0u x 4.6u)
  3. dng_mine_cavern_corner        — 90-degree cutaway limestone cavern corner (5.2u x 5.2u x 4.6u)
  4. dng_mine_rail_curve_switch    — Curved branching iron minecart rail switch (4.2u x 4.2u x 0.24u)
  5. dng_mine_roman_colonnade      — Elevated Classical Roman Ruined Colonnade Shrine (5.4u x 4.8u x 4.3u)

Scale: 1.0 Blender unit = 1 tactical tile.
Orientation: Front faces -Y into the cavern; grounded cleanly at Z = 0.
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
    clear_scene,
    export_and_verify_terrain,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ---------------------------------------------------------------------------
# Deterministic Noise, Stratified Karst Rock & Shared Sculpting Helpers
# ---------------------------------------------------------------------------

def _hash_noise(x, y, z, seed=0):
    """Deterministic multi-frequency trig pseudo-noise in [-1, 1]."""
    s = float(seed) * 1.37
    a = math.sin(x * 2.7 + y * 2.1 + z * 3.1 + s)
    b = math.cos(x * 5.9 - y * 4.7 + z * 5.3 - s * 1.7)
    c = math.sin(x * 11.3 + y * 9.7 - z * 8.9 + s * 2.3)
    return a * 0.54 + b * 0.30 + c * 0.16


def _ridged_noise(x, y, z, seed=0):
    """Sharp ridged cleavage noise in [-1, 1] for crisp karst cliff fractures."""
    n1 = 1.0 - abs(math.sin(x * 2.1 + z * 1.7 + seed * 0.9))
    n2 = 1.0 - abs(math.cos(x * 4.6 - z * 3.9 - seed * 1.3))
    return (n1 * 0.65 + n2 * 0.35) * 2.0 - 1.0


def _strata_terrace(z, x, seed=0):
    """Horizontal terraced limestone bedding planes with subtle dip."""
    zp = z * 1.65 + math.sin(x * 0.55 + seed) * 0.25
    frac = zp - math.floor(zp)
    # Sharp stepped shelf edge (steep riser, flat ledge)
    step = _smoothstep(0.15, 0.35, frac) - 0.5
    return step


def _smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _print_bbox(asset_id, objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn
    print(f"[BBOX] {asset_id}: X=[{mn.x:.2f},{mx.x:.2f}]({sz.x:.2f}u) Y=[{mn.y:.2f},{mx.y:.2f}]({sz.y:.2f}u) Z=[{mn.z:.2f},{mx.z:.2f}]({sz.z:.2f}u)")


def make_mines_palette(prefix):
    """Unified Roman Silver Mines cool-slate & warm-ochre karst limestone, aged timber, iron & cyan crystal palette."""
    return {
        # Cool subterranean karst slate-limestone with subtle warm ochre mineral weathering (unified geology!)
        "rock_main": make_pbr_mat(f"{prefix}_RockMain", "#51545a", metallic=0.02, roughness=0.88, mobile_mat_type=0),
        "rock_warm": make_pbr_mat(f"{prefix}_RockWarm", "#605c55", metallic=0.02, roughness=0.86, mobile_mat_type=0),
        "rock_dark": make_pbr_mat(f"{prefix}_RockDark", "#3c3f46", metallic=0.02, roughness=0.90, mobile_mat_type=0),
        "rock_deep": make_pbr_mat(f"{prefix}_RockDeep", "#26282c", metallic=0.0, roughness=0.94, mobile_mat_type=0),
        "rock_void": make_pbr_mat(f"{prefix}_RockVoid", "#131417", metallic=0.0, roughness=0.96, mobile_mat_type=0),
        "rock_rubble": make_pbr_mat(f"{prefix}_RockRubble", "#585754", metallic=0.02, roughness=0.88, mobile_mat_type=0),
        "gravel": make_pbr_mat(f"{prefix}_Gravel", "#484745", metallic=0.0, roughness=0.92, mobile_mat_type=0),
        # Gleaming Roman silver-lead ore seams
        "silver": make_pbr_mat(f"{prefix}_SilverOre", "#e2ecf6", metallic=0.82, roughness=0.22, mobile_mat_type=1),
        # Luminous ice-blue / cyan karst crystals
        "crys_cyan": make_pbr_mat(
            f"{prefix}_CrysCyan", "#22d3ee", metallic=0.06, roughness=0.16,
            emission_hex="#22d3ee", emission_strength=1.65, mobile_mat_type=3,
        ),
        "crys_ice": make_pbr_mat(
            f"{prefix}_CrysIce", "#67e8f9", metallic=0.08, roughness=0.14,
            emission_hex="#67e8f9", emission_strength=1.35, mobile_mat_type=3,
        ),
        # Weathered mine oak timbers & crates
        "wood_dark": make_pbr_mat(f"{prefix}_WoodDark", "#4a311c", metallic=0.0, roughness=0.85, mobile_mat_type=0),
        "wood_mid": make_pbr_mat(f"{prefix}_WoodMid", "#664527", metallic=0.0, roughness=0.82, mobile_mat_type=0),
        "wood_light": make_pbr_mat(f"{prefix}_WoodLight", "#7d5834", metallic=0.0, roughness=0.80, mobile_mat_type=0),
        # Forged iron rails, brackets, pickaxe, lantern frame
        "iron": make_pbr_mat(f"{prefix}_Iron", "#2f333b", metallic=0.84, roughness=0.40, mobile_mat_type=1),
        "iron_bright": make_pbr_mat(f"{prefix}_IronBright", "#545b68", metallic=0.88, roughness=0.28, mobile_mat_type=1),
        "brass": make_pbr_mat(f"{prefix}_Brass", "#c8983a", metallic=0.84, roughness=0.30, mobile_mat_type=1),
        # Warm glowing miner's oil lantern flame/glass
        "lantern_glow": make_pbr_mat(
            f"{prefix}_LanternGlow", "#fbbf24", metallic=0.0, roughness=0.16,
            emission_hex="#f59e0b", emission_strength=3.2, mobile_mat_type=3,
        ),
        # Roman terracotta amphora
        "terracotta": make_pbr_mat(f"{prefix}_Terracotta", "#ad5837", metallic=0.0, roughness=0.84, mobile_mat_type=0),
        "terracotta_d": make_pbr_mat(f"{prefix}_TerracottaD", "#8f452a", metallic=0.0, roughness=0.86, mobile_mat_type=0),
        # Roman travertine / classical limestone & cavern moss
        "roman_light": make_pbr_mat(f"{prefix}_RomanLight", "#a29988", metallic=0.02, roughness=0.82, mobile_mat_type=0),
        "roman_mid": make_pbr_mat(f"{prefix}_RomanMid", "#8d8473", metallic=0.02, roughness=0.84, mobile_mat_type=0),
        "roman_dark": make_pbr_mat(f"{prefix}_RomanDark", "#726b5e", metallic=0.02, roughness=0.86, mobile_mat_type=0),
        "moss": make_pbr_mat(f"{prefix}_Moss", "#4a5b35", metallic=0.0, roughness=0.88, mobile_mat_type=0),
        "moss_l": make_pbr_mat(f"{prefix}_MossL", "#5e7041", metallic=0.0, roughness=0.86, mobile_mat_type=0),
    }


def bm_add_karst_crag(bm, center, size, rot_mat3=None, seed=1, layers=4, flat_bottom_z=None, overhang=0.0):
    """
    Append an angular, stepped, stratified limestone cliff crag / rock rib (NOT an oval blob!).
    Built as a sharp 6-sided sheared polygonal rock column with terraced bedding planes and
    crisp cleaved fracture planes so it blends natively into Dwarven-Forge / BG3 cavern walls.
    """
    sx, sy, sz = size
    rng = random.Random(seed * 73 + 19)
    n_sides = 6
    # Deterministic asymmetric angular rock cross-section
    angles = []
    base_r = []
    for k in range(n_sides):
        a = (2.0 * math.pi * k / n_sides) + rng.uniform(-0.22, 0.22)
        angles.append(a)
        base_r.append(rng.uniform(0.76, 1.18))

    tmp = bmesh.new()
    rings = []
    for li in range(layers + 1):
        tf = li / float(layers)
        zc = (tf - 0.5) * sz
        # Terraced step-back & slight horizontal shear between strata layers
        taper = 1.0 - 0.16 * abs(tf - 0.45) - (0.14 if li == layers else 0.0)
        step_x = rng.uniform(-0.08, 0.08) * sx
        step_y = rng.uniform(-0.06, 0.06) * sy + overhang * (tf - 0.5) * sy
        ring = []
        for k in range(n_sides):
            r_j = base_r[k] * taper * rng.uniform(0.88, 1.12)
            px = math.cos(angles[k]) * (sx * 0.5) * r_j + step_x
            py = math.sin(angles[k]) * (sy * 0.5) * r_j + step_y
            pz = zc + (0.0 if (li == 0 or li == layers) else rng.uniform(-0.04, 0.04) * sz)
            ring.append(tmp.verts.new(Vector((px, py, pz))))
        rings.append(ring)

    for li in range(layers):
        ra, rb = rings[li], rings[li + 1]
        for k in range(n_sides):
            nk = (k + 1) % n_sides
            tmp.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # Chiseled stepped top & flat bottom cap
    cb = sum((v.co for v in rings[0]), Vector((0, 0, 0))) / float(n_sides)
    ct = sum((v.co for v in rings[-1]), Vector((0, 0, 0))) / float(n_sides)
    ct.z += sz * 0.06
    vb = tmp.verts.new(cb)
    vt = tmp.verts.new(ct)
    for k in range(n_sides):
        nk = (k + 1) % n_sides
        tmp.faces.new((rings[0][nk], rings[0][k], vb))
        tmp.faces.new((rings[-1][k], rings[-1][nk], vt))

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


def bm_add_sculpted_rock(bm, center, radii, rot_mat3=None, seed=1, subdivs=1, flat_bottom_z=None, chiseled=0.26):
    """Append a sharply cleaved angular rubble rock / ore boulder directly into `bm`."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = radii
    rng = random.Random(seed * 97 + 13)
    planes = []
    for _ in range(6):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 1.0))).normalized()
        d = rng.uniform(0.58, 0.84)
        planes.append((n, d))

    for v in tmp.verts:
        p = v.co.copy()
        nv = _hash_noise(p.x * 1.6, p.y * 1.6, p.z * 1.6, seed)
        p *= (1.0 + chiseled * nv)
        for pn, pd in planes:
            proj = p.dot(pn)
            if proj > pd:
                p -= pn * (proj - pd) * 0.82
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


def bm_add_stalactite(bm, base_pos, length, r_top, seed=1, segs=6):
    """Append a sharp faceted hanging karst limestone stalactite tooth pointing downward (-Z)."""
    bp = Vector(base_pos)
    rng = random.Random(seed * 53 + 7)
    rings_spec = [
        (0.00, r_top * 1.25),
        (0.16, r_top * 0.90),
        (0.42, r_top * 0.62),
        (0.70, r_top * 0.34),
        (0.88, r_top * 0.14),
    ]
    v_rings = []
    dx_bend = rng.uniform(-0.03, 0.03) * length
    dy_bend = rng.uniform(-0.03, 0.03) * length
    for ri, (tf, rr) in enumerate(rings_spec):
        ring = []
        zc = bp.z - tf * length
        xc = bp.x + dx_bend * (tf ** 1.4)
        yc = bp.y + dy_bend * (tf ** 1.4)
        for k in range(segs):
            a = 2.0 * math.pi * k / segs + (ri * 0.10)
            jag = 1.0 + 0.22 * math.sin(a * 3.0 + seed + ri) + 0.08 * rng.uniform(-1, 1)
            px = xc + math.cos(a) * rr * jag
            py = yc + math.sin(a) * rr * jag
            ring.append(bm.verts.new(Vector((px, py, zc))))
        v_rings.append(ring)

    tip = bm.verts.new(Vector((bp.x + dx_bend, bp.y + dy_bend, bp.z - length)))
    bm.faces.new(v_rings[0])
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    last = v_rings[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((last[k], tip, last[nk]))


def bm_add_hex_crystal(bm, base_pos, direction, length, radius, seed=1):
    """Append a sharp faceted 6-sided mineral crystal prism with pyramidal tip."""
    bp = Vector(base_pos)
    z_axis = Vector(direction).normalized()
    ref = Vector((0, 0, 1)) if abs(z_axis.z) < 0.92 else Vector((1, 0, 0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    rng = random.Random(seed * 41 + 9)
    rot_off = rng.uniform(0.0, math.pi / 3.0)
    rad_scale = [rng.uniform(0.84, 1.14) for _ in range(6)]

    r_base = []
    r_shld = []
    shld_h = length * 0.72
    for k in range(6):
        a = rot_off + 2.0 * math.pi * k / 6.0
        vdir = x_axis * math.cos(a) + y_axis * math.sin(a)
        rb = radius * rad_scale[k] * 0.94
        rs = radius * rad_scale[k] * 0.78
        r_base.append(bm.verts.new(bp - z_axis * (radius * 0.45) + vdir * rb))
        r_shld.append(bm.verts.new(bp + z_axis * shld_h + vdir * rs))

    tip = bm.verts.new(bp + z_axis * length)
    bm.faces.new(list(reversed(r_base)))
    for k in range(6):
        nk = (k + 1) % 6
        bm.faces.new((r_base[k], r_base[nk], r_shld[nk], r_shld[k]))
        bm.faces.new((r_shld[k], r_shld[nk], tip))


def bm_add_moss_pad(bm, center, radii, rot_mat3=None, seed=1):
    """Append an organic low creeping moss cushion into `bm`."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=2, radius=1.0)
    rx, ry, rz = radii
    for v in tmp.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + 0.18 * math.sin(ang * 3.0 + seed) + 0.12 * math.cos(ang * 5.0 - seed * 1.3)
        bump = 1.0 + 0.14 * _hash_noise(p.x * 1.8, p.y * 1.8, p.z * 1.8, seed)
        px = p.x * rx * lobe * bump
        py = p.y * ry * lobe * bump
        pz = ((p.z ** 0.55) * rz * bump) if p.z >= 0.0 else (p.z * rz * 0.20)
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


# ---------------------------------------------------------------------------
# Canonical Modular Cavern Wall Cross-Section (Guarantees 100% Seamless Joins!)
# ---------------------------------------------------------------------------

CAVERN_Y_BACK = 1.38
# 15 dense Z-strata levels for crisp stepped karst limestone cliffs!
CAVERN_Z_SAMPLES = [
    0.00, 0.26, 0.54, 0.86, 1.18, 1.52, 1.86, 2.22,
    2.58, 2.94, 3.28, 3.58, 3.84, 4.06, 4.24,
]


def _canonical_front_y(z):
    """Shared stepped karst cliff Y profile at module seams (|X|=3.0 or corner ends)."""
    if z <= 0.30:
        return -1.06 + (z / 0.30) * 0.16
    elif z <= 1.25:
        t = (z - 0.30) / 0.95
        return -0.90 + t * 0.20
    elif z <= 2.40:
        t = (z - 1.25) / 1.15
        return -0.70 + math.sin(t * math.pi) * 0.06
    elif z <= 3.62:
        t = (z - 2.40) / 1.22
        return -0.70 - math.sin(t * math.pi * 0.84) * 0.28
    else:
        t = (z - 3.62) / 0.62
        return -0.95 + t * 0.28


def _canonical_top_z(ty):
    """Shared stepped cutaway top ridge Z profile for ty in [0..1] (0=front crest, 1=back edge)."""
    return 4.24 + math.sin(ty * math.pi) * 0.20 - ty * 0.14


def _build_closed_profile_extrusion(bm, slices):
    """Build a 100% watertight BMesh solid from a sequence of closed 3D cross-section rings."""
    n_s = len(slices)
    m = len(slices[0])
    v_slices = [[bm.verts.new(p) for p in sl] for sl in slices]

    for i in range(n_s - 1):
        ra, rb = v_slices[i], v_slices[i + 1]
        for k in range(m):
            nk = (k + 1) % m
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    for end_idx, rev in [(0, True), (n_s - 1, False)]:
        ring = v_slices[end_idx]
        c = sum((v.co for v in ring), Vector((0, 0, 0))) / float(m)
        vc = bm.verts.new(c)
        for k in range(m):
            nk = (k + 1) % m
            if rev:
                bm.faces.new((ring[nk], ring[k], vc))
            else:
                bm.faces.new((ring[k], ring[nk], vc))


def _cliff_ring_pts(x_val, seed, edge_blend, y_back=CAVERN_Y_BACK):
    """
    Generate one crisp, stratified angular karst cliff cross-section ring at fixed X.
    Combines terraced horizontal limestone bedding planes + sharp vertical buttress clefts!
    """
    pts = []
    front_top_y = 0.0
    for zi, z0 in enumerate(CAVERN_Z_SAMPLES):
        base_y = _canonical_front_y(z0)
        # Sharp vertical cliff pilasters + cleft gullies
        rib = _ridged_noise(x_val * 0.65, 0.0, z0 * 0.22, seed) * 0.26
        # Horizontal limestone bedding plane terraces
        terrace = _strata_terrace(z0, x_val, seed) * 0.18
        # Fine angular fracture facets
        crag = _hash_noise(x_val * 1.15, z0 * 1.05, 1.0, seed + 3) * 0.11
        z_w = 0.50 if zi == 0 else (0.75 if zi == len(CAVERN_Z_SAMPLES) - 1 else 1.0)
        dy = (rib + terrace + crag) * z_w * edge_blend
        py = max(-1.34, min(y_back - 0.58, base_y + dy))
        pz = z0
        if zi == len(CAVERN_Z_SAMPLES) - 1:
            pz = _canonical_top_z(0.0) + (_ridged_noise(x_val * 0.9, 0.2, 1.0, seed + 5) * 0.24) * edge_blend
            front_top_y = py
        elif zi > 0:
            pz = z0 + (_hash_noise(x_val * 1.4, z0 * 0.9, 2.0, seed + 9) * 0.06) * edge_blend
        pts.append(Vector((x_val, py, max(0.0, pz))))

    # Jagged stepped cutaway top crest (5 samples front -> back)
    top_tys = [0.20, 0.42, 0.64, 0.84, 1.00]
    for ti, ty in enumerate(top_tys):
        py = front_top_y + (y_back - front_top_y) * ty
        base_z = _canonical_top_z(ty)
        ridge = _ridged_noise(x_val * 0.85, py * 0.85, 3.0, seed + 17) * 0.22
        step_top = (0.08 if (ti in (1, 2)) else -0.04) * edge_blend
        back_damp = 0.28 if ti == len(top_tys) - 1 else 1.0
        pz = min(4.60, max(3.88, base_z + (ridge + step_top) * back_damp * edge_blend))
        pts.append(Vector((x_val, py, pz)))

    # Clean cutaway back face down to Z=0
    pts.append(Vector((x_val, y_back, 2.80)))
    pts.append(Vector((x_val, y_back, 1.40)))
    pts.append(Vector((x_val, y_back, 0.00)))
    pts.append(Vector((x_val, 0.15, 0.00)))
    return pts


def add_cavern_rubble_skirt(bm_rubble, bm_warm, bm_dark, x_range, y_fn, seed_base=100, count=18, clamp_x=None):
    """Scatter grounded angular cleaved limestone scree & fallen slab chunks at Z=0 along cliff foot."""
    rng = random.Random(seed_base)
    x0, x1 = x_range
    for i in range(count):
        t = (i + 0.5) / float(count)
        rx = x0 + (x1 - x0) * t + rng.uniform(-0.14, 0.14)
        if clamp_x is not None:
            rx = max(clamp_x[0], min(clamp_x[1], rx))
        base_y = y_fn(rx)
        rad_x = rng.uniform(0.18, 0.36)
        rad_y = rng.uniform(0.16, 0.30)
        rad_z = rng.uniform(0.14, 0.34)
        if clamp_x is not None:
            rad_x = min(rad_x, rx - clamp_x[0] - 0.01, clamp_x[1] - rx - 0.01)
            if rad_x < 0.09:
                continue
        ry = base_y + rng.uniform(-0.16, 0.12)
        rz = rad_z * 0.48
        target_bm = [bm_rubble, bm_warm, bm_dark][i % 3]
        bm_add_sculpted_rock(
            target_bm,
            Vector((rx, ry, rz)),
            (rad_x, rad_y, rad_z),
            rot_mat3=rot_deg(rng.uniform(-14, 14), rng.uniform(-14, 14), rng.uniform(0, 360)),
            seed=seed_base + i * 7,
            subdivs=1,
            flat_bottom_z=0.0,
            chiseled=0.28,
        )


def add_silver_ore_seam(bm_silver, bm_host_dark, p_start, p_end, n_shards=6, seed=200):
    """Embed a jagged fractured metallic silver-ore vein wedged inside a dark fissure collar."""
    p0 = Vector(p_start)
    p1 = Vector(p_end)
    axis = (p1 - p0).normalized()
    rng = random.Random(seed)
    for i in range(n_shards):
        tf = (i + 0.5) / float(n_shards)
        pos = p0.lerp(p1, tf) + Vector((0, rng.uniform(-0.02, 0.03), rng.uniform(-0.04, 0.04)))
        seg_len = ((p1 - p0).length / float(n_shards)) * rng.uniform(0.95, 1.35)
        yaw = math.degrees(math.atan2(axis.y, axis.x))
        pitch = math.degrees(math.asin(max(-0.99, min(0.99, axis.z))))
        # Elongated sharp metallic vein slab protruding cleanly out of cliff strata
        bm_add_karst_crag(
            bm_silver,
            pos,
            (seg_len, rng.uniform(0.14, 0.22), rng.uniform(0.08, 0.14)),
            rot_mat3=rot_deg(rng.uniform(-18, 18), -pitch + rng.uniform(-12, 12), yaw + rng.uniform(-10, 10)),
            seed=seed + i * 11,
            layers=2,
        )
        # Subtle dark mineral host rock lip bordering vein
        if i % 2 == 0:
            bm_add_sculpted_rock(
                bm_host_dark,
                pos + Vector((0.0, 0.06, -0.05)),
                (seg_len * 0.55, 0.12, 0.09),
                seed=seed + 50 + i,
                subdivs=1,
            )


def add_crystal_pocket(bm_cyan, bm_ice, bm_dark, origin, main_dir, scale=1.0, count=6, seed=300):
    """Sprout a vibrant glowing ice-blue/cyan crystal cluster nestled inside a dark fractured rock pocket."""
    rng = random.Random(seed)
    o = Vector(origin)
    mdir = Vector(main_dir).normalized()
    # Dark jagged mineral host socket around crystal base
    bm_add_sculpted_rock(bm_dark, o - mdir * (0.08 * scale), (0.20 * scale, 0.18 * scale, 0.16 * scale), seed=seed + 99, subdivs=1)
    ref = Vector((0, 0, 1)) if abs(mdir.z) < 0.9 else Vector((1, 0, 0))
    tx = ref.cross(mdir).normalized()
    ty = mdir.cross(tx).normalized()
    for i in range(count):
        if i == 0:
            cdir = mdir
            clen = 0.56 * scale
            crad = 0.078 * scale
            off = Vector((0, 0, 0))
        else:
            ang = 2.0 * math.pi * (i - 1) / max(1, count - 1) + rng.uniform(-0.28, 0.28)
            tilt = rng.uniform(0.26, 0.64)
            cdir = (mdir + (tx * math.cos(ang) + ty * math.sin(ang)) * tilt).normalized()
            clen = rng.uniform(0.26, 0.44) * scale
            crad = rng.uniform(0.044, 0.064) * scale
            off = (tx * math.cos(ang) + ty * math.sin(ang)) * (0.05 * scale)
        bm_t = bm_cyan if (i % 2 == 0) else bm_ice
        bm_add_hex_crystal(bm_t, o + off, cdir, clen, crad, seed=seed + i * 13)


# ===========================================================================
# 1. DNG_MINE_CAVERN_WALL_STRAIGHT — Cutaway Limestone Cavern Wall (6.0 x 2.8 x 4.6)
# ===========================================================================

def build_dng_mine_cavern_wall_straight():
    clear_scene()
    pal = make_mines_palette("MWall")
    objs = []

    # Primary high-detail stratified karst cliff body spanning EXACT X = [-3.0, +3.0]
    bm_wall = bmesh.new()
    n_x = 36
    slices = []
    for ix in range(n_x + 1):
        x = -3.0 + (6.0 * ix / float(n_x))
        edge_dist = 3.0 - abs(x)
        edge_blend = _smoothstep(0.0, 0.55, edge_dist)
        slices.append(_cliff_ring_pts(x, seed=11, edge_blend=edge_blend, y_back=CAVERN_Y_BACK))
    _build_closed_profile_extrusion(bm_wall, slices)
    objs.append(make_bmesh_obj("MWall_CliffBody", bm_wall, pal["rock_main"], smooth=False))

    # Angular Stratified Karst Pilasters, Horizontal Limestone Ledges & Overhanging Brow Crags!
    bm_warm = bmesh.new()
    bm_dark = bmesh.new()
    bm_rubble = bmesh.new()

    crag_specs = [
        # (center, (sx, sy, sz), rot_deg, mat_key, overhang, seed)
        # Tall vertical fractured limestone cliff ribs spanning full wall height
        (Vector((-2.15, -0.78, 1.85)), (0.92, 0.72, 2.85), (2, -5, 8), "warm", -0.18, 101),
        (Vector((-0.95, -0.76, 2.15)), (1.05, 0.68, 2.60), (-3, 6, -6), "dark", -0.22, 102),
        (Vector((0.45, -0.80, 1.75)), (1.10, 0.76, 2.95), (3, 4, 12), "warm", -0.16, 103),
        (Vector((1.88, -0.76, 2.05)), (0.98, 0.70, 2.75), (-2, -6, -9), "warm", -0.20, 104),
        # Stepped dark recessed mid-cliff strata shelves
        (Vector((-1.55, -0.82, 0.92)), (0.86, 0.64, 1.35), (4, 5, -14), "dark", -0.10, 105),
        (Vector((-0.25, -0.86, 1.15)), (0.94, 0.68, 1.55), (-3, -4, 10), "dark", -0.12, 106),
        (Vector((1.22, -0.80, 2.75)), (0.92, 0.66, 1.45), (5, -7, 15), "dark", -0.24, 107),
        # Continuous dramatic overhanging upper karst brow cornice (holding stalactites!)
        (Vector((-2.10, -0.86, 3.84)), (1.35, 0.74, 0.82), (4, -3, 4), "warm", -0.28, 108),
        (Vector((-0.72, -0.90, 3.92)), (1.42, 0.78, 0.86), (5, 3, -5), "dark", -0.30, 109),
        (Vector((0.72, -0.88, 3.88)), (1.44, 0.76, 0.84), (4, -4, 6), "warm", -0.28, 110),
        (Vector((2.08, -0.84, 3.82)), (1.28, 0.72, 0.80), (5, 4, -4), "dark", -0.26, 111),
        # Continuous overlapping jagged cutaway crest ridge along entire top (Z = 4.18..4.60)
        (Vector((-2.35, 0.22, 4.24)), (1.28, 1.15, 0.56), (2, -4, 6), "dark", 0.0, 112),
        (Vector((-1.32, 0.08, 4.34)), (1.38, 1.18, 0.54), (-2, 3, -8), "warm", 0.0, 113),
        (Vector((-0.24, 0.16, 4.30)), (1.36, 1.22, 0.56), (3, -2, 10), "dark", 0.0, 114),
        (Vector((0.84, 0.04, 4.36)), (1.40, 1.18, 0.52), (-2, 4, -6), "warm", 0.0, 115),
        (Vector((1.88, 0.18, 4.28)), (1.34, 1.16, 0.54), (2, 3, 9), "dark", 0.0, 116),
        (Vector((2.48, 0.28, 4.20)), (1.02, 1.06, 0.48), (-2, -3, -5), "warm", 0.0, 117),
    ]
    for bc, bs, brot, mkey, ovh, bseed in crag_specs:
        tbm = bm_warm if mkey == "warm" else bm_dark
        bm_add_karst_crag(tbm, bc, bs, rot_mat3=rot_deg(*brot), seed=bseed, layers=4, overhang=ovh)

    # Sharp Hanging Upper Stalactite Teeth along the overhanging -Y brow!
    stalactites = [
        (-2.46, -1.04, 3.68, 0.74, 0.12, 201),
        (-2.05, -1.12, 3.64, 0.98, 0.15, 202),
        (-1.58, -1.08, 3.70, 0.64, 0.11, 203),
        (-1.04, -1.16, 3.72, 0.92, 0.15, 204),
        (-0.52, -1.18, 3.68, 1.12, 0.17, 205),
        (-0.04, -1.10, 3.74, 0.60, 0.11, 206),
        (0.46, -1.16, 3.70, 0.88, 0.14, 207),
        (0.96, -1.18, 3.66, 1.04, 0.16, 208),
        (1.50, -1.12, 3.72, 0.70, 0.12, 209),
        (2.00, -1.14, 3.66, 0.90, 0.15, 210),
        (2.44, -1.06, 3.68, 0.66, 0.11, 211),
    ]
    for sx, sy, sz, slen, srad, sseed in stalactites:
        bm_add_stalactite(bm_warm if sseed % 2 == 0 else bm_dark, Vector((sx, sy, sz)), slen, srad, seed=sseed)

    # Grounded angular limestone rubble skirting at Z=0
    add_cavern_rubble_skirt(
        bm_rubble, bm_warm, bm_dark,
        x_range=(-2.82, 2.82),
        y_fn=lambda x: -1.12 - 0.10 * math.sin(x * 1.5),
        seed_base=300, count=20, clamp_x=(-2.97, 2.97),
    )

    # Jagged Gleaming Silver-Ore Seams wedged inside cliff strata fractures!
    bm_silver = bmesh.new()
    add_silver_ore_seam(bm_silver, bm_dark, (-2.38, -1.02, 1.18), (-1.45, -0.96, 1.82), n_shards=5, seed=401)
    add_silver_ore_seam(bm_silver, bm_dark, (-0.18, -1.04, 1.98), (0.86, -1.00, 2.54), n_shards=5, seed=402)
    add_silver_ore_seam(bm_silver, bm_dark, (1.42, -1.04, 1.24), (2.28, -0.98, 1.66), n_shards=4, seed=403)

    # Glowing Ice-Blue / Cyan Crystal Pockets sprouting from dark karst fissures!
    bm_cyan = bmesh.new()
    bm_ice = bmesh.new()
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((-1.32, -0.96, 0.62)), Vector((-0.18, -0.78, 0.62)), scale=1.10, count=6, seed=501)
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((0.36, -0.94, 1.58)), Vector((0.15, -0.82, 0.58)), scale=0.92, count=5, seed=502)
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((1.88, -0.96, 0.78)), Vector((0.22, -0.76, 0.64)), scale=1.06, count=6, seed=503)

    # Strict modular exact bounds: X=[-3.0, +3.0] (EXACT 6.00u!), Y=[-1.42, +1.38] (2.80u!), Z=[0.0, 4.60]
    for bm_chk in [bm_warm, bm_dark, bm_rubble, bm_cyan, bm_ice, bm_silver]:
        for v in bm_chk.verts:
            v.co.x = max(-2.995, min(2.995, v.co.x))
            v.co.y = max(-1.418, min(CAVERN_Y_BACK - 0.004, v.co.y))
            v.co.z = max(0.0, min(4.60, v.co.z))

    objs.append(make_bmesh_obj("MWall_RockWarm", bm_warm, pal["rock_warm"], smooth=False))
    objs.append(make_bmesh_obj("MWall_RockDark", bm_dark, pal["rock_dark"], smooth=False))
    objs.append(make_bmesh_obj("MWall_Rubble", bm_rubble, pal["rock_rubble"], smooth=False))
    objs.append(make_bmesh_obj("MWall_SilverVeins", bm_silver, pal["silver"], smooth=False))
    objs.append(make_bmesh_obj("MWall_CrysCyan", bm_cyan, pal["crys_cyan"], smooth=False))
    objs.append(make_bmesh_obj("MWall_CrysIce", bm_ice, pal["crys_ice"], smooth=False))

    _print_bbox("dng_mine_cavern_wall_straight", objs)
    export_and_verify_terrain("dng_mine_cavern_wall_straight", objs, mobile_target_tris=8500)


# ===========================================================================
# 2. DNG_MINE_CAVERN_WALL_ADIT — Cutaway Wall w/ Recessed Timber Mine Adit (6.0 x 3.0 x 4.6)
# ===========================================================================

def _add_hanging_lantern(bm_iron, bm_brass, bm_glow, mount_pt):
    """Detailed wrought-iron hanging miner's oil lantern suspended from `mount_pt`."""
    mp = Vector(mount_pt)
    bm_add_cyl_between(bm_iron, mp, mp + Vector((0, 0, -0.11)), 0.016, 0.016, segs=6)
    ring_c = mp + Vector((0, 0, -0.14))
    bm_add_cyl_between(bm_iron, ring_c + Vector((-0.032, 0, 0)), ring_c + Vector((0.032, 0, 0)), 0.016, 0.016, segs=6)
    hood_top = mp + Vector((0, 0, -0.15))
    hood_bot = mp + Vector((0, 0, -0.24))
    bm_add_cyl_between(bm_iron, hood_top, hood_bot, 0.026, 0.125, segs=8)
    gl_top = mp + Vector((0, 0, -0.24))
    gl_bot = mp + Vector((0, 0, -0.45))
    bm_add_cyl_between(bm_glow, gl_top, gl_bot, 0.088, 0.076, segs=8)
    for k in range(4):
        ang = k * math.pi * 0.5 + math.pi * 0.25
        off_t = Vector((math.cos(ang) * 0.102, math.sin(ang) * 0.102, 0))
        off_b = Vector((math.cos(ang) * 0.090, math.sin(ang) * 0.090, 0))
        bm_add_cyl_between(bm_iron, gl_top + off_t, gl_bot + off_b, 0.013, 0.013, segs=6)
    bm_add_cyl_between(bm_brass, gl_bot, mp + Vector((0, 0, -0.51)), 0.104, 0.078, segs=8)
    bm_add_cyl_between(bm_iron, mp + Vector((0, 0, -0.51)), mp + Vector((0, 0, -0.55)), 0.038, 0.012, segs=6)


def _add_wooden_crate(bm_wood_m, bm_wood_d, bm_iron, center, size, yaw_deg=0.0, open_top=False):
    """Chamfered medieval slatted ore crate with corner frame battens & iron straps."""
    c = Vector(center)
    sx, sy, sz = size
    rm = rot_deg(0, 0, yaw_deg)
    inner_sz = (sx - 0.04, sy - 0.04, sz - (0.08 if open_top else 0.03))
    inner_z = -0.025 if open_top else 0.0
    bm_add_chamfer_box(bm_wood_d, c + rm @ Vector((0, 0, inner_z)), inner_sz, rm, bevel=0.008)

    bt = 0.044
    for z_off in [-sz * 0.5 + bt * 0.5, sz * 0.5 - bt * 0.5]:
        for sy_s in [-1.0, 1.0]:
            bm_add_chamfer_box(bm_wood_m, c + rm @ Vector((0, sy_s * (sy * 0.5 - bt * 0.35), z_off)), (sx, bt, bt), rm, bevel=0.006)
        for sx_s in [-1.0, 1.0]:
            bm_add_chamfer_box(bm_wood_m, c + rm @ Vector((sx_s * (sx * 0.5 - bt * 0.35), 0, z_off)), (bt, sy, bt), rm, bevel=0.006)
    for sx_s in [-1.0, 1.0]:
        for sy_s in [-1.0, 1.0]:
            bm_add_chamfer_box(
                bm_wood_m,
                c + rm @ Vector((sx_s * (sx * 0.5 - bt * 0.35), sy_s * (sy * 0.5 - bt * 0.35), 0)),
                (bt, bt, sz), rm, bevel=0.006,
            )
    for sy_s in [-1.0, 1.0]:
        p0 = c + rm @ Vector((-sx * 0.42, sy_s * (sy * 0.5 - 0.010), -sz * 0.42))
        p1 = c + rm @ Vector((sx * 0.42, sy_s * (sy * 0.5 - 0.010), sz * 0.42))
        bm_add_beam_between(bm_wood_m, p0, p1, 0.036, 0.024, up_hint=rm @ Vector((0, sy_s, 0)), bevel=0.004)
    for sx_s in [-1.0, 1.0]:
        for sy_s in [-1.0, 1.0]:
            bm_add_chamfer_box(
                bm_iron,
                c + rm @ Vector((sx_s * (sx * 0.5 - 0.012), sy_s * (sy * 0.5 - 0.012), sz * 0.5 - 0.035)),
                (0.058, 0.058, 0.036), rm, bevel=0.004,
            )


def _add_roman_amphora(bm_terra, bm_terra_d, base_pos, scale=1.0):
    """Lathe-turned classical Roman terracotta amphora with swollen belly, narrow neck & twin loop handles."""
    bp = Vector(base_pos)
    segs = 14
    profile = [
        (0.00, 0.062),
        (0.06, 0.084),
        (0.18, 0.150),
        (0.33, 0.196),
        (0.47, 0.182),
        (0.57, 0.114),
        (0.65, 0.074),
        (0.77, 0.068),
        (0.81, 0.095),
        (0.84, 0.088),
        (0.84, 0.054),
        (0.74, 0.048),
    ]
    rings = []
    for pz, pr in profile:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ring.append(bm_terra.verts.new(bp + Vector((math.cos(a) * pr * scale, math.sin(a) * pr * scale, pz * scale))))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_terra.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_terra.faces.new(list(reversed(rings[0])))
    bm_terra.faces.new(rings[-1])

    for sgn in [-1.0, 1.0]:
        pts = [
            bp + Vector((sgn * 0.066 * scale, 0, 0.75 * scale)),
            bp + Vector((sgn * 0.150 * scale, 0, 0.74 * scale)),
            bp + Vector((sgn * 0.174 * scale, 0, 0.63 * scale)),
            bp + Vector((sgn * 0.144 * scale, 0, 0.51 * scale)),
        ]
        rads = [0.023 * scale, 0.025 * scale, 0.025 * scale, 0.023 * scale]
        loft_tube(bm_terra_d, pts, rads, segs=7, aspect_x=1.2, aspect_y=0.8)


def _add_miners_pickaxe(bm_wood, bm_iron_b, base_pos, lean_rot):
    """Leaning medieval miner's pickaxe with stout wooden haft & gleaming forged-iron double pick head."""
    bp = Vector(base_pos)
    rm = lean_rot
    bm_add_cyl_between(bm_wood, bp, bp + rm @ Vector((0, 0, 1.08)), 0.030, 0.036, segs=8)
    hc = bp + rm @ Vector((0, 0, 0.96))
    bm_add_chamfer_box(bm_iron_b, hc, (0.11, 0.082, 0.098), rm, bevel=0.010)
    for sgn, is_adze in [(-1.0, False), (1.0, True)]:
        pts = [
            hc + rm @ Vector((sgn * 0.045, 0, 0.0)),
            hc + rm @ Vector((sgn * 0.18, 0, -0.02)),
            hc + rm @ Vector((sgn * 0.32, 0, -0.08)),
            hc + rm @ Vector((sgn * 0.42, 0, -0.15)),
        ]
        rads = [0.038, 0.032, 0.022, 0.010 if not is_adze else 0.018]
        loft_tube(bm_iron_b, pts, rads, segs=6, aspect_x=0.72, aspect_y=1.45 if is_adze else 0.92)


def build_dng_mine_cavern_wall_adit():
    clear_scene()
    pal = make_mines_palette("MAdit")
    objs = []

    ADIT_BACK = 1.48  # Clean unified back wall matching 3.0u depth (-1.50..+1.50)

    # 1. Left & Right Stratified Cliff Wings + Overhanging Rock Arch Brow above Adit Opening
    bm_wall = bmesh.new()
    for wing_x0, wing_x1, wseed, is_left in [(-3.00, -1.04, 21, True), (1.04, 3.00, 27, False)]:
        n_w = 14
        wslices = []
        for ix in range(n_w + 1):
            x = wing_x0 + (wing_x1 - wing_x0) * (ix / float(n_w))
            edge_dist = (x - wing_x0) if is_left else (wing_x1 - x)
            eb = _smoothstep(0.0, 0.55, edge_dist)
            jamb_dist = (wing_x1 - x) if is_left else (x - wing_x0)
            jb = _smoothstep(0.0, 0.34, jamb_dist)
            # Smoothly transition back plane from CAVERN_Y_BACK at outer seam to ADIT_BACK near adit!
            y_bk = CAVERN_Y_BACK + (ADIT_BACK - CAVERN_Y_BACK) * _smoothstep(0.4, 1.4, edge_dist)
            wslices.append(_cliff_ring_pts(x, seed=wseed, edge_blend=eb * (0.35 + 0.65 * jb), y_back=y_bk))
        _build_closed_profile_extrusion(bm_wall, wslices)

    # Upper overhanging stratified rock bridge spanning across adit opening (X=-1.26..+1.26, Z=2.24..4.55)
    n_b = 14
    bslices = []
    brow_zs = [2.26, 2.60, 2.96, 3.32, 3.64, 3.94, 4.24]
    for ix in range(n_b + 1):
        x = -1.26 + 2.52 * (ix / float(n_b))
        mb = math.sin(math.pi * ix / float(n_b))
        ring = []
        top_y_f = -0.82
        for zi, z0 in enumerate(brow_zs):
            base_y = _canonical_front_y(z0)
            ny = _ridged_noise(x * 0.75, 0.0, z0 * 0.35, 33) * 0.22 + _strata_terrace(z0, x, 33) * 0.14 - 0.08 * mb
            py = max(-1.26, min(0.20, base_y + ny))
            pz = z0 + (_hash_noise(x * 1.4, z0, 2.0, 35) * 0.06 if zi > 0 else 0.0)
            if zi == len(brow_zs) - 1:
                top_y_f = py
            ring.append(Vector((x, py, pz)))
        for ti, ty in enumerate([0.22, 0.46, 0.72, 1.0]):
            py = top_y_f + (ADIT_BACK - top_y_f) * ty
            pz = min(4.60, _canonical_top_z(ty) + _ridged_noise(x * 0.9, py * 0.9, 3.0, 39) * (0.20 if ti < 3 else 0.05))
            ring.append(Vector((x, py, pz)))
        ring.append(Vector((x, ADIT_BACK, 3.20)))
        ring.append(Vector((x, ADIT_BACK, 2.26)))
        ring.append(Vector((x, 0.20, 2.26)))
        bslices.append(ring)
    _build_closed_profile_extrusion(bm_wall, bslices)

    # Flush unified rear stone wall backing behind the adit tunnel (matches rock_main cleanly on the back!)
    bm_add_chamfer_box(bm_wall, Vector((0.0, ADIT_BACK - 0.08, 1.18)), (2.46, 0.16, 2.36), bevel=0.015)
    objs.append(make_bmesh_obj("MAdit_CliffBody", bm_wall, pal["rock_main"], smooth=False))

    # 2. Recessed Dark Mine Side-Tunnel Enclosure (recessed cleanly INSIDE the back casing!)
    bm_tunnel = bmesh.new()
    bm_void = bmesh.new()
    bm_add_chamfer_box(bm_tunnel, Vector((0.0, 0.10, 0.03)), (2.36, 2.66, 0.06), bevel=0.015)
    bm_add_chamfer_box(bm_tunnel, Vector((-1.08, 0.30, 1.15)), (0.22, 2.12, 2.28), bevel=0.02)
    bm_add_chamfer_box(bm_tunnel, Vector((1.08, 0.30, 1.15)), (0.22, 2.12, 2.28), bevel=0.02)
    bm_add_chamfer_box(bm_tunnel, Vector((0.0, 0.30, 2.24)), (2.34, 2.12, 0.20), bevel=0.02)
    # Pitch-black deep subterranean recess plate sitting inside back wall at Y = +1.34
    bm_add_chamfer_box(bm_void, Vector((0.0, 1.32, 1.12)), (1.96, 0.06, 2.16), bevel=0.0)
    objs.append(make_bmesh_obj("MAdit_TunnelRock", bm_tunnel, pal["rock_deep"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_TunnelVoid", bm_void, pal["rock_void"], smooth=False))

    # 3. Heavy Oak Timber Mine Portal Framing (Outer + Recessed Inner Timber Bents!)
    bm_wood_d = bmesh.new()
    bm_wood_m = bmesh.new()
    bm_wood_l = bmesh.new()
    bm_iron = bmesh.new()
    bm_iron_b = bmesh.new()
    bm_brass = bmesh.new()
    bm_glow = bmesh.new()
    bm_rubble = bmesh.new()

    PORTAL_Y = -0.84
    POST_X = 0.98
    LINTEL_Z = 2.18
    for sgn in [-1.0, 1.0]:
        bm_add_chamfer_box(bm_rubble, Vector((sgn * POST_X, PORTAL_Y, 0.10)), (0.34, 0.34, 0.20), bevel=0.02)
        bm_add_beam_between(
            bm_wood_m,
            Vector((sgn * POST_X, PORTAL_Y, 0.16)),
            Vector((sgn * (POST_X - 0.06), PORTAL_Y, LINTEL_Z)),
            0.22, 0.22, up_hint=Vector((0, 1, 0)), bevel=0.016,
        )
        bm_add_beam_between(
            bm_wood_d,
            Vector((sgn * (POST_X - 0.05), PORTAL_Y, LINTEL_Z - 0.64)),
            Vector((sgn * (POST_X - 0.64), PORTAL_Y, LINTEL_Z - 0.04)),
            0.14, 0.14, up_hint=Vector((0, 1, 0)), bevel=0.012,
        )
        bm_add_chamfer_box(bm_iron, Vector((sgn * (POST_X - 0.06), PORTAL_Y - 0.125, LINTEL_Z - 0.06)), (0.20, 0.024, 0.26), bevel=0.004)
        bm_add_chamfer_box(bm_iron_b, Vector((sgn * (POST_X - 0.06), PORTAL_Y - 0.145, LINTEL_Z + 0.01)), (0.04, 0.024, 0.04), bevel=0.004)
        bm_add_chamfer_box(bm_iron_b, Vector((sgn * (POST_X - 0.06), PORTAL_Y - 0.145, LINTEL_Z - 0.12)), (0.04, 0.024, 0.04), bevel=0.004)

    # Heavy oak lintel beam across the opening
    bm_add_chamfer_box(bm_wood_d, Vector((0.0, PORTAL_Y, LINTEL_Z + 0.08)), (2.48, 0.26, 0.24), bevel=0.018)

    # Recessed inner timber portal + overhead timber lagging planks
    INNER_Y = 0.18
    for sgn in [-1.0, 1.0]:
        bm_add_chamfer_box(bm_wood_d, Vector((sgn * 0.94, INNER_Y, 1.08)), (0.18, 0.18, 2.16), bevel=0.012)
        bm_add_chamfer_box(bm_wood_m, Vector((sgn * 0.90, -0.32, LINTEL_Z + 0.02)), (0.14, 1.15, 0.14), bevel=0.010)
    bm_add_chamfer_box(bm_wood_d, Vector((0.0, INNER_Y, LINTEL_Z + 0.04)), (2.10, 0.20, 0.20), bevel=0.012)
    for pi in range(5):
        px = -0.76 + pi * 0.38
        bm_add_chamfer_box(bm_wood_l, Vector((px, -0.30, LINTEL_Z + 0.18)), (0.28, 1.38, 0.06), bevel=0.008)

    # Warm Glowing Hanging Oil Lantern suspended on RIGHT timber post!
    bm_add_beam_between(bm_iron, Vector((0.94, PORTAL_Y - 0.06, 2.02)), Vector((0.94, PORTAL_Y - 0.38, 2.04)), 0.036, 0.036, bevel=0.005)
    bm_add_beam_between(bm_iron, Vector((0.94, PORTAL_Y - 0.06, 1.80)), Vector((0.94, PORTAL_Y - 0.28, 2.02)), 0.026, 0.026, bevel=0.004)
    _add_hanging_lantern(bm_iron, bm_brass, bm_glow, Vector((0.94, PORTAL_Y - 0.36, 2.02)))

    # 4. Angular Karst Cliff Crags, Overhanging Brow, Stalactites, Silver Ore & Crystal Pockets
    bm_warm = bmesh.new()
    bm_dark = bmesh.new()
    bm_silver = bmesh.new()
    bm_cyan = bmesh.new()
    bm_ice = bmesh.new()

    wing_crags = [
        (Vector((-2.15, -0.78, 1.82)), (1.05, 0.72, 2.80), (2, -5, 8), "warm", -0.18, 601),
        (Vector((-1.42, -0.78, 2.65)), (0.76, 0.64, 1.70), (-3, 5, -8), "dark", -0.22, 602),
        (Vector((2.15, -0.78, 1.88)), (1.04, 0.72, 2.75), (-2, 6, -10), "warm", -0.18, 603),
        (Vector((1.42, -0.78, 2.68)), (0.76, 0.64, 1.65), (4, -5, 10), "dark", -0.22, 604),
        # Continuous jagged overhanging rock brow right above the timber portal!
        (Vector((-2.02, -0.88, 3.84)), (1.36, 0.74, 0.84), (4, -3, 5), "warm", -0.28, 605),
        (Vector((-0.66, -0.92, 3.78)), (1.38, 0.78, 0.92), (5, 3, -6), "warm", -0.32, 606),
        (Vector((0.68, -0.92, 3.80)), (1.38, 0.76, 0.90), (4, -4, 7), "dark", -0.30, 607),
        (Vector((2.02, -0.86, 3.82)), (1.34, 0.74, 0.82), (5, 4, -5), "warm", -0.28, 608),
        # Continuous overlapping stepped cutaway crest ridge along entire top
        (Vector((-2.34, 0.24, 4.24)), (1.28, 1.14, 0.54), (2, -3, 7), "dark", 0.0, 609),
        (Vector((-1.28, 0.12, 4.34)), (1.40, 1.18, 0.54), (-2, 3, -8), "warm", 0.0, 610),
        (Vector((-0.18, 0.18, 4.30)), (1.42, 1.22, 0.54), (3, -2, 9), "dark", 0.0, 611),
        (Vector((0.92, 0.08, 4.35)), (1.40, 1.18, 0.52), (-2, 4, -7), "warm", 0.0, 612),
        (Vector((1.96, 0.20, 4.28)), (1.32, 1.14, 0.54), (2, 3, 10), "dark", 0.0, 613),
        (Vector((2.48, 0.28, 4.20)), (1.02, 1.06, 0.48), (-2, -3, -5), "warm", 0.0, 614),
    ]
    for rc, rs, rrot, mkey, ovh, rseed in wing_crags:
        bm_add_karst_crag(bm_warm if mkey == "warm" else bm_dark, rc, rs, rot_mat3=rot_deg(*rrot), seed=rseed, layers=4, overhang=ovh)

    for sx, sy, sz, slen, srad, sseed in [
        (-2.46, -1.06, 3.70, 0.78, 0.13, 621),
        (-1.86, -1.12, 3.66, 0.94, 0.15, 622),
        (-1.14, -1.12, 3.68, 0.76, 0.13, 623),
        (-0.42, -1.16, 3.64, 0.88, 0.15, 624),
        (0.28, -1.14, 3.66, 0.80, 0.13, 625),
        (0.98, -1.12, 3.68, 0.86, 0.14, 626),
        (1.76, -1.10, 3.66, 0.92, 0.15, 627),
        (2.44, -1.04, 3.68, 0.68, 0.12, 628),
    ]:
        bm_add_stalactite(bm_warm if sseed % 2 == 0 else bm_dark, Vector((sx, sy, sz)), slen, srad, seed=sseed)

    add_cavern_rubble_skirt(
        bm_rubble, bm_warm, bm_dark,
        x_range=(-2.82, -1.22), y_fn=lambda x: -1.14, seed_base=640, count=7, clamp_x=(-2.97, -1.15),
    )
    add_cavern_rubble_skirt(
        bm_rubble, bm_warm, bm_dark,
        x_range=(1.22, 2.82), y_fn=lambda x: -1.14, seed_base=660, count=7, clamp_x=(1.15, 2.97),
    )

    add_silver_ore_seam(bm_silver, bm_dark, (-2.42, -1.02, 1.38), (-1.75, -0.98, 1.82), n_shards=4, seed=680)
    add_silver_ore_seam(bm_silver, bm_dark, (1.82, -1.02, 1.72), (2.48, -0.98, 2.12), n_shards=4, seed=681)
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((-1.96, -1.04, 2.28)), Vector((-0.25, -0.78, 0.58)), scale=1.02, count=5, seed=690)
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((2.26, -1.06, 0.98)), Vector((0.28, -0.76, 0.60)), scale=0.96, count=5, seed=691)

    # 5. Storytelling Props beside the Adit Opening (concept_v2_11a!)
    _add_wooden_crate(bm_wood_m, bm_wood_d, bm_iron, Vector((-1.62, -1.20, 0.28)), (0.64, 0.56, 0.56), yaw_deg=14.0, open_top=True)
    for oi, (ox, oy, oz, is_s) in enumerate([
        (-1.72, -1.20, 0.55, False), (-1.52, -1.16, 0.56, True),
        (-1.62, -1.26, 0.58, True), (-1.60, -1.12, 0.54, False),
    ]):
        bm_add_sculpted_rock(bm_silver if is_s else bm_dark, Vector((ox, oy, oz)), (0.11, 0.09, 0.09), seed=700 + oi, subdivs=1)
    _add_wooden_crate(bm_wood_l, bm_wood_d, bm_iron, Vector((-2.28, -1.28, 0.22)), (0.46, 0.44, 0.44), yaw_deg=-18.0, open_top=False)

    # Miner's Pickaxe leaning against right timber post
    _add_miners_pickaxe(bm_wood_l, bm_iron_b, Vector((1.24, -1.30, 0.03)), rot_deg(-18, -14, 22))

    # Roman Terracotta Amphora standing beside right rock cheek
    bm_terra = bmesh.new()
    bm_terra_d = bmesh.new()
    _add_roman_amphora(bm_terra, bm_terra_d, Vector((1.70, -1.26, 0.01)), scale=0.94)

    # Strict bounds: X=[-3.0, +3.0], Y=[-1.52, +1.48] (3.00u!), Z=[0.0, 4.60]
    for bm_chk in [bm_warm, bm_dark, bm_rubble, bm_cyan, bm_ice, bm_silver]:
        for v in bm_chk.verts:
            v.co.x = max(-2.995, min(2.995, v.co.x))
            v.co.y = max(-1.515, min(ADIT_BACK - 0.004, v.co.y))
            v.co.z = max(0.0, min(4.60, v.co.z))

    objs.append(make_bmesh_obj("MAdit_RockWarm", bm_warm, pal["rock_warm"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_RockDark", bm_dark, pal["rock_dark"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_Rubble", bm_rubble, pal["rock_rubble"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_WoodDark", bm_wood_d, pal["wood_dark"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_WoodMid", bm_wood_m, pal["wood_mid"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_WoodLight", bm_wood_l, pal["wood_light"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_Iron", bm_iron, pal["iron"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_IronBright", bm_iron_b, pal["iron_bright"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_Brass", bm_brass, pal["brass"], smooth=True))
    objs.append(make_bmesh_obj("MAdit_LanternGlow", bm_glow, pal["lantern_glow"], smooth=True))
    objs.append(make_bmesh_obj("MAdit_SilverVeins", bm_silver, pal["silver"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_CrysCyan", bm_cyan, pal["crys_cyan"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_CrysIce", bm_ice, pal["crys_ice"], smooth=False))
    objs.append(make_bmesh_obj("MAdit_Amphora", bm_terra, pal["terracotta"], smooth=True))
    objs.append(make_bmesh_obj("MAdit_AmphoraHandles", bm_terra_d, pal["terracotta_d"], smooth=True))

    _print_bbox("dng_mine_cavern_wall_adit", objs)
    export_and_verify_terrain("dng_mine_cavern_wall_adit", objs, mobile_target_tris=8500)


# ===========================================================================
# 3. DNG_MINE_CAVERN_CORNER — 90-Degree Cutaway Cavern Corner (5.2 x 5.2 x 4.6)
# ===========================================================================

def build_dng_mine_cavern_corner():
    clear_scene()
    pal = make_mines_palette("MCorner")
    objs = []

    BACK_C = 2.60
    PIVOT = Vector((-0.55, -0.55))

    bm_wall = bmesh.new()
    slices = []

    def _corner_slice_along_ray(origin_xy, dir_xy, back_xy, s_param, edge_blend, seed=41):
        ring = []
        front_top_xy = origin_xy.copy()
        for zi, z0 in enumerate(CAVERN_Z_SAMPLES):
            canon_depth = CAVERN_Y_BACK - _canonical_front_y(z0)
            rib = _ridged_noise(s_param * 0.65, 0.0, z0 * 0.22, seed) * 0.25
            terrace = _strata_terrace(z0, s_param, seed) * 0.17
            micro = _hash_noise(s_param * 1.1, z0 * 1.0, 1.0, seed + 3) * 0.11
            z_w = 0.50 if zi == 0 else (0.75 if zi == len(CAVERN_Z_SAMPLES) - 1 else 1.0)
            tot_len = (back_xy - origin_xy).length
            depth = min(tot_len - 0.18, max(0.75, canon_depth - (rib + terrace + micro) * z_w * edge_blend))
            pxy = back_xy - dir_xy * depth
            pz = z0
            if zi == len(CAVERN_Z_SAMPLES) - 1:
                pz = _canonical_top_z(0.0) + (_ridged_noise(s_param * 0.85, 0.2, 1.0, seed + 5) * 0.24) * edge_blend
                front_top_xy = pxy
            elif zi > 0:
                pz = z0 + (_hash_noise(s_param * 1.3, z0 * 0.9, 2.0, seed + 9) * 0.06) * edge_blend
            ring.append(Vector((pxy.x, pxy.y, max(0.0, pz))))

        top_tys = [0.20, 0.42, 0.64, 0.84, 1.00]
        for ti, ty in enumerate(top_tys):
            pxy = front_top_xy.lerp(back_xy, ty)
            base_z = _canonical_top_z(ty)
            ridge = _ridged_noise(pxy.x * 0.85, pxy.y * 0.85, 3.0, seed + 17) * 0.22
            step_top = (0.08 if (ti in (1, 2)) else -0.04) * edge_blend
            back_damp = 0.28 if ti == len(top_tys) - 1 else 1.0
            pz = min(4.60, max(3.88, base_z + (ridge + step_top) * back_damp * edge_blend))
            ring.append(Vector((pxy.x, pxy.y, pz)))

        ring.append(Vector((back_xy.x, back_xy.y, 2.80)))
        ring.append(Vector((back_xy.x, back_xy.y, 1.40)))
        ring.append(Vector((back_xy.x, back_xy.y, 0.00)))
        mid_b = front_top_xy.lerp(back_xy, 0.50)
        ring.append(Vector((mid_b.x, mid_b.y, 0.00)))
        return ring

    n_arm = 11
    for i in range(n_arm):
        x = -2.60 + (2.05 * i / float(n_arm))
        eb = _smoothstep(0.0, 0.55, x - (-2.60))
        slices.append(_corner_slice_along_ray(
            Vector((x, -0.55)), Vector((0.0, 1.0)), Vector((x, BACK_C)),
            s_param=x + 2.60, edge_blend=eb, seed=41,
        ))

    n_turn = 20
    for i in range(n_turn + 1):
        phi = (math.pi * 0.5) * (1.0 - i / float(n_turn))
        dxy = Vector((math.cos(phi), math.sin(phi)))
        tx = (BACK_C - PIVOT.x) / max(1e-5, dxy.x)
        ty = (BACK_C - PIVOT.y) / max(1e-5, dxy.y)
        back_xy = PIVOT + dxy * min(tx, ty)
        s_val = 2.05 + (i / float(n_turn)) * 3.10
        slices.append(_corner_slice_along_ray(PIVOT, dxy, back_xy, s_param=s_val, edge_blend=1.0, seed=41))

    for i in range(1, n_arm + 1):
        y = -0.55 - (2.05 * i / float(n_arm))
        eb = _smoothstep(0.0, 0.55, y - (-2.60))
        s_val = 5.15 + (2.05 * i / float(n_arm))
        slices.append(_corner_slice_along_ray(
            Vector((-0.55, y)), Vector((1.0, 0.0)), Vector((BACK_C, y)),
            s_param=s_val, edge_blend=eb, seed=41,
        ))

    _build_closed_profile_extrusion(bm_wall, slices)
    objs.append(make_bmesh_obj("MCorner_CliffBody", bm_wall, pal["rock_main"], smooth=False))

    # Angular Stratified Karst Buttresses & Cutaway Crest Ridges wrapping the 90-degree corner
    bm_warm = bmesh.new()
    bm_dark = bmesh.new()
    bm_rubble = bmesh.new()
    bm_silver = bmesh.new()
    bm_cyan = bmesh.new()
    bm_ice = bmesh.new()

    corner_crags = [
        # North arm vertical stratified ribs
        (Vector((-1.72, 0.44, 1.85)), (0.98, 0.72, 2.85), (2, -5, 8), "warm", -0.18, 801),
        (Vector((-0.78, 0.50, 2.25)), (0.92, 0.68, 2.55), (-3, 5, -8), "dark", -0.20, 802),
        # Concave corner inner limestone ribs
        (Vector((0.30, 0.54, 1.75)), (0.96, 0.92, 2.90), (3, -4, 42), "warm", -0.16, 803),
        (Vector((0.66, 0.66, 2.35)), (1.02, 1.02, 2.65), (-3, 4, 48), "dark", -0.20, 804),
        (Vector((0.54, 0.22, 1.95)), (0.88, 0.92, 2.75), (4, 5, 36), "warm", -0.18, 805),
        # East arm vertical stratified ribs
        (Vector((0.48, -0.78, 2.20)), (0.68, 0.94, 2.55), (5, -3, 82), "dark", -0.20, 806),
        (Vector((0.44, -1.72, 1.82)), (0.72, 0.98, 2.85), (-4, 4, 94), "warm", -0.18, 807),
        # Continuous overhanging upper brow shelves around the 90-deg corner!
        (Vector((-1.70, 0.34, 3.84)), (1.30, 0.74, 0.82), (4, -3, 6), "warm", -0.28, 808),
        (Vector((-0.46, 0.38, 3.88)), (1.22, 0.76, 0.86), (4, 4, 20), "dark", -0.28, 809),
        (Vector((0.38, 0.38, 3.86)), (1.18, 1.18, 0.86), (5, -5, 45), "warm", -0.28, 810),
        (Vector((0.38, -0.50, 3.88)), (0.76, 1.22, 0.86), (4, 5, 74), "dark", -0.28, 811),
        (Vector((0.34, -1.70, 3.84)), (0.74, 1.30, 0.82), (5, -4, 88), "warm", -0.28, 812),
        # Continuous overlapping stepped cutaway crest ridge around the entire 90-deg corner!
        (Vector((-2.02, 1.52, 4.24)), (1.20, 1.18, 0.54), (2, -3, 6), "dark", 0.0, 813),
        (Vector((-0.96, 1.44, 4.34)), (1.36, 1.24, 0.54), (-2, 3, -8), "warm", 0.0, 814),
        (Vector((0.26, 1.48, 4.32)), (1.42, 1.26, 0.54), (3, -2, 22), "dark", 0.0, 815),
        (Vector((1.42, 1.42, 4.36)), (1.58, 1.58, 0.52), (-2, 3, 45), "warm", 0.0, 816),
        (Vector((1.48, 0.24, 4.32)), (1.26, 1.42, 0.54), (2, 3, 68), "dark", 0.0, 817),
        (Vector((1.44, -0.96, 4.34)), (1.24, 1.36, 0.54), (-3, 2, 82), "warm", 0.0, 818),
        (Vector((1.52, -2.02, 4.24)), (1.18, 1.20, 0.54), (2, -2, 86), "dark", 0.0, 819),
    ]
    for bc, bs, brot, mkey, ovh, bseed in corner_crags:
        bm_add_karst_crag(bm_warm if mkey == "warm" else bm_dark, bc, bs, rot_mat3=rot_deg(*brot), seed=bseed, layers=4, overhang=ovh)

    # Hanging stalactites curving around inner high corner brow
    for sx, sy, sz, slen, srad, sseed in [
        (-2.14, 0.16, 3.68, 0.80, 0.13, 821),
        (-1.42, 0.10, 3.70, 0.98, 0.15, 822),
        (-0.74, 0.14, 3.72, 0.74, 0.13, 823),
        (-0.10, 0.18, 3.72, 1.08, 0.16, 824),
        (0.22, 0.22, 3.70, 0.92, 0.15, 825),
        (0.18, -0.22, 3.72, 0.96, 0.15, 826),
        (0.14, -0.82, 3.70, 0.76, 0.13, 827),
        (0.10, -1.48, 3.68, 0.94, 0.15, 828),
        (0.16, -2.14, 3.68, 0.74, 0.12, 829),
    ]:
        bm_add_stalactite(bm_warm if sseed % 2 == 0 else bm_dark, Vector((sx, sy, sz)), slen, srad, seed=sseed)

    # Fallen angular rubble skirting curving along both arms & inner bay
    rng = random.Random(850)
    rubble_pts = [
        (-2.28, 0.12), (-1.82, 0.04), (-1.35, 0.08), (-0.88, 0.02),
        (-0.42, -0.02), (-0.08, -0.18), (0.04, -0.45), (-0.28, -0.35),
        (0.06, -0.92), (0.04, -1.42), (0.10, -1.88), (0.14, -2.28),
    ]
    for ri, (rx, ry) in enumerate(rubble_pts):
        rad_x = rng.uniform(0.20, 0.36)
        rad_y = rng.uniform(0.18, 0.34)
        rad_z = rng.uniform(0.15, 0.34)
        tbm = [bm_rubble, bm_warm, bm_dark][ri % 3]
        bm_add_sculpted_rock(
            tbm, Vector((rx, ry, rad_z * 0.48)), (rad_x, rad_y, rad_z),
            rot_mat3=rot_deg(rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(0, 360)),
            seed=860 + ri * 7, subdivs=1, flat_bottom_z=0.0,
        )

    # Embedded jagged silver ore seams on both arms
    add_silver_ore_seam(bm_silver, bm_dark, (-2.05, 0.22, 1.32), (-1.35, 0.24, 1.78), n_shards=4, seed=880)
    add_silver_ore_seam(bm_silver, bm_dark, (0.22, -1.35, 1.56), (0.24, -2.05, 1.98), n_shards=4, seed=881)

    # Hero Glowing Cyan Crystal Pockets tucked into the concave corner cleft & flanking arms!
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((0.06, 0.06, 0.74)), Vector((-0.62, -0.62, 0.58)), scale=1.45, count=7, seed=890)
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((-1.15, 0.22, 1.82)), Vector((-0.12, -0.82, 0.56)), scale=1.08, count=5, seed=891)
    add_crystal_pocket(bm_cyan, bm_ice, bm_dark, Vector((0.20, -1.05, 0.88)), Vector((-0.82, -0.15, 0.55)), scale=1.18, count=6, seed=892)

    for bm_chk in [bm_warm, bm_dark, bm_rubble]:
        for v in bm_chk.verts:
            v.co.x = max(-2.595, min(2.595, v.co.x))
            v.co.y = max(-2.595, min(2.595, v.co.y))
            v.co.z = max(0.0, min(4.60, v.co.z))

    objs.append(make_bmesh_obj("MCorner_RockWarm", bm_warm, pal["rock_warm"], smooth=False))
    objs.append(make_bmesh_obj("MCorner_RockDark", bm_dark, pal["rock_dark"], smooth=False))
    objs.append(make_bmesh_obj("MCorner_Rubble", bm_rubble, pal["rock_rubble"], smooth=False))
    objs.append(make_bmesh_obj("MCorner_SilverVeins", bm_silver, pal["silver"], smooth=False))
    objs.append(make_bmesh_obj("MCorner_CrysCyan", bm_cyan, pal["crys_cyan"], smooth=False))
    objs.append(make_bmesh_obj("MCorner_CrysIce", bm_ice, pal["crys_ice"], smooth=False))

    _print_bbox("dng_mine_cavern_corner", objs)
    export_and_verify_terrain("dng_mine_cavern_corner", objs, mobile_target_tris=8500)


# ===========================================================================
# 4. DNG_MINE_RAIL_CURVE_SWITCH — Branching Iron Minecart Rail Switch (4.2 x 4.2 x 0.24)
# ===========================================================================

def _extrude_rail_along_polyline(bm_foot, bm_head, pts, z_base, foot_w=0.058, foot_h=0.022, head_w=0.034, head_h=0.056):
    """Extrude a clean watertight two-tier flanged forged-iron mine rail along a 2D/3D polyline."""
    n = len(pts)
    if n < 2:
        return

    def _extrude_strip(bm, w, z0, z1):
        rings = []
        for i, pt in enumerate(pts):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == n - 1:
                t = pts[-1] - pts[-2]
            else:
                t = pts[i + 1] - pts[i - 1]
            t = Vector((t.x, t.y, 0.0)).normalized()
            side = Vector((-t.y, t.x, 0.0))
            hw = w * 0.5
            r = [
                bm.verts.new(Vector((pt.x - side.x * hw, pt.y - side.y * hw, z0))),
                bm.verts.new(Vector((pt.x + side.x * hw, pt.y + side.y * hw, z0))),
                bm.verts.new(Vector((pt.x + side.x * hw, pt.y + side.y * hw, z1))),
                bm.verts.new(Vector((pt.x - side.x * hw, pt.y - side.y * hw, z1))),
            ]
            rings.append(r)
        for i in range(n - 1):
            ra, rb = rings[i], rings[i + 1]
            for k in range(4):
                nk = (k + 1) % 4
                bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    _extrude_strip(bm_foot, foot_w, z_base, z_base + foot_h)
    _extrude_strip(bm_head, head_w, z_base + foot_h - 0.002, z_base + foot_h + head_h)


def build_dng_mine_rail_curve_switch():
    clear_scene()
    pal = make_mines_palette("MRail")
    objs = []

    GAUGE = 0.56
    HG = GAUGE * 0.5
    Y0 = -1.18
    X_TAN = -1.55
    R_CURVE = 2.38
    ARC_END = math.radians(45.0)
    CX, CY = X_TAN, Y0 + R_CURVE

    BED_TOP_Z = 0.048
    TIE_BOT_Z = 0.026
    TIE_TOP_Z = 0.098
    RAIL_BASE_Z = TIE_TOP_Z

    def _branch_center_and_tangent(s):
        arc_len = R_CURVE * ARC_END
        if s <= arc_len:
            a = s / R_CURVE
            p = Vector((CX + R_CURVE * math.sin(a), CY - R_CURVE * math.cos(a), 0.0))
            t = Vector((math.cos(a), math.sin(a), 0.0))
        else:
            rem = s - arc_len
            p0 = Vector((CX + R_CURVE * math.sin(ARC_END), CY - R_CURVE * math.cos(ARC_END), 0.0))
            t = Vector((math.cos(ARC_END), math.sin(ARC_END), 0.0))
            p = p0 + t * rem
        n = Vector((-t.y, t.x, 0.0))
        return p, t, n

    ARC_LEN = R_CURVE * ARC_END
    BRANCH_EXT = 2.68
    BRANCH_TOT = ARC_LEN + BRANCH_EXT

    # 1. Organic Y-Shaped Gravel Ballast Bed
    bm_bed = bmesh.new()

    def _add_ballast_strip(center_pts, half_w_list, top_z):
        n = len(center_pts)
        rings = []
        for i, (pt, hw) in enumerate(zip(center_pts, half_w_list)):
            if i == 0:
                t = center_pts[1] - center_pts[0]
            elif i == n - 1:
                t = center_pts[-1] - center_pts[-2]
            else:
                t = center_pts[i + 1] - center_pts[i - 1]
            t = Vector((t.x, t.y, 0.0)).normalized()
            side = Vector((-t.y, t.x, 0.0))
            hw_bot = hw + 0.16
            jit_l = 0.03 * math.sin(i * 1.9 + 0.4)
            jit_r = 0.03 * math.cos(i * 2.3 - 0.7)
            r = [
                bm_bed.verts.new(Vector((pt.x - side.x * (hw_bot + jit_l), pt.y - side.y * (hw_bot + jit_l), 0.0))),
                bm_bed.verts.new(Vector((pt.x + side.x * (hw_bot + jit_r), pt.y + side.y * (hw_bot + jit_r), 0.0))),
                bm_bed.verts.new(Vector((pt.x + side.x * (hw + jit_r * 0.5), pt.y + side.y * (hw + jit_r * 0.5), top_z))),
                bm_bed.verts.new(Vector((pt.x - side.x * (hw + jit_l * 0.5), pt.y - side.y * (hw + jit_l * 0.5), top_z))),
            ]
            rings.append(r)
        for i in range(n - 1):
            ra, rb = rings[i], rings[i + 1]
            for k in range(4):
                nk = (k + 1) % 4
                bm_bed.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_bed.faces.new(list(reversed(rings[0])))
        bm_bed.faces.new(rings[-1])

    s_pts = [Vector((-2.06 + 4.12 * i / 16.0, Y0, 0.0)) for i in range(17)]
    _add_ballast_strip(s_pts, [0.64] * 17, BED_TOP_Z)
    b_pts = [_branch_center_and_tangent(0.35 + (BRANCH_TOT - 0.35) * i / 18.0)[0] for i in range(19)]
    _add_ballast_strip(b_pts, [0.60] * 19, BED_TOP_Z - 0.004)
    bm_add_chamfer_box(bm_bed, Vector((X_TAN + 0.16, Y0 - 0.78, 0.022)), (0.68, 0.52, 0.044), bevel=0.020)

    for v in bm_bed.verts:
        v.co.x = max(-2.095, min(2.095, v.co.x))
        v.co.y = max(-2.095, min(2.095, v.co.y))
        v.co.z = max(0.0, v.co.z)

    # 2. Weathered Oak Timber Sleepers + Iron Tie Plates
    bm_wood_d = bmesh.new()
    bm_wood_m = bmesh.new()
    bm_iron = bmesh.new()
    bm_iron_b = bmesh.new()
    bm_brass = bmesh.new()

    TIE_H = TIE_TOP_Z - TIE_BOT_Z
    TIE_ZC = 0.5 * (TIE_BOT_Z + TIE_TOP_Z)
    rng = random.Random(901)

    n_s_ties = 15
    for ti in range(n_s_ties):
        tx = -1.96 + (3.92 * ti / float(n_s_ties - 1))
        y_min_t = Y0 - 0.45
        y_max_t = Y0 + 0.45
        if X_TAN - 0.05 <= tx <= X_TAN + 0.35:
            y_min_t = Y0 - 0.94
        if X_TAN + 0.10 <= tx <= X_TAN + 1.55:
            dx = tx - CX
            if abs(dx) < R_CURVE:
                y_br_north = CY - math.sqrt(max(0.01, R_CURVE * R_CURVE - dx * dx)) + HG
                y_max_t = max(y_max_t, y_br_north + 0.16)
        ty_c = 0.5 * (y_min_t + y_max_t)
        t_len = y_max_t - y_min_t
        yaw = rng.uniform(-1.2, 1.2)
        tbm = bm_wood_d if (ti % 2 == 0) else bm_wood_m
        bm_add_chamfer_box(tbm, Vector((tx, ty_c, TIE_ZC)), (0.125, t_len, TIE_H), rot_deg(0, 0, yaw), bevel=0.010)
        for ry_off in [-HG, HG]:
            bm_add_chamfer_box(bm_iron, Vector((tx, Y0 + ry_off, TIE_TOP_Z + 0.004)), (0.068, 0.088, 0.008), bevel=0.002)

    n_b_ties = 11
    for bi in range(n_b_ties):
        s_pos = 1.82 + (BRANCH_TOT - 1.94) * (bi / float(n_b_ties - 1))
        pc, tc, nc = _branch_center_and_tangent(s_pos)
        ang_deg = math.degrees(math.atan2(tc.y, tc.x)) + rng.uniform(-1.1, 1.1)
        tbm = bm_wood_m if (bi % 2 == 0) else bm_wood_d
        tz = TIE_ZC - (0.002 if bi == 0 else 0.0)
        bm_add_chamfer_box(tbm, Vector((pc.x, pc.y, tz)), (0.125, 0.88, TIE_H), rot_deg(0, 0, ang_deg), bevel=0.010)
        for roff in [-HG, HG]:
            sp = pc + nc * roff
            bm_add_chamfer_box(bm_iron, Vector((sp.x, sp.y, TIE_TOP_Z + 0.004)), (0.068, 0.088, 0.008), rot_deg(0, 0, ang_deg), bevel=0.002)

    # 3. Forged-Iron Rails + Frog Crossing + Guard Rail
    st_south = [Vector((-2.06 + 4.12 * i / 12.0, Y0 - HG, 0.0)) for i in range(13)]
    st_north = [Vector((-2.06 + 4.12 * i / 12.0, Y0 + HG, 0.0)) for i in range(13)]
    _extrude_rail_along_polyline(bm_iron, bm_iron_b, st_south, RAIL_BASE_Z)
    _extrude_rail_along_polyline(bm_iron, bm_iron_b, st_north, RAIL_BASE_Z)

    br_north = []
    for i in range(28):
        s = 0.04 + (BRANCH_TOT - 0.04) * (i / 27.0)
        pc, tc, nc = _branch_center_and_tangent(s)
        br_north.append(pc + nc * HG)
    _extrude_rail_along_polyline(bm_iron, bm_iron_b, br_north, RAIL_BASE_Z + 0.001)

    a_frog = math.acos((R_CURVE - HG) / (R_CURVE + HG))
    s_frog = R_CURVE * a_frog
    frog_x = CX + (R_CURVE + HG) * math.sin(a_frog)
    frog_y = Y0 + HG

    br_south_1 = []
    for i in range(14):
        s = 0.08 + (s_frog - 0.16) * (i / 13.0)
        pc, tc, nc = _branch_center_and_tangent(s)
        gap = (1.0 - min(1.0, i / 3.0)) * 0.032
        br_south_1.append(pc - nc * (HG - gap))
    _extrude_rail_along_polyline(bm_iron, bm_iron_b, br_south_1, RAIL_BASE_Z + 0.001)

    br_south_2 = []
    for i in range(18):
        s = s_frog + 0.08 + (BRANCH_TOT - (s_frog + 0.08)) * (i / 17.0)
        pc, tc, nc = _branch_center_and_tangent(s)
        br_south_2.append(pc - nc * HG)
    _extrude_rail_along_polyline(bm_iron, bm_iron_b, br_south_2, RAIL_BASE_Z + 0.001)

    bm_add_chamfer_box(bm_iron, Vector((frog_x, frog_y, RAIL_BASE_Z + 0.012)), (0.34, 0.20, 0.022), rot_deg(0, 0, 16), bevel=0.004)
    bm_add_chamfer_box(bm_iron_b, Vector((frog_x, Y0 - HG + 0.068, RAIL_BASE_Z + 0.044)), (0.62, 0.026, 0.064), bevel=0.004)

    SW_X = X_TAN + 0.16
    SW_Y = Y0 - 0.78
    bm_add_cyl_between(bm_iron, Vector((SW_X, Y0 + HG - 0.04, RAIL_BASE_Z + 0.018)), Vector((SW_X, SW_Y, RAIL_BASE_Z + 0.018)), 0.018, 0.018, segs=6)

    # 4. Ground-Throw Forged-Iron Switch Stand & Weighted Lever Handle (Z <= 0.24u)
    bm_add_chamfer_box(bm_iron, Vector((SW_X, SW_Y, TIE_TOP_Z + 0.014)), (0.30, 0.26, 0.028), bevel=0.005)
    for dx_c in [-0.070, 0.070]:
        bm_add_chamfer_box(bm_iron, Vector((SW_X + dx_c, SW_Y, TIE_TOP_Z + 0.062)), (0.034, 0.15, 0.084), bevel=0.005)
    bm_add_cyl_between(bm_iron_b, Vector((SW_X - 0.10, SW_Y, TIE_TOP_Z + 0.086)), Vector((SW_X + 0.10, SW_Y, TIE_TOP_Z + 0.086)), 0.020, 0.020, segs=8)
    piv = Vector((SW_X, SW_Y, TIE_TOP_Z + 0.086))
    mid_arm = piv + Vector((0.18, -0.10, 0.072))
    tip_arm = piv + Vector((0.34, -0.18, 0.056))
    bm_add_cyl_between(bm_iron_b, piv, mid_arm, 0.019, 0.017, segs=8)
    bm_add_cyl_between(bm_iron_b, mid_arm, tip_arm, 0.017, 0.015, segs=8)
    bm_add_sculpted_rock(bm_brass, mid_arm, (0.070, 0.070, 0.056), seed=940, subdivs=2, chiseled=0.02)
    bm_add_cyl_between(bm_iron, tip_arm, tip_arm + Vector((0, 0, 0.064)), 0.020, 0.024, segs=8)

    # 5. Scattered Gravel Pebbles & Spilled Silver Ore Nuggets
    bm_rubble = bmesh.new()
    bm_silver = bmesh.new()
    for pi, (px, py, is_s) in enumerate([
        (-1.45, Y0 + 0.62, False), (-0.42, Y0 - 0.62, False), (0.88, Y0 - 0.66, True),
        (1.42, Y0 + 0.56, False), (0.35, 0.48, False), (1.15, 0.92, True),
        (-0.82, Y0 + 0.58, True), (1.72, -0.42, False), (0.62, 1.05, False),
        (1.52, 1.48, False), (-0.12, 0.25, False),
    ]):
        bm_add_sculpted_rock(
            bm_silver if is_s else bm_rubble,
            Vector((px, py, 0.036)),
            (0.075, 0.062, 0.044) if not is_s else (0.062, 0.052, 0.042),
            seed=960 + pi * 5, subdivs=1, flat_bottom_z=0.0,
        )

    objs.append(make_bmesh_obj("MRail_GravelBed", bm_bed, pal["gravel"], smooth=False))
    objs.append(make_bmesh_obj("MRail_TiesDark", bm_wood_d, pal["wood_dark"], smooth=False))
    objs.append(make_bmesh_obj("MRail_TiesMid", bm_wood_m, pal["wood_mid"], smooth=False))
    objs.append(make_bmesh_obj("MRail_IronBase", bm_iron, pal["iron"], smooth=False))
    objs.append(make_bmesh_obj("MRail_IronHead", bm_iron_b, pal["iron_bright"], smooth=False))
    objs.append(make_bmesh_obj("MRail_SwitchWeight", bm_brass, pal["brass"], smooth=True))
    objs.append(make_bmesh_obj("MRail_Pebbles", bm_rubble, pal["rock_rubble"], smooth=False))
    objs.append(make_bmesh_obj("MRail_OreNuggets", bm_silver, pal["silver"], smooth=False))

    _print_bbox("dng_mine_rail_curve_switch", objs)
    export_and_verify_terrain("dng_mine_rail_curve_switch", objs, mobile_target_tris=8500)


# ===========================================================================
# 5. DNG_MINE_ROMAN_COLONNADE — Classical Roman Ruined Colonnade Shrine (5.4 x 4.8 x 4.3)
# ===========================================================================

def _bm_add_fluted_column(bm_col, bm_trim, base_pos, height, r_bot=0.235, r_top=0.208, snapped=False, seed=1):
    """True classical fluted Roman column with Attic plinth, double torus base, 12 flutes & capital or jagged snap."""
    bp = Vector(base_pos)
    bm_add_chamfer_box(bm_trim, bp + Vector((0, 0, 0.055)), (r_bot * 2.55, r_bot * 2.55, 0.11), bevel=0.016)
    bm_add_cyl_between(bm_trim, bp + Vector((0, 0, 0.105)), bp + Vector((0, 0, 0.185)), r_bot * 1.24, r_bot * 1.18, segs=16)
    bm_add_cyl_between(bm_trim, bp + Vector((0, 0, 0.180)), bp + Vector((0, 0, 0.245)), r_bot * 1.12, r_bot * 1.03, segs=16)

    z0 = bp.z + 0.24
    shaft_h = (height - 0.44) if not snapped else (height - 0.24)
    z1 = z0 + shaft_h
    n_flutes = 12
    n_pts = n_flutes * 2
    n_rings = 7 if not snapped else 5

    rings = []
    for ri in range(n_rings):
        tf = ri / float(n_rings - 1)
        rad = r_bot + (r_top - r_bot) * (tf ** 1.15) + math.sin(tf * math.pi) * 0.008
        ring = []
        for k in range(n_pts):
            a = 2.0 * math.pi * k / n_pts
            rr = rad * (0.875 if (k % 2 == 1) else 1.0)
            pz = z0 + tf * shaft_h
            if snapped and ri == n_rings - 1:
                pz += 0.14 * math.sin(a + 0.6) + 0.045 * math.cos(a * 3.0 + seed)
            ring.append(bm_col.verts.new(Vector((bp.x + math.cos(a) * rr, bp.y + math.sin(a) * rr, pz))))
        rings.append(ring)

    for ri in range(n_rings - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(n_pts):
            nk = (k + 1) % n_pts
            bm_col.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    vb = bm_col.verts.new(Vector((bp.x, bp.y, z0)))
    vt = bm_col.verts.new(Vector((bp.x, bp.y, z1 + (0.04 if snapped else 0.0))))
    for k in range(n_pts):
        nk = (k + 1) % n_pts
        bm_col.faces.new((rings[0][nk], rings[0][k], vb))
        bm_col.faces.new((rings[-1][k], rings[-1][nk], vt))

    if not snapped:
        bm_add_cyl_between(bm_trim, Vector((bp.x, bp.y, z1 - 0.01)), Vector((bp.x, bp.y, z1 + 0.05)), r_top * 1.06, r_top * 1.08, segs=16)
        bm_add_cyl_between(bm_trim, Vector((bp.x, bp.y, z1 + 0.045)), Vector((bp.x, bp.y, z1 + 0.135)), r_top * 1.04, r_top * 1.32, segs=16)
        bm_add_chamfer_box(bm_trim, Vector((bp.x, bp.y, z1 + 0.175)), (r_top * 2.85, r_top * 2.85, 0.095), bevel=0.015)


def _bm_add_fluted_drum(bm_col, center, length, radius, rot_mat3, seed=1):
    """Fallen fluted Roman marble column drum lying on the floor or beside stairs."""
    tmp = bmesh.new()
    n_pts = 24
    r0_v, r1_v = [], []
    for k in range(n_pts):
        a = 2.0 * math.pi * k / n_pts
        rr = radius * (0.875 if (k % 2 == 1) else 1.0)
        z_chip = 0.025 * math.sin(a * 2.0 + seed)
        r0_v.append(tmp.verts.new(Vector((math.cos(a) * rr, math.sin(a) * rr, -length * 0.5))))
        r1_v.append(tmp.verts.new(Vector((math.cos(a) * rr, math.sin(a) * rr, length * 0.5 + z_chip))))
    for k in range(n_pts):
        nk = (k + 1) % n_pts
        tmp.faces.new((r0_v[k], r0_v[nk], r1_v[nk], r1_v[k]))
    vb = tmp.verts.new(Vector((0, 0, -length * 0.5)))
    vt = tmp.verts.new(Vector((0, 0, length * 0.5)))
    for k in range(n_pts):
        nk = (k + 1) % n_pts
        tmp.faces.new((r0_v[nk], r0_v[k], vb))
        tmp.faces.new((r1_v[k], r1_v[nk], vt))
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rot_mat3.to_4x4(), verts=tmp.verts)
    vmap = [bm_col.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm_col.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def _bm_add_roman_arch(bm_arch, bm_key, p_start, p_end, z_spring, arch_thick=0.48, voussoir_h=0.26, n_voussoirs=9, broken_right=False):
    """Build a true semicircular Roman stone arch from radial beveled voussoirs + keystone + spandrel masonry."""
    p0 = Vector((p_start.x, p_start.y, 0.0))
    p1 = Vector((p_end.x, p_end.y, 0.0))
    span_vec = p1 - p0
    span = span_vec.length
    axis = span_vec.normalized()
    perp = Vector((-axis.y, axis.x, 0.0))
    mid = (p0 + p1) * 0.5
    r_in = span * 0.5 - 0.22
    r_mid = r_in + voussoir_h * 0.5
    r_out = r_in + voussoir_h

    rot_base = Matrix((
        (axis.x, perp.x, 0.0),
        (axis.y, perp.y, 0.0),
        (0.0, 0.0, 1.0),
    ))

    for vi in range(n_voussoirs):
        a_mid = math.pi * (vi + 0.5) / float(n_voussoirs)
        is_key = (vi == n_voussoirs // 2)
        vh = voussoir_h * (1.22 if is_key else 1.0)
        vw = (math.pi * r_mid / float(n_voussoirs)) * 1.06
        vt = arch_thick * (1.14 if is_key else 1.0)
        rc = r_in + vh * 0.5
        vx = -math.cos(a_mid) * rc
        vz = math.sin(a_mid) * rc
        pos = Vector((mid.x + axis.x * vx, mid.y + axis.y * vx, z_spring + vz))
        loc_x = axis * math.sin(a_mid) + Vector((0, 0, math.cos(a_mid)))
        loc_z = axis * (-math.cos(a_mid)) + Vector((0, 0, math.sin(a_mid)))
        rm = Matrix((
            (loc_x.x, perp.x, loc_z.x),
            (loc_x.y, perp.y, loc_z.y),
            (loc_x.z, perp.z, loc_z.z),
        ))
        bm_add_chamfer_box(bm_key if is_key else bm_arch, pos, (vw, vt, vh), rm, bevel=0.014)

    z_ent = z_spring + r_out + 0.06
    for sgn in [-1.0, 1.0]:
        if broken_right and sgn > 0:
            # Stepped ruined ashlar spandrel tapering cleanly downward toward the broken end
            for row, (f_w, z_f0, z_f1) in enumerate([
                (0.28, 0.00, 0.42),
                (0.22, 0.42, 0.78),
            ]):
                bx = sgn * (span * 0.5 - span * f_w * 0.44)
                bz0 = z_spring + (z_ent - z_spring) * z_f0
                bz1 = z_spring + (z_ent - z_spring) * z_f1
                pos = Vector((mid.x + axis.x * bx, mid.y + axis.y * bx, 0.5 * (bz0 + bz1)))
                bm_add_chamfer_box(bm_arch, pos, (span * f_w, arch_thick * 0.90, bz1 - bz0 - 0.008), rot_base, bevel=0.014)
        else:
            for row, (f_w, z_f0, z_f1) in enumerate([
                (0.28, 0.00, 0.36),
                (0.32, 0.36, 0.72),
                (0.38, 0.72, 1.00),
            ]):
                bx = sgn * (span * 0.5 - span * f_w * 0.42)
                bz0 = z_spring + (z_ent - z_spring) * z_f0
                bz1 = z_spring + (z_ent - z_spring) * z_f1
                pos = Vector((mid.x + axis.x * bx, mid.y + axis.y * bx, 0.5 * (bz0 + bz1)))
                bm_add_chamfer_box(bm_arch, pos, (span * f_w, arch_thick * 0.90, bz1 - bz0 - 0.008), rot_base, bevel=0.014)


def build_dng_mine_roman_colonnade():
    clear_scene()
    pal = make_mines_palette("MRom")
    objs = []

    POD_Z = 1.10
    POD_X0, POD_X1 = -2.66, 2.66
    POD_Y0, POD_Y1 = -1.52, 2.38

    bm_light = bmesh.new()
    bm_mid = bmesh.new()
    bm_dark = bmesh.new()
    bm_moss = bmesh.new()
    bm_moss_l = bmesh.new()

    # 1. Stepped Monumental Roman Ashlar Temple Podium (Z = 0.00 .. 1.10)
    bm_add_chamfer_box(bm_dark, Vector((0.0, 0.43, 0.09)), (5.38, 3.98, 0.18), bevel=0.022)
    bm_add_chamfer_box(bm_dark, Vector((0.0, 0.43, 0.56)), (5.08, 3.68, 0.88), bevel=0.02)

    rng = random.Random(1010)
    course_zs = [(0.18, 0.46), (0.46, 0.74), (0.74, 0.98)]
    for ci, (cz0, cz1) in enumerate(course_zs):
        ch = cz1 - cz0
        cz = 0.5 * (cz0 + cz1)
        stag = 0.34 if (ci % 2 == 1) else 0.0
        for wall_y, is_front in [(POD_Y0 + 0.12, True), (POD_Y1 - 0.12, False)]:
            x = POD_X0
            while x < POD_X1 - 0.05:
                bw = min(POD_X1 - x, rng.uniform(0.58, 0.86) + (stag if x == POD_X0 else 0.0))
                bx = x + bw * 0.5
                if not (is_front and abs(bx) < 1.18):
                    tbm = bm_mid if ((ci + int(bx * 2)) % 2 == 0) else bm_light
                    bm_add_chamfer_box(tbm, Vector((bx, wall_y + rng.uniform(-0.012, 0.012), cz)), (bw - 0.012, 0.28, ch - 0.010), bevel=0.018)
                x += bw
        for wall_x in [POD_X0 + 0.12, POD_X1 - 0.12]:
            y = POD_Y0 + 0.24
            while y < POD_Y1 - 0.28:
                bd = min(POD_Y1 - 0.24 - y, rng.uniform(0.58, 0.84))
                by = y + bd * 0.5
                tbm = bm_light if ((ci + int(by * 2)) % 2 == 0) else bm_mid
                bm_add_chamfer_box(tbm, Vector((wall_x + rng.uniform(-0.012, 0.012), by, cz)), (0.28, bd - 0.012, ch - 0.010), bevel=0.018)
                y += bd

    bm_add_chamfer_box(bm_light, Vector((0.0, 0.43, 1.03)), (5.38, 3.98, 0.10), bevel=0.020)

    # Organic weathered Roman limestone paving slabs (natural ashlar variation — NO checkerboard!)
    nx_sl, ny_sl = 7, 5
    dx_sl = 5.16 / nx_sl
    dy_sl = 3.74 / ny_sl
    for ix in range(nx_sl):
        for iy in range(ny_sl):
            sx = -2.58 + (ix + 0.5) * dx_sl
            sy = -1.44 + (iy + 0.5) * dy_sl
            rpick = rng.random()
            tbm = bm_light if rpick < 0.52 else (bm_mid if rpick < 0.88 else bm_dark)
            bm_add_chamfer_box(
                tbm,
                Vector((sx, sy, POD_Z - 0.022 + rng.uniform(-0.004, 0.004))),
                (dx_sl - 0.024, dy_sl - 0.024, 0.048),
                bevel=0.010,
            )

    # 2. Wide Front Roman Grand Staircase (facing -Y)
    n_steps = 5
    step_rise = POD_Z / float(n_steps)
    step_run = 0.88 / float(n_steps)
    for si in range(n_steps):
        st_z_top = (si + 1) * step_rise
        st_y_front = -2.38 + si * step_run
        st_depth = (-1.48) - st_y_front
        for bi in range(3):
            bx = -0.78 + bi * 0.78
            tbm = bm_light if ((si + bi) % 2 == 0) else bm_mid
            bm_add_chamfer_box(
                tbm,
                Vector((bx, st_y_front + st_depth * 0.5, st_z_top * 0.5)),
                (0.765, st_depth, st_z_top),
                bevel=0.015,
            )
    for sgn in [-1.0, 1.0]:
        cx = sgn * 1.32
        bm_add_chamfer_box(bm_mid, Vector((cx, -1.94, 0.34)), (0.30, 0.94, 0.68), bevel=0.016)
        bm_add_chamfer_box(bm_light, Vector((cx, -1.72, 0.74)), (0.34, 0.52, 0.14), bevel=0.016)
        bm_add_chamfer_box(bm_light, Vector((cx, -2.18, 0.44)), (0.34, 0.46, 0.12), bevel=0.016)
        bm_add_chamfer_box(bm_dark, Vector((cx, -1.94, 0.08)), (0.36, 1.00, 0.16), bevel=0.016)

    # 3. Four Fluted Roman Stone Columns (3 Standing Supporting Broken Arches + 1 Snapped Stump!)
    COL_H = 1.98
    col_fl = Vector((-2.02, -0.35, POD_Z))
    col_bl = Vector((-2.02, 1.72, POD_Z))
    col_br = Vector((0.28, 1.72, POD_Z))
    col_fr = Vector((1.96, -0.45, POD_Z))

    _bm_add_fluted_column(bm_light, bm_mid, col_fl, height=COL_H, snapped=False, seed=1101)
    _bm_add_fluted_column(bm_light, bm_mid, col_bl, height=COL_H, snapped=False, seed=1102)
    _bm_add_fluted_column(bm_light, bm_mid, col_br, height=COL_H, snapped=False, seed=1103)
    _bm_add_fluted_column(bm_light, bm_mid, col_fr, height=1.02, snapped=True, seed=1104)

    # 4. Carved Semicircular Roman Stone Arches & Stepped Broken Entablature (Z = 3.08 .. 4.30)
    Z_SPRING = POD_Z + COL_H
    _bm_add_roman_arch(bm_mid, bm_light, col_fl, col_bl, Z_SPRING, arch_thick=0.46, voussoir_h=0.25, n_voussoirs=9, broken_right=False)
    _bm_add_roman_arch(bm_mid, bm_light, col_bl, col_br, Z_SPRING, arch_thick=0.48, voussoir_h=0.26, n_voussoirs=9, broken_right=True)

    # Left & Rear entablature frieze + cornice with clean classical ruin break
    bm_add_chamfer_box(bm_mid, Vector((-2.02, 0.85, 4.12)), (0.56, 2.30, 0.16), bevel=0.015)
    bm_add_chamfer_box(bm_light, Vector((-2.02, 1.05, 4.24)), (0.68, 1.98, 0.12), bevel=0.016)
    bm_add_chamfer_box(bm_light, Vector((-2.02, -0.32, 4.02)), (0.54, 0.56, 0.18), rot_deg(3, -2, 1), bevel=0.016)

    bm_add_chamfer_box(bm_mid, Vector((-0.94, 1.72, 4.14)), (2.66, 0.58, 0.16), bevel=0.015)
    bm_add_chamfer_box(bm_light, Vector((-1.14, 1.72, 4.24)), (2.24, 0.70, 0.12), bevel=0.016)
    for di in range(8):
        dx = -2.06 + di * 0.25
        bm_add_chamfer_box(bm_dark, Vector((dx, 1.40, 4.15)), (0.12, 0.08, 0.08), bevel=0.008)
    for di in range(7):
        dy = 0.18 + di * 0.24
        bm_add_chamfer_box(bm_dark, Vector((-1.70, dy, 4.15)), (0.08, 0.12, 0.08), bevel=0.008)

    # Clean stepped broken stone block crowning Col 3 capital
    bm_add_chamfer_box(bm_mid, Vector((0.36, 1.72, 3.24)), (0.54, 0.46, 0.30), bevel=0.016)

    # 5. Scattered Fallen Fluted Marble Column Drums & Ruin Masonry
    _bm_add_fluted_drum(bm_light, Vector((1.96, 1.45, POD_Z + 0.21)), 0.76, 0.215, rot_deg(88, 0, 34), seed=1201)
    _bm_add_fluted_drum(bm_mid, Vector((2.08, -1.96, 0.20)), 0.72, 0.210, rot_deg(90, 0, -28), seed=1202)
    _bm_add_fluted_drum(bm_light, Vector((-2.12, -1.98, 0.17)), 0.56, 0.205, rot_deg(86, 0, 52), seed=1203)

    ruin_blocks = [
        (Vector((1.55, 1.88, POD_Z + 0.14)), (0.46, 0.36, 0.28), (4, -6, 24), "mid"),
        (Vector((2.24, 0.62, POD_Z + 0.11)), (0.34, 0.32, 0.22), (-5, 8, -18), "dark"),
        (Vector((-1.72, -1.84, 0.14)), (0.42, 0.34, 0.28), (6, 4, 15), "mid"),
        (Vector((1.68, -2.18, 0.12)), (0.36, 0.28, 0.24), (-4, -6, -32), "dark"),
        (Vector((-1.54, -2.22, 0.09)), (0.28, 0.24, 0.18), (3, 5, 40), "light"),
    ]
    for rc, rs, rrot, mk in ruin_blocks:
        tbm = bm_light if mk == "light" else (bm_mid if mk == "mid" else bm_dark)
        bm_add_chamfer_box(tbm, rc, rs, rot_deg(*rrot), bevel=0.018)

    for si, (sx, sy, sz) in enumerate([
        (1.92, -0.02, POD_Z + 0.07), (1.68, -0.82, POD_Z + 0.06), (2.25, -1.72, 0.09),
        (-2.35, -1.70, 0.10), (1.30, 1.62, POD_Z + 0.08), (-1.42, 1.92, POD_Z + 0.07),
    ]):
        bm_add_sculpted_rock(bm_dark if si % 2 == 0 else bm_mid, Vector((sx, sy, sz)), (0.14, 0.12, 0.09), seed=1240 + si, subdivs=1, flat_bottom_z=sz - 0.07)

    # 6. Creeping Cavern Moss Cushions
    moss_specs = [
        (Vector((-2.35, -1.20, POD_Z + 0.02)), (0.34, 0.28, 0.07), False, 1301),
        (Vector((-2.28, 2.02, POD_Z + 0.02)), (0.38, 0.30, 0.08), True, 1302),
        (Vector((2.26, 2.04, POD_Z + 0.02)), (0.36, 0.28, 0.07), False, 1303),
        (Vector((2.24, -1.16, POD_Z + 0.02)), (0.32, 0.26, 0.06), True, 1304),
        (Vector((-1.32, -1.68, 0.81)), (0.20, 0.18, 0.05), True, 1305),
        (Vector((1.32, -2.14, 0.50)), (0.20, 0.18, 0.05), False, 1306),
        (Vector((-1.95, 1.72, 4.30)), (0.34, 0.28, 0.07), True, 1307),
        (Vector((-0.55, 1.72, 4.30)), (0.32, 0.24, 0.06), False, 1308),
        (Vector((1.95, -1.65, 0.06)), (0.28, 0.24, 0.06), False, 1309),
        (Vector((-1.85, -1.72, 0.06)), (0.30, 0.24, 0.06), True, 1310),
    ]
    for mc, mr, is_l, mseed in moss_specs:
        bm_add_moss_pad(bm_moss_l if is_l else bm_moss, mc, mr, seed=mseed)

    objs.append(make_bmesh_obj("MRom_StoneLight", bm_light, pal["roman_light"], smooth=False))
    objs.append(make_bmesh_obj("MRom_StoneMid", bm_mid, pal["roman_mid"], smooth=False))
    objs.append(make_bmesh_obj("MRom_StoneDark", bm_dark, pal["roman_dark"], smooth=False))
    objs.append(make_bmesh_obj("MRom_Moss", bm_moss, pal["moss"], smooth=True))
    objs.append(make_bmesh_obj("MRom_MossLight", bm_moss_l, pal["moss_l"], smooth=True))

    _print_bbox("dng_mine_roman_colonnade", objs)
    export_and_verify_terrain("dng_mine_roman_colonnade", objs, mobile_target_tris=8500)


# ===========================================================================
# Main Batch Runner (Supports CLI filtering: -- <asset_id> [<asset_id2> ...])
# ===========================================================================

BUILDERS = {
    "dng_mine_cavern_wall_straight": build_dng_mine_cavern_wall_straight,
    "dng_mine_cavern_wall_adit": build_dng_mine_cavern_wall_adit,
    "dng_mine_cavern_corner": build_dng_mine_cavern_corner,
    "dng_mine_rail_curve_switch": build_dng_mine_rail_curve_switch,
    "dng_mine_roman_colonnade": build_dng_mine_roman_colonnade,
}


def main():
    argv = sys.argv
    selected = []
    if "--" in argv:
        idx = argv.index("--")
        selected = [a for a in argv[idx + 1:] if a in BUILDERS]
    targets = selected if selected else list(BUILDERS.keys())
    print(f"[KIT BATCH 6 MINES SHELL] Building {len(targets)} models: {targets}")
    for asset_id in targets:
        BUILDERS[asset_id]()
    print("[KIT BATCH 6 MINES SHELL] Complete!")


if __name__ == "__main__":
    main()
