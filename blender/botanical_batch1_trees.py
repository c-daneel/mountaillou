"""
MONTAILLOU: THE SEVEN HEARTHS — Botanical Batch 1: 5 Iconic Pyrenean Trees (Blender 5.2.1)

Zero base discs, gnarled root collars & mossy limestone stones, crisp multi-tuft ruffled flock canopies:
  1. tree_alpine_cypress          — Tall Occitan columnar Mediterranean cypress pair
  2. tree_crimson_maple           — Sculptural crimson, vermilion & amber autumn Pyrenean maple
  3. tree_ancient_gnarled_oak     — Centuries-old veteran spreading cathedral oak
  4. tree_snow_dusted_spruce      — High-altitude snow-laden Pyrenean alpine spruce duo
  5. tree_blossoming_apple_orchard — Village orchard apple tree with soft pink blossoms & red fruit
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
    _bm_add_needle_plume,
)


def _add_gnarled_roots(bm_bark, bx, by, base_r, count, rng, spread_mul=3.2):
    for ri in range(count):
        ang = (math.tau * ri / count) + rng.uniform(-0.26, 0.26)
        r_len = base_r * rng.uniform(spread_mul * 0.78, spread_mul * 1.18)
        curve_s = rng.choice((-1.0, 1.0)) * rng.uniform(0.12, 0.28)
        pts, rads = [], []
        for s in range(6):
            ts = s / 5.0
            ca = ang + curve_s * math.sin(ts * math.pi)
            dist = base_r * 0.42 + r_len * ts
            rz = max(0.006, ((1.0 - ts) ** 1.55) * (base_r * 1.35) + 0.032 * math.sin(ts * math.pi))
            pts.append(Vector((bx + math.cos(ca) * dist, by + math.sin(ca) * dist, rz)))
            rads.append(max(0.012, base_r * 0.50 * (1.0 - ts * 0.78)))
        bm_add_bark_tube(bm_bark, pts, rads, segs=6, bark_rough=0.07, phase=ri * 1.4)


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
            bm_add_moss_cushion(bm_moss, (cx + rng.uniform(-0.05, 0.05), cy + rng.uniform(-0.05, 0.05), rz * 0.82), rx * 0.72, ry * 0.68, rz * 0.42, rng)


# ===========================================================================
# 1. TREE_ALPINE_CYPRESS — Stately Occitan Columnar Cypress Pair
# ===========================================================================

def build_tree_alpine_cypress():
    clear_scene()
    rng = random.Random(7101)

    m_bark = mat_bark("Cypress_Bark", "#4a3c30", roughness=0.93)
    m_dark = mat_foliage("Cypress_Dark", "#1d3824", roughness=0.91)
    m_mid = mat_foliage("Cypress_Mid", "#2b4d2f", roughness=0.90)
    m_tip = mat_foliage("Cypress_SunTip", "#436b3b", roughness=0.88)
    m_stone = mat_stone("Cypress_Stone", "#8f887a")
    m_moss = mat_foliage("Cypress_Moss", "#3f5b2c", roughness=0.92)

    bm_bark = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_tip = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    specs = [
        ((-0.14, -0.06), 4.95, 0.56),
        ((0.46, 0.24), 3.65, 0.44),
    ]
    for (bx, by), height, max_r in specs:
        base_r = max(0.08, height * 0.026)
        pts, rads = [], []
        lx, ly = rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06)
        for i in range(10):
            tv = i / 9.0
            pts.append(Vector((bx + lx * math.sin(tv * math.pi), by + ly * math.sin(tv * math.pi), tv * height * 0.92)))
            rads.append(max(0.012, base_r * (1.0 - tv * 0.85)))
        bm_add_bark_tube(bm_bark, pts, rads, segs=8, flute_count=5, flute_amp=0.10, root_flare_amp=0.50, phase=rng.uniform(0, 6.28))
        _add_gnarled_roots(bm_bark, bx, by, base_r, 4, rng, spread_mul=2.8)
        _add_root_stones_and_moss(bm_stone, bm_moss, bx, by, base_r, 3, rng)

        # Dense flame-shaped upward-cupped fluted cypress foliage column
        n_rings = 16
        z0 = height * 0.14
        z1 = height * 0.97
        for ri in range(n_rings):
            tf = ri / float(n_rings - 1)
            z = z0 + (z1 - z0) * tf
            # Classic graceful Mediterranean flame profile: swells quickly, narrows to slender spire
            prof = math.sin(math.pow(tf, 0.65) * math.pi * 0.92) * (1.0 - tf * 0.35) + 0.14 * (1.0 - tf)
            ring_r = max(0.07, max_r * prof)
            n_clumps = max(3, int(round(7 - 4.0 * tf)))
            for ci in range(n_clumps):
                ang = ri * 0.72 + (math.tau * ci / n_clumps) + rng.uniform(-0.22, 0.22)
                rad_off = ring_r * rng.uniform(0.45, 0.92)
                cx = bx + math.cos(ang) * rad_off
                cy = by + math.sin(ang) * rad_off
                cz = z + rng.uniform(-0.08, 0.08)
                cl_r = max(0.11, (0.28 - 0.14 * tf) * (max_r / 0.52) * rng.uniform(0.85, 1.18))
                target_bm = bm_dark if tf < 0.35 else (bm_tip if (tf > 0.65 or rng.random() < 0.32) else bm_mid)
                bm_add_flock_clump(
                    target_bm, (cx, cy, cz), cl_r, rng,
                    squash_z=1.35, flat_bottom=0.85, lobe_amp=0.34,
                )
        # Sharp candle spire tip
        bm_add_flock_clump(bm_tip, (bx, by, height * 0.985), 0.13, rng, squash_z=1.75, lobe_amp=0.25)

    objs = [
        make_bmesh_obj("Cypress_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Cypress_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("Cypress_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("Cypress_Tip", bm_tip, m_tip, smooth=False),
        make_bmesh_obj("Cypress_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("Cypress_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_alpine_cypress", objs, mobile_target_tris=4800)


# ===========================================================================
# 2. TREE_CRIMSON_MAPLE — Sculptural Crimson & Vermilion Autumn Pyrenean Maple
# ===========================================================================

def build_tree_crimson_maple():
    clear_scene()
    rng = random.Random(7102)

    m_bark = mat_bark("Maple_Bark", "#42342c", roughness=0.92)
    m_deep = mat_foliage("Maple_CrimsonDeep", "#7e221b", roughness=0.89)
    m_red = mat_foliage("Maple_Vermilion", "#b63a21", roughness=0.88)
    m_orange = mat_foliage("Maple_BurntOrange", "#d66824", roughness=0.88)
    m_gold = mat_foliage("Maple_GoldTip", "#dfa232", roughness=0.87)
    m_stone = mat_stone("Maple_Stone", "#8a8478")
    m_moss = mat_foliage("Maple_Moss", "#435c2c", roughness=0.92)

    bm_bark = bmesh.new()
    bm_deep = bmesh.new()
    bm_red = bmesh.new()
    bm_orange = bmesh.new()
    bm_gold = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    # Graceful S-curving dark maple trunk splitting into 5 sculpted sweeping limbs
    t_pts = [
        Vector((0.0, 0.0, 0.0)),
        Vector((0.04, -0.02, 0.45)),
        Vector((0.09, 0.04, 0.95)),
        Vector((0.03, 0.09, 1.48)),
        Vector((-0.02, 0.05, 1.92)),
    ]
    t_rads = [0.23, 0.18, 0.155, 0.13, 0.105]
    bm_add_bark_tube(bm_bark, t_pts, t_rads, segs=10, flute_count=5, flute_amp=0.12, flute_twist=1.8, root_flare_amp=0.62, phase=0.5)
    _add_gnarled_roots(bm_bark, 0.0, 0.0, 0.22, 6, rng, spread_mul=3.3)
    _add_root_stones_and_moss(bm_stone, bm_moss, 0.0, 0.0, 0.23, 5, rng)

    fork_pt = t_pts[-1]
    limbs = [
        (0.25, 1.15, 1.35, 0.085),
        (1.52, 1.25, 1.48, 0.088),
        (2.85, 1.10, 1.22, 0.080),
        (4.15, 1.28, 1.42, 0.086),
        (5.35, 1.05, 1.55, 0.078),
    ]
    canopy_centers = []
    for ang, reach, rise, r0 in limbs:
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        s_vec = Vector((-math.sin(ang), math.cos(ang), 0.0))
        p0 = fork_pt - Vector((0, 0, rng.uniform(0.06, 0.24)))
        p1 = p0 + d * (reach * 0.42) + s_vec * rng.uniform(-0.14, 0.14) + Vector((0, 0, rise * 0.42))
        p2 = p0 + d * (reach * 0.82) + s_vec * rng.uniform(-0.18, 0.18) + Vector((0, 0, rise * 0.84))
        p3 = p0 + d * reach + Vector((0, 0, rise))
        bm_add_bark_tube(bm_bark, [p0, p1, p2, p3], [r0, r0 * 0.72, r0 * 0.46, r0 * 0.22], segs=7, bark_rough=0.06)
        canopy_centers.append((p2, 0.46))
        canopy_centers.append((p3, 0.52))
        # Secondary fork twig
        for side in (-1.0, 1.0):
            sa = ang + side * rng.uniform(0.45, 0.78)
            sd = Vector((math.cos(sa), math.sin(sa), 0.0))
            sp1 = p1 + sd * rng.uniform(0.35, 0.56) + Vector((0, 0, rng.uniform(0.26, 0.50)))
            bm_add_bark_tube(bm_bark, [p1, sp1], [r0 * 0.52, r0 * 0.18], segs=5)
            canopy_centers.append((sp1, 0.44))

    # Central crown pads
    canopy_centers.append((Vector((0.0, 0.0, 3.55)), 0.56))
    canopy_centers.append((Vector((0.26, -0.22, 3.28)), 0.48))
    canopy_centers.append((Vector((-0.28, 0.24, 3.32)), 0.48))

    for cc, rad in canopy_centers:
        # Layered wide Japanese/Pyrenean maple foliage pads
        bm_add_flock_clump(bm_deep, cc - Vector((0, 0, 0.09)), rad * 0.92, rng, squash_z=0.58, lobe_amp=0.34)
        for _ in range(3):
            off = Vector((rng.uniform(-0.34, 0.34), rng.uniform(-0.34, 0.34), rng.uniform(-0.04, 0.22))) * rad
            pick = rng.random()
            tbm = bm_gold if pick > 0.78 else (bm_orange if pick > 0.45 else bm_red)
            bm_add_flock_clump(tbm, cc + off, rad * rng.uniform(0.55, 0.78), rng, squash_z=0.62, lobe_amp=0.36)

    # Fallen crimson leaves sprinkled around mossy root boulders
    for _ in range(22):
        ang = rng.uniform(0, math.tau)
        dist = rng.uniform(0.32, 1.15)
        lx, ly = math.cos(ang) * dist, math.sin(ang) * dist
        tbm = bm_red if rng.random() < 0.6 else bm_orange
        bm_add_flock_clump(tbm, (lx, ly, 0.025), rng.uniform(0.045, 0.075), rng, squash_z=0.22, lobe_amp=0.28)

    objs = [
        make_bmesh_obj("Maple_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Maple_Deep", bm_deep, m_deep, smooth=False),
        make_bmesh_obj("Maple_Red", bm_red, m_red, smooth=False),
        make_bmesh_obj("Maple_Orange", bm_orange, m_orange, smooth=False),
        make_bmesh_obj("Maple_Gold", bm_gold, m_gold, smooth=False),
        make_bmesh_obj("Maple_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("Maple_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_crimson_maple", objs, mobile_target_tris=5200)


# ===========================================================================
# 3. TREE_ANCIENT_GNARLED_OAK — Veteran Spreading Pyrenean Landmark Oak
# ===========================================================================

def build_tree_ancient_gnarled_oak():
    clear_scene()
    rng = random.Random(7103)

    m_bark = mat_bark("AncOak_Bark", "#4a3b2e", roughness=0.94)
    m_dark = mat_foliage("AncOak_Shadow", "#233d1d", roughness=0.91)
    m_mid = mat_foliage("AncOak_Emerald", "#365926", roughness=0.90)
    m_sun = mat_foliage("AncOak_OliveSun", "#547632", roughness=0.88)
    m_stone = mat_stone("AncOak_Stone", "#8a8478")
    m_moss = mat_foliage("AncOak_Moss", "#45632a", roughness=0.92)

    bm_bark = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_sun = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    # Thick fluted veteran trunk with massive buttress flare
    t_pts = [
        Vector((0.0, 0.0, 0.0)),
        Vector((0.06, -0.04, 0.50)),
        Vector((0.10, 0.03, 1.05)),
        Vector((0.04, 0.08, 1.62)),
        Vector((-0.02, 0.04, 2.15)),
    ]
    t_rads = [0.42, 0.32, 0.27, 0.24, 0.19]
    bm_add_bark_tube(bm_bark, t_pts, t_rads, segs=12, flute_count=7, flute_amp=0.15, flute_twist=2.2, bark_rough=0.09, root_flare_amp=0.72, root_flare_end=0.28)
    _add_gnarled_roots(bm_bark, 0.0, 0.0, 0.36, 7, rng, spread_mul=3.4)
    _add_root_stones_and_moss(bm_stone, bm_moss, 0.0, 0.0, 0.38, 6, rng)
    bm_add_fern_cluster(bm_mid, (0.62, -0.45, 0.02), rng, n_fronds=7, scale=1.05)
    bm_add_fern_cluster(bm_mid, (-0.58, 0.52, 0.02), rng, n_fronds=6, scale=0.95)

    fork = t_pts[-1]
    boughs = [
        (0.10, 1.55, 1.15, 0.145),
        (1.18, 1.48, 1.38, 0.140),
        (2.25, 1.62, 1.10, 0.145),
        (3.38, 1.42, 1.32, 0.135),
        (4.45, 1.58, 1.22, 0.142),
        (5.48, 1.32, 1.45, 0.130),
    ]
    clusters = []
    for ang, reach, rise, r0 in boughs:
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        s_vec = Vector((-math.sin(ang), math.cos(ang), 0.0))
        p0 = fork - Vector((0, 0, rng.uniform(0.10, 0.38)))
        p1 = p0 + d * (reach * 0.45) + s_vec * rng.uniform(-0.18, 0.18) + Vector((0, 0, rise * 0.38))
        p2 = p0 + d * (reach * 0.85) + s_vec * rng.uniform(-0.22, 0.22) + Vector((0, 0, rise * 0.78))
        p3 = p0 + d * reach + Vector((0, 0, rise))
        bm_add_bark_tube(bm_bark, [p0, p1, p2, p3], [r0, r0 * 0.72, r0 * 0.48, r0 * 0.22], segs=8, flute_count=4, flute_amp=0.09, bark_rough=0.07)
        clusters.append((p2, 0.58))
        clusters.append((p3, 0.64))
        for side in (-1.0, 1.0):
            sa = ang + side * rng.uniform(0.42, 0.72)
            sd = Vector((math.cos(sa), math.sin(sa), 0.0))
            sp = p1 + sd * rng.uniform(0.45, 0.72) + Vector((0, 0, rng.uniform(0.32, 0.58)))
            bm_add_bark_tube(bm_bark, [p1, sp], [r0 * 0.52, r0 * 0.20], segs=6)
            clusters.append((sp, 0.52))

    # Grand dome crown
    clusters.extend([
        (Vector((0.0, 0.0, 4.05)), 0.74),
        (Vector((0.52, 0.36, 3.72)), 0.64),
        (Vector((-0.54, -0.34, 3.68)), 0.64),
        (Vector((-0.44, 0.48, 3.75)), 0.62),
        (Vector((0.46, -0.46, 3.65)), 0.62),
    ])

    for cc, rad in clusters:
        bm_add_flock_clump(bm_dark, cc - Vector((0, 0, 0.14)), rad * 0.96, rng, squash_z=0.68, lobe_amp=0.32)
        for _ in range(3):
            off = Vector((rng.uniform(-0.36, 0.36), rng.uniform(-0.36, 0.36), rng.uniform(0.0, 0.28))) * rad
            tbm = bm_sun if (off.z > 0.10 * rad or rng.random() < 0.35) else bm_mid
            bm_add_flock_clump(tbm, cc + off, rad * rng.uniform(0.56, 0.78), rng, squash_z=0.72, lobe_amp=0.34)

    objs = [
        make_bmesh_obj("AncOak_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("AncOak_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("AncOak_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("AncOak_Sun", bm_sun, m_sun, smooth=False),
        make_bmesh_obj("AncOak_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("AncOak_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_ancient_gnarled_oak", objs, mobile_target_tris=5500)


# ===========================================================================
# 4. TREE_SNOW_DUSTED_SPRUCE — High-Altitude Snow-Laden Pyrenean Spruce Duo
# ===========================================================================

def build_tree_snow_dusted_spruce():
    clear_scene()
    rng = random.Random(7104)

    m_bark = mat_bark("SnowSpruce_Bark", "#43362d", roughness=0.93)
    m_dark = mat_foliage("SnowSpruce_Dark", "#1d352a", roughness=0.91)
    m_mid = mat_foliage("SnowSpruce_Mid", "#2b4b3d", roughness=0.90)
    m_snow = mat_foliage("SnowSpruce_Snow", "#dde5ee", roughness=0.86, sheen=0.15)
    m_stone = mat_stone("SnowSpruce_Stone", "#8a8b8c")

    bm_bark = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_snow = bmesh.new()
    bm_stone = bmesh.new()

    trees = [
        ((-0.26, -0.10), 4.55, 1.18, 10),
        ((0.56, 0.34), 3.30, 0.88, 8),
    ]
    for (bx, by), height, max_rad, n_tiers in trees:
        base_r = max(0.09, height * 0.035)
        t_pts, t_rads = [], []
        for i in range(10):
            tv = i / 9.0
            t_pts.append(Vector((bx + 0.04 * math.sin(tv * 3.1), by + 0.03 * math.cos(tv * 2.8), tv * height * 0.94)))
            t_rads.append(max(0.012, base_r * (1.0 - tv * 0.86)))
        bm_add_bark_tube(bm_bark, t_pts, t_rads, segs=8, flute_count=5, flute_amp=0.10, root_flare_amp=0.55)
        _add_gnarled_roots(bm_bark, bx, by, base_r, 5, rng, spread_mul=2.9)
        for _ in range(3):
            a = rng.uniform(0, math.tau)
            d = rng.uniform(0.22, 0.56)
            bm_add_organic_rock(bm_stone, (bx + math.cos(a) * d, by + math.sin(a) * d, 0.07), (0.18, 0.15, 0.11), rng, subdiv=1)

        start_z = height * 0.16
        end_z = height * 0.94
        for ti in range(n_tiers):
            tf = ti / float(max(1, n_tiers - 1))
            tz = start_z + (end_z - start_z) * tf
            tier_r = max(0.15, max_rad * ((1.0 - tf) ** 0.84))
            n_b = max(5, int(round(9 - 4.0 * tf)))
            yaw0 = ti * 0.69
            for bi in range(n_b):
                ang = yaw0 + (math.tau * bi / n_b) + rng.uniform(-0.14, 0.14)
                b_len = tier_r * rng.uniform(0.86, 1.12)
                b_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
                orig = Vector((bx, by, tz + rng.uniform(-0.05, 0.05))) + b_dir * (base_r * 0.45)
                droop = b_len * (0.36 - 0.14 * tf)
                upturn = b_len * 0.08
                bm_tgt = bm_dark if (ti % 2 == 0) else bm_mid
                _bm_add_needle_plume(bm_tgt, orig, b_dir, b_len, b_len * 0.42, b_len * 0.18, droop, upturn, rng)
                # Crisp sculpted alpine snow pillow resting on top of outer two-thirds of each bough!
                if rng.random() < (0.58 + 0.35 * tf):
                    snow_orig = orig + b_dir * (b_len * 0.18) + Vector((0, 0, b_len * 0.065))
                    _bm_add_needle_plume(bm_snow, snow_orig, b_dir, b_len * 0.78, b_len * 0.34, b_len * 0.11, droop * 0.78, upturn * 0.85, rng)
        # Snow-capped spire finial
        bm_add_flock_clump(bm_snow, (bx, by, height * 0.98), 0.13, rng, squash_z=1.55, lobe_amp=0.22)

    objs = [
        make_bmesh_obj("SnowSpruce_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("SnowSpruce_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("SnowSpruce_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("SnowSpruce_Snow", bm_snow, m_snow, smooth=False),
        make_bmesh_obj("SnowSpruce_Stone", bm_stone, m_stone, smooth=False),
    ]
    export_and_verify_terrain("tree_snow_dusted_spruce", objs, mobile_target_tris=5200)


# ===========================================================================
# 5. TREE_BLOSSOMING_APPLE_ORCHARD — Village Orchard Apple Tree w/ Blossoms & Fruit
# ===========================================================================

def build_tree_blossoming_apple_orchard():
    clear_scene()
    rng = random.Random(7105)

    m_bark = mat_bark("Orchard_Bark", "#554233", roughness=0.92)
    m_dark = mat_foliage("Orchard_DarkLeaf", "#2d4f22", roughness=0.90)
    m_mid = mat_foliage("Orchard_Leaf", "#487230", roughness=0.89)
    m_pink = mat_foliage("Orchard_BlossomPink", "#e8b4be", roughness=0.86, sheen=0.25)
    m_cream = mat_foliage("Orchard_BlossomCream", "#f5eadc", roughness=0.86, sheen=0.25)
    m_apple = mat_foliage("Orchard_RedApple", "#b82c24", roughness=0.58, sheen=0.10)
    m_stone = mat_stone("Orchard_Stone", "#8f887a")
    m_moss = mat_foliage("Orchard_Moss", "#46632c", roughness=0.92)

    bm_bark = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_pink = bmesh.new()
    bm_cream = bmesh.new()
    bm_apple = bmesh.new()
    bm_stone = bmesh.new()
    bm_moss = bmesh.new()

    # Low stout crooked orchard trunk
    t_pts = [
        Vector((0.0, 0.0, 0.0)),
        Vector((0.05, -0.03, 0.38)),
        Vector((0.11, 0.04, 0.80)),
        Vector((0.04, 0.08, 1.24)),
    ]
    t_rads = [0.22, 0.17, 0.15, 0.125]
    bm_add_bark_tube(bm_bark, t_pts, t_rads, segs=9, flute_count=5, flute_amp=0.11, root_flare_amp=0.58)
    _add_gnarled_roots(bm_bark, 0.0, 0.0, 0.21, 5, rng, spread_mul=3.0)
    _add_root_stones_and_moss(bm_stone, bm_moss, 0.0, 0.0, 0.22, 4, rng)

    fork = t_pts[-1]
    centers = [(Vector((0.0, 0.0, 2.75)), 0.56)]
    for bi in range(5):
        ang = (math.tau * bi / 5.0) + rng.uniform(-0.22, 0.22)
        reach = rng.uniform(0.88, 1.15)
        rise = rng.uniform(0.95, 1.25)
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        p0 = fork - Vector((0, 0, rng.uniform(0.05, 0.20)))
        p1 = p0 + d * (reach * 0.52) + Vector((0, 0, rise * 0.50))
        p2 = p0 + d * reach + Vector((0, 0, rise))
        bm_add_bark_tube(bm_bark, [p0, p1, p2], [0.085, 0.058, 0.025], segs=6)
        centers.append((p1 + Vector((0, 0, 0.22)), 0.45))
        centers.append((p2, 0.50))

    for cc, rad in centers:
        bm_add_flock_clump(bm_dark, cc - Vector((0, 0, 0.10)), rad * 0.90, rng, squash_z=0.72, lobe_amp=0.30)
        bm_add_flock_clump(bm_mid, cc + Vector((rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), 0.10)), rad * 0.82, rng, squash_z=0.74, lobe_amp=0.32)
        # Soft pink & cream blossom sprays peeking over the orchard crown
        for _ in range(3):
            off = Vector((rng.uniform(-0.62, 0.62), rng.uniform(-0.62, 0.62), rng.uniform(-0.10, 0.48))) * rad
            tbm = bm_pink if rng.random() < 0.55 else bm_cream
            bm_add_flock_clump(tbm, cc + off, rad * rng.uniform(0.28, 0.40), rng, squash_z=0.78, lobe_amp=0.36)
        # Tiny bright orchard apples tucked into foliage
        for _ in range(2):
            off = Vector((rng.uniform(-0.55, 0.55), rng.uniform(-0.55, 0.55), rng.uniform(-0.22, 0.22))) * rad
            ret = bmesh.ops.create_icosphere(bm_apple, subdivisions=1, radius=0.055)
            for v in ret["verts"]:
                v.co += cc + off

    # Scattered fallen petals & 3 red apples around roots
    for _ in range(14):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.30, 0.95)
        bm_add_flock_clump(bm_pink if rng.random() < 0.5 else bm_cream, (math.cos(a) * d, math.sin(a) * d, 0.02), 0.05, rng, squash_z=0.25)
    for _ in range(3):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.38, 0.78)
        ret = bmesh.ops.create_icosphere(bm_apple, subdivisions=1, radius=0.055)
        for v in ret["verts"]:
            v.co += Vector((math.cos(a) * d, math.sin(a) * d, 0.05))

    objs = [
        make_bmesh_obj("Orchard_Bark", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Orchard_Dark", bm_dark, m_dark, smooth=False),
        make_bmesh_obj("Orchard_Mid", bm_mid, m_mid, smooth=False),
        make_bmesh_obj("Orchard_Pink", bm_pink, m_pink, smooth=False),
        make_bmesh_obj("Orchard_Cream", bm_cream, m_cream, smooth=False),
        make_bmesh_obj("Orchard_Apple", bm_apple, m_apple, smooth=True),
        make_bmesh_obj("Orchard_Stone", bm_stone, m_stone, smooth=False),
        make_bmesh_obj("Orchard_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("tree_blossoming_apple_orchard", objs, mobile_target_tris=4800)


if __name__ == "__main__":
    build_tree_alpine_cypress()
    build_tree_crimson_maple()
    build_tree_ancient_gnarled_oak()
    build_tree_snow_dusted_spruce()
    build_tree_blossoming_apple_orchard()
    print("BOTANICAL_BATCH1_DONE: 5 new trees exported & QA-rendered!")
