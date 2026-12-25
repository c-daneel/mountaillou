"""
MONTAILLOU: THE SEVEN HEARTHS — Pyrenean Rocks Batch 1: 5 Dramatic Alpine Crags & Tors (Blender 5.2.1)

Zero flat base discs, crisp faceted geological cleavage planes, baked directional AO/moss vertex colors:
  1. rock_limestone_spire_crag      — Tall tilted Pyrenean limestone pinnacle fin w/ flank buttresses
  2. rock_jagged_slate_ridge        — Sweeping cleaved dark-slate/ochre diagonal hogback rock ridge
  3. rock_snow_capped_alpine_tor    — High-altitude weathered tor crowned w/ sculpted white snow drifts
  4. rock_overhanging_ledge_shelter — Dramatic overhanging limestone rock-shelter ledge w/ dark alcove
  5. rock_split_cleft_boulder       — Massive frost-split twin boulder halves w/ central mossy fern cleft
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
    hex_to_srgb,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from resculpt_waterfalls_rocks import (
    bm_add_strata_slab,
    lerp_rgb,
    paint_custom_vcol,
)
from resculpt_organic_trees import (
    mat_foliage,
    mat_stone,
    bm_add_organic_rock,
    bm_add_moss_cushion,
    bm_add_fern_cluster,
)


def make_limestone_vcol_mat(name, base_hex="#958b7a", roughness=0.89):
    return make_pbr_mat(
        name, base_hex,
        metallic=0.0, roughness=roughness, coat=0.0, specular=0.16, mobile_mat_type=0,
    )


def paint_pyrenean_rock(obj, c_bot="#5f584d", c_mid="#8d8474", c_top="#aba18f", c_moss="#4a6030", moss_amt=0.42, z_scale=2.6):
    cb = hex_to_srgb(c_bot)
    cm = hex_to_srgb(c_mid)
    ct = hex_to_srgb(c_top)
    cmo = hex_to_srgb(c_moss)

    def fn(wp, wn):
        zt = max(0.0, min(1.0, wp.z / max(0.5, z_scale)))
        # Horizontal subtle limestone mineral strata variation
        band = 0.5 + 0.5 * math.sin(wp.z * 5.2 + wp.x * 0.9 - wp.y * 0.7)
        col = lerp_rgb(cb, cm, min(1.0, zt * 1.45))
        col = lerp_rgb(col, ct, max(0.0, (zt - 0.35) / 0.65) * 0.75 + band * 0.16)
        # Upward-facing soft moss & alpine lichen patina
        up = max(0.0, wn.z)
        if up > 0.52 and moss_amt > 0.0:
            mt = ((up - 0.52) / 0.48) * moss_amt * (0.55 + 0.45 * math.sin(wp.x * 2.3 + wp.y * 2.7))
            col = lerp_rgb(col, cmo, max(0.0, min(0.82, mt)))
        # Subtle overhang crevice darkening
        if wn.z < -0.15:
            col = lerp_rgb(col, (cb[0] * 0.58, cb[1] * 0.58, cb[2] * 0.58), min(1.0, -wn.z))
        return col

    paint_custom_vcol(obj, fn)


def bm_add_cleaved_spire(bm, base_pt, rx, ry, height, tilt_deg, rng, n_sides=7):
    """Sculpt a sharp angular tilted limestone pinnacle/fin with crisp planar cleavage faces."""
    cx, cy, cz = base_pt
    rot_m = rot_deg(*tilt_deg)
    angles = sorted([(math.tau * k / n_sides) + rng.uniform(-0.18, 0.18) for k in range(n_sides)])
    r_jit = [rng.uniform(0.76, 1.18) for _ in range(n_sides)]

    z_levels = [(-0.08, 1.12), (0.28, 0.98), (0.62, 0.76), (0.86, 0.42), (1.0, 0.10)]
    rings = []
    for zf, sf in z_levels:
        ring = []
        sh_x = zf * height * rng.uniform(-0.06, 0.06)
        sh_y = zf * height * rng.uniform(-0.06, 0.06)
        for k in range(n_sides):
            a = angles[k]
            # Chiseled planar facet jump on one side
            step = 1.0 + (0.08 if (k % 2 == 0 and zf > 0.25) else -0.04)
            px = math.cos(a) * rx * sf * r_jit[k] * step + sh_x
            py = math.sin(a) * ry * sf * r_jit[k] * step + sh_y
            pz = zf * height
            w = Vector((cx, cy, cz)) + (rot_m @ Vector((px, py, pz)))
            w.z = max(0.0, w.z) if zf >= 0.0 else w.z
            ring.append(bm.verts.new(w))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(n_sides):
            nk = (k + 1) % n_sides
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])


# ===========================================================================
# 1. ROCK_LIMESTONE_SPIRE_CRAG — Tall Dramatic Tilted Pyrenean Pinnacle Fin
# ===========================================================================

def build_rock_limestone_spire_crag():
    clear_scene()
    rng = random.Random(8101)

    m_rock = make_limestone_vcol_mat("Spire_Limestone")
    m_moss = mat_foliage("Spire_Moss", "#455e2c", roughness=0.92)
    m_fern = mat_foliage("Spire_Fern", "#3b5d28", roughness=0.90)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()
    bm_fern = bmesh.new()

    # Main soaring tilted pinnacle spire + two flanking angled buttress fins + scree stones
    bm_add_cleaved_spire(bm_rock, (-0.10, 0.0, 0.0), 0.88, 0.66, 3.45, (10.0, -14.0, 18.0), rng, n_sides=7)
    bm_add_cleaved_spire(bm_rock, (0.68, -0.24, 0.0), 0.62, 0.50, 2.25, (-8.0, 16.0, -24.0), rng, n_sides=6)
    bm_add_cleaved_spire(bm_rock, (-0.72, 0.32, 0.0), 0.56, 0.46, 1.62, (12.0, 10.0, 48.0), rng, n_sides=6)
    bm_add_strata_slab(bm_rock, (0.12, 0.56, 0.0), 0.72, 0.54, 0.82, seed=811, n_sides=7, n_tiers=2, tilt_deg=(6, -5, 22))
    for _ in range(5):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.85, 1.25)
        bm_add_organic_rock(bm_rock, (math.cos(a) * d, math.sin(a) * d, 0.14), (rng.uniform(0.22, 0.36), rng.uniform(0.18, 0.30), rng.uniform(0.14, 0.24)), rng, subdiv=1)

    bm_add_moss_cushion(bm_moss, (0.14, 0.54, 0.78), 0.38, 0.28, 0.10, rng)
    bm_add_moss_cushion(bm_moss, (-0.52, -0.35, 0.42), 0.28, 0.24, 0.09, rng)
    bm_add_fern_cluster(bm_fern, (0.58, 0.55, 0.03), rng, n_fronds=7, scale=1.05)

    obj_rock = make_bmesh_obj("Spire_Limestone", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#5e574c", c_mid="#908778", c_top="#b4ab98", moss_amt=0.35, z_scale=3.4)

    objs = [
        obj_rock,
        make_bmesh_obj("Spire_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Spire_Fern", bm_fern, m_fern, smooth=False),
    ]
    export_and_verify_terrain("rock_limestone_spire_crag", objs, mobile_target_tris=3200)


# ===========================================================================
# 2. ROCK_JAGGED_SLATE_RIDGE — Cleaved Dark-Slate Diagonal Hogback Outcrop
# ===========================================================================

def build_rock_jagged_slate_ridge():
    clear_scene()
    rng = random.Random(8102)

    m_rock = make_limestone_vcol_mat("Slate_Ridge", base_hex="#6f6e6b", roughness=0.87)
    m_moss = mat_foliage("Slate_Moss", "#3f582a", roughness=0.92)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()

    # Sweeping sawtooth diagonal hogback slate blades marching across X
    blades = [
        ((-1.10, -0.10, 0.0), 0.62, 0.38, 1.38, (14, -22, 12)),
        ((-0.45, 0.08, 0.0), 0.78, 0.46, 2.28, (16, -20, 8)),
        ((0.28, -0.04, 0.0), 0.72, 0.44, 1.92, (12, -24, 15)),
        ((0.98, 0.14, 0.0), 0.58, 0.38, 1.25, (15, -18, 5)),
        ((-0.12, -0.52, 0.0), 0.66, 0.40, 1.15, (-10, -18, 28)),
    ]
    for pos, rx, ry, h, tilt in blades:
        bm_add_cleaved_spire(bm_rock, pos, rx, ry, h, tilt, rng, n_sides=6)

    for _ in range(7):
        rx = rng.uniform(-1.45, 1.45)
        ry = rng.uniform(-0.85, 0.85)
        bm_add_organic_rock(bm_rock, (rx, ry, 0.12), (rng.uniform(0.18, 0.34), rng.uniform(0.16, 0.28), rng.uniform(0.10, 0.20)), rng, subdiv=1)

    bm_add_moss_cushion(bm_moss, (-0.14, -0.48, 0.85), 0.34, 0.24, 0.09, rng)
    bm_add_moss_cushion(bm_moss, (0.86, 0.18, 0.78), 0.26, 0.22, 0.08, rng)

    obj_rock = make_bmesh_obj("Slate_Ridge", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#444548", c_mid="#6b6c6a", c_top="#969288", c_moss="#455b2f", moss_amt=0.34, z_scale=2.3)

    objs = [
        obj_rock,
        make_bmesh_obj("Slate_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("rock_jagged_slate_ridge", objs, mobile_target_tris=3000)


# ===========================================================================
# 3. ROCK_SNOW_CAPPED_ALPINE_TOR — High-Altitude Tor Crowned w/ White Snow Drifts
# ===========================================================================

def build_rock_snow_capped_alpine_tor():
    clear_scene()
    rng = random.Random(8103)

    m_rock = make_limestone_vcol_mat("SnowTor_Rock", base_hex="#7f7c75", roughness=0.89)
    m_snow = mat_foliage("SnowTor_Snow", "#e2e9f2", roughness=0.84, sheen=0.14)

    bm_rock = bmesh.new()
    bm_snow = bmesh.new()

    # Broad stepped high-alpine granite tor with wide flat snow-catching ledges
    bm_add_strata_slab(bm_rock, (0.0, 0.0, 0.0), 1.48, 1.24, 1.05, seed=831, n_sides=8, n_tiers=3, top_scale=0.86, tilt_deg=(3, -4, 10))
    bm_add_strata_slab(bm_rock, (-0.22, 0.10, 0.96), 1.08, 0.88, 1.05, seed=832, n_sides=7, n_tiers=3, top_scale=0.82, tilt_deg=(-4, 5, -14))
    bm_add_strata_slab(bm_rock, (-0.32, 0.04, 1.92), 0.68, 0.56, 0.82, seed=833, n_sides=6, n_tiers=2, top_scale=0.72, tilt_deg=(6, -6, 20))
    bm_add_strata_slab(bm_rock, (0.78, -0.34, 0.0), 0.78, 0.64, 1.38, seed=834, n_sides=7, n_tiers=3, top_scale=0.80, tilt_deg=(5, 7, -30))

    # Thick sculpted alpine snow pillows draping cleanly over every flat rock terrace!
    bm_add_moss_cushion(bm_snow, (-0.30, 0.04, 2.72), 0.58, 0.48, 0.24, rng)
    bm_add_moss_cushion(bm_snow, (0.14, 0.28, 1.98), 0.64, 0.52, 0.22, rng)
    bm_add_moss_cushion(bm_snow, (0.78, -0.32, 1.36), 0.66, 0.54, 0.22, rng)
    bm_add_moss_cushion(bm_snow, (-0.82, -0.42, 1.04), 0.52, 0.44, 0.18, rng)
    bm_add_moss_cushion(bm_snow, (0.36, 0.76, 1.02), 0.50, 0.38, 0.16, rng)

    obj_rock = make_bmesh_obj("SnowTor_Rock", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#52504c", c_mid="#7c7972", c_top="#9e9a92", moss_amt=0.10, z_scale=2.8)

    objs = [
        obj_rock,
        make_bmesh_obj("SnowTor_Snow", bm_snow, m_snow, smooth=False),
    ]
    export_and_verify_terrain("rock_snow_capped_alpine_tor", objs, mobile_target_tris=3200)


# ===========================================================================
# 4. ROCK_OVERHANGING_LEDGE_SHELTER — Dramatic Overhanging Limestone Rock Shelf
# ===========================================================================

def build_rock_overhanging_ledge_shelter():
    clear_scene()
    rng = random.Random(8104)

    m_rock = make_limestone_vcol_mat("Ledge_Limestone")
    m_moss = mat_foliage("Ledge_Moss", "#435d2b", roughness=0.92)
    m_fern = mat_foliage("Ledge_Fern", "#3a5e27", roughness=0.90)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()
    bm_fern = bmesh.new()

    # Rear supporting stone wall + dramatic cantilevered overhanging roof slab creating a shadowed alcove!
    bm_add_strata_slab(bm_rock, (0.0, 0.48, 0.0), 1.52, 0.68, 1.55, seed=841, n_sides=8, n_tiers=4, top_scale=0.94, tilt_deg=(-6, 2, 4))
    bm_add_strata_slab(bm_rock, (-1.15, 0.04, 0.0), 0.62, 0.68, 1.48, seed=842, n_sides=7, n_tiers=3, top_scale=0.88, tilt_deg=(4, 5, -18))
    bm_add_strata_slab(bm_rock, (1.18, 0.16, 0.0), 0.56, 0.60, 1.24, seed=843, n_sides=7, n_tiers=3, top_scale=0.86, tilt_deg=(-3, -5, 22))
    # Wide overhanging cap ledge jutting forward over -Y!
    bm_add_strata_slab(bm_rock, (-0.04, 0.06, 1.38), 1.72, 1.12, 0.72, seed=844, n_sides=9, n_tiers=3, top_scale=0.88, tilt_deg=(-8, 3, -4))
    bm_add_strata_slab(bm_rock, (0.18, 0.24, 2.02), 1.08, 0.74, 0.52, seed=845, n_sides=8, n_tiers=2, top_scale=0.78, tilt_deg=(-5, -3, 12))

    # Tumbled scree boulders along entrance
    for rx, ry, r in [(-0.85, -0.78, 0.24), (0.95, -0.68, 0.22), (0.15, -0.22, 0.18)]:
        bm_add_organic_rock(bm_rock, (rx, ry, r * 0.55), (r * 1.2, r, r * 0.75), rng, subdiv=1)

    bm_add_moss_cushion(bm_moss, (-0.42, -0.18, 2.08), 0.72, 0.48, 0.14, rng)
    bm_add_moss_cushion(bm_moss, (0.20, 0.26, 2.52), 0.62, 0.44, 0.13, rng)
    bm_add_fern_cluster(bm_fern, (-0.72, -0.72, 0.03), rng, n_fronds=8, scale=1.15)
    bm_add_fern_cluster(bm_fern, (0.86, -0.58, 0.03), rng, n_fronds=7, scale=1.0)

    obj_rock = make_bmesh_obj("Ledge_Limestone", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#575046", c_mid="#8c8373", c_top="#afa592", moss_amt=0.45, z_scale=2.5)

    objs = [
        obj_rock,
        make_bmesh_obj("Ledge_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Ledge_Fern", bm_fern, m_fern, smooth=False),
    ]
    export_and_verify_terrain("rock_overhanging_ledge_shelter", objs, mobile_target_tris=3400)


# ===========================================================================
# 5. ROCK_SPLIT_CLEFT_BOULDER — Massive Frost-Split Twin Boulder Halves
# ===========================================================================

def build_rock_split_cleft_boulder():
    clear_scene()
    rng = random.Random(8105)

    m_rock = make_limestone_vcol_mat("Cleft_Granite", base_hex="#8c867a", roughness=0.88)
    m_moss = mat_foliage("Cleft_Moss", "#46622b", roughness=0.92)
    m_fern = mat_foliage("Cleft_Fern", "#3e6429", roughness=0.90)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()
    bm_fern = bmesh.new()

    # Two massive frost-cleaved halves leaning outward from a dramatic narrow mossy cleft!
    bm_add_strata_slab(bm_rock, (-0.64, -0.06, 0.0), 0.78, 1.06, 2.15, seed=851, n_sides=8, n_tiers=4, top_scale=0.68, tilt_deg=(4, -14, 12))
    bm_add_strata_slab(bm_rock, (0.68, 0.08, 0.0), 0.72, 0.98, 1.88, seed=852, n_sides=8, n_tiers=4, top_scale=0.66, tilt_deg=(-4, 16, -8))
    # Wedged fallen keystone chunk jammed inside the lower cleft + flank stones
    bm_add_organic_rock(bm_rock, (0.02, 0.04, 0.42), (0.36, 0.42, 0.34), rng, subdiv=2)
    bm_add_organic_rock(bm_rock, (-0.12, -0.88, 0.22), (0.42, 0.34, 0.26), rng, subdiv=1)
    bm_add_organic_rock(bm_rock, (0.34, 0.96, 0.18), (0.36, 0.32, 0.22), rng, subdiv=1)

    bm_add_moss_cushion(bm_moss, (-0.72, -0.05, 1.98), 0.44, 0.56, 0.14, rng)
    bm_add_moss_cushion(bm_moss, (0.76, 0.08, 1.72), 0.42, 0.50, 0.13, rng)
    bm_add_moss_cushion(bm_moss, (0.02, 0.06, 0.68), 0.32, 0.34, 0.12, rng)
    bm_add_fern_cluster(bm_fern, (0.02, 0.08, 0.72), rng, n_fronds=8, scale=1.10)
    bm_add_fern_cluster(bm_fern, (0.05, -0.68, 0.03), rng, n_fronds=6, scale=0.95)

    obj_rock = make_bmesh_obj("Cleft_Granite", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#5a564f", c_mid="#898276", c_top="#aba496", moss_amt=0.46, z_scale=2.2)

    objs = [
        obj_rock,
        make_bmesh_obj("Cleft_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Cleft_Fern", bm_fern, m_fern, smooth=False),
    ]
    export_and_verify_terrain("rock_split_cleft_boulder", objs, mobile_target_tris=3200)


if __name__ == "__main__":
    build_rock_limestone_spire_crag()
    build_rock_jagged_slate_ridge()
    build_rock_snow_capped_alpine_tor()
    build_rock_overhanging_ledge_shelter()
    build_rock_split_cleft_boulder()
    print("ROCKS_BATCH1_DONE: 5 dramatic alpine rock variants exported & QA-rendered!")
