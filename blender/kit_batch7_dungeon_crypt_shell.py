"""
MONTAILLOU TABLETOP RPG — Batch 7 Sunken Crypt Cathedral Architecture (Blender 5.2.1)

Sculpts, grounds cleanly at Z=0, applies hand-painted tabletop wash/AO, exports dual
(.glb + mobile WebGL2 .json with mobile_target_tris=9000), and renders 4-angle studio
QA sheets for SIX monumental Full-3D Cutaway Montaillou Sunken Crypt Boss Arena pieces
matched 1:1 to approved concept artworks (concept_v2_12a & concept_v2_12b):

  1. dng_crypt_wall_gallery     — Two-story cutaway Gothic stone catacomb perimeter wall
                                  (6.0u EXACT W x 2.6u D x 4.8u H; upper gallery z=1.15u)
  2. dng_crypt_gallery_stairs   — Grand Gothic stone choir gallery staircase
                                  (4.4u W x 3.6u D x 2.4u H; climbs z=0 -> z=1.15u)
  3. dng_crypt_rose_apse        — Monumental Gothic Stained-Glass Rose-Window Apse Backdrop
                                  (9.2u W x 3.6u D x 6.6u H)
  4. dng_crypt_south_gate_wall  — Cutaway Gothic South Fortress Entrance Wall & Portcullis
                                  (9.0u W x 2.2u D x 4.6u H)
  5. dng_crypt_ritual_floor_dais — Circular Stepped Occult Ritual Floor Medallion
                                  (7.6u x 7.6u x 0.28u H; magma cracks & violet-gold sigil)
  6. dng_crypt_chained_pillar   — Tall Carved Gothic Octagonal Chained Ember Pillar
                                  (1.8u x 1.8u x 4.4u H; spiral chains, torches & brazier)

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y into the crypt hall; Up is +Z.
Supports CLI filtering via: -- <asset_id> [<asset_id2> ...]
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from fantasy_shared import (
    clear_scene,
    export_and_verify_terrain,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)

MOBILE_TRIS = 9000


# ===========================================================================
# Shared Gothic Crypt PBR Palette
# ===========================================================================

def make_crypt_palette(prefix):
    """Unified matte Gothic cathedral limestone, forged iron, crimson cloth & glowing occult emissives."""
    return {
        # Matte weathered Gothic stonework (roughness 0.78 - 0.90)
        "stone": make_pbr_mat(f"{prefix}_Stone", "#626469", metallic=0.01, roughness=0.85, mobile_mat_type=0),
        "stone_l": make_pbr_mat(f"{prefix}_StoneLight", "#7a7b7f", metallic=0.01, roughness=0.81, mobile_mat_type=0),
        "stone_d": make_pbr_mat(f"{prefix}_StoneDark", "#47494f", metallic=0.02, roughness=0.88, mobile_mat_type=0),
        "stone_w": make_pbr_mat(f"{prefix}_StoneWarm", "#716b61", metallic=0.01, roughness=0.84, mobile_mat_type=0),
        "slate_d": make_pbr_mat(f"{prefix}_SlateDark", "#2d3038", metallic=0.02, roughness=0.80, mobile_mat_type=0),
        "slate_m": make_pbr_mat(f"{prefix}_SlateMid", "#3f434c", metallic=0.02, roughness=0.82, mobile_mat_type=0),
        "moss": make_pbr_mat(f"{prefix}_CryptMoss", "#3f522e", metallic=0.0, roughness=0.90, mobile_mat_type=0),

        # Forged wrought iron & aged gilt trim
        "iron": make_pbr_mat(f"{prefix}_WroughtIron", "#24272f", metallic=0.84, roughness=0.42, mobile_mat_type=1),
        "iron_l": make_pbr_mat(f"{prefix}_IronHighlight", "#434956", metallic=0.86, roughness=0.34, mobile_mat_type=1),
        "gold": make_pbr_mat(f"{prefix}_AgedGold", "#c49c42", metallic=0.78, roughness=0.38, mobile_mat_type=1),

        # Storytelling organics & cloth
        "bone": make_pbr_mat(f"{prefix}_IvoryBone", "#d2c5a8", metallic=0.0, roughness=0.76, mobile_mat_type=0),
        "bone_d": make_pbr_mat(f"{prefix}_AgedBone", "#b3a487", metallic=0.0, roughness=0.80, mobile_mat_type=0),
        "cavity": make_pbr_mat(f"{prefix}_DeepShadow", "#181515", metallic=0.0, roughness=0.92, mobile_mat_type=0),
        "crimson": make_pbr_mat(f"{prefix}_CrimsonCloth", "#7d1d24", metallic=0.0, roughness=0.88, mobile_mat_type=0),
        "crimson_d": make_pbr_mat(f"{prefix}_CrimsonTrim", "#521217", metallic=0.0, roughness=0.90, mobile_mat_type=0),
        "wood_d": make_pbr_mat(f"{prefix}_CryptOak", "#3d2c20", metallic=0.0, roughness=0.86, mobile_mat_type=0),
        "wax": make_pbr_mat(f"{prefix}_TallowWax", "#e5d8b8", metallic=0.0, roughness=0.74, mobile_mat_type=0),
        "coal": make_pbr_mat(f"{prefix}_Charcoal", "#1f1b1a", metallic=0.0, roughness=0.92, mobile_mat_type=0),

        # Emissive flames & embers (tuned for deep rich saturation under AgX!)
        "ember": make_pbr_mat(
            f"{prefix}_Ember", "#b91c1c", metallic=0.0, roughness=0.35,
            emission_hex="#dc2626", emission_strength=2.2, mobile_mat_type=3,
        ),
        "flame_o": make_pbr_mat(
            f"{prefix}_FlameOuter", "#ea580c", metallic=0.0, roughness=0.22,
            emission_hex="#dc2626", emission_strength=2.4, mobile_mat_type=3,
        ),
        "flame_h": make_pbr_mat(
            f"{prefix}_FlameHot", "#f59e0b", metallic=0.0, roughness=0.16,
            emission_hex="#f59e0b", emission_strength=2.9, mobile_mat_type=3,
        ),

        # Emissive molten magma & arcane sigil
        "magma_red": make_pbr_mat(
            f"{prefix}_MagmaRed", "#991b1b", metallic=0.0, roughness=0.28,
            emission_hex="#dc2626", emission_strength=2.1, mobile_mat_type=3,
        ),
        "magma_org": make_pbr_mat(
            f"{prefix}_MagmaOrange", "#ea580c", metallic=0.0, roughness=0.20,
            emission_hex="#ea580c", emission_strength=2.7, mobile_mat_type=3,
        ),
        "magma_hot": make_pbr_mat(
            f"{prefix}_MagmaHot", "#f59e0b", metallic=0.0, roughness=0.15,
            emission_hex="#fbbf24", emission_strength=3.3, mobile_mat_type=3,
        ),
        "sigil_v": make_pbr_mat(
            f"{prefix}_SigilViolet", "#9333ea", metallic=0.0, roughness=0.20,
            emission_hex="#7e22ce", emission_strength=2.6, mobile_mat_type=3,
        ),
        "sigil_g": make_pbr_mat(
            f"{prefix}_SigilGold", "#d97706", metallic=0.0, roughness=0.20,
            emission_hex="#f59e0b", emission_strength=2.6, mobile_mat_type=3,
        ),

        # Luminous occult stained glass (deep vivid violet -> magenta -> crimson -> amber -> gold)
        "glass_v": make_pbr_mat(
            f"{prefix}_GlassViolet", "#7e22ce", metallic=0.0, roughness=0.20,
            emission_hex="#6b21a8", emission_strength=2.4, mobile_mat_type=3,
        ),
        "glass_m": make_pbr_mat(
            f"{prefix}_GlassMagenta", "#c026d3", metallic=0.0, roughness=0.20,
            emission_hex="#a21caf", emission_strength=2.5, mobile_mat_type=3,
        ),
        "glass_c": make_pbr_mat(
            f"{prefix}_GlassCrimson", "#dc2626", metallic=0.0, roughness=0.20,
            emission_hex="#b91c1c", emission_strength=2.4, mobile_mat_type=3,
        ),
        "glass_a": make_pbr_mat(
            f"{prefix}_GlassAmber", "#ea580c", metallic=0.0, roughness=0.18,
            emission_hex="#d97706", emission_strength=2.6, mobile_mat_type=3,
        ),
        "glass_g": make_pbr_mat(
            f"{prefix}_GlassGold", "#eab308", metallic=0.0, roughness=0.16,
            emission_hex="#f59e0b", emission_strength=2.8, mobile_mat_type=3,
        ),
    }


# ===========================================================================
# Low-Level BMesh Geometric Primitives (Watertight, Zero Z-Fighting)
# ===========================================================================

def _hash_noise(x, y, z, seed=0):
    s = float(seed) * 1.37
    a = math.sin(x * 7.3 + y * 5.1 + z * 6.7 + s)
    b = math.cos(x * 13.1 - y * 11.7 + z * 9.3 - s * 1.7)
    c = math.sin(x * 23.7 + y * 19.3 - z * 17.9 + s * 2.3)
    return a * 0.52 + b * 0.32 + c * 0.16


def bm_add_prism(bm, center, r_bot, r_top, height, segs=8, rot_z=0.0, bevel=0.0):
    """Watertight vertical polygonal frustum/prism along +Z."""
    cx, cy, cz = float(center[0]), float(center[1]), float(center[2])
    z0 = cz - height * 0.5
    z1 = cz + height * 0.5
    if bevel > 1e-5 and bevel * 2.4 < height and bevel * 2.4 < min(r_bot, r_top):
        levels = [
            (z0, r_bot - bevel),
            (z0 + bevel, r_bot),
            (z1 - bevel, r_top),
            (z1, r_top - bevel),
        ]
    else:
        levels = [(z0, r_bot), (z1, r_top)]

    rings = []
    for lz, lr in levels:
        ring = []
        for k in range(segs):
            a = rot_z + 2.0 * math.pi * k / segs
            ring.append(bm.verts.new(Vector((cx + math.cos(a) * lr, cy + math.sin(a) * lr, lz))))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])


def bm_add_xz_disc(bm, cx, y_c, cz, r, thick_y, segs=16):
    """Watertight vertical disc lying in XZ plane (axis along Y) for stained-glass medallions."""
    y0, y1 = y_c - thick_y * 0.5, y_c + thick_y * 0.5
    vf = [
        bm.verts.new(Vector((cx + math.cos(2.0 * math.pi * k / segs) * r, y0, cz + math.sin(2.0 * math.pi * k / segs) * r)))
        for k in range(segs)
    ]
    vb = [
        bm.verts.new(Vector((cx + math.cos(2.0 * math.pi * k / segs) * r, y1, cz + math.sin(2.0 * math.pi * k / segs) * r)))
        for k in range(segs)
    ]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((vf[k], vf[nk], vb[nk], vb[k]))
    bm.faces.new(list(reversed(vf)))
    bm.faces.new(vb)


def bm_add_xz_ring(bm, cx, y_c, cz, r_in, r_out, thick_y, segs=24):
    """Watertight vertical stone/glass ring lying in XZ plane (axis along Y) for Rose Window tracery."""
    y0, y1 = y_c - thick_y * 0.5, y_c + thick_y * 0.5
    fi, fo, bi, bo = [], [], [], []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        fi.append(bm.verts.new(Vector((cx + ca * r_in, y0, cz + sa * r_in))))
        fo.append(bm.verts.new(Vector((cx + ca * r_out, y0, cz + sa * r_out))))
        bi.append(bm.verts.new(Vector((cx + ca * r_in, y1, cz + sa * r_in))))
        bo.append(bm.verts.new(Vector((cx + ca * r_out, y1, cz + sa * r_out))))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((fi[k], fo[k], fo[nk], fi[nk]))
        bm.faces.new((bi[nk], bo[nk], bo[k], bi[k]))
        bm.faces.new((fi[k], fi[nk], bi[nk], bi[k]))
        bm.faces.new((fo[nk], fo[k], bo[k], bo[nk]))


def bm_add_xy_ring(bm, cx, cy, z_bot, z_top, r_in, r_out, segs=36, a0=0.0, a1=None):
    """Watertight horizontal circular ring or arc slab in XY plane (axis along Z)."""
    closed = (a1 is None)
    if closed:
        a1 = a0 + 2.0 * math.pi
    n_pts = segs if closed else segs + 1
    bi, bo, ti, to = [], [], [], []
    for k in range(n_pts):
        a = a0 + (a1 - a0) * (k / float(segs))
        ca, sa = math.cos(a), math.sin(a)
        bi.append(bm.verts.new(Vector((cx + ca * r_in, cy + sa * r_in, z_bot))))
        bo.append(bm.verts.new(Vector((cx + ca * r_out, cy + sa * r_out, z_bot))))
        ti.append(bm.verts.new(Vector((cx + ca * r_in, cy + sa * r_in, z_top))))
        to.append(bm.verts.new(Vector((cx + ca * r_out, cy + sa * r_out, z_top))))
    for k in range(segs):
        nk = (k + 1) % segs if closed else (k + 1)
        bm.faces.new((ti[k], to[k], to[nk], ti[nk]))
        bm.faces.new((bi[nk], bo[nk], bo[k], bi[k]))
        bm.faces.new((bi[k], ti[k], ti[nk], bi[nk]))
        bm.faces.new((bo[nk], to[nk], to[k], bo[k]))
    if not closed:
        bm.faces.new((bi[0], bo[0], to[0], ti[0]))
        bm.faces.new((bi[-1], ti[-1], to[-1], bo[-1]))


def bm_add_xy_ribbon(bm, pts_xy, half_w, z_bot, z_top):
    """Watertight horizontal glowing magma fissure or arcane rune ribbon following a 2D polyline."""
    n = len(pts_xy)
    if n < 2:
        return
    # Compute smooth mitered left/right normals at each vertex
    left_b, right_b, left_t, right_t = [], [], [], []
    for i in range(n):
        p = Vector((pts_xy[i][0], pts_xy[i][1], 0.0))
        if i == 0:
            d = (Vector((pts_xy[1][0], pts_xy[1][1], 0.0)) - p).normalized()
        elif i == n - 1:
            d = (p - Vector((pts_xy[n - 2][0], pts_xy[n - 2][1], 0.0))).normalized()
        else:
            d1 = (p - Vector((pts_xy[i - 1][0], pts_xy[i - 1][1], 0.0))).normalized()
            d2 = (Vector((pts_xy[i + 1][0], pts_xy[i + 1][1], 0.0)) - p).normalized()
            d = (d1 + d2)
            d = d.normalized() if d.length > 1e-5 else d1
        nrm = Vector((-d.y, d.x, 0.0))
        w = half_w[i] if isinstance(half_w, (list, tuple)) else float(half_w)
        pl = p + nrm * w
        pr = p - nrm * w
        left_b.append(bm.verts.new(Vector((pl.x, pl.y, z_bot))))
        right_b.append(bm.verts.new(Vector((pr.x, pr.y, z_bot))))
        left_t.append(bm.verts.new(Vector((pl.x, pl.y, z_top))))
        right_t.append(bm.verts.new(Vector((pr.x, pr.y, z_top))))
    for i in range(n - 1):
        bm.faces.new((left_t[i], right_t[i], right_t[i + 1], left_t[i + 1]))
        bm.faces.new((right_b[i], left_b[i], left_b[i + 1], right_b[i + 1]))
        bm.faces.new((left_b[i], left_t[i], left_t[i + 1], left_b[i + 1]))
        bm.faces.new((right_t[i], right_b[i], right_b[i + 1], right_t[i + 1]))
    bm.faces.new((left_b[0], right_b[0], right_t[0], left_t[0]))
    bm.faces.new((right_b[-1], left_b[-1], left_t[-1], right_t[-1]))


def bm_add_sphere(bm, center, rx, ry, rz, segs=8, rings=6, rot_mat3=None):
    """Compact ellipsoid directly into `bm`."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segs, v_segments=rings, radius=1.0)
    bmesh.ops.scale(tmp, vec=(rx, ry, rz), verts=tmp.verts)
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_rock(bm, center, radii, seed=1, subdivs=1, chiseled=0.22, flat_bottom_z=None):
    """Sculpted chiseled stone/ember/moss cushion directly into `bm`."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = radii
    for v in tmp.verts:
        p = v.co.copy()
        nv = _hash_noise(p.x * 2.1, p.y * 2.1, p.z * 2.1, seed)
        p *= (1.0 + chiseled * nv)
        v.co = Vector((p.x * rx, p.y * ry, p.z * rz))
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)), verts=tmp.verts)
    if flat_bottom_z is not None:
        for v in tmp.verts:
            if v.co.z < flat_bottom_z:
                v.co.z = flat_bottom_z
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def _pointed_arch_curve(arch_cx, half_w, spring_z, peak_z, half_segs=7):
    """Ordered (x, z) points along a true Gothic pointed arch from right jamb over apex to left jamb."""
    h = max(0.05, peak_z - spring_z)
    w = max(0.05, half_w)
    pts = []
    if h >= w * 0.92:
        d = (h * h - w * w) / (2.0 * w)
        R = w + d
        ang_top = math.atan2(h, d)
        for i in range(half_segs + 1):
            a = ang_top * (i / float(half_segs))
            pts.append(((arch_cx - d) + math.cos(a) * R, spring_z + math.sin(a) * R))
        for i in range(half_segs - 1, -1, -1):
            a = ang_top * (i / float(half_segs))
            pts.append(((arch_cx + d) - math.cos(a) * R, spring_z + math.sin(a) * R))
    else:
        total = half_segs * 2
        for i in range(total + 1):
            a = math.pi * (i / float(total))
            pts.append((arch_cx + math.cos(a) * w, spring_z + math.sin(a) * h))
    return pts


def bm_add_pointed_arch_wall(bm, x_min, x_max, y_min, y_max, z_bot, z_top, arch_cx, arch_half_w, arch_spring_z, arch_peak_z, half_segs=7):
    """Watertight Gothic wall pierced by a full open pointed-arch passage/window."""
    if arch_cx - arch_half_w > x_min + 1e-4:
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * (x_min + (arch_cx - arch_half_w)), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            ((arch_cx - arch_half_w) - x_min, y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )
    if x_max > arch_cx + arch_half_w + 1e-4:
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * ((arch_cx + arch_half_w) + x_max), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            (x_max - (arch_cx + arch_half_w), y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )

    curve = _pointed_arch_curve(arch_cx, arch_half_w, arch_spring_z, arch_peak_z, half_segs=half_segs)
    f_in, f_out, b_in, b_out = [], [], [], []
    for ax, az in curve:
        f_in.append(bm.verts.new(Vector((ax, y_min, az))))
        f_out.append(bm.verts.new(Vector((ax, y_min, z_top))))
        b_in.append(bm.verts.new(Vector((ax, y_max, az))))
        b_out.append(bm.verts.new(Vector((ax, y_max, z_top))))

    for i in range(len(curve) - 1):
        bm.faces.new((f_in[i], f_out[i], f_out[i + 1], f_in[i + 1]))
        bm.faces.new((b_in[i + 1], b_out[i + 1], b_out[i], b_in[i]))
        bm.faces.new((f_in[i], f_in[i + 1], b_in[i + 1], b_in[i]))
        bm.faces.new((f_out[i + 1], f_out[i], b_out[i], b_out[i + 1]))

    bm.faces.new((f_in[0], b_in[0], b_out[0], f_out[0]))
    bm.faces.new((f_out[-1], b_out[-1], b_in[-1], f_in[-1]))


def bm_add_pointed_arch_molding(bm, arch_cx, y_center, depth_y, arch_half_w, arch_spring_z, arch_peak_z, band_w=0.14, z_jamb_bot=None, half_segs=7):
    """Sculpted Gothic pointed stone archivolt molding ring + optional vertical jamb moldings + keystone."""
    inner_pts = _pointed_arch_curve(arch_cx, arch_half_w - 0.01, arch_spring_z, arch_peak_z, half_segs=half_segs)
    outer_pts = _pointed_arch_curve(arch_cx, arch_half_w + band_w, arch_spring_z, arch_peak_z + band_w * 1.15, half_segs=half_segs)

    y0 = y_center - depth_y * 0.5
    y1 = y_center + depth_y * 0.5
    fi, fo, bi, bo = [], [], [], []
    for (ix, iz), (ox, oz) in zip(inner_pts, outer_pts):
        fi.append(bm.verts.new(Vector((ix, y0, iz))))
        fo.append(bm.verts.new(Vector((ox, y0, oz))))
        bi.append(bm.verts.new(Vector((ix, y1, iz))))
        bo.append(bm.verts.new(Vector((ox, y1, oz))))

    for i in range(len(inner_pts) - 1):
        bm.faces.new((fi[i], fo[i], fo[i + 1], fi[i + 1]))
        bm.faces.new((bi[i + 1], bo[i + 1], bo[i], bi[i]))
        bm.faces.new((fi[i], fi[i + 1], bi[i + 1], bi[i]))
        bm.faces.new((fo[i + 1], fo[i], bo[i], bo[i + 1]))

    bm.faces.new((fi[0], bi[0], bo[0], fo[0]))
    bm.faces.new((fo[-1], bo[-1], bi[-1], fi[-1]))

    if z_jamb_bot is not None and arch_spring_z > z_jamb_bot + 0.02:
        jh = arch_spring_z - z_jamb_bot
        jm = 0.5 * (z_jamb_bot + arch_spring_z)
        for sgn in (-1.0, 1.0):
            jx = arch_cx + sgn * (arch_half_w + band_w * 0.48)
            bm_add_chamfer_box(bm, Vector((jx, y_center, jm)), (band_w * 1.04, depth_y * 0.96, jh), bevel=0.014)
            bm_add_chamfer_box(
                bm,
                Vector((jx, y_center, arch_spring_z)),
                (band_w * 1.38, depth_y * 1.18, 0.085),
                bevel=0.015,
            )

    bm_add_chamfer_box(
        bm,
        Vector((arch_cx, y_center, arch_peak_z + band_w * 0.62)),
        (band_w * 1.15, depth_y * 1.24, band_w * 1.48),
        bevel=0.018,
    )


def bm_add_pointed_panel_fill(bm, arch_cx, y_center, thick_y, arch_half_w, z_bot, arch_spring_z, arch_peak_z, half_segs=7):
    """Watertight pointed-arch slab for glowing stained-glass lancets or recessed dark ossuary backs."""
    curve = _pointed_arch_curve(arch_cx, arch_half_w, arch_spring_z, arch_peak_z, half_segs=half_segs)
    prof = [(arch_cx + arch_half_w, z_bot)] + curve + [(arch_cx - arch_half_w, z_bot)]
    clean_prof = []
    for pt in prof:
        if not clean_prof or (abs(pt[0] - clean_prof[-1][0]) > 1e-4 or abs(pt[1] - clean_prof[-1][1]) > 1e-4):
            clean_prof.append(pt)
    y0 = y_center - thick_y * 0.5
    y1 = y_center + thick_y * 0.5
    vf = [bm.verts.new(Vector((px, y0, pz))) for px, pz in clean_prof]
    vb = [bm.verts.new(Vector((px, y1, pz))) for px, pz in clean_prof]
    n = len(clean_prof)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((vf[i], vf[ni], vb[ni], vb[i]))
    bm.faces.new(list(reversed(vf)))
    bm.faces.new(vb)


def bm_add_ashlar_relief(
    bm,
    x_min,
    x_max,
    y_face,
    normal_sign,
    z_bot,
    z_top,
    rows,
    cols,
    relief=0.036,
    skip_rects=None,
    rng=None,
    skip_prob=0.14,
):
    """Protruding coursed medieval ashlar blocks across a wall face (zero Z-fighting)."""
    if rng is None:
        rng = random.Random(101)
    if skip_rects is None:
        skip_rects = []
    rh = (z_top - z_bot) / float(max(1, rows))
    cw = (x_max - x_min) / float(max(1, cols))
    for ri in range(rows):
        zc = z_bot + (ri + 0.5) * rh
        offset = 0.5 * cw if (ri % 2 == 1) else 0.0
        for ci in range(cols + 1):
            bx0 = max(x_min + 0.015, x_min + ci * cw - offset + 0.015)
            bx1 = min(x_max - 0.015, x_min + (ci + 1) * cw - offset - 0.015)
            bw = bx1 - bx0
            if bw < 0.14 or rng.random() < skip_prob:
                continue
            xc = 0.5 * (bx0 + bx1)
            blocked = False
            for ex0, ex1, ez0, ez1 in skip_rects:
                if bx1 > ex0 and bx0 < ex1 and (zc + rh * 0.45) > ez0 and (zc - rh * 0.45) < ez1:
                    blocked = True
                    break
            if blocked:
                continue
            d_eff = relief * rng.uniform(0.75, 1.25)
            yc = y_face + normal_sign * (d_eff * 0.45)
            bm_add_chamfer_box(
                bm,
                Vector((xc, yc, zc)),
                (bw * 0.94, d_eff + 0.025, rh * 0.86),
                bevel=0.014,
            )


def bm_add_gothic_balustrade(bm_stone, bm_trim, x0, x1, y_c, z_base, height=0.68, spacing=0.24):
    """Carved Gothic stone gallery balustrade: plinth rail, lancet-headed balusters & molded coping."""
    span = x1 - x0
    if span < 0.15:
        return
    cx = 0.5 * (x0 + x1)
    bm_add_chamfer_box(bm_stone, Vector((cx, y_c, z_base + 0.055)), (span, 0.20, 0.11), bevel=0.015)
    bm_add_chamfer_box(bm_trim, Vector((cx, y_c, z_base + height - 0.048)), (span + 0.02, 0.25, 0.096), bevel=0.018)
    bm_add_chamfer_box(bm_stone, Vector((cx, y_c, z_base + height - 0.105)), (span, 0.19, 0.042), bevel=0.010)

    n_bal = max(2, int(span / spacing))
    step = span / float(n_bal)
    bal_h = height - 0.21
    bal_cz = z_base + 0.10 + bal_h * 0.5
    for i in range(n_bal):
        bx = x0 + (i + 0.5) * step
        bm_add_chamfer_box(bm_trim, Vector((bx, y_c, bal_cz)), (0.072, 0.105, bal_h), bevel=0.014)
        bm_add_chamfer_box(bm_stone, Vector((bx, y_c, bal_cz)), (0.096, 0.125, 0.055), bevel=0.012)
        bm_add_chamfer_box(bm_stone, Vector((bx, y_c, z_base + height - 0.145)), (step * 0.82, 0.12, 0.06), bevel=0.010)


def bm_add_skull_compact(bm_bone, bm_cav, center, scale=1.0, yaw_deg=0.0, pitch_deg=0.0):
    """Compact, readable tabletop ossuary skull (faces -Y locally) directly into bone & cavity BMeshes."""
    rm = rot_deg(pitch_deg, 0.0, yaw_deg)
    c = Vector(center)
    s = float(scale)

    def _xform(v_local):
        return c + (rm @ (Vector(v_local) * s))

    bm_add_sphere(bm_bone, _xform((0.0, 0.012, 0.045)), 0.068 * s, 0.076 * s, 0.068 * s, segs=8, rings=5, rot_mat3=rm)
    bm_add_chamfer_box(bm_bone, _xform((0.0, -0.044, 0.045)), (0.102 * s, 0.038 * s, 0.026 * s), rot_mat3=rm, bevel=0.008 * s)
    bm_add_chamfer_box(bm_bone, _xform((0.0, -0.046, 0.006)), (0.074 * s, 0.044 * s, 0.048 * s), rot_mat3=rm, bevel=0.009 * s)
    for sx in (-0.026, 0.026):
        bm_add_sphere(bm_cav, _xform((sx, -0.064, 0.032)), 0.017 * s, 0.010 * s, 0.015 * s, segs=6, rings=4, rot_mat3=rm)
    bm_add_sphere(bm_cav, _xform((0.0, -0.069, 0.012)), 0.009 * s, 0.008 * s, 0.014 * s, segs=5, rings=4, rot_mat3=rm)
    bm_add_chamfer_box(bm_cav, _xform((0.0, -0.070, -0.007)), (0.048 * s, 0.010 * s, 0.009 * s), rot_mat3=rm, bevel=0.001 * s)


def bm_add_femur_compact(bm_bone, p0, p1, rad=0.014):
    p0, p1 = Vector(p0), Vector(p1)
    bm_add_cyl_between(bm_bone, p0, p1, rad * 0.9, rad * 0.9, segs=6)
    bm_add_sphere(bm_bone, p0, rad * 1.45, rad * 1.2, rad * 1.2, segs=6, rings=4)
    bm_add_sphere(bm_bone, p1, rad * 1.45, rad * 1.2, rad * 1.2, segs=6, rings=4)


def bm_add_candle_compact(bm_wax, bm_wick, bm_fo, bm_fh, base_pos, rad=0.042, height=0.22):
    p = Vector(base_pos)
    bm_add_prism(bm_wax, Vector((p.x, p.y, p.z + 0.009)), rad * 1.50, rad * 1.32, 0.018, segs=8, bevel=0.004)
    bm_add_prism(bm_wax, Vector((p.x, p.y, p.z + height * 0.5)), rad * 1.05, rad * 0.92, height, segs=8, bevel=0.005)
    bm_add_prism(bm_wick, Vector((p.x, p.y, p.z + height + 0.014)), rad * 0.18, rad * 0.12, 0.028, segs=5)
    fz = p.z + height + 0.020 + rad * 1.65
    bm_add_sphere(bm_fo, Vector((p.x, p.y, fz)), rad * 0.95, rad * 0.95, rad * 2.35, segs=7, rings=5)
    bm_add_sphere(bm_fh, Vector((p.x, p.y, fz - rad * 0.35)), rad * 0.52, rad * 0.52, rad * 1.32, segs=6, rings=4)


def bm_add_flame_cluster(bm_emb, bm_fo, bm_fh, center, radius=0.22, height=0.48, seed=1):
    rng = random.Random(seed)
    c = Vector(center)

    def _tongue(bm_t, base_off, h_s, r_s, lx, ly):
        th = height * h_s
        tr = radius * r_s
        pts = [
            c + base_off,
            c + base_off + Vector((lx * 0.25, ly * 0.25, th * 0.34)),
            c + base_off + Vector((-lx * 0.16, -ly * 0.16, th * 0.70)),
            c + base_off + Vector((lx * 0.42, ly * 0.38, th)),
        ]
        rads = [tr * 0.88, tr * 0.96, tr * 0.52, tr * 0.08]
        loft_tube(bm_t, pts, rads, segs=7, cap_start=True, cap_end=True)

    _tongue(bm_fo, Vector((0, 0, 0.0)), 1.00, 0.58, -0.04 * radius, 0.03 * radius)
    _tongue(bm_fh, Vector((0, 0, 0.015)), 0.74, 0.42, 0.03 * radius, -0.02 * radius)

    for ti in range(5):
        ang = (2.0 * math.pi * ti / 5.0) + rng.uniform(-0.22, 0.22)
        dist = radius * rng.uniform(0.32, 0.58)
        bo = Vector((math.cos(ang) * dist, math.sin(ang) * dist, -0.01))
        hs = rng.uniform(0.55, 0.86)
        rs = rng.uniform(0.28, 0.42)
        lx = math.cos(ang) * radius * 0.32
        ly = math.sin(ang) * radius * 0.32
        _tongue(bm_fo if ti % 2 == 0 else bm_fh, bo, hs, rs, lx, ly)

    for ei in range(6):
        ang = (2.0 * math.pi * ei / 6.0) + rng.uniform(-0.22, 0.22)
        dist = radius * rng.uniform(0.22, 0.78)
        ep = c + Vector((math.cos(ang) * dist, math.sin(ang) * dist, rng.uniform(-0.01, 0.025)))
        er = radius * rng.uniform(0.18, 0.30)
        bm_add_rock(bm_emb, ep, (er * 1.15, er * 0.92, er * 0.70), seed=seed * 23 + ei, subdivs=1)


def bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, mount_pos, out_dir, scale=1.0, seed=1):
    p = Vector(mount_pos)
    nd = Vector(out_dir).normalized()
    up = Vector((0, 0, 1))
    side = up.cross(nd).normalized() if abs(nd.z) < 0.9 else Vector((1, 0, 0))
    s = float(scale)

    rot3 = Matrix((
        (side.x, nd.x, up.x),
        (side.y, nd.y, up.y),
        (side.z, nd.z, up.z),
    ))
    bm_add_chamfer_box(bm_iron, p + nd * (0.018 * s), (0.14 * s, 0.036 * s, 0.34 * s), rot_mat3=rot3, bevel=0.008 * s)
    cup_base = p + nd * (0.24 * s) + up * (0.06 * s)
    bm_add_cyl_between(bm_iron, p + nd * (0.02 * s) - up * (0.08 * s), cup_base - up * (0.06 * s), 0.018 * s, 0.016 * s, segs=6)
    bm_add_cyl_between(bm_iron, p + nd * (0.02 * s) + up * (0.06 * s), cup_base, 0.018 * s, 0.018 * s, segs=6)

    t_bot = cup_base - nd * (0.05 * s) - up * (0.22 * s)
    t_top = cup_base + nd * (0.06 * s) + up * (0.20 * s)
    bm_add_cyl_between(bm_wood, t_bot, t_top, 0.022 * s, 0.032 * s, segs=7)

    bm_add_prism(bm_iron, cup_base, 0.052 * s, 0.058 * s, 0.045 * s, segs=8, bevel=0.006 * s)
    bm_add_prism(bm_iron, t_top - up * (0.02 * s), 0.064 * s, 0.095 * s, 0.085 * s, segs=8, bevel=0.008 * s)
    for k in range(4):
        a = k * math.pi * 0.5 + 0.4
        r0 = Vector((math.cos(a), math.sin(a), 0))
        bm_add_cyl_between(
            bm_iron,
            t_top - up * (0.05 * s) + r0 * (0.060 * s),
            t_top + up * (0.08 * s) + r0 * (0.105 * s),
            0.010 * s,
            0.008 * s,
            segs=5,
        )

    bm_add_flame_cluster(bm_emb, bm_fo, bm_fh, t_top + up * (0.03 * s), radius=0.095 * s, height=0.28 * s, seed=seed)


def bm_add_tattered_banner(bm_cloth, bm_trim, bm_iron, bm_gold, top_center, width=0.92, height=1.75, normal_sign=-1.0, seed=1):
    tc = Vector(top_center)
    ns = float(normal_sign)
    bm_add_cyl_between(
        bm_iron,
        Vector((tc.x - width * 0.60, tc.y, tc.z)),
        Vector((tc.x + width * 0.60, tc.y, tc.z)),
        0.024, 0.024, segs=8,
    )
    for sx in (-1.0, 1.0):
        bm_add_sphere(bm_gold, Vector((tc.x + sx * width * 0.62, tc.y, tc.z)), 0.045, 0.045, 0.045, segs=7, rings=5)
        bm_add_cyl_between(
            bm_iron,
            Vector((tc.x + sx * width * 0.46, tc.y - ns * 0.07, tc.z)),
            Vector((tc.x + sx * width * 0.46, tc.y, tc.z)),
            0.018, 0.018, segs=6,
        )

    nu, nv = 10, 9
    thick = 0.026
    front_grid, back_grid = [], []
    for iv in range(nv + 1):
        v = iv / float(nv)
        f_row, b_row = [], []
        for iu in range(nu + 1):
            u = iu / float(nu)
            su = (u - 0.5) * 2.0
            wx = tc.x + su * (width * 0.5) * (1.0 - 0.06 * v)
            notch = 0.0
            if abs(su) < 0.35:
                notch = (0.35 - abs(su)) * 0.68
            elif 0.55 < abs(su) < 0.80:
                notch = 0.12 * math.sin((abs(su) - 0.55) / 0.25 * math.pi)
            h_eff = height * (1.0 - notch)
            wz = tc.z - 0.02 - v * h_eff
            wave = (math.sin(u * math.pi * 3.0 + seed) * 0.026 + 0.016 * math.sin(v * math.pi)) * (0.25 + 0.75 * v)
            wy = tc.y + ns * (0.012 + abs(wave))
            f_row.append(bm_cloth.verts.new(Vector((wx, wy + ns * thick * 0.5, wz))))
            b_row.append(bm_cloth.verts.new(Vector((wx, wy - ns * thick * 0.5, wz))))
        front_grid.append(f_row)
        back_grid.append(b_row)

    for iv in range(nv):
        for iu in range(nu):
            if ns < 0:
                bm_cloth.faces.new((front_grid[iv][iu], front_grid[iv + 1][iu], front_grid[iv + 1][iu + 1], front_grid[iv][iu + 1]))
                bm_cloth.faces.new((back_grid[iv][iu + 1], back_grid[iv + 1][iu + 1], back_grid[iv + 1][iu], back_grid[iv][iu]))
            else:
                bm_cloth.faces.new((front_grid[iv][iu + 1], front_grid[iv + 1][iu + 1], front_grid[iv + 1][iu], front_grid[iv][iu]))
                bm_cloth.faces.new((back_grid[iv][iu], back_grid[iv + 1][iu], back_grid[iv + 1][iu + 1], back_grid[iv][iu + 1]))
    for iu in range(nu):
        bm_cloth.faces.new((front_grid[0][iu], front_grid[0][iu + 1], back_grid[0][iu + 1], back_grid[0][iu]))
        bm_cloth.faces.new((front_grid[nv][iu + 1], front_grid[nv][iu], back_grid[nv][iu], back_grid[nv][iu + 1]))
    for iv in range(nv):
        bm_cloth.faces.new((front_grid[iv + 1][0], front_grid[iv][0], back_grid[iv][0], back_grid[iv + 1][0]))
        bm_cloth.faces.new((front_grid[iv][nu], front_grid[iv + 1][nu], back_grid[iv + 1][nu], back_grid[iv][nu]))

    bm_add_chamfer_box(bm_trim, Vector((tc.x, tc.y + ns * 0.036, tc.z - 0.07)), (width * 1.02, 0.022, 0.085), bevel=0.006)
    bm_add_chamfer_box(bm_gold, Vector((tc.x, tc.y + ns * 0.052, tc.z - height * 0.36)), (width * 0.42, 0.016, 0.052), bevel=0.005)
    bm_add_chamfer_box(bm_gold, Vector((tc.x, tc.y + ns * 0.052, tc.z - height * 0.38)), (0.052, 0.016, height * 0.34), bevel=0.005)


def bm_add_brazier_bowl(bm_iron, bm_iron_l, bm_coal, bm_emb, bm_fo, bm_fh, center, radius=0.42, height=0.34, flame_h=0.58, seed=1):
    c = Vector(center)
    bm_add_prism(bm_iron, Vector((c.x, c.y, c.z + height * 0.14)), radius * 0.52, radius * 0.62, height * 0.28, segs=8, rot_z=math.pi / 8.0, bevel=0.012)
    bm_add_prism(bm_iron, Vector((c.x, c.y, c.z + height * 0.56)), radius * 0.60, radius * 0.98, height * 0.56, segs=8, rot_z=math.pi / 8.0, bevel=0.014)
    bm_add_prism(bm_iron_l, Vector((c.x, c.y, c.z + height * 0.90)), radius * 1.06, radius * 1.08, height * 0.18, segs=8, rot_z=math.pi / 8.0, bevel=0.012)

    for k in range(8):
        a = (math.pi / 8.0) + 2.0 * math.pi * k / 8.0
        ca, sa = math.cos(a), math.sin(a)
        p0 = Vector((c.x + ca * radius * 0.56, c.y + sa * radius * 0.56, c.z + height * 0.18))
        p1 = Vector((c.x + ca * radius * 1.06, c.y + sa * radius * 1.06, c.z + height * 1.06))
        bm_add_cyl_between(bm_iron_l, p0, p1, radius * 0.065, radius * 0.055, segs=6)

    coal_z = c.z + height * 0.92
    bm_add_prism(bm_coal, Vector((c.x, c.y, coal_z)), radius * 0.88, radius * 0.72, 0.09, segs=8, rot_z=math.pi / 8.0, bevel=0.015)
    rng = random.Random(seed * 31)
    for ci in range(8):
        a = 2.0 * math.pi * ci / 8.0 + rng.uniform(-0.2, 0.2)
        d = radius * rng.uniform(0.25, 0.68)
        bm_add_rock(bm_coal, Vector((c.x + math.cos(a) * d, c.y + math.sin(a) * d, coal_z + 0.04)), (radius * 0.20, radius * 0.17, 0.06), seed=seed + ci)

    bm_add_flame_cluster(bm_emb, bm_fo, bm_fh, Vector((c.x, c.y, coal_z + 0.045)), radius=radius * 0.76, height=flame_h, seed=seed)


def bm_add_chain_polyline(bm_iron, pts, link_len=0.145, link_w=0.066, wire_r=0.017):
    """Alternating forged-iron oval chain links along an arbitrary 3D polyline."""
    if len(pts) < 2:
        return
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + (pts[i] - pts[i - 1]).length)
    total = cum[-1]
    if total < 0.04:
        return

    def _sample(s_dist):
        s_dist = max(0.0, min(total, s_dist))
        for i in range(len(cum) - 1):
            if cum[i + 1] >= s_dist:
                seg_l = max(1e-6, cum[i + 1] - cum[i])
                t = (s_dist - cum[i]) / seg_l
                return pts[i].lerp(pts[i + 1], t)
        return pts[-1]

    step = link_len * 0.66
    n_links = max(3, int(total / step))
    maj_segs, min_segs = 8, 5
    a_rx = link_len * 0.54
    a_ry = link_w * 0.54

    for li in range(n_links):
        sd = (li + 0.5) * (total / float(n_links))
        c = _sample(sd)
        tang = (_sample(min(total, sd + 0.04)) - _sample(max(0.0, sd - 0.04))).normalized()
        if tang.length < 1e-5:
            tang = Vector((1, 0, 0))
        ref = Vector((0, 0, 1)) if abs(tang.z) < 0.88 else Vector((1, 0, 0))
        ax = ref.cross(tang).normalized()
        ay = tang.cross(ax).normalized()
        if li % 2 == 1:
            ax, ay = ay, -ax

        rings = []
        for i in range(maj_segs):
            ang = 2.0 * math.pi * i / maj_segs
            ca, sa = math.cos(ang), math.sin(ang)
            lp = c + tang * (ca * a_rx) + ax * (sa * a_ry)
            rad_dir = (tang * (ca / max(a_rx, 1e-4)) + ax * (sa / max(a_ry, 1e-4))).normalized()
            ring = []
            for j in range(min_segs):
                b = 2.0 * math.pi * j / min_segs
                ring.append(bm_iron.verts.new(lp + (rad_dir * math.cos(b) + ay * math.sin(b)) * wire_r))
            rings.append(ring)
        for i in range(maj_segs):
            ni = (i + 1) % maj_segs
            for j in range(min_segs):
                nj = (j + 1) % min_segs
                bm_iron.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))


def finalize_bm_map(prefix, bm_specs, mats):
    objs = []
    for suffix, bm, mat_key, smooth in bm_specs:
        if len(bm.verts) == 0 or len(bm.faces) == 0:
            bm.free()
            continue
        objs.append(make_bmesh_obj(f"{prefix}_{suffix}", bm, mats[mat_key], smooth=smooth))
    if objs:
        bpy.context.view_layer.update()
        mn = Vector((1e9, 1e9, 1e9))
        mx = Vector((-1e9, -1e9, -1e9))
        for o in objs:
            mw = o.matrix_world
            for c in o.bound_box:
                w = mw @ Vector(c)
                mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
                mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
        sz = mx - mn
        print(f"[BBOX {prefix}] size=({sz.x:.2f}, {sz.y:.2f}, {sz.z:.2f}) min=({mn.x:.2f}, {mn.y:.2f}, {mn.z:.2f}) max=({mx.x:.2f}, {mx.y:.2f}, {mx.z:.2f})")
    return objs


# ===========================================================================
# 1. DNG_CRYPT_WALL_GALLERY (6.0u EXACT W x 2.6u D x 4.8u H; gallery z=1.15u)
# ===========================================================================

def build_dng_crypt_wall_gallery():
    clear_scene()
    mats = make_crypt_palette("WG")
    rng = random.Random(701)

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_dark = bmesh.new()
    bm_warm = bmesh.new()
    bm_iron = bmesh.new()
    bm_gold = bmesh.new()
    bm_wood = bmesh.new()
    bm_bone = bmesh.new()
    bm_bone_d = bmesh.new()
    bm_cav = bmesh.new()
    bm_cloth = bmesh.new()
    bm_cloth_d = bmesh.new()
    bm_wax = bmesh.new()
    bm_emb = bmesh.new()
    bm_fo = bmesh.new()
    bm_fh = bmesh.new()

    # Exact tileable width X in [-3.00, +3.00] (6.0u), Depth Y in [-1.30, +1.30] (2.6u), Height Z in [0.0, 4.80]
    X0, X1 = -3.00, 3.00
    GAL_Z = 1.15

    # A. Lower Catacomb Substructure (z = 0.0..1.15) + Central Vaulted Pointed Doorway
    bm_add_pointed_arch_wall(
        bm_stone, X0, X1, -1.22, -0.78, 0.0, GAL_Z,
        arch_cx=0.0, arch_half_w=0.64, arch_spring_z=0.58, arch_peak_z=0.98, half_segs=7,
    )
    bm_add_chamfer_box(bm_dark, Vector((-1.82, 0.25, GAL_Z * 0.5)), (2.36, 2.06, GAL_Z), bevel=0.0)
    bm_add_chamfer_box(bm_dark, Vector((1.82, 0.25, GAL_Z * 0.5)), (2.36, 2.06, GAL_Z), bevel=0.0)
    bm_add_chamfer_box(bm_dark, Vector((0.0, 0.42, GAL_Z * 0.5)), (1.42, 1.72, GAL_Z), bevel=0.0)
    # Recessed iron-bound crypt oak door inside lower vault
    bm_add_pointed_panel_fill(bm_wood, 0.0, -0.56, 0.10, 0.65, 0.0, 0.58, 0.99, half_segs=7)
    for dx in (-0.36, -0.12, 0.12, 0.36):
        bm_add_chamfer_box(bm_iron, Vector((dx, -0.63, 0.48)), (0.045, 0.036, 0.88), bevel=0.006)
    for dz in (0.24, 0.56):
        bm_add_chamfer_box(bm_iron, Vector((0.0, -0.64, dz)), (1.18, 0.042, 0.055), bevel=0.008)
    bm_add_chamfer_box(bm_trim, Vector((0.0, -0.96, 0.045)), (1.44, 0.64, 0.09), bevel=0.015)

    bm_add_pointed_arch_molding(
        bm_trim, 0.0, -1.21, 0.14, 0.64, 0.58, 0.98, band_w=0.13, z_jamb_bot=0.0, half_segs=7
    )
    bm_add_chamfer_box(bm_dark, Vector((-1.89, -1.23, 0.09)), (2.22, 0.12, 0.18), bevel=0.016)
    bm_add_chamfer_box(bm_dark, Vector((1.89, -1.23, 0.09)), (2.22, 0.12, 0.18), bevel=0.016)
    bm_add_chamfer_box(bm_trim, Vector((0.0, -1.20, GAL_Z - 0.055)), (6.00, 0.20, 0.11), bevel=0.018)

    bm_add_ashlar_relief(
        bm_stone, X0 + 0.02, X1 - 0.02, -1.22, -1.0, 0.18, GAL_Z - 0.11,
        rows=4, cols=10, relief=0.032,
        skip_rects=[(-0.84, 0.84, 0.0, 1.15)], rng=rng,
    )

    # B. Recessed Upper Choir Gallery Shelf (flat z = 1.15u, y = -1.16..+0.56)
    bm_add_chamfer_box(bm_dark, Vector((0.0, -0.30, GAL_Z - 0.06)), (6.00, 1.72, 0.10), bevel=0.0)
    n_tx, n_ty = 8, 3
    tw, td = 6.00 / n_tx, 1.66 / n_ty
    for ix in range(n_tx):
        for iy in range(n_ty):
            tx = X0 + (ix + 0.5) * tw
            ty = -1.12 + (iy + 0.5) * td
            dst = bm_warm if ((ix + iy) % 2 == 0) else bm_stone
            bm_add_chamfer_box(dst, Vector((tx, ty, GAL_Z - 0.018)), (tw - 0.028, td - 0.028, 0.036), bevel=0.009)

    # C. Carved Gothic Stone Gallery Balustrade & Pillars (y = -1.06, z = 1.15..2.02)
    for px in (-2.82, -1.02, 1.02, 2.82):
        bm_add_chamfer_box(bm_dark, Vector((px, -1.06, GAL_Z + 0.09)), (0.34, 0.34, 0.18), bevel=0.016)
        bm_add_chamfer_box(bm_stone, Vector((px, -1.06, GAL_Z + 0.45)), (0.28, 0.28, 0.58), bevel=0.014)
        bm_add_chamfer_box(bm_trim, Vector((px, -1.06, GAL_Z + 0.78)), (0.35, 0.35, 0.11), bevel=0.018)
        bm_add_prism(bm_trim, Vector((px, -1.06, GAL_Z + 0.86)), 0.16, 0.08, 0.07, segs=4, rot_z=math.pi / 4.0)

    bm_add_gothic_balustrade(bm_stone, bm_trim, -2.65, -1.19, -1.06, GAL_Z, height=0.68, spacing=0.24)
    bm_add_gothic_balustrade(bm_stone, bm_trim, -0.85, 0.85, -1.06, GAL_Z, height=0.68, spacing=0.24)
    bm_add_gothic_balustrade(bm_stone, bm_trim, 1.19, 2.65, -1.06, GAL_Z, height=0.68, spacing=0.24)

    # D. Towering Rear Catacomb Wall (y = +0.54..+1.28, z = 1.15..4.80) + Twin Skull-Ossuary Niches!
    bm_add_chamfer_box(bm_stone, Vector((0.0, 1.12, 2.31)), (6.00, 0.32, 4.62), bevel=0.0)
    bm_add_chamfer_box(bm_stone, Vector((0.0, 0.75, 0.5 * (GAL_Z + 4.62))), (1.56, 0.42, 4.62 - GAL_Z), bevel=0.0)

    for nx, bx0, bx1 in [(-1.86, -3.00, -0.78), (1.86, 0.78, 3.00)]:
        bm_add_chamfer_box(bm_stone, Vector((0.5 * (bx0 + bx1), 0.75, 0.5 * (GAL_Z + 1.62))), (bx1 - bx0, 0.42, 1.62 - GAL_Z), bevel=0.0)
        bm_add_pointed_arch_wall(
            bm_stone, bx0, bx1, 0.54, 0.96, 1.62, 4.62,
            arch_cx=nx, arch_half_w=0.72, arch_spring_z=3.12, arch_peak_z=3.92, half_segs=7,
        )
        bm_add_pointed_panel_fill(bm_cav, nx, 0.95, 0.04, 0.71, 1.62, 3.12, 3.90, half_segs=7)
        bm_add_pointed_arch_molding(
            bm_trim, nx, 0.53, 0.14, 0.72, 3.12, 3.92, band_w=0.14, z_jamb_bot=1.62, half_segs=7
        )
        bm_add_chamfer_box(bm_trim, Vector((nx, 0.58, 1.62)), (1.68, 0.56, 0.10), bevel=0.018)

        # 5 Stone Ossuary Shelves packed with Sculpted Ivory Skulls & Crossed Femurs!
        shelf_zs = [1.72, 2.12, 2.52, 2.92, 3.30]
        for si, sz in enumerate(shelf_zs):
            sw = 0.88 if sz > 3.12 else 1.36
            n_sk = 4 if sz > 3.12 else 6
            if si > 0:
                bm_add_chamfer_box(bm_dark, Vector((nx, 0.78, sz - 0.03)), (sw + 0.06, 0.38, 0.055), bevel=0.010)
            for ki in range(n_sk):
                frac = (ki + 0.5) / float(n_sk) - 0.5
                sx = nx + frac * (sw - 0.12) + rng.uniform(-0.018, 0.018)
                sy = 0.72 + rng.uniform(-0.03, 0.03)
                sc = rng.uniform(1.12, 1.34)
                yaw = rng.uniform(-16.0, 16.0)
                pitch = rng.uniform(-7.0, 9.0)
                target_b = bm_bone if ((ki + si) % 3 != 0) else bm_bone_d
                bm_add_skull_compact(target_b, bm_cav, Vector((sx, sy, sz + 0.055 * sc)), scale=sc, yaw_deg=yaw, pitch_deg=pitch)
            if si == 0:
                bm_add_femur_compact(bm_bone_d, Vector((nx - 0.45, 0.60, sz + 0.02)), Vector((nx - 0.12, 0.64, sz + 0.03)), rad=0.018)
                bm_add_femur_compact(bm_bone, Vector((nx + 0.10, 0.62, sz + 0.02)), Vector((nx + 0.46, 0.59, sz + 0.03)), rad=0.018)

    # E. Four Ribbed Gothic Pilasters & Heavy Cutaway Stone Coping Cap (z = 4.58..4.80)
    # Keep outer pilasters strictly flush inside X = [-3.00, +3.00] for EXACT 6.00u seamless tiling!
    for px, pw_cap in [(-2.83, 0.34), (-0.76, 0.34), (0.76, 0.34), (2.83, 0.34)]:
        bm_add_chamfer_box(bm_dark, Vector((px, 0.48, GAL_Z + 0.16)), (0.32, 0.24, 0.32), bevel=0.016)
        bm_add_chamfer_box(bm_trim, Vector((px, 0.49, 2.88)), (0.24, 0.20, 3.12), bevel=0.015)
        bm_add_chamfer_box(bm_trim, Vector((px, 0.47, 4.46)), (pw_cap, 0.28, 0.16), bevel=0.018)
        bm_add_chamfer_box(bm_stone, Vector((px, 0.47, 2.82)), (0.30, 0.24, 0.10), bevel=0.014)

    n_cap = 6
    cw = 6.00 / n_cap
    for ci in range(n_cap):
        cx = X0 + (ci + 0.5) * cw
        bm_add_chamfer_box(bm_trim if ci % 2 == 0 else bm_stone, Vector((cx, 0.88, 4.69)), (cw - 0.025, 0.88, 0.22), bevel=0.022)

    bm_add_ashlar_relief(bm_stone, -0.62, 0.62, 0.54, -1.0, GAL_Z + 0.12, 4.46, rows=8, cols=3, relief=0.032, rng=rng, skip_prob=0.18)
    bm_add_ashlar_relief(
        bm_stone, X0 + 0.04, X1 - 0.04, 1.28, +1.0, 0.18, 4.54, rows=10, cols=10, relief=0.032,
        skip_rects=[(-3.00, -2.66, 0.0, 4.65), (-0.18, 0.18, 0.0, 4.65), (2.66, 3.00, 0.0, 4.65)],
        rng=rng, skip_prob=0.16,
    )
    for bx in (-2.84, 0.0, 2.84):
        bm_add_chamfer_box(bm_dark, Vector((bx, 1.27, 2.28)), (0.30, 0.12, 4.56), bevel=0.015)

    # F. Tattered Crimson Cloth Banner, Glowing Wall Torch Sconces & Vigil Candles
    bm_add_tattered_banner(
        bm_cloth, bm_cloth_d, bm_iron, bm_gold,
        top_center=Vector((0.0, 0.44, 4.22)),
        width=0.96, height=2.05, normal_sign=-1.0, seed=71,
    )
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((-0.76, 0.39, 2.86)), Vector((0, -1, 0)), scale=1.08, seed=72)
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((0.76, 0.39, 2.86)), Vector((0, -1, 0)), scale=1.08, seed=73)
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((-1.10, -1.22, 0.72)), Vector((0, -1, 0)), scale=0.68, seed=74)
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((1.10, -1.22, 0.72)), Vector((0, -1, 0)), scale=0.68, seed=75)

    for cx, cy, cz, cr, ch in [
        (-1.02, -1.06, GAL_Z + 0.895, 0.036, 0.16),
        (1.02, -1.06, GAL_Z + 0.895, 0.036, 0.18),
        (-2.42, 0.38, GAL_Z, 0.044, 0.24),
        (-2.28, 0.42, GAL_Z, 0.036, 0.16),
        (2.38, 0.38, GAL_Z, 0.042, 0.22),
        (2.24, 0.43, GAL_Z, 0.034, 0.15),
    ]:
        bm_add_candle_compact(bm_wax, bm_cav, bm_fo, bm_fh, Vector((cx, cy, cz)), rad=cr, height=ch)

    objs = finalize_bm_map("WG", [
        ("Stone", bm_stone, "stone", False),
        ("Trim", bm_trim, "stone_l", False),
        ("Dark", bm_dark, "stone_d", False),
        ("Warm", bm_warm, "stone_w", False),
        ("Iron", bm_iron, "iron", False),
        ("Gold", bm_gold, "gold", False),
        ("Wood", bm_wood, "wood_d", False),
        ("Bone", bm_bone, "bone", True),
        ("BoneDark", bm_bone_d, "bone_d", True),
        ("Cavity", bm_cav, "cavity", False),
        ("BannerCloth", bm_cloth, "crimson", True),
        ("BannerTrim", bm_cloth_d, "crimson_d", False),
        ("Wax", bm_wax, "wax", True),
        ("Ember", bm_emb, "ember", True),
        ("FlameOuter", bm_fo, "flame_o", True),
        ("FlameHot", bm_fh, "flame_h", True),
    ], mats)

    export_and_verify_terrain("dng_crypt_wall_gallery", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 2. DNG_CRYPT_GALLERY_STAIRS (4.4u W x 3.6u D x 2.4u H; z=0 -> z=1.15u)
# ===========================================================================

def build_dng_crypt_gallery_stairs():
    clear_scene()
    mats = make_crypt_palette("GS")
    rng = random.Random(702)

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_dark = bmesh.new()
    bm_warm = bmesh.new()
    bm_iron = bmesh.new()
    bm_gold = bmesh.new()
    bm_cloth = bmesh.new()
    bm_cloth_d = bmesh.new()
    bm_wax = bmesh.new()
    bm_cav = bmesh.new()
    bm_moss = bmesh.new()
    bm_fo = bmesh.new()
    bm_fh = bmesh.new()

    GAL_Z = 1.15
    STAIR_HALF_W = 1.56
    n_steps = 7
    y_start = -1.76
    y_land = 0.55
    step_d = (y_land - y_start) / float(n_steps)
    step_h = GAL_Z / float(n_steps)

    # A. 7 Wide Weathered Stone Steps climbing smoothly z=0 -> z=1.15
    for si in range(n_steps):
        sy0 = y_start + si * step_d
        sy1 = y_land + 0.04
        sz_top = (si + 1) * step_h
        bm_add_chamfer_box(
            bm_dark,
            Vector((0.0, 0.5 * (sy0 + sy1), sz_top * 0.5 - 0.025)),
            (STAIR_HALF_W * 2.04, sy1 - sy0, max(0.05, sz_top - 0.05)),
            bevel=0.0,
        )
        n_slabs = 4
        slab_w = (STAIR_HALF_W * 2.0) / n_slabs
        for xi in range(n_slabs):
            sx = -STAIR_HALF_W + (xi + 0.5) * slab_w
            w_jit = rng.uniform(-0.008, 0.008)
            dst = bm_warm if ((si + xi) % 2 == 0) else bm_stone
            bm_add_chamfer_box(
                dst,
                Vector((sx, sy0 + step_d * 0.5 + 0.015, sz_top - 0.030)),
                (slab_w - 0.022 + w_jit, step_d + 0.055, 0.060),
                bevel=0.014,
            )

    # B. Raised Upper Choir Gallery Landing Platform (flat top at exact z=1.15u!)
    bm_add_chamfer_box(
        bm_dark,
        Vector((0.0, 0.5 * (y_land + 1.78), (GAL_Z - 0.05) * 0.5)),
        (3.86, 1.78 - y_land, GAL_Z - 0.05),
        bevel=0.0,
    )
    n_lx, n_ly = 5, 3
    lw = (STAIR_HALF_W * 2.0 + 0.14) / n_lx
    ld = (1.76 - y_land) / n_ly
    for ix in range(n_lx):
        for iy in range(n_ly):
            px = -(STAIR_HALF_W + 0.07) + (ix + 0.5) * lw
            py = y_land + (iy + 0.5) * ld
            dst = bm_stone if ((ix + iy) % 2 == 0) else bm_warm
            bm_add_chamfer_box(dst, Vector((px, py, GAL_Z - 0.028)), (lw - 0.025, ld - 0.025, 0.056), bevel=0.012)

    bm_add_ashlar_relief(bm_stone, -1.85, 1.85, 1.78, +1.0, 0.12, GAL_Z - 0.08, rows=4, cols=6, relief=0.028, rng=rng)

    # C. Flanking Gothic Stone Balustrades, Raking Stringers & Corner Stone Piers
    for sgn in (-1.0, 1.0):
        px = sgn * 1.86
        for si in range(n_steps):
            sy0 = y_start + si * step_d
            sz_top = (si + 1) * step_h
            bm_add_chamfer_box(bm_stone, Vector((px, sy0 + step_d * 0.5, (sz_top + 0.12) * 0.5)), (0.42, step_d + 0.02, sz_top + 0.12), bevel=0.012)
        bm_add_chamfer_box(bm_stone, Vector((px, 1.16, GAL_Z * 0.5)), (0.44, 1.24, GAL_Z), bevel=0.014)
        bm_add_chamfer_box(bm_dark, Vector((sgn * 2.08, -0.35, 0.24)), (0.24, 2.20, 0.48), bevel=0.016)
        bm_add_chamfer_box(bm_dark, Vector((sgn * 2.08, 1.12, 0.44)), (0.24, 1.26, 0.88), bevel=0.016)

        p_bot = Vector((px, -1.36, 0.84))
        p_top = Vector((px, 0.62, GAL_Z + 0.72))
        bm_add_beam_between(bm_trim, p_bot, p_top, width=0.28, thickness=0.11, up_hint=Vector((0, 0, 1)), bevel=0.016)
        bm_add_beam_between(bm_stone, p_bot - Vector((0, 0, 0.07)), p_top - Vector((0, 0, 0.07)), width=0.20, thickness=0.055, up_hint=Vector((0, 0, 1)), bevel=0.010)
        bm_add_beam_between(bm_trim, Vector((px, -1.38, 0.24)), Vector((px, 0.62, GAL_Z + 0.08)), width=0.24, thickness=0.10, up_hint=Vector((0, 0, 1)), bevel=0.012)

        for bi in range(7):
            t = (bi + 0.5) / 7.0
            by = -1.32 + t * (0.58 - (-1.32))
            zb = 0.24 + t * (GAL_Z + 0.06 - 0.24)
            zt = 0.78 + t * (GAL_Z + 0.66 - 0.78)
            bm_add_chamfer_box(bm_trim, Vector((px, by, 0.5 * (zb + zt))), (0.10, 0.085, zt - zb), bevel=0.014)
            bm_add_chamfer_box(bm_stone, Vector((px, by, 0.5 * (zb + zt))), (0.125, 0.11, 0.055), bevel=0.010)

        # Horizontal upper landing side balustrade
        bm_add_chamfer_box(bm_trim, Vector((px, 1.24, GAL_Z + 0.70)), (0.28, 0.94, 0.10), bevel=0.016)
        bm_add_chamfer_box(bm_stone, Vector((px, 1.24, GAL_Z + 0.06)), (0.24, 0.92, 0.12), bevel=0.012)
        for bi in range(3):
            by = 0.96 + bi * 0.26
            bm_add_chamfer_box(bm_trim, Vector((px, by, GAL_Z + 0.38)), (0.10, 0.085, 0.56), bevel=0.014)

        # Lower Front Corner Pier (z = 0.0..1.38)
        ly = -1.56
        bm_add_chamfer_box(bm_dark, Vector((px, ly, 0.14)), (0.64, 0.54, 0.28), bevel=0.018)
        bm_add_chamfer_box(bm_stone, Vector((px, ly, 0.72)), (0.50, 0.44, 0.94), bevel=0.016)
        bm_add_chamfer_box(bm_trim, Vector((px, ly, 1.24)), (0.58, 0.52, 0.14), bevel=0.018)
        bm_add_prism(bm_trim, Vector((px, ly, 1.35)), 0.28, 0.16, 0.09, segs=4, rot_z=math.pi / 4.0)

        # Upper Landing Corner Pier (z = 0.0..2.40!)
        uy = 0.62
        bm_add_chamfer_box(bm_dark, Vector((px, uy, 0.60)), (0.58, 0.54, 1.20), bevel=0.018)
        bm_add_chamfer_box(bm_stone, Vector((px, uy, 1.66)), (0.48, 0.46, 0.98), bevel=0.016)
        bm_add_chamfer_box(bm_trim, Vector((px, uy, 2.18)), (0.58, 0.56, 0.14), bevel=0.018)
        bm_add_prism(bm_trim, Vector((px, uy, 2.32)), 0.28, 0.05, 0.16, segs=4, rot_z=math.pi / 4.0)

        # Rear End Pier (y = +1.64, z = 0.0..2.02)
        bm_add_chamfer_box(bm_stone, Vector((px, 1.64, 1.54)), (0.40, 0.34, 0.80), bevel=0.015)
        bm_add_chamfer_box(bm_trim, Vector((px, 1.64, 1.98)), (0.46, 0.40, 0.10), bevel=0.016)

        # Crimson cloth pennants on front corner piers
        bm_add_tattered_banner(
            bm_cloth, bm_cloth_d, bm_iron, bm_gold,
            top_center=Vector((px, ly - 0.24, 1.06)),
            width=0.34, height=0.68, normal_sign=-1.0, seed=720 + int(sgn + 2),
        )

    # D. Glowing Tallow Vigil Candles & Moss
    for cx, cy, cz, cr, ch in [
        (-1.86, -1.56, 1.39, 0.052, 0.26),
        (-1.74, -1.62, 1.31, 0.036, 0.16),
        (1.86, -1.56, 1.39, 0.050, 0.24),
        (1.75, -1.50, 1.31, 0.038, 0.17),
        (-1.42, -1.60, step_h, 0.040, 0.20),
        (-1.34, -1.52, step_h, 0.032, 0.13),
        (1.42, -1.26, step_h * 2.0, 0.042, 0.21),
        (-1.40, -0.60, step_h * 4.0, 0.038, 0.18),
        (1.42, -0.28, step_h * 5.0, 0.040, 0.19),
        (-1.86, 1.64, 2.03, 0.046, 0.22),
        (-1.78, 1.68, 2.03, 0.034, 0.14),
        (1.86, 1.64, 2.03, 0.048, 0.24),
        (1.78, 1.60, 2.03, 0.034, 0.15),
    ]:
        bm_add_candle_compact(bm_wax, bm_cav, bm_fo, bm_fh, Vector((cx, cy, cz)), rad=cr, height=ch)

    for mx, my, mz, mr in [
        (-2.10, -1.35, 0.06, 0.14),
        (2.12, -0.82, 0.06, 0.15),
        (-2.08, 0.22, 0.48, 0.11),
        (2.08, 0.88, 0.88, 0.12),
    ]:
        bm_add_rock(bm_moss, Vector((mx, my, mz)), (mr * 1.1, mr * 0.9, mr * 0.42), seed=740 + int(mx * 10), flat_bottom_z=0.0)

    objs = finalize_bm_map("GS", [
        ("Stone", bm_stone, "stone", False),
        ("Trim", bm_trim, "stone_l", False),
        ("Dark", bm_dark, "stone_d", False),
        ("Warm", bm_warm, "stone_w", False),
        ("Iron", bm_iron, "iron", False),
        ("Gold", bm_gold, "gold", False),
        ("Cloth", bm_cloth, "crimson", True),
        ("ClothTrim", bm_cloth_d, "crimson_d", False),
        ("Wax", bm_wax, "wax", True),
        ("Wick", bm_cav, "cavity", False),
        ("Moss", bm_moss, "moss", True),
        ("FlameOuter", bm_fo, "flame_o", True),
        ("FlameHot", bm_fh, "flame_h", True),
    ], mats)

    export_and_verify_terrain("dng_crypt_gallery_stairs", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 3. DNG_CRYPT_ROSE_APSE (9.2u W x 3.6u D x 6.6u H)
# ===========================================================================

def build_dng_crypt_rose_apse():
    clear_scene()
    mats = make_crypt_palette("RA")
    rng = random.Random(703)

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_dark = bmesh.new()
    bm_warm = bmesh.new()
    bm_slate = bmesh.new()
    bm_iron = bmesh.new()
    bm_wood = bmesh.new()
    bm_wax = bmesh.new()
    bm_cav = bmesh.new()
    bm_moss = bmesh.new()
    bm_emb = bmesh.new()
    bm_fo = bmesh.new()
    bm_fh = bmesh.new()
    bm_gv = bmesh.new()
    bm_gm = bmesh.new()
    bm_gc = bmesh.new()
    bm_ga = bmesh.new()
    bm_gg = bmesh.new()

    # Exact bounds: X in [-4.60, +4.60] (9.2u), Y in [-1.80, +1.80] (3.6u), Z in [0.0, 6.60]

    # A. Stepped Gothic Sanctuary Altar Plinth (y = -1.78..+1.76, z = 0.0..0.40)
    bm_add_chamfer_box(bm_dark, Vector((0.0, 0.0, 0.10)), (9.16, 3.54, 0.20), bevel=0.025)
    bm_add_chamfer_box(bm_stone, Vector((0.0, 0.22, 0.30)), (8.60, 3.04, 0.20), bevel=0.022)
    for ix in range(8):
        for iy in range(2):
            fx = -3.70 + (ix + 0.5) * (7.40 / 8.0)
            fy = -1.14 + (iy + 0.5) * 0.72
            dst = bm_slate if ((ix + iy) % 2 == 0) else bm_warm
            bm_add_chamfer_box(dst, Vector((fx, fy, 0.402)), (0.88, 0.68, 0.032), bevel=0.010)

    # B. Monumental Ruined Cathedral Apse Wall (y = +0.58..+1.42)
    WALL_Y0, WALL_Y1 = 0.58, 1.42
    WALL_YC = 0.5 * (WALL_Y0 + WALL_Y1)
    GLASS_Y = WALL_YC

    # Lower dado masonry & sill molding (z = 0.40..1.20)
    bm_add_chamfer_box(bm_stone, Vector((0.0, WALL_YC, 0.79)), (8.80, WALL_Y1 - WALL_Y0, 0.78), bevel=0.015)
    bm_add_chamfer_box(bm_trim, Vector((0.0, WALL_YC - 0.04, 1.20)), (8.92, WALL_Y1 - WALL_Y0 + 0.18, 0.12), bevel=0.018)

    # Central Bay Pointed-Arch Wall ([-1.72, +1.72], opening half_w=1.46, spring=3.86, peak=5.78, top=6.24)
    bm_add_pointed_arch_wall(
        bm_stone, -1.72, 1.72, WALL_Y0, WALL_Y1, 1.20, 6.24,
        arch_cx=0.0, arch_half_w=1.46, arch_spring_z=3.86, arch_peak_z=5.78, half_segs=10,
    )
    bm_add_pointed_arch_molding(
        bm_trim, 0.0, WALL_YC, (WALL_Y1 - WALL_Y0) + 0.30,
        arch_half_w=1.46, arch_spring_z=3.86, arch_peak_z=5.78, band_w=0.28, z_jamb_bot=1.20, half_segs=10,
    )
    bm_add_pointed_arch_molding(
        bm_dark, 0.0, WALL_YC - 0.02, (WALL_Y1 - WALL_Y0) + 0.12,
        arch_half_w=1.34, arch_spring_z=3.86, arch_peak_z=5.64, band_w=0.12, z_jamb_bot=1.20, half_segs=10,
    )
    # Ruined central cathedral gable apex finial blocks reaching z = 6.60!
    bm_add_chamfer_box(bm_trim, Vector((0.0, WALL_YC, 6.36)), (1.16, 0.96, 0.28), bevel=0.022)
    bm_add_chamfer_box(bm_stone, Vector((0.0, WALL_YC, 6.53)), (0.54, 0.64, 0.14), bevel=0.018)

    # C. HUGE Circular Gothic Stone Tracery ROSE WINDOW + Glowing Stained Glass!
    ROSE_CZ = 3.96
    ROSE_R = 1.34

    # 1. Background luminous occult violet stained glass filling the upper pointed arch crown
    bm_add_pointed_panel_fill(bm_gv, 0.0, GLASS_Y + 0.02, 0.05, 1.38, 2.58, 3.86, 5.66, half_segs=9)

    # 2. Lower 3 pointed lancet glass panes beneath the rose (z = 1.24..2.62) — fiery gold/amber/crimson glow!
    for lx, m_top, m_bot in [
        (-0.90, bm_gc, bm_ga),
        (0.00, bm_ga, bm_gg),
        (0.90, bm_gc, bm_ga),
    ]:
        bm_add_chamfer_box(m_bot, Vector((lx, GLASS_Y, 1.66)), (0.84, 0.07, 0.86), bevel=0.0)
        bm_add_chamfer_box(m_top, Vector((lx, GLASS_Y, 2.34)), (0.84, 0.07, 0.56), bevel=0.0)

    # 3. 12 Luminous Radial Rose-Window Stained-Glass Petals (proud of backpane -> ZERO Z-fight!)
    n_petals = 12
    for pi in range(n_petals):
        a0 = 2.0 * math.pi * pi / n_petals
        a1 = 2.0 * math.pi * (pi + 1) / n_petals
        am = 0.5 * (a0 + a1)
        sy = math.sin(am)
        if sy < -0.45:
            p_in, p_out = bm_gg, bm_ga
        elif sy < 0.05:
            p_in, p_out = bm_ga, bm_gc
        elif sy < 0.52:
            p_in, p_out = bm_gm, bm_gv
        else:
            p_in, p_out = bm_gv, bm_gm

        for bm_g, r_in, r_out in [(p_in, 0.32, 0.80), (p_out, 0.80, 1.28)]:
            pts2d = [
                (math.cos(a0 + 0.04) * r_in, ROSE_CZ + math.sin(a0 + 0.04) * r_in),
                (math.cos(a1 - 0.04) * r_in, ROSE_CZ + math.sin(a1 - 0.04) * r_in),
                (math.cos(a1 - 0.03) * r_out, ROSE_CZ + math.sin(a1 - 0.03) * r_out),
                (math.cos(am) * (r_out + 0.035), ROSE_CZ + math.sin(am) * (r_out + 0.035)),
                (math.cos(a0 + 0.03) * r_out, ROSE_CZ + math.sin(a0 + 0.03) * r_out),
            ]
            y_f, y_b = GLASS_Y - 0.055, GLASS_Y + 0.055
            vf = [bm_g.verts.new(Vector((px, y_f, pz))) for px, pz in pts2d]
            vb = [bm_g.verts.new(Vector((px, y_b, pz))) for px, pz in pts2d]
            nn = len(pts2d)
            for k in range(nn):
                nk = (k + 1) % nn
                bm_g.faces.new((vf[k], vf[nk], vb[nk], vb[k]))
            bm_g.faces.new(list(reversed(vf)))
            bm_g.faces.new(vb)

    # Radiant magenta-gold central medallion core disc (axis along Y!)
    bm_add_xz_disc(bm_gm, 0.0, GLASS_Y, ROSE_CZ, 0.31, 0.13, segs=16)
    bm_add_xz_disc(bm_gg, 0.0, GLASS_Y, ROSE_CZ, 0.14, 0.15, segs=12)

    # 4. Sculpted 3D Gothic Stone Rose Tracery (thick_y = 0.28 -> cleanly proud of glass on BOTH sides!)
    bm_add_xz_ring(bm_trim, 0.0, GLASS_Y, ROSE_CZ, ROSE_R - 0.09, ROSE_R + 0.07, 0.34, segs=24)
    bm_add_xz_ring(bm_stone, 0.0, GLASS_Y, ROSE_CZ, 0.78, 0.86, 0.26, segs=24)
    bm_add_xz_ring(bm_trim, 0.0, GLASS_Y, ROSE_CZ, 0.28, 0.37, 0.28, segs=16)

    # 12 Radial Gothic stone wheel spokes + 12 outer petal cusps + inner quatrefoil lobes
    for pi in range(n_petals):
        ang = 2.0 * math.pi * pi / n_petals
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = Vector((ca * 0.31, GLASS_Y, ROSE_CZ + sa * 0.31))
        p1 = Vector((ca * (ROSE_R - 0.04), GLASS_Y, ROSE_CZ + sa * (ROSE_R - 0.04)))
        bm_add_beam_between(bm_trim, p0, p1, width=0.22, thickness=0.068, up_hint=Vector((0, 1, 0)), bevel=0.008)
        # Outer Gothic trefoil petal oculus bead between spokes
        am = ang + math.pi / n_petals
        bm_add_xz_ring(
            bm_stone,
            math.cos(am) * 1.07, GLASS_Y, ROSE_CZ + math.sin(am) * 1.07,
            0.14, 0.21, 0.22, segs=10,
        )

    # Central quatrefoil cross-cusp stone hub
    for qk in range(4):
        qa = qk * math.pi * 0.5
        bm_add_xz_ring(bm_trim, math.cos(qa) * 0.15, GLASS_Y, ROSE_CZ + math.sin(qa) * 0.15, 0.08, 0.13, 0.24, segs=10)

    # Lower horizontal transom bar & vertical stone mullions dividing the 3 fiery lower lancets
    bm_add_chamfer_box(bm_trim, Vector((0.0, GLASS_Y, 2.60)), (2.78, 0.30, 0.14), bevel=0.016)
    for mx in (-0.46, 0.46):
        bm_add_chamfer_box(bm_trim, Vector((mx, GLASS_Y, 1.92)), (0.11, 0.26, 1.40), bevel=0.014)
    # Miniature pointed stone arches atop the 3 lower lancet bays
    for lx in (-0.90, 0.0, 0.90):
        bm_add_pointed_arch_molding(bm_stone, lx, GLASS_Y, 0.22, 0.40, 2.24, 2.54, band_w=0.065, half_segs=5)

    # D. Twin Flanking Tall Pointed Gothic Lancet Windows (x = +-2.92, z = 1.24..4.42)
    for sgn in (-1.0, 1.0):
        lx = sgn * 2.94
        bx0 = -4.20 if sgn < 0 else 1.72
        bx1 = -1.72 if sgn < 0 else 4.20

        # Wall around flanking lancet (stepped ruined top z = 4.65!)
        bm_add_pointed_arch_wall(
            bm_stone, bx0, bx1, WALL_Y0, WALL_Y1, 1.20, 4.62,
            arch_cx=lx, arch_half_w=0.72, arch_spring_z=3.42, arch_peak_z=4.34, half_segs=7,
        )
        bm_add_pointed_arch_molding(
            bm_trim, lx, WALL_YC, (WALL_Y1 - WALL_Y0) + 0.22,
            arch_half_w=0.72, arch_spring_z=3.42, arch_peak_z=4.34, band_w=0.16, z_jamb_bot=1.20, half_segs=7,
        )

        # Glowing violet -> crimson -> amber vertical stained-glass fill inside flanking lancet!
        bm_add_pointed_panel_fill(bm_gv, lx, GLASS_Y + 0.02, 0.05, 0.69, 3.05, 3.42, 4.28, half_segs=7)
        bm_add_chamfer_box(bm_gm, Vector((lx, GLASS_Y, 2.75)), (1.36, 0.07, 0.72), bevel=0.0)
        bm_add_chamfer_box(bm_gc, Vector((lx, GLASS_Y, 2.08)), (1.36, 0.07, 0.68), bevel=0.0)
        bm_add_chamfer_box(bm_ga, Vector((lx, GLASS_Y, 1.50)), (1.36, 0.07, 0.54), bevel=0.0)

        # Stone vertical mullion, Gothic double sub-arches, transoms & upper quatrefoil oculus tracery!
        bm_add_chamfer_box(bm_trim, Vector((lx, GLASS_Y, 2.34)), (0.10, 0.24, 2.24), bevel=0.012)
        for tz in (1.82, 2.48, 3.12):
            bm_add_chamfer_box(bm_stone, Vector((lx, GLASS_Y, tz)), (1.42, 0.20, 0.08), bevel=0.010)
        # Thin Gothic leaded-glass vertical mullions & pointed sub-arches inside each lancet half
        for sub_s in (-0.34, 0.34):
            bm_add_chamfer_box(bm_dark, Vector((lx + sub_s, GLASS_Y, 2.24)), (0.045, 0.14, 2.02), bevel=0.005)
            bm_add_pointed_arch_molding(bm_stone, lx + sub_s, GLASS_Y, 0.20, 0.30, 3.06, 3.44, band_w=0.055, half_segs=5)
        bm_add_xz_ring(bm_trim, lx, GLASS_Y, 3.74, 0.20, 0.29, 0.24, segs=12)
        bm_add_xz_disc(bm_gg, lx, GLASS_Y, 3.74, 0.20, 0.12, segs=12)

        # Jagged ruined stepped masonry parapet sloping dramatically from central gable down to outer flanks!
        ruin_blocks = [
            (sgn * 1.98, 5.10, 0.56, 0.96),
            (sgn * 2.42, 4.86, 0.50, 0.52),
            (sgn * 2.94, 4.78, 0.62, 0.36),
            (sgn * 3.55, 4.66, 0.68, 0.44),
            (sgn * 4.02, 4.35, 0.56, 0.52),
            (sgn * 4.38, 3.65, 0.44, 0.80),
        ]
        for rx, rz, rw, rh in ruin_blocks:
            bm_add_chamfer_box(bm_stone if rng.random() > 0.35 else bm_dark, Vector((rx, WALL_YC, rz)), (rw, 0.82, rh), bevel=0.020)

    # E. Four Massive Ribbed Gothic Buttress Columns (x = -4.22, -1.72, +1.72, +4.22)
    for bx, h_top, is_inner in [(-4.22, 4.24, False), (-1.72, 5.42, True), (1.72, 5.42, True), (4.22, 4.24, False)]:
        # Heavy stepped octagonal plinth base
        bm_add_chamfer_box(bm_dark, Vector((bx, WALL_YC - 0.16, 0.68)), (0.82, 1.38, 0.56), bevel=0.022)
        bm_add_chamfer_box(bm_trim, Vector((bx, WALL_YC - 0.14, 1.04)), (0.76, 1.30, 0.18), bevel=0.018)
        # Main buttress pier core + front clustered engaged cylindrical Gothic shafts!
        shaft_h = h_top - 1.12
        bm_add_chamfer_box(bm_stone, Vector((bx, WALL_YC - 0.08, 1.12 + shaft_h * 0.5)), (0.58, 1.16, shaft_h), bevel=0.018)
        for rx_off in (-0.18, 0.0, 0.18):
            r_rad = 0.13 if rx_off == 0.0 else 0.095
            y_off = WALL_Y0 - 0.16 if rx_off == 0.0 else WALL_Y0 - 0.08
            bm_add_prism(bm_trim, Vector((bx + rx_off, y_off, 1.12 + shaft_h * 0.5)), r_rad, r_rad, shaft_h, segs=8)
            # Rear exterior engaged buttress rib
            bm_add_prism(bm_dark, Vector((bx + rx_off, WALL_Y1 + 0.12, 1.12 + shaft_h * 0.5)), r_rad, r_rad, shaft_h, segs=8)
        # Molded horizontal shaft bands
        for bz in (2.35, 3.65):
            if bz < h_top - 0.30:
                bm_add_chamfer_box(bm_trim, Vector((bx, WALL_YC - 0.12, bz)), (0.68, 1.30, 0.12), bevel=0.016)
        # Carved Gothic capital molding atop buttress
        bm_add_chamfer_box(bm_trim, Vector((bx, WALL_YC - 0.12, h_top + 0.08)), (0.76, 1.38, 0.22), bevel=0.022)
        if is_inner:
            bm_add_prism(bm_trim, Vector((bx, WALL_YC - 0.12, h_top + 0.34)), 0.34, 0.12, 0.32, segs=4, rot_z=math.pi / 4.0)

    # Ashlar relief on lower wall dado & rear face
    bm_add_ashlar_relief(bm_stone, -4.10, 4.10, WALL_Y0, -1.0, 0.44, 1.12, rows=3, cols=12, relief=0.032, rng=rng)
    bm_add_ashlar_relief(bm_stone, -4.10, 4.10, WALL_Y1, +1.0, 0.44, 1.14, rows=3, cols=12, relief=0.030, rng=rng)

    # F. Wall Torch Sconces, Flickering Candle Clusters & Ruined Moss
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((-1.72, WALL_Y0 - 0.28, 2.58)), Vector((0, -1, 0)), scale=1.18, seed=731)
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((1.72, WALL_Y0 - 0.28, 2.58)), Vector((0, -1, 0)), scale=1.18, seed=732)
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((-4.22, WALL_Y0 - 0.28, 2.38)), Vector((0, -1, 0)), scale=1.05, seed=733)
    bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, Vector((4.22, WALL_Y0 - 0.28, 2.38)), Vector((0, -1, 0)), scale=1.05, seed=734)

    # 16 Flickering Tallow Vigil Candles clustered across the stepped altar plinth & window sills!
    for cx, cy, cz, cr, ch in [
        (-2.25, -0.78, 0.415, 0.055, 0.28),
        (-2.08, -0.88, 0.415, 0.044, 0.20),
        (-2.36, -0.62, 0.415, 0.038, 0.15),
        (-1.42, -0.45, 0.415, 0.050, 0.25),
        (-1.26, -0.54, 0.415, 0.038, 0.16),
        (1.42, -0.45, 0.415, 0.052, 0.27),
        (1.26, -0.55, 0.415, 0.040, 0.18),
        (2.22, -0.78, 0.415, 0.054, 0.28),
        (2.06, -0.86, 0.415, 0.042, 0.19),
        (2.38, -0.64, 0.415, 0.036, 0.15),
        (-3.55, -0.92, 0.415, 0.048, 0.24),
        (-3.40, -1.00, 0.415, 0.038, 0.16),
        (3.52, -0.90, 0.415, 0.050, 0.25),
        (3.38, -0.98, 0.415, 0.036, 0.15),
        (-2.94, 0.46, 1.26, 0.046, 0.24),
        (2.94, 0.46, 1.26, 0.046, 0.22),
    ]:
        bm_add_candle_compact(bm_wax, bm_cav, bm_fo, bm_fh, Vector((cx, cy, cz)), rad=cr, height=ch)

    for mx, my, mz, mr in [
        (-4.05, WALL_YC, 4.55, 0.18),
        (3.65, WALL_YC, 4.86, 0.16),
        (-2.40, WALL_YC, 5.10, 0.14),
        (4.32, -1.15, 0.22, 0.18),
    ]:
        bm_add_rock(bm_moss, Vector((mx, my, mz)), (mr * 1.2, mr * 0.9, mr * 0.45), seed=760 + int(mx * 10))

    objs = finalize_bm_map("RA", [
        ("Stone", bm_stone, "stone", False),
        ("Trim", bm_trim, "stone_l", False),
        ("Dark", bm_dark, "stone_d", False),
        ("Warm", bm_warm, "stone_w", False),
        ("Slate", bm_slate, "slate_m", False),
        ("Iron", bm_iron, "iron", False),
        ("Wood", bm_wood, "wood_d", False),
        ("Wax", bm_wax, "wax", True),
        ("Wick", bm_cav, "cavity", False),
        ("Moss", bm_moss, "moss", True),
        ("Ember", bm_emb, "ember", True),
        ("FlameOuter", bm_fo, "flame_o", True),
        ("FlameHot", bm_fh, "flame_h", True),
        ("GlassViolet", bm_gv, "glass_v", False),
        ("GlassMagenta", bm_gm, "glass_m", False),
        ("GlassCrimson", bm_gc, "glass_c", False),
        ("GlassAmber", bm_ga, "glass_a", False),
        ("GlassGold", bm_gg, "glass_g", False),
    ], mats)

    export_and_verify_terrain("dng_crypt_rose_apse", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 4. DNG_CRYPT_SOUTH_GATE_WALL (9.0u W x 2.2u D x 4.6u H)
# ===========================================================================

def build_dng_crypt_south_gate_wall():
    clear_scene()
    mats = make_crypt_palette("SG")
    rng = random.Random(704)

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_dark = bmesh.new()
    bm_iron = bmesh.new()
    bm_iron_l = bmesh.new()
    bm_gold = bmesh.new()
    bm_coal = bmesh.new()
    bm_moss = bmesh.new()
    bm_emb = bmesh.new()
    bm_fo = bmesh.new()
    bm_fh = bmesh.new()

    # Exact bounds: X in [-4.50, +4.50] (9.0u), Y in [-1.10, +1.10] (2.2u), Z in [0.0, 4.60]

    # A. Central Pointed-Arch Stone Fortress Portal Wall (x in [-1.80, +1.80], y in [-0.62, +0.62], z in [0.0, 4.18])
    bm_add_pointed_arch_wall(
        bm_stone, -1.80, 1.80, -0.62, 0.62, 0.0, 4.12,
        arch_cx=0.0, arch_half_w=1.42, arch_spring_z=1.75, arch_peak_z=3.48, half_segs=9,
    )
    # Stepped chamfered stone portal archivolts on BOTH front (-Y) and back (+Y) + heavy keystone!
    bm_add_pointed_arch_molding(
        bm_trim, 0.0, 0.0, 1.46,
        arch_half_w=1.42, arch_spring_z=1.75, arch_peak_z=3.48, band_w=0.26, z_jamb_bot=0.0, half_segs=9,
    )
    bm_add_pointed_arch_molding(
        bm_dark, 0.0, 0.0, 1.32,
        arch_half_w=1.32, arch_spring_z=1.75, arch_peak_z=3.36, band_w=0.12, z_jamb_bot=0.0, half_segs=9,
    )
    # Heavy stone threshold sill slab spanning the portal floor
    bm_add_chamfer_box(bm_dark, Vector((0.0, 0.0, 0.045)), (3.10, 1.36, 0.09), bevel=0.018)
    # Molded cutaway parapet cornice & battlements over central gate arch (z = 4.08..4.42)
    bm_add_chamfer_box(bm_trim, Vector((0.0, 0.0, 4.16)), (3.62, 1.44, 0.18), bevel=0.022)
    for mx in (-1.15, 0.0, 1.15):
        bm_add_chamfer_box(bm_stone, Vector((mx, 0.0, 4.34)), (0.64, 1.24, 0.22), bevel=0.020)

    # B. Heavy Forged-Iron Gridded PORTCULLIS GATE inside Pointed Archway!
    arch_pts = _pointed_arch_curve(0.0, 1.42, 1.75, 3.48, half_segs=14)

    def _arch_z_at_x(xq):
        if abs(xq) >= 1.41:
            return 1.75
        best_z = 3.48
        for i in range(len(arch_pts) - 1):
            x0, z0 = arch_pts[i]
            x1, z1 = arch_pts[i + 1]
            if (x0 >= xq >= x1) or (x1 >= xq >= x0):
                dx = x1 - x0
                t = (xq - x0) / dx if abs(dx) > 1e-6 else 0.5
                t = max(0.0, min(1.0, t))
                best_z = z0 + t * (z1 - z0)
                break
        return max(1.75, min(3.48, best_z))

    # 9 Vertical forged-iron portcullis spears with sharp bottom pike tips!
    vert_xs = [-1.20, -0.90, -0.60, -0.30, 0.0, 0.30, 0.60, 0.90, 1.20]
    horiz_zs = [0.42, 0.96, 1.50, 2.04, 2.58]
    for vx in vert_xs:
        top_z = _arch_z_at_x(vx) + 0.06
        bot_z = 0.20
        bm_add_chamfer_box(bm_iron, Vector((vx, 0.0, 0.5 * (bot_z + top_z))), (0.062, 0.068, top_z - bot_z), bevel=0.008)
        # Forged bottom spearhead spike dipping cleanly to z = 0.09
        bm_add_prism(bm_iron_l, Vector((vx, 0.0, 0.145)), 0.008, 0.044, 0.11, segs=4, rot_z=math.pi / 4.0)

    # 5 Horizontal iron crossbars + riveted iron collar plates at intersections
    for hz in horiz_zs:
        if hz <= 1.75:
            hw = 1.44
        else:
            # Interpolate exact arch half-width at height hz along right half (x >= 0)
            hw = 0.30
            for i in range(len(arch_pts) - 1):
                x0, z0 = arch_pts[i]
                x1, z1 = arch_pts[i + 1]
                if x0 >= 0.0 and x1 >= 0.0 and ((z0 <= hz <= z1) or (z1 <= hz <= z0)):
                    dz = z1 - z0
                    t = (hz - z0) / dz if abs(dz) > 1e-6 else 0.5
                    hw = max(hw, x0 + max(0.0, min(1.0, t)) * (x1 - x0))
            hw = min(1.44, hw + 0.06)
        bm_add_chamfer_box(bm_iron, Vector((0.0, 0.0, hz)), (hw * 2.0, 0.082, 0.066), bevel=0.008)
        for vx in vert_xs:
            if abs(vx) <= hw - 0.06:
                bm_add_chamfer_box(bm_iron_l, Vector((vx, 0.0, hz)), (0.105, 0.102, 0.105), bevel=0.010)

    # Twin forged-iron / aged-bronze gate ring-pulls centered on the lower portcullis like concept_v2_12b!
    for sx in (-0.30, 0.30):
        bm_add_sphere(bm_gold, Vector((sx, -0.055, 1.22)), 0.065, 0.045, 0.065, segs=8, rings=6)
        bm_add_xz_ring(bm_gold, sx, -0.085, 1.09, 0.068, 0.098, 0.032, segs=12)

    # C. Twin Crenellated Inner Bastion Turret Piers (x = +-2.52, w = 1.76u, d = 2.12u, z = 0.0..4.60!)
    for sgn in (-1.0, 1.0):
        tx = sgn * 2.52
        # Battered stone foundation plinth (z = 0.0..0.68)
        bm_add_prism(bm_dark, Vector((tx, 0.0, 0.34)), 1.24, 1.12, 0.68, segs=8, rot_z=math.pi / 8.0, bevel=0.025)
        # Main octagonal/chamfered bastion turret body (z = 0.68..3.76)
        bm_add_prism(bm_stone, Vector((tx, 0.0, 2.22)), 1.08, 1.04, 3.08, segs=8, rot_z=math.pi / 8.0, bevel=0.022)
        # Mid-height molded stone string-course band
        bm_add_prism(bm_trim, Vector((tx, 0.0, 2.24)), 1.12, 1.12, 0.14, segs=8, rot_z=math.pi / 8.0, bevel=0.018)
        # Corbelled upper parapet collar (z = 3.76..4.08)
        bm_add_prism(bm_trim, Vector((tx, 0.0, 3.92)), 1.06, 1.16, 0.32, segs=8, rot_z=math.pi / 8.0, bevel=0.020)
        # Recessed turret roof deck (z = 4.02)
        bm_add_prism(bm_dark, Vector((tx, 0.0, 4.06)), 0.96, 0.96, 0.08, segs=8, rot_z=math.pi / 8.0)

        # 8 Crenellated Castle Battlement Merlons crowning turret perimeter up to exact z = 4.60!
        for k in range(8):
            ang = 2.0 * math.pi * k / 8.0
            ca, sa = math.cos(ang), math.sin(ang)
            mx = tx + ca * 0.95
            my = sa * 0.95
            rm = rot_deg(0.0, 0.0, math.degrees(ang))
            bm_add_chamfer_box(bm_stone, Vector((mx, my, 4.30)), (0.28, 0.44, 0.46), rot_mat3=rm, bevel=0.018)
            bm_add_chamfer_box(bm_trim, Vector((mx, my, 4.555)), (0.33, 0.49, 0.09), rot_mat3=rm, bevel=0.015)

        # Narrow recessed Gothic arrow-slit embrasure on front & back faces of turret
        for ys in (-1.0, 1.0):
            bm_add_chamfer_box(bm_dark, Vector((tx, ys * 0.98, 2.98)), (0.14, 0.08, 0.72), bevel=0.008)
            bm_add_chamfer_box(bm_trim, Vector((tx, ys * 0.99, 3.38)), (0.30, 0.10, 0.10), bevel=0.012)
            bm_add_chamfer_box(bm_trim, Vector((tx, ys * 0.99, 2.58)), (0.30, 0.10, 0.10), bevel=0.012)

        # D. Flanking Thick Coursed Ashlar Curtain Wing Walls (from turret out to x = +-4.50, z = 0.0..3.52)
        wx0 = -4.50 if sgn < 0 else 3.32
        wx1 = -3.32 if sgn < 0 else 4.50
        wcx = 0.5 * (wx0 + wx1)
        ww = wx1 - wx0
        bm_add_chamfer_box(bm_dark, Vector((wcx, 0.0, 0.24)), (ww, 1.48, 0.48), bevel=0.020)
        bm_add_chamfer_box(bm_stone, Vector((wcx, 0.0, 1.88)), (ww, 1.30, 2.92), bevel=0.016)
        bm_add_chamfer_box(bm_trim, Vector((wcx, 0.0, 3.42)), (ww, 1.46, 0.20), bevel=0.022)
        # Wing wall battlement merlon
        bm_add_chamfer_box(bm_stone, Vector((wcx, 0.0, 3.68)), (0.68, 1.24, 0.34), bevel=0.020)

        # Ashlar stone relief across wing wall front & rear
        bm_add_ashlar_relief(bm_stone, wx0 + 0.04, wx1 - 0.04, -0.65, -1.0, 0.50, 3.30, rows=6, cols=3, relief=0.034, rng=rng)
        bm_add_ashlar_relief(bm_stone, wx0 + 0.04, wx1 - 0.04, 0.65, +1.0, 0.50, 3.30, rows=6, cols=3, relief=0.034, rng=rng)

        # E. Blazing Fire Braziers flanking the Portcullis on Sculpted Stone Pedestals (-Y hall side!)
        bx = sgn * 1.88
        by = -0.82
        bm_add_chamfer_box(bm_dark, Vector((bx, by, 0.16)), (0.68, 0.56, 0.32), bevel=0.018)
        bm_add_chamfer_box(bm_stone, Vector((bx, by, 0.78)), (0.52, 0.48, 0.96), bevel=0.016)
        bm_add_chamfer_box(bm_trim, Vector((bx, by, 1.32)), (0.62, 0.58, 0.14), bevel=0.018)
        bm_add_brazier_bowl(
            bm_iron, bm_iron_l, bm_coal, bm_emb, bm_fo, bm_fh,
            center=Vector((bx, by, 1.39)),
            radius=0.34, height=0.28, flame_h=0.62, seed=740 + int(sgn + 2),
        )

        # Secondary roaring turret-top beacon braziers crowning the bastion roof decks (z = 4.08)!
        bm_add_brazier_bowl(
            bm_iron, bm_iron_l, bm_coal, bm_emb, bm_fo, bm_fh,
            center=Vector((tx, 0.0, 4.08)),
            radius=0.38, height=0.26, flame_h=0.52, seed=745 + int(sgn + 2),
        )

    # Subtle crypt moss tucked along outer bastion footings
    for mx, my, mr in [(-3.85, -0.74, 0.16), (3.92, -0.72, 0.15), (-3.15, 0.78, 0.14), (3.20, 0.76, 0.16)]:
        bm_add_rock(bm_moss, Vector((mx, my, 0.05)), (mr * 1.2, mr * 0.9, mr * 0.40), seed=770 + int(mx * 10), flat_bottom_z=0.0)

    objs = finalize_bm_map("SG", [
        ("Stone", bm_stone, "stone", False),
        ("Trim", bm_trim, "stone_l", False),
        ("Dark", bm_dark, "stone_d", False),
        ("Iron", bm_iron, "iron", False),
        ("IronEdge", bm_iron_l, "iron_l", False),
        ("Gold", bm_gold, "gold", False),
        ("Coal", bm_coal, "coal", False),
        ("Moss", bm_moss, "moss", True),
        ("Ember", bm_emb, "ember", True),
        ("FlameOuter", bm_fo, "flame_o", True),
        ("FlameHot", bm_fh, "flame_h", True),
    ], mats)

    export_and_verify_terrain("dng_crypt_south_gate_wall", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 5. DNG_CRYPT_RITUAL_FLOOR_DAIS (7.6u x 7.6u x 0.28u H)
# ===========================================================================

def build_dng_crypt_ritual_floor_dais():
    clear_scene()
    mats = make_crypt_palette("RD")
    rng = random.Random(705)

    bm_slate_d = bmesh.new()
    bm_slate_m = bmesh.new()
    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_gold = bmesh.new()
    bm_mred = bmesh.new()
    bm_morg = bmesh.new()
    bm_mhot = bmesh.new()
    bm_sig_v = bmesh.new()
    bm_sig_g = bmesh.new()

    # Exact bounds: R = 3.80u (7.6u x 7.6u), Z in [0.00, 0.28] (flat central top at z=0.28u!)

    # A. Outer Chamfered Circular Dark-Slate Floor Base (R = 3.80u, z = 0.00..0.11)
    bm_add_prism(bm_slate_d, Vector((0.0, 0.0, 0.055)), 3.80, 3.72, 0.11, segs=36, bevel=0.025)

    # Radial fractured dark-slate stone slabs paving the outer apron (z = 0.09..0.135) with channels for magma cracks!
    # 8 main radial sectors split into inner band (r = 1.94..2.66) & outer band (r = 2.86..3.64)
    n_sec = 8
    for si in range(n_sec):
        a0 = 2.0 * math.pi * si / n_sec + 0.055
        a1 = 2.0 * math.pi * (si + 1) / n_sec - 0.055
        # Inner radial flagstone sector
        bm_add_xy_ring(
            bm_slate_m if si % 2 == 0 else bm_stone,
            0.0, 0.0, 0.095, 0.142, 1.94, 2.66, segs=5, a0=a0, a1=a1,
        )
        # Outer radial flagstone sector (split in two for stone masonry detail!)
        am = 0.5 * (a0 + a1)
        bm_add_xy_ring(bm_slate_m, 0.0, 0.0, 0.092, 0.136, 2.86, 3.64, segs=3, a0=a0, a1=am - 0.025)
        bm_add_xy_ring(bm_stone, 0.0, 0.0, 0.092, 0.136, 2.86, 3.64, segs=3, a0=am + 0.025, a1=a1)

    # B. Glowing Molten-Orange Spiderweb MAGMA CRACKS!
    # Layered cleanly in Z so ZERO Z-fighting: red magma bed (0.115) -> bright orange (0.125) -> hot yellow spine (0.132)!
    # 1. Glowing inner molten moat ring encircling the raised central sanctuary dais (r = 1.68..1.96)!
    bm_add_xy_ring(bm_mred, 0.0, 0.0, 0.090, 0.120, 1.62, 2.00, segs=36)
    bm_add_xy_ring(bm_morg, 0.0, 0.0, 0.105, 0.128, 1.70, 1.92, segs=36)
    bm_add_xy_ring(bm_mhot, 0.0, 0.0, 0.115, 0.134, 1.77, 1.85, segs=36)

    # 2. Concentric outer spiderweb magma ring (r = 2.64..2.88)
    bm_add_xy_ring(bm_mred, 0.0, 0.0, 0.090, 0.118, 2.62, 2.90, segs=36)
    bm_add_xy_ring(bm_morg, 0.0, 0.0, 0.102, 0.126, 2.69, 2.83, segs=36)
    bm_add_xy_ring(bm_mhot, 0.0, 0.0, 0.112, 0.132, 2.74, 2.78, segs=36)

    # 3. 8 Jagged Radial Spiderweb Magma Fissures + Forked Lightning Sub-Branches!
    for si in range(n_sec):
        base_a = 2.0 * math.pi * si / n_sec
        pts = []
        w_red, w_org, w_hot = [], [], []
        n_segs = 7
        for k in range(n_segs + 1):
            t = k / float(n_segs)
            rr = 1.74 + t * (3.66 - 1.74)
            # Crisp jagged crack wiggle (zero at inner ring, gentle lightning bends outward!)
            wiggle = math.sin(t * math.pi * 3.0 + si * 1.7) * 0.065 * (0.2 + 0.8 * t)
            ang = base_a + wiggle
            pts.append((math.cos(ang) * rr, math.sin(ang) * rr))
            taper = 1.0 - 0.58 * t
            w_red.append(0.115 * taper)
            w_org.append(0.072 * taper)
            w_hot.append(0.032 * taper)

        bm_add_xy_ribbon(bm_mred, pts, w_red, 0.092, 0.126)
        bm_add_xy_ribbon(bm_morg, pts, w_org, 0.106, 0.135)
        bm_add_xy_ribbon(bm_mhot, pts, w_hot, 0.116, 0.143)

        # Forked secondary lightning magma branch splitting off around r = 2.75 into outer flagstones!
        for b_sgn in (-1.0, 1.0):
            if (si + (0 if b_sgn < 0 else 1)) % 2 == 0:
                b_pts = []
                for bk in range(4):
                    bt = bk / 3.0
                    br = 2.74 + bt * 0.78
                    ba = base_a + b_sgn * (0.04 + bt * 0.24 + math.sin(bt * 4.5 + si) * 0.04)
                    b_pts.append((math.cos(ba) * br, math.sin(ba) * br))
                bm_add_xy_ribbon(bm_morg, b_pts, [0.048, 0.038, 0.026, 0.014], 0.105, 0.140)
                bm_add_xy_ribbon(bm_mhot, b_pts, [0.022, 0.018, 0.012, 0.006], 0.115, 0.145)

    # C. Central Raised Circular Occult Sanctuary Dais Platform (R = 1.66u, flat top at z = 0.268u)
    # Stepped chamfered stone curb rising cleanly out of the molten magma moat!
    bm_add_prism(bm_trim, Vector((0.0, 0.0, 0.184)), 1.70, 1.62, 0.168, segs=32, bevel=0.022)
    # Recessed dark volcanic slate sanctuary inlay plate (z = 0.252..0.268)
    bm_add_prism(bm_slate_d, Vector((0.0, 0.0, 0.260)), 1.54, 1.54, 0.016, segs=32)

    # D. Luminous Violet-Gold ARCANE SIGIL CIRCLE inlaid cleanly on top (z = 0.268..0.280 — flat for minis!)
    # 1. Outer & Inner Glowing Violet Arcane Rings + Aged Gold Border Trim
    bm_add_xy_ring(bm_gold, 0.0, 0.0, 0.264, 0.276, 1.46, 1.52, segs=36)
    bm_add_xy_ring(bm_sig_v, 0.0, 0.0, 0.266, 0.279, 1.38, 1.44, segs=36)
    bm_add_xy_ring(bm_sig_v, 0.0, 0.0, 0.266, 0.279, 1.12, 1.17, segs=36)
    bm_add_xy_ring(bm_sig_g, 0.0, 0.0, 0.266, 0.279, 0.72, 0.77, segs=32)
    bm_add_xy_ring(bm_sig_v, 0.0, 0.0, 0.266, 0.279, 0.34, 0.39, segs=24)
    # Central glowing gold-violet hearth star hub
    bm_add_prism(bm_sig_g, Vector((0.0, 0.0, 0.273)), 0.16, 0.14, 0.014, segs=8)

    # 2. Interlocking 8-Pointed Occult Star (Two rotated squares inscribed inside r=1.14)
    for rot_off in (0.0, math.pi / 4.0):
        sq_pts = [
            (math.cos(rot_off + k * math.pi * 0.5) * 1.13, math.sin(rot_off + k * math.pi * 0.5) * 1.13)
            for k in range(4)
        ]
        for k in range(4):
            nk = (k + 1) % 4
            bm_add_xy_ribbon(bm_sig_v, [sq_pts[k], sq_pts[nk]], 0.024, 0.266, 0.279)

    # 3. 8 Radial Golden Arcane Compass Spokes + 8 Perimeter Violet Sigil Medallions + 24 Rune Glyphs!
    for k in range(8):
        ang = 2.0 * math.pi * k / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        bm_add_xy_ribbon(bm_sig_g, [(ca * 0.37, sa * 0.37), (ca * 1.14, sa * 1.14)], 0.020, 0.266, 0.278)
        # Small glowing circular sigil node between outer rings (r = 1.275)
        bm_add_xy_ring(bm_sig_v, ca * 1.275, sa * 1.275, 0.266, 0.279, 0.045, 0.082, segs=10)
        bm_add_prism(bm_sig_g, Vector((ca * 1.275, sa * 1.275, 0.274)), 0.036, 0.032, 0.012, segs=8)

    # 24 Sculpted glowing rune-glyph dashes orbiting inside the outer rune ring (r = 1.275)
    for rk in range(24):
        if rk % 3 == 0:
            continue  # leave space for the 8 sigil medallion nodes!
        ang = 2.0 * math.pi * rk / 24.0
        ca, sa = math.cos(ang), math.sin(ang)
        tx, ty = -sa, ca
        # Tiny angular rune stroke
        p0 = (ca * 1.21 - tx * 0.03, sa * 1.21 - ty * 0.03)
        p1 = (ca * 1.33 + tx * 0.03, sa * 1.33 + ty * 0.03)
        bm_add_xy_ribbon(bm_sig_v if rk % 2 == 0 else bm_sig_g, [p0, p1], 0.016, 0.266, 0.279)

    objs = finalize_bm_map("RD", [
        ("SlateDark", bm_slate_d, "slate_d", False),
        ("SlateMid", bm_slate_m, "slate_m", False),
        ("Stone", bm_stone, "stone", False),
        ("Trim", bm_trim, "stone_l", False),
        ("Gold", bm_gold, "gold", False),
        ("MagmaRed", bm_mred, "magma_red", False),
        ("MagmaOrg", bm_morg, "magma_org", False),
        ("MagmaHot", bm_mhot, "magma_hot", False),
        ("SigilViolet", bm_sig_v, "sigil_v", False),
        ("SigilGold", bm_sig_g, "sigil_g", False),
    ], mats)

    export_and_verify_terrain("dng_crypt_ritual_floor_dais", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# 6. DNG_CRYPT_CHAINED_PILLAR (1.8u x 1.8u x 4.4u H)
# ===========================================================================

def build_dng_crypt_chained_pillar():
    clear_scene()
    mats = make_crypt_palette("CP")

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_dark = bmesh.new()
    bm_iron = bmesh.new()
    bm_iron_l = bmesh.new()
    bm_wood = bmesh.new()
    bm_coal = bmesh.new()
    bm_moss = bmesh.new()
    bm_emb = bmesh.new()
    bm_fo = bmesh.new()
    bm_fh = bmesh.new()

    # Exact bounds: X in [-0.90, +0.90] (1.8u), Y in [-0.90, +0.90] (1.8u), Z in [0.0, 4.40]
    OCT_ROT = math.pi / 8.0

    # A. Sturdy Tiered Octagonal Limestone Plinth Base (z = 0.00..0.78)
    # Broad square-chamfered flagstone pad (1.76 x 1.76, z = 0.0..0.14)
    bm_add_chamfer_box(bm_dark, Vector((0.0, 0.0, 0.07)), (1.74, 1.74, 0.14), bevel=0.028)
    # Lower stepped octagonal plinth drum (r = 0.80, z = 0.14..0.42)
    bm_add_prism(bm_stone, Vector((0.0, 0.0, 0.28)), 0.80, 0.76, 0.28, segs=8, rot_z=OCT_ROT, bevel=0.024)
    # Upper molded Gothic torus/scotia transition base (z = 0.42..0.76)
    bm_add_prism(bm_trim, Vector((0.0, 0.0, 0.50)), 0.70, 0.56, 0.16, segs=8, rot_z=OCT_ROT, bevel=0.020)
    bm_add_prism(bm_stone, Vector((0.0, 0.0, 0.67)), 0.56, 0.48, 0.18, segs=8, rot_z=OCT_ROT, bevel=0.018)

    # B. Carved Octagonal Gothic Limestone Shaft (z = 0.76..3.12, 4 stacked masonry drums + edge ribs!)
    # Use warm weathered limestone drums so the dark forged-iron spiral chains POP dramatically!
    bm_warm = bmesh.new()
    drum_zs = [(0.76, 1.36), (1.36, 1.96), (1.96, 2.54), (2.54, 3.12)]
    for di, (z0, z1) in enumerate(drum_zs):
        dst = bm_stone if di % 2 == 0 else bm_warm
        bm_add_prism(dst, Vector((0.0, 0.0, 0.5 * (z0 + z1))), 0.445, 0.440, (z1 - z0) - 0.012, segs=8, rot_z=OCT_ROT, bevel=0.016)
        # Subtle recessed mortar neck between drums
        if di > 0:
            bm_add_prism(bm_dark, Vector((0.0, 0.0, z0)), 0.415, 0.415, 0.024, segs=8, rot_z=OCT_ROT)

    # 8 Vertical Gothic corner rib moldings along the octagonal shaft edges
    for k in range(8):
        ang = OCT_ROT + 2.0 * math.pi * k / 8.0
        bm_add_cyl_between(
            bm_trim,
            Vector((math.cos(ang) * 0.435, math.sin(ang) * 0.435, 0.76)),
            Vector((math.cos(ang) * 0.430, math.sin(ang) * 0.430, 3.10)),
            0.036, 0.034, segs=6,
        )

    # C. Ornate Tiered Gothic Capital Molding (z = 3.12..3.66)
    bm_add_prism(bm_trim, Vector((0.0, 0.0, 3.17)), 0.50, 0.50, 0.10, segs=8, rot_z=OCT_ROT, bevel=0.016)
    bm_add_prism(bm_stone, Vector((0.0, 0.0, 3.37)), 0.46, 0.72, 0.30, segs=8, rot_z=OCT_ROT, bevel=0.020)
    # 8 Carved Gothic corner foliage/corbel brackets flaring under the abacus
    for k in range(8):
        ang = OCT_ROT + 2.0 * math.pi * k / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        bm_add_beam_between(
            bm_trim,
            Vector((ca * 0.44, sa * 0.44, 3.20)),
            Vector((ca * 0.72, sa * 0.72, 3.52)),
            width=0.11, thickness=0.11, up_hint=Vector((0, 0, 1)), bevel=0.014,
        )
    # Heavy chamfered octagonal abacus cap slab (z = 3.52..3.66)
    bm_add_prism(bm_trim, Vector((0.0, 0.0, 3.59)), 0.78, 0.80, 0.14, segs=8, rot_z=OCT_ROT, bevel=0.022)

    # D. Heavy Forged-Iron Chains Wrapped Spirally Around the Shaft + Plinth Anchor Loops!
    # Iron shaft anchor collar at z = 2.68 & z = 1.98
    bm_add_prism(bm_iron, Vector((0.0, 0.0, 2.68)), 0.485, 0.485, 0.09, segs=8, rot_z=OCT_ROT, bevel=0.012)
    bm_add_prism(bm_iron, Vector((0.0, 0.0, 1.98)), 0.485, 0.485, 0.10, segs=8, rot_z=OCT_ROT, bevel=0.012)

    # Primary heavy spiral chain wrapping 2.6 full turns around shaft from z=2.66 down to z=0.68!
    spiral_pts = []
    n_sp = 64
    for i in range(n_sp + 1):
        t = i / float(n_sp)
        ang = -0.4 + t * (2.6 * 2.0 * math.pi)
        zr = 2.66 - t * (2.66 - 0.66)
        rr = 0.515 + (0.04 if zr < 0.85 else 0.0)
        spiral_pts.append(Vector((math.cos(ang) * rr, math.sin(ang) * rr, zr)))
    bm_add_chain_polyline(bm_iron, spiral_pts, link_len=0.145, link_w=0.072, wire_r=0.019)

    # Two dramatic draped catenary chain ends anchored into forged iron rings on opposite plinth corners!
    for sgn, a_start, a_end in [(1.0, 0.65, 1.35), (-1.0, 3.80, 4.50)]:
        p_top = Vector((math.cos(a_start) * 0.53, math.sin(a_start) * 0.53, 0.78))
        p_anchor = Vector((math.cos(a_end) * 0.74, math.sin(a_end) * 0.74, 0.24))
        drape_pts = []
        for k in range(13):
            t = k / 12.0
            ang = a_start + t * (a_end - a_start)
            rr = 0.53 + t * (0.74 - 0.53) + math.sin(t * math.pi) * 0.14
            zz = p_top.z * (1.0 - t) + p_anchor.z * t - math.sin(t * math.pi) * 0.26
            zz = max(0.18, zz)
            drape_pts.append(Vector((math.cos(ang) * rr, math.sin(ang) * rr, zz)))
        bm_add_chain_polyline(bm_iron, drape_pts, link_len=0.14, link_w=0.068, wire_r=0.018)
        # Forged iron plinth anchor shackle plate & ring
        bm_add_chamfer_box(bm_iron_l, p_anchor, (0.14, 0.14, 0.14), bevel=0.015)

    # E. Four Forged-Iron Wall Torch Brackets Mounted Around Shaft Collar (z = 1.98)!
    for ti, (tx, ty) in enumerate([(0.0, -1.0), (1.0, 0.0), (0.0, 1.0), (-1.0, 0.0)]):
        nd = Vector((tx, ty, 0.0))
        mount = nd * 0.455 + Vector((0.0, 0.0, 1.98))
        bm_add_wall_torch(bm_iron, bm_wood, bm_emb, bm_fo, bm_fh, mount, nd, scale=0.88, seed=750 + ti)

    # F. Roaring Wrought-Iron Ember Fire-Brazier Crowning the Top (z = 3.66..4.40!)
    bm_add_brazier_bowl(
        bm_iron, bm_iron_l, bm_coal, bm_emb, bm_fo, bm_fh,
        center=Vector((0.0, 0.0, 3.66)),
        radius=0.58, height=0.32, flame_h=0.44, seed=755,
    )

    # Subtle weathered crypt moss clinging to lower plinth corners
    for mx, my, mr in [(-0.74, -0.72, 0.13), (0.76, 0.68, 0.14), (-0.68, 0.74, 0.11)]:
        bm_add_rock(bm_moss, Vector((mx, my, 0.05)), (mr * 1.15, mr * 0.92, mr * 0.45), seed=780 + int(mx * 10), flat_bottom_z=0.0)

    objs = finalize_bm_map("CP", [
        ("Stone", bm_stone, "stone", False),
        ("Warm", bm_warm, "stone_w", False),
        ("Trim", bm_trim, "stone_l", False),
        ("Dark", bm_dark, "stone_d", False),
        ("Iron", bm_iron, "iron", False),
        ("IronEdge", bm_iron_l, "iron_l", False),
        ("Wood", bm_wood, "wood_d", False),
        ("Coal", bm_coal, "coal", False),
        ("Moss", bm_moss, "moss", True),
        ("Ember", bm_emb, "ember", True),
        ("FlameOuter", bm_fo, "flame_o", True),
        ("FlameHot", bm_fh, "flame_h", True),
    ], mats)

    export_and_verify_terrain("dng_crypt_chained_pillar", objs, mobile_target_tris=MOBILE_TRIS)


# ===========================================================================
# Batch Entry Point (Supports CLI filtering: -- <id1> <id2> ...)
# ===========================================================================

BUILDERS = {
    "dng_crypt_wall_gallery": build_dng_crypt_wall_gallery,
    "dng_crypt_gallery_stairs": build_dng_crypt_gallery_stairs,
    "dng_crypt_rose_apse": build_dng_crypt_rose_apse,
    "dng_crypt_south_gate_wall": build_dng_crypt_south_gate_wall,
    "dng_crypt_ritual_floor_dais": build_dng_crypt_ritual_floor_dais,
    "dng_crypt_chained_pillar": build_dng_crypt_chained_pillar,
}


def main():
    args = []
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1:]
    targets = [a for a in args if a in BUILDERS] if args else list(BUILDERS.keys())
    print(f"[BATCH 7 CRYPT SHELL] Building {len(targets)} models: {', '.join(targets)}")
    for tid in targets:
        BUILDERS[tid]()
    print("[BATCH 7 CRYPT SHELL] ALL COMPLETE!")


if __name__ == "__main__":
    main()
