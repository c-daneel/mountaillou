"""
MONTAILLOU TABLETOP RPG — Modular 3D Roadside, Camp & Wayside Terrain Props (Blender 5.2.1)

Builds, exports (.glb + WebGL2 mobile .json), and renders 4-angle studio QA sheets for:
  1. terrain_merchant_wagon      — Overturned / Roadside Merchant Supply Wagon (~2.8x1.8, H ~1.75)
  2. terrain_camp_tent           — Adventurer Campfire & Travel Tent (~2.8x2.4, H ~2.0)
  3. terrain_hay_cart            — Pyrenean Harvest Hay-Wain & Scarecrow (~2.6x1.8, H ~2.1)
  4. terrain_stone_shrine_wayside — Pyrenean Wayside Lantern Shrine (~1.4x1.4, H ~2.35)

Scale: 1.0 Blender unit = 1 tactical tile (hero height ~1.65–1.85 units).
All pieces grounded cleanly at Z=0 with hand-painted tabletop wash/drybrush/AO.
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
# Shared Handcrafted Tabletop Diorama Helpers
# ---------------------------------------------------------------------------

def add_craggy_rock(name, center, radii, mat, rot_mat3=None, seed=1, subdivs=2, strata=0.18, flat_base=True, sink=0.0):
    """Crisp faceted Pyrenean limestone/slate boulder with planar cleavage (never a smooth sphere!)."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)

    planes = []
    for _ in range(5):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 1.0))).normalized()
        cut = rng.uniform(0.62, 0.88)
        planes.append((d, cut))

    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    p3 = rng.uniform(0, 6.28)

    for v in bm.verts:
        p = v.co.copy()
        for d, cut in planes:
            proj = p.dot(d)
            if proj > cut:
                p -= d * ((proj - cut) * 0.72)
        n1 = math.sin(p.x * 4.3 + p1) * math.cos(p.y * 3.9 + p2)
        n2 = math.sin(p.z * 7.5 + p.x * 2.4 + p3) * strata
        p *= (1.0 + 0.16 * n1 + n2)
        p.x *= radii[0]
        p.y *= radii[1]
        if flat_base:
            z_norm = max(0.0, p.z * 0.5 + 0.5)
            p.z = max(-sink, (z_norm ** 0.92) * radii[2] * 1.15 - sink)
            if p.z < 0.03:
                p.x *= 1.06
                p.y *= 1.06
        else:
            p.z *= radii[2]
        v.co = p

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_moss_cap(name, center, rx, ry, height, mat, seed=11, rot_z=0.0):
    """Organic bumpy moss pad/cap that hugs earth, rocks, logs, or masonry ledges."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in bm.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + 0.22 * math.sin(ang * 3.0 + p1) + 0.14 * math.cos(ang * 5.0 + p2)
        p.x *= rx * lobe
        p.y *= ry * lobe
        if p.z < 0.0:
            p.z *= height * 0.16
        else:
            bump = 1.0 + 0.24 * math.sin(p.x * 8.5 + p1) * math.cos(p.y * 8.5 + p2)
            p.z = (p.z ** 0.78) * height * bump
        v.co = p
    rm = rot_deg(0, 0, rot_z).to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_ground_turf_pad(name, center, rx, ry, height, mat, seed=5):
    """Irregular low earthy diorama base pad tapering cleanly to Z=0 at its edges."""
    rng = random.Random(seed)
    bm = bmesh.new()
    segs = 32
    rings_t = [0.0, 0.35, 0.70, 0.92, 1.0]
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)

    center_top = bm.verts.new(Vector((0.0, 0.0, height)))
    center_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))

    ring_verts = []
    for ri, t in enumerate(rings_t[1:]):
        rv = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lobe = 1.0 + 0.10 * math.sin(a * 3.0 + p1) + 0.07 * math.cos(a * 5.0 + p2) + 0.04 * math.sin(a * 7.0 + p3)
            px = math.cos(a) * rx * t * lobe
            py = math.sin(a) * ry * t * lobe
            if ri == len(rings_t) - 2:
                pz = 0.0
            else:
                z_prof = math.cos(t * math.pi * 0.5) ** 0.85
                pz = height * z_prof * (0.92 + 0.12 * math.sin(a * 4.0 + p2))
            rv.append(bm.verts.new(Vector((px, py, max(0.0, pz)))))
        ring_verts.append(rv)

    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_top, ring_verts[0][k], ring_verts[0][nk]))
    for ri in range(len(ring_verts) - 1):
        ra, rb = ring_verts[ri], ring_verts[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    outer = ring_verts[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_bot, outer[nk], outer[k]))

    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)), verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_grass_tuft(bm, pos, height=0.14, spread=0.09, blades=7, seed=1):
    """Add sculpted 3D curved grass blades into an existing bmesh."""
    rng = random.Random(seed)
    base = Vector(pos)
    for i in range(blades):
        a = (2.0 * math.pi * i / blades) + rng.uniform(-0.35, 0.35)
        h = height * rng.uniform(0.68, 1.18)
        w = max(0.012, height * 0.13)
        lean = spread * rng.uniform(0.55, 1.15)
        bdir = Vector((math.cos(a), math.sin(a), 0.0))
        sdir = Vector((-math.sin(a), math.cos(a), 0.0))
        p0 = base + bdir * (spread * 0.10) - sdir * w
        p1 = base + bdir * (spread * 0.10) + sdir * w
        pm0 = base + bdir * (lean * 0.48) - sdir * (w * 0.62) + Vector((0, 0, h * 0.56))
        pm1 = base + bdir * (lean * 0.48) + sdir * (w * 0.62) + Vector((0, 0, h * 0.56))
        pt = base + bdir * lean + Vector((0, 0, h))
        v0, v1, vm0, vm1, vt = (bm.verts.new(p) for p in (p0, p1, pm0, pm1, pt))
        bm.faces.new((v0, v1, vm1, vm0))
        bm.faces.new((vm0, vm1, vt))


def add_wildflower_blobs(bm, positions, radius=0.024):
    """Add tiny faceted wildflower heads into an existing bmesh."""
    for p in positions:
        sub = bmesh.new()
        bmesh.ops.create_icosphere(sub, subdivisions=1, radius=radius)
        bmesh.ops.transform(sub, matrix=Matrix.Translation(Vector(p)), verts=sub.verts)
        vmap = [bm.verts.new(v.co) for v in sub.verts]
        for f in sub.faces:
            bm.faces.new([vmap[v.index] for v in f.verts])
        sub.free()


def build_coopered_barrel(prefix, center, radius, height, mat_wood, mat_iron, rot_mat3=None):
    """Bulged medieval coopered oak barrel with recessed lid and 3 raised iron hoops (supports arbitrary orientation)."""
    objs = []
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    m4 = Matrix.Translation(c) @ rm.to_4x4()

    bm = bmesh.new()
    segs = 16
    prof = [(0.00, 0.84), (0.16, 0.93), (0.50, 1.00), (0.84, 0.93), (1.00, 0.84)]
    vrings = []
    for tf, rf in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            stave = 1.0 + 0.018 * math.cos(a * segs)
            lp = Vector((math.cos(a) * radius * rf * stave, math.sin(a) * radius * rf * stave, height * (tf - 0.5)))
            ring.append(bm.verts.new(m4 @ lp))
        vrings.append(ring)

    for ri in range(len(vrings) - 1):
        ra, rb = vrings[ri], vrings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # Recessed top & bottom barrel heads for authentic coopered chime lip
    for end_ring, z_in, flip in [(vrings[0], -height * 0.44, True), (vrings[-1], height * 0.44, False)]:
        inner = [bm.verts.new(m4 @ Vector((
            math.cos(2.0 * math.pi * k / segs) * radius * 0.74,
            math.sin(2.0 * math.pi * k / segs) * radius * 0.74,
            z_in,
        ))) for k in range(segs)]
        for k in range(segs):
            nk = (k + 1) % segs
            if flip:
                bm.faces.new((end_ring[nk], end_ring[k], inner[k], inner[nk]))
            else:
                bm.faces.new((end_ring[k], end_ring[nk], inner[nk], inner[k]))
        bm.faces.new(list(reversed(inner)) if flip else inner)

    objs.append(make_bmesh_obj(f"{prefix}_Body", bm, mat_wood, smooth=False))

    # 3 forged-iron hoops cleanly proud of wooden staves
    for hi, (tz, rf) in enumerate([(0.16, 0.96), (0.50, 1.028), (0.84, 0.96)]):
        hp = m4 @ Vector((0.0, 0.0, height * (tz - 0.5)))
        objs.append(add_faceted_cylinder(
            f"{prefix}_Hoop_{hi}", hp,
            radius * rf, radius * rf, 0.028, rm, mat_iron, segs=16, bevel=0.002, smooth=True,
        ))
    return objs


def build_spoked_wheel(prefix, center, radius, width, rot_mat3, mat_wood, mat_iron, n_spokes=8, broken=False):
    """
    Handcrafted medieval wooden spoked wheel with hub, iron axle band, radial spokes,
    wooden felloe rim, and proud forged-iron outer tire.
    Wheel axle axis = local Y (so in local space wheel lies in XZ plane!).
    If broken=True, omits a shattered sector of felloe/tire + 2 spokes with jagged stubs.
    """
    objs = []
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    m4 = Matrix.Translation(c) @ rm.to_4x4()

    # 1. Central wooden nave/hub (cylinder along local Y)
    cyl_rot = rm @ rot_deg(90, 0, 0)
    hub_r = radius * 0.21
    hub_w = width * 1.95
    objs.append(add_faceted_cylinder(
        f"{prefix}_Hub", c, hub_r, hub_r * 0.88, hub_w, cyl_rot, mat_wood, segs=12, bevel=0.005, smooth=True
    ))
    # Iron hub bands & axle cap
    objs.append(add_faceted_cylinder(
        f"{prefix}_HubBandOut", m4 @ Vector((0, -hub_w * 0.36, 0)),
        hub_r * 1.06, hub_r * 1.02, 0.026, cyl_rot, mat_iron, segs=12, bevel=0.002, smooth=True
    ))
    objs.append(add_faceted_cylinder(
        f"{prefix}_AxleCap", m4 @ Vector((0, -hub_w * 0.52, 0)),
        hub_r * 0.42, hub_r * 0.35, 0.030, cyl_rot, mat_iron, segs=8, bevel=0.003, smooth=False
    ))

    # 2. Wooden felloe rim & proud forged-iron outer tire ring (hollow annulus in XZ plane!)
    r_in = radius * 0.82
    r_mid = radius * 0.96
    r_out = radius * 1.00
    segs = 20
    # If broken, leave a ~75-degree missing arc (indices 4..7)
    skip_set = {4, 5, 6} if broken else set()

    def build_ring_mesh(name, r0, r1, hw, mat):
        bm = bmesh.new()
        for k in range(segs):
            if k in skip_set:
                continue
            a0 = 2.0 * math.pi * k / segs
            a1 = 2.0 * math.pi * (k + 1) / segs
            pts = [
                Vector((math.cos(a0) * r0, -hw, math.sin(a0) * r0)),
                Vector((math.cos(a0) * r1, -hw, math.sin(a0) * r1)),
                Vector((math.cos(a0) * r1,  hw, math.sin(a0) * r1)),
                Vector((math.cos(a0) * r0,  hw, math.sin(a0) * r0)),
                Vector((math.cos(a1) * r0, -hw, math.sin(a1) * r0)),
                Vector((math.cos(a1) * r1, -hw, math.sin(a1) * r1)),
                Vector((math.cos(a1) * r1,  hw, math.sin(a1) * r1)),
                Vector((math.cos(a1) * r0,  hw, math.sin(a1) * r0)),
            ]
            vs = [bm.verts.new(m4 @ p) for p in pts]
            # 4 side faces of segment
            bm.faces.new((vs[0], vs[1], vs[5], vs[4]))
            bm.faces.new((vs[1], vs[2], vs[6], vs[5]))
            bm.faces.new((vs[2], vs[3], vs[7], vs[6]))
            bm.faces.new((vs[3], vs[0], vs[4], vs[7]))
            # Cap broken ends cleanly!
            if (k - 1) % segs in skip_set:
                bm.faces.new((vs[3], vs[2], vs[1], vs[0]))
            if (k + 1) % segs in skip_set:
                bm.faces.new((vs[4], vs[5], vs[6], vs[7]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        return make_bmesh_obj(name, bm, mat, smooth=False)

    objs.append(build_ring_mesh(f"{prefix}_Felloe", r_in, r_mid, width * 0.50, mat_wood))
    objs.append(build_ring_mesh(f"{prefix}_IronTire", r_mid - 0.004, r_out, width * 0.54, mat_iron))

    # 3. Radial spokes connecting hub to felloe (with jagged broken stubs if broken=True)
    bm_sp = bmesh.new()
    for si in range(n_spokes):
        a = 2.0 * math.pi * si / n_spokes
        # Check if this spoke points into the shattered arc (~72°..126°)
        deg = math.degrees(a) % 360.0
        is_snapped = broken and (65.0 <= deg <= 135.0)
        end_r = radius * (0.48 if is_snapped else 0.86)
        d = Vector((math.cos(a), 0.0, math.sin(a)))
        p0 = m4 @ (d * (hub_r * 0.72))
        p1 = m4 @ (d * end_r)
        spoke_r0 = max(0.014, radius * 0.044)
        spoke_r1 = spoke_r0 * (0.65 if is_snapped else 0.85)
        loft_tube(bm_sp, [p0, p1], [spoke_r0, spoke_r1], segs=6)
    objs.append(make_bmesh_obj(f"{prefix}_Spokes", bm_sp, mat_wood, smooth=False))
    return objs


def build_burlap_sack(prefix, center, dims, rot_mat3, mat_burlap, mat_rope, seed=1):
    """Plump slumped medieval burlap grain sack with tied cinched neck & flared top ears."""
    rng = random.Random(seed)
    objs = []
    sx, sy, sz = dims
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    m4 = Matrix.Translation(c) @ rm.to_4x4()

    bm = bmesh.new()
    segs = 14
    # Profile from grounded flat-ish bottom (0.0) -> plump belly (0.35) -> cinched neck (0.80) -> flared tied ears (1.0)
    prof = [
        (0.00, 0.62, 0.62),
        (0.14, 0.98, 0.95),
        (0.38, 1.04, 1.00),
        (0.64, 0.82, 0.78),
        (0.80, 0.28, 0.26),  # cinched twine neck
        (0.92, 0.44, 0.36),  # flared fabric frill
        (1.00, 0.38, 0.28),
    ]
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    vrings = []
    for tf, rx_f, ry_f in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            wrinkle = 1.0 + (0.08 if tf < 0.75 else 0.20) * math.sin(a * 4.0 + tf * 3.0 + p1) + 0.05 * math.cos(a * 3.0 + p2)
            # Subtle slumped belly droop near bottom
            slump_x = 0.04 * sx * math.sin(tf * math.pi)
            lp = Vector((
                math.cos(a) * sx * 0.5 * rx_f * wrinkle + slump_x,
                math.sin(a) * sy * 0.5 * ry_f * wrinkle,
                sz * tf,
            ))
            ring.append(bm.verts.new(m4 @ lp))
        vrings.append(ring)

    for ri in range(len(vrings) - 1):
        ra, rb = vrings[ri], vrings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(vrings[0])))
    bm.faces.new(vrings[-1])
    objs.append(make_bmesh_obj(f"{prefix}_Body", bm, mat_burlap, smooth=True))

    # Twine rope tie wrapped around the cinched neck
    bm_r = bmesh.new()
    rpts = []
    neck_r_x = sx * 0.165
    neck_r_y = sy * 0.155
    for k in range(15):
        a = 2.0 * math.pi * k / 14.0
        rpts.append(m4 @ Vector((math.cos(a) * neck_r_x, math.sin(a) * neck_r_y, sz * 0.80)))
    loft_tube(bm_r, rpts, [0.011] * len(rpts), segs=5, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj(f"{prefix}_Twine", bm_r, mat_rope, smooth=True))
    return objs


def build_splintered_crate(prefix, center, dims, rot_mat3, mat_frame, mat_plank, mat_iron):
    """Weathered wooden supply crate with a smashed/ajar lid and protruding splintered boards."""
    objs = []
    w, d, h = dims
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)

    def to_w(lp):
        return c + (rm @ Vector(lp))

    # Hollow-ish open-top recessed crate box (4 walls + floor so splintered lid reveals dark inside)
    wall_t = 0.036
    objs.append(add_faceted_box(f"{prefix}_Floor", to_w((0, 0, 0.025)), (w - 0.04, d - 0.04, 0.04), rm, mat_plank, bevel=0.003))
    for sy in (-1.0, 1.0):
        objs.append(add_faceted_box(f"{prefix}_WallY_{int(sy)}", to_w((0, sy * (d * 0.5 - 0.026), h * 0.5)), (w - 0.04, wall_t, h - 0.03), rm, mat_plank, bevel=0.003))
    for sx in (-1.0, 1.0):
        objs.append(add_faceted_box(f"{prefix}_WallX_{int(sx)}", to_w((sx * (w * 0.5 - 0.026), 0, h * 0.5)), (wall_t, d - 0.04, h - 0.03), rm, mat_plank, bevel=0.003))

    # 4 corner posts
    pw = 0.044
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_Post_{int(sx)}_{int(sy)}",
                to_w((sx * (w * 0.5 - pw * 0.48), sy * (d * 0.5 - pw * 0.48), h * 0.5)),
                (pw, pw, h), rm, mat_frame, bevel=0.004,
            ))

    # Bottom perimeter frame rails + proud iron corners
    rh = 0.038
    for sz in (rh * 0.5, h - rh * 0.5):
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_RailY_{int(sz*100)}_{int(sy)}",
                to_w((0, sy * (d * 0.5 - pw * 0.44), sz)), (w - pw * 0.4, pw * 0.90, rh), rm, mat_frame, bevel=0.003
            ))
        for sx in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_RailX_{int(sz*100)}_{int(sx)}",
                to_w((sx * (w * 0.5 - pw * 0.44), 0, sz)), (pw * 0.90, d - pw * 0.4, rh), rm, mat_frame, bevel=0.003
            ))
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_Iron_{int(sx)}_{int(sy)}",
                to_w((sx * (w * 0.5 - 0.014), sy * (d * 0.5 - 0.014), h - 0.022)),
                (0.056, 0.056, 0.048), rm, mat_iron, bevel=0.003
            ))

    # Diagonal braces on front/back
    diag_len = math.hypot(w - 0.09, h - 0.09)
    diag_ang = math.degrees(math.atan2(h - 0.09, w - 0.09))
    for sy in (-1.0, 1.0):
        objs.append(add_faceted_box(
            f"{prefix}_Diag_{int(sy)}",
            to_w((0, sy * (d * 0.5 - 0.008), h * 0.5)),
            (diag_len * 0.90, 0.018, 0.034), rm @ rot_deg(0, -diag_ang * sy, 0), mat_frame, bevel=0.003
        ))

    # Smashed/splintered top lid boards sticking askew out of the crate!
    objs.append(add_faceted_box(
        f"{prefix}_LidIntact", to_w((-w * 0.14, -d * 0.24, h + 0.012)),
        (w * 0.82, d * 0.34, 0.022), rm @ rot_deg(4, -3, 6), mat_plank, bevel=0.003
    ))
    objs.append(add_faceted_box(
        f"{prefix}_LidSplinter1", to_w((w * 0.08, d * 0.10, h + 0.065)),
        (w * 0.74, d * 0.26, 0.022), rm @ rot_deg(18, -22, -16), mat_plank, bevel=0.003
    ))
    objs.append(add_faceted_box(
        f"{prefix}_LidSplinter2", to_w((-w * 0.18, d * 0.22, h + 0.035)),
        (w * 0.56, d * 0.22, 0.020), rm @ rot_deg(-14, 15, 28), mat_frame, bevel=0.003
    ))
    return objs


# ---------------------------------------------------------------------------
# PIECE 1: terrain_merchant_wagon (Overturned / Roadside Merchant Supply Wagon)
# ---------------------------------------------------------------------------

def export_terrain_with_stats(terrain_id, objs, mobile_target_tris=9000):
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for corner in o.bound_box:
            w = mw @ Vector(corner)
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn
    print(f"[BBOX] {terrain_id}: W={sz.x:.2f} x D={sz.y:.2f} x H={sz.z:.2f} (z_min={mn.z:.3f}..z_max={mx.z:.3f})")
    export_and_verify_terrain(terrain_id, objs, mobile_target_tris=mobile_target_tris)


def build_terrain_merchant_wagon():
    clear_scene()
    objs = []
    rng = random.Random(101)

    mat_earth = make_pbr_mat("Wag_Earth", "#524534", roughness=0.90, mobile_mat_type=0)
    mat_road = make_pbr_mat("Wag_RoadDirt", "#63533d", roughness=0.92, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Wag_Moss", "#4b6a30", roughness=0.86, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Wag_Grass", "#507232", roughness=0.84, mobile_mat_type=0)
    mat_wood_d = make_pbr_mat("Wag_WoodDark", "#4a3524", roughness=0.88, mobile_mat_type=0)
    mat_wood_m = make_pbr_mat("Wag_WoodMid", "#654a32", roughness=0.85, mobile_mat_type=0)
    mat_wood_l = make_pbr_mat("Wag_WoodLight", "#7a5c3e", roughness=0.84, mobile_mat_type=0)
    mat_hoop = make_pbr_mat("Wag_HoopWood", "#73563a", roughness=0.84, mobile_mat_type=0)
    mat_canvas = make_pbr_mat("Wag_Canvas", "#dcd0b2", roughness=0.84, mobile_mat_type=0)
    mat_canvas_trim = make_pbr_mat("Wag_CanvasTrim", "#8c3b2b", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Wag_Iron", "#2b2f36", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_barrel = make_pbr_mat("Wag_Barrel", "#6c4b2f", roughness=0.84, mobile_mat_type=0)
    mat_burlap = make_pbr_mat("Wag_Burlap", "#b59b70", roughness=0.88, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Wag_Rope", "#755939", roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat("Wag_Stone", "#6b6e6d", roughness=0.86, mobile_mat_type=0)

    # 1. Dirt/grass roadside diorama pad (~2.8 x 1.8 footprint)
    objs.append(add_ground_turf_pad("Wag_GroundPad", (0.0, 0.0, 0.0), rx=1.38, ry=0.88, height=0.062, mat=mat_earth, seed=12))
    # Subtle lighter worn dirt road strip through the center
    objs.append(add_ground_turf_pad("Wag_RoadStrip", (0.02, -0.04, 0.022), rx=1.22, ry=0.52, height=0.045, mat=mat_road, seed=14))
    # Grassy/mossy roadside verges along outer edges (flat, nestled inside pad)
    objs.append(add_moss_cap("Wag_VergeN1", (-0.58, 0.50, 0.036), 0.42, 0.18, 0.024, mat_moss, seed=15, rot_z=8))
    objs.append(add_moss_cap("Wag_VergeN2", (0.52, 0.48, 0.034), 0.38, 0.17, 0.024, mat_moss, seed=16, rot_z=-12))
    objs.append(add_moss_cap("Wag_VergeS1", (-0.76, -0.50, 0.032), 0.32, 0.15, 0.022, mat_moss, seed=17, rot_z=-8))

    # 2. Tilted Weathered Wooden Medieval Merchant Wagon
    # Wagon local space: +X = front (tongue/driver), -X = rear (tailgate), +Y = left/back side, -Y = right/front-facing side
    # Tilted down toward -Y (front-right wheel snapped off!) so roll around +X is -15 deg, slight pitch +4 deg nose-down, yaw -6 deg!
    wag_rot = rot_deg(-15.5, 4.0, -6.0)
    # Pivot center chosen so left wheels (y = +0.52) and dipped front-right corner/rear-right wheel sit cleanly on the road!
    wag_orig = Vector((-0.08, 0.08, 0.44))
    m_wag = Matrix.Translation(wag_orig) @ wag_rot.to_4x4()

    def wpt(lp):
        return m_wag @ Vector(lp)

    bed_l = 1.64   # local X: -0.82 .. +0.82
    bed_w = 0.90   # local Y: -0.45 .. +0.45
    wall_h = 0.44

    # Undercarriage longitudinal chassis beams & twin wooden axles
    for sy in (-0.30, 0.30):
        objs.append(add_faceted_box(
            f"Wag_ChassisRail_{int(sy*100)}", wpt((0.0, sy, -0.055)),
            (bed_l * 0.96, 0.075, 0.085), wag_rot, mat_wood_d, bevel=0.006
        ))
    # Rear axle (intact, spans y = -0.58..+0.58)
    rear_ax_x = -0.52
    front_ax_x = 0.52
    objs.append(add_faceted_box("Wag_RearAxle", wpt((rear_ax_x, 0.0, -0.115)), (0.088, 1.18, 0.088), wag_rot, mat_wood_d, bevel=0.008))
    # Front axle (snapped/splintered on -Y side where wheel broke off!)
    objs.append(add_faceted_box("Wag_FrontAxle", wpt((front_ax_x, 0.07, -0.115)), (0.088, 1.02, 0.088), wag_rot, mat_wood_d, bevel=0.008))
    # Exposed splintered front-right axle stub
    objs.append(add_faceted_cylinder(
        "Wag_BrokenAxleStub", wpt((front_ax_x, -0.46, -0.115)), 0.036, 0.022, 0.14,
        wag_rot @ rot_deg(90, 0, 0), mat_wood_l, segs=7, bevel=0.003, smooth=False
    ))

    # Front draft tongue / hitch shafts angling down to rest on the dirt road at +X!
    for sy in (-0.24, 0.24):
        sh_start = wpt((bed_l * 0.48, sy, -0.06))
        sh_end = Vector((1.20, sy * 0.82 - 0.05, 0.068))
        bm_sh = bmesh.new()
        loft_tube(bm_sh, [sh_start, sh_start.lerp(sh_end, 0.55) + Vector((0, 0, -0.02)), sh_end], [0.036, 0.032, 0.026], segs=7)
        objs.append(make_bmesh_obj(f"Wag_Shaft_{int(sy*100)}", bm_sh, mat_wood_d, smooth=False))
    # Crossbar singletree linking the shafts
    s_mid_l = wpt((bed_l * 0.48, 0.24, -0.06)).lerp(Vector((1.20, 0.15, 0.068)), 0.36)
    s_mid_r = wpt((bed_l * 0.48, -0.24, -0.06)).lerp(Vector((1.20, -0.25, 0.068)), 0.36)
    bm_st = bmesh.new()
    loft_tube(bm_st, [s_mid_l, s_mid_r], [0.026, 0.026], segs=6)
    objs.append(make_bmesh_obj("Wag_Singletree", bm_st, mat_wood_d, smooth=False))

    # 3 intact iron-rimmed spoked wheels mounted solidly on axles (wheel radius chosen so they sit cleanly on ground!)
    # Rear-left (+Y, rear), Front-left (+Y, front), Rear-right (-Y, rear)
    # Note: because wagon tilts down toward -Y by 15.5 deg, rear-right wheel hub is slightly lower than left hubs,
    # so we seat rear-right wheel neatly at z >= 0.03 while keeping hubs concentric with axle ends!
    r_rear = 0.38
    r_front = 0.34
    # Compute exact axle hub world points and slightly ground-adjust the tilted wagon Z so wheels touch ground cleanly
    hub_rl = wpt((rear_ax_x,  0.54, -0.115))
    hub_fl = wpt((front_ax_x, 0.54, -0.115))
    hub_rr = wpt((rear_ax_x, -0.54, -0.115))
    # Rear-right sits lowest; check min bottom z of wheels:
    min_wheel_z = min(hub_rl.z - r_rear, hub_fl.z - r_front, hub_rr.z - r_rear)
    z_lift = 0.042 - min_wheel_z
    wag_orig.z += z_lift
    m_wag = Matrix.Translation(wag_orig) @ wag_rot.to_4x4()
    # Re-shift shafts? No—we haven't built the bed yet, let's adjust the already-created shafts/axles by z_lift!
    for o in objs[4:]:  # everything after ground/road/moss pads
        for v in o.data.vertices:
            v.co.z += z_lift
        o.data.update()

    hub_rl = wpt((rear_ax_x,  0.55, -0.115))
    hub_fl = wpt((front_ax_x, 0.55, -0.115))
    hub_rr = wpt((rear_ax_x, -0.55, -0.115))
    objs.extend(build_spoked_wheel("Wag_WheelRL", hub_rl, r_rear, 0.068, wag_rot, mat_wood_m, mat_iron, n_spokes=8))
    objs.extend(build_spoked_wheel("Wag_WheelFL", hub_fl, r_front, 0.064, wag_rot @ rot_deg(0, 0, 6), mat_wood_m, mat_iron, n_spokes=8))
    objs.extend(build_spoked_wheel("Wag_WheelRR", hub_rr, r_rear, 0.068, wag_rot @ rot_deg(0, 0, 180), mat_wood_m, mat_iron, n_spokes=8))

    # 4th BROKEN spoked wheel detached lying cleanly on the dirt road (grounded at Z >= 0.015!) beside snapped front-right axle!
    broken_rot = rot_deg(86, 4, -34)
    objs.extend(build_spoked_wheel(
        "Wag_WheelBroken", Vector((0.68, -0.58, 0.118)), r_front, 0.064,
        broken_rot, mat_wood_m, mat_iron, n_spokes=8, broken=True
    ))

    # Ribbed timber wagon floor planks
    n_floor = 7
    plank_w = (bed_w - 0.06) / n_floor
    for pi in range(n_floor):
        py = -bed_w * 0.5 + 0.03 + (pi + 0.5) * plank_w
        objs.append(add_faceted_box(
            f"Wag_FloorPlank_{pi}", wpt((0.0, py, 0.012)),
            (bed_l, plank_w * 0.90, 0.036), wag_rot,
            mat_wood_m if (pi % 2 == 0) else mat_wood_l, bevel=0.003
        ))

    # Flared wooden sideboards (3 horizontal planks each side + vertical ribs/stanchions + iron straps)
    flare_deg = 8.0
    for sy_sign, stag in [(-1.0, "R"), (1.0, "L")]:
        side_rot = wag_rot @ rot_deg(-sy_sign * flare_deg, 0, 0)
        for bi in range(3):
            bz = 0.085 + bi * 0.132
            by = sy_sign * (bed_w * 0.5 + bi * 0.018)
            objs.append(add_faceted_box(
                f"Wag_SidePlank_{stag}_{bi}", wpt((0.0, by, bz)),
                (bed_l, 0.030, 0.116), side_rot,
                mat_wood_m if (bi != 1) else mat_wood_l, bevel=0.004
            ))
        # Top cap rail
        objs.append(add_faceted_box(
            f"Wag_TopRail_{stag}", wpt((0.0, sy_sign * (bed_w * 0.5 + 0.044), wall_h + 0.012)),
            (bed_l + 0.04, 0.056, 0.044), side_rot, mat_wood_d, bevel=0.005
        ))
        # 5 vertical exterior stanchion ribs (proud of sideboards!) + iron bracket bands
        for ri, rx in enumerate([-0.74, -0.37, 0.0, 0.37, 0.74]):
            objs.append(add_faceted_box(
                f"Wag_Rib_{stag}_{ri}", wpt((rx, sy_sign * (bed_w * 0.5 + 0.042), wall_h * 0.52)),
                (0.052, 0.042, wall_h + 0.04), side_rot, mat_wood_d, bevel=0.004
            ))
            if ri in (0, 2, 4):
                objs.append(add_faceted_box(
                    f"Wag_Strap_{stag}_{ri}", wpt((rx, sy_sign * (bed_w * 0.5 + 0.068), wall_h * 0.78)),
                    (0.060, 0.014, 0.095), side_rot, mat_iron, bevel=0.002
                ))

    # Front headboard + raised wooden driver's bench seat
    objs.append(add_faceted_box("Wag_FrontBoard", wpt((bed_l * 0.5 - 0.02, 0.0, wall_h * 0.54)), (0.042, bed_w + 0.04, wall_h + 0.04), wag_rot, mat_wood_m, bevel=0.005))
    objs.append(add_faceted_box("Wag_DriverBench", wpt((bed_l * 0.5 - 0.16, 0.0, wall_h + 0.04)), (0.24, bed_w + 0.08, 0.044), wag_rot, mat_wood_l, bevel=0.005))
    objs.append(add_faceted_box("Wag_FootBoard", wpt((bed_l * 0.5 + 0.11, 0.0, 0.06)), (0.20, bed_w * 0.76, 0.032), wag_rot @ rot_deg(0, -14, 0), mat_wood_d, bevel=0.004))

    # Rear tailgate hinged open/hanging downward so cargo spills out!
    tg_rot = wag_rot @ rot_deg(0, -56, 0)
    objs.append(add_faceted_box("Wag_Tailgate", wpt((-bed_l * 0.5 - 0.14, 0.0, -0.05)), (0.036, bed_w - 0.02, 0.36), tg_rot, mat_wood_m, bevel=0.004))
    for sy in (-0.34, 0.34):
        objs.append(add_faceted_box(f"Wag_TailHinge_{int(sy*100)}", wpt((-bed_l * 0.5 - 0.02, sy, 0.03)), (0.065, 0.034, 0.022), wag_rot, mat_iron, bevel=0.002))

    # 3. Arched Bent-Wood Canvas Hoop Ribs (5 bows rising over wagon bed, H ~ 1.76!)
    hoop_xs = [-0.76, -0.40, -0.04, 0.32, 0.64]
    hoop_h = 0.58       # height above top rail (wall_h) -> total wagon height ~1.76u!
    hoop_w = bed_w * 0.5 + 0.048
    bm_hoops = bmesh.new()
    for hi, hx in enumerate(hoop_xs):
        # Frontmost hoop slightly cracked/snapped at one side for dramatic roadside mishap character!
        pts = []
        n_arc = 15
        for k in range(n_arc):
            t = k / (n_arc - 1)
            if hi == 4 and t < 0.28:
                continue  # snapped front-right lower tip!
            ang = math.pi * t  # 0 = -Y right rail, pi/2 = top arch, pi = +Y left rail
            # Slightly rounded gothic-wagon arch
            ly = -math.cos(ang) * hoop_w
            lz = wall_h + math.sin(ang) * hoop_h + 0.05 * math.sin(ang) ** 2
            pts.append(wpt((hx, ly, lz)))
        loft_tube(bm_hoops, pts, [0.022] * len(pts), segs=6)
    # 3 longitudinal wooden purlin slats tying hoops together
    for ang_deg in (45, 90, 135):
        a = math.radians(ang_deg)
        ly = -math.cos(a) * hoop_w
        lz = wall_h + math.sin(a) * hoop_h + 0.05 * math.sin(a) ** 2
        loft_tube(bm_hoops, [wpt((-0.78, ly, lz)), wpt((0.66 if ang_deg > 60 else 0.36, ly, lz))], [0.015, 0.015], segs=5)
    objs.append(make_bmesh_obj("Wag_CanvasHoops", bm_hoops, mat_hoop, smooth=False))

    # 4. Torn Cream Canvas Tarp Draped Over Rear 60% of the Hoop Ribs (x = -0.80 .. +0.26 with ragged tear!)
    bm_tarp = bmesh.new()
    u_segs = 18  # along X (-0.80 .. ragged front edge)
    v_segs = 20  # over arch (-0.06*pi .. 1.06*pi, draping slightly below top rail!)
    grid = []
    # Ragged tear profile across V so front edge looks genuinely torn/pulled back on the right side!
    for iu in range(u_segs + 1):
        tu = iu / float(u_segs)
        row = []
        for iv in range(v_segs + 1):
            tv = iv / float(v_segs)
            # Front tear edge reaches further forward on left (+Y, tv~1) and rips back on right (-Y, tv~0)
            tear_x = 0.02 + 0.32 * tv + 0.09 * math.sin(tv * 11.0 + 0.7) + 0.05 * math.cos(tv * 19.0)
            lx = -0.80 + (tear_x - (-0.80)) * tu
            # Arch angle wraps cleanly OUTSIDE hoops (+0.032 clearance!)
            ang = -0.10 + (math.pi + 0.20) * tv
            # Natural fabric sag between hoop ribs
            rib_dist = min(abs(lx - hx) for hx in hoop_xs)
            sag = 0.030 * min(1.0, (rib_dist / 0.18) ** 1.4) * math.sin(max(0.0, min(math.pi, ang)))
            # Soft cloth ripple near torn front edge and lower hem
            ripple = 0.018 * math.sin(tv * 14.0 + tu * 5.0) * (0.3 + 0.7 * tu)
            if ang < 0.0:
                ly = -(hoop_w + 0.032) + ripple * 0.5
                lz = wall_h + ang * 0.42
            elif ang > math.pi:
                ly = (hoop_w + 0.032) + ripple * 0.5
                lz = wall_h - (ang - math.pi) * 0.42
            else:
                rad_w = hoop_w + 0.034 - sag * 0.5 + ripple * 0.3
                rad_h = hoop_h + 0.034 - sag + ripple * 0.3
                ly = -math.cos(ang) * rad_w
                lz = wall_h + math.sin(ang) * rad_h + 0.05 * math.sin(ang) ** 2
            row.append(bm_tarp.verts.new(wpt((lx, ly, lz))))
        grid.append(row)

    for iu in range(u_segs):
        for iv in range(v_segs):
            bm_tarp.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))

    tarp_obj = make_bmesh_obj("Wag_CanvasTarp", bm_tarp, mat_canvas, smooth=True)
    solidify_and_apply(tarp_obj, 0.022, offset=1.0, smooth=True)
    objs.append(tarp_obj)

    # Decorative faded merchant stripe band along the rear edge of the tarp (cleanly proud of solidified tarp with ZERO clipping!)
    bm_stripe = bmesh.new()
    s_grid = []
    for lx in (-0.71, -0.58):
        s_row = []
        for iv in range(17):
            ang = math.radians(8.0 + 164.0 * (iv / 16.0))
            ly = -math.cos(ang) * (hoop_w + 0.062)
            lz = wall_h + math.sin(ang) * (hoop_h + 0.062) + 0.05 * math.sin(ang) ** 2
            s_row.append(bm_stripe.verts.new(wpt((lx, ly, lz))))
        s_grid.append(s_row)
    for iv in range(16):
        bm_stripe.faces.new((s_grid[0][iv], s_grid[1][iv], s_grid[1][iv + 1], s_grid[0][iv + 1]))
    stripe_obj = make_bmesh_obj("Wag_TarpStripe", bm_stripe, mat_canvas_trim, smooth=True)
    solidify_and_apply(stripe_obj, 0.008, offset=1.0, smooth=True)
    objs.append(stripe_obj)

    # 5. Spilled Oak Wine Barrels, Burlap Grain Sacks & Splintered Wooden Crate!
    # Barrel 1: Standing tilted inside rear of wagon bed
    objs.extend(build_coopered_barrel(
        "Wag_BarrelIn", wpt((-0.44, 0.14, 0.25)), radius=0.19, height=0.44,
        mat_wood=mat_barrel, mat_iron=mat_iron, rot_mat3=wag_rot @ rot_deg(8, -6, 15)
    ))
    # Barrel 2: Spilled & rolled onto its side on the dirt road behind/beside the rear tailgate!
    objs.extend(build_coopered_barrel(
        "Wag_BarrelSpilled", Vector((-1.04, -0.26, 0.225)), radius=0.195, height=0.45,
        mat_wood=mat_barrel, mat_iron=mat_iron, rot_mat3=rot_deg(88, 6, 38)
    ))

    # Burlap grain sacks: 1 inside wagon bed, 2 tumbled onto the dirt road!
    objs.extend(build_burlap_sack(
        "Wag_SackIn", wpt((0.10, -0.06, 0.02)), (0.34, 0.28, 0.44),
        wag_rot @ rot_deg(12, -16, 22), mat_burlap, mat_rope, seed=105
    ))
    objs.extend(build_burlap_sack(
        "Wag_SackRoad1", Vector((-0.68, -0.58, 0.045)), (0.36, 0.30, 0.46),
        rot_deg(66, -14, 34), mat_burlap, mat_rope, seed=106
    ))
    objs.extend(build_burlap_sack(
        "Wag_SackRoad2", Vector((-0.92, 0.28, 0.048)), (0.34, 0.28, 0.44),
        rot_deg(-12, 18, -42), mat_burlap, mat_rope, seed=107
    ))

    # Splintered wooden crate spilled on the front-right roadside near the broken wheel!
    objs.extend(build_splintered_crate(
        "Wag_CrateSpilled", Vector((0.02, -0.60, 0.042)), (0.40, 0.34, 0.32),
        rot_deg(4, -5, -24), mat_wood_d, mat_wood_l, mat_iron
    ))
    # Stray splintered crate plank lying beside the crate
    objs.append(add_faceted_box(
        "Wag_LoosePlank", Vector((0.34, -0.74, 0.052)), (0.36, 0.078, 0.020),
        rot_deg(2, 3, 28), mat_wood_l, bevel=0.003
    ))

    # 6. Roadside pebbles & grass tufts
    for pi, (px, py, pr) in enumerate([
        (0.94, -0.44, 0.08), (-1.18, 0.04, 0.09), (0.86, 0.56, 0.10), (-0.42, 0.68, 0.08)
    ]):
        objs.append(add_craggy_rock(f"Wag_Stone_{pi}", (px, py, 0.015), (pr * 1.2, pr, pr * 0.72), mat_stone, rot_deg(0, 0, pi * 42), seed=120 + pi, subdivs=1))

    bm_gr = bmesh.new()
    for gi, (gx, gy, gh) in enumerate([
        (-1.14, 0.38, 0.15), (-0.54, 0.68, 0.17), (0.48, 0.66, 0.16),
        (1.06, 0.34, 0.15), (-0.98, -0.58, 0.16), (0.94, -0.56, 0.14),
    ]):
        add_grass_tuft(bm_gr, (gx, gy, 0.028), height=gh, spread=0.10, blades=6, seed=130 + gi)
    objs.append(make_bmesh_obj("Wag_RoadGrass", bm_gr, mat_grass, smooth=False))

    export_terrain_with_stats("terrain_merchant_wagon", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# PIECE 2: terrain_camp_tent (Adventurer Campfire & Travel Tent)
# ---------------------------------------------------------------------------

def build_terrain_camp_tent():
    clear_scene()
    objs = []
    rng = random.Random(202)

    mat_earth = make_pbr_mat("Camp_Earth", "#4c4030", roughness=0.90, mobile_mat_type=0)
    mat_ash = make_pbr_mat("Camp_Ash", "#232120", roughness=0.96, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Camp_Moss", "#48682f", roughness=0.86, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Camp_Grass", "#507332", roughness=0.84, mobile_mat_type=0)
    mat_canvas = make_pbr_mat("Camp_TentCanvas", "#d7c8a2", roughness=0.85, mobile_mat_type=0)
    mat_canvas_in = make_pbr_mat("Camp_TentInner", "#9a8c6c", roughness=0.90, mobile_mat_type=0)
    mat_trim = make_pbr_mat("Camp_TentTrim", "#853427", roughness=0.82, mobile_mat_type=0)
    mat_pole = make_pbr_mat("Camp_WoodPole", "#5d432c", roughness=0.86, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Camp_Rope", "#8a6e48", roughness=0.88, mobile_mat_type=0)
    mat_bedroll = make_pbr_mat("Camp_Bedroll", "#3f5d3a", roughness=0.86, mobile_mat_type=0)
    mat_pillow = make_pbr_mat("Camp_Pillow", "#c99f52", roughness=0.84, mobile_mat_type=0)
    mat_leather = make_pbr_mat("Camp_Leather", "#4a2f1d", roughness=0.72, mobile_mat_type=0)
    mat_stone1 = make_pbr_mat("Camp_Stone1", "#6b6c6a", roughness=0.86, mobile_mat_type=0)
    mat_stone2 = make_pbr_mat("Camp_Stone2", "#555759", roughness=0.88, mobile_mat_type=0)
    mat_char = make_pbr_mat("Camp_CharLog", "#2c221b", roughness=0.92, mobile_mat_type=0)
    mat_log = make_pbr_mat("Camp_SitLog", "#5a412d", roughness=0.88, mobile_mat_type=0)
    mat_split = make_pbr_mat("Camp_SplitWood", "#a88356", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Camp_Iron", "#24272c", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_stew = make_pbr_mat("Camp_Stew", "#8c4a1c", roughness=0.45, coat=0.25, mobile_mat_type=0)
    mat_flame_out = make_pbr_mat(
        "Camp_FlameOrange", "#ff590a", roughness=0.22,
        emission_hex="#ff590a", emission_strength=2.5, mobile_mat_type=3,
    )
    mat_flame_in = make_pbr_mat(
        "Camp_FlameGold", "#ffae19", roughness=0.18,
        emission_hex="#ffae19", emission_strength=3.4, mobile_mat_type=3,
    )
    mat_ember = make_pbr_mat(
        "Camp_Embers", "#e83808", roughness=0.30,
        emission_hex="#e83808", emission_strength=2.8, mobile_mat_type=3,
    )
    mat_flower = make_pbr_mat("Camp_Flower", "#e0bc46", roughness=0.74, mobile_mat_type=0)

    # 1. Earth & grass wilderness clearing pad (~2.8 x 2.4 footprint)
    objs.append(add_ground_turf_pad("Camp_ClearingPad", (0.0, 0.0, 0.0), rx=1.38, ry=1.18, height=0.068, mat=mat_earth, seed=21))
    # Lush grassy clearing borders around tent & log (tucked smoothly inside clearing pad)
    objs.append(add_moss_cap("Camp_GrassRim1", (-0.62, 0.48, 0.044), 0.50, 0.38, 0.028, mat_moss, seed=22, rot_z=15))
    objs.append(add_moss_cap("Camp_GrassRim2", (0.68, 0.40, 0.042), 0.40, 0.34, 0.026, mat_moss, seed=23, rot_z=-20))
    objs.append(add_moss_cap("Camp_GrassRim3", (-0.48, -0.64, 0.042), 0.44, 0.28, 0.026, mat_moss, seed=24, rot_z=10))
    objs.append(add_moss_cap("Camp_GrassRim4", (0.72, -0.56, 0.040), 0.36, 0.26, 0.024, mat_moss, seed=25, rot_z=30))

    # 2. Cozy Pitched Medieval Canvas A-Frame Traveler's Tent (back-left, opening facing campfire!)
    tent_orig = Vector((-0.38, 0.34, 0.055))
    tent_rot = rot_deg(0, 0, -28)  # front opening (-Y local) points toward campfire at (+0.48, -0.34)!
    m_tent = Matrix.Translation(tent_orig) @ tent_rot.to_4x4()

    def tpt(lp):
        return m_tent @ Vector(lp)

    t_w = 1.48   # total base width (local X: -0.74..+0.74)
    t_l = 1.62   # total ridge length (local Y: -0.81..+0.81)
    t_h = 1.62   # ridge height above pad (~1.96 total to crossed scissor-pole tips!)

    # Classic medieval external crossed A-frame scissor-poles at front & back (ZERO pole blocking doorway!)
    bm_poles = bmesh.new()
    for sy_s in (-1.0, 1.0):
        ly = sy_s * (t_l * 0.50 + 0.025)
        for sx_s in (-1.0, 1.0):
            p_foot = tpt((sx_s * (t_w * 0.51), ly, -0.02))
            p_cross = tpt((0.0, ly, t_h + 0.03))
            p_tip = p_cross + (p_cross - p_foot).normalized() * 0.26
            loft_tube(bm_poles, [p_foot, p_cross, p_tip], [0.032, 0.028, 0.020], segs=7)
    # Horizontal ridge pole resting cleanly in the crossed V cradles
    loft_tube(bm_poles, [tpt((0.0, -t_l * 0.50 - 0.16, t_h + 0.02)), tpt((0.0, t_l * 0.50 + 0.16, t_h + 0.02))], [0.030, 0.030], segs=8)
    objs.append(make_bmesh_obj("Camp_TentPoles", bm_poles, mat_pole, smooth=False))
    # Rope lashings binding the crossed front & back scissor poles
    for sy_s, tag in [(-1.0, "Front"), (1.0, "Back")]:
        objs.append(add_faceted_cylinder(
            f"Camp_PoleLashing_{tag}", tpt((0.0, sy_s * (t_l * 0.50 + 0.025), t_h + 0.02)),
            0.056, 0.056, 0.068, tent_rot @ rot_deg(90, 0, 0), mat_rope, segs=10, bevel=0.004, smooth=True
        ))

    # Helper for exact tent canvas surface point (with organic sag)
    def tent_surf(side_s, ty, ts, out_off=0.0):
        ly = -t_l * 0.5 + t_l * ty
        sag = 0.050 * math.sin(ty * math.pi) * math.sin(ts * math.pi)
        lx = side_s * (0.015 + (t_w * 0.5 - 0.015) * ts) - side_s * sag
        lz = t_h * (1.0 - ts) - sag * 0.62
        if ts >= 0.999:
            lz = -0.015
        # Outward surface normal in local XZ
        nx = side_s * t_h
        nz = t_w * 0.5
        nlen = math.hypot(nx, nz)
        return tpt((lx + (nx / nlen) * out_off, ly, lz + (nz / nlen) * out_off))

    # Pitched A-frame canvas shell with gentle organic fabric sag & closed triangular rear wall
    bm_tent = bmesh.new()
    u_len = 12
    v_side = 8
    for side_s in (-1.0, 1.0):
        grid = []
        for iu in range(u_len + 1):
            ty = iu / float(u_len)
            row = [bm_tent.verts.new(tent_surf(side_s, ty, iv / float(v_side))) for iv in range(v_side + 1)]
            grid.append(row)
        for iu in range(u_len):
            for iv in range(v_side):
                if side_s > 0:
                    bm_tent.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))
                else:
                    bm_tent.faces.new((grid[iu][iv], grid[iu][iv + 1], grid[iu + 1][iv + 1], grid[iu + 1][iv]))

    # Closed triangular rear wall at local Y = +t_l*0.5
    v_peak = bm_tent.verts.new(tpt((0.0, t_l * 0.5, t_h)))
    v_bl = bm_tent.verts.new(tpt((-t_w * 0.5, t_l * 0.5, -0.015)))
    v_br = bm_tent.verts.new(tpt((t_w * 0.5, t_l * 0.5, -0.015)))
    v_bm = bm_tent.verts.new(tpt((0.0, t_l * 0.5 + 0.04, t_h * 0.38)))
    bm_tent.faces.new((v_peak, v_bl, v_bm))
    bm_tent.faces.new((v_peak, v_bm, v_br))
    bm_tent.faces.new((v_bl, v_br, v_bm))

    tent_obj = make_bmesh_obj("Camp_TentCanvas", bm_tent, mat_canvas, smooth=True)
    solidify_and_apply(tent_obj, 0.024, offset=1.0, smooth=True)
    objs.append(tent_obj)

    # Decorative burgundy-ochre medieval ridge cap & contoured lower eave trim (hugs sagged canvas 100% flush!)
    objs.append(add_faceted_box(
        "Camp_TentRidgeTrim", tpt((0.0, 0.0, t_h + 0.044)),
        (0.095, t_l + 0.02, 0.042), tent_rot, mat_trim, bevel=0.006
    ))
    bm_trim = bmesh.new()
    for side_s in (-1.0, 1.0):
        t_rows = []
        for ts_val in (0.81, 0.94):
            t_rows.append([bm_trim.verts.new(tent_surf(side_s, iu / float(u_len), ts_val, out_off=0.028)) for iu in range(u_len + 1)])
        for iu in range(u_len):
            if side_s > 0:
                bm_trim.faces.new((t_rows[0][iu], t_rows[0][iu + 1], t_rows[1][iu + 1], t_rows[1][iu]))
            else:
                bm_trim.faces.new((t_rows[0][iu], t_rows[1][iu], t_rows[1][iu + 1], t_rows[0][iu + 1]))
    trim_obj = make_bmesh_obj("Camp_TentEaveTrim", bm_trim, mat_trim, smooth=True)
    solidify_and_apply(trim_obj, 0.008, offset=1.0, smooth=True)
    objs.append(trim_obj)

    # Tied-back sculpted front entrance flaps (pulled outward & pleated on both sides of the wide open A-arch!)
    for side_s, tag in [(-1.0, "L"), (1.0, "R")]:
        bm_fl = bmesh.new()
        p_top = tpt((side_s * 0.04, -t_l * 0.50 - 0.01, t_h - 0.04))
        p_out_mid = tpt((side_s * (t_w * 0.43), -t_l * 0.50 - 0.03, t_h * 0.42))
        p_in_mid = tpt((side_s * (t_w * 0.30), -t_l * 0.50 - 0.08, t_h * 0.44))
        p_out_bot = tpt((side_s * (t_w * 0.53), -t_l * 0.50 - 0.02, 0.0))
        p_in_bot = tpt((side_s * (t_w * 0.38), -t_l * 0.50 - 0.08, 0.01))
        vs = [bm_fl.verts.new(p) for p in (p_top, p_out_mid, p_in_mid, p_out_bot, p_in_bot)]
        bm_fl.faces.new((vs[0], vs[1], vs[2]))
        bm_fl.faces.new((vs[1], vs[3], vs[4], vs[2]))
        flap_obj = make_bmesh_obj(f"Camp_TentFlap_{tag}", bm_fl, mat_canvas, smooth=True)
        solidify_and_apply(flap_obj, 0.022, offset=1.0, smooth=True)
        objs.append(flap_obj)
        objs.append(add_faceted_cylinder(
            f"Camp_FlapTie_{tag}", p_in_mid.lerp(p_out_mid, 0.5),
            0.052, 0.052, 0.026, tent_rot @ rot_deg(0, side_s * 35, 0), mat_rope, segs=8, bevel=0.002, smooth=True
        ))

    # Taut angled side guy-ropes & wooden tent pegs cleanly anchored in the ground!
    bm_ropes = bmesh.new()
    for sx, sy in [(-1.0, -0.44), (-1.0, 0.44), (1.0, -0.44), (1.0, 0.44)]:
        p_top = tpt((sx * t_w * 0.40, sy * t_l, t_h * 0.24))
        p_peg = tpt((sx * (t_w * 0.5 + 0.26), sy * t_l, -0.02))
        loft_tube(bm_ropes, [p_top, p_peg + Vector((0, 0, 0.06))], [0.008, 0.008], segs=5)
        objs.append(add_faceted_cylinder(
            f"Camp_Peg_{int(sx*10)}_{int(sy*100)}", p_peg + Vector((0, 0, 0.06)),
            0.018, 0.014, 0.14, tent_rot @ rot_deg(0, -sx * 24, 0), mat_pole, segs=6, bevel=0.002, smooth=False
        ))
    objs.append(make_bmesh_obj("Camp_GuyRopes", bm_ropes, mat_rope, smooth=True))

    # 3. Cozy Interior Ground Cloth, Rolled Wool Bedroll & Camp Pack Visible Through Open Front!
    objs.append(add_faceted_box(
        "Camp_GroundMat", tpt((0.0, 0.02, 0.018)), (t_w * 0.72, t_l * 0.76, 0.030),
        tent_rot, mat_canvas_in, bevel=0.006
    ))
    # Rolled wool bedroll sitting prominently near the open entrance!
    bed_rot = tent_rot @ rot_deg(0, 90, 12)
    bed_c = tpt((-0.06, -0.18, 0.135))
    objs.append(add_faceted_cylinder(
        "Camp_Bedroll", bed_c, 0.125, 0.125, 0.66, bed_rot, mat_bedroll, segs=14, bevel=0.012, smooth=True
    ))
    # Twin leather straps cinching the bedroll (cleanly proud!)
    for d_off in (-0.18, 0.18):
        sp = bed_c + (bed_rot @ Vector((0, 0, d_off)))
        objs.append(add_faceted_cylinder(
            f"Camp_BedStrap_{int(d_off*100)}", sp, 0.134, 0.134, 0.032, bed_rot, mat_leather, segs=14, bevel=0.003, smooth=True
        ))
    # Plump ochre travel pillow/blanket fold tucked behind bedroll
    objs.append(add_sphere_part(
        "Camp_Pillow", tpt((0.10, 0.18, 0.125)), 0.18, mat_pillow, segs=12, rings=8, scale_vec=(1.25, 0.95, 0.56)
    ))

    # 4. Stone-Ringed Crackling Campfire (front-right clearing at (0.50, -0.34))
    fc = Vector((0.50, -0.34, 0.055))
    # Dark ash & ember hearth bed
    objs.append(add_faceted_cylinder(
        "Camp_AshBed", fc + Vector((0, 0, 0.015)), 0.36, 0.30, 0.045, None, mat_ash, segs=16, bevel=0.006, smooth=True
    ))
    # Ring of 11 craggy hearth stones framing the fire pit
    n_ring = 11
    for si in range(n_ring):
        a = (2.0 * math.pi * si / n_ring) + rng.uniform(-0.10, 0.10)
        dist = rng.uniform(0.36, 0.42)
        sx = fc.x + math.cos(a) * dist
        sy = fc.y + math.sin(a) * dist
        smat = mat_stone1 if (si % 2 == 0) else mat_stone2
        objs.append(add_craggy_rock(
            f"Camp_FireStone_{si}", (sx, sy, 0.025),
            (rng.uniform(0.095, 0.130), rng.uniform(0.085, 0.115), rng.uniform(0.11, 0.16)),
            smat, rot_deg(0, 0, math.degrees(a) + rng.uniform(-25, 25)), seed=240 + si, subdivs=1
        ))

    # Crossed charred firewood logs stacked teepee-style inside the fire ring
    bm_logs = bmesh.new()
    for li in range(5):
        a = (2.0 * math.pi * li / 5.0) + 0.3
        d = Vector((math.cos(a), math.sin(a), 0.0))
        p_out = fc + d * 0.28 + Vector((0, 0, 0.045))
        p_in = fc - d * 0.08 + Vector((0, 0, 0.19 + rng.uniform(-0.02, 0.03)))
        loft_tube(bm_logs, [p_out, p_out.lerp(p_in, 0.5), p_in], [0.042, 0.038, 0.032], segs=7)
    objs.append(make_bmesh_obj("Camp_FireLogs", bm_logs, mat_char, smooth=False))

    # Glowing hot ember coals nestled among the ash & log bases
    bm_emb = bmesh.new()
    for ei in range(10):
        ea = rng.uniform(0, 6.28)
        er = rng.uniform(0.04, 0.22)
        sub = bmesh.new()
        bmesh.ops.create_icosphere(sub, subdivisions=1, radius=rng.uniform(0.034, 0.058))
        bmesh.ops.transform(sub, matrix=Matrix.Translation(fc + Vector((math.cos(ea) * er, math.sin(ea) * er, 0.055))), verts=sub.verts)
        vmap = [bm_emb.verts.new(v.co) for v in sub.verts]
        for f in sub.faces:
            bm_emb.faces.new([vmap[v.index] for v in f.verts])
        sub.free()
    objs.append(make_bmesh_obj("Camp_EmberCoals", bm_emb, mat_ember, smooth=False))

    # Sculpted sinuous multi-tongued crackling orange-gold flames!
    def add_flame_tongue(bm, base_pt, height, rad, lean_xy, twist, segs=6):
        pts = [
            base_pt,
            base_pt + Vector((lean_xy[0] * 0.25, lean_xy[1] * 0.25, height * 0.34)),
            base_pt + Vector((lean_xy[0] * 0.72 + math.sin(twist) * 0.03, lean_xy[1] * 0.72 + math.cos(twist) * 0.03, height * 0.70)),
            base_pt + Vector((lean_xy[0], lean_xy[1], height)),
        ]
        loft_tube(bm, pts, [rad * 0.85, rad, rad * 0.56, 0.006], segs=segs)

    bm_fo = bmesh.new()
    for fi, (dx, dy, fh, fr, lx, ly) in enumerate([
        ( 0.00,  0.00, 0.42, 0.088,  0.02,  0.02),
        ( 0.09, -0.04, 0.34, 0.062,  0.07, -0.04),
        (-0.08,  0.05, 0.33, 0.060, -0.06,  0.05),
        ( 0.03,  0.09, 0.30, 0.054,  0.02,  0.06),
        (-0.07, -0.07, 0.28, 0.052, -0.05, -0.05),
        ( 0.10,  0.04, 0.24, 0.044,  0.07,  0.03),
    ]):
        add_flame_tongue(bm_fo, fc + Vector((dx, dy, 0.08)), fh, fr, (lx, ly), fi * 1.3)
    objs.append(make_bmesh_obj("Camp_FlamesOuter", bm_fo, mat_flame_out, smooth=True))

    bm_fi = bmesh.new()
    for fi, (dx, dy, fh, fr, lx, ly) in enumerate([
        ( 0.00,  0.00, 0.28, 0.056,  0.02,  0.01),
        ( 0.04, -0.03, 0.21, 0.040,  0.03, -0.02),
        (-0.04,  0.03, 0.22, 0.040, -0.03,  0.03),
    ]):
        add_flame_tongue(bm_fi, fc + Vector((dx, dy, 0.095)), fh, fr, (lx, ly), fi * 2.1)
    objs.append(make_bmesh_obj("Camp_FlamesInner", bm_fi, mat_flame_in, smooth=True))

    # 5. Forged-Iron Tripod Suspending a Bubbling Black Stew Kettle Over the Campfire!
    apex = fc + Vector((0.0, 0.0, 1.16))
    bm_tri = bmesh.new()
    for ti in range(3):
        a = math.radians(30 + ti * 120)
        foot = fc + Vector((math.cos(a) * 0.56, math.sin(a) * 0.56, -0.02))
        tip = apex + (apex - foot).normalized() * 0.14
        loft_tube(bm_tri, [foot, apex, tip], [0.019, 0.017, 0.014], segs=6)
    # Iron ring & hanging chain links descending to kettle bail
    chain_top = apex + Vector((0, 0, -0.04))
    chain_bot = fc + Vector((0, 0, 0.72))
    loft_tube(bm_tri, [chain_top, chain_bot], [0.011, 0.011], segs=6)
    objs.append(make_bmesh_obj("Camp_IronTripod", bm_tri, mat_iron, smooth=True))

    # Forged apex collar ring & chain beads
    objs.append(add_faceted_cylinder(
        "Camp_TripodRing", apex + Vector((0, 0, -0.02)), 0.048, 0.048, 0.038, None, mat_iron, segs=10, bevel=0.004, smooth=True
    ))
    for ci in range(4):
        cz = chain_bot.z + (chain_top.z - chain_bot.z) * ((ci + 0.5) / 4.0)
        objs.append(add_faceted_box(
            f"Camp_ChainLink_{ci}", Vector((fc.x, fc.y, cz)), (0.034, 0.022, 0.056),
            rot_deg(0, 0, 90 * (ci % 2)), mat_iron, bevel=0.004
        ))

    # Cast-iron bubbling black stew kettle (bottom sits cleanly at Z ~ fc.z + 0.34, kissing flame tips!)
    k_c = fc + Vector((0.0, 0.0, 0.50))
    bm_ket = bmesh.new()
    k_segs = 18
    k_prof = [
        (-0.145, 0.060),
        (-0.120, 0.145),
        (-0.040, 0.195),
        ( 0.045, 0.185),
        ( 0.110, 0.155),
        ( 0.140, 0.172),  # flared kettle lip
        ( 0.140, 0.148),
        ( 0.095, 0.138),  # inner stew lip
    ]
    kv_rings = []
    for dz, kr in k_prof:
        kv_rings.append([bm_ket.verts.new(k_c + Vector((math.cos(2*math.pi*k/k_segs)*kr, math.sin(2*math.pi*k/k_segs)*kr, dz))) for k in range(k_segs)])
    for ri in range(len(kv_rings) - 1):
        ra, rb = kv_rings[ri], kv_rings[ri + 1]
        for k in range(k_segs):
            nk = (k + 1) % k_segs
            bm_ket.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_ket.faces.new(list(reversed(kv_rings[0])))
    bm_ket.faces.new(kv_rings[-1])
    objs.append(make_bmesh_obj("Camp_StewKettle", bm_ket, mat_iron, smooth=True))

    # Arched kettle bail handle connecting kettle ears up to chain_bot
    bm_bail = bmesh.new()
    bail_pts = []
    for k in range(11):
        a = math.pi * k / 10.0
        bail_pts.append(k_c + Vector((math.cos(a) * 0.175, 0.0, 0.115 + math.sin(a) * 0.125)))
    loft_tube(bm_bail, bail_pts, [0.011] * len(bail_pts), segs=6)
    objs.append(make_bmesh_obj("Camp_KettleBail", bm_bail, mat_iron, smooth=True))

    # Bubbling hearty stew surface inside kettle!
    objs.append(add_faceted_cylinder(
        "Camp_StewSurface", k_c + Vector((0, 0, 0.102)), 0.144, 0.144, 0.020, None, mat_stew, segs=14, bevel=0.002, smooth=True
    ))
    for bi, (bx, by, br) in enumerate([(0.04, 0.03, 0.028), (-0.05, 0.02, 0.024), (0.01, -0.05, 0.022), (-0.02, 0.06, 0.018)]):
        objs.append(add_sphere_part(f"Camp_StewBubble_{bi}", k_c + Vector((bx, by, 0.114)), br, mat_stew, segs=8, rings=6, scale_vec=(1.0, 1.0, 0.65)))

    # 6. Chopped Firewood Stack & Chopping Stump with Camp Hatchet (right-back edge at (0.82, 0.42))
    fw_orig = Vector((0.84, 0.42, 0.052))
    fw_rot = rot_deg(0, 0, 26)
    m_fw = Matrix.Translation(fw_orig) @ fw_rot.to_4x4()
    # Two cross-rails keeping firewood off damp ground
    for rx in (-0.14, 0.14):
        objs.append(add_faceted_box(f"Camp_WoodRack_{int(rx*100)}", m_fw @ Vector((rx, 0.0, 0.022)), (0.042, 0.48, 0.040), fw_rot, mat_pole, bevel=0.004))
    # Stacked split firewood billets (3 rows tapering 5 -> 4 -> 3)
    row_specs = [(0.068, 5), (0.132, 4), (0.194, 3)]
    for ri, (rz, cnt) in enumerate(row_specs):
        for bi in range(cnt):
            ly = (bi - (cnt - 1) * 0.5) * 0.088 + rng.uniform(-0.006, 0.006)
            lx = rng.uniform(-0.02, 0.02)
            objs.append(add_faceted_cylinder(
                f"Camp_Firewood_{ri}_{bi}", m_fw @ Vector((lx, ly, rz)),
                0.040, 0.038, 0.40 + rng.uniform(-0.03, 0.03),
                fw_rot @ rot_deg(0, 90, rng.uniform(-3, 3)),
                mat_log if ((ri + bi) % 2 == 0) else mat_split, segs=7, bevel=0.004, smooth=False
            ))

    # Chopping stump beside the firewood stack + small forged camp hatchet wedged cleanly into top!
    stump_c = Vector((0.96, -0.02, 0.045))
    objs.append(add_faceted_cylinder("Camp_ChopStump", stump_c + Vector((0, 0, 0.14)), 0.145, 0.125, 0.28, None, mat_log, segs=10, bevel=0.008, smooth=False))
    objs.append(add_faceted_cylinder("Camp_ChopTop", stump_c + Vector((0, 0, 0.282)), 0.118, 0.118, 0.012, None, mat_split, segs=10, bevel=0.002, smooth=False))
    # Camp hatchet blade & handle wedged into stump
    ax_rot = rot_deg(18, -28, 35)
    ax_p = stump_c + Vector((0.0, 0.0, 0.30))
    objs.append(add_faceted_box("Camp_HatchetBlade", ax_p + Vector((0, 0, 0.025)), (0.11, 0.024, 0.085), ax_rot, mat_iron, bevel=0.004))
    objs.append(add_faceted_cylinder("Camp_HatchetHaft", ax_p + (ax_rot @ Vector((-0.02, 0, 0.18))), 0.018, 0.015, 0.34, ax_rot, mat_pole, segs=7, bevel=0.003, smooth=True))

    # 7. Mossy Sitting Log facing the campfire (front-left at (-0.28, -0.74))
    bm_sit = bmesh.new()
    sit_pts = [
        Vector((-0.78, -0.62, 0.165)),
        Vector((-0.44, -0.74, 0.175)),
        Vector((-0.08, -0.80, 0.170)),
        Vector(( 0.22, -0.84, 0.158)),
    ]
    loft_tube(bm_sit, sit_pts, [0.152, 0.158, 0.148, 0.132], segs=10)
    objs.append(make_bmesh_obj("Camp_SittingLog", bm_sit, mat_log, smooth=False))
    # Light wood cut-end disks cleanly proud of log ends
    objs.append(add_faceted_cylinder("Camp_LogEndL", Vector((-0.79, -0.615, 0.165)), 0.128, 0.128, 0.016, rot_deg(0, 90, -18), mat_split, segs=10, bevel=0.002, smooth=False))
    objs.append(add_faceted_cylinder("Camp_LogEndR", Vector((0.23, -0.842, 0.158)), 0.112, 0.112, 0.016, rot_deg(0, 90, -8), mat_split, segs=10, bevel=0.002, smooth=False))
    # Moss cushions draping the sitting log
    objs.append(add_moss_cap("Camp_LogMoss1", (-0.54, -0.71, 0.305), 0.22, 0.11, 0.045, mat_moss, seed=271, rot_z=-18))
    objs.append(add_moss_cap("Camp_LogMoss2", (0.04, -0.82, 0.295), 0.18, 0.095, 0.040, mat_moss, seed=272, rot_z=-10))
    # Small camp travel satchel leaning against the sitting log!
    objs.append(add_faceted_box("Camp_Satchel", Vector((-0.62, -0.44, 0.16)), (0.24, 0.14, 0.24), rot_deg(12, 0, -24), mat_leather, bevel=0.018))
    objs.append(add_faceted_box("Camp_SatchelFlap", Vector((-0.61, -0.49, 0.21)), (0.22, 0.05, 0.14), rot_deg(16, 0, -24), mat_pillow, bevel=0.008))

    # 8. Clearing grass tufts & wildflowers
    bm_gr = bmesh.new()
    for gi, (gx, gy, gh) in enumerate([
        (-1.08, -0.34, 0.18), (-0.86, 0.78, 0.17), (0.34, 0.94, 0.16),
        (1.08, 0.62, 0.17), (1.06, -0.48, 0.16), (0.46, -0.96, 0.15), (-0.64, -0.96, 0.16),
    ]):
        add_grass_tuft(bm_gr, (gx, gy, 0.032), height=gh, spread=0.11, blades=7, seed=280 + gi)
    objs.append(make_bmesh_obj("Camp_GrassTufts", bm_gr, mat_grass, smooth=False))

    bm_fl = bmesh.new()
    add_wildflower_blobs(bm_fl, [(-1.05, -0.32, 0.16), (1.04, 0.58, 0.15), (0.44, -0.94, 0.14), (-0.84, 0.75, 0.16)], radius=0.024)
    objs.append(make_bmesh_obj("Camp_Wildflowers", bm_fl, mat_flower, smooth=False))

    export_terrain_with_stats("terrain_camp_tent", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# PIECE 3: terrain_hay_cart (Pyrenean Harvest Hay-Wain & Scarecrow)
# ---------------------------------------------------------------------------

def build_hay_bale(prefix, center, dims, rot_mat3, mat_hay, mat_hay_hi, mat_rope, seed=1):
    """Chunky rustic twine-bound golden straw hay bale with sculpted ragged end tufts."""
    rng = random.Random(seed)
    objs = []
    w, d, h = dims
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    m4 = Matrix.Translation(c) @ rm.to_4x4()

    # Slightly organic beveled rectangular bale body
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=2, use_grid_fill=True)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in bm.verts:
        p = v.co.copy()
        # Slight pillowy bulge + straw-layer waviness + pinched twine grooves at x = +-0.26
        pinch = 1.0 - 0.08 * (math.exp(-((p.x - 0.24) / 0.07) ** 2) + math.exp(-((p.x + 0.24) / 0.07) ** 2))
        wave = 1.0 + 0.055 * math.sin(p.y * 9.0 + p1) * math.cos(p.z * 9.0 + p2)
        p.x *= w * (1.0 + 0.04 * math.sin(p.z * 7.0 + p1))
        p.y *= d * pinch * wave
        p.z *= h * pinch * wave
        v.co = m4 @ p
    objs.append(make_bmesh_obj(f"{prefix}_Body", bm, mat_hay, smooth=False))

    # 2 binding twine loops cinched cleanly around bale at x = +-0.24*w
    bm_tw = bmesh.new()
    for sx in (-0.24 * w, 0.24 * w):
        hw = d * 0.505
        hh = h * 0.505
        pts = [
            m4 @ Vector((sx, -hw, -hh)),
            m4 @ Vector((sx,  hw, -hh)),
            m4 @ Vector((sx,  hw,  hh)),
            m4 @ Vector((sx, -hw,  hh)),
            m4 @ Vector((sx, -hw, -hh)),
        ]
        loft_tube(bm_tw, pts, [0.010] * len(pts), segs=5, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj(f"{prefix}_Twine", bm_tw, mat_rope, smooth=True))

    # Stray protruding golden straw tufts bursting from bale ends
    bm_st = bmesh.new()
    for sx in (-1.0, 1.0):
        for ti in range(5):
            ly = rng.uniform(-d * 0.36, d * 0.36)
            lz = rng.uniform(-h * 0.34, h * 0.34)
            p0 = m4 @ Vector((sx * w * 0.46, ly, lz))
            p1 = m4 @ Vector((sx * (w * 0.56 + rng.uniform(0.02, 0.06)), ly + rng.uniform(-0.04, 0.04), lz + rng.uniform(-0.04, 0.05)))
            loft_tube(bm_st, [p0, p1], [0.016, 0.005], segs=4)
    objs.append(make_bmesh_obj(f"{prefix}_Wisps", bm_st, mat_hay_hi, smooth=False))
    return objs


def build_terrain_hay_cart():
    clear_scene()
    objs = []
    rng = random.Random(303)

    mat_earth = make_pbr_mat("Hay_Earth", "#5d4c34", roughness=0.90, mobile_mat_type=0)
    mat_soil = make_pbr_mat("Hay_FarmSoil", "#6e583b", roughness=0.92, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Hay_DryGrass", "#7c7a36", roughness=0.84, mobile_mat_type=0)
    mat_wood_d = make_pbr_mat("Hay_WoodDark", "#4f3926", roughness=0.88, mobile_mat_type=0)
    mat_wood_m = make_pbr_mat("Hay_WoodMid", "#6b4f35", roughness=0.86, mobile_mat_type=0)
    mat_wood_l = make_pbr_mat("Hay_WoodLight", "#826444", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Hay_Iron", "#2b2f36", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_hay = make_pbr_mat("Hay_Golden", "#cfa142", roughness=0.84, mobile_mat_type=0)
    mat_hay_hi = make_pbr_mat("Hay_GoldenHi", "#e0b756", roughness=0.82, mobile_mat_type=0)
    mat_hay_d = make_pbr_mat("Hay_GoldenDark", "#b68831", roughness=0.86, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Hay_Rope", "#785c3a", roughness=0.88, mobile_mat_type=0)
    mat_burlap = make_pbr_mat("Hay_Burlap", "#d1b788", roughness=0.86, mobile_mat_type=0)
    mat_tunic = make_pbr_mat("Hay_Tunic", "#6a4731", roughness=0.88, mobile_mat_type=0)
    mat_patch = make_pbr_mat("Hay_Patch", "#8a422b", roughness=0.86, mobile_mat_type=0)
    mat_hat = make_pbr_mat("Hay_StrawHat", "#d4a84a", roughness=0.82, mobile_mat_type=0)
    mat_hatband = make_pbr_mat("Hay_HatBand", "#3b281c", roughness=0.84, mobile_mat_type=0)
    mat_stitch = make_pbr_mat("Hay_Stitch", "#1e1a18", roughness=0.88, mobile_mat_type=0)

    # 1. Golden-earth farmland base patch (~2.6 x 1.8 footprint, extending cleanly under front shafts!)
    objs.append(add_ground_turf_pad("Hay_FarmPad", (-0.08, 0.0, 0.0), rx=1.34, ry=0.88, height=0.062, mat=mat_earth, seed=31))
    objs.append(add_ground_turf_pad("Hay_TilledPatch", (-0.16, -0.04, 0.022), rx=1.14, ry=0.64, height=0.044, mat=mat_soil, seed=32))

    # 2. 2-Wheeled Wooden Rustic Harvest Cart Resting Forward on Its Shafts!
    # Cart positioned on left-center at (-0.12, -0.08), tilted nose-down (~15 deg) so front shafts rest firmly on soil!
    cart_rot = rot_deg(0, -15.5, -10.0)
    w_rad = 0.44
    axle_world = Vector((-0.12, -0.08, w_rad + 0.030))
    cart_orig = axle_world - (cart_rot @ Vector((0.0, 0.0, -0.10)))
    m_cart = Matrix.Translation(cart_orig) @ cart_rot.to_4x4()

    def cpt(lp):
        return m_cart @ Vector(lp)

    # Heavy wooden axle & two large iron-rimmed spoked harvest wheels
    objs.append(add_faceted_box("Hay_Axle", cpt((0.0, 0.0, -0.10)), (0.092, 1.12, 0.092), cart_rot, mat_wood_d, bevel=0.008))
    objs.extend(build_spoked_wheel("Hay_WheelL", cpt((0.0,  0.54, -0.10)), w_rad, 0.070, cart_rot, mat_wood_m, mat_iron, n_spokes=8))
    objs.extend(build_spoked_wheel("Hay_WheelR", cpt((0.0, -0.54, -0.10)), w_rad, 0.070, cart_rot @ rot_deg(0, 0, 180), mat_wood_m, mat_iron, n_spokes=8))

    # Cart undercarriage & twin long front draft shafts extending toward -X and resting solidly on the earth!
    bed_l = 1.24  # local X: -0.62 .. +0.62
    bed_w = 0.84  # local Y: -0.42 .. +0.42
    for sy in (-0.30, 0.30):
        # Continuous chassis beam extending out to x = -1.26 so front tips touch Z ~ 0.065!
        objs.append(add_faceted_box(
            f"Hay_ShaftBeam_{int(sy*100)}", cpt((-0.34, sy, -0.03)),
            (1.94, 0.068, 0.072), cart_rot, mat_wood_d, bevel=0.006
        ))
    # Front crossbar linking the two shafts
    objs.append(add_faceted_box("Hay_ShaftCross", cpt((-0.94, 0.0, -0.025)), (0.062, 0.68, 0.052), cart_rot, mat_wood_m, bevel=0.005))

    # Planked rustic cart floor
    for pi in range(6):
        py = -bed_w * 0.5 + 0.04 + (pi + 0.5) * ((bed_w - 0.08) / 6.0)
        objs.append(add_faceted_box(
            f"Hay_FloorPlank_{pi}", cpt((0.0, py, 0.022)),
            (bed_l, 0.118, 0.034), cart_rot, mat_wood_m if (pi % 2 == 0) else mat_wood_l, bevel=0.003
        ))

    # Flared slatted Pyrenean harvest-wain ladder sides (raves) on left, right, front & rear!
    rave_h = 0.44
    for sy_s, stag in [(-1.0, "R"), (1.0, "L")]:
        s_rot = cart_rot @ rot_deg(-sy_s * 12.0, 0, 0)
        # 2 horizontal ladder rails
        for rz in (0.19, 0.42):
            objs.append(add_faceted_box(
                f"Hay_SideRail_{stag}_{int(rz*100)}", cpt((0.0, sy_s * (bed_w * 0.5 + rz * 0.16), rz)),
                (bed_l + 0.08, 0.040, 0.058), s_rot, mat_wood_m, bevel=0.004
            ))
        # 5 vertical stanchion rungs
        for si, sx in enumerate([-0.56, -0.28, 0.0, 0.28, 0.56]):
            objs.append(add_faceted_box(
                f"Hay_SidePost_{stag}_{si}", cpt((sx, sy_s * (bed_w * 0.5 + 0.04), rave_h * 0.54)),
                (0.046, 0.044, rave_h + 0.06), s_rot, mat_wood_d, bevel=0.004
            ))
    # Front & back end ladder bars
    for sx_s, tag in [(-1.0, "Front"), (1.0, "Rear")]:
        for rz in (0.18, 0.39):
            objs.append(add_faceted_box(
                f"Hay_EndRail_{tag}_{int(rz*100)}", cpt((sx_s * (bed_l * 0.5 + 0.02), 0.0, rz)),
                (0.040, bed_w + 0.10, 0.056), cart_rot, mat_wood_m, bevel=0.004
            ))

    # 3. Piled High with Warm Golden-Straw Hay Bales + Sculpted Straw Tufts (unmistakably stacked golden hay!)
    # 4 chunky rectangular twine-bound bales stacked in a cozy pyramid inside & over the cart raves!
    objs.extend(build_hay_bale("Hay_Bale1", cpt((-0.26, -0.04, 0.24)), (0.66, 0.50, 0.36), cart_rot @ rot_deg(0, 0, 5), mat_hay, mat_hay_hi, mat_rope, seed=311))
    objs.extend(build_hay_bale("Hay_Bale2", cpt(( 0.30,  0.04, 0.25)), (0.62, 0.52, 0.36), cart_rot @ rot_deg(2, -4, -6), mat_hay_d, mat_hay, mat_rope, seed=312))
    objs.extend(build_hay_bale("Hay_Bale3", cpt((-0.12,  0.06, 0.56)), (0.68, 0.48, 0.34), cart_rot @ rot_deg(-5, 6, 12), mat_hay_hi, mat_hay, mat_rope, seed=313))
    objs.extend(build_hay_bale("Hay_Bale4", cpt(( 0.24, -0.08, 0.57)), (0.58, 0.46, 0.32), cart_rot @ rot_deg(6, -8, -14), mat_hay, mat_hay_hi, mat_rope, seed=314))
    objs.extend(build_hay_bale("Hay_BaleTop", cpt((0.02,  0.00, 0.85)), (0.62, 0.44, 0.30), cart_rot @ rot_deg(-3, 5, 18), mat_hay_hi, mat_hay, mat_rope, seed=315))

    # Crisp fan-shaped golden straw sheaves & loose wisps spilling out between bales & over cart rails!
    bm_straw_load = bmesh.new()
    for si in range(34):
        sx = rng.uniform(-0.48, 0.48)
        sy = rng.uniform(-0.36, 0.36)
        sz = rng.uniform(0.38, 0.94)
        out_dir = Vector((sx * 1.1, sy * 1.4, rng.uniform(-0.25, 0.45))).normalized()
        p0 = cpt((sx * 0.72, sy * 0.72, sz))
        p1 = cpt((sx * 0.72 + out_dir.x * 0.16, sy * 0.72 + out_dir.y * 0.16, sz + out_dir.z * 0.14))
        p2 = cpt((sx * 0.72 + out_dir.x * 0.28, sy * 0.72 + out_dir.y * 0.28, sz + out_dir.z * 0.18 - 0.05))
        loft_tube(bm_straw_load, [p0, p1, p2], [0.032, 0.024, 0.006], segs=5)
    objs.append(make_bmesh_obj("Hay_LooseStrawTufts", bm_straw_load, mat_hay_hi, smooth=False))

    # Extra tied golden hay bale resting on the ground beside the cart rear-right!
    objs.extend(build_hay_bale("Hay_GroundBale", Vector((0.46, -0.44, 0.21)), (0.56, 0.40, 0.32), rot_deg(0, 0, -24), mat_hay, mat_hay_hi, mat_rope, seed=318))

    # 4. Iron-Tined Pitchfork Stuck Jauntily Into the Top Hay Bale (ferrule & 3 iron tines clearly visible!)
    pf_base = cpt((0.18, -0.14, 1.04))  # socket sits proudly above top bale so curved iron shoulder & tines plunge into hay!
    pf_rot = rot_deg(-28, 30, -18)
    m_pf = Matrix.Translation(pf_base) @ pf_rot.to_4x4()
    # Turned ash handle rising upward from hay (keeps overall asset H ~2.18u!)
    objs.append(add_faceted_cylinder(
        "Hay_PitchforkHaft", m_pf @ Vector((0, 0, 0.44)), 0.023, 0.019, 0.78, pf_rot, mat_wood_l, segs=8, bevel=0.004, smooth=True
    ))
    # Forged-iron socket ferrule & prominent curved 3-tine fork head!
    objs.append(add_faceted_cylinder(
        "Hay_PitchforkFerrule", m_pf @ Vector((0, 0, 0.05)), 0.029, 0.025, 0.12, pf_rot, mat_iron, segs=8, bevel=0.002, smooth=True
    ))
    bm_pf = bmesh.new()
    loft_tube(bm_pf, [
        m_pf @ Vector((-0.145, 0.01, -0.04)),
        m_pf @ Vector((0.0, 0.0, 0.02)),
        m_pf @ Vector((0.145, 0.01, -0.04)),
    ], [0.015, 0.019, 0.015], segs=6)
    for tx in (-0.140, 0.0, 0.140):
        loft_tube(bm_pf, [
            m_pf @ Vector((tx, 0.01 if tx != 0 else 0.0, -0.02 if tx != 0 else 0.01)),
            m_pf @ Vector((tx, 0.040, -0.18)),
            m_pf @ Vector((tx * 0.96, 0.065, -0.34)),
        ], [0.015, 0.012, 0.005], segs=6)
    objs.append(make_bmesh_obj("Hay_PitchforkTines", bm_pf, mat_iron, smooth=True))

    # 5. Short Section of Rustic Split-Rail Pasture Fence along Back-Right Edge
    fp_pts = [Vector((-0.34, 0.66, 0.0)), Vector((0.36, 0.68, 0.0)), Vector((1.02, 0.50, 0.0))]
    for pi, fp in enumerate(fp_pts):
        objs.append(add_faceted_box(
            f"Hay_FencePost_{pi}", fp + Vector((0, 0, 0.38)), (0.095, 0.095, 0.78),
            rot_deg(rng.uniform(-3, 3), rng.uniform(-3, 3), pi * 14 - 8), mat_wood_d, bevel=0.009
        ))
    for si in range(2):
        p0, p1 = fp_pts[si], fp_pts[si + 1]
        fv = p1 - p0
        fyaw = math.degrees(math.atan2(fv.y, fv.x))
        fmid = (p0 + p1) * 0.5
        for ri, rz in enumerate([0.27, 0.55]):
            objs.append(add_faceted_box(
                f"Hay_FenceRail_{si}_{ri}", fmid + Vector((0, -0.042, rz)),
                (fv.length + 0.14, 0.042, 0.072), rot_deg(0, rng.uniform(-2.5, 2.5), fyaw), mat_wood_m, bevel=0.006
            ))

    # 6. Charming Tilted Medieval Burlap-Headed Straw Scarecrow (right side at (0.86, 0.08), height ~2.08!)
    sc_base = Vector((0.86, 0.08, 0.03))
    sc_rot = rot_deg(5.0, -6.5, -10.0)  # charming jaunty tilt facing sunlit road/viewer!
    m_sc = Matrix.Translation(sc_base) @ sc_rot.to_4x4()

    def spt(lp):
        return m_sc @ Vector(lp)

    # Central weathered oak stake driven into the soil + horizontal wooden crossbar arms
    objs.append(add_faceted_cylinder("Hay_ScarePost", spt((0, 0, 0.88)), 0.046, 0.038, 1.78, sc_rot, mat_wood_d, segs=8, bevel=0.004, smooth=False))
    objs.append(add_faceted_cylinder("Hay_ScareCrossbar", spt((0, 0, 1.38)), 0.032, 0.032, 1.06, sc_rot @ rot_deg(0, 90, 0), mat_wood_m, segs=7, bevel=0.004, smooth=False))

    # Tattered Brown Medieval Tunic draped naturally over the cross-frame (sculpted bell-shaped torso + wide sleeves!)
    bm_tun = bmesh.new()
    u_s = 18
    t_prof = [
        (0.76, 0.25, 0.16),  # ragged bottom hem
        (0.96, 0.20, 0.13),  # cinched waist
        (1.06, 0.15, 0.11),  # rope belt cinch
        (1.26, 0.21, 0.14),  # chest
        (1.44, 0.23, 0.14),  # shoulders
        (1.52, 0.10, 0.09),  # collar
    ]
    trings = []
    for ri, (tz, rx, ry) in enumerate(t_prof):
        ring = []
        for k in range(u_s):
            a = 2.0 * math.pi * k / u_s
            fold = 1.0 + 0.10 * math.sin(a * 5.0 + tz * 3.0)
            tatter_z = -0.055 * abs(math.sin(a * 4.5 + 0.6)) if ri == 0 else 0.0
            ring.append(bm_tun.verts.new(spt((math.cos(a) * rx * fold, math.sin(a) * ry * fold, tz + tatter_z))))
        trings.append(ring)
    for ri in range(len(trings) - 1):
        ra, rb = trings[ri], trings[ri + 1]
        for k in range(u_s):
            nk = (k + 1) % u_s
            bm_tun.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_tun.faces.new(trings[-1])
    tun_obj = make_bmesh_obj("Hay_ScareTunic", bm_tun, mat_tunic, smooth=True)
    solidify_and_apply(tun_obj, 0.018, offset=1.0, smooth=True)
    objs.append(tun_obj)

    # Draped loose tunic sleeves covering the crossbar arms (leaving wooden tips & straw cuffs exposed!)
    for sx_s, stag in [(-1.0, "L"), (1.0, "R")]:
        bm_sl = bmesh.new()
        s_pts = [
            spt((sx_s * 0.16, 0.0, 1.38)),
            spt((sx_s * 0.30, 0.0, 1.37)),
            spt((sx_s * 0.43, 0.0, 1.36)),
        ]
        # Slightly drooping bell sleeve cross-section
        loft_tube(bm_sl, s_pts, [0.095, 0.088, 0.082], segs=10, aspect_x=0.85, aspect_y=1.18)
        objs.append(make_bmesh_obj(f"Hay_ScareSleeve_{stag}", bm_sl, mat_tunic, smooth=True))

    # Contrasting rustic patchwork cloth square sewn onto front chest (cleanly proud!)
    objs.append(add_faceted_box("Hay_ScarePatch", spt((0.06, -0.145, 1.24)), (0.11, 0.022, 0.11), sc_rot @ rot_deg(4, 0, 10), mat_patch, bevel=0.004))

    # Braided rope belt cinched around the scarecrow's waist + dangling rope tail
    bm_belt = bmesh.new()
    bpts = [spt((math.cos(2*math.pi*k/14)*0.175, math.sin(2*math.pi*k/14)*0.135, 1.06)) for k in range(15)]
    loft_tube(bm_belt, bpts, [0.018] * len(bpts), segs=6, cap_start=False, cap_end=False)
    loft_tube(bm_belt, [spt((-0.05, -0.138, 1.05)), spt((-0.07, -0.155, 0.94)), spt((-0.05, -0.165, 0.84))], [0.015, 0.013, 0.010], segs=5)
    objs.append(make_bmesh_obj("Hay_ScareBelt", bm_belt, mat_rope, smooth=True))

    # Bursts of bright golden straw jutting from both sleeves, collar & tattered hem!
    bm_straw = bmesh.new()
    for sx_s in (-1.0, 1.0):
        for k in range(7):
            a = 2.0 * math.pi * k / 7.0
            p0 = spt((sx_s * 0.41, math.cos(a) * 0.03, 1.36 + math.sin(a) * 0.03))
            p1 = spt((sx_s * (0.56 + rng.uniform(0.0, 0.06)), math.cos(a) * 0.09, 1.33 + math.sin(a) * 0.08))
            loft_tube(bm_straw, [p0, p1], [0.016, 0.005], segs=4)
    # Hem & collar straw tufts
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        p0 = spt((math.cos(a) * 0.16, math.sin(a) * 0.11, 0.78))
        p1 = spt((math.cos(a) * 0.24, math.sin(a) * 0.16, 0.65 - rng.uniform(0.0, 0.05)))
        loft_tube(bm_straw, [p0, p1], [0.018, 0.006], segs=4)
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        p0 = spt((math.cos(a) * 0.08, math.sin(a) * 0.07, 1.50))
        p1 = spt((math.cos(a) * 0.15, math.sin(a) * 0.13, 1.46))
        loft_tube(bm_straw, [p0, p1], [0.014, 0.005], segs=4)
    objs.append(make_bmesh_obj("Hay_ScareStraw", bm_straw, mat_hay_hi, smooth=False))

    # Plump burlap-sack head with cinched rope neck & charming stitched eyes/smile!
    head_c = spt((0.0, 0.0, 1.66))
    objs.append(add_sphere_part("Hay_ScareHead", head_c, 0.155, mat_burlap, segs=14, rings=10, scale_vec=(0.98, 0.94, 1.12)))
    # Neck rope tie
    objs.append(add_faceted_cylinder("Hay_ScareNeckRope", spt((0, 0, 1.515)), 0.098, 0.098, 0.028, sc_rot, mat_rope, segs=12, bevel=0.003, smooth=True))
    # Stitched dark button eyes & crooked stitched smile facing -Y!
    for sx in (-0.055, 0.055):
        objs.append(add_sphere_part(f"Hay_ScareEye_{int(sx*1000)}", spt((sx, -0.140, 1.68)), 0.020, mat_stitch, segs=8, rings=6))
    bm_sm = bmesh.new()
    sm_pts = [spt((-0.068, -0.135, 1.61)), spt((-0.025, -0.146, 1.592)), spt((0.025, -0.146, 1.595)), spt((0.065, -0.134, 1.615))]
    loft_tube(bm_sm, sm_pts, [0.009] * 4, segs=5)
    objs.append(make_bmesh_obj("Hay_ScareSmile", bm_sm, mat_stitch, smooth=True))

    # Jaunty tilted woven medieval floppy straw hat (tilted back slightly so sunlight illuminates stitched face!)
    hat_rot = sc_rot @ rot_deg(18, 8, 4)
    hat_c = spt((0.01, 0.025, 1.80))
    m_hat = Matrix.Translation(hat_c) @ hat_rot.to_4x4()
    # Wide wavy floppy straw brim
    bm_brim = bmesh.new()
    b_segs = 18
    r_in, r_out = 0.135, 0.34
    ring_in = [bm_brim.verts.new(m_hat @ Vector((math.cos(2*math.pi*k/b_segs)*r_in, math.sin(2*math.pi*k/b_segs)*r_in, 0.02))) for k in range(b_segs)]
    ring_out = []
    for k in range(b_segs):
        a = 2.0 * math.pi * k / b_segs
        wave = 0.028 * math.sin(a * 2.0 + 0.5) - 0.022
        ring_out.append(bm_brim.verts.new(m_hat @ Vector((math.cos(a) * r_out, math.sin(a) * r_out, wave))))
    for k in range(b_segs):
        nk = (k + 1) % b_segs
        bm_brim.faces.new((ring_in[k], ring_out[k], ring_out[nk], ring_in[nk]))
    brim_obj = make_bmesh_obj("Hay_HatBrim", bm_brim, mat_hat, smooth=True)
    solidify_and_apply(brim_obj, 0.018, offset=0.0, smooth=True)
    objs.append(brim_obj)
    # Conical slightly bent witchy/peasant straw crown
    bm_cr = bmesh.new()
    loft_tube(bm_cr, [
        m_hat @ Vector((0, 0, 0.0)),
        m_hat @ Vector((0.01, 0.0, 0.11)),
        m_hat @ Vector((0.04, 0.02, 0.22)),
        m_hat @ Vector((0.08, 0.04, 0.30)),
    ], [0.150, 0.118, 0.068, 0.018], segs=12)
    objs.append(make_bmesh_obj("Hay_HatCrown", bm_cr, mat_hat, smooth=False))
    # Dark cloth hatband cleanly proud of crown base
    objs.append(add_faceted_cylinder("Hay_HatBand", m_hat @ Vector((0.003, 0.0, 0.040)), 0.158, 0.146, 0.040, hat_rot, mat_hatband, segs=14, bevel=0.003, smooth=True))

    # 7. Scattered golden straw tufts & dry pasture grass along base perimeter
    bm_gr = bmesh.new()
    for gi, (gx, gy, gh) in enumerate([
        (-1.02, -0.44, 0.16), (-0.88, 0.52, 0.18), (0.14, 0.72, 0.17),
        (1.06, 0.38, 0.16), (0.98, -0.46, 0.15), (-0.12, -0.68, 0.15),
    ]):
        add_grass_tuft(bm_gr, (gx, gy, 0.028), height=gh, spread=0.11, blades=7, seed=350 + gi)
    objs.append(make_bmesh_obj("Hay_PastureGrass", bm_gr, mat_grass, smooth=False))

    export_terrain_with_stats("terrain_hay_cart", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# PIECE 4: terrain_stone_shrine_wayside (Pyrenean Wayside Lantern Shrine)
# ---------------------------------------------------------------------------

def build_terrain_stone_shrine_wayside():
    clear_scene()
    objs = []
    rng = random.Random(404)

    mat_earth = make_pbr_mat("Shr_Earth", "#4c4234", roughness=0.90, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Shr_Moss", "#4b6b31", roughness=0.86, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Shr_Grass", "#507433", roughness=0.84, mobile_mat_type=0)
    mat_stone_l = make_pbr_mat("Shr_LimeLight", "#8c867a", roughness=0.84, mobile_mat_type=0)
    mat_stone_m = make_pbr_mat("Shr_LimeMid", "#777268", roughness=0.86, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Shr_LimeDark", "#615e57", roughness=0.88, mobile_mat_type=0)
    mat_niche_in = make_pbr_mat("Shr_NicheInner", "#3b3833", roughness=0.92, mobile_mat_type=0)
    mat_roof = make_pbr_mat("Shr_RoofSlab", "#68696b", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Shr_Iron", "#272b32", metallic=0.84, roughness=0.36, mobile_mat_type=1)
    mat_wax = make_pbr_mat("Shr_CandleWax", "#efe2c0", roughness=0.62, mobile_mat_type=0)
    mat_glow = make_pbr_mat(
        "Shr_VigilGlow", "#fbbf24", roughness=0.18,
        emission_hex="#fbbf24", emission_strength=4.8, mobile_mat_type=3,
    )
    mat_flower_y = make_pbr_mat("Shr_FlowerY", "#e2bd43", roughness=0.72, mobile_mat_type=0)
    mat_flower_p = make_pbr_mat("Shr_FlowerP", "#8b63b8", roughness=0.72, mobile_mat_type=0)

    # 1. Grounded irregular mossy roadside pad (~1.4 x 1.4 footprint)
    objs.append(add_ground_turf_pad("Shr_GroundPad", (0.0, 0.0, 0.0), rx=0.70, ry=0.70, height=0.056, mat=mat_earth, seed=41))
    objs.append(add_moss_cap("Shr_PadMoss1", (-0.36, 0.30, 0.034), 0.20, 0.16, 0.024, mat_moss, seed=42, rot_z=22))
    objs.append(add_moss_cap("Shr_PadMoss2", (0.38, -0.30, 0.032), 0.19, 0.15, 0.022, mat_moss, seed=43, rot_z=-18))

    # 2. Stepped Mossy Limestone Plinth (2 hand-fitted ashlar masonry tiers, Z = 0.03..0.38)
    # Lower stepped tier (~0.98 x 0.98, Z = 0.03..0.20) composed of 4 mitered/fitted weathered corner blocks + center core
    objs.append(add_faceted_box("Shr_Step1Core", Vector((0, 0, 0.115)), (0.92, 0.92, 0.165), None, mat_stone_m, bevel=0.012))
    # Proud ashlar stone blocks along all 4 sides of lower step for crisp medieval masonry joints
    for si, (bx, by, bw, bd, smat) in enumerate([
        (-0.24, -0.46, 0.48, 0.10, mat_stone_l), ( 0.25, -0.46, 0.46, 0.10, mat_stone_m),
        (-0.25,  0.46, 0.46, 0.10, mat_stone_m), ( 0.24,  0.46, 0.48, 0.10, mat_stone_d),
        (-0.46, -0.22, 0.10, 0.46, mat_stone_d), (-0.46,  0.24, 0.10, 0.44, mat_stone_l),
        ( 0.46, -0.24, 0.10, 0.44, mat_stone_l), ( 0.46,  0.22, 0.10, 0.46, mat_stone_m),
    ]):
        objs.append(add_faceted_box(
            f"Shr_Step1Block_{si}", Vector((bx, by, 0.118)), (bw, bd, 0.162),
            rot_deg(rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), rng.uniform(-1.2, 1.2)), smat, bevel=0.014
        ))

    # Upper stepped plinth tier (~0.70 x 0.70, Z = 0.20..0.38) with chamfered top molding
    objs.append(add_faceted_box("Shr_Step2Body", Vector((0, 0, 0.285)), (0.68, 0.68, 0.175), None, mat_stone_l, bevel=0.016))
    objs.append(add_faceted_cylinder(
        "Shr_Step2Chamfer", Vector((0, 0, 0.395)), 0.47, 0.37, 0.065, rot_deg(0, 0, 45),
        mat_stone_m, segs=4, bevel=0.008, smooth=False
    ))

    # 3. Weathered Carved Stone Wayside Tabernacle Pillar (Z = 0.42..1.32)
    # Molded octagonal base collar
    objs.append(add_faceted_cylinder(
        "Shr_PillarBase", Vector((0, 0, 0.475)), 0.25, 0.21, 0.11, rot_deg(0, 0, 22.5),
        mat_stone_l, segs=8, bevel=0.008, smooth=False
    ))
    # Tapered octagonal carved stone shaft (Z = 0.53..1.16)
    objs.append(add_faceted_cylinder(
        "Shr_PillarShaft", Vector((0, 0, 0.845)), 0.195, 0.175, 0.64, rot_deg(0, 0, 22.5),
        mat_stone_m, segs=8, bevel=0.008, smooth=False
    ))
    # Subtle carved stone astragal ring & flared square corbel capital supporting tabernacle housing!
    objs.append(add_faceted_cylinder(
        "Shr_PillarRing", Vector((0, 0, 1.175)), 0.205, 0.205, 0.042, rot_deg(0, 0, 22.5),
        mat_stone_l, segs=8, bevel=0.006, smooth=False
    ))
    objs.append(add_faceted_cylinder(
        "Shr_CapitalFlare", Vector((0, 0, 1.265)), 0.255, 0.425, 0.145, rot_deg(0, 0, 45),
        mat_stone_l, segs=4, bevel=0.010, smooth=False
    ))
    # Projecting tabernacle altar sill slab (Z = 1.33..1.39)
    objs.append(add_faceted_box(
        "Shr_TabernacleSill", Vector((0, 0, 1.362)), (0.64, 0.58, 0.068), None, mat_stone_l, bevel=0.012
    ))

    # 4. Carved Tabernacle Housing with True Deep Recessed Arched Niche (Z = 1.39..1.88)
    # Left & right corner piers + solid back wall + arched lintel hood so the niche is GENUINELY hollow & deep!
    tab_w = 0.56   # X: -0.28..+0.28
    tab_d = 0.50   # Y: -0.25..+0.25
    z_bot = 1.395
    z_top = 1.865
    tab_h = z_top - z_bot

    # Solid recessed back wall (Y = +0.10..+0.25)
    objs.append(add_faceted_box("Shr_TabBack", Vector((0.0, 0.175, z_bot + tab_h * 0.5)), (tab_w, 0.15, tab_h), None, mat_stone_m, bevel=0.010))
    # Darkened interior back niche backing slab (Y = +0.085, cleanly recessed!)
    objs.append(add_faceted_box("Shr_NicheBackDark", Vector((0.0, 0.088, z_bot + tab_h * 0.45)), (0.34, 0.024, tab_h * 0.86), None, mat_niche_in, bevel=0.002))

    # 4 sturdy carved stone corner columns framing front opening & narrow side lancet slits!
    for sx in (-1.0, 1.0):
        # Front pier column
        objs.append(add_faceted_box(
            f"Shr_FrontPier_{int(sx)}", Vector((sx * 0.215, -0.175, z_bot + tab_h * 0.5)),
            (0.135, 0.15, tab_h), None, mat_stone_l, bevel=0.012
        ))
        # Mid-side pier connecting to back wall (leaving a narrow 0.12u side viewing window slit!)
        objs.append(add_faceted_box(
            f"Shr_SideSill_{int(sx)}", Vector((sx * 0.225, -0.02, z_bot + 0.055)),
            (0.11, 0.18, 0.11), None, mat_stone_m, bevel=0.008
        ))
        objs.append(add_faceted_box(
            f"Shr_SideTop_{int(sx)}", Vector((sx * 0.225, -0.02, z_top - 0.055)),
            (0.11, 0.18, 0.11), None, mat_stone_m, bevel=0.008
        ))

    # Sculpted arched stone voussoir lintel bridging the front niche top cleanly between the piers (Z = 1.72..1.87)
    arch_center = Vector((0.0, -0.175, 1.69))
    arch_r = 0.130
    for vi in range(5):
        a = math.radians(22 + vi * 34)
        vx = math.cos(a) * (arch_r + 0.042)
        vz = arch_center.z + math.sin(a) * (arch_r + 0.042)
        objs.append(add_faceted_box(
            f"Shr_ArchVoussoir_{vi}", Vector((vx, -0.180, vz)),
            (0.082, 0.152, 0.072), rot_deg(0, -(math.degrees(a) - 90), 0),
            mat_stone_l if (vi % 2 == 0) else mat_stone_m, bevel=0.008
        ))
    # Top cornice band sealing the tabernacle under the gable hood
    objs.append(add_faceted_box("Shr_TabCornice", Vector((0.0, 0.0, 1.885)), (0.64, 0.58, 0.062), None, mat_stone_l, bevel=0.010))

    # 5. Warm Glowing Vigil Candle & Miniature Iron Lantern Cage Inside the Recessed Niche!
    cand_c = Vector((0.0, -0.02, z_bot))
    # Forged-iron saucer candle tray & lantern cap
    objs.append(add_faceted_cylinder("Shr_CandleDish", cand_c + Vector((0, 0, 0.016)), 0.095, 0.074, 0.028, None, mat_iron, segs=12, bevel=0.003, smooth=True))
    # Warm glowing vigil amber lantern chamber (shining warmly through front grille & both side lancets!)
    objs.append(add_faceted_cylinder(
        "Shr_LanternGlow", cand_c + Vector((0, 0, 0.175)), 0.088, 0.096, 0.27,
        rot_deg(0, 0, 30), mat_glow, segs=6, bevel=0.004, smooth=False
    ))
    # Thick beeswax vigil pillar base peeking beneath the glowing flame heart + iron lantern cap
    objs.append(add_faceted_cylinder("Shr_CandleWax", cand_c + Vector((0, 0, 0.068)), 0.062, 0.058, 0.085, None, mat_wax, segs=12, bevel=0.004, smooth=True))
    objs.append(add_faceted_cylinder("Shr_LanternCap", cand_c + Vector((0, 0, 0.335)), 0.105, 0.032, 0.062, None, mat_iron, segs=6, bevel=0.004, smooth=False))

    # 6. Forged-Iron Protective Grille Framing the Front Arched Niche (offset cleanly at Y = -0.22!)
    gr_y = -0.215
    # 3 vertical iron bars
    for bx in (-0.095, 0.0, 0.095):
        bar_h = 0.42 if bx == 0.0 else 0.37
        objs.append(add_faceted_cylinder(
            f"Shr_GrilleV_{int(bx*1000)}", Vector((bx, gr_y, z_bot + bar_h * 0.5)),
            0.011, 0.011, bar_h, None, mat_iron, segs=6, bevel=0.001, smooth=True
        ))
    # 2 horizontal iron crossbars
    for gz in (z_bot + 0.13, z_bot + 0.27):
        objs.append(add_faceted_cylinder(
            f"Shr_GrilleH_{int(gz*100)}", Vector((0.0, gr_y, gz)),
            0.011, 0.011, 0.31, rot_deg(0, 90, 0), mat_iron, segs=6, bevel=0.001, smooth=True
        ))
    # Small decorative forged-iron diamond ring at grille center
    objs.append(add_faceted_box(
        "Shr_GrilleEmblem", Vector((0.0, gr_y - 0.008, z_bot + 0.20)),
        (0.058, 0.014, 0.058), rot_deg(0, 45, 0), mat_iron, bevel=0.002
    ))
    # Side lancet iron bars (1 vertical bar per side window)
    for sx in (-1.0, 1.0):
        objs.append(add_faceted_cylinder(
            f"Shr_SideBar_{int(sx)}", Vector((sx * 0.252, -0.02, z_bot + tab_h * 0.5)),
            0.010, 0.010, 0.28, None, mat_iron, segs=6, bevel=0.001, smooth=True
        ))

    # 7. Miniature Gabled Stone Hood & Carved Occitan Stone Cross Finial (Z = 1.91..2.36!)
    z_eave = 1.91
    z_peak = 2.13
    roof_w = 0.37  # half-span X
    roof_d = 0.64  # total length Y
    # Triangular limestone gable tympanum front & back
    bm_gab = bmesh.new()
    for gy, flip in [(-0.27, False), (0.27, True)]:
        v0 = bm_gab.verts.new(Vector((-0.30, gy, z_eave)))
        v1 = bm_gab.verts.new(Vector(( 0.30, gy, z_eave)))
        v2 = bm_gab.verts.new(Vector(( 0.00, gy, z_peak - 0.01)))
        bm_gab.faces.new((v0, v1, v2) if not flip else (v1, v0, v2))
    # Connect gable core front-to-back
    v_f = bm_gab.verts[:3]
    v_b = bm_gab.verts[3:6]
    bm_gab.faces.new((v_f[0], v_b[0], v_b[2], v_f[2]))
    bm_gab.faces.new((v_f[1], v_f[2], v_b[2], v_b[1]))
    bm_gab.faces.new((v_f[0], v_f[1], v_b[1], v_b[0]))
    objs.append(make_bmesh_obj("Shr_GableCore", bm_gab, mat_stone_l, smooth=False))

    # Twin pitched overhanging stone slab roof slopes + stepped overlapping slate courses!
    slope_len = math.hypot(roof_w, z_peak - z_eave) + 0.06
    slope_ang = math.degrees(math.atan2(z_peak - z_eave, roof_w))
    for sx_s, tag in [(-1.0, "L"), (1.0, "R")]:
        mid_x = sx_s * (roof_w * 0.52)
        mid_z = (z_eave + z_peak) * 0.5 + 0.018
        s_rot = rot_deg(0, sx_s * slope_ang, 0)
        objs.append(add_faceted_box(
            f"Shr_RoofSlope_{tag}", Vector((mid_x, 0.0, mid_z)),
            (slope_len, roof_d, 0.056), s_rot, mat_roof, bevel=0.008
        ))
        # Subtle stepped stone shingle ridges proud of slope
        for ti in range(3):
            tf = -0.30 + ti * 0.30
            off = s_rot @ Vector((sx_s * tf * slope_len * 0.5, 0.0, 0.032))
            objs.append(add_faceted_box(
                f"Shr_RoofTile_{tag}_{ti}", Vector((mid_x, 0.0, mid_z)) + off,
                (slope_len * 0.28, roof_d + 0.015, 0.016), s_rot,
                mat_stone_d if (ti % 2 == 0) else mat_roof, bevel=0.004
            ))
    # Molded stone ridge crest capping the roof peak
    objs.append(add_faceted_cylinder(
        "Shr_RoofRidge", Vector((0.0, 0.0, z_peak + 0.032)), 0.048, 0.048, roof_d + 0.03,
        rot_deg(90, 0, 0), mat_stone_l, segs=6, bevel=0.005, smooth=False
    ))

    # Carved Occitan Stone Cross Finial crowning the gable peak (Z = 2.13..2.38!)
    # Pedestal + flared Occitan cross arms with iconic Languedoc corner pearls + wheel ring
    objs.append(add_faceted_box("Shr_CrossBase", Vector((0.0, 0.0, 2.162)), (0.115, 0.105, 0.064), None, mat_stone_l, bevel=0.006))
    objs.append(add_faceted_box("Shr_CrossVert", Vector((0.0, 0.0, 2.272)), (0.056, 0.050, 0.210), None, mat_stone_l, bevel=0.006))
    objs.append(add_faceted_box("Shr_CrossHorz", Vector((0.0, 0.0, 2.282)), (0.190, 0.048, 0.056), None, mat_stone_l, bevel=0.006))
    # Flared Occitan/trefoil cross arm terminals + carved wheel halo!
    for cx, cz in [
        (0.0, 2.375), (-0.096, 2.282), (0.096, 2.282),
        (-0.026, 2.368), (0.026, 2.368),
        (-0.092, 2.306), (-0.092, 2.258),
        ( 0.092, 2.306), ( 0.092, 2.258),
    ]:
        objs.append(add_sphere_part(f"Shr_CrossTip_{int(cx*1000)}_{int(cz*1000)}", Vector((cx, 0.0, cz)), 0.020, mat_stone_l, segs=7, rings=5, scale_vec=(1.0, 0.85, 1.0)))
    objs.append(add_faceted_cylinder(
        "Shr_CrossHalo", Vector((0.0, 0.0, 2.282)), 0.068, 0.068, 0.030,
        rot_deg(90, 0, 0), mat_stone_m, segs=12, bevel=0.004, smooth=True
    ))

    # 8. Lush Moss Cushions on Plinth Steps & Roof, Pilgrim Pebbles, Grass & Pyrenean Wildflowers!
    objs.append(add_moss_cap("Shr_StepMoss1", (-0.36, -0.34, 0.205), 0.17, 0.14, 0.042, mat_moss, seed=451, rot_z=18))
    objs.append(add_moss_cap("Shr_StepMoss2", (0.34, 0.36, 0.205), 0.16, 0.13, 0.040, mat_moss, seed=452, rot_z=-24))
    objs.append(add_moss_cap("Shr_Step2Moss", (-0.24, 0.26, 0.375), 0.14, 0.11, 0.036, mat_moss, seed=453, rot_z=12))
    objs.append(add_moss_cap("Shr_RoofMoss", (0.18, 0.14, 2.04), 0.14, 0.12, 0.038, mat_moss, seed=454, rot_z=-30))

    # Tiny melted offering candle stub + pilgrim stacked cairn pebbles on the front lower step!
    objs.append(add_faceted_cylinder("Shr_OfferingCandle", Vector((0.26, -0.40, 0.232)), 0.024, 0.022, 0.062, None, mat_wax, segs=8, bevel=0.003, smooth=True))
    for pi, (px, py, pz, pr) in enumerate([
        (-0.52, -0.38, 0.02, 0.068), (-0.42, -0.52, 0.02, 0.054),
        ( 0.54, -0.26, 0.02, 0.062), ( 0.48,  0.44, 0.02, 0.072),
        (-0.48,  0.46, 0.02, 0.060), ( 0.16, -0.54, 0.02, 0.048),
    ]):
        objs.append(add_craggy_rock(f"Shr_Pebble_{pi}", (px, py, pz), (pr * 1.2, pr, pr * 0.72), mat_stone_m if (pi % 2 == 0) else mat_stone_d, rot_deg(0, 0, pi * 48), seed=460 + pi, subdivs=1))

    # Roadside grass tufts & delicate yellow/purple Pyrenean wildflowers hugging the mossy plinth!
    bm_gr = bmesh.new()
    for gi, (gx, gy, gh) in enumerate([
        (-0.54, -0.18, 0.17), (-0.36, -0.54, 0.15), (0.48, -0.46, 0.16),
        (0.56, 0.16, 0.17), (0.28, 0.54, 0.16), (-0.46, 0.48, 0.17),
    ]):
        add_grass_tuft(bm_gr, (gx, gy, 0.028), height=gh, spread=0.10, blades=7, seed=470 + gi)
    objs.append(make_bmesh_obj("Shr_GrassTufts", bm_gr, mat_grass, smooth=False))

    bm_fy, bm_fp = bmesh.new(), bmesh.new()
    add_wildflower_blobs(bm_fy, [(-0.52, -0.16, 0.16), (-0.56, -0.22, 0.14), (0.46, -0.44, 0.15), (0.26, 0.52, 0.15)], radius=0.024)
    add_wildflower_blobs(bm_fp, [(-0.34, -0.52, 0.14), (0.54, 0.18, 0.16), (-0.44, 0.46, 0.16), (0.50, -0.48, 0.13)], radius=0.024)
    objs.append(make_bmesh_obj("Shr_FlowersYellow", bm_fy, mat_flower_y, smooth=False))
    objs.append(make_bmesh_obj("Shr_FlowersPurple", bm_fp, mat_flower_p, smooth=False))

    export_terrain_with_stats("terrain_stone_shrine_wayside", objs, mobile_target_tris=9000)


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------

def main():
    targets = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()
    builders = [
        ("terrain_merchant_wagon", build_terrain_merchant_wagon),
        ("terrain_camp_tent", build_terrain_camp_tent),
        ("terrain_hay_cart", build_terrain_hay_cart),
        ("terrain_stone_shrine_wayside", build_terrain_stone_shrine_wayside),
    ]
    for tid, fn in builders:
        if targets and tid not in targets:
            continue
        print(f"\n================ BUILDING {tid} ================")
        fn()


if __name__ == "__main__":
    main()
