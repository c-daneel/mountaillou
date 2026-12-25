"""
MONTAILLOU TABLETOP RPG — Occitan Arcanist (fantasy_mage) & Relic Cleric (fantasy_cleric)
Blender 5.2.1 Studio-Collectible Round 2 Production Edition.

Upgraded Round 2 Sculpt & Detail Features:
  1. fantasy_mage   — Deep overhanging Gothic cowl hood framing a shadowed weathered face (zero
                      buzz-cut forehead cap!), sculpted layered cowl/shoulder drapery folds, deeper
                      pleated indigo outer robe & plum inner panel with muted-bronze edge piping,
                      ornate braided-cord brass frog-toggle clasps, detailed brass-bound hip grimoire
                      with occult sigil & crimson ribbon bookmark, organically gnarled/knotted oak
                      shepherd-hook staff with criss-crossed leather wrap & 4-corner mullioned iron
                      lantern glowing warm amber.
  2. fantasy_cleric — Naturally tapered close-cropped monastic tonsure hugging the skull cleanly
                      (zero temple earmuff step!), weathered older medieval face with forehead/cheek
                      age lines & furrowed brow, deeper pleated dark monastic cassock, draped
                      gold-trimmed amice, scapular stole with 3D embroidered Gothic cross motifs,
                      dangling wooden/brass rosary beads & cross on the braided hemp cincture,
                      upgraded 12-spike filigree Silver Sunburst Reliquary with luminous relic gem
                      core, and pierced Gothic brass censer on fine chain links with layered curling
                      incense smoke.
"""

import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from fantasy_shared import (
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
    StudioHero,
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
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


# ---------------------------------------------------------------------------
# Shared Posed Measurement & Sculpting Helpers
# ---------------------------------------------------------------------------

def _shift_bones_z(bones, dz):
    shift = Vector((0.0, 0.0, dz))
    for binfo in bones.values():
        binfo["head"] = binfo["head"] + shift
        binfo["tail"] = binfo["tail"] + shift
        m4 = binfo["matrix"].copy()
        m4.translation = m4.translation + shift
        binfo["matrix"] = m4


def _measure_feet_center_xy(hero):
    """Find the exact midpoint XY of the posed boots/feet so the figure stands centered on the base."""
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
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    return (cx, cy)


def _measure_posed_hand(hero, side="L"):
    """Measure exact posed world-space curled palm hollow, palm center, and across-palm grip axis."""
    me = hero.body.data
    palm_id = FINGER_SETS[side]["palm"]
    idx0_id = FINGER_SETS[side]["index"][0]
    pnk0_id = FINGER_SETS[side]["pinky"][0]
    mid1_id = FINGER_SETS[side]["middle"][1]
    rng1_id = FINGER_SETS[side]["ring"][1]
    thm1_id = FINGER_SETS[side]["thumb"][1]

    def _fs_pts(fs_ids):
        return [v.co.copy() for vi, v in enumerate(me.vertices) if (hero.vert_fs[vi] & fs_ids)]

    palm_pts = _fs_pts({palm_id})
    mid_pts = _fs_pts({mid1_id, rng1_id})
    thm_pts = _fs_pts({thm1_id})
    idx_pts = _fs_pts({idx0_id})
    pnk_pts = _fs_pts({pnk0_id})

    palm_c = sum(palm_pts, Vector()) / max(1, len(palm_pts))
    mid_c = sum(mid_pts, Vector()) / max(1, len(mid_pts)) if mid_pts else palm_c
    thm_c = sum(thm_pts, Vector()) / max(1, len(thm_pts)) if thm_pts else palm_c
    idx_c = sum(idx_pts, Vector()) / max(1, len(idx_pts)) if idx_pts else (palm_c + Vector((0, 0, 0.03)))
    pnk_c = sum(pnk_pts, Vector()) / max(1, len(pnk_pts)) if pnk_pts else (palm_c - Vector((0, 0, 0.03)))

    grip_center = palm_c * 0.44 + mid_c * 0.44 + thm_c * 0.12
    grip_axis = (idx_c - pnk_c)
    if grip_axis.length > 1e-5:
        grip_axis.normalize()
    else:
        grip_axis = Vector((0.0, 0.0, 1.0))

    return {
        "palm_center": palm_c,
        "grip_center": grip_center,
        "grip_axis": grip_axis,
        "mid_finger": mid_c,
        "thumb": thm_c,
    }


def _add_chain_link_mesh(bm, center, axis_dir, side_dir, length=0.017, width=0.0092, wire_r=0.0021, segs_loop=10, segs_tube=6):
    """Add one crisp stadium-shaped forged metallic chain link into an existing bmesh."""
    ax = axis_dir.normalized()
    sd = (side_dir - ax * side_dir.dot(ax))
    if sd.length < 1e-5:
        ref = Vector((1, 0, 0)) if abs(ax.x) < 0.85 else Vector((0, 1, 0))
        sd = (ref - ax * ref.dot(ax)).normalized()
    else:
        sd.normalize()
    nm = ax.cross(sd).normalized()

    half_l = max(0.0018, length * 0.5 - width * 0.5)
    rad_w = width * 0.5

    loop_pts = []
    for i in range(segs_loop):
        ang = 2.0 * math.pi * i / segs_loop
        ca, sa = math.cos(ang), math.sin(ang)
        u_a = ca * (half_l + rad_w)
        u_s = sa * rad_w
        loop_pts.append(center + ax * u_a + sd * u_s)

    rings = []
    n = len(loop_pts)
    for i in range(n):
        p_prev = loop_pts[(i - 1) % n]
        p_cur = loop_pts[i]
        p_next = loop_pts[(i + 1) % n]
        t_dir = (p_next - p_prev).normalized()
        out_dir = (p_cur - center)
        out_dir = (out_dir - t_dir * out_dir.dot(t_dir))
        if out_dir.length < 1e-5:
            out_dir = nm
        else:
            out_dir.normalize()
        binorm = t_dir.cross(out_dir).normalized()
        ring = []
        for k in range(segs_tube):
            a = 2.0 * math.pi * k / segs_tube
            v_pos = p_cur + out_dir * (math.cos(a) * wire_r) + binorm * (math.sin(a) * wire_r)
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    for i in range(n):
        ra = rings[i]
        rb = rings[(i + 1) % n]
        for k in range(segs_tube):
            nk = (k + 1) % segs_tube
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))


def _build_chain_along_curve(name, pts, mat, link_len=0.017, link_w=0.0092, wire_r=0.0021, step_frac=0.60):
    """Build interlocking alternating-angle sculpted metallic chain links along a 3D polyline."""
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + (pts[i] - pts[i - 1]).length)
    total_len = cum[-1]
    if total_len < 1e-4:
        return None
    step = max(0.006, link_len * step_frac)
    n_links = max(2, int(round(total_len / step)))

    def sample_pt(s):
        s = max(0.0, min(total_len, s))
        for i in range(len(cum) - 1):
            if cum[i] <= s <= cum[i + 1]:
                seg_l = max(1e-6, cum[i + 1] - cum[i])
                t = (s - cum[i]) / seg_l
                return pts[i].lerp(pts[i + 1], t)
        return pts[-1].copy()

    bm = bmesh.new()
    ref_side = Vector((1.0, 0.0, 0.0))
    for i in range(n_links):
        s0 = (i + 0.5) * (total_len / n_links)
        p_c = sample_pt(s0)
        p_a = sample_pt(max(0.0, s0 - step * 0.4))
        p_b = sample_pt(min(total_len, s0 + step * 0.4))
        ax = (p_b - p_a)
        if ax.length < 1e-5:
            ax = Vector((0.0, 0.0, -1.0))
        else:
            ax.normalize()
        side = (ref_side - ax * ref_side.dot(ax))
        if side.length < 1e-4:
            side = (Vector((0.0, 1.0, 0.0)) - ax * ax.y).normalized()
        else:
            side.normalize()
        if i % 2 == 1:
            side = ax.cross(side).normalized()
        _add_chain_link_mesh(bm, p_c, ax, side, length=link_len, width=link_w, wire_r=wire_r)

    return make_bmesh_obj(name, bm, mat, smooth=True)


def _build_split_over_robe(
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
    gap_top_deg=11.0,
    gap_bot_deg=33.0,
    pleats=10,
    pleat_amp=0.021,
):
    """
    Build a deeply pleated open-front split medieval scholar's over-robe skirt wrapping cleanly around
    sides & back with rich multi-harmonic vertical folds + optional muted-bronze/gold piped trim
    along BOTH open front split edges and the bottom hem!
    """
    u_segs = 38
    v_segs = 14
    bm = bmesh.new()
    grid = []

    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        flare = tv ** 1.12
        rx = top_rx + (bot_rx - top_rx) * flare
        ry = top_ry + (bot_ry - top_ry) * flare
        half_gap = math.radians(gap_top_deg + (gap_bot_deg - gap_top_deg) * (tv ** 0.92))
        a_start = -math.pi * 0.5 + half_gap
        a_end = 1.5 * math.pi - half_gap
        row = []
        for iu in range(u_segs + 1):
            tu = iu / float(u_segs)
            ang = a_start + (a_end - a_start) * tu
            edge_w = min(1.0, min(tu, 1.0 - tu) * 5.5)
            fold1 = math.sin(tu * math.pi * pleats) * pleat_amp
            fold2 = math.cos(tu * math.pi * (pleats * 0.5 + 1.0) + 0.5) * (pleat_amp * 0.35)
            fold = (fold1 + fold2) * (tv ** 1.02) * (0.28 + 0.72 * edge_w)
            hem_lift = 0.011 * (1.0 - edge_w) * (tv ** 1.5)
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
        min_gap=0.023,
        push_bias=Vector((0.0, 0.0, 0.0)),
        smooth_iters=4,
        pin_top_z=waist_z - 0.025,
    )

    # Capture cleared open-front split edges & bottom hem BEFORE solidify so bronze piping hugs 100% flush!
    edge_left_pts = []
    edge_right_pts = []
    hem_pts = []
    stride = u_segs + 1
    verts = obj.data.vertices
    for iv in range(v_segs + 1):
        p_l = verts[iv * stride + 0].co.copy()
        p_r = verts[iv * stride + u_segs].co.copy()
        out_l = Vector((p_l.x - pel_center.x, p_l.y - pel_center.y, 0.0)).normalized()
        out_r = Vector((p_r.x - pel_center.x, p_r.y - pel_center.y, 0.0)).normalized()
        edge_left_pts.append(p_l + out_l * 0.010)
        edge_right_pts.append(p_r + out_r * 0.010)
    for iu in range(u_segs + 1):
        p_h = verts[v_segs * stride + iu].co.copy()
        out_h = Vector((p_h.x - pel_center.x, p_h.y - pel_center.y, 0.0)).normalized()
        hem_pts.append(p_h + out_h * 0.010 + Vector((0.0, 0.0, 0.004)))

    solidify_and_apply(obj, 0.012, offset=1.0, smooth=True)

    out = [obj]
    if piping_mat is not None:
        for lbl, epts in (("EdgeL", edge_left_pts), ("EdgeR", edge_right_pts)):
            bm_e = bmesh.new()
            loft_tube(bm_e, epts, [0.0052] * len(epts), segs=6)
            out.append(make_bmesh_obj(f"{name}_Piping_{lbl}", bm_e, piping_mat, smooth=True))
        bm_h = bmesh.new()
        loft_tube(bm_h, hem_pts, [0.0058] * len(hem_pts), segs=6)
        out.append(make_bmesh_obj(f"{name}_Piping_Hem", bm_h, piping_mat, smooth=True))

    return out


def _build_draped_shoulder_capelet(
    name,
    neck_pos,
    sh_L,
    sh_R,
    chest_pos,
    body_objs,
    mat_cloth,
    mat_trim=None,
    front_drop=0.22,
    side_drop=0.19,
    back_drop=0.23,
    front_v_drop=0.055,
    collar_r=0.066,
    outer_rx=0.235,
    outer_ry=0.168,
    fold_amp=0.011,
    trim_radius=0.0068,
):
    """
    Build a smooth, richly pleated draped medieval shoulder cowl / amice / capelet wrapping cleanly around
    the neck, draping over deltoids & upper chest with sculpted radial cloth folds and optional 100%-flush
    embroidered trim cord along the bottom hem!
    """
    u_segs = 36
    v_segs = 12
    sh_mid = (sh_L + sh_R) * 0.5
    neck_c = Vector((neck_pos.x * 0.6 + sh_mid.x * 0.4, neck_pos.y * 0.6 + sh_mid.y * 0.4, neck_pos.z + 0.015))
    sh_hw = max(0.18, (sh_L - sh_R).length * 0.5 + 0.075)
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
            ry_front = collar_r * 0.95 + (outer_ry * 0.92 - collar_r * 0.95) * (tv ** 0.78)
            ry_back = collar_r * 0.95 + (outer_ry * 1.06 - collar_r * 0.95) * (tv ** 0.76)
            ry = ry_front if sa < 0 else ry_back

            drop_target = side_drop * (is_side ** 2) + front_drop * (is_front ** 2) + back_drop * (is_back ** 2)
            drop_target += front_v_drop * (is_front ** 3.2)
            # Multi-harmonic draped medieval wool pleats catching crevice AO & drybrush!
            fold = (
                math.sin(ang * 8.0 + 0.3) * fold_amp
                + math.cos(ang * 13.0 - 0.6) * (fold_amp * 0.35)
            ) * (tv ** 1.15)
            # Concentric cowl collar folds near the neck
            collar_ripple = math.sin(tv * math.pi * 3.0) * 0.0055 * (1.0 - tv * 0.55)
            neck_dip = -0.024 * (is_front ** 2.2) * (1.0 - tv)
            z_val = neck_c.z + neck_dip - drop_target * (tv ** 1.18) + collar_ripple * 0.45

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
        min_gap=0.028,
        push_bias=Vector((0.0, 0.0, 0.030)),
        smooth_iters=4,
        pin_top_z=neck_c.z - 0.018,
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
                if dot > 0.968 and p.z < best_z:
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


# ===========================================================================
# 1. FANTASY MAGE — OCCITAN ARCANIST / HEDGE-MAGE (ROUND 2 STUDIO DETAIL)
# ===========================================================================

def _build_mage_gothic_hood(hero, hb, mat_hood):
    """
    Build a deep overhanging 14th-century Gothic pointed medieval cowl hood:
    - Front brow lip dips LOW and FORWARD right over the upper forehead (completely hiding the
      buzz-cut hairline and casting authentic wizard hood shadow over the brow!),
    - Full crown clearance over the back skull (zero skull poke-through!),
    - Layered sculpted drapery folds around the cowl & cheeks flowing seamlessly into the shoulder mantle!
    """
    sc = hero.total_scale
    hw = hb["width"] * 0.5
    hh = hb["height"]
    eye_z = hb["eye_z"]
    front_y = hb["min_y"]
    back_y = hb["max_y"]

    u_segs = 34
    v_segs = 16
    bm = bmesh.new()
    grid = []

    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        row = []
        for iu in range(u_segs + 1):
            tu = (iu / float(u_segs)) * 2.0 - 1.0
            au = abs(tu)
            arch_ang = tu * math.radians(155.0)
            sx = math.sin(arch_ang)
            cz = math.cos(arch_ang)

            # Dramatic pointed Gothic brow peak projecting FORWARD & slightly LOWER over forehead!
            center_w = (1.0 - min(1.0, au * 2.1)) ** 1.7
            brow_peak_z = 0.015 * sc * ((1.0 - min(1.0, au * 2.6)) ** 2.2) * (1.0 - 0.55 * tv)
            # Pull front lip (tv < 0.28) LOW over the upper forehead so ZERO buzz-cut forehead cap shows!
            front_lip_w = (1.0 - min(1.0, tv / 0.30)) ** 1.25
            brow_overhang_drop = -0.064 * sc * (max(0.0, cz) ** 1.15) * front_lip_w
            brow_peak_fwd = -0.040 * sc * center_w * ((1.0 - tv) ** 1.20)

            if tv < 0.18:
                lt = tv / 0.18
                rad_x = hw * (1.07 + 0.08 * math.sin(lt * math.pi * 0.5))
                rad_z = hh * (0.43 + 0.055 * math.sin(lt * math.pi * 0.5))
            else:
                bt = (tv - 0.18) / 0.82
                gather = 1.0 - 0.72 * (bt ** 2.55)
                rad_x = hw * 1.15 * gather
                crown_arch = 0.068 * math.sin(bt * math.pi) * max(0.0, cz)
                rad_z = hh * (0.485 + crown_arch) * (0.36 + 0.64 * gather)

            x = sx * rad_x
            if au > 0.68:
                neck_t = (au - 0.68) / 0.32
                x *= (1.0 - 0.13 * neck_t * (1.0 - 0.45 * tv))

            z_center = eye_z + 0.002 * sc - 0.022 * sc * (tv ** 1.45)
            z = z_center + cz * rad_z + brow_peak_z + brow_overhang_drop
            if cz < -0.05:
                z -= abs(cz + 0.05) * (0.092 * sc * (1.0 - 0.20 * (tv ** 1.6)))
            if tv > 0.28 and cz < 0.15:
                back_drape = ((tv - 0.28) / 0.72) * max(0.0, 0.15 - cz)
                z -= 0.075 * sc * back_drape

            y_front = front_y - 0.034 * sc + 0.038 * sc * (au ** 1.45) + brow_peak_fwd
            y_back = back_y + 0.064 * sc
            y = y_front + (y_back - y_front) * (tv ** 0.86)

            # Richer sculpted medieval cowl folds rippling along cheeks & back drapery!
            fold = (
                math.sin(tu * math.pi * 5.0 + tv * 2.4) * 0.0068 * sc
                + math.cos(tv * math.pi * 4.5) * 0.0046 * sc
            ) * math.sin(tv * math.pi) * (0.22 + 0.78 * au)
            x += (1.0 if tu >= 0 else -1.0) * fold * 0.78
            y += fold * 0.45

            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    rear_c = sum((v.co for v in grid[-1]), Vector()) / len(grid[-1])
    rear_tip = bm.verts.new(rear_c + Vector((0.0, 0.018 * sc, -0.014 * sc)))
    for iu in range(u_segs):
        bm.faces.new((grid[-1][iu], grid[-1][iu + 1], rear_tip))

    hood = make_bmesh_obj("MageHood", bm, mat_hood, smooth=True)
    solidify_and_apply(hood, 0.013 * sc, offset=1.0, subsurf=1, smooth=True)
    hero.attach_rigid_to_bone(hood, "head")
    return hood


def _build_mage_grimoire(name, hip_pos, belt_anchor, mat_leather, mat_pages, mat_brass, mat_strap, mat_ribbon):
    """
    Sculpt an ornate brass-bound medieval leather grimoire with front & back brass corner brackets,
    raised spine ribs, embossed occult diamond/star sigil + center boss, brass edge clasp,
    and a flowing crimson woven ribbon bookmark dangling cleanly from the bottom of the pages!
    """
    objs = []
    rot_e = rot_deg(10, -14, -22)
    rot_m = rot_e.to_3x3()

    def _xf(local_p):
        return hip_pos + rot_m @ Vector(local_p)

    bw, bt, bh = 0.126, 0.040, 0.154
    objs.append(add_faceted_box(
        f"{name}_Pages",
        _xf((0.004, 0.0, 0.0)),
        (bw - 0.014, bt - 0.012, bh - 0.014),
        rot_e, mat_pages, bevel=0.002,
    ))
    for sgn_y, lbl in ((-1.0, "Front"), (1.0, "Back")):
        objs.append(add_faceted_box(
            f"{name}_Cover_{lbl}",
            _xf((0.0, sgn_y * (bt * 0.44), 0.0)),
            (bw, 0.009, bh),
            rot_e, mat_leather, bevel=0.002,
        ))
    objs.append(add_faceted_box(
        f"{name}_Spine",
        _xf((-bw * 0.48, 0.0, 0.0)),
        (0.013, bt + 0.005, bh + 0.002),
        rot_e, mat_leather, bevel=0.003,
    ))
    # 4 sculpted brass spine ribs
    for rz in (-0.052, -0.017, 0.017, 0.052):
        objs.append(add_faceted_box(
            f"{name}_SpineBand_{rz:.2f}",
            _xf((-bw * 0.48, 0.0, rz)),
            (0.017, bt + 0.011, 0.0095),
            rot_e, mat_brass, bevel=0.002,
        ))
    # Brass corner brackets on BOTH front & back covers (wrapping around edges!)
    for sgn_y, flbl in ((-1.0, "F"), (1.0, "B")):
        for cx_s in (-1.0, 1.0):
            for cz_s in (-1.0, 1.0):
                objs.append(add_faceted_box(
                    f"{name}_Corner_{flbl}_{cx_s:.0f}_{cz_s:.0f}",
                    _xf((cx_s * (bw * 0.41), sgn_y * (bt * 0.49), cz_s * (bh * 0.41))),
                    (0.026, 0.0085, 0.026),
                    rot_e, mat_brass, bevel=0.002,
                ))
    # Embossed occult sigil on front cover: outer diamond frame + inner square + raised center brass boss
    objs.append(add_faceted_box(
        f"{name}_SigilOuter",
        _xf((0.002, -bt * 0.51, 0.0)),
        (0.044, 0.006, 0.044),
        (rot_m @ rot_deg(0, 45, 0).to_3x3()),
        mat_brass, bevel=0.0018,
    ))
    objs.append(add_faceted_box(
        f"{name}_SigilInner",
        _xf((0.002, -bt * 0.53, 0.0)),
        (0.032, 0.006, 0.032),
        rot_e, mat_brass, bevel=0.0018,
    ))
    objs.append(add_sphere_part(
        f"{name}_SigilBoss",
        _xf((0.002, -bt * 0.56, 0.0)),
        0.010, mat_brass, segs=10, rings=8, scale_vec=(1.0, 0.55, 1.0), rot_mat=rot_m,
    ))
    # Brass fore-edge clasp + small strap tongue
    objs.append(add_faceted_box(
        f"{name}_Clasp",
        _xf((bw * 0.49, 0.0, 0.0)),
        (0.014, bt + 0.012, 0.024),
        rot_e, mat_brass, bevel=0.002,
    ))
    # Hanging crimson woven ribbon bookmark emerging from bottom of pages!
    rib_pts = [
        _xf((0.012, -0.002, -bh * 0.44)),
        _xf((0.016, -0.008, -bh * 0.44 - 0.030)),
        _xf((0.008, -0.014, -bh * 0.44 - 0.062)),
        _xf((0.018, -0.018, -bh * 0.44 - 0.092)),
    ]
    bm_r = bmesh.new()
    loft_tube(bm_r, rib_pts, [0.008, 0.0085, 0.008, 0.0055], segs=6, aspect_x=1.55, aspect_y=0.32)
    objs.append(make_bmesh_obj(f"{name}_BookmarkRibbon", bm_r, mat_ribbon, smooth=True))

    # Leather suspension straps curving tightly FROM top of book directly INTO waist belt!
    for sx in (-0.028, 0.028):
        p0 = _xf((sx, 0.0, bh * 0.46))
        p2 = belt_anchor + Vector((sx * 0.65, 0.0, 0.005))
        p1 = p0.lerp(p2, 0.52) + Vector((-0.008, -0.012, 0.004))
        bm_s = bmesh.new()
        loft_tube(bm_s, [p0, p1, p2], [0.0085, 0.0085, 0.0085], segs=6, aspect_x=1.4, aspect_y=0.45)
        objs.append(make_bmesh_obj(f"{name}_Strap_{sx:.2f}", bm_s, mat_strap, smooth=True))

    return objs


def _build_mage_lantern_staff(hand_grip, base_top_z, mat_wood, mat_wrap, mat_iron, mat_brass, mat_glow):
    """
    Build an organically gnarled/knotted carved oak shepherd-hook lantern staff gripped vertically in
    hand.L, planted firmly on the base with criss-crossed wrapped leather grip, brass ferrules,
    and a detailed 4-corner mullioned iron lantern cage glowing warm amber!
    """
    objs = []
    gx, gy, gz = hand_grip.x, hand_grip.y, hand_grip.z
    bot_x = max(-0.34, min(0.34, gx + 0.014))
    bot_y = max(-0.32, min(0.32, gy + 0.008))
    bot_z = base_top_z - 0.005

    # 1. Organically gnarled, knotted oak shaft with spiral bark fluting!
    pts = []
    rads = []
    n_low = 16
    for i in range(n_low):
        t = i / float(n_low - 1)
        px = bot_x + (gx - bot_x) * t + math.sin(t * math.pi * 2.8) * 0.014 * (1.0 - t * 0.85)
        py = bot_y + (gy - bot_y) * t + math.cos(t * math.pi * 2.1) * 0.010 * (1.0 - t * 0.85)
        pz = bot_z + (gz - bot_z) * t
        # Knotted root flare at bottom + organic wood burls along shaft
        burl = 0.0036 * (math.sin(t * math.pi * 7.0) ** 2) * (1.0 - 0.65 * t)
        r = 0.027 - 0.007 * t + burl
        pts.append(Vector((px, py, pz)))
        rads.append(r)

    hook_offsets = [
        ( 0.002,  0.000, 0.08, 0.021),
        ( 0.020, -0.009, 0.18, 0.025),
        ( 0.012,  0.007, 0.28, 0.028),
        (-0.014, -0.006, 0.38, 0.029),
        (-0.032,  0.003, 0.49, 0.030),
        (-0.016,  0.005, 0.59, 0.028),
        ( 0.034,  0.000, 0.67, 0.026),
        ( 0.092, -0.004, 0.70, 0.024),
        ( 0.142, -0.006, 0.66, 0.021),
        ( 0.164, -0.006, 0.60, 0.017),
        ( 0.148, -0.005, 0.54, 0.012),
    ]
    for dx, dy, dz, r in hook_offsets:
        pts.append(Vector((gx + dx, gy + dy, gz + dz)))
        rads.append(r)

    # Custom gnarled fluted oak loft (organic twisting bark ridges catch ink-wash & drybrush!)
    bm_st = bmesh.new()
    segs = 12
    n_p = len(pts)
    tans = []
    for i in range(n_p):
        t = (pts[min(n_p - 1, i + 1)] - pts[max(0, i - 1)])
        tans.append(t.normalized() if t.length > 1e-6 else Vector((0, 0, 1)))
    ax = Vector((1, 0, 0))
    ax = (ax - tans[0] * ax.dot(tans[0])).normalized()
    ay = tans[0].cross(ax).normalized()
    rings = []
    for i, (pt, rad, td) in enumerate(zip(pts, rads, tans)):
        if i > 0:
            q = tans[i - 1].rotation_difference(td)
            ax = (q @ ax)
            ax = (ax - td * ax.dot(td)).normalized()
            ay = td.cross(ax).normalized()
        twist = i * 0.36
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            bark = 1.0 + 0.11 * math.sin(a * 4.0 + twist) + 0.06 * math.cos(a * 3.0 - twist * 0.7)
            ring.append(bm_st.verts.new(pt + ax * (math.cos(a) * rad * bark) + ay * (math.sin(a) * rad * bark)))
        rings.append(ring)
    for ri in range(n_p - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_st.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_st.faces.new(list(reversed(rings[0])))
    bm_st.faces.new(rings[-1])
    objs.append(make_bmesh_obj("MageStaff_Wood", bm_st, mat_wood, smooth=True))

    # Gnarled wood branch spurs & knot burls near the upper crook bend!
    spur1_pts = [
        Vector((gx - 0.024, gy + 0.003, gz + 0.45)),
        Vector((gx - 0.062, gy + 0.011, gz + 0.51)),
        Vector((gx - 0.082, gy + 0.016, gz + 0.57)),
    ]
    bm_sp1 = bmesh.new()
    loft_tube(bm_sp1, spur1_pts, [0.019, 0.013, 0.005], segs=8)
    objs.append(make_bmesh_obj("MageStaff_BranchSpur1", bm_sp1, mat_wood, smooth=True))

    spur2_pts = [
        Vector((gx + 0.014, gy - 0.004, gz + 0.25)),
        Vector((gx + 0.044, gy - 0.014, gz + 0.29)),
        Vector((gx + 0.056, gy - 0.018, gz + 0.32)),
    ]
    bm_sp2 = bmesh.new()
    loft_tube(bm_sp2, spur2_pts, [0.014, 0.009, 0.004], segs=7)
    objs.append(make_bmesh_obj("MageStaff_BranchSpur2", bm_sp2, mat_wood, smooth=True))

    # Iron butt ferrule at base + Brass collar rings & criss-crossed wrapped leather handgrip!
    objs.append(add_faceted_cylinder(
        "MageStaff_IronFoot",
        Vector((bot_x, bot_y, bot_z + 0.026)),
        0.029, 0.026, 0.052,
        None, mat_iron, segs=10, bevel=0.002, smooth=True,
    ))
    for dz_f in (-0.072, 0.072):
        objs.append(add_faceted_cylinder(
            f"MageStaff_BrassFerrule_{dz_f:.2f}",
            Vector((gx, gy, gz + dz_f)),
            0.025, 0.025, 0.012,
            None, mat_brass, segs=12, bevel=0.002, smooth=True,
        ))
    # Helical sculpted wrapped leather grip bands around hand.L
    bm_wr = bmesh.new()
    w_pts = []
    for k in range(25):
        t = k / 24.0
        ang = t * 4.0 * 2.0 * math.pi
        w_pts.append(Vector((gx + math.cos(ang) * 0.0225, gy + math.sin(ang) * 0.0225, gz - 0.064 + 0.128 * t)))
    loft_tube(bm_wr, w_pts, [0.0068] * len(w_pts), segs=6)
    objs.append(make_bmesh_obj("MageStaff_LeatherWrap", bm_wr, mat_wrap, smooth=True))

    # 2. Detailed 4-Corner Mullioned Iron Lantern suspended beneath the crooked hook tip!
    hook_hang = Vector((gx + 0.140, gy - 0.005, gz + 0.580))
    bm_ring = bmesh.new()
    _add_chain_link_mesh(bm_ring, hook_hang - Vector((0, 0, 0.020)), Vector((0, 0, -1)), Vector((1, 0, 0)), length=0.030, width=0.017, wire_r=0.0032)
    _add_chain_link_mesh(bm_ring, hook_hang - Vector((0, 0, 0.044)), Vector((0, 0, -1)), Vector((0, 1, 0)), length=0.026, width=0.015, wire_r=0.0030)
    objs.append(make_bmesh_obj("MageLantern_HookChain", bm_ring, mat_iron, smooth=True))

    lan_top_z = hook_hang.z - 0.058
    lan_c = Vector((hook_hang.x, hook_hang.y, lan_top_z - 0.088))
    objs.append(add_sphere_part("MageLantern_Finial", Vector((lan_c.x, lan_c.y, lan_top_z + 0.008)), 0.012, mat_brass, segs=10, rings=8))
    objs.append(add_faceted_cylinder(
        "MageLantern_Chimney",
        Vector((lan_c.x, lan_c.y, lan_top_z - 0.008)),
        0.024, 0.016, 0.020,
        rot_deg(0, 0, 45), mat_iron, segs=4, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_cylinder(
        "MageLantern_Roof",
        Vector((lan_c.x, lan_c.y, lan_top_z - 0.030)),
        0.068, 0.020, 0.042,
        rot_deg(0, 0, 45), mat_iron, segs=4, bevel=0.002, smooth=False,
    ))
    objs.append(add_faceted_box(
        "MageLantern_UpperRim",
        Vector((lan_c.x, lan_c.y, lan_top_z - 0.052)),
        (0.098, 0.098, 0.013),
        None, mat_iron, bevel=0.002,
    ))
    # Warm glowing amber glass lantern core (emissive!)
    objs.append(add_faceted_cylinder(
        "MageLantern_GlowCore",
        Vector((lan_c.x, lan_c.y, lan_c.z - 0.012)),
        0.038, 0.043, 0.104,
        rot_deg(0, 0, 45), mat_glow, segs=4, bevel=0.004, smooth=False,
    ))
    # 4 corner iron cage posts + decorative corner finials + fine diagonal/cross iron mullions!
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            p_top = Vector((lan_c.x + sx * 0.043, lan_c.y + sy * 0.043, lan_top_z - 0.052))
            p_bot = Vector((lan_c.x + sx * 0.037, lan_c.y + sy * 0.037, lan_c.z - 0.066))
            bm_p = bmesh.new()
            loft_tube(bm_p, [p_top, p_bot], [0.0056, 0.0050], segs=6)
            objs.append(make_bmesh_obj(f"MageLantern_Post_{sx:.0f}_{sy:.0f}", bm_p, mat_iron, smooth=False))
            objs.append(add_sphere_part(
                f"MageLantern_CornerBall_{sx:.0f}_{sy:.0f}",
                p_top + Vector((sx * 0.004, sy * 0.004, 0.006)), 0.0065, mat_brass, segs=8, rings=6,
            ))
    # Thin horizontal iron cage mid-band framing the glowing amber glass
    objs.append(add_faceted_box(
        "MageLantern_MidBand",
        Vector((lan_c.x, lan_c.y, lan_c.z - 0.012)),
        (0.086, 0.086, 0.007),
        None, mat_iron, bevel=0.0015,
    ))
    objs.append(add_faceted_box(
        "MageLantern_BotRim",
        Vector((lan_c.x, lan_c.y, lan_c.z - 0.070)),
        (0.084, 0.084, 0.015),
        None, mat_iron, bevel=0.002,
    ))
    objs.append(add_faceted_cylinder(
        "MageLantern_BotCap",
        Vector((lan_c.x, lan_c.y, lan_c.z - 0.088)),
        0.014, 0.040, 0.024,
        rot_deg(0, 0, 45), mat_brass, segs=4, bevel=0.002, smooth=False,
    ))

    return objs


def build_fantasy_mage():
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.00,
        hand_styles={"L": "grip", "R": "open"},
        expression={"brow": 0.45},
    )
    hs = hero.total_scale

    # 1. Enriched hand-painted medieval face UV texture (deep brow hood shadow, warm cheekbones/nose,
    #    crisp dark lash lines, NO awkward buzz-cut forehead band!)
    c_skin    = hex_rgb01("#d4a789")
    c_warm    = hex_rgb01("#cf9076")
    c_skin_sh = hex_rgb01("#9a6d54")
    c_deep_sh = hex_rgb01("#4c362c")
    c_lip     = hex_rgb01("#9c6257")
    c_brow    = hex_rgb01("#332218")
    c_indigo  = hex_rgb01("#2c3148")
    c_plum    = hex_rgb01("#453b4c")
    c_dark    = hex_rgb01("#1a1d2b")

    def paint_mage(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_indigo

        inner_placket = (Z > 0.80) & (Z < 1.38) & (np.abs(X) < 0.078) & (Y < -0.02)
        rgb[inner_placket] = c_plum
        rgb[Z < 0.85] = c_dark

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        rgb[is_head] = c_skin
        rgb[is_hands] = c_skin * 0.96
        rgb[is_hands & (NY > 0.15)] = c_skin * 0.88 + c_skin_sh * 0.12

        # Smooth natural cast hood shadow descending softly over upper forehead & temples (ZERO buzz-cut hairline!)
        back_skull = is_head & ((Z > 1.648) | (Y > -0.052))
        rgb[back_skull] = c_deep_sh * 0.45
        hood_sh_t = np.clip((Z - 1.592) / 0.046, 0.0, 1.0) ** 1.10
        upper_forehead = is_head & (Z > 1.592) & (Z <= 1.648) & (Y <= -0.052)
        rgb[upper_forehead] = c_skin * (1.0 - 0.72 * hood_sh_t[upper_forehead, None]) + c_deep_sh * (0.72 * hood_sh_t[upper_forehead, None])

        front_face = is_head & (Y < -0.055)
        ax = np.abs(X)
        # Warm russet cheekbone & nose bridge life warmth
        cheek_warm = front_face & (Z > 1.525) & (Z < 1.568) & (ax > 0.018) & (ax < 0.054)
        cw = np.exp(-(((ax - 0.034) / 0.020) ** 2 + ((Z - 1.546) / 0.016) ** 2))
        rgb[cheek_warm] = rgb[cheek_warm] * (1.0 - 0.34 * cw[cheek_warm, None]) + c_warm * (0.34 * cw[cheek_warm, None])
        nose_warm = front_face & (Z > 1.522) & (Z < 1.568) & (ax < 0.014)
        rgb[nose_warm] = rgb[nose_warm] * 0.78 + c_warm * 0.22

        # Deep hooded eye-socket & temple shadow + lower cheek hollow
        eye_sh = front_face & (Z > 1.558) & (Z < 1.594) & (ax > 0.010) & (ax < 0.056)
        esw = np.exp(-(((ax - 0.032) / 0.022) ** 2 + ((Z - 1.578) / 0.015) ** 2))
        rgb[eye_sh] = rgb[eye_sh] * (1.0 - 0.42 * esw[eye_sh, None]) + c_skin_sh * (0.42 * esw[eye_sh, None])
        # Crisp dark upper lash line accentuating piercing eyes
        lash = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.100)
        rgb[lash] = rgb[lash] * 0.55 + c_brow * 0.45

        cheek_sh = front_face & (Z > 1.468) & (Z < 1.545) & (ax > 0.036)
        rgb[cheek_sh] = rgb[cheek_sh] * 0.78 + c_skin_sh * 0.22
        neck_sh = (Z > 1.375) & (Z < 1.462) & (ax < 0.075)
        rgb[neck_sh] = c_skin * 0.68 + c_skin_sh * 0.32
        back_nape = (Z > 1.375) & (Z < 1.505) & (Y > -0.020)
        rgb[back_nape] = c_dark

        lips = (FS == 8) & (Y < -0.102)
        rgb[lips] = c_skin * 0.44 + c_lip * 0.56

        # Intense naturally arched dark brows
        brow_z = 1.591 + 0.0045 * np.sin(np.clip((ax - 0.011) / 0.039, 0.0, 1.0) * math.pi)
        brow_w = np.exp(-((Z - brow_z) / 0.0031) ** 2) * np.clip(1.0 - ((ax - 0.031) / 0.020) ** 4, 0.0, 1.0)
        brow_m = front_face & (ax > 0.011) & (ax < 0.052) & (brow_w > 0.12)
        rgb[brow_m] = rgb[brow_m] * (1.0 - 0.90 * brow_w[brow_m, None]) + c_brow * (0.90 * brow_w[brow_m, None])

        return rgb

    hero.paint_body_uv_texture("fantasy_mage", paint_mage, res=1024, roughness=0.76, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#f0ece3", iris_hex="#3b6e8c", pupil_hex="#090c12")

    # 2. Weathered matte-satin medieval PBR materials
    mat_hood    = make_pbr_mat("MageHood",     "#292d42", metallic=0.00, roughness=0.86, coat=0.0, mobile_mat_type=0)
    mat_robe    = make_pbr_mat("MageRobe",     "#2c3148", metallic=0.00, roughness=0.85, coat=0.0, mobile_mat_type=0)
    mat_cape    = make_pbr_mat("MageCape",     "#23273a", metallic=0.00, roughness=0.86, coat=0.0, mobile_mat_type=0)
    mat_lining  = make_pbr_mat("MageLining",   "#1b1e2d", metallic=0.00, roughness=0.88, coat=0.0, mobile_mat_type=0)
    mat_plum    = make_pbr_mat("MagePlum",     "#453b4c", metallic=0.00, roughness=0.86, coat=0.0, mobile_mat_type=0)
    mat_piping  = make_pbr_mat("MagePiping",   "#967a44", metallic=0.25, roughness=0.58, coat=0.0, mobile_mat_type=0)
    mat_brass   = make_pbr_mat("MageBrass",    "#a98a4b", metallic=0.84, roughness=0.32, coat=0.14, mobile_mat_type=1)
    mat_iron    = make_pbr_mat("MageIron",     "#2d3138", metallic=0.82, roughness=0.40, coat=0.10, mobile_mat_type=1)
    mat_leather = make_pbr_mat("MageLeather",  "#5c3d28", metallic=0.00, roughness=0.74, coat=0.0, mobile_mat_type=0)
    mat_belt    = make_pbr_mat("MageBelt",     "#4e3220", metallic=0.00, roughness=0.72, coat=0.0, mobile_mat_type=0)
    mat_ribbon  = make_pbr_mat("MageRibbon",   "#6e242c", metallic=0.00, roughness=0.84, coat=0.0, mobile_mat_type=0)
    mat_boot    = make_pbr_mat("MageBoot",     "#483020", metallic=0.00, roughness=0.76, coat=0.0, mobile_mat_type=0)
    mat_sole    = make_pbr_mat("MageSole",     "#201a16", metallic=0.00, roughness=0.86, coat=0.0, mobile_mat_type=0)
    mat_pages   = make_pbr_mat("MagePages",    "#c9b996", metallic=0.00, roughness=0.88, coat=0.0, mobile_mat_type=0)
    mat_wood    = make_pbr_mat("MageWood",     "#5d432c", metallic=0.00, roughness=0.82, coat=0.0, mobile_mat_type=0)
    mat_wrap    = make_pbr_mat("MageWrap",     "#7a6448", metallic=0.00, roughness=0.84, coat=0.0, mobile_mat_type=0)
    mat_glow    = make_pbr_mat(
        "MageLanternGlow", "#ffaa33", metallic=0.0, roughness=0.18, coat=0.25,
        emission_hex="#ff9922", emission_strength=3.6, mobile_mat_type=3,
    )

    # 3. Fitted weathered medieval leather boots
    hero.build_fitted_boots("MageBoots", mat_boot, top_z=0.34, cuff_flare=0.010, sole_mat=mat_sole)

    # 4. Overhanging Pointed Gothic Hood anchored to 'head'
    hb = hero.get_head_bounds()
    _build_mage_gothic_hood(hero, hb, mat_hood)

    # 5. Loose Layered Scholar's Upper Robe & Wide Flared Wizard Sleeves with Bronze Piping & Dark Inner Cuffs!
    hero.extract_shell(
        "MageTunic",
        lambda rx, ry, rz, fs: (0.895 <= rz <= 1.385) and (abs(rx) < 0.195) and (fs in (1, 18, 19)),
        mat_robe, offset=0.013, thickness=0.013, smooth_iters=4,
    )
    hero.extract_shell(
        "MageSleeves",
        lambda rx, ry, rz, fs: (fs in (11, 12, 20, 21)) and (rz > 0.908),
        mat_robe, offset=0.014, thickness=0.012,
        cuff_z_band=(0.908, 1.055), cuff_flare=0.036, smooth_iters=3,
    )
    # Muted-gold/bronze piped sleeve cuff trim!
    hero.extract_shell(
        "MageSleeveBronzeTrim",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.908 <= rz <= 0.934),
        mat_piping, offset=0.024, thickness=0.0055,
        cuff_z_band=(0.908, 0.934), cuff_flare=0.015, smooth_iters=2,
    )
    # Dark inner sleeve cuffs peeking tightly around the wrists
    hero.extract_shell(
        "MageInnerSleeveCuff",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.888 <= rz <= 0.922),
        mat_lining, offset=0.009, thickness=0.006, smooth_iters=2,
    )

    # 6. Center plum placket + Dark-indigo lapel borders + Ornate Braided-Cord Brass Frog-Toggle Clasps!
    body_vs = [v.co for v in hero.body.data.vertices]

    def _chest_front_y(z_val, x_val=0.0):
        near = [p.y for p in body_vs if abs(p.z - z_val) < 0.030 * hs and abs(p.x - x_val) < 0.035 * hs and p.y < 0]
        return (min(near) if near else -0.125 * hs)

    z_pl_mid = 1.135 * hs
    y_pl = _chest_front_y(z_pl_mid, 0.0) - 0.025 * hs
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "MageChestPlumPanel",
            Vector((0.0, y_pl, z_pl_mid)),
            (0.070 * hs, 0.012 * hs, 0.275 * hs),
            None, mat_plum, bevel=0.003 * hs,
        ),
        "chest",
    )
    # Vertical bronze-piped lapel edges flanking the plum chest panel
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        hero.attach_rigid_to_bone(
            add_faceted_box(
                f"MageChestPiping_{lbl}",
                Vector((sgn * 0.037 * hs, y_pl - 0.004 * hs, z_pl_mid)),
                (0.0075 * hs, 0.009 * hs, 0.275 * hs),
                None, mat_piping, bevel=0.002 * hs,
            ),
            "chest",
        )

    # 3 Ornate Brass Horizontal Frog-Toggle Clasps with sculpted braided cords & trefoil loops!
    for fi, zf_raw in enumerate((1.236, 1.164, 1.092)):
        zf = zf_raw * hs
        yf = min(y_pl - 0.008 * hs, _chest_front_y(zf, 0.0) - 0.034 * hs)
        # Double-twisted horizontal braided cord bar
        bm_fg = bmesh.new()
        for strand in (0, 1):
            f_pts = []
            for k in range(9):
                u = (k / 8.0) * 2.0 - 1.0
                fx = u * 0.038 * hs
                fz = zf + math.sin(u * math.pi * 2.5 + strand * math.pi) * 0.0032 * hs
                fy = yf - 0.002 * hs * math.cos(u * math.pi * 2.5 + strand * math.pi)
                f_pts.append(Vector((fx, fy, fz)))
            loft_tube(bm_fg, f_pts, [0.0044 * hs] * len(f_pts), segs=6)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"MageFrogBraid_{fi}", bm_fg, mat_brass, smooth=True), "chest")
        # Ornate figure-8 frog end loops + raised central brass toggle knot
        for sgn in (-1.0, 1.0):
            for dz_l in (-0.008, 0.008):
                hero.attach_rigid_to_bone(
                    add_sphere_part(
                        f"MageFrogLoop_{fi}_{sgn:.0f}_{dz_l:.3f}",
                        Vector((sgn * 0.037 * hs, yf - 0.003 * hs, zf + dz_l * hs)),
                        0.0072 * hs, mat_brass, segs=8, rings=6, scale_vec=(1.1, 0.65, 1.0),
                    ),
                    "chest",
                )
        hero.attach_rigid_to_bone(
            add_sphere_part(
                f"MageFrogKnot_{fi}",
                Vector((0.0, yf - 0.006 * hs, zf)),
                0.0105 * hs, mat_brass, segs=10, rings=8, scale_vec=(1.15, 0.78, 0.92),
            ),
            "chest",
        )

    # 7. Weathered Leather Waist Belt, Ornate Brass Buckle & Left-Hip Leather Pouch
    hero.extract_shell(
        "MageBelt",
        lambda rx, ry, rz, fs: (0.935 <= rz <= 0.996) and (abs(rx) < 0.215),
        mat_belt, offset=0.022, thickness=0.014, smooth_iters=2,
    )
    bz = 0.966 * hs
    by_front = _chest_front_y(bz, 0.0) - 0.034 * hs
    hero.attach_rigid_to_bone(
        add_faceted_box("MageBeltBuckle", Vector((0.0, by_front, bz)), (0.060 * hs, 0.020 * hs, 0.048 * hs), None, mat_brass, bevel=0.004 * hs),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box("MageBeltBuckleCenter", Vector((0.0, by_front - 0.006 * hs, bz)), (0.034 * hs, 0.012 * hs, 0.026 * hs), None, mat_belt, bevel=0.002 * hs),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box("MageBeltBucklePin", Vector((-0.006 * hs, by_front - 0.011 * hs, bz)), (0.024 * hs, 0.005 * hs, 0.006 * hs), None, mat_brass, bevel=0.001 * hs),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "MageLeftPouch",
            Vector((0.162 * hs, by_front + 0.075 * hs, bz - 0.052 * hs)),
            (0.056 * hs, 0.042 * hs, 0.078 * hs),
            rot_deg(6, 12, -55), mat_leather, bevel=0.007 * hs,
        ),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "MageLeftPouchClasp",
            Vector((0.184 * hs, by_front + 0.058 * hs, bz - 0.048 * hs)),
            (0.014 * hs, 0.012 * hs, 0.016 * hs),
            rot_deg(6, 12, -55), mat_brass, bevel=0.002 * hs,
        ),
        "pelvis",
    )

    # 8. POSE: Poised Occitan Arcanist
    pose_angles = {
        "pelvis": (-2,  4, 0),
        "spine":  ( 0,  2, 0),
        "chest":  ( 0,  2, 0),
        "neck":   ( 2, -4, 0),
        "head":   ( 4, -4, 0),  # Subtle downward brooding gaze beneath Gothic hood!
    }
    ik_targets = {
        "leg.L": {"target": ( 0.145 * hs, -0.025 * hs, 0.075 * hs), "pole": ( 0.21 * hs, -0.68 * hs, 0.48 * hs)},
        "leg.R": {"target": (-0.150 * hs,  0.035 * hs, 0.075 * hs), "pole": (-0.21 * hs, -0.64 * hs, 0.48 * hs)},
        "arm.L": {
            "target": ( 0.345 * hs, -0.220 * hs, 1.185 * hs),
            "pole":   ( 0.440 * hs,  0.220 * hs, 0.980 * hs),
            "hand_euler": (12, -16, -8),
        },
        "arm.R": {
            "target": (-0.375 * hs, -0.175 * hs, 0.940 * hs),
            "pole":   (-0.460 * hs,  0.250 * hs, 1.040 * hs),
            "hand_euler": (-18, 12, 16),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.035 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"L": -14.0, "R": 22.0},
    )

    # 9. Recenter XY over base origin & seat soles cleanly on upgraded circular stone-and-turf base
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Mage", radius=0.44, height=0.090, style="stone_turf", seed=21)
    dz = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz)

    # 10. Richly Pleated Draped Shoulder Mantle + Sculpted Layered Cowl Collar Fold + Brass Diamond Brooch!
    chest_blockers = [o for o in hero.all_objs if o is hero.body or "MageTunic" in o.name or "MageSleeves" in o.name]
    mantle_objs = _build_draped_shoulder_capelet(
        "MageShoulderMantle",
        neck_pos=bones["neck"]["head"] + Vector((0.0, 0.0, 0.028)),
        sh_L=bones["uarm.L"]["head"],
        sh_R=bones["uarm.R"]["head"],
        chest_pos=bones["chest"]["tail"],
        body_objs=chest_blockers,
        mat_cloth=mat_hood,
        mat_trim=mat_piping,
        front_drop=0.168,
        side_drop=0.172,
        back_drop=0.222,
        front_v_drop=0.054,
        collar_r=0.066,
        outer_rx=0.236,
        outer_ry=0.168,
        fold_amp=0.013,
        trim_radius=0.0052,
    )
    for mo in mantle_objs:
        hero.add_post_prop(mo)

    # Sculpted layered folded cowl-scarf collar wrapping smoothly where the Gothic hood meets the shoulders!
    neck_h = bones["neck"]["head"]
    bm_col = bmesh.new()
    col_pts = []
    for k in range(25):
        ang = 2.0 * math.pi * k / 24.0
        ca, sa = math.cos(ang), math.sin(ang)
        rx_c = 0.092 + 0.007 * math.sin(ang * 5.0)
        ry_c = 0.094 + 0.006 * math.cos(ang * 4.0)
        zc = neck_h.z + 0.005 - 0.022 * max(0.0, -sa) + 0.006 * math.sin(ang * 3.0)
        col_pts.append(Vector((neck_h.x + ca * rx_c, neck_h.y + 0.008 + sa * ry_c, zc)))
    loft_tube(bm_col, col_pts, [0.020] * len(col_pts), segs=8, aspect_x=1.25, aspect_y=0.72, cap_start=False, cap_end=False)
    hero.add_post_prop(make_bmesh_obj("MageCowlCollarFold", bm_col, mat_hood, smooth=True))

    # Ornate Brass Diamond Throat Brooch with inner gemstone/boss seated cleanly on the mantle V!
    mantle_vs = [v.co for v in mantle_objs[0].data.vertices]
    clasp_z = neck_h.z - 0.098
    near_m = [p.y for p in mantle_vs if abs(p.z - clasp_z) < 0.030 and abs(p.x - neck_h.x) < 0.032 and p.y < neck_h.y]
    clasp_y = (min(near_m) if near_m else (neck_h.y - 0.132)) - 0.007
    hero.add_post_prop(add_faceted_box(
        "MageThroatBrooch",
        Vector((neck_h.x, clasp_y, clasp_z)),
        (0.038, 0.014, 0.038),
        rot_deg(0, 45, 0), mat_brass, bevel=0.003,
    ))
    hero.add_post_prop(add_sphere_part(
        "MageThroatBroochGem",
        Vector((neck_h.x, clasp_y - 0.008, clasp_z)),
        0.010, mat_ribbon, segs=10, rings=8, scale_vec=(1.0, 0.55, 1.0),
    ))

    # 11. Deeper Pleated Medieval Robe Skirts + Muted-Bronze Open-Front & Hem Piping!
    belt_b = hero.get_posed_mesh_bounds(lambda n: n == "MageBelt")
    waist_z = belt_b["min"].z + 0.016
    pel_c = Vector((belt_b["center"].x, belt_b["center"].y, waist_z))
    hem_z = base_top_z + 0.048
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "MageBoots" in o.name]

    inner_skirt_objs = build_medieval_robe_skirt(
        "MageInnerRobeSkirt",
        pel_c,
        waist_z=waist_z,
        hem_z=hem_z + 0.014,
        top_rx=0.140,
        top_ry=0.112,
        bot_rx=0.220,
        bot_ry=0.186,
        body_objs=leg_blockers,
        mat=mat_plum,
        trim_mat=None,
        pleats=11,
        pleat_amp=0.016,
        seed=21,
    )
    for so in inner_skirt_objs:
        hero.add_post_prop(so)

    outer_skirt_objs = _build_split_over_robe(
        "MageOuterRobeSkirt",
        pel_c,
        waist_z=waist_z + 0.006,
        hem_z=hem_z,
        top_rx=0.168,
        top_ry=0.138,
        bot_rx=0.298,
        bot_ry=0.244,
        body_objs=leg_blockers + inner_skirt_objs,
        mat=mat_robe,
        piping_mat=mat_piping,
        gap_top_deg=11.0,
        gap_bot_deg=33.0,
        pleats=10,
        pleat_amp=0.021,
    )
    for oso in outer_skirt_objs:
        hero.add_post_prop(oso)

    # 12. Flowing Indigo-Charcoal Mantle/Cape sweeping gracefully to the figure's right (-X, viewer's left!)
    cape_obj = build_flowing_cape(
        "MageFlowingCape",
        sh_L=bones["uarm.L"]["head"],
        sh_R=bones["uarm.R"]["head"],
        neck_pos=bones["neck"]["head"],
        mat=mat_cape,
        length=1.02,
        top_w_mult=0.92,
        bot_w=0.86,
        back_sweep=0.25,
        side_sway=-0.26,
        folds=6,
        fold_amp=0.042,
        thickness=0.011,
        floor_clear=base_top_z + 0.065,
        shoulder_drape=True,
    )
    enforce_body_clearance(
        cape_obj,
        [hero.body, outer_skirt_objs[0]],
        min_gap=0.016,
        push_bias=Vector((0.0, 0.05, 0.0)),
        smooth_iters=3,
        pin_top_z=bones["chest"]["tail"].z - 0.04,
    )
    hero.add_post_prop(cape_obj)

    # 13. Ornate Brass-Bound Leather Grimoire with occult sigil & crimson ribbon bookmark!
    grim_pos = Vector((pel_c.x - 0.172, pel_c.y - 0.128, waist_z - 0.122))
    belt_grim_anchor = Vector((pel_c.x - 0.140, pel_c.y - 0.090, waist_z + 0.022))
    for go in _build_mage_grimoire(
        "MageGrimoire", grim_pos, belt_grim_anchor, mat_leather, mat_pages, mat_brass, mat_belt, mat_ribbon,
    ):
        hero.add_post_prop(go)

    # 14. Organically Gnarled/Knotted Oak Lantern Staff gripped cleanly in hand.L & planted on the base!
    hand_L = _measure_posed_hand(hero, "L")
    for sto in _build_mage_lantern_staff(
        hand_L["grip_center"], base_top_z, mat_wood, mat_wrap, mat_iron, mat_brass, mat_glow,
    ):
        hero.add_post_prop(sto)

    all_objs = hero.all_objs + base_objs
    export_and_verify_mini("fantasy_mage", all_objs, mobile_target_tris=10200)


# ===========================================================================
# 2. FANTASY CLERIC — RELIC CLERIC / PENITENT (ROUND 2 STUDIO DETAIL)
# ===========================================================================

def _build_cleric_tonsure_hair(hero, mat_hair):
    """
    Sculpt a naturally conforming, softly tapered close-cropped 14th-century monastic tonsure hair ring:
    - Smoothly hugs temples, arches naturally above the ears, and covers the occiput/nape,
    - Boundary vertices feather FLUSH to the skull surface (ZERO boxy earmuff step!),
    - Subtle combed fine hair-grain micro-relief catches the miniature ink wash cleanly!
    """
    sc = hero.total_scale
    hb = hero.get_head_bounds()
    hc = hb["center"]

    tonsure = hero.extract_shell(
        "ClericTonsureRing",
        lambda rx, ry, rz, fs: (
            (fs in FS_HEAD_ALL)
            and (fs not in FS_EARS)
            and (
                (1.502 <= rz <= 1.616 and ry > -0.015)
                or (1.535 <= rz <= 1.614 and ry > -0.068)
                or (1.568 <= rz <= 1.608 and ry > -0.092 and abs(rx) > 0.056)
            )
        ),
        mat_hair,
        offset=0.0022,
        thickness=0.0,  # Custom tapered solidify below so edges feather flush to the skull!
        smooth_iters=4,
    )
    if tonsure is None:
        return None

    # Build a tapered-thickness closed shell directly via bmesh: full thickness (~4.5mm) in the middle
    # of the tonsure band, smoothly feathering to 0.6mm at every boundary edge (NO cliff/earmuff step!)
    bm = bmesh.new()
    bm.from_mesh(tonsure.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    # Compute 2-ring topological distance from boundary edges
    b_dist = {}
    frontier = [v for v in bm.verts if v.is_boundary]
    for v in frontier:
        b_dist[v.index] = 0
    for step in (1, 2, 3):
        nxt = []
        for v in frontier:
            for e in v.link_edges:
                ov = e.other_vert(v)
                if ov.index not in b_dist:
                    b_dist[ov.index] = step
                    nxt.append(ov)
        frontier = nxt

    for v in bm.verts:
        d = b_dist.get(v.index, 3)
        # Soft feather profile: 0.0 at hairline edge -> 0.55 at 1-ring -> 0.88 at 2-ring -> 1.0 interior
        w = (0.0, 0.52, 0.86, 1.0)[min(3, d)]
        # Fine vertical combed hair-grain micro-wave along the azimuth around skull
        ang = math.atan2(v.co.x - hc.x, v.co.y - hc.y)
        grain = 0.0008 * sc * math.sin(ang * 38.0) * w
        # Push interior softly outward, pull boundary edge slightly INWARD so it blends seamlessly into skin!
        if d == 0:
            v.co -= v.normal * (0.0022 * sc)
        else:
            v.co += v.normal * ((0.0034 * w) * sc + grain)

    bm.normal_update()
    bm.to_mesh(tonsure.data)
    bm.free()
    tonsure.data.update()

    # Thin solid rim backing BEFORE Armature so mesh stays watertight
    arm_mod = next((m for m in tonsure.modifiers if m.type == 'ARMATURE'), None)
    sol = tonsure.modifiers.new("Solidify", 'SOLIDIFY')
    sol.thickness = 0.0024 * sc
    sol.offset = -1.0  # grow strictly INWARD into skull so outer tapered profile stays silky smooth!
    sol.use_rim = True
    sol.use_even_offset = False
    if arm_mod:
        # Ensure Solidify evaluates BEFORE Armature
        bpy.context.view_layer.objects.active = tonsure
        bpy.ops.object.modifier_move_to_index(modifier=sol.name, index=0)
    return tonsure


def _build_cleric_scapular_and_trim(pel_center, waist_z, hem_z, body_objs, mat_robe, mat_gold):
    """
    Build the draped monastic front scapular stole/apron panel hanging cleanly down the center front
    with double-line muted-gold Gothic embroidered borders & 3 sculpted 3D embroidered gold crosses!
    """
    objs = []
    u_segs = 12
    v_segs = 12
    top_w = 0.114
    bot_w = 0.136
    bm = bmesh.new()
    grid = []
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        hw = (top_w + (bot_w - top_w) * (tv ** 0.9)) * 0.5
        y_drape = (pel_center.y - 0.144) - 0.098 * (tv ** 1.08)
        z_val = waist_z - (waist_z - (hem_z + 0.048)) * tv
        row = []
        for iu in range(u_segs + 1):
            tu = (iu / float(u_segs)) * 2.0 - 1.0
            curve_y = 0.012 * (tu * tu)
            fold = math.sin(tu * math.pi * 2.5) * 0.005 * tv
            row.append(bm.verts.new(Vector((pel_center.x + tu * hw, y_drape + curve_y + fold, z_val))))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    panel = make_bmesh_obj("ClericScapularPanel", bm, mat_robe, smooth=True)
    enforce_body_clearance(
        panel, body_objs, min_gap=0.017, push_bias=Vector((0.0, -1.0, 0.0)),
        smooth_iters=3, pin_top_z=waist_z - 0.02,
    )
    solidify_and_apply(panel, 0.009, offset=1.0, smooth=True)
    objs.append(panel)

    panel_verts = [v.co for v in panel.data.vertices]

    def _panel_front_y(x_q, z_q, default_y):
        near = [p.y for p in panel_verts if abs(p.z - z_q) < 0.042 and abs(p.x - x_q) < 0.030]
        return (min(near) if near else default_y)

    # Outer & delicate inner vertical muted-gold Gothic embroidered stripes!
    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        for inset, rad, sub_lbl in ((0.009, 0.0062, "Outer"), (0.021, 0.0032, "Inner")):
            pts_strip = []
            for iv in range(v_segs + 1):
                tv = iv / float(v_segs)
                hw = (top_w + (bot_w - top_w) * (tv ** 0.9)) * 0.5
                x_t = pel_center.x + sgn * (hw - inset)
                z_t = waist_z - (waist_z - (hem_z + 0.048)) * tv
                y_t = _panel_front_y(x_t, z_t, pel_center.y - 0.150 - 0.098 * tv) - 0.0038
                pts_strip.append(Vector((x_t, y_t, z_t)))
            bm_s = bmesh.new()
            loft_tube(bm_s, pts_strip, [rad] * len(pts_strip), segs=6, aspect_x=1.2, aspect_y=0.55)
            objs.append(make_bmesh_obj(f"ClericScapularGold_{lbl}_{sub_lbl}", bm_s, mat_gold, smooth=True))

    # Bottom horizontal gold embroidered bar + delicate inner bar
    for dz_b, rad_b, blbl in ((0.060, 0.0068, "BotOuter"), (0.078, 0.0035, "BotInner")):
        z_bot = hem_z + dz_b
        bot_pts = []
        for k in range(7):
            tu = (k / 6.0) * 2.0 - 1.0
            x_t = pel_center.x + tu * (bot_w * 0.44)
            y_t = _panel_front_y(x_t, z_bot, pel_center.y - 0.240) - 0.004
            bot_pts.append(Vector((x_t, y_t, z_bot)))
        bm_b = bmesh.new()
        loft_tube(bm_b, bot_pts, [rad_b] * len(bot_pts), segs=6, aspect_x=0.6, aspect_y=1.2)
        objs.append(make_bmesh_obj(f"ClericScapularGold_{blbl}", bm_b, mat_gold, smooth=True))

    # 3 Small Sculpted 3D Embroidered Gothic Cross Motifs down the center of the front scapular!
    for ci, tv_c in enumerate((0.22, 0.52, 0.80)):
        zc = waist_z - (waist_z - (hem_z + 0.048)) * tv_c
        xc = pel_center.x
        yc = _panel_front_y(xc, zc, pel_center.y - 0.150 - 0.098 * tv_c) - 0.0045
        objs.append(add_faceted_box(
            f"ClericScapularCrossV_{ci}", Vector((xc, yc, zc)), (0.0075, 0.005, 0.044), None, mat_gold, bevel=0.0015,
        ))
        objs.append(add_faceted_box(
            f"ClericScapularCrossH_{ci}", Vector((xc, yc, zc + 0.006)), (0.032, 0.005, 0.0075), None, mat_gold, bevel=0.0015,
        ))
        objs.append(add_sphere_part(
            f"ClericScapularCrossBoss_{ci}", Vector((xc, yc - 0.002, zc + 0.006)), 0.0055, mat_gold, segs=8, rings=6, scale_vec=(1.0, 0.5, 1.0),
        ))

    return objs


def _build_cleric_rosary(waist_anchor, mat_bead_wood, mat_brass, mat_cord):
    """
    Build a dangling monastic rosary hanging cleanly from the braided hemp waist cincture beside
    the right-hip leather scripture pouch: dark turned wood beads, larger brass paternoster divider
    beads, and a crisp hanging brass crucifix at the bottom!
    """
    objs = []
    # Graceful hanging rosary loop + vertical drop tail
    loop_pts = [
        waist_anchor + Vector(( 0.012, -0.006,  0.008)),
        waist_anchor + Vector(( 0.008, -0.018, -0.055)),
        waist_anchor + Vector((-0.014, -0.028, -0.125)),
        waist_anchor + Vector((-0.036, -0.025, -0.175)),
        waist_anchor + Vector((-0.052, -0.016, -0.130)),
        waist_anchor + Vector((-0.044, -0.006, -0.062)),
        waist_anchor + Vector((-0.022,  0.000,  0.006)),
    ]
    bm_c = bmesh.new()
    loft_tube(bm_c, loop_pts, [0.0022] * len(loop_pts), segs=5)
    objs.append(make_bmesh_obj("ClericRosary_Cord", bm_c, mat_cord, smooth=True))

    # Place beads evenly along the loop
    for bi in range(13):
        t = (bi + 0.5) / 13.0
        idx_f = t * (len(loop_pts) - 1)
        i0 = min(len(loop_pts) - 2, int(idx_f))
        p = loop_pts[i0].lerp(loop_pts[i0 + 1], idx_f - i0)
        is_pater = (bi in (2, 6, 10))
        objs.append(add_sphere_part(
            f"ClericRosary_Bead_{bi}", p, 0.0075 if is_pater else 0.0056,
            mat_brass if is_pater else mat_bead_wood, segs=8, rings=6,
        ))

    # Bottom pendant tail + 2 tail beads + small hanging brass rosary cross!
    p_join = loop_pts[3]
    p_cross = p_join + Vector((-0.004, -0.008, -0.068))
    bm_t = bmesh.new()
    loft_tube(bm_t, [p_join, p_cross + Vector((0, 0, 0.020))], [0.0022, 0.0022], segs=5)
    objs.append(make_bmesh_obj("ClericRosary_TailCord", bm_t, mat_cord, smooth=True))
    for k, frac in enumerate((0.28, 0.58)):
        objs.append(add_sphere_part(
            f"ClericRosary_TailBead_{k}", p_join.lerp(p_cross, frac), 0.0058, mat_bead_wood, segs=8, rings=6,
        ))
    objs.append(add_faceted_box("ClericRosary_CrossV", p_cross, (0.0065, 0.005, 0.040), rot_deg(4, -6, 18), mat_brass, bevel=0.0012))
    objs.append(add_faceted_box("ClericRosary_CrossH", p_cross + Vector((0.0, -0.001, 0.007)), (0.026, 0.005, 0.0065), rot_deg(4, -6, 18), mat_brass, bevel=0.0012))
    return objs


def _build_cleric_sunburst_reliquary(grip_pos, mat_silver, mat_dark_gem, mat_relic_gem):
    """
    Build the upgraded studio-collectible Silver Sunburst Monstrance Reliquary held upright in hand.R:
    flared stepped chalice foot, grip stem, ornate fluted knop, outer beveled silver halo ring,
    pierced filigree inner tracery ring, luminous golden-amber relic gem core, and 12 crisp alternating
    long & short faceted sunburst spikes!
    """
    objs = []
    gx, gy, gz = grip_pos.x, grip_pos.y, grip_pos.z

    objs.append(add_faceted_cylinder(
        "ClericRelic_Stem", Vector((gx, gy, gz + 0.006)), 0.014, 0.014, 0.145, None, mat_silver, segs=12, bevel=0.002, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        "ClericRelic_Foot", Vector((gx, gy, gz - 0.072)), 0.045, 0.018, 0.030, None, mat_silver, segs=16, bevel=0.003, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        "ClericRelic_FootRim", Vector((gx, gy, gz - 0.088)), 0.050, 0.047, 0.010, None, mat_silver, segs=16, bevel=0.002, smooth=True,
    ))
    objs.append(add_sphere_part(
        "ClericRelic_Knop", Vector((gx, gy, gz + 0.084)), 0.025, mat_silver, segs=14, rings=10, scale_vec=(1.0, 1.0, 0.72),
    ))
    objs.append(add_faceted_cylinder(
        "ClericRelic_Neck", Vector((gx, gy, gz + 0.106)), 0.016, 0.023, 0.026, None, mat_silver, segs=12, bevel=0.002, smooth=True,
    ))

    sun_c = Vector((gx, gy, gz + 0.192))
    sun_rot = rot_deg(0, 0, -10).to_3x3()

    def _add_torus_ring(r_name, r_maj, r_min, segs_r=28, segs_t=10):
        bm_r = bmesh.new()
        t_rings = []
        for i in range(segs_r):
            ang = 2.0 * math.pi * i / segs_r
            ca, sa = math.cos(ang), math.sin(ang)
            rc = Vector((ca * r_maj, 0.0, sa * r_maj))
            rad_d = Vector((ca, 0.0, sa))
            ring = []
            for k in range(segs_t):
                a2 = 2.0 * math.pi * k / segs_t
                local_p = rc + rad_d * (math.cos(a2) * r_min) + Vector((0.0, math.sin(a2) * r_min * 0.85, 0.0))
                ring.append(bm_r.verts.new(sun_c + sun_rot @ local_p))
            t_rings.append(ring)
        for i in range(segs_r):
            ra = t_rings[i]
            rb = t_rings[(i + 1) % segs_r]
            for k in range(segs_t):
                nk = (k + 1) % segs_t
                bm_r.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
        return make_bmesh_obj(r_name, bm_r, mat_silver, smooth=True)

    # Outer beveled silver halo ring + delicate inner pierced filigree bezel ring!
    objs.append(_add_torus_ring("ClericRelic_OuterHalo", 0.070, 0.014, segs_r=28, segs_t=10))
    objs.append(_add_torus_ring("ClericRelic_InnerBezel", 0.038, 0.0075, segs_r=24, segs_t=8))

    # Pierced filigree inner tracery spokes & delicate silver perimeter beads between outer & inner rings!
    bm_fil = bmesh.new()
    for fi in range(8):
        ang = 2.0 * math.pi * fi / 8.0
        rad_d = Vector((math.cos(ang), 0.0, math.sin(ang)))
        p0 = sun_c + sun_rot @ (rad_d * 0.036)
        p1 = sun_c + sun_rot @ (rad_d * 0.068)
        loft_tube(bm_fil, [p0, p1], [0.0042, 0.0048], segs=6)
    objs.append(make_bmesh_obj("ClericRelic_FiligreeSpokes", bm_fil, mat_silver, smooth=True))

    for bi in range(12):
        ang = 2.0 * math.pi * bi / 12.0 + math.pi / 12.0
        bp = sun_c + sun_rot @ Vector((math.cos(ang) * 0.070, -0.011, math.sin(ang) * 0.070))
        objs.append(add_sphere_part(f"ClericRelic_RimBead_{bi}", bp, 0.0062, mat_silver, segs=8, rings=6))

    # Dark obsidian/iron reliquary backing + warm luminous polished golden-amber relic gem core!
    objs.append(add_faceted_cylinder(
        "ClericRelic_CoreBack", sun_c, 0.036, 0.036, 0.012, rot_deg(90, 0, -10), mat_dark_gem, segs=18, bevel=0.002, smooth=True,
    ))
    objs.append(add_sphere_part(
        "ClericRelic_GemCore", sun_c, 0.025, mat_relic_gem, segs=16, rings=12, scale_vec=(1.0, 0.62, 1.0), rot_mat=sun_rot,
    ))

    # 12 Crisp Radiating Alternating Long & Short Faceted Sunburst Spikes!
    bm_sp = bmesh.new()
    n_spikes = 12
    for i in range(n_spikes):
        ang = math.pi * 0.5 + 2.0 * math.pi * i / n_spikes
        if i == 6:  # Bottom stem entry (6 o'clock)
            continue
        is_major = (i % 2 == 0)
        spike_len = 0.098 if is_major else 0.060
        if i == 0:
            spike_len = 0.118  # Dramatic crown spike at 12 o'clock!
        base_hw = 0.0135 if is_major else 0.0092
        base_ht = 0.0085 if is_major else 0.0062

        rad_d = Vector((math.cos(ang), 0.0, math.sin(ang)))
        tan_d = Vector((-math.sin(ang), 0.0, math.cos(ang)))
        fwd_d = Vector((0.0, 1.0, 0.0))

        p_root = rad_d * 0.074
        p_tip = rad_d * (0.070 + spike_len)
        v0 = bm_sp.verts.new(sun_c + sun_rot @ (p_root - tan_d * base_hw))
        v1 = bm_sp.verts.new(sun_c + sun_rot @ (p_root + fwd_d * base_ht))
        v2 = bm_sp.verts.new(sun_c + sun_rot @ (p_root + tan_d * base_hw))
        v3 = bm_sp.verts.new(sun_c + sun_rot @ (p_root - fwd_d * base_ht))
        vt = bm_sp.verts.new(sun_c + sun_rot @ p_tip)
        bm_sp.faces.new((v0, v1, vt))
        bm_sp.faces.new((v1, v2, vt))
        bm_sp.faces.new((v2, v3, vt))
        bm_sp.faces.new((v3, v0, vt))
        bm_sp.faces.new((v3, v2, v1, v0))

    objs.append(make_bmesh_obj("ClericRelic_Spikes", bm_sp, mat_silver, smooth=False))
    return objs


def _build_cleric_censer_and_smoke(hand_grip, waist_anchor, mat_brass, mat_chain, mat_dark, mat_smoke):
    """
    Build the ornate pierced Gothic brass incense censer on finer interlocking metallic chain links,
    with scalloped Gothic lid ribs, pierced vent ports, finial spire, waist chain loop, and graceful
    layered curling incense smoke!
    """
    objs = []
    gx, gy, gz = hand_grip.x, hand_grip.y, hand_grip.z

    bm_top = bmesh.new()
    _add_chain_link_mesh(bm_top, hand_grip, Vector((0, 0, -1)), Vector((1, 0, 0)), length=0.032, width=0.020, wire_r=0.0034)
    objs.append(make_bmesh_obj("ClericCenser_HandRing", bm_top, mat_chain, smooth=True))

    censer_top = Vector((gx + 0.026, gy - 0.010, gz - 0.255))
    censer_c = censer_top - Vector((0.0, 0.0, 0.078))

    # 3 finer interlocking suspension chains descending from hand.L to the censer rim!
    chain_angles = (math.radians(30), math.radians(150), math.radians(270))
    for ci, ang in enumerate(chain_angles):
        p_start = hand_grip + Vector((0.0, 0.0, -0.014))
        p_end = censer_c + Vector((math.cos(ang) * 0.050, math.sin(ang) * 0.050, 0.026))
        p_mid = p_start.lerp(p_end, 0.5) + Vector((math.cos(ang) * 0.010, math.sin(ang) * 0.010, -0.006))
        co = _build_chain_along_curve(
            f"ClericCenser_Chain_{ci}",
            [p_start, p_mid, p_end],
            mat_chain, link_len=0.017, link_w=0.0092, wire_r=0.0021, step_frac=0.60,
        )
        if co:
            objs.append(co)

    loop_pts = []
    for k in range(13):
        t = k / 12.0
        p = waist_anchor.lerp(hand_grip, t)
        sag = math.sin(t * math.pi)
        p.z -= 0.138 * sag
        p.y -= 0.026 * sag
        loop_pts.append(p)
    loop_co = _build_chain_along_curve(
        "ClericCenser_WaistLoop",
        loop_pts,
        mat_chain, link_len=0.0185, link_w=0.010, wire_r=0.0023, step_frac=0.58,
    )
    if loop_co:
        objs.append(loop_co)

    # Ornate Pierced Gothic Brass Censer (thurible)
    objs.append(add_faceted_cylinder(
        "ClericCenser_BaseFoot", censer_c - Vector((0, 0, 0.068)), 0.038, 0.034, 0.010, None, mat_brass, segs=16, bevel=0.002, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        "ClericCenser_BaseStem", censer_c - Vector((0, 0, 0.050)), 0.028, 0.016, 0.028, None, mat_brass, segs=16, bevel=0.002, smooth=True,
    ))
    objs.append(add_sphere_part(
        "ClericCenser_Bowl", censer_c - Vector((0, 0, 0.010)), 0.057, mat_brass, segs=20, rings=12, scale_vec=(1.0, 1.0, 0.74),
    ))
    objs.append(add_faceted_cylinder(
        "ClericCenser_MidRim", censer_c + Vector((0, 0, 0.014)), 0.064, 0.064, 0.014, None, mat_brass, segs=18, bevel=0.003, smooth=True,
    ))
    # Beaded rim bosses around the equatorial flange
    for bi in range(8):
        ba = 2.0 * math.pi * bi / 8.0
        objs.append(add_sphere_part(
            f"ClericCenser_RimBoss_{bi}", censer_c + Vector((math.cos(ba) * 0.064, math.sin(ba) * 0.064, 0.014)),
            0.0065, mat_brass, segs=8, rings=6,
        ))
    # Pierced Gothic domed lid + 8 vertical arched Gothic ribs + 8 recessed dark vent ports + spire finial!
    objs.append(add_sphere_part(
        "ClericCenser_Lid", censer_c + Vector((0, 0, 0.036)), 0.050, mat_brass, segs=18, rings=12, scale_vec=(1.0, 1.0, 0.90),
    ))
    bm_ribs = bmesh.new()
    for ri in range(8):
        ra = 2.0 * math.pi * ri / 8.0
        ca, sa = math.cos(ra), math.sin(ra)
        r_pts = [
            censer_c + Vector((ca * 0.054, sa * 0.054, 0.020)),
            censer_c + Vector((ca * 0.048, sa * 0.048, 0.046)),
            censer_c + Vector((ca * 0.024, sa * 0.024, 0.074)),
            censer_c + Vector((ca * 0.008, sa * 0.008, 0.088)),
        ]
        loft_tube(bm_ribs, r_pts, [0.0055, 0.0050, 0.0044, 0.0035], segs=5)
    objs.append(make_bmesh_obj("ClericCenser_GothicRibs", bm_ribs, mat_brass, smooth=True))

    for vi in range(8):
        va = 2.0 * math.pi * vi / 8.0 + math.pi / 8.0
        vp = censer_c + Vector((math.cos(va) * 0.046, math.sin(va) * 0.046, 0.040))
        objs.append(add_sphere_part(
            f"ClericCenser_Vent_{vi}", vp, 0.0085, mat_dark, segs=8, rings=6, scale_vec=(1.0, 1.0, 1.35),
        ))
    objs.append(add_faceted_cylinder(
        "ClericCenser_Spire", censer_c + Vector((0, 0, 0.095)), 0.016, 0.004, 0.030, None, mat_brass, segs=10, bevel=0.0015, smooth=True,
    ))

    # Graceful Layered Curling Incense Smoke: slender main S-curl plume + delicate twisting companion tendril!
    smoke1_pts = [
        censer_c + Vector((-0.032, -0.014, 0.042)),
        censer_c + Vector((-0.064, -0.026, 0.056)),
        censer_c + Vector((-0.100, -0.036, 0.082)),
        censer_c + Vector((-0.132, -0.040, 0.116)),
        censer_c + Vector((-0.162, -0.038, 0.138)),
        censer_c + Vector((-0.194, -0.034, 0.136)),
        censer_c + Vector((-0.218, -0.030, 0.118)),
        censer_c + Vector((-0.230, -0.028, 0.100)),
    ]
    smoke1_rads = [0.0065, 0.0125, 0.0195, 0.0235, 0.0205, 0.0145, 0.0075, 0.0022]
    bm_sm1 = bmesh.new()
    loft_tube(bm_sm1, smoke1_pts, smoke1_rads, segs=10, aspect_x=1.22, aspect_y=0.66)
    objs.append(make_bmesh_obj("ClericCenser_SmokePlume", bm_sm1, mat_smoke, smooth=True))

    # Delicate fine swirling ribbon tendril curling softly above & alongside the main smoke plume!
    smoke2_pts = [
        censer_c + Vector((-0.028, -0.008, 0.052)),
        censer_c + Vector((-0.056, -0.018, 0.078)),
        censer_c + Vector((-0.088, -0.032, 0.112)),
        censer_c + Vector((-0.122, -0.044, 0.144)),
        censer_c + Vector((-0.156, -0.046, 0.164)),
        censer_c + Vector((-0.184, -0.040, 0.160)),
        censer_c + Vector((-0.198, -0.034, 0.146)),
    ]
    smoke2_rads = [0.0040, 0.0075, 0.0105, 0.0110, 0.0085, 0.0052, 0.0018]
    bm_sm2 = bmesh.new()
    loft_tube(bm_sm2, smoke2_pts, smoke2_rads, segs=8, aspect_x=1.15, aspect_y=0.65)
    objs.append(make_bmesh_obj("ClericCenser_SmokeTendril", bm_sm2, mat_smoke, smooth=True))

    return objs


def build_fantasy_cleric():
    hero = StudioHero(
        archetype="athletic",
        height_mult=1.01,
        hand_styles={"L": "grip", "R": "grip"},
        expression={"brow": 0.55},
    )
    hs = hero.total_scale

    # 1. Realistic weathered older medieval cleric face UV texture:
    #    - Soft feathered salt-and-pepper monastic tonsure hairline (NO hard boxy temple patches!),
    #    - Weathered forehead furrows, glabella frown crease, gaunt cheekbones, nasolabial folds,
    #    - Warm weathered nose/cheek undertones & resolute dark eyes!
    c_skin    = hex_rgb01("#cfa486")
    c_warm    = hex_rgb01("#c88b70")
    c_skin_sh = hex_rgb01("#996e55")
    c_skin_hi = hex_rgb01("#ddb69a")
    c_lip     = hex_rgb01("#976358")
    c_brow    = hex_rgb01("#3b3634")
    c_hair    = hex_rgb01("#3e3c3c")
    c_grey    = hex_rgb01("#777472")
    c_cassock = hex_rgb01("#282423")

    def paint_cleric(X, Y, Z, NY, FS):
        rgb = np.empty(X.shape + (3,), dtype=np.float32)
        rgb[:] = c_cassock

        is_head = np.isin(FS, list(FS_HEAD_ALL))
        is_hands = np.isin(FS, list(FS_HAND_L_ALL | FS_HAND_R_ALL))
        rgb[is_head] = c_skin
        rgb[is_hands] = c_skin * 0.95
        rgb[is_hands & (NY > 0.15)] = c_skin * 0.88 + c_skin_sh * 0.12

        # Warm weathered skin shine on smooth bald tonsure crown dome (Z > 1.622)
        bald_w = np.clip((Z - 1.616) / 0.035, 0.0, 1.0)
        bald_top = is_head & (Z > 1.616)
        rgb[bald_top] = c_skin * (1.0 - 0.30 * bald_w[bald_top, None]) + c_skin_hi * (0.30 * bald_w[bald_top, None])

        # Soft feathered salt-and-pepper monastic tonsure hairline blending naturally into the scalp!
        ax = np.abs(X)
        # Smooth organic height curve: slightly lower at temples (Y=-0.08), higher around back (+Y)
        z_hair_top = 1.612 + 0.008 * np.clip((Y + 0.06) / 0.10, 0.0, 1.0)
        z_hair_bot = 1.500 + 0.068 * np.clip((-Y - 0.01) / 0.08, 0.0, 1.0)
        w_top = np.clip((z_hair_top - Z) / 0.014, 0.0, 1.0)
        w_bot = np.clip((Z - z_hair_bot) / 0.014, 0.0, 1.0)
        w_fwd = np.clip((Y + 0.094) / 0.022, 0.0, 1.0)
        tonsure_w = w_top * w_bot * w_fwd
        tonsure_mask = is_head & (~np.isin(FS, list(FS_EARS))) & (tonsure_w > 0.05) & ((Y > -0.065) | (ax > 0.050))
        fleck = 0.5 + 0.5 * np.sin(X * 360.0) * np.cos(Z * 320.0)
        hair_col = c_hair * (0.72 + 0.28 * fleck[..., None]) + c_grey * (0.22 * fleck[..., None])
        rgb[tonsure_mask] = rgb[tonsure_mask] * (1.0 - tonsure_w[tonsure_mask, None]) + hair_col[tonsure_mask] * tonsure_w[tonsure_mask, None]

        # Realistic weathered older cleric face shading
        front_face = is_head & (Y < -0.055)
        # Warm weathered nose bridge & upper cheekbones
        nose_w = front_face & (Z > 1.522) & (Z < 1.568) & (ax < 0.015)
        rgb[nose_w] = rgb[nose_w] * 0.78 + c_warm * 0.22
        # Deep eye-socket hollows & dark eyelid crease
        eye_sh = front_face & (Z > 1.556) & (Z < 1.592) & (ax > 0.010) & (ax < 0.056)
        esw = np.exp(-(((ax - 0.032) / 0.022) ** 2 + ((Z - 1.576) / 0.015) ** 2))
        rgb[eye_sh] = rgb[eye_sh] * (1.0 - 0.44 * esw[eye_sh, None]) + c_skin_sh * (0.44 * esw[eye_sh, None])
        lash = np.isin(FS, list(FS_EYELIDS)) & (Y < -0.100)
        rgb[lash] = rgb[lash] * 0.60 + c_brow * 0.40

        # Weathered horizontal forehead worry furrows + solemn vertical glabella frown lines between brows!
        f_lines = (
            np.exp(-((Z - 1.613) / 0.0020) ** 2)
            + 0.85 * np.exp(-((Z - 1.624) / 0.0019) ** 2)
        ) * np.clip(1.0 - (ax / 0.044) ** 2, 0.0, 1.0)
        glabella = np.exp(-((ax - 0.006) / 0.0025) ** 2) * np.exp(-((Z - 1.592) / 0.008) ** 2)
        age_w = np.clip(0.32 * f_lines + 0.36 * glabella, 0.0, 0.48)
        age_m = front_face & (age_w > 0.05)
        rgb[age_m] = rgb[age_m] * (1.0 - age_w[age_m, None]) + c_skin_sh * age_w[age_m, None]

        # Gaunt cheek hollows & subtle nasolabial creases
        cheek_hollow = front_face & (Z > 1.482) & (Z < 1.545) & (ax > 0.030) & (ax < 0.062)
        rgb[cheek_hollow] = rgb[cheek_hollow] * 0.78 + c_skin_sh * 0.22
        nasolab = front_face & (Z > 1.495) & (Z < 1.538) & (np.abs(ax - (0.016 + (1.538 - Z) * 0.26)) < 0.0038)
        rgb[nasolab] = rgb[nasolab] * 0.78 + c_skin_sh * 0.22

        # Subtle older silver-grey stubble shadow on jaw & chin
        jaw_stubble = front_face & (Z > 1.452) & (Z < 1.505) & (ax < 0.052)
        rgb[jaw_stubble] = rgb[jaw_stubble] * 0.86 + c_grey * 0.14
        neck_sh = (Z > 1.375) & (Z < 1.460) & (ax < 0.078)
        rgb[neck_sh] = c_skin * 0.72 + c_skin_sh * 0.28

        lips = (FS == 8) & (Y < -0.102)
        rgb[lips] = c_skin * 0.46 + c_lip * 0.54

        # Stern weathered furrowed eyebrows
        brow_z = 1.591 + 0.0035 * np.sin(np.clip((ax - 0.010) / 0.041, 0.0, 1.0) * math.pi)
        brow_w = np.exp(-((Z - brow_z) / 0.0032) ** 2) * np.clip(1.0 - ((ax - 0.032) / 0.021) ** 4, 0.0, 1.0)
        brow_m = front_face & (ax > 0.010) & (ax < 0.054) & (brow_w > 0.12)
        rgb[brow_m] = rgb[brow_m] * (1.0 - 0.88 * brow_w[brow_m, None]) + c_brow * (0.88 * brow_w[brow_m, None])

        return rgb

    hero.paint_body_uv_texture("fantasy_cleric", paint_cleric, res=1024, roughness=0.78, mobile_mat_type=0)
    hero.paint_eyeballs(sclera_hex="#ebe5da", iris_hex="#4b4741", pupil_hex="#0a0b0e")

    # 2. Muted weathered monastic PBR materials
    mat_cassock   = make_pbr_mat("ClericCassock",  "#282423", metallic=0.00, roughness=0.87, coat=0.0, mobile_mat_type=0)
    mat_amice     = make_pbr_mat("ClericAmice",    "#2e2927", metallic=0.00, roughness=0.86, coat=0.0, mobile_mat_type=0)
    mat_lining    = make_pbr_mat("ClericLining",   "#1b1817", metallic=0.00, roughness=0.88, coat=0.0, mobile_mat_type=0)
    mat_gold      = make_pbr_mat("ClericGoldEmb",  "#9c7b38", metallic=0.22, roughness=0.60, coat=0.0, mobile_mat_type=0)
    mat_rope      = make_pbr_mat("ClericRope",     "#8f7b58", metallic=0.00, roughness=0.88, coat=0.0, mobile_mat_type=0)
    mat_hair      = make_pbr_mat("ClericHair",     "#464342", metallic=0.00, roughness=0.87, coat=0.0, mobile_mat_type=0)
    mat_leather   = make_pbr_mat("ClericLeather",  "#5a3c26", metallic=0.00, roughness=0.75, coat=0.0, mobile_mat_type=0)
    mat_bead_wood = make_pbr_mat("ClericBeadWood", "#4b301c", metallic=0.00, roughness=0.62, coat=0.0, mobile_mat_type=0)
    mat_boot      = make_pbr_mat("ClericBoot",     "#3e2c20", metallic=0.00, roughness=0.78, coat=0.0, mobile_mat_type=0)
    mat_sole      = make_pbr_mat("ClericSole",     "#1d1917", metallic=0.00, roughness=0.86, coat=0.0, mobile_mat_type=0)
    mat_silver    = make_pbr_mat("ClericSilver",   "#b8c0c9", metallic=0.88, roughness=0.28, coat=0.18, mobile_mat_type=1)
    mat_chain     = make_pbr_mat("ClericChain",    "#6b727c", metallic=0.85, roughness=0.34, coat=0.12, mobile_mat_type=1)
    mat_brass     = make_pbr_mat("ClericBrass",    "#b08a3e", metallic=0.86, roughness=0.30, coat=0.16, mobile_mat_type=1)
    mat_dark_gem  = make_pbr_mat("ClericRelicBg",  "#242a32", metallic=0.35, roughness=0.32, coat=0.30, mobile_mat_type=1)
    mat_relic_gem = make_pbr_mat(
        "ClericRelicGem", "#f2c66d", metallic=0.15, roughness=0.18, coat=0.45,
        emission_hex="#e6a83c", emission_strength=1.35, mobile_mat_type=3,
    )
    mat_smoke     = make_pbr_mat("ClericSmoke",    "#a8b1ba", metallic=0.00, roughness=0.76, coat=0.0, mobile_mat_type=0)

    # 3. Naturally Tapered Close-Cropped Sculpted Monastic Tonsure Hair Ring (ZERO earmuff step!)
    _build_cleric_tonsure_hair(hero, mat_hair)

    # 4. Worn dark monastic leather boots
    hero.build_fitted_boots("ClericBoots", mat_boot, top_z=0.33, cuff_flare=0.008, sole_mat=mat_sole)

    # 5. Loose Monastic Cassock Upper Tunic & Wide Flared Monastic Sleeves + Gold Cuffs & Dark Linings
    hero.extract_shell(
        "ClericCassockUpper",
        lambda rx, ry, rz, fs: (0.895 <= rz <= 1.385) and (abs(rx) < 0.195) and (fs in (1, 18, 19)),
        mat_cassock, offset=0.013, thickness=0.013, smooth_iters=4,
    )
    hero.extract_shell(
        "ClericSleeves",
        lambda rx, ry, rz, fs: (fs in (11, 12, 20, 21)) and (rz > 0.908),
        mat_cassock, offset=0.014, thickness=0.012,
        cuff_z_band=(0.908, 1.050), cuff_flare=0.035, smooth_iters=3,
    )
    hero.extract_shell(
        "ClericSleeveGoldTrim",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.908 <= rz <= 0.938),
        mat_gold, offset=0.024, thickness=0.006,
        cuff_z_band=(0.908, 0.938), cuff_flare=0.015, smooth_iters=2,
    )
    hero.extract_shell(
        "ClericInnerSleeveCuff",
        lambda rx, ry, rz, fs: (fs in (11, 12)) and (0.888 <= rz <= 0.922),
        mat_lining, offset=0.009, thickness=0.006, smooth_iters=2,
    )

    # 6. Chest vertical gold-embroidered scapular borders + small embroidered chest stole cross!
    body_vs = [v.co for v in hero.body.data.vertices]

    def _front_y(z_val, x_val=0.0):
        near = [p.y for p in body_vs if abs(p.z - z_val) < 0.030 * hs and abs(p.x - x_val) < 0.032 * hs and p.y < 0]
        return (min(near) if near else -0.128 * hs)

    for sgn, lbl in ((-1.0, "R"), (1.0, "L")):
        pts_v = []
        for k in range(6):
            z_k = (1.225 - k * 0.052) * hs
            x_k = sgn * 0.056 * hs
            y_k = _front_y(z_k, x_k) - 0.028 * hs
            pts_v.append(Vector((x_k, y_k, z_k)))
        bm_v = bmesh.new()
        loft_tube(bm_v, pts_v, [0.0072 * hs] * len(pts_v), segs=6, aspect_x=1.2, aspect_y=0.55)
        hero.attach_rigid_to_bone(make_bmesh_obj(f"ClericChestGold_{lbl}", bm_v, mat_gold, smooth=True), "chest")

    # Small embroidered gold cross motif centered on lower chest stole (below amice, above rope cincture)
    z_cx = 1.075 * hs
    y_cx = _front_y(z_cx, 0.0) - 0.029 * hs
    hero.attach_rigid_to_bone(
        add_faceted_box("ClericChestStoleCrossV", Vector((0.0, y_cx, z_cx)), (0.008 * hs, 0.006 * hs, 0.044 * hs), None, mat_gold, bevel=0.0015 * hs),
        "chest",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box("ClericChestStoleCrossH", Vector((0.0, y_cx, z_cx + 0.006 * hs)), (0.032 * hs, 0.006 * hs, 0.008 * hs), None, mat_gold, bevel=0.0015 * hs),
        "chest",
    )

    # 7. Braided Hemp Rope Waist Cincture + Ornate Leather Scripture Pouch
    bz = 0.968 * hs
    bm_rope = bmesh.new()
    segs_r = 40
    for strand in (0, 1):
        r_pts = []
        for i in range(segs_r + 1):
            ang = 2.0 * math.pi * i / segs_r
            ca, sa = math.cos(ang), math.sin(ang)
            rx = 0.172 * hs
            ry = 0.136 * hs
            twist = ang * 11.0 + strand * math.pi
            dz_t = math.sin(twist) * 0.0088 * hs
            dr_t = math.cos(twist) * 0.0058 * hs
            r_pts.append(Vector((ca * (rx + dr_t), -0.014 * hs + sa * (ry + dr_t), bz + dz_t)))
        loft_tube(bm_rope, r_pts, [0.011 * hs] * len(r_pts), segs=6, cap_start=False, cap_end=False)
    hero.attach_rigid_to_bone(make_bmesh_obj("ClericRopeCincture", bm_rope, mat_rope, smooth=True), "pelvis")

    by_belt = _front_y(bz, 0.0) - 0.032 * hs
    hero.attach_rigid_to_bone(
        add_sphere_part("ClericRopeKnot", Vector((0.0, by_belt, bz)), 0.021 * hs, mat_rope, segs=10, rings=8, scale_vec=(1.2, 0.85, 0.95)),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "ClericBeltPouch",
            Vector((-0.172 * hs, by_belt + 0.070 * hs, bz - 0.064 * hs)),
            (0.058 * hs, 0.046 * hs, 0.092 * hs),
            rot_deg(8, -10, 48), mat_leather, bevel=0.007 * hs,
        ),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "ClericPouchFlap",
            Vector((-0.184 * hs, by_belt + 0.056 * hs, bz - 0.042 * hs)),
            (0.054 * hs, 0.036 * hs, 0.036 * hs),
            rot_deg(8, -10, 48), mat_leather, bevel=0.005 * hs,
        ),
        "pelvis",
    )
    hero.attach_rigid_to_bone(
        add_faceted_box(
            "ClericPouchBuckle",
            Vector((-0.194 * hs, by_belt + 0.048 * hs, bz - 0.058 * hs)),
            (0.015 * hs, 0.014 * hs, 0.018 * hs),
            rot_deg(8, -10, 48), mat_brass, bevel=0.002 * hs,
        ),
        "pelvis",
    )

    # 8. POSE: Solemn Relic Cleric
    pose_angles = {
        "pelvis": (-1, -3, 0),
        "spine":  ( 0, -2, 0),
        "chest":  ( 0, -2, 0),
        "neck":   ( 2,  3, 0),
        "head":   ( 2,  4, 0),
    }
    ik_targets = {
        "leg.L": {"target": ( 0.140 * hs,  0.025 * hs, 0.075 * hs), "pole": ( 0.20 * hs, -0.65 * hs, 0.48 * hs)},
        "leg.R": {"target": (-0.145 * hs, -0.025 * hs, 0.075 * hs), "pole": (-0.20 * hs, -0.68 * hs, 0.48 * hs)},
        "arm.R": {
            "target": (-0.330 * hs, -0.225 * hs, 1.345 * hs),
            "pole":   (-0.455 * hs,  0.145 * hs, 1.045 * hs),
            "hand_euler": (10, 12, 8),
        },
        "arm.L": {
            "target": ( 0.340 * hs, -0.215 * hs, 0.995 * hs),
            "pole":   ( 0.450 * hs,  0.220 * hs, 1.080 * hs),
            "hand_euler": (-12, -16, -10),
        },
    }
    bones = hero.pose_and_finalize(
        pose_angles=pose_angles,
        target_scale=0.88,
        floor_z=0.0,
        pelvis_offset=(0.0, 0.0, -0.032 * hs),
        ik_targets=ik_targets,
        level_feet=("L", "R"),
        hand_twists={"R": 18.0, "L": -20.0},
    )

    # 9. Recenter XY over base origin & seat soles cleanly on upgraded circular stone-and-turf base
    recenter_hero_xy(hero, bones, _measure_feet_center_xy(hero))
    base_objs, base_top_z = build_fantasy_base("Cleric", radius=0.44, height=0.090, style="stone_turf", seed=22)
    dz = seat_objs_on_base(hero.all_objs, base_top_z, sink=0.005)
    _shift_bones_z(bones, dz)

    # 10. Richly Pleated Draped Shoulder Amice with Continuous Gold Embroidered Rim + Silver Cross Pendant!
    chest_blockers = [o for o in hero.all_objs if o is hero.body or "ClericCassockUpper" in o.name or "ClericSleeves" in o.name]
    amice_objs = _build_draped_shoulder_capelet(
        "ClericShoulderAmice",
        neck_pos=bones["neck"]["head"],
        sh_L=bones["uarm.L"]["head"],
        sh_R=bones["uarm.R"]["head"],
        chest_pos=bones["chest"]["tail"],
        body_objs=chest_blockers,
        mat_cloth=mat_amice,
        mat_trim=mat_gold,
        front_drop=0.168,
        side_drop=0.188,
        back_drop=0.222,
        front_v_drop=0.060,
        collar_r=0.070,
        outer_rx=0.244,
        outer_ry=0.170,
        fold_amp=0.012,
        trim_radius=0.0068,
    )
    for ao in amice_objs:
        hero.add_post_prop(ao)

    amice_vs = [v.co for v in amice_objs[0].data.vertices]
    neck_h = bones["neck"]["head"]

    def _amice_front_y(x_q, z_q):
        near = [p.y for p in amice_vs if abs(p.z - z_q) < 0.032 and abs(p.x - x_q) < 0.030 and p.y < neck_h.y]
        return (min(near) if near else (neck_h.y - 0.135))

    cross_x = neck_h.x
    cross_z = neck_h.z - 0.178
    cross_y = _amice_front_y(cross_x, cross_z) - 0.007
    hero.add_post_prop(add_faceted_box("ClericCross_V", Vector((cross_x, cross_y, cross_z)), (0.010, 0.007, 0.064), None, mat_silver, bevel=0.0016))
    hero.add_post_prop(add_faceted_box("ClericCross_H", Vector((cross_x, cross_y, cross_z + 0.010)), (0.044, 0.007, 0.010), None, mat_silver, bevel=0.0016))
    hero.add_post_prop(add_sphere_part("ClericCross_Boss", Vector((cross_x, cross_y - 0.003, cross_z + 0.010)), 0.0065, mat_silver, segs=8, rings=6, scale_vec=(1.0, 0.6, 1.0)))
    for sgn in (-1.0, 1.0):
        c_pts = []
        for k in range(6):
            t = k / 5.0
            xk = cross_x + sgn * (0.058 * (t ** 0.78))
            zk = (cross_z + 0.030) + 0.168 * t
            yk = _amice_front_y(xk, zk) - (0.005 * (1.0 - 0.8 * (t ** 2)))
            if k == 5:
                yk += 0.016
            c_pts.append(Vector((xk, yk, zk)))
        bm_c = bmesh.new()
        loft_tube(bm_c, c_pts, [0.0028] * len(c_pts), segs=6)
        hero.add_post_prop(make_bmesh_obj(f"ClericCrossCord_{sgn:.0f}", bm_c, mat_silver, smooth=True))

    # 11. Deeper Pleated Ankle-Length Monastic Skirt + Gold-Trimmed Gothic-Cross Scapular + Hanging Rosary Beads!
    rope_b = hero.get_posed_mesh_bounds(lambda n: n == "ClericRopeCincture")
    waist_z = rope_b["min"].z + 0.012
    pel_c = Vector((rope_b["center"].x, rope_b["center"].y, waist_z))
    hem_z = base_top_z + 0.042
    leg_blockers = [o for o in hero.all_objs if o is hero.body or "ClericBoots" in o.name]

    skirt_objs = build_medieval_robe_skirt(
        "ClericCassockSkirt",
        pel_c,
        waist_z=waist_z,
        hem_z=hem_z,
        top_rx=0.164,
        top_ry=0.132,
        bot_rx=0.286,
        bot_ry=0.234,
        body_objs=leg_blockers,
        mat=mat_cassock,
        trim_mat=None,
        pleats=12,
        pleat_amp=0.016,
        hem_tatter=0.009,
        seed=22,
    )
    for so in skirt_objs:
        hero.add_post_prop(so)

    scapular_objs = _build_cleric_scapular_and_trim(
        pel_c, waist_z, hem_z, leg_blockers + skirt_objs, mat_cassock, mat_gold,
    )
    for sc_o in scapular_objs:
        hero.add_post_prop(sc_o)

    # Hanging wooden & brass monastic rosary beads dangling beside the right-hip leather scripture pouch!
    rosary_anchor = Vector((pel_c.x - 0.105, rope_b["min"].y + 0.016, waist_z + 0.006))
    for rbo in _build_cleric_rosary(rosary_anchor, mat_bead_wood, mat_brass, mat_rope):
        hero.add_post_prop(rbo)

    # 12. Upgraded 12-Spike Filigree Silver Sunburst Reliquary with luminous relic gem core in hand.R!
    hand_R = _measure_posed_hand(hero, "R")
    for ro in _build_cleric_sunburst_reliquary(hand_R["grip_center"], mat_silver, mat_dark_gem, mat_relic_gem):
        hero.add_post_prop(ro)

    # 13. Pierced Gothic Brass Censer on Finer Interlocking Chains + Layered Curling Smoke in hand.L!
    hand_L = _measure_posed_hand(hero, "L")
    waist_chain_anchor = Vector((pel_c.x + 0.025, rope_b["min"].y - 0.006, waist_z + 0.010))
    bm_wr = bmesh.new()
    _add_chain_link_mesh(bm_wr, waist_chain_anchor, Vector((0, 0, -1)), Vector((1, 0, 0)), length=0.022, width=0.014, wire_r=0.0026)
    hero.add_post_prop(make_bmesh_obj("ClericWaistChainRing", bm_wr, mat_chain, smooth=True))

    for co in _build_cleric_censer_and_smoke(
        hand_L["grip_center"], waist_chain_anchor, mat_brass, mat_chain, mat_dark_gem, mat_smoke,
    ):
        hero.add_post_prop(co)

    all_objs = hero.all_objs + base_objs
    export_and_verify_mini("fantasy_cleric", all_objs, mobile_target_tris=10200)


if __name__ == "__main__":
    build_fantasy_mage()
    build_fantasy_cleric()
    print("[DONE] Built & verified Round 2 fantasy_mage and fantasy_cleric!")
