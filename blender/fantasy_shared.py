"""
MONTAILLOU TABLETOP RPG — Shared Medieval Fantasy Miniature Sculpting Utilities (Blender 5.2.1)

Reuses the proven StudioHero CC0 quad-topology anatomy & PBR workflow from D:\\heroclix\\blender
(read-only) while adding clean beveled circular plastic tabletop bases (NO dials, NO text),
medieval garments (hoods, pleated robes, cloaks, furs), and unified GLB + high-detail WebGL2 export.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

HERO_BLENDER_DIR = r"D:\heroclix\blender"
if HERO_BLENDER_DIR not in sys.path:
    sys.path.insert(0, HERO_BLENDER_DIR)

from sculpt_core import (
    add_faceted_box,
    add_faceted_cylinder,
    apply_modifiers,
    clear_scene,
    enforce_body_clearance,
    export_hero_dual,
    ground_scene_objects,
    hex_to_srgb,
    link_obj,
    make_pbr_mat,
    rot_deg,
    set_smooth,
    srgb_to_lin,
)
from studio_hero_engine import (
    FINGER_SETS,
    FS_EARS,
    FS_EYELIDS,
    FS_FOOT_L_BASE,
    FS_FOOT_R_BASE,
    FS_HAND_L_ALL,
    FS_HAND_R_ALL,
    FS_HEAD_ALL,
    FS_LIPS,
    FS_TOES_L,
    FS_TOES_R,
    StudioHero,
    add_sphere_part,
    build_flowing_cape,
    build_sculpted_hair_shell,
    hex_rgb01,
    render_hero_verification_sheet,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MODELS_DIR = os.path.join(PROJECT_ROOT, "models")
MOBILE_DIR = os.path.join(PROJECT_ROOT, "mobile_meshes")
AUDIT_DIR = os.path.join(PROJECT_ROOT, "qa_renders")


def make_bmesh_obj(name, bm, mat, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    md = bpy.data.meshes.new(name)
    bm.to_mesh(md)
    bm.free()
    obj = bpy.data.objects.new(name, md)
    link_obj(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if smooth:
        set_smooth(obj)
    else:
        for p in obj.data.polygons:
            p.use_smooth = False
    return obj


def solidify_and_apply(obj, thickness, offset=1.0, subsurf=0, smooth=True):
    if thickness > 1e-5:
        sol = obj.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = thickness
        sol.offset = offset
        sol.use_rim = True
        sol.use_even_offset = False
    if subsurf > 0:
        ss = obj.modifiers.new("Subsurf", "SUBSURF")
        ss.levels = subsurf
        ss.render_levels = subsurf
    apply_modifiers(obj)
    if smooth:
        set_smooth(obj)
    else:
        for p in obj.data.polygons:
            p.use_smooth = False
    return obj


def loft_tube(bm, pts, rads, segs=10, aspect_x=1.0, aspect_y=1.0, cap_start=True, cap_end=True, up_hint=None):
    """Loft a smooth tubular mesh along a 3D polyline with parallel-transport framing."""
    n = len(pts)
    if n < 2:
        return
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0, 0, 1)))

    ref = up_hint.normalized() if (up_hint is not None and up_hint.length > 1e-5) else Vector((0, 1, 0))
    if abs(tangents[0].dot(ref)) > 0.92:
        ref = Vector((1, 0, 0)) if abs(tangents[0].x) < 0.85 else Vector((0, 0, 1))
    ax = (ref - tangents[0] * ref.dot(tangents[0])).normalized()
    ay = tangents[0].cross(ax).normalized()

    rings = []
    for i, (pt, rad, td) in enumerate(zip(pts, rads, tangents)):
        if i > 0:
            q = tangents[i - 1].rotation_difference(td)
            ax = q @ ax
            ax = (ax - td * ax.dot(td)).normalized()
            ay = td.cross(ax).normalized()
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            v_pos = pt + ax * (math.cos(a) * rad * aspect_x) + ay * (math.sin(a) * rad * aspect_y)
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    for ri in range(n - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    if cap_start:
        bm.faces.new(list(reversed(rings[0])))
    if cap_end:
        bm.faces.new(rings[-1])


def recenter_hero_xy(hero, bones, ref_xy):
    """Shift all posed hero meshes and bone snapshots in XY so feet stand cleanly over (0, 0)."""
    dx, dy = -float(ref_xy[0]), -float(ref_xy[1])
    shift = Vector((dx, dy, 0.0))
    for o in hero.all_objs:
        if o.type == "MESH":
            for v in o.data.vertices:
                v.co.x += dx
                v.co.y += dy
            o.data.update()
    for binfo in bones.values():
        binfo["head"] = binfo["head"] + shift
        binfo["tail"] = binfo["tail"] + shift
        m4 = binfo["matrix"].copy()
        m4.translation = m4.translation + shift
        binfo["matrix"] = m4


def seat_objs_on_base(objs, base_top_z, sink=0.004):
    """Seat figure meshes cleanly so their lowest vertex rests firmly on top of the circular base."""
    bpy.context.view_layer.update()
    min_z = float("inf")
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            wz = (mw @ v.co).z
            if wz < min_z:
                min_z = wz
    if not math.isfinite(min_z):
        return 0.0
    dz = (base_top_z - sink) - min_z
    for o in objs:
        if o.type == "MESH":
            for v in o.data.vertices:
                v.co.z += dz
            o.data.update()
    return dz


def build_fantasy_base(prefix, radius=0.44, height=0.090, style="stone_turf", seed=7):
    """
    Build a clean, beveled solid circular plastic tabletop miniature base (NO dials, NO text)
    with sculpted stone slabs, gravel & grass tufts (or skulls & roots for crypt bosses).
    Returns (base_objs, top_surface_z).
    """
    rng = random.Random(seed)
    objs = []

    # Satin-matte dark charcoal plastic miniature rim (classic wargaming / RPG tabletop base)
    mat_rim = make_pbr_mat(f"{prefix}_BaseRim", "#1b1e24", metallic=0.04, roughness=0.46, coat=0.08, mobile_mat_type=0)
    mat_dirt = make_pbr_mat(f"{prefix}_BaseDirt", "#3a342c", metallic=0.0, roughness=0.88, mobile_mat_type=0)
    mat_stone = make_pbr_mat(f"{prefix}_BaseStone", "#5b5e63", metallic=0.02, roughness=0.84, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat(f"{prefix}_BaseStoneD", "#46494f", metallic=0.02, roughness=0.86, mobile_mat_type=0)
    mat_grass = make_pbr_mat(f"{prefix}_BaseGrass", "#4c5c34", metallic=0.0, roughness=0.85, mobile_mat_type=0)
    mat_grass_d = make_pbr_mat(f"{prefix}_BaseGrassD", "#6a6838", metallic=0.0, roughness=0.85, mobile_mat_type=0)

    # 1. Clean beveled circular plastic rim
    bm_rim = bmesh.new()
    segs = 36
    top_r = radius * 0.905
    lip_r = radius * 0.875
    rings = [
        (0.0, radius),
        (height * 0.14, radius * 0.992),
        (height * 0.88, top_r * 1.015),
        (height, top_r),
        (height, lip_r),
        (height * 0.86, lip_r),
    ]
    v_rings = []
    for rz, rr in rings:
        v_rings.append([
            bm_rim.verts.new(Vector((math.cos(2.0 * math.pi * k / segs) * rr, math.sin(2.0 * math.pi * k / segs) * rr, rz)))
            for k in range(segs)
        ])
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_rim.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_rim.faces.new(list(reversed(v_rings[0])))
    bm_rim.faces.new(v_rings[-1])
    objs.append(make_bmesh_obj(f"{prefix}_BaseRimMesh", bm_rim, mat_rim, smooth=True))

    # 2. Earth/slate textured inner top surface
    top_z = height * 0.96
    objs.append(add_faceted_cylinder(
        f"{prefix}_BaseTop", Vector((0.0, 0.0, top_z - 0.008)),
        lip_r * 1.01, lip_r * 0.99, 0.018, None, mat_dirt if style != "crypt_bones" else mat_stone_d,
        segs=28, bevel=0.002, smooth=True,
    ))

    # 3. Sculpted layered limestone flagstones + scattered small pebbles (kept low so feet sit cleanly!)
    n_stones = 6 if style != "cobble" else 8
    for si in range(n_stones):
        ang = (2.0 * math.pi * si / n_stones) + rng.uniform(-0.26, 0.26)
        dist = rng.uniform(0.22, 0.72) * lip_r
        sx = math.cos(ang) * dist
        sy = math.sin(ang) * dist
        sw = rng.uniform(0.080, 0.145) * (radius / 0.44)
        sd = rng.uniform(0.060, 0.112) * (radius / 0.44)
        sh = rng.uniform(0.014, 0.025)
        smat = mat_stone if (si % 2 == 0) else mat_stone_d
        objs.append(add_faceted_box(
            f"{prefix}_BaseSlab_{si}",
            Vector((sx, sy, top_z + sh * 0.35)),
            (sw, sd, sh),
            rot_deg(rng.uniform(-3.5, 3.5), rng.uniform(-3.5, 3.5), rng.uniform(0, 180)),
            smat,
            bevel=0.0045,
        ))

    # Scattered miniature rubble pebbles along outer rim
    for pi in range(9):
        ang = rng.uniform(0.0, 2.0 * math.pi)
        dist = rng.uniform(0.45, 0.84) * lip_r
        pr = rng.uniform(0.011, 0.021) * (radius / 0.44)
        objs.append(add_sphere_part(
            f"{prefix}_BasePebble_{pi}",
            Vector((math.cos(ang) * dist, math.sin(ang) * dist, top_z + pr * 0.38)),
            pr,
            mat_stone if (pi % 2 == 0) else mat_stone_d,
            segs=7,
            rings=5,
            scale_vec=(rng.uniform(0.85, 1.3), rng.uniform(0.85, 1.25), rng.uniform(0.45, 0.65)),
        ))

    # 4. Richer outer-rim grass & dried moss tufts (or skulls/bones + moss for crypt_bones)
    if style == "crypt_bones":
        mat_bone = make_pbr_mat(f"{prefix}_BaseBone", "#cfc3aa", metallic=0.0, roughness=0.72, mobile_mat_type=0)
        for bi in range(4):
            ang = (2.0 * math.pi * bi / 4.0) + rng.uniform(-0.35, 0.35)
            dist = rng.uniform(0.56, 0.80) * lip_r
            bx, by = math.cos(ang) * dist, math.sin(ang) * dist
            objs.append(add_sphere_part(
                f"{prefix}_BaseSkull_{bi}",
                Vector((bx, by, top_z + 0.022)),
                0.025,
                mat_bone,
                segs=10,
                rings=8,
                scale_vec=(1.0, 1.15, 0.94),
            ))
            ang2 = ang + rng.uniform(0.32, 0.78)
            bx2, by2 = math.cos(ang2) * dist * 0.90, math.sin(ang2) * dist * 0.90
            objs.append(add_faceted_cylinder(
                f"{prefix}_BaseFemur_{bi}",
                Vector((bx2, by2, top_z + 0.009)),
                0.007, 0.008, 0.088,
                rot_deg(85, rng.uniform(-10, 10), rng.uniform(0, 180)),
                mat_bone, segs=6, bevel=0.002, smooth=True,
            ))
    else:
        for gi in range(6):
            ang = (2.0 * math.pi * gi / 6.0) + rng.uniform(-0.25, 0.25)
            dist = rng.uniform(0.58, 0.84) * lip_r
            gx, gy = math.cos(ang) * dist, math.sin(ang) * dist
            gmat = mat_grass if (gi % 2 == 0) else mat_grass_d
            bm_g = bmesh.new()
            for blade in range(7):
                ba = 2.0 * math.pi * blade / 7.0 + rng.uniform(-0.3, 0.3)
                bh = rng.uniform(0.026, 0.052)
                bw = 0.0095
                lean = rng.uniform(0.010, 0.026)
                b_dir = Vector((math.cos(ba), math.sin(ba), 0.0))
                s_dir = Vector((-math.sin(ba), math.cos(ba), 0.0))
                p0 = Vector((gx, gy, top_z)) - s_dir * bw
                p1 = Vector((gx, gy, top_z)) + s_dir * bw
                p2 = Vector((gx, gy, top_z + bh)) + b_dir * lean
                bm_g.faces.new((bm_g.verts.new(p0), bm_g.verts.new(p1), bm_g.verts.new(p2)))
            objs.append(make_bmesh_obj(f"{prefix}_BaseTuft_{gi}", bm_g, gmat, smooth=False))

    return objs, top_z + 0.010


def build_medieval_robe_skirt(
    name,
    pel_center,
    waist_z,
    hem_z,
    top_rx,
    top_ry,
    bot_rx,
    bot_ry,
    body_objs,
    mat,
    trim_mat=None,
    pleats=9,
    pleat_amp=0.016,
    hem_tatter=0.0,
    seed=3,
):
    """
    Build a flowing, pleated medieval robe skirt from waist_z to hem_z,
    pushing cleanly outside posed legs via enforce_body_clearance (ZERO leg clipping!).
    """
    rng = random.Random(seed)
    u_segs = 32
    v_segs = 10
    bm = bmesh.new()
    rings = []
    tatter_offsets = [rng.uniform(-hem_tatter, hem_tatter * 0.5) for _ in range(u_segs)]

    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        # Gentle bell flare toward the hem
        flare = tv ** 1.15
        rx = top_rx + (bot_rx - top_rx) * flare
        ry = top_ry + (bot_ry - top_ry) * flare
        ring = []
        for iu in range(u_segs):
            ang = 2.0 * math.pi * iu / u_segs
            fold = math.sin(ang * pleats + 0.4) * pleat_amp * (tv ** 1.1)
            z_j = tatter_offsets[iu] * (tv ** 2.0) if hem_tatter > 0 else 0.0
            vx = pel_center.x + math.cos(ang) * (rx + fold)
            vy = pel_center.y + math.sin(ang) * (ry + fold)
            vz = waist_z + (hem_z - waist_z) * tv + z_j
            ring.append(bm.verts.new(Vector((vx, vy, vz))))
        rings.append(ring)

    for iv in range(v_segs):
        ra, rb = rings[iv], rings[iv + 1]
        for iu in range(u_segs):
            niu = (iu + 1) % u_segs
            bm.faces.new((ra[iu], ra[niu], rb[niu], rb[iu]))

    skirt_obj = make_bmesh_obj(name, bm, mat, smooth=True)
    enforce_body_clearance(
        skirt_obj,
        body_objs,
        min_gap=0.016,
        push_bias=Vector((0.0, 0.0, 0.0)),
        smooth_iters=3,
        pin_top_z=waist_z - 0.025,
    )
    solidify_and_apply(skirt_obj, 0.011, offset=1.0, smooth=True)

    out = [skirt_obj]
    if trim_mat is not None:
        # Subtle embroidered hem trim band right above the bottom edge
        bm_t = bmesh.new()
        t_rings = []
        for tv_t in (0.91, 0.995):
            flare = tv_t ** 1.15
            rx = (top_rx + (bot_rx - top_rx) * flare) + 0.015
            ry = (top_ry + (bot_ry - top_ry) * flare) + 0.015
            tr = []
            for iu in range(u_segs):
                ang = 2.0 * math.pi * iu / u_segs
                fold = math.sin(ang * pleats + 0.4) * pleat_amp * (tv_t ** 1.1)
                vx = pel_center.x + math.cos(ang) * (rx + fold)
                vy = pel_center.y + math.sin(ang) * (ry + fold)
                vz = waist_z + (hem_z - waist_z) * tv_t
                tr.append(bm_t.verts.new(Vector((vx, vy, vz))))
            t_rings.append(tr)
        for iu in range(u_segs):
            niu = (iu + 1) % u_segs
            bm_t.faces.new((t_rings[0][iu], t_rings[0][niu], t_rings[1][niu], t_rings[1][iu]))
        trim_obj = make_bmesh_obj(f"{name}_HemTrim", bm_t, trim_mat, smooth=True)
        enforce_body_clearance(trim_obj, body_objs, min_gap=0.026, smooth_iters=2)
        solidify_and_apply(trim_obj, 0.005, offset=1.0, smooth=True)
        out.append(trim_obj)
    return out


def build_medieval_hood(name, hb, mat, depth_fwd=0.042, peak_back=0.068, pointed=False):
    """
    Sculpt a clean, deep medieval cloth hood framing the head bounds `hb`
    with an open front face arch and draped back tail. Attach rigidly to 'head'.
    """
    hc = hb["center"]
    hsz = hb.get("size", Vector((hb.get("width", 0.16), hb.get("depth", 0.20), hb.get("height", 0.23))))
    rx = hsz.x * 0.63
    ry = hsz.y * 0.62
    rz = hsz.z * 0.60

    bm = bmesh.new()
    # Parameterize u around the open face arch (-125 deg to +125 deg around +Z, 0 = top crown)
    # and v from front rim (0) to back crown/peak (1)
    u_segs = 18
    v_segs = 10
    grid = []
    for iv in range(v_segs + 1):
        tv = iv / float(v_segs)
        row = []
        for iu in range(u_segs + 1):
            # Angle around the front face opening: 0 = top, +-pi = chin/neck
            tu = (iu / float(u_segs)) * 2.0 - 1.0  # -1..+1
            ang = tu * math.radians(122.0)
            ca, sa = math.cos(ang), math.sin(ang)  # ca=up, sa=side

            # Arch radius tapers toward the back peak
            taper = 1.0 - (tv ** 1.65) * (0.76 if pointed else 0.62)
            # Slight draped cowl flare at front opening
            rim_flare = 1.08 if tv < 0.22 else 1.0
            sx = sa * rx * rim_flare * taper
            sz = ca * rz * rim_flare * taper
            # Slight pointed ridge at top crown
            crown_peak = (0.018 if pointed else 0.008) * max(0.0, ca) ** 3 * (1.0 - 0.3 * tv)
            # Y goes from front rim (-ry - depth_fwd) back to (+ry + peak_back)
            y_front = -ry - depth_fwd * (0.65 + 0.35 * max(0.0, ca))
            y_back = ry + peak_back * (1.25 if pointed else 0.85)
            sy = y_front + (y_back - y_front) * (tv ** 0.92)
            # Back tip droops down slightly
            droop = -0.045 * (tv ** 2.2) * (1.2 if pointed else 0.7)
            pt = Vector((hc.x + sx, hc.y + sy, hc.z + sz + crown_peak + droop))
            row.append(bm.verts.new(pt))
        grid.append(row)

    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))

    # Close the back tail seam cleanly
    back_row = grid[-1]
    back_center = sum((v.co for v in back_row), Vector()) / len(back_row)
    tip_v = bm.verts.new(back_center + Vector((0.0, 0.018 if pointed else 0.008, -0.012)))
    for iu in range(u_segs):
        bm.faces.new((back_row[iu], back_row[iu + 1], tip_v))

    hood = make_bmesh_obj(name, bm, mat, smooth=True)
    solidify_and_apply(hood, 0.012, offset=1.0, subsurf=1, smooth=True)
    return hood


def _ensure_mat_uses_vcol(mat):
    """Clone or wire ShaderNodeVertexColor('Col') into a solid-color material so GLB & renders show the wash."""
    if not mat or not mat.node_tree:
        return mat
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if not bsdf:
        return mat
    bc = bsdf.inputs.get("Base Color")
    if bc and bc.is_linked:
        # Leave textured/already-vertex-colored materials untouched!
        return mat
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    nt.links.new(vcol.outputs["Color"], bc)
    return mat


def apply_miniature_paint_wash(all_objs):
    """
    Hand-painted tabletop miniature finish pass (Nuln Oil / Agrax Earthshade crevice wash +
    zenithal drybrush edge highlight + scene BVH contact AO + subtle hem/boot weathering).
    Applies automatically to all non-emissive solid-color parts without disturbing UV-textured faces!
    """
    bpy.context.view_layer.update()
    mesh_objs = [o for o in all_objs if o.type == "MESH" and len(o.data.vertices) > 0 and len(o.data.polygons) > 0]
    if not mesh_objs:
        return

    # 1. Build a unified BVH tree of opaque meshes for crisp contact ambient occlusion
    bm_all = bmesh.new()
    for o in mesh_objs:
        mat = o.data.materials[0] if o.data.materials else None
        mt = int(mat.get("mobile_mat_type", 0)) if mat else 0
        if mt == 4:  # skip translucent energy auras from casting dark AO shadows
            continue
        tmp_bm = bmesh.new()
        tmp_bm.from_mesh(o.data)
        tmp_bm.transform(o.matrix_world)
        v_map = [bm_all.verts.new(v.co) for v in tmp_bm.verts]
        for f in tmp_bm.faces:
            try:
                bm_all.faces.new([v_map[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp_bm.free()
    bmesh.ops.triangulate(bm_all, faces=bm_all.faces)
    bvh = BVHTree.FromBMesh(bm_all)
    bm_all.free()

    # 8 well-distributed hemisphere AO sample directions in tangent space
    ao_dirs_local = []
    for k in range(6):
        a = k * (math.pi / 3.0) + 0.25
        ao_dirs_local.append(Vector((math.cos(a) * 0.72, math.sin(a) * 0.72, 0.69)).normalized())
    ao_dirs_local.append(Vector((0.25, -0.25, 0.94)).normalized())
    ao_dirs_local.append(Vector((-0.25, 0.25, 0.94)).normalized())

    mats_to_patch = []
    mats_seen = set()

    for o in mesh_objs:
        # Skip objects that already have baked UV/custom vertex colors (e.g. StudioHero body/face!)
        if o.data.color_attributes.get("Col") is not None:
            continue
        mat = o.data.materials[0] if o.data.materials else None
        if not mat:
            continue
        mt = int(mat.get("mobile_mat_type", 0))
        if mt in (3, 4):  # Leave glowing emissives & translucent spells pure!
            continue
        # Skip textured image materials (check BEFORE we patch any solid-color materials!)
        if mat.node_tree:
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf and bsdf.inputs["Base Color"].is_linked:
                continue

        base_hex = str(mat.get("mobile_hex", "#888888"))
        br, bg, bb = hex_to_srgb(base_hex)
        is_rim = "baserim" in o.name.lower()
        is_metal = (mt == 1)

        # Build vertex adjacency once for fast geometric curvature (crevice wash + drybrush!)
        n_v = len(o.data.vertices)
        adj = [[] for _ in range(n_v)]
        for e in o.data.edges:
            a, b = e.vertices[0], e.vertices[1]
            adj[a].append(b)
            adj[b].append(a)

        mw = o.matrix_world
        rot3 = mw.to_3x3().inverted_safe().transposed()
        w_pos = [mw @ v.co for v in o.data.vertices]
        w_nrm = [(rot3 @ v.normal).normalized() for v in o.data.vertices]

        col_attr = o.data.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
        for vi in range(n_v):
            p = w_pos[vi]
            n = w_nrm[vi]

            if is_rim:
                # Crisp satin-black plastic base rim with very subtle top-lip highlight
                zen = 0.88 + 0.18 * max(0.0, n.z)
                sr = min(1.0, br * zen)
                sg = min(1.0, bg * zen)
                sb = min(1.0, bb * zen)
                col_attr.data[vi].color = (srgb_to_lin(sr), srgb_to_lin(sg), srgb_to_lin(sb), 1.0)
                continue

            # A. Local curvature: positive dot = concave crevice (ink wash), negative = convex ridge (drybrush!)
            nbrs = adj[vi]
            curv = 0.0
            if nbrs:
                avg = Vector((0.0, 0.0, 0.0))
                for ni in nbrs:
                    avg += w_pos[ni]
                avg /= float(len(nbrs))
                diff = avg - p
                dlen = diff.length
                if dlen > 1e-5:
                    curv = max(-1.0, min(1.0, (diff / dlen).dot(n)))

            wash = 1.0 - max(0.0, curv) * (0.34 if is_metal else 0.30)
            drybrush = 1.0 + max(0.0, -curv) * (0.20 if is_metal else 0.12)

            # B. Short-range BVH contact AO (under arms, pauldrons, hood rims, robe folds, boots on base)
            ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
            tx = ref.cross(n).normalized()
            ty = n.cross(tx).normalized()
            occ = 0.0
            orig = p + n * 0.0045
            for ld in ao_dirs_local:
                rd = (tx * ld.x + ty * ld.y + n * ld.z).normalized()
                hit = bvh.ray_cast(orig, rd, 0.135)
                if hit[0] is not None and hit[3] is not None:
                    occ += 1.0 - (hit[3] / 0.135)
            ao = 1.0 - min(0.42, (occ / float(len(ao_dirs_local))) * 0.56)

            # C. Gentle zenithal light + organic painted brushstroke micro-variation
            zen = 0.87 + 0.18 * (n.z * 0.5 + 0.5)
            micro = 1.0 + 0.036 * (
                math.sin(p.x * 29.0 + p.z * 23.0) * math.cos(p.y * 27.0 - p.z * 19.0)
            )
            shade = max(0.42, min(1.26, wash * drybrush * ao * zen * micro))

            # Warm dark sepia shadow bias in crevices (classic miniature Agrax Earthshade feel!)
            shadow_t = max(0.0, 1.0 - shade) * 0.35
            sr = br * shade * (1.0 - shadow_t * 0.10)
            sg = bg * shade * (1.0 - shadow_t * 0.18)
            sb = bb * shade * (1.0 - shadow_t * 0.28)

            # Subtle earthy mud/dust weathering near the base surface (z in 0.08..0.34)
            if 0.082 < p.z < 0.34 and not ("base" in o.name.lower()):
                dust = (1.0 - (p.z - 0.082) / 0.258) ** 1.7 * (0.14 if not is_metal else 0.09)
                sr = sr * (1.0 - dust) + 0.30 * dust
                sg = sg * (1.0 - dust) + 0.25 * dust
                sb = sb * (1.0 - dust) + 0.19 * dust

            col_attr.data[vi].color = (
                srgb_to_lin(max(0.0, min(1.0, sr))),
                srgb_to_lin(max(0.0, min(1.0, sg))),
                srgb_to_lin(max(0.0, min(1.0, sb))),
                1.0,
            )

        if mat.name not in mats_seen:
            mats_to_patch.append(mat)
            mats_seen.add(mat.name)

    for mat in mats_to_patch:
        _ensure_mat_uses_vcol(mat)


def export_and_verify_mini(mini_id, all_objs, models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR, mobile_target_tris=10200):
    """Ground miniature cleanly at Z=0, apply hand-painted wash/AO, export GLB + high-detail WebGL2 JSON, and render 5-angle QA PNG."""
    os.makedirs(models_dir, exist_ok=True)
    os.makedirs(mobile_dir, exist_ok=True)
    os.makedirs(audit_dir, exist_ok=True)

    ground_scene_objects(all_objs, 0.0)
    apply_miniature_paint_wash(all_objs)
    v_cnt = sum(len(o.data.vertices) for o in all_objs if o.type == "MESH")
    t_cnt = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in all_objs if o.type == "MESH")
    print(f"[FANTASY MINI] {mini_id}: {v_cnt} verts, {t_cnt} tris ({len([o for o in all_objs if o.type == 'MESH'])} parts)")

    export_hero_dual(mini_id, all_objs, models_dir, mobile_dir, mobile_target_tris=mobile_target_tris)
    if audit_dir:
        render_hero_verification_sheet(
            mini_id,
            os.path.join(models_dir, f"{mini_id}.glb"),
            os.path.join(audit_dir, f"{mini_id}_sheet.png"),
            base_glb_path=None,
        )


def render_terrain_verification_sheet(terrain_id, glb_path, out_png):
    """Render a clean 4-angle studio QA strip (Front-3/4, Side-3/4, Back-3/4, Isometric Top-3/4) for modular 3D terrain."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        return

    # Measure combined world bounding box
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        mw = o.matrix_world
        for corner in o.bound_box:
            w = mw @ Vector(corner)
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    center = (mn + mx) * 0.5
    size = mx - mn
    rad = max(0.6, size.length * 0.5)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 460
    scene.render.resolution_y = 460
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("TerrainQAWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.058, 0.082, 1.0)
        bg.inputs[1].default_value = 0.72

    # Warm sunlight + cool fill + rim lights
    for lname, ltype, energy, col, loc, rot in [
        ("KeySun", "SUN", 3.6, (1.0, 0.93, 0.82), (0, 0, 5), (math.radians(48), math.radians(14), math.radians(-35))),
        ("FillSun", "SUN", 1.2, (0.68, 0.80, 1.0), (0, 0, 5), (math.radians(60), 0.0, math.radians(135))),
        ("RimSun", "SUN", 1.4, (1.0, 0.82, 0.58), (0, 0, 5), (math.radians(38), 0.0, math.radians(175))),
    ]:
        ld = bpy.data.lights.new(lname, type=ltype)
        ld.energy = energy
        ld.color = col
        lo = bpy.data.objects.new(lname, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = rot

    cam_d = bpy.data.cameras.new("QACam")
    cam_d.lens = 48.0
    cam_o = bpy.data.objects.new("QACam", cam_d)
    bpy.context.scene.collection.objects.link(cam_o)
    scene.camera = cam_o

    dist = rad * 2.85
    views = [
        (math.radians(-28), math.radians(24)),
        (math.radians(52), math.radians(24)),
        (math.radians(152), math.radians(24)),
        (math.radians(-35), math.radians(52)),
    ]

    import tempfile
    import numpy as np
    tmp_dir = tempfile.mkdtemp(prefix=f"qa_{terrain_id}_")
    panels = []
    for vi, (yaw, pitch) in enumerate(views):
        ex = center.x + math.sin(yaw) * math.cos(pitch) * dist
        ey = center.y - math.cos(yaw) * math.cos(pitch) * dist
        ez = center.z + math.sin(pitch) * dist
        cam_o.location = (ex, ey, ez)
        direction = (center - cam_o.location).normalized()
        cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        fp = os.path.join(tmp_dir, f"v{vi}.png")
        scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(fp)
        w, h = img.size
        px = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))[:, :, :3]
        panels.append(px)
        bpy.data.images.remove(img)

    # Stitch 4 views side-by-side with crisp dark borders
    sep = np.full((panels[0].shape[0], 6, 3), 0.14, dtype=np.float32)
    strip = np.concatenate([panels[0], sep, panels[1], sep, panels[2], sep, panels[3]], axis=1)
    from studio_hero_engine import _write_png_rgb
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    _write_png_rgb(out_png, strip)
    print(f"[TERRAIN QA SHEET] {out_png}")


def export_and_verify_terrain(terrain_id, all_objs, models_dir=MODELS_DIR, mobile_dir=MOBILE_DIR, audit_dir=AUDIT_DIR, mobile_target_tris=9500):
    """Ground modular 3D terrain piece at Z=0, apply hand-painted wash/AO, export GLB + WebGL2 JSON, and render 4-angle QA PNG."""
    os.makedirs(models_dir, exist_ok=True)
    os.makedirs(mobile_dir, exist_ok=True)
    os.makedirs(audit_dir, exist_ok=True)

    ground_scene_objects(all_objs, 0.0)
    apply_miniature_paint_wash(all_objs)
    v_cnt = sum(len(o.data.vertices) for o in all_objs if o.type == "MESH")
    t_cnt = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in all_objs if o.type == "MESH")
    print(f"[FANTASY TERRAIN] {terrain_id}: {v_cnt} verts, {t_cnt} tris ({len([o for o in all_objs if o.type == 'MESH'])} parts)")

    export_hero_dual(terrain_id, all_objs, models_dir, mobile_dir, mobile_target_tris=mobile_target_tris)
    if audit_dir:
        render_terrain_verification_sheet(
            terrain_id,
            os.path.join(models_dir, f"{terrain_id}.glb"),
            os.path.join(audit_dir, f"{terrain_id}_sheet.png"),
        )
