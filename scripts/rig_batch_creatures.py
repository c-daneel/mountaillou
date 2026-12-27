"""
MONTAILLOU: THE SEVEN HEARTHS — Non-Humanoid Creatures, Floating Enemies & Wildlife Rigging Batch
Rebuilds ALL animations for all 6 creature/wildlife models from scratch raw GLBs ->
D:\\Montaillou\\models\\<name>.glb matching Concept Art Plates 8, 9 & 12 1:1,
and renders studio pose tiles + QA contact sheets.

Models:
  1. enemy_dire_wolf.glb     — Pyrenean Dire Wolf (Dual-Stance Quadruped, 8 clips)
  2. enemy_wild_boar.glb     — Tusked Mountain Boar (Dual-Stance Quadruped, 8 clips)
  3. enemy_mountain_bear.glb — Corrupted Cave Bear Miniboss (All-Fours Explore / Rearing Combat, 8 clips)
  4. enemy_stone_gargoyle.glb— Cloister Stone Gargoyle Miniboss (Folded-Wing Stone Perch / Winged Hover, 8 clips)
  5. enemy_river_wraith.glb  — Drowned River Wraith (Low Drift / High Frost Scream, 8 clips)
  6. npc_sheep_flock.glb     — Shepherd's Flock of 3 Pyrenean Sheep (Idle / Flock Trot Walk / Bleat+Lamb Hop Talk, 3 clips)
"""

import math
import os
import re
import sys
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, r"D:\Montaillou\scripts")
import char_rig_core as core

RAW_DIR = r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models"
OUT_DIR = r"D:\Montaillou\models"
TILES_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_tiles"
QA_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_qa"


# ---------------------------------------------------------------------------
# Shared Rigging & Diagnostic Helpers
# ---------------------------------------------------------------------------

def remove_extra_meshes(meshes, patterns):
    """Remove additional base/plinth/puddle/tuft meshes matching regex patterns."""
    regs = [re.compile(p, re.IGNORECASE) for p in patterns]
    kept = []
    removed = 0
    for o in list(meshes):
        if any(r.search(o.name) for r in regs):
            bpy.data.objects.remove(o, do_unlink=True)
            removed += 1
        else:
            kept.append(o)
    return kept, removed


def ground_meshes_by_z(meshes, target_min_z=0.0, ref_meshes=None):
    """Shift all meshes vertically so the minimum Z of ref_meshes (or all meshes) sits at target_min_z."""
    src = ref_meshes if ref_meshes else meshes
    min_z = float("inf")
    max_z = float("-inf")
    for o in src:
        for v in o.data.vertices:
            if v.co.z < min_z:
                min_z = v.co.z
    for o in meshes:
        for v in o.data.vertices:
            if v.co.z > max_z:
                max_z = v.co.z
    if not math.isfinite(min_z):
        return 1.0
    dz = target_min_z - min_z
    for o in meshes:
        for v in o.data.vertices:
            v.co.z += dz
        o.data.update()
    return (max_z + dz) - target_min_z


def create_armature(name: str, bone_defs: list):
    """
    Create an Armature object from bone_defs:
      list of (bone_name, head_vec, tail_vec, parent_name_or_None, use_connect)
    """
    arm_data = bpy.data.armatures.new(f"{name}_ArmData")
    arm_obj = bpy.data.objects.new(f"{name}_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    for bname, head, tail, parent_name, connect in bone_defs:
        b = eb.new(bname)
        b.head = Vector(head)
        t = Vector(tail)
        if (t - b.head).length < 0.02:
            t = b.head + Vector((0, 0, 0.05))
        b.tail = t
        if parent_name:
            b.parent = eb[parent_name]
            b.use_connect = connect

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def init_vertex_groups(meshes, arm_obj, include_root=False):
    """Pre-create identical vertex groups on every mesh so merging is 100% lossless."""
    bnames = [b.name for b in arm_obj.data.bones if include_root or b.name != "Root"]
    bn_to_idx = {bn: i for i, bn in enumerate(bnames)}
    for obj in meshes:
        obj.vertex_groups.clear()
        for bn in bnames:
            obj.vertex_groups.new(name=bn)
    return bnames, bn_to_idx


def set_rigid_weight(obj, bone_name: str):
    vg = obj.vertex_groups.get(bone_name)
    if vg and len(obj.data.vertices) > 0:
        vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")


def set_func_weights(obj, bn_to_idx: dict, weight_fn):
    """Assign normalized per-vertex weights via BMesh using weight_fn(p: Vector) -> dict[bone_name, float]."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    dlay = bm.verts.layers.deform.verify()
    for v in bm.verts:
        dvert = v[dlay]
        dvert.clear()
        wmap = weight_fn(v.co)
        all_items = [(bn, float(w)) for bn, w in wmap.items() if bn in bn_to_idx]
        all_items.sort(key=lambda x: x[1], reverse=True)
        if not all_items:
            continue
        top = all_items[:4]
        tot = sum(max(0.0, w) for _, w in top)
        if tot < 1e-12:
            dvert[bn_to_idx[top[0][0]]] = 1.0
        else:
            norm = [(bn, w / tot) for bn, w in top if w / tot >= 0.015]
            if not norm:
                dvert[bn_to_idx[top[0][0]]] = 1.0
            else:
                ntot = sum(w for _, w in norm)
                for bn, w in norm:
                    dvert[bn_to_idx[bn]] = w / ntot
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if abs(edge1 - edge0) < 1e-7:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def segment_weights(p: Vector, bone_segs: dict, cand_bones: list, sigma: float):
    raw = {}
    for bn in cand_bones:
        a, b = bone_segs[bn]
        d = core._point_seg_dist(p, a, b)
        raw[bn] = math.exp(-((d / sigma) ** 2.1))
    return raw


def get_bone_segs(arm_obj):
    return {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones}


def decimate_if_heavy(obj, max_verts: int, ratio: float):
    if obj.data and len(obj.data.vertices) > max_verts:
        mod = obj.modifiers.new("LeanDec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)


def fit_quadruped_leg_chain(leg_obj, foot_objs):
    """Fit (hip_or_shoulder, mid_joint, paw_or_hoof) directly from a leg mesh + its paw/hoof meshes."""
    mn, mx, c = core.obj_bbox(leg_obj)
    top_pts = [v.co for v in leg_obj.data.vertices if v.co.z >= mx.z - 0.18 * (mx.z - mn.z)]
    if top_pts:
        top = sum(top_pts, Vector((0, 0, 0))) / len(top_pts)
    else:
        top = Vector((c.x, c.y, mx.z - 0.05))
    top.z = mn.z + 0.84 * (mx.z - mn.z)

    if foot_objs:
        fpts = [v.co for o in foot_objs for v in o.data.vertices]
        paw = sum(fpts, Vector((0, 0, 0))) / len(fpts)
        paw.z = max(0.02, min(v.z for v in fpts) + 0.02)
    else:
        paw = Vector((c.x, c.y, mn.z + 0.02))

    mid_z = mn.z + 0.44 * (mx.z - mn.z)
    mid_pts = [v.co for v in leg_obj.data.vertices if abs(v.co.z - mid_z) <= 0.12 * (mx.z - mn.z)]
    if mid_pts:
        mid = sum(mid_pts, Vector((0, 0, 0))) / len(mid_pts)
    else:
        mid = (top + paw) * 0.5
    return top, mid, paw


def build_action_clean(arm_obj, action_name: str, frame_poses: list, **kwargs):
    """
    CRITICAL: Mute all existing NLA tracks before invoking core.build_action so that
    `_measure_deformed_min_z` -> `view_layer.update()` on Frame 0 of a new empty Action
    is NEVER overwritten by previously pushed NLA tracks!
    """
    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = True
    return core.build_action(arm_obj, action_name, frame_poses, **kwargs)


def debug_measure_bones_min_z(arm_obj, merged_meshes, action_name: str, frame: int, bone_names: list):
    """Diagnostic helper: print exact deformed world min Z per bone group at (action_name, frame)."""
    act = bpy.data.actions.get(action_name)
    if not act or not arm_obj.animation_data:
        return
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = True
    arm_obj.animation_data.action = act
    # Force a clean frame transition so Blender 5.2 always re-evaluates!
    bpy.context.scene.frame_set(frame + 1 if frame == 0 else 0)
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()
    parts = []
    for bn in bone_names:
        refs = core._collect_foot_vert_indices(merged_meshes, (bn,))
        if refs:
            mz = core._measure_deformed_min_z(arm_obj, refs, merged_meshes)
            parts.append(f"{bn}={mz:+.3f}m")
    all_mz = core._measure_deformed_min_z(arm_obj, None, merged_meshes)
    parts.append(f"ALL={all_mz:+.3f}m")
    print(f"  [Z-CHECK {action_name}@{frame}] " + ", ".join(parts))
    arm_obj.animation_data.action = None
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = False


def finish_and_qa(
    model_stem: str,
    arm_obj,
    qa_samples: list,
    cam_yaw_deg: float = -26.0,
    cam_elev_deg: float = 11.0,
    dist_mult: float = 1.0,
):
    out_glb = os.path.join(OUT_DIR, f"{model_stem}.glb")
    core.export_animated_glb(out_glb, arm_obj, use_draco=True)
    kb = os.path.getsize(out_glb) / 1024.0
    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks] if arm_obj.animation_data else []
    qa_png = os.path.join(QA_DIR, f"qa_{model_stem}.png")
    core.render_pose_tiles_and_sheet(
        arm_obj,
        out_sheet_png=qa_png,
        tiles_dir=TILES_DIR,
        prefix=model_stem,
        samples=qa_samples,
        title=model_stem,
        tile_res=(420, 480),
        cam_yaw_deg=cam_yaw_deg,
        cam_elev_deg=cam_elev_deg,
        dist_mult=dist_mult,
    )
    print(f"EXPORTED: {out_glb} | {kb:.1f} KB | bones={len(arm_obj.data.bones)} | clips={clips}")
    return {"model": model_stem, "glb": out_glb, "kb": kb, "clips": clips, "qa": qa_png}


# ---------------------------------------------------------------------------
# 1. ENEMY: PYRENEAN DIRE WOLF (Plate 8 Col 1)
# ---------------------------------------------------------------------------

def rig_dire_wolf():
    stem = "enemy_dire_wolf"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, H, removed = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    print(f"[{stem}] removed={removed} base meshes, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}
    fl_top, fl_mid, fl_paw = fit_quadruped_leg_chain(by_name["WolfLeg_FL"], [by_name["WolfLeg_FL_Toes"], by_name["WolfLeg_FL_Claws"]])
    fr_top, fr_mid, fr_paw = fit_quadruped_leg_chain(by_name["WolfLeg_FR"], [by_name["WolfLeg_FR_Toes"], by_name["WolfLeg_FR_Claws"]])
    bl_top, bl_mid, bl_paw = fit_quadruped_leg_chain(by_name["WolfLeg_BL"], [by_name["WolfLeg_BL_Toes"], by_name["WolfLeg_BL_Claws"]])
    br_top, br_mid, br_paw = fit_quadruped_leg_chain(by_name["WolfLeg_BR"], [by_name["WolfLeg_BR_Toes"], by_name["WolfLeg_BR_Claws"]])

    _, _, torso_c = core.obj_bbox(by_name["WolfTorso"])
    _, _, neck_c = core.obj_bbox(by_name["WolfNeck"])
    _, _, head_c = core.obj_bbox(by_name["WolfHeadUpper"])
    _, _, nose_c = core.obj_bbox(by_name["WolfNosePad"])
    jaw_mn, jaw_mx, jaw_c = core.obj_bbox(by_name["WolfLowerJaw"])
    t_mn, t_mx, t_c = core.obj_bbox(by_name["WolfTailCore"])

    pelvis_h = Vector((0.0, 0.25, torso_c.z - 0.03))
    spine_h = Vector((0.0, 0.05, torso_c.z))
    chest_h = Vector((0.0, -0.15, torso_c.z + 0.03))
    neck_h = Vector((0.005, -0.32, neck_c.z))
    head_h = Vector((0.01, -0.47, head_c.z - 0.01))
    head_t = Vector((nose_c.x * 0.5, nose_c.y, nose_c.z))
    jaw_h = Vector((jaw_c.x, jaw_mx.y - 0.02, jaw_mx.z - 0.03))
    jaw_t = Vector((jaw_c.x, jaw_mn.y, jaw_mn.z + 0.02))

    tail_root = Vector((0.0, t_mn.y + 0.02, t_mx.z - 0.04))
    tail_mid = Vector((t_c.x, t_c.y, t_c.z))
    tail_tip = Vector((t_mn.x + 0.02, t_mx.y - 0.02, t_mn.z + 0.02))

    bone_defs = [
        ("Root", (0, 0, 0), (0, 0, 0.12), None, False),
        ("Pelvis", pelvis_h, spine_h, "Root", False),
        ("Spine", spine_h, chest_h, "Pelvis", True),
        ("Chest", chest_h, neck_h, "Spine", True),
        ("Neck", neck_h, head_h, "Chest", True),
        ("Head", head_h, head_t, "Neck", True),
        ("Jaw", jaw_h, jaw_t, "Head", False),
        ("Tail_1", tail_root, tail_mid, "Pelvis", False),
        ("Tail_2", tail_mid, tail_tip, "Tail_1", True),
        ("FrontUpper_L", fl_top, fl_mid, "Chest", False),
        ("FrontLower_L", fl_mid, fl_paw, "FrontUpper_L", True),
        ("FrontUpper_R", fr_top, fr_mid, "Chest", False),
        ("FrontLower_R", fr_mid, fr_paw, "FrontUpper_R", True),
        ("HindUpper_L", bl_top, bl_mid, "Pelvis", False),
        ("HindLower_L", bl_mid, bl_paw, "HindUpper_L", True),
        ("HindUpper_R", br_top, br_mid, "Pelvis", False),
        ("HindLower_R", br_mid, br_paw, "HindUpper_R", True),
    ]
    arm_obj = create_armature("DireWolf", bone_defs)
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj)
    bsegs = get_bone_segs(arm_obj)

    head_rigid = {
        "WolfHeadUpper", "WolfMouthCavity", "WolfNosePad", "WolfEar_L", "WolfEar_R",
        "WolfEyeGlow_L", "WolfEyeGlow_R", "WolfEyeRim_L", "WolfEyeRim_R",
    }

    for obj in meshes:
        nm = obj.name
        if nm in head_rigid:
            set_rigid_weight(obj, "Head")
        elif nm in ("WolfLowerJaw", "WolfTongue"):
            set_rigid_weight(obj, "Jaw")
        elif nm == "WolfFangs":
            set_func_weights(obj, bn_to_idx, lambda p: {"Jaw": 1.0} if p.z < 0.555 else {"Head": 1.0})
        elif nm in ("WolfLeg_FL_Toes", "WolfLeg_FL_Claws"):
            set_rigid_weight(obj, "FrontLower_L")
        elif nm in ("WolfLeg_FR_Toes", "WolfLeg_FR_Claws"):
            set_rigid_weight(obj, "FrontLower_R")
        elif nm in ("WolfLeg_BL_Toes", "WolfLeg_BL_Claws"):
            set_rigid_weight(obj, "HindLower_L")
        elif nm in ("WolfLeg_BR_Toes", "WolfLeg_BR_Claws"):
            set_rigid_weight(obj, "HindLower_R")
        elif nm in ("WolfLeg_FL", "WolfLeg_FR", "WolfLeg_BL", "WolfLeg_BR"):
            is_f = "_F" in nm
            sfx = "_L" if nm.endswith("L") else "_R"
            up_b = ("FrontUpper" if is_f else "HindUpper") + sfx
            lo_b = ("FrontLower" if is_f else "HindLower") + sfx
            par_b = "Chest" if is_f else "Pelvis"
            top_z = bsegs[up_b][0].z
            mid_z = bsegs[up_b][1].z
            def _leg_w(p, up_b=up_b, lo_b=lo_b, par_b=par_b, top_z=top_z, mid_z=mid_z):
                t_lo = 1.0 - smoothstep(mid_z - 0.055, mid_z + 0.055, p.z)
                t_par = smoothstep(top_z - 0.02, top_z + 0.09, p.z) * 0.45
                return {lo_b: t_lo, up_b: max(0.0, 1.0 - t_lo - t_par), par_b: t_par}
            set_func_weights(obj, bn_to_idx, _leg_w)
        elif nm in ("WolfTailCore", "WolfTailUndersideSilver"):
            y0, y1, y2 = tail_root.y, tail_mid.y, tail_tip.y
            def _tail_w(p, y0=y0, y1=y1, y2=y2):
                w_p = 1.0 - smoothstep(y0 - 0.02, y0 + 0.08, p.y)
                w_t2 = smoothstep(y1 - 0.06, y1 + 0.08, p.y)
                w_t1 = max(0.0, 1.0 - w_p - w_t2)
                return {"Pelvis": w_p, "Tail_1": w_t1, "Tail_2": w_t2}
            set_func_weights(obj, bn_to_idx, _tail_w)
        elif nm == "WolfNeck":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "Neck", "Head"], 0.11))
        elif nm in ("WolfManeInnerMid", "WolfManeOuter"):
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Spine", "Chest", "Neck"], 0.13))
        else:
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest"], 0.14))

    merged = core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "DireWolf")
    paw_bones = ("FrontLower_L", "FrontLower_R", "HindLower_L", "HindLower_R")

    def _act(name, frames):
        build_action_clean(
            arm_obj, name, frames, fps=24,
            loc_bones=("Root", "Pelvis"),
            ground_meshes=merged,
            foot_bone_names=paw_bones,
            ground_bone="Pelvis",
        )

    # --- EXPLORE BASE: Wild Prowl (calm upright quadruped, ALL 4 PAWS flat on z=0.00, calm mouth, low hanging tail!) ---
    explore_base = {
        "_GROUND": 0.0,
        "Pelvis": (-5, 0, 0),   # slight back pitch levels front & rear paws cleanly onto z=0.00!
        "Spine": (4, 0, 0),
        "Chest": (2, 0, 0),
        "Neck": (10, 0, 0),
        "Head": (8, 0, 0),
        "Jaw": (-16, 0, 0),     # calm closed jaw in overworld prowl!
        ("DIR", "Tail_1"): (0.04, 0.68, -0.73),
        ("DIR", "Tail_2"): (0.04, 0.56, -0.83),
        # Natural level quadruped leg stance (all 4 paws at exact same z=0.00!)
        ("DIR", "FrontUpper_L"): (0.06, 0.16, -0.98),
        ("DIR", "FrontLower_L"): (0.04, -0.22, -0.97),
        ("DIR", "FrontUpper_R"): (-0.06, 0.04, -0.99),
        ("DIR", "FrontLower_R"): (-0.04, -0.06, -0.99),
        ("DIR", "HindUpper_L"): (0.05, 0.06, -0.99),
        ("DIR", "HindLower_L"): (0.04, -0.02, -0.99),
        ("DIR", "HindUpper_R"): (-0.05, 0.04, -0.99),
        ("DIR", "HindLower_R"): (-0.04, 0.00, -1.00),
    }

    # --- COMBAT BASE: Pack Stalker (LOW coiled predatory crouch — ALL 4 PAWS planted solidly on z=0.00, tail bristled straight back, snarling!) ---
    combat_base = {
        "_GROUND": 0.0,
        "Pelvis": (-10, 0, 0),  # keeps hips LOW so hind paws stay planted flat on z=0.00!
        "Spine": (14, 0, 0),
        "Chest": (10, 0, 0),
        "Neck": (10, 0, 0),
        "Head": (-22, 0, 0),
        "Jaw": (18, 0, 0),      # snarling wide fangs!
        ("DIR", "Tail_1"): (0.0, 0.98, 0.20),
        ("DIR", "Tail_2"): (0.0, 0.99, 0.14),
        # Deeply crouched front legs dropping shoulders close to floor!
        ("DIR", "FrontUpper_L"): (0.18, 0.68, -0.71),
        ("DIR", "FrontLower_L"): (0.10, -0.58, -0.81),
        ("DIR", "FrontUpper_R"): (-0.18, 0.60, -0.78),
        ("DIR", "FrontLower_R"): (-0.10, -0.50, -0.86),
        # Coiled crouched hind legs matching the EXACT same floor plane (z = 0.00m)!
        ("DIR", "HindUpper_L"): (0.12, -0.46, -0.88),
        ("DIR", "HindLower_L"): (0.08, 0.56, -0.82),
        ("DIR", "HindUpper_R"): (-0.12, -0.44, -0.89),
        ("DIR", "HindLower_R"): (-0.08, 0.54, -0.84),
    }

    # 1. ExploreIdle (64 frames — Wild Prowl, calm sniffing & mountain air look-around)
    exp_a = core.compose_poses(explore_base, {})
    exp_b = core.compose_poses(explore_base, {
        "Spine": (-1.5, 1.0, 1.5),
        "Chest": (-2.0, 1.0, 2.0),
        "Neck": (5.0, 0.0, 6.0),
        "Head": (5.0, 2.0, 8.0),
        "Tail_1": (2.0, 0.0, 8.0),
        "Tail_2": (3.0, 0.0, 10.0),
    })
    exp_c = core.compose_poses(explore_base, {
        "Spine": (1.5, -1.0, -1.5),
        "Chest": (1.5, -1.0, -2.0),
        "Neck": (-4.0, 0.0, -7.0),
        "Head": (-5.0, -2.0, -8.0),
        "Tail_1": (-2.0, 0.0, -8.0),
        "Tail_2": (-3.0, 0.0, -10.0),
    })
    _act("ExploreIdle", [(0, exp_a), (16, exp_b), (32, exp_a), (48, exp_c), (64, exp_a)])

    # 2. ExploreWalk (20 frames — smooth relaxed quadruped trot)
    _act("ExploreWalk", [
        (0, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, 2, -4), "Spine": (-2, -2, 4), "Chest": (2, -1, 4),
            "Neck": (-3, 0, -4), "Head": (-2, 0, -2),
            "Tail_1": (4, 0, 8), "Tail_2": (6, 0, 10),
            "FrontUpper_L": (-26, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (24, 0, 0),  "FrontLower_R": (22, 0, 0),
            "HindUpper_R": (-24, 0, 0),  "HindLower_R": (8, 0, 0),
            "HindUpper_L": (22, 0, 0),   "HindLower_L": (20, 0, 0),
        })),
        (5, core.compose_poses(explore_base, {
            "_GROUND": 0.015,
            "Pelvis": (-2, 0, 0), "Spine": (2, 0, 0), "Chest": (-2, 0, 0),
            "FrontUpper_L": (-4, 0, 0),  "FrontLower_L": (6, 0, 0),
            "FrontUpper_R": (-10, 0, 0), "FrontLower_R": (42, 0, 0),
            "HindUpper_R": (-4, 0, 0),   "HindLower_R": (6, 0, 0),
            "HindUpper_L": (-10, 0, 0),  "HindLower_L": (38, 0, 0),
        })),
        (10, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, -2, 4), "Spine": (-2, 2, -4), "Chest": (2, 1, -4),
            "Neck": (-3, 0, 4), "Head": (-2, 0, 2),
            "Tail_1": (4, 0, -8), "Tail_2": (6, 0, -10),
            "FrontUpper_L": (24, 0, 0),  "FrontLower_L": (22, 0, 0),
            "FrontUpper_R": (-26, 0, 0), "FrontLower_R": (10, 0, 0),
            "HindUpper_R": (22, 0, 0),   "HindLower_R": (20, 0, 0),
            "HindUpper_L": (-24, 0, 0),  "HindLower_L": (8, 0, 0),
        })),
        (15, core.compose_poses(explore_base, {
            "_GROUND": 0.015,
            "Pelvis": (-2, 0, 0), "Spine": (2, 0, 0), "Chest": (-2, 0, 0),
            "FrontUpper_L": (-10, 0, 0), "FrontLower_L": (42, 0, 0),
            "FrontUpper_R": (-4, 0, 0),  "FrontLower_R": (6, 0, 0),
            "HindUpper_R": (-10, 0, 0),  "HindLower_R": (38, 0, 0),
            "HindUpper_L": (-4, 0, 0),   "HindLower_L": (6, 0, 0),
        })),
        (20, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, 2, -4), "Spine": (-2, -2, 4), "Chest": (2, -1, 4),
            "Neck": (-3, 0, -4), "Head": (-2, 0, -2),
            "Tail_1": (4, 0, 8), "Tail_2": (6, 0, 10),
            "FrontUpper_L": (-26, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (24, 0, 0),  "FrontLower_R": (22, 0, 0),
            "HindUpper_R": (-24, 0, 0),  "HindLower_R": (8, 0, 0),
            "HindUpper_L": (22, 0, 0),   "HindLower_L": (20, 0, 0),
        })),
    ])

    # 3. CombatIdle (44 frames — Pack Stalker coiled tense predatory crouch!)
    cb_a = core.compose_poses(combat_base, {})
    cb_b = core.compose_poses(combat_base, {
        "Pelvis": (2.0, 1.5, 2.0),
        "Chest": (-2.0, -1.5, -2.0),
        "Neck": (3.0, 0.0, 3.0),
        "Head": (-4.0, 2.0, -3.0),
        "Jaw": (5.0, 0.0, 0.0),
        "Tail_1": (3.0, 0.0, 5.0),
        "Tail_2": (4.0, 0.0, 6.0),
    })
    cb_c = core.compose_poses(combat_base, {
        "Pelvis": (-2.0, -1.5, -2.0),
        "Chest": (2.0, 1.5, 2.0),
        "Neck": (-2.0, 0.0, -3.0),
        "Head": (2.0, -2.0, 3.0),
        "Tail_1": (-2.0, 0.0, -5.0),
        "Tail_2": (-3.0, 0.0, -6.0),
    })
    _act("CombatIdle", [(0, cb_a), (11, cb_b), (22, cb_a), (33, cb_c), (44, cb_a)])

    # 4. CombatWalk (16 frames — low urgent predatory stalking stride!)
    _act("CombatWalk", [
        (0, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, 3, -6), "Spine": (-2, -3, 6), "Chest": (2, -2, 6),
            "Neck": (-4, 0, -4), "Head": (-2, 0, -4),
            "FrontUpper_L": (-30, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (26, 0, 0),  "FrontLower_R": (16, 0, 0),
            "HindUpper_R": (-28, 0, 0),  "HindLower_R": (6, 0, 0),
            "HindUpper_L": (24, 0, 0),   "HindLower_L": (16, 0, 0),
        })),
        (4, core.compose_poses(combat_base, {
            "_GROUND": 0.012,
            "FrontUpper_L": (-4, 0, 0),  "FrontLower_L": (6, 0, 0),
            "FrontUpper_R": (-14, 0, 0), "FrontLower_R": (36, 0, 0),
            "HindUpper_R": (-4, 0, 0),   "HindLower_R": (6, 0, 0),
            "HindUpper_L": (-14, 0, 0),  "HindLower_L": (34, 0, 0),
        })),
        (8, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, -3, 6), "Spine": (-2, 3, -6), "Chest": (2, 2, -6),
            "Neck": (-4, 0, 4), "Head": (-2, 0, 4),
            "FrontUpper_L": (26, 0, 0),  "FrontLower_L": (16, 0, 0),
            "FrontUpper_R": (-30, 0, 0), "FrontLower_R": (10, 0, 0),
            "HindUpper_R": (24, 0, 0),   "HindLower_R": (16, 0, 0),
            "HindUpper_L": (-28, 0, 0),  "HindLower_L": (6, 0, 0),
        })),
        (12, core.compose_poses(combat_base, {
            "_GROUND": 0.012,
            "FrontUpper_L": (-14, 0, 0), "FrontLower_L": (36, 0, 0),
            "FrontUpper_R": (-4, 0, 0),  "FrontLower_R": (6, 0, 0),
            "HindUpper_R": (-14, 0, 0),  "HindLower_R": (34, 0, 0),
            "HindUpper_L": (-4, 0, 0),   "HindLower_L": (6, 0, 0),
        })),
        (16, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, 3, -6), "Spine": (-2, -3, 6), "Chest": (2, -2, 6),
            "Neck": (-4, 0, -4), "Head": (-2, 0, -4),
            "FrontUpper_L": (-30, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (26, 0, 0),  "FrontLower_R": (16, 0, 0),
            "HindUpper_R": (-28, 0, 0),  "HindLower_R": (6, 0, 0),
            "HindUpper_L": (24, 0, 0),   "HindLower_L": (16, 0, 0),
        })),
    ])

    # 5. Attack (20 frames — LUNGE BITE! Explosive forward mid-air leap off hind paws at frame 10!)
    _act("Attack", [
        (0, combat_base),
        (5, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.14, 0.0), "_GROUND": 0.0,
            "Pelvis": (4, 0, 0), "Spine": (4, 0, 0), "Chest": (-4, 0, 0),
            "Neck": (6, 0, 0), "Head": (-8, 0, 0), "Jaw": (8, 0, 0),
        })),
        (10, {
            ("LOC", "Pelvis"): (0.0, -0.22, 0.10),
            "_GROUND": 0.09,
            "Pelvis": (-14, 0, 4),
            "Spine": (8, 0, -4),
            "Chest": (10, 0, -4),
            "Neck": (10, 0, 4),
            "Head": (-14, 6, 6),
            "Jaw": (26, 0, 0),
            ("DIR", "Tail_1"): (0.0, 0.90, 0.44),
            ("DIR", "Tail_2"): (0.0, 0.84, 0.54),
            ("DIR", "FrontUpper_L"): (0.14, -0.84, -0.52),
            ("DIR", "FrontLower_L"): (0.10, -0.92, -0.38),
            ("DIR", "FrontUpper_R"): (-0.14, -0.72, -0.68),
            ("DIR", "FrontLower_R"): (-0.10, -0.84, -0.53),
            ("DIR", "HindUpper_L"): (0.08, 0.72, -0.69),
            ("DIR", "HindLower_L"): (0.06, 0.84, -0.54),
            ("DIR", "HindUpper_R"): (-0.08, 0.66, -0.75),
            ("DIR", "HindLower_R"): (-0.06, 0.78, -0.62),
        }),
        (15, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, -0.08, 0.0), "_GROUND": 0.0,
            "Pelvis": (6, 0, -4), "Chest": (4, 0, 4),
            "Head": (8, -6, -8), "Jaw": (-4, 0, 0),
        })),
        (20, combat_base),
    ])

    # 6. Cast (24 frames — Pack Howl skyward!)
    _act("Cast", [
        (0, combat_base),
        (7, {
            "_GROUND": 0.0,
            "Pelvis": (-12, 0, 0), "Spine": (-6, 0, 0), "Chest": (-10, 0, 0),
            "Neck": (-28, 0, 0), "Head": (-30, 0, 0), "Jaw": (20, 0, 0),
            ("DIR", "Tail_1"): (0.0, 0.78, -0.62),
            ("DIR", "Tail_2"): (0.0, 0.70, -0.71),
            ("DIR", "FrontUpper_L"): (0.08, -0.18, -0.98), "FrontLower_L": (6, 0, 0),
            ("DIR", "FrontUpper_R"): (-0.08, -0.18, -0.98), "FrontLower_R": (6, 0, 0),
            ("DIR", "HindUpper_L"): (0.08, -0.28, -0.95), "HindLower_L": (24, 0, 0),
            ("DIR", "HindUpper_R"): (-0.08, -0.28, -0.95), "HindLower_R": (24, 0, 0),
        }),
        (16, {
            "_GROUND": 0.0,
            "Pelvis": (-14, 0, 0), "Spine": (-8, 0, 0), "Chest": (-12, 0, 0),
            "Neck": (-32, 0, 4), "Head": (-34, 0, 4), "Jaw": (24, 0, 0),
            ("DIR", "Tail_1"): (0.0, 0.78, -0.62),
            ("DIR", "Tail_2"): (0.0, 0.70, -0.71),
            ("DIR", "FrontUpper_L"): (0.08, -0.20, -0.98), "FrontLower_L": (8, 0, 0),
            ("DIR", "FrontUpper_R"): (-0.08, -0.20, -0.98), "FrontLower_R": (8, 0, 0),
            ("DIR", "HindUpper_L"): (0.08, -0.30, -0.95), "HindLower_L": (26, 0, 0),
            ("DIR", "HindUpper_R"): (-0.08, -0.30, -0.95), "HindLower_R": (26, 0, 0),
        }),
        (24, combat_base),
    ])

    # 7. Hit (12 frames — recoil from combat_base)
    _act("Hit", [
        (0, combat_base),
        (3, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.12, 0.0), "_GROUND": 0.0,
            "Pelvis": (-10, 8, -8), "Spine": (-10, 8, -8), "Chest": (-12, 8, -10),
            "Neck": (-14, -8, 12), "Head": (-14, -10, 14), "Jaw": (12, 0, 0),
        })),
        (7, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.05, 0.0), "_GROUND": 0.0,
            "Chest": (-5, 3, -4), "Head": (-6, -4, 6),
        })),
        (12, combat_base),
    ])

    # 8. Death (24 frames — collapse onto side cleanly on z=0)
    _act("Death", [
        (0, combat_base),
        (6, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.08, 0.0), "_GROUND": 0.0,
            "Pelvis": (-10, 18, -6), "Spine": (-8, 8, 0), "Chest": (-10, 10, 0),
            "Neck": (-12, -8, 10), "Head": (12, -10, 14),
        })),
        (14, {
            ("LOC", "Pelvis"): (0.04, 0.12, -0.26),
            "Pelvis": (4, 62, -6), "Spine": (6, 8, 0), "Chest": (8, 8, 0),
            "Neck": (14, 10, -8), "Head": (18, 12, -10), "Jaw": (14, 0, 0),
            "Tail_1": (-8, 12, 10), "Tail_2": (-6, 10, 14),
            "FrontUpper_L": (-12, 14, 0), "FrontLower_L": (24, 0, 0),
            "FrontUpper_R": (18, -14, 0), "FrontLower_R": (18, 0, 0),
            "HindUpper_L": (-10, 14, 0),  "HindLower_L": (22, 0, 0),
            "HindUpper_R": (16, -12, 0),  "HindLower_R": (18, 0, 0),
        }),
        (24, {
            ("LOC", "Pelvis"): (0.06, 0.14, -0.32),
            "Pelvis": (2, 82, -6), "Spine": (4, 4, 0), "Chest": (4, 4, 0),
            "Neck": (10, 8, -10), "Head": (14, 8, -12), "Jaw": (12, 0, 0),
            "Tail_1": (-6, 8, 14), "Tail_2": (-4, 6, 16),
            "FrontUpper_L": (-18, 10, 0), "FrontLower_L": (16, 0, 0),
            "FrontUpper_R": (22, -8, 0),  "FrontLower_R": (14, 0, 0),
            "HindUpper_L": (-14, 10, 0),  "HindLower_L": (16, 0, 0),
            "HindUpper_R": (20, -8, 0),   "HindLower_R": (14, 0, 0),
        }),
    ])

    debug_measure_bones_min_z(arm_obj, merged, "ExploreIdle", 16, list(paw_bones))
    debug_measure_bones_min_z(arm_obj, merged, "CombatIdle", 11, list(paw_bones))
    debug_measure_bones_min_z(arm_obj, merged, "CombatWalk", 0, list(paw_bones))

    # Note: Hit placed between ExploreWalk@0 and CombatWalk@0 so Blender 5.2 ALWAYS changes frame cleanly!
    qa = [
        ("ExploreIdle", 16, "explore_idle"),
        ("CombatIdle", 11, "combat_idle"),
        ("Attack", 10, "signature"),
        ("ExploreWalk", 0, "explore_walk"),
        ("Hit", 3, "hit"),
        ("CombatWalk", 0, "combat_walk"),
        ("Death", 24, "death"),
    ]
    return finish_and_qa(stem, arm_obj, qa, cam_yaw_deg=-42.0, cam_elev_deg=11.0, dist_mult=0.80)


# ---------------------------------------------------------------------------
# 2. ENEMY: TUSKED MOUNTAIN BOAR (Plate 8 Col 2)
# ---------------------------------------------------------------------------

def rig_wild_boar():
    stem = "enemy_wild_boar"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, H, removed = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    print(f"[{stem}] removed={removed} base meshes, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}
    fl_top, fl_mid, fl_paw = fit_quadruped_leg_chain(by_name["BoarLeg_FL"], [by_name["BoarLeg_FL_Hoof"]])
    fr_top, fr_mid, fr_paw = fit_quadruped_leg_chain(by_name["BoarLeg_FR"], [by_name["BoarLeg_FR_Hoof"]])
    bl_top, bl_mid, bl_paw = fit_quadruped_leg_chain(by_name["BoarLeg_BL"], [by_name["BoarLeg_BL_Hoof"]])
    br_top, br_mid, br_paw = fit_quadruped_leg_chain(by_name["BoarLeg_BR"], [by_name["BoarLeg_BR_Hoof"]])

    _, _, body_c = core.obj_bbox(by_name["BoarBody"])
    _, _, snout_c = core.obj_bbox(by_name["BoarSnoutDisc"])
    t_mn, t_mx, t_c = core.obj_bbox(by_name["BoarTail"])
    tt_mn, tt_mx, tt_c = core.obj_bbox(by_name["BoarTailTuft"])

    pelvis_h = Vector((0.0, 0.25, body_c.z - 0.03))
    spine_h = Vector((0.0, 0.08, body_c.z))
    chest_h = Vector((0.0, -0.08, body_c.z + 0.01))
    neck_h = Vector((0.0, -0.17, body_c.z - 0.03))
    head_h = Vector((0.01, -0.23, body_c.z - 0.06))
    head_t = Vector((snout_c.x, snout_c.y, snout_c.z))

    tail_root = Vector((0.0, t_mn.y, t_mx.z - 0.02))
    tail_mid = Vector((t_c.x, t_mx.y, t_mn.z + 0.02))
    tail_tip = Vector((tt_c.x, tt_mx.y, tt_mn.z + 0.01))

    bone_defs = [
        ("Root", (0, 0, 0), (0, 0, 0.12), None, False),
        ("Pelvis", pelvis_h, spine_h, "Root", False),
        ("Spine", spine_h, chest_h, "Pelvis", True),
        ("Chest", chest_h, neck_h, "Spine", True),
        ("Neck", neck_h, head_h, "Chest", True),
        ("Head", head_h, head_t, "Neck", True),
        ("Tail_1", tail_root, tail_mid, "Pelvis", False),
        ("Tail_2", tail_mid, tail_tip, "Tail_1", True),
        ("FrontUpper_L", fl_top, fl_mid, "Chest", False),
        ("FrontLower_L", fl_mid, fl_paw, "FrontUpper_L", True),
        ("FrontUpper_R", fr_top, fr_mid, "Chest", False),
        ("FrontLower_R", fr_mid, fr_paw, "FrontUpper_R", True),
        ("HindUpper_L", bl_top, bl_mid, "Pelvis", False),
        ("HindLower_L", bl_mid, bl_paw, "HindUpper_L", True),
        ("HindUpper_R", br_top, br_mid, "Pelvis", False),
        ("HindLower_R", br_mid, br_paw, "HindUpper_R", True),
    ]
    arm_obj = create_armature("WildBoar", bone_defs)
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj)
    bsegs = get_bone_segs(arm_obj)

    head_rigid = {
        "BoarSnoutDisc", "BoarNostril_L", "BoarNostril_R", "BoarLowerJaw",
        "BoarTusks", "BoarTuskRoots", "BoarEyeGlow_L", "BoarEyeGlow_R",
        "BoarEyeSocket_L", "BoarEyeSocket_R", "BoarBrow_L", "BoarBrow_R",
        "BoarEar_L", "BoarEar_R", "BoarEarTuft_L", "BoarEarTuft_R",
    }

    for obj in meshes:
        nm = obj.name
        if nm in head_rigid:
            set_rigid_weight(obj, "Head")
        elif nm == "BoarLeg_FL_Hoof":
            set_rigid_weight(obj, "FrontLower_L")
        elif nm == "BoarLeg_FR_Hoof":
            set_rigid_weight(obj, "FrontLower_R")
        elif nm == "BoarLeg_BL_Hoof":
            set_rigid_weight(obj, "HindLower_L")
        elif nm == "BoarLeg_BR_Hoof":
            set_rigid_weight(obj, "HindLower_R")
        elif nm in ("BoarLeg_FL", "BoarLeg_FR", "BoarLeg_BL", "BoarLeg_BR"):
            is_f = "_F" in nm
            sfx = "_L" if nm.endswith("L") else "_R"
            up_b = ("FrontUpper" if is_f else "HindUpper") + sfx
            lo_b = ("FrontLower" if is_f else "HindLower") + sfx
            par_b = "Chest" if is_f else "Pelvis"
            top_z = bsegs[up_b][0].z
            mid_z = bsegs[up_b][1].z
            def _leg_w(p, up_b=up_b, lo_b=lo_b, par_b=par_b, top_z=top_z, mid_z=mid_z):
                t_lo = 1.0 - smoothstep(mid_z - 0.05, mid_z + 0.05, p.z)
                t_par = smoothstep(top_z - 0.02, top_z + 0.08, p.z) * 0.45
                return {lo_b: t_lo, up_b: max(0.0, 1.0 - t_lo - t_par), par_b: t_par}
            set_func_weights(obj, bn_to_idx, _leg_w)
        elif nm == "BoarTail":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Tail_1", "Tail_2"], 0.07))
        elif nm == "BoarTailTuft":
            set_rigid_weight(obj, "Tail_2")
        else:
            def _boar_body_w(p):
                y = p.y
                w_head = 1.0 - smoothstep(-0.24, -0.17, y)
                w_neck = smoothstep(-0.24, -0.17, y) * (1.0 - smoothstep(-0.17, -0.09, y))
                w_chest = smoothstep(-0.17, -0.09, y) * (1.0 - smoothstep(-0.07, 0.05, y))
                w_spine = smoothstep(-0.07, 0.05, y) * (1.0 - smoothstep(0.07, 0.20, y))
                w_pelvis = smoothstep(0.07, 0.20, y)
                return {"Pelvis": w_pelvis, "Spine": w_spine, "Chest": w_chest, "Neck": w_neck, "Head": w_head}
            set_func_weights(obj, bn_to_idx, _boar_body_w)

    merged = core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "WildBoar")
    hoof_bones = ("FrontLower_L", "FrontLower_R", "HindLower_L", "HindLower_R")

    def _act(name, frames):
        build_action_clean(
            arm_obj, name, frames, fps=24,
            loc_bones=("Root", "Pelvis"),
            ground_meshes=merged,
            foot_bone_names=hoof_bones,
            ground_bone="Pelvis",
        )

    # --- EXPLORE BASE: Foraging (ALL 4 HOOVES planted flat on z=0.00, snout dipped low rooting dirt, tail relaxed!) ---
    explore_base = {
        "_GROUND": 0.0,
        "Pelvis": (-6, 0, 0),   # balances front & rear hooves onto exact z = 0.00m!
        "Spine": (8, 0, 0),
        "Chest": (10, 0, 0),
        "Neck": (14, 0, 0),
        "Head": (18, 0, 0),
        ("DIR", "Tail_1"): (0.0, 0.42, -0.91),
        ("DIR", "Tail_2"): (0.0, 0.28, -0.96),
        ("DIR", "FrontUpper_L"): (0.06, 0.16, -0.98),
        ("DIR", "FrontLower_L"): (0.04, -0.18, -0.98),
        ("DIR", "FrontUpper_R"): (-0.06, 0.06, -0.99),
        ("DIR", "FrontLower_R"): (-0.04, -0.06, -0.99),
        ("DIR", "HindUpper_L"): (0.05, 0.04, -0.99),
        ("DIR", "HindLower_L"): (0.04, 0.00, -1.00),
        ("DIR", "HindUpper_R"): (-0.05, 0.02, -0.99),
        ("DIR", "HindLower_R"): (-0.04, 0.00, -1.00),
    }

    # --- COMBAT BASE: Charge Ready (squared hunched battle stance, FL/BL/BR flat on z=0.00, ivory tusks aimed forward, tail perked UP!) ---
    combat_base = {
        "_GROUND": 0.0,
        "Pelvis": (-6, 0, 0),
        "Spine": (12, 0, 0),
        "Chest": (10, 0, 0),
        "Neck": (4, 0, 0),
        "Head": (-14, 0, 0),    # presents ivory tusks straight ahead aggressively!
        ("DIR", "Tail_1"): (0.0, 0.65, 0.76),
        ("DIR", "Tail_2"): (0.0, 0.42, 0.91),
        # Crouched front & hind legs keeping ALL supporting hooves planted firmly on z=0.00!
        ("DIR", "FrontUpper_L"): (0.14, 0.46, -0.88),
        ("DIR", "FrontLower_L"): (0.08, -0.44, -0.89),
        ("DIR", "FrontUpper_R"): (-0.14, 0.36, -0.92),
        ("DIR", "FrontLower_R"): (-0.08, -0.34, -0.94),
        ("DIR", "HindUpper_L"): (0.10, -0.30, -0.95),
        ("DIR", "HindLower_L"): (0.06, 0.34, -0.94),
        ("DIR", "HindUpper_R"): (-0.10, -0.32, -0.94),
        ("DIR", "HindLower_R"): (-0.06, 0.32, -0.95),
    }

    # 1. ExploreIdle (64 frames — Foraging rooting & sniffing dirt!)
    exp_a = core.compose_poses(explore_base, {})
    exp_b = core.compose_poses(explore_base, {
        "Chest": (3, 1, 0),
        "Neck": (5, 0, 6),
        "Head": (6, 2, 8),
        "Tail_1": (4, 0, 10), "Tail_2": (6, 0, 14),
    })
    exp_c = core.compose_poses(explore_base, {
        "Chest": (-2, -1, 0),
        "Neck": (-5, 0, -6),
        "Head": (-6, -2, -8),
        "Tail_1": (-3, 0, -10), "Tail_2": (-4, 0, -14),
    })
    _act("ExploreIdle", [(0, exp_a), (16, exp_b), (32, exp_a), (48, exp_c), (64, exp_a)])

    # 2. ExploreWalk (20 frames — steady heavy quadruped trot)
    _act("ExploreWalk", [
        (0, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, 2, -4), "Spine": (-2, -2, 4), "Chest": (2, -2, 4),
            "Neck": (-8, 0, -4), "Head": (-10, 0, -2),
            "FrontUpper_L": (-26, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (24, 0, 0),  "FrontLower_R": (22, 0, 0),
            "HindUpper_R": (-22, 0, 0),  "HindLower_R": (8, 0, 0),
            "HindUpper_L": (22, 0, 0),   "HindLower_L": (20, 0, 0),
        })),
        (5, core.compose_poses(explore_base, {
            "_GROUND": 0.015,
            "Neck": (-6, 0, 0), "Head": (-8, 0, 0),
            "FrontUpper_L": (-4, 0, 0),  "FrontLower_L": (6, 0, 0),
            "FrontUpper_R": (-10, 0, 0), "FrontLower_R": (38, 0, 0),
            "HindUpper_R": (-4, 0, 0),   "HindLower_R": (6, 0, 0),
            "HindUpper_L": (-10, 0, 0),  "HindLower_L": (36, 0, 0),
        })),
        (10, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, -2, 4), "Spine": (-2, 2, -4), "Chest": (2, 2, -4),
            "Neck": (-8, 0, 4), "Head": (-10, 0, 2),
            "FrontUpper_L": (24, 0, 0),  "FrontLower_L": (22, 0, 0),
            "FrontUpper_R": (-26, 0, 0), "FrontLower_R": (10, 0, 0),
            "HindUpper_R": (22, 0, 0),   "HindLower_R": (20, 0, 0),
            "HindUpper_L": (-22, 0, 0),  "HindLower_L": (8, 0, 0),
        })),
        (15, core.compose_poses(explore_base, {
            "_GROUND": 0.015,
            "Neck": (-6, 0, 0), "Head": (-8, 0, 0),
            "FrontUpper_L": (-10, 0, 0), "FrontLower_L": (38, 0, 0),
            "FrontUpper_R": (-4, 0, 0),  "FrontLower_R": (6, 0, 0),
            "HindUpper_R": (-10, 0, 0),  "HindLower_R": (36, 0, 0),
            "HindUpper_L": (-4, 0, 0),   "HindLower_L": (6, 0, 0),
        })),
        (20, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (3, 2, -4), "Spine": (-2, -2, 4), "Chest": (2, -2, 4),
            "Neck": (-8, 0, -4), "Head": (-10, 0, -2),
            "FrontUpper_L": (-26, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (24, 0, 0),  "FrontLower_R": (22, 0, 0),
            "HindUpper_R": (-22, 0, 0),  "HindLower_R": (8, 0, 0),
            "HindUpper_L": (22, 0, 0),   "HindLower_L": (20, 0, 0),
        })),
    ])

    # 3. CombatIdle (44 frames — Charge Ready! Frame 11 shows unmistakable Front Right hoof pawing backward at dirt!)
    cb_a = core.compose_poses(combat_base, {})
    cb_paw = core.compose_poses(combat_base, {
        "_GROUND": 0.0,
        "Pelvis": (2, 2, -4),
        "Chest": (3, 3, -4),
        "Neck": (4, 0, 4),
        "Head": (-4, 4, 4),
        # Unmistakable Front Right hoof bent up & pawing backward at the dirt!
        ("DIR", "FrontUpper_R"): (-0.18, -0.58, -0.79),
        ("DIR", "FrontLower_R"): (-0.12, 0.72, -0.68),
        "Tail_1": (8, 0, 10), "Tail_2": (10, 0, 14),
    })
    cb_snort = core.compose_poses(combat_base, {
        "_GROUND": 0.0,
        "Pelvis": (-2, -2, 2),
        "Chest": (-4, -2, 2),
        "Neck": (-6, 0, -4),
        "Head": (-8, -4, -4),
        "Tail_1": (6, 0, -10), "Tail_2": (8, 0, -14),
    })
    _act("CombatIdle", [(0, cb_a), (11, cb_paw), (20, cb_a), (33, cb_snort), (44, cb_a)])

    # 4. CombatWalk (14 frames — heavy charging gallop!)
    _act("CombatWalk", [
        (0, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (-8, 0, 0), "Spine": (-4, 0, 0), "Chest": (-4, 0, 0),
            "Neck": (8, 0, 0), "Head": (-2, 0, 0),
            ("DIR", "FrontUpper_L"): (0.10, -0.62, -0.78), ("DIR", "FrontLower_L"): (0.08, -0.45, -0.89),
            ("DIR", "FrontUpper_R"): (-0.10, -0.48, -0.87), ("DIR", "FrontLower_R"): (-0.08, -0.25, -0.96),
            ("DIR", "HindUpper_L"): (0.08, 0.52, -0.85),  ("DIR", "HindLower_L"): (0.06, 0.62, -0.78),
            ("DIR", "HindUpper_R"): (-0.08, 0.44, -0.89), ("DIR", "HindLower_R"): (-0.06, 0.54, -0.84),
        })),
        (5, core.compose_poses(combat_base, {
            "_GROUND": 0.035,
            "Pelvis": (10, 0, 0), "Spine": (6, 0, 0), "Chest": (6, 0, 0),
            ("DIR", "FrontUpper_L"): (0.10, 0.35, -0.93), ("DIR", "FrontLower_L"): (0.08, 0.55, -0.83),
            ("DIR", "FrontUpper_R"): (-0.10, 0.42, -0.90), ("DIR", "FrontLower_R"): (-0.08, 0.60, -0.79),
            ("DIR", "HindUpper_L"): (0.08, -0.52, -0.85), ("DIR", "HindLower_L"): (0.06, -0.20, -0.98),
            ("DIR", "HindUpper_R"): (-0.08, -0.46, -0.88), ("DIR", "HindLower_R"): (-0.06, -0.15, -0.98),
        })),
        (9, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (4, 0, 0), "Spine": (2, 0, 0), "Chest": (2, 0, 0),
            ("DIR", "FrontUpper_L"): (0.10, -0.22, -0.97), ("DIR", "FrontLower_L"): (0.08, 0.15, -0.98),
            ("DIR", "FrontUpper_R"): (-0.10, -0.15, -0.98), ("DIR", "FrontLower_R"): (-0.08, 0.25, -0.96),
            ("DIR", "HindUpper_L"): (0.08, -0.15, -0.98), ("DIR", "HindLower_L"): (0.06, 0.30, -0.95),
            ("DIR", "HindUpper_R"): (-0.08, -0.20, -0.98), ("DIR", "HindLower_R"): (-0.06, 0.24, -0.97),
        })),
        (14, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (-8, 0, 0), "Spine": (-4, 0, 0), "Chest": (-4, 0, 0),
            "Neck": (8, 0, 0), "Head": (-2, 0, 0),
            ("DIR", "FrontUpper_L"): (0.10, -0.62, -0.78), ("DIR", "FrontLower_L"): (0.08, -0.45, -0.89),
            ("DIR", "FrontUpper_R"): (-0.10, -0.48, -0.87), ("DIR", "FrontLower_R"): (-0.08, -0.25, -0.96),
            ("DIR", "HindUpper_L"): (0.08, 0.52, -0.85),  ("DIR", "HindLower_L"): (0.06, 0.62, -0.78),
            ("DIR", "HindUpper_R"): (-0.08, 0.44, -0.89), ("DIR", "HindLower_R"): (-0.06, 0.54, -0.84),
        })),
    ])

    # 5. Attack (22 frames — TUSK GORE! Fierce forward lunge tossing curved ivory tusks sharply upward ~46° at frame 11!)
    _act("Attack", [
        (0, combat_base),
        (5, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.10, 0.0), "_GROUND": 0.0,
            "Pelvis": (4, 0, 0), "Spine": (6, 0, 0), "Chest": (8, 0, 0),
            "Neck": (14, 0, 0), "Head": (18, 0, 0),
        })),
        (11, {
            # Peak TUSK GORE matching Plate 8 Col 2 Row 3! (Controlled fierce -46° upward toss, NOT flipped past vertical!)
            ("LOC", "Pelvis"): (0.0, -0.22, 0.02),
            "_GROUND": 0.0,
            "Pelvis": (-6, 0, -4),
            "Spine": (-6, 0, -4),
            "Chest": (-8, 0, -6),
            "Neck": (-10, -4, -4),
            "Head": (-18, -6, -8),
            ("DIR", "Tail_1"): (0.0, 0.55, 0.83),
            ("DIR", "Tail_2"): (0.0, 0.35, 0.94),
            ("DIR", "FrontUpper_L"): (0.12, -0.68, -0.72),
            ("DIR", "FrontLower_L"): (0.08, -0.32, -0.94),
            ("DIR", "FrontUpper_R"): (-0.12, -0.44, -0.89),
            ("DIR", "FrontLower_R"): (-0.08, 0.24, -0.97),
            ("DIR", "HindUpper_L"): (0.08, 0.46, -0.88),
            ("DIR", "HindLower_L"): (0.06, 0.32, -0.95),
            ("DIR", "HindUpper_R"): (-0.08, 0.40, -0.91),
            ("DIR", "HindLower_R"): (-0.06, 0.26, -0.96),
        }),
        (16, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, -0.08, 0.0), "_GROUND": 0.0,
            "Chest": (-5, 0, 0), "Neck": (-6, 0, 4), "Head": (-10, 4, 4),
        })),
        (22, combat_base),
    ])

    # 6. Cast (22 frames — furious bristle snort & double hoof stomp)
    _act("Cast", [
        (0, combat_base),
        (6, cb_paw),
        (12, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Chest": (-6, -2, 0), "Neck": (-12, 0, 6), "Head": (-18, 4, 8),
            ("DIR", "FrontUpper_L"): (0.14, -0.48, -0.87),
            ("DIR", "FrontLower_L"): (0.10, 0.54, -0.84),
        })),
        (22, combat_base),
    ])

    # 7. Hit (12 frames)
    _act("Hit", [
        (0, combat_base),
        (3, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.11, 0.0), "_GROUND": 0.0,
            "Pelvis": (-8, -8, 6), "Chest": (-10, -8, 8),
            "Neck": (-12, 8, -10), "Head": (-14, 10, -12),
        })),
        (7, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.04, 0.0), "_GROUND": 0.0,
            "Chest": (-4, -3, 3), "Head": (-6, 4, -5),
        })),
        (12, combat_base),
    ])

    # 8. Death (24 frames — collapse onto side cleanly on z=0)
    _act("Death", [
        (0, combat_base),
        (6, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.06, 0.0), "_GROUND": 0.0,
            "Pelvis": (-8, -18, 6), "Chest": (-8, -10, 6), "Head": (-12, 10, -10),
        })),
        (14, {
            ("LOC", "Pelvis"): (-0.04, 0.10, -0.20),
            "Pelvis": (4, -64, 6), "Chest": (6, -8, 0), "Head": (12, -10, 8),
            "FrontUpper_L": (18, 12, 0),  "FrontLower_L": (16, 0, 0),
            "FrontUpper_R": (-14, -12, 0),"FrontLower_R": (20, 0, 0),
            "HindUpper_L": (16, 10, 0),   "HindLower_L": (14, 0, 0),
            "HindUpper_R": (-12, -10, 0), "HindLower_R": (18, 0, 0),
        }),
        (24, {
            ("LOC", "Pelvis"): (-0.06, 0.12, -0.25),
            "Pelvis": (2, -84, 6), "Chest": (4, -4, 0), "Head": (10, -8, 10),
            "Tail_1": (-6, -8, -12),
            "FrontUpper_L": (22, 8, 0),  "FrontLower_L": (12, 0, 0),
            "FrontUpper_R": (-16, -8, 0),"FrontLower_R": (16, 0, 0),
            "HindUpper_L": (18, 8, 0),   "HindLower_L": (12, 0, 0),
            "HindUpper_R": (-14, -8, 0), "HindLower_R": (14, 0, 0),
        }),
    ])

    debug_measure_bones_min_z(arm_obj, merged, "ExploreIdle", 16, list(hoof_bones))
    debug_measure_bones_min_z(arm_obj, merged, "CombatIdle", 11, list(hoof_bones))
    debug_measure_bones_min_z(arm_obj, merged, "CombatWalk", 0, list(hoof_bones))

    qa = [
        ("ExploreIdle", 16, "explore_idle"),
        ("CombatIdle", 11, "combat_idle"),
        ("Attack", 11, "signature"),
        ("ExploreWalk", 0, "explore_walk"),
        ("Hit", 3, "hit"),
        ("CombatWalk", 0, "combat_walk"),
        ("Death", 24, "death"),
    ]
    return finish_and_qa(stem, arm_obj, qa, cam_yaw_deg=-42.0, cam_elev_deg=11.0, dist_mult=0.80)


# ---------------------------------------------------------------------------
# 3. ENEMY: CORRUPTED CAVE BEAR MINIBOSS (Plate 8 Col 3 — HUGE SHOWPIECE!!)
#    ExploreIdle/Walk = MASSIVE TRUE ALL-FOURS BEAR — ALL 4 PAWS ON z=0.00m!!
#    CombatIdle/Walk  = TOWERING UPRIGHT REARING ROAR WITH SYMMETRIC WIDE CLAWS!!
#    Attack           = CRUSHING DOUBLE-PAW GROUND SLAM ONTO z=0.00m!!
# ---------------------------------------------------------------------------

def rig_mountain_bear():
    stem = "enemy_mountain_bear"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, H, removed = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    print(f"[{stem}] removed={removed} base meshes, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}
    t_mn, t_mx, t_c = core.obj_bbox(by_name["BearTorso"])
    _, _, head_c = core.obj_bbox(by_name["BearHeadUpper"])
    _, _, nose_c = core.obj_bbox(by_name["BearNosePad"])
    jaw_mn, jaw_mx, jaw_c = core.obj_bbox(by_name["BearLowerJaw"])
    _, _, fl_c = core.obj_bbox(by_name["BearHindLeg_L_Foot"])
    _, _, fr_c = core.obj_bbox(by_name["BearHindLeg_R_Foot"])
    hl_mn, hl_mx, hl_c = core.obj_bbox(by_name["BearHindLeg_L"])
    hr_mn, hr_mx, hr_c = core.obj_bbox(by_name["BearHindLeg_R"])
    pl_mn, pl_mx, pl_c = core.obj_bbox(by_name["BearArm_L_Paw"])
    pr_mn, pr_mx, pr_c = core.obj_bbox(by_name["BearArm_R_Paw"])

    def _arm_joints(arm_obj_m, paw_c, paw_mn, paw_mx, side_sign):
        vs = [v.co for v in arm_obj_m.data.vertices]
        inner = sorted(vs, key=lambda p: abs(p.x))[:25]
        outer = sorted(vs, key=lambda p: abs(p.x), reverse=True)[:25]
        avg = lambda arr: sum(arr, Vector((0, 0, 0))) / len(arr)
        sh = avg(inner)
        sh.x = side_sign * max(0.22, abs(sh.x))
        el = avg(outer)
        el.x = side_sign * (abs(el.x) - 0.04)
        wr = Vector((paw_c.x, paw_mx.y - 0.03, paw_c.z - 0.01))
        ha = Vector((paw_c.x, paw_mn.y - 0.04, paw_c.z - 0.01))
        return sh, el, wr, ha

    sh_l, el_l, wr_l, ha_l = _arm_joints(by_name["BearArm_L"], pl_c, pl_mn, pl_mx, +1.0)
    sh_r, el_r, wr_r, ha_r = _arm_joints(by_name["BearArm_R"], pr_c, pr_mn, pr_mx, -1.0)

    pelvis_h = Vector((t_c.x, t_c.y + 0.02, t_mn.z + 0.20))
    spine_h = Vector((t_c.x, t_c.y + 0.01, t_mn.z + 0.50))
    chest_h = Vector((t_c.x, t_c.y - 0.02, t_mn.z + 0.80))
    neck_h = Vector((t_c.x, -0.08, t_mx.z - 0.16))
    head_h = Vector((head_c.x, head_c.y + 0.08, head_c.z - 0.02))
    head_t = Vector((nose_c.x, nose_c.y, nose_c.z))
    jaw_h = Vector((jaw_c.x, jaw_mx.y - 0.01, jaw_mx.z - 0.02))
    jaw_t = Vector((jaw_c.x, jaw_mn.y, jaw_mn.z + 0.02))

    hip_l = Vector((hl_c.x, hl_c.y + 0.04, hl_mx.z - 0.08))
    knee_l = Vector((hl_c.x + 0.03, hl_c.y - 0.06, (hl_mn.z + hl_mx.z) * 0.5))
    ank_l = Vector((fl_c.x, fl_c.y + 0.03, 0.06))
    toe_l = Vector((fl_c.x, fl_c.y - 0.12, 0.04))

    hip_r = Vector((hr_c.x, hr_c.y + 0.04, hr_mx.z - 0.08))
    knee_r = Vector((hr_c.x - 0.03, hr_c.y - 0.04, (hr_mn.z + hr_mx.z) * 0.5))
    ank_r = Vector((fr_c.x, fr_c.y + 0.03, 0.06))
    toe_r = Vector((fr_c.x, fr_c.y - 0.12, 0.04))

    bone_defs = [
        ("Root", (0, 0, 0), (0, 0, 0.15), None, False),
        ("Pelvis", pelvis_h, spine_h, "Root", False),
        ("Spine", spine_h, chest_h, "Pelvis", True),
        ("Chest", chest_h, neck_h, "Spine", True),
        ("Neck", neck_h, head_h, "Chest", True),
        ("Head", head_h, head_t, "Neck", True),
        ("Jaw", jaw_h, jaw_t, "Head", False),
        ("UpperArm_L", sh_l, el_l, "Chest", False),
        ("Forearm_L", el_l, wr_l, "UpperArm_L", True),
        ("Hand_L", wr_l, ha_l, "Forearm_L", True),
        ("UpperArm_R", sh_r, el_r, "Chest", False),
        ("Forearm_R", el_r, wr_r, "UpperArm_R", True),
        ("Hand_R", wr_r, ha_r, "Forearm_R", True),
        ("Thigh_L", hip_l, knee_l, "Pelvis", False),
        ("Shin_L", knee_l, ank_l, "Thigh_L", True),
        ("Foot_L", ank_l, toe_l, "Shin_L", True),
        ("Thigh_R", hip_r, knee_r, "Pelvis", False),
        ("Shin_R", knee_r, ank_r, "Thigh_R", True),
        ("Foot_R", ank_r, toe_r, "Shin_R", True),
    ]
    arm_obj = create_armature("MountainBear", bone_defs)
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj)
    bsegs = get_bone_segs(arm_obj)

    head_rigid = {
        "BearHeadUpper", "BearMawThroat", "BearMuzzleTone", "BearNosePad",
        "BearUpperPalate", "BearBrowRidge_L", "BearBrowRidge_R",
        "BearEarInner_L", "BearEarInner_R", "BearEarOuter_L", "BearEarOuter_R",
        "BearEyeGlow_L", "BearEyeGlow_R", "BearEyeSocket_L", "BearEyeSocket_R",
    }

    for obj in meshes:
        nm = obj.name
        if nm in head_rigid:
            set_rigid_weight(obj, "Head")
        elif nm in ("BearLowerJaw", "BearTongue"):
            set_rigid_weight(obj, "Jaw")
        elif nm == "BearFangs":
            set_func_weights(obj, bn_to_idx, lambda p: {"Jaw": 1.0} if p.z < 1.465 else {"Head": 1.0})
        elif nm.startswith("BearArm_L_") and nm != "BearArm_L":
            set_rigid_weight(obj, "Hand_L")
        elif nm.startswith("BearArm_R_") and nm != "BearArm_R":
            set_rigid_weight(obj, "Hand_R")
        elif nm in ("BearHindLeg_L_Foot", "BearHindLeg_L_Claws"):
            set_rigid_weight(obj, "Foot_L")
        elif nm in ("BearHindLeg_R_Foot", "BearHindLeg_R_Claws"):
            set_rigid_weight(obj, "Foot_R")
        elif nm == "BearTail":
            set_rigid_weight(obj, "Pelvis")
        elif nm == "BearArm_L":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "UpperArm_L", "Forearm_L", "Hand_L"], 0.16))
        elif nm == "BearArm_R":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "UpperArm_R", "Forearm_R", "Hand_R"], 0.16))
        elif nm == "BearHindLeg_L":
            def _bl_w(p, k_z=knee_l.z, h_z=hip_l.z):
                w_sh = 1.0 - smoothstep(k_z - 0.09, k_z + 0.09, p.z)
                w_p = smoothstep(h_z - 0.07, h_z + 0.11, p.z) * 0.45
                return {"Shin_L": w_sh, "Thigh_L": max(0.0, 1.0 - w_sh - w_p), "Pelvis": w_p}
            set_func_weights(obj, bn_to_idx, _bl_w)
        elif nm == "BearHindLeg_R":
            def _br_w(p, k_z=knee_r.z, h_z=hip_r.z):
                w_sh = 1.0 - smoothstep(k_z - 0.09, k_z + 0.09, p.z)
                w_p = smoothstep(h_z - 0.07, h_z + 0.11, p.z) * 0.45
                return {"Shin_R": w_sh, "Thigh_R": max(0.0, 1.0 - w_sh - w_p), "Pelvis": w_p}
            set_func_weights(obj, bn_to_idx, _br_w)
        elif nm in ("BearBriarVines", "BearBriarThorns"):
            # Torso vines match BearTorso 100% lockstep; shoulder-arm coils follow UpperArm_L/R cleanly with zero sticking spikes!
            def _vine_w(p):
                if p.x > 0.33:
                    t = smoothstep(0.33, 0.42, p.x)
                    tw = segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest", "Neck"], 0.30)
                    aw = segment_weights(p, bsegs, ["Chest", "UpperArm_L", "Forearm_L"], 0.14)
                    out = {k: v * (1.0 - t) for k, v in tw.items()}
                    for k, v in aw.items():
                        out[k] = out.get(k, 0.0) + v * t
                    return out
                if p.x < -0.33:
                    t = smoothstep(0.33, 0.42, -p.x)
                    tw = segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest", "Neck"], 0.30)
                    aw = segment_weights(p, bsegs, ["Chest", "UpperArm_R", "Forearm_R"], 0.14)
                    out = {k: v * (1.0 - t) for k, v in tw.items()}
                    for k, v in aw.items():
                        out[k] = out.get(k, 0.0) + v * t
                    return out
                return segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest", "Neck"], 0.30)
            set_func_weights(obj, bn_to_idx, _vine_w)
        elif nm == "BearNeck":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "Neck", "Head"], 0.16))
        else:
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest", "Neck"], 0.30))

    merged = core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "MountainBear")
    all_four_paws = ("Foot_L", "Foot_R", "Hand_L", "Hand_R")
    hind_feet = ("Foot_L", "Foot_R")

    def _act(name, frames, fbones=hind_feet):
        build_action_clean(
            arm_obj, name, frames, fps=24,
            loc_bones=("Root", "Pelvis"),
            ground_meshes=merged,
            foot_bone_names=fbones,
            ground_bone="Pelvis",
        )

    # --- EXPLORE BASE: TRUE MASSIVE ALL-FOURS CAVE BEAR!! (Plate 8 Col 3 Row 1!) ---
    # Full horizontal grizzly bear spine (Pelvis+40 + Spine+36 + Chest+28 = +104° smooth arched back!)
    # Hind legs bent into muscular bear haunches; ALL FOUR PAWS planted SOLIDLY FLAT on z = 0.000m!!
    explore_base = {
        "_GROUND": 0.0,
        "Pelvis": (40, 0, 0),
        "Spine": (36, 0, 0),
        "Chest": (28, 0, 0),
        # Head lifted cleanly horizontal-forward looking straight ahead along -Y (NOT into dirt!)
        ("DIR", "Neck"): (0.0, -0.95, 0.31),
        ("DIR", "Head"): (0.0, -0.99, -0.10),
        "Jaw": (-14, 0, 0),
        # Massive front legs planted SOLIDLY straight down onto z = 0.000m with flat paws forward!
        ("DIR", "UpperArm_L"): (0.06, 0.04, -0.99),
        ("DIR", "Forearm_L"): (0.04, -0.06, -0.99),
        ("DIR", "Hand_L"): (0.04, -0.99, 0.06),
        ("DIR", "UpperArm_R"): (-0.12, 0.16, -0.98),
        ("DIR", "Forearm_R"): (-0.05, -0.22, -0.97),
        ("DIR", "Hand_R"): (-0.04, -0.99, 0.06),
        # Muscular quadruped hind legs bent naturally so BOTH Foot_L and Foot_R plant flat on z = 0.000m!
        ("DIR", "Thigh_L"): (0.10, -0.68, -0.73),
        ("DIR", "Shin_L"): (0.04, 0.62, -0.78),
        ("DIR", "Foot_L"): (0.04, -0.99, 0.02),
        ("DIR", "Thigh_R"): (-0.10, -0.60, -0.79),
        ("DIR", "Shin_R"): (-0.04, 0.54, -0.84),
        ("DIR", "Foot_R"): (-0.04, -0.99, 0.02),
    }

    # --- COMBAT BASE: REARING ROAR!! (Plate 8 Col 3 Row 2!) ---
    # Towers upright on wide planted hind legs, glowing purple chest scar exposed,
    # head roaring forward-upward, BOTH massive clawed forepaws symmetrically spread WIDE framing head!
    combat_base = {
        "_GROUND": 0.0,
        "Pelvis": (-4, 0, 0),
        "Spine": (-6, 0, 0),
        "Chest": (-6, 0, 0),
        "Neck": (-4, 0, 0),
        "Head": (-6, 0, 0),
        "Jaw": (18, 0, 0),
        # Wide dramatic symmetrical rearing bear arms — clear open silhouette from 3/4 front-right view!
        ("DIR", "UpperArm_L"): (0.94, -0.14, 0.30),
        ("DIR", "Forearm_L"): (0.48, -0.62, 0.62),
        ("DIR", "Hand_L"): (-0.10, -0.96, 0.26),
        ("DIR", "UpperArm_R"): (-0.94, -0.10, 0.32),
        ("DIR", "Forearm_R"): (-0.64, -0.52, 0.56),
        ("DIR", "Hand_R"): (0.12, -0.94, 0.30),
        # Wide solid bipedal hind stance!
        ("DIR", "Thigh_L"): (0.20, -0.22, -0.95),
        ("DIR", "Shin_L"): (0.06, 0.14, -0.99),
        ("DIR", "Foot_L"): (0.10, -0.99, -0.04),
        ("DIR", "Thigh_R"): (-0.20, -0.14, -0.97),
        ("DIR", "Shin_R"): (-0.06, 0.10, -0.99),
        ("DIR", "Foot_R"): (-0.10, -0.99, -0.04),
    }

    # 1. ExploreIdle (64 frames — ALL FOURS heavy breathing & menacing low head sweep!)
    exp_a = core.compose_poses(explore_base, {})
    exp_b = core.compose_poses(explore_base, {
        "Pelvis": (-1.5, 1.5, 1.0),
        "Spine": (-1.5, -1.0, 1.0),
        "Chest": (-2.0, -1.0, 1.5),
        "Head": (2.5, 2.0, 8.0),
    })
    exp_c = core.compose_poses(explore_base, {
        "Pelvis": (1.5, -1.5, -1.0),
        "Spine": (1.5, 1.0, -1.0),
        "Chest": (1.5, 1.0, -1.5),
        "Head": (-2.0, -2.0, -8.0),
    })
    _act("ExploreIdle", [(0, exp_a), (16, exp_b), (32, exp_a), (48, exp_c), (64, exp_a)], fbones=all_four_paws)

    # 2. ExploreWalk (24 frames — HEAVY ALL-FOURS 4-LEGGED BEAR LUMBER!!)
    _act("ExploreWalk", [
        (0, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (2, 4, -5), "Spine": (-2, -3, 5), "Chest": (2, -3, 5),
            "Head": (0, 2, -4),
            "UpperArm_L": (-24, 0, 0), "Forearm_L": (10, 0, 0),
            "UpperArm_R": (22, 0, 0),  "Forearm_R": (16, 0, 0),
            "Thigh_R": (-22, 0, 0),    "Shin_R": (8, 0, 0),
            "Thigh_L": (20, 0, 0),     "Shin_L": (16, 0, 0),
        })),
        (6, core.compose_poses(explore_base, {
            "_GROUND": 0.015,
            "Pelvis": (-2, -2, 0), "Spine": (2, 2, 0), "Chest": (-2, 2, 0),
            "UpperArm_L": (-4, 0, 0),  "Forearm_L": (6, 0, 0),
            "UpperArm_R": (-10, 0, 0), "Forearm_R": (36, 0, 0),
            "Thigh_R": (-4, 0, 0),     "Shin_R": (6, 0, 0),
            "Thigh_L": (-10, 0, 0),    "Shin_L": (34, 0, 0),
        })),
        (12, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (2, -4, 5), "Spine": (-2, 3, -5), "Chest": (2, 3, -5),
            "Head": (0, -2, 4),
            "UpperArm_L": (22, 0, 0),  "Forearm_L": (16, 0, 0),
            "UpperArm_R": (-24, 0, 0), "Forearm_R": (10, 0, 0),
            "Thigh_R": (20, 0, 0),     "Shin_R": (16, 0, 0),
            "Thigh_L": (-22, 0, 0),    "Shin_L": (8, 0, 0),
        })),
        (18, core.compose_poses(explore_base, {
            "_GROUND": 0.015,
            "Pelvis": (-2, 2, 0), "Spine": (2, -2, 0), "Chest": (-2, -2, 0),
            "UpperArm_L": (-10, 0, 0), "Forearm_L": (36, 0, 0),
            "UpperArm_R": (-4, 0, 0),  "Forearm_R": (6, 0, 0),
            "Thigh_R": (-10, 0, 0),    "Shin_R": (34, 0, 0),
            "Thigh_L": (-4, 0, 0),     "Shin_L": (6, 0, 0),
        })),
        (24, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (2, 4, -5), "Spine": (-2, -3, 5), "Chest": (2, -3, 5),
            "Head": (0, 2, -4),
            "UpperArm_L": (-24, 0, 0), "Forearm_L": (10, 0, 0),
            "UpperArm_R": (22, 0, 0),  "Forearm_R": (16, 0, 0),
            "Thigh_R": (-22, 0, 0),    "Shin_R": (8, 0, 0),
            "Thigh_L": (20, 0, 0),     "Shin_L": (16, 0, 0),
        })),
    ], fbones=all_four_paws)

    # 3. CombatIdle (44 frames — REARING ROAR massive breathing & swaying threat!)
    cb_a = core.compose_poses(combat_base, {})
    cb_b = core.compose_poses(combat_base, {
        "Pelvis": (-2, 2.5, 2),
        "Spine": (-3, -1.5, 2),
        "Chest": (-4, -1.5, 3),
        "Head": (-5, 2, -4),
        "Jaw": (6, 0, 0),
        "UpperArm_L": (-5, 5, -4), "Forearm_L": (-4, 0, -4),
        "UpperArm_R": (-5, -5, 4), "Forearm_R": (-4, 0, 4),
    })
    cb_c = core.compose_poses(combat_base, {
        "Pelvis": (2, -2.5, -2),
        "Spine": (2, 1.5, -2),
        "Chest": (3, 1.5, -3),
        "Head": (3, -2, 4),
        "UpperArm_L": (4, -4, 3), "UpperArm_R": (4, 4, -3),
    })
    _act("CombatIdle", [(0, cb_a), (11, cb_b), (22, cb_a), (33, cb_c), (44, cb_a)], fbones=hind_feet)

    # 4. CombatWalk (24 frames — heavy lumbering upright bipedal bear stride!)
    _act("CombatWalk", [
        (0, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (5, 5, 8), "Spine": (4, -4, -6), "Chest": (4, -4, -8), "Head": (-4, 0, 4),
            "Thigh_L": (-22, 0, 0), "Shin_L": (12, 0, 0), "Foot_L": (-8, 0, 0),
            "Thigh_R": (20, 0, 0),  "Shin_R": (16, 0, 0), "Foot_R": (10, 0, 0),
            "UpperArm_L": (10, 4, -6), "UpperArm_R": (-12, -4, 6),
        })),
        (6, core.compose_poses(combat_base, {
            "_GROUND": 0.020,
            "Pelvis": (4, -2, 0), "Spine": (3, 2, 0), "Chest": (3, 2, 0),
            "Thigh_L": (-4, 0, 0),  "Shin_L": (8, 0, 0),
            "Thigh_R": (-12, 0, 0), "Shin_R": (38, 0, 0), "Foot_R": (-10, 0, 0),
        })),
        (12, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (5, -5, -8), "Spine": (4, 4, 6), "Chest": (4, 4, 8), "Head": (-4, 0, -4),
            "Thigh_L": (20, 0, 0),  "Shin_L": (16, 0, 0), "Foot_L": (10, 0, 0),
            "Thigh_R": (-22, 0, 0), "Shin_R": (12, 0, 0), "Foot_R": (-8, 0, 0),
            "UpperArm_L": (-12, 4, 6), "UpperArm_R": (10, -4, -6),
        })),
        (18, core.compose_poses(combat_base, {
            "_GROUND": 0.020,
            "Pelvis": (4, 2, 0), "Spine": (3, -2, 0), "Chest": (3, -2, 0),
            "Thigh_L": (-12, 0, 0), "Shin_L": (38, 0, 0), "Foot_L": (-10, 0, 0),
            "Thigh_R": (-4, 0, 0),  "Shin_R": (8, 0, 0),
        })),
        (24, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (5, 5, 8), "Spine": (4, -4, -6), "Chest": (4, -4, -8), "Head": (-4, 0, 4),
            "Thigh_L": (-22, 0, 0), "Shin_L": (12, 0, 0), "Foot_L": (-8, 0, 0),
            "Thigh_R": (20, 0, 0),  "Shin_R": (16, 0, 0), "Foot_R": (10, 0, 0),
            "UpperArm_L": (10, 4, -6), "UpperArm_R": (-12, -4, 6),
        })),
    ], fbones=hind_feet)

    # 5. Attack (24 frames — CRUSHING SLAM! Rears sky-high -> CRASHES BOTH massive forepaws flat onto z=0.00m at frame 12!)
    _act("Attack", [
        (0, combat_base),
        (7, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.08, 0.0), "_GROUND": 0.0,
            "Pelvis": (-8, 0, 0), "Spine": (-12, 0, 0), "Chest": (-14, 0, 0),
            "Neck": (-10, 0, 0), "Head": (-18, 0, 0), "Jaw": (12, 0, 0),
            ("DIR", "UpperArm_L"): (0.52, 0.14, 0.84),
            ("DIR", "Forearm_L"): (0.28, -0.30, 0.91),
            ("DIR", "UpperArm_R"): (-0.52, 0.14, 0.84),
            ("DIR", "Forearm_R"): (-0.28, -0.30, 0.91),
        })),
        (12, {
            # Peak CRUSHING SLAM matching Plate 8 Col 3 Row 3 — ALL 4 PAWS smashing straight into z=0.000m!
            ("LOC", "Pelvis"): (0.0, -0.20, 0.0),
            "_GROUND": 0.0,
            "Pelvis": (38, 0, 0),
            "Spine": (36, 0, 0),
            "Chest": (28, 0, 0),
            ("DIR", "Neck"): (0.0, -0.94, 0.34),
            ("DIR", "Head"): (0.0, -0.93, -0.36),
            "Jaw": (22, 0, 0),
            # Massive forepaws splayed wide slamming flat onto z = 0.000m!
            ("DIR", "UpperArm_L"): (0.16, -0.14, -0.98),
            ("DIR", "Forearm_L"): (0.08, -0.10, -0.99),
            ("DIR", "Hand_L"): (0.08, -0.99, 0.04),
            ("DIR", "UpperArm_R"): (-0.20, -0.12, -0.97),
            ("DIR", "Forearm_R"): (-0.12, -0.32, -0.94),
            ("DIR", "Hand_R"): (-0.08, -0.99, 0.04),
            # Wide braced crouching hind legs driving the slam!
            ("DIR", "Thigh_L"): (0.18, -0.66, -0.73),
            ("DIR", "Shin_L"): (0.08, 0.60, -0.79),
            ("DIR", "Foot_L"): (0.06, -0.99, 0.02),
            ("DIR", "Thigh_R"): (-0.18, -0.60, -0.78),
            ("DIR", "Shin_R"): (-0.08, 0.52, -0.85),
            ("DIR", "Foot_R"): (-0.06, -0.99, 0.02),
        }),
        (17, {
            ("LOC", "Pelvis"): (0.0, -0.14, 0.0),
            "_GROUND": 0.0,
            "Pelvis": (28, 0, 0), "Spine": (26, 0, 0), "Chest": (20, 0, 0),
            ("DIR", "Neck"): (0.0, -0.96, 0.28),
            ("DIR", "Head"): (0.0, -0.96, -0.26),
            "Jaw": (12, 0, 0),
            ("DIR", "UpperArm_L"): (0.24, -0.18, -0.95),
            ("DIR", "Forearm_L"): (0.14, -0.20, -0.97),
            ("DIR", "Hand_L"): (0.08, -0.98, -0.16),
            ("DIR", "UpperArm_R"): (-0.24, -0.18, -0.95),
            ("DIR", "Forearm_R"): (-0.14, -0.20, -0.97),
            ("DIR", "Hand_R"): (-0.08, -0.98, -0.16),
            ("DIR", "Thigh_L"): (0.16, -0.46, -0.87),
            ("DIR", "Shin_L"): (0.08, 0.40, -0.91),
            ("DIR", "Foot_L"): (0.06, -0.99, -0.04),
            ("DIR", "Thigh_R"): (-0.16, -0.42, -0.89),
            ("DIR", "Shin_R"): (-0.08, 0.34, -0.93),
            ("DIR", "Foot_R"): (-0.06, -0.99, -0.04),
        }),
        (24, combat_base),
    ], fbones=all_four_paws)

    # 6. Cast (24 frames — Terrifying Corruption Roar!)
    _act("Cast", [
        (0, combat_base),
        (8, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (-6, 0, 0), "Spine": (-10, 0, 0), "Chest": (-14, 0, 0),
            "Neck": (-12, 0, 0), "Head": (-22, 0, 0), "Jaw": (18, 0, 0),
            ("DIR", "UpperArm_L"): (0.94, 0.14, 0.31),
            ("DIR", "Forearm_L"): (0.58, -0.32, 0.75),
            ("DIR", "UpperArm_R"): (-0.94, 0.14, 0.31),
            ("DIR", "Forearm_R"): (-0.58, -0.32, 0.75),
        })),
        (16, core.compose_poses(combat_base, {
            "_GROUND": 0.0,
            "Pelvis": (-8, 0, 0), "Spine": (-12, 0, 0), "Chest": (-16, 0, 4),
            "Neck": (-14, 0, -4), "Head": (-26, 6, -6), "Jaw": (22, 0, 0),
            ("DIR", "UpperArm_L"): (0.94, 0.18, 0.28),
            ("DIR", "Forearm_L"): (0.62, -0.28, 0.73),
            ("DIR", "UpperArm_R"): (-0.94, 0.18, 0.28),
            ("DIR", "Forearm_R"): (-0.62, -0.28, 0.73),
        })),
        (24, combat_base),
    ], fbones=hind_feet)

    # 7. Hit (12 frames)
    _act("Hit", [
        (0, combat_base),
        (3, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.14, 0.0), "_GROUND": 0.0,
            "Pelvis": (-10, 5, -6), "Spine": (-14, 6, -8), "Chest": (-16, 6, -10),
            "Head": (-16, -8, 12),
            "UpperArm_L": (-14, 16, -12), "UpperArm_R": (-14, -16, 12),
        })),
        (7, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.06, 0.0), "_GROUND": 0.0,
            "Spine": (-6, 3, -3), "Chest": (-8, 3, -4),
        })),
        (12, combat_base),
    ], fbones=hind_feet)

    # 8. Death (24 frames — massive collapse onto back/side cleanly on z=0)
    _act("Death", [
        (0, combat_base),
        (6, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.10, 0.0), "_GROUND": 0.0,
            "Pelvis": (-14, 6, -8), "Spine": (-12, 6, -6), "Chest": (-14, 8, -8),
            "Head": (-20, -10, 12),
            "Thigh_L": (-14, 0, 0), "Shin_L": (24, 0, 0),
            "Thigh_R": (-12, 0, 0), "Shin_R": (22, 0, 0),
        })),
        (14, {
            ("LOC", "Pelvis"): (0.04, 0.24, -0.26),
            "Pelvis": (-46, 14, -10), "Spine": (-10, 6, -4), "Chest": (-8, 6, -6),
            "Head": (-14, -10, 10),
            "Thigh_L": (-36, 10, 0), "Shin_L": (56, 0, 0),
            "Thigh_R": (-32, -10, 0), "Shin_R": (50, 0, 0),
            "UpperArm_L": (28, 32, -14), "UpperArm_R": (12, -32, 14),
        }),
        (24, {
            ("LOC", "Pelvis"): (0.08, 0.42, -0.35),
            "Pelvis": (-76, 16, -10), "Spine": (-4, 4, -4), "Chest": (-4, 4, -4),
            "Head": (-8, -12, 12),
            "Thigh_L": (-12, 12, 0), "Shin_L": (24, 0, 0),
            "Thigh_R": (-8, -12, 0), "Shin_R": (20, 0, 0),
            "UpperArm_L": (42, 34, -16), "Forearm_L": (14, 0, 0),
            "UpperArm_R": (20, -34, 16), "Forearm_R": (12, 0, 0),
        }),
    ], fbones=hind_feet)

    debug_measure_bones_min_z(arm_obj, merged, "ExploreIdle", 16, list(all_four_paws))
    debug_measure_bones_min_z(arm_obj, merged, "CombatIdle", 11, list(all_four_paws))
    debug_measure_bones_min_z(arm_obj, merged, "Attack", 12, list(all_four_paws))
    debug_measure_bones_min_z(arm_obj, merged, "CombatWalk", 0, list(all_four_paws))

    qa = [
        ("ExploreIdle", 16, "explore_idle"),
        ("CombatIdle", 11, "combat_idle"),
        ("Attack", 12, "signature"),
        ("ExploreWalk", 0, "explore_walk"),
        ("Hit", 3, "hit"),
        ("CombatWalk", 0, "combat_walk"),
        ("Death", 24, "death"),
    ]
    return finish_and_qa(stem, arm_obj, qa, cam_yaw_deg=-42.0, cam_elev_deg=11.0, dist_mult=0.92)


# ---------------------------------------------------------------------------
# 4. ENEMY: CLOISTER STONE GARGOYLE MINIBOSS (Plate 8 Col 4 — HUGE SHOWPIECE!!)
#    ExploreIdle/Walk = TIGHTLY FOLDED-WINGS STONE PERCH — FEET & CLAWS ON z=0.00m!!
#    CombatIdle/Walk  = WINGED HOVER +0.34m OFF FLOOR, MASSIVE SOARING UNFURLED WINGS!!
#    Attack           = SWOOPING REND DIVING TALON SLASH!!
# ---------------------------------------------------------------------------

def rig_stone_gargoyle():
    stem = "enemy_stone_gargoyle"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, _, rem_base = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    meshes, rem_plinth = remove_extra_meshes(meshes, [r"^GargPlinth", r"^GargCornice"])

    by_name = {o.name: o for o in meshes}
    foot_ref = [by_name["GargoyleFoot_L"], by_name["GargoyleFoot_R"], by_name["GargoyleFootClaws_L"], by_name["GargoyleFootClaws_R"]]
    H = ground_meshes_by_z(meshes, target_min_z=0.0, ref_meshes=foot_ref)
    print(f"[{stem}] removed={rem_base} base + {rem_plinth} plinth meshes, kept={len(meshes)}, H={H:.3f}")

    t_mn, t_mx, t_c = core.obj_bbox(by_name["GargoyleStoneTorso"])
    h_mn, h_mx, h_c = core.obj_bbox(by_name["GargoyleCranium"])
    al_mn, al_mx, al_c = core.obj_bbox(by_name["GargoyleArm_L"])
    ar_mn, ar_mx, ar_c = core.obj_bbox(by_name["GargoyleArm_R"])
    hal_mn, hal_mx, hal_c = core.obj_bbox(by_name["GargoyleHand_L"])
    har_mn, har_mx, har_c = core.obj_bbox(by_name["GargoyleHand_R"])
    ll_mn, ll_mx, ll_c = core.obj_bbox(by_name["GargoyleLeg_L"])
    lr_mn, lr_mx, lr_c = core.obj_bbox(by_name["GargoyleLeg_R"])
    fl_mn, fl_mx, fl_c = core.obj_bbox(by_name["GargoyleFoot_L"])
    fr_mn, fr_mx, fr_c = core.obj_bbox(by_name["GargoyleFoot_R"])
    tl_mn, tl_mx, tl_c = core.obj_bbox(by_name["GargoyleStoneTail"])

    pelvis_h = Vector((0.0, 0.02, t_mn.z + 0.06))
    spine_h = Vector((0.0, 0.00, t_c.z))
    chest_h = Vector((0.0, -0.02, t_mx.z - 0.14))
    neck_h = Vector((0.0, -0.08, t_mx.z - 0.02))
    head_h = Vector((0.0, h_c.y + 0.07, h_c.z - 0.02))
    head_t = Vector((0.0, h_mn.y - 0.02, h_c.z + 0.02))

    def _wing_chain(wing_bones_obj, side_sign):
        vs = [v.co for v in wing_bones_obj.data.vertices]
        avg = lambda arr: sum(arr, Vector((0, 0, 0))) / len(arr)
        root_v = avg(sorted(vs, key=lambda p: abs(p.x))[:20])
        peak_v = avg(sorted(vs, key=lambda p: p.z, reverse=True)[:20])
        tip_v = avg(sorted(vs, key=lambda p: abs(p.x), reverse=True)[:20])
        root_v.x = side_sign * max(0.08, abs(root_v.x))
        return root_v, peak_v, tip_v

    wl_root, wl_mid, wl_tip = _wing_chain(by_name["GargoyleWingBones_L"], +1.0)
    wr_root, wr_mid, wr_tip = _wing_chain(by_name["GargoyleWingBones_R"], -1.0)

    sh_l = Vector((al_mn.x + 0.08, -0.06, al_mx.z - 0.06))
    el_l = Vector((al_mx.x - 0.06, al_c.y + 0.02, al_c.z))
    ha_l = Vector((hal_c.x, hal_c.y, hal_mn.z + 0.02))

    sh_r = Vector((ar_mx.x - 0.08, -0.06, ar_mx.z - 0.06))
    el_r = Vector((ar_mn.x + 0.06, ar_c.y + 0.02, ar_c.z))
    ha_r = Vector((har_c.x, har_c.y, har_mn.z + 0.02))

    hip_l = Vector((ll_mn.x + 0.08, 0.05, pelvis_h.z + 0.04))
    knee_l = Vector((ll_c.x + 0.02, ll_mn.y + 0.05, ll_mx.z - 0.06))
    foot_l = Vector((fl_c.x, fl_c.y, fl_mn.z + 0.02))

    hip_r = Vector((lr_mx.x - 0.08, 0.05, pelvis_h.z + 0.04))
    knee_r = Vector((lr_c.x - 0.02, lr_mn.y + 0.05, lr_mx.z - 0.06))
    foot_r = Vector((fr_c.x, fr_c.y, fr_mn.z + 0.02))

    tail_root = Vector((0.0, 0.14, pelvis_h.z))
    tail_mid = Vector((tl_c.x * 0.6, tl_mx.y - 0.04, (pelvis_h.z + tl_mn.z) * 0.55))
    tail_tip = Vector((tl_mn.x + 0.04, tl_mn.y + 0.06, tl_mn.z + 0.04))

    bone_defs = [
        ("Root", (0, 0, 0), (0, 0, 0.12), None, False),
        ("Pelvis", pelvis_h, spine_h, "Root", False),
        ("Spine", spine_h, chest_h, "Pelvis", True),
        ("Chest", chest_h, neck_h, "Spine", True),
        ("Neck", neck_h, head_h, "Chest", True),
        ("Head", head_h, head_t, "Neck", True),
        ("Tail_1", tail_root, tail_mid, "Pelvis", False),
        ("Tail_2", tail_mid, tail_tip, "Tail_1", True),
        ("Wing_L_1", wl_root, wl_mid, "Chest", False),
        ("Wing_L_2", wl_mid, wl_tip, "Wing_L_1", True),
        ("Wing_R_1", wr_root, wr_mid, "Chest", False),
        ("Wing_R_2", wr_mid, wr_tip, "Wing_R_1", True),
        ("UpperArm_L", sh_l, el_l, "Chest", False),
        ("Forearm_L", el_l, ha_l, "UpperArm_L", True),
        ("UpperArm_R", sh_r, el_r, "Chest", False),
        ("Forearm_R", el_r, ha_r, "UpperArm_R", True),
        ("Thigh_L", hip_l, knee_l, "Pelvis", False),
        ("Shin_L", knee_l, foot_l, "Thigh_L", True),
        ("Thigh_R", hip_r, knee_r, "Pelvis", False),
        ("Shin_R", knee_r, foot_r, "Thigh_R", True),
    ]
    arm_obj = create_armature("StoneGargoyle", bone_defs)
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj)
    bsegs = get_bone_segs(arm_obj)

    head_rigid = {
        "GargoyleCranium", "GargoyleJawEars", "GargoyleHorns", "GargoyleFangs",
        "GargoyleMouthVoid", "GargoyleGlowEye_L", "GargoyleGlowEye_R",
        "GargoyleSocket_L", "GargoyleSocket_R",
    }

    for obj in meshes:
        nm = obj.name
        if nm in head_rigid:
            set_rigid_weight(obj, "Head")
        elif nm in ("GargoyleHand_L", "GargoyleHandClaws_L"):
            set_rigid_weight(obj, "Forearm_L")
        elif nm in ("GargoyleHand_R", "GargoyleHandClaws_R"):
            set_rigid_weight(obj, "Forearm_R")
        elif nm in ("GargoyleDeltoid_L", "GargoyleShoulderMoss"):
            set_rigid_weight(obj, "UpperArm_L")
        elif nm == "GargoyleDeltoid_R":
            set_rigid_weight(obj, "UpperArm_R")
        elif nm in ("GargoyleFoot_L", "GargoyleFootClaws_L"):
            set_rigid_weight(obj, "Shin_L")
        elif nm in ("GargoyleFoot_R", "GargoyleFootClaws_R"):
            set_rigid_weight(obj, "Shin_R")
        elif nm == "GargoyleKneeMoss":
            set_rigid_weight(obj, "Thigh_R")
        elif nm in ("GargoyleWingBones_L", "GargoyleWingMembrane_L", "GargoyleWingMoss"):
            x0, x1 = wl_root.x, wl_mid.x
            def _wl_w(p, x0=x0, x1=x1):
                w_ch = 1.0 - smoothstep(x0 - 0.02, x0 + 0.06, p.x)
                w_2 = smoothstep(x1 - 0.08, x1 + 0.07, p.x)
                w_1 = max(0.0, 1.0 - w_ch - w_2)
                return {"Chest": w_ch, "Wing_L_1": w_1, "Wing_L_2": w_2}
            set_func_weights(obj, bn_to_idx, _wl_w)
        elif nm in ("GargoyleWingBones_R", "GargoyleWingMembrane_R"):
            x0, x1 = wr_root.x, wr_mid.x
            def _wr_w(p, x0=x0, x1=x1):
                w_ch = smoothstep(x0 - 0.06, x0 + 0.02, p.x)
                w_2 = 1.0 - smoothstep(x1 - 0.07, x1 + 0.08, p.x)
                w_1 = max(0.0, 1.0 - w_ch - w_2)
                return {"Chest": w_ch, "Wing_R_1": w_1, "Wing_R_2": w_2}
            set_func_weights(obj, bn_to_idx, _wr_w)
        elif nm == "GargoyleArm_L":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "UpperArm_L", "Forearm_L"], 0.11))
        elif nm == "GargoyleArm_R":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "UpperArm_R", "Forearm_R"], 0.11))
        elif nm == "GargoyleLeg_L":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Thigh_L", "Shin_L"], 0.10))
        elif nm == "GargoyleLeg_R":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Thigh_R", "Shin_R"], 0.10))
        elif nm == "GargoyleStoneTail":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Tail_1", "Tail_2"], 0.11))
        else:
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest"], 0.14))

    merged = core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "StoneGargoyle")
    garg_feet = ("Shin_L", "Shin_R")
    garg_perch = ("Shin_L", "Shin_R", "Forearm_L", "Forearm_R")

    def _act(name, frames, fbones=garg_feet):
        build_action_clean(
            arm_obj, name, frames, fps=24,
            loc_bones=("Root", "Pelvis"),
            ground_meshes=merged,
            foot_bone_names=fbones,
            ground_bone="Pelvis",
        )

    # --- EXPLORE BASE: STONE PERCH!! (Plate 8 Col 4 Row 1!) ---
    # Crouched tightly LOW directly on z=0.00m — BOTH feet AND hand claws resting cleanly ON z=0.00m (ZERO sinking!!)!
    # Huge stone wings folded tightly into sharp narrow Gothic arches cleanly framing its horned head!
    explore_base = {
        "_GROUND": 0.0,
        "Pelvis": (4, 0, 0),
        "Spine": (6, 0, 0),
        "Chest": (6, 0, 0),
        "Neck": (6, 0, 0),
        "Head": (10, 0, 0),
        # Tightly FOLDED Gothic cathedral-arch wings cleanly framing the horned head (zero inner overlap!)
        ("DIR", "Wing_L_1"): (0.28, 0.44, 0.85, -16),
        ("DIR", "Wing_L_2"): (0.22, 0.24, -0.94, -10),
        ("DIR", "Wing_R_1"): (-0.28, 0.44, 0.85, 16),
        ("DIR", "Wing_R_2"): (-0.22, 0.24, -0.94, 10),
        # Muscular perched arms bent slightly wider at elbows so hand claws rest RIGHT ON z = 0.00m (NOT -0.095m!)
        ("DIR", "UpperArm_L"): (0.58, -0.34, -0.74),
        ("DIR", "Forearm_L"): (-0.22, -0.58, -0.78),
        ("DIR", "UpperArm_R"): (-0.58, -0.34, -0.74),
        ("DIR", "Forearm_R"): (0.22, -0.58, -0.78),
        "Thigh_L": (-4, 4, 0), "Shin_L": (4, 0, 0),
        "Thigh_R": (-4, -4, 0), "Shin_R": (4, 0, 0),
        ("DIR", "Tail_1"): (-0.42, 0.84, 0.34),
        ("DIR", "Tail_2"): (-0.78, 0.25, 0.57),
    }

    # --- COMBAT BASE: WINGED HOVER!! (Plate 8 Col 4 Row 2!) ---
    # Hovering cleanly +0.34m off the floor with HUGE soaring arched bat wings & menacing outstretched talons!
    combat_base = {
        "_GROUND": 0.34,
        "Pelvis": (-8, 0, 0),
        "Spine": (-8, 0, 0),
        "Chest": (-6, 0, 0),
        "Neck": (4, 0, 0),
        "Head": (8, 0, 0),
        # Massive soaring bat wings UNFURLED WIDE & HIGH (outer wingtips arching outward/upward like Plate 8!)
        ("DIR", "Wing_L_1"): (0.80, 0.14, 0.58),
        ("DIR", "Wing_L_2"): (0.98, 0.02, 0.14),
        ("DIR", "Wing_R_1"): (-0.80, 0.14, 0.58),
        ("DIR", "Wing_R_2"): (-0.98, 0.02, 0.14),
        # Muscular clawed arms spread wide & bent menacingly forward ready to slash!
        ("DIR", "UpperArm_L"): (0.76, -0.38, -0.52),
        ("DIR", "Forearm_L"): (0.38, -0.84, -0.38),
        ("DIR", "UpperArm_R"): (-0.76, -0.38, -0.52),
        ("DIR", "Forearm_R"): (-0.38, -0.84, -0.38),
        ("DIR", "Thigh_L"): (0.36, -0.78, -0.51),
        ("DIR", "Shin_L"): (0.08, 0.32, -0.94),
        ("DIR", "Thigh_R"): (-0.30, -0.46, -0.83),
        ("DIR", "Shin_R"): (-0.08, 0.48, -0.87),
        ("DIR", "Tail_1"): (-0.32, 0.88, -0.35),
        ("DIR", "Tail_2"): (-0.64, 0.68, 0.36),
    }

    # 1. ExploreIdle (64 frames — STONE PERCH motionless eerie cathedral statue!)
    exp_a = core.compose_poses(explore_base, {})
    exp_b = core.compose_poses(explore_base, {
        "Spine": (-1.2, 0.0, 0.5),
        "Chest": (-1.5, 0.0, 0.8),
        "Head": (-2.0, 1.0, 4.0),
        "Wing_L_1": (0, -1.5, 1.0), "Wing_R_1": (0, 1.5, -1.0),
    })
    exp_c = core.compose_poses(explore_base, {
        "Spine": (1.0, 0.0, -0.5),
        "Chest": (1.0, 0.0, -0.8),
        "Head": (1.0, -1.0, -4.0),
        "Wing_L_1": (0, 1.0, -0.5), "Wing_R_1": (0, -1.0, 0.5),
    })
    _act("ExploreIdle", [(0, exp_a), (16, exp_b), (32, exp_a), (48, exp_c), (64, exp_a)], fbones=garg_perch)

    # 2. ExploreWalk (20 frames — sinister low ground-hugging stone-prowl hop with folded wings!)
    _act("ExploreWalk", [
        (0, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (6, 2, -4), "Chest": (4, -2, 4),
            "UpperArm_L": (-14, 0, 0), "UpperArm_R": (10, 0, 0),
            "Thigh_L": (14, 0, 0), "Thigh_R": (-14, 0, 0),
        })),
        (5, core.compose_poses(explore_base, {
            "_GROUND": 0.06,
            "Pelvis": (-4, 0, 0), "Chest": (-4, 0, 0),
            "Wing_L_1": (0, -8, -4), "Wing_R_1": (0, 8, 4),
            "UpperArm_L": (-20, 0, 0), "UpperArm_R": (-18, 0, 0),
            "Thigh_L": (18, 0, 0), "Thigh_R": (16, 0, 0),
        })),
        (10, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (6, -2, 4), "Chest": (4, 2, -4),
            "UpperArm_L": (10, 0, 0), "UpperArm_R": (-14, 0, 0),
            "Thigh_L": (-14, 0, 0), "Thigh_R": (14, 0, 0),
        })),
        (15, core.compose_poses(explore_base, {
            "_GROUND": 0.06,
            "Pelvis": (-4, 0, 0), "Chest": (-4, 0, 0),
            "Wing_L_1": (0, -8, -4), "Wing_R_1": (0, 8, 4),
            "UpperArm_L": (-18, 0, 0), "UpperArm_R": (-20, 0, 0),
            "Thigh_L": (16, 0, 0), "Thigh_R": (18, 0, 0),
        })),
        (20, core.compose_poses(explore_base, {
            "_GROUND": 0.0,
            "Pelvis": (6, 2, -4), "Chest": (4, -2, 4),
            "UpperArm_L": (-14, 0, 0), "UpperArm_R": (10, 0, 0),
            "Thigh_L": (14, 0, 0), "Thigh_R": (-14, 0, 0),
        })),
    ], fbones=garg_perch)

    # 3. CombatIdle (44 frames — WINGED HOVER rhythmic powerful wing-flaps!)
    cb_up = core.compose_poses(combat_base, {
        "_GROUND": 0.30,
        ("DIR", "Wing_L_1"): (0.68, 0.20, 0.70), ("DIR", "Wing_L_2"): (0.86, 0.14, 0.48),
        ("DIR", "Wing_R_1"): (-0.68, 0.20, 0.70), ("DIR", "Wing_R_2"): (-0.86, 0.14, 0.48),
        "Tail_1": (-6, 0, -6),
    })
    cb_down = core.compose_poses(combat_base, {
        "_GROUND": 0.38,
        "Pelvis": (-4, 0, 2), "Chest": (-4, 0, 2), "Head": (4, 2, 4),
        # Frame 11 sampled for combat_idle: HUGE wide soaring bat wings hovering +0.38m!
        ("DIR", "Wing_L_1"): (0.84, 0.08, 0.54),
        ("DIR", "Wing_L_2"): (0.98, 0.00, 0.18),
        ("DIR", "Wing_R_1"): (-0.84, 0.08, 0.54),
        ("DIR", "Wing_R_2"): (-0.98, 0.00, 0.18),
        "UpperArm_L": (-5, 4, 4), "Forearm_L": (-5, 0, 4),
        "UpperArm_R": (-5, -4, -4), "Forearm_R": (-5, 0, -4),
        "Tail_1": (8, 0, 8), "Tail_2": (10, 0, 10),
    })
    cb_down2 = core.compose_poses(combat_base, {
        "_GROUND": 0.38,
        "Pelvis": (-4, 0, -2), "Chest": (-4, 0, -2), "Head": (4, -2, -4),
        ("DIR", "Wing_L_1"): (0.84, 0.10, 0.53),
        ("DIR", "Wing_L_2"): (0.98, 0.02, 0.14),
        ("DIR", "Wing_R_1"): (-0.84, 0.10, 0.53),
        ("DIR", "Wing_R_2"): (-0.98, 0.02, 0.14),
        "Tail_1": (8, 0, -8), "Tail_2": (10, 0, -10),
    })
    _act("CombatIdle", [(0, cb_up), (11, cb_down), (22, cb_up), (33, cb_down2), (44, cb_up)], fbones=garg_feet)

    # 4. CombatWalk (18 frames — powerful airborne wing-flapping flight glide!)
    _act("CombatWalk", [
        (0, core.compose_poses(combat_base, {
            "_GROUND": 0.36,
            "Pelvis": (14, 0, 0), "Spine": (6, 0, 0), "Head": (-14, 0, 0),
            ("DIR", "Wing_L_1"): (0.76, 0.24, 0.60), ("DIR", "Wing_L_2"): (0.92, 0.16, 0.36),
            ("DIR", "Wing_R_1"): (-0.76, 0.24, 0.60), ("DIR", "Wing_R_2"): (-0.92, 0.16, 0.36),
            "Tail_1": (10, 0, 0),
        })),
        (6, core.compose_poses(combat_base, {
            "_GROUND": 0.44,
            "Pelvis": (10, 0, 0), "Spine": (4, 0, 0), "Head": (-10, 0, 0),
            ("DIR", "Wing_L_1"): (0.92, -0.06, 0.38), ("DIR", "Wing_L_2"): (0.96, -0.08, -0.26),
            ("DIR", "Wing_R_1"): (-0.92, -0.06, 0.38), ("DIR", "Wing_R_2"): (-0.96, -0.08, -0.26),
            "Tail_1": (16, 0, 0),
        })),
        (12, core.compose_poses(combat_base, {
            "_GROUND": 0.38,
            "Pelvis": (16, 0, 0), "Spine": (6, 0, 0), "Head": (-16, 0, 0),
            ("DIR", "Wing_L_1"): (0.82, 0.14, 0.55), ("DIR", "Wing_L_2"): (0.96, 0.08, 0.18),
            ("DIR", "Wing_R_1"): (-0.82, 0.14, 0.55), ("DIR", "Wing_R_2"): (-0.96, 0.08, 0.18),
            "Tail_1": (12, 0, 0),
        })),
        (18, core.compose_poses(combat_base, {
            "_GROUND": 0.36,
            "Pelvis": (14, 0, 0), "Spine": (6, 0, 0), "Head": (-14, 0, 0),
            ("DIR", "Wing_L_1"): (0.76, 0.24, 0.60), ("DIR", "Wing_L_2"): (0.92, 0.16, 0.36),
            ("DIR", "Wing_R_1"): (-0.76, 0.24, 0.60), ("DIR", "Wing_R_2"): (-0.92, 0.16, 0.36),
            "Tail_1": (10, 0, 0),
        })),
    ], fbones=garg_feet)

    # 5. Attack (22 frames — SWOOPING REND! Sharp diving forward talon slash with crisp symmetrical swept wings at frame 11!)
    _act("Attack", [
        (0, combat_base),
        (6, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.12, 0.0), "_GROUND": 0.44,
            "Pelvis": (-12, 0, 10), "Spine": (-10, 0, 10), "Chest": (-12, 0, 12),
            "Head": (10, 0, -14),
            ("DIR", "Wing_L_1"): (0.64, 0.38, 0.66), ("DIR", "Wing_L_2"): (0.84, 0.32, 0.44),
            ("DIR", "Wing_R_1"): (-0.64, 0.38, 0.66), ("DIR", "Wing_R_2"): (-0.84, 0.32, 0.44),
            ("DIR", "UpperArm_R"): (-0.72, 0.30, 0.62), ("DIR", "Forearm_R"): (-0.42, -0.25, 0.87),
            ("DIR", "UpperArm_L"): (0.68, -0.20, 0.70), ("DIR", "Forearm_L"): (0.45, -0.55, 0.70),
        })),
        (11, {
            # Peak SWOOPING REND matching Plate 8 Col 4 Row 3!
            ("LOC", "Pelvis"): (0.0, -0.22, 0.0),
            "_GROUND": 0.18,
            "Pelvis": (22, 5, -14),
            "Spine": (12, 4, -10),
            "Chest": (10, 4, -14),
            "Neck": (-10, 0, 10),
            "Head": (-20, -5, 18),
            # Symmetrical crisp bat wings swept HIGH & WIDE back driving the dive!
            ("DIR", "Wing_L_1"): (0.76, 0.30, 0.58),
            ("DIR", "Wing_L_2"): (0.94, 0.24, 0.24),
            ("DIR", "Wing_R_1"): (-0.76, 0.30, 0.58),
            ("DIR", "Wing_R_2"): (-0.94, 0.24, 0.24),
            # Right talon raking fiercely forward & downward, Left talon poised wide!
            ("DIR", "UpperArm_R"): (-0.36, -0.82, -0.44),
            ("DIR", "Forearm_R"): (-0.18, -0.86, -0.48),
            ("DIR", "UpperArm_L"): (0.82, 0.18, -0.54),
            ("DIR", "Forearm_L"): (0.68, -0.55, -0.48),
            ("DIR", "Thigh_L"): (0.34, -0.54, -0.77),
            ("DIR", "Shin_L"): (0.12, 0.56, -0.82),
            ("DIR", "Thigh_R"): (-0.28, -0.30, -0.91),
            ("DIR", "Shin_R"): (-0.10, 0.66, -0.74),
            ("DIR", "Tail_1"): (-0.22, 0.92, 0.32),
            ("DIR", "Tail_2"): (-0.48, 0.80, 0.36),
        }),
        (16, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, -0.08, 0.0), "_GROUND": 0.28,
            "Pelvis": (8, 0, 6), "Chest": (6, 0, 8),
        })),
        (22, combat_base),
    ], fbones=garg_feet)

    # 6. Cast (22 frames — Stone Aegis Wing-Flare!)
    _act("Cast", [
        (0, combat_base),
        (8, core.compose_poses(combat_base, {
            "_GROUND": 0.36,
            "Pelvis": (6, 0, 0), "Spine": (6, 0, 0), "Chest": (8, 0, 0), "Head": (10, 0, 0),
            ("DIR", "Wing_L_1"): (0.62, -0.48, 0.62), ("DIR", "Wing_L_2"): (0.34, -0.82, -0.46),
            ("DIR", "Wing_R_1"): (-0.62, -0.48, 0.62), ("DIR", "Wing_R_2"): (-0.34, -0.82, -0.46),
            ("DIR", "UpperArm_L"): (0.34, -0.80, -0.48), ("DIR", "Forearm_L"): (-0.24, -0.78, 0.58),
            ("DIR", "UpperArm_R"): (-0.34, -0.80, -0.48), ("DIR", "Forearm_R"): (0.24, -0.78, 0.58),
        })),
        (15, core.compose_poses(combat_base, {
            "_GROUND": 0.40,
            "Pelvis": (-10, 0, 0), "Chest": (-14, 0, 0), "Head": (-22, 0, 0),
            ("DIR", "Wing_L_1"): (0.86, 0.24, 0.45), ("DIR", "Wing_L_2"): (0.94, 0.16, 0.30),
            ("DIR", "Wing_R_1"): (-0.86, 0.24, 0.45), ("DIR", "Wing_R_2"): (-0.94, 0.16, 0.30),
        })),
        (22, combat_base),
    ], fbones=garg_feet)

    # 7. Hit (12 frames — airborne stagger recoil)
    _act("Hit", [
        (0, combat_base),
        (3, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.15, 0.0), "_GROUND": 0.34,
            "Pelvis": (-14, 8, -8), "Chest": (-16, 8, -10), "Head": (-20, -10, 14),
            "Wing_L_1": (-10, -20, 22), "Wing_R_1": (-10, 20, -22),
        })),
        (7, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.06, 0.0), "_GROUND": 0.32,
            "Chest": (-6, 3, -4),
        })),
        (12, combat_base),
    ], fbones=garg_feet)

    # 8. Death (24 frames — crashes down cleanly onto stone floor z=0!)
    _act("Death", [
        (0, combat_base),
        (6, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.06, 0.0), "_GROUND": 0.28,
            "Pelvis": (-18, 10, -8), "Chest": (-14, 8, -8), "Head": (-22, 0, 12),
            "Wing_L_1": (-12, -24, 20), "Wing_R_1": (-12, 24, -20),
        })),
        (14, {
            ("LOC", "Pelvis"): (0.0, 0.08, -0.02),
            "_GROUND": 0.0,
            "Pelvis": (34, 16, -6), "Spine": (12, 6, 0), "Chest": (14, 6, 0), "Head": (20, 10, -8),
            ("DIR", "Wing_L_1"): (0.70, 0.42, -0.58), ("DIR", "Wing_L_2"): (0.85, 0.30, -0.43),
            ("DIR", "Wing_R_1"): (-0.70, 0.42, -0.58), ("DIR", "Wing_R_2"): (-0.85, 0.30, -0.43),
            "UpperArm_L": (14, 24, -10), "UpperArm_R": (14, -24, 10),
            "Thigh_L": (16, 0, 0), "Thigh_R": (16, 0, 0),
            ("DIR", "Tail_1"): (-0.30, 0.90, 0.30),
        }),
        (24, {
            ("LOC", "Pelvis"): (0.0, 0.10, -0.04),
            "_GROUND": 0.0,
            "Pelvis": (64, 18, -6), "Spine": (10, 4, 0), "Chest": (10, 4, 0), "Head": (18, 12, -10),
            ("DIR", "Wing_L_1"): (0.86, 0.48, -0.16), ("DIR", "Wing_L_2"): (0.94, 0.32, -0.10),
            ("DIR", "Wing_R_1"): (-0.86, 0.48, -0.16), ("DIR", "Wing_R_2"): (-0.94, 0.32, -0.10),
            "UpperArm_L": (22, 34, -14), "Forearm_L": (16, 0, 0),
            "UpperArm_R": (22, -34, 14), "Forearm_R": (16, 0, 0),
            "Thigh_L": (24, 10, 0), "Shin_L": (22, 0, 0),
            "Thigh_R": (24, -10, 0), "Shin_R": (22, 0, 0),
            ("DIR", "Tail_1"): (-0.25, 0.94, 0.22),
            ("DIR", "Tail_2"): (-0.50, 0.84, 0.20),
        }),
    ], fbones=garg_feet)

    debug_measure_bones_min_z(arm_obj, merged, "ExploreIdle", 16, ["Shin_L", "Shin_R", "Forearm_L", "Forearm_R", "Tail_2"])
    debug_measure_bones_min_z(arm_obj, merged, "CombatIdle", 11, ["Shin_L", "Shin_R", "Forearm_L", "Forearm_R", "Tail_2"])
    debug_measure_bones_min_z(arm_obj, merged, "CombatWalk", 0, ["Shin_L", "Shin_R"])
    debug_measure_bones_min_z(arm_obj, merged, "Attack", 11, ["Shin_L", "Shin_R", "Forearm_L", "Forearm_R"])

    qa = [
        ("ExploreIdle", 16, "explore_idle"),
        ("CombatIdle", 11, "combat_idle"),
        ("Attack", 11, "signature"),
        ("ExploreWalk", 0, "explore_walk"),
        ("Hit", 3, "hit"),
        ("CombatWalk", 0, "combat_walk"),
        ("Death", 24, "death"),
    ]
    return finish_and_qa(stem, arm_obj, qa, cam_yaw_deg=-24.0, cam_elev_deg=11.0, dist_mult=0.88)


# ---------------------------------------------------------------------------
# 5. ENEMY: DROWNED RIVER WRAITH (Plate 9 Col 1)
#    ExploreIdle/Walk = LOW HAUNTING DRIFT (+0.12m), ARMS TUCKED LOW AT SIDES!
#    CombatIdle/Walk  = HIGH FROST SCREAM (+0.32m), BOTH ARMS SPREAD WIDE SHRIEKING!
#    Attack           = CHILL GRASP HORIZONTAL PHANTOM FORWARD SURGE!
# ---------------------------------------------------------------------------

def rig_river_wraith():
    stem = "enemy_river_wraith"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, _, rem_base = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    meshes, rem_water = remove_extra_meshes(meshes, [r"^WraithWaterPuddle", r"^WraithWaterRipple", r"^WraithRiverPebble"])
    H = ground_meshes_by_z(meshes, target_min_z=0.0)
    print(f"[{stem}] removed={rem_base} base + {rem_water} puddle/pebble meshes, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}
    if "WraithWaistChain" in by_name:
        decimate_if_heavy(by_name["WraithWaistChain"], 4000, 0.45)
    if "WraithDanglingChain" in by_name:
        decimate_if_heavy(by_name["WraithDanglingChain"], 2000, 0.55)

    _, _, wc_c = core.obj_bbox(by_name["WraithWaistChain"])
    _, _, man_c = core.obj_bbox(by_name["WraithShoulderMantle"])
    hd_mn, hd_mx, hd_c = core.obj_bbox(by_name["WraithDeepHood"])
    al_mn, al_mx, al_c = core.obj_bbox(by_name["WraithArmBone_L"])
    ar_mn, ar_mx, ar_c = core.obj_bbox(by_name["WraithArmBone_R"])
    hl_mn, hl_mx, hl_c = core.obj_bbox(by_name["WraithHand_L_BoneHand"])
    hr_mn, hr_mx, hr_c = core.obj_bbox(by_name["WraithHand_R_BoneHand"])

    pelvis_h = Vector((wc_c.x, wc_c.y, wc_c.z))
    spine_h = Vector(((wc_c.x + man_c.x) * 0.5, (wc_c.y + man_c.y) * 0.5, (wc_c.z + man_c.z) * 0.5))
    chest_h = Vector((man_c.x, man_c.y, man_c.z))
    neck_h = Vector((hd_c.x, hd_c.y, hd_mn.z + 0.04))
    head_h = Vector((hd_c.x, hd_c.y, hd_c.z - 0.02))
    head_t = Vector((hd_c.x, hd_c.y, hd_mx.z))

    sh_l = Vector((al_mn.x + 0.04, al_mx.y - 0.02, al_c.z + 0.02))
    el_l = Vector((al_c.x + 0.02, al_c.y, al_c.z - 0.01))
    ha_l = Vector((hl_c.x, hl_mn.y, hl_c.z))

    sh_r = Vector((ar_mx.x - 0.04, ar_mx.y - 0.02, ar_c.z + 0.02))
    el_r = Vector((ar_c.x - 0.02, ar_c.y, ar_c.z - 0.01))
    ha_r = Vector((hr_c.x, hr_mn.y, hr_c.z))

    st1_t = Vector((wc_c.x, wc_c.y - 0.01, wc_c.z * 0.54))
    st2_t = Vector((wc_c.x - 0.01, wc_c.y - 0.02, 0.05))

    bone_defs = [
        ("Root", (0, 0, 0), (0, 0, 0.12), None, False),
        ("Pelvis", pelvis_h, spine_h, "Root", False),
        ("Spine", spine_h, chest_h, "Pelvis", True),
        ("Chest", chest_h, neck_h, "Spine", True),
        ("Neck", neck_h, head_h, "Chest", True),
        ("Head", head_h, head_t, "Neck", True),
        ("UpperArm_L", sh_l, el_l, "Chest", False),
        ("Forearm_L", el_l, ha_l, "UpperArm_L", True),
        ("UpperArm_R", sh_r, el_r, "Chest", False),
        ("Forearm_R", el_r, ha_r, "UpperArm_R", True),
        ("ShroudTail_1", pelvis_h, st1_t, "Pelvis", False),
        ("ShroudTail_2", st1_t, st2_t, "ShroudTail_1", True),
    ]
    arm_obj = create_armature("RiverWraith", bone_defs)
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj)
    bsegs = get_bone_segs(arm_obj)

    for obj in meshes:
        nm = obj.name
        if nm in ("WraithVoidHead", "WraithVoidJawHollow", "WraithSpectralEye_L", "WraithSpectralEye_R"):
            set_rigid_weight(obj, "Head")
        elif nm == "WraithDeepHood":
            def _hood_w(p, z0=hd_mn.z):
                w_hd = smoothstep(z0 + 0.01, z0 + 0.12, p.z)
                return {"Head": w_hd, "Chest": 1.0 - w_hd}
            set_func_weights(obj, bn_to_idx, _hood_w)
        elif nm in ("WraithThroatBrooch", "WraithBroochGem"):
            set_rigid_weight(obj, "Chest")
        elif nm == "WraithWaistChain":
            set_rigid_weight(obj, "Pelvis")
        elif nm in ("WraithHand_L_BoneHand", "WraithHand_L_Claws", "WraithHand_L_FrostWisps"):
            set_rigid_weight(obj, "Forearm_L")
        elif nm in ("WraithHand_R_BoneHand", "WraithHand_R_Claws", "WraithHand_R_FrostWisps"):
            set_rigid_weight(obj, "Forearm_R")
        elif nm in ("WraithArmBone_L", "WraithWeepingSleeve_L", "WraithSleeveMistTrail_L"):
            def _al_w(p, y_sh=sh_l.y, y_el=el_l.y):
                w_f = 1.0 - smoothstep(y_el - 0.11, y_el + 0.09, p.y)
                w_c = smoothstep(y_sh - 0.09, y_sh + 0.04, p.y) * 0.35
                return {"Forearm_L": w_f, "UpperArm_L": max(0.0, 1.0 - w_f - w_c), "Chest": w_c}
            set_func_weights(obj, bn_to_idx, _al_w)
        elif nm in ("WraithArmBone_R", "WraithWeepingSleeve_R", "WraithSleeveMistTrail_R"):
            def _ar_w(p, y_sh=sh_r.y, y_el=el_r.y):
                w_f = 1.0 - smoothstep(y_el - 0.11, y_el + 0.09, p.y)
                w_c = smoothstep(y_sh - 0.09, y_sh + 0.04, p.y) * 0.35
                return {"Forearm_R": w_f, "UpperArm_R": max(0.0, 1.0 - w_f - w_c), "Chest": w_c}
            set_func_weights(obj, bn_to_idx, _ar_w)
        elif nm == "WraithShoulderMantle":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Spine", "Chest", "UpperArm_L", "UpperArm_R"], 0.16))
        else:
            def _shroud_w(p):
                z = p.z
                w_t2 = 1.0 - smoothstep(0.25, 0.54, z)
                w_t1 = smoothstep(0.25, 0.54, z) * (1.0 - smoothstep(0.66, 0.90, z))
                w_pel = smoothstep(0.66, 0.90, z) * (1.0 - smoothstep(0.92, 1.08, z))
                w_sp = smoothstep(0.92, 1.08, z) * (1.0 - smoothstep(1.08, 1.24, z))
                w_ch = smoothstep(1.08, 1.24, z)
                return {"ShroudTail_2": w_t2, "ShroudTail_1": w_t1, "Pelvis": w_pel, "Spine": w_sp, "Chest": w_ch}
            set_func_weights(obj, bn_to_idx, _shroud_w)

    merged = core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "RiverWraith")
    wraith_bottom = ("ShroudTail_2",)

    def _act(name, frames):
        build_action_clean(
            arm_obj, name, frames, fps=24,
            loc_bones=("Root", "Pelvis"),
            ground_meshes=merged,
            foot_bone_names=wraith_bottom,
            ground_bone="Pelvis",
        )

    # --- EXPLORE BASE: HAUNTING DRIFT (Plate 9 Col 1 Row 1!) ---
    explore_base = {
        "_GROUND": 0.12,
        "Pelvis": (2, 0, 0),
        "Spine": (2, 0, 0),
        "Chest": (3, 0, 0),
        "Head": (4, 0, 0),
        ("DIR", "UpperArm_L"): (0.34, -0.22, -0.91),
        ("DIR", "Forearm_L"): (0.28, -0.34, -0.90),
        ("DIR", "UpperArm_R"): (-0.34, -0.22, -0.91),
        ("DIR", "Forearm_R"): (-0.28, -0.34, -0.90),
        ("DIR", "ShroudTail_1"): (0.0, 0.08, -0.99),
        ("DIR", "ShroudTail_2"): (0.0, 0.12, -0.99),
    }

    # --- COMBAT BASE: FROST SCREAM (Plate 9 Col 1 Row 2!) ---
    # High spectral hover (+0.32m), hood tilted shrieking, BOTH skeletal arms symmetrically WIDE OUTWARD & forward!
    combat_base = {
        "_GROUND": 0.32,
        "Pelvis": (-4, 0, 0),
        "Spine": (-6, 0, 0),
        "Chest": (-8, 0, 0),
        "Neck": (-6, 0, 0),
        "Head": (-14, 0, 0),
        # Wide open symmetrical shrieking arms reading cleanly across the full 3/4 silhouette!
        ("DIR", "UpperArm_L"): (0.94, -0.24, -0.24),
        ("DIR", "Forearm_L"): (0.90, -0.32, 0.30),
        ("DIR", "UpperArm_R"): (-0.94, -0.24, -0.24),
        ("DIR", "Forearm_R"): (-0.90, -0.32, 0.30),
        ("DIR", "ShroudTail_1"): (0.0, 0.42, -0.91),
        ("DIR", "ShroudTail_2"): (0.0, 0.64, -0.77),
    }

    # 1. ExploreIdle (64 frames — HAUNTING DRIFT)
    exp_a = core.compose_poses(explore_base, {})
    exp_b = core.compose_poses(explore_base, {
        "_GROUND": 0.14,
        "Pelvis": (-2, 2.5, 1.5), "Spine": (-2, -1.5, 1.5), "Chest": (-2, -1.5, 2.0),
        "Head": (3, 3, 5),
        "UpperArm_L": (-4, 3, 2), "UpperArm_R": (3, -2, -2),
        "ShroudTail_1": (5, -6, -3), "ShroudTail_2": (8, -10, -4),
    })
    exp_c = core.compose_poses(explore_base, {
        "_GROUND": 0.13,
        "Pelvis": (-2, -2.5, -1.5), "Spine": (-2, 1.5, -1.5), "Chest": (-2, 1.5, -2.0),
        "Head": (3, -3, -5),
        "UpperArm_L": (3, 2, 2), "UpperArm_R": (-4, -3, -2),
        "ShroudTail_1": (4, 6, 3), "ShroudTail_2": (-6, 10, 4),
    })
    _act("ExploreIdle", [(0, exp_a), (16, exp_b), (32, exp_a), (48, exp_c), (64, exp_a)])

    # 2. ExploreWalk (24 frames — eerie calm low forward drift)
    _act("ExploreWalk", [
        (0, core.compose_poses(explore_base, {
            "_GROUND": 0.12,
            "Pelvis": (10, 3, 0), "Spine": (6, -2, 0), "Chest": (4, -2, 0), "Head": (-10, 0, 0),
            ("DIR", "ShroudTail_1"): (0.0, 0.30, -0.95),
            ("DIR", "ShroudTail_2"): (0.0, 0.48, -0.88),
        })),
        (12, core.compose_poses(explore_base, {
            "_GROUND": 0.17,
            "Pelvis": (14, -3, 0), "Spine": (8, 2, 0), "Chest": (6, 2, 0), "Head": (-14, 0, 0),
            ("DIR", "ShroudTail_1"): (0.0, 0.36, -0.93),
            ("DIR", "ShroudTail_2"): (0.0, 0.56, -0.83),
        })),
        (24, core.compose_poses(explore_base, {
            "_GROUND": 0.12,
            "Pelvis": (10, 3, 0), "Spine": (6, -2, 0), "Chest": (4, -2, 0), "Head": (-10, 0, 0),
            ("DIR", "ShroudTail_1"): (0.0, 0.30, -0.95),
            ("DIR", "ShroudTail_2"): (0.0, 0.48, -0.88),
        })),
    ])

    # 3. CombatIdle (44 frames — FROST SCREAM high hovering shriek with wide-spread claws!)
    cb_a = core.compose_poses(combat_base, {})
    cb_b = core.compose_poses(combat_base, {
        "_GROUND": 0.34,
        "Pelvis": (-3, 3, 2), "Spine": (-4, -2, 2), "Chest": (-5, -2, 3), "Head": (-6, 3, 4),
        "UpperArm_L": (-4, 5, -3), "Forearm_L": (-4, 0, 3),
        "UpperArm_R": (-4, -5, 3), "Forearm_R": (-4, 0, -3),
        "ShroudTail_1": (8, -8, -4), "ShroudTail_2": (12, -12, -6),
    })
    cb_c = core.compose_poses(combat_base, {
        "_GROUND": 0.28,
        "Pelvis": (2, -3, -2), "Spine": (2, 2, -2), "Chest": (3, 2, -3), "Head": (4, -3, -4),
        "UpperArm_L": (4, -4, 4), "UpperArm_R": (4, 4, -4),
        "ShroudTail_1": (-4, 8, 4), "ShroudTail_2": (-6, 12, 6),
    })
    _act("CombatIdle", [(0, cb_a), (11, cb_b), (22, cb_a), (33, cb_c), (44, cb_a)])

    # 4. CombatWalk (20 frames — high menacing spectral glide with claws raised & robes streaming fast behind!)
    _act("CombatWalk", [
        (0, core.compose_poses(combat_base, {
            "_GROUND": 0.32,
            "Pelvis": (16, 4, 0), "Spine": (10, -3, 0), "Chest": (8, -2, 0), "Head": (-18, 0, 0),
            ("DIR", "UpperArm_L"): (0.58, -0.78, -0.22), ("DIR", "Forearm_L"): (0.40, -0.90, 0.14),
            ("DIR", "UpperArm_R"): (-0.58, -0.78, -0.22), ("DIR", "Forearm_R"): (-0.40, -0.90, 0.14),
            ("DIR", "ShroudTail_1"): (0.0, 0.50, -0.87),
            ("DIR", "ShroudTail_2"): (0.0, 0.72, -0.69),
        })),
        (10, core.compose_poses(combat_base, {
            "_GROUND": 0.40,
            "Pelvis": (20, -4, 0), "Spine": (12, 3, 0), "Chest": (10, 2, 0), "Head": (-22, 0, 0),
            ("DIR", "UpperArm_L"): (0.52, -0.82, -0.22), ("DIR", "Forearm_L"): (0.34, -0.92, 0.16),
            ("DIR", "UpperArm_R"): (-0.52, -0.82, -0.22), ("DIR", "Forearm_R"): (-0.34, -0.92, 0.16),
            ("DIR", "ShroudTail_1"): (0.0, 0.58, -0.81),
            ("DIR", "ShroudTail_2"): (0.0, 0.78, -0.62),
        })),
        (20, core.compose_poses(combat_base, {
            "_GROUND": 0.32,
            "Pelvis": (16, 4, 0), "Spine": (10, -3, 0), "Chest": (8, -2, 0), "Head": (-18, 0, 0),
            ("DIR", "UpperArm_L"): (0.58, -0.78, -0.22), ("DIR", "Forearm_L"): (0.40, -0.90, 0.14),
            ("DIR", "UpperArm_R"): (-0.58, -0.78, -0.22), ("DIR", "Forearm_R"): (-0.40, -0.90, 0.14),
            ("DIR", "ShroudTail_1"): (0.0, 0.50, -0.87),
            ("DIR", "ShroudTail_2"): (0.0, 0.72, -0.69),
        })),
    ])

    # 5. Attack (20 frames — CHILL GRASP! Sleek horizontal phantom surge raking BOTH icy claws ahead at frame 10!)
    _act("Attack", [
        (0, combat_base),
        (5, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.14, 0.0), "_GROUND": 0.38,
            "Pelvis": (-12, 0, 0), "Spine": (-12, 0, 0), "Chest": (-14, 0, 0),
            ("DIR", "UpperArm_L"): (0.84, 0.34, 0.42), ("DIR", "Forearm_L"): (0.76, -0.20, 0.62),
            ("DIR", "UpperArm_R"): (-0.84, 0.34, 0.42), ("DIR", "Forearm_R"): (-0.76, -0.20, 0.62),
        })),
        (10, {
            ("LOC", "Pelvis"): (0.0, -0.24, 0.0),
            "_GROUND": 0.25,
            "Pelvis": (24, 0, 0),
            "Spine": (14, 0, 0),
            "Chest": (10, 0, 0),
            "Neck": (-14, 0, 0),
            "Head": (-24, 0, 0),
            ("DIR", "UpperArm_L"): (0.20, -0.97, -0.10),
            ("DIR", "Forearm_L"): (0.12, -0.99, 0.10),
            ("DIR", "UpperArm_R"): (-0.20, -0.97, -0.10),
            ("DIR", "Forearm_R"): (-0.12, -0.99, 0.10),
            ("DIR", "ShroudTail_1"): (0.0, 0.78, -0.62),
            ("DIR", "ShroudTail_2"): (0.0, 0.94, -0.34),
        }),
        (15, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, -0.10, 0.0), "_GROUND": 0.28,
            "Pelvis": (10, 0, 0), "Chest": (8, 0, 0),
        })),
        (20, combat_base),
    ])

    # 6. Cast (22 frames — Skyward Frost Wail!)
    _act("Cast", [
        (0, combat_base),
        (8, core.compose_poses(combat_base, {
            "_GROUND": 0.42,
            "Pelvis": (-10, 0, 0), "Spine": (-12, 0, 0), "Chest": (-16, 0, 0), "Head": (-24, 0, 0),
            ("DIR", "UpperArm_L"): (0.58, -0.16, 0.80), ("DIR", "Forearm_L"): (0.36, -0.24, 0.90),
            ("DIR", "UpperArm_R"): (-0.58, -0.16, 0.80), ("DIR", "Forearm_R"): (-0.36, -0.24, 0.90),
        })),
        (15, core.compose_poses(combat_base, {
            "_GROUND": 0.44,
            "Pelvis": (-12, 0, 0), "Spine": (-14, 0, 0), "Chest": (-18, 0, 0), "Head": (-28, 4, 0),
            ("DIR", "UpperArm_L"): (0.64, -0.10, 0.76), ("DIR", "Forearm_L"): (0.42, -0.18, 0.89),
            ("DIR", "UpperArm_R"): (-0.64, -0.10, 0.76), ("DIR", "Forearm_R"): (-0.42, -0.18, 0.89),
        })),
        (22, combat_base),
    ])

    # 7. Hit (12 frames)
    _act("Hit", [
        (0, combat_base),
        (3, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.14, 0.0), "_GROUND": 0.30,
            "Pelvis": (-14, 8, -8), "Spine": (-16, 8, -8), "Chest": (-18, 8, -10), "Head": (-22, -10, 12),
            "ShroudTail_1": (-16, -10, 0), "ShroudTail_2": (-20, 10, 0),
        })),
        (7, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.06, 0.0), "_GROUND": 0.30,
            "Chest": (-8, 4, -4),
        })),
        (12, combat_base),
    ])

    # 8. Death (24 frames — dissolves & crumples flat onto z=0!)
    _act("Death", [
        (0, combat_base),
        (6, core.compose_poses(combat_base, {
            ("LOC", "Pelvis"): (0.0, 0.06, 0.0), "_GROUND": 0.36,
            "Pelvis": (-16, 8, -10), "Spine": (-12, 8, -8), "Chest": (-14, 8, -10), "Head": (-22, 0, 14),
        })),
        (14, {
            ("LOC", "Pelvis"): (0.0, 0.10, -0.32),
            "Pelvis": (28, 12, -8), "Spine": (18, 6, 0), "Chest": (20, 6, 0), "Head": (24, 8, -8),
            ("DIR", "UpperArm_L"): (0.64, -0.30, -0.70), ("DIR", "Forearm_L"): (0.50, -0.50, -0.70),
            ("DIR", "UpperArm_R"): (-0.64, -0.30, -0.70), ("DIR", "Forearm_R"): (-0.50, -0.50, -0.70),
            "ShroudTail_1": (48, 0, 0), "ShroudTail_2": (24, 0, 0),
        }),
        (24, {
            ("LOC", "Pelvis"): (0.0, 0.14, -0.64),
            "Pelvis": (62, 14, -8), "Spine": (12, 4, 0), "Chest": (10, 4, 0), "Head": (12, 10, -10),
            ("DIR", "UpperArm_L"): (0.72, -0.55, -0.42), ("DIR", "Forearm_L"): (0.65, -0.70, -0.28),
            ("DIR", "UpperArm_R"): (-0.72, -0.55, -0.42), ("DIR", "Forearm_R"): (-0.65, -0.70, -0.28),
            "ShroudTail_1": (26, 0, 0), "ShroudTail_2": (8, 0, 0),
        }),
    ])

    debug_measure_bones_min_z(arm_obj, merged, "ExploreIdle", 16, ["ShroudTail_2"])
    debug_measure_bones_min_z(arm_obj, merged, "CombatIdle", 11, ["ShroudTail_2"])
    debug_measure_bones_min_z(arm_obj, merged, "CombatWalk", 0, ["ShroudTail_2"])
    debug_measure_bones_min_z(arm_obj, merged, "Attack", 10, ["ShroudTail_2"])

    qa = [
        ("ExploreIdle", 16, "explore_idle"),
        ("CombatIdle", 11, "combat_idle"),
        ("Attack", 10, "signature"),
        ("ExploreWalk", 0, "explore_walk"),
        ("Hit", 3, "hit"),
        ("CombatWalk", 0, "combat_walk"),
        ("Death", 24, "death"),
    ]
    return finish_and_qa(stem, arm_obj, qa, cam_yaw_deg=-28.0, cam_elev_deg=10.0, dist_mult=0.88)


# ---------------------------------------------------------------------------
# 6. NPC: SHEPHERD'S SHEEP FLOCK — 3 PYRENEAN SHEEP (Plate 12 Col 3)
#    21-bone multi-sheep rig (with GrazingEwe_Neck for smooth crease-free head lift!)
#    Idle = Pasture Idle (AlertEwe watching + bell bob, GrazingEwe nibbling grass, FluffyLamb cozy!)
#    Walk = Flock Trot (Synchronized lively pastoral trot across ALL 3 sheep, ALL 3 heads UP!)
#    Talk = Flock Fidget (AlertEwe lifts head ringing bell, GrazingEwe looks UP, FluffyLamb HOPS playfully!)
# ---------------------------------------------------------------------------

def rig_sheep_flock():
    stem = "npc_sheep_flock"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, _, rem_base = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    meshes, rem_tuft = remove_extra_meshes(meshes, [r"^MeadowTuft", r"^GrazingGrassTuft"])

    hoof_objs = [o for o in meshes if "Hoof" in o.name]
    H = ground_meshes_by_z(meshes, target_min_z=0.0, ref_meshes=hoof_objs)

    for o in meshes:
        if o.name in ("GrazingEwe_Head", "GrazingEwe_Ear_L", "GrazingEwe_Ear_R", "GrazingEwe_Eye_L", "GrazingEwe_Eye_R", "GrazingEwe_WoolPoll"):
            for v in o.data.vertices:
                v.co.z += 0.020
            o.data.update()

    print(f"[{stem}] removed={rem_base} base + {rem_tuft} grass tufts, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}

    def sheep_bones(prefix: str, with_neck: bool = False):
        t_mn, t_mx, t_c = core.obj_bbox(by_name[f"{prefix}_FleeceTorso"])
        n_mn, n_mx, n_c = core.obj_bbox(by_name[f"{prefix}_WoolNeck"])
        h_mn, h_mx, h_c = core.obj_bbox(by_name[f"{prefix}_Head"])
        body_h = Vector((t_c.x, t_c.y + 0.03, t_c.z))
        body_t = Vector((n_c.x, n_mx.y - 0.02, (t_c.z + n_c.z) * 0.5))
        if with_neck:
            neck_h = Vector((t_c.x, t_mn.y + 0.04, t_c.z + 0.02))
            head_h = Vector((h_c.x, h_mx.y - 0.02, h_c.z + 0.02))
            head_t = Vector((h_c.x, h_mn.y, h_c.z - 0.02))
            defs = [
                (f"{prefix}_Body", body_h, neck_h, "Root", False),
                (f"{prefix}_Neck", neck_h, head_h, f"{prefix}_Body", True),
                (f"{prefix}_Head", head_h, head_t, f"{prefix}_Neck", True),
            ]
        else:
            head_h = Vector((n_c.x, n_c.y, n_c.z))
            head_t = Vector((h_c.x, h_mn.y, h_c.z))
            defs = [
                (f"{prefix}_Body", body_h, body_t, "Root", False),
                (f"{prefix}_Head", head_h, head_t, f"{prefix}_Body", False),
            ]
        for sfx in ("FL", "FR", "BL", "BR"):
            l_mn, l_mx, l_c = core.obj_bbox(by_name[f"{prefix}_Leg_{sfx}"])
            hf_mn, hf_mx, hf_c = core.obj_bbox(by_name[f"{prefix}_Leg_{sfx}_Hoof"])
            leg_top = Vector((l_c.x, l_c.y, l_mx.z - 0.01))
            leg_bot = Vector((hf_c.x, hf_c.y, hf_mn.z + 0.01))
            defs.append((f"{prefix}_Leg_{sfx}", leg_top, leg_bot, f"{prefix}_Body", False))
        return defs

    bone_defs = [("Root", (0, 0, 0), (0, 0, 0.10), None, False)]
    bone_defs += sheep_bones("AlertEwe", with_neck=False)
    _, _, bell_c = core.obj_bbox(by_name["AlertEwe_BrassBell"])
    bone_defs.append(("AlertEwe_Bell", (bell_c.x, bell_c.y, bell_c.z + 0.05), (bell_c.x, bell_c.y, bell_c.z - 0.05), "AlertEwe_Head", False))
    bone_defs += sheep_bones("FluffyLamb", with_neck=False)
    bone_defs += sheep_bones("GrazingEwe", with_neck=True)

    arm_obj = create_armature("SheepFlock", bone_defs)
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj, include_root=False)
    bsegs = get_bone_segs(arm_obj)

    for obj in meshes:
        nm = obj.name
        prefix = nm.split("_")[0]
        body_b = f"{prefix}_Body"
        head_b = f"{prefix}_Head"

        if nm in ("AlertEwe_BrassBell", "AlertEwe_BellLoop", "AlertEwe_BellClapper"):
            set_rigid_weight(obj, "AlertEwe_Bell")
        elif nm == "AlertEwe_Collar":
            set_func_weights(obj, bn_to_idx, lambda p: {"AlertEwe_Body": 0.45, "AlertEwe_Head": 0.55})
        elif any(k in nm for k in ("_Head", "_Ear_", "_Eye_", "_WoolPoll")):
            set_rigid_weight(obj, head_b)
        elif "_Leg_" in nm:
            m_sfx = re.search(r"_Leg_(FL|FR|BL|BR)", nm)
            leg_b = f"{prefix}_Leg_{m_sfx.group(1)}" if m_sfx else body_b
            if nm.endswith("_Hoof"):
                set_rigid_weight(obj, leg_b)
            else:
                l_mn, l_mx, _ = core.obj_bbox(obj)
                def _sleg_w(p, z0=l_mn.z, z1=l_mx.z, bb=body_b, lb=leg_b):
                    t_top = smoothstep(z1 - 0.25 * (z1 - z0), z1, p.z) * 0.35
                    return {lb: 1.0 - t_top, bb: t_top}
                set_func_weights(obj, bn_to_idx, _sleg_w)
        elif "_WoolCuff_" in nm:
            m_sfx = re.search(r"_WoolCuff_(FL|FR|BL|BR)", nm)
            leg_b = f"{prefix}_Leg_{m_sfx.group(1)}" if m_sfx else body_b
            set_func_weights(obj, bn_to_idx, lambda p, bb=body_b, lb=leg_b: {bb: 0.65, lb: 0.35})
        elif nm == "GrazingEwe_WoolNeck":
            # Smooth 3-bone gradient Body -> Neck -> Head so GrazingEwe lifts head upright with ZERO dark neck crease!
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["GrazingEwe_Body", "GrazingEwe_Neck", "GrazingEwe_Head"], 0.11))
        elif nm.endswith("_WoolNeck"):
            n_mn, n_mx, _ = core.obj_bbox(obj)
            def _neck_w(p, y0=n_mn.y, y1=n_mx.y, bb=body_b, hb=head_b):
                t_hd = 1.0 - smoothstep(y0 + 0.18 * (y1 - y0), y1 - 0.18 * (y1 - y0), p.y)
                return {hb: t_hd, bb: 1.0 - t_hd}
            set_func_weights(obj, bn_to_idx, _neck_w)
        else:
            set_rigid_weight(obj, body_b)

    merged = core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "SheepFlock")
    flock_loc_bones = ("Root", "AlertEwe_Body", "FluffyLamb_Body", "GrazingEwe_Body")

    def _act(name, frames):
        build_action_clean(
            arm_obj, name, frames, fps=24,
            loc_bones=flock_loc_bones,
            ground_meshes=merged,
        )

    # 1. Idle (64 frames — Pasture Idle: ALL 12 HOOVES solidly planted on z=0.00, GrazingEwe gently nibbling grass!)
    _act("Idle", [
        (0, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
        }),
        (16, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
            "AlertEwe_Body": (-1.2, 1.0, 0),
            "AlertEwe_Head": (-5, 4, 14),
            "AlertEwe_Bell": (9, 12, 0),
            "FluffyLamb_Body": (1.2, -1.5, 0),
            "FluffyLamb_Head": (5, -5, -12),
            "GrazingEwe_Body": (1.2, 0, 0),
            "GrazingEwe_Neck": (0, 0, 3),
            "GrazingEwe_Head": (-4, 3, 5),  # peacefully nibbling grass cleanly above z=0!
        }),
        (32, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
            "AlertEwe_Body": (1.0, -1.0, 0),
            "AlertEwe_Head": (4, -2, 2),
            "AlertEwe_Bell": (-7, -8, 0),
            "FluffyLamb_Body": (-1.2, 1.5, 0),
            "FluffyLamb_Head": (-6, 5, 10),
            "GrazingEwe_Body": (-1.0, 1.0, 0),
            "GrazingEwe_Neck": (-8, 0, -2),
            "GrazingEwe_Head": (-8, -3, -5),  # gentle chew!
        }),
        (48, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
            "AlertEwe_Body": (-1.0, -1.5, 0),
            "AlertEwe_Head": (-4, -4, -14),
            "AlertEwe_Bell": (7, -10, 0),
            "FluffyLamb_Body": (1.0, 1.0, 0),
            "FluffyLamb_Head": (4, 4, 8),
            "GrazingEwe_Body": (1.0, -1.0, 0),
            "GrazingEwe_Neck": (-2, 0, -3),
            "GrazingEwe_Head": (-3, -3, -6),
        }),
        (64, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
        }),
    ])

    # 2. Walk (20 frames — Flock Trot! Lively synchronized trot across ALL 3 sheep with GrazingEwe lifting head cleanly UP!)
    def _trot_pose(sign: float, lift: float):
        a = 34.0 * sign
        b = -32.0 * sign
        al = 36.0 * sign
        bl = -34.0 * sign
        return {
            ("LOC", "AlertEwe_Body"): (0.0, 0.0, 0.015 * lift),
            ("LOC", "FluffyLamb_Body"): (0.0, 0.0, 0.022 * lift),
            ("LOC", "GrazingEwe_Body"): (0.0, 0.0, 0.015 * lift),
            "AlertEwe_Body": (3.0 * lift, 3.0 * sign, -4.0 * sign),
            "AlertEwe_Head": (-8.0, -2.0 * sign, 5.0 * sign),
            "AlertEwe_Bell": (16.0 * lift, 18.0 * sign, 0.0),
            "AlertEwe_Leg_FL": (-a, 0, 0), "AlertEwe_Leg_BR": (-a * 0.9, 0, 0),
            "AlertEwe_Leg_FR": (-b, 0, 0), "AlertEwe_Leg_BL": (-b * 0.9, 0, 0),
            "FluffyLamb_Body": (-3.0 * lift, -3.5 * sign, 5.0 * sign),
            "FluffyLamb_Head": (-10.0, 3.0 * sign, -6.0 * sign),
            "FluffyLamb_Leg_FL": (-al, 0, 0), "FluffyLamb_Leg_BR": (-al * 0.9, 0, 0),
            "FluffyLamb_Leg_FR": (-bl, 0, 0), "FluffyLamb_Leg_BL": (-bl * 0.9, 0, 0),
            # Smooth crease-free head lift across Body + Neck + Head so GrazingEwe trots proudly looking ahead!
            "GrazingEwe_Body": (-6.0, 3.0 * sign, -4.0 * sign),
            "GrazingEwe_Neck": (-38.0, 0.0, 2.0 * sign),
            "GrazingEwe_Head": (-26.0, -2.0 * sign, 4.0 * sign),
            "GrazingEwe_Leg_FL": (-a, 0, 0), "GrazingEwe_Leg_BR": (-a * 0.9, 0, 0),
            "GrazingEwe_Leg_FR": (-b, 0, 0), "GrazingEwe_Leg_BL": (-b * 0.9, 0, 0),
        }

    _act("Walk", [
        (0, _trot_pose(+1.0, 0.25)),
        (5, _trot_pose(+0.90, 1.0)),
        (10, _trot_pose(-1.0, 0.25)),
        (15, _trot_pose(-0.90, 1.0)),
        (20, _trot_pose(+1.0, 0.25)),
    ])

    # 3. Talk (44 frames — Flock Fidget: AlertEwe bleats ringing bell, GrazingEwe lifts head UP curiously, FluffyLamb HOPS playfully!)
    _act("Talk", [
        (0, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
        }),
        (7, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0.01, -0.012),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
            "AlertEwe_Body": (-2, 0, 0),
            "AlertEwe_Head": (-10, 4, 8),
            "AlertEwe_Bell": (14, 14, 0),
            "FluffyLamb_Body": (10, 0, 0),
            "FluffyLamb_Head": (-8, 0, 6),
            "FluffyLamb_Leg_FL": (-18, 0, 0), "FluffyLamb_Leg_FR": (-18, 0, 0),
            "FluffyLamb_Leg_BL": (16, 0, 0),  "FluffyLamb_Leg_BR": (16, 0, 0),
            "GrazingEwe_Body": (-4, 0, 0),
            "GrazingEwe_Neck": (-28, 0, -4),
            "GrazingEwe_Head": (-18, 3, -6),
        }),
        (14, {
            # Frame 14 sampled for talk: Lead ewe ringing bell, Grazing ewe head lifted cleanly UP, LAMB HOPPING PLAYFULLY!
            ("LOC", "AlertEwe_Body"): (0.0, 0.0, 0.0),
            ("LOC", "FluffyLamb_Body"): (-0.015, -0.065, 0.072),
            ("LOC", "GrazingEwe_Body"): (0.0, 0.0, 0.0),
            "AlertEwe_Body": (-3, 2, 2),
            "AlertEwe_Head": (-18, 6, 14),
            "AlertEwe_Bell": (24, 22, 0),
            "FluffyLamb_Body": (-14, 5, -8),
            "FluffyLamb_Head": (-14, -10, 14),
            "FluffyLamb_Leg_FL": (-38, 0, 0), "FluffyLamb_Leg_FR": (-26, 0, 0),
            "FluffyLamb_Leg_BL": (32, 0, 0),  "FluffyLamb_Leg_BR": (24, 0, 0),
            "GrazingEwe_Body": (-5, -2, -2),
            "GrazingEwe_Neck": (-42, 0, -6),
            "GrazingEwe_Head": (-28, -5, -10),
        }),
        (24, {
            ("LOC", "AlertEwe_Body"): (0.0, 0.0, 0.0),
            ("LOC", "FluffyLamb_Body"): (-0.005, -0.02, 0.0),
            ("LOC", "GrazingEwe_Body"): (0.0, 0.0, 0.0),
            "AlertEwe_Body": (-2, -2, -2),
            "AlertEwe_Head": (-12, -5, -8),
            "AlertEwe_Bell": (-18, -16, 0),
            "FluffyLamb_Body": (6, -2, 0),
            "FluffyLamb_Head": (-8, 6, -8),
            "FluffyLamb_Leg_FL": (-10, 0, 0), "FluffyLamb_Leg_FR": (-10, 0, 0),
            "GrazingEwe_Body": (-3, 2, 2),
            "GrazingEwe_Neck": (-30, 0, 4),
            "GrazingEwe_Head": (-20, 4, 8),
        }),
        (33, {
            ("LOC", "AlertEwe_Body"): (0.0, 0.0, 0.0),
            ("LOC", "FluffyLamb_Body"): (-0.01, -0.015, 0.038),
            ("LOC", "GrazingEwe_Body"): (0.0, 0.0, 0.0),
            "AlertEwe_Head": (-8, 3, 6),
            "AlertEwe_Bell": (10, 8, 0),
            "FluffyLamb_Body": (-8, -3, 5),
            "FluffyLamb_Head": (-10, 6, -6),
            "FluffyLamb_Leg_FL": (-24, 0, 0), "FluffyLamb_Leg_FR": (-18, 0, 0),
            "FluffyLamb_Leg_BL": (20, 0, 0),  "FluffyLamb_Leg_BR": (16, 0, 0),
            "GrazingEwe_Neck": (-16, 0, 0),
            "GrazingEwe_Head": (-12, 0, 0),
        }),
        (44, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
        }),
    ])

    debug_measure_bones_min_z(arm_obj, merged, "Idle", 16, ["AlertEwe_Leg_FL", "GrazingEwe_Leg_FL", "FluffyLamb_Leg_FL"])
    debug_measure_bones_min_z(arm_obj, merged, "Walk", 5, ["AlertEwe_Leg_FL", "GrazingEwe_Leg_FL", "FluffyLamb_Leg_FL"])
    debug_measure_bones_min_z(arm_obj, merged, "Talk", 14, ["AlertEwe_Leg_FL", "GrazingEwe_Leg_FL", "FluffyLamb_Leg_FL"])

    qa = [
        ("Idle", 16, "idle"),
        ("Walk", 5, "walk"),
        ("Talk", 14, "talk"),
    ]
    return finish_and_qa(stem, arm_obj, qa, cam_yaw_deg=-24.0, cam_elev_deg=14.0, dist_mult=0.95)


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

ALL_FUNCS = {
    "enemy_dire_wolf": rig_dire_wolf,
    "enemy_wild_boar": rig_wild_boar,
    "enemy_mountain_bear": rig_mountain_bear,
    "enemy_stone_gargoyle": rig_stone_gargoyle,
    "enemy_river_wraith": rig_river_wraith,
    "npc_sheep_flock": rig_sheep_flock,
}


def main():
    argv = sys.argv
    targets = []
    if "--" in argv:
        targets = [a for a in argv[argv.index("--") + 1:] if a in ALL_FUNCS]
    if not targets:
        targets = list(ALL_FUNCS.keys())

    results = []
    for name in targets:
        print("=" * 72)
        print(f"RIGGING & ANIMATING: {name}")
        res = ALL_FUNCS[name]()
        results.append(res)

    print("=" * 72)
    print("BATCH SUMMARY:")
    for r in results:
        print(f"  {r['model']:24s} | {r['kb']:6.1f} KB | clips={','.join(r['clips'])} | qa={r['qa']}")


if __name__ == "__main__":
    main()
