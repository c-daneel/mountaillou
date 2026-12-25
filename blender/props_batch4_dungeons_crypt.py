"""
MONTAILLOU TABLETOP RPG — Batch 4 Dungeon & Crypt Atmospheric Props (Blender 5.2.1)

Sculpts, grounds cleanly at Z=0, applies hand-painted tabletop wash/AO, exports dual
(.glb + mobile WebGL2 .json with mobile_target_tris=4500), and renders 4-angle studio
QA sheets for EIGHT atmospheric dungeon & catacomb pieces for the Roman Silver Mines
and Montaillou Sunken Crypt:

  1. prop_mine_timber_support      — Heavy Roman mine shaft beam arch & cross-bracing (~3.0 x 0.9 x 3.0)
  2. prop_mine_rail_track          — Timber-sleeper & iron-rail minecart track bed (~1.2 x 3.0 x 0.25)
  3. prop_mine_ore_vein            — Towering jagged limestone/slate spire with silver veins & ice-blue crystals (~2.3 x 2.0 x 2.8)
  4. prop_crypt_pillar_brazier     — Gothic octagonal limestone column with side fire brazier (~1.4 x 1.4 x 3.6)
  5. prop_crypt_wall_alcove        — Catacomb ossuary arched stone wall with skulls, urns, candles & tapestry (~3.0 x 1.0 x 2.8)
  6. prop_crypt_iron_gate          — Imposing Gothic stone archway with raised portcullis & torch sconces (~3.2 x 1.0 x 3.1)
  7. prop_crypt_chandelier_brazier — Ornate floor-standing Gothic tripod fire-bowl & candelabra (~1.3 x 1.3 x 2.0)
  8. prop_dungeon_rubble_bones     — Cracked flagstones, Roman shield & broken gladius, amphorae, bones & candles (~1.9 x 1.6 x 0.65)

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y, Up is +Z.
Supports CLI filtering via: -- <prop_id> [<prop_id2> ...]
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
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


MOBILE_TRIS = 4500


# ---------------------------------------------------------------------------
# Shared Procedural Sculpting & Storytelling Helpers
# ---------------------------------------------------------------------------

def _hash_noise(x, y, z, seed=0):
    """Deterministic multi-frequency trig pseudo-noise in [-1, 1]."""
    s = float(seed) * 1.37
    a = math.sin(x * 7.3 + y * 5.1 + z * 6.7 + s)
    b = math.cos(x * 13.1 - y * 11.7 + z * 9.3 - s * 1.7)
    c = math.sin(x * 23.7 + y * 19.3 - z * 17.9 + s * 2.3)
    return a * 0.52 + b * 0.32 + c * 0.16


def add_weathered_block(
    name,
    center,
    size,
    mat,
    rot_mat3=None,
    bevel=0.014,
    wear=0.006,
    flat_top=False,
    flat_bottom=False,
    seed=1,
    subdiv=0,
):
    """Chiseled, subtly weathered stone or oak timber block with beveled edges."""
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if subdiv > 0:
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=subdiv, use_grid_fill=True)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)

    if bevel > 1e-5:
        bv_w = min(bevel, sx * 0.24, sy * 0.24, sz * 0.24)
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
            nx = _hash_noise(v.co.x * 3.2, v.co.y * 3.2, v.co.z * 3.2, seed)
            ny = _hash_noise(v.co.y * 3.5, v.co.z * 3.1, v.co.x * 3.4, seed + 17)
            nz = _hash_noise(v.co.z * 3.3, v.co.x * 3.6, v.co.y * 3.1, seed + 31)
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
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_sculpted_rock(
    name,
    center,
    radii,
    mat,
    rot_mat3=None,
    seed=1,
    subdivs=2,
    flat_bottom_z=None,
    chiseled=0.22,
    strata_amp=0.045,
):
    """Angular faceted subterranean rock / slate boulder with natural cleavage planes."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = radii
    rng = random.Random(seed * 97 + 13)
    planes = []
    for _ in range(5):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.45, 1.0))).normalized()
        d = rng.uniform(0.64, 0.88)
        planes.append((n, d))

    for v in bm.verts:
        p = v.co.copy()
        nval = _hash_noise(p.x * 2.0, p.y * 2.0, p.z * 2.0, seed)
        strata = math.sin(p.z * 6.8 + p.x * 2.1 + seed) * strata_amp
        p *= (1.0 + chiseled * nval + strata)
        for pn, pd in planes:
            proj = p.dot(pn)
            if proj > pd:
                p -= pn * (proj - pd) * 0.72
        v.co = Vector((p.x * rx, p.y * ry, p.z * rz))

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)

    if flat_bottom_z is not None:
        for v in bm.verts:
            if v.co.z < flat_bottom_z:
                v.co.z = flat_bottom_z

    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_moss_cushion(name, center, radii, mat, rot_mat3=None, seed=1, dome_bias=0.55):
    """Low organically lobed creeping crypt moss pad."""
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
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_hex_crystal(name, base_pos, direction, length, radius, mat, sides=6, tip_ratio=0.28, seed=1):
    """Crisp faceted hexagonal mineral crystal prism with asymmetric pyramidal tip."""
    d = Vector(direction).normalized()
    ref = Vector((0, 0, 1)) if abs(d.z) < 0.92 else Vector((1, 0, 0))
    ax = ref.cross(d).normalized()
    ay = d.cross(ax).normalized()
    rng = random.Random(seed * 41 + 7)

    bm = bmesh.new()
    base_ring = []
    shoulder_ring = []
    body_len = length * (1.0 - tip_ratio)
    r_bot = radius * 0.90
    r_top = radius * 1.06
    twist = rng.uniform(0.0, math.pi / sides)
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


def add_torus_ring(name, center, major_r, minor_r, mat, rot_mat3=None, major_segs=14, minor_segs=7):
    """Forged iron or brass ring / chain link torus."""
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
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_chain_between(objs, name, p0, p1, mat, sag=0.06, link_len=0.075, link_w=0.026, wire_r=0.0085):
    """Build a crisp forged-iron hanging chain of alternating oval links along a catenary from p0 to p1."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    span = (p1 - p0).length
    if span < 0.02:
        return
    n_links = max(3, int(span / (link_len * 0.70)))
    bm = bmesh.new()

    def _pt(t):
        base = p0.lerp(p1, t)
        base.z -= sag * 4.0 * t * (1.0 - t)
        return base

    for li in range(n_links):
        t0 = li / float(n_links)
        t1 = (li + 1) / float(n_links)
        tm = 0.5 * (t0 + t1)
        c = _pt(tm)
        tang = (_pt(min(1.0, tm + 0.03)) - _pt(max(0.0, tm - 0.03))).normalized()
        ref = Vector((0, 1, 0)) if abs(tang.y) < 0.9 else Vector((1, 0, 0))
        ax = ref.cross(tang).normalized()
        ay = tang.cross(ax).normalized()
        if li % 2 == 1:
            ax, ay = ay, -ax  # alternate 90 deg per chain link!

        # Oval ring loop in (tang, ax) plane
        maj_segs = 10
        min_segs = 6
        a_rx = link_len * 0.52
        a_ry = link_w * 0.52
        rings = []
        for i in range(maj_segs):
            ang = 2.0 * math.pi * i / maj_segs
            ca, sa = math.cos(ang), math.sin(ang)
            lp = c + tang * (ca * a_rx) + ax * (sa * a_ry)
            rad_dir = (tang * (ca / max(a_rx, 1e-4)) + ax * (sa / max(a_ry, 1e-4))).normalized()
            ring = []
            for j in range(min_segs):
                b = 2.0 * math.pi * j / min_segs
                pt = lp + (rad_dir * math.cos(b) + ay * math.sin(b)) * wire_r
                ring.append(bm.verts.new(pt))
            rings.append(ring)
        for i in range(maj_segs):
            ni = (i + 1) % maj_segs
            for j in range(min_segs):
                nj = (j + 1) % min_segs
                bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))

    objs.append(make_bmesh_obj(name, bm, mat, smooth=False))


def add_vigil_candle(objs, name, base_pos, rad, height, mat_wax, mat_wick, mat_flame, mat_flame_core, with_pool=True):
    """Drippy medieval tallow candle with wax pool, drips, dark wick & glowing warm teardrop flame."""
    p = Vector(base_pos)
    if with_pool:
        objs.append(add_faceted_cylinder(
            f"{name}_WaxPool",
            Vector((p.x, p.y, p.z + 0.007)),
            rad * 1.55,
            rad * 1.38,
            0.015,
            None,
            mat_wax,
            segs=10,
            bevel=0.004,
            smooth=True,
        ))
    objs.append(add_faceted_cylinder(
        f"{name}_Wax",
        Vector((p.x, p.y, p.z + height * 0.5)),
        rad * 1.05,
        rad * 0.90,
        height,
        None,
        mat_wax,
        segs=10,
        bevel=0.004,
        smooth=True,
    ))
    for di in range(3):
        da = di * 2.1 + 0.45
        dr_h = height * (0.28 + 0.14 * (di % 2))
        objs.append(add_sphere_part(
            f"{name}_Drip_{di}",
            Vector((p.x + math.cos(da) * rad * 0.96, p.y + math.sin(da) * rad * 0.96, p.z + height - dr_h * 0.5)),
            rad * 0.28,
            mat_wax,
            segs=6,
            rings=5,
            scale_vec=(0.82, 0.82, max(1.0, dr_h / max(0.01, rad * 0.56))),
        ))
    objs.append(add_faceted_cylinder(
        f"{name}_Wick",
        Vector((p.x, p.y, p.z + height + 0.012)),
        rad * 0.16,
        rad * 0.10,
        0.024,
        None,
        mat_wick,
        segs=6,
        bevel=0.001,
        smooth=False,
    ))
    fz = p.z + height + 0.018 + rad * 1.65
    objs.append(add_sphere_part(
        f"{name}_FlameOuter",
        Vector((p.x, p.y, fz)),
        rad * 1.22,
        mat_flame,
        segs=8,
        rings=6,
        scale_vec=(0.78, 0.78, 2.08),
    ))
    objs.append(add_sphere_part(
        f"{name}_FlameCore",
        Vector((p.x, p.y, fz - rad * 0.34)),
        rad * 0.64,
        mat_flame_core,
        segs=6,
        rings=5,
        scale_vec=(0.68, 0.68, 1.50),
    ))


def add_flame_cluster(objs, name, center, radius, height, mat_ember, mat_flame_outer, mat_flame_hot, seed=1):
    """Sculpted dynamic flickering fire tongues rising from an ember bed."""
    rng = random.Random(seed)
    c = Vector(center)

    # Central tall swirling tongue
    def _tongue(lbl, base_off, h_scale, r_scale, lean_x, lean_y, mat):
        bm = bmesh.new()
        th = height * h_scale
        tr = radius * r_scale
        pts = [
            c + base_off + Vector((0.0, 0.0, 0.0)),
            c + base_off + Vector((lean_x * 0.25, lean_y * 0.25, th * 0.32)),
            c + base_off + Vector((-lean_x * 0.18, -lean_y * 0.15, th * 0.68)),
            c + base_off + Vector((lean_x * 0.45, lean_y * 0.40, th)),
        ]
        rads = [tr * 0.86, tr * 0.98, tr * 0.56, tr * 0.08]
        loft_tube(bm, pts, rads, segs=8, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"{name}_{lbl}", bm, mat, smooth=True))

    _tongue("MainCore", Vector((0, 0, 0.01)), 0.72, 0.44, 0.02, -0.01, mat_flame_hot)
    _tongue("MainOuter", Vector((0, 0, 0.0)), 1.00, 0.56, -0.03, 0.02, mat_flame_outer)

    # 5 licking outer tongues around perimeter
    for ti in range(5):
        ang = (2.0 * math.pi * ti / 5.0) + rng.uniform(-0.22, 0.22)
        dist = radius * rng.uniform(0.32, 0.58)
        bo = Vector((math.cos(ang) * dist, math.sin(ang) * dist, -0.01))
        hs = rng.uniform(0.54, 0.86)
        rs = rng.uniform(0.28, 0.40)
        lx = math.cos(ang) * radius * 0.28
        ly = math.sin(ang) * radius * 0.28
        _tongue(f"Tongue_{ti}", bo, hs, rs, lx, ly, mat_flame_outer if ti % 2 == 0 else mat_flame_hot)

    # Glowing ember nuggets tucked at the base of the flames
    for ei in range(6):
        ang = (2.0 * math.pi * ei / 6.0) + rng.uniform(-0.2, 0.2)
        dist = radius * rng.uniform(0.25, 0.78)
        ep = c + Vector((math.cos(ang) * dist, math.sin(ang) * dist, rng.uniform(-0.015, 0.025)))
        er = radius * rng.uniform(0.18, 0.28)
        objs.append(add_sculpted_rock(
            f"{name}_Ember_{ei}",
            ep,
            (er * 1.15, er * 0.92, er * 0.72),
            mat_ember,
            seed=seed * 17 + ei,
            subdivs=1,
            chiseled=0.22,
        ))


def add_stylized_skull(objs, name, center, scale, mat_bone, mat_cavity, rot_mat3=None):
    """Readable tabletop catacomb skull (faces -Y in local space) with brow, cheekbones, jaw & dark sockets."""
    m = Matrix.Translation(Vector(center)) @ (rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4))
    s = float(scale)

    def _place(obj):
        for v in obj.data.vertices:
            v.co = m @ (v.co * s)
        obj.data.update()
        objs.append(obj)

    # Cranium dome (slightly elongated front-to-back)
    _place(add_sphere_part(f"{name}_Cranium", Vector((0.0, 0.015, 0.055)), 0.072, mat_bone, segs=10, rings=7, scale_vec=(0.88, 1.06, 0.96)))
    # Brow ridge + cheekbones
    _place(add_weathered_block(f"{name}_Brow", Vector((0.0, -0.052, 0.055)), (0.105, 0.042, 0.028), mat_bone, bevel=0.009, wear=0.001, seed=11))
    _place(add_weathered_block(f"{name}_Maxilla", Vector((0.0, -0.054, 0.008)), (0.078, 0.048, 0.052), mat_bone, bevel=0.010, wear=0.001, seed=12))
    # Subtle cheekbones flanking nose
    for sl, sx in [("L", -0.042), ("R", 0.042)]:
        _place(add_sphere_part(f"{name}_Cheek_{sl}", Vector((sx, -0.048, 0.020)), 0.024, mat_bone, segs=6, rings=5, scale_vec=(1.0, 0.85, 0.95)))
        # Dark recessed eye sockets (slightly proud of front face surface so crisp silhouette!)
        _place(add_sphere_part(f"{name}_Eye_{sl}", Vector((sx * 0.64, -0.068, 0.036)), 0.017, mat_cavity, segs=6, rings=5, scale_vec=(1.12, 0.55, 0.92)))
    # Dark nasal triangle + tooth line shadow
    _place(add_sphere_part(f"{name}_Nose", Vector((0.0, -0.074, 0.014)), 0.011, mat_cavity, segs=5, rings=4, scale_vec=(0.75, 0.50, 1.35)))
    _place(add_weathered_block(f"{name}_TeethLine", Vector((0.0, -0.076, -0.006)), (0.052, 0.012, 0.010), mat_cavity, bevel=0.002, wear=0.0, seed=13))


def add_femur_bone(objs, name, p0, p1, radius, mat_bone):
    """Sculpted long bone / femur with double knobby condyle ends."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    d = p1 - p0
    if d.length < 1e-4:
        return
    ax = d.normalized()
    ref = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    side = ax.cross(ref).normalized()

    bm = bmesh.new()
    mid = (p0 + p1) * 0.5
    pts = [p0, p0.lerp(mid, 0.35), mid, p1.lerp(mid, 0.35), p1]
    rads = [radius * 1.45, radius * 0.92, radius * 0.82, radius * 0.92, radius * 1.45]
    loft_tube(bm, pts, rads, segs=7, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj(f"{name}_Shaft", bm, mat_bone, smooth=True))

    # Twin condyle knuckles on each end
    for el, ep in [("A", p0), ("B", p1)]:
        for s_i, sg in enumerate((-1.0, 1.0)):
            objs.append(add_sphere_part(
                f"{name}_Knob_{el}_{s_i}",
                ep + side * (sg * radius * 0.95),
                radius * 1.25,
                mat_bone,
                segs=6,
                rings=5,
            ))


def add_reliquary_urn(objs, name, base_pos, scale, mat_body, mat_trim):
    """Turned medieval bronze-banded stone/clay reliquary urn with finial cross."""
    p = Vector(base_pos)
    s = float(scale)
    bm = bmesh.new()
    # Lathe profile (radius, z)
    prof = [
        (0.068, 0.00),
        (0.072, 0.025),
        (0.042, 0.055),
        (0.046, 0.085),
        (0.095, 0.165),
        (0.104, 0.235),
        (0.082, 0.295),
        (0.055, 0.330),
        (0.068, 0.355),
        (0.062, 0.375),
        (0.022, 0.415),
    ]
    segs = 12
    rings = []
    for rad, z in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ring.append(bm.verts.new(p + Vector((math.cos(a) * rad * s, math.sin(a) * rad * s, z * s))))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    objs.append(make_bmesh_obj(f"{name}_Vessel", bm, mat_body, smooth=True))

    # Twin bronze bands & small reliquary cross finial
    objs.append(add_torus_ring(f"{name}_BandMid", p + Vector((0, 0, 0.235 * s)), 0.106 * s, 0.011 * s, mat_trim, major_segs=12, minor_segs=6))
    objs.append(add_torus_ring(f"{name}_BandLip", p + Vector((0, 0, 0.355 * s)), 0.070 * s, 0.009 * s, mat_trim, major_segs=12, minor_segs=6))
    objs.append(add_weathered_block(f"{name}_CrossV", p + Vector((0, 0, 0.455 * s)), (0.018 * s, 0.016 * s, 0.085 * s), mat_trim, bevel=0.002 * s, wear=0.0, seed=1))
    objs.append(add_weathered_block(f"{name}_CrossH", p + Vector((0, 0, 0.468 * s)), (0.060 * s, 0.016 * s, 0.018 * s), mat_trim, bevel=0.002 * s, wear=0.0, seed=2))


# ===========================================================================
# 1. PROP_MINE_TIMBER_SUPPORT — Roman Mine Shaft Timber Frame (~3.0 x 0.9 x 3.0)
# ===========================================================================

def build_prop_mine_timber_support():
    clear_scene()
    objs = []

    # Heavy dark-oak timber, iron brackets, slate footing cobbles, warm glowing iron miner's lantern
    mat_oak = make_pbr_mat("MS_OakDark", "#47301d", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_oak_d = make_pbr_mat("MS_OakDeep", "#362314", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_oak_l = make_pbr_mat("MS_OakHewn", "#5c3f26", metallic=0.0, roughness=0.80, mobile_mat_type=0)
    mat_ash = make_pbr_mat("MS_PickHandle", "#7a5735", metallic=0.0, roughness=0.76, mobile_mat_type=0)
    mat_slate = make_pbr_mat("MS_Slate", "#4b5059", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_slate_d = make_pbr_mat("MS_SlateDark", "#393d45", metallic=0.02, roughness=0.90, mobile_mat_type=0)
    mat_gravel = make_pbr_mat("MS_Gravel", "#464442", metallic=0.0, roughness=0.91, mobile_mat_type=0)
    mat_rope = make_pbr_mat("MS_Rope", "#9a7d50", metallic=0.0, roughness=0.88, mobile_mat_type=0)

    mat_iron = make_pbr_mat("MS_Iron", "#272b32", metallic=0.84, roughness=0.42, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("MS_IronEdge", "#464c56", metallic=0.86, roughness=0.34, mobile_mat_type=1)
    mat_brass = make_pbr_mat("MS_Brass", "#b98a32", metallic=0.84, roughness=0.32, mobile_mat_type=1)

    mat_lantern_glow = make_pbr_mat(
        "MS_LanternGlow",
        "#fbbf24",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#f59e0b",
        emission_strength=2.9,
        mobile_mat_type=3,
    )
    mat_lantern_hot = make_pbr_mat(
        "MS_LanternHot",
        "#fde047",
        metallic=0.0,
        roughness=0.16,
        emission_hex="#fbbf24",
        emission_strength=3.4,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Left & Right Grounded Footings (Walk-Through Center Wide Open!)
    # ------------------------------------------------------------------
    for s_lbl, sx in [("L", -1.24), ("R", 1.24)]:
        # Crushed slate gravel pad under each post footing (kept strictly at X = +-1.24!)
        objs.append(add_sculpted_rock(
            f"MS_Pad_{s_lbl}",
            Vector((sx, 0.0, 0.055)),
            (0.32, 0.44, 0.075),
            mat_gravel,
            seed=10 if sx < 0 else 20,
            subdivs=2,
            flat_bottom_z=0.0,
            chiseled=0.14,
        ))
        # Heavy oak sole-plate timber resting firmly at Z = 0.0..0.11
        objs.append(add_weathered_block(
            f"MS_SolePlate_{s_lbl}",
            Vector((sx, 0.0, 0.062)),
            (0.42, 0.72, 0.124),
            mat_oak_d,
            bevel=0.016,
            wear=0.006,
            flat_bottom=True,
            flat_top=True,
            seed=11 if sx < 0 else 21,
        ))
        # Flanking wedged slate stones around the sole-plate
        for ri, (rx, ry, rr) in enumerate([
            (sx + (0.22 if sx < 0 else -0.22), 0.24, 0.095),
            (sx + (-0.18 if sx < 0 else 0.18), -0.28, 0.110),
            (sx + (-0.22 if sx < 0 else 0.22), 0.18, 0.088),
        ]):
            objs.append(add_sculpted_rock(
                f"MS_FootingRock_{s_lbl}_{ri}",
                Vector((rx, ry, rr * 0.45)),
                (rr * 1.15, rr * 0.92, rr * 0.65),
                mat_slate if ri % 2 == 0 else mat_slate_d,
                seed=30 + ri + (0 if sx < 0 else 10),
                subdivs=1,
                flat_bottom_z=0.0,
            ))

    # ------------------------------------------------------------------
    # 2. Twin Battered Dark-Oak Vertical Posts & Massive Overhead Cap Beam
    # ------------------------------------------------------------------
    # Inner clear span: X = -1.04..+1.04 (~2.08u wide!), overhead clearance Z up to 2.52!
    bm_frame = bmesh.new()
    # Left & right battered vertical mine posts (tilt inward gently like authentic Roman timber sets)
    bm_add_beam_between(bm_frame, Vector((-1.24, 0.0, 0.11)), Vector((-1.15, 0.0, 2.66)), 0.27, 0.27, up_hint=Vector((0, 1, 0)), bevel=0.016)
    bm_add_beam_between(bm_frame, Vector((1.24, 0.0, 0.11)), Vector((1.15, 0.0, 2.66)), 0.27, 0.27, up_hint=Vector((0, 1, 0)), bevel=0.016)
    # Diagonal knee braces (45 deg heavy oak struts bracing cap beam)
    bm_add_beam_between(bm_frame, Vector((-1.14, 0.0, 1.94)), Vector((-0.56, 0.0, 2.62)), 0.20, 0.21, up_hint=Vector((0, 1, 0)), bevel=0.014)
    bm_add_beam_between(bm_frame, Vector((1.14, 0.0, 1.94)), Vector((0.56, 0.0, 2.62)), 0.20, 0.21, up_hint=Vector((0, 1, 0)), bevel=0.014)
    # Short double-post buttress cleats at front/back of each post base
    for s_sgn in (-1.0, 1.0):
        for y_sgn in (-1.0, 1.0):
            bm_add_beam_between(
                bm_frame,
                Vector((s_sgn * 1.24, y_sgn * 0.26, 0.11)),
                Vector((s_sgn * 1.22, y_sgn * 0.12, 0.44)),
                0.14, 0.11,
                up_hint=Vector((1, 0, 0)),
                bevel=0.010,
            )
    objs.append(make_bmesh_obj("MS_TimberPosts", bm_frame, mat_oak, smooth=False))

    # Massive Hewn Overhead Cap Beam (X: -1.52..+1.52, Z: 2.58..2.88)
    objs.append(add_weathered_block(
        "MS_CapBeam",
        Vector((0.0, 0.0, 2.73)),
        (3.04, 0.31, 0.30),
        mat_oak_l,
        bevel=0.018,
        wear=0.008,
        seed=51,
        subdiv=1,
    ))
    # Secondary parallel overhead purlin cross-bracing beams at front & back of the mine gallery frame
    for pi, py in enumerate((-0.34, 0.34)):
        objs.append(add_weathered_block(
            f"MS_CrossPurlin_{pi}",
            Vector((0.0, py, 2.81)),
            (2.86, 0.15, 0.16),
            mat_oak_d,
            bevel=0.012,
            wear=0.006,
            seed=55 + pi,
        ))

    # Overhead Mine Roof Lagging Planks / Split-Oak Crib Logs resting across the cap & purlins (Z: 2.88..3.00)
    lag_xs = [-1.18, -0.78, -0.38, 0.02, 0.42, 0.82, 1.20]
    rng = random.Random(77)
    for li, lx in enumerate(lag_xs):
        ly_len = rng.uniform(0.84, 0.94)
        lw = rng.uniform(0.24, 0.30)
        lh = rng.uniform(0.085, 0.115)
        objs.append(add_weathered_block(
            f"MS_RoofLagging_{li}",
            Vector((lx, rng.uniform(-0.03, 0.03), 2.89 + lh * 0.45)),
            (lw, ly_len, lh),
            mat_oak if li % 2 == 0 else mat_oak_l,
            rot_mat3=rot_deg(rng.uniform(-2.0, 2.0), rng.uniform(-1.5, 1.5), rng.uniform(-3.0, 3.0)),
            bevel=0.012,
            wear=0.005,
            seed=60 + li,
        ))
    # Wedged slate ceiling stones resting atop the lagging to show rock pressure
    for wi, (wx, wy, wr) in enumerate([(-0.96, 0.08, 0.14), (0.28, -0.06, 0.12), (0.98, 0.10, 0.13)]):
        objs.append(add_sculpted_rock(
            f"MS_RoofSlate_{wi}",
            Vector((wx, wy, 2.98 + wr * 0.25)),
            (wr * 1.4, wr * 1.1, wr * 0.45),
            mat_slate,
            seed=80 + wi,
            subdivs=1,
            flat_bottom_z=2.94,
        ))

    # ------------------------------------------------------------------
    # 3. Forged Iron Corner Brackets, Reinforcement Straps & Rivet Bolts
    # ------------------------------------------------------------------
    bm_iron = bmesh.new()
    for s_sgn in (-1.0, 1.0):
        # Heavy U-wrapping iron corner plates on Front (-Y) and Back (+Y) of post-to-cap joint
        for y_sgn in (-1.0, 1.0):
            yf = y_sgn * 0.168  # proud of 0.155 half-depth -> zero Z-fighting!
            # Horizontal arm on cap beam
            bm_add_chamfer_box(bm_iron, Vector((s_sgn * 1.05, yf, 2.73)), (0.56, 0.032, 0.11), bevel=0.004)
            # Vertical arm down post
            bm_add_chamfer_box(bm_iron, Vector((s_sgn * 1.16, yf, 2.46)), (0.11, 0.032, 0.56), bevel=0.004)
            # Knee brace iron gusset plate
            bm_add_chamfer_box(bm_iron, Vector((s_sgn * 0.62, yf, 2.60)), (0.18, 0.032, 0.12), bevel=0.004)
            bm_add_chamfer_box(bm_iron, Vector((s_sgn * 1.13, yf, 1.98)), (0.14, 0.032, 0.18), bevel=0.004)
            # Rivet bolt heads along the brackets
            for rx, rz in [
                (s_sgn * 1.24, 2.73), (s_sgn * 0.86, 2.73),
                (s_sgn * 1.16, 2.54), (s_sgn * 1.16, 2.28),
                (s_sgn * 0.62, 2.60), (s_sgn * 1.13, 1.98),
            ]:
                bm_add_chamfer_box(bm_iron, Vector((rx, yf + y_sgn * 0.022, rz)), (0.038, 0.026, 0.038), bevel=0.005)

        # Iron base shoe strap wrapping lower post
        bm_add_chamfer_box(bm_iron, Vector((s_sgn * 1.23, 0.0, 0.36)), (0.315, 0.315, 0.075), bevel=0.005)
        for y_sgn in (-1.0, 1.0):
            bm_add_chamfer_box(bm_iron, Vector((s_sgn * 1.23, y_sgn * 0.168, 0.36)), (0.042, 0.024, 0.042), bevel=0.005)

    objs.append(make_bmesh_obj("MS_IronBrackets", bm_iron, mat_iron, smooth=False))

    # ------------------------------------------------------------------
    # 4. Warm Glowing Hanging Iron Miner's Lantern (Right Knee Brace!)
    # ------------------------------------------------------------------
    HOOK_BASE = Vector((0.76, -0.14, 2.40))
    HOOK_TIP = Vector((0.76, -0.28, 2.38))
    # Forged iron lantern bracket bolted to front of right knee brace
    bm_lbrk = bmesh.new()
    bm_add_chamfer_box(bm_lbrk, Vector((0.76, -0.125, 2.40)), (0.08, 0.035, 0.14), bevel=0.004)
    bm_add_beam_between(bm_lbrk, HOOK_BASE, HOOK_TIP, 0.024, 0.024, bevel=0.003)
    bm_add_beam_between(bm_lbrk, Vector((0.76, -0.14, 2.31)), Vector((0.76, -0.24, 2.38)), 0.018, 0.018, bevel=0.002)
    objs.append(make_bmesh_obj("MS_LanternHook", bm_lbrk, mat_iron, smooth=False))

    # Hanging iron chain (from Z=2.38 down to lantern bail at Z=2.12)
    add_chain_between(objs, "MS_LanternChain", HOOK_TIP, Vector((0.76, -0.28, 2.13)), mat_iron_l, sag=0.0, link_len=0.062, link_w=0.024, wire_r=0.0075)

    # Forged Iron Cage Lantern (centered at X=0.76, Y=-0.28, Z=1.72..2.13)
    LC = Vector((0.76, -0.28, 1.90))
    objs.append(add_torus_ring("MS_LanternBail", LC + Vector((0, 0, 0.215)), 0.034, 0.008, mat_iron_l, rot_mat3=rot_deg(90, 0, 0), major_segs=10, minor_segs=6))
    # Stepped peaked lantern hood & chimney vent
    objs.append(add_faceted_cylinder("MS_LanternCap", LC + Vector((0, 0, 0.145)), 0.115, 0.038, 0.095, None, mat_iron, segs=6, bevel=0.004))
    objs.append(add_faceted_cylinder("MS_LanternChimney", LC + Vector((0, 0, 0.195)), 0.034, 0.042, 0.036, None, mat_iron_l, segs=6, bevel=0.003))
    # Heavy forged bottom oil reservoir base
    objs.append(add_faceted_cylinder("MS_LanternBase", LC + Vector((0, 0, -0.135)), 0.098, 0.115, 0.058, None, mat_iron, segs=6, bevel=0.005))
    objs.append(add_faceted_cylinder("MS_LanternBrassRim", LC + Vector((0, 0, -0.102)), 0.094, 0.094, 0.018, None, mat_brass, segs=8, bevel=0.003))
    # 4 outer forged iron guard cage bars & middle protective ring
    bm_cage = bmesh.new()
    for ci in range(4):
        ca = math.radians(ci * 90.0 + 45.0)
        p_b = LC + Vector((math.cos(ca) * 0.092, math.sin(ca) * 0.092, -0.105))
        p_t = LC + Vector((math.cos(ca) * 0.096, math.sin(ca) * 0.096, 0.102))
        bm_add_cyl_between(bm_cage, p_b, p_t, 0.009, 0.009, segs=6)
    objs.append(make_bmesh_obj("MS_LanternCage", bm_cage, mat_iron_l, smooth=False))
    objs.append(add_torus_ring("MS_LanternGuardRing", LC, 0.096, 0.0085, mat_iron_l, major_segs=12, minor_segs=6))
    # Warm glowing lantern glass cylinder + bright core flame
    objs.append(add_faceted_cylinder("MS_LanternGlass", LC, 0.072, 0.075, 0.195, None, mat_lantern_glow, segs=8, bevel=0.004, smooth=True))
    objs.append(add_sphere_part("MS_LanternCore", LC + Vector((0, 0, -0.01)), 0.042, mat_lantern_hot, segs=8, rings=6, scale_vec=(0.85, 0.85, 1.45)))

    # ------------------------------------------------------------------
    # 5. Miner's Pickaxe Leaning Against Left Post + Coiled Rope on Right
    # ------------------------------------------------------------------
    # Handle rests solidly on ground/sole-plate at (-0.92, -0.25, 0.03) and leans right into left post at (-1.10, -0.14, 1.12)
    P_BOT = Vector((-0.88, -0.25, 0.03))
    P_TOP = Vector((-1.11, -0.15, 1.12))
    bm_pick_h = bmesh.new()
    bm_add_cyl_between(bm_pick_h, P_BOT, P_TOP, 0.024, 0.029, segs=8)
    objs.append(make_bmesh_obj("MS_PickHandle", bm_pick_h, mat_ash, smooth=True))

    # Pickaxe forged iron head mounted near top of handle (curved transverse double pick + chisel!)
    pick_dir = (P_TOP - P_BOT).normalized()
    head_c = P_BOT.lerp(P_TOP, 0.90)
    # Orient pick head blades curving cleanly across X/Y so clearly visible from Front-3/4 and Side!
    blade_axis = Vector((0.35, -0.94, 0.0)).normalized()
    blade_axis = (blade_axis - pick_dir * blade_axis.dot(pick_dir)).normalized()
    bm_pick_m = bmesh.new()
    # Heavy central eye socket collar around handle
    bm_add_cyl_between(bm_pick_m, head_c - pick_dir * 0.055, head_c + pick_dir * 0.055, 0.044, 0.046, segs=8)
    # Left sharp curved mining spike
    pts_s1 = [
        head_c,
        head_c + blade_axis * 0.14 - pick_dir * 0.025,
        head_c + blade_axis * 0.28 - pick_dir * 0.075,
        head_c + blade_axis * 0.38 - pick_dir * 0.135,
    ]
    loft_tube(bm_pick_m, pts_s1, [0.032, 0.026, 0.017, 0.005], segs=4, cap_start=True, cap_end=True)
    # Right flat mattock chisel blade
    pts_s2 = [
        head_c,
        head_c - blade_axis * 0.13 - pick_dir * 0.022,
        head_c - blade_axis * 0.26 - pick_dir * 0.062,
        head_c - blade_axis * 0.34 - pick_dir * 0.095,
    ]
    loft_tube(bm_pick_m, pts_s2, [0.032, 0.028, 0.025, 0.010], segs=4, aspect_x=0.55, aspect_y=1.45, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("MS_PickHead", bm_pick_m, mat_iron_l, smooth=False))

    # Storytelling touch: coiled hemp mining rope resting on the right sole-plate front corner
    for rci in range(3):
        objs.append(add_torus_ring(
            f"MS_RopeCoil_{rci}",
            Vector((1.06, -0.22, 0.142 + rci * 0.034)),
            0.105 - rci * 0.006,
            0.019,
            mat_rope,
            rot_mat3=rot_deg(2.0 * (rci - 1), -3.0, rci * 18.0),
            major_segs=14,
            minor_segs=6,
        ))

    export_and_verify_terrain("prop_mine_timber_support", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 2. PROP_MINE_RAIL_TRACK — Timber-Sleeper & Iron-Rail Track (~1.2 x 3.0 x 0.25)
# ===========================================================================

def build_prop_mine_rail_track():
    clear_scene()
    objs = []

    mat_gravel = make_pbr_mat("MR_GravelBed", "#45474d", metallic=0.01, roughness=0.91, mobile_mat_type=0)
    mat_slate = make_pbr_mat("MR_Slate", "#535862", metallic=0.02, roughness=0.87, mobile_mat_type=0)
    mat_slate_d = make_pbr_mat("MR_SlateDark", "#3a3e46", metallic=0.02, roughness=0.90, mobile_mat_type=0)

    mat_tie_a = make_pbr_mat("MR_TieOakA", "#543a24", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_tie_b = make_pbr_mat("MR_TieOakB", "#432d1b", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_tie_c = make_pbr_mat("MR_TieOakC", "#63462c", metallic=0.0, roughness=0.84, mobile_mat_type=0)

    mat_iron_rail = make_pbr_mat("MR_IronRail", "#525866", metallic=0.88, roughness=0.30, mobile_mat_type=1)
    mat_iron_dark = make_pbr_mat("MR_IronSpike", "#2c3038", metallic=0.84, roughness=0.44, mobile_mat_type=1)
    mat_silver = make_pbr_mat("MR_SilverOre", "#e2ebf5", metallic=0.84, roughness=0.20, mobile_mat_type=1)
    mat_crys_ice = make_pbr_mat(
        "MR_CrystalChip",
        "#67e8f9",
        metallic=0.06,
        roughness=0.16,
        emission_hex="#38bdf8",
        emission_strength=1.35,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Crushed Slate Gravel Ballast Bed (Y: -1.48..+1.48, X: -0.60..+0.60, Z: 0..0.075)
    # ------------------------------------------------------------------
    bm_bed = bmesh.new()
    y_segs = 16
    prof_x = [-0.60, -0.46, -0.20, 0.20, 0.46, 0.60]
    prof_z = [0.0, 0.062, 0.076, 0.076, 0.062, 0.0]
    rows_v = []
    for yi in range(y_segs + 1):
        ty = yi / float(y_segs)
        yv = -1.48 + ty * 2.96
        row = []
        for xi, (px, pz) in enumerate(zip(prof_x, prof_z)):
            wob_x = _hash_noise(px * 2.5, yv * 1.8, 0.5, seed=101) * (0.035 if xi in (0, 5) else 0.012)
            wob_z = _hash_noise(px * 3.0, yv * 2.1, 1.2, seed=102) * (0.0 if pz < 0.01 else 0.010)
            # Slightly taper ends to ground smoothly at Y = +-1.48
            end_s = 1.0 if (0 < yi < y_segs) else 0.85
            row.append(bm_bed.verts.new(Vector((px + wob_x, yv, max(0.0, (pz + wob_z) * end_s)))))
        rows_v.append(row)

    # Top surface quads
    for yi in range(y_segs):
        for xi in range(len(prof_x) - 1):
            bm_bed.faces.new((rows_v[yi][xi], rows_v[yi][xi + 1], rows_v[yi + 1][xi + 1], rows_v[yi + 1][xi]))
    # Bottom flat underside (Z=0)
    for yi in range(y_segs):
        bm_bed.faces.new((rows_v[yi][5], rows_v[yi][0], rows_v[yi + 1][0], rows_v[yi + 1][5]))
    # End caps
    bm_bed.faces.new(list(reversed(rows_v[0])))
    bm_bed.faces.new(rows_v[-1])
    objs.append(make_bmesh_obj("MR_GravelBed", bm_bed, mat_gravel, smooth=False))

    # Scattered angular crushed slate ballast rocks along both gravel shoulders & center
    rng = random.Random(214)
    for gi in range(28):
        side = -1.0 if gi % 2 == 0 else 1.0
        gx = side * rng.uniform(0.38, 0.56) if gi < 20 else rng.uniform(-0.24, 0.24)
        gy = -1.36 + (gi / 27.0) * 2.72 + rng.uniform(-0.07, 0.07)
        gr = rng.uniform(0.036, 0.068)
        gz = 0.042 if abs(gx) > 0.44 else 0.068
        objs.append(add_sculpted_rock(
            f"MR_Ballast_{gi}",
            Vector((gx, gy, gz)),
            (gr * 1.25, gr * 0.95, gr * 0.55),
            mat_slate if gi % 3 != 0 else mat_slate_d,
            rot_mat3=rot_deg(rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(0, 360)),
            seed=220 + gi,
            subdivs=1,
            flat_bottom_z=0.005,
        ))

    # ------------------------------------------------------------------
    # 2. Nine Weathered Timber Sleepers (Rail Ties) Along Y
    # ------------------------------------------------------------------
    tie_mats = [mat_tie_a, mat_tie_b, mat_tie_c]
    tie_ys = [-1.32 + i * 0.33 for i in range(9)]
    TIE_TOP_Z = 0.142
    for ti, ty in enumerate(tie_ys):
        tw = rng.uniform(0.98, 1.06)
        td = rng.uniform(0.125, 0.142)
        th = 0.084
        tx = rng.uniform(-0.018, 0.018)
        objs.append(add_weathered_block(
            f"MR_Sleeper_{ti}",
            Vector((tx, ty, TIE_TOP_Z - th * 0.5)),
            (tw, td, th),
            tie_mats[ti % 3],
            rot_mat3=rot_deg(rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), rng.uniform(-2.2, 2.2)),
            bevel=0.012,
            wear=0.005,
            flat_top=True,
            seed=260 + ti,
        ))

    # ------------------------------------------------------------------
    # 3. Twin Flanged Iron Minecart Rails (X = +-0.33, Y: -1.48..+1.48, Z: 0.140..0.228)
    # ------------------------------------------------------------------
    RAIL_X = 0.33
    bm_rails = bmesh.new()
    # Authentic flanged T-rail profile in (dx, z)
    rail_prof = [
        (-0.044, 0.140),
        (0.044, 0.140),
        (0.040, 0.156),
        (0.016, 0.162),
        (0.016, 0.200),
        (0.030, 0.208),
        (0.028, 0.228),
        (-0.028, 0.228),
        (-0.030, 0.208),
        (-0.016, 0.200),
        (-0.016, 0.162),
        (-0.040, 0.156),
    ]
    n_rp = len(rail_prof)
    for rx_s in (-RAIL_X, RAIL_X):
        r_rows = []
        for yi in range(13):
            yv = -1.48 + (yi / 12.0) * 2.96
            ring = [bm_rails.verts.new(Vector((rx_s + px, yv, pz))) for (px, pz) in rail_prof]
            r_rows.append(ring)
        for yi in range(12):
            ra, rb = r_rows[yi], r_rows[yi + 1]
            for k in range(n_rp):
                nk = (k + 1) % n_rp
                bm_rails.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_rails.faces.new(list(reversed(r_rows[0])))
        bm_rails.faces.new(r_rows[-1])
    objs.append(make_bmesh_obj("MR_IronRails", bm_rails, mat_iron_rail, smooth=False))

    # Forged iron rail spikes & midpoint fishplate splice plates
    bm_hdw = bmesh.new()
    for rx_s in (-RAIL_X, RAIL_X):
        for ty in tie_ys:
            for sp_off in (-0.050, 0.050):
                # Tie plate + square rail spike head clamping the rail foot
                bm_add_chamfer_box(bm_hdw, Vector((rx_s + sp_off, ty, 0.156)), (0.024, 0.026, 0.032), bevel=0.003)
                bm_add_chamfer_box(bm_hdw, Vector((rx_s + sp_off * 0.78, ty, 0.169)), (0.030, 0.022, 0.012), bevel=0.002)
        # Bolted fishplate joint bar near Y = +0.165
        for side_s in (-1.0, 1.0):
            bm_add_chamfer_box(bm_hdw, Vector((rx_s + side_s * 0.026, 0.165, 0.182)), (0.018, 0.24, 0.038), bevel=0.003)
            for by in (0.09, 0.24):
                bm_add_chamfer_box(bm_hdw, Vector((rx_s + side_s * 0.038, by, 0.182)), (0.014, 0.022, 0.022), bevel=0.003)
    objs.append(make_bmesh_obj("MR_SpikesFishplates", bm_hdw, mat_iron_dark, smooth=False))

    # ------------------------------------------------------------------
    # 4. Scattered Gleaming Roman Silver Ore Chunks & Tiny Crystal Shards
    # ------------------------------------------------------------------
    ore_specs = [
        # (x, y, z, scale, has_crystal)
        (-0.48, -0.82, 0.10, 0.095, True),
        (0.49, -0.44, 0.095, 0.088, False),
        (0.08, -0.18, 0.115, 0.082, False),
        (-0.14, 0.48, 0.110, 0.078, True),
        (0.47, 0.76, 0.105, 0.098, True),
        (-0.46, 0.98, 0.095, 0.084, False),
        (0.16, -1.04, 0.105, 0.072, False),
        (-0.10, 1.12, 0.105, 0.075, False),
    ]
    for oi, (ox, oy, oz, osz, has_c) in enumerate(ore_specs):
        # Dark slate matrix rock
        objs.append(add_sculpted_rock(
            f"MR_OreMatrix_{oi}",
            Vector((ox, oy, oz)),
            (osz * 1.15, osz * 0.92, osz * 0.78),
            mat_slate_d,
            rot_mat3=rot_deg(rng.uniform(-20, 20), rng.uniform(-20, 20), rng.uniform(0, 360)),
            seed=300 + oi,
            subdivs=1,
            flat_bottom_z=0.02,
        ))
        # Gleaming metallic Roman silver ore nugget protruding proudly from the rock!
        objs.append(add_sculpted_rock(
            f"MR_SilverChunk_{oi}",
            Vector((ox + rng.uniform(-0.02, 0.02), oy + rng.uniform(-0.02, 0.02), oz + osz * 0.42)),
            (osz * 0.74, osz * 0.62, osz * 0.52),
            mat_silver,
            rot_mat3=rot_deg(rng.uniform(-30, 30), rng.uniform(-30, 30), rng.uniform(0, 360)),
            seed=320 + oi,
            subdivs=1,
            chiseled=0.28,
        ))
        if has_c:
            # Tiny glowing pale ice-blue crystal shard tucked in the ore chunk
            cdir = Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), 1.0)).normalized()
            objs.append(add_hex_crystal(
                f"MR_OreCrystal_{oi}",
                Vector((ox, oy, oz + osz * 0.25)),
                cdir,
                length=0.14 + (oi % 2) * 0.03,
                radius=0.028,
                mat=mat_crys_ice,
                sides=6,
                seed=340 + oi,
            ))

    export_and_verify_terrain("prop_mine_rail_track", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 3. PROP_MINE_ORE_VEIN — Jagged Limestone/Slate Spire, Silver Veins & Crystals
#    (~2.3 x 2.0 x 2.8)
# ===========================================================================

def build_prop_mine_ore_vein():
    clear_scene()
    objs = []

    mat_limestone = make_pbr_mat("OV_Limestone", "#5c606a", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_slate = make_pbr_mat("OV_SlateMid", "#464b55", metallic=0.03, roughness=0.88, mobile_mat_type=0)
    mat_slate_d = make_pbr_mat("OV_SlateDark", "#353942", metallic=0.03, roughness=0.90, mobile_mat_type=0)
    mat_scree = make_pbr_mat("OV_Scree", "#4d5058", metallic=0.01, roughness=0.91, mobile_mat_type=0)

    # Metallic gleaming Roman silver veins & exposed raw silver ore
    mat_silver = make_pbr_mat("OV_RomanSilver", "#dfe9f5", metallic=0.86, roughness=0.20, mobile_mat_type=1)
    mat_silver_d = make_pbr_mat("OV_SilverTarnish", "#aebbc9", metallic=0.82, roughness=0.28, mobile_mat_type=1)

    # Glowing pale ice-blue subterranean crystal clusters (mobile_mat_type=3)
    mat_crys_bright = make_pbr_mat(
        "OV_CrystalIceBright",
        "#67e8f9",
        metallic=0.05,
        roughness=0.14,
        emission_hex="#38e8ff",
        emission_strength=1.55,
        mobile_mat_type=3,
    )
    mat_crys_pale = make_pbr_mat(
        "OV_CrystalIcePale",
        "#a5f3fc",
        metallic=0.06,
        roughness=0.14,
        emission_hex="#67e8f9",
        emission_strength=1.20,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Grounded Stratified Limestone & Slate Base Apron (~2.25 x 1.95)
    # ------------------------------------------------------------------
    objs.append(add_sculpted_rock(
        "OV_BaseApron",
        Vector((0.0, 0.0, 0.24)),
        (1.12, 0.96, 0.34),
        mat_slate_d,
        seed=401,
        subdivs=2,
        flat_bottom_z=0.0,
        chiseled=0.18,
        strata_amp=0.06,
    ))
    objs.append(add_sculpted_rock(
        "OV_BaseShelf_L",
        Vector((-0.56, -0.26, 0.42)),
        (0.58, 0.52, 0.48),
        mat_limestone,
        rot_mat3=rot_deg(6, -12, 18),
        seed=402,
        subdivs=2,
        flat_bottom_z=0.0,
        chiseled=0.22,
    ))
    objs.append(add_sculpted_rock(
        "OV_BaseShelf_R",
        Vector((0.60, 0.16, 0.38)),
        (0.56, 0.50, 0.44),
        mat_slate,
        rot_mat3=rot_deg(-8, 10, -24),
        seed=403,
        subdivs=2,
        flat_bottom_z=0.0,
        chiseled=0.22,
    ))

    # ------------------------------------------------------------------
    # 2. Towering Jagged Central Spire + Flanking Craggy Buttresses (Z up to 2.78!)
    # ------------------------------------------------------------------
    def _build_jagged_spire(name, base_xy, height, r_bot, r_top, lean_xy, mat, seed=1):
        bm = bmesh.new()
        rng = random.Random(seed)
        rings = 7
        segs = 9
        bx, by = base_xy
        lx, ly = lean_xy
        v_rings = []
        ang_jitter = [rng.uniform(-0.18, 0.18) for _ in range(segs)]
        rad_lobes = [rng.uniform(0.76, 1.24) for _ in range(segs)]
        for ri in range(rings):
            t = ri / float(rings - 1)
            zv = t * height
            # Taper with jagged rock-strata step ledges
            step_bump = 1.0 + 0.08 * math.sin(t * math.pi * 5.0 + seed)
            rad = (r_bot * (1.0 - t) + r_top * t) * step_bump
            cx = bx + lx * (t ** 1.25)
            cy = by + ly * (t ** 1.25)
            ring = []
            for k in range(segs):
                a = (2.0 * math.pi * k / segs) + ang_jitter[k] + t * 0.28
                rl = rad * rad_lobes[k] * (1.0 + 0.16 * _hash_noise(math.cos(a) * 2.0, math.sin(a) * 2.0, t * 4.0, seed))
                ring.append(bm.verts.new(Vector((cx + math.cos(a) * rl, cy + math.sin(a) * rl, zv))))
            v_rings.append(ring)
        for ri in range(rings - 1):
            ra, rb = v_rings[ri], v_rings[ri + 1]
            for k in range(segs):
                nk = (k + 1) % segs
                bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        # Jagged asymmetric rock peak crown
        v_apex = bm.verts.new(Vector((bx + lx * 1.06, by + ly * 1.06, height + 0.16)))
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((v_rings[-1][k], v_rings[-1][nk], v_apex))
        bm.faces.new(list(reversed(v_rings[0])))
        return make_bmesh_obj(name, bm, mat, smooth=False)

    # Main towering limestone-slate spire (reaches Z = 2.78)
    objs.append(_build_jagged_spire("OV_MainSpire", (-0.06, 0.08), 2.62, 0.72, 0.18, (-0.18, 0.12), mat_slate, seed=410))
    # Front-right angular limestone crag (reaches Z = 1.88)
    objs.append(_build_jagged_spire("OV_RightButtress", (0.50, -0.14), 1.72, 0.50, 0.14, (0.20, -0.14), mat_limestone, seed=411))
    # Back-left dark slate crag (reaches Z = 2.08)
    objs.append(_build_jagged_spire("OV_BackLeftCrag", (-0.54, 0.24), 1.92, 0.52, 0.15, (-0.16, 0.16), mat_slate_d, seed=412))
    # Front-left lower jagged limestone tooth (reaches Z = 1.24)
    objs.append(_build_jagged_spire("OV_FrontTooth", (-0.42, -0.46), 1.12, 0.40, 0.11, (-0.14, -0.18), mat_limestone, seed=413))

    # Loose angular scree rocks around the base skirt
    scree_pts = [
        (-0.88, -0.52, 0.18), (0.14, -0.78, 0.16), (0.86, -0.48, 0.19),
        (0.92, 0.44, 0.17), (-0.12, 0.82, 0.18), (-0.90, 0.46, 0.16),
    ]
    for si, (sx, sy, sr) in enumerate(scree_pts):
        objs.append(add_sculpted_rock(
            f"OV_Scree_{si}",
            Vector((sx, sy, sr * 0.42)),
            (sr * 1.25, sr * 0.95, sr * 0.65),
            mat_scree if si % 2 == 0 else mat_slate_d,
            seed=420 + si,
            subdivs=1,
            flat_bottom_z=0.0,
        ))

    # ------------------------------------------------------------------
    # 3. Embedded Metallic Roman Silver Veins Hugging the Spire Surfaces
    # ------------------------------------------------------------------
    def _spire_surface_pt(base_xy, height, r_bot, r_top, lean_xy, t, ang, radial_scale=0.98):
        bx, by = base_xy
        lx, ly = lean_xy
        zv = t * height
        rad = (r_bot * (1.0 - t) + r_top * t) * radial_scale
        cx = bx + lx * (t ** 1.25)
        cy = by + ly * (t ** 1.25)
        return Vector((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad, zv))

    # Build thick, deeply rooted silver ore veins that hug each spire's exact tapered geometry (ZERO air gaps!)
    def _add_embedded_vein(vname, base_xy, height, r_bot, r_top, lean_xy, t_list, ang_list, rads, mat):
        bm_v = bmesh.new()
        pts = [
            _spire_surface_pt(base_xy, height, r_bot, r_top, lean_xy, tv, av, radial_scale=0.94)
            for tv, av in zip(t_list, ang_list)
        ]
        # Generous aspect so vein penetrates deep inside rock while gleaming proudly on outer face!
        loft_tube(bm_v, pts, rads, segs=6, aspect_x=1.45, aspect_y=1.15, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(vname, bm_v, mat, smooth=False))

    # Vein 0: Front-facing winding Roman silver seam climbing the Main Spire (Z = 0.25..2.30)
    _add_embedded_vein(
        "OV_SilverVein_MainFront",
        (-0.06, 0.08), 2.62, 0.72, 0.18, (-0.18, 0.12),
        [0.10, 0.28, 0.48, 0.68, 0.86],
        [-2.15, -1.85, -1.55, -1.25, -1.50],
        [0.11, 0.12, 0.10, 0.085, 0.055],
        mat_silver,
    )
    # Vein 1: Rear-right silver seam winding up Main Spire (visible from Back-3/4 & Side!)
    _add_embedded_vein(
        "OV_SilverVein_MainBack",
        (-0.06, 0.08), 2.62, 0.72, 0.18, (-0.18, 0.12),
        [0.12, 0.34, 0.56, 0.78],
        [0.65, 0.95, 1.30, 1.65],
        [0.11, 0.115, 0.095, 0.065],
        mat_silver,
    )
    # Vein 2: Right Buttress gleaming silver seam
    _add_embedded_vein(
        "OV_SilverVein_Right",
        (0.50, -0.14), 1.72, 0.50, 0.14, (0.20, -0.14),
        [0.14, 0.40, 0.66, 0.88],
        [-1.35, -1.00, -0.65, -0.95],
        [0.095, 0.105, 0.085, 0.055],
        mat_silver_d,
    )
    # Vein 3: Back-Left Crag silver seam
    _add_embedded_vein(
        "OV_SilverVein_BackLeft",
        (-0.54, 0.24), 1.92, 0.52, 0.15, (-0.16, 0.16),
        [0.15, 0.42, 0.68, 0.88],
        [2.45, 2.75, 3.05, 2.75],
        [0.095, 0.105, 0.085, 0.055],
        mat_silver,
    )

    # Chunky raw metallic silver ore nodules embedded deeply along ledges
    ore_nodules = [
        (Vector((-0.24, -0.44, 0.62)), 0.15),
        (Vector((0.36, -0.42, 0.48)), 0.14),
        (Vector((-0.02, -0.32, 1.44)), 0.13),
        (Vector((0.18, 0.48, 0.98)), 0.14),
        (Vector((-0.62, 0.10, 1.02)), 0.13),
        (Vector((0.56, -0.26, 1.12)), 0.12),
    ]
    for ni, (np, nr) in enumerate(ore_nodules):
        objs.append(add_sculpted_rock(
            f"OV_SilverNodule_{ni}",
            np,
            (nr * 1.18, nr * 0.95, nr * 0.85),
            mat_silver,
            seed=440 + ni,
            subdivs=1,
            chiseled=0.28,
        ))

    # ------------------------------------------------------------------
    # 4. Glowing Pale Ice-Blue Crystal Clusters Erupting from Crevices!
    # ------------------------------------------------------------------
    crystal_clusters = [
        # Cluster 0: Dramatic central front cleft facing -Y (angled upward-outward like true quartz needles!)
        (Vector((-0.02, -0.24, 1.24)), [
            ((0.10, -0.58, 0.80), 0.78, 0.088),
            ((-0.28, -0.52, 0.80), 0.62, 0.072),
            ((0.34, -0.50, 0.78), 0.54, 0.064),
            ((-0.08, -0.74, 0.66), 0.48, 0.058),
            ((0.18, -0.36, 0.92), 0.58, 0.066),
        ]),
        # Cluster 1: Front-left lower crevice burst
        (Vector((-0.44, -0.40, 0.60)), [
            ((-0.52, -0.56, 0.64), 0.64, 0.078),
            ((-0.34, -0.68, 0.65), 0.48, 0.060),
            ((-0.68, -0.36, 0.64), 0.50, 0.062),
            ((-0.26, -0.44, 0.86), 0.44, 0.052),
        ]),
        # Cluster 2: Right buttress high crystal crown
        (Vector((0.50, -0.14, 1.44)), [
            ((0.50, -0.34, 0.78), 0.72, 0.082),
            ((0.68, -0.18, 0.71), 0.56, 0.066),
            ((0.32, -0.46, 0.82), 0.50, 0.060),
            ((0.56, 0.22, 0.78), 0.46, 0.056),
        ]),
        # Cluster 3: Rear-left upper fissure (so Back-3/4 & Side views glow too!)
        (Vector((-0.22, 0.36, 1.56)), [
            ((-0.24, 0.62, 0.74), 0.70, 0.080),
            ((0.18, 0.66, 0.72), 0.56, 0.066),
            ((-0.48, 0.52, 0.70), 0.50, 0.060),
            ((0.02, 0.44, 0.89), 0.48, 0.056),
        ]),
        # Cluster 4: High spire crest crystal needles near top!
        (Vector((-0.14, 0.06, 2.22)), [
            ((0.26, -0.30, 0.91), 0.58, 0.066),
            ((-0.32, -0.20, 0.92), 0.48, 0.056),
            ((0.10, 0.34, 0.93), 0.46, 0.054),
        ]),
    ]
    c_idx = 0
    for cl_i, (orig, shards) in enumerate(crystal_clusters):
        for sh_i, (cdir, clen, crad) in enumerate(shards):
            # Embed crystal base deeply inside the rock (-0.14 along dir) so zero floating!
            dv = Vector(cdir).normalized()
            objs.append(add_hex_crystal(
                f"OV_Crystal_{c_idx}",
                orig - dv * 0.14,
                dv,
                length=clen + 0.06,
                radius=crad,
                mat=mat_crys_bright if (sh_i % 2 == 0) else mat_crys_pale,
                sides=6,
                tip_ratio=0.28,
                seed=460 + c_idx,
            ))
            c_idx += 1

    export_and_verify_terrain("prop_mine_ore_vein", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 4. PROP_CRYPT_PILLAR_BRAZIER — Carved Gothic Octagonal Column & Brazier
#    (~1.4 x 1.4 x 3.6)
# ===========================================================================

def build_prop_crypt_pillar_brazier():
    clear_scene()
    objs = []

    # Aged Gothic limestone palette (matte stone roughness 0.80-0.88)
    mat_stone = make_pbr_mat("CP_Limestone", "#6c6d70", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("CP_LimestoneLight", "#828284", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("CP_LimestoneDark", "#515358", metallic=0.02, roughness=0.87, mobile_mat_type=0)
    mat_moss = make_pbr_mat("CP_CryptMoss", "#435630", metallic=0.0, roughness=0.88, mobile_mat_type=0)

    mat_iron = make_pbr_mat("CP_WroughtIron", "#24272e", metallic=0.84, roughness=0.42, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("CP_IronEdge", "#404652", metallic=0.86, roughness=0.34, mobile_mat_type=1)
    mat_coal = make_pbr_mat("CP_Charcoal", "#1f1d1d", metallic=0.0, roughness=0.92, mobile_mat_type=0)

    # Rich fiery orange-amber glowing fire & ember materials (tuned for AgX saturation!)
    mat_ember = make_pbr_mat(
        "CP_EmberGlow",
        "#dc2626",
        metallic=0.0,
        roughness=0.26,
        emission_hex="#ea580c",
        emission_strength=1.85,
        mobile_mat_type=3,
    )
    mat_flame_outer = make_pbr_mat(
        "CP_FlameAmber",
        "#f97316",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#ea580c",
        emission_strength=2.15,
        mobile_mat_type=3,
    )
    mat_flame_hot = make_pbr_mat(
        "CP_FlameGold",
        "#fbbf24",
        metallic=0.0,
        roughness=0.15,
        emission_hex="#f59e0b",
        emission_strength=2.55,
        mobile_mat_type=3,
    )

    # ------------------------------------------------------------------
    # 1. Stepped Gothic Pedestal Base (Z: 0.0..0.78)
    # ------------------------------------------------------------------
    # Broad square grounded plinth slab (1.22 x 1.22 x 0.18)
    objs.append(add_weathered_block("CP_PlinthBottom", Vector((0, 0, 0.09)), (1.22, 1.22, 0.18), mat_stone_d, bevel=0.022, wear=0.008, flat_bottom=True, flat_top=True, seed=501))
    # Stepped chamfered square sub-plinth (1.02 x 1.02 x 0.14)
    objs.append(add_weathered_block("CP_PlinthMid", Vector((0, 0, 0.25)), (1.02, 1.02, 0.14), mat_stone, bevel=0.020, wear=0.006, flat_top=True, seed=502))
    # Octagonal Gothic pedestal dado (Z: 0.32..0.64)
    oct_rot = rot_deg(0, 0, 22.5)
    objs.append(add_faceted_cylinder("CP_Dado", Vector((0, 0, 0.48)), 0.48, 0.45, 0.32, oct_rot, mat_stone, segs=8, bevel=0.016))
    # 4 corner Gothic pyramid broach stops bridging square plinth to octagon dado!
    for ci, (cx, cy) in enumerate([(-0.37, -0.37), (0.37, -0.37), (-0.37, 0.37), (0.37, 0.37)]):
        objs.append(add_faceted_cylinder(
            f"CP_BroachStop_{ci}",
            Vector((cx, cy, 0.38)),
            0.13, 0.02, 0.16,
            rot_deg(0, 0, 45),
            mat_stone_l,
            segs=4,
            bevel=0.006,
        ))
    # Attic stepped base torus moldings (Z: 0.64..0.78)
    objs.append(add_faceted_cylinder("CP_BaseTorus1", Vector((0, 0, 0.675)), 0.46, 0.42, 0.075, oct_rot, mat_stone_l, segs=8, bevel=0.014))
    objs.append(add_faceted_cylinder("CP_BaseTorus2", Vector((0, 0, 0.745)), 0.41, 0.36, 0.068, oct_rot, mat_stone_d, segs=8, bevel=0.012))

    # ------------------------------------------------------------------
    # 2. Carved Octagonal Limestone Column Shaft (Z: 0.78..2.94)
    # ------------------------------------------------------------------
    drum_mats = [mat_stone, mat_stone_l, mat_stone, mat_stone_d, mat_stone, mat_stone_l]
    n_drums = 6
    z0, z1 = 0.78, 2.94
    dh = (z1 - z0) / float(n_drums)
    for di in range(n_drums):
        dz_b = z0 + di * dh
        t0 = di / float(n_drums)
        t1 = (di + 1) / float(n_drums)
        r_b = 0.355 * (1.0 - t0 * 0.08)
        r_t = 0.355 * (1.0 - t1 * 0.08)
        objs.append(add_faceted_cylinder(
            f"CP_ShaftDrum_{di}",
            Vector((0, 0, dz_b + dh * 0.5)),
            r_b, r_t, dh - 0.008,  # crisp subtle horizontal mortar reveal
            oct_rot,
            drum_mats[di],
            segs=8,
            bevel=0.011,
        ))

    # 4 Engaged Gothic Corner Colonnette Ribs running vertically up diagonal faces
    for ri in range(4):
        ra = math.radians(ri * 90.0 + 45.0)
        rx = math.cos(ra) * 0.345
        ry = math.sin(ra) * 0.345
        objs.append(add_faceted_cylinder(
            f"CP_EngagedRib_{ri}",
            Vector((rx, ry, 1.86)),
            0.054, 0.048, 2.12,
            None,
            mat_stone_l,
            segs=8,
            bevel=0.005,
            smooth=True,
        ))

    # Carved stone annulet collar bands at mid-shaft (Z=1.86) and necking (Z=2.92)
    objs.append(add_faceted_cylinder("CP_MidAnnulet", Vector((0, 0, 1.86)), 0.395, 0.395, 0.085, oct_rot, mat_stone_l, segs=8, bevel=0.016))
    objs.append(add_faceted_cylinder("CP_NeckingRing", Vector((0, 0, 2.93)), 0.385, 0.385, 0.075, oct_rot, mat_stone_l, segs=8, bevel=0.016))

    # ------------------------------------------------------------------
    # 3. Carved Gothic Foliate Capital & Heavy Abacus Crown (Z: 2.96..3.58)
    # ------------------------------------------------------------------
    # Flared octagonal bell core
    objs.append(add_faceted_cylinder("CP_CapitalBell", Vector((0, 0, 3.16)), 0.33, 0.49, 0.38, oct_rot, mat_stone, segs=8, bevel=0.014))
    # 8 Carved Gothic Crocket Foliate Leaves curling up and outward around the bell!
    for li in range(8):
        la = math.radians(li * 45.0)
        ca, sa = math.cos(la), math.sin(la)
        bm_leaf = bmesh.new()
        l_pts = [
            Vector((ca * 0.32, sa * 0.32, 2.97)),
            Vector((ca * 0.38, sa * 0.38, 3.12)),
            Vector((ca * 0.48, sa * 0.48, 3.26)),
            Vector((ca * 0.54, sa * 0.54, 3.31)),
            Vector((ca * 0.50, sa * 0.50, 3.24)),
        ]
        loft_tube(bm_leaf, l_pts, [0.056, 0.068, 0.072, 0.052, 0.032], segs=6, aspect_x=1.35, aspect_y=0.78, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"CP_FoliateLeaf_{li}", bm_leaf, mat_stone_l, smooth=True))

    # Heavy Stepped Square/Octagonal Gothic Abacus Crown (Z: 3.34..3.58)
    objs.append(add_faceted_cylinder("CP_AbacusLower", Vector((0, 0, 3.39)), 0.53, 0.59, 0.11, oct_rot, mat_stone_d, segs=8, bevel=0.014))
    objs.append(add_weathered_block("CP_AbacusTop", Vector((0, 0, 3.51)), (1.04, 1.04, 0.14), mat_stone_l, bevel=0.022, wear=0.008, flat_top=True, seed=510))

    # Subtle creeping moss at pedestal base corners
    objs.append(add_moss_cushion("CP_BaseMoss_0", Vector((-0.52, -0.46, 0.18)), (0.18, 0.14, 0.035), mat_moss, rot_mat3=rot_deg(0, 0, 22), seed=520))
    objs.append(add_moss_cushion("CP_BaseMoss_1", Vector((0.46, 0.50, 0.18)), (0.16, 0.13, 0.032), mat_moss, rot_mat3=rot_deg(0, 0, -35), seed=521))

    # ------------------------------------------------------------------
    # 4. Side-Mounted Wrought-Iron Fire Brazier Facing Front (-Y!)
    # ------------------------------------------------------------------
    # Heavy forged-iron collar band clamped around the column shaft at Z=1.64
    objs.append(add_faceted_cylinder("CP_IronCollar", Vector((0, 0, 1.64)), 0.398, 0.398, 0.105, oct_rot, mat_iron, segs=8, bevel=0.006))
    # Rivet studs around iron collar
    for ri in range(8):
        ra = math.radians(ri * 45.0)
        objs.append(add_sphere_part(f"CP_CollarRivet_{ri}", Vector((math.cos(ra) * 0.39, math.sin(ra) * 0.39, 1.64)), 0.022, mat_iron_l, segs=6, rings=5))

    # Sweeping forged-iron wall arm + decorative S-scroll strut extending to Y = -0.58, Z = 1.72
    BRAZ_C = Vector((0.0, -0.58, 1.76))
    bm_arm = bmesh.new()
    # Main horizontal cantilever beam from column collar into brazier bottom
    bm_add_beam_between(bm_arm, Vector((0.0, -0.34, 1.64)), Vector((0.0, -0.58, 1.64)), 0.068, 0.054, bevel=0.006)
    # Lower curved diagonal scroll brace from column Z=1.24 up to brazier underside
    scroll_pts = [
        Vector((0.0, -0.33, 1.24)),
        Vector((0.0, -0.46, 1.32)),
        Vector((0.0, -0.54, 1.48)),
        Vector((0.0, -0.58, 1.64)),
    ]
    loft_tube(bm_arm, scroll_pts, [0.028, 0.026, 0.024, 0.024], segs=6, cap_start=True, cap_end=True)
    # Small decorative inner scroll curl
    curl_pts = [
        Vector((0.0, -0.35, 1.44)),
        Vector((0.0, -0.46, 1.46)),
        Vector((0.0, -0.48, 1.54)),
        Vector((0.0, -0.42, 1.57)),
    ]
    loft_tube(bm_arm, curl_pts, [0.016, 0.015, 0.014, 0.012], segs=6, cap_start=True, cap_end=True)
    # Back wall lug plate at Z=1.24
    bm_add_chamfer_box(bm_arm, Vector((0.0, -0.34, 1.24)), (0.14, 0.045, 0.16), bevel=0.005)
    objs.append(make_bmesh_obj("CP_BrazierBracket", bm_arm, mat_iron, smooth=False))

    # Flared Gothic Ribbed Iron Fire-Basket (Z: 1.64..1.94, r_bot=0.11, r_top=0.22)
    objs.append(add_faceted_cylinder("CP_BrazierBowl", BRAZ_C + Vector((0, 0, -0.02)), 0.115, 0.215, 0.20, None, mat_iron, segs=8, bevel=0.006))
    objs.append(add_torus_ring("CP_BrazierRim", BRAZ_C + Vector((0, 0, 0.085)), 0.222, 0.018, mat_iron_l, major_segs=16, minor_segs=6))
    # 8 external forged Gothic cage ribs + upward rim finials around the fire-bowl
    bm_ribs = bmesh.new()
    for bi in range(8):
        ba = math.radians(bi * 45.0)
        ca, sa = math.cos(ba), math.sin(ba)
        r_pts = [
            BRAZ_C + Vector((ca * 0.11, sa * 0.11, -0.11)),
            BRAZ_C + Vector((ca * 0.21, sa * 0.21, -0.01)),
            BRAZ_C + Vector((ca * 0.235, sa * 0.235, 0.095)),
            BRAZ_C + Vector((ca * 0.255, sa * 0.255, 0.165)),
        ]
        loft_tube(bm_ribs, r_pts, [0.014, 0.015, 0.014, 0.005], segs=5, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("CP_BrazierRibs", bm_ribs, mat_iron_l, smooth=False))

    # Mound of dark charcoal + glowing embers + dynamic flickering orange-amber flames!
    objs.append(add_sculpted_rock("CP_CoalBed", BRAZ_C + Vector((0, 0, 0.08)), (0.185, 0.185, 0.075), mat_coal, seed=530, subdivs=2, chiseled=0.20))
    add_flame_cluster(objs, "CP_Fire", BRAZ_C + Vector((0, 0, 0.125)), radius=0.155, height=0.42, mat_ember=mat_ember, mat_flame_outer=mat_flame_outer, mat_flame_hot=mat_flame_hot, seed=540)

    export_and_verify_terrain("prop_crypt_pillar_brazier", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 5. PROP_CRYPT_WALL_ALCOVE — Catacomb Ossuary Arched Stone Wall (~3.0 x 1.0 x 2.8)
# ===========================================================================

def build_prop_crypt_wall_alcove():
    clear_scene()
    objs = []

    mat_stone = make_pbr_mat("WA_CryptStone", "#5a5d66", metallic=0.02, roughness=0.85, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("WA_CryptDark", "#43464f", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("WA_CryptLight", "#72757e", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_recess = make_pbr_mat("WA_NicheShadow", "#2e3038", metallic=0.0, roughness=0.92, mobile_mat_type=0)

    mat_bone = make_pbr_mat("WA_SkullBone", "#d8ccb2", metallic=0.0, roughness=0.74, mobile_mat_type=0)
    mat_bone_d = make_pbr_mat("WA_OldBone", "#bfb195", metallic=0.0, roughness=0.78, mobile_mat_type=0)
    mat_cavity = make_pbr_mat("WA_BoneCavity", "#1d1a1a", metallic=0.0, roughness=0.92, mobile_mat_type=0)

    mat_urn_stone = make_pbr_mat("WA_UrnCeramic", "#6b5f55", metallic=0.04, roughness=0.72, mobile_mat_type=0)
    mat_bronze = make_pbr_mat("WA_Bronze", "#9a773c", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_iron = make_pbr_mat("WA_Iron", "#272a32", metallic=0.84, roughness=0.42, mobile_mat_type=1)

    mat_burgundy = make_pbr_mat("WA_TapestryBurgundy", "#691926", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_burgundy_d = make_pbr_mat("WA_TapestryDark", "#4a101b", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_gold_trim = make_pbr_mat("WA_GoldTrim", "#b88c34", metallic=0.72, roughness=0.42, mobile_mat_type=1)

    mat_wax = make_pbr_mat("WA_CandleWax", "#e6decb", metallic=0.0, roughness=0.72, mobile_mat_type=0)
    mat_wick = make_pbr_mat("WA_Wick", "#1b1817", metallic=0.0, roughness=0.92, mobile_mat_type=0)
    mat_flame = make_pbr_mat("WA_Flame", "#f97316", metallic=0.0, roughness=0.18, emission_hex="#ea580c", emission_strength=2.15, mobile_mat_type=3)
    mat_flame_core = make_pbr_mat("WA_FlameCore", "#fbbf24", metallic=0.0, roughness=0.15, emission_hex="#f59e0b", emission_strength=2.55, mobile_mat_type=3)

    # ------------------------------------------------------------------
    # 1. Stepped Stone Wall Plinth, Solid Back Slab, 4 Piers & 3 Recessed Pointed Niches
    # ------------------------------------------------------------------
    # Grounded stepped base curb (3.00 x 0.96 x 0.24)
    objs.append(add_weathered_block("WA_BasePlinth", Vector((0.0, 0.0, 0.12)), (3.00, 0.96, 0.24), mat_stone_d, bevel=0.020, wear=0.008, flat_bottom=True, flat_top=True, seed=601))
    # Lower altar-bench sill spanning front below niches (Z: 0.24..0.72)
    objs.append(add_weathered_block("WA_LowerSill", Vector((0.0, 0.06, 0.48)), (2.92, 0.78, 0.48), mat_stone, bevel=0.016, wear=0.006, flat_top=True, seed=602))
    objs.append(add_weathered_block("WA_SillLedge", Vector((0.0, 0.02, 0.73)), (2.98, 0.86, 0.065), mat_stone_l, bevel=0.012, wear=0.004, flat_top=True, seed=603))

    # Solid rear catacomb wall backing all 3 niches cleanly (Y: +0.16..+0.46, Z: 0.24..2.62)
    objs.append(add_weathered_block("WA_BackWall", Vector((0.0, 0.31, 1.43)), (2.92, 0.30, 2.38), mat_stone_d, bevel=0.014, wear=0.006, seed=604))
    # Sculpted rear ashlar masonry relief blocks so the Back-3/4 view looks architectural & rich!
    rng = random.Random(605)
    for row_i in range(4):
        rz = 0.54 + row_i * 0.54
        for col_i in range(4):
            rx = -1.04 + col_i * 0.70 + (0.14 if row_i % 2 == 1 else -0.10)
            if abs(rx) > 1.24:
                continue
            objs.append(add_weathered_block(
                f"WA_RearAshlar_{row_i}_{col_i}",
                Vector((rx, 0.46, rz)),
                (0.56, 0.06, 0.42),
                mat_stone if (row_i + col_i) % 2 == 0 else mat_stone_l,
                bevel=0.012,
                wear=0.006,
                seed=610 + row_i * 5 + col_i,
            ))

    # 4 Deep Vertical Masonry Piers framing the 3 niches (Y: -0.36..+0.18, Z: 0.76..2.62)
    # Niche openings: Left [-1.22..-0.54], Center [-0.36..+0.36], Right [+0.54..+1.22]
    pier_specs = [
        ("OuterL", -1.35, 0.28),
        ("InnerL", -0.45, 0.20),
        ("InnerR", 0.45, 0.20),
        ("OuterR", 1.35, 0.28),
    ]
    for plbl, px, pw in pier_specs:
        objs.append(add_weathered_block(
            f"WA_Pier_{plbl}",
            Vector((px, -0.09, 1.69)),
            (pw, 0.54, 1.86),
            mat_stone,
            bevel=0.015,
            wear=0.006,
            seed=630 + int(abs(px) * 10),
        ))
        # Engaged half-pilaster molding proud on front of pier
        objs.append(add_weathered_block(
            f"WA_Pilaster_{plbl}",
            Vector((px, -0.37, 1.68)),
            (pw * 0.62, 0.075, 1.78),
            mat_stone_l,
            bevel=0.010,
            wear=0.004,
            seed=640 + int(abs(px) * 10),
        ))

    # Helper to build pointed Gothic arch spandrel & recessed hood molding over each niche
    def _build_pointed_niche_head(nlbl, cx, span_w, spring_z, apex_z, top_z):
        half_w = span_w * 0.5
        # Solid spandrel fill above pointed arch curves (left & right half-spandrels!)
        segs = 8
        for side_s in (-1.0, 1.0):
            bm_sp = bmesh.new()
            # Curve from (cx + side_s * half_w, spring_z) up to (cx, apex_z)
            pts_c = []
            for k in range(segs + 1):
                t = k / float(segs)
                # Pointed Gothic lancet curve
                ang = t * (math.pi * 0.5)
                px = cx + side_s * half_w * math.cos(ang)
                pz = spring_z + (apex_z - spring_z) * (math.sin(ang) ** 0.85)
                pts_c.append((px, pz))
            # Extrude spandrel polygon cleanly between Y = -0.36 and Y = +0.18
            poly_2d = [(cx + side_s * half_w, top_z), (cx, top_z)] + list(reversed(pts_c))
            vf = [bm_sp.verts.new(Vector((x, -0.36, z))) for (x, z) in poly_2d]
            vb = [bm_sp.verts.new(Vector((x, 0.18, z))) for (x, z) in poly_2d]
            bm_sp.faces.new(vf)
            bm_sp.faces.new(list(reversed(vb)))
            np = len(poly_2d)
            for k in range(np):
                nk = (k + 1) % np
                bm_sp.faces.new((vf[k], vb[k], vb[nk], vf[nk]))
            objs.append(make_bmesh_obj(f"WA_Spandrel_{nlbl}_{'L' if side_s < 0 else 'R'}", bm_sp, mat_stone, smooth=False))

            # Proud Gothic chamfered arch voussoir molding rim along the pointed arch face!
            bm_m = bmesh.new()
            m_pts = [Vector((px, -0.385, pz)) for (px, pz) in pts_c]
            m_rads = [0.036] * len(m_pts)
            loft_tube(bm_m, m_pts, m_rads, segs=6, aspect_x=1.0, aspect_y=1.15, cap_start=True, cap_end=True)
            objs.append(make_bmesh_obj(f"WA_ArchMold_{nlbl}_{'L' if side_s < 0 else 'R'}", bm_m, mat_stone_l, smooth=False))

        # Dark shadowed recessed backplate slightly proud of back wall inside niche for depth contrast
        objs.append(add_weathered_block(
            f"WA_NicheBack_{nlbl}",
            Vector((cx, 0.145, (0.76 + apex_z) * 0.5)),
            (span_w - 0.02, 0.03, apex_z - 0.76),
            mat_recess,
            bevel=0.004,
            wear=0.0,
            seed=650,
        ))

    _build_pointed_niche_head("Left", -0.88, 0.68, 1.88, 2.38, 2.62)
    _build_pointed_niche_head("Center", 0.00, 0.72, 1.96, 2.48, 2.62)
    _build_pointed_niche_head("Right", 0.88, 0.68, 1.88, 2.38, 2.62)

    # Heavy Molded Stone Cornice Cap crowning wall (Z: 2.60..2.80)
    objs.append(add_weathered_block("WA_CorniceLower", Vector((0.0, 0.02, 2.64)), (3.02, 0.90, 0.085), mat_stone_d, bevel=0.014, wear=0.005, seed=660))
    objs.append(add_weathered_block("WA_CorniceTop", Vector((0.0, 0.00, 2.74)), (3.08, 0.98, 0.125), mat_stone_l, bevel=0.018, wear=0.007, flat_top=True, seed=661))
    # Carved stone corbel dentils under front cornice
    for ci in range(7):
        cx = -1.32 + ci * 0.44
        objs.append(add_weathered_block(f"WA_Corbel_{ci}", Vector((cx, -0.43, 2.57)), (0.12, 0.11, 0.12), mat_stone_l, bevel=0.010, wear=0.003, seed=670 + ci))

    # ------------------------------------------------------------------
    # 2. Ossuary Shelves, Neatly Stacked Skulls, Bones & Reliquary Urns
    # ------------------------------------------------------------------
    # Left Niche (X = -0.88): Two ossuary shelves packed with stacked skulls & bones!
    objs.append(add_weathered_block("WA_ShelfL", Vector((-0.88, -0.05, 1.34)), (0.66, 0.38, 0.055), mat_stone_l, bevel=0.008, wear=0.002, flat_top=True, seed=680))
    # Lower tier (Z = 0.765): 3 skulls resting on crossed femurs
    add_femur_bone(objs, "WA_FemurL0", Vector((-1.14, -0.14, 0.79)), Vector((-0.62, -0.06, 0.79)), 0.018, mat_bone_d)
    add_femur_bone(objs, "WA_FemurL1", Vector((-1.12, -0.02, 0.80)), Vector((-0.64, -0.16, 0.80)), 0.018, mat_bone)
    for si, (sx, sy, sz, yaw) in enumerate([
        (-1.07, -0.10, 0.85, 8.0),
        (-0.88, -0.12, 0.86, -4.0),
        (-0.69, -0.10, 0.85, -12.0),
        (-0.97, -0.04, 1.03, 5.0),
        (-0.78, -0.05, 1.03, -8.0),
    ]):
        add_stylized_skull(objs, f"WA_SkullL_Low_{si}", Vector((sx, sy, sz)), 1.05, mat_bone if si % 2 == 0 else mat_bone_d, mat_cavity, rot_mat3=rot_deg(4, 0, yaw))
    # Upper shelf (Z = 1.37): 3 skulls + femur
    add_femur_bone(objs, "WA_FemurL2", Vector((-1.12, -0.12, 1.39)), Vector((-0.64, -0.08, 1.39)), 0.017, mat_bone)
    for si, (sx, sy, sz, yaw) in enumerate([
        (-1.05, -0.09, 1.46, 10.0),
        (-0.88, -0.11, 1.46, 0.0),
        (-0.71, -0.09, 1.46, -10.0),
        (-0.88, -0.05, 1.64, 4.0),
    ]):
        add_stylized_skull(objs, f"WA_SkullL_Hi_{si}", Vector((sx, sy, sz)), 1.02, mat_bone, mat_cavity, rot_mat3=rot_deg(3, 0, yaw))

    # Center Niche (X = 0.0): Stepped stone pedestal + large bronze-banded Reliquary Urn + flanking skulls!
    objs.append(add_weathered_block("WA_CenterPedestal", Vector((0.0, -0.02, 0.86)), (0.44, 0.34, 0.20), mat_stone_l, bevel=0.010, wear=0.003, flat_top=True, seed=682))
    add_reliquary_urn(objs, "WA_MainUrn", Vector((0.0, -0.02, 0.96)), scale=1.58, mat_body=mat_urn_stone, mat_trim=mat_bronze)
    add_stylized_skull(objs, "WA_CenterSkullL", Vector((-0.24, -0.10, 0.83)), 1.05, mat_bone, mat_cavity, rot_mat3=rot_deg(2, 0, 18))
    add_stylized_skull(objs, "WA_CenterSkullR", Vector((0.24, -0.10, 0.83)), 1.05, mat_bone_d, mat_cavity, rot_mat3=rot_deg(2, 0, -18))

    # Right Niche (X = +0.88): Stone shelf with twin smaller reliquary urns on top & stacked skulls below!
    objs.append(add_weathered_block("WA_ShelfR", Vector((0.88, -0.05, 1.34)), (0.66, 0.38, 0.055), mat_stone_l, bevel=0.008, wear=0.002, flat_top=True, seed=684))
    add_reliquary_urn(objs, "WA_SmallUrnL", Vector((0.73, -0.05, 1.37)), scale=1.08, mat_body=mat_urn_stone, mat_trim=mat_bronze)
    add_reliquary_urn(objs, "WA_SmallUrnR", Vector((1.03, -0.04, 1.37)), scale=0.96, mat_body=mat_urn_stone, mat_trim=mat_bronze)
    add_femur_bone(objs, "WA_FemurR0", Vector((0.64, -0.12, 0.79)), Vector((1.12, -0.07, 0.79)), 0.018, mat_bone)
    for si, (sx, sy, sz, yaw) in enumerate([
        (0.70, -0.10, 0.85, 8.0),
        (0.88, -0.12, 0.86, -2.0),
        (1.06, -0.10, 0.85, -14.0),
        (0.88, -0.05, 1.03, 5.0),
    ]):
        add_stylized_skull(objs, f"WA_SkullR_{si}", Vector((sx, sy, sz)), 1.04, mat_bone if si % 2 == 0 else mat_bone_d, mat_cavity, rot_mat3=rot_deg(4, 0, yaw))

    # ------------------------------------------------------------------
    # 3. Tattered Burgundy Funeral Tapestry (Framing Center Niche cleanly over InnerL Pier!)
    # ------------------------------------------------------------------
    # Forged iron rod & bracket rings mounted cleanly over the InnerL pier at X = -0.45 so Center Urn is 100% visible!
    objs.append(add_faceted_cylinder("WA_TapestryRod", Vector((-0.45, -0.44, 2.48)), 0.015, 0.015, 0.42, rot_deg(0, 90, 0), mat_iron, segs=8, bevel=0.002))
    for rx in (-0.64, -0.26):
        objs.append(add_sphere_part(f"WA_RodFinial_{rx:.2f}", Vector((rx, -0.44, 2.48)), 0.028, mat_bronze, segs=8, rings=6))
    for ri in range(3):
        objs.append(add_torus_ring(f"WA_RodRing_{ri}", Vector((-0.55 + ri * 0.10, -0.44, 2.48)), 0.022, 0.0055, mat_iron, rot_mat3=rot_deg(0, 90, 0), major_segs=10, minor_segs=5))

    # Sculpted pleated & tattered burgundy tapestry banner hanging cleanly along the InnerL pier (width 0.28)
    bm_tap = bmesh.new()
    u_segs = 10
    v_segs = 12
    tap_w = 0.28
    t_grid = []
    # Jagged tattered bottom edge Z offsets per column
    hem_z = [1.04, 0.90, 1.15, 0.95, 0.84, 1.08, 0.88, 1.18, 0.98, 1.12, 1.04]
    for vi in range(v_segs + 1):
        tv = vi / float(v_segs)  # 0 at top rod, 1 at tattered bottom hem
        row = []
        for ui in range(u_segs + 1):
            tu = ui / float(u_segs)
            px = -0.45 + (tu - 0.5) * tap_w
            pz = 2.46 * (1.0 - tv) + hem_z[ui] * tv
            # Gentle vertical cloth pleats & organic sway outward slightly at bottom
            pleat = math.sin(tu * math.pi * 5.0) * 0.018 * (0.25 + 0.75 * tv)
            sway = -0.022 * math.sin(tv * math.pi * 0.85)
            py = -0.445 + pleat + sway
            row.append(bm_tap.verts.new(Vector((px, py, pz))))
        t_grid.append(row)
    for vi in range(v_segs):
        for ui in range(u_segs):
            bm_tap.faces.new((t_grid[vi][ui], t_grid[vi][ui + 1], t_grid[vi + 1][ui + 1], t_grid[vi + 1][ui]))
    tap_obj = make_bmesh_obj("WA_FuneralTapestry", bm_tap, mat_burgundy, smooth=True)
    solidify_and_apply(tap_obj, thickness=0.022, offset=0.0, subsurf=0, smooth=True)
    objs.append(tap_obj)

    # Gold-embroidered heraldic funeral cross applique proud on the burgundy tapestry face
    objs.append(add_weathered_block("WA_TapCrossV", Vector((-0.45, -0.482, 1.76)), (0.036, 0.016, 0.36), mat_gold_trim, bevel=0.004, wear=0.0, seed=690))
    objs.append(add_weathered_block("WA_TapCrossH", Vector((-0.45, -0.482, 1.83)), (0.18, 0.016, 0.036), mat_gold_trim, bevel=0.004, wear=0.0, seed=691))

    # Secondary smaller tattered burgundy streamer draped cleanly on InnerR pier (+0.45)
    bm_tap2 = bmesh.new()
    hem2 = [1.56, 1.44, 1.66, 1.40, 1.60, 1.50]
    g2 = []
    for vi in range(7):
        tv = vi / 6.0
        row = []
        for ui in range(6):
            tu = ui / 5.0
            px = 0.45 + (tu - 0.5) * 0.22
            pz = 2.46 * (1.0 - tv) + hem2[ui] * tv
            py = -0.445 + math.sin(tu * math.pi * 3.0) * 0.015 * tv - 0.014 * tv
            row.append(bm_tap2.verts.new(Vector((px, py, pz))))
        g2.append(row)
    for vi in range(6):
        for ui in range(5):
            bm_tap2.faces.new((g2[vi][ui], g2[vi][ui + 1], g2[vi + 1][ui + 1], g2[vi + 1][ui]))
    tap2_obj = make_bmesh_obj("WA_TapestryRight", bm_tap2, mat_burgundy_d, smooth=True)
    solidify_and_apply(tap2_obj, thickness=0.020, offset=0.0, subsurf=0, smooth=True)
    objs.append(tap2_obj)
    objs.append(add_faceted_cylinder("WA_TapestryRodR", Vector((0.45, -0.44, 2.47)), 0.014, 0.014, 0.32, rot_deg(0, 90, 0), mat_iron, segs=8, bevel=0.002))

    # ------------------------------------------------------------------
    # 4. Six Melting White Vigil Candles with Warm Glowing Flames
    # ------------------------------------------------------------------
    candle_specs = [
        # On front sill ledge (Z = 0.762)
        ("L1", Vector((-1.16, -0.32, 0.762)), 0.028, 0.16),
        ("L2", Vector((-1.06, -0.35, 0.762)), 0.024, 0.10),
        ("C1", Vector((-0.26, -0.33, 0.762)), 0.029, 0.18),
        ("C2", Vector((0.28, -0.33, 0.762)), 0.027, 0.14),
        ("R1", Vector((1.12, -0.32, 0.762)), 0.028, 0.15),
        # On lower floor plinth step (Z = 0.24)
        ("Step0", Vector((0.52, -0.40, 0.24)), 0.032, 0.19),
    ]
    for clbl, cpos, crad, ch in candle_specs:
        add_vigil_candle(objs, f"WA_Candle_{clbl}", cpos, crad, ch, mat_wax, mat_wick, mat_flame, mat_flame_core)

    export_and_verify_terrain("prop_crypt_wall_alcove", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 6. PROP_CRYPT_IRON_GATE — Gothic Stone Archway & Raised Portcullis
#    (~3.2 x 1.0 x 3.1, Walk-Through Center Wide Open!)
# ===========================================================================

def build_prop_crypt_iron_gate():
    clear_scene()
    objs = []

    mat_stone = make_pbr_mat("IG_Stone", "#5b5f68", metallic=0.02, roughness=0.85, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("IG_StoneDark", "#43464f", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("IG_StoneLight", "#747882", metallic=0.01, roughness=0.82, mobile_mat_type=0)
    mat_moss = make_pbr_mat("IG_Moss", "#435830", metallic=0.0, roughness=0.88, mobile_mat_type=0)

    mat_iron = make_pbr_mat("IG_Iron", "#2e333c", metallic=0.84, roughness=0.38, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("IG_IronEdge", "#525a68", metallic=0.86, roughness=0.30, mobile_mat_type=1)
    mat_wood = make_pbr_mat("IG_TorchWood", "#4f341f", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_wrap = make_pbr_mat("IG_TorchWrap", "#2e2521", metallic=0.0, roughness=0.90, mobile_mat_type=0)

    mat_ember = make_pbr_mat("IG_Ember", "#dc2626", metallic=0.0, roughness=0.25, emission_hex="#ea580c", emission_strength=1.85, mobile_mat_type=3)
    mat_flame = make_pbr_mat("IG_Flame", "#f97316", metallic=0.0, roughness=0.18, emission_hex="#ea580c", emission_strength=2.15, mobile_mat_type=3)
    mat_flame_hot = make_pbr_mat("IG_FlameHot", "#fbbf24", metallic=0.0, roughness=0.15, emission_hex="#f59e0b", emission_strength=2.55, mobile_mat_type=3)

    # ------------------------------------------------------------------
    # 1. Worn Walk-Through Stone Threshold & Massive Flanking Jamb Piers
    # ------------------------------------------------------------------
    # Low worn flagstone threshold strip connecting both piers cleanly at Z=0..0.055 (completely walkable!)
    objs.append(add_weathered_block("IG_Threshold", Vector((0.0, 0.0, 0.026)), (3.12, 0.90, 0.052), mat_stone_d, bevel=0.012, wear=0.004, flat_bottom=True, flat_top=True, seed=700))

    # Clear walk-through arch span: X in [-0.88, +0.88] (1.76u wide!)
    # Piers occupy X in [-1.54..-0.88] and [+0.88..+1.54]
    for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        px = sx_s * 1.21
        # Stepped heavy pier plinth base (Z: 0..0.34)
        objs.append(add_weathered_block(f"IG_PierBase_{s_lbl}", Vector((px, 0.0, 0.17)), (0.76, 1.02, 0.34), mat_stone_d, bevel=0.020, wear=0.008, flat_bottom=True, flat_top=True, seed=701 if sx_s < 0 else 711))
        # Main masonry jamb pier shaft (Z: 0.34..2.86)
        objs.append(add_weathered_block(f"IG_PierBody_{s_lbl}", Vector((px, 0.0, 1.60)), (0.66, 0.88, 2.52), mat_stone, bevel=0.018, wear=0.008, seed=702 if sx_s < 0 else 712))
        # Stepped outer Gothic buttress wing on far left/right (reaches X = +-1.62)
        objs.append(add_weathered_block(f"IG_ButtressLow_{s_lbl}", Vector((sx_s * 1.50, 0.0, 0.86)), (0.28, 0.66, 1.72), mat_stone_d, bevel=0.016, wear=0.006, flat_bottom=True, seed=703 if sx_s < 0 else 713))
        objs.append(add_weathered_block(f"IG_ButtressCap_{s_lbl}", Vector((sx_s * 1.48, 0.0, 1.78)), (0.30, 0.70, 0.14), mat_stone_l, rot_mat3=rot_deg(0, sx_s * 18, 0), bevel=0.012, wear=0.004, seed=704 if sx_s < 0 else 714))

        # Proud dressed corner quoins alternating up front & back of pier
        for qi in range(5):
            qz = 0.56 + qi * 0.44
            qw = 0.30 if qi % 2 == 0 else 0.22
            for y_s in (-1.0, 1.0):
                objs.append(add_weathered_block(
                    f"IG_Quoin_{s_lbl}_{qi}_{'F' if y_s < 0 else 'B'}",
                    Vector((sx_s * (1.53 - qw * 0.5), y_s * 0.445, qz)),
                    (qw, 0.055, 0.34),
                    mat_stone_l if qi % 2 == 0 else mat_stone_d,
                    bevel=0.010,
                    wear=0.004,
                    seed=720 + qi * 3 + (0 if sx_s < 0 else 20),
                ))

        # Molded Gothic impost capital at arch springing line (Z = 1.88)
        objs.append(add_weathered_block(f"IG_Impost_{s_lbl}", Vector((px - sx_s * 0.02, 0.0, 1.88)), (0.76, 0.98, 0.14), mat_stone_l, bevel=0.016, wear=0.005, seed=705 if sx_s < 0 else 715))

    # ------------------------------------------------------------------
    # 2. Pointed Gothic Stone Archway, Hood Molding, Carved Keystone & Parapet
    # ------------------------------------------------------------------
    ARCH_HALF = 0.88
    SPRING_Z = 1.88
    APEX_Z = 2.66
    TOP_Z = 2.94
    segs = 10

    for side_s in (-1.0, 1.0):
        pts_c = []
        for k in range(segs + 1):
            t = k / float(segs)
            ang = t * (math.pi * 0.5)
            px = side_s * ARCH_HALF * math.cos(ang)
            pz = SPRING_Z + (APEX_Z - SPRING_Z) * (math.sin(ang) ** 0.86)
            pts_c.append((px, pz))

        # Solid Gothic spandrel wall above arch curve (Y: -0.44..+0.44)
        bm_sp = bmesh.new()
        poly_2d = [(side_s * ARCH_HALF, TOP_Z), (0.0, TOP_Z)] + list(reversed(pts_c))
        vf = [bm_sp.verts.new(Vector((x, -0.44, z))) for (x, z) in poly_2d]
        vb = [bm_sp.verts.new(Vector((x, 0.44, z))) for (x, z) in poly_2d]
        bm_sp.faces.new(vf)
        bm_sp.faces.new(list(reversed(vb)))
        np = len(poly_2d)
        for k in range(np):
            nk = (k + 1) % np
            bm_sp.faces.new((vf[k], vb[k], vb[nk], vf[nk]))
        objs.append(make_bmesh_obj(f"IG_ArchSpandrel_{'L' if side_s < 0 else 'R'}", bm_sp, mat_stone, smooth=False))

        # Proud chamfered Gothic arch voussoir rib & hood molding on BOTH front (-Y) and back (+Y)
        for y_lbl, yv in [("F", -0.465), ("B", 0.465)]:
            bm_m = bmesh.new()
            m_pts = [Vector((px, yv, pz)) for (px, pz) in pts_c]
            loft_tube(bm_m, m_pts, [0.056] * len(m_pts), segs=6, aspect_x=1.05, aspect_y=1.15, cap_start=True, cap_end=True)
            objs.append(make_bmesh_obj(f"IG_ArchMold_{'L' if side_s < 0 else 'R'}_{y_lbl}", bm_m, mat_stone_l, smooth=False))

    # Prominent Carved Keystone at Arch Apex (proud on Front & Back, with Gothic Cross Shield!)
    bm_key = bmesh.new()
    # Tapered wedge keystone profile
    k_prof = [(-0.11, 2.58), (0.11, 2.58), (0.17, 2.96), (-0.17, 2.96)]
    kf = [bm_key.verts.new(Vector((x, -0.52, z))) for (x, z) in k_prof]
    kb = [bm_key.verts.new(Vector((x, 0.52, z))) for (x, z) in k_prof]
    bm_key.faces.new(kf)
    bm_key.faces.new(list(reversed(kb)))
    for k in range(4):
        nk = (k + 1) % 4
        bm_key.faces.new((kf[k], kb[k], kb[nk], kf[nk]))
    bmesh.ops.bevel(bm_key, geom=list(bm_key.edges), offset=0.014, segments=1, affect="EDGES", clamp_overlap=True)
    objs.append(make_bmesh_obj("IG_Keystone", bm_key, mat_stone_l, smooth=False))
    # Carved relief Gothic cross on front & back of keystone
    for y_s in (-1.0, 1.0):
        objs.append(add_weathered_block(f"IG_KeyCrossV_{'F' if y_s < 0 else 'B'}", Vector((0.0, y_s * 0.535, 2.77)), (0.044, 0.032, 0.22), mat_stone_d, bevel=0.005, wear=0.0, seed=730))
        objs.append(add_weathered_block(f"IG_KeyCrossH_{'F' if y_s < 0 else 'B'}", Vector((0.0, y_s * 0.535, 2.80)), (0.15, 0.032, 0.044), mat_stone_d, bevel=0.005, wear=0.0, seed=731))

    # Molded cornice stringcourse & weathered crenelated parapet coping blocks (Z: 2.88..3.12)
    objs.append(add_weathered_block("IG_TopStringcourse", Vector((0.0, 0.0, 2.91)), (3.20, 0.98, 0.11), mat_stone_l, bevel=0.014, wear=0.005, seed=735))
    for mi, mx in enumerate([-1.28, -0.64, 0.0, 0.64, 1.28]):
        mh = 0.17 if mi % 2 == 0 else 0.13
        objs.append(add_weathered_block(
            f"IG_ParapetMerlon_{mi}",
            Vector((mx, 0.0, 2.965 + mh * 0.5)),
            (0.46, 0.88, mh),
            mat_stone if mi % 2 == 0 else mat_stone_d,
            bevel=0.014,
            wear=0.007,
            flat_top=True,
            seed=740 + mi,
        ))

    # ------------------------------------------------------------------
    # 3. Raised Wrought-Iron Portcullis Grate (Suspended High, Walk-Through Clear!)
    # ------------------------------------------------------------------
    # Bottom spikes at Z = 1.88..2.06 (generous walk-through headroom & bold silhouette!), top hidden inside arch at Z = 2.76!
    bm_port = bmesh.new()
    bar_xs = [-0.72, -0.48, -0.24, 0.0, 0.24, 0.48, 0.72]
    for bx in bar_xs:
        # Compute local arch ceiling height so bars tuck cleanly into stone soffit
        t_x = min(0.98, abs(bx) / ARCH_HALF)
        bar_top_z = SPRING_Z + (APEX_Z - SPRING_Z) * ((1.0 - t_x * t_x) ** 0.45) + 0.06
        bar_bot_z = 2.04
        # Vertical square iron bar
        bm_add_chamfer_box(bm_port, Vector((bx, 0.0, (bar_bot_z + bar_top_z) * 0.5)), (0.048, 0.048, bar_top_z - bar_bot_z), bevel=0.005)
        # Fierce downward forged iron diamond spike tip (Z: 2.04 -> 1.86)
        bm_add_cyl_between(bm_port, Vector((bx, 0.0, bar_bot_z + 0.01)), Vector((bx, 0.0, 1.86)), 0.036, 0.003, segs=4)

    # 3 heavy horizontal portcullis crossbars with forged intersection rivets
    for hz, hw in [(2.08, 1.72), (2.34, 1.56), (2.56, 1.06)]:
        bm_add_chamfer_box(bm_port, Vector((0.0, 0.0, hz)), (hw, 0.066, 0.056), bevel=0.006)
        for bx in bar_xs:
            if abs(bx) <= hw * 0.5 - 0.04:
                bm_add_chamfer_box(bm_port, Vector((bx, 0.0, hz)), (0.076, 0.086, 0.076), bevel=0.006)
    objs.append(make_bmesh_obj("IG_PortcullisGrate", bm_port, mat_iron_l, smooth=False))

    # Heavy forged iron hoist chains hanging from upper arch pulley rings down to inner jamb cleats!
    for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        top_pt = Vector((sx_s * 0.78, -0.22, 2.38))
        cleat_pt = Vector((sx_s * 0.87, -0.24, 1.24))
        objs.append(add_torus_ring(f"IG_TopRing_{s_lbl}", top_pt, 0.042, 0.011, mat_iron_l, rot_mat3=rot_deg(90, 0, 0), major_segs=10, minor_segs=6))
        objs.append(add_weathered_block(f"IG_CleatPlate_{s_lbl}", Vector((sx_s * 0.875, -0.24, 1.24)), (0.045, 0.14, 0.18), mat_iron, bevel=0.005, wear=0.0, seed=750))
        objs.append(add_torus_ring(f"IG_CleatRing_{s_lbl}", cleat_pt - Vector((sx_s * 0.025, 0, 0)), 0.048, 0.012, mat_iron_l, rot_mat3=rot_deg(0, 90, 0), major_segs=12, minor_segs=6))
        add_chain_between(objs, f"IG_HoistChain_{s_lbl}", top_pt, cleat_pt - Vector((sx_s * 0.03, 0, 0)), mat_iron_l, sag=0.04, link_len=0.072, link_w=0.028, wire_r=0.009)
        # Hanging chain tail below cleat
        add_chain_between(objs, f"IG_ChainTail_{s_lbl}", cleat_pt - Vector((sx_s * 0.03, 0, 0.03)), Vector((sx_s * 0.83, -0.24, 0.78)), mat_iron, sag=0.0, link_len=0.068, link_w=0.026, wire_r=0.0085)

    # ------------------------------------------------------------------
    # 4. Twin Warm Torch Sconces Mounted on Front Pier Faces (-Y)
    # ------------------------------------------------------------------
    for s_lbl, sx_s in [("L", -1.0), ("R", 1.0)]:
        sx = sx_s * 1.18
        sy = -0.45
        sz = 1.62
        # Forged iron sconce backplate & twin clamp rings
        objs.append(add_weathered_block(f"IG_SconcePlate_{s_lbl}", Vector((sx, sy - 0.015, sz)), (0.14, 0.035, 0.34), mat_iron, bevel=0.006, wear=0.0, seed=760))
        bm_sc = bmesh.new()
        bm_add_beam_between(bm_sc, Vector((sx, sy - 0.02, sz - 0.08)), Vector((sx, sy - 0.16, sz - 0.02)), 0.028, 0.024, bevel=0.003)
        bm_add_beam_between(bm_sc, Vector((sx, sy - 0.02, sz + 0.06)), Vector((sx, sy - 0.19, sz + 0.08)), 0.028, 0.024, bevel=0.003)
        objs.append(make_bmesh_obj(f"IG_SconceBracket_{s_lbl}", bm_sc, mat_iron_l, smooth=False))
        objs.append(add_torus_ring(f"IG_SconceRing_{s_lbl}", Vector((sx, sy - 0.19, sz + 0.08)), 0.056, 0.012, mat_iron_l, rot_mat3=rot_deg(-18, 0, 0), major_segs=10, minor_segs=5))

        # Angled oak torch shaft + pitch-soaked cloth head + glowing flame cluster!
        t_bot = Vector((sx, sy - 0.13, sz - 0.18))
        t_top = Vector((sx, sy - 0.25, sz + 0.22))
        bm_t = bmesh.new()
        bm_add_cyl_between(bm_t, t_bot, t_top, 0.022, 0.036, segs=8)
        objs.append(make_bmesh_obj(f"IG_TorchShaft_{s_lbl}", bm_t, mat_wood, smooth=True))
        objs.append(add_faceted_cylinder(f"IG_TorchHead_{s_lbl}", t_top, 0.044, 0.056, 0.12, rot_deg(-16, 0, 0), mat_wrap, segs=8, bevel=0.008))
        add_flame_cluster(objs, f"IG_TorchFire_{s_lbl}", t_top + Vector((0.0, -0.02, 0.06)), radius=0.082, height=0.28, mat_ember=mat_ember, mat_flame_outer=mat_flame, mat_flame_hot=mat_flame_hot, seed=770 if sx_s < 0 else 780)

    # Subtle creeping crypt moss at outer pier bases
    objs.append(add_moss_cushion("IG_MossL", Vector((-1.42, -0.44, 0.08)), (0.18, 0.14, 0.036), mat_moss, seed=790))
    objs.append(add_moss_cushion("IG_MossR", Vector((1.44, 0.42, 0.08)), (0.16, 0.14, 0.034), mat_moss, seed=791))

    export_and_verify_terrain("prop_crypt_iron_gate", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 7. PROP_CRYPT_CHANDELIER_BRAZIER — Ornate Gothic Tripod Fire-Bowl & Candelabra
#    (~1.3 x 1.3 x 2.0)
# ===========================================================================

def build_prop_crypt_chandelier_brazier():
    clear_scene()
    objs = []

    mat_stone = make_pbr_mat("CB_Flagstone", "#52555e", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("CB_FlagDark", "#3c3f47", metallic=0.02, roughness=0.89, mobile_mat_type=0)

    mat_iron = make_pbr_mat("CB_WroughtIron", "#23262d", metallic=0.84, roughness=0.40, mobile_mat_type=1)
    mat_iron_l = make_pbr_mat("CB_IronHighlight", "#434955", metallic=0.86, roughness=0.32, mobile_mat_type=1)
    mat_brass = make_pbr_mat("CB_AntiqueBrass", "#b98a34", metallic=0.84, roughness=0.32, mobile_mat_type=1)
    mat_coal = make_pbr_mat("CB_Charcoal", "#1e1c1c", metallic=0.0, roughness=0.92, mobile_mat_type=0)

    mat_wax = make_pbr_mat("CB_Wax", "#e6dec9", metallic=0.0, roughness=0.72, mobile_mat_type=0)
    mat_wick = make_pbr_mat("CB_Wick", "#1b1817", metallic=0.0, roughness=0.92, mobile_mat_type=0)

    mat_ember = make_pbr_mat("CB_EmberGlow", "#dc2626", metallic=0.0, roughness=0.24, emission_hex="#ea580c", emission_strength=1.90, mobile_mat_type=3)
    mat_flame = make_pbr_mat("CB_FlameAmber", "#f97316", metallic=0.0, roughness=0.18, emission_hex="#ea580c", emission_strength=2.15, mobile_mat_type=3)
    mat_flame_hot = make_pbr_mat("CB_FlameGold", "#fbbf24", metallic=0.0, roughness=0.15, emission_hex="#f59e0b", emission_strength=2.55, mobile_mat_type=3)

    # ------------------------------------------------------------------
    # 1. Low Grounded Octagonal Scorched Crypt Flagstone Base (Z: 0..0.07)
    # ------------------------------------------------------------------
    BASE_Z = 0.068
    objs.append(add_faceted_cylinder("CB_BasePlinth", Vector((0, 0, BASE_Z * 0.5)), 0.62, 0.59, BASE_Z, rot_deg(0, 0, 22.5), mat_stone_d, segs=8, bevel=0.014))
    objs.append(add_faceted_cylinder("CB_BaseTop", Vector((0, 0, BASE_Z + 0.012)), 0.52, 0.50, 0.024, rot_deg(0, 0, 22.5), mat_stone, segs=8, bevel=0.008))
    TOP_Z = BASE_Z + 0.024  # 0.092

    # ------------------------------------------------------------------
    # 2. Ornate Gothic Wrought-Iron Tripod Base & Fluted Pedestal (Z: 0.09..1.02)
    # ------------------------------------------------------------------
    # 3 Sweeping S-Curved Forged Cabriole Legs with Claw Feet & Scroll Volutes
    for li in range(3):
        la = math.radians(li * 120.0 - 90.0)  # one leg faces directly -Y, two rear legs balance it!
        ca, sa = math.cos(la), math.sin(la)
        bm_leg = bmesh.new()
        l_pts = [
            Vector((ca * 0.45, sa * 0.45, TOP_Z + 0.01)),
            Vector((ca * 0.42, sa * 0.42, TOP_Z + 0.14)),
            Vector((ca * 0.28, sa * 0.28, TOP_Z + 0.34)),
            Vector((ca * 0.14, sa * 0.14, TOP_Z + 0.62)),
            Vector((ca * 0.06, sa * 0.06, TOP_Z + 0.86)),
        ]
        loft_tube(bm_leg, l_pts, [0.036, 0.034, 0.032, 0.028, 0.028], segs=7, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"CB_TripodLeg_{li}", bm_leg, mat_iron, smooth=False))
        # Forged claw foot pad & outer knee scroll
        objs.append(add_sphere_part(f"CB_ClawFoot_{li}", Vector((ca * 0.46, sa * 0.46, TOP_Z + 0.028)), 0.048, mat_iron_l, segs=8, rings=6, scale_vec=(1.15, 1.15, 0.65)))
        bm_sc = bmesh.new()
        s_pts = [
            Vector((ca * 0.28, sa * 0.28, TOP_Z + 0.34)),
            Vector((ca * 0.36, sa * 0.36, TOP_Z + 0.45)),
            Vector((ca * 0.28, sa * 0.28, TOP_Z + 0.56)),
            Vector((ca * 0.14, sa * 0.14, TOP_Z + 0.62)),
        ]
        loft_tube(bm_sc, s_pts, [0.018, 0.016, 0.015, 0.014], segs=6, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"CB_LegScroll_{li}", bm_sc, mat_iron_l, smooth=False))

    # Forged hexagonal stretcher ring uniting tripod legs at Z = 0.46
    objs.append(add_torus_ring("CB_StretcherRing", Vector((0, 0, TOP_Z + 0.36)), 0.27, 0.020, mat_iron_l, major_segs=12, minor_segs=6))
    # Central Gothic pedestal stem & brass decorative knops (Z: 0.30..1.00)
    objs.append(add_faceted_cylinder("CB_CenterStem", Vector((0, 0, TOP_Z + 0.58)), 0.058, 0.048, 0.72, None, mat_iron, segs=8, bevel=0.005))
    objs.append(add_sphere_part("CB_BottomFinial", Vector((0, 0, TOP_Z + 0.22)), 0.068, mat_brass, segs=10, rings=7, scale_vec=(1.0, 1.0, 1.25)))
    objs.append(add_sphere_part("CB_MidKnop", Vector((0, 0, TOP_Z + 0.58)), 0.088, mat_brass, segs=10, rings=7, scale_vec=(1.0, 1.0, 0.72)))
    objs.append(add_sphere_part("CB_TopCollar", Vector((0, 0, TOP_Z + 0.88)), 0.105, mat_iron_l, segs=10, rings=7, scale_vec=(1.0, 1.0, 0.65)))

    # ------------------------------------------------------------------
    # 3. Deep Hammered-Iron Gothic Fire-Bowl & Glowing Embers/Flames (Z: 0.98..1.66)
    # ------------------------------------------------------------------
    BOWL_Z = 1.12
    # Hammered flared cauldron bowl
    objs.append(add_faceted_cylinder("CB_BowlLower", Vector((0, 0, BOWL_Z - 0.06)), 0.13, 0.30, 0.16, None, mat_iron, segs=12, bevel=0.008))
    objs.append(add_faceted_cylinder("CB_BowlUpper", Vector((0, 0, BOWL_Z + 0.08)), 0.30, 0.36, 0.14, None, mat_iron, segs=12, bevel=0.008))
    objs.append(add_torus_ring("CB_BowlRim", Vector((0, 0, BOWL_Z + 0.15)), 0.365, 0.024, mat_iron_l, major_segs=18, minor_segs=6))
    objs.append(add_torus_ring("CB_BowlBrassBand", Vector((0, 0, BOWL_Z + 0.02)), 0.305, 0.015, mat_brass, major_segs=18, minor_segs=6))

    # 6 External forged iron ribs cradling the fire-bowl with Gothic finial spikes + 3 hanging pull rings
    bm_ribs = bmesh.new()
    for ri in range(6):
        ra = math.radians(ri * 60.0)
        ca, sa = math.cos(ra), math.sin(ra)
        r_pts = [
            Vector((ca * 0.12, sa * 0.12, BOWL_Z - 0.15)),
            Vector((ca * 0.31, sa * 0.31, BOWL_Z + 0.01)),
            Vector((ca * 0.38, sa * 0.38, BOWL_Z + 0.16)),
            Vector((ca * 0.40, sa * 0.40, BOWL_Z + 0.25)),
        ]
        loft_tube(bm_ribs, r_pts, [0.018, 0.018, 0.016, 0.005], segs=5, cap_start=True, cap_end=True)
        if ri % 2 == 1:
            # Hanging iron lion-pull ring on belly
            objs.append(add_torus_ring(
                f"CB_PullRing_{ri}",
                Vector((ca * 0.335, sa * 0.335, BOWL_Z - 0.01)),
                0.056, 0.011, mat_brass,
                rot_mat3=rot_deg(90, 0, math.degrees(ra) + 90),
                major_segs=12, minor_segs=6,
            ))
    objs.append(make_bmesh_obj("CB_BowlRibs", bm_ribs, mat_iron_l, smooth=False))

    # Heaped dark charcoal + abundant glowing orange embers + leaping flame tongues in center of bowl!
    objs.append(add_sculpted_rock("CB_CoalHeap", Vector((0, 0, BOWL_Z + 0.15)), (0.31, 0.31, 0.10), mat_coal, seed=810, subdivs=2, chiseled=0.20))
    for e_i in range(10):
        ea = math.radians(e_i * 36.0 + 15.0)
        er = 0.21 + (e_i % 2) * 0.06
        objs.append(add_sculpted_rock(
            f"CB_RimEmber_{e_i}",
            Vector((math.cos(ea) * er, math.sin(ea) * er, BOWL_Z + 0.195 + (e_i % 3) * 0.012)),
            (0.055, 0.048, 0.042),
            mat_ember,
            seed=812 + e_i,
            subdivs=1,
            chiseled=0.24,
        ))
    add_flame_cluster(objs, "CB_BrazierFire", Vector((0, 0, BOWL_Z + 0.21)), radius=0.25, height=0.52, mat_ember=mat_ember, mat_flame_outer=mat_flame, mat_flame_hot=mat_flame_hot, seed=820)

    # ------------------------------------------------------------------
    # 4. Ornate Sweeping 6-Branch Gothic Candelabra Crown & Dripping Candles (Z up to 2.00!)
    # ------------------------------------------------------------------
    # 6 sweeping wrought-iron chandelier scroll arms rising gracefully outward & above the fire-bowl!
    # Alternating 3 high candelabra arms (Z=1.68 -> flame top Z=2.00!) and 3 mid arms (Z=1.44 -> flame top Z=1.74)
    for ai in range(6):
        aa = math.radians(ai * 60.0 + 30.0)
        ca, sa = math.cos(aa), math.sin(aa)
        is_high = (ai % 2 == 0)
        r_out = 0.53 if is_high else 0.56
        z_cup = 1.66 if is_high else 1.44

        bm_arm = bmesh.new()
        arm_pts = [
            Vector((ca * 0.34, sa * 0.34, BOWL_Z + 0.06)),
            Vector((ca * (r_out + 0.04), sa * (r_out + 0.04), BOWL_Z + 0.14)),
            Vector((ca * (r_out + 0.03), sa * (r_out + 0.03), z_cup - 0.16)),
            Vector((ca * r_out, sa * r_out, z_cup)),
        ]
        loft_tube(bm_arm, arm_pts, [0.020, 0.018, 0.016, 0.016], segs=6, cap_start=True, cap_end=True)
        objs.append(make_bmesh_obj(f"CB_CandArm_{ai}", bm_arm, mat_iron, smooth=False))

        # Flared brass-rimmed bobeche drip saucer
        cup_pos = Vector((ca * r_out, sa * r_out, z_cup))
        objs.append(add_faceted_cylinder(f"CB_Bobeche_{ai}", cup_pos + Vector((0, 0, 0.016)), 0.044, 0.078, 0.036, None, mat_iron_l, segs=10, bevel=0.005))
        objs.append(add_torus_ring(f"CB_BobecheRim_{ai}", cup_pos + Vector((0, 0, 0.034)), 0.076, 0.008, mat_brass, major_segs=10, minor_segs=5))

        # Dripping ivory wax candle + glowing warm flame tip!
        ch = 0.21 if is_high else 0.17
        add_vigil_candle(objs, f"CB_Candle_{ai}", cup_pos + Vector((0, 0, 0.032)), 0.030, ch, mat_wax, mat_wick, mat_flame, mat_flame_hot, with_pool=True)

    # Delicate Gothic iron halo ring linking the 3 tall arms at Z = 1.48 for unmistakable chandelier silhouette!
    objs.append(add_torus_ring("CB_ChandelierHalo", Vector((0, 0, 1.46)), 0.54, 0.014, mat_iron_l, major_segs=24, minor_segs=6))

    export_and_verify_terrain("prop_crypt_chandelier_brazier", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 8. PROP_DUNGEON_RUBBLE_BONES — Flagstones, Roman Shield & Gladius,
#    Shattered Amphorae, Bone Pile & 3 Warm Candles (~1.9 x 1.6 x 0.65)
# ===========================================================================

def build_prop_dungeon_rubble_bones():
    clear_scene()
    objs = []

    mat_dirt = make_pbr_mat("RB_CryptDust", "#373536", metallic=0.0, roughness=0.92, mobile_mat_type=0)
    mat_flag_a = make_pbr_mat("RB_FlagA", "#5f6269", metallic=0.01, roughness=0.86, mobile_mat_type=0)
    mat_flag_b = make_pbr_mat("RB_FlagB", "#6f7279", metallic=0.01, roughness=0.84, mobile_mat_type=0)
    mat_flag_c = make_pbr_mat("RB_FlagC", "#4b4e55", metallic=0.02, roughness=0.88, mobile_mat_type=0)
    mat_moss = make_pbr_mat("RB_Moss", "#43582f", metallic=0.0, roughness=0.88, mobile_mat_type=0)

    # Ancient rusted Roman iron & tarnished crimson shield wood
    mat_rust_iron = make_pbr_mat("RB_RustedIron", "#4b3830", metallic=0.68, roughness=0.62, mobile_mat_type=1)
    mat_iron_edge = make_pbr_mat("RB_AgedIron", "#5c5f66", metallic=0.78, roughness=0.46, mobile_mat_type=1)
    mat_shield_red = make_pbr_mat("RB_RomanRed", "#6f2521", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_shield_wood = make_pbr_mat("RB_ShieldWood", "#543a24", metallic=0.0, roughness=0.85, mobile_mat_type=0)
    mat_bronze = make_pbr_mat("RB_RomanBronze", "#9a7638", metallic=0.80, roughness=0.38, mobile_mat_type=1)

    # Terracotta clay wine amphorae
    mat_clay = make_pbr_mat("RB_Terracotta", "#a85c3a", metallic=0.0, roughness=0.80, mobile_mat_type=0)
    mat_clay_d = make_pbr_mat("RB_TerracottaDark", "#7d4128", metallic=0.0, roughness=0.84, mobile_mat_type=0)

    # Ancient bone pile
    mat_bone = make_pbr_mat("RB_Bone", "#d8ccb2", metallic=0.0, roughness=0.74, mobile_mat_type=0)
    mat_bone_d = make_pbr_mat("RB_BoneAged", "#bfb094", metallic=0.0, roughness=0.78, mobile_mat_type=0)
    mat_cavity = make_pbr_mat("RB_Cavity", "#1d1a1a", metallic=0.0, roughness=0.92, mobile_mat_type=0)

    # Candle stubs with warm glowing flames
    mat_wax = make_pbr_mat("RB_Wax", "#e5ddc7", metallic=0.0, roughness=0.74, mobile_mat_type=0)
    mat_wick = make_pbr_mat("RB_Wick", "#1b1817", metallic=0.0, roughness=0.92, mobile_mat_type=0)
    mat_flame = make_pbr_mat("RB_Flame", "#f97316", metallic=0.0, roughness=0.18, emission_hex="#ea580c", emission_strength=2.15, mobile_mat_type=3)
    mat_flame_hot = make_pbr_mat("RB_FlameHot", "#fbbf24", metallic=0.0, roughness=0.15, emission_hex="#f59e0b", emission_strength=2.55, mobile_mat_type=3)

    # ------------------------------------------------------------------
    # 1. Irregular Cracked Flagstone & Crypt Dust Floor Bed (~1.88 x 1.56)
    # ------------------------------------------------------------------
    objs.append(add_sculpted_rock(
        "RB_DustBed",
        Vector((0.0, 0.0, 0.036)),
        (0.94, 0.78, 0.058),
        mat_dirt,
        seed=901,
        subdivs=2,
        flat_bottom_z=0.0,
        chiseled=0.12,
    ))

    # 9 Cracked & subtly tilted ancient limestone flagstones
    flag_specs = [
        # (center, size, rot_deg_xyz, mat)
        (Vector((-0.52, -0.34, 0.056)), (0.52, 0.44, 0.064), (2.5, -3.0, 8.0), mat_flag_a),
        (Vector((0.04, -0.40, 0.052)), (0.50, 0.42, 0.058), (-2.0, 1.5, -6.0), mat_flag_b),
        (Vector((0.54, -0.32, 0.056)), (0.48, 0.46, 0.062), (3.0, 4.0, 14.0), mat_flag_c),
        (Vector((-0.58, 0.16, 0.062)), (0.48, 0.46, 0.070), (-4.0, -2.5, -10.0), mat_flag_b),
        (Vector((-0.02, 0.06, 0.060)), (0.56, 0.48, 0.068), (1.5, -1.5, 4.0), mat_flag_a),
        (Vector((0.52, 0.18, 0.058)), (0.50, 0.44, 0.064), (-2.5, 3.5, -12.0), mat_flag_a),
        (Vector((-0.34, 0.50, 0.068)), (0.50, 0.38, 0.076), (5.0, -4.0, 11.0), mat_flag_c),
        (Vector((0.26, 0.48, 0.062)), (0.48, 0.36, 0.068), (-3.5, 2.0, -8.0), mat_flag_b),
        # Heaved broken rubble block at back-left that props up the Roman shield!
        (Vector((-0.38, 0.24, 0.19)), (0.44, 0.36, 0.24), (10.0, -14.0, 16.0), mat_flag_c),
    ]
    for fi, (fc, fs, fr, fm) in enumerate(flag_specs):
        objs.append(add_weathered_block(
            f"RB_Flagstone_{fi}",
            fc, fs, fm,
            rot_mat3=rot_deg(fr[0], fr[1], fr[2]),
            bevel=0.016,
            wear=0.008,
            flat_bottom=(fi < 8),
            seed=910 + fi,
        ))

    # Scattered angular stone rubble chunks & moss patches
    rng = random.Random(920)
    rubble_pts = [
        (-0.76, -0.06, 0.11), (-0.70, 0.42, 0.12), (-0.08, 0.58, 0.13),
        (0.76, -0.02, 0.10), (0.68, 0.48, 0.11), (-0.24, -0.58, 0.08),
    ]
    for ri, (rx, ry, rr) in enumerate(rubble_pts):
        objs.append(add_sculpted_rock(
            f"RB_Rubble_{ri}",
            Vector((rx, ry, 0.06 + rr * 0.45)),
            (rr * 1.2, rr * 0.95, rr * 0.72),
            mat_flag_c if ri % 2 == 0 else mat_flag_a,
            seed=925 + ri,
            subdivs=1,
            flat_bottom_z=0.02,
        ))
    objs.append(add_moss_cushion("RB_Moss0", Vector((-0.68, 0.36, 0.09)), (0.18, 0.14, 0.036), mat_moss, seed=930))
    objs.append(add_moss_cushion("RB_Moss1", Vector((0.64, 0.42, 0.085)), (0.16, 0.13, 0.032), mat_moss, seed=931))

    # ------------------------------------------------------------------
    # 2. Ancient Rusted Roman Scutum Shield & Broken Gladius (Front-Left/Center!)
    # ------------------------------------------------------------------
    # Curved rectangular Roman Scutum propped against the heaved rubble slab (Z rises to ~0.58!)
    SHIELD_M = Matrix.Translation(Vector((-0.34, 0.08, 0.31))) @ rot_deg(-36.0, 12.0, -24.0).to_4x4()

    def _place_shield(obj):
        for v in obj.data.vertices:
            v.co = SHIELD_M @ v.co
        obj.data.update()
        objs.append(obj)

    # Curved wooden shield body (local X: -0.26..+0.26, Z: -0.34..+0.34, curving along -Y)
    bm_sh = bmesh.new()
    sx_n, sz_n = 10, 8
    sh_grid = []
    for iz in range(sz_n + 1):
        tz = iz / float(sz_n)
        lz = (tz - 0.5) * 0.68
        row = []
        for ix in range(sx_n + 1):
            tx = ix / float(sx_n)
            lx = (tx - 0.5) * 0.50
            # Battle cleave notch cut into top-right corner!
            if tx > 0.72 and tz > 0.78:
                lz_eff = lz - 0.075 * ((tx - 0.72) / 0.28)
            else:
                lz_eff = lz
            # Authentic cylindrical Roman scutum curve
            ly = -0.095 * math.cos((tx - 0.5) * math.pi * 0.88)
            row.append(bm_sh.verts.new(Vector((lx, ly, lz_eff))))
        sh_grid.append(row)
    for iz in range(sz_n):
        for ix in range(sx_n):
            bm_sh.faces.new((sh_grid[iz][ix], sh_grid[iz][ix + 1], sh_grid[iz + 1][ix + 1], sh_grid[iz + 1][ix]))
    sh_obj = make_bmesh_obj("RB_RomanShieldBody", bm_sh, mat_shield_red, smooth=True)
    solidify_and_apply(sh_obj, thickness=0.028, offset=0.0, subsurf=0, smooth=True)
    _place_shield(sh_obj)

    # Rusted iron shield rim binding along top/bottom/sides + central domed iron umbo boss!
    bm_rim = bmesh.new()
    # Top & bottom curved iron edge trim
    for z_edge in (-0.34, 0.34):
        e_pts = []
        for ix in range(9):
            tx = ix / 8.0
            lx = (tx - 0.5) * 0.51
            lz_e = z_edge - (0.065 if (z_edge > 0 and tx > 0.75) else 0.0)
            ly = -0.098 * math.cos((tx - 0.5) * math.pi * 0.88)
            e_pts.append(Vector((lx, ly, lz_e)))
        loft_tube(bm_rim, e_pts, [0.018] * len(e_pts), segs=6, cap_start=True, cap_end=True)
    # Left & right vertical edge trim
    for x_edge in (-0.255, 0.255):
        ly = -0.098 * math.cos(0.5 * math.pi * 0.88)
        z_top = 0.28 if x_edge > 0 else 0.34
        bm_add_cyl_between(bm_rim, Vector((x_edge, ly, -0.34)), Vector((x_edge, ly, z_top)), 0.017, 0.017, segs=6)
    _place_shield(make_bmesh_obj("RB_ShieldRim", bm_rim, mat_rust_iron, smooth=False))

    # Central iron umbo boss plate + domed hemisphere
    _place_shield(add_weathered_block("RB_UmboPlate", Vector((0.0, -0.115, 0.0)), (0.17, 0.026, 0.17), mat_rust_iron, bevel=0.006, wear=0.002, seed=940))
    _place_shield(add_sphere_part("RB_UmboDome", Vector((0.0, -0.132, 0.0)), 0.062, mat_iron_edge, segs=10, rings=7, scale_vec=(1.0, 0.72, 1.0)))
    # Vertical iron spine strip behind umbo
    _place_shield(add_weathered_block("RB_ShieldSpine", Vector((0.0, -0.108, 0.0)), (0.044, 0.020, 0.58), mat_bronze, bevel=0.004, wear=0.0, seed=941))

    # Broken Roman Gladius lying on front-center flagstones (Hilt + jagged half blade, plus snapped tip nearby!)
    GLAD_M = Matrix.Translation(Vector((-0.02, -0.34, 0.105))) @ rot_deg(4.0, -3.0, 32.0).to_4x4()

    def _place_glad(obj, mat4=GLAD_M):
        for v in obj.data.vertices:
            v.co = mat4 @ v.co
        obj.data.update()
        objs.append(obj)

    # Spherical Roman pommel, ribbed wood grip, oval wooden/bronze guard
    _place_glad(add_sphere_part("RB_GladiusPommel", Vector((-0.24, 0.0, 0.0)), 0.032, mat_bronze, segs=8, rings=6))
    _place_glad(add_faceted_cylinder("RB_GladiusGrip", Vector((-0.16, 0.0, 0.0)), 0.017, 0.019, 0.13, rot_deg(0, 90, 0), mat_shield_wood, segs=8, bevel=0.003))
    _place_glad(add_sphere_part("RB_GladiusGuard", Vector((-0.085, 0.0, 0.0)), 0.044, mat_bronze, segs=8, rings=6, scale_vec=(0.45, 1.35, 0.62)))
    # Rusted broad gladius blade snapped jaggedly at X = +0.20
    bm_bl = bmesh.new()
    bl_prof = [(-0.07, -0.028), (0.18, -0.026), (0.23, -0.004), (0.16, 0.010), (0.21, 0.026), (-0.07, 0.028)]
    bt = [bm_bl.verts.new(Vector((x, y, 0.008))) for (x, y) in bl_prof]
    bb = [bm_bl.verts.new(Vector((x, y, -0.008))) for (x, y) in bl_prof]
    bm_bl.faces.new(bt)
    bm_bl.faces.new(list(reversed(bb)))
    for k in range(len(bl_prof)):
        nk = (k + 1) % len(bl_prof)
        bm_bl.faces.new((bt[k], bb[k], bb[nk], bt[nk]))
    _place_glad(make_bmesh_obj("RB_GladiusBladeHalf", bm_bl, mat_rust_iron, smooth=False))

    # Snapped Gladius Tip resting 0.30u away at different angle!
    TIP_M = Matrix.Translation(Vector((0.28, -0.44, 0.095))) @ rot_deg(-2.0, 3.0, -42.0).to_4x4()
    bm_tip = bmesh.new()
    tip_prof = [(-0.08, -0.025), (0.06, -0.022), (0.16, 0.0), (0.06, 0.022), (-0.06, 0.024), (-0.03, 0.004)]
    tt = [bm_tip.verts.new(Vector((x, y, 0.007))) for (x, y) in tip_prof]
    tb = [bm_tip.verts.new(Vector((x, y, -0.007))) for (x, y) in tip_prof]
    bm_tip.faces.new(tt)
    bm_tip.faces.new(list(reversed(tb)))
    for k in range(len(tip_prof)):
        nk = (k + 1) % len(tip_prof)
        bm_tip.faces.new((tt[k], tb[k], tb[nk], tt[nk]))
    _place_glad(make_bmesh_obj("RB_GladiusBladeTip", bm_tip, mat_iron_edge, smooth=False), TIP_M)

    # ------------------------------------------------------------------
    # 3. Shattered Terracotta Roman Wine Amphora & Scattered Potsherds (Back-Right!)
    # ------------------------------------------------------------------
    AMPH_M = Matrix.Translation(Vector((0.46, 0.22, 0.21))) @ rot_deg(74.0, 12.0, -52.0).to_4x4()
    bm_amp = bmesh.new()
    # Lathe half-shattered Roman wine amphora (pointed toe at z=-0.26, wide ribbed belly, jagged broken neck at z=+0.26)
    amp_prof = [
        (0.016, -0.26),
        (0.038, -0.20),
        (0.098, -0.10),
        (0.136, 0.02),
        (0.132, 0.12),
        (0.082, 0.19),
        (0.056, 0.25),
        (0.072, 0.28),
    ]
    a_segs = 12
    a_rings = []
    for ri, (rad, lz) in enumerate(amp_prof):
        ring = []
        for k in range(a_segs):
            a = 2.0 * math.pi * k / a_segs
            # Jagged chipped rim on top ring
            jz = lz - (0.045 if (ri == len(amp_prof) - 1 and k in (2, 3, 4)) else 0.0)
            ring.append(bm_amp.verts.new(Vector((math.cos(a) * rad, math.sin(a) * rad, jz))))
        a_rings.append(ring)
    for ri in range(len(a_rings) - 1):
        ra, rb = a_rings[ri], a_rings[ri + 1]
        for k in range(a_segs):
            nk = (k + 1) % a_segs
            bm_amp.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_amp.faces.new(list(reversed(a_rings[0])))
    # Twin curved terracotta amphora handles
    for h_sgn in (-1.0, 1.0):
        h_pts = [
            Vector((h_sgn * 0.115, 0.0, 0.13)),
            Vector((h_sgn * 0.135, 0.0, 0.20)),
            Vector((h_sgn * 0.095, 0.0, 0.25)),
            Vector((h_sgn * 0.058, 0.0, 0.24)),
        ]
        loft_tube(bm_amp, h_pts, [0.016, 0.015, 0.015, 0.015], segs=6, cap_start=True, cap_end=True)
    bmesh.ops.transform(bm_amp, matrix=AMPH_M, verts=bm_amp.verts)
    amp_obj = make_bmesh_obj("RB_RomanAmphora", bm_amp, mat_clay, smooth=True)
    solidify_and_apply(amp_obj, thickness=0.016, offset=-1.0, subsurf=0, smooth=True)
    objs.append(amp_obj)

    # 7 Curved Shattered Clay Potsherds scattered around the amphora!
    sherd_specs = [
        (Vector((0.68, -0.06, 0.095)), (0.14, 0.11, 0.024), (12, -16, 25)),
        (Vector((0.44, -0.14, 0.092)), (0.12, 0.09, 0.022), (-10, 14, -40)),
        (Vector((0.64, -0.26, 0.094)), (0.15, 0.10, 0.022), (8, 18, 62)),
        (Vector((0.24, 0.04, 0.096)), (0.11, 0.08, 0.020), (-14, -8, 15)),
        (Vector((0.72, 0.34, 0.095)), (0.13, 0.10, 0.022), (16, -12, -75)),
        (Vector((0.26, 0.42, 0.100)), (0.14, 0.09, 0.022), (-12, 10, 48)),
        (Vector((0.50, -0.44, 0.092)), (0.11, 0.09, 0.020), (6, -15, -20)),
    ]
    for shi, (sc, ss, sr) in enumerate(sherd_specs):
        objs.append(add_weathered_block(
            f"RB_Potsherd_{shi}",
            sc, ss,
            mat_clay if shi % 2 == 0 else mat_clay_d,
            rot_mat3=rot_deg(sr[0], sr[1], sr[2]),
            bevel=0.005,
            wear=0.004,
            seed=950 + shi,
        ))

    # ------------------------------------------------------------------
    # 4. Atmospheric Dungeon Bone Pile (Skulls, Ribcage & Crossed Femurs)
    # ------------------------------------------------------------------
    # Primary upright weathered skull nestled right-of-center facing front-left!
    add_stylized_skull(objs, "RB_SkullMain", Vector((0.22, -0.08, 0.155)), 1.32, mat_bone, mat_cavity, rot_mat3=rot_deg(12, -8, -18))
    # Secondary fallen skull resting on its side near back-center
    add_stylized_skull(objs, "RB_SkullSide", Vector((0.04, 0.34, 0.148)), 1.22, mat_bone_d, mat_cavity, rot_mat3=rot_deg(24, 72, 42))

    # Partial curved ancient ribcage arch near center-right
    bm_ribs = bmesh.new()
    rib_c = Vector((0.20, 0.16, 0.11))
    bm_add_cyl_between(bm_ribs, rib_c + Vector((-0.14, -0.05, 0.01)), rib_c + Vector((0.12, 0.07, 0.02)), 0.018, 0.015, segs=6)
    for rbi in range(5):
        t = rbi / 4.0
        bx = -0.11 + t * 0.21
        by = -0.04 + t * 0.10
        r_pts = [
            rib_c + Vector((bx, by, 0.01)),
            rib_c + Vector((bx - 0.03, by + 0.06, 0.075)),
            rib_c + Vector((bx - 0.06, by + 0.11, 0.095)),
            rib_c + Vector((bx - 0.08, by + 0.13, 0.055)),
        ]
        loft_tube(bm_ribs, r_pts, [0.012, 0.011, 0.010, 0.008], segs=5, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("RB_Ribcage", bm_ribs, mat_bone_d, smooth=True))

    # 8 Scattered femurs / tibias weaving across the bone pile & around the shield
    femur_specs = [
        (Vector((0.02, -0.18, 0.105)), Vector((0.44, -0.22, 0.108))),
        (Vector((0.12, 0.02, 0.112)), Vector((0.42, -0.28, 0.102))),
        (Vector((-0.18, -0.14, 0.108)), Vector((0.18, 0.16, 0.116))),
        (Vector((-0.24, 0.36, 0.118)), Vector((0.16, 0.44, 0.112))),
        (Vector((0.30, 0.04, 0.110)), Vector((0.56, -0.12, 0.106))),
        (Vector((-0.72, -0.18, 0.102)), Vector((-0.46, -0.31, 0.100))),
        (Vector((0.08, -0.08, 0.124)), Vector((0.32, 0.12, 0.120))),
    ]
    for fbi, (fp0, fp1) in enumerate(femur_specs):
        add_femur_bone(objs, f"RB_Femur_{fbi}", fp0, fp1, 0.017, mat_bone if fbi % 2 == 0 else mat_bone_d)

    # ------------------------------------------------------------------
    # 5. Three Warm Glowing Vigil Candle Stubs
    # ------------------------------------------------------------------
    # Candle 1 & 2 clustered on front-left cracked flagstone; Candle 3 perched on front-right flagstone!
    add_vigil_candle(objs, "RB_Candle_0", Vector((-0.56, -0.44, 0.088)), 0.032, 0.135, mat_wax, mat_wick, mat_flame, mat_flame_hot)
    add_vigil_candle(objs, "RB_Candle_1", Vector((-0.46, -0.49, 0.088)), 0.026, 0.088, mat_wax, mat_wick, mat_flame, mat_flame_hot)
    add_vigil_candle(objs, "RB_Candle_2", Vector((0.46, -0.40, 0.088)), 0.030, 0.115, mat_wax, mat_wick, mat_flame, mat_flame_hot)

    export_and_verify_terrain("prop_dungeon_rubble_bones", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# Main Entrypoint (Supports CLI filtering via: -- <prop_id> ...)
# ===========================================================================

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if extra:
            only = set(extra)

    builders = [
        ("prop_mine_timber_support", build_prop_mine_timber_support),
        ("prop_mine_rail_track", build_prop_mine_rail_track),
        ("prop_mine_ore_vein", build_prop_mine_ore_vein),
        ("prop_crypt_pillar_brazier", build_prop_crypt_pillar_brazier),
        ("prop_crypt_wall_alcove", build_prop_crypt_wall_alcove),
        ("prop_crypt_iron_gate", build_prop_crypt_iron_gate),
        ("prop_crypt_chandelier_brazier", build_prop_crypt_chandelier_brazier),
        ("prop_dungeon_rubble_bones", build_prop_dungeon_rubble_bones),
    ]
    for pid, fn in builders:
        if only is not None and pid not in only:
            continue
        print(f"\n=== BUILDING BATCH 4 DUNGEON/CRYPT PROP: {pid} ===")
        fn()
    print("\n=== ALL BATCH 4 DUNGEON/CRYPT PROPS COMPLETE ===")
