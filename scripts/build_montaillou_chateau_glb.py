r"""
Montaillou — Intact 14th-Century Château de Montaillou (Castellan Keep) GLB Builder
-----------------------------------------------------------------------------------
Generates D:\Montaillou\models\bldg_montaillou_chateau.glb with standard merged
vertex-color materials (VCol_matte, VCol_metal, VCol_emissive) matching the exact
Pyrenean limestone ashlar aesthetic of terrain_chateau_ruin.glb as an intact
fortified 1308-1321 Count of Foix donjon keep.
"""

import json
import math
import random
import struct
import numpy as np

OUT_GLB = r"D:\Montaillou\models\bldg_montaillou_chateau.glb"


def hex_lin(h):
    srgb = (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)
    return tuple(pow(max(0.0, min(1.0, v)), 2.2) for v in srgb)


def mul3(c, k):
    return (max(0.002, min(1.0, c[0] * k)), max(0.002, min(1.0, c[1] * k)), max(0.002, min(1.0, c[2] * k)))


def norm3(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (0.0, 1.0, 0.0) if l < 1e-8 else (v[0] / l, v[1] / l, v[2] / l)


def cross3(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def rot_xyz(pt, rx=0.0, ry=0.0, rz=0.0):
    x, y, z = pt
    if rx:
        c, s = math.cos(rx), math.sin(rx)
        y, z = y * c - z * s, y * s + z * c
    if ry:
        c, s = math.cos(ry), math.sin(ry)
        x, z = x * c + z * s, -x * s + z * c
    if rz:
        c, s = math.cos(rz), math.sin(rz)
        x, y = x * c - y * s, x * s + y * c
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

    def add_quad(self, p0, p1, p2, p3, col):
        e1 = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
        e2 = (p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])
        n = norm3(cross3(e1, e2))
        base = len(self.positions)
        for p in (p0, p1, p2, p3):
            self.positions.append(p)
            self.normals.append(n)
            self.colors.append(col)
        self.indices.extend((base, base + 1, base + 2, base, base + 2, base + 3))

    def add_tri(self, p0, p1, p2, col):
        e1 = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
        e2 = (p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])
        n = norm3(cross3(e1, e2))
        base = len(self.positions)
        for p in (p0, p1, p2):
            self.positions.append(p)
            self.normals.append(n)
            self.colors.append(col)
        self.indices.extend((base, base + 1, base + 2))

    def add_box(self, center, size, col, rx=0.0, ry=0.0, rz=0.0, shade=0.07):
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        cx, cy, cz = center
        corners = [
            (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
            (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
        ]
        pts = [tuple(rot_xyz(p, rx, ry, rz)[i] + (cx, cy, cz)[i] for i in range(3)) for p in corners]
        faces = [
            (4, 5, 6, 7, 1.0 + shade * 0.3),
            (1, 0, 3, 2, 1.0 - shade * 0.5),
            (5, 1, 2, 6, 1.0),
            (0, 4, 7, 3, 1.0 - shade * 0.3),
            (7, 6, 2, 3, 1.0 + shade),
            (0, 1, 5, 4, 1.0 - shade),
        ]
        for a, b, c, d, k in faces:
            self.add_quad(pts[a], pts[b], pts[c], pts[d], mul3(col, k))

    def add_frustum_box(self, y0, y1, w0, d0, w1, d1, cx, cz, col, shade=0.08):
        p = [
            (cx - w0 * 0.5, y0, cz - d0 * 0.5), (cx + w0 * 0.5, y0, cz - d0 * 0.5),
            (cx + w0 * 0.5, y0, cz + d0 * 0.5), (cx - w0 * 0.5, y0, cz + d0 * 0.5),
            (cx - w1 * 0.5, y1, cz - d1 * 0.5), (cx + w1 * 0.5, y1, cz - d1 * 0.5),
            (cx + w1 * 0.5, y1, cz + d1 * 0.5), (cx - w1 * 0.5, y1, cz + d1 * 0.5),
        ]
        self.add_quad(p[3], p[2], p[6], p[7], mul3(col, 1.0 + shade * 0.25))  # +Z
        self.add_quad(p[1], p[0], p[4], p[5], mul3(col, 1.0 - shade * 0.45))  # -Z
        self.add_quad(p[2], p[1], p[5], p[6], mul3(col, 1.0))                 # +X
        self.add_quad(p[0], p[3], p[7], p[4], mul3(col, 1.0 - shade * 0.25))  # -X
        self.add_quad(p[7], p[6], p[5], p[4], mul3(col, 1.0 + shade))         # +Y
        self.add_quad(p[0], p[1], p[2], p[3], mul3(col, 1.0 - shade))         # -Y


def build_chateau():
    rng = random.Random(1308)
    matte = MeshBucket("VCol_matte", metallic=0.0, roughness=0.90)
    metal = MeshBucket("VCol_metal", metallic=0.82, roughness=0.34)
    emis = MeshBucket("VCol_emissive", metallic=0.0, roughness=0.25)

    # Pyrenean limestone, slate, timber & County of Foix heraldic palette
    stones = [hex_lin(0x8c9095), hex_lin(0x7c8187), hex_lin(0x9a9ea3), hex_lin(0x6e737a)]
    dark_stone = hex_lin(0x5b6067)
    light_stone = hex_lin(0xa8acb0)
    mortar_core = hex_lin(0x747980)
    oak_dark = hex_lin(0x472d19)
    oak_mid = hex_lin(0x5c3b22)
    slate_dark = hex_lin(0x233042)
    slate_mid = hex_lin(0x2f4056)
    slate_hi = hex_lin(0x3a4d66)
    foix_red = hex_lin(0xa81f24)
    foix_gold = hex_lin(0xd9a42e)
    moss = hex_lin(0x4a6334)
    iron = hex_lin(0x353a42)
    brass = hex_lin(0xd4a238)
    glow_warm = hex_lin(0xffbd55)
    glow_hot = hex_lin(0xffe08a)

    def pick_stone(k=1.0):
        return mul3(rng.choice(stones), k)

    # 1. Deep battered crag foundation plinth (y = -0.55 .. 0.62) — zero floating on hilltop slopes!
    matte.add_box((0.0, -0.25, -0.02), (3.82, 0.62, 3.44), dark_stone)
    matte.add_frustum_box(0.0, 0.64, 3.80, 3.42, 3.46, 3.06, 0.0, -0.02, hex_lin(0x696e75))
    # Grounded crag boulders tucked against rear & flank plinth edges
    for bx, bz, sx, sy, sz in [
        (-1.82, 0.95, 0.42, 0.34, 0.40), (1.80, 0.85, 0.44, 0.32, 0.38),
        (-1.78, -1.25, 0.46, 0.38, 0.44), (1.76, -1.35, 0.42, 0.35, 0.42),
    ]:
        matte.add_box((bx, sy * 0.32 - 0.10, bz), (sx, sy, sz), pick_stone(0.86), ry=rng.uniform(-0.4, 0.4))
    # Subtle lichen/moss patches near base joints
    for mx, my, mz in [(-1.68, 0.14, 0.55), (1.68, 0.16, -0.60), (-1.20, 0.12, -1.66)]:
        matte.add_box((mx, my, mz), (0.34, 0.14, 0.24), moss)

    # 2. Main dressed limestone keep body (x: -1.68..1.68, z: -1.50..1.46, y: 0.60..3.88)
    matte.add_box((0.0, 2.24, -0.02), (3.36, 3.28, 2.96), mortar_core)

    # Ashlar dressed stone relief blocks on all 4 walls (proud by 0.032m, zero coplanar overlap)
    for row in range(8):
        yc = 0.82 + row * 0.38
        stagger = (row % 2) * 0.28
        # Front (+Z) and Back (-Z) walls
        for s_z, z_face in ((1, 1.472), (-1, -1.512)):
            for col_i in range(5):
                xc = -1.24 + col_i * 0.62 + (stagger - 0.14)
                if abs(xc) > 1.38:
                    continue
                if s_z == 1 and yc < 2.25 and abs(xc) < 0.72:
                    continue  # clear front gatehouse portal
                if yc > 2.40 and yc < 3.45 and abs(xc) < 0.85:
                    continue  # clear upper windows
                w = 0.48 if col_i % 2 == 0 else 0.40
                matte.add_box((xc, yc, z_face), (w, 0.26, 0.045), pick_stone())
        # Left (-X) and Right (+X) walls
        for s_x, x_face in ((-1, -1.692), (1, 1.692)):
            for col_i in range(4):
                zc = -1.04 + col_i * 0.68 + (stagger - 0.14)
                if abs(zc) > 1.18:
                    continue
                if yc > 2.40 and yc < 3.45 and abs(zc) < 0.45:
                    continue
                matte.add_box((x_face, yc, zc), (0.045, 0.26, 0.48), pick_stone())

    # Alternating proud corner quoins on all 4 vertical keep edges
    for sx in (-1, 1):
        for sz in (-1, 1):
            for q in range(11):
                yq = 0.72 + q * 0.295
                long_x = (q % 2 == 0)
                qw = 0.42 if long_x else 0.28
                qd = 0.28 if long_x else 0.42
                qx = sx * (1.71 - qw * 0.5)
                qz = (-0.02) + sz * (1.51 - qd * 0.5)
                matte.add_box((qx, yq, qz), (qw, 0.25, qd), light_stone if q % 2 == 0 else pick_stone(0.95))

    # Horizontal stringcourse belt molding at y = 2.18m & upper cornice at y = 3.84m
    matte.add_box((0.0, 2.18, -0.02), (3.52, 0.11, 3.12), light_stone)
    matte.add_box((0.0, 3.84, -0.02), (3.56, 0.12, 3.16), light_stone)

    # 3. Fortified Front Gatehouse Porch (+Z face, z = 1.46 .. 1.84) with steps, portcullis & Foix heraldry
    # Two projecting gate piers flanking the arched entrance
    for sx in (-1, 1):
        matte.add_box((sx * 0.66, 1.06, 1.56), (0.38, 2.12, 0.44), pick_stone(0.96))
        matte.add_box((sx * 0.68, 0.26, 1.72), (0.34, 0.54, 0.26), dark_stone)
        # Flanking low stone stair cheek-walls (echoing terrain_chateau_ruin steps)
        matte.add_box((sx * 0.72, 0.18, 1.78), (0.24, 0.36, 0.22), light_stone)
    # Threshold steps
    matte.add_box((0.0, 0.08, 1.74), (1.16, 0.16, 0.32), light_stone)
    matte.add_box((0.0, 0.22, 1.60), (1.06, 0.14, 0.28), pick_stone(1.02))
    # Gatehouse lintel hood & corbeled pediment cap
    matte.add_box((0.0, 2.08, 1.58), (1.72, 0.24, 0.48), light_stone)
    matte.add_box((0.0, 2.24, 1.57), (1.80, 0.10, 0.52), hex_lin(0x9ea2a7))
    # Radial stone voussoir arch blocks framing the portal
    for ai in range(7):
        ang = -math.pi * 0.44 + (ai / 6.0) * math.pi * 0.88
        vx = math.sin(ang) * 0.52
        vy = 1.42 + math.cos(ang) * 0.46
        matte.add_box((vx, vy, 1.62), (0.18, 0.22, 0.26), light_stone if ai % 2 == 0 else stones[1], rz=-ang)

    # Recessed oak double castle doors (z = 1.48) + wrought-iron strap hinges & ring pulls
    matte.add_box((0.0, 1.05, 1.48), (0.98, 1.52, 0.08), oak_dark)
    for px in (-0.36, -0.18, 0.18, 0.36):
        matte.add_box((px, 1.04, 1.525), (0.14, 1.44, 0.022), oak_mid)
    matte.add_box((0.0, 1.05, 1.535), (0.04, 1.48, 0.024), oak_dark)
    for hy in (0.62, 1.12, 1.48):
        for sx in (-1, 1):
            metal.add_box((sx * 0.28, hy, 1.545), (0.38, 0.055, 0.025), iron)
    for sx in (-1, 1):
        metal.add_box((sx * 0.10, 0.96, 1.56), (0.06, 0.09, 0.03), brass)
    # Raised wrought-iron portcullis grille tucked under the arch (y = 1.48..1.84)
    for bx in (-0.36, -0.18, 0.0, 0.18, 0.36):
        metal.add_box((bx, 1.64, 1.595), (0.032, 0.36, 0.032), iron)
    for by in (1.50, 1.66, 1.80):
        metal.add_box((0.0, by, 1.595), (0.86, 0.032, 0.032), iron)

    # Wrought-iron gate wall lantern (+X gate pier) with warm glowing amber core
    metal.add_box((0.88, 1.52, 1.66), (0.16, 0.035, 0.035), iron)
    metal.add_box((0.95, 1.38, 1.66), (0.15, 0.24, 0.15), iron)
    metal.add_box((0.95, 1.52, 1.66), (0.19, 0.06, 0.19), iron)
    emis.add_box((0.95, 1.38, 1.66), (0.11, 0.16, 0.175), glow_warm)
    emis.add_box((0.95, 1.38, 1.66), (0.175, 0.16, 0.11), glow_warm)

    # County of Foix Heraldic Escutcheon (Or & Gules pales) above gate + twin upper banners
    matte.add_box((0.0, 2.52, 1.52), (0.44, 0.50, 0.08), light_stone)
    for bi, bx in enumerate((-0.12, -0.04, 0.04, 0.12)):
        matte.add_box((bx, 2.52, 1.565), (0.075, 0.38, 0.03), foix_gold if bi % 2 == 0 else foix_red)
    for sx in (-1, 1):
        # Timber crossbar & twin crimson-and-gold Foix banners flanking the upper keep front
        matte.add_box((sx * 1.12, 3.42, 1.55), (0.46, 0.05, 0.05), oak_dark)
        metal.add_box((sx * 1.12, 3.42, 1.58), (0.06, 0.06, 0.05), brass)
        matte.add_box((sx * 1.12, 2.94, 1.545), (0.36, 0.90, 0.03), foix_red)
        matte.add_box((sx * 1.12, 2.94, 1.568), (0.12, 0.86, 0.02), foix_gold)
        matte.add_box((sx * 1.12, 2.46, 1.55), (0.22, 0.12, 0.03), foix_gold)

    # 4. Warm-Lit Upper Castellan Hall Lancet Windows & Lower Cross-Slit Meurtrières
    def add_lancet_window(cx, cy, cz, normal_axis):
        if normal_axis == "+Z":
            matte.add_box((cx, cy, cz + 0.02), (0.48, 0.78, 0.09), light_stone)
            emis.add_box((cx, cy, cz + 0.052), (0.32, 0.60, 0.04), glow_warm)
            emis.add_box((cx, cy - 0.06, cz + 0.062), (0.24, 0.34, 0.03), glow_hot)
            metal.add_box((cx, cy, cz + 0.075), (0.032, 0.62, 0.025), iron)
            metal.add_box((cx, cy + 0.02, cz + 0.075), (0.34, 0.032, 0.025), iron)
        elif normal_axis == "-Z":
            matte.add_box((cx, cy, cz - 0.02), (0.48, 0.78, 0.09), light_stone)
            emis.add_box((cx, cy, cz - 0.052), (0.32, 0.60, 0.04), glow_warm)
            metal.add_box((cx, cy, cz - 0.075), (0.032, 0.62, 0.025), iron)
            metal.add_box((cx, cy + 0.02, cz - 0.075), (0.34, 0.032, 0.025), iron)
        else:
            sg = 1 if normal_axis == "+X" else -1
            matte.add_box((cx + sg * 0.02, cy, cz), (0.09, 0.78, 0.48), light_stone)
            emis.add_box((cx + sg * 0.052, cy, cz), (0.04, 0.60, 0.32), glow_warm)
            metal.add_box((cx + sg * 0.075, cy, cz), (0.025, 0.62, 0.032), iron)
            metal.add_box((cx + sg * 0.075, cy + 0.02, cz), (0.025, 0.032, 0.34), iron)

    add_lancet_window(-0.46, 3.06, 1.46, "+Z")
    add_lancet_window(0.46, 3.06, 1.46, "+Z")
    add_lancet_window(0.0, 3.04, -1.50, "-Z")
    add_lancet_window(1.68, 3.04, 0.04, "+X")
    add_lancet_window(-1.68, 3.04, 0.14, "-X")

    # Lower-story narrow defensive arrow-slits (dark recessed cross-loops)
    for sx in (-1, 1):
        for az in (-0.64, 0.56):
            matte.add_box((sx * 1.69, 1.42, az), (0.05, 0.54, 0.10), dark_stone)
            matte.add_box((sx * 1.69, 1.46, az), (0.05, 0.09, 0.24), dark_stone)
    for ax in (-0.72, 0.72):
        matte.add_box((ax, 1.42, -1.51), (0.10, 0.54, 0.05), dark_stone)
        matte.add_box((ax, 1.46, -1.51), (0.24, 0.09, 0.05), dark_stone)

    # 5. Projecting Corbelled Machicolations & Intact Crenellated Battlement Parapet (y = 3.74 .. 4.44)
    for cx in np.linspace(-1.54, 1.54, 7):
        for sz in (-1, 1):
            matte.add_box((float(cx), 3.74, -0.02 + sz * 1.58), (0.16, 0.22, 0.24), dark_stone)
    for cz in np.linspace(-1.34, 1.30, 6):
        for sx in (-1, 1):
            matte.add_box((sx * 1.78, 3.74, float(cz)), (0.24, 0.22, 0.16), dark_stone)

    # Continuous parapet breastwork (y = 3.88 .. 4.18) overhanging slightly on the corbels
    matte.add_box((0.0, 4.02, 1.56), (3.76, 0.32, 0.26), pick_stone(0.98))
    matte.add_box((0.0, 4.02, -1.60), (3.76, 0.32, 0.26), pick_stone(0.95))
    matte.add_box((-1.75, 4.02, -0.02), (0.26, 0.32, 3.42), pick_stone(0.97))
    matte.add_box((1.75, 4.02, -0.02), (0.26, 0.32, 3.42), pick_stone(0.97))
    # Stone battlement wall-walk deck inside parapet
    matte.add_box((0.0, 3.92, -0.02), (3.32, 0.12, 2.94), dark_stone)

    # Crisp crenellated merlons + coping caps around full perimeter
    for mx in (-1.62, -0.82, 0.0, 0.82, 1.62):
        for sz, mz in ((1, 1.56), (-1, -1.60)):
            if sz == -1 and mx < -0.6:
                continue  # NW turret rises here
            matte.add_box((mx, 4.30, mz), (0.48, 0.28, 0.26), pick_stone(1.01))
            matte.add_box((mx, 4.46, mz), (0.52, 0.07, 0.30), light_stone)
    for mz in (-0.82, 0.0, 0.82):
        for sx, mx in ((-1, -1.75), (1, 1.75)):
            if sx == -1 and mz < -0.4:
                continue  # NW turret rises here
            matte.add_box((mx, 4.30, mz), (0.26, 0.28, 0.48), pick_stone(1.0))
            matte.add_box((mx, 4.46, mz), (0.30, 0.07, 0.52), light_stone)

    # 6. Recessed Steep Pyrenean Dark-Slate Pitched Keep Roof (y = 3.98 .. 5.06)
    # Gable walls at ±X inside the parapet
    for sx in (-1, 1):
        x_g = sx * 1.38
        p_bl = (x_g, 3.98, -1.16)
        p_br = (x_g, 3.98, 1.12)
        p_top = (x_g, 5.02, -0.02)
        if sx > 0:
            matte.add_tri(p_br, p_bl, p_top, pick_stone(0.96))
        else:
            matte.add_tri(p_bl, p_br, p_top, pick_stone(0.94))
    # Stepped slate roof slopes (+Z and -Z) with timber ridge & slate tile bands
    for step in range(5):
        t0, t1 = step / 5.0, (step + 1) / 5.0
        yc = 4.02 + (t0 + t1) * 0.5 * 1.02
        off = 1.24 * (1.0 - (t0 + t1) * 0.5)
        col_s = slate_dark if step % 2 == 0 else slate_mid
        for sz in (-1, 1):
            matte.add_box((0.0, yc, -0.02 + sz * off), (2.94, 0.14, 0.36), col_s, rx=sz * 0.72)
    # Ridge crest beam & iron finial crosses
    matte.add_box((0.0, 5.05, -0.02), (3.02, 0.14, 0.18), slate_hi)
    for fx in (-1.36, 1.36):
        metal.add_box((fx, 5.20, -0.02), (0.045, 0.28, 0.045), iron)
        metal.add_box((fx, 5.26, -0.02), (0.045, 0.045, 0.14), iron)

    # 7. North-West Stone Watch-Turret / Chimney Donjon Stack (x: -1.86..-0.86, z: -1.70..-0.70, y: 3.88..5.45)
    tx, tz = -1.36, -1.20
    matte.add_box((tx, 4.56, tz), (0.98, 1.36, 0.98), pick_stone(0.96))
    # Corner quoins & stone cornice on turret
    for sx in (-1, 1):
        for sz in (-1, 1):
            for q in range(4):
                matte.add_box((tx + sx * 0.44, 4.06 + q * 0.30, tz + sz * 0.44), (0.18, 0.22, 0.18), light_stone if q % 2 == 0 else stones[1])
    matte.add_box((tx, 5.22, tz), (1.12, 0.10, 1.12), light_stone)
    # Turret crenellations & recessed dark hearth chimney flue
    for sx in (-1, 1):
        for sz in (-1, 1):
            matte.add_box((tx + sx * 0.42, 5.36, tz + sz * 0.42), (0.28, 0.20, 0.28), light_stone)
    matte.add_box((tx, 5.27, tz), (0.48, 0.08, 0.48), hex_lin(0x22252a))
    # Iron flagpole & crimson-gold Foix swallowtail pennant flying atop the turret
    metal.add_box((tx + 0.38, 5.76, tz + 0.38), (0.036, 0.74, 0.036), iron)
    matte.add_box((tx + 0.62, 5.96, tz + 0.38), (0.46, 0.22, 0.028), foix_red, ry=0.14)
    matte.add_box((tx + 0.62, 5.96, tz + 0.398), (0.42, 0.08, 0.02), foix_gold, ry=0.14)

    return [emis, matte, metal]


def export_glb(buckets, out_path):
    materials, mat_index, buffer_views, accessors, bin_chunks = [], {}, [], [], bytearray()
    nodes, meshes = [], []
    all_pts = []

    def get_mat(b):
        if b.mat_name in mat_index:
            return mat_index[b.mat_name]
        idx = len(materials)
        md = {
            "name": b.mat_name,
            "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0], "metallicFactor": b.metallic, "roughnessFactor": b.roughness},
            "doubleSided": False,
        }
        if "emissive" in b.mat_name.lower():
            md["emissiveFactor"] = [1.0, 0.62, 0.18]
        materials.append(md)
        mat_index[b.mat_name] = idx
        return idx

    def append_bytes(raw, target):
        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)
        off = len(bin_chunks)
        bin_chunks.extend(raw)
        bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": target})
        return bv

    for b in buckets:
        if not b.indices:
            continue
        pos = np.array(b.positions, dtype=np.float32)
        all_pts.append(pos)
        nrm = np.array(b.normals, dtype=np.float32)
        col_u8 = np.clip(np.round(np.array(b.colors, dtype=np.float32) * 255.0), 0, 255).astype(np.uint8)
        col = np.concatenate([col_u8, np.full((len(col_u8), 1), 255, dtype=np.uint8)], axis=1)
        u16 = len(pos) < 65535
        idx = np.array(b.indices, dtype=np.uint16 if u16 else np.uint32)
        bv_p, bv_n = append_bytes(pos.tobytes(), 34962), append_bytes(nrm.tobytes(), 34962)
        bv_c, bv_i = append_bytes(col.tobytes(), 34962), append_bytes(idx.tobytes(), 34963)
        ap = len(accessors)
        accessors.append({"bufferView": bv_p, "componentType": 5126, "count": len(pos), "type": "VEC3", "min": [float(v) for v in pos.min(0)], "max": [float(v) for v in pos.max(0)]})
        an = len(accessors)
        accessors.append({"bufferView": bv_n, "componentType": 5126, "count": len(nrm), "type": "VEC3"})
        ac = len(accessors)
        accessors.append({"bufferView": bv_c, "componentType": 5121, "normalized": True, "count": len(col), "type": "VEC4"})
        ai = len(accessors)
        accessors.append({"bufferView": bv_i, "componentType": 5123 if u16 else 5125, "count": len(idx), "type": "SCALAR"})
        mi = len(meshes)
        meshes.append({"name": f"Merged_{b.mat_name.split('_')[-1]}", "primitives": [{"attributes": {"POSITION": ap, "NORMAL": an, "COLOR_0": ac}, "indices": ai, "material": get_mat(b)}]})
        nodes.append({"name": meshes[-1]["name"], "mesh": mi})

    while len(bin_chunks) % 4 != 0:
        bin_chunks.append(0)
    gltf = {
        "asset": {"version": "2.0", "generator": "Montaillou Intact Chateau Builder"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "bufferViews": buffer_views,
        "accessors": accessors,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jb) % 4 != 0:
        jb += b" "
    tot = 12 + 8 + len(jb) + 8 + len(bin_chunks)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, tot))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A))
        f.write(jb)
        f.write(struct.pack("<II", len(bin_chunks), 0x004E4942))
        f.write(bin_chunks)

    pts = np.concatenate(all_pts, axis=0)
    tris = sum(len(b.indices) // 3 for b in buckets)
    return tris, tot, pts.min(0), pts.max(0)


if __name__ == "__main__":
    buckets = build_chateau()
    tris, nbytes, mn, mx = export_glb(buckets, OUT_GLB)
    print(f"BUILT {OUT_GLB} | {tris} tris | {nbytes / 1024:.1f} KB")
    print(f"BOUNDS: x=[{mn[0]:.3f}, {mx[0]:.3f}] y=[{mn[1]:.3f}, {mx[1]:.3f}] z=[{mn[2]:.3f}, {mx[2]:.3f}]")
