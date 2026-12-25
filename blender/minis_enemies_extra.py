"""
MONTAILLOU TABLETOP RPG — Extra Dark-Fantasy Enemies Batch (Blender 5.2.1):
  1. enemy_brigand        (Forest Brigand / Highwayman — scarred scowling face + stubble under weathered
                           olive-brown hooded cloak & ragged shoulder mantle, studded dark brown leather
                           brigandine vest with iron studs & cross-belt, battered cuffed boots, belt pouches,
                           notched bearded hand-axe raised in hand.R, battered iron-rimmed wooden buckler in hand.L)
  2. enemy_dire_wolf      (Pyrenean Dire Wolf — pure sculpted anatomical quadruped predator in lunging snarling
                           crouch, bared ivory fangs & open jaw, glowing pale-amber eyes, charcoal-grey coat with
                           silver-grey belly/muzzle, layered shaggy sculpted shoulder mane & neck ruff, 4 jointed
                           digitigrade legs with clawed paws planted firmly, thick curved bushy tail)
  3. enemy_skeletal_miner (Skeletal Miner / Risen Penitent — Diablo 1/2 bleached-bone undead sculpted from scratch:
                           grinning anatomical skull w/ cheekbones, hollow dark eye sockets & glowing violet-amber
                           pinpoints, hinged toothed jaw, segmented spine, 6-pair ribcage & sternum, pelvis,
                           clavicles, scapulae, paired humerus/radius/ulna & femur/tibia/fibula, tattered leather
                           miner's vest/apron w/ iron buckle, belt w/ coiled rope & pouch, rusted Roman mining
                           pickaxe gripped across both bony hands)
  4. enemy_coven_acolyte  (Black Hearth Cultist / Acolyte — dark charcoal-and-crimson layered ritual robes,
                           pointed hood casting deep shadow over pale shadowed face & riveted dark-iron occult
                           half-mask, bronze occult sigil amulet, knotted dark rope belt, full pleated ragged
                           robe skirt, curved sacrificial athame/sickle in hand.R, hanging dark-iron ritual
                           censer/lantern glowing with eerie violet-ember light in hand.L)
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
    build_medieval_hood,
    build_medieval_robe_skirt,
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
# Shared Helpers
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


def _add_fur_lock(bm, root_pt, dir_vec, out_n, length, width, thick, curl=0.16, segs=6):
    """Sculpt a tapered organic fur lock / mane clump."""
    d = dir_vec.normalized()
    n = out_n - d * out_n.dot(d)
    if n.length < 1e-5:
        n = Vector((0.0, 0.0, 1.0)).cross(d)
        if n.length < 1e-5:
            n = Vector((1.0, 0.0, 0.0))
    n.normalize()
    p0 = root_pt
    p1 = root_pt + d * (length * 0.34) + n * (thick * 0.50)
    p2 = root_pt + d * (length * 0.70) + n * (thick * (0.36 - curl * 0.42))
    p3 = root_pt + d * length - n * (thick * (0.08 + curl * 0.48))
    rads = [width * 0.54, width * 0.46, width * 0.26, width * 0.06]
    loft_tube(bm, [p0, p1, p2, p3], rads, segs=segs, aspect_x=1.22, aspect_y=0.58, up_hint=n)


def _add_chain_link(bm, center, axis_d, normal_d, length=0.022, width=0.012, wire_r=0.0024):
    """Add a crisp stadium-oval chain link to an existing bmesh."""
    ax = axis_d.normalized()
    nr = (normal_d - ax * normal_d.dot(ax))
    if nr.length < 1e-5:
        nr = Vector((1, 0, 0)).cross(ax)
    nr.normalize()
    half_l = max(0.001, (length - width) * 0.5)
    rad = width * 0.5
    pts = []
    n_arc = 6
    for i in range(n_arc + 1):
        a = -math.pi * 0.5 + math.pi * (i / float(n_arc))
        pts.append(center + ax * (half_l + math.cos(a) * rad) + nr * (math.sin(a) * rad))
    for i in range(n_arc + 1):
        a = math.pi * 0.5 + math.pi * (i / float(n_arc))
        pts.append(center + ax * (-half_l + math.cos(a) * rad) + nr * (math.sin(a) * rad))
    pts.append(pts[0].copy())
    loft_tube(bm, pts, [wire_r] * len(pts), segs=6, cap_start=False, cap_end=False)


def _build_chain_along_pts(name, pts, mat, link_len=0.020, link_w=0.011, wire_r=0.0023, step_frac=0.60):
    """Build interlocking metallic chain links along a 3D polyline."""
    if len(pts) < 2:
        return None
    dense = []
    for i in range(len(pts) - 1):
        seg = pts[i + 1] - pts[i]
        steps = max(2, int(math.ceil(seg.length / (link_len * 0.35))))
        for s in range(steps):
            dense.append(pts[i].lerp(pts[i + 1], s / float(steps)))
    dense.append(pts[-1].copy())

    bm = bmesh.new()
    step_d = link_len * step_frac
    accum = 0.0
    idx = 0
    for i in range(len(dense) - 1):
        a, b = dense[i], dense[i + 1]
        seg = b - a
        sl = seg.length
        if sl < 1e-6:
            continue
        td = seg / sl
        while accum <= sl:
            c = a + td * accum
            ref = Vector((1, 0, 0)) if abs(td.x) < 0.8 else Vector((0, 1, 0))
            n1 = (ref - td * ref.dot(td)).normalized()
            n2 = td.cross(n1).normalized()
            nr = n1 if (idx % 2 == 0) else n2
            _add_chain_link(bm, c, td, nr, length=link_len, width=link_w, wire_r=wire_r)
            idx += 1
            accum += step_d
        accum -= sl
    if len(bm.verts) == 0:
        bm.free()
        return None
    return make_bmesh_obj(name, bm, mat, smooth=True)


def _build_fitted_medieval_hood(name, hb, hs, mat, pointed=False, depth_fwd=0.036, peak_back=0.075):
    """Sculpt a sleek, close-fitting medieval cloth hood hugging the head & temples cleanly with organic folds."""
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hh = hb["height"]

    bm = bmesh.new()
    u_segs = 24
    v_segs = 13
    grid = []

    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        row = []
        taper_x = 1.0 - (max(0.0, (tv - 0.18) / 0.82) ** 1.65) * (0.80 if pointed else 0.66)
        taper_z = 1.0 - (max(0.0, (tv - 0.30) / 0.70) ** 1.75) * (0.76 if pointed else 0.62)
        for iu in range(u_segs + 1):
            tu = (iu / float(u_segs)) * 2.0 - 1.0
            ang = tu * math.radians(148.0)
            ca, sa = math.cos(ang), math.sin(ang)

            rx = hw * (1.16 if pointed else 1.14) * taper_x
            rz = (hh * 0.505) * taper_z

            peak_w = max(0.0, ca) ** 3.0
            crown_peak = (0.024 if pointed else 0.011) * hs * peak_w * (1.0 - 0.25 * tv)
            side_fold = 0.0055 * hs * math.sin(tu * math.pi * 4.0 + tv * 2.2) * (1.0 - 0.5 * tv)

            y_front = hb["min_y"] - (depth_fwd * max(0.0, ca) ** 1.25 - 0.014 * max(0.0, -ca)) * hs
            y_back = hb["max_y"] + peak_back * hs
            sy = y_front + (y_back - y_front) * (tv ** 0.92)

            droop_tail = -(0.046 if pointed else 0.034) * hs * (tv ** 2.2)
            collar_drop = -0.044 * hs * (max(0.0, -ca) ** 1.55) * (1.0 - 0.50 * tv)
            throat_out = 0.018 * hs * (max(0.0, -ca) ** 1.8) * (1.0 - 0.65 * tv)

            px = hc.x + sa * (rx + throat_out + side_fold)
            pz = (hc.z + 0.006 * hs) + ca * rz + crown_peak + droop_tail + collar_drop
            row.append(bm.verts.new(Vector((px, sy, pz))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    back_row = grid[-1]
    bc = sum((v.co for v in back_row), Vector()) / len(back_row)
    tip_v = bm.verts.new(bc + Vector((0.0, (0.032 if pointed else 0.014) * hs, -(0.022 if pointed else 0.012) * hs)))
    for iu in range(u_segs):
        bm.faces.new((back_row[iu], back_row[iu + 1], tip_v))

    hood = make_bmesh_obj(name, bm, mat, smooth=True)
    solidify_and_apply(hood, 0.010 * hs, offset=1.0, subsurf=1, smooth=True)
    return hood


# ===========================================================================
# 1. FOREST BRIGAND / HIGHWAYMAN (`enemy_brigand`)
# ===========================================================================

def _build_brigand_hand_axe_posed(hf, hs, mat_steel, mat_edge, mat_wood, mat_leather, mat_iron):
    """Sculpt a rugged notched medieval bearded hand-axe locked cleanly inside posed hand.R,
    angled UPWARD and OUTWARD-FORWARD for an iconic aggressive tabletop silhouette!"""
    g_center = hf["grip_center"]
    # Aim haft decisively UPWARD (+Z), slightly OUTWARD (-X), and slightly FORWARD (-Y) so axehead clears hood completely!
    z_ax = Vector((-0.34, -0.26, 0.90)).normalized()
    # Cutting edge faces boldly forward-left (-Y, slightly +X) toward the enemy!
    edge_hint = Vector((0.25, -0.96, 0.08)).normalized()
    x_ax = (edge_hint - z_ax * edge_hint.dot(z_ax)).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    s_rot = Matrix((x_ax, y_ax, z_ax)).transposed()

    def _w(lx, ly, lz):
        return g_center + s_rot @ Vector((lx, ly, lz))

    objs = []

    # 1. Slightly curved ashwood axe haft passing cleanly through the curled posed hand
    haft_stations = [
        (-0.165 * hs,  0.004 * hs, 0.0150 * hs),
        (-0.100 * hs,  0.002 * hs, 0.0142 * hs),
        (-0.035 * hs,  0.000 * hs, 0.0145 * hs),
        ( 0.035 * hs,  0.000 * hs, 0.0148 * hs),
        ( 0.135 * hs, -0.006 * hs, 0.0155 * hs),
        ( 0.245 * hs, -0.010 * hs, 0.0168 * hs),
        ( 0.335 * hs, -0.004 * hs, 0.0182 * hs),
        ( 0.405 * hs,  0.004 * hs, 0.0172 * hs),
    ]
    pts_h = [_w(cx, 0.0, cz) for cz, cx, _ in haft_stations]
    rads_h = [r for _, _, r in haft_stations]
    bm_h = bmesh.new()
    loft_tube(bm_h, pts_h, rads_h, segs=10, aspect_x=1.22, aspect_y=0.84, up_hint=x_ax)
    objs.append(make_bmesh_obj("BrigandAxeHaft", bm_h, mat_wood, smooth=True))

    # Leather grip wrap bands around grip zone & iron pommel butt-cap
    bm_wr = bmesh.new()
    for wi in range(5):
        wz = (-0.082 + wi * 0.040) * hs
        loft_tube(
            bm_wr,
            [_w(0.0, 0.0, wz - 0.011 * hs), _w(0.0, 0.0, wz + 0.011 * hs)],
            [0.0168 * hs, 0.0168 * hs],
            segs=10, aspect_x=1.22, aspect_y=0.86, up_hint=x_ax,
        )
    objs.append(make_bmesh_obj("BrigandAxeGripWrap", bm_wr, mat_leather, smooth=True))
    objs.append(add_faceted_cylinder(
        "BrigandAxePommel", _w(0.005 * hs, 0.0, -0.174 * hs),
        0.020 * hs, 0.017 * hs, 0.022 * hs, s_rot, mat_iron, segs=10, bevel=0.003, smooth=True,
    ))

    # 2. Forged Iron Eye Socket Collar + Rear Hammer Poll
    head_z = 0.345 * hs
    objs.append(add_faceted_box(
        "BrigandAxeSocket", _w(0.004 * hs, 0.0, head_z),
        (0.056 * hs, 0.046 * hs, 0.072 * hs), s_rot, mat_iron, bevel=0.005,
    ))
    objs.append(add_faceted_box(
        "BrigandAxePoll", _w(-0.040 * hs, 0.0, head_z + 0.004 * hs),
        (0.038 * hs, 0.032 * hs, 0.044 * hs), s_rot, mat_iron, bevel=0.004,
    ))

    # 3. Bearded Forged Steel Axehead with Crisp Bevels & 2 Battle Notches!
    bm_b = bmesh.new()
    blade_cols = [
        (0.022 * hs, head_z + 0.034 * hs, head_z - 0.034 * hs, 0.018 * hs),
        (0.068 * hs, head_z + 0.048 * hs, head_z - 0.056 * hs, 0.013 * hs),
        (0.118 * hs, head_z + 0.070 * hs, head_z - 0.102 * hs, 0.009 * hs),
        (0.160 * hs, head_z + 0.092 * hs, head_z - 0.140 * hs, 0.0055 * hs),
        (0.190 * hs, head_z + 0.100 * hs, head_z - 0.154 * hs, 0.0014 * hs),
    ]
    n_v = 10
    grid_pos = []
    grid_neg = []
    for ci, (bx, zt, zb, ht) in enumerate(blade_cols):
        row_p, row_n = [], []
        for vi in range(n_v + 1):
            tv = vi / float(n_v)
            zc = zt + (zb - zt) * tv
            arc_x = math.sin(tv * math.pi) * (0.022 * hs if ci >= 3 else 0.008 * hs)
            notch = 0.0
            if ci == 4:
                if abs(tv - 0.30) < 0.065:
                    notch = -0.018 * hs
                elif abs(tv - 0.68) < 0.065:
                    notch = -0.015 * hs
            elif ci == 3:
                if abs(tv - 0.30) < 0.065 or abs(tv - 0.68) < 0.065:
                    notch = -0.006 * hs
            if ci in (1, 2) and tv > 0.78:
                zc += 0.010 * hs * ((tv - 0.78) / 0.22)
            row_p.append(bm_b.verts.new(_w(bx + arc_x + notch,  ht, zc)))
            row_n.append(bm_b.verts.new(_w(bx + arc_x + notch, -ht, zc)))
        grid_pos.append(row_p)
        grid_neg.append(row_n)

    n_c = len(blade_cols)
    for ci in range(n_c - 1):
        for vi in range(n_v):
            bm_b.faces.new((grid_pos[ci][vi], grid_pos[ci + 1][vi], grid_pos[ci + 1][vi + 1], grid_pos[ci][vi + 1]))
            bm_b.faces.new((grid_neg[ci][vi], grid_neg[ci][vi + 1], grid_neg[ci + 1][vi + 1], grid_neg[ci + 1][vi]))
    for ci in range(n_c - 1):
        bm_b.faces.new((grid_pos[ci][0], grid_neg[ci][0], grid_neg[ci + 1][0], grid_pos[ci + 1][0]))
        bm_b.faces.new((grid_pos[ci][-1], grid_pos[ci + 1][-1], grid_neg[ci + 1][-1], grid_neg[ci][-1]))
    for vi in range(n_v):
        bm_b.faces.new((grid_pos[-1][vi], grid_neg[-1][vi], grid_neg[-1][vi + 1], grid_pos[-1][vi + 1]))
        bm_b.faces.new((grid_pos[0][vi], grid_pos[0][vi + 1], grid_neg[0][vi + 1], grid_neg[0][vi]))
    objs.append(_finish_solid("BrigandAxeBlade", bm_b, mat_steel, smooth=False))

    # Bright sharpened steel bevel accent strip along the outer cutting edge
    bm_e = bmesh.new()
    for vi in range(n_v):
        tv0, tv1 = vi / float(n_v), (vi + 1) / float(n_v)
        if abs(0.5 * (tv0 + tv1) - 0.30) < 0.055 or abs(0.5 * (tv0 + tv1) - 0.68) < 0.055:
            continue
        p0 = _w(0.178 * hs + math.sin(tv0 * math.pi) * 0.022 * hs, 0.0, (head_z + 0.096 * hs) + (-0.248 * hs) * tv0)
        p1 = _w(0.178 * hs + math.sin(tv1 * math.pi) * 0.022 * hs, 0.0, (head_z + 0.096 * hs) + (-0.248 * hs) * tv1)
        loft_tube(bm_e, [p0, p1], [0.0042 * hs, 0.0042 * hs], segs=5)
    objs.append(make_bmesh_obj("BrigandAxeEdgeGleam", bm_e, mat_edge, smooth=False))
    return objs


def _build_brigand_buckler(hero, hf_l, hs, mat_wood, mat_wood_d, mat_iron, mat_steel, mat_leather):
    """
    Build a classic 14th-century battered iron-rimmed wooden buckler gripped cleanly by hand.L!
    Uses actual hand vertex bounds along the outward shield normal so ZERO fingers ever poke through!
    """
    g_center = hf_l["grip_center"]
    handle_ax = hf_l["grip_axis"].normalized()
    # Outward shield normal points away from inner palm through curled knuckles
    out_raw = (hf_l["finger_dir"] * 0.72 + hf_l["palm_normal"] * 0.28)
    out_n = (out_raw - handle_ax * out_raw.dot(handle_ax)).normalized()
    # Ensure out_n points away from the body centerline (+X / -Y)
    if out_n.dot(Vector((0.65, -0.75, 0.0))) < 0.0:
        out_n = -out_n
    side_ax = out_n.cross(handle_ax).normalized()
    sh_rot = Matrix((side_ax, handle_ax, out_n)).transposed()

    # Measure farthest hand.L vertex along out_n so inner shield face clears ALL knuckles!
    hand_pts = [
        v.co for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & FS_HAND_L_ALL)
    ]
    max_hand_proj = max(((p - g_center).dot(out_n) for p in hand_pts), default=0.042 * hs)
    face_off = max(0.056 * hs, max_hand_proj + 0.014 * hs)
    sh_c = g_center + out_n * face_off

    rad = 0.215 * hs
    thick = 0.017 * hs
    objs = []

    # 1. Central Wooden Buckler Disk (slightly domed outward for crisp tabletop silhouette)
    bm_d = bmesh.new()
    segs = 24
    rings_f, rings_b = [], []
    for ri, (rf, dome_z) in enumerate(((0.34, 0.022 * hs), (0.70, 0.013 * hs), (1.00, 0.0))):
        r_cur = rad * rf
        rf_ring, rb_ring = [], []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            # Subtle battle-scarred edge dent on upper-left rim
            dent = -0.010 * hs if (ri == 2 and k in (4, 5)) else 0.0
            base_p = sh_c + side_ax * (ca * (r_cur + dent)) + handle_ax * (sa * (r_cur + dent))
            rf_ring.append(bm_d.verts.new(base_p + out_n * (thick + dome_z)))
            rb_ring.append(bm_d.verts.new(base_p + out_n * (dome_z * 0.55)))
        rings_f.append(rf_ring)
        rings_b.append(rb_ring)
    cf = bm_d.verts.new(sh_c + out_n * (thick + 0.028 * hs))
    cb = bm_d.verts.new(sh_c + out_n * (0.016 * hs))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_d.faces.new((cf, rings_f[0][k], rings_f[0][nk]))
        bm_d.faces.new((cb, rings_b[0][nk], rings_b[0][k]))
        for ri in range(2):
            bm_d.faces.new((rings_f[ri][k], rings_f[ri + 1][k], rings_f[ri + 1][nk], rings_f[ri][nk]))
            bm_d.faces.new((rings_b[ri][nk], rings_b[ri + 1][nk], rings_b[ri + 1][k], rings_b[ri][k]))
        bm_d.faces.new((rings_f[-1][k], rings_b[-1][k], rings_b[-1][nk], rings_f[-1][nk]))
    objs.append(_finish_solid("BrigandBucklerWood", bm_d, mat_wood, smooth=True))

    # Plank seam relief strips across face
    for pi, p_off in enumerate((-0.075 * hs, 0.075 * hs)):
        pl_len = 2.0 * math.sqrt(max(0.001, (rad * 0.92) ** 2 - p_off ** 2))
        objs.append(add_faceted_box(
            f"BrigandBucklerSeam_{pi}",
            sh_c + side_ax * p_off + out_n * (thick + 0.012 * hs),
            (0.007 * hs, pl_len * 0.92, 0.005 * hs),
            sh_rot, mat_wood_d, bevel=0.001,
        ))

    # 2. Riveted Iron Outer Rim Band
    bm_rim = bmesh.new()
    rim_pts = []
    for k in range(segs + 1):
        a = 2.0 * math.pi * (k % segs) / segs
        dent = -0.010 * hs if ((k % segs) in (4, 5)) else 0.0
        rim_pts.append(sh_c + side_ax * (math.cos(a) * (rad + dent)) + handle_ax * (math.sin(a) * (rad + dent)) + out_n * (thick * 0.55))
    loft_tube(bm_rim, rim_pts, [0.016 * hs] * len(rim_pts), segs=8, aspect_x=0.85, aspect_y=1.18, cap_start=False, cap_end=False, up_hint=out_n)
    objs.append(make_bmesh_obj("BrigandBucklerIronRim", bm_rim, mat_iron, smooth=True))

    # 8 Iron Rim Rivets + 4 Radial Iron Straps
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0 + 0.2
        rp = sh_c + side_ax * (math.cos(a) * (rad * 0.87)) + handle_ax * (math.sin(a) * (rad * 0.87)) + out_n * (thick + 0.010 * hs)
        objs.append(add_sphere_part(f"BrigandBucklerRivet_{k}", rp, 0.0095 * hs, mat_steel, segs=8, rings=6))

    # 3. Hemispherical Forged Iron Central Boss + Flange Ring
    boss_c = sh_c + out_n * (thick + 0.025 * hs)
    objs.append(add_sphere_part(
        "BrigandBucklerBoss", boss_c, 0.068 * hs, mat_steel,
        segs=14, rings=10, scale_vec=(1.0, 1.0, 0.72), rot_mat=sh_rot,
    ))
    objs.append(add_faceted_cylinder(
        "BrigandBucklerBossFlange", boss_c - out_n * (0.006 * hs),
        0.084 * hs, 0.080 * hs, 0.010 * hs, sh_rot, mat_iron, segs=16, bevel=0.002, smooth=True,
    ))

    # 4. Rear Forged Iron & Leather Center Grip Bar seated RIGHT INSIDE hand.L!
    bm_gr = bmesh.new()
    bar_pts = [
        sh_c - handle_ax * (0.115 * hs) + out_n * (0.004 * hs),
        g_center - handle_ax * (0.072 * hs),
        g_center,
        g_center + handle_ax * (0.072 * hs),
        sh_c + handle_ax * (0.115 * hs) + out_n * (0.004 * hs),
    ]
    loft_tube(bm_gr, bar_pts, [0.010 * hs, 0.013 * hs, 0.0145 * hs, 0.013 * hs, 0.010 * hs], segs=8, up_hint=out_n)
    objs.append(make_bmesh_obj("BrigandBucklerHandle", bm_gr, mat_leather, smooth=True))
    return objs


def build_enemy_brigand():
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.00,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.75},
    )
    hs = hero.total_scale
    hb = hero.get_head_bounds()

    # 1. Weathered Medieval Highwayman UV Paint (scarred scowling face, dark stubble, coarse grey-olive tunic sleeves)
    c_vest    = hex_rgb01("#4c3828")
    c_sleeve  = hex_rgb01("#55594c")
    c_sleeve_d = hex_rgb01("#3b3f35")
    c_trouser = hex_rgb01("#312f2b")
    c_trouser_d = hex_rgb01("#22201d")
    c_glove   = hex_rgb01("#35261c")
    c_skin    = hex_rgb01("#cca080")
    c_skin_s  = hex_rgb01("#8e6246")
    c_scar    = hex_rgb01("#9a5248")
    c_lip     = hex_rgb01("#8a5448")
    c_stubble = hex_rgb01("#2b231c")

    def paint_brigand(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_vest
        ax = np.abs(X)

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [20, 21, 11, 12])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands)

        weave = 0.5 + 0.5 * np.sin(X * 210.0 + Z * 110.0) * np.cos(Z * 200.0)
        # Coarse grey-olive wool tunic sleeves
        rgb[is_arms] = c_sleeve * (0.88 + 0.16 * weave[is_arms, None])
        elbow_d = is_arms & (Z > 1.05) & (Z < 1.15)
        rgb[elbow_d] = rgb[elbow_d] * 0.72 + c_sleeve_d * 0.28

        # Dark trousers
        legs_m = is_torso & (Z < 0.92)
        rgb[legs_m] = c_trouser * (0.88 + 0.14 * weave[legs_m, None])
        knee_m = legs_m & (Z > 0.39) & (Z < 0.54)
        rgb[knee_m] = rgb[knee_m] * 0.72 + c_trouser_d * 0.28

        # Leather fingerless/wrapped highwayman gloves on palms & lower hands
        rgb[is_hands] = c_glove * 0.65 + c_skin * 0.35
        finger_tips = set(sum([FINGER_SETS[s][k][1:] for s in ("L", "R") for k in ("index", "middle", "ring", "pinky")], []))
        rgb[np.isin(FS, list(finger_tips))] = c_skin * 0.85 + c_skin_s * 0.15

        # Scarred scowling face + dark stubble
        neck_m = (Z > 1.37) & (Z < 1.465) & (ax < 0.080)
        rgb[neck_m] = c_skin * 0.78 + c_skin_s * 0.22
        rgb[is_head] = np.where((NY[is_head] > 0.10)[..., None], c_skin * 0.80 + c_skin_s * 0.20, c_skin)

        front_f = is_head & (Y < -0.032)
        # Deep shadowed sockets & scowling brow creases
        eye_sh = front_f & (Z > 1.545) & (Z < 1.588) & (ax > 0.010) & (ax < 0.056)
        rgb[eye_sh] = rgb[eye_sh] * 0.68 + c_skin_s * 0.32
        # Heavy angled scowling brows
        brow_z = 1.582 + 0.010 * np.clip((ax - 0.012) / 0.038, 0.0, 1.0)
        brows = front_f & (np.abs(Z - brow_z) < 0.0052) & (ax > 0.008) & (ax < 0.054)
        rgb[brows] = c_stubble
        # Jagged diagonal highwayman blade scar across left cheek/eye (+X side)
        scar_d = np.abs((Z - 1.552) + (X - 0.030) * 1.35)
        scar_m = front_f & (X > 0.014) & (X < 0.056) & (Z > 1.515) & (Z < 1.592) & (scar_d < 0.0038)
        rgb[scar_m] = rgb[scar_m] * 0.32 + c_scar * 0.68
        # Coarse dark stubble across jaw, chin & upper lip with natural soft gradient fade!
        jaw_line = 1.522 - 0.14 * ax
        stub_jaw = np.clip((jaw_line - Z) / 0.024, 0.0, 1.0) * np.clip((Z - 1.422) / 0.018, 0.0, 1.0) * np.clip((0.072 - ax) / 0.016, 0.0, 1.0)
        stub_stache = np.clip(1.0 - np.abs(Z - 1.516) / 0.014, 0.0, 1.0) * np.clip((0.034 - ax) / 0.012, 0.0, 1.0)
        stub_w = np.where(front_f, np.maximum(stub_jaw, stub_stache) * 0.56, 0.0)
        rgb = rgb * (1.0 - stub_w[..., None]) + c_stubble * stub_w[..., None]
        # Dark scalp & slight rugged brow hair under hood
        scalp = is_head & ((Z > 1.608) | (Y > -0.020))
        rgb[scalp] = c_stubble
        lips = (FS == 8) & (Y < -0.095)
        rgb[lips] = c_skin * 0.35 + c_lip * 0.65
        return rgb

    hero.paint_body_uv_texture(
        "enemy_brigand", paint_brigand, res=1024,
        roughness=0.84, metallic=0.0, coat=0.0, mobile_mat_type=0,
    )
    hero.paint_eyeballs(sclera_hex="#e6dfd2", iris_hex="#5c4228", pupil_hex="#120e0b")

    # 2. Muted Weathered Medieval PBR Materials
    mat_cloak      = make_pbr_mat("BrigandCloak",      "#4c4936", metallic=0.00, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_cloak_d    = make_pbr_mat("BrigandCloakD",     "#393728", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_brigandine = make_pbr_mat("BrigandLeather",    "#4c3828", metallic=0.02, roughness=0.78, coat=0.0, specular=0.20, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("BrigandLeatherD",   "#312319", metallic=0.02, roughness=0.80, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_boot       = make_pbr_mat("BrigandBoot",       "#3c2b1e", metallic=0.02, roughness=0.80, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("BrigandSole",       "#1e1712", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_iron       = make_pbr_mat("BrigandIron",       "#5c6066", metallic=0.84, roughness=0.42, coat=0.04, mobile_mat_type=1)
    mat_steel      = make_pbr_mat("BrigandSteel",      "#767c84", metallic=0.86, roughness=0.36, coat=0.05, mobile_mat_type=1)
    mat_edge       = make_pbr_mat("BrigandSteelEdge",  "#a3aab2", metallic=0.88, roughness=0.28, coat=0.06, mobile_mat_type=1)
    mat_wood       = make_pbr_mat("BrigandWood",       "#62462c", metallic=0.00, roughness=0.76, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_wood_d     = make_pbr_mat("BrigandWoodD",      "#432f1e", metallic=0.00, roughness=0.82, coat=0.0, specular=0.14, mobile_mat_type=0)

    # 3. Battered Cuffed Leather Boots + Shin Straps
    hero.build_fitted_boots(
        "BrigandBoots", mat_boot, top_z=0.39, cuff_flare=0.022,
        sole_mat=mat_sole, trim_mat=mat_leather_d, trim_band=0.048,
    )
    for bz, lbl in ((0.18, "Low"), (0.28, "Hi")):
        hero.extract_shell(
            f"BrigandBootStrap_{lbl}",
            lambda rx, ry, rz, fs, bz=bz: (bz <= rz <= bz + 0.026) and (fs in (14, 15, 22, 23)),
            mat_leather_d, offset=0.009, thickness=0.007, smooth_iters=1,
        )

    # 4. Studded Dark Brown Leather Brigandine Vest + Leather Forearm Bracers
    hero.extract_shell(
        "BrigandVest",
        lambda rx, ry, rz, fs: (0.945 <= rz <= 1.375) and (fs in (1, 18, 19)) and (abs(rx) < 0.156),
        mat_brigandine, offset=0.008, thickness=0.012, smooth_iters=5,
    )
    # Short split leather brigandine tasset skirts over upper thighs
    hero.extract_shell(
        "BrigandVestTails",
        lambda rx, ry, rz, fs: (0.815 <= rz <= 0.960) and (fs in (18, 19, 23, 24)) and (abs(rx) > 0.022 or ry > 0.02),
        mat_brigandine, offset=0.012, thickness=0.010, smooth_iters=2,
    )
    hero.extract_shell(
        "BrigandBracers",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.895 <= rz <= 1.055),
        mat_leather_d, offset=0.006, thickness=0.009, cuff_z_band=(1.015, 1.055), cuff_flare=0.006, smooth_iters=2,
    )

    # Iron Dome Studs across front & back of brigandine vest (sampled directly on torso surface!)
    torso_vs = [v.co for vi, v in enumerate(hero.body.data.vertices) if (hero.vert_fs[vi] & {1, 18, 19})]
    for side_y, s_lbl in ((-1.0, "F"), (1.0, "B")):
        for rz_f in (1.03, 1.11, 1.19, 1.27):
            for rx_f in (-0.105, -0.052, 0.0, 0.052, 0.105):
                cands = [
                    p for p in torso_vs
                    if abs(p.x - rx_f * hs) < 0.024 * hs
                    and abs(p.z - rz_f * hs) < 0.024 * hs
                    and (p.y * side_y > 0.02 * hs)
                ]
                if not cands:
                    continue
                best = max(cands, key=lambda p: p.y * side_y)
                sp = best + Vector((0.0, side_y * 0.021 * hs, 0.0))
                stud = add_sphere_part(
                    f"BrigandStud_{s_lbl}_{int(rz_f*100)}_{int((rx_f+0.2)*100)}",
                    sp, 0.0085 * hs, mat_iron, segs=7, rings=5,
                )
                hero.attach_rigid_to_bone(stud, "chest" if rz_f > 1.12 else "spine")

    # Diagonal Leather Cross-Belt + Forged Iron Buckle over brigandine
    hero.extract_shell(
        "BrigandCrossBelt",
        lambda rx, ry, rz, fs: (fs in (1, 18, 19)) and (0.97 <= rz <= 1.40) and (abs((rz - 1.19) - (-rx * 1.15)) < 0.044),
        mat_leather_d, offset=0.023, thickness=0.009, smooth_iters=2,
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "BrigandCrossBeltBuckle",
            Vector((-0.036 * hs, -0.150 * hs, 1.235 * hs)),
            (0.038 * hs, 0.018 * hs, 0.034 * hs),
            rot_deg(6, -42, 0), mat_iron, bevel=0.003,
        ),
        "chest",
    )

    # Waist Belt + Iron Buckle + 2 Leather Belt Pouches + Tucked Belt Dagger
    hero.extract_shell(
        "BrigandWaistBelt",
        lambda rx, ry, rz, fs: (0.930 <= rz <= 0.992) and (abs(rx) < 0.195),
        mat_leather_d, offset=0.019, thickness=0.012, smooth_iters=2,
    )
    ph, pt, _ = hero.get_bone_rest_info("pelvis")
    belt_z = ph.z + (pt.z - ph.z) * 0.90
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "BrigandBeltBuckle",
            Vector((0.0, -0.148 * hs, belt_z)),
            (0.054 * hs, 0.022 * hs, 0.050 * hs),
            None, mat_iron, bevel=0.004,
        ),
        "pelvis",
    )
    for pi, (px, py, yaw, sz) in enumerate((
        ( 0.155 * hs, -0.022 * hs, -78, (0.048 * hs, 0.036 * hs, 0.068 * hs)),
        (-0.152 * hs,  0.028 * hs,  74, (0.046 * hs, 0.034 * hs, 0.064 * hs)),
    )):
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"BrigandPouch_{pi}",
                Vector((px, py, belt_z - 0.032 * hs)),
                sz, rot_deg(0, 0, yaw), mat_brigandine, bevel=0.006,
            ),
            "pelvis",
        )
        hero.attach_rigid_to_bone(
            add_sphere_part(
                f"BrigandPouchClasp_{pi}",
                Vector((px * 1.12, py, belt_z - 0.026 * hs)),
                0.0075 * hs, mat_iron, segs=7, rings=5,
            ),
            "pelvis",
        )

    # 5. Fitted Weathered Olive-Brown Medieval Hood + Scruffy Dark Forehead Hair Locks
    hood = _build_fitted_medieval_hood("BrigandHood", hb, hs, mat_cloak, pointed=False, depth_fwd=0.036, peak_back=0.072)
    hero.attach_rigid_to_bone(hood, "head")

    # Scruffy dark hair locks peeking naturally under the front brow of the hood
    mat_hair = make_pbr_mat("BrigandHair", "#2b2119", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    hc_b = hb["center"]
    bm_bh = bmesh.new()
    for ux, drop in ((-0.52, 0.042), (-0.26, 0.050), (0.04, 0.046), (0.32, 0.052), (0.56, 0.040)):
        ang = ux * math.radians(65.0)
        p0 = Vector((hc_b.x + math.sin(ang) * hb["width"] * 0.44, hb["min_y"] + 0.015 * hs, hb["max_z"] - 0.028 * hs))
        p1 = Vector((hc_b.x + math.sin(ang) * hb["width"] * 0.49, hb["min_y"] - 0.006 * hs, hb["eye_z"] + drop * hs))
        p2 = Vector((hc_b.x + math.sin(ang) * hb["width"] * 0.47 + 0.012 * hs, hb["min_y"] - 0.009 * hs, hb["eye_z"] + (drop - 0.022) * hs))
        loft_tube(bm_bh, [p0, p1, p2], [0.016 * hs, 0.014 * hs, 0.004 * hs], segs=6, aspect_x=1.5, aspect_y=0.55)
    hero.attach_rigid_to_bone(make_bmesh_obj("BrigandBrowLocks", bm_bh, mat_hair, smooth=True), "head")

    # 6. Buckler Attached to Rest `hand.L` (Hand-Axe mounted post-pose for crisp upward chop angle!)
    hf_l = hero.get_hand_frame("L")
    for bo in _build_brigand_buckler(hero, hf_l, hs, mat_wood, mat_wood_d, mat_iron, mat_steel, mat_leather_d):
        hero.attach_rigid_to_bone(bo, "hand.L")

    # 7. Aggressive Combat Lunge Pose!
    pose_angles = {
        "pelvis":     ( 6,  14,  0),
        "spine":      ( 8,  10,  0),
        "chest":      ( 6,  12,  0),
        "neck":       (-6, -14,  0),
        "head":       (-8, -16,  0),
        "clavicle.L": ( 2,   0,  4),
        "clavicle.R": (-2,   0, -4),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.185 * hs, -0.155 * hs, 0.072 * hs),
            "pole":   ( 0.250 * hs, -0.680 * hs, 0.440 * hs),
        },
        "leg.R": {
            "target": (-0.195 * hs,  0.145 * hs, 0.072 * hs),
            "pole":   (-0.240 * hs, -0.450 * hs, 0.440 * hs),
        },
        "arm.L": {
            # Buckler arm held defensively forward & slightly left
            "target": ( 0.290 * hs, -0.340 * hs, 1.075 * hs),
            "pole":   ( 0.500 * hs,  0.040 * hs, 0.980 * hs),
            "twist":  -18.0,
            "hand_euler": (12.0, -18.0, -20.0),
        },
        "arm.R": {
            # Axe arm raised boldly outward & forward-right for an aggressive chop!
            "target": (-0.425 * hs, -0.285 * hs, 1.245 * hs),
            "pole":   (-0.545 * hs,  0.150 * hs, 1.015 * hs),
            "twist":  -14.0,
            "hand_euler": (-10.0, 12.0, 14.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, -0.02 * hs, -0.085 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -10.0, "R": 8.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("Brigand", radius=0.44, height=0.090, style="stone_turf", seed=51)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 8. Post-Pose Draped Ragged Shoulder Mantle (cleared cleanly outside posed arms & cross-belt!)
    nk_pos = bones["neck"]["head"]
    nk_top = bones["neck"]["tail"]
    bm_cw = bmesh.new()
    u_c, v_c = 28, 10
    c_grid = []
    for iv in range(v_c + 1):
        tv = iv / float(v_c)
        row = []
        for iu in range(u_c):
            a = 2.0 * math.pi * iu / u_c
            ca, sa = math.cos(a), math.sin(a)
            rx = 0.086 + 0.165 * (tv ** 0.78)
            ry = 0.082 + 0.108 * (tv ** 0.80)
            fold = 0.008 * math.sin(a * 7.0 + tv * 2.2) * tv
            tatter = -0.022 * abs(math.sin(a * 4.5 + 0.5)) * (tv ** 1.9)
            z_cur = (nk_top.z - 0.022) - tv * 0.168 + tatter
            row.append(bm_cw.verts.new(Vector((nk_pos.x + ca * (rx + fold), nk_pos.y + 0.010 + sa * (ry + fold), z_cur))))
        c_grid.append(row)
    for iv in range(v_c):
        ra, rb = c_grid[iv], c_grid[iv + 1]
        for iu in range(u_c):
            niu = (iu + 1) % u_c
            bm_cw.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    cowl_obj = make_bmesh_obj("BrigandShoulderMantle", bm_cw, mat_cloak_d, smooth=True)
    enforce_body_clearance(cowl_obj, [o for o in hero.all_objs if o.type == "MESH" and "hood" not in o.name.lower()], min_gap=0.014, smooth_iters=3, pin_top_z=nk_top.z - 0.036)
    solidify_and_apply(cowl_obj, 0.008, offset=1.0, smooth=True)
    hero.add_post_prop(cowl_obj)

    # Post-Pose Notched Bearded Hand-Axe locked cleanly inside posed `hand.R`!
    hf_r_post = _measure_posed_hand_frame(hero, "R")
    for ao in _build_brigand_hand_axe_posed(hf_r_post, 0.87, mat_steel, mat_edge, mat_wood, mat_leather_d, mat_iron):
        hero.add_post_prop(ao)

    # 9. Flowing Weathered Olive-Brown Ragged Highwayman Back Cloak
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    cloak = build_flowing_cape(
        "BrigandBackCloak",
        sh_l, sh_r, neck_p,
        mat_cloak,
        length=0.80,
        top_w_mult=0.90,
        bot_w=0.58,
        back_sweep=0.25,
        side_sway=-0.05,
        folds=7,
        fold_amp=0.028,
        thickness=0.009,
        floor_clear=base_top_z + 0.14,
        shoulder_drape=True,
    )
    # Ragged scalloped lower hem on cloak
    min_cz = min(v.co.z for v in cloak.data.vertices)
    for v in cloak.data.vertices:
        if v.co.z < min_cz + 0.16:
            t_hem = 1.0 - (v.co.z - min_cz) / 0.16
            v.co.z += 0.032 * (t_hem ** 1.5) * math.sin(v.co.x * 24.0 + 0.9)
    cloak.data.update()
    enforce_body_clearance(cloak, [hero.body], min_gap=0.016, push_bias=Vector((0.0, 1.0, 0.0)), smooth_iters=2)
    hero.add_post_prop(cloak)

    all_objs = list(hero.all_objs) + base_objs
    export_and_verify_mini(
        "enemy_brigand",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ===========================================================================
# 2. PYRENEAN DIRE WOLF (`enemy_dire_wolf`) — Pure Sculpted Quadruped Beast
# ===========================================================================

def _add_shingled_wolf_tuft(bm, root_pt, dir_vec, out_n, length, width, thick):
    """Sculpt a sleek, body-hugging shingled wolf fur wave (broad & flat-lying — NEVER porcupine spikes!)."""
    d = dir_vec.normalized()
    n = out_n - d * out_n.dot(d)
    if n.length < 1e-5:
        n = Vector((0.0, 0.0, 1.0)).cross(d)
        if n.length < 1e-5:
            n = Vector((1.0, 0.0, 0.0))
    n.normalize()
    p0 = root_pt - n * (thick * 0.25)
    p1 = root_pt + d * (length * 0.35) + n * (thick * 0.42)
    p2 = root_pt + d * (length * 0.72) + n * (thick * 0.22)
    p3 = root_pt + d * length - n * (thick * 0.06)
    rads = [width * 0.56, width * 0.52, width * 0.34, width * 0.10]
    loft_tube(bm, [p0, p1, p2, p3], rads, segs=6, aspect_x=1.45, aspect_y=0.44, up_hint=n)


def _build_seamless_wolf_leg(name, pts, rads, ax_scales, ay_scales, mat_leg, mat_claws, z0, paw_fwd, subsurf=1):
    """
    Build a single continuous, organically blended digitigrade wolf leg + paw
    (from sloped scapula/haunch deeply embedded in torso -> elbow/stifle -> wrist/hock -> flared paw + toes + claws).
    ZERO separate round ankle spheres and ZERO abrupt cylinder caps!
    """
    n = len(pts)
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0, 0, -1)))

    # Keep lateral axis consistently aligned with world +X and front-back axis perpendicular
    bm = bmesh.new()
    segs = 14
    rings = []
    for i in range(n):
        pt = pts[i]
        r = rads[i]
        td = tangents[i]
        # Side axis ~ world +X projected perpendicular to tangent
        sx = Vector((1.0, 0.0, 0.0))
        sx = (sx - td * sx.dot(td))
        if sx.length < 1e-4:
            sx = Vector((0.0, 1.0, 0.0)).cross(td)
        sx.normalize()
        # Front-back axis perpendicular to both
        sy = td.cross(sx).normalized()
        if sy.y < 0:
            sy = -sy

        ring = []
        is_paw_ring = (i >= n - 2)
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            px = ca * r * ax_scales[i]
            py = sa * r * ay_scales[i]
            vpos = pt + sx * px + sy * py
            if is_paw_ring:
                # Flatten sole cleanly at z0 while arching top of paw smoothly!
                if vpos.z < z0 + 0.008:
                    vpos.z = z0 + 0.008
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    for ri in range(n - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    leg_obj = _finish_solid(name, bm, mat_leg, smooth=True)
    if subsurf > 0:
        solidify_and_apply(leg_obj, 0.0, subsurf=subsurf, smooth=True)

    # Splayed sculpted wolf toes seamlessly extending forward from the flared paw arch + dark curved claws!
    paw_c = pts[-1]
    fw = Vector((paw_fwd.x, paw_fwd.y, 0.0)).normalized()
    rt = Vector((fw.y, -fw.x, 0.0)).normalized()

    bm_toes = bmesh.new()
    bm_claws = bmesh.new()
    for lat_off, fwd_ext in ((-0.028, 0.056), (-0.010, 0.072), (0.010, 0.072), (0.028, 0.056)):
        t_root = Vector((paw_c.x, paw_c.y, z0 + 0.028)) + rt * (lat_off * 0.62) - fw * 0.004
        t_knk  = Vector((paw_c.x, paw_c.y, z0 + 0.024)) + rt * lat_off + fw * (fwd_ext * 0.62)
        t_tip  = Vector((paw_c.x, paw_c.y, z0 + 0.013)) + rt * (lat_off * 1.04) + fw * fwd_ext
        loft_tube(bm_toes, [t_root, t_knk, t_tip], [0.016, 0.0135, 0.0115], segs=7)
        c_mid = t_tip + fw * 0.014 + Vector((0, 0, -0.001))
        c_tip = t_tip + fw * 0.027 + Vector((0, 0, -0.011))
        loft_tube(bm_claws, [t_tip, c_mid, c_tip], [0.0066, 0.0042, 0.0012], segs=5)

    toes_obj = make_bmesh_obj(f"{name}_Toes", bm_toes, mat_leg, smooth=True)
    claws_obj = make_bmesh_obj(f"{name}_Claws", bm_claws, mat_claws, smooth=True)
    return [leg_obj, toes_obj, claws_obj]


def build_enemy_dire_wolf():
    clear_scene()

    base_objs, base_top_z = build_fantasy_base("DireWolf", radius=0.50, height=0.092, style="stone_turf", seed=52)
    z0 = base_top_z - 0.003

    # Muted dark-fantasy Pyrenean wolf palette (charcoal-grey coat, dark ruff accents, subtle silver belly/underside!)
    mat_coat      = make_pbr_mat("WolfCoat",      "#3d4147", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_coat_dark = make_pbr_mat("WolfCoatDark",  "#282b31", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_coat_mid  = make_pbr_mat("WolfCoatMid",   "#525760", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_silver    = make_pbr_mat("WolfSilver",    "#737880", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_nose      = make_pbr_mat("WolfNose",      "#16171a", metallic=0.02, roughness=0.40, coat=0.12, mobile_mat_type=0)
    mat_gums      = make_pbr_mat("WolfGums",      "#6e252c", metallic=0.00, roughness=0.50, coat=0.10, mobile_mat_type=0)
    mat_mouth_in  = make_pbr_mat("WolfMouthIn",   "#381419", metallic=0.00, roughness=0.65, coat=0.05, mobile_mat_type=0)
    mat_fangs     = make_pbr_mat("WolfFangs",     "#e2d9c5", metallic=0.00, roughness=0.38, coat=0.06, mobile_mat_type=0)
    mat_claws     = make_pbr_mat("WolfClaws",     "#1e1c1a", metallic=0.02, roughness=0.46, coat=0.04, mobile_mat_type=0)
    mat_eye       = make_pbr_mat("WolfAmberEye",  "#f59e0b", metallic=0.00, roughness=0.18, emission_hex="#f59e0b", emission_strength=4.8, mobile_mat_type=3)

    wolf_objs = []

    # --- 1. PREDATORY ARCHED MUSCULAR QUADRUPED TORSO (Proportional stalking crouch, facing -Y!) ---
    # Deep chest & arched back with slight dynamic lateral S-curve as left forepaw lunges forward!
    spine_stations = [
        # (x, y, z, rx, rz, ventral_drop)
        ( 0.008, -0.345, z0 + 0.548, 0.114, 0.124, 0.014),  # Front chest / brisket entry
        ( 0.004, -0.235, z0 + 0.545, 0.156, 0.168, 0.042),  # Deep muscular ribcage & shoulders
        (-0.004, -0.100, z0 + 0.538, 0.148, 0.155, 0.028),  # Mid ribcage
        (-0.012,  0.055, z0 + 0.532, 0.110, 0.112, 0.000),  # Sleek athletic tucked flank/waist
        (-0.010,  0.195, z0 + 0.525, 0.132, 0.128, 0.004),  # Arched muscular loin / pelvis
        (-0.004,  0.310, z0 + 0.490, 0.118, 0.114, 0.006),  # Sloping powerful rump
        ( 0.000,  0.375, z0 + 0.452, 0.058, 0.060, 0.000),  # Tail root
    ]
    bm_body = bmesh.new()
    segs_b = 20
    b_rings = []
    for sx, sy, sz, rx, rz, vdrop in spine_stations:
        ring = []
        for k in range(segs_b):
            a = 2.0 * math.pi * k / segs_b
            ca, sa = math.cos(a), math.sin(a)
            dorsal = 0.015 * (max(0.0, sa) ** 3)
            keel = -vdrop * (max(0.0, -sa) ** 2)
            ring.append(bm_body.verts.new(Vector((sx + ca * rx, sy, sz + sa * rz + dorsal + keel))))
        b_rings.append(ring)
    for ri in range(len(b_rings) - 1):
        ra, rb = b_rings[ri], b_rings[ri + 1]
        for k in range(segs_b):
            nk = (k + 1) % segs_b
            bm_body.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_body.faces.new(list(reversed(b_rings[0])))
    bm_body.faces.new(b_rings[-1])
    torso_o = _finish_solid("WolfTorso", bm_body, mat_coat, smooth=True)
    solidify_and_apply(torso_o, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(torso_o)

    # Flush, sleek silver-grey sternum & underbelly coat hugging the ribcage smoothly (ZERO bulging chest pouch!)
    bm_bel = bmesh.new()
    bel_pts = [
        Vector(( 0.006, -0.345, z0 + 0.475)),
        Vector(( 0.004, -0.265, z0 + 0.415)),
        Vector((-0.004, -0.110, z0 + 0.408)),
        Vector((-0.010,  0.050, z0 + 0.436)),
        Vector((-0.008,  0.185, z0 + 0.432)),
    ]
    loft_tube(bm_bel, bel_pts, [0.062, 0.098, 0.096, 0.068, 0.056], segs=16, aspect_x=1.18, aspect_y=0.42, up_hint=Vector((0, 0, 1)))
    bel_o = make_bmesh_obj("WolfSilverBelly", bm_bel, mat_silver, smooth=True)
    solidify_and_apply(bel_o, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(bel_o)

    # Muscular Arched Wolf Neck extending cleanly forward-upward so the snarling head has crisp air gap beneath the jaw!
    neck_pts = [
        Vector((0.004, -0.250, z0 + 0.568)),
        Vector((0.010, -0.345, z0 + 0.592)),
        Vector((0.016, -0.435, z0 + 0.610)),
        Vector((0.020, -0.495, z0 + 0.608)),
    ]
    bm_nk = bmesh.new()
    loft_tube(bm_nk, neck_pts, [0.138, 0.118, 0.094, 0.082], segs=16, aspect_x=0.92, aspect_y=1.04, up_hint=Vector((0, 0, 1)))
    nk_o = make_bmesh_obj("WolfNeck", bm_nk, mat_coat, smooth=True)
    solidify_and_apply(nk_o, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(nk_o)

    # --- 2. LAYERED SCULPTED SHAGGY SHOULDER MANE & NECK RUFF (Rich dark fluted fur cape hugging shoulders!) ---
    for m_idx, (m_name, m_mat, specs) in enumerate((
        ("WolfManeOuter", mat_coat_dark, [
            (-0.445, z0 + 0.614, 0.104, 0.100, 0.008, 0.006),
            (-0.365, z0 + 0.608, 0.148, 0.144, 0.015, 0.024),
            (-0.270, z0 + 0.594, 0.176, 0.170, 0.019, 0.028),
            (-0.175, z0 + 0.574, 0.168, 0.158, 0.016, 0.018),
            (-0.080, z0 + 0.556, 0.142, 0.134, 0.010, 0.008),
        ]),
        ("WolfManeInnerMid", mat_coat, [
            (-0.415, z0 + 0.600, 0.112, 0.104, 0.010, 0.004),
            (-0.320, z0 + 0.584, 0.152, 0.144, 0.014, 0.010),
            (-0.220, z0 + 0.564, 0.158, 0.148, 0.014, 0.006),
            (-0.130, z0 + 0.548, 0.136, 0.128, 0.008, 0.000),
        ]),
    )):
        bm_m = bmesh.new()
        m_rings = []
        segs_m = 28
        for ci, (yc, zc, rx, rz, ramp, crest_h) in enumerate(specs):
            ring = []
            t_ring = ci / float(len(specs) - 1)
            for k in range(segs_m):
                a = 2.0 * math.pi * k / segs_m
                ca, sa = math.cos(a), math.sin(a)
                flute = ramp * math.cos(a * 9.0 + m_idx * 1.7) * (0.45 + 0.55 * math.sin(t_ring * math.pi))
                rear_jag = (0.044 * abs(math.sin(a * 5.0 + m_idx * 0.8))) if ci == len(specs) - 1 else 0.0
                crest = crest_h * (max(0.0, sa) ** 2.2)
                # Keep ventral throat side tucked tight so there is ZERO lump beneath the jaw!
                throat_tuck = 0.72 if (sa < -0.25 and ci <= 1) else 1.0
                px = (0.006 * (1.0 - t_ring)) + ca * (rx + flute)
                py = yc + rear_jag + flute * 0.60
                pz = zc + sa * (rz * throat_tuck + flute) + crest
                ring.append(bm_m.verts.new(Vector((px, py, pz))))
            m_rings.append(ring)
        for ri in range(len(m_rings) - 1):
            ra, rb = m_rings[ri], m_rings[ri + 1]
            for k in range(segs_m):
                nk = (k + 1) % segs_m
                bm_m.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_m.faces.new(list(reversed(m_rings[0])))
        bm_m.faces.new(m_rings[-1])
        mo = _finish_solid(m_name, bm_m, m_mat, smooth=True)
        solidify_and_apply(mo, 0.0, subsurf=1, smooth=True)
        wolf_objs.append(mo)

    # --- 3. FIERCE SNARLING LUPINE HEAD (Lowered stalking angle, clean air gap under jaw, dark fur + red mouth!) ---
    head_c = Vector((0.022, -0.525, z0 + 0.616))
    h_rot = rot_deg(8, 0, -14).to_3x3()  # Lowered menacingly and angled toward viewer!

    def _hw(lx, ly, lz):
        return head_c + h_rot @ Vector((lx, ly, lz))

    # 3a. Muscular Lupine Skull, Frowning Brow Stop & Heavy Snarling Upper Muzzle
    bm_hd = bmesh.new()
    hd_stations = [
        ( 0.082,  0.018, 0.090, 0.082),  # Occiput blending into neck
        ( 0.016,  0.022, 0.110, 0.086),  # Wide wolf cheeks & swept cheek ruffs
        (-0.044,  0.016, 0.078, 0.068),  # Fierce brow stop
        (-0.100,  0.004, 0.056, 0.044),  # Snout bridge
        (-0.162, -0.002, 0.048, 0.036),  # Wrinkled snarling upper lips
        (-0.208, -0.004, 0.032, 0.026),  # Nose end
    ]
    h_rings = []
    segs_h = 20
    for hi, (hy, hz, rx, rz) in enumerate(hd_stations):
        ring = []
        for k in range(segs_h):
            a = 2.0 * math.pi * k / segs_h
            ca, sa = math.cos(a), math.sin(a)
            brow_bump = 0.016 * (max(0.0, sa) * abs(ca)) if hi == 2 else 0.0
            cheek_fur = 0.016 * (abs(ca) ** 2.2) * (1.0 - max(0.0, sa)) if hi == 1 else 0.0
            snarl_lip = 0.009 * abs(ca) * max(0.0, -sa) if hi in (3, 4) else 0.0
            # Keep upper mouth underside flat & recessed so open snarling mouth reads crisply!
            sz_eff = rz * (0.36 if (hi >= 3 and sa < 0) else 1.0)
            ring.append(bm_hd.verts.new(_hw(ca * (rx + cheek_fur + snarl_lip), hy, hz + sa * sz_eff + brow_bump)))
        h_rings.append(ring)
    for ri in range(len(h_rings) - 1):
        ra, rb = h_rings[ri], h_rings[ri + 1]
        for k in range(segs_h):
            nk = (k + 1) % segs_h
            bm_hd.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_hd.faces.new(list(reversed(h_rings[0])))
    bm_hd.faces.new(h_rings[-1])
    head_o = _finish_solid("WolfHeadUpper", bm_hd, mat_coat, smooth=True)
    solidify_and_apply(head_o, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(head_o)

    # Dark wet nose pad
    wolf_objs.append(add_sphere_part(
        "WolfNosePad", _hw(0.0, -0.215, -0.001), 0.028, mat_nose,
        segs=10, rings=8, scale_vec=(1.18, 0.85, 0.80), rot_mat=h_rot,
    ))

    # Deep dark-red inner throat/palate backing inside the open snarling maw!
    wolf_objs.append(add_sphere_part(
        "WolfMouthCavity", _hw(0.0, -0.078, -0.026), 0.036, mat_mouth_in,
        segs=10, rings=8, scale_vec=(1.05, 1.45, 0.72), rot_mat=h_rot,
    ))

    # 3b. Distinct DARK-FURRED Open Snarling Lower Jaw (Clean air gap underneath — NO chest fusion!)
    jaw_pivot = _hw(0.0, -0.038, -0.024)
    jaw_rot = h_rot @ rot_deg(24, 0, 0).to_3x3()

    def _jw(lx, ly, lz):
        return jaw_pivot + jaw_rot @ Vector((lx, ly, lz))

    bm_jaw = bmesh.new()
    jaw_pts = [
        _jw(0.0,  0.010, -0.008),
        _jw(0.0, -0.052, -0.013),
        _jw(0.0, -0.112, -0.014),
        _jw(0.0, -0.156, -0.010),
    ]
    loft_tube(bm_jaw, jaw_pts, [0.056, 0.048, 0.039, 0.031], segs=12, aspect_x=1.34, aspect_y=0.52, up_hint=(jaw_rot @ Vector((0, 0, 1))))
    jaw_o = make_bmesh_obj("WolfLowerJaw", bm_jaw, mat_coat_dark, smooth=True)
    solidify_and_apply(jaw_o, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(jaw_o)

    # Curled pink/crimson snarling tongue tucked naturally INSIDE the open lower jaw!
    bm_tg = bmesh.new()
    tg_pts = [_jw(0.0, -0.018, 0.005), _jw(0.0, -0.076, 0.011), _jw(0.0, -0.130, 0.004)]
    loft_tube(bm_tg, tg_pts, [0.024, 0.021, 0.012], segs=8, aspect_x=1.35, aspect_y=0.38, up_hint=(jaw_rot @ Vector((0, 0, 1))))
    wolf_objs.append(make_bmesh_obj("WolfTongue", bm_tg, mat_gums, smooth=True))

    # Sharp Ivory Upper & Lower Canine Fangs + Premolars & Incisors!
    bm_fg = bmesh.new()
    for sgn in (-1.0, 1.0):
        # Upper canine
        loft_tube(bm_fg, [_hw(sgn * 0.029, -0.162, -0.013), _hw(sgn * 0.030, -0.165, -0.033), _hw(sgn * 0.028, -0.158, -0.048)], [0.0080, 0.0050, 0.0013], segs=6)
        # Upper carnassials/premolars
        for ti, ty in enumerate((-0.130, -0.104, -0.078)):
            loft_tube(bm_fg, [_hw(sgn * (0.034 + ti * 0.003), ty, -0.013), _hw(sgn * (0.033 + ti * 0.003), ty, -0.028)], [0.0062, 0.0014], segs=5)
        # Lower canine rising cleanly inside upper lip
        loft_tube(bm_fg, [_jw(sgn * 0.023, -0.132, 0.003), _jw(sgn * 0.024, -0.135, 0.020), _jw(sgn * 0.022, -0.128, 0.034)], [0.0070, 0.0044, 0.0012], segs=6)
        for ti, ty in enumerate((-0.102, -0.078)):
            loft_tube(bm_fg, [_jw(sgn * (0.028 + ti * 0.003), ty, 0.002), _jw(sgn * (0.027 + ti * 0.003), ty, 0.015)], [0.0054, 0.0013], segs=5)
    for ix in (-0.014, 0.0, 0.014):
        loft_tube(bm_fg, [_hw(ix, -0.180, -0.013), _hw(ix, -0.181, -0.024)], [0.0046, 0.0014], segs=5)
    wolf_objs.append(make_bmesh_obj("WolfFangs", bm_fg, mat_fangs, smooth=True))

    # 3c. Fierce Glowing Pale-Amber Eyes Recessed Under Scowling Dark Eyelids
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        wolf_objs.append(add_sphere_part(
            f"WolfEyeRim_{lbl}", _hw(sgn * 0.054, -0.066, 0.036), 0.023, mat_coat_dark,
            segs=10, rings=8, scale_vec=(0.95, 1.15, 0.72), rot_mat=h_rot,
        ))
        wolf_objs.append(add_sphere_part(
            f"WolfEyeGlow_{lbl}", _hw(sgn * 0.056, -0.079, 0.033), 0.014, mat_eye,
            segs=10, rings=8, scale_vec=(0.86, 1.00, 0.64), rot_mat=h_rot,
        ))

    # 3d. Alert Pointed Lupine Ears Laid Back Slightly!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        bm_ear = bmesh.new()
        e_base = _hw(sgn * 0.064, 0.024, 0.072)
        e_mid  = _hw(sgn * 0.096, 0.058, 0.146)
        e_tip  = _hw(sgn * 0.112, 0.096, 0.204)
        e_ax = (e_tip - e_base).normalized()
        e_in = (h_rot @ Vector((-sgn * 0.44, -0.88, 0.12))).normalized()
        e_w  = e_ax.cross(e_in).normalized()
        v_l0 = bm_ear.verts.new(e_base - e_w * 0.038)
        v_b0 = bm_ear.verts.new(e_base - e_in * 0.026)
        v_r0 = bm_ear.verts.new(e_base + e_w * 0.038)
        v_l1 = bm_ear.verts.new(e_mid  - e_w * 0.028)
        v_b1 = bm_ear.verts.new(e_mid  - e_in * 0.020)
        v_r1 = bm_ear.verts.new(e_mid  + e_w * 0.028)
        v_tp = bm_ear.verts.new(e_tip)
        bm_ear.faces.new((v_l0, v_b0, v_b1, v_l1))
        bm_ear.faces.new((v_b0, v_r0, v_r1, v_b1))
        bm_ear.faces.new((v_l1, v_b1, v_tp))
        bm_ear.faces.new((v_b1, v_r1, v_tp))
        ear_o = make_bmesh_obj(f"WolfEar_{lbl}", bm_ear, mat_coat_dark, smooth=True)
        solidify_and_apply(ear_o, 0.011, offset=-1.0, smooth=True)
        wolf_objs.append(ear_o)

    # --- 4. FOUR SEAMLESS ORGANICALLY SCULPTED DIGITIGRADE WOLF LEGS + PAWS (NO cylinder caps, NO ankle balls!) ---
    # Dynamic predatory prowl: FL lunging boldly forward, FR braced back; BR driving forward, BL pushing off behind!
    # Foreleg L (forward stalking stride!)
    wolf_objs.extend(_build_seamless_wolf_leg(
        "WolfLeg_FL",
        pts=[
            Vector(( 0.055, -0.220, z0 + 0.625)),  # Sloped scapula embedded high in upper chest/mane
            Vector(( 0.112, -0.255, z0 + 0.510)),  # Muscular shoulder deltoid hugging ribcage
            Vector(( 0.124, -0.195, z0 + 0.355)),  # Angled elbow tucked back under ribcage
            Vector(( 0.116, -0.258, z0 + 0.215)),  # Muscular upper forearm
            Vector(( 0.108, -0.312, z0 + 0.105)),  # Slender wrist / carpus
            Vector(( 0.104, -0.348, z0 + 0.044)),  # Sloped pastern blending smoothly into paw
            Vector(( 0.102, -0.365, z0 + 0.024)),  # Low arched paw base!
        ],
        rads=[0.072, 0.088, 0.062, 0.046, 0.032, 0.034, 0.038],
        ax_scales=[0.58, 0.68, 0.80, 0.86, 0.90, 1.05, 1.18],
        ay_scales=[1.38, 1.32, 1.20, 1.12, 1.05, 1.15, 1.32],
        mat_leg=mat_coat, mat_claws=mat_claws, z0=z0, paw_fwd=Vector((0.06, -1.0, 0.0)),
    ))
    # Foreleg R (braced planted stride)
    wolf_objs.extend(_build_seamless_wolf_leg(
        "WolfLeg_FR",
        pts=[
            Vector((-0.058, -0.195, z0 + 0.620)),
            Vector((-0.116, -0.215, z0 + 0.500)),
            Vector((-0.126, -0.135, z0 + 0.345)),
            Vector((-0.122, -0.165, z0 + 0.205)),
            Vector((-0.118, -0.198, z0 + 0.102)),
            Vector((-0.116, -0.222, z0 + 0.044)),
            Vector((-0.116, -0.236, z0 + 0.024)),
        ],
        rads=[0.072, 0.088, 0.062, 0.046, 0.032, 0.034, 0.038],
        ax_scales=[0.58, 0.68, 0.80, 0.86, 0.90, 1.05, 1.18],
        ay_scales=[1.38, 1.32, 1.20, 1.12, 1.05, 1.15, 1.32],
        mat_leg=mat_coat, mat_claws=mat_claws, z0=z0, paw_fwd=Vector((-0.08, -1.0, 0.0)),
    ))
    # Hindleg L (rearward coiled drive haunch)
    wolf_objs.extend(_build_seamless_wolf_leg(
        "WolfLeg_BL",
        pts=[
            Vector(( 0.028,  0.235, z0 + 0.525)),  # Merged smoothly deep into pelvis/rump!
            Vector(( 0.095,  0.215, z0 + 0.440)),  # Powerful rounded haunch bulge
            Vector(( 0.122,  0.155, z0 + 0.325)),  # Forward stifle / knee
            Vector(( 0.120,  0.325, z0 + 0.210)),  # Sharp angular backward hock!
            Vector(( 0.115,  0.312, z0 + 0.102)),  # Slender metatarsal
            Vector(( 0.112,  0.296, z0 + 0.042)),  # Pastern
            Vector(( 0.110,  0.285, z0 + 0.024)),  # Low arched hind paw
        ],
        rads=[0.068, 0.098, 0.072, 0.042, 0.031, 0.033, 0.037],
        ax_scales=[0.52, 0.68, 0.78, 0.80, 0.88, 1.02, 1.15],
        ay_scales=[1.48, 1.44, 1.28, 1.24, 1.08, 1.16, 1.30],
        mat_leg=mat_coat, mat_claws=mat_claws, z0=z0, paw_fwd=Vector((0.05, -1.0, 0.0)),
    ))
    # Hindleg R (forward-driving haunch!)
    wolf_objs.extend(_build_seamless_wolf_leg(
        "WolfLeg_BR",
        pts=[
            Vector((-0.032,  0.205, z0 + 0.525)),
            Vector((-0.098,  0.175, z0 + 0.435)),
            Vector((-0.124,  0.105, z0 + 0.320)),
            Vector((-0.122,  0.245, z0 + 0.205)),
            Vector((-0.119,  0.225, z0 + 0.102)),
            Vector((-0.117,  0.206, z0 + 0.042)),
            Vector((-0.116,  0.195, z0 + 0.024)),
        ],
        rads=[0.068, 0.098, 0.072, 0.042, 0.031, 0.033, 0.037],
        ax_scales=[0.52, 0.68, 0.78, 0.80, 0.88, 1.02, 1.15],
        ay_scales=[1.48, 1.44, 1.28, 1.24, 1.08, 1.16, 1.30],
        mat_leg=mat_coat, mat_claws=mat_claws, z0=z0, paw_fwd=Vector((-0.05, -1.0, 0.0)),
    ))

    # --- 5. LONG, LUSH, SWEEPING CURVED BUSHY WOLF TAIL (Graceful trailing S-curve plume!) ---
    tail_pts = [
        Vector(( 0.000, 0.345, z0 + 0.462)),
        Vector((-0.025, 0.435, z0 + 0.420)),
        Vector((-0.068, 0.525, z0 + 0.355)),
        Vector((-0.125, 0.595, z0 + 0.295)),
        Vector((-0.188, 0.628, z0 + 0.275)),
        Vector((-0.248, 0.625, z0 + 0.298)),
        Vector((-0.285, 0.605, z0 + 0.335)),
    ]
    bm_tl = bmesh.new()
    loft_tube(
        bm_tl, tail_pts,
        [0.052, 0.068, 0.084, 0.088, 0.076, 0.048, 0.014],
        segs=14, aspect_x=0.90, aspect_y=1.18, up_hint=Vector((0, 0, 1)),
    )
    tl_o = make_bmesh_obj("WolfTailCore", bm_tl, mat_coat_dark, smooth=True)
    solidify_and_apply(tl_o, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(tl_o)

    # Lush feathered silver-grey underside brush plume flowing cleanly beneath the curved tail!
    bm_tl_l = bmesh.new()
    u_pts = [p + Vector((0.0, 0.0, -0.020)) for p in tail_pts]
    loft_tube(
        bm_tl_l, u_pts,
        [0.032, 0.048, 0.064, 0.068, 0.054, 0.030, 0.009],
        segs=12, aspect_x=0.86, aspect_y=1.10, up_hint=Vector((0, 0, 1)),
    )
    tl_lo = make_bmesh_obj("WolfTailUndersideSilver", bm_tl_l, mat_silver, smooth=True)
    solidify_and_apply(tl_lo, 0.0, subsurf=1, smooth=True)
    wolf_objs.append(tl_lo)

    seat_objs_on_base(wolf_objs, base_top_z, sink=0.004)
    all_objs = wolf_objs + base_objs

    export_and_verify_mini(
        "enemy_dire_wolf",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ===========================================================================
# 3. SKELETAL MINER / RISEN PENITENT (`enemy_skeletal_miner`) — Pure Sculpted Undead!
# ===========================================================================

def _add_long_bone(bm, p_start, p_end, r_shaft, r_end0, r_end1, segs=8):
    """Sculpt a realistic flared long bone (epiphyses + slender diaphysis shaft)."""
    d = p_end - p_start
    if d.length < 1e-5:
        return
    pts = [
        p_start,
        p_start.lerp(p_end, 0.10),
        p_start.lerp(p_end, 0.25),
        p_start.lerp(p_end, 0.50),
        p_start.lerp(p_end, 0.75),
        p_start.lerp(p_end, 0.90),
        p_end,
    ]
    rads = [r_end0 * 0.72, r_end0, r_shaft * 1.12, r_shaft, r_shaft * 1.12, r_end1, r_end1 * 0.72]
    loft_tube(bm, pts, rads, segs=segs)


def _build_anatomical_skull(center, rot_mat, mat_bone, mat_dark, mat_glow):
    """Sculpt a crisp grinning anatomical human skull with cheekbones, brow ridge, dark eye sockets,
    glowing violet-amber undead pinpoints, nasal cavity, and hinged toothed jawbone!"""
    objs = []

    def _sw(lx, ly, lz):
        return center + rot_mat @ Vector((lx, ly, lz))

    # 1. Domed Cranium with Recessed Temples & Prominent Supraorbital Brow Ridge
    bm_cr = bmesh.new()
    u_s, v_s = 22, 14
    c_rings = []
    for iv in range(1, v_s):
        phi = math.pi * iv / float(v_s)  # 0=+Z crown, pi=-Z skull base
        sp, cp = math.sin(phi), math.cos(phi)
        row = []
        for iu in range(u_s):
            a = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(a), math.sin(a)  # ca=X, sa=Y (-1=front)
            front_w = max(0.0, -sa)
            # Skull dimensions: width 0.084, depth 0.102, height 0.096
            rx = 0.084 * sp
            ry = 0.102 * sp
            rz = 0.094 * cp
            # Narrow lower base of skull & recess temples
            if cp < 0.0:
                rx *= (1.0 - 0.16 * (-cp))
            temple_in = -0.011 * (abs(ca) ** 2.2) * math.exp(-((cp - 0.08) / 0.28) ** 2) * (0.4 + 0.6 * front_w)
            # Heavy frowning brow ridge across forehead
            brow = 0.013 * (front_w ** 2.2) * math.exp(-((cp - 0.18) / 0.14) ** 2)
            # Deep indented eye sockets under brow!
            eye_l = math.exp(-(((ca - 0.42) / 0.24) ** 2 + ((cp + 0.04) / 0.18) ** 2))
            eye_r = math.exp(-(((ca + 0.42) / 0.24) ** 2 + ((cp + 0.04) / 0.18) ** 2))
            socket_in = -0.026 * (eye_l + eye_r) * (front_w ** 1.5)
            # Prominent cheekbones (zygomatic arches) below/outside eye sockets!
            cheek_l = math.exp(-(((ca - 0.66) / 0.26) ** 2 + ((cp + 0.26) / 0.18) ** 2))
            cheek_r = math.exp(-(((ca + 0.66) / 0.26) ** 2 + ((cp + 0.26) / 0.18) ** 2))
            cheek_out = 0.017 * (cheek_l + cheek_r) * (0.35 + 0.65 * front_w)

            px = ca * (rx + temple_in + cheek_out)
            py = sa * (ry + brow + socket_in) + 0.012  # occiput slightly back
            pz = rz + 0.022
            row.append(bm_cr.verts.new(_sw(px, py, pz)))
        c_rings.append(row)
    top_v = bm_cr.verts.new(_sw(0.0, 0.012, 0.022 + 0.094))
    bot_v = bm_cr.verts.new(_sw(0.0, 0.015, 0.022 - 0.078))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_cr.faces.new((top_v, c_rings[0][iu], c_rings[0][niu]))
        bm_cr.faces.new((bot_v, c_rings[-1][niu], c_rings[-1][iu]))
    for iv in range(len(c_rings) - 1):
        ra, rb = c_rings[iv], c_rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm_cr.faces.new((ra[iu], rb[iu], rb[niu], ra[niu]))
    objs.append(_finish_solid("SkelCranium", bm_cr, mat_bone, smooth=True))

    # 2. Menacing Angled Supraorbital Brow Ridge + Sharp Cheekbones + Upper Maxilla
    bm_mx = bmesh.new()
    # Fierce overhanging scowling brow ridge (V-angled downward at nose bridge for Diablo undead glare!)
    brow_pts = [
        _sw(-0.068, -0.056,  0.028),
        _sw(-0.042, -0.088,  0.032),
        _sw( 0.000, -0.098,  0.015),
        _sw( 0.042, -0.088,  0.032),
        _sw( 0.068, -0.056,  0.028),
    ]
    loft_tube(bm_mx, brow_pts, [0.012, 0.015, 0.014, 0.015, 0.012], segs=7)
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_mx,
            [_sw(sgn * 0.070, 0.010, -0.014), _sw(sgn * 0.066, -0.048, -0.016), _sw(sgn * 0.042, -0.082, -0.024)],
            [0.013, 0.017, 0.015], segs=8,
        )
    mx_pts = [
        _sw(-0.044, -0.042, -0.046),
        _sw(-0.038, -0.074, -0.050),
        _sw(-0.017, -0.091, -0.052),
        _sw( 0.017, -0.091, -0.052),
        _sw( 0.038, -0.074, -0.050),
        _sw( 0.044, -0.042, -0.046),
    ]
    loft_tube(bm_mx, mx_pts, [0.014, 0.016, 0.017, 0.017, 0.016, 0.014], segs=8, aspect_x=0.85, aspect_y=1.18)
    loft_tube(bm_mx, [_sw(0.0, -0.094, 0.014), _sw(0.0, -0.098, -0.008)], [0.011, 0.007], segs=6)
    objs.append(make_bmesh_obj("SkelMaxillaCheeks", bm_mx, mat_bone, smooth=True))

    # 3. Deep Recessed Hollow Eye Sockets + Nasal Cavity + Eerie Glowing Undead Pinpoints!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        objs.append(add_sphere_part(
            f"SkelEyeHollow_{lbl}", _sw(sgn * 0.033, -0.076, 0.002), 0.024, mat_dark,
            segs=10, rings=8, scale_vec=(1.15, 0.65, 0.82), rot_mat=rot_mat,
        ))
        objs.append(add_sphere_part(
            f"SkelEyeGlow_{lbl}", _sw(sgn * 0.033, -0.092, 0.001), 0.0068, mat_glow,
            segs=8, rings=6,
        ))
    objs.append(add_sphere_part(
        "SkelNasalCavity", _sw(0.0, -0.090, -0.022), 0.015, mat_dark,
        segs=8, rings=6, scale_vec=(0.74, 0.55, 1.25), rot_mat=rot_mat,
    ))

    # 4. Hinged Grinning Mandible (Lower Jawbone) + Individual Sculpted Teeth!
    bm_md = bmesh.new()
    # Slight menacing open grin!
    jaw_pts = [
        _sw(-0.056, -0.012, -0.026),
        _sw(-0.052, -0.038, -0.074),
        _sw(-0.034, -0.076, -0.094),
        _sw( 0.000, -0.094, -0.100),
        _sw( 0.034, -0.076, -0.094),
        _sw( 0.052, -0.038, -0.074),
        _sw( 0.056, -0.012, -0.026),
    ]
    loft_tube(bm_md, jaw_pts, [0.011, 0.016, 0.016, 0.018, 0.016, 0.016, 0.011], segs=8)
    objs.append(make_bmesh_obj("SkelMandible", bm_md, mat_bone, smooth=True))

    # Upper & lower teeth rows
    bm_th = bmesh.new()
    for ti in range(-3, 4):
        ang = ti * 0.24
        tx = math.sin(ang) * 0.044
        ty = -0.054 - math.cos(ang) * 0.040
        # Upper tooth
        loft_tube(bm_th, [_sw(tx, ty, -0.058), _sw(tx, ty - 0.002, -0.073)], [0.0052, 0.0038], segs=5)
        # Lower tooth
        loft_tube(bm_th, [_sw(tx * 0.92, ty + 0.004, -0.092), _sw(tx * 0.92, ty + 0.002, -0.079)], [0.0048, 0.0036], segs=5)
    objs.append(make_bmesh_obj("SkelTeeth", bm_th, mat_bone, smooth=False))
    return objs


def build_enemy_skeletal_miner():
    clear_scene()
    base_objs, base_top_z = build_fantasy_base("SkelMiner", radius=0.44, height=0.090, style="crypt_bones", seed=53)
    z0 = base_top_z - 0.003

    # Bleached-bone & weathered mine-dungeon materials
    mat_bone      = make_pbr_mat("SkelBone",       "#cfc4ac", metallic=0.00, roughness=0.72, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_bone_dark = make_pbr_mat("SkelBoneDark",   "#8f846f", metallic=0.00, roughness=0.80, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_cavity    = make_pbr_mat("SkelCavity",     "#141118", metallic=0.00, roughness=0.92, coat=0.0, specular=0.08, mobile_mat_type=0)
    mat_eye_glow  = make_pbr_mat("SkelUndeadEye",  "#e070ff", metallic=0.00, roughness=0.15, emission_hex="#e070ff", emission_strength=5.2, mobile_mat_type=3)
    mat_leather   = make_pbr_mat("SkelMinerVest",  "#473222", metallic=0.02, roughness=0.82, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_leather_d = make_pbr_mat("SkelMinerBelt",  "#2f2016", metallic=0.02, roughness=0.84, coat=0.0, specular=0.15, mobile_mat_type=0)
    mat_rope      = make_pbr_mat("SkelMinerRope",  "#8c7858", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_rust      = make_pbr_mat("SkelPickRust",   "#5a483f", metallic=0.76, roughness=0.56, coat=0.02, mobile_mat_type=1)
    mat_iron      = make_pbr_mat("SkelPickIron",   "#6b6f75", metallic=0.82, roughness=0.42, coat=0.04, mobile_mat_type=1)
    mat_wood      = make_pbr_mat("SkelPickWood",   "#58402b", metallic=0.00, roughness=0.80, coat=0.0, specular=0.15, mobile_mat_type=0)

    skel_objs = []

    # --- 1. KEY ANATOMICAL LANDMARKS (Menacing hunched Diablo combat stance, height ~1.56 above base!) ---
    pelvis_c = Vector(( 0.000,  0.032, z0 + 0.745))
    lumbar_m = Vector(( 0.002,  0.035, z0 + 0.875))
    chest_c  = Vector((-0.006, -0.015, z0 + 1.085))
    neck_b   = Vector((-0.008, -0.062, z0 + 1.235))
    skull_c  = Vector((-0.014, -0.118, z0 + 1.385))

    hip_l    = Vector(( 0.102,  0.018, z0 + 0.720))
    hip_r    = Vector((-0.104,  0.042, z0 + 0.720))
    knee_l   = Vector(( 0.162, -0.135, z0 + 0.405))
    knee_r   = Vector((-0.172, -0.020, z0 + 0.405))
    ankle_l  = Vector(( 0.170, -0.098, z0 + 0.068))
    ankle_r  = Vector((-0.185,  0.095, z0 + 0.068))

    sh_l     = Vector(( 0.175, -0.040, z0 + 1.185))
    sh_r     = Vector((-0.182,  0.005, z0 + 1.185))
    # Dynamic two-handed pickaxe swing-ready grip!
    hand_r   = Vector((-0.185, -0.265, z0 + 1.075))
    hand_l   = Vector(( 0.095, -0.275, z0 + 0.865))
    elbow_r  = Vector((-0.295, -0.065, z0 + 0.985))
    elbow_l  = Vector(( 0.265, -0.095, z0 + 0.940))

    # --- 2. GRINNING SKULL (Pitched slightly forward/down under snarling brows!) ---
    skull_rot = rot_deg(12, 4, 8).to_3x3()
    skel_objs.extend(_build_anatomical_skull(skull_c, skull_rot, mat_bone, mat_cavity, mat_eye_glow))

    # --- 3. SEGMENTED VERTEBRAL SPINE (Cervical -> Thoracic -> Lumbar -> Sacrum) ---
    spine_curve = [
        pelvis_c + Vector((0, 0.035, -0.045)),
        pelvis_c + Vector((0, 0.048,  0.040)),
        lumbar_m + Vector((0, 0.042,  0.000)),
        chest_c  + Vector((0, 0.072, -0.045)),
        chest_c  + Vector((0, 0.068,  0.055)),
        neck_b   + Vector((0, 0.022,  0.000)),
        skull_c  + Vector((0, 0.024, -0.070)),
    ]
    bm_sp = bmesh.new()
    # Continuous central spinal column + 15 sculpted individual vertebra discs & rear spinous spurs!
    loft_tube(bm_sp, spine_curve, [0.026, 0.024, 0.023, 0.022, 0.021, 0.018, 0.018], segs=8)
    for vi in range(15):
        t = vi / 14.0
        seg_f = t * (len(spine_curve) - 1)
        i0 = min(len(spine_curve) - 2, int(seg_f))
        frac = seg_f - i0
        vp = spine_curve[i0].lerp(spine_curve[i0 + 1], frac)
        vt = (spine_curve[i0 + 1] - spine_curve[i0]).normalized()
        v_rad = 0.030 - 0.008 * t
        # Vertebral disc bulge
        loft_tube(bm_sp, [vp - vt * 0.010, vp + vt * 0.010], [v_rad, v_rad], segs=8)
        # Rear spinous process spike
        loft_tube(bm_sp, [vp, vp + Vector((0.0, 0.034, -0.014))], [0.0095, 0.0035], segs=5)
    skel_objs.append(make_bmesh_obj("SkelSpine", bm_sp, mat_bone, smooth=True))

    # --- 4. CURVED 6-PAIR RIBCAGE, STERNUM, CLAVICLES & SCAPULAE ---
    bm_rib = bmesh.new()
    # Sternum & Manubrium breastbone in front
    st_pts = [
        chest_c + Vector((0.0, -0.095,  0.110)),
        chest_c + Vector((0.0, -0.104,  0.040)),
        chest_c + Vector((0.0, -0.098, -0.045)),
        chest_c + Vector((0.0, -0.088, -0.095)),
    ]
    loft_tube(bm_rib, st_pts, [0.024, 0.020, 0.018, 0.010], segs=8, aspect_x=1.45, aspect_y=0.48, up_hint=Vector((0, -1, 0)))

    # 6 Pairs of anatomically arched ribs wrapping cleanly from thoracic spine to sternum!
    rib_specs = [
        ( 0.105, 0.118, 0.086, True),
        ( 0.068, 0.138, 0.098, True),
        ( 0.030, 0.148, 0.104, True),
        (-0.008, 0.150, 0.104, True),
        (-0.048, 0.142, 0.098, True),
        (-0.088, 0.126, 0.086, False),  # Floating/lower costal arch
    ]
    for z_off, rx, ry, joins_sternum in rib_specs:
        for sgn in (-1.0, 1.0):
            r_pts = []
            n_rp = 9
            max_ang = math.radians(170.0 if joins_sternum else 132.0)
            for k in range(n_rp):
                u = k / float(n_rp - 1)
                ang = u * max_ang  # 0 = back spine (+Y), pi = front sternum (-Y)
                px = chest_c.x + sgn * math.sin(ang) * rx
                py = chest_c.y - 0.012 + math.cos(ang) * ry
                # Ribs slope downward slightly toward the front!
                pz = chest_c.z + z_off - 0.022 * math.sin(u * math.pi * 0.65)
                r_pts.append(Vector((px, py, pz)))
            loft_tube(bm_rib, r_pts, [0.0095] * n_rp, segs=6, aspect_x=0.72, aspect_y=1.28, up_hint=Vector((0, 0, 1)))

    # Curved S-shaped Clavicles (collarbones)
    for sgn, sh_p in ((1.0, sh_l), (-1.0, sh_r)):
        c_pts = [
            chest_c + Vector((sgn * 0.016, -0.090, 0.118)),
            chest_c + Vector((sgn * 0.088, -0.082, 0.122)),
            sh_p + Vector((0.0, -0.010, 0.018)),
        ]
        loft_tube(bm_rib, c_pts, [0.012, 0.010, 0.013], segs=7)

    # Triangular Scapulae (shoulder blades) on upper back
    for sgn, sh_p in ((1.0, sh_l), (-1.0, sh_r)):
        v0 = bm_rib.verts.new(sh_p + Vector((-sgn * 0.015, 0.040,  0.010)))
        v1 = bm_rib.verts.new(chest_c + Vector((sgn * 0.048, 0.088,  0.095)))
        v2 = bm_rib.verts.new(chest_c + Vector((sgn * 0.056, 0.092, -0.035)))
        v3 = bm_rib.verts.new(sh_p + Vector((-sgn * 0.022, 0.055, -0.055)))
        bm_rib.faces.new((v0, v1, v2, v3) if sgn > 0 else (v3, v2, v1, v0))
    skel_objs.append(make_bmesh_obj("SkelRibcage", bm_rib, mat_bone, smooth=True))

    # Subtle recessed dark interior core inside ribcage so ribs pop crisply in silhouette!
    skel_objs.append(add_sphere_part(
        "SkelRibShadowCore", chest_c + Vector((0, 0.0, 0.01)), 0.088, mat_cavity,
        segs=10, rings=8, scale_vec=(1.02, 0.72, 1.12),
    ))

    # --- 5. ANATOMICAL PELVIS (Ilium Wings, Sacrum & Hip Sockets) ---
    bm_pel = bmesh.new()
    # Sacrum central wedge
    loft_tube(
        bm_pel,
        [pelvis_c + Vector((0, 0.042, 0.052)), pelvis_c + Vector((0, 0.048, -0.022)), pelvis_c + Vector((0, 0.032, -0.068))],
        [0.046, 0.036, 0.016], segs=8, aspect_x=1.35, aspect_y=0.55,
    )
    # Flared left & right iliac crests wrapping down to pubic symphysis
    for sgn, hp in ((1.0, hip_l), (-1.0, hip_r)):
        il_pts = [
            pelvis_c + Vector((sgn * 0.035, 0.042,  0.048)),
            pelvis_c + Vector((sgn * 0.118, 0.028,  0.062)),
            pelvis_c + Vector((sgn * 0.132, -0.028, 0.038)),
            hp + Vector((sgn * 0.008, -0.012, 0.002)),
            pelvis_c + Vector((sgn * 0.028, -0.048, -0.055)),
        ]
        loft_tube(bm_pel, il_pts, [0.020, 0.034, 0.028, 0.026, 0.018], segs=8, aspect_x=0.85, aspect_y=1.15)
    # Pubic bridge
    loft_tube(
        bm_pel,
        [pelvis_c + Vector((-0.032, -0.048, -0.055)), pelvis_c + Vector((0.032, -0.048, -0.055))],
        [0.018, 0.018], segs=7,
    )
    skel_objs.append(make_bmesh_obj("SkelPelvis", bm_pel, mat_bone, smooth=True))

    # --- 6. LIMB BONES: HUMERUS, PAIRED RADIUS/ULNA, FEMURS, PATELLAE, PAIRED TIBIA/FIBULA & BONY FEET ---
    bm_lm = bmesh.new()
    # Arms
    for sgn, sh, el, ha in ((1.0, sh_l, elbow_l, hand_l), (-1.0, sh_r, elbow_r, hand_r)):
        _add_long_bone(bm_lm, sh, el, 0.0175, 0.030, 0.025, segs=8)
        # Paired radius + ulna separated slightly so twin forearm bones read clearly!
        f_ax = (ha - el).normalized()
        f_sep = f_ax.cross(Vector((0, 0, 1))).normalized() * 0.011
        _add_long_bone(bm_lm, el + f_sep, ha + f_sep * 0.85, 0.0115, 0.017, 0.016, segs=7)
        _add_long_bone(bm_lm, el - f_sep, ha - f_sep * 0.85, 0.0105, 0.018, 0.014, segs=7)

    # Legs (femurs + paired tibia/fibula + bony feet!)
    for sgn, hp, kn, an in ((1.0, hip_l, knee_l, ankle_l), (-1.0, hip_r, knee_r, ankle_r)):
        # Femoral neck into hip socket
        _add_long_bone(bm_lm, hp + Vector((-sgn * 0.024, 0, 0.008)), hp + Vector((sgn * 0.015, 0, -0.012)), 0.016, 0.026, 0.024, segs=8)
        # Femur shaft
        _add_long_bone(bm_lm, hp + Vector((sgn * 0.012, 0, -0.012)), kn, 0.0225, 0.032, 0.034, segs=9)
        # Tibia (main shin bone) + slender outer Fibula
        t_ax = (an - kn).normalized()
        lat = Vector((sgn, 0.0, 0.0))
        _add_long_bone(bm_lm, kn - lat * 0.004, an - lat * 0.004, 0.0185, 0.031, 0.025, segs=8)
        _add_long_bone(bm_lm, kn + lat * 0.022 + Vector((0, 0.008, -0.022)), an + lat * 0.020 + Vector((0, 0.006, 0.005)), 0.0085, 0.013, 0.013, segs=6)

        # Articulated Bony Foot (heel calcaneus + tarsals + 4 splayed metatarsals/toes planted flat on base!)
        fw = Vector((sgn * 0.16, -0.98, 0.0)).normalized()
        rt = Vector((fw.y, -fw.x, 0.0)).normalized()
        heel = Vector((an.x, an.y, z0 + 0.024)) - fw * 0.038
        midf = Vector((an.x, an.y, z0 + 0.028)) + fw * 0.028
        loft_tube(bm_lm, [heel, an + Vector((0, 0, -0.016)), midf], [0.022, 0.024, 0.026], segs=8)
        for ti, loff in enumerate((-0.026, -0.009, 0.009, 0.026)):
            m0 = midf + rt * (loff * 0.72)
            m1 = Vector((an.x, an.y, z0 + 0.016)) + fw * (0.095 - abs(loff) * 0.4) + rt * loff
            m2 = Vector((an.x, an.y, z0 + 0.010)) + fw * (0.128 - abs(loff) * 0.5) + rt * (loff * 1.05)
            loft_tube(bm_lm, [m0, m1, m2], [0.0105, 0.0092, 0.0072], segs=5)

    skel_objs.append(make_bmesh_obj("SkelLimbs", bm_lm, mat_bone, smooth=True))

    # Sculpted Patellae (kneecaps)
    for lbl, kn in (("L", knee_l), ("R", knee_r)):
        skel_objs.append(add_sphere_part(
            f"SkelPatella_{lbl}", kn + Vector((0.0, -0.034, 0.004)), 0.023, mat_bone,
            segs=10, rings=8, scale_vec=(1.0, 0.62, 1.15),
        ))

    # --- 7. RUSTED IRON ROMAN MINING PICKAXE GRIPPED SOLIDLY ACROSS BOTH BONY HANDS! ---
    shaft_dir = (hand_r - hand_l).normalized()
    # Haft extends from well below hand_l up past hand_r to the heavy pickaxe head!
    p_butt = hand_l - shaft_dir * 0.28
    p_head = hand_r + shaft_dir * 0.29

    # Align pick blade axis forward/down-right for dramatic tabletop silhouette!
    ref_fwd = Vector((-0.25, -0.92, -0.25)).normalized()
    blade_ax = (ref_fwd - shaft_dir * ref_fwd.dot(shaft_dir)).normalized()
    side_ax  = shaft_dir.cross(blade_ax).normalized()
    pk_rot   = Matrix((blade_ax, side_ax, shaft_dir)).transposed()

    # Rough-hewn oak pickaxe haft
    bm_pk_h = bmesh.new()
    h_pts = [p_butt.lerp(p_head + shaft_dir * 0.045, i / 9.0) for i in range(10)]
    h_rads = [0.0165 + 0.002 * math.sin(i * 1.3) for i in range(10)]
    loft_tube(bm_pk_h, h_pts, h_rads, segs=9, aspect_x=1.18, aspect_y=0.88, up_hint=blade_ax)
    skel_objs.append(make_bmesh_obj("SkelPickHaft", bm_pk_h, mat_wood, smooth=True))

    # Iron socket head + forged Roman mining pick spike (+blade_ax) + broad mattock adze (-blade_ax)!
    skel_objs.append(add_faceted_box(
        "SkelPickSocket", p_head, (0.068, 0.056, 0.072), pk_rot, mat_rust, bevel=0.005,
    ))
    bm_pk_m = bmesh.new()
    # Long curved square-section pick spike
    sp_pts = []
    sp_rads = []
    for k in range(8):
        u = k / 7.0
        # Slight predatory downward curve toward the ground/foe
        sp_pts.append(p_head + blade_ax * (0.025 + u * 0.305) - shaft_dir * (0.055 * (u ** 1.75)))
        sp_rads.append(0.024 * (1.0 - 0.88 * (u ** 1.15)))
    loft_tube(bm_pk_m, sp_pts, sp_rads, segs=4, up_hint=shaft_dir)

    # Opposite Roman mattock / chisel blade (flared broad flat tip)
    ad_pts = []
    ad_rads = []
    for k in range(7):
        u = k / 6.0
        ad_pts.append(p_head - blade_ax * (0.025 + u * 0.210) - shaft_dir * (0.032 * (u ** 1.65)))
        ad_rads.append(0.022 * (1.0 - 0.15 * u))
    loft_tube(bm_pk_m, ad_pts, ad_rads, segs=4, aspect_x=0.38, aspect_y=1.85, up_hint=shaft_dir)
    skel_objs.append(make_bmesh_obj("SkelPickHeadMetal", bm_pk_m, mat_rust, smooth=False))
    # Brighter worn iron wear edge on pick tip
    skel_objs.append(add_faceted_box(
        "SkelPickCollarRing", p_head - shaft_dir * 0.044, (0.046, 0.044, 0.020), pk_rot, mat_iron, bevel=0.003,
    ))

    # Articulated Skeletal Gripping Hands Wrapping Solidly Around the Pickaxe Haft!
    bm_hd = bmesh.new()
    for lbl, hc, el in (("L", hand_l, elbow_l), ("R", hand_r, elbow_r)):
        # Wrist carpal block & metacarpal palm back
        wrist_d = (el - hc).normalized()
        out_d = (wrist_d.cross(shaft_dir)).normalized()
        if out_d.y > 0.0:
            out_d = -out_d
        palm_b = hc + wrist_d * 0.026 + out_d * 0.012
        loft_tube(bm_hd, [hc + wrist_d * 0.042, palm_b], [0.022, 0.028], segs=7, aspect_x=1.25, aspect_y=0.65)
        # 4 Bony curled fingers wrapping tightly around the pickaxe shaft!
        for fi in range(4):
            off_s = (fi - 1.5) * 0.016
            base_f = hc + shaft_dir * off_s
            f_pts = []
            for k in range(5):
                ang = math.radians(-55.0 + k * 58.0)
                f_pts.append(base_f + (out_d * math.cos(ang) + wrist_d * math.sin(ang)) * 0.026)
            loft_tube(bm_hd, f_pts, [0.0085, 0.0080, 0.0074, 0.0068, 0.0058], segs=5)
        # Opposing bony thumb locking over the front
        t_base = hc + shaft_dir * 0.028 + wrist_d * 0.022
        loft_tube(bm_hd, [t_base, hc + shaft_dir * 0.018 - out_d * 0.022, hc + shaft_dir * 0.002 - out_d * 0.024], [0.0095, 0.0082, 0.0065], segs=5)
    skel_objs.append(make_bmesh_obj("SkelHands", bm_hd, mat_bone, smooth=True))

    # --- 8. WEATHERED MEDIEVAL MINER'S TATTERED LEATHER VEST/APRON, BELT, COIL OF ROPE & POUCH ---
    # 8a. Tattered Leather Miner's Apron draped over lower ribs, pelvis & upper thighs (leaving upper ribs & bones exposed!)
    bm_ap = bmesh.new()
    u_a, v_a = 14, 12
    ap_grid = []
    z_top_ap = chest_c.z + 0.020
    z_bot_ap = z0 + 0.475
    for iv in range(v_a + 1):
        tv = iv / float(v_a)
        row = []
        z_cur = z_top_ap + (z_bot_ap - z_top_ap) * tv
        hw_ap = 0.132 + 0.068 * (tv ** 1.15)
        for iu in range(u_a + 1):
            tu = (iu / float(u_a)) * 2.0 - 1.0  # -1..+1 across front
            ang = tu * math.radians(78.0)
            ca, sa = math.cos(ang), math.sin(ang)
            # Jagged torn bottom edge!
            tatter = -0.048 * abs(math.sin(tu * 6.8 + 0.4)) * (tv ** 2.2)
            fold = 0.011 * math.sin(tu * math.pi * 2.5 + tv * 1.4) * tv
            rx_a = hw_ap * 1.02
            ry_a = 0.128 + 0.056 * (tv ** 1.1)
            px = sa * rx_a
            py = -ca * (ry_a + fold) + 0.012
            row.append(bm_ap.verts.new(Vector((px, py, z_cur + tatter))))
        ap_grid.append(row)
    for iv in range(v_a):
        for iu in range(u_a):
            bm_ap.faces.new((ap_grid[iv][iu], ap_grid[iv][iu + 1], ap_grid[iv + 1][iu + 1], ap_grid[iv + 1][iu]))
    apron_obj = make_bmesh_obj("SkelMinerApron", bm_ap, mat_leather, smooth=True)
    enforce_body_clearance(apron_obj, skel_objs, min_gap=0.012, push_bias=Vector((0, -1, 0)), smooth_iters=2)
    solidify_and_apply(apron_obj, 0.010, offset=1.0, smooth=True)
    skel_objs.append(apron_obj)

    # Diagonal leather shoulder suspender strap over right shoulder + rusty iron buckle
    bm_st = bmesh.new()
    st_pts = [
        Vector((-0.095, -0.132, z_top_ap - 0.010)),
        Vector((-0.115, -0.115, chest_c.z + 0.105)),
        Vector((-0.125, -0.015, chest_c.z + 0.148)),
        Vector((-0.115,  0.105, chest_c.z + 0.085)),
        Vector((-0.095,  0.112, pelvis_c.z + 0.055)),
    ]
    loft_tube(bm_st, st_pts, [0.018] * len(st_pts), segs=6, aspect_x=1.45, aspect_y=0.38, up_hint=Vector((1, 0, 0)))
    skel_objs.append(make_bmesh_obj("SkelMinerShoulderStrap", bm_st, mat_leather_d, smooth=True))
    skel_objs.append(add_faceted_box(
        "SkelShoulderBuckle", Vector((-0.105, -0.135, chest_c.z + 0.045)),
        (0.036, 0.018, 0.034), rot_deg(8, 0, -14), mat_iron, bevel=0.003,
    ))

    # Ragged leather miner's waist belt cinching cleanly OUTSIDE the front apron & snug behind the pelvis!
    bm_blt = bmesh.new()
    segs_b = 28
    b_rings = []
    for rz_off in (-0.024, 0.0, 0.024):
        ring = []
        for k in range(segs_b):
            a = 2.0 * math.pi * k / segs_b
            ca, sa = math.cos(a), math.sin(a)
            # Front (-Y, sa<0) clears the leather apron cleanly; back (+Y, sa>0) hugs the sacrum/pelvis snugly!
            ry_eff = 0.168 if sa < 0 else 0.088
            ring.append(bm_blt.verts.new(Vector((ca * 0.168, pelvis_c.y - 0.004 + sa * ry_eff, pelvis_c.z + 0.044 + rz_off))))
        b_rings.append(ring)
    for ri in range(2):
        for k in range(segs_b):
            nk = (k + 1) % segs_b
            bm_blt.faces.new((b_rings[ri][k], b_rings[ri][nk], b_rings[ri + 1][nk], b_rings[ri + 1][k]))
    belt_o = make_bmesh_obj("SkelMinerBelt", bm_blt, mat_leather_d, smooth=True)
    solidify_and_apply(belt_o, 0.011, offset=1.0, smooth=True)
    skel_objs.append(belt_o)

    skel_objs.append(add_faceted_box(
        "SkelMinerBeltBuckle", Vector((0.0, pelvis_c.y - 0.180, pelvis_c.z + 0.044)),
        (0.052, 0.022, 0.050), None, mat_iron, bevel=0.004,
    ))
    # Leather mining pouch on right hip
    skel_objs.append(add_faceted_box(
        "SkelMinerPouch", Vector((-0.168, pelvis_c.y + 0.002, pelvis_c.z - 0.010)),
        (0.048, 0.042, 0.072), rot_deg(0, 0, 78), mat_leather, bevel=0.006,
    ))
    # Coiled hemp mining rope hanging cleanly at left hip!
    bm_rp = bmesh.new()
    rope_c = Vector((0.174, pelvis_c.y + 0.002, pelvis_c.z - 0.055))
    for ci in range(3):
        c_pts = []
        for k in range(19):
            a = 2.0 * math.pi * (k % 18) / 18.0
            c_pts.append(rope_c + Vector((ci * 0.012, math.cos(a) * 0.056, math.sin(a) * 0.078)))
        loft_tube(bm_rp, c_pts, [0.0105] * len(c_pts), segs=6, cap_start=False, cap_end=False)
    skel_objs.append(make_bmesh_obj("SkelMinerRopeCoil", bm_rp, mat_rope, smooth=True))

    seat_objs_on_base(skel_objs, base_top_z, sink=0.003)
    all_objs = skel_objs + base_objs

    export_and_verify_mini(
        "enemy_skeletal_miner",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ===========================================================================
# 4. BLACK HEARTH CULTIST / ACOLYTE (`enemy_coven_acolyte`)
# ===========================================================================

def _build_acolyte_sickle(hf, hs, mat_steel, mat_crimson, mat_bronze, mat_leather):
    """Build a wicked curved sacrificial athame / ritual sickle gripped cleanly in hand.R."""
    g_center = hf["grip_center"]
    z_ax = (hf["grip_axis"] - hf["finger_dir"] * 0.16).normalized()
    x_raw = hf["finger_dir"] - z_ax * hf["finger_dir"].dot(z_ax)
    x_ax = x_raw.normalized() if x_raw.length > 1e-4 else Vector((0, -1, 0))
    y_ax = z_ax.cross(x_ax).normalized()
    s_rot = Matrix((x_ax, y_ax, z_ax)).transposed()

    def _w(lx, ly, lz):
        return g_center + s_rot @ Vector((lx, ly, lz))

    objs = []
    # Wrapped dark leather hilt + bronze pommel & horned crescent crossguard
    bm_h = bmesh.new()
    h_pts = [_w(0, 0, -0.092 * hs + 0.180 * hs * (i / 8.0)) for i in range(9)]
    h_rads = [(0.0145 + 0.002 * math.sin(i * math.pi)) * hs for i in range(9)]
    loft_tube(bm_h, h_pts, h_rads, segs=10, aspect_x=1.18, aspect_y=0.88, up_hint=x_ax)
    objs.append(make_bmesh_obj("AcolyteSickleGrip", bm_h, mat_leather, smooth=True))

    objs.append(add_sphere_part("AcolyteSicklePommel", _w(0, 0, -0.106 * hs), 0.022 * hs, mat_bronze, segs=10, rings=8))
    bm_gd = bmesh.new()
    gd_pts = [
        _w(-0.072 * hs, 0.0, 0.118 * hs),
        _w(-0.036 * hs, 0.0, 0.096 * hs),
        _w( 0.000,      0.0, 0.088 * hs),
        _w( 0.036 * hs, 0.0, 0.096 * hs),
        _w( 0.072 * hs, 0.0, 0.118 * hs),
    ]
    loft_tube(bm_gd, gd_pts, [0.0065 * hs, 0.012 * hs, 0.016 * hs, 0.012 * hs, 0.0065 * hs], segs=8)
    objs.append(make_bmesh_obj("AcolyteSickleGuard", bm_gd, mat_bronze, smooth=True))

    # Wicked Hooked Ritual Sickle Blade (sweeping sharply forward in a dark crescent!)
    bm_bl = bmesh.new()
    n_st = 14
    rings_bl = []
    for i in range(n_st + 1):
        u = i / float(n_st)
        # Crescent sweep up (+z) and hooking sharply forward (+x)!
        ang = u * math.radians(128.0)
        cx = (1.0 - math.cos(ang)) * 0.185 * hs
        cz = 0.095 * hs + math.sin(ang) * 0.215 * hs + u * 0.045 * hs
        # Blade width tapers from wide belly to razor hooked point
        w_in  = (0.028 * hs) * (1.0 - 0.88 * (u ** 1.4))
        w_out = (0.022 * hs) * (1.0 - 0.88 * (u ** 1.4))
        ht    = (0.0085 * hs) * (1.0 - 0.78 * (u ** 1.2))
        # Radial normal perpendicular to crescent tangent
        tan = Vector((math.sin(ang) * 0.185, 0.0, math.cos(ang) * 0.215 + 0.045)).normalized()
        rad = Vector((tan.z, 0.0, -tan.x)).normalized()
        p_c = Vector((cx, 0.0, cz))
        p_out = p_c - rad * w_out  # outer spine
        p_in  = p_c + rad * w_in   # razor inner cutting edge
        rings_bl.append([
            bm_bl.verts.new(_w(p_out.x,  ht * 0.55, p_out.z)),
            bm_bl.verts.new(_w(p_c.x,    ht,        p_c.z)),
            bm_bl.verts.new(_w(p_in.x,   0.0012 * hs, p_in.z)),
            bm_bl.verts.new(_w(p_c.x,   -ht,        p_c.z)),
            bm_bl.verts.new(_w(p_out.x, -ht * 0.55, p_out.z)),
        ])
    for i in range(n_st):
        ra, rb = rings_bl[i], rings_bl[i + 1]
        for k in range(5):
            nk = (k + 1) % 5
            bm_bl.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bl.faces.new(list(reversed(rings_bl[0])))
    bm_bl.faces.new(rings_bl[-1])
    objs.append(_finish_solid("AcolyteSickleBlade", bm_bl, mat_steel, smooth=False))

    # Subtle crimson occult rune accent collar at blade root
    objs.append(add_faceted_cylinder(
        "AcolyteSickleCollar", _w(0, 0, 0.095 * hs),
        0.019 * hs, 0.017 * hs, 0.018 * hs, s_rot, mat_crimson, segs=10, bevel=0.002, smooth=True,
    ))
    return objs


def _build_acolyte_censer_lantern(hand_grip, mat_iron, mat_bronze, mat_glow):
    """Build a hanging dark-iron occult ritual censer/lantern glowing with eerie violet-ember light!"""
    objs = []
    # Top iron grip ring locked cleanly inside hand.L
    bm_ring = bmesh.new()
    _add_chain_link(bm_ring, hand_grip, Vector((0, 0, -1)), Vector((1, 0, 0)), length=0.036, width=0.022, wire_r=0.0038)
    objs.append(make_bmesh_obj("AcolyteCenserRing", bm_ring, mat_iron, smooth=True))

    # Lantern body suspended cleanly below & slightly outward from hand.L
    lan_top = hand_grip + Vector((0.025, -0.018, -0.185))
    lan_c   = lan_top - Vector((0.0, 0.0, 0.095))

    # 3 Iron Suspension Chains from hand ring down to lantern crown
    for ci, ang_d in enumerate((30.0, 150.0, 270.0)):
        ang = math.radians(ang_d)
        p0 = hand_grip + Vector((0, 0, -0.016))
        p2 = lan_top + Vector((math.cos(ang) * 0.044, math.sin(ang) * 0.044, -0.018))
        p1 = p0.lerp(p2, 0.5) + Vector((math.cos(ang) * 0.008, math.sin(ang) * 0.008, -0.004))
        ch = _build_chain_along_pts(f"AcolyteCenserChain_{ci}", [p0, p1, p2], mat_iron, link_len=0.018, link_w=0.010, wire_r=0.0023)
        if ch:
            objs.append(ch)

    # Dark-Iron Gothic Cage Lantern Housing
    # Top spire cap & tiered gothic roof
    objs.append(add_faceted_cylinder(
        "AcolyteLanternFinial", lan_top + Vector((0, 0, 0.018)), 0.014, 0.003, 0.038, None, mat_bronze, segs=6, bevel=0.001, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "AcolyteLanternRoof", lan_top - Vector((0, 0, 0.020)), 0.068, 0.022, 0.046, None, mat_iron, segs=6, bevel=0.003, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "AcolyteLanternUpperRim", lan_c + Vector((0, 0, 0.052)), 0.064, 0.064, 0.014, None, mat_bronze, segs=6, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "AcolyteLanternLowerRim", lan_c - Vector((0, 0, 0.056)), 0.058, 0.058, 0.014, None, mat_bronze, segs=6, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "AcolyteLanternBase", lan_c - Vector((0, 0, 0.082)), 0.022, 0.054, 0.042, None, mat_iron, segs=6, bevel=0.003, smooth=False,
    ))
    objs.append(add_sphere_part("AcolyteLanternDrop", lan_c - Vector((0, 0, 0.112)), 0.014, mat_bronze, segs=8, rings=6))

    # 6 Forged Dark-Iron Cage Corner Pillars framing the glowing core
    bm_bars = bmesh.new()
    for bi in range(6):
        a = 2.0 * math.pi * bi / 6.0
        ca, sa = math.cos(a), math.sin(a)
        p_t = lan_c + Vector((ca * 0.058, sa * 0.058,  0.052))
        p_m = lan_c + Vector((ca * 0.064, sa * 0.064,  0.000))
        p_b = lan_c + Vector((ca * 0.054, sa * 0.054, -0.056))
        loft_tube(bm_bars, [p_t, p_m, p_b], [0.0075, 0.0085, 0.0075], segs=6)
    objs.append(make_bmesh_obj("AcolyteLanternBars", bm_bars, mat_iron, smooth=False))

    # Eerie Glowing Violet-Ember Ritual Core inside the dark iron cage!
    objs.append(add_sphere_part(
        "AcolyteLanternVioletCore", lan_c, 0.044, mat_glow,
        segs=14, rings=10, scale_vec=(0.94, 0.94, 1.18),
    ))
    return objs


def build_enemy_coven_acolyte():
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.00,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.65},
    )
    hs = hero.total_scale
    hb = hero.get_head_bounds()

    # 1. Pale Shadowed Cultist Face + Dark Charcoal Robes & Gloves UV Paint
    c_robe    = hex_rgb01("#221d22")
    c_crimson = hex_rgb01("#5e1d26")
    c_skin    = hex_rgb01("#c9bfb8")
    c_skin_s  = hex_rgb01("#6c6268")
    c_shadow  = hex_rgb01("#1a151c")

    def paint_acolyte(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_robe
        ax = np.abs(X)

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [20, 21, 11, 12])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))

        weave = 0.5 + 0.5 * np.sin(X * 195.0 + Z * 115.0) * np.cos(Z * 190.0)
        rgb[is_arms] = c_robe * (0.88 + 0.16 * weave[is_arms, None])
        # Crimson cuff accent on forearms
        cuff_m = is_arms & (Z > 0.89) & (Z < 0.94)
        rgb[cuff_m] = c_crimson

        # Pale bony cultist hands emerging from dark sleeves
        rgb[is_hands] = np.where((NY[is_hands] > 0.15)[..., None], c_skin * 0.72 + c_skin_s * 0.28, c_skin)

        # Pale shadowed face under deep pointed hood
        neck_m = (Z > 1.37) & (Z < 1.465) & (ax < 0.080)
        rgb[neck_m] = c_shadow
        rgb[is_head] = np.where((NY[is_head] > 0.05)[..., None], c_skin * 0.65 + c_skin_s * 0.35, c_skin)
        front_f = is_head & (Y < -0.032)
        # Deep ominous recessed eye-socket shadow + upper hood shadow across forehead
        hood_sh = front_f & (Z > 1.575)
        rgb[hood_sh] = rgb[hood_sh] * 0.38 + c_shadow * 0.62
        eye_sh = front_f & (Z > 1.540) & (Z < 1.585) & (ax > 0.008) & (ax < 0.058)
        rgb[eye_sh] = rgb[eye_sh] * 0.30 + c_shadow * 0.70
        scalp = is_head & ((Z > 1.595) | (Y > -0.015))
        rgb[scalp] = c_shadow
        return rgb

    hero.paint_body_uv_texture(
        "enemy_coven_acolyte", paint_acolyte, res=1024,
        roughness=0.85, metallic=0.0, coat=0.0, mobile_mat_type=0,
    )
    hero.paint_eyeballs(sclera_hex="#d4ced8", iris_hex="#6e3a88", pupil_hex="#0e0a12")

    # 2. Dark Charcoal & Crimson Ritual PBR Materials
    mat_charcoal   = make_pbr_mat("AcolyteCharcoal",   "#221d22", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_charcoal_l = make_pbr_mat("AcolyteCharcoalL",  "#322b33", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_crimson    = make_pbr_mat("AcolyteCrimson",    "#5e1d26", metallic=0.00, roughness=0.85, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_crimson_d  = make_pbr_mat("AcolyteCrimsonD",   "#42131a", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_rope       = make_pbr_mat("AcolyteRope",       "#362e29", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_boot       = make_pbr_mat("AcolyteBoot",       "#241d1c", metallic=0.02, roughness=0.82, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_iron       = make_pbr_mat("AcolyteIron",       "#494c52", metallic=0.84, roughness=0.40, coat=0.04, mobile_mat_type=1)
    mat_steel      = make_pbr_mat("AcolyteSteel",      "#7a808a", metallic=0.86, roughness=0.32, coat=0.06, mobile_mat_type=1)
    mat_bronze     = make_pbr_mat("AcolyteBronze",     "#a58046", metallic=0.84, roughness=0.34, coat=0.06, mobile_mat_type=1)
    mat_leather    = make_pbr_mat("AcolyteLeather",    "#34231c", metallic=0.02, roughness=0.78, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_violet_glow = make_pbr_mat("AcolyteVioletEmber", "#b84dff", metallic=0.00, roughness=0.18, emission_hex="#b84dff", emission_strength=4.8, mobile_mat_type=3)

    # 3. Simple Dark Leather Boots + Layered Ritual Robe Torso & Flared Occult Sleeves
    hero.build_fitted_boots("AcolyteBoots", mat_boot, top_z=0.32, cuff_flare=0.008, sole_mat=mat_charcoal)

    hero.extract_shell(
        "AcolyteRobeTorso",
        lambda rx, ry, rz, fs: (0.945 <= rz <= 1.405) and (fs in (1, 18, 19)) and (abs(rx) < 0.178),
        mat_charcoal, offset=0.009, thickness=0.011, smooth_iters=3,
    )
    hero.extract_shell(
        "AcolyteSleeves",
        lambda rx, ry, rz, fs: (fs in (20, 21, 11, 12)) and (0.915 <= rz <= 1.32),
        mat_charcoal, offset=0.008, thickness=0.010, cuff_z_band=(0.915, 0.995), cuff_flare=0.028, smooth_iters=3,
    )
    # Crimson sleeve cuff trim bands
    hero.extract_shell(
        "AcolyteSleeveCuffs",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.915 <= rz <= 0.955),
        mat_crimson, offset=0.024, thickness=0.007, smooth_iters=2,
    )

    # 4. Creepy Hammered Dark-Iron Occult Lower Half-Mask (leaving eerie shadowed eyes visible!) + Pointed Hood!
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    eye_z = hb["eye_z"]

    bm_mk = bmesh.new()
    u_m, v_m = 16, 8
    m_grid = []
    z_m_top = eye_z - 0.025 * hs
    z_m_bot = hb["min_z"] + 0.006 * hs
    for iv in range(v_m + 1):
        tv = iv / float(v_m)
        row = []
        for iu in range(u_m + 1):
            tu = (iu / float(u_m)) * 2.0 - 1.0
            ang = tu * math.radians(82.0)
            ca, sa = math.cos(ang), math.sin(ang)
            taper = 1.0 - 0.28 * (tv ** 1.15)
            prow = (1.0 - abs(tu)) * 0.022 * hs * (1.0 - 0.35 * tv)
            # Subtle nasal peak rising gently between the eyes while keeping eyes completely unobstructed!
            nasal_peak = 0.010 * hs * max(0.0, 1.0 - abs(tu) * 3.5) * (1.0 - tv)
            px = hc.x + sa * (hw * 1.02 * taper)
            py = hc.y - ca * (hd * 1.00 * (1.0 - 0.14 * tv)) - prow
            pz = z_m_top + nasal_peak + (z_m_bot - z_m_top) * tv - (1.0 - abs(tu)) * 0.014 * hs * tv
            row.append(bm_mk.verts.new(Vector((px, py, pz))))
        m_grid.append(row)
    for iv in range(v_m):
        for iu in range(u_m):
            bm_mk.faces.new((m_grid[iv][iu], m_grid[iv][iu + 1], m_grid[iv + 1][iu + 1], m_grid[iv + 1][iu]))
    mask_o = make_bmesh_obj("AcolyteIronHalfMask", bm_mk, mat_iron, smooth=False)
    solidify_and_apply(mask_o, 0.0075 * hs, offset=1.0, smooth=False)
    hero.attach_rigid_to_bone(mask_o, "head")

    for sgn in (-1.0, 1.0):
        hero.attach_rigid_to_bone(
            add_sphere_part(
                f"AcolyteMaskRivet_{int(sgn)}",
                Vector((hc.x + sgn * hw * 0.72, hc.y - hd * 0.78, eye_z - 0.044 * hs)),
                0.0062 * hs, mat_bronze, segs=7, rings=5,
            ),
            "head",
        )

    # Fitted Pointed Ritual Hood casting deep shadow over pale shadowed eyes & iron half-mask!
    hood = _build_fitted_medieval_hood("AcolytePointedHood", hb, hs, mat_charcoal, pointed=True, depth_fwd=0.048, peak_back=0.118)
    hero.attach_rigid_to_bone(hood, "head")

    # Crimson Ritual Shoulder Mantle / Stole sitting cleanly OUTSIDE charcoal torso (ZERO clipping!)
    nk_h, nk_t, _ = hero.get_bone_rest_info("neck")
    bm_mn = bmesh.new()
    u_n, v_n = 28, 10
    n_grid = []
    for iv in range(v_n + 1):
        tv = iv / float(v_n)
        row = []
        for iu in range(u_n):
            a = 2.0 * math.pi * iu / u_n
            ca, sa = math.cos(a), math.sin(a)
            front_w = max(0.0, -sa)
            rx = (0.094 + 0.162 * (tv ** 0.78)) * hs
            ry = (0.094 + 0.114 * (tv ** 0.78)) * hs
            fold = 0.007 * hs * math.sin(a * 7.0 + tv * 1.8) * tv
            v_drop = -0.072 * hs * (front_w ** 2.0 + max(0.0, sa) ** 2.0) * (tv ** 1.3)
            z_cur = (nk_t.z - 0.020 * hs) - tv * 0.145 * hs + v_drop
            row.append(bm_mn.verts.new(Vector((ca * (rx + fold), 0.004 * hs + sa * (ry + fold), z_cur))))
        n_grid.append(row)
    for iv in range(v_n):
        ra, rb = n_grid[iv], n_grid[iv + 1]
        for iu in range(u_n):
            niu = (iu + 1) % u_n
            bm_mn.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    mantle_o = make_bmesh_obj("AcolyteCrimsonMantle", bm_mn, mat_crimson, smooth=True)
    solidify_and_apply(mantle_o, 0.009 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(mantle_o, "chest")

    # 5. Bronze Occult Sigil Amulet (hanging cleanly IN FRONT of crimson mantle & robe!)
    am_c = Vector((0.0, -0.195 * hs, 1.185 * hs))
    bm_am = bmesh.new()
    r_pts = [am_c + Vector((math.cos(2 * math.pi * k / 16) * 0.044 * hs, -0.004 * hs, math.sin(2 * math.pi * k / 16) * 0.044 * hs)) for k in range(17)]
    loft_tube(bm_am, r_pts, [0.0068 * hs] * len(r_pts), segs=6, cap_start=False, cap_end=False)
    t_pts = [
        am_c + Vector((-0.036 * hs, -0.007 * hs,  0.022 * hs)),
        am_c + Vector(( 0.036 * hs, -0.007 * hs,  0.022 * hs)),
        am_c + Vector(( 0.000,      -0.007 * hs, -0.040 * hs)),
        am_c + Vector((-0.036 * hs, -0.007 * hs,  0.022 * hs)),
    ]
    loft_tube(bm_am, t_pts, [0.0052 * hs] * 4, segs=6, cap_start=False, cap_end=False)
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_am,
            [
                am_c + Vector((sgn * 0.022 * hs, 0.002 * hs, 0.038 * hs)),
                Vector((sgn * 0.048 * hs, -0.188 * hs, 1.275 * hs)),
                Vector((sgn * 0.066 * hs, -0.136 * hs, 1.355 * hs)),
            ],
            [0.0046 * hs, 0.0046 * hs, 0.0046 * hs], segs=5,
        )
    am_obj = make_bmesh_obj("AcolyteBronzeSigil", bm_am, mat_bronze, smooth=True)
    hero.attach_rigid_to_bone(am_obj, "chest")
    hero.attach_rigid_to_bone(
        add_sphere_part("AcolyteSigilCore", am_c + Vector((0, -0.008 * hs, 0.0)), 0.011 * hs, mat_violet_glow, segs=8, rings=6),
        "chest",
    )

    # 6. Curved Sacrificial Athame / Ritual Sickle Gripped in `hand.R`!
    hf_r = hero.get_hand_frame("R")
    for so in _build_acolyte_sickle(hf_r, hs, mat_steel, mat_crimson, mat_bronze, mat_leather):
        hero.attach_rigid_to_bone(so, "hand.R")

    # 7. Sinister Occult Ritual Pose (right sickle raised menacingly, left arm extended holding glowing censer!)
    pose_angles = {
        "pelvis":     ( 2, -10, 0),
        "spine":      ( 4,  -6, 0),
        "chest":      ( 5,  -8, 0),
        "neck":       ( 4,  10, 0),
        "head":       ( 8,  14, 0),
        "clavicle.L": ( 0,   0, 4),
        "clavicle.R": (-2,   0, -4),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.145 * hs, -0.065 * hs, 0.070 * hs),
            "pole":   ( 0.180 * hs, -0.520 * hs, 0.450 * hs),
        },
        "leg.R": {
            "target": (-0.150 * hs,  0.075 * hs, 0.070 * hs),
            "pole":   (-0.180 * hs, -0.450 * hs, 0.450 * hs),
        },
        "arm.L": {
            # Extended out & forward so the hanging glowing violet censer hangs cleanly clear of the robes!
            "target": ( 0.410 * hs, -0.285 * hs, 1.155 * hs),
            "pole":   ( 0.460 * hs,  0.140 * hs, 1.000 * hs),
            "twist":  -16.0,
            "hand_euler": (10.0, 0.0, -14.0),
        },
        "arm.R": {
            # Curved ritual sickle held up & across ready to strike/sacrifice!
            "target": (-0.315 * hs, -0.305 * hs, 1.245 * hs),
            "pole":   (-0.500 * hs,  0.100 * hs, 1.060 * hs),
            "twist":  18.0,
            "hand_euler": (-14.0, 12.0, 18.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.032 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -14.0, "R": 18.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("Acolyte", radius=0.44, height=0.090, style="crypt_bones", seed=54)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 8. Full Pleated Ragged Charcoal Robe Skirt (`build_medieval_robe_skirt(..., hem_tatter=0.04)`, ZERO leg clipping!)
    waist_z = bones["pelvis"]["tail"].z - 0.010
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    skirt_objs = build_medieval_robe_skirt(
        "AcolyteRobeSkirt",
        w_center,
        waist_z=waist_z,
        hem_z=base_top_z + 0.044,
        top_rx=w_rx + 0.012,
        top_ry=w_ry + 0.012,
        bot_rx=0.258,
        bot_ry=0.242,
        body_objs=[hero.body],
        mat=mat_charcoal,
        trim_mat=mat_crimson_d,
        pleats=12,
        pleat_amp=0.022,
        hem_tatter=0.04,
        seed=54,
    )
    for so in skirt_objs:
        hero.add_post_prop(so)

    # Crimson Central Ritual Tabard Panels (Front & Back) over the charcoal robe skirt!
    clearance_targets = [hero.body] + skirt_objs
    for pname, out_d, top_hw, bot_hw in (
        ("AcolyteCrimsonTabardF", pel_fwd,  0.072, 0.118),
        ("AcolyteCrimsonTabardB", pel_back, 0.082, 0.128),
    ):
        u_s, v_s = 10, 11
        bm_t = bmesh.new()
        grid = []
        drop_len = waist_z - (base_top_z + 0.095)
        start_out = math.hypot(out_d.x * (w_rx + 0.018), out_d.y * (w_ry + 0.018))
        for iv in range(v_s + 1):
            tv = iv / float(v_s)
            hw_t = top_hw + (bot_hw - top_hw) * (tv ** 1.1)
            row = []
            for iu in range(u_s + 1):
                tu = (iu / float(u_s)) * 2.0 - 1.0
                tatter = -0.024 * abs(math.sin(tu * 5.0 + 0.4)) * (tv ** 2.0)
                out_off = start_out + (0.255 - start_out) * (tv ** 1.12) + 0.012 * (1.0 - tu * tu)
                pt = Vector((w_center.x, w_center.y, waist_z - drop_len * tv + tatter)) + pel_side * (tu * hw_t) + out_d * out_off
                row.append(bm_t.verts.new(pt))
            grid.append(row)
        for iv in range(v_s):
            for iu in range(u_s):
                bm_t.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
        tab_o = make_bmesh_obj(pname, bm_t, mat_crimson, smooth=True)
        enforce_body_clearance(tab_o, clearance_targets, min_gap=0.009, push_bias=out_d, smooth_iters=3, pin_top_z=waist_z - 0.015)
        solidify_and_apply(tab_o, 0.007, offset=1.0, smooth=True)
        hero.add_post_prop(tab_o)

    # 9. Knotted Dark Rope Belt Wrapped Twice Around Waist + Hanging Knotted Rope Tassels!
    bm_rb = bmesh.new()
    rx_b, ry_b = w_rx + 0.028, w_ry + 0.028
    for wi, z_w in enumerate((-0.012, 0.014)):
        r_pts = []
        for k in range(33):
            a = 2.0 * math.pi * (k % 32) / 32.0
            wave = 0.004 * math.sin(a * 8.0 + wi * 1.4)
            r_pts.append(Vector((w_center.x + math.cos(a) * rx_b, w_center.y + math.sin(a) * ry_b, waist_z + z_w + wave)))
        loft_tube(bm_rb, r_pts, [0.0135] * len(r_pts), segs=7, cap_start=False, cap_end=False)
    # Front-left hip rope knot + two hanging knotted cord tails!
    knot_dir = (pel_fwd * math.cos(math.radians(28.0)) + pel_side * math.sin(math.radians(28.0))).normalized()
    r_kn = math.hypot(knot_dir.x * (rx_b + 0.014), knot_dir.y * (ry_b + 0.014))
    knot_p = Vector((w_center.x, w_center.y, waist_z)) + knot_dir * r_kn
    hero.add_post_prop(add_sphere_part("AcolyteRopeKnot", knot_p, 0.024, mat_rope, segs=10, rings=8))
    for ti, (lat_s, drop_l) in enumerate(((-0.022, 0.28), (0.022, 0.34))):
        t_pts = []
        for k in range(7):
            u = k / 6.0
            r_cur = r_kn + 0.085 * (u ** 1.1)
            t_pts.append(Vector((w_center.x, w_center.y, waist_z - drop_l * u)) + knot_dir * r_cur + pel_side * (lat_s * (1.0 + u * 0.6)))
        loft_tube(bm_rb, t_pts, [0.0115] * 7, segs=6)
        hero.add_post_prop(add_sphere_part(f"AcolyteRopeTassel_{ti}", t_pts[-1], 0.016, mat_rope, segs=8, rings=6))
    hero.add_post_prop(make_bmesh_obj("AcolyteRopeBelt", bm_rb, mat_rope, smooth=True))

    # 10. Flowing Charcoal Back Ritual Cloak
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    cloak = build_flowing_cape(
        "AcolyteBackCloak",
        sh_l, sh_r, neck_p,
        mat_charcoal_l,
        length=0.96,
        top_w_mult=0.92,
        bot_w=0.66,
        back_sweep=0.22,
        side_sway=0.04,
        folds=8,
        fold_amp=0.028,
        thickness=0.009,
        floor_clear=base_top_z + 0.055,
        shoulder_drape=True,
    )
    enforce_body_clearance(cloak, [hero.body] + skirt_objs, min_gap=0.014, push_bias=Vector((0.0, 1.0, 0.0)), smooth_iters=2)
    hero.add_post_prop(cloak)

    # 11. Hanging Dark-Iron Ritual Censer / Lantern Glowing Violet-Ember Held in `hand.L`!
    hf_l_post = _measure_posed_hand_frame(hero, "L")
    for lo in _build_acolyte_censer_lantern(hf_l_post["grip_center"], mat_iron, mat_bronze, mat_violet_glow):
        hero.add_post_prop(lo)

    all_objs = list(hero.all_objs) + base_objs
    export_and_verify_mini(
        "enemy_coven_acolyte",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

BUILDERS = {
    "enemy_brigand":        build_enemy_brigand,
    "enemy_dire_wolf":      build_enemy_dire_wolf,
    "enemy_skeletal_miner": build_enemy_skeletal_miner,
    "enemy_coven_acolyte":  build_enemy_coven_acolyte,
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
