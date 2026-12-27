r"""
MONTAILLOU: THE SEVEN HEARTHS — Batch Hero Rigging, Animation, Export & QA Sheet Renderer
Processes all 5 Hero GLBs from raw pristine models into D:\Montaillou\models\:
  1. fantasy_knight.glb  (Ser Alaric     — sword_shield)
  2. fantasy_mage.glb    (Mireille       — staff_l)
  3. fantasy_ranger.glb  (Benoit         — bow)
  4. fantasy_cleric.glb  (Brother Tomas  — staff_r)
  5. fantasy_rogue.glb   (Corinne        — stealth)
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
TILES_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_tiles"
QA_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_qa"

HERO_SPECS = [
    ("fantasy_knight", "sword_shield", 10, 12),
    ("fantasy_mage",   "staff_l",      10, 12),
    ("fantasy_ranger", "bow",          10, 12),
    ("fantasy_cleric", "staff_r",      10, 12),
    ("fantasy_rogue",  "stealth",       9, 11),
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
        # Exact sculpted right elbow is raised high drawing the longbow at cheek height!
        lm["elbow_r"] = Vector((-0.285, -0.070, 1.225))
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
        if n.startswith("RangerDrawnArrow"):
            return ("RIGID", "BowArrow")
        if n.startswith("RangerBow") or n == "RangerArrowRest":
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
        if n.startswith("RogueShoulderTier"):
            return ("UPPER_ARMS_ONLY", None)
        if n in ("RogueGloves", "RogueBracers", "RogueArmWrap_Hi", "RogueArmWrap_Lo"):
            return ("ARMS_ONLY", None)
        if n.startswith("RogueJerkinFlap"):
            return ("SKIRT", None)
        if n == "RogueThighStraps":
            return ("THIGHS_ONLY", None)
        if n.startswith("RogueJerkin") or n == "RogueBaldric" or n == "RogueChestPlacket":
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

            if mode == "UPPER_ARMS_ONLY":
                dvert[bn_to_idx["UpperArm_L" if p.x >= pel_x else "UpperArm_R"]] = 1.0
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
            # Special Ranger check: right arm is sculpted high drawing bowstring!
            # Keep right forearm/hand strictly on Forearm_R/Hand_R AND outer right upper arm (x < -0.175)
            # strictly on UpperArm_R/Forearm_R so Chest/Shoulder_R NEVER pin his bicep up when arm lowers!
            if hero_name == "fantasy_ranger":
                if p.z > 1.04 and p.y < -0.155 and p.x < 0.08:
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
                if p.z > 0.98 and p.x < pel_x - 0.175:
                    _apply_gaussian_weights(dvert, p, ["UpperArm_R", "Forearm_R", "Hand_R"], bone_segs, bn_to_idx, sigma * 0.80)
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


def add_ranger_bow_arrow_bone(arm_obj, lm: dict):
    """Add dedicated BowArrow deform bone parented to Hand_L at lm['hand_l'] so arrow hides/shows cleanly."""
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_obj.data.edit_bones
    b = eb.new("BowArrow")
    b.use_deform = True
    b.head = lm["hand_l"].copy()
    b.tail = lm["hand_l"] + Vector((0.0, -0.10, 0.0))
    if "Hand_L" in eb:
        b.parent = eb["Hand_L"]
        b.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")


def get_hero_anim_config(hero_name: str, bH: float):
    """
    Concept-Art-Faithful Dual-Stance Pose & Action Configurations for Plates 1-5!
    Character space: +X = Character Left, -Y = Forward, +Z = Up.
    Returns dict with:
      explore_base, combat_base, scale_bones, custom_fidget,
      custom_attack, custom_cast, custom_use_item, custom_throw
    """
    sc = bH / 1.6

    if hero_name == "fantasy_knight":
        # PLATE 1: SER ALARIC — KNIGHT
        # Rest: shield on Forearm_R (vertical +Z, top near elbow, point near hand); sword on Hand_L (pointing up-forward).
        explore_base = {
            "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.05, 0.999),
            ("DIR", "Spine"):  (0.0, -0.06, 0.998),
            ("DIR", "Chest"):  (0.0,  0.00, 1.000),
            ("DIR", "Neck"):   (0.0, -0.10, 0.995),
            ("DIR", "Head"):   (0.0,  0.00, 1.000),
            ("DIR", "Thigh_L"): (0.06, -0.04, -0.997),
            ("DIR", "Shin_L"):  (0.04,  0.04, -0.998),
            ("DIR", "Foot_L"):  (0.06, -0.995, -0.08),
            ("DIR", "Thigh_R"): (-0.06, -0.04, -0.997),
            ("DIR", "Shin_R"):  (-0.04,  0.04, -0.998),
            ("DIR", "Foot_R"):  (-0.06, -0.995, -0.08),
            # Right Shield Arm: dropped cleanly DOWN so kite shield hangs low at right hip, facing outward!
            "Shoulder_R": (0.0, -7.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.28, 0.14, -0.95),
            ("DIR", "Forearm_R"):  (-0.26, -0.18, -0.95, 16.0),
            # Left Sword Arm: lowered comfortably down so broadsword points gently downward-outward!
            "Shoulder_L": (0.0, 6.0, 0.0),
            ("DIR", "UpperArm_L"): (0.30, 0.08, -0.95),
            ("DIR", "Forearm_L"):  (0.28, -0.34, -0.90),
            "Hand_L": (58.0, -14.0, -12.0),
        }
        combat_base = {
            "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.14, 0.990), "Pelvis": (0.0, 0.0, -10.0),
            ("DIR", "Spine"):  (0.0, -0.16, 0.987), "Spine":  (0.0, 0.0, -6.0),
            ("DIR", "Chest"):  (0.0, -0.12, 0.993), "Chest":  (0.0, 0.0, -4.0),
            ("DIR", "Neck"):   (0.0, -0.14, 0.990),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-6.0, 0.0, 18.0),
            ("DIR", "Thigh_L"): (0.26, -0.44, -0.86),
            ("DIR", "Shin_L"):  (0.22,  0.22, -0.95),
            ("DIR", "Foot_L"):  (0.18, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.26, -0.36, -0.90),
            ("DIR", "Shin_R"):  (-0.20,  0.22, -0.95),
            ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
            # Kite Shield HOISTED HIGH defensively across front-right chest (upright!)
            ("DIR", "UpperArm_R"): (-0.36, -0.78, -0.51),
            ("DIR", "Forearm_R"):  (0.16, -0.48, -0.86, -16.0),
            # Broadsword RAISED UPWARD & OUTWARD ready to cleave!
            ("DIR", "UpperArm_L"): (0.52, -0.22, -0.83),
            ("DIR", "Forearm_L"):  (0.48, -0.78,  0.40),
            "Hand_L": (-24.0, 10.0, -14.0),
        }
        # Panel 4: Attack — Steel Cleave (peak at frame 10!)
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4.0, 0.0, -18.0), "Spine": (-8.0, -4.0, -14.0), "Chest": (-10.0, -5.0, -16.0),
                "Head": (4.0, 0.0, 26.0),
                ("DIR", "UpperArm_L"): (0.68, 0.44, 0.58),
                ("DIR", "Forearm_L"):  (0.46, 0.24, 0.85),
                "Hand_L": (-26.0, 14.0, -10.0),
                ("DIR", "UpperArm_R"): (-0.26, -0.86, -0.44),
                ("DIR", "Forearm_R"):  (0.28, -0.50, -0.82, -18.0),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.16 * sc, 0.0), "_GROUND": 0.0,
                ("DIR", "Pelvis"): (0.0, -0.26, 0.966), "Pelvis": (0.0, 0.0, 26.0),
                ("DIR", "Spine"):  (0.0, -0.28, 0.960), "Spine":  (0.0, 4.0, 16.0),
                ("DIR", "Chest"):  (0.0, -0.24, 0.971), "Chest":  (0.0, 5.0, 18.0),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-10.0, 0.0, -32.0),
                ("DIR", "Thigh_L"): (0.24, -0.66, -0.71),
                ("DIR", "Shin_L"):  (0.18,  0.08, -0.98),
                ("DIR", "Foot_L"):  (0.20, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.34, 0.56, -0.75),
                ("DIR", "Shin_R"):  (-0.28, 0.52, -0.81),
                ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
                # Sword arm extended far forward-down-outward sweeping steel cleave!
                ("DIR", "UpperArm_L"): (0.42, -0.84, -0.34),
                ("DIR", "Forearm_L"):  (0.46, -0.78, -0.42),
                "Hand_L": (72.0, -34.0, 18.0),
                # Shield arm swept back-right for athletic counterbalance!
                ("DIR", "UpperArm_R"): (-0.68, 0.34, -0.65),
                ("DIR", "Forearm_R"):  (-0.44, -0.26, -0.86, 18.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4.0, 0.0, 10.0), "Spine": (6.0, 2.0, 8.0), "Chest": (6.0, 2.0, 10.0),
                ("DIR", "UpperArm_L"): (0.42, -0.64, -0.64),
                ("DIR", "Forearm_L"):  (0.32, -0.78, -0.54),
                "Hand_L": (30.0, -8.0, -8.0),
            }),
            (20, {}),
        ]
        # Panel 5: Cast — Bastion Vow (peak at frame 12!)
        custom_cast = [
            (0, {}),
            (6, {
                "_GROUND": 0.0,
                "Spine": (-4.0, 0.0, 0.0), "Chest": (-6.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.30, -0.82, -0.49),
                ("DIR", "Forearm_R"):  (0.24, -0.48, -0.84, -18.0),
                ("DIR", "UpperArm_L"): (0.58, -0.24, 0.24),
                ("DIR", "Forearm_L"):  (0.36, -0.34, 0.87),
            }),
            (12, {
                "_GROUND": 0.0,
                ("DIR", "Pelvis"): (0.0, -0.08, 0.997), "Pelvis": (0.0, 0.0, -6.0),
                ("DIR", "Spine"):  (0.0,  0.04, 0.999),
                ("DIR", "Chest"):  (0.0,  0.08, 0.997),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head": (-8.0, 0.0, 8.0),
                ("DIR", "Thigh_L"): (0.24, -0.28, -0.93),
                ("DIR", "Shin_L"):  (0.18,  0.14, -0.97),
                ("DIR", "Foot_L"):  (0.18, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.24, -0.28, -0.93),
                ("DIR", "Shin_R"):  (-0.18,  0.14, -0.97),
                ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
                # Shield slammed upright forward-right with aura!
                ("DIR", "UpperArm_R"): (-0.32, -0.82, -0.48),
                ("DIR", "Forearm_R"):  (0.20, -0.44, -0.88, -20.0),
                # Sword arm raised HIGH SKYWARD above helmet!
                ("DIR", "UpperArm_L"): (0.54, -0.14, 0.83),
                ("DIR", "Forearm_L"):  (0.14, -0.16, 0.98),
                "Hand_L": (-10.0, 62.0, 26.0),
            }),
            (18, {
                "_GROUND": 0.0,
                ("DIR", "UpperArm_L"): (0.56, -0.24, 0.22),
                ("DIR", "Forearm_L"):  (0.42, -0.60, 0.68),
            }),
            (22, {}),
        ]
        # Panel 6: UseItem — Drink Tonic (peak at frame 14!, built on explore_base!)
        custom_use_item = [
            (0, {}),
            (5, {
                "_GROUND": 0.0,
                "Spine": (4.0, 2.0, 4.0), "Head": (8.0, 2.0, 6.0),
                ("DIR", "UpperArm_L"): (0.34, -0.20, -0.92),
                ("DIR", "Forearm_L"):  (0.06, -0.58, -0.81),
                "Hand_L": (42.0, -24.0, -18.0),
            }),
            (11, {
                "_GROUND": 0.0,
                "Spine": (-4.0, -2.0, -4.0), "Chest": (-6.0, -2.0, -4.0), "Head": (-14.0, -2.0, 8.0),
                ("DIR", "UpperArm_L"): (0.42, -0.72, -0.55),
                ("DIR", "Forearm_L"):  (-0.22, -0.64, 0.74),
                ("DIR", "Hand_L"):     (0.68, -0.60, -0.42, 0.0),
                "Hand_L": (34.0, -20.0, 12.0),
            }),
            (14, {
                "_GROUND": 0.0,
                "Spine": (-6.0, -2.0, -4.0), "Chest": (-8.0, -2.0, -4.0), "Head": (-18.0, -3.0, 8.0),
                ("DIR", "UpperArm_L"): (0.40, -0.75, -0.53),
                ("DIR", "Forearm_L"):  (-0.22, -0.64, 0.74),
                ("DIR", "Hand_L"):     (0.68, -0.60, -0.42, 0.0),
                "Hand_L": (36.0, -22.0, 12.0),
            }),
            (19, {
                "_GROUND": 0.0,
                "Spine": (-2.0, 0.0, 0.0), "Head": (-6.0, 0.0, 4.0),
                ("DIR", "UpperArm_L"): (0.38, -0.34, -0.86),
                ("DIR", "Forearm_L"):  (0.20, -0.62, -0.76),
                "Hand_L": (46.0, -18.0, -14.0),
            }),
            (24, {}),
        ]
        # Throw (peak at frame 10!, built on combat_base)
        custom_throw = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4.0, 0.0, -20.0), "Spine": (-8.0, -4.0, -16.0), "Chest": (-10.0, -5.0, -16.0),
                "Head": (4.0, 0.0, 26.0),
                ("DIR", "UpperArm_L"): (0.58, 0.48, 0.66),
                ("DIR", "Forearm_L"):  (0.28, 0.14, 0.95),
                "Hand_L": (-16.0, 12.0, -12.0),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (10.0, 0.0, 22.0), "Spine": (14.0, 5.0, 18.0), "Chest": (16.0, 5.0, 20.0),
                "Head": (-10.0, 0.0, -24.0),
                "Thigh_R": (-16.0, 0.0, 0.0), "Shin_R": (20.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.22, -0.96, -0.14),
                ("DIR", "Forearm_L"):  (0.06, -0.96, -0.26),
                "Hand_L": (76.0, -16.0, -12.0),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (5.0, 0.0, 8.0), "Chest": (5.0, 0.0, 8.0),
            }),
            (18, {}),
        ]
        return {
            "explore_base": explore_base,
            "combat_base": combat_base,
            "scale_bones": (),
            "custom_fidget": None,
            "custom_attack": custom_attack,
            "custom_cast": custom_cast,
            "custom_use_item": custom_use_item,
            "custom_throw": custom_throw,
        }

    if hero_name == "fantasy_mage":
        # PLATE 2: MIREILLE OF TOULOUSE — ARCANIST
        # Rest: Lantern Staff on Hand_L (planted vertically on z=0!); free spellcasting Right arm sticking out.
        explore_base = {
            "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.04, 0.999),
            ("DIR", "Spine"):  (0.0, -0.06, 0.998),
            ("DIR", "Chest"):  (0.0,  0.00, 1.000),
            ("DIR", "Neck"):   (0.0, -0.08, 0.997),
            ("DIR", "Head"):   (0.0,  0.00, 1.000),
            ("DIR", "Thigh_L"): (0.05, -0.04, -0.998),
            ("DIR", "Shin_L"):  (0.03,  0.03, -0.999),
            ("DIR", "Foot_L"):  (0.04, -0.995, -0.08),
            ("DIR", "Thigh_R"): (-0.05, -0.04, -0.998),
            ("DIR", "Shin_R"):  (-0.03,  0.03, -0.999),
            ("DIR", "Foot_R"):  (-0.04, -0.995, -0.08),
            # Left Staff Arm: lantern staff planted calmly vertically on ground!
            ("DIR", "UpperArm_L"): (0.50, 0.06, -0.86),
            ("DIR", "Forearm_L"):  (0.02, -0.98, 0.19),
            # Right Free Arm: pulled cleanly IN & DOWN so hand rests naturally at belt/hip (ZERO rigid cast pose!)
            "Shoulder_R": (0.0, -6.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.28, 0.08, -0.96),
            ("DIR", "Forearm_R"):  (0.24, -0.54, -0.81),
            "Hand_R": (10.0, 0.0, 12.0),
        }
        combat_base = {
            "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.14, 0.990), "Pelvis": (0.0, 0.0, -14.0),
            ("DIR", "Spine"):  (0.0, -0.14, 0.990), "Spine":  (0.0, 0.0, -6.0),
            ("DIR", "Chest"):  (0.0, -0.10, 0.995), "Chest":  (0.0, 0.0, -4.0),
            ("DIR", "Neck"):   (0.0, -0.12, 0.993),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-6.0, 0.0, 20.0),
            ("DIR", "Thigh_L"): (0.26, -0.44, -0.86),
            ("DIR", "Shin_L"):  (0.20,  0.22, -0.95),
            ("DIR", "Foot_L"):  (0.18, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.26, -0.36, -0.90),
            ("DIR", "Shin_R"):  (-0.20,  0.24, -0.95),
            ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
            # Lantern staff raised slightly outward-forward aloft!
            ("DIR", "UpperArm_L"): (0.64, -0.22, -0.74),
            ("DIR", "Forearm_L"):  (0.28, -0.88,  0.38),
            "Hand_L": (-16.0, -16.0, 0.0),
            # Free right spell hand raised forward & cupped ready to unleash fire!
            ("DIR", "UpperArm_R"): (-0.54, -0.54, -0.64),
            ("DIR", "Forearm_R"):  (-0.24, -0.74,  0.63),
            "Hand_R": (-20.0, 0.0, 12.0),
        }
        # Panel 4: Attack — Ember Bolt (peak at frame 10!)
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, 14.0), "Spine": (-6.0, 4.0, 12.0), "Chest": (-8.0, 4.0, 14.0),
                "Head": (4.0, 0.0, -18.0),
                ("DIR", "UpperArm_R"): (-0.64, 0.30, -0.71),
                ("DIR", "Forearm_R"):  (-0.34, -0.70, 0.63),
                ("DIR", "UpperArm_L"): (0.64, -0.10, -0.76),
                ("DIR", "Forearm_L"):  (0.24, -0.92, 0.30),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                ("DIR", "Pelvis"): (0.0, -0.22, 0.975), "Pelvis": (0.0, 0.0, -24.0),
                ("DIR", "Spine"):  (0.0, -0.24, 0.971), "Spine":  (0.0, -4.0, -14.0),
                ("DIR", "Chest"):  (0.0, -0.20, 0.980), "Chest":  (0.0, -4.0, -16.0),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-8.0, 0.0, 32.0),
                ("DIR", "Thigh_L"): (0.28, -0.60, -0.75),
                ("DIR", "Shin_L"):  (0.20,  0.10, -0.97),
                ("DIR", "Foot_L"):  (0.20, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.34, 0.50, -0.80),
                ("DIR", "Shin_R"):  (-0.26, 0.48, -0.84),
                ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
                # Right arm thrust STRAIGHT OUT & FORWARD casting Ember Bolt!
                ("DIR", "UpperArm_R"): (-0.56, -0.78, 0.28),
                ("DIR", "Forearm_R"):  (-0.48, -0.84, 0.24),
                "Hand_R": (-24.0, 0.0, 0.0),
                # Staff braced gracefully out-left for counterbalance!
                ("DIR", "UpperArm_L"): (0.58, 0.14, -0.80),
                ("DIR", "Forearm_L"):  (0.24, -0.92, 0.30),
                "Hand_L": (-18.0, -22.0, 0.0),
                "Cloak_Back": (34.0, -6.0, -16.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (4.0, -2.0, -8.0), "Chest": (4.0, -2.0, -8.0),
                ("DIR", "UpperArm_R"): (-0.48, -0.78, -0.40),
                ("DIR", "Forearm_R"):  (-0.34, -0.88, 0.32),
            }),
            (20, {}),
        ]
        # Panel 5: Cast — Leyline Nova (peak at frame 12!)
        custom_cast = [
            (0, {}),
            (6, {
                "_GROUND": 0.0,
                "Spine": (6.0, 0.0, 0.0), "Chest": (6.0, 0.0, 0.0), "Head": (6.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.42, -0.66, -0.62),
                ("DIR", "Forearm_R"):  (0.32, -0.74, 0.59),
                ("DIR", "UpperArm_L"): (0.56, -0.34, -0.75),
                ("DIR", "Forearm_L"):  (0.18, -0.90, 0.40),
            }),
            (12, {
                "_GROUND": 0.0,
                ("DIR", "Pelvis"): (0.0, -0.06, 0.998),
                ("DIR", "Spine"):  (0.0,  0.08, 0.997),
                ("DIR", "Chest"):  (0.0,  0.12, 0.993),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head": (-14.0, 0.0, 0.0),
                ("DIR", "Thigh_L"): (0.22, -0.26, -0.94),
                ("DIR", "Shin_L"):  (0.16,  0.14, -0.98),
                ("DIR", "Foot_L"):  (0.16, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.22, -0.26, -0.94),
                ("DIR", "Shin_R"):  (-0.16,  0.14, -0.98),
                ("DIR", "Foot_R"):  (-0.16, -0.98, -0.08),
                # BOTH ARMS RAISED WIDE SKYWARD — lantern staff stands tall & upright-outward skyward!
                ("DIR", "UpperArm_R"): (-0.68, -0.30, 0.67),
                ("DIR", "Forearm_R"):  (-0.52, -0.24, 0.82),
                "Hand_R": (-16.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.76, -0.18, 0.62),
                ("DIR", "Forearm_L"):  (0.48, -0.66, 0.58),
                ("DIR", "Hand_L"):     (0.14, -0.96, 0.24, -92.0),
                "Cloak_Back": (36.0, 0.0, 0.0),
            }),
            (18, {
                "_GROUND": 0.0,
                ("DIR", "UpperArm_R"): (-0.62, -0.44, 0.14),
                ("DIR", "Forearm_R"):  (-0.36, -0.68, 0.64),
                ("DIR", "UpperArm_L"): (0.64, -0.24, 0.10),
                ("DIR", "Forearm_L"):  (0.32, -0.82, 0.48),
            }),
            (22, {}),
        ]
        # Panel 6: UseItem — Drink Tonic (peak at frame 14!, built on explore_base!)
        custom_use_item = [
            (0, {}),
            (5, {
                "_GROUND": 0.0,
                "Spine": (4.0, -2.0, -4.0), "Head": (8.0, -2.0, -6.0),
                ("DIR", "UpperArm_R"): (-0.32, -0.18, -0.93),
                ("DIR", "Forearm_R"):  (0.18, -0.62, -0.76),
            }),
            (11, {
                "_GROUND": 0.0,
                "Spine": (-5.0, 2.0, 4.0), "Chest": (-7.0, 2.0, 4.0), "Head": (-14.0, 3.0, -4.0),
                ("DIR", "UpperArm_L"): (0.44, 0.08, -0.89),
                ("DIR", "Forearm_L"):  (0.04, -0.96, 0.28),
                ("DIR", "UpperArm_R"): (-0.34, -0.74, -0.58),
                ("DIR", "Forearm_R"):  (0.52, -0.26, 0.81),
                "Hand_R": (-14.0, 0.0, 12.0),
            }),
            (14, {
                "_GROUND": 0.0,
                "Spine": (-7.0, 2.0, 4.0), "Chest": (-9.0, 2.0, 4.0), "Head": (-18.0, 4.0, -4.0),
                ("DIR", "UpperArm_L"): (0.44, 0.08, -0.89),
                ("DIR", "Forearm_L"):  (0.04, -0.96, 0.28),
                ("DIR", "UpperArm_R"): (-0.32, -0.76, -0.56),
                ("DIR", "Forearm_R"):  (0.54, -0.24, 0.81),
                "Hand_R": (-16.0, 0.0, 14.0),
            }),
            (19, {
                "_GROUND": 0.0,
                "Spine": (-2.0, 0.0, 0.0), "Head": (-6.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.32, -0.34, -0.88),
                ("DIR", "Forearm_R"):  (0.28, -0.68, -0.68),
            }),
            (24, {}),
        ]
        # Throw (peak at frame 10!, built on combat_base)
        custom_throw = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4.0, 0.0, 22.0), "Spine": (-8.0, 5.0, 16.0), "Chest": (-10.0, 6.0, 18.0),
                "Head": (4.0, 0.0, -26.0),
                ("DIR", "UpperArm_R"): (-0.54, 0.56, 0.63),
                ("DIR", "Forearm_R"):  (-0.22, 0.12, 0.97),
                ("DIR", "UpperArm_L"): (0.60, -0.10, -0.79),
                ("DIR", "Forearm_L"):  (0.24, -0.92, 0.30),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (10.0, 0.0, -22.0), "Spine": (14.0, -5.0, -18.0), "Chest": (16.0, -5.0, -20.0),
                "Head": (-10.0, 0.0, 24.0),
                "Thigh_L": (-16.0, 0.0, 0.0), "Shin_L": (20.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.22, -0.96, -0.14),
                ("DIR", "Forearm_R"):  (0.04, -0.96, -0.26),
                ("DIR", "UpperArm_L"): (0.58, 0.12, -0.80),
                ("DIR", "Forearm_L"):  (0.26, -0.92, 0.28),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (5.0, 0.0, -8.0), "Chest": (5.0, 0.0, -8.0),
            }),
            (18, {}),
        ]
        return {
            "explore_base": explore_base,
            "combat_base": combat_base,
            "scale_bones": (),
            "custom_fidget": None,
            "custom_attack": custom_attack,
            "custom_cast": custom_cast,
            "custom_use_item": custom_use_item,
            "custom_throw": custom_throw,
        }

    if hero_name == "fantasy_ranger":
        # PLATE 3: BENOIT THE CRAG-WALKER — RANGER
        # Rest: sculpted in full-draw combat bow pose! BowArrow bone hides/shows RangerDrawnArrow*!
        hide_arrow = (0.0001, 0.0001, 0.0001)
        show_arrow = (1.0, 1.0, 1.0)
        explore_base = {
            "_GROUND": 0.0,
            ("SCALE", "BowArrow"): hide_arrow,
            # Completely un-hunched proud upright woodsman!
            ("DIR", "Pelvis"): (0.0, -0.04, 0.999),
            ("DIR", "Spine"):  (0.0, -0.04, 0.999),
            ("DIR", "Chest"):  (0.0, -0.02, 1.000),
            ("DIR", "Neck"):   (0.0, -0.04, 0.999),
            ("DIR", "Head"):   (0.0,  0.00, 1.000),
            # Upright shoulder-width legs, boots flat on ground!
            ("DIR", "Thigh_L"): (0.06, -0.04, -0.997),
            ("DIR", "Shin_L"):  (0.04,  0.04, -0.998),
            ("DIR", "Foot_L"):  (0.06, -0.995, -0.08),
            ("DIR", "Thigh_R"): (-0.06, -0.04, -0.997),
            ("DIR", "Shin_R"):  (-0.04,  0.04, -0.998),
            ("DIR", "Foot_R"):  (-0.06, -0.995, -0.08),
            # Left Bow Arm lowered cleanly DOWN beside left thigh; tall yew bow hangs VERTICALLY outside leg!
            "Shoulder_L": (0.0, 6.0, 0.0),
            ("DIR", "UpperArm_L"): (0.44, 0.06, -0.90),
            ("DIR", "Forearm_L"):  (0.40, -0.44, -0.80),
            ("DIR", "Hand_L"):     (0.56, -0.82,  0.12),
            # Right Arm lowered smoothly down so right hand rests casually near belt/hip (zero bicep tenting!)
            "Shoulder_R": (0.0, -18.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.34, 0.08, -0.94),
            ("DIR", "Forearm_R"):  (0.28, -0.58, -0.76),
            "Hand_R": (10.0, 0.0, 10.0),
        }
        combat_base = {
            "_GROUND": 0.0,
            ("SCALE", "BowArrow"): show_arrow,
            # Braced knees-bent side-angled archer stance (close to sculpted combat bow pose, half-draw ready!)
            "Pelvis": (4.0, 0.0, -6.0),
            "Spine":  (2.0, 0.0, -4.0),
            "Chest":  (0.0, 0.0, -2.0),
            "Head":   (-2.0, 0.0, 10.0),
            "Thigh_L": (-4.0, 0.0, 0.0), "Shin_L": (6.0, 0.0, 0.0),
            "Thigh_R": (-2.0, 0.0, 0.0), "Shin_R": (4.0, 0.0, 0.0),
            "UpperArm_L": (-4.0, 0.0, 4.0),
            "UpperArm_R": (4.0, 0.0, 6.0),
            "Forearm_R":  (6.0, 0.0, 8.0),
        }
        # Panel 4: Attack — Crag Arrow (full cheek draw at frame 10 -> crisp release recoil at frame 14!)
        custom_attack = [
            (0, {("SCALE", "BowArrow"): show_arrow}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.03 * sc, 0.0), "_GROUND": 0.0,
                ("SCALE", "BowArrow"): show_arrow,
                "Pelvis": (4.0, 0.0, -12.0), "Spine": (-3.0, 0.0, -10.0), "Chest": (-4.0, -2.0, -8.0),
                "Head": (2.0, 0.0, 18.0),
                "UpperArm_L": (-8.0, 4.0, 6.0), "Forearm_L": (-4.0, 0.0, 4.0),
                "UpperArm_R": (-4.0, -4.0, -6.0), "Forearm_R": (2.0, 0.0, 6.0),
                "Cloak_Back": (14.0, 0.0, -10.0),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.0), "_GROUND": 0.0,
                ("SCALE", "BowArrow"): show_arrow,
                "Pelvis": (5.0, 0.0, -16.0), "Spine": (-4.0, 0.0, -12.0), "Chest": (-5.0, -2.0, -10.0),
                "Head": (2.0, 0.0, 24.0),
                "Thigh_L": (-10.0, 0.0, 0.0), "Shin_L": (14.0, 0.0, 0.0),
                "Thigh_R": (6.0, 0.0, 0.0),  "Shin_R": (10.0, 0.0, 0.0),
                "UpperArm_L": (-12.0, 6.0, 8.0), "Forearm_L": (-4.0, 0.0, 6.0),
                "UpperArm_R": (-6.0, -4.0, -8.0), "Forearm_R": (4.0, 0.0, 10.0),
                "Cloak_Back": (18.0, 0.0, -12.0),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.02 * sc, 0.0), "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                "Pelvis": (0.0, 0.0, -6.0), "Spine": (4.0, 0.0, -4.0), "Chest": (5.0, 0.0, -4.0),
                "Head": (-2.0, 0.0, 10.0),
                "UpperArm_L": (-20.0, 8.0, 12.0),
                "UpperArm_R": (16.0, -22.0, -16.0), "Forearm_R": (14.0, 0.0, -10.0),
                "Cloak_Back": (26.0, 0.0, 8.0),
            }),
            (20, {("SCALE", "BowArrow"): show_arrow}),
        ]
        # Panel 5: Cast — Mark of the Quarry (focused low hunter crouch pointing forward at frame 12, arrow HIDDEN!)
        custom_cast = [
            (0, {("SCALE", "BowArrow"): hide_arrow}),
            (6, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                ("DIR", "Pelvis"): (0.0, -0.28, 0.960),
                ("DIR", "Spine"):  (0.0, -0.34, 0.940),
                ("DIR", "Thigh_L"): (0.20, -0.72, -0.66),
                ("DIR", "Shin_L"):  (0.14,  0.14, -0.98),
                ("DIR", "Foot_L"):  (0.14, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.18, 0.24, -0.95),
                ("DIR", "Shin_R"):  (-0.16, 0.72, -0.67),
                ("DIR", "Foot_R"):  (-0.14, -0.98, -0.08),
            }),
            (12, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                ("DIR", "Pelvis"): (0.0, -0.34, 0.940), "Pelvis": (0.0, 0.0, -14.0),
                ("DIR", "Spine"):  (0.0, -0.40, 0.916), "Spine":  (0.0, 0.0, -8.0),
                ("DIR", "Chest"):  (0.0, -0.34, 0.940), "Chest":  (0.0, 0.0, -6.0),
                ("DIR", "Neck"):   (0.0, -0.16, 0.987),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-10.0, 0.0, 20.0),
                # Deep low tracker's half-kneel / hunter's crouch!
                ("DIR", "Thigh_L"): (0.20, -0.84, -0.50),
                ("DIR", "Shin_L"):  (0.14,  0.10, -0.98),
                ("DIR", "Foot_L"):  (0.16, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.18, 0.18, -0.97),
                ("DIR", "Shin_R"):  (-0.16, 0.88, -0.45),
                ("DIR", "Foot_R"):  (-0.14, -0.98, -0.08),
                # Left bow arm extended forward-left, right hand crouched pointing intently ahead!
                ("DIR", "UpperArm_L"): (0.68, -0.58, -0.45),
                ("DIR", "Forearm_L"):  (0.56, -0.80,  0.22),
                "Hand_L": (0.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.36, -0.76, -0.54),
                ("DIR", "Forearm_R"):  (0.46, -0.86,  0.22),
                "Cloak_Back": (28.0, 0.0, -8.0),
            }),
            (18, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                ("DIR", "Thigh_L"): (0.18, -0.60, -0.78),
                ("DIR", "Shin_L"):  (0.14,  0.12, -0.98),
                ("DIR", "Foot_L"):  (0.14, -0.98, -0.08),
            }),
            (22, {("SCALE", "BowArrow"): hide_arrow}),
        ]
        # Panel 6: UseItem — Drink Tonic (peak at frame 14!, built on explore_base -> upright, arrow HIDDEN!)
        custom_use_item = [
            (0, {("SCALE", "BowArrow"): hide_arrow}),
            (5, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                "Spine": (4.0, -2.0, -4.0), "Head": (8.0, -2.0, -6.0),
                ("DIR", "UpperArm_R"): (-0.34, -0.18, -0.92),
                ("DIR", "Forearm_R"):  (0.18, -0.62, -0.76),
            }),
            (11, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                "Spine": (-4.0, 2.0, 4.0), "Chest": (-6.0, 2.0, 4.0), "Head": (-12.0, 3.0, -4.0),
                ("DIR", "UpperArm_L"): (0.44, 0.06, -0.90),
                ("DIR", "Forearm_L"):  (0.40, -0.42, -0.81),
                ("DIR", "Hand_L"):     (0.72, -0.64, -0.26),
                ("DIR", "UpperArm_R"): (-0.34, -0.62, -0.71),
                ("DIR", "Forearm_R"):  (0.58, -0.46,  0.67),
                "Hand_R": (-14.0, 0.0, 10.0),
            }),
            (14, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                "Spine": (-6.0, 2.0, 4.0), "Chest": (-8.0, 2.0, 4.0), "Head": (-16.0, 4.0, -4.0),
                ("DIR", "UpperArm_L"): (0.44, 0.06, -0.90),
                ("DIR", "Forearm_L"):  (0.40, -0.42, -0.81),
                ("DIR", "Hand_L"):     (0.72, -0.64, -0.26),
                ("DIR", "UpperArm_R"): (-0.34, -0.64, -0.69),
                ("DIR", "Forearm_R"):  (0.58, -0.44,  0.68),
                "Hand_R": (-16.0, 0.0, 12.0),
            }),
            (19, {
                "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                "Spine": (-2.0, 0.0, 0.0), "Head": (-6.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.34, -0.32, -0.88),
                ("DIR", "Forearm_R"):  (0.28, -0.66, -0.70),
            }),
            (24, {("SCALE", "BowArrow"): hide_arrow}),
        ]
        # Throw (peak at frame 10!, arrow HIDDEN, bow lowered safely to left side!)
        custom_throw = [
            (0, {("SCALE", "BowArrow"): hide_arrow}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                ("DIR", "Pelvis"): (0.0, -0.08, 0.997), "Pelvis": (0.0, 0.0, 22.0),
                ("DIR", "Spine"):  (0.0, -0.06, 0.998), "Spine":  (0.0, 5.0, 16.0),
                ("DIR", "Chest"):  (0.0, -0.04, 0.999), "Chest":  (0.0, 6.0, 18.0),
                ("DIR", "Neck"):   (0.0, -0.06, 0.998),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-4.0, 0.0, -26.0),
                ("DIR", "UpperArm_L"): (0.44, 0.08, -0.89),
                ("DIR", "Forearm_L"):  (0.40, -0.42, -0.81),
                ("DIR", "Hand_L"):     (0.56, -0.82,  0.12),
                ("DIR", "UpperArm_R"): (-0.54, 0.56, 0.63),
                ("DIR", "Forearm_R"):  (-0.22, 0.12, 0.97),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                ("DIR", "Pelvis"): (0.0, -0.16, 0.987), "Pelvis": (0.0, 0.0, -22.0),
                ("DIR", "Spine"):  (0.0, -0.18, 0.984), "Spine":  (0.0, -5.0, -18.0),
                ("DIR", "Chest"):  (0.0, -0.14, 0.990), "Chest":  (0.0, -5.0, -20.0),
                ("DIR", "Neck"):   (0.0, -0.08, 0.997),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-10.0, 0.0, 26.0),
                "Thigh_L": (-16.0, 0.0, 0.0), "Shin_L": (20.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.46, 0.16, -0.87),
                ("DIR", "Forearm_L"):  (0.42, -0.38, -0.82),
                ("DIR", "Hand_L"):     (0.56, -0.82,  0.12),
                ("DIR", "UpperArm_R"): (-0.42, -0.88, 0.22),
                ("DIR", "Forearm_R"):  (-0.32, -0.94, 0.12),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                ("SCALE", "BowArrow"): hide_arrow,
                ("DIR", "UpperArm_L"): (0.42, 0.10, -0.90),
                ("DIR", "Forearm_L"):  (0.38, -0.42, -0.82),
                ("DIR", "Hand_L"):     (0.56, -0.82,  0.12),
            }),
            (18, {("SCALE", "BowArrow"): hide_arrow}),
        ]
        return {
            "explore_base": explore_base,
            "combat_base": combat_base,
            "scale_bones": ("BowArrow",),
            "custom_fidget": None,
            "custom_attack": custom_attack,
            "custom_cast": custom_cast,
            "custom_use_item": custom_use_item,
            "custom_throw": custom_throw,
        }

    if hero_name == "fantasy_cleric":
        # PLATE 4: BROTHER TOMAS — CLERIC
        # Rest: Sun Monstrance on Hand_R (raised high by head); Brass Censer on Hand_L (hanging vertically!).
        explore_base = {
            "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.04, 0.999),
            ("DIR", "Spine"):  (0.0, -0.06, 0.998),
            ("DIR", "Chest"):  (0.0,  0.00, 1.000),
            ("DIR", "Neck"):   (0.0, -0.08, 0.997),
            ("DIR", "Head"):   (0.0,  0.00, 1.000),
            ("DIR", "Thigh_L"): (0.05, -0.04, -0.998),
            ("DIR", "Shin_L"):  (0.03,  0.03, -0.999),
            ("DIR", "Foot_L"):  (0.04, -0.995, -0.08),
            ("DIR", "Thigh_R"): (-0.05, -0.04, -0.998),
            ("DIR", "Shin_R"):  (-0.03,  0.03, -0.999),
            ("DIR", "Foot_R"):  (-0.04, -0.995, -0.08),
            # Right Arm LOWERED calmly so silver Monstrance rests upright at CHEST height (NOT shoved in face!)
            "Shoulder_R": (0.0, -6.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.30, 0.06, -0.95),
            ("DIR", "Forearm_R"):  (0.48, -0.84, -0.24),
            "Hand_R": (-52.0, 0.0, -14.0),
            # Left Arm hanging comfortably down so brass censer hangs naturally low at left hip!
            "Shoulder_L": (0.0, 6.0, 0.0),
            ("DIR", "UpperArm_L"): (0.28, 0.06, -0.96),
            ("DIR", "Forearm_L"):  (0.14, -0.44, -0.89),
            "Hand_L": (-30.0, 0.0, 0.0),
        }
        combat_base = {
            "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.12, 0.993), "Pelvis": (0.0, 0.0, -10.0),
            ("DIR", "Spine"):  (0.0, -0.14, 0.990), "Spine":  (0.0, 0.0, -6.0),
            ("DIR", "Chest"):  (0.0, -0.10, 0.995), "Chest":  (0.0, 0.0, -4.0),
            ("DIR", "Neck"):   (0.0, -0.12, 0.993),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-6.0, 0.0, 16.0),
            ("DIR", "Thigh_L"): (0.24, -0.42, -0.87),
            ("DIR", "Shin_L"):  (0.20,  0.22, -0.95),
            ("DIR", "Foot_L"):  (0.16, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.24, -0.36, -0.90),
            ("DIR", "Shin_R"):  (-0.20,  0.22, -0.95),
            ("DIR", "Foot_R"):  (-0.16, -0.98, -0.08),
            # Monstrance hoisted HIGH & OUTWARD radiantly!
            ("DIR", "UpperArm_R"): (-0.74, -0.42, -0.52),
            ("DIR", "Forearm_R"):  (-0.14, -0.76,  0.63),
            "Hand_R": (0.0, 0.0, 0.0),
            # Left censer arm swinging slightly out ready!
            ("DIR", "UpperArm_L"): (0.60, -0.18, -0.78),
            ("DIR", "Forearm_L"):  (0.48, -0.76, -0.44),
            "Hand_L": (0.0, 0.0, 0.0),
        }
        # Panel 4: Attack — Radiant Censer Wide Sweeping Forward Swing (peak at frame 10!)
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, -18.0), "Spine": (-6.0, -4.0, -14.0), "Chest": (-8.0, -4.0, -14.0),
                "Head": (4.0, 0.0, 22.0),
                ("DIR", "UpperArm_L"): (0.60, 0.56, -0.57),
                ("DIR", "Forearm_L"):  (0.44, 0.48, -0.76),
                ("DIR", "UpperArm_R"): (-0.42, 0.04, -0.91),
                ("DIR", "Forearm_R"):  (0.32, -0.84, 0.44),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                ("DIR", "Pelvis"): (0.0, -0.22, 0.975), "Pelvis": (0.0, 0.0, 24.0),
                ("DIR", "Spine"):  (0.0, -0.24, 0.971), "Spine":  (0.0, 4.0, 14.0),
                ("DIR", "Chest"):  (0.0, -0.20, 0.980), "Chest":  (0.0, 4.0, 16.0),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-8.0, 0.0, -28.0),
                ("DIR", "Thigh_L"): (0.26, -0.58, -0.77),
                ("DIR", "Shin_L"):  (0.18,  0.10, -0.98),
                ("DIR", "Foot_L"):  (0.18, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.32, 0.48, -0.82),
                ("DIR", "Shin_R"):  (-0.24, 0.46, -0.85),
                ("DIR", "Foot_R"):  (-0.16, -0.98, -0.08),
                # Wide sweeping forward censer swing with LEFT arm!
                ("DIR", "UpperArm_L"): (0.64, -0.70, 0.32),
                ("DIR", "Forearm_L"):  (0.54, -0.80, 0.26),
                "Hand_L": (-42.0, -16.0, 0.0),
                # Monstrance tucked securely upright against right chest!
                ("DIR", "UpperArm_R"): (-0.36, 0.08, -0.93),
                ("DIR", "Forearm_R"):  (0.34, -0.84, 0.42),
                "Hand_R": (-10.0, 0.0, -10.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (4.0, 2.0, 8.0), "Chest": (4.0, 2.0, 8.0),
                ("DIR", "UpperArm_L"): (0.58, -0.44, -0.68),
                ("DIR", "Forearm_L"):  (0.46, -0.74, -0.49),
            }),
            (20, {}),
        ]
        # Panel 5: Cast — Hearth Benediction (peak at frame 12!)
        custom_cast = [
            (0, {}),
            (6, {
                "_GROUND": 0.0,
                "Spine": (-4.0, 0.0, 0.0), "Chest": (-6.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.64, -0.36, 0.24),
                ("DIR", "Forearm_R"):  (-0.24, -0.60, 0.76),
                ("DIR", "UpperArm_L"): (0.64, -0.32, -0.70),
                ("DIR", "Forearm_L"):  (0.52, -0.78, -0.34),
            }),
            (12, {
                "_GROUND": 0.0,
                ("DIR", "Pelvis"): (0.0, -0.06, 0.998),
                ("DIR", "Spine"):  (0.0,  0.08, 0.997),
                ("DIR", "Chest"):  (0.0,  0.12, 0.993),
                ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head": (-14.0, 0.0, 0.0),
                ("DIR", "Thigh_L"): (0.20, -0.24, -0.95),
                ("DIR", "Shin_L"):  (0.14,  0.14, -0.98),
                ("DIR", "Foot_L"):  (0.14, -0.98, -0.08),
                ("DIR", "Thigh_R"): (-0.20, -0.24, -0.95),
                ("DIR", "Shin_R"):  (-0.14,  0.14, -0.98),
                ("DIR", "Foot_R"):  (-0.14, -0.98, -0.08),
                # Raising Monstrance HIGH SKYWARD + extending glowing LEFT palm (censer hanging straight down!)
                ("DIR", "UpperArm_R"): (-0.64, -0.22, 0.74),
                ("DIR", "Forearm_R"):  (-0.26, -0.32, 0.91),
                "Hand_R": (18.0, 12.0, 0.0),
                ("DIR", "UpperArm_L"): (0.72, -0.34, -0.60),
                ("DIR", "Forearm_L"):  (0.64, -0.70,  0.32),
                ("DIR", "Hand_L"):     (0.04, -0.91, -0.41),
            }),
            (18, {
                "_GROUND": 0.0,
                ("DIR", "UpperArm_R"): (-0.70, -0.36, 0.12),
                ("DIR", "Forearm_R"):  (-0.20, -0.64, 0.74),
            }),
            (22, {}),
        ]
        # Panel 6: UseItem — Drink Tonic (peak at frame 14!, built on explore_base!)
        custom_use_item = [
            (0, {}),
            (5, {
                "_GROUND": 0.0,
                "Spine": (4.0, 2.0, 4.0), "Head": (8.0, 2.0, 6.0),
                ("DIR", "UpperArm_L"): (0.34, -0.18, -0.92),
                ("DIR", "Forearm_L"):  (0.06, -0.60, -0.80),
            }),
            (11, {
                "_GROUND": 0.0,
                "Spine": (-5.0, -2.0, -4.0), "Chest": (-7.0, -2.0, -4.0), "Head": (-14.0, -2.0, 4.0),
                ("DIR", "UpperArm_L"): (0.40, -0.70, -0.59),
                ("DIR", "Forearm_L"):  (-0.42, -0.34, 0.84),
                ("DIR", "Hand_L"):     (0.04, -0.91, -0.41),
            }),
            (14, {
                "_GROUND": 0.0,
                "Spine": (-7.0, -2.0, -4.0), "Chest": (-9.0, -2.0, -4.0), "Head": (-18.0, -3.0, 4.0),
                ("DIR", "UpperArm_L"): (0.38, -0.72, -0.58),
                ("DIR", "Forearm_L"):  (-0.44, -0.32, 0.84),
                ("DIR", "Hand_L"):     (0.04, -0.91, -0.41),
            }),
            (19, {
                "_GROUND": 0.0,
                "Spine": (-2.0, 0.0, 0.0), "Head": (-6.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.34, -0.34, -0.88),
                ("DIR", "Forearm_L"):  (0.16, -0.62, -0.77),
            }),
            (24, {}),
        ]
        # Throw (peak at frame 10!, built on combat_base)
        custom_throw = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4.0, 0.0, -20.0), "Spine": (-8.0, -4.0, -16.0), "Chest": (-10.0, -5.0, -16.0),
                "Head": (4.0, 0.0, 24.0),
                ("DIR", "UpperArm_L"): (0.56, 0.50, 0.66),
                ("DIR", "Forearm_L"):  (0.24, 0.14, 0.96),
                ("DIR", "UpperArm_R"): (-0.68, -0.30, -0.67),
                ("DIR", "Forearm_R"):  (-0.18, -0.72, 0.67),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (10.0, 0.0, 20.0), "Spine": (14.0, 5.0, 16.0), "Chest": (16.0, 5.0, 18.0),
                "Head": (-10.0, 0.0, -22.0),
                "Thigh_R": (-16.0, 0.0, 0.0), "Shin_R": (20.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.24, -0.96, -0.14),
                ("DIR", "Forearm_L"):  (0.06, -0.96, -0.26),
                "Hand_L": (-28.0, -10.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.76, -0.10, -0.64),
                ("DIR", "Forearm_R"):  (-0.18, -0.74, 0.65),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (5.0, 0.0, 8.0), "Chest": (5.0, 0.0, 8.0),
            }),
            (18, {}),
        ]
        return {
            "explore_base": explore_base,
            "combat_base": combat_base,
            "scale_bones": (),
            "custom_fidget": None,
            "custom_attack": custom_attack,
            "custom_cast": custom_cast,
            "custom_use_item": custom_use_item,
            "custom_throw": custom_throw,
        }

    # PLATE 5: CORINNE ASH-STEP — ROGUE (`fantasy_rogue`)
    # Rest: deeply crouched predator (bH=1.201)!
    # CRITICAL UN-CROUCH FIX: straighten Pelvis/Spine/Chest/Neck + Thigh/Shin/Foot tall upright in Explore!
    explore_base = {
        "_GROUND": 0.0,
        ("DIR", "Pelvis"): (0.0, -0.04, 0.999),
        ("DIR", "Spine"):  (0.0, -0.02, 1.000),
        ("DIR", "Chest"):  (0.0,  0.00, 1.000),
        ("DIR", "Neck"):   (0.0, -0.04, 0.999),
        ("DIR", "Head"):   (0.0,  0.00, 1.000),
        ("DIR", "Thigh_L"): (0.05,  0.00, -0.998),
        ("DIR", "Shin_L"):  (0.02,  0.04, -0.998),
        ("DIR", "Foot_L"):  (0.05, -0.995, -0.08),
        ("DIR", "Thigh_R"): (-0.05,  0.00, -0.998),
        ("DIR", "Shin_R"):  (-0.02,  0.04, -0.998),
        ("DIR", "Foot_R"):  (-0.05, -0.995, -0.08),
        # Arms lowered smoothly along her sides; twin dirks hanging loosely DOWNWARD-OUTWARD clear of rope/thighs!
        "Shoulder_L": (0.0, 6.0, 0.0),
        ("DIR", "UpperArm_L"): (0.42, -0.04, -0.91),
        ("DIR", "Forearm_L"):  (0.38, -0.34, -0.86),
        "Hand_L": (0.0, 48.0, -34.0),
        "Shoulder_R": (0.0, -6.0, 0.0),
        ("DIR", "UpperArm_R"): (-0.34, 0.04, -0.94),
        ("DIR", "Forearm_R"):  (-0.26, -0.24, -0.94),
        "Hand_R": (10.0, -78.0, 0.0),
    }
    combat_base = {
        "_GROUND": 0.0,
        # Deep coiled predator dual-dagger crouch (matching fierce crouched combat stance in Plate 5!)
        "Pelvis": (4.0, 0.0, -8.0),
        "Spine":  (4.0, 0.0, -4.0),
        "Chest":  (2.0, 0.0, -4.0),
        "Head":   (-8.0, 0.0, 12.0),
        "UpperArm_L": (-6.0, 0.0, 6.0),
        "Forearm_L":  (-8.0, 0.0, 8.0),
        "UpperArm_R": (-8.0, 0.0, -6.0),
        "Forearm_R":  (-8.0, 0.0, -8.0),
    }
    # Panel 4: Attack — Twin Dirks Lunge (peak at frame 9!)
    custom_attack = [
        (0, {}),
        (4, {
            ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
            "Pelvis": (6.0, 0.0, -20.0), "Spine": (6.0, -4.0, -16.0), "Chest": (4.0, -4.0, -16.0),
            "Head": (-6.0, 0.0, 26.0),
            ("DIR", "UpperArm_L"): (0.64, 0.54, -0.55),
            ("DIR", "Forearm_L"):  (0.42, -0.32, -0.85),
            ("DIR", "UpperArm_R"): (-0.52, -0.68, -0.52),
            ("DIR", "Forearm_R"):  (-0.34, -0.86, -0.38),
        }),
        (9, {
            ("LOC", "Pelvis"): (0.0, -0.18 * sc, 0.0), "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.44, 0.898), "Pelvis": (0.0, 0.0, 26.0),
            ("DIR", "Spine"):  (0.0, -0.46, 0.888), "Spine":  (0.0, 5.0, 18.0),
            ("DIR", "Chest"):  (0.0, -0.42, 0.908), "Chest":  (0.0, 5.0, 20.0),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-14.0, 0.0, -34.0),
            ("DIR", "Thigh_L"): (0.24, -0.76, -0.60),
            ("DIR", "Shin_L"):  (0.16,  0.14, -0.98),
            ("DIR", "Foot_L"):  (0.20, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.34, 0.62, -0.71),
            ("DIR", "Shin_R"):  (-0.26, 0.56, -0.79),
            ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
            # Left dirk arm slashed dynamically forward-outward, right dirk swept back!
            ("DIR", "UpperArm_L"): (0.34, -0.90, -0.24),
            ("DIR", "Forearm_L"):  (0.26, -0.94, -0.20),
            "Hand_L": (12.0, 0.0, 18.0),
            ("DIR", "UpperArm_R"): (-0.64, 0.56, -0.52),
            ("DIR", "Forearm_R"):  (-0.54, 0.44, -0.72),
            "Hand_R": (10.0, 20.0, -14.0),
        }),
        (14, {
            ("LOC", "Pelvis"): (0.0, -0.12 * sc, 0.0), "_GROUND": 0.0,
            "Pelvis": (8.0, 0.0, -18.0), "Spine": (10.0, -4.0, -16.0), "Chest": (10.0, -4.0, -18.0),
            "Head": (-10.0, 0.0, 22.0),
            ("DIR", "UpperArm_L"): (0.60, 0.50, -0.62),
            ("DIR", "Forearm_L"):  (0.48, 0.36, -0.80),
            ("DIR", "UpperArm_R"): (-0.34, -0.90, -0.26),
            ("DIR", "Forearm_R"):  (-0.24, -0.94, -0.22),
        }),
        (20, {}),
    ]
    # Panel 5: Cast — Alchemical Flash (low crouched forward floor toss at frame 11!)
    custom_cast = [
        (0, {}),
        (5, {
            "_GROUND": 0.0,
            "Pelvis": (8.0, 0.0, 12.0), "Spine": (8.0, 0.0, 10.0),
            ("DIR", "UpperArm_R"): (-0.42, 0.24, -0.87),
            ("DIR", "Forearm_R"):  (0.14, -0.62, -0.77),
        }),
        (11, {
            ("LOC", "Pelvis"): (0.0, -0.12 * sc, 0.0), "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.54, 0.842), "Pelvis": (0.0, 0.0, -18.0),
            ("DIR", "Spine"):  (0.0, -0.58, 0.815), "Spine":  (0.0, -4.0, -12.0),
            ("DIR", "Chest"):  (0.0, -0.52, 0.854), "Chest":  (0.0, -4.0, -10.0),
            ("DIR", "Neck"):   (0.0, -0.24, 0.971),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-14.0, 0.0, 24.0),
            ("DIR", "Thigh_L"): (0.22, -0.82, -0.53),
            ("DIR", "Shin_L"):  (0.16,  0.14, -0.98),
            ("DIR", "Foot_L"):  (0.18, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.32, 0.64, -0.70),
            ("DIR", "Shin_R"):  (-0.24, 0.60, -0.76),
            ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
            # Right arm thrust low & forward tossing flash flask toward floor!
            ("DIR", "UpperArm_R"): (-0.24, -0.84, -0.48),
            ("DIR", "Forearm_R"):  (-0.16, -0.80, -0.58),
            "Hand_R": (24.0, 18.0, 0.0),
            ("DIR", "UpperArm_L"): (0.48, -0.68, -0.55),
            ("DIR", "Forearm_L"):  (0.26, -0.86, -0.44),
        }),
        (17, {
            "_GROUND": 0.0,
            "Pelvis": (6.0, 0.0, -8.0), "Spine": (6.0, 0.0, -6.0),
        }),
        (22, {}),
    ]
    # Panel 6: Throw — Athletic Overhand Bodkin/Vial Throw (peak at frame 10!)
    custom_throw = [
        (0, {}),
        (6, {
            ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.14, 0.990), "Pelvis": (0.0, 0.0, 22.0),
            ("DIR", "Spine"):  (0.0, -0.08, 0.997), "Spine":  (0.0, 5.0, 16.0),
            ("DIR", "Chest"):  (0.0, -0.04, 0.999), "Chest":  (0.0, 6.0, 18.0),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-4.0, 0.0, -28.0),
            ("DIR", "Thigh_L"): (0.24, -0.34, -0.91),
            ("DIR", "Shin_L"):  (0.18,  0.16, -0.97),
            ("DIR", "Foot_L"):  (0.16, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.26, -0.22, -0.94),
            ("DIR", "Shin_R"):  (-0.20,  0.22, -0.95),
            ("DIR", "Foot_R"):  (-0.16, -0.98, -0.08),
            ("DIR", "UpperArm_R"): (-0.56, 0.48, 0.67),
            ("DIR", "Forearm_R"):  (-0.28, -0.10, 0.95),
            ("DIR", "UpperArm_L"): (0.56, -0.44, -0.70),
            ("DIR", "Forearm_L"):  (0.38, -0.74, -0.55),
        }),
        (10, {
            ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
            ("DIR", "Pelvis"): (0.0, -0.20, 0.980), "Pelvis": (0.0, 0.0, -24.0),
            ("DIR", "Spine"):  (0.0, -0.22, 0.975), "Spine":  (0.0, -5.0, -18.0),
            ("DIR", "Chest"):  (0.0, -0.18, 0.984), "Chest":  (0.0, -6.0, -20.0),
            ("DIR", "Head"):   (0.0,  0.00, 1.000), "Head":   (-10.0, 0.0, 28.0),
            ("DIR", "Thigh_L"): (0.26, -0.56, -0.79),
            ("DIR", "Shin_L"):  (0.18,  0.12, -0.98),
            ("DIR", "Foot_L"):  (0.18, -0.98, -0.08),
            ("DIR", "Thigh_R"): (-0.30, 0.40, -0.86),
            ("DIR", "Shin_R"):  (-0.22, 0.40, -0.89),
            ("DIR", "Foot_R"):  (-0.18, -0.98, -0.08),
            ("DIR", "UpperArm_R"): (-0.68, -0.44, 0.58),
            ("DIR", "Forearm_R"):  (-0.42, -0.68, 0.60),
            "Hand_R": (0.0, -36.0, 0.0),
            ("DIR", "UpperArm_L"): (0.62, 0.46, -0.64),
            ("DIR", "Forearm_L"):  (0.46, 0.24, -0.85),
        }),
        (14, {
            ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
            "Spine": (5.0, 0.0, -8.0), "Chest": (5.0, 0.0, -8.0),
        }),
        (18, {}),
    ]
    # UseItem — Upright Quick Tonic Sip (peak at frame 14!, built on explore_base so she stands TALL!)
    custom_use_item = [
        (0, {}),
        (5, {
            "_GROUND": 0.0,
            "Spine": (4.0, -2.0, -4.0), "Head": (8.0, -2.0, -6.0),
            ("DIR", "UpperArm_R"): (-0.32, -0.16, -0.93),
            ("DIR", "Forearm_R"):  (0.16, -0.60, -0.78),
        }),
        (11, {
            "_GROUND": 0.0,
            "Spine": (-4.0, 2.0, 4.0), "Chest": (-6.0, 2.0, 4.0), "Head": (-14.0, 3.0, -4.0),
            ("DIR", "UpperArm_R"): (-0.34, -0.74, -0.58),
            ("DIR", "Forearm_R"):  (0.50, -0.26,  0.82),
            "Hand_R": (-20.0, -78.0, 0.0),
        }),
        (14, {
            "_GROUND": 0.0,
            "Spine": (-6.0, 2.0, 4.0), "Chest": (-8.0, 2.0, 4.0), "Head": (-18.0, 4.0, -4.0),
            ("DIR", "UpperArm_R"): (-0.32, -0.76, -0.56),
            ("DIR", "Forearm_R"):  (0.52, -0.24,  0.82),
            "Hand_R": (-22.0, -82.0, 0.0),
        }),
        (19, {
            "_GROUND": 0.0,
            "Spine": (-2.0, 0.0, 0.0), "Head": (-6.0, 0.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.30, -0.32, -0.90),
            ("DIR", "Forearm_R"):  (0.24, -0.64, -0.73),
        }),
        (24, {}),
    ]
    return {
        "explore_base": explore_base,
        "combat_base": combat_base,
        "scale_bones": (),
        "custom_fidget": None,
        "custom_attack": custom_attack,
        "custom_cast": custom_cast,
        "custom_use_item": custom_use_item,
        "custom_throw": custom_throw,
    }


def build_hero_death(hero_name: str, arm_obj, combat_base: dict, lm: dict, ground_meshes, scale_bones):
    """
    Build a dramatic, fully grounded Death collapse for all 5 heroes (frames 0 -> 6 -> 13 -> 24)
    so the hero staggers back, drops to knees, and lies genuinely flat on z=0 with ZERO Weeble-Wobble
    torso lock and ZERO floor sinking! Hides BowArrow for Ranger across all Death frames.
    """
    bH = lm["bH"]
    sc = bH / 1.6
    pel_z = lm["pelvis"].z
    cb = dict(combat_base or {})
    extra = {("SCALE", "BowArrow"): (0.0001, 0.0001, 0.0001)} if hero_name == "fantasy_ranger" else {}

    # Frame 0: start cleanly from combat_base (with arrow hidden for Ranger)
    f0 = core.compose_poses(cb, extra)

    # Frame 6: recoil stagger back, knees buckling, feet still planted on z=0
    f6 = core.compose_poses(cb, extra, {
        ("LOC", "Pelvis"): (0.0, 0.09 * sc, 0.0),
        "_GROUND": 0.0,
        "Pelvis": (-14.0, 6.0, -10.0),
        "Spine":  (-16.0, 6.0, -8.0),
        "Chest":  (-18.0, 8.0, -10.0),
        "Head":   (-22.0, -10.0, 14.0),
        "Thigh_L": (-14.0, 0.0, 0.0), "Shin_L": (26.0, 0.0, 0.0),
        "Thigh_R": (-12.0, 0.0, 0.0), "Shin_R": (24.0, 0.0, 0.0),
        "UpperArm_L": (-18.0, 24.0, -14.0),
        "UpperArm_R": (-16.0, -24.0, 14.0),
    })

    # Frame 13: collapsing backward toward ground (explicit world-space DIRs so no upright cb lock fights the fall!)
    drop_mid = -(pel_z - 0.38)
    f13 = core.compose_poses(extra, {
        ("LOC", "Pelvis"): (0.0, 0.18 * sc, drop_mid),
        "_GROUND": None,
        ("DIR", "Pelvis"): (0.08, 0.62, 0.78),
        ("DIR", "Spine"):  (0.08, 0.72, 0.69),
        ("DIR", "Chest"):  (0.06, 0.78, 0.62),
        ("DIR", "Neck"):   (0.04, 0.80, 0.60),
        ("DIR", "Head"):   (-0.10, 0.74, 0.66),
        ("DIR", "Thigh_L"): (0.26, -0.84, -0.48),
        ("DIR", "Shin_L"):  (0.18,  0.42, -0.89),
        ("DIR", "Foot_L"):  (0.16, -0.96, -0.22),
        ("DIR", "Thigh_R"): (-0.24, -0.80, -0.55),
        ("DIR", "Shin_R"):  (-0.16,  0.46, -0.87),
        ("DIR", "Foot_R"):  (-0.16, -0.96, -0.22),
        ("DIR", "UpperArm_L"): (0.76, 0.34, -0.55),
        ("DIR", "Forearm_L"):  (0.68, 0.24, -0.69),
        ("DIR", "UpperArm_R"): (-0.76, 0.34, -0.55),
        ("DIR", "Forearm_R"):  (-0.68, 0.24, -0.69),
        "Cloak_Back": (-12.0, 0.0, 0.0),
    })

    # Frame 24: lying flat & limp on their back right ON z=0.0!
    drop_flat = -(pel_z - 0.16)
    f24 = core.compose_poses(extra, {
        ("LOC", "Pelvis"): (0.0, 0.34 * sc, drop_flat),
        "_GROUND": None,
        ("DIR", "Pelvis"): (0.10, 0.98, 0.16),
        ("DIR", "Spine"):  (0.08, 0.99, 0.10),
        ("DIR", "Chest"):  (0.06, 0.99, 0.08),
        ("DIR", "Neck"):   (0.04, 0.98, 0.14),
        ("DIR", "Head"):   (-0.18, 0.95, 0.24),
        ("DIR", "Thigh_L"): (0.26, -0.95, 0.16),
        ("DIR", "Shin_L"):  (0.20, -0.95, -0.24),
        ("DIR", "Foot_L"):  (0.22, -0.34,  0.91),
        ("DIR", "Thigh_R"): (-0.22, -0.96, 0.12),
        ("DIR", "Shin_R"):  (-0.16, -0.97, -0.18),
        ("DIR", "Foot_R"):  (-0.20, -0.34,  0.91),
        ("DIR", "UpperArm_L"): (0.82, 0.56, -0.08),
        ("DIR", "Forearm_L"):  (0.76, 0.64, -0.10),
        ("DIR", "UpperArm_R"): (-0.82, 0.56, -0.08),
        ("DIR", "Forearm_R"):  (-0.76, 0.64, -0.10),
        "Cloak_Back": (-6.0, 0.0, 0.0),
    })

    core.build_action(
        arm_obj,
        "Death",
        [(0, f0), (6, f6), (13, f13), (24, f24)],
        fps=24,
        scale_bones=scale_bones,
        ground_meshes=ground_meshes,
    )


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


def process_hero(hero_name: str, style: str, atk_peak_f: int, cast_peak_f: int):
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
    if hero_name == "fantasy_ranger":
        add_ranger_bow_arrow_bone(arm_obj, lm)
    assign_hero_weights(hero_name, kept, arm_obj, lm)
    add_hero_equipment_sockets(hero_name, arm_obj, lm)
    merged = bake_hero_modular_slots(hero_name, kept, arm_obj)
    print(f"  Merged into {len(merged)} modular SkinnedMesh(es): {[o.name for o in merged]}")

    cfg = get_hero_anim_config(hero_name, bH)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    # CRITICAL: disable NLA evaluation while building Actions so _measure_deformed_min_z's view_layer.update()
    # NEVER overwrites frame-0 pose bones with previously created NLA strips!
    arm_obj.animation_data.use_nla = False

    core.create_dual_stance_biped_animations(
        arm_obj,
        explore_base=cfg["explore_base"],
        combat_base=cfg["combat_base"],
        style=style,
        is_npc=False,
        bH=bH,
        ground_meshes=merged,
        scale_bones=cfg["scale_bones"],
        custom_fidget=cfg["custom_fidget"],
        custom_attack=cfg["custom_attack"],
        custom_cast=cfg["custom_cast"],
        custom_use_item=cfg["custom_use_item"],
        custom_throw=cfg["custom_throw"],
    )
    build_hero_death(
        hero_name,
        arm_obj,
        cfg["combat_base"],
        lm,
        merged,
        cfg["scale_bones"],
    )

    arm_obj.animation_data.use_nla = True
    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks]
    print(f"  NLA Clips ({len(clips)}): {clips}")

    core.export_animated_glb(out_path, arm_obj, use_draco=True)
    sz = os.path.getsize(out_path)
    print(f"  EXPORTED: {out_path} ({sz:,} bytes / {sz/1024:.1f} KB)")

    samples = [
        ("ExploreIdle", 16,          "explore_idle"),
        ("ExploreWalk",  0,          "explore_walk"),
        ("CombatIdle",  11,          "combat_idle"),
        ("Attack",      atk_peak_f,  "attack"),
        ("Cast",        cast_peak_f, "cast"),
        ("UseItem",     14,          "use_item"),
        ("Throw",       10,          "throw"),
        ("CombatWalk",   0,          "combat_walk"),
        ("Hit",          3,          "hit"),
        ("Death",       24,          "death"),
    ]
    core.render_pose_tiles_and_sheet(
        arm_obj,
        out_sheet_png=qa_png,
        tiles_dir=TILES_DIR,
        prefix=hero_name,
        samples=samples,
        title=hero_name,
        tile_res=(420, 480),
    )


def main():
    # Optional CLI filter: blender -b -P rig_batch_heroes.py -- fantasy_ranger
    only = None
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        if idx + 1 < len(sys.argv):
            only = set(sys.argv[idx + 1:])

    for hero_name, style, atk_peak_f, cast_peak_f in HERO_SPECS:
        if only and hero_name not in only:
            continue
        process_hero(hero_name, style, atk_peak_f, cast_peak_f)


if __name__ == "__main__":
    main()
