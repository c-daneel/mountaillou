"""
MONTAILLOU TABLETOP RPG — Wilderness Creatures & Village Wildlife Wave 4 (Blender 5.2.1):
  1. enemy_wild_boar      (Pyrenean Great Boar — Wilderness Charger: muscular stocky barrel-chested dark
                           russet-brown mountain wild boar in a lowered charging stance, tapered snout
                           with flat nose disc, fierce upward-curving ivory tusks, dense bristled dark
                           dorsal spine ridge, alert tufted ears, glowing pale-amber eyes, 4 seamless
                           muscular cloven-hoofed legs planted firmly, short tufted tail)
  2. enemy_mountain_bear  (Corrupted Pyrenean Cave Bear — Elite Wilderness Miniboss: massive ~1.85-tall
                           dark-umber cave bear rearing up on powerful plantigrade hind legs in a roaring
                           swipe pose, thick rounded ears, broad snarling snout with open red maw & ivory
                           fangs, glowing corrupted violet eyes, heavy hunched muscular shoulders laced
                           with twisted thorny dark briar vines & glowing violet corruption fissures,
                           huge clawed paws raised to strike)
  3. npc_sheep_flock      (Pyrenean Shepherd's Flock — 2 Woolly Ewes & Lamb: cohesive tabletop vignette
                           of 3 woolly Pyrenean sheep on a grassy stone_turf base — one standing alert
                           ewe with fluffy sculpted cream-white fleece, dark charcoal face, floppy ears,
                           slender dark legs & gleaming brass neck bell; a second ewe peacefully lowering
                           her head to graze a lush green grass tuft; and a small fluffy lamb nestled beside!)
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

from fantasy_shared import (
    AUDIT_DIR,
    MOBILE_DIR,
    MODELS_DIR,
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    build_fantasy_base,
    export_and_verify_mini,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
    seat_objs_on_base,
    solidify_and_apply,
)
from sculpt_core import clear_scene


# ---------------------------------------------------------------------------
# Shared Organic Sculpting Helpers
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


def _loft_anatomical_tube(
    bm,
    pts,
    rads,
    ax_scales,
    ay_scales,
    segs=14,
    side_hint=None,
    cap_start=True,
    cap_end=True,
    flatten_z=None,
    flatten_last_n=0,
):
    """
    Loft a continuous anatomical limb/body section with stable lateral framing
    (no twisting pinches) and optional ground-plane flattening on bottom rings.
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
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0.0, 0.0, -1.0)))

    sh = side_hint.normalized() if side_hint is not None else Vector((1.0, 0.0, 0.0))
    rings = []
    for i in range(n):
        pt = pts[i]
        r = rads[i]
        td = tangents[i]
        sx = sh - td * sh.dot(td)
        if sx.length < 1e-4:
            alt = Vector((0.0, 1.0, 0.0)) if abs(td.y) < 0.8 else Vector((0.0, 0.0, 1.0))
            sx = alt.cross(td)
        sx.normalize()
        sy = td.cross(sx).normalized()

        ring = []
        is_flat = (flatten_z is not None) and (i >= n - flatten_last_n)
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            vpos = pt + sx * (ca * r * ax_scales[i]) + sy * (sa * r * ay_scales[i])
            if is_flat and vpos.z < flatten_z:
                vpos.z = flatten_z
            ring.append(bm.verts.new(vpos))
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
    return rings


def _build_cloven_leg(
    name,
    pts,
    rads,
    ax_scales,
    ay_scales,
    mat_leg,
    mat_hoof,
    z0,
    hoof_fwd,
    hoof_scale=1.0,
    with_dewclaws=True,
    side_hint=None,
    subsurf=1,
):
    """
    Build a seamless sculpted quadruped leg (broad muscular scapula/haunch deeply embedded in torso ->
    jointed limb -> pastern -> distinct split cloven hoof planted firmly on z0 + optional rear dewclaws).
    """
    bm_leg = bmesh.new()
    _loft_anatomical_tube(
        bm_leg, pts, rads, ax_scales, ay_scales,
        segs=14, side_hint=side_hint, cap_start=True, cap_end=True,
    )
    leg_obj = _finish_solid(name, bm_leg, mat_leg, smooth=True)
    if subsurf > 0:
        solidify_and_apply(leg_obj, 0.0, subsurf=subsurf, smooth=True)

    anc = pts[-1]
    fw = Vector((hoof_fwd.x, hoof_fwd.y, 0.0)).normalized()
    rt = Vector((fw.y, -fw.x, 0.0)).normalized()

    bm_h = bmesh.new()
    hs = hoof_scale
    for sgn in (-1.0, 1.0):
        toe_pts = [
            Vector((anc.x, anc.y, z0 + 0.044 * hs)) + rt * (sgn * 0.011 * hs) - fw * (0.008 * hs),
            Vector((anc.x, anc.y, z0 + 0.024 * hs)) + rt * (sgn * 0.015 * hs) + fw * (0.010 * hs),
            Vector((anc.x, anc.y, z0 + 0.010 * hs)) + rt * (sgn * 0.014 * hs) + fw * (0.028 * hs),
            Vector((anc.x, anc.y, z0 + 0.004 * hs)) + rt * (sgn * 0.011 * hs) + fw * (0.038 * hs),
        ]
        _loft_anatomical_tube(
            bm_h,
            toe_pts,
            [0.0155 * hs, 0.0145 * hs, 0.0120 * hs, 0.0075 * hs],
            [0.82, 0.85, 0.78, 0.62],
            [1.10, 1.05, 0.92, 0.65],
            segs=8, side_hint=rt, flatten_z=z0, flatten_last_n=3,
        )
        if with_dewclaws:
            dc_root = Vector((anc.x, anc.y, z0 + 0.056 * hs)) + rt * (sgn * 0.017 * hs) - fw * (0.014 * hs)
            dc_tip = dc_root - fw * (0.020 * hs) + Vector((0.0, 0.0, -0.024 * hs)) + rt * (sgn * 0.004 * hs)
            loft_tube(bm_h, [dc_root, dc_root.lerp(dc_tip, 0.55), dc_tip], [0.0085 * hs, 0.0062 * hs, 0.0024 * hs], segs=6)

    hoof_obj = _finish_solid(f"{name}_Hoof", bm_h, mat_hoof, smooth=True)
    return [leg_obj, hoof_obj]


def _add_grass_tuft(name, center, z0, mat_a, mat_b, radius=0.065, height=0.065, blades=16, seed=1):
    """Build a lush, multi-layered meadow grass tuft for wildlife bases / grazing focal points."""
    rng = random.Random(seed)
    bm_a = bmesh.new()
    bm_b = bmesh.new()
    for i in range(blades):
        a = (2.0 * math.pi * i / blades) + rng.uniform(-0.22, 0.22)
        off_r = rng.uniform(0.0, radius * 0.68)
        bx = center.x + math.cos(a) * off_r
        by = center.y + math.sin(a) * off_r
        bh = height * rng.uniform(0.62, 1.15)
        bw = rng.uniform(0.009, 0.014)
        lean = rng.uniform(0.014, 0.036)
        b_dir = Vector((math.cos(a), math.sin(a), 0.0))
        s_dir = Vector((-math.sin(a), math.cos(a), 0.0))
        bm = bm_a if (i % 2 == 0) else bm_b
        p0 = Vector((bx, by, z0 - 0.003)) - s_dir * bw
        p1 = Vector((bx, by, z0 - 0.003)) + s_dir * bw
        p2 = Vector((bx, by, z0 + bh * 0.56)) + b_dir * (lean * 0.42) + s_dir * (bw * 0.55)
        p3 = Vector((bx, by, z0 + bh * 0.56)) + b_dir * (lean * 0.42) - s_dir * (bw * 0.55)
        p4 = Vector((bx, by, z0 + bh)) + b_dir * lean
        v0, v1, v2, v3, v4 = [bm.verts.new(p) for p in (p0, p1, p2, p3, p4)]
        bm.faces.new((v0, v1, v2, v3))
        bm.faces.new((v3, v2, v4))
    out = []
    if len(bm_a.verts):
        out.append(make_bmesh_obj(f"{name}_A", bm_a, mat_a, smooth=False))
    else:
        bm_a.free()
    if len(bm_b.verts):
        out.append(make_bmesh_obj(f"{name}_B", bm_b, mat_b, smooth=False))
    else:
        bm_b.free()
    return out


# ===========================================================================
# 1. PYRENEAN GREAT BOAR (`enemy_wild_boar`) — Wilderness Charger
# ===========================================================================

def build_enemy_wild_boar():
    clear_scene()
    base_objs, base_top_z = build_fantasy_base("WildBoar", radius=0.48, height=0.090, style="stone_turf", seed=81)
    z0 = base_top_z - 0.003

    # Dark russet-brown mountain wild boar palette
    mat_coat      = make_pbr_mat("BoarCoat",      "#4f3122", metallic=0.00, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_coat_dark = make_pbr_mat("BoarCoatDark",  "#2c1c14", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_coat_mid  = make_pbr_mat("BoarCoatMid",   "#3c251a", metallic=0.00, roughness=0.88, coat=0.0, specular=0.13, mobile_mat_type=0)
    mat_snout     = make_pbr_mat("BoarSnout",     "#3b2926", metallic=0.00, roughness=0.62, coat=0.05, specular=0.18, mobile_mat_type=0)
    mat_nostril   = make_pbr_mat("BoarNostril",   "#171110", metallic=0.00, roughness=0.82, coat=0.0, mobile_mat_type=0)
    mat_tusk      = make_pbr_mat("BoarTusk",      "#e5dac2", metallic=0.00, roughness=0.38, coat=0.06, mobile_mat_type=0)
    mat_tusk_root = make_pbr_mat("BoarTuskRoot",  "#8c785c", metallic=0.00, roughness=0.58, coat=0.02, mobile_mat_type=0)
    mat_hoof      = make_pbr_mat("BoarHoof",      "#1c1917", metallic=0.02, roughness=0.48, coat=0.04, mobile_mat_type=0)
    mat_eye       = make_pbr_mat("BoarAmberEye",  "#f59e0b", metallic=0.00, roughness=0.16, emission_hex="#f59e0b", emission_strength=4.8, mobile_mat_type=3)

    boar_objs = []
    # Slight +Y centering offset so both snout and tail stay crisply framed in Side view!
    y_off = 0.045

    # --- 1. SEAMLESS STOCKY BARREL-CHESTED TORSO -> THICK NECK -> LOWERED CHARGING HEAD & SNOUT! ---
    body_stations = [
        # (x, y, z, rx, rz_top, rz_bot, dorsal_ridge, cheek_flare)
        ( 0.024, -0.422 + y_off, z0 + 0.256, 0.042, 0.040, 0.034, 0.000, 0.000),  # Snout tip
        ( 0.020, -0.378 + y_off, z0 + 0.290, 0.055, 0.050, 0.042, 0.004, 0.008),  # Tapered snout mid
        ( 0.016, -0.320 + y_off, z0 + 0.340, 0.076, 0.070, 0.060, 0.008, 0.018),  # Snout base & tusk flanges
        ( 0.011, -0.252 + y_off, z0 + 0.405, 0.118, 0.110, 0.096, 0.016, 0.032),  # Skull & bristled cheek jowls
        ( 0.007, -0.180 + y_off, z0 + 0.456, 0.154, 0.156, 0.142, 0.024, 0.020),  # Massive thick boar neck
        ( 0.002, -0.090 + y_off, z0 + 0.486, 0.184, 0.194, 0.182, 0.034, 0.006),  # Towering humped shoulders / deep brisket
        (-0.003,  0.012 + y_off, z0 + 0.478, 0.186, 0.186, 0.178, 0.026, 0.000),  # Deep barrel ribcage
        (-0.006,  0.115 + y_off, z0 + 0.460, 0.168, 0.160, 0.152, 0.018, 0.000),  # Mid-back & barrel belly
        (-0.005,  0.212 + y_off, z0 + 0.438, 0.150, 0.144, 0.130, 0.010, 0.000),  # Sloping muscular haunches
        (-0.002,  0.290 + y_off, z0 + 0.402, 0.118, 0.114, 0.098, 0.004, 0.000),  # Rounded rump
        ( 0.000,  0.335 + y_off, z0 + 0.362, 0.054, 0.052, 0.046, 0.000, 0.000),  # Tail root cap
    ]

    bm_b = bmesh.new()
    segs_b = 26
    rings = []
    for si, (sx, sy, sz, rx, rzt, rzb, dr, cf) in enumerate(body_stations):
        ring = []
        for k in range(segs_b):
            a = 2.0 * math.pi * k / segs_b
            ca, sa = math.cos(a), math.sin(a)
            rz = rzt if sa >= 0.0 else rzb
            dorsal = dr * (max(0.0, sa) ** 3.2)
            jowl = cf * (abs(ca) ** 2.0) * max(0.0, 0.45 - sa)
            brow_f = 0.015 * (max(0.0, sa) * abs(ca)) if si == 3 else 0.0
            fur_wave = 0.0045 * math.sin(a * 8.0 + si * 1.1) * (1.0 if 2 <= si <= 9 else 0.25)
            px = sx + ca * (rx + jowl + fur_wave)
            pz = sz + sa * (rz + fur_wave * 0.7) + dorsal + brow_f
            ring.append(bm_b.verts.new(Vector((px, sy, pz))))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs_b):
            nk = (k + 1) % segs_b
            bm_b.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_b.faces.new(list(reversed(rings[0])))
    bm_b.faces.new(rings[-1])
    body_o = _finish_solid("BoarBody", bm_b, mat_coat, smooth=True)
    solidify_and_apply(body_o, 0.0, subsurf=1, smooth=True)
    boar_objs.append(body_o)

    # --- 2. FLAT OVAL ROOTING NOSE DISC, NOSTRILS & SNORTING LOWER JAW ---
    snout_dir = Vector((0.024 - 0.016, (-0.422 + y_off) - (-0.320 + y_off), (z0 + 0.256) - (z0 + 0.340))).normalized()
    sn_up = Vector((0.0, 0.0, 1.0))
    sn_rt = snout_dir.cross(sn_up).normalized()
    sn_up = sn_rt.cross(snout_dir).normalized()
    sn_rot = Matrix((sn_rt, snout_dir, sn_up)).transposed()

    disc_c = Vector((0.026, -0.432 + y_off, z0 + 0.248))
    bm_disc = bmesh.new()
    segs_d = 18
    d_rings = []
    for dy, rx_d, rz_d in ((-0.016, 0.042, 0.038), (0.004, 0.050, 0.046), (0.014, 0.046, 0.042), (0.016, 0.024, 0.022)):
        ring = []
        for k in range(segs_d):
            a = 2.0 * math.pi * k / segs_d
            ca, sa = math.cos(a), math.sin(a)
            lip_rim = 1.0 + 0.06 * math.cos(2.0 * a)
            ring.append(bm_disc.verts.new(disc_c + sn_rot @ Vector((ca * rx_d * lip_rim, dy, sa * rz_d))))
        d_rings.append(ring)
    for ri in range(len(d_rings) - 1):
        ra, rb = d_rings[ri], d_rings[ri + 1]
        for k in range(segs_d):
            nk = (k + 1) % segs_d
            bm_disc.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_disc.faces.new(list(reversed(d_rings[0])))
    bm_disc.faces.new(d_rings[-1])
    boar_objs.append(_finish_solid("BoarSnoutDisc", bm_disc, mat_snout, smooth=True))

    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        boar_objs.append(add_sphere_part(
            f"BoarNostril_{lbl}", disc_c + sn_rot @ Vector((sgn * 0.018, 0.015, 0.004)), 0.0115, mat_nostril,
            segs=10, rings=8, scale_vec=(0.82, 0.42, 1.08), rot_mat=sn_rot,
        ))

    bm_jaw = bmesh.new()
    jaw_pts = [
        Vector((0.013, -0.262 + y_off, z0 + 0.318)),
        Vector((0.018, -0.326 + y_off, z0 + 0.273)),
        Vector((0.021, -0.382 + y_off, z0 + 0.234)),
        Vector((0.023, -0.408 + y_off, z0 + 0.223)),
    ]
    loft_tube(bm_jaw, jaw_pts, [0.070, 0.055, 0.041, 0.027], segs=12, aspect_x=1.28, aspect_y=0.62, up_hint=Vector((0, 0, 1)))
    boar_objs.append(_finish_solid("BoarLowerJaw", bm_jaw, mat_coat_dark, smooth=True))

    # --- 3. TWO FIERCE UPWARD-CURVING IVORY TUSKS (+ Upper Grinder Tusks) ---
    bm_tusks = bmesh.new()
    bm_roots = bmesh.new()
    for sgn in (-1.0, 1.0):
        t_pts = [
            Vector((0.018 + sgn * 0.035, -0.352 + y_off, z0 + 0.256)),
            Vector((0.020 + sgn * 0.070, -0.372 + y_off, z0 + 0.272)),
            Vector((0.022 + sgn * 0.102, -0.384 + y_off, z0 + 0.310)),
            Vector((0.023 + sgn * 0.118, -0.386 + y_off, z0 + 0.360)),
            Vector((0.022 + sgn * 0.115, -0.378 + y_off, z0 + 0.408)),
            Vector((0.020 + sgn * 0.105, -0.368 + y_off, z0 + 0.444)),
        ]
        loft_tube(
            bm_tusks, t_pts,
            [0.0195, 0.0180, 0.0150, 0.0112, 0.0066, 0.0018],
            segs=10, aspect_x=0.88, aspect_y=1.12, up_hint=Vector((0, -1, 0)),
        )
        loft_tube(bm_roots, [t_pts[0], t_pts[1]], [0.0225, 0.0200], segs=10)

        u_pts = [
            Vector((0.017 + sgn * 0.042, -0.336 + y_off, z0 + 0.294)),
            Vector((0.018 + sgn * 0.070, -0.342 + y_off, z0 + 0.308)),
            Vector((0.019 + sgn * 0.086, -0.338 + y_off, z0 + 0.334)),
        ]
        loft_tube(bm_tusks, u_pts, [0.0125, 0.0092, 0.0024], segs=8)

    boar_objs.append(_finish_solid("BoarTusks", bm_tusks, mat_tusk, smooth=True))
    boar_objs.append(_finish_solid("BoarTuskRoots", bm_roots, mat_tusk_root, smooth=True))

    # --- 4. FURROWED ANGRY BROWS, GLOWING PALE-AMBER EYES & SEAMLESS TUFTED EARS ---
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        eye_p = Vector((0.014 + sgn * 0.084, -0.286 + y_off, z0 + 0.408))
        bm_br = bmesh.new()
        b_pts = [
            Vector((0.013 + sgn * 0.054, -0.310 + y_off, z0 + 0.420)),
            Vector((0.014 + sgn * 0.084, -0.292 + y_off, z0 + 0.432)),
            Vector((0.012 + sgn * 0.104, -0.262 + y_off, z0 + 0.424)),
        ]
        loft_tube(bm_br, b_pts, [0.014, 0.019, 0.014], segs=8)
        boar_objs.append(_finish_solid(f"BoarBrow_{lbl}", bm_br, mat_coat_dark, smooth=True))

        boar_objs.append(add_sphere_part(
            f"BoarEyeSocket_{lbl}", eye_p, 0.021, mat_coat_dark,
            segs=10, rings=8, scale_vec=(0.82, 1.12, 0.78),
        ))
        boar_objs.append(add_sphere_part(
            f"BoarEyeGlow_{lbl}", eye_p + Vector((sgn * 0.010, -0.011, -0.001)), 0.0135, mat_eye,
            segs=10, rings=8, scale_vec=(0.76, 0.96, 0.66),
        ))

        # Alert tufted boar ear (tufts rooted DEEPLY inside the ear tip so ZERO floating!)
        bm_ear = bmesh.new()
        e0 = Vector((0.009 + sgn * 0.078, -0.220 + y_off, z0 + 0.488))
        e1 = Vector((0.009 + sgn * 0.126, -0.224 + y_off, z0 + 0.556))
        e2 = Vector((0.009 + sgn * 0.156, -0.230 + y_off, z0 + 0.614))
        e_ax = (e2 - e0).normalized()
        e_in = Vector((-sgn * 0.35, -0.92, 0.12)).normalized()
        e_w = e_ax.cross(e_in).normalized()
        v_l0 = bm_ear.verts.new(e0 - e_w * 0.044)
        v_b0 = bm_ear.verts.new(e0 - e_in * 0.028)
        v_r0 = bm_ear.verts.new(e0 + e_w * 0.044)
        v_l1 = bm_ear.verts.new(e1 - e_w * 0.040)
        v_b1 = bm_ear.verts.new(e1 - e_in * 0.024)
        v_r1 = bm_ear.verts.new(e1 + e_w * 0.040)
        v_t1 = bm_ear.verts.new(e2 - e_w * 0.014)
        v_t2 = bm_ear.verts.new(e2 + e_w * 0.014)
        bm_ear.faces.new((v_l0, v_b0, v_b1, v_l1))
        bm_ear.faces.new((v_b0, v_r0, v_r1, v_b1))
        bm_ear.faces.new((v_l1, v_b1, v_t1))
        bm_ear.faces.new((v_b1, v_r1, v_t2))
        bm_ear.faces.new((v_b1, v_t2, v_t1))
        ear_o = make_bmesh_obj(f"BoarEar_{lbl}", bm_ear, mat_coat_dark, smooth=True)
        solidify_and_apply(ear_o, 0.013, offset=-1.0, subsurf=1, smooth=True)
        boar_objs.append(ear_o)

        # Tufted ear-tip bristles rooted right inside the upper ear blade (e1..e2)!
        bm_et = bmesh.new()
        tip_anchor = e1.lerp(e2, 0.52) - e_in * 0.012
        for ti, (t_off, t_len) in enumerate(((-0.014, 0.048), (0.0, 0.062), (0.014, 0.046))):
            tp0 = tip_anchor + e_w * t_off
            tp1 = tp0 + e_ax * (t_len * 0.55) + Vector((0.0, 0.004, 0.005))
            tp2 = tp0 + e_ax * t_len + Vector((0.0, 0.010, 0.010))
            loft_tube(bm_et, [tp0, tp1, tp2], [0.011, 0.008, 0.0022], segs=5)
        boar_objs.append(_finish_solid(f"BoarEarTuft_{lbl}", bm_et, mat_coat_dark, smooth=True))

    # --- 5. DENSE CONTINUOUS BRISTLED DARK DORSAL SPINE RIDGE (NO spaced-out spikes!) ---
    # Sculpted as ONE continuous undulating shaggy mohawk crest fin + densely overlapping swept bristle locks!
    bm_crest = bmesh.new()
    n_c = 22
    c_rings = []
    segs_c = 12
    for ci in range(n_c):
        t = ci / float(n_c - 1)
        cy = (-0.245 + y_off) + t * 0.505
        cx = 0.009 * (1.0 - t) - 0.004 * t
        # Follow exact arched dorsal contour of boar skull -> high shoulder hump -> sloping loin
        hump_env = math.sin(t * math.pi) ** 0.72 * (1.18 - 0.42 * t)
        cz_base = z0 + 0.505 + 0.165 * math.sin((t ** 0.72) * math.pi) - 0.032 * t
        ch = 0.095 * hump_env * (0.88 + 0.16 * abs(math.sin(ci * 1.45)))
        cw = 0.064 * hump_env + 0.016
        ring = []
        for k in range(segs_c):
            a = 2.0 * math.pi * k / segs_c
            ca, sa = math.cos(a), math.sin(a)  # ca=X, sa=Z
            if sa > 0.0:
                # Pinch upper ridge into a coarse bristled crest blade!
                w_cur = cw * (1.0 - 0.76 * (sa ** 0.9))
                z_cur = cz_base + sa * ch
            else:
                # Embed broad mane root deeply into the shoulders/spine
                w_cur = cw * (1.0 + 0.25 * (-sa))
                z_cur = cz_base + sa * 0.045
            ring.append(bm_crest.verts.new(Vector((cx + ca * w_cur, cy, z_cur))))
        c_rings.append(ring)

    for ri in range(len(c_rings) - 1):
        ra, rb = c_rings[ri], c_rings[ri + 1]
        for k in range(segs_c):
            nk = (k + 1) % segs_c
            bm_crest.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_crest.faces.new(list(reversed(c_rings[0])))
    bm_crest.faces.new(c_rings[-1])

    # Densely shingled overlapping coarse bristle locks lying backward along the ridge (zero gaps!)
    for ci in range(16):
        t = (ci + 0.4) / 16.5
        cy = (-0.230 + y_off) + t * 0.460
        cx = 0.008 * (1.0 - t) - 0.004 * t
        hump_env = math.sin(t * math.pi) ** 0.72 * (1.18 - 0.42 * t)
        cz_base = z0 + 0.510 + 0.165 * math.sin((t ** 0.72) * math.pi) - 0.032 * t
        ch = 0.088 * hump_env
        for s_off in (-0.018 * hump_env, 0.0, 0.018 * hump_env):
            r0 = Vector((cx + s_off, cy, cz_base - 0.010))
            r1 = Vector((cx + s_off * 1.05, cy + 0.032, cz_base + ch * 0.65))
            r2 = Vector((cx + s_off * 0.80, cy + 0.072, cz_base + ch * 1.02))
            loft_tube(bm_crest, [r0, r1, r2], [0.024 * hump_env + 0.008, 0.016 * hump_env + 0.005, 0.003], segs=5, aspect_x=0.62, aspect_y=1.35)

    # Shaggy cheek-jowl bristle sweeps
    for sgn in (-1.0, 1.0):
        for jy, jz, jl in ((-0.252 + y_off, z0 + 0.352, 0.082), (-0.212 + y_off, z0 + 0.392, 0.092), (-0.172 + y_off, z0 + 0.372, 0.088)):
            jr = Vector((0.011 + sgn * 0.120, jy, jz))
            jm = jr + Vector((sgn * 0.024, 0.036, -0.018))
            jt = jr + Vector((sgn * 0.016, jl, -0.036))
            loft_tube(bm_crest, [jr, jm, jt], [0.032, 0.022, 0.005], segs=6, aspect_x=0.65, aspect_y=1.25)

    boar_objs.append(_finish_solid("BoarDorsalBristles", bm_crest, mat_coat_dark, smooth=True))

    # --- 6. FOUR SEAMLESS MUSCULAR CLOVEN-HOOFED LEGS (Smoothly blended upper shoulders & haunches!) ---
    # Front-Left (braced forward mid-charge)
    boar_objs.extend(_build_cloven_leg(
        "BoarLeg_FL",
        pts=[
            Vector(( 0.048, -0.112 + y_off, z0 + 0.560)),  # Deeply buried scapula inside upper shoulder
            Vector(( 0.126, -0.145 + y_off, z0 + 0.435)),  # Smoothly blended bulging shoulder
            Vector(( 0.144, -0.102 + y_off, z0 + 0.308)),  # Muscular elbow
            Vector(( 0.142, -0.158 + y_off, z0 + 0.195)),  # Stocky forearm
            Vector(( 0.136, -0.205 + y_off, z0 + 0.105)),  # Carpus
            Vector(( 0.134, -0.230 + y_off, z0 + 0.048)),  # Pastern
        ],
        rads=[0.096, 0.108, 0.074, 0.052, 0.038, 0.032],
        ax_scales=[0.62, 0.78, 0.86, 0.90, 0.94, 1.00],
        ay_scales=[1.42, 1.34, 1.18, 1.10, 1.04, 1.02],
        mat_leg=mat_coat_mid, mat_hoof=mat_hoof, z0=z0,
        hoof_fwd=Vector((0.06, -1.0, 0.0)), hoof_scale=1.18, with_dewclaws=True,
    ))
    # Front-Right (planted powerfully pushing forward)
    boar_objs.extend(_build_cloven_leg(
        "BoarLeg_FR",
        pts=[
            Vector((-0.052, -0.088 + y_off, z0 + 0.555)),
            Vector((-0.130, -0.108 + y_off, z0 + 0.430)),
            Vector((-0.148, -0.050 + y_off, z0 + 0.302)),
            Vector((-0.146, -0.075 + y_off, z0 + 0.190)),
            Vector((-0.142, -0.096 + y_off, z0 + 0.102)),
            Vector((-0.140, -0.110 + y_off, z0 + 0.048)),
        ],
        rads=[0.096, 0.108, 0.074, 0.052, 0.038, 0.032],
        ax_scales=[0.62, 0.78, 0.86, 0.90, 0.94, 1.00],
        ay_scales=[1.42, 1.34, 1.18, 1.10, 1.04, 1.02],
        mat_leg=mat_coat_mid, mat_hoof=mat_hoof, z0=z0,
        hoof_fwd=Vector((-0.08, -1.0, 0.0)), hoof_scale=1.18, with_dewclaws=True,
    ))
    # Hind-Right (driving forward under flank — deeply merged hip cap so ZERO horizontal seam!)
    boar_objs.extend(_build_cloven_leg(
        "BoarLeg_BR",
        pts=[
            Vector((-0.025,  0.195 + y_off, z0 + 0.485)),  # Buried deep into rump/pelvis
            Vector((-0.098,  0.172 + y_off, z0 + 0.382)),  # Broad rounded haunch merging seamlessly
            Vector((-0.128,  0.110 + y_off, z0 + 0.272)),  # Stifle
            Vector((-0.128,  0.196 + y_off, z0 + 0.180)),  # Hock
            Vector((-0.124,  0.170 + y_off, z0 + 0.100)),  # Cannon
            Vector((-0.122,  0.152 + y_off, z0 + 0.048)),  # Pastern
        ],
        rads=[0.092, 0.114, 0.078, 0.046, 0.034, 0.030],
        ax_scales=[0.56, 0.76, 0.84, 0.86, 0.92, 0.98],
        ay_scales=[1.48, 1.44, 1.24, 1.18, 1.06, 1.02],
        mat_leg=mat_coat_mid, mat_hoof=mat_hoof, z0=z0,
        hoof_fwd=Vector((-0.05, -1.0, 0.0)), hoof_scale=1.12, with_dewclaws=True,
    ))
    # Hind-Left (thrusting off behind in full charge!)
    boar_objs.extend(_build_cloven_leg(
        "BoarLeg_BL",
        pts=[
            Vector(( 0.022,  0.222 + y_off, z0 + 0.485)),
            Vector(( 0.094,  0.218 + y_off, z0 + 0.385)),
            Vector(( 0.124,  0.178 + y_off, z0 + 0.275)),
            Vector(( 0.124,  0.282 + y_off, z0 + 0.182)),
            Vector(( 0.120,  0.266 + y_off, z0 + 0.102)),
            Vector(( 0.118,  0.252 + y_off, z0 + 0.048)),
        ],
        rads=[0.092, 0.114, 0.078, 0.046, 0.034, 0.030],
        ax_scales=[0.56, 0.76, 0.84, 0.86, 0.92, 0.98],
        ay_scales=[1.48, 1.44, 1.24, 1.18, 1.06, 1.02],
        mat_leg=mat_coat_mid, mat_hoof=mat_hoof, z0=z0,
        hoof_fwd=Vector((0.05, -1.0, 0.0)), hoof_scale=1.12, with_dewclaws=True,
    ))

    # --- 7. SHORT TUFTED WILD BOAR TAIL ---
    bm_tl = bmesh.new()
    tl_pts = [
        Vector(( 0.000, 0.318 + y_off, z0 + 0.388)),
        Vector((-0.012, 0.368 + y_off, z0 + 0.380)),
        Vector((-0.025, 0.400 + y_off, z0 + 0.338)),
        Vector((-0.032, 0.408 + y_off, z0 + 0.282)),
    ]
    loft_tube(bm_tl, tl_pts, [0.022, 0.016, 0.013, 0.011], segs=8)
    boar_objs.append(_finish_solid("BoarTail", bm_tl, mat_coat, smooth=True))

    bm_tuft = bmesh.new()
    t_base = tl_pts[-1]
    for off in (Vector((0.0, 0.0, 0.0)), Vector((-0.010, 0.008, 0.005)), Vector((0.010, 0.008, 0.005)), Vector((0.0, -0.008, 0.004))):
        p0 = t_base + off * 0.5
        p1 = t_base + off * 1.4 + Vector((-0.006, 0.010, -0.040))
        p2 = t_base + off * 0.9 + Vector((-0.012, 0.014, -0.078))
        loft_tube(bm_tuft, [p0, p1, p2], [0.014, 0.016, 0.003], segs=6)
    boar_objs.append(_finish_solid("BoarTailTuft", bm_tuft, mat_coat_dark, smooth=True))

    seat_objs_on_base(boar_objs, base_top_z, sink=0.004)
    all_objs = boar_objs + base_objs

    export_and_verify_mini(
        "enemy_wild_boar",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=9600,
    )


# ===========================================================================
# 2. CORRUPTED PYRENEAN CAVE BEAR (`enemy_mountain_bear`) — Elite Miniboss
# ===========================================================================

def _build_bear_hind_leg(name, pts, rads, ax_scales, ay_scales, mat_fur, mat_claws, z0, foot_fwd):
    """Build a massive, seamless plantigrade cave bear hind leg & broad 5-clawed foot planted on z0."""
    bm = bmesh.new()
    _loft_anatomical_tube(
        bm, pts, rads, ax_scales, ay_scales,
        segs=16, side_hint=Vector((1.0, 0.0, 0.0)), flatten_z=z0 + 0.004, flatten_last_n=2,
    )
    leg_o = _finish_solid(name, bm, mat_fur, smooth=True)
    solidify_and_apply(leg_o, 0.0, subsurf=1, smooth=True)

    ank = pts[-1]
    fw = Vector((foot_fwd.x, foot_fwd.y, 0.0)).normalized()
    rt = Vector((fw.y, -fw.x, 0.0)).normalized()

    bm_foot = bmesh.new()
    foot_pts = [
        Vector((ank.x, ank.y, z0 + 0.048)) - fw * 0.055,
        Vector((ank.x, ank.y, z0 + 0.052)) + fw * 0.015,
        Vector((ank.x, ank.y, z0 + 0.044)) + fw * 0.095,
        Vector((ank.x, ank.y, z0 + 0.032)) + fw * 0.145,
    ]
    _loft_anatomical_tube(
        bm_foot, foot_pts, [0.068, 0.082, 0.088, 0.074],
        [1.10, 1.15, 1.24, 1.28], [0.68, 0.65, 0.56, 0.44],
        segs=14, side_hint=rt, flatten_z=z0, flatten_last_n=4,
    )
    bm_cl = bmesh.new()
    for lat, ext in ((-0.072, 0.158), (-0.036, 0.174), (0.000, 0.182), (0.036, 0.174), (0.072, 0.156)):
        t0 = Vector((ank.x, ank.y, z0 + 0.036)) + rt * (lat * 0.72) + fw * 0.105
        t1 = Vector((ank.x, ank.y, z0 + 0.026)) + rt * lat + fw * ext
        loft_tube(bm_foot, [t0, t0.lerp(t1, 0.55) + Vector((0, 0, 0.006)), t1], [0.024, 0.021, 0.016], segs=7)
        c1 = t1 + fw * 0.030 + Vector((0, 0, 0.002))
        c2 = t1 + fw * 0.056 + Vector((0, 0, -0.020))
        loft_tube(bm_cl, [t1, c1, c2], [0.0105, 0.0070, 0.0018], segs=6)

    foot_o = _finish_solid(f"{name}_Foot", bm_foot, mat_fur, smooth=True)
    solidify_and_apply(foot_o, 0.0, subsurf=1, smooth=True)
    claws_o = _finish_solid(f"{name}_Claws", bm_cl, mat_claws, smooth=True)
    return [leg_o, foot_o, claws_o]


def _build_bear_arm_and_paw(name, pts, rads, ax_scales, ay_scales, palm_dir, palm_normal, mat_fur, mat_pad, mat_claws):
    """
    Build a huge seamless cave bear forelimb from bulging deltoid embedded in shoulder hump
    -> thick muscular forearm -> broad spread paw with 5 clawed striking digits & dark fleshy pads!
    """
    bm_arm = bmesh.new()
    _loft_anatomical_tube(bm_arm, pts, rads, ax_scales, ay_scales, segs=16, side_hint=Vector((0.0, 0.0, 1.0)))
    arm_o = _finish_solid(name, bm_arm, mat_fur, smooth=True)
    solidify_and_apply(arm_o, 0.0, subsurf=1, smooth=True)

    wrist = pts[-1]
    fd = palm_dir.normalized()
    pn = (palm_normal - fd * palm_normal.dot(fd)).normalized()
    rt = fd.cross(pn).normalized()
    p_rot = Matrix((rt, fd, pn)).transposed()

    palm_c = wrist + fd * 0.068
    bm_paw = bmesh.new()
    paw_pts = [
        wrist - fd * 0.015,
        wrist + fd * 0.045,
        wrist + fd * 0.115,
        wrist + fd * 0.145,
    ]
    _loft_anatomical_tube(
        bm_paw, paw_pts, [0.072, 0.095, 0.105, 0.082],
        [1.18, 1.24, 1.28, 1.20], [0.68, 0.62, 0.54, 0.45],
        segs=14, side_hint=rt,
    )

    bm_cl = bmesh.new()
    objs = []
    objs.append(add_sphere_part(
        f"{name}_PalmPad", palm_c + pn * 0.036 + fd * 0.012, 0.056, mat_pad,
        segs=10, rings=8, scale_vec=(1.25, 0.92, 0.46), rot_mat=p_rot,
    ))

    finger_specs = [
        (-0.086, 0.055, -0.32, 0.092),
        (-0.044, 0.085, -0.15, 0.108),
        ( 0.000, 0.098,  0.00, 0.116),
        ( 0.044, 0.085,  0.15, 0.108),
        ( 0.086, 0.058,  0.30, 0.094),
    ]
    for lat, f_off, splay, cl_len in finger_specs:
        d_f = (fd * math.cos(splay) + rt * math.sin(splay) + pn * 0.22).normalized()
        f0 = palm_c + rt * (lat * 0.85) + fd * (f_off * 0.65)
        f1 = f0 + d_f * 0.056 + pn * 0.012
        f2 = f1 + (d_f + pn * 0.38).normalized() * 0.048
        loft_tube(bm_paw, [f0, f1, f2], [0.029, 0.025, 0.019], segs=8)
        objs.append(add_sphere_part(
            f"{name}_ToePad_{int((lat+0.1)*100)}", f2 + pn * 0.010, 0.016, mat_pad,
            segs=7, rings=6, scale_vec=(0.9, 1.1, 0.55), rot_mat=p_rot,
        ))
        c1 = f2 + (d_f + pn * 0.55).normalized() * (cl_len * 0.52)
        c2 = c1 + (d_f * 0.35 + pn * 0.94).normalized() * (cl_len * 0.56)
        loft_tube(bm_cl, [f2, c1, c2], [0.0135, 0.0085, 0.0020], segs=6)

    paw_o = _finish_solid(f"{name}_Paw", bm_paw, mat_fur, smooth=True)
    solidify_and_apply(paw_o, 0.0, subsurf=1, smooth=True)
    claws_o = _finish_solid(f"{name}_Claws", bm_cl, mat_claws, smooth=True)
    return [arm_o, paw_o, claws_o] + objs


def build_enemy_mountain_bear():
    clear_scene()
    base_objs, base_top_z = build_fantasy_base("MountainBear", radius=0.56, height=0.096, style="stone_turf", seed=82)
    z0 = base_top_z - 0.004

    # Massive Corrupted Pyrenean Cave Bear Palette
    mat_fur       = make_pbr_mat("BearFur",        "#3b2a20", metallic=0.00, roughness=0.88, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_fur_dark  = make_pbr_mat("BearFurDark",    "#241913", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_fur_muzz  = make_pbr_mat("BearFurMuzzle",  "#594231", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_nose      = make_pbr_mat("BearNose",       "#151212", metallic=0.02, roughness=0.38, coat=0.12, mobile_mat_type=0)
    mat_maw       = make_pbr_mat("BearMawRed",     "#781f27", metallic=0.00, roughness=0.50, coat=0.10, mobile_mat_type=0)
    mat_maw_deep  = make_pbr_mat("BearMawDeep",    "#380d14", metallic=0.00, roughness=0.68, coat=0.04, mobile_mat_type=0)
    mat_fangs     = make_pbr_mat("BearFangs",      "#e6ddc8", metallic=0.00, roughness=0.36, coat=0.06, mobile_mat_type=0)
    mat_claws     = make_pbr_mat("BearClaws",      "#4a4035", metallic=0.02, roughness=0.42, coat=0.05, mobile_mat_type=0)
    mat_briar     = make_pbr_mat("BearBriar",      "#2c221b", metallic=0.00, roughness=0.86, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_briar_tip = make_pbr_mat("BearBriarThorn", "#443026", metallic=0.00, roughness=0.80, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_scar      = make_pbr_mat("BearCorruptRim", "#1c1026", metallic=0.00, roughness=0.88, coat=0.0, mobile_mat_type=0)
    mat_violet    = make_pbr_mat("BearCorruptGlow", "#c084fc", metallic=0.00, roughness=0.14, emission_hex="#a855f7", emission_strength=3.2, mobile_mat_type=3)
    mat_eye_glow  = make_pbr_mat("BearEyeGlow",     "#c084fc", metallic=0.00, roughness=0.12, emission_hex="#c084fc", emission_strength=4.2, mobile_mat_type=3)

    bear_objs = []

    # --- 1. MASSIVE ANATOMICAL REARING BEAR TORSO & HUNCHED SHOULDER HUMP (Height ~1.85 total!) ---
    # Dynamic ursine silhouette: heavy pear-shaped belly/hips -> athletic muscular ribcage taper ->
    # explosive broad chest & bulging pectorals -> towering hunched dorsal shoulder hump!
    torso_stations = [
        # (x, y, z, rx, ry_f, ry_b, fur_amp)
        ( 0.000,  0.070, z0 + 0.435, 0.235, 0.185, 0.220, 0.010),  # Heavy bear rump / pelvis base
        ( 0.006,  0.042, z0 + 0.590, 0.322, 0.278, 0.268, 0.015),  # Broad lower belly & powerful hips!
        ( 0.008,  0.018, z0 + 0.770, 0.285, 0.265, 0.242, 0.014),  # Muscular waist / lower ribs (breaks cylinder!)
        ( 0.002, -0.012, z0 + 0.980, 0.312, 0.280, 0.265, 0.018),  # Deep barrel ribcage
        (-0.008, -0.028, z0 + 1.195, 0.372, 0.295, 0.318, 0.022),  # Explosive broad muscular chest & shoulders!
        (-0.010,  0.012, z0 + 1.385, 0.340, 0.252, 0.355, 0.024),  # Massive hunched cave-bear dorsal hump!
        (-0.012,  0.055, z0 + 1.535, 0.255, 0.195, 0.295, 0.020),  # Upper hunched shoulder crown
        (-0.010,  0.068, z0 + 1.635, 0.155, 0.130, 0.170, 0.012),  # Hump peak cap
    ]

    bm_t = bmesh.new()
    segs_t = 32
    t_rings = []
    for ti, (tx, ty, tz, rx, ryf, ryb, famp) in enumerate(torso_stations):
        ring = []
        for k in range(segs_t):
            a = 2.0 * math.pi * k / segs_t
            ca, sa = math.cos(a), math.sin(a)  # ca=X, sa=Y (-1=front chest, +1=back)
            ry = ryf if sa < 0.0 else ryb
            fur = famp * math.sin(a * 9.0 + ti * 1.1)
            # Muscular pectoral swell across upper chest + heavy dorsal ridge along hunched back!
            pect = 0.028 * (max(0.0, -sa) ** 1.8) * (0.4 + 0.6 * abs(math.sin(a * 2.0))) if ti in (3, 4) else 0.0
            hump_b = 0.036 * (max(0.0, sa) ** 2.2) if ti in (4, 5, 6) else 0.0
            belly_drop = 0.022 * (max(0.0, -sa) ** 1.6) if ti == 1 else 0.0
            px = tx + ca * (rx + fur)
            py = ty + sa * (ry + fur * 0.8 + pect + hump_b + belly_drop)
            ring.append(bm_t.verts.new(Vector((px, py, tz))))
        t_rings.append(ring)
    for ri in range(len(t_rings) - 1):
        ra, rb = t_rings[ri], t_rings[ri + 1]
        for k in range(segs_t):
            nk = (k + 1) % segs_t
            bm_t.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_t.faces.new(list(reversed(t_rings[0])))
    bm_t.faces.new(t_rings[-1])
    torso_o = _finish_solid("BearTorso", bm_t, mat_fur, smooth=True)
    solidify_and_apply(torso_o, 0.0, subsurf=1, smooth=True)
    bear_objs.append(torso_o)

    # Shaggy dark-umber shoulder mane / dorsal hump mantle with sculpted hanging fur tufts!
    bm_ruff = bmesh.new()
    ruff_stations = [
        (-0.010,  0.025, z0 + 1.585, 0.195, 0.168, 0.235),
        (-0.008,  0.008, z0 + 1.455, 0.305, 0.238, 0.325),
        (-0.005, -0.015, z0 + 1.290, 0.376, 0.285, 0.340),
        ( 0.000, -0.005, z0 + 1.125, 0.335, 0.275, 0.290),
    ]
    r_rings = []
    segs_r = 28
    for ri, (rx0, ry0, rz0, rx, ryf, ryb) in enumerate(ruff_stations):
        ring = []
        for k in range(segs_r):
            a = 2.0 * math.pi * k / segs_r
            ca, sa = math.cos(a), math.sin(a)
            ry = ryf if sa < 0.0 else ryb
            flute = 0.018 * math.cos(a * 11.0 + ri * 1.3)
            jag = -0.065 * abs(math.sin(a * 6.5 + 0.4)) if ri == len(ruff_stations) - 1 else 0.0
            ring.append(bm_ruff.verts.new(Vector((rx0 + ca * (rx + flute), ry0 + sa * (ry + flute), rz0 + jag))))
        r_rings.append(ring)
    for ri in range(len(r_rings) - 1):
        ra, rb = r_rings[ri], r_rings[ri + 1]
        for k in range(segs_r):
            nk = (k + 1) % segs_r
            bm_ruff.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_ruff.faces.new(list(reversed(r_rings[0])))
    bm_ruff.faces.new(r_rings[-1])
    ruff_o = _finish_solid("BearShoulderRuff", bm_ruff, mat_fur_dark, smooth=True)
    solidify_and_apply(ruff_o, 0.0, subsurf=1, smooth=True)
    bear_objs.append(ruff_o)

    # Thick muscular forward-thrusting bear neck connecting shoulder hump to roaring skull!
    bm_nk = bmesh.new()
    nk_pts = [
        Vector((-0.010,  0.010, z0 + 1.455)),
        Vector((-0.012, -0.088, z0 + 1.482)),
        Vector((-0.014, -0.178, z0 + 1.500)),
        Vector((-0.015, -0.242, z0 + 1.505)),
    ]
    loft_tube(bm_nk, nk_pts, [0.235, 0.205, 0.172, 0.150], segs=18, aspect_x=1.10, aspect_y=0.96, up_hint=Vector((0, 0, 1)))
    nk_o = _finish_solid("BearNeck", bm_nk, mat_fur, smooth=True)
    solidify_and_apply(nk_o, 0.0, subsurf=1, smooth=True)
    bear_objs.append(nk_o)

    # Short rounded furry bear tail at rear rump
    bear_objs.append(add_sphere_part(
        "BearTail", Vector((0.002, 0.295, z0 + 0.505)), 0.070, mat_fur_dark,
        segs=10, rings=8, scale_vec=(1.05, 0.85, 1.15),
    ))

    # --- 2. FEROCIOUS ROARING CAVE BEAR HEAD (Visible Glowing Eyes, Broad Snout, Wide Red Maw, Fangs!) ---
    head_c = Vector((-0.015, -0.258, z0 + 1.520))
    h_rot = rot_deg(-8, 0, 8).to_3x3()

    def _hw(lx, ly, lz):
        return head_c + h_rot @ Vector((lx, ly, lz))

    bm_hd = bmesh.new()
    hd_stations = [
        # (y, z, rx, rzt, rzb)
        ( 0.105,  0.015, 0.152, 0.142, 0.128),
        ( 0.018,  0.025, 0.184, 0.152, 0.132),  # Wide cave-bear cheek ruffs
        (-0.062,  0.024, 0.138, 0.120, 0.088),  # Heavy brow ridge
        (-0.132,  0.012, 0.096, 0.076, 0.032),  # Broad snout bridge
        (-0.205,  0.006, 0.084, 0.062, 0.022),  # Thick snarling upper lip
        (-0.252,  0.005, 0.056, 0.044, 0.018),  # Blunt bear nose end
    ]
    h_rings = []
    segs_h = 22
    for hi, (hy, hz, rx, rzt, rzb) in enumerate(hd_stations):
        ring = []
        for k in range(segs_h):
            a = 2.0 * math.pi * k / segs_h
            ca, sa = math.cos(a), math.sin(a)
            rz = rzt if sa >= 0.0 else rzb
            cheek = 0.030 * (abs(ca) ** 2.2) * (1.0 - max(0.0, sa)) if hi == 1 else 0.0
            brow = 0.022 * (max(0.0, sa) * abs(ca)) if hi == 2 else 0.0
            snarl = 0.014 * abs(ca) * max(0.0, -sa) if hi in (3, 4) else 0.0
            ring.append(bm_hd.verts.new(_hw(ca * (rx + cheek + snarl), hy, hz + sa * rz + brow)))
        h_rings.append(ring)
    for ri in range(len(h_rings) - 1):
        ra, rb = h_rings[ri], h_rings[ri + 1]
        for k in range(segs_h):
            nk = (k + 1) % segs_h
            bm_hd.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_hd.faces.new(list(reversed(h_rings[0])))
    bm_hd.faces.new(h_rings[-1])
    head_o = _finish_solid("BearHeadUpper", bm_hd, mat_fur, smooth=True)
    solidify_and_apply(head_o, 0.0, subsurf=1, smooth=True)
    bear_objs.append(head_o)

    # Grizzled lighter-umber muzzle blend (kept strictly in front of eyes!)
    bm_mz = bmesh.new()
    mz_pts = [_hw(0.0, -0.145, 0.010), _hw(0.0, -0.195, 0.008), _hw(0.0, -0.238, 0.007)]
    loft_tube(bm_mz, mz_pts, [0.082, 0.078, 0.056], segs=14, aspect_x=1.10, aspect_y=0.68, up_hint=(h_rot @ Vector((0, 0, 1))))
    bear_objs.append(_finish_solid("BearMuzzleTone", bm_mz, mat_fur_muzz, smooth=True))

    # Broad dark wet bear nose pad
    bear_objs.append(add_sphere_part(
        "BearNosePad", _hw(0.0, -0.262, 0.012), 0.044, mat_nose,
        segs=12, rings=10, scale_vec=(1.24, 0.78, 0.86), rot_mat=h_rot,
    ))

    # Wide-open roaring red maw interior (throat + bright crimson palate & side cheeks!)
    bear_objs.append(add_sphere_part(
        "BearMawThroat", _hw(0.0, -0.100, -0.050), 0.076, mat_maw_deep,
        segs=12, rings=10, scale_vec=(1.18, 1.32, 0.96), rot_mat=h_rot,
    ))
    bear_objs.append(add_sphere_part(
        "BearUpperPalate", _hw(0.0, -0.155, -0.012), 0.062, mat_maw,
        segs=10, rings=8, scale_vec=(1.18, 1.32, 0.38), rot_mat=h_rot,
    ))

    # Broad, powerful wide-open roaring lower jaw (wider ursine chin, NO narrow beak!)
    jaw_pivot = _hw(0.0, -0.048, -0.040)
    jaw_rot = h_rot @ rot_deg(36, 0, 0).to_3x3()

    def _jw(lx, ly, lz):
        return jaw_pivot + jaw_rot @ Vector((lx, ly, lz))

    bm_jaw = bmesh.new()
    jaw_pts = [
        _jw(0.0,  0.015, -0.016),
        _jw(0.0, -0.068, -0.020),
        _jw(0.0, -0.142, -0.018),
        _jw(0.0, -0.192, -0.012),
    ]
    # Note: in loft_tube, aspect_x scales along up_hint (local +Z vertical) and aspect_y scales along local +X width!
    loft_tube(bm_jaw, jaw_pts, [0.098, 0.088, 0.074, 0.058], segs=14, aspect_x=0.58, aspect_y=1.34, up_hint=(jaw_rot @ Vector((0, 0, 1))))
    jaw_o = _finish_solid("BearLowerJaw", bm_jaw, mat_fur_dark, smooth=True)
    solidify_and_apply(jaw_o, 0.0, subsurf=1, smooth=True)
    bear_objs.append(jaw_o)

    # Thick roaring crimson tongue & red lower gums filling the wide open jaw!
    bm_tg = bmesh.new()
    tg_pts = [_jw(0.0, -0.020, 0.012), _jw(0.0, -0.098, 0.022), _jw(0.0, -0.162, 0.014)]
    loft_tube(bm_tg, tg_pts, [0.048, 0.046, 0.032], segs=10, aspect_x=0.44, aspect_y=1.36, up_hint=(jaw_rot @ Vector((0, 0, 1))))
    bear_objs.append(_finish_solid("BearTongue", bm_tg, mat_maw, smooth=True))

    # Wicked thick ivory cave-bear fangs
    bm_fg = bmesh.new()
    for sgn in (-1.0, 1.0):
        loft_tube(bm_fg, [
            _hw(sgn * 0.052, -0.200, -0.014),
            _hw(sgn * 0.054, -0.204, -0.048),
            _hw(sgn * 0.050, -0.194, -0.076),
        ], [0.0150, 0.0098, 0.0022], segs=7)
        for mi, my in enumerate((-0.162, -0.128, -0.096)):
            loft_tube(bm_fg, [_hw(sgn * (0.058 + mi * 0.003), my, -0.014), _hw(sgn * (0.057 + mi * 0.003), my, -0.036)], [0.010, 0.003], segs=6)
        loft_tube(bm_fg, [
            _jw(sgn * 0.046, -0.162, 0.006),
            _jw(sgn * 0.048, -0.166, 0.036),
            _jw(sgn * 0.044, -0.154, 0.062),
        ], [0.0135, 0.0085, 0.0020], segs=7)
        for mi, my in enumerate((-0.128, -0.096)):
            loft_tube(bm_fg, [_jw(sgn * (0.052 + mi * 0.003), my, 0.006), _jw(sgn * (0.051 + mi * 0.003), my, 0.026)], [0.009, 0.0028], segs=6)
    for ix in (-0.028, -0.009, 0.009, 0.028):
        loft_tube(bm_fg, [_hw(ix, -0.222, -0.014), _hw(ix, -0.224, -0.034)], [0.0074, 0.0026], segs=5)
        loft_tube(bm_fg, [_jw(ix * 0.88, -0.182, 0.006), _jw(ix * 0.88, -0.184, 0.023)], [0.0066, 0.0024], segs=5)
    bear_objs.append(_finish_solid("BearFangs", bm_fg, mat_fangs, smooth=True))

    # 2c. Thick Rounded Bear Ears + CLEARLY VISIBLE Furious Glowing Violet Eyes Under Scowling Brow!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        e_c = _hw(sgn * 0.138, 0.022, 0.136)
        e_rot = h_rot @ rot_deg(-12, sgn * 28, -sgn * 14).to_3x3()
        bear_objs.append(add_sphere_part(
            f"BearEarOuter_{lbl}", e_c, 0.058, mat_fur_dark,
            segs=14, rings=10, scale_vec=(0.98, 0.44, 1.02), rot_mat=e_rot,
        ))
        bear_objs.append(add_sphere_part(
            f"BearEarInner_{lbl}", e_c + e_rot @ Vector((0.0, -0.018, -0.002)), 0.035, mat_nose,
            segs=10, rings=8, scale_vec=(0.82, 0.30, 0.86), rot_mat=e_rot,
        ))

        # Furrowed scowling brow ridge + dark socket + bright glowing violet eye CLEARLY protruding forward!
        bm_eb = bmesh.new()
        loft_tube(
            bm_eb,
            [_hw(sgn * 0.044, -0.132, 0.088), _hw(sgn * 0.086, -0.118, 0.098), _hw(sgn * 0.122, -0.082, 0.088)],
            [0.016, 0.022, 0.016], segs=7,
        )
        bear_objs.append(_finish_solid(f"BearBrowRidge_{lbl}", bm_eb, mat_fur_dark, smooth=True))
        bear_objs.append(add_sphere_part(
            f"BearEyeSocket_{lbl}", _hw(sgn * 0.082, -0.118, 0.068), 0.030, mat_nose,
            segs=10, rings=8, scale_vec=(1.05, 0.90, 0.72), rot_mat=h_rot,
        ))
        bear_objs.append(add_sphere_part(
            f"BearEyeGlow_{lbl}", _hw(sgn * 0.084, -0.138, 0.066), 0.0185, mat_eye_glow,
            segs=10, rings=8, scale_vec=(0.95, 0.85, 0.62), rot_mat=h_rot,
        ))

    # --- 3. MASSIVE SEAMLESS PLANTIGRADE HIND LEGS (Blended Deeply into Broad Pelvis!) ---
    bear_objs.extend(_build_bear_hind_leg(
        "BearHindLeg_L",
        pts=[
            Vector(( 0.095,  0.045, z0 + 0.695)),  # Buried deeply into broad hip/belly -> ZERO horizontal crease!
            Vector(( 0.215, -0.008, z0 + 0.495)),  # Huge furry bear thigh
            Vector(( 0.244, -0.105, z0 + 0.320)),  # Bent powerful knee forward
            Vector(( 0.232, -0.068, z0 + 0.165)),  # Thick plantigrade calf
            Vector(( 0.228, -0.082, z0 + 0.058)),  # Heavy ankle into flat foot
        ],
        rads=[0.168, 0.166, 0.124, 0.098, 0.082],
        ax_scales=[0.88, 0.94, 0.96, 0.96, 1.02],
        ay_scales=[1.26, 1.26, 1.16, 1.12, 1.10],
        mat_fur=mat_fur_dark, mat_claws=mat_claws, z0=z0, foot_fwd=Vector((0.18, -1.0, 0.0)),
    ))
    bear_objs.extend(_build_bear_hind_leg(
        "BearHindLeg_R",
        pts=[
            Vector((-0.098,  0.062, z0 + 0.690)),
            Vector((-0.224,  0.072, z0 + 0.490)),
            Vector((-0.256,  0.025, z0 + 0.320)),
            Vector((-0.246,  0.115, z0 + 0.165)),
            Vector((-0.238,  0.105, z0 + 0.058)),
        ],
        rads=[0.168, 0.166, 0.124, 0.098, 0.082],
        ax_scales=[0.88, 0.94, 0.96, 0.96, 1.02],
        ay_scales=[1.26, 1.26, 1.16, 1.12, 1.10],
        mat_fur=mat_fur_dark, mat_claws=mat_claws, z0=z0, foot_fwd=Vector((-0.24, -1.0, 0.0)),
    ))

    # --- 4. MASSIVE SEAMLESS SWIPING FOREARMS & HUGE CLAWED PAWS! ---
    bear_objs.extend(_build_bear_arm_and_paw(
        "BearArm_L",
        pts=[
            Vector(( 0.180, -0.015, z0 + 1.330)),
            Vector(( 0.355, -0.055, z0 + 1.345)),
            Vector(( 0.478, -0.148, z0 + 1.415)),
            Vector(( 0.460, -0.278, z0 + 1.525)),
            Vector(( 0.398, -0.378, z0 + 1.600)),
        ],
        rads=[0.160, 0.138, 0.118, 0.102, 0.084],
        ax_scales=[1.05, 1.02, 1.00, 0.96, 0.94],
        ay_scales=[1.18, 1.12, 1.06, 1.05, 1.06],
        palm_dir=Vector((-0.42, -0.84, 0.34)),
        palm_normal=Vector((-0.25, -0.28, -0.92)),
        mat_fur=mat_fur_dark, mat_pad=mat_nose, mat_claws=mat_claws,
    ))
    bear_objs.extend(_build_bear_arm_and_paw(
        "BearArm_R",
        pts=[
            Vector((-0.188, -0.010, z0 + 1.310)),
            Vector((-0.355, -0.068, z0 + 1.200)),
            Vector((-0.452, -0.158, z0 + 1.050)),
            Vector((-0.410, -0.288, z0 + 1.015)),
            Vector((-0.322, -0.398, z0 + 1.040)),
        ],
        rads=[0.160, 0.138, 0.118, 0.102, 0.084],
        ax_scales=[1.05, 1.02, 1.00, 0.96, 0.94],
        ay_scales=[1.18, 1.12, 1.06, 1.05, 1.06],
        palm_dir=Vector((0.46, -0.86, 0.18)),
        palm_normal=Vector((0.55, -0.28, -0.78)),
        mat_fur=mat_fur_dark, mat_pad=mat_nose, mat_claws=mat_claws,
    ))

    # --- 5. TWISTED DARK BRIAR VINES & CLEARLY GLOWING VIOLET CORRUPTION FISSURES (`#c084fc`) ---
    # Ray-cast directly onto the ACTUAL subsurfed torso + ruff meshes so vines & fissures hug the real surface!
    from mathutils.bvhtree import BVHTree
    bm_ref = bmesh.new()
    for ref_o in (torso_o, ruff_o):
        tmp = bmesh.new()
        tmp.from_mesh(ref_o.data)
        vm = [bm_ref.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                bm_ref.faces.new([vm[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()
    bmesh.ops.triangulate(bm_ref, faces=bm_ref.faces)
    bvh_bear = BVHTree.FromBMesh(bm_ref)
    bm_ref.free()

    def _bear_surf_hit(tz, ang, extra=0.012):
        ca, sa = math.cos(ang), math.sin(ang)
        orig = Vector((ca * 0.85, sa * 0.85, tz))
        rdir = Vector((-ca, -sa, 0.0)).normalized()
        hit = bvh_bear.ray_cast(orig, rdir, 1.2)
        if hit[0] is not None:
            p, n = hit[0], hit[1].normalized()
            return p + n * extra, n
        return Vector((ca * 0.30, sa * 0.28, tz)), Vector((ca, sa, 0.0)).normalized()

    bm_briar = bmesh.new()
    bm_thorns = bmesh.new()
    rng_b = random.Random(82)

    vine_paths = [
        [(z0 + 1.54 - 0.026 * i, math.radians(65.0 - 24.0 * i)) for i in range(16)],
        [(z0 + 1.49 - 0.022 * i, math.radians(145.0 + 21.0 * i)) for i in range(14)],
        [(z0 + 1.39 + 0.075 * math.sin(i * 0.55), math.radians(-18.0 + 14.0 * i)) for i in range(11)],
    ]
    for vi, path in enumerate(vine_paths):
        v_pts, v_nrms, v_rads = [], [], []
        for pi, (vz, vang) in enumerate(path):
            t_p = pi / float(max(1, len(path) - 1))
            wiggle = 0.016 * math.sin(pi * 1.45 + vi)
            p_s, n_s = _bear_surf_hit(vz + wiggle, vang, extra=0.015)
            v_pts.append(p_s)
            v_nrms.append(n_s)
            v_rads.append(0.023 * (0.55 + 0.55 * math.sin(t_p * math.pi)))
        loft_tube(bm_briar, v_pts, v_rads, segs=7)

        for pi in range(1, len(v_pts) - 1):
            if pi % 2 == 0 or vi == 0:
                p_cur = v_pts[pi]
                td = (v_pts[pi + 1] - v_pts[pi - 1]).normalized()
                n_out = v_nrms[pi]
                side = td.cross(n_out).normalized()
                th_dir = (n_out * 0.72 + side * (0.45 if pi % 2 == 0 else -0.45) + Vector((0, 0, 0.35))).normalized()
                th_len = rng_b.uniform(0.048, 0.078)
                loft_tube(bm_thorns, [p_cur, p_cur + th_dir * (th_len * 0.52), p_cur + th_dir * th_len], [0.011, 0.0065, 0.0014], segs=5)

    arm_briar_pts = [
        Vector((0.270, -0.035, z0 + 1.465)),
        Vector((0.365, -0.155, z0 + 1.395)),
        Vector((0.468, -0.055, z0 + 1.325)),
        Vector((0.532, -0.188, z0 + 1.440)),
        Vector((0.440, -0.348, z0 + 1.550)),
    ]
    loft_tube(bm_briar, arm_briar_pts, [0.016, 0.020, 0.019, 0.017, 0.010], segs=6)
    for pi in range(1, len(arm_briar_pts) - 1):
        p0 = arm_briar_pts[pi]
        th_d = Vector((0.45, -0.35, 0.82)).normalized()
        loft_tube(bm_thorns, [p0, p0 + th_d * 0.035, p0 + th_d * 0.068], [0.010, 0.0055, 0.0014], segs=5)

    bear_objs.append(_finish_solid("BearBriarVines", bm_briar, mat_briar, smooth=True))
    bear_objs.append(_finish_solid("BearBriarThorns", bm_thorns, mat_briar_tip, smooth=True))

    # Crisp Glowing Violet Corruption Fissures (`#c084fc`, `mobile_mat_type=3`) standing cleanly PROUD of the dark scar rim!
    bm_scar = bmesh.new()
    bm_glow = bmesh.new()
    fissure_specs = [
        # Front-left chest corruption rift
        [(z0 + 1.32, math.radians(-58)), (z0 + 1.24, math.radians(-68)), (z0 + 1.14, math.radians(-80)), (z0 + 1.02, math.radians(-72)), (z0 + 0.90, math.radians(-82))],
        [(z0 + 1.20, math.radians(-74)), (z0 + 1.15, math.radians(-52)), (z0 + 1.08, math.radians(-38))],
        # Front-right chest corruption rift
        [(z0 + 1.28, math.radians(-118)), (z0 + 1.18, math.radians(-106)), (z0 + 1.06, math.radians(-120)), (z0 + 0.95, math.radians(-110))],
        # Towering dorsal shoulder hump glowing violet rift (epic Back & Side silhouette detail!)
        [(z0 + 1.56, math.radians(82)), (z0 + 1.44, math.radians(95)), (z0 + 1.31, math.radians(84)), (z0 + 1.16, math.radians(98)), (z0 + 1.00, math.radians(88))],
        [(z0 + 1.42, math.radians(92)), (z0 + 1.35, math.radians(62)), (z0 + 1.26, math.radians(44))],
        [(z0 + 1.35, math.radians(88)), (z0 + 1.26, math.radians(118)), (z0 + 1.16, math.radians(134))],
    ]
    for fi, fpath in enumerate(fissure_specs):
        # Smooth organic jagged corruption vein with subtle natural organic micro-waviness
        dense_f = []
        for i in range(len(fpath) - 1):
            z_a, a_a = fpath[i]
            z_b, a_b = fpath[i + 1]
            for sub in range(3):
                t_s = sub / 3.0
                j_a = 0.045 * math.sin((i * 3 + sub) * 2.1 + fi * 1.7) * (1.0 if sub > 0 else 0.0)
                dense_f.append((z_a + (z_b - z_a) * t_s, a_a + (a_b - a_a) * t_s + j_a))
        dense_f.append(fpath[-1])
        s_pts = [_bear_surf_hit(fz, fa, extra=0.005)[0] for fz, fa in dense_f]
        g_pts = [_bear_surf_hit(fz, fa, extra=0.014)[0] for fz, fa in dense_f]
        n_f = len(dense_f)
        r_scar = [0.017 * (0.35 + 0.70 * math.sin(math.pi * i / float(max(1, n_f - 1)))) for i in range(n_f)]
        r_glow = [0.0078 * (0.30 + 0.72 * math.sin(math.pi * i / float(max(1, n_f - 1)))) for i in range(n_f)]
        loft_tube(bm_scar, s_pts, r_scar, segs=6)
        loft_tube(bm_glow, g_pts, r_glow, segs=6)

    bear_objs.append(_finish_solid("BearCorruptionScars", bm_scar, mat_scar, smooth=True))
    bear_objs.append(_finish_solid("BearCorruptionGlow", bm_glow, mat_violet, smooth=True))

    seat_objs_on_base(bear_objs, base_top_z, sink=0.005)
    all_objs = bear_objs + base_objs

    export_and_verify_mini(
        "enemy_mountain_bear",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=9600,
    )


# ===========================================================================
# 3. PYRENEAN SHEPHERD'S FLOCK (`npc_sheep_flock`) — 2 Woolly Ewes & Lamb
# ===========================================================================

def _build_woolly_sheep(
    prefix,
    origin_xy,
    yaw_deg,
    scale,
    z0,
    pose_mode,  # "alert" | "grazing" | "lamb"
    mat_wool,
    mat_face,
    mat_hoof,
    mat_eye,
    mat_leather=None,
    mat_brass=None,
    seed=1,
):
    """
    Build a charming, sculpted Pyrenean sheep (standing alert ewe, peacefully grazing ewe,
    or small fluffy lamb) with soft, pillowy cloud-sculpted cream-white fleece (ZERO harsh grey
    creases or smooth beige neck tubes!), dark charcoal face, floppy ears, slender dark cloven-hoofed
    legs, and optional leather strap + gleaming brass Pyrenean neck bell!
    """
    s = scale
    rot_m = rot_deg(0.0, 0.0, yaw_deg).to_3x3()
    org = Vector((origin_xy[0], origin_xy[1], z0))

    def _w(lx, ly, lz):
        return org + rot_m @ Vector((lx * s, ly * s, lz * s))

    def _d(dx, dy, dz):
        return (rot_m @ Vector((dx, dy, dz))).normalized()

    objs = []

    # --- 1. SOFT PILLOWY CLOUD-SCULPTED FLEECE TORSO (Smooth gentle wool waves -> clean miniature wash!) ---
    if pose_mode == "lamb":
        torso_st = [
            (-0.198, 0.362, 0.066, 0.070, 0.062),
            (-0.140, 0.368, 0.104, 0.104, 0.098),
            (-0.045, 0.372, 0.118, 0.114, 0.110),
            ( 0.055, 0.370, 0.116, 0.112, 0.106),
            ( 0.138, 0.364, 0.098, 0.096, 0.088),
            ( 0.190, 0.350, 0.054, 0.054, 0.048),
        ]
    else:
        torso_st = [
            (-0.222, 0.374, 0.076, 0.078, 0.070),
            (-0.160, 0.386, 0.118, 0.118, 0.110),
            (-0.070, 0.392, 0.134, 0.130, 0.124),
            ( 0.025, 0.390, 0.136, 0.130, 0.126),
            ( 0.115, 0.384, 0.126, 0.122, 0.114),
            ( 0.188, 0.370, 0.098, 0.096, 0.086),
            ( 0.228, 0.348, 0.048, 0.048, 0.042),
        ]

    bm_fl = bmesh.new()
    segs_u = 32
    dense_st = []
    for i in range(len(torso_st) - 1):
        a0, a1 = torso_st[i], torso_st[i + 1]
        for sub in range(4):
            f = sub / 4.0
            dense_st.append(tuple(a0[j] + (a1[j] - a0[j]) * f for j in range(5)))
    dense_st.append(torso_st[-1])

    f_rings = []
    for di, (ly, lz, rx, rzt, rzb) in enumerate(dense_st):
        t_len = di / float(max(1, len(dense_st) - 1))
        end_fade = math.sin(t_len * math.pi) ** 0.50
        ring = []
        for k in range(segs_u):
            a = 2.0 * math.pi * k / segs_u
            ca, sa = math.cos(a), math.sin(a)
            rz = rzt if sa >= 0.0 else rzb
            # Gentle convex-biased fluffy fleece texture (soft cream wool folds, ZERO dark concave dimple spots!)
            w1 = 0.0042 * math.sin(a * 5.0 + seed * 1.1) * math.sin(t_len * math.pi * 4.0 + seed * 0.4)
            w2 = 0.0026 * math.cos(a * 7.0 - t_len * math.pi * 5.0 + seed)
            wool_puff = (w1 + w2) * end_fade
            skirt_drape = 0.012 * max(0.0, -sa) * (abs(ca) ** 0.6) * end_fade
            px = ca * (rx + wool_puff + skirt_drape)
            pz = lz + sa * (rz + wool_puff)
            ring.append(bm_fl.verts.new(_w(px, ly, pz)))
        f_rings.append(ring)

    for ri in range(len(f_rings) - 1):
        ra, rb = f_rings[ri], f_rings[ri + 1]
        for k in range(segs_u):
            nk = (k + 1) % segs_u
            bm_fl.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_fl.faces.new(list(reversed(f_rings[0])))
    bm_fl.faces.new(f_rings[-1])
    torso_o = _finish_solid(f"{prefix}_FleeceTorso", bm_fl, mat_wool, smooth=True)
    solidify_and_apply(torso_o, 0.0, subsurf=1, smooth=True)
    objs.append(torso_o)

    # Cute short woolly drooping sheep tail blended cleanly onto the rump
    bm_tl = bmesh.new()
    tl_pts = [_w(0.0, 0.200, 0.388), _w(0.0, 0.236, 0.354), _w(0.0, 0.246, 0.300), _w(0.0, 0.242, 0.262)]
    loft_tube(bm_tl, tl_pts, [0.038 * s, 0.036 * s, 0.028 * s, 0.016 * s], segs=10)
    objs.append(_finish_solid(f"{prefix}_Tail", bm_tl, mat_wool, smooth=True))

    # --- 2. FLUFFY WOOLLY NECK + CHARCOAL OVINE HEAD + FLOPPY EARS + LOW CUTE WOOL POLL ---
    if pose_mode == "grazing":
        nk_pts = [
            _w(0.0, -0.155, 0.402),
            _w(0.0, -0.228, 0.338),
            _w(0.0, -0.282, 0.242),
            _w(0.0, -0.318, 0.150),
        ]
        nk_rads = [0.098 * s, 0.088 * s, 0.072 * s, 0.056 * s]
        head_base = _w(0.0, -0.326, 0.138)
        h_local_rot = rot_deg(54.0, 0.0, 4.0).to_3x3()
    elif pose_mode == "lamb":
        nk_pts = [
            _w(0.0, -0.135, 0.388),
            _w(0.0, -0.182, 0.450),
            _w(0.0, -0.215, 0.505),
        ]
        nk_rads = [0.082 * s, 0.070 * s, 0.056 * s]
        head_base = _w(0.0, -0.222, 0.514)
        h_local_rot = rot_deg(-6.0, 0.0, -10.0).to_3x3()
    else:  # "alert" standing ewe
        nk_pts = [
            _w(0.0, -0.162, 0.412),
            _w(0.0, -0.220, 0.474),
            _w(0.0, -0.262, 0.530),
        ]
        nk_rads = [0.102 * s, 0.088 * s, 0.068 * s]
        head_base = _w(0.0, -0.272, 0.540)
        h_local_rot = rot_deg(12.0, 0.0, -6.0).to_3x3()

    # Organic scalloped wool neck (soft fluffy contour waves — NO separate intersecting balls!)
    bm_nk = bmesh.new()
    nk_dense = []
    nk_r_dense = []
    for i in range(len(nk_pts) - 1):
        for sub in range(3):
            f = sub / 3.0
            nk_dense.append(nk_pts[i].lerp(nk_pts[i + 1], f))
            r_base = nk_rads[i] + (nk_rads[i + 1] - nk_rads[i]) * f
            puff = 1.0 + 0.08 * math.sin((i * 3 + sub) * 1.9 + seed)
            nk_r_dense.append(r_base * puff)
    nk_dense.append(nk_pts[-1])
    nk_r_dense.append(nk_rads[-1])
    _loft_anatomical_tube(
        bm_nk, nk_dense, nk_r_dense,
        [1.12] * len(nk_dense), [1.16] * len(nk_dense),
        segs=18, side_hint=_d(1, 0, 0),
    )
    nk_o = _finish_solid(f"{prefix}_WoolNeck", bm_nk, mat_wool, smooth=True)
    solidify_and_apply(nk_o, 0.0, subsurf=1, smooth=True)
    objs.append(nk_o)

    # Leather Collar + CLEARLY VISIBLE Hanging Gleaming Brass Pyrenean Sheep Bell (on Standing Alert Ewe!)
    if mat_leather is not None and mat_brass is not None and pose_mode == "alert":
        collar_p = nk_pts[1].lerp(nk_pts[2], 0.45)
        nk_dir = (nk_pts[2] - nk_pts[0]).normalized()
        c_rt = _d(1, 0, 0)
        c_up = nk_dir.cross(c_rt).normalized()
        if c_up.z < 0.0:
            c_up = -c_up
        bm_col = bmesh.new()
        c_ring = []
        for k in range(19):
            a = 2.0 * math.pi * (k % 18) / 18.0
            c_ring.append(collar_p + c_rt * (math.cos(a) * 0.092 * s) + c_up * (math.sin(a) * 0.095 * s))
        loft_tube(bm_col, c_ring, [0.0135 * s] * len(c_ring), segs=7, cap_start=False, cap_end=False)
        objs.append(_finish_solid(f"{prefix}_Collar", bm_col, mat_leather, smooth=True))

        bell_top = collar_p - c_up * (0.098 * s) + _d(0.0, -1.0, 0.0) * (0.014 * s)
        bell_bot = bell_top + Vector((0.0, 0.0, -0.078 * s))
        objs.append(add_sphere_part(
            f"{prefix}_BellLoop", bell_top + Vector((0.0, 0.0, 0.008 * s)), 0.014 * s, mat_brass, segs=8, rings=6,
        ))
        bm_bl = bmesh.new()
        _loft_anatomical_tube(
            bm_bl,
            [bell_top, bell_top.lerp(bell_bot, 0.30), bell_top.lerp(bell_bot, 0.85), bell_bot],
            [0.020 * s, 0.027 * s, 0.036 * s, 0.040 * s],
            [1.18, 1.20, 1.24, 1.26], [0.80, 0.82, 0.86, 0.88],
            segs=12, side_hint=c_rt,
        )
        objs.append(_finish_solid(f"{prefix}_BrassBell", bm_bl, mat_brass, smooth=True))
        objs.append(add_sphere_part(
            f"{prefix}_BellClapper", bell_bot + Vector((0.0, 0.0, -0.010 * s)), 0.012 * s, mat_hoof, segs=8, rings=6,
        ))

    # Dark Charcoal Ovine Head with Gently Arched Roman-Nose Profile!
    h_rot = rot_m @ h_local_rot

    def _hw(lx, ly, lz):
        return head_base + h_rot @ Vector((lx * s, ly * s, lz * s))

    bm_hd = bmesh.new()
    hd_st = [
        ( 0.040,  0.004, 0.054, 0.052, 0.044),
        (-0.016,  0.006, 0.058, 0.056, 0.048),
        (-0.072, -0.004, 0.045, 0.046, 0.040),
        (-0.122, -0.020, 0.036, 0.035, 0.031),
        (-0.152, -0.032, 0.026, 0.025, 0.022),
    ]
    h_rings = []
    segs_h = 16
    for hy, hz, rx, rzt, rzb in hd_st:
        ring = []
        for k in range(segs_h):
            a = 2.0 * math.pi * k / segs_h
            ca, sa = math.cos(a), math.sin(a)
            rz = rzt if sa >= 0.0 else rzb
            ring.append(bm_hd.verts.new(_hw(ca * rx, hy, hz + sa * rz)))
        h_rings.append(ring)
    for ri in range(len(h_rings) - 1):
        ra, rb = h_rings[ri], h_rings[ri + 1]
        for k in range(segs_h):
            nk = (k + 1) % segs_h
            bm_hd.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_hd.faces.new(list(reversed(h_rings[0])))
    bm_hd.faces.new(h_rings[-1])
    head_o = _finish_solid(f"{prefix}_Head", bm_hd, mat_face, smooth=True)
    solidify_and_apply(head_o, 0.0, subsurf=1, smooth=True)
    objs.append(head_o)

    # Soft low-profile fluffy wool forehead cap tucked naturally between the ears (NOT a tall vertical egg!)
    objs.append(add_sphere_part(
        f"{prefix}_WoolPoll", _hw(0.0, 0.006, 0.046), 0.046 * s, mat_wool,
        segs=12, rings=8, scale_vec=(1.15, 1.05, 0.56), rot_mat=h_rot,
    ))

    # Gentle dark glossy eyes + soft floppy ovine ears!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        objs.append(add_sphere_part(
            f"{prefix}_Eye_{lbl}", _hw(sgn * 0.047, -0.036, 0.012), 0.0125 * s, mat_eye,
            segs=8, rings=6, scale_vec=(0.75, 1.05, 0.86), rot_mat=h_rot,
        ))
        bm_e = bmesh.new()
        e_pts = [
            _hw(sgn * 0.046,  0.008,  0.020),
            _hw(sgn * 0.088, -0.002,  0.006),
            _hw(sgn * 0.124, -0.014, -0.018),
            _hw(sgn * 0.144, -0.022, -0.038),
        ]
        loft_tube(
            bm_e, e_pts,
            [0.022 * s, 0.026 * s, 0.021 * s, 0.008 * s],
            segs=8, aspect_x=0.45, aspect_y=1.35, up_hint=(h_rot @ Vector((0, 1, 0.3))),
        )
        ear_o = _finish_solid(f"{prefix}_Ear_{lbl}", bm_e, mat_face, smooth=True)
        solidify_and_apply(ear_o, 0.0, subsurf=1, smooth=True)
        objs.append(ear_o)

    # --- 3. FOUR SLENDER SEAMLESS DARK SHEEP LEGS WITH SOFT WOOLLY UPPER CUFFS & CLOVEN HOOVES ---
    if pose_mode == "grazing":
        leg_defs = [
            ("FL",  0.068, -0.140, -0.150,  0.065),
            ("FR", -0.068, -0.112, -0.118, -0.066),
            ("BL",  0.068,  0.135,  0.148,  0.066),
            ("BR", -0.068,  0.115,  0.122, -0.066),
        ]
    elif pose_mode == "lamb":
        leg_defs = [
            ("FL",  0.056, -0.120, -0.136,  0.054),
            ("FR", -0.056, -0.102, -0.108, -0.054),
            ("BL",  0.056,  0.110,  0.126,  0.054),
            ("BR", -0.056,  0.096,  0.102, -0.054),
        ]
    else:
        leg_defs = [
            ("FL",  0.068, -0.134, -0.144,  0.066),
            ("FR", -0.068, -0.118, -0.124, -0.066),
            ("BL",  0.068,  0.132,  0.142,  0.066),
            ("BR", -0.068,  0.114,  0.120, -0.066),
        ]

    fwd_w = _d(0.0, -1.0, 0.0)
    side_w = _d(1.0, 0.0, 0.0)
    for lbl, hx, hy, fy, fx in leg_defs:
        is_hind = lbl.startswith("B")
        # Fluffy wool upper-leg puff blending cleanly out of the fleece belly (same mat_wool!)
        bm_cf = bmesh.new()
        cf_pts = [_w(hx * 0.72, hy, 0.355), _w(hx * 0.94, hy * 0.96 + fy * 0.04, 0.285), _w(fx, hy * 0.72 + fy * 0.28, 0.232)]
        loft_tube(bm_cf, cf_pts, [0.054 * s, 0.044 * s, 0.026 * s], segs=10)
        objs.append(_finish_solid(f"{prefix}_WoolCuff_{lbl}", bm_cf, mat_wool, smooth=True))

        if is_hind:
            l_pts = [
                _w(hx * 0.88, hy, 0.300),
                _w(fx, hy * 0.85 + fy * 0.15 - 0.014, 0.218),
                _w(fx, fy + 0.026, 0.138),
                _w(fx, fy + 0.010, 0.072),
                _w(fx, fy, 0.028),
            ]
        else:
            l_pts = [
                _w(hx * 0.88, hy, 0.300),
                _w(fx, hy * 0.65 + fy * 0.35, 0.214),
                _w(fx, fy + 0.008, 0.134),
                _w(fx, fy + 0.004, 0.070),
                _w(fx, fy, 0.028),
            ]
        objs.extend(_build_cloven_leg(
            f"{prefix}_Leg_{lbl}",
            pts=l_pts,
            rads=[0.030 * s, 0.023 * s, 0.0185 * s, 0.0165 * s, 0.0155 * s],
            ax_scales=[0.90, 0.92, 0.94, 0.96, 1.00],
            ay_scales=[1.16, 1.12, 1.08, 1.04, 1.02],
            mat_leg=mat_face, mat_hoof=mat_hoof, z0=z0,
            hoof_fwd=fwd_w, hoof_scale=0.66 * s, with_dewclaws=False, side_hint=side_w, subsurf=1,
        ))

    return objs


def build_npc_sheep_flock():
    clear_scene()
    base_objs, base_top_z = build_fantasy_base("SheepFlock", radius=0.50, height=0.090, style="stone_turf", seed=83)
    z0 = base_top_z - 0.003

    # Warm pastoral Pyrenean village sheep palette
    mat_wool_a     = make_pbr_mat("SheepWoolA",      "#e3dccb", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_wool_b     = make_pbr_mat("SheepWoolB",      "#d6ceb9", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_wool_lamb  = make_pbr_mat("LambWool",        "#ece6d7", metallic=0.00, roughness=0.90, coat=0.0, specular=0.12, mobile_mat_type=0)
    mat_face       = make_pbr_mat("SheepCharcoal",   "#2f2b29", metallic=0.00, roughness=0.84, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_hoof       = make_pbr_mat("SheepHoof",       "#1a1817", metallic=0.02, roughness=0.48, coat=0.04, mobile_mat_type=0)
    mat_eye        = make_pbr_mat("SheepEye",        "#111010", metallic=0.00, roughness=0.22, coat=0.20, mobile_mat_type=0)
    mat_leather    = make_pbr_mat("SheepCollar",     "#5c3b24", metallic=0.02, roughness=0.80, coat=0.0, specular=0.16, mobile_mat_type=0)
    mat_brass      = make_pbr_mat("SheepBrassBell",  "#d6a844", metallic=0.88, roughness=0.30, coat=0.06, mobile_mat_type=1)
    mat_meadow_a   = make_pbr_mat("MeadowGrassA",    "#4a642e", metallic=0.00, roughness=0.84, coat=0.0, specular=0.14, mobile_mat_type=0)
    mat_meadow_b   = make_pbr_mat("MeadowGrassB",    "#687c38", metallic=0.00, roughness=0.84, coat=0.0, specular=0.14, mobile_mat_type=0)

    flock_objs = []

    # 1. Standing Alert Ewe (Hero sheep: left-center, angled slightly INWARD so head & brass bell shine in EVERY panel!)
    flock_objs.extend(_build_woolly_sheep(
        "AlertEwe",
        origin_xy=(-0.145, 0.080),
        yaw_deg=12.0,
        scale=0.94,
        z0=z0,
        pose_mode="alert",
        mat_wool=mat_wool_a,
        mat_face=mat_face,
        mat_hoof=mat_hoof,
        mat_eye=mat_eye,
        mat_leather=mat_leather,
        mat_brass=mat_brass,
        seed=11,
    ))

    # 2. Peaceful Grazing Ewe (Right-center, angled slightly inward-front, dipping nose cleanly onto lush grass tuft!)
    flock_objs.extend(_build_woolly_sheep(
        "GrazingEwe",
        origin_xy=(0.165, 0.095),
        yaw_deg=-10.0,
        scale=0.91,
        z0=z0,
        pose_mode="grazing",
        mat_wool=mat_wool_b,
        mat_face=mat_face,
        mat_hoof=mat_hoof,
        mat_eye=mat_eye,
        seed=23,
    ))

    # 3. Small Fluffy Lamb (Nestled affectionately right beside the alert ewe in front-center-left!)
    flock_objs.extend(_build_woolly_sheep(
        "FluffyLamb",
        origin_xy=(-0.065, -0.205),
        yaw_deg=24.0,
        scale=0.56,
        z0=z0,
        pose_mode="lamb",
        mat_wool=mat_wool_lamb,
        mat_face=mat_face,
        mat_hoof=mat_hoof,
        mat_eye=mat_eye,
        seed=37,
    ))

    seat_objs_on_base(flock_objs, base_top_z, sink=0.004)

    # Lush sculpted meadow grass tuft right beneath Grazing Ewe's lowered nose + 2 extra meadow tufts!
    tuft_objs = []
    g_rot = rot_deg(0.0, 0.0, -10.0).to_3x3()
    graze_pt = Vector((0.165, 0.095, 0.0)) + g_rot @ Vector((0.0, -0.390 * 0.91, 0.0))
    tuft_objs.extend(_add_grass_tuft(
        "GrazingGrassTuft", graze_pt, base_top_z - 0.002,
        mat_meadow_a, mat_meadow_b, radius=0.078, height=0.075, blades=22, seed=831,
    ))
    tuft_objs.extend(_add_grass_tuft(
        "MeadowTuft_L", Vector((-0.27, -0.20, 0.0)), base_top_z - 0.002,
        mat_meadow_a, mat_meadow_b, radius=0.055, height=0.052, blades=14, seed=832,
    ))
    tuft_objs.extend(_add_grass_tuft(
        "MeadowTuft_Back", Vector((0.02, 0.31, 0.0)), base_top_z - 0.002,
        mat_meadow_a, mat_meadow_b, radius=0.058, height=0.056, blades=14, seed=833,
    ))

    all_objs = flock_objs + tuft_objs + base_objs

    export_and_verify_mini(
        "npc_sheep_flock",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=9600,
    )


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

BUILDERS = {
    "enemy_wild_boar":      build_enemy_wild_boar,
    "enemy_mountain_bear":  build_enemy_mountain_bear,
    "npc_sheep_flock":      build_npc_sheep_flock,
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
