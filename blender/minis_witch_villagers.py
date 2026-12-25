"""
MONTAILLOU TABLETOP RPG — Dark-Fantasy 14th-Century Miniatures Batch (Round 2 Studio-Collectible Detail, Blender 5.2.1):
  1. enemy_coven_witch   (Black Hearth Coven Witch — weathered ivory-ash face, peeking hair strands, arcane runes, laced leather corset,
                          hanging emerald/violet potion vials & curved athame dagger, ragged hem strips, twine-wrapped horned staff w/ bone charm,
                          multi-ring swirling violet-and-amber hex orb)
  2. npc_villager_man    (Montaillou Pyrenean Shepherd — slouchy folded wool cap, weathered face, layered hair & tapered beard, laced tunic collar,
                          wooden toggle vest buttons, draped homespun shoulder scarf & leather sling satchel, boot cuffs, shepherd's crook w/
                          leather grip & dangling brass sheep-bell)
  3. npc_villager_woman  (Montaillou Townswoman / Herbalist — soft layered cream linen wimple & veil, chemise ruffle neckline, 3D front bodice lacing,
                          deeply pleated sage skirt, gathered linen apron w/ tied herb pouch & tucked wooden spoon/herb-shears, enriched wicker basket
                          w/ scored golden bread loaf, rosemary & purple lavender sprigs, and 2 red apples)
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


# ---------------------------------------------------------------------------
# Local Helpers for Posed Landmarks, Snug Waist Belts & Sculpted Craft Details
# ---------------------------------------------------------------------------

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


def _measure_waist_ellipse(hero, waist_z, half_band=0.035):
    """Measure exact posed torso waist center & horizontal radii (strictly torso face sets 1, 18, 19 — never arms!)."""
    pts = [
        v.co.copy()
        for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & {1, 18, 19}) and abs(v.co.z - waist_z) <= half_band
    ]
    if not pts:
        return Vector((0.0, 0.0, waist_z)), 0.115, 0.095
    min_x = min(p.x for p in pts)
    max_x = max(p.x for p in pts)
    min_y = min(p.y for p in pts)
    max_y = max(p.y for p in pts)
    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)
    rx = 0.5 * (max_x - min_x)
    ry = 0.5 * (max_y - min_y)
    return Vector((cx, cy, waist_z)), rx, ry


def _measure_front_surface_y(hero, x_target, z_target, half_x=0.030, half_z=0.025):
    """Sample exact front-most rest torso vertex Y near (x_target, z_target) for flush lacing/buttons."""
    pts = [
        v.co for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & {1, 18, 19})
        and abs(v.co.x - x_target) <= half_x
        and abs(v.co.z - z_target) <= half_z
        and v.co.y < 0.0
    ]
    if not pts:
        return -0.105 * hero.total_scale
    return min(p.y for p in pts)


def _add_front_crisscross_lacing(name, hero, z_bot, z_top, half_w, offset_y, n_cross, mat_cord, mat_eyelet=None, bone="chest"):
    """Build crisp 3D criss-cross medieval bodice/corset lacing snugly flush against the front torso."""
    hs = hero.total_scale
    bm_lace = bmesh.new()
    objs = []
    zs = [z_bot + (z_top - z_bot) * (i / float(n_cross)) for i in range(n_cross + 1)]
    pts_l = []
    pts_r = []
    for zc in zs:
        yl = _measure_front_surface_y(hero,  half_w * hs, zc * hs) - offset_y * hs
        yr = _measure_front_surface_y(hero, -half_w * hs, zc * hs) - offset_y * hs
        pts_l.append(Vector(( half_w * hs, yl, zc * hs)))
        pts_r.append(Vector((-half_w * hs, yr, zc * hs)))

    for i in range(n_cross):
        # Two diagonal laces crossing cleanly in front
        mid1 = pts_l[i].lerp(pts_r[i + 1], 0.5) + Vector((0.0, -0.004 * hs, 0.0))
        mid2 = pts_r[i].lerp(pts_l[i + 1], 0.5) + Vector((0.0, -0.006 * hs, 0.0))
        loft_tube(bm_lace, [pts_l[i], mid1, pts_r[i + 1]], [0.0036 * hs] * 3, segs=6)
        loft_tube(bm_lace, [pts_r[i], mid2, pts_l[i + 1]], [0.0036 * hs] * 3, segs=6)
        if mat_eyelet is not None:
            for s_lbl, ep in (("L", pts_l[i]), ("R", pts_r[i])):
                eo = add_sphere_part(f"{name}_Eye_{s_lbl}_{i}", ep, 0.0052 * hs, mat_eyelet, segs=8, rings=6)
                hero.attach_rigid_to_bone(eo, bone)

    lace_obj = make_bmesh_obj(name, bm_lace, mat_cord, smooth=True)
    hero.attach_rigid_to_bone(lace_obj, bone)
    objs.append(lace_obj)
    return objs


def _build_post_waist_belt(name, center, rx, ry, height, mat, pel_fwd, buckle_mat=None, buckle_size=(0.042, 0.016, 0.046), thick=0.012):
    """Build a crisp post-pose sculpted leather belt or linen sash wrapped seamlessly around the waist/skirt join!"""
    segs = 32
    bm = bmesh.new()
    rings = []
    for rz_off in (-height * 0.5, 0.0, height * 0.5):
        bulge = 0.0025 if abs(rz_off) < 1e-4 else 0.0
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
        r_front = math.hypot(fwd.x * (rx + thick + 0.005), fwd.y * (ry + thick + 0.005))
        bc = Vector((center.x, center.y, center.z)) + fwd * r_front
        yaw = math.degrees(math.atan2(fwd.x, -fwd.y))
        b_obj = add_faceted_box(
            f"{name}_Buckle",
            bc,
            buckle_size,
            rot_deg(0, 0, yaw),
            buckle_mat,
            bevel=0.003,
        )
        out.append(b_obj)
    return out


def _measure_posed_hand_frame(hero, side="L"):
    me = hero.body.data
    palm_id = FINGER_SETS[side]["palm"]
    palm_pts = []

    idx_k = _measure_body_fs_center(hero, {FINGER_SETS[side]["index"][0]})
    pnk_k = _measure_body_fs_center(hero, {FINGER_SETS[side]["pinky"][0]})
    mid_k = _measure_body_fs_center(hero, {FINGER_SETS[side]["middle"][0]})
    mid_c = _measure_body_fs_center(
        hero,
        {FINGER_SETS[side]["middle"][1], FINGER_SETS[side]["ring"][1]},
    )
    palm_c = _measure_body_fs_center(hero, {palm_id})

    across = (idx_k - pnk_k)
    grip_axis = across.normalized() if across.length > 1e-5 else Vector((0.0, 0.0, 1.0))

    finger_dir = (mid_k - palm_c)
    finger_dir = finger_dir.normalized() if finger_dir.length > 1e-5 else Vector((0.0, -1.0, 0.0))

    n_cand = grip_axis.cross(finger_dir)
    n_cand = n_cand.normalized() if n_cand.length > 1e-5 else Vector((0.0, 0.0, 1.0))
    if (mid_c - palm_c).dot(n_cand) < 0:
        n_cand = -n_cand

    for vi, v in enumerate(me.vertices):
        if palm_id in hero.vert_fs[vi]:
            palm_pts.append(v.co.copy())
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


def _build_torus_ring(name, center, radius, tube_r, rot_mat, mat, segs=32, arc_frac=1.0, wave_amp=0.0, wave_freq=3.0):
    bm = bmesh.new()
    n = max(10, int(round(segs * arc_frac)))
    closed = arc_frac >= 0.995
    pts = []
    rads = []
    for i in range(n + (0 if closed else 1)):
        t = i / float(segs)
        ang = 2.0 * math.pi * t
        zw = math.sin(ang * wave_freq) * wave_amp
        p_loc = Vector((math.cos(ang) * radius, math.sin(ang) * radius, zw))
        pts.append(Vector(center) + (rot_mat @ p_loc))
        if closed:
            rads.append(tube_r)
        else:
            u = i / float(n)
            rads.append(tube_r * (0.25 + 0.75 * math.sin(u * math.pi)))
    if closed:
        pts.append(pts[0].copy())
        rads.append(rads[0])
    loft_tube(bm, pts, rads, segs=8, cap_start=not closed, cap_end=not closed)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def _build_fitted_coven_hood(name, hb, hs, mat):
    """Sleek, close-fitting dark-fantasy pointed medieval cowl hood with gothic brow peak & cloth folds."""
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
        taper_x = 1.0 - (max(0.0, (tv - 0.18) / 0.82) ** 1.65) * 0.78
        taper_z = 1.0 - (max(0.0, (tv - 0.30) / 0.70) ** 1.75) * 0.74
        for iu in range(u_segs + 1):
            tu = (iu / float(u_segs)) * 2.0 - 1.0
            ang = tu * math.radians(146.0)
            ca, sa = math.cos(ang), math.sin(ang)

            rx = hw * 1.15 * taper_x
            rz = (hh * 0.505) * taper_z

            peak_w = max(0.0, ca) ** 3.0
            gothic_peak = 0.023 * hs * peak_w * (1.0 - 0.25 * tv)
            # Subtle organic fabric ripples along hood sides for rich ink-wash crevices
            side_fold = 0.0055 * hs * math.sin(tu * math.pi * 4.0 + tv * 2.2) * (1.0 - 0.5 * tv)

            y_front = hb["min_y"] - (0.040 * max(0.0, ca) ** 1.3 - 0.018 * max(0.0, -ca)) * hs
            y_back = hb["max_y"] + 0.108 * hs
            sy = y_front + (y_back - y_front) * (tv ** 0.92)

            droop_tail = -0.046 * hs * (tv ** 2.3)
            collar_drop = -0.038 * hs * (max(0.0, -ca) ** 1.6) * (1.0 - 0.55 * tv)
            throat_out = 0.016 * hs * (max(0.0, -ca) ** 1.8) * (1.0 - 0.7 * tv)

            px = hc.x + sa * (rx + throat_out + side_fold)
            pz = (hc.z + 0.006 * hs) + ca * rz + gothic_peak + droop_tail + collar_drop
            row.append(bm.verts.new(Vector((px, sy, pz))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    back_row = grid[-1]
    bc = sum((v.co for v in back_row), Vector()) / len(back_row)
    tip_v = bm.verts.new(bc + Vector((0.0, 0.030 * hs, -0.020 * hs)))
    for iu in range(u_segs):
        bm.faces.new((back_row[iu], back_row[iu + 1], tip_v))

    hood = make_bmesh_obj(name, bm, mat, smooth=True)
    solidify_and_apply(hood, 0.010 * hs, offset=1.0, subsurf=1, smooth=True)
    return hood


# ===========================================================================
# 1. ENEMY COVEN WITCH — Black Hearth Coven Witch / Warlock (Round 2 Studio Detail)
# ===========================================================================

def build_enemy_coven_witch(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    hero = StudioHero(
        archetype="female_heroic",
        height_mult=1.00,
        hand_styles={"L": "grip", "R": "open"},
        expression={"brow": 0.6},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials
    mat_black_robe  = make_pbr_mat("WitchBlackRobe",   "#221d21", metallic=0.0, roughness=0.85, mobile_mat_type=0)
    mat_burgundy    = make_pbr_mat("WitchBurgundy",    "#5a1d28", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_burgundy_d  = make_pbr_mat("WitchBurgundyD",   "#3c121a", metallic=0.0, roughness=0.85, mobile_mat_type=0)
    mat_corset      = make_pbr_mat("WitchCorset",      "#261c1a", metallic=0.04, roughness=0.72, mobile_mat_type=0)
    mat_leather     = make_pbr_mat("WitchLeather",     "#30221d", metallic=0.02, roughness=0.74, mobile_mat_type=0)
    mat_bronze      = make_pbr_mat("WitchBronze",      "#866a42", metallic=0.72, roughness=0.38, mobile_mat_type=1)
    mat_iron        = make_pbr_mat("WitchIron",        "#50545c", metallic=0.76, roughness=0.38, mobile_mat_type=1)
    mat_bone        = make_pbr_mat("WitchBone",        "#cfc3a8", metallic=0.0, roughness=0.76, mobile_mat_type=0)
    mat_thornwood   = make_pbr_mat("WitchThornwood",   "#3b2b22", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_twine       = make_pbr_mat("WitchTwine",       "#78644a", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_hair        = make_pbr_mat("WitchHair",        "#1b1518", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_cork        = make_pbr_mat("WitchCork",        "#8c6844", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    # Miniature hanging glass potion vials (emerald green & occult purple!)
    mat_vial_green  = make_pbr_mat(
        "WitchVialGreen", "#38a169", metallic=0.0, roughness=0.18, coat=0.6,
        emission_hex="#2f855a", emission_strength=0.9, mobile_mat_type=3,
    )
    mat_vial_purple = make_pbr_mat(
        "WitchVialPurple", "#9333ea", metallic=0.0, roughness=0.18, coat=0.6,
        emission_hex="#7e22ce", emission_strength=1.0, mobile_mat_type=3,
    )
    # Multi-ring swirling violet-and-amber hex orb materials
    mat_hex_ember   = make_pbr_mat(
        "WitchHexEmber", "#ffb444", metallic=0.0, roughness=0.12,
        emission_hex="#ff9a2e", emission_strength=5.8, mobile_mat_type=3,
    )
    mat_hex_core    = make_pbr_mat(
        "WitchHexCore", "#c060ff", metallic=0.0, roughness=0.14, coat=0.5,
        emission_hex="#c060ff", emission_strength=4.2, mobile_mat_type=3,
    )
    mat_hex_aura    = make_pbr_mat(
        "WitchHexAura", "#9b42e8", metallic=0.0, roughness=0.18,
        emission_hex="#a64dff", emission_strength=2.2, alpha=0.38, mobile_mat_type=4,
    )

    # 1. Weathered eerie ivory-ash face + deeper brow shadow + subtle arcane markings UV texture
    c_robe      = hex_rgb01("#221d21")
    c_robe_sh   = hex_rgb01("#151115")
    c_skin      = hex_rgb01("#b4a296")  # weathered eerie ivory-ash (richer, less chalk-white!)
    c_skin_sh   = hex_rgb01("#756361")  # deep under-hood weathered shadow
    c_socket    = hex_rgb01("#493140")  # smoky kohl eye sockets
    c_rune      = hex_rgb01("#421c2c")  # subtle dark arcane face markings
    c_lip       = hex_rgb01("#4b1c29")  # deep wine-plum lips
    c_brow      = hex_rgb01("#1d1518")
    c_hair      = hex_rgb01("#1b1518")

    def paint_witch(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_robe
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_hands)

        rgb[is_torso & (NY > 0.25)] = c_robe_sh

        front_w = np.clip((-Y + 0.02) / 0.10, 0.0, 1.0)
        neck_v = 1.375 + 0.045 * (1.0 - front_w)
        skin_mask = is_head | is_hands | (is_torso & (Z > neck_v))
        rgb[skin_mask] = c_skin

        scalp = is_head & ((Zf > 1.602) | (Y > -0.048))
        rgb[scalp] = c_hair

        front_h = is_head & (Y < -0.055)
        # Deeper dramatic under-hood brow shadow gradient
        hood_sh_w = np.clip((Zf - 1.568) / 0.034, 0.0, 1.0)
        rgb[front_h] = rgb[front_h] * (1.0 - 0.46 * hood_sh_w[front_h, None]) + c_skin_sh * (0.46 * hood_sh_w[front_h, None])

        # Soft Gaussian smoky eye sockets & dark lash shadow
        sock_w = np.exp(-(((ax - 0.032) / 0.016) ** 2 + ((Zf - 1.574) / 0.012) ** 2))
        sock_w = np.where(front_h & (Y < -0.095), sock_w * 0.58, 0.0)
        rgb = rgb * (1.0 - sock_w[..., None]) + c_socket * sock_w[..., None]
        eyelids = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.098)
        rgb[eyelids] = rgb[eyelids] * 0.28 + c_brow * 0.72

        # Sharp arched dark brows
        brow_z = 1.593 + 0.008 * np.sin(np.clip((ax - 0.011) / 0.042, 0.0, 1.0) * math.pi) - 0.006 * np.clip(1.0 - ax / 0.025, 0.0, 1.0)
        brows = front_h & (ax > 0.011) & (ax < 0.054) & (np.abs(Zf - brow_z) < 0.0040) & (Y < -0.098)
        rgb[brows] = c_brow

        # Subtle occult arcane ritual markings: vertical hairline rune between brows + tiny crescent dots on cheekbones!
        rune_v = front_h & (ax < 0.0028) & (Zf > 1.584) & (Zf < 1.608) & (Y < -0.102)
        rune_bar = front_h & (ax < 0.009) & (np.abs(Zf - 1.596) < 0.0022) & (Y < -0.102)
        cheek_mark = front_h & (np.abs(ax - 0.035) < 0.0032) & (Zf > 1.536) & (Zf < 1.554) & (Y < -0.096)
        rgb[rune_v | rune_bar | cheek_mark] = rgb[rune_v | rune_bar | cheek_mark] * 0.35 + c_rune * 0.65

        # Hollowed cheekbone & jaw shadow
        cheek_sh = front_h & (ax > 0.030) & (Zf > 1.478) & (Zf < 1.545)
        rgb[cheek_sh] = rgb[cheek_sh] * 0.72 + c_skin_sh * 0.28

        # Dark wine-plum ritual lips
        lip_u = np.clip(ax / 0.027, 0.0, 1.0)
        lip_mid = 1.5050
        lip_hi = lip_mid + 0.0065 * np.cos(lip_u * math.pi * 0.5)
        lip_lo = lip_mid - 0.0070 * np.cos(lip_u * math.pi * 0.5)
        lips = front_h & (ax < 0.028) & (Zf >= lip_lo) & (Zf <= lip_hi) & (Y < -0.105)
        rgb[lips] = c_lip

        rgb[is_hands & (NY > 0.15)] = c_skin * 0.84 + c_skin_sh * 0.16
        return rgb

    hero.paint_body_uv_texture("enemy_coven_witch", paint_witch, roughness=0.84, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#d4cdd6", iris_hex="#a855f7", pupil_hex="#14081c")

    # 2. Dark boots tucked under the long tattered robe
    hero.build_fitted_boots(
        "WitchBoots",
        mat_leather,
        top_z=0.25,
        cuff_flare=0.008,
        sole_mat=make_pbr_mat("WitchBootSole", "#141114", metallic=0.0, roughness=0.86, mobile_mat_type=0),
    )

    # 3. Layered charcoal underrobe + sleeves + burgundy cuffs + mantle + LACED DARK-LEATHER CORSET WAIST CINCH!
    hero.extract_shell(
        "WitchUnderTunic",
        lambda rx, ry, rz, fs: (0.86 <= rz <= 1.38) and (fs in (1, 18, 19)),
        mat_black_robe,
        offset=0.008,
        thickness=0.011,
        smooth_iters=3,
    )
    hero.extract_shell(
        "WitchSleeves",
        lambda rx, ry, rz, fs: (fs in (11, 12, 20, 21)) and (rz >= 0.87),
        mat_black_robe,
        offset=0.009,
        thickness=0.011,
        cuff_z_band=(0.87, 0.96),
        cuff_flare=0.015,
        smooth_iters=3,
    )
    hero.extract_shell(
        "WitchSleeveTrim",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.87 <= rz <= 0.93),
        mat_burgundy,
        offset=0.016,
        thickness=0.008,
        cuff_z_band=(0.87, 0.93),
        cuff_flare=0.010,
        smooth_iters=2,
    )
    hero.extract_shell(
        "WitchMantle",
        lambda rx, ry, rz, fs: (
            (1.12 <= rz <= 1.44 and fs in (1, 20, 21) and abs(rx) < 0.225)
            or (0.88 <= rz <= 1.34 and fs in (1, 18, 19) and abs(rx) < 0.088)
        ),
        mat_burgundy,
        offset=0.017,
        thickness=0.012,
        smooth_iters=3,
    )
    # Dark-leather laced corset waist cinch hugging mid-rib to waist cleanly OVER the robes!
    hero.extract_shell(
        "WitchLeatherCorset",
        lambda rx, ry, rz, fs: (0.92 <= rz <= 1.135) and (fs in (1, 18, 19)),
        mat_corset,
        offset=0.023,
        thickness=0.009,
        smooth_iters=3,
    )
    _add_front_crisscross_lacing(
        "WitchCorsetLacing", hero, z_bot=0.955, z_top=1.115, half_w=0.036,
        offset_y=0.033, n_cross=4, mat_cord=mat_twine, mat_eyelet=mat_bronze, bone="spine",
    )

    # Worn bronze occult clasps & bone charm necklace across upper chest
    chest_pts = [
        v.co for vi, v in enumerate(hero.body.data.vertices)
        if 1.18 * hs < v.co.z < 1.33 * hs and abs(v.co.x) < 0.12 * hs and v.co.y < 0.0
    ]
    chest_front_y = min((p.y for p in chest_pts), default=-0.105 * hs)
    for sgn, lbl in ((1.0, "L"), (-1.0, "R")):
        clasp_c = Vector((sgn * 0.072 * hs, chest_front_y - 0.023 * hs, 1.285 * hs))
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(
                f"WitchClasp_{lbl}", clasp_c, 0.018 * hs, 0.016 * hs, 0.010 * hs,
                rot_deg(85, 0, sgn * 18), mat_bronze, segs=8, bevel=0.002 * hs, smooth=False,
            ),
            "chest",
        )
    cord_pts = []
    for k in range(9):
        u = (k / 8.0) * 2.0 - 1.0
        sag = 0.048 * (1.0 - u * u)
        cord_pts.append(Vector((u * 0.072 * hs, chest_front_y - (0.025 + 0.010 * (1.0 - u * u)) * hs, (1.285 - sag) * hs)))
    bm_cord = bmesh.new()
    loft_tube(bm_cord, cord_pts, [0.0042 * hs] * len(cord_pts), segs=6)
    hero.attach_rigid_to_bone(make_bmesh_obj("WitchNeckCord", bm_cord, mat_twine, smooth=True), "chest")
    for ci, u_pos in enumerate((-0.42, 0.0, 0.42)):
        sag = 0.048 * (1.0 - u_pos * u_pos)
        pc = Vector((u_pos * 0.072 * hs, chest_front_y - (0.031 + 0.008 * (1.0 - u_pos * u_pos)) * hs, (1.285 - sag - 0.018) * hs))
        bone_len = (0.036 if ci == 1 else 0.026) * hs
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(
                f"WitchBoneCharm_{ci}", pc, 0.0052 * hs, 0.0022 * hs, bone_len,
                rot_deg(8, u_pos * 18, 0), mat_bone, segs=6, bevel=0.001 * hs, smooth=True,
            ),
            "chest",
        )

    # 4. Sculpted Dark Hair Strands Curving Naturally Along Cheeks Inside the Pointed Burgundy Cowl!
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    hh = hb["height"]
    bm_hs = bmesh.new()
    for sgn in (-1.0, 1.0):
        for li, (x_off, y_off, drop_z, rad_m) in enumerate((
            (0.84, 0.14, 0.125, 0.0105),
            (0.94, 0.26, 0.145, 0.0090),
        )):
            p0 = Vector((sgn * hw * (x_off * 0.80), hb["min_y"] + hd * (0.24 + y_off), hb["eye_z"] + hh * 0.22))
            p1 = Vector((sgn * hw * (x_off * 0.95), hb["min_y"] + hd * (0.18 + y_off), hb["eye_z"] - hh * 0.08))
            p2 = Vector((sgn * hw * (x_off * 0.88), hb["min_y"] + hd * (0.22 + y_off), hb["min_z"] - drop_z * hs * 0.22))
            p3 = Vector((sgn * hw * (x_off * 0.72), hb["min_y"] + hd * (0.34 + y_off), hb["min_z"] - drop_z * hs * 0.50))
            loft_tube(bm_hs, [p0, p1, p2, p3], [rad_m * hs, rad_m * 1.05 * hs, rad_m * 0.72 * hs, rad_m * 0.20 * hs], segs=7, aspect_x=1.2, aspect_y=0.55)
    hero.attach_rigid_to_bone(make_bmesh_obj("WitchHairStrands", bm_hs, mat_hair, smooth=True), "head")

    hero.shrink_head_for_helmet(amount=0.010, include_face=False, hide_eyes=False)
    hood_outer = _build_fitted_coven_hood("WitchHoodOuter", hb, hs, mat_burgundy)
    hero.attach_rigid_to_bone(hood_outer, "head")

    bm_sc = bmesh.new()
    sc_u, sc_v = 20, 7
    sc_grid = []
    for iv in range(sc_v + 1):
        tv = iv / float(sc_v)
        row = []
        z_s = (hb["min_z"] + 0.002 * hs) - (0.092 * hs) * tv
        rx_s = hw * (0.68 + 0.58 * (tv ** 1.2))
        ry_s = hd * (0.64 + 0.34 * (tv ** 1.2))
        for iu in range(sc_u):
            ang = 2.0 * math.pi * iu / sc_u
            ca, sa = math.cos(ang), math.sin(ang)
            fold = 0.003 * hs * math.sin(ang * 7.0) * tv
            dip = -0.014 * hs * max(0.0, -sa) * tv
            tuck = 1.0 - 0.08 * max(0.0, (tv - 0.75) / 0.25)
            row.append(bm_sc.verts.new(Vector((hc.x + ca * (rx_s * tuck + fold), hc.y + sa * (ry_s * tuck + fold) + 0.008 * hs, z_s + dip))))
        sc_grid.append(row)
    for iv in range(sc_v):
        ra, rb = sc_grid[iv], sc_grid[iv + 1]
        for iu in range(sc_u):
            niu = (iu + 1) % sc_u
            bm_sc.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    cowl_scarf = make_bmesh_obj("WitchCowlScarf", bm_sc, mat_burgundy_d, smooth=True)
    solidify_and_apply(cowl_scarf, 0.008 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(cowl_scarf, "neck")

    # 5. Dramatic Coven Casting Pose
    pose_angles = {
        "pelvis":     ( 2, -10, 0),
        "spine":      (-3,  -6, 0),
        "chest":      (-4,  -6, 0),
        "neck":       ( 6,  14, 0),
        "head":       ( 8,  14, 0),
        "clavicle.L": ( 0,   0, 0),
        "clavicle.R": ( 0,   0, 0),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.14 * hs, -0.07 * hs, 0.07 * hs),
            "pole":   ( 0.18 * hs, -0.52 * hs, 0.46 * hs),
        },
        "leg.R": {
            "target": (-0.15 * hs,  0.08 * hs, 0.07 * hs),
            "pole":   (-0.18 * hs, -0.44 * hs, 0.46 * hs),
        },
        "arm.L": {
            "target": ( 0.31 * hs, -0.20 * hs, 0.96 * hs),
            "pole":   ( 0.42 * hs,  0.22 * hs, 1.00 * hs),
            "twist":  -16.0,
            "hand_euler": (0.0, 0.0, 0.0),
        },
        "arm.R": {
            "target": (-0.34 * hs, -0.34 * hs, 1.08 * hs),
            "pole":   (-0.46 * hs,  0.14 * hs, 1.02 * hs),
            "twist":  -22.0,
            "hand_euler": (-24.0, 0.0, 12.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.86,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.03 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -14.0, "R": 68.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("CovenWitch", radius=0.44, height=0.090, style="crypt_bones", seed=41)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 6. Deeply Pleated Tattered Charcoal Under-Skirt + Burgundy Tabard + Ragged Torn Hem Strips!
    waist_z = bones["pelvis"]["tail"].z - 0.012
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    hem_z = base_top_z + 0.048
    skirt_objs = build_medieval_robe_skirt(
        "WitchRobeSkirt",
        w_center,
        waist_z=waist_z,
        hem_z=hem_z,
        top_rx=w_rx + 0.010,
        top_ry=w_ry + 0.010,
        bot_rx=0.256,
        bot_ry=0.236,
        body_objs=[hero.body],
        mat=mat_black_robe,
        trim_mat=mat_burgundy_d,
        pleats=13,
        pleat_amp=0.023,
        hem_tatter=0.055,
        seed=41,
    )
    for so in skirt_objs:
        hero.add_post_prop(so)

    clearance_targets = [hero.body] + skirt_objs
    for pname, out_d, top_hw, bot_hw, drop_len in [
        ("WitchTabardFront", pel_fwd,  0.068, 0.114, waist_z - (base_top_z + 0.105)),
        ("WitchTabardBack",  pel_back, 0.082, 0.135, waist_z - (base_top_z + 0.090)),
    ]:
        u_s, v_s = 12, 12
        bm_t = bmesh.new()
        grid = []
        start_out = math.hypot(out_d.x * (w_rx + 0.016), out_d.y * (w_ry + 0.016))
        for iv in range(v_s + 1):
            tv = iv / float(v_s)
            hw_t = top_hw + (bot_hw - top_hw) * (tv ** 1.1)
            row = []
            for iu in range(u_s + 1):
                tu = (iu / float(u_s)) * 2.0 - 1.0
                tatter = -0.028 * abs(math.sin(tu * 5.2 + 0.6)) * (tv ** 1.8)
                fold = 0.008 * math.sin(tu * math.pi * 2.5) * tv
                out_off = start_out + (0.250 - start_out) * (tv ** 1.12) + 0.012 * (1.0 - tu * tu) + fold
                pt = (
                    Vector((w_center.x, w_center.y, waist_z - drop_len * tv + tatter))
                    + pel_side * (tu * hw_t)
                    + out_d * out_off
                )
                row.append(bm_t.verts.new(pt))
            grid.append(row)
        for iv in range(v_s):
            for iu in range(u_s):
                bm_t.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
        tab_obj = make_bmesh_obj(pname, bm_t, mat_burgundy, smooth=True)
        enforce_body_clearance(tab_obj, clearance_targets, min_gap=0.008, push_bias=out_d, smooth_iters=3, pin_top_z=waist_z - 0.015)
        solidify_and_apply(tab_obj, 0.007, offset=1.0, smooth=True)
        hero.add_post_prop(tab_obj)

    # 4 ragged torn ritual sash/hem strips hanging asymmetrically over the sides of the skirt!
    for si, (ang_deg, drop_f, smat) in enumerate((
        ( 46.0, 0.72, mat_burgundy_d),
        (-48.0, 0.68, mat_burgundy_d),
        ( 78.0, 0.60, mat_black_robe),
        (-82.0, 0.64, mat_black_robe),
    )):
        rad_a = math.radians(ang_deg)
        s_dir = (pel_fwd * math.cos(rad_a) + pel_side * math.sin(rad_a)).normalized()
        t_dir = Vector((-s_dir.y, s_dir.x, 0.0)).normalized()
        s_len = (waist_z - (base_top_z + 0.08)) * drop_f
        r0 = math.hypot(s_dir.x * (w_rx + 0.020), s_dir.y * (w_ry + 0.020))
        bm_rag = bmesh.new()
        r_grid = []
        for iv in range(9):
            tv = iv / 8.0
            hw_r = 0.024 * (1.0 - 0.55 * (tv ** 1.4))
            r_cur = r0 + (0.258 - r0) * (tv ** 1.08)
            sway = 0.014 * math.sin(tv * math.pi * 1.4 + si)
            row = []
            for iu in range(3):
                tu = iu - 1.0
                pt = Vector((w_center.x, w_center.y, waist_z - s_len * tv)) + s_dir * r_cur + t_dir * (tu * hw_r + sway)
                row.append(bm_rag.verts.new(pt))
            r_grid.append(row)
        for iv in range(8):
            for iu in range(2):
                bm_rag.faces.new((r_grid[iv][iu], r_grid[iv][iu + 1], r_grid[iv + 1][iu + 1], r_grid[iv + 1][iu]))
        rag_obj = make_bmesh_obj(f"WitchRaggedStrip_{si}", bm_rag, smat, smooth=True)
        enforce_body_clearance(rag_obj, clearance_targets, min_gap=0.008, push_bias=s_dir, smooth_iters=2, pin_top_z=waist_z - 0.015)
        solidify_and_apply(rag_obj, 0.005, offset=1.0, smooth=True)
        hero.add_post_prop(rag_obj)

    # Crisp post-pose leather waist belt & worn bronze occult buckle
    belt_rx = w_rx + 0.020
    belt_ry = w_ry + 0.020
    for bo in _build_post_waist_belt(
        "WitchBelt", w_center, belt_rx, belt_ry, 0.048,
        mat_leather, pel_fwd, buckle_mat=mat_bronze, buckle_size=(0.044, 0.016, 0.050), thick=0.011,
    ):
        hero.add_post_prop(bo)

    # 2 Miniature Hanging Glass Potion Vials (emerald green & occult purple!) on RIGHT front-hip belt!
    for vi, (ang_deg, v_mat, v_drop, v_tilt) in enumerate((
        (-52.0, mat_vial_green,  0.072,  10.0),
        (-74.0, mat_vial_purple, 0.082, -12.0),
    )):
        rad_a = math.radians(ang_deg)
        v_dir = (pel_fwd * math.cos(rad_a) + pel_side * math.sin(rad_a)).normalized()
        r_v = math.hypot(v_dir.x * (belt_rx + 0.030), v_dir.y * (belt_ry + 0.030))
        vc = Vector((w_center.x, w_center.y, waist_z - v_drop)) + v_dir * r_v
        hero.add_post_prop(add_sphere_part(
            f"WitchVialBody_{vi}", vc, 0.021, v_mat, segs=12, rings=10, scale_vec=(0.95, 0.95, 1.15),
        ))
        hero.add_post_prop(add_faceted_cylinder(
            f"WitchVialNeck_{vi}", vc + Vector((0, 0, 0.026)), 0.008, 0.010, 0.018,
            rot_deg(v_tilt, 0, 0), mat_bronze, segs=8, bevel=0.001, smooth=True,
        ))
        hero.add_post_prop(add_faceted_cylinder(
            f"WitchVialCork_{vi}", vc + Vector((0, 0, 0.039)), 0.007, 0.008, 0.012,
            rot_deg(v_tilt, 0, 0), mat_cork, segs=8, bevel=0.001, smooth=True,
        ))
        hero.add_post_prop(add_faceted_cylinder(
            f"WitchVialStrap_{vi}", vc + Vector((0, 0, 0.055)), 0.005, 0.005, 0.034,
            None, mat_leather, segs=6, bevel=0.0, smooth=True,
        ))

    # Ritual Curved Athame Dagger in Sheath strapped cleanly at LEFT front-hip belt!
    ath_dir = (pel_fwd * math.cos(math.radians(56.0)) + pel_side * math.sin(math.radians(56.0))).normalized()
    r_ath = math.hypot(ath_dir.x * (belt_rx + 0.028), ath_dir.y * (belt_ry + 0.028))
    ath_top = Vector((w_center.x, w_center.y, waist_z - 0.015)) + ath_dir * r_ath
    ath_ax = (pel_fwd * 0.25 + pel_side * 0.18 + Vector((0.0, 0.0, -0.95))).normalized()
    ath_lat = ath_dir
    ath_side = ath_ax.cross(ath_lat).normalized()
    # Curved leather sheath
    sh_pts = []
    sh_rads = []
    for k in range(8):
        t = k / 7.0
        curve = math.sin(t * math.pi * 0.8) * 0.022
        sh_pts.append(ath_top + ath_ax * (t * 0.185) + ath_side * curve)
        sh_rads.append(0.017 * (1.0 - 0.72 * (t ** 1.3)))
    bm_sh = bmesh.new()
    loft_tube(bm_sh, sh_pts, sh_rads, segs=8, aspect_x=0.65, aspect_y=1.25, up_hint=ath_lat)
    hero.add_post_prop(make_bmesh_obj("WitchAthameSheath", bm_sh, mat_leather, smooth=True))
    # Bronze chape tip & throat collar + bone-hilted curved athame pommel peeking out!
    hero.add_post_prop(add_sphere_part("WitchAthameChape", sh_pts[-1], 0.007, mat_bronze, segs=8, rings=6))
    ath_rot = Matrix((ath_lat, ath_side, -ath_ax)).transposed()
    hero.add_post_prop(add_faceted_box(
        "WitchAthameGuard", ath_top - ath_ax * 0.010, (0.016, 0.056, 0.012), ath_rot, mat_bronze, bevel=0.002,
    ))
    hero.add_post_prop(add_faceted_cylinder(
        "WitchAthameHilt", ath_top - ath_ax * 0.045, 0.010, 0.012, 0.068, ath_rot, mat_bone, segs=8, bevel=0.002, smooth=True,
    ))
    hero.add_post_prop(add_sphere_part("WitchAthamePommel", ath_top - ath_ax * 0.084, 0.014, mat_bronze, segs=10, rings=8))

    # Flowing dark burgundy back cloak
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    cloak = build_flowing_cape(
        "WitchCloak",
        sh_l, sh_r, neck_p,
        mat_burgundy_d,
        length=0.98,
        top_w_mult=0.92,
        bot_w=0.68,
        back_sweep=0.22,
        side_sway=0.05,
        folds=8,
        fold_amp=0.030,
        thickness=0.009,
        floor_clear=base_top_z + 0.045,
        shoulder_drape=True,
    )
    enforce_body_clearance(cloak, [hero.body] + skirt_objs, min_gap=0.012, push_bias=Vector((0.0, 1.0, 0.0)), smooth_iters=2)
    hero.add_post_prop(cloak)

    # 7. Twisted Thornwood Ritual Staff + Occult Twine Wraps + Dangling Bone Charm on Horned Crescent!
    hf_l = _measure_posed_hand_frame(hero, "L")
    grip_l = hf_l["grip_center"]
    butt_pt = Vector((grip_l.x + 0.032, grip_l.y - 0.015, base_top_z - 0.003))
    staff_dir = (grip_l - butt_pt).normalized()
    top_pt = grip_l + staff_dir * 0.62

    n_st = 20
    s_pts = []
    s_rads = []
    ref_x = Vector((1.0, 0.0, 0.0))
    ax1 = (ref_x - staff_dir * ref_x.dot(staff_dir)).normalized()
    ax2 = staff_dir.cross(ax1).normalized()
    t_grip = (grip_l - butt_pt).length / max(1e-4, (top_pt - butt_pt).length)

    for i in range(n_st):
        t = i / float(n_st - 1)
        base_p = butt_pt.lerp(top_pt, t)
        grip_damp = min(1.0, abs(t - t_grip) / 0.14)
        wobble1 = math.sin(t * math.pi * 3.8 + 0.4) * 0.014 * grip_damp * (0.4 + 0.8 * t)
        wobble2 = math.cos(t * math.pi * 2.9 - 0.7) * 0.011 * grip_damp * (0.4 + 0.8 * t)
        p = base_p + ax1 * wobble1 + ax2 * wobble2
        r = 0.0145 + 0.0045 * (t ** 1.3) + 0.0022 * math.sin(t * math.pi * 7.0) * grip_damp
        if abs(t - t_grip) < 0.08:
            r = 0.0145
        s_pts.append(p)
        s_rads.append(r)

    bm_staff = bmesh.new()
    loft_tube(bm_staff, s_pts, s_rads, segs=9)
    for idx_b, ang_b, len_b in ((14, 0.7, 0.075), (16, 3.6, 0.068)):
        bp = s_pts[idx_b]
        bdir = (staff_dir * 0.65 + (ax1 * math.cos(ang_b) + ax2 * math.sin(ang_b)) * 0.76).normalized()
        loft_tube(
            bm_staff,
            [bp, bp + bdir * (len_b * 0.55) + ax2 * 0.008, bp + bdir * len_b],
            [0.0085, 0.0052, 0.0018],
            segs=6,
        )
    hero.add_post_prop(make_bmesh_obj("WitchStaffShaft", bm_staff, mat_thornwood, smooth=True))

    # Multi-coil occult twine wraps near top headpiece & just below left hand grip!
    bm_tw = bmesh.new()
    for base_c, coil_h, n_coils, r_c in (
        (s_pts[-2] - staff_dir * 0.025, 0.062, 5, 0.022),
        (grip_l - staff_dir * 0.075, 0.055, 4, 0.017),
    ):
        c_pts = []
        n_steps = n_coils * 12
        for k in range(n_steps + 1):
            u = k / float(n_steps)
            ang = u * n_coils * 2.0 * math.pi
            c_pts.append(base_c + staff_dir * (u * coil_h) + ax1 * (math.cos(ang) * r_c) + ax2 * (math.sin(ang) * r_c))
        loft_tube(bm_tw, c_pts, [0.0042] * len(c_pts), segs=6)
    hero.add_post_prop(make_bmesh_obj("WitchStaffTwineCoils", bm_tw, mat_twine, smooth=True))

    # Horned Crescent / Bone Fetish crowning the staff + tiny dangling bone charm!
    crown_base = s_pts[-1]
    bm_horns = bmesh.new()
    horn_mid_l = None
    for sgn in (-1.0, 1.0):
        h_pts = []
        h_rads = []
        for k in range(11):
            u = k / 10.0
            ang = u * math.radians(125.0)
            hx = sgn * math.sin(ang) * 0.088
            hz = (1.0 - math.cos(ang)) * 0.092 + u * 0.025
            hy = math.sin(u * math.pi) * 0.014
            pt_h = crown_base + ax1 * hx + ax2 * hy + staff_dir * hz
            h_pts.append(pt_h)
            h_rads.append(0.0155 * (1.0 - 0.84 * (u ** 1.15)))
            if sgn > 0 and k == 6:
                horn_mid_l = pt_h.copy()
        loft_tube(bm_horns, h_pts, h_rads, segs=8)
    hero.add_post_prop(make_bmesh_obj("WitchStaffCrescentHorns", bm_horns, mat_bone, smooth=True))

    # Tiny dangling twine & carved bone fetish hanging cleanly off the outer crescent horn!
    if horn_mid_l is not None:
        hang_end = horn_mid_l + Vector((0.006, 0.0, -0.075))
        bm_hc = bmesh.new()
        loft_tube(bm_hc, [horn_mid_l, horn_mid_l.lerp(hang_end, 0.5) + Vector((0.004, 0, 0)), hang_end], [0.0028, 0.0028, 0.0028], segs=5)
        hero.add_post_prop(make_bmesh_obj("WitchStaffCharmCord", bm_hc, mat_twine, smooth=True))
        hero.add_post_prop(add_faceted_cylinder(
            "WitchStaffDangleBone", hang_end + Vector((0, 0, -0.022)),
            0.0065, 0.0025, 0.044, rot_deg(6, -8, 0), mat_bone, segs=6, bevel=0.001, smooth=True,
        ))
        hero.add_post_prop(add_sphere_part("WitchStaffDangleBead", hang_end + Vector((0, 0, 0.004)), 0.0075, mat_bronze, segs=8, rings=6))

    fetish_c = crown_base + staff_dir * 0.072
    hero.add_post_prop(add_sphere_part(
        "WitchStaffSkull", fetish_c, 0.024, mat_bone, segs=10, rings=8, scale_vec=(0.88, 1.05, 1.12),
    ))
    hero.add_post_prop(add_sphere_part(
        "WitchStaffCrystal", crown_base + staff_dir * 0.125, 0.017, mat_hex_ember, segs=8, rings=6, scale_vec=(0.72, 0.72, 1.35),
    ))

    # 8. Richer Multi-Ring Swirling Violet-and-Amber Hex Orb floating cleanly above RIGHT open palm!
    hf_r = _measure_posed_hand_frame(hero, "R")
    orb_offset_dir = (hf_r["palm_normal"] * 0.45 + Vector((-0.12, -0.15, 0.88))).normalized()
    orb_c = hf_r["inner_palm"] + orb_offset_dir * 0.084
    hero.add_post_prop(add_sphere_part("WitchHexEmberCore", orb_c, 0.025, mat_hex_ember, segs=14, rings=10))
    hero.add_post_prop(add_sphere_part("WitchHexCore",      orb_c, 0.041, mat_hex_core,  segs=16, rings=12))
    hero.add_post_prop(add_sphere_part("WitchHexAuraGlow",  orb_c, 0.059, mat_hex_aura,  segs=16, rings=12))
    # 3 intersecting swirling rings (violet + warm amber!) + 4 tiny orbiting sparks
    hero.add_post_prop(_build_torus_ring(
        "WitchHexRingA", orb_c, 0.079, 0.0060, rot_deg(58, 22, 15), mat_hex_aura, segs=28, wave_amp=0.008, wave_freq=3.0,
    ))
    hero.add_post_prop(_build_torus_ring(
        "WitchHexRingB", orb_c, 0.068, 0.0052, rot_deg(-46, 38, -28), mat_hex_core, segs=24, arc_frac=0.76, wave_amp=0.006, wave_freq=2.0,
    ))
    hero.add_post_prop(_build_torus_ring(
        "WitchHexRingAmber", orb_c, 0.058, 0.0046, rot_deg(18, -62, 42), mat_hex_ember, segs=24, arc_frac=0.65, wave_amp=0.005, wave_freq=3.0,
    ))
    for mi, (mx, my, mz, mmat) in enumerate((
        ( 0.062, -0.022,  0.044, mat_hex_ember),
        (-0.058, -0.028, -0.036, mat_hex_core),
        ( 0.024, -0.052, -0.048, mat_hex_ember),
        (-0.032,  0.045,  0.052, mat_hex_core),
    )):
        hero.add_post_prop(add_sphere_part(f"WitchHexMote_{mi}", orb_c + Vector((mx, my, mz)), 0.0075, mmat, segs=8, rings=6))

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("enemy_coven_witch", all_objs, models_dir, mobile_dir, audit_dir)


# ===========================================================================
# 2. NPC VILLAGER MAN — Montaillou Pyrenean Shepherd / Townsman (Round 2 Studio Detail)
# ===========================================================================

def build_npc_villager_man(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    hero = StudioHero(
        archetype="athletic",
        height_mult=0.98,
        hand_styles={"L": "open", "R": "grip"},
        expression={"brow": 0.15},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials
    mat_tunic     = make_pbr_mat("VilManTunic",     "#8c7a62", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_tunic_tr  = make_pbr_mat("VilManTunicTrim", "#6e5d49", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_vest      = make_pbr_mat("VilManVest",      "#4c382a", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_scarf     = make_pbr_mat("VilManScarf",     "#7a5638", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_scarf_tr  = make_pbr_mat("VilManScarfTrim", "#573b26", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_cap       = make_pbr_mat("VilManCap",       "#4e4234", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_cap_rim   = make_pbr_mat("VilManCapRim",    "#3b3126", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_hair      = make_pbr_mat("VilManHair",      "#543d2b", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_leather   = make_pbr_mat("VilManLeather",   "#3c281b", metallic=0.02, roughness=0.76, mobile_mat_type=0)
    mat_pouch     = make_pbr_mat("VilManPouch",     "#5c3d28", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_flask     = make_pbr_mat("VilManFlask",     "#755033", metallic=0.0, roughness=0.78, mobile_mat_type=0)
    mat_toggle    = make_pbr_mat("VilManToggle",    "#7e5a38", metallic=0.0, roughness=0.80, mobile_mat_type=0)
    mat_brass     = make_pbr_mat("VilManBrass",     "#b08a3e", metallic=0.76, roughness=0.36, mobile_mat_type=1)
    mat_bronze    = make_pbr_mat("VilManBronze",    "#876d44", metallic=0.68, roughness=0.42, mobile_mat_type=1)
    mat_crook     = make_pbr_mat("VilManCrook",     "#6b4f34", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_boot      = make_pbr_mat("VilManBoot",      "#433022", metallic=0.0, roughness=0.78, mobile_mat_type=0)
    mat_boot_cuff = make_pbr_mat("VilManBootCuff",  "#553d2b", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_sole      = make_pbr_mat("VilManSole",      "#221912", metallic=0.0, roughness=0.88, mobile_mat_type=0)

    # 1. Warm weathered sun-tanned Pyrenean shepherd face + rugged wool trousers w/ subtle knee patches
    c_tunic     = hex_rgb01("#8c7a62")
    c_trouser   = hex_rgb01("#3e362e")
    c_trouser_d = hex_rgb01("#2d2721")
    c_patch     = hex_rgb01("#524539")
    c_skin      = hex_rgb01("#bf8664")  # warm sun-weathered Pyrenean shepherd tan
    c_skin_sh   = hex_rgb01("#946044")
    c_cheek     = hex_rgb01("#b4674e")  # wind-chapped sun flush
    c_beard     = hex_rgb01("#543d2b")
    c_brow      = hex_rgb01("#422e1f")
    c_lip       = hex_rgb01("#965b4c")

    def paint_villager_man(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_trouser
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_arms = np.isin(FS, [11, 12, 20, 21])
        is_torso = (~is_head) & (~is_hands) & (~is_arms)

        rgb[(Z < 0.88) & (NY > 0.25)] = c_trouser_d
        # Subtle stitched wool knee reinforcement patches on rugged peasant trousers
        knee_patch = (Z > 0.39) & (Z < 0.51) & (Y < -0.01) & (ax > 0.06) & (ax < 0.19)
        rgb[knee_patch] = c_patch

        tunic_m = (is_torso & (Z >= 0.85) & (Z <= 1.40)) | is_arms
        rgb[tunic_m] = c_tunic

        front_w = np.clip((-Y + 0.02) / 0.10, 0.0, 1.0)
        neck_cut = 1.375 + 0.032 * np.clip(ax / 0.085, 0.0, 1.2) + 0.022 * (1.0 - front_w)
        skin_m = is_head | is_hands | (is_torso & (Z > neck_cut))
        rgb[skin_m] = c_skin

        scalp = is_head & ((Zf > 1.610) | ((Y > -0.025) & (Zf > 1.495)))
        rgb[scalp] = c_beard

        front_h = is_head & (Y < -0.055)
        # Warm sun-weathered cheek & nose-bridge tone
        cheek_w = np.exp(-(((ax - 0.038) / 0.020) ** 2 + ((Zf - 1.545) / 0.022) ** 2))
        cheek_w = np.where(front_h, cheek_w * 0.30, 0.0)
        rgb = rgb * (1.0 - cheek_w[..., None]) + c_cheek * cheek_w[..., None]

        brow_z = 1.598 + 0.005 * np.sin(np.clip((ax - 0.012) / 0.044, 0.0, 1.0) * math.pi)
        brows = front_h & (ax > 0.012) & (ax < 0.056) & (np.abs(Zf - brow_z) < 0.0045) & (Y < -0.100)
        rgb[brows] = c_brow
        eyelid_sh = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.100)
        rgb[eyelid_sh] = rgb[eyelid_sh] * 0.70 + c_skin_sh * 0.30

        # Soft textured curved beard & mustache
        cheek_beard_top = 1.500 + 0.042 * np.clip((ax - 0.028) / 0.042, 0.0, 1.0)
        beard_w = np.clip((cheek_beard_top - Zf) / 0.014, 0.0, 1.0) * np.clip((0.078 - ax) / 0.012, 0.0, 1.0)
        mouth_clear = (ax < 0.026) & (Zf > 1.496) & (Zf < 1.515)
        beard_w = np.where(front_h & (Zf > 1.445) & (~mouth_clear), beard_w * 0.80, 0.0)
        must_top = 1.525 - 0.009 * np.clip(ax / 0.036, 0.0, 1.0) ** 1.6
        must_bot = 1.513 - 0.010 * np.clip(ax / 0.036, 0.0, 1.0) ** 1.6
        must_m = front_h & (ax < 0.035) & (Zf >= must_bot) & (Zf <= must_top) & (Y < -0.105)
        beard_w = np.where(must_m, np.maximum(beard_w, 0.85), beard_w)
        rgb = rgb * (1.0 - beard_w[..., None]) + c_beard * beard_w[..., None]

        lips = front_h & (ax < 0.024) & (Zf >= 1.498) & (Zf <= 1.511) & (Y < -0.108)
        rgb[lips] = c_lip
        return rgb

    hero.paint_body_uv_texture("npc_villager_man", paint_villager_man, roughness=0.84, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#edeae4", iris_hex="#4d3522", pupil_hex="#120c08")

    # 2. Weathered Leather Ankle Boots + Folded Top Cuffs & Brass Ankle Straps!
    hero.build_fitted_boots(
        "VilManBoots",
        mat_boot,
        top_z=0.23,
        cuff_flare=0.014,
        sole_mat=mat_sole,
        trim_mat=mat_boot_cuff,
        trim_band=0.042,
    )
    # Subtle leather ankle strap ring around each boot
    hero.extract_shell(
        "VilManBootStraps",
        lambda rx, ry, rz, fs: (0.115 <= rz <= 0.145) and (fs in (13, 14, 15, 16)),
        mat_leather,
        offset=0.012,
        thickness=0.006,
        smooth_iters=2,
    )

    # 3. Homespun Oatmeal Wool Tunic + Folded Collar + Neckline Lacing + Brown Wool Vest w/ Wooden Toggle Buttons!
    hero.extract_shell(
        "VilManTunicTorso",
        lambda rx, ry, rz, fs: (0.85 <= rz <= 1.40) and (fs in (1, 18, 19)),
        mat_tunic,
        offset=0.008,
        thickness=0.011,
        smooth_iters=3,
    )
    hero.extract_shell(
        "VilManTunicSleeves",
        lambda rx, ry, rz, fs: (fs in (11, 12, 20, 21)) and (rz >= 0.89),
        mat_tunic,
        offset=0.008,
        thickness=0.010,
        cuff_z_band=(0.89, 0.96),
        cuff_flare=0.008,
        smooth_iters=3,
    )
    # Rolled sleeve wrist cuffs
    hero.extract_shell(
        "VilManSleeveCuffs",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.89 <= rz <= 0.925),
        mat_tunic_tr,
        offset=0.014,
        thickness=0.007,
        smooth_iters=2,
    )
    # Tailored darker brown wool vest/gilet with clean V-neck opening
    hero.extract_shell(
        "VilManVest",
        lambda rx, ry, rz, fs: (
            (0.91 <= rz <= 1.385)
            and (fs in (1, 18, 19))
            and (abs(rx) < 0.174)
            and not (ry < -0.02 and abs(rx) < 0.055 * max(0.0, (rz - 1.18) / 0.22))
        ),
        mat_vest,
        offset=0.019,
        thickness=0.011,
        smooth_iters=3,
    )
    # Neckline criss-cross leather cord lacing on the exposed oatmeal tunic front slit!
    _add_front_crisscross_lacing(
        "VilManNeckLacing", hero, z_bot=1.225, z_top=1.345, half_w=0.020,
        offset_y=0.020, n_cross=3, mat_cord=mat_leather, mat_eyelet=None, bone="chest",
    )
    # 4 Carved Wooden Toggle Buttons & Leather Loop Fasteners down the front of his brown wool vest!
    for ti, z_t in enumerate((1.16, 1.10, 1.04, 0.985)):
        fy = _measure_front_surface_y(hero, 0.0, z_t * hs) - 0.032 * hs
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(
                f"VilManToggle_{ti}", Vector((0.0, fy, z_t * hs)),
                0.0068 * hs, 0.0058 * hs, 0.032 * hs, rot_deg(0, 90, 0),
                mat_toggle, segs=8, bevel=0.002 * hs, smooth=True,
            ),
            "chest" if z_t >= 1.08 else "spine",
        )
        # Small horizontal leather loop beside toggle
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"VilManToggleLoop_{ti}", Vector((0.018 * hs, fy + 0.003 * hs, z_t * hs)),
                (0.022 * hs, 0.006 * hs, 0.008 * hs), None, mat_leather, bevel=0.001 * hs,
            ),
            "chest" if z_t >= 1.08 else "spine",
        )

    # 4. Draped Weathered Homespun Wool Shoulder Scarf + Cross-Body Leather Sling Strap!
    # Smoothly wrapped wool scarf around neck/collarbone leaving the laced tunic neckline clearly visible!
    bm_sc = bmesh.new()
    sc_segs = 28
    sc_pts = []
    sc_rads = []
    for k in range(sc_segs + 1):
        u = k / float(sc_segs)
        ang = u * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        z_loop = 1.392 * hs - 0.018 * hs * max(0.0, -sa) + 0.005 * hs * math.sin(ang * 3.0)
        rx_l = 0.095 * hs
        ry_l = 0.088 * hs
        sc_pts.append(Vector((ca * rx_l, -0.012 * hs + sa * ry_l, z_loop)))
        sc_rads.append((0.019 + 0.003 * math.sin(ang * 5.0)) * hs)
    loft_tube(bm_sc, sc_pts, sc_rads, segs=8, aspect_x=1.35, aspect_y=0.55, cap_start=False, cap_end=False)
    # Draped scarf tail hanging neatly over his left collarbone/chest (clear of front tunic lacing!)
    fy_top = _measure_front_surface_y(hero, 0.084 * hs, 1.35 * hs) - 0.028 * hs
    fy_mid = _measure_front_surface_y(hero, 0.092 * hs, 1.24 * hs) - 0.032 * hs
    fy_bot = _measure_front_surface_y(hero, 0.090 * hs, 1.13 * hs) - 0.034 * hs
    loft_tube(
        bm_sc,
        [
            Vector((0.074 * hs, fy_top + 0.006 * hs, 1.375 * hs)),
            Vector((0.090 * hs, fy_mid, 1.255 * hs)),
            Vector((0.088 * hs, fy_bot, 1.140 * hs)),
        ],
        [0.021 * hs, 0.024 * hs, 0.026 * hs],
        segs=8, aspect_x=1.45, aspect_y=0.32,
    )
    hero.attach_rigid_to_bone(make_bmesh_obj("VilManShoulderScarf", bm_sc, mat_scarf, smooth=True), "chest")

    # Cross-body worn leather sling strap running from LEFT shoulder diagonally to RIGHT hip!
    strap_pts = []
    for k in range(11):
        u = k / 10.0  # 0 = left shoulder front -> 1 = right hip belt
        sx = (0.115 - 0.275 * u) * hs
        sz = (1.375 - 0.415 * u) * hs
        sy = _measure_front_surface_y(hero, sx, sz) - 0.030 * hs
        strap_pts.append(Vector((sx, sy, sz)))
    bm_st = bmesh.new()
    loft_tube(bm_st, strap_pts, [0.013 * hs] * len(strap_pts), segs=6, aspect_x=1.45, aspect_y=0.32)
    hero.attach_rigid_to_bone(make_bmesh_obj("VilManSlingStrapFront", bm_st, mat_leather, smooth=True), "chest")

    # 5. Layered Cropped Hair + Conformed Tapered Beard + Slouchy Historical Medieval Wool Cap!
    hero.extract_shell(
        "VilManHairSides",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            ((rz - dz) > 1.545 and ry > -0.048)
            or ((rz - dz) > 1.498 and ry > 0.005)
        ),
        mat_hair,
        offset=0.005,
        thickness=0.013,
        smooth_iters=3,
    )
    # Subtle layered hair tufts tucked snugly at temples & nape under the wool cap brim!
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    hh = hb["height"]
    bm_ht = bmesh.new()
    for sgn in (-1.0, 1.0):
        for y_m, z_d in ((-0.10, 0.04), (0.35, 0.07)):
            p0 = Vector((sgn * hw * 0.88, hc.y + hd * y_m, hb["eye_z"] + hh * 0.14))
            p1 = Vector((sgn * hw * 0.94, hc.y + hd * (y_m + 0.08), hb["eye_z"] - hh * z_d))
            p2 = Vector((sgn * hw * 0.90, hc.y + hd * (y_m + 0.12), hb["eye_z"] - hh * (z_d + 0.10)))
            loft_tube(bm_ht, [p0, p1, p2], [0.0085 * hs, 0.0075 * hs, 0.0025 * hs], segs=6, aspect_x=1.2, aspect_y=0.45)
    hero.attach_rigid_to_bone(make_bmesh_obj("VilManHairTufts", bm_ht, mat_hair, smooth=True), "head")

    # Conformed textured close-cropped medieval beard extracted directly from Studio jaw/chin
    hero.extract_shell(
        "VilManBeardSculpt",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            (ry < -0.048)
            and ((rz - dz) >= 1.445)
            and ((rz - dz) <= 1.494 + 0.038 * min(1.0, max(0.0, (abs(rx) - 0.026) / 0.040)))
            and (abs(rx) < 0.072)
        ),
        mat_hair,
        offset=0.0025,
        thickness=0.0085,
        smooth_iters=4,
    )

    # Slouchy historical 14th-century medieval wool cap with diagonal fold crease & soft draped back-left slouch!
    bm_cap = bmesh.new()
    u_s, v_s = 26, 10
    cap_rings = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        ring = []
        rad_prof = 1.06 + 0.11 * math.sin(tv * math.pi * 0.82) - 0.84 * (tv ** 1.95)
        slouch_y = 0.044 * hs * (tv ** 1.35)
        slouch_x = 0.032 * hs * (tv ** 1.45)  # Jaunty historical sideways slouch!
        slouch_z_drop = -0.022 * hs * (tv ** 2.2)
        for iu in range(u_s):
            ang = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(ang), math.sin(ang)
            rim_z = hb["eye_z"] + hh * (0.21 - 0.16 * max(0.0, sa))
            top_z = hb["max_z"] + 0.026 * hs
            fold = 0.006 * hs * math.sin(ang * 4.0 + tv * 3.0) * tv
            px = hc.x + ca * (hw * rad_prof + fold) + slouch_x
            py = hc.y + sa * (hd * rad_prof + fold) + slouch_y
            pz = rim_z + (top_z - rim_z) * (math.sin(tv * math.pi * 0.5) ** 0.78) + slouch_z_drop
            ring.append(bm_cap.verts.new(Vector((px, py, pz))))
        cap_rings.append(ring)
    for iv in range(v_s):
        ra, rb = cap_rings[iv], cap_rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm_cap.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    top_c = sum((v.co for v in cap_rings[-1]), Vector()) / len(cap_rings[-1])
    tip_v = bm_cap.verts.new(top_c + Vector((0.012 * hs, 0.016 * hs, -0.004 * hs)))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_cap.faces.new((cap_rings[-1][iu], cap_rings[-1][niu], tip_v))
    cap_obj = make_bmesh_obj("VilManWoolCap", bm_cap, mat_cap, smooth=True)
    solidify_and_apply(cap_obj, 0.008 * hs, offset=1.0, subsurf=1, smooth=True)
    hero.attach_rigid_to_bone(cap_obj, "head")

    rim_pts = []
    for k in range(u_s + 1):
        ang = 2.0 * math.pi * k / u_s
        ca, sa = math.cos(ang), math.sin(ang)
        rim_z = hb["eye_z"] + hh * (0.22 - 0.16 * max(0.0, sa))
        rim_pts.append(Vector((hc.x + ca * hw * 1.12, hc.y + sa * hd * 1.11, rim_z)))
    bm_cr = bmesh.new()
    loft_tube(bm_cr, rim_pts, [0.012 * hs] * len(rim_pts), segs=8, cap_start=False, cap_end=False)
    hero.attach_rigid_to_bone(make_bmesh_obj("VilManCapBrim", bm_cr, mat_cap_rim, smooth=True), "head")

    # 6. Warm Natural Peasant / Shepherd Stance
    pose_angles = {
        "pelvis":     ( 0,   6, 0),
        "spine":      (-2,   4, 0),
        "chest":      (-2,   4, 0),
        "neck":       ( 2,  -8, 0),
        "head":       ( 2,  -8, 0),
        "clavicle.L": ( 0,   0, 0),
        "clavicle.R": ( 0,   0, 0),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.14 * hs, -0.05 * hs, 0.07 * hs),
            "pole":   ( 0.18 * hs, -0.50 * hs, 0.46 * hs),
        },
        "leg.R": {
            "target": (-0.15 * hs,  0.05 * hs, 0.07 * hs),
            "pole":   (-0.18 * hs, -0.45 * hs, 0.46 * hs),
        },
        "arm.R": {
            "target": (-0.31 * hs, -0.22 * hs, 0.98 * hs),
            "pole":   (-0.42 * hs,  0.22 * hs, 1.02 * hs),
            "twist":   14.0,
            "hand_euler": (0.0, 0.0, 0.0),
        },
        "arm.L": {
            "target": ( 0.30 * hs, -0.22 * hs, 0.94 * hs),
            "pole":   ( 0.40 * hs,  0.20 * hs, 1.00 * hs),
            "twist":  -12.0,
            "hand_euler": (-12.0, 0.0, -8.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.86,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.02 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -42.0, "R": 12.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("VillagerMan", radius=0.44, height=0.090, style="stone_turf", seed=42)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 7. Snug-Waist Mid-Thigh Tunic Skirt + Wide Leather Belt + Purse + Satchel & Flask!
    waist_z = bones["pelvis"]["tail"].z - 0.012
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    knee_z = 0.5 * (bones["shin.L"]["head"].z + bones["shin.R"]["head"].z)
    hem_z = knee_z + 0.080
    tunic_skirt_objs = build_medieval_robe_skirt(
        "VilManTunicSkirt",
        w_center,
        waist_z=waist_z,
        hem_z=hem_z,
        top_rx=w_rx + 0.010,
        top_ry=w_ry + 0.010,
        bot_rx=w_rx + 0.070,
        bot_ry=w_ry + 0.058,
        body_objs=[hero.body],
        mat=mat_tunic,
        trim_mat=mat_tunic_tr,
        pleats=11,
        pleat_amp=0.015,
        hem_tatter=0.0,
        seed=42,
    )
    for so in tunic_skirt_objs:
        hero.add_post_prop(so)

    belt_rx = w_rx + 0.020
    belt_ry = w_ry + 0.020
    for bo in _build_post_waist_belt(
        "VilManBelt", w_center, belt_rx, belt_ry, 0.052,
        mat_leather, pel_fwd, buckle_mat=mat_bronze, buckle_size=(0.044, 0.016, 0.052), thick=0.012,
    ):
        hero.add_post_prop(bo)

    # Leather drawstring purse on LEFT front-hip belt
    pouch_dir = (pel_side * 0.88 + pel_fwd * 0.47).normalized()
    r_pouch = math.hypot(pouch_dir.x * (belt_rx + 0.032), pouch_dir.y * (belt_ry + 0.032))
    pouch_c = Vector((w_center.x, w_center.y, waist_z - 0.068)) + pouch_dir * r_pouch
    hero.add_post_prop(add_sphere_part(
        "VilManPurse", pouch_c, 0.038, mat_pouch, segs=12, rings=10, scale_vec=(0.76, 0.90, 1.15),
    ))
    hero.add_post_prop(add_faceted_cylinder(
        "VilManPurseNeck", pouch_c + Vector((0.0, 0.0, 0.046)),
        0.014, 0.020, 0.036, None, mat_leather, segs=10, bevel=0.002, smooth=True,
    ))

    # Shepherd's flap leather sling satchel + turned wooden flask on RIGHT-BACK hip!
    sat_dir = (-pel_side * 0.80 + pel_back * 0.60).normalized()
    r_sat = math.hypot(sat_dir.x * (belt_rx + 0.036), sat_dir.y * (belt_ry + 0.036))
    sat_c = Vector((w_center.x, w_center.y, waist_z - 0.088)) + sat_dir * r_sat
    sat_yaw = math.degrees(math.atan2(sat_dir.x, -sat_dir.y))
    hero.add_post_prop(add_faceted_box(
        "VilManSatchel", sat_c, (0.095, 0.048, 0.110), rot_deg(6, 0, sat_yaw), mat_pouch, bevel=0.010,
    ))
    hero.add_post_prop(add_faceted_box(
        "VilManSatchelFlap", sat_c + Vector((0, 0, 0.025)) + sat_dir * 0.012,
        (0.098, 0.032, 0.060), rot_deg(12, 0, sat_yaw), mat_leather, bevel=0.006,
    ))
    hero.add_post_prop(add_sphere_part(
        "VilManSatchelClasp", sat_c + Vector((0, 0, -0.006)) + sat_dir * 0.028, 0.009, mat_brass, segs=8, rings=6,
    ))
    # Turned wooden flask tucked right beside the satchel
    flask_dir = (-pel_side * 0.35 + pel_back * 0.94).normalized()
    r_flask = math.hypot(flask_dir.x * (belt_rx + 0.034), flask_dir.y * (belt_ry + 0.034))
    flask_c = Vector((w_center.x, w_center.y, waist_z - 0.072)) + flask_dir * r_flask
    hero.add_post_prop(add_sphere_part(
        "VilManFlask", flask_c, 0.036, mat_flask, segs=12, rings=10, scale_vec=(0.64, 0.95, 1.08),
    ))
    hero.add_post_prop(add_faceted_cylinder(
        "VilManFlaskStopper", flask_c + Vector((0.0, 0.0, 0.044)),
        0.009, 0.012, 0.032, None, mat_leather, segs=8, bevel=0.002, smooth=True,
    ))

    # 8. Wooden Shepherd's Crook + Wrapped Leather Handgrip + Tiny Dangling Brass Sheep-Bell!
    hf_r = _measure_posed_hand_frame(hero, "R")
    grip_r = hf_r["grip_center"]
    butt_pt = Vector((grip_r.x - 0.032, grip_r.y - 0.020, base_top_z - 0.003))
    staff_dir = (grip_r - butt_pt).normalized()
    top_straight = grip_r + staff_dir * 0.56

    ref_x = Vector((1.0, 0.0, 0.0))
    ax1 = (ref_x - staff_dir * ref_x.dot(staff_dir)).normalized()
    ax2 = staff_dir.cross(ax1).normalized()
    hook_plane = (-ax1 * 0.65 - ax2 * 0.76).normalized()
    t_grip = (grip_r - butt_pt).length / max(1e-4, (top_straight - butt_pt).length)

    c_pts = []
    c_rads = []
    n_shaft = 16
    for i in range(n_shaft):
        t = i / float(n_shaft - 1)
        bp = butt_pt.lerp(top_straight, t)
        damp = min(1.0, abs(t - t_grip) / 0.14)
        wob = math.sin(t * math.pi * 2.5) * 0.005 * damp
        c_pts.append(bp + ax1 * wob)
        c_rads.append(0.0145 - 0.0015 * t)

    hook_r = 0.068
    hook_center = top_straight + hook_plane * hook_r
    bell_anchor = None
    for k in range(1, 15):
        ang = (k / 14.0) * math.radians(225.0)
        p_hook = (
            hook_center
            - hook_plane * (math.cos(ang) * hook_r)
            + staff_dir * (math.sin(ang) * hook_r * 1.15)
        )
        c_pts.append(p_hook)
        c_rads.append(0.0130 * (1.0 - 0.28 * (k / 14.0)))
        if k == 10:
            bell_anchor = p_hook.copy()

    bm_crook = bmesh.new()
    loft_tube(bm_crook, c_pts, c_rads, segs=10)
    hero.add_post_prop(make_bmesh_obj("VilManShepherdCrook", bm_crook, mat_crook, smooth=True))

    # Wrapped leather handgrip coil right above & below his right hand!
    bm_lg = bmesh.new()
    g_start = grip_r - staff_dir * 0.068
    n_steps = 48
    g_pts = []
    for k in range(n_steps + 1):
        u = k / float(n_steps)
        ang = u * 5.0 * 2.0 * math.pi
        g_pts.append(g_start + staff_dir * (u * 0.136) + ax1 * (math.cos(ang) * 0.0168) + ax2 * (math.sin(ang) * 0.0168))
    loft_tube(bm_lg, g_pts, [0.0040] * len(g_pts), segs=6)
    hero.add_post_prop(make_bmesh_obj("VilManCrookLeatherGrip", bm_lg, mat_leather, smooth=True))

    # Tiny dangling cast-brass medieval sheep-bell hanging right below the shepherd's crook hook!
    if bell_anchor is not None:
        bell_top = bell_anchor + Vector((0.0, 0.0, -0.042))
        bm_bc = bmesh.new()
        loft_tube(bm_bc, [bell_anchor, bell_anchor.lerp(bell_top, 0.5), bell_top], [0.0032, 0.0032, 0.0032], segs=6)
        hero.add_post_prop(make_bmesh_obj("VilManBellCord", bm_bc, mat_leather, smooth=True))
        hero.add_post_prop(add_faceted_cylinder(
            "VilManSheepBell", bell_top + Vector((0.0, 0.0, -0.024)),
            0.022, 0.012, 0.044, None, mat_brass, segs=10, bevel=0.003, smooth=True,
        ))
        hero.add_post_prop(add_sphere_part(
            "VilManBellClapper", bell_top + Vector((0.0, 0.0, -0.048)), 0.0065, mat_bronze, segs=8, rings=6,
        ))

    ferrule_rot = Matrix((ax1, ax2, staff_dir)).transposed()
    hero.add_post_prop(add_faceted_cylinder(
        "VilManCrookFerrule", butt_pt + staff_dir * 0.022,
        0.0155, 0.0165, 0.044, ferrule_rot, mat_bronze, segs=10, bevel=0.002, smooth=True,
    ))

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_villager_man", all_objs, models_dir, mobile_dir, audit_dir)


# ===========================================================================
# 3. NPC VILLAGER WOMAN — Montaillou Townswoman / Herbalist (Round 2 Studio Detail)
# ===========================================================================

def build_npc_villager_woman(models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR):
    hero = StudioHero(
        archetype="female_heroic",
        height_mult=0.96,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.05},
    )
    hs = hero.total_scale
    dz = hero.z_shift_head
    hb = hero.get_head_bounds()

    # Materials
    mat_bodice    = make_pbr_mat("VilWomBodice",     "#7c4235", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_bodice_d  = make_pbr_mat("VilWomBodiceDark", "#582c23", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_skirt     = make_pbr_mat("VilWomSkirt",      "#4d5943", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_skirt_tr  = make_pbr_mat("VilWomSkirtTrim",  "#37402f", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_wimple    = make_pbr_mat("VilWomWimple",     "#d4c8b4", metallic=0.0, roughness=0.85, mobile_mat_type=0)
    mat_wimple_sh = make_pbr_mat("VilWomWimpleTrim", "#bfb29c", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_apron     = make_pbr_mat("VilWomApron",      "#cfc3ae", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_pouch     = make_pbr_mat("VilWomHerbPouch",  "#5c3d28", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_wood      = make_pbr_mat("VilWomSpoonWood",  "#7c5a38", metallic=0.0, roughness=0.80, mobile_mat_type=0)
    mat_iron      = make_pbr_mat("VilWomShearIron",  "#555a63", metallic=0.76, roughness=0.38, mobile_mat_type=1)
    mat_bronze    = make_pbr_mat("VilWomBronze",     "#8a6f46", metallic=0.68, roughness=0.40, mobile_mat_type=1)
    mat_shoe      = make_pbr_mat("VilWomShoe",       "#3d2b1e", metallic=0.0, roughness=0.80, mobile_mat_type=0)
    mat_sole      = make_pbr_mat("VilWomSole",       "#201711", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_wicker    = make_pbr_mat("VilWomWicker",     "#8b6d46", metallic=0.0, roughness=0.86, mobile_mat_type=0)
    mat_wicker_d  = make_pbr_mat("VilWomWickerD",    "#6e5333", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_herbs     = make_pbr_mat("VilWomHerbs",      "#4d6b38", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_herbs_l   = make_pbr_mat("VilWomHerbsLight", "#658448", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_lavender  = make_pbr_mat("VilWomLavender",   "#7c5295", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_lavender_l = make_pbr_mat("VilWomLavenderL", "#9d72b8", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_bread     = make_pbr_mat("VilWomBread",      "#b88948", metallic=0.0, roughness=0.82, mobile_mat_type=0)
    mat_bread_c   = make_pbr_mat("VilWomBreadCrust", "#8c5f28", metallic=0.0, roughness=0.84, mobile_mat_type=0)
    mat_apple     = make_pbr_mat("VilWomApple",      "#9c2b2c", metallic=0.0, roughness=0.48, coat=0.18, mobile_mat_type=0)

    # 1. Warm gentle painted female face + russet kirtle UV paint
    c_bodice   = hex_rgb01("#7c4235")
    c_bodice_d = hex_rgb01("#582c23")
    c_linen    = hex_rgb01("#d4c8b4")
    c_skirt    = hex_rgb01("#4d5943")
    c_skin     = hex_rgb01("#c89375")
    c_skin_sh  = hex_rgb01("#a16e54")
    c_cheek    = hex_rgb01("#bc6e5f")
    c_brow     = hex_rgb01("#4a3120")
    c_liner    = hex_rgb01("#241510")
    c_lip      = hex_rgb01("#9f514a")

    def paint_villager_woman(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_skirt
        ax = np.abs(X)
        Zf = Z - dz
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_arms = np.isin(FS, [11, 12, 20, 21])
        is_torso = (~is_head) & (~is_hands) & (~is_arms)

        bodice_m = (is_torso & (Z >= 0.88) & (Z <= 1.33)) | is_arms
        rgb[bodice_m] = c_bodice

        lace_m = is_torso & (Z >= 0.94) & (Z <= 1.26) & (Y < -0.02) & (ax < 0.026)
        rgb[lace_m] = c_bodice_d

        front_w = np.clip((-Y + 0.02) / 0.10, 0.0, 1.0)
        shift_z = 1.255 + 0.055 * np.clip(ax / 0.095, 0.0, 1.3) + 0.025 * (1.0 - front_w)
        rgb[is_torso & (Z >= shift_z) & (Z <= 1.44)] = c_linen

        rgb[is_head | is_hands] = c_skin

        scalp = is_head & ((Zf > 1.606) | (Y > -0.056) | (ax > 0.068))
        rgb[scalp] = c_linen

        front_h = is_head & (Y < -0.055) & (ax <= 0.068)
        # Soft rosy cheek warmth using smooth elliptical Gaussian!
        cheek_w = np.exp(-(((ax - 0.036) / 0.019) ** 2 + ((Zf - 1.542) / 0.018) ** 2))
        cheek_w = np.where(front_h & (Y < -0.088), cheek_w * 0.34, 0.0)
        rgb = rgb * (1.0 - cheek_w[..., None]) + c_cheek * cheek_w[..., None]

        eyelash = (
            (np.isin(FS, list(FS_EYELIDS)) & (Y < -0.100) & (Zf > 1.563) & (Zf < 1.590))
            | (front_h & (ax > 0.016) & (ax < 0.046) & (Zf > 1.578) & (Zf < 1.588) & (Y < -0.104))
        )
        rgb[eyelash] = rgb[eyelash] * 0.36 + c_liner * 0.64

        brow_z = 1.595 + 0.008 * np.sin(np.clip((ax - 0.011) / 0.042, 0.0, 1.0) * math.pi)
        brows = front_h & (ax > 0.011) & (ax < 0.053) & (np.abs(Zf - brow_z) < 0.0038) & (Y < -0.098)
        rgb[brows] = c_brow

        lip_u = np.clip(ax / 0.026, 0.0, 1.0)
        lip_mid = 1.5050
        lip_hi = lip_mid + 0.0065 * np.cos(lip_u * math.pi * 0.5)
        lip_lo = lip_mid - 0.0068 * np.cos(lip_u * math.pi * 0.5)
        lips = front_h & (ax < 0.027) & (Zf >= lip_lo) & (Zf <= lip_hi) & (Y < -0.105)
        rgb[lips] = c_lip

        jaw_sh = is_head & (Zf < 1.488) & (Y > -0.095)
        rgb[jaw_sh] = rgb[jaw_sh] * 0.85 + c_skin_sh * 0.15
        return rgb

    hero.paint_body_uv_texture("npc_villager_woman", paint_villager_woman, roughness=0.84, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#f0ede8", iris_hex="#684c2c", pupil_hex="#130d09")

    # 2. Simple Dark Leather Medieval Turnshoes/Ankle Boots
    hero.build_fitted_boots(
        "VilWomBoots",
        mat_shoe,
        top_z=0.20,
        cuff_flare=0.006,
        sole_mat=mat_sole,
    )

    # 3. Terracotta-Russet Kirtle Bodice + White Chemise Ruffle Neckline + 3D Front Corset Lacing!
    hero.extract_shell(
        "VilWomBodice",
        lambda rx, ry, rz, fs: (0.90 <= rz <= 1.32) and (fs in (1, 18, 19)),
        mat_bodice,
        offset=0.008,
        thickness=0.010,
        smooth_iters=3,
    )
    hero.extract_shell(
        "VilWomSleeves",
        lambda rx, ry, rz, fs: (fs in (11, 12, 20, 21)) and (rz >= 0.90),
        mat_bodice,
        offset=0.007,
        thickness=0.009,
        smooth_iters=3,
    )
    hero.extract_shell(
        "VilWomLinenCuffs",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.87 <= rz <= 0.915),
        mat_wimple,
        offset=0.010,
        thickness=0.007,
        smooth_iters=2,
    )
    # 3D Criss-cross Cream Linen Corset Lacing & Bronze Eyelets down her terracotta bodice front!
    _add_front_crisscross_lacing(
        "VilWomBodiceLacing", hero, z_bot=0.985, z_top=1.245, half_w=0.028,
        offset_y=0.020, n_cross=5, mat_cord=mat_wimple, mat_eyelet=mat_bronze, bone="chest",
    )
    # Delicate Gathered Cream Linen Chemise Ruffle Neckline peeking softly around the top bodice rim!
    bm_rf = bmesh.new()
    rf_pts = []
    rf_rads = []
    n_rf = 28
    for k in range(n_rf + 1):
        u = (k / float(n_rf)) * 2.0 - 1.0
        sx = u * 0.114 * hs
        sz = (1.272 + 0.052 * (u * u)) * hs
        sy = _measure_front_surface_y(hero, sx, sz) - 0.016 * hs
        ripple = 0.0030 * hs * math.sin(k * 2.5)
        rf_pts.append(Vector((sx, sy + ripple, sz + 0.0022 * hs * math.cos(k * 2.5))))
        rf_rads.append((0.0072 + 0.0018 * math.sin(k * 2.5)) * hs)
    loft_tube(bm_rf, rf_pts, rf_rads, segs=7, aspect_x=0.80, aspect_y=1.20)
    hero.attach_rigid_to_bone(make_bmesh_obj("VilWomChemiseRuffle", bm_rf, mat_wimple, smooth=True), "chest")

    # 4. Soft Layered 14th-Century Cream Linen Wimple & Veil Headscarf!
    hero.shrink_head_for_helmet(amount=0.005, include_face=False, hide_eyes=False)
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    hh = hb["height"]

    hero.extract_shell(
        "VilWomWimpleCap",
        lambda rx, ry, rz, fs: (
            (fs in FS_HEAD_ALL and (
                ((rz - dz) > 1.605)
                or (ry > -0.068)
                or (abs(rx) > 0.064)
                or ((rz - dz) < 1.468)
            ))
            or (fs == 1 and rz > 1.335 and abs(rx) < 0.135)
        ),
        mat_wimple,
        offset=0.0075,
        thickness=0.010,
        smooth_iters=4,
    )

    # Delicate pleated linen chin-wimple fold creases hugging the throat cleanly!
    bm_wf = bmesh.new()
    for fi, z_off in enumerate((-0.024, -0.052)):
        f_pts = []
        for k in range(15):
            u = (k / 14.0) * 2.0 - 1.0
            ang = u * math.radians(78.0)
            ca, sa = math.cos(ang), math.sin(ang)
            f_pts.append(Vector((
                hc.x + sa * (hw * (0.80 + 0.16 * fi)),
                hc.y - ca * (hd * (0.64 + 0.12 * fi)),
                hb["min_z"] + (z_off - 0.012 * ca) * hs,
            )))
        loft_tube(bm_wf, f_pts, [0.0052 * hs] * len(f_pts), segs=6)
    hero.attach_rigid_to_bone(make_bmesh_obj("VilWomWimpleFolds", bm_wf, mat_wimple_sh, smooth=True), "neck")

    # Draped Cream Linen Headscarf Veil with soft vertical cloth ripples (ZERO shoulder clipping!)
    bm_vl = bmesh.new()
    vl_u, vl_v = 22, 12
    vl_grid = []
    for iv in range(vl_v + 1):
        tv = iv / float(vl_v)
        row = []
        for iu in range(vl_u + 1):
            tu = (iu / float(vl_u)) * 2.0 - 1.0
            ang = tu * math.radians(108.0)
            ca, sa = math.cos(ang), math.sin(ang)

            if tv <= 0.45:
                st = tv / 0.45
                px = hc.x + sa * (hw * (1.09 + 0.10 * st))
                py = (hb["min_y"] + 0.024 * hs) + (hb["max_y"] + 0.032 * hs - (hb["min_y"] + 0.024 * hs)) * st
                pz = (hc.z + 0.007 * hs) + ca * (hh * 0.48) - 0.014 * hs * (st ** 1.5)
            else:
                st = (tv - 0.45) / 0.55
                fold = 0.009 * hs * math.sin(tu * math.pi * 4.5) * st
                px = hc.x + sa * (hw * (1.19 + 0.52 * (st ** 0.9)))
                py = (hb["max_y"] + 0.032 * hs) + 0.074 * hs * (st ** 1.05) - 0.026 * hs * (tu * tu) * (1.0 - 0.45 * st) + fold
                z_start = (hc.z + 0.007 * hs) + ca * (hh * 0.48) - 0.014 * hs
                z_end = (hb["min_z"] - 0.165 * hs) + 0.032 * hs * (tu * tu)
                pz = z_start + (z_end - z_start) * (st ** 1.05)
            row.append(bm_vl.verts.new(Vector((px, py, pz))))
        vl_grid.append(row)
    for iv in range(vl_v):
        for iu in range(vl_u):
            bm_vl.faces.new((vl_grid[iv][iu], vl_grid[iv][iu + 1], vl_grid[iv + 1][iu + 1], vl_grid[iv + 1][iu]))
    veil_obj = make_bmesh_obj("VilWomVeilDrape", bm_vl, mat_wimple, smooth=True)
    solidify_and_apply(veil_obj, 0.0075 * hs, offset=1.0, subsurf=1, smooth=True)
    hero.attach_rigid_to_bone(veil_obj, "head")

    fb_pts = []
    for k in range(15):
        tu = (k / 14.0) * 2.0 - 1.0
        ang = tu * math.radians(96.0)
        ca, sa = math.cos(ang), math.sin(ang)
        fb_pts.append(Vector((
            hc.x + sa * (hw * 1.09),
            hb["min_y"] + 0.021 * hs + (1.0 - ca) * (hd * 0.62),
            (hc.z + 0.007 * hs) + ca * (hh * 0.475),
        )))
    bm_fb = bmesh.new()
    loft_tube(bm_fb, fb_pts, [0.0085 * hs] * len(fb_pts), segs=7)
    hero.attach_rigid_to_bone(make_bmesh_obj("VilWomBrowTrim", bm_fb, mat_wimple_sh, smooth=True), "head")

    # 5. Warm Natural Herbalist / Townswoman Pose
    pose_angles = {
        "pelvis":     ( 0,   4, 0),
        "spine":      (-2,   2, 0),
        "chest":      (-2,   2, 0),
        "neck":       ( 3,  -5, 0),
        "head":       ( 4,  -5, 0),
        "clavicle.L": ( 0,   0, 0),
        "clavicle.R": ( 0,   0, 0),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.11 * hs, -0.04 * hs, 0.07 * hs),
            "pole":   ( 0.14 * hs, -0.48 * hs, 0.46 * hs),
        },
        "leg.R": {
            "target": (-0.12 * hs,  0.04 * hs, 0.07 * hs),
            "pole":   (-0.15 * hs, -0.44 * hs, 0.46 * hs),
        },
        "arm.L": {
            "target": ( 0.165 * hs, -0.285 * hs, 0.945 * hs),
            "pole":   ( 0.34 * hs,   0.06 * hs,  0.96 * hs),
            "twist":  -18.0,
            "hand_euler": (0.0, 0.0, 0.0),
        },
        "arm.R": {
            "target": (-0.165 * hs, -0.280 * hs, 0.940 * hs),
            "pole":   (-0.34 * hs,   0.06 * hs,  0.96 * hs),
            "twist":   18.0,
            "hand_euler": (0.0, 0.0, 0.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.86,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.015 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -18.0, "R": 18.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("VillagerWoman", radius=0.44, height=0.090, style="stone_turf", seed=43)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 6. Deeply Pleated Olive-Sage Skirt + Gathered Cream Apron + Tied Herb Pouch & Wooden Spoon / Herb-Shears!
    waist_z = bones["pelvis"]["tail"].z - 0.010
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    hem_z = base_top_z + 0.052
    skirt_objs = build_medieval_robe_skirt(
        "VilWomSkirt",
        w_center,
        waist_z=waist_z,
        hem_z=hem_z,
        top_rx=w_rx + 0.008,
        top_ry=w_ry + 0.008,
        bot_rx=0.246,
        bot_ry=0.224,
        body_objs=[hero.body],
        mat=mat_skirt,
        trim_mat=mat_skirt_tr,
        pleats=14,
        pleat_amp=0.019,
        hem_tatter=0.0,
        seed=43,
    )
    for so in skirt_objs:
        hero.add_post_prop(so)

    # Gathered cream linen front apron with crisp vertical pleats
    apron_u, apron_v = 20, 13
    apron_bot_z = base_top_z + 0.155
    bm_ap = bmesh.new()
    ap_grid = []
    for iv in range(apron_v + 1):
        tv = iv / float(apron_v)
        rx_a = (w_rx + 0.016) + (0.260 - (w_rx + 0.016)) * (tv ** 1.10)
        ry_a = (w_ry + 0.016) + (0.240 - (w_ry + 0.016)) * (tv ** 1.10)
        row = []
        for iu in range(apron_u + 1):
            tu = (iu / float(apron_u)) * 2.0 - 1.0
            ang = tu * math.radians(66.0)
            fold = math.sin(ang * 13.0) * 0.0075 * (0.35 + 0.65 * tv)
            dir_r = pel_fwd * math.cos(ang) + pel_side * math.sin(ang)
            r_eff = math.hypot(math.sin(ang) * rx_a, math.cos(ang) * ry_a) + fold
            corner_lift = 0.022 * (tu * tu) * (tv ** 1.6)
            pt = Vector((w_center.x, w_center.y, waist_z + (apron_bot_z - waist_z) * tv + corner_lift)) + dir_r * r_eff
            row.append(bm_ap.verts.new(pt))
        ap_grid.append(row)
    for iv in range(apron_v):
        for iu in range(apron_u):
            bm_ap.faces.new((ap_grid[iv][iu], ap_grid[iv][iu + 1], ap_grid[iv + 1][iu + 1], ap_grid[iv + 1][iu]))
    apron_obj = make_bmesh_obj("VilWomApron", bm_ap, mat_apron, smooth=True)
    enforce_body_clearance(apron_obj, [hero.body] + skirt_objs, min_gap=0.006, push_bias=pel_fwd, smooth_iters=3, pin_top_z=waist_z - 0.012)
    solidify_and_apply(apron_obj, 0.0045, offset=1.0, smooth=True)
    hero.add_post_prop(apron_obj)

    sash_rx = w_rx + 0.015
    sash_ry = w_ry + 0.015
    for so in _build_post_waist_belt(
        "VilWomApronSash", w_center, sash_rx, sash_ry, 0.042,
        mat_apron, pel_fwd, buckle_mat=None, thick=0.009,
    ):
        hero.add_post_prop(so)

    # Tied Leather Herb Pouch on LEFT hip waistband (clear of arms/basket!)
    hp_dir = (pel_side * 0.94 - pel_fwd * 0.34).normalized()
    r_hp = math.hypot(hp_dir.x * (sash_rx + 0.032), hp_dir.y * (sash_ry + 0.032))
    hp_c = Vector((w_center.x, w_center.y, waist_z - 0.068)) + hp_dir * r_hp
    hero.add_post_prop(add_sphere_part(
        "VilWomHerbPouch", hp_c, 0.034, mat_pouch, segs=12, rings=10, scale_vec=(0.76, 0.88, 1.15),
    ))
    hero.add_post_prop(add_faceted_cylinder(
        "VilWomHerbPouchNeck", hp_c + Vector((0, 0, 0.042)), 0.012, 0.017, 0.032, None, mat_wimple_sh, segs=8, bevel=0.002, smooth=True,
    ))

    # Tucked Wooden Herbalist Spoon + Tiny Wrought-Iron Herb-Shears on RIGHT hip waistband!
    sp_dir = (-pel_side * 0.92 - pel_fwd * 0.38).normalized()
    r_sp = math.hypot(sp_dir.x * (sash_rx + 0.025), sp_dir.y * (sash_ry + 0.025))
    sp_c = Vector((w_center.x, w_center.y, waist_z - 0.025)) + sp_dir * r_sp
    hero.add_post_prop(add_faceted_cylinder(
        "VilWomSpoonHandle", sp_c + Vector((0, 0, -0.022)), 0.0055, 0.0045, 0.135,
        rot_deg(12, 10, 0), mat_wood, segs=8, bevel=0.001, smooth=True,
    ))
    hero.add_post_prop(add_sphere_part(
        "VilWomSpoonBowl", sp_c + Vector((0.005, 0.004, 0.052)), 0.019, mat_wood, segs=10, rings=8, scale_vec=(0.55, 0.95, 1.35),
    ))
    # Tiny medieval U-spring iron herb-shears tucked right beside the wooden spoon!
    sh_c = sp_c + pel_back * 0.032 + Vector((0, 0, -0.042))
    bm_sh = bmesh.new()
    loft_tube(
        bm_sh,
        [
            sh_c + Vector((0, -0.008, -0.058)),
            sh_c + Vector((0, -0.011,  0.024)),
            sh_c + Vector((0,  0.000,  0.048)),
            sh_c + Vector((0,  0.011,  0.024)),
            sh_c + Vector((0,  0.008, -0.058)),
        ],
        [0.0028, 0.0045, 0.0052, 0.0045, 0.0028],
        segs=6,
    )
    hero.add_post_prop(make_bmesh_obj("VilWomHerbShears", bm_sh, mat_iron, smooth=True))

    # Back linen apron bow & ribbons
    r_back = math.hypot(pel_back.x * (sash_rx + 0.020), pel_back.y * (sash_ry + 0.020))
    bow_c = Vector((w_center.x, w_center.y, waist_z - 0.004)) + pel_back * r_back
    hero.add_post_prop(add_sphere_part("VilWomApronKnot", bow_c, 0.019, mat_apron, segs=10, rings=8))
    for sgn, lbl in ((-1.0, "L"), (1.0, "R")):
        hero.add_post_prop(add_sphere_part(
            f"VilWomApronBow_{lbl}",
            bow_c + pel_side * (sgn * 0.028) + pel_back * 0.008,
            0.021, mat_apron, segs=10, rings=8, scale_vec=(1.35, 0.60, 0.78),
        ))
        bm_rb = bmesh.new()
        r_pts = [
            bow_c + pel_side * (sgn * 0.010),
            bow_c + pel_side * (sgn * 0.032) + pel_back * 0.034 + Vector((0, 0, -0.072)),
            bow_c + pel_side * (sgn * 0.044) + pel_back * 0.068 + Vector((0, 0, -0.172)),
        ]
        loft_tube(bm_rb, r_pts, [0.009, 0.011, 0.013], segs=6, aspect_x=1.4, aspect_y=0.35)
        hero.add_post_prop(make_bmesh_obj(f"VilWomApronRibbon_{lbl}", bm_rb, mat_apron, smooth=True))

    # 7. Enriched Woven Wicker Basket (braided rim, scored bread loaf, rosemary & lavender sprigs, 2 red apples!)
    hf_l = _measure_posed_hand_frame(hero, "L")
    hf_r = _measure_posed_hand_frame(hero, "R")
    gl = hf_l["grip_center"]
    gr = hf_r["grip_center"]
    span_vec = gl - gr
    span_w = span_vec.length
    mid_hands = (gl + gr) * 0.5
    bx_axis = Vector((span_vec.x, span_vec.y, 0.0)).normalized()
    by_axis = Vector((-bx_axis.y, bx_axis.x, 0.0)).normalized()
    if by_axis.y > 0:
        by_axis = -by_axis
    bz_axis = Vector((0.0, 0.0, 1.0))

    b_rx = max(0.115, min(0.155, span_w * 0.49))
    b_ry = 0.095
    b_h  = 0.132
    b_rim_z = mid_hands.z + 0.010
    b_bot_z = b_rim_z - b_h
    b_center_xy = Vector((mid_hands.x, mid_hands.y, 0.0)) + by_axis * 0.012

    bm_bk = bmesh.new()
    bk_segs = 28
    bk_v = 11
    bk_rings = []
    for iv in range(bk_v + 1):
        tv = iv / float(bk_v)
        sc_r = 0.72 + 0.28 * (tv ** 0.75)
        weave_rib = 0.0046 * math.sin(tv * math.pi * 11.0)
        z_cur = b_bot_z + b_h * tv
        ring = []
        for k in range(bk_segs):
            ang = 2.0 * math.pi * k / bk_segs
            ca, sa = math.cos(ang), math.sin(ang)
            vert_rib = 0.0022 * math.cos(ang * 14.0)
            pt = (
                Vector((b_center_xy.x, b_center_xy.y, z_cur))
                + bx_axis * (ca * (b_rx * sc_r + weave_rib + vert_rib))
                + by_axis * (sa * (b_ry * sc_r + weave_rib + vert_rib))
            )
            ring.append(bm_bk.verts.new(pt))
        bk_rings.append(ring)
    for iv in range(bk_v):
        ra, rb = bk_rings[iv], bk_rings[iv + 1]
        for k in range(bk_segs):
            nk = (k + 1) % bk_segs
            bm_bk.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bk.faces.new(list(reversed(bk_rings[0])))
    in_top = [
        bm_bk.verts.new(
            Vector((b_center_xy.x, b_center_xy.y, b_rim_z - 0.006))
            + bx_axis * (math.cos(2.0 * math.pi * k / bk_segs) * (b_rx - 0.014))
            + by_axis * (math.sin(2.0 * math.pi * k / bk_segs) * (b_ry - 0.014))
        )
        for k in range(bk_segs)
    ]
    in_bot = [
        bm_bk.verts.new(
            Vector((b_center_xy.x, b_center_xy.y, b_rim_z - 0.055))
            + bx_axis * (math.cos(2.0 * math.pi * k / bk_segs) * (b_rx * 0.78))
            + by_axis * (math.sin(2.0 * math.pi * k / bk_segs) * (b_ry * 0.78))
        )
        for k in range(bk_segs)
    ]
    for k in range(bk_segs):
        nk = (k + 1) % bk_segs
        bm_bk.faces.new((bk_rings[-1][k], bk_rings[-1][nk], in_top[nk], in_top[k]))
        bm_bk.faces.new((in_top[k], in_top[nk], in_bot[nk], in_bot[k]))
    bm_bk.faces.new(in_bot)
    hero.add_post_prop(make_bmesh_obj("VilWomBasketBody", bm_bk, mat_wicker, smooth=True))

    # Braided double-strand wicker rim (twisted wave!)
    bm_rim = bmesh.new()
    for phase in (0.0, math.pi):
        rim_pts = []
        for k in range(49):
            ang = 2.0 * math.pi * k / 48.0
            twist = 0.0045 * math.sin(ang * 16.0 + phase)
            twist_z = 0.0045 * math.cos(ang * 16.0 + phase)
            rim_pts.append(
                Vector((b_center_xy.x, b_center_xy.y, b_rim_z + twist_z))
                + bx_axis * (math.cos(ang) * (b_rx + 0.005 + twist))
                + by_axis * (math.sin(ang) * (b_ry + 0.005 + twist))
            )
        loft_tube(bm_rim, rim_pts, [0.0095] * len(rim_pts), segs=6, cap_start=False, cap_end=False)
    hero.add_post_prop(make_bmesh_obj("VilWomBasketRim", bm_rim, mat_wicker_d, smooth=True))

    band_pts = []
    for k in range(bk_segs + 1):
        ang = 2.0 * math.pi * k / bk_segs
        band_pts.append(
            Vector((b_center_xy.x, b_center_xy.y, b_bot_z + b_h * 0.52))
            + bx_axis * (math.cos(ang) * (b_rx * 0.90 + 0.004))
            + by_axis * (math.sin(ang) * (b_ry * 0.90 + 0.004))
        )
    bm_band = bmesh.new()
    loft_tube(bm_band, band_pts, [0.0085] * len(band_pts), segs=6, cap_start=False, cap_end=False)
    hero.add_post_prop(make_bmesh_obj("VilWomBasketBand", bm_band, mat_wicker_d, smooth=True))

    h_pts = []
    for k in range(17):
        u = k / 16.0
        ang = u * math.pi
        px = -math.cos(ang) * (b_rx + 0.003)
        pz = math.sin(ang) * 0.122
        py = math.sin(ang) * 0.014
        h_pts.append(
            Vector((b_center_xy.x, b_center_xy.y, b_rim_z))
            + bx_axis * px + by_axis * py + bz_axis * pz
        )
    bm_hdl = bmesh.new()
    loft_tube(bm_hdl, h_pts, [0.0105] * len(h_pts), segs=8)
    hero.add_post_prop(make_bmesh_obj("VilWomBasketHandle", bm_hdl, mat_wicker_d, smooth=True))

    # Scored Golden Medieval Peasant Bread Loaf!
    bread_c = Vector((b_center_xy.x, b_center_xy.y, b_rim_z + 0.014)) - bx_axis * (b_rx * 0.30) - by_axis * 0.008
    hero.add_post_prop(add_sphere_part(
        "VilWomBreadLoaf", bread_c, 0.054, mat_bread, segs=14, rings=10,
        scale_vec=(1.15, 0.90, 0.72), rot_mat=rot_deg(8, -12, 18),
    ))
    # 3 crisp diagonal baker's score ridges across the bread top!
    for si, off_x in enumerate((-0.022, 0.0, 0.022)):
        sc_c = bread_c + bx_axis * off_x + Vector((0, 0, 0.036))
        hero.add_post_prop(add_faceted_box(
            f"VilWomBreadScore_{si}", sc_c, (0.008, 0.056, 0.007), rot_deg(6, -12, 34), mat_bread_c, bevel=0.002,
        ))

    # 2 Plump Small Red Medieval Apples nestled right in front/center of the basket!
    for ai, (ax_o, ay_o, az_o, ar) in enumerate((
        ( 0.008, 0.038, 0.022, 0.026),
        (-0.042, 0.044, 0.020, 0.024),
    )):
        ac = Vector((b_center_xy.x, b_center_xy.y, b_rim_z + az_o)) + bx_axis * ax_o + by_axis * ay_o
        hero.add_post_prop(add_sphere_part(
            f"VilWomApple_{ai}", ac, ar, mat_apple, segs=12, rings=10, scale_vec=(1.04, 1.04, 0.92),
        ))
        hero.add_post_prop(add_faceted_cylinder(
            f"VilWomAppleStem_{ai}", ac + Vector((0, 0, ar * 0.98)), 0.0022, 0.0028, 0.016,
            rot_deg(14, -10 * (1 if ai == 0 else -1), 0), mat_wood, segs=5, bevel=0.0, smooth=True,
        ))

    # Lush Leafy Rosemary/Sage Herb Bundles + Purple Montaillou Lavender Flower Sprigs!
    rng_h = random.Random(43)
    herb_root = Vector((b_center_xy.x, b_center_xy.y, b_rim_z - 0.008)) + bx_axis * (b_rx * 0.34)
    for bi, hmat in enumerate((mat_herbs, mat_herbs_l)):
        bm_hb = bmesh.new()
        for leaf in range(9):
            ang = (2.0 * math.pi * leaf / 9.0) + bi * 0.35 + rng_h.uniform(-0.2, 0.2)
            rad_d = bx_axis * math.cos(ang) + by_axis * math.sin(ang)
            side_d = bz_axis.cross(rad_d).normalized()
            l_len = rng_h.uniform(0.055, 0.095)
            l_w = rng_h.uniform(0.016, 0.024)
            up_h = rng_h.uniform(0.042, 0.075)
            p0 = herb_root + rad_d * 0.012
            p1 = herb_root + rad_d * (l_len * 0.45) + side_d * l_w + bz_axis * (up_h * 0.65)
            p2 = herb_root + rad_d * l_len + bz_axis * up_h
            p3 = herb_root + rad_d * (l_len * 0.45) - side_d * l_w + bz_axis * (up_h * 0.65)
            bm_hb.faces.new((bm_hb.verts.new(p0), bm_hb.verts.new(p1), bm_hb.verts.new(p2), bm_hb.verts.new(p3)))
        herb_obj = make_bmesh_obj(f"VilWomHerbs_{bi}", bm_hb, hmat, smooth=False)
        solidify_and_apply(herb_obj, 0.0045, offset=0.0, smooth=False)
        hero.add_post_prop(herb_obj)

    # 5 Purple Lavender Flower Spikes rising gracefully from the herb bundle!
    for li, (ang_l, tilt_l, h_l) in enumerate((
        ( 0.25, 0.32, 0.095),
        ( 0.95, 0.38, 0.105),
        (-0.45, 0.35, 0.092),
        ( 1.85, 0.30, 0.088),
        (-1.25, 0.36, 0.098),
    )):
        s_dir = (bx_axis * math.cos(ang_l) * tilt_l + by_axis * math.sin(ang_l) * tilt_l + bz_axis).normalized()
        p_bot = herb_root + Vector((0, 0, 0.010))
        p_top = p_bot + s_dir * h_l
        bm_ls = bmesh.new()
        loft_tube(bm_ls, [p_bot, p_bot.lerp(p_top, 0.6), p_top], [0.0032, 0.0028, 0.0022], segs=5)
        hero.add_post_prop(make_bmesh_obj(f"VilWomLavStem_{li}", bm_ls, mat_herbs, smooth=True))
        # Clustered purple lavender flower buds along the upper third of the spike
        lmat = mat_lavender if (li % 2 == 0) else mat_lavender_l
        for bi_f, tf in enumerate((0.68, 0.80, 0.92, 1.02)):
            bud_p = p_bot + s_dir * (h_l * tf)
            hero.add_post_prop(add_sphere_part(
                f"VilWomLavBud_{li}_{bi_f}", bud_p, 0.0085 * (1.15 - 0.30 * (bi_f / 3.0)), lmat, segs=7, rings=5,
            ))

    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("npc_villager_woman", all_objs, models_dir, mobile_dir, audit_dir)


# ===========================================================================
# Entry Point
# ===========================================================================

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        extra_args = sys.argv[sys.argv.index("--") + 1:]
        if extra_args:
            only = set(extra_args)

    builders = [
        ("enemy_coven_witch", build_enemy_coven_witch),
        ("npc_villager_man", build_npc_villager_man),
        ("npc_villager_woman", build_npc_villager_woman),
    ]
    for mini_id, fn in builders:
        if only is not None and mini_id not in only:
            continue
        print(f"\n=== Building {mini_id} ===")
        fn()
