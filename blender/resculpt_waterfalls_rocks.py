"""
MONTAILLOU: THE SEVEN HEARTHS — Resculpted Pyrenean Limestone & River Cascade Terrain
Blender 5.2.1 — Overwrites & dramatically upgrades:
  1. terrain_boulder_outcrop  (~4.0u x 3.4u x 2.4u) — Stratified Pyrenean limestone crag (concept_v2_01a & 03a)
  2. kit_river_cascade_falls  (~4.2u x 2.6u x 1.35u) — Low-profile 2-step mossy boulder river cascade (concept_v2_07a)
  3. kit_mill_waterfall_weir  (~4.2u x 3.0u x 1.45u) — Mossy dressed-stone dam weir & dark-oak mill-race sluice (concept_v2_06b)

Art Direction:
  - Natural muted weathered river-water hues (#1c6478 deep teal-jade, #2c7f90 mid turquoise,
    #1e6a7c / #1d687b jade cascades, soft creamy #dceef2 frothy crests) — ZERO neon cyan blocks!
  - ZERO flat rectangular bottom water slabs protruding outside boulders — rock banks & plunge
    froth taper organically down to Z = 0 so every piece merges invisibly into the river/terrain plane!
  - Stratified warm-ochre & weathered-grey Pyrenean limestone (#9f9583, #8b8374, #756e62, wet #5a564d)
    with lush olive-moss patches (#41592d, #5d6c37, #7d7b42) & delicate grass tufts.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

BLENDER_DIR = os.path.dirname(os.path.abspath(__file__))
if BLENDER_DIR not in sys.path:
    sys.path.insert(0, BLENDER_DIR)

from fantasy_shared import (
    clear_scene,
    export_and_verify_terrain,
    hex_to_srgb,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
    srgb_to_lin,
    _ensure_mat_uses_vcol,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ===========================================================================
# SHARED SCULPTING & PAINTING HELPERS
# ===========================================================================

def print_bbox(tag, objs):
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
    print(f"[BBOX] {tag}: X={sz.x:.2f} [{mn.x:.2f}..{mx.x:.2f}] Y={sz.y:.2f} [{mn.y:.2f}..{mx.y:.2f}] Z={sz.z:.2f} [{mn.z:.2f}..{mx.z:.2f}]")


def lerp(a, b, t):
    t = max(0.0, min(1.0, t))
    return a + (b - a) * t


def lerp_rgb(c0, c1, t):
    t = max(0.0, min(1.0, t))
    return (
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
    )


def paint_custom_vcol(obj, color_fn):
    """Bake custom sRGB (r,g,b) vertex colors into 'Col' and wire into Principled BSDF."""
    mesh = obj.data
    col_attr = mesh.color_attributes.get("Col")
    if col_attr is None:
        col_attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    mw = obj.matrix_world
    rot3 = mw.to_3x3().inverted_safe().transposed()
    for vi, v in enumerate(mesh.vertices):
        wp = mw @ v.co
        wn = (rot3 @ v.normal).normalized()
        r, g, b = color_fn(wp, wn)
        col_attr.data[vi].color = (
            srgb_to_lin(max(0.0, min(1.0, r))),
            srgb_to_lin(max(0.0, min(1.0, g))),
            srgb_to_lin(max(0.0, min(1.0, b))),
            1.0,
        )
    if mesh.materials and mesh.materials[0]:
        _ensure_mat_uses_vcol(mesh.materials[0])


def bm_add_strata_slab(
    bm,
    center,
    rx,
    ry,
    height,
    seed=1,
    n_sides=9,
    n_tiers=4,
    tilt_deg=(0.0, 0.0, 0.0),
    top_scale=0.82,
    undercut=0.05,
    strata_step=0.07,
    top_crown=0.06,
    embed_bot=0.06,
):
    """
    Sculpt a chiseled, horizontally stratified Pyrenean limestone slab with angular cleavage
    planes, subtle bedding-plane ledges, and flat-ish terraced top — like hand-carved miniature
    tabletop cliff strata (NO cones, NO spiky icospheres).
    """
    rng = random.Random(seed)
    cx, cy, cz = center
    rot_m = rot_deg(*tilt_deg)

    # Irregular angular rock footprint (slightly faceted cleavage corners)
    base_angles = []
    base_rads = []
    for k in range(n_sides):
        a = (2.0 * math.pi * k / n_sides) + rng.uniform(-0.18, 0.18) * (2.0 * math.pi / n_sides)
        # Angular blockiness: slight rectangular/trapezoidal stone cleavage preference
        rf = rng.uniform(0.78, 1.18)
        base_angles.append(a)
        base_rads.append(rf)

    # Vertical bedding-plane profile rings from bottom to top
    # Each tier has a slight horizontal step/ledge like sedimentary limestone beds
    z_fracs = []
    for ti in range(n_tiers + 1):
        t = ti / float(n_tiers)
        z_fracs.append(t)

    v_rings = []
    for ti, t in enumerate(z_fracs):
        # Slight strata overhang/recess modulation per tier
        if ti == 0:
            scale_t = 1.04 - undercut
            z_loc = -embed_bot
        elif ti == n_tiers:
            scale_t = top_scale
            z_loc = height
        else:
            # Stepped sedimentary bedding ledge
            step_j = (1.0 if (ti % 2 == 1) else -0.6) * strata_step
            scale_t = lerp(1.02, top_scale * 1.06, t) + step_j
            z_loc = height * t + rng.uniform(-0.025, 0.025) * height

        ring = []
        for k in range(n_sides):
            a = base_angles[k]
            # Per-corner geological fracture drift along vertical seam
            rf = base_rads[k] * scale_t * (1.0 + rng.uniform(-0.06, 0.06))
            lx = math.cos(a) * rx * rf
            ly = math.sin(a) * ry * rf
            # Slight geological strata tilt across top
            lz = z_loc + (0.04 * lx - 0.03 * ly) * (0.4 + 0.6 * t)
            wp = Vector((cx, cy, cz)) + (rot_m @ Vector((lx, ly, lz)))
            wp.z = max(0.0, wp.z)
            ring.append(bm.verts.new(wp))
        v_rings.append(ring)

    # Side walls (faceted fractured strata faces)
    for ti in range(len(v_rings) - 1):
        ra, rb = v_rings[ti], v_rings[ti + 1]
        for k in range(n_sides):
            nk = (k + 1) % n_sides
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    # Beveled flat-ish top plateau with slight central ridge/crown
    top_inner = []
    top_r = v_rings[-1]
    top_center_loc = Vector((rng.uniform(-0.12, 0.12) * rx, rng.uniform(-0.12, 0.12) * ry, height + top_crown))
    top_center_wp = Vector((cx, cy, cz)) + (rot_m @ top_center_loc)
    for k in range(n_sides):
        p_out = top_r[k].co
        p_in = p_out.lerp(top_center_wp, 0.34)
        p_in.z += top_crown * rng.uniform(0.45, 0.95)
        top_inner.append(bm.verts.new(p_in))

    for k in range(n_sides):
        nk = (k + 1) % n_sides
        bm.faces.new((top_r[k], top_r[nk], top_inner[nk], top_inner[k]))
    # Cap top inner polygon cleanly with center vert
    vc_top = bm.verts.new(top_center_wp)
    for k in range(n_sides):
        nk = (k + 1) % n_sides
        bm.faces.new((top_inner[k], top_inner[nk], vc_top))

    # Cap bottom
    bm.faces.new(list(reversed(v_rings[0])))

    return top_r, top_center_wp


def bm_add_river_boulder(
    bm,
    center,
    rx,
    ry,
    rz,
    seed=1,
    n_sides=9,
    tilt_deg=(0.0, 0.0, 0.0),
    flat_top=0.86,
    embed_bot=0.05,
):
    """
    Sculpt a natural water-worn Pyrenean river boulder: semi-rounded layered shoulders,
    slightly flattened water-smoothed top, sturdy grounded base — ZERO sharp spikes!
    """
    rng = random.Random(seed)
    cx, cy, cz = center
    rot_m = rot_deg(*tilt_deg)

    angles = []
    rads = []
    for k in range(n_sides):
        a = (2.0 * math.pi * k / n_sides) + rng.uniform(-0.14, 0.14) * (2.0 * math.pi / n_sides)
        angles.append(a)
        rads.append(rng.uniform(0.84, 1.15))

    # Smooth water-worn vertical profile (base -> lower belly -> upper shoulder -> flat crown)
    profile = [
        (-embed_bot, 0.92),
        (rz * 0.28, 1.06),
        (rz * 0.64, 0.96),
        (rz * 0.88, 0.72),
    ]
    v_rings = []
    for z_loc, sc in profile:
        ring = []
        for k in range(n_sides):
            a = angles[k]
            rf = rads[k] * sc * rng.uniform(0.95, 1.05)
            lx = math.cos(a) * rx * rf
            ly = math.sin(a) * ry * rf
            lz = z_loc + rng.uniform(-0.02, 0.02) * rz
            wp = Vector((cx, cy, cz)) + (rot_m @ Vector((lx, ly, lz)))
            wp.z = max(0.0, wp.z)
            ring.append(bm.verts.new(wp))
        v_rings.append(ring)

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(n_sides):
            nk = (k + 1) % n_sides
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))

    top_c = Vector((cx, cy, cz)) + (rot_m @ Vector((rng.uniform(-0.08, 0.08) * rx, rng.uniform(-0.08, 0.08) * ry, rz * flat_top + rz * 0.14)))
    vc = bm.verts.new(top_c)
    top_r = v_rings[-1]
    for k in range(n_sides):
        nk = (k + 1) % n_sides
        bm.faces.new((top_r[k], top_r[nk], vc))

    bm.faces.new(list(reversed(v_rings[0])))
    return top_c


def bm_add_turf_cushion(
    bm,
    center,
    rx,
    ry,
    thickness=0.075,
    skirt_drop=0.055,
    seed=1,
    n_sides=10,
    tilt_deg=(0.0, 0.0, 0.0),
):
    """
    Organic draped alpine turf or damp river-moss cushion hugging a rock ledge with
    wavy organic edges and a subtle draped skirt — NOT a flat floating pancake!
    """
    rng = random.Random(seed)
    cx, cy, cz = center
    rot_m = rot_deg(*tilt_deg)

    outer_bot = []
    outer_top = []
    inner_top = []
    for k in range(n_sides):
        a = (2.0 * math.pi * k / n_sides) + rng.uniform(-0.10, 0.10)
        wobble = 1.0 + 0.18 * math.sin(a * 3.0 + seed) + rng.uniform(-0.08, 0.08)
        ox = math.cos(a) * rx * wobble
        oy = math.sin(a) * ry * wobble
        drop = skirt_drop * rng.uniform(0.7, 1.25)
        th = thickness * rng.uniform(0.82, 1.15)
        p_bot = Vector((cx, cy, cz)) + (rot_m @ Vector((ox * 1.03, oy * 1.03, -drop)))
        p_bot.z = max(0.0, p_bot.z)
        p_top = Vector((cx, cy, cz)) + (rot_m @ Vector((ox * 0.94, oy * 0.94, th * 0.55)))
        p_top.z = max(0.005, p_top.z)
        p_in = Vector((cx, cy, cz)) + (rot_m @ Vector((ox * 0.46, oy * 0.46, th * 0.96)))
        p_in.z = max(0.01, p_in.z)
        outer_bot.append(bm.verts.new(p_bot))
        outer_top.append(bm.verts.new(p_top))
        inner_top.append(bm.verts.new(p_in))

    for k in range(n_sides):
        nk = (k + 1) % n_sides
        bm.faces.new((outer_bot[k], outer_bot[nk], outer_top[nk], outer_top[k]))
        bm.faces.new((outer_top[k], outer_top[nk], inner_top[nk], inner_top[k]))

    vc = bm.verts.new(Vector((cx, cy, cz)) + (rot_m @ Vector((0.0, 0.0, thickness * 1.08))))
    for k in range(n_sides):
        nk = (k + 1) % n_sides
        bm.faces.new((inner_top[k], inner_top[nk], vc))
    bm.faces.new(list(reversed(outer_bot)))


def bm_add_grass_tuft(bm, base_pos, scale=1.0, seed=1, n_blades=6):
    """Delicate multi-blade Pyrenean alpine grass / river sedge tuft with curved tapered blades."""
    rng = random.Random(seed)
    bx, by, bz = base_pos
    for bi in range(n_blades):
        ang = (2.0 * math.pi * bi / n_blades) + rng.uniform(-0.35, 0.35)
        lean = rng.uniform(0.28, 0.62)
        h = rng.uniform(0.11, 0.21) * scale
        w = rng.uniform(0.016, 0.026) * scale
        dx, dy = math.cos(ang), math.sin(ang)
        px, py = -dy, dx

        # Root slightly embedded so zero floating
        p0 = Vector((bx + dx * 0.015 * scale, by + dy * 0.015 * scale, max(0.0, bz - 0.015)))
        p1 = Vector((bx + dx * (h * lean * 0.48), by + dy * (h * lean * 0.48), bz + h * 0.56))
        p2 = Vector((bx + dx * (h * lean * 1.05), by + dy * (h * lean * 1.05), bz + h * 0.96))

        v0l = bm.verts.new(p0 - Vector((px * w, py * w, 0.0)))
        v0r = bm.verts.new(p0 + Vector((px * w, py * w, 0.0)))
        v1l = bm.verts.new(p1 - Vector((px * w * 0.62, py * w * 0.62, 0.0)))
        v1r = bm.verts.new(p1 + Vector((px * w * 0.62, py * w * 0.62, 0.0)))
        v2t = bm.verts.new(p2)

        # Two-sided thickness via slight back-rib so blade reads crisply from all angles
        v0b = bm.verts.new(p0 - Vector((dx * w * 0.55, dy * w * 0.55, 0.0)))
        v1b = bm.verts.new(p1 - Vector((dx * w * 0.36, dy * w * 0.36, 0.0)))

        bm.faces.new((v0l, v0r, v1r, v1l))
        bm.faces.new((v1l, v1r, v2t))
        bm.faces.new((v0r, v0b, v1b, v1r))
        bm.faces.new((v1r, v1b, v2t))
        bm.faces.new((v0b, v0l, v1l, v1b))
        bm.faces.new((v1b, v1l, v2t))


def bm_add_scree_mound(bm, center, rx, ry, height, seed=1, u_segs=20, r_rings=5):
    """
    Irregular organically contoured earthen scree mound tapering smoothly to Z = 0
    along its entire perimeter — ZERO rectangular edges!
    """
    rng = random.Random(seed)
    cx, cy, cz = center
    # Radial silhouette lobes for natural organic contour
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)

    def rad_mod(a):
        return 1.0 + 0.14 * math.sin(2.0 * a + p1) + 0.09 * math.cos(3.0 * a + p2) + 0.05 * math.sin(5.0 * a + p3)

    v_rings = []
    for ri in range(1, r_rings + 1):
        t = ri / float(r_rings)  # 0 at center -> 1 at outer rim (Z = 0)
        # Smooth bell-taper down to Z = 0 at rim
        z_h = height * ((1.0 - t * t) ** 1.35)
        if ri == r_rings:
            z_h = 0.0
        ring = []
        for ui in range(u_segs):
            a = 2.0 * math.pi * ui / u_segs
            rm = rad_mod(a)
            x = cx + math.cos(a) * rx * t * rm
            y = cy + math.sin(a) * ry * t * rm
            jitter = (0.04 * math.sin(x * 3.1 + y * 2.7)) * (1.0 - t) if ri < r_rings else 0.0
            ring.append(bm.verts.new(Vector((x, y, max(0.0, cz + z_h + jitter)))))
        v_rings.append(ring)

    vc = bm.verts.new(Vector((cx, cy, cz + height)))
    for ui in range(u_segs):
        nu = (ui + 1) % u_segs
        bm.faces.new((vc, v_rings[0][ui], v_rings[0][nu]))

    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for ui in range(u_segs):
            nu = (ui + 1) % u_segs
            bm.faces.new((ra[ui], rb[ui], rb[nu], ra[nu]))

    # Flat grounded underside at Z=0
    bm.faces.new(list(reversed(v_rings[-1])))


def bm_add_water_sheet(
    bm,
    nu,
    nv,
    pos_fn,
    thickness=0.045,
    taper_ends=True,
    taper_sides=True,
):
    """
    Create a thick, clean, curved water ribbon/cascade sheet from parametric pos_fn(u, v) -> Vector
    where u in [0..1] across width, v in [0..1] along downstream flow.
    Tapers cleanly to thin feathered edges at upstream/downstream/sides so it merges organically
    with zero blocky rectangular edges!
    """
    top_grid = []
    bot_grid = []
    for iv in range(nv + 1):
        v = iv / float(nv)
        row_t = []
        row_b = []
        for iu in range(nu + 1):
            u = iu / float(nu)
            p = pos_fn(u, v)
            # Compute local edge taper so ends feather cleanly down to Z=0.004
            edge_u = min(u, 1.0 - u) * 5.0 if taper_sides else 1.0
            edge_v = min(v, 1.0 - v) * 6.0 if taper_ends else 1.0
            th = thickness * max(0.18, min(1.0, edge_u) * min(1.0, edge_v))
            pt = Vector((p.x, p.y, max(0.008, p.z)))
            pb = Vector((p.x, p.y, max(0.0, p.z - th)))
            row_t.append(bm.verts.new(pt))
            row_b.append(bm.verts.new(pb))
        top_grid.append(row_t)
        bot_grid.append(row_b)

    for iv in range(nv):
        for iu in range(nu):
            bm.faces.new((top_grid[iv][iu], top_grid[iv][iu + 1], top_grid[iv + 1][iu + 1], top_grid[iv + 1][iu]))
            bm.faces.new((bot_grid[iv][iu], bot_grid[iv + 1][iu], bot_grid[iv + 1][iu + 1], bot_grid[iv][iu + 1]))

    # Stitch perimeter rims cleanly
    for iu in range(nu):
        bm.faces.new((top_grid[0][iu], bot_grid[0][iu], bot_grid[0][iu + 1], top_grid[0][iu + 1]))
        bm.faces.new((top_grid[nv][iu + 1], bot_grid[nv][iu + 1], bot_grid[nv][iu], top_grid[nv][iu]))
    for iv in range(nv):
        bm.faces.new((top_grid[iv + 1][0], bot_grid[iv + 1][0], bot_grid[iv][0], top_grid[iv][0]))
        bm.faces.new((top_grid[iv][nu], bot_grid[iv][nu], bot_grid[iv + 1][nu], top_grid[iv + 1][nu]))


def bm_add_foam_ribbon(bm, pts, widths, thick=0.016, normal_offset=0.014):
    """
    Sculpt a delicate, tapered silky white-water foam ribbon hugging a cascading water curve.
    Much finer and more natural than thick cartoon foam tubes!
    """
    n = len(pts)
    if n < 2:
        return
    left_top, right_top = [], []
    left_bot, right_bot = [], []
    for i in range(n):
        p = pts[i]
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()
        # Horizontal side vector perpendicular to flow
        side = Vector((1.0, 0.0, 0.0))
        if abs(t.dot(side)) > 0.85:
            side = Vector((0.0, 1.0, 0.0))
        lat = t.cross(Vector((0.0, 0.0, 1.0)))
        if lat.length < 1e-4:
            lat = side
        else:
            lat.normalize()
        nrm = lat.cross(t).normalized()
        if nrm.z < 0 and abs(nrm.z) > 0.2:
            nrm = -nrm
        # Ensure normal points generally outward/front (-Y) and up (+Z)
        if nrm.y > 0.35 and nrm.z < 0.35:
            nrm = -nrm

        hw = widths[i] * 0.5
        mid = p + nrm * normal_offset
        c_top = mid + nrm * (thick * 0.6)
        c_bot = mid - nrm * (thick * 0.5)
        left_top.append(bm.verts.new(c_top - lat * hw))
        right_top.append(bm.verts.new(c_top + lat * hw))
        left_bot.append(bm.verts.new(c_bot - lat * (hw * 0.85)))
        right_bot.append(bm.verts.new(c_bot + lat * (hw * 0.85)))

    for i in range(n - 1):
        bm.faces.new((left_top[i], right_top[i], right_top[i + 1], left_top[i + 1]))
        bm.faces.new((left_bot[i + 1], right_bot[i + 1], right_bot[i], left_bot[i]))
        bm.faces.new((left_bot[i], left_top[i], left_top[i + 1], left_bot[i + 1]))
        bm.faces.new((right_top[i], right_bot[i], right_bot[i + 1], right_top[i + 1]))
    bm.faces.new((left_bot[0], right_bot[0], right_top[0], left_top[0]))
    bm.faces.new((left_top[-1], right_top[-1], right_bot[-1], left_bot[-1]))


def bm_add_froth_puff(bm, center, rx, ry, rz, seed=1, segs=8):
    """Low, organically flattened bubbly white-water plunge froth pillow (NEVER marshmallow balls!)."""
    rng = random.Random(seed)
    cx, cy, cz = center
    rot_z = rng.uniform(0.0, math.pi)
    c_r, s_r = math.cos(rot_z), math.sin(rot_z)

    r_bot = []
    r_mid = []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        wob = 1.0 + 0.16 * math.sin(a * 3.0 + seed) + rng.uniform(-0.07, 0.07)
        lx = math.cos(a) * rx * wob
        ly = math.sin(a) * ry * wob
        wx = cx + lx * c_r - ly * s_r
        wy = cy + lx * s_r + ly * c_r
        r_bot.append(bm.verts.new(Vector((wx, wy, max(0.005, cz - rz * 0.35)))))
        r_mid.append(bm.verts.new(Vector((cx + (wx - cx) * 0.72, cy + (wy - cy) * 0.72, max(0.012, cz + rz * 0.65)))))

    vc = bm.verts.new(Vector((cx, cy, max(0.016, cz + rz))))
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((r_bot[k], r_bot[nk], r_mid[nk], r_mid[k]))
        bm.faces.new((r_mid[k], r_mid[nk], vc))
    bm.faces.new(list(reversed(r_bot)))


def paint_foam_vcol(obj):
    """Paint crisp creamy #dceef2 foam crests with subtle cool jade-aqua underside shadows (NO brown mud!)."""
    crest_col = hex_to_srgb("#e4f3f6")
    mid_col = hex_to_srgb("#dceef2")
    shadow_col = hex_to_srgb("#9ecbd6")

    def col_fn(wp, wn):
        up = max(0.0, min(1.0, wn.z * 0.55 + 0.45))
        ripple = 0.5 + 0.5 * math.sin(wp.x * 13.0 + wp.y * 11.0 + wp.z * 9.0)
        c = lerp_rgb(shadow_col, mid_col, 0.45 + 0.55 * up)
        c = lerp_rgb(c, crest_col, 0.35 * ripple * up)
        return c

    paint_custom_vcol(obj, col_fn)


# ===========================================================================
# 1. terrain_boulder_outcrop (~4.0u X x ~3.4u Y x ~2.4u Z)
#    Authentic stratified Pyrenean limestone crag formation (concept_v2_01a & 03a)
# ===========================================================================

def build_terrain_boulder_outcrop():
    clear_scene()
    rng = random.Random(101)
    objs = []

    # Warm-ochre & weathered-grey Pyrenean limestone palette (matches concept_v2_01a & 03a)
    mat_lime_pale = make_pbr_mat("BO_LimePale", "#9f9583", roughness=0.86, mobile_mat_type=0)
    mat_lime_mid = make_pbr_mat("BO_LimeMid", "#8b8374", roughness=0.88, mobile_mat_type=0)
    mat_lime_deep = make_pbr_mat("BO_LimeDeep", "#756e62", roughness=0.90, mobile_mat_type=0)
    mat_earth = make_pbr_mat("BO_ScreeEarth", "#5d503e", roughness=0.92, mobile_mat_type=0)
    mat_turf_olive = make_pbr_mat("BO_TurfOlive", "#5d6c37", roughness=0.88, mobile_mat_type=0)
    mat_turf_gold = make_pbr_mat("BO_TurfGold", "#7c7b42", roughness=0.88, mobile_mat_type=0)
    mat_moss_deep = make_pbr_mat("BO_MossDeep", "#43592e", roughness=0.90, mobile_mat_type=0)

    # 1. Organic tapered scree & humus base mound (blends invisibly at Z=0 around irregular perimeter)
    bm_earth = bmesh.new()
    bm_add_scree_mound(bm_earth, (0.0, 0.02, 0.0), 1.94, 1.62, 0.38, seed=11, u_segs=24, r_rings=6)
    bm_add_scree_mound(bm_earth, (-0.52, 0.22, 0.0), 1.32, 1.18, 0.52, seed=12, u_segs=18, r_rings=5)
    bm_add_scree_mound(bm_earth, (0.68, -0.26, 0.0), 1.18, 1.02, 0.30, seed=13, u_segs=16, r_rings=4)
    objs.append(make_bmesh_obj("BO_ScreeEarth", bm_earth, mat_earth, smooth=False))

    # 2. Stratified Tilted Fractured Limestone Slabs (layered sedimentary geology!)
    bm_pale = bmesh.new()
    bm_mid = bmesh.new()
    bm_deep = bmesh.new()
    rock_bms = [bm_pale, bm_mid, bm_deep]

    # Common geological strike: Pyrenean strata tilted ~10-14 deg toward front-right (+X, -Y)
    # Tier A: Heavy basal bedrock slabs anchoring the formation firmly into Z=0
    basal_specs = [
        # (center, rx, ry, height, seed, sides, tiers, tilt_deg, top_scale, mat_idx)
        ((-0.42,  0.22, 0.02), 1.24, 1.05, 0.92, 201, 10, 4, ( 8, 11,  12), 0.88, 2),
        (( 0.62,  0.18, 0.02), 1.08, 0.94, 0.78, 202,  9, 4, ( 7, 13,  -8), 0.86, 1),
        ((-0.88, -0.45, 0.02), 0.88, 0.76, 0.64, 203,  9, 3, (10,  9,  24), 0.84, 2),
        (( 0.24, -0.68, 0.02), 0.96, 0.78, 0.56, 204,  9, 3, ( 9, 12, -18), 0.82, 1),
        (( 1.08, -0.36, 0.02), 0.76, 0.68, 0.52, 205,  8, 3, ( 6, 14, -26), 0.80, 2),
        ((-0.18,  0.86, 0.02), 0.98, 0.72, 0.74, 206,  9, 3, ( 9, 10,   5), 0.85, 2),
    ]
    for c, rx, ry, h, sd, ns, nt, tlt, ts, mi in basal_specs:
        bm_add_strata_slab(
            rock_bms[mi], c, rx, ry, h, seed=sd, n_sides=ns, n_tiers=nt,
            tilt_deg=tlt, top_scale=ts, undercut=0.04, strata_step=0.075, top_crown=0.05, embed_bot=0.04,
        )

    # Tier B: Mid-elevation stepped limestone strata ledges (with cantilevered rock shelves!)
    mid_specs = [
        ((-0.48,  0.26, 0.72), 1.04, 0.88, 0.88, 211, 10, 4, ( 9, 12,  14), 0.84, 1),
        (( 0.44,  0.16, 0.62), 0.86, 0.74, 0.68, 212,  9, 3, ( 8, 14, -12), 0.82, 0),
        ((-0.94, -0.24, 0.48), 0.68, 0.58, 0.58, 213,  8, 3, (11, 10,  20), 0.80, 0),
        (( 0.14, -0.52, 0.42), 0.72, 0.56, 0.48, 214,  8, 3, ( 8, 12, -15), 0.78, 0),
        ((-0.26,  0.74, 0.58), 0.78, 0.58, 0.68, 215,  9, 3, (10, 11,   8), 0.82, 1),
    ]
    for c, rx, ry, h, sd, ns, nt, tlt, ts, mi in mid_specs:
        bm_add_strata_slab(
            rock_bms[mi], c, rx, ry, h, seed=sd, n_sides=ns, n_tiers=nt,
            tilt_deg=tlt, top_scale=ts, undercut=0.06, strata_step=0.085, top_crown=0.05, embed_bot=0.14,
        )

    # Tier C: Dramatic tilted summit limestone cap-slabs (reaches ~2.36u tall — broad crag crown, NOT a needle!)
    summit_specs = [
        # Main summit tilted slab (pale sunlit ochre limestone!)
        ((-0.46,  0.24, 1.44), 0.78, 0.66, 0.76, 221,  9, 3, (10, 13,  16), 0.76, 0),
        # Secondary stepped crown slab slightly offset to back-left for authentic layered cliff silhouette
        ((-0.68,  0.38, 1.66), 0.54, 0.46, 0.62, 222,  8, 3, (11, 14,  22), 0.72, 0),
        # East shoulder cap ledge (stepped down nicely at Z ~ 1.55)
        (( 0.36,  0.14, 1.14), 0.62, 0.52, 0.44, 223,  8, 2, ( 8, 13, -10), 0.78, 0),
        # Fractured cantilevered capstone rib jutting slightly forward-left
        ((-0.14, -0.08, 1.32), 0.46, 0.40, 0.38, 224,  7, 2, ( 9, 12,  -6), 0.80, 1),
    ]
    for c, rx, ry, h, sd, ns, nt, tlt, ts, mi in summit_specs:
        bm_add_strata_slab(
            rock_bms[mi], c, rx, ry, h, seed=sd, n_sides=ns, n_tiers=nt,
            tilt_deg=tlt, top_scale=ts, undercut=0.07, strata_step=0.07, top_crown=0.06, embed_bot=0.18,
        )

    # Tier D: Tumbled angular limestone scree boulders & rubble chocks wedged organically around base
    scree_specs = [
        ((-1.52, -0.18, 0.02), 0.42, 0.34, 0.36, 231, 0),
        ((-1.32,  0.62, 0.02), 0.46, 0.38, 0.44, 232, 1),
        ((-1.18, -1.02, 0.02), 0.38, 0.32, 0.28, 233, 2),
        ((-0.44, -1.24, 0.02), 0.44, 0.34, 0.32, 234, 0),
        (( 0.36, -1.28, 0.02), 0.36, 0.28, 0.24, 235, 1),
        (( 1.18, -1.04, 0.02), 0.42, 0.34, 0.30, 236, 0),
        (( 1.62, -0.28, 0.02), 0.40, 0.32, 0.32, 237, 1),
        (( 1.48,  0.48, 0.02), 0.46, 0.36, 0.38, 238, 2),
        (( 0.78,  1.12, 0.02), 0.48, 0.36, 0.42, 239, 1),
        ((-0.34,  1.38, 0.02), 0.44, 0.34, 0.36, 240, 0),
        ((-1.10,  1.14, 0.02), 0.36, 0.30, 0.30, 241, 2),
    ]
    for c, rx, ry, h, sd, mi in scree_specs:
        bm_add_strata_slab(
            rock_bms[mi], c, rx, ry, h, seed=sd, n_sides=7, n_tiers=2,
            tilt_deg=(rng.uniform(-12, 14), rng.uniform(-12, 14), rng.uniform(0, 180)),
            top_scale=0.76, undercut=0.03, strata_step=0.05, top_crown=0.04, embed_bot=0.04,
        )

    # Fine scattered angular talus stones (20 small chocks hugging the scree perimeter)
    for si in range(20):
        ang = (2.0 * math.pi * si / 20.0) + rng.uniform(-0.18, 0.18)
        dist_x = rng.uniform(1.15, 1.84)
        dist_y = rng.uniform(0.95, 1.54)
        sx = math.cos(ang) * dist_x
        sy = math.sin(ang) * dist_y
        sr = rng.uniform(0.11, 0.23)
        sh = sr * rng.uniform(0.55, 0.92)
        bm_add_strata_slab(
            rock_bms[si % 3], (sx, sy, 0.01), sr * rng.uniform(0.9, 1.3), sr * rng.uniform(0.8, 1.15), sh,
            seed=300 + si, n_sides=6, n_tiers=1,
            tilt_deg=(rng.uniform(-18, 18), rng.uniform(-18, 18), rng.uniform(0, 180)),
            top_scale=0.72, undercut=0.0, strata_step=0.02, top_crown=0.02, embed_bot=0.03,
        )

    objs.append(make_bmesh_obj("BO_LimePale", bm_pale, mat_lime_pale, smooth=False))
    objs.append(make_bmesh_obj("BO_LimeMid", bm_mid, mat_lime_mid, smooth=False))
    objs.append(make_bmesh_obj("BO_LimeDeep", bm_deep, mat_lime_deep, smooth=False))

    # 3. Undulating Alpine Turf Blankets & Moss Cushions draped cleanly on rock ledges
    bm_turf_o = bmesh.new()
    bm_turf_g = bmesh.new()
    bm_moss = bmesh.new()

    turf_specs = [
        # (bm, center, rx, ry, thickness, skirt_drop, tilt_deg, seed)
        # Summit alpine turf cap (drapes cleanly over upper pale slab!)
        (bm_turf_o, (-0.54,  0.30, 2.26), 0.44, 0.36, 0.070, 0.065, (10, 13, 18), 401),
        (bm_turf_g, (-0.34,  0.18, 2.16), 0.34, 0.28, 0.055, 0.050, (10, 13, 12), 402),
        # East shoulder meadow shelf
        (bm_turf_o, ( 0.38,  0.16, 1.56), 0.50, 0.42, 0.075, 0.068, ( 8, 13, -10), 403),
        (bm_turf_g, ( 0.52,  0.04, 1.52), 0.30, 0.26, 0.055, 0.050, ( 8, 13, -15), 404),
        # Mid-left & front-center turf shelves
        (bm_turf_o, (-0.94, -0.22, 1.04), 0.50, 0.42, 0.070, 0.065, (11, 10, 20), 405),
        (bm_turf_g, ( 0.14, -0.54, 0.88), 0.52, 0.40, 0.065, 0.060, ( 8, 12, -14), 406),
        (bm_turf_o, (-0.26,  0.76, 1.24), 0.56, 0.40, 0.070, 0.065, (10, 11,  8), 407),
        # Lower talus apron turf skirts (blending scree into alpine meadow!)
        (bm_turf_o, ( 1.06, -0.34, 0.52), 0.54, 0.46, 0.065, 0.060, ( 6, 14, -22), 408),
        (bm_turf_g, (-0.84, -0.82, 0.26), 0.56, 0.42, 0.055, 0.060, ( 8,  6,  14), 409),
        (bm_turf_o, ( 0.68, -0.94, 0.22), 0.54, 0.38, 0.050, 0.055, ( 6,  8, -18), 410),
        (bm_turf_o, ( 1.18,  0.42, 0.28), 0.52, 0.44, 0.055, 0.060, ( 4, 12,  10), 411),
        (bm_turf_g, (-1.28,  0.22, 0.28), 0.48, 0.44, 0.055, 0.060, ( 8, -6,  24), 412),
        # Deep crevice moss pads wedged in strata cracks
        (bm_moss,   (-0.14, -0.10, 1.66), 0.32, 0.26, 0.050, 0.048, ( 9, 12,  -5), 413),
        (bm_moss,   (-0.56, -0.34, 0.92), 0.34, 0.26, 0.055, 0.052, (10, 10,  16), 414),
        (bm_moss,   ( 0.66,  0.44, 0.80), 0.36, 0.28, 0.055, 0.052, ( 6, 12, -12), 415),
        (bm_moss,   (-0.68,  0.88, 0.66), 0.38, 0.28, 0.055, 0.052, ( 8, 10,  10), 416),
    ]
    for bm_t, c, rx, ry, th, sk, tlt, sd in turf_specs:
        bm_add_turf_cushion(bm_t, c, rx, ry, thickness=th, skirt_drop=sk, seed=sd, n_sides=10, tilt_deg=tlt)

    # 4. Fine Pyrenean alpine grass blade tufts tucked into turf rims & rock crevices
    tuft_pts = [
        # Summit & upper ledges
        ((-0.62,  0.34, 2.28), 0.95, 0),
        ((-0.36,  0.14, 2.17), 0.85, 1),
        (( 0.42,  0.22, 1.58), 1.00, 0),
        (( 0.24,  0.04, 1.54), 0.85, 1),
        ((-0.14, -0.10, 1.67), 0.80, 0),
        # Mid shelves
        ((-0.96, -0.18, 1.06), 1.05, 0),
        ((-0.76, -0.34, 0.94), 0.90, 1),
        (( 0.16, -0.52, 0.89), 1.00, 1),
        ((-0.24,  0.78, 1.25), 0.95, 0),
        (( 0.68,  0.42, 0.81), 0.90, 0),
        # Base scree & meadow perimeter tufts
        ((-1.42,  0.16, 0.26), 1.10, 0),
        ((-1.08, -0.78, 0.24), 1.05, 1),
        ((-0.44, -1.04, 0.22), 1.00, 0),
        (( 0.56, -1.04, 0.20), 1.05, 1),
        (( 1.22, -0.52, 0.42), 1.00, 0),
        (( 1.34,  0.22, 0.26), 1.05, 1),
        (( 0.94,  0.86, 0.26), 0.95, 0),
        ((-0.78,  1.06, 0.26), 1.00, 1),
        ((-0.10,  1.22, 0.24), 0.95, 0),
        (( 0.86, -0.22, 0.52), 0.90, 1),
    ]
    for idx, (pt, sc, gi) in enumerate(tuft_pts):
        bm_add_grass_tuft(bm_turf_o if gi == 0 else bm_turf_g, pt, scale=sc, seed=500 + idx, n_blades=6)

    objs.append(make_bmesh_obj("BO_TurfOlive", bm_turf_o, mat_turf_olive, smooth=False))
    objs.append(make_bmesh_obj("BO_TurfGold", bm_turf_g, mat_turf_gold, smooth=False))
    objs.append(make_bmesh_obj("BO_MossDeep", bm_moss, mat_moss_deep, smooth=False))

    print_bbox("terrain_boulder_outcrop", objs)
    export_and_verify_terrain("terrain_boulder_outcrop", objs, mobile_target_tris=7500)


# ===========================================================================
# 2. kit_river_cascade_falls (~4.2u wide X, ~2.6u deep Y, ~1.35u tall)
#    Natural low-profile 2-step mossy boulder river cascade (concept_v2_07a)
#    NO rectangular bottom slab — tapers organically into river plane!
# ===========================================================================

def build_kit_river_cascade_falls():
    clear_scene()
    rng = random.Random(202)
    objs = []

    # Warm-ochre & weathered-grey Pyrenean limestone + wet river stone
    mat_rock_pale = make_pbr_mat("RC_LimePale", "#9f9583", roughness=0.86, mobile_mat_type=0)
    mat_rock_mid = make_pbr_mat("RC_LimeMid", "#8b8374", roughness=0.88, mobile_mat_type=0)
    mat_rock_deep = make_pbr_mat("RC_LimeDeep", "#756e62", roughness=0.90, mobile_mat_type=0)
    mat_rock_wet = make_pbr_mat("RC_LimeWet", "#58554c", roughness=0.72, coat=0.14, mobile_mat_type=0)
    mat_moss_deep = make_pbr_mat("RC_MossDeep", "#41592d", roughness=0.88, mobile_mat_type=0)
    mat_moss_olive = make_pbr_mat("RC_MossOlive", "#5d6c37", roughness=0.88, mobile_mat_type=0)
    mat_grass = make_pbr_mat("RC_RiverGrass", "#75793e", roughness=0.86, mobile_mat_type=0)

    # Natural muted weathered alpine river water (NO neon cyan!)
    mat_water = make_pbr_mat("RC_WaterJade", "#1e6a7c", roughness=0.15, coat=0.44, specular=0.58, alpha=1.0, mobile_mat_type=4)
    mat_foam = make_pbr_mat("RC_WaterFoam", "#dceef2", roughness=0.66, mobile_mat_type=0)

    # 1. Organic Stepped Mossy Boulder Banks & Submerged Limestone Sill (NO rectangular plinth!)
    bm_pale, bm_mid, bm_deep, bm_wet = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    rock_bms = [bm_pale, bm_mid, bm_deep, bm_wet]

    # A. Hidden/natural stepped limestone riverbed sill tucked strictly UNDER the water chutes
    #    (tapers smoothly down to Z=0 at upstream Y=+1.22 and downstream Y=-1.12 — NEVER pokes out!)
    sill_specs = [
        # Upper sill boulders (under step 1 crest at Y ~ +0.55..+0.92, Z ~ 0.78..0.88)
        ((-0.68,  0.64, 0.01), 0.56, 0.42, 0.84, 601, 3),
        (( 0.02,  0.68, 0.01), 0.62, 0.44, 0.86, 602, 3),
        (( 0.68,  0.62, 0.01), 0.56, 0.42, 0.82, 603, 3),
        # Back-slope ramp stones tapering gently down toward upstream river (+Y) so back view is natural!
        ((-0.96,  1.02, 0.01), 0.52, 0.34, 0.54, 604, 2),
        ((-0.30,  1.06, 0.01), 0.58, 0.32, 0.58, 605, 3),
        (( 0.38,  1.05, 0.01), 0.56, 0.32, 0.56, 606, 3),
        (( 0.98,  1.00, 0.01), 0.50, 0.32, 0.52, 607, 2),
        # Lower sill boulders (under step 2 crest at Y ~ -0.18..+0.12, Z ~ 0.38..0.46)
        ((-0.72, -0.04, 0.01), 0.56, 0.42, 0.44, 608, 3),
        ((-0.02,  0.00, 0.01), 0.62, 0.44, 0.46, 609, 3),
        (( 0.72, -0.06, 0.01), 0.56, 0.42, 0.44, 610, 3),
    ]
    for c, rx, ry, rz, sd, mi in sill_specs:
        bm_add_river_boulder(
            rock_bms[mi], c, rx, ry, rz, seed=sd, n_sides=8,
            tilt_deg=(rng.uniform(-6, 6), rng.uniform(-6, 6), rng.uniform(0, 180)),
            flat_top=0.88, embed_bot=0.02,
        )

    # B. Left & Right Mossy Bank Boulders (layered Pyrenean river-ledge rocks framing the cascades,
    #    tapering organically down from Z ~ 1.32 at upper cheeks to Z ~ 0.28 at downstream tips!)
    bank_specs = [
        # Left upper cheek (stratified limestone river shelf, Z ~ 1.28-1.32)
        ((-1.48,  0.66, 0.01), 0.62, 0.52, 1.24, 621, 1, True),
        ((-1.10,  0.76, 0.01), 0.44, 0.38, 1.06, 622, 0, True),
        ((-1.78,  0.22, 0.01), 0.46, 0.42, 0.92, 623, 2, True),
        # Left mid bank & lower taper
        ((-1.46, -0.02, 0.01), 0.54, 0.46, 0.78, 624, 0, False),
        ((-1.18, -0.22, 0.01), 0.42, 0.36, 0.60, 625, 3, False),
        ((-1.62, -0.56, 0.01), 0.46, 0.40, 0.46, 626, 1, False),
        ((-1.26, -0.88, 0.01), 0.42, 0.34, 0.30, 627, 3, False),
        ((-1.72,  0.88, 0.01), 0.44, 0.36, 0.68, 628, 2, False),
        # Right upper cheek (slightly asymmetric natural silhouette, Z ~ 1.22-1.28)
        (( 1.46,  0.62, 0.01), 0.60, 0.50, 1.18, 631, 0, True),
        (( 1.08,  0.74, 0.01), 0.42, 0.36, 1.02, 632, 1, True),
        (( 1.76,  0.18, 0.01), 0.44, 0.40, 0.86, 633, 2, True),
        # Right mid bank & lower taper
        (( 1.44, -0.08, 0.01), 0.52, 0.44, 0.74, 634, 1, False),
        (( 1.14, -0.26, 0.01), 0.40, 0.34, 0.56, 635, 3, False),
        (( 1.58, -0.60, 0.01), 0.44, 0.38, 0.44, 636, 0, False),
        (( 1.24, -0.92, 0.01), 0.40, 0.32, 0.28, 637, 3, False),
        (( 1.68,  0.86, 0.01), 0.42, 0.34, 0.64, 638, 2, False),
    ]
    for c, rx, ry, rz, sd, mi, is_strata in bank_specs:
        if is_strata:
            bm_add_strata_slab(
                rock_bms[mi], c, rx, ry, rz, seed=sd, n_sides=8, n_tiers=3,
                tilt_deg=(rng.uniform(-7, 7), rng.uniform(-8, 8), rng.uniform(-25, 25)),
                top_scale=0.80, undercut=0.04, strata_step=0.06, top_crown=0.05, embed_bot=0.02,
            )
        else:
            bm_add_river_boulder(
                rock_bms[mi], c, rx, ry, rz, seed=sd, n_sides=9,
                tilt_deg=(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 180)),
                flat_top=0.84, embed_bot=0.02,
            )

    # C. Mid-Stream Tumbled Splitter Boulders (divide the cascade into lively organic chutes!)
    splitter_specs = [
        # Upper step divider rock (protrudes cleanly above upper fall at X ~ -0.14, Y ~ +0.44)
        ((-0.14,  0.46, 0.01), 0.34, 0.30, 1.06, 641, 3),
        # Lower step right-center divider boulder (splits lower cascade at X ~ +0.26, Y ~ -0.18)
        (( 0.28, -0.20, 0.01), 0.36, 0.32, 0.68, 642, 3),
        # Lower plunge wet stepping cobbles (organic river stones at downstream toe, Z ~ 0.16-0.24)
        ((-0.78, -0.94, 0.01), 0.26, 0.22, 0.20, 643, 3),
        (( 0.12, -1.04, 0.01), 0.24, 0.20, 0.18, 644, 3),
        (( 0.78, -0.98, 0.01), 0.28, 0.22, 0.22, 645, 3),
        ((-0.34, -0.82, 0.01), 0.20, 0.18, 0.16, 646, 2),
        (( 0.52, -0.78, 0.01), 0.22, 0.18, 0.17, 647, 2),
        # Outer dry shore pebbles tapering cleanly into the ground
        ((-1.92, -0.26, 0.01), 0.24, 0.20, 0.22, 648, 0),
        (( 1.90, -0.32, 0.01), 0.24, 0.20, 0.20, 649, 1),
        ((-1.64, -1.04, 0.01), 0.22, 0.18, 0.16, 650, 1),
        (( 1.60, -1.02, 0.01), 0.22, 0.18, 0.16, 651, 0),
    ]
    for c, rx, ry, rz, sd, mi in splitter_specs:
        bm_add_river_boulder(
            rock_bms[mi], c, rx, ry, rz, seed=sd, n_sides=8,
            tilt_deg=(rng.uniform(-9, 9), rng.uniform(-9, 9), rng.uniform(0, 180)),
            flat_top=0.82, embed_bot=0.02,
        )

    objs.append(make_bmesh_obj("RC_LimePale", bm_pale, mat_rock_pale, smooth=False))
    objs.append(make_bmesh_obj("RC_LimeMid", bm_mid, mat_rock_mid, smooth=False))
    objs.append(make_bmesh_obj("RC_LimeDeep", bm_deep, mat_rock_deep, smooth=False))
    objs.append(make_bmesh_obj("RC_LimeWet", bm_wet, mat_rock_wet, smooth=False))

    # 2. Lush River Moss Cushions & Delicate Sedge/Grass Tufts on Boulder Shoulders
    bm_md, bm_mo, bm_gr = bmesh.new(), bmesh.new(), bmesh.new()
    moss_pads = [
        (bm_mo, (-1.48,  0.66, 1.24), 0.44, 0.36, 0.060, 0.055, ( 4,  6,  10), 661),
        (bm_md, (-1.10,  0.76, 1.06), 0.30, 0.26, 0.050, 0.048, ( 5,  4,  -8), 662),
        (bm_mo, (-1.46, -0.02, 0.78), 0.38, 0.32, 0.055, 0.052, ( 6,  8,  15), 663),
        (bm_md, (-1.62, -0.56, 0.46), 0.32, 0.26, 0.048, 0.045, ( 5,  6, -12), 664),
        (bm_mo, ( 1.46,  0.62, 1.18), 0.42, 0.34, 0.060, 0.055, ( 4, -6, -12), 665),
        (bm_md, ( 1.08,  0.74, 1.02), 0.28, 0.24, 0.048, 0.045, ( 5, -5,   8), 666),
        (bm_mo, ( 1.44, -0.08, 0.74), 0.36, 0.30, 0.052, 0.048, ( 6, -7, -14), 667),
        (bm_md, ( 1.58, -0.60, 0.44), 0.30, 0.26, 0.046, 0.044, ( 5, -6,  12), 668),
        # Wet moss caps on the mid-stream splitter boulders!
        (bm_md, (-0.14,  0.46, 1.04), 0.22, 0.18, 0.042, 0.040, ( 4,  4,   0), 669),
        (bm_md, ( 0.28, -0.20, 0.66), 0.24, 0.20, 0.044, 0.042, ( 4, -4,   8), 670),
        (bm_mo, (-1.78,  0.22, 0.92), 0.32, 0.28, 0.050, 0.048, ( 6,  6,  18), 671),
        (bm_mo, ( 1.76,  0.18, 0.86), 0.30, 0.26, 0.048, 0.046, ( 6, -6, -18), 672),
    ]
    for bm_m, c, rx, ry, th, sk, tlt, sd in moss_pads:
        bm_add_turf_cushion(bm_m, c, rx, ry, thickness=th, skirt_drop=sk, seed=sd, n_sides=9, tilt_deg=tlt)

    tufts_rc = [
        ((-1.54,  0.68, 1.28), 0.95, 0),
        ((-1.78,  0.24, 0.95), 0.90, 1),
        ((-1.48, -0.04, 0.81), 0.85, 0),
        ((-1.64, -0.58, 0.48), 0.95, 1),
        ((-1.32, -0.90, 0.30), 0.80, 0),
        (( 1.50,  0.64, 1.22), 0.95, 0),
        (( 1.76,  0.20, 0.89), 0.90, 1),
        (( 1.46, -0.10, 0.77), 0.85, 0),
        (( 1.60, -0.62, 0.46), 0.95, 1),
        (( 1.28, -0.94, 0.28), 0.80, 0),
        ((-0.14,  0.48, 1.07), 0.65, 1),
        (( 0.28, -0.18, 0.69), 0.68, 1),
    ]
    for idx, (pt, sc, gi) in enumerate(tufts_rc):
        bm_add_grass_tuft(bm_mo if gi == 0 else bm_gr, pt, scale=sc, seed=680 + idx, n_blades=6)

    objs.append(make_bmesh_obj("RC_MossDeep", bm_md, mat_moss_deep, smooth=False))
    objs.append(make_bmesh_obj("RC_MossOlive", bm_mo, mat_moss_olive, smooth=False))
    objs.append(make_bmesh_obj("RC_RiverGrass", bm_gr, mat_grass, smooth=False))

    # 3. Natural Curved 2-Step Jade-Teal Cascade Water Surface (NO flat rectangular slab!)
    #    Flows seamlessly from upstream lip (Y=+1.08, Z=0.88) -> Step 1 drop -> Mid swirling pool
    #    (Y=+0.15..-0.12, Z=0.47) -> Step 2 drop -> Feathered plunge pool tapering cleanly to Z=0.01
    #    at Y=-1.18 inside the natural boulder channel!
    def cascade_water_pos(u, v):
        # Channel width narrows organically between bank boulders and flares slightly in pools
        # v=0 is upstream (+Y), v=1 is downstream (-Y)
        y = lerp(1.06, -1.16, v)
        half_w = 1.12 + 0.14 * math.sin(v * math.pi) - 0.10 * (v ** 2)
        # Organic wavy channel shoreline so edges tuck cleanly into bank boulders
        x_center = 0.04 * math.sin(v * 5.2)
        x = x_center + (u * 2.0 - 1.0) * half_w

        # Smooth 2-step waterfall elevation profile (sigmoidal parabolic lips!)
        # Step 1 drop centered around y = +0.44 (v ~ 0.28), Step 2 drop around y = -0.24 (v ~ 0.59)
        s1 = 1.0 / (1.0 + math.exp(-13.0 * (v - 0.27)))
        s2 = 1.0 / (1.0 + math.exp(-12.0 * (v - 0.60)))
        z = 0.90 - 0.42 * s1 - 0.44 * s2

        # Gentle organic downstream slope & feathering down to Z = 0.012 at downstream end
        if v > 0.78:
            t_end = (v - 0.78) / 0.22
            z = lerp(z, 0.012, t_end ** 1.3)
        # Gentle upstream back-taper so upstream edge tucks smoothly into upper river
        if v < 0.08:
            t_up = (0.08 - v) / 0.08
            z -= 0.08 * (t_up ** 1.6)

        # Natural flowing longitudinal ripples across the water surface
        ripple = 0.016 * math.sin(x * 8.5 + v * 10.0) * math.cos(v * 14.0)
        # Slight upward arch in fast chutes around splitter rocks
        chute_wave = 0.018 * math.sin(u * math.pi) * (math.exp(-((v - 0.27) / 0.09) ** 2) + math.exp(-((v - 0.60) / 0.10) ** 2))
        z = max(0.010, z + ripple + chute_wave)
        return Vector((x, y, z))

    bm_water = bmesh.new()
    bm_add_water_sheet(bm_water, nu=26, nv=28, pos_fn=cascade_water_pos, thickness=0.055, taper_ends=True, taper_sides=True)
    water_obj = make_bmesh_obj("RC_WaterCascade", bm_water, mat_water, smooth=True)

    # Hand-painted natural weathered alpine river water vertex color gradient!
    # Deep teal-jade (#1c6478) in pools/edges -> mid turquoise (#2c7f90) in chutes -> pale frothy tint over fall faces
    c_deep = hex_to_srgb("#1c6478")
    c_mid = hex_to_srgb("#2c7f90")
    c_aer = hex_to_srgb("#88c4d1")

    def rc_water_color(wp, wn):
        # Steep faces (low wn.z) are aerated cascading water; flat surfaces are deeper jade pools!
        steep = max(0.0, min(1.0, (0.94 - max(0.0, wn.z)) * 2.2))
        # Subtle longitudinal current streaks
        streak = 0.5 + 0.5 * math.sin(wp.x * 16.0 + math.sin(wp.y * 5.0) * 1.4)
        # Slightly deeper near banks (high |x|) and in plunge pools
        bank_d = min(1.0, abs(wp.x) / 1.22)
        c = lerp_rgb(c_mid, c_deep, 0.35 + 0.45 * bank_d)
        c = lerp_rgb(c, c_mid, steep * 0.65)
        c = lerp_rgb(c, c_aer, steep * (0.28 + 0.42 * streak))
        # Soft plunge aeration right below each step (y ~ +0.18 and y ~ -0.52)
        p1 = math.exp(-((wp.y - 0.20) / 0.16) ** 2) * (0.55 + 0.45 * streak)
        p2 = math.exp(-((wp.y + 0.52) / 0.20) ** 2) * (0.55 + 0.45 * streak)
        c = lerp_rgb(c, c_aer, min(0.55, (p1 + p2) * 0.45))
        return c

    paint_custom_vcol(water_obj, rc_water_color)
    objs.append(water_obj)

    # 4. Delicate Silky White-Water Foam Ribbons & Bubbly Plunge Froth (NO marshmallow blocks!)
    bm_foam = bmesh.new()

    # Step 1 cascade silky foam streaks (left & right chutes around upper splitter rock at X=-0.14)
    upper_chutes_u = [0.16, 0.24, 0.32, 0.56, 0.65, 0.74, 0.83]
    for ci, cu in enumerate(upper_chutes_u):
        pts, wds = [], []
        n_seg = 10
        for si in range(n_seg):
            t = si / float(n_seg - 1)
            v = lerp(0.18, 0.39, t)
            u_wob = cu + 0.015 * math.sin(t * 6.0 + ci * 1.7)
            pts.append(cascade_water_pos(u_wob, v))
            # Taper gracefully at top and bottom of ribbon
            env = math.sin(t * math.pi) ** 0.7
            wds.append(0.022 + 0.048 * env * (0.85 if ci % 2 == 0 else 1.15))
        bm_add_foam_ribbon(bm_foam, pts, wds, thick=0.016, normal_offset=0.014)

    # Step 2 cascade silky foam streaks (left main chute & right narrower chute around boulder at X=+0.28)
    lower_chutes_u = [0.15, 0.23, 0.31, 0.40, 0.48, 0.72, 0.80, 0.87]
    for ci, cu in enumerate(lower_chutes_u):
        pts, wds = [], []
        n_seg = 11
        for si in range(n_seg):
            t = si / float(n_seg - 1)
            v = lerp(0.50, 0.74, t)
            u_wob = cu + 0.016 * math.cos(t * 5.5 + ci * 2.1)
            pts.append(cascade_water_pos(u_wob, v))
            env = math.sin(t * math.pi) ** 0.7
            wds.append(0.022 + 0.052 * env * (0.90 if ci % 2 == 0 else 1.12))
        bm_add_foam_ribbon(bm_foam, pts, wds, thick=0.016, normal_offset=0.014)

    # Downstream feathered white-water foam ripples trailing into the river plane (v = 0.74..0.95)
    for ri, cu in enumerate([0.22, 0.38, 0.56, 0.76]):
        pts, wds = [], []
        for si in range(7):
            t = si / 6.0
            v = lerp(0.72, 0.94, t)
            u_wob = cu + 0.03 * math.sin(t * 4.5 + ri * 1.9)
            pts.append(cascade_water_pos(u_wob, v))
            wds.append(0.016 + 0.036 * math.sin(t * math.pi))
        bm_add_foam_ribbon(bm_foam, pts, wds, thick=0.012, normal_offset=0.010)

    # Bubbly low-profile plunge froth puffs at Step 1 splash (v ~ 0.38) & Step 2 splash (v ~ 0.72)
    for pi, pu in enumerate([0.17, 0.26, 0.34, 0.55, 0.66, 0.76, 0.84]):
        p = cascade_water_pos(pu, 0.38 + rng.uniform(-0.02, 0.02))
        bm_add_froth_puff(bm_foam, (p.x, p.y, p.z + 0.015), rng.uniform(0.09, 0.15), rng.uniform(0.07, 0.12), rng.uniform(0.035, 0.055), seed=700 + pi)

    for pi, pu in enumerate([0.16, 0.25, 0.35, 0.45, 0.54, 0.72, 0.81, 0.88]):
        p = cascade_water_pos(pu, 0.72 + rng.uniform(-0.025, 0.025))
        bm_add_froth_puff(bm_foam, (p.x, p.y, p.z + 0.012), rng.uniform(0.10, 0.17), rng.uniform(0.08, 0.13), rng.uniform(0.035, 0.058), seed=720 + pi)

    # Curved white-water eddy rings wrapping around downstream stepping stones
    for pi, (fx, fy, fz, frx, fry) in enumerate([
        (-0.62, -0.78, 0.04, 0.14, 0.07),
        (-0.18, -0.76, 0.04, 0.16, 0.08),
        ( 0.34, -0.82, 0.04, 0.14, 0.07),
        ( 0.72, -0.80, 0.04, 0.13, 0.07),
    ]):
        bm_add_froth_puff(bm_foam, (fx, fy, fz), frx, fry, 0.024, seed=740 + pi)

    foam_obj = make_bmesh_obj("RC_WaterFoam", bm_foam, mat_foam, smooth=True)
    paint_foam_vcol(foam_obj)
    objs.append(foam_obj)

    print_bbox("kit_river_cascade_falls", objs)
    export_and_verify_terrain("kit_river_cascade_falls", objs, mobile_target_tris=7500)


# ===========================================================================
# 3. kit_mill_waterfall_weir (~4.2u wide X, ~3.0u deep Y, ~1.45u tall)
#    Weathered mossy medieval stone watermill dam weir & dark-oak timber
#    mill-race sluice trough (concept_v2_06b) — NO boxy cyan slab!
# ===========================================================================

def build_kit_mill_waterfall_weir():
    clear_scene()
    rng = random.Random(303)
    objs = []

    # Weathered Pyrenean dressed limestone & wet river stone
    mat_stone_pale = make_pbr_mat("MW_LimePale", "#9f9583", roughness=0.86, mobile_mat_type=0)
    mat_stone_mid = make_pbr_mat("MW_LimeMid", "#8b8374", roughness=0.88, mobile_mat_type=0)
    mat_stone_deep = make_pbr_mat("MW_LimeDeep", "#756e62", roughness=0.90, mobile_mat_type=0)
    mat_stone_wet = make_pbr_mat("MW_LimeWet", "#56534a", roughness=0.72, coat=0.14, mobile_mat_type=0)
    mat_moss_deep = make_pbr_mat("MW_MossDeep", "#41592d", roughness=0.88, mobile_mat_type=0)
    mat_moss_olive = make_pbr_mat("MW_MossOlive", "#5d6c37", roughness=0.88, mobile_mat_type=0)
    mat_grass = make_pbr_mat("MW_RiverGrass", "#75793e", roughness=0.86, mobile_mat_type=0)

    # Weathered dark-oak timber mill-race sluice & wrought iron
    mat_oak_dark = make_pbr_mat("MW_OakDark", "#4a3726", roughness=0.86, mobile_mat_type=0)
    mat_oak_damp = make_pbr_mat("MW_OakDamp", "#35271a", roughness=0.88, mobile_mat_type=0)
    mat_oak_light = make_pbr_mat("MW_OakLight", "#624b35", roughness=0.84, mobile_mat_type=0)
    mat_iron = make_pbr_mat("MW_Iron", "#36383b", metallic=0.72, roughness=0.45, mobile_mat_type=1)

    # Natural weathered alpine jade-teal river water (NO neon cyan!)
    mat_water = make_pbr_mat("MW_WaterJade", "#1d687b", roughness=0.15, coat=0.44, specular=0.58, alpha=1.0, mobile_mat_type=4)
    mat_foam = make_pbr_mat("MW_WaterFoam", "#dceef2", roughness=0.66, mobile_mat_type=0)

    bm_sp, bm_sm, bm_sd, bm_sw = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    stone_bms = [bm_sp, bm_sm, bm_sd, bm_sw]

    # -----------------------------------------------------------------------
    # 1. Weathered Mossy Dressed-Stone Dam Weir (X ~ -2.02 to +0.86, Y ~ -0.35 to +1.36)
    #    Built with battered (slightly tapered) masonry core + individually dressed coursed ashlar
    #    blocks + worn coping flagstones + mossy bank boulders tapering organically to Z=0!
    # -----------------------------------------------------------------------
    # Solid inner masonry cores (recessed slightly behind dressed ashlar so mortar seams read crisply!)
    # Left abutment pier (X ~ -1.86..-1.12)
    bm_add_chamfer_box(bm_sd, (-1.46, 0.56, 0.58), (0.68, 1.38, 1.12), bevel=0.03)
    # Right weir pier between spillway & timber sluice (X ~ +0.32..+0.82)
    bm_add_chamfer_box(bm_sd, ( 0.56, 0.56, 0.58), (0.50, 1.38, 1.12), bevel=0.03)
    # Central spillway weir body (lower crest at Z ~ 0.92, battered downstream face!)
    bm_add_chamfer_box(bm_sw, (-0.42, 0.58, 0.44), (1.42, 1.24, 0.86), bevel=0.03)
    # Stepped stone apron footing at base of spillway (submerged look under cascade, tapers to Z=0!)
    bm_add_chamfer_box(bm_sw, (-0.42, -0.14, 0.16), (1.40, 0.48, 0.30), bevel=0.03)

    # Individually laid weathered ashlar stone courses on ALL exposed sides (front, outer left, inner cheeks, back)
    courses_z = [0.14, 0.34, 0.54, 0.74, 0.94, 1.12]
    for ci, cz in enumerate(courses_z):
        # Wet darker stones on lowest 2 courses!
        def pick_bm(idx_s):
            if ci == 0:
                return bm_sw
            if ci == 1 and (idx_s % 2 == 0):
                return bm_sw
            return stone_bms[(ci + idx_s) % 3]

        # A. Front (-Y) face of left abutment pier (slight batter: steps back 0.02 per course!)
        fy = -0.16 + ci * 0.018
        xs_l = [-1.72, -1.42, -1.18] if ci % 2 == 0 else [-1.64, -1.32, -1.14]
        ws_l = [0.29, 0.28, 0.22] if ci % 2 == 0 else [0.34, 0.28, 0.16]
        for bi, (bx, bw) in enumerate(zip(xs_l, ws_l)):
            bm_add_chamfer_box(
                pick_bm(bi), (bx, fy, cz), (bw, 0.24, 0.188),
                rot_deg(rng.uniform(-1.2, 1.2), rng.uniform(-1.0, 1.0), rng.uniform(-1.8, 1.8)),
                bevel=0.016,
            )

        # B. Front (-Y) face of right weir pier
        xs_r = [0.40, 0.68] if ci % 2 == 0 else [0.46, 0.74]
        ws_r = [0.26, 0.26] if ci % 2 == 0 else [0.30, 0.20]
        for bi, (bx, bw) in enumerate(zip(xs_r, ws_r)):
            bm_add_chamfer_box(
                pick_bm(bi + 3), (bx, fy, cz), (bw, 0.24, 0.188),
                rot_deg(rng.uniform(-1.2, 1.2), rng.uniform(-1.0, 1.0), rng.uniform(-1.8, 1.8)),
                bevel=0.016,
            )

        # C. Inner spillway cheek walls (facing the waterfall!)
        ys_side = [-0.04, 0.26, 0.56, 0.86, 1.14] if ci % 2 == 0 else [0.10, 0.40, 0.70, 1.00, 1.22]
        for bi, by in enumerate(ys_side):
            # Left cheek (X ~ -1.12)
            bm_add_chamfer_box(
                bm_sw if ci < 3 else pick_bm(bi), (-1.11, by, cz), (0.20, 0.28, 0.188),
                rot_deg(0, rng.uniform(-1.2, 1.2), rng.uniform(-1.5, 1.5)), bevel=0.015,
            )
            # Right cheek (X ~ +0.30)
            bm_add_chamfer_box(
                bm_sw if ci < 3 else pick_bm(bi + 2), (0.31, by, cz), (0.20, 0.28, 0.188),
                rot_deg(0, rng.uniform(-1.2, 1.2), rng.uniform(-1.5, 1.5)), bevel=0.015,
            )
            # Outer right flank facing timber sluice (X ~ +0.80)
            bm_add_chamfer_box(
                pick_bm(bi + 1), (0.79, by, cz), (0.20, 0.28, 0.188),
                rot_deg(0, rng.uniform(-1.2, 1.2), rng.uniform(-1.5, 1.5)), bevel=0.015,
            )
            # Outer left flank (X ~ -1.80)
            bm_add_chamfer_box(
                pick_bm(bi + 4), (-1.79, by, cz), (0.20, 0.28, 0.188),
                rot_deg(0, rng.uniform(-1.2, 1.2), rng.uniform(-1.5, 1.5)), bevel=0.015,
            )

        # D. Upstream back (+Y) masonry piers so back 3/4 view looks 100% crafted (Y ~ +1.28)
        by_back = 1.27 - ci * 0.014
        for bi, bx in enumerate([-1.66, -1.34, 0.44, 0.70]):
            bm_add_chamfer_box(
                pick_bm(bi + 5), (bx, by_back, cz), (0.30, 0.22, 0.188),
                rot_deg(0, 0, rng.uniform(-1.6, 1.6)), bevel=0.015,
            )

        # E. Spillway stepped overflow face (for courses below spillway crest Z <= 0.88)
        if ci <= 3:
            sy = -0.14 + ci * 0.075
            for bi, bx in enumerate([-0.90, -0.58, -0.26, 0.06]):
                bm_add_chamfer_box(
                    bm_sw, (bx, sy, cz), (0.31, 0.24, 0.188),
                    rot_deg(rng.uniform(-1.5, 1.5), 0, rng.uniform(-1.5, 1.5)), bevel=0.018,
                )

    # Heavy weathered coping flagstones crowning left & right weir piers (Z ~ 1.24)
    for bi, by in enumerate([0.00, 0.36, 0.72, 1.08]):
        bm_add_chamfer_box(
            stone_bms[bi % 2], (-1.46, by, 1.25), (0.80, 0.35, 0.105),
            rot_deg(rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2)), bevel=0.022,
        )
        bm_add_chamfer_box(
            stone_bms[(bi + 1) % 2], (0.56, by, 1.25), (0.62, 0.35, 0.105),
            rot_deg(rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2)), bevel=0.022,
        )
    # Worn rounded limestone sill stones along the spillway weir crest (Y ~ +0.16, Z ~ 0.90)
    for bi, bx in enumerate([-0.88, -0.56, -0.24, 0.08]):
        bm_add_chamfer_box(
            bm_sw if bi % 2 == 0 else bm_sd, (bx, 0.16, 0.88), (0.32, 0.32, 0.12),
            rot_deg(4.0, 0, rng.uniform(-1.5, 1.5)), bevel=0.028,
        )

    # -----------------------------------------------------------------------
    # 2. Organic Tapered Riverbank Boulders & Plunge Cobbles (NO rectangular slab!)
    #    Wraps the left abutment, upstream shoulder, and plunge pool edges cleanly down to Z=0!
    # -----------------------------------------------------------------------
    bank_boulders = [
        # Left outer riverbank buttress tapering smoothly down to Z=0 on X ~ -2.05
        ((-1.98,  0.48, 0.01), 0.38, 0.44, 0.76, 801, 1),
        ((-2.02, -0.10, 0.01), 0.36, 0.38, 0.56, 802, 2),
        ((-1.86,  1.06, 0.01), 0.38, 0.34, 0.62, 803, 0),
        ((-1.68, -0.58, 0.01), 0.42, 0.36, 0.48, 804, 1),
        ((-1.32, -0.92, 0.01), 0.38, 0.32, 0.34, 805, 3),
        ((-1.78, -1.04, 0.01), 0.28, 0.24, 0.22, 806, 0),
        # Upstream sloped riverbed stones behind the weir (Y ~ +1.36, tapering smoothly into river!)
        ((-0.82,  1.36, 0.01), 0.44, 0.26, 0.58, 807, 3),
        ((-0.24,  1.38, 0.01), 0.46, 0.26, 0.60, 808, 3),
        (( 0.22,  1.34, 0.01), 0.38, 0.24, 0.56, 809, 2),
        # Downstream plunge pool wet river cobbles (framing the frothy splash naturally!)
        ((-0.98, -1.06, 0.01), 0.26, 0.22, 0.22, 810, 3),
        ((-0.44, -1.24, 0.01), 0.24, 0.20, 0.17, 811, 3),
        (( 0.16, -1.16, 0.01), 0.28, 0.22, 0.21, 812, 3),
        (( 0.62, -0.68, 0.01), 0.32, 0.28, 0.34, 813, 3),
        (( 0.64, -1.12, 0.01), 0.26, 0.22, 0.20, 814, 2),
        # Right shore cobbles framing the mill-race plunge pool (X ~ +1.85..+2.05)
        (( 1.94, -0.94, 0.01), 0.28, 0.24, 0.24, 815, 1),
        (( 1.66, -1.32, 0.01), 0.24, 0.20, 0.18, 816, 3),
        (( 1.08, -1.36, 0.01), 0.24, 0.20, 0.18, 817, 3),
        (( 1.92,  0.96, 0.01), 0.30, 0.28, 0.36, 818, 2),
    ]
    for c, rx, ry, rz, sd, mi in bank_boulders:
        bm_add_river_boulder(
            stone_bms[mi], c, rx, ry, rz, seed=sd, n_sides=8,
            tilt_deg=(rng.uniform(-7, 7), rng.uniform(-7, 7), rng.uniform(0, 180)),
            flat_top=0.84, embed_bot=0.02,
        )

    # Stone footing pads cleanly grounding the timber mill-race trestle posts at Z = 0
    post_ys = [1.10, 0.26, -0.60]
    for py_i, py in enumerate(post_ys):
        for px_i, px in enumerate([1.04, 1.72]):
            bm_add_chamfer_box(
                bm_sw if py < 0 else bm_sd, (px, py, 0.11), (0.24, 0.24, 0.22),
                rot_deg(0, 0, rng.uniform(-4, 4)), bevel=0.024,
            )

    objs.append(make_bmesh_obj("MW_LimePale", bm_sp, mat_stone_pale, smooth=False))
    objs.append(make_bmesh_obj("MW_LimeMid", bm_sm, mat_stone_mid, smooth=False))
    objs.append(make_bmesh_obj("MW_LimeDeep", bm_sd, mat_stone_deep, smooth=False))
    objs.append(make_bmesh_obj("MW_LimeWet", bm_sw, mat_stone_wet, smooth=False))

    # -----------------------------------------------------------------------
    # 3. Dark-Oak Timber Mill-Race Sluice Trough & Trestle Frame (Right side: X ~ +0.96..+1.82)
    #    Slopes gently downstream from Z=1.08 (upstream Y=+1.36) to Z=0.92 (spout Y=-1.12)
    # -----------------------------------------------------------------------
    bm_od, bm_odamp, bm_ol, bm_ir = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()

    flume_xc = 1.38
    flume_w = 0.72
    flume_y0 = 1.36   # upstream intake
    flume_y1 = -1.12  # downstream cantilevered spout
    flume_z0 = 1.04   # floor Z at upstream
    flume_z1 = 0.90   # floor Z at downstream spout
    flume_len = flume_y0 - flume_y1
    slope_deg = math.degrees(math.atan2(flume_z0 - flume_z1, flume_len))  # ~3.2 deg

    def flume_z(y):
        t = (flume_y0 - y) / flume_len
        return lerp(flume_z0, flume_z1, t)

    # A. Heavy timber trestle bents (3 sturdy bents with X-bracing & cross-bearers)
    for bi, py in enumerate(post_ys):
        fz = flume_z(py)
        z_top = fz - 0.04
        # Vertical oak posts resting squarely on stone pad footings (Z=0.18 -> z_top)
        bm_add_beam_between(bm_odamp, (1.04, py, 0.16), (1.04, py, z_top), 0.115, 0.115)
        bm_add_beam_between(bm_odamp, (1.72, py, 0.16), (1.72, py, z_top), 0.115, 0.115)
        # Cross-bearer beam supporting flume bed
        bm_add_chamfer_box(bm_od, (flume_xc, py, z_top - 0.03), (0.94, 0.13, 0.11), bevel=0.012)
        # Diagonal timber X-bracing between left & right posts
        bm_add_beam_between(bm_od, (1.06, py, 0.28), (1.70, py, z_top - 0.10), 0.068, 0.068)
        bm_add_beam_between(bm_od, (1.70, py, 0.28), (1.06, py, z_top - 0.10), 0.068, 0.068)
        # Angled knee braces under outer lip
        bm_add_beam_between(bm_od, (1.04, py, z_top - 0.28), (0.96, py, z_top + 0.24), 0.062, 0.062)
        bm_add_beam_between(bm_od, (1.72, py, z_top - 0.28), (1.80, py, z_top + 0.24), 0.062, 0.062)

    # Longitudinal stringer rails tying the 3 bents together
    for sx in (1.04, 1.72):
        bm_add_beam_between(bm_od, (sx, post_ys[0], 0.56), (sx, post_ys[-1], 0.50), 0.072, 0.072)
        bm_add_beam_between(bm_odamp, (sx, flume_y0 - 0.05, flume_z0 - 0.06), (sx, flume_y1 + 0.16, flume_z1 - 0.05), 0.095, 0.095)

    # B. Flume trough floor planks (5 lengthwise weathered oak boards)
    mid_y = (flume_y0 + flume_y1) * 0.5
    mid_z = (flume_z0 + flume_z1) * 0.5
    for pi in range(5):
        px = flume_xc - 0.29 + pi * 0.145
        bm_add_chamfer_box(
            bm_odamp if (1 <= pi <= 3) else bm_od,
            (px, mid_y, mid_z),
            (0.138, flume_len, 0.055),
            rot_deg(-slope_deg, 0, 0),
            bevel=0.008,
        )

    # C. Flume side walls (3 stacked horizontal oak planks on each side + weathered top cap rail)
    for side in (-1.0, 1.0):
        sx = flume_xc + side * (flume_w * 0.5)
        for plank_i, dz_p in enumerate([0.10, 0.22, 0.34]):
            bm_add_chamfer_box(
                bm_odamp if plank_i == 0 else bm_od,
                (sx, mid_y, mid_z + dz_p),
                (0.065, flume_len, 0.112),
                rot_deg(-slope_deg, 0, 0),
                bevel=0.009,
            )
        # Sun-bleached dry top rail capping each trough wall
        bm_add_chamfer_box(
            bm_ol,
            (sx, mid_y, mid_z + 0.415),
            (0.092, flume_len + 0.04, 0.048),
            rot_deg(-slope_deg, 0, 0),
            bevel=0.010,
        )

    # Vertical exterior wooden U-rib cleats + wrought-iron tie straps along the flume
    for ry_pos in [1.10, 0.55, 0.00, -0.55, -0.96]:
        fz = flume_z(ry_pos)
        for side in (-1.0, 1.0):
            sx = flume_xc + side * (flume_w * 0.5 + 0.042)
            bm_add_chamfer_box(bm_od, (sx, ry_pos, fz + 0.20), (0.048, 0.078, 0.42), bevel=0.007)
            # Forged iron bracket strap wrapping cleat corner
            bm_add_chamfer_box(bm_ir, (sx + side * 0.016, ry_pos, fz + 0.06), (0.026, 0.090, 0.044), bevel=0.004)
            bm_add_chamfer_box(bm_ir, (sx + side * 0.016, ry_pos, fz + 0.34), (0.026, 0.090, 0.044), bevel=0.004)

    # D. Authentic Medieval Wooden Sluice Control Gate (near upstream intake at Y = +0.76, Z up to 1.44!)
    gy = 0.76
    gz = flume_z(gy)
    for side in (-1.0, 1.0):
        sx = flume_xc + side * (flume_w * 0.5 + 0.02)
        bm_add_chamfer_box(bm_od, (sx, gy, gz + 0.38), (0.088, 0.095, 0.76), bevel=0.010)
    # Crosshead beam crowning the sluice gate (Z ~ 1.44 -> defines charming silhouette!)
    bm_add_chamfer_box(bm_ol, (flume_xc, gy, gz + 0.74), (flume_w + 0.26, 0.11, 0.095), bevel=0.012)
    # Partially raised sluice paddle board (allowing lively water underneath!)
    bm_add_chamfer_box(bm_odamp, (flume_xc, gy, gz + 0.36), (flume_w - 0.05, 0.045, 0.32), bevel=0.008)
    # Wrought-iron toothed lifting stem + crank wheel on top of crosshead
    bm_add_chamfer_box(bm_ir, (flume_xc, gy, gz + 0.58), (0.048, 0.048, 0.46), bevel=0.005)
    bm_add_chamfer_box(bm_ir, (flume_xc, gy, gz + 0.26), (flume_w - 0.08, 0.062, 0.036), bevel=0.004)
    bm_add_cyl_between(bm_ir, (flume_xc + 0.04, gy, gz + 0.75), (flume_xc + 0.26, gy, gz + 0.75), 0.020, 0.020, segs=8)
    bm_add_cyl_between(bm_ir, (flume_xc + 0.26, gy, gz + 0.75), (flume_xc + 0.26, gy - 0.11, gz + 0.82), 0.018, 0.018, segs=8)

    # Heavy timber walkway plank spanning the back pier onto the weir wall (charming storytelling detail!)
    bm_add_chamfer_box(bm_ol, (0.88, 0.88, 1.32), (0.68, 0.28, 0.055), rot_deg(0, -4, 3), bevel=0.008)

    objs.append(make_bmesh_obj("MW_OakDark", bm_od, mat_oak_dark, smooth=False))
    objs.append(make_bmesh_obj("MW_OakDamp", bm_odamp, mat_oak_damp, smooth=False))
    objs.append(make_bmesh_obj("MW_OakLight", bm_ol, mat_oak_light, smooth=False))
    objs.append(make_bmesh_obj("MW_Iron", bm_ir, mat_iron, smooth=False))

    # -----------------------------------------------------------------------
    # 4. Natural Creeping River Moss & Grass Tufts (hugging coping joints & wet stones!)
    # -----------------------------------------------------------------------
    bm_md, bm_mo, bm_gr = bmesh.new(), bmesh.new(), bmesh.new()
    moss_mw = [
        # Moss draped naturally over left & right coping stones
        (bm_mo, (-1.62,  0.22, 1.30), 0.30, 0.28, 0.048, 0.046, ( 3,  4,  10), 821),
        (bm_md, (-1.34,  0.88, 1.30), 0.28, 0.26, 0.044, 0.042, ( 2,  5, -14), 822),
        (bm_md, (-1.20, -0.02, 1.29), 0.22, 0.20, 0.042, 0.048, ( 5, -4,   6), 823),
        (bm_mo, ( 0.56,  0.26, 1.30), 0.26, 0.24, 0.045, 0.044, ( 3, -4, -10), 824),
        (bm_md, ( 0.44, -0.02, 1.29), 0.20, 0.18, 0.040, 0.045, ( 6,  4,  12), 825),
        # Moss on left outer bank boulders
        (bm_mo, (-1.98,  0.48, 0.76), 0.28, 0.30, 0.048, 0.046, ( 5,  8,  15), 826),
        (bm_md, (-1.68, -0.58, 0.48), 0.30, 0.24, 0.044, 0.042, ( 6,  6, -12), 827),
        (bm_md, (-1.32, -0.92, 0.34), 0.26, 0.20, 0.038, 0.038, ( 4,  5,   8), 828),
        (bm_md, ( 0.62, -0.68, 0.34), 0.22, 0.20, 0.038, 0.038, ( 4, -5, -10), 829),
        (bm_mo, ( 1.92,  0.96, 0.36), 0.22, 0.20, 0.040, 0.038, ( 4, -6,  14), 830),
    ]
    for bm_m, c, rx, ry, th, sk, tlt, sd in moss_mw:
        bm_add_turf_cushion(bm_m, c, rx, ry, thickness=th, skirt_drop=sk, seed=sd, n_sides=9, tilt_deg=tlt)

    tufts_mw = [
        ((-1.68,  0.26, 1.33), 0.85, 0),
        ((-1.36,  0.94, 1.33), 0.80, 1),
        (( 0.60,  0.24, 1.33), 0.80, 0),
        ((-2.02,  0.44, 0.78), 0.95, 1),
        ((-1.72, -0.58, 0.50), 0.90, 0),
        ((-1.38, -0.94, 0.35), 0.85, 1),
        (( 0.66, -0.68, 0.35), 0.80, 0),
        (( 1.94, -0.92, 0.24), 0.85, 1),
        (( 1.92,  0.98, 0.38), 0.90, 0),
    ]
    for idx, (pt, sc, gi) in enumerate(tufts_mw):
        bm_add_grass_tuft(bm_mo if gi == 0 else bm_gr, pt, scale=sc, seed=840 + idx, n_blades=6)

    objs.append(make_bmesh_obj("MW_MossDeep", bm_md, mat_moss_deep, smooth=False))
    objs.append(make_bmesh_obj("MW_MossOlive", bm_mo, mat_moss_olive, smooth=False))
    objs.append(make_bmesh_obj("MW_RiverGrass", bm_gr, mat_grass, smooth=False))

    # -----------------------------------------------------------------------
    # 5. Natural Weathered Jade-Teal Water Cascades (Main Weir + Mill-Race Flume)
    #    ZERO neon cyan! ZERO rectangular bottom slab! Feathers organically into Z=0.01!
    # -----------------------------------------------------------------------
    bm_water = bmesh.new()

    # A. Main Weir Overflow Sheet (X ~ -1.04 to +0.24, Y ~ +1.28 down over lip Y=+0.08 to plunge Y=-1.18)
    def weir_water_pos(u, v):
        # v=0 upstream (+1.26), v=0.45 weir crest (+0.08), v=0.68 plunge foot (-0.54), v=1.0 feathered toe (-1.18)
        y = lerp(1.26, -1.18, v)
        # Slight natural lateral flare in plunge pool, snug between stone cheeks upstream
        flare = 0.18 * max(0.0, (v - 0.55) / 0.45) ** 1.1
        # Organic curved toe taper so downstream end is rounded, NEVER square!
        u_cent = (u - 0.5) * 2.0  # -1..1
        if v > 0.72:
            t_toe = (v - 0.72) / 0.28
            y += 0.22 * (u_cent ** 2) * t_toe  # rounds outer corners inward!
        half_w = 0.62 + flare * (1.0 - 0.25 * max(0.0, (v - 0.80) / 0.20))
        x = -0.40 + u_cent * half_w

        # Smooth sigmoidal drop over the worn mossy weir lip (v ~ 0.53)
        drop = 1.0 / (1.0 + math.exp(-15.0 * (v - 0.53)))
        z = 0.96 - 0.92 * drop

        # Feather gently to Z = 0.012 at downstream plunge rim so it merges invisibly with river!
        if v > 0.76:
            t_end = (v - 0.76) / 0.24
            z = lerp(z, 0.012, t_end ** 1.25)
        if v < 0.06:
            z -= 0.06 * ((0.06 - v) / 0.06) ** 1.5

        ripple = 0.014 * math.sin(x * 9.5 + v * 12.0) * math.cos(v * 11.0)
        z = max(0.010, z + ripple)
        return Vector((x, y, z))

    bm_add_water_sheet(bm_water, nu=22, nv=26, pos_fn=weir_water_pos, thickness=0.052, taper_ends=True, taper_sides=True)

    # B. Mill-Race Sluice Channel & Arching Spout Jet (X ~ +1.07..+1.69, Y ~ +1.34 -> -1.12 -> splash -1.46)
    def sluice_water_pos(u, v):
        # v in [0..0.72]: flowing briskly inside oak trough; v in [0.72..1.0]: arching waterfall jet into plunge!
        u_cent = (u - 0.5) * 2.0
        if v <= 0.72:
            t = v / 0.72
            y = lerp(1.34, -1.10, t)
            z_base = flume_z(y) + 0.16
            half_w = 0.30
            rip = 0.010 * math.sin(t * 20.0 + u * 6.0)
            return Vector((flume_xc + u_cent * half_w, y, z_base + rip))
        else:
            t = (v - 0.72) / 0.28  # 0 at spout lip -> 1 at plunge pool base
            # Parabolic free-fall arc out of wooden spout!
            y = -1.10 - 0.34 * t
            z_lip = flume_z(-1.10) + 0.16
            z = z_lip * (1.0 - t ** 1.85) + 0.012 * (t ** 1.85)
            # Narrows slightly in mid-air then flares smoothly at splash toe
            half_w = 0.30 * (1.0 - 0.14 * math.sin(t * math.pi)) + 0.14 * (t ** 2.2)
            # Round the splash footprint nicely
            y += 0.08 * (u_cent ** 2) * (t ** 2)
            rip = 0.012 * math.sin(u * 12.0 + t * 8.0) * math.sin(t * math.pi)
            return Vector((flume_xc + u_cent * half_w, y, max(0.010, z + rip)))

    bm_add_water_sheet(bm_water, nu=14, nv=24, pos_fn=sluice_water_pos, thickness=0.044, taper_ends=True, taper_sides=True)

    water_obj = make_bmesh_obj("MW_WaterJade", bm_water, mat_water, smooth=True)

    # Hand-painted weathered alpine river water vertex color gradient (#1c6478 -> #1d687b -> #2c7f90 -> aerated #8ac5d2)
    c_deep = hex_to_srgb("#1c6478")
    c_jade = hex_to_srgb("#1d687b")
    c_mid = hex_to_srgb("#2c7f90")
    c_aer = hex_to_srgb("#8ac5d2")

    def mw_water_color(wp, wn):
        steep = max(0.0, min(1.0, (0.94 - max(0.0, wn.z)) * 2.2))
        streak = 0.5 + 0.5 * math.sin(wp.x * 18.0 + math.cos(wp.y * 6.0) * 1.3)
        # Deep jade behind weir & inside dark oak trough; livelier turquoise-jade over cascade!
        c = lerp_rgb(c_deep, c_jade, 0.55)
        c = lerp_rgb(c, c_mid, steep * 0.72)
        c = lerp_rgb(c, c_aer, steep * (0.30 + 0.44 * streak))
        # Plunge aeration right at main weir foot (y ~ -0.54) and sluice jet splash (y ~ -1.36)
        p_weir = math.exp(-((wp.y + 0.56) / 0.22) ** 2) * (1.0 if wp.x < 0.45 else 0.0)
        p_sluice = math.exp(-((wp.y + 1.34) / 0.18) ** 2) * (1.0 if wp.x > 0.75 else 0.0)
        c = lerp_rgb(c, c_aer, min(0.58, (p_weir + p_sluice) * (0.42 + 0.35 * streak)))
        return c

    paint_custom_vcol(water_obj, mw_water_color)
    objs.append(water_obj)

    # -----------------------------------------------------------------------
    # 6. Delicate Silky White-Water Foam Ribbons & Organic Bubbly Plunge Froth
    # -----------------------------------------------------------------------
    bm_foam = bmesh.new()

    # Main weir silky waterfall streaks (7 graceful tapered ribbons over the weir cascade)
    for ci, cu in enumerate([0.12, 0.24, 0.36, 0.49, 0.62, 0.75, 0.87]):
        pts, wds = [], []
        for si in range(12):
            t = si / 11.0
            v = lerp(0.43, 0.72, t)
            u_wob = cu + 0.015 * math.sin(t * 5.0 + ci * 1.8)
            pts.append(weir_water_pos(u_wob, v))
            env = math.sin(t * math.pi) ** 0.72
            wds.append(0.020 + 0.048 * env * (0.85 if ci % 2 == 0 else 1.15))
        bm_add_foam_ribbon(bm_foam, pts, wds, thick=0.015, normal_offset=0.014)

    # Downstream swirling foam wakes tapering cleanly into the river plane
    for ri, cu in enumerate([0.20, 0.42, 0.64, 0.82]):
        pts, wds = [], []
        for si in range(7):
            t = si / 6.0
            v = lerp(0.70, 0.94, t)
            u_wob = cu + 0.03 * math.sin(t * 4.2 + ri * 2.1)
            pts.append(weir_water_pos(u_wob, v))
            wds.append(0.015 + 0.034 * math.sin(t * math.pi))
        bm_add_foam_ribbon(bm_foam, pts, wds, thick=0.012, normal_offset=0.010)

    # Bubbly plunge froth clusters at foot of main weir (v ~ 0.68)
    for pi, pu in enumerate([0.10, 0.22, 0.35, 0.48, 0.60, 0.74, 0.88]):
        p = weir_water_pos(pu, 0.68 + rng.uniform(-0.02, 0.02))
        bm_add_froth_puff(bm_foam, (p.x, p.y, p.z + 0.014), rng.uniform(0.10, 0.16), rng.uniform(0.08, 0.13), rng.uniform(0.038, 0.060), seed=860 + pi)

    # Mill-race sluice jet white-water foam streaks (4 lively ribbons arching out the wooden spout!)
    for ci, cu in enumerate([0.20, 0.40, 0.60, 0.80]):
        pts, wds = [], []
        for si in range(10):
            t = si / 9.0
            v = lerp(0.68, 0.98, t)
            pts.append(sluice_water_pos(cu, v))
            env = math.sin(t * math.pi) ** 0.72
            wds.append(0.016 + 0.036 * env)
        bm_add_foam_ribbon(bm_foam, pts, wds, thick=0.014, normal_offset=0.013)

    # Frothy splashing collar around the mill-race plunge pool (Z ~ 0.02..0.06)
    for pi, pu in enumerate([0.16, 0.38, 0.62, 0.84]):
        p = sluice_water_pos(pu, 0.96)
        bm_add_froth_puff(bm_foam, (p.x, p.y - 0.02, 0.032), rng.uniform(0.09, 0.14), rng.uniform(0.08, 0.12), rng.uniform(0.032, 0.052), seed=880 + pi)

    # Subtle upstream aeration riffle right under the wooden sluice gate paddle!
    for pi, px in enumerate([1.18, 1.38, 1.58]):
        bm_add_froth_puff(bm_foam, (px, gy - 0.08, gz + 0.17), 0.08, 0.06, 0.020, seed=890 + pi)

    foam_obj = make_bmesh_obj("MW_WaterFoam", bm_foam, mat_foam, smooth=True)
    paint_foam_vcol(foam_obj)
    objs.append(foam_obj)

    print_bbox("kit_mill_waterfall_weir", objs)
    export_and_verify_terrain("kit_mill_waterfall_weir", objs, mobile_target_tris=7500)


# ===========================================================================
# MAIN ENTRYPOINT
# ===========================================================================

def main():
    builders = [
        ("terrain_boulder_outcrop", build_terrain_boulder_outcrop),
        ("kit_river_cascade_falls", build_kit_river_cascade_falls),
        ("kit_mill_waterfall_weir", build_kit_mill_waterfall_weir),
    ]
    for tid, fn in builders:
        print(f"\n{'=' * 72}\n[RESCULPT] Building {tid}...\n{'=' * 72}")
        fn()
    print("\n[RESCULPT] All 3 Pyrenean limestone & river-waterfall terrain models exported & verified!")


if __name__ == "__main__":
    main()
