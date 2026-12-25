"""
MONTAILLOU: THE SEVEN HEARTHS — Pyrenean Rocks Batch 2: 5 Forest, River, Scree & Quarry Rocks (Blender 5.2.1)

Zero flat base discs, crisp geological variety for forests, river gorges, hillsides, and quarries:
  6. rock_mossy_forest_boulders   — Asymmetric cluster of 4 heavily moss-draped woodland boulders & ferns
  7. rock_river_gorge_slabs       — Water-worn dark blue-grey & warm-ochre stepped wet river gorge slabs
  8. rock_scree_talus_pile        — Low sprawling mountain talus/scree tumble of 16 varied angular stones
  9. rock_flat_stepping_outcrop   — Low broad weathered Pyrenean bedrock shelf w/ grass & heather crevices
 10. rock_silver_vein_quarry_crag — Chisel-cut Roman quarry limestone face w/ glowing silver-crystal seams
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
    rot_deg,
)
from resculpt_waterfalls_rocks import (
    bm_add_strata_slab,
)
from resculpt_organic_trees import (
    mat_foliage,
    bm_add_organic_rock,
    bm_add_moss_cushion,
    bm_add_fern_cluster,
)
from rocks_batch1_alpine import (
    make_limestone_vcol_mat,
    paint_pyrenean_rock,
    bm_add_cleaved_spire,
)


# ===========================================================================
# 6. ROCK_MOSSY_FOREST_BOULDERS — Asymmetric Moss-Draped Woodland Boulders
# ===========================================================================

def build_rock_mossy_forest_boulders():
    clear_scene()
    rng = random.Random(8206)

    m_rock = make_limestone_vcol_mat("MossBld_Rock", base_hex="#7c7970", roughness=0.90)
    m_moss1 = mat_foliage("MossBld_DeepMoss", "#345022", roughness=0.93)
    m_moss2 = mat_foliage("MossBld_BrightMoss", "#50722e", roughness=0.91)
    m_fern = mat_foliage("MossBld_Fern", "#3e642a", roughness=0.90)

    bm_rock = bmesh.new()
    bm_m1 = bmesh.new()
    bm_m2 = bmesh.new()
    bm_fern = bmesh.new()

    boulders = [
        ((-0.42, -0.18, 0.56), (0.86, 0.72, 0.68)),
        ((0.58, 0.24, 0.42), (0.72, 0.62, 0.52)),
        ((-0.14, 0.66, 0.28), (0.56, 0.46, 0.36)),
        ((0.46, -0.62, 0.22), (0.48, 0.42, 0.30)),
        ((-1.05, 0.36, 0.18), (0.38, 0.34, 0.24)),
    ]
    for (bx, by, bz), (rx, ry, rz) in boulders:
        bm_add_organic_rock(bm_rock, (bx, by, bz), (rx, ry, rz), rng, subdiv=2)
        # Lush layered velvety moss carpets hugging top shoulders
        bm_add_moss_cushion(bm_m1, (bx, by, bz + rz * 0.72), rx * 0.84, ry * 0.80, rz * 0.34, rng)
        bm_add_moss_cushion(bm_m2, (bx + rx * 0.14, by - ry * 0.10, bz + rz * 0.82), rx * 0.58, ry * 0.54, rz * 0.24, rng)

    bm_add_fern_cluster(bm_fern, (0.12, -0.22, 0.04), rng, n_fronds=8, scale=1.18)
    bm_add_fern_cluster(bm_fern, (-0.72, 0.52, 0.04), rng, n_fronds=7, scale=1.02)
    bm_add_fern_cluster(bm_fern, (0.88, -0.22, 0.04), rng, n_fronds=6, scale=0.92)

    obj_rock = make_bmesh_obj("MossBld_Rock", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#4d4e47", c_mid="#79776c", c_top="#959082", c_moss="#435d29", moss_amt=0.62, z_scale=1.5)

    objs = [
        obj_rock,
        make_bmesh_obj("MossBld_DeepMoss", bm_m1, m_moss1, smooth=False),
        make_bmesh_obj("MossBld_BrightMoss", bm_m2, m_moss2, smooth=False),
        make_bmesh_obj("MossBld_Fern", bm_fern, m_fern, smooth=False),
    ]
    export_and_verify_terrain("rock_mossy_forest_boulders", objs, mobile_target_tris=3200)


# ===========================================================================
# 7. ROCK_RIVER_GORGE_SLABS — Water-Worn Blue-Grey Stepped River Gorge Slabs
# ===========================================================================

def build_rock_river_gorge_slabs():
    clear_scene()
    rng = random.Random(8207)

    m_rock = make_limestone_vcol_mat("RiverSlab_Stone", base_hex="#686d6e", roughness=0.72)
    m_moss = mat_foliage("RiverSlab_WetMoss", "#2f5328", roughness=0.86)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()

    # Water-smoothed tiered river-gorge stepped limestone slabs + rounded river cobbles
    bm_add_strata_slab(bm_rock, (-0.34, 0.14, 0.0), 1.24, 0.94, 0.68, seed=871, n_sides=10, n_tiers=3, top_scale=0.90, tilt_deg=(4, -6, 14))
    bm_add_strata_slab(bm_rock, (0.58, -0.18, 0.0), 1.06, 0.82, 1.12, seed=872, n_sides=9, n_tiers=3, top_scale=0.86, tilt_deg=(-5, 4, -22))
    bm_add_strata_slab(bm_rock, (0.66, -0.14, 1.06), 0.70, 0.56, 0.58, seed=873, n_sides=8, n_tiers=2, top_scale=0.82, tilt_deg=(-3, 6, 8))
    for _ in range(8):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.75, 1.48)
        bm_add_organic_rock(bm_rock, (math.cos(a) * d, math.sin(a) * d, 0.14), (rng.uniform(0.24, 0.44), rng.uniform(0.20, 0.34), rng.uniform(0.12, 0.22)), rng, subdiv=2)

    bm_add_moss_cushion(bm_moss, (-0.36, 0.18, 0.66), 0.62, 0.48, 0.12, rng)
    bm_add_moss_cushion(bm_moss, (0.64, -0.14, 1.62), 0.44, 0.36, 0.10, rng)

    obj_rock = make_bmesh_obj("RiverSlab_Stone", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#394044", c_mid="#676d6e", c_top="#8f918a", c_moss="#365529", moss_amt=0.42, z_scale=1.7)

    objs = [
        obj_rock,
        make_bmesh_obj("RiverSlab_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("rock_river_gorge_slabs", objs, mobile_target_tris=3200)


# ===========================================================================
# 8. ROCK_SCREE_TALUS_PILE — Low Sprawling Mountain Talus & Tumbled Stones
# ===========================================================================

def build_rock_scree_talus_pile():
    clear_scene()
    rng = random.Random(8208)

    m_rock = make_limestone_vcol_mat("Scree_Stone", base_hex="#92897a", roughness=0.90)
    m_moss = mat_foliage("Scree_Moss", "#4c6330", roughness=0.92)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()

    # Core larger broken limestone blocks surrounded by a natural sprawling talus apron of 16 chunks
    bm_add_strata_slab(bm_rock, (-0.18, 0.08, 0.0), 0.86, 0.68, 0.92, seed=881, n_sides=7, n_tiers=2, top_scale=0.72, tilt_deg=(12, -16, 22))
    bm_add_strata_slab(bm_rock, (0.54, -0.22, 0.0), 0.68, 0.56, 0.66, seed=882, n_sides=7, n_tiers=2, top_scale=0.76, tilt_deg=(-14, 10, -35))
    bm_add_organic_rock(bm_rock, (-0.64, -0.34, 0.24), (0.48, 0.40, 0.32), rng, subdiv=1)

    for si in range(16):
        a = (math.tau * si / 16.0) + rng.uniform(-0.24, 0.24)
        d = rng.uniform(0.45, 1.48)
        rx = rng.uniform(0.16, 0.36)
        ry = rng.uniform(0.14, 0.30)
        rz = rng.uniform(0.10, 0.26)
        bm_add_organic_rock(bm_rock, (math.cos(a) * d, math.sin(a) * d, rz * 0.42), (rx, ry, rz), rng, subdiv=1)

    bm_add_moss_cushion(bm_moss, (-0.22, 0.08, 0.86), 0.42, 0.34, 0.10, rng)
    bm_add_moss_cushion(bm_moss, (0.48, -0.22, 0.60), 0.32, 0.28, 0.09, rng)

    obj_rock = make_bmesh_obj("Scree_Stone", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#635c50", c_mid="#948b7a", c_top="#b2a896", moss_amt=0.32, z_scale=1.2)

    objs = [
        obj_rock,
        make_bmesh_obj("Scree_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("rock_scree_talus_pile", objs, mobile_target_tris=2800)


# ===========================================================================
# 9. ROCK_FLAT_STEPPING_OUTCROP — Low Broad Weathered Pyrenean Bedrock Shelf
# ===========================================================================

def build_rock_flat_stepping_outcrop():
    clear_scene()
    rng = random.Random(8209)

    m_rock = make_limestone_vcol_mat("Bedrock_Stone", base_hex="#99907e", roughness=0.89)
    m_moss = mat_foliage("Bedrock_Moss", "#4b642e", roughness=0.92)
    m_fern = mat_foliage("Bedrock_Heather", "#5c6d36", roughness=0.90)

    bm_rock = bmesh.new()
    bm_moss = bmesh.new()
    bm_fern = bmesh.new()

    # Wide low-profile natural bedrock ledges emerging smoothly out of alpine grass slopes!
    bm_add_strata_slab(bm_rock, (0.0, 0.0, 0.0), 1.56, 1.28, 0.48, seed=891, n_sides=9, n_tiers=2, top_scale=0.90, tilt_deg=(3, -4, 8))
    bm_add_strata_slab(bm_rock, (-0.32, 0.16, 0.42), 1.04, 0.82, 0.42, seed=892, n_sides=8, n_tiers=2, top_scale=0.88, tilt_deg=(2, -3, -15))
    bm_add_strata_slab(bm_rock, (0.68, -0.44, 0.0), 0.72, 0.58, 0.34, seed=893, n_sides=7, n_tiers=2, top_scale=0.86, tilt_deg=(-4, 5, 28))

    bm_add_moss_cushion(bm_moss, (0.48, 0.36, 0.46), 0.52, 0.40, 0.10, rng)
    bm_add_moss_cushion(bm_moss, (-0.42, 0.14, 0.82), 0.54, 0.42, 0.10, rng)
    bm_add_fern_cluster(bm_fern, (0.36, 0.28, 0.48), rng, n_fronds=7, scale=0.95)
    bm_add_fern_cluster(bm_fern, (-0.98, -0.52, 0.03), rng, n_fronds=6, scale=0.88)

    obj_rock = make_bmesh_obj("Bedrock_Stone", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#676053", c_mid="#978d7c", c_top="#b4aa96", moss_amt=0.40, z_scale=1.0)

    objs = [
        obj_rock,
        make_bmesh_obj("Bedrock_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Bedrock_Heather", bm_fern, m_fern, smooth=False),
    ]
    export_and_verify_terrain("rock_flat_stepping_outcrop", objs, mobile_target_tris=2800)


# ===========================================================================
# 10. ROCK_SILVER_VEIN_QUARRY_CRAG — Fractured Roman Quarry Crag w/ Silver Seams
# ===========================================================================

def build_rock_silver_vein_quarry_crag():
    clear_scene()
    rng = random.Random(8210)

    m_rock = make_limestone_vcol_mat("QuarryCrag_Rock", base_hex="#828280", roughness=0.88)
    m_silver = make_pbr_mat(
        "QuarryCrag_SilverSeam", "#c8d4e0",
        metallic=0.88, roughness=0.28, mobile_mat_type=1,
    )
    m_crystal = make_pbr_mat(
        "QuarryCrag_Crystal", "#7ed6f0",
        metallic=0.05, roughness=0.20, emission_hex="#4fc3f7", emission_strength=1.45, mobile_mat_type=3,
    )
    m_moss = mat_foliage("QuarryCrag_Moss", "#465e2d", roughness=0.92)

    bm_rock = bmesh.new()
    bm_silver = bmesh.new()
    bm_crys = bmesh.new()
    bm_moss = bmesh.new()

    # Angular stepped Roman chisel-cut quarry limestone crag
    bm_add_strata_slab(bm_rock, (0.0, 0.14, 0.0), 1.38, 0.96, 1.28, seed=8101, n_sides=8, n_tiers=4, top_scale=0.88, tilt_deg=(-4, 3, 6))
    bm_add_strata_slab(bm_rock, (-0.28, 0.24, 1.18), 0.92, 0.72, 1.12, seed=8102, n_sides=7, n_tiers=3, top_scale=0.82, tilt_deg=(-6, -4, -12))
    bm_add_cleaved_spire(bm_rock, (0.86, -0.18, 0.0), 0.56, 0.48, 1.54, (8, 12, -25), rng, n_sides=6)

    # Glinting metallic Roman silver ore veins embedded in the front rock face
    for vx, vy, vz, vr in [(-0.42, -0.74, 0.72, 0.22), (0.28, -0.68, 1.05, 0.20), (-0.18, -0.44, 1.65, 0.18)]:
        bm_add_organic_rock(bm_silver, (vx, vy, vz), (vr * 1.4, vr * 0.55, vr * 0.65), rng, subdiv=1)

    # Sharp faceted ice-blue mineral crystal shards bursting out of the silver seam!
    crys_specs = [
        ((-0.24, -0.78, 0.56), 0.11, 0.52, (28, -18, 12)),
        ((-0.08, -0.82, 0.52), 0.09, 0.42, (34, 12, -16)),
        ((0.44, -0.64, 0.88), 0.10, 0.46, (26, 22, 24)),
        ((0.56, -0.58, 0.82), 0.08, 0.34, (32, -14, -22)),
    ]
    for pos, r, h, tilt in crys_specs:
        bm_add_cleaved_spire(bm_crys, pos, r, r, h, tilt, rng, n_sides=5)

    bm_add_moss_cushion(bm_moss, (-0.30, 0.26, 2.28), 0.54, 0.42, 0.12, rng)
    bm_add_moss_cushion(bm_moss, (0.64, 0.30, 1.26), 0.42, 0.34, 0.10, rng)

    obj_rock = make_bmesh_obj("QuarryCrag_Rock", bm_rock, m_rock, smooth=False)
    paint_pyrenean_rock(obj_rock, c_bot="#4d4e50", c_mid="#7f807d", c_top="#a4a39c", moss_amt=0.28, z_scale=2.3)

    objs = [
        obj_rock,
        make_bmesh_obj("QuarryCrag_Silver", bm_silver, m_silver, smooth=False),
        make_bmesh_obj("QuarryCrag_Crystal", bm_crys, m_crystal, smooth=False),
        make_bmesh_obj("QuarryCrag_Moss", bm_moss, m_moss, smooth=False),
    ]
    export_and_verify_terrain("rock_silver_vein_quarry_crag", objs, mobile_target_tris=3200)


if __name__ == "__main__":
    build_rock_mossy_forest_boulders()
    build_rock_river_gorge_slabs()
    build_rock_scree_talus_pile()
    build_rock_flat_stepping_outcrop()
    build_rock_silver_vein_quarry_crag()
    print("ROCKS_BATCH2_DONE: 5 forest, river, scree & quarry rock variants exported & QA-rendered!")
