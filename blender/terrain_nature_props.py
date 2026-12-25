"""
MONTAILLOU TABLETOP RPG — Modular 3D Nature, Road & Dungeon Terrain Props (Blender 5.2.1)

Builds, exports (.glb + WebGL2 mobile .json), and renders 4-angle studio QA sheets for:
  1. terrain_pine_cluster  — Pyrenean Alpine Pine & Boulder Cluster (~2.2x2.0, H ~3.3)
  2. terrain_oak_wheat     — Countryside Oak Tree, Dry-Stone Wall & Wheat Patch (~2.2x2.0, H ~2.9)
  3. terrain_road_signpost — Crossroads Signpost, Hanging Lantern & Mile-Cairn (~1.0x1.0, H ~2.1)
  4. terrain_mine_entrance — Abandoned Roman Silver Mine Portal (~3.2x2.0, H ~2.7)

Scale: 1.0 Blender unit = 1 tactical tile (hero height ~1.65–1.85 units).
All pieces grounded cleanly at Z=0 with hand-painted tabletop wash/drybrush/AO.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from fantasy_shared import (
    add_faceted_box,
    add_faceted_cylinder,
    add_sphere_part,
    clear_scene,
    export_and_verify_terrain,
    link_obj,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
    set_smooth,
    solidify_and_apply,
)


# ---------------------------------------------------------------------------
# Shared Handcrafted Sculpting Helpers
# ---------------------------------------------------------------------------

def add_craggy_rock(name, center, radii, mat, rot_mat3=None, seed=1, subdivs=2, strata=0.18, flat_base=True, sink=0.0):
    """
    Sculpt a crisp, faceted Pyrenean limestone/slate boulder or cliff crag with planar rock
    cleavage and stratified ridges (NEVER a smooth stretched sphere!).
    """
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)

    # Random cleavage plane directions for authentic angular fractured rock facets
    planes = []
    for _ in range(5):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 1.0))).normalized()
        cut = rng.uniform(0.62, 0.88)
        planes.append((d, cut))

    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    p3 = rng.uniform(0, 6.28)

    for v in bm.verts:
        p = v.co.copy()
        # Directional cleavage flattening
        for d, cut in planes:
            proj = p.dot(d)
            if proj > cut:
                p -= d * ((proj - cut) * 0.72)
        # Stratified ridge displacement
        n1 = math.sin(p.x * 4.3 + p1) * math.cos(p.y * 3.9 + p2)
        n2 = math.sin(p.z * 7.5 + p.x * 2.4 + p3) * strata
        disp = 1.0 + 0.16 * n1 + n2
        p *= disp

        # Scale to target radii
        p.x *= radii[0]
        p.y *= radii[1]
        if flat_base:
            # Grounded rock sits cleanly on Z=0 (minus optional sink)
            z_norm = max(0.0, p.z * 0.5 + 0.5)  # clamped >= 0
            p.z = max(-sink, (z_norm ** 0.92) * radii[2] * 1.15 - sink)
            if p.z < 0.03:
                p.x *= 1.06
                p.y *= 1.06
        else:
            p.z *= radii[2]
        v.co = p

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    # Flat shading makes fractured limestone facets read crisply under tabletop miniature wash!
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_moss_cap(name, center, rx, ry, height, mat, seed=11, rot_z=0.0):
    """Organic bumpy moss pad / cap that hugs boulders, walls, or forest floor."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in bm.verts:
        p = v.co.copy()
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + 0.22 * math.sin(ang * 3.0 + p1) + 0.14 * math.cos(ang * 5.0 + p2)
        p.x *= rx * lobe
        p.y *= ry * lobe
        if p.z < 0.0:
            p.z *= height * 0.18
        else:
            bump = 1.0 + 0.25 * math.sin(p.x * 9.0 + p1) * math.cos(p.y * 9.0 + p2)
            p.z = (p.z ** 0.78) * height * bump
        v.co = p
    rm = rot_deg(0, 0, rot_z).to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rm, verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=False)


def add_ground_turf_pad(name, center, rx, ry, height, mat, seed=5):
    """Subtle irregular low earthy diorama pad tapering smoothly to Z=0 at its edges."""
    rng = random.Random(seed)
    bm = bmesh.new()
    segs = 28
    rings_t = [0.0, 0.35, 0.70, 0.92, 1.0]
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)

    center_top = bm.verts.new(Vector((0.0, 0.0, height)))
    center_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))

    ring_verts = []
    for ri, t in enumerate(rings_t[1:]):
        rv = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            lobe = 1.0 + 0.12 * math.sin(a * 3.0 + p1) + 0.08 * math.cos(a * 5.0 + p2) + 0.05 * math.sin(a * 7.0 + p3)
            px = math.cos(a) * rx * t * lobe
            py = math.sin(a) * ry * t * lobe
            if ri == len(rings_t) - 2:
                pz = 0.0
            else:
                z_prof = math.cos(t * math.pi * 0.5) ** 0.85
                pz = height * z_prof * (0.90 + 0.16 * math.sin(a * 4.0 + p2))
            rv.append(bm.verts.new(Vector((px, py, max(0.0, pz)))))
        ring_verts.append(rv)

    # Top fan
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_top, ring_verts[0][k], ring_verts[0][nk]))
    # Quads between rings
    for ri in range(len(ring_verts) - 1):
        ra, rb = ring_verts[ri], ring_verts[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    # Bottom cap
    outer = ring_verts[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_bot, outer[nk], outer[k]))

    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)), verts=bm.verts)
    return make_bmesh_obj(name, bm, mat, smooth=True)


def add_grass_tuft(bm, pos, height=0.14, spread=0.09, blades=7, seed=1):
    """Add a sculpted 3D grass tuft (with thick triangular/quad curved blades) into an existing bmesh."""
    rng = random.Random(seed)
    base = Vector(pos)
    for i in range(blades):
        a = (2.0 * math.pi * i / blades) + rng.uniform(-0.35, 0.35)
        h = height * rng.uniform(0.68, 1.18)
        w = max(0.012, height * 0.13)
        lean = spread * rng.uniform(0.55, 1.15)
        bdir = Vector((math.cos(a), math.sin(a), 0.0))
        sdir = Vector((-math.sin(a), math.cos(a), 0.0))
        p0 = base + bdir * (spread * 0.12) - sdir * w
        p1 = base + bdir * (spread * 0.12) + sdir * w
        pm0 = base + bdir * (lean * 0.48) - sdir * (w * 0.62) + Vector((0, 0, h * 0.56))
        pm1 = base + bdir * (lean * 0.48) + sdir * (w * 0.62) + Vector((0, 0, h * 0.56))
        pt = base + bdir * lean + Vector((0, 0, h))
        v0, v1, vm0, vm1, vt = (bm.verts.new(p) for p in (p0, p1, pm0, pm1, pt))
        bm.faces.new((v0, v1, vm1, vm0))
        bm.faces.new((vm0, vm1, vt))


def add_fern_cluster(bm, center, scale=1.0, fronds=7, seed=1):
    """Add a lush arched alpine forest fern rosette with 3D diamond-segmented drooping fronds."""
    rng = random.Random(seed)
    c = Vector(center)
    for fi in range(fronds):
        a = (2.0 * math.pi * fi / fronds) + rng.uniform(-0.22, 0.22)
        f_len = rng.uniform(0.24, 0.34) * scale
        f_w = rng.uniform(0.068, 0.092) * scale
        arch_h = rng.uniform(0.11, 0.17) * scale
        rad_dir = Vector((math.cos(a), math.sin(a), 0.0))
        side_dir = Vector((-math.sin(a), math.cos(a), 0.0))

        # 5 longitudinal stations along arched fern frond
        ts = [0.0, 0.24, 0.52, 0.78, 1.0]
        ws = [0.16, 0.85, 1.0, 0.58, 0.0]
        zs = [0.01, 0.68, 1.0, 0.78, 0.34]
        rows = []
        for t, wf, zf in zip(ts, ws, zs):
            spine = c + rad_dir * (f_len * t) + Vector((0, 0, arch_h * zf))
            if wf <= 1e-4:
                rows.append([bm.verts.new(spine)])
            else:
                v_l = bm.verts.new(spine - side_dir * (f_w * wf) + Vector((0, 0, -0.008 * scale)))
                v_m = bm.verts.new(spine + Vector((0, 0, 0.009 * scale)))
                v_r = bm.verts.new(spine + side_dir * (f_w * wf) + Vector((0, 0, -0.008 * scale)))
                rows.append([v_l, v_m, v_r])
        for ri in range(len(rows) - 2):
            ra, rb = rows[ri], rows[ri + 1]
            bm.faces.new((ra[0], ra[1], rb[1], rb[0]))
            bm.faces.new((ra[1], ra[2], rb[2], rb[1]))
        # Tip triangles
        rl = rows[-2]
        vt = rows[-1][0]
        bm.faces.new((rl[0], rl[1], vt))
        bm.faces.new((rl[1], rl[2], vt))


def build_wooden_crate(prefix, center, dims, rot_z_deg, mat_frame, mat_plank, mat_iron):
    """
    Handcrafted medieval wooden supply crate: recessed plank core, protruding corner posts,
    frame rails, diagonal cross-braces, and forged-iron corner brackets. ZERO Z-fighting!
    """
    objs = []
    w, d, h = dims
    rm = rot_deg(0, 0, rot_z_deg)
    c = Vector(center)

    def to_w(local_p):
        return c + (rm @ Vector(local_p))

    # Recessed slatted inner box (inset by 0.022 from outer frame)
    objs.append(add_faceted_box(
        f"{prefix}_Core", to_w((0, 0, h * 0.5)), (w - 0.044, d - 0.044, h - 0.036), rm, mat_plank, bevel=0.004
    ))

    # Plank seam grooves via slight proud horizontal planks on all 4 faces (offset cleanly from core)
    n_slats = 3
    slat_h = (h - 0.085) / n_slats
    for si in range(n_slats):
        sz = 0.045 + (si + 0.5) * slat_h
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_SlatY_{si}_{int(sy)}",
                to_w((0, sy * (d * 0.5 - 0.020), sz)),
                (w - 0.068, 0.014, slat_h * 0.80),
                rm, mat_plank, bevel=0.002,
            ))
        for sx in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_SlatX_{si}_{int(sx)}",
                to_w((sx * (w * 0.5 - 0.020), 0, sz)),
                (0.014, d - 0.068, slat_h * 0.80),
                rm, mat_plank, bevel=0.002,
            ))

    # 4 sturdy vertical corner posts
    pw = 0.044
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_Post_{int(sx)}_{int(sy)}",
                to_w((sx * (w * 0.5 - pw * 0.48), sy * (d * 0.5 - pw * 0.48), h * 0.5)),
                (pw, pw, h),
                rm, mat_frame, bevel=0.005,
            ))

    # Top & bottom horizontal perimeter rails
    rh = 0.040
    for sz in (rh * 0.5, h - rh * 0.5):
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_RailY_{int(sz*100)}_{int(sy)}",
                to_w((0, sy * (d * 0.5 - pw * 0.46), sz)),
                (w - pw * 0.4, pw * 0.92, rh),
                rm, mat_frame, bevel=0.004,
            ))
        for sx in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_RailX_{int(sz*100)}_{int(sx)}",
                to_w((sx * (w * 0.5 - pw * 0.46), 0, sz)),
                (pw * 0.92, d - pw * 0.4, rh),
                rm, mat_frame, bevel=0.004,
            ))

    # Diagonal cross-braces on front & back faces (cleanly proud of slats!)
    diag_len = math.hypot(w - 0.09, h - 0.09)
    diag_ang = math.degrees(math.atan2(h - 0.09, w - 0.09))
    for sy in (-1.0, 1.0):
        rm_d = rm @ rot_deg(0, -diag_ang * sy, 0)
        objs.append(add_faceted_box(
            f"{prefix}_Diag_{int(sy)}",
            to_w((0, sy * (d * 0.5 - 0.011), h * 0.5)),
            (diag_len * 0.92, 0.018, 0.036),
            rm_d, mat_frame, bevel=0.003,
        ))

    # Forged-iron corner straps on top corners
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            objs.append(add_faceted_box(
                f"{prefix}_Iron_{int(sx)}_{int(sy)}",
                to_w((sx * (w * 0.5 - 0.014), sy * (d * 0.5 - 0.014), h - 0.022)),
                (0.056, 0.056, 0.050),
                rm, mat_iron, bevel=0.003,
            ))

    return objs


def build_medieval_lantern(prefix, hang_pt, scale, mat_iron, mat_glow, yaw_deg=0.0):
    """
    Hanging forged-iron medieval lantern with suspension ring, tiered pyramidal chimney hood,
    4 corner cage mullions, flared iron base dish, and warm glowing amber glass core.
    hang_pt = top loop contact point; lantern hangs downward (-Z).
    """
    objs = []
    hp = Vector(hang_pt)
    s = scale
    rm = rot_deg(0, 0, yaw_deg)

    # Top suspension iron ring & finial
    objs.append(add_faceted_cylinder(
        f"{prefix}_Ring", hp + Vector((0, 0, -0.015 * s)), 0.024 * s, 0.024 * s, 0.014 * s,
        rm @ rot_deg(90, 0, 0), mat_iron, segs=10, bevel=0.002, smooth=True,
    ))
    objs.append(add_faceted_cylinder(
        f"{prefix}_Finial", hp + Vector((0, 0, -0.044 * s)), 0.020 * s, 0.010 * s, 0.034 * s,
        rm, mat_iron, segs=6, bevel=0.002, smooth=False,
    ))

    # Flared pyramidal/hexagonal iron lantern hood
    objs.append(add_faceted_cylinder(
        f"{prefix}_HoodTop", hp + Vector((0, 0, -0.088 * s)), 0.095 * s, 0.028 * s, 0.062 * s,
        rm @ rot_deg(0, 0, 45), mat_iron, segs=4, bevel=0.004, smooth=False,
    ))
    objs.append(add_faceted_box(
        f"{prefix}_HoodRim", hp + Vector((0, 0, -0.122 * s)), (0.148 * s, 0.148 * s, 0.016 * s),
        rm, mat_iron, bevel=0.003,
    ))

    # Glowing frosted amber glass chamber (tapers slightly downward like real medieval lantern)
    objs.append(add_faceted_cylinder(
        f"{prefix}_GlowCore", hp + Vector((0, 0, -0.205 * s)), 0.056 * s, 0.070 * s, 0.155 * s,
        rm @ rot_deg(0, 0, 45), mat_glow, segs=4, bevel=0.003, smooth=False,
    ))

    # 4 corner wrought-iron mullions framing the glass (proud of glow core!)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            top_p = hp + (rm @ Vector((sx * 0.056 * s, sy * 0.056 * s, -0.124 * s)))
            bot_p = hp + (rm @ Vector((sx * 0.044 * s, sy * 0.044 * s, -0.286 * s)))
            mid_p = (top_p + bot_p) * 0.5
            vec = top_p - bot_p
            q = Vector((0, 0, 1)).rotation_difference(vec.normalized())
            objs.append(add_faceted_box(
                f"{prefix}_Mullion_{int(sx)}_{int(sy)}", mid_p, (0.015 * s, 0.015 * s, vec.length + 0.008 * s),
                q.to_matrix(), mat_iron, bevel=0.002,
            ))

    # Bottom forged-iron base tray & finial knob
    objs.append(add_faceted_box(
        f"{prefix}_BaseTray", hp + Vector((0, 0, -0.292 * s)), (0.118 * s, 0.118 * s, 0.020 * s),
        rm, mat_iron, bevel=0.004,
    ))
    objs.append(add_faceted_cylinder(
        f"{prefix}_BaseKnob", hp + Vector((0, 0, -0.314 * s)), 0.012 * s, 0.028 * s, 0.028 * s,
        rm, mat_iron, segs=6, bevel=0.002, smooth=False,
    ))
    return objs


# ---------------------------------------------------------------------------
# PIECE 1: terrain_pine_cluster (Pyrenean Alpine Pine & Boulder Cluster)
# ---------------------------------------------------------------------------

def _build_pine_bough_frond(bm, root_pt, yaw_rad, length, width, droop, curl_up, thick, rng):
    """
    Sculpt a single rich, jagged drooping evergreen pine bough frond with serrated lateral
    sub-frond tufts/lobes along its length (NEVER a flat triangle or smooth cone!).
    """
    fwd = Vector((math.cos(yaw_rad), math.sin(yaw_rad), 0.0))
    side = Vector((-math.sin(yaw_rad), math.cos(yaw_rad), 0.0))
    up = Vector((0.0, 0.0, 1.0))

    # 7 stations with serrated zig-zag widths to create ragged alpine spruce needles silhouette!
    ts =     [0.00, 0.16, 0.30, 0.46, 0.62, 0.78, 0.90, 1.00]
    w_mult = [0.30, 0.96, 0.66, 1.04, 0.64, 0.82, 0.36, 0.00]
    h_mult = [1.00, 0.88, 0.78, 0.70, 0.56, 0.44, 0.28, 0.00]

    rings = []
    for i, (t, wm, hm) in enumerate(zip(ts, w_mult, h_mult)):
        # Natural graceful droop curving down, then slight feathery upward flick at tip
        z_curve = -droop * (t ** 1.35) + curl_up * (max(0.0, t - 0.62) ** 1.8) * 3.2
        sway = math.sin(t * 4.5 + yaw_rad) * width * 0.06
        c_pt = root_pt + fwd * (length * t) + side * sway + up * z_curve
        if i == len(ts) - 1:
            rings.append([bm.verts.new(c_pt)])
            continue
        jw_l = width * wm * rng.uniform(0.88, 1.14)
        jw_r = width * wm * rng.uniform(0.88, 1.14)
        th = thick * hm
        # 4-vertex diamond cross-section: top spine, right drooping wing, bottom keel, left drooping wing
        v_top = bm.verts.new(c_pt + up * (th * 0.68))
        v_r   = bm.verts.new(c_pt + side * jw_r - up * (th * 0.38))
        v_bot = bm.verts.new(c_pt - up * (th * 0.52))
        v_l   = bm.verts.new(c_pt - side * jw_l - up * (th * 0.38))
        rings.append([v_top, v_r, v_bot, v_l])

    # Cap root
    r0 = rings[0]
    bm.faces.new((r0[0], r0[3], r0[2], r0[1]))
    # Loft body
    for ri in range(len(rings) - 2):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    # Pointed feathery tip
    rl = rings[-2]
    vt = rings[-1][0]
    for k in range(4):
        nk = (k + 1) % 4
        bm.faces.new((rl[k], rl[nk], vt))


def build_alpine_pine(prefix, base_xy, height, mat_bark, mat_pine_dark, mat_pine_mid, mat_pine_hi, lean_xy=(0.0, 0.0), seed=1):
    """
    Build a rugged Pyrenean alpine pine with gnarled root-flared bark trunk, dead lower snags,
    and 6–8 irregular tiers of drooping jagged evergreen bough fronds.
    """
    rng = random.Random(seed)
    objs = []
    bx, by = base_xy
    lx, ly = lean_xy

    # 1. Gnarled tapered trunk with subtle bend + 4 flaring roots anchored into ground
    bm_tr = bmesh.new()
    n_seg = 9
    pts = []
    rads = []
    base_r = height * 0.044
    for i in range(n_seg):
        t = i / (n_seg - 1)
        wx = bx + lx * t + math.sin(t * 4.2 + seed) * 0.022 * (1.0 - t * 0.5)
        wy = by + ly * t + math.cos(t * 3.7 - seed) * 0.022 * (1.0 - t * 0.5)
        wz = -0.02 + height * 0.94 * t
        pts.append(Vector((wx, wy, wz)))
        flare = 1.45 if i == 0 else (1.12 if i == 1 else 1.0)
        rads.append(max(0.016, base_r * (1.0 - 0.84 * (t ** 0.85)) * flare))
    loft_tube(bm_tr, pts, rads, segs=9, cap_start=True, cap_end=True)

    # 4 buttress roots radiating into ground
    for ri in range(4):
        ra = (2.0 * math.pi * ri / 4.0) + rng.uniform(-0.35, 0.35)
        rlen = base_r * rng.uniform(2.6, 3.8)
        rdir = Vector((math.cos(ra), math.sin(ra), 0.0))
        r_pts = [
            Vector((bx, by, height * 0.075)) + rdir * (base_r * 0.5),
            Vector((bx, by, height * 0.032)) + rdir * (rlen * 0.55),
            Vector((bx, by, -0.015)) + rdir * rlen,
        ]
        loft_tube(bm_tr, r_pts, [base_r * 0.52, base_r * 0.34, base_r * 0.14], segs=6)

    # 2–3 weathered dead lower branch stubs below the green canopy
    for si in range(3):
        st = rng.uniform(0.14, 0.27)
        sa = (2.0 * math.pi * si / 3.0) + rng.uniform(-0.4, 0.4)
        s_orig = Vector((bx + lx * st, by + ly * st, height * st))
        s_dir = Vector((math.cos(sa), math.sin(sa), rng.uniform(-0.16, 0.12))).normalized()
        s_len = height * rng.uniform(0.08, 0.14)
        loft_tube(bm_tr, [s_orig, s_orig + s_dir * (s_len * 0.6), s_orig + s_dir * s_len + Vector((0, 0, -0.025))],
                  [base_r * 0.34, base_r * 0.22, base_r * 0.09], segs=5)

    objs.append(make_bmesh_obj(f"{prefix}_Trunk", bm_tr, mat_bark, smooth=False))

    # 2. Multi-tiered jagged drooping evergreen bough skirts (3 tone bmeshes for painterly conifer depth!)
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_hi = bmesh.new()

    n_tiers = 8 if height >= 3.0 else (7 if height >= 2.2 else 6)
    # Start canopy high enough (~33% of height) so gnarled bark trunks, boulders & ferns read clearly below!
    z_start = height * (0.33 if height >= 2.2 else 0.31)
    z_end = height * 0.90

    for ti in range(n_tiers):
        tf = ti / max(1, n_tiers - 1)  # 0=bottom widest skirt, 1=top narrowest tier
        tz = z_start + (z_end - z_start) * (tf ** 0.95)
        t_height_frac = tz / height
        cx = bx + lx * t_height_frac
        cy = by + ly * t_height_frac

        # Broad ragged alpine spruce profile tapering gracefully to a sharp jagged crown
        tier_len = height * (0.265 * (1.0 - 0.78 * (tf ** 1.04)) + 0.040)
        n_boughs = 9 if tf < 0.35 else (7 if tf < 0.72 else 5)
        yaw_offset = ti * 0.78 + rng.uniform(-0.15, 0.15)

        # Pick upper sunlit vs shaded lower bough layer
        for bi in range(n_boughs):
            ang = yaw_offset + (2.0 * math.pi * bi / n_boughs) + rng.uniform(-0.18, 0.18)
            blen = tier_len * rng.uniform(0.84, 1.18)
            bw = blen * rng.uniform(0.22, 0.30)
            droop = blen * rng.uniform(0.25, 0.37) * (1.0 - 0.38 * tf)
            curl = blen * rng.uniform(0.08, 0.14)
            thick = max(0.032, blen * 0.16)
            bz = tz + rng.uniform(-0.04, 0.04) * (1.0 - 0.5 * tf)
            r_pt = Vector((cx + math.cos(ang) * 0.025, cy + math.sin(ang) * 0.025, bz))

            # Assign tonal variation: deep shade on lower/inner tiers, highland spruce mid, sunlit tips on top
            if tf < 0.28 and (bi % 2 == 0):
                target_bm = bm_dark
            elif tf > 0.66 and (bi % 2 == 1):
                target_bm = bm_hi
            else:
                target_bm = bm_mid if (bi % 3 != 0) else bm_dark

            _build_pine_bough_frond(target_bm, r_pt, ang, blen, bw, droop, curl, thick, rng)

        # Add smaller secondary filler boughs slightly higher & rotated for lush multi-layered density!
        if tf < 0.85:
            n_sub = max(4, n_boughs - 2)
            for bi in range(n_sub):
                ang = yaw_offset + (math.pi / n_boughs) + (2.0 * math.pi * bi / n_sub) + rng.uniform(-0.16, 0.16)
                blen = tier_len * rng.uniform(0.58, 0.76)
                bw = blen * rng.uniform(0.24, 0.32)
                droop = blen * rng.uniform(0.18, 0.28)
                curl = blen * 0.09
                thick = max(0.028, blen * 0.17)
                r_pt = Vector((cx, cy, tz + height * 0.034))
                target_bm = bm_hi if (tf > 0.45 and bi % 2 == 0) else bm_mid
                _build_pine_bough_frond(target_bm, r_pt, ang, blen, bw, droop, curl, thick, rng)

    # Sculpted jagged needle leader spire at the very apex (height -> 1.00)
    top_x = bx + lx * 0.96
    top_y = by + ly * 0.96
    top_base_z = height * 0.86
    for si in range(5):
        ang = si * (2.0 * math.pi / 5.0) + seed
        _build_pine_bough_frond(
            bm_hi,
            Vector((top_x, top_y, top_base_z + si * height * 0.014)),
            ang,
            height * 0.095 * (1.0 - si * 0.12),
            height * 0.038,
            droop=-height * 0.025,  # pointing slightly up-and-out at crown!
            curl_up=0.01,
            thick=0.032,
            rng=rng,
        )
    # Tapered ragged needle spire tip
    spire_pts = [
        Vector((top_x, top_y, height * 0.87)),
        Vector((top_x, top_y, height * 0.94)),
        Vector((top_x, top_y, height * 1.00)),
    ]
    loft_tube(bm_hi, spire_pts, [height * 0.042, height * 0.026, 0.005], segs=6)

    for b_idx, (bm_f, mat_f, tag) in enumerate([
        (bm_dark, mat_pine_dark, "Dark"),
        (bm_mid, mat_pine_mid, "Mid"),
        (bm_hi, mat_pine_hi, "Hi"),
    ]):
        if len(bm_f.verts) > 0:
            objs.append(make_bmesh_obj(f"{prefix}_Boughs_{tag}", bm_f, mat_f, smooth=False))
        else:
            bm_f.free()

    return objs


def build_terrain_pine_cluster():
    clear_scene()
    objs = []

    mat_earth = make_pbr_mat("Pine_Earth", "#493e30", roughness=0.90, mobile_mat_type=0)
    mat_bark = make_pbr_mat("Pine_Bark", "#4a3525", roughness=0.88, mobile_mat_type=0)
    mat_log = make_pbr_mat("Pine_FallenLog", "#56402e", roughness=0.88, mobile_mat_type=0)
    mat_pine_dark = make_pbr_mat("Pine_Dark", "#233822", roughness=0.84, mobile_mat_type=0)
    mat_pine_mid = make_pbr_mat("Pine_Mid", "#2b4429", roughness=0.82, mobile_mat_type=0)
    mat_pine_hi = make_pbr_mat("Pine_Hi", "#385633", roughness=0.80, mobile_mat_type=0)
    mat_rock_l = make_pbr_mat("Pine_RockL", "#5d6268", roughness=0.84, mobile_mat_type=0)
    mat_rock_d = make_pbr_mat("Pine_RockD", "#4c5158", roughness=0.86, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Pine_Moss", "#46632e", roughness=0.86, mobile_mat_type=0)
    mat_fern = make_pbr_mat("Pine_Fern", "#3e662b", roughness=0.82, mobile_mat_type=0)
    mat_fungi = make_pbr_mat("Pine_Fungi", "#9c835e", roughness=0.78, mobile_mat_type=0)

    # 1. Subtle irregular earthy forest-floor turf mound (~2.2 x 2.0 footprint)
    objs.append(add_ground_turf_pad("Pine_TurfPad", (0.0, 0.0, 0.0), rx=1.12, ry=1.00, height=0.075, mat=mat_earth, seed=19))
    objs.append(add_moss_cap("Pine_FloorMossA", (-0.28, 0.26, 0.055), 0.50, 0.42, 0.045, mat_moss, seed=21, rot_z=25))
    objs.append(add_moss_cap("Pine_FloorMossB", (0.34, -0.22, 0.050), 0.44, 0.36, 0.042, mat_moss, seed=22, rot_z=-40))

    # 2. Three varied-height Pyrenean Alpine Pines positioned to showcase trunks, boulders & log cleanly!
    objs.extend(build_alpine_pine(
        "Pine_Tall", (-0.22, 0.30), height=3.30,
        mat_bark=mat_bark, mat_pine_dark=mat_pine_dark, mat_pine_mid=mat_pine_mid, mat_pine_hi=mat_pine_hi,
        lean_xy=(-0.05, 0.04), seed=101,
    ))
    objs.extend(build_alpine_pine(
        "Pine_Med", (0.50, 0.14), height=2.50,
        mat_bark=mat_bark, mat_pine_dark=mat_pine_dark, mat_pine_mid=mat_pine_mid, mat_pine_hi=mat_pine_hi,
        lean_xy=(0.06, -0.02), seed=202,
    ))
    objs.extend(build_alpine_pine(
        "Pine_Sapling", (-0.70, -0.04), height=1.72,
        mat_bark=mat_bark, mat_pine_dark=mat_pine_dark, mat_pine_mid=mat_pine_mid, mat_pine_hi=mat_pine_hi,
        lean_xy=(-0.05, -0.03), seed=303,
    ))

    # 3. Three jagged mossy Pyrenean limestone boulders prominently framed in foreground & flanks!
    objs.append(add_craggy_rock("Pine_BoulderA", (0.54, -0.44, 0.0), (0.44, 0.34, 0.56), mat_rock_l, rot_deg(0, 0, 22), seed=41))
    objs.append(add_moss_cap("Pine_BoulderA_Moss", (0.52, -0.45, 0.44), 0.25, 0.20, 0.072, mat_moss, seed=42, rot_z=15))

    objs.append(add_craggy_rock("Pine_BoulderB", (-0.64, 0.48, 0.0), (0.38, 0.32, 0.44), mat_rock_d, rot_deg(0, 0, -35), seed=43))
    objs.append(add_moss_cap("Pine_BoulderB_Moss", (-0.63, 0.47, 0.35), 0.22, 0.18, 0.062, mat_moss, seed=44, rot_z=-20))

    objs.append(add_craggy_rock("Pine_BoulderC", (-0.42, -0.60, 0.0), (0.34, 0.28, 0.34), mat_rock_l, rot_deg(0, 0, 58), seed=45))
    objs.append(add_moss_cap("Pine_BoulderC_Moss", (-0.43, -0.59, 0.27), 0.19, 0.15, 0.050, mat_moss, seed=46, rot_z=45))

    # Accent pebbles/shards tucked around main boulders
    objs.append(add_craggy_rock("Pine_RockShard1", (0.86, -0.22, 0.0), (0.17, 0.14, 0.18), mat_rock_d, rot_deg(0, 0, 12), seed=47))
    objs.append(add_craggy_rock("Pine_RockShard2", (0.28, 0.62, 0.0), (0.24, 0.20, 0.22), mat_rock_l, rot_deg(0, 0, -64), seed=48))

    # 4. Weathered moss-draped fallen log prominently lying across the sunlit front clearing!
    bm_log = bmesh.new()
    log_pts = [
        Vector((-0.26, -0.46, 0.105)),
        Vector((-0.02, -0.40, 0.120)),
        Vector((0.20, -0.30, 0.112)),
        Vector((0.40, -0.20, 0.095)),
    ]
    loft_tube(bm_log, log_pts, [0.115, 0.118, 0.104, 0.078], segs=9)
    # Broken side branch stub on log
    loft_tube(bm_log, [Vector((-0.04, -0.40, 0.15)), Vector((0.04, -0.48, 0.28)), Vector((0.08, -0.52, 0.36))],
              [0.044, 0.030, 0.015], segs=6)
    objs.append(make_bmesh_obj("Pine_FallenLog", bm_log, mat_log, smooth=False))

    # Moss blanket draped along top ridge of fallen log
    objs.append(add_moss_cap("Pine_LogMoss1", (-0.06, -0.41, 0.205), 0.21, 0.098, 0.045, mat_moss, seed=51, rot_z=20))
    objs.append(add_moss_cap("Pine_LogMoss2", (0.18, -0.31, 0.190), 0.19, 0.088, 0.040, mat_moss, seed=52, rot_z=24))

    # Tiny sculpted shelf fungi on log front face
    for fi, fpos in enumerate([(-0.14, -0.52, 0.12), (-0.08, -0.50, 0.145), (-0.02, -0.48, 0.115)]):
        objs.append(add_faceted_cylinder(
            f"Pine_Fungi_{fi}", Vector(fpos), 0.038 - fi * 0.005, 0.042 - fi * 0.005, 0.015,
            rot_deg(12, -8, 22), mat_fungi, segs=8, bevel=0.002, smooth=False,
        ))

    # 5. Forest fern clusters & woodland grass tufts clearly visible around boulders & fallen log!
    bm_ferns = bmesh.new()
    for fi, (fx, fy, fz, fsc) in enumerate([
        (0.08, -0.66, 0.045, 1.15),
        (-0.74, -0.42, 0.045, 1.05),
        (0.76, -0.54, 0.040, 1.00),
        (0.14, 0.44, 0.050, 1.00),
        (-0.24, -0.14, 0.055, 0.96),
        (0.84, 0.12, 0.042, 0.92),
    ]):
        add_fern_cluster(bm_ferns, (fx, fy, fz), scale=fsc, fronds=7, seed=70 + fi)
    for gi, (gx, gy, gz) in enumerate([
        (-0.56, -0.74, 0.025),
        (0.32, -0.70, 0.025),
        (0.70, -0.08, 0.030),
        (-0.18, 0.68, 0.035),
    ]):
        add_grass_tuft(bm_ferns, (gx, gy, gz), height=0.18, spread=0.12, blades=6, seed=90 + gi)
    objs.append(make_bmesh_obj("Pine_FernsGrass", bm_ferns, mat_fern, smooth=False))

    export_and_verify_terrain("terrain_pine_cluster", objs, mobile_target_tris=9500)


# ---------------------------------------------------------------------------
# PIECE 2: terrain_oak_wheat (Countryside Oak Tree, Dry-Stone Wall & Wheat Patch)
# ---------------------------------------------------------------------------

def _add_leaf_cluster(bm, center, rx, ry, rz, seed=1):
    """Add a sculpted bumpy multi-lobed oak foliage bough mass (NEVER a smooth sphere!)."""
    rng = random.Random(seed)
    sub = bmesh.new()
    bmesh.ops.create_icosphere(sub, subdivisions=2, radius=1.0)
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    for v in sub.verts:
        p = v.co.copy()
        # Crisp multi-lobed leaf cluster silhouette
        n = (
            0.22 * math.sin(p.x * 5.2 + p1) * math.cos(p.y * 4.8 + p2)
            + 0.16 * math.sin(p.z * 6.0 - p.x * 3.5 + p3)
            + 0.10 * math.cos((p.x + p.y) * 7.5 + p1)
        )
        f = 1.0 + n
        p.x *= rx * f
        p.y *= ry * f
        # Slightly flatter shadowed underside like real broad oak boughs
        if p.z < 0.0:
            p.z *= rz * 0.72 * f
        else:
            p.z *= rz * 1.06 * f
        v.co = p + Vector(center)

    vmap = [bm.verts.new(v.co) for v in sub.verts]
    for f in sub.faces:
        bm.faces.new([vmap[v.index] for v in f.verts])
    sub.free()


def build_wheat_sheaf(prefix, center, height, mat_wheat, mat_wheat_hi, mat_rope, yaw_deg=0.0, seed=1):
    """
    Handcrafted tied golden medieval wheat sheaf: wide flared stalk foot, cinched hourglass
    twine-bound waist, and lush fanned-out curved golden wheat heads & drooping grain ears!
    """
    rng = random.Random(seed)
    objs = []
    c = Vector(center)
    rm = rot_deg(0, 0, yaw_deg)

    # 1. Sculpted fluted hourglass stalk bundle core (12 longitudinal ribs so stalks read crisply!)
    bm_st = bmesh.new()
    segs = 14
    rings_spec = [
        (0.00, 0.145),
        (0.18, 0.115),
        (0.42, 0.072),  # cinched waist
        (0.50, 0.068),  # rope band center
        (0.58, 0.078),
        (0.76, 0.138),
        (0.92, 0.172),
    ]
    vrings = []
    for tf, r in rings_spec:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            flute = 1.0 + 0.11 * math.sin(a * 7.0 + tf * 2.0 + seed)
            px = math.cos(a) * r * flute
            py = math.sin(a) * r * flute
            pz = height * tf
            ring.append(bm_st.verts.new(c + (rm @ Vector((px, py, pz)))))
        vrings.append(ring)

    for ri in range(len(vrings) - 1):
        ra, rb = vrings[ri], vrings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_st.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_st.faces.new(list(reversed(vrings[0])))
    bm_st.faces.new(vrings[-1])
    objs.append(make_bmesh_obj(f"{prefix}_Stalks", bm_st, mat_wheat, smooth=False))

    # 2. Radiating curved golden grain ears crowning the top of the sheaf
    bm_ears = bmesh.new()
    n_ears = 12
    for ei in range(n_ears):
        a = (2.0 * math.pi * ei / n_ears) + rng.uniform(-0.18, 0.18)
        r_in = rng.uniform(0.03, 0.08)
        r_out = rng.uniform(0.15, 0.23)
        eh = height * rng.uniform(0.95, 1.12)
        d = Vector((math.cos(a), math.sin(a), 0.0))
        pts = [
            c + (rm @ (d * r_in + Vector((0, 0, height * 0.72)))),
            c + (rm @ (d * (r_out * 0.65) + Vector((0, 0, eh)))),
            c + (rm @ (d * r_out + Vector((0, 0, eh - 0.045)))),
            c + (rm @ (d * (r_out + 0.03) + Vector((0, 0, eh - 0.105)))),
        ]
        loft_tube(bm_ears, pts, [0.014, 0.022, 0.024, 0.008], segs=5)
    # Central crown tuft
    for ci in range(4):
        a = ci * 1.57 + 0.4
        d = Vector((math.cos(a), math.sin(a), 0.0))
        pts = [
            c + (rm @ Vector((0, 0, height * 0.80))),
            c + (rm @ (d * 0.045 + Vector((0, 0, height * 1.06)))),
            c + (rm @ (d * 0.095 + Vector((0, 0, height * 1.00)))),
        ]
        loft_tube(bm_ears, pts, [0.016, 0.024, 0.008], segs=5)
    objs.append(make_bmesh_obj(f"{prefix}_Ears", bm_ears, mat_wheat_hi, smooth=False))

    # 3. Twine rope cinch wrapping the waist (cleanly proud of stalks!)
    bm_rope = bmesh.new()
    rope_z = height * 0.48
    for turn in (-0.015, 0.0, 0.015):
        rpts = []
        for k in range(15):
            a = 2.0 * math.pi * k / 14.0
            rpts.append(c + (rm @ Vector((math.cos(a) * 0.082, math.sin(a) * 0.082, rope_z + turn))))
        loft_tube(bm_rope, rpts, [0.010] * len(rpts), segs=5, cap_start=False, cap_end=False)
    objs.append(make_bmesh_obj(f"{prefix}_Rope", bm_rope, mat_rope, smooth=True))

    return objs


def build_terrain_oak_wheat():
    clear_scene()
    objs = []
    rng = random.Random(404)

    mat_earth = make_pbr_mat("Oak_Earth", "#4f4331", roughness=0.90, mobile_mat_type=0)
    mat_bark = make_pbr_mat("Oak_Bark", "#543d2b", roughness=0.88, mobile_mat_type=0)
    mat_leaf_d = make_pbr_mat("Oak_LeafDark", "#3a5726", roughness=0.84, mobile_mat_type=0)
    mat_leaf_m = make_pbr_mat("Oak_LeafMid", "#4c6e32", roughness=0.82, mobile_mat_type=0)
    mat_leaf_l = make_pbr_mat("Oak_LeafHi", "#627d38", roughness=0.80, mobile_mat_type=0)
    mat_leaf_au = make_pbr_mat("Oak_LeafGold", "#9b7e34", roughness=0.80, mobile_mat_type=0)
    mat_stone1 = make_pbr_mat("Oak_Stone1", "#72706b", roughness=0.86, mobile_mat_type=0)
    mat_stone2 = make_pbr_mat("Oak_Stone2", "#5f5e5a", roughness=0.88, mobile_mat_type=0)
    mat_stone3 = make_pbr_mat("Oak_Stone3", "#807a6c", roughness=0.86, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Oak_Moss", "#4e6d32", roughness=0.86, mobile_mat_type=0)
    mat_fence = make_pbr_mat("Oak_Fence", "#664c35", roughness=0.86, mobile_mat_type=0)
    mat_wheat = make_pbr_mat("Oak_Wheat", "#c89e46", roughness=0.82, mobile_mat_type=0)
    mat_wheat_hi = make_pbr_mat("Oak_WheatHi", "#dbb257", roughness=0.80, mobile_mat_type=0)
    mat_rope = make_pbr_mat("Oak_Rope", "#6b5034", roughness=0.88, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Oak_Grass", "#537433", roughness=0.84, mobile_mat_type=0)

    # 1. Grounded irregular countryside earth & turf mound (~2.2 x 2.0)
    objs.append(add_ground_turf_pad("Oak_TurfPad", (0.0, 0.0, 0.0), rx=1.08, ry=0.96, height=0.072, mat=mat_earth, seed=31))
    objs.append(add_moss_cap("Oak_RootTurf", (-0.36, 0.14, 0.055), 0.56, 0.48, 0.052, mat_moss, seed=32, rot_z=18))

    # 2. Gnarled Medieval Oak Tree at (-0.34, 0.14), height ~2.90u
    ox, oy = -0.34, 0.14
    bm_oak = bmesh.new()

    # Main twisted gnarled trunk rising from Z=0 to Z=1.35
    trunk_pts = [
        Vector((ox, oy, -0.02)),
        Vector((ox + 0.02, oy - 0.01, 0.25)),
        Vector((ox + 0.06, oy + 0.02, 0.58)),
        Vector((ox + 0.03, oy + 0.05, 0.92)),
        Vector((ox - 0.02, oy + 0.03, 1.24)),
        Vector((ox - 0.01, oy + 0.02, 1.52)),
    ]
    trunk_rads = [0.27, 0.21, 0.185, 0.175, 0.16, 0.12]
    loft_tube(bm_oak, trunk_pts, trunk_rads, segs=10)

    # 5 sinuous flaring buttress roots gripping the earth
    for ri in range(5):
        ra = (2.0 * math.pi * ri / 5.0) + rng.uniform(-0.22, 0.22)
        rlen = rng.uniform(0.42, 0.62)
        d = Vector((math.cos(ra), math.sin(ra), 0.0))
        sd = Vector((-math.sin(ra), math.cos(ra), 0.0))
        sw = rng.uniform(-0.08, 0.08)
        r_pts = [
            Vector((ox, oy, 0.36)) + d * 0.14,
            Vector((ox, oy, 0.18)) + d * (rlen * 0.42) + sd * sw,
            Vector((ox, oy, 0.065)) + d * (rlen * 0.78) - sd * (sw * 0.5),
            Vector((ox, oy, -0.015)) + d * rlen,
        ]
        loft_tube(bm_oak, r_pts, [0.105, 0.082, 0.054, 0.022], segs=7)

    # 5 dramatic wide-spreading gnarled primary oak limbs + secondary forks visible under canopy!
    limbs = [
        # (start_pt, mid_pt, end_pt, r0, r1, fork_end)
        (Vector((ox + 0.01, oy + 0.04, 1.12)), Vector((ox - 0.38, oy - 0.24, 1.48)), Vector((ox - 0.78, oy - 0.34, 1.82)), 0.118, 0.052, Vector((ox - 0.62, oy + 0.10, 1.98))),
        (Vector((ox + 0.02, oy + 0.03, 1.18)), Vector((ox + 0.42, oy - 0.18, 1.56)), Vector((ox + 0.82, oy - 0.24, 1.90)), 0.114, 0.050, Vector((ox + 0.54, oy - 0.52, 1.86))),
        (Vector((ox - 0.01, oy + 0.04, 1.24)), Vector((ox + 0.32, oy + 0.40, 1.66)), Vector((ox + 0.66, oy + 0.64, 2.02)), 0.106, 0.048, Vector((ox + 0.18, oy + 0.68, 2.12))),
        (Vector((ox - 0.02, oy + 0.03, 1.28)), Vector((ox - 0.34, oy + 0.38, 1.70)), Vector((ox - 0.68, oy + 0.58, 2.06)), 0.104, 0.046, Vector((ox - 0.76, oy + 0.20, 2.08))),
        (Vector((ox - 0.01, oy + 0.02, 1.42)), Vector((ox + 0.06, oy + 0.06, 1.92)), Vector((ox - 0.02, oy + 0.04, 2.40)), 0.098, 0.044, Vector((ox + 0.28, oy - 0.12, 2.34))),
    ]
    for p0, pm, pe, r0, r1, pf in limbs:
        loft_tube(bm_oak, [p0, pm, pe], [r0, (r0 + r1) * 0.55, r1], segs=7)
        loft_tube(bm_oak, [pm, (pm + pf) * 0.5 + Vector((0, 0, 0.06)), pf], [r0 * 0.64, r1 * 0.95, r1 * 0.55], segs=6)

    objs.append(make_bmesh_obj("Oak_TrunkBranches", bm_oak, mat_bark, smooth=False))

    # 3. Wide, Spreading, Asymmetrical Sculpted Oak Leaf Canopy (broad billowing bough crowns!)
    bm_ld, bm_lm, bm_ll, bm_lau = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()

    canopy_clusters = [
        # Lower shadowed skirt clusters framing the gnarly spreading limbs
        (bm_ld, (-0.72, -0.34), 1.82, 0.46, 0.38, 0.26, 101),
        (bm_ld, (0.74, -0.26), 1.86, 0.46, 0.36, 0.26, 102),
        (bm_ld, (0.52, 0.54), 1.92, 0.44, 0.40, 0.27, 103),
        (bm_ld, (-0.60, 0.50), 1.94, 0.46, 0.40, 0.27, 104),
        (bm_ld, (0.06, -0.56), 1.84, 0.42, 0.34, 0.25, 105),
        (bm_ld, (-0.08, 0.62), 1.96, 0.44, 0.38, 0.27, 106),
        # Main billowing medieval oak green bough masses (broad asymmetrical silhouette!)
        (bm_lm, (-0.80, -0.04), 2.06, 0.46, 0.42, 0.30, 111),
        (bm_lm, (0.82, 0.08), 2.10, 0.46, 0.40, 0.30, 112),
        (bm_lm, (-0.42, -0.52), 2.06, 0.44, 0.38, 0.29, 113),
        (bm_lm, (0.38, -0.46), 2.08, 0.44, 0.38, 0.29, 114),
        (bm_lm, (0.56, 0.46), 2.18, 0.44, 0.40, 0.30, 115),
        (bm_lm, (-0.48, 0.46), 2.20, 0.46, 0.42, 0.30, 116),
        (bm_lm, (0.04, 0.06), 2.26, 0.56, 0.50, 0.34, 117),
        (bm_lm, (-0.42, -0.12), 2.24, 0.44, 0.40, 0.30, 118),
        (bm_lm, (0.44, 0.14), 2.28, 0.44, 0.40, 0.30, 119),
        # Sunlit spring-olive upper crown pillows
        (bm_ll, (-0.46, -0.22), 2.38, 0.40, 0.36, 0.28, 121),
        (bm_ll, (0.48, -0.14), 2.40, 0.40, 0.36, 0.27, 122),
        (bm_ll, (0.18, 0.42), 2.46, 0.42, 0.38, 0.28, 123),
        (bm_ll, (-0.30, 0.32), 2.50, 0.40, 0.38, 0.28, 124),
        (bm_ll, (-0.04, 0.04), 2.66, 0.46, 0.40, 0.26, 125),
        (bm_ll, (0.26, -0.28), 2.36, 0.34, 0.32, 0.24, 126),
        # Warm golden-autumn accent bough clusters kissing the crown edges!
        (bm_lau, (0.76, -0.24), 2.12, 0.32, 0.28, 0.22, 131),
        (bm_lau, (-0.74, 0.24), 2.22, 0.32, 0.28, 0.22, 132),
        (bm_lau, (0.34, 0.54), 2.36, 0.30, 0.28, 0.22, 133),
        (bm_lau, (-0.18, -0.46), 2.28, 0.30, 0.26, 0.22, 134),
        (bm_lau, (0.24, -0.02), 2.62, 0.28, 0.26, 0.20, 135),
    ]
    for target_bm, (dx, dy), cz, rx, ry, rz, sd in canopy_clusters:
        _add_leaf_cluster(target_bm, (ox + dx, oy + dy, cz), rx, ry, rz, seed=sd)

    objs.append(make_bmesh_obj("Oak_CanopyDark", bm_ld, mat_leaf_d, smooth=False))
    objs.append(make_bmesh_obj("Oak_CanopyMid", bm_lm, mat_leaf_m, smooth=False))
    objs.append(make_bmesh_obj("Oak_CanopyHi", bm_ll, mat_leaf_l, smooth=False))
    objs.append(make_bmesh_obj("Oak_CanopyGold", bm_lau, mat_leaf_au, smooth=False))

    # 4. Weathered Dry-Stone Pasture Wall Segment (prominently curved along front-right & side!)
    wall_pts = [
        Vector((0.26, 0.72, 0.0)),
        Vector((0.72, 0.44, 0.0)),
        Vector((0.92, -0.04, 0.0)),
        Vector((0.74, -0.54, 0.0)),
    ]
    stone_mats = [mat_stone1, mat_stone2, mat_stone3]
    bm_st1, bm_st2, bm_st3 = bmesh.new(), bmesh.new(), bmesh.new()
    stone_bms = [bm_st1, bm_st2, bm_st3]

    def sample_wall(u):
        seg_f = u * (len(wall_pts) - 1)
        idx = min(len(wall_pts) - 2, int(seg_f))
        lt = seg_f - idx
        p = wall_pts[idx].lerp(wall_pts[idx + 1], lt)
        tang = (wall_pts[idx + 1] - wall_pts[idx]).normalized()
        norm = Vector((-tang.y, tang.x, 0.0))
        return p, tang, norm

    # 4 courses of hand-stacked irregular flagstones (tapering naturally at broken wall ends!)
    courses = [
        (0.068, 0.145, 0.02, 0.98, 10),
        (0.208, 0.135, 0.05, 0.95, 9),
        (0.342, 0.125, 0.10, 0.90, 8),
        (0.468, 0.115, 0.16, 0.84, 7),
    ]
    stone_idx = 0
    for ci, (cz, ch, u0, u1, count) in enumerate(courses):
        for si in range(count):
            u = u0 + (u1 - u0) * ((si + 0.5) / count) + rng.uniform(-0.018, 0.018)
            u = max(u0, min(u1, u))
            wp, tang, norm = sample_wall(u)
            yaw = math.atan2(tang.y, tang.x)
            st_len = ((u1 - u0) * 1.56 / count) * rng.uniform(0.84, 1.08)
            st_w = rng.uniform(0.23, 0.29) * (1.0 - ci * 0.05)
            st_h = ch * rng.uniform(0.86, 1.12)
            sub = bmesh.new()
            bmesh.ops.create_cube(sub, size=1.0)
            bmesh.ops.bevel(sub, geom=list(sub.edges), offset=0.18, segments=1, affect='EDGES')
            for v in sub.verts:
                v.co.x *= st_len * (1.0 + rng.uniform(-0.08, 0.08))
                v.co.y *= st_w * (1.0 + rng.uniform(-0.08, 0.08))
                v.co.z *= st_h * (1.0 + rng.uniform(-0.08, 0.08))
            rm_s = Euler((math.radians(rng.uniform(-4, 4)), math.radians(rng.uniform(-4, 4)), yaw + rng.uniform(-0.08, 0.08)), 'XYZ').to_matrix().to_4x4()
            off_n = norm * rng.uniform(-0.022, 0.022)
            bmesh.ops.transform(sub, matrix=Matrix.Translation(wp + off_n + Vector((0, 0, cz))) @ rm_s, verts=sub.verts)

            tbm = stone_bms[stone_idx % 3]
            vmap = [tbm.verts.new(v.co) for v in sub.verts]
            for f in sub.faces:
                tbm.faces.new([vmap[v.index] for v in f.verts])
            sub.free()
            stone_idx += 1

    # Add 2 loose tumbled stones at the broken wall ends
    for ti, (tx, ty) in enumerate([(0.16, 0.78), (0.82, -0.64)]):
        objs.append(add_craggy_rock(f"Oak_WallRubble_{ti}", (tx, ty, 0.0), (0.12, 0.10, 0.10), stone_mats[ti], seed=210 + ti))

    for bi, (tbm, smat) in enumerate(zip(stone_bms, stone_mats)):
        objs.append(make_bmesh_obj(f"Oak_StoneWall_{bi}", tbm, smat, smooth=False))

    # Moss cushions draped across top of dry-stone wall
    for mi, mu in enumerate([0.22, 0.50, 0.76]):
        mp, _, _ = sample_wall(mu)
        objs.append(add_moss_cap(f"Oak_WallMoss_{mi}", (mp.x, mp.y, 0.535), 0.15, 0.11, 0.048, mat_moss, seed=230 + mi, rot_z=mi * 38))

    # 5. Rustic Wooden Pasture Fence Post & Split Rails extending cleanly along south edge
    post1 = Vector((0.68, -0.66, 0.0))
    post2 = Vector((0.12, -0.84, 0.0))
    objs.append(add_faceted_box("Oak_FencePost1", post1 + Vector((0, 0, 0.36)), (0.095, 0.095, 0.74), rot_deg(2, -2, 18), mat_fence, bevel=0.008))
    objs.append(add_faceted_box("Oak_FencePost2", post2 + Vector((0, 0, 0.34)), (0.092, 0.092, 0.70), rot_deg(-2, 3, 22), mat_fence, bevel=0.008))
    f_vec = post2 - post1
    f_yaw = math.degrees(math.atan2(f_vec.y, f_vec.x))
    f_mid = (post1 + post2) * 0.5
    for ri, rz in enumerate([0.25, 0.50]):
        objs.append(add_faceted_box(
            f"Oak_FenceRail_{ri}",
            f_mid + Vector((0.0, 0.04, rz)),
            (f_vec.length + 0.10, 0.042, 0.068),
            rot_deg(0, rng.uniform(-2, 2), f_yaw),
            mat_fence, bevel=0.006,
        ))

    # 6. Three Cleanly Separated Tied Golden Bundled Wheat Sheaves nestled in the front-right meadow!
    objs.extend(build_wheat_sheaf("Oak_Wheat1", (0.28, -0.22, 0.025), height=0.72, mat_wheat=mat_wheat, mat_wheat_hi=mat_wheat_hi, mat_rope=mat_rope, yaw_deg=14, seed=310))
    objs.extend(build_wheat_sheaf("Oak_Wheat2", (0.54, -0.02, 0.025), height=0.66, mat_wheat=mat_wheat, mat_wheat_hi=mat_wheat_hi, mat_rope=mat_rope, yaw_deg=72, seed=311))
    objs.extend(build_wheat_sheaf("Oak_Wheat3", (0.44, -0.44, 0.025), height=0.62, mat_wheat=mat_wheat, mat_wheat_hi=mat_wheat_hi, mat_rope=mat_rope, yaw_deg=-38, seed=312))

    # 7. Meadow grass tufts tucked around roots, wall base & wheat sheaves
    bm_gr = bmesh.new()
    for gi, (gx, gy, gz, gh) in enumerate([
        (-0.68, -0.38, 0.03, 0.16),
        (-0.08, -0.58, 0.03, 0.18),
        (0.54, -0.48, 0.03, 0.16),
        (0.28, 0.62, 0.03, 0.15),
        (0.76, 0.22, 0.03, 0.15),
        (-0.62, 0.52, 0.03, 0.17),
    ]):
        add_grass_tuft(bm_gr, (gx, gy, gz), height=gh, spread=0.11, blades=7, seed=340 + gi)
    objs.append(make_bmesh_obj("Oak_MeadowGrass", bm_gr, mat_grass, smooth=False))

    export_and_verify_terrain("terrain_oak_wheat", objs, mobile_target_tris=9500)


# ---------------------------------------------------------------------------
# PIECE 3: terrain_road_signpost (Crossroads Signpost, Hanging Lantern & Mile-Cairn)
# ---------------------------------------------------------------------------

def build_pointed_signboard(name, length, height, thick, mat, seed=1):
    """Build a pointed wooden directional arrow signboard centered at mount hole (x=0, y=0, z=0) extending toward +X."""
    bm = bmesh.new()
    # Profile in XZ: back tail at -0.14*length, body to 0.78*length, pointed tip at 1.0*length
    x0 = -length * 0.14
    x1 = length * 0.78
    x2 = length * 1.00
    hh = height * 0.5
    ht = thick * 0.5

    # Front (-Y) and back (+Y) 5-point arrow polygons
    pts_2d = [
        (x0, -hh * 0.94),
        (x1, -hh),
        (x2, 0.0),
        (x1, hh),
        (x0, hh * 0.96),
    ]
    v_front = [bm.verts.new(Vector((x, -ht, z))) for x, z in pts_2d]
    v_back = [bm.verts.new(Vector((x, ht, z))) for x, z in pts_2d]

    bm.faces.new(v_front)
    bm.faces.new(list(reversed(v_back)))
    n = len(pts_2d)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((v_front[i], v_back[i], v_back[ni], v_front[ni]))

    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.005, segments=1, affect='EDGES')
    return make_bmesh_obj(name, bm, mat, smooth=False)


def build_coopered_barrel(prefix, center, radius, height, mat_wood, mat_iron):
    """True bulged medieval coopered wooden barrel with recessed top lid and 3 raised iron hoops."""
    objs = []
    c = Vector(center)

    # Bulged barrel body
    bm = bmesh.new()
    segs = 16
    prof = [
        (0.00, 0.84),
        (0.15, 0.93),
        (0.50, 1.00),
        (0.85, 0.93),
        (1.00, 0.84),
    ]
    vrings = []
    for tf, rf in prof:
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            # Subtle stave polygon facet
            stave = 1.0 + 0.018 * math.cos(a * segs)
            ring.append(bm.verts.new(c + Vector((math.cos(a) * radius * rf * stave, math.sin(a) * radius * rf * stave, height * tf))))
        vrings.append(ring)
    for ri in range(len(vrings) - 1):
        ra, rb = vrings[ri], vrings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm.faces.new(list(reversed(vrings[0])))

    # Recessed top barrel head (creates authentic wooden lip rim!)
    top_inner = [bm.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * radius * 0.74,
                                          math.sin(2.0 * math.pi * k / segs) * radius * 0.74,
                                          height * 0.94))) for k in range(segs)]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((vrings[-1][k], vrings[-1][nk], top_inner[nk], top_inner[k]))
    bm.faces.new(top_inner)
    objs.append(make_bmesh_obj(f"{prefix}_Body", bm, mat_wood, smooth=False))

    # 3 forged-iron hoops cleanly proud of barrel surface
    for hi, (tz, rf) in enumerate([(0.16, 0.955), (0.50, 1.022), (0.84, 0.955)]):
        objs.append(add_faceted_cylinder(
            f"{prefix}_Hoop_{hi}", c + Vector((0, 0, height * tz)),
            radius * rf, radius * rf, 0.026, None, mat_iron, segs=16, bevel=0.002, smooth=True,
        ))
    return objs


def build_terrain_road_signpost():
    clear_scene()
    objs = []
    rng = random.Random(707)

    mat_earth = make_pbr_mat("Sign_Earth", "#4c4132", roughness=0.90, mobile_mat_type=0)
    mat_post = make_pbr_mat("Sign_Post", "#573f2c", roughness=0.86, mobile_mat_type=0)
    mat_board1 = make_pbr_mat("Sign_Board1", "#6b4f35", roughness=0.84, mobile_mat_type=0)
    mat_board2 = make_pbr_mat("Sign_Board2", "#5e452e", roughness=0.84, mobile_mat_type=0)
    mat_board3 = make_pbr_mat("Sign_Board3", "#73573b", roughness=0.84, mobile_mat_type=0)
    mat_stone1 = make_pbr_mat("Sign_Stone1", "#6d6f6e", roughness=0.86, mobile_mat_type=0)
    mat_stone2 = make_pbr_mat("Sign_Stone2", "#585b5e", roughness=0.88, mobile_mat_type=0)
    mat_moss = make_pbr_mat("Sign_Moss", "#4b6930", roughness=0.86, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Sign_Iron", "#2b2f36", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat(
        "Sign_LanternGlow", "#ffaa33", roughness=0.22,
        emission_hex="#ffaa33", emission_strength=3.5, mobile_mat_type=3,
    )
    mat_barrel = make_pbr_mat("Sign_BarrelWood", "#644830", roughness=0.84, mobile_mat_type=0)
    mat_crate_f = make_pbr_mat("Sign_CrateFrame", "#5a412c", roughness=0.86, mobile_mat_type=0)
    mat_crate_p = make_pbr_mat("Sign_CratePlank", "#74573b", roughness=0.84, mobile_mat_type=0)
    mat_grass = make_pbr_mat("Sign_Grass", "#4e6e31", roughness=0.84, mobile_mat_type=0)
    mat_flower_y = make_pbr_mat("Sign_FlowerYellow", "#deb841", roughness=0.72, mobile_mat_type=0)
    mat_flower_p = make_pbr_mat("Sign_FlowerPurple", "#8562b0", roughness=0.72, mobile_mat_type=0)

    # 1. Grounded roadside earth & mossy cairn pad (~1.0 x 1.0 tile footprint)
    objs.append(add_ground_turf_pad("Sign_GroundPad", (0.0, 0.0, 0.0), rx=0.52, ry=0.50, height=0.055, mat=mat_earth, seed=71))

    # 2. Mossy Stone Mile-Cairn Base wedging the crossroads post upright
    cairn_center = Vector((0.0, 0.04, 0.0))
    # Lower ring of 8 fieldstones
    for i in range(8):
        a = (2.0 * math.pi * i / 8.0) + rng.uniform(-0.18, 0.18)
        dist = rng.uniform(0.18, 0.25)
        sx = cairn_center.x + math.cos(a) * dist
        sy = cairn_center.y + math.sin(a) * dist
        smat = mat_stone1 if (i % 2 == 0) else mat_stone2
        objs.append(add_craggy_rock(
            f"Sign_CairnLow_{i}", (sx, sy, 0.015),
            (rng.uniform(0.09, 0.13), rng.uniform(0.08, 0.11), rng.uniform(0.11, 0.15)),
            smat, rot_deg(0, 0, rng.uniform(0, 180)), seed=710 + i, subdivs=1,
        ))
    # Upper ring of 6 stacked cairn stones
    for i in range(6):
        a = (2.0 * math.pi * i / 6.0) + 0.35 + rng.uniform(-0.18, 0.18)
        dist = rng.uniform(0.12, 0.17)
        sx = cairn_center.x + math.cos(a) * dist
        sy = cairn_center.y + math.sin(a) * dist
        smat = mat_stone2 if (i % 2 == 0) else mat_stone1
        objs.append(add_craggy_rock(
            f"Sign_CairnHi_{i}", (sx, sy, 0.125),
            (rng.uniform(0.075, 0.105), rng.uniform(0.068, 0.095), rng.uniform(0.095, 0.13)),
            smat, rot_deg(0, 0, rng.uniform(0, 180)), seed=720 + i, subdivs=1,
        ))
    # Moss tufts hugging the stone cairn
    objs.append(add_moss_cap("Sign_CairnMoss1", (0.14, 0.12, 0.20), 0.12, 0.10, 0.045, mat_moss, seed=728, rot_z=20))
    objs.append(add_moss_cap("Sign_CairnMoss2", (-0.15, 0.08, 0.18), 0.11, 0.09, 0.040, mat_moss, seed=729, rot_z=-35))

    # 3. Weathered Chamfered Oak Crossroads Post (height ~2.08u, slight rustic lean — exact concentric axis!)
    post_rot = rot_deg(1.4, -1.6, 5.0)
    post_h = 2.02
    post_c = cairn_center + Vector((0.0, 0.0, post_h * 0.5 + 0.02))
    objs.append(add_faceted_box("Sign_MainPost", post_c, (0.128, 0.128, post_h), post_rot, mat_post, bevel=0.012))

    def post_axis(z_local):
        """Exact point along the tilted main post's central axis (0=post base, post_h=post top)."""
        return post_c + (post_rot @ Vector((0.0, 0.0, z_local - post_h * 0.5)))

    # Pyramidal weathered post finial cap + iron collar band (100% concentric with post top!)
    objs.append(add_faceted_cylinder(
        "Sign_PostCap", post_axis(post_h + 0.036), 0.095, 0.014, 0.072,
        post_rot @ rot_deg(0, 0, 45), mat_post, segs=4, bevel=0.004, smooth=False,
    ))
    objs.append(add_faceted_box(
        "Sign_PostIronBand", post_axis(1.32),
        (0.144, 0.144, 0.036), post_rot, mat_iron, bevel=0.003,
    ))

    # 4. Three Angled Pointed Wooden Directional Signboards at varied heights & dynamic crossroads angles
    mat_letter = make_pbr_mat("Sign_Lettering", "#2d2015", roughness=0.90, mobile_mat_type=0)
    boards_spec = [
        ("Sign_BoardA", 1.85, -18.0,  2.5, 0.58, 0.138, 0.028, mat_board1),
        ("Sign_BoardB", 1.67, 108.0, -3.0, 0.54, 0.130, 0.028, mat_board2),
        ("Sign_BoardC", 1.49, 212.0,  2.0, 0.52, 0.126, 0.028, mat_board3),
    ]
    for bname, bz, byaw, bpitch, blen, bh, bth, bmat in boards_spec:
        bobj = build_pointed_signboard(bname, blen, bh, bth, bmat)
        # Mount cleanly OUTSIDE the post face along local -Y of board (clearance > 0.015!)
        b_rot = post_rot @ rot_deg(0.0, bpitch, byaw)
        post_axis_pt = post_axis(bz)
        out_dir = b_rot @ Vector((0.0, -1.0, 0.0))
        b_pos = post_axis_pt + out_dir * (0.064 + bth * 0.5 + 0.004)
        bobj.location = b_pos
        bobj.rotation_euler = b_rot.to_euler()
        objs.append(bobj)
        # Iron mounting strap on board front face
        nail_pos = b_pos + out_dir * (bth * 0.5 + 0.008)
        objs.append(add_faceted_box(
            f"{bname}_IronStrap", nail_pos, (0.042, 0.012, bh * 0.72), b_rot, mat_iron, bevel=0.002,
        ))
        # Subtle carved medieval inscription brand lines along both signboard faces (cleanly proud by 0.007!)
        for face_sign in (-1.0, 1.0):
            for row_z, row_w in [(0.020, blen * 0.44), (-0.022, blen * 0.34)]:
                l_pos = b_pos + (b_rot @ Vector((blen * 0.34, face_sign * (bth * 0.5 + 0.005), row_z)))
                objs.append(add_faceted_box(
                    f"{bname}_Text_{int(face_sign)}_{int(row_z*100)}", l_pos, (row_w, 0.008, 0.014),
                    b_rot, mat_letter, bevel=0.001,
                ))

    # 5. Curved Forged-Iron Bracket & Glowing Warm-Amber Medieval Road Lantern
    br_yaw = math.radians(-42.0)
    br_dir = Vector((math.cos(br_yaw), math.sin(br_yaw), 0.0))
    br_orig = post_axis(1.56)
    bm_br = bmesh.new()
    # Main curved horizontal/arched bracket arm
    arm_pts = [
        br_orig + br_dir * 0.055,
        br_orig + br_dir * 0.16 + Vector((0, 0, 0.055)),
        br_orig + br_dir * 0.28 + Vector((0, 0, 0.065)),
        br_orig + br_dir * 0.36 + Vector((0, 0, 0.018)),
    ]
    loft_tube(bm_br, arm_pts, [0.015, 0.014, 0.013, 0.011], segs=6)
    # Decorative S-scroll diagonal iron brace underneath
    brace_pts = [
        br_orig + br_dir * 0.055 + Vector((0, 0, -0.22)),
        br_orig + br_dir * 0.14 + Vector((0, 0, -0.10)),
        br_orig + br_dir * 0.22 + Vector((0, 0, 0.01)),
        br_orig + br_dir * 0.25 + Vector((0, 0, 0.055)),
    ]
    loft_tube(bm_br, brace_pts, [0.012, 0.011, 0.010, 0.010], segs=6)
    objs.append(make_bmesh_obj("Sign_IronBracket", bm_br, mat_iron, smooth=True))

    # Mounting iron backplate on post
    objs.append(add_faceted_box(
        "Sign_BracketPlate", br_orig + br_dir * 0.068 + Vector((0, 0, -0.10)),
        (0.020, 0.068, 0.28), rot_deg(0, 0, math.degrees(br_yaw)), mat_iron, bevel=0.003,
    ))

    # Hanging medieval glowing road lantern
    hang_pt = arm_pts[-1] + Vector((0, 0, -0.006))
    objs.extend(build_medieval_lantern("Sign_Lantern", hang_pt, scale=1.08, mat_iron=mat_iron, mat_glow=mat_glow, yaw_deg=-25))

    # 6. Banded Wooden Travel Barrel & Weathered Supply Crate tucked at the foot!
    objs.extend(build_coopered_barrel("Sign_Barrel", (0.28, -0.20, 0.015), radius=0.165, height=0.42, mat_wood=mat_barrel, mat_iron=mat_iron))
    objs.extend(build_wooden_crate("Sign_Crate", (-0.27, -0.19, 0.015), (0.32, 0.28, 0.26), rot_z_deg=24, mat_frame=mat_crate_f, mat_plank=mat_crate_p, mat_iron=mat_iron))

    # 7. Roadside grass tufts & delicate alpine wildflowers around mile-cairn
    bm_gr = bmesh.new()
    for gi, (gx, gy) in enumerate([(-0.34, 0.16), (0.34, 0.18), (0.04, -0.34), (-0.12, 0.34), (0.20, 0.30)]):
        add_grass_tuft(bm_gr, (gx, gy, 0.025), height=0.14, spread=0.09, blades=6, seed=750 + gi)
    objs.append(make_bmesh_obj("Sign_Grass", bm_gr, mat_grass, smooth=False))

    # Tiny wildflower blossoms perched on grass tips
    bm_fy, bm_fp = bmesh.new(), bmesh.new()
    for fi, (fx, fy, fz, is_y) in enumerate([
        (-0.32, 0.15, 0.135, True), (-0.37, 0.19, 0.120, True),
        (0.33, 0.20, 0.130, False), (0.36, 0.14, 0.115, False),
        (0.06, -0.32, 0.125, True), (-0.11, 0.33, 0.130, False),
    ]):
        sub = bmesh.new()
        bmesh.ops.create_icosphere(sub, subdivisions=1, radius=0.022)
        bmesh.ops.transform(sub, matrix=Matrix.Translation(Vector((fx, fy, fz))), verts=sub.verts)
        tbm = bm_fy if is_y else bm_fp
        vmap = [tbm.verts.new(v.co) for v in sub.verts]
        for f in sub.faces:
            tbm.faces.new([vmap[v.index] for v in f.verts])
        sub.free()
    objs.append(make_bmesh_obj("Sign_FlowersYellow", bm_fy, mat_flower_y, smooth=False))
    objs.append(make_bmesh_obj("Sign_FlowersPurple", bm_fp, mat_flower_p, smooth=False))

    export_and_verify_terrain("terrain_road_signpost", objs, mobile_target_tris=9500)


# ---------------------------------------------------------------------------
# PIECE 4: terrain_mine_entrance (Abandoned Roman Silver Mine Portal)
# ---------------------------------------------------------------------------

def add_ore_crystal_cluster(prefix, base_pt, normal_dir, scale, mat_silver, seed=1):
    """Build a jagged glinting cluster of 4–6 faceted hexagonal pale-silver ore crystals jutting from rock."""
    rng = random.Random(seed)
    bm = bmesh.new()
    n_dir = Vector(normal_dir).normalized()
    q_base = Vector((0, 0, 1)).rotation_difference(n_dir)

    for ci in range(5):
        clen = rng.uniform(0.14, 0.28) * scale * (1.25 if ci == 0 else 0.85)
        crad = clen * rng.uniform(0.18, 0.26)
        tilt_x = rng.uniform(-34, 34) if ci > 0 else rng.uniform(-10, 10)
        tilt_y = rng.uniform(-34, 34) if ci > 0 else rng.uniform(-10, 10)
        q_c = q_base @ Euler((math.radians(tilt_x), math.radians(tilt_y), rng.uniform(0, 6.28)), 'XYZ').to_quaternion()

        sub = bmesh.new()
        segs = 6
        bot_r = [sub.verts.new(Vector((math.cos(2*math.pi*k/segs)*crad, math.sin(2*math.pi*k/segs)*crad, -0.04*scale))) for k in range(segs)]
        mid_r = [sub.verts.new(Vector((math.cos(2*math.pi*k/segs)*crad*0.86, math.sin(2*math.pi*k/segs)*crad*0.86, clen*0.72))) for k in range(segs)]
        tip = sub.verts.new(Vector((0.0, 0.0, clen)))
        for k in range(segs):
            nk = (k + 1) % segs
            sub.faces.new((bot_r[k], bot_r[nk], mid_r[nk], mid_r[k]))
            sub.faces.new((mid_r[k], mid_r[nk], tip))
        sub.faces.new(list(reversed(bot_r)))

        off = q_base @ Vector((rng.uniform(-0.05, 0.05) * scale, rng.uniform(-0.05, 0.05) * scale, 0.0))
        bmesh.ops.transform(sub, matrix=Matrix.Translation(Vector(base_pt) + off) @ q_c.to_matrix().to_4x4(), verts=sub.verts)
        vmap = [bm.verts.new(v.co) for v in sub.verts]
        for f in sub.faces:
            bm.faces.new([vmap[v.index] for v in f.verts])
        sub.free()

    return make_bmesh_obj(f"{prefix}_OreCluster", bm, mat_silver, smooth=False)


def build_miners_pickaxe(prefix, base_pt, lean_rot_deg, mat_wood, mat_iron):
    """Forged-iron miner's pickaxe with tapered ash haft, forged socket collar & curved double-pointed head."""
    objs = []
    rm = rot_deg(*lean_rot_deg)
    c = Vector(base_pt)

    def to_w(lp):
        return c + (rm @ Vector(lp))

    # Tapered ash wood handle (length ~0.82u)
    bm_h = bmesh.new()
    h_pts = [to_w((0, 0, 0.0)), to_w((0, 0, 0.42)), to_w((0, 0, 0.78)), to_w((0, 0, 0.85))]
    loft_tube(bm_h, h_pts, [0.020, 0.022, 0.026, 0.024], segs=8)
    objs.append(make_bmesh_obj(f"{prefix}_Haft", bm_h, mat_wood, smooth=True))

    # Forged-iron eye collar at Z=0.76
    objs.append(add_faceted_box(f"{prefix}_Collar", to_w((0, 0, 0.76)), (0.068, 0.056, 0.072), rm, mat_iron, bevel=0.006))

    # Curved double-pointed forged iron pick head (spike on left, chisel adze on right)
    bm_p = bmesh.new()
    p_pts = [
        to_w((-0.26, 0, 0.67)),
        to_w((-0.14, 0, 0.74)),
        to_w((0.0, 0, 0.765)),
        to_w((0.14, 0, 0.74)),
        to_w((0.25, 0, 0.675)),
    ]
    p_rads = [0.005, 0.022, 0.030, 0.024, 0.010]
    loft_tube(bm_p, p_pts, p_rads, segs=6, aspect_x=0.75, aspect_y=1.15)
    objs.append(make_bmesh_obj(f"{prefix}_PickHead", bm_p, mat_iron, smooth=False))
    return objs


def build_terrain_mine_entrance():
    clear_scene()
    objs = []
    rng = random.Random(909)

    mat_rock_m = make_pbr_mat("Mine_RockMid", "#4b4e54", roughness=0.86, mobile_mat_type=0)
    mat_rock_d = make_pbr_mat("Mine_RockDark", "#393c42", roughness=0.88, mobile_mat_type=0)
    mat_rock_l = make_pbr_mat("Mine_RockLight", "#595d64", roughness=0.84, mobile_mat_type=0)
    mat_void = make_pbr_mat("Mine_TunnelVoid", "#0c0d11", roughness=0.98, specular=0.04, mobile_mat_type=0)
    mat_timber = make_pbr_mat("Mine_Timber", "#523b28", roughness=0.86, mobile_mat_type=0)
    mat_timber_d = make_pbr_mat("Mine_TimberDark", "#3f2d1e", roughness=0.88, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Mine_Iron", "#2b2f36", metallic=0.84, roughness=0.36, mobile_mat_type=1)
    mat_silver = make_pbr_mat("Mine_SilverOre", "#b8c6d4", metallic=0.88, roughness=0.24, coat=0.18, mobile_mat_type=1)
    mat_glow = make_pbr_mat(
        "Mine_LanternGlow", "#ff9922", roughness=0.20,
        emission_hex="#ff9922", emission_strength=3.8, mobile_mat_type=3,
    )
    mat_moss = make_pbr_mat("Mine_Moss", "#3c522d", roughness=0.88, mobile_mat_type=0)
    mat_crate_f = make_pbr_mat("Mine_CrateFrame", "#58402b", roughness=0.86, mobile_mat_type=0)
    mat_crate_p = make_pbr_mat("Mine_CratePlank", "#6f5439", roughness=0.84, mobile_mat_type=0)
    mat_haft = make_pbr_mat("Mine_PickHaft", "#6e5136", roughness=0.84, mobile_mat_type=0)
    mat_floor = make_pbr_mat("Mine_FloorEarth", "#403a34", roughness=0.90, mobile_mat_type=0)

    # 1. Grounded rocky mine threshold apron (~3.1 x 1.95 footprint)
    objs.append(add_ground_turf_pad("Mine_ThresholdPad", (0.0, -0.04, 0.0), rx=1.56, ry=0.96, height=0.065, mat=mat_floor, seed=91))

    # Flagstone threshold paving leading into the mine tunnel
    for fi, (fx, fy, fw, fd, fyaw) in enumerate([
        (-0.32, -0.78, 0.42, 0.30, 8),
        (0.18, -0.80, 0.46, 0.32, -6),
        (-0.08, -0.46, 0.50, 0.34, 4),
        (-0.46, -0.42, 0.36, 0.28, -12),
        (0.42, -0.44, 0.38, 0.30, 10),
    ]):
        objs.append(add_faceted_box(
            f"Mine_Flagstone_{fi}", Vector((fx, fy, 0.046)), (fw, fd, 0.045),
            rot_deg(0, 0, fyaw), mat_rock_l if (fi % 2 == 0) else mat_rock_m, bevel=0.010,
        ))

    # Subtle weathered mine-cart track sleepers & twin forged iron rails emerging from the tunnel!
    for si, sy in enumerate([-0.74, -0.50, -0.26, -0.02, 0.22, 0.46]):
        objs.append(add_faceted_box(
            f"Mine_Sleeper_{si}", Vector((0.0, sy, 0.070)), (0.92, 0.095, 0.036),
            rot_deg(0, 0, rng.uniform(-2.5, 2.5)), mat_timber_d, bevel=0.005,
        ))
    for rx_i, rx in enumerate([-0.34, 0.34]):
        objs.append(add_faceted_box(
            f"Mine_Rail_{rx_i}", Vector((rx, -0.14, 0.098)), (0.042, 1.38, 0.032),
            None, mat_iron, bevel=0.004,
        ))

    # 2. Rugged Jagged Dark Pyrenean Cliff Rock Face Framing the Portal (ZERO rock clipping inside tunnel!)
    def carve_rock_clear_of_tunnel(obj, role="side"):
        """Guarantee mathematically that NO cliff rock vertex invades the tunnel opening or Roman lintel!"""
        mw = obj.matrix_world
        inv = mw.inverted()
        for v in obj.data.vertices:
            wp = mw @ v.co
            if role == "side":
                # Keep side cliff walls strictly outside |x| >= 0.88 in front of the dark back wall (y < 0.54)
                if wp.y < 0.54 and wp.z < 2.12 and abs(wp.x) < 0.88:
                    wp.x = (0.88 if wp.x >= 0.0 else -0.88)
                    v.co = inv @ wp
            elif role == "back":
                # Keep back cliff hill strictly behind y >= 0.52 so it NEVER pokes through Mine_TunnelVoidBack!
                if wp.y < 0.52 and abs(wp.x) < 0.92 and wp.z < 2.12:
                    wp.y = 0.52
                    v.co = inv @ wp
            elif role == "brow":
                # Keep overhanging brow strictly ABOVE the Roman timber lintel (z >= 2.10) in the portal zone!
                if abs(wp.x) < 1.12 and wp.y < 0.50 and wp.z < 2.12:
                    wp.z = 2.12
                    v.co = inv @ wp
        obj.data.update()

    rock_spec = [
        # Left cliff wall + outer shoulder (role="side")
        ("Mine_CliffL1", (-1.22, 0.06, 0.0), (0.56, 0.72, 1.98), mat_rock_m, 12, 911, "side"),
        ("Mine_CliffL2", (-1.38, 0.36, 0.0), (0.48, 0.62, 1.62), mat_rock_d, -18, 912, "side"),
        ("Mine_CliffL3", (-1.06, 0.48, 0.0), (0.56, 0.56, 2.22), mat_rock_m, 26, 913, "side"),
        ("Mine_CliffL4", (-1.42, -0.26, 0.0), (0.36, 0.44, 1.12), mat_rock_l, -28, 914, "side"),
        # Right cliff wall + outer shoulder (role="side")
        ("Mine_CliffR1", (1.22, 0.08, 0.0), (0.56, 0.72, 2.00), mat_rock_m, -14, 915, "side"),
        ("Mine_CliffR2", (1.40, 0.38, 0.0), (0.48, 0.60, 1.58), mat_rock_d, 22, 916, "side"),
        ("Mine_CliffR3", (1.06, 0.50, 0.0), (0.58, 0.56, 2.26), mat_rock_m, -20, 917, "side"),
        ("Mine_CliffR4", (1.46, -0.24, 0.0), (0.34, 0.42, 0.96), mat_rock_l, 32, 918, "side"),
        # Solid back rock hill mass closing the tunnel strictly behind Y >= 0.52 (role="back")
        ("Mine_CliffBack1", (0.0, 0.78, 0.0), (1.18, 0.38, 2.42), mat_rock_d, 4, 919, "back"),
        ("Mine_CliffBack2", (-0.66, 0.72, 0.0), (0.68, 0.40, 2.16), mat_rock_m, -12, 920, "back"),
        ("Mine_CliffBack3", (0.66, 0.74, 0.0), (0.68, 0.40, 2.20), mat_rock_m, 16, 921, "back"),
    ]
    for rname, rpos, rrad, rmat, ryaw, rsd, role in rock_spec:
        robj = add_craggy_rock(rname, rpos, rrad, rmat, rot_deg(0, 0, ryaw), seed=rsd, subdivs=2, strata=0.22)
        carve_rock_clear_of_tunnel(robj, role=role)
        objs.append(robj)

    # Overhanging craggy rocky brow spanning cleanly ABOVE the Roman timber lintel (Z >= 2.12..2.74!)
    brow_spec = [
        ("Mine_BrowC",  (0.00, 0.16, 2.38), (0.96, 0.72, 0.44), mat_rock_m, 6, 931),
        ("Mine_BrowL",  (-0.74, 0.14, 2.32), (0.66, 0.64, 0.42), mat_rock_l, -18, 932),
        ("Mine_BrowR",  (0.74, 0.16, 2.34), (0.66, 0.64, 0.44), mat_rock_d, 15, 933),
        ("Mine_BrowPeak", (-0.10, 0.38, 2.52), (0.78, 0.52, 0.38), mat_rock_l, 22, 934),
        ("Mine_BrowEdgeL", (-0.48, -0.26, 2.26), (0.44, 0.32, 0.24), mat_rock_d, -10, 935),
        ("Mine_BrowEdgeR", (0.48, -0.24, 2.28), (0.44, 0.32, 0.24), mat_rock_m, 14, 936),
    ]
    for rname, rpos, rrad, rmat, ryaw, rsd in brow_spec:
        bobj = add_craggy_rock(rname, rpos, rrad, rmat, rot_deg(0, 0, ryaw), seed=rsd, subdivs=2, strata=0.20, flat_base=False)
        carve_rock_clear_of_tunnel(bobj, role="brow")
        objs.append(bobj)

    # Hanging stalactite-like jagged rock fangs perched just above the brow overhang (never blocking lintel!)
    for si, (sx, sy, sz, sh) in enumerate([
        (-0.88, -0.34, 2.24, 0.18),
        (0.06, -0.44, 2.26, 0.15),
        (0.86, -0.34, 2.24, 0.18),
    ]):
        objs.append(add_faceted_cylinder(
            f"Mine_Stalactite_{si}", Vector((sx, sy, sz - sh * 0.45)), 0.014, 0.072, sh,
            rot_deg(rng.uniform(-5, 5), rng.uniform(-5, 5), si * 40), mat_rock_d, segs=6, bevel=0.003, smooth=False,
        ))

    # Loose talus boulders around outer rock base
    objs.append(add_craggy_rock("Mine_TalusL1", (-1.44, -0.58, 0.0), (0.28, 0.24, 0.28), mat_rock_l, rot_deg(0, 0, 24), seed=941, subdivs=1))
    objs.append(add_craggy_rock("Mine_TalusL2", (-1.18, -0.76, 0.0), (0.20, 0.17, 0.18), mat_rock_d, rot_deg(0, 0, -40), seed=942, subdivs=1))
    objs.append(add_craggy_rock("Mine_TalusR1", (1.46, -0.52, 0.0), (0.24, 0.22, 0.24), mat_rock_d, rot_deg(0, 0, 18), seed=943, subdivs=1))

    # Damp mountain moss draped on upper cliff ledges & rear rock
    objs.append(add_moss_cap("Mine_CliffMoss1", (-0.86, 0.16, 2.48), 0.34, 0.26, 0.07, mat_moss, seed=945, rot_z=20))
    objs.append(add_moss_cap("Mine_CliffMoss2", (0.76, 0.24, 2.52), 0.30, 0.24, 0.065, mat_moss, seed=946, rot_z=-15))
    objs.append(add_moss_cap("Mine_CliffMoss3", (-1.38, -0.22, 1.05), 0.22, 0.18, 0.055, mat_moss, seed=947, rot_z=32))
    objs.append(add_moss_cap("Mine_CliffMossBack", (0.04, 0.72, 2.38), 0.42, 0.24, 0.075, mat_moss, seed=948, rot_z=8))

    # 3. Deep Shadowed Recessed Mine Tunnel Chamber & Pitch-Dark Interior Backing Slab
    # Tunnel clear opening spans X = -0.74..+0.74 (1.48u wide), Z = 0.06..1.90, Y = -0.42..+0.44!
    objs.append(add_faceted_box(
        "Mine_TunnelVoidBack", Vector((0.0, 0.44, 0.98)), (1.76, 0.10, 2.00), None, mat_void, bevel=0.0,
    ))
    objs.append(add_faceted_box("Mine_TunnelLinerL", Vector((-0.84, 0.02, 0.98)), (0.10, 0.94, 2.00), None, mat_void, bevel=0.0))
    objs.append(add_faceted_box("Mine_TunnelLinerR", Vector((0.84, 0.02, 0.98)), (0.10, 0.94, 2.00), None, mat_void, bevel=0.0))
    objs.append(add_faceted_box("Mine_TunnelLinerTop", Vector((0.0, 0.02, 1.98)), (1.78, 0.94, 0.10), None, mat_void, bevel=0.0))

    # 4. Heavy Weathered Oak Roman Timber Shoring Portal (Front Hero Frame Proud + Inner Recessed Frame!)
    def add_shoring_frame(tag, y_pos, width_clear, height_clear, t_mat, add_bolts=True):
        post_w = 0.21
        px = width_clear * 0.5 + post_w * 0.5
        # Left & right vertical shoring posts
        for sx, sname in [(-1.0, "L"), (1.0, "R")]:
            objs.append(add_faceted_box(
                f"{tag}_Post{sname}", Vector((sx * px, y_pos, height_clear * 0.5 + 0.02)),
                (post_w, post_w, height_clear + 0.04), rot_deg(0, sx * 1.2, 0), t_mat, bevel=0.014,
            ))
            if add_bolts:
                objs.append(add_faceted_box(
                    f"{tag}_Plinth{sname}", Vector((sx * px, y_pos, 0.095)),
                    (post_w + 0.06, post_w + 0.06, 0.15), None, mat_rock_l, bevel=0.012,
                ))

        # Heavy overhanging Roman top lintel cross-beam (cleanly proud of cliff!)
        lintel_w = width_clear + post_w * 2.0 + 0.42
        objs.append(add_faceted_box(
            f"{tag}_Lintel", Vector((0.0, y_pos, height_clear + 0.11)),
            (lintel_w, post_w + 0.03, 0.22), None, t_mat, bevel=0.015,
        ))

        # Sturdy 45-degree angled Roman knee-braces locking posts to top lintel!
        for sx, sname in [(-1.0, "L"), (1.0, "R")]:
            bx = sx * (width_clear * 0.5 - 0.14)
            bz = height_clear - 0.16
            objs.append(add_faceted_box(
                f"{tag}_KneeBrace{sname}", Vector((bx, y_pos, bz)),
                (0.56, post_w * 0.76, 0.135), rot_deg(0, sx * 45.0, 0), t_mat, bevel=0.010,
            ))

        # Heavy forged-iron joint strap plates & protruding square bolt heads (cleanly proud of timber!)
        if add_bolts:
            for sx, sname in [(-1.0, "L"), (1.0, "R")]:
                objs.append(add_faceted_box(
                    f"{tag}_IronPlate{sname}", Vector((sx * px, y_pos - post_w * 0.5 - 0.016, height_clear + 0.02)),
                    (0.14, 0.024, 0.36), None, mat_iron, bevel=0.004,
                ))
                for bi, bdz in enumerate([-0.11, 0.0, 0.11]):
                    objs.append(add_faceted_box(
                        f"{tag}_Bolt{sname}_{bi}", Vector((sx * px, y_pos - post_w * 0.5 - 0.032, height_clear + 0.02 + bdz)),
                        (0.038, 0.020, 0.038), None, mat_iron, bevel=0.003,
                    ))

    # Front hero Roman shoring portal proudly framing the cliff face at Y = -0.42 (clear opening 1.42 x 1.88!)
    add_shoring_frame("Mine_FrontFrame", y_pos=-0.42, width_clear=1.42, height_clear=1.88, t_mat=mat_timber, add_bolts=True)
    # Recessed inner shoring frame at Y = +0.06 for deep 3D dungeon tunnel feel!
    add_shoring_frame("Mine_InnerFrame", y_pos=0.06, width_clear=1.34, height_clear=1.82, t_mat=mat_timber_d, add_bolts=False)

    # Overhead rough timber lagging beams bridging front & inner frames
    for li, lx in enumerate([-0.54, -0.27, 0.0, 0.27, 0.54]):
        objs.append(add_faceted_box(
            f"Mine_Lagging_{li}", Vector((lx, -0.18, 1.98)),
            (0.16, 0.66, 0.075), rot_deg(0, rng.uniform(-2, 2), 0), mat_timber_d, bevel=0.006,
        ))

    # 5. Two Hanging Forged-Iron Mine Lanterns Glowing Warm Orange on Scrolled Iron Brackets!
    for sx, sname in [(-1.0, "L"), (1.0, "R")]:
        px = sx * 0.82
        py = -0.52
        pz = 1.48
        out_dir = Vector((sx * 0.55, -0.84, 0.0)).normalized()

        objs.append(add_faceted_box(
            f"Mine_LantPlate_{sname}", Vector((px, py - 0.012, pz - 0.08)),
            (0.068, 0.022, 0.26), rot_deg(0, 0, sx * -14), mat_iron, bevel=0.003,
        ))
        bm_b = bmesh.new()
        orig = Vector((px, py, pz))
        arm = [
            orig,
            orig + out_dir * 0.14 + Vector((0, 0, 0.05)),
            orig + out_dir * 0.28 + Vector((0, 0, 0.02)),
        ]
        loft_tube(bm_b, arm, [0.016, 0.014, 0.012], segs=6)
        brace = [
            orig + Vector((0, 0, -0.18)),
            orig + out_dir * 0.11 + Vector((0, 0, -0.07)),
            orig + out_dir * 0.19 + Vector((0, 0, 0.035)),
        ]
        loft_tube(bm_b, brace, [0.012, 0.011, 0.010], segs=6)
        objs.append(make_bmesh_obj(f"Mine_LantBracket_{sname}", bm_b, mat_iron, smooth=True))

        objs.extend(build_medieval_lantern(
            f"Mine_Lantern_{sname}", arm[-1] + Vector((0, 0, -0.005)),
            scale=1.14, mat_iron=mat_iron, mat_glow=mat_glow, yaw_deg=sx * 24,
        ))

    # 6. Bold Glinting Pale-Silver Ore Crystal Clusters Jutting Out of Wet Cliff Rock Walls!
    ore_sites = [
        ("Mine_OreL_Low",  (-1.12, -0.46, 0.64), (-0.52, -0.82, 0.26), 1.45, 961),
        ("Mine_OreL_High", (-1.08, -0.34, 1.76), (-0.36, -0.86, 0.34), 1.35, 962),
        ("Mine_OreR_Mid",  (1.14, -0.42, 1.08),  (0.50, -0.82, 0.26),  1.50, 963),
        ("Mine_OreBrow",   (0.36, -0.46, 2.34),  (0.18, -0.88, 0.42),  1.30, 964),
    ]
    for oname, opos, onrm, osc, osd in ore_sites:
        objs.append(add_ore_crystal_cluster(oname, opos, onrm, osc, mat_silver, seed=osd))

    # 7. Weathered Wooden Supply Crate + Silver Ore Nuggets + Leaning Iron Pickaxe + Left Mine Keg!
    objs.extend(build_wooden_crate(
        "Mine_SupplyCrate", (1.10, -0.68, 0.025), (0.44, 0.36, 0.36), rot_z_deg=-22,
        mat_frame=mat_crate_f, mat_plank=mat_crate_p, mat_iron=mat_iron,
    ))
    for ni, (nx, ny, nr) in enumerate([(1.06, -0.65, 0.052), (1.16, -0.70, 0.046), (1.11, -0.61, 0.042)]):
        objs.append(add_craggy_rock(
            f"Mine_CrateOre_{ni}", (nx, ny, 0.388), (nr * 1.15, nr, nr * 0.9),
            mat_silver, rot_deg(0, 0, ni * 55), seed=970 + ni, subdivs=1, flat_base=False,
        ))

    # Leaning Forged-Iron Miner's Pickaxe resting cleanly against the crate front-left edge!
    objs.extend(build_miners_pickaxe(
        "Mine_Pickaxe", base_pt=(0.74, -0.82, 0.03), lean_rot_deg=(-14, 18, -22),
        mat_wood=mat_haft, mat_iron=mat_iron,
    ))

    # Iron-banded wooden mining keg tucked beside the left portal timber
    objs.extend(build_coopered_barrel("Mine_LeftKeg", (-1.00, -0.66, 0.025), radius=0.16, height=0.40, mat_wood=mat_crate_p, mat_iron=mat_iron))

    export_and_verify_terrain("terrain_mine_entrance", objs, mobile_target_tris=9500)


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------

def main():
    targets = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()
    builders = [
        ("terrain_pine_cluster", build_terrain_pine_cluster),
        ("terrain_oak_wheat", build_terrain_oak_wheat),
        ("terrain_road_signpost", build_terrain_road_signpost),
        ("terrain_mine_entrance", build_terrain_mine_entrance),
    ]
    for tid, fn in builders:
        if targets and tid not in targets:
            continue
        print(f"\n================ BUILDING {tid} ================")
        fn()


if __name__ == "__main__":
    main()
