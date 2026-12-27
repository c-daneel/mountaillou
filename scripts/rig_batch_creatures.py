"""
MONTAILLOU: THE SEVEN HEARTHS — Non-Humanoid Creatures, Floating Enemies & Wildlife Rigging Batch
Processes all 6 models from scratch raw GLBs -> D:\\Montaillou\\models\\<name>.glb
and renders multi-frame QA contact sheets into the shared anim_qa directory.

Models:
  1. enemy_dire_wolf.glb     — Quadruped Wolf (16-bone quadruped rig, 8 clips)
  2. enemy_wild_boar.glb     — Quadruped Mountain Boar (16-bone quadruped rig, 8 clips)
  3. enemy_mountain_bear.glb — Rearing Cave Bear Miniboss (18-bone heavy beast rig, 8 clips)
  4. enemy_stone_gargoyle.glb— Winged Stone Gargoyle (22-bone winged rig, 8 clips)
  5. enemy_river_wraith.glb  — Spectral Floating Wraith (12-bone spectral rig, 8 clips)
  6. npc_sheep_flock.glb     — Shepherd's Flock of 3 Sheep (10-bone multi-sheep rig, 2 clips)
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
QA_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_qa"


# ---------------------------------------------------------------------------
# Shared Helpers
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
    """Assign normalized per-vertex weights via BMesh using weight_fn(p: Vector) -> dict[bone_name, float].
    Guarantees ZERO unweighted / neutral_bone vertices even on wide humps or long tails!"""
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
            # Fallback: bind 100% to single highest-scoring candidate bone (ZERO neutral_bone spikes!)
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


def build_action_ext(arm_obj, action_name: str, frame_poses: list, fps=24, loc_bones=("Root", "Pelvis")):
    """Like core.build_action, with configurable loc_bones for multi-actor rigs."""
    bpy.context.scene.render.fps = fps
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    act = bpy.data.actions.new(name=action_name)
    act.use_fake_user = True
    arm_obj.animation_data.action = act
    rest_mats = core._prep_pose_bones(arm_obj)

    for frame, pdict in frame_poses:
        core._reset_pose(arm_obj)
        for k, val in pdict.items():
            if isinstance(k, tuple) and k[0] == "LOC":
                core._set_char_loc(arm_obj, rest_mats, k[1], *val)
            else:
                core._set_char_rot(arm_obj, rest_mats, k, *val)
        core._key_all(arm_obj, frame, loc_bones=loc_bones)

    try:
        for layer in getattr(act, "layers", []):
            for strip in getattr(layer, "strips", []):
                for cb in getattr(strip, "channelbags", []):
                    for fc in cb.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = "BEZIER"
                            kp.handle_left_type = "AUTO_CLAMPED"
                            kp.handle_right_type = "AUTO_CLAMPED"
    except Exception:
        pass
    try:
        for fc in getattr(act, "fcurves", []):
            for kp in fc.keyframe_points:
                kp.interpolation = "BEZIER"
                kp.handle_left_type = "AUTO_CLAMPED"
                kp.handle_right_type = "AUTO_CLAMPED"
    except Exception:
        pass

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    start_f = frame_poses[0][0]
    strip = track.strips.new(action_name, start_f, act)
    strip.name = action_name
    return act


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


def finish_and_qa(model_stem: str, arm_obj, qa_samples: list):
    out_glb = os.path.join(OUT_DIR, f"{model_stem}.glb")
    core.export_animated_glb(out_glb, arm_obj, use_draco=True)
    kb = os.path.getsize(out_glb) / 1024.0
    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks] if arm_obj.animation_data else []
    qa_png = os.path.join(QA_DIR, f"qa_{model_stem}.png")
    core.render_animation_contact_sheet(arm_obj, qa_png, qa_samples, title=model_stem)
    print(f"EXPORTED: {out_glb} | {kb:.1f} KB | bones={len(arm_obj.data.bones)} | clips={clips}")
    return {"model": model_stem, "glb": out_glb, "kb": kb, "clips": clips, "qa": qa_png}


# ---------------------------------------------------------------------------
# 1. ENEMY: DIRE WOLF (Quadruped)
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
    t_mn, t_mx, t_c = core.obj_bbox(by_name["WolfTailCore"])

    pelvis_h = Vector((0.0, 0.25, torso_c.z - 0.03))
    spine_h = Vector((0.0, 0.05, torso_c.z))
    chest_h = Vector((0.0, -0.15, torso_c.z + 0.03))
    neck_h = Vector((0.005, -0.32, neck_c.z))
    head_h = Vector((0.01, -0.47, head_c.z - 0.01))
    head_t = Vector((nose_c.x * 0.5, nose_c.y, nose_c.z))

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
        "WolfHeadUpper", "WolfLowerJaw", "WolfFangs", "WolfTongue",
        "WolfMouthCavity", "WolfNosePad", "WolfEar_L", "WolfEar_R",
        "WolfEyeGlow_L", "WolfEyeGlow_R", "WolfEyeRim_L", "WolfEyeRim_R",
    }

    for obj in meshes:
        nm = obj.name
        if nm in head_rigid:
            set_rigid_weight(obj, "Head")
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
            # WolfTorso, WolfSilverBelly
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest"], 0.14))

    core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "DireWolf")

    # Animations (character space: +X=Left, -Y=Forward, +Z=Up)
    # 1. Idle (breathing, head sniff, tail sway)
    build_action_ext(arm_obj, "Idle", [
        (0, {
            ("LOC", "Pelvis"): (0, 0, 0),
            "Tail_1": (0, 0, 0), "Tail_2": (0, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0, 0, 0.012),
            "Spine": (-2.5, 0, 1.5),
            "Chest": (-3.0, 1.0, 1.5),
            "Neck": (4.0, 0, 5.0),
            "Head": (5.0, 2.0, 6.0),
            "Tail_1": (4.0, 0, 12.0),
            "Tail_2": (5.0, 0, 16.0),
        }),
        (28, {
            ("LOC", "Pelvis"): (0, 0, -0.005),
            "Spine": (1.5, 0, 0),
            "Chest": (2.0, 0, 0),
            "Neck": (7.0, 0, 0),
            "Head": (8.0, 0, 0),
            "Tail_1": (-2.0, 0, 0),
            "Tail_2": (-3.0, 0, 0),
        }),
        (42, {
            ("LOC", "Pelvis"): (0, 0, 0.010),
            "Spine": (-2.0, 0, -1.5),
            "Chest": (-2.5, -1.0, -1.5),
            "Neck": (-4.0, 0, -6.0),
            "Head": (-5.0, -2.0, -7.0),
            "Tail_1": (3.0, 0, -12.0),
            "Tail_2": (4.0, 0, -16.0),
        }),
        (56, {
            ("LOC", "Pelvis"): (0, 0, 0),
            "Tail_1": (0, 0, 0), "Tail_2": (0, 0, 0),
        }),
    ])

    # 2. Walk (genuine 4-leg diagonal trot stride!)
    # FL + BR forward (-pitch), FR + BL push back (+pitch), alternating!
    build_action_ext(arm_obj, "Walk", [
        (0, {
            ("LOC", "Pelvis"): (0, 0, -0.018),
            "Pelvis": (3, 2, -4),
            "Spine": (-2, -2, 4),
            "Chest": (2, -1, 4),
            "Neck": (-3, 0, -4),
            "Head": (-3, 0, -2),
            "Tail_1": (6, 0, 8), "Tail_2": (8, 0, 10),
            "FrontUpper_L": (-28, 0, 0), "FrontLower_L": (12, 0, 0),
            "FrontUpper_R": (26, 0, 0),  "FrontLower_R": (24, 0, 0),
            "HindUpper_R": (-26, 0, 0),  "HindLower_R": (10, 0, 0),
            "HindUpper_L": (24, 0, 0),   "HindLower_L": (22, 0, 0),
        }),
        (5, {
            ("LOC", "Pelvis"): (0, 0, 0.022),
            "Pelvis": (-2, 0, 0),
            "Spine": (2, 0, 0),
            "Chest": (-2, 0, 0),
            "Neck": (2, 0, 0),
            "Tail_1": (-3, 0, 0), "Tail_2": (-4, 0, 0),
            "FrontUpper_L": (-4, 0, 0),  "FrontLower_L": (6, 0, 0),
            "FrontUpper_R": (-10, 0, 0), "FrontLower_R": (46, 0, 0),
            "HindUpper_R": (-4, 0, 0),   "HindLower_R": (6, 0, 0),
            "HindUpper_L": (-12, 0, 0),  "HindLower_L": (42, 0, 0),
        }),
        (10, {
            ("LOC", "Pelvis"): (0, 0, -0.018),
            "Pelvis": (3, -2, 4),
            "Spine": (-2, 2, -4),
            "Chest": (2, 1, -4),
            "Neck": (-3, 0, 4),
            "Head": (-3, 0, 2),
            "Tail_1": (6, 0, -8), "Tail_2": (8, 0, -10),
            "FrontUpper_L": (26, 0, 0),  "FrontLower_L": (24, 0, 0),
            "FrontUpper_R": (-28, 0, 0), "FrontLower_R": (12, 0, 0),
            "HindUpper_R": (24, 0, 0),   "HindLower_R": (22, 0, 0),
            "HindUpper_L": (-26, 0, 0),  "HindLower_L": (10, 0, 0),
        }),
        (15, {
            ("LOC", "Pelvis"): (0, 0, 0.022),
            "Pelvis": (-2, 0, 0),
            "Spine": (2, 0, 0),
            "Chest": (-2, 0, 0),
            "Neck": (2, 0, 0),
            "Tail_1": (-3, 0, 0), "Tail_2": (-4, 0, 0),
            "FrontUpper_L": (-10, 0, 0), "FrontLower_L": (46, 0, 0),
            "FrontUpper_R": (-4, 0, 0),  "FrontLower_R": (6, 0, 0),
            "HindUpper_R": (-12, 0, 0),  "HindLower_R": (42, 0, 0),
            "HindUpper_L": (-4, 0, 0),   "HindLower_L": (6, 0, 0),
        }),
        (20, {
            ("LOC", "Pelvis"): (0, 0, -0.018),
            "Pelvis": (3, 2, -4),
            "Spine": (-2, -2, 4),
            "Chest": (2, -1, 4),
            "Neck": (-3, 0, -4),
            "Head": (-3, 0, -2),
            "Tail_1": (6, 0, 8), "Tail_2": (8, 0, 10),
            "FrontUpper_L": (-28, 0, 0), "FrontLower_L": (12, 0, 0),
            "FrontUpper_R": (26, 0, 0),  "FrontLower_R": (24, 0, 0),
            "HindUpper_R": (-26, 0, 0),  "HindLower_R": (10, 0, 0),
            "HindUpper_L": (24, 0, 0),   "HindLower_L": (22, 0, 0),
        }),
    ])

    # 3. Attack (crouch coil -> explosive forward bite/lunge!)
    attack_frames = [
        (0, {}),
        (5, {
            ("LOC", "Pelvis"): (0, 0.14, -0.09),
            "Pelvis": (-10, 0, 0),
            "Spine": (12, 0, 0),
            "Chest": (8, 0, 0),
            "Neck": (-12, 0, 0),
            "Head": (8, 0, 0),
            "Tail_1": (-10, 0, 0), "Tail_2": (-10, 0, 0),
            "FrontUpper_L": (-24, 0, 0), "FrontLower_L": (42, 0, 0),
            "FrontUpper_R": (-24, 0, 0), "FrontLower_R": (42, 0, 0),
            "HindUpper_L": (-28, 0, 0),  "HindLower_L": (46, 0, 0),
            "HindUpper_R": (-28, 0, 0),  "HindLower_R": (46, 0, 0),
        }),
        (9, {
            ("LOC", "Pelvis"): (0, -0.22, 0.08),
            "Pelvis": (10, 0, 4),
            "Spine": (-8, 0, -4),
            "Chest": (-10, 0, -6),
            "Neck": (14, 0, 6),
            "Head": (18, 6, 8),
            "Tail_1": (16, 0, -8), "Tail_2": (18, 0, -10),
            "FrontUpper_L": (-48, 6, 0), "FrontLower_L": (22, 0, 0),
            "FrontUpper_R": (-44, -6, 0),"FrontLower_R": (26, 0, 0),
            "HindUpper_L": (34, 0, 0),   "HindLower_L": (-14, 0, 0),
            "HindUpper_R": (34, 0, 0),   "HindLower_R": (-14, 0, 0),
        }),
        (13, {
            ("LOC", "Pelvis"): (0, -0.10, -0.02),
            "Pelvis": (4, 0, -4),
            "Chest": (4, 0, 4),
            "Head": (-6, -8, -10),
            "FrontUpper_L": (-14, 0, 0), "FrontLower_L": (16, 0, 0),
            "FrontUpper_R": (-10, 0, 0), "FrontLower_R": (16, 0, 0),
        }),
        (18, {}),
    ]
    build_action_ext(arm_obj, "Attack", attack_frames)
    build_action_ext(arm_obj, "Throw", attack_frames)

    # 4. Cast / UseItem (Howl head-up!)
    howl_frames = [
        (0, {}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.06, -0.04),
            "Pelvis": (-14, 0, 0),
            "Spine": (-8, 0, 0),
            "Chest": (-10, 0, 0),
            "Neck": (-24, 0, 0),
            "Head": (-26, 0, 0),
            "Tail_1": (-16, 0, 0), "Tail_2": (-14, 0, 0),
            "FrontUpper_L": (-8, 0, 0), "FrontLower_L": (8, 0, 0),
            "FrontUpper_R": (-8, 0, 0), "FrontLower_R": (8, 0, 0),
            "HindUpper_L": (-14, 0, 0), "HindLower_L": (26, 0, 0),
            "HindUpper_R": (-14, 0, 0), "HindLower_R": (26, 0, 0),
        }),
        (15, {
            ("LOC", "Pelvis"): (0, 0.05, -0.03),
            "Pelvis": (-12, 0, 0),
            "Spine": (-10, 0, 0),
            "Chest": (-12, 0, 0),
            "Neck": (-28, 0, 4),
            "Head": (-30, 0, 4),
            "Tail_1": (-18, 0, -6), "Tail_2": (-16, 0, -8),
            "FrontUpper_L": (-10, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (-10, 0, 0), "FrontLower_R": (10, 0, 0),
            "HindUpper_L": (-12, 0, 0), "HindLower_L": (24, 0, 0),
            "HindUpper_R": (-12, 0, 0), "HindLower_R": (24, 0, 0),
        }),
        (22, {}),
    ]
    build_action_ext(arm_obj, "Cast", howl_frames)
    build_action_ext(arm_obj, "UseItem", howl_frames)

    # 5. Hit (flinch recoil)
    build_action_ext(arm_obj, "Hit", [
        (0, {}),
        (3, {
            ("LOC", "Pelvis"): (0, 0.11, -0.04),
            "Pelvis": (-8, 6, -6),
            "Spine": (-10, 6, -6),
            "Chest": (-12, 6, -8),
            "Neck": (-14, -8, 12),
            "Head": (-12, -10, 14),
            "Tail_1": (-14, 0, 12),
            "FrontUpper_L": (-18, 0, 0), "FrontLower_L": (28, 0, 0),
            "FrontUpper_R": (-14, 0, 0), "FrontLower_R": (24, 0, 0),
        }),
        (7, {
            ("LOC", "Pelvis"): (0, 0.04, -0.01),
            "Chest": (-5, 3, -3),
            "Head": (-6, -4, 6),
        }),
        (11, {}),
    ])

    # 6. Death (collapse onto side cleanly on z=0)
    build_action_ext(arm_obj, "Death", [
        (0, {}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.08, -0.08),
            "Pelvis": (-10, 18, -6),
            "Spine": (-8, 8, 0),
            "Chest": (-10, 10, 0),
            "Neck": (-10, -8, 10),
            "Head": (12, -10, 14),
            "FrontUpper_L": (-18, 10, 0), "FrontLower_L": (36, 0, 0),
            "FrontUpper_R": (12, -10, 0), "FrontLower_R": (28, 0, 0),
            "HindUpper_L": (-16, 10, 0),  "HindLower_L": (34, 0, 0),
            "HindUpper_R": (10, -10, 0),  "HindLower_R": (26, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0.04, 0.12, -0.26),
            "Pelvis": (4, 62, -6),
            "Spine": (6, 8, 0),
            "Chest": (8, 8, 0),
            "Neck": (14, 10, -8),
            "Head": (18, 12, -10),
            "Tail_1": (-8, 12, 10), "Tail_2": (-6, 10, 14),
            "FrontUpper_L": (-12, 14, 0), "FrontLower_L": (24, 0, 0),
            "FrontUpper_R": (18, -14, 0), "FrontLower_R": (18, 0, 0),
            "HindUpper_L": (-10, 14, 0),  "HindLower_L": (22, 0, 0),
            "HindUpper_R": (16, -12, 0),  "HindLower_R": (18, 0, 0),
        }),
        (22, {
            ("LOC", "Pelvis"): (0.06, 0.14, -0.33),
            "Pelvis": (2, 82, -6),
            "Spine": (4, 4, 0),
            "Chest": (4, 4, 0),
            "Neck": (10, 8, -10),
            "Head": (14, 8, -12),
            "Tail_1": (-6, 8, 14), "Tail_2": (-4, 6, 16),
            "FrontUpper_L": (-18, 10, 0), "FrontLower_L": (16, 0, 0),
            "FrontUpper_R": (22, -8, 0),  "FrontLower_R": (14, 0, 0),
            "HindUpper_L": (-14, 10, 0),  "HindLower_L": (16, 0, 0),
            "HindUpper_R": (20, -8, 0),   "HindLower_R": (14, 0, 0),
        }),
    ])

    qa = [
        ("Idle", 0, "Idle0"), ("Idle", 14, "Idle14"),
        ("Walk", 0, "Walk0"), ("Walk", 5, "Walk5"), ("Walk", 10, "Walk10"),
        ("Attack", 5, "AtkCoil"), ("Attack", 9, "AtkLunge"),
        ("Cast", 15, "Howl"), ("Hit", 3, "Hit"),
        ("Death", 14, "DeathMid"), ("Death", 22, "DeathEnd"),
    ]
    return finish_and_qa(stem, arm_obj, qa)


# ---------------------------------------------------------------------------
# 2. ENEMY: WILD BOAR (Quadruped Mountain Boar)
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
            # BoarBody & BoarDorsalBristles: smooth Y-axis anatomical gradient Pelvis -> Spine -> Chest -> Neck -> Head!
            def _boar_body_w(p):
                y = p.y
                # Map front snout/face firmly onto Head so tusks/snout/face move as one solid piece!
                w_head = 1.0 - smoothstep(-0.24, -0.17, y)
                w_neck = smoothstep(-0.24, -0.17, y) * (1.0 - smoothstep(-0.17, -0.09, y))
                w_chest = smoothstep(-0.17, -0.09, y) * (1.0 - smoothstep(-0.07, 0.05, y))
                w_spine = smoothstep(-0.07, 0.05, y) * (1.0 - smoothstep(0.07, 0.20, y))
                w_pelvis = smoothstep(0.07, 0.20, y)
                return {"Pelvis": w_pelvis, "Spine": w_spine, "Chest": w_chest, "Neck": w_neck, "Head": w_head}
            set_func_weights(obj, bn_to_idx, _boar_body_w)

    core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "WildBoar")

    # 1. Idle (snorting / head bob / brisk tail flick)
    build_action_ext(arm_obj, "Idle", [
        (0, {}),
        (14, {
            ("LOC", "Pelvis"): (0, 0, 0.010),
            "Spine": (-2, 0, 0),
            "Chest": (-3, 1, 0),
            "Neck": (5, 0, 3),
            "Head": (8, 0, 4),
            "Tail_1": (8, 0, 14), "Tail_2": (10, 0, 18),
        }),
        (28, {
            ("LOC", "Pelvis"): (0, 0, -0.008),
            "Spine": (2, 0, 0),
            "Chest": (2, 0, 0),
            "Neck": (-4, 0, -2),
            "Head": (-6, 0, -3),
            "Tail_1": (-4, 0, -10), "Tail_2": (-6, 0, -14),
        }),
        (42, {
            ("LOC", "Pelvis"): (0, 0, 0.012),
            "Chest": (-2, -1, 0),
            "Neck": (6, 0, -4),
            "Head": (9, -2, -5),
            "Tail_1": (6, 0, 12), "Tail_2": (8, 0, 16),
        }),
        (56, {}),
    ])

    # 2. Walk (charging trot!)
    build_action_ext(arm_obj, "Walk", [
        (0, {
            ("LOC", "Pelvis"): (0, 0, -0.016),
            "Pelvis": (4, 3, -4),
            "Spine": (-2, -2, 4),
            "Chest": (4, -2, 4),
            "Neck": (5, 0, -4),
            "Head": (6, 0, -2),
            "Tail_1": (12, 0, 10), "Tail_2": (14, 0, 14),
            "FrontUpper_L": (-28, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (26, 0, 0),  "FrontLower_R": (24, 0, 0),
            "HindUpper_R": (-24, 0, 0),  "HindLower_R": (10, 0, 0),
            "HindUpper_L": (24, 0, 0),   "HindLower_L": (22, 0, 0),
        }),
        (5, {
            ("LOC", "Pelvis"): (0, 0, 0.020),
            "Pelvis": (-3, 0, 0),
            "Chest": (-2, 0, 0),
            "Neck": (4, 0, 0),
            "Head": (4, 0, 0),
            "Tail_1": (4, 0, 0), "Tail_2": (6, 0, 0),
            "FrontUpper_L": (-4, 0, 0),  "FrontLower_L": (6, 0, 0),
            "FrontUpper_R": (-10, 0, 0), "FrontLower_R": (42, 0, 0),
            "HindUpper_R": (-4, 0, 0),   "HindLower_R": (6, 0, 0),
            "HindUpper_L": (-10, 0, 0),  "HindLower_L": (40, 0, 0),
        }),
        (9, {
            ("LOC", "Pelvis"): (0, 0, -0.016),
            "Pelvis": (4, -3, 4),
            "Spine": (-2, 2, -4),
            "Chest": (4, 2, -4),
            "Neck": (5, 0, 4),
            "Head": (6, 0, 2),
            "Tail_1": (12, 0, -10), "Tail_2": (14, 0, -14),
            "FrontUpper_L": (26, 0, 0),  "FrontLower_L": (24, 0, 0),
            "FrontUpper_R": (-28, 0, 0), "FrontLower_R": (10, 0, 0),
            "HindUpper_R": (24, 0, 0),   "HindLower_R": (22, 0, 0),
            "HindUpper_L": (-24, 0, 0),  "HindLower_L": (10, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0, 0, 0.020),
            "Pelvis": (-3, 0, 0),
            "Chest": (-2, 0, 0),
            "Neck": (4, 0, 0),
            "Head": (4, 0, 0),
            "Tail_1": (4, 0, 0), "Tail_2": (6, 0, 0),
            "FrontUpper_L": (-10, 0, 0), "FrontLower_L": (42, 0, 0),
            "FrontUpper_R": (-4, 0, 0),  "FrontLower_R": (6, 0, 0),
            "HindUpper_R": (-10, 0, 0),  "HindLower_R": (40, 0, 0),
            "HindUpper_L": (-4, 0, 0),   "HindLower_L": (6, 0, 0),
        }),
        (18, {
            ("LOC", "Pelvis"): (0, 0, -0.016),
            "Pelvis": (4, 3, -4),
            "Spine": (-2, -2, 4),
            "Chest": (4, -2, 4),
            "Neck": (5, 0, -4),
            "Head": (6, 0, -2),
            "Tail_1": (12, 0, 10), "Tail_2": (14, 0, 14),
            "FrontUpper_L": (-28, 0, 0), "FrontLower_L": (10, 0, 0),
            "FrontUpper_R": (26, 0, 0),  "FrontLower_R": (24, 0, 0),
            "HindUpper_R": (-24, 0, 0),  "HindLower_R": (10, 0, 0),
            "HindUpper_L": (24, 0, 0),   "HindLower_L": (22, 0, 0),
        }),
    ])

    # 3. Attack / Throw (lowered tusk gore-charge -> explosive upward toss!)
    gore_frames = [
        (0, {}),
        (5, {
            ("LOC", "Pelvis"): (0, 0.12, -0.06),
            "Pelvis": (6, 0, 0),
            "Spine": (6, 0, 0),
            "Chest": (8, 0, 0),
            "Neck": (14, 0, 0),
            "Head": (18, 0, 0),
            "Tail_1": (16, 0, 0),
            "FrontUpper_L": (-16, 0, 0), "FrontLower_L": (32, 0, 0),
            "FrontUpper_R": (-16, 0, 0), "FrontLower_R": (32, 0, 0),
            "HindUpper_L": (-20, 0, 0),  "HindLower_L": (34, 0, 0),
            "HindUpper_R": (-20, 0, 0),  "HindLower_R": (34, 0, 0),
        }),
        (8, {
            ("LOC", "Pelvis"): (0, -0.18, -0.02),
            "Pelvis": (8, 0, 0),
            "Spine": (6, 0, 0),
            "Chest": (6, 0, 0),
            "Neck": (10, 0, 4),
            "Head": (16, 4, 6),
            "FrontUpper_L": (-34, 0, 0), "FrontLower_L": (12, 0, 0),
            "FrontUpper_R": (24, 0, 0),  "FrontLower_R": (20, 0, 0),
            "HindUpper_L": (26, 0, 0),   "HindLower_L": (-8, 0, 0),
            "HindUpper_R": (26, 0, 0),   "HindLower_R": (-8, 0, 0),
        }),
        (12, {
            ("LOC", "Pelvis"): (0, -0.14, 0.05),
            "Pelvis": (-10, 0, -4),
            "Spine": (-8, 0, -4),
            "Chest": (-12, 0, -6),
            "Neck": (-18, -4, -6),
            "Head": (-28, -8, -8),
            "Tail_1": (22, 0, -14), "Tail_2": (20, 0, -16),
            "FrontUpper_L": (-28, 0, 0), "FrontLower_L": (18, 0, 0),
            "FrontUpper_R": (-24, 0, 0), "FrontLower_R": (18, 0, 0),
            "HindUpper_L": (14, 0, 0),   "HindLower_L": (10, 0, 0),
            "HindUpper_R": (14, 0, 0),   "HindLower_R": (10, 0, 0),
        }),
        (18, {}),
    ]
    build_action_ext(arm_obj, "Attack", gore_frames)
    build_action_ext(arm_obj, "Throw", gore_frames)

    # 4. Cast / UseItem (bristling hoof paw & snort toss)
    snort_frames = [
        (0, {}),
        (5, {
            ("LOC", "Pelvis"): (0, 0.02, -0.02),
            "Chest": (6, 4, 0),
            "Neck": (12, 0, 0),
            "Head": (14, 0, 0),
            "FrontUpper_L": (-34, 0, 0), "FrontLower_L": (46, 0, 0),
            "Tail_1": (20, 0, 14), "Tail_2": (18, 0, 16),
        }),
        (10, {
            ("LOC", "Pelvis"): (0, 0.0, 0.02),
            "Chest": (-6, -2, 0),
            "Neck": (-14, 0, 6),
            "Head": (-22, 4, 8),
            "FrontUpper_L": (10, 0, 0), "FrontLower_L": (10, 0, 0),
            "Tail_1": (22, 0, -14), "Tail_2": (20, 0, -16),
        }),
        (15, {
            ("LOC", "Pelvis"): (0, 0.0, 0.01),
            "Neck": (-10, 0, -6),
            "Head": (-16, -4, -8),
            "FrontUpper_R": (-28, 0, 0), "FrontLower_R": (40, 0, 0),
        }),
        (20, {}),
    ]
    build_action_ext(arm_obj, "Cast", snort_frames)
    build_action_ext(arm_obj, "UseItem", snort_frames)

    # 5. Hit
    build_action_ext(arm_obj, "Hit", [
        (0, {}),
        (3, {
            ("LOC", "Pelvis"): (0, 0.10, -0.03),
            "Pelvis": (-8, -6, 6),
            "Chest": (-10, -6, 8),
            "Neck": (-12, 8, -10),
            "Head": (-14, 10, -12),
            "FrontUpper_L": (-16, 0, 0), "FrontLower_L": (24, 0, 0),
            "FrontUpper_R": (-14, 0, 0), "FrontLower_R": (22, 0, 0),
        }),
        (7, {
            ("LOC", "Pelvis"): (0, 0.04, -0.01),
            "Chest": (-4, -2, 3),
            "Head": (-6, 4, -5),
        }),
        (11, {}),
    ])

    # 6. Death (collapse onto side cleanly on z=0)
    build_action_ext(arm_obj, "Death", [
        (0, {}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.06, -0.06),
            "Pelvis": (-8, -18, 6),
            "Chest": (-8, -10, 6),
            "Head": (-12, 10, -10),
            "FrontUpper_L": (12, 8, 0),  "FrontLower_L": (26, 0, 0),
            "FrontUpper_R": (-16, -8, 0),"FrontLower_R": (32, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (-0.04, 0.10, -0.20),
            "Pelvis": (4, -64, 6),
            "Chest": (6, -8, 0),
            "Head": (12, -10, 8),
            "FrontUpper_L": (18, 12, 0),  "FrontLower_L": (16, 0, 0),
            "FrontUpper_R": (-14, -12, 0),"FrontLower_R": (20, 0, 0),
            "HindUpper_L": (16, 10, 0),   "HindLower_L": (14, 0, 0),
            "HindUpper_R": (-12, -10, 0), "HindLower_R": (18, 0, 0),
        }),
        (22, {
            ("LOC", "Pelvis"): (-0.06, 0.12, -0.26),
            "Pelvis": (2, -84, 6),
            "Chest": (4, -4, 0),
            "Head": (10, -8, 10),
            "Tail_1": (-6, -8, -12),
            "FrontUpper_L": (22, 8, 0),  "FrontLower_L": (12, 0, 0),
            "FrontUpper_R": (-16, -8, 0),"FrontLower_R": (16, 0, 0),
            "HindUpper_L": (18, 8, 0),   "HindLower_L": (12, 0, 0),
            "HindUpper_R": (-14, -8, 0), "HindLower_R": (14, 0, 0),
        }),
    ])

    qa = [
        ("Idle", 0, "Idle0"), ("Idle", 14, "Idle14"),
        ("Walk", 0, "Walk0"), ("Walk", 5, "Walk5"), ("Walk", 9, "Walk9"),
        ("Attack", 5, "AtkLow"), ("Attack", 12, "AtkToss"),
        ("Cast", 10, "Snort"), ("Hit", 3, "Hit"),
        ("Death", 14, "DeathMid"), ("Death", 22, "DeathEnd"),
    ]
    return finish_and_qa(stem, arm_obj, qa)


# ---------------------------------------------------------------------------
# 3. ENEMY: MOUNTAIN BEAR (Massive Rearing Cave Bear Miniboss)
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
    _, _, fl_c = core.obj_bbox(by_name["BearHindLeg_L_Foot"])
    _, _, fr_c = core.obj_bbox(by_name["BearHindLeg_R_Foot"])
    hl_mn, hl_mx, hl_c = core.obj_bbox(by_name["BearHindLeg_L"])
    hr_mn, hr_mx, hr_c = core.obj_bbox(by_name["BearHindLeg_R"])
    al_mn, al_mx, al_c = core.obj_bbox(by_name["BearArm_L"])
    ar_mn, ar_mx, ar_c = core.obj_bbox(by_name["BearArm_R"])
    pl_mn, pl_mx, pl_c = core.obj_bbox(by_name["BearArm_L_Paw"])
    pr_mn, pr_mx, pr_c = core.obj_bbox(by_name["BearArm_R_Paw"])

    pelvis_h = Vector((t_c.x, t_c.y + 0.02, t_mn.z + 0.22))
    spine_h = Vector((t_c.x, t_c.y + 0.01, t_mn.z + 0.52))
    chest_h = Vector((t_c.x, t_c.y - 0.02, t_mn.z + 0.84))
    neck_h = Vector((t_c.x, -0.08, t_mx.z - 0.16))
    head_h = Vector((head_c.x, head_c.y + 0.08, head_c.z - 0.02))
    head_t = Vector((nose_c.x, nose_c.y, nose_c.z))

    # Arms fitted directly to the asymmetric rearing bear arms!
    sh_l = Vector((al_mn.x + 0.06, 0.02, al_mn.z + 0.22))
    el_l = Vector((al_mx.x - 0.08, al_c.y, al_c.z + 0.04))
    wr_l = Vector((pl_c.x, pl_mx.y - 0.04, pl_c.z - 0.02))
    ha_l = Vector((pl_c.x - 0.04, pl_mn.y - 0.04, pl_c.z))

    sh_r = Vector((ar_mx.x - 0.06, 0.02, ar_mx.z - 0.14))
    el_r = Vector((ar_mn.x + 0.08, ar_c.y, ar_c.z - 0.04))
    wr_r = Vector((pr_c.x, pr_mx.y - 0.04, pr_c.z))
    ha_r = Vector((pr_c.x + 0.04, pr_mn.y - 0.04, pr_c.z - 0.03))

    # Hind legs
    hip_l = Vector((hl_c.x, hl_c.y + 0.06, hl_mx.z - 0.08))
    knee_l = Vector((hl_c.x + 0.03, hl_c.y - 0.06, (hl_mn.z + hl_mx.z) * 0.5))
    ank_l = Vector((fl_c.x, fl_c.y + 0.03, 0.06))
    toe_l = Vector((fl_c.x, fl_c.y - 0.12, 0.04))

    hip_r = Vector((hr_c.x, hr_c.y + 0.06, hr_mx.z - 0.08))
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
        "BearHeadUpper", "BearLowerJaw", "BearFangs", "BearMawThroat",
        "BearMuzzleTone", "BearNosePad", "BearTongue", "BearUpperPalate",
        "BearBrowRidge_L", "BearBrowRidge_R", "BearEarInner_L", "BearEarInner_R",
        "BearEarOuter_L", "BearEarOuter_R", "BearEyeGlow_L", "BearEyeGlow_R",
        "BearEyeSocket_L", "BearEyeSocket_R",
    }

    for obj in meshes:
        nm = obj.name
        if nm in head_rigid:
            set_rigid_weight(obj, "Head")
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
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "UpperArm_L", "Forearm_L", "Hand_L"], 0.14))
        elif nm == "BearArm_R":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "UpperArm_R", "Forearm_R", "Hand_R"], 0.14))
        elif nm == "BearHindLeg_L":
            def _bl_w(p, k_z=knee_l.z, h_z=hip_l.z):
                w_sh = 1.0 - smoothstep(k_z - 0.08, k_z + 0.08, p.z)
                w_p = smoothstep(h_z - 0.06, h_z + 0.10, p.z) * 0.5
                return {"Shin_L": w_sh, "Thigh_L": max(0.0, 1.0 - w_sh - w_p), "Pelvis": w_p}
            set_func_weights(obj, bn_to_idx, _bl_w)
        elif nm == "BearHindLeg_R":
            def _br_w(p, k_z=knee_r.z, h_z=hip_r.z):
                w_sh = 1.0 - smoothstep(k_z - 0.08, k_z + 0.08, p.z)
                w_p = smoothstep(h_z - 0.06, h_z + 0.10, p.z) * 0.5
                return {"Shin_R": w_sh, "Thigh_R": max(0.0, 1.0 - w_sh - w_p), "Pelvis": w_p}
            set_func_weights(obj, bn_to_idx, _br_w)
        elif nm in ("BearBriarVines", "BearBriarThorns"):
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Spine", "Chest", "UpperArm_L", "UpperArm_R"], 0.16))
        elif nm == "BearNeck":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Chest", "Neck", "Head"], 0.14))
        else:
            # BearTorso, BearShoulderRuff, BearCorruptionScars, BearCorruptionGlow
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest", "Neck"], 0.28))

    core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "MountainBear")

    # 1. Idle (massive breathing, heavy swaying roar stance)
    build_action_ext(arm_obj, "Idle", [
        (0, {}),
        (14, {
            ("LOC", "Pelvis"): (0.02, 0, 0.025),
            "Pelvis": (-2, 2.5, 2),
            "Spine": (-3, -1.5, 2),
            "Chest": (-4, -1.5, 3),
            "Head": (-5, 2, -4),
            "UpperArm_L": (-6, 5, 0), "Forearm_L": (-5, 0, 4),
            "UpperArm_R": (-8, -5, 0), "Forearm_R": (-6, 0, -4),
        }),
        (28, {
            ("LOC", "Pelvis"): (0, 0, -0.01),
            "Spine": (2, 0, 0),
            "Chest": (2, 0, 0),
            "Head": (3, 0, 0),
        }),
        (42, {
            ("LOC", "Pelvis"): (-0.02, 0, 0.022),
            "Pelvis": (-2, -2.5, -2),
            "Spine": (-3, 1.5, -2),
            "Chest": (-4, 1.5, -3),
            "Head": (-4, -2, 4),
            "UpperArm_L": (4, -3, 0), "Forearm_L": (4, 0, -3),
            "UpperArm_R": (-4, 3, 0), "Forearm_R": (-4, 0, 3),
        }),
        (56, {}),
    ])

    # 2. Walk (heavy lumbering bipedal bear stride!)
    build_action_ext(arm_obj, "Walk", [
        (0, {
            ("LOC", "Pelvis"): (-0.04, 0, -0.03),
            "Pelvis": (6, 6, 8),
            "Spine": (4, -4, -6),
            "Chest": (4, -4, -8),
            "Head": (-6, 0, 4),
            "Thigh_L": (-22, 0, 0), "Shin_L": (14, 0, 0), "Foot_L": (-8, 0, 0),
            "Thigh_R": (20, 0, 0),  "Shin_R": (18, 0, 0), "Foot_R": (10, 0, 0),
            "UpperArm_L": (16, 4, -8),  "Forearm_L": (-8, 0, 0),
            "UpperArm_R": (-18, -4, 8), "Forearm_R": (-10, 0, 0),
        }),
        (6, {
            ("LOC", "Pelvis"): (0.03, 0, 0.03),
            "Pelvis": (4, -2, 0),
            "Spine": (3, 2, 0),
            "Chest": (3, 2, 0),
            "Thigh_L": (-4, 0, 0),  "Shin_L": (8, 0, 0),
            "Thigh_R": (-12, 0, 0), "Shin_R": (40, 0, 0), "Foot_R": (-10, 0, 0),
            "UpperArm_L": (0, 0, 0), "UpperArm_R": (0, 0, 0),
        }),
        (12, {
            ("LOC", "Pelvis"): (0.04, 0, -0.03),
            "Pelvis": (6, -6, -8),
            "Spine": (4, 4, 6),
            "Chest": (4, 4, 8),
            "Head": (-6, 0, -4),
            "Thigh_L": (20, 0, 0),  "Shin_L": (18, 0, 0), "Foot_L": (10, 0, 0),
            "Thigh_R": (-22, 0, 0), "Shin_R": (14, 0, 0), "Foot_R": (-8, 0, 0),
            "UpperArm_L": (-18, 4, 8),  "Forearm_L": (-10, 0, 0),
            "UpperArm_R": (16, -4, -8), "Forearm_R": (-8, 0, 0),
        }),
        (18, {
            ("LOC", "Pelvis"): (-0.03, 0, 0.03),
            "Pelvis": (4, 2, 0),
            "Spine": (3, -2, 0),
            "Chest": (3, -2, 0),
            "Thigh_L": (-12, 0, 0), "Shin_L": (40, 0, 0), "Foot_L": (-10, 0, 0),
            "Thigh_R": (-4, 0, 0),  "Shin_R": (8, 0, 0),
            "UpperArm_L": (0, 0, 0), "UpperArm_R": (0, 0, 0),
        }),
        (24, {
            ("LOC", "Pelvis"): (-0.04, 0, -0.03),
            "Pelvis": (6, 6, 8),
            "Spine": (4, -4, -6),
            "Chest": (4, -4, -8),
            "Head": (-6, 0, 4),
            "Thigh_L": (-22, 0, 0), "Shin_L": (14, 0, 0), "Foot_L": (-8, 0, 0),
            "Thigh_R": (20, 0, 0),  "Shin_R": (18, 0, 0), "Foot_R": (10, 0, 0),
            "UpperArm_L": (16, 4, -8),  "Forearm_L": (-8, 0, 0),
            "UpperArm_R": (-18, -4, 8), "Forearm_R": (-10, 0, 0),
        }),
    ])

    # 3. Attack / Throw (MASSIVE double-claw overhead slam!)
    slam_frames = [
        (0, {}),
        (7, {
            ("LOC", "Pelvis"): (0, 0.08, 0.05),
            "Pelvis": (-8, 0, 0),
            "Spine": (-12, 0, 0),
            "Chest": (-16, 0, 0),
            "Neck": (-10, 0, 0),
            "Head": (-18, 0, 0),
            "UpperArm_L": (-28, 18, -14), "Forearm_L": (-18, 0, -10),
            "UpperArm_R": (-54, -22, 14), "Forearm_R": (-28, 0, 10),
        }),
        (12, {
            ("LOC", "Pelvis"): (0, -0.18, -0.12),
            "Pelvis": (14, 0, 0),
            "Spine": (18, 0, 0),
            "Chest": (22, 0, 0),
            "Neck": (10, 0, 0),
            "Head": (12, 0, 0),
            "Thigh_L": (-18, 0, 0), "Shin_L": (28, 0, 0),
            "Thigh_R": (-16, 0, 0), "Shin_R": (26, 0, 0),
            "UpperArm_L": (54, -12, 18), "Forearm_L": (22, 0, 14), "Hand_L": (16, 0, 0),
            "UpperArm_R": (36, 12, -18), "Forearm_R": (20, 0, -14), "Hand_R": (16, 0, 0),
        }),
        (16, {
            ("LOC", "Pelvis"): (0, -0.14, -0.10),
            "Pelvis": (10, 0, 0),
            "Spine": (12, 0, 0),
            "Chest": (14, 0, 0),
            "Thigh_L": (-12, 0, 0), "Shin_L": (20, 0, 0),
            "Thigh_R": (-10, 0, 0), "Shin_R": (18, 0, 0),
            "UpperArm_L": (42, -8, 12), "Forearm_L": (14, 0, 10),
            "UpperArm_R": (28, 8, -12), "Forearm_R": (12, 0, -10),
        }),
        (22, {}),
    ]
    build_action_ext(arm_obj, "Attack", slam_frames)
    build_action_ext(arm_obj, "Throw", slam_frames)

    # 4. Cast / UseItem (Roaring intimidation!)
    roar_frames = [
        (0, {}),
        (7, {
            ("LOC", "Pelvis"): (0, 0.04, 0.06),
            "Pelvis": (-6, 0, 0),
            "Spine": (-10, 0, 0),
            "Chest": (-16, 0, 0),
            "Neck": (-14, 0, 0),
            "Head": (-26, 0, 0),
            "UpperArm_L": (-16, 26, -24), "Forearm_L": (-10, 12, -16),
            "UpperArm_R": (-38, -28, 24), "Forearm_R": (-14, -12, 16),
        }),
        (16, {
            ("LOC", "Pelvis"): (0, 0.02, 0.07),
            "Pelvis": (-8, 0, 0),
            "Spine": (-12, 0, 0),
            "Chest": (-18, 0, 4),
            "Neck": (-16, 0, -4),
            "Head": (-30, 6, -6),
            "UpperArm_L": (-20, 30, -28), "Forearm_L": (-12, 14, -18),
            "UpperArm_R": (-42, -32, 28), "Forearm_R": (-16, -14, 18),
        }),
        (24, {}),
    ]
    build_action_ext(arm_obj, "Cast", roar_frames)
    build_action_ext(arm_obj, "UseItem", roar_frames)

    # 5. Hit
    build_action_ext(arm_obj, "Hit", [
        (0, {}),
        (4, {
            ("LOC", "Pelvis"): (0, 0.14, -0.05),
            "Pelvis": (-10, 5, -6),
            "Spine": (-14, 6, -8),
            "Chest": (-16, 6, -10),
            "Head": (-18, -8, 12),
            "UpperArm_L": (-16, 18, -14),
            "UpperArm_R": (-20, -18, 14),
        }),
        (8, {
            ("LOC", "Pelvis"): (0, 0.06, -0.02),
            "Spine": (-6, 3, -3),
            "Chest": (-8, 3, -4),
        }),
        (12, {}),
    ])

    # 6. Death (massive collapse onto back/side cleanly on z=0)
    build_action_ext(arm_obj, "Death", [
        (0, {}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.10, -0.08),
            "Pelvis": (-14, 6, -8),
            "Spine": (-12, 6, -6),
            "Chest": (-14, 8, -8),
            "Head": (-20, -10, 12),
            "Thigh_L": (-16, 0, 0), "Shin_L": (26, 0, 0),
            "Thigh_R": (-14, 0, 0), "Shin_R": (24, 0, 0),
            "UpperArm_L": (12, 20, -14), "UpperArm_R": (-12, -20, 14),
        }),
        (14, {
            ("LOC", "Pelvis"): (0.04, 0.24, -0.26),
            "Pelvis": (-46, 14, -10),
            "Spine": (-10, 6, -4),
            "Chest": (-8, 6, -6),
            "Head": (-14, -10, 10),
            "Thigh_L": (-36, 10, 0), "Shin_L": (56, 0, 0),
            "Thigh_R": (-32, -10, 0), "Shin_R": (50, 0, 0),
            "UpperArm_L": (28, 32, -14), "UpperArm_R": (12, -32, 14),
        }),
        (24, {
            ("LOC", "Pelvis"): (0.08, 0.42, -0.36),
            "Pelvis": (-76, 16, -10),
            "Spine": (-4, 4, -4),
            "Chest": (-4, 4, -4),
            "Head": (-8, -12, 12),
            "Thigh_L": (-12, 12, 0), "Shin_L": (24, 0, 0),
            "Thigh_R": (-8, -12, 0), "Shin_R": (20, 0, 0),
            "UpperArm_L": (42, 34, -16), "Forearm_L": (14, 0, 0),
            "UpperArm_R": (20, -34, 16), "Forearm_R": (12, 0, 0),
        }),
    ])

    qa = [
        ("Idle", 0, "Idle0"), ("Idle", 14, "Idle14"),
        ("Walk", 0, "Walk0"), ("Walk", 6, "Walk6"), ("Walk", 12, "Walk12"),
        ("Attack", 7, "AtkRaise"), ("Attack", 12, "AtkSlam"),
        ("Cast", 16, "Roar"), ("Hit", 4, "Hit"),
        ("Death", 14, "DeathMid"), ("Death", 24, "DeathEnd"),
    ]
    return finish_and_qa(stem, arm_obj, qa)


# ---------------------------------------------------------------------------
# 4. ENEMY: STONE GARGOYLE (Winged Stone Gargoyle!)
# ---------------------------------------------------------------------------

def rig_stone_gargoyle():
    stem = "enemy_stone_gargoyle"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, _, rem_base = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    # Strip the Gothic stone plinth & cornice pedestal so the gargoyle is a free-flying winged creature!
    meshes, rem_plinth = remove_extra_meshes(meshes, [r"^GargPlinth", r"^GargCornice"])
    # Position the freed gargoyle in a menacing low hover (lowest point at z = 0.08, feet around z = 0.26)
    H = ground_meshes_by_z(meshes, target_min_z=0.08)
    print(f"[{stem}] removed={rem_base} base + {rem_plinth} plinth meshes, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}
    t_mn, t_mx, t_c = core.obj_bbox(by_name["GargoyleStoneTorso"])
    h_mn, h_mx, h_c = core.obj_bbox(by_name["GargoyleCranium"])
    wl_mn, wl_mx, wl_c = core.obj_bbox(by_name["GargoyleWingBones_L"])
    wr_mn, wr_mx, wr_c = core.obj_bbox(by_name["GargoyleWingBones_R"])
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

    # Wing chains: Chest -> Wing_L_1 (shoulder to wing elbow/crest) -> Wing_L_2 (crest to wingtip)
    wl_root = Vector((wl_mn.x + 0.04, 0.12, t_mx.z - 0.10))
    wl_mid = Vector((wl_c.x, wl_c.y + 0.04, wl_c.z + 0.16))
    wl_tip = Vector((wl_mx.x, wl_mx.y - 0.04, wl_mx.z - 0.08))

    wr_root = Vector((wr_mx.x - 0.04, 0.12, t_mx.z - 0.10))
    wr_mid = Vector((wr_c.x, wr_c.y + 0.04, wr_c.z + 0.16))
    wr_tip = Vector((wr_mn.x, wr_mx.y - 0.04, wr_mx.z - 0.08))

    # Arms (crouching claws!)
    sh_l = Vector((al_mn.x + 0.08, -0.06, al_mx.z - 0.06))
    el_l = Vector((al_mx.x - 0.06, al_c.y + 0.02, al_c.z))
    ha_l = Vector((hal_c.x, hal_c.y, hal_mn.z))

    sh_r = Vector((ar_mx.x - 0.08, -0.06, ar_mx.z - 0.06))
    el_r = Vector((ar_mn.x + 0.06, ar_c.y + 0.02, ar_c.z))
    ha_r = Vector((har_c.x, har_c.y, har_mn.z))

    # Crouched legs
    hip_l = Vector((ll_mn.x + 0.08, 0.05, pelvis_h.z + 0.04))
    knee_l = Vector((ll_c.x + 0.02, ll_mn.y + 0.05, ll_mx.z - 0.06))
    foot_l = Vector((fl_c.x, fl_c.y, fl_mn.z + 0.02))

    hip_r = Vector((lr_mx.x - 0.08, 0.05, pelvis_h.z + 0.04))
    knee_r = Vector((lr_c.x - 0.02, lr_mn.y + 0.05, lr_mx.z - 0.06))
    foot_r = Vector((fr_c.x, fr_c.y, fr_mn.z + 0.02))

    tail_root = Vector((0.0, 0.12, pelvis_h.z))
    tail_tip = Vector((tl_mn.x + 0.08, tl_c.y, tl_mn.z + 0.06))

    bone_defs = [
        ("Root", (0, 0, 0), (0, 0, 0.12), None, False),
        ("Pelvis", pelvis_h, spine_h, "Root", False),
        ("Spine", spine_h, chest_h, "Pelvis", True),
        ("Chest", chest_h, neck_h, "Spine", True),
        ("Neck", neck_h, head_h, "Chest", True),
        ("Head", head_h, head_t, "Neck", True),
        ("Tail", tail_root, tail_tip, "Pelvis", False),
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
                w_ch = 1.0 - smoothstep(x0 - 0.02, x0 + 0.08, p.x)
                w_2 = smoothstep(x1 - 0.09, x1 + 0.09, p.x)
                w_1 = max(0.0, 1.0 - w_ch - w_2)
                return {"Chest": w_ch, "Wing_L_1": w_1, "Wing_L_2": w_2}
            set_func_weights(obj, bn_to_idx, _wl_w)
        elif nm in ("GargoyleWingBones_R", "GargoyleWingMembrane_R"):
            x0, x1 = wr_root.x, wr_mid.x
            def _wr_w(p, x0=x0, x1=x1):
                w_ch = smoothstep(x0 - 0.08, x0 + 0.02, p.x)
                w_2 = 1.0 - smoothstep(x1 - 0.09, x1 + 0.09, p.x)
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
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Tail"], 0.10))
        else:
            # GargoyleStoneTorso, GargoylePec_L/R, GargoyleChestCrackDark, GargoyleChestOccultCrack, GargoyleBackSpikes
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Pelvis", "Spine", "Chest"], 0.14))

    core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "StoneGargoyle")

    # Wing axis reminder in character space (+X=Left, -Y=Forward, +Z=Up):
    # Wing_L extends toward (+X, +Y, +Z).
    #   +roll (around +Y) rotates +Z toward +X and +X toward -Z -> flaps Left wing DOWN!
    #   -roll lifts Left wing UP!
    #   -yaw (around +Z) rotates +X toward -Y -> sweeps Left wing FORWARD!
    #   +yaw sweeps Left wing BACKWARD (+Y)!
    # Wing_R extends toward (-X, +Y, +Z):
    #   -roll rotates -X toward -Z -> flaps Right wing DOWN!
    #   +roll lifts Right wing UP!
    #   +yaw sweeps Right wing FORWARD!
    #   -yaw sweeps Right wing BACKWARD!

    # 1. Idle (menacing hover + rhythmic wing-flex!)
    build_action_ext(arm_obj, "Idle", [
        (0, {
            ("LOC", "Pelvis"): (0, 0, 0.04),
            "Spine": (4, 0, 0), "Head": (-4, 0, 0),
            "Wing_L_1": (0, -8, 6),  "Wing_L_2": (0, -10, 6),
            "Wing_R_1": (0, 8, -6),  "Wing_R_2": (0, 10, -6),
            "Tail": (-4, 0, 0),
        }),
        (12, {
            ("LOC", "Pelvis"): (0, 0, 0.12),
            "Pelvis": (-4, 0, 0),
            "Spine": (2, 0, 2), "Chest": (-2, 0, 2),
            "Head": (4, 2, 6),
            "Wing_L_1": (6, 18, -14), "Wing_L_2": (6, 16, -12),
            "Wing_R_1": (6, -18, 14), "Wing_R_2": (6, -16, 12),
            "UpperArm_L": (-8, 6, 4),  "Forearm_L": (-10, 0, 6),
            "UpperArm_R": (-8, -6, -4),"Forearm_R": (-10, 0, -6),
            "Thigh_L": (8, 0, 0), "Shin_L": (10, 0, 0),
            "Thigh_R": (8, 0, 0), "Shin_R": (10, 0, 0),
            "Tail": (8, 0, 8),
        }),
        (24, {
            ("LOC", "Pelvis"): (0, 0, 0.04),
            "Spine": (4, 0, 0), "Head": (-4, 0, 0),
            "Wing_L_1": (-4, -14, 10), "Wing_L_2": (-4, -16, 12),
            "Wing_R_1": (-4, 14, -10), "Wing_R_2": (-4, 16, -12),
            "Tail": (-4, 0, 0),
        }),
        (36, {
            ("LOC", "Pelvis"): (0, 0, 0.12),
            "Pelvis": (-4, 0, 0),
            "Spine": (2, 0, -2), "Chest": (-2, 0, -2),
            "Head": (4, -2, -6),
            "Wing_L_1": (6, 18, -14), "Wing_L_2": (6, 16, -12),
            "Wing_R_1": (6, -18, 14), "Wing_R_2": (6, -16, 12),
            "UpperArm_L": (-6, 4, 2),  "Forearm_L": (-8, 0, 4),
            "UpperArm_R": (-6, -4, -2),"Forearm_R": (-8, 0, -4),
            "Thigh_L": (8, 0, 0), "Shin_L": (10, 0, 0),
            "Thigh_R": (8, 0, 0), "Shin_R": (10, 0, 0),
            "Tail": (8, 0, -8),
        }),
        (48, {
            ("LOC", "Pelvis"): (0, 0, 0.04),
            "Spine": (4, 0, 0), "Head": (-4, 0, 0),
            "Wing_L_1": (0, -8, 6),  "Wing_L_2": (0, -10, 6),
            "Wing_R_1": (0, 8, -6),  "Wing_R_2": (0, 10, -6),
            "Tail": (-4, 0, 0),
        }),
    ])

    # 2. Walk (powerful wing-flapping glide!)
    build_action_ext(arm_obj, "Walk", [
        (0, {
            ("LOC", "Pelvis"): (0, 0, 0.10),
            "Pelvis": (10, 0, 0), "Spine": (4, 0, 0), "Head": (-10, 0, 0),
            "Wing_L_1": (-6, -18, 12), "Wing_L_2": (-6, -14, 12),
            "Wing_R_1": (-6, 18, -12), "Wing_R_2": (-6, 14, -12),
            "UpperArm_L": (-12, 6, 0), "Forearm_L": (-12, 0, 0),
            "UpperArm_R": (-12, -6, 0),"Forearm_R": (-12, 0, 0),
            "Thigh_L": (16, 0, 0), "Shin_L": (14, 0, 0),
            "Thigh_R": (16, 0, 0), "Shin_R": (14, 0, 0),
            "Tail": (10, 0, 0),
        }),
        (7, {
            ("LOC", "Pelvis"): (0, -0.05, 0.24),
            "Pelvis": (8, 0, 0), "Spine": (3, 0, 0), "Head": (-8, 0, 0),
            "Wing_L_1": (8, 20, -16), "Wing_L_2": (8, 16, -14),
            "Wing_R_1": (8, -20, 16), "Wing_R_2": (8, -16, 14),
            "UpperArm_L": (-16, 8, 0), "Forearm_L": (-14, 0, 0),
            "UpperArm_R": (-16, -8, 0),"Forearm_R": (-14, 0, 0),
            "Thigh_L": (20, 0, 0), "Shin_L": (18, 0, 0),
            "Thigh_R": (20, 0, 0), "Shin_R": (18, 0, 0),
            "Tail": (14, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0, -0.02, 0.16),
            "Pelvis": (12, 0, 0), "Spine": (4, 0, 0), "Head": (-12, 0, 0),
            "Wing_L_1": (0, -8, 4),  "Wing_L_2": (-6, -16, 14),
            "Wing_R_1": (0, 8, -4),  "Wing_R_2": (-6, 16, -14),
            "Thigh_L": (18, 0, 0), "Shin_L": (16, 0, 0),
            "Thigh_R": (18, 0, 0), "Shin_R": (16, 0, 0),
            "Tail": (8, 0, 0),
        }),
        (20, {
            ("LOC", "Pelvis"): (0, 0, 0.10),
            "Pelvis": (10, 0, 0), "Spine": (4, 0, 0), "Head": (-10, 0, 0),
            "Wing_L_1": (-6, -18, 12), "Wing_L_2": (-6, -14, 12),
            "Wing_R_1": (-6, 18, -12), "Wing_R_2": (-6, 14, -12),
            "UpperArm_L": (-12, 6, 0), "Forearm_L": (-12, 0, 0),
            "UpperArm_R": (-12, -6, 0),"Forearm_R": (-12, 0, 0),
            "Thigh_L": (16, 0, 0), "Shin_L": (14, 0, 0),
            "Thigh_R": (16, 0, 0), "Shin_R": (14, 0, 0),
            "Tail": (10, 0, 0),
        }),
    ])

    # 3. Attack / Throw (wings flare back -> vicious diving claw swipe, staying proud & airborne!)
    dive_frames = [
        (0, {("LOC", "Pelvis"): (0, 0, 0.08)}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.10, 0.24),
            "Pelvis": (-10, 0, 0), "Spine": (-10, 0, 0), "Chest": (-12, 0, 0),
            "Head": (8, 0, 0),
            "Wing_L_1": (-8, -18, 22), "Wing_L_2": (-6, -12, 16),
            "Wing_R_1": (-8, 18, -22), "Wing_R_2": (-6, 12, -16),
            "UpperArm_L": (-46, 18, -18), "Forearm_L": (-20, 0, -10),
            "UpperArm_R": (-46, -18, 18), "Forearm_R": (-20, 0, 10),
            "Thigh_L": (16, 0, 0), "Thigh_R": (16, 0, 0),
        }),
        (11, {
            ("LOC", "Pelvis"): (0, -0.20, 0.14),
            "Pelvis": (14, 0, 12), "Spine": (10, 0, 12), "Chest": (10, 0, 14),
            "Head": (-14, 0, -14),
            "Wing_L_1": (8, 18, -14), "Wing_L_2": (6, 12, -12),
            "Wing_R_1": (8, -18, 14), "Wing_R_2": (6, -12, 12),
            "UpperArm_L": (-26, -14, 38), "Forearm_L": (16, 0, 20),
            "UpperArm_R": (16, 14, -32),  "Forearm_R": (12, 0, -18),
            "Thigh_L": (22, 0, 0), "Shin_L": (18, 0, 0),
            "Thigh_R": (22, 0, 0), "Shin_R": (18, 0, 0),
            "Tail": (16, 0, 12),
        }),
        (15, {
            ("LOC", "Pelvis"): (0, -0.10, 0.12),
            "Pelvis": (8, 0, -6), "Chest": (6, 0, -8),
            "UpperArm_L": (10, 8, -12), "UpperArm_R": (-20, -8, 20),
        }),
        (20, {("LOC", "Pelvis"): (0, 0, 0.08)}),
    ]
    build_action_ext(arm_obj, "Attack", dive_frames)
    build_action_ext(arm_obj, "Throw", dive_frames)

    # 4. Cast / UseItem (Stone Shell Brace — wings guard proud & airborne!)
    shell_frames = [
        (0, {("LOC", "Pelvis"): (0, 0, 0.08)}),
        (7, {
            ("LOC", "Pelvis"): (0, 0.02, 0.12),
            "Pelvis": (6, 0, 0), "Spine": (6, 0, 0), "Chest": (8, 0, 0),
            "Head": (10, 0, 0),
            "Wing_L_1": (10, 14, -26), "Wing_L_2": (10, 12, -20),
            "Wing_R_1": (10, -14, 26), "Wing_R_2": (10, -12, 20),
            "UpperArm_L": (-20, -14, 22), "Forearm_L": (-22, 0, 18),
            "UpperArm_R": (-20, 14, -22), "Forearm_R": (-22, 0, -18),
            "Thigh_L": (-8, 0, 0), "Shin_L": (14, 0, 0),
            "Thigh_R": (-8, 0, 0), "Shin_R": (14, 0, 0),
        }),
        (15, {
            ("LOC", "Pelvis"): (0, 0.02, 0.10),
            "Pelvis": (8, 0, 0), "Spine": (8, 0, 0), "Chest": (10, 0, 0),
            "Head": (12, 0, 0),
            "Wing_L_1": (12, 16, -30), "Wing_L_2": (12, 14, -24),
            "Wing_R_1": (12, -16, 30), "Wing_R_2": (12, -14, 24),
            "UpperArm_L": (-22, -16, 26), "Forearm_L": (-24, 0, 20),
            "UpperArm_R": (-22, 16, -26), "Forearm_R": (-24, 0, -20),
        }),
        (22, {("LOC", "Pelvis"): (0, 0, 0.08)}),
    ]
    build_action_ext(arm_obj, "Cast", shell_frames)
    build_action_ext(arm_obj, "UseItem", shell_frames)

    # 5. Hit
    build_action_ext(arm_obj, "Hit", [
        (0, {("LOC", "Pelvis"): (0, 0, 0.05)}),
        (3, {
            ("LOC", "Pelvis"): (0, 0.14, 0.08),
            "Pelvis": (-14, 8, -8), "Chest": (-16, 8, -10),
            "Head": (-20, -10, 14),
            "Wing_L_1": (-10, -22, 26), "Wing_L_2": (-10, -18, 20),
            "Wing_R_1": (-10, 22, -26), "Wing_R_2": (-10, 18, -20),
            "UpperArm_L": (-22, 18, -14), "UpperArm_R": (-22, -18, 14),
        }),
        (7, {
            ("LOC", "Pelvis"): (0, 0.06, 0.06),
            "Chest": (-6, 3, -4),
            "Wing_L_1": (0, -8, 10), "Wing_R_1": (0, 8, -10),
        }),
        (11, {("LOC", "Pelvis"): (0, 0, 0.05)}),
    ])

    # 6. Death (collapse cleanly to ground z=0!)
    build_action_ext(arm_obj, "Death", [
        (0, {("LOC", "Pelvis"): (0, 0, 0.05)}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.06, 0.10),
            "Pelvis": (-18, 10, -8), "Chest": (-14, 8, -8), "Head": (-22, 0, 12),
            "Wing_L_1": (-12, -28, 24), "Wing_L_2": (8, 20, -16),
            "Wing_R_1": (-12, 28, -24), "Wing_R_2": (8, -20, 16),
        }),
        (14, {
            ("LOC", "Pelvis"): (0, 0.08, -0.06),
            "Pelvis": (34, 16, -6), "Spine": (12, 6, 0), "Chest": (14, 6, 0),
            "Head": (20, 10, -8),
            "Wing_L_1": (16, 32, -20), "Wing_L_2": (18, 26, -24),
            "Wing_R_1": (16, -32, 20), "Wing_R_2": (18, -26, 24),
            "UpperArm_L": (14, 24, -10), "UpperArm_R": (14, -24, 10),
            "Thigh_L": (16, 0, 0), "Thigh_R": (16, 0, 0),
        }),
        (22, {
            ("LOC", "Pelvis"): (0, 0.10, -0.14),
            "Pelvis": (62, 18, -6), "Spine": (10, 4, 0), "Chest": (10, 4, 0),
            "Head": (18, 12, -10),
            "Wing_L_1": (20, 44, -28), "Wing_L_2": (24, 34, -30),
            "Wing_R_1": (20, -44, 28), "Wing_R_2": (24, -34, 30),
            "UpperArm_L": (22, 34, -14), "Forearm_L": (16, 0, 0),
            "UpperArm_R": (22, -34, 14), "Forearm_R": (16, 0, 0),
            "Thigh_L": (24, 10, 0), "Shin_L": (22, 0, 0),
            "Thigh_R": (24, -10, 0), "Shin_R": (22, 0, 0),
            "Tail": (-18, 0, 0),
        }),
    ])

    qa = [
        ("Idle", 0, "Idle0"), ("Idle", 12, "IdleFlap"),
        ("Walk", 0, "GlideUp"), ("Walk", 7, "GlideDown"), ("Walk", 14, "GlideMid"),
        ("Attack", 6, "AtkFlare"), ("Attack", 11, "AtkDive"),
        ("Cast", 15, "Shell"), ("Hit", 3, "Hit"),
        ("Death", 14, "DeathMid"), ("Death", 22, "DeathEnd"),
    ]
    return finish_and_qa(stem, arm_obj, qa)


# ---------------------------------------------------------------------------
# 5. ENEMY: RIVER WRAITH (Spectral Floating Wraith!)
# ---------------------------------------------------------------------------

def rig_river_wraith():
    stem = "enemy_river_wraith"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, _, rem_base = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    # Strip the river puddle, water ripples, and base river pebbles so wraith floats purely!
    meshes, rem_water = remove_extra_meshes(meshes, [r"^WraithWaterPuddle", r"^WraithWaterRipple", r"^WraithRiverPebble"])
    # Float cleanly above z = 0.05!
    H = ground_meshes_by_z(meshes, target_min_z=0.07)
    print(f"[{stem}] removed={rem_base} base + {rem_water} puddle/pebble meshes, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}
    # Lightly decimate dense chain links before weighting for crisp web performance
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

    sh_l = Vector((al_mn.x + 0.04, al_mx.y - 0.02, al_c.z))
    el_l = Vector((al_c.x + 0.02, al_c.y, al_c.z - 0.02))
    ha_l = Vector((hl_c.x, hl_mn.y, hl_c.z))

    sh_r = Vector((ar_mx.x - 0.04, ar_mx.y - 0.02, ar_c.z))
    el_r = Vector((ar_c.x - 0.02, ar_c.y, ar_c.z - 0.02))
    ha_r = Vector((hr_c.x, hr_mn.y, hr_c.z))

    st1_t = Vector((wc_c.x, wc_c.y - 0.01, 0.50))
    st2_t = Vector((wc_c.x - 0.01, wc_c.y - 0.02, 0.10))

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
                w_f = 1.0 - smoothstep(y_el - 0.10, y_el + 0.08, p.y)
                w_c = smoothstep(y_sh - 0.08, y_sh + 0.04, p.y) * 0.35
                return {"Forearm_L": w_f, "UpperArm_L": max(0.0, 1.0 - w_f - w_c), "Chest": w_c}
            set_func_weights(obj, bn_to_idx, _al_w)
        elif nm in ("WraithArmBone_R", "WraithWeepingSleeve_R", "WraithSleeveMistTrail_R"):
            def _ar_w(p, y_sh=sh_r.y, y_el=el_r.y):
                w_f = 1.0 - smoothstep(y_el - 0.10, y_el + 0.08, p.y)
                w_c = smoothstep(y_sh - 0.08, y_sh + 0.04, p.y) * 0.35
                return {"Forearm_R": w_f, "UpperArm_R": max(0.0, 1.0 - w_f - w_c), "Chest": w_c}
            set_func_weights(obj, bn_to_idx, _ar_w)
        elif nm == "WraithShoulderMantle":
            set_func_weights(obj, bn_to_idx, lambda p: segment_weights(p, bsegs, ["Spine", "Chest", "UpperArm_L", "UpperArm_R"], 0.15))
        else:
            # Shrouds, tatter streamers, dangling chain, mist tendrils & mist glow ribbons: silky Z-gradient!
            def _shroud_w(p):
                z = p.z
                w_t2 = 1.0 - smoothstep(0.32, 0.60, z)
                w_t1 = smoothstep(0.32, 0.60, z) * (1.0 - smoothstep(0.72, 0.96, z))
                w_pel = smoothstep(0.72, 0.96, z) * (1.0 - smoothstep(0.98, 1.14, z))
                w_sp = smoothstep(0.98, 1.14, z) * (1.0 - smoothstep(1.14, 1.30, z))
                w_ch = smoothstep(1.14, 1.30, z)
                return {"ShroudTail_2": w_t2, "ShroudTail_1": w_t1, "Pelvis": w_pel, "Spine": w_sp, "Chest": w_ch}
            set_func_weights(obj, bn_to_idx, _shroud_w)

    core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "RiverWraith")

    # 1. Idle (ethereal hover + trailing shroud wave + beckoning skeletal hands!)
    build_action_ext(arm_obj, "Idle", [
        (0, {
            ("LOC", "Pelvis"): (0, 0, 0.0),
            "ShroudTail_1": (4, 0, 0), "ShroudTail_2": (-4, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0.02, 0, 0.065),
            "Pelvis": (-3, 3, 2),
            "Spine": (-3, -2, 2),
            "Chest": (-4, -2, 3),
            "Head": (4, 3, 5),
            "UpperArm_L": (-10, 6, 4),  "Forearm_L": (-14, 0, 10),
            "UpperArm_R": (6, -4, -4),  "Forearm_R": (-8, 0, -6),
            "ShroudTail_1": (10, -8, -4), "ShroudTail_2": (16, -12, -6),
        }),
        (28, {
            ("LOC", "Pelvis"): (0, 0, 0.015),
            "Pelvis": (2, 0, 0),
            "Spine": (2, 0, 0),
            "Chest": (3, 0, 0),
            "Head": (-2, 0, 0),
            "UpperArm_L": (4, -2, 0), "Forearm_L": (6, 0, -4),
            "UpperArm_R": (-8, -4, -4), "Forearm_R": (-14, 0, -10),
            "ShroudTail_1": (-4, 6, 4), "ShroudTail_2": (12, 10, 6),
        }),
        (42, {
            ("LOC", "Pelvis"): (-0.02, 0, 0.060),
            "Pelvis": (-3, -3, -2),
            "Spine": (-3, 2, -2),
            "Chest": (-4, 2, -3),
            "Head": (4, -3, -5),
            "UpperArm_L": (6, 4, 4),   "Forearm_L": (-8, 0, 6),
            "UpperArm_R": (-10, -6, -4),"Forearm_R": (-16, 0, -10),
            "ShroudTail_1": (8, 8, 4), "ShroudTail_2": (-10, 12, 6),
        }),
        (56, {
            ("LOC", "Pelvis"): (0, 0, 0.0),
            "ShroudTail_1": (4, 0, 0), "ShroudTail_2": (-4, 0, 0),
        }),
    ])

    # 2. Walk (haunting forward gliding sweep!)
    build_action_ext(arm_obj, "Walk", [
        (0, {
            ("LOC", "Pelvis"): (0, -0.02, 0.04),
            "Pelvis": (14, 4, 0),
            "Spine": (8, -3, 0),
            "Chest": (6, -2, 0),
            "Head": (-14, 0, 0),
            "UpperArm_L": (-14, 6, 6),  "Forearm_L": (-10, 0, 8),
            "UpperArm_R": (-8, -6, -6), "Forearm_R": (-6, 0, -8),
            "ShroudTail_1": (20, -6, 0), "ShroudTail_2": (24, -10, 0),
        }),
        (12, {
            ("LOC", "Pelvis"): (0, -0.04, 0.09),
            "Pelvis": (18, -4, 0),
            "Spine": (10, 3, 0),
            "Chest": (8, 2, 0),
            "Head": (-18, 0, 0),
            "UpperArm_L": (-8, 6, 6),   "Forearm_L": (-6, 0, 8),
            "UpperArm_R": (-14, -6, -6),"Forearm_R": (-10, 0, -8),
            "ShroudTail_1": (24, 6, 0), "ShroudTail_2": (28, 10, 0),
        }),
        (24, {
            ("LOC", "Pelvis"): (0, -0.02, 0.04),
            "Pelvis": (14, 4, 0),
            "Spine": (8, -3, 0),
            "Chest": (6, -2, 0),
            "Head": (-14, 0, 0),
            "UpperArm_L": (-14, 6, 6),  "Forearm_L": (-10, 0, 8),
            "UpperArm_R": (-8, -6, -6), "Forearm_R": (-6, 0, -8),
            "ShroudTail_1": (20, -6, 0), "ShroudTail_2": (24, -10, 0),
        }),
    ])

    # 3. Attack / Throw (spectral double-arm slash lunge!)
    slash_frames = [
        (0, {}),
        (5, {
            ("LOC", "Pelvis"): (0, 0.12, 0.08),
            "Pelvis": (-10, 0, 0), "Spine": (-12, 0, 0), "Chest": (-14, 0, 0),
            "Head": (-10, 0, 0),
            "UpperArm_L": (-28, 28, -36), "Forearm_L": (-16, 0, -18),
            "UpperArm_R": (-28, -28, 36), "Forearm_R": (-16, 0, 18),
            "ShroudTail_1": (-16, 0, 0), "ShroudTail_2": (-14, 0, 0),
        }),
        (10, {
            ("LOC", "Pelvis"): (0, -0.22, 0.04),
            "Pelvis": (20, 0, 0), "Spine": (18, 0, 0), "Chest": (18, 0, 0),
            "Head": (-16, 0, 0),
            "UpperArm_L": (26, -18, 42), "Forearm_L": (18, 0, 26),
            "UpperArm_R": (26, 18, -42), "Forearm_R": (18, 0, -26),
            "ShroudTail_1": (30, 0, 0), "ShroudTail_2": (34, 0, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0, -0.10, 0.03),
            "Pelvis": (8, 0, 0), "Chest": (8, 0, 0),
            "UpperArm_L": (16, -8, 18), "UpperArm_R": (16, 8, -18),
            "ShroudTail_1": (16, 0, 0), "ShroudTail_2": (18, 0, 0),
        }),
        (18, {}),
    ]
    build_action_ext(arm_obj, "Attack", slash_frames)
    build_action_ext(arm_obj, "Throw", slash_frames)

    # 4. Cast / UseItem (arms raised spectral wail!)
    wail_frames = [
        (0, {}),
        (7, {
            ("LOC", "Pelvis"): (0, 0.03, 0.14),
            "Pelvis": (-8, 0, 0), "Spine": (-12, 0, 0), "Chest": (-16, 0, 0),
            "Head": (-24, 0, 0),
            "UpperArm_L": (-48, 22, -20), "Forearm_L": (-24, 0, -14),
            "UpperArm_R": (-48, -22, 20), "Forearm_R": (-24, 0, 14),
            "ShroudTail_1": (10, -8, 0), "ShroudTail_2": (16, 10, 0),
        }),
        (15, {
            ("LOC", "Pelvis"): (0, 0.02, 0.16),
            "Pelvis": (-10, 0, 0), "Spine": (-14, 0, 0), "Chest": (-18, 0, 0),
            "Head": (-28, 4, 0),
            "UpperArm_L": (-54, 28, -24), "Forearm_L": (-26, 0, -16),
            "UpperArm_R": (-54, -28, 24), "Forearm_R": (-26, 0, 16),
            "ShroudTail_1": (12, 8, 0), "ShroudTail_2": (18, -10, 0),
        }),
        (22, {}),
    ]
    build_action_ext(arm_obj, "Cast", wail_frames)
    build_action_ext(arm_obj, "UseItem", wail_frames)

    # 5. Hit
    build_action_ext(arm_obj, "Hit", [
        (0, {}),
        (3, {
            ("LOC", "Pelvis"): (0, 0.14, 0.02),
            "Pelvis": (-14, 8, -8), "Spine": (-16, 8, -8), "Chest": (-18, 8, -10),
            "Head": (-22, -10, 12),
            "UpperArm_L": (-24, 20, -18), "UpperArm_R": (-24, -20, 18),
            "ShroudTail_1": (-18, -10, 0), "ShroudTail_2": (-22, 10, 0),
        }),
        (7, {
            ("LOC", "Pelvis"): (0, 0.06, 0.01),
            "Chest": (-8, 4, -4),
            "ShroudTail_1": (-8, 4, 0),
        }),
        (11, {}),
    ])

    # 6. Death (crumple & dissolve flat cleanly onto z=0!)
    build_action_ext(arm_obj, "Death", [
        (0, {}),
        (6, {
            ("LOC", "Pelvis"): (0, 0.06, 0.08),
            "Pelvis": (-16, 8, -10), "Spine": (-12, 8, -8), "Chest": (-14, 8, -10),
            "Head": (-22, 0, 14),
            "UpperArm_L": (-36, 22, -20), "UpperArm_R": (-36, -22, 20),
            "ShroudTail_1": (12, 10, 0), "ShroudTail_2": (16, -12, 0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0, 0.10, -0.34),
            "Pelvis": (28, 12, -8), "Spine": (18, 6, 0), "Chest": (20, 6, 0),
            "Head": (24, 8, -8),
            "UpperArm_L": (24, 24, -14), "Forearm_L": (18, 0, 0),
            "UpperArm_R": (24, -24, 14), "Forearm_R": (18, 0, 0),
            "ShroudTail_1": (48, 0, 0), "ShroudTail_2": (24, 0, 0),
        }),
        (24, {
            ("LOC", "Pelvis"): (0, 0.14, -0.68),
            "Pelvis": (62, 14, -8), "Spine": (12, 4, 0), "Chest": (10, 4, 0),
            "Head": (12, 10, -10),
            "UpperArm_L": (30, 32, -18), "Forearm_L": (12, 0, 0),
            "UpperArm_R": (30, -32, 18), "Forearm_R": (12, 0, 0),
            "ShroudTail_1": (26, 0, 0), "ShroudTail_2": (8, 0, 0),
        }),
    ])

    qa = [
        ("Idle", 0, "Idle0"), ("Idle", 14, "Idle14"),
        ("Walk", 0, "Glide0"), ("Walk", 12, "Glide12"),
        ("Attack", 5, "AtkCoil"), ("Attack", 10, "AtkSlash"),
        ("Cast", 15, "Wail"), ("Hit", 3, "Hit"),
        ("Death", 14, "DeathMid"), ("Death", 24, "DeathEnd"),
    ]
    return finish_and_qa(stem, arm_obj, qa)


# ---------------------------------------------------------------------------
# 6. NPC: SHEEP FLOCK (3 Woolly Sheep!)
# ---------------------------------------------------------------------------

def rig_sheep_flock():
    stem = "npc_sheep_flock"
    meshes = core.import_raw_glb(os.path.join(RAW_DIR, f"{stem}.glb"))
    meshes, _, rem_base = core.strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0)
    # Remove all loose ground grass tufts from the circular tabletop base!
    meshes, rem_tuft = remove_extra_meshes(meshes, [r"^MeadowTuft", r"^GrazingGrassTuft"])

    # Ground cleanly by all 12 hooves so EVERY hoof sits at exact z = 0.000!
    hoof_objs = [o for o in meshes if "Hoof" in o.name]
    H = ground_meshes_by_z(meshes, target_min_z=0.0, ref_meshes=hoof_objs)

    # Nudge GrazingEwe's head slightly (+1.2cm) so even at rest its nose grazes cleanly at z >= 0.005!
    for o in meshes:
        if o.name in ("GrazingEwe_Head", "GrazingEwe_Ear_L", "GrazingEwe_Ear_R", "GrazingEwe_Eye_L", "GrazingEwe_Eye_R", "GrazingEwe_WoolPoll"):
            for v in o.data.vertices:
                v.co.z += 0.012
            o.data.update()

    print(f"[{stem}] removed={rem_base} base + {rem_tuft} grass tufts, kept={len(meshes)}, H={H:.3f}")

    by_name = {o.name: o for o in meshes}

    def sheep_bones(prefix: str):
        t_mn, t_mx, t_c = core.obj_bbox(by_name[f"{prefix}_FleeceTorso"])
        n_mn, n_mx, n_c = core.obj_bbox(by_name[f"{prefix}_WoolNeck"])
        h_mn, h_mx, h_c = core.obj_bbox(by_name[f"{prefix}_Head"])
        body_h = Vector((t_c.x, t_c.y + 0.03, t_c.z))
        body_t = Vector((n_c.x, n_mx.y - 0.02, (t_c.z + n_c.z) * 0.5))
        head_h = Vector((n_c.x, n_c.y, n_c.z))
        head_t = Vector((h_c.x, h_mn.y, h_c.z))
        return [
            (f"{prefix}_Body", body_h, body_t, "Root", False),
            (f"{prefix}_Head", head_h, head_t, f"{prefix}_Body", False),
        ]

    bone_defs = [("Root", (0, 0, 0), (0, 0, 0.10), None, False)]
    bone_defs += sheep_bones("AlertEwe")
    # Add brass bell pendulum bone on AlertEwe!
    _, _, bell_c = core.obj_bbox(by_name["AlertEwe_BrassBell"])
    bone_defs.append(("AlertEwe_Bell", (bell_c.x, bell_c.y, bell_c.z + 0.05), (bell_c.x, bell_c.y, bell_c.z - 0.05), "AlertEwe_Head", False))
    bone_defs += sheep_bones("FluffyLamb")
    bone_defs += sheep_bones("GrazingEwe")

    arm_obj = create_armature("SheepFlock", bone_defs)
    # Include Root in vertex groups so all 12 hooves stay 100% planted on z = 0.000!
    _, bn_to_idx = init_vertex_groups(meshes, arm_obj, include_root=True)

    for obj in meshes:
        nm = obj.name
        prefix = nm.split("_")[0]  # AlertEwe / FluffyLamb / GrazingEwe
        body_b = f"{prefix}_Body"
        head_b = f"{prefix}_Head"

        if nm in ("AlertEwe_BrassBell", "AlertEwe_BellLoop", "AlertEwe_BellClapper"):
            set_rigid_weight(obj, "AlertEwe_Bell")
        elif nm == "AlertEwe_Collar":
            set_func_weights(obj, bn_to_idx, lambda p: {"AlertEwe_Body": 0.45, "AlertEwe_Head": 0.55})
        elif any(k in nm for k in ("_Head", "_Ear_", "_Eye_", "_WoolPoll")):
            set_rigid_weight(obj, head_b)
        elif nm.endswith("_Hoof"):
            set_rigid_weight(obj, "Root")
        elif "_Leg_" in nm:
            l_mn, l_mx, _ = core.obj_bbox(obj)
            def _sleg_w(p, z0=l_mn.z, z1=l_mx.z, bb=body_b):
                t = smoothstep(z0 + 0.25 * (z1 - z0), z1 - 0.15 * (z1 - z0), p.z)
                return {"Root": 1.0 - t, bb: t}
            set_func_weights(obj, bn_to_idx, _sleg_w)
        elif nm.endswith("_WoolNeck"):
            n_mn, n_mx, _ = core.obj_bbox(obj)
            def _neck_w(p, y0=n_mn.y, y1=n_mx.y, bb=body_b, hb=head_b):
                t_hd = 1.0 - smoothstep(y0 + 0.18 * (y1 - y0), y1 - 0.18 * (y1 - y0), p.y)
                return {hb: t_hd, bb: 1.0 - t_hd}
            set_func_weights(obj, bn_to_idx, _neck_w)
        else:
            # FleeceTorso, Tail, WoolCuff_*
            set_rigid_weight(obj, body_b)

    core.bake_vertex_colors_and_merge_skinned(meshes, arm_obj, "SheepFlock")

    flock_loc_bones = ("Root", "AlertEwe_Body", "FluffyLamb_Body", "GrazingEwe_Body")

    # 1. Idle (staggered pastoral grazing nods, gentle breathing, curious head turns, brass bell sway!)
    build_action_ext(arm_obj, "Idle", [
        (0, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
            "AlertEwe_Head": (0, 0, 0),
            "AlertEwe_Bell": (0, 0, 0),
            "FluffyLamb_Head": (0, 0, 0),
            "GrazingEwe_Head": (0, 0, 0),
        }),
        (16, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0.008),
            ("LOC", "FluffyLamb_Body"): (0, 0, -0.004),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0.005),
            "AlertEwe_Body": (-1.5, 1.5, 0),
            "AlertEwe_Head": (-4, 4, 14),
            "AlertEwe_Bell": (6, 8, 0),
            "FluffyLamb_Body": (2.0, -2.0, 0),
            "FluffyLamb_Head": (8, -6, -12),
            "GrazingEwe_Body": (2.5, 0, 0),
            "GrazingEwe_Head": (-14, 4, 6),  # chew lift up from grass!
        }),
        (32, {
            ("LOC", "AlertEwe_Body"): (0, 0, -0.004),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0.008),
            ("LOC", "GrazingEwe_Body"): (0, 0, -0.003),
            "AlertEwe_Body": (1.5, -1.0, 0),
            "AlertEwe_Head": (5, -2, 2),
            "AlertEwe_Bell": (-5, -6, 0),
            "FluffyLamb_Body": (-2.0, 2.0, 0),
            "FluffyLamb_Head": (-8, 6, 10),
            "GrazingEwe_Body": (-1.5, 1.0, 0),
            "GrazingEwe_Head": (3, -4, -5),  # nibble back down to grass!
        }),
        (48, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0.007),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0.002),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0.006),
            "AlertEwe_Body": (-1.0, -1.5, 0),
            "AlertEwe_Head": (-3, -4, -14),
            "AlertEwe_Bell": (4, -8, 0),
            "FluffyLamb_Body": (1.5, 1.0, 0),
            "FluffyLamb_Head": (5, 4, 6),
            "GrazingEwe_Body": (2.0, -1.0, 0),
            "GrazingEwe_Head": (-18, -3, -8),  # gentle chew & sniff!
        }),
        (64, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0),
            "AlertEwe_Head": (0, 0, 0),
            "AlertEwe_Bell": (0, 0, 0),
            "FluffyLamb_Head": (0, 0, 0),
            "GrazingEwe_Head": (0, 0, 0),
        }),
    ], loc_bones=flock_loc_bones)

    # 2. Talk (curious look up from all 3 sheep!)
    build_action_ext(arm_obj, "Talk", [
        (0, {}),
        (10, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0.010),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0.010),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0.010),
            "AlertEwe_Body": (-3, 0, 0),
            "AlertEwe_Head": (-12, 6, 12),
            "AlertEwe_Bell": (12, 10, 0),
            "FluffyLamb_Body": (-4, 2, 0),
            "FluffyLamb_Head": (-16, -8, 10),
            "GrazingEwe_Body": (-5, 0, 0),
            "GrazingEwe_Head": (-36, 4, -10),  # Grazing ewe lifts head curiously!
        }),
        (22, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0.008),
            ("LOC", "FluffyLamb_Body"): (0, 0, 0.012),
            ("LOC", "GrazingEwe_Body"): (0, 0, 0.008),
            "AlertEwe_Body": (-2, 0, 0),
            "AlertEwe_Head": (-10, -6, -8),
            "AlertEwe_Bell": (-10, -8, 0),
            "FluffyLamb_Body": (-3, -2, 0),
            "FluffyLamb_Head": (-14, 8, -8),
            "GrazingEwe_Body": (-4, 0, 0),
            "GrazingEwe_Head": (-40, -5, 6),
        }),
        (32, {
            ("LOC", "AlertEwe_Body"): (0, 0, 0.004),
            "AlertEwe_Head": (-6, 3, 4),
            "AlertEwe_Bell": (6, 4, 0),
            "FluffyLamb_Head": (-8, -3, 4),
            "GrazingEwe_Head": (-22, 0, 0),
        }),
        (40, {}),
    ], loc_bones=flock_loc_bones)

    qa = [
        ("Idle", 0, "Idle0"), ("Idle", 16, "Idle16"),
        ("Idle", 32, "Idle32"), ("Idle", 48, "Idle48"),
        ("Talk", 10, "Talk10"), ("Talk", 22, "Talk22"),
        ("Talk", 32, "Talk32"), ("Talk", 40, "TalkEnd"),
    ]
    return finish_and_qa(stem, arm_obj, qa)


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
