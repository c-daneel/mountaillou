"""
MONTAILLOU TABLETOP RPG — Medieval Town & Road NPC Miniatures Wave 4 (Blender 5.2.1 Studio-Collectible Detail):
  1. npc_apothecary       (Valfoix Alchemist & Apothecary)
  2. npc_bard_troubadour  (Occitan Troubadour / Tavern Bard)
  3. npc_merchant_peddler (Traveling Caravan Merchant)

All three stand on clean beveled circular charcoal tabletop plastic bases (build_fantasy_base,
NO dials, NO text) with hand-painted tabletop miniature wash/AO via export_and_verify_mini
(mobile_target_tris=9600). Supports CLI filtering via `-- <mini_id>`.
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


def _measure_shell_front_y(obj, x_target, z_target, half_x=0.032, half_z=0.030):
    pts = [
        v.co for v in obj.data.vertices
        if abs(v.co.x - x_target) <= half_x
        and abs(v.co.z - z_target) <= half_z
        and v.co.y < 0.0
    ]
    if not pts:
        return None
    return min(p.y for p in pts)


def _measure_shell_back_y(obj, x_target, z_target, half_x=0.038, half_z=0.034):
    pts = [
        v.co for v in obj.data.vertices
        if abs(v.co.x - x_target) <= half_x
        and abs(v.co.z - z_target) <= half_z
        and v.co.y > 0.0
    ]
    if not pts:
        return None
    return max(p.y for p in pts)


def _measure_torso_front_y_multi(objs, x_target, z_target, half_x=0.042, half_z=0.036):
    ys = []
    for o in objs:
        if o.type != "MESH":
            continue
        for v in o.data.vertices:
            if abs(v.co.x - x_target) <= half_x and abs(v.co.z - z_target) <= half_z and v.co.y < 0.02:
                ys.append(v.co.y)
    return min(ys) if ys else -0.115


def _measure_torso_back_y_multi(objs, x_target, z_target, half_x=0.045, half_z=0.040):
    ys = []
    for o in objs:
        if o.type != "MESH":
            continue
        for v in o.data.vertices:
            if abs(v.co.x - x_target) <= half_x and abs(v.co.z - z_target) <= half_z and v.co.y > -0.02:
                ys.append(v.co.y)
    return max(ys) if ys else 0.115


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
    buckle_size=(0.046, 0.016, 0.048),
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


def _build_split_coat_skirt(
    name,
    pel_center,
    waist_z,
    hem_z,
    rx,
    ry,
    body_objs,
    mat_coat,
    mat_trim=None,
    front_gap_deg=26.0,
    flare_x=0.088,
    flare_y=0.095,
    pleats=7,
    pleat_amp=0.013,
):
    """Build a tailored medieval open-front coat skirt wrapping smoothly from front-left around the back to front-right."""
    u_segs = 28
    v_segs = 11
    # Front center is -90 deg (-pi/2); sweep from (-90 + front_gap_deg) around +Y (+90) to (270 - front_gap_deg)
    ang_start = math.radians(-90.0 + front_gap_deg)
    ang_end = math.radians(270.0 - front_gap_deg)

    bm = bmesh.new()
    grid = []
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        flare = tv ** 1.12
        rx_c = rx + 0.016 + flare_x * flare
        ry_c = ry + 0.018 + flare_y * flare
        # Front lapels flare slightly wider as coat hangs open down to knees/calves
        gap_spread = math.radians(10.0) * (tv ** 1.15)
        a0 = ang_start + gap_spread
        a1 = ang_end - gap_spread
        row = []
        for iu in range(u_segs + 1):
            tu = iu / float(u_segs)
            ang = a0 + (a1 - a0) * tu
            fold = math.sin(tu * math.pi * pleats + 0.3) * pleat_amp * (tv ** 1.1)
            px = pel_center.x + math.cos(ang) * (rx_c + fold)
            py = pel_center.y + math.sin(ang) * (ry_c + fold)
            pz = waist_z + (hem_z - waist_z) * tv
            row.append(bm.verts.new(Vector((px, py, pz))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    coat = make_bmesh_obj(name, bm, mat_coat, smooth=True)
    enforce_body_clearance(
        coat, body_objs, min_gap=0.022, push_bias=Vector((0.0, 0.25, 0.0)),
        smooth_iters=3, pin_top_z=waist_z - 0.022,
    )

    stride = u_segs + 1
    verts = coat.data.vertices
    hem_pts = [verts[v_segs * stride + iu].co.copy() for iu in range(u_segs + 1)]
    edge_l = [verts[iv * stride + 0].co.copy() for iv in range(v_segs + 1)]
    edge_r = [verts[iv * stride + u_segs].co.copy() for iv in range(v_segs + 1)]

    solidify_and_apply(coat, 0.011, offset=1.0, smooth=True)
    out = [coat]

    if mat_trim is not None:
        for lbl, pts in (("Hem", hem_pts), ("EdgeL", edge_l), ("EdgeR", edge_r)):
            off_pts = []
            for p in pts:
                ov = Vector((p.x - pel_center.x, p.y - pel_center.y, 0.0))
                ov = ov.normalized() if ov.length > 1e-4 else Vector((0.0, -1.0, 0.0))
                off_pts.append(p + ov * 0.0105 + Vector((0.0, 0.0, 0.004 if lbl == "Hem" else 0.0)))
            bm_t = bmesh.new()
            loft_tube(bm_t, off_pts, [0.0055] * len(off_pts), segs=6)
            out.append(make_bmesh_obj(f"{name}_Trim_{lbl}", bm_t, mat_trim, smooth=True))
    return out


# ===========================================================================
# 1. NPC APOTHECARY — Valfoix Alchemist & Apothecary
# ===========================================================================

def _build_apothecary_headgear_and_spectacles(hb, hs, mat_cap, mat_emerald_trim, mat_brass, mat_lens, mat_hair):
    """
    Sculpt the Apothecary's:
    - Dark emerald-trimmed velvet medieval scholar's cap (pleated soft-crowned bonnet w/ upturned emerald velvet brim),
    - Thin brass spectacles perched cleanly on his nose bridge with circular frames & ear stems,
    - Neat sculpted silver-grey scholar's goatee & trim mustache!
    """
    objs = []
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    brow_z = hb["eye_z"] + hb["height"] * 0.165
    crown_z = hb["max_z"] + 0.036 * hs
    y_sh = 0.010 * hs

    # 1. Velvet Scholar's Cap: upturned plush emerald velvet headband + soft fluted charcoal-teal velvet crown!
    segs = 28
    bm_cap = bmesh.new()
    # Soft billowing scholar's velvet crown rising cleanly above the emerald cuff
    prof = [
        (brow_z + 0.008 * hs, 1.07, 1.09, 0.000),
        (brow_z + 0.034 * hs, 1.24, 1.25, 0.006 * hs),
        (brow_z + 0.068 * hs, 1.32, 1.32, 0.010 * hs),
        (crown_z + 0.008 * hs, 1.12, 1.14, 0.007 * hs),
        (crown_z + 0.024 * hs, 0.68, 0.70, 0.003 * hs),
        (crown_z + 0.022 * hs, 0.14, 0.15, 0.000),
    ]
    rings = []
    for pz, mx, my, pleat_a in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            flute = math.sin(a * 8.0 + 0.4) * pleat_a
            # Slight scholar's tilt back-left for character
            z_tilt = -0.009 * hs * sa + 0.005 * hs * ca
            ring.append(bm_cap.verts.new(Vector((
                hc.x + ca * (hw * mx + flute),
                hc.y + y_sh + sa * (hd * my + flute),
                pz + z_tilt,
            ))))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_cap.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    apex_v = bm_cap.verts.new(Vector((hc.x, hc.y + y_sh + 0.005 * hs, crown_z + 0.025 * hs)))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_cap.faces.new((rings[-1][k], rings[-1][nk], apex_v))
    cap_obj = make_bmesh_obj("ApothScholarCapCrown", bm_cap, mat_cap, smooth=True)
    solidify_and_apply(cap_obj, 0.008 * hs, offset=1.0, smooth=True)
    objs.append(cap_obj)

    # Plush upturned dark-emerald velvet trim cuff wrapping cleanly around the brow & nape!
    bm_cuff = bmesh.new()
    cuff_prof = [
        (brow_z - 0.008 * hs, 1.11, 1.13),
        (brow_z + 0.012 * hs, 1.21, 1.22),
        (brow_z + 0.036 * hs, 1.18, 1.19),
    ]
    c_rings = []
    for pz, mx, my in cuff_prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            # Slightly deeper at back of head (+Y), cleanly clear above eyebrows at front (-Y)
            front_lift = 0.008 * hs * max(0.0, -sa)
            back_dip = -0.014 * hs * max(0.0, sa)
            ring.append(bm_cuff.verts.new(Vector((
                hc.x + ca * (hw * mx),
                hc.y + y_sh + sa * (hd * my),
                pz + front_lift + back_dip,
            ))))
        c_rings.append(ring)
    for ri in range(len(c_rings) - 1):
        ra, rb = c_rings[ri], c_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_cuff.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    cuff_obj = make_bmesh_obj("ApothCapEmeraldCuff", bm_cuff, mat_emerald_trim, smooth=True)
    solidify_and_apply(cuff_obj, 0.009 * hs, offset=1.0, smooth=True)
    objs.append(cuff_obj)

    # Small gleaming brass alchemical pin on left side of the velvet cap cuff
    objs.append(add_sphere_part(
        "ApothCapBrassPin",
        Vector((hc.x + hw * 1.18, hc.y - hd * 0.42, brow_z + 0.016 * hs)),
        0.011 * hs, mat_brass, segs=10, rings=8, scale_vec=(0.55, 1.0, 1.0),
    ))

    # 2. Thin Brass Spectacles perched cleanly on the bridge of his nose!
    eye_z = hb["eye_z"] - 0.004 * hs
    spec_y = hb["min_y"] + 0.003 * hs  # sits neatly right in front of eyeballs & along upper nose bridge
    lens_r = 0.0175 * hs
    eye_x = 0.0315 * hs
    wire_r = 0.0026 * hs

    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        cx = hc.x + sgn * eye_x
        bm_rim = bmesh.new()
        r_pts = []
        r_segs = 18
        for k in range(r_segs + 1):
            a = 2.0 * math.pi * k / r_segs
            r_pts.append(Vector((cx + math.cos(a) * lens_r, spec_y + abs(math.cos(a)) * 0.003 * hs, eye_z + math.sin(a) * lens_r)))
        loft_tube(bm_rim, r_pts, [wire_r] * len(r_pts), segs=6, cap_start=False, cap_end=False)
        objs.append(make_bmesh_obj(f"ApothSpecRim_{lbl}", bm_rim, mat_brass, smooth=True))

        # Open circular brass spectacle rims (NO milky opaque lens discs!) so clever eyes shine crisply through!

        # Delicate brass temple arm curving cleanly back over the ear!
        bm_arm = bmesh.new()
        arm_pts = [
            Vector((cx + sgn * lens_r, spec_y + 0.003 * hs, eye_z + 0.002 * hs)),
            Vector((hc.x + sgn * (hw * 0.96), spec_y + 0.048 * hs, eye_z + 0.004 * hs)),
            Vector((hc.x + sgn * (hw * 1.02), hc.y + 0.004 * hs, eye_z + 0.003 * hs)),
            Vector((hc.x + sgn * (hw * 0.98), hc.y + 0.026 * hs, eye_z - 0.014 * hs)),
        ]
        loft_tube(bm_arm, arm_pts, [wire_r * 0.85] * len(arm_pts), segs=5)
        objs.append(make_bmesh_obj(f"ApothSpecTemple_{lbl}", bm_arm, mat_brass, smooth=True))

    # Curved brass nose-bridge connecting the two spectacle rims cleanly over the nose!
    bm_br = bmesh.new()
    br_pts = [
        Vector((hc.x - eye_x + lens_r * 0.95, spec_y + 0.002 * hs, eye_z + 0.002 * hs)),
        Vector((hc.x,                         spec_y - 0.003 * hs, eye_z + 0.008 * hs)),
        Vector((hc.x + eye_x - lens_r * 0.95, spec_y + 0.002 * hs, eye_z + 0.002 * hs)),
    ]
    loft_tube(bm_br, br_pts, [wire_r * 0.92] * 3, segs=5)
    objs.append(make_bmesh_obj("ApothSpecBridge", bm_br, mat_brass, smooth=True))

    # 3. Neat Silver-Grey Goatee & Trim Scholar's Mustache!
    chin_y = hb["min_y"] + 0.017 * hs
    chin_z = hb["min_z"] + 0.015 * hs
    bm_gt = bmesh.new()
    # Tapered neat scholar's chin goatee (3 converging sculpted tufts — sharp & dignified!)
    for tu, len_m, w_m in ((-0.55, 0.80, 0.72), (0.0, 1.0, 1.0), (0.55, 0.80, 0.72)):
        p0 = Vector((hc.x + tu * 0.024 * hs, chin_y + abs(tu) * 0.010 * hs, chin_z + 0.022 * hs))
        p1 = Vector((hc.x + tu * 0.015 * hs, chin_y - 0.004 * hs + abs(tu) * 0.006 * hs, chin_z - 0.012 * hs * len_m))
        p2 = Vector((hc.x + tu * 0.004 * hs, chin_y - 0.002 * hs + abs(tu) * 0.004 * hs, chin_z - 0.046 * hs * len_m))
        loft_tube(bm_gt, [p0, p1, p2], [0.009 * hs * w_m, 0.0105 * hs * w_m, 0.0032 * hs], segs=7, aspect_x=1.18, aspect_y=0.72)

    # Trim silver-grey mustache framing the mouth neatly into the goatee corners
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_gt,
            [
                Vector((hc.x + sgn * 0.003 * hs, chin_y - 0.008 * hs, chin_z + 0.056 * hs)),
                Vector((hc.x + sgn * 0.021 * hs, chin_y - 0.004 * hs, chin_z + 0.052 * hs)),
                Vector((hc.x + sgn * 0.032 * hs, chin_y + 0.007 * hs, chin_z + 0.034 * hs)),
                Vector((hc.x + sgn * 0.024 * hs, chin_y + 0.008 * hs, chin_z + 0.016 * hs)),
            ],
            [0.0062 * hs, 0.0068 * hs, 0.0052 * hs, 0.0034 * hs],
            segs=6, aspect_x=1.15, aspect_y=0.68,
        )
    objs.append(make_bmesh_obj("ApothGreyGoatee", bm_gt, mat_hair, smooth=True))
    return objs


def _build_apothecary_bandolier_and_vials(bones, torso_objs, pel_c, waist_z, belt_rx, belt_ry, mat_leather, mat_brass, mat_cork, mat_glass, vial_mats):
    """
    Build a brass-buckled leather potion bandolier slung diagonally across the apothecary's chest
    (from left shoulder down to right hip) holding 4 tiny colorful glass potion vials,
    plus a herb pouch stuffed with dried sprigs at his belt!
    """
    objs = []
    sh_l = bones["uarm.L"]["head"]
    neck = bones["neck"]["head"]
    # Anchor left-shoulder strap crest snugly right over the charcoal shoulder mantle!
    sh_top = Vector((sh_l.x * 0.65 + neck.x * 0.35, sh_l.y * 0.5 + neck.y * 0.5, sh_l.z + 0.068))
    hip_r = Vector((pel_c.x - belt_rx - 0.004, pel_c.y - 0.004, waist_z + 0.014))

    # Front diagonal path (measured tightly against posed coat & mantle surface so ZERO clipping & ZERO floating!)
    front_pts = []
    n_f = 10
    for i in range(n_f):
        t = i / float(n_f - 1)
        px = sh_top.x + (hip_r.x - sh_top.x) * t
        pz = sh_top.z + (hip_r.z - sh_top.z) * t
        if i == 0:
            py = sh_top.y - 0.010
        elif i == n_f - 1:
            py = hip_r.y - 0.006
        else:
            py_surf = _measure_torso_front_y_multi(torso_objs, px, pz, half_x=0.036, half_z=0.032)
            py = py_surf - 0.008
        front_pts.append(Vector((px, py, pz)))

    # Back diagonal path hugging snugly flush along the back of the coat & shoulder mantle (ZERO side-view gap!)
    back_pts = []
    n_b = 11
    for i in range(n_b):
        t = i / float(n_b - 1)
        px = hip_r.x + (sh_top.x - hip_r.x) * t
        pz = hip_r.z + (sh_top.z - hip_r.z) * t
        if i == 0:
            py = hip_r.y + 0.008
        elif i == n_b - 1:
            py = sh_top.y + 0.010
        else:
            py_surf = _measure_torso_back_y_multi(torso_objs, px, pz, half_x=0.032, half_z=0.028)
            py = py_surf + 0.005
        back_pts.append(Vector((px, py, pz)))

    loop_pts = front_pts + back_pts + [front_pts[0]]
    bm_st = bmesh.new()
    loft_tube(bm_st, loop_pts, [0.0135] * len(loop_pts), segs=6, aspect_x=0.35, aspect_y=1.40, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("ApothBandolierStrap", bm_st, mat_leather, smooth=True))

    # Brass adjustment buckle near upper-left chest on bandolier
    b_p = front_pts[1].lerp(front_pts[2], 0.45)
    b_tan = (front_pts[2] - front_pts[1]).normalized()
    R_b = _rot_from_z_axis(b_tan, Vector((0.0, -1.0, 0.0)))
    objs.append(add_faceted_box("ApothBandolierBuckle", b_p + Vector((0, -0.008, 0)), (0.012, 0.032, 0.028), R_b, mat_brass, bevel=0.0025))

    # 4 Tiny Colorful Glass Potion Vials tucked in leather loops diagonally across the front bandolier!
    vial_ts = (0.30, 0.46, 0.62, 0.78)
    for vi, (vt, vmat) in enumerate(zip(vial_ts, vial_mats)):
        f_idx = vt * (n_f - 1)
        i0 = min(n_f - 2, int(f_idx))
        frac = f_idx - i0
        vp = front_pts[i0].lerp(front_pts[i0 + 1], frac)
        # Outward normal pointing slightly forward-right/left from chest
        out_n = Vector((vp.x * 0.25, -0.96, 0.0)).normalized()
        vc = vp + out_n * 0.016
        # Tilt vials perpendicular-ish to strap for charming alchemist look
        v_axis = Vector((0.18, -0.06, 0.98)).normalized()
        R_v = _rot_from_z_axis(v_axis, out_n)
        # Glowing/bright colored liquid vial body
        objs.append(add_faceted_cylinder(
            f"ApothVialBody_{vi}", vc, 0.0115, 0.0105, 0.044, R_v, vmat, segs=10, bevel=0.003, smooth=True,
        ))
        # Glass neck & flared rim
        objs.append(add_faceted_cylinder(
            f"ApothVialNeck_{vi}", vc + v_axis * 0.027, 0.0062, 0.0075, 0.014, R_v, mat_glass, segs=8, bevel=0.001, smooth=True,
        ))
        # Miniature cork stopper
        objs.append(add_faceted_cylinder(
            f"ApothVialCork_{vi}", vc + v_axis * 0.036, 0.0056, 0.0066, 0.010, R_v, mat_cork, segs=8, bevel=0.001, smooth=True,
        ))
        # Leather holder loop securing vial to bandolier
        objs.append(add_faceted_cylinder(
            f"ApothVialLoop_{vi}", vc + v_axis * 0.003, 0.0132, 0.0132, 0.011, R_v, mat_leather, segs=10, bevel=0.0015, smooth=True,
        ))

    # Herb Pouch stuffed with dried botanical sprigs hanging visibly at right-side/front hip!
    mat_herb_g = make_pbr_mat("ApothHerbSage", "#4d6b3c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_herb_p = make_pbr_mat("ApothHerbLav",  "#745282", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    pc = Vector((pel_c.x - belt_rx * 0.90 - 0.022, pel_c.y - 0.028, waist_z - 0.070))
    objs.append(add_sphere_part("ApothHerbPouchBody", pc, 0.044, mat_leather, segs=12, rings=10, scale_vec=(0.88, 0.92, 1.10)))
    neck_p = pc + Vector((0.006, 0.002, 0.046))
    objs.append(add_faceted_cylinder("ApothHerbPouchNeck", neck_p, 0.022, 0.026, 0.020, rot_deg(-8, -10, 0), mat_leather, segs=10, bevel=0.002, smooth=True))
    objs.append(add_faceted_cylinder("ApothHerbPouchCord", neck_p - Vector((0, 0, 0.004)), 0.024, 0.024, 0.008, rot_deg(-8, -10, 0), mat_brass, segs=10, bevel=0.001, smooth=True))
    # Dried sage & lavender herb sprigs poking joyfully out of the open pouch top!
    for si, (dx, dy, dz_h, smat) in enumerate((
        (-0.016, -0.010, 0.062, mat_herb_g),
        ( 0.004, -0.014, 0.070, mat_herb_p),
        (-0.006,  0.008, 0.058, mat_herb_g),
    )):
        bm_hb = bmesh.new()
        p0 = neck_p + Vector((dx * 0.3, dy * 0.3, 0.004))
        p1 = neck_p + Vector((dx * 1.1, dy * 1.1, dz_h * 0.55))
        p2 = neck_p + Vector((dx * 1.7, dy * 1.7, dz_h))
        loft_tube(bm_hb, [p0, p1, p2], [0.0045, 0.0085, 0.0035], segs=6)
        objs.append(make_bmesh_obj(f"ApothHerbSprig_{si}", bm_hb, smat, smooth=True))
    return objs


def _build_emerald_elixir_flask(hand_R_frame, mat_elixir_glow, mat_glass, mat_cork, mat_brass):
    """
    Build a stoppered round-bottomed glass alchemical flask glowing with bright emerald elixir (#34d399, mobile_mat_type=3),
    held up cleanly in hand.R so the tapered glass neck sits directly inside hand.R's grip_center
    and the glowing spherical emerald bulb gleams prominently right below/forward of his curled fingers!
    """
    objs = []
    grip_c = hand_R_frame["grip_center"]
    # Upright slightly tilted forward-inward inspection orientation
    up_ax = Vector((-0.10, -0.14, 0.985)).normalized()
    R = _rot_from_z_axis(up_ax, Vector((-1.0, 0.0, 0.0)))

    # Place tapered flask neck right through grip_c; glowing spherical emerald bulb hangs prominently below!
    # Wait: if bulb hangs below grip_c, check clearance vs forearm — or place bulb ABOVE grip_c (like a stemmed goblet/flask)
    # Actually: a tall teardrop/round-bottomed alchemical bottle gripped cleanly at its tapered upper neck
    # with bulb slightly forward-below or holding the neck with bulb ABOVE palm? Let's place the round flask bulb
    # right ABOVE his hand if gripping a lower pinch-waist, OR classic flask: round bulb BELOW hand.R (offset slightly forward along finger_dir)
    # Wait: holding a round flask by its waist/neck with the glowing bulb right BELOW his fingers is iconic, AND even better,
    # if hand.R is held high (z ~ 1.28) with elbow bent outward, below hand.R is completely open air!
    # Let's place neck center at grip_c, cork protruding cleanly above thumb/index (+0.048 along up_ax),
    # and the plump glowing emerald bulb centered at -0.068 along up_ax!
    neck_c = grip_c
    bulb_c = grip_c - up_ax * 0.068

    # 1. Glowing Bright Emerald Elixir Bulb (#34d399, mobile_mat_type=3) filling the round glass flask!
    objs.append(add_sphere_part(
        "ApothElixirGlowBulb", bulb_c, 0.048, mat_elixir_glow, segs=16, rings=12, scale_vec=(1.0, 1.0, 0.94), rot_mat=R,
    ))
    # Subtle brass alchemical cradle-band + flat resting foot ring on bottom of flask
    objs.append(add_faceted_cylinder(
        "ApothFlaskBrassBand", bulb_c + up_ax * 0.010, 0.0495, 0.0495, 0.010, R, mat_brass, segs=16, bevel=0.002, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        "ApothFlaskFoot", bulb_c - up_ax * 0.044, 0.028, 0.032, 0.010, R, mat_brass, segs=14, bevel=0.002, smooth=True,
    ))
    # Subtle pale glass upper dome shoulder rising cleanly into the gripped flask neck
    objs.append(add_faceted_cylinder(
        "ApothFlaskShoulder", bulb_c + up_ax * 0.042, 0.032, 0.0155, 0.034, R, mat_glass, segs=14, bevel=0.002, smooth=True,
    ))
    # Gripped glass neck passing right through hand.R's grip_center!
    objs.append(add_faceted_cylinder(
        "ApothFlaskNeck", neck_c + up_ax * 0.006, 0.0145, 0.0145, 0.058, R, mat_glass, segs=12, bevel=0.0015, smooth=True,
    ))
    # Flared glass lip collar right above thumb/index finger
    objs.append(add_faceted_cylinder(
        "ApothFlaskLip", neck_c + up_ax * 0.037, 0.0155, 0.0215, 0.012, R, mat_glass, segs=14, bevel=0.002, smooth=True,
    ))
    # Thin brass wire collar right below the flared lip
    objs.append(add_faceted_cylinder(
        "ApothFlaskNeckRing", neck_c + up_ax * 0.028, 0.0168, 0.0168, 0.006, R, mat_brass, segs=12, bevel=0.001, smooth=True,
    ))
    # Tapered rustic cork stopper plugged tightly into the lip!
    objs.append(add_faceted_cylinder(
        "ApothFlaskCork", neck_c + up_ax * 0.050, 0.0135, 0.0170, 0.024, R, mat_cork, segs=12, bevel=0.002, smooth=True,
    ))
    return objs


def _build_brass_mortar_and_pestle(hand_L_frame, mat_brass, mat_brass_d, mat_herb_paste):
    """
    Build a turned brass medieval Apothecary Mortar & Pestle cradled cleanly at waist height in hand.L!
    Profiled turned foot, ribbed heavy brass bowl, flared lip, dark-green crushed herb bed inside,
    and a turned brass pestle resting diagonally inside the bowl (ZERO finger clipping!).
    """
    objs = []
    up_ax = Vector((0.06, -0.06, 0.996)).normalized()
    R = _rot_from_z_axis(up_ax, Vector((1.0, 0.0, 0.0)))
    # Seat mortar's stepped base & lower bowl snugly atop hand.L's cupped inner palm/fingers!
    palm_c = hand_L_frame["inner_palm"]
    m_base = palm_c + up_ax * 0.012 + Vector((0.006, -0.014, 0.0))

    def _mpt(lx, ly, lz):
        return m_base + R @ Vector((lx, ly, lz))

    # 1. Turned Brass Mortar Lathe Profile (footed pedestal -> ribbed heavy belly -> flared flared lip -> hollow interior!)
    segs = 18
    bm = bmesh.new()
    prof = [
        (0.000, 0.038),
        (0.012, 0.042),
        (0.022, 0.033),  # turned waist above foot
        (0.042, 0.048),  # lower bowl swell
        (0.052, 0.052),  # turned decorative mid-rib
        (0.062, 0.049),
        (0.088, 0.056),
        (0.104, 0.064),  # flared turned brass mortar lip
        (0.108, 0.060),
        (0.102, 0.048),  # inner lip bevel
        (0.062, 0.036),  # inner hollow wall
        (0.042, 0.024),  # inner cavity bottom
    ]
    rings = []
    for pz, pr in prof:
        ring = [bm.verts.new(_mpt(math.cos(2.0 * math.pi * k / segs) * pr, math.sin(2.0 * math.pi * k / segs) * pr, pz)) for k in range(segs)]
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    objs.append(make_bmesh_obj("ApothBrassMortar", bm, mat_brass, smooth=True))

    # Twin miniature cast-brass side lug handles on the mortar
    for sgn, lbl in ((-1.0, "A"), (1.0, "B")):
        objs.append(add_faceted_box(
            f"ApothMortarLug_{lbl}", _mpt(sgn * 0.054, 0.0, 0.066),
            (0.014, 0.016, 0.020), R, mat_brass_d, bevel=0.003,
        ))

    # Crushed emerald-sage apothecary herb paste bed inside the mortar bowl
    objs.append(add_faceted_cylinder(
        "ApothMortarHerbs", _mpt(0.0, 0.0, 0.060), 0.034, 0.038, 0.014, R, mat_herb_paste, segs=12, bevel=0.002, smooth=True,
    ))

    # 2. Turned Brass Pestle resting diagonally inside the mortar bowl & leaning cleanly against its rim!
    p_bot = _mpt(-0.008, 0.004, 0.064)
    p_top = _mpt(0.048, -0.022, 0.168)
    p_dir = (p_top - p_bot).normalized()
    R_p = _rot_from_z_axis(p_dir, Vector((0.0, -1.0, 0.0)))
    bm_p = bmesh.new()
    loft_tube(
        bm_p,
        [p_bot, p_bot.lerp(p_top, 0.22), p_bot.lerp(p_top, 0.56), p_bot.lerp(p_top, 0.85), p_top],
        [0.014, 0.010, 0.0082, 0.0125, 0.0155],
        segs=10,
    )
    objs.append(make_bmesh_obj("ApothBrassPestle", bm_p, mat_brass_d, smooth=True))
    objs.append(add_sphere_part("ApothPestleKnob", p_top + p_dir * 0.004, 0.016, mat_brass, segs=10, rings=8))
    return objs


def build_npc_apothecary(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    # "agile" is the StudioHero slim male archetype
    hero = StudioHero(
        archetype="agile",
        height_mult=0.98,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.25},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — dark teal & charcoal apothecary coat, emerald velvet cap trim, brass, glowing emerald elixir (#34d399)
    mat_teal       = make_pbr_mat("ApothTealCoat",    "#1d484a", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_teal_d     = make_pbr_mat("ApothTealDark",    "#143235", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_charcoal   = make_pbr_mat("ApothCharcoal",    "#282c31", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_emerald_v  = make_pbr_mat("ApothEmeraldTrim", "#195c44", metallic=0.0,  roughness=0.78, mobile_mat_type=0)
    mat_leather    = make_pbr_mat("ApothLeather",     "#422a1b", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("ApothLeatherD",    "#2b1b11", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("ApothSole",        "#17120e", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_brass      = make_pbr_mat("ApothBrass",       "#c49c42", metallic=0.84, roughness=0.28, mobile_mat_type=1)
    mat_brass_d    = make_pbr_mat("ApothBrassDark",   "#96742e", metallic=0.82, roughness=0.36, mobile_mat_type=1)
    mat_hair_grey  = make_pbr_mat("ApothGreyHair",    "#989b9f", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_cork       = make_pbr_mat("ApothCork",        "#9c7a52", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_glass      = make_pbr_mat("ApothGlass",       "#cbe6df", metallic=0.04, roughness=0.16, coat=0.55, alpha=0.72, mobile_mat_type=4)
    mat_lens       = make_pbr_mat("ApothSpecLens",    "#dceef2", metallic=0.05, roughness=0.14, coat=0.50, alpha=0.45, mobile_mat_type=4)
    mat_elixir     = make_pbr_mat("ApothEmeraldGlow", "#10b981", metallic=0.0,  roughness=0.16, emission_hex="#34d399", emission_strength=2.0, mobile_mat_type=3)
    mat_herb_paste = make_pbr_mat("ApothHerbPaste",   "#2c5e3a", metallic=0.0,  roughness=0.82, mobile_mat_type=0)

    # 4 Colorful Bandolier Potion Vial Liquids
    vial_mats = [
        make_pbr_mat("ApothVialRuby",     "#cc2a3c", metallic=0.0, roughness=0.22, emission_hex="#b51f30", emission_strength=0.9, mobile_mat_type=3),
        make_pbr_mat("ApothVialAmber",    "#e09822", metallic=0.0, roughness=0.22, emission_hex="#cf8414", emission_strength=0.9, mobile_mat_type=3),
        make_pbr_mat("ApothVialCobalt",   "#2d72d2", metallic=0.0, roughness=0.22, emission_hex="#235fb8", emission_strength=0.9, mobile_mat_type=3),
        make_pbr_mat("ApothVialAmethyst", "#9442d4", metallic=0.0, roughness=0.22, emission_hex="#7c2ec0", emission_strength=0.9, mobile_mat_type=3),
    ]

    # 1. Clever Older Medieval Scholar Face, Grey Brows/Temples, Dark Charcoal Under-Tunic & Hose UV Texture
    c_hose    = hex_rgb01("#23262a")
    c_tunic   = hex_rgb01("#2a2f35")
    c_teal    = hex_rgb01("#1d484a")
    c_skin    = hex_rgb01("#c99d81")
    c_skin_hi = hex_rgb01("#d9b196")
    c_skin_sh = hex_rgb01("#977059")
    c_grey    = hex_rgb01("#989b9f")
    c_grey_d  = hex_rgb01("#666a70")
    c_lip     = hex_rgb01("#9c6558")

    def paint_apothecary(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_hose
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands) & (Z >= 0.85)

        rgb[is_torso] = c_tunic
        rgb[is_arms] = c_teal
        rgb[is_head | is_hands | (is_torso & (Z > 1.405))] = c_skin

        # Silver-grey scholar hairline & temples peeking neatly beneath the velvet cap
        scalp = is_head & ((Zf > 1.605) | (Y > -0.026) | ((ax > 0.058) & (Zf > 1.538)))
        rgb[scalp] = c_grey

        front_h = is_head & (Y < -0.045)
        # Subtle scholar cheekbone & nose highlight + wise aged eye-socket shade
        nose_w = np.exp(-((ax / 0.013) ** 2 + ((Zf - 1.558) / 0.022) ** 2))
        nose_w = np.where(front_h, nose_w * 0.22, 0.0)
        rgb = rgb * (1.0 - nose_w[..., None]) + c_skin_hi * nose_w[..., None]

        eye_w = np.exp(-(((ax - 0.031) / 0.018) ** 2 + ((Zf - 1.570) / 0.014) ** 2))
        eye_w = np.where(front_h, eye_w * 0.25, 0.0)
        rgb = rgb * (1.0 - eye_w[..., None]) + c_skin_sh * eye_w[..., None]

        # Expressive silver-grey scholar eyebrows (one subtly arched in curious appraisal!)
        brow_z = 1.588 + 0.008 * np.sin(np.clip((ax - 0.009) / 0.044, 0.0, 1.0) * math.pi)
        brows = front_h & (ax > 0.009) & (ax < 0.054) & (np.abs(Zf - brow_z) < 0.0048) & (Y < -0.098)
        rgb[brows] = c_grey_d
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.65 + c_skin_sh * 0.35

        # Neat goatee underpaint on chin & upper lip
        gt_m = front_h & (ax < 0.032) & (Zf >= 1.448) & (Zf <= 1.494) & (Y < -0.088)
        rgb[gt_m] = c_grey
        must_m = front_h & (ax < 0.034) & (Zf >= 1.511) & (Zf <= 1.522) & (Y < -0.098)
        rgb[must_m] = c_grey
        lips = front_h & (ax < 0.022) & (Zf >= 1.498) & (Zf <= 1.508) & (Y < -0.105)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_apothecary", paint_apothecary, res=1024, roughness=0.82, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#f0ede6", iris_hex="#47665c", pupil_hex="#101414")

    # 2. Cuffed Dark-Leather Scholar Ankle Boots
    hero.build_fitted_boots(
        "ApothBoots", mat_leather, top_z=0.27, cuff_flare=0.014,
        sole_mat=mat_sole, trim_mat=mat_leather_d, trim_band=0.042,
    )

    # 3. Layered Dark-Teal & Charcoal Apothecary Coat, Charcoal Mantle Collar & Turned-Back Cuffs!
    # Charcoal inner scholar tunic visible through the front coat opening
    hero.extract_shell(
        "ApothCharcoalUnderTunic",
        lambda rx, ry, rz, fs: (0.84 <= rz <= 1.425) and (fs in (1, 18, 19)),
        mat_charcoal, offset=0.008, thickness=0.010, smooth_iters=3,
    )
    # Dark-teal outer apothecary coat jacket & sleeves
    coat_upper = hero.extract_shell(
        "ApothTealCoatUpper",
        lambda rx, ry, rz, fs: (
            (0.86 <= rz <= 1.415)
            and (fs in (1, 18, 19))
            and not (ry < -0.02 and abs(rx) < 0.044)
        ),
        mat_teal, offset=0.017, thickness=0.013, smooth_iters=4,
    )
    hero.extract_shell(
        "ApothTealSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R)) and (rz >= 0.90),
        mat_teal, offset=0.011, thickness=0.012, smooth_iters=3,
    )
    # Turned-back dark charcoal/emerald flared wrist cuffs
    hero.extract_shell(
        "ApothCoatCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.895 <= rz <= 0.975),
        mat_charcoal, offset=0.017, thickness=0.012, cuff_z_band=(0.94, 0.975), cuff_flare=0.016, smooth_iters=3,
    )
    # Layered Charcoal Scholar Shoulder Mantle / Capelet Collar (built post-pose with smooth sculpted scalloped hem!)
    # (Skip rough extracted-shell mantle here; we build a crisp smooth bmesh scholar capelet post-pose!)
    # Crisp emerald-velvet vertical lapel trim framing the open front of the teal coat
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        l_pts = []
        for k in range(6):
            tv = k / 5.0
            zl = 0.90 + 0.45 * tv
            xl = sgn * (0.048 + 0.014 * tv)
            yl = _measure_shell_front_y(coat_upper, xl * hs, zl * hs)
            if yl is None:
                yl = -0.118 * hs
            l_pts.append(Vector((xl * hs, yl - 0.005 * hs, zl * hs)))
        bm_lp = bmesh.new()
        loft_tube(bm_lp, l_pts, [0.0085 * hs] * len(l_pts), segs=6, aspect_x=1.2, aspect_y=0.55)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"ApothCoatLapel_{lbl}", bm_lp, mat_emerald_v, smooth=True), "chest")

    # Cropped silver-grey hair peeking neatly beneath the velvet scholar's cap
    hero.extract_shell(
        "ApothGreyNapeHair",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and ((rz - dz) >= 1.495) and ((rz - dz) <= 1.595) and (ry > -0.042),
        mat_hair_grey, offset=0.004, thickness=0.011, smooth_iters=3,
    )
    for hgo in _build_apothecary_headgear_and_spectacles(hb, hs, mat_teal_d, mat_emerald_v, mat_brass, mat_lens, mat_hair_grey):
        hero.attach_rigid_to_bone(hgo, "head")

    # 4. POSE: Thoughtful Valfoix Alchemist examining his glowing emerald elixir!
    #    - hand.R raised holding up stoppered glass flask of glowing emerald elixir
    #    - hand.L cradling turned brass mortar & pestle cleanly at waist height
    pose_angles = {
        "pelvis": ( 0, -4, 0),
        "spine":  ( 2, -3, 0),
        "chest":  ( 2, -2, 0),
        "neck":   ( 1,  7, 2),
        "head":   ( 2,  9, 3),  # Slightly turned toward his raised glowing elixir flask!
    }
    ik_targets = {
        "leg.L": {"target": ( 0.145 * hs, -0.025 * hs, 0.075 * hs), "pole": ( 0.21 * hs, -0.66 * hs, 0.46 * hs)},
        "leg.R": {"target": (-0.150 * hs,  0.020 * hs, 0.075 * hs), "pole": (-0.21 * hs, -0.64 * hs, 0.46 * hs)},
        "arm.R": {
            "target": (-0.315 * hs, -0.295 * hs, 1.320 * hs),
            "pole":   (-0.455 * hs,  0.095 * hs, 1.045 * hs),
            "hand_euler": (-6, 12, -10),
        },
        "arm.L": {
            "target": ( 0.255 * hs, -0.275 * hs, 1.005 * hs),
            "pole":   ( 0.435 * hs,  0.110 * hs, 1.020 * hs),
            "hand_euler": (18, 22, 8),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.025 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 56.0, "R": -12.0},
    )

    # 5. Recenter XY & seat soles cleanly on cobble base (radius=0.44, seed=87)
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Apothecary", radius=0.44, height=0.090, style="cobble", seed=87)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 6. Post-Pose Flowing Open-Front Dark-Teal Apothecary Coat Skirt (ZERO leg clipping!)
    waist_z = bones["pelvis"]["tail"].z - 0.012
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    coat_hem_z = base_top_z + 0.250
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "ApothBoots" in o.name]
    for co in _build_split_coat_skirt(
        "ApothCoatSkirt", pel_c, waist_z + 0.016, coat_hem_z,
        max(0.145, w_rx + 0.020), max(0.118, w_ry + 0.018),
        leg_blockers, mat_teal, mat_trim=mat_emerald_v, front_gap_deg=24.0,
    ):
        hero.add_post_prop(co)

    # 6b. Smooth Sculpted Charcoal Scholar Shoulder Capelet Mantle (clean tailored hem, ZERO jagged edges!)
    sh_l_a = bones["uarm.L"]["head"]
    sh_r_a = bones["uarm.R"]["head"]
    neck_a = bones["neck"]["head"]
    c_mn = Vector((0.5 * (sh_l_a.x + sh_r_a.x), 0.5 * (sh_l_a.y + sh_r_a.y) + 0.004, neck_a.z - 0.020))
    bm_mn = bmesh.new()
    m_segs = 32
    m_rings_spec = [
        ( 0.028, 0.088, 0.088),
        ( 0.008, 0.145, 0.118),
        (-0.028, 0.212, 0.145),
        (-0.085, 0.238, 0.158),
        (-0.142, 0.244, 0.166),
    ]
    m_rings = []
    for dz_m, rx_m, ry_m in m_rings_spec:
        ring = []
        for k in range(m_segs):
            a = 2.0 * math.pi * k / m_segs
            ca, sa = math.cos(a), math.sin(a)
            # Gentle front V-dip & slightly deeper scholar back capelet
            v_front = 0.030 * max(0.0, -sa) ** 2 * (1.0 - max(0.0, -dz_m / 0.142))
            back_ext = -0.032 * max(0.0, sa) ** 1.5 * max(0.0, -dz_m / 0.142)
            fold = math.sin(a * 8.0) * 0.005 * max(0.0, -dz_m / 0.142)
            ring.append(bm_mn.verts.new(Vector((
                c_mn.x + ca * (rx_m + fold),
                c_mn.y + sa * (ry_m + fold),
                c_mn.z + dz_m - v_front + back_ext,
            ))))
        m_rings.append(ring)
    for ri in range(len(m_rings) - 1):
        ra, rb = m_rings[ri], m_rings[ri + 1]
        for k in range(m_segs):
            nk = (k + 1) % m_segs
            bm_mn.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    mantle_obj = make_bmesh_obj("ApothShoulderMantle", bm_mn, mat_charcoal, smooth=True)
    mantle_blockers = [o for o in hero.all_objs if o is hero.body or "ApothTeal" in o.name or "ApothCharcoal" in o.name]
    enforce_body_clearance(mantle_obj, mantle_blockers, min_gap=0.014, push_bias=Vector((0.0, 0.0, 0.35)), smooth_iters=3)
    # Trim hem along bottom of scholar mantle before solidify
    m_hem = [mantle_obj.data.vertices[(len(m_rings) - 1) * m_segs + k].co.copy() for k in range(m_segs)] + [mantle_obj.data.vertices[(len(m_rings) - 1) * m_segs].co.copy()]
    solidify_and_apply(mantle_obj, 0.011, offset=1.0, smooth=True)
    hero.add_post_prop(mantle_obj)
    bm_mtrim = bmesh.new()
    loft_tube(bm_mtrim, [p + Vector((p.x - c_mn.x, p.y - c_mn.y, 0.0)).normalized() * 0.010 for p in m_hem], [0.0052] * len(m_hem), segs=5, cap_start=False, cap_end=False)
    hero.add_post_prop(make_bmesh_obj("ApothMantleTrim", bm_mtrim, mat_emerald_v, smooth=True))

    # 7. Leather Waist Belt + Diagonal Brass-Buckled Bandolier w/ 4 Colorful Glass Potion Vials & Herb Pouch!
    belt_rx = max(0.152, w_rx + 0.026)
    belt_ry = max(0.124, w_ry + 0.024)
    pel_fwd = bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0))
    for bo in _build_post_waist_belt(
        "ApothWaistBelt", Vector((pel_c.x, pel_c.y, waist_z + 0.016)),
        belt_rx, belt_ry, 0.044, mat_leather, pel_fwd,
        buckle_mat=mat_brass, buckle_size=(0.042, 0.015, 0.046), thick=0.012,
    ):
        hero.add_post_prop(bo)

    torso_objs = [o for o in hero.all_objs if o is hero.body or "ApothTealCoat" in o.name or "ApothShoulderMantle" in o.name or "ApothCharcoalUnder" in o.name]
    for bvo in _build_apothecary_bandolier_and_vials(
        bones, torso_objs, pel_c, waist_z + 0.016, belt_rx, belt_ry,
        mat_leather, mat_brass, mat_cork, mat_glass, vial_mats,
    ):
        hero.add_post_prop(bvo)

    # 8. Stoppered Glass Flask Glowing with Bright Emerald Elixir (#34d399) in hand.R!
    hf_r = _measure_posed_hand_frame(hero, "R")
    for fo in _build_emerald_elixir_flask(hf_r, mat_elixir, mat_glass, mat_cork, mat_brass):
        hero.add_post_prop(fo)

    # 9. Turned Brass Mortar & Pestle cradled cleanly at waist height in hand.L!
    hf_l = _measure_posed_hand_frame(hero, "L")
    for mo in _build_brass_mortar_and_pestle(hf_l, mat_brass, mat_brass_d, mat_herb_paste):
        hero.add_post_prop(mo)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_apothecary", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=9600)


# ===========================================================================
# 2. NPC BARD TROUBADOUR — Occitan Troubadour / Tavern Bard
# ===========================================================================

def _build_troubadour_hair_and_beret(hero, hb, hs, dz, mat_hair, mat_hair_hi, mat_beret, mat_beret_band, mat_gold, mat_feather, mat_feather_tip):
    """
    Sculpt the Occitan Troubadour's:
    - Wavy dashing shoulder-skimming chestnut hair framing temples & nape,
    - Jaunty tilted burgundy velvet beret with gold brooch badge,
    - Sweeping cream pheasant feather with dark barred tip arcing stylishly upward & back!
    """
    objs = []
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5

    # 1. Wavy Dashing Troubadour Hair (skimming collar at nape & organic side-parted locks framing forehead — ZERO bowl-cut!)
    hero.extract_shell(
        "BardHairCap",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and (
            ((rz - dz) > 1.622)
            or ((rz - dz) > 1.540 and ry > -0.044)
            or ((rz - dz) > 1.470 and ry > -0.005)
        ),
        mat_hair, offset=0.005, thickness=0.013, smooth_iters=4,
    )
    bm_h1, bm_h2 = bmesh.new(), bmesh.new()
    for i in range(16):
        ang = math.radians(-118.0 + 236.0 * (i / 15.0))
        ca, sa = math.cos(ang), math.sin(ang)
        is_side = (ca < 0.15)
        swirl = (0.012 if (i % 2 == 0) else -0.012) * hs
        p0 = Vector((hc.x + sa * hw * 0.55, hc.y + ca * hd * 0.55, hb["max_z"] - 0.012 * hs))
        p1 = Vector((hc.x + sa * hw * 1.04 + ca * swirl, hc.y + ca * hd * 1.04 - sa * swirl, hc.z + 0.025 * hs))
        drop_z = (0.045 if is_side else 0.095) * hs
        p2 = Vector((hc.x + sa * hw * 1.12 - ca * swirl * 0.8, hc.y + ca * hd * 1.12 + sa * swirl * 0.8, hc.z - drop_z * 0.55))
        p3 = Vector((hc.x + sa * hw * 1.06 + ca * swirl * 0.5, hc.y + ca * hd * 1.16 - sa * swirl * 0.5, hc.z - drop_z))
        tbm = bm_h1 if (i % 3 != 0) else bm_h2
        loft_tube(tbm, [p0, p1, p2, p3], [0.012 * hs, 0.016 * hs, 0.015 * hs, 0.005 * hs], segs=7, aspect_x=1.55, aspect_y=0.55)
    # Natural side-parted sweeping troubadour brow locks (varied organic curves, revealing expressive forehead!)
    for bi in range(6):
        tu = (bi / 5.0) * 2.0 - 1.0
        ang = tu * math.radians(56.0)
        sx, cy_off = math.sin(ang), math.cos(ang)
        sweep = 1.0 if tu >= -0.10 else -1.0
        wave_h = (0.010 * math.sin(bi * 2.1 + 0.4) + 0.009 * abs(tu + 0.15)) * hs
        f0 = Vector((hc.x + sx * hw * 0.52, hc.y - cy_off * hd * 0.32, hb["max_z"] + 0.004 * hs))
        f1 = Vector((hc.x + sx * hw * 0.80 + sweep * 0.010 * hs, hb["min_y"] + 0.046 * hs + abs(tu) * 0.022 * hs, hb["max_z"] - 0.012 * hs - abs(tu) * 0.010 * hs))
        f2 = Vector((hc.x + sx * hw * 0.96 + sweep * 0.020 * hs, hb["min_y"] + 0.038 * hs + abs(tu) * 0.028 * hs, hb["eye_z"] + 0.056 * hs + wave_h - abs(tu) * 0.014 * hs))
        tbm = bm_h2 if (bi % 2 == 0) else bm_h1
        loft_tube(tbm, [f0, f1, f2], [0.012 * hs, 0.013 * hs, 0.0055 * hs], segs=7, aspect_x=1.45, aspect_y=0.50)
    objs.append(make_bmesh_obj("BardHairWavesA", bm_h1, mat_hair, smooth=True))
    objs.append(make_bmesh_obj("BardHairWavesB", bm_h2, mat_hair_hi, smooth=True))

    # 2. Jaunty Tilted Burgundy Velvet Beret!
    # Tilted rakishly (~18 deg down toward his left/+X ear, lifted over his right brow so his dashing eyes shine!)
    tilt_m = rot_deg(-12.0, 18.0, 4.0).to_3x3()
    beret_origin = Vector((hc.x + 0.010 * hs, hc.y + 0.012 * hs, hb["max_z"] - 0.026 * hs))

    def _bpt(lx, ly, lz):
        return beret_origin + tilt_m @ Vector((lx, ly, lz))

    segs = 30
    bm_br = bmesh.new()
    # Fitted headband flaring dramatically into a soft wide pleated velvet beret disc, then curving smoothly into a slouchy crown!
    prof = [
        (-0.012 * hs, 1.07, 1.10, 0.000),
        ( 0.006 * hs, 1.16, 1.18, 0.003 * hs),
        ( 0.026 * hs, 1.56, 1.52, 0.012 * hs),  # wide jaunty puffed velvet rim
        ( 0.052 * hs, 1.52, 1.48, 0.010 * hs),
        ( 0.068 * hs, 1.14, 1.12, 0.005 * hs),
        ( 0.072 * hs, 0.45, 0.45, 0.002 * hs),
    ]
    rings = []
    for lz, mx, my, pl_a in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            pl = math.sin(a * 7.0 + 0.6) * pl_a
            # Extra jaunty slouch overhang toward +X side
            slouch_x = 0.022 * hs * max(0.0, lz / (0.068 * hs))
            ring.append(bm_br.verts.new(_bpt(ca * (hw * mx + pl) + slouch_x, sa * (hd * my + pl), lz)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_br.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    apex_v = bm_br.verts.new(_bpt(0.022 * hs, 0.0, 0.074 * hs))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_br.faces.new((rings[-1][k], rings[-1][nk], apex_v))
    beret = make_bmesh_obj("BardVelvetBeret", bm_br, mat_beret, smooth=True)
    solidify_and_apply(beret, 0.008 * hs, offset=1.0, smooth=True)
    objs.append(beret)

    # Gold-piped fitted velvet beret headband
    bm_bd = bmesh.new()
    bd_pts = [_bpt(math.cos(2.0 * math.pi * k / segs) * hw * 1.12, math.sin(2.0 * math.pi * k / segs) * hd * 1.14, -0.002 * hs) for k in range(segs + 1)]
    loft_tube(bm_bd, bd_pts, [0.0085 * hs] * len(bd_pts), segs=6, aspect_x=0.72, aspect_y=1.35, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("BardBeretBand", bm_bd, mat_beret_band, smooth=True))

    # Gleaming Gold Brooch Badge pinning the feather on the lifted right-front side (-X) of the beret!
    brooch_p = _bpt(-hw * 1.16, -hd * 0.52, 0.008 * hs)
    objs.append(add_sphere_part("BardBeretBrooch", brooch_p, 0.015 * hs, mat_gold, segs=10, rings=8, scale_vec=(0.55, 1.0, 1.1)))

    # 3. Sweeping Cream Pheasant Feather with Dark Barred Tip curving gracefully upward & backward!
    f_pts = [
        brooch_p,
        brooch_p + tilt_m @ Vector((-0.036 * hs, -0.008 * hs, 0.056 * hs)),
        brooch_p + tilt_m @ Vector((-0.072 * hs,  0.036 * hs, 0.118 * hs)),
        brooch_p + tilt_m @ Vector((-0.088 * hs,  0.098 * hs, 0.168 * hs)),
        brooch_p + tilt_m @ Vector((-0.078 * hs,  0.166 * hs, 0.194 * hs)),
        brooch_p + tilt_m @ Vector((-0.058 * hs,  0.228 * hs, 0.188 * hs)),
    ]
    # Cream plume main body
    bm_f1 = bmesh.new()
    loft_tube(
        bm_f1, f_pts[:5],
        [0.005 * hs, 0.015 * hs, 0.023 * hs, 0.021 * hs, 0.015 * hs],
        segs=7, aspect_x=0.26, aspect_y=1.45, up_hint=Vector((0.0, 0.0, 1.0)),
    )
    objs.append(make_bmesh_obj("BardPheasantFeatherMain", bm_f1, mat_feather, smooth=True))
    # Dark-brown pheasant barred tip curving elegantly at the end!
    bm_f2 = bmesh.new()
    loft_tube(
        bm_f2, f_pts[3:],
        [0.019 * hs, 0.014 * hs, 0.003 * hs],
        segs=7, aspect_x=0.28, aspect_y=1.40, up_hint=Vector((0.0, 0.0, 1.0)),
    )
    objs.append(make_bmesh_obj("BardPheasantFeatherTip", bm_f2, mat_feather_tip, smooth=True))
    return objs


def _build_bard_shoulder_half_cape(bones, body_objs, mat_cape, mat_trim, mat_gold):
    """
    Build a dashing short asymmetric Occitan Troubadour shoulder half-cape draped across his
    left shoulder & upper back, sweeping stylishly back-left completely clear of his lute arms!
    """
    objs = []
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck = bones["neck"]["head"]
    # Anchor from right shoulder blade cleanly across back of neck & over left shoulder (ZERO back doublet clipping!)
    c_l = Vector((sh_l.x + 0.024, sh_l.y + 0.024, sh_l.z + 0.046))
    c_m = Vector((neck.x, neck.y + 0.088, neck.z - 0.008))
    c_r = Vector((sh_r.x * 0.65, sh_r.y + 0.068, sh_r.z + 0.042))

    u_segs = 20
    v_segs = 14
    bm = bmesh.new()
    grid = []
    cape_len = 0.56
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        row = []
        for iu in range(u_segs + 1):
            tu = iu / float(u_segs)  # 0 = right-shoulder back edge, 1 = sweeping left-shoulder outer edge
            b0 = c_r * ((1 - tu) ** 2) + c_m * (2 * (1 - tu) * tu) + c_l * (tu ** 2)
            flare_x = (tu - 0.22) * 0.20 * (tv ** 1.05) + 0.065 * (tv ** 1.25)
            back_y = 0.055 + 0.068 * (tv ** 0.72) + 0.160 * (tv ** 1.28)
            fold = math.sin(tu * math.pi * 4.5 + tv * 0.8) * 0.022 * (tv ** 1.1)
            len_u = cape_len * (0.78 + 0.28 * tu)
            pz = b0.z - len_u * (tv ** 0.98) + 0.018 * math.sin(tu * math.pi) * (tv ** 1.6)
            pt = Vector((b0.x + flare_x, b0.y + back_y + fold, pz))
            row.append(bm.verts.new(pt))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    cape = make_bmesh_obj("BardHalfCape", bm, mat_cape, smooth=True)
    enforce_body_clearance(
        cape, body_objs, min_gap=0.028, push_bias=Vector((0.20, 1.0, 0.05)),
        smooth_iters=4, pin_top_z=c_m.z + 0.05,
    )
    stride = u_segs + 1
    verts = cape.data.vertices
    hem_pts = [verts[v_segs * stride + iu].co.copy() for iu in range(u_segs + 1)]
    solidify_and_apply(cape, 0.010, offset=1.0, smooth=True)
    objs.append(cape)

    # Gold braided hem trim along the bottom edge of the half-cape
    bm_tr = bmesh.new()
    loft_tube(bm_tr, [p + Vector((0, 0.010, 0.003)) for p in hem_pts], [0.0052] * len(hem_pts), segs=5)
    objs.append(make_bmesh_obj("BardHalfCapeTrim", bm_tr, mat_trim, smooth=True))

    # Gleaming gold shoulder brooch clasp pinning the half-cape near the left collarbone!
    clasp_p = Vector((sh_l.x * 0.72, sh_l.y - 0.072, sh_l.z + 0.028))
    objs.append(add_sphere_part("BardCapeClasp", clasp_p, 0.017, mat_gold, segs=10, rings=8, scale_vec=(1.0, 0.55, 1.0)))
    return objs


def _build_medieval_lute(hand_L_frame, hand_R_frame, torso_objs, mat_walnut, mat_maple, mat_spruce, mat_ebony, mat_rosette, mat_strings, mat_pegs):
    """
    Build a finely sculpted pear-shaped 14th-century Medieval Lute positioned geometrically from BOTH posed hands:
    - hand.L frets cleanly around the dark-ebony fingerboard/neck,
    - hand.R strums cleanly in front of the strings & carved rosette soundhole (ZERO hand-through-lute clipping!),
    - Pear-shaped alternating walnut & maple ribbed wooden bowl back clears the chest cleanly,
    - Iconic sharply backward-angled medieval pegbox with 6 turned tuning pegs!
    """
    objs = []
    grip_l = hand_L_frame["grip_center"]
    palm_r = hand_R_frame["inner_palm"]

    # Place lute soundboard plane cleanly BEHIND hand.R's strumming palm/fingers (toward +Y torso)
    # while staying strictly clear in front of the doublet chest!
    chest_front_y = _measure_torso_front_y_multi(torso_objs, palm_r.x, palm_r.z, half_x=0.07, half_z=0.07)
    # Soundboard center sits slightly inward-left of hand.R's palm, with front face strictly behind hand.R's fingers!
    sb_y = min(chest_front_y - 0.118, palm_r.y + 0.024)
    # If hand.R is very close to chest, clamp cleanly so lute body never sinks into chest and hand.R stays in front
    sb_y = max(palm_r.y + 0.018, min(chest_front_y - 0.105, palm_r.y + 0.032))
    sb_c = Vector((palm_r.x - 0.026, sb_y, palm_r.z - 0.014))

    # Neck axis (+Z in lute local coords) runs straight from soundboard center to hand.L's fretting grip_center!
    # Offset grip target slightly toward +Y so hand.L's fingers wrap cleanly under/around the neck back!
    neck_target = grip_l + Vector((0.0, 0.008, 0.002))
    lute_up = (neck_target - sb_c)
    neck_dist = lute_up.length
    lute_up.normalize()

    # Soundboard normal (+Y_local pointing OUTWARD toward -Y world / slightly left)
    out_hint = Vector((0.12, -0.99, 0.08)).normalized()
    sb_nrm = (out_hint - lute_up * out_hint.dot(lute_up)).normalized()
    lute_side = sb_nrm.cross(lute_up).normalized()  # width axis across soundboard
    # Re-orthogonalize
    sb_nrm = lute_up.cross(lute_side).normalized()
    if sb_nrm.y > 0:
        sb_nrm = -sb_nrm
        lute_side = -lute_side

    R = Matrix((
        (lute_side.x, sb_nrm.x, lute_up.x),
        (lute_side.y, sb_nrm.y, lute_up.y),
        (lute_side.z, sb_nrm.z, lute_up.z),
    ))

    def _lpt(lx, ly, lz):
        # lx = across width, ly = +forward out of soundboard / -backward into curved bowl, lz = along neck (+toward pegbox)
        return sb_c + R @ Vector((lx, ly, lz))

    # Lute body dimensions: classic pear-shaped soundboard from z = -0.155 (butt) to z = +0.165 (neck heel)
    z_butt = -0.152
    z_heel =  0.162
    max_w = 0.122   # half-width at widest belly
    bowl_d = 0.098  # vaulted ribbed bowl depth behind soundboard

    def _pear_half_w(t):
        # t in [0..1] from butt to neck heel: rounded full belly around t=0.35, tapering smoothly into pear neck!
        if t <= 0.0 or t >= 1.0:
            return 0.0
        base = math.sin(t * math.pi)
        pear = (1.0 - 0.36 * t) ** 0.72
        return max_w * (base ** 0.78) * pear * 1.18

    # 1. Flat Spruce Soundboard Top (clean crisp pear outline, 8mm thick rim!)
    n_u = 16
    bm_sb = bmesh.new()
    # Build top soundboard face & back lip ring
    perim_front = []
    perim_back = []
    # Trace right edge (butt -> heel) then left edge (heel -> butt)
    for i in range(n_u):
        t = i / float(n_u)
        z_c = z_butt + (z_heel - z_butt) * t
        w_c = _pear_half_w(t)
        perim_front.append(bm_sb.verts.new(_lpt( w_c,  0.000, z_c)))
        perim_back.append( bm_sb.verts.new(_lpt( w_c, -0.008, z_c)))
    for i in range(n_u, 0, -1):
        t = i / float(n_u)
        z_c = z_butt + (z_heel - z_butt) * t
        w_c = _pear_half_w(t)
        perim_front.append(bm_sb.verts.new(_lpt(-w_c,  0.000, z_c)))
        perim_back.append( bm_sb.verts.new(_lpt(-w_c, -0.008, z_c)))
    bm_sb.faces.new(perim_front)
    bm_sb.faces.new(list(reversed(perim_back)))
    m = len(perim_front)
    for k in range(m):
        nk = (k + 1) % m
        bm_sb.faces.new((perim_front[k], perim_back[k], perim_back[nk], perim_front[nk]))
    objs.append(make_bmesh_obj("BardLuteSoundboard", bm_sb, mat_spruce, smooth=False))

    # 2. Pear-Shaped Ribbed Wooden Bowl Back (9 alternating curved walnut & maple staves — classic medieval craft!)
    n_ribs = 9
    n_z = 14
    bm_w = bmesh.new()
    bm_m = bmesh.new()
    for ri in range(n_ribs):
        a0 = -math.pi * 0.5 + math.pi * (ri / float(n_ribs))
        a1 = -math.pi * 0.5 + math.pi * ((ri + 1) / float(n_ribs))
        tbm = bm_w if (ri % 2 == 0) else bm_m
        rows = []
        for iz in range(n_z + 1):
            tz = iz / float(n_z)
            z_c = z_butt + (z_heel - z_butt) * tz
            w_c = max(0.003, _pear_half_w(tz))
            d_c = max(0.003, bowl_d * (math.sin(tz * math.pi) ** 0.72) * (1.0 - 0.18 * tz))
            # Slightly faceted stave cross-section with crisp rib ridge!
            am = 0.5 * (a0 + a1)
            p0 = _lpt(math.sin(a0) * w_c, -0.007 - math.cos(a0) * d_c, z_c)
            pm = _lpt(math.sin(am) * w_c * 1.03, -0.007 - math.cos(am) * d_c * 1.03, z_c)
            p1 = _lpt(math.sin(a1) * w_c, -0.007 - math.cos(a1) * d_c, z_c)
            rows.append((tbm.verts.new(p0), tbm.verts.new(pm), tbm.verts.new(p1)))
        for iz in range(n_z):
            r0, r1 = rows[iz], rows[iz + 1]
            tbm.faces.new((r0[0], r0[1], r1[1], r1[0]))
            tbm.faces.new((r0[1], r0[2], r1[2], r1[1]))
    objs.append(make_bmesh_obj("BardLuteBowlWalnut", bm_w, mat_walnut, smooth=True))
    objs.append(make_bmesh_obj("BardLuteBowlMaple",  bm_m, mat_maple,  smooth=True))

    # 3. Carved Rosette Soundhole (dark interior recess + decorative pierced rosette tracery rings!)
    ros_z = 0.022
    R_ros = _rot_from_z_axis(sb_nrm, lute_side)
    objs.append(add_faceted_cylinder(
        "BardLuteSoundhole", _lpt(0.0, 0.0012, ros_z), 0.044, 0.044, 0.004, R_ros, mat_ebony, segs=18, bevel=0.0, smooth=True,
    ))
    # Outer & inner carved rosette inlay rings + 6 radial star-tracery spokes!
    for rr, lbl in ((0.046, "Outer"), (0.026, "Inner")):
        bm_rr = bmesh.new()
        pts_rr = [_lpt(math.cos(2.0 * math.pi * k / 18) * rr, 0.0042, ros_z + math.sin(2.0 * math.pi * k / 18) * rr) for k in range(19)]
        loft_tube(bm_rr, pts_rr, [0.0032] * len(pts_rr), segs=5, cap_start=False, cap_end=False)
        objs.append(make_bmesh_obj(f"BardLuteRosetteRing_{lbl}", bm_rr, mat_rosette, smooth=True))
    for si in range(6):
        ang = si * (math.pi / 3.0)
        objs.append(add_faceted_box(
            f"BardLuteRosetteSpoke_{si}",
            _lpt(0.0, 0.0042, ros_z),
            (0.084, 0.0038, 0.0028),
            R_ros @ rot_deg(0, 0, math.degrees(ang)).to_3x3(),
            mat_rosette, bevel=0.0006,
        ))

    # 4. Ebony Bridge & Tapered Neck / Fingerboard running cleanly through hand.L's grip_center!
    bridge_z = -0.088
    objs.append(add_faceted_box(
        "BardLuteBridge", _lpt(0.0, 0.0055, bridge_z), (0.076, 0.011, 0.014), R, mat_ebony, bevel=0.002,
    ))
    # Extend neck smoothly from heel (+0.145) cleanly past hand.L's grip (neck_dist + 0.048) to the nut!
    nut_z = max(z_heel + 0.185, neck_dist + 0.052)
    neck_len = nut_z - (z_heel - 0.015)
    neck_mid = 0.5 * ((z_heel - 0.015) + nut_z)
    # Rounded maple neck back + dark ebony flat fingerboard
    objs.append(add_faceted_box(
        "BardLuteNeckBack", _lpt(0.0, -0.011, neck_mid), (0.030, 0.018, neck_len), R, mat_walnut, bevel=0.006,
    ))
    objs.append(add_faceted_box(
        "BardLuteFingerboard", _lpt(0.0, 0.001, neck_mid), (0.032, 0.006, neck_len + 0.010), R, mat_ebony, bevel=0.0015,
    ))
    # 6 Subtle brass/ivory frets along the fingerboard
    for fi in range(6):
        fz = z_heel + 0.025 + (nut_z - z_heel - 0.040) * (fi / 5.5)
        objs.append(add_faceted_box(
            f"BardLuteFret_{fi}", _lpt(0.0, 0.0045, fz), (0.033, 0.0022, 0.0022), R, mat_rosette, bevel=0.0004,
        ))

    # 5. Crisp Taut Lute Strings (5 visible strings running from bridge over rosette up to the nut!)
    bm_str = bmesh.new()
    for si in range(5):
        tu = (si / 4.0) * 2.0 - 1.0
        p0 = _lpt(tu * 0.024, 0.0095, bridge_z)
        p1 = _lpt(tu * 0.011, 0.0062, nut_z)
        loft_tube(bm_str, [p0, p1], [0.0013, 0.0013], segs=4)
    objs.append(make_bmesh_obj("BardLuteStrings", bm_str, mat_strings, smooth=False))

    # 6. Iconic Sharply Backward-Angled Medieval Pegbox (~72 deg bend toward -Y_local!) + 6 Turned Tuning Pegs!
    peg_dir = (lute_up * 0.28 - sb_nrm * 0.96).normalized()
    R_pb = _rot_from_z_axis(peg_dir, lute_side)
    pb_len = 0.118
    pb_start = _lpt(0.0, -0.004, nut_z)
    pb_mid = pb_start + peg_dir * (pb_len * 0.5)
    objs.append(add_faceted_box("BardLutePegbox", pb_mid, (0.030, 0.016, pb_len), R_pb, mat_walnut, bevel=0.003))
    # 3 turned tuning pegs protruding neatly on each side of the angled pegbox!
    for sgn, lbl in ((-1.0, "L"), (1.0, "R")):
        for pi in range(3):
            pd = 0.024 + pi * 0.032
            pp = pb_start + peg_dir * pd + lute_side * (sgn * 0.022)
            R_pg = _rot_from_z_axis(lute_side * sgn, peg_dir)
            objs.append(add_faceted_cylinder(
                f"BardLutePeg_{lbl}_{pi}", pp, 0.0032, 0.0052, 0.026, R_pg, mat_pegs, segs=6, bevel=0.001, smooth=True,
            ))
            objs.append(add_sphere_part(
                f"BardLutePegHead_{lbl}_{pi}", pp + lute_side * (sgn * 0.013), 0.0055, mat_pegs, segs=6, rings=5, scale_vec=(0.6, 1.0, 1.0),
            ))
    return objs


def build_npc_bard_troubadour(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.00,
        hand_styles={"L": "grip", "R": "open"},
        expression={"brow": 0.10},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — rich saffron-gold & deep burgundy slashed medieval doublet, pheasant feather, ribbed walnut/maple lute!
    mat_burgundy   = make_pbr_mat("BardBurgundy",    "#6a1b2a", metallic=0.0,  roughness=0.78, mobile_mat_type=0)
    mat_burgundy_d = make_pbr_mat("BardBurgundyD",   "#4a111d", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_saffron    = make_pbr_mat("BardSaffronGold", "#c9922a", metallic=0.04, roughness=0.76, mobile_mat_type=0)
    mat_cream      = make_pbr_mat("BardCreamLinen",  "#e3d9c3", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_gold       = make_pbr_mat("BardGoldBrass",   "#cfa340", metallic=0.84, roughness=0.28, mobile_mat_type=1)
    mat_leather    = make_pbr_mat("BardLeather",     "#422819", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("BardLeatherD",    "#2a180f", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("BardSole",        "#17110d", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_hair       = make_pbr_mat("BardHair",        "#593620", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_hair_hi    = make_pbr_mat("BardHairHi",      "#75492c", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_feather    = make_pbr_mat("BardFeather",     "#ede5d2", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_feather_t  = make_pbr_mat("BardFeatherTip",  "#5a3e28", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_walnut     = make_pbr_mat("BardLuteWalnut",  "#5a3721", metallic=0.0,  roughness=0.68, mobile_mat_type=0)
    mat_maple      = make_pbr_mat("BardLuteMaple",   "#9e6d3d", metallic=0.0,  roughness=0.68, mobile_mat_type=0)
    mat_spruce     = make_pbr_mat("BardLuteSpruce",  "#d9bb89", metallic=0.0,  roughness=0.72, mobile_mat_type=0)
    mat_ebony      = make_pbr_mat("BardLuteEbony",   "#211915", metallic=0.02, roughness=0.64, mobile_mat_type=0)
    mat_rosette    = make_pbr_mat("BardLuteRosette", "#b8904a", metallic=0.25, roughness=0.60, mobile_mat_type=0)
    mat_strings    = make_pbr_mat("BardLuteStrings", "#dfd7c4", metallic=0.45, roughness=0.42, mobile_mat_type=1)

    # 1. Dashing Smiling Occitan Troubadour Face, Cream Shirt V-Neck, Burgundy & Charcoal Parti-Hose UV Texture!
    c_hose_l  = hex_rgb01("#2b262a")
    c_hose_r  = hex_rgb01("#4c1823")
    c_saffron = hex_rgb01("#c9922a")
    c_burg    = hex_rgb01("#6a1b2a")
    c_cream   = hex_rgb01("#e3d9c3")
    c_skin    = hex_rgb01("#d2a284")
    c_skin_hi = hex_rgb01("#e2b698")
    c_skin_sh = hex_rgb01("#a17257")
    c_rosy    = hex_rgb01("#cb7669")
    c_hair    = hex_rgb01("#593620")
    c_brow    = hex_rgb01("#3f2516")
    c_lip     = hex_rgb01("#ae6256")

    def paint_bard(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_hose_l
        # Stylish medieval parti-colored hose (deep burgundy right leg, charcoal left leg!)
        rgb[(Z < 0.88) & (X < 0.0)] = c_hose_r
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands) & (Z >= 0.86)

        rgb[is_torso] = c_saffron
        rgb[is_torso & (ax > 0.065)] = c_burg
        rgb[is_arms] = c_burg
        # Cream linen shirt collar peeking neatly at throat
        shirt_v = is_torso & (Z > 1.32) & (Y < -0.02) & (ax < 0.056)
        rgb[shirt_v] = c_cream

        rgb[is_head | is_hands | (is_torso & (Z > 1.415))] = c_skin
        scalp = is_head & ((Zf > 1.608) | (Y > -0.024) | ((ax > 0.058) & (Zf > 1.542)))
        rgb[scalp] = c_hair

        front_h = is_head & (Y < -0.045)
        # Warm youthful complexion + subtle charming cheek blush
        rosy_ck = np.exp(-(((ax - 0.038) / 0.022) ** 2 + ((Zf - 1.538) / 0.017) ** 2))
        rosy_ck = np.where(front_h, rosy_ck * 0.34, 0.0)
        rgb = rgb * (1.0 - rosy_ck[..., None]) + c_rosy * rosy_ck[..., None]

        nose_w = np.exp(-((ax / 0.012) ** 2 + ((Zf - 1.556) / 0.020) ** 2))
        nose_w = np.where(front_h, nose_w * 0.22, 0.0)
        rgb = rgb * (1.0 - nose_w[..., None]) + c_skin_hi * nose_w[..., None]

        # Expressive dashing arched brows
        brow_z = 1.588 + 0.008 * np.sin(np.clip((ax - 0.010) / 0.044, 0.0, 1.0) * math.pi)
        brows = front_h & (ax > 0.010) & (ax < 0.054) & (np.abs(Zf - brow_z) < 0.0046) & (Y < -0.098)
        rgb[brows] = c_brow
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.65 + c_skin_sh * 0.35

        # Charming confident smiling lips upturned warmly at corners!
        smile_z = 1.503 + 0.0055 * np.clip(ax / 0.025, 0.0, 1.0) ** 1.5
        lips = front_h & (ax < 0.026) & (np.abs(Zf - smile_z) < 0.0048) & (Y < -0.105)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_bard_troubadour", paint_bard, res=1024, roughness=0.80, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#e6dfd4", iris_hex="#6e4b2a", pupil_hex="#120c08")

    # 2. Sleek Pointed Medieval Leather Turnshoes (with cuffed ankle collars & tapered poulaine points!)
    hero.build_fitted_boots(
        "BardTurnshoes", mat_leather, top_z=0.185, cuff_flare=0.012,
        sole_mat=mat_sole, trim_mat=mat_leather_d, trim_band=0.032,
    )
    # Attach sleek tapered medieval turnshoe toe-points rigidly to foot.L & foot.R
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        f_pts = [v.co.copy() for vi, v in enumerate(hero.body.data.vertices) if (hero.vert_fs[vi] & (FS_TOES_L if side == "L" else FS_TOES_R))]
        if f_pts:
            tip_y = min(p.y for p in f_pts)
            avg_x = sum(p.x for p in f_pts) / len(f_pts)
            min_z = min(p.z for p in f_pts)
            bm_pt = bmesh.new()
            loft_tube(
                bm_pt,
                [
                    Vector((avg_x, tip_y + 0.020, min_z + 0.022)),
                    Vector((avg_x + sgn * 0.004, tip_y - 0.018, min_z + 0.018)),
                    Vector((avg_x + sgn * 0.008, tip_y - 0.052, min_z + 0.020)),
                ],
                [0.028, 0.018, 0.005], segs=8, aspect_x=1.18, aspect_y=0.62,
            )
            hero.attach_rigid_to_bone(make_bmesh_obj(f"BardTurnshoePoint_{side}", bm_pt, mat_leather, smooth=True), f"foot.{side}")

    # 3. Rich Saffron-Gold & Deep Burgundy Slashed Medieval Doublet!
    # Tailored deep burgundy doublet shell (smoothed heavily so ZERO bare-pec musculature shows through padded wool!)
    doublet = hero.extract_shell(
        "BardBurgundyDoublet",
        lambda rx, ry, rz, fs: (
            (0.84 <= rz <= 1.425)
            and (fs in (1, 18, 19))
            and not (ry < -0.02 and rz > 1.32 and abs(rx) < 0.048)
        ),
        mat_burgundy, offset=0.016, thickness=0.014, cuff_z_band=(0.84, 0.90), cuff_flare=0.014, smooth_iters=8,
    )
    # Crisp tailored Saffron-Gold front plastron panel & gold vertical piping seams (generous forward offset so ZERO poke-through!)
    bm_pl = bmesh.new()
    pl_u, pl_v = 10, 10
    pl_grid = []
    for iv in range(pl_v + 1):
        tv = iv / float(pl_v)
        zp = (0.87 + (1.325 - 0.87) * tv) * hs
        half_w = (0.056 + 0.026 * tv) * hs
        row = []
        for iu in range(pl_u + 1):
            tu = (iu / float(pl_u)) * 2.0 - 1.0
            xp = tu * half_w
            yp = _measure_shell_front_y(doublet, xp, zp, half_x=0.042, half_z=0.042)
            if yp is None:
                yp = -0.128 * hs
            # Smooth padded cloth convex bulge strictly proud of the burgundy doublet!
            bulge = -0.015 * hs * (1.0 - tu * tu * 0.35)
            row.append(bm_pl.verts.new(Vector((xp, yp + bulge, zp))))
        pl_grid.append(row)
    for iv in range(pl_v):
        for iu in range(pl_u):
            bm_pl.faces.new((pl_grid[iv][iu], pl_grid[iv][iu + 1], pl_grid[iv + 1][iu + 1], pl_grid[iv + 1][iu]))
    plastron = make_bmesh_obj("BardSaffronPlastron", bm_pl, mat_saffron, smooth=True)
    solidify_and_apply(plastron, 0.008 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(plastron, "chest")

    # Crisp gold braided piping along both edges of the saffron chest plastron!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        e_pts = []
        for iv in range(pl_v + 1):
            tv = iv / float(pl_v)
            zp = (0.87 + (1.325 - 0.87) * tv) * hs
            xp = sgn * (0.056 + 0.026 * tv) * hs
            yp = _measure_shell_front_y(doublet, xp, zp, half_x=0.042, half_z=0.042)
            if yp is None:
                yp = -0.128 * hs
            e_pts.append(Vector((xp, yp - 0.013 * hs, zp)))
        bm_ep = bmesh.new()
        loft_tube(bm_ep, e_pts, [0.0058 * hs] * len(e_pts), segs=6)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"BardPlastronTrim_{lbl}", bm_ep, mat_gold, smooth=True), "chest")

    hero.extract_shell(
        "BardDoubletCollar",
        lambda rx, ry, rz, fs: (1.375 <= rz <= 1.448) and (fs in (1, 17, 22)) and (abs(rx) < 0.125) and not (ry < -0.02 and abs(rx) < 0.045),
        mat_burgundy_d, offset=0.017, thickness=0.010, smooth_iters=3,
    )
    # Cream ruffled shirt collar peeking cleanly inside the doublet V-neck
    hero.extract_shell(
        "BardLinenRuffle",
        lambda rx, ry, rz, fs: (1.335 <= rz <= 1.425) and (fs in (1, 17)) and (ry < -0.01) and (abs(rx) < 0.056),
        mat_cream, offset=0.013, thickness=0.008, smooth_iters=3,
    )
    # Slashed Medieval Sleeves: puffed upper burgundy sleeves + crisp triple vertical saffron-gold slash puffs + fitted forearms!
    hero.extract_shell(
        "BardPuffedUpperSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R)) and (rz >= 1.12),
        mat_burgundy, offset=0.022, thickness=0.014, smooth_iters=5,
    )
    for side_lbl, side_sgn in (("L", 1.0), ("R", -1.0)):
        u_pts = [v.co.copy() for vi, v in enumerate(hero.body.data.vertices) if (FS_UARM_L if side_lbl == "L" else FS_UARM_R) in hero.vert_fs[vi]]
        if u_pts:
            uc = sum(u_pts, Vector()) / len(u_pts)
            for si, ang_s in enumerate((-0.45, 0.0, 0.45)):
                bm_sl = bmesh.new()
                ca, sa = math.cos(ang_s), math.sin(ang_s)
                p0 = Vector((uc.x + side_sgn * 0.068 * ca, uc.y + 0.065 * sa, uc.z + 0.072 * hs))
                p1 = Vector((uc.x + side_sgn * 0.088 * ca, uc.y + 0.082 * sa, uc.z + 0.012 * hs))
                p2 = Vector((uc.x + side_sgn * 0.066 * ca, uc.y + 0.062 * sa, uc.z - 0.048 * hs))
                loft_tube(bm_sl, [p0, p1, p2], [0.005 * hs, 0.012 * hs, 0.005 * hs], segs=6, aspect_x=0.75, aspect_y=1.15)
                hero.attach_rigid_to_bone(make_bmesh_obj(f"BardSleeveSlash_{side_lbl}_{si}", bm_sl, mat_saffron, smooth=True), f"uarm.{side_lbl}")
    # Fitted burgundy forearm sleeves + crisp cream lace wrist cuffs!
    hero.extract_shell(
        "BardForearmSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R)) and (0.90 <= rz <= 1.15),
        mat_burgundy_d, offset=0.011, thickness=0.010, smooth_iters=3,
    )
    hero.extract_shell(
        "BardLinenWristCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.895 <= rz <= 0.945),
        mat_cream, offset=0.016, thickness=0.009, cuff_z_band=(0.895, 0.922), cuff_flare=0.014, smooth_iters=2,
    )

    # Decorative front gold doublet buttons sitting proudly down center of the saffron plastron!
    for bi, zb in enumerate((0.97, 1.04, 1.11, 1.18, 1.25)):
        yb = _measure_shell_front_y(doublet, 0.0, zb * hs, half_x=0.042, half_z=0.042)
        if yb is None:
            yb = -0.128 * hs
        hero.attach_rigid_to_bone(
            add_sphere_part(f"BardDoubletButton_{bi}", Vector((0.0, yb - 0.024 * hs, zb * hs)), 0.0078 * hs, mat_gold, segs=8, rings=6, scale_vec=(1.0, 0.55, 1.0)),
            "chest",
        )

    # 4. Wavy Chestnut Hair + Jaunty Tilted Burgundy Velvet Beret w/ Sweeping Cream Pheasant Feather!
    for hbo in _build_troubadour_hair_and_beret(
        hero, hb, hs, dz, mat_hair, mat_hair_hi, mat_burgundy, mat_burgundy_d, mat_gold, mat_feather, mat_feather_t,
    ):
        hero.attach_rigid_to_bone(hbo, "head")

    # 5. POSE: Dashing Strumming Occitan Troubadour!
    #    - Jaunty contrapposto stance with left foot stepped forward
    #    - hand.L raised forward-left at mid-chest height fretting the lute neck
    #    - hand.R curved across lower-right chest with open fingers cleanly strumming the strings!
    pose_angles = {
        "pelvis": ( 0,  6,  2),
        "spine":  (-1,  4, -2),
        "chest":  (-1,  4, -2),
        "neck":   ( 0, -7,  3),
        "head":   (-2, -9,  5),  # Charming rakish head tilt!
    }
    ik_targets = {
        "leg.L": {"target": ( 0.140 * hs, -0.075 * hs, 0.075 * hs), "pole": ( 0.21 * hs, -0.68 * hs, 0.48 * hs)},
        "leg.R": {"target": (-0.155 * hs,  0.045 * hs, 0.075 * hs), "pole": (-0.21 * hs, -0.64 * hs, 0.48 * hs)},
        "arm.L": {
            "target": ( 0.275 * hs, -0.340 * hs, 1.155 * hs),
            "pole":   ( 0.445 * hs,  0.065 * hs, 0.990 * hs),
            "hand_euler": (18, 28, -14),
        },
        "arm.R": {
            "target": (-0.075 * hs, -0.355 * hs, 1.065 * hs),
            "pole":   (-0.425 * hs, -0.020 * hs, 1.015 * hs),
            "hand_euler": (-12, -26, 22),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.025 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 58.0, "R": -32.0},
    )

    # 6. Recenter XY & seat turnshoes firmly on cobble base (radius=0.44, seed=88)
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Troubadour", radius=0.44, height=0.090, style="cobble", seed=88)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 7. Short Flared Saffron-and-Burgundy Doublet Peplum Skirt + Leather Belt w/ Brass Buckle & Small Pouch!
    waist_z = bones["pelvis"]["tail"].z - 0.010
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    peplum_hem_z = waist_z - 0.145
    leg_blockers = [o for o in hero.all_objs if o is hero.body]
    for po in _build_split_coat_skirt(
        "BardDoubletPeplum", pel_c, waist_z + 0.012, peplum_hem_z,
        max(0.148, w_rx + 0.018), max(0.120, w_ry + 0.016),
        leg_blockers, mat_saffron, mat_trim=mat_burgundy, front_gap_deg=14.0, flare_x=0.052, flare_y=0.055, pleats=9, pleat_amp=0.010,
    ):
        hero.add_post_prop(po)

    belt_rx = max(0.155, w_rx + 0.024)
    belt_ry = max(0.126, w_ry + 0.022)
    pel_fwd = bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0))
    for bo in _build_post_waist_belt(
        "BardWaistBelt", Vector((pel_c.x, pel_c.y, waist_z + 0.014)),
        belt_rx, belt_ry, 0.042, mat_leather, pel_fwd,
        buckle_mat=mat_gold, buckle_size=(0.044, 0.015, 0.046), thick=0.012,
    ):
        hero.add_post_prop(bo)

    # Small leather minstrel belt pouch on right-back hip
    pc = Vector((pel_c.x - belt_rx * 0.85 - 0.016, pel_c.y + 0.036, waist_z - 0.056))
    hero.add_post_prop(add_faceted_box("BardBeltPouch", pc, (0.054, 0.034, 0.062), rot_deg(6, -8, -118), mat_leather, bevel=0.008))
    hero.add_post_prop(add_sphere_part("BardBeltPouchClasp", pc + Vector((-0.014, 0.008, 0.004)), 0.006, mat_gold, segs=7, rings=5))

    # 8. Short Flowing Burgundy Shoulder Half-Cape sweeping cleanly behind his back!
    cape_blockers = [o for o in hero.all_objs if o is hero.body or "Bard" in o.name]
    for hco in _build_bard_shoulder_half_cape(bones, cape_blockers, mat_burgundy, mat_saffron, mat_gold):
        hero.add_post_prop(hco)

    # 9. Finely Sculpted Pear-Shaped Medieval Lute across his chest (ZERO hand-through-lute clipping!)
    hf_l = _measure_posed_hand_frame(hero, "L")
    hf_r = _measure_posed_hand_frame(hero, "R")
    torso_objs = [o for o in hero.all_objs if o is hero.body or "BardBurgundyDoublet" in o.name or "BardSaffronPlastron" in o.name]
    for lo in _build_medieval_lute(
        hf_l, hf_r, torso_objs,
        mat_walnut, mat_maple, mat_spruce, mat_ebony, mat_rosette, mat_strings, mat_ebony,
    ):
        hero.add_post_prop(lo)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_bard_troubadour", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=9600)


# ===========================================================================
# 3. NPC MERCHANT PEDDLER — Traveling Caravan Merchant
# ===========================================================================

def _build_merchant_hat_and_beard(hero, hb, hs, dz, mat_felt, mat_hatband, mat_brass, mat_beard, mat_beard_hi):
    """
    Sculpt the Traveling Caravan Merchant's:
    - Wide-brimmed weathered brown felt medieval travel hat with leather hatband & brass buckle,
    - Shrewd full rugged road-trader beard & bushy mustache!
    """
    objs = []
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    brow_z = hb["eye_z"] + hb["height"] * 0.175
    crown_z = hb["max_z"] + 0.068 * hs
    y_sh = 0.008 * hs

    # 1. Wide-Brimmed Brown Felt Medieval Travel Hat (soft rounded pinched crown + rustic gently wavy wide brim!)
    segs = 32
    bm = bmesh.new()
    prof = [
        # (z_rel_brow, rx_mult, ry_mult, pinch)
        (crown_z - brow_z,          0.16, 0.18, 0.006 * hs),
        ((crown_z - brow_z) * 0.86, 0.72, 0.78, 0.009 * hs),
        ((crown_z - brow_z) * 0.56, 1.00, 1.05, 0.004 * hs),
        ((crown_z - brow_z) * 0.24, 1.12, 1.15, 0.000),
        (0.004 * hs,                1.18, 1.20, 0.000),  # brim junction
        (-0.006 * hs,               1.62, 1.56, 0.000),  # mid brim
        (-0.022 * hs,               2.04, 1.92, 0.000),  # wide outer travel brim!
    ]
    rings = []
    for rz_off, mx, my, pinch in prof:
        brim_t = max(0.0, (mx - 1.18) / 0.86)
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            # Gentle organic traveler's brim wave: lifted slightly over brow (-Y) so shrewd face reads clearly!
            front_lift = 0.024 * hs * max(0.0, -sa) * brim_t
            side_wave = 0.012 * hs * math.sin(a * 2.0 + 0.5) * brim_t
            back_dip = -0.012 * hs * max(0.0, sa) * brim_t
            # Slight pinched crown crease along Y
            crown_dip = -pinch * (1.0 - abs(ca))
            px = hc.x + ca * (hw * mx)
            py = hc.y + y_sh + sa * (hd * my)
            pz = brow_z + rz_off + front_lift + side_wave + back_dip + crown_dip
            ring.append(bm.verts.new(Vector((px, py, pz))))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    apex_v = bm.verts.new(Vector((hc.x, hc.y + y_sh, crown_z - 0.004 * hs)))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((rings[0][nk], rings[0][k], apex_v))
    hat = make_bmesh_obj("MerchantTravelHat", bm, mat_felt, smooth=True)
    solidify_and_apply(hat, 0.010 * hs, offset=1.0, smooth=True)
    objs.append(hat)

    # Leather Hatband + Tiny Brass Side Buckle!
    bm_hb = bmesh.new()
    hb_pts = [Vector((hc.x + math.cos(2.0 * math.pi * k / segs) * hw * 1.20, hc.y + y_sh + math.sin(2.0 * math.pi * k / segs) * hd * 1.22, brow_z + 0.016 * hs)) for k in range(segs + 1)]
    loft_tube(bm_hb, hb_pts, [0.0085 * hs] * len(hb_pts), segs=6, aspect_x=0.68, aspect_y=1.35, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("MerchantHatBand", bm_hb, mat_hatband, smooth=True))
    objs.append(add_faceted_box(
        "MerchantHatBuckle",
        Vector((hc.x + hw * 1.18, hc.y + y_sh - hd * 0.42, brow_z + 0.017 * hs)),
        (0.012 * hs, 0.016 * hs, 0.020 * hs), rot_deg(0, 0, -25), mat_brass, bevel=0.002 * hs,
    ))

    # 2. Rugged Road-Trader Nape Hair + Full Weathered Beard & Bushy Mustache!
    hero.extract_shell(
        "MerchantNapeHair",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (fs not in FS_EARS) and ((rz - dz) >= 1.485) and ((rz - dz) <= 1.595) and (ry > -0.042),
        mat_beard, offset=0.005, thickness=0.012, smooth_iters=3,
    )
    hero.extract_shell(
        "MerchantBeardShell",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            (ry < -0.038)
            and ((rz - dz) >= 1.440)
            and ((rz - dz) <= 1.498 + 0.040 * min(1.0, max(0.0, (abs(rx) - 0.024) / 0.038)))
            and (abs(rx) < 0.076)
        ),
        mat_beard, offset=0.004, thickness=0.013, smooth_iters=5,
    )
    chin_y = hb["min_y"] + 0.017 * hs
    chin_z = hb["min_z"] + 0.015 * hs
    bm_b1, bm_b2 = bmesh.new(), bmesh.new()
    for bi in range(7):
        tu = (bi / 6.0) * 2.0 - 1.0
        p0 = Vector((hc.x + tu * 0.062 * hs, chin_y + abs(tu) * 0.036 * hs, chin_z + 0.034 * hs * abs(tu) + 0.006 * hs))
        p1 = Vector((hc.x + tu * 0.044 * hs, chin_y - 0.006 * hs + abs(tu) * 0.018 * hs, chin_z - 0.018 * hs))
        p2 = Vector((hc.x + tu * 0.018 * hs, chin_y - 0.002 * hs + abs(tu) * 0.012 * hs, chin_z - (0.056 - 0.020 * abs(tu)) * hs))
        tbm = bm_b1 if (bi % 3 != 1) else bm_b2
        loft_tube(tbm, [p0, p1, p2], [0.013 * hs, 0.015 * hs, 0.007 * hs], segs=7, aspect_x=1.25, aspect_y=0.70)
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_b1,
            [
                Vector((hc.x + sgn * 0.003 * hs, chin_y - 0.008 * hs, chin_z + 0.058 * hs)),
                Vector((hc.x + sgn * 0.023 * hs, chin_y - 0.004 * hs, chin_z + 0.054 * hs)),
                Vector((hc.x + sgn * 0.041 * hs, chin_y + 0.009 * hs, chin_z + 0.042 * hs)),
            ],
            [0.0085 * hs, 0.0092 * hs, 0.0048 * hs],
            segs=7, aspect_x=1.2, aspect_y=0.70,
        )
    objs.append(make_bmesh_obj("MerchantBeardMain", bm_b1, mat_beard, smooth=True))
    objs.append(make_bmesh_obj("MerchantBeardStreak", bm_b2, mat_beard_hi, smooth=True))
    return objs


def _build_merchant_hooded_cloak(bones, body_objs, mat_ochre, mat_brown_trim, mat_brass):
    """
    Build a warm ochre-and-brown wool medieval travel cloak draped over the merchant's shoulders & upper arms,
    with a thick folded/lowered travel hood gathered around his collar/upper back (so it never collides
    with his wide-brimmed travel hat!) and a heavy brass cloak clasp at his throat!
    """
    objs = []
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck = bones["neck"]["head"]

    # 1. Warm Draped Folded/Lowered Wool Cloak Hood Cowl curving softly in a natural V-front & bunched nape fold!
    segs = 32
    bm_hd = bmesh.new()
    c_neck = Vector((neck.x, neck.y + 0.010, neck.z - 0.018))
    h_prof = [
        ( 0.014, 0.105, 0.102, 0.000, 0.000),
        (-0.008, 0.148, 0.138, 0.014, 0.022),
        (-0.044, 0.194, 0.168, 0.036, 0.048),
        (-0.088, 0.218, 0.186, 0.062, 0.064),
    ]
    rings = []
    for dz_h, rx_h, ry_h, back_drop, front_v in h_prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            b_w = max(0.0, sa) ** 1.4
            f_w = max(0.0, -sa) ** 1.6
            fold = math.sin(a * 8.0 + 0.4) * 0.007 * (0.4 + 0.6 * b_w)
            ring.append(bm_hd.verts.new(Vector((
                c_neck.x + ca * (rx_h + fold),
                c_neck.y + sa * (ry_h + fold) + b_w * 0.028,
                c_neck.z + dz_h - back_drop * b_w - front_v * f_w,
            ))))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_hd.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    hood_cowl = make_bmesh_obj("MerchantCloakFoldedHood", bm_hd, mat_ochre, smooth=True)
    enforce_body_clearance(hood_cowl, body_objs, min_gap=0.022, push_bias=Vector((0.0, 0.15, 0.35)), smooth_iters=4)
    solidify_and_apply(hood_cowl, 0.012, offset=1.0, smooth=True)
    objs.append(hood_cowl)

    # 2. Ochre Travel Cloak Mantle & Softly Pleated Side-Back Panels flowing down past hips beneath the merchant backpack!
    u_segs = 26
    v_segs = 14
    bm_ck = bmesh.new()
    grid = []
    a_start = math.radians(-48.0)
    a_end = math.radians(228.0)
    top_z = min(sh_l.z, sh_r.z) + 0.044
    hem_z = top_z - 0.68
    cx_m = 0.5 * (sh_l.x + sh_r.x)
    cy_m = 0.5 * (sh_l.y + sh_r.y) + 0.026
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        flare = tv ** 1.12
        rx_c = 0.205 + 0.068 * flare
        ry_c = 0.140 + 0.105 * flare
        row = []
        for iu in range(u_segs + 1):
            tu = iu / float(u_segs)
            ang = a_start + (a_end - a_start) * tu
            ca, sa = math.cos(ang), math.sin(ang)
            fold = math.sin(tu * math.pi * 7.5 + 0.3) * 0.018 * (tv ** 1.08)
            back_sweep = 0.055 * (tv ** 1.18)
            px = cx_m + ca * (rx_c + fold)
            py = cy_m + sa * (ry_c + fold) + back_sweep
            pz = top_z + (hem_z - top_z) * tv
            row.append(bm_ck.verts.new(Vector((px, py, pz))))
        grid.append(row)
    for iv in range(v_segs):
        for iu in range(u_segs):
            bm_ck.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
    cloak = make_bmesh_obj("MerchantOchreCloak", bm_ck, mat_ochre, smooth=True)
    enforce_body_clearance(cloak, body_objs, min_gap=0.018, push_bias=Vector((0.0, 0.85, 0.0)), smooth_iters=3, pin_top_z=top_z - 0.025)

    stride = u_segs + 1
    verts = cloak.data.vertices
    hem_pts = [verts[v_segs * stride + iu].co.copy() for iu in range(u_segs + 1)]
    solidify_and_apply(cloak, 0.011, offset=1.0, smooth=True)
    objs.append(cloak)

    # Warm brown wool trim border along cloak hem
    bm_tr = bmesh.new()
    loft_tube(bm_tr, [p + Vector((0, 0.010, 0.004)) for p in hem_pts], [0.0075] * len(hem_pts), segs=6)
    objs.append(make_bmesh_obj("MerchantCloakTrim", bm_tr, mat_brown_trim, smooth=True))

    # Heavy Brass Cloak Clasp pinning the V-draped hood cowl snugly at upper chest!
    clasp_z = c_neck.z - 0.095
    clasp_y = _measure_torso_front_y_multi(body_objs, cx_m, clasp_z, half_x=0.05, half_z=0.04) - 0.024
    objs.append(add_faceted_cylinder(
        "MerchantCloakClasp", Vector((cx_m, clasp_y, clasp_z)),
        0.021, 0.019, 0.010, rot_deg(90, 0, 0), mat_brass, segs=12, bevel=0.002, smooth=True,
    ))
    return objs


def _build_merchant_backpack(bones, torso_objs, mat_wicker, mat_wicker_d, mat_leather, mat_brass, mat_crimson, mat_gold_stripe, mat_lantern_glow, mat_iron, spice_mats):
    """
    Build a chunky, richly loaded Woven Wicker & Leather Merchant Backpack mounted cleanly on his back:
    - Twin leather shoulder harness straps wrapping over shoulders & under arms,
    - Woven wicker frame pack with horizontal weave ribs & dark-leather reinforcing straps,
    - Rolled crimson tapestry carpet with gold woven stripes strapped horizontally across the top,
    - Hanging brass travel lantern glowing warmly (#fbbf24, mobile_mat_type=3) from an iron/brass arm on the left side,
    - Plump strapped spice pouches hanging on the sides & lower frame!
    """
    objs = []
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    chest = bones["chest"]["head"]
    cx = 0.5 * (sh_l.x + sh_r.x)
    cz = 0.5 * (sh_l.z + chest.z) + 0.045
    back_y = _measure_torso_back_y_multi(torso_objs, cx, cz, half_x=0.09, half_z=0.10)

    # Pack sits solidly snug right behind his ochre cloak (+Y), tilted slightly back (~5 deg)
    pack_w = 0.300
    pack_d = 0.185
    pack_h = 0.340
    pc = Vector((cx, back_y + pack_d * 0.5 + 0.004, cz + 0.015))
    R = rot_deg(-5.0, 0.0, 0.0).to_3x3()

    def _ppt(lx, ly, lz):
        return pc + R @ Vector((lx, ly, lz))

    # 1. Chunky Woven Wicker Backpack Body + Horizontal Weave Ribs + Leather Lid Flap & Buckles!
    objs.append(add_faceted_box("MerchantPackWickerBody", pc, (pack_w, pack_d, pack_h), R, mat_wicker, bevel=0.024))
    # Horizontal braided wicker weave bands wrapping around the pack for tactile tabletop texture!
    for wi, wz in enumerate((-0.115, -0.058, 0.0, 0.058, 0.115)):
        objs.append(add_faceted_box(
            f"MerchantPackWickerRib_{wi}", _ppt(0.0, 0.0, wz),
            (pack_w + 0.012, pack_d + 0.012, 0.016), R, mat_wicker_d, bevel=0.005,
        ))
    # Dark leather top flap & vertical cinch straps with brass buckles
    objs.append(add_faceted_box(
        "MerchantPackTopFlap", _ppt(0.0, 0.012, pack_h * 0.45),
        (pack_w + 0.018, pack_d + 0.022, 0.058), R, mat_leather, bevel=0.014,
    ))
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        objs.append(add_faceted_box(
            f"MerchantPackStrap_{lbl}", _ppt(sgn * 0.088, pack_d * 0.50 + 0.008, 0.020),
            (0.028, 0.012, pack_h * 0.90), R, mat_leather, bevel=0.003,
        ))
        objs.append(add_faceted_box(
            f"MerchantPackBuckle_{lbl}", _ppt(sgn * 0.088, pack_d * 0.52 + 0.012, -0.045),
            (0.036, 0.010, 0.032), R, mat_brass, bevel=0.003,
        ))
        # Hardwood vertical frame posts peeking cleanly at top/bottom corners of the pack
        objs.append(add_faceted_cylinder(
            f"MerchantPackFramePost_{lbl}", _ppt(sgn * (pack_w * 0.50 + 0.006), -pack_d * 0.36, 0.015),
            0.014, 0.014, pack_h + 0.095, R, mat_wicker_d, segs=8, bevel=0.003, smooth=True,
        ))

    # Twin Leather Shoulder Harness Straps looping cleanly OVER the very top of the ochre hood cowl & cloak shoulders!
    for side_lbl, sh_p, sgn in (("L", sh_l, 1.0), ("R", sh_r, -1.0)):
        sx = sh_p.x * 0.72 + cx * 0.28
        fy_top = _measure_torso_front_y_multi(torso_objs, sx, sh_p.z + 0.010, half_x=0.055, half_z=0.050) - 0.024
        fy_hi = _measure_torso_front_y_multi(torso_objs, sx * 0.94, sh_p.z - 0.065, half_x=0.055, half_z=0.050) - 0.020
        fy_lo = _measure_torso_front_y_multi(torso_objs, sx * 0.88, chest.z - 0.02, half_x=0.055, half_z=0.050) - 0.014
        bm_sh = bmesh.new()
        s_pts = [
            _ppt(sgn * 0.105, -pack_d * 0.45,  pack_h * 0.36),
            Vector((sx, sh_p.y + 0.010, sh_p.z + 0.094)),
            Vector((sx, fy_top,         sh_p.z + 0.024)),
            Vector((sx * 0.94, fy_hi,   sh_p.z - 0.065)),
            Vector((sx * 0.90, fy_lo,   chest.z - 0.045)),
            _ppt(sgn * 0.125, -pack_d * 0.45, -pack_h * 0.32),
        ]
        loft_tube(bm_sh, s_pts, [0.015] * len(s_pts), segs=6, aspect_x=0.38, aspect_y=1.42)
        objs.append(make_bmesh_obj(f"MerchantHarnessStrap_{side_lbl}", bm_sh, mat_leather, smooth=True))

    # 2. Rolled Crimson Tapestry Carpet w/ Gold Woven Border Stripes strapped horizontally across TOP of pack!
    rug_c = _ppt(0.0, 0.008, pack_h * 0.56 + 0.052)
    R_rug = R @ rot_deg(0.0, 90.0, 0.0).to_3x3()
    rug_len = 0.420
    rug_r = 0.062
    objs.append(add_faceted_cylinder("MerchantRolledTapestry", rug_c, rug_r, rug_r, rug_len, R_rug, mat_crimson, segs=16, bevel=0.008, smooth=True))
    # Gold tapestry weave stripes + spiral-rolled end cores!
    for si, sx_o in enumerate((-0.155, -0.095, 0.095, 0.155)):
        objs.append(add_faceted_cylinder(
            f"MerchantTapestryStripe_{si}", rug_c + (R @ Vector((sx_o, 0.0, 0.0))),
            rug_r + 0.003, rug_r + 0.003, 0.022, R_rug, mat_gold_stripe, segs=16, bevel=0.002, smooth=True,
        ))
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        objs.append(add_faceted_cylinder(
            f"MerchantTapestryCore_{lbl}", rug_c + (R @ Vector((sgn * (rug_len * 0.502), 0.0, 0.0))),
            rug_r * 0.55, rug_r * 0.55, 0.008, R_rug, mat_wicker_d, segs=12, bevel=0.001, smooth=True,
        ))
        # Leather cinch straps lashing the rolled tapestry firmly to the top of the wicker pack!
        objs.append(add_faceted_cylinder(
            f"MerchantTapestryCinch_{lbl}", rug_c + (R @ Vector((sgn * 0.110, 0.0, 0.0))),
            rug_r + 0.008, rug_r + 0.008, 0.020, R_rug, mat_leather, segs=16, bevel=0.002, smooth=True,
        ))

    # 3. Hanging Brass Travel Lantern (#fbbf24 glowing amber glass, mobile_mat_type=3) off upper-left pack hook!
    # Curved forged iron/brass lantern arm extending cleanly outward-left & back-left from the pack frame
    hook_root = _ppt(pack_w * 0.50, 0.020, pack_h * 0.42)
    hook_tip = _ppt(pack_w * 0.50 + 0.092, 0.032, pack_h * 0.48)
    bm_hk = bmesh.new()
    loft_tube(bm_hk, [hook_root, hook_root.lerp(hook_tip, 0.55) + Vector((0, 0, 0.032)), hook_tip, hook_tip + Vector((0, 0, -0.018))], [0.007, 0.006, 0.0055, 0.005], segs=6)
    objs.append(make_bmesh_obj("MerchantLanternHook", bm_hk, mat_iron, smooth=True))

    # Hanging lantern dangling vertically straight down under gravity from hook_tip!
    l_top = hook_tip + Vector((0.0, 0.0, -0.028))
    l_c = l_top + Vector((0.0, 0.0, -0.072))
    # Suspension ring
    bm_lr = bmesh.new()
    lr_pts = [l_top + Vector((math.cos(2.0 * math.pi * k / 12) * 0.014, 0.0, math.sin(2.0 * math.pi * k / 12) * 0.014)) for k in range(13)]
    loft_tube(bm_lr, lr_pts, [0.0032] * len(lr_pts), segs=5, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("MerchantLanternRing", bm_lr, mat_brass, smooth=True))
    # Stepped brass lantern roof dome & chimney vent
    objs.append(add_faceted_cylinder("MerchantLanternChimney", l_top + Vector((0, 0, -0.020)), 0.016, 0.012, 0.022, None, mat_brass, segs=8, bevel=0.002, smooth=False))
    objs.append(add_faceted_cylinder("MerchantLanternRoof",    l_top + Vector((0, 0, -0.036)), 0.044, 0.020, 0.022, None, mat_brass, segs=6, bevel=0.002, smooth=False))
    # Warm Glowing Amber-Gold Lantern Core (#fbbf24, mobile_mat_type=3)!
    objs.append(add_faceted_cylinder("MerchantLanternGlow", l_c, 0.033, 0.035, 0.068, None, mat_lantern_glow, segs=6, bevel=0.002, smooth=False))
    # 6 Brass vertical lantern cage mullions + heavy hexagonal brass base plate!
    for ci in range(6):
        ang = 2.0 * math.pi * ci / 6.0
        objs.append(add_faceted_cylinder(
            f"MerchantLanternBar_{ci}", l_c + Vector((math.cos(ang) * 0.038, math.sin(ang) * 0.038, 0.0)),
            0.0038, 0.0038, 0.072, None, mat_brass, segs=5, bevel=0.0005, smooth=False,
        ))
    objs.append(add_faceted_cylinder("MerchantLanternBase", l_c + Vector((0, 0, -0.042)), 0.042, 0.046, 0.018, None, mat_brass, segs=6, bevel=0.002, smooth=False))

    # 4. Strapped Plump Cloth Spice Pouches hanging cleanly on right side & tucked right under the wicker pack!
    pouch_specs = [
        ("SideA", _ppt(-pack_w * 0.50 - 0.036, 0.010, -0.020), 0.046, spice_mats[0]),
        ("SideB", _ppt(-pack_w * 0.50 - 0.032, 0.020, -0.115), 0.042, spice_mats[1]),
        ("BotA",  _ppt( 0.068, pack_d * 0.24, -pack_h * 0.50 - 0.026), 0.042, spice_mats[2]),
    ]
    for plbl, ppos, prad, pmat in pouch_specs:
        objs.append(add_sphere_part(f"MerchantSpicePouch_{plbl}", ppos, prad, pmat, segs=10, rings=8, scale_vec=(0.95, 0.88, 1.12)))
        objs.append(add_faceted_cylinder(f"MerchantSpiceNeck_{plbl}", ppos + Vector((0, 0, prad * 0.95)), prad * 0.42, prad * 0.54, 0.020, None, pmat, segs=8, bevel=0.002, smooth=True))
        objs.append(add_faceted_cylinder(f"MerchantSpiceTie_{plbl}",  ppos + Vector((0, 0, prad * 0.85)), prad * 0.46, prad * 0.46, 0.008, None, mat_leather, segs=8, bevel=0.001, smooth=True))
    return objs


def _build_merchant_oak_staff(hand_R_frame, base_top_z, mat_oak, mat_wrap, mat_iron, mat_brass):
    """
    Build a sturdy gnarled oak walking staff gripped cleanly in hand.R and planted solidly on the stone_turf base!
    """
    objs = []
    grip_c = hand_R_frame["grip_center"]
    butt_pt = Vector((grip_c.x - 0.022, grip_c.y - 0.014, base_top_z + 0.002))
    axis = (grip_c - butt_pt).normalized()
    R = _rot_from_z_axis(axis, Vector((1.0, 0.0, 0.0)))

    # Gnarled organic tapered oak staff spline from base up past shoulder height (with natural traveler's timber bend!)
    total_top = 0.62
    n_pts = 11
    pts = []
    rads = []
    dist_grip = (grip_c - butt_pt).length
    for i in range(n_pts):
        t = i / float(n_pts - 1)
        d = t * (dist_grip + total_top)
        # Keep grip section dead-centered inside hand.R's grip_center!
        grip_w = max(0.0, 1.0 - abs(d - dist_grip) / 0.14)
        gnarl_x = math.sin(t * math.pi * 2.8) * 0.014 * (1.0 - grip_w)
        gnarl_y = math.cos(t * math.pi * 2.2) * 0.012 * (1.0 - grip_w)
        # Subtle shepherd-trader crook bend at the very top
        if t > 0.84:
            ct = (t - 0.84) / 0.16
            gnarl_x -= 0.032 * (ct ** 1.6)
            gnarl_y -= 0.018 * (ct ** 1.6)
        p = butt_pt + axis * d + (R @ Vector((gnarl_x, gnarl_y, 0.0)))
        pts.append(p)
        # Slight thicker knot near top
        r = 0.0175 + 0.0055 * (t ** 1.4) + (0.004 if i == 9 else 0.0)
        rads.append(r)

    bm_st = bmesh.new()
    loft_tube(bm_st, pts, rads, segs=9)
    objs.append(make_bmesh_obj("MerchantGnarledStaff", bm_st, mat_oak, smooth=True))

    # Iron butt ferrule resting cleanly on the stone_turf base
    objs.append(add_faceted_cylinder(
        "MerchantStaffFerrule", butt_pt + axis * 0.032, 0.014, 0.020, 0.068, R, mat_iron, segs=8, bevel=0.002, smooth=False,
    ))
    # Leather wrapped grip right around hand.R
    objs.append(add_faceted_cylinder(
        "MerchantStaffGripWrap", grip_c, 0.021, 0.021, 0.132, R, mat_wrap, segs=10, bevel=0.002, smooth=True,
    ))
    # Brass traveler's collar ring near top of staff + carved oak knob finial!
    objs.append(add_faceted_cylinder(
        "MerchantStaffBrassRing", pts[-2], 0.026, 0.026, 0.016, R, mat_brass, segs=10, bevel=0.002, smooth=True,
    ))
    objs.append(add_sphere_part("MerchantStaffTopKnob", pts[-1], 0.030, mat_oak, segs=10, rings=8, scale_vec=(1.1, 0.95, 1.15)))
    return objs


def _build_merchant_purse_and_balance_scale(hand_L_frame, pel_c, waist_z, belt_rx, belt_ry, mat_brass, mat_gold, mat_leather, mat_leather_d):
    """
    Build the Caravan Merchant's iconic trading tools:
    1. Plump bulging cinched Leather Coin Purse held up cleanly in hand.L (gripped firmly by its drawstring neck
       with gleaming gold coins peeking at the tie!), AND
    2. Gleaming Brass Merchant's Balance Scale held cleanly alongside / suspended right from his hand.L ring
       — wait: holding BOTH in one hand could crowd, so let's hold the **Brass Balance Scale** cleanly up in hand.L
       (iconic silhouette!) AND hang the **Plump Leather Coin Purse** prominently at his front-left hip belt,
       OR hold the plump leather coin purse in hand.L? Let's hold the **Brass Balance Scale** cleanly in hand.L
       (thick tabletop-printable brass beam & twin suspended weighing pans loaded with gold coins!) AND attach a
       chunky plump leather coin purse prominently at his front-left belt so both read super crisply!
    """
    objs = []
    grip_c = hand_L_frame["grip_center"]

    # 1. Handheld Gleaming Brass Balance Scale gripped by its top suspension ring in hand.L!
    # Hang vertically straight down under gravity cleanly clear of his left hip/cloak!
    ring_c = grip_c + Vector((0.008, -0.012, 0.004))
    bm_rg = bmesh.new()
    rg_pts = [ring_c + Vector((math.cos(2.0 * math.pi * k / 14) * 0.018, 0.0, math.sin(2.0 * math.pi * k / 14) * 0.018)) for k in range(15)]
    loft_tube(bm_rg, rg_pts, [0.0040] * len(rg_pts), segs=6, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj("MerchantScaleRing", bm_rg, mat_brass, smooth=True))

    # Central brass pointer stem & balanced horizontal crossbar (angled ~22 deg toward camera so both pans read in Front & 3/4!)
    pivot_c = ring_c + Vector((0.0, 0.0, -0.048))
    beam_rot = rot_deg(0.0, 5.0, -24.0).to_3x3()  # Slight lively 5-deg weighing tilt!
    beam_dir = beam_rot @ Vector((1.0, 0.0, 0.0))
    objs.append(add_faceted_cylinder("MerchantScaleStem", ring_c.lerp(pivot_c, 0.5), 0.0045, 0.0055, 0.056, None, mat_brass, segs=8, bevel=0.001, smooth=True))
    objs.append(add_sphere_part("MerchantScalePivot", pivot_c, 0.010, mat_brass, segs=8, rings=6))
    # Tapered horizontal brass crossbar
    objs.append(add_faceted_box("MerchantScaleBeam", pivot_c, (0.184, 0.009, 0.012), beam_rot, mat_brass, bevel=0.0025))

    # Twin suspended shallow brass weighing pans hanging on 3 sturdy miniature-scale brass rods each!
    for sgn, lbl, has_coins in ((-1.0, "R", True), (1.0, "L", False)):
        hook_p = pivot_c + beam_dir * (sgn * 0.086)
        objs.append(add_sphere_part(f"MerchantScaleEnd_{lbl}", hook_p, 0.007, mat_brass, segs=7, rings=5))
        pan_c = hook_p + Vector((0.0, 0.0, -0.095))
        # Shallow brass dish pan
        objs.append(add_faceted_cylinder(
            f"MerchantScalePan_{lbl}", pan_c, 0.026, 0.038, 0.014, None, mat_brass, segs=14, bevel=0.002, smooth=True,
        ))
        # 3 crisp brass suspension cords connecting hook_p to the rim of the weighing pan!
        for ci in range(3):
            a = 2.0 * math.pi * ci / 3.0 + 0.4
            rim_p = pan_c + Vector((math.cos(a) * 0.034, math.sin(a) * 0.034, 0.006))
            bm_cd = bmesh.new()
            loft_tube(bm_cd, [hook_p, rim_p], [0.0026, 0.0026], segs=5)
            objs.append(make_bmesh_obj(f"MerchantScaleCord_{lbl}_{ci}", bm_cd, mat_brass, smooth=False))
        # Gleaming stack of medieval gold Florins on the heavier weighing pan!
        if has_coins:
            for gi, (gx, gy, gz) in enumerate(((0.0, 0.0, 0.010), (0.011, 0.007, 0.010), (-0.010, 0.008, 0.010), (0.002, -0.006, 0.017))):
                objs.append(add_faceted_cylinder(
                    f"MerchantScaleCoin_{gi}", pan_c + Vector((gx, gy, gz)), 0.0095, 0.0095, 0.005, None, mat_gold, segs=10, bevel=0.001, smooth=True,
                ))
        else:
            # Tiny brass counter-weight cylinder on the opposite pan!
            objs.append(add_faceted_cylinder(
                "MerchantScaleWeight", pan_c + Vector((0.0, 0.0, 0.015)), 0.012, 0.010, 0.018, None, mat_brass, segs=10, bevel=0.002, smooth=True,
            ))

    # 2. Plump Cinched Leather Coin Purse tied prominently at his front-left waist belt!
    pc = Vector((pel_c.x + belt_rx * 0.72 + 0.018, pel_c.y - belt_ry * 0.72 - 0.018, waist_z - 0.070))
    objs.append(add_sphere_part("MerchantCoinPurseBody", pc, 0.048, mat_leather, segs=12, rings=10, scale_vec=(0.94, 0.88, 1.08)))
    neck_p = pc + Vector((-0.004, 0.002, 0.050))
    objs.append(add_faceted_cylinder("MerchantCoinPurseNeck", neck_p, 0.022, 0.018, 0.022, rot_deg(6, 10, 0), mat_leather_d, segs=10, bevel=0.002, smooth=True))
    objs.append(add_faceted_cylinder("MerchantCoinPurseTop",  neck_p + Vector((0, 0, 0.016)), 0.018, 0.028, 0.018, rot_deg(6, 10, 0), mat_leather, segs=10, bevel=0.002, smooth=True))
    objs.append(add_faceted_cylinder("MerchantCoinPurseCord", neck_p, 0.024, 0.024, 0.009, rot_deg(6, 10, 0), mat_brass, segs=10, bevel=0.001, smooth=True))
    objs.append(add_faceted_box("MerchantCoinPurseStrap", neck_p + Vector((-0.006, 0.006, 0.024)), (0.014, 0.014, 0.042), rot_deg(6, 10, 0), mat_leather_d, bevel=0.002))
    return objs


def build_npc_merchant_peddler(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    clear_scene()
    hero = StudioHero(
        archetype="stocky",
        height_mult=0.99,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.22},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials — weathered felt travel hat, warm ochre & brown wool cloak, wicker pack, crimson tapestry, warm lantern (#fbbf24)
    mat_felt       = make_pbr_mat("MerchFeltHat",     "#4e3625", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_ochre      = make_pbr_mat("MerchOchreCloak",  "#a8742a", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_brown_w    = make_pbr_mat("MerchBrownWool",   "#5a3a23", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_tunic      = make_pbr_mat("MerchTunic",       "#694128", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_leather    = make_pbr_mat("MerchLeather",     "#3e2618", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_leather_d  = make_pbr_mat("MerchLeatherD",    "#29180e", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_boot_cuff  = make_pbr_mat("MerchBootCuff",    "#523421", metallic=0.02, roughness=0.78, mobile_mat_type=0)
    mat_sole       = make_pbr_mat("MerchSole",        "#17110d", metallic=0.0,  roughness=0.88, mobile_mat_type=0)
    mat_beard      = make_pbr_mat("MerchBeard",       "#4b3424", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_beard_hi   = make_pbr_mat("MerchBeardGrey",   "#7a6a5e", metallic=0.0,  roughness=0.84, mobile_mat_type=0)
    mat_wicker     = make_pbr_mat("MerchWicker",      "#87643b", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_wicker_d   = make_pbr_mat("MerchWickerDark",  "#634626", metallic=0.0,  roughness=0.86, mobile_mat_type=0)
    mat_crimson    = make_pbr_mat("MerchTapestryRed", "#7d2028", metallic=0.0,  roughness=0.80, mobile_mat_type=0)
    mat_gold_st    = make_pbr_mat("MerchTapestryGld", "#c79434", metallic=0.06, roughness=0.78, mobile_mat_type=0)
    mat_brass      = make_pbr_mat("MerchBrass",       "#c49a3c", metallic=0.84, roughness=0.30, mobile_mat_type=1)
    mat_gold       = make_pbr_mat("MerchGoldCoin",    "#deb244", metallic=0.88, roughness=0.26, mobile_mat_type=1)
    mat_iron       = make_pbr_mat("MerchIron",        "#44484f", metallic=0.78, roughness=0.44, mobile_mat_type=1)
    mat_oak        = make_pbr_mat("MerchOakStaff",    "#543a24", metallic=0.0,  roughness=0.82, mobile_mat_type=0)
    mat_lantern_g  = make_pbr_mat("MerchLanternGlow", "#fbbf24", metallic=0.0,  roughness=0.16, emission_hex="#fbbf24", emission_strength=3.6, mobile_mat_type=3)
    spice_mats = [
        make_pbr_mat("MerchSpiceSaffron", "#b57d2b", metallic=0.0, roughness=0.86, mobile_mat_type=0),
        make_pbr_mat("MerchSpiceClove",   "#6b2b28", metallic=0.0, roughness=0.86, mobile_mat_type=0),
        make_pbr_mat("MerchSpiceSage",    "#4c633b", metallic=0.0, roughness=0.86, mobile_mat_type=0),
    ]

    # 1. Shrewd Weathered Road-Trader Face, Full Beard Underpaint, Russet Travel Tunic & Sturdy Dark Breeches UV Texture
    c_breech  = hex_rgb01("#2d2722")
    c_tunic   = hex_rgb01("#694128")
    c_shirt   = hex_rgb01("#cfc3ab")
    c_skin    = hex_rgb01("#c49070")
    c_skin_hi = hex_rgb01("#d6a382")
    c_skin_sh = hex_rgb01("#906348")
    c_beard   = hex_rgb01("#4b3424")
    c_brow    = hex_rgb01("#372417")
    c_lip     = hex_rgb01("#9b5a4d")

    def paint_merchant(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_breech
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands) & (Z >= 0.85)

        rgb[is_torso | is_arms] = c_tunic
        rgb[is_torso & (Z > 1.36) & (Y < -0.02) & (ax < 0.044)] = c_shirt
        rgb[is_head | is_hands | (is_torso & (Z > 1.42))] = c_skin

        scalp = is_head & ((Zf > 1.605) | (Y > -0.026) | ((ax > 0.060) & (Zf > 1.540)))
        rgb[scalp] = c_beard

        front_h = is_head & (Y < -0.045)
        # Weathered tanned cheekbones & nose bridge
        nose_w = np.exp(-((ax / 0.014) ** 2 + ((Zf - 1.552) / 0.020) ** 2))
        nose_w = np.where(front_h, nose_w * 0.24, 0.0)
        rgb = rgb * (1.0 - nose_w[..., None]) + c_skin_hi * nose_w[..., None]

        # Shrewd slightly lowered weathered brows
        brow_z = 1.586 + 0.006 * np.clip((ax - 0.010) / 0.044, 0.0, 1.0)
        brows = front_h & (ax > 0.010) & (ax < 0.055) & (np.abs(Zf - brow_z) < 0.0050) & (Y < -0.098)
        rgb[brows] = c_brow
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.62 + c_skin_sh * 0.38

        # Rugged full beard underpaint
        beard_top = 1.502 + 0.042 * np.clip((ax - 0.025) / 0.038, 0.0, 1.0)
        beard_w = np.clip((beard_top - Zf) / 0.012, 0.0, 1.0) * np.clip((0.078 - ax) / 0.012, 0.0, 1.0)
        mouth_open = (ax < 0.024) & (Zf > 1.498) & (Zf < 1.512)
        beard_w = np.where(front_h & (Zf > 1.440) & (~mouth_open), beard_w * 0.88, 0.0)
        rgb = rgb * (1.0 - beard_w[..., None]) + c_beard * beard_w[..., None]

        lips = front_h & (ax < 0.024) & (Zf >= 1.500) & (Zf <= 1.508) & (Y < -0.105)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_merchant_peddler", paint_merchant, res=1024, roughness=0.84, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#e6dfd3", iris_hex="#5c452d", pupil_hex="#120e09")

    # 2. Sturdy Cuffed Road Boots
    hero.build_fitted_boots(
        "MerchRoadBoots", mat_leather, top_z=0.34, cuff_flare=0.016,
        sole_mat=mat_sole, trim_mat=mat_boot_cuff, trim_band=0.052,
    )

    # 3. Belted Heavy Russet Wool Travel Tunic (heavily smoothed so it reads as thick padded wool, ZERO bare pec muscles!)
    tunic_obj = hero.extract_shell(
        "MerchWoolTunic",
        lambda rx, ry, rz, fs: (0.84 <= rz <= 1.425) and (fs in (1, 18, 19)),
        mat_tunic, offset=0.018, thickness=0.016, smooth_iters=9,
    )
    # Tailored brown-wool vertical front button placket & 4 brass buttons down the merchant's tunic chest!
    pl_pts = []
    for i in range(6):
        zb = 0.94 + (1.30 - 0.94) * (i / 5.0)
        yb = _measure_shell_front_y(tunic_obj, 0.0, zb * hs)
        if yb is None:
            yb = -0.130 * hs
        pl_pts.append(Vector((0.0, yb - 0.004 * hs, zb * hs)))
    bm_mpl = bmesh.new()
    loft_tube(bm_mpl, pl_pts, [0.013 * hs] * len(pl_pts), segs=6, aspect_x=1.25, aspect_y=0.45)
    hero.attach_rigid_to_bone(make_bmesh_obj("MerchTunicPlacket", bm_mpl, mat_brown_w, smooth=True), "chest")
    for bi, zb in enumerate((1.00, 1.07, 1.14, 1.21)):
        yb = _measure_shell_front_y(tunic_obj, 0.0, zb * hs)
        if yb is None:
            yb = -0.130 * hs
        hero.attach_rigid_to_bone(
            add_sphere_part(f"MerchTunicButton_{bi}", Vector((0.0, yb - 0.010 * hs, zb * hs)), 0.0085 * hs, mat_brass, segs=8, rings=6, scale_vec=(1.0, 0.55, 1.0)),
            "chest",
        )
    hero.extract_shell(
        "MerchTunicSleeves",
        lambda rx, ry, rz, fs: (fs in (FS_UARM_L, FS_UARM_R, FS_FARM_L, FS_FARM_R)) and (rz >= 0.90),
        mat_tunic, offset=0.012, thickness=0.012, smooth_iters=3,
    )
    hero.extract_shell(
        "MerchSleeveCuffs",
        lambda rx, ry, rz, fs: (fs in (FS_FARM_L, FS_FARM_R)) and (0.895 <= rz <= 0.960),
        mat_brown_w, offset=0.017, thickness=0.011, cuff_z_band=(0.93, 0.96), cuff_flare=0.013, smooth_iters=2,
    )

    # 4. Wide-Brimmed Brown Felt Medieval Travel Hat & Rugged Weathered Beard!
    for hbo in _build_merchant_hat_and_beard(hero, hb, hs, dz, mat_felt, mat_leather, mat_brass, mat_beard, mat_beard_hi):
        hero.attach_rigid_to_bone(hbo, "head")

    # 5. POSE: Shrewd Weathered Caravan Peddler!
    #    - hand.R firmly grips gnarled oak walking staff planted cleanly on stone_turf base
    #    - hand.L raised outward-forward holding up gleaming brass balance scale (with coins!) cleanly clear of cloak
    pose_angles = {
        "pelvis": (-2, -4, 0),
        "spine":  ( 2, -2, 0),
        "chest":  ( 2, -2, 0),
        "neck":   ( 0,  5, 0),
        "head":   (-1,  6, 2),
    }
    ik_targets = {
        "leg.L": {"target": ( 0.160 * hs, -0.045 * hs, 0.075 * hs), "pole": ( 0.22 * hs, -0.66 * hs, 0.46 * hs)},
        "leg.R": {"target": (-0.165 * hs,  0.030 * hs, 0.075 * hs), "pole": (-0.22 * hs, -0.64 * hs, 0.46 * hs)},
        "arm.R": {
            "target": (-0.355 * hs, -0.225 * hs, 1.115 * hs),
            "pole":   (-0.480 * hs,  0.140 * hs, 1.020 * hs),
            "hand_euler": (4, 10, -10),
        },
        "arm.L": {
            "target": ( 0.365 * hs, -0.300 * hs, 1.190 * hs),
            "pole":   ( 0.495 * hs,  0.085 * hs, 1.005 * hs),
            "hand_euler": (8, -14, 12),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.028 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": 18.0, "R": -12.0},
    )

    # 6. Recenter XY & seat sturdy road boots firmly on stone_turf base (radius=0.45, seed=89)
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("MerchantPeddler", radius=0.45, height=0.090, style="stone_turf", seed=89)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz_seat)

    # 7. Belted Wool Tunic Skirt + Heavy Leather Travel Belt w/ Brass Buckle!
    waist_z = bones["pelvis"]["tail"].z - 0.012
    pel_c, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    tunic_hem_z = base_top_z + 0.365  # Shows sturdy cuffed road boots cleanly below tunic!
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "MerchRoadBoots" in o.name]
    for to in _build_split_coat_skirt(
        "MerchTunicSkirt", pel_c, waist_z + 0.016, tunic_hem_z,
        max(0.160, w_rx + 0.020), max(0.130, w_ry + 0.018),
        leg_blockers, mat_tunic, mat_trim=mat_brown_w, front_gap_deg=12.0, flare_x=0.068, flare_y=0.072, pleats=8, pleat_amp=0.012,
    ):
        hero.add_post_prop(to)

    belt_rx = max(0.166, w_rx + 0.026)
    belt_ry = max(0.136, w_ry + 0.024)
    pel_fwd = bones["pelvis"]["matrix"].to_3x3() @ Vector((0.0, -1.0, 0.0))
    for bo in _build_post_waist_belt(
        "MerchWaistBelt", Vector((pel_c.x, pel_c.y, waist_z + 0.018)),
        belt_rx, belt_ry, 0.048, mat_leather, pel_fwd,
        buckle_mat=mat_brass, buckle_size=(0.048, 0.016, 0.050), thick=0.014,
    ):
        hero.add_post_prop(bo)

    # 8. Warm Hooded Ochre-and-Brown Wool Travel Cloak!
    cloak_blockers = [o for o in hero.all_objs if o is hero.body or "MerchWoolTunic" in o.name or "MerchTunic" in o.name]
    for cko in _build_merchant_hooded_cloak(bones, cloak_blockers, mat_ochre, mat_brown_w, mat_brass):
        hero.add_post_prop(cko)

    # 9. Chunky Woven Wicker & Leather Merchant Backpack (Rolled Crimson Tapestry, Glowing Brass Lantern, Spice Pouches!)
    pack_torso_objs = [
        o for o in hero.all_objs
        if o is hero.body or "MerchWoolTunic" in o.name or "MerchantOchreCloak" in o.name or "MerchantCloakFoldedHood" in o.name
    ]
    for bpo in _build_merchant_backpack(
        bones, pack_torso_objs,
        mat_wicker, mat_wicker_d, mat_leather, mat_brass, mat_crimson, mat_gold_st, mat_lantern_g, mat_iron, spice_mats,
    ):
        hero.add_post_prop(bpo)

    # 10. Sturdy Gnarled Oak Walking Staff in hand.R planted solidly on the stone_turf base!
    hf_r = _measure_posed_hand_frame(hero, "R")
    for sto in _build_merchant_oak_staff(hf_r, base_top_z, mat_oak, mat_leather_d, mat_iron, mat_brass):
        hero.add_post_prop(sto)

    # 11. Handheld Brass Balance Scale in hand.L + Plump Cinched Leather Coin Purse at front-left waist belt!
    hf_l = _measure_posed_hand_frame(hero, "L")
    for bso in _build_merchant_purse_and_balance_scale(
        hf_l, pel_c, waist_z + 0.018, belt_rx, belt_ry, mat_brass, mat_gold, mat_leather, mat_leather_d,
    ):
        hero.add_post_prop(bso)

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_merchant_peddler", all_objs, models_dir, mobile_dir, audit_dir, mobile_target_tris=9600)


# ===========================================================================
# CLI Entrypoint
# ===========================================================================

BUILDERS = {
    "npc_apothecary":       build_npc_apothecary,
    "npc_bard_troubadour":  build_npc_bard_troubadour,
    "npc_merchant_peddler": build_npc_merchant_peddler,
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
