"""
MONTAILLOU TABLETOP RPG — Medieval Fantasy Miniatures Batch (Blender 5.2.1, Round 2 Studio-Collectible Detail):
  1. fantasy_ranger     — Pyrenean Mountain Ranger / Shepherd-Tracker (StudioHero athletic, natural swept parted hair,
                          layered sculpted beard locks & mustache, rugged scarred face UV, multi-tier shaggy wolf-fur
                          mantle/hem/boot cuffs, brass-studded leather coat lapels, left-hip sheathed hunting knife,
                          wrapped horn-inlaid recurve bow & drawn broadhead arrow, back + hip quivers, sweeping cloak)
  2. enemy_wicker_fiend — The Hollow Shepherd (Towering 1.32x hunched wicker, gnarled root & bleached stag-skull
                          forest horror boss with cracked skull suture, sharp brow/teeth, cathedral antlers wrapped
                          in occult twine & dangling bone fetish charms, multi-tier yellow-white/orange blazing ember
                          furnace inside wicker ribcage, thorny vine tendrils spiraling up arms & shoulders, ragged
                          burial shroud strips & twisted knee/elbow spurs on a skull-strewn crypt altar base)

Run via Blender 5.2.1:
  blender.exe --background --python minis_ranger_boss.py
  blender.exe --background --python minis_ranger_boss.py -- ranger
  blender.exe --background --python minis_ranger_boss.py -- boss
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
    FS_HAND_L_ALL,
    FS_HAND_R_ALL,
    FS_HEAD_ALL,
    MOBILE_DIR,
    MODELS_DIR,
    StudioHero,
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    build_fantasy_base,
    build_flowing_cape,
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
    set_smooth,
    solidify_and_apply,
)
from studio_hero_engine import FS_FARM_L, FS_FARM_R


# ---------------------------------------------------------------------------
# Shared Geometry Helpers
# ---------------------------------------------------------------------------

def _bezier3(p0, p1, p2, p3, t):
    u = 1.0 - t
    return (
        p0 * (u * u * u)
        + p1 * (3.0 * u * u * t)
        + p2 * (3.0 * u * t * t)
        + p3 * (t * t * t)
    )


def _measure_body_fs_center(hero, fs_set):
    pts = [
        v.co.copy()
        for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & fs_set)
    ]
    if not pts:
        return Vector()
    return sum(pts, Vector()) / len(pts)


def _add_medieval_arrow(
    name_prefix,
    p_nock,
    p_tip,
    mat_shaft,
    mat_fletch,
    mat_head,
    radius=0.0046,
    fletch_len=0.084,
    broadhead=True,
):
    """Build a crisp medieval wooden arrow from p_nock -> p_tip with lush 3-vane goose fletching & forged iron broadhead."""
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

    shaft_len = length * (0.87 if broadhead else 0.92)
    shaft_c = p_nock + axis * (shaft_len * 0.5)
    objs.append(add_faceted_cylinder(
        f"{name_prefix}_Shaft", shaft_c, radius, radius * 0.94, shaft_len, rot3, mat_shaft, segs=8, bevel=0.0, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        f"{name_prefix}_Nock", p_nock + axis * 0.008, radius * 1.38, radius * 1.16, 0.017, rot3, mat_fletch, segs=8, bevel=0.001, smooth=True,
    ))

    # 3 fuller curved medieval feather fletching vanes near p_nock
    bm_fl = bmesh.new()
    fl_start = p_nock + axis * 0.015
    for k in range(3):
        ang = math.radians(k * 120.0 + 25.0)
        rad_dir = ax1 * math.cos(ang) + ax2 * math.sin(ang)
        side_dir = axis.cross(rad_dir).normalized()
        ht = 0.0018
        vane_h = 0.0215 if broadhead else 0.0195
        p0 = fl_start + rad_dir * (radius * 0.78)
        p1 = fl_start + axis * (fletch_len * 0.14) + rad_dir * (radius + vane_h * 0.92)
        p2 = fl_start + axis * (fletch_len * 0.52) + rad_dir * (radius + vane_h * 1.05)
        p3 = fl_start + axis * (fletch_len * 0.86) + rad_dir * (radius + vane_h * 0.78)
        p4 = fl_start + axis * fletch_len + rad_dir * (radius * 0.78)
        f_ring = [bm_fl.verts.new(p + side_dir * ht) for p in (p0, p1, p2, p3, p4)]
        b_ring = [bm_fl.verts.new(p - side_dir * ht) for p in (p0, p1, p2, p3, p4)]
        bm_fl.faces.new(f_ring)
        bm_fl.faces.new(list(reversed(b_ring)))
        for idx in range(5):
            ni = (idx + 1) % 5
            bm_fl.faces.new((f_ring[idx], b_ring[idx], b_ring[ni], f_ring[ni]))
    objs.append(make_bmesh_obj(f"{name_prefix}_Fletch", bm_fl, mat_fletch, smooth=False))

    head_base = p_nock + axis * shaft_len
    head_len = length - shaft_len
    if broadhead:
        objs.append(add_faceted_cylinder(
            f"{name_prefix}_Socket", head_base + axis * (head_len * 0.15),
            radius * 1.50, radius * 1.15, head_len * 0.30, rot3, mat_head, segs=8, bevel=0.001, smooth=True,
        ))
        bm_hd = bmesh.new()
        w_b = radius * 4.1
        t_b = radius * 1.20
        q_base = head_base + axis * (head_len * 0.18)
        q_mid = head_base + axis * (head_len * 0.36)
        q_tip = p_tip + axis * 0.006
        v_tip = bm_hd.verts.new(q_tip)
        v_bl = bm_hd.verts.new(q_mid - ax1 * w_b)
        v_br = bm_hd.verts.new(q_mid + ax1 * w_b)
        v_ft = bm_hd.verts.new(q_mid + ax2 * t_b)
        v_bk = bm_hd.verts.new(q_mid - ax2 * t_b)
        v_tail = bm_hd.verts.new(q_base)
        for tri in [
            (v_ft, v_br, v_tip), (v_br, v_bk, v_tip), (v_bk, v_bl, v_tip), (v_bl, v_ft, v_tip),
            (v_br, v_ft, v_tail), (v_bk, v_br, v_tail), (v_bl, v_bk, v_tail), (v_ft, v_bl, v_tail),
        ]:
            bm_hd.faces.new(tri)
        objs.append(make_bmesh_obj(f"{name_prefix}_Head", bm_hd, mat_head, smooth=False))
    else:
        objs.append(add_faceted_cylinder(
            f"{name_prefix}_Head", head_base + axis * (head_len * 0.5),
            radius * 1.65, 0.001, head_len, rot3, mat_head, segs=6, bevel=0.0, smooth=False,
        ))
    return objs


def _add_plush_fur_roll(bm, pts, rads, segs=10, ridge_freq=14.0, ridge_amp=0.24, closed=False, seed=1):
    """Build a dense, continuous sculpted wolf-fur cushion roll with organic shaggy pelt waves."""
    n = len(pts)
    if n < 3:
        return
    rng = random.Random(seed)
    tangents = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[(i - 1) % n]
        elif i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((1, 0, 0)))

    ref = Vector((0, 0, 1))
    if abs(tangents[0].dot(ref)) > 0.90:
        ref = Vector((0, 1, 0))
    ax = (ref - tangents[0] * ref.dot(tangents[0])).normalized()
    ay = tangents[0].cross(ax).normalized()

    rings = []
    for i, (pt, rad, td) in enumerate(zip(pts, rads, tangents)):
        if i > 0:
            q = tangents[i - 1].rotation_difference(td)
            ax = q @ ax
            ax = (ax - td * ax.dot(td)).normalized()
            ay = td.cross(ax).normalized()
        u = i / float(max(1, n - 1))
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            shag = 1.0 + ridge_amp * math.sin(u * math.pi * ridge_freq + k * 1.15) * math.cos(a * 2.0 + u * 8.0)
            shag += rng.uniform(-0.08, 0.08)
            droop_z = -rad * 0.35 * max(0.0, -math.cos(a)) * (0.7 + 0.3 * math.sin(u * math.pi * ridge_freq))
            v_pos = pt + ax * (math.cos(a) * rad * shag * 1.12) + ay * (math.sin(a) * rad * shag * 0.92) + Vector((0, 0, droop_z))
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    count = n if closed else n - 1
    for ri in range(count):
        ra, rb = rings[ri], rings[(ri + 1) % n]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])


def _add_shaggy_fur_clump(bm, root_pt, dir_vec, out_n, length, width, thick, curl=0.18):
    """Sculpt a curved, organically tapered shaggy wolf-fur lock (shingled densely over a fur roll cushion!)."""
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


# ===========================================================================
# 1. FANTASY RANGER — Pyrenean Mountain Ranger / Shepherd-Tracker (Round 2)
# ===========================================================================

def build_fantasy_ranger():
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.02,
        hand_styles={"L": "grip", "R": "point"},
        expression={"brow": 0.65},
    )
    hs = hero.total_scale
    hb = hero.get_head_bounds()

    # 1. Rich Weathered Medieval UV Paint (rugged cheek scar, furrowed brow lines, sun-weathered skin, stitched cloth)
    c_coat      = hex_rgb01("#5d3c28")
    c_coat_d    = hex_rgb01("#3b2316")
    c_lace      = hex_rgb01("#a88b64")
    c_sleeve    = hex_rgb01("#4b5338")
    c_trouser   = hex_rgb01("#484b36")
    c_trouser_d = hex_rgb01("#303324")
    c_glove     = hex_rgb01("#3a2619")
    c_skin      = hex_rgb01("#d49e7b")
    c_skin_hi   = hex_rgb01("#e0ae8d")
    c_skin_s    = hex_rgb01("#9f6b4c")
    c_scar      = hex_rgb01("#ad705d")
    c_lip       = hex_rgb01("#985c4e")
    c_hair      = hex_rgb01("#4a3728")
    c_hair_d    = hex_rgb01("#2d1e14")

    def paint_ranger(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_coat

        ax = np.abs(X)
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [20, 21, 11, 12])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands)

        grain = 0.5 + 0.5 * np.sin(X * 195.0 + Z * 95.0) * np.cos(Z * 215.0)
        torso_mask = is_torso & (Z >= 0.90) & (Z <= 1.44)
        rgb[torso_mask] = c_coat * (0.90 + 0.14 * grain[torso_mask, None])

        front_chest = torso_mask & (Y < -0.025)
        seam_center = front_chest & (ax < 0.014) & (Z > 1.00) & (Z < 1.37)
        rgb[seam_center] = c_coat_d
        lace_z = (Z > 1.02) & (Z < 1.32) & front_chest & (ax < 0.048)
        lace_pat = np.abs(np.sin((Z * 88.0) + ax * 45.0)) < 0.22
        rgb[lace_z & lace_pat] = c_lace

        rgb[is_arms] = c_sleeve * (0.90 + 0.14 * grain[is_arms, None])

        legs_mask = is_torso & (Z < 0.90)
        rgb[legs_mask] = c_trouser * (0.90 + 0.14 * grain[legs_mask, None])
        knee_sh = legs_mask & (Z > 0.38) & (Z < 0.54) & (Y < -0.01)
        rgb[knee_sh] = c_trouser_d * 0.35 + rgb[knee_sh] * 0.65

        rgb[is_hands] = np.where((NY[is_hands] > 0.18)[..., None], c_skin * 0.84 + c_skin_s * 0.16, c_skin)
        r_finger_fs = set(sum([FINGER_SETS["R"][k] for k in ("index", "middle", "ring")], []))
        rgb[np.isin(FS, list(r_finger_fs))] = c_glove
        l_palm_fs = {FINGER_SETS["L"]["palm"]}
        rgb[np.isin(FS, list(l_palm_fs))] = c_glove * 0.70 + c_skin * 0.30

        # Head & neck with rugged weathered mountain-tracker shading!
        neck_m = (Z > 1.375) & (Z < 1.465) & (ax < 0.078)
        rgb[neck_m] = c_skin * 0.85 + c_skin_s * 0.15
        rgb[is_head] = np.where((NY[is_head] > 0.12)[..., None], c_skin * 0.84 + c_skin_s * 0.16, c_skin)

        front_face = is_head & (Y < -0.035)
        # Sun-weathered nose bridge & upper cheek warmth
        nose_hi = front_face & (ax < 0.018) & (Z > 1.535) & (Z < 1.585)
        rgb[nose_hi] = rgb[nose_hi] * 0.72 + c_skin_hi * 0.28
        # Deep weathered eye-socket & temple shadow
        eye_sh = front_face & (Z > 1.552) & (Z < 1.586) & (ax > 0.012) & (ax < 0.052)
        rgb[eye_sh] = rgb[eye_sh] * 0.82 + c_skin_s * 0.18
        # Subtle furrowed forehead brow lines (between brows & across upper brow)
        frown_glab = front_face & (ax < 0.010) & (Z > 1.582) & (Z < 1.602) & (np.abs(ax - 0.0045) < 0.0018)
        brow_crease = front_face & (ax < 0.034) & (np.abs(Z - 1.604) < 0.0020)
        rgb[frown_glab | brow_crease] = rgb[frown_glab | brow_crease] * 0.70 + c_skin_s * 0.30
        # Subtle faded diagonal hunting scar across right cheekbone (-X side of face!)
        scar_d = np.abs((Z - 1.552) - (X + 0.032) * 1.15)
        cheek_scar = front_face & (X < -0.018) & (X > -0.052) & (Z > 1.528) & (Z < 1.570) & (scar_d < 0.0028)
        rgb[cheek_scar] = rgb[cheek_scar] * 0.45 + c_scar * 0.55

        # Natural off-center swept hairline on forehead (parted slightly left-of-center)
        hairline_z = 1.620 + 0.012 * np.clip((ax - 0.015) / 0.045, 0.0, 1.0)
        scalp = is_head & ((Z > hairline_z) | (Y > -0.018) | ((ax > 0.062) & (Z > 1.545)))
        rgb[scalp] = c_hair_d

        # Rugged dark beard stubble under-paint across lower jaw, cheeks & upper lip
        beard_zone = front_face & (
            ((Z < 1.520 - 0.18 * ax) & (Z > 1.425) & (ax < 0.070))
            | ((Z > 1.508) & (Z < 1.532) & (ax < 0.034))
        )
        rgb[beard_zone] = c_hair * 0.82 + c_skin_s * 0.18

        lips = (FS == 8) & (Y < -0.100)
        rgb[lips] = c_skin * 0.35 + c_lip * 0.65

        brow_z = 1.588 + 0.005 * np.clip((ax - 0.015) / 0.035, 0.0, 1.0)
        brows = front_face & (np.abs(Z - brow_z) < 0.0044) & (ax > 0.010) & (ax < 0.052)
        rgb[brows] = c_hair_d

        return rgb

    hero.paint_body_uv_texture(
        "fantasy_ranger", paint_ranger, res=1024,
        roughness=0.82, metallic=0.0, coat=0.0, mobile_mat_type=0,
    )
    hero.paint_eyeballs(sclera_hex="#edeae2", iris_hex="#4a5a42", pupil_hex="#12100e")

    # 2. Muted Weathered Medieval PBR Materials (matte cloth/leather/fur + aged iron & tarnished brass!)
    mat_leather      = make_pbr_mat("RangerLeather",     "#5d3c28", metallic=0.02, roughness=0.76, coat=0.0, specular=0.22, mobile_mat_type=0)
    mat_leather_dark = make_pbr_mat("RangerLeatherDark", "#392417", metallic=0.02, roughness=0.78, coat=0.0, specular=0.20, mobile_mat_type=0)
    mat_leather_boot = make_pbr_mat("RangerBoot",        "#472f20", metallic=0.02, roughness=0.78, coat=0.0, specular=0.20, mobile_mat_type=0)
    mat_boot_sole    = make_pbr_mat("RangerSole",        "#1f1712", metallic=0.00, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_fur_light    = make_pbr_mat("RangerFurLight",    "#8b7f6e", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_fur_mid      = make_pbr_mat("RangerFurMid",      "#6b5f50", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_fur_dark     = make_pbr_mat("RangerFurDark",     "#4e4439", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_cloak        = make_pbr_mat("RangerCloak",       "#4a4e3b", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_hair         = make_pbr_mat("RangerHair",        "#4a3728", metallic=0.00, roughness=0.80, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_hair_hi      = make_pbr_mat("RangerHairHi",      "#5e4633", metallic=0.00, roughness=0.80, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_beard        = make_pbr_mat("RangerBeard",       "#453224", metallic=0.00, roughness=0.84, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_beard_hi     = make_pbr_mat("RangerBeardHi",     "#58402e", metallic=0.00, roughness=0.84, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_iron         = make_pbr_mat("RangerIron",        "#7d848d", metallic=0.84, roughness=0.36, coat=0.06, mobile_mat_type=1)
    mat_brass        = make_pbr_mat("RangerBrass",       "#b69049", metallic=0.82, roughness=0.34, coat=0.06, mobile_mat_type=1)
    mat_bow_wood     = make_pbr_mat("RangerBowWood",     "#6f4d30", metallic=0.02, roughness=0.66, coat=0.04, specular=0.24, mobile_mat_type=0)
    mat_bow_horn     = make_pbr_mat("RangerBowHorn",     "#c8baa0", metallic=0.02, roughness=0.56, coat=0.05, mobile_mat_type=0)
    mat_arrow_wood   = make_pbr_mat("RangerArrowWood",   "#7c5a3b", metallic=0.00, roughness=0.72, coat=0.0, mobile_mat_type=0)
    mat_fletch_pale  = make_pbr_mat("RangerFletchPale",  "#d4c9b4", metallic=0.00, roughness=0.84, coat=0.0, mobile_mat_type=0)
    mat_fletch_brn   = make_pbr_mat("RangerFletchBrn",   "#6b4f3a", metallic=0.00, roughness=0.84, coat=0.0, mobile_mat_type=0)
    mat_string       = make_pbr_mat("RangerBowString",   "#c7bca7", metallic=0.00, roughness=0.80, coat=0.0, mobile_mat_type=0)

    # 3. Rugged Leather Frontier Boots + Wrapped Leather Shin Straps
    hero.build_fitted_boots(
        "RangerBoots",
        mat_leather_boot,
        top_z=0.38,
        cuff_flare=0.018,
        sole_mat=mat_boot_sole,
        trim_mat=mat_fur_mid,
        trim_band=0.042,
    )
    for band_z, lbl in [(0.16, "Low"), (0.24, "Mid"), (0.31, "Hi")]:
        hero.extract_shell(
            f"RangerBootStrap_{lbl}",
            lambda rx, ry, rz, fs, bz=band_z: (bz <= rz <= bz + 0.026) and (fs in (14, 15, 22, 23)),
            mat_leather_dark,
            offset=0.009,
            thickness=0.007,
            smooth_iters=1,
        )

    # 4. Leather Jerkin Upper Torso Shell + Archery Bracers
    hero.extract_shell(
        "RangerJerkin",
        lambda rx, ry, rz, fs: (0.955 <= rz <= 1.385) and (fs in (1, 18, 19)) and (abs(rx) < 0.162),
        mat_leather,
        offset=0.0065,
        thickness=0.0095,
        smooth_iters=2,
    )
    hero.extract_shell(
        "RangerLeftBracer",
        lambda rx, ry, rz, fs: (fs == FS_FARM_L) and (0.892 <= rz <= 1.042),
        mat_leather_dark,
        offset=0.006,
        thickness=0.0085,
        cuff_z_band=(1.000, 1.042),
        cuff_flare=0.006,
        smooth_iters=2,
    )
    hero.extract_shell(
        "RangerRightWrist",
        lambda rx, ry, rz, fs: (fs == FS_FARM_R) and (0.892 <= rz <= 0.962),
        mat_leather_dark,
        offset=0.005,
        thickness=0.007,
        smooth_iters=2,
    )

    # 5. Wide Leather Waist Belt + Forged Iron Buckle + Left-Hip Pouch + Sheathed Hunting Knife!
    hero.extract_shell(
        "RangerBelt",
        lambda rx, ry, rz, fs: (0.930 <= rz <= 0.998) and (fs in (18, 19)) and (abs(rx) < 0.21),
        mat_leather_dark,
        offset=0.012,
        thickness=0.012,
        smooth_iters=2,
    )
    pelvis_vs = [v.co for vi, v in enumerate(hero.body.data.vertices) if (18 in hero.vert_fs[vi]) or (19 in hero.vert_fs[vi])]
    bz = 0.964 * hs
    near_b = [p.y for p in pelvis_vs if abs(p.z - bz) < 0.025 * hs and abs(p.x) < 0.038 * hs and p.y < 0]
    y_b = (min(near_b) if near_b else -0.128 * hs) - 0.022 * hs
    for bname, loc, sz in [
        ("RangerBuckleTop", Vector((0.0, y_b, bz + 0.022 * hs)),  (0.064 * hs, 0.014 * hs, 0.010 * hs)),
        ("RangerBuckleBot", Vector((0.0, y_b, bz - 0.022 * hs)),  (0.064 * hs, 0.014 * hs, 0.010 * hs)),
        ("RangerBuckleL",   Vector(( 0.028 * hs, y_b, bz)),       (0.010 * hs, 0.014 * hs, 0.052 * hs)),
        ("RangerBuckleR",   Vector((-0.028 * hs, y_b, bz)),       (0.010 * hs, 0.014 * hs, 0.052 * hs)),
        ("RangerBucklePin", Vector((0.0, y_b - 0.004 * hs, bz)),  (0.052 * hs, 0.008 * hs, 0.008 * hs)),
    ]:
        hero.attach_rigid_to_bone(add_faceted_box(bname, loc, sz, None, mat_iron, bevel=0.002 * hs), "pelvis")

    near_lx = [p.x for p in pelvis_vs if abs(p.z - bz) < 0.028 * hs and p.x > 0.08 * hs and abs(p.y) < 0.06 * hs]
    lx_p = (max(near_lx) if near_lx else 0.155 * hs) + 0.016 * hs
    # Left hip leather belt pouch with brass clasp stud
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "RangerPouch_L",
            Vector((lx_p, 0.015 * hs, bz - 0.012 * hs)),
            (0.032 * hs, 0.058 * hs, 0.064 * hs),
            rot_deg(0, 0, -8),
            mat_leather_dark,
            bevel=0.006 * hs,
        ),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_sphere_part("RangerPouchClasp_L", Vector((lx_p + 0.016 * hs, 0.015 * hs, bz - 0.016 * hs)), 0.0075 * hs, mat_brass, segs=8, rings=6),
        "pelvis",
    )

    # Hunting Knife in Stitched Leather Sheath mounted cleanly on Left Front-Hip Belt!
    kn_top = Vector((lx_p - 0.018 * hs, -0.082 * hs, bz - 0.005 * hs))
    kn_bot = Vector((lx_p - 0.052 * hs, -0.118 * hs, bz - 0.215 * hs))
    kn_axis = (kn_top - kn_bot).normalized()
    kn_lat = Vector((0, 1, 0)).cross(kn_axis).normalized()
    kn_dep = kn_axis.cross(kn_lat).normalized()
    kn_rot = Matrix((kn_lat, kn_dep, kn_axis)).transposed()
    # Leather scabbard body
    hero.attach_rigid_to_bone(
        add_faceted_cylinder(
            "RangerKnifeSheath", kn_bot.lerp(kn_top, 0.5),
            0.008 * hs, 0.019 * hs, (kn_top - kn_bot).length, kn_rot, mat_leather_dark, segs=8, bevel=0.002 * hs,
        ),
        "pelvis",
    )
    # Brass sheath chape (tip) & throat collar
    hero.attach_rigid_to_bone(
        add_faceted_cylinder("RangerKnifeChape", kn_bot + kn_axis * (0.018 * hs), 0.006 * hs, 0.012 * hs, 0.036 * hs, kn_rot, mat_brass, segs=8, bevel=0.001 * hs),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_cylinder("RangerKnifeThroat", kn_top - kn_axis * (0.010 * hs), 0.020 * hs, 0.021 * hs, 0.022 * hs, kn_rot, mat_brass, segs=8, bevel=0.001 * hs),
        "pelvis",
    )
    # Forged iron crossguard, antler-horn grip & brass pommel protruding cleanly above belt!
    hero.attach_rigid_to_bone(
        add_faceted_box("RangerKnifeGuard", kn_top + kn_axis * (0.006 * hs), (0.056 * hs, 0.018 * hs, 0.011 * hs), kn_rot, mat_iron, bevel=0.002 * hs),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_cylinder("RangerKnifeGrip", kn_top + kn_axis * (0.055 * hs), 0.014 * hs, 0.012 * hs, 0.092 * hs, kn_rot, mat_bow_horn, segs=8, bevel=0.002 * hs),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_sphere_part("RangerKnifePommel", kn_top + kn_axis * (0.104 * hs), 0.015 * hs, mat_brass, segs=8, rings=6),
        "pelvis",
    )

    # 6. Diagonal Leather Cross-Belt Strap + Brass Studs & Lapel Borders + 3D Cross-Lacing!
    torso_vs = [v.co for vi, v in enumerate(hero.body.data.vertices) if (1 in hero.vert_fs[vi]) or (19 in hero.vert_fs[vi])]
    bm_st = bmesh.new()
    st_n = 28
    strap_pts = []
    for k in range(st_n):
        ang = 2.0 * math.pi * k / st_n
        ca, sa = math.cos(ang), math.sin(ang)
        sx = 0.118 * hs * sa + 0.012 * hs
        sz = 1.180 * hs - 0.195 * hs * sa
        want_front = (ca >= 0.0)
        cands = [p for p in torso_vs if abs(p.z - sz) < 0.045 * hs and abs(p.x - sx) < 0.055 * hs and ((p.y < 0) if want_front else (p.y >= 0))]
        if cands:
            best = min(cands, key=lambda p: p.y) if want_front else max(cands, key=lambda p: p.y)
            sy = best.y + (-0.016 * hs if want_front else 0.016 * hs)
        else:
            sy = (-0.145 if want_front else 0.125) * hs * (0.4 + 0.6 * abs(ca))
        if sa < -0.80:
            sz += 0.028 * hs * ((-sa - 0.80) / 0.20)
        strap_pts.append(Vector((sx, sy, sz)))
    for _ in range(3):
        strap_pts = [
            strap_pts[k].lerp((strap_pts[(k - 1) % st_n] + strap_pts[(k + 1) % st_n]) * 0.5, 0.35)
            for k in range(st_n)
        ]
    strap_rings = []
    strap_studs = []
    for k in range(st_n):
        p = strap_pts[k]
        t_dir = (strap_pts[(k + 1) % st_n] - strap_pts[(k - 1) % st_n]).normalized()
        out_n = Vector((p.x, p.y, 0.0))
        out_n = out_n.normalized() if out_n.length > 1e-4 else Vector((0, -1, 0))
        out_n = (out_n - t_dir * out_n.dot(t_dir)).normalized()
        w_dir = t_dir.cross(out_n).normalized()
        hw_s = 0.022 * hs
        ht_s = 0.0058 * hs
        strap_rings.append([
            bm_st.verts.new(p - w_dir * hw_s - out_n * ht_s),
            bm_st.verts.new(p + w_dir * hw_s - out_n * ht_s),
            bm_st.verts.new(p + w_dir * hw_s + out_n * ht_s),
            bm_st.verts.new(p - w_dir * hw_s + out_n * ht_s),
        ])
        if k in (0, 2, 4, 24, 26) and p.y < 0:
            strap_studs.append(p + out_n * (ht_s + 0.003 * hs))
    for k in range(st_n):
        ra, rb = strap_rings[k], strap_rings[(k + 1) % st_n]
        for j in range(4):
            nj = (j + 1) % 4
            bm_st.faces.new((ra[j], ra[nj], rb[nj], rb[j]))
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerCrossStrap", bm_st, mat_leather_dark, smooth=True), "chest")
    for si, sp in enumerate(strap_studs):
        hero.attach_rigid_to_bone(add_sphere_part(f"RangerStrapStud_{si}", sp, 0.0068 * hs, mat_brass, segs=8, rings=6), "chest")

    # Raised Stitched Dark Leather Chest Lapel Borders + Brass Studs + 3D Leather Cross-Lacing!
    front_chest_vs = [p for p in torso_vs if p.y < -0.05 * hs and abs(p.x) < 0.075 * hs]
    bm_lapel = bmesh.new()
    bm_lace = bmesh.new()
    for sgn in (-1.0, 1.0):
        lap_pts = []
        for li in range(7):
            zl = (0.995 + li * 0.056) * hs
            xl = sgn * (0.030 + 0.016 * (li / 6.0)) * hs
            c_pts = [p.y for p in front_chest_vs if abs(p.z - zl) < 0.025 * hs and abs(p.x - xl) < 0.030 * hs]
            yl = (min(c_pts) if c_pts else -0.135 * hs) - 0.018 * hs
            lap_pts.append(Vector((xl, yl, zl)))
            if li in (1, 3, 5):
                hero.attach_rigid_to_bone(
                    add_sphere_part(f"RangerLapelStud_{int(sgn)}_{li}", Vector((xl, yl - 0.006 * hs, zl)), 0.0058 * hs, mat_brass, segs=8, rings=6),
                    "chest",
                )
        loft_tube(bm_lapel, lap_pts, [0.0095 * hs] * len(lap_pts), segs=6, aspect_x=1.25, aspect_y=0.65)
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerChestLapelTrim", bm_lapel, mat_leather_dark, smooth=True), "chest")

    for li in range(4):
        zl = (1.055 + li * 0.052) * hs
        c_pts = [p.y for p in front_chest_vs if abs(p.z - zl) < 0.025 * hs]
        yl = (min(c_pts) if c_pts else -0.135 * hs) - 0.019 * hs
        for sgn in (-1.0, 1.0):
            p_a = Vector((sgn * 0.028 * hs, yl + 0.003 * hs, zl - 0.015 * hs))
            p_b = Vector((-sgn * 0.028 * hs, yl + 0.003 * hs, zl + 0.015 * hs))
            loft_tube(bm_lace, [p_a, p_a.lerp(p_b, 0.5) + Vector((0, -0.004 * hs, 0)), p_b], [0.0040 * hs] * 3, segs=5)
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerChestLaces", bm_lace, mat_bow_horn, smooth=True), "chest")

    # 7. NATURAL SWEPT-BACK PARTED LAYERED HAIR + SCULPTED TAPERED BEARD LOCKS & LAYERED MUSTACHE!
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    hh = hb["height"]
    crown_z = hb["max_z"]
    front_y = hb["min_y"]

    # 7a. Snug close-fitted inner crown volume so zero scalp gaps peek between locks
    hero.extract_shell(
        "RangerHairUnderCap",
        lambda rx, ry, rz, fs: (
            (fs in FS_HEAD_ALL)
            and ((rz > 1.622) or (ry > -0.018 and rz > 1.525))
        ),
        mat_hair,
        offset=0.003,
        thickness=0.008,
        smooth_iters=3,
    )

    # 7b. Cohesive sculpted wavy back hair curtain cascading organically to collar
    bm_hair = bmesh.new()
    u_s, v_s = 16, 12
    hgrid = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        row = []
        z_h = (hc.z + hh * 0.16) - (hh * 0.96) * (tv ** 0.94)
        y_off = hd * (0.04 + 0.30 * tv + 0.24 * (tv ** 1.45)) + hd * 0.08 * math.sin(tv * math.pi * 1.4)
        arc_span = 1.16 + 0.16 * tv
        rad_x = hw * (0.86 + 0.38 * (tv ** 0.85))
        for iu in range(u_s + 1):
            tu = (iu / float(u_s)) * 2.0 - 1.0
            ang = tu * arc_span
            wave = 0.014 * hs * math.sin(tu * math.pi * 6.0 + tv * 2.6) * (0.25 + 0.75 * tv)
            taper_z = -hh * 0.13 * (1.0 - tu * tu) * (tv ** 1.5)
            top_tuck = 1.0 - 0.18 * ((1.0 - tv) ** 2.2)
            px = math.sin(ang) * rad_x * top_tuck
            py = hc.y + math.cos(ang) * hd * (0.68 + 0.28 * tv) * top_tuck + y_off + wave
            row.append(bm_hair.verts.new(Vector((px, py, z_h + taper_z))))
        hgrid.append(row)
    for iv in range(v_s):
        for iu in range(u_s):
            bm_hair.faces.new((hgrid[iv][iu], hgrid[iv][iu + 1], hgrid[iv + 1][iu + 1], hgrid[iv + 1][iu]))
    hair_curtain = make_bmesh_obj("RangerHairCurtain", bm_hair, mat_hair, smooth=True)
    solidify_and_apply(hair_curtain, 0.015 * hs, offset=0.0, smooth=True)
    hero.attach_rigid_to_bone(hair_curtain, "head")

    # 7c. Asymmetric Organic Parted Swept-Back Layered Hair Locks (ZERO uniform parallel sausages!)
    bm_hlocks = bmesh.new()
    bm_hlocks_hi = bmesh.new()
    # Parted organically slightly right-of-center (u_part = -0.26): locks sweep left & right away from the part!
    hair_lock_specs = [
        # (u_start, u_mid, u_end, lift_z, drop_z, rad, wave_dir, is_hi)
        # Main sweeping left-ward crest locks sweeping back across upper brow & left temple
        (-0.24,  0.10,  0.42, 0.022, -0.02, 0.017,  1.0, True),
        (-0.12,  0.34,  0.68, 0.024, -0.04, 0.019,  1.0, False),
        ( 0.06,  0.54,  0.90, 0.020, -0.06, 0.018,  1.0, True),
        ( 0.28,  0.76,  1.04, 0.015, -0.08, 0.017,  1.0, False),
        ( 0.54,  0.94,  1.12, 0.008, -0.10, 0.016,  1.0, False),
        ( 0.78,  1.04,  1.10, 0.002, -0.11, 0.015,  1.0, True),
        # Shorter swept right-ward side locks sweeping off the right side of the part!
        (-0.34, -0.62, -0.88, 0.020, -0.05, 0.018, -1.0, False),
        (-0.52, -0.82, -1.04, 0.014, -0.08, 0.017, -1.0, True),
        (-0.74, -0.98, -1.10, 0.006, -0.10, 0.015, -1.0, False),
        # Lower layered framing locks tucking behind both ears & cascading onto fur collar
        ( 0.92,  1.14,  1.12, -0.028, -0.14, 0.014,  1.0, False),
        (-0.90, -1.12, -1.10, -0.028, -0.14, 0.014, -1.0, False),
        # Subtle loose windswept temple lock grazing upper-left brow edge
        (-0.18,  0.22,  0.62, 0.012, -0.05, 0.012,  1.0, True),
        # Crown back-swept volume locks blending seamlessly into back hair curtain
        (-0.22, -0.08,  0.08, 0.026, -0.02, 0.019,  0.0, False),
        (-0.36, -0.34, -0.30, 0.023, -0.03, 0.018,  0.0, True),
    ]
    for u0, u1, u2, lz, dz, rad_l, wdir, is_hi in hair_lock_specs:
        au0 = min(1.0, abs(u0))
        z0_h = (hb["eye_z"] + 0.058 * hs) + 0.015 * hs * (1.0 - au0 * 0.65) - 0.026 * hs * (au0 ** 2.1)
        p0 = Vector((hc.x + u0 * hw * 0.84, hc.y - hd * (0.86 - 0.56 * (au0 ** 1.5)), z0_h))
        p1 = Vector((
            hc.x + u1 * hw * 0.96,
            hc.y - hd * (0.28 - 0.36 * min(1.0, abs(u1))),
            crown_z + lz * hs * (1.0 - 0.55 * min(1.0, abs(u1))),
        ))
        p2 = Vector((
            hc.x + u2 * hw * 1.06,
            hc.y + hd * (0.52 + 0.16 * (1.0 - min(1.0, abs(u2)))),
            crown_z - 0.034 * hs - 0.055 * hs * min(1.0, abs(u2)),
        ))
        p3 = Vector((
            hc.x + (u2 * 0.96 + wdir * 0.08) * hw * 1.08,
            hc.y + hd * (0.98 + 0.14 * (1.0 - min(1.0, abs(u2)))),
            hb["min_z"] + dz * hs,
        ))
        pts_l = [_bezier3(p0, p1, p2, p3, k / 8.0) for k in range(9)]
        # Natural organic S-wave undulation & wider overlapping flat ribbon locks (zero scalp gaps!)
        rads_l = [
            rad_l * hs * (0.48 + 0.68 * math.sin((k / 8.0) * math.pi)) * (1.0 - 0.30 * (k / 8.0) ** 2)
            for k in range(9)
        ]
        loft_tube(bm_hlocks_hi if is_hi else bm_hlocks, pts_l, rads_l, segs=7, aspect_x=1.68, aspect_y=0.58)
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerHairLocksMain", bm_hlocks, mat_hair, smooth=True), "head")
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerHairLocksHi", bm_hlocks_hi, mat_hair_hi, smooth=True), "head")

    # 7d. SCULPTED INDIVIDUAL TAPERED BEARD LOCKS & LAYERED MUSTACHE STRANDS (ZERO solid block!)
    head_vs = [v.co for vi, v in enumerate(hero.body.data.vertices) if (hero.vert_fs[vi] & FS_HEAD_ALL)]
    chin_pts = [p for p in head_vs if abs(p.x) < 0.025 * hs and p.y < hc.y - 0.02 * hs]
    chin_z = min((p.z for p in chin_pts), default=hb["min_z"] + 0.01 * hs)
    chin_y = min((p.y for p in chin_pts if p.z < chin_z + 0.045 * hs), default=front_y + 0.012 * hs)
    mouth_z = hb["eye_z"] - 0.060 * hs

    # Snug inner beard foundation tightly hugging the jawbone so zero skin peeks through between beard locks
    bm_bd_base = bmesh.new()
    b_u, b_v = 14, 6
    bgrid = []
    for iv in range(b_v + 1):
        tv = iv / float(b_v)
        row = []
        for iu in range(b_u + 1):
            tu = (iu / float(b_u)) * 2.0 - 1.0
            ang = tu * math.radians(78.0)
            ca, sa = math.cos(ang), math.sin(ang)
            z_top = (mouth_z - 0.015 * hs) + 0.038 * hs * (abs(tu) ** 1.45)
            z_bot = (chin_z - 0.016 * hs * (1.0 - 0.70 * (tu * tu))) + 0.032 * hs * (abs(tu) ** 1.8)
            vz = z_top + (z_bot - z_top) * tv
            rad_x = (hw * 0.87) * (1.0 - 0.22 * (tv ** 1.35)) + 0.005 * hs
            rad_y = (hc.y - chin_y) * (0.96 + 0.10 * math.sin(tv * math.pi)) * (1.0 - 0.12 * (tv ** 1.6))
            row.append(bm_bd_base.verts.new(Vector((hc.x + sa * rad_x, hc.y - ca * (rad_y + 0.005 * hs), vz))))
        bgrid.append(row)
    for iv in range(b_v):
        for iu in range(b_u):
            bm_bd_base.faces.new((bgrid[iv][iu], bgrid[iv][iu + 1], bgrid[iv + 1][iu + 1], bgrid[iv + 1][iu]))
    beard_base = make_bmesh_obj("RangerBeardBase", bm_bd_base, mat_beard, smooth=True)
    solidify_and_apply(beard_base, 0.008 * hs, offset=0.0, smooth=True)
    hero.attach_rigid_to_bone(beard_base, "head")

    # 15 Distinct Overlapping Sculpted Tapered Beard Locks + Layered Mustache Strands!
    bm_bd_locks = bmesh.new()
    bm_bd_hi = bmesh.new()
    rng_bd = random.Random(29)
    # Two staggered tiers: upper cheek/jaw locks + fuller lower chin/goatee locks!
    for tier_idx, n_locks in ((0, 11), (1, 9)):
        for li in range(n_locks):
            tu = (li / float(n_locks - 1)) * 2.0 - 1.0
            span_deg = 74.0 if tier_idx == 0 else 56.0
            ang = tu * math.radians(span_deg)
            ca, sa = math.cos(ang), math.sin(ang)
            au = abs(tu)
            z_start = (mouth_z - (0.014 if tier_idx == 0 else 0.032) * hs) + (0.040 if tier_idx == 0 else 0.022) * hs * (au ** 1.4)
            drop_len = (0.068 if tier_idx == 0 else 0.078) * hs * (1.0 - 0.42 * (au ** 1.6)) * rng_bd.uniform(0.90, 1.12)
            rad_x = hw * (0.91 if tier_idx == 0 else 0.85)
            rad_y = (hc.y - chin_y) + (0.011 if tier_idx == 0 else 0.015) * hs
            sway_x = -tu * 0.014 * hs + rng_bd.uniform(-0.005, 0.005) * hs

            p0 = Vector((hc.x + sa * rad_x, hc.y - ca * rad_y, z_start))
            p1 = Vector((hc.x + sa * (rad_x * 0.94) + sway_x * 0.4, hc.y - ca * (rad_y + 0.006 * hs), z_start - drop_len * 0.42))
            p2 = Vector((hc.x + sa * (rad_x * 0.78) + sway_x * 0.85, hc.y - ca * (rad_y + 0.001 * hs), z_start - drop_len * 0.82))
            p3 = Vector((hc.x + sa * (rad_x * 0.62) + sway_x, hc.y - ca * (rad_y - 0.010 * hs), z_start - drop_len))
            r_b = (0.0128 if tier_idx == 0 else 0.0138) * hs * (1.0 - 0.16 * au)
            target_b = bm_bd_hi if ((li + tier_idx) % 3 == 0) else bm_bd_locks
            loft_tube(target_b, [p0, p1, p2, p3], [r_b * 0.78, r_b * 1.08, r_b * 0.72, r_b * 0.22], segs=6, aspect_x=1.35, aspect_y=0.68)

    # Layered sculpted mustache strands (upper fuller sweep + lower corner framing strand per side!)
    for sgn in (-1.0, 1.0):
        # Upper main sweeping mustache strand
        m1 = [
            Vector((hc.x + sgn * 0.002 * hs, chin_y - 0.016 * hs, mouth_z + 0.013 * hs)),
            Vector((hc.x + sgn * 0.022 * hs, chin_y - 0.011 * hs, mouth_z + 0.009 * hs)),
            Vector((hc.x + sgn * 0.041 * hs, chin_y + 0.006 * hs, mouth_z - 0.008 * hs)),
            Vector((hc.x + sgn * 0.048 * hs, chin_y + 0.020 * hs, mouth_z - 0.028 * hs)),
        ]
        loft_tube(bm_bd_hi, m1, [0.0065 * hs, 0.0092 * hs, 0.0078 * hs, 0.0025 * hs], segs=7, aspect_x=0.90, aspect_y=1.18)
        # Lower layered mustache under-strand blending smoothly into beard
        m2 = [
            Vector((hc.x + sgn * 0.006 * hs, chin_y - 0.014 * hs, mouth_z + 0.006 * hs)),
            Vector((hc.x + sgn * 0.024 * hs, chin_y - 0.008 * hs, mouth_z + 0.001 * hs)),
            Vector((hc.x + sgn * 0.039 * hs, chin_y + 0.009 * hs, mouth_z - 0.018 * hs)),
            Vector((hc.x + sgn * 0.043 * hs, chin_y + 0.022 * hs, mouth_z - 0.036 * hs)),
        ]
        loft_tube(bm_bd_locks, m2, [0.0052 * hs, 0.0072 * hs, 0.0058 * hs, 0.0020 * hs], segs=6, aspect_x=0.88, aspect_y=1.10)

    hero.attach_rigid_to_bone(make_bmesh_obj("RangerBeardLocks", bm_bd_locks, mat_beard, smooth=True), "head")
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerBeardLocksHi", bm_bd_hi, mat_beard_hi, smooth=True), "head")

    # 8. Back Leather Quiver + 5 Fuller Fletched Medieval Arrows (cleanly outside cloak!)
    back_pts = [p.y for p in torso_vs if 1.05 * hs < p.z < 1.35 * hs and abs(p.x) < 0.10 * hs and p.y > 0.02 * hs]
    back_y = max(back_pts) if back_pts else 0.115 * hs
    q_top = Vector((-0.145 * hs, back_y + 0.072 * hs, 1.395 * hs))
    q_bot = Vector(( 0.035 * hs, back_y + 0.092 * hs, 1.020 * hs))
    q_axis = (q_top - q_bot).normalized()
    q_lat = Vector((0, 1, 0)).cross(q_axis).normalized()
    q_dep = q_axis.cross(q_lat).normalized()
    q_rot = Matrix((q_lat, q_dep, q_axis)).transposed()

    bm_q = bmesh.new()
    q_st = [(0.0, 0.035, 0.028), (0.30, 0.043, 0.033), (0.80, 0.050, 0.038), (1.0, 0.056, 0.041)]
    q_segs = 12
    q_rings = []
    for t, rx_q, ry_q in q_st:
        cp = q_bot.lerp(q_top, t)
        q_rings.append([
            bm_q.verts.new(cp + q_lat * (math.cos(2 * math.pi * k / q_segs) * rx_q * hs) + q_dep * (math.sin(2 * math.pi * k / q_segs) * ry_q * hs))
            for k in range(q_segs)
        ])
    for ri in range(len(q_rings) - 1):
        ra, rb = q_rings[ri], q_rings[ri + 1]
        for k in range(q_segs):
            nk = (k + 1) % q_segs
            bm_q.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_q.faces.new(list(reversed(q_rings[0])))
    bm_q.faces.new(q_rings[-1])
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerBackQuiver", bm_q, mat_leather_boot, smooth=True), "chest")

    for t_b, r_m, mat_b in ((0.95, 1.04, mat_leather_dark), (0.50, 0.93, mat_leather_dark), (0.14, 0.80, mat_brass)):
        bc = q_bot.lerp(q_top, t_b)
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(f"RangerBackQuiverBand_{int(t_b*100)}", bc, 0.049 * r_m * hs, 0.049 * r_m * hs, 0.024 * hs, q_rot, mat_b, segs=12, bevel=0.002 * hs),
            "chest",
        )

    back_arrows = [
        (-0.022, -0.008, 0.180, -0.08,  0.04, True),
        ( 0.000, -0.012, 0.195,  0.02, -0.05, False),
        ( 0.022, -0.006, 0.182,  0.10,  0.04, True),
        (-0.012,  0.012, 0.186, -0.05, -0.08, True),
        ( 0.014,  0.012, 0.172,  0.07,  0.08, False),
    ]
    for ai, (ox, oy, stick_out, tilt_l, tilt_d, pale_fl) in enumerate(back_arrows):
        a_dir = (q_axis + q_lat * tilt_l + q_dep * tilt_d).normalized()
        p_in = q_top - a_dir * (0.12 * hs) + q_lat * (ox * hs) + q_dep * (oy * hs)
        p_nk = q_top + a_dir * (stick_out * hs) + q_lat * (ox * hs) + q_dep * (oy * hs)
        fl_m = mat_fletch_pale if pale_fl else mat_fletch_brn
        for ao in _add_medieval_arrow(f"RangerBQArrow_{ai}", p_nk, p_in, mat_arrow_wood, fl_m, mat_iron, radius=0.0042 * hs, fletch_len=0.076 * hs, broadhead=False):
            hero.attach_rigid_to_bone(ao, "chest")

    # 9. Right-Hip Leather Quiver + 4 Fuller Fletched Arrows
    near_rx = [p.x for p in pelvis_vs if abs(p.z - bz) < 0.030 * hs and p.x < -0.08 * hs and abs(p.y) < 0.07 * hs]
    rx_hip = (min(near_rx) if near_rx else -0.155 * hs) - 0.030 * hs
    hq_top = Vector((rx_hip - 0.032 * hs,  0.015 * hs, bz - 0.015 * hs))
    hq_bot = Vector((rx_hip + 0.025 * hs,  0.095 * hs, bz - 0.305 * hs))
    hq_axis = (hq_top - hq_bot).normalized()
    hq_lat = Vector((0, 0, 1)).cross(hq_axis)
    hq_lat = hq_lat.normalized() if hq_lat.length > 1e-4 else Vector((1, 0, 0))
    hq_dep = hq_axis.cross(hq_lat).normalized()
    hq_rot = Matrix((hq_lat, hq_dep, hq_axis)).transposed()

    hero.attach_rigid_to_bone(
        add_faceted_cylinder(
            "RangerHipQuiver", hq_bot.lerp(hq_top, 0.5),
            0.030 * hs, 0.044 * hs, (hq_top - hq_bot).length, hq_rot, mat_leather_boot, segs=12, bevel=0.003 * hs,
        ),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_cylinder(
            "RangerHipQuiverRim", hq_top - hq_axis * (0.012 * hs),
            0.047 * hs, 0.048 * hs, 0.024 * hs, hq_rot, mat_leather_dark, segs=12, bevel=0.002 * hs,
        ),
        "pelvis",
    )
    hip_arrows = [
        (-0.014, -0.008, 0.152, -0.08,  0.05, True),
        ( 0.014, -0.006, 0.162,  0.07, -0.05, False),
        (-0.006,  0.012, 0.156, -0.03,  0.09, True),
        ( 0.012,  0.010, 0.144,  0.09,  0.04, True),
    ]
    for ai, (ox, oy, stick_out, tilt_l, tilt_d, pale_fl) in enumerate(hip_arrows):
        a_dir = (hq_axis + hq_lat * tilt_l + hq_dep * tilt_d).normalized()
        p_in = hq_top - a_dir * (0.10 * hs) + hq_lat * (ox * hs) + hq_dep * (oy * hs)
        p_nk = hq_top + a_dir * (stick_out * hs) + hq_lat * (ox * hs) + hq_dep * (oy * hs)
        fl_m = mat_fletch_pale if pale_fl else mat_fletch_brn
        for ao in _add_medieval_arrow(f"RangerHQArrow_{ai}", p_nk, p_in, mat_arrow_wood, fl_m, mat_iron, radius=0.0040 * hs, fletch_len=0.068 * hs, broadhead=False):
            hero.attach_rigid_to_bone(ao, "pelvis")

    # 10. Carved Wooden Recurve Bow with Wrapped Leather Grip Rings + Carved Horn Limb Overlays (`hand.L`)!
    hf_l = hero.get_hand_frame("L")
    g_c = hf_l["grip_center"]
    bow_up = hf_l["grip_axis"].normalized()
    f_dir = hf_l["finger_dir"].normalized()
    bow_fwd = (f_dir - bow_up * f_dir.dot(bow_up)).normalized()
    bow_lat = bow_fwd.cross(bow_up).normalized()
    bow_rot = Matrix((bow_lat, bow_fwd, bow_up)).transposed()

    grip_pts = [g_c + bow_up * (((k / 8.0) * 2.0 - 1.0) * 0.135 * hs) + bow_fwd * (0.010 * (((k / 8.0) * 2.0 - 1.0) ** 2) * hs) for k in range(9)]
    grip_rads = [(0.0140 + 0.0038 * abs((k / 8.0) * 2.0 - 1.0)) * hs for k in range(9)]
    bm_grip = bmesh.new()
    loft_tube(bm_grip, grip_pts, grip_rads, segs=10, aspect_x=0.80, aspect_y=1.18, up_hint=bow_lat)
    hero.attach_rigid_to_bone(make_bmesh_obj("RangerBowGrip", bm_grip, mat_leather_dark, smooth=True), "hand.L")

    # Wrapped leather grip cord rings & brass collar ferrules!
    for u_r, mat_r in [(-0.115, mat_brass), (-0.075, mat_leather), (-0.035, mat_leather), (0.035, mat_leather), (0.075, mat_leather), (0.115, mat_brass)]:
        rc = g_c + bow_up * (u_r * hs) + bow_fwd * (0.008 * abs(u_r / 0.12) * hs)
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(f"RangerBowWrap_{int(u_r*1000)}", rc, 0.017 * hs, 0.017 * hs, 0.013 * hs, bow_rot, mat_r, segs=10, bevel=0.002 * hs),
            "hand.L",
        )

    for sgn_u, lbl in ((1.0, "Top"), (-1.0, "Bot")):
        p0 = g_c + bow_up * (sgn_u * 0.125 * hs) + bow_fwd * (0.008 * hs)
        p1 = g_c + bow_up * (sgn_u * 0.340 * hs) - bow_fwd * (0.032 * hs)
        p2 = g_c + bow_up * (sgn_u * 0.545 * hs) - bow_fwd * (0.148 * hs)
        p3 = g_c + bow_up * (sgn_u * 0.660 * hs) - bow_fwd * (0.095 * hs)

        n_l = 14
        l_pts = [_bezier3(p0, p1, p2, p3, i / float(n_l - 1)) for i in range(n_l)]
        l_rads = [(0.0168 * (1.0 - 0.54 * (i / float(n_l - 1)))) * hs for i in range(n_l)]
        bm_limb = bmesh.new()
        loft_tube(bm_limb, l_pts, l_rads, segs=8, aspect_x=1.22, aspect_y=0.62, up_hint=bow_lat)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"RangerBowLimb_{lbl}", bm_limb, mat_bow_wood, smooth=True), "hand.L")

        # Carved pale horn overlay inlays along outer recurve bend & tip!
        ov_pts = [l_pts[k] + bow_fwd * (0.005 * hs) for k in range(9, n_l)]
        ov_rads = [(0.0125 * (1.0 - 0.38 * (k / float(len(ov_pts) - 1)))) * hs for k in range(len(ov_pts))]
        bm_ov = bmesh.new()
        loft_tube(bm_ov, ov_pts, ov_rads, segs=7, aspect_x=1.18, aspect_y=0.58, up_hint=bow_lat)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"RangerBowHornOverlay_{lbl}", bm_ov, mat_bow_horn, smooth=True), "hand.L")

        tip_dir = (l_pts[-1] - l_pts[-2]).normalized()
        nock_c = p3 + tip_dir * (0.012 * hs)
        hero.attach_rigid_to_bone(
            add_sphere_part(f"RangerBowNock_{lbl}", nock_c, 0.0115 * hs, mat_bow_horn, segs=10, rings=8, scale_vec=(0.95, 0.95, 1.38)),
            "hand.L",
        )

    rest_c = g_c + bow_up * (0.048 * hs) + bow_fwd * (0.018 * hs) + bow_lat * (0.018 * hs)
    hero.attach_rigid_to_bone(
        add_sphere_part("RangerArrowRest", rest_c, 0.0075 * hs, mat_bow_horn, segs=8, rings=6),
        "hand.L",
    )

    # 11. Upgraded Stone-and-Turf Circular Tabletop Base (rich pebbles, flagstones & grass!)
    base_objs, base_top_z = build_fantasy_base("Ranger", radius=0.44, height=0.090, style="stone_turf", seed=31)

    # 12. Heroic Mountain Archery Stance
    pose_angles = {
        "pelvis":     (-4, -10, 0),
        "spine":      (-3,  -8, 0),
        "chest":      (-2,  -8, 0),
        "neck":       ( 2,  26, 0),
        "head":       ( 2,  34, 0),
        "clavicle.L": ( 0,   0, 0),
        "clavicle.R": ( 0,   0, 0),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.25 * hs, -0.14 * hs, 0.08 * hs),
            "pole":   ( 0.36 * hs, -0.60 * hs, 0.48 * hs),
        },
        "leg.R": {
            "target": (-0.24 * hs,  0.12 * hs, 0.08 * hs),
            "pole":   (-0.34 * hs, -0.38 * hs, 0.48 * hs),
        },
        "arm.L": {
            "target": ( 0.51 * hs, -0.37 * hs, 1.24 * hs),
            "pole":   ( 0.44 * hs,  0.12 * hs, 1.12 * hs),
            "twist":  -36.0,
            "hand_euler": (0.0, 0.0, 0.0),
        },
        "arm.R": {
            "target": (-0.09 * hs, -0.28 * hs, 1.33 * hs),
            "pole":   (-0.56 * hs,  0.20 * hs, 1.40 * hs),
            "twist":   0.0,
            "hand_euler": (0.0, 0.0, 0.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=base_top_z,
        pelvis_offset=(0.0, 0.0, -0.10 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -26.0, "R": -12.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    # 13. Post-Pose Plush Shaggy Wolf-Fur Boot Cuffs + Shingled Overlapping Fur Clumps!
    rng_bf = random.Random(63)
    for side in ("L", "R"):
        kn_p = bones[f"shin.{side}"]["head"]
        ak_p = bones[f"shin.{side}"]["tail"]
        cuff_c = ak_p.lerp(kn_p, 0.72)
        s_dir = (kn_p - ak_p).normalized()
        s_ax1 = Vector((1, 0, 0)) if abs(s_dir.x) < 0.85 else Vector((0, 1, 0))
        s_ax1 = (s_ax1 - s_dir * s_ax1.dot(s_dir)).normalized()
        s_ax2 = s_dir.cross(s_ax1).normalized()
        cuff_pts = [
            cuff_c + (s_ax1 * math.cos(2 * math.pi * k / 20) + s_ax2 * math.sin(2 * math.pi * k / 20)) * 0.068
            for k in range(20)
        ]
        bm_cf = bmesh.new()
        _add_plush_fur_roll(bm_cf, cuff_pts, [0.026] * 20, segs=9, ridge_freq=18.0, ridge_amp=0.25, closed=True, seed=11 if side == "L" else 19)
        # Shingled overlapping pointed wolf-fur locks draping around boot cuff!
        bm_clumps = bmesh.new()
        for k in range(14):
            a = 2.0 * math.pi * k / 14.0
            out_r = (s_ax1 * math.cos(a) + s_ax2 * math.sin(a)).normalized()
            root = cuff_c + out_r * 0.072 + s_dir * 0.012
            _add_shaggy_fur_clump(
                bm_clumps,
                root,
                (-s_dir * 0.88 + out_r * 0.30).normalized(),
                out_r,
                length=rng_bf.uniform(0.036, 0.048),
                width=0.028,
                thick=0.016,
                curl=0.22,
            )
        hero.add_post_prop(make_bmesh_obj(f"RangerBootFurRoll_{side}", bm_cf, mat_fur_mid, smooth=True))
        hero.add_post_prop(make_bmesh_obj(f"RangerBootFurLocks_{side}", bm_clumps, mat_fur_light, smooth=True))

    # 14. Post-Pose Split Frontier Leather Coat-Tails + Stitched Border Trim + Shaggy Layered Wolf-Fur Hem!
    pel_c = bones["pelvis"]["head"]
    belt_z = bones["pelvis"]["tail"].z - 0.012
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    bm_coat = bmesh.new()
    u_s, v_s = 26, 8
    cgrid = []
    drop_coat = 0.285
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        rx_c = 0.146 + 0.068 * (tv ** 1.05)
        ry_c = 0.118 + 0.056 * (tv ** 1.05)
        row = []
        for iu in range(u_s + 1):
            tu = (iu / float(u_s)) * 2.0 - 1.0
            max_ang = math.radians(173.0 - 17.0 * (tv ** 1.15))
            ang = tu * max_ang
            fold = 0.011 * math.sin(ang * 5.0 + 0.5) * (tv ** 1.1)
            dir_xy = pel_back * math.cos(ang) + pel_side * math.sin(ang)
            r_rad = math.sqrt((rx_c * math.sin(ang)) ** 2 + (ry_c * math.cos(ang)) ** 2) + fold
            vz = belt_z - drop_coat * tv - 0.015 * math.cos(ang * 2.0) * tv
            pt = Vector((pel_c.x, pel_c.y, vz)) + dir_xy * r_rad
            row.append(bm_coat.verts.new(pt))
        cgrid.append(row)
    for iv in range(v_s):
        for iu in range(u_s):
            bm_coat.faces.new((cgrid[iv][iu], cgrid[iv][iu + 1], cgrid[iv + 1][iu + 1], cgrid[iv + 1][iu]))
    coat_skirt = make_bmesh_obj("RangerCoatSkirt", bm_coat, mat_leather, smooth=True)
    enforce_body_clearance(coat_skirt, [hero.body], min_gap=0.016, smooth_iters=3, pin_top_z=belt_z - 0.025)
    bottom_row_pts = [coat_skirt.data.vertices[v_s * (u_s + 1) + iu].co.copy() for iu in range(u_s + 1)]
    # Front split vertical leather trim edges + brass rivets!
    left_slit_pts = [coat_skirt.data.vertices[iv * (u_s + 1) + u_s].co.copy() for iv in range(v_s + 1)]
    right_slit_pts = [coat_skirt.data.vertices[iv * (u_s + 1) + 0].co.copy() for iv in range(v_s + 1)]
    solidify_and_apply(coat_skirt, 0.011, offset=1.0, smooth=True)
    hero.add_post_prop(coat_skirt)

    bm_slit = bmesh.new()
    for slit_pts in (left_slit_pts, right_slit_pts):
        off_pts = []
        for p in slit_pts:
            ov = Vector((p.x - pel_c.x, p.y - pel_c.y, 0.0)).normalized()
            off_pts.append(p + ov * 0.010)
        loft_tube(bm_slit, off_pts, [0.0085] * len(off_pts), segs=6, aspect_x=1.2, aspect_y=0.7)
        for ri in (2, 5):
            ov = Vector((off_pts[ri].x - pel_c.x, off_pts[ri].y - pel_c.y, 0.0)).normalized()
            hero.add_post_prop(add_sphere_part(f"RangerCoatRivet_{ri}_{int(off_pts[ri].x*100)}", off_pts[ri] + ov * 0.005, 0.0055, mat_brass, segs=6, rings=5))
    hero.add_post_prop(make_bmesh_obj("RangerCoatSlitTrim", bm_slit, mat_leather_dark, smooth=True))

    # Plush wolf-fur hem roll + shingled overlapping pointed wolf-fur locks along coat bottom!
    hem_roll_pts = []
    for p in bottom_row_pts:
        out_v = Vector((p.x - pel_c.x, p.y - pel_c.y, 0.0))
        out_v = out_v.normalized() if out_v.length > 1e-4 else pel_fwd
        hem_roll_pts.append(p + out_v * 0.010 + Vector((0, 0, 0.005)))
    bm_hemfur = bmesh.new()
    _add_plush_fur_roll(bm_hemfur, hem_roll_pts, [0.023] * len(hem_roll_pts), segs=9, ridge_freq=22.0, ridge_amp=0.28, closed=False, seed=31)
    hero.add_post_prop(make_bmesh_obj("RangerCoatFurHem", bm_hemfur, mat_fur_mid, smooth=True))

    bm_hem_locks = bmesh.new()
    rng_hf = random.Random(71)
    for k in range(len(hem_roll_pts)):
        p = hem_roll_pts[k]
        out_v = Vector((p.x - pel_c.x, p.y - pel_c.y, 0.0)).normalized()
        _add_shaggy_fur_clump(
            bm_hem_locks,
            p + out_v * 0.008 + Vector((0, 0, 0.010)),
            Vector((out_v.x * 0.22, out_v.y * 0.22, -0.96)),
            out_v,
            length=rng_hf.uniform(0.034, 0.048),
            width=0.028,
            thick=0.016,
            curl=0.22,
        )
    hero.add_post_prop(make_bmesh_obj("RangerCoatFurLocks", bm_hem_locks, mat_fur_light, smooth=True))

    # 15. Post-Pose LUSH MULTI-LAYERED SHAGGY WOLF-FUR SHOULDER MANTLE & COLLAR!
    sh_L = bones["uarm.L"]["head"]
    sh_R = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    sh_mid = (sh_L + sh_R) * 0.5
    sh_vec = sh_L - sh_R
    sh_dir = Vector((sh_vec.x, sh_vec.y, 0.0)).normalized()
    back_dir = Vector((-sh_dir.y, sh_dir.x, 0.0))
    if back_dir.y < 0:
        back_dir = -back_dir
    back_dir.normalize()

    collar_c = Vector((neck_p.x * 0.45 + sh_mid.x * 0.55, neck_p.y * 0.45 + sh_mid.y * 0.55, neck_p.z - 0.024))

    bm_mantle = bmesh.new()
    m_u, m_v = 28, 7
    mgrid = []
    for iv in range(m_v + 1):
        tv = iv / float(m_v)
        row = []
        for iu in range(m_u + 1):
            tu = (iu / float(m_u)) * 2.0 - 1.0
            ang = tu * math.radians(152.0)
            ca, sa = math.cos(ang), math.sin(ang)
            rx_m = 0.088 + 0.148 * (tv ** 0.90)
            ry_m = 0.082 + 0.105 * (tv ** 0.90)
            z_rise = 0.044 * (1.0 - tv) * (0.50 + 0.50 * max(0.0, ca))
            z_drop = -0.115 * (tv ** 1.08) * (0.76 + 0.36 * max(0.0, -ca))
            shag_w = 0.011 * math.sin(tu * math.pi * 11.0 + tv * 3.0) * (0.4 + 0.6 * tv)
            dir_m = back_dir * ca + sh_dir * sa
            rad_m = math.sqrt((rx_m * sa) ** 2 + (ry_m * ca) ** 2) + shag_w
            pt = collar_c + dir_m * rad_m + Vector((0, 0, z_rise + z_drop))
            row.append(bm_mantle.verts.new(pt))
        mgrid.append(row)
    for iv in range(m_v):
        for iu in range(m_u):
            bm_mantle.faces.new((mgrid[iv][iu], mgrid[iv][iu + 1], mgrid[iv + 1][iu + 1], mgrid[iv + 1][iu]))
    mantle_base = make_bmesh_obj("RangerFurMantleBase", bm_mantle, mat_fur_dark, smooth=True)
    enforce_body_clearance(mantle_base, [hero.body], min_gap=0.016, push_bias=Vector((0, 0, 0.35)), smooth_iters=3)
    tier_rows = [
        ([mantle_base.data.vertices[iv_idx * (m_u + 1) + iu].co.copy() for iu in range(m_u + 1)], rad_r, mat_f, freq, sd)
        for iv_idx, rad_r, mat_f, freq, sd in [
            (1, 0.034, mat_fur_mid,   16.0, 41),
            (4, 0.032, mat_fur_dark,  20.0, 47),
            (7, 0.028, mat_fur_mid,   24.0, 53),
        ]
    ]
    solidify_and_apply(mantle_base, 0.018, offset=1.0, smooth=True)
    hero.add_post_prop(mantle_base)

    rng_mf = random.Random(89)
    bm_m_locks_hi = bmesh.new()
    bm_m_locks_mid = bmesh.new()
    for ti, (pts_row, rad_r, mat_f, freq, sd) in enumerate(tier_rows):
        bm_tier = bmesh.new()
        rads_row = [rad_r * (0.78 + 0.28 * math.sin((k / float(len(pts_row) - 1)) * math.pi)) for k in range(len(pts_row))]
        _add_plush_fur_roll(bm_tier, pts_row, rads_row, segs=10, ridge_freq=freq, ridge_amp=0.30, closed=False, seed=sd)
        hero.add_post_prop(make_bmesh_obj(f"RangerFurMantleTier_{ti}", bm_tier, mat_f, smooth=True))

        # Dense shingled overlapping pointed wolf-fur locks cascading across mantle tiers!
        for k in range(0, len(pts_row), 1):
            p = pts_row[k]
            out_v = Vector((p.x - collar_c.x, p.y - collar_c.y, 0.0))
            out_v = out_v.normalized() if out_v.length > 1e-4 else back_dir
            t_dir = (out_v * (0.42 if ti < 2 else 0.28) + Vector((0, 0, -0.88))).normalized()
            out_n = (out_v * 0.82 + Vector((0, 0, 0.56))).normalized()
            target_bm = bm_m_locks_hi if ((k + ti) % 2 == 0) else bm_m_locks_mid
            _add_shaggy_fur_clump(
                target_bm,
                p + out_n * 0.010 + Vector((0, 0, 0.008)),
                t_dir,
                out_n,
                length=rng_mf.uniform(0.040, 0.058) * (0.88 if ti == 0 else 1.04),
                width=rng_mf.uniform(0.030, 0.039),
                thick=0.018,
                curl=0.26,
            )
    hero.add_post_prop(make_bmesh_obj("RangerFurMantleLocksHi", bm_m_locks_hi, mat_fur_light, smooth=True))
    hero.add_post_prop(make_bmesh_obj("RangerFurMantleLocksMid", bm_m_locks_mid, mat_fur_mid, smooth=True))

    # 16. Post-Pose Sweeping Weathered Green-Brown Cloak (cleanly UNDER back quiver!)
    cloak = build_flowing_cape(
        "RangerCloak",
        sh_L,
        sh_R,
        neck_p,
        mat_cloak,
        length=0.95,
        top_w_mult=0.86,
        bot_w=0.68,
        back_sweep=0.32,
        side_sway=0.18,
        folds=5,
        fold_amp=0.034,
        thickness=0.011,
        floor_clear=base_top_z + 0.065,
        shoulder_drape=False,
    )
    enforce_body_clearance(cloak, [hero.body, coat_skirt], min_gap=0.016, push_bias=back_dir, smooth_iters=3)
    hero.add_post_prop(cloak)

    # 17. Post-Pose TAUT BOWSTRING & DRAWN WOODEN BROADHEAD ARROW!
    nock_top = hero.get_posed_mesh_bounds(lambda n: n == "RangerBowNock_Top")["center"]
    nock_bot = hero.get_posed_mesh_bounds(lambda n: n == "RangerBowNock_Bot")["center"]
    rest_pt = hero.get_posed_mesh_bounds(lambda n: n == "RangerArrowRest")["center"]

    r_draw_fs = {FINGER_SETS["R"]["index"][1], FINGER_SETS["R"]["index"][2], FINGER_SETS["R"]["middle"][1]}
    draw_pt = _measure_body_fs_center(hero, r_draw_fs)
    aim_dir = (rest_pt - draw_pt).normalized()
    draw_nock = draw_pt + aim_dir * 0.012

    print(f"[RANGER CHECK] Bow Top->Bot: {(nock_top - nock_bot).normalized()} | Aim dir: {aim_dir} | Draw len: {(rest_pt - draw_nock).length:.3f}")

    bm_str = bmesh.new()
    for p_a, p_b in ((nock_top, draw_nock), (draw_nock, nock_bot)):
        loft_tube(bm_str, [p_a, p_a.lerp(p_b, 0.5), p_b], [0.0025, 0.0025, 0.0025], segs=6)
    hero.add_post_prop(make_bmesh_obj("RangerBowString", bm_str, mat_string, smooth=True))

    arrow_tip = rest_pt + aim_dir * 0.168
    for ao in _add_medieval_arrow(
        "RangerDrawnArrow",
        draw_nock,
        arrow_tip,
        mat_arrow_wood,
        mat_fletch_pale,
        mat_iron,
        radius=0.0049,
        fletch_len=0.084,
        broadhead=True,
    ):
        hero.add_post_prop(ao)

    # 18. Seat Soles Firmly on Circular Tabletop Base & Export at high WebGL2 fidelity!
    seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    all_objs = list(hero.all_objs) + list(base_objs)
    export_and_verify_mini("fantasy_ranger", all_objs, mobile_target_tris=10200)


# ===========================================================================
# 2. ENEMY WICKER FIEND — The Hollow Shepherd (Round 2 Diablo-Boss Horror!)
# ===========================================================================

def _add_gnarled_branch(bm, pts, rads, segs=8, twist_amp=0.0, seed=1, aspect_x=1.0, aspect_y=1.0):
    rng = random.Random(seed)
    j_pts = []
    n = len(pts)
    for i, p in enumerate(pts):
        if i == 0 or i == n - 1 or twist_amp <= 1e-6:
            j_pts.append(p.copy())
        else:
            t = i / float(n - 1)
            amp = twist_amp * math.sin(t * math.pi)
            j_pts.append(p + Vector((rng.uniform(-amp, amp), rng.uniform(-amp, amp), rng.uniform(-amp * 0.6, amp * 0.6))))
    loft_tube(bm, j_pts, rads, segs=segs, aspect_x=aspect_x, aspect_y=aspect_y)


def _add_root_limb_bundle(bm, p0, p1, r_start, r_end, strands=3, spread=0.022, twist_turns=0.55, seed=10):
    vec = p1 - p0
    if vec.length < 1e-4:
        return
    axis = vec.normalized()
    ref = Vector((0, 1, 0)) if abs(axis.y) < 0.85 else Vector((1, 0, 0))
    ax1 = ref.cross(axis).normalized()
    ax2 = axis.cross(ax1).normalized()

    n_seg = 9
    core_pts = [p0.lerp(p1, i / float(n_seg - 1)) for i in range(n_seg)]
    core_rads = [r_start + (r_end - r_start) * (i / float(n_seg - 1)) for i in range(n_seg)]
    loft_tube(bm, core_pts, core_rads, segs=8)

    rng = random.Random(seed)
    for si in range(strands):
        phase = 2.0 * math.pi * si / strands + rng.uniform(-0.25, 0.25)
        s_pts = []
        s_rads = []
        for i in range(n_seg):
            t = i / float(n_seg - 1)
            ang = phase + twist_turns * 2.0 * math.pi * t
            bulge = math.sin(t * math.pi)
            r_off = (r_start * (1.0 - t) + r_end * t) * 0.62 + spread * bulge
            c = p0.lerp(p1, t) + (ax1 * math.cos(ang) + ax2 * math.sin(ang)) * r_off
            s_pts.append(c)
            s_rads.append((r_start * (1.0 - t) + r_end * t) * (0.42 + 0.14 * bulge))
        loft_tube(bm, s_pts, s_rads, segs=6)


def _add_thorny_vine_spiral(bm, p0, p1, r_orbit_start, r_orbit_end, turns=1.8, vine_r=0.0085, phase=0.0, thorns=5):
    """Wrap a thin gnarled thorny briar vine spirally around a limb or shoulder with jagged thorns!"""
    vec = p1 - p0
    if vec.length < 1e-4:
        return
    axis = vec.normalized()
    ref = Vector((0, 1, 0)) if abs(axis.y) < 0.85 else Vector((1, 0, 0))
    ax1 = ref.cross(axis).normalized()
    ax2 = axis.cross(ax1).normalized()

    n_pts = 18
    pts = []
    rads = []
    out_dirs = []
    for i in range(n_pts):
        t = i / float(n_pts - 1)
        ang = phase + turns * 2.0 * math.pi * t
        out_d = ax1 * math.cos(ang) + ax2 * math.sin(ang)
        r_orb = r_orbit_start + (r_orbit_end - r_orbit_start) * t
        pts.append(p0.lerp(p1, t) + out_d * r_orb)
        rads.append(vine_r * (1.0 - 0.35 * t))
        out_dirs.append(out_d)
    loft_tube(bm, pts, rads, segs=5)

    # Sharp curved briar thorns along the vine!
    for ti in range(thorns):
        idx = int((ti + 1) * (n_pts - 2) / float(thorns + 1))
        tp0 = pts[idx]
        t_dir = (out_dirs[idx] * 0.85 + axis * 0.45).normalized()
        loft_tube(bm, [tp0, tp0 + t_dir * 0.022, tp0 + t_dir * 0.044 + axis * 0.012], [vine_r * 0.72, vine_r * 0.40, 0.0018], segs=4)


def _add_twine_coil(bm, center, axis, radius, height, coils=3, cord_r=0.0055):
    """Wrap tight occult hemp/leather binding coils around an antler beam or fork."""
    ax = axis.normalized()
    ref = Vector((0, 0, 1)) if abs(ax.z) < 0.88 else Vector((1, 0, 0))
    ax1 = ref.cross(ax).normalized()
    ax2 = ax.cross(ax1).normalized()
    n_pts = coils * 10 + 1
    pts = []
    for i in range(n_pts):
        t = i / float(n_pts - 1)
        ang = coils * 2.0 * math.pi * t
        c = center + ax * ((t - 0.5) * height) + (ax1 * math.cos(ang) + ax2 * math.sin(ang)) * radius
        pts.append(c)
    loft_tube(bm, pts, [cord_r] * n_pts, segs=5)


def build_enemy_wicker_fiend():
    clear_scene()
    objs = []

    # 1. Wide Boss Circular Plastic Tabletop Base (upgraded crypt flagstones, pebbles, skulls & femurs!)
    base_objs, base_top_z = build_fantasy_base("WickerFiend", radius=0.56, height=0.105, style="crypt_bones", seed=39)
    z0 = base_top_z

    # 2. Dark-Fantasy Weathered Wood, Wicker, Bleached Bone, Briar Vine & Multi-Tier Blazing Furnace Materials!
    mat_wicker_dark = make_pbr_mat("FiendWickerDark", "#362c22", metallic=0.02, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_wicker_mid  = make_pbr_mat("FiendWickerMid",  "#4e3f30", metallic=0.02, roughness=0.84, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_bark_char   = make_pbr_mat("FiendBarkChar",   "#241d17", metallic=0.02, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_vine_briar  = make_pbr_mat("FiendBriarVine",  "#2c3322", metallic=0.00, roughness=0.86, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_antler      = make_pbr_mat("FiendAntler",     "#5c4d3b", metallic=0.02, roughness=0.78, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_twine       = make_pbr_mat("FiendTwine",      "#6b5842", metallic=0.00, roughness=0.90, coat=0.0, specular=0.10, mobile_mat_type=0)
    mat_bone        = make_pbr_mat("FiendBone",       "#bfb296", metallic=0.00, roughness=0.80, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_bone_dark   = make_pbr_mat("FiendBoneDark",   "#877861", metallic=0.00, roughness=0.82, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_claw_wood   = make_pbr_mat("FiendClawWood",   "#3c3126", metallic=0.02, roughness=0.82, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_socket      = make_pbr_mat("FiendSocket",     "#0e0907", metallic=0.00, roughness=0.94, coat=0.0, specular=0.06, mobile_mat_type=0)
    mat_moss_cloth  = make_pbr_mat("FiendMossCloth",  "#2f3324", metallic=0.00, roughness=0.90, coat=0.0, specular=0.10, mobile_mat_type=0)
    mat_shroud      = make_pbr_mat("FiendShroud",     "#3b362b", metallic=0.00, roughness=0.92, coat=0.0, specular=0.10, mobile_mat_type=0)
    # 3-Tier Fiery Furnace Gradient: crimson-orange outer coals -> blazing orange mid -> incandescent yellow-white inner core!
    mat_ember_deep  = make_pbr_mat("FiendEmberDeep",  "#cc2b00", metallic=0.00, roughness=0.22, emission_hex="#d93200", emission_strength=2.0, mobile_mat_type=3)
    mat_ember_core  = make_pbr_mat("FiendEmberCore",  "#ff6208", metallic=0.00, roughness=0.18, emission_hex="#ff5e08", emission_strength=3.3, mobile_mat_type=3)
    mat_ember_white = make_pbr_mat("FiendEmberWhite", "#fff2b2", metallic=0.00, roughness=0.12, emission_hex="#ffe285", emission_strength=5.2, mobile_mat_type=3)
    mat_eye_ember   = make_pbr_mat("FiendEyeEmber",   "#ff5500", metallic=0.00, roughness=0.16, emission_hex="#ff5a0a", emission_strength=4.0, mobile_mat_type=3)

    # 3. Menacing Hunched Predator Landmarks (~1.32x human height)
    foot_L = Vector(( 0.26, -0.10, z0))
    foot_R = Vector((-0.26,  0.07, z0))
    hock_L = Vector(( 0.25,  0.07, z0 + 0.34))
    hock_R = Vector((-0.25,  0.22, z0 + 0.32))
    knee_L = Vector(( 0.27, -0.19, z0 + 0.67))
    knee_R = Vector((-0.27, -0.04, z0 + 0.65))
    hip_L  = Vector(( 0.16,  0.03, z0 + 0.96))
    hip_R  = Vector((-0.16,  0.05, z0 + 0.96))

    pelvis_c = Vector((0.0,  0.04, z0 + 0.97))
    waist_c  = Vector((0.0,  0.08, z0 + 1.15))
    chest_c  = Vector((0.0,  0.08, z0 + 1.42))
    hunch_c  = Vector((0.0,  0.02, z0 + 1.66))
    neck_end = Vector((0.0, -0.12, z0 + 1.66))

    sh_L = Vector(( 0.37, -0.03, z0 + 1.60))
    sh_R = Vector((-0.37, -0.03, z0 + 1.60))
    el_L = Vector(( 0.59,  0.02, z0 + 1.24))
    el_R = Vector((-0.61,  0.00, z0 + 1.26))
    wr_L = Vector(( 0.52, -0.28, z0 + 0.96))
    wr_R = Vector((-0.55, -0.26, z0 + 0.98))

    # 4. Heavy Rooted Digitigrade Legs, Splayed Clawed Root-Feet & Twisted Knee Spurs!
    bm_legs = bmesh.new()
    bm_legs_mid = bmesh.new()
    bm_vines = bmesh.new()
    for sgn, ft, hk, kn, hp, sd in [
        ( 1.0, foot_L, hock_L, knee_L, hip_L, 11),
        (-1.0, foot_R, hock_R, knee_R, hip_R, 23),
    ]:
        _add_root_limb_bundle(bm_legs, hp, kn, 0.094, 0.072, strands=4, spread=0.026, twist_turns=0.55, seed=sd)
        _add_root_limb_bundle(bm_legs, kn, hk, 0.064, 0.046, strands=3, spread=0.018, twist_turns=0.60, seed=sd + 3)
        _add_root_limb_bundle(bm_legs_mid, hk, ft + Vector((0, 0, 0.038)), 0.046, 0.054, strands=3, spread=0.016, twist_turns=0.45, seed=sd + 7)

        # Twisted multi-pronged jagged wood spurs erupting from outer knees & hocks!
        _add_gnarled_branch(
            bm_legs_mid,
            [kn + Vector((0, -0.03, -0.06)), kn + Vector((sgn * 0.025, -0.092, 0.02)), kn + Vector((sgn * 0.055, -0.085, 0.145))],
            [0.032, 0.040, 0.007],
            segs=7,
        )
        _add_gnarled_branch(
            bm_legs_mid,
            [kn + Vector((sgn * 0.05, -0.02, -0.02)), kn + Vector((sgn * 0.125, -0.05, 0.04)), kn + Vector((sgn * 0.165, -0.03, 0.115))],
            [0.022, 0.015, 0.004],
            segs=6,
        )
        _add_gnarled_branch(
            bm_legs,
            [hk + Vector((sgn * 0.02, 0.03, 0.01)), hk + Vector((sgn * 0.06, 0.11, 0.05)), hk + Vector((sgn * 0.08, 0.16, 0.12))],
            [0.022, 0.014, 0.004],
            segs=5,
        )
        # Thin thorny vine coiling around the shin!
        _add_thorny_vine_spiral(bm_vines, kn, hk, 0.076, 0.058, turns=1.6, vine_r=0.0075, phase=sgn * 0.8, thorns=4)

        for ang_deg, t_len, r_t in [(-36.0, 0.165, 0.030), (0.0, 0.185, 0.034), (36.0, 0.160, 0.030)]:
            ang = math.radians(ang_deg + sgn * 8.0)
            t_dir = Vector((math.sin(ang), -math.cos(ang), 0.0))
            p_a = ft + Vector((0, 0, 0.046))
            p_b = ft + t_dir * (t_len * 0.52) + Vector((0, 0, 0.034))
            p_c = ft + t_dir * (t_len * 0.90) + Vector((0, 0, 0.012))
            p_d = ft + t_dir * t_len + Vector((0, 0, 0.003))
            loft_tube(bm_legs, [p_a, p_b, p_c, p_d], [r_t, r_t * 0.78, r_t * 0.45, 0.006], segs=7)
        p_hb = ft + Vector((0, 0.02, 0.046))
        p_he = ft + Vector((sgn * 0.02, 0.125, 0.008))
        loft_tube(bm_legs_mid, [p_hb, p_hb.lerp(p_he, 0.5) + Vector((0, 0, 0.014)), p_he], [0.030, 0.022, 0.007], segs=6)

    objs.append(make_bmesh_obj("FiendLegsDark", bm_legs, mat_wicker_dark, smooth=True))
    objs.append(make_bmesh_obj("FiendLegsMid", bm_legs_mid, mat_wicker_mid, smooth=True))

    # 5. Woven Pelvis, Carved Bone Talisman Buckle & Ragged Moss-Encrusted Burial Shroud Strips!
    bm_pel = bmesh.new()
    p_segs = 18
    for z_ring, rx_p, ry_p, rad_r in [
        (z0 + 0.93, 0.185, 0.125, 0.045),
        (z0 + 1.02, 0.175, 0.120, 0.040),
        (z0 + 1.11, 0.145, 0.102, 0.034),
    ]:
        ring_pts = [
            Vector((
                pelvis_c.x + math.cos(2.0 * math.pi * k / p_segs) * rx_p,
                pelvis_c.y + math.sin(2.0 * math.pi * k / p_segs) * ry_p,
                z_ring + 0.014 * math.sin(6.0 * math.pi * k / p_segs),
            ))
            for k in range(p_segs + 1)
        ]
        loft_tube(bm_pel, ring_pts, [rad_r] * len(ring_pts), segs=7, cap_start=False, cap_end=False)
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_pel,
            [Vector((sgn * 0.15, -0.09, z0 + 1.09)), Vector((0.0, -0.135, z0 + 0.96)), Vector((-sgn * 0.15, -0.08, z0 + 0.90))],
            [0.024, 0.028, 0.022],
            segs=7,
        )
    objs.append(make_bmesh_obj("FiendPelvisWicker", bm_pel, mat_wicker_dark, smooth=True))

    sig_c = Vector((0.0, -0.125, z0 + 0.97))
    objs.append(add_sphere_part("FiendPelvisMedallion", sig_c, 1.0, mat_bone_dark, segs=12, rings=10, scale_vec=(0.068, 0.028, 0.078)))
    bm_sig = bmesh.new()
    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_sig,
            [sig_c + Vector((sgn * 0.020, -0.022, 0.036)), sig_c + Vector((sgn * 0.052, -0.026, 0.072)), sig_c + Vector((sgn * 0.040, -0.022, 0.112))],
            [0.011, 0.008, 0.004],
            segs=6,
        )
    objs.append(make_bmesh_obj("FiendPelvisSigilHorns", bm_sig, mat_bone, smooth=True))

    def _add_tattered_strip(bm_t, p_start, dlen, wt, swx, fout, ref_c):
        v_s = 8
        s_rows = []
        for iv in range(v_s + 1):
            tv = iv / float(v_s)
            # Jagged torn cloth taper toward bottom tip
            w_cur = wt * (1.0 - 0.78 * (tv ** 1.25)) * (0.88 + 0.12 * math.sin(tv * math.pi * 3.0))
            cx = p_start.x + swx * (tv ** 1.15) + 0.016 * math.sin(tv * math.pi * 2.2 + p_start.x * 8.0)
            cy = p_start.y + fout * (tv ** 0.95) + 0.014 * math.cos(tv * math.pi * 1.9)
            cz = p_start.z - dlen * tv
            t_dir = Vector((cy - ref_c.y, -(cx - ref_c.x), 0.0))
            t_dir = t_dir.normalized() if t_dir.length > 1e-4 else Vector((1, 0, 0))
            s_rows.append([
                bm_t.verts.new(Vector((cx, cy, cz)) - t_dir * (w_cur * 0.5)),
                bm_t.verts.new(Vector((cx, cy, cz)) + t_dir * (w_cur * 0.5)),
            ])
        for iv in range(v_s):
            bm_t.faces.new((s_rows[iv][0], s_rows[iv][1], s_rows[iv + 1][1], s_rows[iv + 1][0]))

    bm_loin = bmesh.new()
    bm_shroud = bmesh.new()
    for idx, (lx, ly, lz, dlen, wt, swx, fout, use_shroud) in enumerate([
        ( 0.00, -0.125, z0 + 0.94, 0.58, 0.074,  0.02, -0.062, False),
        ( 0.08, -0.112, z0 + 0.94, 0.52, 0.054,  0.06, -0.050, True),
        (-0.08, -0.112, z0 + 0.94, 0.54, 0.054, -0.06, -0.050, True),
        ( 0.18,  0.010, z0 + 0.96, 0.50, 0.060,  0.12,  0.015, False),
        (-0.18,  0.010, z0 + 0.96, 0.52, 0.060, -0.12,  0.015, False),
        ( 0.07,  0.130, z0 + 0.95, 0.56, 0.068,  0.04,  0.072, True),
        (-0.07,  0.130, z0 + 0.95, 0.58, 0.068, -0.04,  0.072, False),
        # Ragged moss-encrusted burial shroud strips draping from hunched shoulders & elbows!
        ( 0.42,  0.04,  z0 + 1.54, 0.44, 0.062,  0.08,  0.065, True),
        (-0.42,  0.04,  z0 + 1.54, 0.46, 0.062, -0.08,  0.065, True),
        ( 0.58,  0.04,  z0 + 1.22, 0.36, 0.048,  0.05,  0.055, False),
        (-0.60,  0.02,  z0 + 1.24, 0.38, 0.048, -0.05,  0.055, False),
    ]):
        _add_tattered_strip(bm_shroud if use_shroud else bm_loin, Vector((lx, ly, lz)), dlen, wt, swx, fout, pelvis_c)

    loin_obj = make_bmesh_obj("FiendLoinStrands", bm_loin, mat_moss_cloth, smooth=True)
    solidify_and_apply(loin_obj, 0.009, offset=0.0, smooth=True)
    objs.append(loin_obj)
    shroud_obj = make_bmesh_obj("FiendBurialShrouds", bm_shroud, mat_shroud, smooth=True)
    solidify_and_apply(shroud_obj, 0.008, offset=0.0, smooth=True)
    objs.append(shroud_obj)

    # 6. Hunched Twisted Spine, Woven Wicker Ribcage & 3-TIER BLAZING YELLOW-WHITE / ORANGE EMBER FURNACE!
    furnace_c = Vector((0.0, -0.018, z0 + 1.36))
    # Outer deep crimson-orange ember mass
    objs.append(add_sphere_part("FiendEmberCoreMain", furnace_c, 1.0, mat_ember_deep, segs=14, rings=12, scale_vec=(0.130, 0.108, 0.178)))
    # Blazing mid-orange fire chamber
    objs.append(add_sphere_part("FiendEmberHotHeart", furnace_c + Vector((0.0, -0.022, 0.012)), 1.0, mat_ember_core, segs=12, rings=10, scale_vec=(0.095, 0.092, 0.132)))
    # Incandescent YELLOW-WHITE inner furnace heart blazing brightly through center rib gap!
    objs.append(add_sphere_part("FiendEmberWhiteCore", furnace_c + Vector((0.0, -0.056, 0.018)), 1.0, mat_ember_white, segs=12, rings=10, scale_vec=(0.054, 0.072, 0.090)))
    rng_e = random.Random(91)
    for ei in range(12):
        ea = rng_e.uniform(-1.15, 1.15)
        ez = rng_e.uniform(-0.12, 0.13)
        ep = furnace_c + Vector((math.sin(ea) * 0.104, -math.cos(ea) * 0.094, ez))
        er = rng_e.uniform(0.020, 0.036)
        emat = mat_ember_white if (abs(ea) < 0.35 and abs(ez) < 0.06) else (mat_ember_core if ei % 2 == 0 else mat_ember_deep)
        objs.append(add_sphere_part(f"FiendEmberCoal_{ei}", ep, er, emat, segs=8, rings=6, scale_vec=(1.0, 0.9, 1.15)))

    bm_rib_dark = bmesh.new()
    bm_rib_mid = bmesh.new()
    spine_pts = [
        pelvis_c + Vector((0.0, 0.05, 0.0)),
        waist_c  + Vector((0.0, 0.10, 0.0)),
        chest_c  + Vector((0.0, 0.15, 0.0)),
        hunch_c  + Vector((0.0, 0.09, 0.0)),
        neck_end + Vector((0.0, 0.08, 0.06)),
    ]
    loft_tube(bm_rib_dark, spine_pts, [0.076, 0.064, 0.078, 0.090, 0.068], segs=9)
    for sgn in (-1.0, 1.0):
        cord_pts = [p + Vector((sgn * 0.064 * (0.7 + 0.4 * math.sin(i * 0.9)), 0.036, 0.0)) for i, p in enumerate(spine_pts)]
        loft_tube(bm_rib_mid, cord_pts, [0.036, 0.030, 0.038, 0.044, 0.028], segs=7)
    # Jagged dorsal wood-bone spine spikes rising down the hunched back!
    for di in range(6):
        t_sp = 0.18 + di * 0.14
        sp_idx = min(len(spine_pts) - 2, int(t_sp * (len(spine_pts) - 1)))
        sp_p = spine_pts[sp_idx].lerp(spine_pts[sp_idx + 1], (t_sp * (len(spine_pts) - 1)) % 1.0)
        loft_tube(
            bm_rib_mid,
            [sp_p + Vector((0, 0.04, 0)), sp_p + Vector((0, 0.13, 0.04)), sp_p + Vector((0, 0.19, 0.11))],
            [0.022, 0.013, 0.003],
            segs=5,
        )

    # 6 Pairs of Curved Wicker/Root Ribs framing the blazing furnace core
    rib_specs = [
        (z0 + 1.60, z0 + 1.54, 0.30, -0.175, 0.012, 0.026),
        (z0 + 1.51, z0 + 1.46, 0.29, -0.188, 0.030, 0.024),
        (z0 + 1.42, z0 + 1.37, 0.27, -0.185, 0.042, 0.023),
        (z0 + 1.33, z0 + 1.28, 0.24, -0.172, 0.038, 0.022),
        (z0 + 1.24, z0 + 1.19, 0.21, -0.155, 0.026, 0.021),
        (z0 + 1.16, z0 + 1.12, 0.17, -0.132, 0.016, 0.020),
    ]
    for ri, (zs, zf, wx, fy, gx, r_rib) in enumerate(rib_specs):
        target_bm = bm_rib_dark if (ri % 2 == 0) else bm_rib_mid
        for sgn in (-1.0, 1.0):
            p0 = Vector((sgn * 0.048, 0.155, zs))
            p1 = Vector((sgn * (wx * 0.90), 0.10, zs - 0.01))
            p2 = Vector((sgn * wx, -0.06, (zs + zf) * 0.5))
            p3 = Vector((sgn * (wx * 0.72), fy, zf + 0.005))
            p4 = Vector((sgn * gx, fy + 0.020, zf - 0.018))
            loft_tube(
                target_bm,
                [p0, p1, p2, p3, p4],
                [r_rib * 1.15, r_rib * 1.05, r_rib, r_rib * 0.90, r_rib * 0.56],
                segs=7,
                aspect_x=1.25,
                aspect_y=0.72,
            )

    for sgn in (-1.0, 1.0):
        loft_tube(
            bm_rib_dark,
            [
                sh_L if sgn > 0 else sh_R,
                Vector((sgn * 0.18, -0.155, z0 + 1.54)),
                Vector((sgn * 0.03, -0.182, z0 + 1.46)),
                Vector((-sgn * 0.05, -0.172, z0 + 1.28)),
                Vector((-sgn * 0.13, -0.110, z0 + 1.08)),
            ],
            [0.044, 0.028, 0.018, 0.018, 0.026],
            segs=7,
        )
        for bi in range(3):
            zb0 = z0 + 1.12 + bi * 0.15
            zb1 = z0 + 1.30 + bi * 0.15
            loft_tube(
                bm_rib_mid,
                [
                    Vector((sgn * 0.18, 0.10, zb0)),
                    Vector((sgn * 0.27, -0.03, (zb0 + zb1) * 0.5)),
                    Vector((sgn * 0.21, -0.14, zb1)),
                ],
                [0.016, 0.017, 0.014],
                segs=6,
            )

    # Massive hunched bark-and-bramble shoulder cowl + crooked forest branches + spiraling shoulder vines!
    bm_bramble = bmesh.new()
    rng_br = random.Random(114)
    for ci in range(7):
        u = (ci / 6.0) * 2.0 - 1.0
        ang = u * math.radians(110.0)
        p_c0 = Vector((math.sin(ang) * 0.22, 0.12 + math.cos(ang) * 0.06, z0 + 1.55))
        p_c1 = Vector((math.sin(ang) * 0.20, -0.02 + math.cos(ang) * 0.08, z0 + 1.72))
        p_c2 = Vector((math.sin(ang) * 0.14, -0.10 + math.cos(ang) * 0.04, z0 + 1.80))
        loft_tube(bm_rib_dark, [p_c0, p_c1, p_c2], [0.056, 0.048, 0.022], segs=7)

    # Thorny briar vine weaving across the hunched shoulders & collarbone!
    _add_thorny_vine_spiral(bm_vines, sh_R + Vector((0, -0.04, 0.04)), sh_L + Vector((0, -0.04, 0.04)), 0.065, 0.065, turns=2.2, vine_r=0.0085, phase=0.4, thorns=8)

    for sgn, sh_p in ((1.0, sh_L), (-1.0, sh_R)):
        for si in range(4):
            p_a = Vector((sgn * 0.10, 0.12, z0 + 1.68 - si * 0.045))
            p_b = sh_p + Vector((sgn * 0.04, -0.02 + si * 0.035, 0.06 - si * 0.04))
            p_c = sh_p + Vector((sgn * 0.14, -0.04 + si * 0.045, -0.08 - si * 0.035))
            loft_tube(bm_rib_dark, [p_a, p_b, p_c], [0.054, 0.064, 0.030], segs=7)

        for ti in range(9):
            frac = ti / 8.0
            base_t = Vector((
                sgn * (0.14 + 0.26 * frac),
                0.10 - 0.14 * frac + rng_br.uniform(-0.02, 0.02),
                z0 + 1.72 - 0.12 * frac,
            ))
            out_x = sgn * rng_br.uniform(0.18, 0.36)
            out_y = rng_br.uniform(-0.08, 0.12)
            out_z = rng_br.uniform(0.18, 0.40)
            p1 = base_t + Vector((out_x * 0.42, out_y * 0.40, out_z * 0.35)) + Vector((rng_br.uniform(-0.04, 0.04), rng_br.uniform(-0.03, 0.03), 0.03))
            p2 = base_t + Vector((out_x * 0.80, out_y * 0.72, out_z * 0.72)) + Vector((sgn * 0.03, -0.03, 0.02))
            p3 = base_t + Vector((out_x * 0.96, out_y - 0.04, out_z * 1.05))
            r_b = rng_br.uniform(0.017, 0.026)
            loft_tube(bm_bramble, [base_t, p1, p2, p3], [r_b, r_b * 0.72, r_b * 0.42, 0.004], segs=6)
            if ti % 2 == 0:
                ft1 = p1.lerp(p2, 0.5)
                ft2 = ft1 + Vector((sgn * rng_br.uniform(0.08, 0.16), rng_br.uniform(-0.06, 0.06), rng_br.uniform(0.09, 0.18)))
                loft_tube(bm_bramble, [ft1, ft1.lerp(ft2, 0.5) + Vector((0, -0.02, 0.03)), ft2], [r_b * 0.50, r_b * 0.28, 0.003], segs=5)

    objs.append(make_bmesh_obj("FiendTorsoDark", bm_rib_dark, mat_wicker_dark, smooth=True))
    objs.append(make_bmesh_obj("FiendTorsoMid", bm_rib_mid, mat_wicker_mid, smooth=True))
    objs.append(make_bmesh_obj("FiendShoulderBrambles", bm_bramble, mat_bark_char, smooth=True))

    # 7. LONG GNARLED ARMS + SPIRALING THORNY VINE TENDRILS + TWISTED ELBOW SPURS + ENORMOUS CLAWS!
    bm_arms = bmesh.new()
    bm_claws = bmesh.new()
    bm_claw_tips = bmesh.new()
    for sgn, sh_p, el_p, wr_p, sd in [
        ( 1.0, sh_L, el_L, wr_L, 31),
        (-1.0, sh_R, el_R, wr_R, 47),
    ]:
        _add_root_limb_bundle(bm_arms, sh_p, el_p, 0.078, 0.060, strands=4, spread=0.022, twist_turns=0.55, seed=sd)
        _add_root_limb_bundle(bm_arms, el_p, wr_p, 0.058, 0.044, strands=4, spread=0.018, twist_turns=0.65, seed=sd + 5)

        # Thin thorny briar vine tendrils spiraling tightly up both forearms & upper arms!
        _add_thorny_vine_spiral(bm_vines, wr_p, el_p, 0.054, 0.072, turns=2.0, vine_r=0.0082, phase=sgn * 0.6, thorns=6)
        _add_thorny_vine_spiral(bm_vines, el_p, sh_p, 0.070, 0.088, turns=1.4, vine_r=0.0085, phase=sgn * 2.1, thorns=4)

        # Multi-pronged twisted wood/bark elbow spurs!
        el_spur_dir = Vector((sgn * 0.78, 0.45, 0.44)).normalized()
        loft_tube(bm_arms, [el_p, el_p + el_spur_dir * 0.11, el_p + el_spur_dir * 0.24 + Vector((0, 0, 0.05))], [0.028, 0.016, 0.004], segs=6)
        loft_tube(bm_arms, [el_p + Vector((0, 0, -0.05)), el_p + el_spur_dir * 0.14 + Vector((0, 0.02, -0.04))], [0.020, 0.004], segs=5)
        loft_tube(bm_arms, [el_p.lerp(wr_p, 0.42), el_p.lerp(wr_p, 0.42) + Vector((sgn * 0.15, 0.05, 0.09))], [0.018, 0.004], segs=5)

        arm_dir = (wr_p - el_p).normalized()
        hand_fwd = (arm_dir * 0.45 + Vector((-sgn * 0.18, -0.78, -0.40))).normalized()
        hand_in = Vector((-sgn * 0.88, -0.38, 0.0)).normalized()
        hand_up = hand_fwd.cross(hand_in).normalized()
        if hand_up.z < 0:
            hand_up = -hand_up
        palm_end = wr_p + hand_fwd * 0.115
        loft_tube(bm_arms, [wr_p, wr_p.lerp(palm_end, 0.5), palm_end], [0.045, 0.056, 0.048], segs=8, aspect_x=1.28, aspect_y=0.72)

        finger_specs = [
            ( 0.048,  0.006, 0.125, 0.125, 0.017),
            ( 0.016, -0.006, 0.142, 0.142, 0.018),
            (-0.018, -0.008, 0.135, 0.135, 0.017),
            (-0.050,  0.006, 0.112, 0.112, 0.015),
        ]
        for s_up, s_in, l1, l2, r0 in finger_specs:
            f0 = palm_end + hand_up * s_up + hand_in * s_in
            f_out = (hand_fwd * 0.72 + hand_up * (s_up * 4.2) - hand_in * 0.15).normalized()
            f1 = f0 + f_out * l1
            f_curl = (hand_fwd * 0.22 + hand_in * 0.86 + Vector((0, 0, -0.42))).normalized()
            f2 = f1 + f_curl * l2
            loft_tube(bm_claws, [f0, f0.lerp(f1, 0.55), f1], [r0, r0 * 0.84, r0 * 0.68], segs=6)
            loft_tube(bm_claw_tips, [f1, f1.lerp(f2, 0.52), f2], [r0 * 0.68, r0 * 0.42, 0.003], segs=6)
        th0 = wr_p + hand_fwd * 0.055 + hand_in * 0.045 + hand_up * 0.025
        th1 = th0 + (hand_in * 0.72 + hand_fwd * 0.48 + hand_up * 0.22).normalized() * 0.095
        th2 = th1 + (hand_fwd * 0.60 + hand_in * 0.48 + Vector((0, 0, -0.48))).normalized() * 0.095
        loft_tube(bm_claws, [th0, th1], [0.018, 0.013], segs=6)
        loft_tube(bm_claw_tips, [th1, th1.lerp(th2, 0.5), th2], [0.013, 0.008, 0.003], segs=6)

    objs.append(make_bmesh_obj("FiendArms", bm_arms, mat_wicker_dark, smooth=True))
    objs.append(make_bmesh_obj("FiendThornyVines", bm_vines, mat_vine_briar, smooth=True))
    objs.append(make_bmesh_obj("FiendClawFingers", bm_claws, mat_claw_wood, smooth=True))
    objs.append(make_bmesh_obj("FiendClawTips", bm_claw_tips, mat_bone_dark, smooth=True))

    # 8. DIABLO-BOSS BLEACHED STAG SKULL (CRACKED SUTURE, SHARP BROW, TEETH) + OCCULT ANTLERS & BONE FETISHES!
    bm_neck = bmesh.new()
    _add_root_limb_bundle(bm_neck, hunch_c + Vector((0, 0.04, -0.02)), neck_end + Vector((0, 0.02, 0.02)), 0.092, 0.072, strands=4, spread=0.020, twist_turns=0.5, seed=61)
    objs.append(make_bmesh_obj("FiendNeck", bm_neck, mat_wicker_dark, smooth=True))

    skull_o = neck_end + Vector((0.0, -0.085, 0.085))
    pitch_m = rot_deg(15.0, 0.0, 0.0)
    s_fwd = pitch_m @ Vector((0.0, -1.0, 0.0))
    s_up  = pitch_m @ Vector((0.0,  0.0, 1.0))
    s_rt  = Vector((1.0, 0.0, 0.0))

    def _sk(x, y, z):
        return skull_o + s_rt * x + s_fwd * y + s_up * z

    # 8a. Sharper, Deeper Sculpted Bleached Stag Cranium + Elongated Snout
    bm_skull = bmesh.new()
    sk_stations = [
        (-0.115, 0.078, 0.082, 0.056,  0.026, 0.000, 0.014),
        (-0.045, 0.110, 0.108, 0.072,  0.032, 0.006, 0.018),
        ( 0.028, 0.130, 0.116, 0.074,  0.022, 0.036, 0.022),
        ( 0.095, 0.090, 0.084, 0.062, -0.006, 0.040, 0.024),
        ( 0.175, 0.056, 0.056, 0.046, -0.036, 0.016, 0.018),
        ( 0.265, 0.038, 0.034, 0.032, -0.064, 0.005, 0.012),
        ( 0.318, 0.021, 0.014, 0.016, -0.076, 0.000, 0.004),
    ]
    sk_segs = 18
    sk_rings = []
    for sy, rx, rzt, rzb, zs, pinch, rsharp in sk_stations:
        ring = []
        for k in range(sk_segs):
            a = 2.0 * math.pi * k / sk_segs
            ca, sa = math.cos(a), math.sin(a)
            rz = rzt if sa >= 0 else rzb
            p_fac = pinch * (max(0.0, 1.0 - abs(sa) * 1.45)) if abs(ca) > 0.35 else 0.0
            crest = rsharp * (max(0.0, sa) ** 3)
            palate = 0.014 * (max(0.0, -sa) ** 3) if sy > 0.08 else 0.0
            px = ca * max(0.010, rx - p_fac)
            pz = zs + sa * rz + crest + palate
            ring.append(bm_skull.verts.new(_sk(px, sy, pz)))
        sk_rings.append(ring)
    for ri in range(len(sk_rings) - 1):
        ra, rb = sk_rings[ri], sk_rings[ri + 1]
        for k in range(sk_segs):
            nk = (k + 1) % sk_segs
            bm_skull.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_skull.faces.new(list(reversed(sk_rings[0])))
    bm_skull.faces.new(sk_rings[-1])

    # Razor-Sharp Overhanging Supraorbital Brow Ridges & Deep Gaunt Cheekbones!
    for sgn in (-1.0, 1.0):
        brow_pts = [
            _sk(sgn * 0.028,  0.105,  0.066),
            _sk(sgn * 0.098,  0.064,  0.104),
            _sk(sgn * 0.146,  0.018,  0.072),
            _sk(sgn * 0.136,  0.016,  0.006),
            _sk(sgn * 0.102,  0.056, -0.024),
            _sk(sgn * 0.056,  0.130, -0.036),
        ]
        loft_tube(bm_skull, brow_pts, [0.015, 0.026, 0.026, 0.020, 0.017, 0.013], segs=7, aspect_x=1.25, aspect_y=0.72)

    # Prominent Jagged Upper Bone Teeth/Molars + Gaunt Lower Jawbone!
    bm_skull_dark = bmesh.new()
    for sgn in (-1.0, 1.0):
        jaw_pts = [
            _sk(sgn * 0.068, -0.010, -0.052),
            _sk(sgn * 0.054,  0.080, -0.088),
            _sk(sgn * 0.028,  0.185, -0.114),
        ]
        loft_tube(bm_skull_dark, jaw_pts, [0.016, 0.013, 0.009], segs=6)
        # 5 Sharp Skeletal Upper Teeth & Molars along each side of the stag snout!
        for ty, tz, tlen, trad in [
            (0.098, -0.048, 0.022, 0.0075),
            (0.132, -0.056, 0.025, 0.0072),
            (0.168, -0.066, 0.026, 0.0070),
            (0.205, -0.078, 0.022, 0.0062),
            (0.240, -0.086, 0.017, 0.0052),
        ]:
            t0 = _sk(sgn * (0.048 - (ty - 0.10) * 0.16), ty, tz)
            t1 = t0 - s_up * tlen + s_fwd * 0.004
            loft_tube(bm_skull, [t0, t0.lerp(t1, 0.5), t1], [trad, trad * 0.72, 0.0018], segs=5)

    objs.append(make_bmesh_obj("FiendStagSkull", bm_skull, mat_bone, smooth=True))
    objs.append(make_bmesh_obj("FiendStagSkullDark", bm_skull_dark, mat_bone_dark, smooth=True))

    # Sculpted Cracked Skull Suture Line & Forehead Fracture (zigzag dark fissure right down the cranium & nasal bridge!)
    bm_crack = bmesh.new()
    suture_pts = [
        _sk( 0.000, -0.045,  0.140),
        _sk( 0.010,  0.005,  0.146),
        _sk(-0.009,  0.050,  0.128),
        _sk( 0.008,  0.095,  0.096),
        _sk(-0.006,  0.145,  0.056),
        _sk( 0.004,  0.195,  0.014),
    ]
    loft_tube(bm_crack, suture_pts, [0.0055, 0.0075, 0.0085, 0.0075, 0.0060, 0.0040], segs=5)
    # Branching hairline fracture over left brow!
    loft_tube(bm_crack, [suture_pts[2], _sk(0.036, 0.062, 0.118), _sk(0.068, 0.068, 0.106)], [0.0065, 0.0050, 0.0025], segs=5)
    objs.append(make_bmesh_obj("FiendSkullSutureCrack", bm_crack, mat_socket, smooth=False))

    # 8b. Deep Angular Dark Hollow Eye Orbits + Glowing Fiery Ember Pinpoint Eyes + Nasal/Mouth Hollows
    for sgn, lbl in ((1.0, "L"), (-1.0, "R")):
        sock_c = _sk(sgn * 0.094, 0.050, 0.032)
        sock_rot = rot_deg(15.0, sgn * 18.0, sgn * -24.0)
        objs.append(add_sphere_part(f"FiendEyeSocket_{lbl}", sock_c, 1.0, mat_socket, segs=10, rings=8, scale_vec=(0.032, 0.044, 0.035), rot_mat=sock_rot))
        eye_c = _sk(sgn * 0.104, 0.086, 0.032)
        objs.append(add_sphere_part(f"FiendEyeEmber_{lbl}", eye_c, 0.0145, mat_eye_ember, segs=10, rings=8))

    objs.append(add_sphere_part("FiendNasalCavity", _sk(0.0, 0.258, -0.042), 1.0, mat_socket, segs=8, rings=6, scale_vec=(0.018, 0.048, 0.016), rot_mat=pitch_m))
    objs.append(add_sphere_part("FiendMouthHollow", _sk(0.0, 0.095, -0.074), 1.0, mat_socket, segs=8, rings=6, scale_vec=(0.046, 0.075, 0.032), rot_mat=pitch_m))

    # 8c. MASSIVE CATHEDRAL STAG ANTLERS + OCCULT TWINE WRAPS + DANGLING BONE FETISH CHARMS!
    bm_ant = bmesh.new()
    bm_twine = bmesh.new()
    bm_fetish = bmesh.new()
    for sgn in (-1.0, 1.0):
        a0 = _sk(sgn * 0.062, -0.008, 0.098)
        a1 = _sk(sgn * 0.185, -0.025, 0.215)
        a2 = _sk(sgn * 0.355, -0.020, 0.345)
        a3 = _sk(sgn * 0.495,  0.045, 0.495)
        a4 = _sk(sgn * 0.525,  0.125, 0.655)
        a5 = _sk(sgn * 0.455,  0.195, 0.775)
        loft_tube(bm_ant, [a0, a1, a2, a3, a4, a5], [0.040, 0.031, 0.026, 0.021, 0.014, 0.004], segs=8)

        # Tines 1..6
        bt1 = a1 + Vector((sgn * 0.045, -0.125, 0.065))
        bt2 = bt1 + Vector((sgn * 0.018, -0.105, 0.135))
        loft_tube(bm_ant, [a1, bt1, bt2], [0.022, 0.014, 0.004], segs=7)

        bz1 = a2 + Vector((sgn * 0.145, -0.075, 0.085))
        bz2 = bz1 + Vector((sgn * 0.095, -0.065, 0.165))
        loft_tube(bm_ant, [a2, bz1, bz2], [0.020, 0.013, 0.004], segs=7)

        tz0 = a2.lerp(a3, 0.62)
        tz1 = tz0 + Vector((-sgn * 0.085, -0.055, 0.145))
        tz2 = tz1 + Vector((-sgn * 0.105, -0.035, 0.155))
        loft_tube(bm_ant, [tz0, tz1, tz2], [0.018, 0.012, 0.004], segs=6)

        rf0 = a3.lerp(a4, 0.45)
        rf1 = rf0 + Vector((sgn * 0.125, 0.030, 0.115))
        rf2 = rf1 + Vector((sgn * 0.085, 0.010, 0.145))
        loft_tube(bm_ant, [rf0, rf1, rf2], [0.016, 0.011, 0.004], segs=6)

        ct1 = a4 + Vector((sgn * 0.015, -0.115, 0.110))
        ct2 = ct1 + Vector((-sgn * 0.035, -0.065, 0.115))
        loft_tube(bm_ant, [a4, ct1, ct2], [0.013, 0.009, 0.003], segs=6)

        bk1 = a3 + Vector((sgn * 0.065, 0.130, 0.105))
        bk2 = bk1 + Vector((sgn * 0.035, 0.075, 0.120))
        loft_tube(bm_ant, [a3, bk1, bk2], [0.014, 0.009, 0.003], segs=6)

        # Occult Hemp/Leather Twine Binding Coils wrapped tightly around antler pedicle & mid-beam forks!
        _add_twine_coil(bm_twine, a0.lerp(a1, 0.35), (a1 - a0), 0.038, 0.048, coils=3, cord_r=0.0060)
        _add_twine_coil(bm_twine, a1.lerp(a2, 0.55), (a2 - a1), 0.031, 0.045, coils=3, cord_r=0.0055)
        _add_twine_coil(bm_twine, a2.lerp(a3, 0.55), (a3 - a2), 0.026, 0.042, coils=3, cord_r=0.0050)

        # 3 Dangling Occult Bone Fetish Charms hanging vertically from each branching antler!
        charm_anchors = [
            (a1.lerp(a2, 0.55), 0.115, 0.088, True),   # inner beam bone cross-fetish + tiny skull bead
            (a2.lerp(a3, 0.55), 0.145, 0.095, False),  # mid beam hanging rib-splinter charm
            (bz1,               0.110, 0.078, True),   # outer bez-tine bone fetish charm
        ]
        for anc, cord_len, bone_len, has_cross in charm_anchors:
            c_bot = anc - Vector((0, 0, cord_len))
            loft_tube(bm_twine, [anc, anc.lerp(c_bot, 0.5), c_bot], [0.0045, 0.0040, 0.0040], segs=5)
            # Tiny hanging bone talisman bead & tapered bone splinter!
            b_bot = c_bot - Vector((0, 0, bone_len))
            loft_tube(bm_fetish, [c_bot + Vector((0, 0, 0.008)), c_bot - Vector((0, 0, bone_len * 0.45)), b_bot], [0.011, 0.013, 0.0045], segs=6)
            if has_cross:
                # Tiny lashed occult bone crossbar forming a pagan charm!
                cross_c = c_bot - Vector((0, 0, bone_len * 0.30))
                loft_tube(bm_fetish, [cross_c - Vector((0.028, 0, 0)), cross_c, cross_c + Vector((0.028, 0, 0))], [0.005, 0.008, 0.005], segs=5)

    objs.append(make_bmesh_obj("FiendAntlers", bm_ant, mat_antler, smooth=True))
    objs.append(make_bmesh_obj("FiendAntlerTwine", bm_twine, mat_twine, smooth=True))
    objs.append(make_bmesh_obj("FiendAntlerFetishes", bm_fetish, mat_bone, smooth=True))

    # 9. Seat Rooted Feet Firmly on Boss Circular Crypt Base & Export (high detail 11000 tris!)
    seat_objs_on_base(objs, base_top_z, sink=0.006)
    all_objs = list(objs) + list(base_objs)
    export_and_verify_mini("enemy_wicker_fiend", all_objs, mobile_target_tris=11000)


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    argv = sys.argv
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    targets = set(a.lower() for a in args) if args else {"ranger", "boss"}

    if "ranger" in targets or "fantasy_ranger" in targets:
        build_fantasy_ranger()
    if "boss" in targets or "enemy_wicker_fiend" in targets or "wicker" in targets:
        build_enemy_wicker_fiend()
