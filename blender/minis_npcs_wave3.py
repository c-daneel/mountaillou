"""
MONTAILLOU TABLETOP RPG — Valfoix City NPC Miniatures Wave 3 (Blender 5.2.1 Studio-Collectible Detail):
  1. npc_city_guard     (Valfoix Halberdier / City Watch)
  2. npc_tavern_keeper  (Valfoix Innkeeper / Merchant)

Both stand on clean beveled circular charcoal tabletop plastic bases (build_fantasy_base,
NO dials, NO text) with hand-painted tabletop miniature wash/AO via export_and_verify_mini
(mobile_target_tris=10200). Supports CLI filtering via `-- <mini_id>`.
"""

import math
import os
import random
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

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
    FS_TOES_L,
    FS_TOES_R,
    MOBILE_DIR,
    MODELS_DIR,
    StudioHero,
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    build_fantasy_base,
    clear_scene,
    enforce_body_clearance,
    export_and_verify_mini,
    hex_rgb01,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    recenter_hero_xy,
    rot_deg,
    seat_objs_on_base,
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


def _measure_waist_ellipse(hero, waist_z, half_band=0.038):
    pts = [
        v.co.copy()
        for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & {1, 18, 19}) and abs(v.co.z - waist_z) <= half_band
    ]
    if not pts:
        return Vector((0.0, 0.0, waist_z)), 0.125, 0.102
    min_x, max_x = min(p.x for p in pts), max(p.x for p in pts)
    min_y, max_y = min(p.y for p in pts), max(p.y for p in pts)
    return (
        Vector((0.5 * (min_x + max_x), 0.5 * (min_y + max_y), waist_z)),
        0.5 * (max_x - min_x),
        0.5 * (max_y - min_y),
    )


def _measure_shell_front_y(obj, x_target, z_target, half_x=0.030, half_z=0.028):
    pts = [
        v.co for v in obj.data.vertices
        if abs(v.co.x - x_target) <= half_x
        and abs(v.co.z - z_target) <= half_z
        and v.co.y < 0.0
    ]
    if not pts:
        return None
    return min(p.y for p in pts)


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


def _build_post_waist_belt(
    name,
    center,
    rx,
    ry,
    height,
    mat,
    pel_fwd,
    buckle_mat=None,
    buckle_size=(0.048, 0.016, 0.052),
    thick=0.013,
):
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


# ===========================================================================
# 1. NPC CITY GUARD — Valfoix Halberdier / City Watch
# ===========================================================================

def _build_kettle_helm(hb, hs, mat_steel, mat_steel_hi, mat_brass, mat_strap):
    """
    Sculpt a classic 14th-century Occitan burnished-steel Kettle Helm (chapel-de-fer):
    - Rounded domed steel bowl with subtle central fore-aft medial comb ridge,
    - Raised brow/brim band with circumferential brass rivets,
    - Wide flared downward-sloping steel brim (angled cleanly above the eyes so face reads sharply!),
    - Brown leather chin strap curving cleanly beneath the jaw with a brass buckle!
    """
    objs = []
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    # Raised slightly so stern watchman eyebrows read crisply beneath the sloped brim!
    brow_z = hb["eye_z"] + hb["height"] * 0.190
    crown_z = hb["max_z"] + 0.040 * hs
    y_shift = 0.008 * hs

    # 1. Domed Burnished-Steel Kettle Bowl + Wide Downward-Sloping Flared Brim!
    segs = 32
    bm = bmesh.new()
    # Profile from crown apex down to brow junction, then flaring outward into the broad sloped brim
    # Each entry: (z_rel_from_brow, rx_mult, ry_mult, ridge_boost)
    prof = [
        (crown_z - brow_z,          0.10, 0.12, 0.008 * hs),
        ((crown_z - brow_z) * 0.90, 0.52, 0.56, 0.011 * hs),
        ((crown_z - brow_z) * 0.72, 0.84, 0.88, 0.010 * hs),
        ((crown_z - brow_z) * 0.44, 1.04, 1.07, 0.007 * hs),
        ((crown_z - brow_z) * 0.16, 1.12, 1.14, 0.004 * hs),
        (0.004 * hs,                1.14, 1.16, 0.002 * hs),  # brim junction
        (-0.016 * hs,               1.40, 1.38, 0.000),       # mid sloped brim
        (-0.044 * hs,               1.66, 1.60, 0.000),       # outer brim lip
    ]
    rings = []
    for rz_off, mx, my, r_boost in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            # Subtle fore-aft medial keel comb along ca ~ 0 (front/back Y centerline)
            medial = max(0.0, 1.0 - abs(ca) * 2.2) ** 2
            # Slight downward rear-neck dip on back brim (sa > 0), slightly higher front visor dip so eyes shine cleanly!
            brim_t = max(0.0, -rz_off / (0.044 * hs))
            front_lift = 0.014 * hs * max(0.0, -sa) * brim_t
            back_dip = -0.010 * hs * max(0.0, sa) * brim_t
            px = hc.x + ca * (hw * mx)
            py = hc.y + y_shift + sa * (hd * my)
            pz = brow_z + rz_off + r_boost * medial + front_lift + back_dip
            ring.append(bm.verts.new(Vector((px, py, pz))))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    apex_v = bm.verts.new(Vector((hc.x, hc.y + y_shift, crown_z + 0.009 * hs)))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((rings[0][nk], rings[0][k], apex_v))

    helm = make_bmesh_obj("GuardKettleHelm", bm, mat_steel, smooth=True)
    solidify_and_apply(helm, 0.010 * hs, offset=1.0, smooth=True)
    objs.append(helm)

    # 2. Rolled Steel Brim Edge Bead & Raised Hatband Ring + 10 Brass Rivets!
    bm_rim = bmesh.new()
    rim_pts = []
    band_pts = []
    for k in range(segs + 1):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        front_lift = 0.014 * hs * max(0.0, -sa)
        back_dip = -0.010 * hs * max(0.0, sa)
        rim_pts.append(Vector((
            hc.x + ca * (hw * 1.67),
            hc.y + y_shift + sa * (hd * 1.61),
            brow_z - 0.044 * hs + front_lift + back_dip,
        )))
        band_pts.append(Vector((
            hc.x + ca * (hw * 1.18),
            hc.y + y_shift + sa * (hd * 1.19),
            brow_z + 0.010 * hs,
        )))
    loft_tube(bm_rim, rim_pts, [0.0055 * hs] * len(rim_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("GuardHelmBrimBead", bm_rim, mat_steel_hi, smooth=True))

    bm_band = bmesh.new()
    loft_tube(bm_band, band_pts, [0.0068 * hs] * len(band_pts), segs=6, aspect_x=0.75, aspect_y=1.2, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("GuardHelmBrowBand", bm_band, mat_steel_hi, smooth=True))

    for ri in range(10):
        a = 2.0 * math.pi * ri / 10.0 + 0.16
        ca, sa = math.cos(a), math.sin(a)
        rp = Vector((hc.x + ca * (hw * 1.21), hc.y + y_shift + sa * (hd * 1.22), brow_z + 0.012 * hs))
        objs.append(add_sphere_part(f"GuardHelmRivet_{ri}", rp, 0.0050 * hs, mat_brass, segs=7, rings=5))

    # Crisp central crest strip + brass finial button on top of the kettle helm
    bm_comb = bmesh.new()
    comb_pts = []
    for i in range(9):
        t = (i / 8.0) * 2.0 - 1.0  # -1 front .. +1 back
        ang = t * math.radians(66.0)
        py = hc.y + y_shift + math.sin(ang) * (hd * 1.12)
        pz = brow_z + 0.016 * hs + math.cos(ang) * (crown_z - brow_z + 0.003 * hs)
        comb_pts.append(Vector((hc.x, py, pz)))
    loft_tube(bm_comb, comb_pts, [0.0055 * hs] * len(comb_pts), segs=5, aspect_x=0.65, aspect_y=1.2)
    objs.append(make_bmesh_obj("GuardHelmComb", bm_comb, mat_steel_hi, smooth=True))
    objs.append(add_sphere_part("GuardHelmApexFinial", Vector((hc.x, hc.y + y_shift, crown_z + 0.017 * hs)), 0.0095 * hs, mat_brass, segs=8, rings=6))

    # 3. Leather Chin Strap hugging jawline & underside of chin snugly + tiny brass side buckle!
    chin_y = hb["min_y"] + 0.056 * hs
    chin_z = hb["min_z"] + 0.004 * hs
    strap_pts = [
        Vector((hc.x - hw * 0.94, hc.y - 0.004 * hs, brow_z - 0.012 * hs)),
        Vector((hc.x - hw * 0.88, hc.y - 0.014 * hs, hb["eye_z"] - 0.046 * hs)),
        Vector((hc.x - hw * 0.58, chin_y + 0.016 * hs, chin_z + 0.016 * hs)),
        Vector((hc.x,             chin_y + 0.008 * hs, chin_z - 0.002 * hs)),
        Vector((hc.x + hw * 0.58, chin_y + 0.016 * hs, chin_z + 0.016 * hs)),
        Vector((hc.x + hw * 0.88, hc.y - 0.014 * hs, hb["eye_z"] - 0.046 * hs)),
        Vector((hc.x + hw * 0.94, hc.y - 0.004 * hs, brow_z - 0.012 * hs)),
    ]
    bm_st = bmesh.new()
    loft_tube(bm_st, strap_pts, [0.0048 * hs] * len(strap_pts), segs=6, aspect_x=0.50, aspect_y=1.45)
    objs.append(make_bmesh_obj("GuardHelmChinStrap", bm_st, mat_strap, smooth=True))
    objs.append(add_faceted_box(
        "GuardHelmStrapBuckle",
        Vector((hc.x + hw * 0.72, chin_y + 0.014 * hs, chin_z + 0.038 * hs)),
        (0.009 * hs, 0.012 * hs, 0.013 * hs),
        rot_deg(0, -14, 24),
        mat_brass,
        bevel=0.002 * hs,
    ))
    return objs


def _build_articulated_spaulder(name, sh_head, uarm_tail, body_objs, side_sgn, mat_steel, mat_steel_hi, mat_brass, mat_strap):
    """
    Build a crisp 3-lame overlapping 14th-century steel shoulder spaulder around a posed upper arm!
    Positioned cleanly along the posed shoulder/bicep axis with zero chest or bicep clipping.
    """
    objs = []
    arm_dir = (uarm_tail - sh_head)
    arm_dir = arm_dir.normalized() if arm_dir.length > 1e-4 else Vector((side_sgn * 0.25, 0.0, -0.96)).normalized()
    out_hint = Vector((side_sgn * 0.96, -0.10, 0.25)).normalized()
    # Local frame: +Z along arm downward, +X pointing outward from shoulder, +Y front/back
    out_ax = out_hint - arm_dir * out_hint.dot(arm_dir)
    out_ax = out_ax.normalized() if out_ax.length > 1e-4 else Vector((side_sgn, 0.0, 0.0))
    fb_ax = arm_dir.cross(out_ax).normalized()
    # Center slightly above & outward from shoulder pivot so top lame crowns the deltoid!
    c0 = sh_head - arm_dir * 0.018 + out_ax * 0.016

    lame_specs = [
        # (name_sfx, z0, z1, r_out, r_fb, mat, span_deg)
        ("Top", 0.000, 0.072, 0.098, 0.088, mat_steel_hi, 108.0),
        ("Mid", 0.058, 0.118, 0.092, 0.082, mat_steel,    98.0),
        ("Low", 0.104, 0.158, 0.084, 0.074, mat_steel,    88.0),
    ]
    u_segs = 14
    v_segs = 4
    for sfx, z0, z1, r_out, r_fb, lmat, span_deg in lame_specs:
        bm = bmesh.new()
        grid = []
        for iv in range(v_segs + 1):
            tv = iv / float(v_segs)
            z_cur = z0 + (z1 - z0) * tv
            # Slight cupped dome on Top lame, gentle shingle flare on lower rim of each lame!
            cup = math.sin(tv * math.pi * 0.68 + 0.30) if sfx == "Top" else (0.94 + 0.12 * tv)
            if sfx == "Top" and iv == 0:
                cup = 0.68
            row = []
            for iu in range(u_segs + 1):
                tu = (iu / float(u_segs)) * 2.0 - 1.0  # -1..+1
                ang = tu * math.radians(span_deg)
                ca, sa = math.cos(ang), math.sin(ang)
                # Arch bottom edge slightly higher at front/back corners
                edge_lift = -0.010 * (tu * tu) * tv
                pt = (
                    c0
                    + arm_dir * (z_cur + edge_lift)
                    + out_ax * (ca * r_out * cup)
                    + fb_ax * (sa * r_fb * cup)
                )
                row.append(bm.verts.new(pt))
            grid.append(row)

        for iv in range(v_segs):
            for iu in range(u_segs):
                bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

        lame = make_bmesh_obj(f"{name}_{sfx}", bm, lmat, smooth=True)
        enforce_body_clearance(lame, body_objs, min_gap=0.014, push_bias=out_ax * 0.7, smooth_iters=2)
        solidify_and_apply(lame, 0.0085, offset=1.0, smooth=True)
        objs.append(lame)

        # Pair of gleaming brass articulation rivets on each lame
        for ri, ang_r in enumerate((-0.55, 0.55)):
            ca, sa = math.cos(ang_r), math.sin(ang_r)
            zm = 0.5 * (z0 + z1)
            rp = c0 + arm_dir * zm + out_ax * (ca * (r_out + 0.015)) + fb_ax * (sa * (r_fb + 0.012))
            objs.append(add_sphere_part(f"{name}_{sfx}_Rivet_{ri}", rp, 0.0052, mat_brass, segs=7, rings=5))

    # Leather arm-strap securing the bottom lame around the gambeson bicep
    bm_bs = bmesh.new()
    bs_pts = []
    for k in range(17):
        a = 2.0 * math.pi * k / 16.0
        bs_pts.append(c0 + arm_dir * 0.145 + out_ax * (math.cos(a) * 0.068) + fb_ax * (math.sin(a) * 0.064))
    loft_tube(bm_bs, bs_pts, [0.0058] * len(bs_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj(f"{name}_Strap", bm_bs, mat_strap, smooth=True))
    return objs


def _build_quartered_heraldic_tabard(pel_center, waist_z, hem_z, rx, ry, body_objs, mat_crimson, mat_gold, mat_trim):
    """
    Build a crisp 14th-century Crimson-and-Gold Quartered Heraldic Tabard skirt hanging below the waist belt!
    Split cleanly at left/right hips into Front & Back hanging tabard aprons, each vertically halved into
    alternating Crimson & Heraldic Gold quarters with muted-gold border trim & zero leg clipping!
    """
    objs = []

    def _build_half_panel(name, ang_start, ang_end, mat_panel, side_sign):
        u_segs = 9
        v_segs = 10
        bm = bmesh.new()
        grid = []
        for iv in range(v_segs + 1):
            tv = iv / float(v_segs)
            flare = tv ** 1.12
            rx_c = rx + 0.016 + 0.056 * flare
            ry_c = ry + 0.018 + 0.064 * flare
            row = []
            for iu in range(u_segs + 1):
                tu = iu / float(u_segs)
                ang = ang_start + (ang_end - ang_start) * tu
                fold = math.sin((tu * 2.0 + side_sign * 0.35) * math.pi) * 0.009 * (tv ** 1.1)
                px = pel_center.x + math.cos(ang) * (rx_c + fold)
                py = pel_center.y + math.sin(ang) * (ry_c + fold)
                pz = waist_z + (hem_z - waist_z) * tv
                row.append(bm.verts.new(Vector((px, py, pz))))
            grid.append(row)

        for iv in range(v_segs):
            for iu in range(u_segs):
                bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

        panel = make_bmesh_obj(name, bm, mat_panel, smooth=True)
        push_y = -0.7 if ("Front" in name) else 0.7
        enforce_body_clearance(
            panel, body_objs, min_gap=0.022, push_bias=Vector((0.0, push_y, 0.0)),
            smooth_iters=3, pin_top_z=waist_z - 0.020,
        )

        # Extract hem & outer vertical edge for crisp gold piping BEFORE solidify
        stride = u_segs + 1
        verts = panel.data.vertices
        hem_pts = [verts[v_segs * stride + iu].co.copy() for iu in range(u_segs + 1)]
        outer_col = 0 if side_sign < 0 else u_segs
        edge_pts = [verts[iv * stride + outer_col].co.copy() for iv in range(v_segs + 1)]

        solidify_and_apply(panel, 0.011, offset=1.0, smooth=True)
        res = [panel]

        for lbl, pts in (("Hem", hem_pts), ("Edge", edge_pts)):
            off_pts = []
            for p in pts:
                ov = Vector((p.x - pel_center.x, p.y - pel_center.y, 0.0))
                ov = ov.normalized() if ov.length > 1e-4 else Vector((0, push_y, 0))
                off_pts.append(p + ov * 0.011 + Vector((0, 0, 0.004 if lbl == "Hem" else 0.0)))
            bm_p = bmesh.new()
            loft_tube(bm_p, off_pts, [0.0046] * len(off_pts), segs=5)
            res.append(make_bmesh_obj(f"{name}_Trim_{lbl}", bm_p, mat_trim, smooth=True))
        return res

    # Front tabard apron (-148 deg to -32 deg around -Y = -90 deg):
    # Right-front (-X) = Crimson, Left-front (+X) = Heraldic Gold!
    objs += _build_half_panel("GuardTabardFrontR", math.radians(-148.0), math.radians(-90.0), mat_crimson, -1.0)
    objs += _build_half_panel("GuardTabardFrontL", math.radians(-90.0),  math.radians(-32.0), mat_gold,     1.0)
    # Back tabard apron (+32 deg to +148 deg around +Y = +90 deg):
    # Alternating quartering: Left-back (+X) = Crimson, Right-back (-X) = Heraldic Gold!
    objs += _build_half_panel("GuardTabardBackL",  math.radians(32.0),   math.radians(90.0),  mat_crimson, -1.0)
    objs += _build_half_panel("GuardTabardBackR",  math.radians(90.0),   math.radians(148.0), mat_gold,     1.0)
    return objs


def _build_guard_halberd(hand_R_frame, base_top_z, mat_wood, mat_steel_hi, mat_steel_d, mat_brass, mat_tassel):
    """
    Build a tall gleaming steel 14th-century Medieval Halberd gripped firmly in hand.R:
    - Octagonal ash wood pole planted cleanly on the cobblestone base with a forged iron butt shoe,
    - Steel mounting socket + long riveted side langets reinforcing the upper shaft,
    - Broad bearded crescent axe blade facing forward-outward with crisp beveled edge,
    - Tall diamond-section top spear spike,
    - Curved rear armor-piercing beak fluke + crimson cloth tassel!
    """
    objs = []
    grip_c = hand_R_frame["grip_center"]
    # Stand tall & authoritative at attention right beside his right boot, planted firmly on the base!
    butt_pt = Vector((grip_c.x - 0.015, grip_c.y - 0.010, base_top_z + 0.002))
    axis = (grip_c - butt_pt).normalized()
    socket_z = 0.56   # distance above grip_center to base of halberd head socket
    R = _rot_from_z_axis(axis, Vector((-0.55, -0.84, 0.0)))  # +X = forward-right cutting blade direction!

    def _pt(d_along, lx=0.0, ly=0.0):
        return grip_c + axis * d_along + (R @ Vector((lx, ly, 0.0)))

    # 1. Tall Ash Wood Pole (from base butt up into the halberd socket)
    top_wood = grip_c + axis * (socket_z + 0.14)
    pole_len = (top_wood - butt_pt).length
    objs.append(add_faceted_cylinder(
        "GuardHalberdPole", butt_pt.lerp(top_wood, 0.5),
        0.0155, 0.0165, pole_len, R, mat_wood, segs=8, bevel=0.002, smooth=False,
    ))
    # Forged iron butt ferrule shoe resting solidly on the cobblestones
    objs.append(add_faceted_cylinder(
        "GuardHalberdButtShoe", butt_pt + axis * 0.032,
        0.013, 0.019, 0.068, R, mat_steel_d, segs=8, bevel=0.002, smooth=False,
    ))
    # Subtle brass/steel collar rings framing hand grip & upper shaft
    objs.append(add_faceted_cylinder("GuardHalberdGripRingB", _pt(-0.072), 0.0185, 0.0185, 0.014, R, mat_brass, segs=10, bevel=0.0015, smooth=True))
    objs.append(add_faceted_cylinder("GuardHalberdGripRingT", _pt( 0.072), 0.0185, 0.0185, 0.014, R, mat_brass, segs=10, bevel=0.0015, smooth=True))

    # 2. Steel Socket + Twin Riveted Langet Straps clamping the upper pole
    objs.append(add_faceted_cylinder(
        "GuardHalberdSocket", _pt(socket_z + 0.085),
        0.022, 0.020, 0.195, R, mat_steel_d, segs=8, bevel=0.002, smooth=False,
    ))
    for sgn, lbl in ((-1.0, "L"), (1.0, "R")):
        objs.append(add_faceted_box(
            f"GuardHalberdLanget_{lbl}", _pt(socket_z - 0.085, 0.0, sgn * 0.0175),
            (0.012, 0.005, 0.220), R, mat_steel_d, bevel=0.0012,
        ))
        for ri, rz_r in enumerate((-0.025, -0.095, -0.160)):
            objs.append(add_sphere_part(f"GuardHalberdLangetRivet_{lbl}_{ri}", _pt(socket_z + rz_r, 0.0, sgn * 0.0205), 0.0038, mat_brass, segs=6, rings=5))

    # Crimson watchman's cloth collar & short hanging tassel tied neatly right below the steel socket!
    objs.append(add_faceted_cylinder("GuardHalberdTasselBand", _pt(socket_z - 0.018), 0.0235, 0.0235, 0.018, R, mat_tassel, segs=10, bevel=0.002, smooth=True))
    for ti, (lx_t, ly_t, drop_t) in enumerate(((0.024, 0.010, 0.092), (0.020, -0.012, 0.076), (-0.022, 0.008, 0.084))):
        bm_ts = bmesh.new()
        p0 = _pt(socket_z - 0.022, lx_t * 0.85, ly_t * 0.85)
        p1 = _pt(socket_z - 0.022 - drop_t * 0.5, lx_t * 1.15, ly_t * 1.15)
        p2 = _pt(socket_z - 0.022 - drop_t, lx_t * 1.05, ly_t * 1.05)
        loft_tube(bm_ts, [p0, p1, p2], [0.0055, 0.0095, 0.0042], segs=6)
        objs.append(make_bmesh_obj(f"GuardHalberdTassel_{ti}", bm_ts, mat_tassel, smooth=True))

    # 3. Gleaming Steel Crescent Axe Blade (+X side) with crisp beveled cutting edge!
    bm_axe = bmesh.new()
    # Spine near socket (thick) flaring out to curved crescent cutting edge (sharp)
    axe_inner = [
        ( 0.016,  0.0075, socket_z + 0.025),
        ( 0.016,  0.0075, socket_z + 0.090),
        ( 0.016,  0.0075, socket_z + 0.155),
    ]
    axe_mid = [
        ( 0.095,  0.0068, socket_z - 0.018),
        ( 0.122,  0.0070, socket_z + 0.088),
        ( 0.105,  0.0068, socket_z + 0.192),
    ]
    axe_edge = [
        ( 0.145,  0.0014, socket_z - 0.048),
        ( 0.172,  0.0014, socket_z + 0.025),
        ( 0.178,  0.0014, socket_z + 0.092),
        ( 0.168,  0.0014, socket_z + 0.162),
        ( 0.142,  0.0014, socket_z + 0.228),
    ]
    # Build clean symmetrical beveled blade body from 5 vertical stations (spine -> bevel -> sharp edge)
    stations = [
        # (z_spine, x_spine, z_bevel, x_bevel, z_edge, x_edge, half_t)
        (socket_z + 0.020, 0.018, socket_z - 0.012, 0.098, socket_z - 0.042, 0.142, 0.0072),
        (socket_z + 0.055, 0.018, socket_z + 0.042, 0.118, socket_z + 0.026, 0.168, 0.0078),
        (socket_z + 0.092, 0.018, socket_z + 0.092, 0.126, socket_z + 0.092, 0.176, 0.0080),
        (socket_z + 0.128, 0.018, socket_z + 0.140, 0.118, socket_z + 0.158, 0.165, 0.0078),
        (socket_z + 0.164, 0.018, socket_z + 0.186, 0.098, socket_z + 0.220, 0.138, 0.0072),
    ]
    sp_p, sp_n, bv_p, bv_n, ed_v = [], [], [], [], []
    for zs, xs, zb, xb, ze, xe, ht in stations:
        sp_p.append(bm_axe.verts.new(_pt(zs, xs,  ht)))
        sp_n.append(bm_axe.verts.new(_pt(zs, xs, -ht)))
        bv_p.append(bm_axe.verts.new(_pt(zb, xb,  ht * 0.72)))
        bv_n.append(bm_axe.verts.new(_pt(zb, xb, -ht * 0.72)))
        ed_v.append(bm_axe.verts.new(_pt(ze, xe,  0.0)))
    for i in range(len(stations) - 1):
        bm_axe.faces.new((sp_p[i], bv_p[i], bv_p[i + 1], sp_p[i + 1]))
        bm_axe.faces.new((bv_p[i], ed_v[i], ed_v[i + 1], bv_p[i + 1]))
        bm_axe.faces.new((sp_n[i + 1], bv_n[i + 1], bv_n[i], sp_n[i]))
        bm_axe.faces.new((bv_n[i + 1], ed_v[i + 1], ed_v[i], bv_n[i]))
    # Cap bottom, top & spine edges
    bm_axe.faces.new((sp_p[0], sp_n[0], bv_n[0], bv_p[0]))
    bm_axe.faces.new((bv_p[0], bv_n[0], ed_v[0]))
    bm_axe.faces.new((sp_n[-1], sp_p[-1], bv_p[-1], bv_n[-1]))
    bm_axe.faces.new((bv_n[-1], bv_p[-1], ed_v[-1]))
    for i in range(len(stations) - 1):
        bm_axe.faces.new((sp_n[i], sp_p[i], sp_p[i + 1], sp_n[i + 1]))
    objs.append(make_bmesh_obj("GuardHalberdAxeBlade", bm_axe, mat_steel_hi, smooth=False))

    # 4. Tall Diamond-Section Gleaming Top Spear Spike!
    bm_sp = bmesh.new()
    sp_base_z = socket_z + 0.178
    sp_mid_z = socket_z + 0.255
    sp_tip_z = socket_z + 0.445
    r0 = [
        bm_sp.verts.new(_pt(sp_base_z,  0.022,  0.0)),
        bm_sp.verts.new(_pt(sp_base_z,  0.0,  0.012)),
        bm_sp.verts.new(_pt(sp_base_z, -0.022,  0.0)),
        bm_sp.verts.new(_pt(sp_base_z,  0.0, -0.012)),
    ]
    r1 = [
        bm_sp.verts.new(_pt(sp_mid_z,  0.016,  0.0)),
        bm_sp.verts.new(_pt(sp_mid_z,  0.0,  0.0095)),
        bm_sp.verts.new(_pt(sp_mid_z, -0.016,  0.0)),
        bm_sp.verts.new(_pt(sp_mid_z,  0.0, -0.0095)),
    ]
    tip_v = bm_sp.verts.new(_pt(sp_tip_z, 0.0, 0.0))
    for k in range(4):
        nk = (k + 1) % 4
        bm_sp.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
        bm_sp.faces.new((r1[k], r1[nk], tip_v))
    bm_sp.faces.new(list(reversed(r0)))
    objs.append(make_bmesh_obj("GuardHalberdSpearSpike", bm_sp, mat_steel_hi, smooth=False))

    # 5. Wicked Curved Rear Beak Hook / Armor-Piercing Fluke (-X side)!
    bm_bk = bmesh.new()
    bk_pts = [
        _pt(socket_z + 0.115, -0.018, 0.0),
        _pt(socket_z + 0.110, -0.068, 0.0),
        _pt(socket_z + 0.088, -0.118, 0.0),
        _pt(socket_z + 0.048, -0.148, 0.0),
    ]
    loft_tube(bm_bk, bk_pts, [0.017, 0.013, 0.0075, 0.0018], segs=4, aspect_x=0.55, aspect_y=1.45, up_hint=R @ Vector((0, 1, 0)))
    objs.append(make_bmesh_obj("GuardHalberdRearHook", bm_bk, mat_steel_hi, smooth=False))

    return objs


def _build_guard_hip_sword_and_pouch(pel_center, waist_z, rx, ry, hand_L_frame, mat_leather, mat_steel_hi, mat_brass, mat_wrap):
    """
    Build the City Watchman's Short Arming Sword in its leather scabbard at his LEFT hip (+X),
    angled cleanly so his open LEFT hand (`hand.L`) rests confidently right atop the wheel pommel & grip!
    Plus a buckled leather belt pouch on his right-front/back hip.
    """
    objs = []
    # Anchor the wheel pommel & upper grip right inside/beneath hand.L's open resting palm!
    palm_c = hand_L_frame["inner_palm"]
    pommel_pos = palm_c + Vector((-0.004, 0.006, -0.018))
    # Sword scabbard runs from pommel cleanly backward-downward past his left thigh (zero leg clipping!)
    tip_pos = Vector((pel_center.x + rx + 0.075, pel_center.y + 0.255, waist_z - 0.435))
    axis = (pommel_pos - tip_pos).normalized()  # +Z along sword toward pommel
    R = _rot_from_z_axis(axis, Vector((0.18, -0.98, 0.0)))

    def _spt(d_from_pommel, lx=0.0, ly=0.0):
        return pommel_pos + axis * d_from_pommel + (R @ Vector((lx, ly, 0.0)))

    # 1. Brass-Rimmed Wheel Pommel (cradled directly beneath hand.L!)
    objs.append(add_faceted_cylinder(
        "GuardSwordPommel", pommel_pos, 0.021, 0.021, 0.016,
        R @ rot_deg(90, 0, 0).to_3x3(), mat_brass, segs=12, bevel=0.003, smooth=True,
    ))
    objs.append(add_sphere_part("GuardSwordPommelBoss", pommel_pos + axis * 0.014, 0.008, mat_steel_hi, segs=8, rings=6))
    # Leather-wrapped grip
    objs.append(add_faceted_cylinder(
        "GuardSwordGrip", _spt(-0.068), 0.0125, 0.0138, 0.105, R, mat_wrap, segs=10, bevel=0.002, smooth=True,
    ))
    # Cruciform steel crossguard
    objs.append(add_faceted_box("GuardSwordCrossguard", _spt(-0.125), (0.128, 0.016, 0.015), R, mat_steel_hi, bevel=0.003))
    for sgn, lbl in ((-1.0, "A"), (1.0, "B")):
        objs.append(add_sphere_part(f"GuardSwordQuillon_{lbl}", _spt(-0.125, sgn * 0.064, 0.0), 0.010, mat_brass, segs=8, rings=6))

    # 2. Dark Leather Short-Sword Scabbard with Brass Locket, Mid-Band & Chape!
    scab_len = (pommel_pos - tip_pos).length - 0.132
    scab_mid = _spt(-0.134 - scab_len * 0.5)
    objs.append(add_faceted_box("GuardSwordScabbard", scab_mid, (0.044, 0.020, scab_len), R, mat_leather, bevel=0.005))
    # Brass locket collar at mouth of scabbard
    objs.append(add_faceted_box("GuardSwordLocket", _spt(-0.150), (0.048, 0.024, 0.032), R, mat_brass, bevel=0.003))
    # Mid suspension collar & hanging belt strap connecting scabbard cleanly to waist belt!
    objs.append(add_faceted_box("GuardSwordMidBand", _spt(-0.275), (0.046, 0.023, 0.022), R, mat_brass, bevel=0.002))
    bm_susp = bmesh.new()
    belt_hook = Vector((pel_center.x + rx + 0.014, pel_center.y - 0.008, waist_z + 0.008))
    loft_tube(bm_susp, [belt_hook, _spt(-0.165, 0.0, 0.0)], [0.009, 0.008], segs=6, aspect_x=0.55, aspect_y=1.4)
    objs.append(make_bmesh_obj("GuardSwordBeltStrap", bm_susp, mat_leather, smooth=True))
    # Tapered brass chape at scabbard tip
    objs.append(add_faceted_cylinder(
        "GuardSwordChape", tip_pos + axis * 0.032, 0.006, 0.019, 0.068, R, mat_brass, segs=8, bevel=0.002, smooth=True,
    ))

    # 3. Watchman's Buckled Leather Belt Pouch on Right-Back Hip (-X, +Y)!
    pc = Vector((pel_center.x - rx * 0.88 - 0.020, pel_center.y + 0.042, waist_z - 0.056))
    p_rot = rot_deg(6, -8, -118)
    objs.append(add_faceted_box("GuardBeltPouch", pc, (0.066, 0.040, 0.076), p_rot, mat_leather, bevel=0.008))
    objs.append(add_faceted_box("GuardBeltPouchFlap", pc + Vector((-0.012, 0.006, 0.018)), (0.068, 0.018, 0.036), p_rot, mat_wrap, bevel=0.005))
    objs.append(add_sphere_part("GuardBeltPouchStud", pc + Vector((-0.018, 0.010, 0.004)), 0.0065, mat_brass, segs=8, rings=6))
    return objs


def build_npc_city_guard(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="heroic",
        height_mult=1.02,
        hand_styles={"L": "open", "R": "grip"},
        expression={"brow": 0.65},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — burnished steel armor, crimson & heraldic gold tabard, quilted gambeson & weathered watchman leather
    mat_steel      = make_pbr_mat("GuardSteel",      "#565f6c", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_steel_hi   = make_pbr_mat("GuardSteelHi",    "#7c8694", metallic=0.86, roughness=0.28, mobile_mat_type=1)
    mat_steel_dark = make_pbr_mat("GuardSteelDark",  "#434a55", metallic=0.80, roughness=0.42, mobile_mat_type=1)
    mat_brass      = make_pbr_mat("GuardBrass",      "#b6903e", metallic=0.82, roughness=0.32, mobile_mat_type=1)
    mat_crimson    = make_pbr_mat("GuardCrimson",    "#6e1e26", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_gold_cloth = make_pbr_mat("GuardGoldCloth",  "#b58a34", metallic=0.04, roughness=0.80, mobile_mat_type=0)
    mat_trim       = make_pbr_mat("GuardTrimGold",   "#967432", metallic=0.35, roughness=0.58, mobile_mat_type=0)
    mat_gambeson   = make_pbr_mat("GuardGambeson",   "#34373d", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_mail       = make_pbr_mat("GuardMail",       "#585e66", metallic=0.72, roughness=0.48, mobile_mat_type=1)
    mat_leather    = make_pbr_mat("GuardLeather",    "#3d281b", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("GuardLeatherD",   "#2b1c12", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_boot_cuff  = make_pbr_mat("GuardBootCuff",   "#4e3423", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("GuardSole",       "#18120e", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_wood       = make_pbr_mat("GuardAshWood",    "#6c4f35", metallic=0.0,  roughness=0.78, mobile_mat_type=0)
    mat_hair       = make_pbr_mat("GuardHair",       "#3b2a1e", metallic=0.0,  roughness=0.84, mobile_mat_type=0)

    # 1. Stern Mustachioed Watchman Face, Leather Gloves, Crimson/Gold Under-Tabard & Dark Wool Hose UV Texture
    c_hose    = hex_rgb01("#2d2c30")
    c_gamb    = hex_rgb01("#34373d")
    c_crim    = hex_rgb01("#6e1e26")
    c_goldc   = hex_rgb01("#b58a34")
    c_glove   = hex_rgb01("#382519")
    c_skin    = hex_rgb01("#c6997a")
    c_skin_hi = hex_rgb01("#d6ab8c")
    c_skin_sh = hex_rgb01("#936950")
    c_hair    = hex_rgb01("#3b2a1e")
    c_brow    = hex_rgb01("#2a1c13")
    c_lip     = hex_rgb01("#995c4e")

    def paint_guard(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_hose
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_arms = np.isin(FS, [FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R])
        is_torso = (~is_head) & (~is_hands) & (~is_arms) & (Z >= 0.86)

        rgb[is_arms] = c_gamb
        rgb[is_hands] = c_glove
        # Quartered crimson-and-gold heraldry under-layer on torso!
        q_gold = is_torso & (((Y < 0.0) & (X > 0.0)) | ((Y >= 0.0) & (X <= 0.0)))
        rgb[is_torso] = c_crim
        rgb[q_gold] = c_goldc

        rgb[is_head | (is_torso & (Z > 1.395))] = c_skin
        # Cropped dark brown hair beneath the kettle helm
        scalp = is_head & ((Zf > 1.608) | (Y > -0.025) | ((ax > 0.060) & (Zf > 1.542)))
        rgb[scalp] = c_hair

        front_h = is_head & (Y < -0.045)
        # Sculpted weathered cheekbones, nose bridge & stern eye-socket shade
        nose_w = np.exp(-((ax / 0.013) ** 2 + ((Zf - 1.558) / 0.022) ** 2))
        nose_w = np.where(front_h, nose_w * 0.24, 0.0)
        rgb = rgb * (1.0 - nose_w[..., None]) + c_skin_hi * nose_w[..., None]

        eye_w = np.exp(-(((ax - 0.031) / 0.017) ** 2 + ((Zf - 1.572) / 0.014) ** 2))
        eye_w = np.where(front_h, eye_w * 0.24, 0.0)
        rgb = rgb * (1.0 - eye_w[..., None]) + c_skin_sh * eye_w[..., None]

        # Stern determined dark-brown watchman brows
        brow_z = 1.588 + 0.008 * np.clip((ax - 0.010) / 0.044, 0.0, 1.0)
        brows = front_h & (ax > 0.010) & (ax < 0.055) & (np.abs(Zf - brow_z) < 0.0048) & (Y < -0.098)
        rgb[brows] = c_brow
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.62 + c_skin_sh * 0.38

        # Rugged watchman jawline 5-o'clock stubble + thick mustache underpaint!
        stubble = front_h & (Zf > 1.442) & (Zf < 1.504 + 0.026 * np.clip((ax - 0.026) / 0.036, 0.0, 1.0)) & (ax < 0.070)
        rgb[stubble] = rgb[stubble] * 0.78 + c_hair * 0.22

        must_top = 1.524 - 0.008 * np.clip(ax / 0.038, 0.0, 1.0) ** 1.3
        must_bot = 1.512 - 0.010 * np.clip(ax / 0.038, 0.0, 1.0) ** 1.3
        must_m = front_h & (ax < 0.040) & (Zf >= must_bot) & (Zf <= must_top) & (Y < -0.100)
        rgb[must_m] = c_hair

        # Stern set mouth
        lips = front_h & (ax < 0.023) & (Zf >= 1.500) & (Zf <= 1.508) & (Y < -0.106)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_city_guard", paint_guard, res=1024, roughness=0.82, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#eeece7", iris_hex="#4a5846", pupil_hex="#101214")

    # 2. Sturdy Cuffed Leather Watchman Boots with Steel Buckle Straps
    hero.build_fitted_boots(
        "GuardBoots", mat_leather, top_z=0.35, cuff_flare=0.016,
        sole_mat=mat_sole, trim_mat=mat_boot_cuff, trim_band=0.056,
    )
    hero.extract_shell(
        "GuardBootStrap",
        lambda rx, ry, rz, fs: (0.21 <= rz <= 0.24) and (fs in (14, 15, 16)),
        mat_leather_d, offset=0.013, thickness=0.006, smooth_iters=2,
    )

    # 3. Quilted Gambeson Sleeves, Mail Collar, Leather Bracer Cuffs & Dark Steel Breastplate/Backplate!
    # Padded quilted gambeson sleeves (with subtle rib bands) + chainmail forearm/elbow peeks!
    hero.extract_shell(
        "GuardGambesonSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R)) and (rz >= 0.99),
        mat_gambeson, offset=0.011, thickness=0.012, smooth_iters=3,
    )
    hero.extract_shell(
        "GuardMailForearms",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.94 <= rz <= 1.03),
        mat_mail, offset=0.012, thickness=0.009, smooth_iters=2,
    )
    hero.extract_shell(
        "GuardLeatherGauntletCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.870 <= rz <= 0.965),
        mat_leather_d, offset=0.011, thickness=0.010, cuff_z_band=(0.930, 0.965), cuff_flare=0.014, smooth_iters=2,
    )
    # Chainmail aventail/collar beneath the burnished steel gorget
    hero.extract_shell(
        "GuardMailCollar",
        lambda rx, ry, rz, fs: (1.375 <= rz <= 1.448) and (fs in (1, 17, 22)) and (abs(rx) < 0.135),
        mat_mail, offset=0.010, thickness=0.010, smooth_iters=2,
    )
    # Under-tabard quartered upper torso sleeves/flanks (shows cleanly at waist & beneath breastplate!)
    hero.extract_shell(
        "GuardUpperTabardR",
        lambda rx, ry, rz, fs: (0.88 <= rz <= 1.38) and (fs in (1, 18, 19)) and (rx <= 0.005),
        mat_crimson, offset=0.009, thickness=0.010, smooth_iters=2,
    )
    hero.extract_shell(
        "GuardUpperTabardL",
        lambda rx, ry, rz, fs: (0.88 <= rz <= 1.38) and (fs in (1, 18, 19)) and (rx >= -0.005),
        mat_gold_cloth, offset=0.009, thickness=0.010, smooth_iters=2,
    )

    # Dark Burnished-Steel Breastplate & Backplate (globose 14th-century infantry cuirass with flared fauld rim!)
    bp_obj = hero.extract_shell(
        "GuardBreastplate",
        lambda rx, ry, rz, fs: (1.00 <= rz <= 1.395) and (fs in (1, 18, 19)) and (abs(rx) < 0.215),
        mat_steel_dark, offset=0.020, thickness=0.015, cuff_z_band=(1.00, 1.07), cuff_flare=0.013, smooth_iters=5,
    )
    # Crisp central steel breastplate keel ridge hugging proud of the actual breastplate surface!
    def _bp_y(x_u, z_u, extra=0.005):
        y_m = _measure_shell_front_y(bp_obj, x_u * hs, z_u * hs)
        if y_m is None:
            y_m = _measure_front_surface_y(hero, x_u * hs, z_u * hs) - 0.036 * hs
        return y_m - extra * hs

    bm_keel = bmesh.new()
    loft_tube(
        bm_keel,
        [
            Vector((0, _bp_y(0.0, 1.35, 0.003), 1.35 * hs)),
            Vector((0, _bp_y(0.0, 1.24, 0.006), 1.24 * hs)),
            Vector((0, _bp_y(0.0, 1.13, 0.005), 1.13 * hs)),
            Vector((0, _bp_y(0.0, 1.03, 0.003), 1.03 * hs)),
        ],
        [0.004 * hs, 0.010 * hs, 0.009 * hs, 0.004 * hs],
        segs=4, aspect_x=0.72, aspect_y=1.15,
    )
    hero.attach_rigid_to_bone(make_bmesh_obj("GuardBreastplateKeel", bm_keel, mat_steel_hi, smooth=False), "chest")

    # Articulated steel gorget collar + authentic brass rivets cleanly along the upper gorget neckline rim!
    gorget_obj = hero.extract_shell(
        "GuardSteelGorget",
        lambda rx, ry, rz, fs: (1.355 <= rz <= 1.430) and (fs in (1, 17, 22)) and (abs(rx) < 0.148),
        mat_steel_hi, offset=0.018, thickness=0.011, smooth_iters=3,
    )
    for ri, rx_r in enumerate((-0.082, -0.040, 0.040, 0.082)):
        rz_r = 1.412 - abs(rx_r) * 0.14
        ry_r = _measure_shell_front_y(gorget_obj, rx_r * hs, rz_r * hs)
        if ry_r is None:
            ry_r = _measure_front_surface_y(hero, rx_r * hs, rz_r * hs) - 0.030 * hs
        hero.attach_rigid_to_bone(
            add_sphere_part(f"GuardPlateRivet_{ri}", Vector((rx_r * hs, ry_r - 0.004 * hs, rz_r * hs)), 0.0048 * hs, mat_brass, segs=7, rings=5),
            "chest",
        )
    # Crisp brass Valfoix heraldic cross emblem proud on center chest of the breastplate!
    fy_emb = _bp_y(0.0, 1.245, 0.008)
    hero.attach_rigid_to_bone(
        add_faceted_box("GuardChestCrossV", Vector((0, fy_emb, 1.242 * hs)), (0.011 * hs, 0.008 * hs, 0.068 * hs), None, mat_brass, bevel=0.0018 * hs),
        "chest",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box("GuardChestCrossH", Vector((0, fy_emb, 1.252 * hs)), (0.048 * hs, 0.008 * hs, 0.011 * hs), None, mat_brass, bevel=0.0018 * hs),
        "chest",
    )

    # 4. Stern Sculpted Watchman Mustache, Nape Hair & Burnished Steel Kettle Helm!
    hc = hb["center"]
    chin_y = hb["min_y"] + 0.018 * hs
    chin_z = hb["min_z"] + 0.016 * hs

    # Cropped brown hair peeking neatly under the back rim of the kettle helm
    hero.extract_shell(
        "GuardNapeHair",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and ((rz - dz) >= 1.495) and ((rz - dz) <= 1.595) and (ry > -0.040),
        mat_hair, offset=0.004, thickness=0.010, smooth_iters=3,
    )
    # Thick sculpted stern watchman handlebar/drooping mustache + neat chin soul-patch!
    bm_m = bmesh.new()
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_m,
            [
                Vector((hc.x + sgn * 0.003 * hs, chin_y - 0.008 * hs, chin_z + 0.058 * hs)),
                Vector((hc.x + sgn * 0.022 * hs, chin_y - 0.004 * hs, chin_z + 0.052 * hs)),
                Vector((hc.x + sgn * 0.039 * hs, chin_y + 0.008 * hs, chin_z + 0.037 * hs)),
                Vector((hc.x + sgn * 0.044 * hs, chin_y + 0.016 * hs, chin_z + 0.024 * hs)),
            ],
            [0.0082 * hs, 0.0092 * hs, 0.0062 * hs, 0.0028 * hs],
            segs=7, aspect_x=1.2, aspect_y=0.68,
        )
    # Neat small chin tuft under lower lip
    loft_tube(
        bm_m,
        [
            Vector((hc.x, chin_y + 0.003 * hs, chin_z + 0.028 * hs)),
            Vector((hc.x, chin_y + 0.006 * hs, chin_z + 0.014 * hs)),
        ],
        [0.0075 * hs, 0.0045 * hs],
        segs=6, aspect_x=1.1, aspect_y=0.6,
    )
    hero.attach_rigid_to_bone(make_bmesh_obj("GuardMustache", bm_m, mat_hair, smooth=True), "head")

    for kho in _build_kettle_helm(hb, hs, mat_steel, mat_steel_hi, mat_brass, mat_leather):
        hero.attach_rigid_to_bone(kho, "head")

    # 5. POSE: Proud At-Attention Valfoix City Watch Halberdier!
    #    - hand.R firmly grips tall vertical Medieval Halberd planted cleanly on the cobblestone base
    #    - hand.L rests confidently on his left-hip short sword pommel/belt
    pose_angles = {
        "pelvis": ( 0, -4, 0),
        "spine":  ( 2, -2, 0),
        "chest":  ( 2, -2, 0),
        "neck":   (-1,  5, 0),
        "head":   (-1,  6, 0),
    }
    ik_targets = {
        "leg.L": {"target": ( 0.165 * hs, -0.020 * hs, 0.075 * hs), "pole": ( 0.23 * hs, -0.68 * hs, 0.48 * hs)},
        "leg.R": {"target": (-0.165 * hs,  0.020 * hs, 0.075 * hs), "pole": (-0.23 * hs, -0.66 * hs, 0.48 * hs)},
        "arm.R": {
            "target": (-0.345 * hs, -0.220 * hs, 1.115 * hs),
            "pole":   (-0.465 * hs,  0.170 * hs, 1.030 * hs),
            "hand_euler": (4, 10, -10),
        },
        "arm.L": {
            "target": ( 0.228 * hs, -0.140 * hs, 0.960 * hs),
            "pole":   ( 0.445 * hs,  0.145 * hs, 1.070 * hs),
            "hand_euler": (-36, -24, 18),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.89,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.028 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -22.0, "R": -10.0},
    )

    # 6. Recenter XY & seat soles firmly on circular cobblestone base (radius=0.44, seed=74)
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("CityGuard", radius=0.44, height=0.090, style="cobble", seed=74)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 7. Articulated 3-Lame Burnished-Steel Shoulder Spaulders (post-pose around shoulders — ZERO pinching!)
    sh_blockers = [o for o in hero.all_objs if o is hero.body or "GuardGambeson" in o.name or "GuardBreastplate" in o.name]
    for side_lbl, side_sgn in (("L", 1.0), ("R", -1.0)):
        for spo in _build_articulated_spaulder(
            f"GuardSpaulder_{side_lbl}",
            bones[f"uarm.{side_lbl}"]["head"],
            bones[f"uarm.{side_lbl}"]["tail"],
            sh_blockers,
            side_sgn,
            mat_steel,
            mat_steel_hi,
            mat_brass,
            mat_leather_d,
        ):
            hero.add_post_prop(spo)

    # 8. Crimson-and-Gold Quartered Heraldic Tabard Skirt (ZERO leg clipping!)
    waist_z = bones["pelvis"]["tail"].z - 0.012
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    tabard_hem_z = base_top_z + 0.355  # Shows sturdy cuffed leather boots cleanly below tabard!
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "GuardBoots" in o.name]

    for to in _build_quartered_heraldic_tabard(
        pel_c, waist_z + 0.016, tabard_hem_z,
        max(0.156, w_rx + 0.022), max(0.128, w_ry + 0.020),
        leg_blockers, mat_crimson, mat_gold_cloth, mat_trim,
    ):
        hero.add_post_prop(to)

    # 9. Heavy Watchman Leather Belt w/ Brass Buckle + Left-Hip Short Sword Scabbard (under hand.L!) & Pouch!
    belt_rx = max(0.162, w_rx + 0.028)
    belt_ry = max(0.132, w_ry + 0.026)
    pel_fwd = (bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0)))
    for bo in _build_post_waist_belt(
        "GuardWaistBelt", Vector((pel_c.x, pel_c.y, waist_z + 0.018)),
        belt_rx, belt_ry, 0.052, mat_leather, pel_fwd,
        buckle_mat=mat_brass, buckle_size=(0.050, 0.017, 0.054), thick=0.014,
    ):
        hero.add_post_prop(bo)

    hf_l = _measure_posed_hand_frame(hero, "L")
    for swo in _build_guard_hip_sword_and_pouch(
        pel_c, waist_z + 0.018, belt_rx, belt_ry, hf_l,
        mat_leather, mat_steel_hi, mat_brass, mat_leather_d,
    ):
        hero.add_post_prop(swo)

    # 10. Tall Gleaming Steel Medieval Halberd gripped firmly in hand.R & planted cleanly on cobbles!
    hf_r = _measure_posed_hand_frame(hero, "R")
    for ho in _build_guard_halberd(hf_r, base_top_z, mat_wood, mat_steel_hi, mat_steel_dark, mat_brass, mat_crimson):
        hero.add_post_prop(ho)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_city_guard", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=10200)


# ===========================================================================
# 2. NPC TAVERN KEEPER — Valfoix Innkeeper / Merchant
# ===========================================================================

def _build_innkeeper_curly_hair_and_beard(hero, hb, hs, dz, mat_hair, mat_hair_hi):
    """
    Sculpt cohesive, neatly trimmed short curly/wavy warm-brown innkeeper hair (layered organic S-wave
    curls hugging the entire crown, temples & nape with ZERO isolated spheres!) + cheerful full rounded beard!
    """
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5

    # 1. Plump Cohesive Short Curly Hair Volume hugging skull cleanly
    hero.extract_shell(
        "KeeperHairCap",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and (
            ((rz - dz) > 1.606)
            or ((rz - dz) > 1.545 and ry > -0.052)
            or ((rz - dz) > 1.495 and ry > 0.002)
        ),
        mat_hair, offset=0.007, thickness=0.019, smooth_iters=5,
    )

    # Overlapping sculpted wavy/curly hair ribbons covering crown, temples & nape seamlessly!
    bm_c1, bm_c2 = bmesh.new(), bmesh.new()
    # A. Radial swept wavy crown locks flowing cleanly from crown swirl down to temples & nape
    for i in range(18):
        ang = math.radians(-115.0 + 230.0 * (i / 17.0))  # 0 = back (+Y), +-115 = temples
        ca, sa = math.cos(ang), math.sin(ang)
        is_side = (ca < 0.05)
        wiggle = (0.011 if (i % 2 == 0) else -0.011) * hs
        p0 = Vector((hc.x + sa * hw * 0.22, hc.y + ca * hd * 0.22 - 0.010 * hs, hb["max_z"] + 0.012 * hs))
        p1 = Vector((hc.x + sa * hw * 0.80 + ca * wiggle, hc.y + ca * hd * 0.80 - sa * wiggle, hb["max_z"] - 0.008 * hs))
        p2 = Vector((hc.x + sa * hw * 1.07 - ca * wiggle * 0.9, hc.y + ca * hd * 1.06 + sa * wiggle * 0.9, hc.z + 0.036 * hs))
        drop_z = (0.002 if is_side else 0.056) * hs
        p3 = Vector((hc.x + sa * hw * 1.04 + ca * wiggle * 0.6, hc.y + ca * hd * 1.04 - sa * wiggle * 0.6, hc.z - drop_z))
        target_bm = bm_c1 if (i % 3 != 0) else bm_c2
        loft_tube(target_bm, [p0, p1, p2, p3], [0.014 * hs, 0.018 * hs, 0.016 * hs, 0.007 * hs], segs=7, aspect_x=1.65, aspect_y=0.58)

    # B. Natural side-parted wavy/curly forehead locks (varied heights, ZERO straight bowl-cut shelf!)
    for bi in range(7):
        tu = (bi / 6.0) * 2.0 - 1.0  # -1..+1 across brow
        ang = tu * math.radians(58.0)
        sx, cy_off = math.sin(ang), math.cos(ang)
        # Side-part slightly left of center (tu ~ +0.25) so curls sweep organically outward!
        sweep = 1.0 if tu >= 0.18 else -1.0
        wave_h = (0.010 * math.sin(bi * 1.9 + 0.5) + 0.008 * abs(tu - 0.2)) * hs
        f0 = Vector((hc.x + sx * hw * 0.52, hc.y - cy_off * hd * 0.36, hb["max_z"] + 0.008 * hs))
        f1 = Vector((hc.x + sx * hw * 0.80 + sweep * 0.008 * hs, hb["min_y"] + 0.046 * hs + abs(tu) * 0.022 * hs, hb["max_z"] - 0.010 * hs - abs(tu) * 0.012 * hs))
        f2 = Vector((hc.x + sx * hw * 0.94 + sweep * 0.016 * hs, hb["min_y"] + 0.038 * hs + abs(tu) * 0.028 * hs, hb["eye_z"] + 0.062 * hs + wave_h - abs(tu) * 0.012 * hs))
        target_bm = bm_c2 if (bi % 2 == 0) else bm_c1
        loft_tube(target_bm, [f0, f1, f2], [0.013 * hs, 0.014 * hs, 0.007 * hs], segs=7, aspect_x=1.50, aspect_y=0.52)

    hero.attach_rigid_to_bone(make_bmesh_obj("KeeperHairCurlsA", bm_c1, mat_hair, smooth=True), "head")
    hero.attach_rigid_to_bone(make_bmesh_obj("KeeperHairCurlsB", bm_c2, mat_hair_hi, smooth=True), "head")

    # 2. Cheerful Full Neatly Trimmed Rounded Innkeeper Beard & Bushy Smiling Mustache!
    hero.extract_shell(
        "KeeperBeardBase",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            (ry < -0.042)
            and ((rz - dz) >= 1.442)
            and ((rz - dz) <= 1.496 + 0.038 * min(1.0, max(0.0, (abs(rx) - 0.024) / 0.038)))
            and (abs(rx) < 0.074)
        ),
        mat_hair, offset=0.0035, thickness=0.012, smooth_iters=5,
    )

    chin_y = hb["min_y"] + 0.018 * hs
    chin_z = hb["min_z"] + 0.016 * hs
    bm_bd = bmesh.new()
    # Full rounded jovial chin & jaw beard blending softly along jawline
    for bi in range(7):
        tu = (bi / 6.0) * 2.0 - 1.0
        p0 = Vector((hc.x + tu * 0.060 * hs, chin_y + abs(tu) * 0.036 * hs, chin_z + 0.036 * hs * abs(tu) + 0.006 * hs))
        p1 = Vector((hc.x + tu * 0.045 * hs, chin_y - 0.005 * hs + abs(tu) * 0.018 * hs, chin_z - 0.016 * hs))
        p2 = Vector((hc.x + tu * 0.020 * hs, chin_y - 0.002 * hs + abs(tu) * 0.012 * hs, chin_z - (0.040 - 0.016 * abs(tu)) * hs))
        loft_tube(bm_bd, [p0, p1, p2], [0.013 * hs, 0.015 * hs, 0.009 * hs], segs=7, aspect_x=1.28, aspect_y=0.70)

    # Cheerful plump smiling tavern-master mustache framing warm lips cleanly!
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_bd,
            [
                Vector((hc.x + sgn * 0.003 * hs, chin_y - 0.008 * hs, chin_z + 0.058 * hs)),
                Vector((hc.x + sgn * 0.022 * hs, chin_y - 0.005 * hs, chin_z + 0.055 * hs)),
                Vector((hc.x + sgn * 0.039 * hs, chin_y + 0.008 * hs, chin_z + 0.048 * hs)),
            ],
            [0.0080 * hs, 0.0088 * hs, 0.0048 * hs],
            segs=7, aspect_x=1.2, aspect_y=0.70,
        )
    hero.attach_rigid_to_bone(make_bmesh_obj("KeeperFullBeard", bm_bd, mat_hair, smooth=True), "head")


def _build_tavern_canvas_apron(pel_center, waist_z, hem_z, rx, ry, body_objs, mat_canvas, mat_stain, mat_tie):
    """
    Build a stained warm-tan canvas tavern apron tied cleanly at the waist:
    - Gently pleated canvas skirt draping across front & hips (ZERO leg clipping!),
    - Darker ale/flour-weathered lower hem accent & handy stitched front tavern pocket,
    - Canvas waist tie-band knotted in a crisp bow with hanging tails at the lower back!
    """
    objs = []
    u_segs = 20
    v_segs = 10
    bm = bmesh.new()
    grid = []
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        ang_span = math.radians(102.0 + 12.0 * tv)
        rx_c = rx + 0.016 + 0.046 * (tv ** 1.12)
        ry_c = ry + 0.018 + 0.052 * (tv ** 1.12)
        row = []
        for iu in range(u_segs + 1):
            tu = (iu / float(u_segs)) * 2.0 - 1.0
            ang = -math.pi * 0.5 + tu * ang_span
            pleat = math.sin(tu * math.pi * 5.0) * 0.009 * (tv ** 1.15)
            px = pel_center.x + math.cos(ang) * (rx_c + pleat)
            py = pel_center.y + math.sin(ang) * (ry_c + pleat)
            pz = waist_z + (hem_z - waist_z) * tv
            row.append(bm.verts.new(Vector((px, py, pz))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    apron = make_bmesh_obj("KeeperCanvasApron", bm, mat_canvas, smooth=True)
    enforce_body_clearance(
        apron, body_objs, min_gap=0.022, push_bias=Vector((0.0, -0.8, 0.0)),
        smooth_iters=3, pin_top_z=waist_z - 0.020,
    )
    stride = u_segs + 1
    verts = apron.data.vertices
    hem_pts = [verts[v_segs * stride + iu].co.copy() for iu in range(u_segs + 1)]
    # Grab a clean pocket anchor on the right-front apron
    p_mid = verts[int(v_segs * 0.36) * stride + int(u_segs * 0.34)].co.copy()

    solidify_and_apply(apron, 0.011, offset=1.0, smooth=True)
    objs.append(apron)

    # Weathered stained lower apron hem band & stitched canvas front pocket!
    bm_h = bmesh.new()
    h_off = [p + Vector((p.x - pel_center.x, p.y - pel_center.y, 0.0)).normalized() * 0.010 + Vector((0, 0, 0.006)) for p in hem_pts]
    loft_tube(bm_h, h_off, [0.0072] * len(h_off), segs=6, aspect_x=0.85, aspect_y=1.35)
    objs.append(make_bmesh_obj("KeeperApronStainedHem", bm_h, mat_stain, smooth=True))

    out_p = Vector((p_mid.x - pel_center.x, p_mid.y - pel_center.y, 0.0)).normalized()
    yaw_p = math.degrees(math.atan2(out_p.x, -out_p.y))
    objs.append(add_faceted_box(
        "KeeperApronPocket", p_mid + out_p * 0.016, (0.088, 0.014, 0.082),
        rot_deg(4, 0, yaw_p), mat_stain, bevel=0.004,
    ))

    # Tied Canvas Apron Waistband hugging snugly around front & arched lower back (ZERO gap in side view!)
    segs = 32
    bm_wb = bmesh.new()
    wb_pts = []
    back_ry = ry * 0.84 + 0.018
    front_ry = ry + 0.022
    for k in range(segs + 1):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        cur_ry = back_ry if sa > 0 else front_ry
        wb_pts.append(Vector((pel_center.x + ca * (rx + 0.022), pel_center.y + sa * cur_ry, waist_z + 0.010)))
    loft_tube(bm_wb, wb_pts, [0.014] * len(wb_pts), segs=6, aspect_x=0.65, aspect_y=1.45, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("KeeperApronWaistTie", bm_wb, mat_tie, smooth=True))

    knot_c = Vector((pel_center.x, pel_center.y + back_ry + 0.010, waist_z + 0.010))
    objs.append(add_sphere_part("KeeperApronBackKnot", knot_c, 0.019, mat_tie, segs=10, rings=8, scale_vec=(1.2, 0.85, 0.95)))
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        bm_tail = bmesh.new()
        t_pts = [
            knot_c + Vector((sgn * 0.008, 0.004, -0.004)),
            knot_c + Vector((sgn * 0.032, 0.018, -0.068)),
            knot_c + Vector((sgn * 0.044, 0.016, -0.146)),
        ]
        loft_tube(bm_tail, t_pts, [0.011, 0.013, 0.009], segs=6, aspect_x=1.45, aspect_y=0.32)
        objs.append(make_bmesh_obj(f"KeeperApronTieTail_{lbl}", bm_tail, mat_tie, smooth=True))
    return objs


def _build_innkeeper_belt_gear(pel_center, waist_z, rx, ry, mat_brass, mat_leather, mat_leather_d):
    """Build the innkeeper's brass cellar key-ring (3 brass keys) & plump leather coin purse at his right hip!"""
    objs = []
    # 1. Plump Leather Coin Purse hanging at front-right hip (-X, -Y)!
    pc = Vector((pel_center.x - rx * 0.84 - 0.022, pel_center.y - ry * 0.65 - 0.014, waist_z - 0.068))
    objs.append(add_sphere_part(
        "KeeperCoinPurseBody", pc, 0.042, mat_leather, segs=12, rings=10, scale_vec=(0.92, 0.86, 1.08),
    ))
    # Cinched drawstring neck + ruffled leather top crown + brass tie-cord ring!
    neck_p = pc + Vector((0.004, 0.002, 0.044))
    objs.append(add_faceted_cylinder("KeeperCoinPurseNeck", neck_p, 0.020, 0.015, 0.022, rot_deg(8, -10, 0), mat_leather_d, segs=10, bevel=0.002, smooth=True))
    objs.append(add_faceted_cylinder("KeeperCoinPurseTop", neck_p + Vector((0.002, 0, 0.016)), 0.016, 0.025, 0.016, rot_deg(8, -10, 0), mat_leather, segs=10, bevel=0.002, smooth=True))
    objs.append(add_faceted_cylinder("KeeperCoinPurseCord", neck_p, 0.021, 0.021, 0.008, rot_deg(8, -10, 0), mat_brass, segs=10, bevel=0.001, smooth=True))
    # Leather loop hanging purse from apron waistband
    objs.append(add_faceted_box("KeeperCoinPurseStrap", neck_p + Vector((0.008, 0.004, 0.024)), (0.012, 0.014, 0.042), rot_deg(6, -12, 0), mat_leather_d, bevel=0.002))

    # 2. Gleaming Brass Key-Ring with 3 sculpted tavern/cellar keys hanging clearly at right-front hip (-X)!
    kr_c = Vector((pel_center.x - rx - 0.030, pel_center.y - 0.018, waist_z - 0.026))
    bm_kr = bmesh.new()
    kr_pts = []
    for k in range(17):
        a = 2.0 * math.pi * k / 16.0
        kr_pts.append(kr_c + Vector((-0.006, math.cos(a) * 0.019, math.sin(a) * 0.019)))
    loft_tube(bm_kr, kr_pts, [0.0038] * len(kr_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("KeeperBrassKeyRing", bm_kr, mat_brass, smooth=True))
    objs.append(add_faceted_box("KeeperKeyRingStrap", kr_c + Vector((0.008, 0, 0.024)), (0.012, 0.014, 0.034), rot_deg(0, -10, 0), mat_leather_d, bevel=0.002))

    for ki, (ky_off, kz_len, k_tilt) in enumerate(((-0.012, 0.076, -12.0), (0.001, 0.094, 2.0), (0.014, 0.068, 12.0))):
        k_top = kr_c + Vector((-0.008, ky_off, -0.015))
        k_rot = rot_deg(k_tilt, -10, 0)
        k_bot = k_top + (k_rot.to_3x3() @ Vector((0, 0, -kz_len)))
        bm_k = bmesh.new()
        loft_tube(bm_k, [k_top, k_bot], [0.0040, 0.0034], segs=6)
        objs.append(make_bmesh_obj(f"KeeperKeyShaft_{ki}", bm_k, mat_brass, smooth=True))
        objs.append(add_sphere_part(f"KeeperKeyBow_{ki}", k_top + Vector((0, 0, -0.004)), 0.0095, mat_brass, segs=8, rings=6, scale_vec=(0.45, 1.0, 1.0)))
        objs.append(add_faceted_box(f"KeeperKeyBit_{ki}", k_bot + Vector((0, -0.009, 0.012)), (0.0045, 0.018, 0.015), k_rot, mat_brass, bevel=0.001))

    return objs


def _build_oak_ale_tankard(hand_R_frame, mat_oak, mat_oak_d, mat_brass, mat_foam):
    """
    Build a hearty carved brass-banded oak Ale Tankard topped with billowing creamy white frothy foam,
    raised warmly in hand.R!
    The tankard's carved C-handle passes cleanly right through hand.R's `grip_center`, placing the
    barrel body cleanly proud of his knuckles with ZERO hand-barrel clipping!
    """
    objs = []
    grip_c = hand_R_frame["grip_center"]
    # Upright cheerful toast orientation tilted slightly outward-forward (~12 deg)
    up_ax = Vector((-0.14, -0.14, 0.98)).normalized()
    # Direction from handle toward tankard barrel center: outward-forward along finger_dir / away from wrist
    f_dir = hand_R_frame["finger_dir"]
    barrel_dir = Vector((f_dir.x, f_dir.y, 0.0))
    if barrel_dir.length < 0.25:
        barrel_dir = Vector((-0.45, -0.89, 0.0))
    barrel_dir = (barrel_dir - up_ax * barrel_dir.dot(up_ax)).normalized()
    # Ensure barrel sits forward (-Y) & slightly outward (-X) of the hand so it reads boldly!
    if barrel_dir.y > -0.15:
        barrel_dir = (Vector((-0.38, -0.92, 0.0)) - up_ax * (-0.14 * -0.38 - 0.14 * -0.92)).normalized()
    R = _rot_from_z_axis(up_ax, barrel_dir)

    # Tankard dimensions (chunky, readable tabletop miniature scale!)
    r_bot = 0.056
    r_mid = 0.062
    r_top = 0.052
    h_mug = 0.146
    # Place barrel center cleanly outside the curled hand fingers (grip_c lies inside the handle arc!)
    barrel_c = grip_c + barrel_dir * (r_mid + 0.036) + up_ax * 0.006

    def _tpt(lx, ly, lz):
        return barrel_c + R @ Vector((lx, ly, lz))

    # 1. Tapered Staved Oak Tankard Barrel Body (slightly barrel-bellied!)
    segs = 14
    bm_b = bmesh.new()
    prof = [
        (-h_mug * 0.50, r_bot * 0.94),
        (-h_mug * 0.44, r_bot),
        (-h_mug * 0.12, r_mid),
        ( h_mug * 0.22, r_mid * 0.96),
        ( h_mug * 0.50, r_top),
        ( h_mug * 0.48, r_top * 0.84),
        ( h_mug * 0.34, r_top * 0.80),
    ]
    rings = []
    for pz, pr in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            # Subtle stave fluting
            flute = 1.0 + 0.015 * math.cos(k * math.pi)
            ring.append(bm_b.verts.new(_tpt(math.cos(a) * pr * flute, math.sin(a) * pr * flute, pz)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_b.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_b.faces.new(list(reversed(rings[0])))
    bm_b.faces.new(rings[-1])
    objs.append(make_bmesh_obj("KeeperTankardOakBody", bm_b, mat_oak, smooth=False))

    # 2. Gleaming Brass Hoops (lower & upper barrel bands) + Brass Rim & Tiny Rivets!
    for bi, (bz, br, bh) in enumerate((
        (-h_mug * 0.34, r_bot + 0.0045, 0.018),
        ( h_mug * 0.30, r_top + 0.0060, 0.018),
    )):
        objs.append(add_faceted_cylinder(
            f"KeeperTankardBrassBand_{bi}", _tpt(0, 0, bz), br, br * 0.99, bh, R, mat_brass, segs=16, bevel=0.002, smooth=True,
        ))
        for ri in range(6):
            a = 2.0 * math.pi * ri / 6.0 + 0.3
            objs.append(add_sphere_part(
                f"KeeperTankardRivet_{bi}_{ri}", _tpt(math.cos(a) * (br + 0.002), math.sin(a) * (br + 0.002), bz),
                0.0038, mat_brass, segs=6, rings=5,
            ))

    # 3. Carved Oak C-Handle passing RIGHT THROUGH hand.R's `grip_center`!
    bm_h = bmesh.new()
    h_pts = [
        _tpt(-r_top * 0.88, 0.0,  h_mug * 0.34),
        _tpt(-r_mid - 0.022, 0.0,  h_mug * 0.32),
        grip_c + up_ax * 0.022,
        grip_c,
        grip_c - up_ax * 0.028,
        _tpt(-r_mid - 0.018, 0.0, -h_mug * 0.32),
        _tpt(-r_bot * 0.88, 0.0, -h_mug * 0.34),
    ]
    loft_tube(bm_h, h_pts, [0.011, 0.012, 0.012, 0.0115, 0.012, 0.012, 0.011], segs=8, aspect_x=0.85, aspect_y=1.18)
    objs.append(make_bmesh_obj("KeeperTankardHandle", bm_h, mat_oak_d, smooth=True))

    # 4. Lush Billowing Creamy-White Frothy Ale Foam Mound + Cheeky Foam Drips down the Rim!
    bm_f = bmesh.new()
    foam_blobs = [
        # (lx, ly, lz, rad, sx, sy, sz)
        ( 0.000,  0.000, h_mug * 0.56, 0.044, 1.15, 1.12, 0.88),
        ( 0.022,  0.016, h_mug * 0.55, 0.032, 1.05, 1.00, 0.85),
        (-0.020,  0.022, h_mug * 0.54, 0.030, 1.05, 1.05, 0.82),
        ( 0.026, -0.020, h_mug * 0.54, 0.031, 1.00, 1.05, 0.84),
        (-0.024, -0.018, h_mug * 0.53, 0.028, 1.00, 1.00, 0.82),
        ( 0.006,  0.004, h_mug * 0.72, 0.030, 1.08, 1.02, 0.85),
        (-0.010,  0.012, h_mug * 0.68, 0.024, 1.00, 1.00, 0.84),
        ( 0.018, -0.008, h_mug * 0.67, 0.022, 1.00, 1.00, 0.85),
    ]
    for lx, ly, lz, rad, sx, sy, sz in foam_blobs:
        c_blob = _tpt(lx, ly, lz)
        M = Matrix.Translation(c_blob) @ R.to_4x4() @ Matrix.Diagonal((sx, sy, sz, 1.0))
        bmesh.ops.create_uvsphere(bm_f, u_segments=9, v_segments=7, radius=rad, matrix=M)
    # Two lively creamy foam drips spilling over the front/outer lip of the tankard!
    for d_ang, d_len in ((0.25, 0.056), (-0.75, 0.042)):
        ca, sa = math.cos(d_ang), math.sin(d_ang)
        d_pts = [
            _tpt(ca * (r_top + 0.002), sa * (r_top + 0.002), h_mug * 0.51),
            _tpt(ca * (r_top + 0.007), sa * (r_top + 0.007), h_mug * 0.51 - d_len * 0.55),
            _tpt(ca * (r_top + 0.008), sa * (r_top + 0.008), h_mug * 0.51 - d_len),
        ]
        loft_tube(bm_f, d_pts, [0.012, 0.0085, 0.0065], segs=7)
    objs.append(make_bmesh_obj("KeeperTankardFoam", bm_f, mat_foam, smooth=True))
    return objs


def _build_tavern_ledger_and_scroll(hand_L_frame, mat_cover, mat_pages, mat_brass, mat_parchment, mat_parch_d, mat_wax, mat_ribbon):
    """
    Build a thick leather-bound Tavern Bounty Ledger & tucked rolled parchment scroll cradled cleanly
    in hand.L against the innkeeper's left hip & forearm!
    """
    objs = []
    # Book frame: +Z = height of ledger, +Y = outward front cover facing forward-left, +X = across cover width
    book_up = Vector((0.20, 0.14, 0.97)).normalized()
    book_fwd = Vector((0.46, -0.88, 0.10)).normalized()
    book_right = book_up.cross(book_fwd).normalized()
    book_up = book_fwd.cross(book_right).normalized()
    R = Matrix((
        (book_right.x, book_fwd.x, book_up.x),
        (book_right.y, book_fwd.y, book_up.y),
        (book_right.z, book_fwd.z, book_up.z),
    ))

    # Anchor ledger cradled cleanly in hand.L's curled palm/fingers, tucked snugly against his left ribs/hip!
    bc = hand_L_frame["inner_palm"] + book_up * 0.074 + book_fwd * 0.006 + book_right * (-0.036)
    bw = 0.156
    bh = 0.206
    bt = 0.058

    def _bpt(lx, ly, lz):
        return bc + R @ Vector((lx, ly, lz))

    # Thick Aged Leather Covers & Ribbed Spine
    for sgn, lbl in ((1.0, "Front"), (-1.0, "Back")):
        objs.append(add_faceted_box(
            f"KeeperLedgerCover_{lbl}", _bpt(0.0, sgn * (bt * 0.44), 0.0),
            (bw, 0.011, bh), R, mat_cover, bevel=0.003,
        ))
    objs.append(add_faceted_box(
        "KeeperLedgerSpine", _bpt(bw * 0.485, 0.0, 0.0),
        (0.015, bt * 0.98, bh * 1.005), R, mat_cover, bevel=0.004,
    ))
    for ri, rz in enumerate((-0.074, -0.037, 0.0, 0.037, 0.074)):
        objs.append(add_faceted_box(
            f"KeeperLedgerSpineRib_{ri}", _bpt(bw * 0.515, 0.0, rz),
            (0.008, bt * 1.04, 0.011), R, mat_cover, bevel=0.002,
        ))
    # Thick Cream-Parchment Account Pages
    objs.append(add_faceted_box(
        "KeeperLedgerPages", _bpt(-0.005, 0.0, 0.0),
        (bw * 0.92, bt * 0.78, bh * 0.93), R, mat_pages, bevel=0.002,
    ))
    # 4 Brass Corner Fittings + Central Brass Ledger Clasp & Tavern Coin/Crest Plate on Front Cover!
    for ci, (sx, sz) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        objs.append(add_faceted_box(
            f"KeeperLedgerCorner_{ci}", _bpt(sx * (bw * 0.41), bt * 0.505, sz * (bh * 0.42)),
            (0.024, 0.007, 0.024), R, mat_brass, bevel=0.002,
        ))
    objs.append(add_faceted_box(
        "KeeperLedgerFrontPlate", _bpt(0.0, bt * 0.515, 0.018),
        (0.068, 0.006, 0.044), R, mat_brass, bevel=0.002,
    ))
    objs.append(add_faceted_box(
        "KeeperLedgerClasp", _bpt(-bw * 0.47, 0.0, 0.0),
        (0.015, bt * 1.08, 0.024), R, mat_brass, bevel=0.002,
    ))

    # Rolled Parchment Bounty Scroll tucked diagonally right against the outer cover/top of the Ledger!
    sc_dir = (book_up * 0.88 + book_right * 0.47).normalized()
    R_sc = _rot_from_z_axis(sc_dir, book_fwd)
    sc_c = _bpt(-0.022, bt * 0.50 + 0.022, 0.028)
    objs.append(add_faceted_cylinder(
        "KeeperBountyScroll", sc_c, 0.020, 0.021, 0.228, R_sc, mat_parchment, segs=14, bevel=0.002, smooth=True,
    ))
    for sgn, lbl in ((-1.0, "Bot"), (1.0, "Top")):
        objs.append(add_faceted_cylinder(
            f"KeeperBountyScrollCore_{lbl}", sc_c + sc_dir * (sgn * 0.111),
            0.012, 0.012, 0.012, R_sc, mat_parch_d, segs=10, bevel=0.001, smooth=True,
        ))
    # Crimson tie ribbon + wax bounty seal on the scroll!
    objs.append(add_faceted_cylinder(
        "KeeperBountyScrollBand", sc_c, 0.0225, 0.0225, 0.014, R_sc, mat_ribbon, segs=14, bevel=0.0015, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        "KeeperBountyScrollSeal", sc_c + book_fwd * 0.022, 0.015, 0.014, 0.007,
        _rot_from_z_axis(book_fwd, sc_dir), mat_wax, segs=12, bevel=0.002, smooth=True,
    ))
    return objs


def build_npc_tavern_keeper(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="stocky",
        height_mult=0.97,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.15},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — warm cream linen shirt, maroon-brown wool vest/doublet, warm-tan canvas apron, carved oak & frothy foam
    mat_linen      = make_pbr_mat("KeeperLinen",      "#d8ceba", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_linen_roll = make_pbr_mat("KeeperLinenRoll",  "#c2b69e", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_vest       = make_pbr_mat("KeeperVest",       "#5a2826", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_vest_trim  = make_pbr_mat("KeeperVestTrim",   "#3e1a18", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_apron      = make_pbr_mat("KeeperApron",      "#ab9272", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_apron_st   = make_pbr_mat("KeeperApronStain", "#80684d", metallic=0.0,  roughness=0.90, mobile_mat_type=0)
    mat_apron_tie  = make_pbr_mat("KeeperApronTie",   "#967d5f", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_hair       = make_pbr_mat("KeeperHair",       "#4e3322", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_hair_hi    = make_pbr_mat("KeeperHairHi",     "#66442d", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_leather    = make_pbr_mat("KeeperLeather",    "#4a2f1e", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("KeeperLeatherD",   "#301d12", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_shoe       = make_pbr_mat("KeeperShoe",       "#362318", metallic=0.02, roughness=0.76, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("KeeperSole",       "#1a120e", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_brass      = make_pbr_mat("KeeperBrass",      "#bc943e", metallic=0.82, roughness=0.30, mobile_mat_type=1)
    mat_oak        = make_pbr_mat("KeeperTankardOak", "#5e3b22", metallic=0.0,  roughness=0.72, mobile_mat_type=0)
    mat_oak_d      = make_pbr_mat("KeeperTankardDk",  "#432917", metallic=0.0,  roughness=0.76, mobile_mat_type=0)
    mat_foam       = make_pbr_mat("KeeperAleFoam",    "#f3ede2", metallic=0.0,  roughness=0.68, mobile_mat_type=0)
    mat_book_cov   = make_pbr_mat("KeeperBookCov",    "#4f271b", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_pages      = make_pbr_mat("KeeperBookPages",  "#d9ceb4", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_parchment  = make_pbr_mat("KeeperParchment",  "#ddd1b6", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_parch_d    = make_pbr_mat("KeeperParchmentD", "#b5a687", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_wax        = make_pbr_mat("KeeperWaxSeal",    "#8a1f24", metallic=0.0,  roughness=0.48, mobile_mat_type=0)
    mat_ribbon     = make_pbr_mat("KeeperRibbon",     "#781d22", metallic=0.0,  roughness=0.78, mobile_mat_type=0)

    # 1. Friendly Rosy-Cheeked Innkeeper Face, Cream Linen Shirt, Exposed Forearms & Dark Wool Breeches UV Texture
    c_breech  = hex_rgb01("#332f2b")
    c_breechd = hex_rgb01("#24211e")
    c_linen   = hex_rgb01("#d8ceba")
    c_skin    = hex_rgb01("#cf9b7c")
    c_skin_hi = hex_rgb01("#dfa98a")
    c_skin_sh = hex_rgb01("#a06f54")
    c_rosy    = hex_rgb01("#cc6f62")
    c_hair    = hex_rgb01("#4e3322")
    c_brow    = hex_rgb01("#3b2517")
    c_lip     = hex_rgb01("#ad6458")

    def paint_keeper(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_breech
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_uarm = np.isin(FS, [FS_UARM_L, FS_UARM_R])
        is_farm = np.isin(FS, [FS_FARM_L, FS_FARM_R])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_uarm) & (~is_farm) & (~is_hands)

        rgb[(Z < 0.88) & (NY > 0.20)] = c_breechd
        # Cream linen shirt on torso & upper arms above rolled cuffs
        shirt_m = (is_torso & (Z >= 0.86) & (Z <= 1.430)) | (is_uarm & (Z >= 1.13))
        rgb[shirt_m] = c_linen

        # Warm rosy-tanned skin on head, throat V, forearms & sturdy bare hands!
        front_v = (Y < -0.02) & (ax < 0.044) & (Z > 1.32)
        skin_m = is_head | is_farm | (is_uarm & (Z < 1.13)) | is_hands | (is_torso & ((Z > 1.425) | front_v))
        rgb[skin_m] = c_skin

        # Curly brown hairline
        scalp = is_head & ((Zf > 1.610) | (Y > -0.024) | ((ax > 0.060) & (Zf > 1.545)))
        rgb[scalp] = c_hair

        front_h = is_head & (Y < -0.045)
        # Cheerful warm rosy cheeks & warm ruddy nose tip!
        rosy_ck = np.exp(-(((ax - 0.039) / 0.023) ** 2 + ((Zf - 1.538) / 0.018) ** 2))
        rosy_ck = np.where(front_h, rosy_ck * 0.56, 0.0)
        rgb = rgb * (1.0 - rosy_ck[..., None]) + c_rosy * rosy_ck[..., None]

        rosy_ns = np.exp(-((ax / 0.014) ** 2 + ((Zf - 1.544) / 0.015) ** 2))
        rosy_ns = np.where(front_h, rosy_ns * 0.30, 0.0)
        rgb = rgb * (1.0 - rosy_ns[..., None]) + c_rosy * rosy_ns[..., None]

        # Friendly warm gently arched brown brows + subtle warm smile creases around eyes!
        brow_z = 1.588 + 0.007 * np.sin(np.clip((ax - 0.010) / 0.044, 0.0, 1.0) * math.pi)
        brows = front_h & (ax > 0.010) & (ax < 0.055) & (np.abs(Zf - brow_z) < 0.0050) & (Y < -0.098)
        rgb[brows] = c_brow
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.62 + c_skin_sh * 0.38

        # Cheerful full trimmed beard underpaint (leaving warm smiling mouth clear!)
        beard_top = 1.500 + 0.042 * np.clip((ax - 0.026) / 0.038, 0.0, 1.0)
        beard_w = np.clip((beard_top - Zf) / 0.012, 0.0, 1.0) * np.clip((0.078 - ax) / 0.012, 0.0, 1.0)
        mouth_open = (ax < 0.025) & (Zf > 1.498) & (Zf < 1.514)
        beard_w = np.where(front_h & (Zf > 1.440) & (~mouth_open), beard_w * 0.88, 0.0)
        rgb = rgb * (1.0 - beard_w[..., None]) + c_hair * beard_w[..., None]

        # Warm smiling mouth line upturned gently at corners!
        smile_z = 1.504 + 0.0045 * np.clip(ax / 0.024, 0.0, 1.0) ** 1.6
        lips = front_h & (ax < 0.024) & (np.abs(Zf - smile_z) < 0.0045) & (Y < -0.105)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_tavern_keeper", paint_keeper, res=1024, roughness=0.84, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#f0ece4", iris_hex="#68472b", pupil_hex="#140d08")

    # 2. Sturdy Dark-Leather Medieval Tavern Shoes (low cuffed ankle shoes w/ brass side buckles!)
    hero.build_fitted_boots(
        "KeeperLeatherShoes", mat_shoe, top_z=0.195, cuff_flare=0.012,
        sole_mat=mat_sole, trim_mat=mat_leather_d, trim_band=0.036,
    )

    # 3. Cream Linen Shirt w/ Open Collar & Rolled-Up Sleeves + Buttoned Maroon-Brown Wool Vest/Doublet!
    hero.extract_shell(
        "KeeperLinenShirt",
        lambda rx, ry, rz, fs: (0.86 <= rz <= 1.430) and (fs in (1, 18, 19)),
        mat_linen, offset=0.008, thickness=0.011, smooth_iters=3,
    )
    hero.extract_shell(
        "KeeperLinenCollar",
        lambda rx, ry, rz, fs: (1.388 <= rz <= 1.442) and (fs in (1, 17, 22)) and (abs(rx) < 0.115) and not (ry < -0.02 and abs(rx) < 0.038),
        mat_linen_roll, offset=0.012, thickness=0.009, smooth_iters=2,
    )
    hero.extract_shell(
        "KeeperLinenUpperSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R)) and (rz >= 1.135),
        mat_linen, offset=0.011, thickness=0.011, smooth_iters=3,
    )
    hero.extract_shell(
        "KeeperRolledCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R)) and (1.120 <= rz <= 1.175),
        mat_linen_roll, offset=0.019, thickness=0.013, smooth_iters=3,
    )

    # Buttoned Maroon-Brown Wool Vest/Doublet extending cleanly down beneath the apron tie (ZERO white back gap!)
    vest_obj = hero.extract_shell(
        "KeeperMaroonVest",
        lambda rx, ry, rz, fs: (
            (0.835 <= rz <= 1.415)
            and (fs in (1, 18, 19))
            and not (ry < -0.02 and rz > 1.275 and abs(rx) < 0.020 + 0.068 * ((rz - 1.275) / 0.145))
        ),
        mat_vest, offset=0.018, thickness=0.014, cuff_z_band=(0.835, 0.905), cuff_flare=0.008, smooth_iters=5,
    )
    # Tailored dark-maroon front button placket strip & 5 gleaming brass doublet buttons sitting flush on vest!
    pl_pts = []
    for i in range(6):
        zb = 0.96 + (1.265 - 0.96) * (i / 5.0)
        yb = _measure_shell_front_y(vest_obj, 0.0, zb * hs)
        if yb is None:
            yb = _measure_front_surface_y(hero, 0.0, zb * hs) - 0.032 * hs
        pl_pts.append(Vector((0.0, yb - 0.003 * hs, zb * hs)))
    bm_pl = bmesh.new()
    loft_tube(bm_pl, pl_pts, [0.011 * hs] * len(pl_pts), segs=6, aspect_x=1.2, aspect_y=0.45)
    hero.attach_rigid_to_bone(make_bmesh_obj("KeeperVestPlacket", bm_pl, mat_vest_trim, smooth=True), "chest")

    for bi, zb in enumerate((1.01, 1.072, 1.134, 1.196, 1.258)):
        yb = _measure_shell_front_y(vest_obj, 0.0, zb * hs)
        if yb is None:
            yb = _measure_front_surface_y(hero, 0.0, zb * hs) - 0.032 * hs
        hero.attach_rigid_to_bone(
            add_sphere_part(f"KeeperVestButton_{bi}", Vector((0.0, yb - 0.008 * hs, zb * hs)), 0.0085 * hs, mat_brass, segs=8, rings=6, scale_vec=(1.0, 0.55, 1.0)),
            "chest",
        )
    # Flush tailored V-neck lapel trim hugging cleanly along the outer maroon vest V-edge!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        v_pts = []
        for k in range(5):
            tv = k / 4.0
            zv = 1.272 + 0.128 * tv
            xv = sgn * (0.024 + 0.074 * tv)
            yv = _measure_shell_front_y(vest_obj, xv * hs, zv * hs)
            if yv is None:
                yv = _measure_front_surface_y(hero, xv * hs, zv * hs) - 0.020 * hs
            v_pts.append(Vector((xv * hs, yv - 0.002 * hs, zv * hs)))
        bm_vp = bmesh.new()
        loft_tube(bm_vp, v_pts, [0.0065 * hs] * len(v_pts), segs=6, aspect_x=1.25, aspect_y=0.55)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"KeeperVestVTrim_{lbl}", bm_vp, mat_vest_trim, smooth=True), "chest")

    # 4. Neatly Trimmed Short Curly Brown Hair & Cheerful Full Beard/Mustache!
    _build_innkeeper_curly_hair_and_beard(hero, hb, hs, dz, mat_hair, mat_hair_hi)

    # 5. POSE: Hearty, Welcoming Valfoix Tavern Master!
    #    - hand.R raised warmly in a cheerful toast holding the frothy brass-banded oak Ale Tankard
    #    - hand.L cradling the thick leather-bound Tavern Bounty Ledger & parchment scroll against his hip
    pose_angles = {
        "pelvis": (-2,  5, 0),
        "spine":  ( 1,  3, 0),
        "chest":  ( 1,  3, 0),
        "neck":   ( 0, -6, 2),
        "head":   (-1, -7, 3),  # Warm tilted welcoming innkeeper expression!
    }
    ik_targets = {
        "leg.L": {"target": ( 0.165 * hs, -0.025 * hs, 0.075 * hs), "pole": ( 0.23 * hs, -0.66 * hs, 0.46 * hs)},
        "leg.R": {"target": (-0.165 * hs,  0.025 * hs, 0.075 * hs), "pole": (-0.23 * hs, -0.64 * hs, 0.46 * hs)},
        "arm.R": {
            "target": (-0.335 * hs, -0.290 * hs, 1.265 * hs),
            "pole":   (-0.465 * hs,  0.105 * hs, 1.015 * hs),
            "hand_euler": (-10, 12, -14),
        },
        "arm.L": {
            "target": ( 0.285 * hs, -0.215 * hs, 1.015 * hs),
            "pole":   ( 0.460 * hs,  0.145 * hs, 0.995 * hs),
            "hand_euler": (18, 22, -12),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.86,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.032 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 42.0, "R": -18.0},
    )

    # 6. Recenter XY & seat sturdy leather shoes firmly on circular cobblestone base (radius=0.44, seed=75)
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("TavernKeeper", radius=0.44, height=0.090, style="cobble", seed=75)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 7. Stained Warm-Tan Canvas Tavern Apron tied at waist w/ Back Bow + Brass Key-Ring & Plump Leather Coin Purse!
    waist_z = bones["pelvis"]["tail"].z - 0.015
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    apron_hem_z = base_top_z + 0.255  # Shows dark wool breeches & sturdy leather shoes cleanly below apron!
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "KeeperLeatherShoes" in o.name]

    for ao in _build_tavern_canvas_apron(
        pel_c, waist_z + 0.015, apron_hem_z,
        max(0.160, w_rx + 0.024), max(0.130, w_ry + 0.022),
        leg_blockers, mat_apron, mat_apron_st, mat_apron_tie,
    ):
        hero.add_post_prop(ao)

    for go in _build_innkeeper_belt_gear(
        pel_c, waist_z + 0.018, max(0.164, w_rx + 0.026), max(0.134, w_ry + 0.024),
        mat_brass, mat_leather, mat_leather_d,
    ):
        hero.add_post_prop(go)

    # 8. Carved Brass-Banded Oak Ale Tankard topped with Creamy White Frothy Foam raised in hand.R!
    hf_r = _measure_posed_hand_frame(hero, "R")
    for tko in _build_oak_ale_tankard(hf_r, mat_oak, mat_oak_d, mat_brass, mat_foam):
        hero.add_post_prop(tko)

    # 9. Thick Leather-Bound Tavern Bounty Ledger & Rolled Parchment Scroll cradled in hand.L against hip!
    hf_l = _measure_posed_hand_frame(hero, "L")
    for ldo in _build_tavern_ledger_and_scroll(
        hf_l, mat_book_cov, mat_pages, mat_brass, mat_parchment, mat_parch_d, mat_wax, mat_ribbon,
    ):
        hero.add_post_prop(ldo)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_tavern_keeper", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=10200)


# ===========================================================================
# CLI Entrypoint
# ===========================================================================

BUILDERS = {
    "npc_city_guard":    build_npc_city_guard,
    "npc_tavern_keeper": build_npc_tavern_keeper,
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
