"""
MONTAILLOU: THE SEVEN HEARTHS — Batch Hero Rigging, Animation, Export & QA Sheet Renderer
Processes all 5 Hero GLBs from raw pristine models into D:\Montaillou\models\:
  1. fantasy_knight.glb  (style='sword_shield')
  2. fantasy_mage.glb    (style='staff')
  3. fantasy_ranger.glb  (style='bow')
  4. fantasy_cleric.glb  (style='staff')
  5. fantasy_rogue.glb   (style='stealth')
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, r"D:\Montaillou\scripts")
import char_rig_core as core

RAW_DIR = r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models"
OUT_DIR = r"D:\Montaillou\models"
QA_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_qa"

HERO_SPECS = [
    ("fantasy_knight", "sword_shield", 5, 9),
    ("fantasy_mage",   "staff",        6, 10),
    ("fantasy_ranger", "bow",          5, 10),
    ("fantasy_cleric", "staff",        6, 10),
    ("fantasy_rogue",  "stealth",      4, 8),
]


def _obj_by_name(meshes, name):
    for o in meshes:
        if o.name == name:
            return o
    return None


def _side_avg(obj, is_left=True, thresh=0.05):
    pts = [v.co for v in obj.data.vertices if (v.co.x > thresh if is_left else v.co.x < -thresh)]
    if not pts:
        return core.obj_bbox(obj)[2]
    return sum(pts, Vector((0, 0, 0))) / len(pts)


def refine_hero_landmarks(hero_name: str, meshes, lm: dict):
    """Snap elbows and hands to exact sculpted armor/weapon/glove landmarks for each hero."""
    if hero_name == "fantasy_knight":
        c_l = _obj_by_name(meshes, "KnightCouter_L")
        c_r = _obj_by_name(meshes, "KnightCouter_R")
        sg = _obj_by_name(meshes, "KnightSwordGrip")
        gt = _obj_by_name(meshes, "KnightGauntlets")
        if c_l:
            lm["elbow_l"] = core.obj_bbox(c_l)[2]
        if sg:
            lm["hand_l"] = core.obj_bbox(sg)[2]
        if c_r:
            lm["elbow_r"] = core.obj_bbox(c_r)[2]
        if gt:
            lm["hand_r"] = _side_avg(gt, is_left=False)

    elif hero_name == "fantasy_mage":
        # Left hand holds tall Lantern Staff at LeatherWrap; Right hand is free spellcasting hand
        wrap = _obj_by_name(meshes, "MageStaff_LeatherWrap")
        lm["elbow_l"] = Vector((0.295, 0.025, 1.015))
        lm["hand_l"] = core.obj_bbox(wrap)[2] if wrap else Vector((0.300, -0.195, 1.050))
        lm["elbow_r"] = Vector((-0.285, 0.015, 0.945))
        lm["hand_r"] = Vector((-0.375, -0.190, 0.755))

    elif hero_name == "fantasy_ranger":
        # Left arm extended holding Yew Longbow; Right arm bent back drawing bowstring near jaw
        bg = _obj_by_name(meshes, "RangerBowGrip")
        rw = _obj_by_name(meshes, "RangerRightWrist")
        lm["elbow_l"] = Vector((0.325, -0.145, 1.090))
        lm["hand_l"] = core.obj_bbox(bg)[2] if bg else Vector((0.480, -0.345, 1.105))
        lm["elbow_r"] = Vector((-0.260, 0.030, 1.080))
        if rw:
            rw_c = core.obj_bbox(rw)[2]
            lm["hand_r"] = Vector((rw_c.x + 0.085, rw_c.y - 0.055, rw_c.z - 0.055))
        else:
            lm["hand_r"] = Vector((-0.030, -0.225, 1.145))

    elif hero_name == "fantasy_cleric":
        # Left hand holds Censer HandRing; Right hand raised holding Sun Monstrance Stem
        hr = _obj_by_name(meshes, "ClericCenser_HandRing")
        rs = _obj_by_name(meshes, "ClericRelic_Stem")
        lm["elbow_l"] = Vector((0.290, 0.025, 0.970))
        lm["hand_l"] = core.obj_bbox(hr)[2] if hr else Vector((0.300, -0.190, 0.870))
        lm["elbow_r"] = Vector((-0.305, 0.015, 1.090))
        lm["hand_r"] = core.obj_bbox(rs)[2] if rs else Vector((-0.275, -0.185, 1.235))

    elif hero_name == "fantasy_rogue":
        # Low crouched dual-dagger assassin
        dl = _obj_by_name(meshes, "RogueDagger_L_Grip")
        dr = _obj_by_name(meshes, "RogueDagger_R_Grip")
        lm["elbow_l"] = Vector((0.300, -0.030, 0.805))
        lm["hand_l"] = core.obj_bbox(dl)[2] if dl else Vector((0.370, -0.165, 0.605))
        lm["elbow_r"] = Vector((-0.275, -0.070, 0.840))
        lm["hand_r"] = core.obj_bbox(dr)[2] if dr else Vector((-0.412, -0.220, 0.730))


def classify_hero_submesh(hero_name: str, obj):
    """
    Exact per-hero submesh rigging policy!
    Returns a tuple (mode, target):
      ("RIGID", bone_name)   -> 100% weight=1.0 on bone_name
      ("CLOAK", None)        -> smooth Chest -> Cloak_Back drape
      ("SKIRT", None)        -> smooth Pelvis/Thigh/Shin drape
      ("ARMS_ONLY", None)    -> smooth arm chain split by X vs pel_x (zero chest/leg bleed!)
      ("ARM_L", None)        -> smooth Left arm chain
      ("ARM_R", None)        -> smooth Right arm chain
      ("TORSO_ONLY", None)   -> smooth Pelvis/Spine/Chest/Neck (zero arm bleed!)
      ("NECK_COWL", None)    -> smooth Chest -> Neck -> Head blend by Z
      ("WAIST_CHAIN_L", None)-> smooth Pelvis -> Hand_L blend by X (ClericCenser_WaistLoop!)
      ("THIGHS_ONLY", None)  -> smooth Thigh_L / Thigh_R split by X
      ("ORGANIC", None)      -> full anatomical organic skinning (HeroBody, boots, etc.)
    """
    n = obj.name
    nl = n.lower()

    if n in ("HeroEye_L", "HeroEye_R"):
        return ("RIGID", "Head")
    if n == "HeroBody":
        return ("ORGANIC", None)

    if hero_name == "fantasy_knight":
        if n == "KnightSwordBaldric" or n == "KnightBaldricBuckle":
            return ("RIGID", "Chest")
        if n.startswith("KnightSword"):
            return ("RIGID", "Hand_L")
        if n.startswith("KnightShield"):
            return ("RIGID", "Forearm_R")
        if n.startswith("KnightScabbard") or n.startswith("KnightBelt") or n == "KnightHipPouch" or n.startswith("KnightTasset"):
            return ("RIGID", "Pelvis")
        if n.startswith("KnightHelm"):
            return ("RIGID", "Head")
        if n.startswith("KnightGorget") or n.startswith("KnightRondel"):
            return ("RIGID", "Chest")
        if n == "KnightCouter_L":
            return ("RIGID", "Forearm_L")
        if n == "KnightCouter_R":
            return ("RIGID", "Forearm_R")
        if n.startswith("KnightPauldron_L"):
            return ("RIGID", "UpperArm_L")
        if n.startswith("KnightPauldron_R"):
            return ("RIGID", "UpperArm_R")
        if n.startswith("KnightPoleyn_L"):
            return ("RIGID", "Shin_L")
        if n.startswith("KnightPoleyn_R"):
            return ("RIGID", "Shin_R")
        if n in ("KnightGauntlets", "KnightVambraces", "KnightRerebraces"):
            return ("ARMS_ONLY", None)
        if n == "KnightPlackart" or n.startswith("KnightSurcoat"):
            return ("TORSO_ONLY", None)
        if n.startswith("KnightTabard") or n == "KnightMailSkirt":
            return ("SKIRT", None)
        return ("ORGANIC", None)

    if hero_name == "fantasy_mage":
        if n.startswith("MageLantern_") or n.startswith("MageStaff_"):
            return ("RIGID", "Hand_L")
        if n.startswith("MageGrimoire_") or n.startswith("MageBelt") or n.startswith("MageLeftPouch"):
            return ("RIGID", "Pelvis")
        if n.startswith("MageThroatBrooch") or n == "MageCowlCollarFold":
            return ("RIGID", "Chest")
        if n == "MageHood":
            return ("RIGID", "Head")
        if n == "MageFlowingCape":
            return ("CLOAK", None)
        if n.startswith("MageShoulderMantle"):
            return ("TORSO_ONLY", None)
        if n in ("MageSleeves", "MageInnerSleeveCuff", "MageSleeveBronzeTrim"):
            return ("ARMS_ONLY", None)
        if n.startswith("MageInnerRobeSkirt") or n.startswith("MageOuterRobeSkirt"):
            return ("SKIRT", None)
        if n == "MageTunic" or n.startswith("MageChest") or n.startswith("MageFrog"):
            return ("TORSO_ONLY", None)
        return ("ORGANIC", None)

    if hero_name == "fantasy_ranger":
        if n.startswith("RangerBow") or n == "RangerArrowRest" or n.startswith("RangerDrawnArrow"):
            return ("RIGID", "Hand_L")
        if n.startswith("RangerBackQuiver") or n.startswith("RangerBQArrow"):
            return ("RIGID", "Chest")
        if (
            n.startswith("RangerHipQuiver")
            or n.startswith("RangerHQArrow")
            or n.startswith("RangerKnife")
            or n == "RangerBelt"
            or n.startswith("RangerBuckle")
            or n.startswith("RangerPouch")
        ):
            return ("RIGID", "Pelvis")
        if n.startswith("RangerBeard") or n.startswith("RangerHair"):
            return ("RIGID", "Head")
        if n == "RangerCloak":
            return ("CLOAK", None)
        if n.startswith("RangerFurMantle"):
            return ("TORSO_ONLY", None)
        if n.startswith("RangerCoat"):
            return ("SKIRT", None)
        if n == "RangerLeftBracer":
            return ("ARM_L", None)
        if n == "RangerRightWrist":
            return ("ARM_R", None)
        if (
            n == "RangerJerkin"
            or n == "RangerCrossStrap"
            or n.startswith("RangerChest")
            or n.startswith("RangerLapelStud")
            or n.startswith("RangerStrapStud")
        ):
            return ("TORSO_ONLY", None)
        return ("ORGANIC", None)

    if hero_name == "fantasy_cleric":
        if n == "ClericCenser_WaistLoop":
            return ("WAIST_CHAIN_L", None)
        if n.startswith("ClericCenser_"):
            return ("RIGID", "Hand_L")
        if n.startswith("ClericRelic_"):
            return ("RIGID", "Hand_R")
        if (
            n.startswith("ClericRosary_")
            or n in ("ClericRopeCincture", "ClericRopeKnot", "ClericBeltPouch", "ClericPouchBuckle", "ClericPouchFlap", "ClericWaistChainRing")
        ):
            return ("RIGID", "Pelvis")
        if n == "ClericTonsureRing":
            return ("RIGID", "Head")
        if n.startswith("ClericScapular") or n == "ClericCassockSkirt":
            return ("SKIRT", None)
        if n in ("ClericSleeves", "ClericInnerSleeveCuff", "ClericSleeveGoldTrim"):
            return ("ARMS_ONLY", None)
        if (
            n.startswith("ClericShoulderAmice")
            or n == "ClericCassockUpper"
            or n.startswith("ClericCross")
            or n.startswith("ClericChest")
        ):
            return ("TORSO_ONLY", None)
        return ("ORGANIC", None)

    if hero_name == "fantasy_rogue":
        if n.startswith("RogueDagger_L"):
            return ("RIGID", "Hand_L")
        if n.startswith("RogueDagger_R"):
            return ("RIGID", "Hand_R")
        if n.startswith("RogueHempRope") or n.startswith("RogueBelt") or n.startswith("RoguePouch"):
            return ("RIGID", "Pelvis")
        if n in ("RogueFaceMask", "RogueHairCap", "RogueHairLocks"):
            return ("RIGID", "Head")
        if n == "RogueNeckCowl":
            return ("NECK_COWL", None)
        if n.startswith("RogueThrow") or n == "RogueBaldricBuckle":
            return ("RIGID", "Spine")
        if n.startswith("RogueShoulderStud_L"):
            return ("RIGID", "UpperArm_L")
        if n.startswith("RogueShoulderStud_R"):
            return ("RIGID", "UpperArm_R")
        if n in ("RogueGloves", "RogueBracers", "RogueArmWrap_Hi", "RogueArmWrap_Lo"):
            return ("ARMS_ONLY", None)
        if n.startswith("RogueJerkinFlap"):
            return ("SKIRT", None)
        if n == "RogueThighStraps":
            return ("THIGHS_ONLY", None)
        if n.startswith("RogueJerkin") or n == "RogueBaldric" or n == "RogueChestPlacket" or n.startswith("RogueShoulderTier"):
            return ("TORSO_ONLY", None)
        return ("ORGANIC", None)

    return ("ORGANIC", None)


def _apply_gaussian_weights(dvert, p: Vector, cands: list, bone_segs: dict, bn_to_idx: dict, sigma: float):
    raw = []
    for bn in cands:
        d = core._point_seg_dist(p, *bone_segs[bn])
        w = math.exp(-((d / sigma) ** 2.1))
        raw.append((bn, w))
    raw.sort(key=lambda x: x[1], reverse=True)
    top = raw[:4]
    tot = sum(w for _, w in top)
    if tot < 1e-9:
        dvert[bn_to_idx[top[0][0]]] = 1.0
    else:
        for bn, w in top:
            nw = w / tot
            if nw >= 0.02:
                dvert[bn_to_idx[bn]] = nw


def assign_hero_weights(hero_name: str, meshes, arm_obj, lm: dict):
    """Surgical per-hero weight assignment: 100% rigid weapons/props, zero torn limbs or detached parts."""
    # Decimate high-res HeroBody BEFORE weighting so vertex groups are exact
    for obj in meshes:
        if not obj.data or len(obj.data.polygons) == 0:
            continue
        if obj.name == "HeroBody" and len(obj.data.vertices) > 9000:
            mod_d = obj.modifiers.new("BodyDec", "DECIMATE")
            mod_d.decimate_type = "COLLAPSE"
            mod_d.ratio = 0.55
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod_d.name)

    # Recess hidden HeroBody thigh/calf vertices under closed-front robes/cassocks (Mage, Cleric!)
    skirt_objs = [o for o in meshes if classify_hero_submesh(hero_name, o)[0] == "SKIRT"]
    core.recess_body_under_skirts(meshes, skirt_objs, lm)

    bone_segs = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones}
    all_bone_names = [b.name for b in arm_obj.data.bones if b.name != "Root"]
    bn_to_idx = {bn: i for i, bn in enumerate(all_bone_names)}

    bH = lm["bH"]
    pel_x = lm["pelvis"].x
    pel_z = lm["pelvis"].z
    sh_z = lm["sh_l"].z
    neck_z = lm["neck"].z
    knee_z = (lm["knee_l"].z + lm["knee_r"].z) * 0.5
    ankle_z = 0.085 * bH
    sigma = 0.065 * bH

    for obj in meshes:
        obj.vertex_groups.clear()
        vgs = {bn: obj.vertex_groups.new(name=bn) for bn in all_bone_names}

        mode, target = classify_hero_submesh(hero_name, obj)
        if mode == "RIGID":
            idxs = list(range(len(obj.data.vertices)))
            if idxs:
                vgs[target].add(idxs, 1.0, "REPLACE")
            continue

        bm = bmesh.new()
        bm.from_mesh(obj.data)
        dlay = bm.verts.layers.deform.verify()

        for v in bm.verts:
            p = v.co
            dvert = v[dlay]
            dvert.clear()

            if mode == "CLOAK":
                t_cloak = max(0.0, min(1.0, (sh_z - p.z) / max(0.25, sh_z - lm["cloak_tip"].z)))
                w_cloak = t_cloak ** 1.35
                w_chest = 1.0 - w_cloak
                if w_chest > 0.01:
                    dvert[bn_to_idx["Chest"]] = w_chest
                if w_cloak > 0.01:
                    dvert[bn_to_idx["Cloak_Back"]] = w_cloak
                continue

            if mode == "SKIRT":
                for bn, w in core.compute_skirt_weights(p, pel_x, pel_z, knee_z, bH):
                    dvert[bn_to_idx[bn]] = w
                continue

            if mode == "ARMS_ONLY":
                if p.x >= pel_x:
                    cands = ["Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                else:
                    cands = ["Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                _apply_gaussian_weights(dvert, p, cands, bone_segs, bn_to_idx, sigma * 0.90)
                continue

            if mode == "ARM_L":
                _apply_gaussian_weights(dvert, p, ["UpperArm_L", "Forearm_L", "Hand_L"], bone_segs, bn_to_idx, sigma * 0.85)
                continue

            if mode == "ARM_R":
                _apply_gaussian_weights(dvert, p, ["UpperArm_R", "Forearm_R", "Hand_R"], bone_segs, bn_to_idx, sigma * 0.85)
                continue

            if mode == "TORSO_ONLY":
                cands = ["Pelvis", "Spine", "Chest", "Neck"]
                _apply_gaussian_weights(dvert, p, cands, bone_segs, bn_to_idx, sigma)
                continue

            if mode == "NECK_COWL":
                # Smooth vertical blend from Chest (z <= 0.86) -> Neck (0.94) -> Head (z >= 1.01)
                t = max(0.0, min(1.0, (p.z - 0.84) / 0.18))
                if t < 0.5:
                    u = t * 2.0
                    dvert[bn_to_idx["Chest"]] = 1.0 - u
                    dvert[bn_to_idx["Neck"]] = u
                else:
                    u = (t - 0.5) * 2.0
                    dvert[bn_to_idx["Neck"]] = 1.0 - u
                    dvert[bn_to_idx["Head"]] = u
                continue

            if mode == "WAIST_CHAIN_L":
                # Smooth blend from Pelvis (x <= 0.04) to Hand_L (x >= 0.28)
                t = max(0.0, min(1.0, (p.x - 0.04) / 0.24))
                if 1.0 - t > 0.01:
                    dvert[bn_to_idx["Pelvis"]] = 1.0 - t
                if t > 0.01:
                    dvert[bn_to_idx["Hand_L"]] = t
                continue

            if mode == "THIGHS_ONLY":
                dvert[bn_to_idx["Thigh_L" if p.x >= pel_x else "Thigh_R"]] = 1.0
                continue

            # ORGANIC (HeroBody, boots, cuisses, etc.)
            # Special Ranger check: right forearm/hand reaches across in front of chest/neck (y < -0.15, z > 1.06)!
            if hero_name == "fantasy_ranger" and p.z > 1.04 and p.y < -0.155 and p.x < 0.08:
                d_hr = min(
                    core._point_seg_dist(p, *bone_segs["Forearm_R"]),
                    core._point_seg_dist(p, *bone_segs["Hand_R"]),
                )
                d_hd = min(
                    core._point_seg_dist(p, *bone_segs["Chest"]),
                    core._point_seg_dist(p, *bone_segs["Neck"]),
                    core._point_seg_dist(p, *bone_segs["Head"]),
                )
                if d_hr < d_hd * 1.15 and d_hr < 0.14:
                    _apply_gaussian_weights(dvert, p, ["Forearm_R", "Hand_R"], bone_segs, bn_to_idx, sigma * 0.75)
                    continue

            if p.z < pel_z - 0.04 * bH:
                is_left = p.x >= pel_x
                sfx = "_L" if is_left else "_R"
                d_arm_l = min(core._point_seg_dist(p, *bone_segs["Forearm_L"]), core._point_seg_dist(p, *bone_segs["Hand_L"]))
                d_arm_r = min(core._point_seg_dist(p, *bone_segs["Forearm_R"]), core._point_seg_dist(p, *bone_segs["Hand_R"]))
                d_leg = min(core._point_seg_dist(p, *bone_segs["Thigh" + sfx]), core._point_seg_dist(p, *bone_segs["Shin" + sfx]))
                if d_arm_l < d_leg * 0.78 and d_arm_l < 0.15 * bH:
                    cands = ["UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_arm_r < d_leg * 0.78 and d_arm_r < 0.15 * bH:
                    cands = ["UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    if p.z <= ankle_z:
                        dvert[bn_to_idx["Foot" + sfx]] = 1.0
                        continue
                    elif p.z < ankle_z + 0.055 * bH:
                        t_s = (p.z - ankle_z) / (0.055 * bH)
                        dvert[bn_to_idx["Foot" + sfx]] = 1.0 - t_s
                        dvert[bn_to_idx["Shin" + sfx]] = t_s
                        continue
                    elif p.z < knee_z - 0.045 * bH:
                        dvert[bn_to_idx["Shin" + sfx]] = 1.0
                        continue
                    elif p.z < knee_z + 0.045 * bH:
                        t_k = (p.z - (knee_z - 0.045 * bH)) / (0.090 * bH)
                        dvert[bn_to_idx["Shin" + sfx]] = 1.0 - t_k
                        dvert[bn_to_idx["Thigh" + sfx]] = t_k
                        continue
                    else:
                        cands = ["Pelvis", "Thigh" + sfx]
            elif p.z > neck_z + 0.02 * bH:
                d_head = core._point_seg_dist(p, *bone_segs["Head"])
                d_al = min(core._point_seg_dist(p, *bone_segs["UpperArm_L"]), core._point_seg_dist(p, *bone_segs["Forearm_L"]), core._point_seg_dist(p, *bone_segs["Hand_L"]))
                d_ar = min(core._point_seg_dist(p, *bone_segs["UpperArm_R"]), core._point_seg_dist(p, *bone_segs["Forearm_R"]), core._point_seg_dist(p, *bone_segs["Hand_R"]))
                if d_al < d_head * 0.85 and p.x > pel_x + 0.12 * bH:
                    cands = ["Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_ar < d_head * 0.85 and p.x < pel_x - 0.12 * bH:
                    cands = ["Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    cands = ["Neck", "Head"]
            else:
                d_torso = min(
                    core._point_seg_dist(p, *bone_segs["Pelvis"]),
                    core._point_seg_dist(p, *bone_segs["Spine"]),
                    core._point_seg_dist(p, *bone_segs["Chest"]),
                )
                d_al = min(
                    core._point_seg_dist(p, *bone_segs["UpperArm_L"]),
                    core._point_seg_dist(p, *bone_segs["Forearm_L"]),
                    core._point_seg_dist(p, *bone_segs["Hand_L"]),
                )
                d_ar = min(
                    core._point_seg_dist(p, *bone_segs["UpperArm_R"]),
                    core._point_seg_dist(p, *bone_segs["Forearm_R"]),
                    core._point_seg_dist(p, *bone_segs["Hand_R"]),
                )
                if d_al < d_torso * 0.92 and p.x > pel_x + 0.08 * bH:
                    cands = ["Chest", "Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_ar < d_torso * 0.92 and p.x < pel_x - 0.08 * bH:
                    cands = ["Chest", "Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    cands = ["Pelvis", "Spine", "Chest", "Neck"]
                    if p.z < pel_z + 0.05 * bH:
                        cands.append("Thigh_L" if p.x >= pel_x else "Thigh_R")

            _apply_gaussian_weights(dvert, p, cands, bone_segs, bn_to_idx, sigma)

        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()


def override_hero_clips_if_needed(hero_name: str, arm_obj, bH: float):
    """Hero-specific polish for animations that need custom clearance (e.g. Cleric raised Monstrance)."""
    sc = bH / 1.6

    def _replace_action(act_name, frames):
        if arm_obj.animation_data:
            for tr in list(arm_obj.animation_data.nla_tracks):
                if tr.name == act_name:
                    arm_obj.animation_data.nla_tracks.remove(tr)
        old = bpy.data.actions.get(act_name)
        if old:
            bpy.data.actions.remove(old)
        core.build_action(arm_obj, act_name, frames)

    if hero_name == "fantasy_cleric":
        # Cleric's Right hand is ALREADY raised holding the Sun Monstrance (z=1.23..1.61)!
        # Keep Monstrance held aloft cleanly without clipping his head on UseItem/Throw/Cast/Attack!
        _replace_action("Attack", [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.025 * sc),
                "Pelvis": (-4, 0, -10),
                "Spine": (-10, 0, -10),
                "Chest": (-12, 0, -10),
                "Head": (-8, 0, 12),
                "UpperArm_R": (-24, -14, 14),
                "Forearm_R": (-10, 0, 6),
                "UpperArm_L": (18, 14, -18),
                "Forearm_L": (-14, 0, -10),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.09 * sc, -0.02 * sc),
                "Pelvis": (8, 0, 14),
                "Spine": (12, 0, 14),
                "Chest": (14, 0, 14),
                "Head": (-10, 0, -14),
                "UpperArm_R": (-16, 8, -20),
                "Forearm_R": (16, 0, -10),
                "UpperArm_L": (-44, -10, 24),
                "Forearm_L": (-16, 0, 12),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.04 * sc, 0.0),
                "Spine": (5, 0, 6),
                "Chest": (5, 0, 6),
                "UpperArm_L": (-20, 0, 10),
                "UpperArm_R": (-8, 0, -8),
            }),
            (18, {}),
        ])
        _replace_action("Cast", [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.0, 0.03 * sc),
                "Spine": (-8, 0, 0),
                "Chest": (-10, 0, 0),
                "Head": (-12, 0, 0),
                "UpperArm_R": (-28, -16, 8),
                "Forearm_R": (-8, 0, -6),
                "UpperArm_L": (-48, 16, 6),
                "Forearm_L": (-20, 0, 12),
            }),
            (11, {
                ("LOC", "Pelvis"): (0.0, -0.04 * sc, 0.04 * sc),
                "Spine": (-4, 0, 0),
                "Chest": (-6, 0, 0),
                "Head": (-8, 0, 0),
                "UpperArm_R": (-22, -22, -10),
                "Forearm_R": (6, 0, -8),
                "UpperArm_L": (-40, 24, 14),
                "Forearm_L": (-10, 0, 10),
            }),
            (19, {}),
        ])
        _replace_action("UseItem", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.02 * sc),
                "Spine": (6, 2, 4),
                "Chest": (5, 2, 4),
                "Head": (10, 2, 6),
                "UpperArm_L": (12, 8, 12),
                "Forearm_L": (-16, 0, 14),
                "UpperArm_R": (-6, -12, -8),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, 0.01 * sc, 0.01 * sc),
                "Spine": (-6, -2, -4),
                "Chest": (-8, -2, -4),
                "Head": (-14, -2, 6),
                "UpperArm_L": (-36, -10, 22),
                "Forearm_L": (-26, 0, 22),
                "UpperArm_R": (-12, -16, -10),
                "Forearm_R": (6, 0, -8),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, 0.015 * sc, 0.02 * sc),
                "Spine": (-9, -2, -4),
                "Chest": (-11, -2, -4),
                "Head": (-18, -2, 4),
                "UpperArm_L": (-40, -12, 24),
                "Forearm_L": (-30, 0, 24),
                "UpperArm_R": (-14, -18, -10),
                "Forearm_R": (8, 0, -8),
            }),
            (18, {
                ("LOC", "Pelvis"): (0.0, -0.015 * sc, 0.02 * sc),
                "Spine": (-4, 0, 0),
                "Chest": (-6, 0, 0),
                "UpperArm_L": (-16, 10, -6),
                "UpperArm_R": (-6, -8, 4),
            }),
            (21, {}),
        ])
        _replace_action("Throw", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, -0.03 * sc),
                "Pelvis": (4, 0, -20),
                "Spine": (-8, -5, -16),
                "Chest": (-10, -6, -16),
                "Head": (4, 0, 24),
                "UpperArm_L": (-64, 18, -18),
                "Forearm_L": (-24, 0, -10),
                "UpperArm_R": (-10, -14, 10),
            }),
            (9, {
                ("LOC", "Pelvis"): (0.0, -0.13 * sc, -0.02 * sc),
                "Pelvis": (10, 0, 20),
                "Spine": (14, 5, 16),
                "Chest": (16, 6, 18),
                "Head": (-10, 0, -22),
                "Thigh_R": (-16, 0, 0), "Shin_R": (20, 0, 0),
                "UpperArm_L": (-16, -12, 38),
                "Forearm_L": (14, 0, 18),
                "UpperArm_R": (8, -12, -14),
            }),
            (16, {}),
        ])

    elif hero_name == "fantasy_rogue":
        # Rogue is already crouched (bH=1.201); keep Death pelvis drop slightly shallower so torso rests cleanly on z=0!
        _replace_action("Death", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.07 * sc, -0.05 * sc),
                "Pelvis": (-12, 6, -10),
                "Spine": (-14, 6, -8),
                "Chest": (-16, 8, -10),
                "Head": (-20, -10, 14),
                "Thigh_L": (-14, 0, 0), "Shin_L": (24, 0, 0),
                "Thigh_R": (-12, 0, 0), "Shin_R": (22, 0, 0),
                "UpperArm_L": (-18, 24, -14),
                "UpperArm_R": (-16, -24, 14),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, 0.16 * sc, -0.22 * sc),
                "Pelvis": (-34, 10, -14),
                "Spine": (-12, 6, -6),
                "Chest": (-10, 6, -8),
                "Head": (-16, -12, 10),
                "Thigh_L": (-36, 8, 0), "Shin_L": (58, 0, 0),
                "Thigh_R": (-32, -8, 0), "Shin_R": (54, 0, 0),
                "UpperArm_L": (14, 32, -12),
                "UpperArm_R": (12, -32, 12),
            }),
            (21, {
                ("LOC", "Pelvis"): (0.0, 0.30 * sc, -0.28 * bH),
                "Pelvis": (-70, 8, -10),
                "Spine": (-6, 4, -4),
                "Chest": (-6, 4, -4),
                "Head": (-10, -12, 14),
                "Thigh_L": (-8, 10, 0), "Shin_L": (16, 0, 0),
                "Thigh_R": (4, -8, 0), "Shin_R": (12, 0, 0),
                "UpperArm_L": (16, 40, -14),
                "Forearm_L": (-12, 0, 0),
                "UpperArm_R": (14, -36, 14),
                "Forearm_R": (-10, 0, 0),
            }),
        ])


def classify_hero_gear_slot(hero_name: str, obj_name: str) -> str:
    """
    Partition each hero's sub-meshes into clean modular visual slots (all skinned to the SAME Armature!)
    so runtime equipment swaps can toggle default weapons/shields/mantles and re-style armor cleanly:
      - 'body'           : always-visible core anatomy, boots, belts, scabbards, hair, eyes, packs
      - 'armor'          : primary outfit layer (tunic/surcoat/cuirass/robe/jerkin/sleeves) — tintable & material-swappable!
      - 'mantle'         : removable default pauldrons / fur mantle / shoulder cape (hidden when replaced by 3D armor overlay!)
      - 'default_weapon' : removable starting weapon (hidden when any non-starter weapon is equipped!)
      - 'default_shield' : removable offhand shield / censer (hidden when equipping 2H / dual-wield weapons!)
    """
    n = obj_name
    nl = n.lower()

    if n in ("HeroBody", "HeroEye_L", "HeroEye_R"):
        return "body"

    if hero_name == "fantasy_knight":
        if n == "KnightSwordBaldric" or n == "KnightBaldricBuckle":
            return "body"
        if n.startswith("KnightSword"):
            return "default_weapon"
        if n.startswith("KnightShield"):
            return "default_shield"
        if n.startswith("KnightPauldron_"):
            return "mantle"
        if (
            n == "KnightPlackart"
            or n.startswith("KnightSurcoat")
            or n.startswith("KnightTabard")
            or n == "KnightMailSkirt"
            or n.startswith("KnightGorget")
            or n.startswith("KnightRondel")
            or n.startswith("KnightTasset")
            or n.startswith("KnightHelm")
            or n in ("KnightGauntlets", "KnightVambraces", "KnightRerebraces", "KnightCouter_L", "KnightCouter_R")
            or n.startswith("KnightPoleyn_")
        ):
            return "armor"
        return "body"

    if hero_name == "fantasy_mage":
        if n.startswith("MageStaff_") or n.startswith("MageLantern_"):
            return "default_weapon"
        if n == "MageFlowingCape" or n.startswith("MageShoulderMantle"):
            return "mantle"
        if (
            n == "MageTunic"
            or n.startswith("MageChest")
            or n.startswith("MageFrog")
            or n in ("MageSleeves", "MageInnerSleeveCuff", "MageSleeveBronzeTrim")
            or n.startswith("MageInnerRobeSkirt")
            or n.startswith("MageOuterRobeSkirt")
            or n in ("MageHood", "MageCowlCollarFold")
            or n.startswith("MageThroatBrooch")
        ):
            return "armor"
        return "body"

    if hero_name == "fantasy_ranger":
        if n.startswith("RangerBow") or n == "RangerArrowRest" or n.startswith("RangerDrawnArrow"):
            return "default_weapon"
        if n == "RangerCloak" or n.startswith("RangerFurMantle"):
            return "mantle"
        if (
            n == "RangerJerkin"
            or n.startswith("RangerCoat")
            or n == "RangerCrossStrap"
            or n.startswith("RangerChest")
            or n.startswith("RangerLapelStud")
            or n.startswith("RangerStrapStud")
            or n in ("RangerLeftBracer", "RangerRightWrist")
        ):
            return "armor"
        return "body"

    if hero_name == "fantasy_cleric":
        if n.startswith("ClericRelic_"):
            return "default_weapon"
        if n.startswith("ClericCenser_"):
            return "default_shield"
        if n.startswith("ClericShoulderAmice"):
            return "mantle"
        if (
            n == "ClericCassockUpper"
            or n == "ClericCassockSkirt"
            or n.startswith("ClericScapular")
            or n in ("ClericSleeves", "ClericInnerSleeveCuff", "ClericSleeveGoldTrim")
            or n.startswith("ClericCross")
            or n.startswith("ClericChest")
        ):
            return "armor"
        return "body"

    if hero_name == "fantasy_rogue":
        if n.startswith("RogueDagger_L") or n.startswith("RogueDagger_R"):
            return "default_weapon"
        if n.startswith("RogueShoulderTier") or n.startswith("RogueShoulderStud_"):
            return "mantle"
        if (
            n.startswith("RogueJerkin")
            or n == "RogueChestPlacket"
            or n == "RogueNeckCowl"
            or n in ("RogueGloves", "RogueBracers", "RogueArmWrap_Hi", "RogueArmWrap_Lo", "RogueThighStraps")
        ):
            return "armor"
        return "body"

    return "body"


def add_hero_equipment_sockets(hero_name: str, arm_obj, lm: dict):
    """
    Add 10 calibrated, non-deforming Socket_* bones directly to the hero's Armature in
    canonical Y-up, Z-forward Three.js space (Blender +Z=Up, -Y=Forward, +X=Left)!
    Every equipment GLB attaches at (0,0,0) on its Socket_* bone and animates seamlessly
    through Idle, Walk, Attack, Cast, UseItem, Throw, Hit, and Death!
    """
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_obj.data.edit_bones

    bH = lm["bH"]
    is_cleric = (hero_name == "fantasy_cleric")
    main_parent = "Hand_R" if is_cleric else "Hand_L"
    off_parent = "Hand_L" if is_cleric else "Hand_R"
    main_pos = (lm["hand_r"] if is_cleric else lm["hand_l"]).copy()
    off_pos = (lm["hand_l"] if is_cleric else lm["hand_r"]).copy()

    ch = lm["chest"].copy()
    sh_l = lm["sh_l"].copy()
    sh_r = lm["sh_r"].copy()
    hd = lm["head"].copy()
    pel = lm["pelvis"].copy()

    # Fine-tuned anatomical socket anchors per hero silhouette
    head_crown_dz = 0.058 if hero_name == "fantasy_knight" else (0.048 if hero_name == "fantasy_mage" else 0.045)
    sh_out = 0.042 if hero_name != "fantasy_rogue" else 0.032

    sockets = [
        ("Socket_Weapon_Main", main_parent, main_pos),
        ("Socket_Weapon_Off",  off_parent,  off_pos),
        ("Socket_Chest",       "Chest",     Vector((ch.x, ch.y, ch.z + 0.015))),
        ("Socket_Pauldron_L",  "UpperArm_L", Vector((sh_l.x + sh_out, sh_l.y, sh_l.z + 0.012))),
        ("Socket_Pauldron_R",  "UpperArm_R", Vector((sh_r.x - sh_out, sh_r.y, sh_r.z + 0.012))),
        ("Socket_Cloak",       "Cloak_Back", Vector((ch.x, ch.y + 0.095, sh_l.z + 0.015))),
        ("Socket_Head",        "Head",      Vector((hd.x, hd.y - 0.005, hd.z + head_crown_dz))),
        ("Socket_Relic_Hip",   "Pelvis",    Vector((pel.x + 0.165, pel.y - 0.025, pel.z + 0.025))),
        ("Socket_Relic_Float", "Chest",     Vector((sh_r.x - 0.18, ch.y + 0.05, sh_r.z + 0.25))),
        ("Socket_Ring",        off_parent,  off_pos + Vector((0.0, -0.025, 0.0))),
    ]

    for sname, parent_bn, pos in sockets:
        b = eb.new(sname)
        b.use_deform = False
        b.head = pos.copy()
        b.tail = pos + Vector((0.0, 0.0, 0.12))
        # Align local +Z along Blender -Y (= Three.js +Z Forward) while +Y is Blender +Z (= Three.js +Y Up)!
        b.align_roll(Vector((0.0, -1.0, 0.0)))
        if parent_bn in eb:
            b.parent = eb[parent_bn]
            b.use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")


def bake_hero_modular_slots(hero_name: str, meshes, arm_obj):
    """Bake vertex colors & merge each hero's meshes cleanly BY SLOT (body/armor/mantle/default_weapon/default_shield)."""
    slot_groups = {}
    for o in list(meshes):
        slot = classify_hero_gear_slot(hero_name, o.name)
        slot_groups.setdefault(slot, []).append(o)

    all_merged = []
    for slot in ("body", "armor", "mantle", "default_weapon", "default_shield"):
        objs = slot_groups.get(slot, [])
        if not objs:
            continue
        merged = core.bake_vertex_colors_and_merge_skinned(objs, arm_obj, f"{hero_name}__{slot}")
        all_merged.extend(merged)
    return all_merged


def process_hero(hero_name: str, style: str, atk_windup_f: int, atk_impact_f: int):
    raw_path = os.path.join(RAW_DIR, f"{hero_name}.glb")
    out_path = os.path.join(OUT_DIR, f"{hero_name}.glb")
    qa_png = os.path.join(QA_DIR, f"qa_{hero_name}.png")

    print(f"\n==================== {hero_name} (style={style}) ====================")
    meshes = core.import_raw_glb(raw_path)
    kept, H, removed = core.strip_tabletop_base_and_ground(meshes)
    print(f"  Base stripped: {removed} removed, {len(kept)} kept, H={H:.3f}")

    lm = core.measure_biped_landmarks(kept, H)
    refine_hero_landmarks(hero_name, kept, lm)
    bH = lm["bH"]
    print(f"  bH={bH:.3f} | hand_l=({lm['hand_l'].x:+.2f},{lm['hand_l'].y:+.2f},{lm['hand_l'].z:+.2f}) | hand_r=({lm['hand_r'].x:+.2f},{lm['hand_r'].y:+.2f},{lm['hand_r'].z:+.2f})")

    arm_obj = core.build_biped_armature(hero_name, lm)
    assign_hero_weights(hero_name, kept, arm_obj, lm)
    add_hero_equipment_sockets(hero_name, arm_obj, lm)
    merged = bake_hero_modular_slots(hero_name, kept, arm_obj)
    print(f"  Merged into {len(merged)} modular SkinnedMesh(es): {[o.name for o in merged]}")

    core.create_biped_animations(arm_obj, style=style, is_npc=False, bH=bH)
    override_hero_clips_if_needed(hero_name, arm_obj, bH)

    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks]
    print(f"  NLA Clips ({len(clips)}): {clips}")

    core.export_animated_glb(out_path, arm_obj, use_draco=True)
    sz = os.path.getsize(out_path)
    print(f"  EXPORTED: {out_path} ({sz:,} bytes / {sz/1024:.1f} KB)")

    samples = [
        ("Idle",    14,           "Idle"),
        ("Walk",     0,           "Walk_0"),
        ("Walk",     5,           "Walk_5"),
        ("Walk",    10,           "Walk_10"),
        ("Walk",    15,           "Walk_15"),
        ("Attack",  atk_windup_f, "Atk_Wind"),
        ("Attack",  atk_impact_f, "Atk_Hit"),
        ("Cast",    11,           "Cast"),
        ("UseItem", 14,           "UseItem"),
        ("Throw",    9,           "Throw"),
        ("Hit",      3,           "Hit"),
        ("Death",   21,           "Death"),
    ]
    core.render_animation_contact_sheet(arm_obj, qa_png, samples, title=hero_name)


def main():
    # Optional CLI filter: blender -b -P rig_batch_heroes.py -- fantasy_ranger
    only = None
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        if idx + 1 < len(sys.argv):
            only = set(sys.argv[idx + 1:])

    for hero_name, style, wf, impf in HERO_SPECS:
        if only and hero_name not in only:
            continue
        process_hero(hero_name, style, wf, impf)


if __name__ == "__main__":
    main()
