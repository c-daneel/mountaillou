"""
MONTAILLOU: THE SEVEN HEARTHS — Pyrenean Countryside Flora, Trail & Terrace Props (Blender 5.2.1)

Sculpts, exports (.glb + mobile WebGL2 .json), and renders 4-angle studio QA sheets for 6 props:
  1. prop_wildflower_bush_cluster  (~1.8u x 1.6u x 1.05u) — Layered brambles, ferns, mossy stones & wildflowers
  2. prop_fallen_log_stump         (~2.4u x 1.3u x 0.95u) — Mossy fallen pine trunk, shelf mushrooms, stump & ferns
  3. prop_stone_milestone_cairn    (~1.2u x 1.2u x 1.45u) — Carved limestone milepost with cross & VII band + cairn
  4. prop_campfire_traveler        (~2.0u x 2.0u x 1.30u) — Stone fire-ring, glowing coals, iron tripod cauldron, benches & bedroll
  5. prop_wooden_dock_pier         (~2.4u x 1.5u x 1.10u) — Timber pier deck at Z=0.25, pilings to Z=-0.45, ropes, fish creels & lantern
  6. prop_stone_retaining_steps    (~2.4u x 1.8u x 1.02u) — 4 worn stone terrace steps, mossy cheek walls & capstone finials

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y.
All props grounded cleanly at Z=0 EXCEPT prop_wooden_dock_pier (deck Z=0.25, pilings down to Z=-0.45).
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
    apply_miniature_paint_wash,
    clear_scene,
    export_hero_dual,
    ground_scene_objects,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    render_terrain_verification_sheet,
    rot_deg,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ---------------------------------------------------------------------------
# Export Wrapper (supports Z=-0.45 riverbed pilings for dock pier!)
# ---------------------------------------------------------------------------

def export_prop(prop_id, all_objs, target_min_z=0.0, mobile_target_tris=4500):
    os.makedirs(MODELS_DIR, exist_ok=True)
    os.makedirs(MOBILE_DIR, exist_ok=True)
    os.makedirs(AUDIT_DIR, exist_ok=True)

    if target_min_z is not None:
        ground_scene_objects(all_objs, target_min_z)

    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in all_objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            w = mw @ v.co
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn

    apply_miniature_paint_wash(all_objs)
    v_cnt = sum(len(o.data.vertices) for o in all_objs if o.type == "MESH")
    t_cnt = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in all_objs if o.type == "MESH")
    print(
        f"[PROP] {prop_id}: {v_cnt} verts, {t_cnt} tris | "
        f"size=({sz.x:.2f} x {sz.y:.2f} x {sz.z:.2f}) | Z=[{mn.z:.3f}, {mx.z:.3f}]"
    )

    export_hero_dual(prop_id, all_objs, MODELS_DIR, MOBILE_DIR, mobile_target_tris=mobile_target_tris)
    render_terrain_verification_sheet(
        prop_id,
        os.path.join(MODELS_DIR, f"{prop_id}.glb"),
        os.path.join(AUDIT_DIR, f"{prop_id}_sheet.png"),
    )
    return v_cnt, t_cnt


# ---------------------------------------------------------------------------
# Shared Handcrafted Organic & Architectural BMesh Sculpting Helpers
# ---------------------------------------------------------------------------

def add_ground_earth_pad(name, center, rx, ry, height, mat, seed=5, segs=30):
    """Organic low woodland/meadow earth patch tapering smoothly to Z=0 at its perimeter."""
    rng = random.Random(seed)
    bm = bmesh.new()
    rings_t = [0.0, 0.34, 0.68, 0.90, 1.0]
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)

    c_top = bm.verts.new(Vector((0.0, 0.0, height)))
    c_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))

    ring_verts = []
    for ri, t in enumerate(rings_t[1:]):
        rv = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lobe = (
                1.0
                + 0.13 * math.sin(a * 3.0 + p1)
                + 0.08 * math.cos(a * 5.0 + p2)
                + 0.05 * math.sin(a * 7.0 + p3)
            )
            px = math.cos(a) * rx * t * lobe
            py = math.sin(a) * ry * t * lobe
            if ri == len(rings_t) - 2:
                pz = 0.0
            else:
                z_prof = math.cos(t * math.pi * 0.5) ** 0.82
                pz = height * z_prof * (0.90 + 0.14 * math.sin(a * 4.0 + p2))
            rv.append(bm.verts.new(Vector((px, py, max(0.0, pz)))))
        ring_verts.append(rv)

    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((c_top, ring_verts[0][k], ring_verts[0][nk]))
    for ri in range(len(ring_verts) - 1):
        ra, rb = ring_verts[ri], ring_verts[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    outer = ring_verts[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((c_bot, outer[nk], outer[k]))

    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)), verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_craggy_rock(name, center, radii, mat, rot_mat3=None, seed=1, subdivs=2, strata=0.16, flat_base=True, sink=0.0):
    """Crisp faceted Pyrenean limestone/slate boulder with cleavage planes."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)

    planes = []
    for _ in range(5):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.5, 1.0))).normalized()
        planes.append((d, rng.uniform(0.64, 0.88)))

    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in bm.verts:
        p = v.co.copy()
        for d, cut in planes:
            proj = p.dot(d)
            if proj > cut:
                p -= d * ((proj - cut) * 0.70)
        n1 = math.sin(p.x * 4.2 + p1) * math.cos(p.y * 3.8 + p2)
        n2 = math.sin(p.z * 7.2 + p.x * 2.5 + p3) * strata
        p *= (1.0 + 0.15 * n1 + n2)
        p.x *= radii[0]
        p.y *= radii[1]
        if flat_base:
            z_norm = max(0.0, p.z * 0.5 + 0.5)
            p.z = max(-sink, (z_norm ** 0.90) * radii[2] * 1.15 - sink)
            if p.z < 0.03:
                p.x *= 1.05
                p.y *= 1.05
        else:
            p.z *= radii[2]
        v.co = p

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_moss_pad(name, center, rx, ry, height, mat, seed=11, rot_z=0.0):
    """Bumpy organic moss cushion hugging earth, logs, stones, or masonry."""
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
            p.z *= height * 0.15
        else:
            bump = 1.0 + 0.26 * math.sin(p.x * 9.5 + p1) * math.cos(p.y * 9.5 + p2)
            p.z = (p.z ** 0.78) * height * bump
        v.co = p
    rm = rot_deg(0, 0, rot_z).to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_foliage_lobe(bm, center, radii, seed=1, subdivs=2):
    """Add a bumpy, leafy multi-lobed bush clump into a BMesh (crisp tabletop silhouette, never a ball)."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in tmp.verts:
        p = v.co.copy()
        a = math.atan2(p.y, p.x)
        # Organic clustered leaf bumps
        bump = (
            1.0
            + 0.18 * math.sin(a * 4.0 + p1) * math.cos(p.z * 3.5 + p2)
            + 0.14 * math.sin(p.x * 5.5 + p.y * 5.1 + p3)
            + 0.09 * math.cos(p.z * 6.5 - a * 3.0 + p1)
        )
        p.x *= radii[0] * bump
        p.y *= radii[1] * bump
        # Slightly fuller crown, gently tucked base
        z_mul = radii[2] * (1.04 if p.z > 0 else 0.76)
        p.z *= z_mul * (0.94 + 0.12 * math.sin(a * 5.0 + p2))
        v.co = p + Vector(center)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_fern_rosette_bm(bm, origin, count=7, length=0.44, width=0.11, pitch_deg=36.0, seed=1):
    """Add a radiating woodland fern rosette with gracefully arched, serrated diamond-pinna fronds."""
    rng = random.Random(seed)
    origin = Vector(origin)
    for fi in range(count):
        yaw = (2.0 * math.pi * fi / count) + rng.uniform(-0.22, 0.22)
        flen = length * rng.uniform(0.78, 1.16)
        fwid = width * rng.uniform(0.84, 1.15)
        pitch = math.radians(pitch_deg + rng.uniform(-10.0, 11.0))
        fwd = Vector((math.cos(yaw), math.sin(yaw), 0.0))
        side = Vector((-math.sin(yaw), math.cos(yaw), 0.0))

        # 6 lengthwise stations forming an arching curved frond with subtle V-rib fold
        n_seg = 6
        left_v, mid_v, right_v = [], [], []
        for s in range(n_seg + 1):
            t = s / float(n_seg)
            # Arch rises strongly then droops gently at tip
            r_out = flen * (t * 0.94 + 0.06 * t * t)
            z_up = flen * (math.sin(pitch) * t * (1.28 - 0.76 * t))
            # Serrated pinna width envelope (widest at t=0.35, tapering to sharp tip)
            env = math.sin(math.pi * (t ** 0.78))
            serr = 1.0 + (0.20 if (s % 2 == 1 and 0 < s < n_seg) else -0.10)
            w = fwid * env * serr * (1.0 if s < n_seg else 0.0)
            mid_pt = origin + fwd * r_out + Vector((0, 0, z_up))
            # Subtle upward V-cup on blade edges + thickness fold
            edge_z = w * 0.18
            if s == n_seg:
                tip = bm.verts.new(mid_pt)
                left_v.append(tip); mid_v.append(tip); right_v.append(tip)
            else:
                mid_v.append(bm.verts.new(mid_pt))
                left_v.append(bm.verts.new(mid_pt - side * w + Vector((0, 0, edge_z))))
                right_v.append(bm.verts.new(mid_pt + side * w + Vector((0, 0, edge_z))))

        for s in range(n_seg):
            if s < n_seg - 1:
                bm.faces.new((left_v[s], mid_v[s], mid_v[s + 1], left_v[s + 1]))
                bm.faces.new((mid_v[s], right_v[s], right_v[s + 1], mid_v[s + 1]))
            else:
                bm.faces.new((left_v[s], mid_v[s], mid_v[s + 1]))
                bm.faces.new((mid_v[s], right_v[s], mid_v[s + 1]))


def add_grass_tuft_bm(bm, origin, blades=7, height=0.18, spread=0.09, width=0.016, seed=1):
    """Crisp triangular-ribbon alpine grass tuft blades fanning out from origin."""
    rng = random.Random(seed)
    origin = Vector(origin)
    for b in range(blades):
        a = (2.0 * math.pi * b / blades) + rng.uniform(-0.32, 0.32)
        h = height * rng.uniform(0.68, 1.25)
        sp = spread * rng.uniform(0.55, 1.25)
        d = Vector((math.cos(a), math.sin(a), 0.0))
        s = Vector((-math.sin(a), math.cos(a), 0.0))
        w = width * rng.uniform(0.8, 1.2)
        p0 = origin - s * w
        p1 = origin + s * w
        pm0 = origin + d * (sp * 0.45) - s * (w * 0.55) + Vector((0, 0, h * 0.56))
        pm1 = origin + d * (sp * 0.45) + s * (w * 0.55) + Vector((0, 0, h * 0.56))
        pt = origin + d * sp + Vector((0, 0, h))
        v0, v1, vm0, vm1, vt = [bm.verts.new(p) for p in (p0, p1, pm0, pm1, pt)]
        bm.faces.new((v0, v1, vm1, vm0))
        bm.faces.new((vm0, vm1, vt))


def add_wildflower_bm(bm_stem, bm_petal, bm_center, base_pos, top_pos, flower_r=0.055, petals=5, seed=1):
    """Sculpt a charming 3D alpine flower: slender stem + cupped star petals + domed pollen center."""
    rng = random.Random(seed)
    base_pos = Vector(base_pos)
    top_pos = Vector(top_pos)
    bm_add_cyl_between(bm_stem, base_pos, top_pos, 0.008, 0.006, segs=5, cap=False)

    # Orient flower head slightly outward along stem direction
    axis = (top_pos - base_pos).normalized()
    up = (axis * 0.55 + Vector((0, 0, 1)) * 0.45).normalized()
    ref = Vector((1, 0, 0)) if abs(up.x) < 0.85 else Vector((0, 1, 0))
    tx = ref.cross(up).normalized()
    ty = up.cross(tx).normalized()

    a0 = rng.uniform(0, 6.28)
    for k in range(petals):
        a = a0 + 2.0 * math.pi * k / petals
        pdir = tx * math.cos(a) + ty * math.sin(a)
        pside = tx * (-math.sin(a)) + ty * math.cos(a)
        r = flower_r * rng.uniform(0.90, 1.12)
        w = r * 0.42
        c0 = top_pos + pdir * (r * 0.14)
        c1 = top_pos + pdir * (r * 0.62) - pside * w + up * (r * 0.18)
        c2 = top_pos + pdir * (r * 0.62) + pside * w + up * (r * 0.18)
        tip = top_pos + pdir * r + up * (r * 0.08)
        # Tiny downward fold on underside? Double-sided crisp diamond petal
        v0, v1, v2, vt = [bm_petal.verts.new(p) for p in (c0, c1, c2, tip)]
        bm_petal.faces.new((v0, v1, vt, v2))

    # Domed center button
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=flower_r * 0.34)
    for v in tmp.verts:
        v.co = top_pos + tx * v.co.x + ty * v.co.y + up * (v.co.z * 0.65 + flower_r * 0.12)
    vmap = [bm_center.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm_center.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_shelf_mushroom(bm_top, bm_gill, origin, out_dir, radius=0.11, thickness=0.024, seed=1):
    """Sculpt a ruffled fan-shaped bracket/shelf polypore mushroom growing out of bark."""
    rng = random.Random(seed)
    origin = Vector(origin)
    fwd = Vector((out_dir.x, out_dir.y, 0.0))
    if fwd.length < 1e-4:
        fwd = Vector((0, -1, 0))
    fwd.normalize()
    side = Vector((-fwd.y, fwd.x, 0.0))
    up = Vector((0, 0, 1))

    segs = 9
    p1 = rng.uniform(0, 6.28)
    # Center attachment verts (top and bottom)
    vt_c = bm_top.verts.new(origin + up * (thickness * 0.72) - fwd * 0.015)
    vg_c = bm_gill.verts.new(origin - up * (thickness * 0.35) - fwd * 0.015)

    top_mid, top_rim = [], []
    bot_mid, bot_rim = [], []
    for k in range(segs + 1):
        u = (k / float(segs)) * 2.0 - 1.0  # -1..+1
        ang = u * math.radians(82.0)
        dir_xy = fwd * math.cos(ang) + side * math.sin(ang)
        ruffle = 1.0 + 0.12 * math.sin(u * 9.0 + p1)
        r = radius * (0.86 + 0.18 * math.cos(ang)) * ruffle
        z_wave = 0.010 * math.sin(u * 10.0 + p1)

        p_m_top = origin + dir_xy * (r * 0.54) + up * (thickness * 0.65 + z_wave * 0.4)
        p_r_top = origin + dir_xy * r + up * (thickness * 0.12 + z_wave)
        p_m_bot = origin + dir_xy * (r * 0.54) + up * (-thickness * 0.18 + z_wave * 0.3)
        p_r_bot = origin + dir_xy * (r * 0.96) + up * (-thickness * 0.02 + z_wave)

        top_mid.append(bm_top.verts.new(p_m_top))
        top_rim.append(bm_top.verts.new(p_r_top))
        bot_mid.append(bm_gill.verts.new(p_m_bot))
        bot_rim.append(bm_gill.verts.new(p_r_bot))

    for k in range(segs):
        bm_top.faces.new((vt_c, top_mid[k], top_mid[k + 1]))
        bm_top.faces.new((top_mid[k], top_rim[k], top_rim[k + 1], top_mid[k + 1]))
        bm_gill.faces.new((vg_c, bot_mid[k + 1], bot_mid[k]))
        bm_gill.faces.new((bot_mid[k], bot_mid[k + 1], bot_rim[k + 1], bot_rim[k]))


def add_bark_log_bm(bm, pts, rads, segs=14, flutes=8, flute_amp=0.075, seed=1, cap_start=True, cap_end=True):
    """Loft a bark-fluted irregular timber trunk/log along a 3D polyline."""
    rng = random.Random(seed)
    n = len(pts)
    p_off = rng.uniform(0, 6.28)
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-5 else Vector((1, 0, 0)))

    ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.85 else Vector((0, 1, 0))
    ax = (ref - tangents[0] * ref.dot(tangents[0])).normalized()
    ay = tangents[0].cross(ax).normalized()

    rings = []
    for i, (pt, rad, td) in enumerate(zip(pts, rads, tangents)):
        if i > 0:
            q = tangents[i - 1].rotation_difference(td)
            ax = q @ ax
            ax = (ax - td * ax.dot(td)).normalized()
            ay = td.cross(ax).normalized()
        ring = []
        t_along = i / float(max(1, n - 1))
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            bark = (
                1.0
                + flute_amp * math.sin(a * flutes + t_along * 2.4 + p_off)
                + (flute_amp * 0.55) * math.cos(a * (flutes // 2 + 1) - t_along * 3.1 + p_off)
            )
            r_eff = rad * bark
            ring.append(bm.verts.new(pt + (ax * math.cos(a) + ay * math.sin(a)) * r_eff))
        rings.append(ring)

    for ri in range(n - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    if cap_start:
        bm.faces.new(list(reversed(rings[0])))
    if cap_end:
        bm.faces.new(rings[-1])


# ===========================================================================
# PROP 1: prop_wildflower_bush_cluster (~1.8u x 1.6u x 1.05u)
# ===========================================================================

def build_prop_wildflower_bush_cluster():
    clear_scene()
    objs = []

    mat_earth = make_pbr_mat("WFB_Earth", "#47392b", roughness=0.91)
    mat_stone_l = make_pbr_mat("WFB_StoneL", "#7c776c", roughness=0.86)
    mat_stone_d = make_pbr_mat("WFB_StoneD", "#625e55", roughness=0.88)
    mat_moss = make_pbr_mat("WFB_Moss", "#507032", roughness=0.88)
    mat_bush_dark = make_pbr_mat("WFB_BushDark", "#2d4b25", roughness=0.84)
    mat_bush_mid = make_pbr_mat("WFB_BushMid", "#41682e", roughness=0.82)
    mat_bush_lit = make_pbr_mat("WFB_BushLit", "#5b8236", roughness=0.81)
    mat_fern = make_pbr_mat("WFB_Fern", "#4d7833", roughness=0.80)
    mat_fern_b = make_pbr_mat("WFB_FernB", "#628b3b", roughness=0.80)
    mat_twig = make_pbr_mat("WFB_Twig", "#4e3927", roughness=0.88)
    mat_yellow = make_pbr_mat("WFB_FlwYellow", "#eab92c", roughness=0.74)
    mat_purple = make_pbr_mat("WFB_FlwPurple", "#8552b3", roughness=0.75)
    mat_lavender = make_pbr_mat("WFB_FlwLav", "#a575cf", roughness=0.75)
    mat_pollen = make_pbr_mat("WFB_Pollen", "#cf7d1b", roughness=0.76)

    # 1. Organic earth patch (~1.76u x 1.52u, thin and grounded at Z=0)
    objs.append(add_ground_earth_pad("WFB_EarthPad", (0.0, 0.0, 0.0), 0.86, 0.74, 0.058, mat_earth, seed=101))

    # 2. Mossy Pyrenean fieldstones nestled around the bush edges
    stones = [
        ("WFB_Stone0", (-0.56, -0.34, 0.0), (0.24, 0.19, 0.18), 18, mat_stone_l, 11),
        ("WFB_Stone1", (0.54, -0.30, 0.0), (0.22, 0.17, 0.15), -26, mat_stone_d, 12),
        ("WFB_Stone2", (-0.64, 0.14, 0.0), (0.17, 0.15, 0.13), 42, mat_stone_d, 13),
        ("WFB_Stone3", (0.20, -0.50, 0.0), (0.14, 0.11, 0.09), 12, mat_stone_l, 14),
    ]
    for sname, spos, srad, syaw, smat, sseed in stones:
        objs.append(add_craggy_rock(sname, spos, srad, smat, rot_deg(0, 0, syaw), seed=sseed, subdivs=2, flat_base=True))
    # Moss cushions hugging the larger stones and forest patch
    objs.append(add_moss_pad("WFB_Moss0", (-0.54, -0.31, 0.14), 0.17, 0.13, 0.065, mat_moss, seed=21, rot_z=15))
    objs.append(add_moss_pad("WFB_Moss1", (0.52, -0.28, 0.12), 0.15, 0.12, 0.055, mat_moss, seed=22, rot_z=-20))
    objs.append(add_moss_pad("WFB_Moss2", (-0.06, -0.44, 0.045), 0.24, 0.16, 0.06, mat_moss, seed=23, rot_z=30))

    # 3. Layered rounded mossy-green bramble bushes (3 staggered overlapping dome clusters)
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_lit = bmesh.new()

    # Deep base/shadow foliage lobes (anchor the silhouette solidly into the earth, lush asymmetrical hedgerow)
    dark_lobes = [
        ((-0.02, 0.12, 0.34), (0.46, 0.39, 0.34), 31),
        ((-0.42, 0.02, 0.28), (0.38, 0.32, 0.28), 32),
        ((0.40, 0.08, 0.27), (0.38, 0.32, 0.27), 33),
        ((0.10, -0.18, 0.24), (0.34, 0.27, 0.23), 34),
        ((-0.20, 0.30, 0.31), (0.35, 0.28, 0.29), 35),
    ]
    for pos, rad, sd in dark_lobes:
        add_foliage_lobe(bm_dark, pos, rad, seed=sd, subdivs=2)

    # Mid-tone rounded bramble crown lobes
    mid_lobes = [
        ((-0.04, 0.14, 0.62), (0.37, 0.33, 0.30), 41),
        ((-0.40, 0.06, 0.48), (0.32, 0.28, 0.26), 42),
        ((0.38, 0.04, 0.44), (0.31, 0.27, 0.24), 43),
        ((0.12, -0.16, 0.38), (0.27, 0.23, 0.21), 44),
        ((-0.20, -0.16, 0.37), (0.26, 0.22, 0.21), 45),
        ((0.20, 0.24, 0.52), (0.29, 0.25, 0.25), 46),
    ]
    for pos, rad, sd in mid_lobes:
        add_foliage_lobe(bm_mid, pos, rad, seed=sd, subdivs=2)

    # Sunlit mossy upper sprout tufts (peaks right around Z = 1.00..1.04u!)
    lit_lobes = [
        ((-0.02, 0.12, 0.84), (0.23, 0.21, 0.19), 51),
        ((-0.34, 0.08, 0.68), (0.22, 0.19, 0.18), 52),
        ((0.32, 0.10, 0.62), (0.21, 0.18, 0.17), 53),
        ((0.06, -0.12, 0.53), (0.18, 0.16, 0.15), 54),
        ((0.46, -0.06, 0.36), (0.18, 0.16, 0.15), 55),
    ]
    for pos, rad, sd in lit_lobes:
        add_foliage_lobe(bm_lit, pos, rad, seed=sd, subdivs=2)

    objs.append(make_bmesh_obj("WFB_BushDark", bm_dark, mat_bush_dark, smooth=False))
    objs.append(make_bmesh_obj("WFB_BushMid", bm_mid, mat_bush_mid, smooth=False))
    objs.append(make_bmesh_obj("WFB_BushLit", bm_lit, mat_bush_lit, smooth=False))

    # Subtle woody bramble stems poking gently out of the undergrowth
    bm_twig = bmesh.new()
    twig_specs = [
        ((-0.10, 0.08, 0.12), (-0.42, -0.12, 0.56)),
        ((0.05, 0.12, 0.15), (0.38, 0.26, 0.64)),
        ((0.02, 0.04, 0.16), (-0.12, -0.34, 0.44)),
        ((0.14, 0.08, 0.14), (0.50, -0.02, 0.46)),
    ]
    for p0, p1 in twig_specs:
        bm_add_cyl_between(bm_twig, p0, p1, 0.016, 0.007, segs=6)
    objs.append(make_bmesh_obj("WFB_BrambleTwigs", bm_twig, mat_twig, smooth=True))

    # 4. Radiating woodland fern rosettes + meadow grass tufts
    bm_fern1 = bmesh.new()
    bm_fern2 = bmesh.new()
    add_fern_rosette_bm(bm_fern1, (-0.42, -0.44, 0.04), count=7, length=0.44, width=0.105, pitch_deg=34, seed=61)
    add_fern_rosette_bm(bm_fern2, (0.48, -0.36, 0.04), count=7, length=0.42, width=0.10, pitch_deg=36, seed=62)
    add_fern_rosette_bm(bm_fern1, (-0.54, 0.34, 0.04), count=6, length=0.40, width=0.095, pitch_deg=38, seed=63)
    add_fern_rosette_bm(bm_fern2, (0.44, 0.38, 0.04), count=6, length=0.38, width=0.092, pitch_deg=35, seed=64)
    # Meadow grass blades tucked around front & back
    for gx, gy, sd in [(-0.22, -0.52, 71), (0.32, -0.48, 72), (0.04, 0.56, 73), (-0.62, -0.08, 74), (0.64, 0.08, 75)]:
        add_grass_tuft_bm(bm_fern2, (gx, gy, 0.03), blades=7, height=0.22, spread=0.11, width=0.017, seed=sd)
    objs.append(make_bmesh_obj("WFB_FernsA", bm_fern1, mat_fern, smooth=False))
    objs.append(make_bmesh_obj("WFB_FernsB", bm_fern2, mat_fern_b, smooth=False))

    # 5. Pops of yellow & purple alpine wildflowers emerging naturally across bush & meadow!
    bm_stems = bmesh.new()
    bm_flw_y = bmesh.new()
    bm_flw_p = bmesh.new()
    bm_flw_l = bmesh.new()
    bm_pollen = bmesh.new()

    yellow_flowers = [
        ((-0.24, -0.32, 0.22), (-0.30, -0.44, 0.44), 0.062, 81),
        ((-0.14, -0.34, 0.20), (-0.18, -0.48, 0.38), 0.056, 82),
        ((0.28, -0.22, 0.32), (0.38, -0.32, 0.52), 0.060, 83),
        ((0.18, -0.26, 0.26), (0.24, -0.40, 0.42), 0.052, 84),
        ((-0.44, 0.06, 0.38), (-0.56, 0.04, 0.58), 0.058, 85),
        ((0.06, 0.32, 0.56), (0.12, 0.44, 0.78), 0.060, 86),
        ((-0.10, 0.14, 0.72), (-0.16, 0.06, 0.96), 0.056, 87),
    ]
    for bp, tp, fr, sd in yellow_flowers:
        add_wildflower_bm(bm_stems, bm_flw_y, bm_pollen, bp, tp, flower_r=fr, petals=5, seed=sd)

    purple_flowers = [
        ((0.04, -0.24, 0.34), (0.02, -0.38, 0.56), 0.064, 91, bm_flw_p),
        ((-0.06, -0.20, 0.42), (-0.12, -0.32, 0.66), 0.058, 92, bm_flw_l),
        ((0.36, 0.16, 0.42), (0.48, 0.22, 0.64), 0.062, 93, bm_flw_p),
        ((0.26, 0.12, 0.56), (0.34, 0.16, 0.78), 0.056, 94, bm_flw_l),
        ((-0.34, 0.24, 0.44), (-0.44, 0.34, 0.66), 0.060, 95, bm_flw_p),
        ((0.04, 0.12, 0.80), (0.08, 0.06, 1.02), 0.058, 96, bm_flw_l),
        ((0.52, -0.10, 0.24), (0.64, -0.14, 0.42), 0.054, 97, bm_flw_p),
    ]
    for bp, tp, fr, sd, btarget in purple_flowers:
        add_wildflower_bm(bm_stems, btarget, bm_pollen, bp, tp, flower_r=fr, petals=5, seed=sd)

    objs.append(make_bmesh_obj("WFB_FlowerStems", bm_stems, mat_fern, smooth=True))
    objs.append(make_bmesh_obj("WFB_FlowersYellow", bm_flw_y, mat_yellow, smooth=False))
    objs.append(make_bmesh_obj("WFB_FlowersPurple", bm_flw_p, mat_purple, smooth=False))
    objs.append(make_bmesh_obj("WFB_FlowersLav", bm_flw_l, mat_lavender, smooth=False))
    objs.append(make_bmesh_obj("WFB_FlowerPollen", bm_pollen, mat_pollen, smooth=True))

    return export_prop("prop_wildflower_bush_cluster", objs, target_min_z=0.0, mobile_target_tris=4500)


# ===========================================================================
# PROP 2: prop_fallen_log_stump (~2.4u x 1.3u x 0.95u)
# ===========================================================================

def build_prop_fallen_log_stump():
    clear_scene()
    objs = []

    mat_earth = make_pbr_mat("FLS_Earth", "#403326", roughness=0.91)
    mat_bark = make_pbr_mat("FLS_Bark", "#4d3b2c", roughness=0.90)
    mat_bark_d = make_pbr_mat("FLS_BarkDark", "#3c2d21", roughness=0.91)
    mat_cut = make_pbr_mat("FLS_CutWood", "#c4a374", roughness=0.84)
    mat_heart = make_pbr_mat("FLS_HeartWood", "#8d6a42", roughness=0.86)
    mat_moss = make_pbr_mat("FLS_Moss", "#4c6e30", roughness=0.88)
    mat_moss_l = make_pbr_mat("FLS_MossLight", "#63863b", roughness=0.87)
    mat_shroom_top = make_pbr_mat("FLS_ShroomTop", "#de9650", roughness=0.76)
    mat_shroom_pale = make_pbr_mat("FLS_ShroomPale", "#e6c38d", roughness=0.77)
    mat_shroom_gill = make_pbr_mat("FLS_ShroomGill", "#eee2c8", roughness=0.80)
    mat_stone = make_pbr_mat("FLS_Stone", "#706c64", roughness=0.87)
    mat_fern = make_pbr_mat("FLS_Fern", "#4b7531", roughness=0.81)
    mat_fern_b = make_pbr_mat("FLS_FernB", "#60883a", roughness=0.81)

    # 1. Forest floor humus & pine-needle patch (~2.38u x 1.28u)
    objs.append(add_ground_earth_pad("FLS_EarthPad", (0.0, 0.0, 0.0), 1.18, 0.62, 0.052, mat_earth, seed=201))

    # 2. Bark-textured fallen mossy pine trunk spanning across X
    bm_log = bmesh.new()
    log_pts = [
        Vector((-1.08, -0.06, 0.22)),
        Vector((-0.65, -0.10, 0.21)),
        Vector((-0.18, -0.13, 0.19)),
        Vector((0.28, -0.10, 0.18)),
        Vector((0.72, -0.03, 0.16)),
        Vector((1.08, 0.04, 0.15)),
    ]
    log_rads = [0.245, 0.232, 0.218, 0.200, 0.182, 0.162]
    add_bark_log_bm(bm_log, log_pts, log_rads, segs=16, flutes=9, flute_amp=0.078, seed=205, cap_start=True, cap_end=True)

    # Broken/gnarled pine branch stubs jutting organically off the fallen trunk
    stub_paths = [
        ([Vector((-0.44, -0.10, 0.28)), Vector((-0.36, -0.24, 0.50)), Vector((-0.28, -0.32, 0.66))], [0.068, 0.048, 0.024]),
        ([Vector((0.24, -0.06, 0.26)), Vector((0.40, 0.14, 0.48)), Vector((0.52, 0.24, 0.64))], [0.062, 0.042, 0.022]),
        ([Vector((0.68, -0.05, 0.23)), Vector((0.76, -0.18, 0.44)), Vector((0.82, -0.26, 0.58))], [0.050, 0.034, 0.018]),
    ]
    for s_idx, (spts, srads) in enumerate(stub_paths):
        add_bark_log_bm(bm_log, spts, srads, segs=8, flutes=5, flute_amp=0.06, seed=210 + s_idx)

    # Butt-end splintered root flare on the -X end
    root_flares = [
        ([Vector((-0.98, -0.06, 0.20)), Vector((-1.15, -0.20, 0.10))], [0.085, 0.035]),
        ([Vector((-0.98, -0.04, 0.26)), Vector((-1.16, 0.08, 0.36))], [0.075, 0.030]),
    ]
    for r_idx, (rpts, rrads) in enumerate(root_flares):
        add_bark_log_bm(bm_log, rpts, rrads, segs=8, flutes=4, flute_amp=0.07, seed=220 + r_idx)

    objs.append(make_bmesh_obj("FLS_FallenTrunk", bm_log, mat_bark, smooth=False))

    # Cut/exposed pale wood caps cleanly flush/proud on both capped ends of the trunk!
    objs.append(add_faceted_cylinder(
        "FLS_LogEndL", Vector((-1.085, -0.06, 0.22)), 0.212, 0.212, 0.024,
        rot_deg(0, 90, -5), mat_cut, segs=14, bevel=0.004, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "FLS_LogEndL_Heart", Vector((-1.100, -0.06, 0.22)), 0.11, 0.11, 0.010,
        rot_deg(0, 90, -5), mat_heart, segs=12, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "FLS_LogEndR", Vector((1.085, 0.041, 0.15)), 0.138, 0.138, 0.024,
        rot_deg(0, 90, 11), mat_cut, segs=14, bevel=0.004, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "FLS_LogEndR_Heart", Vector((1.098, 0.044, 0.15)), 0.072, 0.072, 0.010,
        rot_deg(0, 90, 11), mat_heart, segs=12, bevel=0.002, smooth=False,
    ))

    # 3. Adjacent sawed pine tree stump (with flared roots gripping earth + concentric growth rings)
    stump_xy = (-0.52, 0.28)
    bm_stump = bmesh.new()
    stump_pts = [
        Vector((stump_xy[0], stump_xy[1], 0.00)),
        Vector((stump_xy[0], stump_xy[1], 0.16)),
        Vector((stump_xy[0] + 0.01, stump_xy[1] + 0.01, 0.36)),
        Vector((stump_xy[0] + 0.02, stump_xy[1] + 0.01, 0.56)),
    ]
    stump_rads = [0.30, 0.24, 0.21, 0.205]
    add_bark_log_bm(bm_stump, stump_pts, stump_rads, segs=16, flutes=10, flute_amp=0.09, seed=230, cap_start=True, cap_end=False)

    # 5 flared buttress roots gripping down into the soil
    for ri in range(5):
        ang = math.radians(ri * 72 + 18)
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        r_pts = [
            Vector((stump_xy[0], stump_xy[1], 0.19)) + d * 0.17,
            Vector((stump_xy[0], stump_xy[1], 0.09)) + d * 0.31,
            Vector((stump_xy[0], stump_xy[1], 0.03)) + d * 0.43,
        ]
        add_bark_log_bm(bm_stump, r_pts, [0.085, 0.060, 0.030], segs=7, flutes=4, flute_amp=0.06, seed=235 + ri)

    # Tall picturesque dead pine snag/sprout rising from back edge of stump to ~0.92u!
    snag_pts = [
        Vector((stump_xy[0] - 0.12, stump_xy[1] + 0.08, 0.42)),
        Vector((stump_xy[0] - 0.17, stump_xy[1] + 0.12, 0.68)),
        Vector((stump_xy[0] - 0.20, stump_xy[1] + 0.10, 0.91)),
    ]
    add_bark_log_bm(bm_stump, snag_pts, [0.052, 0.034, 0.016], segs=8, flutes=5, flute_amp=0.07, seed=244)
    objs.append(make_bmesh_obj("FLS_TreeStump", bm_stump, mat_bark_d, smooth=False))

    # Sawed pale stump top disc + raised heartwood ring
    objs.append(add_faceted_cylinder(
        "FLS_StumpTop", Vector((stump_xy[0] + 0.02, stump_xy[1] + 0.01, 0.558)),
        0.192, 0.188, 0.022, None, mat_cut, segs=16, bevel=0.004, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "FLS_StumpHeart", Vector((stump_xy[0] + 0.02, stump_xy[1] + 0.01, 0.570)),
        0.108, 0.104, 0.008, None, mat_heart, segs=14, bevel=0.002, smooth=False,
    ))

    # 4. Lush moss cushions draped across the top of the fallen trunk & stump roots
    moss_specs = [
        ("FLS_Moss0", (-0.68, -0.09, 0.40), 0.26, 0.14, 0.068, mat_moss, 251, -6),
        ("FLS_Moss1", (-0.12, -0.12, 0.37), 0.30, 0.14, 0.074, mat_moss_l, 252, 4),
        ("FLS_Moss2", (0.46, -0.06, 0.33), 0.25, 0.12, 0.062, mat_moss, 253, 12),
        ("FLS_Moss3", (-0.30, 0.26, 0.14), 0.19, 0.15, 0.065, mat_moss_l, 254, 24),
        ("FLS_Moss4", (-0.72, 0.22, 0.12), 0.17, 0.14, 0.058, mat_moss, 255, -18),
    ]
    for mname, mpos, mrx, mry, mh, mmat, msd, mrz in moss_specs:
        objs.append(add_moss_pad(mname, mpos, mrx, mry, mh, mmat, seed=msd, rot_z=mrz))

    # 5. Pale orange & cream tiered shelf mushrooms (polypore brackets) on the log & stump!
    bm_sh_orange = bmesh.new()
    bm_sh_cream = bmesh.new()
    bm_sh_gill = bmesh.new()

    shelf_specs = [
        # Cluster 1 on front-left of fallen log
        (Vector((-0.48, -0.28, 0.25)), Vector((-0.15, -1.0, 0.0)), 0.152, 0.030, bm_sh_orange, 261),
        (Vector((-0.34, -0.29, 0.18)), Vector((0.08, -1.0, 0.0)), 0.128, 0.026, bm_sh_cream, 262),
        (Vector((-0.56, -0.27, 0.15)), Vector((-0.25, -1.0, 0.0)), 0.108, 0.023, bm_sh_cream, 263),
        # Cluster 2 on front-right of fallen log
        (Vector((0.28, -0.25, 0.24)), Vector((0.10, -1.0, 0.0)), 0.145, 0.029, bm_sh_orange, 264),
        (Vector((0.42, -0.23, 0.17)), Vector((0.22, -1.0, 0.0)), 0.118, 0.024, bm_sh_cream, 265),
        (Vector((0.16, -0.26, 0.15)), Vector((-0.12, -1.0, 0.0)), 0.102, 0.022, bm_sh_orange, 266),
        # Cluster 3 on back/side of log & tree stump
        (Vector((0.02, 0.06, 0.26)), Vector((0.10, 1.0, 0.0)), 0.132, 0.027, bm_sh_cream, 267),
        (Vector((-0.33, 0.24, 0.37)), Vector((0.92, -0.38, 0.0)), 0.138, 0.028, bm_sh_orange, 268),
        (Vector((-0.35, 0.34, 0.28)), Vector((0.88, 0.45, 0.0)), 0.112, 0.024, bm_sh_cream, 269),
    ]
    for orig, odir, rad, thk, bm_t, sd in shelf_specs:
        bm_add_shelf_mushroom(bm_t, bm_sh_gill, orig, odir, radius=rad, thickness=thk, seed=sd)

    # Also 3 tiny charming woodland button toadstools near the stump roots!
    bm_stem_t = bmesh.new()
    for tx, ty, th, cr in [(-0.18, 0.32, 0.11, 0.048), (-0.11, 0.37, 0.085, 0.036), (-0.82, 0.34, 0.10, 0.044)]:
        bm_add_cyl_between(bm_stem_t, (tx, ty, 0.02), (tx + 0.008, ty - 0.006, 0.02 + th), 0.012, 0.009, segs=7)
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=2, radius=cr)
        for v in tmp.verts:
            v.co.z = v.co.z * 0.55 if v.co.z > 0 else v.co.z * 0.12
            v.co += Vector((tx + 0.008, ty - 0.006, 0.02 + th))
        vmap = [bm_sh_orange.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                bm_sh_orange.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()

    objs.append(make_bmesh_obj("FLS_ShelfOrange", bm_sh_orange, mat_shroom_top, smooth=False))
    objs.append(make_bmesh_obj("FLS_ShelfCream", bm_sh_cream, mat_shroom_pale, smooth=False))
    objs.append(make_bmesh_obj("FLS_ShelfGills", bm_sh_gill, mat_shroom_gill, smooth=False))
    objs.append(make_bmesh_obj("FLS_ToadStems", bm_stem_t, mat_shroom_gill, smooth=True))

    # 6. Forest rocks & radiating woodland ferns
    rocks = [
        ("FLS_Rock0", (0.76, 0.28, 0.0), (0.22, 0.17, 0.16), 24, 271),
        ("FLS_Rock1", (-0.96, 0.22, 0.0), (0.18, 0.15, 0.13), -18, 272),
        ("FLS_Rock2", (0.04, -0.44, 0.0), (0.16, 0.13, 0.10), 40, 273),
        ("FLS_Rock3", (0.98, -0.24, 0.0), (0.14, 0.12, 0.09), -35, 274),
    ]
    for rname, rpos, rrad, ryaw, rsd in rocks:
        objs.append(add_craggy_rock(rname, rpos, rrad, mat_stone, rot_deg(0, 0, ryaw), seed=rsd, subdivs=2, flat_base=True))

    bm_f1 = bmesh.new()
    bm_f2 = bmesh.new()
    add_fern_rosette_bm(bm_f1, (-0.12, 0.24, 0.04), count=7, length=0.45, width=0.105, pitch_deg=38, seed=281)
    add_fern_rosette_bm(bm_f2, (0.56, 0.28, 0.04), count=7, length=0.42, width=0.100, pitch_deg=36, seed=282)
    add_fern_rosette_bm(bm_f1, (-0.84, -0.34, 0.04), count=6, length=0.38, width=0.092, pitch_deg=34, seed=283)
    add_fern_rosette_bm(bm_f2, (0.64, -0.32, 0.04), count=6, length=0.36, width=0.088, pitch_deg=35, seed=284)
    for gx, gy, sd in [(0.24, 0.34, 291), (-0.42, -0.42, 292), (0.94, 0.18, 293)]:
        add_grass_tuft_bm(bm_f2, (gx, gy, 0.03), blades=6, height=0.20, spread=0.10, width=0.016, seed=sd)
    objs.append(make_bmesh_obj("FLS_FernsA", bm_f1, mat_fern, smooth=False))
    objs.append(make_bmesh_obj("FLS_FernsB", bm_f2, mat_fern_b, smooth=False))

    return export_prop("prop_fallen_log_stump", objs, target_min_z=0.0, mobile_target_tris=4500)


# ===========================================================================
# PROP 3: prop_stone_milestone_cairn (~1.2u x 1.2u x 1.45u)
# ===========================================================================

def build_prop_stone_milestone_cairn():
    clear_scene()
    objs = []

    mat_earth = make_pbr_mat("SMC_Earth", "#574b3c", roughness=0.91)
    mat_limestone = make_pbr_mat("SMC_Limestone", "#9a9384", roughness=0.85)
    mat_limestone_w = make_pbr_mat("SMC_LimeWarm", "#888072", roughness=0.87)
    mat_recess = make_pbr_mat("SMC_Recess", "#686257", roughness=0.90)
    mat_carving = make_pbr_mat("SMC_Carving", "#b0a999", roughness=0.83)
    mat_cairn_a = make_pbr_mat("SMC_CairnA", "#78746b", roughness=0.88)
    mat_cairn_b = make_pbr_mat("SMC_CairnB", "#636059", roughness=0.89)
    mat_moss = make_pbr_mat("SMC_Moss", "#506f33", roughness=0.88)
    mat_grass = make_pbr_mat("SMC_Grass", "#5f7d38", roughness=0.84)
    mat_flower = make_pbr_mat("SMC_Bloom", "#e4b632", roughness=0.76)

    # 1. Compact roadside gravel & earth mound (~1.16u x 1.14u)
    objs.append(add_ground_earth_pad("SMC_BaseEarth", (0.0, 0.0, 0.0), 0.58, 0.56, 0.055, mat_earth, seed=301))

    # 2. Carved tapered limestone milepost (slightly offset back-left so cairn nestles front-right!)
    px, py = -0.10, 0.06
    bm_post = bmesh.new()

    # Rough-hewn stepped base plinth (grounded cleanly)
    bm_add_chamfer_box(bm_post, (px, py, 0.11), (0.48, 0.44, 0.22), bevel=0.022, segs=2)
    bm_add_chamfer_box(bm_post, (px, py, 0.25), (0.41, 0.37, 0.09), bevel=0.016, segs=1)

    # Tapered monolithic limestone shaft (custom beveled 8-sided chamfered prism from Z=0.28 to Z=1.24)
    # Using slightly weathered organic vertex jitter so it feels medieval hand-dressed!
    rng = random.Random(305)
    z_levels = [
        (0.28, 0.175, 0.150),
        (0.54, 0.168, 0.144),
        (0.84, 0.158, 0.136),
        (1.12, 0.148, 0.128),
        (1.24, 0.142, 0.122),
        (1.34, 0.115, 0.098),  # arched domed top shoulder
        (1.41, 0.068, 0.058),
        (1.44, 0.025, 0.022),  # gently rounded medieval crown (~1.44u!)
    ]
    # 8-vertex chamfered rectangle profile
    prof = [
        (-1.0, -0.76), (-0.76, -1.0), (0.76, -1.0), (1.0, -0.76),
        (1.0, 0.76), (0.76, 1.0), (-0.76, 1.0), (-1.0, 0.76),
    ]
    shaft_rings = []
    for li, (zl, rx, ry) in enumerate(z_levels):
        ring = []
        for ux, uy in prof:
            jit = 0.004 if 0 < li < len(z_levels) - 2 else 0.0
            vx = px + ux * rx + rng.uniform(-jit, jit)
            vy = py + uy * ry + rng.uniform(-jit, jit)
            ring.append(bm_post.verts.new(Vector((vx, vy, zl))))
        shaft_rings.append(ring)
    for li in range(len(shaft_rings) - 1):
        ra, rb = shaft_rings[li], shaft_rings[li + 1]
        for k in range(8):
            nk = (k + 1) % 8
            bm_post.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_post.faces.new(shaft_rings[-1])
    bm_post.faces.new(list(reversed(shaft_rings[0])))

    # Carved weathered necking collar moulding band below crown
    bm_add_chamfer_box(bm_post, (px, py, 1.19), (0.315, 0.275, 0.048), bevel=0.012, segs=1)
    objs.append(make_bmesh_obj("SMC_Milepost", bm_post, mat_limestone, smooth=False))

    # Recessed dark-stone carved tablet backing panels on front (-Y) — offset proud by 0.012 so zero Z-fighting!
    bm_tab = bmesh.new()
    # Upper cross tablet backing (Z = 0.78..1.10)
    bm_add_chamfer_box(bm_tab, (px, py - 0.136, 0.94), (0.215, 0.022, 0.27), bevel=0.006)
    # Lower Roman numeral band backing (Z = 0.50..0.72)
    bm_add_chamfer_box(bm_tab, (px, py - 0.145, 0.61), (0.245, 0.022, 0.17), bevel=0.006)
    objs.append(make_bmesh_obj("SMC_CarvedPanels", bm_tab, mat_recess, smooth=False))

    # Proud relief medieval Pyrenean cross + Roman numeral "VII" band (offset proud by +0.026 so crisp & zero Z-fighting!)
    bm_carv = bmesh.new()
    # Frame border ribs around the Roman numeral band
    bm_add_chamfer_box(bm_carv, (px, py - 0.156, 0.70), (0.258, 0.018, 0.020), bevel=0.004)
    bm_add_chamfer_box(bm_carv, (px, py - 0.156, 0.52), (0.258, 0.018, 0.020), bevel=0.004)

    # Bold carved Pyrenean cross in upper panel (Z = 0.82..1.06, front face at py - 0.158)
    cy = py - 0.154
    bm_add_chamfer_box(bm_carv, (px, cy, 0.94), (0.036, 0.024, 0.210), bevel=0.005)  # vertical shaft
    bm_add_chamfer_box(bm_carv, (px, cy, 0.97), (0.155, 0.024, 0.036), bevel=0.005)  # crossbar
    # Flared pattee cross arm ends for authentic Occitan/medieval stone craft
    for ex, ez, ew, eh in [
        (px, 1.045, 0.056, 0.024),
        (px, 0.835, 0.056, 0.024),
        (px - 0.075, 0.97, 0.024, 0.054),
        (px + 0.075, 0.97, 0.024, 0.054),
    ]:
        bm_add_chamfer_box(bm_carv, (ex, cy, ez), (ew, 0.024, eh), bevel=0.004)

    # Bold Roman Numeral "VII" (Seven Hearths!) inside lower band (Z = 0.55..0.67)
    ny = py - 0.162
    # 'V' on left: two angled strokes meeting at bottom
    bm_add_beam_between(bm_carv, (px - 0.088, ny, 0.665), (px - 0.052, ny, 0.555), 0.020, 0.018, up_hint=Vector((0, -1, 0)), bevel=0.003)
    bm_add_beam_between(bm_carv, (px - 0.016, ny, 0.665), (px - 0.052, ny, 0.555), 0.020, 0.018, up_hint=Vector((0, -1, 0)), bevel=0.003)
    # First 'I'
    bm_add_chamfer_box(bm_carv, (px + 0.026, ny, 0.610), (0.020, 0.018, 0.112), bevel=0.003)
    # Second 'I'
    bm_add_chamfer_box(bm_carv, (px + 0.068, ny, 0.610), (0.020, 0.018, 0.112), bevel=0.003)
    objs.append(make_bmesh_obj("SMC_ReliefCarving", bm_carv, mat_carving, smooth=False))

    # 3. Stacked fieldstone shepherd trail cairn beside & wrapping the milepost base
    # Secondary stacked cairn column at front-right (+0.26, -0.14)
    cairn_stones = [
        # Lower base tier
        ((0.26, -0.14, 0.00), (0.20, 0.18, 0.11), 15, mat_cairn_a, 321),
        ((0.24, 0.16, 0.00), (0.18, 0.16, 0.11), -28, mat_cairn_b, 322),
        ((-0.38, -0.18, 0.00), (0.16, 0.14, 0.10), 34, mat_cairn_b, 323),
        ((0.02, -0.34, 0.00), (0.15, 0.12, 0.085), -12, mat_cairn_a, 324),
        ((-0.34, 0.24, 0.00), (0.15, 0.13, 0.09), 48, mat_limestone_w, 325),
        # Stacked cairn tiers climbing at (+0.26, -0.14)
        ((0.27, -0.13, 0.11), (0.16, 0.14, 0.09), -20, mat_limestone_w, 326),
        ((0.26, -0.14, 0.20), (0.13, 0.12, 0.075), 35, mat_cairn_b, 327),
        ((0.27, -0.13, 0.28), (0.105, 0.095, 0.065), -42, mat_cairn_a, 328),
        ((0.26, -0.14, 0.35), (0.082, 0.076, 0.055), 18, mat_limestone, 329),
        ((0.26, -0.14, 0.41), (0.058, 0.054, 0.044), 60, mat_cairn_b, 330),
        # Extra leaning trail pebbles
        ((0.36, 0.06, 0.09), (0.11, 0.09, 0.065), 12, mat_cairn_a, 331),
        ((-0.30, -0.26, 0.08), (0.09, 0.08, 0.055), -24, mat_cairn_a, 332),
    ]
    for ci, (cpos, crad, cyaw, cmat, csd) in enumerate(cairn_stones):
        objs.append(add_craggy_rock(f"SMC_Cairn_{ci}", cpos, crad, cmat, rot_deg(0, 0, cyaw), seed=csd, subdivs=2, flat_base=True))

    # 4. Moss tufts & alpine roadside grass hugging the plinth & cairn crevices
    objs.append(add_moss_pad("SMC_Moss0", (-0.28, -0.06, 0.19), 0.12, 0.10, 0.048, mat_moss, seed=341, rot_z=15))
    objs.append(add_moss_pad("SMC_Moss1", (0.12, 0.22, 0.10), 0.15, 0.12, 0.052, mat_moss, seed=342, rot_z=-25))
    objs.append(add_moss_pad("SMC_Moss2", (-0.12, 0.15, 1.24), 0.11, 0.09, 0.036, mat_moss, seed=343, rot_z=10))
    objs.append(add_moss_pad("SMC_Moss3", (0.04, -0.28, 0.075), 0.14, 0.10, 0.045, mat_moss, seed=344, rot_z=30))

    bm_g = bmesh.new()
    for gx, gy, sd in [(-0.36, -0.30, 351), (0.42, -0.22, 352), (0.34, 0.28, 353), (-0.42, 0.06, 354), (-0.08, -0.42, 355)]:
        add_grass_tuft_bm(bm_g, (gx, gy, 0.03), blades=7, height=0.22, spread=0.10, width=0.015, seed=sd)
    objs.append(make_bmesh_obj("SMC_GrassTufts", bm_g, mat_grass, smooth=False))

    # A few tiny golden roadside blooms near the cairn base
    bm_fst = bmesh.new()
    bm_fpt = bmesh.new()
    bm_fpl = bmesh.new()
    for bp, tp, sd in [
        ((-0.34, -0.28, 0.05), (-0.38, -0.34, 0.24), 361),
        ((-0.26, -0.32, 0.05), (-0.28, -0.38, 0.21), 362),
        ((0.40, -0.20, 0.05), (0.45, -0.25, 0.23), 363),
    ]:
        add_wildflower_bm(bm_fst, bm_fpt, bm_fpl, bp, tp, flower_r=0.042, petals=5, seed=sd)
    objs.append(make_bmesh_obj("SMC_RoadStems", bm_fst, mat_grass, smooth=True))
    objs.append(make_bmesh_obj("SMC_RoadBlooms", bm_fpt, mat_flower, smooth=False))
    objs.append(make_bmesh_obj("SMC_RoadPollen", bm_fpl, mat_earth, smooth=True))

    return export_prop("prop_stone_milestone_cairn", objs, target_min_z=0.0, mobile_target_tris=4500)


# ===========================================================================
# PROP 4: prop_campfire_traveler (~2.0u x 2.0u x 1.30u)
# ===========================================================================

def build_prop_campfire_traveler():
    clear_scene()
    objs = []

    mat_earth = make_pbr_mat("CFT_Earth", "#4c3f30", roughness=0.91)
    mat_ash = make_pbr_mat("CFT_Ash", "#252220", roughness=0.92)
    mat_stone_soot = make_pbr_mat("CFT_StoneSoot", "#3d3b3a", roughness=0.88)
    mat_stone_warm = make_pbr_mat("CFT_StoneWarm", "#54504b", roughness=0.87)
    mat_wood_bark = make_pbr_mat("CFT_Bark", "#533c29", roughness=0.89)
    mat_wood_split = make_pbr_mat("CFT_SplitWood", "#a88358", roughness=0.84)
    mat_char = make_pbr_mat("CFT_CharWood", "#261f1c", roughness=0.92)
    mat_ember = make_pbr_mat("CFT_Ember", "#ff6814", roughness=0.50, emission_hex="#ff6410", emission_strength=2.6, mobile_mat_type=3)
    mat_flame = make_pbr_mat("CFT_Flame", "#ffa224", roughness=0.45, emission_hex="#ff9a1c", emission_strength=3.0, mobile_mat_type=3)
    mat_iron = make_pbr_mat("CFT_Iron", "#2d2f34", metallic=0.68, roughness=0.46, mobile_mat_type=1)
    mat_stew = make_pbr_mat("CFT_Stew", "#8c5223", roughness=0.58)
    mat_veg = make_pbr_mat("CFT_StewVeg", "#507430", roughness=0.78)
    mat_wool = make_pbr_mat("CFT_WoolRed", "#7e392d", roughness=0.90)
    mat_wool_trim = make_pbr_mat("CFT_WoolCream", "#c7ba9a", roughness=0.88)
    mat_leather = make_pbr_mat("CFT_Leather", "#4b301f", roughness=0.80)
    mat_brass = make_pbr_mat("CFT_Brass", "#b58b3c", metallic=0.72, roughness=0.38, mobile_mat_type=1)
    mat_clay = make_pbr_mat("CFT_ClayMug", "#9e5c3b", roughness=0.80)
    mat_grass = make_pbr_mat("CFT_Grass", "#567234", roughness=0.85)

    # 1. Earth clearing pad (~1.96u x 1.94u) + proud dark ash bed in center
    objs.append(add_ground_earth_pad("CFT_EarthPad", (0.0, 0.0, 0.0), 0.98, 0.96, 0.042, mat_earth, seed=401))
    objs.append(add_ground_earth_pad("CFT_AshBed", (0.0, -0.02, 0.015), 0.36, 0.35, 0.048, mat_ash, seed=402, segs=20))

    # 2. Ring of 12 soot-blackened river stones around the fire pit
    n_stones = 12
    ring_r = 0.40
    for i in range(n_stones):
        a = (2.0 * math.pi * i / n_stones) + (0.08 if i % 2 else -0.06)
        sx = math.cos(a) * ring_r
        sy = -0.02 + math.sin(a) * ring_r
        smat = mat_stone_soot if (i % 3 != 0) else mat_stone_warm
        objs.append(add_craggy_rock(
            f"CFT_RingStone_{i}", (sx, sy, 0.01),
            (0.115 if i % 2 == 0 else 0.102, 0.095, 0.095 if i % 2 == 0 else 0.082),
            smat, rot_deg(0, 0, math.degrees(a) + 20), seed=410 + i, subdivs=2, flat_base=True,
        ))

    # 3. Glowing orange-amber coals, flame tongues & crossed firewood logs
    bm_coal = bmesh.new()
    bm_char = bmesh.new()
    rng = random.Random(425)
    for ci in range(18):
        r = rng.uniform(0.0, 0.24)
        a = rng.uniform(0, 6.28)
        cx, cy = math.cos(a) * r, -0.02 + math.sin(a) * r
        cz = 0.068 + (0.24 - r) * 0.24
        cr = rng.uniform(0.032, 0.058)
        target = bm_coal if (ci % 3 != 0) else bm_char
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=cr)
        for v in tmp.verts:
            v.co.z *= 0.72
            v.co += Vector((cx, cy, cz))
        vmap = [target.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                target.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()
    objs.append(make_bmesh_obj("CFT_GlowingCoals", bm_coal, mat_ember, smooth=False))
    objs.append(make_bmesh_obj("CFT_CharLumps", bm_char, mat_char, smooth=False))

    # Subtle stylized glowing flame tongues rising between the logs toward the cauldron
    bm_flame = bmesh.new()
    flame_specs = [
        ((0.0, -0.02, 0.09), (0.01, -0.01, 0.29), 0.065),
        ((-0.07, -0.05, 0.08), (-0.04, -0.03, 0.24), 0.048),
        ((0.07, 0.02, 0.08), (0.04, 0.00, 0.25), 0.050),
        ((0.01, -0.08, 0.08), (0.02, -0.05, 0.22), 0.042),
    ]
    for p0, p1, fr in flame_specs:
        p0v, p1v = Vector(p0), Vector(p1)
        pm = p0v.lerp(p1v, 0.45) + Vector((0.012, -0.01, 0.0))
        loft_tube(bm_flame, [p0v, pm, p1v], [fr, fr * 0.65, 0.006], segs=7, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("CFT_Flames", bm_flame, mat_flame, smooth=True))

    # Crossed firewood logs feeding into the fire pit (outer ends bark-brown, inner tips charred)
    bm_flog = bmesh.new()
    bm_fchar = bmesh.new()
    for li in range(5):
        ang = math.radians(li * 72 + 16)
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        p_out = Vector((0, -0.02, 0.085)) + d * 0.34
        p_mid = Vector((0, -0.02, 0.135)) + d * 0.14
        p_in = Vector((0, -0.02, 0.175)) - d * 0.04
        bm_add_cyl_between(bm_flog, p_out, p_mid, 0.044, 0.042, segs=8)
        bm_add_cyl_between(bm_fchar, p_mid, p_in, 0.041, 0.032, segs=8)
    objs.append(make_bmesh_obj("CFT_FireLogs", bm_flog, mat_wood_bark, smooth=False))
    objs.append(make_bmesh_obj("CFT_FireLogsChar", bm_fchar, mat_char, smooth=False))

    # 4. Forged iron tripod suspending a cast-iron stew cauldron
    bm_iron = bmesh.new()
    apex = Vector((0.0, -0.02, 1.24))
    tripod_r = 0.54
    for ti in range(3):
        ang = math.radians(ti * 120 + 30)
        foot = Vector((math.cos(ang) * tripod_r, -0.02 + math.sin(ang) * tripod_r, 0.01))
        leg_dir = (apex - foot).normalized()
        tip = apex + leg_dir * 0.075  # crossed forged finial tips peaking ~1.30u!
        bm_add_cyl_between(bm_iron, foot, tip, 0.020, 0.015, segs=8)
        # Small foot spade anchor
        bm_add_chamfer_box(bm_iron, (foot.x, foot.y, 0.025), (0.055, 0.055, 0.035), rot_deg(0, 0, math.degrees(ang)), bevel=0.006)

    # Forged collar ring binding the apex
    ring_pts = [apex + Vector((math.cos(2 * math.pi * k / 12) * 0.042, math.sin(2 * math.pi * k / 12) * 0.042, -0.02)) for k in range(13)]
    loft_tube(bm_iron, ring_pts, [0.014] * 13, segs=6, cap_start=False, cap_end=False)

    # Chain links hanging down from apex to cauldron bail handle (Z = 1.22 down to Z = 0.72)
    for ci in range(7):
        cz = 1.18 - ci * 0.072
        rot_y = 0 if (ci % 2 == 0) else 90
        # Link loop made of 2 vertical bars + caps
        bm_add_chamfer_box(bm_iron, (0.0, -0.02, cz), (0.036 if rot_y == 0 else 0.016, 0.016 if rot_y == 0 else 0.036, 0.068), bevel=0.005)

    # Cast-iron potbelly stew cauldron (Z = 0.34 .. 0.62)
    caul_z = 0.34
    caul_prof = [
        (0.00, 0.001),
        (0.02, 0.135),
        (0.09, 0.215),
        (0.17, 0.228),
        (0.24, 0.198),
        (0.27, 0.218),  # rolled lip rim
        (0.29, 0.212),
        (0.29, 0.184),  # inner lip
        (0.22, 0.178),  # inner wall down to stew level
    ]
    c_segs = 20
    c_rings = []
    for dz, rad in caul_prof:
        ring = []
        for k in range(c_segs):
            a = 2.0 * math.pi * k / c_segs
            ring.append(bm_iron.verts.new(Vector((math.cos(a) * rad, -0.02 + math.sin(a) * rad, caul_z + dz))))
        c_rings.append(ring)
    for ri in range(len(c_rings) - 1):
        ra, rb = c_rings[ri], c_rings[ri + 1]
        for k in range(c_segs):
            nk = (k + 1) % c_segs
            bm_iron.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_iron.faces.new(c_rings[-1])

    # 3 stubby cast-iron cauldron feet + arched bail handle
    for fi in range(3):
        a = math.radians(fi * 120 + 15)
        p0 = Vector((math.cos(a) * 0.14, -0.02 + math.sin(a) * 0.14, caul_z + 0.05))
        p1 = Vector((math.cos(a) * 0.16, -0.02 + math.sin(a) * 0.16, caul_z - 0.04))
        bm_add_cyl_between(bm_iron, p0, p1, 0.024, 0.016, segs=6)

    bail_pts = []
    for bk in range(11):
        ang = math.pi * bk / 10.0
        bail_pts.append(Vector((math.cos(ang) * 0.215, -0.02, caul_z + 0.26 + math.sin(ang) * 0.18)))
    loft_tube(bm_iron, bail_pts, [0.013] * len(bail_pts), segs=6, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("CFT_TripodCauldron", bm_iron, mat_iron, smooth=True))

    # Hearty golden-brown bubbling stew + herb/veg chunks inside cauldron
    objs.append(add_faceted_cylinder(
        "CFT_StewSurface", Vector((0.0, -0.02, caul_z + 0.242)),
        0.182, 0.182, 0.018, None, mat_stew, segs=16, bevel=0.003, smooth=True,
    ))
    bm_veg = bmesh.new()
    for vx, vy, vr in [(-0.06, -0.05, 0.022), (0.07, 0.02, 0.020), (0.01, -0.09, 0.018), (-0.04, 0.06, 0.019)]:
        bm_add_chamfer_box(bm_veg, (vx, vy, caul_z + 0.256), (vr * 1.4, vr * 1.2, vr * 0.8), rot_deg(12, 18, 35), bevel=0.005)
    objs.append(make_bmesh_obj("CFT_StewHerbs", bm_veg, mat_veg, smooth=False))

    # 5. Two split-log sitting benches placed welcomingly around the fire!
    bm_b_bark = bmesh.new()
    bm_b_split = bmesh.new()

    def add_split_log_bench(center_xy, yaw_deg, length=0.86, rad=0.145, seat_z=0.31):
        rm = rot_deg(0, 0, yaw_deg)
        c = Vector((center_xy[0], center_xy[1], 0.0))
        # Two short notched cradle chock logs resting on ground Z=0..0.19
        for sx in (-length * 0.34, length * 0.34):
            p0 = c + rm @ Vector((sx, -0.15, 0.085))
            p1 = c + rm @ Vector((sx, 0.15, 0.085))
            bm_add_cyl_between(bm_b_bark, p0, p1, 0.082, 0.082, segs=10)
        # Half-cylinder split log seat: flat pale split wood top at seat_z framed by natural bark rim!
        segs = 10
        rings_b = []
        for ex in (-length * 0.5, length * 0.5):
            ring = []
            for k in range(segs + 1):
                a = math.pi + math.pi * k / segs  # bottom half semicircle
                ly = math.cos(a) * rad
                lz = seat_z + math.sin(a) * rad
                ring.append(bm_b_bark.verts.new(c + rm @ Vector((ex, ly, lz))))
            rings_b.append(ring)
        for k in range(segs):
            bm_b_bark.faces.new((rings_b[0][k], rings_b[1][k], rings_b[1][k + 1], rings_b[0][k + 1]))
        bm_b_bark.faces.new(list(reversed(rings_b[0])))
        bm_b_bark.faces.new(rings_b[1])
        # Close flat bark chord on top at seat_z - 0.002 so bark shell is watertight
        bm_b_bark.faces.new((rings_b[0][0], rings_b[0][-1], rings_b[1][-1], rings_b[1][0]))
        # Pale split-wood heartwood surface tucked cleanly inside the rounded bark rim!
        bm_add_chamfer_box(bm_b_split, c + rm @ Vector((0.0, 0.0, seat_z + 0.006)), (length - 0.015, rad * 1.76, 0.018), rm, bevel=0.006)

    add_split_log_bench((-0.65, 0.55), yaw_deg=-36, length=0.80, rad=0.132, seat_z=0.30)
    add_split_log_bench((0.67, 0.49), yaw_deg=38, length=0.80, rad=0.132, seat_z=0.30)
    objs.append(make_bmesh_obj("CFT_BenchBark", bm_b_bark, mat_wood_bark, smooth=False))
    objs.append(make_bmesh_obj("CFT_BenchTops", bm_b_split, mat_wood_split, smooth=False))

    # Clay travel mug resting solidly centered on the left split-log bench!
    mug_pos = Vector((-0.65, 0.55, 0.0)) + rot_deg(0, 0, -36) @ Vector((-0.22, 0.0, 0.366))
    objs.append(add_faceted_cylinder("CFT_ClayMug", mug_pos, 0.044, 0.038, 0.105, None, mat_clay, segs=12, bevel=0.005, smooth=True))

    # 6. Rolled wool traveler's bedroll with cream blanket edge & leather cinch straps!
    bed_center = Vector((0.54, -0.50, 0.145))
    bed_rot = rot_deg(0, 0, -28)
    bm_wool = bmesh.new()
    bm_trim = bmesh.new()
    bm_strap = bmesh.new()
    bm_buck = bmesh.new()

    p_b0 = bed_center + bed_rot @ Vector((-0.31, 0, 0))
    p_b1 = bed_center + bed_rot @ Vector((0.31, 0, 0))
    bm_add_cyl_between(bm_wool, p_b0, p_b1, 0.125, 0.122, segs=14)
    # Cream inner wool roll ends peeking out slightly
    bm_add_cyl_between(bm_trim, bed_center + bed_rot @ Vector((-0.325, 0, 0)), bed_center + bed_rot @ Vector((-0.30, 0, 0)), 0.104, 0.108, segs=14)
    bm_add_cyl_between(bm_trim, bed_center + bed_rot @ Vector((0.30, 0, 0)), bed_center + bed_rot @ Vector((0.325, 0, 0)), 0.108, 0.104, segs=14)
    # Two leather cinch straps + brass buckles proud of the wool roll
    for sx in (-0.15, 0.15):
        s0 = bed_center + bed_rot @ Vector((sx - 0.022, 0, 0))
        s1 = bed_center + bed_rot @ Vector((sx + 0.022, 0, 0))
        bm_add_cyl_between(bm_strap, s0, s1, 0.132, 0.132, segs=14)
        bm_add_chamfer_box(bm_buck, bed_center + bed_rot @ Vector((sx, -0.130, 0.03)), (0.042, 0.018, 0.044), bed_rot, bevel=0.004)

    objs.append(make_bmesh_obj("CFT_BedrollWool", bm_wool, mat_wool, smooth=True))
    objs.append(make_bmesh_obj("CFT_BedrollCream", bm_trim, mat_wool_trim, smooth=True))
    objs.append(make_bmesh_obj("CFT_BedrollStraps", bm_strap, mat_leather, smooth=True))
    objs.append(make_bmesh_obj("CFT_BedrollBuckles", bm_buck, mat_brass, smooth=False))

    # Small neat stack of spare split firewood on front-left (-0.58, -0.44)
    bm_spare = bmesh.new()
    sp_c = Vector((-0.58, -0.44, 0.0))
    sp_r = rot_deg(0, 0, 26)
    for lx, lz in [(-0.08, 0.065), (0.0, 0.065), (0.08, 0.065), (-0.04, 0.135), (0.04, 0.135)]:
        q0 = sp_c + sp_r @ Vector((lx, -0.21, lz))
        q1 = sp_c + sp_r @ Vector((lx, 0.21, lz))
        bm_add_cyl_between(bm_spare, q0, q1, 0.042, 0.040, segs=8)
    objs.append(make_bmesh_obj("CFT_SpareFirewood", bm_spare, mat_wood_bark, smooth=False))

    # Perimeter camp grass tufts
    bm_gr = bmesh.new()
    for gx, gy, sd in [(-0.84, 0.02, 461), (0.86, -0.06, 462), (0.06, 0.84, 463), (-0.18, -0.82, 464)]:
        add_grass_tuft_bm(bm_gr, (gx, gy, 0.025), blades=6, height=0.18, spread=0.09, width=0.015, seed=sd)
    objs.append(make_bmesh_obj("CFT_CampGrass", bm_gr, mat_grass, smooth=False))

    return export_prop("prop_campfire_traveler", objs, target_min_z=0.0, mobile_target_tris=4500)


# ===========================================================================
# PROP 5: prop_wooden_dock_pier (~2.4u x 1.5u x 1.10u, deck Z=0.25, pilings Z=-0.45)
# ===========================================================================

def build_prop_wooden_dock_pier():
    clear_scene()
    objs = []

    mat_piling = make_pbr_mat("WDP_Piling", "#4e3e2f", roughness=0.90)
    mat_piling_wet = make_pbr_mat("WDP_PilingWet", "#382f25", roughness=0.84)
    mat_plank_a = make_pbr_mat("WDP_PlankA", "#6e5740", roughness=0.87)
    mat_plank_b = make_pbr_mat("WDP_PlankB", "#5e4936", roughness=0.88)
    mat_plank_c = make_pbr_mat("WDP_PlankC", "#7b634a", roughness=0.86)
    mat_rope = make_pbr_mat("WDP_Rope", "#b89f74", roughness=0.89)
    mat_wicker = make_pbr_mat("WDP_Wicker", "#9f7f4c", roughness=0.86)
    mat_wicker_d = make_pbr_mat("WDP_WickerDark", "#7e6138", roughness=0.88)
    mat_fish = make_pbr_mat("WDP_Fish", "#899daa", metallic=0.18, roughness=0.45, mobile_mat_type=0)
    mat_iron = make_pbr_mat("WDP_Iron", "#2b2d32", metallic=0.68, roughness=0.46, mobile_mat_type=1)
    mat_glow = make_pbr_mat("WDP_LanternGlow", "#ffaa30", roughness=0.40, emission_hex="#ffaa30", emission_strength=2.6, mobile_mat_type=3)

    deck_top_z = 0.25
    piling_bot_z = -0.45

    # 1. Six sturdy vertical wooden pilings reaching cleanly down to Z=-0.45!
    #    - 4 front/middle mooring bollards rise above the deck to Z=0.60..0.68
    #    - 1 rear-right corner piling rises to Z=1.10 as a river lantern post!
    bm_piling = bmesh.new()
    bm_wet = bmesh.new()

    piling_specs = [
        (-0.96, -0.56, 0.66, 0.095),  # front-left bollard
        (0.00,  -0.56, 0.23, 0.090),  # front-mid support (under deck)
        (0.96,  -0.56, 0.64, 0.095),  # front-right bollard
        (-0.96,  0.56, 0.62, 0.095),  # back-left bollard
        (0.00,   0.56, 0.23, 0.090),  # back-mid support (under deck)
        (0.96,   0.56, 1.10, 0.092),  # back-right LANTERN POST (height = 1.10u!)
    ]
    for px, py, top_z, rad in piling_specs:
        # Submerged dark-wet lower piling from Z=-0.45 to Z=0.02
        bm_add_cyl_between(bm_wet, (px, py, piling_bot_z), (px, py, 0.02), rad * 1.04, rad * 1.01, segs=12)
        # Upper weathered timber piling from Z=0.01 to top_z
        bm_add_cyl_between(bm_piling, (px, py, 0.01), (px, py, top_z - 0.03), rad, rad * 0.94, segs=12)
        # Chamfered weathered cap
        if top_z > deck_top_z + 0.05:
            bm_add_cyl_between(bm_piling, (px, py, top_z - 0.03), (px, py, top_z), rad * 0.94, rad * 0.72, segs=12)

    # Heavy sub-deck stringers (longitudinal) & cross-bearers (transverse) + diagonal underwater bracing
    for sy in (-0.48, 0.0, 0.48):
        bm_add_chamfer_box(bm_piling, (0.0, sy, 0.165), (2.28, 0.11, 0.11), bevel=0.010)
    for sx in (-0.96, 0.0, 0.96):
        bm_add_chamfer_box(bm_piling, (sx, 0.0, 0.095), (0.11, 1.24, 0.10), bevel=0.010)
    # Cross-bracing struts between piling pairs so side views look rock-solid!
    for sx in (-0.96, 0.96):
        bm_add_beam_between(bm_wet, (sx, -0.52, -0.22), (sx, 0.52, 0.08), 0.065, 0.055, bevel=0.006)
        bm_add_beam_between(bm_wet, (sx, 0.52, -0.22), (sx, -0.52, 0.08), 0.065, 0.055, bevel=0.006)
    bm_add_beam_between(bm_wet, (-0.92, -0.54, -0.20), (0.0, -0.54, 0.08), 0.065, 0.050, bevel=0.006)
    bm_add_beam_between(bm_wet, (0.0, -0.54, 0.08), (0.92, -0.54, -0.20), 0.065, 0.050, bevel=0.006)

    # Diagonal lantern post arm + brace on the tall (0.96, 0.56, 1.10) post
    arm_base = Vector((0.96, 0.56, 1.04))
    arm_tip = Vector((0.96, 0.18, 1.04))
    bm_add_beam_between(bm_piling, arm_base + Vector((0, 0.08, 0)), arm_tip, 0.068, 0.068, bevel=0.007)
    bm_add_beam_between(bm_piling, (0.96, 0.54, 0.78), (0.96, 0.30, 1.03), 0.052, 0.052, bevel=0.006)

    objs.append(make_bmesh_obj("WDP_PilingsFrame", bm_piling, mat_piling, smooth=False))
    objs.append(make_bmesh_obj("WDP_PilingsWet", bm_wet, mat_piling_wet, smooth=False))

    # 2. Weathered plank walkway (deck top cleanly at Z=0.25, 14 individual hand-laid planks)
    bm_pa = bmesh.new()
    bm_pb = bmesh.new()
    bm_pc = bmesh.new()
    bm_nails = bmesh.new()
    rng = random.Random(505)

    n_planks = 14
    x_start, x_end = -1.16, 1.16
    pitch_x = (x_end - x_start) / n_planks
    for pi in range(n_planks):
        px = x_start + (pi + 0.5) * pitch_x
        pw = pitch_x - 0.015
        plen = 1.38 + rng.uniform(-0.025, 0.025)
        pthk = 0.044
        dz = rng.uniform(-0.004, 0.004)
        ry = rng.uniform(-0.6, 0.6)
        b_target = (bm_pa, bm_pb, bm_pc)[pi % 3]
        bm_add_chamfer_box(
            b_target, (px, rng.uniform(-0.012, 0.012), deck_top_z - pthk * 0.5 + dz),
            (pw, plen, pthk), rot_deg(0, ry, rng.uniform(-0.4, 0.4)), bevel=0.006,
        )
        # Tiny iron spike heads at stringer crossings
        for ny in (-0.48, 0.48):
            bm_add_chamfer_box(bm_nails, (px, ny, deck_top_z + 0.004 + dz), (0.018, 0.018, 0.009), bevel=0.002)

    # Low timber curb rails running along front & back edges between bollards
    bm_add_chamfer_box(bm_pb, (0.0, -0.63, deck_top_z + 0.032), (1.72, 0.068, 0.064), bevel=0.008)
    bm_add_chamfer_box(bm_pb, (0.0, 0.63, deck_top_z + 0.032), (1.72, 0.068, 0.064), bevel=0.008)

    objs.append(make_bmesh_obj("WDP_PlanksA", bm_pa, mat_plank_a, smooth=False))
    objs.append(make_bmesh_obj("WDP_PlanksB", bm_pb, mat_plank_b, smooth=False))
    objs.append(make_bmesh_obj("WDP_PlanksC", bm_pc, mat_plank_c, smooth=False))

    # 3. Mooring ropes wrapped around bollards + coiled hemp rope on deck!
    bm_rope = bmesh.new()
    # Tight 4-turn mooring wrap around front-left bollard (-0.96, -0.56)
    for turn in range(4):
        z0 = 0.34 + turn * 0.036
        pts = [
            Vector((-0.96 + math.cos(2 * math.pi * k / 16) * 0.112, -0.56 + math.sin(2 * math.pi * k / 16) * 0.112, z0 + 0.009 * (k / 16.0)))
            for k in range(17)
        ]
        loft_tube(bm_rope, pts, [0.020] * len(pts), segs=6, cap_start=False, cap_end=False)
    # 3-turn wrap around front-right bollard (0.96, -0.56)
    for turn in range(3):
        z0 = 0.36 + turn * 0.036
        pts = [
            Vector((0.96 + math.cos(2 * math.pi * k / 16) * 0.112, -0.56 + math.sin(2 * math.pi * k / 16) * 0.112, z0))
            for k in range(17)
        ]
        loft_tube(bm_rope, pts, [0.020] * len(pts), segs=6, cap_start=False, cap_end=False)

    # Neat flat coiled rope resting on the deck planks at (-0.54, -0.26, deck_top_z)
    coil_pts = []
    for k in range(42):
        t = k / 41.0
        ang = t * 3.6 * 2.0 * math.pi
        rad = 0.05 + t * 0.155
        z_c = deck_top_z + 0.022 + (0.018 if t > 0.65 else 0.0)
        coil_pts.append(Vector((-0.54 + math.cos(ang) * rad, -0.26 + math.sin(ang) * rad, z_c)))
    loft_tube(bm_rope, coil_pts, [0.021] * len(coil_pts), segs=6, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("WDP_MooringRopes", bm_rope, mat_rope, smooth=True))

    # 4. Two woven wicker fish baskets (one open with silver river trout, one taller lidded creel!)
    bm_wick = bmesh.new()
    bm_wick_d = bmesh.new()

    def add_wicker_basket(cx, cy, z_base, r_bot, r_top, height, has_lid=False):
        segs = 16
        # Stacked horizontal woven reed ribs for authentic wicker texture!
        n_ribs = 7
        for ri in range(n_ribs):
            t = ri / float(n_ribs - 1)
            rz = z_base + 0.022 + t * (height - 0.044)
            rr = r_bot + (r_top - r_bot) * (t ** 0.85) + 0.012 * math.sin(t * math.pi)
            target = bm_wick if (ri % 2 == 0) else bm_wick_d
            pts = [Vector((cx + math.cos(2 * math.pi * k / segs) * rr, cy + math.sin(2 * math.pi * k / segs) * rr, rz)) for k in range(segs + 1)]
            loft_tube(target, pts, [0.020] * len(pts), segs=6, cap_start=False, cap_end=False)
        # Solid inner basket core cylinder so no see-through gaps
        bm_add_cyl_between(bm_wick_d, (cx, cy, z_base), (cx, cy, z_base + height - 0.02), r_bot * 0.92, r_top * 0.92, segs=14)
        # Rolled rim collar
        rim_pts = [Vector((cx + math.cos(2 * math.pi * k / segs) * (r_top + 0.008), cy + math.sin(2 * math.pi * k / segs) * (r_top + 0.008), z_base + height)) for k in range(segs + 1)]
        loft_tube(bm_wick, rim_pts, [0.024] * len(rim_pts), segs=6, cap_start=False, cap_end=False)
        if has_lid:
            bm_add_cyl_between(bm_wick, (cx, cy, z_base + height + 0.005), (cx, cy, z_base + height + 0.048), r_top * 1.03, r_top * 0.78, segs=14)
            bm_add_chamfer_box(bm_wick_d, (cx, cy, z_base + height + 0.056), (0.09, 0.03, 0.026), bevel=0.006)

    # Taller lidded creel at (-0.64, 0.28)
    add_wicker_basket(-0.64, 0.28, deck_top_z, 0.145, 0.165, 0.34, has_lid=True)
    # Open fish basket at (-0.28, 0.32)
    add_wicker_basket(-0.28, 0.32, deck_top_z, 0.155, 0.185, 0.24, has_lid=False)
    objs.append(make_bmesh_obj("WDP_WickerA", bm_wick, mat_wicker, smooth=True))
    objs.append(make_bmesh_obj("WDP_WickerB", bm_wick_d, mat_wicker_d, smooth=True))

    # 3 sculpted silvery Pyrenean river trout peeking out of the open fish basket!
    bm_fish = bmesh.new()
    fish_specs = [
        ((-0.26, 0.30, deck_top_z + 0.22), (-0.16, 0.18, deck_top_z + 0.32)),
        ((-0.34, 0.35, deck_top_z + 0.21), (-0.40, 0.22, deck_top_z + 0.30)),
        ((-0.22, 0.38, deck_top_z + 0.20), (-0.28, 0.44, deck_top_z + 0.29)),
    ]
    for f0, f1 in fish_specs:
        v0, v1 = Vector(f0), Vector(f1)
        fpts = [v0, v0.lerp(v1, 0.35), v0.lerp(v1, 0.72), v0.lerp(v1, 0.90), v1]
        frads = [0.015, 0.044, 0.036, 0.014, 0.034]  # flared tail fin!
        loft_tube(bm_fish, fpts, frads, segs=8, aspect_x=0.62, aspect_y=1.18, cap_start=True, cap_end=True)
    objs.append(make_bmesh_obj("WDP_RiverTrout", bm_fish, mat_fish, smooth=True))

    # 5. Warm hanging riverside lantern suspended from the tall piling arm!
    lan_x, lan_y = 0.96, 0.22
    # Iron suspension hook + chain + hexagonal lantern cage
    bm_add_cyl_between(bm_nails, (lan_x, lan_y, 1.04), (lan_x, lan_y, 0.90), 0.012, 0.012, segs=6)
    # Peaked iron roof cap (Z = 0.80 .. 0.90)
    bm_add_cyl_between(bm_nails, (lan_x, lan_y, 0.80), (lan_x, lan_y, 0.90), 0.105, 0.022, segs=6)
    # Base pan (Z = 0.60 .. 0.64) + finial
    bm_add_cyl_between(bm_nails, (lan_x, lan_y, 0.60), (lan_x, lan_y, 0.64), 0.072, 0.090, segs=6)
    bm_add_cyl_between(bm_nails, (lan_x, lan_y, 0.56), (lan_x, lan_y, 0.60), 0.012, 0.030, segs=6)
    # 4 corner iron cage ribs
    for k in range(4):
        a = math.radians(k * 90 + 45)
        r_bot, r_top = 0.072, 0.088
        bm_add_cyl_between(
            bm_nails,
            (lan_x + math.cos(a) * r_bot, lan_y + math.sin(a) * r_bot, 0.63),
            (lan_x + math.cos(a) * r_top, lan_y + math.sin(a) * r_top, 0.81),
            0.009, 0.009, segs=5,
        )
    objs.append(make_bmesh_obj("WDP_IronHardware", bm_nails, mat_iron, smooth=False))

    # Warm glowing amber glass lantern core
    objs.append(add_faceted_cylinder(
        "WDP_LanternCore", Vector((lan_x, lan_y, 0.72)),
        0.062, 0.074, 0.165, None, mat_glow, segs=6, bevel=0.004, smooth=False,
    ))

    # CRITICAL: Keep exact Z coordinates (deck top = Z=0.25, pilings bottom = Z=-0.45)!
    return export_prop("prop_wooden_dock_pier", objs, target_min_z=None, mobile_target_tris=4500)


# ===========================================================================
# PROP 6: prop_stone_retaining_steps (~2.4u wide x 1.8u deep x 1.02u tall)
# ===========================================================================

def build_prop_stone_retaining_steps():
    clear_scene()
    objs = []

    mat_stone_a = make_pbr_mat("SRS_StoneA", "#8c8578", roughness=0.86)
    mat_stone_b = make_pbr_mat("SRS_StoneB", "#7b7569", roughness=0.88)
    mat_stone_c = make_pbr_mat("SRS_StoneC", "#989082", roughness=0.85)
    mat_mortar = make_pbr_mat("SRS_Mortar", "#5d584f", roughness=0.92)
    mat_coping = make_pbr_mat("SRS_Coping", "#a29a8c", roughness=0.84)
    mat_moss = make_pbr_mat("SRS_Moss", "#4d6d32", roughness=0.88)
    mat_moss_l = make_pbr_mat("SRS_MossLight", "#60813a", roughness=0.87)
    mat_grass = make_pbr_mat("SRS_Grass", "#547234", roughness=0.84)
    mat_earth = make_pbr_mat("SRS_Earth", "#4c4032", roughness=0.91)

    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_mort = bmesh.new()
    bm_cop = bmesh.new()
    rng = random.Random(605)

    # 1. Solid inner stepped masonry core (recessed generously inside treads & risers so ZERO Z-fighting!)
    #    Stairway faces -Y (bottom step at Y = -0.82, top landing extending to Y = +0.86).
    #    4 worn stone steps: Z = 0.20, 0.40, 0.60, 0.80!
    step_specs = [
        (0.00, 0.20, -0.82, 0.84),
        (0.20, 0.40, -0.44, 0.84),
        (0.40, 0.60, -0.06, 0.84),
        (0.60, 0.80,  0.32, 0.84),
    ]
    for z0, z1, y0, y1 in step_specs:
        # Recessed 0.055u below tread tops and 0.06u behind risers so mortar only shows cleanly in joints!
        core_y0 = y0 + 0.06
        core_y1 = y1 - 0.06
        core_z1 = z1 - 0.055
        bm_add_chamfer_box(bm_mort, (0.0, (core_y0 + core_y1) * 0.5, (z0 + core_z1) * 0.5), (1.54, (core_y1 - core_y0), max(0.05, core_z1 - z0)), bevel=0.006)

    # 2. Individual hand-dressed worn limestone step treads & risers (4 steps, 3-4 slabs wide each!)
    stair_w = 1.56
    for si, (z0, z1, y0, y1) in enumerate(step_specs):
        is_top = (si == 3)
        tread_d = 0.42 if not is_top else 0.56
        tread_y = y0 + tread_d * 0.5
        tread_h = 0.092
        riser_h = (z1 - z0) - tread_h

        # Riser stone blocks cleanly underneath the tread overhang (stop below z1 - tread_h + 0.005)
        n_ris = 4
        rw = stair_w / n_ris
        for ri in range(n_ris):
            rx = -stair_w * 0.5 + (ri + 0.5) * rw
            target = (bm_sb, bm_sa, bm_sb, bm_sc)[(ri + si) % 4]
            bm_add_chamfer_box(
                target,
                (rx, y0 + 0.10, z0 + riser_h * 0.5),
                (rw - 0.014, 0.16, riser_h),
                bevel=0.009,
            )

        # Worn flagstone tread slabs (slight center wear dip, cleanly proud above core & risers!)
        n_tr = 3 if si % 2 == 0 else 4
        tw = stair_w / n_tr
        for ti in range(n_tr):
            tx = -stair_w * 0.5 + (ti + 0.5) * tw
            wear = -0.006 * (1.0 - abs(tx) / (stair_w * 0.55))
            target = (bm_sa, bm_sc, bm_sb)[(ti + si) % 3]
            bm_add_chamfer_box(
                target,
                (tx, tread_y - 0.012, z1 - tread_h * 0.5 + wear + rng.uniform(-0.002, 0.002)),
                (tw - 0.015, tread_d, tread_h),
                rot_deg(rng.uniform(-0.4, 0.4), rng.uniform(-0.3, 0.3), 0.0),
                bevel=0.014,
            )

    # Dressed ashlar back retaining wall face (+Y = +0.82) — stops cleanly at Z=0.71 so top landing flagstones cap over it!
    back_rows = [(0.095, 0.185), (0.285, 0.185), (0.475, 0.185), (0.635, 0.130)]
    for row, (rz, rh) in enumerate(back_rows):
        n_b = 5
        bw = 2.34 / n_b
        stagger = 0.14 if (row % 2 == 1) else 0.0
        for bi in range(n_b):
            bx = -1.17 + (bi + 0.5) * bw + (stagger if bi < n_b - 1 else -stagger * 0.5)
            bx = max(-0.96, min(0.96, bx))
            target = (bm_sb, bm_sa, bm_sc)[(bi + row) % 3]
            bm_add_chamfer_box(target, (bx, 0.80, rz), (bw - 0.02, 0.14, rh), bevel=0.011)

    # 3. Thick mossy limestone cheek walls (parapets) flanking left (-X) and right (+X)
    for side in (-1.0, 1.0):
        cx = side * 0.98
        # Solid inner mortar core recessed well inside ashlar face blocks & below coping!
        bm_add_chamfer_box(bm_mort, (cx, -0.64, 0.24), (0.31, 0.36, 0.48), bevel=0.008)
        bm_add_chamfer_box(bm_mort, (cx, -0.02, 0.33), (0.31, 0.80, 0.66), bevel=0.008)
        bm_add_chamfer_box(bm_mort, (cx,  0.64, 0.40), (0.31, 0.38, 0.80), bevel=0.008)

        # Coursed chamfered ashlar blocks wrapping the cheek wall sides & fronts
        cheek_courses = [
            # (z_center, h, y_segments)
            (0.10, 0.19, [(-0.88, -0.44), (-0.44, 0.00), (0.00, 0.44), (0.44, 0.88)]),
            (0.30, 0.19, [(-0.88, -0.52), (-0.52, -0.06), (-0.06, 0.40), (0.40, 0.88)]),
            (0.50, 0.19, [(-0.88, -0.44), (-0.44, 0.04), (0.04, 0.46), (0.46, 0.88)]),
            (0.70, 0.18, [(-0.44, 0.02), (0.02, 0.44), (0.44, 0.88)]),
            (0.84, 0.12, [(0.42, 0.88)]),
        ]
        for ci, (zc, ch, ysegs) in enumerate(cheek_courses):
            for yi, (ya, yb) in enumerate(ysegs):
                ymid = (ya + yb) * 0.5
                ylen = (yb - ya) - 0.016
                target = (bm_sa, bm_sb, bm_sc)[(ci + yi + (0 if side < 0 else 1)) % 3]
                bm_add_chamfer_box(
                    target,
                    (cx + rng.uniform(-0.004, 0.004), ymid, zc),
                    (0.40, ylen, ch),
                    bevel=0.013,
                )

        # Overhanging beveled coping cap slabs on the sloped parapet ledge!
        # Mid parapet coping (Z = 0.79)
        bm_add_chamfer_box(bm_cop, (cx, -0.02, 0.80), (0.45, 0.86, 0.065), rot_deg(8.0, 0, 0), bevel=0.014)

        # 4. Carved Capstone Finials crowning BOTH front pier and rear pier on each cheek wall!
        # Front pier cap + carved pyramidal/stepped finial (peaks at Z = 0.76)
        bm_add_chamfer_box(bm_cop, (cx, -0.66, 0.615), (0.47, 0.47, 0.065), bevel=0.014)
        bm_add_chamfer_box(bm_cop, (cx, -0.66, 0.675), (0.31, 0.31, 0.065), bevel=0.012)
        bm_add_cyl_between(bm_cop, (cx, -0.66, 0.705), (cx, -0.66, 0.775), 0.115, 0.022, segs=4)

        # Rear upper pier cap + carved medieval finial (peaks cleanly right at Z = 1.04u!)
        bm_add_chamfer_box(bm_cop, (cx, 0.65, 0.915), (0.47, 0.47, 0.065), bevel=0.014)
        bm_add_chamfer_box(bm_cop, (cx, 0.65, 0.972), (0.30, 0.30, 0.060), bevel=0.012)
        bm_add_cyl_between(bm_cop, (cx, 0.65, 1.000), (cx, 0.65, 1.065), 0.112, 0.022, segs=4)

    objs.append(make_bmesh_obj("SRS_StoneA", bm_sa, mat_stone_a, smooth=False))
    objs.append(make_bmesh_obj("SRS_StoneB", bm_sb, mat_stone_b, smooth=False))
    objs.append(make_bmesh_obj("SRS_StoneC", bm_sc, mat_stone_c, smooth=False))
    objs.append(make_bmesh_obj("SRS_MortarCore", bm_mort, mat_mortar, smooth=False))
    objs.append(make_bmesh_obj("SRS_CopingFinials", bm_cop, mat_coping, smooth=False))

    # 5. Mossy limestone pads & crevice grass tufts for authentic weathered Pyrenean age
    moss_spots = [
        ("SRS_Moss0", (-0.78, -0.56, 0.21), 0.16, 0.14, 0.048, mat_moss, 621, 12),
        ("SRS_Moss1", (0.76, -0.18, 0.41), 0.15, 0.14, 0.046, mat_moss_l, 622, -20),
        ("SRS_Moss2", (-0.98, 0.06, 0.835), 0.16, 0.18, 0.038, mat_moss, 623, 8),
        ("SRS_Moss3", (0.98, -0.14, 0.805), 0.15, 0.17, 0.036, mat_moss_l, 624, -15),
        ("SRS_Moss4", (-0.76, 0.46, 0.81), 0.16, 0.15, 0.045, mat_moss, 625, 22),
        ("SRS_Moss5", (0.76, 0.64, 0.81), 0.14, 0.13, 0.042, mat_moss_l, 626, -30),
        ("SRS_Moss6", (-1.16, -0.24, 0.04), 0.14, 0.20, 0.055, mat_moss, 627, 5),
        ("SRS_Moss7", (1.16, 0.20, 0.04), 0.14, 0.20, 0.055, mat_moss_l, 628, -8),
    ]
    for mname, mpos, mrx, mry, mh, mmat, msd, mrz in moss_spots:
        objs.append(add_moss_pad(mname, mpos, mrx, mry, mh, mmat, seed=msd, rot_z=mrz))

    # Small corner grass tufts hugging base of cheek walls
    bm_gr = bmesh.new()
    for gx, gy, sd in [(-1.18, -0.78, 631), (1.18, -0.76, 632), (-1.16, 0.72, 633), (1.16, 0.74, 634), (-0.72, -0.84, 635), (0.72, -0.84, 636)]:
        add_grass_tuft_bm(bm_gr, (gx, gy, 0.015), blades=6, height=0.17, spread=0.085, width=0.015, seed=sd)
    objs.append(make_bmesh_obj("SRS_CreviceGrass", bm_gr, mat_grass, smooth=False))

    # Thin grounded earth skirt pebbles at lower stair corners so it blends into any village lane
    objs.append(add_ground_earth_pad("SRS_LowerApronL", (-1.04, -0.80, 0.0), 0.24, 0.18, 0.035, mat_earth, seed=641, segs=16))
    objs.append(add_ground_earth_pad("SRS_LowerApronR", (1.04, -0.80, 0.0), 0.24, 0.18, 0.035, mat_earth, seed=642, segs=16))

    return export_prop("prop_stone_retaining_steps", objs, target_min_z=0.0, mobile_target_tris=4500)


# ===========================================================================
# Main Batch Runner
# ===========================================================================

def main():
    builders = [
        ("prop_wildflower_bush_cluster", build_prop_wildflower_bush_cluster),
        ("prop_fallen_log_stump", build_prop_fallen_log_stump),
        ("prop_stone_milestone_cairn", build_prop_stone_milestone_cairn),
        ("prop_campfire_traveler", build_prop_campfire_traveler),
        ("prop_wooden_dock_pier", build_prop_wooden_dock_pier),
        ("prop_stone_retaining_steps", build_prop_stone_retaining_steps),
    ]
    summary = []
    for pid, fn in builders:
        v_cnt, t_cnt = fn()
        summary.append((pid, v_cnt, t_cnt))

    print("\n=== BATCH 3 COUNTRYSIDE FLORA & TRAIL PROPS COMPLETE ===")
    for pid, v_cnt, t_cnt in summary:
        print(f"  {pid:32s} | verts={v_cnt:5d} | tris={t_cnt:5d}")


if __name__ == "__main__":
    main()
