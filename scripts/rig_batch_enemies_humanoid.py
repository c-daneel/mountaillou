r"""
MONTAILLOU: THE SEVEN HEARTHS — Batch Rigging, Dual-Stance Animation & Studio QA Script
Role: 9 Humanoid Enemies (Road & Abbey Foes, Black Hearth Coven, Catacomb Ghoul, Risen Miner, Hollow Shepherd)

Imports char_rig_core.py (read-only) and exports base-free, rigged, 10-clip dual-stance animated GLBs
to D:\Montaillou\models\<name>.glb + studio pose tiles (420x480) & QA contact sheets matching
Concept Art Plates 6, 7 & 9 1:1.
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
ART_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd"
TILES_DIR = os.path.join(ART_DIR, "scratch", "anim_tiles")
QA_DIR = os.path.join(ART_DIR, "scratch", "anim_qa")

ENEMY_SPECS = [
    ("enemy_brigand", "brigand_axe"),
    ("enemy_brigand_archer", "crossbow"),
    ("enemy_abbey_penitent", "penitent_flail"),
    ("enemy_coven_acolyte", "acolyte_sickle"),
    ("enemy_coven_witch", "witch_staff"),
    ("enemy_coven_warlock", "warlock_boss"),
    ("enemy_crypt_ghoul", "ghoul_claw"),
    ("enemy_skeletal_miner", "pickaxe_2h"),
    ("enemy_wicker_fiend", "fiend_boss"),
]

# Signature clip & peak frame for Plate 6 / 7 / 9 compositor contract
SIGNATURE_SAMPLE = {
    "enemy_brigand":        ("Attack", 10),
    "enemy_brigand_archer": ("Attack", 10),
    "enemy_abbey_penitent": ("Attack", 10),
    "enemy_coven_acolyte":  ("Attack", 10),
    "enemy_coven_witch":    ("Cast",   12),
    "enemy_coven_warlock":  ("Cast",   12),
    "enemy_crypt_ghoul":    ("Attack",  9),
    "enemy_skeletal_miner": ("Attack", 10),
    "enemy_wicker_fiend":   ("Attack", 10),
}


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


def _fit_bent_herobody_arms(lm: dict, meshes):
    """
    Accurate anatomical elbow & wrist/hand fitting for HeroBody-based humanoid enemies whose
    sculpted elbows bend forward (-Y). Prevents dense finger vertices from pulling elbow_l/r
    into the hand!
    """
    bH = lm["bH"]
    ch = lm["chest"]
    body_objs = [o for o in meshes if core._is_human_body_mesh(o.name)]
    if not body_objs:
        return
    pts = [v.co.copy() for o in body_objs for v in o.data.vertices]

    for side_key, sgn in (("l", +1.0), ("r", -1.0)):
        sh = lm[f"sh_{side_key}"]
        apts = [p for p in pts if (p.x - ch.x) * sgn > 0.13 * bH and 0.42 * bH <= p.z <= 0.90 * bH]
        if len(apts) < 40:
            continue
        ys = [p.y for p in apts]
        y_min, y_max = min(ys), max(ys)
        y_span = max(0.08, y_max - y_min)
        hand_pts = [p for p in apts if p.y <= y_min + 0.22 * y_span]
        elbow_pts = [p for p in apts if y_min + 0.45 * y_span <= p.y <= y_min + 0.78 * y_span]
        if hand_pts and elbow_pts:
            ha = _mean_pts(hand_pts)
            el = _mean_pts(elbow_pts)
            if (el - sh).length >= 0.10 * bH and (ha - el).length >= 0.09 * bH:
                lm[f"elbow_{side_key}"] = el
                lm[f"hand_{side_key}"] = ha


def measure_enemy_landmarks(name: str, meshes, H: float):
    """Accurate 3D landmark detection with tailored anatomical fitting for every humanoid enemy."""
    by_name = {o.name: o for o in meshes}

    if name == "enemy_brigand_archer":
        lm = core.measure_biped_landmarks(meshes, H)
        bH = lm["bH"]
        pel = lm["pelvis"]
        nk = lm["neck"]
        ch = lm["chest"].copy()
        ch.y = pel.y * 0.45 + nk.y * 0.55
        lm["chest"] = ch
        lm["sh_l"] = Vector((ch.x + 0.125 * bH, ch.y, ch.z + 0.055 * bH))
        lm["sh_r"] = Vector((ch.x - 0.125 * bH, ch.y, ch.z + 0.055 * bH))
        hb = by_name.get("HeroBody")
        if hb:
            pts = [v.co.copy() for v in hb.data.vertices]
            fwd_l = [p for p in pts if p.y < -0.11 and 0.88 <= p.z <= 1.12 and p.x > -0.02]
            fwd_r = [p for p in pts if p.y < -0.11 and 0.88 <= p.z <= 1.12 and p.x <= -0.02]
            arm_r = [p for p in pts if p.x < -0.16 and 0.82 <= p.z <= 1.12]
            if fwd_l:
                lm["hand_l"] = _mean_pts(fwd_l)
            if fwd_r:
                lm["hand_r"] = _mean_pts(fwd_r)
            lm["elbow_l"] = Vector((ch.x + 0.145 * bH, (lm["sh_l"].y + lm["hand_l"].y) * 0.5 + 0.03, ch.z - 0.03 * bH))
            if arm_r:
                lm["elbow_r"] = _mean_pts(sorted(arm_r, key=lambda p: p.x)[:35])
        return lm

    if name in ("enemy_brigand", "enemy_abbey_penitent", "enemy_coven_acolyte", "enemy_coven_witch", "enemy_coven_warlock"):
        lm = core.measure_biped_landmarks(meshes, H)
        _fit_bent_herobody_arms(lm, meshes)
        if name == "enemy_brigand":
            if "BrigandAxeGripWrap" in by_name:
                lm["hand_r"] = core.obj_bbox(by_name["BrigandAxeGripWrap"])[2]
            if "BrigandBucklerHandle" in by_name:
                lm["hand_l"] = core.obj_bbox(by_name["BrigandBucklerHandle"])[2]
        elif name == "enemy_abbey_penitent":
            if "PenitentFlailWrap" in by_name:
                lm["hand_r"] = core.obj_bbox(by_name["PenitentFlailWrap"])[2]
        elif name == "enemy_coven_acolyte":
            if "AcolyteSickleGrip" in by_name:
                lm["hand_r"] = core.obj_bbox(by_name["AcolyteSickleGrip"])[2]
            if "AcolyteCenserRing" in by_name:
                lm["hand_l"] = core.obj_bbox(by_name["AcolyteCenserRing"])[2]
        elif name == "enemy_coven_witch":
            if "WitchHexCore" in by_name:
                lm["magic_fx_r"] = core.obj_bbox(by_name["WitchHexCore"])[2]
        elif name == "enemy_coven_warlock":
            if "WarlockStaffGrip" in by_name:
                lm["hand_r"] = core.obj_bbox(by_name["WarlockStaffGrip"])[2]
            if "WarlockCastingEmberHeart" in by_name:
                lm["magic_fx_l"] = core.obj_bbox(by_name["WarlockCastingEmberHeart"])[2]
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
        lpts_all = [v.co.copy() for v in legs.data.vertices]

        def fiend_side(sgn):
            apts = [p for p in apts_all if p.x * sgn > 0.15]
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


def add_enemy_magic_fx_bones(name: str, arm_obj, lm: dict):
    """
    Add optional scale-toggleable child FX bones for battle-only hand magic (Witch Hex Orb,
    Warlock Casting Flame) so Overworld ExploreIdle/ExploreWalk shows calm lowered empty hands
    while CombatIdle/Cast ignites their arcane power!
    """
    fx_specs = []
    if name == "enemy_coven_witch":
        pos = lm.get("magic_fx_r", lm["hand_r"] + Vector((0.0, 0.0, 0.06)))
        fx_specs.append(("MagicFX_R", "Hand_R", pos, pos + Vector((0.0, 0.0, 0.08))))
    elif name == "enemy_coven_warlock":
        pos = lm.get("magic_fx_l", lm["hand_l"] + Vector((0.0, 0.0, 0.10)))
        fx_specs.append(("MagicFX_L", "Hand_L", pos, pos + Vector((0.0, 0.0, 0.10))))

    if not fx_specs:
        return ()

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_obj.data.edit_bones
    added = []
    for bname, parent_name, head, tail in fx_specs:
        b = eb.new(bname)
        b.head = head.copy()
        b.tail = tail.copy()
        b.parent = eb[parent_name]
        b.use_connect = False
        added.append(bname)
    bpy.ops.object.mode_set(mode="OBJECT")
    return tuple(added)


def get_enemy_mesh_override(name: str, obj_name: str):
    """
    Returns explicit weighting directive for known multi-part weapons, helmets, embers,
    or custom creature limbs.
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
        if nl == "brigandarcherbracers":
            return ("MODE", "ARCHER_BRACERS")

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
            return ("RIGID", "MagicFX_R")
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
            return ("RIGID", "MagicFX_L")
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

    # Fix Brigand Crossbowman's forward-crossed left/right forearms & hands on HeroBody!
    # Because his left forearm/hand crosses inward in front of his chest (x ~ 0.00..0.11, y < -0.085),
    # default core lateral X thresholding weighted those hand vertices to Chest. Reassign cleanly to arms!
    if name == "enemy_brigand_archer":
        for obj in meshes:
            if not core._is_human_body_mesh(obj.name) or not obj.data:
                continue
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            dlay = bm.verts.layers.deform.verify()
            for v in bm.verts:
                p = v.co
                if p.y < -0.085 and 0.83 <= p.z <= 1.17:
                    dvert = v[dlay]
                    dvert.clear()
                    # Left hand/forearm reaches further forward (-Y) on x > -0.035; right hand holds rear grip on x <= -0.035
                    d_l = min(core._point_seg_dist(p, *bone_segs["Forearm_L"]), core._point_seg_dist(p, *bone_segs["Hand_L"]))
                    d_r = min(core._point_seg_dist(p, *bone_segs["Forearm_R"]), core._point_seg_dist(p, *bone_segs["Hand_R"]))
                    if d_l < d_r:
                        _write_smooth_weights(dvert, bn_to_idx, p, ["UpperArm_L", "Forearm_L", "Hand_L"], bone_segs, sigma * 0.85)
                    else:
                        _write_smooth_weights(dvert, bn_to_idx, p, ["UpperArm_R", "Forearm_R", "Hand_R"], bone_segs, sigma * 0.85)
            bm.to_mesh(obj.data)
            bm.free()
            obj.data.update()

    for obj in meshes:
        if not obj.data or len(obj.data.vertices) == 0:
            continue
        ov = get_enemy_mesh_override(name, obj.name)
        if ov is None:
            continue

        kind, target = ov
        obj.vertex_groups.clear()
        vgs = {bn: obj.vertex_groups.new(name=bn) for bn in all_bone_names}

        if kind == "RIGID":
            idxs = list(range(len(obj.data.vertices)))
            if idxs and target in vgs:
                vgs[target].add(idxs, 1.0, "REPLACE")
            continue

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
            elif target == "ARCHER_BRACERS":
                d_l = min(core._point_seg_dist(p, *bone_segs["Forearm_L"]), core._point_seg_dist(p, *bone_segs["Hand_L"]))
                d_r = min(core._point_seg_dist(p, *bone_segs["Forearm_R"]), core._point_seg_dist(p, *bone_segs["Hand_R"]))
                if d_l < d_r:
                    _write_smooth_weights(dvert, bn_to_idx, p, ["UpperArm_L", "Forearm_L", "Hand_L"], bone_segs, sigma * 0.85)
                else:
                    _write_smooth_weights(dvert, bn_to_idx, p, ["UpperArm_R", "Forearm_R", "Hand_R"], bone_segs, sigma * 0.85)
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


# ---------------------------------------------------------------------------
# Concept-Faithful Dual-Stance Pose Definitions (Plates 6, 7 & 9 — 1:1!)
# ---------------------------------------------------------------------------

def _upright_legs():
    """Clean, natural upright patrol / sentry leg alignment (breaks frozen combat lunge!)."""
    return {
        ("DIR", "Thigh_L"): (0.06, -0.04, -0.99),
        ("DIR", "Shin_L"):  (0.05,  0.04, -0.99),
        ("DIR", "Foot_L"):  (0.05, -0.99, -0.04),
        ("DIR", "Thigh_R"): (-0.06, -0.04, -0.99),
        ("DIR", "Shin_R"):  (-0.05,  0.04, -0.99),
        ("DIR", "Foot_R"):  (-0.05, -0.99, -0.04),
    }


def _combat_crouch_legs(wide=0.28, fwd_l=-0.54, back_r=0.42):
    """Aggressive wide braced combat legs with left foot forward and right foot planted back."""
    return {
        ("DIR", "Thigh_L"): (wide, fwd_l, -0.78),
        ("DIR", "Shin_L"):  (wide * 0.55, 0.16, -0.97),
        ("DIR", "Foot_L"):  (0.14, -0.99, -0.02),
        ("DIR", "Thigh_R"): (-wide, -0.22, -0.93),
        ("DIR", "Shin_R"):  (-wide * 0.60, back_r, -0.89),
        ("DIR", "Foot_R"):  (-0.14, -0.99, -0.02),
    }


def _build_synced_2h_walk(arm_obj, action_name: str, base_pose: dict, bH: float, ground_meshes, stride_deg=22, is_combat=False, scale_bones=()):
    """Walk cycle for 2-handed weapons (Crossbow, 2H Pickaxe) keeping BOTH hands locked in unison."""
    sc = bH / 1.6
    n_f = 18 if is_combat else 22
    f1, f2, f3 = (4, 9, 13) if is_combat else (5, 11, 16)
    arm_sway = 3.0 if is_combat else 4.5
    pel_pitch = 4.0 if is_combat else 2.5
    cloak_base = 12 if is_combat else 8

    def _p(d):
        return core.compose_poses(base_pose, d)

    core.build_action(
        arm_obj,
        action_name,
        [
            (0, _p({
                "_GROUND": 0.0,
                "Pelvis": (pel_pitch, 2.0, 5.0),
                "Spine": (2.5, -1.5, -3.5),
                "Chest": (1.5, -1.0, -4.0),
                "Head": (-3.5, 0.0, 3.0),
                "Thigh_L": (-stride_deg, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-6, 0, 0),
                "Thigh_R": (stride_deg * 0.84, 0, 0), "Shin_R": (22, 0, 0), "Foot_R": (12, 0, 0),
                "UpperArm_L": (arm_sway, 0, 2), "UpperArm_R": (arm_sway, 0, 2),
                "Cloak_Back": (cloak_base, -2, -3),
            })),
            (f1, _p({
                "_GROUND": 0.012 * sc,
                "Pelvis": (pel_pitch - 1.0, -1.0, 0.0),
                "Spine": (2.0, 0.8, 0.0),
                "Thigh_L": (-4, 0, 0), "Shin_L": (6, 0, 0),
                "Thigh_R": (-14, 0, 0), "Shin_R": (42, 0, 0), "Foot_R": (-10, 0, 0),
                "UpperArm_L": (-2, 0, 0), "UpperArm_R": (-2, 0, 0),
                "Cloak_Back": (cloak_base + 4, 0, 0),
            })),
            (f2, _p({
                "_GROUND": 0.0,
                "Pelvis": (pel_pitch, -2.0, -5.0),
                "Spine": (2.5, 1.5, 3.5),
                "Chest": (1.5, 1.0, 4.0),
                "Head": (-3.5, 0.0, -3.0),
                "Thigh_L": (stride_deg * 0.84, 0, 0), "Shin_L": (22, 0, 0), "Foot_L": (12, 0, 0),
                "Thigh_R": (-stride_deg, 0, 0), "Shin_R": (10, 0, 0), "Foot_R": (-6, 0, 0),
                "UpperArm_L": (arm_sway, 0, -2), "UpperArm_R": (arm_sway, 0, -2),
                "Cloak_Back": (cloak_base, 2, 3),
            })),
            (f3, _p({
                "_GROUND": 0.012 * sc,
                "Pelvis": (pel_pitch - 1.0, 1.0, 0.0),
                "Spine": (2.0, -0.8, 0.0),
                "Thigh_L": (-14, 0, 0), "Shin_L": (42, 0, 0), "Foot_L": (-10, 0, 0),
                "Thigh_R": (-4, 0, 0), "Shin_R": (6, 0, 0),
                "UpperArm_L": (-2, 0, 0), "UpperArm_R": (-2, 0, 0),
                "Cloak_Back": (cloak_base + 4, 0, 0),
            })),
            (n_f, _p({
                "_GROUND": 0.0,
                "Pelvis": (pel_pitch, 2.0, 5.0),
                "Spine": (2.5, -1.5, -3.5),
                "Chest": (1.5, -1.0, -4.0),
                "Head": (-3.5, 0.0, 3.0),
                "Thigh_L": (-stride_deg, 0, 0), "Shin_L": (10, 0, 0), "Foot_L": (-6, 0, 0),
                "Thigh_R": (stride_deg * 0.84, 0, 0), "Shin_R": (22, 0, 0), "Foot_R": (12, 0, 0),
                "UpperArm_L": (arm_sway, 0, 2), "UpperArm_R": (arm_sway, 0, 2),
                "Cloak_Back": (cloak_base, -2, -3),
            })),
        ],
        fps=24,
        scale_bones=scale_bones,
        ground_meshes=ground_meshes,
    )


def _build_flat_grounded_death(arm_obj, combat_base: dict, lm: dict, ground_meshes, scale_bones=(), is_crouched=False):
    """
    Studio-grade Death collapse lying cleanly flat ON z = 0.000 (ZERO knee-sinking, ZERO floating!).
    Explicitly clears inherited standing/crouched leg DIR locks on frames 13 & 24 so the entire
    fallen body rotates flat onto the studio floor and auto-grounds via full-body bone check!
    """
    bH = lm["bH"]
    sc = bH / 1.6
    pel_z = lm["pelvis"].z
    fx_hide = {("SCALE", bn): (0.001, 0.001, 0.001) for bn in scale_bones}

    # On frame 13 & 24 we build from a CLEAN base (no downward leg DIR locks!) so legs fall flat with Pelvis!
    fall_mid = {
        ("LOC", "Pelvis"): (0.0, 0.16 * sc, -pel_z * 0.42),
        "_GROUND": 0.0,
        "Pelvis": (-38.0, 10.0, -12.0),
        "Spine":  (-12.0, 5.0, -6.0),
        "Chest":  (-10.0, 5.0, -6.0),
        "Head":   (-14.0, -10.0, 10.0),
        ("DIR", "Thigh_L"): (0.14, -0.68, -0.72), ("DIR", "Shin_L"): (0.10, 0.55, -0.83),
        ("DIR", "Thigh_R"): (-0.16, -0.58, -0.80), ("DIR", "Shin_R"): (-0.12, 0.62, -0.78),
        ("DIR", "UpperArm_L"): (0.72, 0.35, -0.60), ("DIR", "Forearm_L"): (0.55, 0.15, -0.82),
        ("DIR", "UpperArm_R"): (-0.72, 0.35, -0.60), ("DIR", "Forearm_R"): (-0.55, 0.15, -0.82),
        "Cloak_Back": (-8.0, 0.0, 0.0),
    }
    fall_flat = {
        ("LOC", "Pelvis"): (0.0, 0.34 * sc, -pel_z * (0.56 if is_crouched else 0.72)),
        "_GROUND": 0.0,
        # Collapsed flat on back/side cleanly ON z = 0!
        "Pelvis": (-112.0 if is_crouched else -82.0, 14.0, -12.0),
        "Spine":  (-4.0, 4.0, -4.0),
        "Chest":  (-4.0, 4.0, -4.0),
        "Head":   (-6.0, -14.0, 18.0),
        # Legs splayed naturally HORIZONTAL along -Y on top of the stone floor!
        ("DIR", "Thigh_L"): (0.24, -0.96, 0.10), ("DIR", "Shin_L"): (0.18, -0.97, -0.14), ("DIR", "Foot_L"): (0.24, -0.45, 0.86),
        ("DIR", "Thigh_R"): (-0.16, -0.98, 0.06), ("DIR", "Shin_R"): (-0.22, -0.97, -0.12), ("DIR", "Foot_R"): (-0.22, -0.45, 0.86),
        # Arms flung limply out flat on the floor!
        ("DIR", "UpperArm_L"): (0.78, 0.60, -0.14), ("DIR", "Forearm_L"): (0.62, 0.78, -0.12),
        ("DIR", "UpperArm_R"): (-0.78, 0.60, -0.14), ("DIR", "Forearm_R"): (-0.62, 0.78, -0.12),
        "Cloak_Back": (4.0, 0.0, 0.0),
    }
    fall_mid.update(fx_hide)
    fall_flat.update(fx_hide)

    body_ground_bones = ("Pelvis", "Spine", "Chest", "Head", "Thigh_L", "Thigh_R", "Shin_L", "Shin_R", "Foot_L", "Foot_R")
    core.build_action(
        arm_obj,
        "Death",
        [
            (0, combat_base),
            (6, core.compose_poses(combat_base, {
                ("LOC", "Pelvis"): (0.0, 0.08 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (-12, 6, -10), "Spine": (-16, 6, -8), "Chest": (-18, 8, -10), "Head": (-22, -10, 14),
                "Thigh_L": (-14, 0, 0), "Shin_L": (24, 0, 0),
                "Thigh_R": (-12, 0, 0), "Shin_R": (22, 0, 0),
                "UpperArm_L": (-16, 20, -10), "UpperArm_R": (-14, -20, 10),
                "Cloak_Back": (-6, 0, 0),
            }, fx_hide)),
            (14, fall_mid),
            (24, fall_flat),
        ],
        fps=24,
        scale_bones=scale_bones,
        ground_meshes=ground_meshes,
        foot_bone_names=body_ground_bones,
    )


def create_enemy_animations(name: str, style: str, arm_obj, lm: dict, ground_meshes, scale_bones=()):
    """
    Build all 10 dual-stance AnimationClips:
      ExploreIdle, ExploreWalk, CombatIdle, CombatWalk, Attack, Cast, UseItem, Throw, Hit, Death
    matched 1:1 to Concept Art Plates 6, 7 & 9!
    """
    bH = lm["bH"]
    sc = bH / 1.6

    explore_base = {}
    combat_base = {}
    core_style = "sword_right"
    custom_fidget = None
    custom_attack = None
    custom_cast = None
    custom_use_item = None
    custom_throw = None

    # ------------------------------------------------------------------
    # 1. ROAD BRIGAND (Plate 6 Col 1)
    # ------------------------------------------------------------------
    if name == "enemy_brigand":
        core_style = "sword_right"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            "Pelvis": (-2.0, 0.0, 2.0),
            "Spine":  (-3.0, 0.0, -2.0),
            "Chest":  (-2.0, 0.0, 0.0),
            "Head":   (2.0, 0.0, -4.0),
            # Hand-axe lowered cleanly DOWN-OUTWARD beside right thigh (clear of cloak & leg!)
            ("DIR", "UpperArm_R"): (-0.26, 0.04, -0.96),
            ("DIR", "Forearm_R"):  (-0.28, -0.44, -0.85),
            ("DIR", "Hand_R"):     (-0.34, -0.62, -0.71, -30.0),
            # Round buckler hanging LOW & VERTICAL beside left hip (NOT flat horizontal!)
            ("DIR", "UpperArm_L"): (0.26, 0.08, -0.96),
            ("DIR", "Forearm_L"):  (0.30, -0.86, -0.41, 0.0),
            ("DIR", "Hand_L"):     (0.30, -0.86, -0.41),
            "Cloak_Back": (2.0, 0.0, 0.0),
        })
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.28, fwd_l=-0.56, back_r=0.44), {
            "_GROUND": 0.0,
            "Pelvis": (8.0, 0.0, -14.0),
            "Spine":  (7.0, -2.0, -6.0),
            "Chest":  (5.0, -2.0, -6.0),
            "Head":   (-14.0, 2.0, 24.0),
            # Buckler hoisted defensively across left chest!
            ("DIR", "UpperArm_L"): (0.42, -0.72, -0.55),
            ("DIR", "Forearm_L"):  (-0.14, -0.96, 0.24, 14.0),
            ("DIR", "Hand_L"):     (-0.14, -0.96, 0.24),
            # Hand-axe hoisted COCKED HIGH above right shoulder (coiled bent elbow like Plate 6!)
            ("DIR", "UpperArm_R"): (-0.80, -0.10, 0.59),
            ("DIR", "Forearm_R"):  (-0.28, -0.28, 0.92),
            ("DIR", "Hand_R"):     (-0.20, -0.36, 0.91),
            "Cloak_Back": (8.0, 0.0, -6.0),
        })
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.07 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, 28.0), "Spine": (-10.0, 4.0, 18.0), "Chest": (-12.0, 5.0, 20.0), "Head": (6.0, 0.0, -36.0),
                ("DIR", "UpperArm_R"): (-0.64, 0.30, 0.71),
                ("DIR", "Forearm_R"):  (-0.26, 0.14, 0.96),
                ("DIR", "Hand_R"):     (-0.18, 0.08, 0.98),
                ("DIR", "UpperArm_L"): (0.36, -0.78, -0.51),
                ("DIR", "Forearm_L"):  (-0.26, -0.94, 0.22, 14.0),
                "Cloak_Back": (10.0, 2.0, 10.0),
            }),
            (10, {
                # Dynamic lunging downward diagonal AXE CHOP (Plate 6 bottom-left — bold axe blade gleaming clear in empty air!)
                ("LOC", "Pelvis"): (0.0, -0.18 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, -20.0), "Spine": (8.0, -3.0, -16.0), "Chest": (6.0, -3.0, -18.0), "Head": (-16.0, 0.0, 40.0),
                ("DIR", "Thigh_L"): (0.18, -0.74, -0.65), ("DIR", "Shin_L"): (0.12, 0.06, -0.99),
                ("DIR", "Thigh_R"): (-0.22, 0.34, -0.91), ("DIR", "Shin_R"): (-0.16, 0.56, -0.81),
                # Right axe arm thrust BOLDLY FORWARD-OUTWARD-DOWN clearing body & buckler completely!
                ("DIR", "UpperArm_R"): (0.18, -0.95, -0.25),
                ("DIR", "Forearm_R"):  (0.46, -0.85, -0.25),
                ("DIR", "Hand_R"):     (0.62, -0.74, -0.26, -55.0),
                # Buckler swept HIGH behind left shoulder (exact match to Plate 6 bottom-left!)
                ("DIR", "UpperArm_L"): (0.68, 0.62, 0.39),
                ("DIR", "Forearm_L"):  (0.36, 0.88, 0.30, -10.0),
                "Cloak_Back": (-10.0, -4.0, -6.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.08 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (5.0, 0.0, -10.0), "Spine": (6.0, -2.0, -8.0), "Chest": (6.0, -2.0, -8.0),
                ("DIR", "UpperArm_R"): (-0.24, -0.80, -0.55),
                ("DIR", "Forearm_R"):  (0.06, -0.72, -0.69),
                "Cloak_Back": (8.0, 0.0, -6.0),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 2. BRIGAND CROSSBOWMAN (Plate 6 Col 2)
    # ------------------------------------------------------------------
    elif name == "enemy_brigand_archer":
        core_style = "bow"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            "Pelvis": (-2.0, 0.0, 0.0),
            "Spine":  (-3.0, 0.0, 0.0),
            "Chest":  (-2.0, 0.0, 0.0),
            "Head":   (2.0, 0.0, -4.0),
            # BOTH arms & crossbow lowered cleanly DOWN across waist/hips pointing downward ~28°!
            ("DIR", "UpperArm_R"): (-0.34, -0.28, -0.90),
            ("DIR", "Forearm_R"):  (0.66, -0.68, -0.32),
            ("DIR", "Hand_R"):     (0.62, -0.66, -0.42),
            ("DIR", "UpperArm_L"): (0.14, -0.44, -0.89),
            ("DIR", "Forearm_L"):  (-0.62, -0.66, -0.42),
            ("DIR", "Hand_L"):     (-0.62, -0.66, -0.42),
            "Cloak_Back": (2.0, 0.0, 0.0),
        })
        custom_fidget = {
            "UpperArm_L": (1.8, -1.2, -0.8),
            "Forearm_L":  (2.0, 0.0, -1.0),
            "UpperArm_R": (-2.4, 1.2, 0.8),
            "Forearm_R":  (1.5, 0.0, 1.0),
        }
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.26, fwd_l=-0.52, back_r=0.40), {
            "_GROUND": 0.0,
            # Braced sniper profile aiming crossbow DEAD LEVEL straight forward at shoulder height!
            "Pelvis": (8.0, 0.0, -16.0),
            "Spine":  (6.0, 0.0, -8.0),
            "Chest":  (4.0, 0.0, -8.0),
            "Head":   (-8.0, 4.0, 30.0),
            ("DIR", "UpperArm_R"): (-0.56, -0.68, -0.47),
            ("DIR", "Forearm_R"):  (0.76, -0.62, 0.20),
            ("DIR", "Hand_R"):     (0.78, -0.62, 0.04),
            ("DIR", "UpperArm_L"): (0.26, -0.86, -0.44),
            ("DIR", "Forearm_L"):  (-0.68, -0.72, 0.12),
            ("DIR", "Hand_L"):     (-0.68, -0.72, 0.12),
            "Cloak_Back": (10.0, 0.0, -6.0),
        })
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.02 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (3.0, 0.0, -4.0), "Spine": (2.0, 0.0, -4.0), "Chest": (2.0, 0.0, -4.0), "Head": (4.0, 2.0, 6.0),
                "UpperArm_L": (-3.0, 0.0, 0.0), "UpperArm_R": (-3.0, 0.0, 0.0),
                "Cloak_Back": (8.0, 0.0, -4.0),
            }),
            (10, {
                # Braced sharp BOLT SHOT recoil (crossbow kicks briskly ~10° up, cloak flying back!)
                ("LOC", "Pelvis"): (0.0, 0.09 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (-5.0, 0.0, -4.0), "Spine": (-9.0, 0.0, -4.0), "Chest": (-10.0, 0.0, -4.0), "Head": (8.0, 0.0, 6.0),
                "Thigh_L": (-8.0, 0.0, 0.0), "Shin_L": (10.0, 0.0, 0.0),
                "UpperArm_L": (-10.0, 2.0, 1.0), "Forearm_L": (-5.0, 0.0, 0.0),
                "UpperArm_R": (-10.0, -2.0, 1.0), "Forearm_R": (-5.0, 0.0, 0.0),
                "Cloak_Back": (22.0, 0.0, 6.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, 0.02 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (2.0, 0.0, 0.0), "Chest": (2.0, 0.0, 0.0),
                "UpperArm_L": (-3.0, 0.0, 0.0), "UpperArm_R": (-3.0, 0.0, 0.0),
                "Cloak_Back": (10.0, 0.0, 0.0),
            }),
            (20, {}),
        ]
        custom_cast = [
            (0, {}),
            (7, {
                "_GROUND": 0.0,
                "Spine": (-8, 0, 0), "Chest": (-10, 0, 0), "Head": (-10, 0, 0),
                "UpperArm_L": (-12, 4, 2), "UpperArm_R": (-12, -4, -2),
                "Cloak_Back": (16, 0, 0),
            }),
            (13, {
                ("LOC", "Pelvis"): (0.0, -0.04 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (-4, 0, 0), "Chest": (-6, 0, 0),
                "UpperArm_L": (-16, 6, 4), "UpperArm_R": (-16, -6, -4),
                "Cloak_Back": (20, 0, 0),
            }),
            (22, {}),
        ]
        custom_use_item = [
            (0, {}),
            (7, {
                "_GROUND": 0.0,
                "Spine": (4, 2, 4), "Chest": (4, 2, 4), "Head": (6, 2, 6),
                ("DIR", "UpperArm_L"): (0.25, -0.78, -0.57),
                ("DIR", "Forearm_L"):  (-0.42, -0.25, 0.87),
            }),
            (14, {
                "_GROUND": 0.0,
                "Spine": (-6, -2, -4), "Chest": (-8, -2, -4), "Head": (-16, -2, 4),
                ("DIR", "UpperArm_L"): (0.22, -0.82, -0.52),
                ("DIR", "Forearm_L"):  (-0.45, -0.20, 0.87),
            }),
            (24, {}),
        ]
        custom_throw = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4, 0, -14), "Spine": (-6, -4, -12), "Chest": (-8, -4, -14),
                ("DIR", "UpperArm_L"): (0.55, 0.50, 0.67),
                ("DIR", "Forearm_L"):  (0.25, 0.15, 0.96),
            }),
            (10, {
                ("LOC", "Pelvis"): (0.0, -0.10 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8, 0, 14), "Spine": (10, 4, 12), "Chest": (12, 4, 14),
                ("DIR", "UpperArm_L"): (0.20, -0.96, -0.14),
                ("DIR", "Forearm_L"):  (-0.05, -0.96, -0.26),
            }),
            (18, {}),
        ]

    # ------------------------------------------------------------------
    # 3. HOLLOW ABBEY PENITENT (Plate 6 Col 3)
    # ------------------------------------------------------------------
    elif name == "enemy_abbey_penitent":
        core_style = "sword_right"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            "Pelvis": (-2.0, 0.0, 0.0),
            "Spine":  (2.0, 0.0, 0.0),
            "Chest":  (4.0, 0.0, 0.0),
            "Head":   (12.0, 0.0, -2.0),  # Somber bowed vigil!
            # Kite shield lowered vertically alongside left thigh/hip!
            ("DIR", "UpperArm_L"): (0.22, 0.06, -0.97),
            ("DIR", "Forearm_L"):  (0.24, -0.74, -0.63, -8.0),
            ("DIR", "Hand_L"):     (0.22, -0.76, -0.61),
            # Glowing violet chain-flail hanging peacefully DOWN-OUTWARD beside right thigh!
            ("DIR", "UpperArm_R"): (-0.26, 0.06, -0.96),
            ("DIR", "Forearm_R"):  (-0.28, -0.28, -0.92),
            ("DIR", "Hand_R"):     (-0.34, -0.72, -0.60, -15.0),
            "Cloak_Back": (2.0, 0.0, 0.0),
        })
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.28, fwd_l=-0.54, back_r=0.42), {
            "_GROUND": 0.0,
            "Pelvis": (10.0, 0.0, -12.0),
            "Spine":  (8.0, -2.0, -6.0),
            "Chest":  (6.0, -2.0, -6.0),
            "Head":   (-14.0, 0.0, 20.0),
            # Kite shield hoisted vertically & defensively across left front!
            ("DIR", "UpperArm_L"): (0.42, -0.70, -0.58),
            ("DIR", "Forearm_L"):  (-0.10, -0.98, 0.14, 34.0),
            ("DIR", "Hand_L"):     (-0.10, -0.98, 0.14),
            # Flail arm pulled back-outward ready to toll & strike!
            ("DIR", "UpperArm_R"): (-0.80, 0.18, -0.57),
            ("DIR", "Forearm_R"):  (-0.62, -0.62, 0.48),
            ("DIR", "Hand_R"):     (-0.44, -0.76, 0.48),
            "Cloak_Back": (8.0, 0.0, -6.0),
        })
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (-2.0, 0.0, 26.0), "Spine": (-10.0, 4.0, 16.0), "Chest": (-12.0, 5.0, 20.0), "Head": (4.0, 0.0, -34.0),
                ("DIR", "UpperArm_R"): (-0.64, 0.22, 0.74),
                ("DIR", "Forearm_R"):  (-0.30, -0.14, 0.94),
                ("DIR", "Hand_R"):     (-0.22, -0.24, 0.95),
                ("DIR", "UpperArm_L"): (0.36, -0.78, -0.51),
                ("DIR", "Forearm_L"):  (-0.18, -0.96, 0.18, 30.0),
                "Cloak_Back": (10.0, 2.0, 10.0),
            }),
            (10, {
                # Sweeping overhead-to-forward TOLLING FLAIL slam (Plate 6 bottom-right — huge blazing arc, zero cloak flip!)
                ("LOC", "Pelvis"): (0.0, -0.15 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (10.0, 0.0, -18.0), "Spine": (10.0, -4.0, -14.0), "Chest": (8.0, -4.0, -16.0), "Head": (-18.0, 0.0, 34.0),
                ("DIR", "Thigh_L"): (0.20, -0.72, -0.66), ("DIR", "Shin_L"): (0.12, 0.08, -0.99),
                ("DIR", "Thigh_R"): (-0.24, 0.30, -0.92), ("DIR", "Shin_R"): (-0.18, 0.54, -0.82),
                # Right arm swept HIGH-OUTWARD-FORWARD whipping glowing violet censer in wide unobstructed arc!
                ("DIR", "UpperArm_R"): (-0.74, -0.32, 0.59),
                ("DIR", "Forearm_R"):  (-0.62, -0.56, 0.55),
                ("DIR", "Hand_R"):     (-0.50, -0.76, 0.42),
                ("DIR", "UpperArm_L"): (0.50, -0.46, -0.73),
                ("DIR", "Forearm_L"):  (0.14, -0.92, -0.36, 22.0),
                "Cloak_Back": (8.0, -4.0, -10.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (6.0, -2.0, -8.0), "Chest": (6.0, -2.0, -8.0),
                ("DIR", "UpperArm_R"): (-0.24, -0.82, -0.52),
                ("DIR", "Forearm_R"):  (0.08, -0.76, -0.64),
                "Cloak_Back": (8.0, 0.0, -6.0),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 4. COVEN TORCH-ACOLYTE (Plate 7 Col 1)
    # ------------------------------------------------------------------
    elif name == "enemy_coven_acolyte":
        core_style = "sword_right"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            "Pelvis": (-1.0, 0.0, 0.0),
            "Spine":  (-1.0, 0.0, 0.0),
            "Chest":  (0.0, 0.0, 0.0),
            "Head":   (4.0, 0.0, 0.0),
            # Sickle hanging LOW at right side!
            ("DIR", "UpperArm_R"): (-0.22, 0.04, -0.97),
            ("DIR", "Forearm_R"):  (-0.18, -0.26, -0.95),
            ("DIR", "Hand_R"):     (-0.24, -0.48, -0.84),
            # Glowing violet lantern hanging LOW & PLUMB VERTICAL at left side!
            ("DIR", "UpperArm_L"): (0.26, 0.04, -0.96),
            ("DIR", "Forearm_L"):  (0.20, -0.32, -0.93),
            ("DIR", "Hand_L"):     (0.20, -0.98, 0.04),  # 100% plumb vertical hanging lantern!
            "Cloak_Back": (2.0, 0.0, 0.0),
        })
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.28, fwd_l=-0.52, back_r=0.40), {
            "_GROUND": 0.0,
            "Pelvis": (10.0, 0.0, -14.0),
            "Spine":  (8.0, -2.0, -6.0),
            "Chest":  (6.0, -2.0, -8.0),
            "Head":   (-14.0, 0.0, 22.0),
            # Left arm hoisting glowing violet lantern HIGH FORWARD — plumb vertical!
            ("DIR", "UpperArm_L"): (0.36, -0.84, 0.40),
            ("DIR", "Forearm_L"):  (0.22, -0.86, 0.46),
            ("DIR", "Hand_L"):     (0.18, -0.98, -0.06),
            # Right arm cocked back & wide with curved sickle!
            ("DIR", "UpperArm_R"): (-0.80, 0.14, -0.58),
            ("DIR", "Forearm_R"):  (-0.60, -0.72, 0.35),
            ("DIR", "Hand_R"):     (-0.44, -0.84, 0.32),
            "Cloak_Back": (8.0, 0.0, -6.0),
        })
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, 24.0), "Spine": (-8.0, 4.0, 16.0), "Chest": (-10.0, 4.0, 18.0), "Head": (4.0, 0.0, -32.0),
                ("DIR", "UpperArm_R"): (-0.82, 0.40, 0.41),
                ("DIR", "Forearm_R"):  (-0.54, 0.10, 0.84),
                ("DIR", "Hand_R"):     (-0.44, -0.10, 0.89),
                ("DIR", "UpperArm_L"): (0.34, -0.86, 0.38),
                ("DIR", "Forearm_L"):  (0.22, -0.88, 0.42),
                ("DIR", "Hand_L"):     (0.18, -0.98, -0.06),
                "Cloak_Back": (10.0, 2.0, 10.0),
            }),
            (10, {
                # Lunging SICKLE HEX slash (Plate 7 bottom-left — wide unobstructed sickle arc, plumb hanging lantern, draped cloak!)
                ("LOC", "Pelvis"): (0.0, -0.16 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, -18.0), "Spine": (8.0, -3.0, -12.0), "Chest": (6.0, -3.0, -14.0), "Head": (-16.0, 0.0, 34.0),
                ("DIR", "Thigh_L"): (0.20, -0.72, -0.66), ("DIR", "Shin_L"): (0.12, 0.08, -0.99),
                ("DIR", "Thigh_R"): (-0.22, 0.32, -0.92), ("DIR", "Shin_R"): (-0.16, 0.54, -0.82),
                ("DIR", "UpperArm_R"): (-0.88, -0.18, 0.44),
                ("DIR", "Forearm_R"):  (-0.80, -0.46, 0.38),
                ("DIR", "Hand_R"):     (-0.62, -0.70, 0.35),
                ("DIR", "UpperArm_L"): (0.44, -0.82, -0.36),
                ("DIR", "Forearm_L"):  (0.32, -0.86, -0.39),
                ("DIR", "Hand_L"):     (0.28, -0.95, 0.14),
                "Cloak_Back": (-14.0, -3.0, -6.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (6.0, -2.0, -8.0), "Chest": (6.0, -2.0, -8.0),
                ("DIR", "UpperArm_R"): (-0.28, -0.82, -0.50),
                ("DIR", "Forearm_R"):  (0.14, -0.76, -0.63),
                ("DIR", "Hand_L"):     (0.18, -0.98, -0.06),
                "Cloak_Back": (8.0, 0.0, -6.0),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 5. BLACK HEARTH WITCH (Plate 7 Col 2)
    # ------------------------------------------------------------------
    elif name == "enemy_coven_witch":
        core_style = "staff_l"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            "Pelvis": (-1.0, 0.0, 2.0),
            "Spine":  (2.0, 0.0, 0.0),
            "Chest":  (2.0, 0.0, -2.0),
            "Head":   (6.0, 2.0, -6.0),
            # Crescent-moon staff planted vertically on ground in left hand!
            ("DIR", "UpperArm_L"): (0.28, -0.04, -0.96),
            ("DIR", "Forearm_L"):  (0.08, -0.78, -0.62),
            ("DIR", "Hand_L"):     (0.06, -0.78, -0.62),
            # Right arm lowered calmly to hip/waist (NO battle hex orb!)
            ("DIR", "UpperArm_R"): (-0.20, 0.08, -0.98),
            ("DIR", "Forearm_R"):  (-0.10, -0.24, -0.97),
            ("DIR", "Hand_R"):     (-0.08, -0.26, -0.96),
            ("SCALE", "MagicFX_R"): (0.001, 0.001, 0.001),
            "Cloak_Back": (2.0, 0.0, 0.0),
        })
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.26, fwd_l=-0.44, back_r=0.38), {
            "_GROUND": 0.0,
            "Pelvis": (6.0, 0.0, 14.0),
            "Spine":  (4.0, 2.0, 10.0),
            "Chest":  (2.0, 2.0, 12.0),
            "Head":   (-8.0, -2.0, -28.0),
            # Moon staff lifted slightly aloft & angled dynamically outward!
            ("DIR", "UpperArm_L"): (0.50, -0.18, -0.85),
            ("DIR", "Forearm_L"):  (0.24, -0.84, -0.49),
            ("DIR", "Hand_L"):     (0.28, -0.84, -0.46, -18.0),
            # Right arm outstretched channeling bright violet hex orb!
            ("DIR", "UpperArm_R"): (-0.74, -0.54, 0.40),
            ("DIR", "Forearm_R"):  (-0.66, -0.70, 0.27),
            ("DIR", "Hand_R"):     (-0.46, -0.86, 0.22),
            ("SCALE", "MagicFX_R"): (1.0, 1.0, 1.0),
            "Cloak_Back": (8.0, 2.0, 4.0),
        })
        custom_cast = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, 20.0), "Spine": (-6.0, 4.0, 12.0), "Chest": (-8.0, 4.0, 14.0), "Head": (-6.0, 0.0, -32.0),
                ("DIR", "UpperArm_R"): (-0.54, -0.48, -0.69),
                ("DIR", "Forearm_R"):  (0.18, -0.92, 0.35),
                ("DIR", "Hand_R"):     (0.10, -0.96, 0.26),
                ("SCALE", "MagicFX_R"): (1.12, 1.12, 1.12),
                "Cloak_Back": (10.0, 2.0, 8.0),
            }),
            (12, {
                # BLIGHT HEX — leaning forward thrusting right hand out unleashing blazing hex (Plate 7 bottom-center!)
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, -10.0), "Spine": (8.0, -2.0, -8.0), "Chest": (8.0, -2.0, -10.0), "Head": (-16.0, 0.0, 24.0),
                ("DIR", "Thigh_L"): (0.18, -0.68, -0.71), ("DIR", "Shin_L"): (0.10, 0.08, -0.99),
                ("DIR", "Thigh_R"): (-0.22, 0.28, -0.93), ("DIR", "Shin_R"): (-0.16, 0.50, -0.85),
                # Right arm thrust boldly forward-outward in crisp silhouette!
                ("DIR", "UpperArm_R"): (-0.42, -0.90, 0.14),
                ("DIR", "Forearm_R"):  (-0.36, -0.92, 0.14),
                ("DIR", "Hand_R"):     (-0.32, -0.94, 0.14),
                ("SCALE", "MagicFX_R"): (1.30, 1.30, 1.30),
                # Crescent moon staff angled cleanly up-outward beside left shoulder (clear of hood!)
                ("DIR", "UpperArm_L"): (0.58, -0.06, -0.81),
                ("DIR", "Forearm_L"):  (0.28, -0.80, -0.53),
                ("DIR", "Hand_L"):     (0.24, -0.84, -0.49, -12.0),
                "Cloak_Back": (8.0, -3.0, -6.0),
            }),
            (17, {
                ("LOC", "Pelvis"): (0.0, -0.06 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (5.0, -2.0, -5.0), "Chest": (5.0, -2.0, -5.0),
                ("SCALE", "MagicFX_R"): (1.05, 1.05, 1.05),
                "Cloak_Back": (8.0, 0.0, -4.0),
            }),
            (22, {}),
        ]
        custom_attack = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, 18.0), "Spine": (-6.0, 2.0, 12.0), "Chest": (-8.0, 2.0, 14.0),
                ("DIR", "UpperArm_R"): (-0.64, -0.35, 0.68),
                ("DIR", "Forearm_R"):  (-0.36, -0.68, 0.64),
                ("SCALE", "MagicFX_R"): (1.18, 1.18, 1.18),
                "Cloak_Back": (8.0, 2.0, 6.0),
            }),
            (11, {
                ("LOC", "Pelvis"): (0.0, -0.12 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, -12.0), "Spine": (8.0, -3.0, -10.0), "Chest": (10.0, -3.0, -12.0), "Head": (-14.0, 0.0, 24.0),
                ("DIR", "UpperArm_R"): (-0.34, -0.93, 0.14),
                ("DIR", "Forearm_R"):  (-0.28, -0.95, 0.12),
                ("SCALE", "MagicFX_R"): (1.25, 1.25, 1.25),
                "Cloak_Back": (10.0, -2.0, -8.0),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (4.0, 0.0, -4.0), "Chest": (4.0, 0.0, -4.0),
                "Cloak_Back": (6.0, 0.0, -4.0),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 6. MASTER CORVIN — WARLOCK BOSS (Plate 7 Col 3)
    # ------------------------------------------------------------------
    elif name == "enemy_coven_warlock":
        core_style = "staff_r"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            "Pelvis": (-2.0, 0.0, 0.0),
            "Spine":  (-2.0, 0.0, 0.0),
            "Chest":  (-2.0, 0.0, 0.0),
            "Head":   (-2.0, 0.0, 0.0),
            # Tall violet ritual staff poised upright resting on ground in right hand!
            ("DIR", "UpperArm_R"): (-0.34, -0.16, -0.93),
            ("DIR", "Forearm_R"):  (-0.22, -0.92, -0.32),
            ("DIR", "Hand_R"):     (-0.22, -0.92, -0.32),
            # Left arm lowered relaxed & aristocratic to hip/belt (NO battle casting flame!)
            ("DIR", "UpperArm_L"): (0.20, 0.06, -0.98),
            ("DIR", "Forearm_L"):  (0.08, -0.22, -0.97),
            ("DIR", "Hand_L"):     (0.06, -0.24, -0.97),
            ("SCALE", "MagicFX_L"): (0.001, 0.001, 0.001),
            "Cloak_Back": (2.0, 0.0, 0.0),
        })
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.28, fwd_l=-0.38, back_r=0.36), {
            "_GROUND": 0.0,
            "Pelvis": (6.0, 0.0, -10.0),
            "Spine":  (4.0, -2.0, -6.0),
            "Chest":  (2.0, -2.0, -6.0),
            "Head":   (-8.0, 0.0, 18.0),
            # Ritual staff angled cleanly outward-upward clear of robes!
            ("DIR", "UpperArm_R"): (-0.72, -0.22, -0.66),
            ("DIR", "Forearm_R"):  (-0.48, -0.82, 0.30),
            ("DIR", "Hand_R"):     (-0.44, -0.86, 0.24, 16.0),
            # Left hand raised forward-outward cradling blazing violet arcane fire!
            ("DIR", "UpperArm_L"): (0.70, -0.50, 0.51),
            ("DIR", "Forearm_L"):  (0.58, -0.74, 0.34),
            ("DIR", "Hand_L"):     (0.46, -0.84, 0.29),
            ("SCALE", "MagicFX_L"): (1.0, 1.0, 1.0),
            "Cloak_Back": (8.0, -2.0, -6.0),
        })
        custom_cast = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (6.0, 0.0, 0.0), "Spine": (6.0, 0.0, 0.0), "Chest": (4.0, 0.0, 0.0), "Head": (6.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.48, -0.62, -0.62),
                ("DIR", "Forearm_L"):  (-0.10, -0.92, 0.38),
                ("DIR", "UpperArm_R"): (-0.54, -0.42, -0.73),
                ("DIR", "Forearm_R"):  (-0.24, -0.92, -0.31),
                ("SCALE", "MagicFX_L"): (1.12, 1.12, 1.12),
                "Cloak_Back": (10.0, 0.0, 0.0),
            }),
            (12, {
                # SEVENTH BEACON — raising BOTH arms wide & skyward, staff held tall & diagonal outward (NEVER across antlers!)
                "_GROUND": 0.0,
                ("DIR", "Thigh_L"): (0.24, -0.16, -0.96), ("DIR", "Shin_L"): (0.16, 0.06, -0.98),
                ("DIR", "Thigh_R"): (-0.24, -0.16, -0.96), ("DIR", "Shin_R"): (-0.16, 0.06, -0.98),
                "Pelvis": (-4.0, 0.0, 0.0), "Spine": (-8.0, 0.0, 0.0), "Chest": (-10.0, 0.0, 0.0), "Head": (-12.0, 0.0, 0.0),
                ("DIR", "UpperArm_R"): (-0.82, -0.18, 0.54),
                ("DIR", "Forearm_R"):  (-0.56, -0.44, 0.70),
                # Keep Hand_R near vertical-staff wrist angle so hoisting arm raises tall staff cleanly skyward-outward!
                ("DIR", "Hand_R"):     (-0.34, -0.93, -0.10, 18.0),
                ("DIR", "UpperArm_L"): (0.80, -0.22, 0.56),
                ("DIR", "Forearm_L"):  (0.56, -0.34, 0.75),
                ("DIR", "Hand_L"):     (0.48, -0.38, 0.79),
                ("SCALE", "MagicFX_L"): (1.32, 1.32, 1.32),
                "Cloak_Back": (14.0, 0.0, 0.0),
            }),
            (17, {
                "_GROUND": 0.0,
                "Spine": (-4.0, 0.0, 0.0), "Chest": (-4.0, 0.0, 0.0),
                ("DIR", "UpperArm_L"): (0.72, -0.36, 0.59),
                ("DIR", "Forearm_L"):  (0.56, -0.58, 0.59),
                ("SCALE", "MagicFX_L"): (1.10, 1.10, 1.10),
                "Cloak_Back": (10.0, 0.0, 0.0),
            }),
            (22, {}),
        ]
        custom_attack = [
            (0, {}),
            (6, {
                ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (2.0, 0.0, -16.0), "Spine": (-6.0, -3.0, -12.0), "Chest": (-8.0, -4.0, -14.0),
                ("DIR", "UpperArm_L"): (0.76, -0.22, 0.61),
                ("DIR", "Forearm_L"):  (0.54, -0.58, 0.61),
                ("SCALE", "MagicFX_L"): (1.18, 1.18, 1.18),
                "Cloak_Back": (8.0, -2.0, -6.0),
            }),
            (11, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, 14.0), "Spine": (10.0, 4.0, 12.0), "Chest": (10.0, 4.0, 14.0), "Head": (-14.0, 0.0, -24.0),
                ("DIR", "UpperArm_L"): (0.28, -0.95, 0.14),
                ("DIR", "Forearm_L"):  (0.18, -0.98, 0.12),
                ("SCALE", "MagicFX_L"): (1.26, 1.26, 1.26),
                "Cloak_Back": (12.0, 2.0, 8.0),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 7. CATACOMB GHOUL (Plate 9 Col 2)
    # ------------------------------------------------------------------
    elif name == "enemy_crypt_ghoul":
        core_style = "stealth"
        explore_base = {
            "_GROUND": 0.0,
            # Deep creeping graveyard lurk — crouched quietly low near stone floor, head peering forward!
            "Pelvis": (8.0, 0.0, 0.0),
            "Spine":  (8.0, 0.0, 0.0),
            "Chest":  (6.0, 0.0, 0.0),
            "Head":   (-22.0, 0.0, 8.0),  # Eyes peering menacingly forward!
            "Thigh_L": (-6.0, 4.0, 0.0), "Shin_L": (8.0, 0.0, 0.0),
            "Thigh_R": (-6.0, -4.0, 0.0), "Shin_R": (8.0, 0.0, 0.0),
            ("DIR", "UpperArm_R"): (-0.34, 0.14, -0.93),
            ("DIR", "Forearm_R"):  (0.08, -0.40, -0.91),
            ("DIR", "Hand_R"):     (0.05, -0.52, -0.85),
            ("DIR", "UpperArm_L"): (0.38, 0.12, -0.92),
            ("DIR", "Forearm_L"):  (-0.08, -0.48, -0.87),
            ("DIR", "Hand_L"):     (-0.06, -0.58, -0.81),
        }
        combat_base = {
            "_GROUND": 0.0,
            # Coiled feral snarl — torso pitched UP & arched, elbows BENT predator-style, claws forward!
            ("DIR", "Thigh_L"): (0.32, -0.60, -0.73),
            ("DIR", "Shin_L"):  (0.14, 0.22, -0.97),
            ("DIR", "Thigh_R"): (-0.32, -0.42, -0.85),
            ("DIR", "Shin_R"):  (-0.14, 0.34, -0.93),
            "Pelvis": (-14.0, 0.0, -10.0),
            "Spine":  (-16.0, -2.0, -6.0),
            "Chest":  (-12.0, -2.0, -6.0),
            "Head":   (8.0, -4.0, 16.0),
            # Predator coiled bent arms (Plate 9 middle-col2 — BOTH claws lifted & menacingly framed!)
            ("DIR", "UpperArm_L"): (0.78, -0.22, -0.59),
            ("DIR", "Forearm_L"):  (0.24, -0.95, 0.18),
            ("DIR", "Hand_L"):     (0.18, -0.96, 0.18),
            ("DIR", "UpperArm_R"): (-0.80, -0.24, -0.55),
            ("DIR", "Forearm_R"):  (-0.24, -0.94, 0.24),
            ("DIR", "Hand_R"):     (-0.18, -0.96, 0.22),
        }
        custom_attack = [
            (0, {}),
            (4, {
                ("LOC", "Pelvis"): (0.0, 0.08 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, -14.0), "Spine": (6.0, -4.0, -12.0), "Chest": (4.0, -4.0, -12.0),
                ("DIR", "UpperArm_L"): (0.74, 0.42, 0.52),
                ("DIR", "Forearm_L"):  (0.38, -0.68, 0.62),
                ("DIR", "UpperArm_R"): (-0.74, 0.42, 0.52),
                ("DIR", "Forearm_R"):  (-0.38, -0.68, 0.62),
            }),
            (9, {
                # Explosive leaping dual-claw REND CLAWS lunge (Plate 9 bottom-col2 — BOTH claws slashing dynamically!)
                ("LOC", "Pelvis"): (0.0, -0.20 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (10.0, 0.0, 16.0), "Spine": (10.0, 4.0, 14.0), "Chest": (8.0, 4.0, 16.0), "Head": (-14.0, 0.0, -20.0),
                ("DIR", "Thigh_L"): (0.24, -0.76, -0.60), ("DIR", "Shin_L"): (0.10, 0.14, -0.98),
                ("DIR", "Thigh_R"): (-0.28, 0.24, -0.93), ("DIR", "Shin_R"): (-0.16, 0.56, -0.81),
                ("DIR", "UpperArm_R"): (-0.84, -0.34, 0.42),
                ("DIR", "Forearm_R"):  (-0.46, -0.88, 0.12),
                ("DIR", "Hand_R"):     (-0.32, -0.93, 0.16),
                ("DIR", "UpperArm_L"): (0.68, -0.68, -0.26),
                ("DIR", "Forearm_L"):  (0.14, -0.98, -0.14),
                ("DIR", "Hand_L"):     (0.08, -0.96, -0.24),
            }),
            (14, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8.0, 0.0, -14.0), "Spine": (8.0, -4.0, -14.0), "Chest": (8.0, -4.0, -14.0),
                ("DIR", "UpperArm_R"): (-0.42, -0.82, -0.38),
                ("DIR", "Forearm_R"):  (0.24, -0.88, -0.40),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 8. RISEN ROMAN MINER (Plate 9 Col 3)
    # ------------------------------------------------------------------
    elif name == "enemy_skeletal_miner":
        core_style = "sword_right"
        explore_base = core.compose_poses(_upright_legs(), {
            "_GROUND": 0.0,
            # Eerily upright skeletal sentry — spine tall & straight!
            "Pelvis": (-8.0, 0.0, 0.0),
            "Spine":  (-6.0, 0.0, 0.0),
            "Chest":  (-6.0, 0.0, 0.0),
            "Head":   (12.0, 0.0, 0.0),
            # BOTH skeletal hands lowered cleanly IN FRONT OF apron at WAIST/HIP height holding pickaxe diagonally!
            ("DIR", "UpperArm_R"): (-0.26, -0.34, -0.90),
            ("DIR", "Forearm_R"):  (0.38, -0.88, -0.28),
            ("DIR", "Hand_R"):     (0.54, -0.82, 0.16),
            ("DIR", "UpperArm_L"): (0.26, -0.34, -0.90),
            ("DIR", "Forearm_L"):  (-0.46, -0.84, -0.28),
            ("DIR", "Hand_L"):     (-0.46, -0.84, -0.28),
        })
        custom_fidget = {
            "UpperArm_L": (1.8, -1.2, -0.8),
            "Forearm_L":  (2.0, 0.0, -1.0),
            "UpperArm_R": (-2.4, 1.2, 0.8),
            "Forearm_R":  (1.5, 0.0, 1.0),
        }
        combat_base = core.compose_poses(_combat_crouch_legs(wide=0.28, fwd_l=-0.52, back_r=0.40), {
            "_GROUND": 0.0,
            # Hunched aggressive combat guard — BOTH hands gripping pickaxe cocked back diagonally!
            "Pelvis": (10.0, 0.0, 16.0),
            "Spine":  (10.0, 3.0, 10.0),
            "Chest":  (8.0, 3.0, 10.0),
            "Head":   (-18.0, -2.0, -32.0),
            ("DIR", "UpperArm_R"): (-0.70, -0.22, -0.68),
            ("DIR", "Forearm_R"):  (0.28, -0.76, 0.58),
            ("DIR", "Hand_R"):     (0.40, -0.78, 0.48),
            ("DIR", "UpperArm_L"): (0.12, -0.72, -0.68),
            ("DIR", "Forearm_L"):  (-0.78, -0.60, -0.18),
            ("DIR", "Hand_L"):     (-0.78, -0.60, -0.18),
        })
        custom_attack = [
            (0, {}),
            (5, {
                # High 2H overhead pickaxe wind-up!
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (-6.0, 0.0, 14.0), "Spine": (-12.0, 3.0, 12.0), "Chest": (-14.0, 4.0, 14.0), "Head": (10.0, 0.0, -24.0),
                ("DIR", "UpperArm_R"): (-0.42, -0.20, 0.89),
                ("DIR", "Forearm_R"):  (0.32, -0.35, 0.88),
                ("DIR", "Hand_R"):     (0.42, -0.40, 0.81),
                ("DIR", "UpperArm_L"): (0.36, -0.35, 0.86),
                ("DIR", "Forearm_L"):  (-0.42, -0.40, 0.81),
                ("DIR", "Hand_L"):     (-0.42, -0.40, 0.81),
            }),
            (10, {
                # Fierce 2H SILVER VEIN CLEAVE — exact Plate 9 Col 3 Row 3: heavy curved iron pick head smashing DOWN-FORWARD onto the stones ahead of his feet while both hands grip the wooden haft back/up!
                ("LOC", "Pelvis"): (0.0, -0.18 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (22.0, 0.0, 20.0), "Spine": (16.0, 2.0, 12.0), "Chest": (14.0, 2.0, 12.0), "Head": (-34.0, 0.0, -32.0),
                ("DIR", "Thigh_L"): (0.28, -0.74, -0.61), ("DIR", "Shin_L"): (0.12, 0.14, -0.98),
                ("DIR", "Thigh_R"): (-0.28, 0.24, -0.93), ("DIR", "Shin_R"): (-0.18, 0.50, -0.85),
                ("DIR", "UpperArm_R"): (0.20, -0.46, -0.86),
                ("DIR", "Forearm_R"):  (0.46, -0.56, -0.69),
                # Drives the heavy curved iron pickaxe HEAD cleanly DOWN-AND-FORWARD in the vertical cleave plane!
                ("DIR", "Hand_R"):     (0.52, 0.72, -0.46, 20.0),
                ("DIR", "UpperArm_L"): (0.14, -0.34, -0.93),
                ("DIR", "Forearm_L"):  (-0.78, -0.60, -0.18),
                ("DIR", "Hand_L"):     (-0.78, -0.60, -0.18),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (8.0, -2.0, -10.0), "Chest": (8.0, -2.0, -10.0),
            }),
            (20, {}),
        ]

    # ------------------------------------------------------------------
    # 9. THE HOLLOW SHEPHERD — FINAL BOSS (Plate 9 Col 4)
    # ------------------------------------------------------------------
    elif name == "enemy_wicker_fiend":
        core_style = "sword_right"
        explore_base = {
            "_GROUND": 0.0,
            # Towering ominous dormant ancient effigy — eerily tall & straight, branch arms hanging straight DOWN!
            ("DIR", "Thigh_L"): (0.07, -0.02, -0.99),
            ("DIR", "Shin_L"):  (0.05,  0.02, -0.99),
            ("DIR", "Foot_L"):  (0.04, -0.99, -0.04),
            ("DIR", "Thigh_R"): (-0.07, -0.02, -0.99),
            ("DIR", "Shin_R"):  (-0.05,  0.02, -0.99),
            ("DIR", "Foot_R"):  (-0.04, -0.99, -0.04),
            "Pelvis": (-4.0, 0.0, 0.0),
            "Spine":  (-4.0, 0.0, 0.0),
            "Chest":  (-8.0, 0.0, 0.0),
            "Head":   (12.0, 0.0, 0.0),
            ("DIR", "UpperArm_L"): (0.20, 0.04, -0.98),
            ("DIR", "Forearm_L"):  (0.08, -0.10, -0.99),
            ("DIR", "Hand_L"):     (0.04, -0.12, -0.99),
            ("DIR", "UpperArm_R"): (-0.20, 0.04, -0.98),
            ("DIR", "Forearm_R"):  (-0.08, -0.10, -0.99),
            ("DIR", "Hand_R"):     (-0.04, -0.12, -0.99),
        }
        combat_base = {
            "_GROUND": 0.0,
            # Terrifying wide awakened boss crouch — knees heavy & wide, curved clawed branch arms wide & menacing!
            ("DIR", "Thigh_L"): (0.42, -0.56, -0.71),
            ("DIR", "Shin_L"):  (0.12, 0.14, -0.98),
            ("DIR", "Foot_L"):  (0.14, -0.99, -0.02),
            ("DIR", "Thigh_R"): (-0.42, -0.52, -0.75),
            ("DIR", "Shin_R"):  (-0.12, 0.18, -0.98),
            ("DIR", "Foot_R"):  (-0.14, -0.99, -0.02),
            "Pelvis": (10.0, 0.0, 0.0),
            "Spine":  (12.0, 0.0, 0.0),
            "Chest":  (14.0, 0.0, 0.0),
            "Head":   (-28.0, 0.0, 0.0),  # Amber eyes glaring straight out under antlers!
            ("DIR", "UpperArm_L"): (0.86, 0.10, -0.50),
            ("DIR", "Forearm_L"):  (0.36, -0.90, 0.24),
            ("DIR", "Hand_L"):     (0.24, -0.94, 0.24),
            ("DIR", "UpperArm_R"): (-0.86, 0.10, -0.50),
            ("DIR", "Forearm_R"):  (-0.36, -0.90, 0.24),
            ("DIR", "Hand_R"):     (-0.24, -0.94, 0.24),
        }
        custom_attack = [
            (0, {}),
            (5, {
                ("LOC", "Pelvis"): (0.0, 0.08 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (-14.0, 0.0, 12.0), "Spine": (-18.0, 4.0, 10.0), "Chest": (-20.0, 4.0, 12.0), "Head": (-10.0, 0.0, -16.0),
                ("DIR", "UpperArm_R"): (-0.64, 0.10, 0.76),
                ("DIR", "Forearm_R"):  (-0.32, -0.32, 0.89),
                ("DIR", "Hand_R"):     (-0.22, -0.40, 0.89),
                ("DIR", "UpperArm_L"): (0.68, 0.14, 0.72),
                ("DIR", "Forearm_L"):  (0.38, -0.28, 0.88),
                ("DIR", "Hand_L"):     (0.28, -0.35, 0.89),
            }),
            (10, {
                # Massive crashing HEARTHFIRE SLAM (Plate 9 bottom-right — stag skull framed proudly, right fist smashing ground, left claw curved fiery high!)
                ("LOC", "Pelvis"): (0.0, -0.20 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (12.0, 0.0, -14.0), "Spine": (14.0, -5.0, -12.0), "Chest": (14.0, -5.0, -14.0), "Head": (-34.0, 0.0, 22.0),
                ("DIR", "Thigh_L"): (0.36, -0.70, -0.62), ("DIR", "Shin_L"): (0.10, 0.10, -0.99),
                ("DIR", "Thigh_R"): (-0.34, -0.44, -0.83), ("DIR", "Shin_R"): (-0.14, 0.36, -0.92),
                ("DIR", "UpperArm_R"): (-0.32, -0.58, -0.75),
                ("DIR", "Forearm_R"):  (-0.10, -0.46, -0.88),
                ("DIR", "Hand_R"):     (-0.04, -0.36, -0.93),
                ("DIR", "UpperArm_L"): (0.84, 0.16, 0.52),
                ("DIR", "Forearm_L"):  (0.22, -0.44, 0.87),
                ("DIR", "Hand_L"):     (0.14, -0.50, 0.85),
            }),
            (15, {
                ("LOC", "Pelvis"): (0.0, -0.08 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (8.0, -2.0, -6.0), "Chest": (8.0, -2.0, -6.0),
                ("DIR", "UpperArm_R"): (-0.42, -0.64, -0.64),
                ("DIR", "Forearm_R"):  (-0.24, -0.72, -0.65),
            }),
            (20, {}),
        ]

    # Build ALL 10 dual-stance clips via upgraded char_rig_core engine!
    core.create_dual_stance_biped_animations(
        arm_obj,
        explore_base=explore_base,
        combat_base=combat_base,
        style=core_style,
        is_npc=False,
        bH=bH,
        ground_meshes=ground_meshes,
        scale_bones=scale_bones,
        custom_fidget=custom_fidget,
        custom_attack=custom_attack,
        custom_cast=custom_cast,
        custom_use_item=custom_use_item,
        custom_throw=custom_throw,
    )

    # Custom synced 2-handed walks for Crossbowman & Skeletal Miner so BOTH hands stay glued to weapon!
    if name in ("enemy_brigand_archer", "enemy_skeletal_miner"):
        _build_synced_2h_walk(arm_obj, "ExploreWalk", explore_base, bH, ground_meshes, stride_deg=22, is_combat=False, scale_bones=scale_bones)
        _build_synced_2h_walk(arm_obj, "CombatWalk",  combat_base,  bH, ground_meshes, stride_deg=24, is_combat=True,  scale_bones=scale_bones)

    # Clean flat-on-floor grounded Death for ALL 9 enemies (zero knee-sinking from inherited leg DIR locks!)
    _build_flat_grounded_death(
        arm_obj,
        combat_base=combat_base,
        lm=lm,
        ground_meshes=ground_meshes,
        scale_bones=scale_bones,
        is_crouched=(name == "enemy_crypt_ghoul"),
    )


def process_enemy(name: str, style: str):
    in_path = os.path.join(RAW_DIR, f"{name}.glb")
    out_path = os.path.join(OUT_DIR, f"{name}.glb")
    qa_path = os.path.join(QA_DIR, f"qa_{name}.png")

    meshes = core.import_raw_glb(in_path)
    kept, H, rem = strip_enemy_bases_and_ground(name, meshes)
    lm = measure_enemy_landmarks(name, kept, H)
    arm_obj = core.build_biped_armature(name, lm)
    scale_bones = add_enemy_magic_fx_bones(name, arm_obj, lm)
    assign_enemy_weights(name, kept, arm_obj, lm)
    merged = core.bake_vertex_colors_and_merge_skinned(kept, arm_obj, name)
    create_enemy_animations(name, style, arm_obj, lm, ground_meshes=merged, scale_bones=scale_bones)
    core.export_animated_glb(out_path, arm_obj, use_draco=True)

    clips = [tr.name for tr in arm_obj.animation_data.nla_tracks]
    sz = os.path.getsize(out_path)
    print(f"EXPORTED: {name}.glb | size={sz:,} B | stripped={rem} | meshes={len(merged)} | bH={lm['bH']:.2f} | clips={clips}")

    sig_clip, sig_frame = SIGNATURE_SAMPLE[name]
    # Note: CombatWalk uses frame 18 (identical loop pose to frame 0) so Blender 5.2 depsgraph
    # switches cleanly from ExploreWalk frame 0 -> CombatWalk frame 18!
    samples = [
        ("ExploreIdle", 16, "explore_idle"),
        ("CombatIdle",  11, "combat_idle"),
        (sig_clip, sig_frame, "signature"),
        ("ExploreWalk",  0, "explore_walk"),
        ("CombatWalk",  18, "combat_walk"),
        ("Hit",          3, "hit"),
        ("Death",       24, "death"),
    ]
    core.render_pose_tiles_and_sheet(
        arm_obj,
        out_sheet_png=qa_path,
        tiles_dir=TILES_DIR,
        prefix=name,
        samples=samples,
        title=name,
        tile_res=(420, 480),
    )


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
