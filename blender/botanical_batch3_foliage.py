"""
MONTAILLOU: THE SEVEN HEARTHS — Botanical Batch 3: 6 Bushes, Flowers & Foliage (Blender 5.2.1)

Zero flat base discs — every stem, cane, boulder, and fern emerges directly from terrain Z=0:
 11. foliage_berry_hawthorn_bush       — Dense woody hawthorn/bramble bush studded with crimson berries
 12. foliage_lavender_herb_patch       — Occitan purple lavender & silvery rosemary mound w/ garden stones
 13. foliage_wild_rose_thicket         — Arching medieval wild-rose briar bush w/ ruby-pink & blush roses
 14. foliage_woodland_fern_moss_cluster — Shaded forest bracken ferns, mossy boulders & golden chanterelles
 15. foliage_sunlit_meadow_wildflowers — Alpine meadow buttercups, oxeye daisies, cornflowers & scarlet poppies
 16. foliage_river_reeds_lilies        — Riverside cattail sedges, golden marsh-marigolds & river cobbles
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from fantasy_shared import (
    clear_scene,
    export_and_verify_terrain,
    make_bmesh_obj,
)
from resculpt_organic_trees import (
    mat_foliage,
    mat_bark,
    mat_stone,
    bm_add_bark_tube,
    bm_add_flock_clump,
    bm_add_organic_rock,
    bm_add_moss_cushion,
    bm_add_fern_cluster,
)


def _bm_add_flower_head(bm_petal, bm_center, pos, radius, n_petals, rng, tilt=0.22):
    """Build a crisp miniature tabletop multi-petal blossom (star petals + pollen center)."""
    c = Vector(pos)
    rm = Euler((rng.uniform(-tilt, tilt), rng.uniform(-tilt, tilt), rng.uniform(0, math.tau)), "XYZ").to_matrix()
    # Center pollen dome
    ret_c = bmesh.ops.create_icosphere(bm_center, subdivisions=1, radius=radius * 0.34)
    for v in ret_c["verts"]:
        v.co = c + (rm @ Vector((v.co.x, v.co.y, v.co.z * 0.55)))
    # Sculpted radial petals
    for pi in range(n_petals):
        ang = (math.tau * pi / n_petals)
        ca, sa = math.cos(ang), math.sin(ang)
        px, py = -sa * radius * 0.24, ca * radius * 0.24
        p_in = c + (rm @ Vector((ca * radius * 0.20, sa * radius * 0.20, 0.0)))
        p_l = c + (rm @ Vector((ca * radius * 0.65 + px, sa * radius * 0.65 + py, radius * 0.08)))
        p_r = c + (rm @ Vector((ca * radius * 0.65 - px, sa * radius * 0.65 - py, radius * 0.08)))
        p_tip = c + (rm @ Vector((ca * radius * 1.05, sa * radius * 1.05, -radius * 0.04)))
        v0 = bm_petal.verts.new(p_in)
        v1 = bm_petal.verts.new(p_l)
        v2 = bm_petal.verts.new(p_tip)
        v3 = bm_petal.verts.new(p_r)
        bm_petal.faces.new((v0, v1, v2, v3))


def _bm_add_grass_blade(bm, base, yaw, height, width, bend):
    """Add a graceful tapering 3-segment curved blade of grass or reed."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    d = Vector((ca, sa, 0.0))
    s = Vector((-sa, ca, 0.0))
    o = Vector(base)
    p0 = o
    p1 = o + d * (bend * 0.28) + Vector((0, 0, height * 0.42))
    p2 = o + d * (bend * 0.72) + Vector((0, 0, height * 0.80))
    p3 = o + d * bend + Vector((0, 0, height))
    v0l = bm.verts.new(p0 - s * (width * 0.5))
    v0r = bm.verts.new(p0 + s * (width * 0.5))
    v1l = bm.verts.new(p1 - s * (width * 0.40))
    v1r = bm.verts.new(p1 + s * (width * 0.40))
    v2l = bm.verts.new(p2 - s * (width * 0.24))
    v2r = bm.verts.new(p2 + s * (width * 0.24))
    vt = bm.verts.new(p3)
    bm.faces.new((v0l, v0r, v1r, v1l))
    bm.faces.new((v1l, v1r, v2r, v2l))
    bm.faces.new((v2l, v2r, vt))


# ===========================================================================
# 11. FOLIAGE_BERRY_HAWTHORN_BUSH — Dense Woody Hawthorn Bush w/ Crimson Berries
# ===========================================================================

def build_foliage_berry_hawthorn_bush():
    clear_scene()
    rng = random.Random(7311)

    m_wood = mat_bark("Hawthorn_Wood", "#4b392c", roughness=0.92)
    m_dark = mat_foliage("Hawthorn_Dark", "#213c1d", roughness=0.91)
    m_mid = mat_foliage("Hawthorn_Mid", "#355a27", roughness=0.90)
    m_tip = mat_foliage("Hawthorn_Tip", "#517833", roughness=0.89)
    m_berry = mat_foliage("Hawthorn_CrimsonBerry", "#b82424", roughness=0.52, sheen=0.12)
    m_bloom = mat_foliage("Hawthorn_CreamBloom", "#ede6d6", roughness=0.85)
    m_stone = mat_stone("Hawthorn_Stone", "#8a8478")

    bm_wood = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_tip = bmesh.new()
    bm_berry = bmesh.new()
    bm_bloom = bmesh.new()
    bm_stone = bmesh.new()

    # Woody crooked multi-stem bush frame emerging from Z=0
    for si in range(7):
        a = (math.tau * si / 7.0) + rng.uniform(-0.25, 0.25)
        d = Vector((math.cos(a), math.sin(a), 0.0))
        reach = rng.uniform(0.35, 0.62)
        h = rng.uniform(0.45, 0.85)
        p0 = Vector((rng.uniform(-0.10, 0.10), rng.uniform(-0.10, 0.10), 0.0))
        p1 = p0 + d * (reach * 0.55) + Vector((0, 0, h * 0.52))
        p2 = p0 + d * reach + Vector((0, 0, h))
        bm_add_bark_tube(bm_wood, [p0, p1, p2], [0.042, 0.028, 0.012], segs=5)

    # Rich ruffled multi-lobe bush dome (3 depth tiers)
    lobe_specs = [
        ((0.0, 0.0, 0.52), 0.48),
        ((0.36, 0.18, 0.38), 0.36),
        ((-0.34, 0.22, 0.40), 0.36),
        ((0.18, -0.36, 0.36), 0.35),
        ((-0.28, -0.28, 0.34), 0.34),
        ((0.08, 0.06, 0.78), 0.38),
        ((-0.18, 0.12, 0.68), 0.32),
        ((0.24, -0.10, 0.64), 0.32),
    ]
    for (cx, cy, cz), rad in lobe_specs:
        bm_add_flock_clump(bm_dark, (cx, cy, cz - 0.06), rad * 0.92, rng, squash_z=0.76, lobe_amp=0.34)
        bm_add_flock_clump(bm_mid, (cx + rng.uniform(-0.08, 0.08), cy + rng.uniform(-0.08, 0.08), cz + 0.05), rad * 0.80, rng, squash_z=0.78, lobe_amp=0.36)
        bm_add_flock_clump(bm_tip, (cx + rng.uniform(-0.10, 0.10), cy + rng.uniform(-0.10, 0.10), cz + 0.14), rad * 0.55, rng, squash_z=0.76, lobe_amp=0.38)
        # Clusters of 3 crimson hawthorn berries nestled snugly onto the leafy surface
        for _ in range(3):
            ba = rng.uniform(0, math.tau)
            br = rad * rng.uniform(0.46, 0.68)
            bp = Vector((cx + math.cos(ba) * br, cy + math.sin(ba) * br, cz + rng.uniform(-0.02, rad * 0.42)))
            for _k in range(2):
                ret = bmesh.ops.create_icosphere(bm_berry, subdivisions=1, radius=0.032)
                off = Vector((rng.uniform(-0.035, 0.035), rng.uniform(-0.035, 0.035), rng.uniform(-0.02, 0.03)))
                for v in ret["verts"]:
                    v.co += bp + off
        if rng.random() < 0.6:
            ba = rng.uniform(0, math.tau)
            bm_add_flock_clump(bm_bloom, (cx + math.cos(ba) * rad * 0.75, cy + math.sin(ba) * rad * 0.75, cz + rad * 0.45), 0.075, rng, squash_z=0.70)

    for _ in range(3):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.45, 0.68)
        bm_add_organic_rock(bm_stone, (math.cos(a) * d, math.sin(a) * d, 0.06), (0.14, 0.12, 0.08), rng, subdiv=1)

    objs = [
        make_bmesh_obj("Hawthorn_Wood", bm_wood, m_wood, smooth=True),
        make_bmesh_obj("Hawthorn_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("Hawthorn_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("Hawthorn_Tip", bm_tip, m_tip, smooth=False),
        make_bmesh_obj("Hawthorn_Berry", bm_berry, m_berry, smooth=True),
        make_bmesh_obj("Hawthorn_Bloom", bm_bloom, m_bloom, smooth=False),
        make_bmesh_obj("Hawthorn_Stone", bm_stone, m_stone, smooth=False),
    ]
    export_and_verify_terrain("foliage_berry_hawthorn_bush", objs, mobile_target_tris=3200)


# ===========================================================================
# 12. FOLIAGE_LAVENDER_HERB_PATCH — Occitan Purple Lavender & Rosemary Mound
# ===========================================================================

def build_foliage_lavender_herb_patch():
    clear_scene()
    rng = random.Random(7312)

    m_sage = mat_foliage("Lav_SageFoliage", "#4f664b", roughness=0.91)
    m_green = mat_foliage("Lav_StemGreen", "#3f5936", roughness=0.90)
    m_purp1 = mat_foliage("Lav_DeepViolet", "#5c3d8f", roughness=0.86, sheen=0.28)
    m_purp2 = mat_foliage("Lav_SoftLavender", "#8c6bc4", roughness=0.85, sheen=0.28)
    m_stone = mat_stone("Lav_Limestone", "#9a9384")

    bm_sage = bmesh.new()
    bm_green = bmesh.new()
    bm_p1 = bmesh.new()
    bm_p2 = bmesh.new()
    bm_stone = bmesh.new()

    mounds = [
        ((-0.26, -0.08), 0.36),
        ((0.28, 0.12), 0.34),
        ((-0.02, 0.28), 0.30),
        ((0.14, -0.26), 0.28),
    ]
    for (mx, my), mr in mounds:
        bm_add_flock_clump(bm_sage, (mx, my, 0.16), mr, rng, squash_z=0.65, lobe_amp=0.32)
        # Dozens of upright Occitan lavender flower spikes radiating gracefully from each sage cushion
        for si in range(16):
            a = rng.uniform(0, math.tau)
            r = rng.uniform(0.04, mr * 0.86)
            sx, sy = mx + math.cos(a) * r, my + math.sin(a) * r
            lean = rng.uniform(0.06, 0.22)
            h = rng.uniform(0.46, 0.78)
            tx, ty = sx + math.cos(a) * lean, sy + math.sin(a) * lean
            _bm_add_grass_blade(bm_green, (sx, sy, 0.06), a, h * 0.65, 0.024, lean * 0.65)
            # Tapered fragrant lavender blossom spike at top of stem
            tbm = bm_p2 if (si % 2 == 0) else bm_p1
            for k in range(3):
                tk = k / 2.0
                cx = sx + (tx - sx) * (0.62 + 0.38 * tk)
                cy = sy + (ty - sy) * (0.62 + 0.38 * tk)
                cz = h * (0.62 + 0.36 * tk)
                ret = bmesh.ops.create_icosphere(tbm, subdivisions=1, radius=0.046 * (1.0 - 0.26 * tk))
                for v in ret["verts"]:
                    v.co = Vector((cx + v.co.x * 0.85, cy + v.co.y * 0.85, cz + v.co.z * 1.35))

    # Warm Occitan garden edging stones
    for ei in range(6):
        a = (math.tau * ei / 6.0) + rng.uniform(-0.18, 0.18)
        d = rng.uniform(0.56, 0.72)
        bm_add_organic_rock(bm_stone, (math.cos(a) * d, math.sin(a) * d, 0.06), (0.14, 0.11, 0.08), rng, subdiv=1)

    objs = [
        make_bmesh_obj("Lav_Sage", bm_sage, m_sage, smooth=False),
        make_bmesh_obj("Lav_Stems", bm_green, m_green, smooth=False),
        make_bmesh_obj("Lav_Violet", bm_p1, m_purp1, smooth=False),
        make_bmesh_obj("Lav_Soft", bm_p2, m_purp2, smooth=False),
        make_bmesh_obj("Lav_Stone", bm_stone, m_stone, smooth=False),
    ]
    export_and_verify_terrain("foliage_lavender_herb_patch", objs, mobile_target_tris=3200)


# ===========================================================================
# 13. FOLIAGE_WILD_ROSE_THICKET — Arching Medieval Wild-Rose Briar Bush
# ===========================================================================

def build_foliage_wild_rose_thicket():
    clear_scene()
    rng = random.Random(7313)

    m_cane = mat_bark("Rose_BriarCane", "#473728", roughness=0.90)
    m_dark = mat_foliage("Rose_DarkLeaf", "#203e1d", roughness=0.88)
    m_leaf = mat_foliage("Rose_EmeraldLeaf", "#365e28", roughness=0.87)
    m_ruby = mat_foliage("Rose_RubyPetal", "#c2324c", roughness=0.82, sheen=0.28)
    m_blush = mat_foliage("Rose_BlushPetal", "#e68aa0", roughness=0.82, sheen=0.28)
    m_gold = mat_foliage("Rose_StamenGold", "#e8c03c", roughness=0.80)

    bm_cane = bmesh.new()
    bm_dark = bmesh.new()
    bm_leaf = bmesh.new()
    bm_ruby = bmesh.new()
    bm_blush = bmesh.new()
    bm_gold = bmesh.new()

    # Arching thorny wild-rose canes fountains rising from center
    rose_pts = []
    for ci in range(8):
        a = (math.tau * ci / 8.0) + rng.uniform(-0.20, 0.20)
        d = Vector((math.cos(a), math.sin(a), 0.0))
        reach = rng.uniform(0.52, 0.78)
        h = rng.uniform(0.72, 1.18)
        p0 = Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), 0.0))
        p1 = p0 + d * (reach * 0.35) + Vector((0, 0, h * 0.72))
        p2 = p0 + d * (reach * 0.76) + Vector((0, 0, h))
        p3 = p0 + d * reach + Vector((0, 0, h * 0.76))
        bm_add_bark_tube(bm_cane, [p0, p1, p2, p3], [0.032, 0.024, 0.017, 0.010], segs=5)
        bm_add_flock_clump(bm_dark, p1, 0.28, rng, squash_z=0.78, lobe_amp=0.35)
        bm_add_flock_clump(bm_leaf, p2, 0.26, rng, squash_z=0.78, lobe_amp=0.35)
        rose_pts.append((p2 + Vector((0, 0, 0.14)), 0.115))
        rose_pts.append((p3 + Vector((0, 0, 0.08)), 0.105))

    # Central dense foliage core
    bm_add_flock_clump(bm_dark, (0.0, 0.0, 0.42), 0.42, rng, squash_z=0.76)
    bm_add_flock_clump(bm_leaf, (0.04, -0.04, 0.68), 0.38, rng, squash_z=0.78)
    rose_pts.extend([
        (Vector((0.06, 0.04, 0.96)), 0.125),
        (Vector((-0.18, 0.16, 0.84)), 0.115),
        (Vector((0.22, -0.18, 0.78)), 0.110),
    ])

    for rp, rad in rose_pts:
        tbm = bm_ruby if rng.random() < 0.56 else bm_blush
        _bm_add_flower_head(tbm, bm_gold, rp, rad, 6, rng, tilt=0.45)

    objs = [
        make_bmesh_obj("Rose_Canes", bm_cane, m_cane, smooth=True),
        make_bmesh_obj("Rose_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("Rose_Leaf", bm_leaf, m_leaf, smooth=False),
        make_bmesh_obj("Rose_Ruby", bm_ruby, m_ruby, smooth=False),
        make_bmesh_obj("Rose_Blush", bm_blush, m_blush, smooth=False),
        make_bmesh_obj("Rose_Gold", bm_gold, m_gold, smooth=False),
    ]
    export_and_verify_terrain("foliage_wild_rose_thicket", objs, mobile_target_tris=3200)


# ===========================================================================
# 14. FOLIAGE_WOODLAND_FERN_MOSS_CLUSTER — Bracken Ferns, Mossy Rocks & Mushrooms
# ===========================================================================

def build_foliage_woodland_fern_moss_cluster():
    clear_scene()
    rng = random.Random(7314)

    m_stone = mat_stone("FernCl_Stone", "#7e7b73")
    m_moss = mat_foliage("FernCl_Moss", "#3f5d28", roughness=0.92)
    m_fern_d = mat_foliage("FernCl_FernDark", "#284c20", roughness=0.90)
    m_fern_l = mat_foliage("FernCl_FernLight", "#4c7830", roughness=0.89)
    m_mush_cap = mat_foliage("FernCl_MushAmber", "#c8782c", roughness=0.72, sheen=0.15)
    m_mush_stem = mat_foliage("FernCl_MushCream", "#e5dbc5", roughness=0.86)

    bm_stone = bmesh.new()
    bm_moss = bmesh.new()
    bm_fd = bmesh.new()
    bm_fl = bmesh.new()
    bm_mcap = bmesh.new()
    bm_mstem = bmesh.new()

    # Moss-draped woodland boulders
    bm_add_organic_rock(bm_stone, (-0.22, -0.10, 0.16), (0.42, 0.34, 0.25), rng, subdiv=2)
    bm_add_organic_rock(bm_stone, (0.34, 0.18, 0.12), (0.30, 0.26, 0.18), rng, subdiv=1)
    bm_add_organic_rock(bm_stone, (0.04, 0.38, 0.09), (0.24, 0.20, 0.14), rng, subdiv=1)
    bm_add_moss_cushion(bm_moss, (-0.22, -0.08, 0.36), 0.32, 0.26, 0.10, rng)
    bm_add_moss_cushion(bm_moss, (0.34, 0.18, 0.26), 0.22, 0.19, 0.08, rng)

    # Lush multi-layered woodland bracken fern fronds
    bm_add_fern_cluster(bm_fd, (-0.04, 0.02, 0.03), rng, n_fronds=10, scale=1.55)
    bm_add_fern_cluster(bm_fl, (0.02, -0.04, 0.05), rng, n_fronds=8, scale=1.22)
    bm_add_fern_cluster(bm_fl, (-0.42, 0.24, 0.02), rng, n_fronds=7, scale=1.05)
    bm_add_fern_cluster(bm_fd, (0.42, -0.26, 0.02), rng, n_fronds=7, scale=1.08)

    # Cluster of 6 charming woodland chanterelle mushrooms proudly emerging beside the mossy boulders
    mush_spots = [
        (0.28, -0.34, 0.19, 0.095),
        (0.40, -0.22, 0.15, 0.078),
        (0.16, -0.44, 0.13, 0.068),
        (-0.46, -0.42, 0.17, 0.088),
        (-0.34, -0.50, 0.12, 0.065),
        (0.48, 0.44, 0.15, 0.080),
    ]
    for mx, my, mh, mrad in mush_spots:
        bm_add_bark_tube(bm_mstem, [Vector((mx, my, 0.0)), Vector((mx + rng.uniform(-0.02, 0.02), my + rng.uniform(-0.02, 0.02), mh))], [mrad * 0.38, mrad * 0.28], segs=6)
        ret = bmesh.ops.create_icosphere(bm_mcap, subdivisions=1, radius=mrad)
        for v in ret["verts"]:
            z = v.co.z * (0.58 if v.co.z > 0 else 0.22)
            v.co = Vector((mx + v.co.x, my + v.co.y, mh + z))

    objs = [
        make_bmesh_obj("FernCl_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("FernCl_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("FernCl_Dark", bm_fd, m_fern_d, smooth=False),
        make_bmesh_obj("FernCl_Light", bm_fl, m_fern_l, smooth=False),
        make_bmesh_obj("FernCl_MushCap", bm_mcap, m_mush_cap, smooth=True),
        make_bmesh_obj("FernCl_MushStem", bm_mstem, m_mush_stem, smooth=True),
    ]
    export_and_verify_terrain("foliage_woodland_fern_moss_cluster", objs, mobile_target_tris=3200)


# ===========================================================================
# 15. FOLIAGE_SUNLIT_MEADOW_WILDFLOWERS — Alpine Daisies, Buttercups, Cornflowers & Poppies
# ===========================================================================

def build_foliage_sunlit_meadow_wildflowers():
    clear_scene()
    rng = random.Random(7315)

    m_grass = mat_foliage("WildFl_Grass", "#466e2c", roughness=0.90)
    m_stem = mat_foliage("WildFl_Stem", "#375a24", roughness=0.90)
    m_white = mat_foliage("WildFl_DaisyWhite", "#f4f0e4", roughness=0.84)
    m_yellow = mat_foliage("WildFl_Buttercup", "#e8be2c", roughness=0.82)
    m_blue = mat_foliage("WildFl_Cornflower", "#4d78d6", roughness=0.84)
    m_poppy = mat_foliage("WildFl_ScarletPoppy", "#d43828", roughness=0.82)

    bm_grass = bmesh.new()
    bm_stem = bmesh.new()
    bm_white = bmesh.new()
    bm_yellow = bmesh.new()
    bm_blue = bmesh.new()
    bm_poppy = bmesh.new()

    # Airy arching meadow grass blades across an organic 1.5u spread
    for gi in range(44):
        a = rng.uniform(0, math.tau)
        r = math.sqrt(rng.random()) * 0.72
        gx, gy = math.cos(a) * r, math.sin(a) * r
        _bm_add_grass_blade(bm_grass, (gx, gy, 0.0), rng.uniform(0, math.tau), rng.uniform(0.24, 0.48), rng.uniform(0.032, 0.055), rng.uniform(0.08, 0.22))

    # 28 colorful Pyrenean alpine meadow flowers on slender swaying stems
    petal_bms = [bm_white, bm_yellow, bm_blue, bm_poppy]
    for fi in range(28):
        a = rng.uniform(0, math.tau)
        r = math.sqrt(rng.random()) * 0.76
        fx, fy = math.cos(a) * r, math.sin(a) * r
        fh = rng.uniform(0.32, 0.68)
        lean_a = rng.uniform(0, math.tau)
        lean_d = rng.uniform(0.04, 0.16)
        top = Vector((fx + math.cos(lean_a) * lean_d, fy + math.sin(lean_a) * lean_d, fh))
        _bm_add_grass_blade(bm_stem, (fx, fy, 0.0), lean_a, fh, 0.024, lean_d)
        pbm = petal_bms[fi % 4]
        cbm = bm_yellow if pbm is not bm_yellow else bm_poppy
        rad = rng.uniform(0.085, 0.135)
        n_pet = 5 if pbm is bm_poppy else 6
        _bm_add_flower_head(pbm, cbm, top, rad, n_pet, rng, tilt=0.32)

    objs = [
        make_bmesh_obj("WildFl_Grass", bm_grass, m_grass, smooth=False),
        make_bmesh_obj("WildFl_Stems", bm_stem, m_stem, smooth=False),
        make_bmesh_obj("WildFl_White", bm_white, m_white, smooth=False),
        make_bmesh_obj("WildFl_Yellow", bm_yellow, m_yellow, smooth=False),
        make_bmesh_obj("WildFl_Blue", bm_blue, m_blue, smooth=False),
        make_bmesh_obj("WildFl_Poppy", bm_poppy, m_poppy, smooth=False),
    ]
    export_and_verify_terrain("foliage_sunlit_meadow_wildflowers", objs, mobile_target_tris=3000)


# ===========================================================================
# 16. FOLIAGE_RIVER_REEDS_LILIES — Riverside Cattails, Marsh Marigolds & Cobbles
# ===========================================================================

def build_foliage_river_reeds_lilies():
    clear_scene()
    rng = random.Random(7316)

    m_reed = mat_foliage("Reed_SedgeGreen", "#355a2c", roughness=0.89)
    m_reed_l = mat_foliage("Reed_SedgeLight", "#4f7738", roughness=0.88)
    m_cattail = mat_bark("Reed_CattailBrown", "#593420", roughness=0.94)
    m_marigold = mat_foliage("Reed_MarshGold", "#e8b624", roughness=0.82)
    m_stone = mat_stone("Reed_RiverCobble", "#7b7f7c")
    m_lily = mat_foliage("Reed_LilyPad", "#2f5e2c", roughness=0.76)

    bm_reed = bmesh.new()
    bm_reed_l = bmesh.new()
    bm_cat = bmesh.new()
    bm_gold = bmesh.new()
    bm_stone = bmesh.new()
    bm_lily = bmesh.new()

    # Smooth wet river cobbles anchoring the reed bank
    for si in range(5):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.12, 0.62)
        bm_add_organic_rock(bm_stone, (math.cos(a) * d, math.sin(a) * d, 0.06), (rng.uniform(0.16, 0.28), rng.uniform(0.14, 0.22), rng.uniform(0.08, 0.14)), rng, subdiv=1)

    # Tall swaying river sedge blades
    for ri in range(34):
        a = rng.uniform(0, math.tau)
        r = math.sqrt(rng.random()) * 0.68
        rx, ry = math.cos(a) * r, math.sin(a) * r
        h = rng.uniform(0.55, 1.15)
        tbm = bm_reed if (ri % 2 == 0) else bm_reed_l
        _bm_add_grass_blade(tbm, (rx, ry, 0.0), rng.uniform(0, math.tau), h, rng.uniform(0.042, 0.065), rng.uniform(0.12, 0.34))

    # 11 signature brown velvet cattail stalks
    for ci in range(11):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(0.06, 0.54)
        cx, cy = math.cos(a) * r, math.sin(a) * r
        h = rng.uniform(0.82, 1.28)
        la = rng.uniform(0, math.tau)
        ld = rng.uniform(0.06, 0.18)
        p0 = Vector((cx, cy, 0.0))
        p1 = Vector((cx + math.cos(la) * ld * 0.5, cy + math.sin(la) * ld * 0.5, h * 0.55))
        p2 = Vector((cx + math.cos(la) * ld, cy + math.sin(la) * ld, h))
        bm_add_bark_tube(bm_reed, [p0, p1, p2], [0.018, 0.015, 0.010], segs=5)
        # Velvety brown cattail head
        c0 = p1.lerp(p2, 0.36)
        c1 = p1.lerp(p2, 0.80)
        bm_add_bark_tube(bm_cat, [c0, c0.lerp(c1, 0.2), c0.lerp(c1, 0.8), c1], [0.018, 0.038, 0.038, 0.016], segs=7)

    # Broad shoreline lily pads & golden marsh-marigold blossoms
    for li in range(5):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.42, 0.78)
        lx, ly = math.cos(a) * d, math.sin(a) * d
        ret = bmesh.ops.create_cone(bm_lily, cap_ends=True, cap_tris=False, segments=9, radius1=0.16, radius2=0.15, depth=0.02)
        for v in ret["verts"]:
            v.co += Vector((lx, ly, 0.02))
        _bm_add_flower_head(bm_gold, bm_cat, (lx + rng.uniform(-0.08, 0.08), ly + rng.uniform(-0.08, 0.08), 0.24 + rng.uniform(0, 0.12)), 0.095, 5, rng, tilt=0.25)

    objs = [
        make_bmesh_obj("Reed_Dark", bm_reed, m_reed, smooth=False),
        make_bmesh_obj("Reed_Light", bm_reed_l, m_reed_l, smooth=False),
        make_bmesh_obj("Reed_Cattail", bm_cat, m_cattail, smooth=True),
        make_bmesh_obj("Reed_Marigold", bm_gold, m_marigold, smooth=False),
        make_bmesh_obj("Reed_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("Reed_Lily", bm_lily, m_lily, smooth=False),
    ]
    export_and_verify_terrain("foliage_river_reeds_lilies", objs, mobile_target_tris=3000)


if __name__ == "__main__":
    build_foliage_berry_hawthorn_bush()
    build_foliage_lavender_herb_patch()
    build_foliage_wild_rose_thicket()
    build_foliage_woodland_fern_moss_cluster()
    build_foliage_sunlit_meadow_wildflowers()
    build_foliage_river_reeds_lilies()
    print("BOTANICAL_BATCH3_DONE: 6 bushes, flowers & foliage models exported & QA-rendered!")
