"""
MONTAILLOU TABLETOP RPG — Dark-Fantasy Region Enemies Wave 4 (Blender 5.2.1, Round 2 Studio-Collectible Polish):
  1. enemy_brigand_archer  (Forest Brigand Crossbowman — rugged woodland poacher in a weathered riveted
                            iron sallet/skull-cap brimmed helm with leather chinstrap over a grim stubbled
                            face, patched dark-olive hooded cloak draped behind helm & studded leather
                            jerkin with cross-belt & peplum skirt, belted leather bolt quiver brimming
                            with feathered crossbow bolts on right hip, cuffed boots; aiming a detailed
                            medieval Steel-Prod Crossbow cleanly held across hand.L fore-stock and hand.R
                            trigger grip with ZERO clipping)
  2. enemy_crypt_ghoul     (Karst Crypt Ghoul / Cave Crawler — hunched, sinewy pale-ashen subterranean
                            undead predator crouching low on a crypt_bones circular base; continuous
                            sculpted emaciated anatomy with integrated pronounced ribcage, hollow belly,
                            clavicles, scapulae & continuous knobbly dorsal spine ridge, smooth multi-station
                            gaunt sinewy limbs, feral snarling bald skull-like head with deep sunken
                            sockets & eerie glowing pale-amber eyes (#fbbf24), fitted frayed waist rope &
                            tattered stained miner's loincloth/rags, long jagged bony clawed hands poised
                            to pounce)
  3. enemy_stone_gargoyle  (Awakened Abbey Gargoyle — Sunken Abbey Guardian perched dramatically atop
                            a broken mossy Gothic stone cornice plinth mounted squarely onto a cobble
                            circular base, total height ~1.75; sculpted weathered grey-limestone Gothic
                            demon-gargoyle crouching with smooth muscular stone limbs & clawed hands
                            gripping the cornice edge, sweeping folded bat-like carved stone wings with
                            organic scalloped torn membranes, fierce chiseled horned face with ribbed
                            demon horns, coiled barbed stone tail, organic clustered dark green moss
                            patches, and razor-thin recessed glowing violet occult animation cracks
                            (#c084fc) gleaming from its eyes and chest fissure)

CLI usage:
  blender --background --python minis_enemies_wave4.py
  blender --background --python minis_enemies_wave4.py -- enemy_brigand_archer
"""

import math
import os
import random
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

from fantasy_shared import (
    AUDIT_DIR,
    FINGER_SETS,
    FS_EARS,
    FS_EYELIDS,
    FS_FOOT_L_BASE,
    FS_FOOT_R_BASE,
    FS_HAND_L_ALL,
    FS_HAND_R_ALL,
    FS_HEAD_ALL,
    FS_LIPS,
    FS_TOES_L,
    FS_TOES_R,
    MOBILE_DIR,
    MODELS_DIR,
    StudioHero,
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    apply_modifiers,
    build_fantasy_base,
    build_flowing_cape,
    enforce_body_clearance,
    export_and_verify_mini,
    hex_rgb01,
    link_obj,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    recenter_hero_xy,
    rot_deg,
    seat_objs_on_base,
    set_smooth,
    solidify_and_apply,
)
from sculpt_core import clear_scene


# ---------------------------------------------------------------------------
# Shared Geometry, Measurement & Organic Sculpting Helpers
# ---------------------------------------------------------------------------

def _finish_solid(name, bm, mat, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    vol = sum(
        f.verts[0].co.dot(f.verts[i].co.cross(f.verts[i + 1].co)) / 6.0
        for f in bm.faces
        for i in range(1, len(f.verts) - 1)
    )
    if vol < 0.0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return make_bmesh_obj(name, bm, mat, smooth=smooth)


def _shift_bones_z(bones, dz):
    shift = Vector((0.0, 0.0, dz))
    for binfo in bones.values():
        binfo["head"] = binfo["head"] + shift
        binfo["tail"] = binfo["tail"] + shift
        m4 = binfo["matrix"].copy()
        m4.translation = m4.translation + shift
        binfo["matrix"] = m4


def _measure_body_fs_center(hero, fs_set):
    pts = [
        v.co.copy()
        for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & fs_set)
    ]
    if not pts:
        return Vector()
    return sum(pts, Vector()) / len(pts)


def _measure_waist_ellipse(hero, waist_z, half_band=0.036):
    pts = [
        v.co.copy()
        for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & {1, 18, 19}) and abs(v.co.z - waist_z) <= half_band
    ]
    if not pts:
        return Vector((0.0, 0.0, waist_z)), 0.125, 0.100
    cx = 0.5 * (min(p.x for p in pts) + max(p.x for p in pts))
    cy = 0.5 * (min(p.y for p in pts) + max(p.y for p in pts))
    rx = 0.5 * (max(p.x for p in pts) - min(p.x for p in pts))
    ry = 0.5 * (max(p.y for p in pts) - min(p.y for p in pts))
    return Vector((cx, cy, waist_z)), rx, ry


def _measure_posed_hand_frame(hero, side="L"):
    me = hero.body.data
    palm_id = FINGER_SETS[side]["palm"]
    idx_k = _measure_body_fs_center(hero, {FINGER_SETS[side]["index"][0]})
    pnk_k = _measure_body_fs_center(hero, {FINGER_SETS[side]["pinky"][0]})
    mid_k = _measure_body_fs_center(hero, {FINGER_SETS[side]["middle"][0]})
    mid_c = _measure_body_fs_center(
        hero,
        {FINGER_SETS[side]["middle"][1], FINGER_SETS[side]["ring"][1]},
    )
    palm_c = _measure_body_fs_center(hero, {palm_id})

    across = idx_k - pnk_k
    grip_axis = across.normalized() if across.length > 1e-5 else Vector((0.0, 0.0, 1.0))

    finger_dir = mid_k - palm_c
    finger_dir = finger_dir.normalized() if finger_dir.length > 1e-5 else Vector((0.0, -1.0, 0.0))

    n_cand = grip_axis.cross(finger_dir)
    n_cand = n_cand.normalized() if n_cand.length > 1e-5 else Vector((0.0, 0.0, 1.0))
    if (mid_c - palm_c).dot(n_cand) < 0:
        n_cand = -n_cand

    palm_pts = [v.co.copy() for vi, v in enumerate(me.vertices) if palm_id in hero.vert_fs[vi]]
    if palm_pts:
        palm_pts.sort(key=lambda p: (p - palm_c).dot(n_cand), reverse=True)
        inner_palm = sum(palm_pts[:max(1, len(palm_pts) // 5)], Vector()) / max(1, len(palm_pts) // 5)
    else:
        inner_palm = palm_c

    grip_center = inner_palm.lerp(mid_c, 0.48)
    return {
        "palm_center": palm_c,
        "inner_palm": inner_palm,
        "grip_center": grip_center,
        "grip_axis": grip_axis,
        "palm_normal": n_cand,
        "finger_dir": finger_dir,
    }


def _catmull_rom_chain(ctrl_pts, subdivisions=3):
    """Smoothly interpolate a polyline through control points using centripetal Catmull-Rom splines."""
    n = len(ctrl_pts)
    if n < 2:
        return list(ctrl_pts)
    ext = [ctrl_pts[0] + (ctrl_pts[0] - ctrl_pts[1])] + list(ctrl_pts) + [ctrl_pts[-1] + (ctrl_pts[-1] - ctrl_pts[-2])]
    out = []
    for i in range(n - 1):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        steps = subdivisions if i < n - 2 else subdivisions + 1
        for s in range(steps):
            t = s / float(subdivisions)
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pt)
    return out


def _interp_list(vals, subdivisions=3):
    n = len(vals)
    out = []
    for i in range(n - 1):
        steps = subdivisions if i < n - 2 else subdivisions + 1
        for s in range(steps):
            t = s / float(subdivisions)
            # Smoothstep blend
            st = t * t * (3.0 - 2.0 * t)
            out.append(vals[i] * (1.0 - st) + vals[i + 1] * st)
    return out


def _loft_aniso_tube(bm, pts, rads, ax_scales, ay_scales, segs=12, cap_start=True, cap_end=True, up_hint=None):
    """Loft a smooth variable-elliptical organic limb/torso tube with per-station X/Y aspect scales."""
    n = len(pts)
    if n < 2:
        return
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0, 0, 1)))

    ref = up_hint.normalized() if (up_hint is not None and up_hint.length > 1e-5) else Vector((1, 0, 0))
    if abs(tangents[0].dot(ref)) > 0.92:
        ref = Vector((0, 1, 0)) if abs(tangents[0].y) < 0.85 else Vector((0, 0, 1))
    ax = (ref - tangents[0] * ref.dot(tangents[0])).normalized()
    ay = tangents[0].cross(ax).normalized()

    rings = []
    for i, (pt, rad, sx, sy, td) in enumerate(zip(pts, rads, ax_scales, ay_scales, tangents)):
        if i > 0:
            q = tangents[i - 1].rotation_difference(td)
            ax = q @ ax
            ax = (ax - td * ax.dot(td)).normalized()
            ay = td.cross(ax).normalized()
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            v_pos = pt + ax * (math.cos(a) * rad * sx) + ay * (math.sin(a) * rad * sy)
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    for ri in range(n - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    if cap_start:
        # Smooth rounded dome cap instead of flat peg end!
        c0 = pts[0] - tangents[0] * (rads[0] * 0.45)
        vc0 = bm.verts.new(c0)
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((rings[0][nk], rings[0][k], vc0))
    if cap_end:
        c1 = pts[-1] + tangents[-1] * (rads[-1] * 0.45)
        vc1 = bm.verts.new(c1)
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((rings[-1][k], rings[-1][nk], vc1))


def _add_moss_cluster(name, center, normal_up, span_r, thick, mat, seed=1, n_blobs=9):
    """Build an organic irregular multi-tuft creeping abbey moss mat hugging a stone surface."""
    rng = random.Random(seed)
    n_up = normal_up.normalized()
    ref = Vector((1, 0, 0)) if abs(n_up.x) < 0.8 else Vector((0, 1, 0))
    ax = (ref - n_up * ref.dot(n_up)).normalized()
    ay = n_up.cross(ax).normalized()

    bm = bmesh.new()
    for i in range(n_blobs):
        a = rng.uniform(0.0, 2.0 * math.pi)
        d = (0.0 if i == 0 else rng.uniform(0.22, 0.92)) * span_r
        r_loc = rng.uniform(0.28, 0.52) * span_r
        h_loc = rng.uniform(0.55, 1.15) * thick
        pos = center + ax * (math.cos(a) * d) + ay * (math.sin(a) * d) + n_up * (h_loc * 0.25)
        ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        rot_m = Matrix((ax, ay, n_up)).transposed().to_4x4()
        xf = Matrix.Translation(pos) @ rot_m @ Matrix.Diagonal((r_loc, r_loc * rng.uniform(0.75, 1.25), h_loc, 1.0))
        bmesh.ops.transform(bm, matrix=xf, verts=ret["verts"])
    return make_bmesh_obj(name, bm, mat, smooth=True)


def _add_crossbow_bolt(name_prefix, p_nock, p_tip, mat_shaft, mat_fletch, mat_steel, radius=0.0046, fletch_len=0.056):
    """Build a crisp medieval crossbow quarrel/bolt from p_nock -> p_tip with 2-vane feather fletching & diamond steel tip."""
    objs = []
    vec = p_tip - p_nock
    length = vec.length
    if length < 1e-4:
        return objs
    axis = vec.normalized()
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.88 else Vector((1, 0, 0))
    ax1 = ref.cross(axis).normalized()
    ax2 = axis.cross(ax1).normalized()
    rot3 = Matrix((ax1, ax2, axis)).transposed()

    shaft_len = length * 0.80
    shaft_c = p_nock + axis * (shaft_len * 0.5)
    objs.append(add_faceted_cylinder(
        f"{name_prefix}_Shaft", shaft_c, radius * 0.96, radius * 1.05, shaft_len, rot3,
        mat_shaft, segs=8, bevel=0.0, smooth=True,
    ))

    # Crisp medieval 2-vane angled parchment/feather quarrel fletching near nock
    bm_fl = bmesh.new()
    fl_start = p_nock + axis * 0.008
    for sgn in (-1.0, 1.0):
        rad_dir = (ax1 * sgn + ax2 * 0.25).normalized()
        side_dir = axis.cross(rad_dir).normalized()
        ht = 0.0017
        vh = 0.0155
        p0 = fl_start + rad_dir * (radius * 0.72)
        p1 = fl_start + axis * (fletch_len * 0.16) + rad_dir * (radius + vh * 0.95)
        p2 = fl_start + axis * (fletch_len * 0.72) + rad_dir * (radius + vh)
        p3 = fl_start + axis * fletch_len + rad_dir * (radius * 0.72)
        f_ring = [bm_fl.verts.new(p + side_dir * ht) for p in (p0, p1, p2, p3)]
        b_ring = [bm_fl.verts.new(p - side_dir * ht) for p in (p0, p1, p2, p3)]
        bm_fl.faces.new(f_ring)
        bm_fl.faces.new(list(reversed(b_ring)))
        for idx in range(4):
            ni = (idx + 1) % 4
            bm_fl.faces.new((f_ring[idx], b_ring[idx], b_ring[ni], f_ring[ni]))
    objs.append(make_bmesh_obj(f"{name_prefix}_Fletch", bm_fl, mat_fletch, smooth=False))

    # Diamond-section forged steel bodkin quarrel tip
    head_base = p_nock + axis * shaft_len
    head_len = length - shaft_len
    bm_hd = bmesh.new()
    w_b = radius * 2.35
    q_sock = head_base
    q_shld = head_base + axis * (head_len * 0.28)
    q_tip  = p_tip + axis * 0.004
    v_tip = bm_hd.verts.new(q_tip)
    v_bk  = bm_hd.verts.new(q_sock)
    v0 = bm_hd.verts.new(q_shld + ax1 * w_b)
    v1 = bm_hd.verts.new(q_shld + ax2 * w_b)
    v2 = bm_hd.verts.new(q_shld - ax1 * w_b)
    v3 = bm_hd.verts.new(q_shld - ax2 * w_b)
    for tri in (
        (v0, v1, v_tip), (v1, v2, v_tip), (v2, v3, v_tip), (v3, v0, v_tip),
        (v1, v0, v_bk),  (v2, v1, v_bk),  (v3, v2, v_bk),  (v0, v3, v_bk),
    ):
        bm_hd.faces.new(tri)
    objs.append(make_bmesh_obj(f"{name_prefix}_Head", bm_hd, mat_steel, smooth=False))
    return objs


# ===========================================================================
# 1. FOREST BRIGAND CROSSBOWMAN (`enemy_brigand_archer`)
# ===========================================================================

def _build_sallet_skullcap_helm(hb, hs, mat_iron, mat_iron_d, mat_rivet, mat_leather):
    """Sculpt a weathered 14th-century iron skull-cap / sallet brimmed helm sitting crisply ABOVE
    his furrowed brows (so his grim focused eyes are fully visible!), with smooth domed crown,
    swept rear sallet neck-tail, flush exterior riveted brow band & buckled leather chin-strap!"""
    objs = []
    hc = hb["center"]
    rx = hb["width"] * 0.615
    ry = hb["depth"] * 0.630
    rz = hb["height"] * 0.515
    # Snug sallet brow line sitting right above his furrowed brows (eyes fully visible, zero hairline gap!)
    brow_z = hb["eye_z"] + 0.029 * hs

    bm = bmesh.new()
    u_s, v_s = 32, 14
    rings = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        phi = math.radians(8.0 + 88.0 * tv)
        sp, cp = math.sin(phi), math.cos(phi)
        row = []
        for iu in range(u_s):
            a = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(a), math.sin(a)  # -sa = front (-Y), +sa = back (+Y)
            front_w = max(0.0, -sa)
            back_w = max(0.0, sa)
            # Authentic sallet brim flare: crisp projecting front visor arch + swept rear neck-guard!
            brim_t = max(0.0, (tv - 0.66) / 0.34) ** 1.40
            flare_side  = 0.030 * hs * brim_t
            flare_front = 0.040 * hs * brim_t * (front_w ** 1.25)
            flare_back  = 0.095 * hs * brim_t * (back_w ** 1.35)
            drop_back   = -0.068 * hs * brim_t * (back_w ** 1.30)
            # Slight upward arch at front brow so eyes are completely unblocked!
            arch_front  = 0.008 * hs * brim_t * (front_w ** 1.60)
            # Gentle rounded medieval crown keel (smooth, not pointy!)
            keel = 0.008 * hs * (max(0.0, 1.0 - abs(ca) * 2.2) ** 2.0) * math.sin(tv * math.pi * 0.85)
            dent = 0.0018 * hs * math.sin(a * 5.0 + tv * 5.0)

            rad_x = rx * (sp + 0.03 * brim_t) + flare_side + dent
            rad_y = ry * (sp + 0.03 * brim_t) + flare_front + flare_back + dent
            px = hc.x + ca * rad_x
            py = hc.y + sa * rad_y + (flare_back - flare_front) * 0.24
            pz = brow_z + cp * rz + keel + drop_back + arch_front
            row.append(bm.verts.new(Vector((px, py, pz))))
        rings.append(row)

    top_v = bm.verts.new(Vector((hc.x, hc.y + 0.006 * hs, brow_z + rz + 0.008 * hs)))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm.faces.new((top_v, rings[0][niu], rings[0][iu]))
    for iv in range(v_s):
        ra, rb = rings[iv], rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))

    helm_o = make_bmesh_obj("BrigandArcherSalletHelm", bm, mat_iron, smooth=True)
    solidify_and_apply(helm_o, 0.009 * hs, offset=1.0, smooth=True)
    objs.append(helm_o)

    # Flush Exterior Forged Dark-Iron Brow Reinforcing Band + 10 Crisp Exposed Rivets!
    bm_band = bmesh.new()
    b_pts = []
    for k in range(33):
        a = 2.0 * math.pi * (k % 32) / 32.0
        ca, sa = math.cos(a), math.sin(a)
        front_w = max(0.0, -sa)
        back_w  = max(0.0, sa)
        rad_x = rx * 1.14 + 0.010 * hs
        rad_y = ry * 1.13 + 0.015 * hs * front_w + 0.028 * hs * back_w
        pz = brow_z + 0.016 * hs - 0.020 * hs * back_w + 0.004 * hs * front_w
        b_pts.append(Vector((hc.x + ca * rad_x, hc.y + sa * rad_y + 0.008 * hs * back_w, pz)))
    loft_tube(bm_band, b_pts, [0.0090 * hs] * len(b_pts), segs=6, aspect_x=0.58, aspect_y=1.45, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("BrigandArcherHelmBand", bm_band, mat_iron_d, smooth=True))

    bm_rv = bmesh.new()
    for ri in range(10):
        a = 2.0 * math.pi * ri / 10.0 + 0.16
        ca, sa = math.cos(a), math.sin(a)
        front_w = max(0.0, -sa)
        back_w  = max(0.0, sa)
        rad_x = rx * 1.18 + 0.014 * hs
        rad_y = ry * 1.17 + 0.018 * hs * front_w + 0.032 * hs * back_w
        pz = brow_z + 0.016 * hs - 0.020 * hs * back_w + 0.004 * hs * front_w
        rp = Vector((hc.x + ca * rad_x, hc.y + sa * rad_y + 0.008 * hs * back_w, pz))
        ret = bmesh.ops.create_uvsphere(bm_rv, u_segments=7, v_segments=5, radius=0.0068 * hs)
        bmesh.ops.transform(bm_rv, matrix=Matrix.Translation(rp), verts=ret["verts"])
    objs.append(make_bmesh_obj("BrigandArcherHelmRivets", bm_rv, mat_rivet, smooth=True))

    # Rugged Leather Chin-Strap hugging the cheeks & jaw tightly!
    bm_cs = bmesh.new()
    cs_pts = [
        Vector((hc.x - rx * 0.88, hc.y - 0.004 * hs, brow_z - 0.004 * hs)),
        Vector((hc.x - rx * 0.66, hc.y - 0.032 * hs, hb["min_z"] + 0.046 * hs)),
        Vector((hc.x - rx * 0.36, hc.y - 0.046 * hs, hb["min_z"] + 0.006 * hs)),
        Vector((hc.x,             hc.y - 0.044 * hs, hb["min_z"] - 0.002 * hs)),
        Vector((hc.x + rx * 0.36, hc.y - 0.046 * hs, hb["min_z"] + 0.006 * hs)),
        Vector((hc.x + rx * 0.66, hc.y - 0.032 * hs, hb["min_z"] + 0.046 * hs)),
        Vector((hc.x + rx * 0.88, hc.y - 0.004 * hs, brow_z - 0.004 * hs)),
    ]
    loft_tube(bm_cs, cs_pts, [0.0058 * hs] * len(cs_pts), segs=6, aspect_x=1.45, aspect_y=0.48)
    objs.append(make_bmesh_obj("BrigandArcherChinStrap", bm_cs, mat_leather, smooth=True))
    return objs


def _build_medieval_crossbow_posed(hf_l, hf_r, hs, mat_oak, mat_oak_d, mat_steel, mat_iron, mat_string, mat_bolt_wood, mat_fletch, mat_steel_hi):
    """Build a detailed 14th-century Steel-Prod Crossbow locked cleanly across BOTH posed hands:
    hand.R grips the slim rear tiller neck & iron trigger tickler lever cleanly BEHIND the nut & bowstring;
    hand.L cups the carved oak fore-stock cleanly BEHIND the recurved steel bow prod!"""
    p_rear = hf_r["grip_center"]
    p_fore = hf_l["grip_center"]

    span_vec = p_fore - p_rear
    span_len = max(0.20 * hs, span_vec.length)
    aim_d = span_vec.normalized()

    up_w = Vector((0.06, 0.0, 0.998)).normalized()
    up_d = (up_w - aim_d * up_w.dot(aim_d)).normalized()
    side_d = aim_d.cross(up_d).normalized()
    cb_rot = Matrix((side_d, aim_d, up_d)).transposed()

    # Seat tiller centerline right above the gripped palms so both hands cradle the stock cleanly!
    stock_origin = p_rear + up_d * (0.015 * hs)

    def _w(lx, ly, lz):
        return stock_origin + cb_rot @ Vector((lx, ly, lz))

    objs = []

    # Clear, well-spaced longitudinal stations along aim_d (+Y local):
    # ly = -0.175*hs : buttstock end (rests near right shoulder/pectoral!)
    # ly =  0.000    : hand.R trigger grip neck (completely clear of bowstring!)
    # ly =  0.095*hs : rolling horn nut latch (bowstring vertex cleanly AHEAD of hand.R!)
    # ly =  span_len : hand.L fore-stock cradle!
    # ly =  span_len + 0.132*hs : steel bow prod mount slot!
    # ly =  span_len + 0.190*hs : front tiller nose & stirrup lug!
    y_butt = -0.170 * hs
    y_nut  =  0.096 * hs
    y_prod = span_len + 0.130 * hs
    y_nose = span_len + 0.188 * hs

    # 1. Carved Medieval Oak Tiller Stock
    tiller_stations = [
        (y_butt,              0.015 * hs,  0.020 * hs, -0.044 * hs),
        (y_butt + 0.055 * hs, 0.016 * hs,  0.022 * hs, -0.030 * hs),
        (-0.042 * hs,         0.013 * hs,  0.020 * hs, -0.016 * hs),
        ( 0.000,              0.012 * hs,  0.020 * hs, -0.015 * hs),  # slim neck inside hand.R!
        ( 0.048 * hs,         0.016 * hs,  0.024 * hs, -0.018 * hs),
        (y_nut,               0.023 * hs,  0.027 * hs, -0.022 * hs),  # lock box AHEAD of hand.R!
        (span_len * 0.65,     0.021 * hs,  0.027 * hs, -0.022 * hs),
        (span_len,            0.020 * hs,  0.027 * hs, -0.019 * hs),  # fore-stock inside hand.L!
        (y_prod - 0.026 * hs, 0.026 * hs,  0.029 * hs, -0.026 * hs),
        (y_prod + 0.026 * hs, 0.028 * hs,  0.030 * hs, -0.028 * hs),
        (y_nose,              0.021 * hs,  0.025 * hs, -0.022 * hs),
    ]
    bm_st = bmesh.new()
    rings = []
    for ly, hw, zt, zb in tiller_stations:
        zm = 0.5 * (zt + zb)
        ch = hw * 0.28
        prof = [
            (-hw * 0.36, zt - 0.004 * hs),
            (-hw + ch,   zt),
            (-hw,        zm + 0.004 * hs),
            (-hw * 0.86, zb + ch * 0.8),
            ( 0.0,       zb),
            ( hw * 0.86, zb + ch * 0.8),
            ( hw,        zm + 0.004 * hs),
            ( hw - ch,   zt),
            ( hw * 0.36, zt - 0.004 * hs),
        ]
        rings.append([bm_st.verts.new(_w(px, ly, pz)) for px, pz in prof])
    n_p = len(rings[0])
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(n_p):
            nk = (k + 1) % n_p
            bm_st.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_st.faces.new(list(reversed(rings[0])))
    bm_st.faces.new(rings[-1])
    objs.append(_finish_solid("CrossbowOakTiller", bm_st, mat_oak, smooth=False))

    # Iron Lock Plates + Rolling Nut + Underside Trigger Lever (`Tickler`) curving right under hand.R!
    objs.append(add_faceted_box(
        "CrossbowLockPlates", _w(0.0, y_nut, 0.003 * hs),
        (0.050 * hs, 0.068 * hs, 0.034 * hs), cb_rot, mat_iron, bevel=0.002,
    ))
    objs.append(add_faceted_cylinder(
        "CrossbowRollingNut", _w(0.0, y_nut, 0.025 * hs),
        0.015 * hs, 0.015 * hs, 0.024 * hs, cb_rot @ rot_deg(0, 90, 0), mat_steel_hi, segs=12, bevel=0.002, smooth=True,
    ))
    bm_tr = bmesh.new()
    tr_pts = [
        _w(0.0, y_nut - 0.004 * hs, -0.020 * hs),
        _w(0.0, y_nut - 0.044 * hs, -0.036 * hs),
        _w(0.0,  0.002 * hs,        -0.038 * hs),
        _w(0.0, -0.068 * hs,        -0.030 * hs),
        _w(0.0, -0.105 * hs,        -0.036 * hs),
    ]
    loft_tube(bm_tr, tr_pts, [0.0055 * hs, 0.0052 * hs, 0.0050 * hs, 0.0046 * hs, 0.0038 * hs], segs=6, aspect_x=0.75, aspect_y=1.25)
    objs.append(make_bmesh_obj("CrossbowTriggerLever", bm_tr, mat_iron, smooth=True))

    # Iron Prod Bridle Clamps
    for bi, by_off in enumerate((-0.024 * hs, 0.024 * hs)):
        objs.append(add_faceted_box(
            f"CrossbowProdBridle_{bi}", _w(0.0, y_prod + by_off, 0.001 * hs),
            (0.062 * hs, 0.014 * hs, 0.064 * hs), cb_rot, mat_iron, bevel=0.002,
        ))

    # 2. Heavy Curved Forged Steel Bow Prod
    prod_half_span = 0.305 * hs
    bm_pr = bmesh.new()
    pr_pts, pr_rads = [], []
    n_pr = 20
    tip_l_pt = tip_r_pt = None
    for i in range(n_pr + 1):
        tu = (i / float(n_pr)) * 2.0 - 1.0
        au = abs(tu)
        lx = tu * prod_half_span
        ly = y_prod - (0.095 * hs) * (au ** 1.65) + 0.010 * hs * math.sin(au * math.pi)
        lz = 0.012 * hs + 0.004 * hs * (1.0 - au)
        pt = _w(lx, ly, lz)
        pr_pts.append(pt)
        pr_rads.append((0.0175 * (1.0 - 0.56 * (au ** 1.25))) * hs)
        if i == 0:
            tip_l_pt = pt
        if i == n_pr:
            tip_r_pt = pt
    loft_tube(bm_pr, pr_pts, pr_rads, segs=8, aspect_x=0.68, aspect_y=1.35, up_hint=up_d)
    objs.append(make_bmesh_obj("CrossbowSteelProd", bm_pr, mat_steel, smooth=True))

    for lbl, tp in (("L", tip_l_pt), ("R", tip_r_pt)):
        objs.append(add_sphere_part(f"CrossbowProdTip_{lbl}", tp, 0.011 * hs, mat_steel_hi, segs=8, rings=6))

    # 3. Taut Drawn Hemp Bowstring (strictly ahead of hand.R at y_nut!)
    nut_catch = _w(0.0, y_nut + 0.004 * hs, 0.029 * hs)
    bm_str = bmesh.new()
    loft_tube(bm_str, [tip_l_pt, tip_l_pt.lerp(nut_catch, 0.5), nut_catch], [0.0036 * hs] * 3, segs=6)
    loft_tube(bm_str, [nut_catch, nut_catch.lerp(tip_r_pt, 0.5), tip_r_pt], [0.0036 * hs] * 3, segs=6)
    objs.append(make_bmesh_obj("CrossbowBowstring", bm_str, mat_string, smooth=True))

    # 4. Forged Iron Foot Stirrup Ring
    bm_st_r = bmesh.new()
    stir_prof = [
        (-0.022,  0.000, -0.004),
        (-0.056,  0.036, -0.010),
        (-0.052,  0.092, -0.018),
        (-0.024,  0.124, -0.022),
        ( 0.000,  0.132, -0.024),
        ( 0.024,  0.124, -0.022),
        ( 0.052,  0.092, -0.018),
        ( 0.056,  0.036, -0.010),
        ( 0.022,  0.000, -0.004),
    ]
    stir_pts = [_w(sx * hs, y_nose + sy * hs, sz * hs) for sx, sy, sz in stir_prof]
    loft_tube(bm_st_r, stir_pts, [0.0072 * hs] * len(stir_pts), segs=7)
    objs.append(make_bmesh_obj("CrossbowSteelStirrup", bm_st_r, mat_iron, smooth=True))

    # 5. Loaded Steel-Tipped Crossbow Bolt (Quarrel) resting squarely in upper tiller groove!
    bolt_nock = _w(0.0, y_nut + 0.010 * hs, 0.031 * hs)
    bolt_tip  = _w(0.0, y_nose + 0.118 * hs, 0.031 * hs)
    objs.extend(_add_crossbow_bolt(
        "CrossbowLoadedBolt", bolt_nock, bolt_tip,
        mat_bolt_wood, mat_fletch, mat_steel_hi,
        radius=0.0052 * hs, fletch_len=0.058 * hs,
    ))
    return objs


def _build_hip_bolt_quiver_posed(w_center, waist_z, w_rx, w_ry, pel_fwd, pel_side, hs, mat_leather, mat_leather_d, mat_iron, mat_bolt_wood, mat_fletch, mat_steel):
    """Build a belted stiffened leather medieval bolt quiver on the RIGHT hip (-X side) brimming with 7 feathered bolts!"""
    objs = []
    pel_back = -pel_fwd
    q_anchor = Vector((w_center.x, w_center.y, waist_z - 0.035)) - pel_side * (w_rx + 0.052) + pel_back * 0.035

    q_up = (-pel_side * 0.22 - pel_back * 0.34 + Vector((0.0, 0.0, 0.91))).normalized()
    q_side = q_up.cross(pel_fwd).normalized()
    q_fwd = q_side.cross(q_up).normalized()
    q_rot = Matrix((q_side, q_fwd, q_up)).transposed()

    q_len = 0.255 * hs
    q_center = q_anchor - q_up * (q_len * 0.42)
    q_top = q_center + q_up * (q_len * 0.5)

    bm_q = bmesh.new()
    segs = 16
    r_bot = 0.044 * hs
    r_top = 0.058 * hs
    ring_b, ring_m, ring_t = [], [], []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        for ring, frac, r_cur in ((ring_b, -0.5, r_bot), (ring_m, 0.0, 0.5 * (r_bot + r_top)), (ring_t, 0.5, r_top)):
            p = q_center + q_rot @ Vector((ca * r_cur * 0.80, sa * r_cur * 1.15, frac * q_len))
            ring.append(bm_q.verts.new(p))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_q.faces.new((ring_b[k], ring_b[nk], ring_m[nk], ring_m[k]))
        bm_q.faces.new((ring_m[k], ring_m[nk], ring_t[nk], ring_t[k]))
    bm_q.faces.new(list(reversed(ring_b)))
    q_obj = make_bmesh_obj("BrigandBoltQuiver", bm_q, mat_leather, smooth=True)
    solidify_and_apply(q_obj, 0.008 * hs, offset=1.0, smooth=True)
    objs.append(q_obj)

    objs.append(add_faceted_cylinder(
        "BrigandQuiverBottomCap", q_center - q_up * (q_len * 0.50),
        r_bot * 0.92, r_bot * 1.04, 0.028 * hs, q_rot, mat_leather_d, segs=12, bevel=0.002, smooth=True,
    ))
    bm_rim = bmesh.new()
    r_pts = [q_top + q_rot @ Vector((math.cos(2 * math.pi * (k % segs) / segs) * r_top * 0.84, math.sin(2 * math.pi * (k % segs) / segs) * r_top * 1.18, -0.008 * hs)) for k in range(segs + 1)]
    loft_tube(bm_rim, r_pts, [0.0095 * hs] * len(r_pts), segs=7, cap_start=False, cap_end=False)
    for s_off in (-0.032 * hs, 0.032 * hs):
        p_b0 = q_top + q_fwd * s_off + pel_side * (0.022 * hs) - q_up * (0.030 * hs)
        p_b1 = Vector((w_center.x, w_center.y, waist_z + 0.005)) - pel_side * (w_rx + 0.018) + pel_back * 0.025 + q_fwd * s_off
        loft_tube(bm_rim, [p_b0, p_b0.lerp(p_b1, 0.5) - pel_side * (0.010 * hs), p_b1], [0.0085 * hs] * 3, segs=6, aspect_x=1.5, aspect_y=0.45)
    objs.append(make_bmesh_obj("BrigandQuiverStraps", bm_rim, mat_leather_d, smooth=True))

    objs.append(add_faceted_box(
        "BrigandQuiverRing", q_top + pel_side * (0.026 * hs) + Vector((0, 0, 0.018 * hs)),
        (0.012 * hs, 0.024 * hs, 0.026 * hs), q_rot, mat_iron, bevel=0.002,
    ))

    bolt_offsets = [
        ( 0.000,  0.000,  0.00,  0.00, 0.145),
        (-0.018,  0.026, -0.10,  0.14, 0.135),
        ( 0.018,  0.026,  0.10,  0.14, 0.140),
        (-0.020, -0.024, -0.12, -0.14, 0.130),
        ( 0.020, -0.024,  0.12, -0.14, 0.138),
        ( 0.000,  0.038,  0.02,  0.22, 0.128),
        ( 0.000, -0.036, -0.02, -0.20, 0.126),
    ]
    for bi, (ox, oy, tilt_x, tilt_y, stick_out) in enumerate(bolt_offsets):
        b_dir = (q_up + q_side * tilt_x + q_fwd * tilt_y).normalized()
        p_bot = q_top + q_rot @ Vector((ox * hs, oy * hs, -0.14 * hs))
        p_nock = p_bot + b_dir * ((0.14 + stick_out) * hs)
        objs.extend(_add_crossbow_bolt(
            f"BrigandQuiverBolt_{bi}", p_nock, p_bot,
            mat_bolt_wood, mat_fletch, mat_steel,
            radius=0.0044 * hs, fletch_len=0.052 * hs,
        ))
    return objs


def build_enemy_brigand_archer():
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=0.99,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.78},
    )
    hs = hero.total_scale
    hb = hero.get_head_bounds()

    # 1. Weathered Woodland Poacher UV Paint (smooth Gaussian orbital shadow, rich stippled dark stubble, coarse olive sleeves)
    c_jerkin    = hex_rgb01("#493626")
    c_sleeve    = hex_rgb01("#424b36")
    c_sleeve_d  = hex_rgb01("#2d3424")
    c_trouser   = hex_rgb01("#33312a")
    c_trouser_d = hex_rgb01("#22201b")
    c_glove     = hex_rgb01("#34251a")
    c_skin      = hex_rgb01("#c99b78")
    c_skin_s    = hex_rgb01("#885d41")
    c_lip       = hex_rgb01("#824e42")
    c_stubble   = hex_rgb01("#241c15")

    def paint_brigand_archer(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_jerkin
        ax = np.abs(X)

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [20, 21, 11, 12])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands)

        weave = 0.5 + 0.5 * np.sin(X * 205.0 + Z * 115.0) * np.cos(Z * 195.0)
        rgb[is_arms] = c_sleeve * (0.88 + 0.16 * weave[is_arms, None])
        elbow_d = is_arms & (Z > 1.04) & (Z < 1.15)
        rgb[elbow_d] = rgb[elbow_d] * 0.72 + c_sleeve_d * 0.28

        legs_m = is_torso & (Z < 0.92)
        rgb[legs_m] = c_trouser * (0.88 + 0.14 * weave[legs_m, None])
        knee_m = legs_m & (Z > 0.38) & (Z < 0.54)
        rgb[knee_m] = rgb[knee_m] * 0.72 + c_trouser_d * 0.28

        # Fingerless archer leather gloves
        rgb[is_hands] = c_glove * 0.75 + c_skin * 0.25
        finger_tips = set(sum([FINGER_SETS[s][k][1:] for s in ("L", "R") for k in ("index", "middle", "ring", "pinky")], []))
        rgb[np.isin(FS, list(finger_tips))] = c_skin * 0.86 + c_skin_s * 0.14

        # Grim stubbled face under iron sallet helm (smooth radial shading — ZERO rectangular boxes!)
        neck_m = (Z > 1.37) & (Z < 1.468) & (ax < 0.082)
        rgb[neck_m] = c_skin * 0.76 + c_skin_s * 0.24
        rgb[is_head] = np.where((NY[is_head] > 0.10)[..., None], c_skin * 0.78 + c_skin_s * 0.22, c_skin)

        front_f = is_head & (Y < -0.025)
        # Smooth radial Gaussian eye-socket shading & focused scowling brows
        eye_r2 = ((ax - 0.031) / 0.021) ** 2 + ((Z - 1.564) / 0.016) ** 2
        eye_sh = np.where(front_f, np.exp(-eye_r2 * 1.4) * 0.36, 0.0)
        rgb = rgb * (1.0 - eye_sh[..., None]) + c_skin_s * eye_sh[..., None]

        brow_z = 1.581 + 0.009 * np.clip((ax - 0.010) / 0.036, 0.0, 1.0)
        brow_w = np.where(front_f & (ax > 0.007) & (ax < 0.055), np.exp(-(((Z - brow_z) / 0.0052) ** 2)) * 0.88, 0.0)
        rgb = rgb * (1.0 - brow_w[..., None]) + c_stubble * brow_w[..., None]

        # Smooth, natural rugged poacher beard stubble across jaw, chin & mustache (ZERO waffle grid!)
        jaw_line = 1.526 - 0.14 * ax
        stub_jaw = np.clip((jaw_line - Z) / 0.026, 0.0, 1.0) * np.clip((Z - 1.425) / 0.018, 0.0, 1.0) * np.clip((0.074 - ax) / 0.018, 0.0, 1.0)
        stub_stache = np.exp(-(((Z - 1.515) / 0.010) ** 2)) * np.clip((0.034 - ax) / 0.012, 0.0, 1.0)
        stub_w = np.where(front_f, np.maximum(stub_jaw * 0.60, stub_stache * 0.65), 0.0)
        rgb = rgb * (1.0 - stub_w[..., None]) + c_stubble * stub_w[..., None]

        # Close-cropped dark hair around temples & nape under the iron helm
        scalp = is_head & ((Z > 1.602) | (Y > -0.010))
        rgb[scalp] = c_stubble
        lips = (FS == 8) & (Y < -0.095)
        rgb[lips] = c_skin * 0.34 + c_lip * 0.66
        return rgb

    hero.paint_body_uv_texture(
        "enemy_brigand_archer", paint_brigand_archer, res=1024,
        roughness=0.84, metallic=0.0, coat=0.0, mobile_mat_type=0,
    )
    hero.paint_eyeballs(sclera_hex="#e6dfd2", iris_hex="#4d3a24", pupil_hex="#120e0b")

    # 2. Muted Weathered Woodland & Steel PBR Materials
    mat_cloak      = make_pbr_mat("ArcherCloakOlive",  "#3e4730", metallic=0.00, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_cloak_p1   = make_pbr_mat("ArcherCloakPatch1", "#574833", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_cloak_p2   = make_pbr_mat("ArcherCloakPatch2", "#2d3623", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_jerkin     = make_pbr_mat("ArcherJerkin",      "#4a3524", metallic=0.02, roughness=0.78, coat=0.0, specular=0.20, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("ArcherLeatherD",    "#2e2117", metallic=0.02, roughness=0.82, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_boot       = make_pbr_mat("ArcherBoot",        "#3b2a1d", metallic=0.02, roughness=0.80, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("ArcherSole",        "#1d1611", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_iron       = make_pbr_mat("ArcherIron",        "#585d64", metallic=0.82, roughness=0.48, coat=0.03, mobile_mat_type=1)
    mat_iron_d     = make_pbr_mat("ArcherIronDark",    "#3a3e44", metallic=0.80, roughness=0.52, coat=0.03, mobile_mat_type=1)
    mat_steel      = make_pbr_mat("ArcherSteel",       "#787f88", metallic=0.86, roughness=0.34, coat=0.05, mobile_mat_type=1)
    mat_steel_hi   = make_pbr_mat("ArcherSteelHi",     "#9ea6b0", metallic=0.88, roughness=0.26, coat=0.06, mobile_mat_type=1)
    mat_oak        = make_pbr_mat("ArcherOak",         "#66462b", metallic=0.00, roughness=0.74, coat=0.02, specular=0.20, mobile_mat_type=0)
    mat_oak_d      = make_pbr_mat("ArcherOakDark",     "#422c1a", metallic=0.00, roughness=0.82, coat=0.0, specular=0.15, mobile_mat_type=0)
    mat_bolt_wood  = make_pbr_mat("ArcherBoltWood",    "#876946", metallic=0.00, roughness=0.76, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_fletch     = make_pbr_mat("ArcherFletch",      "#cfc6b0", metallic=0.00, roughness=0.84, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_string     = make_pbr_mat("ArcherBowstring",   "#b8a98a", metallic=0.00, roughness=0.86, coat=0.0, specular=0.12, mobile_mat_type=0)

    # 3. Rugged Cuffed Leather Boots + Shin Straps
    hero.build_fitted_boots(
        "BrigandArcherBoots", mat_boot, top_z=0.38, cuff_flare=0.022,
        sole_mat=mat_sole, trim_mat=mat_leather_d, trim_band=0.046,
    )
    for bz, lbl in ((0.18, "Low"), (0.28, "Hi")):
        hero.extract_shell(
            f"BrigandArcherBootStrap_{lbl}",
            lambda rx, ry, rz, fs, bz=bz: (bz <= rz <= bz + 0.025) and (fs in (14, 15, 22, 23)),
            mat_leather_d, offset=0.009, thickness=0.007, smooth_iters=1,
        )

    # 4. Studded Leather Jerkin (with flared lower peplum/hem!) + Forearm Bracers + Waist Belt
    jerkin_obj = hero.extract_shell(
        "BrigandArcherJerkin",
        lambda rx, ry, rz, fs: (0.835 <= rz <= 1.395) and (fs in (1, 18, 19, 14, 15)) and (abs(rx) < 0.188),
        mat_jerkin, offset=0.012, thickness=0.013, cuff_z_band=(0.835, 0.905), cuff_flare=0.018, smooth_iters=3,
    )
    hero.extract_shell(
        "BrigandArcherBracers",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.905 <= rz <= 1.070),
        mat_leather_d, offset=0.008, thickness=0.009, cuff_z_band=(1.025, 1.070), cuff_flare=0.007, smooth_iters=2,
    )

    # Measure ACTUAL rest-pose jerkin front surface vertices to place 16 crisp proud iron brigandine studs!
    j_verts = [v.co.copy() for v in jerkin_obj.data.vertices]
    bm_studs = bmesh.new()
    for sz in (1.03, 1.11, 1.19, 1.27):
        for sx in (-0.095, -0.042, 0.042, 0.095):
            cand = [p for p in j_verts if abs(p.x - sx * hs) < 0.024 * hs and abs(p.z - sz * hs) < 0.024 * hs and p.y < 0.0]
            if cand:
                fp = min(cand, key=lambda p: p.y)
                ret = bmesh.ops.create_uvsphere(bm_studs, u_segments=7, v_segments=5, radius=0.0076 * hs)
                bmesh.ops.transform(bm_studs, matrix=Matrix.Translation(fp + Vector((0.0, -0.003 * hs, 0.0))), verts=ret["verts"])
    hero.attach_rigid_to_bone(make_bmesh_obj("BrigandArcherJerkinStuds", bm_studs, mat_steel, smooth=True), "chest")

    # Heavy leather waist belt + iron buckle + left-hip poacher pouch
    hero.extract_shell(
        "BrigandArcherBelt",
        lambda rx, ry, rz, fs: (0.925 <= rz <= 0.985) and (abs(rx) < 0.194),
        mat_leather_d, offset=0.024, thickness=0.011, smooth_iters=2,
    )
    ph, pt, _ = hero.get_bone_rest_info("pelvis")
    belt_z_rest = ph.z + (pt.z - ph.z) * 0.90
    hero.attach_rigid_to_bone(
        add_faceted_box("BrigandArcherBuckle", Vector((0.0, -0.152 * hs, belt_z_rest)), (0.052 * hs, 0.022 * hs, 0.048 * hs), None, mat_iron, bevel=0.003),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box("BrigandArcherPouchL", Vector((0.154 * hs, -0.028 * hs, belt_z_rest - 0.058 * hs)), (0.052 * hs, 0.088 * hs, 0.095 * hs), rot_deg(0, 8, -12), mat_boot, bevel=0.008),
        "pelvis",
    )

    # 5. Weathered Iron Skull-Cap / Sallet Brimmed Helm + Leather Chinstrap on Head
    for ho in _build_sallet_skullcap_helm(hb, hs, mat_iron, mat_iron_d, mat_steel, mat_leather_d):
        hero.attach_rigid_to_bone(ho, "head")

    # 6. Patched Dark-Olive Draped Hooded Cloak Mantle & Layered Pushed-Back Hood Folds!
    nk_h, nk_t, _ = hero.get_bone_rest_info("neck")
    bm_cowl = bmesh.new()
    u_c, v_c = 28, 8
    c_grid = []
    for iv in range(v_c + 1):
        tv = iv / float(v_c)
        row = []
        for iu in range(u_c):
            a = 2.0 * math.pi * iu / u_c
            ca, sa = math.cos(a), math.sin(a)
            rx_c = (0.105 + 0.168 * (tv ** 0.80)) * hs
            ry_c = (0.096 + 0.125 * (tv ** 0.80)) * hs
            fold = 0.011 * hs * math.sin(a * 7.0 + tv * 2.5) * tv
            front_open = max(0.0, -sa) ** 2.0
            back_hump = 0.030 * hs * (max(0.0, sa) ** 1.6) * math.sin(tv * math.pi)
            z_cur = (nk_t.z - 0.026 * hs) - tv * 0.145 * hs - front_open * 0.042 * hs + back_hump
            row.append(bm_cowl.verts.new(Vector((ca * (rx_c + fold), 0.014 * hs + sa * (ry_c + fold), z_cur))))
        c_grid.append(row)
    for iv in range(v_c):
        ra, rb = c_grid[iv], c_grid[iv + 1]
        for iu in range(u_c):
            niu = (iu + 1) % u_c
            bm_cowl.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    cowl_o = make_bmesh_obj("BrigandArcherHoodMantle", bm_cowl, mat_cloak, smooth=True)
    solidify_and_apply(cowl_o, 0.010 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(cowl_o, "chest")

    # Sculpted folded pushed-back medieval cloth hood resting cleanly behind the shoulders
    bm_hd_b = bmesh.new()
    for fi, (z_off, y_off, rad_m) in enumerate(((0.0, 0.0, 1.0), (-0.026, 0.036, 0.78))):
        hb_pts = [
            Vector((-0.095 * hs, (0.088 + y_off) * hs, nk_t.z + (-0.036 + z_off) * hs)),
            Vector((-0.052 * hs, (0.145 + y_off) * hs, nk_t.z + (-0.022 + z_off) * hs)),
            Vector(( 0.000,      (0.168 + y_off) * hs, nk_t.z + (-0.030 + z_off) * hs)),
            Vector(( 0.052 * hs, (0.145 + y_off) * hs, nk_t.z + (-0.022 + z_off) * hs)),
            Vector(( 0.095 * hs, (0.088 + y_off) * hs, nk_t.z + (-0.036 + z_off) * hs)),
        ]
        loft_tube(bm_hd_b, hb_pts, [r * rad_m * hs for r in (0.024, 0.038, 0.042, 0.038, 0.024)], segs=9, aspect_x=1.32, aspect_y=0.65)
    hero.attach_rigid_to_bone(make_bmesh_obj("BrigandArcherPushedHood", bm_hd_b, mat_cloak_p2, smooth=True), "chest")

    # Iron cloak brooch seated flush on the front mantle V-collar!
    hero.attach_rigid_to_bone(
        add_faceted_cylinder("BrigandArcherCloakClasp", Vector((0.0, -0.132 * hs, nk_t.z - 0.092 * hs)), 0.022 * hs, 0.020 * hs, 0.009 * hs, rot_deg(74, 0, 0), mat_iron, segs=8, bevel=0.002, smooth=False),
        "chest",
    )

    # 7. Focused Crossbowman Aiming Combat Stance (Aiming cleanly forward ~18 deg along line of sight!)
    pose_angles = {
        "pelvis":     ( 5,  16,  0),
        "spine":      ( 6,  10,  0),
        "chest":      ( 6,  10,  0),
        "neck":       (-4, -14,  0),
        "head":       (-3, -16,  0),
        "clavicle.L": ( 2,   0,  4),
        "clavicle.R": (-2,   0, -4),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.165 * hs, -0.155 * hs, 0.070 * hs),
            "pole":   ( 0.215 * hs, -0.620 * hs, 0.440 * hs),
        },
        "leg.R": {
            "target": (-0.175 * hs,  0.140 * hs, 0.070 * hs),
            "pole":   (-0.220 * hs, -0.420 * hs, 0.440 * hs),
        },
        "arm.L": {
            # Left hand reaching straight ahead-center to cradle the fore-stock cleanly along his sightline!
            "target": (-0.042 * hs, -0.478 * hs, 1.150 * hs),
            "pole":   ( 0.380 * hs, -0.165 * hs, 0.960 * hs),
            "twist":  -42.0,
            "hand_euler": (-10.0, -22.0, -34.0),
        },
        "arm.R": {
            # Right hand gripping the slim rear trigger neck cleanly BEHIND the bowstring nut!
            "target": (-0.145 * hs, -0.215 * hs, 1.138 * hs),
            "pole":   (-0.485 * hs,  0.045 * hs, 1.015 * hs),
            "twist":  18.0,
            "hand_euler": (8.0, 12.0, 14.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.048 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -40.0, "R": 16.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("BrigandArcher", radius=0.44, height=0.090, style="stone_turf", seed=84)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 8. Sweeping Patched Dark-Olive Poacher Cloak (with conforming sewn cloth patches!)
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    clearance_targets = [hero.body] + [o for o in hero.all_objs if "boot" in o.name.lower()]
    cloak = build_flowing_cape(
        "BrigandArcherOliveCloak",
        sh_l, sh_r, neck_p,
        mat_cloak,
        length=0.84,
        top_w_mult=0.92,
        bot_w=0.58,
        back_sweep=0.21,
        side_sway=-0.05,
        folds=7,
        fold_amp=0.025,
        thickness=0.0095,
        floor_clear=base_top_z + 0.145,
        shoulder_drape=True,
    )
    enforce_body_clearance(cloak, clearance_targets, min_gap=0.016, push_bias=Vector((0.0, 1.0, 0.0)), smooth_iters=2)
    hero.add_post_prop(cloak)

    # Extract 2 genuine CONFORMING sewn cloth patches directly from the cloak back polygons!
    for pi, (cx_p, cz_p, rx_p, rz_p, pmat) in enumerate((
        ( 0.075, base_top_z + 0.44, 0.068, 0.075, mat_cloak_p1),
        (-0.082, base_top_z + 0.68, 0.062, 0.065, mat_cloak_p2),
    )):
        bm_p = bmesh.new()
        bm_p.from_mesh(cloak.data)
        keep_f = [
            f for f in bm_p.faces
            if (abs(f.calc_center_median().x - cx_p) < rx_p)
            and (abs(f.calc_center_median().z - cz_p) < rz_p)
            and (f.normal.y > 0.25)
        ]
        if keep_f:
            del_f = [f for f in bm_p.faces if f not in keep_f]
            bmesh.ops.delete(bm_p, geom=del_f, context='FACES')
            for v in bm_p.verts:
                v.co += v.normal * 0.0045
            po = make_bmesh_obj(f"BrigandArcherCloakPatch_{pi}", bm_p, pmat, smooth=True)
            solidify_and_apply(po, 0.0055, offset=1.0, smooth=True)
            hero.add_post_prop(po)
        else:
            bm_p.free()

    # 9. Belted Leather Bolt Quiver Brimming with Feathered Crossbow Bolts on Right Hip!
    waist_z = bones["pelvis"]["tail"].z - 0.015
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    for qo in _build_hip_bolt_quiver_posed(
        w_center, waist_z, w_rx, w_ry, pel_fwd, pel_side, hs,
        mat_boot, mat_leather_d, mat_iron, mat_bolt_wood, mat_fletch, mat_steel_hi,
    ):
        hero.add_post_prop(qo)

    # 10. Detailed Medieval Steel-Prod Crossbow Held Cleanly Across BOTH `hand.L` & `hand.R`!
    hf_l = _measure_posed_hand_frame(hero, "L")
    hf_r = _measure_posed_hand_frame(hero, "R")
    for co in _build_medieval_crossbow_posed(
        hf_l, hf_r, hs, mat_oak, mat_oak_d, mat_steel, mat_iron,
        mat_string, mat_bolt_wood, mat_fletch, mat_steel_hi,
    ):
        hero.add_post_prop(co)

    all_objs = list(hero.all_objs) + base_objs
    export_and_verify_mini(
        "enemy_brigand_archer",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=9600,
    )


# ===========================================================================
# 2. KARST CRYPT GHOUL / CAVE CRAWLER (`enemy_crypt_ghoul`)
# ===========================================================================

def _build_ghoul_anatomical_torso(pelvis_c, waist_c, thorax_c, hunch_c, neck_c, head_c, mat_flesh, mat_bone_rid):
    """Sculpt ONE continuous, organic emaciated ghoul torso with INTEGRATED protruding ribcage ridges,
    sunken abdomen, sharp iliac hip crests, protruding clavicles, hunched scapulae & continuous knobbly
    dorsal spine ridge (ZERO floating tubes or detached spheres!)."""
    objs = []
    ctrl = [
        pelvis_c + Vector((0.0, 0.030, -0.055)),
        pelvis_c,
        waist_c,
        waist_c.lerp(thorax_c, 0.45),
        thorax_c,
        hunch_c,
        neck_c,
        head_c + Vector((0.0, 0.052, -0.026)),
    ]
    pts = _catmull_rom_chain(ctrl, subdivisions=4)
    n_v = len(pts)
    rads_ctrl = [0.084, 0.106, 0.070, 0.086, 0.128, 0.122, 0.068, 0.052]
    ax_ctrl   = [1.16,  1.22,  1.04,  1.12,  1.28,  1.22,  0.94,  0.88]
    ay_ctrl   = [0.84,  0.86,  0.72,  0.84,  0.94,  0.96,  0.94,  0.90]
    rads = _interp_list(rads_ctrl, subdivisions=4)
    axs  = _interp_list(ax_ctrl, subdivisions=4)
    ays  = _interp_list(ay_ctrl, subdivisions=4)

    # Parallel-transport framing along spine
    tangents = []
    for i in range(n_v):
        t = (pts[min(n_v - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        tangents.append(t)

    ax = Vector((1.0, 0.0, 0.0))
    bm = bmesh.new()
    u_s = 36
    rings = []
    for i in range(n_v):
        tv = i / float(n_v - 1)  # 0=pelvis bottom, ~0.28=waist, ~0.62=chest, ~0.78=hunch, 1=neck/head
        td = tangents[i]
        ax_i = (ax - td * ax.dot(td)).normalized()
        ay_i = td.cross(ax_i).normalized()
        if ay_i.y < 0.0:
            ay_i = -ay_i

        rad = rads[i]
        sx, sy = axs[i], ays[i]
        ring = []
        for iu in range(u_s):
            a = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(a), math.sin(a)  # ca=X, sa=+1 dorsal (back), sa=-1 ventral (front)
            front_w = max(0.0, -sa)
            back_w  = max(0.0, sa)

            # 1. PRONOUNCED SCULPTED EMACIATED RIBCAGE RIDGES (6 crisp protruding ribs & sunken intercostals!)
            rib_env = math.exp(-(((tv - 0.54) / 0.18) ** 2))
            rib_side_env = math.exp(-(((abs(ca) - 0.58) / 0.42) ** 2)) * (0.20 + 0.80 * max(0.0, 0.50 - sa))
            rib_s = math.sin((tv - 0.34) * math.pi * 12.0 - (1.0 - abs(ca)) * 1.6)
            rib_disp = 0.0235 * rib_env * rib_side_env * (rib_s if rib_s > 0 else rib_s * 0.85)

            # 2. SUNKEN STERNUM VALLEY & STARVED HOLLOW BELLY
            sternum_in = -0.018 * math.exp(-((ca / 0.22) ** 2)) * (front_w ** 1.8) * math.exp(-(((tv - 0.55) / 0.20) ** 2))
            belly_in   = -0.026 * (front_w ** 1.5) * math.exp(-(((tv - 0.28) / 0.11) ** 2))

            # 3. PROTRUDING CLAVICLES & WING-LIKE HUNCHED SCAPULAE
            clav_out = 0.017 * math.exp(-(((tv - 0.79) / 0.045) ** 2)) * (front_w ** 1.4) * (0.4 + 0.6 * abs(ca))
            scap_out = 0.030 * math.exp(-(((tv - 0.70) / 0.10) ** 2)) * (back_w ** 1.6) * math.exp(-(((abs(ca) - 0.48) / 0.26) ** 2))

            # 4. PRONOUNCED KNOBBLY DORSAL SPINE RIDGE (embedded continuous bony spinous vertebrae!)
            spine_w = math.exp(-((ca / 0.15) ** 2)) * (back_w ** 2.2) * math.exp(-(((tv - 0.52) / 0.38) ** 2))
            spine_knob = 0.036 * spine_w * (0.35 + 0.65 * (max(0.0, math.sin(tv * math.pi * 20.0)) ** 1.35))

            # 5. CORDED NECK TENDONS
            neck_cord = 0.009 * math.exp(-(((tv - 0.90) / 0.08) ** 2)) * math.exp(-(((abs(ca) - 0.45) / 0.20) ** 2))

            disp = rib_disp + sternum_in + belly_in + clav_out + scap_out + spine_knob + neck_cord
            r_x = rad * sx + disp * (0.90 if abs(ca) > 0.3 else 0.4)
            r_y = rad * sy + disp
            v_pos = pts[i] + ax_i * (ca * r_x) + ay_i * (sa * r_y)
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    for ri in range(n_v - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    c_bot = bm.verts.new(pts[0] - tangents[0] * 0.03)
    c_top = bm.verts.new(pts[-1] + tangents[-1] * 0.02)
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm.faces.new((rings[0][niu], rings[0][iu], c_bot))
        bm.faces.new((rings[-1][iu], rings[-1][niu], c_top))

    torso_obj = _finish_solid("GhoulAnatomicalTorso", bm, mat_flesh, smooth=True)
    solidify_and_apply(torso_obj, 0.0, subsurf=1, smooth=True)
    objs.append(torso_obj)

    # Embedded Bony Spine Crest Tips (seated deeply INSIDE the dorsal spine ridge so ZERO float!)
    bm_sp = bmesh.new()
    for vi in range(9):
        idx = int(round((0.18 + 0.64 * (vi / 8.0)) * (n_v - 1)))
        td = tangents[idx]
        ax_i = (ax - td * ax.dot(td)).normalized()
        ay_i = td.cross(ax_i).normalized()
        if ay_i.y < 0.0:
            ay_i = -ay_i
        # Root seated deep inside back surface, bony crest protruding smoothly out!
        p_in  = pts[idx] + ay_i * (rads[idx] * ays[idx] * 0.72)
        p_out = pts[idx] + ay_i * (rads[idx] * ays[idx] + 0.034) - td * 0.012
        loft_tube(bm_sp, [p_in, p_in.lerp(p_out, 0.65), p_out], [0.020, 0.015, 0.0055], segs=6, aspect_x=0.62, aspect_y=1.35)
    objs.append(make_bmesh_obj("GhoulSpineCrestKnobs", bm_sp, mat_bone_rid, smooth=True))
    return objs


def _build_ghoul_snarling_head(center, rot_mat, mat_flesh, mat_flesh_d, mat_socket, mat_eye_glow, mat_teeth):
    """Sculpt a terrifying feral snarling bald skull-like undead ghoul head with deep sunken sockets,
    organic brow ridge, swept feral ears, eerie glowing pale-amber eyes (#fbbf24) & jagged fangs!"""
    objs = []

    def _w(lx, ly, lz):
        return center + rot_mat @ Vector((lx, ly, lz))

    # 1. Organic Sculpted Bald Skull-Like Cranium & Gaunt Cheekbones
    bm_h = bmesh.new()
    u_s, v_s = 28, 18
    c_rings = []
    for iv in range(1, v_s):
        phi = math.pi * iv / float(v_s)
        sp, cp = math.sin(phi), math.cos(phi)
        row = []
        for iu in range(u_s):
            a = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(a), math.sin(a)
            front_w = max(0.0, -sa)
            rx = 0.086 * sp
            ry = 0.112 * sp
            rz = 0.096 * cp
            if cp < 0.0:
                rx *= (1.0 - 0.24 * (-cp))
            temple_in = -0.015 * (abs(ca) ** 2.0) * math.exp(-((cp - 0.12) / 0.28) ** 2) * (0.4 + 0.6 * front_w)
            # Heavy V-scowling supraorbital brow integrated cleanly into the cranium!
            brow_dip = 0.018 * (front_w ** 2.2) * math.exp(-((cp - (0.18 + 0.09 * abs(ca))) / 0.11) ** 2)
            eye_l = math.exp(-(((ca - 0.40) / 0.22) ** 2 + ((cp + 0.01) / 0.16) ** 2))
            eye_r = math.exp(-(((ca + 0.40) / 0.22) ** 2 + ((cp + 0.01) / 0.16) ** 2))
            sock_in = -0.032 * (eye_l + eye_r) * (front_w ** 1.4)
            cheek_l = math.exp(-(((ca - 0.64) / 0.22) ** 2 + ((cp + 0.24) / 0.16) ** 2))
            cheek_r = math.exp(-(((ca + 0.64) / 0.22) ** 2 + ((cp + 0.24) / 0.16) ** 2))
            cheek_out = 0.020 * (cheek_l + cheek_r) * (0.35 + 0.65 * front_w)
            snout_out = 0.024 * (front_w ** 2.5) * math.exp(-((cp + 0.42) / 0.20) ** 2)
            occip = 0.012 * max(0.0, sa) ** 2.0 * math.exp(-((cp - 0.05) / 0.35) ** 2)

            px = ca * (rx + temple_in + cheek_out)
            py = sa * (ry + brow_dip + sock_in + snout_out + occip) + 0.014
            pz = rz + 0.018
            row.append(bm_h.verts.new(_w(px, py, pz)))
        c_rings.append(row)

    top_v = bm_h.verts.new(_w(0.0, 0.015, 0.018 + 0.096))
    bot_v = bm_h.verts.new(_w(0.0, 0.018, 0.018 - 0.080))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_h.faces.new((top_v, c_rings[0][iu], c_rings[0][niu]))
        bm_h.faces.new((bot_v, c_rings[-1][niu], c_rings[-1][iu]))
    for iv in range(len(c_rings) - 1):
        ra, rb = c_rings[iv], c_rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm_h.faces.new((ra[iu], rb[iu], rb[niu], ra[niu]))
    cran_o = _finish_solid("GhoulCranium", bm_h, mat_flesh, smooth=True)
    solidify_and_apply(cran_o, 0.0, subsurf=1, smooth=True)
    objs.append(cran_o)

    # 2. Fierce Scowling Brow Ridge Crest & Swept-Back Pointed Feral Ears
    bm_er = bmesh.new()
    brow_pts = [
        _w(-0.068, -0.056,  0.026),
        _w(-0.040, -0.094,  0.032),
        _w( 0.000, -0.104,  0.014),
        _w( 0.040, -0.094,  0.032),
        _w( 0.068, -0.056,  0.026),
    ]
    loft_tube(bm_er, brow_pts, [0.009, 0.013, 0.011, 0.013, 0.009], segs=7)
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_er,
            [_w(sgn * 0.072, 0.004, 0.006), _w(sgn * 0.114, 0.044, 0.024), _w(sgn * 0.144, 0.082, 0.036)],
            [0.019, 0.013, 0.0028], segs=6, aspect_x=0.42, aspect_y=1.35,
        )
    objs.append(make_bmesh_obj("GhoulEars", bm_er, mat_flesh_d, smooth=True))

    # 3. Deep Sunken Dark Orbital Hollows & Piercing Pale-Amber Eyes (#fbbf24)!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        objs.append(add_sphere_part(
            f"GhoulSocket_{lbl}", _w(sgn * 0.033, -0.086, 0.005), 0.025, mat_socket,
            segs=10, rings=8, scale_vec=(1.15, 0.56, 0.72), rot_mat=rot_mat,
        ))
        objs.append(add_sphere_part(
            f"GhoulAmberEye_{lbl}", _w(sgn * 0.033, -0.098, 0.005), 0.0074, mat_eye_glow,
            segs=10, rings=8, scale_vec=(1.25, 0.60, 0.58), rot_mat=rot_mat @ rot_deg(0, -sgn * 16, sgn * 12),
        ))
    objs.append(add_sphere_part(
        "GhoulNoseHollow", _w(0.0, -0.104, -0.018), 0.012, mat_socket,
        segs=8, rings=6, scale_vec=(0.75, 0.48, 1.12), rot_mat=rot_mat,
    ))
    objs.append(add_sphere_part(
        "GhoulMouthVoid", _w(0.0, -0.080, -0.062), 0.042, mat_socket,
        segs=10, rings=8, scale_vec=(0.90, 0.86, 0.74), rot_mat=rot_mat,
    ))

    # 4. Sleek Organic Snarling Lower Jaw + Jagged Ivory Fangs!
    bm_jw = bmesh.new()
    jaw_pts = _catmull_rom_chain([
        _w(-0.056, -0.008, -0.022),
        _w(-0.052, -0.048, -0.076),
        _w(-0.034, -0.092, -0.102),
        _w( 0.000, -0.110, -0.108),
        _w( 0.034, -0.092, -0.102),
        _w( 0.052, -0.048, -0.076),
        _w( 0.056, -0.008, -0.022),
    ], subdivisions=2)
    jaw_rads = _interp_list([0.012, 0.017, 0.017, 0.019, 0.017, 0.017, 0.012], subdivisions=2)
    loft_tube(bm_jw, jaw_pts, jaw_rads, segs=8)
    objs.append(make_bmesh_obj("GhoulSnarlJaw", bm_jw, mat_flesh, smooth=True))

    bm_th = bmesh.new()
    for ti in range(-3, 4):
        ang = ti * 0.24
        tx = math.sin(ang) * 0.044
        ty = -0.064 - math.cos(ang) * 0.044
        is_fang = abs(ti) == 2
        u_len = 0.026 if is_fang else 0.015
        l_len = 0.022 if is_fang else 0.014
        loft_tube(bm_th, [_w(tx, ty, -0.048), _w(tx * 1.02, ty - 0.003, -0.048 - u_len)], [0.0058 if is_fang else 0.0044, 0.0013], segs=5)
        loft_tube(bm_th, [_w(tx * 0.92, ty + 0.003, -0.098), _w(tx * 0.94, ty - 0.001, -0.098 + l_len)], [0.0052 if is_fang else 0.0040, 0.0013], segs=5)
    objs.append(make_bmesh_obj("GhoulFangs", bm_th, mat_teeth, smooth=False))
    return objs


def _build_ghoul_clawed_hand(name_prefix, wrist_p, fwd_d, side_d, up_d, mat_flesh, mat_claws, side_sgn=1.0, curl_mult=1.0):
    """Sculpt an expressive organic gaunt clawed ghoul hand with splayed crooked fingers & wicked talons!"""
    objs = []
    bm_h = bmesh.new()
    bm_c = bmesh.new()

    palm_m = wrist_p + fwd_d * 0.044
    palm_k = wrist_p + fwd_d * 0.088 + up_d * 0.008
    loft_tube(bm_h, [wrist_p - fwd_d * 0.022, wrist_p, palm_m, palm_k],
              [0.027, 0.029, 0.037, 0.040], segs=9, aspect_x=1.28, aspect_y=0.54, up_hint=up_d)

    # 4 expressive splayed bony fingers arching outward-upward then curling sharply inward like predator hooks!
    f_specs = [
        (-0.032, 0.105,  0.52,  0.24, 0.0108),
        (-0.010, 0.118,  0.16,  0.14, 0.0114),
        ( 0.012, 0.110, -0.18,  0.04, 0.0105),
        ( 0.032, 0.090, -0.52, -0.12, 0.0092),
    ]
    for lat_o, flen, splay, lift, r0 in f_specs:
        lat = side_sgn * lat_o
        fd = (fwd_d + side_d * (side_sgn * splay * 0.42) + up_d * (lift * 0.34)).normalized()
        p0 = palm_k + side_d * lat + up_d * 0.004
        p1 = p0 + fd * (flen * 0.44) + up_d * (flen * 0.16)
        p2 = p1 + fd * (flen * 0.36) - up_d * (flen * 0.22 * curl_mult)
        p3 = p2 + fd * (flen * 0.18) - up_d * (flen * 0.46 * curl_mult)
        fpts = _catmull_rom_chain([p0, p1, p2, p3], subdivisions=2)
        frads = _interp_list([r0, r0 * 0.88, r0 * 0.72, r0 * 0.54], subdivisions=2)
        loft_tube(bm_h, fpts, frads, segs=6, up_hint=up_d)

        # Wicked curved dark-ivory talon hooking cleanly from fingertip!
        c_dir = (p3 - p2).normalized()
        c_mid = p3 + c_dir * 0.022 - up_d * (0.012 * curl_mult)
        c_tip = c_mid + c_dir * 0.020 - up_d * (0.022 * curl_mult) - fwd_d * 0.008
        loft_tube(bm_c, [p3, c_mid, c_tip], [r0 * 0.54, r0 * 0.30, 0.0014], segs=5)

    # Opposing clawed thumb
    td = (fwd_d * 0.52 - side_d * (side_sgn * 0.74) - up_d * 0.30).normalized()
    tp0 = palm_m - side_d * (side_sgn * 0.028) - up_d * 0.004
    tp1 = tp0 + td * 0.046
    tp2 = tp1 + (td * 0.50 + fwd_d * 0.50 - up_d * 0.35).normalized() * 0.040
    tp3 = tp2 + (fwd_d * 0.35 - up_d * 0.65 + side_d * (side_sgn * 0.35)).normalized() * 0.034
    loft_tube(bm_h, [tp0, tp1, tp2], [0.0118, 0.0098, 0.0072], segs=6)
    loft_tube(bm_c, [tp2, tp3], [0.0072, 0.0016], segs=5)

    objs.append(make_bmesh_obj(f"{name_prefix}_Fingers", bm_h, mat_flesh, smooth=True))
    objs.append(make_bmesh_obj(f"{name_prefix}_Claws", bm_c, mat_claws, smooth=True))
    return objs


def _build_ghoul_clawed_foot(name_prefix, ankle_p, fwd_d, mat_flesh, mat_claws, z_ground):
    """Sculpt a continuous organic arched ghoul foot with splayed clawed toes gripping the crypt stone."""
    objs = []
    bm_f = bmesh.new()
    bm_c = bmesh.new()
    f_d = Vector((fwd_d.x, fwd_d.y, 0.0)).normalized()
    s_d = Vector((-f_d.y, f_d.x, 0.0)).normalized()
    up_d = Vector((0.0, 0.0, 1.0))

    heel = Vector((ankle_p.x, ankle_p.y, z_ground + 0.020)) - f_d * 0.022
    mid  = Vector((ankle_p.x, ankle_p.y, z_ground + 0.026)) + f_d * 0.036
    ball = Vector((ankle_p.x, ankle_p.y, z_ground + 0.019)) + f_d * 0.092
    f_chain = _catmull_rom_chain([ankle_p + Vector((0, 0, 0.030)), heel, mid, ball], subdivisions=2)
    f_rads  = _interp_list([0.026, 0.028, 0.032, 0.036], subdivisions=2)
    loft_tube(bm_f, f_chain, f_rads, segs=9, aspect_x=1.18, aspect_y=0.68, up_hint=up_d)

    for lat_o, t_len, ang_o in ((-0.028, 0.060, -0.26), (-0.009, 0.070, -0.06), (0.011, 0.066, 0.08), (0.029, 0.054, 0.26)):
        td = (f_d + s_d * ang_o).normalized()
        t0 = ball + s_d * lat_o
        t1 = t0 + td * (t_len * 0.56) + up_d * 0.008
        t2 = Vector((t1.x, t1.y, z_ground + 0.010)) + td * (t_len * 0.46)
        loft_tube(bm_f, [t0, t1, t2], [0.0110, 0.0090, 0.0064], segs=6)
        c_tip = Vector((t2.x, t2.y, z_ground + 0.003)) + td * 0.028
        loft_tube(bm_c, [t2, c_tip], [0.0064, 0.0014], segs=5)

    objs.append(make_bmesh_obj(f"{name_prefix}_Foot", bm_f, mat_flesh, smooth=True))
    objs.append(make_bmesh_obj(f"{name_prefix}_Toes", bm_c, mat_claws, smooth=True))
    return objs


def build_enemy_crypt_ghoul():
    clear_scene()
    base_objs, base_top_z = build_fantasy_base("CryptGhoul", radius=0.45, height=0.090, style="crypt_bones", seed=85)
    z0 = base_top_z - 0.003

    mat_flesh    = make_pbr_mat("GhoulFleshPale",   "#929086", metallic=0.00, roughness=0.76, coat=0.02, specular=0.22, mobile_mat_type=0)
    mat_flesh_d  = make_pbr_mat("GhoulFleshShade",  "#686862", metallic=0.00, roughness=0.82, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_bone_rid = make_pbr_mat("GhoulBoneRidge",   "#aea99b", metallic=0.00, roughness=0.74, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_socket   = make_pbr_mat("GhoulSocketDark",  "#100e13", metallic=0.00, roughness=0.94, coat=0.0, specular=0.06, mobile_mat_type=0)
    mat_eye_glow = make_pbr_mat("GhoulAmberEye",    "#fbbf24", metallic=0.00, roughness=0.14, emission_hex="#fbbf24", emission_strength=4.6, mobile_mat_type=3)
    mat_claws    = make_pbr_mat("GhoulClaws",       "#463f37", metallic=0.04, roughness=0.58, coat=0.04, mobile_mat_type=0)
    mat_teeth    = make_pbr_mat("GhoulTeeth",       "#cfc2a2", metallic=0.00, roughness=0.62, coat=0.04, mobile_mat_type=0)
    mat_rag      = make_pbr_mat("GhoulMinerRag",    "#4f4133", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_rag_d    = make_pbr_mat("GhoulMinerRagD",   "#342a21", metallic=0.00, roughness=0.92, coat=0.0, specular=0.10, mobile_mat_type=0)
    mat_rope     = make_pbr_mat("GhoulRope",        "#7d6b4e", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_rock     = make_pbr_mat("GhoulKarstRock",   "#4d5054", metallic=0.02, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)

    ghoul_objs = []

    # Jagged karst limestone rock outcrop on the left-front for dynamic crouched footing
    base_objs.append(add_faceted_box(
        "GhoulKarstLedge", Vector((0.155, -0.085, z0 + 0.042)),
        (0.185, 0.175, 0.095), rot_deg(6, -8, 22), mat_rock, bevel=0.022,
    ))
    ledge_top_z = z0 + 0.086

    # 1. Hunched Crouching Pounce Landmarks
    pelvis_c = Vector(( 0.000,  0.145, z0 + 0.445))
    waist_c  = Vector((-0.004,  0.075, z0 + 0.565))
    thorax_c = Vector((-0.008, -0.055, z0 + 0.725))
    hunch_c  = Vector((-0.010, -0.145, z0 + 0.805))
    neck_c   = Vector((-0.012, -0.228, z0 + 0.808))
    head_c   = Vector((-0.015, -0.318, z0 + 0.818))

    # 2. Continuous Organic Emaciated Torso (with integrated sculpted ribcage, scapulae & knobbly spine!)
    ghoul_objs.extend(_build_ghoul_anatomical_torso(
        pelvis_c, waist_c, thorax_c, hunch_c, neck_c, head_c, mat_flesh, mat_bone_rid,
    ))

    # 3. Feral Snarling Bald Skull-Like Head
    ghoul_objs.extend(_build_ghoul_snarling_head(
        head_c, rot_deg(12.0, -6.0, 8.0), mat_flesh, mat_flesh_d, mat_socket, mat_eye_glow, mat_teeth,
    ))

    # 4. Smooth Multi-Station Sinewy Crouching Legs (Catmull-Rom + Subsurf = ZERO angular pipe kinks!)
    leg_specs = [
        (
            "L", 1.0, ledge_top_z,
            [
                pelvis_c + Vector(( 0.068,  0.015, -0.012)),   # deep hip root inside pelvis!
                Vector(( 0.135, -0.055, z0 + 0.478)),          # muscular upper thigh/glute
                Vector(( 0.175, -0.165, z0 + 0.452)),          # distal quad above knee
                Vector(( 0.188, -0.195, z0 + 0.412)),          # knobbly flexed knee
                Vector(( 0.176, -0.138, z0 + 0.285)),          # sinewy upper calf bulge
                Vector(( 0.164, -0.105, z0 + 0.175)),          # tapered Achilles shin
                Vector(( 0.155, -0.088, ledge_top_z + 0.032)), # ankle on karst rock!
            ],
            [0.078, 0.072, 0.054, 0.044, 0.044, 0.032, 0.027],
            Vector((0.18, -0.98, 0.0)),
        ),
        (
            "R", -1.0, z0,
            [
                pelvis_c + Vector((-0.070,  0.022, -0.012)),
                Vector((-0.145,  0.012, z0 + 0.435)),
                Vector((-0.190, -0.068, z0 + 0.392)),
                Vector((-0.202, -0.095, z0 + 0.348)),
                Vector((-0.192, -0.008, z0 + 0.232)),
                Vector((-0.182,  0.055, z0 + 0.125)),
                Vector((-0.175,  0.085, z0 + 0.034)),
            ],
            [0.078, 0.072, 0.054, 0.044, 0.044, 0.032, 0.027],
            Vector((-0.22, -0.97, 0.0)),
        ),
    ]
    for lbl, sgn, zg, ctrl_pts, ctrl_rads, pfwd in leg_specs:
        sm_pts = _catmull_rom_chain(ctrl_pts, subdivisions=3)
        sm_rads = _interp_list(ctrl_rads, subdivisions=3)
        sm_ax = [0.88] * len(sm_pts)
        sm_ay = [1.16] * len(sm_pts)
        bm_lg = bmesh.new()
        _loft_aniso_tube(bm_lg, sm_pts, sm_rads, sm_ax, sm_ay, segs=12, up_hint=Vector((1, 0, 0)))
        lg_o = make_bmesh_obj(f"GhoulLeg_{lbl}", bm_lg, mat_flesh, smooth=True)
        solidify_and_apply(lg_o, 0.0, subsurf=1, smooth=True)
        ghoul_objs.append(lg_o)
        ghoul_objs.extend(_build_ghoul_clawed_foot(f"GhoulFoot_{lbl}", ctrl_pts[-1], pfwd, mat_flesh, mat_claws, zg))

    # 5. Smooth Multi-Station Sinewy Arms & Expressive Clawed Hands Poised to Pounce!
    arm_specs = [
        (
            "L", 1.0, 0.95,
            [
                hunch_c + Vector(( 0.105, -0.005, -0.015)),   # deep shoulder root inside torso!
                hunch_c + Vector(( 0.178, -0.015, -0.018)),   # rounded gaunt deltoid cap
                Vector(( 0.252,  0.005, z0 + 0.720)),         # corded upper arm
                Vector(( 0.268,  0.008, z0 + 0.678)),         # bent bony elbow
                Vector(( 0.262, -0.145, z0 + 0.658)),         # sinewy forearm
                Vector(( 0.218, -0.335, z0 + 0.688)),         # wrist lunging forward!
            ],
            [0.068, 0.060, 0.044, 0.036, 0.038, 0.027],
            Vector((-0.18, -0.96, 0.16)).normalized(),
            Vector(( 0.96, -0.20, 0.18)).normalized(),
            Vector(( 0.12,  0.22, 0.96)).normalized(),
        ),
        (
            "R", -1.0, 1.12,
            [
                hunch_c + Vector((-0.108, -0.002, -0.018)),
                hunch_c + Vector((-0.180, -0.008, -0.020)),
                Vector((-0.262,  0.030, z0 + 0.665)),
                Vector((-0.278,  0.040, z0 + 0.618)),
                Vector((-0.268, -0.115, z0 + 0.455)),
                Vector((-0.225, -0.290, z0 + 0.348)),
            ],
            [0.068, 0.060, 0.044, 0.036, 0.038, 0.027],
            Vector(( 0.22, -0.94, -0.18)).normalized(),
            Vector(( 0.95,  0.24, -0.16)).normalized(),
            Vector((-0.12, -0.16,  0.97)).normalized(),
        ),
    ]
    for lbl, sgn, c_mul, ctrl_pts, ctrl_rads, h_fwd, h_side, h_up in arm_specs:
        sm_pts = _catmull_rom_chain(ctrl_pts, subdivisions=3)
        sm_rads = _interp_list(ctrl_rads, subdivisions=3)
        sm_ax = [0.94] * len(sm_pts)
        sm_ay = [1.08] * len(sm_pts)
        bm_a = bmesh.new()
        _loft_aniso_tube(bm_a, sm_pts, sm_rads, sm_ax, sm_ay, segs=12, up_hint=Vector((0, 0, 1)))
        a_o = make_bmesh_obj(f"GhoulArm_{lbl}", bm_a, mat_flesh, smooth=True)
        solidify_and_apply(a_o, 0.0, subsurf=1, smooth=True)
        ghoul_objs.append(a_o)
        ghoul_objs.extend(_build_ghoul_clawed_hand(
            f"GhoulHand_{lbl}", ctrl_pts[-1], h_fwd, h_side, h_up,
            mat_flesh, mat_claws, side_sgn=sgn, curl_mult=c_mul,
        ))

    # 6. Contoured Frayed Waist Rope (hugging the actual tilted pelvis cleanly!) & Tattered Miner's Loincloth!
    bm_rp = bmesh.new()
    rp_pts = []
    pel_dir = (waist_c - pelvis_c).normalized()
    rp_side = Vector((1.0, 0.0, 0.0))
    rp_back = pel_dir.cross(rp_side).normalized()
    if rp_back.y < 0.0:
        rp_back = -rp_back
    rp_center = pelvis_c.lerp(waist_c, 0.28)
    for k in range(29):
        a = 2.0 * math.pi * (k % 28) / 28.0
        ca, sa = math.cos(a), math.sin(a)
        rp_pts.append(rp_center + rp_side * (ca * 0.132) + rp_back * (sa * 0.098))
    loft_tube(bm_rp, rp_pts, [0.013] * len(rp_pts), segs=7, cap_start=False, cap_end=False)
    ghoul_objs.append(make_bmesh_obj("GhoulWaistRope", bm_rp, mat_rope, smooth=True))

    # Tattered stained miner's loincloth panels hanging organically from the tilted rope belt (ZERO butt clipping!)
    rag_rng = random.Random(851)
    ghoul_body_targets = [o for o in ghoul_objs if any(k in o.name for k in ("Torso", "Leg"))]
    for rname, y_sgn, top_hw, bot_hw, drop_l, rmat in (
        ("GhoulLoinclothF", -1.0, 0.086, 0.104, 0.255, mat_rag),
        ("GhoulLoinclothB",  1.0, 0.098, 0.118, 0.270, mat_rag_d),
    ):
        bm_rg = bmesh.new()
        nu, nv = 10, 9
        jags = [rag_rng.uniform(-0.048, 0.022) for _ in range(nu + 1)]
        top_anchor = rp_center + rp_back * (y_sgn * (0.122 if y_sgn > 0 else 0.104))
        grid = []
        for iv in range(nv + 1):
            tv = iv / float(nv)
            hw_r = top_hw + (bot_hw - top_hw) * tv
            row = []
            for iu in range(nu + 1):
                tu = (iu / float(nu)) * 2.0 - 1.0
                fold = 0.011 * math.sin(tu * math.pi * 3.0 + tv * 2.2) * tv
                jag = jags[iu] * (tv ** 2.0) - 0.028 * abs(math.sin(tu * 4.5)) * (tv ** 2.1)
                px = top_anchor.x + tu * hw_r
                py = top_anchor.y + y_sgn * ((0.068 if y_sgn > 0 else 0.048) * (tv ** 1.05) + fold)
                pz = top_anchor.z - drop_l * tv + jag
                row.append(bm_rg.verts.new(Vector((px, py, pz))))
            grid.append(row)
        for iv in range(nv):
            for iu in range(nu):
                f = (grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu])
                bm_rg.faces.new(f if y_sgn > 0 else tuple(reversed(f)))
        rg_o = make_bmesh_obj(rname, bm_rg, rmat, smooth=True)
        enforce_body_clearance(rg_o, ghoul_body_targets, min_gap=0.015, push_bias=Vector((0.0, y_sgn, 0.0)), smooth_iters=3)
        solidify_and_apply(rg_o, 0.008, offset=1.0, smooth=True)
        ghoul_objs.append(rg_o)

    # Tattered cloth bandage wrapped around right forearm + trailing rag strip
    bm_bw = bmesh.new()
    fa0 = arm_specs[1][3][3].lerp(arm_specs[1][3][4], 0.35)
    fa1 = arm_specs[1][3][4].lerp(arm_specs[1][3][5], 0.55)
    loft_tube(bm_bw, [fa0, fa0.lerp(fa1, 0.5), fa1], [0.042, 0.040, 0.036], segs=10)
    loft_tube(bm_bw, [fa1, fa1 + Vector((-0.025, 0.045, -0.075)), fa1 + Vector((-0.038, 0.088, -0.145))], [0.018, 0.013, 0.003], segs=5, aspect_x=1.5, aspect_y=0.35)
    ghoul_objs.append(make_bmesh_obj("GhoulForearmRag", bm_bw, mat_rag, smooth=True))

    seat_objs_on_base(ghoul_objs, base_top_z, sink=0.004)
    all_objs = ghoul_objs + base_objs

    export_and_verify_mini(
        "enemy_crypt_ghoul",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=9600,
    )


# ===========================================================================
# 3. AWAKENED ABBEY GARGOYLE (`enemy_stone_gargoyle`) — Sunken Abbey Guardian
# ===========================================================================

def _build_gothic_cornice_plinth(base_top_z, mat_stone, mat_stone_d, mat_stone_hi, mat_moss):
    """Build a broken mossy Gothic Abbey stone cornice plinth mounted squarely on the circular cobble base!
    Returns (plinth_objs, perch_z, front_edge_y)."""
    objs = []
    z0 = base_top_z - 0.008

    # 1. Stepped Cracked Pedestal Base
    objs.append(add_faceted_box(
        "GargPlinthStep1", Vector((0.0, 0.02, z0 + 0.055)),
        (0.56, 0.48, 0.115), rot_deg(0, 0, 2), mat_stone_d, bevel=0.014,
    ))
    objs.append(add_faceted_box(
        "GargPlinthStep2", Vector((0.0, 0.03, z0 + 0.145)),
        (0.46, 0.40, 0.085), rot_deg(0, 0, 0), mat_stone, bevel=0.012,
    ))

    # 2. Carved Gothic Corbel Pillar Shaft with Fluted Corner Colonnettes & Pointed-Arch Relief!
    objs.append(add_faceted_box(
        "GargPlinthShaft", Vector((0.0, 0.04, z0 + 0.315)),
        (0.38, 0.34, 0.275), rot_deg(0, 0, 0), mat_stone, bevel=0.014,
    ))
    for sx in (-0.175, 0.175):
        for sy in (-0.115, 0.195):
            objs.append(add_faceted_cylinder(
                f"GargPlinthCol_{int(sx*100)}_{int(sy*100)}",
                Vector((sx, sy, z0 + 0.315)), 0.034, 0.034, 0.265, None,
                mat_stone_d, segs=10, bevel=0.004, smooth=True,
            ))

    bm_ar = bmesh.new()
    arch_pts = [
        Vector((-0.105, -0.132, z0 + 0.205)),
        Vector((-0.105, -0.132, z0 + 0.335)),
        Vector((-0.072, -0.135, z0 + 0.395)),
        Vector(( 0.000, -0.138, z0 + 0.432)),
        Vector(( 0.072, -0.135, z0 + 0.395)),
        Vector(( 0.105, -0.132, z0 + 0.335)),
        Vector(( 0.105, -0.132, z0 + 0.205)),
    ]
    loft_tube(bm_ar, arch_pts, [0.018] * len(arch_pts), segs=7)
    # Recessed dark Gothic trefoil rose ornament inside the arch apex!
    tref_c = Vector((0.0, -0.136, z0 + 0.355))
    for k in range(3):
        a = math.radians(90 + k * 120)
        p = tref_c + Vector((math.cos(a) * 0.024, 0.0, math.sin(a) * 0.024))
        ret = bmesh.ops.create_uvsphere(bm_ar, u_segments=8, v_segments=6, radius=0.018)
        bmesh.ops.transform(bm_ar, matrix=Matrix.Translation(p) @ Matrix.Diagonal((1.0, 0.45, 1.0, 1.0)), verts=ret["verts"])
    objs.append(make_bmesh_obj("GargPlinthGothicArch", bm_ar, mat_stone_hi, smooth=False))

    # 3. Overhanging Molded Broken Gothic Cornice Ledge
    objs.append(add_faceted_box(
        "GargCorniceCorbel", Vector((0.0, 0.015, z0 + 0.468)),
        (0.46, 0.42, 0.068), rot_deg(0, 0, 0), mat_stone_d, bevel=0.010,
    ))
    bm_top = bmesh.new()
    z_bot_s = z0 + 0.495
    z_top_s = z0 + 0.578
    poly_xy = [
        (-0.275, -0.245),
        (-0.220, -0.262),
        ( 0.000, -0.265),
        ( 0.245, -0.258),
        ( 0.285, -0.215),
        ( 0.278,  0.185),
        ( 0.165,  0.248),
        (-0.045,  0.215),
        (-0.235,  0.235),
        (-0.282,  0.140),
    ]
    b_vs = [bm_top.verts.new(Vector((x, y, z_bot_s))) for x, y in poly_xy]
    t_vs = [bm_top.verts.new(Vector((x * 1.02, y * 1.02, z_top_s + (0.008 if i in (2, 3) else -0.006 if i in (0, 7) else 0.0)))) for i, (x, y) in enumerate(poly_xy)]
    n_p = len(poly_xy)
    for i in range(n_p):
        ni = (i + 1) % n_p
        bm_top.faces.new((b_vs[i], b_vs[ni], t_vs[ni], t_vs[i]))
    bm_top.faces.new(list(reversed(b_vs)))
    bm_top.faces.new(t_vs)
    bmesh.ops.bevel(bm_top, geom=bm_top.edges[:], offset=0.010, segments=2, affect='EDGES')
    objs.append(_finish_solid("GargCorniceSlab", bm_top, mat_stone_hi, smooth=False))

    # Fallen broken stone rubble chunks around the pedestal foot
    for ri, (rx, ry, rw, rd, rh, rz_deg) in enumerate((
        (-0.26, -0.23, 0.095, 0.075, 0.055, 28),
        ( 0.28, -0.18, 0.082, 0.068, 0.048, -35),
        (-0.24,  0.24, 0.092, 0.082, 0.062, 52),
        ( 0.22,  0.26, 0.075, 0.065, 0.044, 14),
    )):
        objs.append(add_faceted_box(
            f"GargPlinthRubble_{ri}", Vector((rx, ry, z0 + rh * 0.45)),
            (rw, rd, rh), rot_deg(8, -6, rz_deg), mat_stone_d if ri % 2 == 0 else mat_stone, bevel=0.012,
        ))

    # Organic Irregular Creeping Abbey Moss Mats (multi-tuft clusters, NOT smooth pancake spheres!)
    moss_spots = [
        (Vector((-0.232, -0.212, z_top_s + 0.002)), Vector((0, 0, 1)), 0.068, 0.014, 861),
        (Vector(( 0.218,  0.145, z_top_s + 0.002)), Vector((0, 0, 1)), 0.075, 0.016, 862),
        (Vector((-0.238, -0.165, z0 + 0.112)),      Vector((0, 0, 1)), 0.072, 0.016, 863),
        (Vector(( 0.205, -0.192, z0 + 0.110)),      Vector((0, 0, 1)), 0.062, 0.014, 864),
        (Vector(( 0.065, -0.262, z_top_s - 0.025)), Vector((0, -1, 0.2)), 0.048, 0.012, 865),
    ]
    for mi, (mp, mn, sr, th, sd) in enumerate(moss_spots):
        objs.append(_add_moss_cluster(f"GargPlinthMoss_{mi}", mp, mn, sr, th, mat_moss, seed=sd, n_blobs=8))

    return objs, z_top_s, -0.265


def _build_gargoyle_horned_head(center, rot_mat, mat_stone, mat_stone_d, mat_horn, mat_eye_glow):
    """Sculpt a fierce chiseled Gothic cathedral demon-gargoyle head with smooth sculpted brow ridges,
    high cheekbones, flaring snarling muzzle, curved fangs, ribbed demon horns & glowing violet eyes!"""
    objs = []

    def _w(lx, ly, lz):
        return center + rot_mat @ Vector((lx, ly, lz))

    # 1. Sculpted Smooth-Chiseled Stone Demon Cranium & Snarling Upper Snout
    bm = bmesh.new()
    u_s, v_s = 28, 18
    rings = []
    for iv in range(1, v_s):
        phi = math.pi * iv / float(v_s)
        sp, cp = math.sin(phi), math.cos(phi)
        row = []
        for iu in range(u_s):
            a = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(a), math.sin(a)
            front_w = max(0.0, -sa)
            rx = 0.096 * sp
            ry = 0.120 * sp
            rz = 0.098 * cp
            # Deeply sculpted V-frowning Gothic demon brow ridge!
            brow = 0.026 * (front_w ** 1.8) * math.exp(-((cp - (0.16 + 0.11 * abs(ca))) / 0.11) ** 2)
            # Deeply recessed sinister eye sockets
            e_l = math.exp(-(((ca - 0.40) / 0.22) ** 2 + ((cp + 0.01) / 0.14) ** 2))
            e_r = math.exp(-(((ca + 0.40) / 0.22) ** 2 + ((cp + 0.01) / 0.14) ** 2))
            sock = -0.032 * (e_l + e_r) * (front_w ** 1.4)
            # Sculpted feline-demonic snout, flared nostrils & angular cheekbones!
            snout = 0.048 * (front_w ** 2.3) * math.exp(-((cp + 0.34) / 0.22) ** 2)
            cheek = 0.024 * math.exp(-(((abs(ca) - 0.66) / 0.22) ** 2 + ((cp + 0.22) / 0.16) ** 2))
            crest = 0.018 * (max(0.0, 1.0 - abs(ca) * 2.5) ** 2.0) * max(0.0, cp)

            px = ca * (rx + cheek)
            py = sa * (ry + brow + sock + snout) + 0.012
            pz = rz + 0.015 + crest
            row.append(bm.verts.new(_w(px, py, pz)))
        rings.append(row)

    top_v = bm.verts.new(_w(0.0, 0.012, 0.015 + 0.112))
    bot_v = bm.verts.new(_w(0.0, 0.015, 0.015 - 0.088))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm.faces.new((top_v, rings[0][iu], rings[0][niu]))
        bm.faces.new((bot_v, rings[-1][niu], rings[-1][iu]))
    for iv in range(len(rings) - 1):
        ra, rb = rings[iv], rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm.faces.new((ra[iu], rb[iu], rb[niu], ra[niu]))
    cran_o = _finish_solid("GargoyleCranium", bm, mat_stone, smooth=True)
    solidify_and_apply(cran_o, 0.0, subsurf=1, smooth=True)
    objs.append(cran_o)

    # 2. Tapered Roaring Gothic Demon Lower Jaw, Chiseled Chin-Spike & Swept Bat Ears!
    bm_j = bmesh.new()
    jaw_pts = _catmull_rom_chain([
        _w(-0.064, -0.010, -0.024),
        _w(-0.056, -0.062, -0.080),
        _w(-0.032, -0.118, -0.104),
        _w( 0.000, -0.140, -0.110),
        _w( 0.032, -0.118, -0.104),
        _w( 0.056, -0.062, -0.080),
        _w( 0.064, -0.010, -0.024),
    ], subdivisions=2)
    jaw_rads = _interp_list([0.014, 0.018, 0.018, 0.020, 0.018, 0.018, 0.014], subdivisions=2)
    loft_tube(bm_j, jaw_pts, jaw_rads, segs=8)
    loft_tube(bm_j, [_w(0.0, -0.130, -0.112), _w(0.0, -0.148, -0.168)], [0.019, 0.003], segs=6)
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_j,
            [_w(sgn * 0.082, -0.004, 0.016), _w(sgn * 0.146, 0.044, 0.052), _w(sgn * 0.194, 0.098, 0.078)],
            [0.025, 0.017, 0.0035], segs=6, aspect_x=0.42, aspect_y=1.35,
        )
    objs.append(make_bmesh_obj("GargoyleJawEars", bm_j, mat_stone_d, smooth=True))

    mat_mouth = make_pbr_mat("GargoyleMouthDark", "#19181e", metallic=0.0, roughness=0.94, mobile_mat_type=0)
    objs.append(add_sphere_part(
        "GargoyleMouthVoid", _w(0.0, -0.098, -0.066), 0.046, mat_mouth,
        segs=10, rings=8, scale_vec=(0.98, 0.88, 0.72), rot_mat=rot_mat,
    ))
    bm_fg = bmesh.new()
    for ti in (-2, -1, 1, 2):
        ang = ti * 0.28
        tx = math.sin(ang) * 0.050
        ty = -0.078 - math.cos(ang) * 0.056
        fl = 0.032 if abs(ti) == 2 else 0.020
        loft_tube(bm_fg, [_w(tx, ty, -0.046), _w(tx, ty - 0.004, -0.046 - fl)], [0.0078, 0.0016], segs=5)
        loft_tube(bm_fg, [_w(tx * 0.92, ty + 0.004, -0.096), _w(tx * 0.92, ty, -0.096 + fl * 0.85)], [0.0072, 0.0016], segs=5)
    objs.append(make_bmesh_obj("GargoyleFangs", bm_fg, mat_horn, smooth=False))

    # 3. Fierce Slanted Glowing Violet Eyes (#c084fc) deep under the dark sculpted orbital brow!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        objs.append(add_sphere_part(
            f"GargoyleSocket_{lbl}", _w(sgn * 0.037, -0.098, 0.006), 0.022, mat_mouth,
            segs=8, rings=6, scale_vec=(1.22, 0.48, 0.62), rot_mat=rot_mat @ rot_deg(0, -sgn * 20, sgn * 14),
        ))
        objs.append(add_sphere_part(
            f"GargoyleGlowEye_{lbl}", _w(sgn * 0.037, -0.107, 0.006), 0.0108, mat_eye_glow,
            segs=10, rings=8, scale_vec=(1.42, 0.48, 0.44),
            rot_mat=rot_mat @ rot_deg(0, -sgn * 22, sgn * 14),
        ))

    # 4. Sweeping Ribbed Gothic Stone Demon Horns (with carved annular stone horn-rings!)
    bm_hr = bmesh.new()
    for sgn in (-1.0, 1.0):
        h_ctrl = [
            _w(sgn * 0.056, -0.025, 0.072),
            _w(sgn * 0.118,  0.015, 0.155),
            _w(sgn * 0.168,  0.095, 0.228),
            _w(sgn * 0.184,  0.195, 0.268),
            _w(sgn * 0.150,  0.286, 0.264),
        ]
        h_pts = _catmull_rom_chain(h_ctrl, subdivisions=4)
        h_rads = []
        for hi in range(len(h_pts)):
            u = hi / float(len(h_pts) - 1)
            base_r = 0.033 * ((1.0 - u) ** 0.85) + 0.003
            # Annular carved stone horn ridges!
            ridge = 1.0 + 0.11 * math.sin(u * math.pi * 12.0) * (1.0 - u * 0.5)
            h_rads.append(base_r * ridge)
        loft_tube(bm_hr, h_pts, h_rads, segs=9)
    objs.append(make_bmesh_obj("GargoyleHorns", bm_hr, mat_horn, smooth=True))
    return objs


def _build_gargoyle_stone_wing(side_lbl, sgn, shoulder_p, pelvis_p, mat_stone, mat_stone_d, mat_horn, mat_moss):
    """Build a dramatic, smooth-sculpted sweeping folded bat-like carved stone Gothic wing with thick
    chiseled wing-arm, clawed wing-thumb, 4 bony stone finger struts & scalloped torn stone membranes!"""
    objs = []

    p_sh = shoulder_p
    p_el = shoulder_p + Vector((sgn * 0.148,  0.135, 0.215))
    p_wr = shoulder_p + Vector((sgn * 0.258,  0.180, 0.535))  # majestic Gothic wing apex (~z = 1.72!)

    bm_arm = bmesh.new()
    arm_pts = _catmull_rom_chain([p_sh - Vector((sgn * 0.04, 0.02, 0.02)), p_sh, p_el, p_wr], subdivisions=3)
    arm_rads = _interp_list([0.056, 0.052, 0.042, 0.033], subdivisions=3)
    loft_tube(bm_arm, arm_pts, arm_rads, segs=9)
    # Clawed stone wing-thumb spur at apex
    loft_tube(bm_arm, [p_wr, p_wr + Vector((sgn * 0.038, -0.068, 0.088)), p_wr + Vector((sgn * 0.048, -0.105, 0.125))], [0.018, 0.012, 0.003], segs=6)

    # 4 Sweeping Curved Stone Wing-Finger Struts (smoothly interpolated, zero sharp shards!)
    finger_ctrl = [
        # Outer leading wing strut
        [
            p_wr,
            p_wr + Vector((sgn * 0.220,  0.072,  0.042)),
            p_wr + Vector((sgn * 0.355,  0.140, -0.128)),
            p_wr + Vector((sgn * 0.382,  0.175, -0.395)),
        ],
        # Second wing strut
        [
            p_wr,
            p_wr + Vector((sgn * 0.180,  0.132, -0.058)),
            p_wr + Vector((sgn * 0.288,  0.220, -0.268)),
            p_wr + Vector((sgn * 0.295,  0.258, -0.525)),
        ],
        # Third wing strut
        [
            p_wr,
            p_wr + Vector((sgn * 0.118,  0.172, -0.130)),
            p_wr + Vector((sgn * 0.185,  0.258, -0.350)),
            p_wr + Vector((sgn * 0.182,  0.285, -0.575)),
        ],
        # Inner trailing wing strut curving cleanly into the lower back/flank!
        [
            p_wr,
            p_el + Vector((sgn * 0.045,  0.105, -0.035)),
            p_sh + Vector((sgn * 0.065,  0.115, -0.135)),
            pelvis_p + Vector((sgn * 0.058, 0.075, 0.035)),
        ],
    ]
    finger_chains = [_catmull_rom_chain(fc, subdivisions=3) for fc in finger_ctrl]
    for fi, fpts in enumerate(finger_chains):
        r0 = 0.024 if fi == 0 else (0.018 if fi == 1 else (0.015 if fi == 2 else 0.013))
        rads_f = [r0 * (1.0 - 0.72 * (k / float(len(fpts) - 1))) for k in range(len(fpts))]
        loft_tube(bm_arm, fpts, rads_f, segs=7)
    objs.append(make_bmesh_obj(f"GargoyleWingBones_{side_lbl}", bm_arm, mat_stone_d, smooth=True))

    # Smooth Curved Carved Stone Bat-Wing Membranes spanning all 3 bays with organic scalloped & torn bottom edges!
    bm_mem = bmesh.new()
    for bi in range(len(finger_chains) - 1):
        ca = finger_chains[bi]
        cb = finger_chains[bi + 1]
        nu, nv = 7, 8
        grid = []
        for iv in range(nv + 1):
            tv = iv / float(nv)
            def _eval_c(ch, t):
                sf = t * (len(ch) - 1)
                idx = min(len(ch) - 2, int(sf))
                return ch[idx].lerp(ch[idx + 1], sf - idx)
            pa = _eval_c(ca, tv)
            pb = _eval_c(cb, tv)
            row = []
            for iu in range(nu + 1):
                tu = iu / float(nu)
                pt = pa.lerp(pb, tu)
                arch_u = math.sin(tu * math.pi)
                # Graceful deep bat-wing scallop arch + organic jagged weathered stone tears along bottom rim!
                scallop_up = (0.125 if bi < 2 else 0.095) * arch_u * (tv ** 2.0)
                tear_cut = 0.0
                if bi == 0 and tv > 0.62:
                    t_loc = (tv - 0.62) / 0.38
                    tear_cut = 0.115 * math.exp(-(((tu - 0.42) / 0.18) ** 2)) * (t_loc ** 1.4)
                elif bi == 1 and tv > 0.66:
                    t_loc = (tv - 0.66) / 0.34
                    tear_cut = 0.105 * math.exp(-(((tu - 0.60) / 0.16) ** 2)) * (t_loc ** 1.4)
                billow = Vector((sgn * 0.016, 0.042, 0.0)) * arch_u * math.sin(tv * math.pi * 0.85)
                pt = pt + Vector((0.0, 0.0, scallop_up + tear_cut)) + billow
                row.append(bm_mem.verts.new(pt))
            grid.append(row)
        for iv in range(nv):
            for iu in range(nu):
                f = (grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu])
                bm_mem.faces.new(f if sgn > 0 else tuple(reversed(f)))

    mem_obj = make_bmesh_obj(f"GargoyleWingMembrane_{side_lbl}", bm_mem, mat_stone, smooth=True)
    solidify_and_apply(mem_obj, 0.020, offset=0.0, subsurf=1, smooth=True)
    objs.append(mem_obj)

    # Organic creeping moss cluster clinging to left upper wing-ridge
    if sgn > 0:
        objs.append(_add_moss_cluster(
            "GargoyleWingMoss", p_el.lerp(p_wr, 0.42) + Vector((0.012, -0.012, 0.018)),
            Vector((0.2, -0.3, 1.0)), 0.044, 0.012, mat_moss, seed=866, n_blobs=7,
        ))
    return objs


def build_enemy_stone_gargoyle():
    clear_scene()
    base_objs, base_top_z = build_fantasy_base("StoneGargoyle", radius=0.50, height=0.090, style="cobble", seed=86)

    mat_stone     = make_pbr_mat("GargLimestone",     "#6d7174", metallic=0.02, roughness=0.84, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_stone_d   = make_pbr_mat("GargLimestoneDark", "#4b4e52", metallic=0.02, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_stone_hi  = make_pbr_mat("GargLimestoneEdge", "#868a8d", metallic=0.02, roughness=0.80, coat=0.0, specular=0.20, mobile_mat_type=0)
    mat_horn      = make_pbr_mat("GargDarkStoneHorn", "#3a3d42", metallic=0.04, roughness=0.72, coat=0.02, specular=0.22, mobile_mat_type=0)
    mat_crack_bg  = make_pbr_mat("GargCrackRecess",   "#1c1924", metallic=0.00, roughness=0.94, coat=0.0, specular=0.06, mobile_mat_type=0)
    mat_moss      = make_pbr_mat("GargAbbeyMoss",     "#344c2c", metallic=0.00, roughness=0.90, coat=0.0, specular=0.10, mobile_mat_type=0)
    mat_occult    = make_pbr_mat("GargOccultViolet",  "#c084fc", metallic=0.00, roughness=0.14, emission_hex="#c084fc", emission_strength=3.6, mobile_mat_type=3)

    # 1. Broken Mossy Gothic Stone Cornice Plinth mounted squarely onto the cobble base!
    plinth_objs, z_perch, front_lip_y = _build_gothic_cornice_plinth(base_top_z, mat_stone, mat_stone_d, mat_stone_hi, mat_moss)

    garg_objs = []

    # 2. SCULPTED PERCHED GOTHIC GARGOYLE TORSO (continuous smooth anatomical stonework!)
    pelvis_c = Vector(( 0.000,  0.075, z_perch + 0.165))
    waist_c  = Vector(( 0.000,  0.015, z_perch + 0.275))
    chest_c  = Vector(( 0.000, -0.072, z_perch + 0.415))
    neck_c   = Vector(( 0.000, -0.145, z_perch + 0.515))
    head_c   = Vector(( 0.000, -0.225, z_perch + 0.568))

    t_ctrl = [
        pelvis_c + Vector((0, 0.025, -0.055)),
        pelvis_c,
        waist_c,
        chest_c,
        neck_c,
        head_c + Vector((0, 0.045, -0.032)),
    ]
    t_pts = _catmull_rom_chain(t_ctrl, subdivisions=3)
    t_rads = _interp_list([0.098, 0.122, 0.098, 0.162, 0.092, 0.064], subdivisions=3)
    t_ax   = _interp_list([1.18,  1.22,  1.08,  1.35,  1.06,  0.94], subdivisions=3)
    t_ay   = _interp_list([0.86,  0.88,  0.82,  0.92,  0.94,  0.90], subdivisions=3)
    bm_t = bmesh.new()
    _loft_aniso_tube(bm_t, t_pts, t_rads, t_ax, t_ay, segs=16, up_hint=Vector((1, 0, 0)))
    t_obj = make_bmesh_obj("GargoyleStoneTorso", bm_t, mat_stone, smooth=True)
    solidify_and_apply(t_obj, 0.0, subsurf=1, smooth=True)
    garg_objs.append(t_obj)

    # Sculpted Broad Carved Stone Pectorals & Muscular Trapezius Shoulders (blending seamlessly!)
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        garg_objs.append(add_sphere_part(
            f"GargoylePec_{lbl}", chest_c + Vector((sgn * 0.076, -0.088, 0.025)),
            1.0, mat_stone_hi, segs=12, rings=8,
            scale_vec=(0.084, 0.056, 0.068), rot_mat=rot_deg(-18, sgn * 16, sgn * 12),
        ))
        # Sweeping deltoid shoulder cap merging smoothly from chest/neck into upper arm!
        garg_objs.append(add_sphere_part(
            f"GargoyleDeltoid_{lbl}", chest_c + Vector((sgn * 0.172, -0.022, 0.058)),
            1.0, mat_stone, segs=12, rings=8,
            scale_vec=(0.078, 0.076, 0.082), rot_mat=rot_deg(0, sgn * 22, 0),
        ))

    # Jagged Stone Dorsal Spine Plates along the hunched back!
    bm_sp = bmesh.new()
    for si in range(7):
        u = si / 6.0
        sp_p = pelvis_c.lerp(neck_c, u) + Vector((0.0, 0.105 + 0.020 * math.sin(u * math.pi), 0.048))
        loft_tube(bm_sp, [sp_p - Vector((0, 0.015, 0)), sp_p + Vector((0, 0.046, 0.036))], [0.021, 0.004], segs=5)
    garg_objs.append(make_bmesh_obj("GargoyleBackSpikes", bm_sp, mat_stone_d, smooth=False))

    # 3. REFINED RAZOR-THIN RECESSED GLOWING VIOLET OCCULT ANIMATION CHEST FISSURE (#c084fc)!
    # Dark jagged crack-bed + delicate razor-thin lightning-vein violet glow nestled inside!
    fiss_main = [
        chest_c + Vector((-0.016, -0.144,  0.082)),
        chest_c + Vector(( 0.010, -0.152,  0.042)),
        chest_c + Vector((-0.008, -0.150,  0.004)),
        chest_c + Vector(( 0.014, -0.142, -0.036)),
        chest_c + Vector((-0.004, -0.128, -0.074)),
    ]
    br_a = [fiss_main[1], chest_c + Vector((0.048, -0.144, 0.056)), chest_c + Vector((0.092, -0.126, 0.068))]
    br_b = [fiss_main[2], chest_c + Vector((-0.052, -0.142, -0.004)), chest_c + Vector((-0.094, -0.122, 0.014))]
    br_c = [fiss_main[3], chest_c + Vector((0.045, -0.134, -0.048))]

    bm_bg = bmesh.new()
    bm_gl = bmesh.new()
    for chain, r_bg, r_gl in (
        (fiss_main, [0.0056, 0.0092, 0.0088, 0.0076, 0.0040], [0.0034, 0.0062, 0.0058, 0.0048, 0.0022]),
        (br_a,      [0.0070, 0.0050, 0.0026],                 [0.0044, 0.0032, 0.0015]),
        (br_b,      [0.0066, 0.0048, 0.0026],                 [0.0042, 0.0030, 0.0015]),
        (br_c,      [0.0056, 0.0026],                         [0.0034, 0.0015]),
    ):
        loft_tube(bm_bg, chain, r_bg, segs=6)
        loft_tube(bm_gl, [p + Vector((0.0, -0.0052, 0.0)) for p in chain], r_gl, segs=6)
    garg_objs.append(make_bmesh_obj("GargoyleChestCrackDark", bm_bg, mat_crack_bg, smooth=False))
    garg_objs.append(make_bmesh_obj("GargoyleChestOccultCrack", bm_gl, mat_occult, smooth=True))

    # 4. HORNED FIERCE CHISELED STONE HEAD
    garg_objs.extend(_build_gargoyle_horned_head(
        head_c, rot_deg(-14.0, 0.0, 6.0), mat_stone, mat_stone_d, mat_horn, mat_occult,
    ))

    # 5. SMOOTH MUSCULAR STONE ARMS (NO flat shoulder caps!) & CLAWED HANDS GRIPPING THE FRONT CORNICE EDGE!
    for lbl, sgn in (("L", 1.0), ("R", -1.0)):
        arm_ctrl = [
            chest_c + Vector((sgn * 0.115, -0.015, 0.055)),          # embedded deeply inside torso!
            chest_c + Vector((sgn * 0.185, -0.025, 0.048)),          # muscular deltoid shoulder
            Vector((sgn * 0.242, -0.068, z_perch + 0.355)),          # upper bicep/tricep
            Vector((sgn * 0.258, -0.095, z_perch + 0.270)),          # bent muscular elbow
            Vector((sgn * 0.232, -0.175, z_perch + 0.155)),          # sturdy carved forearm
            Vector((sgn * 0.195, front_lip_y + 0.025, z_perch + 0.052)),  # wrist at cornice lip!
        ]
        arm_pts = _catmull_rom_chain(arm_ctrl, subdivisions=3)
        arm_rads = _interp_list([0.072, 0.070, 0.060, 0.052, 0.048, 0.036], subdivisions=3)
        bm_ar = bmesh.new()
        _loft_aniso_tube(bm_ar, arm_pts, arm_rads, [0.98] * len(arm_pts), [1.08] * len(arm_pts), segs=12, up_hint=Vector((0, 1, 0)))
        ar_o = make_bmesh_obj(f"GargoyleArm_{lbl}", bm_ar, mat_stone, smooth=True)
        solidify_and_apply(ar_o, 0.0, subsurf=1, smooth=True)
        garg_objs.append(ar_o)

        # Clawed stone palm gripping tightly over the overhanging front cornice edge!
        bm_hd = bmesh.new()
        bm_cl = bmesh.new()
        palm_f = Vector((sgn * 0.192, front_lip_y + 0.005, z_perch + 0.028))
        loft_tube(bm_hd, [arm_ctrl[-1], palm_f], [0.036, 0.042], segs=9, aspect_x=1.25, aspect_y=0.62)
        for lat in (-0.032, -0.011, 0.011, 0.032):
            f0 = palm_f + Vector((lat, -0.008, 0.002))
            f1 = Vector((palm_f.x + lat * 1.15, front_lip_y - 0.018, z_perch + 0.006))
            f2 = Vector((palm_f.x + lat * 1.18, front_lip_y - 0.024, z_perch - 0.036))
            f3 = Vector((palm_f.x + lat * 1.12, front_lip_y - 0.008, z_perch - 0.068))
            loft_tube(bm_hd, [f0, f1, f2], [0.012, 0.0105, 0.0085], segs=6)
            loft_tube(bm_cl, [f2, f3], [0.0085, 0.0022], segs=5)
        t0 = palm_f + Vector((-sgn * 0.032, 0.018, 0.002))
        t1 = t0 + Vector((-sgn * 0.038, -0.018, -0.018))
        loft_tube(bm_hd, [t0, t1], [0.013, 0.008], segs=6)
        loft_tube(bm_cl, [t1, t1 + Vector((-sgn * 0.018, -0.014, -0.008))], [0.008, 0.0022], segs=5)
        garg_objs.append(make_bmesh_obj(f"GargoyleHand_{lbl}", bm_hd, mat_stone_hi, smooth=True))
        garg_objs.append(make_bmesh_obj(f"GargoyleHandClaws_{lbl}", bm_cl, mat_horn, smooth=False))

    # 6. COILED POWERFUL SMOOTH STONE HINDLEGS & CLAWED FEET PERCHED SQUARELY ON CORNICE DECK!
    for lbl, sgn in (("L", 1.0), ("R", -1.0)):
        leg_ctrl = [
            pelvis_c + Vector((sgn * 0.072,  0.008, -0.015)),
            Vector((sgn * 0.168, -0.018, z_perch + 0.228)),
            Vector((sgn * 0.215, -0.055, z_perch + 0.238)),
            Vector((sgn * 0.195,  0.075, z_perch + 0.165)),
            Vector((sgn * 0.182,  0.135, z_perch + 0.118)),
            Vector((sgn * 0.165,  0.055, z_perch + 0.032)),
        ]
        leg_pts = _catmull_rom_chain(leg_ctrl, subdivisions=3)
        leg_rads = _interp_list([0.088, 0.082, 0.066, 0.052, 0.042, 0.034], subdivisions=3)
        bm_lg = bmesh.new()
        _loft_aniso_tube(bm_lg, leg_pts, leg_rads, [0.88] * len(leg_pts), [1.20] * len(leg_pts), segs=12, up_hint=Vector((1, 0, 0)))
        lg_o = make_bmesh_obj(f"GargoyleLeg_{lbl}", bm_lg, mat_stone, smooth=True)
        solidify_and_apply(lg_o, 0.0, subsurf=1, smooth=True)
        garg_objs.append(lg_o)

        bm_ft = bmesh.new()
        bm_fc = bmesh.new()
        ball_p = Vector((sgn * 0.168, -0.025, z_perch + 0.022))
        loft_tube(bm_ft, [leg_ctrl[-1] + Vector((0, 0.035, -0.008)), leg_ctrl[-1], ball_p], [0.028, 0.034, 0.040], segs=8, aspect_x=1.22, aspect_y=0.62)
        for lat in (-0.026, 0.0, 0.026):
            t0 = ball_p + Vector((lat, -0.012, -0.004))
            t1 = Vector((ball_p.x + lat * 1.25, ball_p.y - 0.062, z_perch + 0.012))
            t2 = Vector((ball_p.x + lat * 1.32, ball_p.y - 0.095, z_perch + 0.004))
            loft_tube(bm_ft, [t0, t1], [0.012, 0.0085], segs=6)
            loft_tube(bm_fc, [t1, t2], [0.0085, 0.0020], segs=5)
        garg_objs.append(make_bmesh_obj(f"GargoyleFoot_{lbl}", bm_ft, mat_stone_hi, smooth=True))
        garg_objs.append(make_bmesh_obj(f"GargoyleFootClaws_{lbl}", bm_fc, mat_horn, smooth=False))

    # 7. SWEEPING FOLDED BAT-LIKE CARVED STONE WINGS WITH ORGANIC TORN MEMBRANES!
    for lbl, sgn in (("L", 1.0), ("R", -1.0)):
        wing_sh = chest_c + Vector((sgn * 0.118, 0.088, 0.088))
        garg_objs.extend(_build_gargoyle_stone_wing(lbl, sgn, wing_sh, pelvis_c, mat_stone, mat_stone_d, mat_horn, mat_moss))

    # 8. COILED CARVED STONE TAIL WRAPPING GRACEFULLY AROUND THE CORNICE PLINTH!
    tail_ctrl = [
        pelvis_c + Vector(( 0.000,  0.090, -0.025)),
        Vector((-0.075,  0.225, z_perch + 0.105)),
        Vector((-0.215,  0.235, z_perch + 0.018)),
        Vector((-0.285,  0.115, z_perch - 0.095)),
        Vector((-0.275, -0.045, z_perch - 0.165)),
        Vector((-0.215, -0.155, z_perch - 0.125)),
    ]
    tail_pts = _catmull_rom_chain(tail_ctrl, subdivisions=3)
    tail_rads = _interp_list([0.046, 0.038, 0.032, 0.026, 0.020, 0.012], subdivisions=3)
    bm_tl = bmesh.new()
    loft_tube(bm_tl, tail_pts, tail_rads, segs=9)
    t_end = tail_pts[-1]
    t_dir = (tail_pts[-1] - tail_pts[-2]).normalized()
    t_up = Vector((0, 0, 1))
    t_side = t_dir.cross(t_up).normalized()
    v_b = bm_tl.verts.new(t_end - t_dir * 0.010)
    v_l = bm_tl.verts.new(t_end + t_dir * 0.018 + t_side * 0.034)
    v_r = bm_tl.verts.new(t_end + t_dir * 0.018 - t_side * 0.034)
    v_u = bm_tl.verts.new(t_end + t_dir * 0.022 + t_up * 0.014)
    v_d = bm_tl.verts.new(t_end + t_dir * 0.022 - t_up * 0.014)
    v_t = bm_tl.verts.new(t_end + t_dir * 0.088)
    for tri in (
        (v_u, v_l, v_t), (v_l, v_d, v_t), (v_d, v_r, v_t), (v_r, v_u, v_t),
        (v_l, v_u, v_b), (v_d, v_l, v_b), (v_r, v_d, v_b), (v_u, v_r, v_b),
    ):
        bm_tl.faces.new(tri)
    garg_objs.append(_finish_solid("GargoyleStoneTail", bm_tl, mat_stone_d, smooth=True))

    # Organic Creeping Moss Clusters clinging to left shoulder & right knee!
    garg_objs.append(_add_moss_cluster(
        "GargoyleShoulderMoss", chest_c + Vector((0.165, 0.005, 0.125)),
        Vector((0.25, -0.1, 1.0)), 0.056, 0.014, mat_moss, seed=867, n_blobs=8,
    ))
    garg_objs.append(_add_moss_cluster(
        "GargoyleKneeMoss", Vector((-0.210, -0.048, z_perch + 0.275)),
        Vector((-0.3, -0.2, 1.0)), 0.040, 0.011, mat_moss, seed=868, n_blobs=7,
    ))

    all_objs = garg_objs + plinth_objs + base_objs

    export_and_verify_mini(
        "enemy_stone_gargoyle",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=9600,
    )


# ---------------------------------------------------------------------------
# Entry Point (supports CLI filtering via `-- <mini_id>`)
# ---------------------------------------------------------------------------

BUILDERS = {
    "enemy_brigand_archer": build_enemy_brigand_archer,
    "enemy_crypt_ghoul":    build_enemy_crypt_ghoul,
    "enemy_stone_gargoyle": build_enemy_stone_gargoyle,
}


def main():
    only = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if extra:
            only = set(extra)
    for mid, fn in BUILDERS.items():
        if only and mid not in only:
            continue
        print(f"\n========== BUILDING {mid} ==========")
        fn()


if __name__ == "__main__":
    main()
