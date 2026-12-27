r"""
MONTAILLOU: THE SEVEN HEARTHS — Batch Rigging, Weighting, Animation & QA Export
for ALL 10 Town NPC Characters.

Imports D:\Montaillou\scripts\char_rig_core.py (read-only) and exports base-free,
rigged, 3-clip animated (Idle, Walk, Talk) GLBs into D:\Montaillou\models\.
"""

import heapq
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
TILES_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_tiles"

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
        # Slender female shoulders & arms cradling basket in front of waist — fit pivots to actual cuffs & elbows!
        lm["sh_l"] = Vector((lm["chest"].x + 0.105 * bH, lm["chest"].y, lm["chest"].z + 0.04 * bH))
        lm["sh_r"] = Vector((lm["chest"].x - 0.105 * bH, lm["chest"].y, lm["chest"].z + 0.04 * bH))
        cuff_objs = [o for o in meshes if "linencuff" in o.name.lower()]
        c_l = [v.co for o in cuff_objs for v in o.data.vertices if v.co.x > 0.02]
        c_r = [v.co for o in cuff_objs for v in o.data.vertices if v.co.x < -0.02]
        if c_l and c_r:
            cl_c = sum(c_l, Vector((0, 0, 0))) / len(c_l)
            cr_c = sum(c_r, Vector((0, 0, 0))) / len(c_r)
            hl_override = cl_c + Vector((-0.02, -0.04, -0.015))
            hr_override = cr_c + Vector((0.02, -0.04, -0.015))
            # True anatomical elbow centerline inside slender female sleeves (not outer puff surface!)
            el_override = Vector((lm["sh_l"].x + 0.020, -0.030, 0.900))
            er_override = Vector((lm["sh_r"].x - 0.020, -0.030, 0.900))
        else:
            bc = _group_bbox_center(meshes, ("vilwombasketrim",))
            if bc:
                hl_override = Vector((bc.x + 0.11, bc.y + 0.03, bc.z + 0.01))
                hr_override = Vector((bc.x - 0.11, bc.y + 0.03, bc.z + 0.01))
                el_override = _find_elbow_on_side(meshes, lm["sh_l"], hl_override, +1.0, bH)
                er_override = _find_elbow_on_side(meshes, lm["sh_r"], hr_override, -1.0, bH)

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
        if any(nl.startswith(p) for p in (
            "apothshouldermantle", "apothmantletrim", "apothbandolierstrap",
            "apothcoatlapel", "apothtealcoatupper", "apothcharcoalundertunic",
        )):
            return ("TORSO_ONLY", None)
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
        if any(nl.startswith(p) for p in (
            "smithapronbib", "smithapronstrap", "smithbib",
            "smithlinenshirttorso", "smithshirtlacing",
        )):
            return ("TORSO_ONLY", None)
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
        if any(nl.startswith(p) for p in ("priestcassocktorso", "priestmozetta")):
            return ("TORSO_ONLY", None)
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
        if any(nl.startswith(p) for p in ("vilwombodice", "vilwomchemiseruffle")):
            return ("TORSO_ONLY", None)
        return ("SMOOTH", None)

    return ("SMOOTH", None)


def _compute_geodesic_arm_labels(obj, lm: dict):
    """
    Topological multi-source Dijkstra partition on HeroBody (welding UV-seam coincident vertices
    purely for graph connectivity!) so hands resting millimeters from hips/waist/chest are
    100% cleanly separated from torso/pelvis vertices!
      Returns per-vertex label list: 0 = CORE (torso/head/legs), 1 = ARM_L, 2 = ARM_R.
    """
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    pos_to_cid = {}
    v_to_cid = []
    cid_co = []
    for v in bm.verts:
        key = (round(v.co.x * 2000), round(v.co.y * 2000), round(v.co.z * 2000))
        cid = pos_to_cid.get(key)
        if cid is None:
            cid = len(cid_co)
            pos_to_cid[key] = cid
            cid_co.append(v.co.copy())
        v_to_cid.append(cid)
    nc = len(cid_co)
    adj = [[] for _ in range(nc)]
    for e in bm.edges:
        a, b = v_to_cid[e.verts[0].index], v_to_cid[e.verts[1].index]
        if a != b:
            w = (cid_co[a] - cid_co[b]).length
            adj[a].append((b, w))
            adj[b].append((a, w))

    def _nearest_cid(pt):
        return min(range(nc), key=lambda i: (cid_co[i] - pt).length_squared)

    dist = [1e9] * nc
    label = [0] * nc
    pq = []

    def _push(pt, lab):
        idx = _nearest_cid(pt)
        if 0.0 < dist[idx]:
            dist[idx] = 0.0
            label[idx] = lab
            heapq.heappush(pq, (0.0, idx, lab))

    for k in ("pelvis", "spine", "chest", "neck", "head", "hip_l", "hip_r", "knee_l", "knee_r"):
        _push(lm[k], 0)
    _push(lm["elbow_l"], 1)
    _push(lm["sh_l"] * 0.35 + lm["elbow_l"] * 0.65, 1)
    _push(lm["elbow_r"], 2)
    _push(lm["sh_r"] * 0.35 + lm["elbow_r"] * 0.65, 2)

    while pq:
        d, u, lab = heapq.heappop(pq)
        if d > dist[u]:
            continue
        for v_nb, w in adj[u]:
            nd = d + w
            if nd < dist[v_nb]:
                dist[v_nb] = nd
                label[v_nb] = lab
                heapq.heappush(pq, (nd, v_nb, lab))

    bm.free()
    return [label[c] for c in v_to_cid]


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

    # Extra-strong inner thigh/calf recess for full closed floor-length skirt/apron (Beatrice)
    # and full-length cassock (Father Bernard) to guarantee ZERO dark leg poke-through during Walk!
    if npc_name in ("npc_villager_woman", "npc_village_priest"):
        bH_r = lm["bH"]
        pel_x_r = lm["pelvis"].x
        pel_y_r = lm["pelvis"].y
        pel_z_r = lm["pelvis"].z
        hip_lx_r = lm["hip_l"].x
        hip_rx_r = lm["hip_r"].x
        z_lo_r = 0.105 * bH_r
        z_hi_r = pel_z_r - 0.035 * bH_r
        for obj in meshes:
            if not obj.data:
                continue
            mode_r, _ = classify_npc_mesh(npc_name, obj)
            nl_r = obj.name.lower()
            if mode_r != "SMOOTH":
                continue
            if any(k in nl_r for k in ("boot", "shoe", "sole")):
                continue
            changed = False
            for v in obj.data.vertices:
                p = v.co
                # Strictly exclude forward hands/fingers cradling basket (p.y < pel_y - 0.12*bH)!
                if z_lo_r <= p.z <= z_hi_r and abs(p.x - pel_x_r) < 0.17 * bH_r and p.y > pel_y_r - 0.12 * bH_r:
                    leg_cx = hip_lx_r if p.x >= pel_x_r else hip_rx_r
                    leg_cy = pel_y_r + 0.032
                    v.co.x = leg_cx + (p.x - leg_cx) * 0.36
                    v.co.y = leg_cy + (p.y - leg_cy) * 0.34
                    if v.co.y < pel_y_r - 0.015:
                        v.co.y = pel_y_r - 0.015
                    changed = True
            if changed:
                obj.data.update()

    # For Beatrice: maintain a clean clearance buffer between her dark-green skirt (VilWomSkirt)
    # and her crisp white front apron (VilWomApron) so the skirt NEVER pokes through during Walk!
    if npc_name == "npc_villager_woman":
        bH_w = lm["bH"]
        pel_x_w = lm["pelvis"].x
        pel_y_w = lm["pelvis"].y
        pel_z_w = lm["pelvis"].z
        for obj in meshes:
            if not obj.data:
                continue
            nl_w = obj.name.lower()
            if nl_w == "vilwomapron":
                for v in obj.data.vertices:
                    if v.co.z < pel_z_w:
                        t = min(1.0, (pel_z_w - v.co.z) / (0.10 * bH_w))
                        v.co.y -= 0.014 * t
                obj.data.update()
            elif nl_w in ("vilwomskirt", "vilwomskirt_hemtrim"):
                for v in obj.data.vertices:
                    if v.co.z < pel_z_w - 0.015 * bH_w and v.co.y < pel_y_w - 0.02 and abs(v.co.x - pel_x_w) < 0.16 * bH_w:
                        t = min(1.0, (pel_z_w - v.co.z) / (0.10 * bH_w))
                        v.co.y += 0.015 * t
                obj.data.update()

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

        # Geodesic arm/core partition for human body meshes so hands near hips/waist NEVER pull torso!
        geo_labels = _compute_geodesic_arm_labels(obj, lm) if (mode == "SMOOTH" and crc._is_human_body_mesh(obj.name)) else None
        is_sleeve_only = (npc_name == "npc_villager_woman" and obj.name.lower() in ("vilwomsleeves", "vilwomlinencuffs"))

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

            if is_sleeve_only:
                if p.x >= pel_x:
                    d_sh = crc._point_seg_dist(p, *bone_segs["Shoulder_L"])
                    d_fore = min(crc._point_seg_dist(p, *bone_segs["Forearm_L"]), crc._point_seg_dist(p, *bone_segs["Hand_L"]))
                    cands = ["UpperArm_L", "Forearm_L", "Hand_L"] if d_fore < d_sh else ["Chest", "Shoulder_L", "UpperArm_L", "Forearm_L"]
                else:
                    d_sh = crc._point_seg_dist(p, *bone_segs["Shoulder_R"])
                    d_fore = min(crc._point_seg_dist(p, *bone_segs["Forearm_R"]), crc._point_seg_dist(p, *bone_segs["Hand_R"]))
                    cands = ["UpperArm_R", "Forearm_R", "Hand_R"] if d_fore < d_sh else ["Chest", "Shoulder_R", "UpperArm_R", "Forearm_R"]
                sigma = 0.042 * bH
                raw = [(bn, math.exp(-((crc._point_seg_dist(p, *bone_segs[bn]) / sigma) ** 2.3))) for bn in cands]
                raw.sort(key=lambda x: x[1], reverse=True)
                top = raw[:4]
                tot = sum(w for _, w in top) or 1.0
                for bn, w in top:
                    if w / tot >= 0.02:
                        dvert[bn_to_idx[bn]] = w / tot
                continue

            # Exact topological arm/core weighting for HeroBody (ZERO hand-to-hip bleed!)
            if geo_labels is not None:
                glab = geo_labels[v.index]
                if glab == 1:
                    d_sh = crc._point_seg_dist(p, *bone_segs["Shoulder_L"])
                    d_fore = min(crc._point_seg_dist(p, *bone_segs["Forearm_L"]), crc._point_seg_dist(p, *bone_segs["Hand_L"]))
                    cands = ["UpperArm_L", "Forearm_L", "Hand_L"] if d_fore < d_sh else ["Chest", "Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif glab == 2:
                    d_sh = crc._point_seg_dist(p, *bone_segs["Shoulder_R"])
                    d_fore = min(crc._point_seg_dist(p, *bone_segs["Forearm_R"]), crc._point_seg_dist(p, *bone_segs["Hand_R"]))
                    cands = ["UpperArm_R", "Forearm_R", "Hand_R"] if d_fore < d_sh else ["Chest", "Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    if p.z < pel_z - 0.04 * bH:
                        is_left = p.x >= pel_x
                        sfx = "_L" if is_left else "_R"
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
                        cands = ["Neck", "Head"]
                    else:
                        cands = ["Pelvis", "Spine", "Chest", "Neck"]
                        if p.z < pel_z + 0.05 * bH:
                            cands.append("Thigh_L" if p.x >= pel_x else "Thigh_R")
                        elif (p - lm["sh_l"]).length < 0.10 * bH:
                            cands.append("Shoulder_L")
                        elif (p - lm["sh_r"]).length < 0.10 * bH:
                            cands.append("Shoulder_R")
                # Use crisper arm sigma for slender arms on Beatrice to prevent elbow LBS volume pinch!
                if npc_name == "npc_villager_woman" and glab in (1, 2):
                    sigma = 0.042 * bH
                    raw = [(bn, math.exp(-((crc._point_seg_dist(p, *bone_segs[bn]) / sigma) ** 2.3))) for bn in cands]
                    raw.sort(key=lambda x: x[1], reverse=True)
                    top = raw[:4]
                    tot = sum(w for _, w in top) or 1.0
                    for bn, w in top:
                        if w / tot >= 0.02:
                            dvert[bn_to_idx[bn]] = w / tot
                    continue
            # Organic clothing sleeves / cuffs / boots
            elif p.z < pel_z - 0.04 * bH:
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


def _bone_rest_dir(arm_obj, bone_name: str):
    """Return unit rest direction (head -> tail) of a bone in character space."""
    b = arm_obj.data.bones.get(bone_name)
    if b is None:
        return (0.0, -0.7, -0.7)
    d = b.tail_local - b.head_local
    if d.length < 1e-6:
        return (0.0, -0.7, -0.7)
    d.normalize()
    return (d.x, d.y, d.z)


def _build_npc_walk_frames(
    base_walk_pose: dict,
    bH: float,
    stride: float = 23.0,
    lean: float = 3.5,
    arm_l_sw: float = 13.0,
    arm_r_sw: float = 13.0,
    fore_l_bend: float = -8.0,
    fore_r_bend: float = -8.0,
    arm_l_extra=None,
    arm_r_extra=None,
):
    """Build a crisp 22-frame (0, 5, 11, 16, 22) grounded natural Town NPC Walk loop."""
    sc = bH / 1.6

    def _frame(phase, is_passing=False):
        # phase: +1 = Left fwd / Right back (f0); -1 = Right fwd / Left back (f11); 0 = passing
        if not is_passing:
            sgn = 1.0 if phase > 0 else -1.0
            d = {
                "_GROUND": 0.0,
                "Pelvis": (lean * 0.7, 2.0 * sgn, 5.8 * sgn),
                "Spine": (lean * 0.8, -1.6 * sgn, -4.2 * sgn),
                "Chest": (1.4, -1.0 * sgn, -5.8 * sgn),
                "Head": (-lean * 0.8, 0.0, 2.8 * sgn),
                "Cloak_Back": (14.0, -2.0 * sgn, -3.0 * sgn),
            }
            if phase > 0:
                d.update({
                    "Thigh_L": (-stride, 0, 0), "Shin_L": (8, 0, 0), "Foot_L": (-6, 0, 0),
                    "Thigh_R": (stride * 0.84, 0, 0), "Shin_R": (18, 0, 0), "Foot_R": (11, 0, 0),
                })
            else:
                d.update({
                    "Thigh_L": (stride * 0.84, 0, 0), "Shin_L": (18, 0, 0), "Foot_L": (11, 0, 0),
                    "Thigh_R": (-stride, 0, 0), "Shin_R": (8, 0, 0), "Foot_R": (-6, 0, 0),
                })
            d["UpperArm_L"] = (phase * arm_l_sw, 0.0, 0.0)
            d["Forearm_L"] = (fore_l_bend - (4.0 if phase < 0 else 0.0), 0.0, 0.0)
            d["UpperArm_R"] = (-phase * arm_r_sw, 0.0, 0.0)
            d["Forearm_R"] = (fore_r_bend - (4.0 if phase > 0 else 0.0), 0.0, 0.0)
        else:
            # Passing pose: phase == +1 means Left stance / Right passing (f5); -1 means Right stance / Left passing (f16)
            sgn = 1.0 if phase > 0 else -1.0
            d = {
                "_GROUND": 0.013 * sc,
                "Pelvis": (lean * 0.5, -1.1 * sgn, 0.0),
                "Spine": (lean * 0.6, 0.9 * sgn, 0.0),
                "Chest": (1.0, 0.5 * sgn, 0.0),
                "Head": (-lean * 0.6, 0.0, 0.0),
                "UpperArm_L": (0.0, 0.0, 0.0),
                "Forearm_L": (fore_l_bend - 2.0, 0.0, 0.0),
                "UpperArm_R": (0.0, 0.0, 0.0),
                "Forearm_R": (fore_r_bend - 2.0, 0.0, 0.0),
                "Cloak_Back": (19.0, 0.0, 0.0),
            }
            if phase > 0:
                d.update({
                    "Thigh_L": (-3, 0, 0), "Shin_L": (5, 0, 0), "Foot_L": (0, 0, 0),
                    "Thigh_R": (-13, 0, 0), "Shin_R": (38, 0, 0), "Foot_R": (-10, 0, 0),
                })
            else:
                d.update({
                    "Thigh_L": (-13, 0, 0), "Shin_L": (38, 0, 0), "Foot_L": (-10, 0, 0),
                    "Thigh_R": (-3, 0, 0), "Shin_R": (5, 0, 0), "Foot_R": (0, 0, 0),
                })

        if arm_l_extra:
            d = crc.compose_poses(d, arm_l_extra(phase, is_passing))
        if arm_r_extra:
            d = crc.compose_poses(d, arm_r_extra(phase, is_passing))
        return crc.compose_poses(base_walk_pose, d)

    f0 = _frame(+1, is_passing=False)
    f5 = _frame(+1, is_passing=True)
    f11 = _frame(-1, is_passing=False)
    f16 = _frame(-1, is_passing=True)
    return [(0, f0), (5, f5), (11, f11), (16, f16), (22, f0)]


def create_npc_animations(npc_name: str, arm_obj, style: str, bH: float, ground_meshes=None):
    """
    Concept-faithful (Plates 10, 11 & 12 1:1!) Town NPC animations using the upgraded
    `char_rig_core.create_dual_stance_biped_animations(..., is_npc=True)` engine with:
      - `("DIR", bone)` hierarchical target direction poses to break EVERY frozen sculpted arm!
      - `"_GROUND": 0.0` millimeter-exact foot grounding!
      - Custom living `Idle` fidgets, expressive 44-frame `Talk` gestures (peak at f12, beat B at f26),
        and tailored 22-frame `Walk` carry postures matching Plates 10–12!
    """
    hl_rest = _bone_rest_dir(arm_obj, "Hand_L")
    hr_rest = _bone_rest_dir(arm_obj, "Hand_R")
    print(f"  [{npc_name}] rest dirs Hand_L={tuple(round(v, 3) for v in hl_rest)} Hand_R={tuple(round(v, 3) for v in hr_rest)}")

    explore_base = {"_GROUND": 0.0}
    custom_fidget = None
    custom_talk = None
    custom_walk_frames = None
    walk_style = style

    # =========================================================================
    # 1. MASTER GUILHEM — BLACKSMITH (Plate 10 Col 1)
    # =========================================================================
    if npc_name == "npc_blacksmith":
        # Idle: Weight shifted onto hip, heavy forge hammer comfortably on right shoulder,
        # stiff outstretched LEFT arm dropped cleanly DOWN to rest naturally by left hip
        # with glowing blade pointing downward-forward beside his leg!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, -2.5, -4.0),
            "Spine": (1.0, 2.0, 3.0),
            "Chest": (-1.0, 1.0, 2.0),
            "Head": (0.0, -1.5, -2.0),
            "UpperArm_R": (4.0, 4.0, -4.0),
            "Forearm_R": (-4.0, 0.0, 4.0),
            "Shoulder_L": (0.0, 5.0, 0.0),
            ("DIR", "UpperArm_L"): (0.28, 0.08, -0.95),
            ("DIR", "Forearm_L"): (0.22, -0.32, -0.92),
            ("DIR", "Hand_L"): (-0.12, -0.34, -0.93),
        }
        custom_fidget = {
            "UpperArm_R": (-5.0, -2.0, 0.0),
            "Forearm_R": (-6.0, 0.0, 2.0),
            "Head": (4.0, -3.0, 10.0),
        }
        # Walk (Plate 10 Col 1 Row 2): Heavy grounded craftsman stride LOWERING hammer casually at right side!
        walk_base = {
            "_GROUND": 0.0,
            "Shoulder_R": (0.0, -8.0, 0.0),
            "Shoulder_L": (0.0, 5.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.26, 0.06, -0.96),
            ("DIR", "Forearm_R"): (-0.18, -0.30, -0.94),
            ("DIR", "Hand_R"): (-0.12, -0.84, -0.53),
            "Hand_R": (42.0, 0.0, 0.0),
            ("DIR", "UpperArm_L"): (0.26, 0.06, -0.96),
            ("DIR", "Forearm_L"): (0.20, -0.30, -0.93),
            ("DIR", "Hand_L"): (-0.10, -0.34, -0.93),
        }
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=24.0, lean=4.0, arm_l_sw=14.0, arm_r_sw=14.0,
            fore_l_bend=-6.0, fore_r_bend=-6.0,
        )
        # Talk (Plate 10 Col 1 Row 3): Warm friendly craft gesture extending open left arm while hammer rests on shoulder!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (4.0, 2.0, 6.0),
                "Chest": (3.0, -2.0, 8.0),
                "Head": (-2.0, 4.0, -8.0),
                "UpperArm_R": (-6.0, -2.0, 0.0),
                "Forearm_R": (-5.0, 0.0, 2.0),
                ("DIR", "UpperArm_L"): (0.56, -0.38, -0.73),
                ("DIR", "Forearm_L"): (0.64, -0.56, 0.52),
                ("DIR", "Hand_L"): (0.48, -0.78, 0.40),
            }),
            (26, {
                "Spine": (2.0, -2.0, -3.0),
                "Chest": (0.0, 2.0, -4.0),
                "Head": (8.0, -3.0, 5.0),
                "UpperArm_R": (2.0, 2.0, 0.0),
                ("DIR", "UpperArm_L"): (0.42, -0.34, -0.84),
                ("DIR", "Forearm_L"): (0.46, -0.72, 0.52),
                ("DIR", "Hand_L"): (0.34, -0.84, 0.42),
            }),
            (36, {
                "Spine": (3.0, 1.0, 3.0),
                "Chest": (2.0, 0.0, 4.0),
                "Head": (4.0, 2.0, -3.0),
                ("DIR", "UpperArm_L"): (0.48, -0.34, -0.81),
                ("DIR", "Forearm_L"): (0.54, -0.64, 0.55),
                ("DIR", "Hand_L"): (0.40, -0.82, 0.41),
            }),
            (44, {}),
        ]

    # =========================================================================
    # 2. MASTER ANSELME — APOTHECARY (Plate 10 Col 2)
    # =========================================================================
    elif npc_name == "npc_apothecary":
        # Idle: Scholarly relaxed upright posture — BOTH stiff outstretched arms pulled cleanly IN & DOWN:
        # brass mortar cradled comfortably near left waist, turquoise elixir flask hanging plumb upright low at right side!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, 2.0, 2.0),
            "Spine": (1.5, -1.5, -1.5),
            "Chest": (1.0, -1.0, 0.0),
            "Head": (2.0, 1.5, -2.0),
            "Shoulder_L": (0.0, 5.0, 0.0),
            "Shoulder_R": (0.0, -5.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.24, 0.08, -0.97),
            ("DIR", "Forearm_R"): (-0.18, -0.44, -0.88),
            ("DIR", "Hand_R"): hr_rest,
            "Hand_R": (-10.0, 0.0, 0.0),
            ("DIR", "UpperArm_L"): (0.20, 0.12, -0.97),
            ("DIR", "Forearm_L"): (-0.26, -0.88, -0.40),
            ("DIR", "Hand_L"): hl_rest,
        }
        custom_fidget = {
            "Head": (7.0, -3.0, -8.0),
            "Forearm_R": (-5.0, 0.0, 2.0),
        }
        # Walk (Plate 10 Col 2 Row 2): Unhurried scholarly stride with teal coat swaying!
        custom_walk_frames = _build_npc_walk_frames(
            explore_base, bH, stride=20.0, lean=3.0, arm_l_sw=4.0, arm_r_sw=10.0,
            fore_l_bend=-2.0, fore_r_bend=-4.0,
        )
        # Talk (Plate 10 Col 2 Row 3): Gently lifts glowing turquoise flask UPWARD in right hand to inspect & present!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (2.0, -2.0, -5.0),
                "Chest": (1.0, -2.0, -6.0),
                "Head": (-4.0, 4.0, -8.0),
                ("DIR", "UpperArm_R"): (-0.50, -0.50, -0.71),
                ("DIR", "Forearm_R"): (-0.24, -0.34, 0.91),
                ("DIR", "Hand_R"): hr_rest,
                "Hand_R": (8.0, 0.0, 0.0),
            }),
            (26, {
                "Spine": (3.0, 1.5, 4.0),
                "Chest": (2.0, 1.5, 5.0),
                "Head": (8.0, -3.0, 6.0),
                ("DIR", "UpperArm_R"): (-0.36, -0.44, -0.82),
                ("DIR", "Forearm_R"): (-0.16, -0.76, 0.63),
                ("DIR", "Hand_R"): hr_rest,
                "Hand_R": (8.0, 0.0, 0.0),
                ("DIR", "Forearm_L"): (-0.16, -0.94, -0.29),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (36, {
                "Spine": (2.0, -1.0, -3.0),
                "Chest": (1.0, -1.0, -3.0),
                "Head": (-2.0, 2.0, -4.0),
                ("DIR", "UpperArm_R"): (-0.44, -0.48, -0.76),
                ("DIR", "Forearm_R"): (-0.20, -0.50, 0.84),
                ("DIR", "Hand_R"): hr_rest,
                "Hand_R": (8.0, 0.0, 0.0),
            }),
            (44, {}),
        ]

    # =========================================================================
    # 3. VALFOIX CITY GUARD (Plate 10 Col 3)
    # =========================================================================
    elif npc_name == "npc_city_guard":
        # Idle: Upright relaxed gate watch — tall halberd planted firmly straight on cobblestones in right hand,
        # left hand resting comfortably on belt/sword pommel!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, 1.5, 2.0),
            "Spine": (-1.0, -1.0, -1.5),
            "Chest": (-1.5, -0.5, 0.0),
            "Head": (-1.0, 0.0, 2.0),
            ("DIR", "UpperArm_L"): (0.26, 0.10, -0.96),
            ("DIR", "Forearm_L"): (-0.30, -0.66, -0.69),
        }
        custom_fidget = {
            "Head": (-2.0, 1.5, 13.0),
            "Chest": (-1.0, 0.0, 3.0),
            "UpperArm_R": (0.0, 0.0, 0.0),
            "Forearm_R": (0.0, 0.0, 0.0),
        }
        # Walk (Plate 10 Col 3 Row 2): Steady town patrol march angling halberd cleanly BACK over right shoulder!
        walk_base = {
            "_GROUND": 0.0,
            ("DIR", "UpperArm_R"): (-0.38, -0.44, -0.81),
            ("DIR", "Forearm_R"): (-0.08, -0.48, 0.87),
            ("DIR", "Hand_R"): hr_rest,
            "Hand_R": (-52.0, -14.0, 6.0),
            ("DIR", "UpperArm_L"): (0.24, 0.04, -0.97),
            ("DIR", "Forearm_L"): (0.12, -0.28, -0.95),
        }
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=24.0, lean=3.5, arm_l_sw=15.0, arm_r_sw=3.0,
            fore_l_bend=-6.0, fore_r_bend=-2.0,
        )
        # Talk (Plate 10 Col 3 Row 3): Halberd planted straight in right hand while raising left palm openly in friendly hail!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (2.0, 1.5, 4.0),
                "Chest": (2.0, -1.5, 6.0),
                "Head": (-2.0, 3.0, -6.0),
                ("DIR", "UpperArm_L"): (0.64, -0.42, -0.64),
                ("DIR", "Forearm_L"): (0.42, -0.35, 0.84),
                ("DIR", "Hand_L"): (0.36, -0.30, 0.88),
            }),
            (26, {
                "Spine": (2.0, -1.0, -3.0),
                "Chest": (1.0, 1.0, -4.0),
                "Head": (7.0, -2.0, 5.0),
                ("DIR", "UpperArm_L"): (0.46, -0.38, -0.80),
                ("DIR", "Forearm_L"): (0.34, -0.78, 0.53),
                ("DIR", "Hand_L"): (0.30, -0.76, 0.58),
            }),
            (36, {
                "Spine": (2.0, 1.0, 2.0),
                "Chest": (1.0, -1.0, 3.0),
                "Head": (2.0, 2.0, -3.0),
                ("DIR", "UpperArm_L"): (0.54, -0.40, -0.74),
                ("DIR", "Forearm_L"): (0.38, -0.52, 0.76),
                ("DIR", "Hand_L"): (0.34, -0.48, 0.81),
            }),
            (44, {}),
        ]

    # =========================================================================
    # 4. INQUISITOR MATTHIEU (Plate 10 Col 4)
    # =========================================================================
    elif npc_name == "npc_inquisitor":
        # Idle: Tall austere commanding poise — right hand on vertical brass-and-sapphire scepter,
        # left hand holding wax-sealed parchment scroll relaxed at waist height!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, -1.5, -2.0),
            "Spine": (-1.5, 1.0, 1.5),
            "Chest": (-2.0, 0.5, 0.5),
            "Head": (-3.0, 0.0, 2.0),
            ("DIR", "UpperArm_L"): (0.24, 0.08, -0.97),
            ("DIR", "Forearm_L"): (-0.08, -0.74, -0.67),
            ("DIR", "Hand_L"): hl_rest,
        }
        custom_fidget = {
            "Head": (-4.0, 2.0, 11.0),
            "Chest": (-2.0, 0.0, 2.0),
            "UpperArm_R": (0.0, 0.0, 0.0),
            "Forearm_R": (0.0, 0.0, 0.0),
        }
        # Walk (Plate 10 Col 4 Row 2): Measured authoritative stride with dark fur-collared coat flowing!
        walk_base = crc.compose_poses(explore_base, {
            "UpperArm_R": (-9.0, -2.0, 0.0),
            "Forearm_R": (-8.0, 0.0, 0.0),
            ("DIR", "Hand_R"): hr_rest,
        })
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=21.0, lean=2.5, arm_l_sw=7.0, arm_r_sw=5.0,
            fore_l_bend=-4.0, fore_r_bend=-3.0,
        )
        # Talk (Plate 10 Col 4 Row 3): Authoritative decree gesture extending left hand holding parchment writ up sternly!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (2.0, 1.0, 5.0),
                "Chest": (2.0, -1.0, 7.0),
                "Head": (-3.0, -2.5, -6.0),
                ("DIR", "UpperArm_L"): (0.38, -0.66, -0.65),
                ("DIR", "Forearm_L"): (0.20, -0.74, 0.64),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (26, {
                "Spine": (3.0, -1.0, -2.0),
                "Chest": (1.0, 1.0, -3.0),
                "Head": (7.0, 2.0, 3.0),
                ("DIR", "UpperArm_L"): (0.32, -0.60, -0.73),
                ("DIR", "Forearm_L"): (0.14, -0.88, 0.45),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (36, {
                "Spine": (2.0, 0.5, 3.0),
                "Chest": (1.5, -0.5, 4.0),
                "Head": (1.0, -1.0, -3.0),
                ("DIR", "UpperArm_L"): (0.36, -0.64, -0.68),
                ("DIR", "Forearm_L"): (0.18, -0.78, 0.60),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (44, {}),
        ]

    # =========================================================================
    # 5. GASTON — TAVERN KEEPER (Plate 11 Col 1)
    # =========================================================================
    elif npc_name == "npc_tavern_keeper":
        # CRITICAL FIX: Drop foamy ale tankard cleanly DOWN from his face to waist/lower-chest height
        # clearly below his beard/chin (standing 100% plumb upright!), and tuck ledger/scrolls cleanly
        # outside his left hip/apron with ZERO clipping!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, -2.5, -3.0),
            "Spine": (1.0, 2.0, 2.0),
            "Chest": (-1.0, 1.0, 1.0),
            "Head": (-1.0, -2.0, 3.0),
            "Shoulder_L": (0.0, 4.0, 0.0),
            "Shoulder_R": (0.0, -4.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.28, 0.04, -0.96),
            ("DIR", "Forearm_R"): (-0.24, -0.88, -0.40),
            ("DIR", "Hand_R"): hr_rest,
            "Hand_R": (-22.0, -10.0, 0.0),
            ("DIR", "UpperArm_L"): (0.30, 0.06, -0.95),
            ("DIR", "Forearm_L"): (0.24, -0.44, -0.86),
            ("DIR", "Hand_L"): hl_rest,
        }
        custom_fidget = {
            "Head": (-3.0, 4.0, 10.0),
            "Chest": (-2.0, -2.0, 3.0),
            "Forearm_R": (-4.0, 0.0, -2.0),
        }
        # Walk (Plate 11 Col 1 Row 2): Brisk warm tavern host stride carrying upright tankard steady at waist!
        custom_walk_frames = _build_npc_walk_frames(
            explore_base, bH, stride=24.0, lean=3.5, arm_l_sw=12.0, arm_r_sw=5.0,
            fore_l_bend=-4.0, fore_r_bend=-3.0,
        )
        # Talk (Plate 11 Col 1 Row 3): Cheerful tavern host toast raising upright foamy tankard upward/outward
        # in right hand (CLEAR of face!) while gesturing openly with left hand!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (-2.0, -2.0, -4.0),
                "Chest": (-3.0, -2.0, -5.0),
                "Head": (-5.0, 5.0, -6.0),
                ("DIR", "UpperArm_R"): (-0.58, -0.48, -0.66),
                ("DIR", "Forearm_R"): (-0.36, -0.34, 0.87),
                ("DIR", "Hand_R"): hr_rest,
                "Hand_R": (16.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.56, -0.34, -0.75),
                ("DIR", "Forearm_L"): (0.58, -0.56, 0.59),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (26, {
                "Spine": (3.0, 2.0, 4.0),
                "Chest": (2.0, 2.0, 5.0),
                "Head": (8.0, -4.0, 6.0),
                ("DIR", "UpperArm_R"): (-0.42, -0.48, -0.77),
                ("DIR", "Forearm_R"): (-0.26, -0.76, 0.59),
                ("DIR", "Hand_R"): hr_rest,
                "Hand_R": (8.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.38, -0.30, -0.87),
                ("DIR", "Forearm_L"): (0.36, -0.68, -0.63),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (36, {
                "Spine": (-1.0, -1.0, -2.0),
                "Chest": (-1.5, -1.0, -3.0),
                "Head": (-2.0, 3.0, -3.0),
                ("DIR", "UpperArm_R"): (-0.50, -0.46, -0.73),
                ("DIR", "Forearm_R"): (-0.32, -0.46, 0.83),
                ("DIR", "Hand_R"): hr_rest,
                "Hand_R": (12.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.46, -0.32, -0.83),
                ("DIR", "Forearm_L"): (0.46, -0.64, 0.62),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (44, {}),
        ]

    # =========================================================================
    # 6. FATHER BERNARD — VILLAGE PRIEST (Plate 11 Col 2)
    # =========================================================================
    elif npc_name == "npc_village_priest":
        # CRITICAL FIX: Drop frozen midair right claw arm cleanly DOWN to serene natural rest at his right side
        # (palm softly turned inward toward thigh!), while left arm cradles prayer book comfortably at his waist!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, 1.0, 1.0),
            "Spine": (1.0, -0.8, -1.0),
            "Chest": (0.5, -0.5, 0.0),
            "Head": (2.0, 1.5, -2.0),
            "Shoulder_L": (0.0, 4.0, 0.0),
            "Shoulder_R": (0.0, -5.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.18, 0.06, -0.98),
            ("DIR", "Forearm_R"): (-0.08, -0.22, -0.97),
            ("DIR", "Hand_R"): (-0.06, -0.18, -0.98, 68.0),
            ("DIR", "UpperArm_L"): (0.20, 0.08, -0.98),
            ("DIR", "Forearm_L"): (-0.18, -0.84, -0.51),
            ("DIR", "Hand_L"): hl_rest,
        }
        custom_fidget = {
            "Head": (5.0, -2.0, 8.0),
            "Chest": (1.0, 0.0, 2.0),
        }
        # Walk (Plate 11 Col 2 Row 2): Dignified calm parish stride with cassock swaying cleanly (ZERO poke-through!)
        custom_walk_frames = _build_npc_walk_frames(
            explore_base, bH, stride=19.0, lean=2.5, arm_l_sw=3.5, arm_r_sw=10.0,
            fore_l_bend=-2.0, fore_r_bend=-4.0,
        )
        # Talk (Plate 11 Col 2 Row 3): Warm pastoral blessing raising right hand in gentle open-palm blessing
        # while holding prayer book out slightly in left hand!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (2.0, -1.0, -4.0),
                "Chest": (2.0, -2.0, -5.0),
                "Head": (3.0, 5.0, -5.0),
                ("DIR", "UpperArm_R"): (-0.54, -0.46, -0.70),
                ("DIR", "Forearm_R"): (-0.30, -0.40, 0.87),
                ("DIR", "Hand_R"): (-0.24, -0.34, 0.91),
                ("DIR", "UpperArm_L"): (0.26, -0.18, -0.95),
                ("DIR", "Forearm_L"): (-0.10, -0.94, -0.32),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (26, {
                "Spine": (3.0, 1.5, 3.0),
                "Chest": (2.0, 1.5, 4.0),
                "Head": (9.0, -3.0, 5.0),
                ("DIR", "UpperArm_R"): (-0.36, -0.34, -0.87),
                ("DIR", "Forearm_R"): (0.12, -0.76, 0.64),
                ("DIR", "Hand_R"): (0.14, -0.74, 0.66),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (36, {
                "Spine": (2.0, -0.5, -2.0),
                "Chest": (1.0, -1.0, -3.0),
                "Head": (4.0, 2.5, -3.0),
                ("DIR", "UpperArm_R"): (-0.46, -0.40, -0.79),
                ("DIR", "Forearm_R"): (-0.22, -0.52, 0.83),
                ("DIR", "Hand_R"): (-0.18, -0.46, 0.87),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (44, {}),
        ]

    # =========================================================================
    # 7. BERTRAN — MERCHANT PEDDLER (Plate 11 Col 3)
    # =========================================================================
    elif npc_name == "npc_merchant_peddler":
        # CRITICAL FIX: Drop horizontal left scale arm cleanly DOWN so brass scales hang casually low
        # clearly OUTSIDE his left hip/skirt (zero hip clipping!), while leaning comfortably on staff!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, -2.0, -2.5),
            "Spine": (1.5, 1.5, 2.0),
            "Chest": (1.0, 1.0, 1.0),
            "Head": (-1.0, -2.0, 3.0),
            ("DIR", "UpperArm_L"): (0.38, 0.04, -0.92),
            ("DIR", "Forearm_L"): (0.34, -0.34, -0.88),
            ("DIR", "Hand_L"): hl_rest,
        }
        custom_fidget = {
            "Head": (-2.0, 3.0, 12.0),
            "Chest": (1.0, -1.0, 3.0),
            "UpperArm_R": (0.0, 0.0, 0.0),
            "Forearm_R": (0.0, 0.0, 0.0),
        }
        # Walk (Plate 11 Col 3 Row 2): Sturdy road-traveler stride planting walking staff step-by-step!
        walk_base = crc.compose_poses(explore_base, {
            "UpperArm_R": (-10.0, -2.0, 0.0),
            "Forearm_R": (-8.0, 0.0, 0.0),
            ("DIR", "Hand_R"): hr_rest,
        })
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=23.0, lean=4.0, arm_l_sw=10.0, arm_r_sw=6.0,
            fore_l_bend=-4.0, fore_r_bend=-4.0,
        )
        # Talk (Plate 11 Col 3 Row 3): Animated merchant haggle lifting brass scales forward/outward in left hand!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (6.0, 2.0, 5.0),
                "Chest": (5.0, -1.5, 7.0),
                "Head": (-3.0, 4.0, -7.0),
                ("DIR", "UpperArm_L"): (0.58, -0.48, -0.66),
                ("DIR", "Forearm_L"): (0.44, -0.52, 0.73),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (26, {
                "Spine": (3.0, -1.5, -3.0),
                "Chest": (2.0, 1.5, -4.0),
                "Head": (8.0, -4.0, 6.0),
                ("DIR", "UpperArm_L"): (0.44, -0.46, -0.77),
                ("DIR", "Forearm_L"): (0.34, -0.80, 0.49),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (36, {
                "Spine": (4.0, 1.0, 3.0),
                "Chest": (3.0, -1.0, 4.0),
                "Head": (1.0, 2.5, -4.0),
                ("DIR", "UpperArm_L"): (0.52, -0.48, -0.71),
                ("DIR", "Forearm_L"): (0.40, -0.64, 0.66),
                ("DIR", "Hand_L"): hl_rest,
            }),
            (44, {}),
        ]

    # =========================================================================
    # 8. TROUBADOUR BARD (Plate 11 Col 4)
    # =========================================================================
    elif npc_name == "npc_bard_troubadour":
        # Idle: Loose jaunty minstrel posture with subtle hip shift, cradling wooden lute across chest
        # with gentle rhythmic down/up strumming motion over the rosette (ZERO chest/lute clipping!)!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (-2.0, 3.0, 5.0),
            "Spine": (-2.0, -2.5, -3.5),
            "Chest": (-1.5, -1.5, -2.0),
            "Head": (-2.0, 4.0, -4.0),
            "Thigh_L": (3.0, 2.0, 0.0),
            "Shin_L": (-5.0, 0.0, 0.0),
            "Thigh_R": (-2.0, -2.0, 0.0),
            "Shin_R": (2.0, 0.0, 0.0),
        }
        custom_fidget = {
            "Spine": (-1.5, -2.0, -3.0),
            "Chest": (-1.5, -2.0, -4.0),
            "Head": (3.0, 6.0, 8.0),
            "UpperArm_L": (-1.0, 0.5, 0.5),
            "Forearm_L": (-1.5, 0.0, 1.0),
            "UpperArm_R": (1.5, -1.0, 0.0),
            "Forearm_R": (6.0, -1.0, -2.0),
        }
        # Walk (Plate 11 Col 4 Row 2): Light-footed lilting minstrel stroll carrying lute effortlessly across chest!
        walk_base = {
            "_GROUND": 0.0,
            "Pelvis": (-1.0, 1.5, 2.0),
            "Spine": (-1.5, -1.0, -1.5),
            "Chest": (-1.0, -1.0, -1.0),
            "Head": (-1.5, 3.0, -2.0),
        }
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=23.0, lean=3.0, arm_l_sw=2.0, arm_r_sw=2.0,
            fore_l_bend=-1.0, fore_r_bend=2.0,
        )
        # Talk (Plate 11 Col 4 Row 3): Spirited ballad performance leaning expressively sideways/back
        # with crisp rhythmic down/up strumming RIGHT OVER the lute strings & nodding feathered beret!
        custom_talk = [
            (0, {}),
            (12, {
                "Pelvis": (-2.0, 4.5, 7.0),
                "Spine": (-5.0, -4.5, -6.0),
                "Chest": (-5.5, -3.5, -8.0),
                "Head": (-4.0, 9.0, -8.0),
                "UpperArm_L": (-1.5, 1.0, 1.0),
                "Forearm_L": (-2.5, 0.0, 2.0),
                "UpperArm_R": (2.5, -1.5, -1.0),
                "Forearm_R": (9.0, -2.0, -3.0),
                "Hand_R": (6.0, 0.0, -3.0),
            }),
            (26, {
                "Pelvis": (1.5, -4.5, -6.0),
                "Spine": (3.0, 4.5, 6.0),
                "Chest": (2.5, 3.5, 7.0),
                "Head": (7.0, -8.0, 8.0),
                "UpperArm_L": (1.0, -1.0, -1.0),
                "Forearm_L": (1.5, 0.0, -1.0),
                "UpperArm_R": (-2.0, 1.0, 1.0),
                "Forearm_R": (-3.5, 1.0, 2.0),
                "Hand_R": (-4.0, 0.0, 2.0),
            }),
            (36, {
                "Pelvis": (-1.5, 3.5, 5.0),
                "Spine": (-3.5, -3.0, -4.0),
                "Chest": (-3.5, -2.5, -5.0),
                "Head": (-2.0, 6.0, -5.0),
                "UpperArm_R": (2.0, -1.0, -1.0),
                "Forearm_R": (7.5, -1.5, -2.5),
            }),
            (44, {}),
        ]

    # =========================================================================
    # 9. PIERRE — SHEPHERD / VILLAGER MAN (Plate 12 Col 1)
    # =========================================================================
    elif npc_name == "npc_villager_man":
        # CRITICAL FIX: Pull awkwardly splayed left arm cleanly IN & DOWN so left hand rests casually
        # ON his left hip/waist with palm turned inward, while right hand rests on tall shepherd's crook!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (0.0, -2.0, -3.0),
            "Spine": (1.0, 1.5, 2.0),
            "Chest": (0.0, 1.0, 1.0),
            "Head": (-1.0, -2.0, 3.0),
            ("DIR", "UpperArm_L"): (0.40, 0.14, -0.91),
            ("DIR", "Forearm_L"): (-0.46, -0.24, -0.85),
            ("DIR", "Hand_L"): (-0.50, -0.24, -0.83, -75.0),
        }
        custom_fidget = {
            "Head": (-2.0, 3.0, 13.0),
            "Chest": (0.0, -1.0, 3.0),
            "UpperArm_R": (0.0, 0.0, 0.0),
            "Forearm_R": (0.0, 0.0, 0.0),
        }
        # Walk (Plate 12 Col 1 Row 2): Easy unhurried country walking stride planting wooden crook rhythmically
        # with relaxed left arm swinging naturally at left side (palm turned inward!)
        walk_base = {
            "_GROUND": 0.0,
            "UpperArm_R": (-12.0, -3.0, 0.0),
            "Forearm_R": (-10.0, 0.0, 0.0),
            ("DIR", "Hand_R"): hr_rest,
            "Hand_R": (-18.0, 0.0, 0.0),
            ("DIR", "UpperArm_L"): (0.20, 0.05, -0.98),
            ("DIR", "Forearm_L"): (0.10, -0.28, -0.95),
            ("DIR", "Hand_L"): (0.06, -0.26, -0.96, -70.0),
        }
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=23.0, lean=3.5, arm_l_sw=14.0, arm_r_sw=6.0,
            fore_l_bend=-6.0, fore_r_bend=-4.0,
        )
        # Talk (Plate 12 Col 1 Row 3): Warm valley-news conversation leaning comfortably on crook
        # while gesturing openly with left palm!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (4.0, 2.0, 5.0),
                "Chest": (3.0, -1.5, 7.0),
                "Head": (-2.0, 4.0, -7.0),
                ("DIR", "UpperArm_L"): (0.56, -0.42, -0.71),
                ("DIR", "Forearm_L"): (0.54, -0.58, 0.61),
                ("DIR", "Hand_L"): (0.50, -0.55, 0.67),
            }),
            (26, {
                "Spine": (2.0, -1.5, -3.0),
                "Chest": (1.0, 1.5, -4.0),
                "Head": (8.0, -3.0, 6.0),
                ("DIR", "UpperArm_L"): (0.42, -0.36, -0.83),
                ("DIR", "Forearm_L"): (0.36, -0.78, 0.51),
                ("DIR", "Hand_L"): (0.34, -0.76, 0.55),
            }),
            (36, {
                "Spine": (3.0, 1.0, 3.0),
                "Chest": (2.0, -1.0, 4.0),
                "Head": (2.0, 2.5, -4.0),
                ("DIR", "UpperArm_L"): (0.48, -0.38, -0.79),
                ("DIR", "Forearm_L"): (0.46, -0.68, 0.57),
                ("DIR", "Hand_L"): (0.42, -0.66, 0.62),
            }),
            (44, {}),
        ]

    # =========================================================================
    # 10. BEATRICE — VILLAGER WOMAN (Plate 12 Col 2)
    # =========================================================================
    elif npc_name == "npc_villager_woman":
        # CRITICAL FIX: Relax stiff forward lean into a comfortable graceful upright standing stance
        # holding woven apple-and-herb basket effortlessly at her waist/hip, calm friendly glances!
        explore_base = {
            "_GROUND": 0.0,
            "Pelvis": (-2.0, 2.0, 2.5),
            "Spine": (-3.5, -1.5, -2.0),
            "Chest": (-3.5, -1.0, -1.0),
            "Head": (3.0, 2.0, -2.0),
            "Shoulder_L": (0.0, -3.0, 0.0),
            "Shoulder_R": (0.0, 3.0, 0.0),
            "UpperArm_L": (3.0, 4.0, 0.0),
            "UpperArm_R": (3.0, -4.0, 0.0),
        }
        custom_fidget = {
            "Head": (1.0, 4.0, 11.0),
            "Chest": (-1.0, -1.0, 3.0),
            "UpperArm_L": (-1.0, 0.5, 0.0),
            "Forearm_L": (-1.0, 0.0, 0.0),
            "UpperArm_R": (-1.0, -0.5, 0.0),
            "Forearm_R": (-1.0, 0.0, 0.0),
        }
        # Walk (Plate 12 Col 2 Row 2): Graceful market stride with green skirt & white apron flowing smoothly
        # (ZERO thigh/leg poke-through!)
        walk_base = {
            "_GROUND": 0.0,
            "Pelvis": (-1.5, 1.0, 1.0),
            "Spine": (-3.0, -0.8, -1.0),
            "Chest": (-3.0, -0.5, -0.5),
            "Head": (2.5, 1.0, -1.0),
            "UpperArm_L": (2.0, 3.0, 0.0),
            "UpperArm_R": (2.0, -3.0, 0.0),
        }
        custom_walk_frames = _build_npc_walk_frames(
            walk_base, bH, stride=19.0, lean=2.0, arm_l_sw=2.0, arm_r_sw=2.0,
            fore_l_bend=-2.0, fore_r_bend=-2.0,
        )
        # Talk (Plate 12 Col 2 Row 3): Warm friendly greeting steadying basket with left hand
        # while opening right hand warmly outward/forward with full anatomical arm volume & nodding!
        custom_talk = [
            (0, {}),
            (12, {
                "Spine": (2.0, -2.0, -5.0),
                "Chest": (2.0, -2.0, -6.0),
                "Head": (1.0, 5.0, -6.0),
                ("DIR", "UpperArm_R"): (-0.42, -0.42, -0.80),
                ("DIR", "Forearm_R"): (-0.46, -0.80, 0.38),
                ("DIR", "Hand_R"): (-0.42, -0.82, 0.39),
                "UpperArm_L": (-1.0, 1.0, 0.0),
                "Forearm_L": (-1.0, 0.0, 0.0),
            }),
            (26, {
                "Spine": (3.0, 1.5, 4.0),
                "Chest": (2.0, 1.5, 5.0),
                "Head": (9.0, -3.0, 5.0),
                ("DIR", "UpperArm_R"): (-0.30, -0.34, -0.89),
                ("DIR", "Forearm_R"): (-0.18, -0.94, 0.28),
                ("DIR", "Hand_R"): (-0.15, -0.94, 0.30),
                "UpperArm_L": (1.0, -0.5, 0.0),
                "Forearm_L": (1.0, 0.0, 0.0),
            }),
            (36, {
                "Spine": (2.0, -1.0, -3.0),
                "Chest": (1.5, -1.0, -3.0),
                "Head": (3.0, 3.0, -3.0),
                ("DIR", "UpperArm_R"): (-0.36, -0.38, -0.85),
                ("DIR", "Forearm_R"): (-0.34, -0.88, 0.33),
                ("DIR", "Hand_R"): (-0.30, -0.89, 0.34),
            }),
            (44, {}),
        ]

    # CRITICAL: Disable NLA evaluation while authoring keyframes so earlier unmuted NLA tracks
    # NEVER overwrite frame 0 poses during `_measure_deformed_min_z` view_layer.update()!
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.use_nla = False

    # Build Idle, Walk, Talk via shared upgraded dual-stance engine
    crc.create_dual_stance_biped_animations(
        arm_obj,
        explore_base=explore_base,
        combat_base=explore_base,
        style=walk_style,
        is_npc=True,
        bH=bH,
        ground_meshes=ground_meshes,
        custom_fidget=custom_fidget,
        custom_talk=custom_talk,
    )

    # Apply tailored Concept-Art-1:1 Walk carry override cleanly (replaces NLA track + action)
    if custom_walk_frames is not None:
        crc.build_action(
            arm_obj,
            "Walk",
            custom_walk_frames,
            fps=24,
            ground_meshes=ground_meshes,
        )

    arm_obj.animation_data.use_nla = True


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
    create_npc_animations(npc_name, arm_obj, style, lm["bH"], ground_meshes=merged)

    crc.export_animated_glb(out_path, arm_obj, use_draco=True)

    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks]
    fsize = os.path.getsize(out_path)
    print(f"EXPORTED: {npc_name}.glb | size={fsize:,} bytes | removed_base={removed} | meshes={len(merged)} | clips={clips}")

    # Render studio-quality tiles + 6-frame QA contact sheet (EXACT compositor slot keys!)
    samples = [
        ("Idle", 16, "idle"),
        ("Idle", 48, "idle_b"),
        ("Walk", 0, "walk"),
        ("Walk", 11, "walk_b"),
        ("Talk", 12, "talk"),
        ("Talk", 26, "talk_b"),
    ]
    crc.render_pose_tiles_and_sheet(
        arm_obj,
        out_sheet_png=qa_png,
        tiles_dir=TILES_DIR,
        prefix=npc_name,
        samples=samples,
        title=npc_name,
        tile_res=(420, 480),
    )


def main():
    only = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else None
    for npc_name, style in NPCS:
        if only and npc_name not in only:
            continue
        process_npc(npc_name, style)


if __name__ == "__main__":
    main()
