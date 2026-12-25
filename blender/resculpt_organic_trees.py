"""
MONTAILLOU: THE SEVEN HEARTHS — Museum-Grade Organic Tabletop Miniature Diorama Trees (Blender 5.2.1)

Rebuilds and overwrites our 4 most visible outdoor tree models with physical tabletop diorama
quality (hand-flocked multi-clump canopies, twisted gnarled bark trunks with exposed roots,
feathery drooping spruce boughs, and layered cascading weeping willow tresses):
  1. terrain_pine_cluster     (~3.0u x 2.8u, tallest ~4.4u) — Staggered Pyrenean spruce trio + rocks & ferns
  2. terrain_autumn_birch     (~2.8u x 2.6u, ~3.8u tall)    — Twin silver birches + airy flocked autumn crown
  3. terrain_oak_wheat        (~3.4u x 3.2u, ~4.2u tall)    — Ancient gnarled Pyrenean oak + 2 tied wheat sheaves
  4. kit_weeping_willow_tree  (~3.6u x 3.6u, ~4.3u tall)    — Ancient riverside weeping willow + 130+ hanging sprays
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
    clear_scene,
    export_and_verify_terrain,
    make_bmesh_obj,
    make_pbr_mat,
)


# ---------------------------------------------------------------------------
# Organic Material Factory (Matte Velvety Tabletop Miniature Finish)
# ---------------------------------------------------------------------------

def mat_foliage(name, hex_col, roughness=0.90, sheen=0.22):
    """Matte velvety miniature diorama flock / foliage material (zero plastic gloss)."""
    return make_pbr_mat(
        name,
        hex_col,
        metallic=0.0,
        roughness=roughness,
        coat=0.0,
        sheen=sheen,
        specular=0.10,
        mobile_mat_type=0,
    )


def mat_bark(name, hex_col, roughness=0.92):
    """Deep matte furrowed bark / wood material."""
    return make_pbr_mat(
        name,
        hex_col,
        metallic=0.0,
        roughness=roughness,
        coat=0.0,
        sheen=0.04,
        specular=0.14,
        mobile_mat_type=0,
    )


def mat_stone(name, hex_col, roughness=0.88):
    """Matte weathered Pyrenean limestone / river boulder material."""
    return make_pbr_mat(
        name,
        hex_col,
        metallic=0.0,
        roughness=roughness,
        coat=0.0,
        specular=0.18,
        mobile_mat_type=0,
    )


# ---------------------------------------------------------------------------
# Reusable Organic Sculpting Geometry Primitives
# ---------------------------------------------------------------------------

def _safe_frame(tangent, up_hint=None):
    t = tangent.normalized() if tangent.length > 1e-6 else Vector((0.0, 0.0, 1.0))
    ref = up_hint.normalized() if (up_hint is not None and up_hint.length > 1e-5) else Vector((0.0, 1.0, 0.0))
    if abs(t.dot(ref)) > 0.92:
        ref = Vector((1.0, 0.0, 0.0)) if abs(t.x) < 0.85 else Vector((0.0, 0.0, 1.0))
    ax = (ref - t * ref.dot(t)).normalized()
    ay = t.cross(ax).normalized()
    return t, ax, ay


def bm_add_bark_tube(
    bm,
    pts,
    rads,
    segs=10,
    flute_count=0,
    flute_amp=0.0,
    flute_twist=0.0,
    bark_rough=0.05,
    root_flare_amp=0.0,
    root_flare_end=0.22,
    cap_start=True,
    cap_end=True,
    phase=0.0,
):
    """
    Loft a curved organic bark trunk, bough, or root along 3D polyline `pts` with
    parallel-transport framing, root-buttress fluting, helical bark ridges, and smooth taper.
    """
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
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0.0, 0.0, 1.0)))

    _, ax, ay = _safe_frame(tangents[0])
    rings = []

    for i, (pt, rad, td) in enumerate(zip(pts, rads, tangents)):
        tv = i / float(max(1, n - 1))
        if i > 0:
            q = tangents[i - 1].rotation_difference(td)
            ax = q @ ax
            ax = (ax - td * ax.dot(td)).normalized()
            ay = td.cross(ax).normalized()

        # Root flare near base
        flare_t = max(0.0, 1.0 - tv / max(1e-4, root_flare_end)) if root_flare_amp > 0.0 else 0.0
        flare_mul = 1.0 + root_flare_amp * (flare_t ** 2.0)

        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            flute = 0.0
            if flute_count > 0 and flute_amp > 0.0:
                # Stronger fluting toward base and along muscular trunks
                flute_w = 0.45 + 0.55 * (1.0 - tv * 0.65)
                flute = math.cos(ang * flute_count + tv * flute_twist + phase) * flute_amp * flute_w
                # Buttress emphasis right at root collar
                if flare_t > 0.0:
                    flute += math.cos(ang * flute_count + phase) * (0.28 * root_flare_amp * (flare_t ** 1.8))

            bark_n = 0.0
            if bark_rough > 0.0:
                bark_n = bark_rough * (
                    0.6 * math.sin(ang * 5.0 + tv * 9.0 + phase * 1.7)
                    + 0.4 * math.cos(ang * 3.0 - tv * 13.0 + phase)
                )

            rr = max(0.004, rad * flare_mul * (1.0 + flute + bark_n))
            v_pos = pt + ax * (math.cos(ang) * rr) + ay * (math.sin(ang) * rr)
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


def bm_add_birch_lenticel_band(bm, pt, tangent, rad, band_h=0.028, arc_frac=0.65, yaw=0.0, proud=0.007, segs=8):
    """Add a slightly proud organic dark-bark horizontal lenticel band wrapping cleanly around a birch trunk."""
    td, ax, ay = _safe_frame(tangent)
    start_a = yaw - arc_frac * math.pi
    span_a = arc_frac * 2.0 * math.pi
    r_in = rad + 0.001
    r_out = rad + proud

    top_out, bot_out = [], []
    top_in, bot_in = [], []
    for k in range(segs + 1):
        u = k / float(segs)
        ang = start_a + span_a * u
        # Taper thickness softly at the two ends of the bark streak
        end_taper = math.sin(u * math.pi) ** 0.55
        hh = band_h * (0.35 + 0.65 * end_taper)
        ro = r_in + (r_out - r_in) * (0.3 + 0.7 * end_taper)
        d = ax * math.cos(ang) + ay * math.sin(ang)
        z_off = td * (math.sin(u * math.pi * 2.0) * band_h * 0.16)
        top_out.append(bm.verts.new(pt + z_off + d * ro + td * (hh * 0.5)))
        bot_out.append(bm.verts.new(pt + z_off + d * ro - td * (hh * 0.5)))
        top_in.append(bm.verts.new(pt + z_off + d * r_in + td * (hh * 0.42)))
        bot_in.append(bm.verts.new(pt + z_off + d * r_in - td * (hh * 0.42)))

    for k in range(segs):
        bm.faces.new((bot_out[k], bot_out[k + 1], top_out[k + 1], top_out[k]))
        bm.faces.new((top_out[k], top_out[k + 1], top_in[k + 1], top_in[k]))
        bm.faces.new((bot_in[k], bot_in[k + 1], bot_out[k + 1], bot_out[k]))
    # Cap both ends
    bm.faces.new((bot_in[0], bot_out[0], top_out[0], top_in[0]))
    bm.faces.new((bot_out[-1], bot_in[-1], top_in[-1], top_out[-1]))


def bm_add_flock_clump(
    bm,
    center,
    radius,
    rng,
    subdiv=1,
    squash_z=0.78,
    flat_bottom=0.72,
    lobe_amp=0.32,
    stretch_xy=(1.0, 1.0),
    rot_mat=None,
):
    """
    Sculpt a crisp, finely ruffled miniature diorama foliage flock sprig-cluster
    (3 overlapping angular leaf sub-tufts — NEVER smooth soap-bubble spheres!).
    """
    c = Vector(center)
    sub_tufts = [
        (Vector((0.0, 0.0, 0.0)), 0.78),
        (Vector((rng.uniform(-0.42, 0.42), rng.uniform(-0.42, 0.42), rng.uniform(-0.14, 0.24))) * radius, 0.56),
        (Vector((rng.uniform(-0.42, 0.42), rng.uniform(-0.42, 0.42), rng.uniform(-0.16, 0.22))) * radius, 0.50),
    ]
    for off, r_mul in sub_tufts:
        ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        verts = ret["verts"]
        p1 = rng.uniform(0.0, math.tau)
        p2 = rng.uniform(0.0, math.tau)
        p3 = rng.uniform(0.0, math.tau)
        rm = rot_mat if rot_mat is not None else Euler((
            rng.uniform(-0.55, 0.55),
            rng.uniform(-0.55, 0.55),
            rng.uniform(0.0, math.tau),
        ), "XYZ").to_matrix()
        rad = radius * r_mul
        for v in verts:
            u = v.co.normalized()
            n1 = math.sin(u.x * 3.7 + p1) * math.cos(u.y * 3.3 + p2) * math.sin(u.z * 3.5 + p3)
            n2 = math.sin((u.x + u.y) * 5.2 + p2) * math.cos((u.y - u.z) * 4.7 + p1)
            disp = 1.0 + lobe_amp * (0.55 * n1 + 0.45 * n2) + rng.uniform(-0.10, 0.10)
            lx = u.x * rad * stretch_xy[0] * disp
            ly = u.y * rad * stretch_xy[1] * disp
            lz = u.z * rad * squash_z * disp
            if lz < 0.0:
                lz *= flat_bottom
            v.co = c + off + (rm @ Vector((lx, ly, lz)))


def bm_add_organic_rock(bm, center, radii, rng, subdiv=2):
    """Sculpt a natural weathered Pyrenean limestone / river boulder (flat underside, faceted-organic planes)."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    verts = ret["verts"]
    p1, p2, p3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    rm = Euler((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 6.28)), "XYZ").to_matrix()
    c = Vector(center)
    rx, ry, rz = radii

    for v in verts:
        u = v.co.normalized()
        # Layered limestone bedding planes + gentle angular rock facets
        n1 = 0.16 * math.sin(u.x * 2.7 + p1) * math.cos(u.y * 2.5 + p2)
        n2 = 0.11 * math.cos(u.z * 3.8 + u.x * 2.1 + p3)
        d = 1.0 + n1 + n2
        p = Vector((u.x * rx * d, u.y * ry * d, u.z * rz * d))
        p = rm @ p
        # Gently flatten bottom so boulders nestle solidly into soil
        if p.z < -rz * 0.28:
            p.z = -rz * 0.28 + (p.z + rz * 0.28) * 0.25
        v.co = c + p


def bm_add_moss_cushion(bm, center, rx, ry, rz, rng):
    """Low organic velvety moss cushion tucked into root crevices and boulder shoulders."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    verts = ret["verts"]
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    yaw = rng.uniform(0, 6.28)
    cy, sy = math.cos(yaw), math.sin(yaw)
    c = Vector(center)
    for v in verts:
        u = v.co.normalized()
        bump = 1.0 + 0.14 * math.sin(u.x * 3.8 + p1) * math.cos(u.y * 3.6 + p2)
        lx = u.x * rx * bump
        ly = u.y * ry * bump
        lz = max(-0.08 * rz, u.z * rz * bump)
        # Flatten underside cleanly
        if u.z < 0.0:
            lz = u.z * rz * 0.18
        wx = lx * cy - ly * sy
        wy = lx * sy + ly * cy
        v.co = c + Vector((wx, wy, lz))


def bm_add_root_tuft_ground(bm, anchor_pts, rng, edge_pad=0.34, max_h=0.075, n_rings=4, segs=28):
    """Omit wide brown base pad so trunks, gnarled roots, moss & stones emerge organically from terrain!"""
    return
    cx = sum(p[0] for p in anchor_pts) / len(anchor_pts)
    cy = sum(p[1] for p in anchor_pts) / len(anchor_pts)
    p1, p2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)

    # Compute natural organic hull radius along each ray angle from (cx, cy)
    ray_rads = []
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        dx, dy = math.cos(ang), math.sin(ang)
        best_r = 0.28
        for ax, ay, ar in anchor_pts:
            rx, ry = ax - cx, ay - cy
            proj = rx * dx + ry * dy
            perp = abs(-rx * dy + ry * dx)
            # Soft metaball-like envelope around each root/rock cluster
            if perp < (ar + edge_pad) * 1.45:
                reach = max(0.0, proj) + math.sqrt(max(0.0, (ar + edge_pad) ** 2 - (perp * 0.65) ** 2))
                if reach > best_r:
                    best_r = reach
        # Organic scalloped turf edge
        wobble = 1.0 + 0.09 * math.sin(ang * 3.0 + p1) + 0.06 * math.cos(ang * 5.0 + p2)
        ray_rads.append(best_r * wobble)

    # Smooth the ray radii slightly so transitions between root lobes are natural
    smooth_rads = []
    for k in range(segs):
        r_prev = ray_rads[(k - 1) % segs]
        r_curr = ray_rads[k]
        r_next = ray_rads[(k + 1) % segs]
        smooth_rads.append(0.25 * r_prev + 0.50 * r_curr + 0.25 * r_next)

    center_top = bm.verts.new(Vector((cx, cy, max_h)))
    center_bot = bm.verts.new(Vector((cx, cy, 0.0)))

    top_rings = []
    for ri in range(1, n_rings + 1):
        tr = ri / float(n_rings)
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            r = smooth_rads[k] * (tr ** 0.92)
            vx = cx + math.cos(ang) * r
            vy = cy + math.sin(ang) * r
            # Thin feathered rim tapering smoothly to z=0.008 at edge, gently mounded under trunks
            h_profile = max(0.0, (1.0 - tr ** 1.65)) * max_h
            # Add subtle mounding near anchor points
            extra = 0.0
            for ax, ay, ar in anchor_pts:
                d = math.hypot(vx - ax, vy - ay)
                if d < ar * 1.4:
                    extra = max(extra, (1.0 - d / (ar * 1.4)) ** 1.5 * (max_h * 0.55))
            vz = max(0.006, (h_profile + extra * (1.0 - tr * 0.85)) * (0.92 + 0.08 * math.sin(vx * 5.0 + vy * 4.5)))
            if ri == n_rings:
                vz = 0.010
            ring.append(bm.verts.new(Vector((vx, vy, vz))))
        top_rings.append(ring)

    # Outer bottom rim at exact Z = 0.0
    bot_ring = []
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        r = smooth_rads[k] * 0.985
        bot_ring.append(bm.verts.new(Vector((cx + math.cos(ang) * r, cy + math.sin(ang) * r, 0.0))))

    # Top center fan
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_top, top_rings[0][k], top_rings[0][nk]))
    # Top concentric quads
    for ri in range(n_rings - 1):
        ra, rb = top_rings[ri], top_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm.faces.new((ra[k], rb[k], rb[nk], ra[nk]))
    # Thin beveled edge down to Z=0.0
    outer_top = top_rings[-1]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((outer_top[k], bot_ring[k], bot_ring[nk], outer_top[nk]))
    # Flat bottom cap at Z=0.0
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((center_bot, bot_ring[nk], bot_ring[k]))


def bm_add_fern_cluster(bm, origin, rng, n_fronds=8, scale=1.0):
    """Build a delicate multi-frond woodland fern (arching rachis + serrated pinnae lobes)."""
    o = Vector(origin)
    for fi in range(n_fronds):
        yaw = (math.tau * fi / n_fronds) + rng.uniform(-0.22, 0.22)
        length = rng.uniform(0.28, 0.46) * scale
        arch_h = rng.uniform(0.11, 0.21) * scale
        width = rng.uniform(0.068, 0.105) * scale
        dir_xy = Vector((math.cos(yaw), math.sin(yaw), 0.0))
        side_xy = Vector((-math.sin(yaw), math.cos(yaw), 0.0))

        # 6-segment arching feathery fern blade with serrated leaflet pinch-waves
        segs = 6
        left_vs, mid_vs, right_vs = [], [], []
        for s in range(segs + 1):
            t = s / float(segs)
            # Graceful upward rise then outward droop
            dist = length * t
            z = arch_h * math.sin(t * math.pi * 0.78) - 0.045 * scale * (t ** 2.4)
            # Serrated leaflet modulation along frond
            w_env = math.sin(t * math.pi) ** 0.72 * (1.0 - 0.25 * t)
            serr = 1.0 + (0.22 if (s % 2 == 1 and 0 < s < segs) else -0.14)
            hw = width * w_env * serr
            p = o + dir_xy * dist + Vector((0.0, 0.0, z))
            v_raise = Vector((0.0, 0.0, 0.012 * scale * w_env))
            if s == segs:
                tip = bm.verts.new(p)
                left_vs.append(tip)
                mid_vs.append(tip)
                right_vs.append(tip)
            else:
                left_vs.append(bm.verts.new(p - side_xy * hw - v_raise))
                mid_vs.append(bm.verts.new(p + v_raise * 0.6))
                right_vs.append(bm.verts.new(p + side_xy * hw - v_raise))

        for s in range(segs):
            if s == segs - 1:
                bm.faces.new((left_vs[s], mid_vs[s], mid_vs[s + 1]))
                bm.faces.new((mid_vs[s], right_vs[s], mid_vs[s + 1]))
            else:
                bm.faces.new((left_vs[s], mid_vs[s], mid_vs[s + 1], left_vs[s + 1]))
                bm.faces.new((mid_vs[s], right_vs[s], right_vs[s + 1], mid_vs[s + 1]))


def bm_add_grass_blades(bm, origin, rng, count=7, height_range=(0.07, 0.14), spread=0.08):
    """Tiny organic tuft of curved slender grass blades for ground/root transitions."""
    o = Vector(origin)
    for i in range(count):
        ang = rng.uniform(0.0, math.tau)
        off = Vector((math.cos(ang), math.sin(ang), 0.0)) * rng.uniform(0.0, spread)
        h = rng.uniform(*height_range)
        lean = rng.uniform(0.025, 0.065)
        w = rng.uniform(0.009, 0.015)
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        s = Vector((-math.sin(ang), math.cos(ang), 0.0))
        base = o + off
        mid = base + d * (lean * 0.42) + Vector((0.0, 0.0, h * 0.56))
        tip = base + d * lean + Vector((0.0, 0.0, h))
        b0 = bm.verts.new(base - s * w)
        b1 = bm.verts.new(base + s * w)
        m0 = bm.verts.new(mid - s * (w * 0.58))
        m1 = bm.verts.new(mid + s * (w * 0.58))
        tv = bm.verts.new(tip)
        bm.faces.new((b0, b1, m1, m0))
        bm.faces.new((m0, m1, tv))


# ---------------------------------------------------------------------------
# MODEL 1: terrain_pine_cluster
# Trio of staggered Pyrenean spruces (4.4u, 3.3u, 2.4u), furrowed bark trunks,
# 9–11 overlapping feathery drooping conifer bough tiers, mossy boulders & ferns
# ---------------------------------------------------------------------------

def _bm_add_needle_plume(bm, origin, direction, length, width, thick, droop, upturn, rng):
    """
    Build a 3D sculpted feathery spruce needle-plume: a solid 4-sided bowed chevron prism
    that arches outward, droops gracefully, upturns gently at the tip, and has subtle
    needle-bundle width undulation so it looks lush and feathery from EVERY viewing angle.
    """
    d_xy = Vector((direction.x, direction.y, 0.0))
    if d_xy.length < 1e-5:
        d_xy = Vector((1.0, 0.0, 0.0))
    d_xy.normalize()
    side = Vector((-d_xy.y, d_xy.x, 0.0))
    up = Vector((0.0, 0.0, 1.0))

    # 5 lengthwise stations from base to soft feathery tip
    segs = 5
    rings = []
    # Base anchor vertex (tucked into branch axis)
    base_pt = origin - d_xy * (length * 0.08) + up * (thick * 0.15)
    v_base = bm.verts.new(base_pt)

    for s in range(1, segs):
        t = s / float(segs)
        # Parabolic drooping bough curve with gentle upturned tip
        z_curve = -droop * (t ** 1.35) + upturn * (t ** 3.2)
        p = origin + d_xy * (length * t) + up * z_curve

        # Feathery width envelope: broad through middle, subtle serration, tapering to tip
        env = math.sin(t * math.pi * 0.88) ** 0.72 * (1.0 - 0.18 * t)
        serr = 1.0 + (0.14 if s % 2 == 1 else -0.09)
        hw = width * env * serr * 0.5
        ht_top = thick * env * 0.58
        ht_bot = thick * env * 0.42
        # Slight downward arch on outer edges of chevron needle spray
        edge_drop = -thick * env * 0.30

        v_top = bm.verts.new(p + up * ht_top)
        v_r = bm.verts.new(p + side * hw + up * edge_drop)
        v_bot = bm.verts.new(p - up * ht_bot)
        v_l = bm.verts.new(p - side * hw + up * edge_drop)
        rings.append((v_top, v_r, v_bot, v_l))

    tip_pt = origin + d_xy * length + up * (-droop + upturn)
    v_tip = bm.verts.new(tip_pt)

    # Cap base pyramid
    r0 = rings[0]
    for k in range(4):
        nk = (k + 1) % 4
        bm.faces.new((v_base, r0[nk], r0[k]))
    # Body quads
    for i in range(len(rings) - 1):
        ra, rb = rings[i], rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    # Cap tip pyramid
    rl = rings[-1]
    for k in range(4):
        nk = (k + 1) % 4
        bm.faces.new((rl[k], rl[nk], v_tip))


def _build_single_spruce(
    base_xy,
    height,
    max_rad,
    n_tiers,
    bm_bark,
    bm_dark,
    bm_mid,
    bm_light,
    rng,
):
    """Build one museum-grade Pyrenean spruce with furrowed bark trunk, roots & feathery drooping whorls."""
    bx, by = base_xy
    lean_x = rng.uniform(-0.07, 0.07)
    lean_y = rng.uniform(-0.07, 0.07)

    # 1. Furrowed bark trunk with subtle natural curve & root collar flare
    trunk_pts = []
    trunk_rads = []
    n_t = 12
    base_r = max(0.095, height * 0.036)
    for i in range(n_t):
        tv = i / float(n_t - 1)
        z = tv * (height * 0.94)
        sway_x = lean_x * math.sin(tv * math.pi * 0.85) + 0.025 * math.sin(tv * 4.2 + bx)
        sway_y = lean_y * math.sin(tv * math.pi * 0.85) + 0.025 * math.cos(tv * 3.8 + by)
        trunk_pts.append(Vector((bx + sway_x, by + sway_y, z)))
        rad = base_r * ((1.0 - tv * 0.88) ** 0.95)
        trunk_rads.append(max(0.012, rad))

    bm_add_bark_tube(
        bm_bark,
        trunk_pts,
        trunk_rads,
        segs=10,
        flute_count=5,
        flute_amp=0.11,
        flute_twist=1.4,
        bark_rough=0.07,
        root_flare_amp=0.58,
        root_flare_end=0.18,
        phase=rng.uniform(0, 6.28),
    )

    # 2. 5 gnarled surface roots clutching into the mossy earth
    n_roots = 5
    for ri in range(n_roots):
        ang = (math.tau * ri / n_roots) + rng.uniform(-0.28, 0.28)
        r_len = base_r * rng.uniform(2.6, 3.8)
        r_pts = []
        r_rads = []
        for s in range(6):
            ts = s / 5.0
            ca = ang + 0.18 * math.sin(ts * math.pi) * rng.choice((-1.0, 1.0))
            dist = base_r * 0.45 + r_len * ts
            rz = max(0.008, (1.0 - ts) ** 1.6 * (base_r * 1.45) + 0.028 * math.sin(ts * math.pi))
            r_pts.append(Vector((bx + math.cos(ca) * dist, by + math.sin(ca) * dist, rz)))
            r_rads.append(max(0.012, base_r * 0.48 * (1.0 - ts * 0.78)))
        bm_add_bark_tube(bm_bark, r_pts, r_rads, segs=6, bark_rough=0.06, phase=ri * 1.3)

    def trunk_pos_at(z_val):
        tv = max(0.0, min(1.0, z_val / (height * 0.94)))
        idx = tv * (n_t - 1)
        i0 = min(n_t - 2, int(idx))
        f = idx - i0
        return trunk_pts[i0].lerp(trunk_pts[i0 + 1], f)

    # 3. 9–11 overlapping feathery drooping conifer bough whorls
    start_z = height * 0.165  # Leaves lower furrowed trunk & roots visible!
    end_z = height * 0.935

    for ti in range(n_tiers):
        tf = ti / float(max(1, n_tiers - 1))  # 0 at bottom tier -> 1 at spire top
        tier_z = start_z + (end_z - start_z) * (tf ** 0.96)
        center = trunk_pos_at(tier_z)

        # Classic stately Pyrenean spruce profile: broad full lower skirt, graceful concave-conical taper
        profile = ((1.0 - tf) ** 0.84) * (0.94 + 0.14 * math.sin(tf * math.pi * 1.15))
        tier_rad = max(0.14, max_rad * profile)

        # Number of main boughs around this whorl (dense at bottom, refined at top)
        n_boughs = max(5, int(round(10 - 4.8 * tf)))
        yaw_offset = ti * 0.67 + rng.uniform(-0.18, 0.18)

        for bi in range(n_boughs):
            ang = yaw_offset + (math.tau * bi / n_boughs) + rng.uniform(-0.16, 0.16)
            b_len = tier_rad * rng.uniform(0.84, 1.15)
            b_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
            b_side = Vector((-math.sin(ang), math.cos(ang), 0.0))

            # Subtle Z stagger per bough so tiers interlock organically (never flat horizontal discs!)
            z_jit = rng.uniform(-0.075, 0.075) * (1.0 - 0.55 * tf)
            b_origin = center + Vector((0.0, 0.0, z_jit)) + b_dir * (base_r * (1.0 - tf * 0.7) * 0.5)

            # Droop stronger on lower/mid heavy snow-bearing Pyrenean boughs, lighter near apex
            droop = b_len * (0.34 - 0.16 * tf) * rng.uniform(0.85, 1.18)
            upturn = b_len * (0.08 + 0.04 * tf)

            # Color logic: inner/lower shadow = dark, main body = mid, upper/outer shoots = light
            if tf < 0.30 and (bi % 2 == 0):
                bm_main = bm_dark
                bm_lat = bm_mid if rng.random() < 0.55 else bm_dark
            elif tf > 0.66 or (bi % 3 == 0 and tf > 0.25):
                bm_main = bm_light if rng.random() < 0.65 else bm_mid
                bm_lat = bm_mid
            else:
                bm_main = bm_mid
                bm_lat = bm_dark if rng.random() < 0.45 else bm_light

            # Primary central feathery needle plume
            main_w = max(0.11, b_len * rng.uniform(0.36, 0.46))
            main_t = max(0.055, b_len * rng.uniform(0.18, 0.23))
            _bm_add_needle_plume(bm_main, b_origin, b_dir, b_len, main_w, main_t, droop, upturn, rng)

            # Pair of angled lateral feathery needle-sprigs fanning left & right off the bough!
            if b_len > 0.24:
                for sign in (-1.0, 1.0):
                    lat_ang = ang + sign * rng.uniform(0.38, 0.62)
                    lat_dir = Vector((math.cos(lat_ang), math.sin(lat_ang), 0.0))
                    lat_start = b_origin + b_dir * (b_len * rng.uniform(0.24, 0.42)) + Vector((0.0, 0.0, -droop * 0.24))
                    lat_len = b_len * rng.uniform(0.50, 0.68)
                    lat_w = max(0.085, lat_len * 0.44)
                    lat_t = max(0.045, lat_len * 0.20)
                    lat_droop = lat_len * (0.32 - 0.12 * tf)
                    _bm_add_needle_plume(bm_lat, lat_start, lat_dir, lat_len, lat_w, lat_t, lat_droop, lat_len * 0.08, rng)

            # Subtle lower dark-green hanging under-sprig on lower/mid whorls for dense layered fullness
            if tf < 0.62 and (bi % 2 == 0):
                sub_start = b_origin + b_dir * (b_len * 0.22) + Vector((0.0, 0.0, -0.055 - droop * 0.18))
                sub_dir = (b_dir + b_side * rng.uniform(-0.22, 0.22)).normalized()
                sub_len = b_len * rng.uniform(0.58, 0.74)
                _bm_add_needle_plume(
                    bm_dark,
                    sub_start,
                    sub_dir,
                    sub_len,
                    max(0.09, sub_len * 0.40),
                    max(0.045, sub_len * 0.20),
                    sub_len * 0.42,
                    sub_len * 0.05,
                    rng,
                )

    # 4. Delicate tufted apical leader spire at the exact crown peak
    apex_base = trunk_pos_at(end_z - 0.06)
    spire_h = height - apex_base.z
    for si in range(5):
        sang = si * (math.tau / 5.0) + rng.uniform(-0.2, 0.2)
        sdir = Vector((math.cos(sang), math.sin(sang), 0.0))
        _bm_add_needle_plume(
            bm_light if si % 2 == 0 else bm_mid,
            apex_base + Vector((0.0, 0.0, spire_h * 0.18)),
            sdir,
            max(0.11, max_rad * 0.16),
            0.075,
            0.045,
            0.035,
            0.015,
            rng,
        )
    # Upright soft spire tip cone-tuft
    bm_add_bark_tube(
        bm_light,
        [
            apex_base,
            apex_base + Vector((0.0, 0.0, spire_h * 0.42)),
            apex_base + Vector((0.0, 0.0, spire_h * 0.78)),
            apex_base + Vector((0.0, 0.0, spire_h)),
        ],
        [0.068, 0.052, 0.026, 0.005],
        segs=7,
        flute_count=4,
        flute_amp=0.16,
        bark_rough=0.05,
        phase=rng.uniform(0, 6.28),
    )


def build_terrain_pine_cluster():
    clear_scene()
    rng = random.Random(1041)

    m_bark = mat_bark("Pine_Bark", "#433022", roughness=0.92)
    m_pine_d = mat_foliage("Pine_NeedleDark", "#243d25", roughness=0.90, sheen=0.18)
    m_pine_m = mat_foliage("Pine_NeedleMid", "#2f4d2d", roughness=0.89, sheen=0.20)
    m_pine_l = mat_foliage("Pine_NeedleLight", "#3a5a33", roughness=0.88, sheen=0.22)
    m_soil = mat_bark("Pine_RootEarth", "#493d2d", roughness=0.94)
    m_moss = mat_foliage("Pine_Moss", "#4c6330", roughness=0.92, sheen=0.25)
    m_fern = mat_foliage("Pine_Fern", "#486b31", roughness=0.86, sheen=0.16)
    m_rock_a = mat_stone("Pine_BoulderA", "#686c67", roughness=0.88)
    m_rock_b = mat_stone("Pine_BoulderB", "#545854", roughness=0.90)

    bm_bark = bmesh.new()
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()
    bm_light = bmesh.new()
    bm_soil = bmesh.new()
    bm_moss = bmesh.new()
    bm_fern = bmesh.new()
    bm_rock_a = bmesh.new()
    bm_rock_b = bmesh.new()

    # Staggered Pyrenean spruce trio (4.4u, 3.3u, 2.4u) within ~3.0u x 2.8u footprint
    spruces = [
        ((-0.24, 0.24), 4.40, 0.96, 11),
        ((0.66, -0.26), 3.30, 0.78, 10),
        ((-0.76, -0.44), 2.42, 0.62, 9),
    ]
    for xy, h, rad, tiers in spruces:
        _build_single_spruce(xy, h, rad, tiers, bm_bark, bm_dark, bm_mid, bm_light, rng)

    # Mossy Pyrenean limestone boulders nestled between roots
    boulders = [
        (bm_rock_a, (0.16, -0.52, 0.14), (0.32, 0.25, 0.20)),
        (bm_rock_b, (-0.36, -0.78, 0.10), (0.24, 0.19, 0.15)),
        (bm_rock_a, (0.58, 0.36, 0.11), (0.25, 0.21, 0.16)),
        (bm_rock_b, (-0.86, 0.20, 0.09), (0.21, 0.18, 0.13)),
        (bm_rock_a, (0.12, 0.66, 0.08), (0.19, 0.15, 0.11)),
    ]
    for bm_r, pos, rads in boulders:
        bm_add_organic_rock(bm_r, pos, rads, rng, subdiv=2)
        # Velvety moss cap hugging top shoulder of each boulder
        bm_add_moss_cushion(
            bm_moss,
            (pos[0] + rng.uniform(-0.04, 0.04), pos[1] + rng.uniform(-0.04, 0.04), pos[2] + rads[2] * 0.62),
            rads[0] * 0.68,
            rads[1] * 0.64,
            rads[2] * 0.36,
            rng,
        )

    # Thin contoured mossy-earth root tuft (NO flat brown pancake!)
    anchors = [
        (-0.24, 0.24, 0.56),
        (0.66, -0.26, 0.46),
        (-0.76, -0.44, 0.40),
        (0.16, -0.52, 0.34),
        (-0.36, -0.78, 0.26),
        (0.58, 0.36, 0.28),
    ]
    bm_add_root_tuft_ground(bm_soil, anchors, rng, edge_pad=0.28, max_h=0.075, n_rings=4, segs=30)

    # Low moss cushions tucked around trunk bases
    for mx, my, mr in [
        (-0.06, -0.05, 0.24),
        (-0.52, -0.14, 0.20),
        (0.42, -0.44, 0.19),
        (-0.18, 0.54, 0.21),
        (0.84, -0.04, 0.17),
    ]:
        bm_add_moss_cushion(bm_moss, (mx, my, 0.048), mr, mr * 0.82, 0.068, rng)

    # Delicate woodland fern fronds nestled between roots & mossy rocks
    for fx, fy, fz, fs in [
        (0.18, -0.14, 0.055, 1.05),
        (-0.46, -0.46, 0.052, 0.92),
        (0.36, 0.46, 0.050, 0.88),
        (-0.62, 0.32, 0.048, 0.85),
        (0.82, -0.58, 0.040, 0.78),
    ]:
        bm_add_fern_cluster(bm_fern, (fx, fy, fz), rng, n_fronds=7, scale=fs)

    # Tiny grass tufts along root edges
    for gx, gy in [(0.45, -0.70), (-0.10, -0.84), (-0.98, -0.18), (0.94, 0.12), (-0.42, 0.68)]:
        bm_add_grass_blades(bm_fern, (gx, gy, 0.025), rng, count=6, height_range=(0.08, 0.15), spread=0.09)

    objs = [
        make_bmesh_obj("Pine_Trunks", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Pine_NeedlesDark", bm_dark, m_pine_d, smooth=False),
        make_bmesh_obj("Pine_NeedlesMid", bm_mid, m_pine_m, smooth=False),
        make_bmesh_obj("Pine_NeedlesLight", bm_light, m_pine_l, smooth=False),
        make_bmesh_obj("Pine_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Pine_Ferns", bm_fern, m_fern, smooth=False),
        make_bmesh_obj("Pine_RocksA", bm_rock_a, m_rock_a, smooth=False),
        make_bmesh_obj("Pine_RocksB", bm_rock_b, m_rock_b, smooth=False),
    ]
    export_and_verify_terrain("terrain_pine_cluster", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# MODEL 2: terrain_autumn_birch
# Twin slender curving silver-white birch trunks with dark lenticel bark bands,
# fine forked ascending twigs, airy cloud-like flocked canopy (65+ puffs + micro-florets)
# in honey-gold, muted ochre, soft russet & hints of olive-green, plus mossy stones & fallen leaves
# ---------------------------------------------------------------------------

def _build_single_birch(
    base_xy,
    height,
    lean_vec,
    bm_white,
    bm_dark_bark,
    bm_twigs,
    foliage_bms,  # (bm_honey, bm_ochre, bm_russet, bm_olive)
    rng,
    is_main=True,
):
    bx, by = base_xy
    bm_honey, bm_ochre, bm_russet, bm_olive = foliage_bms

    # 1. Slender graceful curving silver-white birch trunk
    n_t = 14
    base_r = 0.105 if is_main else 0.082
    trunk_pts = []
    trunk_rads = []
    for i in range(n_t):
        tv = i / float(n_t - 1)
        z = tv * (height * 0.84)
        # Elegant natural birch bow / S-curve
        bow = math.sin(tv * math.pi * 0.72)
        s_wave = math.sin(tv * math.pi * 1.65) * 0.055
        px = bx + lean_vec.x * bow + s_wave * (1.0 if is_main else -1.0)
        py = by + lean_vec.y * bow + s_wave * 0.5
        trunk_pts.append(Vector((px, py, z)))
        rad = base_r * ((1.0 - tv * 0.78) ** 0.85)
        trunk_rads.append(max(0.018, rad))

    bm_add_bark_tube(
        bm_white,
        trunk_pts,
        trunk_rads,
        segs=10,
        flute_count=4,
        flute_amp=0.06,
        bark_rough=0.035,
        root_flare_amp=0.52,
        root_flare_end=0.14,
        phase=rng.uniform(0, 6.28),
    )

    # Dark gnarled base collar & 4 delicate spreading roots
    for ri in range(4):
        ang = (math.tau * ri / 4.0) + rng.uniform(-0.3, 0.3)
        r_len = base_r * rng.uniform(2.5, 3.6)
        r_pts = []
        r_rads = []
        for s in range(5):
            ts = s / 4.0
            ca = ang + 0.14 * math.sin(ts * math.pi)
            dist = base_r * 0.4 + r_len * ts
            rz = max(0.008, (1.0 - ts) ** 1.55 * (base_r * 1.25) + 0.018 * math.sin(ts * math.pi))
            r_pts.append(Vector((bx + math.cos(ca) * dist, by + math.sin(ca) * dist, rz)))
            r_rads.append(max(0.011, base_r * 0.42 * (1.0 - ts * 0.75)))
        bm_add_bark_tube(bm_dark_bark, r_pts, r_rads, segs=6, bark_rough=0.05, phase=ri)

    # Dark charcoal horizontal lenticel bands wrapping around the silver-white bark
    n_bands = 15 if is_main else 12
    for bi in range(n_bands):
        tb = 0.06 + (bi / float(n_bands)) * 0.78 + rng.uniform(-0.018, 0.018)
        tb = max(0.05, min(0.86, tb))
        idx = tb * (n_t - 1)
        i0 = min(n_t - 2, int(idx))
        f = idx - i0
        pt = trunk_pts[i0].lerp(trunk_pts[i0 + 1], f)
        tang = (trunk_pts[i0 + 1] - trunk_pts[i0]).normalized()
        rad = trunk_rads[i0] * (1.0 - f) + trunk_rads[i0 + 1] * f
        bm_add_birch_lenticel_band(
            bm_dark_bark,
            pt,
            tang,
            rad,
            band_h=rng.uniform(0.022, 0.044),
            arc_frac=rng.uniform(0.42, 0.85),
            yaw=rng.uniform(0.0, math.tau),
            proud=0.0065,
            segs=7,
        )

    # 2. Ascending forked branches & fine twigs (clearly visible through the airy crown!)
    twig_clusters = []  # list of (pos, radius_scale, height_frac)
    n_branches = 10 if is_main else 8
    crown_base_t = 0.38 if is_main else 0.42

    for bi in range(n_branches):
        tb = crown_base_t + (bi / float(max(1, n_branches - 1))) * (0.96 - crown_base_t)
        idx = min(n_t - 1, tb * (n_t - 1))
        i0 = min(n_t - 2, int(idx))
        f = idx - i0
        origin = trunk_pts[i0].lerp(trunk_pts[i0 + 1], f)
        parent_r = trunk_rads[i0] * (1.0 - f) + trunk_rads[i0 + 1] * f

        yaw = bi * 2.39996 + rng.uniform(-0.28, 0.28) + (0.0 if is_main else 1.5)
        # Birch limbs ascend gracefully at 28-48 deg from vertical
        h_frac = (tb - crown_base_t) / max(0.1, 1.0 - crown_base_t)
        b_len = (0.76 if is_main else 0.58) * (0.62 + 0.52 * math.sin(h_frac * math.pi * 0.88 + 0.25)) * rng.uniform(0.86, 1.14)
        elev = math.radians(rng.uniform(32.0, 54.0) + h_frac * 14.0)

        out_dir = Vector((math.cos(yaw) * math.cos(elev), math.sin(yaw) * math.cos(elev), math.sin(elev))).normalized()
        mid_pt = origin + out_dir * (b_len * 0.54) + Vector((0.0, 0.0, 0.05))
        tip_pt = origin + out_dir * b_len + Vector((math.cos(yaw) * 0.06, math.sin(yaw) * 0.06, 0.02))

        b_r0 = max(0.016, parent_r * 0.56)
        # Lower part of thicker branches uses white bark; upper/outer twigs use fine dark birch-twig brown
        bm_branch_target = bm_white if (b_r0 > 0.024 and h_frac < 0.55) else bm_twigs
        bm_add_bark_tube(
            bm_branch_target,
            [origin, mid_pt, tip_pt],
            [b_r0, b_r0 * 0.55, 0.008],
            segs=6,
            bark_rough=0.03,
            phase=bi,
        )

        # Forked secondary twig off mid_pt
        for f_sign in (-1.0, 1.0):
            if rng.random() < 0.78:
                fyaw = yaw + f_sign * rng.uniform(0.42, 0.75)
                felev = elev + rng.uniform(-0.12, 0.22)
                fdir = Vector((math.cos(fyaw) * math.cos(felev), math.sin(fyaw) * math.cos(felev), math.sin(felev))).normalized()
                flen = b_len * rng.uniform(0.42, 0.62)
                ftip = mid_pt + fdir * flen
                bm_add_bark_tube(
                    bm_twigs,
                    [mid_pt, mid_pt.lerp(ftip, 0.55) + Vector((0.0, 0.0, 0.025)), ftip],
                    [b_r0 * 0.45, b_r0 * 0.28, 0.006],
                    segs=5,
                    bark_rough=0.02,
                    phase=bi + f_sign,
                )
                twig_clusters.append((ftip, rng.uniform(0.82, 1.12), h_frac))

        twig_clusters.append((tip_pt, rng.uniform(0.95, 1.22), h_frac))
        twig_clusters.append((mid_pt.lerp(tip_pt, 0.45), rng.uniform(0.76, 1.02), h_frac))

    # Top crown leader twigs reaching full height
    top_origin = trunk_pts[-1]
    for li in range(4):
        lyaw = li * (math.tau / 4.0) + rng.uniform(-0.3, 0.3)
        l_reach = rng.uniform(0.18, 0.34) * (1.0 if is_main else 0.8)
        l_rise = (height - top_origin.z) * rng.uniform(0.55, 0.88)
        ltip = top_origin + Vector((math.cos(lyaw) * l_reach, math.sin(lyaw) * l_reach, l_rise))
        bm_add_bark_tube(
            bm_twigs,
            [top_origin, top_origin.lerp(ltip, 0.55), ltip],
            [0.016, 0.011, 0.006],
            segs=5,
            bark_rough=0.02,
            phase=li,
        )
        twig_clusters.append((ltip, rng.uniform(0.86, 1.10), 1.0))
    twig_clusters.append((Vector((top_origin.x, top_origin.y, height - 0.14)), 0.92, 1.0))

    # 3. Airy, lush, cloud-like miniature-flock autumn canopy (40+ puffs on main, 28+ on companion = 68+ total!)
    def pick_autumn_bm(h_frac, radial_out):
        r = rng.random()
        # Sunlit honey-gold dominates top & outer sunlit rim; muted ochre in mid; soft russet & olive deeper/lower
        if h_frac > 0.62:
            if r < 0.56:
                return bm_honey
            elif r < 0.84:
                return bm_ochre
            elif r < 0.95:
                return bm_russet
            return bm_olive
        elif h_frac > 0.30:
            if r < 0.36:
                return bm_honey
            elif r < 0.70:
                return bm_ochre
            elif r < 0.88:
                return bm_russet
            return bm_olive
        else:
            if r < 0.20:
                return bm_honey
            elif r < 0.52:
                return bm_ochre
            elif r < 0.82:
                return bm_russet
            return bm_olive

    base_puff_r = 0.215 if is_main else 0.185
    for pos, r_scale, h_frac in twig_clusters:
        # Primary organic flock puff anchored on the twig tip
        r_main = base_puff_r * r_scale * rng.uniform(0.86, 1.15)
        bm_c = pick_autumn_bm(h_frac, True)
        bm_add_flock_clump(
            bm_c,
            pos + Vector((rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), rng.uniform(-0.02, 0.05))),
            r_main,
            rng,
            subdiv=2,
            squash_z=rng.uniform(0.76, 0.92),
            flat_bottom=0.76,
            lobe_amp=0.19,
            stretch_xy=(rng.uniform(0.90, 1.15), rng.uniform(0.90, 1.15)),
        )

        # 1–2 delicate satellite micro-florets clustered softly around the perimeter for feathery birch-flock edges!
        n_sat = 2 if (is_main and rng.random() < 0.72) else 1
        for _ in range(n_sat):
            sa = rng.uniform(0.0, math.tau)
            se = rng.uniform(-0.35, 0.65)
            s_dist = r_main * rng.uniform(0.62, 0.94)
            s_pos = pos + Vector((
                math.cos(sa) * math.cos(se) * s_dist,
                math.sin(sa) * math.cos(se) * s_dist,
                math.sin(se) * s_dist * 0.78,
            ))
            bm_s = pick_autumn_bm(min(1.0, h_frac + 0.12), True)
            bm_add_flock_clump(
                bm_s,
                s_pos,
                r_main * rng.uniform(0.46, 0.64),
                rng,
                subdiv=1,
                squash_z=rng.uniform(0.74, 0.90),
                flat_bottom=0.80,
                lobe_amp=0.16,
            )


def build_terrain_autumn_birch():
    clear_scene()
    rng = random.Random(2042)

    m_white = mat_bark("Birch_SilverBark", "#d7d2c6", roughness=0.86)
    m_dark = mat_bark("Birch_LenticelDark", "#3a3531", roughness=0.92)
    m_twig = mat_bark("Birch_FineTwig", "#5c4a3a", roughness=0.90)
    # Naturalistic autumn tones — warm sunlit honey-gold, muted ochre, soft russet, hints of olive-green
    m_honey = mat_foliage("Birch_HoneyGold", "#c49533", roughness=0.89, sheen=0.22)
    m_ochre = mat_foliage("Birch_MutedOchre", "#b27728", roughness=0.90, sheen=0.22)
    m_russet = mat_foliage("Birch_SoftRusset", "#984d22", roughness=0.91, sheen=0.20)
    m_olive = mat_foliage("Birch_OliveHint", "#697236", roughness=0.90, sheen=0.20)
    m_soil = mat_bark("Birch_RootEarth", "#4c3f2f", roughness=0.94)
    m_moss = mat_foliage("Birch_Moss", "#546733", roughness=0.92, sheen=0.24)
    m_rock_a = mat_stone("Birch_StoneA", "#6c6e68", roughness=0.88)
    m_rock_b = mat_stone("Birch_StoneB", "#595c57", roughness=0.90)

    bm_white = bmesh.new()
    bm_dark = bmesh.new()
    bm_twigs = bmesh.new()
    bm_honey = bmesh.new()
    bm_ochre = bmesh.new()
    bm_russet = bmesh.new()
    bm_olive = bmesh.new()
    bm_soil = bmesh.new()
    bm_moss = bmesh.new()
    bm_rock_a = bmesh.new()
    bm_rock_b = bmesh.new()

    foliage_bms = (bm_honey, bm_ochre, bm_russet, bm_olive)

    # Twin slender curving silver birches (~2.8u x 2.6u footprint, ~3.8u tall)
    _build_single_birch(
        base_xy=(-0.28, 0.14),
        height=3.80,
        lean_vec=Vector((-0.24, 0.10, 0.0)),
        bm_white=bm_white,
        bm_dark_bark=bm_dark,
        bm_twigs=bm_twigs,
        foliage_bms=foliage_bms,
        rng=rng,
        is_main=True,
    )
    _build_single_birch(
        base_xy=(0.44, -0.22),
        height=3.02,
        lean_vec=Vector((0.26, -0.14, 0.0)),
        bm_white=bm_white,
        bm_dark_bark=bm_dark,
        bm_twigs=bm_twigs,
        foliage_bms=foliage_bms,
        rng=rng,
        is_main=False,
    )

    # Mossy stones tucked around the twin birch roots
    stones = [
        (bm_rock_a, (0.08, 0.34, 0.10), (0.24, 0.19, 0.14)),
        (bm_rock_b, (-0.54, -0.22, 0.09), (0.22, 0.17, 0.13)),
        (bm_rock_a, (0.64, 0.16, 0.08), (0.19, 0.15, 0.11)),
        (bm_rock_b, (0.04, -0.46, 0.08), (0.21, 0.16, 0.11)),
    ]
    for bm_r, pos, rads in stones:
        bm_add_organic_rock(bm_r, pos, rads, rng, subdiv=2)
        bm_add_moss_cushion(
            bm_moss,
            (pos[0], pos[1], pos[2] + rads[2] * 0.58),
            rads[0] * 0.65,
            rads[1] * 0.62,
            rads[2] * 0.34,
            rng,
        )

    # Thin contoured mossy-earth root tuft (NO thick flat pancake!)
    anchors = [
        (-0.28, 0.14, 0.44),
        (0.44, -0.22, 0.40),
        (0.08, 0.34, 0.26),
        (-0.54, -0.22, 0.25),
        (0.04, -0.46, 0.24),
    ]
    bm_add_root_tuft_ground(bm_soil, anchors, rng, edge_pad=0.22, max_h=0.068, n_rings=4, segs=28)

    # Moss cushions & small grass tufts around root collar
    for mx, my, mr in [(0.08, -0.06, 0.22), (-0.42, 0.34, 0.18), (0.48, -0.46, 0.17)]:
        bm_add_moss_cushion(bm_moss, (mx, my, 0.042), mr, mr * 0.80, 0.056, rng)
    for gx, gy in [(-0.18, -0.34), (0.28, 0.26), (-0.64, 0.12), (0.70, -0.22)]:
        bm_add_grass_blades(bm_olive, (gx, gy, 0.032), rng, count=6, height_range=(0.07, 0.14), spread=0.08)

    # Fallen autumn leaf tufts nestled around the roots & mossy stones
    fallen_spots = [
        (-0.12, -0.26), (0.26, -0.42), (-0.56, 0.10), (0.36, 0.34),
        (-0.04, 0.48), (0.66, -0.04), (-0.36, -0.46), (0.16, 0.12),
        (-0.68, -0.08), (0.56, -0.40), (-0.22, 0.44), (0.04, -0.60),
    ]
    for fi, (lx, ly) in enumerate(fallen_spots):
        target_bm = (bm_honey, bm_ochre, bm_russet)[fi % 3]
        bm_add_flock_clump(
            target_bm,
            (lx, ly, 0.036),
            rng.uniform(0.068, 0.112),
            rng,
            subdiv=1,
            squash_z=0.26,
            flat_bottom=0.35,
            lobe_amp=0.22,
            stretch_xy=(rng.uniform(0.9, 1.3), rng.uniform(0.8, 1.2)),
        )

    objs = [
        make_bmesh_obj("Birch_SilverTrunks", bm_white, m_white, smooth=True),
        make_bmesh_obj("Birch_DarkBark", bm_dark, m_dark, smooth=True),
        make_bmesh_obj("Birch_Twigs", bm_twigs, m_twig, smooth=True),
        make_bmesh_obj("Birch_HoneyGold", bm_honey, m_honey, smooth=False),
        make_bmesh_obj("Birch_MutedOchre", bm_ochre, m_ochre, smooth=False),
        make_bmesh_obj("Birch_SoftRusset", bm_russet, m_russet, smooth=False),
        make_bmesh_obj("Birch_OliveHint", bm_olive, m_olive, smooth=False),
        make_bmesh_obj("Birch_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Birch_RocksA", bm_rock_a, m_rock_a, smooth=False),
        make_bmesh_obj("Birch_RocksB", bm_rock_b, m_rock_b, smooth=False),
    ]
    export_and_verify_terrain("terrain_autumn_birch", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# MODEL 3: terrain_oak_wheat
# Stately ancient Pyrenean roadside oak (~3.4u x 3.2u, ~4.2u tall):
# Thick gnarled buttressed oak trunk splitting into 5 wide spreading gnarled boughs,
# dense multi-tiered miniature-flock crown (85+ sculpted clumps + micro-florets),
# mossy rocks & 2 tied golden wheat sheaves resting against the trunk!
# ---------------------------------------------------------------------------

def _bm_add_wheat_sheaf(bm_stalk, bm_head, bm_twine, base_center, lean_dir, height, rng):
    """
    Build a charming sculpted tied golden wheat sheaf resting against the oak trunk:
    bundled golden stalks pinched at the waist by a rustic twine band, flaring at bottom
    and bursting into drooping golden wheat ears at top.
    """
    bc = Vector(base_center)
    axis = (Vector((0.0, 0.0, 1.0)) + Vector(lean_dir) * 0.24).normalized()
    _, ax, ay = _safe_frame(axis)

    waist_z = height * 0.44
    n_stalks = 18

    # Core inner bundle cylinder for solid zero-gap fullness
    core_pts = [bc + axis * (height * t) for t in (0.0, 0.22, 0.44, 0.68, 0.88)]
    core_rads = [0.135, 0.095, 0.068, 0.115, 0.140]
    bm_add_bark_tube(bm_stalk, core_pts, core_rads, segs=10, flute_count=8, flute_amp=0.08, bark_rough=0.05)

    # Outer sculpted individual golden wheat stalks & drooping grain heads
    for i in range(n_stalks):
        ang = (math.tau * i / n_stalks) + rng.uniform(-0.12, 0.12)
        radial = ax * math.cos(ang) + ay * math.sin(ang)
        h_i = height * rng.uniform(0.90, 1.08)
        r_bot = rng.uniform(0.115, 0.155)
        r_waist = rng.uniform(0.062, 0.078)
        r_top = rng.uniform(0.145, 0.215)

        p0 = bc + radial * r_bot
        p1 = bc + axis * (waist_z * 0.5) + radial * (r_bot * 0.65 + r_waist * 0.35)
        p2 = bc + axis * waist_z + radial * r_waist
        p3 = bc + axis * (h_i * 0.78) + radial * (r_top * 0.78)
        p4 = bc + axis * h_i + radial * r_top

        bm_add_bark_tube(bm_stalk, [p0, p1, p2, p3, p4], [0.015, 0.013, 0.012, 0.012, 0.008], segs=5, bark_rough=0.0)

        # Plump drooping golden wheat ear at top of each stalk
        ear_dir = (axis * 0.45 + radial * 0.85 + Vector((0.0, 0.0, -0.15))).normalized()
        ear_pts = [
            p4 - ear_dir * 0.02,
            p4 + ear_dir * 0.065,
            p4 + ear_dir * 0.135 + Vector((0.0, 0.0, -0.025)),
            p4 + ear_dir * 0.185 + Vector((0.0, 0.0, -0.060)),
        ]
        bm_add_bark_tube(bm_head, ear_pts, [0.012, 0.024, 0.021, 0.006], segs=5, bark_rough=0.08)

    # Rustic double-wrapped twine binding around waist
    for dz in (-0.016, 0.016):
        ring_c = bc + axis * (waist_z + dz)
        segs = 14
        tw_pts = []
        for k in range(segs + 1):
            a = math.tau * k / segs
            rr = 0.086 + 0.005 * math.sin(a * 4.0)
            tw_pts.append(ring_c + (ax * math.cos(a) + ay * math.sin(a)) * rr)
        bm_add_bark_tube(bm_twine, tw_pts, [0.013] * len(tw_pts), segs=5, cap_start=False, cap_end=False, bark_rough=0.04)


def build_terrain_oak_wheat():
    clear_scene()
    rng = random.Random(3043)

    m_bark = mat_bark("Oak_GnarledBark", "#4a392b", roughness=0.93)
    m_oak_shadow = mat_foliage("Oak_LeafShadow", "#324b24", roughness=0.91, sheen=0.20)
    m_oak_deep = mat_foliage("Oak_LeafDeep", "#3d5a2b", roughness=0.90, sheen=0.22)
    m_oak_mid = mat_foliage("Oak_LeafMid", "#4d6b32", roughness=0.89, sheen=0.23)
    m_oak_olive = mat_foliage("Oak_LeafOlive", "#617938", roughness=0.88, sheen=0.24)
    m_soil = mat_bark("Oak_RootEarth", "#4d402f", roughness=0.94)
    m_moss = mat_foliage("Oak_Moss", "#4e642f", roughness=0.92, sheen=0.25)
    m_rock_a = mat_stone("Oak_BoulderA", "#6d6e68", roughness=0.88)
    m_rock_b = mat_stone("Oak_BoulderB", "#585a55", roughness=0.90)
    m_wheat_s = mat_foliage("Oak_WheatStalk", "#c29b45", roughness=0.86, sheen=0.14)
    m_wheat_h = mat_foliage("Oak_WheatHead", "#d1aa4e", roughness=0.88, sheen=0.18)
    m_twine = mat_bark("Oak_WheatTwine", "#785733", roughness=0.92)

    bm_bark = bmesh.new()
    bm_shadow = bmesh.new()
    bm_deep = bmesh.new()
    bm_mid = bmesh.new()
    bm_olive = bmesh.new()
    bm_soil = bmesh.new()
    bm_moss = bmesh.new()
    bm_rock_a = bmesh.new()
    bm_rock_b = bmesh.new()
    bm_wheat_s = bmesh.new()
    bm_wheat_h = bmesh.new()
    bm_twine = bmesh.new()

    # 1. Thick gnarled buttressed ancient Pyrenean oak trunk
    trunk_pts = [
        Vector((0.00, 0.00, 0.00)),
        Vector((-0.02, 0.02, 0.30)),
        Vector((-0.05, 0.04, 0.65)),
        Vector((-0.03, 0.03, 1.05)),
        Vector((0.01, 0.01, 1.42)),
        Vector((0.02, 0.02, 1.78)),
    ]
    trunk_rads = [0.34, 0.28, 0.25, 0.24, 0.25, 0.22]
    bm_add_bark_tube(
        bm_bark,
        trunk_pts,
        trunk_rads,
        segs=14,
        flute_count=6,
        flute_amp=0.14,
        flute_twist=1.25,
        bark_rough=0.075,
        root_flare_amp=0.68,
        root_flare_end=0.34,
        phase=0.5,
    )

    # 6 bold muscular buttress roots radiating into the mossy soil
    root_anchors = [(0.0, 0.0, 0.62)]
    for ri in range(6):
        ang = (math.tau * ri / 6.0) + rng.uniform(-0.22, 0.22)
        r_len = rng.uniform(0.68, 0.96)
        r_pts = []
        r_rads = []
        for s in range(7):
            ts = s / 6.0
            ca = ang + 0.22 * math.sin(ts * math.pi * 1.1) * (1.0 if ri % 2 == 0 else -1.0)
            dist = 0.20 + r_len * ts
            rz = max(0.010, (1.0 - ts) ** 1.55 * 0.42 + 0.055 * math.sin(ts * math.pi))
            r_pts.append(Vector((math.cos(ca) * dist, math.sin(ca) * dist, rz)))
            r_rads.append(max(0.026, 0.145 * (1.0 - ts * 0.78)))
        bm_add_bark_tube(bm_bark, r_pts, r_rads, segs=7, flute_count=3, flute_amp=0.10, bark_rough=0.06, phase=ri * 1.1)
        root_anchors.append((r_pts[-2].x, r_pts[-2].y, 0.24))

    # 2. Five wide spreading gnarled primary oak boughs + central crown leader + secondary limbs
    fork_origin = trunk_pts[-1]
    bough_specs = [
        # (yaw_deg, horiz_reach, rise, base_rad, lobe_scale)
        (-32.0,  1.32, 1.30, 0.145, 1.08),   # Front-right dramatic spreading bough
        (36.0,   1.26, 1.48, 0.140, 1.04),   # Back-right high bough
        (108.0,  1.35, 1.36, 0.142, 1.08),   # Back-left broad bough
        (182.0,  1.22, 1.24, 0.138, 1.02),   # Left-side ancient gnarled bough
        (-106.0, 1.18, 1.38, 0.135, 1.00),   # Front-left bough
    ]

    lobe_centers = []  # (center_vec, lobe_radius, is_upper)
    for bi, (yaw_deg, reach, rise, brad, lscale) in enumerate(bough_specs):
        yaw = math.radians(yaw_deg + rng.uniform(-7.0, 7.0))
        d_xy = Vector((math.cos(yaw), math.sin(yaw), 0.0))
        s_xy = Vector((-math.sin(yaw), math.cos(yaw), 0.0))

        # Gnarled multi-bend oak bough curve
        p0 = fork_origin + d_xy * 0.06 + Vector((0.0, 0.0, -0.10))
        p1 = fork_origin + d_xy * (reach * 0.34) + s_xy * rng.uniform(-0.10, 0.10) + Vector((0.0, 0.0, rise * 0.38))
        p2 = fork_origin + d_xy * (reach * 0.68) + s_xy * rng.uniform(-0.14, 0.14) + Vector((0.0, 0.0, rise * 0.72))
        p3 = fork_origin + d_xy * reach + Vector((0.0, 0.0, rise))

        bm_add_bark_tube(
            bm_bark,
            [p0, p1, p2, p3],
            [brad, brad * 0.74, brad * 0.48, brad * 0.24],
            segs=8,
            flute_count=4,
            flute_amp=0.10,
            bark_rough=0.065,
            phase=bi * 1.4,
        )

        # Two stout forked secondary limbs per major bough so wooden limbs peek naturally under the canopy!
        for sign in (-1.0, 1.0):
            fyaw = yaw + sign * rng.uniform(0.46, 0.76)
            fd_xy = Vector((math.cos(fyaw), math.sin(fyaw), 0.0))
            f_start = p1.lerp(p2, rng.uniform(0.35, 0.78))
            f_reach = reach * rng.uniform(0.42, 0.56)
            f_rise = rise * rng.uniform(0.26, 0.48)
            f_mid = f_start + fd_xy * (f_reach * 0.52) + Vector((0.0, 0.0, f_rise * 0.62))
            f_tip = f_start + fd_xy * f_reach + Vector((0.0, 0.0, f_rise))
            bm_add_bark_tube(
                bm_bark,
                [f_start, f_mid, f_tip],
                [brad * 0.46, brad * 0.28, 0.020],
                segs=6,
                bark_rough=0.05,
                phase=bi + sign,
            )
            lobe_centers.append((f_tip + Vector((0.0, 0.0, 0.14)), 0.56 * lscale, f_tip.z > 3.15))

        # Main outer bough lobe & mid-bough dome lobe
        lobe_centers.append((p3 + Vector((0.0, 0.0, 0.16)), 0.64 * lscale, p3.z > 3.15))
        lobe_centers.append((p2 + Vector((0.0, 0.0, 0.34)), 0.58 * lscale, True))

    # Central ancient crown leader rising to upper canopy peak (~4.2u)
    top_pts = [
        fork_origin,
        fork_origin + Vector((0.04, -0.05, 0.55)),
        fork_origin + Vector((-0.05, 0.04, 1.15)),
        fork_origin + Vector((0.02, 0.02, 1.68)),
    ]
    bm_add_bark_tube(bm_bark, top_pts, [0.16, 0.11, 0.068, 0.028], segs=7, bark_rough=0.06)
    lobe_centers.append((top_pts[-1] + Vector((0.0, 0.0, 0.38)), 0.72, True))
    lobe_centers.append((top_pts[-2] + Vector((0.32, 0.24, 0.52)), 0.60, True))
    lobe_centers.append((top_pts[-2] + Vector((-0.34, -0.20, 0.46)), 0.58, True))

    # 3. Dense, organic, multi-tiered miniature-flock oak crown (85+ overlapping sculpted clumps + 100+ micro-florets!)
    def pick_oak_bm(pos_z, local_z_off):
        if pos_z > 3.68 or (pos_z > 3.32 and local_z_off > 0.16):
            return bm_olive if rng.random() < 0.68 else bm_mid
        elif pos_z > 3.12:
            r = rng.random()
            if r < 0.28:
                return bm_olive
            elif r < 0.76:
                return bm_mid
            return bm_deep
        elif pos_z > 2.68:
            r = rng.random()
            if r < 0.36:
                return bm_mid
            elif r < 0.82:
                return bm_deep
            return bm_shadow
        else:
            return bm_shadow if rng.random() < 0.62 else bm_deep

    clump_count = 0
    for lc, lrad, is_upper in lobe_centers:
        # Each branch-lobe consists of 4–5 overlapping billowy organic flock clumps
        n_clumps = 4 if lrad < 0.62 else 5
        for ci in range(n_clumps):
            if ci == 0:
                off = Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), rng.uniform(0.02, 0.12)))
                cr = lrad * rng.uniform(0.42, 0.52)
            else:
                ang = (math.tau * (ci - 1) / (n_clumps - 1)) + rng.uniform(-0.42, 0.42)
                elev = rng.uniform(-0.28, 0.48)
                dist = lrad * rng.uniform(0.40, 0.72)
                off = Vector((
                    math.cos(ang) * math.cos(elev) * dist,
                    math.sin(ang) * math.cos(elev) * dist,
                    math.sin(elev) * dist * 0.68,
                ))
                cr = lrad * rng.uniform(0.34, 0.46)

            cpos = lc + off
            # Clamp overall height neatly near ~4.2u
            if cpos.z + cr * 0.78 > 4.24:
                cpos.z = 4.24 - cr * 0.78
            bm_target = pick_oak_bm(cpos.z, off.z)
            bm_add_flock_clump(
                bm_target,
                cpos,
                cr,
                rng,
                subdiv=2,
                squash_z=rng.uniform(0.70, 0.84),
                flat_bottom=0.68,
                lobe_amp=0.18,
                stretch_xy=(rng.uniform(0.92, 1.16), rng.uniform(0.92, 1.16)),
            )
            clump_count += 1

            # 1–2 delicate perimeter micro-florets for velvety miniature-flock edge breakup
            n_micro = 2 if rng.random() < 0.58 else 1
            for _ in range(n_micro):
                ma = rng.uniform(0.0, math.tau)
                me = rng.uniform(-0.22, 0.62)
                md = cr * rng.uniform(0.68, 0.96)
                mpos = cpos + Vector((
                    math.cos(ma) * math.cos(me) * md,
                    math.sin(ma) * math.cos(me) * md,
                    math.sin(me) * md * 0.72,
                ))
                if mpos.z > 4.18:
                    mpos.z = 4.18
                bm_m = pick_oak_bm(mpos.z + 0.14, 0.20)
                bm_add_flock_clump(
                    bm_m,
                    mpos,
                    cr * rng.uniform(0.42, 0.58),
                    rng,
                    subdiv=1,
                    squash_z=rng.uniform(0.72, 0.86),
                    flat_bottom=0.75,
                    lobe_amp=0.15,
                )

    # 4. Mossy rocks & 2 tied golden wheat sheaves leaning naturally against the gnarled trunk (-Y front-right)
    _bm_add_wheat_sheaf(
        bm_wheat_s, bm_wheat_h, bm_twine,
        base_center=(0.48, -0.44, 0.03),
        lean_dir=(-0.68, 0.72, 0.0),
        height=0.86,
        rng=rng,
    )
    _bm_add_wheat_sheaf(
        bm_wheat_s, bm_wheat_h, bm_twine,
        base_center=(0.74, -0.22, 0.03),
        lean_dir=(-0.82, 0.42, 0.0),
        height=0.78,
        rng=rng,
    )

    oak_rocks = [
        (bm_rock_a, (-0.58, -0.34, 0.12), (0.30, 0.24, 0.18)),
        (bm_rock_b, (-0.42, 0.58, 0.10), (0.26, 0.21, 0.15)),
        (bm_rock_a, (0.36, 0.64, 0.09), (0.23, 0.18, 0.13)),
        (bm_rock_b, (-0.78, 0.14, 0.08), (0.20, 0.16, 0.12)),
    ]
    for bm_r, pos, rads in oak_rocks:
        bm_add_organic_rock(bm_r, pos, rads, rng, subdiv=2)
        bm_add_moss_cushion(
            bm_moss,
            (pos[0], pos[1], pos[2] + rads[2] * 0.60),
            rads[0] * 0.64,
            rads[1] * 0.62,
            rads[2] * 0.34,
            rng,
        )
        root_anchors.append((pos[0], pos[1], max(rads[0], rads[1])))

    root_anchors.append((0.60, -0.34, 0.34))

    # Thin contoured mossy-earth root tuft (NO flat brown pancake!)
    bm_add_root_tuft_ground(bm_soil, root_anchors, rng, edge_pad=0.22, max_h=0.072, n_rings=4, segs=30)

    # Moss cushions & small grass tufts tucked between buttress roots
    for mx, my, mr in [(-0.22, -0.46, 0.22), (0.28, 0.38, 0.21), (-0.46, 0.20, 0.19), (0.14, -0.58, 0.17)]:
        bm_add_moss_cushion(bm_moss, (mx, my, 0.044), mr, mr * 0.80, 0.060, rng)
    for gx, gy in [(-0.26, -0.72), (0.86, -0.46), (-0.86, -0.14), (0.62, 0.48), (-0.18, 0.78)]:
        bm_add_grass_blades(bm_deep, (gx, gy, 0.028), rng, count=6, height_range=(0.08, 0.15), spread=0.08)

    objs = [
        make_bmesh_obj("Oak_TrunkBoughs", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Oak_LeafShadow", bm_shadow, m_oak_shadow, smooth=False),
        make_bmesh_obj("Oak_LeafDeep", bm_deep, m_oak_deep, smooth=False),
        make_bmesh_obj("Oak_LeafMid", bm_mid, m_oak_mid, smooth=False),
        make_bmesh_obj("Oak_LeafOlive", bm_olive, m_oak_olive, smooth=False),
        make_bmesh_obj("Oak_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Oak_RocksA", bm_rock_a, m_rock_a, smooth=False),
        make_bmesh_obj("Oak_RocksB", bm_rock_b, m_rock_b, smooth=False),
        make_bmesh_obj("Oak_WheatStalks", bm_wheat_s, m_wheat_s, smooth=True),
        make_bmesh_obj("Oak_WheatHeads", bm_wheat_h, m_wheat_h, smooth=True),
        make_bmesh_obj("Oak_WheatTwine", bm_twine, m_twine, smooth=True),
    ]
    export_and_verify_terrain("terrain_oak_wheat", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# MODEL 4: kit_weeping_willow_tree
# Ancient gnarled riverside weeping willow (~3.6u x 3.6u, ~4.3u tall):
# Leaning twisted furrowed trunk, exposed mossy buttress roots, wide umbrella boughs,
# soft multi-clump organic crown dome & 130+ delicate feathery hanging weeping sprays
# in muted natural willow-sage & deep olive-emerald (#466435, #58763e, #37522a)
# ---------------------------------------------------------------------------

def _bm_add_weeping_spray(bm, origin, out_dir, arch_out, arch_up, drop_len, width, sway_vec, rng):
    """
    Build one soft, feathery, slender hanging weeping willow foliage spray:
    - Graceful arching parabolic launch curving smoothly downward into a swaying curtain
    - Slender 3D chevron-ribbon profile with undulating leaf-cluster width (scalloped willow leaflets!)
    - Two delicate angled side-leaf wisps sprouting mid-descent for airy feathery softness
    """
    o = Vector(origin)
    d = Vector((out_dir.x, out_dir.y, 0.0))
    if d.length < 1e-5:
        d = Vector((1.0, 0.0, 0.0))
    d.normalize()
    s_perp = Vector((-d.y, d.x, 0.0))

    segs = 7
    pts = []
    for i in range(segs + 1):
        t = i / float(segs)
        # Smooth arch outward & slightly up at start, then cascading gracefully downward
        horiz = arch_out * (1.0 - (1.0 - t) ** 2.2)
        z = arch_up * math.sin(min(1.0, t * 2.4) * math.pi * 0.5) - drop_len * (t ** 1.48)
        sway = sway_vec * (t ** 1.7) + s_perp * (0.032 * math.sin(t * math.pi * 1.6 + rng.uniform(-0.3, 0.3)))
        pts.append(o + d * horiz + Vector((0.0, 0.0, z)) + sway)

    # Build slender 3D folded leafy frond ribbon (3-vertex chevron cross-section so it has soft volume from every angle!)
    twist_base = rng.uniform(0.0, math.tau)
    twist_rate = rng.uniform(-1.4, 1.4)
    left_vs, mid_vs, right_vs = [], [], []

    for i, pt in enumerate(pts):
        t = i / float(segs)
        if i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == segs:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
        _, ax, ay = _safe_frame(tang, up_hint=d)

        ang = twist_base + t * twist_rate
        ca, sa = math.cos(ang), math.sin(ang)
        side_v = (ax * ca + ay * sa).normalized()
        norm_v = tang.cross(side_v).normalized()

        if i == segs:
            tip = bm.verts.new(pt)
            left_vs.append(tip)
            mid_vs.append(tip)
            right_vs.append(tip)
        else:
            # Scalloped willow-leaf cluster width profile (softly wider & narrower along stem, tapering cleanly)
            env = (0.58 + 0.42 * math.sin(t * math.pi * 0.85)) * (1.0 - 0.55 * (t ** 1.4))
            scallop = 1.0 + (0.28 if (i % 2 == 1) else -0.18)
            hw = width * env * scallop * 0.5
            ridge = hw * 0.36
            left_vs.append(bm.verts.new(pt - side_v * hw - norm_v * (ridge * 0.45)))
            mid_vs.append(bm.verts.new(pt + norm_v * ridge))
            right_vs.append(bm.verts.new(pt + side_v * hw - norm_v * (ridge * 0.45)))

    for i in range(segs):
        if i == segs - 1:
            bm.faces.new((left_vs[i], mid_vs[i], mid_vs[i + 1]))
            bm.faces.new((mid_vs[i], right_vs[i], mid_vs[i + 1]))
        else:
            bm.faces.new((left_vs[i], mid_vs[i], mid_vs[i + 1], left_vs[i + 1]))
            bm.faces.new((mid_vs[i], right_vs[i], right_vs[i + 1], mid_vs[i + 1]))

    # Add 2 delicate feathered drooping side-leaflet tufts along the hanging spray for wispy botanical texture
    for idx_s, sign in ((2, -1.0), (4, 1.0)):
        p_anc = pts[idx_s]
        w_dir = (d * 0.35 + s_perp * (sign * 0.55) + Vector((0.0, 0.0, -0.82))).normalized()
        w_side = (s_perp * 0.65 - d * (sign * 0.45)).normalized()
        w_len = drop_len * rng.uniform(0.14, 0.22)
        w_hw = width * 0.36
        v0 = bm.verts.new(p_anc)
        v1 = bm.verts.new(p_anc + w_dir * (w_len * 0.48) - w_side * w_hw)
        v2 = bm.verts.new(p_anc + w_dir * (w_len * 0.48) + w_side * w_hw)
        v3 = bm.verts.new(p_anc + w_dir * w_len)
        bm.faces.new((v0, v1, v3, v2))


def build_kit_weeping_willow_tree():
    clear_scene()
    rng = random.Random(4044)

    m_bark = mat_bark("Willow_AncientBark", "#483a2d", roughness=0.93)
    # Muted natural willow-sage & deep olive-emerald palette
    m_willow_deep = mat_foliage("Willow_DeepEmerald", "#37522a", roughness=0.90, sheen=0.22)
    m_willow_sage = mat_foliage("Willow_SageMid", "#466435", roughness=0.89, sheen=0.24)
    m_willow_light = mat_foliage("Willow_OliveLight", "#58763e", roughness=0.88, sheen=0.25)
    m_soil = mat_bark("Willow_BankEarth", "#473c2e", roughness=0.94)
    m_moss = mat_foliage("Willow_Moss", "#4c6731", roughness=0.92, sheen=0.26)
    m_rock_a = mat_stone("Willow_RiverStoneA", "#686d6a", roughness=0.86)
    m_rock_b = mat_stone("Willow_RiverStoneB", "#525856", roughness=0.88)

    bm_bark = bmesh.new()
    bm_deep = bmesh.new()
    bm_sage = bmesh.new()
    bm_light = bmesh.new()
    bm_soil = bmesh.new()
    bm_moss = bmesh.new()
    bm_rock_a = bmesh.new()
    bm_rock_b = bmesh.new()

    # 1. Ancient leaning twisted deeply-furrowed weeping willow trunk
    trunk_pts = [
        Vector((0.06, 0.08, 0.00)),
        Vector((0.02, 0.04, 0.38)),
        Vector((-0.07, -0.04, 0.82)),
        Vector((-0.14, -0.10, 1.28)),
        Vector((-0.10, -0.08, 1.74)),
        Vector((-0.04, -0.03, 2.15)),
    ]
    trunk_rads = [0.36, 0.30, 0.27, 0.26, 0.27, 0.23]
    bm_add_bark_tube(
        bm_bark,
        trunk_pts,
        trunk_rads,
        segs=14,
        flute_count=6,
        flute_amp=0.16,
        flute_twist=2.4,  # Rich gnarled ancient helical willow twist!
        bark_rough=0.08,
        root_flare_amp=0.72,
        root_flare_end=0.34,
        phase=0.9,
    )

    # 7 sinuous exposed mossy buttress roots gripping river stones & bank
    root_anchors = [(0.06, 0.08, 0.66)]
    for ri in range(7):
        ang = (math.tau * ri / 7.0) + rng.uniform(-0.20, 0.20)
        r_len = rng.uniform(0.74, 1.12)
        r_pts = []
        r_rads = []
        for s in range(7):
            ts = s / 6.0
            ca = ang + 0.26 * math.sin(ts * math.pi * 1.25) * (1.0 if ri % 2 == 0 else -1.0)
            dist = 0.22 + r_len * ts
            # High arching exposed river-bank root silhouette!
            rz = max(0.012, (1.0 - ts) ** 1.45 * 0.46 + 0.085 * math.sin(ts * math.pi))
            r_pts.append(Vector((0.06 + math.cos(ca) * dist, 0.08 + math.sin(ca) * dist, rz)))
            r_rads.append(max(0.024, 0.145 * (1.0 - ts * 0.80)))
        bm_add_bark_tube(bm_bark, r_pts, r_rads, segs=7, flute_count=3, flute_amp=0.11, bark_rough=0.06, phase=ri * 1.2)
        root_anchors.append((r_pts[-2].x, r_pts[-2].y, 0.26))
        # Velvety moss clinging to upper root shoulders
        if ri % 2 == 0:
            mp = r_pts[2] + Vector((0.0, 0.0, 0.055))
            bm_add_moss_cushion(bm_moss, mp, 0.14, 0.11, 0.055, rng)

    # 2. Six sweeping wide arching umbrella boughs + secondary forks
    crown_hub = trunk_pts[-1]
    bough_paths = []  # store (p_mid, p_arch, p_tip, yaw) for draping curtains & crown tufts

    n_boughs = 6
    for bi in range(n_boughs):
        yaw = (math.tau * bi / n_boughs) + rng.uniform(-0.18, 0.18) + 0.25
        d_xy = Vector((math.cos(yaw), math.sin(yaw), 0.0))
        s_xy = Vector((-math.sin(yaw), math.cos(yaw), 0.0))
        reach = rng.uniform(1.28, 1.56)
        peak_z = rng.uniform(3.45, 3.82)

        p0 = crown_hub + Vector((0.0, 0.0, -0.14))
        p1 = crown_hub + d_xy * (reach * 0.34) + s_xy * rng.uniform(-0.10, 0.10) + Vector((0.0, 0.0, (peak_z - crown_hub.z) * 0.68))
        p2 = crown_hub + d_xy * (reach * 0.72) + s_xy * rng.uniform(-0.14, 0.14) + Vector((0.0, 0.0, (peak_z - crown_hub.z) * 0.96))
        p3 = crown_hub + d_xy * reach + Vector((0.0, 0.0, (peak_z - crown_hub.z) * 0.72))  # Graceful umbrella droop at tip

        bm_add_bark_tube(
            bm_bark,
            [p0, p1, p2, p3],
            [0.145, 0.105, 0.068, 0.028],
            segs=8,
            flute_count=4,
            flute_amp=0.10,
            bark_rough=0.06,
            phase=bi * 1.3,
        )
        bough_paths.append((p1, p2, p3, yaw))

        # Forked secondary umbrella arches fanning out between main boughs
        for sign in (-1.0, 1.0):
            fyaw = yaw + sign * rng.uniform(0.38, 0.56)
            fd = Vector((math.cos(fyaw), math.sin(fyaw), 0.0))
            f0 = p1.lerp(p2, 0.45)
            f_reach = reach * rng.uniform(0.46, 0.58)
            f1 = f0 + fd * (f_reach * 0.55) + Vector((0.0, 0.0, 0.24))
            f2 = f0 + fd * f_reach + Vector((0.0, 0.0, -0.10))
            bm_add_bark_tube(bm_bark, [f0, f1, f2], [0.062, 0.038, 0.016], segs=6, bark_rough=0.04, phase=bi + sign)
            bough_paths.append((f0, f1, f2, fyaw))

    # 3. Soft, airy, multi-clump organic upper crown dome (52 sculpted puffs — ZERO faceted bowl!)
    crown_center = Vector((-0.04, -0.03, 3.62))
    # Upper central billowing tufts crowning the umbrella up to ~4.25u
    for ti in range(16):
        ang = ti * 2.39996 + rng.uniform(-0.2, 0.2)
        rad_f = math.sqrt((ti + 0.5) / 16.0)
        rr = rad_f * 0.96
        cz = 4.02 - (rad_f ** 1.55) * 0.54 + rng.uniform(-0.08, 0.09)
        pos = Vector((crown_center.x + math.cos(ang) * rr, crown_center.y + math.sin(ang) * rr, cz))
        cr = rng.uniform(0.24, 0.34) * (1.0 - 0.18 * rad_f)
        bm_t = bm_light if (cz > 3.74 and rng.random() < 0.70) else (bm_sage if rng.random() < 0.72 else bm_deep)
        bm_add_flock_clump(
            bm_t,
            pos,
            cr,
            rng,
            subdiv=2,
            squash_z=rng.uniform(0.62, 0.78),
            flat_bottom=0.65,
            lobe_amp=0.19,
            stretch_xy=(rng.uniform(0.95, 1.22), rng.uniform(0.95, 1.22)),
        )

    # Soft feathery crown puffs nestled along every arching umbrella bough
    for p1, p2, p3, byaw in bough_paths:
        for frac, r_mul in ((0.45, 0.26), (0.85, 0.24)):
            pos = p1.lerp(p2, frac) if frac < 0.6 else p2.lerp(p3, 0.55)
            pos = pos + Vector((rng.uniform(-0.10, 0.10), rng.uniform(-0.10, 0.10), rng.uniform(0.08, 0.22)))
            bm_t = bm_sage if rng.random() < 0.55 else (bm_light if pos.z > 3.35 else bm_deep)
            bm_add_flock_clump(
                bm_t,
                pos,
                r_mul * rng.uniform(0.85, 1.18),
                rng,
                subdiv=2,
                squash_z=0.68,
                flat_bottom=0.68,
                lobe_amp=0.18,
            )

    # 4. 136 delicate hanging slender weeping foliage sprays in 3 layered cascading curtain rings!
    # Gentle riverside breeze bias toward (+0.08, -0.05)
    breeze = Vector((0.08, -0.05, 0.0))

    # Ring A — Inner deep-shaded veil (28 sprays hanging around inner boughs, leaving glimpses of gnarled trunk!)
    for i in range(28):
        ang = (math.tau * i / 28.0) + rng.uniform(-0.12, 0.12)
        # Leave a slightly more open visual window on the front-right (-Y/+X) so the twisted trunk reads cleanly!
        if -1.15 < math.atan2(math.sin(ang), math.cos(ang)) < -0.55 and (i % 2 == 0):
            drop_len = rng.uniform(0.95, 1.38)
        else:
            drop_len = rng.uniform(1.55, 2.35)
        r_ring = rng.uniform(0.68, 1.02)
        z_start = rng.uniform(3.08, 3.45)
        d_out = Vector((math.cos(ang), math.sin(ang), 0.0))
        origin = Vector((crown_center.x, crown_center.y, z_start)) + d_out * r_ring
        _bm_add_weeping_spray(
            bm_deep if rng.random() < 0.78 else bm_sage,
            origin,
            d_out,
            arch_out=rng.uniform(0.14, 0.24),
            arch_up=rng.uniform(0.04, 0.10),
            drop_len=drop_len,
            width=rng.uniform(0.072, 0.098),
            sway_vec=breeze * rng.uniform(0.7, 1.3),
            rng=rng,
        )

    # Ring B — Lush main mid-curtain cascade (54 sprays in willow-sage & deep emerald)
    for i in range(54):
        ang = (math.tau * i / 54.0) + rng.uniform(-0.08, 0.08)
        r_ring = rng.uniform(1.02, 1.36)
        z_start = rng.uniform(2.96, 3.55)
        d_out = Vector((math.cos(ang), math.sin(ang), 0.0))
        origin = Vector((crown_center.x, crown_center.y, z_start)) + d_out * r_ring
        # Natural varied curtain lengths — some long sweeping tresses almost kissing the moss, others mid-length
        if -1.25 < math.atan2(math.sin(ang), math.cos(ang)) < -0.50 and (i % 3 != 0):
            drop_len = rng.uniform(1.05, 1.68)
        else:
            drop_len = rng.uniform(1.65, 2.58)
        bm_cur = bm_sage if rng.random() < 0.62 else (bm_deep if rng.random() < 0.55 else bm_light)
        _bm_add_weeping_spray(
            bm_cur,
            origin,
            d_out,
            arch_out=rng.uniform(0.18, 0.32),
            arch_up=rng.uniform(0.06, 0.14),
            drop_len=drop_len,
            width=rng.uniform(0.068, 0.095),
            sway_vec=breeze * rng.uniform(0.8, 1.5),
            rng=rng,
        )

    # Ring C — Outer sunlit feathery cascade & upper-dome wispy fringes (54 sprays in sunlit olive-sage!)
    for i in range(54):
        ang = (math.tau * i / 54.0) + rng.uniform(-0.09, 0.09)
        is_upper_wisp = (i % 3 == 0)
        if is_upper_wisp:
            r_ring = rng.uniform(0.75, 1.18)
            z_start = rng.uniform(3.48, 3.92)
            drop_len = rng.uniform(1.05, 1.78)
        else:
            r_ring = rng.uniform(1.28, 1.54)
            z_start = rng.uniform(2.88, 3.40)
            drop_len = rng.uniform(1.32, 2.32)
        d_out = Vector((math.cos(ang), math.sin(ang), 0.0))
        origin = Vector((crown_center.x, crown_center.y, z_start)) + d_out * r_ring
        bm_cur = bm_light if rng.random() < 0.68 else bm_sage
        _bm_add_weeping_spray(
            bm_cur,
            origin,
            d_out,
            arch_out=rng.uniform(0.16, 0.28),
            arch_up=rng.uniform(0.05, 0.13),
            drop_len=drop_len,
            width=rng.uniform(0.060, 0.086),
            sway_vec=breeze * rng.uniform(0.9, 1.6),
            rng=rng,
        )

    # 5. Mossy riverside stones, thin contoured earth tuft & lakeside sedge/fern tufts
    willow_rocks = [
        (bm_rock_a, (0.58, -0.44, 0.12), (0.30, 0.24, 0.17)),
        (bm_rock_b, (-0.54, -0.52, 0.10), (0.26, 0.20, 0.15)),
        (bm_rock_a, (-0.58, 0.56, 0.11), (0.28, 0.22, 0.16)),
        (bm_rock_b, (0.64, 0.42, 0.09), (0.24, 0.19, 0.13)),
    ]
    for bm_r, pos, rads in willow_rocks:
        bm_add_organic_rock(bm_r, pos, rads, rng, subdiv=2)
        bm_add_moss_cushion(
            bm_moss,
            (pos[0], pos[1], pos[2] + rads[2] * 0.58),
            rads[0] * 0.66,
            rads[1] * 0.62,
            rads[2] * 0.34,
            rng,
        )
        root_anchors.append((pos[0], pos[1], max(rads[0], rads[1])))

    bm_add_root_tuft_ground(bm_soil, root_anchors, rng, edge_pad=0.22, max_h=0.075, n_rings=4, segs=30)

    # Rich riverside moss cushions & delicate fern/sedge blades around exposed roots
    for mx, my, mr in [(0.34, -0.18, 0.22), (-0.28, 0.38, 0.23), (-0.18, -0.44, 0.20), (0.22, 0.48, 0.19)]:
        bm_add_moss_cushion(bm_moss, (mx, my, 0.048), mr, mr * 0.82, 0.062, rng)
    for fx, fy in [(0.74, -0.10), (-0.72, 0.06), (0.14, -0.78)]:
        bm_add_fern_cluster(bm_sage, (fx, fy, 0.042), rng, n_fronds=6, scale=0.82)
    for gx, gy in [(-0.34, -0.76), (0.50, 0.66), (-0.78, -0.28), (0.82, -0.52)]:
        bm_add_grass_blades(bm_light, (gx, gy, 0.028), rng, count=7, height_range=(0.10, 0.18), spread=0.09)

    objs = [
        make_bmesh_obj("Willow_AncientTrunk", bm_bark, m_bark, smooth=True),
        make_bmesh_obj("Willow_DeepEmerald", bm_deep, m_willow_deep, smooth=False),
        make_bmesh_obj("Willow_SageMid", bm_sage, m_willow_sage, smooth=False),
        make_bmesh_obj("Willow_OliveLight", bm_light, m_willow_light, smooth=False),
        make_bmesh_obj("Willow_Moss", bm_moss, m_moss, smooth=False),
        make_bmesh_obj("Willow_RocksA", bm_rock_a, m_rock_a, smooth=False),
        make_bmesh_obj("Willow_RocksB", bm_rock_b, m_rock_b, smooth=False),
    ]
    export_and_verify_terrain("kit_weeping_willow_tree", objs, mobile_target_tris=7500)


if __name__ == "__main__":
    print("=== RESCULPTING 4 MUSEUM-GRADE ORGANIC TABLETOP DIORAMA TREES ===")
    build_terrain_pine_cluster()
    build_terrain_autumn_birch()
    build_terrain_oak_wheat()
    build_kit_weeping_willow_tree()
    print("=== ALL 4 ORGANIC DIORAMA TREES EXPORTED & QA RENDERED ===")
