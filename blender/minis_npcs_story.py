"""
MONTAILLOU TABLETOP RPG — Key Story NPC Miniatures (Blender 5.2.1 Studio-Collectible Detail):
  1. npc_village_priest  (Father Bernard — Montaillou Parish Priest, charming yet subtly sinister)
  2. npc_inquisitor      (Valley Inquisitor / Valfoix Tribunal Magistrate)
  3. npc_blacksmith      (Valfoix Master Blacksmith / Armorer)

All three stand on clean beveled circular charcoal tabletop plastic bases (build_fantasy_base,
NO dials, NO text) with hand-painted tabletop miniature wash/AO via export_and_verify_mini
(mobile_target_tris=10200).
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
    build_fantasy_base,
    build_flowing_cape,
    build_medieval_robe_skirt,
    clear_scene,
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

FS_UARM_L, FS_UARM_R = 21, 20
FS_FARM_L, FS_FARM_R = 12, 11


# ===========================================================================
# Shared Posed Measurement & Sculpting Helpers
# ===========================================================================

def _shift_bones_z(bones, dz):
    shift = Vector((0.0, 0.0, dz))
    for binfo in bones.values():
        binfo["head"] = binfo["head"] + shift
        binfo["tail"] = binfo["tail"] + shift
        m4 = binfo["matrix"].copy()
        m4.translation = m4.translation + shift
        binfo["matrix"] = m4


def _measure_feet_center_xy(hero):
    pts = []
    for o in hero.all_objs:
        if o.type == "MESH" and ("bootfoot" in o.name.lower() or "sole" in o.name.lower()):
            for v in o.data.vertices:
                pts.append(v.co)
    if not pts:
        for vi, v in enumerate(hero.body.data.vertices):
            if hero.vert_fs[vi] & ({FS_FOOT_L_BASE, FS_FOOT_R_BASE} | FS_TOES_L | FS_TOES_R):
                pts.append(v.co)
    if not pts:
        return (0.0, 0.0)
    return (sum(p.x for p in pts) / len(pts), sum(p.y for p in pts) / len(pts))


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
        return Vector((0.0, 0.0, waist_z)), 0.120, 0.098
    min_x, max_x = min(p.x for p in pts), max(p.x for p in pts)
    min_y, max_y = min(p.y for p in pts), max(p.y for p in pts)
    return (
        Vector((0.5 * (min_x + max_x), 0.5 * (min_y + max_y), waist_z)),
        0.5 * (max_x - min_x),
        0.5 * (max_y - min_y),
    )


def _measure_front_surface_y(hero, x_target, z_target, half_x=0.032, half_z=0.028):
    pts = [
        v.co for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & {1, 18, 19})
        and abs(v.co.x - x_target) <= half_x
        and abs(v.co.z - z_target) <= half_z
        and v.co.y < 0.0
    ]
    if not pts:
        return -0.108 * hero.total_scale
    return min(p.y for p in pts)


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
    ring_c = _measure_body_fs_center(hero, {FINGER_SETS[side]["ring"][0], FINGER_SETS[side]["ring"][1]})
    thm_c = _measure_body_fs_center(hero, {FINGER_SETS[side]["thumb"][1]})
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

    grip_center = inner_palm * 0.44 + mid_c * 0.44 + thm_c * 0.12
    return {
        "palm_center": palm_c,
        "inner_palm": inner_palm,
        "grip_center": grip_center,
        "grip_axis": grip_axis,
        "palm_normal": n_cand,
        "finger_dir": finger_dir,
        "ring_finger": ring_c,
        "mid_finger": mid_c,
        "thumb": thm_c,
    }


def _rot_from_z_axis(z_dir, x_hint=Vector((1.0, 0.0, 0.0))):
    """Build a 3x3 rotation matrix whose local +Z aligns with z_dir and +X aligns near x_hint."""
    z = z_dir.normalized()
    x = x_hint - z * x_hint.dot(z)
    if x.length < 1e-5:
        alt = Vector((0.0, 1.0, 0.0)) if abs(z.y) < 0.85 else Vector((1.0, 0.0, 0.0))
        x = alt - z * alt.dot(z)
    x.normalize()
    y = z.cross(x).normalized()
    return Matrix((
        (x.x, y.x, z.x),
        (x.y, y.y, z.y),
        (x.z, y.z, z.z),
    ))


def _build_post_waist_belt(name, center, rx, ry, height, mat, pel_fwd, buckle_mat=None, buckle_size=(0.044, 0.016, 0.048), thick=0.013):
    segs = 32
    bm = bmesh.new()
    rings = []
    for rz_off in (-height * 0.5, 0.0, height * 0.5):
        bulge = 0.0028 if abs(rz_off) < 1e-4 else 0.0
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            px = center.x + math.cos(ang) * (rx + bulge)
            py = center.y + math.sin(ang) * (ry + bulge)
            ring.append(bm.verts.new(Vector((px, py, center.z + rz_off))))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    belt_obj = make_bmesh_obj(name, bm, mat, smooth=True)
    solidify_and_apply(belt_obj, thick, offset=1.0, smooth=True)
    out = [belt_obj]

    if buckle_mat is not None:
        fwd = Vector((pel_fwd.x, pel_fwd.y, 0.0))
        if fwd.length < 1e-4:
            fwd = Vector((0.0, -1.0, 0.0))
        fwd.normalize()
        r_front = math.hypot(fwd.x * (rx + thick + 0.004), fwd.y * (ry + thick + 0.004))
        bc = Vector((center.x, center.y, center.z)) + fwd * r_front
        yaw = math.degrees(math.atan2(fwd.x, -fwd.y))
        out.append(add_faceted_box(
            f"{name}_Buckle",
            bc,
            buckle_size,
            rot_deg(0, 0, yaw),
            buckle_mat,
            bevel=0.003,
        ))
        out.append(add_faceted_box(
            f"{name}_BucklePin",
            bc + fwd * (buckle_size[1] * 0.52),
            (buckle_size[0] * 0.55, 0.005, 0.006),
            rot_deg(0, 0, yaw),
            buckle_mat,
            bevel=0.001,
        ))
    return out


def _build_draped_shoulder_capelet(
    name,
    neck_pos,
    sh_L,
    sh_R,
    body_objs,
    mat_cloth,
    mat_trim=None,
    front_drop=0.23,
    side_drop=0.20,
    back_drop=0.25,
    front_v_drop=0.040,
    collar_r=0.068,
    outer_rx=0.242,
    outer_ry=0.174,
    fold_amp=0.011,
    trim_radius=0.0062,
):
    u_segs = 36
    v_segs = 12
    sh_mid = (sh_L + sh_R) * 0.5
    neck_c = Vector((neck_pos.x * 0.6 + sh_mid.x * 0.4, neck_pos.y * 0.6 + sh_mid.y * 0.4, neck_pos.z + 0.016))
    sh_hw = max(0.18, (sh_L - sh_R).length * 0.5 + 0.078)
    rx_end = max(outer_rx, sh_hw)

    bm = bmesh.new()
    grid = []
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        row = []
        for iu in range(u_segs):
            ang = 2.0 * math.pi * iu / u_segs
            ca, sa = math.cos(ang), math.sin(ang)
            is_front = max(0.0, -sa)
            is_back = max(0.0, sa)
            is_side = abs(ca)

            rx = collar_r + (rx_end - collar_r) * (tv ** 0.72)
            ry_front = collar_r * 0.95 + (outer_ry * 0.94 - collar_r * 0.95) * (tv ** 0.78)
            ry_back = collar_r * 0.95 + (outer_ry * 1.08 - collar_r * 0.95) * (tv ** 0.76)
            ry = ry_front if sa < 0 else ry_back

            drop_target = side_drop * (is_side ** 2) + front_drop * (is_front ** 2) + back_drop * (is_back ** 2)
            drop_target += front_v_drop * (is_front ** 3.0)
            fold = (
                math.sin(ang * 8.0 + 0.3) * fold_amp
                + math.cos(ang * 13.0 - 0.5) * (fold_amp * 0.35)
            ) * (tv ** 1.15)
            collar_ripple = math.sin(tv * math.pi * 3.0) * 0.005 * (1.0 - tv * 0.55)
            neck_dip = -0.020 * (is_front ** 2.2) * (1.0 - tv)
            z_val = neck_c.z + neck_dip - drop_target * (tv ** 1.16) + collar_ripple * 0.4

            vx = neck_c.x + ca * (rx + fold + collar_ripple)
            vy = neck_c.y + sa * (ry + fold + collar_ripple)
            row.append(bm.verts.new(Vector((vx, vy, z_val))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            niu = (iu + 1) % u_segs
            bm.faces.new((grid[iv][iu], grid[iv][niu], grid[iv + 1][niu], grid[iv + 1][iu]))

    capelet = make_bmesh_obj(name, bm, mat_cloth, smooth=True)
    enforce_body_clearance(
        capelet,
        body_objs,
        min_gap=0.026,
        push_bias=Vector((0.0, 0.0, 0.028)),
        smooth_iters=4,
        pin_top_z=neck_c.z - 0.016,
    )
    solidify_and_apply(capelet, 0.011, offset=1.0, smooth=True)

    out = [capelet]
    if mat_trim is not None:
        c_verts = [v.co for v in capelet.data.vertices]
        rim_pts = []
        for iu in range(u_segs):
            ang = 2.0 * math.pi * iu / u_segs
            ca, sa = math.cos(ang), math.sin(ang)
            best_p = None
            best_z = 1e9
            for p in c_verts:
                dx = p.x - neck_c.x
                dy = p.y - neck_c.y
                r = math.hypot(dx, dy)
                if r < 0.09:
                    continue
                dot = (dx * ca + dy * sa) / r
                if dot > 0.965 and p.z < best_z:
                    best_z = p.z
                    best_p = p
            if best_p is not None:
                out_v = Vector((best_p.x - neck_c.x, best_p.y - neck_c.y, 0.0)).normalized()
                rim_pts.append(best_p + out_v * 0.004 + Vector((0.0, 0.0, 0.005)))
        if len(rim_pts) >= 16:
            rim_pts.append(rim_pts[0].copy())
            bm_t = bmesh.new()
            loft_tube(bm_t, rim_pts, [trim_radius] * len(rim_pts), segs=6, cap_start=False, cap_end=False)
            out.append(make_bmesh_obj(f"{name}_RimTrim", bm_t, mat_trim, smooth=True))

    return out


def _build_split_coat_tails(
    name,
    pel_center,
    waist_z,
    hem_z,
    top_rx,
    top_ry,
    bot_rx,
    bot_ry,
    body_objs,
    mat,
    piping_mat=None,
    gap_top_deg=14.0,
    gap_bot_deg=38.0,
    pleats=9,
    pleat_amp=0.020,
    back_vent=False,
):
    """Build flared split medieval inquisitor/officer coat-tails wrapping cleanly around sides & back."""
    u_segs = 38
    v_segs = 14
    bm = bmesh.new()
    grid = []

    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        flare = tv ** 1.14
        rx = top_rx + (bot_rx - top_rx) * flare
        ry = top_ry + (bot_ry - top_ry) * flare
        half_gap = math.radians(gap_top_deg + (gap_bot_deg - gap_top_deg) * (tv ** 0.92))
        a_start = -math.pi * 0.5 + half_gap
        a_end = 1.5 * math.pi - half_gap
        row = []
        for iu in range(u_segs + 1):
            tu = iu / float(u_segs)
            ang = a_start + (a_end - a_start) * tu
            edge_w = min(1.0, min(tu, 1.0 - tu) * 5.0)
            fold1 = math.sin(tu * math.pi * pleats) * pleat_amp
            fold2 = math.cos(tu * math.pi * (pleats * 0.5 + 1.0) + 0.5) * (pleat_amp * 0.32)
            fold = (fold1 + fold2) * (tv ** 1.02) * (0.28 + 0.72 * edge_w)
            hem_lift = 0.014 * (1.0 - edge_w) * (tv ** 1.4)
            if back_vent:
                back_d = abs(tu - 0.5)
                if back_d < 0.06:
                    hem_lift += 0.045 * (1.0 - back_d / 0.06) * (tv ** 2.2)
            vx = pel_center.x + math.cos(ang) * (rx + fold)
            vy = pel_center.y + math.sin(ang) * (ry + fold)
            vz = waist_z + (hem_z - waist_z) * tv + hem_lift
            row.append(bm.verts.new(Vector((vx, vy, vz))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    obj = make_bmesh_obj(name, bm, mat, smooth=True)
    enforce_body_clearance(
        obj,
        body_objs,
        min_gap=0.022,
        push_bias=Vector((0.0, 0.0, 0.0)),
        smooth_iters=4,
        pin_top_z=waist_z - 0.025,
    )

    edge_l, edge_r, hem_pts = [], [], []
    stride = u_segs + 1
    verts = obj.data.vertices
    for iv in range(v_segs + 1):
        p_l = verts[iv * stride + 0].co.copy()
        p_r = verts[iv * stride + u_segs].co.copy()
        out_l = Vector((p_l.x - pel_center.x, p_l.y - pel_center.y, 0.0)).normalized()
        out_r = Vector((p_r.x - pel_center.x, p_r.y - pel_center.y, 0.0)).normalized()
        edge_l.append(p_l + out_l * 0.010)
        edge_r.append(p_r + out_r * 0.010)
    for iu in range(u_segs + 1):
        p_h = verts[v_segs * stride + iu].co.copy()
        out_h = Vector((p_h.x - pel_center.x, p_h.y - pel_center.y, 0.0)).normalized()
        hem_pts.append(p_h + out_h * 0.010 + Vector((0.0, 0.0, 0.004)))

    solidify_and_apply(obj, 0.012, offset=1.0, smooth=True)

    out = [obj]
    if piping_mat is not None:
        for lbl, epts in (("EdgeL", edge_l), ("EdgeR", edge_r)):
            bm_e = bmesh.new()
            loft_tube(bm_e, epts, [0.0052] * len(epts), segs=6)
            out.append(make_bmesh_obj(f"{name}_Piping_{lbl}", bm_e, piping_mat, smooth=True))
        bm_h = bmesh.new()
        loft_tube(bm_h, hem_pts, [0.0055] * len(hem_pts), segs=6)
        out.append(make_bmesh_obj(f"{name}_Piping_Hem", bm_h, piping_mat, smooth=True))

    return out


def _add_shaggy_fur_clump(bm, root_pt, dir_vec, out_n, length, width, thick, curl=0.18):
    d = dir_vec.normalized()
    n = out_n - d * out_n.dot(d)
    if n.length < 1e-5:
        n = Vector((0, 0, 1)).cross(d)
    n.normalize()
    p0 = root_pt
    p1 = root_pt + d * (length * 0.36) + n * (thick * 0.52)
    p2 = root_pt + d * (length * 0.72) + n * (thick * (0.42 - curl * 0.45))
    p3 = root_pt + d * length - n * (thick * (0.10 + curl * 0.55))
    rads = [width * 0.54, width * 0.48, width * 0.28, width * 0.07]
    loft_tube(bm, [p0, p1, p2, p3], rads, segs=6, aspect_x=1.25, aspect_y=0.62, up_hint=n)


def _add_front_crisscross_lacing(name, hero, z_bot, z_top, half_w, offset_y, n_cross, mat_cord, mat_eyelet=None, bone="chest"):
    hs = hero.total_scale
    bm_lace = bmesh.new()
    zs = [z_bot + (z_top - z_bot) * (i / float(n_cross)) for i in range(n_cross + 1)]
    pts_l, pts_r = [], []
    for zc in zs:
        yl = _measure_front_surface_y(hero,  half_w * hs, zc * hs) - offset_y * hs
        yr = _measure_front_surface_y(hero, -half_w * hs, zc * hs) - offset_y * hs
        pts_l.append(Vector(( half_w * hs, yl, zc * hs)))
        pts_r.append(Vector((-half_w * hs, yr, zc * hs)))

    for i in range(n_cross):
        mid1 = pts_l[i].lerp(pts_r[i + 1], 0.5) + Vector((0.0, -0.004 * hs, 0.0))
        mid2 = pts_r[i].lerp(pts_l[i + 1], 0.5) + Vector((0.0, -0.006 * hs, 0.0))
        loft_tube(bm_lace, [pts_l[i], mid1, pts_r[i + 1]], [0.0036 * hs] * 3, segs=6)
        loft_tube(bm_lace, [pts_r[i], mid2, pts_l[i + 1]], [0.0036 * hs] * 3, segs=6)
        if mat_eyelet is not None:
            for s_lbl, ep in (("L", pts_l[i]), ("R", pts_r[i])):
                eo = add_sphere_part(f"{name}_Eye_{s_lbl}_{i}", ep, 0.0048 * hs, mat_eyelet, segs=7, rings=5)
                hero.attach_rigid_to_bone(eo, bone)

    lace_obj = make_bmesh_obj(name, bm_lace, mat_cord, smooth=True)
    hero.attach_rigid_to_bone(lace_obj, bone)
    return lace_obj


# ===========================================================================
# 1. NPC VILLAGE PRIEST — Father Bernard (Montaillou Parish Priest)
# ===========================================================================

def _build_priest_register_book(hand_L_frame, elbow_L, mat_cover, mat_pages, mat_brass, mat_ribbon):
    """
    Build a thick brass-clasped leather Parish Register Book with parchment pages, raised spine ribs,
    brass corner bosses/clasps, and a flowing crimson silk bookmark ribbon, cradled cleanly against
    Father Bernard's LEFT hand & forearm!
    """
    objs = []
    # Place book cradled cleanly in palm/forearm crook so palm supports bottom/back cover and fingers wrap outer edge
    forearm_dir = (hand_L_frame["palm_center"] - elbow_L)
    if forearm_dir.length > 1e-4:
        forearm_dir.normalize()
    else:
        forearm_dir = Vector((0.2, -0.8, 0.5)).normalized()

    # Book frame: +Z = height of book (slightly tilted up-outward), +X = width across cover, +Y = thickness (into forearm)
    book_up = (Vector((0.18, 0.22, 0.96))).normalized()
    book_fwd = Vector((-0.26, -0.94, 0.22)).normalized()  # front cover faces forward & slightly right/outward
    book_right = book_up.cross(book_fwd).normalized()
    book_up = book_fwd.cross(book_right).normalized()
    R = Matrix((
        (book_right.x, book_fwd.x, book_up.x),
        (book_right.y, book_fwd.y, book_up.y),
        (book_right.z, book_fwd.z, book_up.z),
    ))

    # Anchor book center snugly inside the cradled left palm & forearm!
    bc = hand_L_frame["inner_palm"] + book_up * 0.082 + book_fwd * (-0.002) + book_right * (-0.024)

    bw = 0.148   # book width across cover
    bh = 0.198   # book height
    bt = 0.056   # book total thickness

    def _bpt(lx, ly, lz):
        return bc + R @ Vector((lx, ly, lz))

    # Front & Back Aged Leather Covers
    for sgn, lbl in ((1.0, "Front"), (-1.0, "Back")):
        objs.append(add_faceted_box(
            f"PriestBookCover_{lbl}",
            _bpt(0.0, sgn * (bt * 0.44), 0.0),
            (bw, 0.011, bh),
            R, mat_cover, bevel=0.003,
        ))
    # Rounded Leather Spine along +X (inner forearm side) or -X (outer/left side) — put spine on outer left (+X)
    objs.append(add_faceted_box(
        "PriestBookSpine",
        _bpt(bw * 0.485, 0.0, 0.0),
        (0.014, bt * 0.98, bh * 1.005),
        R, mat_cover, bevel=0.004,
    ))
    # 5 Raised Medieval Leather Spine Ribs
    for ri, rz in enumerate((-0.072, -0.036, 0.0, 0.036, 0.072)):
        objs.append(add_faceted_box(
            f"PriestBookSpineRib_{ri}",
            _bpt(bw * 0.515, 0.0, rz),
            (0.008, bt * 1.04, 0.010),
            R, mat_cover, bevel=0.002,
        ))
    # Thick Cream Parchment Page Block
    objs.append(add_faceted_box(
        "PriestBookPages",
        _bpt(-0.004, 0.0, 0.0),
        (bw * 0.92, bt * 0.78, bh * 0.93),
        R, mat_pages, bevel=0.002,
    ))

    # 4 Brass Corner Bosses on Front Cover + Center Brass Occult-Sun/Cross Emblem Boss!
    for ci, (sx, sz) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        objs.append(add_faceted_box(
            f"PriestBookCorner_{ci}",
            _bpt(sx * (bw * 0.41), bt * 0.505, sz * (bh * 0.42)),
            (0.024, 0.007, 0.024),
            R, mat_brass, bevel=0.002,
        ))
    # Ornate Front Cover Brass Medallion & Cross
    objs.append(add_faceted_box(
        "PriestBookCoverCrossV", _bpt(0.0, bt * 0.52, 0.004), (0.012, 0.006, 0.078), R, mat_brass, bevel=0.002,
    ))
    objs.append(add_faceted_box(
        "PriestBookCoverCrossH", _bpt(0.0, bt * 0.52, 0.018), (0.052, 0.006, 0.012), R, mat_brass, bevel=0.002,
    ))
    objs.append(add_sphere_part(
        "PriestBookCoverBoss", _bpt(0.0, bt * 0.52, 0.018), 0.014, mat_brass, segs=10, rings=8, scale_vec=(1.0, 0.45, 1.0), rot_mat=R,
    ))

    # 2 Brass Lock Clasps spanning the open fore-edge (-X edge of book)
    for cli, clz in enumerate((-0.044, 0.044)):
        objs.append(add_faceted_box(
            f"PriestBookClasp_{cli}",
            _bpt(-bw * 0.47, 0.0, clz),
            (0.014, bt * 1.08, 0.018),
            R, mat_brass, bevel=0.002,
        ))
        objs.append(add_faceted_box(
            f"PriestBookClaspTab_{cli}",
            _bpt(-bw * 0.40, bt * 0.51, clz),
            (0.026, 0.008, 0.016),
            R, mat_brass, bevel=0.002,
        ))

    # Flowing Crimson Silk Bookmark Ribbon emerging from bottom pages and draping gently down!
    rib_pts = [
        _bpt(-0.022, 0.004, -bh * 0.45),
        _bpt(-0.026, 0.016, -bh * 0.58),
        _bpt(-0.018, 0.024, -bh * 0.72),
        _bpt(-0.028, 0.018, -bh * 0.86),
    ]
    bm_r = bmesh.new()
    loft_tube(bm_r, rib_pts, [0.0095, 0.0105, 0.0110, 0.0075], segs=6, aspect_x=1.5, aspect_y=0.28)
    objs.append(make_bmesh_obj("PriestBookRibbon", bm_r, mat_ribbon, smooth=True))

    return objs


def _build_priest_sun_cross_medallion(chest_front_pt, neck_pos, mat_gold, mat_gem):
    """Build Father Bernard's subtle occult-leaning cross/sun medallion hanging over his wine-crimson mozetta."""
    objs = []
    # Fine gold chain V-drape lying flush against the wine-crimson mozetta from collar down to medallion
    bm_ch = bmesh.new()
    for sgn in (-1.0, 1.0):
        pts = [
            Vector((neck_pos.x + sgn * 0.036, neck_pos.y - 0.062, neck_pos.z - 0.022)),
            Vector((chest_front_pt.x + sgn * 0.022, chest_front_pt.y + 0.018, (neck_pos.z - 0.022 + chest_front_pt.z) * 0.5)),
            chest_front_pt + Vector((sgn * 0.004, 0.004, 0.028)),
        ]
        loft_tube(bm_ch, pts, [0.0028, 0.0028, 0.0028], segs=6)
    objs.append(make_bmesh_obj("PriestMedallionChain", bm_ch, mat_gold, smooth=True))

    mc = chest_front_pt
    # Subtle solar-ring encircling an elongated ecclesiastical cross
    bm_ring = bmesh.new()
    r_pts = []
    for k in range(21):
        a = 2.0 * math.pi * k / 20.0
        r_pts.append(mc + Vector((math.cos(a) * 0.026, -0.002, math.sin(a) * 0.026)))
    loft_tube(bm_ring, r_pts, [0.0038] * len(r_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("PriestMedallionSunRing", bm_ring, mat_gold, smooth=True))

    # 8 subtle solar rays radiating cleanly from the medallion ring
    bm_rays = bmesh.new()
    for k in range(8):
        a = math.radians(22.5 + k * 45.0)
        d = Vector((math.cos(a), 0.0, math.sin(a)))
        loft_tube(bm_rays, [mc + d * 0.026, mc + d * 0.041], [0.0034, 0.0010], segs=5)
    objs.append(make_bmesh_obj("PriestMedallionSunRays", bm_rays, mat_gold, smooth=True))

    # Gothic cross overlaid through the solar ring
    objs.append(add_faceted_box("PriestMedallionCrossV", mc + Vector((0, -0.004, -0.005)), (0.009, 0.006, 0.072), None, mat_gold, bevel=0.0018))
    objs.append(add_faceted_box("PriestMedallionCrossH", mc + Vector((0, -0.004,  0.008)), (0.048, 0.006, 0.009), None, mat_gold, bevel=0.0018))
    objs.append(add_sphere_part("PriestMedallionGem", mc + Vector((0, -0.007, 0.008)), 0.0075, mat_gem, segs=10, rings=8, scale_vec=(1.0, 0.55, 1.0)))
    return objs


def _build_priest_hip_gear(pel_center, waist_z, rx, ry, mat_silver, mat_leather, mat_wax, mat_gold):
    """Build Father Bernard's hanging silver parish key ring (3 warded keys) & wax-seal leather pouch."""
    objs = []
    # Right hip (-X): Hanging Silver Key Ring with 3 sculpted medieval warded keys
    kr_c = Vector((pel_center.x - rx - 0.026, pel_center.y - 0.032, waist_z - 0.024))
    bm_kr = bmesh.new()
    kr_pts = []
    for k in range(17):
        a = 2.0 * math.pi * k / 16.0
        kr_pts.append(kr_c + Vector((-0.005, math.cos(a) * 0.017, math.sin(a) * 0.017)))
    loft_tube(bm_kr, kr_pts, [0.0034] * len(kr_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("PriestKeyRing", bm_kr, mat_silver, smooth=True))

    for ki, (ky_off, kz_len, k_tilt) in enumerate(((-0.010, 0.076, -10.0), (0.002, 0.092, 2.0), (0.014, 0.068, 12.0))):
        k_top = kr_c + Vector((-0.006, ky_off, -0.014))
        k_rot = rot_deg(k_tilt, -8, 0)
        k_bot = k_top + (k_rot.to_3x3() @ Vector((0, 0, -kz_len)))
        bm_k = bmesh.new()
        loft_tube(bm_k, [k_top, k_bot], [0.0036, 0.0032], segs=6)
        objs.append(make_bmesh_obj(f"PriestKeyShaft_{ki}", bm_k, mat_silver, smooth=True))
        # Key bow & warded bit teeth
        objs.append(add_sphere_part(f"PriestKeyBow_{ki}", k_top + Vector((0, 0, -0.004)), 0.0085, mat_silver, segs=8, rings=6, scale_vec=(0.45, 1.0, 1.0)))
        objs.append(add_faceted_box(f"PriestKeyBit_{ki}", k_bot + Vector((0, -0.008, 0.012)), (0.004, 0.016, 0.014), k_rot, mat_silver, bevel=0.001))

    # Back-right / Left-front hip: Wax-seal leather pouch with crimson wax seal stamp disc!
    pc = Vector((pel_center.x - rx * 0.72, pel_center.y - ry * 0.88 - 0.022, waist_z - 0.072))
    p_rot = rot_deg(6, -8, -32)
    objs.append(add_faceted_box("PriestSealPouch", pc, (0.064, 0.038, 0.074), p_rot, mat_leather, bevel=0.008))
    objs.append(add_faceted_box("PriestSealPouchFlap", pc + Vector((-0.008, -0.014, 0.016)), (0.066, 0.018, 0.034), p_rot, mat_leather, bevel=0.005))
    objs.append(add_faceted_cylinder(
        "PriestSealPouchWaxDisc", pc + Vector((-0.012, -0.024, -0.002)),
        0.013, 0.013, 0.006, rot_deg(96, -8, -32), mat_wax, segs=12, bevel=0.0015, smooth=True,
    ))
    objs.append(add_sphere_part("PriestSealPouchClasp", pc + Vector((-0.010, -0.024, 0.014)), 0.006, mat_gold, segs=8, rings=6))
    return objs


def build_npc_village_priest(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.02,
        hand_styles={"L": "grip", "R": "open"},
        expression={"brow": 0.45},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — rich dark slate-charcoal & deep wine-crimson vestments, muted-gold trim
    mat_cassock   = make_pbr_mat("PriestCassock",   "#23252c", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_cassock_d = make_pbr_mat("PriestCassockD",  "#181a20", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_crimson   = make_pbr_mat("PriestCrimson",   "#5c1f28", metallic=0.0,  roughness=0.78, mobile_mat_type=0)
    mat_crimson_d = make_pbr_mat("PriestCrimsonD",  "#42141b", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_linen     = make_pbr_mat("PriestLinen",     "#cfc7b8", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_gold      = make_pbr_mat("PriestGold",      "#a88438", metallic=0.78, roughness=0.34, mobile_mat_type=1)
    mat_gold_ring = make_pbr_mat("PriestGoldRing",  "#cca042", metallic=0.86, roughness=0.24, mobile_mat_type=1)
    mat_silver    = make_pbr_mat("PriestSilver",    "#9ca4ae", metallic=0.84, roughness=0.30, mobile_mat_type=1)
    mat_hair      = make_pbr_mat("PriestHair",      "#342c28", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_hair_salt = make_pbr_mat("PriestHairSalt",  "#5c5652", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_leather   = make_pbr_mat("PriestLeather",   "#302119", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_book_cov  = make_pbr_mat("PriestBookCov",   "#4a251c", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_pages     = make_pbr_mat("PriestPages",     "#d5c9af", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_ribbon    = make_pbr_mat("PriestRibbon",    "#7e1c26", metallic=0.0,  roughness=0.76, mobile_mat_type=0)
    mat_wax       = make_pbr_mat("PriestWax",       "#8a1e24", metallic=0.0,  roughness=0.52, mobile_mat_type=0)
    mat_boot      = make_pbr_mat("PriestBoot",      "#271f1a", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_sole      = make_pbr_mat("PriestSole",      "#171310", metallic=0.0,  roughness=0.88, mobile_mat_type=0)

    # 1. Charismatic yet subtly sinister medieval face UV texture
    c_cassock  = hex_rgb01("#23252c")
    c_skin     = hex_rgb01("#caa083")
    c_skin_hi  = hex_rgb01("#dab397")
    c_skin_sh  = hex_rgb01("#996f57")
    c_cheek    = hex_rgb01("#b27966")
    c_hair     = hex_rgb01("#342c28")
    c_salt     = hex_rgb01("#66605c")
    c_lip      = hex_rgb01("#9a5b52")

    def paint_priest(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_cassock
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_hands)

        neck_m = is_torso & (Z > 1.395)
        rgb[is_head | is_hands | neck_m] = c_skin

        # Swept widow's-peak refined dark salt-and-pepper hairline
        hairline_z = 1.616 + 0.015 * np.clip((ax - 0.010) / 0.045, 0.0, 1.0)
        scalp = is_head & ((Zf > hairline_z) | (Y > -0.022) | ((ax > 0.062) & (Zf > 1.545)))
        rgb[scalp] = c_hair
        # Subtle silver-grey temple streaks!
        temples = is_head & (ax > 0.056) & (Zf > 1.555) & (Zf < 1.608) & (Y > -0.075)
        rgb[temples] = c_hair * 0.45 + c_salt * 0.55

        front_h = is_head & (Y < -0.045)
        # Soft Gaussian aquiline nose highlight + sculpted aristocratic cheekbone hollows + eye-socket depth!
        nose_w = np.exp(-((ax / 0.013) ** 2 + ((Zf - 1.560) / 0.024) ** 2))
        nose_w = np.where(front_h, nose_w * 0.28, 0.0)
        rgb = rgb * (1.0 - nose_w[..., None]) + c_skin_hi * nose_w[..., None]

        cheek_w = np.exp(-(((ax - 0.044) / 0.016) ** 2 + ((Zf - 1.524) / 0.020) ** 2))
        cheek_w = np.where(front_h, cheek_w * 0.24, 0.0)
        rgb = rgb * (1.0 - cheek_w[..., None]) + c_skin_sh * cheek_w[..., None]

        eye_w = np.exp(-(((ax - 0.031) / 0.017) ** 2 + ((Zf - 1.572) / 0.013) ** 2))
        eye_w = np.where(front_h, eye_w * 0.24, 0.0)
        rgb = rgb * (1.0 - eye_w[..., None]) + c_skin_sh * eye_w[..., None]

        # Sharp arched shrewd brows (subtle sinister asymmetry — left brow arched slightly higher!)
        brow_arch = 0.008 * np.sin(np.clip((ax - 0.010) / 0.044, 0.0, 1.0) * math.pi)
        brow_asym = np.where(X > 0.0, 0.0028, -0.0010)
        brow_z = 1.592 + brow_arch + brow_asym - 0.004 * np.clip(1.0 - ax / 0.024, 0.0, 1.0)
        brows = front_h & (ax > 0.010) & (ax < 0.054) & (np.abs(Zf - brow_z) < 0.0040) & (Y < -0.096)
        rgb[brows] = c_hair
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.62 + c_skin_sh * 0.38

        # Neatly trimmed dark salt-and-pepper pointed goatee/beard & fine mustache underpaint
        goatee_w = np.clip((0.036 - ax) / 0.010, 0.0, 1.0) * np.clip((1.496 - Zf) / 0.012, 0.0, 1.0)
        jaw_trim = np.clip((1.482 + 0.026 * np.clip((ax - 0.028) / 0.036, 0.0, 1.0) - Zf) / 0.010, 0.0, 1.0) * np.clip((0.068 - ax) / 0.010, 0.0, 1.0)
        beard_m = np.maximum(goatee_w * 0.90, jaw_trim * 0.62)
        mouth_clr = (ax < 0.026) & (Zf > 1.498) & (Zf < 1.516)
        beard_m = np.where(front_h & (Zf > 1.440) & (~mouth_clr), beard_m, 0.0)
        # Fine pointed mustache
        must_top = 1.522 - 0.007 * np.clip(ax / 0.034, 0.0, 1.0) ** 1.4
        must_bot = 1.513 - 0.007 * np.clip(ax / 0.034, 0.0, 1.0) ** 1.4
        must_m = front_h & (ax < 0.035) & (Zf >= must_bot) & (Zf <= must_top) & (Y < -0.104)
        beard_m = np.where(must_m, np.maximum(beard_m, 0.88), beard_m)
        salt_mix = np.where((ax < 0.014) & (Zf < 1.472), 0.28, 0.12)
        beard_col = c_hair * (1.0 - salt_mix[..., None]) + c_salt * salt_mix[..., None]
        rgb = rgb * (1.0 - beard_m[..., None]) + beard_col * beard_m[..., None]

        # Subtle knowing smirk lip line
        lips = front_h & (ax < 0.025) & (Zf >= 1.499) & (Zf <= 1.511) & (Y < -0.106)
        rgb[lips] = c_lip

        rgb[is_hands & (NY > 0.15)] = c_skin * 0.86 + c_skin_sh * 0.14
        return rgb

    hero.paint_body_uv_texture("npc_village_priest", paint_priest, res=1024, roughness=0.82, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#eeece7", iris_hex="#3a4c5a", pupil_hex="#101216")

    # 2. Dark Medieval Church Boots/Shoes
    hero.build_fitted_boots("PriestBoots", mat_boot, top_z=0.24, cuff_flare=0.010, sole_mat=mat_sole)

    # 3. Slate-Charcoal Parish Cassock Torso, Ecclesiastical Wide-Cuffed Sleeves & White Linen Collar Peek
    hero.extract_shell(
        "PriestCassockTorso",
        lambda rx, ry, rz, fs: (0.85 <= rz <= 1.41) and (fs in (1, 18, 19)),
        mat_cassock, offset=0.009, thickness=0.011, smooth_iters=3,
    )
    hero.extract_shell(
        "PriestCassockSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R)) and (rz >= 0.875),
        mat_cassock, offset=0.010, thickness=0.011, cuff_z_band=(0.875, 0.96), cuff_flare=0.016, smooth_iters=3,
    )
    # Wine-crimson embroidered wrist cuffs on sleeves!
    hero.extract_shell(
        "PriestSleeveCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.875 <= rz <= 0.915),
        mat_crimson, offset=0.016, thickness=0.007, cuff_z_band=(0.875, 0.915), cuff_flare=0.014, smooth_iters=2,
    )
    # Crisp ecclesiastical standing collar + subtle white linen amice peek at throat
    hero.extract_shell(
        "PriestStandingCollar",
        lambda rx, ry, rz, fs: (1.385 <= rz <= 1.448) and (fs in (1, 17, 22)) and (abs(rx) < 0.088),
        mat_cassock_d, offset=0.012, thickness=0.009, smooth_iters=2,
    )
    hero.extract_shell(
        "PriestLinenCollarPeek",
        lambda rx, ry, rz, fs: (1.425 <= rz <= 1.458) and (fs in (1, 17, 22)) and (abs(rx) < 0.072),
        mat_linen, offset=0.008, thickness=0.006, smooth_iters=2,
    )

    # 4. Sculpted Neatly Trimmed Salt-and-Pepper Swept Hair & Refined Pointed Van-Dyke Beard/Mustache!
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5

    # Sleek, neatly combed swept-back hair volume hugging the skull cleanly (ZERO spiky tips!)
    hero.extract_shell(
        "PriestHairCap",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and (
            ((rz - dz) > 1.608 + 0.010 * min(1.0, abs(rx) / 0.045))
            or ((rz - dz) > 1.548 and ry > -0.048)
            or ((rz - dz) > 1.498 and ry > 0.008)
        ),
        mat_hair, offset=0.005, thickness=0.015, smooth_iters=5,
    )
    # Softly contoured side-parted swept-back volume tucked strictly flush inside/along the crown contour
    bm_hl = bmesh.new()
    for i in range(5):
        tu = (i / 4.0) * 2.0 - 1.0  # -1..+1 across upper crown
        ang = tu * math.radians(48.0)
        sx = math.sin(ang)
        p0 = Vector((hc.x + sx * hw * 0.62, hb["min_y"] + 0.068 * hs + abs(tu) * 0.012 * hs, hb["max_z"] - 0.014 * hs - abs(tu) * 0.014 * hs))
        p1 = Vector((hc.x + sx * hw * 0.78, hc.y + 0.012 * hs, hb["max_z"] + 0.004 * hs - abs(tu) * 0.016 * hs))
        p2 = Vector((hc.x + sx * hw * 0.80, hb["max_y"] - 0.012 * hs, hc.z + 0.018 * hs - abs(tu) * 0.018 * hs))
        p3 = Vector((hc.x + sx * hw * 0.66, hb["max_y"] - 0.010 * hs, hb["min_z"] + 0.062 * hs))
        loft_tube(bm_hl, [p0, p1, p2, p3], [0.004 * hs, 0.0085 * hs, 0.0085 * hs, 0.004 * hs], segs=6, aspect_x=1.6, aspect_y=0.42)
    hero.attach_rigid_to_bone(make_bmesh_obj("PriestHairSweptWave", bm_hl, mat_hair, smooth=True), "head")

    # Subtle flush salt-and-pepper silver temple wings hugging the hair sides
    hero.extract_shell(
        "PriestTempleStreaks",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and (abs(rx) > 0.062) and (1.560 <= (rz - dz) <= 1.608) and (-0.050 <= ry <= 0.015),
        mat_hair_salt, offset=0.009, thickness=0.008, smooth_iters=3,
    )

    # Refined Pointed Medieval Van-Dyke Goatee/Beard + Finely Arched Mustache hugging chin cleanly!
    hero.extract_shell(
        "PriestJawBeardTrim",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            (ry < -0.052)
            and ((rz - dz) >= 1.445)
            and ((rz - dz) <= 1.488 + 0.030 * min(1.0, max(0.0, (abs(rx) - 0.022) / 0.040)))
            and (abs(rx) < 0.064)
        ),
        mat_hair, offset=0.0022, thickness=0.0072, smooth_iters=4,
    )
    bm_bd = bmesh.new()
    chin_y = hb["min_y"] + 0.024 * hs
    chin_z = hb["min_z"] + 0.014 * hs
    # Single sleek aristocratic pointed chin tuft seamlessly continuing the chin
    loft_tube(
        bm_bd,
        [
            Vector((hc.x, chin_y + 0.014 * hs, chin_z + 0.018 * hs)),
            Vector((hc.x, chin_y + 0.004 * hs, chin_z - 0.004 * hs)),
            Vector((hc.x, chin_y + 0.002 * hs, chin_z - 0.024 * hs)),
            Vector((hc.x, chin_y + 0.006 * hs, chin_z - 0.036 * hs)),
        ],
        [0.020 * hs, 0.016 * hs, 0.009 * hs, 0.0025 * hs],
        segs=8, aspect_x=1.2, aspect_y=0.68,
    )
    # Finely groomed curved medieval mustache
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_bd,
            [
                Vector((hc.x + sgn * 0.003 * hs, chin_y - 0.006 * hs, chin_z + 0.062 * hs)),
                Vector((hc.x + sgn * 0.017 * hs, chin_y - 0.002 * hs, chin_z + 0.058 * hs)),
                Vector((hc.x + sgn * 0.031 * hs, chin_y + 0.009 * hs, chin_z + 0.049 * hs)),
            ],
            [0.0052 * hs, 0.0048 * hs, 0.0022 * hs],
            segs=6, aspect_x=1.1, aspect_y=0.58,
        )
    hero.attach_rigid_to_bone(make_bmesh_obj("PriestPointedBeard", bm_bd, mat_hair, smooth=True), "head")

    # 5. POSE: Charming yet subtly sinister Father Bernard
    #    - Right hand raised in an eloquent, calculating open blessing/beckoning gesture
    #    - Left arm cradling his thick brass-clasped Parish Register Book against forearm/side
    pose_angles = {
        "pelvis": (-1,  6, 0),
        "spine":  ( 0,  3, 0),
        "chest":  (-1,  3, 0),
        "neck":   ( 2, -6, -3),
        "head":   ( 4, -7, -4),  # Subtle calculating head tilt & piercing gaze!
    }
    ik_targets = {
        "leg.L": {"target": ( 0.135 * hs, -0.025 * hs, 0.075 * hs), "pole": ( 0.20 * hs, -0.68 * hs, 0.48 * hs)},
        "leg.R": {"target": (-0.145 * hs,  0.030 * hs, 0.075 * hs), "pole": (-0.21 * hs, -0.64 * hs, 0.48 * hs)},
        "arm.L": {
            "target": ( 0.235 * hs, -0.255 * hs, 1.070 * hs),
            "pole":   ( 0.420 * hs,  0.120 * hs, 0.960 * hs),
            "hand_euler": (18, 22, -16),
        },
        "arm.R": {
            "target": (-0.315 * hs, -0.265 * hs, 1.245 * hs),
            "pole":   (-0.435 * hs,  0.140 * hs, 1.020 * hs),
            "hand_euler": (-28, -14, 18),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.030 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 45.0, "R": -35.0},
    )

    # 6. Recenter XY over base & seat soles firmly on circular stone-and-turf base
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Priest", radius=0.44, height=0.090, style="stone_turf", seed=61)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 7. Deep Wine-Crimson Layered Velvet-Wool Shoulder Mozetta Capelet + Muted-Gold Border Trim + Center Buttons!
    chest_blockers = [o for o in hero.all_objs if o is hero.body or "PriestCassock" in o.name or "PriestSleeve" in o.name]
    mozetta_objs = _build_draped_shoulder_capelet(
        "PriestMozetta",
        neck_pos=bones["neck"]["head"] + Vector((0.0, 0.0, 0.022)),
        sh_L=bones["uarm.L"]["head"],
        sh_R=bones["uarm.R"]["head"],
        body_objs=chest_blockers,
        mat_cloth=mat_crimson,
        mat_trim=mat_gold,
        front_drop=0.222,
        side_drop=0.205,
        back_drop=0.245,
        front_v_drop=0.034,
        collar_r=0.068,
        outer_rx=0.258,
        outer_ry=0.178,
        fold_amp=0.011,
        trim_radius=0.0054,
    )
    for mo in mozetta_objs:
        hero.add_post_prop(mo)

    # Small gold buttons down front of the mozetta + subtle occult-leaning cross/sun medallion!
    neck_h = bones["neck"]["head"]
    moz_vs = [v.co for v in mozetta_objs[0].data.vertices]
    for bi, z_off in enumerate((0.042, 0.078, 0.114, 0.150, 0.186)):
        zb = neck_h.z - z_off
        near = [p.y for p in moz_vs if abs(p.z - zb) < 0.026 and abs(p.x - neck_h.x) < 0.026 and p.y < neck_h.y]
        yb = (min(near) if near else (neck_h.y - 0.135)) - 0.005
        hero.add_post_prop(add_sphere_part(f"PriestMozettaBtn_{bi}", Vector((neck_h.x, yb, zb)), 0.0065, mat_gold, segs=8, rings=6))

    med_z = neck_h.z - 0.148
    near_m = [p.y for p in moz_vs if abs(p.z - med_z) < 0.030 and abs(p.x - neck_h.x) < 0.032 and p.y < neck_h.y]
    med_y = (min(near_m) if near_m else (neck_h.y - 0.142)) - 0.010
    for mo in _build_priest_sun_cross_medallion(Vector((neck_h.x, med_y, med_z)), neck_h, mat_gold, mat_wax):
        hero.add_post_prop(mo)

    # 8. Full Pleated Ankle-Length Dark Slate-Charcoal Cassock Skirt (ZERO leg clipping!)
    waist_z = bones["pelvis"]["tail"].z - 0.015
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    hem_z = base_top_z + 0.044
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "PriestBoots" in o.name]

    skirt_objs = build_medieval_robe_skirt(
        "PriestCassockSkirt",
        pel_c,
        waist_z=waist_z + 0.018,
        hem_z=hem_z,
        top_rx=max(0.146, w_rx + 0.024),
        top_ry=max(0.118, w_ry + 0.022),
        bot_rx=0.258,
        bot_ry=0.214,
        body_objs=leg_blockers,
        mat=mat_cassock,
        trim_mat=None,
        pleats=11,
        pleat_amp=0.017,
        seed=61,
    )
    for so in skirt_objs:
        hero.add_post_prop(so)

    # Crisp thin muted-gold embroidered hem piping cord hugging the cleared cassock hem!
    sk_vs = [v.co for v in skirt_objs[0].data.vertices]
    hem_pts = []
    for iu in range(36):
        ang = 2.0 * math.pi * iu / 36.0
        ca, sa = math.cos(ang), math.sin(ang)
        best_p, best_z = None, 1e9
        for p in sk_vs:
            dx, dy = p.x - pel_c.x, p.y - pel_c.y
            r = math.hypot(dx, dy)
            if r < 0.12:
                continue
            if (dx * ca + dy * sa) / r > 0.985 and p.z < best_z:
                best_z = p.z
                best_p = p
        if best_p is not None:
            ov = Vector((best_p.x - pel_c.x, best_p.y - pel_c.y, 0.0)).normalized()
            hem_pts.append(best_p + ov * 0.004 + Vector((0, 0, 0.010)))
    if len(hem_pts) >= 20:
        hem_pts.append(hem_pts[0].copy())
        bm_hp = bmesh.new()
        loft_tube(bm_hp, hem_pts, [0.0052] * len(hem_pts), segs=6, cap_start=False, cap_end=False)
        hero.add_post_prop(make_bmesh_obj("PriestCassockHemPiping", bm_hp, mat_gold, smooth=True))

    # 9. Wine-Crimson Front Ecclesiastical Stole (two richly embroidered parallel vertical panels w/ gold borders & crosses!)
    skirt_vs = [v.co for v in skirt_objs[0].data.vertices]
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        bm_st = bmesh.new()
        st_grid = []
        v_s = 12
        u_s = 4
        half_w = 0.029
        x_base = pel_c.x + sgn * 0.050
        for iv in range(v_s + 1):
            tv = iv / float(v_s)
            zs = waist_z - (waist_z - (hem_z + 0.055)) * tv
            xc = x_base + sgn * 0.016 * (tv ** 1.15)
            near_s = [p.y for p in skirt_vs if abs(p.z - zs) < 0.040 and abs(p.x - xc) < 0.036 and p.y < pel_c.y]
            ys = (min(near_s) if near_s else (pel_c.y - 0.140 - 0.080 * tv)) - 0.008
            row = []
            for iu in range(u_s + 1):
                tu = (iu / float(u_s)) * 2.0 - 1.0
                row.append(bm_st.verts.new(Vector((xc + tu * half_w, ys + 0.004 * (tu * tu), zs))))
            st_grid.append(row)
        for iv in range(v_s):
            for iu in range(u_s):
                bm_st.faces.new((st_grid[iv][iu], st_grid[iv][iu + 1], st_grid[iv + 1][iu + 1], st_grid[iv + 1][iu]))
        stole_obj = make_bmesh_obj(f"PriestStole_{lbl}", bm_st, mat_crimson, smooth=True)
        solidify_and_apply(stole_obj, 0.007, offset=1.0, smooth=True)
        hero.add_post_prop(stole_obj)

        # Gold border piping on outer & inner stole edges + small gold crosses near stole bottom!
        for e_sgn, elbl in ((-1.0, "In"), (1.0, "Out")):
            e_pts = []
            for iv in range(v_s + 1):
                tv = iv / float(v_s)
                zs = waist_z - (waist_z - (hem_z + 0.055)) * tv
                xc = x_base + sgn * 0.016 * (tv ** 1.15) + e_sgn * (half_w - 0.003)
                near_s = [p.y for p in skirt_vs if abs(p.z - zs) < 0.040 and abs(p.x - xc) < 0.036 and p.y < pel_c.y]
                ys = (min(near_s) if near_s else (pel_c.y - 0.140 - 0.080 * tv)) - 0.013
                e_pts.append(Vector((xc, ys, zs)))
            bm_ep = bmesh.new()
            loft_tube(bm_ep, e_pts, [0.0038] * len(e_pts), segs=5)
            hero.add_post_prop(make_bmesh_obj(f"PriestStoleTrim_{lbl}_{elbl}", bm_ep, mat_gold, smooth=True))

        # Subtle liturgical gold cross embroidered near bottom of each stole band
        z_cr = hem_z + 0.132
        x_cr = x_base + sgn * 0.014
        near_c = [p.y for p in skirt_vs if abs(p.z - z_cr) < 0.040 and abs(p.x - x_cr) < 0.036 and p.y < pel_c.y]
        y_cr = (min(near_c) if near_c else (pel_c.y - 0.205)) - 0.018
        hero.add_post_prop(add_faceted_box(f"PriestStoleCrossV_{lbl}", Vector((x_cr, y_cr, z_cr)), (0.0062, 0.0055, 0.040), None, mat_gold, bevel=0.001))
        hero.add_post_prop(add_faceted_box(f"PriestStoleCrossH_{lbl}", Vector((x_cr, y_cr, z_cr + 0.006)), (0.026, 0.0055, 0.0062), None, mat_gold, bevel=0.001))

    # 10. Leather Waist Sash / Belt + Hanging Silver Key Ring & Wax-Seal Pouch!
    belt_rx = max(0.156, w_rx + 0.032)
    belt_ry = max(0.128, w_ry + 0.030)
    pel_fwd = (bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0)))
    for bo in _build_post_waist_belt(
        "PriestWaistBelt", Vector((pel_c.x, pel_c.y, waist_z + 0.015)),
        belt_rx, belt_ry, 0.048, mat_leather, pel_fwd, buckle_mat=mat_gold, buckle_size=(0.042, 0.016, 0.048), thick=0.013,
    ):
        hero.add_post_prop(bo)
    for ho in _build_priest_hip_gear(pel_c, waist_z + 0.015, belt_rx, belt_ry, mat_silver, mat_leather, mat_wax, mat_gold):
        hero.add_post_prop(ho)

    # 11. Brass-Clasped Leather Parish Register Book cradled cleanly in hand.L & left forearm!
    hf_l = _measure_posed_hand_frame(hero, "L")
    for bko in _build_priest_register_book(hf_l, bones["farm.L"]["head"], mat_book_cov, mat_pages, mat_gold, mat_ribbon):
        hero.add_post_prop(bko)

    # 12. Gleaming Gold Signet Ring on Father Bernard's raised RIGHT open hand (ring finger)!
    hf_r = _measure_posed_hand_frame(hero, "R")
    r_f0 = _measure_body_fs_center(hero, {FINGER_SETS["R"]["ring"][0]})
    r_f1 = _measure_body_fs_center(hero, {FINGER_SETS["R"]["ring"][1]})
    ring_pos = r_f0.lerp(r_f1, 0.42)
    ring_axis = (r_f1 - r_f0)
    ring_axis = ring_axis.normalized() if ring_axis.length > 1e-5 else hf_r["finger_dir"]
    R_ring = _rot_from_z_axis(ring_axis, hf_r["palm_normal"])
    hero.add_post_prop(add_faceted_cylinder(
        "PriestSignetBand", ring_pos, 0.0082, 0.0082, 0.0085, R_ring, mat_gold_ring, segs=12, bevel=0.0015, smooth=True,
    ))
    hero.add_post_prop(add_sphere_part(
        "PriestSignetBezel", ring_pos - hf_r["palm_normal"] * 0.0085, 0.0068, mat_gold_ring,
        segs=10, rings=8, scale_vec=(1.1, 0.65, 1.2), rot_mat=R_ring,
    ))

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_village_priest", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=10200)


# ===========================================================================
# 2. NPC INQUISITOR — Valley Inquisitor / Valfoix Tribunal Magistrate
# ===========================================================================

def _build_inquisitor_biretta(hb, hs, mat_crimson, mat_black, mat_gold):
    """
    Sculpt a tall structured 14th-century crimson-and-black ecclesiastical biretta/cap:
    - Snug black corded lower brim hugging temples & brow cleanly,
    - Tall square-crowned crimson velvet body tapering gently outward toward the top corners,
    - 3 crisp raised dorsal crimson blades/ridges meeting at a central black-and-crimson pom tuft,
    - Subtle muted-gold corner piping!
    """
    objs = []
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    brow_z = hb["eye_z"] + hb["height"] * 0.160
    top_z = hb["max_z"] + 0.036 * hs

    # 1. Black Corded Lower Brim Band hugging skull cleanly
    bm_brim = bmesh.new()
    segs = 28
    brim_rings = []
    for rz_off, r_mul in ((0.0, 1.07), (0.014 * hs, 1.11), (0.028 * hs, 1.08)):
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            z_tilt = -0.013 * hs * max(0.0, sa)
            px = hc.x + ca * (hw * r_mul)
            py = hc.y + sa * (hd * r_mul) + 0.006 * hs
            ring.append(bm_brim.verts.new(Vector((px, py, brow_z + rz_off + z_tilt))))
        brim_rings.append(ring)
    for ri in range(len(brim_rings) - 1):
        ra, rb = brim_rings[ri], brim_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_brim.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    brim_obj = make_bmesh_obj("InquisitorBirettaBrim", bm_brim, mat_black, smooth=True)
    solidify_and_apply(brim_obj, 0.009 * hs, offset=1.0, smooth=True)
    objs.append(brim_obj)

    # 2. Structured Historical 14th-Century Flared Square-Crowned Crimson Velvet Biretta!
    bm_cap = bmesh.new()
    v_s = 8
    cap_rings = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        sq_blend = tv ** 1.05
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            r_oval_x = hw * 1.05
            r_oval_y = hd * 1.04
            sq_scale = min(1.42, 1.0 / max(abs(ca), abs(sa), 0.7071))
            rx = r_oval_x * (1.0 + 0.19 * tv) * (1.0 - sq_blend + sq_blend * (sq_scale * 0.88))
            ry = r_oval_y * (1.0 + 0.14 * tv) * (1.0 - sq_blend + sq_blend * (sq_scale * 0.88))
            z_tilt = -0.012 * hs * max(0.0, sa) * (1.0 - 0.55 * tv)
            # Pronounced 4-corner ecclesiastical biretta peaks!
            corner_peak = 0.022 * hs * (abs(math.sin(2.0 * a)) ** 2) * (tv ** 1.8)
            px = hc.x + ca * rx
            py = hc.y + sa * ry + 0.006 * hs
            pz = (brow_z + 0.022 * hs) + (top_z - (brow_z + 0.022 * hs)) * tv + z_tilt + corner_peak
            ring.append(bm_cap.verts.new(Vector((px, py, pz))))
        cap_rings.append(ring)

    for iv in range(v_s):
        ra, rb = cap_rings[iv], cap_rings[iv + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_cap.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    top_c = bm_cap.verts.new(Vector((hc.x, hc.y + 0.006 * hs, top_z + 0.002 * hs)))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_cap.faces.new((cap_rings[-1][k], cap_rings[-1][nk], top_c))
    objs.append(make_bmesh_obj("InquisitorBirettaBody", bm_cap, mat_crimson, smooth=True))

    # 3. Bold Raised Ecclesiastical Biretta Blades curving from central pom to the 4 flared corners!
    for bi, ang_deg in enumerate((45.0, 135.0, 225.0, 315.0)):
        rad_a = math.radians(ang_deg)
        dx, dy = math.cos(rad_a), math.sin(rad_a)
        p_in = Vector((hc.x + dx * 0.012 * hs, hc.y + 0.006 * hs + dy * 0.012 * hs, top_z + 0.010 * hs))
        p_out = Vector((hc.x + dx * (hw * 1.24), hc.y + 0.006 * hs + dy * (hd * 1.18), top_z + 0.026 * hs))
        mid = p_in.lerp(p_out, 0.52) + Vector((0, 0, 0.015 * hs))
        bm_bl = bmesh.new()
        loft_tube(bm_bl, [p_in, mid, p_out], [0.012 * hs, 0.015 * hs, 0.009 * hs], segs=6, aspect_x=0.50, aspect_y=1.65)
        objs.append(make_bmesh_obj(f"InquisitorBirettaBlade_{bi}", bm_bl, mat_crimson, smooth=True))

    # Crisp muted-gold corded piping ring at top of black rim band + central black pom tuft!
    bm_gp = bmesh.new()
    gp_pts = []
    for k in range(segs + 1):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        z_tilt = -0.013 * hs * max(0.0, sa)
        gp_pts.append(Vector((hc.x + ca * hw * 1.13, hc.y + 0.006 * hs + sa * hd * 1.13, brow_z + 0.026 * hs + z_tilt)))
    loft_tube(bm_gp, gp_pts, [0.0044 * hs] * len(gp_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("InquisitorBirettaGoldCord", bm_gp, mat_gold, smooth=True))

    objs.append(add_sphere_part(
        "InquisitorBirettaPom", Vector((hc.x, hc.y + 0.006 * hs, top_z + 0.022 * hs)),
        0.017 * hs, mat_black, segs=10, rings=8, scale_vec=(1.1, 1.1, 0.80),
    ))
    return objs


def _build_inquisitor_wolf_fur_collar(neck_pos, sh_L, sh_R, mat_fur_mid, mat_fur_dark, mat_fur_light):
    """Build a lush, symmetric dark wolf-fur collar & front coat-lapel mantle framing the neck, shoulders & steel cuirass!"""
    objs = []
    rng = random.Random(62)
    sh_mid = (sh_L + sh_R) * 0.5
    # Align collar local X/Y with the posed shoulder line so BOTH left & right front lapels sit 100% symmetrically proud of the coat!
    right_ax = Vector((sh_L.x - sh_R.x, sh_L.y - sh_R.y, 0.0)).normalized()
    back_ax = Vector((-right_ax.y, right_ax.x, 0.0)).normalized()
    if back_ax.y < 0:
        back_ax = -back_ax
    c = Vector((neck_pos.x * 0.5 + sh_mid.x * 0.5, neck_pos.y * 0.5 + sh_mid.y * 0.5, neck_pos.z + 0.016)) - back_ax * 0.016
    sh_hw = max(0.195, (sh_L - sh_R).length * 0.5 + 0.036)

    bm_roll = bmesh.new()
    n_pts = 28
    pts, rads = [], []
    for i in range(n_pts):
        t = i / float(n_pts - 1)
        ang = math.radians(-148.0 + 296.0 * t)  # 0 = back (+back_ax), +-90 = shoulders, +-148 = front lapels flanking steel cuirass!
        ca, sa = math.cos(ang), math.sin(ang)
        is_front_lapel = max(0.0, -ca)
        rx = sh_hw * (0.60 + 0.36 * abs(sa)) * (1.0 - 0.18 * (is_front_lapel ** 1.5))
        ry = 0.138 + 0.030 * is_front_lapel
        z_drop = -0.170 * (is_front_lapel ** 1.22) + 0.022 * max(0.0, ca)
        pt = c + right_ax * (sa * rx) + back_ax * (ca * ry) + Vector((0.0, 0.0, z_drop))
        pts.append(pt)
        rads.append(0.034 + 0.015 * math.sin(t * math.pi))
    loft_tube(bm_roll, pts, rads, segs=10, aspect_x=1.25, aspect_y=0.95)
    objs.append(make_bmesh_obj("InquisitorFurCollarBase", bm_roll, mat_fur_mid, smooth=True))

    # Shingled shaggy wolf-fur clumps all around front lapels, shoulders & back (3 tonal layers!)
    bms = [bmesh.new(), bmesh.new(), bmesh.new()]
    for ci in range(48):
        t = (ci + 0.5) / 48.0
        idx_f = t * (n_pts - 1)
        i0 = min(n_pts - 2, int(idx_f))
        p_root = pts[i0].lerp(pts[i0 + 1], idx_f - i0)
        out_xy = Vector((p_root.x - c.x, p_root.y - c.y, 0.0))
        out_xy = out_xy.normalized() if out_xy.length > 1e-4 else back_ax
        d_vec = (out_xy * 0.48 + Vector((0, 0, -0.88)) + Vector((rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), 0.0))).normalized()
        out_n = (out_xy * 0.88 + Vector((0, 0, 0.48))).normalized()
        _add_shaggy_fur_clump(
            bms[ci % 3],
            p_root + out_xy * 0.018 + Vector((0, 0, 0.008)),
            d_vec, out_n,
            length=rng.uniform(0.084, 0.124),
            width=rng.uniform(0.032, 0.046),
            thick=rng.uniform(0.020, 0.028),
            curl=rng.uniform(0.14, 0.28),
        )
    for bi, (bm, mat_f, lbl) in enumerate(zip(bms, (mat_fur_mid, mat_fur_dark, mat_fur_light), ("Mid", "Dark", "Light"))):
        objs.append(make_bmesh_obj(f"InquisitorFurClumps_{lbl}", bm, mat_f, smooth=True))

    return objs


def _build_inquisitor_tribunal_scepter(hand_R_frame, base_top_z, mat_steel, mat_steel_hi, mat_brass, mat_wrap):
    """
    Build the ornate iron-headed Rod of Office / Tribunal Scepter held vertically in hand.R:
    - Tapered steel staff shaft resting cleanly just above/on the cobblestone base or held firmly upright,
    - Wrapped leather grip seated right inside hand.R's curled palm,
    - Fluted brass collars & knops,
    - Gothic 6-flanged iron Tribunal Mace/Scepter Head crowned with an iron-and-brass Justice Cross finial!
    """
    objs = []
    grip_c = hand_R_frame["grip_center"]
    # Vertical authoritative posture with a very slight commanding outward lean
    butt_pt = Vector((grip_c.x - 0.018, grip_c.y - 0.008, base_top_z + 0.002))
    axis = (grip_c - butt_pt).normalized()
    top_pt = grip_c + axis * 0.44
    R = _rot_from_z_axis(axis, Vector((1.0, 0.0, 0.0)))

    def _spt(dist_from_grip, lx=0.0, ly=0.0):
        return grip_c + axis * dist_from_grip + (R @ Vector((lx, ly, 0.0)))

    # 1. Main Steel Rod Shaft (from iron butt spike up to scepter head)
    shaft_len = (top_pt - butt_pt).length
    shaft_mid = butt_pt.lerp(top_pt, 0.5)
    objs.append(add_faceted_cylinder(
        "InqScepterShaft", shaft_mid, 0.0135, 0.0145, shaft_len, R, mat_steel, segs=12, bevel=0.002, smooth=True,
    ))
    # Iron ferrule & blunt butt shoe resting firmly on the cobbles
    objs.append(add_faceted_cylinder(
        "InqScepterButt", butt_pt + axis * 0.025, 0.011, 0.017, 0.052, R, mat_steel_hi, segs=10, bevel=0.002, smooth=True,
    ))
    # Dark wrapped leather grip flush inside hand.R
    objs.append(add_faceted_cylinder(
        "InqScepterGrip", grip_c, 0.0162, 0.0162, 0.118, R, mat_wrap, segs=12, bevel=0.002, smooth=True,
    ))
    # Ornate Brass Knops & Collars framing the grip and scepter neck
    for ki, d_off in enumerate((-0.072, 0.072, 0.215, 0.305)):
        objs.append(add_sphere_part(
            f"InqScepterKnop_{ki}", _spt(d_off), 0.022 if ki == 3 else 0.019, mat_brass,
            segs=12, rings=8, scale_vec=(1.0, 1.0, 0.70), rot_mat=R,
        ))
    objs.append(add_faceted_cylinder(
        "InqScepterUpperSleeve", _spt(0.260), 0.017, 0.020, 0.085, R, mat_steel_hi, segs=10, bevel=0.002, smooth=True,
    ))

    # 2. Ornate 6-Flanged Gothic Iron Tribunal Head
    head_c = _spt(0.382)
    objs.append(add_faceted_cylinder(
        "InqScepterHeadCore", head_c, 0.020, 0.022, 0.130, R, mat_steel, segs=12, bevel=0.003, smooth=True,
    ))
    bm_fl = bmesh.new()
    for fi in range(6):
        ang = 2.0 * math.pi * fi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        r_dir = R @ Vector((ca, sa, 0.0))
        t_dir = R @ Vector((-sa, ca, 0.0))
        ht = 0.0042  # half flange thickness
        # Crisp stepped gothic flange silhouette (lower notch, wide pointed peak, upper taper)
        prof = [
            (-0.062, 0.018),
            (-0.036, 0.044),
            ( 0.002, 0.056),
            ( 0.038, 0.046),
            ( 0.064, 0.020),
        ]
        front_v, back_v = [], []
        for dz_p, rad_p in prof:
            bp = head_c + axis * dz_p + r_dir * rad_p
            front_v.append(bm_fl.verts.new(bp + t_dir * ht))
            back_v.append(bm_fl.verts.new(bp - t_dir * ht))
        # Inner core spine vertices
        in_f0 = bm_fl.verts.new(head_c + axis * (-0.062) + r_dir * 0.012 + t_dir * ht)
        in_f1 = bm_fl.verts.new(head_c + axis * ( 0.064) + r_dir * 0.012 + t_dir * ht)
        in_b0 = bm_fl.verts.new(head_c + axis * (-0.062) + r_dir * 0.012 - t_dir * ht)
        in_b1 = bm_fl.verts.new(head_c + axis * ( 0.064) + r_dir * 0.012 - t_dir * ht)

        bm_fl.faces.new([in_f0] + front_v + [in_f1])
        bm_fl.faces.new(list(reversed([in_b0] + back_v + [in_b1])))
        for pi in range(len(prof) - 1):
            bm_fl.faces.new((front_v[pi], front_v[pi + 1], back_v[pi + 1], back_v[pi]))
        bm_fl.faces.new((in_f0, in_b0, back_v[0], front_v[0]))
        bm_fl.faces.new((front_v[-1], back_v[-1], in_b1, in_f1))
    objs.append(make_bmesh_obj("InqScepterFlanges", bm_fl, mat_steel_hi, smooth=False))

    # 3. Brass Crown Collar + Gothic Tribunal Cross & Spike Finial atop the Scepter!
    objs.append(add_faceted_cylinder(
        "InqScepterCrownRing", _spt(0.456), 0.025, 0.021, 0.022, R, mat_brass, segs=12, bevel=0.002, smooth=True,
    ))
    fin_c = _spt(0.518)
    objs.append(add_faceted_box("InqScepterFinialCrossV", fin_c, (0.011, 0.010, 0.110), R, mat_brass, bevel=0.002))
    objs.append(add_faceted_box("InqScepterFinialCrossH", fin_c + axis * 0.012, (0.068, 0.010, 0.011), R, mat_brass, bevel=0.002))
    objs.append(add_sphere_part("InqScepterFinialOrb", fin_c + axis * 0.012, 0.014, mat_steel_hi, segs=10, rings=8))
    return objs


def _build_inquisitor_writ_scroll(hand_L_frame, mat_parchment, mat_parchment_d, mat_wax, mat_ribbon):
    """Build a rolled parchment Inquisition Writ clutched cleanly in hand.L with dangling crimson wax seals!"""
    objs = []
    grip_c = hand_L_frame["grip_center"]
    axis = hand_L_frame["grip_axis"].normalized()
    # Slightly angle scroll forward/upward so its parchment roll & dangling wax seals read clearly from front & 3/4!
    scroll_dir = (axis * 0.72 + Vector((0.35, -0.35, 0.55))).normalized()
    R = _rot_from_z_axis(scroll_dir, Vector((0.0, 0.0, 1.0)))

    # Main rolled parchment cylinder + hollow recessed spiral ends!
    objs.append(add_faceted_cylinder(
        "InqWritScrollBody", grip_c, 0.021, 0.022, 0.235, R, mat_parchment, segs=14, bevel=0.002, smooth=True,
    ))
    for sgn, lbl in ((-1.0, "Bot"), (1.0, "Top")):
        objs.append(add_faceted_cylinder(
            f"InqWritScrollCore_{lbl}", grip_c + scroll_dir * (sgn * 0.114),
            0.013, 0.013, 0.012, R, mat_parchment_d, segs=12, bevel=0.001, smooth=True,
        ))
    # Rolled outer parchment lip flap along the scroll
    objs.append(add_faceted_box(
        "InqWritScrollFlap", grip_c + (R @ Vector((0.019, 0.0, 0.0))),
        (0.006, 0.012, 0.228), R, mat_parchment_d, bevel=0.0015,
    ))
    # Crimson silk binding bands around scroll above & below hand
    for bi, b_off in enumerate((-0.056, 0.058)):
        objs.append(add_faceted_cylinder(
            f"InqWritBand_{bi}", grip_c + scroll_dir * b_off,
            0.0235, 0.0235, 0.012, R, mat_ribbon, segs=14, bevel=0.0015, smooth=True,
        ))

    # Two Dangling Crimson Silk Ribbons & Heavy Wax Seals hanging down vertically from the lower scroll!
    seal_anchor = grip_c - scroll_dir * 0.056 + Vector((0.0, -0.016, -0.010))
    for si, (dx, dy, drop, r_wax) in enumerate(((-0.014, -0.008, 0.115, 0.019), (0.018, 0.006, 0.088, 0.015))):
        p0 = seal_anchor
        p1 = seal_anchor + Vector((dx * 0.55, dy * 0.55 - 0.006, -drop * 0.5))
        p2 = seal_anchor + Vector((dx, dy, -drop))
        bm_sr = bmesh.new()
        loft_tube(bm_sr, [p0, p1, p2], [0.0048, 0.0052, 0.0046], segs=6, aspect_x=1.4, aspect_y=0.35)
        objs.append(make_bmesh_obj(f"InqWritSealRibbon_{si}", bm_sr, mat_ribbon, smooth=True))
        objs.append(add_faceted_cylinder(
            f"InqWritWaxSeal_{si}", p2 + Vector((0, 0, -0.006)),
            r_wax, r_wax * 0.94, 0.008, rot_deg(85, 0, 18 * (1 if si == 0 else -1)),
            mat_wax, segs=14, bevel=0.002, smooth=True,
        ))
    return objs


def build_npc_inquisitor(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="heroic",
        height_mult=1.04,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.80},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — heavy black inquisitorial coat, burnished dark steel cuirass, crimson biretta & sash, dark wolf fur
    mat_coat      = make_pbr_mat("InqCoat",       "#1c1e24", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_coat_trim = make_pbr_mat("InqCoatTrim",   "#581b22", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_crimson   = make_pbr_mat("InqCrimson",    "#681b22", metallic=0.0,  roughness=0.78, mobile_mat_type=0)
    mat_biretta_b = make_pbr_mat("InqBirettaBlk", "#16171c", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_steel     = make_pbr_mat("InqSteel",      "#525a66", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_steel_hi  = make_pbr_mat("InqSteelHi",    "#68727e", metallic=0.86, roughness=0.30, mobile_mat_type=1)
    mat_brass     = make_pbr_mat("InqBrass",      "#a88438", metallic=0.80, roughness=0.34, mobile_mat_type=1)
    mat_fur_mid   = make_pbr_mat("InqFurMid",     "#48423d", metallic=0.0,  roughness=0.90, mobile_mat_type=0)
    mat_fur_dark  = make_pbr_mat("InqFurDark",    "#2e2a27", metallic=0.0,  roughness=0.90, mobile_mat_type=0)
    mat_fur_light = make_pbr_mat("InqFurLight",   "#625b54", metallic=0.0,  roughness=0.90, mobile_mat_type=0)
    mat_leather   = make_pbr_mat("InqLeather",    "#261e1a", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_boot_cuff = make_pbr_mat("InqBootCuff",   "#342923", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_sole      = make_pbr_mat("InqSole",       "#151210", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_parchment = make_pbr_mat("InqParchment",  "#d8ccb0", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_parch_d   = make_pbr_mat("InqParchmentD", "#b2a283", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_wax       = make_pbr_mat("InqWax",        "#861b22", metallic=0.0,  roughness=0.48, mobile_mat_type=0)
    mat_ribbon    = make_pbr_mat("InqRibbon",     "#741820", metallic=0.0,  roughness=0.78, mobile_mat_type=0)
    mat_hair      = make_pbr_mat("InqHairGrey",   "#585654", metallic=0.0,  roughness=0.84, mobile_mat_type=0)

    # 1. Severe, gaunt, cold-eyed older inquisitor face UV texture + dark breeches + leather-gloved hands
    c_coat    = hex_rgb01("#1c1e24")
    c_breech  = hex_rgb01("#2a2c33")
    c_glove   = hex_rgb01("#261e1a")
    c_skin    = hex_rgb01("#c3a58e")
    c_skin_sh = hex_rgb01("#8a6d5a")
    c_hair    = hex_rgb01("#585654")
    c_brow    = hex_rgb01("#3b3735")
    c_lip     = hex_rgb01("#8e625a")

    def paint_inquisitor(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_coat
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_legs = (Z < 0.88) & (~is_head) & (~is_hands)

        rgb[is_legs] = c_breech
        rgb[is_hands] = c_glove
        rgb[is_head | ((Z > 1.39) & (~is_hands))] = c_skin

        # Cropped iron-grey hair at back & temples tucked beneath biretta
        scalp = is_head & ((Zf > 1.608) | (Y > -0.025) | ((ax > 0.060) & (Zf > 1.545)))
        rgb[scalp] = c_hair

        front_h = is_head & (Y < -0.045)
        # Smooth Gaussian gaunt hollowed cheekbones & deep stern eye-sockets (ZERO hard rectangular patches!)
        gaunt_w = np.exp(-(((ax - 0.046) / 0.017) ** 2 + ((Zf - 1.518) / 0.022) ** 2))
        gaunt_w = np.where(front_h, gaunt_w * 0.34, 0.0)
        rgb = rgb * (1.0 - gaunt_w[..., None]) + c_skin_sh * gaunt_w[..., None]

        eye_w = np.exp(-(((ax - 0.031) / 0.017) ** 2 + ((Zf - 1.570) / 0.014) ** 2))
        eye_w = np.where(front_h, eye_w * 0.30, 0.0)
        rgb = rgb * (1.0 - eye_w[..., None]) + c_skin_sh * eye_w[..., None]

        # Subtle stern glabellar frown & nasolabial furrows
        frown_v = front_h & (np.abs(ax - 0.0055) < 0.0018) & (Zf > 1.582) & (Zf < 1.606) & (Y < -0.100)
        naso_l = front_h & (np.abs((ax - 0.021) - (1.536 - Zf) * 0.36) < 0.0022) & (Zf > 1.498) & (Zf < 1.536) & (Y < -0.098)
        fore_cr = front_h & (ax < 0.034) & (np.abs(Zf - 1.604) < 0.0018) & (Y < -0.098)
        rgb[frown_v | naso_l | fore_cr] = rgb[frown_v | naso_l | fore_cr] * 0.68 + c_skin_sh * 0.32

        # Severe angled dark-grey brows
        brow_z = 1.586 + 0.009 * np.clip((ax - 0.010) / 0.042, 0.0, 1.0)
        brows = front_h & (ax > 0.010) & (ax < 0.054) & (np.abs(Zf - brow_z) < 0.0044) & (Y < -0.098)
        rgb[brows] = c_brow
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.56 + c_skin_sh * 0.44

        # Tight thin austere mouth
        lips = front_h & (ax < 0.024) & (Zf >= 1.500) & (Zf <= 1.508) & (Y < -0.106)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_inquisitor", paint_inquisitor, res=1024, roughness=0.82, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#ecebe6", iris_hex="#687a86", pupil_hex="#101216")

    # 2. Tall Black-Brown Leather Riding Boots with Folded Cuffs & Steel Straps
    hero.build_fitted_boots(
        "InqRidingBoots", mat_leather, top_z=0.42, cuff_flare=0.016,
        sole_mat=mat_sole, trim_mat=mat_boot_cuff, trim_band=0.055,
    )
    for bz, blbl in ((0.18, "Low"), (0.31, "Hi")):
        hero.extract_shell(
            f"InqBootStrap_{blbl}",
            lambda rx, ry, rz, fs, bz=bz: (bz <= rz <= bz + 0.024) and (fs in (14, 15, 16)),
            mat_steel, offset=0.013, thickness=0.006, smooth_iters=2,
        )

    # 3. Dark Burnished-Steel Chest Cuirass & Gorget worn beneath the open Heavy Black Inquisitorial Coat!
    hero.extract_shell(
        "InqSteelCuirass",
        lambda rx, ry, rz, fs: (0.97 <= rz <= 1.405) and (fs in (1, 18, 19)) and (ry < 0.05) and (abs(rx) < 0.175),
        mat_steel, offset=0.012, thickness=0.013, smooth_iters=3,
    )
    # Tapered central steel cuirass keel ridge hugging sternum smoothly from top to bottom!
    fy_cuir_top = _measure_front_surface_y(hero, 0.0, 1.34 * hs) - 0.022 * hs
    fy_cuir_mid = _measure_front_surface_y(hero, 0.0, 1.20 * hs) - 0.026 * hs
    fy_cuir_low = _measure_front_surface_y(hero, 0.0, 1.07 * hs) - 0.022 * hs
    fy_cuir_bot = _measure_front_surface_y(hero, 0.0, 1.00 * hs) - 0.014 * hs
    bm_keel = bmesh.new()
    loft_tube(
        bm_keel,
        [
            Vector((0, fy_cuir_top, 1.34 * hs)),
            Vector((0, fy_cuir_mid, 1.20 * hs)),
            Vector((0, fy_cuir_low, 1.07 * hs)),
            Vector((0, fy_cuir_bot, 1.00 * hs)),
        ],
        [0.003 * hs, 0.009 * hs, 0.007 * hs, 0.002 * hs],
        segs=4, aspect_x=0.70, aspect_y=1.05,
    )
    hero.attach_rigid_to_bone(make_bmesh_obj("InqCuirassKeel", bm_keel, mat_steel_hi, smooth=False), "chest")

    # Articulated burnished steel gorget collar covering collarbones cleanly (ZERO skin gaps!)
    hero.extract_shell(
        "InqSteelGorget",
        lambda rx, ry, rz, fs: (1.355 <= rz <= 1.448) and (fs in (1, 17, 22)) and (abs(rx) < 0.145),
        mat_steel_hi, offset=0.014, thickness=0.011, smooth_iters=3,
    )
    # Subtle brass rivets aligned cleanly along the gorget rim!
    for ri, rx_r in enumerate((-0.072, -0.034, 0.034, 0.072)):
        rz_r = 1.375 - abs(rx_r) * 0.18
        ry_r = _measure_front_surface_y(hero, rx_r * hs, rz_r * hs) - 0.024 * hs
        hero.attach_rigid_to_bone(
            add_sphere_part(f"InqGorgetRivet_{ri}", Vector((rx_r * hs, ry_r, rz_r * hs)), 0.0052 * hs, mat_brass, segs=7, rings=5),
            "chest",
        )

    # 4. Heavy Black Inquisitorial Long Coat Torso Lapels, Sleeves & Leather Gauntlet Cuffs!
    # Open-front coat panels framing the exposed dark steel cuirass cleanly on left/right sides & full back!
    hero.extract_shell(
        "InqCoatUpper",
        lambda rx, ry, rz, fs: (
            (0.90 <= rz <= 1.425)
            and (fs in (1, 18, 19))
            and not (ry < -0.015 and abs(rx) < (0.092 + 0.025 * max(0.0, (rz - 1.15) / 0.25)))
        ),
        mat_coat, offset=0.022, thickness=0.013, smooth_iters=3,
    )
    # Coat sleeves + flared leather gauntlet cuffs over forearms
    hero.extract_shell(
        "InqCoatSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R)) and (rz >= 0.99),
        mat_coat, offset=0.012, thickness=0.011, smooth_iters=3,
    )
    hero.extract_shell(
        "InqGauntlets",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.87 <= rz <= 1.045),
        mat_leather, offset=0.011, thickness=0.010, cuff_z_band=(0.99, 1.045), cuff_flare=0.016, smooth_iters=3,
    )
    # Steel cuff trim bands on gauntlets
    hero.extract_shell(
        "InqGauntletTrim",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (1.020 <= rz <= 1.048),
        mat_steel_hi, offset=0.018, thickness=0.006, cuff_z_band=(1.020, 1.048), cuff_flare=0.016, smooth_iters=2,
    )

    # 5. Cropped Iron-Grey Nape Hair + Tall Structured Crimson-and-Black Ecclesiastical Biretta Cap!
    hero.extract_shell(
        "InqNapeHair",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and ((rz - dz) >= 1.505) and ((rz - dz) <= 1.605) and (ry > -0.045),
        mat_hair, offset=0.004, thickness=0.009, smooth_iters=2,
    )
    for bo in _build_inquisitor_biretta(hb, hs, mat_crimson, mat_biretta_b, mat_brass):
        hero.attach_rigid_to_bone(bo, "head")

    # 6. POSE: Imposing, Rigid, Authoritative Valley Inquisitor
    #    - hand.R holding ornate iron-headed Rod of Office / Tribunal Scepter vertically
    #    - hand.L clutching rolled parchment Inquisition Writ w/ dangling crimson wax seals
    pose_angles = {
        "pelvis": ( 0, -4, 0),
        "spine":  ( 2, -2, 0),
        "chest":  ( 2, -2, 0),
        "neck":   (-2,  5, 0),
        "head":   (-3,  6, 0),  # Cold slightly elevated chin of stern tribunal judgment!
    }
    ik_targets = {
        "leg.L": {"target": ( 0.160 * hs, -0.030 * hs, 0.075 * hs), "pole": ( 0.22 * hs, -0.68 * hs, 0.48 * hs)},
        "leg.R": {"target": (-0.165 * hs,  0.025 * hs, 0.075 * hs), "pole": (-0.23 * hs, -0.64 * hs, 0.48 * hs)},
        "arm.R": {
            "target": (-0.345 * hs, -0.225 * hs, 1.075 * hs),
            "pole":   (-0.460 * hs,  0.190 * hs, 1.020 * hs),
            "hand_euler": (6, 8, -10),
        },
        "arm.L": {
            "target": ( 0.265 * hs, -0.260 * hs, 1.115 * hs),
            "pole":   ( 0.430 * hs,  0.160 * hs, 1.000 * hs),
            "hand_euler": (16, -24, 14),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.90,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.028 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 18.0, "R": -12.0},
    )

    # 7. Recenter XY & seat soles firmly on circular cobblestone base
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Inquisitor", radius=0.44, height=0.090, style="cobble", seed=62)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 8. Dark Wolf-Fur Collar Trim framing the Inquisitor's Coat & Steel Cuirass!
    for fo in _build_inquisitor_wolf_fur_collar(
        bones["neck"]["head"], bones["uarm.L"]["head"], bones["uarm.R"]["head"],
        mat_fur_mid, mat_fur_dark, mat_fur_light,
    ):
        hero.add_post_prop(fo)

    # 9. Dramatic Flared Split Black Coat-Tails with Deep Crimson Piping (ZERO leg/boot clipping!)
    waist_z = bones["pelvis"]["tail"].z - 0.012
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    hem_z = base_top_z + 0.145  # Shows tall leather riding boots cleanly below the sweeping coat-tails!
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "InqRidingBoots" in o.name]

    coat_tails = _build_split_coat_tails(
        "InqCoatTails",
        pel_c,
        waist_z=waist_z + 0.015,
        hem_z=hem_z,
        top_rx=max(0.168, w_rx + 0.038),
        top_ry=max(0.136, w_ry + 0.032),
        bot_rx=0.310,
        bot_ry=0.256,
        body_objs=leg_blockers,
        mat=mat_coat,
        piping_mat=mat_coat_trim,
        gap_top_deg=16.0,
        gap_bot_deg=44.0,
        pleats=9,
        pleat_amp=0.022,
        back_vent=True,
    )
    for co in coat_tails:
        hero.add_post_prop(co)

    # 10. Crimson Waist Sash + Black Leather Over-Belt with Forged Steel Belt Buckle + Hanging Brass Scroll Tube!
    pel_fwd = (bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0)))
    sash_rx = max(0.172, w_rx + 0.042)
    sash_ry = max(0.140, w_ry + 0.036)
    for so in _build_post_waist_belt(
        "InqCrimsonSash", Vector((pel_c.x, pel_c.y, waist_z + 0.016)),
        sash_rx, sash_ry, 0.072, mat_crimson, pel_fwd, buckle_mat=None, thick=0.011,
    ):
        hero.add_post_prop(so)
    for bo in _build_post_waist_belt(
        "InqLeatherBelt", Vector((pel_c.x, pel_c.y, waist_z + 0.018)),
        sash_rx + 0.008, sash_ry + 0.008, 0.042, mat_leather, pel_fwd,
        buckle_mat=mat_steel_hi, buckle_size=(0.048, 0.018, 0.052), thick=0.012,
    ):
        hero.add_post_prop(bo)

    # Hanging crimson sash tail draping down his left-front thigh (clear of split coat front)
    st_pts = [
        Vector((pel_c.x + 0.068, pel_c.y - sash_ry - 0.012, waist_z + 0.005)),
        Vector((pel_c.x + 0.082, pel_c.y - sash_ry - 0.022, waist_z - 0.115)),
        Vector((pel_c.x + 0.095, pel_c.y - sash_ry - 0.028, waist_z - 0.235)),
    ]
    bm_st = bmesh.new()
    loft_tube(bm_st, st_pts, [0.022, 0.025, 0.028], segs=6, aspect_x=1.45, aspect_y=0.28)
    hero.add_post_prop(make_bmesh_obj("InqCrimsonSashTail", bm_st, mat_crimson, smooth=True))

    # 11. Ornate Iron-Headed Rod of Office / Tribunal Scepter gripped vertically in hand.R!
    hf_r = _measure_posed_hand_frame(hero, "R")
    for sro in _build_inquisitor_tribunal_scepter(hf_r, base_top_z, mat_steel, mat_steel_hi, mat_brass, mat_leather):
        hero.add_post_prop(sro)

    # 12. Rolled Parchment Inquisition Writ w/ Dangling Crimson Wax Seals gripped cleanly in hand.L!
    hf_l = _measure_posed_hand_frame(hero, "L")
    for wo in _build_inquisitor_writ_scroll(hf_l, mat_parchment, mat_parch_d, mat_wax, mat_ribbon):
        hero.add_post_prop(wo)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_inquisitor", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=10200)


# ===========================================================================
# 3. NPC BLACKSMITH — Valfoix Master Blacksmith / Armorer
# ===========================================================================

def _build_blacksmith_hair_and_braided_beard(hero, hb, hs, dz, mat_hair, mat_hair_hi, mat_brass):
    """Sculpt cohesive thick shaggy dark-brown master-smith hair + full broad beard with clean braided central tail & brass ring!"""
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5

    # 1. Thick Cohesive Shaggy Dark-Brown Hair Base Volume hugging crown, temples & nape (ZERO floating dreadlock noodles!)
    hero.extract_shell(
        "SmithHairCap",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and (
            ((rz - dz) > 1.602)
            or ((rz - dz) > 1.535 and ry > -0.052)
            or ((rz - dz) > 1.472 and ry > -0.005)
        ),
        mat_hair, offset=0.006, thickness=0.018, smooth_iters=4,
    )
    # Integrated overlapping sculpted shaggy hair locks hugging tight to the hair shell around brow, sides & nape!
    bm_h1, bm_h2 = bmesh.new(), bmesh.new()
    for i in range(11):
        ang = math.radians(-118.0 + 236.0 * (i / 10.0))  # 0 = back (+Y), +-118 = ears/temples (no loose hanging face-front noodles!)
        ca, sa = math.cos(ang), math.sin(ang)
        is_side = (ca < 0.05)
        p0 = Vector((hc.x + sa * hw * 0.72, hc.y + ca * hd * 0.72, hb["max_z"] - 0.012 * hs))
        p1 = Vector((hc.x + sa * hw * 0.99, hc.y + ca * hd * 0.98, hc.z + 0.030 * hs))
        drop_z = (0.018 if is_side else 0.082) * hs
        p2 = Vector((hc.x + sa * hw * 1.02, hc.y + ca * hd * 1.02, hc.z - drop_z))
        p3 = Vector((hc.x + sa * hw * 0.94, hc.y + ca * hd * 1.00, hc.z - drop_z - (0.014 if is_side else 0.036) * hs))
        target_bm = bm_h1 if (i % 2 == 0) else bm_h2
        loft_tube(target_bm, [p0, p1, p2, p3], [0.011 * hs, 0.014 * hs, 0.013 * hs, 0.005 * hs], segs=6, aspect_x=1.55, aspect_y=0.52)
    # Soft side-swept forehead fringe hugging brow cleanly
    for sgn in (-1.0, 1.0):
        b0 = Vector((hc.x + sgn * 0.012 * hs, hb["min_y"] + 0.044 * hs, hb["max_z"] - 0.020 * hs))
        b1 = Vector((hc.x + sgn * 0.048 * hs, hb["min_y"] + 0.028 * hs, hb["eye_z"] + 0.046 * hs))
        b2 = Vector((hc.x + sgn * 0.070 * hs, hb["min_y"] + 0.046 * hs, hb["eye_z"] + 0.024 * hs))
        loft_tube(bm_h2, [b0, b1, b2], [0.010 * hs, 0.010 * hs, 0.0045 * hs], segs=6, aspect_x=1.45, aspect_y=0.50)

    hero.attach_rigid_to_bone(make_bmesh_obj("SmithShaggyHairA", bm_h1, mat_hair, smooth=True), "head")
    hero.attach_rigid_to_bone(make_bmesh_obj("SmithShaggyHairB", bm_h2, mat_hair_hi, smooth=True), "head")

    # 2. Full Broad Master-Smith Beard + Handlebar Mustache + Clean Tapered Braided Beard Tail w/ Brass Ring!
    hero.extract_shell(
        "SmithBeardBase",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            (ry < -0.042)
            and ((rz - dz) >= 1.438)
            and ((rz - dz) <= 1.502 + 0.042 * min(1.0, max(0.0, (abs(rx) - 0.022) / 0.040)))
            and (abs(rx) < 0.076)
        ),
        mat_hair, offset=0.005, thickness=0.014, smooth_iters=3,
    )

    chin_y = hb["min_y"] + 0.018 * hs
    chin_z = hb["min_z"] + 0.016 * hs
    bm_bd = bmesh.new()
    # Cohesive sculpted cheek & jaw beard volume sweeping smoothly down to a broad master-smith beard!
    for bi in range(7):
        tu = (bi / 6.0) * 2.0 - 1.0  # -1..+1 across jaw
        p0 = Vector((hc.x + tu * 0.064 * hs, chin_y + abs(tu) * 0.034 * hs, chin_z + 0.040 * hs * abs(tu) + 0.010 * hs))
        p1 = Vector((hc.x + tu * 0.050 * hs, chin_y - 0.008 * hs + abs(tu) * 0.020 * hs, chin_z - 0.022 * hs))
        p2 = Vector((hc.x + tu * 0.028 * hs, chin_y - 0.012 * hs + abs(tu) * 0.014 * hs, chin_z - (0.078 - 0.024 * abs(tu)) * hs))
        loft_tube(bm_bd, [p0, p1, p2], [0.016 * hs, 0.019 * hs, 0.010 * hs], segs=7, aspect_x=1.30, aspect_y=0.72)

    # Thick sculpted handlebar mustache!
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_bd,
            [
                Vector((hc.x + sgn * 0.004 * hs, chin_y - 0.010 * hs, chin_z + 0.058 * hs)),
                Vector((hc.x + sgn * 0.025 * hs, chin_y - 0.006 * hs, chin_z + 0.052 * hs)),
                Vector((hc.x + sgn * 0.044 * hs, chin_y + 0.008 * hs, chin_z + 0.036 * hs)),
            ],
            [0.0095 * hs, 0.0105 * hs, 0.0055 * hs],
            segs=7, aspect_x=1.2, aspect_y=0.72,
        )
    hero.attach_rigid_to_bone(make_bmesh_obj("SmithFullBeard", bm_bd, mat_hair, smooth=True), "head")

    # Clean, symmetrical woven central beard braid hanging smoothly below chin + brass clasp ring!
    bm_br = bmesh.new()
    for sgn in (-1.0, 1.0):
        b_pts = []
        b_rads = []
        for k in range(8):
            u = k / 7.0
            zw = chin_z - (0.048 + 0.078 * u) * hs
            xw = hc.x + sgn * (0.0085 * math.cos(u * math.pi * 2.5)) * hs
            yw = chin_y - (0.016 + 0.003 * math.sin(u * math.pi * 2.5)) * hs
            b_pts.append(Vector((xw, yw, zw)))
            b_rads.append((0.0135 * (1.0 - 0.42 * u)) * hs)
        loft_tube(bm_br, b_pts, b_rads, segs=7)
    hero.attach_rigid_to_bone(make_bmesh_obj("SmithBeardBraid", bm_br, mat_hair_hi, smooth=True), "head")

    # Gleaming brass beard-tie ring clamping the braid cleanly!
    hero.attach_rigid_to_bone(
        add_faceted_cylinder(
            "SmithBeardBrassRing", Vector((hc.x, chin_y - 0.016 * hs, chin_z - 0.106 * hs)),
            0.0155 * hs, 0.0145 * hs, 0.015 * hs, rot_deg(6, 0, 0), mat_brass, segs=12, bevel=0.002 * hs, smooth=True,
        ),
        "head",
    )


def _build_blacksmith_lower_apron(pel_center, waist_z, knee_z, rx, ry, body_objs, mat_apron, mat_apron_dark, mat_brass):
    """Build the heavy scorched dark-brown leather lower smithing apron hanging cleanly over the thighs & knees!"""
    objs = []
    u_segs = 18
    v_segs = 10
    bm = bmesh.new()
    grid = []
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        # Wraps ~190 degrees across the front and outer hips (-185 deg to +5 deg around front -Y!)
        ang_span = math.radians(96.0 + 10.0 * tv)
        rx_c = rx + 0.018 + 0.042 * (tv ** 1.1)
        ry_c = ry + 0.020 + 0.048 * (tv ** 1.1)
        row = []
        for iu in range(u_segs + 1):
            tu = (iu / float(u_segs)) * 2.0 - 1.0  # -1..+1
            ang = -math.pi * 0.5 + tu * ang_span
            # Heavy stiff leather gentle wave (minimal cloth pleats!)
            wave = math.sin(tu * math.pi * 3.0) * 0.007 * (tv ** 1.2)
            px = pel_center.x + math.cos(ang) * (rx_c + wave)
            py = pel_center.y + math.sin(ang) * (ry_c + wave)
            pz = waist_z + (knee_z - waist_z) * tv
            row.append(bm.verts.new(Vector((px, py, pz))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    apron = make_bmesh_obj("SmithLeatherApronSkirt", bm, mat_apron, smooth=True)
    enforce_body_clearance(
        apron, body_objs, min_gap=0.022, push_bias=Vector((0.0, -0.8, 0.0)),
        smooth_iters=3, pin_top_z=waist_z - 0.025,
    )
    # Grab scorched lower hem strip before solidify
    stride = u_segs + 1
    hem_pts = [apron.data.vertices[v_segs * stride + iu].co.copy() for iu in range(u_segs + 1)]
    solidify_and_apply(apron, 0.013, offset=1.0, smooth=True)
    objs.append(apron)

    # Reinforced charred dark leather bottom edge trim + corner brass rivets
    bm_h = bmesh.new()
    h_off = [p + Vector((p.x - pel_center.x, p.y - pel_center.y, 0.0)).normalized() * 0.011 + Vector((0, 0, 0.005)) for p in hem_pts]
    loft_tube(bm_h, h_off, [0.0068] * len(h_off), segs=6)
    objs.append(make_bmesh_obj("SmithApronHemTrim", bm_h, mat_apron_dark, smooth=True))
    for ri, idx in enumerate((1, u_segs // 2, u_segs - 1)):
        objs.append(add_sphere_part(f"SmithApronHemRivet_{ri}", h_off[idx] + Vector((0, -0.004, 0.012)), 0.0065, mat_brass, segs=8, rings=6))
    return objs


def _build_blacksmith_belt_tools(pel_center, waist_z, rx, ry, mat_iron, mat_iron_hi, mat_leather, mat_brass):
    """Build forged iron tongs tucked at the right hip & an iron horseshoe + tool pouch on the left hip!"""
    objs = []
    # 1. Forged Iron Tongs hanging cleanly through a leather belt loop on RIGHT hip (-X)!
    tc = Vector((pel_center.x - rx - 0.024, pel_center.y - 0.012, waist_z - 0.010))
    t_rot = rot_deg(8, -12, -14)
    # Leather belt keeper loop
    objs.append(add_faceted_box("SmithTongsLoop", tc + Vector((0.004, 0, 0.008)), (0.016, 0.032, 0.044), t_rot, mat_leather, bevel=0.003))
    # Two crossed forged iron tong reins + pivot rivet + rounded jaws above belt!
    for sgn, lbl in ((-1.0, "A"), (1.0, "B")):
        bm_t = bmesh.new()
        pts = [
            tc + t_rot.to_3x3() @ Vector((0, sgn * 0.014,  0.072)),
            tc + t_rot.to_3x3() @ Vector((0, sgn * 0.018,  0.044)),
            tc + t_rot.to_3x3() @ Vector((0, sgn * 0.004,  0.010)),
            tc + t_rot.to_3x3() @ Vector((0, -sgn * 0.010, -0.070)),
            tc + t_rot.to_3x3() @ Vector((0, -sgn * 0.016, -0.155)),
        ]
        loft_tube(bm_t, pts, [0.0055, 0.0072, 0.0068, 0.0052, 0.0048], segs=6)
        objs.append(make_bmesh_obj(f"SmithBeltTongs_{lbl}", bm_t, mat_iron, smooth=True))
    objs.append(add_sphere_part("SmithTongsPivot", tc + t_rot.to_3x3() @ Vector((-0.006, 0, 0.010)), 0.0085, mat_iron_hi, segs=8, rings=6))

    # 2. Forged Iron Horseshoe + Leather Nail/Tool Pouch on LEFT hip (+X)!
    hs_c = Vector((pel_center.x + rx + 0.024, pel_center.y - 0.028, waist_z - 0.064))
    hs_rot = rot_deg(6, 12, 76).to_3x3()
    bm_hs = bmesh.new()
    hs_pts = []
    for k in range(15):
        ang = math.radians(-128.0 + 256.0 * (k / 14.0))  # U-shape open upward
        p_loc = Vector((math.sin(ang) * 0.036, 0.0, -math.cos(ang) * 0.040))
        hs_pts.append(hs_c + hs_rot @ p_loc)
    loft_tube(bm_hs, hs_pts, [0.0072] * len(hs_pts), segs=6, aspect_x=1.2, aspect_y=0.6)
    objs.append(make_bmesh_obj("SmithBeltHorseshoe", bm_hs, mat_iron_hi, smooth=True))
    # Leather strap hooking horseshoe to belt
    objs.append(add_faceted_box("SmithHorseshoeStrap", hs_c + Vector((-0.006, 0.002, 0.052)), (0.014, 0.016, 0.054), rot_deg(0, 10, 0), mat_leather, bevel=0.002))

    # Heavy Leather Tool Pouch tucked slightly behind horseshoe on left-back hip
    pc = Vector((pel_center.x + rx * 0.90 + 0.022, pel_center.y + 0.046, waist_z - 0.058))
    p_rot = rot_deg(8, 10, 118)
    objs.append(add_faceted_box("SmithToolPouch", pc, (0.072, 0.044, 0.086), p_rot, mat_leather, bevel=0.009))
    objs.append(add_faceted_box("SmithToolPouchFlap", pc + Vector((0.012, 0.008, 0.018)), (0.074, 0.018, 0.038), p_rot, mat_leather, bevel=0.005))
    objs.append(add_sphere_part("SmithToolPouchRivet", pc + Vector((0.020, 0.012, 0.004)), 0.0075, mat_brass, segs=8, rings=6))
    return objs


def _build_blacksmith_hammer(hand_R_frame, sh_R, mat_iron, mat_iron_hi, mat_wood, mat_wrap, mat_brass):
    """
    Build a hefty forged Blacksmith's Cross-Peen Hammer gripped firmly in hand.R with its charred
    hickory handle angling cleanly back over his RIGHT shoulder (zero head/ear clipping!).
    """
    objs = []
    grip_c = hand_R_frame["grip_center"]
    # Point handle from hand.R smoothly upward and outward-backward over the outer right shoulder!
    head_target = Vector((sh_R.x - 0.115, sh_R.y + 0.145, sh_R.z + 0.132))
    axis = (head_target - grip_c).normalized()
    butt_pt = grip_c - axis * 0.155
    top_pt = grip_c + axis * 0.345
    R = _rot_from_z_axis(axis, Vector((-0.35, 0.0, 0.94)))

    # 1. Charred Hickory Hammer Handle (oval ergonomic smith's handle)
    bm_h = bmesh.new()
    h_pts = [butt_pt, butt_pt.lerp(grip_c, 0.5), grip_c, grip_c.lerp(top_pt, 0.55), top_pt]
    h_rads = [0.0185, 0.0160, 0.0155, 0.0170, 0.0195]
    loft_tube(bm_h, h_pts, h_rads, segs=10, aspect_x=1.22, aspect_y=0.88)
    objs.append(make_bmesh_obj("SmithHammerHandle", bm_h, mat_wood, smooth=True))

    # Leather grip wrap right inside hand.R + brass butt ferrule
    objs.append(add_faceted_cylinder("SmithHammerGripWrap", grip_c, 0.0175, 0.0175, 0.095, R, mat_wrap, segs=10, bevel=0.002, smooth=True))
    objs.append(add_faceted_cylinder("SmithHammerButtCap", butt_pt + axis * 0.010, 0.0195, 0.0180, 0.022, R, mat_brass, segs=10, bevel=0.002, smooth=True))
    # Iron collar guard below hammer eye
    objs.append(add_faceted_cylinder("SmithHammerCollar", top_pt - axis * 0.045, 0.022, 0.024, 0.032, R, mat_iron, segs=8, bevel=0.002, smooth=False))

    # 2. Hefty Forged Dark-Iron Cross-Peen Hammer Head!
    # Head perpendicular to handle axis, oriented along vertical-forward plane so striking face & wedge peen read super clearly!
    head_c = top_pt - axis * 0.012
    # Main heavy octagonal/beveled central eye block
    objs.append(add_faceted_box("SmithHammerHeadCenter", head_c, (0.068, 0.072, 0.068), R, mat_iron, bevel=0.009))
    # Broad square-beveled striking face pointing slightly outward-upward (+X in R)
    objs.append(add_faceted_box(
        "SmithHammerStrikeFace", head_c + (R @ Vector((0.062, 0.0, 0.0))),
        (0.064, 0.068, 0.064), R, mat_iron_hi, bevel=0.008,
    ))
    # Tapered forged cross-peen wedge pointing opposite (-X in R)!
    bm_peen = bmesh.new()
    p_base_pts = [
        Vector((-0.030, -0.032, -0.030)),
        Vector((-0.030,  0.032, -0.030)),
        Vector((-0.030,  0.032,  0.030)),
        Vector((-0.030, -0.032,  0.030)),
    ]
    p_tip_pts = [
        Vector((-0.105, -0.008, -0.030)),
        Vector((-0.105,  0.008, -0.030)),
        Vector((-0.105,  0.008,  0.030)),
        Vector((-0.105, -0.008,  0.030)),
    ]
    vb = [bm_peen.verts.new(head_c + (R @ p)) for p in p_base_pts]
    vt = [bm_peen.verts.new(head_c + (R @ p)) for p in p_tip_pts]
    for k in range(4):
        nk = (k + 1) % 4
        bm_peen.faces.new((vb[k], vb[nk], vt[nk], vt[k]))
    bm_peen.faces.new(list(reversed(vb)))
    bm_peen.faces.new(vt)
    objs.append(make_bmesh_obj("SmithHammerCrossPeen", bm_peen, mat_iron, smooth=False))
    # Handle wedge protruding slightly from top of hammer eye
    objs.append(add_faceted_box("SmithHammerEyeWedge", top_pt + axis * 0.022, (0.024, 0.018, 0.014), R, mat_iron_hi, bevel=0.002))
    return objs


def _build_blacksmith_forged_blade_blank(hand_L_frame, mat_iron, mat_red_hot, mat_ember_glow, mat_wrap):
    """
    Build a freshly forged iron/steel sword blade blank gripped cleanly by its cool dark-iron tang
    in the Blacksmith's heavy leather-gloved LEFT hand (hand.L), extending forward-outward with a
    cherry-red heat transition & glowing warm ember-orange forged tip (#ff6b22, mobile_mat_type=3)!
    """
    objs = []
    grip_c = hand_L_frame["grip_center"]
    # Angle blade blank forward, slightly outward-left (+X) & slightly upward so silhouette pops from ALL 4 views!
    blade_dir = Vector((0.36, -0.82, 0.44)).normalized()
    R = _rot_from_z_axis(blade_dir, Vector((0.0, 0.0, 1.0)))

    # 1. Cool Unheated Forged Iron Tang + Leather Handling Rag inside hand.L
    objs.append(add_faceted_box("SmithBladeTang", grip_c - blade_dir * 0.022, (0.018, 0.010, 0.145), R, mat_iron, bevel=0.002))
    objs.append(add_faceted_cylinder("SmithBladeGripRag", grip_c, 0.017, 0.017, 0.072, R, mat_wrap, segs=10, bevel=0.002, smooth=True))

    # Helper to build a diamond cross-section forged blade segment between z0 and z1 along blade_dir
    def _make_blade_seg(name, z0, z1, w0, w1, t0, t1, mat, pointed=False):
        bm = bmesh.new()
        def _ring(z_val, hw, ht):
            pts = [
                Vector(( hw,  0.0, z_val)),
                Vector(( 0.0,  ht, z_val)),
                Vector((-hw,  0.0, z_val)),
                Vector(( 0.0, -ht, z_val)),
            ]
            return [bm.verts.new(grip_c + (R @ p)) for p in pts]
        r0 = _ring(z0, w0, t0)
        if pointed:
            tip = bm.verts.new(grip_c + (R @ Vector((0.0, 0.0, z1))))
            for k in range(4):
                nk = (k + 1) % 4
                bm.faces.new((r0[k], r0[nk], tip))
            bm.faces.new(list(reversed(r0)))
        else:
            r1 = _ring(z1, w1, t1)
            for k in range(4):
                nk = (k + 1) % 4
                bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            bm.faces.new(list(reversed(r0)))
            bm.faces.new(r1)
        return make_bmesh_obj(name, bm, mat, smooth=False)

    # Rough forged ricasso/shoulders + dark forged steel lower blade
    objs.append(add_faceted_box("SmithBladeShoulder", grip_c + blade_dir * 0.056, (0.048, 0.016, 0.024), R, mat_iron, bevel=0.003))
    objs.append(_make_blade_seg("SmithBladeColdBase", 0.064, 0.215, 0.026, 0.024, 0.0095, 0.0085, mat_iron, pointed=False))
    # Cherry-red forge-heat transition zone
    objs.append(_make_blade_seg("SmithBladeRedTransition", 0.213, 0.305, 0.024, 0.021, 0.0085, 0.0078, mat_red_hot, pointed=False))
    # Radiant glowing ember-orange freshly hammered blade tip!
    objs.append(_make_blade_seg("SmithBladeEmberMid", 0.303, 0.388, 0.021, 0.017, 0.0078, 0.0068, mat_ember_glow, pointed=False))
    objs.append(_make_blade_seg("SmithBladeEmberTip", 0.386, 0.478, 0.017, 0.001, 0.0068, 0.0010, mat_ember_glow, pointed=True))
    return objs


def build_npc_blacksmith(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="stocky",
        height_mult=0.98,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.35},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — coarse off-white linen shirt, scorched dark-brown leather smithing apron, forged iron & ember glow!
    mat_linen      = make_pbr_mat("SmithLinen",      "#bfb39d", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_linen_sh   = make_pbr_mat("SmithLinenRoll",  "#a89b84", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_apron      = make_pbr_mat("SmithApron",      "#473123", metallic=0.02, roughness=0.76, mobile_mat_type=0)
    mat_apron_dark = make_pbr_mat("SmithApronDark",  "#302016", metallic=0.02, roughness=0.80, mobile_mat_type=0)
    mat_belt       = make_pbr_mat("SmithBelt",       "#2e1e15", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_glove      = make_pbr_mat("SmithGlove",      "#38271d", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_boot       = make_pbr_mat("SmithBoot",       "#36251a", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_boot_cuff  = make_pbr_mat("SmithBootCuff",   "#4a3425", metallic=0.02, roughness=0.82, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("SmithSole",       "#1a130e", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_hair       = make_pbr_mat("SmithHair",       "#3d2c20", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_hair_hi    = make_pbr_mat("SmithHairHi",     "#523b2b", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_iron       = make_pbr_mat("SmithIron",       "#40454d", metallic=0.84, roughness=0.40, mobile_mat_type=1)
    mat_iron_hi    = make_pbr_mat("SmithIronHi",     "#646b75", metallic=0.86, roughness=0.32, mobile_mat_type=1)
    mat_brass      = make_pbr_mat("SmithBrass",      "#b08a3e", metallic=0.82, roughness=0.34, mobile_mat_type=1)
    mat_wood       = make_pbr_mat("SmithWood",       "#4c3322", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_red_hot    = make_pbr_mat(
        "SmithBladeRedHot", "#b82e14", metallic=0.25, roughness=0.42,
        emission_hex="#c83412", emission_strength=1.8, mobile_mat_type=3,
    )
    mat_ember_glow = make_pbr_mat(
        "SmithBladeEmberGlow", "#ff6b22", metallic=0.08, roughness=0.28,
        emission_hex="#ff6b22", emission_strength=4.6, mobile_mat_type=3,
    )

    # 1. Warm Soot-Smudged Tanned Skin, Coarse Off-White Linen Shirt, Exposed Muscular Forearms & Heavy Wool Trousers
    c_linen   = hex_rgb01("#bfb39d")
    c_trouser = hex_rgb01("#3b352f")
    c_trous_d = hex_rgb01("#2a2520")
    c_skin    = hex_rgb01("#c08560")
    c_skin_sh = hex_rgb01("#915e42")
    c_soot    = hex_rgb01("#4c3c34")
    c_glove   = hex_rgb01("#38271d")
    c_hair    = hex_rgb01("#3d2c20")
    c_brow    = hex_rgb01("#2c1e15")
    c_lip     = hex_rgb01("#9a5e4f")

    def paint_blacksmith(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_trouser
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_uarm = np.isin(FS, [FS_UARM_L, FS_UARM_R])
        is_farm = np.isin(FS, [FS_FARM_L, FS_FARM_R])
        is_hand_l = np.isin(FS, list(FS_HAND_L_ALL))
        is_hand_r = np.isin(FS, list(FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_uarm) & (~is_farm) & (~is_hand_l) & (~is_hand_r)

        rgb[(Z < 0.88) & (NY > 0.22)] = c_trous_d
        # Coarse linen shirt on torso & upper arms (covering trapezius/shoulders cleanly!)
        shirt_m = (is_torso & (Z >= 0.86) & (Z <= 1.435)) | (is_uarm & (Z >= 1.12))
        rgb[shirt_m] = c_linen

        # Exposed muscular tanned skin on forearms, right hand, head & neck throat V!
        front_v = (Y < -0.02) & (ax < 0.048) & (Z > 1.32)
        skin_m = is_head | is_farm | (is_uarm & (Z < 1.12)) | is_hand_r | (is_torso & ((Z > 1.425) | front_v))
        rgb[skin_m] = c_skin
        # Protective heavy dark-brown leather smithing glove on LEFT hand (gripping forged blade!)
        rgb[is_hand_l] = c_glove

        # Subtle forge-soot smudges on muscular forearms & right cheekbone/brow!
        soot_arm = is_farm & (np.sin(Z * 42.0 + X * 35.0) * np.cos(Y * 38.0) > 0.35)
        rgb[soot_arm] = rgb[soot_arm] * 0.72 + c_soot * 0.28

        scalp = is_head & ((Zf > 1.608) | (Y > -0.022) | ((ax > 0.060) & (Zf > 1.540)))
        rgb[scalp] = c_hair

        front_h = is_head & (Y < -0.045)
        # Warm forge-soot smudge across right cheekbone & temple
        soot_f = np.exp(-(((X + 0.036) / 0.024) ** 2 + ((Zf - 1.552) / 0.018) ** 2))
        soot_f = np.where(front_h, soot_f * 0.36, 0.0)
        rgb = rgb * (1.0 - soot_f[..., None]) + c_soot * soot_f[..., None]

        # Hearty rugged dark-brown brows
        brow_z = 1.594 + 0.005 * np.sin(np.clip((ax - 0.010) / 0.044, 0.0, 1.0) * math.pi)
        brows = front_h & (ax > 0.010) & (ax < 0.056) & (np.abs(Zf - brow_z) < 0.0052) & (Y < -0.098)
        rgb[brows] = c_brow
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.68 + c_skin_sh * 0.32

        # Thick full beard underpaint covering jaw, cheeks & upper lip
        beard_top = 1.508 + 0.044 * np.clip((ax - 0.024) / 0.040, 0.0, 1.0)
        beard_w = np.clip((beard_top - Zf) / 0.012, 0.0, 1.0) * np.clip((0.080 - ax) / 0.012, 0.0, 1.0)
        beard_w = np.where(front_h & (Zf > 1.438), beard_w * 0.90, 0.0)
        rgb = rgb * (1.0 - beard_w[..., None]) + c_hair * beard_w[..., None]

        lips = front_h & (ax < 0.022) & (Zf >= 1.500) & (Zf <= 1.510) & (Y < -0.106)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_blacksmith", paint_blacksmith, res=1024, roughness=0.84, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#eee9df", iris_hex="#5c4028", pupil_hex="#140d08")

    # 2. Sturdy Cuffed Dark Leather Work Boots
    hero.build_fitted_boots(
        "SmithWorkBoots", mat_boot, top_z=0.28, cuff_flare=0.016,
        sole_mat=mat_sole, trim_mat=mat_boot_cuff, trim_band=0.052,
    )

    # 3. Coarse Off-White Linen Shirt w/ Full Shoulder Coverage, Folded Collar & Rolled-Up Sleeves Above Elbows!
    hero.extract_shell(
        "SmithLinenShirtTorso",
        lambda rx, ry, rz, fs: (0.86 <= rz <= 1.435) and (fs in (1, 18, 19)),
        mat_linen, offset=0.009, thickness=0.012, smooth_iters=3,
    )
    hero.extract_shell(
        "SmithLinenShirtCollar",
        lambda rx, ry, rz, fs: (1.390 <= rz <= 1.445) and (fs in (1, 17, 22)) and (abs(rx) < 0.115) and not (ry < -0.03 and abs(rx) < 0.035),
        mat_linen_sh, offset=0.012, thickness=0.010, smooth_iters=2,
    )
    hero.extract_shell(
        "SmithLinenUpperSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R)) and (rz >= 1.135),
        mat_linen, offset=0.011, thickness=0.011, smooth_iters=3,
    )
    # Thick rolled-up linen sleeve cuffs just above the elbows exposing muscular forearms!
    hero.extract_shell(
        "SmithRolledSleeveCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R)) and (1.120 <= rz <= 1.175),
        mat_linen_sh, offset=0.019, thickness=0.013, smooth_iters=3,
    )
    # Left heavy leather smithing glove cuff + Right leather wrist bracer!
    hero.extract_shell(
        "SmithLeftGloveCuff",
        lambda rx, ry, rz, fs: (fs == FS_FARM_L) and (0.870 <= rz <= 0.995),
        mat_glove, offset=0.010, thickness=0.010, cuff_z_band=(0.955, 0.995), cuff_flare=0.014, smooth_iters=2,
    )
    hero.extract_shell(
        "SmithRightWristBracer",
        lambda rx, ry, rz, fs: (fs == FS_FARM_R) and (0.875 <= rz <= 0.955),
        mat_apron_dark, offset=0.009, thickness=0.008, smooth_iters=2,
    )

    # 4. Heavy Scorched Dark-Brown Leather Smithing Apron Bib + Wide Flush Shoulder Straps + Brass Rivets!
    hero.extract_shell(
        "SmithApronBib",
        lambda rx, ry, rz, fs: (
            (0.92 <= rz <= 1.335)
            and (fs in (1, 18, 19))
            and (ry < 0.02)
            and (abs(rx) < 0.145 - 0.022 * max(0.0, (rz - 1.10) / 0.24))
        ),
        mat_apron, offset=0.022, thickness=0.013, smooth_iters=3,
    )
    # Wide flat heavy leather apron shoulder straps anchoring SOLIDLY into the upper leather bib corners!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        fy_bib = _measure_front_surface_y(hero, sgn * 0.088 * hs, 1.245 * hs) - 0.032 * hs
        fy_mid = _measure_front_surface_y(hero, sgn * 0.098 * hs, 1.335 * hs) - 0.024 * hs
        fy_sh  = _measure_front_surface_y(hero, sgn * 0.102 * hs, 1.400 * hs) - 0.016 * hs
        st_pts = [
            Vector((sgn * 0.088 * hs, fy_bib, 1.235 * hs)),
            Vector((sgn * 0.095 * hs, fy_mid, 1.335 * hs)),
            Vector((sgn * 0.102 * hs, fy_sh,  1.400 * hs)),
            Vector((sgn * 0.104 * hs, 0.015 * hs, 1.440 * hs)),
            Vector((sgn * 0.072 * hs, 0.118 * hs, 1.330 * hs)),
            Vector((-sgn * 0.068 * hs, 0.128 * hs, 1.035 * hs)),
        ]
        bm_s = bmesh.new()
        loft_tube(bm_s, st_pts, [0.021 * hs] * len(st_pts), segs=6, aspect_x=1.65, aspect_y=0.32)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"SmithApronStrap_{lbl}", bm_s, mat_apron_dark, smooth=True), "chest")
        # Gleaming brass rivets anchoring shoulder straps cleanly ON TOP OF the dark leather bib corners!
        hero.attach_rigid_to_bone(
            add_sphere_part(f"SmithBibRivet_{lbl}", Vector((sgn * 0.088 * hs, fy_bib - 0.008 * hs, 1.250 * hs)), 0.0082 * hs, mat_brass, segs=8, rings=6),
            "chest",
        )
    # Subtle linen shirt collar lacing above apron bib
    _add_front_crisscross_lacing(
        "SmithShirtLacing", hero, z_bot=1.338, z_top=1.395, half_w=0.020,
        offset_y=0.018, n_cross=2, mat_cord=mat_apron_dark, mat_eyelet=None, bone="chest",
    )

    # 5. Thick Shaggy Dark-Brown Hair & Full Braided Master-Smith Beard!
    _build_blacksmith_hair_and_braided_beard(hero, hb, hs, dz, mat_hair, mat_hair_hi, mat_brass)

    # 6. POSE: Hearty, Grounded, Proud Valfoix Master Blacksmith
    #    - hand.R raised near right shoulder gripping hefty Blacksmith's Hammer resting over shoulder
    #    - hand.L (gloved) holding freshly forged blade blank with glowing ember-orange tip forward!
    pose_angles = {
        "pelvis": (-2, -5, 0),
        "spine":  ( 2, -2, 0),
        "chest":  ( 2, -3, 0),
        "neck":   ( 0,  6, 0),
        "head":   ( 1,  8, -2),
    }
    ik_targets = {
        "leg.L": {"target": ( 0.185 * hs, -0.025 * hs, 0.075 * hs), "pole": ( 0.25 * hs, -0.66 * hs, 0.46 * hs)},
        "leg.R": {"target": (-0.180 * hs,  0.030 * hs, 0.075 * hs), "pole": (-0.25 * hs, -0.64 * hs, 0.46 * hs)},
        "arm.R": {
            "target": (-0.275 * hs, -0.220 * hs, 1.305 * hs),
            "pole":   (-0.460 * hs,  0.050 * hs, 1.020 * hs),
            "hand_euler": (-12, 22, -16),
        },
        "arm.L": {
            "target": ( 0.305 * hs, -0.240 * hs, 1.035 * hs),
            "pole":   ( 0.460 * hs,  0.160 * hs, 0.990 * hs),
            "hand_euler": (12, -16, 12),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.86,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.032 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 14.0, "R": -28.0},
    )

    # 7. Recenter XY & seat sturdy cuffed boots firmly on circular cobblestone base
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Blacksmith", radius=0.44, height=0.090, style="cobble", seed=63)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 8. Heavy Scorched Leather Lower Smithing Apron (hanging cleanly to mid-shin, ZERO leg clipping!)
    waist_z = bones["pelvis"]["tail"].z - 0.015
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    apron_hem_z = base_top_z + 0.255
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "SmithWorkBoots" in o.name]

    for ao in _build_blacksmith_lower_apron(
        pel_c, waist_z + 0.015, apron_hem_z,
        max(0.158, w_rx + 0.022), max(0.128, w_ry + 0.020),
        leg_blockers, mat_apron, mat_apron_dark, mat_brass,
    ):
        hero.add_post_prop(ao)

    # 9. Snug Heavy Waist Tool Belt w/ Brass Buckle + Forged Iron Tongs, Horseshoe & Tool Pouch!
    belt_rx = max(0.162, w_rx + 0.024)
    belt_ry = max(0.126, w_ry + 0.022)
    pel_fwd = (bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0)))
    for bo in _build_post_waist_belt(
        "SmithToolBelt", Vector((pel_c.x, pel_c.y - 0.006, waist_z + 0.018)),
        belt_rx, belt_ry, 0.056, mat_belt, pel_fwd,
        buckle_mat=mat_brass, buckle_size=(0.054, 0.018, 0.058), thick=0.014,
    ):
        hero.add_post_prop(bo)
    for to in _build_blacksmith_belt_tools(Vector((pel_c.x, pel_c.y - 0.006, waist_z)), waist_z + 0.018, belt_rx, belt_ry, mat_iron, mat_iron_hi, mat_apron_dark, mat_brass):
        hero.add_post_prop(to)

    # 10. Hefty Forged Blacksmith's Hammer gripped in hand.R & resting heroically over his RIGHT shoulder!
    hf_r = _measure_posed_hand_frame(hero, "R")
    for ho in _build_blacksmith_hammer(hf_r, bones["uarm.R"]["head"], mat_iron, mat_iron_hi, mat_wood, mat_apron_dark, mat_brass):
        hero.add_post_prop(ho)

    # 11. Freshly Forged Iron/Steel Blade Blank with Ember-Orange Glowing Tip in gloved hand.L!
    hf_l = _measure_posed_hand_frame(hero, "L")
    for blo in _build_blacksmith_forged_blade_blank(hf_l, mat_iron, mat_red_hot, mat_ember_glow, mat_apron_dark):
        hero.add_post_prop(blo)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_blacksmith", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=10200)


# ===========================================================================
# CLI Entrypoint
# ===========================================================================

BUILDERS = {
    "npc_village_priest": build_npc_village_priest,
    "npc_inquisitor":     build_npc_inquisitor,
    "npc_blacksmith":     build_npc_blacksmith,
}


def main():
    argv = sys.argv
    targets = []
    if "--" in argv:
        targets = [a.strip() for a in argv[argv.index("--") + 1:] if a.strip()]
    if not targets:
        targets = list(BUILDERS.keys())

    for tid in targets:
        if tid not in BUILDERS:
            print(f"[WARN] Unknown target '{tid}', valid: {list(BUILDERS.keys())}")
            continue
        print(f"\n==================== BUILDING {tid} ====================")
        BUILDERS[tid]()


if __name__ == "__main__":
    main()
