"""
MONTAILLOU TABLETOP RPG — Dark-Fantasy Region Enemies Wave 3 (Blender 5.2.1):
  1. enemy_river_wraith   (Weeping River Wraith — Region 4 Boss/Guard: hovering ethereal river spirit
                           anchored solidly by 4 swirling sculpted spectral mist tendrils into a glossy
                           dark-teal mossy water puddle & river-pebble circular tabletop base; tattered
                           billowing dark-teal & pale-cyan shrouds, drowned funerary chains, deep dark
                           medieval hood casting black void shadow over two eerie glowing pale-cyan eyes
                           (#67e8f9), gaunt pale-cyan/bone clawed hands reaching forward in a beckoning
                           curse pose with trailing spectral frost/mist wisps)
  2. enemy_abbey_penitent (Risen Abbey Penitent — Region 6 Undead Monk-Knight: weathered rusted steel
                           half-plate cuirass, layered pauldrons, vambraces, poleyns & greaves worn over
                           a tattered wine-crimson & charcoal monastic tabard and tattered cowl/hood;
                           corroded iron barbute helmet framing a sunken ashen undead face with eerie
                           glowing amber-violet eyes (#d946ef); heavy spiked iron Censer-Flail with linked
                           iron chain & glowing smoky-violet censer core gripped cleanly in hand.R;
                           cracked iron-banded wooden Abbey Kite Shield strapped cleanly to forearm.L/hand.L)
  3. enemy_coven_warlock  (Black Hearth Warlock — Region 7 / Crypt Commander: imposing cultist lord in
                           layered obsidian-black & deep burgundy occult robes with ragged sculpted fur
                           shoulder mantle, tarnished silver occult full-face mask, dramatic twisted
                           iron-and-antler Horned Ritual Crown; tall forked obsidian-and-iron Hearth Staff
                           crowned with an emissive glowing violet-and-ember flame orb (#f97316 & #a855f7)
                           gripped cleanly in hand.R; left hand raised open casting an eerie glowing
                           violet summoning sigil & eldritch flame cleanly above the palm)

CLI usage:
  blender --background --python minis_enemies_wave3.py
  blender --background --python minis_enemies_wave3.py -- enemy_river_wraith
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
# Shared Geometry, Chain, Fur & Pose Measurement Helpers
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


def _measure_waist_ellipse(hero, waist_z, half_band=0.038):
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
    """Sculpt a tapered organic fur lock / shoulder pelt tuft."""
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
    rads = [width * 0.54, width * 0.46, width * 0.26, width * 0.055]
    loft_tube(bm, [p0, p1, p2, p3], rads, segs=segs, aspect_x=1.22, aspect_y=0.58, up_hint=n)


def _add_chain_link(bm, center, axis_d, normal_d, length=0.022, width=0.012, wire_r=0.0026):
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


def _build_chain_along_pts(name, pts, mat, link_len=0.021, link_w=0.012, wire_r=0.0026, step_frac=0.60):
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


def _build_curved_pauldron(name, sh_pos, side_sgn, hs, mat_main, mat_dark, mat_rivet, n_lames=3):
    """Build an overlapping rusted-steel medieval pauldron with rolled edges & rivets."""
    objs = []
    all_specs = [
        ( 0.044 * hs, 0.036 * hs, 0.114 * hs, 0.110 * hs, 0.096 * hs, -112, 112, 18.0, mat_main),
        (-0.018 * hs, 0.056 * hs, 0.105 * hs, 0.100 * hs, 0.068 * hs, -104, 104, 24.0, mat_dark),
        (-0.068 * hs, 0.070 * hs, 0.096 * hs, 0.092 * hs, 0.056 * hs, -96,   96, 28.0, mat_main),
    ][:n_lames]
    for li, (z_off, x_out, rx, ry, rz, a0, a1, tilt_deg, lmat) in enumerate(all_specs):
        bm = bmesh.new()
        u_segs, v_segs = 14, 7
        grid = []
        tilt_m = Matrix.Rotation(math.radians(-side_sgn * tilt_deg), 3, 'Y')
        origin = sh_pos + Vector((side_sgn * x_out, 0.004 * hs, z_off))
        for iv in range(v_segs + 1):
            tv = iv / float(v_segs)
            phi = math.radians(16.0 + 78.0 * tv) if li == 0 else math.radians(48.0 + 48.0 * tv)
            sp, cp = math.sin(phi), math.cos(phi)
            rim_flare = 1.0 + 0.10 * (tv ** 2.1)
            row = []
            for iu in range(u_segs + 1):
                tu = iu / float(u_segs)
                theta = math.radians(a0 + (a1 - a0) * tu)
                lx = side_sgn * (sp * math.cos(theta) * rx * rim_flare)
                ly = sp * math.sin(theta) * ry * rim_flare
                lz = cp * rz
                pt = origin + tilt_m @ Vector((lx, ly, lz))
                row.append(bm.verts.new(pt))
            grid.append(row)
        for iv in range(v_segs):
            for iu in range(u_segs):
                f = (grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu])
                bm.faces.new(f if side_sgn > 0 else tuple(reversed(f)))
        lame_obj = make_bmesh_obj(f"{name}_Lame_{li}", bm, lmat, smooth=True)
        solidify_and_apply(lame_obj, 0.011 * hs, offset=1.0, smooth=True)
        objs.append(lame_obj)

        for r_ang in (-78.0, -38.0, 0.0, 38.0, 78.0):
            phi_r = math.radians(82.0 if li == 0 else 84.0)
            theta_r = math.radians(r_ang)
            lx = side_sgn * (math.sin(phi_r) * math.cos(theta_r) * rx * 1.14)
            ly = math.sin(phi_r) * math.sin(theta_r) * ry * 1.14
            lz = math.cos(phi_r) * rz
            rp = origin + tilt_m @ Vector((lx, ly, lz))
            objs.append(add_sphere_part(f"{name}_Rivet_{li}_{int(r_ang)}", rp, 0.0078 * hs, mat_rivet, segs=7, rings=5))
    return objs


def _build_medieval_knee_poleyn(name, center, scale_xyz, mat, mat_rivet, side_sgn=1.0):
    """Sculpted 14th-century pointed rusted-steel knee poleyn with outer fan wing & rivets."""
    sx, sy, sz = scale_xyz
    objs = []
    bm = bmesh.new()
    n = 8
    ring_b, ring_f = [], []
    for k in range(n):
        ang = 2.0 * math.pi * k / n
        ca, sa = math.cos(ang), math.sin(ang)
        ring_b.append(bm.verts.new(center + Vector((ca * sx, sy * 0.42 + abs(ca) * sy * 0.36, sa * sz))))
        ring_f.append(bm.verts.new(center + Vector((ca * sx * 0.66, -sy * 0.48 + abs(ca) * sy * 0.14, sa * sz * 0.70))))
    tip = bm.verts.new(center + Vector((0.0, -sy * 0.78, 0.005 * sz)))
    for k in range(n):
        nk = (k + 1) % n
        bm.faces.new((ring_b[k], ring_b[nk], ring_f[nk], ring_f[k]))
        bm.faces.new((ring_f[k], ring_f[nk], tip))
    bm.faces.new(list(reversed(ring_b)))

    ret_w = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=1.0)
    wing_xf = (
        Matrix.Translation(center + Vector((side_sgn * sx * 0.92, sy * 0.06, 0.0)))
        @ Matrix.Rotation(math.radians(side_sgn * 18.0), 4, 'Z')
        @ Matrix.Diagonal((sx * 0.25, sy * 0.70, sz * 0.68, 1.0))
    )
    bmesh.ops.transform(bm, matrix=wing_xf, verts=ret_w["verts"])
    objs.append(make_bmesh_obj(name, bm, mat, smooth=True))

    objs.append(add_sphere_part(
        f"{name}_WingRivet",
        center + Vector((side_sgn * sx * 1.14, sy * 0.04, 0.0)),
        sx * 0.14, mat_rivet, segs=7, rings=5,
    ))
    return objs


# ===========================================================================
# 1. WEEPING RIVER WRAITH (`enemy_river_wraith`) — Region 4 Boss/Guard
# ===========================================================================

def _build_wraith_clawed_hand(name_prefix, wrist_p, fwd_d, side_d, up_d, mat_bone, mat_claw, mat_mist_glow, side_sgn=1.0):
    """Sculpt a gaunt pale-cyan/bone skeletal wraith hand with 5 expressive splayed, curled talons
    reaching forward in a haunting beckoning curse pose, plus wind-swept wrist frost wisps."""
    objs = []
    bm_h = bmesh.new()
    bm_c = bmesh.new()

    # Gaunt sculpted wrist + elongated metacarpal palm (tilted slightly inward-upward in beckoning curse)
    palm_mid = wrist_p + fwd_d * 0.044 + up_d * 0.005
    palm_kn = wrist_p + fwd_d * 0.092 + up_d * 0.012
    loft_tube(bm_h, [wrist_p - fwd_d * 0.028, wrist_p, palm_mid, palm_kn],
              [0.022, 0.025, 0.032, 0.035], segs=8, aspect_x=1.28, aspect_y=0.50, up_hint=up_d)

    # 4 expressive splayed elongated skeletal fingers curling gently upward-then-inward (classic beckoning curse!)
    finger_specs = [
        (-0.028, 0.108,  0.42,  0.22, 0.0090),  # index (extended & splayed outward-upward)
        (-0.009, 0.122,  0.12,  0.08, 0.0094),  # middle (longest, ominous reach)
        ( 0.011, 0.112, -0.16, -0.10, 0.0088),  # ring (curling slightly more)
        ( 0.028, 0.092, -0.44, -0.26, 0.0078),  # pinky (splayed & hooked)
    ]
    for fi, (lat_off, flen, splay, lift, rad0) in enumerate(finger_specs):
        lat = side_sgn * lat_off
        f_dir = (fwd_d + side_d * (side_sgn * splay * 0.34) + up_d * (lift * 0.35)).normalized()
        p0 = palm_kn + side_d * lat + up_d * (0.005 - abs(lat_off) * 0.10)
        p1 = p0 + f_dir * (flen * 0.42) + up_d * (flen * 0.12)
        p2 = p1 + f_dir * (flen * 0.34) - up_d * (flen * 0.14) - side_d * (side_sgn * flen * 0.06)
        p3 = p2 + f_dir * (flen * 0.20) - up_d * (flen * 0.34) - side_d * (side_sgn * flen * 0.12)
        loft_tube(bm_h, [p0, p1, p2, p3], [rad0, rad0 * 0.84, rad0 * 0.66, rad0 * 0.44], segs=6, up_hint=up_d)
        # Elongated sharp ghostly talon tip curving inward
        claw_tip = p3 + (p3 - p2).normalized() * 0.028 - up_d * 0.010
        loft_tube(bm_c, [p3, claw_tip], [rad0 * 0.44, 0.0014], segs=5, up_hint=up_d)

    # Opposing gaunt thumb curled inward & slightly downward
    t_dir = (fwd_d * 0.58 - side_d * (side_sgn * 0.68) - up_d * 0.32).normalized()
    tp0 = palm_mid - side_d * (side_sgn * 0.026) - up_d * 0.006
    tp1 = tp0 + t_dir * 0.044
    tp2 = tp1 + (t_dir * 0.55 + fwd_d * 0.45 - up_d * 0.25).normalized() * 0.040
    tp3 = tp2 + (fwd_d * 0.40 - up_d * 0.55 + side_d * (side_sgn * 0.42)).normalized() * 0.026
    loft_tube(bm_h, [tp0, tp1, tp2], [0.0102, 0.0086, 0.0060], segs=6)
    loft_tube(bm_c, [tp2, tp3], [0.0060, 0.0015], segs=5)

    objs.append(make_bmesh_obj(f"{name_prefix}_BoneHand", bm_h, mat_bone, smooth=True))
    objs.append(make_bmesh_obj(f"{name_prefix}_Claws", bm_c, mat_claw, smooth=True))

    # Graceful wind-swept spectral frost wisps trailing BACKWARD from the wrist/cuff (NOT hanging like wires off fingertips!)
    bm_w = bmesh.new()
    for wi, z_off in enumerate((-0.015, -0.055)):
        root = wrist_p - fwd_d * 0.025 + Vector((side_sgn * 0.018, 0.015, z_off))
        w_pts, w_rads = [], []
        for k in range(9):
            u = k / 8.0
            swirl = math.sin(u * math.pi * 2.1 + wi * 1.6) * 0.028 * u
            pt = root + Vector((side_sgn * (0.048 * u) + swirl, 0.165 * (u ** 1.15) + wi * 0.025 * u, -0.175 * (u ** 1.25) - wi * 0.04 * u))
            w_pts.append(pt)
            w_rads.append((0.0135 if wi == 0 else 0.0105) * (1.0 - 0.88 * (u ** 1.15)))
        loft_tube(bm_w, w_pts, w_rads, segs=6, aspect_x=1.45, aspect_y=0.45)
    objs.append(make_bmesh_obj(f"{name_prefix}_FrostWisps", bm_w, mat_mist_glow, smooth=True))
    return objs


def build_enemy_river_wraith():
    clear_scene()
    rng = random.Random(71)

    # 1. Clean Circular Tabletop Plastic Base + Dark Teal Wet Water Puddle, Moss & River Pebbles!
    base_objs, base_top_z = build_fantasy_base("RiverWraith", radius=0.45, height=0.090, style="stone_turf", seed=71)

    mat_water      = make_pbr_mat("WraithWater",     "#0d3540", metallic=0.08, roughness=0.14, coat=0.68, specular=0.55, mobile_mat_type=0)
    mat_ripple     = make_pbr_mat("WraithRipple",    "#266978", metallic=0.04, roughness=0.22, coat=0.45, specular=0.40, mobile_mat_type=0)
    mat_moss       = make_pbr_mat("WraithMoss",      "#2c4734", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_wet_stone  = make_pbr_mat("WraithWetStone",  "#343d42", metallic=0.04, roughness=0.56, coat=0.18, mobile_mat_type=0)

    # Spectral Cloth, Mist, Hood, Shadow Void, Pale-Cyan Bone & Glowing Eyes
    mat_shroud_d   = make_pbr_mat("WraithShroudDark", "#122932", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_shroud_m   = make_pbr_mat("WraithShroudMid",  "#1e4a57", metallic=0.00, roughness=0.82, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_shroud_l   = make_pbr_mat("WraithShroudPale", "#3c7e8c", metallic=0.00, roughness=0.78, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_mist_body  = make_pbr_mat("WraithMistBody",   "#5cb0be", metallic=0.00, roughness=0.62, coat=0.05, mobile_mat_type=0)
    mat_mist_glow  = make_pbr_mat("WraithMistGlow",   "#67e8f9", metallic=0.00, roughness=0.30, emission_hex="#67e8f9", emission_strength=1.7, mobile_mat_type=3)
    mat_eye_glow   = make_pbr_mat("WraithEyeGlow",    "#67e8f9", metallic=0.00, roughness=0.14, emission_hex="#67e8f9", emission_strength=4.2, mobile_mat_type=3)
    mat_void       = make_pbr_mat("WraithVoidShadow", "#05080b", metallic=0.00, roughness=0.96, coat=0.0, specular=0.04, mobile_mat_type=0)
    mat_bone_pale  = make_pbr_mat("WraithBonePale",   "#a4cfd6", metallic=0.00, roughness=0.68, coat=0.0, specular=0.20, mobile_mat_type=0)
    mat_claw_cyan  = make_pbr_mat("WraithClawCyan",   "#75bcc9", metallic=0.04, roughness=0.52, coat=0.06, mobile_mat_type=0)
    mat_iron_chain = make_pbr_mat("WraithChainIron",  "#3c484d", metallic=0.82, roughness=0.46, coat=0.04, mobile_mat_type=1)
    mat_verdigris  = make_pbr_mat("WraithVerdigris",  "#4e766b", metallic=0.68, roughness=0.48, coat=0.04, mobile_mat_type=1)

    wraith_objs = []
    water_z = base_top_z + 0.005

    # Glossy dark-teal water puddle nested cleanly inside the base rim
    base_objs.append(add_faceted_cylinder(
        "WraithWaterPuddle", Vector((0.0, 0.0, water_z - 0.004)),
        0.345, 0.340, 0.014, None, mat_water, segs=32, bevel=0.002, smooth=True,
    ))
    # Concentric sculpted water ripple rings around the mist anchor vortex
    for ri, (rr, rz_off, wt) in enumerate(((0.14, 0.005, 0.007), (0.22, 0.004, 0.0055), (0.29, 0.003, 0.0045))):
        bm_rip = bmesh.new()
        r_pts = []
        for k in range(33):
            a = 2.0 * math.pi * (k % 32) / 32.0
            wob = 0.012 * math.sin(a * 3.0 + ri * 1.6)
            r_pts.append(Vector((math.cos(a) * (rr + wob), math.sin(a) * (rr + wob), water_z + rz_off)))
        loft_tube(bm_rip, r_pts, [wt] * len(r_pts), segs=6, aspect_x=1.4, aspect_y=0.45, cap_start=False, cap_end=False)
        base_objs.append(make_bmesh_obj(f"WraithWaterRipple_{ri}", bm_rip, mat_ripple, smooth=True))

    # Wet dark river cobbles & mossy boulders ringing the puddle shore
    for pi in range(11):
        ang = (2.0 * math.pi * pi / 11.0) + rng.uniform(-0.18, 0.18)
        dist = rng.uniform(0.24, 0.355)
        pr = rng.uniform(0.024, 0.046)
        base_objs.append(add_sphere_part(
            f"WraithRiverPebble_{pi}",
            Vector((math.cos(ang) * dist, math.sin(ang) * dist, water_z + pr * 0.28)),
            pr, mat_wet_stone if (pi % 3 != 0) else mat_moss,
            segs=9, rings=6,
            scale_vec=(rng.uniform(0.95, 1.38), rng.uniform(0.85, 1.22), rng.uniform(0.42, 0.62)),
        ))

    # 2. SOLID ANCHORED SWIRLING SPECTRAL MIST VORTEX + 4 TENDRILS (Zero floating gaps!)
    # Central tapered spectral ectoplasm vortex column rising smoothly from the water puddle (z = water_z - 0.008)
    # up into the inner shroud torso core (z = 1.04), sweeping in a graceful S-curve!
    z0 = water_z - 0.006

    def _spine_xy(t):
        """Graceful ghostly hovering S-curve centerline from water puddle (t=0) to chest (t=1)."""
        sx = 0.055 * math.sin(t * math.pi * 1.45) - 0.018 * t
        sy = 0.095 * math.sin(t * math.pi) - 0.055 * (t ** 1.4)
        return sx, sy

    # 4 sturdy, sculpted swirling mist tendrils anchored solidly into the puddle & tapering cleanly
    # INTO the underside of the ragged billowing shroud hem (zero bulky tubes poking out the front!)
    bm_ten = bmesh.new()
    bm_ten_l = bmesh.new()
    tendril_specs = [
        (0.0,   0.185, 0.44, 1.35, 0.056, 0.022, True),
        (1.65,  0.175, 0.48, 1.45, 0.052, 0.020, False),
        (3.25,  0.190, 0.42, 1.30, 0.058, 0.022, True),
        (4.85,  0.170, 0.46, 1.40, 0.050, 0.020, False),
    ]
    for ti, (a0, r_base, z_top_f, twist_turns, r_start, r_end, is_pale) in enumerate(tendril_specs):
        pts = []
        rads = []
        n_st = 16
        for k in range(n_st + 1):
            u = k / float(n_st)
            z_cur = z0 + u * z_top_f
            cx, cy = _spine_xy(min(1.0, u * 0.45))
            ang = a0 + u * twist_turns * math.pi
            # Wide flared base rooted firmly into the water puddle, sweeping smoothly INWARD under the ragged skirt hem!
            rad_orbit = r_base * ((1.0 - u) ** 1.05) + 0.045 * math.sin(u * math.pi)
            px = cx + math.cos(ang) * rad_orbit
            py = cy + math.sin(ang) * rad_orbit
            pts.append(Vector((px, py, z_cur)))
            r_cur = r_start * (1.0 - 0.52 * u) + 0.010 * math.sin(u * math.pi)
            if k == 0:
                r_cur *= 1.38  # broad water-surge root base
            rads.append(max(r_end, r_cur))
        loft_tube(bm_ten_l if is_pale else bm_ten, pts, rads, segs=9, aspect_x=1.32, aspect_y=0.68)

    # Secondary slender glowing spectral mist ribbons curling delicately around the water vortex & lower hem
    bm_glow_rib = bmesh.new()
    for ri in range(3):
        a0 = ri * (2.0 * math.pi / 3.0) + 0.75
        pts, rads = [], []
        for k in range(15):
            u = k / 14.0
            z_cur = water_z + 0.010 + u * 0.54
            cx, cy = _spine_xy(min(1.0, u * 0.55))
            ang = a0 + u * 2.15 * math.pi
            ro = 0.225 * (1.0 - 0.35 * u) + 0.036 * math.sin(u * math.pi * 2.0)
            pts.append(Vector((cx + math.cos(ang) * ro, cy + math.sin(ang) * ro, z_cur)))
            rads.append(0.0105 * (0.20 + 0.80 * math.sin(u * math.pi)) + 0.0025 * (1.0 - u))
        loft_tube(bm_glow_rib, pts, rads, segs=7, aspect_x=1.55, aspect_y=0.45)

    wraith_objs.append(make_bmesh_obj("WraithMistTendrilsMid", bm_ten, mat_shroud_l, smooth=True))
    wraith_objs.append(make_bmesh_obj("WraithMistTendrilsPale", bm_ten_l, mat_mist_body, smooth=True))
    wraith_objs.append(make_bmesh_obj("WraithMistGlowRibbons", bm_glow_rib, mat_mist_glow, smooth=True))

    # 3. SCULPTED BILLOWING TATTERED SPECTRAL SHROUD BODY & LAYERED ROBE SKIRT
    # Inner Abyssal-Teal Shroud Core (from water anchor vortex up to shoulders at z=1.34)
    bm_core = bmesh.new()
    u_s, v_s = 28, 18
    z_bot_c = z0 + 0.16
    z_top_c = 1.335
    c_rings = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        z_cur = z_bot_c + (z_top_c - z_bot_c) * tv
        cx, cy = _spine_xy(tv)
        if tv < 0.35:
            t0 = tv / 0.35
            rx = 0.088 + 0.122 * (t0 ** 0.75)
            ry = 0.085 + 0.112 * (t0 ** 0.75)
        elif tv < 0.75:
            t1 = (tv - 0.35) / 0.40
            rx = 0.210 - 0.070 * math.sin(t1 * math.pi * 0.85)
            ry = 0.197 - 0.072 * math.sin(t1 * math.pi * 0.85)
        else:
            t2 = (tv - 0.75) / 0.25
            rx = 0.165 + 0.042 * math.sin(t2 * math.pi * 0.75) - 0.055 * (t2 ** 2.2)
            ry = 0.132 + 0.015 * math.sin(t2 * math.pi) - 0.042 * (t2 ** 2.2)
        ring = []
        for iu in range(u_s):
            ang = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (0.020 * math.sin(ang * 7.0 - tv * 5.2) + 0.011 * math.cos(ang * 11.0 + tv * 3.0)) * (1.0 - 0.45 * tv)
            billow_y = 0.068 * max(0.0, sa) * math.sin(tv * math.pi)
            px = cx + ca * (rx + fold)
            py = cy + sa * (ry + fold) + billow_y
            ring.append(bm_core.verts.new(Vector((px, py, z_cur))))
        c_rings.append(ring)

    for iv in range(v_s):
        ra, rb = c_rings[iv], c_rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm_core.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    top_c = bm_core.verts.new(Vector((*_spine_xy(1.0), z_top_c + 0.025)))
    bot_c = bm_core.verts.new(Vector((*_spine_xy(0.0), z_bot_c - 0.060)))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_core.faces.new((c_rings[-1][iu], c_rings[-1][niu], top_c))
        bm_core.faces.new((c_rings[0][niu], c_rings[0][iu], bot_c))
    wraith_objs.append(_finish_solid("WraithInnerShroud", bm_core, mat_shroud_d, smooth=True))

    # Outer Billowing Tattered Teal Shroud Skirt (seamless full-circumference ragged wind-swept robe
    # starting cleanly UNDER the shoulder mantle at z=1.18 so there are ZERO boxy overlapping neck tabs!)
    bm_sk = bmesh.new()
    nu_sk, nv_sk = 36, 14
    sk_rng = random.Random(712)
    jagged_sk = [sk_rng.uniform(-0.105, 0.035) for _ in range(nu_sk)]
    sk_rings = []
    for iv in range(nv_sk + 1):
        tv = iv / float(nv_sk)
        z_base = 1.195 + (0.285 - 1.195) * tv
        t_sp = max(0.0, min(1.0, (z_base - z_bot_c) / max(0.01, z_top_c - z_bot_c)))
        cx, cy = _spine_xy(t_sp)
        flare_x = 0.150 + 0.145 * (tv ** 1.12)
        flare_y = 0.135 + 0.135 * (tv ** 1.12)
        ring = []
        for iu in range(nu_sk):
            ang = 2.0 * math.pi * iu / nu_sk
            ca, sa = math.cos(ang), math.sin(ang)
            fold = 0.024 * math.sin(ang * 8.0 - tv * 3.8) * (0.18 + 0.82 * tv)
            # Sweeping river wind pulls the entire tattered shroud backward (+Y) and gently left (+X)
            wx = 0.032 * (tv ** 1.45)
            wy = 0.082 * (tv ** 1.40) + 0.045 * max(0.0, sa) * (tv ** 1.2)
            jag = (jagged_sk[iu] - 0.048 * abs(math.sin(ang * 4.5 + 0.4))) * (tv ** 2.15)
            px = cx + ca * (flare_x + fold) + wx
            py = cy + sa * (flare_y + fold) + wy
            ring.append(bm_sk.verts.new(Vector((px, py, z_base + jag))))
        sk_rings.append(ring)
    for iv in range(nv_sk):
        ra, rb = sk_rings[iv], sk_rings[iv + 1]
        for iu in range(nu_sk):
            niu = (iu + 1) % nu_sk
            bm_sk.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    sk_obj = make_bmesh_obj("WraithOuterTatterSkirt", bm_sk, mat_shroud_m, smooth=True)
    solidify_and_apply(sk_obj, 0.009, offset=1.0, smooth=True)
    wraith_objs.append(sk_obj)

    # Pale-Cyan Inner Tattered Back/Side Streamer Ribbons whipping in the gale!
    for ri, (a_start, a_end, z_hi, z_lo, lseed) in enumerate((
        (135.0, 225.0, 1.16, 0.25, 21),
        ( 20.0,  95.0, 1.14, 0.30, 22),
        (265.0, 340.0, 1.14, 0.32, 23),
    )):
        lrng = random.Random(lseed)
        bm_rb = bmesh.new()
        nu_r, nv_r = 10, 10
        jags_r = [lrng.uniform(-0.075, 0.025) for _ in range(nu_r + 1)]
        grid_r = []
        for iv in range(nv_r + 1):
            tv = iv / float(nv_r)
            z_b = z_hi + (z_lo - z_hi) * tv
            t_sp = max(0.0, min(1.0, (z_b - z_bot_c) / max(0.01, z_top_c - z_bot_c)))
            cx, cy = _spine_xy(t_sp)
            rad_r = 0.168 + 0.165 * (tv ** 1.10)
            row = []
            for iu in range(nu_r + 1):
                tu = iu / float(nu_r)
                ang = math.radians(a_start + (a_end - a_start) * tu)
                ca, sa = math.cos(ang), math.sin(ang)
                fold = 0.018 * math.sin(tu * math.pi * 3.0 + tv * 2.8) * tv
                jag = jags_r[iu] * (tv ** 2.1)
                row.append(bm_rb.verts.new(Vector((
                    cx + ca * (rad_r + fold) + 0.042 * (tv ** 1.5),
                    cy + sa * (rad_r * 0.94 + fold) + 0.105 * (tv ** 1.45),
                    z_b + jag,
                ))))
            grid_r.append(row)
        for iv in range(nv_r):
            for iu in range(nu_r):
                bm_rb.faces.new((grid_r[iv][iu], grid_r[iv][iu + 1], grid_r[iv + 1][iu + 1], grid_r[iv + 1][iu]))
        rb_o = make_bmesh_obj(f"WraithTatterStreamer_{ri}", bm_rb, mat_shroud_l, smooth=True)
        solidify_and_apply(rb_o, 0.007, offset=1.0, smooth=True)
        wraith_objs.append(rb_o)

    # 4. DROWNED FUNERARY IRON WAIST CHAIN + VERDIGRIS RIVER BROOCH (Positioned cleanly OUTSIDE outer shroud!)
    cx_w, cy_w = _spine_xy(0.56)
    z_waist = 0.88
    belt_pts = []
    for k in range(25):
        a = 2.0 * math.pi * (k % 24) / 24.0
        belt_pts.append(Vector((cx_w + math.cos(a) * 0.228, cy_w + 0.022 + math.sin(a) * 0.212, z_waist + 0.018 * math.sin(a * 2.0))))
    ch_belt = _build_chain_along_pts("WraithWaistChain", belt_pts, mat_iron_chain, link_len=0.026, link_w=0.014, wire_r=0.0032)
    if ch_belt:
        wraith_objs.append(ch_belt)
    tail_pts = [
        Vector((cx_w + 0.09, cy_w - 0.19, z_waist)),
        Vector((cx_w + 0.14, cy_w - 0.22, z_waist - 0.14)),
        Vector((cx_w + 0.19, cy_w - 0.20, z_waist - 0.28)),
        Vector((cx_w + 0.22, cy_w - 0.14, z_waist - 0.40)),
    ]
    ch_tail = _build_chain_along_pts("WraithDanglingChain", tail_pts, mat_iron_chain, link_len=0.024, link_w=0.013, wire_r=0.0030)
    if ch_tail:
        wraith_objs.append(ch_tail)
    # Corroded verdigris bronze funerary clasp proudly visible on the front of the shoulder mantle!
    cx_sh, cy_sh = _spine_xy(0.95)
    wraith_objs.append(add_faceted_cylinder(
        "WraithThroatBrooch", Vector((cx_sh, cy_sh - 0.198, 1.248)),
        0.036, 0.032, 0.014, rot_deg(78, 0, 0), mat_verdigris, segs=8, bevel=0.002, smooth=False,
    ))
    wraith_objs.append(add_sphere_part(
        "WraithBroochGem", Vector((cx_sh, cy_sh - 0.209, 1.248)),
        0.014, mat_eye_glow, segs=8, rings=6,
    ))

    # 5. DEEP DARK MEDIEVAL SHROUD HOOD + BLACK VOID SHADOW CAVITY + FIERCE GLOWING PALE-CYAN EYES!
    head_c = Vector((cx_sh, cy_sh - 0.068, 1.430))
    # Deeply recessed pure black void shadow well back inside the hood
    wraith_objs.append(add_sphere_part(
        "WraithVoidHead", head_c + Vector((0.0, 0.026, -0.008)), 0.096, mat_void,
        segs=16, rings=12, scale_vec=(0.88, 0.96, 1.14),
    ))
    wraith_objs.append(add_sphere_part(
        "WraithVoidJawHollow", head_c + Vector((0.0, 0.016, -0.072)), 0.068, mat_void,
        segs=12, rings=8, scale_vec=(0.82, 0.90, 1.08),
    ))

    # TWO FIERCE SLANTED GLOWING PALE-CYAN SPECTRAL EYES (#67e8f9) piercing out of the pure black void!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        eye_p = head_c + Vector((sgn * 0.032, -0.058, 0.008))
        wraith_objs.append(add_sphere_part(
            f"WraithSpectralEye_{lbl}", eye_p, 0.0155, mat_eye_glow,
            segs=10, rings=8,
            scale_vec=(1.42, 0.55, 0.44),
            rot_mat=rot_deg(0.0, -sgn * 22.0, sgn * 14.0),
        ))

    # Deep Overhanging Pointed Medieval Wraith Hood framing the black void cavity!
    bm_hd = bmesh.new()
    u_h, v_h = 26, 15
    h_grid = []
    for iv in range(v_h + 1):
        tv = iv / float(v_h)
        row = []
        # Taper dramatically backward into a long wind-swept medieval pointed hood tail
        taper_x = 1.0 - (max(0.0, (tv - 0.14) / 0.86) ** 1.55) * 0.84
        taper_z = 1.0 - (max(0.0, (tv - 0.22) / 0.78) ** 1.65) * 0.80
        for iu in range(u_h + 1):
            tu = (iu / float(u_h)) * 2.0 - 1.0
            ang = tu * math.radians(152.0)
            ca, sa = math.cos(ang), math.sin(ang)

            # Deep overhanging cowl brim at front (tv=0) that flares slightly around the shadow void
            brim_flare = 1.12 if tv < 0.20 else 1.0
            rx_h = 0.122 * brim_flare * taper_x
            rz_h = 0.132 * brim_flare * taper_z

            # Gothic pointed upper brow peak dipping slightly forward over the eyes!
            peak_w = max(0.0, ca) ** 2.6
            crown_peak = 0.036 * peak_w * (1.0 - 0.25 * tv)
            brow_overhang = -0.042 * peak_w * ((1.0 - tv) ** 1.6)
            fold_h = 0.009 * math.sin(tu * math.pi * 5.0 + tv * 2.5) * (1.0 - 0.4 * tv)

            y_front = head_c.y - 0.118 + brow_overhang + 0.025 * max(0.0, -ca)
            y_back  = head_c.y + 0.235
            sy = y_front + (y_back - y_front) * (tv ** 0.90)
            # Swept-back drooping medieval liripipe hood tip!
            droop_tail = -0.072 * (tv ** 2.1)
            collar_drop = -0.068 * (max(0.0, -ca) ** 1.45) * (1.0 - 0.55 * tv)
            collar_out  = 0.042 * (max(0.0, -ca) ** 1.5) * (1.0 - 0.65 * tv)

            px = head_c.x + sa * (rx_h + collar_out + fold_h) + 0.028 * (tv ** 1.8)
            pz = head_c.z + 0.010 + ca * rz_h + crown_peak + droop_tail + collar_drop
            row.append(bm_hd.verts.new(Vector((px, sy, pz))))
        h_grid.append(row)

    for iv in range(v_h):
        for iu in range(u_h):
            bm_hd.faces.new((h_grid[iv][iu], h_grid[iv][iu + 1], h_grid[iv + 1][iu + 1], h_grid[iv + 1][iu]))
    back_row = h_grid[-1]
    bc_h = sum((v.co for v in back_row), Vector()) / len(back_row)
    tip_h = bm_hd.verts.new(bc_h + Vector((0.022, 0.055, -0.036)))
    for iu in range(u_h):
        bm_hd.faces.new((back_row[iu], back_row[iu + 1], tip_h))
    hood_o = make_bmesh_obj("WraithDeepHood", bm_hd, mat_shroud_d, smooth=True)
    solidify_and_apply(hood_o, 0.012, offset=1.0, subsurf=1, smooth=True)
    wraith_objs.append(hood_o)

    # Tattered Layered Shoulder Mantle draping smoothly from the hood collar over both shoulders!
    bm_mn = bmesh.new()
    u_m, v_m = 28, 9
    m_grid = []
    for iv in range(v_m + 1):
        tv = iv / float(v_m)
        row = []
        for iu in range(u_m):
            a = 2.0 * math.pi * iu / u_m
            ca, sa = math.cos(a), math.sin(a)
            rx_m = 0.112 + 0.185 * (tv ** 0.80)
            ry_m = 0.105 + 0.145 * (tv ** 0.80)
            fold = 0.012 * math.sin(a * 8.0 + tv * 2.2) * tv
            jag  = -0.045 * abs(math.sin(a * 4.5 + 0.6)) * (tv ** 2.0)
            z_cur = 1.355 - tv * 0.215 - 0.065 * max(0.0, sa) * (tv ** 1.3) + jag
            row.append(bm_mn.verts.new(Vector((cx_sh + ca * (rx_m + fold), cy_sh + sa * (ry_m + fold) + 0.032 * tv, z_cur))))
        m_grid.append(row)
    for iv in range(v_m):
        ra, rb = m_grid[iv], m_grid[iv + 1]
        for iu in range(u_m):
            niu = (iu + 1) % u_m
            bm_mn.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    mantle_o = make_bmesh_obj("WraithShoulderMantle", bm_mn, mat_shroud_m, smooth=True)
    solidify_and_apply(mantle_o, 0.010, offset=1.0, smooth=True)
    wraith_objs.append(mantle_o)

    # 6. GAUNT REACHING ARMS, WIDE TATTERED WEEPING SLEEVES & CLAWED BECKONING HANDS!
    # Left arm (+X) reaching higher forward & slightly inward in an eerie beckoning curse;
    # Right arm (-X) reaching forward & wider outward-downward with splayed talons!
    arm_configs = [
        (
            "L", 1.0,
            Vector((cx_sh + 0.165, cy_sh - 0.015, 1.255)),  # shoulder
            Vector((cx_sh + 0.275, cy_sh - 0.185, 1.135)),  # elbow
            Vector((cx_sh + 0.215, cy_sh - 0.395, 1.215)),  # wrist
            Vector((-0.22, -0.94, 0.24)).normalized(),      # hand fwd
            Vector(( 0.96, -0.20, 0.18)).normalized(),      # hand side
            Vector(( 0.08,  0.26, 0.96)).normalized(),      # hand up
        ),
        (
            "R", -1.0,
            Vector((cx_sh - 0.165, cy_sh - 0.015, 1.250)),  # shoulder
            Vector((cx_sh - 0.285, cy_sh - 0.175, 1.085)),  # elbow
            Vector((cx_sh - 0.255, cy_sh - 0.385, 1.110)),  # wrist
            Vector(( 0.18, -0.96, 0.16)).normalized(),      # hand fwd
            Vector(( 0.97,  0.20, -0.10)).normalized(),     # hand side
            Vector((-0.06,  0.18, 0.98)).normalized(),      # hand up
        ),
    ]
    for lbl, sgn, p_sh, p_el, p_wr, h_fwd, h_side, h_up in arm_configs:
        # Gaunt spectral bony forearm emerging from inside the wide sleeve cuff
        bm_arm = bmesh.new()
        loft_tube(bm_arm, [p_sh, p_el, p_wr], [0.036, 0.028, 0.021], segs=8)
        wraith_objs.append(make_bmesh_obj(f"WraithArmBone_{lbl}", bm_arm, mat_bone_pale, smooth=True))

        # Wide tattered weeping sleeve draping heavily downward from elbow to wrist!
        bm_sl = bmesh.new()
        n_su, n_sv = 16, 10
        sl_rings = []
        arm_pts = [p_sh.lerp(p_el, k / 4.0) for k in range(5)] + [p_el.lerp(p_wr, (k + 1) / 6.0) for k in range(6)]
        for iv in range(n_sv + 1):
            tv = iv / float(n_sv)
            center_p = arm_pts[min(len(arm_pts) - 1, iv)]
            tang = (arm_pts[min(len(arm_pts) - 1, iv + 1)] - arm_pts[max(0, iv - 1)]).normalized()
            ref_u = Vector((0, 0, 1))
            s_side = tang.cross(ref_u).normalized()
            s_up = s_side.cross(tang).normalized()
            # Sleeve hangs way down in a jagged weeping gothic bell cuff near the wrist!
            r_top = 0.062 + 0.028 * tv
            drape_drop = 0.045 + 0.215 * (tv ** 1.45)
            ring = []
            for iu in range(n_su):
                a = 2.0 * math.pi * iu / n_su
                ca, sa = math.cos(a), math.sin(a)
                # Bottom half (sa < 0) droops dramatically downward into ragged weeping sleeve points!
                drop_w = max(0.0, -sa) ** 1.35
                jag_s = -0.042 * abs(math.sin(a * 4.0 + iv * 0.5)) * (tv ** 1.8) * drop_w
                pt = (
                    center_p
                    + s_side * (ca * (r_top + 0.022 * tv))
                    + s_up * (sa * r_top)
                    + Vector((sgn * 0.015 * tv * drop_w, 0.045 * tv * drop_w, -(drape_drop * drop_w) + jag_s))
                )
                ring.append(bm_sl.verts.new(pt))
            sl_rings.append(ring)
        for iv in range(n_sv):
            ra, rb = sl_rings[iv], sl_rings[iv + 1]
            for iu in range(n_su):
                niu = (iu + 1) % n_su
                bm_sl.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
        sl_obj = make_bmesh_obj(f"WraithWeepingSleeve_{lbl}", bm_sl, mat_shroud_d, smooth=True)
        solidify_and_apply(sl_obj, 0.0085, offset=1.0, smooth=True)
        wraith_objs.append(sl_obj)

        # Gaunt pale-cyan/bone clawed beckoning hand + frost wisps!
        wraith_objs.extend(_build_wraith_clawed_hand(
            f"WraithHand_{lbl}", p_wr, h_fwd, h_side, h_up,
            mat_bone_pale, mat_claw_cyan, mat_mist_glow, side_sgn=sgn,
        ))

        # Additional pale mist ribbon trailing cleanly downward from each drooping weeping sleeve tip!
        bm_sm = bmesh.new()
        sl_tip = p_wr + Vector((sgn * 0.025, 0.040, -0.220))
        sm_pts = []
        sm_rads = []
        for k in range(8):
            u = k / 7.0
            sm_pts.append(sl_tip + Vector((sgn * 0.042 * u + 0.018 * math.sin(u * math.pi * 2.0), 0.110 * (u ** 1.25), -0.185 * u)))
            sm_rads.append(0.016 * (1.0 - 0.85 * (u ** 1.1)))
        loft_tube(bm_sm, sm_pts, sm_rads, segs=6, aspect_x=1.4, aspect_y=0.55)
        wraith_objs.append(make_bmesh_obj(f"WraithSleeveMistTrail_{lbl}", bm_sm, mat_mist_body, smooth=True))

    # Seat wraith solidly so its vortex roots sit firmly inside the water puddle on the base
    seat_objs_on_base(wraith_objs, water_z, sink=0.008)
    all_objs = wraith_objs + base_objs

    export_and_verify_mini(
        "enemy_river_wraith",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ===========================================================================
# 2. RISEN ABBEY PENITENT (`enemy_abbey_penitent`) — Region 6 Undead Monk-Knight
# ===========================================================================

def _build_barbute_cowl_helmet(hb, hs, mat_iron, mat_rust, mat_cowl, mat_eye_glow):
    """Sculpt a corroded 14th-century iron barbute helmet with Y/T face opening framing the
    sunken shadowy undead face & glowing amber-violet eyes (#d946ef), topped with a tattered
    monastic cowl/hood draped over the back & crown!"""
    objs = []
    hc = hb["center"]
    rx = hb["width"] * 0.645
    ry = hb["depth"] * 0.665
    rz = hb["height"] * 0.625
    eye_z = hb["eye_z"]

    # 1. Corroded Iron Barbute Helmet Shell (open T/Y facial cutout revealing sunken eyes & gaunt nose/jaw!)
    bm_b = bmesh.new()
    u_s, v_s = 28, 16
    rings = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        phi = math.radians(8.0 + 136.0 * tv)
        sp, cp = math.sin(phi), math.cos(phi)
        rad_prof = sp if phi <= math.pi * 0.5 else (1.0 - 0.08 * ((phi - math.pi * 0.5) / (math.pi * 0.5)) ** 1.2)
        row = []
        for iu in range(u_s):
            ang = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(ang), math.sin(ang)  # -sa = front (-Y), +sa = back (+Y)
            keel = 0.017 * hs * (max(0.0, 1.0 - abs(ca) * 2.0) ** 2) * max(0.0, cp)
            back_flare = 0.026 * hs * max(0.0, sa) * (max(0.0, tv - 0.60) / 0.40) ** 1.5
            # Slight corroded battle-dented organic unevenness
            dent = 0.0028 * hs * math.sin(ang * 5.0 + tv * 7.0)
            px = hc.x + ca * (rx * rad_prof + dent)
            py = hc.y + sa * (ry * rad_prof + dent) + back_flare
            pz = hc.z + 0.012 * hs + cp * rz + keel
            row.append(bm_b.verts.new(Vector((px, py, pz))))
        rings.append(row)

    top_v = bm_b.verts.new(Vector((hc.x, hc.y, hc.z + 0.012 * hs + rz + 0.018 * hs)))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_b.faces.new((top_v, rings[0][niu], rings[0][iu]))

    for iv in range(v_s):
        tv_mid = (iv + 0.5) / float(v_s)
        ra, rb = rings[iv], rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            ang_mid = 2.0 * math.pi * (iu + 0.5) / u_s
            # Front is ang ~ 3*pi/2 (sin = -1, cos = 0)
            front_ang = abs(((ang_mid - 1.5 * math.pi + math.pi) % (2.0 * math.pi)) - math.pi)
            # Carve classic Gothic Barbute T-face opening!
            # Eye band: wide horizontal arch; lower mouth/nose slot: narrower vertical slot
            in_eye_cut = (0.43 <= tv_mid <= 0.66) and (front_ang < math.radians(48.0))
            in_jaw_cut = (tv_mid > 0.66) and (front_ang < math.radians(24.0))
            if in_eye_cut or in_jaw_cut:
                continue
            bm_b.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))

    barb_o = make_bmesh_obj("PenitentBarbute", bm_b, mat_iron, smooth=True)
    solidify_and_apply(barb_o, 0.010 * hs, offset=1.0, smooth=True)
    objs.append(barb_o)

    # Flush Forged Corroded Iron Brow-Rim Arch + Slender Medieval Nasal Guard
    bm_br = bmesh.new()
    b_pts = []
    for k in range(13):
        tu = (k / 12.0) * 2.0 - 1.0
        ang = tu * math.radians(48.0)
        ca, sa = math.cos(ang), math.sin(ang)
        peak = (1.0 - abs(tu)) * 0.012 * hs
        b_pts.append(Vector((hc.x + sa * (rx * 1.015), hc.y - ca * (ry * 1.02) - 0.002 * hs, eye_z + 0.025 * hs - peak * 0.45)))
    loft_tube(bm_br, b_pts, [0.0068 * hs] * len(b_pts), segs=6)
    # Slender forged iron nasal guard dropping cleanly between the glowing eyes
    loft_tube(
        bm_br,
        [
            Vector((hc.x, hc.y - ry * 1.03, eye_z + 0.024 * hs)),
            Vector((hc.x, hc.y - ry * 1.05, eye_z - 0.015 * hs)),
        ],
        [0.0072 * hs, 0.0046 * hs], segs=6,
    )
    objs.append(make_bmesh_obj("PenitentBarbuteBrowTrim", bm_br, mat_iron, smooth=False))

    # 2. Eerie Glowing Amber-Violet Undead Eyes (#d946ef) gleaming sharply from inside the shadowed sockets!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        eye_p = Vector((hc.x + sgn * 0.031 * hs, hb["min_y"] + 0.013 * hs, eye_z + 0.001 * hs))
        objs.append(add_sphere_part(
            f"PenitentGlowEye_{lbl}", eye_p, 0.0095 * hs, mat_eye_glow,
            segs=10, rings=8, scale_vec=(1.25, 0.72, 0.54),
            rot_mat=rot_deg(0.0, -sgn * 14.0, sgn * 10.0),
        ))

    # 3. Close-Fitting Tattered Charcoal Monastic Cowl / Hood hugging the Barbute crown & rear neck!
    bm_cw = bmesh.new()
    u_c, v_c = 22, 12
    c_grid = []
    for iv in range(v_c + 1):
        tv = iv / float(v_c)
        row = []
        taper_x = 1.0 - (max(0.0, (tv - 0.18) / 0.82) ** 1.65) * 0.72
        taper_z = 1.0 - (max(0.0, (tv - 0.25) / 0.75) ** 1.70) * 0.68
        for iu in range(u_c + 1):
            tu = (iu / float(u_c)) * 2.0 - 1.0
            ang = tu * math.radians(152.0)
            ca, sa = math.cos(ang), math.sin(ang)
            rx_c = rx * 1.11 * taper_x
            rz_c = rz * 1.09 * taper_z
            fold = 0.006 * hs * math.sin(tu * math.pi * 4.5 + tv * 2.4) * (1.0 - 0.4 * tv)
            y_front = hc.y - ry * (0.42 + 0.30 * max(0.0, ca))
            y_back  = hc.y + ry * 1.22 + 0.088 * hs
            sy = y_front + (y_back - y_front) * (tv ** 0.90)
            droop = -0.056 * hs * (tv ** 2.0)
            collar_drop = -0.068 * hs * (max(0.0, -ca) ** 1.35) * (1.0 - 0.45 * tv)
            px = hc.x + sa * (rx_c + fold)
            pz = hc.z + 0.015 * hs + ca * rz_c + droop + collar_drop
            row.append(bm_cw.verts.new(Vector((px, sy, pz))))
        c_grid.append(row)
    for iv in range(v_c):
        for iu in range(u_c):
            bm_cw.faces.new((c_grid[iv][iu], c_grid[iv][iu + 1], c_grid[iv + 1][iu + 1], c_grid[iv + 1][iu]))
    back_r = c_grid[-1]
    bc = sum((v.co for v in back_r), Vector()) / len(back_r)
    tip_v = bm_cw.verts.new(bc + Vector((0.0, 0.028 * hs, -0.024 * hs)))
    for iu in range(u_c):
        bm_cw.faces.new((back_r[iu], back_r[iu + 1], tip_v))
    cowl_o = make_bmesh_obj("PenitentMonasticCowl", bm_cw, mat_cowl, smooth=True)
    solidify_and_apply(cowl_o, 0.010 * hs, offset=1.0, subsurf=1, smooth=True)
    objs.append(cowl_o)
    return objs


def _build_abbey_kite_shield_posed_L(hero, bones, hs, mat_wood, mat_wood_d, mat_iron, mat_rust, mat_brass, mat_leather):
    """Build an upright cracked iron-banded wooden Abbey Kite Shield strapped cleanly to POSED
    forearm.L / hand.L! Broad top faces UP (+Z), kite tip faces DOWN (-Z), and inner face clears
    ALL posed forearm.L + hand.L vertices so ZERO fingers or gauntlets ever clip!"""
    f_head = bones["farm.L"]["head"]
    f_tail = bones["farm.L"]["tail"]
    f_center = f_head.lerp(f_tail, 0.56)
    f_axis = (f_tail - f_head).normalized()

    # Heroic upright shield frame: sh_z faces outward-left & forward (+X, -Y); sh_y faces UP (+Z)!
    sh_z = Vector((0.76, -0.64, 0.06)).normalized()
    up_w = Vector((0.0, 0.0, 1.0))
    sh_y = (up_w - sh_z * up_w.dot(sh_z)).normalized()
    sh_x = sh_y.cross(sh_z).normalized()
    sh_rot = Matrix((sh_x, sh_y, sh_z)).transposed()

    # Measure farthest posed forearm.L + hand.L vertex along sh_z so ZERO knuckles ever poke through!
    arm_hand_pts = [
        v.co for vi, v in enumerate(hero.body.data.vertices)
        if (hero.vert_fs[vi] & (FS_HAND_L_ALL | {11}))
    ]
    max_proj = max(((p - f_center).dot(sh_z) for p in arm_hand_pts), default=0.055 * hs)
    sh_pos = f_center + sh_z * (max_proj + 0.026 * hs) - sh_y * (0.018 * hs)

    w_half = 0.220 * hs
    y_top = 0.242 * hs
    y_bot = -0.372 * hs
    curve_r = 0.46 * hs
    sh_thick = 0.016 * hs

    def _kite_hw(ty):
        if ty < 0.06:
            return w_half * (0.95 + 0.05 * (ty / 0.06))
        elif ty < 0.30:
            return w_half
        else:
            u = (ty - 0.30) / 0.70
            return w_half * max(0.025, (1.0 - u ** 1.55))

    def _sh_pt(lx, ly, lz_extra=0.0):
        curve_drop = -(lx * lx) / (2.0 * curve_r)
        v_bulge = 0.011 * hs * max(0.0, 1.0 - ((ly - 0.02 * hs) / (0.35 * hs)) ** 2)
        return sh_pos + sh_rot @ Vector((lx, ly, curve_drop + v_bulge + lz_extra))

    objs = []
    n_u, n_v = 12, 12

    # 1. Cracked Weathered Oak Plank Shield Body (with jagged battle-notch cleaved out of upper edge!)
    bm_body = bmesh.new()
    f_grid, b_grid = [], []
    for iv in range(n_v + 1):
        ty = iv / float(n_v)
        ly_base = y_top + (y_bot - y_top) * ty
        hw = _kite_hw(ty)
        frow, brow = [], []
        for iu in range(n_u + 1):
            tu = (iu / float(n_u)) * 2.0 - 1.0
            lx = tu * hw
            top_arch = 0.018 * hs * (1.0 - tu * tu) * max(0.0, 1.0 - ty * 3.0)
            notch_y = 0.0
            crack_z = 0.0
            if ty < 0.16 and abs(tu - 0.34) < 0.16:
                notch_y = -0.056 * hs * (1.0 - ty / 0.16) * (1.0 - abs(tu - 0.34) / 0.16)
            if abs((tu - 0.34) + ty * 0.85) < 0.09 and ty < 0.56:
                crack_z = -0.0065 * hs
            ly = ly_base + top_arch + notch_y
            frow.append(bm_body.verts.new(_sh_pt(lx, ly, sh_thick + crack_z)))
            brow.append(bm_body.verts.new(_sh_pt(lx, ly, 0.0)))
        f_grid.append(frow)
        b_grid.append(brow)

    for iv in range(n_v):
        for iu in range(n_u):
            bm_body.faces.new((f_grid[iv][iu], f_grid[iv][iu + 1], f_grid[iv + 1][iu + 1], f_grid[iv + 1][iu]))
            bm_body.faces.new((b_grid[iv][iu], b_grid[iv + 1][iu], b_grid[iv + 1][iu + 1], b_grid[iv][iu + 1]))
    for iu in range(n_u):
        bm_body.faces.new((f_grid[0][iu], b_grid[0][iu], b_grid[0][iu + 1], f_grid[0][iu + 1]))
        bm_body.faces.new((f_grid[-1][iu + 1], b_grid[-1][iu + 1], b_grid[-1][iu], f_grid[-1][iu]))
    for iv in range(n_v):
        bm_body.faces.new((f_grid[iv + 1][0], b_grid[iv + 1][0], b_grid[iv][0], f_grid[iv][0]))
        bm_body.faces.new((f_grid[iv][-1], b_grid[iv][-1], b_grid[iv + 1][-1], f_grid[iv + 1][-1]))
    objs.append(_finish_solid("PenitentShieldWood", bm_body, mat_wood, smooth=True))

    # Darkened wooden plank seam grooves + dark jagged crack cleft accent!
    bm_pl = bmesh.new()
    for p_x in (-0.112 * hs, -0.038 * hs, 0.038 * hs, 0.112 * hs):
        for iv in range(1, n_v - 1):
            ty0 = iv / float(n_v)
            ty1 = (iv + 1) / float(n_v)
            if abs(p_x) > min(_kite_hw(ty0), _kite_hw(ty1)) * 0.88:
                continue
            ly0 = y_top + (y_bot - y_top) * ty0
            ly1 = y_top + (y_bot - y_top) * ty1
            loft_tube(bm_pl, [_sh_pt(p_x, ly0, sh_thick + 0.002 * hs), _sh_pt(p_x, ly1, sh_thick + 0.002 * hs)],
                      [0.0038 * hs, 0.0038 * hs], segs=4)
    crack_pts = [
        _sh_pt(0.078 * hs, y_top - 0.035 * hs, sh_thick + 0.003 * hs),
        _sh_pt(0.040 * hs, y_top - 0.125 * hs, sh_thick + 0.003 * hs),
        _sh_pt(0.015 * hs, y_top - 0.215 * hs, sh_thick + 0.003 * hs),
        _sh_pt(-0.045 * hs, y_top - 0.305 * hs, sh_thick + 0.003 * hs),
    ]
    loft_tube(bm_pl, crack_pts, [0.0072 * hs, 0.0055 * hs, 0.0042 * hs, 0.0022 * hs], segs=5)
    objs.append(make_bmesh_obj("PenitentShieldCracks", bm_pl, mat_wood_d, smooth=False))

    # 2. Corroded Iron Perimeter Rim Band + Horizontal Iron Reinforcing Straps + Abbey Cross!
    border_pts = []
    for iu in range(n_u + 1):
        tu = (iu / float(n_u)) * 2.0 - 1.0
        notch_y = -0.050 * hs * (1.0 - abs(tu - 0.34) / 0.16) if abs(tu - 0.34) < 0.16 else 0.0
        border_pts.append((tu * _kite_hw(0.0), y_top + 0.018 * hs * (1.0 - tu * tu) + notch_y))
    for iv in range(1, n_v + 1):
        ty = iv / float(n_v)
        border_pts.append((_kite_hw(ty), y_top + (y_bot - y_top) * ty))
    for iv in range(n_v - 1, 0, -1):
        ty = iv / float(n_v)
        border_pts.append((-_kite_hw(ty), y_top + (y_bot - y_top) * ty))

    bm_rim = bmesh.new()
    rim_w = 0.022 * hs
    rim_t = 0.012 * hs
    m_b = len(border_pts)
    r_loops = []
    for i in range(m_b):
        lx, ly = border_pts[i]
        in_v = Vector((-lx, 0.02 * hs - ly))
        if in_v.length > 1e-5:
            in_v.normalize()
        r_loops.append([
            bm_rim.verts.new(_sh_pt(lx - in_v.x * 0.004 * hs, ly - in_v.y * 0.004 * hs, -0.003 * hs)),
            bm_rim.verts.new(_sh_pt(lx - in_v.x * 0.004 * hs, ly - in_v.y * 0.004 * hs, sh_thick + rim_t)),
            bm_rim.verts.new(_sh_pt(lx + in_v.x * rim_w,      ly + in_v.y * rim_w,      sh_thick + rim_t)),
            bm_rim.verts.new(_sh_pt(lx + in_v.x * rim_w,      ly + in_v.y * rim_w,      -0.003 * hs)),
        ])
    for i in range(m_b):
        ra, rb = r_loops[i], r_loops[(i + 1) % m_b]
        for k in range(4):
            nk = (k + 1) % 4
            bm_rim.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    objs.append(_finish_solid("PenitentShieldIronRim", bm_rim, mat_iron, smooth=False))

    # Horizontal & Vertical Corroded Iron Band Straps (forming a heavy upright Abbey Cross!)
    bm_bands = bmesh.new()
    for b_ty in (0.28, 0.62):
        ly = y_top + (y_bot - y_top) * b_ty
        hw_b = _kite_hw(b_ty) - rim_w * 0.75
        b_loops = []
        for iu in range(7):
            tu = (iu / 6.0) * 2.0 - 1.0
            lx = tu * hw_b
            b_loops.append([
                bm_bands.verts.new(_sh_pt(lx, ly - 0.020 * hs, sh_thick - 0.001 * hs)),
                bm_bands.verts.new(_sh_pt(lx, ly + 0.020 * hs, sh_thick - 0.001 * hs)),
                bm_bands.verts.new(_sh_pt(lx, ly + 0.020 * hs, sh_thick + 0.009 * hs)),
                bm_bands.verts.new(_sh_pt(lx, ly - 0.020 * hs, sh_thick + 0.009 * hs)),
            ])
        for i in range(len(b_loops) - 1):
            ra, rb = b_loops[i], b_loops[i + 1]
            for k in range(4):
                nk = (k + 1) % 4
                bm_bands.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_bands.faces.new(list(reversed(b_loops[0])))
        bm_bands.faces.new(b_loops[-1])
    v_loops = []
    for iv in range(1, n_v):
        ty = iv / float(n_v)
        ly = y_top + (y_bot - y_top) * ty
        vw = min(0.024 * hs, _kite_hw(ty) * 0.65)
        v_loops.append([
            bm_bands.verts.new(_sh_pt(-vw, ly, sh_thick - 0.001 * hs)),
            bm_bands.verts.new(_sh_pt( vw, ly, sh_thick - 0.001 * hs)),
            bm_bands.verts.new(_sh_pt( vw, ly, sh_thick + 0.0095 * hs)),
            bm_bands.verts.new(_sh_pt(-vw, ly, sh_thick + 0.0095 * hs)),
        ])
    for i in range(len(v_loops) - 1):
        ra, rb = v_loops[i], v_loops[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_bands.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bands.faces.new(list(reversed(v_loops[0])))
    bm_bands.faces.new(v_loops[-1])
    objs.append(_finish_solid("PenitentShieldIronBands", bm_bands, mat_rust, smooth=False))

    # Central Corroded Iron Boss + Brass Abbey Rivets
    hy = y_top + (y_bot - y_top) * 0.28
    boss_p = _sh_pt(0.0, hy, sh_thick + 0.010 * hs)
    objs.append(add_sphere_part(
        "PenitentShieldBoss", boss_p, 0.050 * hs, mat_iron,
        segs=12, rings=8, scale_vec=(1.0, 1.0, 0.62), rot_mat=sh_rot,
    ))
    objs.append(add_faceted_cylinder(
        "PenitentShieldBossCollar", boss_p - sh_z * (0.003 * hs),
        0.062 * hs, 0.058 * hs, 0.012 * hs, sh_rot, mat_brass, segs=10, bevel=0.002, smooth=False,
    ))
    bm_riv = bmesh.new()
    for i in range(0, m_b, 3):
        lx, ly = border_pts[i]
        in_v = Vector((-lx, 0.02 * hs - ly))
        if in_v.length > 1e-5:
            in_v.normalize()
        rp = _sh_pt(lx + in_v.x * (rim_w * 0.5), ly + in_v.y * (rim_w * 0.5), sh_thick + rim_t + 0.002 * hs)
        ret = bmesh.ops.create_uvsphere(bm_riv, u_segments=7, v_segments=5, radius=0.0072 * hs)
        bmesh.ops.transform(bm_riv, matrix=Matrix.Translation(rp), verts=ret["verts"])
    objs.append(make_bmesh_obj("PenitentShieldRivets", bm_riv, mat_brass, smooth=True))

    # 3. TWO Sturdy Leather Interior Forearm Straps wrapping cleanly around posed forearm.L + Grip Handle in hand.L!
    hf_l = _measure_posed_hand_frame(hero, "L")
    grip_p = hf_l["grip_center"]
    bm_st = bmesh.new()
    # Rear leather grip handle anchored cleanly from shield back straight through hand.L fist!
    h_ax = hf_l["grip_axis"].normalized()
    h_pts = [
        sh_pos + sh_y * (0.075 * hs) - sh_x * (0.065 * hs),
        grip_p + h_ax * (0.042 * hs),
        grip_p,
        grip_p - h_ax * (0.042 * hs),
        sh_pos - sh_y * (0.075 * hs) - sh_x * (0.065 * hs),
    ]
    loft_tube(bm_st, h_pts, [0.009 * hs, 0.0115 * hs, 0.0125 * hs, 0.0115 * hs, 0.009 * hs], segs=7)

    # Forearm enarme strap wrapping cleanly around the posed forearm & anchoring to shield back!
    arm_out = (sh_z - f_axis * sh_z.dot(f_axis)).normalized()
    arm_side = f_axis.cross(arm_out).normalized()
    for along_f in (0.36, 0.64):
        lc = f_head.lerp(f_tail, along_f)
        z_sh = (sh_pos - lc).dot(arm_out)
        s_pts = []
        for k in range(13):
            a = math.radians(-105.0 + 210.0 * (k / 12.0))
            if k == 0 or k == 12:
                sgn_s = -1.0 if k == 0 else 1.0
                s_pts.append(lc + arm_side * (sgn_s * 0.056 * hs) + arm_out * (z_sh + 0.006 * hs))
            else:
                s_pts.append(lc + arm_side * (math.sin(a) * 0.052 * hs) - arm_out * (math.cos(a) * 0.048 * hs))
        loft_tube(bm_st, s_pts, [0.011 * hs] * len(s_pts), segs=6, aspect_x=1.6, aspect_y=0.45)
    objs.append(make_bmesh_obj("PenitentShieldStraps", bm_st, mat_leather, smooth=True))
    return objs


def _build_censer_flail_posed(hf_r, hs, mat_wood, mat_leather, mat_iron, mat_rust, mat_glow_violet, mat_smoke):
    """Build a heavy spiked iron Censer-Flail gripped cleanly inside posed hand.R:
    oak handle + forged iron ferrule + linked iron chain curving cleanly outward/downward +
    spiked gothic iron censer head glowing smoky-violet!"""
    g_center = hf_r["grip_center"]
    # Shaft rises decisively UPWARD, slightly OUTWARD (-X) and FORWARD (-Y) so the heavy swinging
    # censer head hangs completely clear of the knight's shoulder, cuirass & legs!
    z_ax = Vector((-0.36, -0.34, 0.87)).normalized()
    x_hint = Vector((0.25, -0.95, 0.10)).normalized()
    x_ax = (x_hint - z_ax * x_hint.dot(z_ax)).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    s_rot = Matrix((x_ax, y_ax, z_ax)).transposed()

    def _w(lx, ly, lz):
        return g_center + s_rot @ Vector((lx, ly, lz))

    objs = []

    # 1. Sturdy Oak Flail Handle passing cleanly through curled hand.R
    bm_h = bmesh.new()
    h_pts = [_w(0, 0, (-0.175 + 0.575 * (i / 8.0)) * hs) for i in range(9)]
    h_rads = [(0.0155 + 0.0022 * (i / 8.0)) * hs for i in range(9)]
    loft_tube(bm_h, h_pts, h_rads, segs=10, up_hint=x_ax)
    objs.append(make_bmesh_obj("PenitentFlailHaft", bm_h, mat_wood, smooth=True))

    # Leather grip wrap bands + Spiked Iron Pommel + Forged Top Socket Cap & Ring
    bm_wr = bmesh.new()
    for wi in range(5):
        wz = (-0.080 + wi * 0.038) * hs
        loft_tube(bm_wr, [_w(0, 0, wz - 0.010 * hs), _w(0, 0, wz + 0.010 * hs)], [0.0185 * hs, 0.0185 * hs], segs=10)
    objs.append(make_bmesh_obj("PenitentFlailWrap", bm_wr, mat_leather, smooth=True))

    objs.append(add_faceted_cylinder(
        "PenitentFlailPommel", _w(0, 0, -0.186 * hs),
        0.023 * hs, 0.018 * hs, 0.026 * hs, s_rot, mat_iron, segs=8, bevel=0.003, smooth=False,
    ))
    top_cap_p = _w(0, 0, 0.408 * hs)
    objs.append(add_faceted_cylinder(
        "PenitentFlailCap", top_cap_p,
        0.024 * hs, 0.028 * hs, 0.056 * hs, s_rot, mat_rust, segs=8, bevel=0.003, smooth=False,
    ))
    ring_top = _w(0, 0, 0.448 * hs)
    bm_rt = bmesh.new()
    _add_chain_link(bm_rt, ring_top, z_ax, x_ax, length=0.036 * hs, width=0.024 * hs, wire_r=0.0045 * hs)
    objs.append(make_bmesh_obj("PenitentFlailTopRing", bm_rt, mat_iron, smooth=True))

    # 2. Linked Iron Chain draping dramatically outward-forward (-X, -Y) & downward to the Censer Head!
    cen_top = ring_top + Vector((-0.115 * hs, -0.095 * hs, -0.255 * hs))
    ch_pts = [
        ring_top,
        ring_top + Vector((-0.048 * hs, -0.042 * hs, -0.022 * hs)),
        ring_top + Vector((-0.095 * hs, -0.078 * hs, -0.105 * hs)),
        ring_top + Vector((-0.112 * hs, -0.092 * hs, -0.185 * hs)),
        cen_top,
    ]
    ch_obj = _build_chain_along_pts("PenitentFlailChain", ch_pts, mat_iron, link_len=0.026 * hs, link_w=0.015 * hs, wire_r=0.0034 * hs)
    if ch_obj:
        objs.append(ch_obj)

    # 3. Heavy Spiked Gothic Iron Censer Head (glowing smoky-violet inner core!)
    cen_c = cen_top + Vector((-0.008 * hs, -0.006 * hs, -0.095 * hs))
    # Top gothic dome cap + suspension loop
    objs.append(add_faceted_cylinder(
        "PenitentCenserCap", cen_c + Vector((0, 0, 0.068 * hs)),
        0.064 * hs, 0.022 * hs, 0.048 * hs, None, mat_iron, segs=8, bevel=0.003, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "PenitentCenserUpperBand", cen_c + Vector((0, 0, 0.038 * hs)),
        0.076 * hs, 0.072 * hs, 0.018 * hs, None, mat_rust, segs=8, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "PenitentCenserLowerBand", cen_c - Vector((0, 0, 0.040 * hs)),
        0.070 * hs, 0.074 * hs, 0.018 * hs, None, mat_rust, segs=8, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "PenitentCenserBottomCap", cen_c - Vector((0, 0, 0.068 * hs)),
        0.020 * hs, 0.062 * hs, 0.046 * hs, None, mat_iron, segs=8, bevel=0.003, smooth=False,
    ))

    # 8 Heavy Forged Iron Cage Bars + 8 Vicious Flail Spikes radiating around the equator + Bottom Spike!
    bm_sp = bmesh.new()
    for bi in range(8):
        a = 2.0 * math.pi * bi / 8.0
        ca, sa = math.cos(a), math.sin(a)
        # Vertical cage bar
        loft_tube(
            bm_sp,
            [
                cen_c + Vector((ca * 0.068 * hs, sa * 0.068 * hs,  0.042 * hs)),
                cen_c + Vector((ca * 0.076 * hs, sa * 0.076 * hs,  0.000)),
                cen_c + Vector((ca * 0.066 * hs, sa * 0.066 * hs, -0.042 * hs)),
            ],
            [0.0095 * hs, 0.0110 * hs, 0.0095 * hs], segs=6,
        )
        # Sharp forged iron flail spike jutting straight out from the cage equator!
        r_dir = Vector((ca, sa, 0.08 * (1.0 if bi % 2 == 0 else -1.0))).normalized()
        s_base = cen_c + r_dir * (0.070 * hs)
        s_tip  = cen_c + r_dir * (0.128 * hs)
        loft_tube(bm_sp, [s_base, s_tip], [0.0145 * hs, 0.0018 * hs], segs=5)

    # Bottom heavy crushing spike
    loft_tube(bm_sp, [cen_c - Vector((0, 0, 0.088 * hs)), cen_c - Vector((0, 0, 0.148 * hs))], [0.018 * hs, 0.002 * hs], segs=5)
    objs.append(make_bmesh_obj("PenitentCenserCageSpikes", bm_sp, mat_iron, smooth=False))

    # Glowing Smoky-Violet Emissive Censer Core visible cleanly through all 8 gothic cage slots!
    objs.append(add_sphere_part(
        "PenitentCenserVioletCore", cen_c, 0.056 * hs, mat_glow_violet,
        segs=14, rings=10, scale_vec=(0.98, 0.98, 1.06),
    ))
    # 1 slender asymmetrical curling smoky-violet incense wisp drifting organically backward/upward
    bm_sm = bmesh.new()
    sm_pts, sm_rads = [], []
    for k in range(8):
        u = k / 7.0
        sm_pts.append(
            cen_c + Vector((
                (-0.032 - 0.048 * u + 0.022 * math.sin(u * math.pi * 2.0)) * hs,
                (0.028 + 0.088 * (u ** 1.15)) * hs,
                (0.035 + 0.145 * u) * hs,
            ))
        )
        sm_rads.append((0.0125 * (1.0 - 0.82 * u) + 0.002) * hs)
    loft_tube(bm_sm, sm_pts, sm_rads, segs=6)
    objs.append(make_bmesh_obj("PenitentCenserSmoke", bm_sm, mat_smoke, smooth=True))
    return objs


def build_enemy_abbey_penitent():
    clear_scene()
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.03,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.85},
    )
    hs = hero.total_scale
    hb = hero.get_head_bounds()

    # 1. Gaunt Desiccated Undead Monk-Knight Face + Dark Mail/Undershirt UV Paint
    c_mail     = hex_rgb01("#373539")
    c_mail_l   = hex_rgb01("#524d52")
    c_crimson  = hex_rgb01("#5a1d28")
    c_gaunt    = hex_rgb01("#3e3a3c")
    c_undead   = hex_rgb01("#7b757e")
    c_undead_s = hex_rgb01("#423c46")
    c_socket   = hex_rgb01("#09070c")

    def paint_penitent(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_mail
        ax = np.abs(X)

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [20, 21, 11, 12])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        is_torso = (~is_head) & (~is_arms) & (~is_hands)

        # Corroded chainmail/padded gambeson texture on arms & thighs
        rings = 0.5 + 0.5 * np.sin(X * 260.0 + Z * 260.0) * np.cos(X * 260.0 - Z * 260.0)
        rgb[is_arms] = c_mail * (0.78 + 0.28 * rings[is_arms, None]) + c_mail_l * (0.14 * rings[is_arms, None])
        legs_m = is_torso & (Z < 0.92)
        rgb[legs_m] = c_mail * (0.82 + 0.20 * rings[legs_m, None])
        # Dark iron gauntlets over hands
        rgb[is_hands] = c_gaunt

        # Sunken shadowy undead face with smooth radial Gaussian hollowing (zero hard boxes!)
        neck_m = (Z > 1.37) & (Z < 1.475) & (ax < 0.095)
        rgb[neck_m] = c_socket * 0.75 + c_undead_s * 0.25
        rgb[is_head] = np.where((NY[is_head] > 0.05)[..., None], c_undead_s, c_undead)
        front_f = is_head & (Y < -0.020)
        # Smooth organic dark hollow eye sockets around (+-0.031, z=1.564)
        eye_r2 = ((ax - 0.031) / 0.022) ** 2 + ((Z - 1.564) / 0.017) ** 2
        eye_w = np.where(front_f, np.exp(-eye_r2 * 1.35), 0.0)
        # Gaunt hollowed cheeks & deep upper brow shadow
        cheek_r2 = ((ax - 0.036) / 0.022) ** 2 + ((Z - 1.518) / 0.024) ** 2
        cheek_w = np.where(front_f, np.exp(-cheek_r2) * 0.55, 0.0)
        brow_w = np.where(front_f, np.clip((Z - 1.576) / 0.032, 0.0, 1.0) * 0.78, 0.0)
        dark_w = np.clip(np.maximum(eye_w, np.maximum(cheek_w, brow_w)), 0.0, 0.96)
        rgb = rgb * (1.0 - dark_w[..., None]) + c_socket * dark_w[..., None]
        lips = (FS == 8) & (Y < -0.090)
        rgb[lips] = c_socket * 0.75 + c_undead_s * 0.25
        return rgb

    hero.paint_body_uv_texture(
        "enemy_abbey_penitent", paint_penitent, res=1024,
        roughness=0.80, metallic=0.10, coat=0.0, mobile_mat_type=0,
    )
    hero.paint_eyeballs(sclera_hex="#180c22", iris_hex="#d946ef", pupil_hex="#f0abfc")

    # 2. Weathered Rusted Steel, Wine-Crimson Monastic Cloth & Glowing Violet PBR Materials
    mat_steel      = make_pbr_mat("PenitentSteel",     "#5e5a5c", metallic=0.82, roughness=0.46, coat=0.04, mobile_mat_type=1)
    mat_steel_d    = make_pbr_mat("PenitentSteelD",    "#433f42", metallic=0.82, roughness=0.52, coat=0.04, mobile_mat_type=1)
    mat_rust       = make_pbr_mat("PenitentRustIron",  "#6b4738", metallic=0.72, roughness=0.58, coat=0.02, mobile_mat_type=1)
    mat_brass      = make_pbr_mat("PenitentBrass",     "#9a7b45", metallic=0.82, roughness=0.38, coat=0.05, mobile_mat_type=1)
    mat_crimson    = make_pbr_mat("PenitentCrimson",   "#5a1d28", metallic=0.00, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_crimson_d  = make_pbr_mat("PenitentCrimsonD",  "#3e121b", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_cowl       = make_pbr_mat("PenitentCharcoal",  "#272429", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_leather    = make_pbr_mat("PenitentLeather",   "#38271c", metallic=0.02, roughness=0.80, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_boot       = make_pbr_mat("PenitentBoot",      "#2c221d", metallic=0.04, roughness=0.76, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_wood       = make_pbr_mat("PenitentOak",       "#523a28", metallic=0.00, roughness=0.80, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_wood_d     = make_pbr_mat("PenitentOakDark",   "#2b1e15", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_eye_glow   = make_pbr_mat("PenitentEyeGlow",   "#d946ef", metallic=0.00, roughness=0.14, emission_hex="#d946ef", emission_strength=3.6, mobile_mat_type=3)
    mat_censer_g   = make_pbr_mat("PenitentCenserGlow", "#a855f7", metallic=0.00, roughness=0.18, emission_hex="#a855f7", emission_strength=3.0, mobile_mat_type=3)
    mat_smoke      = make_pbr_mat("PenitentSmoke",     "#6b3a94", metallic=0.00, roughness=0.72, emission_hex="#7e22ce", emission_strength=0.9, mobile_mat_type=3)

    # 3. Armored Boots + Weathered Rusted Steel Greaves & Pointed Knee Poleyns
    hero.build_fitted_boots(
        "PenitentBoots", mat_boot, top_z=0.39, cuff_flare=0.016,
        sole_mat=mat_cowl, trim_mat=mat_rust, trim_band=0.036,
    )
    hero.extract_shell(
        "PenitentGreaves",
        lambda rx, ry, rz, fs: (0.14 <= rz <= 0.435) and (fs in (14, 15, 22, 23)),
        mat_steel, offset=0.011, thickness=0.010, smooth_iters=2,
    )
    # Pointed steel knee poleyns attached to thigh bones
    for side, sgn, bname in (("L", 1.0, "thigh.L"), ("R", -1.0, "thigh.R")):
        th_h, th_t, _ = hero.get_bone_rest_info(bname)
        for po in _build_medieval_knee_poleyn(
            f"PenitentPoleyn_{side}",
            Vector((th_t.x, th_t.y - 0.036 * hs, th_t.z + 0.012 * hs)),
            (0.056 * hs, 0.054 * hs, 0.062 * hs),
            mat_rust if side == "L" else mat_steel, mat_brass, side_sgn=sgn,
        ):
            hero.attach_rigid_to_bone(po, bname)

    # 4. Weathered Rusted Steel Half-Plate Cuirass, Gorget, Pauldrons & Vambraces
    hero.extract_shell(
        "PenitentCuirass",
        lambda rx, ry, rz, fs: (0.985 <= rz <= 1.385) and (fs in (1, 18, 19)) and (abs(rx) < 0.168),
        mat_steel, offset=0.012, thickness=0.015, smooth_iters=4,
    )
    # Rusted steel waist fauld lame + gorget collar band
    hero.extract_shell(
        "PenitentFauld",
        lambda rx, ry, rz, fs: (0.925 <= rz <= 1.005) and (fs in (18, 19)) and (abs(rx) < 0.176),
        mat_rust, offset=0.016, thickness=0.012, smooth_iters=3,
    )
    hero.extract_shell(
        "PenitentGorget",
        lambda rx, ry, rz, fs: (1.355 <= rz <= 1.435) and (fs in (1, 18)) and (abs(rx) < 0.135),
        mat_steel_d, offset=0.016, thickness=0.011, smooth_iters=2,
    )
    # Raised tarnished brass Abbey Cross relief sitting proudly on the front breastplate!
    hero.attach_rigid_to_bone(
        add_faceted_box("PenitentChestCrossV", Vector((0.0, -0.169 * hs, 1.210 * hs)), (0.022 * hs, 0.016 * hs, 0.132 * hs), rot_deg(-8, 0, 0), mat_brass, bevel=0.003),
        "chest",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box("PenitentChestCrossH", Vector((0.0, -0.172 * hs, 1.242 * hs)), (0.094 * hs, 0.016 * hs, 0.022 * hs), rot_deg(-8, 0, 0), mat_brass, bevel=0.003),
        "chest",
    )

    # Layered Rusted Steel Pauldrons on both shoulders
    for side, sgn, bname in (("L", 1.0, "uarm.L"), ("R", -1.0, "uarm.R")):
        sh_h, _, _ = hero.get_bone_rest_info(bname)
        for po in _build_curved_pauldron(
            f"PenitentPauldron_{side}", sh_h, sgn, hs,
            mat_steel, mat_rust, mat_brass, n_lames=2,
        ):
            hero.attach_rigid_to_bone(po, bname)

    # Corroded Steel Forearm Vambraces + Gauntlet Cuffs
    hero.extract_shell(
        "PenitentVambraces",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.900 <= rz <= 1.075),
        mat_steel_d, offset=0.008, thickness=0.010, cuff_z_band=(1.030, 1.075), cuff_flare=0.009, smooth_iters=2,
    )
    # Heavy Leather Waist Belt + Iron Buckle
    hero.extract_shell(
        "PenitentBelt",
        lambda rx, ry, rz, fs: (0.935 <= rz <= 0.995) and (abs(rx) < 0.195),
        mat_leather, offset=0.024, thickness=0.012, smooth_iters=2,
    )
    ph, pt, _ = hero.get_bone_rest_info("pelvis")
    belt_z = ph.z + (pt.z - ph.z) * 0.92
    hero.attach_rigid_to_bone(
        add_faceted_box("PenitentBeltBuckle", Vector((0.0, -0.155 * hs, belt_z)), (0.056 * hs, 0.024 * hs, 0.052 * hs), None, mat_brass, bevel=0.004),
        "pelvis",
    )

    # 5. Corroded Iron Barbute Helmet + Tattered Charcoal Monastic Cowl + Glowing Eyes!
    for ho in _build_barbute_cowl_helmet(hb, hs, mat_steel, mat_rust, mat_cowl, mat_eye_glow):
        hero.attach_rigid_to_bone(ho, "head")

    # (Abbey Kite Shield mounted post-pose on posed forearm.L so its kite silhouette stands heroically upright!)

    # 7. Grim Undead Crusader Combat Stance (Shield angled forward-left, Censer-Flail raised right!)
    pose_angles = {
        "pelvis":     ( 5,  14,  0),
        "spine":      ( 6,  10,  0),
        "chest":      ( 6,  10,  0),
        "neck":       (-4, -14,  0),
        "head":       (-6, -16,  0),
        "clavicle.L": ( 2,   0,  4),
        "clavicle.R": (-2,   0, -4),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.175 * hs, -0.135 * hs, 0.072 * hs),
            "pole":   ( 0.240 * hs, -0.620 * hs, 0.450 * hs),
        },
        "leg.R": {
            "target": (-0.185 * hs,  0.125 * hs, 0.072 * hs),
            "pole":   (-0.230 * hs, -0.440 * hs, 0.450 * hs),
        },
        "arm.L": {
            # Shield arm braced defensively forward-left, angled outward cleanly clear of tabard & knees
            "target": ( 0.325 * hs, -0.335 * hs, 1.070 * hs),
            "pole":   ( 0.540 * hs,  0.055 * hs, 1.010 * hs),
            "twist":  -16.0,
            "hand_euler": (10.0, -14.0, -18.0),
        },
        "arm.R": {
            # Flail arm raised boldly outward-right so the spiked censer hangs dynamically clear!
            "target": (-0.430 * hs, -0.255 * hs, 1.240 * hs),
            "pole":   (-0.560 * hs,  0.155 * hs, 1.030 * hs),
            "twist":  -12.0,
            "hand_euler": (-8.0, 10.0, 12.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.042 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -14.0, "R": 14.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("AbbeyPenitent", radius=0.45, height=0.090, style="crypt_bones", seed=72)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 8. Tattered Wine-Crimson & Charcoal Monastic Tabard Panels (Front & Back) + Tattered Mantle Cloak!
    waist_z = bones["pelvis"]["tail"].z - 0.018
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    clearance_targets = [hero.body] + [o for o in hero.all_objs if any(k in o.name.lower() for k in ("boot", "greave", "poleyn"))]
    for pname, out_d, top_hw, bot_hw, pmat, seed_t in (
        ("PenitentTabardF", pel_fwd,  0.096, 0.148, mat_crimson, 721),
        ("PenitentTabardB", pel_back, 0.105, 0.165, mat_crimson_d, 722),
    ):
        trng = random.Random(seed_t)
        u_s, v_s = 12, 12
        jags = [trng.uniform(-0.055, 0.025) for _ in range(u_s + 1)]
        bm_t = bmesh.new()
        grid = []
        drop_len = waist_z - (base_top_z + 0.115)
        start_out = math.hypot(out_d.x * (w_rx + 0.028), out_d.y * (w_ry + 0.028))
        for iv in range(v_s + 1):
            tv = iv / float(v_s)
            hw_t = top_hw + (bot_hw - top_hw) * (tv ** 1.08)
            row = []
            for iu in range(u_s + 1):
                tu = (iu / float(u_s)) * 2.0 - 1.0
                # Jagged torn monastic battle hem + flutter pleats
                tatter = jags[iu] * (tv ** 2.1) - 0.032 * abs(math.sin(tu * 4.8 + 0.5)) * (tv ** 2.0)
                fold = 0.012 * math.sin(tu * math.pi * 3.0 + tv * 1.6) * tv
                out_off = start_out + (0.210 - start_out) * (tv ** 1.05) + 0.014 * (1.0 - tu * tu) + fold
                pt = Vector((w_center.x, w_center.y, waist_z - drop_len * tv + tatter)) + pel_side * (tu * hw_t) + out_d * out_off
                row.append(bm_t.verts.new(pt))
            grid.append(row)
        for iv in range(v_s):
            for iu in range(u_s):
                bm_t.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
        tab_o = make_bmesh_obj(pname, bm_t, pmat, smooth=True)
        enforce_body_clearance(tab_o, clearance_targets, min_gap=0.016, push_bias=out_d, smooth_iters=3, pin_top_z=waist_z - 0.015)
        solidify_and_apply(tab_o, 0.008, offset=1.0, smooth=True)
        hero.add_post_prop(tab_o)

    # Tattered Charcoal Monastic Shoulder Mantle / Back Cape
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    cape = build_flowing_cape(
        "PenitentTatteredCape",
        sh_l, sh_r, neck_p,
        mat_cowl,
        length=0.88,
        top_w_mult=0.90,
        bot_w=0.58,
        back_sweep=0.22,
        side_sway=-0.05,
        folds=7,
        fold_amp=0.026,
        thickness=0.009,
        floor_clear=base_top_z + 0.095,
        shoulder_drape=True,
    )
    enforce_body_clearance(cape, clearance_targets, min_gap=0.016, push_bias=Vector((0.0, 1.0, 0.0)), smooth_iters=2)
    hero.add_post_prop(cape)

    # 9. Upright Cracked Iron-Banded Wooden Abbey Kite Shield Strapped Cleanly to Posed `farm.L`/`hand.L`!
    for so in _build_abbey_kite_shield_posed_L(hero, bones, hs, mat_wood, mat_wood_d, mat_steel_d, mat_rust, mat_brass, mat_leather):
        hero.add_post_prop(so)

    # 10. Heavy Spiked Iron Censer-Flail Mounted Cleanly Inside Posed `hand.R`!
    hf_r_post = _measure_posed_hand_frame(hero, "R")
    for fo in _build_censer_flail_posed(hf_r_post, hs, mat_wood, mat_leather, mat_steel, mat_rust, mat_censer_g, mat_smoke):
        hero.add_post_prop(fo)

    all_objs = list(hero.all_objs) + base_objs
    export_and_verify_mini(
        "enemy_abbey_penitent",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ===========================================================================
# 3. BLACK HEARTH WARLOCK (`enemy_coven_warlock`) — Region 7 / Crypt Commander
# ===========================================================================

def _build_warlock_mask_and_antler_crown(hb, hs, mat_silver, mat_iron, mat_antler, mat_cowl, mat_eye_glow, mat_ember_glow):
    """Sculpt a haunting tarnished silver occult full-face mask, dark draped cloth coif,
    and a dramatic twisted iron-and-antler Horned Ritual Crown!"""
    objs = []
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    hh = hb["height"]
    eye_z = hb["eye_z"]

    # 1. Close-Fitting Dark Obsidian Cloth Coif wrapping skull/neck cleanly behind the silver mask
    bm_cf = bmesh.new()
    u_c, v_c = 22, 13
    c_grid = []
    for iv in range(v_c + 1):
        tv = iv / float(v_c)
        row = []
        taper_x = 1.0 - (max(0.0, (tv - 0.25) / 0.75) ** 1.6) * 0.62
        taper_z = 1.0 - (max(0.0, (tv - 0.30) / 0.70) ** 1.7) * 0.58
        for iu in range(u_c + 1):
            tu = (iu / float(u_c)) * 2.0 - 1.0
            ang = tu * math.radians(146.0)
            ca, sa = math.cos(ang), math.sin(ang)
            rx_c = hw * 1.15 * taper_x
            rz_c = (hh * 0.54) * taper_z
            y_front = hb["min_y"] + 0.030 * hs
            y_back  = hb["max_y"] + 0.048 * hs
            sy = y_front + (y_back - y_front) * (tv ** 0.92)
            collar_drop = -0.055 * hs * (max(0.0, -ca) ** 1.45) * (1.0 - 0.55 * tv)
            px = hc.x + sa * rx_c
            pz = hc.z + 0.008 * hs + ca * rz_c + collar_drop
            row.append(bm_cf.verts.new(Vector((px, sy, pz))))
        c_grid.append(row)
    for iv in range(v_c):
        for iu in range(u_c):
            bm_cf.faces.new((c_grid[iv][iu], c_grid[iv][iu + 1], c_grid[iv + 1][iu + 1], c_grid[iv + 1][iu]))
    back_r = c_grid[-1]
    bc = sum((v.co for v in back_r), Vector()) / len(back_r)
    tip_v = bm_cf.verts.new(bc + Vector((0.0, 0.015 * hs, -0.012 * hs)))
    for iu in range(u_c):
        bm_cf.faces.new((back_r[iu], back_r[iu + 1], tip_v))
    coif_o = make_bmesh_obj("WarlockHeadCoif", bm_cf, mat_cowl, smooth=True)
    solidify_and_apply(coif_o, 0.010 * hs, offset=1.0, subsurf=1, smooth=True)
    objs.append(coif_o)

    # 2. Aristocratic Sculpted Tarnished Silver Occult Full-Face Mask (refined brow, cheekbones,
    #    sculpted nose bridge, stoic lips & smooth dark recessed almond eye hollows — ZERO jagged holes!)
    bm_mk = bmesh.new()
    u_m, v_m = 28, 22
    m_grid = []
    z_top = hb["max_z"] - 0.022 * hs
    z_bot = hb["min_z"] + 0.004 * hs
    for iv in range(v_m + 1):
        tv = iv / float(v_m)
        z_cur = z_top + (z_bot - z_top) * tv
        row = []
        for iu in range(u_m + 1):
            tu = (iu / float(u_m)) * 2.0 - 1.0
            ang = tu * math.radians(80.0)
            ca, sa = math.cos(ang), math.sin(ang)
            # Elegant tapering Gothic inquisitor / sovereign visage contour (narrowing smoothly to pointed chin!)
            taper_w = 1.0 - 0.38 * (tv ** 1.65) - 0.14 * ((1.0 - tv) ** 2.2)
            # Sculpted facial anatomy: regal brow arch, sharp nose bridge, high cheekbones, faint stoic lips
            brow_arch = 0.011 * hs * math.exp(-(((tv - 0.27) / 0.065) ** 2)) * (0.4 + 0.6 * math.exp(-(((abs(tu) - 0.28) / 0.25) ** 2)))
            nose_bridge = 0.026 * hs * math.exp(-((tu / 0.105) ** 2)) * math.exp(-(((tv - 0.49) / 0.20) ** 2))
            nose_tip = 0.014 * hs * math.exp(-((tu / 0.12) ** 2)) * math.exp(-(((tv - 0.59) / 0.065) ** 2))
            cheek = 0.012 * hs * math.exp(-(((abs(tu) - 0.40) / 0.18) ** 2)) * math.exp(-(((tv - 0.54) / 0.13) ** 2))
            lip_ridge = 0.0075 * hs * math.exp(-((tu / 0.22) ** 2)) * math.exp(-(((tv - 0.74) / 0.042) ** 2))
            chin_prom = 0.010 * hs * math.exp(-((tu / 0.20) ** 2)) * math.exp(-(((tv - 0.90) / 0.09) ** 2))
            # Smooth deep concave eye orbital hollows (NO jagged polygon cutouts!)
            eye_recess = -0.017 * hs * math.exp(-(((abs(tu) - 0.30) / 0.135) ** 2)) * math.exp(-(((tv - 0.37) / 0.062) ** 2))

            px = hc.x + sa * (hw * 1.03 * taper_w)
            py = hc.y - ca * (hd * 1.00 * (1.0 - 0.12 * tv)) - (brow_arch + nose_bridge + nose_tip + cheek + lip_ridge + chin_prom + eye_recess)
            chin_drop = -0.018 * hs * (1.0 - abs(tu)) * (tv ** 2.2)
            crown_peak = 0.014 * hs * max(0.0, 1.0 - abs(tu) * 2.4) * ((1.0 - tv) ** 2.0)
            row.append(bm_mk.verts.new(Vector((px, py, z_cur + chin_drop + crown_peak))))
        m_grid.append(row)

    for iv in range(v_m):
        for iu in range(u_m):
            bm_mk.faces.new((m_grid[iv][iu], m_grid[iv][iu + 1], m_grid[iv + 1][iu + 1], m_grid[iv + 1][iu]))
    mask_o = make_bmesh_obj("WarlockSilverMask", bm_mk, mat_silver, smooth=True)
    solidify_and_apply(mask_o, 0.007 * hs, offset=1.0, smooth=True)
    objs.append(mask_o)

    # Dark Obsidian Almond Eye-Socket Inserts + Fierce Glowing Violet Eyes + Etched Iron Brow Filigree!
    mat_mask_void = make_pbr_mat("WarlockMaskVoid", "#09070e", metallic=0.10, roughness=0.90, mobile_mat_type=0)
    objs.append(add_faceted_box(
        "WarlockMaskBrowCrest",
        Vector((hc.x, hb["min_y"] - 0.012 * hs, eye_z + 0.044 * hs)),
        (0.011 * hs, 0.010 * hs, 0.048 * hs), rot_deg(12, 0, 0), mat_iron, bevel=0.002,
    ))
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        # Sleek dark almond orbital cutout illusion nestled cleanly in the sculpted silver mask hollow
        sock_p = Vector((hc.x + sgn * 0.031 * hs, hb["min_y"] - 0.003 * hs, eye_z + 0.005 * hs))
        objs.append(add_sphere_part(
            f"WarlockMaskSocket_{lbl}", sock_p, 0.0165 * hs, mat_mask_void,
            segs=10, rings=8, scale_vec=(1.35, 0.42, 0.54),
            rot_mat=rot_deg(0, -sgn * 14.0, sgn * 12.0),
        ))
        # Sharp glowing violet occult eye gleaming inside the dark almond socket!
        eye_p = Vector((hc.x + sgn * 0.031 * hs, hb["min_y"] - 0.009 * hs, eye_z + 0.005 * hs))
        objs.append(add_sphere_part(
            f"WarlockMaskEye_{lbl}", eye_p, 0.0092 * hs, mat_eye_glow,
            segs=10, rings=8, scale_vec=(1.28, 0.45, 0.44),
            rot_mat=rot_deg(0, -sgn * 14.0, sgn * 12.0),
        ))

    # 3. DRAMATIC TWISTED IRON-AND-ANTLER HORNED RITUAL CROWN!
    crown_z = hb["max_z"] - 0.040 * hs
    # Forged dark-iron gothic circlet band wrapping tightly around brow & temples
    bm_cr = bmesh.new()
    cr_pts = []
    for k in range(29):
        a = 2.0 * math.pi * (k % 28) / 28.0
        ca, sa = math.cos(a), math.sin(a)
        front_dip = -0.014 * hs * max(0.0, -sa) ** 2.0
        cr_pts.append(Vector((hc.x + ca * (hw * 1.18), hc.y + sa * (hd * 1.16), crown_z + front_dip)))
    loft_tube(bm_cr, cr_pts, [0.0145 * hs] * len(cr_pts), segs=8, aspect_x=0.72, aspect_y=1.35, cap_start=False, cap_end=False)

    # 5 Forged Iron Gothic Crown Spikes rising along the front/sides of the circlet
    for sp_ang, sp_h in ((-55, 0.068), (-26, 0.088), (0, 0.118), (26, 0.088), (55, 0.068)):
        a = math.radians(-90.0 + sp_ang)
        ca, sa = math.cos(a), math.sin(a)
        p0 = Vector((hc.x + ca * (hw * 1.18), hc.y + sa * (hd * 1.16), crown_z + 0.005 * hs))
        p1 = p0 + Vector((ca * 0.022 * hs, sa * 0.025 * hs, sp_h * hs))
        loft_tube(bm_cr, [p0, p1], [0.0135 * hs, 0.0022 * hs], segs=5)
    objs.append(make_bmesh_obj("WarlockIronCrown", bm_cr, mat_iron, smooth=False))

    # Central Glowing Hearth-Ember Jewel set in the crown front peak
    objs.append(add_sphere_part(
        "WarlockCrownEmberGem",
        Vector((hc.x, hc.y - hd * 1.24, crown_z + 0.024 * hs)),
        0.016 * hs, mat_ember_glow, segs=10, rings=8, scale_vec=(0.82, 0.65, 1.32),
    ))

    # Twin Sweeping Twisted Stag Antlers / Ritual Horns rising grandly from the iron crown!
    bm_ant = bmesh.new()
    bm_bnd = bmesh.new()
    for sgn in (-1.0, 1.0):
        base_p = Vector((hc.x + sgn * (hw * 1.06), hc.y - hd * 0.25, crown_z + 0.014 * hs))
        # Iron binding collar at antler base
        loft_tube(bm_bnd, [base_p - Vector((0, 0, 0.010 * hs)), base_p + Vector((sgn * 0.025 * hs, 0.0, 0.028 * hs))],
                  [0.025 * hs, 0.021 * hs], segs=8)
        # Main curved, sweeping twisted antler beam (sweeping out, back, and grandly upward!)
        beam_pts = [
            base_p,
            base_p + Vector((sgn * 0.075 * hs, -0.015 * hs, 0.078 * hs)),
            base_p + Vector((sgn * 0.165 * hs,  0.012 * hs, 0.165 * hs)),
            base_p + Vector((sgn * 0.228 * hs,  0.048 * hs, 0.262 * hs)),
            base_p + Vector((sgn * 0.238 * hs,  0.055 * hs, 0.365 * hs)),
            base_p + Vector((sgn * 0.185 * hs,  0.028 * hs, 0.435 * hs)),
        ]
        beam_rads = [0.021 * hs, 0.0185 * hs, 0.0155 * hs, 0.0125 * hs, 0.0082 * hs, 0.0025 * hs]
        loft_tube(bm_ant, beam_pts, beam_rads, segs=8)

        # Forward brow tine jutting menacingly forward & up
        loft_tube(
            bm_ant,
            [
                beam_pts[1],
                beam_pts[1] + Vector((sgn * 0.018 * hs, -0.068 * hs, 0.048 * hs)),
                beam_pts[1] + Vector((sgn * 0.010 * hs, -0.095 * hs, 0.112 * hs)),
            ],
            [0.0125 * hs, 0.0080 * hs, 0.0022 * hs], segs=6,
        )
        # Mid inner ritual tine curving inward toward crown center
        loft_tube(
            bm_ant,
            [
                beam_pts[2],
                beam_pts[2] + Vector((-sgn * 0.032 * hs, -0.022 * hs, 0.068 * hs)),
                beam_pts[2] + Vector((-sgn * 0.062 * hs, -0.015 * hs, 0.135 * hs)),
            ],
            [0.0115 * hs, 0.0075 * hs, 0.0022 * hs], segs=6,
        )
        # Upper outer forked crown tine
        loft_tube(
            bm_ant,
            [
                beam_pts[3],
                beam_pts[3] + Vector((sgn * 0.062 * hs, 0.022 * hs, 0.064 * hs)),
                beam_pts[3] + Vector((sgn * 0.072 * hs, 0.035 * hs, 0.132 * hs)),
            ],
            [0.0105 * hs, 0.0068 * hs, 0.0022 * hs], segs=6,
        )
    objs.append(make_bmesh_obj("WarlockRitualAntlers", bm_ant, mat_antler, smooth=True))
    objs.append(make_bmesh_obj("WarlockAntlerIronBands", bm_bnd, mat_iron, smooth=False))
    return objs


def _build_hearth_staff_posed(hf_r, base_top_z, hs, mat_obsidian, mat_iron, mat_silver, mat_burgundy, mat_ember, mat_violet):
    """Build a tall forked obsidian-and-iron Hearth Staff gripped cleanly in posed hand.R,
    planted firmly onto the base and crowned with a blazing violet-and-ember flame orb!"""
    g_center = hf_r["grip_center"]
    # Staff leans slightly dramatically outward-forward (-X, -Y) while planting its iron butt cleanly on the base!
    z_ax = Vector((-0.09, -0.10, 0.99)).normalized()
    x_hint = Vector((0.96, -0.25, 0.0)).normalized()
    x_ax = (x_hint - z_ax * x_hint.dot(z_ax)).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    s_rot = Matrix((x_ax, y_ax, z_ax)).transposed()

    # Exact distance down along -z_ax so butt ferrule rests cleanly on base_top_z!
    t_bot = (base_top_z + 0.010 - g_center.z) / max(0.25, z_ax.z)
    t_top = 0.625 * hs

    def _w(lx, ly, lz):
        return g_center + s_rot @ Vector((lx, ly, lz))

    objs = []

    # 1. Twisted Gnarled Obsidian-and-Iron Staff Shaft passing straight through hand.R!
    bm_sh = bmesh.new()
    n_st = 18
    sh_pts, sh_rads = [], []
    for i in range(n_st + 1):
        u = i / float(n_st)
        lz = t_bot + (t_top - t_bot) * u
        # Keep grip section (near lz=0) dead straight inside the fist, gentle organic curve near top!
        wob_amp = 0.0075 * hs * min(1.0, abs(lz) / (0.14 * hs))
        lx = wob_amp * math.sin(u * math.pi * 3.0)
        ly = wob_amp * math.cos(u * math.pi * 2.5)
        sh_pts.append(_w(lx, ly, lz))
        sh_rads.append((0.0155 + 0.0055 * (u ** 1.3)) * hs)
    loft_tube(bm_sh, sh_pts, sh_rads, segs=10, up_hint=x_ax)
    objs.append(make_bmesh_obj("WarlockStaffShaft", bm_sh, mat_obsidian, smooth=True))

    # Burgundy wrapped leather hand-grip + Iron butt ferrule + Iron decorative collar bands
    bm_wr = bmesh.new()
    for wi in range(5):
        wz = (-0.078 + wi * 0.038) * hs
        loft_tube(bm_wr, [_w(0, 0, wz - 0.010 * hs), _w(0, 0, wz + 0.010 * hs)], [0.0195 * hs, 0.0195 * hs], segs=10)
    objs.append(make_bmesh_obj("WarlockStaffGrip", bm_wr, mat_burgundy, smooth=True))

    objs.append(add_faceted_cylinder(
        "WarlockStaffButt", _w(0, 0, t_bot + 0.025 * hs),
        0.014 * hs, 0.020 * hs, 0.062 * hs, s_rot, mat_iron, segs=8, bevel=0.002, smooth=False,
    ))
    for ci, cz in enumerate((0.26 * hs, 0.54 * hs, t_top - 0.015 * hs)):
        objs.append(add_faceted_cylinder(
            f"WarlockStaffRing_{ci}", _w(0, 0, cz),
            0.026 * hs, 0.024 * hs, 0.024 * hs, s_rot, mat_silver if ci == 1 else mat_iron,
            segs=8, bevel=0.002, smooth=False,
        ))

    # 2. Dramatic Forked Obsidian-and-Iron Hearth Cradle crowning the staff!
    fork_base = _w(0, 0, t_top)
    orb_c = _w(0, 0, t_top + 0.145 * hs)

    bm_fk = bmesh.new()
    bm_fk_i = bmesh.new()
    for sgn in (-1.0, 1.0):
        # Sweeping twin curved obsidian prongs cradling the glowing hearth orb
        p_pts = [
            _w(0, 0, t_top - 0.018 * hs),
            _w(sgn * 0.068 * hs,  0.005 * hs, t_top + 0.048 * hs),
            _w(sgn * 0.118 * hs, -0.008 * hs, t_top + 0.135 * hs),
            _w(sgn * 0.102 * hs, -0.012 * hs, t_top + 0.228 * hs),
            _w(sgn * 0.048 * hs,  0.000,      t_top + 0.285 * hs),
        ]
        loft_tube(bm_fk, p_pts, [0.020 * hs, 0.0175 * hs, 0.015 * hs, 0.0115 * hs, 0.0042 * hs], segs=7)

        # Secondary outer forged iron barb/spur jutting dramatically off each fork arm!
        b_pts = [
            _w(sgn * 0.105 * hs, 0.0, t_top + 0.110 * hs),
            _w(sgn * 0.168 * hs, 0.0, t_top + 0.168 * hs),
            _w(sgn * 0.185 * hs, 0.0, t_top + 0.235 * hs),
        ]
        loft_tube(bm_fk_i, b_pts, [0.011 * hs, 0.0072 * hs, 0.0020 * hs], segs=6)

    # Forged iron crescent ring framing the orb vertically inside the forks
    ring_pts = []
    for k in range(21):
        a = 2.0 * math.pi * (k % 20) / 20.0
        ring_pts.append(orb_c + s_rot @ Vector((math.cos(a) * 0.094 * hs, 0.0, math.sin(a) * 0.094 * hs)))
    loft_tube(bm_fk_i, ring_pts, [0.0068 * hs] * len(ring_pts), segs=6, cap_start=False, cap_end=False)

    objs.append(make_bmesh_obj("WarlockStaffForkObsidian", bm_fk, mat_obsidian, smooth=True))
    objs.append(make_bmesh_obj("WarlockStaffForkIron", bm_fk_i, mat_iron, smooth=False))

    # 3. Emissive Glowing Violet-and-Ember Flame Orb (#f97316 core + #a855f7 swirling arcane flames!)
    objs.append(add_sphere_part(
        "WarlockStaffEmberCore", orb_c, 0.056 * hs, mat_ember,
        segs=16, rings=12, scale_vec=(0.96, 0.96, 1.08),
    ))
    bm_fl = bmesh.new()
    for fi in range(6):
        ang = 2.0 * math.pi * fi / 6.0
        f_pts, f_rads = [], []
        for k in range(7):
            u = k / 6.0
            a_sw = ang + u * 1.65
            rad_sw = (0.052 * (1.0 - 0.65 * u) + 0.014 * math.sin(u * math.pi)) * hs
            lz_f = (-0.012 + 0.168 * (u ** 1.05)) * hs
            f_pts.append(orb_c + s_rot @ Vector((math.cos(a_sw) * rad_sw, math.sin(a_sw) * rad_sw, lz_f)))
            f_rads.append((0.0175 * (1.0 - 0.85 * (u ** 1.15)) + 0.002) * hs)
        loft_tube(bm_fl, f_pts, f_rads, segs=6)
    objs.append(make_bmesh_obj("WarlockStaffVioletFlames", bm_fl, mat_violet, smooth=True))
    return objs


def _build_casting_sigil_flame_L(hf_l, hs, mat_violet, mat_ember):
    """Build an eerie glowing violet summoning sigil ring & swirling eldritch flame cleanly hovering
    above the open left palm (`hand.L`), angled gently forward so the 6-pointed arcane sigil ring
    reads unmistakably from Front & 3/4 views, anchored by subtle energy wisps from the open palm!"""
    palm_c = hf_l["inner_palm"]
    # Lift cleanly upward above open palm, tilting sigil face ~30 deg forward (-Y) so the occult star shines clearly!
    up_lift = Vector((0.08, -0.14, 0.98)).normalized()
    sig_c = palm_c + up_lift * (0.095 * hs)
    sig_norm = Vector((0.18, -0.52, 0.83)).normalized()
    ref_x = Vector((1.0, 0.0, 0.0))
    ax_x = (ref_x - sig_norm * ref_x.dot(sig_norm)).normalized()
    ax_y = sig_norm.cross(ax_x).normalized()

    objs = []

    # 1. Crisp Sculpted Glowing Violet Arcane Summoning Sigil Ring + Inscribed 6-Pointed Occult Star!
    bm_sg = bmesh.new()
    r_out = 0.098 * hs
    r_in  = 0.074 * hs
    for rad_r, wire_r in ((r_out, 0.0068 * hs), (r_in, 0.0046 * hs)):
        pts = [sig_c + ax_x * (math.cos(2 * math.pi * (k % 24) / 24.0) * rad_r) + ax_y * (math.sin(2 * math.pi * (k % 24) / 24.0) * rad_r) for k in range(25)]
        loft_tube(bm_sg, pts, [wire_r] * len(pts), segs=6, cap_start=False, cap_end=False)
    for tri_off in (0.0, math.pi / 3.0):
        t_pts = []
        for k in range(4):
            a = tri_off + (k % 3) * (2.0 * math.pi / 3.0)
            t_pts.append(sig_c + ax_x * (math.cos(a) * r_in * 0.98) + ax_y * (math.sin(a) * r_in * 0.98))
        loft_tube(bm_sg, t_pts, [0.0052 * hs] * 4, segs=5, cap_start=False, cap_end=False)

    # 3 Delicate Arcane Energy Wisps rising from the open palm right into the sigil ring (solid tabletop support!)
    for wi in range(3):
        a0 = wi * (2.0 * math.pi / 3.0) + 0.4
        p0 = palm_c + ax_x * (math.cos(a0) * 0.018 * hs) + ax_y * (math.sin(a0) * 0.018 * hs) + up_lift * (0.006 * hs)
        p1 = palm_c + ax_x * (math.cos(a0 + 0.45) * 0.048 * hs) + ax_y * (math.sin(a0 + 0.45) * 0.048 * hs) + up_lift * (0.050 * hs)
        p2 = sig_c  + ax_x * (math.cos(a0 + 0.85) * r_in) + ax_y * (math.sin(a0 + 0.85) * r_in)
        loft_tube(bm_sg, [p0, p1, p2], [0.0060 * hs, 0.0048 * hs, 0.0042 * hs], segs=6)

    # 4 Slender Swirling Violet Eldritch Flame Tongues rising vertically from the sigil core!
    up_fl = Vector((0.04, -0.08, 1.0)).normalized()
    for fi in range(4):
        a0 = 2.0 * math.pi * fi / 4.0 + 0.35
        fl_pts, fl_rads = [], []
        for k in range(7):
            u = k / 6.0
            a_sw = a0 + u * 1.55
            rad_f = (0.042 * (1.0 - 0.72 * u) + 0.012 * math.sin(u * math.pi)) * hs
            h_f = (0.006 + 0.135 * (u ** 1.05)) * hs
            fl_pts.append(sig_c + Vector((math.cos(a_sw) * rad_f, math.sin(a_sw) * rad_f, 0.0)) + up_fl * h_f)
            fl_rads.append((0.0125 * (1.0 - 0.86 * (u ** 1.1)) + 0.0018) * hs)
        loft_tube(bm_sg, fl_pts, fl_rads, segs=6)
    objs.append(make_bmesh_obj("WarlockCastingSigilFlame", bm_sg, mat_violet, smooth=True))

    # Glowing Hot Hearth-Ember Core Flame in the center of the summoning sigil!
    objs.append(add_sphere_part(
        "WarlockCastingEmberHeart", sig_c + up_fl * (0.022 * hs), 0.022 * hs, mat_ember,
        segs=12, rings=8, scale_vec=(0.86, 0.86, 1.35),
    ))
    return objs


def build_enemy_coven_warlock():
    clear_scene()
    hero = StudioHero(
        archetype="heroic",
        height_mult=1.06,
        hand_styles={"L": "open", "R": "grip"},
        expression={"brow": 0.75},
    )
    hs = hero.total_scale
    hb = hero.get_head_bounds()

    # 1. Dark Obsidian-and-Burgundy Cultist Robes + Shadowed Gloves UV Paint
    c_obsidian = hex_rgb01("#19151e")
    c_burgundy = hex_rgb01("#5a1624")
    c_silver   = hex_rgb01("#8e949f")
    c_glove    = hex_rgb01("#241d26")
    c_shadow   = hex_rgb01("#0d0a11")

    def paint_warlock(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_obsidian
        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_arms = np.isin(FS, [20, 21, 11, 12])
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))

        weave = 0.5 + 0.5 * np.sin(X * 185.0 + Z * 120.0) * np.cos(Z * 180.0)
        rgb[is_arms] = c_obsidian * (0.86 + 0.16 * weave[is_arms, None])
        cuff_m = is_arms & (Z > 0.89) & (Z < 0.945)
        rgb[cuff_m] = c_burgundy
        trim_m = is_arms & (Z > 0.945) & (Z < 0.960)
        rgb[trim_m] = c_silver
        rgb[is_hands] = c_glove
        rgb[is_head] = c_shadow
        return rgb

    hero.paint_body_uv_texture(
        "enemy_coven_warlock", paint_warlock, res=1024,
        roughness=0.84, metallic=0.0, coat=0.0, mobile_mat_type=0,
    )
    hero.paint_eyeballs(sclera_hex="#180a24", iris_hex="#a855f7", pupil_hex="#f0abfc")

    # 2. Obsidian-Black, Deep Burgundy, Ragged Fur, Tarnished Silver & Glowing Ember/Violet PBR Materials
    mat_obsidian   = make_pbr_mat("WarlockObsidian",   "#19151e", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_obsidian_l = make_pbr_mat("WarlockObsidianL",  "#282230", metallic=0.00, roughness=0.84, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_burgundy   = make_pbr_mat("WarlockBurgundy",   "#5a1624", metallic=0.00, roughness=0.84, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_burgundy_d = make_pbr_mat("WarlockBurgundyD",  "#3d0e18", metallic=0.00, roughness=0.88, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_fur        = make_pbr_mat("WarlockFur",        "#3b363c", metallic=0.00, roughness=0.92, coat=0.0, specular=0.10, mobile_mat_type=0)
    mat_fur_d      = make_pbr_mat("WarlockFurDark",    "#262228", metallic=0.00, roughness=0.94, coat=0.0, specular=0.08, mobile_mat_type=0)
    mat_silver     = make_pbr_mat("WarlockSilver",     "#9ea4ae", metallic=0.86, roughness=0.32, coat=0.06, mobile_mat_type=1)
    mat_iron       = make_pbr_mat("WarlockIron",       "#3c3f48", metallic=0.84, roughness=0.40, coat=0.05, mobile_mat_type=1)
    mat_antler     = make_pbr_mat("WarlockAntler",     "#857869", metallic=0.00, roughness=0.76, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_staff_obs  = make_pbr_mat("WarlockStaffObs",   "#24222c", metallic=0.22, roughness=0.38, coat=0.14, mobile_mat_type=0)
    mat_boot       = make_pbr_mat("WarlockBoot",       "#1f191d", metallic=0.04, roughness=0.78, coat=0.0, specular=0.18, mobile_mat_type=0)
    mat_ember      = make_pbr_mat("WarlockEmberGlow",  "#f97316", metallic=0.00, roughness=0.16, emission_hex="#f97316", emission_strength=3.0, mobile_mat_type=3)
    mat_violet     = make_pbr_mat("WarlockVioletGlow", "#a855f7", metallic=0.00, roughness=0.20, emission_hex="#9333ea", emission_strength=2.4, mobile_mat_type=3)

    # 3. Tall Dark Boots + Layered Obsidian & Burgundy Occult Robe Torso & Flaring Sleeves
    hero.build_fitted_boots("WarlockBoots", mat_boot, top_z=0.34, cuff_flare=0.010, sole_mat=mat_obsidian)

    hero.extract_shell(
        "WarlockRobeTorso",
        lambda rx, ry, rz, fs: (0.945 <= rz <= 1.410) and (fs in (1, 18, 19)) and (abs(rx) < 0.186),
        mat_obsidian, offset=0.010, thickness=0.012, smooth_iters=3,
    )
    # Burgundy inner chest surcoat panel framed by tarnished silver trim
    hero.extract_shell(
        "WarlockChestBurgundy",
        lambda rx, ry, rz, fs: (0.960 <= rz <= 1.380) and (fs in (1, 18, 19)) and (abs(rx) < 0.088) and (ry < -0.02),
        mat_burgundy, offset=0.020, thickness=0.008, smooth_iters=3,
    )
    hero.extract_shell(
        "WarlockSleeves",
        lambda rx, ry, rz, fs: (fs in (20, 21, 11, 12)) and (0.910 <= rz <= 1.32),
        mat_obsidian, offset=0.009, thickness=0.011, cuff_z_band=(0.910, 1.005), cuff_flare=0.036, smooth_iters=3,
    )
    hero.extract_shell(
        "WarlockSleeveCuffs",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.910 <= rz <= 0.958),
        mat_burgundy, offset=0.030, thickness=0.007, smooth_iters=2,
    )

    # Tarnished Silver Occult Crescent-and-Star Chest Sigil
    med_c = Vector((0.0, -0.172 * hs, 1.242 * hs))
    bm_md = bmesh.new()
    # Upward-horned lunar occult crescent cradling a glowing ember star
    cr_pts = []
    for k in range(15):
        a = math.radians(-155.0 + 130.0 * (k / 14.0))
        cr_pts.append(med_c + Vector((math.cos(a) * 0.044 * hs, -0.004 * hs, math.sin(a) * 0.044 * hs)))
    loft_tube(bm_md, cr_pts, [0.0085 * hs * (0.35 + 0.65 * math.sin(k * math.pi / 14.0)) for k in range(15)], segs=6)
    # Inverted occult triangle inside the crescent
    t_pts = [
        med_c + Vector((-0.028 * hs, -0.006 * hs,  0.022 * hs)),
        med_c + Vector(( 0.028 * hs, -0.006 * hs,  0.022 * hs)),
        med_c + Vector(( 0.000,      -0.006 * hs, -0.032 * hs)),
        med_c + Vector((-0.028 * hs, -0.006 * hs,  0.022 * hs)),
    ]
    loft_tube(bm_md, t_pts, [0.0048 * hs] * 4, segs=5, cap_start=False, cap_end=False)
    hero.attach_rigid_to_bone(make_bmesh_obj("WarlockChestMedallion", bm_md, mat_silver, smooth=True), "chest")
    hero.attach_rigid_to_bone(
        add_sphere_part("WarlockMedallionEmber", med_c + Vector((0, -0.009 * hs, 0.004 * hs)), 0.011 * hs, mat_ember, segs=8, rings=6),
        "chest",
    )

    # 4. LUSH RAGGED FURRED SHOULDER MANTLE (3 dense overlapping tiers of shaggy wolf/bear pelt locks!)
    nk_h, nk_t, _ = hero.get_bone_rest_info("neck")
    bm_fm = bmesh.new()
    u_f, v_f = 28, 8
    f_grid = []
    for iv in range(v_f + 1):
        tv = iv / float(v_f)
        row = []
        for iu in range(u_f):
            a = 2.0 * math.pi * iu / u_f
            ca, sa = math.cos(a), math.sin(a)
            rx_f = (0.102 + 0.175 * (tv ** 0.78)) * hs
            ry_f = (0.095 + 0.115 * (tv ** 0.78)) * hs
            front_open = max(0.0, -sa) ** 2.2
            z_cur = (nk_t.z - 0.008 * hs) - tv * 0.145 * hs - front_open * 0.050 * hs
            row.append(bm_fm.verts.new(Vector((ca * rx_f, 0.006 * hs + sa * ry_f, z_cur))))
        f_grid.append(row)
    for iv in range(v_f):
        ra, rb = f_grid[iv], f_grid[iv + 1]
        for iu in range(u_f):
            niu = (iu + 1) % u_f
            bm_fm.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    fur_base = make_bmesh_obj("WarlockFurMantleBase", bm_fm, mat_fur_d, smooth=True)
    solidify_and_apply(fur_base, 0.012 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(fur_base, "chest")

    # 3 Dense Overlapping Shaggy Pelt Tiers carpeting the entire shoulder mantle smoothly!
    frng = random.Random(73)
    bm_locks_a = bmesh.new()
    bm_locks_b = bmesh.new()
    for ring_i, (r_mul, z_off, n_l, l_len, l_w) in enumerate((
        (0.56, -0.006, 26, 0.095, 0.044),
        (0.80, -0.056, 32, 0.118, 0.048),
        (1.04, -0.112, 36, 0.135, 0.046),
    )):
        for li in range(n_l):
            a = (2.0 * math.pi * li / n_l) + ring_i * 0.15 + frng.uniform(-0.05, 0.05)
            ca, sa = math.cos(a), math.sin(a)
            if sa < -0.82 and abs(ca) < 0.34:
                continue
            root = Vector((ca * (0.242 * r_mul * hs), 0.008 * hs + sa * (0.180 * r_mul * hs), nk_t.z + z_off * hs))
            out_n = Vector((ca, sa, 0.35)).normalized()
            dr_v = (Vector((ca * 0.52, sa * 0.48, -0.88)) + Vector((frng.uniform(-0.10, 0.10), frng.uniform(-0.10, 0.10), 0.0))).normalized()
            target_bm = bm_locks_a if ((li + ring_i) % 2 == 0) else bm_locks_b
            _add_fur_lock(target_bm, root, dr_v, out_n, l_len * hs * frng.uniform(0.88, 1.18), l_w * hs, 0.024 * hs, curl=0.20, segs=6)
    hero.attach_rigid_to_bone(make_bmesh_obj("WarlockFurMantleLocks", bm_locks_a, mat_fur, smooth=True), "chest")
    hero.attach_rigid_to_bone(make_bmesh_obj("WarlockFurMantleLocksD", bm_locks_b, mat_fur_d, smooth=True), "chest")

    # 5. Tarnished Silver Occult Mask + Dark Coif + Twisted Iron-and-Antler Horned Ritual Crown!
    for ho in _build_warlock_mask_and_antler_crown(hb, hs, mat_silver, mat_iron, mat_antler, mat_obsidian, mat_violet, mat_ember):
        hero.attach_rigid_to_bone(ho, "head")

    # 6. Imperious Commanding Warlock Pose (Right hand gripping tall Hearth Staff; Left hand raised casting!)
    pose_angles = {
        "pelvis":     ( 2, -10, 0),
        "spine":      ( 2,  -6, 0),
        "chest":      ( 2,  -6, 0),
        "neck":       ( 0,   8, 0),
        "head":       (-2,  12, 0),
        "clavicle.L": (-4,   0, 8),
        "clavicle.R": ( 2,   0, -4),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.160 * hs, -0.075 * hs, 0.070 * hs),
            "pole":   ( 0.200 * hs, -0.520 * hs, 0.460 * hs),
        },
        "leg.R": {
            "target": (-0.165 * hs,  0.080 * hs, 0.070 * hs),
            "pole":   (-0.200 * hs, -0.460 * hs, 0.460 * hs),
        },
        "arm.L": {
            # Left hand raised dramatically forward & outward, palm turned skyward for summoning sigil!
            "target": ( 0.365 * hs, -0.345 * hs, 1.245 * hs),
            "pole":   ( 0.505 * hs,  0.065 * hs, 1.020 * hs),
            "twist":  -32.0,
            "hand_euler": (-24.0, -35.0, -48.0),
        },
        "arm.R": {
            # Right hand extended slightly outward & forward gripping the tall forked Hearth Staff!
            "target": (-0.365 * hs, -0.255 * hs, 1.095 * hs),
            "pole":   (-0.495 * hs,  0.145 * hs, 0.990 * hs),
            "twist":  14.0,
            "hand_euler": (6.0, 8.0, 12.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.87,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.025 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -42.0, "R": 12.0},
    )

    fb = hero.get_posed_mesh_bounds(lambda n: "bootfoot" in n.lower())
    recenter_hero_xy(hero, bones, (fb["center"].x, fb["center"].y))

    base_objs, base_top_z = build_fantasy_base("CovenWarlock", radius=0.46, height=0.090, style="crypt_bones", seed=73)
    dz_seat = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.004)
    _shift_bones_z(bones, dz_seat)

    # 7. Layered Obsidian-Black & Deep Burgundy Occult Robe Skirt + Tabard Panels + Silver-Iron Belt!
    waist_z = bones["pelvis"]["tail"].z - 0.010
    w_center, w_rx, w_ry = _measure_waist_ellipse(hero, waist_z)
    p_rot = bones["pelvis"]["matrix"].to_3x3()
    pel_back = p_rot @ Vector((0.0, 0.0, 1.0))
    pel_back.z = 0.0
    pel_back = pel_back.normalized() if pel_back.length > 1e-4 else Vector((0.0, 1.0, 0.0))
    pel_fwd = -pel_back
    pel_side = Vector((pel_fwd.y, -pel_fwd.x, 0.0)).normalized()

    skirt_objs = build_medieval_robe_skirt(
        "WarlockObsidianSkirt",
        w_center,
        waist_z=waist_z,
        hem_z=base_top_z + 0.036,
        top_rx=w_rx + 0.014,
        top_ry=w_ry + 0.014,
        bot_rx=0.278,
        bot_ry=0.258,
        body_objs=[hero.body],
        mat=mat_obsidian,
        trim_mat=mat_burgundy_d,
        pleats=12,
        pleat_amp=0.024,
        hem_tatter=0.032,
        seed=73,
    )
    for so in skirt_objs:
        hero.add_post_prop(so)

    # Deep Burgundy Central Ritual Tabard Panels (Front & Back) + Silver Border Trim!
    clearance_targets = [hero.body] + skirt_objs
    for pname, out_d, top_hw, bot_hw, pmat in (
        ("WarlockBurgundyTabardF", pel_fwd,  0.082, 0.132, mat_burgundy),
        ("WarlockBurgundyTabardB", pel_back, 0.092, 0.145, mat_burgundy_d),
    ):
        u_s, v_s = 10, 12
        bm_t = bmesh.new()
        grid = []
        drop_len = waist_z - (base_top_z + 0.085)
        start_out = math.hypot(out_d.x * (w_rx + 0.020), out_d.y * (w_ry + 0.020))
        for iv in range(v_s + 1):
            tv = iv / float(v_s)
            hw_t = top_hw + (bot_hw - top_hw) * (tv ** 1.08)
            row = []
            for iu in range(u_s + 1):
                tu = (iu / float(u_s)) * 2.0 - 1.0
                # Pointed gothic swallow-tail tip at center bottom
                point_drop = -0.042 * (1.0 - abs(tu)) * (tv ** 2.2)
                out_off = start_out + (0.270 - start_out) * (tv ** 1.10) + 0.012 * (1.0 - tu * tu)
                pt = Vector((w_center.x, w_center.y, waist_z - drop_len * tv + point_drop)) + pel_side * (tu * hw_t) + out_d * out_off
                row.append(bm_t.verts.new(pt))
            grid.append(row)
        for iv in range(v_s):
            for iu in range(u_s):
                bm_t.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
        tab_o = make_bmesh_obj(pname, bm_t, pmat, smooth=True)
        enforce_body_clearance(tab_o, clearance_targets, min_gap=0.010, push_bias=out_d, smooth_iters=3, pin_top_z=waist_z - 0.015)
        solidify_and_apply(tab_o, 0.0075, offset=1.0, smooth=True)
        hero.add_post_prop(tab_o)

    # Ornate Burgundy-and-Silver Ritual Sash Belt + Silver Occult Buckle & Hanging Bone/Iron Chain!
    bm_bl = bmesh.new()
    rx_b, ry_b = w_rx + 0.032, w_ry + 0.032
    b_rings = []
    for rz_off in (-0.028, 0.0, 0.028):
        ring = []
        for k in range(32):
            a = 2.0 * math.pi * k / 32.0
            ring.append(bm_bl.verts.new(Vector((w_center.x + math.cos(a) * rx_b, w_center.y + math.sin(a) * ry_b, waist_z + rz_off))))
        b_rings.append(ring)
    for ri in range(2):
        for k in range(32):
            nk = (k + 1) % 32
            bm_bl.faces.new((b_rings[ri][k], b_rings[ri][nk], b_rings[ri + 1][nk], b_rings[ri + 1][k]))
    sash_o = make_bmesh_obj("WarlockRitualBelt", bm_bl, mat_burgundy, smooth=True)
    solidify_and_apply(sash_o, 0.011, offset=1.0, smooth=True)
    hero.add_post_prop(sash_o)

    buckle_p = Vector((w_center.x, w_center.y, waist_z)) + pel_fwd * (math.hypot(pel_fwd.x * (rx_b + 0.016), pel_fwd.y * (ry_b + 0.016)))
    hero.add_post_prop(add_faceted_box("WarlockSilverBuckle", buckle_p, (0.058, 0.024, 0.056), rot_deg(0, 0, -10), mat_silver, bevel=0.004))

    # Heavy Sweeping Obsidian Back Ritual Cloak
    sh_l = bones["uarm.L"]["head"]
    sh_r = bones["uarm.R"]["head"]
    neck_p = bones["neck"]["head"]
    cloak = build_flowing_cape(
        "WarlockLordCloak",
        sh_l, sh_r, neck_p,
        mat_obsidian_l,
        length=1.02,
        top_w_mult=0.98,
        bot_w=0.72,
        back_sweep=0.25,
        side_sway=0.05,
        folds=9,
        fold_amp=0.030,
        thickness=0.010,
        floor_clear=base_top_z + 0.048,
        shoulder_drape=True,
    )
    enforce_body_clearance(cloak, clearance_targets, min_gap=0.016, push_bias=Vector((0.0, 1.0, 0.0)), smooth_iters=2)
    hero.add_post_prop(cloak)

    # 8. Tall Forked Obsidian-and-Iron Hearth Staff Gripped Cleanly in `hand.R`!
    hf_r_post = _measure_posed_hand_frame(hero, "R")
    for so in _build_hearth_staff_posed(hf_r_post, base_top_z, hs, mat_staff_obs, mat_iron, mat_silver, mat_burgundy, mat_ember, mat_violet):
        hero.add_post_prop(so)

    # 9. Eerie Glowing Violet Summoning Sigil & Flame Cleanly Above Open Left Palm (`hand.L`)!
    hf_l_post = _measure_posed_hand_frame(hero, "L")
    for co in _build_casting_sigil_flame_L(hf_l_post, hs, mat_violet, mat_ember):
        hero.add_post_prop(co)

    all_objs = list(hero.all_objs) + base_objs
    export_and_verify_mini(
        "enemy_coven_warlock",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ---------------------------------------------------------------------------
# Entry Point (supports CLI filtering via `-- <mini_id>`)
# ---------------------------------------------------------------------------

BUILDERS = {
    "enemy_river_wraith":   build_enemy_river_wraith,
    "enemy_abbey_penitent": build_enemy_abbey_penitent,
    "enemy_coven_warlock":  build_enemy_coven_warlock,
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
