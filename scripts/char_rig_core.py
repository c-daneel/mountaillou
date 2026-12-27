"""
MONTAILLOU: THE SEVEN HEARTHS — Core Character Base-Removal, Adaptive Skeletal Rigging
& Multi-Clip Animation Baking Library (Blender 5.2.1 -> glTF 2.0 SkinnedMesh + AnimationClips)

Key guarantees:
  1. Removes ONLY circular tabletop miniature bases (_BaseRim, _BaseTop, _BaseSlab, _BasePebble,
     _BaseTuft, _BaseSkull, _BaseFemur) — never touching held props like MerchantLanternBase or
     KeeperBeardBase or ClericCenser_BaseFoot.
  2. Grounds every character cleanly so feet/hooves/paws sit directly on z = 0.000.
  3. Fits an anatomical Armature directly to each character's sculpted proportions & limb positions.
  4. Assigns 100% rigid bone weights to weapons, shields, bows, staves, helmets, eyes, pauldrons,
     and boot soles (ZERO rubbery weapons or warped helmets!), and clean regional smooth weights
     (max 4 influences/vert) to organic body, robes, and cloaks (ZERO thigh-gluing or tearing!).
  5. Uses character-space quaternion projection (R_local = M_rest^-1 @ R_char @ M_rest) so every
     keyframe rotates consistently in character space (+X=Left, -Y=Forward, +Z=Up) regardless of
     each character's initial sculpted limb orientation!
  6. Bakes PBR vertex colors + ambient occlusion and merges into 1-2 low-draw-call SkinnedMeshes.
"""

import math
import os
import re
import struct
import zlib
import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

BASE_OBJ_RE = re.compile(r"_Base(Rim|Top|Slab|Pebble|Tuft|Skull|Femur)", re.IGNORECASE)

# Rigid prop/gear classification keywords
HEAD_RIGID_KW = (
    "helm", "hat", "hood", "cowl", "hair", "eye", "beard", "brow", "mask",
    "wimple", "veil", "crown", "horn", "skull", "ear", "jaw", "teeth", "fang",
    "nose", "visor", "crest", "mitre", "cap", "beret", "coif", "head",
)
WEAPON_L_KW = (
    "sword", "blade", "halberd", "axe", "hammer", "mace", "staff", "stave",
    "rod", "wand", "lantern", "censer", "monstrance", "crook", "pick", "pickaxe",
    "torch", "bow", "quiver_hand", "flail", "dagger_l", "dirk_l", "lute", "spoon",
    "basket", "scroll", "book", "bottle", "vial", "flask", "tankard", "mug",
    "pitchfork", "hoe", "scythe", "shears", "bell", "rosary",
)
SHIELD_R_KW = (
    "shield", "buckler", "dagger_r", "dirk_r", "arrow", "quiver_r",
)
BOOT_L_KW = ("bootfoot_l", "sole_l", "greave_l", "foot_l")
BOOT_R_KW = ("bootfoot_r", "sole_r", "greave_r", "foot_r")
CLOAK_KW = ("cape", "cloak", "mantle", "shroud", "wing")
SKIRT_KW = ("skirt", "robe", "cassock", "apron", "tabard", "mailskirt")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_raw_glb(glb_path: str):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    bpy.context.view_layer.update()
    # Apply parent transforms & clear empties so every mesh is in clean world coordinates
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    # Apply transforms directly into vertex positions
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def strip_tabletop_base_and_ground(meshes, keep_float_offset=0.0):
    """Delete circular tabletop base meshes and ground remaining figure cleanly at z = keep_float_offset."""
    removed = 0
    kept = []
    for o in list(meshes):
        nm = o.name
        is_base = bool(BASE_OBJ_RE.search(nm))
        if not is_base and nm.lower().endswith("_base"):
            is_base = True
        if is_base:
            bpy.data.objects.remove(o, do_unlink=True)
            removed += 1
        else:
            kept.append(o)

    # Measure lowest z & XY center of body (feet/torso)
    min_z = float("inf")
    max_z = float("-inf")
    for o in kept:
        for v in o.data.vertices:
            z = v.co.z
            if z < min_z:
                min_z = z
            if z > max_z:
                max_z = z

    if not math.isfinite(min_z):
        return kept, 1.5, removed

    dz = keep_float_offset - min_z
    for o in kept:
        for v in o.data.vertices:
            v.co.z += dz
        o.data.update()

    height = max_z - min_z
    return kept, height, removed


def obj_bbox(o):
    vs = o.data.vertices
    if not vs:
        return Vector((0, 0, 0)), Vector((0, 0, 0)), Vector((0, 0, 0))
    xs = [v.co.x for v in vs]
    ys = [v.co.y for v in vs]
    zs = [v.co.z for v in vs]
    mn = Vector((min(xs), min(ys), min(zs)))
    mx = Vector((max(xs), max(ys), max(zs)))
    return mn, mx, (mn + mx) * 0.5


def _is_human_body_mesh(name: str) -> bool:
    nl = name.lower()
    return (
        nl == "herobody"
        or nl.startswith("herobody.")
        or nl.startswith("female_v006")
        or nl.startswith("male_v008")
        or "geo-body" in nl
        or nl in ("body", "torso", "characterbody")
    )


def measure_biped_landmarks(meshes, H: float):
    """Detect exact 3D anatomical landmarks from the character's actual sculpted meshes."""
    # Prefer ONLY the actual human body mesh (NEVER ShieldBody, ScabbardBody, BasketBody!)
    body_objs = [o for o in meshes if _is_human_body_mesh(o.name)]
    if not body_objs:
        # Exclude wide shields/scabbards/weapons when falling back to largest body mesh
        non_prop = [o for o in meshes if not any(k in o.name.lower() for k in ("shield", "scabbard", "sword", "staff", "bow", "basket", "halberd", "crook", "wing"))]
        body_objs = sorted(non_prop or meshes, key=lambda o: len(o.data.vertices), reverse=True)[:2]

    all_body_pts = []
    for o in body_objs:
        for v in o.data.vertices:
            all_body_pts.append(v.co.copy())
    if not all_body_pts:
        for o in meshes:
            for v in o.data.vertices:
                all_body_pts.append(v.co.copy())

    body_max_z = max(p.z for p in all_body_pts)
    bH = max(0.75, body_max_z)  # anatomical head-to-foot height (ignoring tall staves/crests!)

    def band_mean(pts, z0, z1, x_filter=None, fallback=None):
        sel = [p for p in pts if z0 <= p.z <= z1 and (x_filter is None or x_filter(p.x))]
        if not sel:
            return fallback.copy() if fallback is not None else Vector((0, 0, (z0 + z1) * 0.5))
        s = Vector((0, 0, 0))
        for p in sel:
            s += p
        return s / len(sel)

    # Feet: check explicit BootFoot_L/R first, else lower 9% of body
    foot_l_objs = [o for o in meshes if any(k in o.name.lower() for k in BOOT_L_KW)]
    foot_r_objs = [o for o in meshes if any(k in o.name.lower() for k in BOOT_R_KW)]
    if foot_l_objs:
        _, _, fl = obj_bbox(foot_l_objs[0])
        foot_l = Vector((fl.x, fl.y, 0.04 * bH))
    else:
        foot_l = band_mean(all_body_pts, 0.0, 0.10 * bH, lambda x: x > 0.01, Vector((0.11 * bH, -0.02, 0.04 * bH)))
    if foot_r_objs:
        _, _, fr = obj_bbox(foot_r_objs[0])
        foot_r = Vector((fr.x, fr.y, 0.04 * bH))
    else:
        foot_r = band_mean(all_body_pts, 0.0, 0.10 * bH, lambda x: x < -0.01, Vector((-0.11 * bH, -0.02, 0.04 * bH)))

    # Clamp feet to sane bilateral separation & compute exact anatomical midline X from feet!
    if foot_l.x < 0.04:
        foot_l.x = 0.09 * bH
    if foot_r.x > -0.04:
        foot_r.x = -0.09 * bH
    mid_x = (foot_l.x + foot_r.x) * 0.5

    # Pelvis, Spine, Chest, Neck, Head — tightly centered on torso column (|x - mid_x| < 0.11*bH) so dense finger vertices NEVER skew pelvis!
    pelvis = band_mean(all_body_pts, 0.46 * bH, 0.56 * bH, lambda x: abs(x - mid_x) < 0.11 * bH, Vector((mid_x, -0.02, 0.51 * bH)))
    pelvis.x = mid_x
    spine = band_mean(all_body_pts, 0.58 * bH, 0.68 * bH, lambda x: abs(x - mid_x) < 0.11 * bH, Vector((mid_x, pelvis.y, 0.63 * bH)))
    spine.x = mid_x
    chest = band_mean(all_body_pts, 0.70 * bH, 0.80 * bH, lambda x: abs(x - mid_x) < 0.11 * bH, Vector((mid_x, pelvis.y, 0.75 * bH)))
    chest.x = mid_x
    neck = band_mean(all_body_pts, 0.81 * bH, 0.86 * bH, lambda x: abs(x - mid_x) < 0.09 * bH, Vector((mid_x, chest.y, 0.835 * bH)))
    head = band_mean(all_body_pts, 0.87 * bH, 0.99 * bH, lambda x: abs(x - mid_x) < 0.14 * bH, Vector((neck.x, neck.y, 0.92 * bH)))
    head_top = Vector((head.x, head.y, min(bH * 1.01, head.z + 0.12 * bH)))

    # Knees & Hips
    hip_l = Vector((mid_x + max(0.065 * bH, abs(foot_l.x - mid_x) * 0.52), pelvis.y, pelvis.z - 0.02 * bH))
    hip_r = Vector((mid_x - max(0.065 * bH, abs(foot_r.x - mid_x) * 0.52), pelvis.y, pelvis.z - 0.02 * bH))
    knee_l = band_mean(all_body_pts, 0.25 * bH, 0.34 * bH, lambda x: mid_x + 0.03 < x < foot_l.x + 0.10 * bH, (hip_l + foot_l) * 0.5 + Vector((0, -0.03, 0)))
    knee_r = band_mean(all_body_pts, 0.25 * bH, 0.34 * bH, lambda x: foot_r.x - 0.10 * bH < x < mid_x - 0.03, (hip_r + foot_r) * 0.5 + Vector((0, -0.03, 0)))

    # Shoulders, Elbows, Hands from outer body points on +X (L) and -X (R)
    sh_z = chest.z + 0.045 * bH
    sh_l = Vector((chest.x + 0.115 * bH, chest.y, sh_z))
    sh_r = Vector((chest.x - 0.115 * bH, chest.y, sh_z))

    # Find outermost arm points for L (+X) and R (-X) in arm height zone
    arm_pts_l = [p for p in all_body_pts if p.x > chest.x + 0.15 * bH and 0.38 * bH <= p.z <= 0.92 * bH]
    arm_pts_r = [p for p in all_body_pts if p.x < chest.x - 0.15 * bH and 0.38 * bH <= p.z <= 0.92 * bH]

    def fit_arm_chain(sh, pts, side_sgn):
        if len(pts) < 12:
            el = sh + Vector((side_sgn * 0.10 * bH, 0.01 * bH, -0.15 * bH))
            ha = el + Vector((side_sgn * 0.06 * bH, -0.12 * bH, -0.11 * bH))
            return el, ha
        # Sort by distance from shoulder; upper 45% -> elbow neighborhood, outermost 18% -> hand!
        pts_sorted = sorted(pts, key=lambda p: (p - sh).length)
        n = len(pts_sorted)
        mid_slice = pts_sorted[int(n * 0.36): max(int(n * 0.36) + 1, int(n * 0.58))]
        far_slice = pts_sorted[int(n * 0.82):]
        el = sum(mid_slice, Vector((0, 0, 0))) / len(mid_slice)
        ha = sum(far_slice, Vector((0, 0, 0))) / len(far_slice)
        # Ensure elbow and hand are cleanly separated from shoulder
        if (el - sh).length < 0.08 * bH:
            el = sh + Vector((side_sgn * 0.11 * bH, 0.0, -0.14 * bH))
        if (ha - el).length < 0.08 * bH:
            ha = el + Vector((side_sgn * 0.06 * bH, -0.11 * bH, -0.10 * bH))
        return el, ha

    elbow_l, hand_l = fit_arm_chain(sh_l, arm_pts_l, +1.0)
    elbow_r, hand_r = fit_arm_chain(sh_r, arm_pts_r, -1.0)

    # Check if character has a back cloak/cape
    cloak_objs = [o for o in meshes if any(k in o.name.lower() for k in CLOAK_KW)]
    cloak_tip = Vector((chest.x, chest.y + 0.22 * bH, 0.22 * bH))
    if cloak_objs:
        mn, mx, cc = obj_bbox(cloak_objs[0])
        cloak_tip = Vector((cc.x, mx.y, max(0.08 * bH, mn.z + 0.06)))

    return {
        "bH": bH,
        "root": Vector((pelvis.x, pelvis.y, 0.0)),
        "pelvis": pelvis,
        "spine": spine,
        "chest": chest,
        "neck": neck,
        "head": head,
        "head_top": head_top,
        "hip_l": hip_l,
        "knee_l": knee_l,
        "foot_l": foot_l,
        "hip_r": hip_r,
        "knee_r": knee_r,
        "foot_r": foot_r,
        "sh_l": sh_l,
        "elbow_l": elbow_l,
        "hand_l": hand_l,
        "sh_r": sh_r,
        "elbow_r": elbow_r,
        "hand_r": hand_r,
        "cloak_tip": cloak_tip,
        "has_cloak": len(cloak_objs) > 0,
    }


def build_biped_armature(name: str, lm: dict):
    """Create a clean 19-bone humanoid Armature fitted directly to the character's landmarks."""
    arm_data = bpy.data.armatures.new(f"{name}_ArmData")
    arm_obj = bpy.data.objects.new(f"{name}_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    bH = lm["bH"]

    def add_bone(bname, head, tail, parent_name=None, connect=False):
        b = eb.new(bname)
        b.head = head.copy()
        t = tail.copy()
        if (t - b.head).length < 0.025:
            t = b.head + Vector((0, 0, 0.05))
        b.tail = t
        if parent_name:
            b.parent = eb[parent_name]
            b.use_connect = connect
        return b

    root = add_bone("Root", Vector((0, 0, 0)), Vector((0, 0, 0.12 * bH)))
    add_bone("Pelvis", lm["pelvis"], lm["spine"], "Root", False)
    add_bone("Spine", lm["spine"], lm["chest"], "Pelvis", True)
    add_bone("Chest", lm["chest"], lm["neck"], "Spine", True)
    add_bone("Neck", lm["neck"], lm["head"], "Chest", True)
    add_bone("Head", lm["head"], lm["head_top"], "Neck", True)

    # Arms
    add_bone("Shoulder_L", lm["chest"] + Vector((0.03 * bH, 0, 0.04 * bH)), lm["sh_l"], "Chest", False)
    add_bone("UpperArm_L", lm["sh_l"], lm["elbow_l"], "Shoulder_L", True)
    add_bone("Forearm_L", lm["elbow_l"], lm["hand_l"], "UpperArm_L", True)
    hl_dir = (lm["hand_l"] - lm["elbow_l"])
    hl_dir = hl_dir.normalized() if hl_dir.length > 1e-4 else Vector((0.4, -0.7, -0.4)).normalized()
    add_bone("Hand_L", lm["hand_l"], lm["hand_l"] + hl_dir * (0.085 * bH), "Forearm_L", True)

    add_bone("Shoulder_R", lm["chest"] + Vector((-0.03 * bH, 0, 0.04 * bH)), lm["sh_r"], "Chest", False)
    add_bone("UpperArm_R", lm["sh_r"], lm["elbow_r"], "Shoulder_R", True)
    add_bone("Forearm_R", lm["elbow_r"], lm["hand_r"], "UpperArm_R", True)
    hr_dir = (lm["hand_r"] - lm["elbow_r"])
    hr_dir = hr_dir.normalized() if hr_dir.length > 1e-4 else Vector((-0.4, -0.7, -0.4)).normalized()
    add_bone("Hand_R", lm["hand_r"], lm["hand_r"] + hr_dir * (0.085 * bH), "Forearm_R", True)

    # Legs
    add_bone("Thigh_L", lm["hip_l"], lm["knee_l"], "Pelvis", False)
    add_bone("Shin_L", lm["knee_l"], lm["foot_l"], "Thigh_L", True)
    add_bone("Foot_L", lm["foot_l"], lm["foot_l"] + Vector((0, -0.10 * bH, -0.01 * bH)), "Shin_L", True)

    add_bone("Thigh_R", lm["hip_r"], lm["knee_r"], "Pelvis", False)
    add_bone("Shin_R", lm["knee_r"], lm["foot_r"], "Thigh_R", True)
    add_bone("Foot_R", lm["foot_r"], lm["foot_r"] + Vector((0, -0.10 * bH, -0.01 * bH)), "Shin_R", True)

    # Back Cloak / Cape dynamic bone
    add_bone("Cloak_Back", lm["chest"] + Vector((0, 0.08 * bH, 0.02 * bH)), lm["cloak_tip"], "Chest", False)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def _point_seg_dist(p: Vector, a: Vector, b: Vector) -> float:
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-8:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length


def classify_rigid_bone_for_mesh(obj, lm: dict, bone_segs: dict):
    """
    Returns a bone name if this sub-mesh is a rigid prop/weapon/helmet/shield/boot/pauldron
    that should move 100% rigidly (weight=1.0) with that bone, else None (organic smooth skinning).
    """
    nm = obj.name.lower()
    # Never treat main body, tunic, jerkin, robe, skirt, cloak, boots, gauntlets, rerebraces as single rigid bone
    if _is_human_body_mesh(obj.name) or any(k in nm for k in ("surcoat", "jerkin", "tunic", "cassock", "robe", "vest", "skirt", "apron", "cape", "cloak", "mantle", "shroud", "cuff", "greaves", "boot", "sole", "gauntlet", "glove", "bracer", "rerebrace", "cuisse", "armwrap", "sleeve", "pants", "trouser", "leg", "tabard")):
        return None

    mn, mx, center = obj_bbox(obj)
    bH = lm["bH"]

    # Shields -> ALL shield parts strictly on the SAME forearm (nearest forearm to shield center)!
    if any(k in nm for k in ("shield", "buckler")):
        dL = _point_seg_dist(center, *bone_segs["Forearm_L"])
        dR = _point_seg_dist(center, *bone_segs["Forearm_R"])
        return "Forearm_L" if dL < dR else "Forearm_R"

    # Explicit L/R knees & elbows & pauldrons
    if "poleyn_l" in nm or "knee_l" in nm:
        return "Shin_L"
    if "poleyn_r" in nm or "knee_r" in nm:
        return "Shin_R"
    if "couter_l" in nm or "elbow_l" in nm:
        return "Forearm_L"
    if "couter_r" in nm or "elbow_r" in nm:
        return "Forearm_R"
    if "pauldron_l" in nm or "shoulder_l" in nm:
        return "UpperArm_L"
    if "pauldron_r" in nm or "shoulder_r" in nm:
        return "UpperArm_R"

    # Scabbards, belts, tassets, hip pouches -> Pelvis (check BEFORE weapon keywords so "KnightSwordBaldric" / "Scabbard" never bind to Hand!)
    if any(k in nm for k in ("scabbard", "belt", "buckle", "pouch", "rope", "tasset", "hip", "sash", "waist", "sheath")):
        return "Pelvis"
    if any(k in nm for k in ("baldric", "quiver", "pack", "backpack", "gorget", "rondel", "plackart", "chestcross", "necklace", "pendant", "collar", "throwgrip", "throwring")):
        return "Chest"

    # Head/helmet/eyes/hair/hat/mask/beard (if located in upper 28% of body)
    if any(k in nm for k in HEAD_RIGID_KW) and center.z > 0.72 * bH:
        return "Head"

    # Held weapons & hand props -> bind 100% rigidly to nearest Hand_L or Hand_R!
    if any(k in nm for k in WEAPON_L_KW) or any(k in nm for k in SHIELD_R_KW):
        if "_l_" in nm or nm.endswith("_l"):
            return "Hand_L"
        if "_r_" in nm or nm.endswith("_r"):
            return "Hand_R"
        dL = (center - lm["hand_l"]).length
        dR = (center - lm["hand_r"]).length
        # Check minimum vertex distance to each hand too (for long staves/bows!)
        v_dL = min((v.co - lm["hand_l"]).length for v in obj.data.vertices)
        v_dR = min((v.co - lm["hand_r"]).length for v in obj.data.vertices)
        if min(v_dL, v_dR) < 0.30 * bH:
            return "Hand_L" if v_dL < v_dR else "Hand_R"
        return "Hand_L" if dL < dR else "Hand_R"

    # Small armor detail / rivets / straps -> bind to nearest bone cleanly
    if len(obj.data.vertices) < 120:
        best_b = "Chest"
        best_d = 1e9
        for bname, (a, b) in bone_segs.items():
            if bname in ("Root", "Cloak_Back"):
                continue
            d = _point_seg_dist(center, a, b)
            if d < best_d:
                best_d = d
                best_b = bname
        return best_b

    return None


def compute_skirt_weights(p: Vector, pel_x: float, pel_z: float, knee_z: float, bH: float):
    """
    Smooth robe/skirt/cassock/apron weighting that follows the swinging thighs & shins
    closely so legs NEVER poke through closed-front robes during Walk/Attack!
    """
    t_drop = max(0.0, min(1.0, (pel_z - p.z) / max(0.25, pel_z)))
    dx = p.x - pel_x
    # Tighter L/R leg split below upper hip so each leg carries its side of the skirt cleanly
    split_w = max(0.08, (0.11 - 0.03 * t_drop) * bH)
    side_l = max(0.0, min(1.0, 0.5 + dx / split_w))
    side_r = 1.0 - side_l
    # Pelvis holds only the waistband; below waist the robe tracks the legs tightly!
    w_pel = max(0.05, (1.0 - t_drop) ** 2.3)
    w_leg = 1.0 - w_pel
    # Transition smoothly from Thigh to Shin around actual anatomical knee_z
    k_lo = knee_z - 0.055 * bH
    k_hi = knee_z + 0.055 * bH
    if p.z >= k_hi:
        w_shin = 0.0
    elif p.z <= k_lo:
        w_shin = 1.0
    else:
        w_shin = (k_hi - p.z) / (k_hi - k_lo)
    w_thigh = 1.0 - w_shin
    weights = [
        ("Pelvis", w_pel),
        ("Thigh_L", w_leg * side_l * w_thigh),
        ("Shin_L", w_leg * side_l * w_shin),
        ("Thigh_R", w_leg * side_r * w_thigh),
        ("Shin_R", w_leg * side_r * w_shin),
    ]
    weights = [(bn, w) for bn, w in weights if w > 0.015]
    weights.sort(key=lambda x: x[1], reverse=True)
    weights = weights[:4]
    tot = sum(w for _, w in weights) or 1.0
    return [(bn, w / tot) for bn, w in weights]


def recess_body_under_skirts(meshes, skirt_objs, lm: dict):
    """
    Gently recess hidden HeroBody thigh/calf vertices that sit INSIDE a closed-front robe,
    cassock, skirt, or apron (auto-detecting front coverage so open-front coats keep full legs!).
    Eliminates 100% of thigh/knee poke-through during Walk, Attack, and Death!
    """
    if not skirt_objs:
        return
    body_objs = [o for o in meshes if _is_human_body_mesh(o.name)]
    if not body_objs:
        return

    bH = lm["bH"]
    pel_x = lm["pelvis"].x
    pel_z = lm["pelvis"].z
    pel_y = lm["pelvis"].y
    ankle_z = 0.095 * bH

    # Collect skirt vertex positions into coarse Z-bins (20 bins from ankle to pelvis)
    n_bins = 20
    z_lo = ankle_z
    z_hi = pel_z
    z_span = max(0.15, z_hi - z_lo)
    bins_front = [[] for _ in range(n_bins)]
    bins_back = [[] for _ in range(n_bins)]

    for so in skirt_objs:
        if not so.data:
            continue
        for v in so.data.vertices:
            p = v.co
            if z_lo - 0.04 <= p.z <= z_hi + 0.02:
                bi = int(max(0, min(n_bins - 1, (p.z - z_lo) / z_span * n_bins)))
                if p.y < pel_y - 0.02:
                    bins_front[bi].append((p.x, p.y))
                elif p.y > pel_y + 0.02:
                    bins_back[bi].append((p.x, p.y))

    # For each Z-bin, determine X-intervals where the skirt genuinely covers the front of the legs
    hip_lx = lm["hip_l"].x
    hip_rx = lm["hip_r"].x
    for bo in body_objs:
        changed = False
        for v in bo.data.vertices:
            p = v.co
            if not (z_lo <= p.z <= pel_z - 0.015 * bH):
                continue
            bi = int(max(0, min(n_bins - 1, (p.z - z_lo) / z_span * n_bins)))
            # Check neighboring bins too for sparse skirt meshes
            f_pts = bins_front[bi]
            if bi > 0:
                f_pts = f_pts + bins_front[bi - 1]
            if bi + 1 < n_bins:
                f_pts = f_pts + bins_front[bi + 1]
            if not f_pts:
                continue
            # Are there front-skirt vertices covering this vertex's X column (within ±0.055*bH) in front of it?
            near_front = [fy for (fx, fy) in f_pts if abs(fx - p.x) < 0.055 * bH and fy <= p.y + 0.025]
            if len(near_front) >= 2:
                # Gently shrink this covered thigh/calf vertex inward toward its leg axis so it stays cleanly inside the robe!
                leg_cx = hip_lx if p.x >= pel_x else hip_rx
                leg_cy = pel_y + 0.015
                v.co.x = leg_cx + (p.x - leg_cx) * 0.72
                v.co.y = leg_cy + (p.y - leg_cy) * 0.68
                changed = True
            else:
                # Also check back coverage (for back-thigh poke-through on rearward leg stride!)
                b_pts = bins_back[bi]
                near_back = [by for (bx, by) in b_pts if abs(bx - p.x) < 0.055 * bH and by >= p.y - 0.025]
                if len(near_back) >= 2 and p.y > pel_y:
                    leg_cx = hip_lx if p.x >= pel_x else hip_rx
                    leg_cy = pel_y
                    v.co.x = leg_cx + (p.x - leg_cx) * 0.78
                    v.co.y = leg_cy + (p.y - leg_cy) * 0.72
                    changed = True
        if changed:
            bo.data.update()


def assign_biped_weights(meshes, arm_obj, lm: dict):
    """Assign clean, zero-tearing, zero-bleed vertex weights to every mesh before merging."""
    # Run any organic HeroBody decimation BEFORE weighting so vertex groups are 100% exact!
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

    # Recess hidden inner HeroBody thigh/calf vertices under closed-front skirts/robes!
    skirt_objs = [o for o in meshes if any(k in o.name.lower() for k in SKIRT_KW)]
    recess_body_under_skirts(meshes, skirt_objs, lm)

    bone_segs = {}
    for b in arm_obj.data.bones:
        bone_segs[b.name] = (b.head_local.copy(), b.tail_local.copy())

    bH = lm["bH"]
    pel_x = lm["pelvis"].x
    pel_z = lm["pelvis"].z
    sh_z = lm["sh_l"].z
    neck_z = lm["neck"].z
    knee_z = (lm["knee_l"].z + lm["knee_r"].z) * 0.5
    ankle_z = 0.085 * bH

    # Determine unified shield bone across ALL shield parts so boss/rim/heraldry/straps NEVER split!
    shield_parts = [o for o in meshes if any(k in o.name.lower() for k in ("shield", "buckler"))]
    unified_shield_bone = None
    if shield_parts:
        sc_sum = Vector((0, 0, 0))
        for sp in shield_parts:
            sc_sum += obj_bbox(sp)[2]
        sc_avg = sc_sum / len(shield_parts)
        unified_shield_bone = (
            "Forearm_L"
            if _point_seg_dist(sc_avg, *bone_segs["Forearm_L"]) < _point_seg_dist(sc_avg, *bone_segs["Forearm_R"])
            else "Forearm_R"
        )

    # Pre-create all bone vertex groups on every mesh (guarantees seamless join!)
    all_bone_names = [b.name for b in arm_obj.data.bones if b.name != "Root"]
    bn_to_idx = {bn: i for i, bn in enumerate(all_bone_names)}

    for obj in meshes:
        obj.vertex_groups.clear()
        vgs = {bn: obj.vertex_groups.new(name=bn) for bn in all_bone_names}

        nm = obj.name.lower()
        if unified_shield_bone and any(k in nm for k in ("shield", "buckler")):
            idxs = list(range(len(obj.data.vertices)))
            if idxs:
                vgs[unified_shield_bone].add(idxs, 1.0, "REPLACE")
            continue

        rigid_bone = classify_rigid_bone_for_mesh(obj, lm, bone_segs)
        if rigid_bone is not None and rigid_bone in vgs:
            idxs = list(range(len(obj.data.vertices)))
            if idxs:
                vgs[rigid_bone].add(idxs, 1.0, "REPLACE")
            continue

        is_cloak = any(k in nm for k in CLOAK_KW)
        is_skirt = any(k in nm for k in SKIRT_KW)

        # Fast BMesh deform-layer weighting (50x faster than per-vertex RNA vg.add!)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        dlay = bm.verts.layers.deform.verify()

        for v in bm.verts:
            p = v.co
            dvert = v[dlay]
            dvert.clear()

            if is_cloak:
                t_cloak = max(0.0, min(1.0, (sh_z - p.z) / max(0.25, sh_z - lm["cloak_tip"].z)))
                w_cloak = t_cloak ** 1.35
                w_chest = 1.0 - w_cloak
                if w_chest > 0.01:
                    dvert[bn_to_idx["Chest"]] = w_chest
                if w_cloak > 0.01:
                    dvert[bn_to_idx["Cloak_Back"]] = w_cloak
                continue

            if is_skirt:
                for bn, w in compute_skirt_weights(p, pel_x, pel_z, knee_z, bH):
                    dvert[bn_to_idx[bn]] = w
                continue

            # Clean unified lower-leg / boot-ankle band (ZERO separated boot soles or ankle shards!)
            if p.z < pel_z - 0.04 * bH:
                is_left = p.x >= pel_x
                sfx = "_L" if is_left else "_R"
                # Check if a low hanging hand/arm reaches down here
                d_arm_l = min(_point_seg_dist(p, *bone_segs["Forearm_L"]), _point_seg_dist(p, *bone_segs["Hand_L"]))
                d_arm_r = min(_point_seg_dist(p, *bone_segs["Forearm_R"]), _point_seg_dist(p, *bone_segs["Hand_R"]))
                d_leg = min(_point_seg_dist(p, *bone_segs["Thigh" + sfx]), _point_seg_dist(p, *bone_segs["Shin" + sfx]))
                if d_arm_l < d_leg * 0.72 and d_arm_l < 0.13 * bH:
                    cands = ["UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_arm_r < d_leg * 0.72 and d_arm_r < 0.13 * bH:
                    cands = ["UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    # Direct height-based clean leg/knee/ankle transition!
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
                d_head = _point_seg_dist(p, *bone_segs["Head"])
                d_al = min(_point_seg_dist(p, *bone_segs["UpperArm_L"]), _point_seg_dist(p, *bone_segs["Forearm_L"]), _point_seg_dist(p, *bone_segs["Hand_L"]))
                d_ar = min(_point_seg_dist(p, *bone_segs["UpperArm_R"]), _point_seg_dist(p, *bone_segs["Forearm_R"]), _point_seg_dist(p, *bone_segs["Hand_R"]))
                if d_al < d_head * 0.85 and p.x > pel_x + 0.12 * bH:
                    cands = ["Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_ar < d_head * 0.85 and p.x < pel_x - 0.12 * bH:
                    cands = ["Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    cands = ["Neck", "Head"]
            else:
                d_torso = min(
                    _point_seg_dist(p, *bone_segs["Pelvis"]),
                    _point_seg_dist(p, *bone_segs["Spine"]),
                    _point_seg_dist(p, *bone_segs["Chest"]),
                )
                d_al = min(
                    _point_seg_dist(p, *bone_segs["UpperArm_L"]),
                    _point_seg_dist(p, *bone_segs["Forearm_L"]),
                    _point_seg_dist(p, *bone_segs["Hand_L"]),
                )
                d_ar = min(
                    _point_seg_dist(p, *bone_segs["UpperArm_R"]),
                    _point_seg_dist(p, *bone_segs["Forearm_R"]),
                    _point_seg_dist(p, *bone_segs["Hand_R"]),
                )
                if d_al < d_torso * 0.92 and p.x > pel_x + 0.08 * bH:
                    cands = ["Chest", "Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L"]
                elif d_ar < d_torso * 0.92 and p.x < pel_x - 0.08 * bH:
                    cands = ["Chest", "Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R"]
                else:
                    cands = ["Pelvis", "Spine", "Chest", "Neck"]
                    if p.z < pel_z + 0.05 * bH:
                        cands.append("Thigh_L" if p.x >= pel_x else "Thigh_R")

            sigma = 0.065 * bH
            raw = []
            for bn in cands:
                d = _point_seg_dist(p, *bone_segs[bn])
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


def _find_upstream_tex_image(socket, visited=None):
    """Recursively trace a shader input socket to find any upstream TEX_IMAGE node with valid image."""
    if not socket or not socket.is_linked:
        return None
    if visited is None:
        visited = set()
    for link in socket.links:
        nd = link.from_node
        if nd in visited:
            continue
        visited.add(nd)
        if nd.type == "TEX_IMAGE" and nd.image and nd.image.size[0] > 0 and nd.image.size[1] > 0:
            return nd.image
        for inp in nd.inputs:
            if inp.is_linked:
                img = _find_upstream_tex_image(inp, visited)
                if img is not None:
                    return img
    return None


def bake_vertex_colors_and_merge_skinned(meshes, arm_obj, model_prefix: str):
    """
    Preserves existing baked studio vertex colors (COLOR_0 -> Col), samples packed UV TEX_IMAGE
    textures (e.g. StudioHuman HeroBody skin/hose textures!) directly into sRGB vertex colors,
    or falls back to Base Color + AO, then merges into 1-2 clean SkinnedMeshes bound to arm_obj!
    """
    buckets = {"matte": [], "metal": [], "emissive": []}
    img_pixel_cache = {}

    for obj in meshes:
        if not obj.data or len(obj.data.polygons) == 0:
            bpy.data.objects.remove(obj, do_unlink=True)
            continue

        mesh = obj.data
        is_emissive = False
        is_metal = False
        uses_vcol = False
        mat_colors = []
        mat_images = []
        for mat in mesh.materials:
            col = (0.6, 0.58, 0.55, 1.0)
            tex_img = None
            if mat and mat.use_nodes:
                for node in mat.node_tree.nodes:
                    if node.type == "BSDF_PRINCIPLED":
                        bc = node.inputs.get("Base Color")
                        if bc:
                            tex_img = _find_upstream_tex_image(bc)
                            if tex_img is None:
                                if bc.is_linked and bc.links[0].from_node.type in ("VERTEX_COLOR", "ATTRIBUTE"):
                                    uses_vcol = True
                                else:
                                    col = tuple(bc.default_value)
                        met = node.inputs.get("Metallic")
                        if met and met.default_value >= 0.45:
                            is_metal = True
                        em_str = node.inputs.get("Emission Strength")
                        em_col = node.inputs.get("Emission Color")
                        if em_str and em_str.default_value > 0.3 and em_col:
                            ec = em_col.default_value
                            if ec[0] + ec[1] + ec[2] > 0.12:
                                is_emissive = True
                                col = (min(1.0, ec[0]), min(1.0, ec[1]), min(1.0, ec[2]), 1.0)
                        break
            mat_colors.append(col)
            mat_images.append(tex_img)
        if not mat_colors:
            mat_colors = [(0.6, 0.58, 0.55, 1.0)]
            mat_images = [None]

        has_tex_image = any(im is not None for im in mat_images) and (mesh.uv_layers.active is not None)

        # Preserve existing studio vertex colors (usually named "COLOR_0" from glTF import!) -> unify as "Col"
        existing_ca = mesh.color_attributes.get("Col")
        if existing_ca is None and len(mesh.color_attributes) > 0:
            src_ca = mesh.color_attributes[0]
            if src_ca.domain == "CORNER" and src_ca.data_type == "BYTE_COLOR":
                src_ca.name = "Col"
                existing_ca = src_ca
            else:
                n_loops = len(mesh.loops)
                dst_ca = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
                if src_ca.domain == "POINT":
                    n_verts = len(mesh.vertices)
                    pt_rgba = np.empty(n_verts * 4, dtype=np.float32)
                    src_ca.data.foreach_get("color", pt_rgba)
                    pt_rgba = pt_rgba.reshape((n_verts, 4))
                    lvi = np.empty(n_loops, dtype=np.int32)
                    mesh.loops.foreach_get("vertex_index", lvi)
                    dst_ca.data.foreach_set("color", pt_rgba[lvi].ravel())
                else:
                    l_rgba = np.empty(n_loops * 4, dtype=np.float32)
                    src_ca.data.foreach_get("color", l_rgba)
                    dst_ca.data.foreach_set("color", l_rgba)
                mesh.color_attributes.remove(src_ca)
                existing_ca = dst_ca

        # Remove any extra color attributes so join never conflicts
        for ca in list(mesh.color_attributes):
            if ca.name != "Col":
                mesh.color_attributes.remove(ca)

        # Detect dummy blank-white Color attribute when material does NOT use vertex colors
        is_dummy_white = False
        if existing_ca is not None and not uses_vcol and not has_tex_image:
            n_l = len(mesh.loops)
            if n_l > 0:
                chk = np.empty(n_l * 4, dtype=np.float32)
                existing_ca.data.foreach_get("color", chk)
                chk = chk.reshape((n_l, 4))
                if float(chk[:, :3].min()) > 0.985:
                    is_dummy_white = True

        if has_tex_image:
            # Sample packed UV image texture directly into Col (overrides dummy white Color on HeroBody!)
            col_attr = existing_ca or mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
            n_verts = len(mesh.vertices)
            n_loops = len(mesh.loops)
            n_polys = len(mesh.polygons)

            v_norms = np.empty(n_verts * 3, dtype=np.float32)
            mesh.vertices.foreach_get("normal", v_norms)
            v_nz = v_norms[2::3]
            v_ao = 0.92 + 0.08 * np.clip((v_nz + 1.0) * 0.5, 0.0, 1.0)
            loop_vi = np.empty(n_loops, dtype=np.int32)
            mesh.loops.foreach_get("vertex_index", loop_vi)
            loop_ao = v_ao[loop_vi]

            uv_layer = mesh.uv_layers.active
            uvs = np.empty(n_loops * 2, dtype=np.float32)
            uv_layer.data.foreach_get("uv", uvs)
            uvs = uvs.reshape((n_loops, 2))
            u_arr = np.mod(uvs[:, 0], 1.0)
            v_arr = np.mod(uvs[:, 1], 1.0)

            def _get_img_arr(img):
                key = img.name
                if key not in img_pixel_cache:
                    iw, ih = img.size[0], img.size[1]
                    pix = np.empty(iw * ih * 4, dtype=np.float32)
                    img.pixels.foreach_get(pix)
                    img_pixel_cache[key] = (pix.reshape((ih, iw, 4)), iw, ih, img.colorspace_settings.name)
                return img_pixel_cache[key]

            if len(mat_images) == 1 and mat_images[0] is not None:
                arr, iw, ih, cspace = _get_img_arr(mat_images[0])
                px = np.clip((u_arr * (iw - 1)).astype(np.int32), 0, iw - 1)
                py = np.clip((v_arr * (ih - 1)).astype(np.int32), 0, ih - 1)
                rgba = arr[py, px].copy()
                rgba[:, 0] = np.clip(rgba[:, 0] * loop_ao, 0.0, 1.0)
                rgba[:, 1] = np.clip(rgba[:, 1] * loop_ao, 0.0, 1.0)
                rgba[:, 2] = np.clip(rgba[:, 2] * loop_ao, 0.0, 1.0)
                rgba[:, 3] = 1.0
                if cspace == "sRGB":
                    col_attr.data.foreach_set("color_srgb", rgba.ravel())
                else:
                    col_attr.data.foreach_set("color", rgba.ravel())
            else:
                p_mat = np.empty(n_polys, dtype=np.int32)
                p_tot = np.empty(n_polys, dtype=np.int32)
                mesh.polygons.foreach_get("material_index", p_mat)
                mesh.polygons.foreach_get("loop_total", p_tot)
                p_mat = np.clip(p_mat, 0, len(mat_colors) - 1)
                loop_mat = np.repeat(p_mat, p_tot)
                rgba = np.empty((n_loops, 4), dtype=np.float32)
                for mi, (mc, mim) in enumerate(zip(mat_colors, mat_images)):
                    mask = (loop_mat == mi)
                    if not np.any(mask):
                        continue
                    if mim is not None:
                        arr, iw, ih, cspace = _get_img_arr(mim)
                        px = np.clip((u_arr[mask] * (iw - 1)).astype(np.int32), 0, iw - 1)
                        py = np.clip((v_arr[mask] * (ih - 1)).astype(np.int32), 0, ih - 1)
                        samp = arr[py, px].copy()
                        if cspace == "sRGB":
                            # Convert sRGB -> linear so mixed materials share one linear space cleanly
                            rgb_s = np.clip(samp[:, :3], 0.0, 1.0)
                            samp[:, :3] = np.where(rgb_s <= 0.04045, rgb_s / 12.92, ((rgb_s + 0.055) / 1.055) ** 2.4)
                        rgba[mask] = samp
                    else:
                        rgba[mask] = mc
                rgba[:, 0] = np.clip(rgba[:, 0] * loop_ao, 0.0, 1.0)
                rgba[:, 1] = np.clip(rgba[:, 1] * loop_ao, 0.0, 1.0)
                rgba[:, 2] = np.clip(rgba[:, 2] * loop_ao, 0.0, 1.0)
                rgba[:, 3] = 1.0
                col_attr.data.foreach_set("color", rgba.ravel())

        elif existing_ca is None or is_dummy_white or (is_emissive and not uses_vcol):
            col_attr = existing_ca or mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
            n_verts = len(mesh.vertices)
            n_loops = len(mesh.loops)
            n_polys = len(mesh.polygons)
            v_norms = np.empty(n_verts * 3, dtype=np.float32)
            mesh.vertices.foreach_get("normal", v_norms)
            v_nz = v_norms[2::3]
            v_ao = 0.88 + 0.12 * np.clip((v_nz + 1.0) * 0.5, 0.0, 1.0)
            loop_vi = np.empty(n_loops, dtype=np.int32)
            mesh.loops.foreach_get("vertex_index", loop_vi)
            loop_ao = v_ao[loop_vi]
            if len(mat_colors) == 1:
                r, g, b, _ = mat_colors[0]
                rgba = np.empty((n_loops, 4), dtype=np.float32)
                rgba[:, 0] = np.clip(r * loop_ao, 0.0, 1.0)
                rgba[:, 1] = np.clip(g * loop_ao, 0.0, 1.0)
                rgba[:, 2] = np.clip(b * loop_ao, 0.0, 1.0)
                rgba[:, 3] = 1.0
            else:
                mc_arr = np.array(mat_colors, dtype=np.float32)
                p_mat = np.empty(n_polys, dtype=np.int32)
                p_tot = np.empty(n_polys, dtype=np.int32)
                mesh.polygons.foreach_get("material_index", p_mat)
                mesh.polygons.foreach_get("loop_total", p_tot)
                p_mat = np.clip(p_mat, 0, len(mat_colors) - 1)
                loop_mat = np.repeat(p_mat, p_tot)
                rgba = mc_arr[loop_mat].copy()
                rgba[:, 0] = np.clip(rgba[:, 0] * loop_ao, 0.0, 1.0)
                rgba[:, 1] = np.clip(rgba[:, 1] * loop_ao, 0.0, 1.0)
                rgba[:, 2] = np.clip(rgba[:, 2] * loop_ao, 0.0, 1.0)
                rgba[:, 3] = 1.0
            col_attr.data.foreach_set("color", rgba.ravel())

        if is_emissive:
            buckets["emissive"].append(obj)
        elif is_metal:
            buckets["metal"].append(obj)
        else:
            buckets["matte"].append(obj)

    def make_vcol_mat(name, metallic=0.0, roughness=0.72, emissive=False):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if emissive:
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 1.6
        return mat

    merged_objs = []
    for bkey, objs in buckets.items():
        if not objs:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        merged = bpy.context.view_layer.objects.active
        merged.name = f"{model_prefix}_{bkey}"
        merged.data.materials.clear()
        if bkey == "emissive":
            merged.data.materials.append(make_vcol_mat(f"{model_prefix}_Emissive", 0.0, 0.35, True))
        elif bkey == "metal":
            merged.data.materials.append(make_vcol_mat(f"{model_prefix}_Metal", 0.78, 0.28, False))
        else:
            merged.data.materials.append(make_vcol_mat(f"{model_prefix}_Matte", 0.04, 0.72, False))

        # Bind cleanly to Armature!
        merged.parent = arm_obj
        mod = merged.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm_obj
        mod.use_deform_preserve_volume = True
        merged_objs.append(merged)

    return merged_objs


# ---------------------------------------------------------------------------
# Character-Space Quaternion & Hierarchical Target-Direction Pose Engine
# ---------------------------------------------------------------------------

def _prep_pose_bones(arm_obj):
    rest_mats = {}
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))
        rest_mats[pb.name] = pb.bone.matrix_local.to_3x3()
    return rest_mats


def _set_char_rot(arm_obj, rest_mats, bone_name: str, pitch_deg=0.0, roll_deg=0.0, yaw_deg=0.0):
    """
    Apply a rotation defined in CHARACTER SPACE (+X=Left, -Y=Forward, +Z=Up) directly to a PoseBone!
    - +pitch_deg around +X: bows an upward bone (+Z) FORWARD (-Y); swings a hanging bone (-Z) BACKWARD (+Y).
      (-pitch_deg swings a hanging leg/arm FORWARD toward -Y and lifts it UP!)
    - +roll_deg around +Y: tilts +Z toward +X (leans LEFT); swings hanging -Z toward -X.
    - +yaw_deg around +Z: turns front (-Y) toward +X (counter-clockwise from above).
    """
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    r_char = Euler((math.radians(pitch_deg), math.radians(roll_deg), math.radians(yaw_deg)), "XYZ").to_matrix()
    m_rest = rest_mats[bone_name]
    r_local = m_rest.inverted() @ r_char @ m_rest
    pb.rotation_quaternion = r_local.to_quaternion()


def _set_char_loc(arm_obj, rest_mats, bone_name: str, dx=0.0, dy=0.0, dz=0.0):
    """Translate a PoseBone in CHARACTER SPACE (converted cleanly into bone-local space!)."""
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    m_rest = rest_mats[bone_name]
    pb.location = m_rest.inverted() @ Vector((dx, dy, dz))


def _reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))


def compose_poses(*poses):
    """
    Combine one or more pose dictionaries cleanly (e.g. compose_poses(explore_base, walk_delta)):
      - Standard bone Euler entries `(p, r, y)` and `("LOC", bone)` entries ADD together.
      - `("DIR", bone)`, `("SCALE", bone)`, and control keys (`"_GROUND"`, `"_FOOT_BONES"`)
        override earlier dicts cleanly when specified in a later dict.
    """
    out = {}
    for pd in poses:
        if not pd:
            continue
        for k, v in pd.items():
            if isinstance(k, str) and k.startswith("_"):
                out[k] = v
            elif isinstance(k, tuple) and k[0] in ("DIR", "SCALE"):
                out[k] = v
            elif isinstance(k, tuple) and k[0] == "LOC":
                prev = out.get(k, (0.0, 0.0, 0.0))
                out[k] = (prev[0] + v[0], prev[1] + v[1], prev[2] + v[2])
            else:
                prev = out.get(k, (0.0, 0.0, 0.0))
                out[k] = (prev[0] + v[0], prev[1] + v[1], prev[2] + v[2])
    return out


def _topo_sorted_pose_bones(arm_obj):
    """Return PoseBones in strict parent-before-child order."""
    ordered = []
    visited = set()

    def visit(pb):
        if pb.name in visited:
            return
        if pb.parent is not None:
            visit(pb.parent)
        visited.add(pb.name)
        ordered.append(pb)

    for pb in arm_obj.pose.bones:
        visit(pb)
    return ordered


def _collect_foot_vert_indices(meshes, foot_bone_names=("Foot_L", "Foot_R")):
    """Pre-collect vertex indices strongly bound to foot/paw/hoof bones for exact millimeter grounding."""
    foot_set = set(foot_bone_names)
    refs = []
    for obj in (meshes or []):
        if obj.type != "MESH" or not obj.data:
            continue
        vg_idxs = {vg.index for vg in obj.vertex_groups if vg.name in foot_set}
        if not vg_idxs:
            continue
        v_ids = []
        for v in obj.data.vertices:
            w_sum = 0.0
            for g in v.groups:
                if g.group in vg_idxs:
                    w_sum += g.weight
            if w_sum >= 0.45:
                v_ids.append(v.index)
        if v_ids:
            refs.append((obj, v_ids))
    return refs


def _measure_deformed_min_z(arm_obj, foot_refs, fallback_meshes=None):
    """Measure exact world-space minimum Z of the posed character's feet/paws/hooves."""
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_z = float("inf")

    if foot_refs:
        for obj, v_ids in foot_refs:
            eo = obj.evaluated_get(depsgraph)
            me = eo.to_mesh()
            mw = eo.matrix_world
            verts = me.vertices
            for vi in v_ids:
                if vi < len(verts):
                    wz = (mw @ verts[vi].co).z
                    if wz < min_z:
                        min_z = wz
            eo.to_mesh_clear()
        if math.isfinite(min_z):
            return min_z

    # Fallback: check lowest vertex of body meshes if no explicit foot groups matched
    for obj in (fallback_meshes or []):
        if obj.type != "MESH" or not obj.data:
            continue
        eo = obj.evaluated_get(depsgraph)
        me = eo.to_mesh()
        mw = eo.matrix_world
        for v in me.vertices:
            wz = (mw @ v.co).z
            if wz < min_z:
                min_z = wz
        eo.to_mesh_clear()
    return min_z if math.isfinite(min_z) else 0.0


def apply_pose_spec(arm_obj, rest_mats, pdict: dict, foot_refs=None, ground_meshes=None, ground_bone="Pelvis"):
    """
    Apply a rich pose dictionary in strict parent-before-child hierarchical order:
      - `("DIR", bone)`: align bone's +Y axis in character space to `(tx, ty, tz)` or `(tx, ty, tz, twist_deg)`
        accounting for all parent rotations, eliminating frozen sculpted rest-pose bias!
      - `bone`: apply `(pitch_deg, roll_deg, yaw_deg)` in character space ON TOP of any `DIR` alignment!
      - `("LOC", bone)`: translate bone in character space `(dx, dy, dz)`.
      - `("SCALE", bone)`: scale bone `(sx, sy, sz)` (e.g. hide/show arrows).
      - `"_GROUND": target_min_z`: auto-adjust `ground_bone` Z so the actual deformed lowest foot/paw
        vertex sits cleanly on `target_min_z` (zero floating feet, zero sunken ankles!).
    """
    _reset_pose(arm_obj)
    topo = _topo_sorted_pose_bones(arm_obj)

    dir_targets = {}
    euler_deltas = {}
    loc_targets = {}
    scale_targets = {}

    for k, val in pdict.items():
        if isinstance(k, str) and k.startswith("_"):
            continue
        elif isinstance(k, tuple):
            tag, bname = k[0], k[1]
            if tag == "DIR":
                dir_targets[bname] = val
            elif tag == "LOC":
                loc_targets[bname] = val
            elif tag == "SCALE":
                scale_targets[bname] = val
        else:
            euler_deltas[k] = val

    # Track posed armature-space 3x3 rotation matrix per bone in topological order
    m_cur = {}
    for pb in topo:
        bn = pb.name
        m_rest = rest_mats[bn]
        if pb.parent is not None and pb.parent.name in m_cur:
            p_bn = pb.parent.name
            m_pre = m_cur[p_bn] @ rest_mats[p_bn].inverted() @ m_rest
        else:
            m_pre = m_rest.copy()

        m_post = m_pre.copy()

        # 1. Optional world-space direction alignment (breaks frozen sculpted limb pose!)
        if bn in dir_targets:
            spec = dir_targets[bn]
            tvec = Vector((spec[0], spec[1], spec[2]))
            twist_deg = spec[3] if len(spec) >= 4 else 0.0
            if tvec.length > 1e-6:
                tdir = tvec.normalized()
                cur_dir = (m_post @ Vector((0.0, 1.0, 0.0))).normalized()
                q_swing = cur_dir.rotation_difference(tdir)
                if abs(twist_deg) > 1e-5:
                    q_world = Quaternion(tdir, math.radians(twist_deg)) @ q_swing
                else:
                    q_world = q_swing
                m_post = q_world.to_matrix() @ m_post

        # 2. Optional character-space Euler delta layered smoothly ON TOP
        if bn in euler_deltas:
            p_deg, r_deg, y_deg = euler_deltas[bn]
            if abs(p_deg) > 1e-5 or abs(r_deg) > 1e-5 or abs(y_deg) > 1e-5:
                r_char = Euler((math.radians(p_deg), math.radians(r_deg), math.radians(y_deg)), "XYZ").to_matrix()
                m_post = r_char @ m_post

        r_local = m_pre.inverted() @ m_post
        pb.rotation_quaternion = r_local.to_quaternion()
        m_cur[bn] = m_post

        if bn in loc_targets:
            _set_char_loc(arm_obj, rest_mats, bn, *loc_targets[bn])
        if bn in scale_targets:
            sx, sy, sz = scale_targets[bn]
            pb.scale = Vector((sx, sy, sz))

    # 3. Optional millimeter-exact automatic foot grounding!
    if "_GROUND" in pdict and pdict["_GROUND"] is not None:
        target_z = float(pdict["_GROUND"])
        cur_min_z = _measure_deformed_min_z(arm_obj, foot_refs, ground_meshes)
        dz_fix = target_z - cur_min_z
        # Clamp extreme runaway adjustments while smoothly fixing any crouch/stand/stride offset
        dz_fix = max(-0.65, min(0.65, dz_fix))
        base_loc = loc_targets.get(ground_bone, (0.0, 0.0, 0.0))
        _set_char_loc(arm_obj, rest_mats, ground_bone, base_loc[0], base_loc[1], base_loc[2] + dz_fix)


def _key_all(arm_obj, frame: int, loc_bones=("Root", "Pelvis"), scale_bones=()):
    scale_set = set(scale_bones)
    for pb in arm_obj.pose.bones:
        pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
        if pb.name in loc_bones:
            pb.keyframe_insert(data_path="location", frame=frame)
        if pb.name in scale_set:
            pb.keyframe_insert(data_path="scale", frame=frame)


def remove_action(arm_obj, action_name: str):
    """Remove any existing NLA track and Action matching action_name cleanly."""
    if arm_obj.animation_data:
        for tr in list(arm_obj.animation_data.nla_tracks):
            if tr.name == action_name:
                arm_obj.animation_data.nla_tracks.remove(tr)
    old = bpy.data.actions.get(action_name)
    if old:
        bpy.data.actions.remove(old)


def build_action(
    arm_obj,
    action_name: str,
    frame_poses: list,
    fps=24,
    loc_bones=("Root", "Pelvis"),
    scale_bones=(),
    ground_meshes=None,
    foot_bone_names=("Foot_L", "Foot_R"),
    ground_bone="Pelvis",
):
    """
    Create a clean Blender Action from a list of `(frame, pose_dict)` entries.
    Automatically replaces any prior clip of the same name, supports hierarchical `DIR` target
    alignment, `LOC`, `SCALE`, and millimeter-exact `_GROUND` foot grounding!
    """
    remove_action(arm_obj, action_name)
    bpy.context.scene.render.fps = fps
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    # Prevent previously pushed NLA strips from overwriting frame-0 pose during view_layer.update() grounding!
    arm_obj.animation_data.use_nla = False
    act = bpy.data.actions.new(name=action_name)
    act.use_fake_user = True
    arm_obj.animation_data.action = act
    rest_mats = _prep_pose_bones(arm_obj)

    uses_ground = any(isinstance(pd, dict) and ("_GROUND" in pd) for _, pd in frame_poses)
    foot_refs = _collect_foot_vert_indices(ground_meshes, foot_bone_names) if (uses_ground and ground_meshes) else None

    for frame, pdict in frame_poses:
        apply_pose_spec(
            arm_obj,
            rest_mats,
            pdict,
            foot_refs=foot_refs,
            ground_meshes=ground_meshes,
            ground_bone=ground_bone,
        )
        _key_all(arm_obj, frame, loc_bones=loc_bones, scale_bones=scale_bones)

    # Smooth Bezier easing on all F-curves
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

    # Push to NLA track so glTF exporter exports EVERY Action cleanly!
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    start_f = frame_poses[0][0]
    strip = track.strips.new(action_name, start_f, act)
    strip.name = action_name
    return act


# ---------------------------------------------------------------------------
# Dual-Stance Natural Exploration + Combat Animation Library (All Bipeds!)
# ---------------------------------------------------------------------------

def create_dual_stance_biped_animations(
    arm_obj,
    explore_base: dict,
    combat_base: dict = None,
    style: str = "sword_shield",
    is_npc: bool = False,
    bH: float = 1.6,
    ground_meshes=None,
    scale_bones=(),
    custom_fidget: dict = None,
    custom_talk: list = None,
    custom_attack: list = None,
    custom_cast: list = None,
    custom_use_item: list = None,
    custom_throw: list = None,
):
    """
    Generates complete, natural, concept-faithful dual-stance animations:
      - Town NPCs (`is_npc=True`):
          `Idle` (living natural breathing + glance + subtle weight shift/occupation motion)
          `Walk` (natural relaxed upright town stride)
          `Talk` (expressive occupation / dialogue gesture)
      - Heroes & Enemies (`is_npc=False`):
          `ExploreIdle` (relaxed upright town/overworld idle — weapons lowered!)
          `ExploreWalk` (natural unhurried exploration stride — ZERO combat crouch!)
          `CombatIdle`  (distinct alert tactical battle stance — active ONLY in combat!)
          `CombatWalk`  (alert braced combat stride keeping guard raised!)
          `Attack`      (committed signature strike from combat_base!)
          `Cast`        (class/enemy signature invocation from combat_base!)
          `UseItem`     (drink tonic / eat provision!)
          `Throw`       (athletic overhand flask/bodkin throw!)
          `Hit`         (snappy stagger recoil returning to combat_base!)
          `Death`       (dramatic collapse cleanly grounded on z=0!)
    """
    sc = bH / 1.6
    eb = dict(explore_base or {})
    if "_GROUND" not in eb:
        eb["_GROUND"] = 0.0
    cb = dict(combat_base if combat_base is not None else eb)
    if "_GROUND" not in cb:
        cb["_GROUND"] = 0.0

    def _build(name, frames):
        build_action(
            arm_obj,
            name,
            frames,
            fps=24,
            scale_bones=scale_bones,
            ground_meshes=ground_meshes,
        )

    # 1. NATURAL EXPLORATION / LIVING TOWN IDLE (64 frames @ 24fps = 2.67s loop)
    # Subtle natural weight shift, unhurried chest breathing, gentle curious head glances!
    exp_a = compose_poses(eb, {
        "Pelvis": (0.0, 1.5, 1.0),
        "Spine": (-0.6, -1.2, -0.8),
        "Chest": (-1.0, -0.8, 0.8),
        "Head": (-1.0, 1.0, 2.0),
        "Cloak_Back": (1.5, 0.8, 0.0),
    })
    exp_b = compose_poses(eb, {
        "Pelvis": (-1.0, 2.4, 2.2),
        "Spine": (-1.8, -1.8, -1.4),
        "Chest": (-2.8, -1.2, 1.6),
        "Head": (-2.4, 1.8, 9.5),
        "UpperArm_L": (-2.2, 1.8, 1.2),
        "Forearm_L": (-3.0, 0.0, 1.5),
        "UpperArm_R": (2.0, -1.8, -1.2),
        "Forearm_R": (-2.2, 0.0, -1.2),
        "Cloak_Back": (5.0, 1.6, 0.0),
    }, custom_fidget or {})
    exp_c = compose_poses(eb, {
        "Pelvis": (0.8, -2.2, -2.0),
        "Spine": (1.2, 1.6, 1.4),
        "Chest": (1.8, 1.0, -1.4),
        "Head": (1.2, -1.8, -8.5),
        "UpperArm_L": (2.0, -1.5, -1.0),
        "Forearm_L": (2.0, 0.0, -1.0),
        "UpperArm_R": (-2.4, 1.5, 1.0),
        "Forearm_R": (-3.0, 0.0, 1.0),
        "Cloak_Back": (-2.5, -1.8, 0.0),
    })

    idle_clip_name = "Idle" if is_npc else "ExploreIdle"
    _build(idle_clip_name, [
        (0, exp_a),
        (16, exp_b),
        (32, exp_a),
        (48, exp_c),
        (64, exp_a),
    ])

    # 2. NATURAL RELAXED EXPLORATION / TOWN WALK (22 frames @ 24fps = 0.92s loop)
    # Upright spine, easy stride, relaxed arms swinging smoothly (NO combat crouch!)
    w_stride = 24
    w_arm = 16 if style not in ("staff", "bard", "basket") else 8
    w_arm_l = 7 if style in ("staff_l", "bow") else w_arm
    w_arm_r = 7 if style in ("staff_r", "halberd") else w_arm
    walk_clip_name = "Walk" if is_npc else "ExploreWalk"
    _build(walk_clip_name, [
        (0, compose_poses(eb, {
            "_GROUND": 0.0,
            "Pelvis": (3.0, 2.2, 6.5),
            "Spine": (3.0, -1.8, -4.5),
            "Chest": (1.5, -1.2, -6.5),
            "Head": (-3.5, 0.0, 3.0),
            "Thigh_L": (-w_stride, 0, 0), "Shin_L": (8, 0, 0), "Foot_L": (-6, 0, 0),
            "Thigh_R": (w_stride * 0.85, 0, 0), "Shin_R": (20, 0, 0), "Foot_R": (12, 0, 0),
            "UpperArm_L": (w_arm_l, 0, 0), "Forearm_L": (-8, 0, 0),
            "UpperArm_R": (-w_arm_r, 0, 0), "Forearm_R": (-14, 0, 0),
            "Cloak_Back": (14, -2, -3),
        })),
        (5, compose_poses(eb, {
            "_GROUND": 0.014 * sc,
            "Pelvis": (2.0, -1.2, 0.0),
            "Spine": (2.5, 1.0, 0.0),
            "Chest": (1.0, 0.5, 0.0),
            "Head": (-2.5, 0.0, 0.0),
            "Thigh_L": (-3, 0, 0), "Shin_L": (5, 0, 0), "Foot_L": (0, 0, 0),
            "Thigh_R": (-14, 0, 0), "Shin_R": (44, 0, 0), "Foot_R": (-12, 0, 0),
            "UpperArm_L": (0, 0, 0), "Forearm_L": (-10, 0, 0),
            "UpperArm_R": (0, 0, 0), "Forearm_R": (-10, 0, 0),
            "Cloak_Back": (20, 0, 0),
        })),
        (11, compose_poses(eb, {
            "_GROUND": 0.0,
            "Pelvis": (3.0, -2.2, -6.5),
            "Spine": (3.0, 1.8, 4.5),
            "Chest": (1.5, 1.2, 6.5),
            "Head": (-3.5, 0.0, -3.0),
            "Thigh_L": (w_stride * 0.85, 0, 0), "Shin_L": (20, 0, 0), "Foot_L": (12, 0, 0),
            "Thigh_R": (-w_stride, 0, 0), "Shin_R": (8, 0, 0), "Foot_R": (-6, 0, 0),
            "UpperArm_L": (-w_arm_l, 0, 0), "Forearm_L": (-14, 0, 0),
            "UpperArm_R": (w_arm_r, 0, 0), "Forearm_R": (-8, 0, 0),
            "Cloak_Back": (14, 2, 3),
        })),
        (16, compose_poses(eb, {
            "_GROUND": 0.014 * sc,
            "Pelvis": (2.0, 1.2, 0.0),
            "Spine": (2.5, -1.0, 0.0),
            "Chest": (1.0, -0.5, 0.0),
            "Head": (-2.5, 0.0, 0.0),
            "Thigh_L": (-14, 0, 0), "Shin_L": (44, 0, 0), "Foot_L": (-12, 0, 0),
            "Thigh_R": (-3, 0, 0), "Shin_R": (5, 0, 0), "Foot_R": (0, 0, 0),
            "UpperArm_L": (0, 0, 0), "Forearm_L": (-10, 0, 0),
            "UpperArm_R": (0, 0, 0), "Forearm_R": (-10, 0, 0),
            "Cloak_Back": (20, 0, 0),
        })),
        (22, compose_poses(eb, {
            "_GROUND": 0.0,
            "Pelvis": (3.0, 2.2, 6.5),
            "Spine": (3.0, -1.8, -4.5),
            "Chest": (1.5, -1.2, -6.5),
            "Head": (-3.5, 0.0, 3.0),
            "Thigh_L": (-w_stride, 0, 0), "Shin_L": (8, 0, 0), "Foot_L": (-6, 0, 0),
            "Thigh_R": (w_stride * 0.85, 0, 0), "Shin_R": (20, 0, 0), "Foot_R": (12, 0, 0),
            "UpperArm_L": (w_arm_l, 0, 0), "Forearm_L": (-8, 0, 0),
            "UpperArm_R": (-w_arm_r, 0, 0), "Forearm_R": (-14, 0, 0),
            "Cloak_Back": (14, -2, -3),
        })),
    ])

    if is_npc:
        # 3. EXPRESSIVE NPC TALK / OCCUPATION GESTURE (44 frames @ 24fps = 1.83s)
        if custom_talk is not None:
            _build("Talk", [(f, compose_poses(eb, p)) for (f, p) in custom_talk])
        else:
            _build("Talk", [
                (0, exp_a),
                (10, compose_poses(eb, {
                    "Spine": (4, 2, 4),
                    "Chest": (3, -2, 6),
                    "Head": (6, 4, -5),
                    "UpperArm_L": (-24, 8, 10),
                    "Forearm_L": (-22, 0, 14),
                    "UpperArm_R": (-10, -5, -6),
                    "Forearm_R": (-14, 0, -8),
                })),
                (22, compose_poses(eb, {
                    "Spine": (2, -2, -4),
                    "Chest": (-1, 2, -5),
                    "Head": (-4, -4, 5),
                    "UpperArm_L": (-12, 4, 4),
                    "Forearm_L": (-10, 0, 6),
                    "UpperArm_R": (-26, -8, -10),
                    "Forearm_R": (-22, 0, -12),
                })),
                (34, compose_poses(eb, {
                    "Spine": (5, 1, 2),
                    "Chest": (4, 0, 3),
                    "Head": (9, 0, 0),
                    "UpperArm_L": (-16, 6, 8),
                    "Forearm_L": (-14, 0, 10),
                })),
                (44, exp_a),
            ])
        return

    # 3. COMBAT STANCE / COMBAT IDLE (44 frames @ 24fps = 1.83s — alert breathing & battle poise!)
    c_a = compose_poses(cb, {})
    c_b = compose_poses(cb, {
        "_GROUND": 0.0,
        "Pelvis": (2.5, 1.5, 2.5),
        "Spine": (2.0, -1.0, -2.0),
        "Chest": (2.5, -1.2, 2.0),
        "Head": (-3.0, 1.0, -2.5),
        "Thigh_L": (-4.0, 0, 0), "Shin_L": (7.0, 0, 0),
        "Thigh_R": (-4.0, 0, 0), "Shin_R": (7.0, 0, 0),
        "UpperArm_L": (-4.5, 2.0, 2.0),
        "Forearm_L": (-5.0, 0, 2.0),
        "UpperArm_R": (-4.5, -2.0, -2.0),
        "Forearm_R": (-5.0, 0, -2.0),
        "Cloak_Back": (8.0, 2.0, 0.0),
    })
    c_c = compose_poses(cb, {
        "_GROUND": 0.0,
        "Pelvis": (-1.5, -1.5, -2.0),
        "Spine": (-1.5, 1.0, 1.5),
        "Chest": (-2.0, 1.0, -1.5),
        "Head": (1.5, -1.0, 2.5),
        "UpperArm_L": (3.0, -1.5, -1.5),
        "Forearm_L": (3.0, 0, -1.5),
        "UpperArm_R": (3.0, 1.5, 1.5),
        "Forearm_R": (3.0, 0, 1.5),
        "Cloak_Back": (-3.0, -2.0, 0.0),
    })
    _build("CombatIdle", [
        (0, c_a),
        (11, c_b),
        (22, c_a),
        (33, c_c),
        (44, c_a),
    ])

    # 4. COMBAT WALK (18 frames @ 24fps = 0.75s — urgent braced tactical advance keeping guard up!)
    cw_stride = 26 if style != "stealth" else 22
    cw_arm = 8
    _build("CombatWalk", [
        (0, compose_poses(cb, {
            "_GROUND": 0.0,
            "Pelvis": (5.0, 2.5, 7.0),
            "Spine": (5.0, -2.0, -5.0),
            "Chest": (2.0, -1.5, -7.0),
            "Head": (-6.0, 0.0, 4.0),
            "Thigh_L": (-cw_stride, 0, 0), "Shin_L": (12, 0, 0), "Foot_L": (-8, 0, 0),
            "Thigh_R": (cw_stride * 0.82, 0, 0), "Shin_R": (24, 0, 0), "Foot_R": (14, 0, 0),
            "UpperArm_L": (cw_arm, 0, 0), "UpperArm_R": (-cw_arm, 0, 0),
            "Cloak_Back": (22, -2, -5),
        })),
        (4, compose_poses(cb, {
            "_GROUND": 0.012 * sc,
            "Pelvis": (4.0, -1.0, 0.0),
            "Spine": (4.0, 1.0, 0.0),
            "Thigh_L": (-5, 0, 0), "Shin_L": (8, 0, 0),
            "Thigh_R": (-16, 0, 0), "Shin_R": (46, 0, 0), "Foot_R": (-12, 0, 0),
            "Cloak_Back": (28, 0, 0),
        })),
        (9, compose_poses(cb, {
            "_GROUND": 0.0,
            "Pelvis": (5.0, -2.5, -7.0),
            "Spine": (5.0, 2.0, 5.0),
            "Chest": (2.0, 1.5, 7.0),
            "Head": (-6.0, 0.0, -4.0),
            "Thigh_L": (cw_stride * 0.82, 0, 0), "Shin_L": (24, 0, 0), "Foot_L": (14, 0, 0),
            "Thigh_R": (-cw_stride, 0, 0), "Shin_R": (12, 0, 0), "Foot_R": (-8, 0, 0),
            "UpperArm_L": (-cw_arm, 0, 0), "UpperArm_R": (cw_arm, 0, 0),
            "Cloak_Back": (22, 2, 5),
        })),
        (13, compose_poses(cb, {
            "_GROUND": 0.012 * sc,
            "Pelvis": (4.0, 1.0, 0.0),
            "Spine": (4.0, -1.0, 0.0),
            "Thigh_L": (-16, 0, 0), "Shin_L": (46, 0, 0), "Foot_L": (-12, 0, 0),
            "Thigh_R": (-5, 0, 0), "Shin_R": (8, 0, 0),
            "Cloak_Back": (28, 0, 0),
        })),
        (18, compose_poses(cb, {
            "_GROUND": 0.0,
            "Pelvis": (5.0, 2.5, 7.0),
            "Spine": (5.0, -2.0, -5.0),
            "Chest": (2.0, -1.5, -7.0),
            "Head": (-6.0, 0.0, 4.0),
            "Thigh_L": (-cw_stride, 0, 0), "Shin_L": (12, 0, 0), "Foot_L": (-8, 0, 0),
            "Thigh_R": (cw_stride * 0.82, 0, 0), "Shin_R": (24, 0, 0), "Foot_R": (14, 0, 0),
            "UpperArm_L": (cw_arm, 0, 0), "UpperArm_R": (-cw_arm, 0, 0),
            "Cloak_Back": (22, -2, -5),
        })),
    ])

    # 5. ATTACK (20 frames @ 24fps — anchored to combat_base!)
    if custom_attack is not None:
        _build("Attack", [(f, compose_poses(cb, p)) for (f, p) in custom_attack])
    elif style == "sword_shield":
        _build("Attack", [
            (0, cb),
            (6, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4, 0, -22), "Spine": (-8, -4, -16), "Chest": (-10, -5, -18), "Head": (4, 0, 28),
                "Thigh_L": (-10, 0, 0), "Shin_L": (14, 0, 0),
                "UpperArm_L": (-64, 20, -26), "Forearm_L": (-24, 0, -12), "Hand_L": (-12, 0, 0),
                "UpperArm_R": (-14, -14, 18), "Forearm_R": (-12, 0, 20),
                "Cloak_Back": (18, 0, -16),
            })),
            (10, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.15 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (12, 0, 24), "Spine": (14, 5, 22), "Chest": (16, 6, 26), "Head": (-14, 0, -28),
                "Thigh_L": (-24, 0, 0), "Shin_L": (28, 0, 0), "Thigh_R": (22, 0, 0), "Shin_R": (14, 0, 0),
                "UpperArm_L": (-10, -26, 56), "Forearm_L": (-18, 0, 30), "Hand_L": (18, 0, 18),
                "UpperArm_R": (12, 10, -24), "Forearm_R": (-10, 0, -16),
                "Cloak_Back": (36, 6, 20),
            })),
            (14, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (6, 0, 12), "Spine": (8, 2, 10), "Chest": (8, 3, 12),
                "UpperArm_L": (14, -10, 24), "Forearm_L": (12, 0, 12),
                "Cloak_Back": (20, 0, 8),
            })),
            (20, cb),
        ])
    elif style == "sword_right":
        _build("Attack", [
            (0, cb),
            (6, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4, 0, 22), "Spine": (-10, 4, 16), "Chest": (-12, 6, 20), "Head": (4, 0, -26),
                "UpperArm_R": (-70, -22, 24), "Forearm_R": (-28, 0, 12),
                "UpperArm_L": (-14, 12, -16),
                "Cloak_Back": (18, 0, 16),
            })),
            (10, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.16 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (12, 0, -24), "Spine": (16, -5, -22), "Chest": (18, -6, -26), "Head": (-14, 0, 28),
                "Thigh_R": (-24, 0, 0), "Shin_R": (28, 0, 0), "Thigh_L": (22, 0, 0), "Shin_L": (14, 0, 0),
                "UpperArm_R": (-12, 26, -56), "Forearm_R": (-18, 0, -30),
                "UpperArm_L": (14, -12, 20),
                "Cloak_Back": (36, -6, -20),
            })),
            (14, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.07 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (8, -2, -10), "Chest": (8, -3, -12),
                "UpperArm_R": (16, 8, -24), "Forearm_R": (12, 0, -10),
                "Cloak_Back": (18, 0, -8),
            })),
            (20, cb),
        ])
    elif style == "bow":
        _build("Attack", [
            (0, cb),
            (6, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.03 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (3, 0, -16), "Spine": (-4, 0, -14), "Chest": (-6, -2, -12), "Head": (2, 0, 26),
                "UpperArm_L": (-14, 6, 8), "Forearm_L": (-4, 0, 6),
                "UpperArm_R": (-20, -16, -24), "Forearm_R": (-28, 0, -26),
                "Cloak_Back": (14, 0, -10),
            })),
            (11, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (3, 0, -18), "Spine": (-5, 0, -16), "Chest": (-7, -2, -14), "Head": (2, 0, 30),
                "UpperArm_L": (-18, 8, 10), "Forearm_L": (-6, 0, 8),
                "UpperArm_R": (-22, -20, -30), "Forearm_R": (-34, 0, -32),
                "Cloak_Back": (16, 0, -12),
            })),
            (14, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.02 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (0, 0, -6), "Spine": (4, 0, -4), "Chest": (5, 0, -4), "Head": (-2, 0, 10),
                "UpperArm_L": (-24, 10, 14),
                "UpperArm_R": (18, -24, -18), "Forearm_R": (14, 0, -12),
                "Cloak_Back": (24, 0, 8),
            })),
            (20, cb),
        ])
    elif style == "stealth":
        _build("Attack", [
            (0, cb),
            (4, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8, 0, -20), "Spine": (8, -4, -16), "Chest": (6, -4, -16),
                "UpperArm_L": (22, 22, -22), "Forearm_L": (-22, 0, -18),
                "UpperArm_R": (-34, -20, 18), "Forearm_R": (-26, 0, 18),
            })),
            (9, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.18 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (14, 0, 24), "Spine": (18, 4, 22), "Chest": (18, 5, 24), "Head": (-18, 0, -26),
                "UpperArm_L": (-46, -18, 46), "Forearm_L": (-20, 0, 28),
                "UpperArm_R": (26, 18, -38), "Forearm_R": (14, 0, -24),
            })),
            (14, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (12, 0, -20), "Spine": (16, -4, -20), "Chest": (16, -5, -20), "Head": (-14, 0, 22),
                "UpperArm_L": (22, 16, -32),
                "UpperArm_R": (-50, 16, -44), "Forearm_R": (-20, 0, -28),
            })),
            (20, cb),
        ])
    else:
        _build("Attack", [
            (0, cb),
            (6, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.04 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (-4, 0, -10), "Spine": (-12, 0, -10), "Chest": (-14, 0, -12), "Head": (-10, 0, 14),
                "UpperArm_L": (-54, 12, -10), "Forearm_L": (-22, 0, 0),
                "UpperArm_R": (-48, -12, 12), "Forearm_R": (-24, 0, 0),
                "Cloak_Back": (24, 0, 0),
            })),
            (11, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.12 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (8, 0, 14), "Spine": (14, 0, 14), "Chest": (16, 0, 16), "Head": (-12, 0, -16),
                "UpperArm_L": (-24, -8, 22), "Forearm_L": (14, 0, 12),
                "UpperArm_R": (-36, 12, -26), "Forearm_R": (18, 0, -14),
                "Cloak_Back": (38, 0, 12),
            })),
            (15, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.05 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (6, 0, 6), "Chest": (6, 0, 8),
                "UpperArm_L": (-12, 0, 10), "UpperArm_R": (-16, 0, -10),
                "Cloak_Back": (20, 0, 0),
            })),
            (20, cb),
        ])

    # 6. CAST (22 frames @ 24fps)
    if custom_cast is not None:
        _build("Cast", [(f, compose_poses(cb, p)) for (f, p) in custom_cast])
    else:
        _build("Cast", [
            (0, cb),
            (7, compose_poses(cb, {
                "_GROUND": 0.0,
                "Spine": (-8, 0, 0), "Chest": (-12, 0, 0), "Head": (-14, 0, 0),
                "UpperArm_L": (-58, 18, 0), "Forearm_L": (-24, 0, 14),
                "UpperArm_R": (-58, -18, 0), "Forearm_R": (-24, 0, -14),
                "Cloak_Back": (26, 0, 0),
            })),
            (13, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.04 * sc, 0.0), "_GROUND": 0.0,
                "Spine": (-4, 0, 0), "Chest": (-6, 0, 0), "Head": (-8, 0, 0),
                "UpperArm_L": (-48, 26, 14), "Forearm_L": (-10, 0, 10),
                "UpperArm_R": (-48, -26, -14), "Forearm_R": (-10, 0, -10),
                "Cloak_Back": (36, 0, 0),
            })),
            (22, cb),
        ])

    # 7. USE ITEM (24 frames @ 24fps — drink potion / eat provision starting cleanly upright!)
    if custom_use_item is not None:
        _build("UseItem", [(f, compose_poses(eb, p)) for (f, p) in custom_use_item])
    else:
        _build("UseItem", [
            (0, eb),
            (5, compose_poses(eb, {
                "_GROUND": 0.0,
                "Spine": (5, -2, -5), "Chest": (4, -2, -5), "Head": (8, -3, -8),
                "UpperArm_R": (10, -6, -12), "Forearm_R": (-26, 0, -16),
            })),
            (11, compose_poses(eb, {
                "_GROUND": 0.0,
                "Spine": (-6, 2, 4), "Chest": (-8, 2, 4), "Head": (-16, 4, -4),
                ("DIR", "UpperArm_R"): (-0.30, -0.78, -0.55),
                ("DIR", "Forearm_R"): (0.38, -0.25, 0.88),
                "Cloak_Back": (10, 0, 0),
            })),
            (16, compose_poses(eb, {
                "_GROUND": 0.0,
                "Spine": (-9, 2, 4), "Chest": (-11, 2, 4), "Head": (-20, 4, -2),
                ("DIR", "UpperArm_R"): (-0.28, -0.82, -0.50),
                ("DIR", "Forearm_R"): (0.42, -0.20, 0.88),
                "Cloak_Back": (14, 0, 0),
            })),
            (20, compose_poses(eb, {
                "_GROUND": 0.0,
                "Spine": (-4, 0, 0), "Chest": (-6, 0, 0),
                "UpperArm_R": (-14, -10, 8), "Forearm_R": (-10, 0, 8),
            })),
            (24, eb),
        ])

    # 8. THROW (18 frames @ 24fps — overhand throw!)
    if custom_throw is not None:
        _build("Throw", [(f, compose_poses(cb, p)) for (f, p) in custom_throw])
    else:
        _build("Throw", [
            (0, cb),
            (6, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, 0.06 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (4, 0, 24), "Spine": (-10, 6, 18), "Chest": (-12, 8, 20), "Head": (4, 0, -30),
                ("DIR", "UpperArm_R"): (-0.52, 0.58, 0.62),
                ("DIR", "Forearm_R"): (-0.20, 0.10, 0.96),
                "Cloak_Back": (18, 0, 16),
            })),
            (10, compose_poses(cb, {
                ("LOC", "Pelvis"): (0.0, -0.14 * sc, 0.0), "_GROUND": 0.0,
                "Pelvis": (10, 0, -24), "Spine": (16, -6, -20), "Chest": (18, -6, -22), "Head": (-12, 0, 28),
                "Thigh_L": (-18, 0, 0), "Shin_L": (22, 0, 0),
                ("DIR", "UpperArm_R"): (-0.20, -0.96, -0.12),
                ("DIR", "Forearm_R"): (0.05, -0.96, -0.26),
                "Cloak_Back": (34, 0, -18),
            })),
            (18, cb),
        ])

    # 9. HIT (12 frames @ 24fps — recoil returning cleanly to combat_base!)
    _build("Hit", [
        (0, cb),
        (3, compose_poses(cb, {
            ("LOC", "Pelvis"): (0.0, 0.11 * sc, 0.0), "_GROUND": 0.0,
            "Pelvis": (-10, 4, -8), "Spine": (-18, 5, -10), "Chest": (-20, 6, -12), "Head": (-22, -8, 12),
            "UpperArm_L": (-26, 22, -16), "UpperArm_R": (-26, -22, 16),
            "Thigh_L": (-10, 0, 0), "Shin_L": (16, 0, 0),
            "Cloak_Back": (-14, 0, 0),
        })),
        (7, compose_poses(cb, {
            ("LOC", "Pelvis"): (0.0, 0.05 * sc, 0.0), "_GROUND": 0.0,
            "Spine": (-8, 2, -4), "Chest": (-10, 2, -4), "Head": (-10, -4, 6),
        })),
        (12, cb),
    ])

    # 10. DEATH (24 frames @ 24fps — stagger -> knees buckle -> collapse flat on ground!)
    _build("Death", [
        (0, cb),
        (6, compose_poses(cb, {
            ("LOC", "Pelvis"): (0.0, 0.08 * sc, 0.0), "_GROUND": 0.0,
            "Pelvis": (-12, 6, -10), "Spine": (-16, 6, -8), "Chest": (-18, 8, -10), "Head": (-24, -10, 14),
            "Thigh_L": (-16, 0, 0), "Shin_L": (28, 0, 0),
            "Thigh_R": (-14, 0, 0), "Shin_R": (26, 0, 0),
            "UpperArm_L": (-20, 26, -14), "UpperArm_R": (-18, -26, 14),
        })),
        (13, compose_poses(cb, {
            ("LOC", "Pelvis"): (0.0, 0.18 * sc, -0.28 * sc),
            "_GROUND": None,
            "Pelvis": (-38, 10, -14), "Spine": (-14, 6, -6), "Chest": (-12, 6, -8), "Head": (-18, -12, 10),
            "Thigh_L": (-48, 8, 0), "Shin_L": (76, 0, 0),
            "Thigh_R": (-42, -8, 0), "Shin_R": (72, 0, 0),
            "UpperArm_L": (16, 36, -12), "UpperArm_R": (14, -36, 12),
        })),
        (24, compose_poses(cb, {
            ("LOC", "Pelvis"): (0.0, 0.36 * sc, -0.32 * bH),
            "_GROUND": None,
            "Pelvis": (-78, 8, -10), "Spine": (-4, 4, -4), "Chest": (-4, 4, -4), "Head": (-8, -12, 14),
            "Thigh_L": (-8, 10, 0), "Shin_L": (18, 0, 0),
            "Thigh_R": (4, -8, 0), "Shin_R": (14, 0, 0),
            "UpperArm_L": (18, 44, -14), "Forearm_L": (-14, 0, 0),
            "UpperArm_R": (16, -40, 14), "Forearm_R": (-12, 0, 0),
            "Cloak_Back": (-8, 0, 0),
        })),
    ])


# Backwards-compatible wrapper for legacy callers
def create_biped_animations(arm_obj, style="sword_shield", is_npc=False, bH=1.6):
    create_dual_stance_biped_animations(
        arm_obj,
        explore_base={},
        combat_base={},
        style=style,
        is_npc=is_npc,
        bH=bH,
    )


def export_animated_glb(out_path: str, arm_obj, use_draco=True):
    """Export rigged + animated character GLB cleanly for Three.js GLTFLoader + AnimationMixer."""
    if arm_obj.animation_data:
        arm_obj.animation_data.action = None
        arm_obj.animation_data.use_nla = True
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = False
    _reset_pose(arm_obj)
    bpy.context.view_layer.update()

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,
        export_def_bones=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_nla_strips_merged_animation_name="ExploreIdle",
        export_force_sampling=True,
        export_sampling_interpolation_fallback="LINEAR",
        export_optimize_animation_size=True,
        export_draco_mesh_compression_enable=use_draco,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_generic_quantization=12,
    )


def _write_png_u8(filepath: str, rgb_u8: np.ndarray):
    h, w, _ = rgb_u8.shape
    raw = np.concatenate([np.zeros((h, 1), dtype=np.uint8), rgb_u8.reshape(h, w * 3)], axis=1).tobytes()
    comp = zlib.compress(raw, level=6)
    def _chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    with open(filepath, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(_chunk(b"IHDR", ihdr))
        f.write(_chunk(b"IDAT", comp))
        f.write(_chunk(b"IEND", b""))


def render_pose_tiles_and_sheet(
    arm_obj,
    out_sheet_png: str,
    tiles_dir: str,
    prefix: str,
    samples: list,
    title: str = "",
    tile_res=(420, 480),
    cam_yaw_deg=-26.0,
    cam_elev_deg=11.0,
    dist_mult=1.0,
):
    """
    Studio-quality 3D Pose Renderer:
      - Renders EVERY requested `(action_name, frame, slot_key)` at crisp `tile_res` (default 420x480)
        on a neutral dark warm-slate studio floor matching the Concept Art Bible aesthetic!
      - Saves each individual tile PNG to `<tiles_dir>/<prefix>__<slot_key>.png` for assembling
        the 12 studio-labeled 16:9 3D Review Plates.
      - Also writes a crisp multi-panel QA contact sheet directly to `out_sheet_png` for instant visual QA!
    """
    scene = bpy.context.scene
    tw, th = tile_res
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = tw
    scene.render.resolution_y = th
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
    scene.view_settings.exposure = 0.35

    world = bpy.data.worlds.new("AnimStudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.125, 0.122, 0.118, 1.0)  # Warm dark slate matching concept bible!
        bg.inputs[1].default_value = 0.90

    # Clean matte studio ground plane at z = 0 with soft floor grounding visibility
    bpy.ops.mesh.primitive_plane_add(size=10.0, location=(0, 0, -0.002))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("StudioFloor")
    fmat.use_nodes = True
    bsdf = next(n for n in fmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.145, 0.140, 0.135, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.94
    floor.data.materials.append(fmat)

    for lname, energy, col, loc, rot in [
        ("Key", 145.0, (1.0, 0.93, 0.82), (2.4, -2.8, 3.2), (54, 0, 38)),
        ("Fill", 72.0, (0.78, 0.88, 1.0), (-2.6, -2.3, 2.3), (64, 0, -48)),
        ("Rim", 130.0, (1.0, 0.82, 0.56), (-0.8, 2.7, 2.9), (122, 0, 160)),
    ]:
        ld = bpy.data.lights.new(lname, type="AREA")
        ld.energy = energy
        ld.color = col
        ld.size = 2.6
        lo = bpy.data.objects.new(lname, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot)

    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = True

    # Frame camera using the union bounding box across all sampled poses so NOTHING is ever cropped!
    meshes = [o for o in scene.objects if o.type == "MESH" and o != floor]
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for act_name, frame, _label in samples:
        act = bpy.data.actions.get(act_name)
        if act and arm_obj.animation_data:
            arm_obj.animation_data.action = act
            scene.frame_set(frame)
            bpy.context.view_layer.update()
        depsgraph = bpy.context.evaluated_depsgraph_get()
        for o in meshes:
            eo = o.evaluated_get(depsgraph)
            for c in eo.bound_box:
                wc = eo.matrix_world @ Vector(c)
                mins.x = min(mins.x, wc.x); mins.y = min(mins.y, wc.y); mins.z = min(mins.z, wc.z)
                maxs.x = max(maxs.x, wc.x); maxs.y = max(maxs.y, wc.y); maxs.z = max(maxs.z, wc.z)

    mins.z = min(mins.z, 0.0)
    center = Vector(((mins.x + maxs.x) * 0.5, (mins.y + maxs.y) * 0.5, (mins.z + maxs.z) * 0.5))
    size = maxs - mins
    dist = max(size.z * 2.25, max(size.x, size.y) * 2.35, 2.55) * dist_mult

    cam_d = bpy.data.cameras.new("StudioCam")
    cam_d.lens = 54
    cam_o = bpy.data.objects.new("StudioCam", cam_d)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o

    yaw = math.radians(cam_yaw_deg)
    elev = math.radians(cam_elev_deg)
    cam_pos = Vector((
        center.x + dist * math.sin(yaw) * math.cos(elev),
        center.y - dist * math.cos(yaw) * math.cos(elev),
        center.z + dist * math.sin(elev) + 0.05,
    ))
    cam_o.location = cam_pos
    cam_o.rotation_euler = (center - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()

    os.makedirs(tiles_dir, exist_ok=True)
    cols = min(6, len(samples))
    rows = math.ceil(len(samples) / cols)
    pad = 6
    W = cols * (tw + pad) + pad
    H_img = rows * (th + pad) + pad
    canvas = np.full((H_img, W, 3), (30, 29, 28), dtype=np.uint8)

    for idx, (act_name, frame, slot_key) in enumerate(samples):
        act = bpy.data.actions.get(act_name)
        if act and arm_obj.animation_data:
            arm_obj.animation_data.action = act
            scene.frame_set(frame)
            bpy.context.view_layer.update()

        safe_key = re.sub(r"[^a-zA-Z0-9_]+", "_", slot_key).strip("_").lower()
        tile_path = os.path.join(tiles_dir, f"{prefix}__{safe_key}.png")
        scene.render.filepath = tile_path
        bpy.ops.render.render(write_still=True)

        img = bpy.data.images.load(tile_path, check_existing=False)
        px = np.empty(tw * th * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        rgb = np.flipud((np.clip(px.reshape((th, tw, 4))[:, :, :3], 0.0, 1.0) * 255.0).astype(np.uint8))

        c = idx % cols
        r = idx // cols
        x0 = pad + c * (tw + pad)
        y0 = pad + r * (th + pad)
        canvas[y0:y0 + th, x0:x0 + tw] = rgb

    os.makedirs(os.path.dirname(out_sheet_png), exist_ok=True)
    _write_png_u8(out_sheet_png, canvas)
    print(f"RENDERED_STUDIO_TILES_AND_SHEET: {out_sheet_png} ({len(samples)} tiles -> {tiles_dir})")


def render_animation_contact_sheet(arm_obj, out_png: str, samples: list, title: str = ""):
    """Backwards-compatible contact sheet renderer."""
    tiles_dir = os.path.join(os.path.dirname(out_png), "tiles")
    prefix = re.sub(r"[^a-zA-Z0-9_]+", "_", title or "char").strip("_").lower()
    render_pose_tiles_and_sheet(
        arm_obj,
        out_sheet_png=out_png,
        tiles_dir=tiles_dir,
        prefix=prefix,
        samples=samples,
        title=title,
        tile_res=(320, 360),
    )
