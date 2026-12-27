"""
MONTAILLOU: THE SEVEN HEARTHS — Batch Rigging, Weighting, Animation & QA Export
for ALL 10 Town NPC Characters.

Imports D:\Montaillou\scripts\char_rig_core.py (read-only) and exports base-free,
rigged, 3-clip animated (Idle, Walk, Talk) GLBs into D:\Montaillou\models\.
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = r"D:\Montaillou\scripts"
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import char_rig_core as crc

RAW_DIR = r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models"
OUT_DIR = r"D:\Montaillou\models"
QA_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_qa"

NPCS = [
    ("npc_apothecary", "staff"),
    ("npc_bard_troubadour", "bard"),
    ("npc_blacksmith", "blacksmith"),
    ("npc_city_guard", "sword_right"),
    ("npc_inquisitor", "staff"),
    ("npc_merchant_peddler", "staff"),
    ("npc_tavern_keeper", "staff"),
    ("npc_village_priest", "staff"),
    ("npc_villager_man", "staff"),
    ("npc_villager_woman", "staff"),
]


def _group_bbox_center(meshes, prefixes):
    pts = []
    for o in meshes:
        nl = o.name.lower()
        if any(nl.startswith(p) or p in nl for p in prefixes):
            for v in o.data.vertices:
                pts.append(v.co)
    if not pts:
        return None
    s = Vector((0, 0, 0))
    for p in pts:
        s += p
    return s / len(pts)


def _find_elbow_on_side(meshes, sh: Vector, hand: Vector, side_sgn: float, bH: float):
    """Find true sculpted elbow point from HeroBody/sleeve vertices on that arm's lateral side."""
    body_objs = [o for o in meshes if crc._is_human_body_mesh(o.name) or "sleeve" in o.name.lower()]
    pts = []
    x_thresh = sh.x + side_sgn * 0.02 * bH
    z_lo = min(sh.z, hand.z) - 0.10 * bH
    z_hi = sh.z + 0.02 * bH
    for o in body_objs:
        for v in o.data.vertices:
            p = v.co
            if z_lo <= p.z <= z_hi and (p.x - x_thresh) * side_sgn > 0:
                pts.append(p)
    if len(pts) < 12:
        mid = (sh + hand) * 0.5
        return mid + Vector((side_sgn * 0.06 * bH, 0.04 * bH, -0.02 * bH))
    # Outermost lateral cluster (top 12% by |x|) represents the bent elbow apex!
    pts.sort(key=lambda p: p.x * side_sgn, reverse=True)
    top = pts[: max(8, len(pts) // 8)]
    el = sum(top, Vector((0, 0, 0))) / len(top)
    # Keep elbow slightly behind hand and cleanly separated from shoulder & hand
    if (el - sh).length < 0.07 * bH:
        el = sh + Vector((side_sgn * 0.09 * bH, 0.01 * bH, -0.12 * bH))
    if (hand - el).length < 0.06 * bH:
        el = (sh + hand) * 0.5 + Vector((side_sgn * 0.05 * bH, 0.04 * bH, 0.0))
    return el


def refine_npc_landmarks(npc_name: str, meshes, lm: dict):
    """
    Correct sculpted-pose arm & torso landmarks so wrist/hand pivots sit squarely inside
    each NPC's actual sculpted hands/grips, and slender female pelvis/arms are centered cleanly.
    """
    bH = lm["bH"]
    mid_x = (lm["foot_l"].x + lm["foot_r"].x) * 0.5

    # Fix forward-pulled pelvis (e.g. npc_villager_woman holding basket in front of waist)
    if lm["pelvis"].y < lm["chest"].y - 0.06 * bH:
        body_objs = [o for o in meshes if crc._is_human_body_mesh(o.name)]
        torso_pts = [
            v.co for o in body_objs for v in o.data.vertices
            if 0.46 * bH <= v.co.z <= 0.56 * bH
            and abs(v.co.x - mid_x) < 0.10 * bH
            and v.co.y > lm["chest"].y - 0.11 * bH
        ]
        if torso_pts:
            py = sum(p.y for p in torso_pts) / len(torso_pts)
        else:
            py = (lm["foot_l"].y + lm["foot_r"].y) * 0.5 + 0.02
        lm["pelvis"].y = py
        lm["spine"].y = (py + lm["chest"].y) * 0.5
        lm["hip_l"].y = py
        lm["hip_r"].y = py
        lm["root"].y = py

    # Exact per-NPC hand target detection from held prop grips / sleeves / cuffs
    hl_override = None
    hr_override = None
    el_override = None
    er_override = None

    if npc_name == "npc_apothecary":
        hl_override = _group_bbox_center(meshes, ("apothbrassmortar",))
        if hl_override:
            hl_override = hl_override + Vector((0.02, 0.03, -0.02))
        hr_override = _group_bbox_center(meshes, ("apothflaskbrassband", "apothelixirglowbulb"))
        if hr_override:
            hr_override = hr_override + Vector((-0.02, 0.02, -0.02))

    elif npc_name == "npc_bard_troubadour":
        hl_override = _group_bbox_center(meshes, ("bardlutefingerboard",))
        if hl_override:
            hl_override = hl_override + Vector((0.02, 0.02, -0.02))
        hr_override = _group_bbox_center(meshes, ("bardluterosette", "bardlutebridge"))
        if hr_override:
            hr_override = hr_override + Vector((-0.06, 0.02, -0.02))

    elif npc_name == "npc_blacksmith":
        hl_override = _group_bbox_center(meshes, ("smithbladegriprag",))
        hr_override = _group_bbox_center(meshes, ("smithhammergripwrap",))

    elif npc_name == "npc_city_guard":
        # Left hand rests on left hip / sword pommel; right hand holds halberd grip
        c = _group_bbox_center(meshes, ("guardswordpommel", "guardswordgrip"))
        if c:
            hl_override = c + Vector((0.04, 0.02, 0.02))
        hr_override = _group_bbox_center(meshes, ("guardhalberdgripringb", "guardhalberdgripringt"))

    elif npc_name == "npc_inquisitor":
        hl_override = _group_bbox_center(meshes, ("inqwritscrollbody",))
        hr_override = _group_bbox_center(meshes, ("inqsceptergrip",))

    elif npc_name == "npc_merchant_peddler":
        hl_override = _group_bbox_center(meshes, ("merchantscalering", "merchantscalestem"))
        if hl_override:
            hl_override = hl_override + Vector((0.02, 0.03, 0.01))
        hr_override = _group_bbox_center(meshes, ("merchantstaffgripwrap",))

    elif npc_name == "npc_tavern_keeper":
        hl_override = _group_bbox_center(meshes, ("keeperledgercover_front", "keeperbountyscroll"))
        if hl_override:
            hl_override = hl_override + Vector((0.04, 0.03, -0.03))
        hr_override = _group_bbox_center(meshes, ("keepertankardhandle",))

    elif npc_name == "npc_village_priest":
        hl_override = _group_bbox_center(meshes, ("priestbookspine", "priestbookcover_front"))
        if hl_override:
            hl_override = hl_override + Vector((0.02, 0.02, -0.03))
        hr_override = _group_bbox_center(meshes, ("priestsignetband", "priestsignetbezel"))

    elif npc_name == "npc_villager_man":
        # Left cuff center for relaxed left hand; right hand grips shepherd's crook
        body_objs = [o for o in meshes if "sleevecuff" in o.name.lower()]
        l_pts = [v.co for o in body_objs for v in o.data.vertices if v.co.x > 0.12]
        if l_pts:
            lc = sum(l_pts, Vector((0, 0, 0))) / len(l_pts)
            hl_override = lc + Vector((0.01, -0.05, -0.05))
        hr_override = _group_bbox_center(meshes, ("vilmancrookleathergrip",))

    elif npc_name == "npc_villager_woman":
        # Slender female shoulders & arms cradling basket in front of waist
        lm["sh_l"] = Vector((lm["chest"].x + 0.105 * bH, lm["chest"].y, lm["chest"].z + 0.04 * bH))
        lm["sh_r"] = Vector((lm["chest"].x - 0.105 * bH, lm["chest"].y, lm["chest"].z + 0.04 * bH))
        bc = _group_bbox_center(meshes, ("vilwombasketrim",))
        if bc:
            hl_override = Vector((bc.x + 0.11, bc.y + 0.03, bc.z + 0.01))
            hr_override = Vector((bc.x - 0.11, bc.y + 0.03, bc.z + 0.01))
            el_override = Vector((lm["sh_l"].x + 0.045, lm["chest"].y + 0.02, 0.90))
            er_override = Vector((lm["sh_r"].x - 0.045, lm["chest"].y + 0.02, 0.90))

    if hl_override is not None:
        lm["hand_l"] = hl_override
        lm["elbow_l"] = el_override if el_override is not None else _find_elbow_on_side(meshes, lm["sh_l"], hl_override, +1.0, bH)
    if hr_override is not None:
        lm["hand_r"] = hr_override
        lm["elbow_r"] = er_override if er_override is not None else _find_elbow_on_side(meshes, lm["sh_r"], hr_override, -1.0, bH)

    return lm


def classify_npc_mesh(npc_name: str, obj):
    """
    Deterministic, zero-ambiguity per-NPC sub-mesh classifier.
    Returns:
      - ("RIGID", bone_name) for 100% rigid props/headwear/belt-gear/spaulders
      - ("SKIRT", None)      for smoothly draping skirts, aprons, cassocks, coat-tails, tabards, stoles & their trims
      - ("CLOAK", None)      for back capes/cloaks
      - ("SMOOTH", None)     for organic body, tunics, sleeves, boots, shoes, lapels, bodice, lacing
    """
    nl = obj.name.lower()

    # Universal body & eyes
    if crc._is_human_body_mesh(obj.name):
        return ("SMOOTH", None)
    if "heroeye" in nl or "eye." in nl:
        return ("RIGID", "Head")

    # Universal boots / shoes (NEVER let "shoe" match "hoe"!)
    if any(k in nl for k in ("bootfoot", "sole_l", "sole_r", "boots_cuff", "boots_trim", "bootstrap",
                             "turnshoes_cuff", "turnshoes_trim", "leathershoes_cuff", "leathershoes_trim")):
        return ("SMOOTH", None)
    if "turnshoepoint_l" in nl:
        return ("RIGID", "Foot_L")
    if "turnshoepoint_r" in nl:
        return ("RIGID", "Foot_R")

    # 1. NPC APOTHECARY
    if npc_name == "npc_apothecary":
        if any(nl.startswith(p) for p in ("apothbrassmortar", "apothbrasspestle", "apothmortar", "apothpestle")):
            return ("RIGID", "Hand_L")
        if any(nl.startswith(p) for p in ("apothelixirglowbulb", "apothflask")):
            return ("RIGID", "Hand_R")
        if nl.startswith("apothvial"):
            if nl.endswith("_0") or nl.endswith("_1"):
                return ("RIGID", "Chest")
            return ("RIGID", "Spine")
        if nl == "apothbandolierbuckle":
            return ("RIGID", "Chest")
        if any(nl.startswith(p) for p in ("apothscholarcap", "apothcap", "apothgrey", "apothspec")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in ("apothwaistbelt", "apothherbpouch", "apothherbsprig")):
            return ("RIGID", "Pelvis")
        if nl.startswith("apothcoatskirt"):
            return ("SKIRT", None)
        return ("SMOOTH", None)

    # 2. NPC BARD TROUBADOUR
    if npc_name == "npc_bard_troubadour":
        if nl.startswith("bardlute"):
            return ("RIGID", "Chest")
        if any(nl.startswith(p) for p in ("bardvelvetberet", "bardberet", "bardpheasantfeather", "bardhair")):
            return ("RIGID", "Head")
        if nl in ("bardcapeclasp", "barddoubletcollar"):
            return ("RIGID", "Chest")
        if nl.startswith("bardhalfcape"):
            return ("CLOAK", None)
        if nl.startswith("barddoubletpeplum"):
            return ("SKIRT", None)
        if any(nl.startswith(p) for p in ("bardbeltpouch", "bardwaistbelt")):
            return ("RIGID", "Pelvis")
        return ("SMOOTH", None)

    # 3. NPC BLACKSMITH
    if npc_name == "npc_blacksmith":
        if nl.startswith("smithhammer"):
            return ("RIGID", "Hand_R")
        if nl.startswith("smithblade"):
            return ("RIGID", "Hand_L")
        if any(nl.startswith(p) for p in ("smithbeard", "smithfullbeard", "smithhair", "smithshaggyhair")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in ("smithtoolbelt", "smithtoolpouch", "smithbelt", "smithhorseshoe", "smithtongs")):
            return ("RIGID", "Pelvis")
        if any(nl.startswith(p) for p in ("smithleatherapronskirt", "smithapronhem")):
            return ("SKIRT", None)
        if nl == "smithlinenshirtcollar":
            return ("RIGID", "Chest")
        return ("SMOOTH", None)

    # 4. NPC CITY GUARD
    if npc_name == "npc_city_guard":
        if nl.startswith("guardhalberd"):
            return ("RIGID", "Hand_R")
        if nl.startswith("guardsword"):
            return ("RIGID", "Pelvis")
        if any(nl.startswith(p) for p in ("guardhelm", "guardkettlehelm", "guardmustache", "guardnapehair")):
            return ("RIGID", "Head")
        if nl.startswith("guardspaulder_l"):
            return ("RIGID", "UpperArm_L")
        if nl.startswith("guardspaulder_r"):
            return ("RIGID", "UpperArm_R")
        if any(nl.startswith(p) for p in ("guardbeltpouch", "guardwaistbelt")):
            return ("RIGID", "Pelvis")
        if nl in ("guardmailcollar", "guardsteelgorget"):
            return ("RIGID", "Chest")
        if any(nl.startswith(p) for p in ("guardtabardback", "guardtabardfront")):
            return ("SKIRT", None)
        if any(nl.startswith(p) for p in ("guarduppertabard", "guardbreastplate", "guardchestcross", "guardplaterivet")):
            return ("TORSO_ONLY", None)
        return ("SMOOTH", None)

    # 5. NPC INQUISITOR
    if npc_name == "npc_inquisitor":
        if nl.startswith("inqscepter"):
            return ("RIGID", "Hand_R")
        if nl.startswith("inqwrit"):
            return ("RIGID", "Hand_L")
        if any(nl.startswith(p) for p in ("inquisitorbiretta", "inqnapehair")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in ("inquisitorfur", "inqsteelgorget", "inqgorgetrivet")):
            return ("RIGID", "Chest")
        if nl.startswith("inqcoattails") or nl == "inqcrimsonsashtail":
            return ("SKIRT", None)
        if any(nl.startswith(p) for p in ("inqleatherbelt", "inqcrimsonsash")):
            return ("RIGID", "Pelvis")
        return ("SMOOTH", None)

    # 6. NPC MERCHANT PEDDLER
    if npc_name == "npc_merchant_peddler":
        if any(nl.startswith(p) for p in ("merchantgnarledstaff", "merchantstaff")):
            return ("RIGID", "Hand_R")
        if nl.startswith("merchantscale"):
            return ("RIGID", "Hand_L")
        # Backpack + hanging lantern (including MerchantLanternBase!) + rolled tapestry + spice pouches -> Chest!
        if any(nl.startswith(p) for p in (
            "merchantpack", "merchantlantern", "merchantrolledtapestry", "merchanttapestry",
            "merchantspice", "merchantharnessstrap", "merchantcloakclasp", "merchantcloakfoldedhood",
        )):
            return ("RIGID", "Chest")
        if any(nl.startswith(p) for p in ("merchanttravelhat", "merchanthat", "merchantbeard", "merchantnapehair")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in ("merchantcoinpurse", "merchwaistbelt")):
            return ("RIGID", "Pelvis")
        if nl in ("merchantochrecloak", "merchantcloaktrim"):
            return ("CLOAK", None)
        if nl.startswith("merchtunicskirt"):
            return ("SKIRT", None)
        return ("SMOOTH", None)

    # 7. NPC TAVERN KEEPER
    if npc_name == "npc_tavern_keeper":
        if nl.startswith("keepertankard"):
            return ("RIGID", "Hand_R")
        if any(nl.startswith(p) for p in ("keeperledger", "keeperbountyscroll")):
            return ("RIGID", "Hand_L")
        if any(nl.startswith(p) for p in ("keeperbeard", "keeperfullbeard", "keeperhair")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in (
            "keeperbrasskeyring", "keeperkey", "keepercoinpurse",
            "keeperapronwaisttie", "keeperapronbackknot",
        )):
            return ("RIGID", "Pelvis")
        if any(nl.startswith(p) for p in ("keepercanvasapron", "keeperapronstainedhem", "keeperapronpocket", "keeperaprontietail")):
            return ("SKIRT", None)
        if nl == "keeperlinencollar":
            return ("RIGID", "Chest")
        return ("SMOOTH", None)

    # 8. NPC VILLAGE PRIEST
    if npc_name == "npc_village_priest":
        if nl.startswith("priestbook"):
            return ("RIGID", "Hand_L")
        if nl.startswith("priestsignet"):
            return ("RIGID", "Hand_R")
        if any(nl.startswith(p) for p in ("priesthair", "priesttemple", "priestjawbeard", "priestpointedbeard")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in ("priestmedallion", "priestlinencollar", "prieststandingcollar")):
            return ("RIGID", "Chest")
        if any(nl.startswith(p) for p in ("priestwaistbelt", "priestsealpouch", "priestkey")):
            return ("RIGID", "Pelvis")
        if any(nl.startswith(p) for p in ("priestcassockskirt", "priestcassockhempiping", "prieststole")):
            return ("SKIRT", None)
        return ("SMOOTH", None)

    # 9. NPC VILLAGER MAN
    if npc_name == "npc_villager_man":
        if any(nl.startswith(p) for p in ("vilmanshepherdcrook", "vilmancrook", "vilmansheepbell", "vilmanbell")):
            return ("RIGID", "Hand_R")
        if any(nl.startswith(p) for p in ("vilmanwoolcap", "vilmancap", "vilmanhair", "vilmanbeard")):
            return ("RIGID", "Head")
        if any(nl.startswith(p) for p in ("vilmanbelt", "vilmanflask", "vilmanpurse", "vilmansatchel")):
            return ("RIGID", "Pelvis")
        if nl.startswith("vilmantunicskirt"):
            return ("SKIRT", None)
        return ("SMOOTH", None)

    # 10. NPC VILLAGER WOMAN
    if npc_name == "npc_villager_woman":
        if any(nl.startswith(p) for p in ("vilwombasket", "vilwombread", "vilwomapple", "vilwomherbs", "vilwomlav")):
            return ("RIGID", "Spine")
        if any(nl.startswith(p) for p in ("vilwomwimple", "vilwombrowtrim")):
            return ("RIGID", "Head")
        if nl == "vilwomveildrape":
            # Blend veil smoothly between Head (top) and Chest/Neck (lower drape)!
            return ("VEIL", None)
        if any(nl.startswith(p) for p in (
            "vilwomherbpouch", "vilwomherbshears", "vilwomspoon",
            "vilwomapronsash", "vilwomapronknot", "vilwomapronbow",
        )):
            return ("RIGID", "Pelvis")
        if any(nl.startswith(p) for p in ("vilwomskirt", "vilwomapron")):
            return ("SKIRT", None)
        return ("SMOOTH", None)

    return ("SMOOTH", None)


def assign_npc_weights(npc_name: str, meshes, arm_obj, lm: dict):
    """Clean, zero-tearing, zero-prop-split vertex weight assignment for all 10 Town NPCs."""
    # Decimate high-poly HeroBody BEFORE weighting so vertex groups are 100% exact
    for obj in meshes:
        if not obj.data or len(obj.data.polygons) == 0:
            continue
        nm_l = obj.name.lower()
        if any(k in nm_l for k in ("herobody", "geo-body", "female_v006")) and len(obj.data.vertices) > 9000:
            mod_d = obj.modifiers.new("BodyDec", "DECIMATE")
            mod_d.decimate_type = "COLLAPSE"
            mod_d.ratio = 0.55
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod_d.name)

    # Recess hidden HeroBody thigh/calf vertices under closed-front skirts/aprons/cassocks!
    skirt_objs = [o for o in meshes if classify_npc_mesh(npc_name, o)[0] == "SKIRT"]
    crc.recess_body_under_skirts(meshes, skirt_objs, lm)

    bone_segs = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones}
    bH = lm["bH"]
    pel_x = lm["pelvis"].x
    pel_z = lm["pelvis"].z
    sh_z = lm["sh_l"].z
    neck_z = lm["neck"].z
    chest_y = lm["chest"].y
    knee_z = (lm["knee_l"].z + lm["knee_r"].z) * 0.5
    ankle_z = 0.085 * bH

    all_bone_names = [b.name for b in arm_obj.data.bones if b.name != "Root"]
    bn_to_idx = {bn: i for i, bn in enumerate(all_bone_names)}

    for obj in meshes:
        obj.vertex_groups.clear()
        vgs = {bn: obj.vertex_groups.new(name=bn) for bn in all_bone_names}

        mode, target_bone = classify_npc_mesh(npc_name, obj)

        if mode == "RIGID" and target_bone in vgs:
            idxs = list(range(len(obj.data.vertices)))
            if idxs:
                vgs[target_bone].add(idxs, 1.0, "REPLACE")
            continue

        bm = bmesh.new()
        bm.from_mesh(obj.data)
        dlay = bm.verts.layers.deform.verify()

        for v in bm.verts:
            p = v.co
            dvert = v[dlay]
            dvert.clear()

            if mode == "VEIL":
                # Smooth Head -> Neck -> Chest drape for Villager Woman's wimple veil
                if p.z >= neck_z + 0.04 * bH:
                    dvert[bn_to_idx["Head"]] = 1.0
                else:
                    t = max(0.0, min(1.0, (p.z - (lm["chest"].z + 0.01 * bH)) / max(0.10, (neck_z + 0.04 * bH) - (lm["chest"].z + 0.01 * bH))))
                    if t > 0.02:
                        dvert[bn_to_idx["Head"]] = t
                    if 1.0 - t > 0.02:
                        dvert[bn_to_idx["Chest"]] = 1.0 - t
                continue

            if mode == "CLOAK":
                t_cloak = max(0.0, min(1.0, (sh_z - p.z) / max(0.25, sh_z - lm["cloak_tip"].z)))
                w_cloak = t_cloak ** 1.35
                w_chest = 1.0 - w_cloak
                if w_chest > 0.01:
                    dvert[bn_to_idx["Chest"]] = w_chest
                if w_cloak > 0.01:
                    dvert[bn_to_idx["Cloak_Back"]] = w_cloak
                continue

            if mode == "TORSO_ONLY":
                sigma = 0.065 * bH
                cands = ["Pelvis", "Spine", "Chest", "Neck"]
                raw = [(bn, math.exp(-((crc._point_seg_dist(p, *bone_segs[bn]) / sigma) ** 2.1))) for bn in cands]
                raw.sort(key=lambda x: x[1], reverse=True)
                tot = sum(w for _, w in raw) or 1.0
                for bn, w in raw:
                    if w / tot >= 0.02:
                        dvert[bn_to_idx[bn]] = w / tot
                continue

            if mode == "SKIRT":
                for bn, w in crc.compute_skirt_weights(p, pel_x, pel_z, knee_z, bH):
                    dvert[bn_to_idx[bn]] = w
                continue

            # Organic body / sleeves / cuffs / boots
            if p.z < pel_z - 0.04 * bH:
                is_left = p.x >= pel_x
                sfx = "_L" if is_left else "_R"
                d_arm_l = min(crc._point_seg_dist(p, *bone_segs["Forearm_L"]), crc._point_seg_dist(p, *bone_segs["Hand_L"]))
                d_arm_r = min(crc._point_seg_dist(p, *bone_segs["Forearm_R"]), crc._point_seg_dist(p, *bone_segs["Hand_R"]))
                d_leg = min(crc._point_seg_dist(p, *bone_segs["Thigh" + sfx]), crc._point_seg_dist(p, *bone_segs["Shin" + sfx]))
                if d_arm_l < d_leg * 0.72 and d_arm_l < 0.13 * bH:
                    cands = ["UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_arm_r < d_leg * 0.72 and d_arm_r < 0.13 * bH:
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
                d_head = crc._point_seg_dist(p, *bone_segs["Head"])
                d_al = min(crc._point_seg_dist(p, *bone_segs["UpperArm_L"]), crc._point_seg_dist(p, *bone_segs["Forearm_L"]), crc._point_seg_dist(p, *bone_segs["Hand_L"]))
                d_ar = min(crc._point_seg_dist(p, *bone_segs["UpperArm_R"]), crc._point_seg_dist(p, *bone_segs["Forearm_R"]), crc._point_seg_dist(p, *bone_segs["Hand_R"]))
                if d_al < d_head * 0.85 and p.x > pel_x + 0.10 * bH:
                    cands = ["Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_ar < d_head * 0.85 and p.x < pel_x - 0.10 * bH:
                    cands = ["Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    cands = ["Neck", "Head"]
            else:
                d_torso = min(
                    crc._point_seg_dist(p, *bone_segs["Pelvis"]),
                    crc._point_seg_dist(p, *bone_segs["Spine"]),
                    crc._point_seg_dist(p, *bone_segs["Chest"]),
                )
                d_al = min(
                    crc._point_seg_dist(p, *bone_segs["UpperArm_L"]),
                    crc._point_seg_dist(p, *bone_segs["Forearm_L"]),
                    crc._point_seg_dist(p, *bone_segs["Hand_L"]),
                )
                d_ar = min(
                    crc._point_seg_dist(p, *bone_segs["UpperArm_R"]),
                    crc._point_seg_dist(p, *bone_segs["Forearm_R"]),
                    crc._point_seg_dist(p, *bone_segs["Hand_R"]),
                )
                in_front = p.y < chest_y - 0.11 * bH
                if (d_al < d_torso * 0.92 and p.x > pel_x + 0.08 * bH) or (in_front and d_al < d_torso * 0.82 and p.x >= pel_x):
                    cands = ["Chest", "Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif (d_ar < d_torso * 0.92 and p.x < pel_x - 0.08 * bH) or (in_front and d_ar < d_torso * 0.82 and p.x < pel_x):
                    cands = ["Chest", "Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    cands = ["Pelvis", "Spine", "Chest", "Neck"]
                    if p.z < pel_z + 0.05 * bH:
                        cands.append("Thigh_L" if p.x >= pel_x else "Thigh_R")

            sigma = 0.065 * bH
            raw = []
            for bn in cands:
                d = crc._point_seg_dist(p, *bone_segs[bn])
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

        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()


def create_npc_animations(npc_name: str, arm_obj, style: str, bH: float):
    """
    Create tailored, prop-safe Idle, Walk, and Talk clips (exported via NLA tracks!)
    for each Town NPC so tall polearms/staves never clip underground, the Bard strums his
    cradled lute, and the Villager Woman cradles her market basket naturally with both hands.
    """
    sc = bH / 1.6
    is_pole_r = npc_name in ("npc_city_guard", "npc_inquisitor", "npc_merchant_peddler", "npc_villager_man")
    is_basket = npc_name == "npc_villager_woman"
    is_bard = npc_name == "npc_bard_troubadour"
    is_smith = npc_name == "npc_blacksmith"
    is_keeper = npc_name == "npc_tavern_keeper"
    is_priest = npc_name == "npc_village_priest"
    is_apoth = npc_name == "npc_apothecary"

    # ---------------- 1. IDLE (56 frames @ 24fps) ----------------
    idle_a = {
        ("LOC", "Pelvis"): (0.0, 0.0, 0.0),
        "Pelvis": (0, 0, 0), "Spine": (0, 0, 0), "Chest": (0, 0, 0), "Head": (0, 0, 0),
        "UpperArm_L": (0, 0, 0), "Forearm_L": (0, 0, 0),
        "UpperArm_R": (0, 0, 0), "Forearm_R": (0, 0, 0),
        "Cloak_Back": (0, 0, 0),
    }
    idle_b = {
        ("LOC", "Pelvis"): (0.007 * sc, 0.0, 0.011 * sc),
        "Pelvis": (-1.0, 1.2, 1.2),
        "Spine": (-1.4, -0.9, -0.8),
        "Chest": (-2.2, -0.7, 1.0),
        "Head": (-2.0, 1.2, 5.5),
        "UpperArm_L": (-3.0, 2.0, 1.2),
        "Forearm_L": (-4.0, 0.0, 1.5),
        "UpperArm_R": (2.0, -2.0, -1.2),
        "Forearm_R": (-2.5, 0.0, -1.2),
        "Cloak_Back": (4.0, 1.5, 0.0),
    }
    idle_c = {
        ("LOC", "Pelvis"): (-0.007 * sc, 0.0, -0.005 * sc),
        "Pelvis": (0.9, -1.2, -1.2),
        "Spine": (1.1, 0.9, 0.8),
        "Chest": (1.6, 0.7, -1.0),
        "Head": (1.4, -1.2, -5.0),
        "UpperArm_L": (2.2, -1.6, -1.2),
        "Forearm_L": (2.0, 0.0, -1.2),
        "UpperArm_R": (-2.5, 1.6, 1.2),
        "Forearm_R": (-3.5, 0.0, 1.2),
        "Cloak_Back": (-2.8, -1.6, 0.0),
    }

    if is_bard:
        # Left hand holds lute neck calmly while Right forearm rhythmically strums!
        idle_b["UpperArm_L"] = (-1.5, 0.8, 0.5)
        idle_b["Forearm_L"] = (-2.0, 0.0, 1.0)
        idle_c["UpperArm_L"] = (1.0, -0.8, -0.5)
        idle_c["Forearm_L"] = (1.5, 0.0, -1.0)
        idle_b["UpperArm_R"] = (-4.0, 2.0, 2.0)
        idle_b["Forearm_R"] = (-14.0, 3.0, 6.0)
        idle_c["UpperArm_R"] = (3.0, -2.0, -2.0)
        idle_c["Forearm_R"] = (8.0, -3.0, -5.0)
        idle_b["Head"] = (3.5, 4.0, 6.0)
        idle_c["Head"] = (-2.0, -4.0, -6.0)
    elif is_smith:
        # Blacksmith hefts hammer & subtly inspects glowing blade
        idle_b["UpperArm_R"] = (-11, -3, 0)
        idle_b["Forearm_R"] = (-14, 0, 4)
        idle_c["UpperArm_R"] = (5, 2, 0)
        idle_b["Forearm_L"] = (-5, 0, 4)
    elif is_pole_r:
        # Keep right hand steady on tall pole/staff so butt stays cleanly above z = 0!
        idle_b["UpperArm_R"] = (-2.5, -1.0, 0.0)
        idle_b["Forearm_R"] = (-2.0, 0.0, 0.0)
        idle_c["UpperArm_R"] = (-1.0, 1.0, 0.0)
        idle_c["Forearm_R"] = (-1.0, 0.0, 0.0)
    elif is_basket:
        # Both hands stay gently cradling the basket in front!
        idle_b["UpperArm_L"] = (-1.5, 0.8, 0.0)
        idle_b["Forearm_L"] = (-1.5, 0.0, 0.0)
        idle_b["UpperArm_R"] = (-1.5, -0.8, 0.0)
        idle_b["Forearm_R"] = (-1.5, 0.0, 0.0)
        idle_c["UpperArm_L"] = (1.0, -0.5, 0.0)
        idle_c["Forearm_L"] = (1.0, 0.0, 0.0)
        idle_c["UpperArm_R"] = (1.0, 0.5, 0.0)
        idle_c["Forearm_R"] = (1.0, 0.0, 0.0)
    elif is_keeper:
        # Slight jovial ale-tankard sway
        idle_b["UpperArm_R"] = (-6, -2, 0)
        idle_b["Forearm_R"] = (-8, 0, 3)
    elif is_priest:
        # Calm blessing poise
        idle_b["UpperArm_R"] = (-5, -2, -2)
        idle_b["Forearm_R"] = (-6, 0, -2)

    crc.build_action(arm_obj, "Idle", [
        (0, idle_a), (14, idle_b), (28, idle_a), (42, idle_c), (56, idle_a),
    ])

    # ---------------- 2. WALK (20 frames @ 24fps) ----------------
    stride = 24
    lean = 6
    arm_l_sw = 14
    arm_r_sw = 14
    # Prop-safe arm carry postures during Walk
    if is_bard:
        # Both hands keep cradling the lute smoothly during Walk
        arm_l_sw = 3
        arm_r_sw = 4
    elif is_basket:
        # Both hands stay cradling the basket cleanly during Walk
        arm_l_sw = 2
        arm_r_sw = 2
    elif is_pole_r:
        # Right hand lifts tall halberd/scepter/staff/crook slightly so bottom ferrule clears ground!
        arm_l_sw = 12
        arm_r_sw = 5
    elif is_keeper or is_apoth or is_priest:
        arm_l_sw = 7
        arm_r_sw = 8

    def _walk_arms(phase):
        # phase: +1 (left back / right fwd), 0 (passing), -1 (left fwd / right back)
        if is_pole_r:
            # Lift & tilt right arm slightly forward/up so halberd/staff/crook clears floor cleanly
            return {
                "UpperArm_L": (phase * arm_l_sw, 0, 0),
                "Forearm_L": (-10 - (4 if phase < 0 else 0), 0, 0),
                "UpperArm_R": (-16 - phase * arm_r_sw, -4, 0),
                "Forearm_R": (-14, 0, 0),
            }
        if is_basket:
            return {
                "UpperArm_L": (-2 + phase * arm_l_sw, 0, 0),
                "Forearm_L": (-3, 0, 0),
                "UpperArm_R": (-2 - phase * arm_r_sw, 0, 0),
                "Forearm_R": (-3, 0, 0),
            }
        if is_bard:
            return {
                "UpperArm_L": (phase * arm_l_sw, 0, 0),
                "Forearm_L": (-3, 0, 0),
                "UpperArm_R": (-phase * arm_r_sw, 0, 0),
                "Forearm_R": (-5, 0, 0),
            }
        return {
            "UpperArm_L": (phase * arm_l_sw, 0, 0),
            "Forearm_L": (-8 - (5 if phase < 0 else 0), 0, 0),
            "UpperArm_R": (-phase * arm_r_sw, 0, 0),
            "Forearm_R": (-8 - (5 if phase > 0 else 0), 0, 0),
        }

    f0 = {
        ("LOC", "Pelvis"): (0.0, 0.0, -0.018 * sc),
        "Pelvis": (lean * 0.4, 2.2, 6.0),
        "Spine": (lean * 0.6, -1.8, -4.5),
        "Chest": (1.8, -1.2, -6.5),
        "Head": (-lean * 0.6, 0.0, 3.5),
        "Thigh_L": (-stride, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-8, 0, 0),
        "Thigh_R": (stride * 0.85, 0, 0), "Shin_R": (20, 0, 0), "Foot_R": (12, 0, 0),
        "Cloak_Back": (15, -2, -4),
    }
    f0.update(_walk_arms(+1))

    f5 = {
        ("LOC", "Pelvis"): (0.012 * sc, 0.0, 0.020 * sc),
        "Pelvis": (lean * 0.3, -1.0, 0.0),
        "Spine": (lean * 0.5, 0.8, 0.0),
        "Chest": (1.4, 0.5, 0.0),
        "Head": (-lean * 0.5, 0.0, 0.0),
        "Thigh_L": (-4, 0, 0), "Shin_L": (6, 0, 0), "Foot_L": (0, 0, 0),
        "Thigh_R": (-13, 0, 0), "Shin_R": (42, 0, 0), "Foot_R": (-10, 0, 0),
        "Cloak_Back": (20, 0, 0),
    }
    f5.update(_walk_arms(0))

    f10 = {
        ("LOC", "Pelvis"): (0.0, 0.0, -0.018 * sc),
        "Pelvis": (lean * 0.4, -2.2, -6.0),
        "Spine": (lean * 0.6, 1.8, 4.5),
        "Chest": (1.8, 1.2, 6.5),
        "Head": (-lean * 0.6, 0.0, -3.5),
        "Thigh_L": (stride * 0.85, 0, 0), "Shin_L": (20, 0, 0), "Foot_L": (12, 0, 0),
        "Thigh_R": (-stride, 0, 0), "Shin_R": (10, 0, 0), "Foot_R": (-8, 0, 0),
        "Cloak_Back": (15, 2, 4),
    }
    f10.update(_walk_arms(-1))

    f15 = {
        ("LOC", "Pelvis"): (-0.012 * sc, 0.0, 0.020 * sc),
        "Pelvis": (lean * 0.3, 1.0, 0.0),
        "Spine": (lean * 0.5, -0.8, 0.0),
        "Chest": (1.4, -0.5, 0.0),
        "Head": (-lean * 0.5, 0.0, 0.0),
        "Thigh_L": (-13, 0, 0), "Shin_L": (42, 0, 0), "Foot_L": (-10, 0, 0),
        "Thigh_R": (-4, 0, 0), "Shin_R": (6, 0, 0), "Foot_R": (0, 0, 0),
        "Cloak_Back": (20, 0, 0),
    }
    f15.update(_walk_arms(0))

    crc.build_action(arm_obj, "Walk", [
        (0, f0), (5, f5), (10, f10), (15, f15), (20, f0),
    ])

    # ---------------- 3. TALK (36 frames @ 24fps) ----------------
    if is_bard:
        # Expressive troubadour storytelling: left hand stays on lute neck, right hand flourishes & strums!
        talk_poses = [
            (0, {}),
            (8, {
                "Spine": (4, 2, 5), "Chest": (3, -2, 6), "Head": (8, 5, -6),
                "UpperArm_L": (-3, 2, 2), "Forearm_L": (-4, 0, 2),
                "UpperArm_R": (-20, -10, -10), "Forearm_R": (-22, 0, -14),
            }),
            (18, {
                "Spine": (2, -2, -5), "Chest": (-2, 2, -6), "Head": (-5, -5, 7),
                "UpperArm_L": (2, -1, -1), "Forearm_L": (2, 0, -1),
                "UpperArm_R": (-10, -4, 4), "Forearm_R": (10, 0, 8),
            }),
            (28, {
                "Spine": (5, 1, 2), "Chest": (4, 0, 3), "Head": (9, 2, -2),
                "UpperArm_L": (-2, 1, 1), "Forearm_L": (-3, 0, 1),
                "UpperArm_R": (-18, -8, -8), "Forearm_R": (-18, 0, -10),
            }),
            (36, {}),
        ]
    elif is_basket:
        # Warm village chatter while hands keep cradling the market basket!
        talk_poses = [
            (0, {}),
            (8, {
                ("LOC", "Pelvis"): (0.0, 0.0, 0.010 * sc),
                "Spine": (5, 2, 6), "Chest": (3, -2, 7), "Head": (9, 5, -6),
                "UpperArm_L": (-4, 2, 2), "Forearm_L": (-4, 0, 2),
                "UpperArm_R": (-4, -2, -2), "Forearm_R": (-4, 0, -2),
            }),
            (18, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.005 * sc),
                "Spine": (2, -2, -6), "Chest": (-2, 2, -7), "Head": (-6, -5, 7),
                "UpperArm_L": (2, -1, -1), "Forearm_L": (2, 0, -1),
                "UpperArm_R": (2, 1, 1), "Forearm_R": (2, 0, 1),
            }),
            (28, {
                ("LOC", "Pelvis"): (0.0, 0.0, 0.008 * sc),
                "Spine": (6, 1, 3), "Chest": (4, 0, 4), "Head": (11, 2, -2),
                "UpperArm_L": (-3, 1, 1), "Forearm_L": (-3, 0, 1),
                "UpperArm_R": (-3, -1, -1), "Forearm_R": (-3, 0, -1),
            }),
            (36, {}),
        ]
    elif is_pole_r:
        # Left hand gestures expressively (raising writ/scales/free hand); right hand holds polearm/staff/crook cleanly above floor!
        talk_poses = [
            (0, {}),
            (8, {
                "Spine": (4, 2, 4), "Chest": (3, -2, 6), "Head": (8, 4, -5),
                "UpperArm_L": (-24, 8, 10), "Forearm_L": (-22, 0, 12),
                "UpperArm_R": (-8, -4, -3), "Forearm_R": (-8, 0, -4),
            }),
            (18, {
                "Spine": (2, -2, -5), "Chest": (-2, 2, -6), "Head": (-5, -4, 6),
                "UpperArm_L": (-14, 4, 4), "Forearm_L": (-10, 0, 6),
                "UpperArm_R": (-14, -6, -5), "Forearm_R": (-12, 0, -6),
            }),
            (28, {
                "Spine": (5, 1, 2), "Chest": (4, 0, 3), "Head": (10, 0, 0),
                "UpperArm_L": (-18, 6, 8), "Forearm_L": (-16, 0, 10),
                "UpperArm_R": (-6, -3, -2), "Forearm_R": (-6, 0, -3),
            }),
            (36, {}),
        ]
    elif is_smith:
        # Blacksmith talks robustly: hefts hammer with right hand, presents glowing blade safely outward with left!
        talk_poses = [
            (0, {}),
            (8, {
                "Spine": (4, 2, 4), "Chest": (3, -2, 6), "Head": (8, 4, -5),
                "UpperArm_L": (-14, 10, -4), "Forearm_L": (-12, 0, -6),
                "UpperArm_R": (-18, -8, -4), "Forearm_R": (-20, 0, 6),
            }),
            (18, {
                "Spine": (2, -2, -5), "Chest": (-2, 2, -6), "Head": (-5, -4, 6),
                "UpperArm_L": (-8, 6, -2), "Forearm_L": (-6, 0, -4),
                "UpperArm_R": (-26, -10, -8), "Forearm_R": (-24, 0, 8),
            }),
            (28, {
                "Spine": (5, 1, 2), "Chest": (4, 0, 3), "Head": (10, 0, 0),
                "UpperArm_L": (-12, 8, -2), "Forearm_L": (-10, 0, -4),
                "UpperArm_R": (-14, -6, -4), "Forearm_R": (-14, 0, 4),
            }),
            (36, {}),
        ]
    elif is_keeper:
        # Jovial tavern keeper hoists foaming tankard in right hand while holding ledger in left!
        talk_poses = [
            (0, {}),
            (8, {
                "Spine": (4, 2, 4), "Chest": (3, -2, 6), "Head": (8, 4, -5),
                "UpperArm_L": (-10, 6, 4), "Forearm_L": (-12, 0, 6),
                "UpperArm_R": (-24, -10, -6), "Forearm_R": (-22, 0, -6),
            }),
            (18, {
                "Spine": (2, -2, -5), "Chest": (-2, 2, -6), "Head": (-5, -4, 6),
                "UpperArm_L": (-16, 8, 6), "Forearm_L": (-14, 0, 8),
                "UpperArm_R": (-12, -5, -4), "Forearm_R": (-12, 0, -4),
            }),
            (28, {
                "Spine": (5, 1, 2), "Chest": (4, 0, 3), "Head": (10, 0, 0),
                "UpperArm_L": (-12, 6, 4), "Forearm_L": (-10, 0, 6),
                "UpperArm_R": (-20, -8, -5), "Forearm_R": (-18, 0, -5),
            }),
            (36, {}),
        ]
    elif is_priest:
        # Village priest cradles prayer book in left hand, gestures warmly with blessing right hand!
        talk_poses = [
            (0, {}),
            (8, {
                "Spine": (4, 2, 4), "Chest": (3, -2, 5), "Head": (8, 4, -5),
                "UpperArm_L": (-10, 4, 4), "Forearm_L": (-10, 0, 4),
                "UpperArm_R": (-18, -10, -8), "Forearm_R": (-16, 0, -10),
            }),
            (18, {
                "Spine": (2, -2, -4), "Chest": (-2, 2, -5), "Head": (-5, -4, 6),
                "UpperArm_L": (-14, 6, 6), "Forearm_L": (-12, 0, 6),
                "UpperArm_R": (-8, -4, -4), "Forearm_R": (8, 0, -4),
            }),
            (28, {
                "Spine": (5, 1, 2), "Chest": (4, 0, 3), "Head": (10, 0, 0),
                "UpperArm_L": (-10, 4, 4), "Forearm_L": (-10, 0, 4),
                "UpperArm_R": (-16, -8, -6), "Forearm_R": (-14, 0, -8),
            }),
            (36, {}),
        ]
    else:
        # Apothecary: gestures cleanly with glowing flask (R) and brass mortar (L)
        talk_poses = [
            (0, {}),
            (8, {
                "Spine": (4, 2, 4), "Chest": (3, -2, 6), "Head": (8, 4, -5),
                "UpperArm_L": (-16, 6, 6), "Forearm_L": (-14, 0, 8),
                "UpperArm_R": (-14, -8, -6), "Forearm_R": (-16, 0, -8),
            }),
            (18, {
                "Spine": (2, -2, -5), "Chest": (-2, 2, -6), "Head": (-5, -4, 6),
                "UpperArm_L": (-10, 4, 4), "Forearm_L": (-8, 0, 4),
                "UpperArm_R": (-24, -10, -8), "Forearm_R": (-20, 0, -10),
            }),
            (28, {
                "Spine": (5, 1, 2), "Chest": (4, 0, 3), "Head": (10, 0, 0),
                "UpperArm_L": (-14, 6, 6), "Forearm_L": (-12, 0, 6),
                "UpperArm_R": (-16, -6, -6), "Forearm_R": (-14, 0, -6),
            }),
            (36, {}),
        ]

    crc.build_action(arm_obj, "Talk", talk_poses)


def process_npc(npc_name: str, style: str):
    raw_path = os.path.join(RAW_DIR, f"{npc_name}.glb")
    out_path = os.path.join(OUT_DIR, f"{npc_name}.glb")
    qa_png = os.path.join(QA_DIR, f"qa_{npc_name}.png")

    meshes = crc.import_raw_glb(raw_path)
    kept, H, removed = crc.strip_tabletop_base_and_ground(meshes)

    # Safety assertions for special "Base" props that MUST NEVER be deleted!
    kept_names = {o.name for o in kept}
    if npc_name == "npc_merchant_peddler":
        assert "MerchantLanternBase" in kept_names, "CRITICAL: MerchantLanternBase missing!"
    if npc_name == "npc_tavern_keeper":
        assert "KeeperBeardBase" in kept_names, "CRITICAL: KeeperBeardBase missing!"
    if npc_name == "npc_blacksmith":
        assert "SmithBeardBase" in kept_names, "CRITICAL: SmithBeardBase missing!"

    lm = crc.measure_biped_landmarks(kept, H)
    lm = refine_npc_landmarks(npc_name, kept, lm)
    arm_obj = crc.build_biped_armature(npc_name, lm)
    assign_npc_weights(npc_name, kept, arm_obj, lm)
    merged = crc.bake_vertex_colors_and_merge_skinned(kept, arm_obj, npc_name)
    create_npc_animations(npc_name, arm_obj, style, lm["bH"])

    crc.export_animated_glb(out_path, arm_obj, use_draco=True)

    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks]
    fsize = os.path.getsize(out_path)
    print(f"EXPORTED: {npc_name}.glb | size={fsize:,} bytes | removed_base={removed} | meshes={len(merged)} | clips={clips}")

    # Render 6-frame QA contact sheet (Idle f0, Idle f14, Idle f42, Walk f0, Talk f8, Talk f18)
    samples = [
        ("Idle", 0, "Idle f0"),
        ("Idle", 14, "Idle f14"),
        ("Idle", 42, "Idle f42"),
        ("Walk", 0, "Walk f0"),
        ("Talk", 8, "Talk f8"),
        ("Talk", 18, "Talk f18"),
    ]
    crc.render_animation_contact_sheet(arm_obj, qa_png, samples, title=npc_name)


def main():
    only = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else None
    for npc_name, style in NPCS:
        if only and npc_name not in only:
            continue
        process_npc(npc_name, style)


if __name__ == "__main__":
    main()
