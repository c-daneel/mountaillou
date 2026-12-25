"""
MONTAILLOU TABLETOP RPG — Core Overworld Architectural Terracing & Cliff Kit (Batch 1)
Blender 5.2.1

Builds, exports (.glb + mobile .json), and renders 4-angle studio QA sheets for:
  1. kit_retaining_wall_straight — Modular mossy Pyrenean dry-stone retaining wall (4.0 x 0.95 x 1.65)
  2. kit_retaining_wall_curved   — Sweeping 90-deg dry-stone terrace wall w/ pasture rail (4.0 x 4.0 x 1.45)
  3. kit_stone_staircase_wide    — Carved 8-step medieval stone staircase w/ cheek walls & lantern (2.6 x 3.2 x 1.75)
  4. kit_limestone_cliff_face    — Stratified Pyrenean limestone cliff outcrop w/ alpine shelf (4.8 x 2.8 x 3.4)
  5. kit_limestone_cave_den      — Rocky alpine wolf/bear den & cliff overhang w/ bones (5.2 x 4.0 x 3.1)
  6. kit_cliff_crypt_grate       — Sheer Chateau crag w/ Gothic crypt arch, iron grate, torches & violet glow (4.2 x 2.6 x 3.4)

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y; grounded cleanly at Z = 0.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

BLENDER_DIR = os.path.dirname(os.path.abspath(__file__))
if BLENDER_DIR not in sys.path:
    sys.path.insert(0, BLENDER_DIR)

from fantasy_shared import (
    clear_scene,
    export_and_verify_terrain,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ---------------------------------------------------------------------------
# Reusable Architectural Masonry, Stratified Rock & Organic Foliage Helpers
# ---------------------------------------------------------------------------

def _merge_tmp_bm(dst, tmp):
    vmap = [dst.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        try:
            dst.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_rock_slab(
    bm,
    center,
    size,
    rot_mat3=None,
    seed=0,
    segs_x=4,
    segs_y=3,
    segs_z=2,
    jag=0.11,
    strata=0.055,
    flat_top=False,
    flat_bottom=False,
    taper_top=0.94,
):
    """
    Create a crisp, angular, hand-carved stratified limestone rock slab/block.
    Watertight grid-subdivided box with sedimentary horizontal ledge displacement
    and angular fracture facets (tabletop plaster/foam miniature cliff look!).
    """
    rng = random.Random(seed)
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    tmp = bmesh.new()

    nx = max(2, int(segs_x))
    ny = max(2, int(segs_y))
    nz = max(2, int(segs_z))

    vgrid = {}
    phase_x = rng.uniform(0.0, 6.28)
    phase_y = rng.uniform(0.0, 6.28)
    phase_z = rng.uniform(0.0, 6.28)

    for ix in range(nx + 1):
        for iy in range(ny + 1):
            for iz in range(nz + 1):
                on_b = (ix in (0, nx)) or (iy in (0, ny)) or (iz in (0, nz))
                if not on_b:
                    continue
                ux = (ix / float(nx)) - 0.5
                uy = (iy / float(ny)) - 0.5
                uz = (iz / float(nz)) - 0.5

                top_f = 0.5 + uz
                tscale = 1.0 + (taper_top - 1.0) * top_f

                px = ux * sx * tscale
                py = uy * sy * tscale
                pz = uz * sz

                n1 = math.sin(ux * 5.7 + phase_x) * math.cos(uy * 4.9 + phase_y)
                n2 = math.sin(uz * 7.3 + phase_z) * math.cos(ux * 6.3 - uy * 5.1)
                n3 = math.sin((ux * 9.1 + uy * 8.3 + uz * 4.2) + phase_x)
                st = math.sin(uz * math.pi * 2.5 + phase_z) * strata

                edge_dist = (1.0 if ix in (0, nx) else 0.0) + (1.0 if iy in (0, ny) else 0.0)
                corner_pull = 0.93 if edge_dist >= 2.0 else 1.0
                px *= corner_pull
                py *= corner_pull

                dx = (n1 * 0.55 + n3 * 0.45) * jag * sx + (st * sx * (1.0 if ux >= 0 else -1.0))
                dy = (n2 * 0.55 + n3 * 0.45) * jag * sy + (st * sy * (1.0 if uy >= 0 else -1.0))
                dz = (n1 * 0.40 + n2 * 0.60) * jag * 0.65 * sz

                if flat_bottom and iz == 0:
                    dz = 0.0
                    pz = -0.5 * sz
                if flat_top and iz == nz:
                    dz *= 0.22

                vgrid[(ix, iy, iz)] = tmp.verts.new(Vector((px + dx, py + dy, pz + dz)))

    def add_quad(a, b, c, d):
        try:
            tmp.faces.new((a, b, c, d))
        except ValueError:
            pass

    for ix in range(nx):
        for iy in range(ny):
            add_quad(
                vgrid[(ix, iy, 0)], vgrid[(ix, iy + 1, 0)],
                vgrid[(ix + 1, iy + 1, 0)], vgrid[(ix + 1, iy, 0)],
            )
            add_quad(
                vgrid[(ix, iy, nz)], vgrid[(ix + 1, iy, nz)],
                vgrid[(ix + 1, iy + 1, nz)], vgrid[(ix, iy + 1, nz)],
            )
    for ix in range(nx):
        for iz in range(nz):
            add_quad(
                vgrid[(ix, 0, iz)], vgrid[(ix + 1, 0, iz)],
                vgrid[(ix + 1, 0, iz + 1)], vgrid[(ix, 0, iz + 1)],
            )
            add_quad(
                vgrid[(ix + 1, ny, iz)], vgrid[(ix, ny, iz)],
                vgrid[(ix, ny, iz + 1)], vgrid[(ix + 1, ny, iz + 1)],
            )
    for iy in range(ny):
        for iz in range(nz):
            add_quad(
                vgrid[(0, iy + 1, iz)], vgrid[(0, iy, iz)],
                vgrid[(0, iy, iz + 1)], vgrid[(0, iy + 1, iz + 1)],
            )
            add_quad(
                vgrid[(nx, iy, iz)], vgrid[(nx, iy + 1, iz)],
                vgrid[(nx, iy + 1, iz + 1)], vgrid[(nx, iy, iz + 1)],
            )

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    _merge_tmp_bm(bm, tmp)


def bm_add_boulder(bm, center, radii, seed=0, subdiv=1, flat_bottom=True):
    """Add an angular faceted limestone boulder / scree rock (watertight)."""
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=1.0)
    rx, ry, rz = float(radii[0]), float(radii[1]), float(radii[2])
    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    for v in tmp.verts:
        d = v.co.copy()
        n = 1.0 + 0.16 * math.sin(d.x * 3.7 + p1) * math.cos(d.y * 4.1 + p2) + 0.10 * math.sin(d.z * 5.2 - p1)
        v.co = Vector((d.x * rx * n, d.y * ry * n, d.z * rz * n))
        if flat_bottom and v.co.z < -rz * 0.45:
            v.co.z = -rz * 0.45
    rm = rot_deg(rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(0, 180)).to_4x4()
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    _merge_tmp_bm(bm, tmp)


def bm_add_turf_mound(bm, center, radii, seed=0, subdiv=2, dome=0.55):
    """
    Build an organic, softly rounded alpine turf / mossy meadow cap with sloped
    skirts that tuck naturally into rocky cliff tops (NO flat boxy coasters!).
    """
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=1.0)
    rx, ry, rz = float(radii[0]), float(radii[1]), float(radii[2])
    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    for v in tmp.verts:
        d = v.co.copy()
        ang = math.atan2(d.y, d.x)
        # Organic scalloped outline along perimeter
        outline = 1.0 + 0.11 * math.sin(ang * 3.0 + p1) + 0.07 * math.cos(ang * 5.0 + p2)
        px = d.x * rx * outline
        py = d.y * ry * outline
        if d.z >= 0.0:
            # Gently undulating alpine meadow top
            undul = 1.0 + 0.14 * math.sin(d.x * 3.8 + p1) * math.cos(d.y * 3.5 + p2)
            pz = (d.z ** dome) * rz * undul
        else:
            # Tucked lower root skirt anchored cleanly inside cliff rock
            pz = d.z * rz * 0.72
        v.co = Vector((px, py, pz))
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)), verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    _merge_tmp_bm(bm, tmp)


def bm_add_moss_cushion(bm, center, rx, ry, rz, seed=0, lobes=4):
    """Add organic multi-lobe rounded moss pillows clinging to stone ledges or bases."""
    rng = random.Random(seed)
    c = Vector(center)
    for i in range(lobes):
        ang = (2.0 * math.pi * i / float(max(1, lobes - 1))) + rng.uniform(-0.4, 0.4) if i > 0 else 0.0
        ox = math.cos(ang) * rx * rng.uniform(0.35, 0.65) if i > 0 else 0.0
        oy = math.sin(ang) * ry * rng.uniform(0.35, 0.65) if i > 0 else 0.0
        oz = rng.uniform(-rz * 0.15, rz * 0.18) if i > 0 else 0.0
        sc = 0.85 if i == 0 else rng.uniform(0.45, 0.75)
        bm_add_boulder(
            bm,
            c + Vector((ox, oy, oz)),
            (rx * sc, ry * sc, rz * sc),
            seed=seed * 13 + i * 7,
            subdiv=1,
            flat_bottom=True,
        )


def bm_add_grass_tuft(bm, pos, scale=0.18, seed=0, blades=6):
    """Add a crisp tabletop miniature grass tuft made of splayed tapered 3D blades."""
    rng = random.Random(seed)
    base = Vector(pos)
    for i in range(blades):
        ang = (2.0 * math.pi * i / float(blades)) + rng.uniform(-0.32, 0.32)
        tilt = rng.uniform(0.24, 0.58)
        h = scale * rng.uniform(0.75, 1.28)
        w = scale * rng.uniform(0.15, 0.24)
        dx = math.cos(ang)
        dy = math.sin(ang)
        tx = -dy
        ty = dx
        b_center = base + Vector((dx * scale * 0.10, dy * scale * 0.10, 0.0))
        v0 = bm.verts.new(b_center + Vector((tx * w * 0.5, ty * w * 0.5, 0.0)))
        v1 = bm.verts.new(b_center + Vector((-tx * w * 0.5, -ty * w * 0.5, 0.0)))
        v2 = bm.verts.new(b_center + Vector((dx * w * 0.35, dy * w * 0.35, 0.0)))
        tip = bm.verts.new(b_center + Vector((dx * h * tilt, dy * h * tilt, h)))
        try:
            bm.faces.new((v0, v1, tip))
            bm.faces.new((v1, v2, tip))
            bm.faces.new((v2, v0, tip))
            bm.faces.new((v0, v2, v1))
        except ValueError:
            pass


def bm_add_cascading_ivy(bm_ivy_dark, bm_ivy_bright, start_pos, out_normal, drop_len=0.65, width=0.28, seed=0):
    """Add cascading emerald ivy vines & leaf clusters draping proudly over a wall/cliff face."""
    rng = random.Random(seed)
    n = out_normal.normalized()
    up = Vector((0.0, 0.0, 1.0))
    right = up.cross(n)
    if right.length < 1e-4:
        right = Vector((1.0, 0.0, 0.0))
    else:
        right.normalize()

    p_top = Vector(start_pos) + n * 0.036
    n_tendrils = 2 if width < 0.32 else 3
    for ti in range(n_tendrils):
        u_off = (ti - (n_tendrils - 1) * 0.5) * (width * 0.45)
        t_len = drop_len * rng.uniform(0.62, 1.05)
        segs = max(3, int(t_len / 0.16))
        prev = p_top + right * u_off
        for si in range(1, segs + 1):
            frac = si / float(segs)
            wiggle = math.sin(frac * 5.0 + ti * 2.1 + seed) * width * 0.18
            nxt = p_top + right * (u_off + wiggle) - up * (t_len * frac) + n * rng.uniform(-0.006, 0.012)
            bm_add_cyl_between(bm_ivy_dark, prev, nxt, 0.015, 0.012, segs=5)
            for li in range(2):
                l_pos = prev.lerp(nxt, rng.uniform(0.25, 0.90)) + right * rng.uniform(-0.055, 0.055) + n * rng.uniform(0.010, 0.024)
                l_bm = bm_ivy_bright if ((si + li + ti) % 2 == 0) else bm_ivy_dark
                lsz = rng.uniform(0.055, 0.095)
                bm_add_chamfer_box(
                    l_bm,
                    l_pos,
                    (lsz, lsz * 0.55, lsz * 0.85),
                    rot_deg(rng.uniform(-22, 22), rng.uniform(-22, 22), rng.uniform(0, 180)),
                    bevel=lsz * 0.24,
                    segs=1,
                )
            prev = nxt


def bm_add_iron_bracket_lantern(bm_iron, bm_glow, mount_pt, out_dir):
    """Build a charming medieval forged-iron wall-bracket lantern with warm amber glass."""
    p = Vector(mount_pt)
    n = out_dir.normalized()
    up = Vector((0.0, 0.0, 1.0))
    side = up.cross(n).normalized()
    rot3 = Matrix((
        (side.x, n.x, up.x),
        (side.y, n.y, up.y),
        (side.z, n.z, up.z),
    ))
    bm_add_chamfer_box(bm_iron, p + n * 0.015, (0.085, 0.030, 0.22), rot3, bevel=0.005)
    arm_start = p + up * 0.085 + n * 0.02
    arm_tip = arm_start + n * 0.22
    bm_add_beam_between(bm_iron, arm_start, arm_tip, 0.022, 0.022, bevel=0.003)
    bm_add_beam_between(bm_iron, p - up * 0.065 + n * 0.02, arm_start + n * 0.14, 0.018, 0.018, bevel=0.002)
    top_cap = arm_tip - up * 0.045
    bm_add_cyl_between(bm_iron, arm_tip, top_cap, 0.010, 0.010, segs=6)
    bm_add_cyl_between(bm_iron, top_cap, top_cap - up * 0.065, 0.024, 0.095, segs=6)
    glass_top = top_cap - up * 0.068
    glass_bot = glass_top - up * 0.145
    bm_add_cyl_between(bm_glow, glass_top, glass_bot, 0.064, 0.052, segs=6)
    for k in range(6):
        a = k * (math.pi / 3.0)
        off_top = (side * math.cos(a) + n * math.sin(a)) * 0.074
        off_bot = (side * math.cos(a) + n * math.sin(a)) * 0.060
        bm_add_cyl_between(bm_iron, glass_top + off_top, glass_bot + off_bot, 0.008, 0.008, segs=5)
    bm_add_cyl_between(bm_iron, glass_bot, glass_bot - up * 0.028, 0.072, 0.045, segs=6)
    bm_add_cyl_between(bm_iron, glass_bot - up * 0.028, glass_bot - up * 0.065, 0.022, 0.006, segs=6)


def bm_add_wall_torch(bm_iron, bm_wood, bm_flame_out, bm_flame_in, mount_pt, out_dir, tilt_deg=24.0):
    """Build a medieval iron-sconce wall torch with flickering layered flame."""
    p = Vector(mount_pt)
    n = out_dir.normalized()
    up = Vector((0.0, 0.0, 1.0))
    side = up.cross(n).normalized()
    rot3 = Matrix((
        (side.x, n.x, up.x),
        (side.y, n.y, up.y),
        (side.z, n.z, up.z),
    ))
    bm_add_chamfer_box(bm_iron, p + n * 0.018, (0.095, 0.036, 0.24), rot3, bevel=0.006)
    collar = p + n * 0.13 + up * 0.02
    bm_add_beam_between(bm_iron, p + n * 0.02 + up * 0.02, collar, 0.028, 0.024, bevel=0.003)
    bm_add_beam_between(bm_iron, p + n * 0.02 - up * 0.08, collar - up * 0.01, 0.022, 0.020, bevel=0.003)

    t_rad = math.radians(tilt_deg)
    t_dir = (up * math.cos(t_rad) + n * math.sin(t_rad)).normalized()
    shaft_bot = collar - t_dir * 0.20
    shaft_top = collar + t_dir * 0.26
    bm_add_cyl_between(bm_wood, shaft_bot, shaft_top, 0.024, 0.034, segs=8)
    bm_add_cyl_between(bm_iron, collar - t_dir * 0.03, collar + t_dir * 0.03, 0.044, 0.044, segs=8)
    bm_add_cyl_between(bm_iron, shaft_top - t_dir * 0.02, shaft_top + t_dir * 0.075, 0.042, 0.072, segs=8)
    for k in range(4):
        a = k * (math.pi * 0.5) + 0.35
        r_vec = side * math.cos(a) + n * math.sin(a)
        bm_add_cyl_between(
            bm_iron,
            shaft_top + r_vec * 0.042,
            shaft_top + t_dir * 0.11 + r_vec * 0.078,
            0.009, 0.007, segs=5,
        )
    f_base = shaft_top + t_dir * 0.068
    # Layered golden inner + flickering orange outer flames
    bm_add_cyl_between(bm_flame_out, f_base, f_base + up * 0.13, 0.056, 0.068, segs=8)
    bm_add_cyl_between(bm_flame_out, f_base + up * 0.13, f_base + up * 0.32 + side * 0.016, 0.068, 0.008, segs=8)
    bm_add_cyl_between(bm_flame_out, f_base + up * 0.08 - side * 0.026, f_base + up * 0.23 - side * 0.050, 0.034, 0.006, segs=6)
    # Bright golden heart proud slightly on -Y side so it gleams crisply
    bm_add_cyl_between(bm_flame_in, f_base + n * 0.022 + up * 0.02, f_base + n * 0.018 + up * 0.19, 0.040, 0.010, segs=7)


def bm_add_bone(bm, p0, p1, radius=0.024):
    """Add a weathered bleached animal femur bone with knobby condyle ends."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    vec = p1 - p0
    if vec.length < 1e-4:
        return
    axis = vec.normalized()
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    side = axis.cross(ref).normalized()
    bm_add_cyl_between(bm, p0, p1, radius, radius * 0.92, segs=7)
    for pt in (p0, p1):
        for sgn in (-1.0, 1.0):
            bm_add_boulder(
                bm, pt + side * (sgn * radius * 0.72),
                (radius * 1.15, radius * 1.0, radius * 0.95),
                seed=int((pt.x + pt.y) * 100), subdiv=1, flat_bottom=False,
            )


def _print_bbox(tag, objs):
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for corner in o.bound_box:
            w = mw @ Vector(corner)
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn
    print(f"[BBOX] {tag}: size=({sz.x:.2f}, {sz.y:.2f}, {sz.z:.2f}) min=({mn.x:.2f}, {mn.y:.2f}, {mn.z:.2f}) max=({mx.x:.2f}, {mx.y:.2f}, {mx.z:.2f})")


# ---------------------------------------------------------------------------
# Shared Pyrenean Limestone Palette Factory
# ---------------------------------------------------------------------------

def make_pyrenean_mats(prefix, dark_crag=False):
    if dark_crag:
        return {
            "mortar": make_pbr_mat(f"{prefix}_Mortar", "#2a2d32", roughness=0.92, mobile_mat_type=0),
            "stone_a": make_pbr_mat(f"{prefix}_CragDark", "#464a50", roughness=0.88, mobile_mat_type=0),
            "stone_b": make_pbr_mat(f"{prefix}_CragMid", "#5c6168", roughness=0.85, mobile_mat_type=0),
            "stone_c": make_pbr_mat(f"{prefix}_CragDeep", "#35393f", roughness=0.90, mobile_mat_type=0),
            "coping": make_pbr_mat(f"{prefix}_ArchStone", "#7b8087", roughness=0.82, mobile_mat_type=0),
            "turf": make_pbr_mat(f"{prefix}_Turf", "#45562b", roughness=0.88, mobile_mat_type=0),
            "moss_dark": make_pbr_mat(f"{prefix}_MossDark", "#334e25", roughness=0.89, mobile_mat_type=0),
            "moss_bright": make_pbr_mat(f"{prefix}_MossBright", "#4c7031", roughness=0.86, mobile_mat_type=0),
            "grass": make_pbr_mat(f"{prefix}_Grass", "#5a7033", roughness=0.86, mobile_mat_type=0),
            "wood_dark": make_pbr_mat(f"{prefix}_WoodDark", "#4a3625", roughness=0.84, mobile_mat_type=0),
            "wood_light": make_pbr_mat(f"{prefix}_WoodLight", "#6b5239", roughness=0.82, mobile_mat_type=0),
            "iron": make_pbr_mat(f"{prefix}_Iron", "#24272c", metallic=0.80, roughness=0.38, mobile_mat_type=1),
        }
    return {
        "mortar": make_pbr_mat(f"{prefix}_Mortar", "#696256", roughness=0.92, mobile_mat_type=0),
        "stone_a": make_pbr_mat(f"{prefix}_LimePale", "#bfb49d", roughness=0.84, mobile_mat_type=0),
        "stone_b": make_pbr_mat(f"{prefix}_LimeMid", "#a39883", roughness=0.86, mobile_mat_type=0),
        "stone_c": make_pbr_mat(f"{prefix}_LimeGrey", "#888072", roughness=0.88, mobile_mat_type=0),
        "coping": make_pbr_mat(f"{prefix}_Coping", "#cbc2ae", roughness=0.80, mobile_mat_type=0),
        "turf": make_pbr_mat(f"{prefix}_Turf", "#5e6f35", roughness=0.88, mobile_mat_type=0),
        "moss_dark": make_pbr_mat(f"{prefix}_MossDark", "#3b5b2a", roughness=0.88, mobile_mat_type=0),
        "moss_bright": make_pbr_mat(f"{prefix}_MossBright", "#527834", roughness=0.85, mobile_mat_type=0),
        "grass": make_pbr_mat(f"{prefix}_Grass", "#6d803b", roughness=0.84, mobile_mat_type=0),
        "wood_dark": make_pbr_mat(f"{prefix}_WoodDark", "#5c4530", roughness=0.84, mobile_mat_type=0),
        "wood_light": make_pbr_mat(f"{prefix}_WoodLight", "#7a6044", roughness=0.82, mobile_mat_type=0),
        "iron": make_pbr_mat(f"{prefix}_Iron", "#282b30", metallic=0.80, roughness=0.38, mobile_mat_type=1),
    }


# ---------------------------------------------------------------------------
# 1. kit_retaining_wall_straight (4.0u X, 0.95u Y, 1.65u Z)
# ---------------------------------------------------------------------------

def build_kit_retaining_wall_straight():
    clear_scene()
    rng = random.Random(201)
    mats = make_pyrenean_mats("WallStr")

    bm_mortar = bmesh.new()
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_cope = bmesh.new()
    bm_md = bmesh.new()
    bm_mb = bmesh.new()
    bm_grass = bmesh.new()
    stone_bms = [bm_sa, bm_sb, bm_sc]

    half_x = 2.00  # Exact 4.00u X span for seamless end-to-end tiling!
    z_core_top = 1.48
    z_cope_top = 1.65

    # 1. Solid battered stone-mortar core (tightened to exact ~0.95u total Y depth)
    y_bot = 0.35
    y_top = 0.29
    prof = [(-y_bot, 0.0), (y_bot, 0.0), (y_top, z_core_top), (-y_top, z_core_top)]
    vl = [bm_mortar.verts.new(Vector((-half_x, py, pz))) for py, pz in prof]
    vr = [bm_mortar.verts.new(Vector((half_x, py, pz))) for py, pz in prof]
    for i in range(4):
        ni = (i + 1) % 4
        bm_mortar.faces.new((vl[i], vl[ni], vr[ni], vr[i]))
    bm_mortar.faces.new(list(reversed(vl)))
    bm_mortar.faces.new(vr)

    # 2. Six courses of hand-laid rough-cut chamfered Pyrenean limestone blocks
    courses = 6
    course_h = z_core_top / float(courses)
    for ci in range(courses):
        z0 = ci * course_h
        zc = z0 + course_h * 0.5
        t_h = zc / z_core_top
        y_face = y_bot + (y_top - y_bot) * t_h

        for side_y in (-1.0, 1.0):
            n_blocks = 8 if (ci % 2 == 0) else 9
            xs = [-half_x]
            for bi in range(1, n_blocks):
                base_x = -half_x + (4.0 * bi / float(n_blocks))
                jitter = rng.uniform(-0.08, 0.08)
                xs.append(max(xs[-1] + 0.24, min(half_x - 0.24, base_x + jitter)))
            xs.append(half_x)

            for bi in range(n_blocks):
                xa, xb = xs[bi], xs[bi + 1]
                bw = (xb - xa) - 0.016
                bx = 0.5 * (xa + xb)
                bh = course_h * rng.uniform(0.88, 0.96)
                protrude = rng.uniform(0.038, 0.065) if side_y < 0 else rng.uniform(0.030, 0.052)
                bd = 0.13
                by = side_y * (y_face + protrude - bd * 0.5)
                ang_z = 0.0 if bi in (0, n_blocks - 1) else rng.uniform(-1.6, 1.6)
                ang_x = side_y * 2.2 + rng.uniform(-1.0, 1.0)
                sbm = stone_bms[(ci * 3 + bi + (0 if side_y < 0 else 1)) % 3]
                bm_add_chamfer_box(
                    sbm,
                    Vector((bx, by, zc)),
                    (bw, bd, bh),
                    rot_deg(ang_x, rng.uniform(-1.2, 1.2), ang_z),
                    bevel=0.022,
                    segs=1,
                )

    # 3. Subtle stepped vertical buttress pilaster at center (X in [-0.34, +0.34]) on front (-Y)
    pil_tiers = [
        (0.00, 0.50, 0.66, 0.12),
        (0.50, 0.98, 0.60, 0.095),
        (0.98, 1.38, 0.54, 0.075),
    ]
    for ti, (za, zb, pw, p_out) in enumerate(pil_tiers):
        zc = 0.5 * (za + zb)
        t_h = zc / z_core_top
        y_face = y_bot + (y_top - y_bot) * t_h
        sub_h = (zb - za) * 0.5
        for si in range(2):
            szc = za + (si + 0.5) * sub_h
            bm_add_chamfer_box(
                bm_sa if (ti + si) % 2 == 0 else bm_sb,
                Vector((0.0, -(y_face + p_out * 0.5), szc)),
                (pw, p_out + 0.11, sub_h * 0.94),
                bevel=0.024,
                segs=1,
            )
    bm_add_chamfer_box(
        bm_cope,
        Vector((0.0, -(y_top + 0.072), 1.43)),
        (0.60, 0.19, 0.095),
        rot_deg(12.0, 0.0, 0.0),
        bevel=0.022,
        segs=1,
    )

    # 4. Heavy beveled flat coping stones crowning the wall (exact X in [-2.0, +2.0], Z = 1.48..1.65)
    n_cope = 8
    cope_w = 4.0 / float(n_cope)
    for ki in range(n_cope):
        cx = -half_x + (ki + 0.5) * cope_w
        ch = (z_cope_top - z_core_top) * rng.uniform(0.94, 1.00)
        w_eff = cope_w - 0.018
        if ki == 0:
            cx -= 0.009
        elif ki == n_cope - 1:
            cx += 0.009
        bm_add_chamfer_box(
            bm_cope if ki % 3 != 2 else bm_sa,
            Vector((cx, 0.0, z_core_top + ch * 0.5)),
            (w_eff, 0.78, ch),
            rot_deg(rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), 0.0),
            bevel=0.028,
            segs=1,
        )

    # 5. Cascading emerald moss & ivy clusters draping down front (-Y) and back (+Y)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((-1.15, -0.33, 1.49)), Vector((0, -1, 0)), drop_len=0.92, width=0.42, seed=11)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((0.88, -0.33, 1.49)), Vector((0, -1, 0)), drop_len=0.78, width=0.36, seed=19)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((-0.44, -0.34, 1.49)), Vector((0, -1, 0)), drop_len=0.52, width=0.22, seed=27)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((1.55, -0.33, 1.49)), Vector((0, -1, 0)), drop_len=0.48, width=0.24, seed=33)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((0.35, 0.33, 1.49)), Vector((0, 1, 0)), drop_len=0.68, width=0.32, seed=41)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((-1.32, 0.33, 1.49)), Vector((0, 1, 0)), drop_len=0.55, width=0.26, seed=49)

    # Organic multi-lobe rounded moss cushions nestled along coping joints & pilaster cap
    for idx, (mx, my, mz, rx) in enumerate([
        (-1.16, -0.31, 1.65, 0.16),
        ( 0.88, -0.30, 1.65, 0.15),
        ( 0.02, -0.38, 1.48, 0.13),
        (-0.56,  0.28, 1.65, 0.14),
        ( 1.42, -0.29, 1.65, 0.13),
    ]):
        bm_add_moss_cushion(bm_mb if idx % 2 == 0 else bm_md, Vector((mx, my, mz)), rx, 0.10, 0.050, seed=51 + idx, lobes=4)

    # 6. Lush base grass tufts, organic moss pillows & nestled small rubble stones (strictly inside X in [-1.92, +1.92])
    base_tufts = [
        (-1.72, -0.43), (-1.28, -0.44), (-0.72, -0.44), (0.58, -0.44),
        ( 1.16, -0.43), ( 1.68, -0.43), (-1.45,  0.41), (-0.30,  0.42), (0.95, 0.42), (1.62, 0.41),
    ]
    for idx, (gx, gy) in enumerate(base_tufts):
        bm_add_grass_tuft(bm_grass, Vector((gx, gy, 0.0)), scale=rng.uniform(0.18, 0.26), seed=70 + idx, blades=7)
        if idx % 2 == 0:
            bm_add_moss_cushion(bm_md, Vector((gx, gy * 0.94, 0.045)), 0.13, 0.075, 0.052, seed=90 + idx, lobes=3)
    for idx, (rx, ry) in enumerate([(-1.52, -0.43), (-0.52, -0.45), (0.78, -0.44), (1.42, -0.43)]):
        bm_add_boulder(stone_bms[idx % 3], Vector((rx, ry, 0.055)), (0.11, 0.075, 0.065), seed=120 + idx, subdiv=1, flat_bottom=True)

    objs = [
        make_bmesh_obj("WallStr_Mortar", bm_mortar, mats["mortar"], smooth=False),
        make_bmesh_obj("WallStr_StoneA", bm_sa, mats["stone_a"], smooth=False),
        make_bmesh_obj("WallStr_StoneB", bm_sb, mats["stone_b"], smooth=False),
        make_bmesh_obj("WallStr_StoneC", bm_sc, mats["stone_c"], smooth=False),
        make_bmesh_obj("WallStr_Coping", bm_cope, mats["coping"], smooth=False),
        make_bmesh_obj("WallStr_MossDark", bm_md, mats["moss_dark"], smooth=False),
        make_bmesh_obj("WallStr_MossBright", bm_mb, mats["moss_bright"], smooth=False),
        make_bmesh_obj("WallStr_Grass", bm_grass, mats["grass"], smooth=False),
    ]
    _print_bbox("kit_retaining_wall_straight", objs)
    export_and_verify_terrain("kit_retaining_wall_straight", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# 2. kit_retaining_wall_curved (4.0u x 4.0u, 1.45u Z)
# ---------------------------------------------------------------------------

def build_kit_retaining_wall_curved():
    clear_scene()
    rng = random.Random(202)
    mats = make_pyrenean_mats("WallCrv")

    bm_mortar = bmesh.new()
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_cope = bmesh.new()
    bm_wood_d = bmesh.new()
    bm_wood_l = bmesh.new()
    bm_md = bmesh.new()
    bm_mb = bmesh.new()
    bm_grass = bmesh.new()
    stone_bms = [bm_sa, bm_sb, bm_sc]

    # 90-degree arc centered at (+1.96, +1.96), r_mid = 3.44 -> spot-on 4.00 x 4.00u footprint!
    arc_c = Vector((1.96, 1.96, 0.0))
    r_mid = 3.44
    half_th_bot = 0.38
    half_th_top = 0.32
    z_core_top = 0.94
    z_cope_top = 1.06
    a0 = math.pi
    a1 = 1.5 * math.pi

    # 1. Watertight curved battered mortar core
    n_arc = 18
    rings = []
    for i in range(n_arc + 1):
        ang = a0 + (a1 - a0) * (i / float(n_arc))
        rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
        pts = [
            arc_c + rad_dir * (r_mid + half_th_bot) + Vector((0, 0, 0.0)),
            arc_c + rad_dir * (r_mid - half_th_bot) + Vector((0, 0, 0.0)),
            arc_c + rad_dir * (r_mid - half_th_top) + Vector((0, 0, z_core_top)),
            arc_c + rad_dir * (r_mid + half_th_top) + Vector((0, 0, z_core_top)),
        ]
        rings.append([bm_mortar.verts.new(p) for p in pts])
    for i in range(n_arc):
        ra, rb = rings[i], rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm_mortar.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_mortar.faces.new(list(reversed(rings[0])))
    bm_mortar.faces.new(rings[-1])

    # 2. Five courses of curved hand-laid chamfered limestone blocks
    courses = 5
    course_h = z_core_top / float(courses)
    for ci in range(courses):
        zc = (ci + 0.5) * course_h
        t_h = zc / z_core_top
        half_th = half_th_bot + (half_th_top - half_th_bot) * t_h
        for face_sgn in (1.0, -1.0):
            n_blk = 13 if face_sgn > 0 else 11
            if ci % 2 == 1:
                n_blk += 1
            for bi in range(n_blk):
                f0 = bi / float(n_blk)
                f1 = (bi + 1) / float(n_blk)
                ang_m = a0 + (a1 - a0) * 0.5 * (f0 + f1)
                d_ang = (a1 - a0) / float(n_blk)
                r_face = r_mid + face_sgn * half_th
                arc_len = r_face * d_ang - 0.018
                protrude = rng.uniform(0.036, 0.064) if face_sgn > 0 else rng.uniform(0.028, 0.050)
                bd = 0.135
                r_pos = r_face + face_sgn * (protrude - bd * 0.5)
                rad_dir = Vector((math.cos(ang_m), math.sin(ang_m), 0.0))
                tan_dir = Vector((-math.sin(ang_m), math.cos(ang_m), 0.0))
                rot3 = Matrix((
                    (tan_dir.x, rad_dir.x, 0.0),
                    (tan_dir.y, rad_dir.y, 0.0),
                    (0.0, 0.0, 1.0),
                )) @ rot_deg(face_sgn * -2.2 + rng.uniform(-1.0, 1.0), rng.uniform(-1.2, 1.2), rng.uniform(-1.4, 1.4))
                sbm = stone_bms[(ci * 2 + bi + (0 if face_sgn > 0 else 1)) % 3]
                bm_add_chamfer_box(
                    sbm,
                    arc_c + rad_dir * r_pos + Vector((0, 0, zc)),
                    (arc_len, bd, course_h * rng.uniform(0.88, 0.96)),
                    rot3,
                    bevel=0.020,
                    segs=1,
                )

    # 3. Squared dressed end stones capping both open ends
    for end_ang in (a0, a1):
        rad_dir = Vector((math.cos(end_ang), math.sin(end_ang), 0.0))
        tan_dir = Vector((-math.sin(end_ang), math.cos(end_ang), 0.0))
        rot3 = Matrix((
            (tan_dir.x, rad_dir.x, 0.0),
            (tan_dir.y, rad_dir.y, 0.0),
            (0.0, 0.0, 1.0),
        ))
        for ci in range(courses):
            zc = (ci + 0.5) * course_h
            bm_add_chamfer_box(
                stone_bms[ci % 3],
                arc_c + rad_dir * r_mid + Vector((0, 0, zc)),
                (0.08, (half_th_bot + half_th_top) * 0.98, course_h * 0.92),
                rot3,
                bevel=0.018,
            )

    # 4. Sixteen radial beveled flat coping stones along the crest (Z = 0.94..1.06)
    n_cope = 16
    for ki in range(n_cope):
        ang_m = a0 + (a1 - a0) * ((ki + 0.5) / float(n_cope))
        d_ang = (a1 - a0) / float(n_cope)
        rad_dir = Vector((math.cos(ang_m), math.sin(ang_m), 0.0))
        tan_dir = Vector((-math.sin(ang_m), math.cos(ang_m), 0.0))
        rot3 = Matrix((
            (tan_dir.x, rad_dir.x, 0.0),
            (tan_dir.y, rad_dir.y, 0.0),
            (0.0, 0.0, 1.0),
        ))
        ch = (z_cope_top - z_core_top) * rng.uniform(0.94, 1.00)
        bm_add_chamfer_box(
            bm_cope if ki % 3 != 1 else bm_sa,
            arc_c + rad_dir * r_mid + Vector((0, 0, z_core_top + ch * 0.5)),
            (r_mid * d_ang * 1.04, 0.80, ch),
            rot3,
            bevel=0.024,
            segs=1,
        )

    # 5. Weathered wooden pasture railing mounted along the crest (Z = 1.03..1.45, Concept v2_02a!)
    n_posts = 7
    post_pts = []
    for pi in range(n_posts):
        ang = a0 + 0.05 + (a1 - a0 - 0.10) * (pi / float(n_posts - 1))
        rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
        tan_dir = Vector((-math.sin(ang), math.cos(ang), 0.0))
        rot3 = Matrix((
            (tan_dir.x, rad_dir.x, 0.0),
            (tan_dir.y, rad_dir.y, 0.0),
            (0.0, 0.0, 1.0),
        )) @ rot_deg(rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5), 0.0)
        p_xy = arc_c + rad_dir * (r_mid + 0.04)
        post_pts.append((p_xy, rad_dir))
        p_h = rng.uniform(0.39, 0.42)
        bm_add_chamfer_box(
            bm_wood_d,
            p_xy + Vector((0, 0, z_cope_top - 0.02 + p_h * 0.5)),
            (0.105, 0.105, p_h),
            rot3,
            bevel=0.014,
            segs=1,
        )
        bm_add_chamfer_box(
            bm_wood_l,
            p_xy + Vector((0, 0, z_cope_top - 0.02 + p_h + 0.012)),
            (0.118, 0.118, 0.026),
            rot3,
            bevel=0.008,
            segs=1,
        )

    for pi in range(n_posts - 1):
        p0, r0 = post_pts[pi]
        p1, r1 = post_pts[pi + 1]
        for rz in (1.19, 1.35):
            a_pt = p0 + r0 * 0.052 + Vector((0, 0, rz))
            b_pt = p1 + r1 * 0.052 + Vector((0, 0, rz))
            bm_add_beam_between(bm_wood_l, a_pt, b_pt, 0.042, 0.068, bevel=0.008)

    # 6. Organic rounded moss clusters, creeping ivy, fuller grass tufts & base stone rubble
    for idx, (frac, drop) in enumerate([(0.18, 0.58), (0.48, 0.68), (0.78, 0.54)]):
        ang = a0 + (a1 - a0) * frac
        rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
        bm_add_cascading_ivy(
            bm_md, bm_mb,
            arc_c + rad_dir * (r_mid + half_th_top + 0.02) + Vector((0, 0, z_core_top + 0.02)),
            rad_dir,
            drop_len=drop, width=0.34, seed=int(frac * 100),
        )
        bm_add_moss_cushion(
            bm_mb if idx % 2 == 0 else bm_md,
            arc_c + rad_dir * (r_mid + 0.18) + Vector((0, 0, z_cope_top + 0.01)),
            0.16, 0.12, 0.048, seed=210 + idx, lobes=4,
        )

    for bi in range(11):
        frac = (bi + 0.5) / 11.0
        ang = a0 + 0.04 + (a1 - a0 - 0.08) * frac
        rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
        r_out = r_mid + half_th_bot + 0.06
        pt_out = arc_c + rad_dir * r_out
        if bi % 2 == 0:
            bm_add_boulder(
                stone_bms[bi % 3],
                pt_out + Vector((0, 0, 0.072)),
                (rng.uniform(0.11, 0.17), rng.uniform(0.09, 0.13), rng.uniform(0.08, 0.12)),
                seed=300 + bi, subdiv=1, flat_bottom=True,
            )
        bm_add_grass_tuft(bm_grass, pt_out + rad_dir * 0.03, scale=rng.uniform(0.17, 0.25), seed=320 + bi, blades=7)
        if bi % 3 == 0:
            bm_add_moss_cushion(bm_md, pt_out + Vector((0, 0, 0.045)), 0.14, 0.11, 0.052, seed=340 + bi, lobes=3)
        pt_in = arc_c + rad_dir * (r_mid - half_th_bot - 0.07)
        if bi % 2 == 1:
            bm_add_grass_tuft(bm_grass, pt_in, scale=rng.uniform(0.15, 0.22), seed=360 + bi, blades=6)
        if bi % 4 == 1:
            bm_add_boulder(
                stone_bms[(bi + 1) % 3],
                pt_in + Vector((0, 0, 0.065)),
                (0.12, 0.10, 0.08),
                seed=380 + bi, subdiv=1, flat_bottom=True,
            )

    objs = [
        make_bmesh_obj("WallCrv_Mortar", bm_mortar, mats["mortar"], smooth=False),
        make_bmesh_obj("WallCrv_StoneA", bm_sa, mats["stone_a"], smooth=False),
        make_bmesh_obj("WallCrv_StoneB", bm_sb, mats["stone_b"], smooth=False),
        make_bmesh_obj("WallCrv_StoneC", bm_sc, mats["stone_c"], smooth=False),
        make_bmesh_obj("WallCrv_Coping", bm_cope, mats["coping"], smooth=False),
        make_bmesh_obj("WallCrv_WoodDark", bm_wood_d, mats["wood_dark"], smooth=False),
        make_bmesh_obj("WallCrv_WoodLight", bm_wood_l, mats["wood_light"], smooth=False),
        make_bmesh_obj("WallCrv_MossDark", bm_md, mats["moss_dark"], smooth=False),
        make_bmesh_obj("WallCrv_MossBright", bm_mb, mats["moss_bright"], smooth=False),
        make_bmesh_obj("WallCrv_Grass", bm_grass, mats["grass"], smooth=False),
    ]
    _print_bbox("kit_retaining_wall_curved", objs)
    export_and_verify_terrain("kit_retaining_wall_curved", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# 3. kit_stone_staircase_wide (2.6u X, 3.2u Y, 1.75u Z)
# ---------------------------------------------------------------------------

def build_kit_stone_staircase_wide():
    clear_scene()
    rng = random.Random(203)
    mats = make_pyrenean_mats("StairW")
    mat_glow = make_pbr_mat("StairW_LanternGlow", "#ffaa38", roughness=0.28, emission_hex="#ff9620", emission_strength=3.0, mobile_mat_type=3)

    bm_mortar = bmesh.new()
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_cope = bmesh.new()
    bm_md = bmesh.new()
    bm_mb = bmesh.new()
    bm_grass = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()
    stone_bms = [bm_sa, bm_sb, bm_sc]

    # Footprint: ~2.65u X, 3.20u Y, 1.75u Z
    inner_half_x = 0.87   # 1.74u wide steps
    cheek_w = 0.38        # total wall-to-wall 2.50u (+ coping overhang ~2.62u!)
    n_steps = 8
    riser_h = 0.175       # 8 * 0.175 = 1.40u top landing
    tread_d = 0.375

    # 1. Solid masonry stepped core & 8 wide weathered limestone steps
    y_cursor = -1.60
    for si in range(n_steps):
        step_d = tread_d if si < n_steps - 1 else (1.60 - y_cursor)
        z_top = (si + 1) * riser_h
        z_riser_top = z_top - 0.055
        bm_add_chamfer_box(
            bm_mortar,
            Vector((0.0, y_cursor + step_d * 0.5, z_riser_top * 0.5)),
            (inner_half_x * 2.0 + 0.04, step_d, z_riser_top),
            bevel=0.0,
        )
        r_blocks = 3 if si % 2 == 0 else 4
        rb_w = (inner_half_x * 2.0) / float(r_blocks)
        for ri in range(r_blocks):
            rx = -inner_half_x + (ri + 0.5) * rb_w
            bm_add_chamfer_box(
                stone_bms[(si + ri) % 3],
                Vector((rx, y_cursor + 0.045, z_top - riser_h * 0.5 - 0.015)),
                (rb_w - 0.014, 0.09, riser_h - 0.052),
                bevel=0.014,
            )

        n_slabs = 3 if (si % 2 == 0) else 4
        sl_w = (inner_half_x * 2.0) / float(n_slabs)
        for ti in range(n_slabs):
            tx = -inner_half_x + (ti + 0.5) * sl_w
            slab_h = 0.064 * rng.uniform(0.95, 1.03)
            bm_add_chamfer_box(
                bm_cope if (si + ti) % 3 == 0 else (bm_sa if (si + ti) % 3 == 1 else bm_sb),
                Vector((tx, y_cursor + step_d * 0.5 - 0.014, z_top - slab_h * 0.5)),
                (sl_w - 0.014, step_d + 0.032, slab_h),
                rot_deg(rng.uniform(-0.8, 0.8), rng.uniform(-0.6, 0.6), 0.0),
                bevel=0.018,
                segs=1,
            )
        y_cursor += step_d

    # Continuous dressed rear masonry wall on back (+Y = 1.60) spanning full inner width!
    for ci in range(5):
        zc = (ci + 0.5) * (1.36 / 5.0)
        n_rb = 4 if ci % 2 == 0 else 3
        rb_w = (inner_half_x * 2.0) / float(n_rb)
        for bi in range(n_rb):
            bx = -inner_half_x + (bi + 0.5) * rb_w
            bm_add_chamfer_box(
                stone_bms[(ci + bi) % 3],
                Vector((bx, 1.585, zc)),
                (rb_w - 0.014, 0.09, 0.25),
                bevel=0.018,
            )

    # 2. Flanking Stepped Stone Cheek Walls (4 masonry tiers rising to Z = 1.75!)
    tiers = [
        (-1.60, -0.96, 0.64),
        (-0.96, -0.18, 0.98),
        (-0.18,  0.64, 1.34),
        ( 0.64,  1.60, 1.64),
    ]
    for sx in (-1.0, 1.0):
        cx = sx * (inner_half_x + cheek_w * 0.5)
        for ti, (ya, yb, z_wall) in enumerate(tiers):
            t_len = yb - ya
            ym = 0.5 * (ya + yb)
            bm_add_chamfer_box(
                bm_mortar,
                Vector((cx, ym, z_wall * 0.5)),
                (cheek_w - 0.04, t_len, z_wall),
                bevel=0.0,
            )
            n_c = max(3, int(round(z_wall / 0.24)))
            ch = z_wall / float(n_c)
            for ci in range(n_c):
                zc = (ci + 0.5) * ch
                n_b = 2 if t_len < 0.75 else 3
                bw = t_len / float(n_b)
                for bi in range(n_b):
                    by = ya + (bi + 0.5) * bw
                    bm_add_chamfer_box(
                        stone_bms[(ti + ci + bi) % 3],
                        Vector((cx + sx * (cheek_w * 0.5 - 0.032), by, zc)),
                        (0.105, bw - 0.016, ch * 0.90),
                        rot_deg(rng.uniform(-1.0, 1.0), rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2)),
                        bevel=0.018,
                    )
                    bm_add_chamfer_box(
                        stone_bms[(ti + ci + bi + 1) % 3],
                        Vector((cx - sx * (cheek_w * 0.5 - 0.032), by, zc)),
                        (0.095, bw - 0.016, ch * 0.90),
                        bevel=0.016,
                    )
                if ti == 0:
                    bm_add_chamfer_box(
                        stone_bms[(ci + 1) % 3],
                        Vector((cx, -1.585, zc)),
                        (cheek_w * 0.96, 0.09, ch * 0.90),
                        bevel=0.018,
                    )
                elif ti == len(tiers) - 1:
                    bm_add_chamfer_box(
                        stone_bms[(ci + 2) % 3],
                        Vector((cx, 1.585, zc)),
                        (cheek_w * 0.96, 0.09, ch * 0.90),
                        bevel=0.018,
                    )

            cope_h = 0.11
            n_cp = 2 if t_len > 0.72 else 1
            cp_d = (t_len + 0.04) / float(n_cp)
            for ki in range(n_cp):
                ky = (ya - 0.02) + (ki + 0.5) * cp_d
                bm_add_chamfer_box(
                    bm_cope if (ti + ki) % 2 == 0 else bm_sa,
                    Vector((cx, ky, z_wall + cope_h * 0.5)),
                    (cheek_w + 0.055, cp_d - 0.014, cope_h),
                    bevel=0.024,
                    segs=1,
                )

    # 3. Forged-iron wall-bracket lantern mounted cleanly at top right cheek wall
    bm_add_iron_bracket_lantern(
        bm_iron,
        bm_glow,
        mount_pt=Vector((0.86, 0.76, 1.54)),
        out_dir=Vector((-0.82, -0.57, 0.0)),
    )

    # 4. Crisp organic moss tufts & grass tucked cleanly ON top of step corners (elevated so ZERO AO black-out!)
    step_moss_spots = [
        (-0.77, -1.36, 0.21), (0.76, -0.99, 0.385), (-0.77, -0.61, 0.56),
        ( 0.77, -0.23, 0.735), (-0.76, 0.15, 0.91), (0.76, 0.53, 1.085),
        (-0.76,  1.00, 1.43),
    ]
    for idx, (mx, my, mz) in enumerate(step_moss_spots):
        bm_add_moss_cushion(bm_mb, Vector((mx, my, mz)), 0.09, 0.075, 0.042, seed=410 + idx, lobes=3)
        bm_add_grass_tuft(bm_grass, Vector((mx * 0.95, my, mz - 0.015)), scale=0.14, seed=430 + idx, blades=6)

    bm_add_cascading_ivy(bm_md, bm_mb, Vector((-1.26, -0.45, 0.99)), Vector((-1, 0, 0)), drop_len=0.52, width=0.28, seed=451)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((1.26, 0.25, 1.35)), Vector((1, 0, 0)), drop_len=0.68, width=0.32, seed=459)

    for sx in (-1.0, 1.0):
        for gy in (-1.35, -0.62, 0.15, 0.92, 1.42):
            bm_add_grass_tuft(bm_grass, Vector((sx * 1.28, gy, 0.0)), scale=rng.uniform(0.15, 0.22), seed=int((gy + 4) * 37 + sx * 11), blades=6)

    objs = [
        make_bmesh_obj("StairW_Mortar", bm_mortar, mats["mortar"], smooth=False),
        make_bmesh_obj("StairW_StoneA", bm_sa, mats["stone_a"], smooth=False),
        make_bmesh_obj("StairW_StoneB", bm_sb, mats["stone_b"], smooth=False),
        make_bmesh_obj("StairW_StoneC", bm_sc, mats["stone_c"], smooth=False),
        make_bmesh_obj("StairW_Coping", bm_cope, mats["coping"], smooth=False),
        make_bmesh_obj("StairW_MossDark", bm_md, mats["moss_dark"], smooth=False),
        make_bmesh_obj("StairW_MossBright", bm_mb, mats["moss_bright"], smooth=False),
        make_bmesh_obj("StairW_Grass", bm_grass, mats["grass"], smooth=False),
        make_bmesh_obj("StairW_Iron", bm_iron, mats["iron"], smooth=True),
        make_bmesh_obj("StairW_LanternGlow", bm_glow, mat_glow, smooth=True),
    ]
    _print_bbox("kit_stone_staircase_wide", objs)
    export_and_verify_terrain("kit_stone_staircase_wide", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# 4. kit_limestone_cliff_face (4.8u X, 2.8u Y, 3.4u Z)
# ---------------------------------------------------------------------------

def build_kit_limestone_cliff_face():
    clear_scene()
    rng = random.Random(204)
    mats = make_pyrenean_mats("CliffL")

    bm_deep = bmesh.new()
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_cope = bmesh.new()
    bm_turf = bmesh.new()
    bm_md = bmesh.new()
    bm_mb = bmesh.new()
    bm_grass = bmesh.new()
    rock_bms = [bm_sa, bm_sb, bm_sc, bm_cope]

    # Target: ~4.8u X (-2.4..+2.4), ~2.8u Y (-1.4..+1.4), ~3.4u Z (0.0..3.4)
    # 1. Interior dark-crevice light-blocker core tucked STRICTLY DEEP INSIDE (y in [-0.25, +0.92])
    # So it NEVER peeks out as a smooth flat front wall!
    bm_add_rock_slab(
        bm_deep,
        Vector((0.0, 0.34, 1.48)),
        (3.80, 1.15, 2.94),
        seed=501, segs_x=4, segs_y=2, segs_z=3, jag=0.05,
        flat_top=True, flat_bottom=True, taper_top=0.90,
    )

    # 2. Bold, proud, interlocking horizontal/tilted stratified Pyrenean limestone slabs across ALL of -Y!
    # 4 vertical fractured geological columns separated by crisp narrow vertical clefts (~0.10u)
    col_specs = [
        (-1.78, 1.24, -0.38,  4.0),
        (-0.56, 1.26, -0.46, -3.5),
        ( 0.64, 1.24, -0.42,  3.0),
        ( 1.78, 1.20, -0.34, -4.5),
    ]
    # 5 bold stepped horizontal limestone strata beds from Z=0.0 to Z=3.16
    # Front faces step gracefully backward from y=-1.15 at base to y=-0.92 at top brow!
    strata_z = [
        (0.00, 0.68, 1.56, -0.02),
        (0.62, 1.32, 1.48,  0.04),
        (1.26, 1.96, 1.42,  0.08),
        (1.88, 2.58, 1.38,  0.12),
        (2.50, 3.16, 1.32,  0.16),
    ]
    ledge_anchors = []  # record actual front rock ledge spots for seated moss & ivy!
    for ci, (cx, cw, y_off, dip_deg) in enumerate(col_specs):
        for si, (za, zb, sy, y_stepback) in enumerate(strata_z):
            zc = 0.5 * (za + zb)
            sh = (zb - za) * rng.uniform(0.98, 1.07)
            overhang = rng.uniform(-0.10, 0.10)
            cy = y_off + y_stepback + overhang
            bm_sel = rock_bms[(si * 2 + ci) % len(rock_bms)]
            bm_add_rock_slab(
                bm_sel,
                Vector((cx + rng.uniform(-0.03, 0.03), cy, zc)),
                (cw * rng.uniform(0.96, 1.04), sy, sh),
                rot_deg(rng.uniform(-2.5, 3.0), dip_deg + rng.uniform(-2.0, 2.0), rng.uniform(-3.0, 3.0)),
                seed=520 + ci * 17 + si * 7,
                segs_x=4, segs_y=3, segs_z=2,
                jag=0.10, strata=0.06,
                flat_top=(si == 4),
                flat_bottom=(si == 0),
                taper_top=rng.uniform(0.94, 1.04),
            )
            front_y = cy - sy * 0.48
            if si in (1, 2, 3, 4):
                ledge_anchors.append((ci, si, cx, front_y, zb))

    # Rugged multi-tier stratified limestone back (+Y) & side outcrops (zero flat rear wall!)
    back_cols = [(-1.62, 1.48), (-0.42, 1.42), (0.68, 1.44), (1.66, 1.38)]
    for bci, (bx, bw) in enumerate(back_cols):
        for bsi, (za, zb, by_c) in enumerate([
            (0.00, 0.92, 0.78),
            (0.84, 1.78, 0.74),
            (1.70, 2.52, 0.68),
            (2.44, 3.16, 0.64),
        ]):
            bm_add_rock_slab(
                rock_bms[(bci + bsi * 2) % len(rock_bms)],
                Vector((bx, by_c + rng.uniform(-0.08, 0.08), 0.5 * (za + zb))),
                (bw, 1.12, (zb - za) * 1.04),
                rot_deg(rng.uniform(-2.5, 2.5), rng.uniform(-4.5, 4.5), rng.uniform(-3.5, 3.5)),
                seed=600 + bci * 13 + bsi * 5,
                segs_x=4, segs_y=2, segs_z=2, jag=0.10, strata=0.055,
                flat_top=(bsi == 3), flat_bottom=(bsi == 0),
            )

    # 3. Organic undulating alpine grassy-mossy shelf crowning the top (Z ~ 3.12..3.38)
    # Soft sloped turf mounds blended seamlessly into the limestone top rim!
    turf_pads = [
        (-1.25,  0.08, 3.14, (1.15, 0.92, 0.22), 631),
        ( 0.05,  0.12, 3.16, (1.35, 0.98, 0.24), 632),
        ( 1.28,  0.06, 3.13, (1.12, 0.90, 0.22), 633),
        (-0.62, -0.34, 3.12, (0.95, 0.52, 0.16), 634),
        ( 0.72, -0.30, 3.12, (0.92, 0.52, 0.16), 635),
    ]
    for tx, ty, tz, rad, sd in turf_pads:
        bm_add_turf_mound(bm_turf if sd % 2 == 1 else bm_md, Vector((tx, ty, tz)), rad, seed=sd, subdiv=2, dome=0.42)

    # Exposed pale limestone cap rocks poking naturally through the top alpine meadow
    for rx, ry, rz, rad in [
        (-1.72, 0.32, 3.24, (0.34, 0.24, 0.12)),
        (-0.22, 0.52, 3.28, (0.40, 0.28, 0.14)),
        ( 1.62, 0.18, 3.24, (0.32, 0.24, 0.12)),
        ( 0.58,-0.46, 3.20, (0.26, 0.20, 0.10)),
    ]:
        bm_add_boulder(bm_cope, Vector((rx, ry, rz)), rad, seed=int((rx + 5) * 41), subdiv=1, flat_bottom=True)

    # Dense lush alpine grass tufts across the top shelf
    for ti in range(26):
        gx = rng.uniform(-2.05, 2.05)
        gy = rng.uniform(-0.68, 0.88)
        bm_add_grass_tuft(bm_grass, Vector((gx, gy, 3.24)), scale=rng.uniform(0.16, 0.27), seed=650 + ti, blades=6)

    # 4. Seated moss cushions & cascading emerald ivy anchored DIRECTLY onto actual front rock ledges!
    for (ci, si, cx, fy, zb) in ledge_anchors:
        if (ci, si) in ((0, 4), (1, 4), (2, 3)):
            bm_add_cascading_ivy(bm_md, bm_mb, Vector((cx + 0.35, fy, zb - 0.04)), Vector((0, -1, 0)), drop_len=rng.uniform(0.75, 1.12), width=0.34, seed=680 + ci * 11 + si)
        if (ci, si) in ((0, 2), (1, 3), (2, 2), (3, 3)):
            bm_add_moss_cushion(bm_mb, Vector((cx, fy + 0.06, zb - 0.02)), 0.22, 0.12, 0.06, seed=700 + ci * 9 + si, lobes=4)
            bm_add_grass_tuft(bm_grass, Vector((cx + 0.06, fy + 0.08, zb - 0.02)), scale=0.16, seed=705 + ci * 7 + si, blades=5)

    # 5. Dramatic angular scree boulders & talus rubble along the cliff foot (-Y & corners)
    scree = [
        (-2.05, -1.16, 0.26, (0.36, 0.28, 0.26)),
        (-1.42, -1.24, 0.20, (0.30, 0.24, 0.20)),
        (-0.80, -1.26, 0.16, (0.24, 0.20, 0.16)),
        (-0.12, -1.22, 0.28, (0.38, 0.30, 0.28)),
        ( 0.58, -1.26, 0.18, (0.26, 0.22, 0.18)),
        ( 1.24, -1.22, 0.24, (0.34, 0.26, 0.24)),
        ( 1.96, -1.14, 0.28, (0.38, 0.28, 0.28)),
        (-2.12,  0.38, 0.22, (0.30, 0.26, 0.22)),
        ( 2.10,  0.32, 0.24, (0.32, 0.26, 0.24)),
    ]
    for idx, (rx, ry, rz, rad) in enumerate(scree):
        bm_add_boulder(rock_bms[idx % len(rock_bms)], Vector((rx, ry, rz * 0.72)), rad, seed=710 + idx, subdiv=1, flat_bottom=True)
        bm_add_grass_tuft(bm_grass, Vector((rx + rng.uniform(-0.16, 0.16), ry - rad[1] * 0.65, 0.0)), scale=rng.uniform(0.16, 0.24), seed=740 + idx, blades=6)

    objs = [
        make_bmesh_obj("CliffL_DeepCore", bm_deep, mats["mortar"], smooth=False),
        make_bmesh_obj("CliffL_StoneA", bm_sa, mats["stone_a"], smooth=False),
        make_bmesh_obj("CliffL_StoneB", bm_sb, mats["stone_b"], smooth=False),
        make_bmesh_obj("CliffL_StoneC", bm_sc, mats["stone_c"], smooth=False),
        make_bmesh_obj("CliffL_CapStone", bm_cope, mats["coping"], smooth=False),
        make_bmesh_obj("CliffL_Turf", bm_turf, mats["turf"], smooth=False),
        make_bmesh_obj("CliffL_MossDark", bm_md, mats["moss_dark"], smooth=False),
        make_bmesh_obj("CliffL_MossBright", bm_mb, mats["moss_bright"], smooth=False),
        make_bmesh_obj("CliffL_Grass", bm_grass, mats["grass"], smooth=False),
    ]
    _print_bbox("kit_limestone_cliff_face", objs)
    export_and_verify_terrain("kit_limestone_cliff_face", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# 5. kit_limestone_cave_den (5.2u X, 4.0u Y, 3.1u Z)
# ---------------------------------------------------------------------------

def build_kit_limestone_cave_den():
    clear_scene()
    rng = random.Random(205)
    mats = make_pyrenean_mats("CaveDen")
    mat_cave_dark = make_pbr_mat("CaveDen_ShadowInterior", "#181715", roughness=0.95, mobile_mat_type=0)
    mat_floor = make_pbr_mat("CaveDen_PineFloor", "#4c3b28", roughness=0.92, mobile_mat_type=0)
    mat_bone = make_pbr_mat("CaveDen_Bone", "#d8cfbc", roughness=0.74, mobile_mat_type=0)

    bm_dark = bmesh.new()
    bm_floor = bmesh.new()
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_cope = bmesh.new()
    bm_turf = bmesh.new()
    bm_md = bmesh.new()
    bm_mb = bmesh.new()
    bm_grass = bmesh.new()
    bm_bone = bmesh.new()
    bm_wood = bmesh.new()
    rock_bms = [bm_sa, bm_sb, bm_sc, bm_cope]

    # Target: ~5.2u X (-2.6..+2.6), ~4.0u Y (-2.0..+2.0), ~3.1u Z (0.0..3.1)
    # 1. Deep shadowed cave interior chamber (tucked strictly inside exterior rock shell!)
    bm_add_rock_slab(
        bm_floor,
        Vector((0.0, -0.08, 0.06)),
        (3.35, 3.18, 0.12),
        seed=801, segs_x=5, segs_y=5, segs_z=2, jag=0.04, strata=0.01,
        flat_top=True, flat_bottom=True,
    )
    # Rear dark cavern wall tucked safely forward at y = 1.02 so rear pale limestone slabs completely conceal it!
    bm_add_rock_slab(
        bm_dark,
        Vector((0.0, 1.02, 1.05)),
        (3.05, 0.62, 2.10),
        seed=802, segs_x=4, segs_y=2, segs_z=3, jag=0.07, flat_bottom=True,
    )
    bm_add_rock_slab(bm_dark, Vector((-1.26, 0.10, 0.90)), (0.50, 2.05, 1.80), seed=803, segs_x=2, segs_y=4, segs_z=3, jag=0.07, flat_bottom=True)
    bm_add_rock_slab(bm_dark, Vector(( 1.26, 0.10, 0.90)), (0.50, 2.05, 1.80), seed=804, segs_x=2, segs_y=4, segs_z=3, jag=0.07, flat_bottom=True)
    bm_add_rock_slab(bm_dark, Vector((0.0, 0.08, 1.56)), (2.68, 2.05, 0.34), rot_deg(5.0, -3.0, 0.0), seed=805, segs_x=4, segs_y=3, segs_z=2, jag=0.06)

    # 2. Massive flanking stratified limestone cliff piers forming the wolf/bear den entrance (-Y)
    left_slabs = [
        (-1.80, -0.76, 0.42, 1.46, 1.82, 0.84, 811, True),
        (-1.84,  0.62, 0.50, 1.40, 1.76, 1.00, 812, True),
        (-1.72, -0.42, 1.12, 1.44, 2.10, 0.76, 813, False),
        (-1.68,  0.70, 1.28, 1.46, 1.74, 0.82, 814, False),
        (-1.46, -0.18, 1.78, 1.64, 2.24, 0.70, 815, False),
    ]
    for lx, ly, lz, sx, sy, sz, sd, fb in left_slabs:
        bm_add_rock_slab(
            rock_bms[sd % len(rock_bms)],
            Vector((lx, ly, lz)),
            (sx, sy, sz),
            rot_deg(rng.uniform(-3, 4), rng.uniform(-7, -2), rng.uniform(-5, 5)),
            seed=sd, segs_x=4, segs_y=3, segs_z=2, jag=0.10, strata=0.06, flat_bottom=fb,
        )

    right_slabs = [
        (1.80, -0.70, 0.40, 1.44, 1.80, 0.80, 821, True),
        (1.84,  0.65, 0.48, 1.40, 1.76, 0.96, 822, True),
        (1.70, -0.34, 1.06, 1.44, 2.04, 0.74, 823, False),
        (1.68,  0.70, 1.22, 1.46, 1.74, 0.82, 824, False),
        (1.46, -0.10, 1.68, 1.62, 2.20, 0.68, 825, False),
    ]
    for rx, ry, rz, sx, sy, sz, sd, fb in right_slabs:
        bm_add_rock_slab(
            rock_bms[sd % len(rock_bms)],
            Vector((rx, ry, rz)),
            (sx, sy, sz),
            rot_deg(rng.uniform(-3, 4), rng.uniform(2, 7), rng.uniform(-5, 5)),
            seed=sd, segs_x=4, segs_y=3, segs_z=2, jag=0.10, strata=0.06, flat_bottom=fb,
        )

    # 3. Dramatic overhanging stratified limestone rock brow / arch lintel (Concept v2_03a!)
    brow_slabs = [
        (-0.55, -0.80, 1.82, 1.95, 1.62, 0.46, rot_deg(4.0, -7.5, 3.0), 831),
        ( 0.66, -0.68, 1.68, 1.78, 1.52, 0.44, rot_deg(3.0,  6.5, -4.0), 832),
        ( 0.02, -0.44, 2.18, 3.32, 2.10, 0.54, rot_deg(2.0, -4.5, 1.5), 833),
        (-0.76,  0.22, 2.56, 2.22, 2.02, 0.58, rot_deg(-2.0, -5.0, -3.0), 834),
        ( 0.84,  0.30, 2.44, 2.12, 1.92, 0.54, rot_deg(-1.5,  5.0,  4.0), 835),
        (-0.16,  0.52, 2.76, 1.65, 1.45, 0.44, rot_deg(0.0,  -3.5,  2.0), 836),
    ]
    for bx, by, bz, sx, sy, sz, rmat, sd in brow_slabs:
        bm_add_rock_slab(
            rock_bms[sd % len(rock_bms)],
            Vector((bx, by, bz)),
            (sx, sy, sz),
            rmat,
            seed=sd, segs_x=5, segs_y=3, segs_z=2, jag=0.10, strata=0.06,
            flat_top=(bz > 2.4),
        )

    # Complete, overlapping rugged pale-limestone rear hillside (ZERO dark interior peeking through back!)
    rear_slabs = [
        (-1.40, 1.42, 0.62, 2.15, 1.15, 1.24, 841, True),
        ( 0.02, 1.48, 0.72, 2.25, 1.12, 1.44, 842, True),
        ( 1.42, 1.40, 0.60, 2.10, 1.14, 1.20, 843, True),
        (-1.15, 1.36, 1.62, 2.10, 1.12, 1.02, 844, False),
        ( 0.15, 1.42, 1.72, 2.18, 1.08, 1.06, 845, False),
        ( 1.32, 1.34, 1.56, 1.95, 1.10, 0.98, 846, False),
        (-0.48, 1.24, 2.38, 2.25, 1.12, 0.88, 847, False),
        ( 0.92, 1.22, 2.26, 1.88, 1.08, 0.84, 848, False),
    ]
    for bx, by, bz, sx, sy, sz, sd, fb in rear_slabs:
        bm_add_rock_slab(
            rock_bms[sd % len(rock_bms)],
            Vector((bx, by, bz)),
            (sx, sy, sz),
            rot_deg(rng.uniform(-3, 3), rng.uniform(-4.5, 4.5), rng.uniform(-3.5, 3.5)),
            seed=sd, segs_x=4, segs_y=2, segs_z=2, jag=0.10, strata=0.055, flat_bottom=fb,
        )

    # 4. Organic undulating grassy alpine turf mounds draped naturally across the crag crown!
    crown_mounds = [
        (-0.85,  0.25, 2.80, (1.02, 0.88, 0.22), 851),
        ( 0.85,  0.30, 2.66, (0.98, 0.85, 0.22), 852),
        (-0.12,  0.55, 2.94, (0.85, 0.72, 0.18), 853),
        (-0.10, -0.52, 2.40, (1.05, 0.56, 0.18), 854),
        (-1.68, -0.18, 2.08, (0.64, 0.68, 0.18), 855),
        ( 1.62, -0.12, 1.98, (0.62, 0.64, 0.16), 856),
        (-0.55,  1.22, 2.76, (0.88, 0.62, 0.18), 857),
    ]
    for tx, ty, tz, rad, sd in crown_mounds:
        bm_add_turf_mound(bm_turf if sd % 2 == 1 else bm_md, Vector((tx, ty, tz)), rad, seed=sd, subdiv=2, dome=0.45)

    # Dense alpine grass tufts across the entire crag crown & rock shelves
    crown_tufts = [
        (-1.32, 0.35, 2.92), (-0.82, 0.55, 2.96), (-0.32, 0.45, 3.04), (0.18, 0.62, 3.02),
        ( 0.78, 0.38, 2.82), ( 1.28, 0.18, 2.78), (-0.92, -0.52, 2.52), (-0.20, -0.72, 2.52),
        ( 0.48, -0.58, 2.48), (-1.72, -0.35, 2.18), ( 1.66, -0.26, 2.08), (-1.35, 0.95, 2.84),
        ( 0.58, 1.02, 2.74), (-0.42, -0.12, 2.92), ( 0.15, -0.08, 2.88), ( 1.15, -0.48, 2.45),
        (-1.05, -0.10, 2.86), (-0.52, 0.85, 2.92), ( 0.42, 0.25, 2.86), ( 1.05, 0.78, 2.76),
        (-1.55, 0.28, 2.22), ( 1.55, 0.32, 2.12), (-0.65, -0.82, 2.44), ( 0.18, -0.82, 2.42),
    ]
    for idx, (gx, gy, gz) in enumerate(crown_tufts):
        bm_add_grass_tuft(bm_grass, Vector((gx, gy, gz)), scale=rng.uniform(0.18, 0.30), seed=860 + idx, blades=6)

    # 5. Flanking mossy boulders around cave mouth + cascading emerald moss
    mouth_boulders = [
        (-1.98, -1.58, 0.28, (0.44, 0.34, 0.30)),
        (-1.38, -1.74, 0.22, (0.34, 0.26, 0.22)),
        ( 1.44, -1.68, 0.24, (0.38, 0.30, 0.24)),
        ( 2.02, -1.46, 0.30, (0.42, 0.34, 0.30)),
        (-1.10, -1.32, 0.16, (0.24, 0.20, 0.16)),
        ( 1.12, -1.26, 0.18, (0.26, 0.22, 0.18)),
    ]
    for idx, (bx, by, bz, rad) in enumerate(mouth_boulders):
        bm_add_boulder(rock_bms[idx % len(rock_bms)], Vector((bx, by, bz * 0.72)), rad, seed=880 + idx, subdiv=1, flat_bottom=True)
        bm_add_moss_cushion(bm_mb if idx % 2 == 0 else bm_md, Vector((bx, by, bz * 1.18)), rad[0] * 0.52, rad[1] * 0.45, 0.055, seed=890 + idx, lobes=3)
        bm_add_grass_tuft(bm_grass, Vector((bx + rng.uniform(-0.20, 0.20), by - rad[1] * 0.72, 0.0)), scale=rng.uniform(0.17, 0.25), seed=900 + idx, blades=6)

    bm_add_cascading_ivy(bm_md, bm_mb, Vector((-1.15, -1.52, 1.94)), Vector((0, -1, 0)), drop_len=0.72, width=0.34, seed=911)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((1.05, -1.38, 1.82)), Vector((0, -1, 0)), drop_len=0.64, width=0.30, seed=915)

    # 6. Storytelling wolf/bear den props at cave mouth: scattered white bones, skull, ribcage, fallen pine branch & small pebbles
    bone_pairs = [
        ((-0.52, -1.38, 0.12), (-0.18, -1.52, 0.12), 0.026),
        ((-0.36, -1.16, 0.12), (-0.06, -1.04, 0.12), 0.024),
        (( 0.28, -1.42, 0.12), ( 0.62, -1.26, 0.12), 0.028),
        (( 0.44, -1.62, 0.12), ( 0.72, -1.55, 0.12), 0.022),
        ((-0.78, -1.54, 0.12), (-0.64, -1.24, 0.12), 0.024),
        (( 0.05, -1.25, 0.12), ( 0.26, -0.96, 0.12), 0.022),
    ]
    for p0, p1, br in bone_pairs:
        bm_add_bone(bm_bone, p0, p1, radius=br)

    bm_add_boulder(bm_bone, Vector((-0.34, -1.62, 0.17)), (0.11, 0.14, 0.095), seed=921, subdiv=1, flat_bottom=True)
    bm_add_cyl_between(bm_bone, Vector((-0.34, -1.72, 0.15)), Vector((-0.36, -1.84, 0.13)), 0.055, 0.032, segs=6)
    for ri in range(4):
        ry = -1.10 - ri * 0.09
        bm_add_cyl_between(bm_bone, Vector((0.68, ry, 0.12)), Vector((0.84, ry - 0.02, 0.21)), 0.015, 0.012, segs=5)
        bm_add_cyl_between(bm_bone, Vector((0.84, ry - 0.02, 0.21)), Vector((0.94, ry - 0.04, 0.13)), 0.012, 0.010, segs=5)

    bm_add_cyl_between(bm_wood, Vector((-1.78, -1.90, 0.11)), Vector((-0.92, -1.72, 0.13)), 0.072, 0.052, segs=7)
    bm_add_cyl_between(bm_wood, Vector((-1.32, -1.80, 0.13)), Vector((-1.08, -1.92, 0.22)), 0.038, 0.016, segs=5)

    objs = [
        make_bmesh_obj("CaveDen_ShadowInterior", bm_dark, mat_cave_dark, smooth=False),
        make_bmesh_obj("CaveDen_PineFloor", bm_floor, mat_floor, smooth=False),
        make_bmesh_obj("CaveDen_StoneA", bm_sa, mats["stone_a"], smooth=False),
        make_bmesh_obj("CaveDen_StoneB", bm_sb, mats["stone_b"], smooth=False),
        make_bmesh_obj("CaveDen_StoneC", bm_sc, mats["stone_c"], smooth=False),
        make_bmesh_obj("CaveDen_CapStone", bm_cope, mats["coping"], smooth=False),
        make_bmesh_obj("CaveDen_Turf", bm_turf, mats["turf"], smooth=False),
        make_bmesh_obj("CaveDen_MossDark", bm_md, mats["moss_dark"], smooth=False),
        make_bmesh_obj("CaveDen_MossBright", bm_mb, mats["moss_bright"], smooth=False),
        make_bmesh_obj("CaveDen_Grass", bm_grass, mats["grass"], smooth=False),
        make_bmesh_obj("CaveDen_Bones", bm_bone, mat_bone, smooth=True),
        make_bmesh_obj("CaveDen_Log", bm_wood, mats["wood_dark"], smooth=False),
    ]
    _print_bbox("kit_limestone_cave_den", objs)
    export_and_verify_terrain("kit_limestone_cave_den", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# 6. kit_cliff_crypt_grate (4.2u X, 2.6u Y, 3.4u Z)
# ---------------------------------------------------------------------------

def _gothic_arch_z(x, half_w, spring_z, apex_h):
    """Exact pointed Gothic ogival arch height for |x| <= half_w."""
    ax = min(abs(x), half_w)
    R = 1.45 * half_w
    off = R - half_w
    h_max = math.sqrt(max(1e-6, R * R - off * off))
    dx = ax + off
    val = math.sqrt(max(0.0, R * R - dx * dx))
    return spring_z + (val / h_max) * apex_h


def build_kit_cliff_crypt_grate():
    clear_scene()
    rng = random.Random(206)
    mats = make_pyrenean_mats("CryptCrag", dark_crag=True)

    mat_violet_deep = make_pbr_mat("CryptCrag_VioletDeep", "#2a103d", roughness=0.82, emission_hex="#3e1268", emission_strength=0.9, mobile_mat_type=3)
    mat_violet_glow = make_pbr_mat("CryptCrag_VioletGlow", "#a844ff", roughness=0.25, emission_hex="#8f24f5", emission_strength=3.2, mobile_mat_type=3)
    mat_violet_core = make_pbr_mat("CryptCrag_VioletCore", "#d892ff", roughness=0.20, emission_hex="#c666ff", emission_strength=4.6, mobile_mat_type=3)
    mat_flame_out = make_pbr_mat("CryptCrag_FlameOut", "#ff6818", roughness=0.25, emission_hex="#ff5210", emission_strength=3.2, mobile_mat_type=3)
    mat_flame_in = make_pbr_mat("CryptCrag_FlameIn", "#ffd858", roughness=0.20, emission_hex="#ffbe28", emission_strength=4.8, mobile_mat_type=3)

    bm_mortar = bmesh.new()
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    bm_sc = bmesh.new()
    bm_arch = bmesh.new()
    bm_turf = bmesh.new()
    bm_md = bmesh.new()
    bm_mb = bmesh.new()
    bm_grass = bmesh.new()
    bm_iron = bmesh.new()
    bm_wood = bmesh.new()
    bm_vdeep = bmesh.new()
    bm_vglow = bmesh.new()
    bm_vcore = bmesh.new()
    bm_fout = bmesh.new()
    bm_fin = bmesh.new()
    crag_bms = [bm_sa, bm_sb, bm_sc]

    # Target: ~4.2u X (-2.1..+2.1), ~2.6u Y (-1.3..+1.3), ~3.4u Z (0.0..3.4)
    arch_hw = 0.66
    arch_spring_z = 1.08
    arch_apex_h = 0.80   # Gothic apex at Z = 1.88, outer voussoir top at Z ~ 2.16!
    y_arch_front = -1.04  # Proud & crisp so ENTIRE Gothic arch surround is 100% unobstructed!
    y_grate = -0.74
    y_recess_back = -0.18

    # 1. Tapered, jagged dark-grey Chateau Crag Cliff (stepped castle-rock silhouette, ZERO boxy cube!)
    # Interior core tapered upward cleanly behind the crypt chamber
    bm_add_rock_slab(
        bm_mortar,
        Vector((0.0, 0.42, 1.40)),
        (3.40, 1.18, 2.80),
        seed=1001, segs_x=4, segs_y=2, segs_z=3, jag=0.05,
        flat_top=True, flat_bottom=True, taper_top=0.78,
    )

    # Flanking stepped dark-grey crag buttresses tapering inward organically as they rise!
    for side in (-1.0, 1.0):
        s_idx = 0 if side < 0 else 1
        # Lower broad crag shoulder (X out to ~2.05)
        bm_add_rock_slab(
            bm_sa,
            Vector((side * 1.46, -0.26, 0.56)),
            (1.26, 1.56, 1.12),
            rot_deg(rng.uniform(-2, 3), side * -6.0, rng.uniform(-4, 4)),
            seed=1010 + s_idx * 10, segs_x=4, segs_y=3, segs_z=2, jag=0.11, strata=0.06, flat_bottom=True, taper_top=0.90,
        )
        # Mid sheer crag rib stepping inward slightly
        bm_add_rock_slab(
            bm_sb,
            Vector((side * 1.38, -0.14, 1.48)),
            (1.18, 1.44, 0.98),
            rot_deg(rng.uniform(-2, 3), side * -7.0, rng.uniform(-3, 3)),
            seed=1012 + s_idx * 10, segs_x=4, segs_y=3, segs_z=2, jag=0.11, strata=0.06, taper_top=0.88,
        )
        # Upper crag buttress stepping further inward toward crown
        bm_add_rock_slab(
            bm_sc,
            Vector((side * 1.16, 0.02, 2.34)),
            (1.18, 1.40, 0.96),
            rot_deg(rng.uniform(-2, 2), side * -8.0, rng.uniform(-3, 3)),
            seed=1014 + s_idx * 10, segs_x=4, segs_y=3, segs_z=2, jag=0.11, strata=0.06, taper_top=0.84,
        )
        # Rugged stepped rear crag buttresses on +Y so back view is dramatic & faceted (NO flat slab!)
        bm_add_rock_slab(
            bm_sb if s_idx == 0 else bm_sa,
            Vector((side * 1.18, 0.74, 0.72)),
            (1.42, 1.06, 1.44),
            rot_deg(rng.uniform(-2, 2), side * 5.0, rng.uniform(-4, 4)),
            seed=1016 + s_idx * 10, segs_x=4, segs_y=2, segs_z=3, jag=0.11, strata=0.06, flat_bottom=True, taper_top=0.88,
        )
        bm_add_rock_slab(
            bm_sc if s_idx == 0 else bm_sb,
            Vector((side * 0.98, 0.68, 1.92)),
            (1.32, 0.98, 1.24),
            rot_deg(rng.uniform(-2, 2), side * 6.0, rng.uniform(-4, 4)),
            seed=1018 + s_idx * 10, segs_x=4, segs_y=2, segs_z=2, jag=0.11, strata=0.06, taper_top=0.85,
        )

    # Center rear crag spine closing the back completely with angular depth
    bm_add_rock_slab(bm_sa, Vector((0.0, 0.80, 0.85)), (1.55, 1.02, 1.70), rot_deg(2, -3, 2), seed=1025, segs_x=4, segs_y=2, segs_z=3, jag=0.11, strata=0.06, flat_bottom=True, taper_top=0.88)
    bm_add_rock_slab(bm_sb, Vector((0.0, 0.72, 2.15)), (1.42, 0.96, 1.28), rot_deg(-2, 3, -2), seed=1026, segs_x=4, segs_y=2, segs_z=2, jag=0.11, strata=0.06, taper_top=0.84)

    # Upper dark-grey crag crown rising strictly ABOVE the Gothic arch (Z >= 2.24, front >= -0.84)
    # So the ENTIRE Gothic pointed arch & keystone sit 100% cleanly framed below!
    bm_add_rock_slab(
        bm_sa,
        Vector((0.0, -0.04, 2.58)),
        (2.15, 1.38, 0.78),
        rot_deg(3.0, -3.0, 1.5),
        seed=1031, segs_x=5, segs_y=3, segs_z=2, jag=0.11, strata=0.06, taper_top=0.86,
    )
    bm_add_rock_slab(
        bm_sb,
        Vector((-0.42, 0.14, 3.04)),
        (1.62, 1.32, 0.64),
        rot_deg(1.0, -5.0, -3.0),
        seed=1032, segs_x=4, segs_y=3, segs_z=2, jag=0.11, strata=0.05, flat_top=True, taper_top=0.82,
    )
    bm_add_rock_slab(
        bm_sc,
        Vector((0.58, 0.18, 2.94)),
        (1.52, 1.26, 0.58),
        rot_deg(1.0, 4.5, 3.0),
        seed=1033, segs_x=4, segs_y=3, segs_z=2, jag=0.11, strata=0.05, flat_top=True, taper_top=0.84,
    )

    # 2. Recessed Gothic Crypt Chamber & Glowing Eerie Purple-Violet Inner Recess!
    # Stone threshold platform & front step (Z = 0.0..0.14)
    bm_add_chamfer_box(bm_arch, Vector((0.0, -0.72, 0.07)), (1.92, 1.20, 0.14), bevel=0.022)
    bm_add_chamfer_box(bm_sa, Vector((0.0, -1.20, 0.045)), (1.76, 0.28, 0.09), bevel=0.018)

    n_arch_seg = 16
    arch_pts = [(arch_hw, 0.12)]
    for i in range(n_arch_seg + 1):
        ux = 1.0 - 2.0 * (i / float(n_arch_seg))
        ax = ux * arch_hw
        az = _gothic_arch_z(ax, arch_hw, arch_spring_z, arch_apex_h)
        arch_pts.append((ax, az))
    arch_pts.append((-arch_hw, 0.12))

    # Vaulted dark violet crypt tunnel lining (strictly inside stone arch ring so ZERO purple leaks outside!)
    f_in, f_out, b_in, b_out = [], [], [], []
    cx_arch, cz_arch = 0.0, 0.88
    for px, pz in arch_pts:
        dv = Vector((px - cx_arch, 0.0, pz - cz_arch))
        dv_n = dv.normalized() if dv.length > 1e-4 else Vector((0, 0, 1))
        ox = px + dv_n.x * 0.05
        oz = max(0.12, pz + dv_n.z * 0.05)
        f_in.append(bm_vdeep.verts.new(Vector((px, y_arch_front + 0.16, pz))))
        b_in.append(bm_vdeep.verts.new(Vector((px, y_recess_back, pz))))
        f_out.append(bm_vdeep.verts.new(Vector((ox, y_arch_front + 0.16, oz))))
        b_out.append(bm_vdeep.verts.new(Vector((ox, y_recess_back, oz))))
    for i in range(len(arch_pts) - 1):
        bm_vdeep.faces.new((f_in[i + 1], f_in[i], b_in[i], b_in[i + 1]))
        bm_vdeep.faces.new((f_out[i], f_out[i + 1], b_out[i + 1], b_out[i]))
        bm_vdeep.faces.new((f_in[i], f_in[i + 1], f_out[i + 1], f_out[i]))

    # Dark stone arch spandrel seal tucked cleanly behind the voussoirs so crag-to-arch junction is 100% solid rock
    bm_add_rock_slab(
        bm_sc,
        Vector((-0.82, -0.58, 2.02)),
        (0.88, 0.72, 0.78),
        rot_deg(2.0, -8.0, 0.0),
        seed=1041, segs_x=3, segs_y=2, segs_z=2, jag=0.07,
    )
    bm_add_rock_slab(
        bm_sc,
        Vector((0.82, -0.58, 2.02)),
        (0.88, 0.72, 0.78),
        rot_deg(2.0, 8.0, 0.0),
        seed=1042, segs_x=3, segs_y=2, segs_z=2, jag=0.07,
    )

    # Eerie glowing purple-violet inner recess plane behind the iron bars
    v_glow_f = [bm_vglow.verts.new(Vector((px * 0.99, y_recess_back - 0.04, pz))) for px, pz in arch_pts]
    v_glow_b = [bm_vglow.verts.new(Vector((px * 0.99, y_recess_back + 0.04, pz))) for px, pz in arch_pts]
    vc_f = bm_vglow.verts.new(Vector((0.0, y_recess_back - 0.04, 0.88)))
    vc_b = bm_vglow.verts.new(Vector((0.0, y_recess_back + 0.04, 0.88)))
    for i in range(len(arch_pts)):
        ni = (i + 1) % len(arch_pts)
        bm_vglow.faces.new((vc_f, v_glow_f[ni], v_glow_f[i]))
        bm_vglow.faces.new((vc_b, v_glow_b[i], v_glow_b[ni]))
        bm_vglow.faces.new((v_glow_f[i], v_glow_f[ni], v_glow_b[ni], v_glow_b[i]))

    # Inner brighter luminous mystic violet core (offset cleanly forward by 0.045u — zero Z-fighting!)
    core_pts = [(px * 0.64, 0.24 + (pz - 0.12) * 0.78) for px, pz in arch_pts]
    v_cf = [bm_vcore.verts.new(Vector((px, y_recess_back - 0.085, pz))) for px, pz in core_pts]
    v_cb = [bm_vcore.verts.new(Vector((px, y_recess_back - 0.055, pz))) for px, pz in core_pts]
    vcc_f = bm_vcore.verts.new(Vector((0.0, y_recess_back - 0.085, 0.88)))
    vcc_b = bm_vcore.verts.new(Vector((0.0, y_recess_back - 0.055, 0.88)))
    for i in range(len(core_pts)):
        ni = (i + 1) % len(core_pts)
        bm_vcore.faces.new((vcc_f, v_cf[ni], v_cf[i]))
        bm_vcore.faces.new((vcc_b, v_cb[i], v_cb[ni]))
        bm_vcore.faces.new((v_cf[i], v_cf[ni], v_cb[ni], v_cb[i]))

    # 3. Proud, 100% Unobstructed Pointed Gothic Stone Archway Surround!
    for side in (-1.0, 1.0):
        # Dressed chamfered stone jamb blocks (Z = 0.14..1.08)
        for ji in range(5):
            jz = 0.14 + (ji + 0.5) * ((arch_spring_z - 0.14) / 5.0)
            bm_add_chamfer_box(
                bm_arch if ji % 2 == 0 else bm_sb,
                Vector((side * (arch_hw + 0.14), y_arch_front + 0.08, jz)),
                (0.28, 0.42, 0.18),
                bevel=0.020,
            )
        # Moulded Gothic impost capital at springline
        bm_add_chamfer_box(
            bm_arch,
            Vector((side * (arch_hw + 0.14), y_arch_front + 0.04, arch_spring_z + 0.01)),
            (0.34, 0.48, 0.095),
            bevel=0.020,
        )

    # 14 radial wedge voussoir stones + carved Gothic apex keystone + projecting hood-moulding!
    n_v_side = 7
    for side in (-1.0, 1.0):
        for vi in range(n_v_side):
            f0 = (vi + 0.06) / float(n_v_side + 0.30)
            f1 = (vi + 0.94) / float(n_v_side + 0.30)
            xm = side * arch_hw * (1.0 - 0.5 * (f0 + f1))
            zm = _gothic_arch_z(xm, arch_hw, arch_spring_z, arch_apex_h)
            x_a = side * arch_hw * (1.0 - f0)
            z_a = _gothic_arch_z(x_a, arch_hw, arch_spring_z, arch_apex_h)
            x_b = side * arch_hw * (1.0 - f1)
            z_b = _gothic_arch_z(x_b, arch_hw, arch_spring_z, arch_apex_h)
            tan = Vector((x_b - x_a, 0.0, z_b - z_a)).normalized()
            out = Vector((tan.z * side, 0.0, -tan.x * side)).normalized()
            if out.z < -0.2:
                out = -out
            rot3 = Matrix((
                (tan.x, 0.0, out.x),
                (0.0,   1.0, 0.0),
                (tan.z, 0.0, out.z),
            ))
            vw = math.hypot(x_b - x_a, z_b - z_a) * 1.14
            # Main dressed stone voussoir
            bm_add_chamfer_box(
                bm_arch if vi % 2 == 0 else bm_sb,
                Vector((xm, y_arch_front + 0.06, zm)) + out * 0.135,
                (vw, 0.44, 0.27),
                rot3,
                bevel=0.020,
            )
            # Projecting outer Gothic hood-moulding rim catching studio key light!
            bm_add_chamfer_box(
                bm_arch,
                Vector((xm, y_arch_front - 0.15, zm)) + out * 0.28,
                (vw * 1.08, 0.085, 0.068),
                rot3,
                bevel=0.012,
            )

    # Prominent carved Gothic apex keystone!
    bm_add_chamfer_box(
        bm_arch,
        Vector((0.0, y_arch_front + 0.02, arch_spring_z + arch_apex_h + 0.14)),
        (0.24, 0.50, 0.34),
        bevel=0.024,
    )

    # 4. Heavy Forged-Iron Barred Portcullis Grate (at y = y_grate = -0.74)
    n_bars = 9
    for bi in range(n_bars):
        bx = -arch_hw + 0.07 + (2.0 * (arch_hw - 0.07)) * (bi / float(n_bars - 1))
        z_top = _gothic_arch_z(bx, arch_hw, arch_spring_z, arch_apex_h) + 0.02
        z_bot = 0.22
        bm_add_cyl_between(bm_iron, Vector((bx, y_grate, z_bot)), Vector((bx, y_grate, z_top)), 0.022, 0.022, segs=7)
        bm_add_cyl_between(bm_iron, Vector((bx, y_grate, z_bot)), Vector((bx, y_grate, 0.125)), 0.024, 0.005, segs=6)

    for hz in (0.34, 0.70, 1.06, 1.42):
        if hz <= arch_spring_z:
            hw_z = arch_hw + 0.02
        else:
            lo, hi = 0.0, arch_hw
            for _ in range(12):
                mid = 0.5 * (lo + hi)
                if _gothic_arch_z(mid, arch_hw, arch_spring_z, arch_apex_h) >= hz:
                    lo = mid
                else:
                    hi = mid
            hw_z = lo + 0.02
        bm_add_chamfer_box(bm_iron, Vector((0.0, y_grate, hz)), (hw_z * 2.0, 0.052, 0.044), bevel=0.006)
        for bi in range(n_bars):
            bx = -arch_hw + 0.07 + (2.0 * (arch_hw - 0.07)) * (bi / float(n_bars - 1))
            if abs(bx) < hw_z - 0.03:
                bm_add_chamfer_box(bm_iron, Vector((bx, y_grate - 0.028, hz)), (0.046, 0.018, 0.046), bevel=0.006)

    for i in range(1, len(arch_pts) - 2):
        p0 = Vector((arch_pts[i][0] * 0.97, y_grate, arch_pts[i][1]))
        p1 = Vector((arch_pts[i + 1][0] * 0.97, y_grate, arch_pts[i + 1][1]))
        bm_add_cyl_between(bm_iron, p0, p1, 0.028, 0.028, segs=6)

    # 5. Flanking Stone Wall Torches mounted cleanly on outer arch jamb piers!
    for side in (-1.0, 1.0):
        bm_add_wall_torch(
            bm_iron,
            bm_wood,
            bm_fout,
            bm_fin,
            mount_pt=Vector((side * 0.92, y_arch_front - 0.14, 1.06)),
            out_dir=Vector((side * 0.22, -0.97, 0.0)),
            tilt_deg=22.0,
        )

    # 6. Natural organic alpine turf/moss crown & grass tufts on the tapered Chateau crag crest
    bm_add_turf_mound(bm_turf, Vector((-0.44, 0.14, 3.24)), (0.82, 0.64, 0.18), seed=1060, subdiv=2, dome=0.45)
    bm_add_turf_mound(bm_md, Vector((0.56, 0.18, 3.12)), (0.76, 0.58, 0.16), seed=1062, subdiv=2, dome=0.45)
    bm_add_turf_mound(bm_md, Vector((-1.15, 0.02, 2.74)), (0.52, 0.54, 0.14), seed=1064, subdiv=2, dome=0.45)
    bm_add_turf_mound(bm_turf, Vector((1.16, 0.02, 2.72)), (0.50, 0.52, 0.14), seed=1066, subdiv=2, dome=0.45)

    for ti in range(20):
        gx = rng.uniform(-1.35, 1.35)
        gy = rng.uniform(-0.28, 0.58)
        if abs(gx) > 0.95:
            gz = 2.82
        else:
            gz = 3.30 if gx < 0.12 else 3.20
        bm_add_grass_tuft(bm_grass, Vector((gx, gy, gz)), scale=rng.uniform(0.16, 0.25), seed=1070 + ti, blades=6)

    # Cascading dark emerald moss creeping cleanly beside the Gothic arch hood
    bm_add_cascading_ivy(bm_md, bm_mb, Vector((-0.88, -1.04, 2.10)), Vector((0, -1, 0)), drop_len=0.58, width=0.26, seed=1085)
    bm_add_cascading_ivy(bm_md, bm_mb, Vector(( 0.88, -1.04, 2.06)), Vector((0, -1, 0)), drop_len=0.55, width=0.26, seed=1089)

    # Angular dark-grey scree boulders flanking the crypt entrance base
    for idx, (rx, ry, rz, rad) in enumerate([
        (-1.72, -1.02, 0.28, (0.38, 0.30, 0.28)),
        (-1.18, -1.16, 0.20, (0.28, 0.22, 0.20)),
        ( 1.22, -1.14, 0.22, (0.30, 0.24, 0.22)),
        ( 1.75, -1.00, 0.30, (0.38, 0.30, 0.30)),
    ]):
        bm_add_boulder(crag_bms[idx % len(crag_bms)], Vector((rx, ry, rz * 0.72)), rad, seed=1092 + idx, subdiv=1, flat_bottom=True)
        bm_add_grass_tuft(bm_grass, Vector((rx, ry - rad[1] * 0.75, 0.0)), scale=0.17, seed=1100 + idx, blades=6)

    objs = [
        make_bmesh_obj("CryptCrag_Core", bm_mortar, mats["mortar"], smooth=False),
        make_bmesh_obj("CryptCrag_RockA", bm_sa, mats["stone_a"], smooth=False),
        make_bmesh_obj("CryptCrag_RockB", bm_sb, mats["stone_b"], smooth=False),
        make_bmesh_obj("CryptCrag_RockC", bm_sc, mats["stone_c"], smooth=False),
        make_bmesh_obj("CryptCrag_GothicArch", bm_arch, mats["coping"], smooth=False),
        make_bmesh_obj("CryptCrag_Turf", bm_turf, mats["turf"], smooth=False),
        make_bmesh_obj("CryptCrag_MossDark", bm_md, mats["moss_dark"], smooth=False),
        make_bmesh_obj("CryptCrag_MossBright", bm_mb, mats["moss_bright"], smooth=False),
        make_bmesh_obj("CryptCrag_Grass", bm_grass, mats["grass"], smooth=False),
        make_bmesh_obj("CryptCrag_IronGrate", bm_iron, mats["iron"], smooth=True),
        make_bmesh_obj("CryptCrag_TorchWood", bm_wood, mats["wood_dark"], smooth=False),
        make_bmesh_obj("CryptCrag_VioletDeep", bm_vdeep, mat_violet_deep, smooth=False),
        make_bmesh_obj("CryptCrag_VioletGlow", bm_vglow, mat_violet_glow, smooth=False),
        make_bmesh_obj("CryptCrag_VioletCore", bm_vcore, mat_violet_core, smooth=False),
        make_bmesh_obj("CryptCrag_FlameOut", bm_fout, mat_flame_out, smooth=True),
        make_bmesh_obj("CryptCrag_FlameIn", bm_fin, mat_flame_in, smooth=True),
    ]
    _print_bbox("kit_cliff_crypt_grate", objs)
    export_and_verify_terrain("kit_cliff_crypt_grate", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

BUILDERS = {
    "kit_retaining_wall_straight": build_kit_retaining_wall_straight,
    "kit_retaining_wall_curved": build_kit_retaining_wall_curved,
    "kit_stone_staircase_wide": build_kit_stone_staircase_wide,
    "kit_limestone_cliff_face": build_kit_limestone_cliff_face,
    "kit_limestone_cave_den": build_kit_limestone_cave_den,
    "kit_cliff_crypt_grate": build_kit_cliff_crypt_grate,
}


def main():
    argv = sys.argv
    only = None
    if "--" in argv:
        extra = argv[argv.index("--") + 1:]
        if extra:
            only = set(extra)

    for name, fn in BUILDERS.items():
        if only is not None and name not in only:
            continue
        print(f"\n=== BUILDING {name} ===")
        fn()
    print("\n=== KIT BATCH 1 COMPLETE ===")


if __name__ == "__main__":
    main()
