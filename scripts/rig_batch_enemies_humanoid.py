"""
MONTAILLOU: THE SEVEN HEARTHS — Batch Rigging, Animation & QA Script
Role: 9 Humanoid Enemies (Brigands, Abbey Penitent, Coven Cultists, Crypt Ghoul, Skeletal Miner, Wicker Fiend)

Imports char_rig_core.py (read-only) and exports base-free, rigged, 8-clip animated GLBs
to D:\Montaillou\models\<name>.glb + 12-frame QA contact sheets.
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import char_rig_core as core

RAW_DIR = r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models"
OUT_DIR = r"D:\Montaillou\models"
QA_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\anim_qa"

ENEMY_SPECS = [
    ("enemy_brigand", "sword_right"),
    ("enemy_brigand_archer", "crossbow"),
    ("enemy_abbey_penitent", "sword_right"),
    ("enemy_coven_acolyte", "sword_right"),
    ("enemy_coven_witch", "staff"),
    ("enemy_coven_warlock", "staff"),
    ("enemy_crypt_ghoul", "ghoul_claw"),
    ("enemy_skeletal_miner", "pickaxe_2h"),
    ("enemy_wicker_fiend", "fiend_boss"),
]


def _mean_pts(pts, fallback=None):
    if not pts:
        return fallback.copy() if fallback is not None else Vector((0, 0, 0))
    return sum(pts, Vector((0, 0, 0))) / len(pts)


def strip_enemy_bases_and_ground(name: str, meshes):
    """Strip standard tabletop bases plus any character-specific scenic base rock (e.g., GhoulKarstLedge)."""
    extra_removed = 0
    if name == "enemy_crypt_ghoul":
        for o in list(meshes):
            if o.name.lower() == "ghoulkarstledge":
                bpy.data.objects.remove(o, do_unlink=True)
                meshes.remove(o)
                extra_removed += 1
    kept, H, rem = core.strip_tabletop_base_and_ground(meshes)
    return kept, H, rem + extra_removed


def measure_enemy_landmarks(name: str, meshes, H: float):
    """Accurate 3D landmark detection with tailored anatomical fitting for non-standard enemies."""
    by_name = {o.name: o for o in meshes}

    if name == "enemy_brigand_archer":
        lm = core.measure_biped_landmarks(meshes, H)
        bH = lm["bH"]
        # Fix chest Y pulled forward by crossbow-holding hands in front of chest
        pel = lm["pelvis"]
        nk = lm["neck"]
        ch = lm["chest"].copy()
        ch.y = pel.y * 0.45 + nk.y * 0.55
        lm["chest"] = ch
        lm["sh_l"] = Vector((ch.x + 0.125 * bH, ch.y, ch.z + 0.055 * bH))
        lm["sh_r"] = Vector((ch.x - 0.125 * bH, ch.y, ch.z + 0.055 * bH))
        # Fit hands & elbows accurately to the crossbow-holding HeroBody + Bracers
        hb = by_name.get("HeroBody")
        if hb:
            pts = [v.co.copy() for v in hb.data.vertices]
            fwd_l = [p for p in pts if p.y < -0.10 and 0.88 <= p.z <= 1.12 and p.x > -0.02]
            fwd_r = [p for p in pts if p.y < -0.10 and 0.88 <= p.z <= 1.12 and p.x <= -0.02]
            arm_r = [p for p in pts if p.x < -0.16 and 0.82 <= p.z <= 1.12]
            if fwd_l:
                lm["hand_l"] = _mean_pts(fwd_l)
            if fwd_r:
                lm["hand_r"] = _mean_pts(fwd_r)
            # Left elbow sits between shoulder_l and front-cradle hand_l
            lm["elbow_l"] = Vector((ch.x + 0.165 * bH, (lm["sh_l"].y + lm["hand_l"].y) * 0.5 + 0.03, ch.z - 0.03 * bH))
            if arm_r:
                lm["elbow_r"] = _mean_pts(sorted(arm_r, key=lambda p: p.x)[:35])
        return lm

    if name == "enemy_crypt_ghoul":
        torso = by_name["GhoulAnatomicalTorso"]
        cran = by_name["GhoulCranium"]
        arm_l = by_name["GhoulArm_L"]
        arm_r = by_name["GhoulArm_R"]
        hf_l = by_name["GhoulHand_L_Fingers"]
        hf_r = by_name["GhoulHand_R_Fingers"]
        leg_l = by_name["GhoulLeg_L"]
        leg_r = by_name["GhoulLeg_R"]
        ft_l_obj = by_name["GhoulFoot_L_Foot"]
        ft_r_obj = by_name["GhoulFoot_R_Foot"]

        t_pts = [v.co.copy() for v in torso.data.vertices]
        _, c_mx, c_ctr = core.obj_bbox(cran)
        bH = max(0.85, c_mx.z)

        pel = _mean_pts([p for p in t_pts if p.z < 0.56 * bH], Vector((0, 0.14, 0.48)))
        pel.x = 0.0
        sp = _mean_pts([p for p in t_pts if 0.56 * bH <= p.z < 0.72 * bH], Vector((0, 0.03, 0.62)))
        sp.x = 0.0
        ch = _mean_pts([p for p in t_pts if 0.72 * bH <= p.z < 0.88 * bH], Vector((0, -0.09, 0.75)))
        ch.x = 0.0
        nk = Vector((c_ctr.x * 0.5, (ch.y + c_ctr.y) * 0.5, (ch.z + c_ctr.z) * 0.5))
        hd = Vector((c_ctr.x, c_ctr.y + 0.02, c_ctr.z - 0.02))
        hd_top = Vector((c_ctr.x, c_ctr.y - 0.04, c_mx.z + 0.02))

        def ghoul_arm(arm_obj, hand_obj):
            apts = [v.co.copy() for v in arm_obj.data.vertices]
            hctr = core.obj_bbox(hand_obj)[2]
            sh = _mean_pts(sorted(apts, key=lambda p: abs(p.x) - p.z)[:35])
            el = _mean_pts(sorted(apts, key=lambda p: -abs(p.x))[:35])
            wr = _mean_pts(sorted(apts, key=lambda p: (p - hctr).length)[:25])
            return sh, el, wr

        sh_l, el_l, ha_l = ghoul_arm(arm_l, hf_l)
        sh_r, el_r, ha_r = ghoul_arm(arm_r, hf_r)

        def ghoul_leg(leg_obj, foot_obj):
            lpts = [v.co.copy() for v in leg_obj.data.vertices]
            fmn, _, fctr = core.obj_bbox(foot_obj)
            hip = _mean_pts(sorted(lpts, key=lambda p: -p.z)[:35])
            zmid = (min(p.z for p in lpts) + max(p.z for p in lpts)) * 0.5
            kn = _mean_pts(sorted([p for p in lpts if abs(p.z - zmid) < 0.12], key=lambda p: p.y)[:35])
            ft = Vector((fctr.x, fctr.y, fmn.z + 0.035))
            return hip, kn, ft

        hip_l, kn_l, ft_l = ghoul_leg(leg_l, ft_l_obj)
        hip_r, kn_r, ft_r = ghoul_leg(leg_r, ft_r_obj)

        return {
            "bH": bH,
            "root": Vector((0.0, pel.y, 0.0)),
            "pelvis": pel,
            "spine": sp,
            "chest": ch,
            "neck": nk,
            "head": hd,
            "head_top": hd_top,
            "hip_l": hip_l, "knee_l": kn_l, "foot_l": ft_l,
            "hip_r": hip_r, "knee_r": kn_r, "foot_r": ft_r,
            "sh_l": sh_l, "elbow_l": el_l, "hand_l": ha_l,
            "sh_r": sh_r, "elbow_r": el_r, "hand_r": ha_r,
            "cloak_tip": Vector((0.0, pel.y + 0.20, 0.20)),
            "has_cloak": False,
        }

    if name == "enemy_skeletal_miner":
        cran = by_name["SkelCranium"]
        rib = by_name["SkelRibcage"]
        pel_o = by_name["SkelPelvis"]
        limbs = by_name["SkelLimbs"]
        hands = by_name["SkelHands"]
        pat_l = by_name["SkelPatella_L"]
        pat_r = by_name["SkelPatella_R"]

        _, c_mx, c_ctr = core.obj_bbox(cran)
        _, _, r_ctr = core.obj_bbox(rib)
        _, _, p_ctr = core.obj_bbox(pel_o)
        _, _, pl_ctr = core.obj_bbox(pat_l)
        _, _, pr_ctr = core.obj_bbox(pat_r)
        bH = max(1.35, c_mx.z)

        pel = Vector((0.0, p_ctr.y, p_ctr.z))
        ch = Vector((0.0, r_ctr.y, r_ctr.z + 0.01))
        sp = (pel + ch) * 0.5
        nk = Vector((c_ctr.x * 0.5, (ch.y + c_ctr.y) * 0.5, r_ctr.z + 0.14))
        hd = Vector((c_ctr.x, c_ctr.y, c_ctr.z - 0.04))
        hd_top = Vector((c_ctr.x, c_ctr.y, c_mx.z + 0.02))

        lpts = [v.co.copy() for v in limbs.data.vertices]
        hpts = [v.co.copy() for v in hands.data.vertices]
        ha_l = _mean_pts([p for p in hpts if p.x >= 0.0], Vector((0.10, -0.27, 0.87)))
        ha_r = _mean_pts([p for p in hpts if p.x < 0.0], Vector((-0.19, -0.26, 1.07)))

        def skel_side(sgn, pat_ctr):
            up = [p for p in lpts if p.x * sgn > 0.08 and p.z > 0.78]
            lo = [p for p in lpts if p.x * sgn > 0.02 and p.z <= 0.78]
            sh = _mean_pts(sorted(up, key=lambda p: -p.z)[:25])
            el = _mean_pts(sorted(up, key=lambda p: -p.x * sgn)[:25])
            hip = _mean_pts(sorted(lo, key=lambda p: -p.z)[:25])
            ft = _mean_pts(sorted(lo, key=lambda p: p.z)[:25])
            ft.z = 0.04
            kn = Vector((pat_ctr.x, pat_ctr.y + 0.025, pat_ctr.z))
            return sh, el, hip, kn, ft

        sh_l, el_l, hip_l, kn_l, ft_l = skel_side(+1.0, pl_ctr)
        sh_r, el_r, hip_r, kn_r, ft_r = skel_side(-1.0, pr_ctr)

        return {
            "bH": bH,
            "root": Vector((0.0, pel.y, 0.0)),
            "pelvis": pel,
            "spine": sp,
            "chest": ch,
            "neck": nk,
            "head": hd,
            "head_top": hd_top,
            "hip_l": hip_l, "knee_l": kn_l, "foot_l": ft_l,
            "hip_r": hip_r, "knee_r": kn_r, "foot_r": ft_r,
            "sh_l": sh_l, "elbow_l": el_l, "hand_l": ha_l,
            "sh_r": sh_r, "elbow_r": el_r, "hand_r": ha_r,
            "cloak_tip": Vector((0.0, pel.y + 0.22, 0.30)),
            "has_cloak": False,
        }

    if name == "enemy_wicker_fiend":
        skull = by_name["FiendStagSkull"]
        neck_o = by_name["FiendNeck"]
        torso = by_name["FiendTorsoDark"]
        pel_o = by_name["FiendPelvisWicker"]
        arms = by_name["FiendArms"]
        claws = by_name["FiendClawFingers"]
        legs = by_name["FiendLegsDark"]

        _, s_mx, s_ctr = core.obj_bbox(skull)
        _, _, n_ctr = core.obj_bbox(neck_o)
        _, _, t_ctr = core.obj_bbox(torso)
        _, _, p_ctr = core.obj_bbox(pel_o)
        bH = max(1.80, s_mx.z)

        pel = Vector((0.0, p_ctr.y, p_ctr.z))
        ch = Vector((0.0, t_ctr.y - 0.01, t_ctr.z + 0.07))
        sp = (pel + ch) * 0.5
        nk = Vector((0.0, n_ctr.y, n_ctr.z - 0.02))
        hd = Vector((0.0, s_ctr.y + 0.08, s_ctr.z))
        hd_top = Vector((0.0, s_ctr.y + 0.02, s_mx.z + 0.06))

        apts_all = [v.co.copy() for v in arms.data.vertices]
        cpts_all = [v.co.copy() for v in claws.data.vertices]
        lpts_all = [v.co.copy() for v in legs.data.vertices]

        def fiend_side(sgn):
            apts = [p for p in apts_all if p.x * sgn > 0.15]
            cpts = [p for p in cpts_all if p.x * sgn > 0.0]
            lpts = [p for p in lpts_all if p.x * sgn > 0.05]
            sh = _mean_pts(sorted(apts, key=lambda p: abs(p.x) - p.z)[:30])
            el = _mean_pts(sorted(apts, key=lambda p: -abs(p.x))[:30])
            wr = _mean_pts(sorted(apts, key=lambda p: p.z)[:30])
            hip = _mean_pts(sorted(lpts, key=lambda p: -p.z)[:30])
            kn = _mean_pts([p for p in lpts if abs(p.z - 0.50) < 0.08], (hip + Vector((sgn * 0.27, 0.0, 0.05))) * 0.5)
            ft = _mean_pts(sorted(lpts, key=lambda p: p.z)[:30])
            ft.z = 0.05
            return sh, el, wr, hip, kn, ft

        sh_l, el_l, ha_l, hip_l, kn_l, ft_l = fiend_side(+1.0)
        sh_r, el_r, ha_r, hip_r, kn_r, ft_r = fiend_side(-1.0)

        return {
            "bH": bH,
            "root": Vector((0.0, pel.y, 0.0)),
            "pelvis": pel,
            "spine": sp,
            "chest": ch,
            "neck": nk,
            "head": hd,
            "head_top": hd_top,
            "hip_l": hip_l, "knee_l": kn_l, "foot_l": ft_l,
            "hip_r": hip_r, "knee_r": kn_r, "foot_r": ft_r,
            "sh_l": sh_l, "elbow_l": el_l, "hand_l": ha_l,
            "sh_r": sh_r, "elbow_r": el_r, "hand_r": ha_r,
            "cloak_tip": Vector((0.0, pel.y + 0.30, 0.40)),
            "has_cloak": True,
        }

    return core.measure_biped_landmarks(meshes, H)


def get_enemy_mesh_override(name: str, obj_name: str):
    """
    Returns explicit weighting directive for known multi-part weapons, helmets, embers,
    or custom creature limbs:
      - ("RIGID", bone_name)
      - ("MODE", mode_key) where mode_key in:
          "TORSO", "SKIRT", "CLOAK",
          "LEG_L", "LEG_R", "ARM_L", "ARM_R",
          "SPLIT_HAND", "SPLIT_ARM", "SPLIT_LEG", "SPLIT_SHOULDER", "SKEL_LIMBS", "SKEL_APRON"
      - None (fall back to char_rig_core rules)
    """
    nl = obj_name.lower()

    if name == "enemy_brigand":
        if nl.startswith("brigandaxe"):
            return ("RIGID", "Hand_R")
        if nl.startswith("brigandbuckler"):
            return ("RIGID", "Forearm_L")
        if nl == "brigandcrossbeltbuckle":
            return ("RIGID", "Chest")
        if nl == "brigandcrossbelt" or nl.startswith("brigandstud_"):
            return ("MODE", "TORSO")

    elif name == "enemy_brigand_archer":
        if nl.startswith("crossbow"):
            return ("RIGID", "Hand_R")
        if nl in ("brigandarcherchinstrap", "brigandarchersallethelm", "brigandarcherhelmband", "brigandarcherhelmrivets"):
            return ("RIGID", "Head")
        if nl in ("brigandarcherpushedhood", "brigandarchercloakclasp"):
            return ("RIGID", "Chest")
        if nl.startswith("brigandboltquiver") or nl.startswith("brigandquiver"):
            return ("RIGID", "Pelvis")
        if nl == "brigandarcherjerkinstuds":
            return ("MODE", "TORSO")

    elif name == "enemy_abbey_penitent":
        if nl.startswith("penitentcenser") or nl.startswith("penitentflail"):
            return ("RIGID", "Hand_R")
        if nl.startswith("penitentshield"):
            return ("RIGID", "Forearm_L")
        if nl in ("penitentbarbute", "penitentbarbutebrowtrim", "penitentmonasticcowl", "penitentgloweye_l", "penitentgloweye_r"):
            return ("RIGID", "Head")

    elif name == "enemy_coven_acolyte":
        if nl.startswith("acolytesickle"):
            return ("RIGID", "Hand_R")
        if nl.startswith("acolytecenser") or nl.startswith("acolytelantern"):
            return ("RIGID", "Hand_L")
        if nl in ("acolytebronzesigil", "acolytesigilcore"):
            return ("RIGID", "Chest")

    elif name == "enemy_coven_witch":
        if nl.startswith("witchstaff"):
            return ("RIGID", "Hand_L")
        if nl.startswith("witchhex"):
            return ("RIGID", "Hand_R")
        if nl.startswith("witchvial") or nl.startswith("witchathame"):
            return ("RIGID", "Pelvis")
        if nl.startswith("witchbonecharm") or nl.startswith("witchclasp") or nl == "witchneckcord":
            return ("RIGID", "Chest")
        if nl.startswith("witchcorsetlacing") or nl == "witchcowlscarf":
            return ("MODE", "TORSO")
        if nl.startswith("witchraggedstrip"):
            return ("MODE", "SKIRT")

    elif name == "enemy_coven_warlock":
        if nl.startswith("warlockstaff"):
            return ("RIGID", "Hand_R")
        if nl in ("warlockcastingemberheart", "warlockcastingsigilflame"):
            return ("RIGID", "Hand_L")
        if nl in (
            "warlockritualantlers", "warlockantlerironbands", "warlockironcrown",
            "warlockcrownembergem", "warlocksilvermask", "warlockheadcoif",
        ) or nl.startswith("warlockmask"):
            return ("RIGID", "Head")
        if nl in ("warlockchestmedallion", "warlockmedallionember"):
            return ("RIGID", "Chest")

    elif name == "enemy_crypt_ghoul":
        if nl in (
            "ghoulcranium", "ghoulambereye_l", "ghoulambereye_r", "ghoulears",
            "ghoulfangs", "ghoulmouthvoid", "ghoulnosehollow", "ghoulsnarljaw",
            "ghoulsocket_l", "ghoulsocket_r",
        ):
            return ("RIGID", "Head")
        if nl in ("ghoulhand_l_fingers", "ghoulhand_l_claws"):
            return ("RIGID", "Hand_L")
        if nl in ("ghoulhand_r_fingers", "ghoulhand_r_claws"):
            return ("RIGID", "Hand_R")
        if nl == "ghoulforearmrag":
            return ("RIGID", "Forearm_R")
        if nl in ("ghoulfoot_l_foot", "ghoulfoot_l_toes"):
            return ("RIGID", "Foot_L")
        if nl in ("ghoulfoot_r_foot", "ghoulfoot_r_toes"):
            return ("RIGID", "Foot_R")
        if nl == "ghoulwaistrope":
            return ("RIGID", "Pelvis")
        if nl == "ghoulleg_l":
            return ("MODE", "LEG_L")
        if nl == "ghoulleg_r":
            return ("MODE", "LEG_R")
        if nl == "ghoularm_l":
            return ("MODE", "ARM_L")
        if nl == "ghoularm_r":
            return ("MODE", "ARM_R")
        if nl in ("ghoulanatomicaltorso", "ghoulspinecrestknobs"):
            return ("MODE", "TORSO")
        if nl.startswith("ghoulloincloth"):
            return ("MODE", "SKIRT")

    elif name == "enemy_skeletal_miner":
        if nl in (
            "skelcranium", "skeleyeglow_l", "skeleyeglow_r", "skeleyehollow_l",
            "skeleyehollow_r", "skelmandible", "skelmaxillacheeks", "skelnasalcavity", "skelteeth",
        ):
            return ("RIGID", "Head")
        if nl.startswith("skelpick"):
            return ("RIGID", "Hand_R")
        if nl in ("skelribcage", "skelribshadowcore", "skelshoulderbuckle"):
            return ("RIGID", "Chest")
        if nl in ("skelpelvis", "skelminerbelt", "skelminerbeltbuckle", "skelminerpouch", "skelminerropecoil"):
            return ("RIGID", "Pelvis")
        if nl == "skelpatella_l":
            return ("RIGID", "Shin_L")
        if nl == "skelpatella_r":
            return ("RIGID", "Shin_R")
        if nl == "skelhands":
            return ("MODE", "SPLIT_HAND")
        if nl in ("skelspine", "skelminershoulderstrap"):
            return ("MODE", "TORSO")
        if nl == "skelminerapron":
            return ("MODE", "SKEL_APRON")
        if nl == "skellimbs":
            return ("MODE", "SKEL_LIMBS")

    elif name == "enemy_wicker_fiend":
        if nl in (
            "fiendstagskull", "fiendstagskulldark", "fiendskullsuturecrack",
            "fiendeyeember_l", "fiendeyeember_r", "fiendeyesocket_l", "fiendeyesocket_r",
            "fiendmouthhollow", "fiendnasalcavity",
            "fiendantlers", "fiendantlertwine", "fiendantlerfetishes",
        ):
            return ("RIGID", "Head")
        if nl.startswith("fiendember"):
            return ("RIGID", "Chest")
        if nl in ("fiendpelvismedallion", "fiendpelvissigilhorns"):
            return ("RIGID", "Pelvis")
        if nl in ("fiendclawfingers", "fiendclawtips"):
            return ("MODE", "SPLIT_HAND")
        if nl == "fiendarms":
            return ("MODE", "SPLIT_ARM")
        if nl in ("fiendlegsdark", "fiendlegsmid"):
            return ("MODE", "SPLIT_LEG")
        if nl in ("fiendtorsodark", "fiendtorsomid", "fiendneck", "fiendpelviswicker"):
            return ("MODE", "TORSO")
        if nl == "fiendshoulderbrambles":
            return ("MODE", "SPLIT_SHOULDER")
        if nl in ("fiendloinstrands", "fiendburialshrouds"):
            return ("MODE", "SKIRT")

    return None


def _write_smooth_weights(dvert, bn_to_idx, p: Vector, cands: list, bone_segs: dict, sigma: float):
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


def _write_skirt_weights(dvert, bn_to_idx, p: Vector, pel_x: float, pel_z: float, knee_z: float, bH: float):
    for bn, w in core.compute_skirt_weights(p, pel_x, pel_z, knee_z, bH):
        dvert[bn_to_idx[bn]] = w


def assign_enemy_weights(name: str, meshes, arm_obj, lm: dict):
    """
    Runs core.assign_biped_weights first (handling HeroBody decimation + standard biped skinning),
    then applies 100% exact overrides for multi-part weapons, helmets, embers, and creature limbs!
    """
    core.assign_biped_weights(meshes, arm_obj, lm)

    bone_segs = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones}
    all_bone_names = [b.name for b in arm_obj.data.bones if b.name != "Root"]
    bn_to_idx = {bn: i for i, bn in enumerate(all_bone_names)}

    bH = lm["bH"]
    pel_x = lm["pelvis"].x
    pel_z = lm["pelvis"].z
    kn_l_z = lm["knee_l"].z
    kn_r_z = lm["knee_r"].z
    ank_l_z = lm["foot_l"].z + 0.045 * bH
    ank_r_z = lm["foot_r"].z + 0.045 * bH
    sigma = 0.068 * bH

    for obj in meshes:
        if not obj.data or len(obj.data.vertices) == 0:
            continue
        ov = get_enemy_mesh_override(name, obj.name)
        if ov is None:
            continue

        kind, target = ov
        # Ensure vertex group order matches all_bone_names
        obj.vertex_groups.clear()
        vgs = {bn: obj.vertex_groups.new(name=bn) for bn in all_bone_names}

        if kind == "RIGID":
            idxs = list(range(len(obj.data.vertices)))
            if idxs and target in vgs:
                vgs[target].add(idxs, 1.0, "REPLACE")
            continue

        # Custom BMesh regional weighting
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        dlay = bm.verts.layers.deform.verify()

        for v in bm.verts:
            p = v.co
            dvert = v[dlay]
            dvert.clear()

            if target == "TORSO":
                _write_smooth_weights(dvert, bn_to_idx, p, ["Pelvis", "Spine", "Chest", "Neck"], bone_segs, sigma)
            elif target == "SKIRT":
                _write_skirt_weights(dvert, bn_to_idx, p, pel_x, pel_z, (kn_l_z + kn_r_z) * 0.5, bH)
            elif target == "SPLIT_HAND":
                dvert[bn_to_idx["Hand_L" if p.x >= pel_x else "Hand_R"]] = 1.0
            elif target == "SPLIT_SHOULDER":
                sfx = "_L" if p.x >= pel_x else "_R"
                _write_smooth_weights(dvert, bn_to_idx, p, ["Chest", "Shoulder" + sfx, "UpperArm" + sfx], bone_segs, sigma * 1.3)
            elif target == "ARM_L":
                _write_smooth_weights(dvert, bn_to_idx, p, ["Chest", "Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"], bone_segs, sigma)
            elif target == "ARM_R":
                _write_smooth_weights(dvert, bn_to_idx, p, ["Chest", "Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"], bone_segs, sigma)
            elif target == "SPLIT_ARM":
                sfx = "_L" if p.x >= pel_x else "_R"
                _write_smooth_weights(dvert, bn_to_idx, p, ["Chest", "Shoulder" + sfx, "UpperArm" + sfx, "Forearm" + sfx, "Hand" + sfx], bone_segs, sigma * 1.15)
            elif target in ("LEG_L", "LEG_R", "SPLIT_LEG"):
                if target == "LEG_L":
                    is_l = True
                elif target == "LEG_R":
                    is_l = False
                else:
                    is_l = p.x >= pel_x
                sfx = "_L" if is_l else "_R"
                kz = kn_l_z if is_l else kn_r_z
                az = ank_l_z if is_l else ank_r_z
                if p.z <= az:
                    dvert[bn_to_idx["Foot" + sfx]] = 1.0
                elif p.z < az + 0.055 * bH:
                    t_s = (p.z - az) / (0.055 * bH)
                    dvert[bn_to_idx["Foot" + sfx]] = 1.0 - t_s
                    dvert[bn_to_idx["Shin" + sfx]] = t_s
                elif p.z < kz - 0.045 * bH:
                    dvert[bn_to_idx["Shin" + sfx]] = 1.0
                elif p.z < kz + 0.045 * bH:
                    t_k = (p.z - (kz - 0.045 * bH)) / (0.090 * bH)
                    dvert[bn_to_idx["Shin" + sfx]] = 1.0 - t_k
                    dvert[bn_to_idx["Thigh" + sfx]] = t_k
                else:
                    _write_smooth_weights(dvert, bn_to_idx, p, ["Pelvis", "Thigh" + sfx], bone_segs, sigma)
            elif target == "SKEL_APRON":
                if p.z >= pel_z:
                    _write_smooth_weights(dvert, bn_to_idx, p, ["Pelvis", "Spine", "Chest"], bone_segs, sigma)
                else:
                    _write_skirt_weights(dvert, bn_to_idx, p, pel_x, pel_z, (kn_l_z + kn_r_z) * 0.5, bH)
            elif target == "SKEL_LIMBS":
                is_l = p.x >= pel_x
                sfx = "_L" if is_l else "_R"
                if p.z > 0.78:
                    _write_smooth_weights(dvert, bn_to_idx, p, ["Shoulder" + sfx, "UpperArm" + sfx, "Forearm" + sfx, "Hand" + sfx], bone_segs, sigma * 0.9)
                else:
                    kz = kn_l_z if is_l else kn_r_z
                    az = 0.085 * bH
                    if p.z <= az:
                        dvert[bn_to_idx["Foot" + sfx]] = 1.0
                    elif p.z < az + 0.055 * bH:
                        t_s = (p.z - az) / (0.055 * bH)
                        dvert[bn_to_idx["Foot" + sfx]] = 1.0 - t_s
                        dvert[bn_to_idx["Shin" + sfx]] = t_s
                    elif p.z < kz - 0.045 * bH:
                        dvert[bn_to_idx["Shin" + sfx]] = 1.0
                    elif p.z < kz + 0.045 * bH:
                        t_k = (p.z - (kz - 0.045 * bH)) / (0.090 * bH)
                        dvert[bn_to_idx["Shin" + sfx]] = 1.0 - t_k
                        dvert[bn_to_idx["Thigh" + sfx]] = t_k
                    else:
                        _write_smooth_weights(dvert, bn_to_idx, p, ["Pelvis", "Thigh" + sfx], bone_segs, sigma)

        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()


def _replace_action(arm_obj, action_name: str, frame_poses: list):
    """Replace an existing Action & its NLA track cleanly."""
    if arm_obj.animation_data:
        for tr in list(arm_obj.animation_data.nla_tracks):
            if tr.name == action_name:
                arm_obj.animation_data.nla_tracks.remove(tr)
    old_act = bpy.data.actions.get(action_name)
    if old_act:
        bpy.data.actions.remove(old_act)
    return core.build_action(arm_obj, action_name, frame_poses)


def create_enemy_animations(arm_obj, style: str, lm: dict):
    """Build all 8 AnimationClips (Idle, Walk, Attack, Cast, UseItem, Throw, Hit, Death) with custom styles."""
    bH = lm["bH"]
    sc = bH / 1.6

    # Map custom styles to closest base style for Idle/Walk/Cast/UseItem/Throw/Hit/Death
    base_style_map = {
        "crossbow": "bow",
        "ghoul_claw": "stealth",
        "pickaxe_2h": "sword_right",
        "fiend_boss": "sword_right",
    }
    base_style = base_style_map.get(style, style)
    core.create_biped_animations(arm_obj, style=base_style, is_npc=False, bH=bH)

    # Custom overrides for special enemy combat styles!
    if style == "crossbow":
        # Crossbow held across chest in BOTH hands (bound rigidly to Hand_R):
        # Keep Walk arm swing subtle so crossbow stays level & cradled by left hand!
        _replace_action(arm_obj, "Walk", [
            (0, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.020 * sc),
                "Pelvis": (3.0, 2.0, 5.0),
                "Spine": (4.0, -1.5, -4.0),
                "Chest": (2.0, -1.0, -5.0),
                "Head": (-4.0, 0.0, 3.0),
                "Thigh_L": (-24, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-8, 0, 0),
                "Thigh_R": (22, 0, 0), "Shin_R": (22, 0, 0), "Foot_R": (14, 0, 0),
                "UpperArm_L": (4, 0, 2), "Forearm_L": (-4, 0, 0),
                "UpperArm_R": (4, 0, 2), "Forearm_R": (-4, 0, 0),
                "Cloak_Back": (16, -2, -4),
            }),
            (5, {
                ("LOC", "Pelvis"): (0.012 * sc, 0.0, 0.020 * sc),
                "Pelvis": (2.0, -1.0, 0.0),
                "Spine": (3.5, 1.0, 0.0),
                "Chest": (1.5, 0.5, 0.0),
                "Head": (-3.5, 0.0, 0.0),
                "Thigh_L": (-4, 0, 0), "Shin_L": (6, 0, 0), "Foot_L": (0, 0, 0),
                "Thigh_R": (-14, 0, 0), "Shin_R": (44, 0, 0), "Foot_R": (-12, 0, 0),
                "UpperArm_L": (-2, 0, 0), "UpperArm_R": (-2, 0, 0),
                "Cloak_Back": (22, 0, 0),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.020 * sc),
                "Pelvis": (3.0, -2.0, -5.0),
                "Spine": (4.0, 1.5, 4.0),
                "Chest": (2.0, 1.0, 5.0),
                "Head": (-4.0, 0.0, -3.0),
                "Thigh_L": (22, 0, 0), "Shin_L": (22, 0, 0), "Foot_L": (14, 0, 0),
                "Thigh_R": (-24, 0, 0), "Shin_R": (10, 0, 0), "Foot_R": (-8, 0, 0),
                "UpperArm_L": (4, 0, -2), "Forearm_L": (-4, 0, 0),
                "UpperArm_R": (4, 0, -2), "Forearm_R": (-4, 0, 0),
                "Cloak_Back": (16, 2, 4),
            }),
            (15, {
                ("LOC", "Pelvis"): (-0.012 * sc, 0.0, 0.020 * sc),
                "Pelvis": (2.0, 1.0, 0.0),
                "Spine": (3.5, -1.0, 0.0),
                "Chest": (1.5, -0.5, 0.0),
                "Head": (-3.5, 0.0, 0.0),
                "Thigh_L": (-14, 0, 0), "Shin_L": (44, 0, 0), "Foot_L": (-12, 0, 0),
                "Thigh_R": (-4, 0, 0), "Shin_R": (6, 0, 0), "Foot_R": (0, 0, 0),
                "UpperArm_L": (-2, 0, 0), "UpperArm_R": (-2, 0, 0),
                "Cloak_Back": (22, 0, 0),
            }),
            (20, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.020 * sc),
                "Pelvis": (3.0, 2.0, 5.0),
                "Spine": (4.0, -1.5, -4.0),
                "Chest": (2.0, -1.0, -5.0),
                "Head": (-4.0, 0.0, 3.0),
                "Thigh_L": (-24, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-8, 0, 0),
                "Thigh_R": (22, 0, 0), "Shin_R": (22, 0, 0), "Foot_R": (14, 0, 0),
                "UpperArm_L": (4, 0, 2), "Forearm_L": (-4, 0, 0),
                "UpperArm_R": (4, 0, 2), "Forearm_R": (-4, 0, 0),
                "Cloak_Back": (16, -2, -4),
            }),
        ])
        # Crossbow Aim -> Brace -> Sharp Bolt Fire Recoil -> Recover!
        _replace_action(arm_obj, "Attack", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.03 * sc, -0.035 * sc),
                "Pelvis": (6, 0, -6),
                "Spine": (4, 0, -6),
                "Chest": (2, 0, -6),
                "Head": (-6, 3, 10),
                "Thigh_L": (-10, 0, 0), "Shin_L": (16, 0, 0),
                "Thigh_R": (8, 0, 0), "Shin_R": (14, 0, 0),
                "UpperArm_L": (-14, 0, 4), "Forearm_L": (-6, 0, 0),
                "UpperArm_R": (-14, 0, 4), "Forearm_R": (-6, 0, 0),
                "Cloak_Back": (12, 0, -6),
            }),
            (9, {
                ("LOC", "Pelvis"): (0.0, 0.08 * sc, -0.02 * sc),
                "Pelvis": (-4, 0, -4),
                "Spine": (-10, 0, -4),
                "Chest": (-12, 0, -4),
                "Head": (8, 0, 6),
                "UpperArm_L": (-26, 4, 2), "Forearm_L": (-10, 0, 0),
                "UpperArm_R": (-28, -4, 2), "Forearm_R": (-12, 0, 0),
                "Cloak_Back": (24, 0, 6),
            }),
            (13, {
                ("LOC", "Pelvis"): (0.0, 0.02 * sc, -0.01 * sc),
                "Spine": (4, 0, 0), "Chest": (4, 0, 0),
                "UpperArm_L": (-6, 0, 0), "UpperArm_R": (-6, 0, 0),
                "Cloak_Back": (14, 0, 0),
            }),
            (18, {}),
        ])

        # Crossbow Cast / UseItem / Throw: keep crossbow braced naturally across body (never wild 1-hand overhead!)
        _replace_action(arm_obj, "Cast", [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.0, 0.025 * sc),
                "Spine": (-8, 0, 0), "Chest": (-10, 0, 0), "Head": (-10, 0, 0),
                "UpperArm_L": (-18, 6, 4), "Forearm_L": (-10, 0, 6),
                "UpperArm_R": (-18, -6, -4), "Forearm_R": (-10, 0, -6),
                "Cloak_Back": (20, 0, 0),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, -0.03 * sc, 0.03 * sc),
                "Spine": (-4, 0, 0), "Chest": (-5, 0, 0),
                "UpperArm_L": (-24, 8, 6), "UpperArm_R": (-24, -8, -6),
                "Cloak_Back": (28, 0, 0),
            }),
            (19, {}),
        ])
        _replace_action(arm_obj, "Throw", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, -0.03 * sc),
                "Pelvis": (4, 0, -14), "Spine": (-6, -4, -12), "Chest": (-8, -4, -14),
                "UpperArm_L": (-36, 18, -14), "Forearm_L": (-20, 0, -10),
                "UpperArm_R": (-8, -6, 6), "Forearm_R": (-4, 0, 4),
            }),
            (9, {
                ("LOC", "Pelvis"): (0.0, -0.10 * sc, -0.02 * sc),
                "Pelvis": (8, 0, 14), "Spine": (10, 4, 12), "Chest": (12, 4, 14),
                "UpperArm_L": (-10, -14, 34), "Forearm_L": (14, 0, 16),
                "UpperArm_R": (6, 4, -6), "Forearm_R": (4, 0, -4),
            }),
            (16, {}),
        ])
        _replace_action(arm_obj, "UseItem", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.02 * sc),
                "Spine": (5, 2, 4), "Chest": (4, 2, 4), "Head": (8, 2, 6),
                "UpperArm_L": (-22, -10, 18), "Forearm_L": (-24, 0, 20),
                "UpperArm_R": (6, -6, -4),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, 0.01 * sc, 0.015 * sc),
                "Spine": (-6, -2, -4), "Chest": (-8, -2, -4), "Head": (-14, -2, 4),
                "UpperArm_L": (-34, -14, 24), "Forearm_L": (-32, 0, 26),
                "UpperArm_R": (8, -8, -6),
            }),
            (21, {}),
        ])

    elif style == "pickaxe_2h":
        # Skeletal Miner: heavy two-handed overhead/diagonal Pickaxe Chop (both arms track together!)
        _replace_action(arm_obj, "Attack", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, -0.03 * sc),
                "Pelvis": (-4, 0, 14),
                "Spine": (-14, 3, 12),
                "Chest": (-16, 4, 14),
                "Head": (10, 0, -18),
                "Thigh_L": (-10, 0, 0), "Shin_L": (14, 0, 0),
                "Thigh_R": (10, 0, 0), "Shin_R": (12, 0, 0),
                "UpperArm_R": (-68, -12, 16), "Forearm_R": (-16, 0, 6),
                "UpperArm_L": (-62, 10, 14), "Forearm_L": (-14, 0, 6),
            }),
            (9, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, -0.06 * sc),
                "Pelvis": (14, 0, -18),
                "Spine": (18, -4, -16),
                "Chest": (20, -4, -18),
                "Head": (-14, 0, 20),
                "Thigh_L": (-20, 0, 0), "Shin_L": (26, 0, 0),
                "Thigh_R": (18, 0, 0), "Shin_R": (14, 0, 0),
                "UpperArm_R": (24, 10, -24), "Forearm_R": (12, 0, -12),
                "UpperArm_L": (20, -8, -22), "Forearm_L": (10, 0, -10),
            }),
            (13, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, -0.03 * sc),
                "Spine": (10, -2, -8), "Chest": (10, -2, -8),
                "UpperArm_R": (14, 4, -10), "UpperArm_L": (12, -4, -10),
            }),
            (18, {}),
        ])
        # Keep Walk arm swing synced so both hands stay close to the 2H pickaxe!
        _replace_action(arm_obj, "Walk", [
            (0, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.018 * sc),
                "Pelvis": (3.0, 2.5, 6.0),
                "Spine": (4.0, -2.0, -4.0),
                "Chest": (2.0, -1.5, -5.0),
                "Head": (-4.0, 0.0, 3.0),
                "Thigh_L": (-24, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-8, 0, 0),
                "Thigh_R": (22, 0, 0), "Shin_R": (22, 0, 0), "Foot_R": (14, 0, 0),
                "UpperArm_L": (6, 0, -4), "UpperArm_R": (6, 0, -4),
            }),
            (5, {
                ("LOC", "Pelvis"): (0.012 * sc, 0.0, 0.020 * sc),
                "Pelvis": (2.5, -1.0, 0.0), "Spine": (3.5, 1.0, 0.0),
                "Thigh_L": (-4, 0, 0), "Shin_L": (6, 0, 0),
                "Thigh_R": (-14, 0, 0), "Shin_R": (44, 0, 0), "Foot_R": (-12, 0, 0),
                "UpperArm_L": (-4, 0, 0), "UpperArm_R": (-4, 0, 0),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.018 * sc),
                "Pelvis": (3.0, -2.5, -6.0),
                "Spine": (4.0, 2.0, 4.0),
                "Chest": (2.0, 1.5, 5.0),
                "Head": (-4.0, 0.0, -3.0),
                "Thigh_L": (22, 0, 0), "Shin_L": (22, 0, 0), "Foot_L": (14, 0, 0),
                "Thigh_R": (-24, 0, 0), "Shin_R": (10, 0, 0), "Foot_R": (-8, 0, 0),
                "UpperArm_L": (6, 0, 4), "UpperArm_R": (6, 0, 4),
            }),
            (15, {
                ("LOC", "Pelvis"): (-0.012 * sc, 0.0, 0.020 * sc),
                "Pelvis": (2.5, 1.0, 0.0), "Spine": (3.5, -1.0, 0.0),
                "Thigh_L": (-14, 0, 0), "Shin_L": (44, 0, 0), "Foot_L": (-12, 0, 0),
                "Thigh_R": (-4, 0, 0), "Shin_R": (6, 0, 0),
                "UpperArm_L": (-4, 0, 0), "UpperArm_R": (-4, 0, 0),
            }),
            (20, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.018 * sc),
                "Pelvis": (3.0, 2.5, 6.0),
                "Spine": (4.0, -2.0, -4.0),
                "Chest": (2.0, -1.5, -5.0),
                "Head": (-4.0, 0.0, 3.0),
                "Thigh_L": (-24, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-8, 0, 0),
                "Thigh_R": (22, 0, 0), "Shin_R": (22, 0, 0), "Foot_R": (14, 0, 0),
                "UpperArm_L": (6, 0, -4), "UpperArm_R": (6, 0, -4),
            }),
        ])

    elif style == "ghoul_claw":
        # Crouched predator: tailored low-shoulder Attack / Cast / Throw / UseItem so crouched arms NEVER pinch!
        _replace_action(arm_obj, "Attack", [
            (0, {}),
            (4, {
                ("LOC", "Pelvis"): (0.0, 0.07 * sc, -0.05 * sc),
                "Pelvis": (6, 0, -14), "Spine": (4, -4, -12), "Chest": (4, -4, -12),
                "UpperArm_L": (-22, 16, -16), "Forearm_L": (-14, 0, -10),
                "UpperArm_R": (-16, -14, 14), "Forearm_R": (-12, 0, 10),
            }),
            (8, {
                ("LOC", "Pelvis"): (0.0, -0.16 * sc, -0.02 * sc),
                "Pelvis": (10, 0, 18), "Spine": (12, 4, 16), "Chest": (12, 5, 18),
                "Head": (-10, 0, -18),
                "UpperArm_L": (-26, -14, 34), "Forearm_L": (12, 0, 18),
                "UpperArm_R": (14, 12, -22), "Forearm_R": (10, 0, -14),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, -0.12 * sc, -0.03 * sc),
                "Pelvis": (8, 0, -14), "Spine": (10, -4, -14), "Chest": (10, -4, -14),
                "UpperArm_R": (-28, 14, -34), "Forearm_R": (12, 0, -18),
                "UpperArm_L": (12, 12, -20),
            }),
            (18, {}),
        ])
        _replace_action(arm_obj, "Cast", [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.04 * sc),
                "Pelvis": (-10, 0, 0), "Spine": (-12, 0, 0), "Chest": (-14, 0, 0),
                "Head": (-18, 0, 0),
                "UpperArm_L": (-24, 18, -14), "Forearm_L": (-14, 0, -10),
                "UpperArm_R": (-24, -18, 14), "Forearm_R": (-14, 0, 10),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.02 * sc),
                "Pelvis": (-6, 0, 0), "Spine": (-8, 0, 0), "Chest": (-10, 0, 0),
                "Head": (-22, 6, 8),
                "UpperArm_L": (-18, 24, -20), "UpperArm_R": (-18, -24, 20),
            }),
            (19, {}),
        ])
        _replace_action(arm_obj, "Throw", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, -0.03 * sc),
                "Pelvis": (4, 0, 16), "Spine": (-6, 4, 14), "Chest": (-8, 5, 16),
                "UpperArm_R": (-28, -18, 18), "Forearm_R": (-14, 0, 10),
                "UpperArm_L": (-12, 10, -12),
            }),
            (9, {
                ("LOC", "Pelvis"): (0.0, -0.12 * sc, -0.02 * sc),
                "Pelvis": (10, 0, -16), "Spine": (12, -4, -14), "Chest": (14, -5, -16),
                "UpperArm_R": (-16, 14, -32), "Forearm_R": (14, 0, -16),
                "UpperArm_L": (12, -10, 14),
            }),
            (16, {}),
        ])
        _replace_action(arm_obj, "UseItem", [
            (0, {}),
            (7, {
                ("LOC", "Pelvis"): (0.0, 0.0, -0.04 * sc),
                "Spine": (8, 0, 0), "Chest": (8, 0, 0), "Head": (12, 0, 0),
                "UpperArm_R": (-18, 10, -18), "Forearm_R": (-20, 0, -18),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, 0.0, 0.02 * sc),
                "Spine": (-8, 0, 0), "Chest": (-10, 0, 0), "Head": (-14, 0, 0),
                "UpperArm_R": (-22, 12, -20), "Forearm_R": (-22, 0, -20),
            }),
            (21, {}),
        ])
        # Crouched predator: tuned Death drop so crouched torso flattens cleanly ON z=0 (no sinking!)
        pel_z = lm["pelvis"].z
        _replace_action(arm_obj, "Death", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, -0.04 * sc),
                "Pelvis": (-10, 6, -8), "Spine": (-14, 6, -8),
                "Chest": (-16, 6, -10), "Head": (-20, -10, 14),
                "UpperArm_L": (-22, 24, -14), "UpperArm_R": (-20, -24, 14),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, 0.14 * sc, -pel_z * 0.42),
                "Pelvis": (-32, 10, -12), "Spine": (-12, 6, -6),
                "Chest": (-10, 6, -8), "Head": (-14, -12, 10),
                "Thigh_L": (-28, 8, 0), "Shin_L": (42, 0, 0),
                "Thigh_R": (-24, -8, 0), "Shin_R": (38, 0, 0),
                "UpperArm_L": (14, 34, -10), "UpperArm_R": (12, -34, 10),
            }),
            (21, {
                ("LOC", "Pelvis"): (0.0, 0.24 * sc, -pel_z * 0.62),
                "Pelvis": (-64, 10, -10), "Spine": (-4, 4, -4),
                "Chest": (-4, 4, -4), "Head": (-6, -12, 12),
                "Thigh_L": (-6, 12, 0), "Shin_L": (16, 0, 0),
                "Thigh_R": (4, -10, 0), "Shin_R": (14, 0, 0),
                "UpperArm_L": (16, 40, -12), "Forearm_L": (-12, 0, 0),
                "UpperArm_R": (14, -38, 12), "Forearm_R": (-10, 0, 0),
            }),
        ])

    elif style == "fiend_boss":
        # Towering Wicker Fiend Boss: devastating dual-claw overhead-to-cross sweep Attack + grounded timber-fall Death!
        _replace_action(arm_obj, "Attack", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.08 * sc, 0.04 * sc),
                "Pelvis": (-6, 0, 14),
                "Spine": (-14, 4, 12),
                "Chest": (-16, 5, 16),
                "Head": (-14, 0, -14),
                "UpperArm_R": (-78, -26, 22), "Forearm_R": (-24, 0, 12),
                "UpperArm_L": (-64, 24, -18), "Forearm_L": (-20, 0, -10),
            }),
            (9, {
                ("LOC", "Pelvis"): (0.0, -0.18 * sc, -0.07 * sc),
                "Pelvis": (14, 0, -22),
                "Spine": (18, -6, -20),
                "Chest": (20, -6, -24),
                "Head": (-10, 0, 22),
                "Thigh_R": (-20, 0, 0), "Shin_R": (26, 0, 0),
                "Thigh_L": (18, 0, 0), "Shin_L": (14, 0, 0),
                "UpperArm_R": (-14, 28, -56), "Forearm_R": (-20, 0, -26),
                "UpperArm_L": (-22, -26, 46), "Forearm_L": (-16, 0, 22),
            }),
            (13, {
                ("LOC", "Pelvis"): (0.0, -0.09 * sc, -0.03 * sc),
                "Spine": (10, -2, -10), "Chest": (10, -3, -12),
                "UpperArm_R": (16, 10, -22), "UpperArm_L": (12, -10, 18),
            }),
            (18, {}),
        ])
        # Grounded Boss Death (antlers + stag skull rest cleanly above z=0 without sinking!)
        pel_z = lm["pelvis"].z
        _replace_action(arm_obj, "Death", [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.08 * sc, -0.06 * sc),
                "Pelvis": (-10, 6, -10), "Spine": (-14, 6, -8),
                "Chest": (-16, 8, -10), "Head": (-18, -8, 12),
                "Thigh_L": (-14, 0, 0), "Shin_L": (24, 0, 0),
                "Thigh_R": (-12, 0, 0), "Shin_R": (22, 0, 0),
                "UpperArm_L": (-20, 24, -12), "UpperArm_R": (-18, -24, 12),
            }),
            (12, {
                ("LOC", "Pelvis"): (0.0, 0.22 * sc, -pel_z * 0.44),
                "Pelvis": (-36, 8, -12), "Spine": (-12, 4, -6),
                "Chest": (-10, 4, -8), "Head": (-12, -10, 8),
                "Thigh_L": (-42, 8, 0), "Shin_L": (68, 0, 0),
                "Thigh_R": (-38, -8, 0), "Shin_R": (64, 0, 0),
                "UpperArm_L": (14, 34, -12), "UpperArm_R": (12, -34, 12),
            }),
            (21, {
                ("LOC", "Pelvis"): (0.0, 0.44 * sc, -pel_z * 0.68),
                "Pelvis": (-74, 8, -10), "Spine": (-4, 4, -4),
                "Chest": (-4, 4, -4), "Head": (-6, -10, 10),
                "Thigh_L": (-8, 10, 0), "Shin_L": (18, 0, 0),
                "Thigh_R": (4, -8, 0), "Shin_R": (14, 0, 0),
                "UpperArm_L": (18, 42, -14), "Forearm_L": (-12, 0, 0),
                "UpperArm_R": (16, -38, 14), "Forearm_R": (-10, 0, 0),
            }),
        ])


def process_enemy(name: str, style: str):
    in_path = os.path.join(RAW_DIR, f"{name}.glb")
    out_path = os.path.join(OUT_DIR, f"{name}.glb")
    qa_path = os.path.join(QA_DIR, f"qa_{name}.png")

    meshes = core.import_raw_glb(in_path)
    kept, H, rem = strip_enemy_bases_and_ground(name, meshes)
    lm = measure_enemy_landmarks(name, kept, H)
    arm_obj = core.build_biped_armature(name, lm)
    assign_enemy_weights(name, kept, arm_obj, lm)
    merged = core.bake_vertex_colors_and_merge_skinned(kept, arm_obj, name)
    create_enemy_animations(arm_obj, style, lm)
    core.export_animated_glb(out_path, arm_obj, use_draco=True)

    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks]
    sz = os.path.getsize(out_path)
    print(f"EXPORTED: {name}.glb | size={sz:,} B | stripped={rem} | meshes={len(merged)} | bH={lm['bH']:.2f} | clips={clips}")

    samples = [
        ("Idle", 0, "Idle 0"),
        ("Idle", 14, "Idle 14"),
        ("Walk", 0, "Walk L"),
        ("Walk", 5, "Walk P1"),
        ("Walk", 10, "Walk R"),
        ("Walk", 15, "Walk P2"),
        ("Attack", 5, "Atk Wind"),
        ("Attack", 9, "Atk Hit"),
        ("Cast", 8, "Cast"),
        ("Throw", 9, "Throw"),
        ("Hit", 3, "Hit"),
        ("Death", 21, "Death"),
    ]
    core.render_animation_contact_sheet(arm_obj, qa_path, samples, title=name)


def main():
    only = set()
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1:]
        only = set(a.strip() for a in args if a.strip())

    for name, style in ENEMY_SPECS:
        if only and name not in only:
            continue
        process_enemy(name, style)


if __name__ == "__main__":
    main()
