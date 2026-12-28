r"""
Montaillou — Riverside Undershot Watermill GLB Builder
------------------------------------------------------
Generates D:\Montaillou\models\terrain_watermill.glb with TWO scene nodes:
  - Node 0: Millhouse_Static  (VCol_matte, VCol_metal, VCol_emissive)
      Half-timbered stone-and-plaster millhouse, shingled roof, stone chimney,
      arched plank door & shingled loading porch, 4 glowing mullioned windows,
      leaning carved millstone, 3 cinched burlap grain sacks, stone axle collar,
      and DEEP riverbed stone foundation plinth & outboard axle bearing pier
      extending down to y = -0.85m so ZERO geometry ever floats over water.
      No fake static cyan water slab and no disconnected mid-air flume.
  - Node 1: Waterwheel_Rotor  (translation = [1.08, 0.84, -0.02], pivot at axle)
      Oak axle shaft, twin 16-segment wooden rims, 16 radial oak spokes,
      16 wrought-iron splice plates, and 16 angled wooden undershot paddles
      (outer radius = 1.00m so bottom paddles dip ~8cm below WATER_LEVEL=0.08
      when placed at inst.y = 0.18, scale = 1.12).
"""

import json
import math
import random
import struct
import numpy as np

OUT_GLB = r"D:\Montaillou\models\terrain_watermill.glb"
WHEEL_PIVOT = (1.08, 0.84, -0.02)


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

    def add_tri(self, p0, p1, p2, col, flat_n=None):
        if flat_n is None:
            e1 = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
            e2 = (p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])
            flat_n = norm3(cross3(e1, e2))
        base = len(self.positions)
        for p in (p0, p1, p2):
            self.positions.append(p)
            self.normals.append(flat_n)
            self.colors.append(col)
        self.indices.extend((base, base + 1, base + 2))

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

    def add_box(self, center, size, col, rx=0.0, ry=0.0, rz=0.0, shade_var=0.07):
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        cx, cy, cz = center
        corners = [
            (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
            (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
        ]
        pts = []
        for p in corners:
            rp = rot_xyz(p, rx, ry, rz)
            pts.append((rp[0] + cx, rp[1] + cy, rp[2] + cz))
        # Outward CCW faces
        faces = [
            (4, 5, 6, 7, 1.0 + shade_var * 0.3),   # +Z
            (1, 0, 3, 2, 1.0 - shade_var * 0.5),   # -Z
            (5, 1, 2, 6, 1.0),                     # +X
            (0, 4, 7, 3, 1.0 - shade_var * 0.3),   # -X
            (7, 6, 2, 3, 1.0 + shade_var),         # +Y top
            (0, 1, 5, 4, 1.0 - shade_var),         # -Y bottom
        ]
        for a, b, c, d, k in faces:
            self.add_quad(pts[a], pts[b], pts[c], pts[d], mul3(col, k))

    def add_gable_prism(self, x0, x1, z0, z1, y_bot, y_eave, y_peak, col):
        zm = 0.5 * (z0 + z1)
        # 5-vert cross section on x0 and x1: (z0,y_bot), (z1,y_bot), (z1,y_eave), (zm,y_peak), (z0,y_eave)
        s0 = [(x0, y_bot, z0), (x0, y_bot, z1), (x0, y_eave, z1), (x0, y_peak, zm), (x0, y_eave, z0)]
        s1 = [(x1, y_bot, z0), (x1, y_bot, z1), (x1, y_eave, z1), (x1, y_peak, zm), (x1, y_eave, z0)]
        # Side walls & roof slopes
        self.add_quad(s0[1], s1[1], s1[2], s0[2], mul3(col, 1.03))  # +Z wall
        self.add_quad(s1[0], s0[0], s0[4], s1[4], mul3(col, 0.94))  # -Z wall
        self.add_quad(s0[2], s1[2], s1[3], s0[3], mul3(col, 1.05))  # +Z roof slope
        self.add_quad(s1[4], s0[4], s0[3], s1[3], mul3(col, 0.98))  # -Z roof slope
        # -X gable end (outward -X)
        self.add_quad(s0[0], s0[1], s0[2], s0[4], mul3(col, 0.97))
        self.add_tri(s0[4], s0[2], s0[3], mul3(col, 0.97))
        # +X gable end (outward +X)
        self.add_quad(s1[1], s1[0], s1[4], s1[2], mul3(col, 1.01))
        self.add_tri(s1[2], s1[4], s1[3], mul3(col, 1.01))

    def add_beam(self, p0, p1, w, h, col):
        dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        L = math.sqrt(dx * dx + dy * dy + dz * dz)
        if L < 1e-5:
            return
        ax = (dx / L, dy / L, dz / L)
        up = (0.0, 1.0, 0.0) if abs(ax[1]) < 0.92 else (1.0, 0.0, 0.0)
        u = norm3(cross3(up, ax))
        v = norm3(cross3(ax, u))
        hw, hh = w * 0.5, h * 0.5
        def mk(p, su, sv):
            return (p[0] + u[0] * su + v[0] * sv, p[1] + u[1] * su + v[1] * sv, p[2] + u[2] * su + v[2] * sv)
        r0 = [mk(p0, -hw, -hh), mk(p0, hw, -hh), mk(p0, hw, hh), mk(p0, -hw, hh)]
        r1 = [mk(p1, -hw, -hh), mk(p1, hw, -hh), mk(p1, hw, hh), mk(p1, -hw, hh)]
        for i in range(4):
            ni = (i + 1) % 4
            self.add_quad(r0[i], r0[ni], r1[ni], r1[i], mul3(col, 0.96 + 0.04 * (i % 2)))
        self.add_quad(r0[3], r0[2], r0[1], r0[0], mul3(col, 0.90))
        self.add_quad(r1[0], r1[1], r1[2], r1[3], mul3(col, 1.04))

    def add_cylinder(self, p0, p1, r0, r1, segs, col):
        dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        L = math.sqrt(dx * dx + dy * dy + dz * dz)
        if L < 1e-5:
            return
        ax = (dx / L, dy / L, dz / L)
        up = (0.0, 1.0, 0.0) if abs(ax[1]) < 0.92 else (1.0, 0.0, 0.0)
        u = norm3(cross3(up, ax))
        v = norm3(cross3(ax, u))
        ring0, ring1 = [], []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            ring0.append((p0[0] + (u[0] * ca + v[0] * sa) * r0, p0[1] + (u[1] * ca + v[1] * sa) * r0, p0[2] + (u[2] * ca + v[2] * sa) * r0))
            ring1.append((p1[0] + (u[0] * ca + v[0] * sa) * r1, p1[1] + (u[1] * ca + v[1] * sa) * r1, p1[2] + (u[2] * ca + v[2] * sa) * r1))
        for k in range(segs):
            nk = (k + 1) % segs
            self.add_quad(ring0[k], ring0[nk], ring1[nk], ring1[k], mul3(col, 0.95 + 0.08 * math.sin(k)))
        for k in range(1, segs - 1):
            self.add_tri(ring0[0], ring0[k + 1], ring0[k], mul3(col, 0.92))
            self.add_tri(ring1[0], ring1[k], ring1[k + 1], mul3(col, 1.04))


def add_window(matte, metal, glow, center, normal, w, h, c_oak, c_wheel, c_iron, c_glow):
    nx, ny, nz = normal
    cx, cy, cz = center
    # Local basis: right (rx,0,rz), up (0,1,0), out (nx,0,nz)
    rx, rz = nz, -nx
    ry_ang = math.atan2(nx, nz)
    def pt(u, v, d):
        return (cx + rx * u + nx * d, cy + v, cz + rz * u + nz * d)
    # Recessed glowing amber pane
    glow.add_box(pt(0, 0, 0.014), (w, h, 0.018), c_glow, ry=ry_ang, shade_var=0.0)
    # Oak perimeter frame + cross mullions strictly proud of pane
    matte.add_box(pt(0, h * 0.5 + 0.025, 0.032), (w + 0.12, 0.055, 0.055), c_oak, ry=ry_ang)
    matte.add_box(pt(0, -h * 0.5 - 0.028, 0.042), (w + 0.16, 0.062, 0.075), c_oak, ry=ry_ang)
    for sx in (-1.0, 1.0):
        matte.add_box(pt(sx * (w * 0.5 + 0.025), 0, 0.032), (0.052, h + 0.02, 0.052), c_oak, ry=ry_ang)
    matte.add_box(pt(0, 0, 0.028), (0.032, h, 0.024), c_oak, ry=ry_ang)
    matte.add_box(pt(0, 0, 0.028), (w, 0.032, 0.024), c_oak, ry=ry_ang)
    # Open wooden shutters flanking window
    for sx in (-1.0, 1.0):
        sh_ang = ry_ang - sx * math.radians(18.0)
        matte.add_box(pt(sx * (w * 0.5 + 0.13), 0, 0.042), (0.17, h, 0.028), c_wheel, ry=sh_ang)
        metal.add_box(pt(sx * (w * 0.5 + 0.08), h * 0.28, 0.058), (0.09, 0.024, 0.012), c_iron, ry=sh_ang)
        metal.add_box(pt(sx * (w * 0.5 + 0.08), -h * 0.28, 0.058), (0.09, 0.024, 0.012), c_iron, ry=sh_ang)


def build_watermill():
    rng = random.Random(202)
    # Palette matching original terrain_watermill aesthetic
    c_mstone = hex_lin(0x626A5B)
    c_stone = hex_lin(0x7A756B)
    c_quoin = hex_lin(0x8E887C)
    c_plaster = hex_lin(0xD2C0A3)
    c_oak = hex_lin(0x4A3624)
    c_wheel = hex_lin(0x634830)
    c_shing_a = hex_lin(0x5A4A3C)
    c_shing_b = hex_lin(0x493C30)
    c_ridge = hex_lin(0x3F3328)
    c_iron = hex_lin(0x2B2D31)
    c_glow = hex_lin(0xFFAA38)
    c_mstone_carved = hex_lin(0xA29C90)
    c_burlap = hex_lin(0xB59E76)
    c_burlap_d = hex_lin(0x9A835E)
    c_moss = hex_lin(0x4B6135)
    c_soot = hex_lin(0x1E1D1C)

    st_matte = MeshBucket("VCol_matte", metallic=0.0, roughness=0.86)
    st_metal = MeshBucket("VCol_metal", metallic=0.80, roughness=0.38)
    st_glow = MeshBucket("VCol_emissive", metallic=0.0, roughness=0.30)

    cx, cz = -0.38, 0.06
    hx, hz = 1.02, 0.94
    y_bot = -0.85
    y_plinth = 0.28
    y_stone = 1.32
    y_eave = 2.18
    y_peak = 3.22

    # 1. Deep Mossy Riverbed Cut-Stone Foundation Plinth (y = -0.85 .. +0.28)
    st_matte.add_box((cx, 0.5 * (y_bot + y_plinth), cz), (hx * 2.0 + 0.22, y_plinth - y_bot, hz * 2.0 + 0.22), c_mstone)
    for sz in (-1.0, 1.0):
        for i in range(6):
            fx = cx - hx + (2.0 * hx) * (i / 5.0)
            st_matte.add_box((fx, 0.14, cz + sz * (hz + 0.12)), (rng.uniform(0.28, 0.37), rng.uniform(0.22, 0.29), 0.12), c_mstone if i % 2 == 0 else c_stone)
    # Damp waterline moss cushions hugging river-side and dry corner stone base
    for mx, mz, mw in [(cx + hx + 0.12, cz + 0.84, 0.34), (cx + hx + 0.13, cz - 0.80, 0.34), (cx - hx - 0.12, cz + 0.62, 0.28)]:
        st_matte.add_box((mx, 0.08, mz), (mw, 0.12, mw * 0.72), c_moss, ry=rng.uniform(0, 1.5))

    # 2. Lower Cut-Stone Mill Walls + Corner Quoins + Rustic Masonry Relief
    st_matte.add_box((cx, 0.5 * (y_plinth + y_stone), cz), (hx * 2.0, y_stone - y_plinth, hz * 2.0), c_stone)
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            for ci in range(5):
                qy = y_plinth + 0.10 + ci * 0.205
                lx_q = 0.25 if ci % 2 == 0 else 0.14
                lz_q = 0.14 if ci % 2 == 0 else 0.25
                st_matte.add_box((cx + sx * (hx - lx_q * 0.5 + 0.025), qy, cz + sz * (hz - lz_q * 0.5 + 0.025)), (lx_q, 0.165, lz_q), c_quoin)
    for i in range(9):
        ry = rng.uniform(y_plinth + 0.12, y_stone - 0.12)
        st_matte.add_box((cx + rng.uniform(-0.75, 0.75), ry, cz - hz - 0.018), (rng.uniform(0.22, 0.36), rng.uniform(0.11, 0.17), 0.036), c_quoin)
        st_matte.add_box((cx - hx - 0.018, ry, cz + rng.uniform(-0.68, 0.68)), (0.036, rng.uniform(0.11, 0.17), rng.uniform(0.22, 0.34)), c_quoin)
        st_matte.add_box((cx + hx + 0.018, ry, cz + rng.uniform(-0.68, 0.68)), (0.036, rng.uniform(0.11, 0.17), rng.uniform(0.22, 0.34)), c_mstone)

    # 3. Upper Half-Timbered Story & Gables (plaster recessed inside heavy oak beams)
    uhx, uhz = hx + 0.055, hz + 0.055
    st_matte.add_gable_prism(cx - uhx, cx + uhx, cz - uhz, cz + uhz, y_stone, y_eave, y_peak, c_plaster)
    for sz in (-1.0, 1.0):
        wz = cz + sz * (uhz + 0.022)
        st_matte.add_box((cx, y_stone + 0.025, wz), (uhx * 2.0 + 0.14, 0.11, 0.11), c_oak)
        st_matte.add_box((cx, y_eave - 0.095, cz + sz * (uhz + 0.012)), (uhx * 2.0 + 0.08, 0.085, 0.085), c_oak)
        for ci in range(4):
            bx = cx - uhx + 0.24 + (uhx * 2.0 - 0.48) * (ci / 3.0)
            st_matte.add_box((bx, y_stone - 0.07, cz + sz * (hz + 0.035)), (0.085, 0.12, 0.12), c_oak)
        for sxp in (cx - uhx, cx - uhx * 0.45, cx + uhx * 0.45, cx + uhx):
            st_matte.add_box((sxp, 0.5 * (y_stone + y_eave - 0.07), wz), (0.088, y_eave - 0.07 - y_stone, 0.068), c_oak)
        st_matte.add_beam((cx - uhx + 0.03, y_stone + 0.05, wz), (cx - uhx * 0.45, y_eave - 0.12, wz), 0.062, 0.066, c_oak)
        st_matte.add_beam((cx + uhx - 0.03, y_stone + 0.05, wz), (cx + uhx * 0.45, y_eave - 0.12, wz), 0.062, 0.066, c_oak)
    for sx in (-1.0, 1.0):
        wx = cx + sx * (uhx + 0.022)
        st_matte.add_box((wx, y_stone + 0.025, cz), (0.11, 0.11, uhz * 2.0 + 0.14), c_oak)
        st_matte.add_box((wx, y_eave - 0.075, cz), (0.088, 0.085, uhz * 2.0 + 0.06), c_oak)
        for zp in (cz - uhz, cz - uhz * 0.45, cz + uhz * 0.45, cz + uhz):
            st_matte.add_box((wx, 0.5 * (y_stone + y_eave - 0.07), zp), (0.068, y_eave - 0.07 - y_stone, 0.088), c_oak)
        y_col = y_eave + (y_peak - y_eave) * 0.46
        hc_z = uhz * 0.48 - 0.04
        st_matte.add_box((wx, y_col, cz), (0.068, 0.078, hc_z * 2.0), c_oak)
        st_matte.add_beam((wx, y_eave - 0.06, cz), (wx, y_peak - 0.08, cz), 0.066, 0.076, c_oak)
        for sz in (-1.0, 1.0):
            st_matte.add_beam((wx, y_eave - 0.07, cz + sz * (uhz - 0.05)), (wx, y_peak - 0.08, cz), 0.062, 0.072, c_oak)
            st_matte.add_beam((wx, y_eave - 0.04, cz), (wx, y_col - 0.02, cz + sz * (hc_z * 0.85)), 0.056, 0.062, c_oak)

    # 4. Pitched Weathered Wooden Shingle Roof + Cut-Stone Chimney (-X, -Z)
    ov_x, ov_z = 0.24, 0.22
    slope_dy = y_peak - y_eave
    slope_dz = uhz
    slope_len = math.hypot(slope_dz, slope_dy) + ov_z
    slope_ang = math.atan2(slope_dy, slope_dz)
    roof_w = (uhx + ov_x) * 2.0
    for sz in (-1.0, 1.0):
        rx_rot = sz * slope_ang
        # Roof sheathing slab
        nrm_y = math.cos(slope_ang)
        nrm_z = sz * math.sin(slope_ang)
        mid_d = 0.5 * slope_len
        dir_z = sz * math.cos(slope_ang)
        dir_y = -math.sin(slope_ang)
        mc_y = y_peak + dir_y * mid_d
        mc_z = cz + dir_z * mid_d
        st_matte.add_box((cx, mc_y - nrm_y * 0.015, mc_z - nrm_z * 0.015), (roof_w, 0.065, slope_len + 0.05), c_oak, rx=rx_rot)
        # 9 overlapping shingle courses strictly proud above sheathing
        courses, cols_n = 9, 11
        sh_w = (roof_w - 0.06) / cols_n
        sh_l = (slope_len / courses) * 1.14
        for row in range(courses):
            d_pos = (row + 0.52) * (slope_len / courses)
            lift = 0.036 + 0.004 * (courses - row)
            for ci in range(cols_n):
                sx_c = (cx - roof_w * 0.5 + 0.03) + (ci + 0.5) * sh_w
                py = y_peak + dir_y * d_pos + nrm_y * lift
                pz = cz + dir_z * d_pos + nrm_z * lift
                scol = c_shing_a if (ci + row) % 2 == 0 else c_shing_b
                st_matte.add_box((sx_c, py, pz), (sh_w * 0.94, 0.026, sh_l), mul3(scol, rng.uniform(0.94, 1.06)), rx=rx_rot, shade_var=0.04)
    st_matte.add_box((cx, y_peak + 0.075, cz), (roof_w + 0.06, 0.11, 0.16), c_ridge)

    # Stone chimney on (-X, -Z) extending solidly into ground
    ch_x, ch_z = cx - hx - 0.16, cz - 0.24
    st_matte.add_box((ch_x, 0.5 * (-0.35 + 1.65), ch_z), (0.44, 2.00, 0.52), c_stone)
    st_matte.add_box((ch_x, 0.5 * (1.65 + 3.44), ch_z), (0.34, 1.79, 0.40), c_stone)
    st_matte.add_box((ch_x, 3.44, ch_z), (0.44, 0.10, 0.50), c_quoin)
    st_matte.add_box((ch_x, 3.495, ch_z), (0.24, 0.025, 0.28), c_soot)

    # 5. Front (+Z) Arched Wooden Mill Door + Shingled Loading Porch Canopy
    door_x, door_z = cx - 0.32, cz + hz
    door_w, door_r, door_sp = 0.82, 0.41, 0.94
    st_matte.add_box((door_x, 0.01, door_z + 0.18), (door_w + 0.32, 0.24, 0.42), c_quoin)
    for sx in (-1.0, 1.0):
        st_matte.add_box((door_x + sx * (door_r + 0.07), 0.5 * (0.12 + door_sp), door_z + 0.04), (0.14, door_sp - 0.12, 0.11), c_quoin)
    for vi in range(7):
        a = math.pi * (vi + 0.5) / 7.0
        vx = door_x + math.cos(a) * (door_r + 0.068)
        vy = door_sp + math.sin(a) * (door_r + 0.068)
        st_matte.add_box((vx, vy, door_z + 0.042), (0.135, 0.145, 0.115), c_quoin, rz=a - math.pi * 0.5)
    for pi in range(5):
        dpw = door_w / 5.0
        px = door_x - door_r + (pi + 0.5) * dpw
        top_y = door_sp + math.sqrt(max(0.0, door_r * door_r - (px - door_x) ** 2))
        ph = top_y - 0.12
        st_matte.add_box((px, 0.12 + ph * 0.5, door_z + 0.018), (dpw * 0.93, ph, 0.045), c_wheel)
    for hy_i in (0.36, 0.86):
        st_metal.add_box((door_x - 0.14, hy_i, door_z + 0.050), (0.54, 0.048, 0.020), c_iron)
    st_metal.add_box((door_x + 0.25, 0.68, door_z + 0.054), (0.055, 0.085, 0.024), c_iron)

    # Rustic timber porch canopy over front door (+Z)
    pz_out = door_z + 0.62
    for sx in (-1.0, 1.0):
        px = door_x + sx * 0.58
        st_matte.add_box((px, 0.72, pz_out), (0.095, 1.44, 0.095), c_oak)
        st_matte.add_box((px, -0.02, pz_out), (0.18, 0.36, 0.18), c_mstone)
        st_matte.add_beam((px, 1.18, pz_out), (px, 1.42, door_z), 0.065, 0.068, c_oak)
    st_matte.add_box((door_x, 1.42, pz_out), (1.32, 0.095, 0.095), c_oak)
    can_ang = math.atan2(1.72 - 1.44, pz_out + 0.12 - (door_z + 0.02))
    st_matte.add_box((door_x, 1.56, 0.5 * (door_z + 0.02 + pz_out + 0.12)), (1.40, 0.052, 0.80), c_oak, rx=can_ang)
    for ci in range(6):
        tx = door_x - 0.58 + ci * 0.232
        for cr in range(3):
            fd = 0.18 + cr * 0.31
            py = 1.72 + (1.44 - 1.72) * fd + 0.038 + 0.004 * (2 - cr)
            pz = (door_z + 0.02) + (pz_out + 0.12 - (door_z + 0.02)) * fd
            st_matte.add_box((tx, py, pz), (0.215, 0.026, 0.28), c_shing_a if (ci + cr) % 2 == 0 else c_shing_b, rx=can_ang)

    # 6. Four Warm Glowing Mullioned Windows
    add_window(st_matte, st_metal, st_glow, (cx + 0.48, 0.94, cz + hz), (0, 0, 1), 0.40, 0.40, c_oak, c_wheel, c_iron, c_glow)
    add_window(st_matte, st_metal, st_glow, (cx + 0.16, 1.74, cz + uhz), (0, 0, 1), 0.42, 0.40, c_oak, c_wheel, c_iron, c_glow)
    add_window(st_matte, st_metal, st_glow, (cx - uhx, 1.74, cz + 0.12), (-1, 0, 0), 0.42, 0.42, c_oak, c_wheel, c_iron, c_glow)
    add_window(st_matte, st_metal, st_glow, (cx + 0.20, 0.88, cz - hz), (0, 0, -1), 0.42, 0.44, c_oak, c_wheel, c_iron, c_glow)

    # 7. Leaning Carved Circular Millstone + 3 Plump Cinched Burlap Grain Sacks
    ms_c = (cx + 0.72, 0.34, cz + hz + 0.22)
    ms_p0 = (ms_c[0] - 0.015, ms_c[1] + 0.015, ms_c[2] - 0.058)
    ms_p1 = (ms_c[0] + 0.015, ms_c[1] - 0.015, ms_c[2] + 0.058)
    st_matte.add_cylinder(ms_p0, ms_p1, 0.32, 0.32, 18, c_mstone_carved)
    st_matte.add_cylinder(ms_p1, (ms_p1[0] + 0.004, ms_p1[1] - 0.004, ms_p1[2] + 0.016), 0.07, 0.07, 10, c_soot)

    for spos, sr, sh, srot, col_b in [
        ((cx - hx - 0.02, 0.01, cz + hz + 0.34), 0.20, 0.42, 0.2, c_burlap),
        ((cx - hx + 0.26, 0.01, cz + hz + 0.48), 0.18, 0.36, -0.3, c_burlap_d),
        ((cx + 0.12, 0.01, cz + hz + 0.42), 0.17, 0.35, 0.4, c_burlap),
    ]:
        prof = [(0.0, sr * 0.74), (sh * 0.22, sr * 1.05), (sh * 0.50, sr * 0.94), (sh * 0.76, sr * 0.52), (sh * 0.86, sr * 0.34), (sh, sr * 0.48)]
        segs = 10
        rings = []
        for py, pr in prof:
            ring = []
            for k in range(segs):
                a = 2.0 * math.pi * k / segs
                wob = 1.0 + 0.07 * math.cos(a * 3.0 + py * 8.0)
                pt = rot_xyz((math.cos(a) * pr * 1.08 * wob, py, math.sin(a) * pr * 0.88 * wob), ry=srot)
                ring.append((spos[0] + pt[0], spos[1] + pt[1], spos[2] + pt[2]))
            rings.append(ring)
        for ri in range(len(rings) - 1):
            ra, rb = rings[ri], rings[ri + 1]
            for k in range(segs):
                nk = (k + 1) % segs
                st_matte.add_quad(ra[k], ra[nk], rb[nk], rb[k], mul3(col_b, 0.94 + 0.08 * (ri / len(rings))))
        for k in range(1, segs - 1):
            st_matte.add_tri(rings[-1][0], rings[-1][k], rings[-1][k + 1], mul3(col_b, 1.05))
        st_matte.add_cylinder((spos[0], spos[1] + sh * 0.81, spos[2]), (spos[0], spos[1] + sh * 0.87, spos[2]), sr * 0.40, sr * 0.40, 10, c_oak)

    # 8. River-Side (+X) Wall Axle Collar + Deep Outboard Mossy Stone Bearing Pier!
    wx, wy, wz = WHEEL_PIVOT
    st_matte.add_cylinder((cx + hx - 0.02, wy, wz), (cx + hx + 0.13, wy, wz), 0.22, 0.19, 12, c_quoin)
    pier_x = wx + 0.46  # +1.54
    st_matte.add_box((pier_x, 0.5 * (y_bot + 0.86), wz), (0.36, 0.86 - y_bot, 0.58), c_mstone)
    st_matte.add_box((pier_x, 0.90, wz), (0.40, 0.10, 0.62), c_quoin)
    # Dark-oak pillow block & forged-iron arch strap embracing axle end (matte forged iron, no sky-blue flat mirror!)
    st_matte.add_box((pier_x, wy - 0.09, wz), (0.24, 0.14, 0.34), c_oak)
    st_matte.add_box((pier_x, wy + 0.085, wz), (0.25, 0.065, 0.28), c_iron)
    for sz in (-0.11, 0.11):
        st_matte.add_box((pier_x, wy + 0.01, wz + sz), (0.24, 0.14, 0.045), c_iron)

    # =======================================================================
    # NODE 1: SEPARATE ROTATING 3D WATERWHEEL ROTOR (PIVOT AT LOCAL 0, 0, 0)
    # =======================================================================
    wh_matte = MeshBucket("VCol_matte", metallic=0.0, roughness=0.82)
    wh_metal = MeshBucket("VCol_metal", metallic=0.80, roughness=0.38)
    r_in, r_out, half_w = 0.76, 0.92, 0.21

    # Heavy oak axle shaft & wrought-iron hub bearing bands
    wh_matte.add_cylinder((-0.46, 0.0, 0.0), (0.52, 0.0, 0.0), 0.118, 0.114, 10, c_oak)
    wh_metal.add_cylinder((-0.28, 0.0, 0.0), (0.28, 0.0, 0.0), 0.148, 0.148, 12, c_iron)

    # Twin 16-segment wooden rims, hub flanges, 8 radial spokes per rim + iron splice plates
    rim_segs = 16
    for sx_rim in (-1.0, 1.0):
        rx_c = sx_rim * half_w
        rt = 0.072
        in_l, in_r, out_l, out_r = [], [], [], []
        for k in range(rim_segs):
            a = 2.0 * math.pi * k / rim_segs
            ca, sa = math.cos(a), math.sin(a)
            in_l.append((rx_c - rt * 0.5, sa * r_in, ca * r_in))
            in_r.append((rx_c + rt * 0.5, sa * r_in, ca * r_in))
            out_l.append((rx_c - rt * 0.5, sa * r_out, ca * r_out))
            out_r.append((rx_c + rt * 0.5, sa * r_out, ca * r_out))
        for k in range(rim_segs):
            nk = (k + 1) % rim_segs
            wh_matte.add_quad(out_l[k], out_r[k], out_r[nk], out_l[nk], mul3(c_wheel, 1.04))  # outer tread
            wh_matte.add_quad(in_r[k], in_l[k], in_l[nk], in_r[nk], mul3(c_wheel, 0.90))      # inner ring
            wh_matte.add_quad(in_l[k], out_l[k], out_l[nk], in_l[nk], mul3(c_wheel, 0.96))    # -X face
            wh_matte.add_quad(out_r[k], in_r[k], in_r[nk], out_r[nk], mul3(c_wheel, 1.00))    # +X face
        wh_matte.add_cylinder((rx_c - 0.05, 0.0, 0.0), (rx_c + 0.05, 0.0, 0.0), 0.235, 0.235, 12, c_oak)
        for sp in range(8):
            ang = 2.0 * math.pi * sp / 8.0 + math.pi / 8.0
            ca, sa = math.cos(ang), math.sin(ang)
            wh_matte.add_beam((rx_c, sa * 0.14, ca * 0.14), (rx_c, sa * (r_in + 0.05), ca * (r_in + 0.05)), 0.066, 0.056, c_oak)
            wh_metal.add_box((rx_c + sx_rim * (rt * 0.55), sa * 0.84, ca * 0.84), (0.018, 0.13, 0.082), c_iron, rx=-ang)

    # 16 Angled Wooden Water Paddles extending out to r = 1.00m so bottom paddles visibly slice the river!
    for pi in range(16):
        ang = 2.0 * math.pi * pi / 16.0
        ca, sa = math.cos(ang), math.sin(ang)
        r_mid = 0.885
        wh_matte.add_box((0.0, sa * r_mid, ca * r_mid), (half_w * 2.0 + 0.05, 0.036, 0.23), c_wheel, rx=-ang + math.radians(22.0))
        wh_matte.add_box((0.0, sa * (r_in + 0.015), ca * (r_in + 0.015)), (half_w * 1.92, 0.11, 0.028), c_oak, rx=-ang)

    return [st_matte, st_metal, st_glow], [wh_matte, wh_metal]


def export_multi_node_glb(static_buckets, rotor_buckets, out_path):
    bin_chunks = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    mat_index = {}

    def get_mat_idx(b):
        if b.mat_name in mat_index:
            return mat_index[b.mat_name]
        idx = len(materials)
        md = {
            "name": b.mat_name,
            "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0], "metallicFactor": b.metallic, "roughnessFactor": b.roughness},
            "doubleSided": False,
        }
        if "emissive" in b.mat_name.lower():
            md["emissiveFactor"] = [1.0, 0.60, 0.16]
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

    def pack_buckets(buckets):
        prims = []
        pts_all = []
        for b in buckets:
            if not b.indices:
                continue
            pos = np.array(b.positions, dtype=np.float32)
            pts_all.append(pos)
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
            prims.append({"attributes": {"POSITION": ap, "NORMAL": an, "COLOR_0": ac}, "indices": ai, "material": get_mat_idx(b)})
        return prims, np.concatenate(pts_all, axis=0)

    p_stat, pts_stat = pack_buckets(static_buckets)
    p_rot, pts_rot = pack_buckets(rotor_buckets)
    while len(bin_chunks) % 4 != 0:
        bin_chunks.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "Montaillou Riverside Watermill Builder"},
        "scene": 0,
        "scenes": [{"nodes": [0, 1]}],
        "nodes": [
            {"name": "Millhouse_Static", "mesh": 0},
            {"name": "Waterwheel_Rotor", "mesh": 1, "translation": list(WHEEL_PIVOT)},
        ],
        "meshes": [
            {"name": "Millhouse_Static", "primitives": p_stat},
            {"name": "Waterwheel_Rotor", "primitives": p_rot},
        ],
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

    all_pts = np.concatenate([pts_stat, pts_rot + np.array(WHEEL_PIVOT, dtype=np.float32)], axis=0)
    tris = sum(len(b.indices) // 3 for b in static_buckets + rotor_buckets)
    return tris, tot, all_pts.min(0), all_pts.max(0), pts_rot.min(0), pts_rot.max(0)


if __name__ == "__main__":
    sb, rb = build_watermill()
    tris, nbytes, mn, mx, rmn, rmx = export_multi_node_glb(sb, rb, OUT_GLB)
    print(f"BUILT {OUT_GLB} | {tris} tris | {nbytes / 1024:.1f} KB")
    print(f"TOTAL BOUNDS: x=[{mn[0]:.3f}, {mx[0]:.3f}] y=[{mn[1]:.3f}, {mx[1]:.3f}] z=[{mn[2]:.3f}, {mx[2]:.3f}]")
    print(f"ROTOR LOCAL:  x=[{rmn[0]:.3f}, {rmx[0]:.3f}] y=[{rmn[1]:.3f}, {rmx[1]:.3f}] z=[{rmn[2]:.3f}, {rmx[2]:.3f}] @ pivot={WHEEL_PIVOT}")
