"""
MONTAILLOU: THE SEVEN HEARTHS — Botanical Batch 2: 5 Dramatic & Varied Pyrenean Trees (Blender 5.2.1)

Zero base discs, gnarled exposed roots & mossy root stones, crisp faceted miniature-flock canopies:
  6. tree_tall_larch_gold           — Tall slender European alpine larch in golden-amber autumn needles
  7. tree_beech_canopy              — Graceful silver-grey-barked Pyrenean beech with cathedral crown
  8. tree_windswept_crag_pine       — Bonsai-like windswept alpine Scots pine gripping a mossy crag rock
  9. tree_blighted_deadwood         — Twisted charcoal-ash dead snag with glowing violet-amber shelf fungi
 10. tree_young_birch_sapling_grove — Airy trio of pale silver birch saplings with fresh spring-gold leaves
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
    make_pbr_mat,
)
from resculpt_organic_trees import (
    mat_foliage,
    mat_bark,
    mat_stone,
    bm_add_bark_tube,
    bm_add_birch_lenticel_band,
    bm_add_flock_clump,
    bm_add_organic_rock,
    bm_add_moss_cushion,
    bm_add_fern_cluster,
    _bm_add_needle_plume,
)


def _add_gnarled_roots(bm_bark, bx, by, base_r, count, rng, spread_mul=3.1):
    for ri in range(count):
        ang = (math.tau * ri / count) + rng.uniform(-0.26, 0.26)
        r_len = base_r * rng.uniform(spread_mul * 0.80, spread_mul * 1.18)
        curve_s = rng.choice((-1.0, 1.0)) * rng.uniform(0.14, 0.28)
        pts, rads = [], []
        for s in range(6):
            ts = s / 5.0
            ca = ang + curve_s * math.sin(ts * math.pi)
            dist = base_r * 0.42 + r_len * ts
            rz = max(0.006, ((1.0 - ts) ** 1.55) * (base_r * 1.32) + 0.030 * math.sin(ts * math.pi))
            pts.append(Vector((bx + math.cos(ca) * dist, by + math.sin(ca) * dist, rz)))
            rads.append(max(0.012, base_r * 0.48 * (1.0 - ts * 0.78)))
        bm_add_bark_tube(bm_bark, pts, rads, segs=6, bark_rough=0.07, phase=ri * 1.5)


def _add_root_stones_and_moss(bm_stone, bm_moss, bx, by, base_r, n_stones, rng):
    for si in range(n_stones):
        ang = rng.uniform(0.0, math.tau)
        dist = base_r * rng.uniform(1.1, 2.3) + rng.uniform(0.08, 0.22)
        rx = rng.uniform(0.11, 0.22)
        ry = rng.uniform(0.10, 0.19)
        rz = rng.uniform(0.07, 0.14)
        cx, cy = bx + math.cos(ang) * dist, by + math.sin(ang) * dist
        bm_add_organic_rock(bm_stone, (cx, cy, rz * 0.42), (rx, ry, rz), rng, subdiv=1)
        if rng.random() < 0.65:
            bm_add_moss_cushion(bm_moss, (cx, cy, rz * 0.82), rx * 0.70, ry * 0.68, rz * 0.40, rng)


# ===========================================================================
# 6. TREE_TALL_LARCH_GOLD — Golden-Amber Autumn Pyrenean European Larch
# ===========================================================================

def build_tree_tall_larch_gold():
    clear_scene()
    rng = random.Random(7206)

    m_bark = mat_bark("Larch_Bark", "#583d2e", roughness=0.92)
    m_amber = mat_foliage("Larch_DeepAmber", "#a86820", roughness=0.89)
    m_gold = mat_foliage("Larch_Gold", "#d4982a", roughness=0.88)
    m_sun = mat_foliage("Larch_BrightGold", "#e8be42", roughness=0.87)
    m_stone = mat_stone("Larch_Stone", "#8c867a")
    m_moss = mat_foliage("Larch_Moss", "#435d2c", roughness=0.92)

    bm_bark = bmesh.new()
    bm_amber = bmesh.new()
    bm_gold = bmesh.new()
    bm_sun = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    trees = [
        ((-0.18, -0.06), 4.85, 1.05, 12),
        ((0.52, 0.28), 3.45, 0.78, 9),
    ]
    for (bx, by), height, max_rad, n_tiers in trees:
        base_r = max(0.085, height * 0.032)
        t_pts, t_rads = [], []
        for i in range(10):
            tv = i / 9.0
            t_pts.append(Vector((bx + 0.03 * math.sin(tv * 3.5), by + 0.03 * math.cos(tv * 3.0), tv * height * 0.95)))
            t_rads.append(max(0.011, base_r * (1.0 - tv * 0.88)))
        bm_add_bark_tube(bm_bark, t_pts, t_rads, segs=8, flute_count=5, flute_amp=0.09, root_flare_amp=0.52)
        _add_gnarled_roots(bm_bark, bx, by, base_r, 5, rng, spread_mul=2.8)
        _add_root_stones_and_moss(bm_stone, bm_moss, bx, by, base_r, 3, rng)

        start_z = height * 0.20
        end_z = height * 0.95
        for ti in range(n_tiers):
            tf = ti / float(max(1, n_tiers - 1))
            tz = start_z + (end_z - start_z) * tf
            tier_r = max(0.14, max_rad * ((1.0 - tf) ** 0.78))
            n_b = max(4, int(round(8 - 3.5 * tf)))
            yaw0 = ti * 0.77
            for bi in range(n_b):
                ang = yaw0 + (math.tau * bi / n_b) + rng.uniform(-0.18, 0.18)
                b_len = tier_r * rng.uniform(0.84, 1.15)
                b_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
                orig = Vector((bx, by, tz + rng.uniform(-0.06, 0.06))) + b_dir * (base_r * 0.42)
                droop = b_len * (0.28 - 0.10 * tf)
                upturn = b_len * 0.14
                bm_tgt = bm_amber if tf < 0.30 else (bm_sun if (tf > 0.68 or rng.random() < 0.35) else bm_gold)
                _bm_add_needle_plume(bm_tgt, orig, b_dir, b_len, b_len * 0.38, b_len * 0.15, droop, upturn, rng)
        bm_add_flock_clump(bm_sun, (bx, by, height * 0.98), 0.12, rng, squash_z=1.6, lobe_amp=0.26)

    objs = [
        make_bmesh_obj("Larch_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Larch_Amber", bm_amber, m_amber, smooth=False),
        make_bmesh_obj("Larch_Gold", bm_gold, m_gold, smooth=False),
        make_bmesh_obj("Larch_Sun", bm_sun, m_sun, smooth=False),
        make_bmesh_obj("Larch_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("Larch_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_tall_larch_gold", objs, mobile_target_tris=5000)


# ===========================================================================
# 7. TREE_BEECH_CANOPY — Graceful Silver-Grey Pyrenean Beech Cathedral Tree
# ===========================================================================

def build_tree_beech_canopy():
    clear_scene()
    rng = random.Random(7207)

    m_bark = mat_bark("Beech_SilverBark", "#7a766e", roughness=0.87)
    m_dark = mat_foliage("Beech_DeepGreen", "#2b4d22", roughness=0.90)
    m_mid = mat_foliage("Beech_FreshGreen", "#4b762e", roughness=0.89)
    m_sun = mat_foliage("Beech_Chartreuse", "#789639", roughness=0.88)
    m_copper = mat_foliage("Beech_CopperEdge", "#a87630", roughness=0.89)
    m_stone = mat_stone("Beech_Stone", "#8f897c")
    m_moss = mat_foliage("Beech_Moss", "#44622b", roughness=0.92)

    bm_bark = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_sun = bmesh.new()
    bm_copper = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    # Soaring twin fluted smooth-grey beech trunks
    trunks = [
        (Vector((-0.14, -0.05, 0.0)), Vector((-0.26, -0.10, 2.35)), 0.22),
        (Vector((0.18, 0.08, 0.0)), Vector((0.40, 0.22, 2.15)), 0.17),
    ]
    clusters = []
    for p0, p_top, r0 in trunks:
        pts = [p0.lerp(p_top, i / 5.0) + Vector((0.04 * math.sin(i), 0.03 * math.cos(i), 0)) for i in range(6)]
        rads = [r0 * (1.0 - (i / 5.0) * 0.45) for i in range(6)]
        bm_add_bark_tube(bm_bark, pts, rads, segs=10, flute_count=6, flute_amp=0.10, root_flare_amp=0.60)
        _add_gnarled_roots(bm_bark, p0.x, p0.y, r0, 5, rng, spread_mul=3.1)

        for bi in range(4):
            ang = (math.tau * bi / 4.0) + rng.uniform(-0.30, 0.30)
            reach = rng.uniform(0.95, 1.38)
            rise = rng.uniform(1.10, 1.65)
            d = Vector((math.cos(ang), math.sin(ang), 0.0))
            bp0 = p_top - Vector((0, 0, rng.uniform(0.05, 0.25)))
            bp1 = bp0 + d * (reach * 0.50) + Vector((0, 0, rise * 0.52))
            bp2 = bp0 + d * reach + Vector((0, 0, rise))
            bm_add_bark_tube(bm_bark, [bp0, bp1, bp2], [r0 * 0.52, r0 * 0.34, r0 * 0.14], segs=6)
            clusters.append((bp1 + Vector((0, 0, 0.24)), 0.52))
            clusters.append((bp2, 0.58))

    _add_root_stones_and_moss(bm_stone, bm_moss, 0.0, 0.0, 0.28, 5, rng)
    bm_add_fern_cluster(bm_mid, (-0.52, 0.42, 0.02), rng, n_fronds=7, scale=1.0)
    clusters.append((Vector((0.0, 0.0, 4.15)), 0.68))

    for cc, rad in clusters:
        bm_add_flock_clump(bm_dark, cc - Vector((0, 0, 0.12)), rad * 0.90, rng, squash_z=0.62, lobe_amp=0.32)
        for _ in range(3):
            off = Vector((rng.uniform(-0.38, 0.38), rng.uniform(-0.38, 0.38), rng.uniform(-0.02, 0.24))) * rad
            pick = rng.random()
            tbm = bm_copper if pick > 0.84 else (bm_sun if pick > 0.48 else bm_mid)
            bm_add_flock_clump(tbm, cc + off, rad * rng.uniform(0.55, 0.78), rng, squash_z=0.64, lobe_amp=0.34)

    objs = [
        make_bmesh_obj("Beech_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Beech_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("Beech_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("Beech_Sun", bm_sun, m_sun, smooth=False),
        make_bmesh_obj("Beech_Copper", bm_copper, m_copper, smooth=False),
        make_bmesh_obj("Beech_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("Beech_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_beech_canopy", objs, mobile_target_tris=5200)


# ===========================================================================
# 8. TREE_WINDSWEPT_CRAG_PINE — Bonsai-Like Alpine Scots Pine on Mossy Crag
# ===========================================================================

def build_tree_windswept_crag_pine():
    clear_scene()
    rng = random.Random(7208)

    m_bark_low = mat_bark("CragPine_BarkLow", "#4e3a2d", roughness=0.93)
    m_bark_red = mat_bark("CragPine_RedBark", "#8c5134", roughness=0.90)
    m_dark = mat_foliage("CragPine_Dark", "#1d3a24", roughness=0.91)
    m_mid = mat_foliage("CragPine_Mid", "#2f5732", roughness=0.90)
    m_tip = mat_foliage("CragPine_Tip", "#49743e", roughness=0.88)
    m_stone = mat_stone("CragPine_CragStone", "#8f897c")
    m_moss = mat_foliage("CragPine_Moss", "#46622b", roughness=0.92)

    bm_bark_l = bmesh.new()
    bm_bark_r = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_tip = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    # Anchor mossy limestone crag boulders beneath the clutching roots
    bm_add_organic_rock(bm_stone, (-0.18, 0.0, 0.24), (0.65, 0.52, 0.36), rng, subdiv=2)
    bm_add_organic_rock(bm_stone, (0.34, 0.22, 0.16), (0.42, 0.36, 0.24), rng, subdiv=1)
    bm_add_moss_cushion(bm_moss, (-0.22, 0.05, 0.54), 0.44, 0.36, 0.12, rng)

    # Dramatic leaning S-twisted Scots pine trunk sweeping +X in the alpine wind!
    t_low = [
        Vector((-0.26, -0.04, 0.12)),
        Vector((-0.14, 0.04, 0.65)),
        Vector((0.12, 0.08, 1.25)),
        Vector((0.36, 0.02, 1.80)),
    ]
    bm_add_bark_tube(bm_bark_l, t_low, [0.22, 0.18, 0.155, 0.135], segs=9, flute_count=5, flute_amp=0.12, flute_twist=2.4, root_flare_amp=0.55)
    t_up = [
        Vector((0.36, 0.02, 1.76)),
        Vector((0.68, -0.06, 2.25)),
        Vector((0.96, 0.04, 2.75)),
        Vector((1.22, 0.08, 3.05)),
    ]
    bm_add_bark_tube(bm_bark_r, t_up, [0.135, 0.105, 0.075, 0.040], segs=8, bark_rough=0.07)

    # Claw-like roots hugging down over the limestone crag to Z=0.0!
    for ri in range(5):
        ang = (math.tau * ri / 5.0) + rng.uniform(-0.2, 0.2)
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        rp = [
            Vector((-0.22, -0.02, 0.40)) + d * 0.15,
            Vector((-0.22, -0.02, 0.34)) + d * 0.45,
            Vector((-0.22, -0.02, 0.14)) + d * 0.72,
            Vector((-0.22, -0.02, 0.01)) + d * 0.96,
        ]
        bm_add_bark_tube(bm_bark_l, rp, [0.095, 0.072, 0.048, 0.020], segs=6)

    # Sweeping horizontal bonsai-like Scots pine limbs & flat wind-sheared cloud needle pads!
    pads = [
        (t_low[2], Vector((-0.58, 0.35, 1.55)), 0.52),
        (t_low[3], Vector((0.88, -0.58, 2.02)), 0.56),
        (t_up[1], Vector((0.35, 0.62, 2.48)), 0.54),
        (t_up[2], Vector((1.48, -0.25, 2.72)), 0.62),
        (t_up[3], Vector((1.35, 0.22, 3.16)), 0.66),
        (t_up[2], Vector((0.88, 0.10, 3.12)), 0.58),
    ]
    for p_start, p_end, rad in pads:
        mid = p_start.lerp(p_end, 0.5) + Vector((0.0, 0.0, -0.10))
        bm_add_bark_tube(bm_bark_r, [p_start, mid, p_end], [0.065, 0.044, 0.020], segs=6)
        bm_add_flock_clump(bm_dark, p_end - Vector((0, 0, 0.06)), rad * 0.94, rng, squash_z=0.42, stretch_xy=(1.28, 0.92), lobe_amp=0.32)
        for _ in range(3):
            off = Vector((rng.uniform(-0.36, 0.42), rng.uniform(-0.30, 0.30), rng.uniform(0.02, 0.18))) * rad
            bm_add_flock_clump(bm_tip if rng.random() < 0.38 else bm_mid, p_end + off, rad * rng.uniform(0.46, 0.68), rng, squash_z=0.46, stretch_xy=(1.22, 0.92), lobe_amp=0.34)

    objs = [
        make_bmesh_obj("CragPine_BarkLow", bm_bark_l, m_bark_low, smooth=True),
        make_bmesh_obj("CragPine_BarkRed", bm_bark_r, m_bark_red, smooth=True),
        make_bmesh_obj("CragPine_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("CragPine_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("CragPine_Tip", bm_tip, m_tip, smooth=False),
        make_bmesh_obj("CragPine_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("CragPine_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_windswept_crag_pine", objs, mobile_target_tris=4800)


# ===========================================================================
# 9. TREE_BLIGHTED_DEADWOOD — Twisted Charcoal Snag w/ Glowing Fungal Brackets
# ===========================================================================

def build_tree_blighted_deadwood():
    clear_scene()
    rng = random.Random(7209)

    m_bark = mat_bark("Deadwood_CharBark", "#36312f", roughness=0.94)
    m_inner = mat_bark("Deadwood_PaleSplit", "#6e655b", roughness=0.90)
    m_vine = mat_foliage("Deadwood_BlightVine", "#3e284c", roughness=0.88)
    m_fungi = make_pbr_mat(
        "Deadwood_GlowFungi", "#9b5de5",
        roughness=0.52, emission_hex="#8b46d9", emission_strength=1.5, mobile_mat_type=3,
    )
    m_stone = mat_stone("Deadwood_Stone", "#6c6966")

    bm_bark = bmesh.new()
    bm_inner = bmesh.new()
    bm_vine = bmesh.new()
    bm_fungi = bmesh.new()
    bm_stone = bmesh.new()

    # Twisting lightning-split ancient dead trunk
    t_pts = [
        Vector((0.0, 0.0, 0.0)),
        Vector((0.08, -0.05, 0.55)),
        Vector((0.18, 0.06, 1.18)),
        Vector((0.08, 0.14, 1.82)),
        Vector((-0.06, 0.08, 2.45)),
        Vector((-0.14, 0.16, 2.95)),
    ]
    t_rads = [0.30, 0.24, 0.20, 0.16, 0.11, 0.035]
    bm_add_bark_tube(bm_bark, t_pts, t_rads, segs=9, flute_count=6, flute_amp=0.18, flute_twist=3.2, bark_rough=0.10, root_flare_amp=0.68)
    _add_gnarled_roots(bm_bark, 0.0, 0.0, 0.28, 6, rng, spread_mul=3.4)
    for _ in range(4):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.32, 0.78)
        bm_add_organic_rock(bm_stone, (math.cos(a) * d, math.sin(a) * d, 0.08), (0.20, 0.17, 0.12), rng, subdiv=1)

    # Claw-like twisted gnarled dead branches + sharp crooked twigs
    branch_specs = [
        (t_pts[2], 0.35, 1.15, 1.05, 0.095),
        (t_pts[3], 1.65, 1.25, 1.18, 0.090),
        (t_pts[3], 2.95, 1.05, 0.92, 0.082),
        (t_pts[4], 4.20, 1.18, 1.12, 0.078),
        (t_pts[4], 5.35, 0.95, 1.05, 0.072),
    ]
    for p0, ang, reach, rise, r0 in branch_specs:
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        s = Vector((-math.sin(ang), math.cos(ang), 0.0))
        p1 = p0 + d * (reach * 0.42) + s * rng.uniform(-0.22, 0.22) + Vector((0, 0, rise * 0.35))
        p2 = p0 + d * (reach * 0.78) + s * rng.uniform(-0.28, 0.28) + Vector((0, 0, rise * 0.76))
        p3 = p0 + d * reach + Vector((0, 0, rise + rng.uniform(-0.18, 0.22)))
        bm_add_bark_tube(bm_bark, [p0, p1, p2, p3], [r0, r0 * 0.65, r0 * 0.38, 0.012], segs=6, bark_rough=0.09)
        # Crooked secondary bone-like forks
        for side in (-1.0, 1.0):
            sa = ang + side * rng.uniform(0.50, 0.92)
            sd = Vector((math.cos(sa), math.sin(sa), 0.0))
            sp1 = p1 + sd * rng.uniform(0.32, 0.58) + Vector((0, 0, rng.uniform(0.24, 0.56)))
            sp2 = sp1 + sd * 0.22 + Vector((0, 0, rng.uniform(0.14, 0.34)))
            bm_add_bark_tube(bm_bark, [p1, sp1, sp2], [r0 * 0.42, r0 * 0.22, 0.008], segs=5)

    # Exposed weathered split-wood core sliver on trunk
    bm_add_bark_tube(bm_inner, [Vector((0.16, -0.02, 0.65)), Vector((0.20, 0.02, 1.35))], [0.06, 0.03], segs=5)

    # Spiral creeping dark violet blight vine wrapping the trunk
    v_pts = []
    for k in range(22):
        tv = k / 21.0
        a = tv * math.tau * 2.2
        r = (0.29 - tv * 0.16) + 0.025
        v_pts.append(Vector((math.cos(a) * r + 0.06 * tv, math.sin(a) * r + 0.06 * tv, 0.06 + tv * 2.2)))
    bm_add_bark_tube(bm_vine, v_pts, [0.026 * (1.0 - 0.5 * (k / 21.0)) for k in range(22)], segs=5)

    # Luminous violet fungal shelf brackets along the lower-mid trunk & roots
    for fi in range(9):
        tz = rng.uniform(0.28, 1.85)
        a = rng.uniform(0, math.tau)
        tr = 0.24 - tz * 0.055
        fc = Vector((math.cos(a) * tr, math.sin(a) * tr, tz))
        bm_add_flock_clump(bm_fungi, fc, rng.uniform(0.08, 0.15), rng, squash_z=0.30, lobe_amp=0.22)

    objs = [
        make_bmesh_obj("Deadwood_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Deadwood_Inner", bm_inner, m_inner, smooth=True),
        make_bmesh_obj("Deadwood_Vine", bm_vine, m_vine, smooth=True),
        make_bmesh_obj("Deadwood_Fungi", bm_fungi, m_fungi, smooth=False),
        make_bmesh_obj("Deadwood_Stone", bm_stone, m_stone, smooth=False),
    ]
    export_and_verify_terrain("tree_blighted_deadwood", objs, mobile_target_tris=4600)


# ===========================================================================
# 10. TREE_YOUNG_BIRCH_SAPLING_GROVE — Airy Trio of Spring-Gold Silver Birches
# ===========================================================================

def build_tree_young_birch_sapling_grove():
    clear_scene()
    rng = random.Random(7210)

    m_bark = mat_bark("SapBirch_WhiteBark", "#d8d1c5", roughness=0.86)
    m_band = mat_bark("SapBirch_DarkBand", "#332c28", roughness=0.92)
    m_leaf1 = mat_foliage("SapBirch_SpringGreen", "#5d8734", roughness=0.88)
    m_leaf2 = mat_foliage("SapBirch_Chartreuse", "#8ba63b", roughness=0.88)
    m_leaf3 = mat_foliage("SapBirch_SoftGold", "#cfa83c", roughness=0.87)
    m_stone = mat_stone("SapBirch_Stone", "#8f897c")
    m_moss = mat_foliage("SapBirch_Moss", "#46632b", roughness=0.92)

    bm_bark = bmesh.new()
    bm_band = bmesh.new()
    bm_l1 = bmesh.new()
    bm_l2 = bmesh.new()
    bm_l3 = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    saplings = [
        ((-0.24, -0.10), 3.15, 0.068, (-0.18, -0.06)),
        ((0.32, -0.06), 2.75, 0.058, (0.24, -0.10)),
        ((0.02, 0.34), 2.38, 0.052, (0.04, 0.24)),
    ]
    for (bx, by), h, r0, (lean_x, lean_y) in saplings:
        pts, rads = [], []
        for i in range(9):
            tv = i / 8.0
            pts.append(Vector((bx + lean_x * (tv ** 1.4), by + lean_y * (tv ** 1.4), tv * h * 0.90)))
            rads.append(max(0.012, r0 * (1.0 - tv * 0.78)))
        bm_add_bark_tube(bm_bark, pts, rads, segs=8, root_flare_amp=0.45)
        # Signature dark horizontal birch lenticels
        for bi in range(1, 7):
            pt = pts[bi]
            tang = (pts[bi + 1] - pts[bi - 1]).normalized()
            bm_add_birch_lenticel_band(bm_band, pt, tang, rads[bi], band_h=0.024, arc_frac=0.58, yaw=rng.uniform(0, math.tau))
        # Airy delicate side twigs & feathery leaf sprigs
        for ti in range(3, 8):
            pt = pts[ti]
            for _ in range(2):
                a = rng.uniform(0, math.tau)
                reach = rng.uniform(0.32, 0.56) * (1.0 - (ti - 3) * 0.08)
                rise = rng.uniform(0.24, 0.45)
                tip = pt + Vector((math.cos(a) * reach, math.sin(a) * reach, rise))
                bm_add_bark_tube(bm_bark, [pt, tip], [rads[ti] * 0.55, 0.009], segs=5)
                pick = rng.random()
                tbm = bm_l3 if pick > 0.70 else (bm_l2 if pick > 0.35 else bm_l1)
                bm_add_flock_clump(tbm, tip, rng.uniform(0.22, 0.34), rng, squash_z=0.76, lobe_amp=0.38)
        bm_add_flock_clump(bm_l2, pts[-1] + Vector((0, 0, 0.18)), 0.32, rng, squash_z=0.82, lobe_amp=0.36)

    _add_root_stones_and_moss(bm_stone, bm_moss, 0.0, 0.0, 0.24, 5, rng)
    bm_add_fern_cluster(bm_l1, (0.04, -0.32, 0.02), rng, n_fronds=7, scale=0.88)
    bm_add_fern_cluster(bm_l1, (-0.34, 0.24, 0.02), rng, n_fronds=6, scale=0.82)

    objs = [
        make_bmesh_obj("SapBirch_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("SapBirch_Band", bm_band, m_band, smooth=True),
        make_bmesh_obj("SapBirch_Green", bm_l1, m_leaf1, smooth=False),
        make_bmesh_obj("SapBirch_Chart", bm_l2, m_leaf2, smooth=False),
        make_bmesh_obj("SapBirch_Gold", bm_l3, m_leaf3, smooth=False),
        make_bmesh_obj("SapBirch_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("SapBirch_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_young_birch_sapling_grove", objs, mobile_target_tris=4600)


if __name__ == "__main__":
    build_tree_tall_larch_gold()
    build_tree_beech_canopy()
    build_tree_windswept_crag_pine()
    build_tree_blighted_deadwood()
    build_tree_young_birch_sapling_grove()
    print("BOTANICAL_BATCH2_DONE: 5 more trees exported & QA-rendered!")
