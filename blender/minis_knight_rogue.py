"""
MONTAILLOU TABLETOP RPG — Sculpted Medieval Miniatures (Round 2 Studio-Collectible Edition, Blender 5.2.1):
  1. fantasy_knight  (Oathsworn Knight — Dark weathered gunmetal 14th-century steel plate with brass
                      rivets, sharpened visored helmet + bevor seam, smooth quartered crimson/ochre
                      surcoat, frayed battle-tattered hanging tabard with brass trim, diagonal leather
                      sword-baldric & scabbard on R hip, studded battered kite shield with diagonal
                      cross-bevels on R arm, wire-wrapped fuller longsword raised heroically in L hand)
  2. fantasy_rogue   (Border Rogue / Smuggler — Low combat crouch, layered swept dark medieval hair,
                      slim taut folded charcoal face-mask & draped neck cowl, quilted/stitched dark-slate
                      leather shoulder guards, 4 brass chest placket buckles, 3 throwing-knife hilts tucked
                      into diagonal chest baldric, wrapped leather forearm bindings, multi-strand twisted
                      coiled hemp rope on L hip, twin curved fuller-bevel daggers with S-curved brass guards)
"""

import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fantasy_shared import (
    AUDIT_DIR,
    FS_EARS,
    FS_EYELIDS,
    FS_HAND_L_ALL,
    FS_HAND_R_ALL,
    FS_HEAD_ALL,
    FS_LIPS,
    MOBILE_DIR,
    MODELS_DIR,
    StudioHero,
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    apply_modifiers,
    build_fantasy_base,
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
# Shared Medieval Armor & Weapon Geometry Helpers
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


def _build_medieval_knee_poleyn(name, center, scale_xyz, mat, mat_rivet, side_sgn=1.0):
    """Sculpted 14th-century pointed steel knee poleyn with outer fan wing & brass rivets."""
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

    # Crisp brass center boss on lateral fan wing + top & bottom knee edge rivets!
    objs.append(add_sphere_part(
        f"{name}_WingRivet",
        center + Vector((side_sgn * sx * 1.14, sy * 0.04, 0.0)),
        sx * 0.14, mat_rivet, segs=8, rings=6,
    ))
    for r_i, rz_m in enumerate((-0.72, 0.72)):
        objs.append(add_sphere_part(
            f"{name}_EdgeRivet_{r_i}",
            center + Vector((0.0, -sy * 0.42, sz * rz_m)),
            sx * 0.11, mat_rivet, segs=8, rings=6,
        ))
    return objs


def _build_curved_pauldron(name, sh_pos, side_sgn, hs, mat_main, mat_dark, mat_rivet):
    """Build a 3-lame overlapping 14th-century gunmetal steel pauldron with rolled rims & brass edge rivets."""
    objs = []
    lame_specs = [
        ( 0.044 * hs, 0.036 * hs, 0.112 * hs, 0.108 * hs, 0.096 * hs, -112, 112, 18.0, mat_main),
        (-0.018 * hs, 0.056 * hs, 0.104 * hs, 0.099 * hs, 0.068 * hs, -104, 104, 24.0, mat_dark),
        (-0.068 * hs, 0.070 * hs, 0.095 * hs, 0.091 * hs, 0.056 * hs, -96,   96, 28.0, mat_main),
    ]
    for li, (z_off, x_out, rx, ry, rz, a0, a1, tilt_deg, lmat) in enumerate(lame_specs):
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

        # 5 crisp brass edge rivets spaced cleanly along each pauldron lame!
        for r_ang in (-82.0, -42.0, 0.0, 42.0, 82.0):
            phi_r = math.radians(82.0 if li == 0 else 84.0)
            theta_r = math.radians(r_ang)
            lx = side_sgn * (math.sin(phi_r) * math.cos(theta_r) * rx * 1.14)
            ly = math.sin(phi_r) * math.sin(theta_r) * ry * 1.14
            lz = math.cos(phi_r) * rz
            rp = origin + tilt_m @ Vector((lx, ly, lz))
            objs.append(add_sphere_part(f"{name}_Rivet_{li}_{int(r_ang)}", rp, 0.0082 * hs, mat_rivet, segs=8, rings=6))
    return objs


def _build_knight_helmet(hb, hs, mat_steel, mat_dark, mat_bright, mat_slit, mat_rivet):
    """Sculpt a sharpened 14th-century armet/bascinet knight helmet with vaulted dome, central keel comb,
    crisp angled brow visor ridge, recessed eye slit, vertical breather slits & neck bevor seam!"""
    objs = []
    hc = hb["center"]
    rx = hb["width"] * 0.655
    ry = hb["depth"] * 0.680
    rz = hb["height"] * 0.635

    # 1. Rounded Vaulted Dome + Flared Neck Guard
    bm_d = bmesh.new()
    u_s, v_s = 28, 16
    rings = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        phi = math.radians(8.0 + 132.0 * tv)
        sp, cp = math.sin(phi), math.cos(phi)
        rad_prof = sp if phi <= math.pi * 0.5 else (1.0 - 0.14 * ((phi - math.pi * 0.5) / (math.pi * 0.5)) ** 1.3)
        row = []
        for iu in range(u_s):
            ang = 2.0 * math.pi * iu / u_s
            ca, sa = math.cos(ang), math.sin(ang)
            keel = 0.016 * hs * (max(0.0, 1.0 - abs(ca) * 1.8) ** 2) * max(0.0, cp)
            back_flare = 0.028 * hs * max(0.0, sa) * (max(0.0, tv - 0.58) / 0.42) ** 1.5
            front_prow = -0.022 * hs * max(0.0, -sa) * math.exp(-((tv - 0.65) / 0.22) ** 2)
            px = hc.x + ca * rx * rad_prof
            py = hc.y + sa * ry * rad_prof + back_flare + front_prow
            pz = hc.z + 0.010 * hs + cp * rz + keel
            row.append(bm_d.verts.new(Vector((px, py, pz))))
        rings.append(row)

    top_tip = bm_d.verts.new(Vector((hc.x, hc.y, hc.z + 0.010 * hs + rz + 0.019 * hs)))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_d.faces.new((top_tip, rings[0][niu], rings[0][iu]))
    for iv in range(v_s):
        ra, rb = rings[iv], rings[iv + 1]
        for iu in range(u_s):
            niu = (iu + 1) % u_s
            bm_d.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    bot_c = bm_d.verts.new(Vector((hc.x, hc.y + 0.01 * hs, hc.z - rz * 0.68)))
    for iu in range(u_s):
        niu = (iu + 1) % u_s
        bm_d.faces.new((rings[-1][iu], rings[-1][niu], bot_c))
    objs.append(_finish_solid("KnightHelmDome", bm_d, mat_steel, smooth=True))

    # 2. Central Forged Crest / Comb Ridge curving smoothly over the dome
    bm_c = bmesh.new()
    n_c = 18
    c_rings = []
    for i in range(n_c + 1):
        t = i / float(n_c)
        ang = math.radians(-64.0 + 160.0 * t)
        sa, ca = math.sin(ang), math.cos(ang)
        h_ridge = (0.025 * hs) * (0.35 + 0.65 * math.sin(t * math.pi))
        w_base = 0.012 * hs
        w_top = 0.0038 * hs
        by = hc.y + sa * (ry * 0.99)
        bz = hc.z + 0.010 * hs + ca * (rz + 0.015 * hs * max(0.0, ca))
        out_n = Vector((0.0, sa, ca)).normalized()
        p_bl = Vector((hc.x - w_base, by, bz)) - out_n * (0.006 * hs)
        p_br = Vector((hc.x + w_base, by, bz)) - out_n * (0.006 * hs)
        p_tr = Vector((hc.x + w_top,  by, bz)) + out_n * h_ridge
        p_tl = Vector((hc.x - w_top,  by, bz)) + out_n * h_ridge
        c_rings.append([bm_c.verts.new(p) for p in (p_bl, p_br, p_tr, p_tl)])
    for i in range(n_c):
        ra, rb = c_rings[i], c_rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_c.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_c.faces.new(list(reversed(c_rings[0])))
    bm_c.faces.new(c_rings[-1])
    objs.append(_finish_solid("KnightHelmCrest", bm_c, mat_bright, smooth=False))

    # 3. Sharper Angled Visor Brow Peak + Dark Eye Slit + Pointed Breath Guard + Neck Bevor Collar Seam!
    eye_z = hb["eye_z"] + 0.003 * hs
    u_v = 12

    # 3a. Sharper Angled Visor Brow Ridge (crisp central Gothic peak + brass brow rivets!)
    bm_br = bmesh.new()
    row_top, row_mid, row_bot = [], [], []
    for iu in range(u_v + 1):
        tu = (iu / float(u_v)) * 2.0 - 1.0
        ang = tu * math.radians(80.0)
        ca, sa = math.cos(ang), math.sin(ang)
        prow = (1.0 - abs(tu)) * 0.028 * hs
        px = hc.x + sa * (rx * 1.03)
        py = hc.y - ca * (ry * 1.04) - prow
        row_top.append(bm_br.verts.new(Vector((px, py + 0.012 * hs, eye_z + 0.036 * hs - abs(tu) * 0.014 * hs))))
        row_mid.append(bm_br.verts.new(Vector((px, py - 0.009 * hs, eye_z + 0.018 * hs - abs(tu) * 0.007 * hs))))
        row_bot.append(bm_br.verts.new(Vector((px, py - 0.004 * hs, eye_z + 0.006 * hs - abs(tu) * 0.004 * hs))))
    for iu in range(u_v):
        bm_br.faces.new((row_top[iu], row_top[iu + 1], row_mid[iu + 1], row_mid[iu]))
        bm_br.faces.new((row_mid[iu], row_mid[iu + 1], row_bot[iu + 1], row_bot[iu]))
    brow_o = make_bmesh_obj("KnightHelmBrow", bm_br, mat_bright, smooth=False)
    solidify_and_apply(brow_o, 0.011 * hs, offset=-1.0, smooth=False)
    objs.append(brow_o)

    # Small brass rivets flanking brow band
    for sgn in (-1.0, 1.0):
        for tu_r in (0.34, 0.68):
            ang_r = sgn * tu_r * math.radians(78.0)
            ca, sa = math.cos(ang_r), math.sin(ang_r)
            prow_r = (1.0 - tu_r) * 0.028 * hs
            objs.append(add_sphere_part(
                f"KnightHelmBrowRivet_{int(sgn)}_{int(tu_r*10)}",
                Vector((hc.x + sa * (rx * 1.055), hc.y - ca * (ry * 1.06) - prow_r - 0.006 * hs, eye_z + 0.021 * hs - tu_r * 0.008 * hs)),
                0.0055 * hs, mat_rivet, segs=7, rings=5,
            ))

    # 3b. Dark Recessed Horizontal Eye-Slit Strip
    bm_es = bmesh.new()
    es_top, es_bot = [], []
    for iu in range(u_v + 1):
        tu = (iu / float(u_v)) * 2.0 - 1.0
        ang = tu * math.radians(66.0)
        ca, sa = math.cos(ang), math.sin(ang)
        prow = (1.0 - abs(tu)) * 0.018 * hs
        px = hc.x + sa * (rx * 1.00)
        py = hc.y - ca * (ry * 1.01) - prow
        es_top.append(bm_es.verts.new(Vector((px, py, eye_z + 0.010 * hs))))
        es_bot.append(bm_es.verts.new(Vector((px, py, eye_z - 0.008 * hs))))
    for iu in range(u_v):
        bm_es.faces.new((es_top[iu], es_top[iu + 1], es_bot[iu + 1], es_bot[iu]))
    es_o = make_bmesh_obj("KnightHelmEyeSlit", bm_es, mat_slit, smooth=False)
    solidify_and_apply(es_o, 0.008 * hs, offset=-1.0, smooth=False)
    objs.append(es_o)

    # 3c. Lower Pointed Visor Breath-Guard + Chin Bevor
    bm_lv = bmesh.new()
    v_rows = []
    z_levels = [
        (eye_z - 0.006 * hs, 1.04, 0.028 * hs),
        (eye_z - 0.044 * hs, 1.02, 0.036 * hs),
        (eye_z - 0.088 * hs, 0.92, 0.022 * hs),
        (eye_z - 0.118 * hs, 0.78, 0.006 * hs),
    ]
    for zl, rmul, prow_m in z_levels:
        row = []
        for iu in range(u_v + 1):
            tu = (iu / float(u_v)) * 2.0 - 1.0
            ang = tu * math.radians(76.0)
            ca, sa = math.cos(ang), math.sin(ang)
            prow = (1.0 - abs(tu)) * prow_m
            px = hc.x + sa * (rx * rmul)
            py = hc.y - ca * (ry * rmul) - prow
            row.append(bm_lv.verts.new(Vector((px, py, zl))))
        v_rows.append(row)
    for ir in range(len(v_rows) - 1):
        for iu in range(u_v):
            bm_lv.faces.new((v_rows[ir][iu], v_rows[ir][iu + 1], v_rows[ir + 1][iu + 1], v_rows[ir + 1][iu]))
    lv_o = make_bmesh_obj("KnightHelmVisorLow", bm_lv, mat_steel, smooth=False)
    solidify_and_apply(lv_o, 0.012 * hs, offset=-1.0, smooth=False)
    objs.append(lv_o)

    # 3d. Neck Bevor Collar Seam Band wrapping cleanly around the lower helmet/chin rim!
    bm_bv = bmesh.new()
    bv_pts = []
    bv_rads = []
    for k in range(25):
        ang = 2.0 * math.pi * (k % 24) / 24.0
        ca, sa = math.cos(ang), math.sin(ang)
        bv_pts.append(Vector((
            hc.x + ca * (rx * 0.94),
            hc.y + sa * (ry * 0.96) + (0.016 * hs * max(0.0, sa)) - (0.014 * hs * max(0.0, -sa)),
            eye_z - 0.098 * hs - 0.014 * hs * max(0.0, -sa),
        )))
        bv_rads.append(0.010 * hs)
    loft_tube(bm_bv, bv_pts, bv_rads, segs=8, cap_start=False, cap_end=False, up_hint=Vector((0, 0, 1)))
    objs.append(make_bmesh_obj("KnightHelmBevorRim", bm_bv, mat_dark, smooth=True))

    # 3e. Crisp Vertical Breathing Slits on both cheeks of lower visor
    for sgn in (-1.0, 1.0):
        for bi, tu in enumerate((0.20, 0.39, 0.58)):
            ang = sgn * tu * math.radians(72.0)
            ca, sa = math.cos(ang), math.sin(ang)
            prow = (1.0 - tu) * 0.034 * hs
            sx = hc.x + sa * (rx * 1.035)
            sy = hc.y - ca * (ry * 1.035) - prow - 0.002 * hs
            sz = eye_z - 0.048 * hs
            objs.append(add_faceted_box(
                f"KnightHelmBreath_{int(sgn)}_{bi}",
                Vector((sx, sy, sz)),
                (0.006 * hs, 0.009 * hs, 0.036 * hs),
                rot_deg(12.0, 0.0, -math.degrees(ang)),
                mat_slit,
                bevel=0.001,
            ))

    # 3f. Side Visor Pivot Bosses + Brass Rivet Studs
    for sgn in (-1.0, 1.0):
        objs.append(add_faceted_cylinder(
            f"KnightHelmPivot_{int(sgn)}",
            Vector((hc.x + sgn * (rx * 1.03), hc.y - ry * 0.06, eye_z - 0.012 * hs)),
            0.015 * hs, 0.013 * hs, 0.016 * hs,
            rot_deg(0, 90, 0), mat_dark, segs=10, bevel=0.002, smooth=True,
        ))
        objs.append(add_sphere_part(
            f"KnightHelmPivotStud_{int(sgn)}",
            Vector((hc.x + sgn * (rx * 1.09), hc.y - ry * 0.06, eye_z - 0.012 * hs)),
            0.0075 * hs, mat_rivet, segs=8, rings=6,
        ))
    return objs


def _build_kite_shield(ff, hs, mat_red, mat_gold, mat_steel, mat_dark, mat_bright, mat_leather, mat_brass):
    """Build a battered curved 14th-century medieval kite shield with forged steel perimeter rim,
    raised rim studs, diagonal cross-plate bevels, ochre heraldry, central steel boss & leather straps!"""
    out_n = ff["out_normal"].normalized()
    f_axis = ff["axis"].normalized()
    sh_y = -f_axis
    sh_x_raw = sh_y.cross(out_n).normalized()
    rot_fwd = Matrix.Rotation(math.radians(-26.0), 3, sh_y)
    sh_z = (rot_fwd @ out_n).normalized()
    sh_x = sh_y.cross(sh_z).normalized()
    sh_rot = Matrix((sh_x, sh_y, sh_z)).transposed()

    sh_pos = ff["center"] + out_n * (ff["max_out"] + 0.028 * hs) + sh_z * (0.010 * hs)

    w_half = 0.235 * hs
    y_top = 0.255 * hs
    y_bot = -0.395 * hs
    curve_r = 0.46 * hs
    sh_thick = 0.016 * hs

    def _kite_half_width(ty):
        if ty < 0.06:
            return w_half * (0.96 + 0.04 * (ty / 0.06))
        elif ty < 0.30:
            return w_half
        else:
            u = (ty - 0.30) / 0.70
            return w_half * max(0.025, (1.0 - u ** 1.55))

    def _sh_pt(lx, ly, lz_extra=0.0):
        curve_drop = -(lx * lx) / (2.0 * curve_r)
        v_bulge = 0.012 * hs * max(0.0, 1.0 - ((ly - 0.02 * hs) / (0.36 * hs)) ** 2)
        return sh_pos + sh_rot @ Vector((lx, ly, curve_drop + v_bulge + lz_extra))

    objs = []
    n_u = 10
    n_v = 12

    # 1. Main Battered Crimson Shield Body
    bm_body = bmesh.new()
    f_grid, b_grid = [], []
    for iv in range(n_v + 1):
        ty = iv / float(n_v)
        ly_base = y_top + (y_bot - y_top) * ty
        hw = _kite_half_width(ty)
        frow, brow = [], []
        for iu in range(n_u + 1):
            tu = (iu / float(n_u)) * 2.0 - 1.0
            lx = tu * hw
            top_arch = 0.018 * hs * (1.0 - tu * tu) * max(0.0, 1.0 - ty * 3.0)
            ly = ly_base + top_arch
            frow.append(bm_body.verts.new(_sh_pt(lx, ly, sh_thick)))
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
    objs.append(_finish_solid("KnightShieldBody", bm_body, mat_red, smooth=True))

    # 2. Worn Steel Perimeter Rim Border + Forged Steel Rim Studs!
    border_pts = []
    for iu in range(n_u + 1):
        tu = (iu / float(n_u)) * 2.0 - 1.0
        border_pts.append((tu * _kite_half_width(0.0), y_top + 0.018 * hs * (1.0 - tu * tu)))
    for iv in range(1, n_v + 1):
        ty = iv / float(n_v)
        border_pts.append((_kite_half_width(ty), y_top + (y_bot - y_top) * ty))
    for iv in range(n_v - 1, 0, -1):
        ty = iv / float(n_v)
        border_pts.append((-_kite_half_width(ty), y_top + (y_bot - y_top) * ty))

    bm_rim = bmesh.new()
    rim_w = 0.020 * hs
    rim_t = 0.011 * hs
    m_b = len(border_pts)
    r_loops = []
    for i in range(m_b):
        lx, ly = border_pts[i]
        in_v = Vector((-lx, 0.02 * hs - ly))
        if in_v.length > 1e-5:
            in_v.normalize()
        lx_o = lx - in_v.x * (0.004 * hs)
        ly_o = ly - in_v.y * (0.004 * hs)
        lx_i = lx + in_v.x * rim_w
        ly_i = ly + in_v.y * rim_w
        r_loops.append([
            bm_rim.verts.new(_sh_pt(lx_o, ly_o, -0.003 * hs)),
            bm_rim.verts.new(_sh_pt(lx_o, ly_o, sh_thick + rim_t)),
            bm_rim.verts.new(_sh_pt(lx_i, ly_i, sh_thick + rim_t)),
            bm_rim.verts.new(_sh_pt(lx_i, ly_i, -0.003 * hs)),
        ])
    for i in range(m_b):
        ra, rb = r_loops[i], r_loops[(i + 1) % m_b]
        for k in range(4):
            nk = (k + 1) % 4
            bm_rim.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    objs.append(_finish_solid("KnightShieldRim", bm_rim, mat_steel, smooth=False))

    # Perimeter steel shield-rim studs (16 forged studs spaced cleanly around the rim!)
    bm_studs = bmesh.new()
    for i in range(0, m_b, 2):
        lx, ly = border_pts[i]
        in_v = Vector((-lx, 0.02 * hs - ly))
        if in_v.length > 1e-5:
            in_v.normalize()
        sp = _sh_pt(lx + in_v.x * (rim_w * 0.48), ly + in_v.y * (rim_w * 0.48), sh_thick + rim_t + 0.002 * hs)
        ret = bmesh.ops.create_uvsphere(bm_studs, u_segments=7, v_segments=5, radius=0.0072 * hs)
        bmesh.ops.transform(bm_studs, matrix=Matrix.Translation(sp), verts=ret["verts"])
    objs.append(make_bmesh_obj("KnightShieldRimStuds", bm_studs, mat_bright, smooth=True))

    # 3. Weathered Ochre Heraldic Cross + Diagonal Forged Steel Cross-Plate Bevel Straps + Central Boss!
    bm_her = bmesh.new()
    v_w = 0.029 * hs
    h_loops = []
    for iv in range(1, n_v):
        ty = iv / float(n_v)
        ly = y_top + (y_bot - y_top) * ty
        hw = min(v_w, _kite_half_width(ty) * 0.68)
        h_loops.append([
            bm_her.verts.new(_sh_pt(-hw, ly, sh_thick - 0.001 * hs)),
            bm_her.verts.new(_sh_pt( hw, ly, sh_thick - 0.001 * hs)),
            bm_her.verts.new(_sh_pt( hw, ly, sh_thick + 0.0045 * hs)),
            bm_her.verts.new(_sh_pt(-hw, ly, sh_thick + 0.0045 * hs)),
        ])
    for i in range(len(h_loops) - 1):
        ra, rb = h_loops[i], h_loops[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_her.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_her.faces.new(list(reversed(h_loops[0])))
    bm_her.faces.new(h_loops[-1])

    hy = 0.048 * hs
    hw_bar = _kite_half_width(0.32) - rim_w * 0.9
    bar_loops = []
    for iu in range(7):
        tu = (iu / 6.0) * 2.0 - 1.0
        lx = tu * hw_bar
        bar_loops.append([
            bm_her.verts.new(_sh_pt(lx, hy - 0.024 * hs, sh_thick - 0.001 * hs)),
            bm_her.verts.new(_sh_pt(lx, hy + 0.024 * hs, sh_thick - 0.001 * hs)),
            bm_her.verts.new(_sh_pt(lx, hy + 0.024 * hs, sh_thick + 0.0045 * hs)),
            bm_her.verts.new(_sh_pt(lx, hy - 0.024 * hs, sh_thick + 0.0045 * hs)),
        ])
    for i in range(len(bar_loops) - 1):
        ra, rb = bar_loops[i], bar_loops[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_her.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_her.faces.new(list(reversed(bar_loops[0])))
    bm_her.faces.new(bar_loops[-1])
    objs.append(_finish_solid("KnightShieldHeraldry", bm_her, mat_gold, smooth=False))

    # Diagonal forged steel cross-plate reinforcing ribs radiating from the boss to upper/lower corners!
    bm_diag = bmesh.new()
    diag_arms = [
        ((0.0, hy), (-w_half * 0.82, y_top - 0.022 * hs)),
        ((0.0, hy), ( w_half * 0.82, y_top - 0.022 * hs)),
        ((0.0, hy), (-w_half * 0.56, y_bot + 0.210 * hs)),
        ((0.0, hy), ( w_half * 0.56, y_bot + 0.210 * hs)),
    ]
    for (x0, y0), (x1, y1) in diag_arms:
        d2 = Vector((x1 - x0, y1 - y0))
        perp = Vector((-d2.y, d2.x)).normalized()
        rw = 0.0095 * hs
        d_loops = []
        for s in range(6):
            ts = s / 5.0
            cx = x0 + (x1 - x0) * ts
            cy = y0 + (y1 - y0) * ts
            d_loops.append([
                bm_diag.verts.new(_sh_pt(cx - perp.x * rw, cy - perp.y * rw, sh_thick + 0.001 * hs)),
                bm_diag.verts.new(_sh_pt(cx + perp.x * rw, cy + perp.y * rw, sh_thick + 0.001 * hs)),
                bm_diag.verts.new(_sh_pt(cx + perp.x * (rw * 0.45), cy + perp.y * (rw * 0.45), sh_thick + 0.0095 * hs)),
                bm_diag.verts.new(_sh_pt(cx - perp.x * (rw * 0.45), cy - perp.y * (rw * 0.45), sh_thick + 0.0095 * hs)),
            ])
        for i in range(len(d_loops) - 1):
            ra, rb = d_loops[i], d_loops[i + 1]
            for k in range(4):
                nk = (k + 1) % 4
                bm_diag.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm_diag.faces.new(list(reversed(d_loops[0])))
        bm_diag.faces.new(d_loops[-1])
    objs.append(_finish_solid("KnightShieldCrossBevels", bm_diag, mat_dark, smooth=False))

    # Central Faceted Steel Shield Boss + Brass Collar Ring
    boss_p = _sh_pt(0.0, hy, sh_thick + 0.006 * hs)
    objs.append(add_sphere_part(
        "KnightShieldBoss",
        boss_p,
        0.048 * hs,
        mat_bright,
        segs=12,
        rings=8,
        scale_vec=(1.0, 1.0, 0.58),
        rot_mat=sh_rot,
    ))
    objs.append(add_faceted_cylinder(
        "KnightShieldBossRing",
        boss_p - sh_z * (0.002 * hs),
        0.059 * hs, 0.056 * hs, 0.011 * hs,
        sh_rot, mat_brass, segs=12, bevel=0.002, smooth=False,
    ))

    # 4. TWO Sculpted Brown Leather Interior Forearm Straps wrapping cleanly around the right forearm!
    arm_r = max(0.046 * hs, ff["max_out"] * 0.86)
    for si, along_off in enumerate((-0.068 * hs, 0.064 * hs)):
        bm_st = bmesh.new()
        strap_w = 0.026 * hs
        strap_t = 0.007 * hs
        n_arc = 14
        loop_c = ff["center"] + f_axis * along_off
        z_anchor = (sh_pos - loop_c).dot(out_n) + 0.004 * hs
        rings_s = []
        for k in range(n_arc + 1):
            t = k / float(n_arc)
            ang = math.radians(-105.0 + 210.0 * t)
            ca, sa = math.cos(ang), math.sin(ang)
            if k == 0 or k == n_arc:
                sgn_s = -1.0 if k == 0 else 1.0
                r_out = loop_c + sh_x_raw * (sgn_s * (arm_r + 0.016 * hs)) + out_n * (z_anchor + 0.004 * hs)
                r_in  = loop_c + sh_x_raw * (sgn_s * (arm_r + 0.009 * hs)) + out_n * (z_anchor + 0.004 * hs)
            else:
                blend = abs(t - 0.5) * 2.0
                off_n = -ca * (arm_r + 0.009 * hs) + (blend ** 2.2) * (z_anchor * 0.62)
                off_x = sa * (arm_r + 0.012 * hs)
                bp = loop_c + sh_x_raw * off_x + out_n * off_n
                nd = (sh_x_raw * sa - out_n * ca).normalized()
                r_in = bp
                r_out = bp + nd * strap_t
            rings_s.append([
                bm_st.verts.new(r_in  - f_axis * (strap_w * 0.5)),
                bm_st.verts.new(r_in  + f_axis * (strap_w * 0.5)),
                bm_st.verts.new(r_out + f_axis * (strap_w * 0.5)),
                bm_st.verts.new(r_out - f_axis * (strap_w * 0.5)),
            ])
        for k in range(len(rings_s) - 1):
            ra, rb = rings_s[k], rings_s[k + 1]
            for j in range(4):
                nj = (j + 1) % 4
                bm_st.faces.new((ra[j], ra[nj], rb[nj], rb[j]))
        bm_st.faces.new(list(reversed(rings_s[0])))
        bm_st.faces.new(rings_s[-1])
        objs.append(_finish_solid(f"KnightShieldStrap_{si}", bm_st, mat_leather, smooth=True))
    return objs


def _build_medieval_longsword(hf, hs, mat_blade, mat_guard, mat_leather, mat_brass):
    """Build an ornate 14th-century medieval longsword with wire-wrapped ribbed hilt, brass center collar,
    flared forged crossguard, deep central fuller groove & wheel pommel locked inside curled LEFT hand!"""
    g_center = hf["grip_center"]
    z_ax = (hf["grip_axis"] - hf["finger_dir"] * 0.24).normalized()
    y_ax = (hf["palm_normal"] - z_ax * hf["palm_normal"].dot(z_ax)).normalized()
    x_ax = y_ax.cross(z_ax).normalized()
    s_rot = Matrix((x_ax, y_ax, z_ax)).transposed()

    def _to_world(lx, ly, lz):
        return g_center + s_rot @ Vector((lx, ly, lz))

    objs = []

    # 1. Leather-Wrapped Oval Grip with Crisp Wire-Wrap Cord Ridges + Central Brass Riser Ring!
    grip_len = 0.172 * hs
    n_g = 14
    grip_pts = [_to_world(0.0, 0.0, -0.090 * hs + grip_len * (i / float(n_g))) for i in range(n_g + 1)]
    grip_rads = [(0.0155 + 0.0024 * math.sin(i * math.pi)) * hs for i in range(n_g + 1)]
    bm_g = bmesh.new()
    loft_tube(bm_g, grip_pts, grip_rads, segs=12, aspect_x=1.18, aspect_y=0.88, up_hint=x_ax)
    objs.append(make_bmesh_obj("KnightSwordGrip", bm_g, mat_leather, smooth=True))

    # Brass hilt wire-wrap collar rings (top, middle riser, bottom)
    for ri, rz_off in enumerate((-0.072 * hs, -0.004 * hs, 0.068 * hs)):
        objs.append(add_faceted_cylinder(
            f"KnightSwordWireRing_{ri}",
            _to_world(0.0, 0.0, rz_off),
            0.0205 * hs, 0.0205 * hs, 0.010 * hs,
            s_rot, mat_brass, segs=12, bevel=0.002, smooth=True,
        ))

    # 2. Faceted Wheel Pommel + Brass Center Boss
    objs.append(add_faceted_cylinder(
        "KnightSwordPommel",
        _to_world(0.0, 0.0, -0.112 * hs),
        0.031 * hs, 0.027 * hs, 0.034 * hs,
        s_rot @ rot_deg(90, 0, 0),
        mat_guard, segs=10, bevel=0.004, smooth=False,
    ))
    objs.append(add_sphere_part(
        "KnightSwordPommelCap",
        _to_world(0.0, 0.0, -0.135 * hs),
        0.014 * hs, mat_brass, segs=8, rings=6,
    ))

    # 3. Forged Steel Crossguard with Brass Ecusson Collar
    guard_z = 0.088 * hs
    bm_cg = bmesh.new()
    cg_stations = [
        (-0.128 * hs, 0.006 * hs, 0.013 * hs, 0.014 * hs),
        (-0.092 * hs, 0.001 * hs, 0.010 * hs, 0.011 * hs),
        (-0.028 * hs, 0.000 * hs, 0.015 * hs, 0.014 * hs),
        ( 0.000 * hs, 0.000 * hs, 0.017 * hs, 0.017 * hs),
        ( 0.028 * hs, 0.000 * hs, 0.015 * hs, 0.014 * hs),
        ( 0.092 * hs, 0.001 * hs, 0.010 * hs, 0.011 * hs),
        ( 0.128 * hs, 0.006 * hs, 0.013 * hs, 0.014 * hs),
    ]
    cg_rings = []
    for cx, cz_b, ry_h, rz_h in cg_stations:
        cg_rings.append([
            bm_cg.verts.new(_to_world(cx, -ry_h, guard_z + cz_b - rz_h)),
            bm_cg.verts.new(_to_world(cx,  ry_h, guard_z + cz_b - rz_h)),
            bm_cg.verts.new(_to_world(cx,  ry_h, guard_z + cz_b + rz_h)),
            bm_cg.verts.new(_to_world(cx, -ry_h, guard_z + cz_b + rz_h)),
        ])
    for i in range(len(cg_rings) - 1):
        ra, rb = cg_rings[i], cg_rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_cg.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_cg.faces.new(list(reversed(cg_rings[0])))
    bm_cg.faces.new(cg_rings[-1])
    objs.append(_finish_solid("KnightSwordGuard", bm_cg, mat_guard, smooth=False))
    objs.append(add_faceted_box(
        "KnightSwordEcusson",
        _to_world(0.0, 0.0, guard_z),
        (0.042 * hs, 0.036 * hs, 0.036 * hs),
        s_rot, mat_brass, bevel=0.003,
    ))

    # 4. Double-Edged Tapered Steel Blade with Deep Central Fuller Groove!
    blade_z0 = guard_z + 0.010 * hs
    blade_len = 0.80 * hs
    bm_bl = bmesh.new()
    bl_stations = [
        (0.00, 0.037 * hs, 0.0120 * hs, 0.56),
        (0.18, 0.035 * hs, 0.0110 * hs, 0.58),
        (0.45, 0.029 * hs, 0.0095 * hs, 0.48),
        (0.72, 0.022 * hs, 0.0078 * hs, 0.18),
        (0.88, 0.014 * hs, 0.0062 * hs, 0.00),
        (0.96, 0.007 * hs, 0.0038 * hs, 0.00),
    ]
    bl_rings = []
    for t, hw, tr, fd in bl_stations:
        lz = blade_z0 + blade_len * t
        mid_t = tr * (1.0 - fd)
        rw = hw * 0.34
        prof = [
            (-hw,  0.0), (-rw,  tr), ( 0.0, mid_t), ( rw,  tr),
            ( hw,  0.0), ( rw, -tr), ( 0.0,-mid_t), (-rw, -tr),
        ]
        bl_rings.append([bm_bl.verts.new(_to_world(px, py, lz)) for px, py in prof])
    for i in range(len(bl_rings) - 1):
        ra, rb = bl_rings[i], bl_rings[i + 1]
        for k in range(8):
            nk = (k + 1) % 8
            bm_bl.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bl.faces.new(list(reversed(bl_rings[0])))
    tip_v = bm_bl.verts.new(_to_world(0.0, 0.0, blade_z0 + blade_len))
    for k in range(8):
        nk = (k + 1) % 8
        bm_bl.faces.new((bl_rings[-1][k], bl_rings[-1][nk], tip_v))
    objs.append(_finish_solid("KnightSwordBlade", bm_bl, mat_blade, smooth=False))
    return objs


def _build_knight_scabbard(hip_anchor, mat_leather, mat_steel, mat_brass):
    """Build a weathered leather-and-steel medieval longsword scabbard hanging cleanly from the RIGHT hip,
    angled backward-downward behind the right thigh (historically exact for left-hand draw!)."""
    objs = []
    # Direction: angled back (+Y), down (-Z), and slightly outward (-X) so it NEVER clips the leg or shield!
    dir_v = Vector((-0.24, 0.56, -0.79)).normalized()
    up_ref = Vector((0.0, 0.0, 1.0))
    lat_v = dir_v.cross(up_ref).normalized()
    nrm_v = lat_v.cross(dir_v).normalized()
    sc_rot = Matrix((lat_v, nrm_v, -dir_v)).transposed()

    sc_len = 0.56
    pts = [hip_anchor + dir_v * (sc_len * (i / 8.0)) for i in range(9)]
    rads = [0.028 * (1.0 - 0.42 * (i / 8.0) ** 1.2) for i in range(9)]

    bm_sc = bmesh.new()
    loft_tube(bm_sc, pts, rads, segs=10, aspect_x=0.62, aspect_y=1.35, up_hint=lat_v)
    objs.append(make_bmesh_obj("KnightScabbardBody", bm_sc, mat_leather, smooth=True))

    # Steel locket throat + mid suspension band + steel chape tip + brass rings!
    for tag, frac, band_l, rmul, bmat in (
        ("Locket", 0.05, 0.055, 1.12, mat_steel),
        ("MidBand", 0.34, 0.032, 1.14, mat_brass),
        ("Chape", 0.92, 0.082, 1.08, mat_steel),
    ):
        bp = hip_anchor + dir_v * (sc_len * frac)
        r_b = 0.028 * (1.0 - 0.42 * (frac ** 1.2)) * rmul
        objs.append(add_faceted_cylinder(
            f"KnightScabbard_{tag}",
            bp, r_b * 1.15, r_b * (0.55 if tag == "Chape" else 1.10), band_l,
            sc_rot, bmat, segs=10, bevel=0.002, smooth=False,
        ))

    # Leather belt hanger strap connecting scabbard locket cleanly up into the waist belt
    objs.append(add_faceted_box(
        "KnightScabbardHanger",
        hip_anchor + Vector((0.015, -0.018, 0.032)),
        (0.022, 0.038, 0.068),
        rot_deg(12, 16, 18), mat_leather, bevel=0.003,
    ))
    return objs


def _build_curved_dagger(name, hf, hs, mat_blade, mat_brass, mat_leather, reverse_grip=False, curve_sign=1.0, blade_len_m=0.38):
    """Build a curved medieval smuggler's dagger with sculpted fuller bevels & ornate S-curved brass crossguard!"""
    g_center = hf["grip_center"]
    z_ax = (-hf["grip_axis"] if reverse_grip else hf["grip_axis"]).normalized()
    z_ax = (z_ax + hf["finger_dir"] * (0.08 if not reverse_grip else -0.06)).normalized()
    y_ax = (hf["palm_normal"] - z_ax * hf["palm_normal"].dot(z_ax)).normalized()
    x_ax = y_ax.cross(z_ax).normalized()
    d_rot = Matrix((x_ax, y_ax, z_ax)).transposed()

    def _to_w(lx, ly, lz):
        return g_center + d_rot @ Vector((lx, ly, lz))

    objs = []
    # 1. Ribbed Leather-Wrapped Hilt centered in curled hand
    grip_pts = [_to_w(0.0, 0.0, -0.056 * hs + 0.114 * hs * (i / 8.0)) for i in range(9)]
    grip_rads = [(0.0138 + 0.0020 * math.sin(i * 2.1)) * hs for i in range(9)]
    bm_g = bmesh.new()
    loft_tube(bm_g, grip_pts, grip_rads, segs=10, aspect_x=1.14, aspect_y=0.90, up_hint=x_ax)
    objs.append(make_bmesh_obj(f"{name}_Grip", bm_g, mat_leather, smooth=True))

    # 2. Faceted Brass Pommel + Collar Ring
    objs.append(add_sphere_part(
        f"{name}_Pommel",
        _to_w(0.0, 0.0, -0.069 * hs),
        0.020 * hs, mat_brass, segs=10, rings=8,
        scale_vec=(1.05, 0.85, 1.18), rot_mat=d_rot,
    ))
    objs.append(add_faceted_cylinder(
        f"{name}_PommelCollar",
        _to_w(0.0, 0.0, -0.052 * hs),
        0.017 * hs, 0.016 * hs, 0.010 * hs,
        d_rot, mat_brass, segs=10, bevel=0.002, smooth=True,
    ))

    # 3. Sculpted S-Curved Brass Crossguard with Raised Quillon Finials!
    guard_z = 0.060 * hs
    bm_cg = bmesh.new()
    cg_pts = [
        (-0.064 * hs, -0.016 * hs, 0.009 * hs, 0.010 * hs),
        (-0.044 * hs, -0.008 * hs, 0.008 * hs, 0.009 * hs),
        (-0.020 * hs,  0.000 * hs, 0.012 * hs, 0.011 * hs),
        ( 0.000 * hs,  0.002 * hs, 0.015 * hs, 0.014 * hs),
        ( 0.020 * hs,  0.000 * hs, 0.012 * hs, 0.011 * hs),
        ( 0.044 * hs,  0.008 * hs, 0.008 * hs, 0.009 * hs),
        ( 0.064 * hs,  0.016 * hs, 0.009 * hs, 0.010 * hs),
    ]
    cg_r = []
    for cx, cz_o, ry_h, rz_h in cg_pts:
        cg_r.append([
            bm_cg.verts.new(_to_w(cx, -ry_h, guard_z + cz_o - rz_h)),
            bm_cg.verts.new(_to_w(cx,  ry_h, guard_z + cz_o - rz_h)),
            bm_cg.verts.new(_to_w(cx,  ry_h, guard_z + cz_o + rz_h)),
            bm_cg.verts.new(_to_w(cx, -ry_h, guard_z + cz_o + rz_h)),
        ])
    for i in range(len(cg_r) - 1):
        ra, rb = cg_r[i], cg_r[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_cg.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_cg.faces.new(list(reversed(cg_r[0])))
    bm_cg.faces.new(cg_r[-1])
    objs.append(_finish_solid(f"{name}_Guard", bm_cg, mat_brass, smooth=False))
    for qs, qx, qz in (("L", -0.066 * hs, -0.017 * hs), ("R", 0.066 * hs, 0.017 * hs)):
        objs.append(add_sphere_part(f"{name}_Quillon_{qs}", _to_w(qx, 0.0, guard_z + qz), 0.011 * hs, mat_brass, segs=8, rings=6))

    # 4. Sweeping Curved Steel Dagger Blade with Crisp Sculpted Fuller Channel & Razor Edge Bevel!
    bm_bl = bmesh.new()
    bl_z0 = guard_z + 0.008 * hs
    bl_len = blade_len_m * hs
    stations = [
        # (t, x_curve, half_w, thick, fuller_frac)
        (0.00, 0.000 * hs, 0.028 * hs, 0.0102 * hs, 0.48),
        (0.22, 0.006 * hs, 0.030 * hs, 0.0094 * hs, 0.50),
        (0.48, 0.023 * hs, 0.027 * hs, 0.0084 * hs, 0.42),
        (0.72, 0.045 * hs, 0.020 * hs, 0.0066 * hs, 0.16),
        (0.90, 0.069 * hs, 0.011 * hs, 0.0042 * hs, 0.00),
    ]
    bl_rings = []
    for t, xc, hw, th, ff_d in stations:
        lz = bl_z0 + bl_len * t
        cx = curve_sign * xc
        ful_t = th * (1.0 - ff_d)
        # 8-vertex beveled profile with recessed fuller groove near spine & sharp outer cutting bevel!
        prof = [
            (cx - hw,        0.0),
            (cx - hw * 0.52,  th),
            (cx - hw * 0.10,  ful_t),
            (cx + hw * 0.34,  th * 0.78),
            (cx + hw,        0.0),
            (cx + hw * 0.34, -th * 0.78),
            (cx - hw * 0.10, -ful_t),
            (cx - hw * 0.52, -th),
        ]
        bl_rings.append([bm_bl.verts.new(_to_w(px, py, lz)) for px, py in prof])
    for i in range(len(bl_rings) - 1):
        ra, rb = bl_rings[i], bl_rings[i + 1]
        for k in range(8):
            nk = (k + 1) % 8
            bm_bl.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bl.faces.new(list(reversed(bl_rings[0])))
    tip = bm_bl.verts.new(_to_w(curve_sign * 0.090 * hs, 0.0, bl_z0 + bl_len))
    for k in range(8):
        nk = (k + 1) % 8
        bm_bl.faces.new((bl_rings[-1][k], bl_rings[-1][nk], tip))
    objs.append(_finish_solid(f"{name}_Blade", bm_bl, mat_blade, smooth=False))
    return objs


def _build_quartered_tabard_panel(name, top_center, top_w, drop_len, forward_dir, right_dir, body_objs, mat_tl, mat_tr, mat_bl, mat_br, mat_trim=None, thickness=0.011, folds=3, fray=True):
    """Build a flowing, pleated quartered heraldic cloth tabard with a crisp battle-tattered/frayed
    bottom hem and optional subtle brass side-border trim, pushed cleanly OUTSIDE legs & mail skirt!"""
    u_s, v_s = 12, 10
    u_mid, v_mid = u_s // 2, v_s // 2
    # Crisp staggered battle-fray notch offsets across the bottom edge (matches concept tattered hem!)
    fray_pattern = [0.008, -0.022, 0.018, -0.016, 0.026, -0.010, 0.022, -0.024, 0.014, -0.018, 0.024, -0.014, 0.010]
    bm_full = bmesh.new()
    grid_v = []
    for iv in range(v_s + 1):
        tv = iv / float(v_s)
        row = []
        w_cur = top_w * (1.0 + 0.38 * (tv ** 0.90))
        for iu in range(u_s + 1):
            tu = (iu / float(u_s)) * 2.0 - 1.0
            fold = math.sin(tu * math.pi * folds * 0.5) * 0.013 * (tv ** 0.9)
            out_off = 0.028 * (tv ** 0.72) + 0.010 * math.sin(tv * math.pi)
            notch = 0.0
            if fray and iv >= v_s - 1:
                w_fray = 1.0 if iv == v_s else 0.35
                notch = fray_pattern[iu % len(fray_pattern)] * w_fray
            pt = (
                top_center
                + right_dir * (tu * w_cur * 0.5)
                + forward_dir * (out_off + fold)
                + Vector((0.0, 0.0, -drop_len * tv + notch))
            )
            row.append(bm_full.verts.new(pt))
        grid_v.append(row)
    for iv in range(v_s):
        for iu in range(u_s):
            bm_full.faces.new((grid_v[iv][iu], grid_v[iv][iu + 1], grid_v[iv + 1][iu + 1], grid_v[iv + 1][iu]))

    tmp_obj = make_bmesh_obj(f"{name}_TmpClear", bm_full, mat_tl, smooth=True)
    enforce_body_clearance(
        tmp_obj,
        body_objs,
        min_gap=0.024,
        push_bias=forward_dir * 0.85,
        smooth_iters=3,
        pin_top_z=top_center.z - 0.018,
    )
    verts_co = [v.co.copy() for v in tmp_obj.data.vertices]
    bpy.data.objects.remove(tmp_obj, do_unlink=True)

    def _co(iv, iu):
        return verts_co[iv * (u_s + 1) + iu]

    quads_spec = [
        ("TL", 0, v_mid, 0, u_mid, mat_tl),
        ("TR", 0, v_mid, u_mid, u_s, mat_tr),
        ("BL", v_mid, v_s, 0, u_mid, mat_bl),
        ("BR", v_mid, v_s, u_mid, u_s, mat_br),
    ]
    out_objs = []
    for tag, iv0, iv1, iu0, iu1, qmat in quads_spec:
        bm_q = bmesh.new()
        q_grid = []
        for iv in range(iv0, iv1 + 1):
            row = [bm_q.verts.new(_co(iv, iu)) for iu in range(iu0, iu1 + 1)]
            q_grid.append(row)
        for r in range(len(q_grid) - 1):
            for c in range(len(q_grid[0]) - 1):
                bm_q.faces.new((q_grid[r][c], q_grid[r][c + 1], q_grid[r + 1][c + 1], q_grid[r + 1][c]))
        qo = make_bmesh_obj(f"{name}_{tag}", bm_q, qmat, smooth=True)
        solidify_and_apply(qo, thickness, offset=0.25, smooth=True)
        out_objs.append(qo)

    # Subtle weathered brass heraldic vertical edge trim along outer left & right margins of the tabard!
    if mat_trim is not None:
        for side_tag, iu_edge in (("TrimL", 0), ("TrimR", u_s)):
            pts_tr = [_co(iv, iu_edge) + forward_dir * (thickness * 0.65) for iv in range(v_s + 1)]
            rads_tr = [0.0052 for _ in range(v_s + 1)]
            bm_tr = bmesh.new()
            loft_tube(bm_tr, pts_tr, rads_tr, segs=6, up_hint=forward_dir)
            out_objs.append(make_bmesh_obj(f"{name}_{side_tag}", bm_tr, mat_trim, smooth=True))
    return out_objs


# ===========================================================================
# 1. OATHSWORN KNIGHT (`fantasy_knight`)
# ===========================================================================
def build_fantasy_knight():
    hero = StudioHero(
        archetype="heroic",
        height_mult=1.02,
        hand_styles={"L": "grip", "R": "grip"},
    )
    hs = hero.total_scale
    hero.shrink_head_for_helmet(amount=0.015, include_face=True, hide_eyes=True)

    # 1. Dark Weathered Gunmetal 14th-Century Steel + Aged Heraldic Cloth Palette
    mat_steel      = make_pbr_mat("KnightSteel",      "#606975", metallic=0.82, roughness=0.38, coat=0.08, mobile_mat_type=1)
    mat_steel_dark = make_pbr_mat("KnightSteelDark",  "#474f5a", metallic=0.78, roughness=0.44, coat=0.04, mobile_mat_type=1)
    mat_steel_brt  = make_pbr_mat("KnightSteelBrt",   "#87919e", metallic=0.88, roughness=0.28, coat=0.14, mobile_mat_type=1)
    mat_mail       = make_pbr_mat("KnightMail",       "#3c424b", metallic=0.66, roughness=0.50, mobile_mat_type=1)
    mat_slit       = make_pbr_mat("KnightVisorSlit",  "#101216", metallic=0.05, roughness=0.85, mobile_mat_type=0)
    mat_crimson    = make_pbr_mat("KnightCrimson",    "#6e1e22", metallic=0.00, roughness=0.84, mobile_mat_type=0)
    mat_ochre      = make_pbr_mat("KnightOchre",      "#966c28", metallic=0.00, roughness=0.82, mobile_mat_type=0)
    mat_sh_red     = make_pbr_mat("KnightShieldRed",  "#601f22", metallic=0.04, roughness=0.68, mobile_mat_type=0)
    mat_sh_gold    = make_pbr_mat("KnightShieldGold", "#92703a", metallic=0.08, roughness=0.66, mobile_mat_type=0)
    mat_leather    = make_pbr_mat("KnightLeather",    "#462e1e", metallic=0.00, roughness=0.74, mobile_mat_type=0)
    mat_brass      = make_pbr_mat("KnightBrass",      "#a6823a", metallic=0.80, roughness=0.32, mobile_mat_type=1)

    # 2. Body UV Texture: weathered dark chainmail under-hauberk + quartered crimson/ochre surcoat
    c_mail  = hex_rgb01("#383e46")
    c_maild = hex_rgb01("#262a30")
    c_red   = hex_rgb01("#6e1e22")
    c_ochre = hex_rgb01("#966c28")
    c_steel = hex_rgb01("#565e68")

    def paint_knight(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rings = 0.5 + 0.5 * np.sin(X * 360.0) * np.sin(Z * 360.0)
        rgb[:] = c_mail * (0.76 + 0.28 * rings[:, :, None])
        rgb[Z > 1.38] = c_maild
        torso = (Z >= 0.95) & (Z <= 1.375) & (np.abs(X) < 0.215)
        q_red = ((X < 0.0) & (Z >= 1.13)) | ((X >= 0.0) & (Z < 1.13))
        wear = 0.88 + 0.15 * np.sin(X * 95.0 + Z * 120.0)
        rgb[torso & q_red] = c_red * wear[torso & q_red, None]
        rgb[torso & (~q_red)] = c_ochre * wear[torso & (~q_red), None]
        plack = (Z >= 0.97) & (Z <= 1.115) & (Y < -0.04) & (np.abs(X) < 0.145)
        rgb[plack] = c_steel * 0.95
        return rgb

    hero.paint_body_uv_texture("fantasy_knight", paint_knight, res=1024, roughness=0.72, metallic=0.12, mobile_mat_type=0)

    # 3. Sharpened Rounded-Dome Visored 14th-Century Steel Helmet (anchored rigidly to "head")
    hb = hero.get_head_bounds()
    for ho in _build_knight_helmet(hb, hs, mat_steel, mat_steel_dark, mat_steel_brt, mat_slit, mat_brass):
        hero.attach_rigid_to_bone(ho, "head")

    # 4. Steel Gorget Collar (with Brass Rivets!) + Smooth Domed Quartered Surcoat + Diagonal Sword-Baldric!
    hero.extract_shell(
        "KnightGorget",
        lambda rx, ry, rz, fs: (1.330 <= rz <= 1.445) and (abs(rx) < 0.155) and (fs in (1, 17, 22)),
        mat_steel, offset=0.009, thickness=0.012, smooth_iters=4,
    )
    # Crisp curved row of 7 brass rivets along front gorget rim!
    for gi in range(7):
        tu = (gi / 6.0) * 2.0 - 1.0
        ang = tu * math.radians(64.0)
        rx_g = math.sin(ang) * 0.136 * hs
        ry_g = -math.cos(ang) * 0.134 * hs - 0.012 * hs
        rz_g = (1.346 + 0.014 * abs(tu)) * hs
        hero.attach_rigid_to_bone(
            add_sphere_part(f"KnightGorgetRivet_{gi}", Vector((rx_g, ry_g, rz_g)), 0.0080 * hs, mat_brass, segs=8, rings=6),
            "chest",
        )

    # Smooth Unified Domed Breastplate-Under-Surcoat split into 4 crisp heraldic quadrants
    base_surcoat = hero.extract_shell(
        "KnightSurcoat_Master",
        lambda rx, ry, rz, fs: (0.985 <= rz <= 1.355) and (abs(rx) < 0.198) and (fs in (1, 19)),
        mat_crimson, offset=0.013, thickness=0.0, smooth_iters=12,
    )
    if base_surcoat is not None:
        for v in base_surcoat.data.vertices:
            if v.co.y < -0.02 * hs and abs(v.co.x) < 0.14 * hs and (1.06 * hs < v.co.z < 1.34 * hs):
                wx = math.exp(-((v.co.x / (0.095 * hs)) ** 2))
                wz = math.exp(-(((v.co.z - 1.21 * hs) / (0.11 * hs)) ** 2))
                v.co.y -= 0.022 * hs * wx * wz
        base_surcoat.data.update()
        quad_defs = [
            ("UR", lambda p: p.x <= 0.0 and p.z >= 1.138 * hs, mat_crimson),
            ("UL", lambda p: p.x >  0.0 and p.z >= 1.138 * hs, mat_ochre),
            ("LR", lambda p: p.x <= 0.0 and p.z <  1.138 * hs, mat_ochre),
            ("LL", lambda p: p.x >  0.0 and p.z <  1.138 * hs, mat_crimson),
        ]
        for qtag, qpred, qmat in quad_defs:
            qobj = base_surcoat.copy()
            qobj.data = base_surcoat.data.copy()
            qobj.name = f"KnightSurcoat_{qtag}"
            bpy.context.scene.collection.objects.link(qobj)
            bm_q = bmesh.new()
            bm_q.from_mesh(qobj.data)
            del_f = [f for f in bm_q.faces if not qpred(f.calc_center_median())]
            if del_f:
                bmesh.ops.delete(bm_q, geom=del_f, context='FACES')
            loose_v = [v for v in bm_q.verts if not v.link_faces]
            if loose_v:
                bmesh.ops.delete(bm_q, geom=loose_v, context='VERTS')
            bm_q.normal_update()
            bm_q.to_mesh(qobj.data)
            bm_q.free()
            qobj.data.update()
            qobj.modifiers.clear()
            sol = qobj.modifiers.new("Solidify", 'SOLIDIFY')
            sol.thickness = 0.011 * hs
            sol.offset = 1.0
            sol.use_rim = True
            sol.use_even_offset = False
            arm_m = qobj.modifiers.new("Armature", 'ARMATURE')
            arm_m.object = hero.arm
            arm_m.use_deform_preserve_volume = True
            qobj.data.materials.clear()
            qobj.data.materials.append(qmat)
            set_smooth(qobj)
            qobj["is_studio_shell"] = True
            hero.extra_objs.append(qobj)
        hero.extra_objs.remove(base_surcoat)
        bpy.data.objects.remove(base_surcoat, do_unlink=True)

    # Ornate Diagonal Leather Sword-Baldric crossing cleanly OVER the puffed domed surcoat (Left Shoulder -> Right Hip)!
    k_baldric = hero.extract_shell(
        "KnightSwordBaldric",
        lambda rx, ry, rz, fs: (
            (fs in (1, 19))
            and (0.975 <= rz <= 1.375)
            and (abs((rz - 1.175) - rx * 1.12) < 0.036)
        ),
        mat_leather,
        offset=0.028,
        thickness=0.009,
        smooth_iters=4,
    )
    if k_baldric is not None:
        # Match exact breastplate sternum puff so the diagonal baldric sits 100% outside the surcoat with ZERO clipping!
        for v in k_baldric.data.vertices:
            if v.co.y < -0.02 * hs and abs(v.co.x) < 0.16 * hs and (1.04 * hs < v.co.z < 1.36 * hs):
                wx = math.exp(-((v.co.x / (0.105 * hs)) ** 2))
                wz = math.exp(-(((v.co.z - 1.21 * hs) / (0.12 * hs)) ** 2))
                v.co.y -= 0.025 * hs * wx * wz
        k_baldric.data.update()
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "KnightBaldricBuckle",
            Vector((0.056 * hs, -0.184 * hs, 1.240 * hs)),
            (0.044 * hs, 0.018 * hs, 0.036 * hs),
            rot_deg(8, 44, 0), mat_brass, bevel=0.003,
        ),
        "chest",
    )

    # Sculpted Curved Steel Breastplate Plackart over lower front torso
    hero.extract_shell(
        "KnightPlackart",
        lambda rx, ry, rz, fs: (0.992 <= rz <= 1.170) and (ry < -0.025) and (abs(rx) < 0.158)
        and (rz < 1.164 - 0.52 * abs(rx)) and (fs in (1, 19)),
        mat_steel, offset=0.026, thickness=0.011, smooth_iters=6,
    )

    # 5. Layered 3-Lame Gunmetal Steel Pauldrons (with 5 Brass Rivets per Lame!) + Right Rondel
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        sh_h, _, _ = hero.get_bone_rest_info(f"uarm.{side}")
        for po in _build_curved_pauldron(f"KnightPauldron_{side}", sh_h, sgn, hs, mat_steel, mat_steel_dark, mat_brass):
            hero.attach_rigid_to_bone(po, f"uarm_deltoid.{side}")
    sh_r, _, _ = hero.get_bone_rest_info("uarm.R")
    hero.attach_rigid_to_bone(
        add_faceted_cylinder(
            "KnightRondel_R",
            sh_r + Vector((0.036 * hs, -0.096 * hs, -0.038 * hs)),
            0.045 * hs, 0.041 * hs, 0.012 * hs,
            rot_deg(82, 0, -22), mat_steel_brt, segs=14, bevel=0.003, smooth=True,
        ),
        "chest",
    )
    hero.attach_rigid_to_bone(
        add_sphere_part("KnightRondelBoss_R", sh_r + Vector((0.032 * hs, -0.104 * hs, -0.038 * hs)), 0.011 * hs, mat_brass, segs=8, rings=6),
        "chest",
    )

    # 6. Arm Plate Armor: Rerebraces, Elbow Couters, Vambraces, Steel Gauntlets
    hero.extract_shell(
        "KnightRerebraces",
        lambda rx, ry, rz, fs: (fs in (20, 21)) and (1.12 <= rz <= 1.28),
        mat_steel_dark, offset=0.006, thickness=0.009, smooth_iters=2,
    )
    hero.extract_shell(
        "KnightVambraces",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.895 <= rz <= 1.085),
        mat_steel, offset=0.006, thickness=0.010, cuff_z_band=(1.03, 1.085), cuff_flare=0.008, smooth_iters=2,
    )
    hero.extract_shell(
        "KnightGauntlets",
        lambda rx, ry, rz, fs: (fs in FS_HAND_L_ALL) or (fs in FS_HAND_R_ALL) or ((fs in (11, 12)) and rz < 0.915),
        mat_steel, offset=0.0045, thickness=0.0075, cuff_z_band=(0.885, 0.918), cuff_flare=0.012, smooth_iters=2,
    )
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        el_h, _, _ = hero.get_bone_rest_info(f"farm.{side}")
        hero.attach_rigid_to_bone(
            add_sphere_part(
                f"KnightCouter_{side}",
                el_h + Vector((sgn * 0.028 * hs, 0.030 * hs, 0.004 * hs)),
                0.046 * hs, mat_steel_brt, segs=12, rings=8, scale_vec=(0.95, 1.15, 0.92),
            ),
            f"farm.{side}",
        )

    # 7. Leather Sword Belt + Brass Buckle + Hip Pouch
    hero.extract_shell(
        "KnightBelt",
        lambda rx, ry, rz, fs: (0.935 <= rz <= 0.996) and (abs(rx) < 0.195),
        mat_leather, offset=0.014, thickness=0.013, smooth_iters=2,
    )
    ph, pt, _ = hero.get_bone_rest_info("pelvis")
    belt_z = ph.z + (pt.z - ph.z) * 0.92
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "KnightBeltBuckle",
            Vector((0.0, -0.146 * hs, belt_z)),
            (0.064 * hs, 0.024 * hs, 0.056 * hs),
            None, mat_brass, bevel=0.005,
        ),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "KnightHipPouch",
            Vector((0.160 * hs, 0.032 * hs, belt_z - 0.028 * hs)),
            (0.052 * hs, 0.038 * hs, 0.072 * hs),
            rot_deg(0, 0, -76), mat_leather, bevel=0.006,
        ),
        "pelvis",
    )

    # 8. Leg Plate Armor: Thigh Cuisses, Greaves + Armored Sabatons, Brass-Riveted Knee Poleyns!
    hero.extract_shell(
        "KnightCuisses",
        lambda rx, ry, rz, fs: (fs in (23, 24)) and (0.505 <= rz <= 0.770),
        mat_steel_dark, offset=0.006, thickness=0.009, smooth_iters=2,
    )
    hero.build_fitted_boots(
        "KnightGreaves",
        mat_steel,
        top_z=0.435,
        cuff_flare=0.014,
        sole_mat=mat_steel_dark,
        armor_style=True,
    )
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        kn_h, _, _ = hero.get_bone_rest_info(f"shin.{side}")
        for po in _build_medieval_knee_poleyn(
            f"KnightPoleyn_{side}",
            kn_h + Vector((sgn * 0.004 * hs, -0.056 * hs, 0.012 * hs)),
            (0.068 * hs, 0.054 * hs, 0.078 * hs),
            mat_steel_brt,
            mat_brass,
            side_sgn=sgn,
        ):
            hero.attach_rigid_to_bone(po, f"shin.{side}")

    # 9. Studded Battered Medieval Kite Shield with Diagonal Cross-Plate Bevels (`farm.R`)!
    ff_r = hero.get_forearm_outer_frame("R")
    for so in _build_kite_shield(ff_r, hs, mat_sh_red, mat_sh_gold, mat_steel, mat_steel_dark, mat_steel_brt, mat_leather, mat_brass):
        hero.attach_rigid_to_bone(so, "farm.R")

    # 10. Wire-Wrapped Fuller Medieval Longsword gripped cleanly inside curled LEFT hand (`hand.L`)!
    hf_l = hero.get_hand_frame("L")
    for swo in _build_medieval_longsword(hf_l, hs, mat_steel_brt, mat_steel_dark, mat_leather, mat_brass):
        hero.attach_rigid_to_bone(swo, "hand.L")

    # 11. HEROIC OATHSWORN KNIGHT POSE
    pose_angles = {
        "pelvis": (-2, -6, 0),
        "spine":  (-2, -5, 0),
        "chest":  (-2, -6, 0),
        "neck":   (2,  6, 0),
        "head":   (3, 10, 0),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.190 * hs,  0.035 * hs, 0.075 * hs),
            "pole":   ( 0.275 * hs, -0.580 * hs, 0.460 * hs),
        },
        "leg.R": {
            "target": (-0.190 * hs, -0.045 * hs, 0.075 * hs),
            "pole":   (-0.275 * hs, -0.620 * hs, 0.460 * hs),
        },
        "arm.R": {
            "target": (-0.315 * hs, -0.245 * hs, 0.900 * hs),
            "pole":   (-0.560 * hs,  0.120 * hs, 0.960 * hs),
        },
        "arm.L": {
            "target": ( 0.460 * hs, -0.115 * hs, 1.030 * hs),
            "pole":   ( 0.560 * hs,  0.240 * hs, 0.940 * hs),
            "hand_euler": (14.0, 8.0, -24.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.052 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"R": -32.0, "L": -14.0},
    )

    fL = bones["foot.L"]["head"]
    fR = bones["foot.R"]["head"]
    recenter_hero_xy(hero, bones, ((fL.x + fR.x) * 0.5, (fL.y + fR.y) * 0.5))

    # 12. POST-POSE CHAINMAIL SKIRT + BRASS-RIVETED STEEL TASSETS + BATTLE-FRAYED TABARDS + RIGHT-HIP SCABBARD!
    pel_t = bones["pelvis"]["tail"]
    fwd_w = Vector((0.0, -1.0, 0.0))
    right_w = Vector((1.0, 0.0, 0.0))
    waist_z = pel_t.z - 0.010

    leg_blockers = [hero.body] + [
        o for o in hero.all_objs
        if o.type == "MESH" and any(k in o.name for k in ("Cuisse", "Greave", "Poleyn"))
    ]

    # 12a. Chainmail Skirt Fringe
    bm_ms = bmesh.new()
    u_ms, v_ms = 26, 6
    ms_rings = []
    for iv in range(v_ms + 1):
        tv = iv / float(v_ms)
        rx_m = 0.158 + 0.068 * tv
        ry_m = 0.118 + 0.048 * tv
        ring = []
        for iu in range(u_ms):
            ang = 2.0 * math.pi * iu / u_ms
            ring.append(bm_ms.verts.new(Vector((
                pel_t.x + math.cos(ang) * rx_m,
                pel_t.y + math.sin(ang) * ry_m,
                waist_z - 0.02 - 0.245 * tv,
            ))))
        ms_rings.append(ring)
    for iv in range(v_ms):
        ra, rb = ms_rings[iv], ms_rings[iv + 1]
        for iu in range(u_ms):
            niu = (iu + 1) % u_ms
            bm_ms.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    mail_skirt = make_bmesh_obj("KnightMailSkirt", bm_ms, mat_mail, smooth=True)
    enforce_body_clearance(mail_skirt, leg_blockers, min_gap=0.011, smooth_iters=3, pin_top_z=waist_z - 0.03)
    solidify_and_apply(mail_skirt, 0.007, offset=1.0, smooth=True)
    hero.add_post_prop(mail_skirt)

    # 12b. Layered 3-Lame Steel Hip Tassets with Crisp Brass Edge Rivets!
    tasset_objs = []
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        for li in range(3):
            z_top = waist_z - 0.018 - li * 0.068
            z_bot = z_top - 0.082
            bm_t = bmesh.new()
            u_t, v_t = 10, 4
            t_grid = []
            for iv in range(v_t + 1):
                tv = iv / float(v_t)
                z_cur = z_top + (z_bot - z_top) * tv
                r_x = 0.178 + li * 0.012 + tv * 0.024
                r_y = 0.145 + li * 0.010 + tv * 0.020
                row = []
                for iu in range(u_t + 1):
                    tu = iu / float(u_t)
                    ang = math.radians(48.0 + 86.0 * tu)
                    vx = pel_t.x + sgn * math.sin(ang) * r_x
                    vy = pel_t.y - math.cos(ang) * r_y
                    row.append(bm_t.verts.new(Vector((vx, vy, z_cur))))
                t_grid.append(row)
            for iv in range(v_t):
                for iu in range(u_t):
                    f = (t_grid[iv][iu], t_grid[iv][iu + 1], t_grid[iv + 1][iu + 1], t_grid[iv + 1][iu])
                    bm_t.faces.new(f if sgn > 0 else tuple(reversed(f)))
            t_mat = mat_steel if (li % 2 == 0) else mat_steel_dark
            t_obj = make_bmesh_obj(f"KnightTasset_{side}_{li}", bm_t, t_mat, smooth=True)
            enforce_body_clearance(
                t_obj,
                leg_blockers + [mail_skirt],
                min_gap=0.012 + li * 0.003,
                push_bias=Vector((sgn * 0.75, -0.25, 0.0)),
                smooth_iters=2,
            )
            # Sample 3 exact surface vertices near lower middle of cleared tasset for crisp brass rivets!
            riv_idxs = [
                (v_t - 1) * (u_t + 1) + 2,
                (v_t - 1) * (u_t + 1) + 5,
                (v_t - 1) * (u_t + 1) + 8,
            ]
            riv_pts = [t_obj.data.vertices[idx].co.copy() for idx in riv_idxs]
            solidify_and_apply(t_obj, 0.009, offset=1.0, smooth=True)
            hero.add_post_prop(t_obj)
            tasset_objs.append(t_obj)
            for ri, rp in enumerate(riv_pts):
                out_dir = Vector((rp.x - pel_t.x, rp.y - pel_t.y, 0.0)).normalized()
                hero.add_post_prop(add_sphere_part(
                    f"KnightTassetRivet_{side}_{li}_{ri}",
                    rp + out_dir * 0.011,
                    0.0072, mat_brass, segs=7, rings=5,
                ))

    # 12c. Battle-Frayed Quartered Heraldic Front & Back Cloth Tabards with Subtle Brass Border Trim!
    tabard_blockers = leg_blockers + [mail_skirt] + tasset_objs
    front_top = Vector((pel_t.x, pel_t.y - 0.146, waist_z - 0.014))
    for qo in _build_quartered_tabard_panel(
        "KnightTabardFront",
        front_top,
        top_w=0.146,
        drop_len=0.455,
        forward_dir=fwd_w,
        right_dir=right_w,
        body_objs=tabard_blockers,
        mat_tl=mat_ochre,
        mat_tr=mat_crimson,
        mat_bl=mat_crimson,
        mat_br=mat_ochre,
        mat_trim=mat_brass,
        thickness=0.011,
        folds=3,
        fray=True,
    ):
        hero.add_post_prop(qo)

    back_top = Vector((pel_t.x, pel_t.y + 0.142, waist_z - 0.014))
    for qo in _build_quartered_tabard_panel(
        "KnightTabardBack",
        back_top,
        top_w=0.160,
        drop_len=0.440,
        forward_dir=-fwd_w,
        right_dir=-right_w,
        body_objs=tabard_blockers,
        mat_tl=mat_crimson,
        mat_tr=mat_ochre,
        mat_bl=mat_ochre,
        mat_br=mat_crimson,
        mat_trim=mat_brass,
        thickness=0.011,
        folds=3,
        fray=True,
    ):
        hero.add_post_prop(qo)

    # 12d. Ornate Leather & Steel Sword Scabbard hanging cleanly from the RIGHT hip (behind right tasset!)
    scab_anchor = Vector((pel_t.x - 0.215, pel_t.y + 0.075, waist_z - 0.030))
    for sc_o in _build_knight_scabbard(scab_anchor, mat_leather, mat_steel_brt, mat_brass):
        hero.add_post_prop(sc_o)

    # 13. Clean Circular Stone-and-Turf Miniature Base + Firm Sole Seating + Automatic Wash & 10.2k Mobile Export!
    base_objs, base_top_z = build_fantasy_base("Knight", radius=0.44, height=0.090, style="stone_turf", seed=11)
    seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    all_objs = list(hero.all_objs) + base_objs

    export_and_verify_mini(
        "fantasy_knight",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


# ===========================================================================
# 2. BORDER ROGUE / SMUGGLER (`fantasy_rogue`)
# ===========================================================================
def _build_rogue_swept_hair(hero, mat_hair):
    """Build sleek, distinct layered dark swept medieval hair with crisp parted bangs & side-swept temple strands!"""
    hb = hero.get_head_bounds()
    hc = hb["center"]
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    hh = hb["height"]
    crown_z = hb["max_z"]
    brow_z = hb["eye_z"] + hh * 0.11
    dz = hero.z_shift_head

    # 1. Snug volumetric crown & nape hair dome
    hero.extract_shell(
        "RogueHairCap",
        lambda rx, ry, rz, fs: (fs in FS_HEAD_ALL) and (
            ((rz - dz) > 1.622 and ry > -0.125)
            or ((rz - dz) > 1.545 and ry > -0.036)
            or ((rz - dz) > 1.488 and ry > 0.008)
        ),
        mat_hair, offset=0.0055, thickness=0.015, smooth_iters=4, subsurf=1,
    )

    # 2. Crisp layered flat-hugging swept bangs & side-framing strands (more distinct sculpted locks!)
    bm = bmesh.new()

    def _add_smooth_lock(pts, widths, thicks):
        segs = 8
        rings = []
        for idx, (pt, w_r, t_r) in enumerate(zip(pts, widths, thicks)):
            if idx == 0:
                td = (pts[1] - pts[0]).normalized()
            elif idx == len(pts) - 1:
                td = (pts[-1] - pts[-2]).normalized()
            else:
                td = (pts[idx + 1] - pts[idx - 1]).normalized()
            out_n = (pt - hc)
            out_n = (out_n - td * out_n.dot(td))
            if out_n.length < 1e-4:
                out_n = Vector((0, -1, 0))
            out_n.normalize()
            lat_ax = td.cross(out_n).normalized()
            ring = []
            for k in range(segs):
                a = 2.0 * math.pi * k / segs
                ring.append(bm.verts.new(pt + lat_ax * (w_r * math.cos(a)) + out_n * (t_r * math.sin(a))))
            rings.append(ring)
        for ri in range(len(rings) - 1):
            ra, rb = rings[ri], rings[ri + 1]
            for k in range(segs):
                nk = (k + 1) % segs
                bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    def _skull_pt(ux, z_frac, out_pad=0.011):
        ang = ux * math.radians(84.0)
        z = brow_z + (crown_z - brow_z) * z_frac
        r_taper = math.sqrt(max(0.28, 1.0 - max(0.0, (z_frac - 0.25) / 0.95) ** 2))
        px = hc.x + math.sin(ang) * (hw * 1.04 * r_taper + out_pad)
        py = hc.y - math.cos(ang) * (hd * 1.01 * r_taper + out_pad)
        return Vector((px, py, z))

    # 10 distinct layered swept locks from left-of-center part sweeping across brow & framing cheekbones!
    bang_curves = [
        # Right-sweeping layered bangs (viewer's left / character's right)
        ([( 0.22, 0.96), (-0.06, 0.74), (-0.34, 0.36), (-0.54, 0.04)], 0.21, 0.014),
        ([( 0.16, 0.94), (-0.22, 0.68), (-0.58, 0.32), (-0.82, -0.02)], 0.23, 0.013),
        ([( 0.10, 0.90), (-0.02, 0.56), (-0.16, 0.22), (-0.26, 0.02)], 0.18, 0.015),
        ([(-0.08, 0.88), (-0.42, 0.60), (-0.76, 0.26), (-0.98, -0.14)], 0.22, 0.012),
        ([(-0.28, 0.82), (-0.68, 0.52), (-0.98, 0.14), (-1.08, -0.34)], 0.19, 0.011),  # cheek framing strand R
        # Left-sweeping layered bangs (viewer's right / character's left)
        ([( 0.26, 0.96), ( 0.48, 0.72), ( 0.72, 0.36), ( 0.88, 0.04)], 0.21, 0.014),
        ([( 0.24, 0.92), ( 0.38, 0.58), ( 0.56, 0.24), ( 0.66, 0.02)], 0.18, 0.015),
        ([( 0.32, 0.88), ( 0.64, 0.58), ( 0.92, 0.20), ( 1.04, -0.18)], 0.21, 0.012),
        ([( 0.42, 0.80), ( 0.78, 0.48), ( 1.02, 0.10), ( 1.08, -0.34)], 0.19, 0.011),  # cheek framing strand L
        ([( 0.20, 0.98), ( 0.08, 0.80), ( 0.24, 0.50), ( 0.36, 0.18)], 0.17, 0.016),  # top swept cowlick accent
    ]
    for curve, wm, pad in bang_curves:
        pts = [_skull_pt(ux, zf, out_pad=pad * hero.total_scale) for ux, zf in curve]
        widths = [hw * wm, hw * (wm * 1.08), hw * (wm * 0.85), hw * 0.055]
        thicks = [hw * 0.095, hw * 0.115, hw * 0.088, hw * 0.035]
        _add_smooth_lock(pts, widths, thicks)

    # Cohesive overlapping back-of-head & nape locks (wide overlapping tapers -> zero vertical striping gaps!)
    for i in range(11):
        u = (i / 10.0) * 2.0 - 1.0
        ang = u * 1.44
        sx, cy = math.sin(ang), math.cos(ang)
        p0 = Vector((hc.x + sx * hw * 0.86, hc.y + cy * hd * 0.66, crown_z - hh * 0.05))
        p1 = Vector((hc.x + sx * hw * 1.05, hc.y + cy * hd * 0.99, hc.z + hh * 0.02))
        p2 = Vector((hc.x + sx * hw * 0.99, hc.y + cy * hd * 0.97, hb["min_z"] + hh * 0.05))
        _add_smooth_lock([p0, p1, p2], [hw * 0.31, hw * 0.30, hw * 0.14], [hw * 0.12, hw * 0.11, hw * 0.06])

    obj = make_bmesh_obj("RogueHairLocks", bm, mat_hair, smooth=True)
    hero.attach_rigid_to_bone(obj, "head")
    return obj


def _build_rogue_mask_and_cowl(hero, mat_mask, mat_mask_d):
    """Build a SLIM, taut lower-face cloth mask hugging the nose & jaw cleanly with horizontal
    folded cloth creases, plus a tailored draped medieval neck cowl (zero puffy throat)!"""
    hb = hero.get_head_bounds()
    hc = hb["center"]
    nk_h, nk_t, _ = hero.get_bone_rest_info("neck")
    hs = hero.total_scale
    hw = hb["width"] * 0.5
    hd = hb["depth"] * 0.5
    eye_z = hb["eye_z"]

    # 1. Slim Taut Folded Cloth Face-Mask hugging nose bridge, cheekbones & tapered jawline!
    bm_m = bmesh.new()
    u_m, v_m = 22, 14
    m_grid = []
    z_top_center = eye_z - 0.015 * hs
    z_bot = nk_h.z + 0.018 * hs
    for iv in range(v_m + 1):
        tv = iv / float(v_m)
        row = []
        for iu in range(u_m):
            ang = 2.0 * math.pi * iu / u_m
            ca, sa = math.cos(ang), math.sin(ang)
            front_w = max(0.0, -sa)
            z_top = z_top_center - (1.0 - front_w ** 1.5) * 0.024 * hs
            z_cur = z_top + (z_bot - z_top) * tv
            # Slim anatomical taper from cheekbones (tv=0) down to chin (tv=0.55) and lean throat (tv=1.0)!
            jaw_taper = 1.0 - 0.18 * (tv ** 0.9) - 0.20 * (max(0.0, tv - 0.45) / 0.55) ** 1.2
            rx_m = hw * 0.98 * jaw_taper
            ry_m = hd * (0.98 - 0.24 * (tv ** 1.1) - 0.14 * (max(0.0, tv - 0.55) / 0.45) ** 1.2)
            # Crisp nose bridge contour + 4 distinct horizontal wrapped-cloth folds!
            nose_tent = 0.015 * hs * (front_w ** 3.2) * math.exp(-((tv - 0.16) / 0.19) ** 2)
            chin_cup = 0.008 * hs * (front_w ** 2.0) * math.exp(-((tv - 0.54) / 0.18) ** 2)
            cloth_fold = 0.0055 * hs * math.sin(tv * math.pi * 7.5 + ca * 0.9) * (0.30 + 0.70 * front_w)
            px = hc.x + ca * (rx_m + cloth_fold * 0.65)
            py = hc.y + 0.006 * hs + sa * (ry_m + nose_tent + chin_cup + cloth_fold)
            row.append(bm_m.verts.new(Vector((px, py, z_cur))))
        m_grid.append(row)
    for iv in range(v_m):
        ra, rb = m_grid[iv], m_grid[iv + 1]
        for iu in range(u_m):
            niu = (iu + 1) % u_m
            bm_m.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    mask_obj = make_bmesh_obj("RogueFaceMask", bm_m, mat_mask, smooth=True)
    solidify_and_apply(mask_obj, 0.0065 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(mask_obj, "head")

    # 2. Slim Tailored Draped Medieval Neck Cowl (sleek around throat, flaring cleanly into V-draped folds over clavicles!)
    bm_c = bmesh.new()
    u_c, v_c = 26, 12
    c_grid = []
    z_c_top = nk_t.z - 0.028 * hs
    z_c_bot = nk_h.z - 0.068 * hs
    for iv in range(v_c + 1):
        tv = iv / float(v_c)
        row = []
        for iu in range(u_c):
            ang = 2.0 * math.pi * iu / u_c
            ca, sa = math.cos(ang), math.sin(ang)
            front_w = max(0.0, -sa)
            # Tight around neck (0.072*hs), widening gracefully onto shoulders/collarbones!
            rx_c = (0.072 + 0.108 * (tv ** 1.25)) * hs
            ry_c = (0.070 + 0.074 * (tv ** 1.18)) * hs
            # Diagonal draped scarf folds!
            pleat = (0.0075 * hs) * math.sin(tv * math.pi * 4.5 + ang * 1.4) * (0.4 + 0.6 * front_w)
            chest_dip = -0.048 * hs * (front_w ** 1.6) * (tv ** 1.15)
            px = ca * (rx_c + pleat)
            py = hc.y + 0.016 * hs + sa * (ry_c + pleat)
            pz = z_c_top + (z_c_bot - z_c_top) * tv + chest_dip
            row.append(bm_c.verts.new(Vector((px, py, pz))))
        c_grid.append(row)
    for iv in range(v_c):
        ra, rb = c_grid[iv], c_grid[iv + 1]
        for iu in range(u_c):
            niu = (iu + 1) % u_c
            bm_c.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))
    cowl_obj = make_bmesh_obj("RogueNeckCowl", bm_c, mat_mask_d, smooth=True)
    solidify_and_apply(cowl_obj, 0.009 * hs, offset=1.0, smooth=True)
    hero.attach_rigid_to_bone(cowl_obj, "chest")
    return [mask_obj, cowl_obj]


def _build_coiled_hemp_rope(name, anchor_pos, out_dir, mat_rope, mat_leather):
    """Build a tactile, multi-strand twisted 4-loop coiled hemp rope with dangling knotted end
    hanging 100% OUTSIDE the Rogue's left hip!"""
    objs = []
    up_v = Vector((0.0, 0.0, 1.0))
    y_out = Vector((out_dir.x, out_dir.y, 0.0)).normalized()
    x_tan = up_v.cross(y_out).normalized()
    coil_rot = Matrix((x_tan, y_out, up_v)).transposed() @ Matrix.Rotation(math.radians(-16.0), 3, 'X')

    coil_rx = 0.080
    coil_rz = 0.110
    coil_center = anchor_pos + coil_rot @ Vector((0.0, 0.044, -coil_rz - 0.008))

    bm = bmesh.new()
    n_loops = 4
    pts_per_loop = 32
    strand_r = 0.0092
    twist_off = 0.0068
    for li in range(n_loops):
        t_layer = (li - (n_loops - 1) * 0.5)
        y_off = t_layer * 0.0225
        r_var = 1.0 + 0.045 * math.sin(li * 1.9)
        # Double-helical twisted rope strands per loop -> real braided hemp texture that catches wash!
        for strand in (0, 1):
            phase = strand * math.pi + li * 1.1
            pts = []
            rads = []
            for k in range(pts_per_loop + 1):
                u = (k % pts_per_loop) / float(pts_per_loop)
                ang = 2.0 * math.pi * u
                ca, sa = math.cos(ang), math.sin(ang)
                pinch = 1.0 - 0.54 * max(0.0, sa) ** 3
                bx = ca * coil_rx * r_var * (0.80 + 0.20 * (1.0 - max(0.0, sa)))
                by = y_off * pinch + 0.003 * math.sin(ang * 2.0 + li)
                bz = sa * coil_rz * r_var
                # Helical twist perpendicular to loop tangent (along radial + out-of-plane y!)
                tw_ang = u * 2.0 * math.pi * 9.0 + phase
                rad_x, rad_z = ca, sa
                hx = bx + rad_x * (math.cos(tw_ang) * twist_off)
                hy = by + math.sin(tw_ang) * twist_off
                hz = bz + rad_z * (math.cos(tw_ang) * twist_off)
                pts.append(coil_center + coil_rot @ Vector((hx, hy, hz)))
                rads.append(strand_r)
            loft_tube(bm, pts, rads, segs=6, cap_start=False, cap_end=False, up_hint=y_out)

    # Short dangling braided rope tail peeking below the tie-strap!
    tail_pts = [
        coil_center + coil_rot @ Vector((0.022, 0.026, coil_rz * 0.85)),
        coil_center + coil_rot @ Vector((0.036, 0.038, coil_rz * 0.35)),
        coil_center + coil_rot @ Vector((0.044, 0.042, -coil_rz * 0.15)),
    ]
    loft_tube(bm, tail_pts, [0.011, 0.012, 0.009], segs=7, up_hint=y_out)
    objs.append(make_bmesh_obj(name, bm, mat_rope, smooth=True))

    # Brown leather cinch loop tying the coiled rope cleanly up to the waist belt!
    strap_p = coil_center + coil_rot @ Vector((0.0, -0.006, coil_rz * 0.98))
    objs.append(add_faceted_box(
        f"{name}_TieStrap",
        strap_p,
        (0.038, 0.078, 0.046),
        coil_rot,
        mat_leather,
        bevel=0.005,
    ))
    return objs


def build_fantasy_rogue():
    hero = StudioHero(
        archetype="agile",
        height_mult=0.97,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.6},
    )
    hs = hero.total_scale

    # 1. Weathered Dark-Slate Border Rogue / Smuggler Materials
    mat_hair    = make_pbr_mat("RogueHair",    "#1a181c", metallic=0.00, roughness=0.72, mobile_mat_type=0)
    mat_mask    = make_pbr_mat("RogueMask",    "#252930", metallic=0.00, roughness=0.86, mobile_mat_type=0)
    mat_mask_d  = make_pbr_mat("RogueMaskD",   "#1f232a", metallic=0.00, roughness=0.88, mobile_mat_type=0)
    mat_jerkin  = make_pbr_mat("RogueJerkin",  "#2b3038", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_jerkin_d= make_pbr_mat("RogueJerkinD", "#20242c", metallic=0.02, roughness=0.76, mobile_mat_type=0)
    mat_leather = make_pbr_mat("RogueLeather", "#503622", metallic=0.02, roughness=0.68, mobile_mat_type=0)
    mat_leather_d=make_pbr_mat("RogueLeatherD","#3b2618", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_boots   = make_pbr_mat("RogueBoots",   "#4a3423", metallic=0.02, roughness=0.70, mobile_mat_type=0)
    mat_boot_cf = make_pbr_mat("RogueBootCuff","#5c412b", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_sole    = make_pbr_mat("RogueSole",    "#1d1713", metallic=0.00, roughness=0.86, mobile_mat_type=0)
    mat_gloves  = make_pbr_mat("RogueGloves",  "#34251a", metallic=0.02, roughness=0.72, mobile_mat_type=0)
    mat_rope    = make_pbr_mat("RogueRope",    "#9e865e", metallic=0.00, roughness=0.88, mobile_mat_type=0)
    mat_brass   = make_pbr_mat("RogueBrass",   "#a4823e", metallic=0.80, roughness=0.34, mobile_mat_type=1)
    mat_blade   = make_pbr_mat("RogueBlade",   "#8b95a2", metallic=0.86, roughness=0.26, coat=0.12, mobile_mat_type=1)
    mat_steel_d = make_pbr_mat("RogueSteelD",  "#525a66", metallic=0.80, roughness=0.38, mobile_mat_type=1)

    # 2. Realistic Painted Upper Face (eyes/brows/skin) + Dark Charcoal Tunic & Trousers UV Texture!
    c_tunic = hex_rgb01("#282d35")
    c_pants = hex_rgb01("#2d3139")
    c_glove = hex_rgb01("#34251a")
    c_mask  = hex_rgb01("#21252c")
    c_skin  = hex_rgb01("#cfa282")
    c_skins = hex_rgb01("#a8785c")
    c_brow  = hex_rgb01("#1a171b")
    c_hair  = hex_rgb01("#1a181c")

    def paint_rogue(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_tunic
        legs = Z < 0.94
        weave = 0.94 + 0.08 * np.sin(X * 220.0) * np.sin(Z * 220.0)
        rgb[legs] = c_pants * weave[legs, None]
        hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        rgb[hands] = c_glove

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        rgb[is_head] = c_skin
        front = is_head & (Y < -0.055)
        eye_sh_l = front & (((X - 0.032) / 0.022) ** 2 + ((Z - 1.576) / 0.013) ** 2 < 1.0)
        eye_sh_r = front & (((X + 0.032) / 0.022) ** 2 + ((Z - 1.576) / 0.013) ** 2 < 1.0)
        rgb[eye_sh_l | eye_sh_r] = c_skin * 0.78 + c_skins * 0.22

        ax = np.abs(X)
        brow_z = 1.589 + 0.006 * np.clip((ax - 0.014) / 0.034, 0.0, 1.0)
        brow_m = front & (ax > 0.008) & (ax < 0.054) & (np.abs(Z - brow_z) < 0.0046)
        rgb[brow_m] = c_brow

        hair_bg = is_head & ((Z > 1.628) | ((Y > -0.045) & (Z > 1.500)))
        rgb[hair_bg] = c_hair

        mask_zone = (Z < 1.558 - 0.16 * np.abs(X)) & (Z > 1.365)
        rgb[mask_zone] = c_mask
        return rgb

    hero.paint_body_uv_texture("fantasy_rogue", paint_rogue, res=1024, roughness=0.76, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#eceae4", iris_hex="#4e3b27", pupil_hex="#0c0a0a")

    # 3. Layered Swept Medieval Hair + Slim Folded Cloth Face-Mask + Tailored Draped Neck Cowl!
    _build_rogue_swept_hair(hero, mat_hair)
    _build_rogue_mask_and_cowl(hero, mat_mask, mat_mask_d)

    # 4. Richer Dark-Slate Leather Jerkin + Quilted Layered Shoulder Guards + 4 Brass Chest Buckles!
    hero.extract_shell(
        "RogueJerkin",
        lambda rx, ry, rz, fs: (
            ((0.955 <= rz <= 1.380) and (fs in (1, 19)))
            or ((fs in (20, 21)) and (rz >= 1.11))
            or ((fs in (11, 12)) and (rz >= 1.035))
        ),
        mat_jerkin,
        offset=0.006,
        thickness=0.009,
        smooth_iters=3,
    )
    # Two-tier layered quilted/stitched dark-slate leather shoulder guards + brass studs!
    hero.extract_shell(
        "RogueShoulderTier1",
        lambda rx, ry, rz, fs: (fs in (1, 20, 21)) and (1.280 <= rz <= 1.395) and (abs(rx) > 0.112) and (abs(rx) < 0.255),
        mat_jerkin_d,
        offset=0.011,
        thickness=0.009,
        smooth_iters=3,
    )
    hero.extract_shell(
        "RogueShoulderTier2",
        lambda rx, ry, rz, fs: (fs in (20, 21)) and (1.225 <= rz <= 1.310) and (abs(rx) > 0.155) and (abs(rx) < 0.275),
        mat_leather_d,
        offset=0.010,
        thickness=0.008,
        smooth_iters=2,
    )
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        sh_h, _, _ = hero.get_bone_rest_info(f"uarm.{side}")
        for ri, (y_off, z_off) in enumerate(((-0.044, -0.016), (0.0, -0.008), (0.044, -0.016))):
            hero.attach_rigid_to_bone(
                add_sphere_part(
                    f"RogueShoulderStud_{side}_{ri}",
                    sh_h + Vector((sgn * 0.062 * hs, y_off * hs, z_off * hs)),
                    0.0062 * hs, mat_brass, segs=7, rings=5,
                ),
                f"uarm_deltoid.{side}",
            )

    # Raised Vertical Chest Placket Seam + Crisp Row of 4 Brass Buckle Straps Down the Chest!
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "RogueChestPlacket",
            Vector((0.0, -0.129 * hs, 1.138 * hs)),
            (0.042 * hs, 0.012 * hs, 0.255 * hs),
            None, mat_jerkin_d, bevel=0.003,
        ),
        "chest",
    )
    for ci, cz in enumerate((1.248, 1.186, 1.124, 1.062)):
        bn = "chest" if cz > 1.13 else "spine"
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"RogueJerkinStrap_{ci}",
                Vector((0.0, -0.135 * hs, cz * hs)),
                (0.096 * hs, 0.015 * hs, 0.017 * hs),
                None, mat_leather, bevel=0.003,
            ),
            bn,
        )
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"RogueJerkinBuckle_{ci}",
                Vector((0.0, -0.144 * hs, cz * hs)),
                (0.024 * hs, 0.010 * hs, 0.022 * hs),
                None, mat_brass, bevel=0.002,
            ),
            bn,
        )

    # Diagonal Weathered Brown Leather Chest Baldric (R shoulder -> L waist) + Brass Buckle + 3 Throwing-Knife Hilts!
    hero.extract_shell(
        "RogueBaldric",
        lambda rx, ry, rz, fs: (
            (fs in (1, 19))
            and (0.975 <= rz <= 1.385)
            and (abs((rz - 1.175) + rx * 1.18) < 0.044)
        ),
        mat_leather,
        offset=0.014,
        thickness=0.009,
        smooth_iters=2,
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "RogueBaldricBuckle",
            Vector((-0.052 * hs, -0.150 * hs, 1.235 * hs)),
            (0.044 * hs, 0.018 * hs, 0.036 * hs),
            rot_deg(8, -46, 0), mat_brass, bevel=0.003,
        ),
        "chest",
    )

    # 3 Small Sculpted Throwing-Knife Hilts tucked neatly into sheath loops along the diagonal chest baldric!
    tk_specs = [
        # (x_m, y_m, z_m) stepped cleanly below the neck cowl along the diagonal baldric!
        (-0.056, -0.156, 1.224),
        ( 0.008, -0.154, 1.158),
        ( 0.066, -0.142, 1.094),
    ]
    for ki, (kx, ky, kz) in enumerate(tk_specs):
        bn = "chest" if kz > 1.13 else "spine"
        k_pos = Vector((kx * hs, ky * hs, kz * hs))
        k_rot = rot_deg(12, 34, 8)  # angled diagonally ready for quick cross-draw!
        # Stitched leather knife holster pocket
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"RogueThrowSheath_{ki}",
                k_pos + k_rot @ Vector((0.0, 0.0, -0.022 * hs)),
                (0.020 * hs, 0.014 * hs, 0.038 * hs),
                k_rot, mat_leather_d, bevel=0.002,
            ),
            bn,
        )
        # Wrapped slim throwing-knife grip protruding cleanly out of sheath
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(
                f"RogueThrowGrip_{ki}",
                k_pos + k_rot @ Vector((0.0, 0.0, 0.016 * hs)),
                0.0072 * hs, 0.0062 * hs, 0.044 * hs,
                k_rot, mat_steel_d, segs=8, bevel=0.001, smooth=False,
            ),
            bn,
        )
        # Crisp steel/brass throwing-knife pommel ring!
        hero.attach_rigid_to_bone(
            add_faceted_cylinder(
                f"RogueThrowRing_{ki}",
                k_pos + k_rot @ Vector((0.0, 0.0, 0.044 * hs)),
                0.0115 * hs, 0.0115 * hs, 0.006 * hs,
                k_rot @ rot_deg(90, 0, 0), mat_brass, segs=10, bevel=0.001, smooth=True,
            ),
            bn,
        )

    # Brown Leather Forearm Bracers + Wrapped Leather Upper-Forearm Bindings + Dark Gloves!
    hero.extract_shell(
        "RogueBracers",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.905 <= rz <= 1.050),
        mat_leather,
        offset=0.0075,
        thickness=0.009,
        cuff_z_band=(1.012, 1.050),
        cuff_flare=0.008,
        smooth_iters=2,
    )
    # Wrapped dark leather forearm bindings right above the bracers (2 distinct strapped wraps per arm!)
    hero.extract_shell(
        "RogueArmWrap_Lo",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (1.052 <= rz <= 1.078),
        mat_leather_d,
        offset=0.0105,
        thickness=0.0075,
        smooth_iters=2,
    )
    hero.extract_shell(
        "RogueArmWrap_Hi",
        lambda rx, ry, rz, fs: (fs in (11, 12, 20, 21)) and (1.084 <= rz <= 1.112),
        mat_leather,
        offset=0.010,
        thickness=0.0075,
        smooth_iters=2,
    )
    hero.extract_shell(
        "RogueGloves",
        lambda rx, ry, rz, fs: (fs in FS_HAND_L_ALL) or (fs in FS_HAND_R_ALL),
        mat_gloves,
        offset=0.0035,
        thickness=0.0055,
        smooth_iters=2,
    )

    # Broad Brown Leather Waist Belt + Brass Buckle + Hip Pouches
    hero.extract_shell(
        "RogueBelt",
        lambda rx, ry, rz, fs: (0.930 <= rz <= 0.992) and (abs(rx) < 0.185),
        mat_leather,
        offset=0.012,
        thickness=0.012,
        smooth_iters=2,
    )
    ph, pt, _ = hero.get_bone_rest_info("pelvis")
    belt_z = ph.z + (pt.z - ph.z) * 0.90
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "RogueBeltBuckle",
            Vector((0.0, -0.130 * hs, belt_z)),
            (0.058 * hs, 0.022 * hs, 0.052 * hs),
            None, mat_brass, bevel=0.004,
        ),
        "pelvis",
    )
    for pi, (ang_d, pw, ph_b) in enumerate(((-74, 0.048, 0.068), (-138, 0.054, 0.066), (146, 0.050, 0.064))):
        a = math.radians(ang_d)
        p_pos = Vector((math.sin(a) * 0.162 * hs, -math.cos(a) * 0.124 * hs, belt_z - 0.024 * hs))
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"RoguePouch_{pi}",
                p_pos,
                (pw * hs, 0.034 * hs, ph_b * hs),
                rot_deg(0, 0, -ang_d), mat_leather, bevel=0.005,
            ),
            "pelvis",
        )

    # Leather Thigh Straps
    hero.extract_shell(
        "RogueThighStraps",
        lambda rx, ry, rz, fs: (fs in (23, 24)) and (0.610 <= rz <= 0.652),
        mat_leather,
        offset=0.007,
        thickness=0.008,
        smooth_iters=2,
    )

    # Weathered Brown Cuffed Medieval Boots with Folded-Down Leather Cuff Collars
    hero.build_fitted_boots(
        "RogueBoots",
        mat_boots,
        top_z=0.355,
        cuff_flare=0.026,
        sole_mat=mat_sole,
        trim_mat=mat_boot_cf,
        trim_band=0.062,
        armor_style=False,
    )

    # 5. Twin Curved Fuller-Bevel Medieval Daggers with S-Curved Brass Crossguards!
    hf_r = hero.get_hand_frame("R")
    for dobj in _build_curved_dagger("RogueDagger_R", hf_r, hs, mat_blade, mat_brass, mat_leather, reverse_grip=False, curve_sign=1.0, blade_len_m=0.40):
        hero.attach_rigid_to_bone(dobj, "hand.R")

    hf_l = hero.get_hand_frame("L")
    for dobj in _build_curved_dagger("RogueDagger_L", hf_l, hs, mat_blade, mat_brass, mat_leather, reverse_grip=True, curve_sign=1.0, blade_len_m=0.36):
        hero.attach_rigid_to_bone(dobj, "hand.L")

    # 6. AGILE LOW COMBAT CROUCH POSE
    pose_angles = {
        "pelvis": (-15,  8, 0),
        "spine":  (-11,  6, 0),
        "chest":  (-9,   6, 0),
        "neck":   (14,  -8, 0),
        "head":   (18, -12, 0),
    }
    ik_targets = {
        "leg.L": {
            "target": ( 0.265 * hs, -0.055 * hs, 0.075 * hs),
            "pole":   ( 0.450 * hs, -0.580 * hs, 0.420 * hs),
        },
        "leg.R": {
            "target": (-0.265 * hs,  0.075 * hs, 0.075 * hs),
            "pole":   (-0.450 * hs, -0.460 * hs, 0.420 * hs),
        },
        "arm.R": {
            "target": (-0.435 * hs, -0.200 * hs, 0.890 * hs),
            "pole":   (-0.560 * hs,  0.180 * hs, 0.870 * hs),
            "hand_euler": (18.0, 14.0, 22.0),
        },
        "arm.L": {
            "target": ( 0.425 * hs, -0.135 * hs, 0.770 * hs),
            "pole":   ( 0.560 * hs,  0.240 * hs, 0.840 * hs),
            "hand_euler": (-10.0, 14.0, -18.0),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.025 * hs, -0.235 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"R": 52.0, "L": 36.0},
    )

    fL = bones["foot.L"]["head"]
    fR = bones["foot.R"]["head"]
    recenter_hero_xy(hero, bones, ((fL.x + fR.x) * 0.5, (fL.y + fR.y) * 0.5))

    # 7. POST-POSE SPLIT DARK LEATHER JERKIN SKIRT FLAPS + MULTI-STRAND COILED HEMP ROPE ON LEFT HIP!
    pel_t = bones["pelvis"]["tail"]
    waist_z = pel_t.z - 0.008
    leg_blockers = [hero.body] + [o for o in hero.all_objs if o.type == "MESH" and "Strap" in o.name]

    flap_specs = [
        ("FrontR", -80.0, -14.0, 0.210, Vector((-0.6, -0.8, 0.0))),
        ("FrontL",  14.0,  54.0, 0.205, Vector(( 0.6, -0.8, 0.0))),
        ("Back",   118.0, 246.0, 0.230, Vector(( 0.0,  1.0, 0.0))),
    ]
    for ftag, a0_d, a1_d, fdrop, bias in flap_specs:
        bm_f = bmesh.new()
        u_f, v_f = 8, 5
        f_grid = []
        for iv in range(v_f + 1):
            tv = iv / float(v_f)
            rx_f = 0.145 + 0.052 * (tv ** 0.9)
            ry_f = 0.115 + 0.044 * (tv ** 0.9)
            row = []
            for iu in range(u_f + 1):
                tu = iu / float(u_f)
                ang = math.radians(a0_d + (a1_d - a0_d) * tu)
                vx = pel_t.x + math.sin(ang) * rx_f
                vy = pel_t.y - math.cos(ang) * ry_f
                vz = waist_z - 0.012 - fdrop * tv
                row.append(bm_f.verts.new(Vector((vx, vy, vz))))
            f_grid.append(row)
        for iv in range(v_f):
            for iu in range(u_f):
                bm_f.faces.new((f_grid[iv][iu], f_grid[iv][iu + 1], f_grid[iv + 1][iu + 1], f_grid[iv + 1][iu]))
        fo = make_bmesh_obj(f"RogueJerkinFlap_{ftag}", bm_f, mat_jerkin, smooth=True)
        enforce_body_clearance(fo, leg_blockers, min_gap=0.014, push_bias=bias, smooth_iters=3, pin_top_z=waist_z - 0.022)
        solidify_and_apply(fo, 0.008, offset=1.0, smooth=True)
        hero.add_post_prop(fo)

    # Multi-Strand Twisted Coiled Hemp Rope hanging 100% OUTSIDE left hip (+X, slightly forward -Y)!
    rope_anchor = Vector((pel_t.x + 0.184, pel_t.y - 0.044, waist_z - 0.010))
    out_hip = Vector((0.82, -0.57, 0.0)).normalized()
    for ro in _build_coiled_hemp_rope("RogueHempRope", rope_anchor, out_hip, mat_rope, mat_leather):
        hero.add_post_prop(ro)

    # 8. Clean Circular Stone-and-Turf Miniature Base + Firm Sole Seating + Automatic Wash & 10.2k Mobile Export!
    base_objs, base_top_z = build_fantasy_base("Rogue", radius=0.44, height=0.090, style="stone_turf", seed=15)
    seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    all_objs = list(hero.all_objs) + base_objs

    export_and_verify_mini(
        "fantasy_rogue",
        all_objs,
        models_dir=MODELS_DIR,
        mobile_dir=MOBILE_DIR,
        audit_dir=AUDIT_DIR,
        mobile_target_tris=10200,
    )


if __name__ == "__main__":
    targets = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else {"knight", "rogue"}
    if "knight" in targets:
        build_fantasy_knight()
    if "rogue" in targets:
        build_fantasy_rogue()
    print("[DONE] minis_knight_rogue.py complete!")
