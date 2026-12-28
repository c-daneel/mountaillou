r"""
Montaillou — Ergonomic Medieval Traveler's Campfire & Cooking Pot Builder
-------------------------------------------------------------------------
Generates D:\Montaillou\models\prop_campfire_traveler.glb with:
  - Material 0: VCol_matte    (river stones, ash mound, hewn oak benches, bowl/mug,
                               split firewood, rolled wool bedroll, leather pack, stew & ladle)
  - Material 1: VCol_metal    (wrought-iron tripod, chain, cast-iron cauldron, brass buckles)
  - Material 2: VCol_emissive (glowing coals & licking fire tongues strictly inside stone ring)

Natural human layout:
  - Two sturdy trestle benches placed TANGENTIALLY around the fire (r=0.85m) facing the pot
    with ~27 cm of legroom outside the stone ring (0.46m) and an open tending front.
  - Bedroll & leather rucksack tucked neatly beside the outer ends of the benches (r~0.87m),
    and split dry firewood stacked cleanly on the tending side — ZERO gear near the fire.
  - No jagged brown dirt base slab; compact domed ash bed + embedded legs/stones (y=-0.05m).
"""

import json
import math
import os
import random
import struct
import numpy as np

OUT_GLB = r"D:\Montaillou\models\prop_campfire_traveler.glb"


def hex_lin(h):
    srgb = (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)
    return tuple(pow(max(0.0, min(1.0, v)), 2.2) for v in srgb)


def mul3(c, k):
    return (max(0.002, min(1.0, c[0] * k)), max(0.002, min(1.0, c[1] * k)), max(0.002, min(1.0, c[2] * k)))


def lerp3(a, b, t):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def norm3(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (0.0, 1.0, 0.0) if l < 1e-8 else (v[0] / l, v[1] / l, v[2] / l)


def cross3(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def rot_euler(pt, rx=0.0, ry=0.0, rz=0.0):
    x, y, z = pt
    if rx:
        cx, sx = math.cos(rx), math.sin(rx)
        y, z = y * cx - z * sx, y * sx + z * cx
    if rz:
        cz, sz = math.cos(rz), math.sin(rz)
        x, y = x * cz - y * sz, x * sz + y * cz
    if ry:
        cy, sy = math.cos(ry), math.sin(ry)
        x, z = x * cy + z * sy, -x * sy + z * cy
    return (x, y, z)


class MeshBucket:
    def __init__(self, mat_name, metallic=0.0, roughness=0.88):
        self.mat_name = mat_name
        self.metallic = metallic
        self.roughness = roughness
        self.positions = []
        self.normals = []
        self.colors = []
        self.indices = []

    def add_v(self, pos, norm, col):
        idx = len(self.positions)
        self.positions.append(pos)
        self.normals.append(norm)
        self.colors.append(col)
        return idx

    def add_tri(self, i0, i1, i2):
        self.indices.extend((i0, i1, i2))

    def add_quad(self, i0, i1, i2, i3):
        self.indices.extend((i0, i1, i2, i0, i2, i3))


def xform(pt, pos, rx=0.0, ry=0.0, rz=0.0):
    r = rot_euler(pt, rx, ry, rz)
    return (r[0] + pos[0], r[1] + pos[1], r[2] + pos[2])


def add_box(b, sx, sy, sz, pos, col, rx=0.0, ry=0.0, rz=0.0, col_top=None, col_bot=None):
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    c_top = col_top if col_top else mul3(col, 1.07)
    c_bot = col_bot if col_bot else mul3(col, 0.84)
    faces = [
        ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)], c_top),
        ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)], c_bot),
        ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], col),
        ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)], mul3(col, 0.94)),
        ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)], mul3(col, 0.96)),
        ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)], mul3(col, 0.91)),
    ]
    for n_loc, verts, fc in faces:
        n_w = norm3(rot_euler(n_loc, rx, ry, rz))
        ids = [b.add_v(xform(v, pos, rx, ry, rz), n_w, fc) for v in verts]
        b.add_quad(ids[0], ids[1], ids[2], ids[3])


def add_cyl(b, r_bot, r_top, h, segs, pos, col, rx=0.0, ry=0.0, rz=0.0, cap_bot=True, cap_top=True, col_top=None):
    hy = h * 0.5
    c_top = col_top if col_top else col
    ring_b, ring_t = [], []
    slope = (r_bot - r_top) / max(1e-5, h)
    for i in range(segs):
        a = (i / segs) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        n_loc = norm3((ca, slope, sa))
        n_w = norm3(rot_euler(n_loc, rx, ry, rz))
        ring_b.append(b.add_v(xform((ca * r_bot, -hy, sa * r_bot), pos, rx, ry, rz), n_w, mul3(col, 0.88)))
        ring_t.append(b.add_v(xform((ca * r_top, hy, sa * r_top), pos, rx, ry, rz), n_w, c_top))
    for i in range(segs):
        j = (i + 1) % segs
        b.add_quad(ring_b[i], ring_t[i], ring_t[j], ring_b[j])
    if cap_top and r_top > 1e-4:
        nt = norm3(rot_euler((0, 1, 0), rx, ry, rz))
        c_id = b.add_v(xform((0, hy, 0), pos, rx, ry, rz), nt, mul3(c_top, 1.05))
        cap = [b.add_v(xform((math.cos(i / segs * math.tau) * r_top, hy, math.sin(i / segs * math.tau) * r_top), pos, rx, ry, rz), nt, c_top) for i in range(segs)]
        for i in range(segs):
            b.add_tri(c_id, cap[(i + 1) % segs], cap[i])
    if cap_bot and r_bot > 1e-4:
        nb = norm3(rot_euler((0, -1, 0), rx, ry, rz))
        c_id = b.add_v(xform((0, -hy, 0), pos, rx, ry, rz), nb, mul3(col, 0.8))
        cap = [b.add_v(xform((math.cos(i / segs * math.tau) * r_bot, -hy, math.sin(i / segs * math.tau) * r_bot), pos, rx, ry, rz), nb, mul3(col, 0.82)) for i in range(segs)]
        for i in range(segs):
            b.add_tri(c_id, cap[i], cap[(i + 1) % segs])


def add_pole(b, p0, p1, r0, r1, segs, col):
    dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    ln = math.sqrt(dx * dx + dy * dy + dz * dz) or 1e-5
    t = (dx / ln, dy / ln, dz / ln)
    ref = (1.0, 0.0, 0.0) if abs(t[0]) < 0.85 else (0.0, 0.0, 1.0)
    u = norm3(cross3(t, ref))
    v = norm3(cross3(t, u))
    ring0, ring1 = [], []
    for i in range(segs):
        a = (i / segs) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        n = norm3((u[0] * ca + v[0] * sa, u[1] * ca + v[1] * sa, u[2] * ca + v[2] * sa))
        ring0.append(b.add_v((p0[0] + n[0] * r0, p0[1] + n[1] * r0, p0[2] + n[2] * r0), n, mul3(col, 0.90)))
        ring1.append(b.add_v((p1[0] + n[0] * r1, p1[1] + n[1] * r1, p1[2] + n[2] * r1), n, mul3(col, 1.04)))
    for i in range(segs):
        j = (i + 1) % segs
        b.add_quad(ring0[i], ring0[j], ring1[j], ring1[i])
    c0 = b.add_v(p0, (-t[0], -t[1], -t[2]), mul3(col, 0.85))
    c1 = b.add_v(p1, t, mul3(col, 1.05))
    for i in range(segs):
        j = (i + 1) % segs
        b.add_tri(c0, ring0[j], ring0[i])
        b.add_tri(c1, ring1[i], ring1[j])


def add_ellipsoid(b, rx, ry, rz, seg_u, seg_v, pos, col, rot=(0.0, 0.0, 0.0), wobble=0.0, rng=None, flat_bot=0.0):
    grid = []
    for iv in range(seg_v + 1):
        phi = (iv / seg_v) * math.pi
        sp, cp = math.sin(phi), math.cos(phi)
        row = []
        for iu in range(seg_u):
            th = (iu / seg_u) * math.tau
            ct, st = math.cos(th), math.sin(th)
            w = 1.0 + (rng.uniform(-wobble, wobble) if (wobble and rng and 0 < iv < seg_v) else 0.0)
            lx, ly, lz = ct * sp * rx * w, cp * ry * w, st * sp * rz * w
            if flat_bot and ly < -ry * (1.0 - flat_bot):
                ly = -ry * (1.0 - flat_bot)
            n_loc = norm3((ct * sp / max(rx, 1e-4), cp / max(ry, 1e-4), st * sp / max(rz, 1e-4)))
            n_w = norm3(rot_euler(n_loc, rot[0], rot[1], rot[2]))
            shade = 0.86 + 0.16 * (cp * 0.5 + 0.5)
            row.append(b.add_v(xform((lx, ly, lz), pos, rot[0], rot[1], rot[2]), n_w, mul3(col, shade)))
        grid.append(row)
    for iv in range(seg_v):
        for iu in range(seg_u):
            iu2 = (iu + 1) % seg_u
            b.add_quad(grid[iv][iu], grid[iv][iu2], grid[iv + 1][iu2], grid[iv + 1][iu])


def add_lathe(b, profile, segs, pos, col, flip=False):
    """profile: list of (radius, y, shade_mult) ordered bottom-to-top."""
    rings = []
    n_p = len(profile)
    for k, (rad, y, sm) in enumerate(profile):
        p_prev = profile[max(0, k - 1)]
        p_next = profile[min(n_p - 1, k + 1)]
        dr, dy = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
        nr, ny = dy, -dr
        if flip:
            nr, ny = -nr, -ny
        nl = math.hypot(nr, ny) or 1.0
        nr, ny = nr / nl, ny / nl
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            ring.append(b.add_v((pos[0] + ca * rad, pos[1] + y, pos[2] + sa * rad), norm3((ca * nr, ny, sa * nr)), mul3(col, sm)))
        rings.append(ring)
    for k in range(n_p - 1):
        for i in range(segs):
            j = (i + 1) % segs
            if flip:
                b.add_quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i])
            else:
                b.add_quad(rings[k][i], rings[k + 1][i], rings[k + 1][j], rings[k][j])


def add_bench(b_matte, cx, cz, length=0.82, width=0.25, height=0.36, rng=None, props_kind=None):
    """Sturdy adze-hewn oak trestle bench oriented tangentially so sitters face (0,0)."""
    yaw = math.atan2(-cx, -cz)
    oak_top = hex_lin(0x9C6B3B)
    oak_side = hex_lin(0x82552C)
    oak_dark = hex_lin(0x5E3B1E)

    def to_w(lx, ly, lz):
        return xform((lx, ly, lz), (cx, 0.0, cz), 0.0, yaw, 0.0)

    # Thick plank seat (y = height - 0.052 .. height)
    plank_t = 0.052
    add_box(b_matte, length, plank_t, width, to_w(0.0, height - plank_t * 0.5, 0.0), oak_side, 0.0, yaw, 0.0, col_top=oak_top, col_bot=oak_dark)
    # Two splayed A-trestle slab legs embedded cleanly to y = -0.05m
    leg_h = height - plank_t + 0.05
    leg_cy = (height - plank_t - 0.05) * 0.5
    for sx in (-1.0, 1.0):
        lx = sx * (length * 0.34)
        add_box(b_matte, 0.068, leg_h, width * 0.84, to_w(lx, leg_cy, 0.0), oak_dark, 0.0, yaw, sx * 0.08)
        # Foot sill cleat
        add_box(b_matte, 0.095, 0.065, width * 0.96, to_w(lx + sx * 0.014, 0.005, 0.0), mul3(oak_dark, 0.9), 0.0, yaw, 0.0)
    # Under-seat stretcher beam
    add_box(b_matte, length * 0.72, 0.046, 0.044, to_w(0.0, 0.145, 0.0), oak_dark, 0.0, yaw, 0.0)

    if props_kind == "mug_bowl":
        # Glazed terracotta ale mug on outer-left end of bench
        mug_p = to_w(-length * 0.32, height + 0.046, -0.01)
        add_cyl(b_matte, 0.040, 0.046, 0.092, 10, mug_p, hex_lin(0x9E4B28), col_top=hex_lin(0xB85B32))
        add_box(b_matte, 0.018, 0.052, 0.032, to_w(-length * 0.32 - 0.044, height + 0.046, -0.01), hex_lin(0x8A3E20), 0.0, yaw, 0.0)
        # Turned wooden stew bowl + resting wooden spoon beside the mug
        bowl_p = to_w(-length * 0.16, height, 0.01)
        add_lathe(b_matte, [(0.001, 0.0, 0.8), (0.048, 0.004, 0.85), (0.068, 0.032, 0.96), (0.072, 0.048, 1.04), (0.064, 0.048, 0.94), (0.044, 0.016, 0.80), (0.001, 0.014, 0.78)], 12, bowl_p, hex_lin(0xB47F49))
        sp0 = to_w(-length * 0.16 - 0.02, height + 0.022, 0.01)
        sp1 = to_w(-length * 0.16 + 0.085, height + 0.068, 0.04)
        add_pole(b_matte, sp0, sp1, 0.008, 0.006, 6, hex_lin(0xC9985E))
    elif props_kind == "cloth_knife":
        # Folded oatmeal linen cloth + camp trencher board on far end of Bench 2
        add_box(b_matte, 0.18, 0.022, 0.16, to_w(length * 0.30, height + 0.011, 0.0), hex_lin(0xD8CCB2), 0.0, yaw + 0.12, 0.0)
        add_box(b_matte, 0.11, 0.018, 0.085, to_w(length * 0.30, height + 0.030, 0.0), hex_lin(0xA67542), 0.0, yaw - 0.08, 0.0)


def build_campfire():
    rng = random.Random(130842)
    b_matte = MeshBucket("VCol_matte", metallic=0.0, roughness=0.88)
    b_metal = MeshBucket("VCol_metal", metallic=0.82, roughness=0.34)
    b_emissive = MeshBucket("VCol_emissive", metallic=0.0, roughness=0.50)

    # 1. Compact domed charcoal/ash hearth bed inside the stone ring ONLY (r <= 0.36m, zero brown dirt slab!)
    add_lathe(
        b_matte,
        [(0.36, -0.045, 0.72), (0.34, 0.005, 0.80), (0.27, 0.026, 0.88), (0.16, 0.036, 0.96), (0.001, 0.040, 1.0)],
        16, (0.0, 0.0, 0.0), hex_lin(0x2B2522)
    )

    # 2. Ring of 12 weathered river/field stones (r = 0.37m, outer edge ~0.46m, embedded to y=-0.05m)
    stone_cols = [hex_lin(0x6D6860), hex_lin(0x5E5A54), hex_lin(0x7A746A), hex_lin(0x524F4A)]
    for i in range(12):
        ang = (i / 12.0) * math.tau + rng.uniform(-0.08, 0.08)
        rad = 0.375 + rng.uniform(-0.018, 0.018)
        sx, sz = math.cos(ang) * rad, math.sin(ang) * rad
        rx = rng.uniform(0.086, 0.108)
        ry = rng.uniform(0.072, 0.095)
        rz = rng.uniform(0.076, 0.098)
        add_ellipsoid(
            b_matte, rx, ry, rz, 8, 5, (sx, ry * 0.42, sz),
            stone_cols[i % len(stone_cols)], rot=(rng.uniform(-0.15, 0.15), ang, rng.uniform(-0.15, 0.15)),
            wobble=0.14, rng=rng, flat_bot=0.25
        )

    # 3. Crossed burning firewood logs & glowing embers/flames strictly inside the stone ring (r <= 0.28m)
    char_bark = hex_lin(0x362417)
    char_tip = hex_lin(0x1E1612)
    for k, (ang, tilt, elev) in enumerate([(0.3, 0.14, 0.055), (1.35, 0.18, 0.075), (2.55, 0.15, 0.065), (4.15, 0.20, 0.085)]):
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = (ca * 0.25, elev - 0.02, sa * 0.25)
        p1 = (-ca * 0.21, elev + tilt * 0.35, -sa * 0.21)
        add_pole(b_matte, p0, p1, 0.036, 0.030, 7, char_bark if k % 2 == 0 else char_tip)

    # Glowing coals + 7 stylized flame tongues (VCol_emissive)
    ember_red = hex_lin(0xE84B14)
    flame_org = hex_lin(0xFF7B1C)
    flame_yel = hex_lin(0xFFD24C)
    for i in range(9):
        a = (i / 9.0) * math.tau + rng.uniform(-0.2, 0.2)
        rr = rng.uniform(0.03, 0.16)
        add_ellipsoid(b_emissive, 0.036, 0.024, 0.032, 6, 4, (math.cos(a) * rr, 0.048, math.sin(a) * rr), ember_red if i % 2 == 0 else flame_org)
    for i, (fx, fz, fh, fr) in enumerate([
        (0.0, 0.0, 0.22, 0.058), (0.06, 0.05, 0.18, 0.044), (-0.07, 0.04, 0.17, 0.042),
        (0.04, -0.07, 0.16, 0.040), (-0.05, -0.06, 0.19, 0.045), (0.09, -0.02, 0.13, 0.032), (-0.09, -0.01, 0.14, 0.034),
    ]):
        col_f = flame_yel if i == 0 else (flame_org if i % 2 == 1 else lerp3(flame_org, flame_yel, 0.55))
        add_cyl(b_emissive, fr, 0.004, fh, 6, (fx, 0.05 + fh * 0.5, fz), col_f, rx=rng.uniform(-0.18, 0.18), rz=rng.uniform(-0.18, 0.18), cap_bot=False)

    # 4. Wrought-iron tripod straddling OUTSIDE the stone ring (r=0.49m, clear of both benches!)
    iron_dark = hex_lin(0x282C33)
    iron_hi = hex_lin(0x464D58)
    apex = (0.0, 1.18, 0.0)
    for deg_a in (-90.0, 30.0, 150.0):
        ra = math.radians(deg_a)
        foot = (math.cos(ra) * 0.49, -0.05, math.sin(ra) * 0.49)
        top_tip = (math.cos(ra) * -0.035, 1.24, math.sin(ra) * -0.035)
        add_pole(b_metal, foot, top_tip, 0.022, 0.016, 7, iron_dark)
    # Forged apex collar ring & vertical S-hook chain down to cauldron bail
    add_cyl(b_metal, 0.048, 0.048, 0.052, 10, (0.0, 1.175, 0.0), iron_hi)
    for cy in (1.11, 1.03, 0.95, 0.87, 0.79, 0.72):
        add_box(b_metal, 0.016, 0.068, 0.032, (0.0, cy, 0.0), iron_hi, 0.0, (0.0 if int(cy * 100) % 2 == 0 else math.pi * 0.5), 0.0)

    # 5. Bellied cast-iron cooking cauldron suspended over the flames (y = 0.29 .. 0.56m)
    cauldron_prof = [
        (0.001, 0.295, 0.75), (0.095, 0.305, 0.82), (0.175, 0.355, 0.92), (0.212, 0.435, 1.02),
        (0.195, 0.515, 0.98), (0.176, 0.548, 0.94), (0.204, 0.562, 1.08), (0.194, 0.572, 1.06),
        (0.172, 0.560, 0.88), (0.168, 0.505, 0.76),
    ]
    add_lathe(b_metal, cauldron_prof, 18, (0.0, 0.0, 0.0), iron_dark)
    # Twin forged side bail ears + arched iron bail handle
    for sx in (-1.0, 1.0):
        add_box(b_metal, 0.036, 0.044, 0.026, (sx * 0.202, 0.565, 0.0), iron_hi)
    bail_pts = [(math.cos(t) * 0.202, 0.57 + math.sin(t) * 0.145, 0.0) for t in [i * math.pi / 8.0 for i in range(9)]]
    for i in range(len(bail_pts) - 1):
        add_pole(b_metal, bail_pts[i], bail_pts[i + 1], 0.011, 0.011, 6, iron_hi)

    # Rich bubbling stew surface + chunky carrot, herb & potato bits + angled carved wooden ladle
    add_cyl(b_matte, 0.168, 0.168, 0.018, 16, (0.0, 0.508, 0.0), hex_lin(0x723E1A), cap_bot=False, col_top=hex_lin(0x82481E))
    for cx, cz, cr, col_h in [
        (0.06, 0.05, 0.022, 0xDF6F20), (-0.07, 0.04, 0.020, 0xDF6F20), (0.02, -0.07, 0.024, 0xD8C284),
        (-0.04, -0.05, 0.019, 0x4E8A32), (0.09, -0.03, 0.017, 0x4E8A32), (-0.01, 0.08, 0.018, 0xD8C284),
        (0.03, 0.01, 0.016, 0x4E8A32),
    ]:
        add_ellipsoid(b_matte, cr, cr * 0.55, cr, 6, 4, (cx, 0.520, cz), hex_lin(col_h))
    # Wooden ladle resting naturally over the pot lip
    add_pole(b_matte, (-0.06, 0.49, -0.04), (0.21, 0.72, 0.14), 0.013, 0.010, 6, hex_lin(0xB8864D))

    # 6. TWO TANGENTIAL HEWN-OAK CAMP BENCHES ARRANGED NATURALLY AROUND THE POT (r = 0.85m, facing center!)
    add_bench(b_matte, -0.65, -0.55, length=0.82, width=0.25, height=0.36, rng=rng, props_kind="mug_bowl")
    add_bench(b_matte, +0.67, -0.52, length=0.82, width=0.25, height=0.36, rng=rng, props_kind="cloth_knife")

    # 7. TRAVELER'S GEAR PLACED SAFELY BESIDE THE BENCHES — WELL OUTSIDE THE FIRE RING (r ~ 0.87m!)
    # 7a. Rolled crimson wool bedroll with cream inner spiral & buckled leather straps beside Bench 1's outer end
    br_pos = (-0.84, 0.115, 0.24)
    br_yaw = 1.72  # angled neatly alongside Bench 1's end, ~30 cm clear of fire stones!
    wool_red = hex_lin(0x9E2B22)
    wool_cream = hex_lin(0xE0D4B8)
    leather_dk = hex_lin(0x3D2615)
    brass = hex_lin(0xD4A838)
    add_cyl(b_matte, 0.116, 0.116, 0.50, 12, br_pos, wool_red, rx=0.0, ry=br_yaw, rz=math.pi * 0.5, col_top=wool_red)
    # Visible cream blanket roll spiral core at both ends
    add_cyl(b_matte, 0.072, 0.072, 0.512, 10, br_pos, wool_cream, rx=0.0, ry=br_yaw, rz=math.pi * 0.5)
    add_cyl(b_matte, 0.034, 0.034, 0.518, 8, br_pos, wool_red, rx=0.0, ry=br_yaw, rz=math.pi * 0.5)
    # Twin leather cinch straps + brass buckles
    for off in (-0.15, 0.15):
        sp = xform((off, 0.0, 0.0), br_pos, 0.0, br_yaw, 0.0)
        add_cyl(b_matte, 0.123, 0.123, 0.036, 12, sp, leather_dk, rx=0.0, ry=br_yaw, rz=math.pi * 0.5)
        bp = xform((off, 0.105, 0.065), br_pos, 0.0, br_yaw, 0.0)
        add_box(b_metal, 0.044, 0.032, 0.022, bp, brass, 0.0, br_yaw, 0.0)

    # 7b. Buckled brown leather traveler's rucksack & stoneware canteen beside Bench 2's outer end
    pk_pos = (0.84, 0.16, 0.20)
    pk_yaw = -1.25  # facing slightly inward toward the sitter on Bench 2, ~26 cm clear of fire stones!
    leather_md = hex_lin(0x6B4326)
    leather_lt = hex_lin(0x825532)
    add_box(b_matte, 0.30, 0.34, 0.20, pk_pos, leather_md, 0.10, pk_yaw, 0.0, col_top=leather_lt)
    # Rounded top flap + twin front buckle straps
    add_box(b_matte, 0.315, 0.11, 0.22, xform((0.0, 0.135, 0.01), pk_pos, 0.10, pk_yaw, 0.0), leather_lt, 0.10, pk_yaw, 0.0)
    for sx in (-0.085, 0.085):
        add_box(b_matte, 0.032, 0.22, 0.018, xform((sx, 0.03, 0.108), pk_pos, 0.10, pk_yaw, 0.0), leather_dk, 0.10, pk_yaw, 0.0)
        add_box(b_metal, 0.040, 0.034, 0.024, xform((sx, -0.02, 0.115), pk_pos, 0.10, pk_yaw, 0.0), brass, 0.10, pk_yaw, 0.0)
    # Stoneware travel canteen tucked beside the pack
    add_cyl(b_matte, 0.064, 0.058, 0.17, 10, xform((0.18, -0.075, 0.04), pk_pos, 0.0, pk_yaw, 0.0), hex_lin(0xA68D6A))
    add_cyl(b_matte, 0.024, 0.022, 0.045, 8, xform((0.18, 0.025, 0.04), pk_pos, 0.0, pk_yaw, 0.0), hex_lin(0x8F7552))

    # 8. Neat stack of 5 dry split firewood logs on the open tending side (r = 0.78m, ~20 cm clear of stones!)
    fw_pos = (-0.16, 0.0, 0.78)
    fw_yaw = -0.18
    bark_dry = hex_lin(0x4E3320)
    heartwood = hex_lin(0xC69A64)
    for lx, ly, lz, lrot in [
        (0.0, 0.042, -0.095, 0.04), (0.0, 0.042, 0.0, -0.03), (0.0, 0.042, 0.095, 0.02),
        (0.0, 0.118, -0.048, -0.02), (0.0, 0.118, 0.048, 0.05),
    ]:
        wp = xform((lx, ly, lz), fw_pos, 0.0, fw_yaw, 0.0)
        add_cyl(b_matte, 0.044, 0.042, 0.42, 7, wp, bark_dry, rx=0.0, ry=fw_yaw + lrot, rz=math.pi * 0.5, col_top=heartwood)

    return [b_matte, b_metal, b_emissive]


def export_glb(buckets, out_path):
    buckets = [b for b in buckets if len(b.indices) > 0]
    bin_chunks = bytearray()
    buffer_views, accessors, materials, primitives = [], [], [], []
    all_pts = []

    def append_bytes(raw_bytes, target):
        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)
        offset = len(bin_chunks)
        bin_chunks.extend(raw_bytes)
        idx = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(raw_bytes), "target": target})
        return idx

    for b in buckets:
        mat_idx = len(materials)
        mat_def = {
            "name": b.mat_name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                "metallicFactor": b.metallic,
                "roughnessFactor": b.roughness,
            },
            "doubleSided": False,
        }
        if "emissive" in b.mat_name.lower():
            mat_def["emissiveFactor"] = [1.0, 0.55, 0.15]
        materials.append(mat_def)

        pos_arr = np.array(b.positions, dtype=np.float32)
        all_pts.append(pos_arr)
        norm_arr = np.array(b.normals, dtype=np.float32)
        col_u8 = np.clip(np.round(np.array(b.colors, dtype=np.float32) * 255.0), 0, 255).astype(np.uint8)
        col_rgba = np.concatenate([col_u8, np.full((len(col_u8), 1), 255, dtype=np.uint8)], axis=1)
        use_u16 = len(pos_arr) < 65535
        idx_arr = np.array(b.indices, dtype=np.uint16 if use_u16 else np.uint32)

        bv_pos = append_bytes(pos_arr.tobytes(), 34962)
        bv_norm = append_bytes(norm_arr.tobytes(), 34962)
        bv_col = append_bytes(col_rgba.tobytes(), 34962)
        bv_idx = append_bytes(idx_arr.tobytes(), 34963)

        acc_pos = len(accessors)
        accessors.append({
            "bufferView": bv_pos, "componentType": 5126, "count": len(pos_arr), "type": "VEC3",
            "min": [float(v) for v in pos_arr.min(axis=0)], "max": [float(v) for v in pos_arr.max(axis=0)],
        })
        acc_norm = len(accessors)
        accessors.append({"bufferView": bv_norm, "componentType": 5126, "count": len(norm_arr), "type": "VEC3"})
        acc_col = len(accessors)
        accessors.append({"bufferView": bv_col, "componentType": 5121, "normalized": True, "count": len(col_rgba), "type": "VEC4"})
        acc_idx = len(accessors)
        accessors.append({"bufferView": bv_idx, "componentType": 5123 if use_u16 else 5125, "count": len(idx_arr), "type": "SCALAR"})
        primitives.append({"attributes": {"POSITION": acc_pos, "NORMAL": acc_norm, "COLOR_0": acc_col}, "indices": acc_idx, "material": mat_idx})

    while len(bin_chunks) % 4 != 0:
        bin_chunks.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "Montaillou Ergonomic Campfire Builder"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": "CampfireRoot", "mesh": 0}],
        "meshes": [{"name": "CampfireMesh", "primitives": primitives}], "materials": materials,
        "bufferViews": buffer_views, "accessors": accessors, "buffers": [{"byteLength": len(bin_chunks)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunks)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_chunks), 0x004E4942))
        f.write(bin_chunks)

    pts = np.concatenate(all_pts, axis=0)
    mn, mx = pts.min(axis=0), pts.max(axis=0)
    tris = sum(len(b.indices) // 3 for b in buckets)
    return tris, total_len, mn, mx


if __name__ == "__main__":
    buckets = build_campfire()
    tris, nbytes, mn, mx = export_glb(buckets, OUT_GLB)
    print(f"BUILT {OUT_GLB} | {tris} tris | {nbytes / 1024:.1f} KB")
    print(f"BOUNDS: x=[{mn[0]:.3f}, {mx[0]:.3f}] y=[{mn[1]:.3f}, {mx[1]:.3f}] z=[{mn[2]:.3f}, {mx[2]:.3f}]")
