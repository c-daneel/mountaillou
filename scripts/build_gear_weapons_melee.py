r"""
MONTAILLOU: THE SEVEN HEARTHS — Melee Weapons & Dirks Sculptor (Blender 5.2.1 -> glTF 2.0)

Sculpts and exports all 6 studio-grade medieval dark-fantasy melee weapons & dirks as
Draco-compressed, vertex-colored glTF 2.0 (.glb) assets into D:\Montaillou\models\gear\,
plus renders a 3x2 studio showcase QA contact sheet (960x640, 320x320 per tile).

Canonical Coordinate System (Blender Z-up -> glTF Y-up via export_yup=True):
  - Origin (0, 0, 0): Exact center of hero's gripping palm on the handle.
  - +Z: Blade/weapon length axis (tip UP toward +Z, pommel DOWN toward -Z).
  - ±X: Broad blade flat faces.
  - ±Y: Cutting edges (-Y forward leading edge in Three.js, +Y back edge) and crossguard span.

Exported GLBs:
  1. gear_wpn_foix_broadsword.glb     — Foix Border Broadsword
  2. gear_wpn_tempered_halberd.glb    — Guilhem's Tempered Longsword
  3. gear_wpn_silver_blade.glb        — Roman Silver-Vein Blade
  4. gear_wpn_cathar_greatsword.glb   — Sword of the Seventh Hearth
  5. gear_wpn_twin_dirks.glb          — Valfoix Twin Dirks
  6. gear_wpn_nightshade_stiletto.glb — Bailiff's Shadow-Dirks
"""

import math
import os
import shutil
import sys
import tempfile

import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from char_rig_core import _write_png_u8

OUT_DIR = r"D:\Montaillou\models\gear"
QA_SHEET_PATH = (
    r"C:\Users\sicky\.gemini\antigravity\brain"
    r"\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\gear_qa\qa_weapons_melee.png"
)


# =============================================================================
# Color & Shading Utilities (sRGB -> Linear for Blender BYTE_COLOR Col)
# =============================================================================

def hex_rgb(h: str):
    """Convert '#RRGGBB' hex string to sRGB float tuple (0..1)."""
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def lerp_rgb(c0, c1, t: float):
    t = max(0.0, min(1.0, float(t)))
    return (
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
    )


def scale_rgb(c, s: float):
    return (
        max(0.0, min(1.0, c[0] * s)),
        max(0.0, min(1.0, c[1] * s)),
        max(0.0, min(1.0, c[2] * s)),
    )


def srgb_to_linear_np(arr: np.ndarray) -> np.ndarray:
    a = np.clip(arr, 0.0, 1.0)
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if abs(edge1 - edge0) < 1e-9:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


# =============================================================================
# Core BMesh Sculpting Primitives (Watertight, Beveled, Clean Topology)
# =============================================================================

def _finalize_bm_to_obj(name: str, bm: bmesh.types.BMesh, color_fn, sharp_deg: float = 38.0):
    """
    Recalculates normals, splits crisp crease edges above sharp_deg for clean glTF
    faceted speculars, writes BYTE_COLOR CORNER 'Col' using color_fn(co, normal),
    and returns a linked Blender mesh Object.
    """
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))

    if sharp_deg < 179.0:
        rad = math.radians(sharp_deg)
        sharp_edges = [
            e for e in bm.edges
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > rad
        ]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)

    for f in bm.faces:
        f.smooth = True

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    # Paint per-loop sRGB -> Linear into BYTE_COLOR CORNER "Col"
    col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    n_verts = len(mesh.vertices)
    n_loops = len(mesh.loops)

    v_cols_srgb = np.empty((n_verts, 3), dtype=np.float32)
    for i, v in enumerate(mesh.vertices):
        r, g, b = color_fn(v.co, v.normal)
        v_cols_srgb[i, 0] = r
        v_cols_srgb[i, 1] = g
        v_cols_srgb[i, 2] = b

    v_cols_lin = srgb_to_linear_np(v_cols_srgb)
    lvi = np.empty(n_loops, dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", lvi)

    rgba = np.empty((n_loops, 4), dtype=np.float32)
    rgba[:, :3] = v_cols_lin[lvi]
    rgba[:, 3] = 1.0
    col_attr.data.foreach_set("color", rgba.ravel())

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make_loft_bm(rings, cap_bottom=True, cap_top=True, tip_bottom=None, tip_top=None):
    """
    Loft a sequence of closed rings (each a list of Vector of identical length N)
    into a clean watertight BMesh. Optional tip_bottom / tip_top points create
    razor-clean pointed caps (ideal for blade tips, crystal points, finials).
    """
    bm = bmesh.new()
    bm_rings = []
    for ring in rings:
        bm_rings.append([bm.verts.new(p) for p in ring])

    n = len(bm_rings[0])
    for r0, r1 in zip(bm_rings[:-1], bm_rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            try:
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            except ValueError:
                pass

    if tip_bottom is not None:
        vb = bm.verts.new(Vector(tip_bottom))
        r0 = bm_rings[0]
        for i in range(n):
            j = (i + 1) % n
            try:
                bm.faces.new((vb, r0[j], r0[i]))
            except ValueError:
                pass
    elif cap_bottom and n >= 3:
        center = sum((v.co for v in bm_rings[0]), Vector((0, 0, 0))) / n
        vc = bm.verts.new(center)
        r0 = bm_rings[0]
        for i in range(n):
            j = (i + 1) % n
            try:
                bm.faces.new((vc, r0[j], r0[i]))
            except ValueError:
                pass

    if tip_top is not None:
        vt = bm.verts.new(Vector(tip_top))
        r1 = bm_rings[-1]
        for i in range(n):
            j = (i + 1) % n
            try:
                bm.faces.new((r1[i], r1[j], vt))
            except ValueError:
                pass
    elif cap_top and n >= 3:
        center = sum((v.co for v in bm_rings[-1]), Vector((0, 0, 0))) / n
        vc = bm.verts.new(center)
        r1 = bm_rings[-1]
        for i in range(n):
            j = (i + 1) % n
            try:
                bm.faces.new((r1[i], r1[j], vc))
            except ValueError:
                pass

    return bm


def make_lathe_bm(profile_z_rx_ry, segs: int = 16, phase: float = 0.0,
                  tip_bottom=None, tip_top=None, cap_bottom=True, cap_top=True,
                  center_xy=(0.0, 0.0)):
    """
    Build a sculpted lathe along Z from [(z, rx, ry), ...].
    Supports elliptical/octagonal/fluted medieval grips, ferrules, pommels.
    """
    cx, cy = center_xy
    rings = []
    for z, rx, ry in profile_z_rx_ry:
        ring = []
        for i in range(segs):
            a = phase + 2.0 * math.pi * i / segs
            ring.append(Vector((cx + rx * math.cos(a), cy + ry * math.sin(a), z)))
        rings.append(ring)
    return make_loft_bm(
        rings,
        cap_bottom=cap_bottom,
        cap_top=cap_top,
        tip_bottom=tip_bottom,
        tip_top=tip_top,
    )


def _parallel_transport_frames(pts, init_up=Vector((1.0, 0.0, 0.0))):
    """Compute twist-free Bishop frames (tangent, normal, binormal) along a 3D polyline."""
    m = len(pts)
    tangents = []
    for i in range(m):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == m - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-8:
            t = Vector((0.0, 1.0, 0.0))
        else:
            t = t.normalized()
        tangents.append(t)

    # Initial normal perpendicular to tangents[0]
    ref = init_up.normalized()
    if abs(tangents[0].dot(ref)) > 0.92:
        ref = Vector((0.0, 0.0, 1.0)) if abs(tangents[0].z) < 0.9 else Vector((0.0, 1.0, 0.0))
    n0 = (ref - tangents[0] * tangents[0].dot(ref)).normalized()
    b0 = tangents[0].cross(n0).normalized()

    normals = [n0]
    binormals = [b0]
    for i in range(1, m):
        t_prev = tangents[i - 1]
        t_cur = tangents[i]
        axis = t_prev.cross(t_cur)
        if axis.length < 1e-7:
            ni = normals[-1].copy()
        else:
            angle = math.acos(max(-1.0, min(1.0, t_prev.dot(t_cur))))
            rot = Matrix.Rotation(angle, 3, axis.normalized())
            ni = (rot @ normals[-1]).normalized()
        # Re-orthogonalize
        ni = (ni - t_cur * t_cur.dot(ni)).normalized()
        bi = t_cur.cross(ni).normalized()
        normals.append(ni)
        binormals.append(bi)
    return tangents, normals, binormals


def _section_2d(shape: str, n: int):
    """Return unit 2D cross-section points (u, v) for swept tubes."""
    if shape == "diamond":
        # 8-point chamfered diamond (crisp medieval quillon profile!)
        return [
            (1.00, 0.00), (0.62, 0.44), (0.00, 1.00), (-0.62, 0.44),
            (-1.00, 0.00), (-0.62, -0.44), (0.00, -1.00), (0.62, -0.44),
        ]
    elif shape == "oct":
        return [
            (math.cos(math.pi / 8 + 2.0 * math.pi * i / 8),
             math.sin(math.pi / 8 + 2.0 * math.pi * i / 8))
            for i in range(8)
        ]
    elif shape == "hex":
        return [
            (math.cos(2.0 * math.pi * i / 6), math.sin(2.0 * math.pi * i / 6))
            for i in range(6)
        ]
    elif shape == "leaf":
        # Lenticular beveled leaf/flame blade section
        return [
            (1.00, 0.00), (0.55, 0.55), (0.00, 1.00), (-0.55, 0.55),
            (-1.00, 0.00), (-0.55, -0.55), (0.00, -1.00), (0.55, -0.55),
        ]
    else:
        return [
            (math.cos(2.0 * math.pi * i / n), math.sin(2.0 * math.pi * i / n))
            for i in range(n)
        ]


def make_swept_tube_bm(pts, radii_uv, shape="diamond", segs=8,
                       init_up=Vector((1.0, 0.0, 0.0)),
                       tip_start=None, tip_end=None,
                       cap_start=True, cap_end=True):
    """
    Sweep a beveled 2D cross-section along a 3D spine curve using Bishop frames.
    u aligns with normal (init_up ~ +X), v aligns with binormal (~ Z/Y perpendicular).
    """
    sec = _section_2d(shape, segs)
    _, normals, binormals = _parallel_transport_frames(pts, init_up=init_up)
    rings = []
    for p, (ru, rv), nrm, brm in zip(pts, radii_uv, normals, binormals):
        ring = [p + nrm * (u * ru) + brm * (v * rv) for (u, v) in sec]
        rings.append(ring)
    return make_loft_bm(
        rings,
        cap_bottom=cap_start,
        cap_top=cap_end,
        tip_bottom=tip_start,
        tip_top=tip_end,
    )


def make_beveled_relief_yz(poly_yz, half_x_edge: float, half_x_center: float,
                           x_offset: float = 0.0, center_yz=None):
    """
    Build a crisp 3D beveled relief/emblem/wing/eagle-crest from a 2D polygon in the Y-Z plane.
    Creates front (+X) and back (-X) chamfered beveled faces sloping smoothly to a sculpted
    central ridge (half_x_center) with an edge rim thickness (half_x_edge).
    NEVER a flat cardboard slab!
    """
    pts = [(float(y), float(z)) for (y, z) in poly_yz]
    n = len(pts)
    if center_yz is None:
        cy = sum(p[0] for p in pts) / n
        cz = sum(p[1] for p in pts) / n
    else:
        cy, cz = center_yz

    bm = bmesh.new()
    # Outer perimeter rings at +half_x_edge and -half_x_edge
    v_fp = [bm.verts.new(Vector((x_offset + half_x_edge, y, z))) for (y, z) in pts]
    v_bp = [bm.verts.new(Vector((x_offset - half_x_edge, y, z))) for (y, z) in pts]

    # Inner bevel ridge ring inset 42% toward center
    inset = 0.42
    v_fi = [
        bm.verts.new(Vector((
            x_offset + half_x_center,
            y + (cy - y) * inset,
            z + (cz - z) * inset,
        )))
        for (y, z) in pts
    ]
    v_bi = [
        bm.verts.new(Vector((
            x_offset - half_x_center,
            y + (cy - y) * inset,
            z + (cz - z) * inset,
        )))
        for (y, z) in pts
    ]

    v_fc = bm.verts.new(Vector((x_offset + half_x_center * 1.08, cy, cz)))
    v_bc = bm.verts.new(Vector((x_offset - half_x_center * 1.08, cy, cz)))

    for i in range(n):
        j = (i + 1) % n
        # Outer rim band
        if half_x_edge > 1e-5:
            bm.faces.new((v_bp[i], v_bp[j], v_fp[j], v_fp[i]))
        # +X chamfer bevel & crown fan
        bm.faces.new((v_fp[i], v_fp[j], v_fi[j], v_fi[i]))
        bm.faces.new((v_fi[i], v_fi[j], v_fc))
        # -X chamfer bevel & crown fan
        bm.faces.new((v_bp[j], v_bp[i], v_bi[i], v_bi[j]))
        bm.faces.new((v_bi[j], v_bi[i], v_bc))

    return bm


def make_beveled_bar_inlay(y0, z0, y1, z1, width, x_inner, x_outer, bevel=0.35):
    """
    Create a crisp single-sided beveled metallic/emissive bar/rune stroke on either +X or -X face.
    x_inner sits slightly embedded INSIDE the blade/fuller (zero gap), x_outer sits cleanly proud
    with chamfered sides (zero Z-fighting!).
    """
    dy = y1 - y0
    dz = z1 - z0
    length = math.hypot(dy, dz)
    if length < 1e-6:
        return bmesh.new()
    ty, tz = dy / length, dz / length
    ny, nz = -tz, ty
    hw = width * 0.5
    bw = hw * (1.0 - bevel)
    bl = min(hw * bevel, length * 0.25)

    p_base = [
        (y0 - ny * hw, z0 - nz * hw),
        (y1 - ny * hw, z1 - nz * hw),
        (y1 + ny * hw, z1 + nz * hw),
        (y0 + ny * hw, z0 + nz * hw),
    ]
    p_top = [
        (y0 + ty * bl - ny * bw, z0 + tz * bl - nz * bw),
        (y1 - ty * bl - ny * bw, z1 - tz * bl - nz * bw),
        (y1 - ty * bl + ny * bw, z1 - tz * bl + nz * bw),
        (y0 + ty * bl + ny * bw, z0 + tz * bl + nz * bw),
    ]

    bm = bmesh.new()
    vb = [bm.verts.new(Vector((x_inner, y, z))) for (y, z) in p_base]
    vt = [bm.verts.new(Vector((x_outer, y, z))) for (y, z) in p_top]

    bm.faces.new(vb[::-1])
    bm.faces.new(vt)
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((vb[i], vb[j], vt[j], vt[i]))
    return bm


def make_diamond_inlay(cy, cz, hy, hz, x_inner, x_outer, bevel=0.38):
    """Beveled diamond/lozenge relief stud or rune sigil on +X or -X surface."""
    p_base = [(cy, cz - hz), (cy + hy, cz), (cy, cz + hz), (cy - hy, cz)]
    s = 1.0 - bevel
    p_top = [(cy, cz - hz * s), (cy + hy * s, cz), (cy, cz + hz * s), (cy - hy * s, cz)]
    bm = bmesh.new()
    vb = [bm.verts.new(Vector((x_inner, y, z))) for (y, z) in p_base]
    vt = [bm.verts.new(Vector((x_outer, y, z))) for (y, z) in p_top]
    bm.faces.new(vb[::-1])
    bm.faces.new(vt)
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((vb[i], vb[j], vt[j], vt[i]))
    return bm


def make_faceted_gem_bm(center, rx, ry, rz, segs=8, table_ratio=0.45):
    """
    Sculpted faceted cut gemstone (brilliant lozenge / oval cut) centered at `center`,
    protruding cleanly on ±X (table crown along ±X) or along Z.
    Here builds a double-pyramid faceted diamond/emerald crystal with chamfered girdle!
    """
    cx, cy, cz = center
    rings = []
    # 3 girdle rings along Z: lower pavilion, wide faceted girdle, upper crown
    for z_fac, r_fac in [(-0.55, 0.65), (0.0, 1.0), (0.55, 0.65)]:
        ring = []
        for i in range(segs):
            a = math.pi / segs + 2.0 * math.pi * i / segs
            ring.append(Vector((
                cx + rx * r_fac * math.cos(a),
                cy + ry * r_fac * math.sin(a),
                cz + rz * z_fac,
            )))
        rings.append(ring)
    return make_loft_bm(
        rings,
        tip_bottom=(cx, cy, cz - rz),
        tip_top=(cx, cy, cz + rz),
    )


def make_hearth_cabochon_bm(center, rx, ry, rz):
    """
    Faceted 8-facet medieval hearth-stone lozenge gem aligned with blade flat (±X crown faces,
    diamond silhouette in Y-Z plane) so it gleams dramatically from both ±X faces!
    """
    cx, cy, cz = center
    # Diamond outer girdle in Y-Z plane (8 points: 4 main corners + 4 chamfer shoulders)
    girdle_yz = [
        (0.0, -rz),
        (0.62 * ry, -0.58 * rz),
        (ry, 0.0),
        (0.62 * ry, 0.58 * rz),
        (0.0, rz),
        (-0.62 * ry, 0.58 * rz),
        (-ry, 0.0),
        (-0.62 * ry, -0.58 * rz),
    ]
    rings = []
    # Sweep along X from -rx table -> -0.35*rx girdle -> +0.35*rx girdle -> +rx table
    for x_off, sc in [(-rx, 0.44), (-rx * 0.42, 0.88), (0.0, 1.0), (rx * 0.42, 0.88), (rx, 0.44)]:
        ring = [Vector((cx + x_off, cy + y * sc, cz + z * sc)) for (y, z) in girdle_yz]
        rings.append(ring)
    return make_loft_bm(rings, cap_bottom=True, cap_top=True)


def make_wheel_pommel_bm(center_z: float, radius_yz: float, half_x: float,
                         segs: int = 12, dish_depth: float = 0.005, boss_rad: float = 0.34):
    """
    Authentic medieval chamfered Oakeshott wheel pommel in the Y-Z plane (flat faces toward ±X),
    with beveled octagonal/dodecagonal outer rim, recessed central dish, and raised iron boss!
    """
    rings = []
    # Loft along X from -half_x (center boss) -> recessed dish -> outer bevel -> rim -> mirror!
    # Profile as (x_pos, radius_scale)
    x_rim = half_x * 0.55
    x_dish = half_x - dish_depth
    x_boss = half_x * 1.06
    profile = [
        (-x_boss, boss_rad * 0.55),
        (-x_dish, boss_rad),
        (-x_dish, 0.68),
        (-half_x, 0.84),
        (-x_rim, 1.00),
        (x_rim, 1.00),
        (half_x, 0.84),
        (x_dish, 0.68),
        (x_dish, boss_rad),
        (x_boss, boss_rad * 0.55),
    ]
    for x_val, r_sc in profile:
        r = radius_yz * r_sc
        ring = []
        for i in range(segs):
            a = math.pi / segs + 2.0 * math.pi * i / segs
            ring.append(Vector((x_val, r * math.cos(a), center_z + r * math.sin(a))))
        rings.append(ring)
    return make_loft_bm(rings, cap_bottom=True, cap_top=True)


def blade_surface_x(profile_fn, z: float, y: float) -> float:
    """
    Compute the exact +X surface coordinate of our 16-point blade cross-section at (z, y).
    Guarantees mathematically exact zero-gap, zero-Z-fighting placement for inlays & veins.
    """
    hw, ht, fw, fd, bw_r, r_boost = profile_fn(z)
    bw = hw * bw_r
    fw = min(fw, bw * 0.86)
    f_inner = fw * 0.52
    x_shoulder = ht * 0.46
    if fd > 1e-5:
        x_rim = ht
        x_mid = max(ht * 0.24, ht - fd * 0.76)
        x_ctr = max(ht * 0.20, ht - fd)
    else:
        x_rim = ht * 0.88
        x_mid = ht * (0.96 + 0.04 * (r_boost - 1.0))
        x_ctr = ht * r_boost

    ay = abs(y)
    if ay >= hw:
        return 0.0
    elif ay >= bw:
        t = (ay - bw) / max(hw - bw, 1e-6)
        return x_shoulder * (1.0 - t)
    elif ay >= fw:
        t = (ay - fw) / max(bw - fw, 1e-6)
        return x_rim + (x_shoulder - x_rim) * t
    elif ay >= f_inner:
        t = (ay - f_inner) / max(fw - f_inner, 1e-6)
        return x_mid + (x_rim - x_mid) * t
    else:
        t = ay / max(f_inner, 1e-6)
        return x_ctr + (x_mid - x_ctr) * t


def make_blade_bm(z_samples, profile_fn, tip_z: float, tip_y: float = 0.0):
    """
    Build an authentic forged medieval double-edged blade lofted along +Z!
    profile_fn(z) -> (hw, ht, fw, fd, bw_ratio, ridge_boost)
      hw: half-width along Y (cutting edges at ±hw)
      ht: max half-thickness along X (at fuller shoulders)
      fw: fuller half-width along Y
      fd: fuller concave depth along X (0 -> transitions cleanly to diamond central ridge!)
      bw_ratio: fraction of hw where outer bevel shoulder begins (e.g. 0.72)
      ridge_boost: extra center spine thickness multiplier when fd == 0 (e.g. 1.08)

    16-point cross-section per Z ring creates:
      - Razor cutting edges at (0, ±hw)
      - Crisp bevel shoulders at (±ht*0.46, ±bw)
      - Proud fuller rim shoulders at (±ht, ±fw)
      - Smooth concave U-fuller channel (or raised central diamond ridge!)
    """
    rings = []
    for z in z_samples:
        hw, ht, fw, fd, bw_r, r_boost = profile_fn(z)
        bw = hw * bw_r
        fw = min(fw, bw * 0.86)
        f_inner = fw * 0.52
        x_shoulder = ht * 0.46
        if fd > 1e-5:
            x_rim = ht
            x_mid = max(ht * 0.24, ht - fd * 0.76)
            x_ctr = max(ht * 0.20, ht - fd)
        else:
            x_rim = ht * 0.88
            x_mid = ht * (0.96 + 0.04 * (r_boost - 1.0))
            x_ctr = ht * r_boost

        # 16 vertices ordered cleanly CCW around X-Y plane
        pts = [
            Vector((0.0,        -hw,      z)),  # 0: forward cutting edge (-Y)
            Vector((x_shoulder, -bw,      z)),  # 1: +X forward bevel shoulder
            Vector((x_rim,      -fw,      z)),  # 2: +X forward fuller rim
            Vector((x_mid,      -f_inner, z)),  # 3: +X forward fuller wall
            Vector((x_ctr,       0.0,     z)),  # 4: +X fuller bed / central spine
            Vector((x_mid,       f_inner, z)),  # 5: +X rear fuller wall
            Vector((x_rim,       fw,      z)),  # 6: +X rear fuller rim
            Vector((x_shoulder,  bw,      z)),  # 7: +X rear bevel shoulder
            Vector((0.0,         hw,      z)),  # 8: rear cutting edge (+Y)
            Vector((-x_shoulder, bw,      z)),  # 9: -X rear bevel shoulder
            Vector((-x_rim,      fw,      z)),  # 10: -X rear fuller rim
            Vector((-x_mid,      f_inner, z)),  # 11: -X rear fuller wall
            Vector((-x_ctr,      0.0,     z)),  # 12: -X fuller bed / central spine
            Vector((-x_mid,     -f_inner, z)),  # 13: -X forward fuller wall
            Vector((-x_rim,     -fw,      z)),  # 14: -X forward fuller rim
            Vector((-x_shoulder,-bw,      z)),  # 15: -X forward bevel shoulder
        ]
        rings.append(pts)

    return make_loft_bm(rings, cap_bottom=True, cap_top=False, tip_top=(0.0, tip_y, tip_z))


def make_wrapped_grip_bm(z0: float, z1: float, rx_fn, ry_fn,
                         n_wraps: float = 9.0, rib_amp: float = 0.0014,
                         helical: bool = True, segs: int = 16, z_steps: int = 44):
    """
    Build a contoured leather/cord/silk-wrapped medieval grip with crisp helical
    or ribbed wrap ridges and subtle anatomical oval cross-section (wider along Y
    for natural sword edge alignment!).
    """
    rings = []
    for k in range(z_steps + 1):
        t = k / z_steps
        z = z0 + (z1 - z0) * t
        rx = rx_fn(t)
        ry = ry_fn(t)
        # Taper rib depth gently at ends so grip enters ferrules cleanly
        end_fade = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.92, t)
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            phase = (t * n_wraps * 2.0 * math.pi + (a if helical else 0.0))
            # Rounded cord/strap rib wave (sharper crease valley, fuller rounded crest)
            rib = (0.5 + 0.5 * math.cos(phase)) ** 0.72
            dr = rib_amp * end_fade * (rib * 2.0 - 1.0)
            ring.append(Vector(((rx + dr) * math.cos(a), (ry + dr) * math.sin(a), z)))
        rings.append(ring)
    return make_loft_bm(rings, cap_bottom=True, cap_top=True)


def make_wire_helix_bm(z0: float, z1: float, rx_fn, ry_fn,
                       turns: float = 5.5, wire_r: float = 0.0016,
                       proud_offset: float = 0.0008, phase0: float = 0.0,
                       steps: int = 72):
    """
    Sweep a gleaming metallic wire twist tightly hugging the grip profile!
    Inner side embeds 0.8mm into the grip, outer side stands cleanly proud -> zero Z-fighting!
    """
    pts = []
    radii = []
    for k in range(steps + 1):
        t = k / steps
        z = z0 + (z1 - z0) * t
        a = phase0 + turns * 2.0 * math.pi * t
        rx = rx_fn(t) + proud_offset
        ry = ry_fn(t) + proud_offset
        pts.append(Vector((rx * math.cos(a), ry * math.sin(a), z)))
        # Slightly pinch ends into grip collars
        ef = 0.65 + 0.35 * smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.94, t)
        radii.append((wire_r * ef, wire_r * ef))
    return make_swept_tube_bm(pts, radii, shape="hex", segs=6, cap_start=True, cap_end=True)


# =============================================================================
# Weapon Assembly, Vertex-Color Material Baking & glTF Export
# =============================================================================

class WeaponBuilder:
    """Collects sculpted sub-parts per PBR bucket (matte / metal / emissive) and merges cleanly."""

    def __init__(self, stem: str, display_name: str):
        self.stem = stem
        self.display_name = display_name
        self.buckets = {"matte": [], "metal": [], "emissive": []}
        self._counter = 0

    def add(self, bm: bmesh.types.BMesh, bucket: str, color_fn, sharp_deg: float = 38.0, tag: str = "part"):
        self._counter += 1
        obj = _finalize_bm_to_obj(f"{self.stem}_{tag}_{self._counter:02d}", bm, color_fn, sharp_deg=sharp_deg)
        self.buckets[bucket].append(obj)
        return obj

    def add_both_sides(self, make_side_bm_fn, bucket: str, color_fn, sharp_deg: float = 32.0, tag: str = "inlay"):
        """Helper to build symmetric +X and -X relief inlays cleanly."""
        bm_pos = make_side_bm_fn(+1.0)
        if len(bm_pos.verts) > 0:
            self.add(bm_pos, bucket, color_fn, sharp_deg=sharp_deg, tag=f"{tag}_p")
        else:
            bm_pos.free()
        bm_neg = make_side_bm_fn(-1.0)
        if len(bm_neg.verts) > 0:
            self.add(bm_neg, bucket, color_fn, sharp_deg=sharp_deg, tag=f"{tag}_n")
        else:
            bm_neg.free()

    @staticmethod
    def _make_vcol_material(name: str, metallic: float, roughness: float, emissive: bool = False):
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
            bsdf.inputs["Emission Strength"].default_value = 2.2
        return mat

    def merge(self):
        """Merge sub-parts into 2-3 clean vertex-colored meshes (<stem>_matte/_metal/_emissive)."""
        merged_objs = []
        mat_specs = {
            "matte":    (0.05, 0.68, False),
            "metal":    (0.84, 0.22, False),
            "emissive": (0.05, 0.28, True),
        }
        for bkey in ("matte", "metal", "emissive"):
            objs = self.buckets[bkey]
            if not objs:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            if len(objs) > 1:
                bpy.ops.object.join()
            merged = bpy.context.view_layer.objects.active
            merged.name = f"{self.stem}_{bkey}"
            merged.data.name = f"{self.stem}_{bkey}_mesh"
            merged.data.materials.clear()
            met, rgh, em = mat_specs[bkey]
            mat = self._make_vcol_material(f"{self.stem}_{bkey}_mat", met, rgh, em)
            merged.data.materials.append(mat)
            merged_objs.append(merged)
        return merged_objs


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def measure_scene_bounds(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    tris = 0
    for o in objs:
        mesh = o.data
        mesh.calc_loop_triangles()
        tris += len(mesh.loop_triangles)
        for v in mesh.vertices:
            p = o.matrix_world @ v.co
            mn.x = min(mn.x, p.x); mn.y = min(mn.y, p.y); mn.z = min(mn.z, p.z)
            mx.x = max(mx.x, p.x); mx.y = max(mx.y, p.y); mx.z = max(mx.z, p.z)
    return mn, mx, tris


def export_gear_glb(stem: str, objs):
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{stem}.glb")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_generic_quantization=12,
    )
    mn, mx, tris = measure_scene_bounds(objs)
    sz = mx - mn
    kb = os.path.getsize(out_path) / 1024.0
    print(
        f"EXPORTED {stem}.glb | {kb:.1f} KB | {tris} tris | "
        f"meshes={[o.name for o in objs]} | "
        f"X[{mn.x:.3f},{mx.x:.3f}] Y[{mn.y:.3f},{mx.y:.3f}] Z[{mn.z:.3f},{mx.z:.3f}] "
        f"(H={sz.z:.3f}m W={sz.y:.3f}m)"
    )
    return out_path, mn, mx, tris


# =============================================================================
# Reusable Blade & Metal Color Shaders (Hand-Painted Studio Vertex Color)
# =============================================================================

def make_blade_color_fn(profile_fn, z0, z1, col_fuller, col_flat, col_edge,
                        col_ricasso=None, ricasso_end=None):
    """Per-vertex hand-painted steel/silver/obsidian blade shader."""
    def _color(co: Vector, nrm: Vector):
        z = max(z0, min(z1, co.z))
        hw, ht, fw, fd, bw_r, _ = profile_fn(z)
        ay = abs(co.y)
        y_frac = ay / max(hw, 1e-4)

        # Edge bevel polishing highlight vs central fuller forge darkening
        if fd > 0.00035 and ay <= fw * 0.96:
            t_f = 1.0 - smoothstep(0.0, fw * 0.96, ay)
            c = lerp_rgb(col_flat, col_fuller, 0.55 + 0.45 * t_f)
        elif y_frac >= bw_r * 0.92:
            t_e = smoothstep(bw_r * 0.90, 1.0, y_frac)
            c = lerp_rgb(col_flat, col_edge, t_e)
        else:
            # Subtle central ridge glint when past the fuller
            ridge = (1.0 - smoothstep(0.0, 0.35, y_frac)) if fd <= 0.00035 else 0.0
            c = lerp_rgb(col_flat, col_edge, 0.28 * ridge)

        if col_ricasso is not None and ricasso_end is not None and z < ricasso_end:
            tr = 1.0 - smoothstep(ricasso_end - 0.02, ricasso_end, z)
            c = lerp_rgb(c, col_ricasso, 0.55 * tr)

        # Subtle polish brighten toward blade point + guard-junction AO
        tz = (z - z0) / max(z1 - z0, 1e-4)
        ao = 0.86 + 0.14 * smoothstep(0.0, 0.06, tz)
        tip_shine = 1.0 + 0.07 * smoothstep(0.55, 1.0, tz)
        n_lift = 0.95 + 0.08 * abs(nrm.x)
        return scale_rgb(c, ao * tip_shine * n_lift)

    return _color


def make_grip_color_fn(z0, z1, n_wraps, col_dark, col_light, helical=True):
    """Hand-painted wrapped leather/cord/silk shader with dark valleys & warm lit crests."""
    def _color(co: Vector, nrm: Vector):
        t = max(0.0, min(1.0, (co.z - z0) / max(z1 - z0, 1e-4)))
        ang = math.atan2(co.y, co.x)
        phase = t * n_wraps * 2.0 * math.pi + (ang if helical else 0.0)
        rib = 0.5 + 0.5 * math.cos(phase)
        c = lerp_rgb(col_dark, col_light, rib ** 0.85)
        # Subtle wear highlight near palm center & AO at ends
        palm_wear = 1.0 + 0.10 * math.exp(-((t - 0.52) / 0.25) ** 2)
        end_ao = 0.82 + 0.18 * (smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.88, t))
        return scale_rgb(c, palm_wear * end_ao)

    return _color


def make_metal_shade_fn(col_shadow, col_mid, col_bright, z_ref=0.0, z_span=0.15):
    """Sculptural metallic vertex shader with normal-based bevel brightening & crevice AO."""
    def _color(co: Vector, nrm: Vector):
        # Brighter on outward ridges and upper faces, deeper in recesses
        up_l = 0.5 + 0.5 * nrm.z
        side_l = abs(nrm.x) * 0.45 + abs(nrm.y) * 0.55
        k = 0.55 * side_l + 0.45 * up_l
        c = lerp_rgb(col_shadow, col_mid, smoothstep(0.15, 0.65, k))
        c = lerp_rgb(c, col_bright, smoothstep(0.62, 0.98, k))
        dz = abs(co.z - z_ref) / max(z_span, 1e-4)
        accent = 0.94 + 0.09 * min(1.0, dz)
        return scale_rgb(c, accent)

    return _color


def make_emissive_core_fn(col_rim, col_core, center: Vector, radius: float):
    """Radiant crystal/rune emissive gradient: incandescent core -> saturated rim."""
    def _color(co: Vector, nrm: Vector):
        d = (co - center).length / max(radius, 1e-4)
        k = 1.0 - smoothstep(0.15, 1.0, d)
        face_boost = 0.25 * abs(nrm.x)
        return lerp_rgb(col_rim, col_core, min(1.0, k * 0.85 + face_boost))

    return _color


# =============================================================================
# WEAPON 1: Foix Border Broadsword (gear_wpn_foix_broadsword.glb)
# =============================================================================

def build_foix_broadsword():
    wb = WeaponBuilder("gear_wpn_foix_broadsword", "FOIX BROADSWORD")

    # Palette — battle-honed Pyrenean knightly iron & chestnut leather
    c_leather_dk = hex_rgb("#2E1A10")
    c_leather_lt = hex_rgb("#5D3824")
    c_iron_dk    = hex_rgb("#3D424A")
    c_iron_mid   = hex_rgb("#68707C")
    c_iron_hi    = hex_rgb("#9AA3B0")
    c_fuller     = hex_rgb("#3F4652")
    c_blade_mid  = hex_rgb("#96A0AE")
    c_blade_edge = hex_rgb("#DCE4EE")

    # 1. Leather-wrapped grip (z = -0.12 .. +0.07) with classic medieval central riser ring
    def grip_rx(t):
        waist = 0.0125 + 0.0022 * math.sin(t * math.pi)
        riser = 0.0020 * math.exp(-((t - 0.50) / 0.075) ** 2)
        return waist + riser

    def grip_ry(t):
        waist = 0.0170 + 0.0030 * math.sin(t * math.pi)
        riser = 0.0024 * math.exp(-((t - 0.50) / 0.075) ** 2)
        return waist + riser

    bm_grip = make_wrapped_grip_bm(-0.120, 0.070, grip_rx, grip_ry, n_wraps=9.0, rib_amp=0.0012, helical=True)
    wb.add(bm_grip, "matte", make_grip_color_fn(-0.120, 0.070, 9.0, c_leather_dk, c_leather_lt, True),
           sharp_deg=60.0, tag="grip")

    # Iron grip ferrules (top & bottom collars)
    for tag, z_bot, z_top, rx_s, ry_s in [
        ("ferrule_bot", -0.128, -0.114, 0.0155, 0.0205),
        ("ferrule_top",  0.060,  0.073, 0.0146, 0.0198),
    ]:
        bm_f = make_lathe_bm([
            (z_bot, rx_s * 0.90, ry_s * 0.90),
            (z_bot + 0.004, rx_s * 1.02, ry_s * 1.02),
            (z_top - 0.003, rx_s * 1.04, ry_s * 1.04),
            (z_top, rx_s * 0.94, ry_s * 0.94),
        ], segs=12)
        wb.add(bm_f, "metal", make_metal_shade_fn(c_iron_dk, c_iron_mid, c_iron_hi, (z_bot + z_top) * 0.5, 0.02),
               sharp_deg=35.0, tag=tag)

    # 2. Faceted iron wheel pommel (z = -0.16) + tapered neck + peen block
    bm_neck = make_lathe_bm([
        (-0.138, 0.0145, 0.0180),
        (-0.126, 0.0130, 0.0172),
        (-0.118, 0.0148, 0.0195),
    ], segs=12)
    wb.add(bm_neck, "metal", make_metal_shade_fn(c_iron_dk, c_iron_mid, c_iron_hi, -0.13, 0.03),
           sharp_deg=35.0, tag="pommel_neck")

    bm_pom = make_wheel_pommel_bm(center_z=-0.160, radius_yz=0.034, half_x=0.0175, segs=12, dish_depth=0.0045, boss_rad=0.36)
    wb.add(bm_pom, "metal", make_metal_shade_fn(c_iron_dk, c_iron_mid, c_iron_hi, -0.16, 0.04),
           sharp_deg=30.0, tag="pommel")

    # Small recessed forged cross stamp on both ±X wheel pommel bosses (offset 0.35mm -> zero Z-fighting!)
    wb.add_both_sides(
        lambda sgn: make_beveled_bar_inlay(0.0, -0.172, 0.0, -0.148, 0.0042, sgn * 0.0160, sgn * 0.0200),
        "metal", make_metal_shade_fn(c_iron_mid, c_iron_hi, c_blade_edge, -0.16, 0.02),
        sharp_deg=30.0, tag="pom_cross_v",
    )
    wb.add_both_sides(
        lambda sgn: make_beveled_bar_inlay(-0.012, -0.160, 0.012, -0.160, 0.0042, sgn * 0.0160, sgn * 0.0195),
        "metal", make_metal_shade_fn(c_iron_mid, c_iron_hi, c_blade_edge, -0.16, 0.02),
        sharp_deg=30.0, tag="pom_cross_h",
    )

    # Pyramidal iron peen block at pommel bottom (z = -0.193 .. -0.203)
    bm_peen = make_lathe_bm([
        (-0.199, 0.0045, 0.0055),
        (-0.195, 0.0095, 0.0110),
        (-0.188, 0.0110, 0.0125),
    ], segs=8, tip_bottom=(0.0, 0.0, -0.203))
    wb.add(bm_peen, "metal", make_metal_shade_fn(c_iron_dk, c_iron_mid, c_iron_hi, -0.196, 0.02),
           sharp_deg=30.0, tag="peen")

    # 3. Cruciform steel crossguard (width = 0.24, y in [-0.12, +0.12], z = +0.08)
    guard_pts = []
    guard_rad = []
    n_g = 20
    for i in range(n_g + 1):
        u = -1.0 + 2.0 * i / n_g  # -1 .. +1
        y = u * 0.120
        au = abs(u)
        # Subtle authoritative medieval bow (4mm forward-up lift at tips) + flared faceted finials
        z = 0.080 + 0.0045 * (au ** 2.2)
        fl = 1.0 + 0.34 * smoothstep(0.72, 0.96, au) - 0.15 * smoothstep(0.96, 1.0, au)
        hub = 1.0 + 0.25 * (1.0 - smoothstep(0.0, 0.26, au))
        ru = 0.0110 * (0.85 + 0.15 * hub) * (0.92 + 0.18 * fl)
        rv = 0.0115 * (0.88 + 0.22 * hub) * fl
        guard_pts.append(Vector((0.0, y, z)))
        guard_rad.append((ru, rv))

    bm_guard = make_swept_tube_bm(
        guard_pts, guard_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
        tip_start=(0.0, -0.125, 0.085), tip_end=(0.0, 0.125, 0.085),
    )
    wb.add(bm_guard, "metal", make_metal_shade_fn(c_iron_dk, c_iron_mid, c_iron_hi, 0.08, 0.03),
           sharp_deg=32.0, tag="crossguard")

    # Shield-shaped forged ecusson / langet block hugging blade base & upper grip
    ecusson_poly = [
        (-0.025, 0.068), (-0.032, 0.082), (-0.022, 0.104),
        (0.0, 0.116), (0.022, 0.104), (0.032, 0.082), (0.025, 0.068), (0.0, 0.063),
    ]
    bm_ecu = make_beveled_relief_yz(ecusson_poly, half_x_edge=0.0110, half_x_center=0.0168, center_yz=(0.0, 0.085))
    wb.add(bm_ecu, "metal", make_metal_shade_fn(c_iron_dk, c_iron_mid, c_iron_hi, 0.085, 0.04),
           sharp_deg=30.0, tag="ecusson")

    # 4. Tapered double-edged beveled steel blade with dark central fuller (z = +0.08 .. +0.92)
    def foix_blade_profile(z):
        t = max(0.0, min(1.0, (z - 0.08) / (0.92 - 0.08)))
        # Classic Type XII knightly broadsword taper with crisp ogival point
        if t < 0.80:
            hw = 0.0285 - 0.0095 * (t / 0.80) ** 1.15
        else:
            tp = (t - 0.80) / 0.20
            hw = 0.0190 * math.cos(tp * math.pi * 0.485) ** 0.88
        hw = max(0.0018, hw)
        ht = 0.0062 * (1.0 - 0.56 * (t ** 1.2))
        # Recessed central fuller from z = 0.105 to z = 0.66
        f_env = smoothstep(0.10, 0.145, z) * smoothstep(0.67, 0.59, z)
        fw = hw * 0.34
        fd = ht * 0.44 * f_env
        return (hw, ht, fw, fd, 0.68, 1.08)

    z_pts = [0.080 + (0.905 - 0.080) * (k / 42.0) for k in range(43)]
    bm_blade = make_blade_bm(z_pts, foix_blade_profile, tip_z=0.920)
    wb.add(
        bm_blade, "metal",
        make_blade_color_fn(foix_blade_profile, 0.08, 0.92, c_fuller, c_blade_mid, c_blade_edge),
        sharp_deg=28.0, tag="blade",
    )

    return wb


# =============================================================================
# WEAPON 2: Guilhem's Tempered Longsword (gear_wpn_tempered_halberd.glb)
# =============================================================================

def build_tempered_longsword():
    wb = WeaponBuilder("gear_wpn_tempered_halberd", "GUILHEM LONGSWORD")

    # Palette — Valfoix crimson cord, burnished blue-steel, masterwork gold-brass inlays
    c_cord_dk   = hex_rgb("#4B0D14")
    c_cord_lt   = hex_rgb("#9B222E")
    c_steel_dk  = hex_rgb("#495364")
    c_steel_mid = hex_rgb("#8B98AB")
    c_steel_hi  = hex_rgb("#D6E0EC")
    c_fuller    = hex_rgb("#3C4554")
    c_gold_dk   = hex_rgb("#8A5F1A")
    c_gold_mid  = hex_rgb("#D9AA44")
    c_gold_hi   = hex_rgb("#FFE08A")

    # 1. Crimson cord-wrapped bastard-sword grip (z = -0.140 .. +0.084)
    def grip_rx(t):
        # Sleek hand-and-a-half waisted profile with subtle central divider waist
        base = 0.0112 + 0.0024 * math.sin(t * math.pi)
        divider = 0.0022 * math.exp(-((t - 0.46) / 0.055) ** 2)
        return base + divider

    def grip_ry(t):
        base = 0.0155 + 0.0036 * math.sin(t * math.pi)
        divider = 0.0028 * math.exp(-((t - 0.46) / 0.055) ** 2)
        return base + divider

    bm_grip = make_wrapped_grip_bm(-0.140, 0.084, grip_rx, grip_ry, n_wraps=15.0, rib_amp=0.0010, helical=True, z_steps=56)
    wb.add(bm_grip, "matte", make_grip_color_fn(-0.140, 0.084, 15.0, c_cord_dk, c_cord_lt, True),
           sharp_deg=60.0, tag="grip")

    # Gleaming golden-brass collar rings at grip ends & bastard-sword central divider!
    for tag, zc, h, rx_b, ry_b in [
        ("gold_ring_bot", -0.136, 0.011, 0.0138, 0.0182),
        ("gold_ring_mid", -0.037, 0.012, 0.0168, 0.0222),
        ("gold_ring_top",  0.075, 0.012, 0.0142, 0.0195),
    ]:
        bm_r = make_lathe_bm([
            (zc - h * 0.50, rx_b * 0.92, ry_b * 0.92),
            (zc - h * 0.25, rx_b * 1.06, ry_b * 1.06),
            (zc + h * 0.25, rx_b * 1.06, ry_b * 1.06),
            (zc + h * 0.50, rx_b * 0.92, ry_b * 0.92),
        ], segs=16)
        wb.add(bm_r, "metal", make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, zc, 0.02),
               sharp_deg=35.0, tag=tag)

    # 2. Octagonal steel scent-stopper pommel (z = -0.205 .. -0.138) with brass band & finial
    bm_pom = make_lathe_bm([
        (-0.200, 0.0100, 0.0115),
        (-0.188, 0.0215, 0.0245),
        (-0.175, 0.0225, 0.0258),
        (-0.160, 0.0170, 0.0200),
        (-0.146, 0.0122, 0.0155),
        (-0.137, 0.0135, 0.0175),
    ], segs=8, phase=math.pi / 8.0, tip_bottom=(0.0, 0.0, -0.205))
    wb.add(bm_pom, "metal", make_metal_shade_fn(c_steel_dk, c_steel_mid, c_steel_hi, -0.175, 0.04),
           sharp_deg=26.0, tag="pommel")

    # Equatorial inlaid golden-brass collar band around scent-stopper pommel
    bm_pband = make_lathe_bm([
        (-0.184, 0.0226, 0.0258),
        (-0.181, 0.0244, 0.0278),
        (-0.175, 0.0244, 0.0278),
        (-0.172, 0.0224, 0.0256),
    ], segs=8, phase=math.pi / 8.0)
    wb.add(bm_pband, "metal", make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, -0.178, 0.02),
           sharp_deg=26.0, tag="pom_gold_band")

    # Faceted golden finial button at pommel base
    bm_fin = make_lathe_bm([
        (-0.210, 0.0055, 0.0060),
        (-0.204, 0.0095, 0.0105),
        (-0.197, 0.0075, 0.0085),
    ], segs=8, tip_bottom=(0.0, 0.0, -0.215))
    wb.add(bm_fin, "metal", make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, -0.205, 0.02),
           sharp_deg=28.0, tag="pom_finial")

    # 3. Swept arched burnished-steel quillons (width = 0.28, y in [-0.14, +0.14]) + golden brass inlay bands
    q_pts = []
    q_rad = []
    n_q = 26
    for i in range(n_q + 1):
        u = -1.0 + 2.0 * i / n_q
        au = abs(u)
        y = u * 0.140
        # Sleek gothic forward-swept arch rising gracefully toward blade!
        z = 0.088 + 0.046 * (au ** 2.15) - 0.008 * smoothstep(0.84, 1.0, au)
        # Flared scroll-faceted finials at ends
        tip_swell = 1.0 + 0.45 * smoothstep(0.76, 0.94, au) - 0.30 * smoothstep(0.94, 1.0, au)
        hub_swell = 1.0 + 0.32 * (1.0 - smoothstep(0.0, 0.24, au))
        ru = 0.0095 * (0.82 + 0.18 * hub_swell) * (0.90 + 0.18 * tip_swell)
        rv = 0.0105 * (0.85 + 0.25 * hub_swell) * tip_swell
        q_pts.append(Vector((0.0, y, z)))
        q_rad.append((ru, rv))

    bm_q = make_swept_tube_bm(
        q_pts, q_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
        tip_start=(0.0, -0.148, 0.129), tip_end=(0.0, 0.148, 0.129),
    )
    wb.add(bm_q, "metal", make_metal_shade_fn(c_steel_dk, c_steel_mid, c_steel_hi, 0.095, 0.04),
           sharp_deg=30.0, tag="quillons")

    # Proud golden brass collar bands wrapped cleanly around each arched quillon arm!
    for sgn in (-1.0, +1.0):
        for u_mid in (0.34, 0.62, 0.84):
            b_pts = []
            b_rad = []
            for du in (-0.032, -0.016, 0.016, 0.032):
                u = sgn * (u_mid + du)
                au = abs(u)
                y = u * 0.140
                z = 0.088 + 0.046 * (au ** 2.15) - 0.008 * smoothstep(0.84, 1.0, au)
                tip_swell = 1.0 + 0.45 * smoothstep(0.76, 0.94, au)
                ru_base = 0.0095 * 0.85 * (0.90 + 0.18 * tip_swell)
                rv_base = 0.0105 * 0.88 * tip_swell
                bump = 1.0 if abs(du) < 0.02 else 0.75
                b_pts.append(Vector((0.0, y, z)))
                b_rad.append((ru_base + 0.0022 * bump, rv_base + 0.0022 * bump))
            bm_band = make_swept_tube_bm(b_pts, b_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)))
            wb.add(bm_band, "metal", make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, 0.10, 0.03),
                   sharp_deg=32.0, tag="quillon_gold")

    # Central sculpted gothic ecusson with golden Occitan diamond boss
    ecu_poly = [
        (-0.024, 0.074), (-0.035, 0.090), (-0.024, 0.112),
        (0.0, 0.128), (0.024, 0.112), (0.035, 0.090), (0.024, 0.074), (0.0, 0.068),
    ]
    bm_ecu = make_beveled_relief_yz(ecu_poly, half_x_edge=0.0108, half_x_center=0.0168, center_yz=(0.0, 0.094))
    wb.add(bm_ecu, "metal", make_metal_shade_fn(c_steel_dk, c_steel_mid, c_steel_hi, 0.095, 0.04),
           sharp_deg=28.0, tag="ecusson")

    wb.add_both_sides(
        lambda sgn: make_diamond_inlay(0.0, 0.094, 0.014, 0.018, sgn * 0.0135, sgn * 0.0192),
        "metal", make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, 0.094, 0.02),
        sharp_deg=28.0, tag="ecu_boss",
    )

    # 4. Sleek master-forged bastard longsword blade (z = +0.09 .. +1.02)
    def guilhem_blade_profile(z):
        t = max(0.0, min(1.0, (z - 0.09) / (1.02 - 0.09)))
        # Broad forte -> graceful hollow-tapered longsword waist -> acute armor-piercing point!
        if t < 0.12:
            # Ricasso slightly stepped-in cleanly
            hw = 0.0285 - 0.0010 * (t / 0.12)
        elif t < 0.78:
            tn = (t - 0.12) / 0.66
            hw = 0.0275 * (1.0 - 0.42 * (tn ** 1.08))
        else:
            tp = (t - 0.78) / 0.22
            hw = 0.0160 * ((1.0 - tp) ** 0.82)
        hw = max(0.0014, hw)
        ht = 0.0068 * (1.0 - 0.60 * (t ** 1.15))
        # Crisp fuller starts above the etched ricasso (z = 0.21 .. 0.68), then crisp diamond ridge to tip!
        f_env = smoothstep(0.20, 0.24, z) * smoothstep(0.70, 0.62, z)
        fw = hw * 0.30
        fd = ht * 0.42 * f_env
        return (hw, ht, fw, fd, 0.66, 1.14)

    z_pts = [0.090 + (1.005 - 0.090) * (k / 48.0) for k in range(49)]
    bm_blade = make_blade_bm(z_pts, guilhem_blade_profile, tip_z=1.020)
    wb.add(
        bm_blade, "metal",
        make_blade_color_fn(guilhem_blade_profile, 0.09, 1.02, c_fuller, c_steel_mid, c_steel_hi,
                            col_ricasso=c_steel_dk, ricasso_end=0.22),
        sharp_deg=26.0, tag="blade",
    )

    # 5. Gleaming Golden Occitan Cross & Scrollwork Etching along the Ricasso (z = +0.12 .. +0.225)!
    gold_inlay_col = make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, 0.17, 0.06)

    for sgn in (-1.0, +1.0):
        # Stylized Occitan Cross centered at z = 0.168 (4 flared arms + center diamond + forked tips!)
        zc = 0.168
        arm_len = 0.0148
        for dy, dz in [(0.0, 1.0), (0.0, -1.0), (1.0, 0.0), (-1.0, 0.0)]:
            # Compute exact blade surface at arm midpoint & tip so inlay embeds cleanly with zero float!
            xm = blade_surface_x(guilhem_blade_profile, zc + dz * arm_len * 0.6, dy * arm_len * 0.6)
            xt = blade_surface_x(guilhem_blade_profile, zc + dz * arm_len, dy * arm_len)
            xi_a = sgn * max(0.0012, min(xm, xt) - 0.0012)
            xo_a = sgn * (max(xm, xt) + 0.0014)
            # Start arm slightly offset from center (covered cleanly by raised central diamond -> zero Z-fighting!)
            bm_arm = make_beveled_bar_inlay(
                dy * 0.0030, zc + dz * 0.0030, dy * arm_len, zc + dz * arm_len, 0.0034, xi_a, xo_a,
            )
            wb.add(bm_arm, "metal", gold_inlay_col, sharp_deg=28.0, tag="occ_arm")
            # Flared forked tip bar (0.25mm proud of arm -> zero coplanar overlap!)
            py, pz = -dz, dy
            cy_t, cz_t = dy * arm_len, zc + dz * arm_len
            bm_fork = make_beveled_bar_inlay(
                cy_t - py * 0.0052, cz_t - pz * 0.0052,
                cy_t + py * 0.0052, cz_t + pz * 0.0052,
                0.0024, xi_a, sgn * (abs(xo_a) + 0.00028),
            )
            wb.add(bm_fork, "metal", gold_inlay_col, sharp_deg=28.0, tag="occ_fork")
        # Central Occitan diamond boss (cleanly proud over arm roots!)
        x_ctr = blade_surface_x(guilhem_blade_profile, zc, 0.0)
        bm_ctr = make_diamond_inlay(0.0, zc, 0.0056, 0.0056, sgn * (x_ctr - 0.0012), sgn * (x_ctr + 0.0020))
        wb.add(bm_ctr, "metal", gold_inlay_col, sharp_deg=28.0, tag="occ_ctr")

        # Flanking golden scrollwork filigree borders hugging the exact sloped blade surface!
        for ys in (-0.0145, +0.0145):
            xs_rail = blade_surface_x(guilhem_blade_profile, 0.170, ys)
            xi_s = sgn * max(0.0010, xs_rail - 0.0014)
            xo_s = sgn * (xs_rail + 0.0015)
            bm_rail = make_beveled_bar_inlay(ys, 0.125, ys * 0.85, 0.214, 0.0021, xi_s, xo_s)
            wb.add(bm_rail, "metal", gold_inlay_col, sharp_deg=28.0, tag="scroll_rail")
            # Curled scroll chevron flourishes above & below the cross (0.25mm proud of rail -> zero Z-fighting!)
            xs_top = blade_surface_x(guilhem_blade_profile, 0.208, ys * 0.55)
            bm_c1 = make_beveled_bar_inlay(
                ys * 0.86, 0.198, ys * 0.24, 0.218, 0.0022,
                sgn * max(0.0010, xs_rail - 0.0014), sgn * (xs_top + 0.0016),
            )
            wb.add(bm_c1, "metal", gold_inlay_col, sharp_deg=28.0, tag="scroll_top")
            xs_bot = blade_surface_x(guilhem_blade_profile, 0.130, ys * 0.60)
            bm_c2 = make_beveled_bar_inlay(
                ys * 0.92, 0.138, ys * 0.28, 0.122, 0.0022,
                sgn * max(0.0010, xs_rail - 0.0014), sgn * (xs_bot + 0.0016),
            )
            wb.add(bm_c2, "metal", gold_inlay_col, sharp_deg=28.0, tag="scroll_bot")

    return wb


# =============================================================================
# WEAPON 3: Roman Silver-Vein Blade (gear_wpn_silver_blade.glb)
# =============================================================================

def build_silver_blade():
    wb = WeaponBuilder("gear_wpn_silver_blade", "ROMAN SILVER BLADE")

    # Palette — mirror alpine silver, imperial midnight navy velvet, cold ice-blue runes
    c_navy_dk   = hex_rgb("#0D152C")
    c_navy_lt   = hex_rgb("#24396B")
    c_silv_dk   = hex_rgb("#7A8EA6")
    c_silv_mid  = hex_rgb("#D2E0EE")
    c_silv_hi   = hex_rgb("#F7FBFF")
    c_fuller    = hex_rgb("#5A718D")
    c_ice_rim   = hex_rgb("#26A8EE")
    c_ice_core  = hex_rgb("#D2F7FF")

    # 1. Dark navy velvet grip (z = -0.115 .. +0.072) with sculpted finger-flutes
    def grip_rx(t):
        return 0.0118 + 0.0018 * math.sin(t * math.pi) + 0.0007 * math.sin(t * 4.0 * math.pi)

    def grip_ry(t):
        return 0.0160 + 0.0024 * math.sin(t * math.pi) + 0.0009 * math.sin(t * 4.0 * math.pi)

    bm_grip = make_wrapped_grip_bm(-0.115, 0.072, grip_rx, grip_ry, n_wraps=5.0, rib_amp=0.0006, helical=False)
    wb.add(bm_grip, "matte", make_grip_color_fn(-0.115, 0.072, 5.0, c_navy_dk, c_navy_lt, False),
           sharp_deg=65.0, tag="grip")

    # Twin criss-crossing bright silver wire twist helices hugging the velvet grip!
    silver_col = make_metal_shade_fn(c_silv_dk, c_silv_mid, c_silv_hi, 0.0, 0.14)
    for idx, (turns, ph) in enumerate([(4.5, 0.0), (-4.5, math.pi * 0.5)]):
        bm_w = make_wire_helix_bm(-0.112, 0.068, grip_rx, grip_ry, turns=turns, wire_r=0.0017, proud_offset=0.0008, phase0=ph)
        wb.add(bm_w, "metal", silver_col, sharp_deg=55.0, tag=f"wire_{idx}")

    # Fluted silver Roman ferrules at grip ends
    for tag, z0, z1 in [("ferrule_bot", -0.125, -0.108), ("ferrule_top", 0.064, 0.080)]:
        bm_f = make_lathe_bm([
            (z0, 0.0138, 0.0182),
            (z0 + 0.004, 0.0162, 0.0215),
            (z1 - 0.004, 0.0162, 0.0215),
            (z1, 0.0145, 0.0192),
        ], segs=16)
        wb.add(bm_f, "metal", silver_col, sharp_deg=35.0, tag=tag)

    # 2. Sculpted Silver Eagle-Crest Pommel (z = -0.192 .. -0.116, plugged solidly into ferrule!)
    # Stylized Roman aquila head & swept feather plumes facing -Y (leading cutting edge!)
    eagle_poly = [
        (-0.014, -0.116),  # front neck socketed cleanly into ferrule
        (-0.024, -0.136),  # brow ridge
        (-0.036, -0.150),  # proud upper beak curve
        (-0.042, -0.165),  # hooked beak tip (-Y!)
        (-0.028, -0.162),  # lower beak notch
        (-0.024, -0.172),  # chin/throat ruff
        (-0.010, -0.186),  # lower neck plumage
        ( 0.012, -0.190),  # rear crest base
        ( 0.034, -0.184),  # lower swept feather plume
        ( 0.026, -0.172),  # feather notch 1
        ( 0.040, -0.164),  # mid swept feather plume
        ( 0.028, -0.152),  # feather notch 2
        ( 0.035, -0.140),  # upper swept crest plume
        ( 0.015, -0.116),  # back neck socketed cleanly into ferrule
    ]
    bm_eagle = make_beveled_relief_yz(eagle_poly, half_x_edge=0.0065, half_x_center=0.0165, center_yz=(-0.002, -0.154))
    wb.add(bm_eagle, "metal", make_metal_shade_fn(c_silv_dk, c_silv_mid, c_silv_hi, -0.155, 0.045),
           sharp_deg=32.0, tag="eagle_pommel")

    # Tiny gleaming ice-blue eagle eyes on ±X faces!
    wb.add_both_sides(
        lambda sgn: make_diamond_inlay(-0.016, -0.147, 0.0042, 0.0032, sgn * 0.0120, sgn * 0.0155),
        "emissive", make_emissive_core_fn(c_ice_rim, c_ice_core, Vector((0.0, -0.016, -0.147)), 0.018),
        sharp_deg=28.0, tag="eagle_eye",
    )

    # 3. Ornate Cast-Silver Laurel-Wing Crossguard (width = 0.26, y in [-0.13, +0.13])
    # Sculpted curved silver spine + 4 overlapping beveled laurel-wing leaves per side!
    for sgn in (-1.0, +1.0):
        # Sweeping laurel branch core
        arm_pts = []
        arm_rad = []
        for k in range(14):
            t = k / 13.0
            y = sgn * (0.010 + 0.118 * t)
            z = 0.079 + 0.050 * (t ** 1.75)
            ru = 0.0085 * (1.0 - 0.45 * t)
            rv = 0.0095 * (1.0 - 0.35 * t)
            arm_pts.append(Vector((0.0, y, z)))
            arm_rad.append((ru, rv))
        bm_arm = make_swept_tube_bm(
            arm_pts, arm_rad, shape="leaf", init_up=Vector((1.0, 0.0, 0.0)),
            tip_end=(0.0, sgn * 0.134, 0.136),
        )
        wb.add(bm_arm, "metal", silver_col, sharp_deg=34.0, tag="laurel_branch")

        # 4 sculpted overlapping laurel feathers/leaves fanning off each curved wing!
        leaf_specs = [
            (0.036, 0.088, 0.032, 0.010,  28.0),
            (0.064, 0.098, 0.036, 0.011,  34.0),
            (0.092, 0.114, 0.034, 0.010,  40.0),
            (0.054, 0.077, 0.028, 0.009, -14.0),  # lower protective laurel frond
        ]
        for y0, z0, llen, lwid, ang_deg in leaf_specs:
            ang = math.radians(ang_deg)
            dy_dir = sgn * math.cos(ang)
            dz_dir = math.sin(ang)
            py_dir = -sgn * math.sin(ang)
            pz_dir = math.cos(ang)
            leaf_poly = []
            for s, w in [(0.0, 0.0), (0.25, 0.72), (0.58, 1.0), (0.85, 0.52), (1.0, 0.0),
                         (0.85, -0.52), (0.58, -1.0), (0.25, -0.72)]:
                ly = sgn * y0 + dy_dir * (s * llen) + py_dir * (w * lwid)
                lz = z0 + dz_dir * (s * llen) + pz_dir * (w * lwid)
                leaf_poly.append((ly, lz))
            # Remove duplicate start vertex at index 0/end
            leaf_poly = leaf_poly[0:1] + leaf_poly[1:4] + leaf_poly[4:5] + leaf_poly[5:8]
            cy_l = sgn * y0 + dy_dir * (0.48 * llen)
            cz_l = z0 + dz_dir * (0.48 * llen)
            bm_leaf = make_beveled_relief_yz(leaf_poly, half_x_edge=0.0022, half_x_center=0.0072, center_yz=(cy_l, cz_l))
            wb.add(bm_leaf, "metal", silver_col, sharp_deg=32.0, tag="laurel_leaf")

    # Central Roman wreath hub medallion + glowing pale-ice-blue cabochon gem
    hub_poly = [
        (0.0, 0.064), (0.022, 0.072), (0.032, 0.088), (0.022, 0.108),
        (0.0, 0.118), (-0.022, 0.108), (-0.032, 0.088), (-0.022, 0.072),
    ]
    bm_hub = make_beveled_relief_yz(hub_poly, half_x_edge=0.0090, half_x_center=0.0145, center_yz=(0.0, 0.089))
    wb.add(bm_hub, "metal", silver_col, sharp_deg=30.0, tag="guard_hub")

    bm_gem = make_hearth_cabochon_bm((0.0, 0.0, 0.089), rx=0.0172, ry=0.0105, rz=0.0135)
    wb.add(bm_gem, "emissive", make_emissive_core_fn(c_ice_rim, c_ice_core, Vector((0.0, 0.0, 0.089)), 0.020),
           sharp_deg=26.0, tag="guard_gem")

    # 4. Mirror-bright silver-white double-edged leaf-tapered blade (z = +0.085 .. +0.930)
    def silver_blade_profile(z):
        t = max(0.0, min(1.0, (z - 0.085) / (0.930 - 0.085)))
        # Classic Roman alpine leaf-blade: graceful waist at t~0.28 -> broad leaf swell at t~0.65 -> crisp leaf point!
        if t < 0.72:
            # Sinusoidal waist-and-swell silhouette
            waist = -0.0048 * math.sin(min(1.0, t / 0.42) * math.pi)
            swell = 0.0072 * math.sin(max(0.0, (t - 0.28) / 0.56) * math.pi)
            hw = 0.0260 + waist + swell
        else:
            tp = (t - 0.72) / 0.28
            hw = 0.0298 * (math.cos(tp * math.pi * 0.49) ** 0.95)
        hw = max(0.0015, hw)
        ht = 0.0064 * (1.0 - 0.54 * (t ** 1.15))
        f_env = smoothstep(0.115, 0.155, z) * smoothstep(0.76, 0.68, z)
        fw = hw * 0.34
        fd = ht * 0.46 * f_env
        return (hw, ht, fw, fd, 0.68, 1.10)

    z_pts = [0.085 + (0.915 - 0.085) * (k / 48.0) for k in range(49)]
    bm_blade = make_blade_bm(z_pts, silver_blade_profile, tip_z=0.930)
    wb.add(
        bm_blade, "metal",
        make_blade_color_fn(silver_blade_profile, 0.085, 0.930, c_fuller, c_silv_mid, c_silv_hi),
        sharp_deg=26.0, tag="blade",
    )

    # 5. Glowing cold pale-ice-blue emissive runed central fuller (_emissive)
    def ice_vein_color(co: Vector, nrm: Vector):
        # Brighter icy white along spine center & glyph facets, rich glacial blue on bevel slopes
        c_core = 1.0 - smoothstep(0.0, 0.0065, abs(co.y))
        pulse = 0.85 + 0.15 * math.sin(co.z * 32.0)
        return scale_rgb(lerp_rgb(c_ice_rim, c_ice_core, 0.35 + 0.55 * c_core), pulse)

    for sgn in (-1.0, +1.0):
        # Continuous glowing recessed frost-vein channel nestled cleanly in the fuller trough (z = 0.145 .. 0.72)
        vein_pts = []
        vein_rad = []
        for k in range(32):
            z = 0.145 + (0.720 - 0.145) * (k / 31.0)
            hw, ht, fw, fd, _, _ = silver_blade_profile(z)
            x_floor = max(ht * 0.20, ht - fd)
            end_tap = smoothstep(0.145, 0.185, z) * smoothstep(0.720, 0.665, z)
            w_vein = max(0.0010, fw * 0.36 * (0.45 + 0.55 * end_tap))
            # Center embedded cleanly inside fuller floor; outer half stands proud 1.1mm -> zero Z-fighting!
            vein_pts.append(Vector((sgn * (x_floor + 0.0005), 0.0, z)))
            vein_rad.append((0.0011, w_vein))
        bm_vein = make_swept_tube_bm(
            vein_pts, vein_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
            tip_start=(sgn * 0.0036, 0.0, 0.132), tip_end=(sgn * 0.0028, 0.0, 0.736),
        )
        wb.add(bm_vein, "emissive", ice_vein_color, sharp_deg=30.0, tag="ice_vein")

        # 7 crisp Roman/alpine ice-rune chevron & diamond sigils proud along the glowing vein!
        for idx in range(7):
            zr = 0.185 + idx * 0.076
            hw, ht, fw, fd, _, _ = silver_blade_profile(zr)
            x_floor = max(ht * 0.20, ht - fd)
            xi = sgn * (x_floor - 0.0003)
            xo = sgn * (x_floor + 0.0022)
            rw = min(fw * 0.80, 0.0068)
            if idx % 2 == 0:
                bm_r = make_diamond_inlay(0.0, zr, rw, 0.0115, xi, xo)
                wb.add(bm_r, "emissive", ice_vein_color, sharp_deg=28.0, tag="ice_rune_d")
            else:
                # Roman alpine chevron rune (cleanly joined at raised apex stud -> zero coplanar Z-fighting!)
                bm_l = make_beveled_bar_inlay(-rw, zr - 0.008, -0.0008, zr + 0.009, 0.0025, xi, xo)
                bm_r = make_beveled_bar_inlay( rw, zr - 0.008,  0.0008, zr + 0.009, 0.0025, xi, xo)
                bm_ap = make_diamond_inlay(0.0, zr + 0.0095, 0.0026, 0.0030, xi, sgn * (abs(xo) + 0.0003))
                wb.add(bm_l, "emissive", ice_vein_color, sharp_deg=28.0, tag="ice_rune_c1")
                wb.add(bm_r, "emissive", ice_vein_color, sharp_deg=28.0, tag="ice_rune_c2")
                wb.add(bm_ap, "emissive", ice_vein_color, sharp_deg=28.0, tag="ice_rune_ap")

    return wb


# =============================================================================
# WEAPON 4: Sword of the Seventh Hearth (gear_wpn_cathar_greatsword.glb)
# =============================================================================

def build_cathar_greatsword():
    wb = WeaponBuilder("gear_wpn_cathar_greatsword", "SEVENTH HEARTH")

    # Palette — royal hearth crimson, burnished cathedral gold-bronze, dark forged steel, glowing ember amber
    c_crim_dk   = hex_rgb("#4E0A0E")
    c_crim_lt   = hex_rgb("#9E1C22")
    c_brz_dk    = hex_rgb("#6E3E12")
    c_brz_mid   = hex_rgb("#CC8B2E")
    c_brz_hi    = hex_rgb("#FFDA7A")
    c_steel_dk  = hex_rgb("#3F4550")
    c_steel_mid = hex_rgb("#8892A2")
    c_steel_hi  = hex_rgb("#DCE3EE")
    c_fuller    = hex_rgb("#313640")
    c_fire_rim  = hex_rgb("#FF5A0A")
    c_fire_core = hex_rgb("#FFEE8C")

    gold_col = make_metal_shade_fn(c_brz_dk, c_brz_mid, c_brz_hi, 0.10, 0.14)

    # 1. Long two-handed crimson-and-gold wire-wrapped grip (z = -0.275 .. +0.090)
    def grip_rx(t):
        # Upper hand & lower hand ergonomic swells with sculpted bronze waist ring at t = 0.48
        sw1 = 0.0022 * math.sin(min(1.0, t / 0.48) * math.pi)
        sw2 = 0.0024 * math.sin(max(0.0, (t - 0.48) / 0.52) * math.pi)
        return 0.0135 + sw1 + sw2

    def grip_ry(t):
        sw1 = 0.0030 * math.sin(min(1.0, t / 0.48) * math.pi)
        sw2 = 0.0034 * math.sin(max(0.0, (t - 0.48) / 0.52) * math.pi)
        return 0.0185 + sw1 + sw2

    bm_grip = make_wrapped_grip_bm(-0.275, 0.090, grip_rx, grip_ry, n_wraps=18.0, rib_amp=0.0012, helical=True, z_steps=64)
    wb.add(bm_grip, "matte", make_grip_color_fn(-0.275, 0.090, 18.0, c_crim_dk, c_crim_lt, True),
           sharp_deg=60.0, tag="grip")

    # Twin gleaming gold wire twists along both upper and lower two-handed grip zones!
    for idx, (turns, ph) in enumerate([(7.5, 0.0), (-7.5, math.pi * 0.5)]):
        bm_w = make_wire_helix_bm(-0.270, 0.085, grip_rx, grip_ry, turns=turns, wire_r=0.0019, proud_offset=0.0009, phase0=ph, steps=96)
        wb.add(bm_w, "metal", gold_col, sharp_deg=55.0, tag=f"wire_{idx}")

    # Heavy bronze-gold grip collars (pommel throat, central two-hand divider ring, guard throat)
    for tag, zc, h, rx_b, ry_b in [
        ("collar_bot", -0.268, 0.018, 0.0168, 0.0225),
        ("collar_mid", -0.098, 0.018, 0.0195, 0.0258),
        ("collar_top",  0.084, 0.018, 0.0185, 0.0255),
    ]:
        bm_c = make_lathe_bm([
            (zc - h * 0.50, rx_b * 0.90, ry_b * 0.90),
            (zc - h * 0.25, rx_b * 1.10, ry_b * 1.10),
            (zc + h * 0.25, rx_b * 1.10, ry_b * 1.10),
            (zc + h * 0.50, rx_b * 0.90, ry_b * 0.90),
        ], segs=12)
        wb.add(bm_c, "metal", gold_col, sharp_deg=32.0, tag=tag)

    # 2. Monumental Golden-Bronze Sunburst Hearth Pommel (z = -0.328 .. -0.268) + Glowing Ember Core!
    pom_z = -0.298
    bm_pom = make_wheel_pommel_bm(center_z=pom_z, radius_yz=0.036, half_x=0.019, segs=14, dish_depth=0.0045, boss_rad=0.40)
    wb.add(bm_pom, "metal", make_metal_shade_fn(c_brz_dk, c_brz_mid, c_brz_hi, pom_z, 0.04),
           sharp_deg=30.0, tag="pommel")

    # 7 sculpted flame-ray petals radiating cleanly around the hearth pommel rim!
    for i in range(7):
        ang = -math.pi * 0.5 + (i - 3) * (math.pi / 4.2)  # 7 rays fanning downward & sideways
        dy, dz = math.cos(ang), math.sin(ang)
        py, pz = -dz, dy
        r0 = 0.029
        r1 = 0.044 if i == 3 else 0.041
        ray_poly = [
            (dy * r0 - py * 0.007, pom_z + dz * r0 - pz * 0.007),
            (dy * (r0 + 0.007) - py * 0.005, pom_z + dz * (r0 + 0.007) - pz * 0.005),
            (dy * r1, pom_z + dz * r1),
            (dy * (r0 + 0.007) + py * 0.005, pom_z + dz * (r0 + 0.007) + pz * 0.005),
            (dy * r0 + py * 0.007, pom_z + dz * r0 + pz * 0.007),
        ]
        bm_ray = make_beveled_relief_yz(ray_poly, half_x_edge=0.0035, half_x_center=0.0095,
                                        center_yz=(dy * (r0 + 0.006), pom_z + dz * (r0 + 0.006)))
        wb.add(bm_ray, "metal", gold_col, sharp_deg=30.0, tag="pom_ray")

    # Glowing amber ember gem at pommel center!
    bm_pgem = make_hearth_cabochon_bm((0.0, 0.0, pom_z), rx=0.0215, ry=0.0125, rz=0.0125)
    wb.add(bm_pgem, "emissive", make_emissive_core_fn(c_fire_rim, c_fire_core, Vector((0.0, 0.0, pom_z)), 0.022),
           sharp_deg=26.0, tag="pom_gem")

    # 3. Dramatic Flared Golden-Bronze Flame-Wing Crossguard (width = 0.34, y in [-0.17, +0.17])!
    # Main heavy swept golden-bronze guard arch
    fg_pts = []
    fg_rad = []
    n_fg = 28
    for i in range(n_fg + 1):
        u = -1.0 + 2.0 * i / n_fg
        au = abs(u)
        y = u * 0.168
        # Bold dramatic cathedral wing flare sweeping up toward the blade!
        z = 0.098 + 0.095 * (au ** 1.85)
        hub = 1.0 + 0.42 * (1.0 - smoothstep(0.0, 0.25, au))
        flare = 1.0 + 0.35 * math.sin(au * math.pi)
        ru = 0.0125 * hub * (1.0 - 0.42 * au)
        rv = 0.0155 * hub * flare * (1.0 - 0.30 * (au ** 2))
        fg_pts.append(Vector((0.0, y, z)))
        fg_rad.append((ru, rv))

    bm_fg = make_swept_tube_bm(
        fg_pts, fg_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
        tip_start=(0.0, -0.176, 0.205), tip_end=(0.0, 0.176, 0.205),
    )
    wb.add(bm_fg, "metal", gold_col, sharp_deg=28.0, tag="flame_arch")

    # Tiered sculpted licking bronze-gold flame tongues rising along each crossguard wing!
    for sgn in (-1.0, +1.0):
        # 3 dramatic tiered flame-wing tongues curving upward & outward
        wing_flames = [
            # Outer high flame tip
            [(0.098, 0.128), (0.125, 0.145), (0.165, 0.185), (0.175, 0.220),
             (0.142, 0.198), (0.118, 0.176), (0.088, 0.148)],
            # Mid flame feather
            [(0.056, 0.112), (0.088, 0.128), (0.128, 0.162), (0.132, 0.196),
             (0.102, 0.174), (0.074, 0.152), (0.048, 0.130)],
            # Inner hearth tongue hugging ricasso
            [(0.028, 0.108), (0.054, 0.122), (0.080, 0.150), (0.072, 0.180),
             (0.050, 0.162), (0.034, 0.142), (0.022, 0.122)],
            # Lower swept protective wing barb
            [(0.042, 0.092), (0.084, 0.096), (0.118, 0.104), (0.104, 0.080),
             (0.068, 0.072), (0.034, 0.078)],
        ]
        for idx, raw_poly in enumerate(wing_flames):
            poly = [(sgn * y, z) for (y, z) in raw_poly]
            if sgn < 0:
                poly = poly[::-1]
            cy_f = sum(p[0] for p in poly) / len(poly)
            cz_f = sum(p[1] for p in poly) / len(poly)
            bm_fl = make_beveled_relief_yz(
                poly, half_x_edge=0.0032, half_x_center=0.0098 - idx * 0.0008, center_yz=(cy_f, cz_f),
            )
            wb.add(bm_fl, "metal", gold_col, sharp_deg=28.0, tag=f"flame_wing_{idx}")

    # Ornate clawed golden-bronze central heart-bezel framing the hearth-stone crystal!
    hub_poly = [
        (0.0, 0.072), (0.030, 0.084), (0.044, 0.115), (0.030, 0.148),
        (0.0, 0.162), (-0.030, 0.148), (-0.044, 0.115), (-0.030, 0.084),
    ]
    bm_hub = make_beveled_relief_yz(hub_poly, half_x_edge=0.0120, half_x_center=0.0175, center_yz=(0.0, 0.115))
    wb.add(bm_hub, "metal", gold_col, sharp_deg=28.0, tag="heart_bezel")

    # Glowing Amber-Orange Hearth-Stone Crystal inset at the Crossguard Heart (_emissive)!
    bm_heart = make_hearth_cabochon_bm((0.0, 0.0, 0.115), rx=0.0225, ry=0.022, rz=0.030)
    wb.add(
        bm_heart, "emissive",
        make_emissive_core_fn(c_fire_rim, c_fire_core, Vector((0.0, 0.0, 0.115)), 0.034),
        sharp_deg=24.0, tag="hearth_stone",
    )

    # Twin small glowing ember slits flanking the hearth-stone along the flame-wing roots!
    for sgn_x in (-1.0, +1.0):
        for sgn_y in (-1.0, +1.0):
            bm_es = make_beveled_bar_inlay(
                sgn_y * 0.048, 0.112, sgn_y * 0.084, 0.130, 0.0044,
                sgn_x * 0.0072, sgn_x * 0.0135,
            )
            wb.add(
                bm_es, "emissive",
                make_emissive_core_fn(c_fire_rim, c_fire_core, Vector((0.0, sgn_y * 0.066, 0.121)), 0.024),
                sharp_deg=28.0, tag="wing_ember",
            )

    # 4. Broad Two-Handed Burnished-Steel Greatsword Blade (z = +0.10 .. +1.16) + Parrying Lugs!
    def greatsword_profile(z):
        t = max(0.0, min(1.0, (z - 0.10) / (1.16 - 0.10)))
        # Armored ricasso (0.10..0.25) -> broad heroic blade -> heavy chamfered greatsword point!
        if z < 0.24:
            hw = 0.0355
        elif z < 0.27:
            hw = 0.0355 + 0.0055 * smoothstep(0.24, 0.27, z)
        elif t < 0.80:
            tn = (t - 0.16) / 0.64
            hw = 0.0410 * (1.0 - 0.30 * (tn ** 1.12))
        else:
            tp = (t - 0.80) / 0.20
            hw = 0.0287 * (math.cos(tp * math.pi * 0.49) ** 0.88)
        hw = max(0.0020, hw)
        ht = 0.0086 * (1.0 - 0.52 * (t ** 1.15))
        # Deep broad fuller running from parrying lugs (z=0.26) up to z=0.93!
        f_env = smoothstep(0.25, 0.295, z) * smoothstep(0.95, 0.87, z)
        fw = hw * 0.36
        fd = ht * 0.46 * f_env
        return (hw, ht, fw, fd, 0.68, 1.10)

    z_pts = [0.100 + (1.142 - 0.100) * (k / 54.0) for k in range(55)]
    bm_blade = make_blade_bm(z_pts, greatsword_profile, tip_z=1.160)
    wb.add(
        bm_blade, "metal",
        make_blade_color_fn(greatsword_profile, 0.10, 1.16, c_fuller, c_steel_mid, c_steel_hi,
                            col_ricasso=c_steel_dk, ricasso_end=0.25),
        sharp_deg=26.0, tag="blade",
    )

    # Sculpted Golden-Bronze Flame Parrying Lugs (Parierhaken) at z = 0.245 .. 0.295!
    for sgn in (-1.0, +1.0):
        lug_poly = [
            (sgn * 0.030, 0.236),
            (sgn * 0.056, 0.258),
            (sgn * 0.064, 0.296),
            (sgn * 0.044, 0.282),
            (sgn * 0.032, 0.276),
        ]
        if sgn < 0:
            lug_poly = lug_poly[::-1]
        bm_lug = make_beveled_relief_yz(lug_poly, half_x_edge=0.0038, half_x_center=0.0095,
                                        center_yz=(sgn * 0.044, 0.268))
        wb.add(bm_lug, "metal", gold_col, sharp_deg=28.0, tag="parrying_lug")

    # 5. Glowing Amber-Gold Hearth Runes running up the Center Fuller (_emissive) — 7 Sacred Hearths!
    def hearth_rune_col(co: Vector, nrm: Vector):
        c_core = 1.0 - smoothstep(0.0, 0.009, abs(co.y))
        grad = 0.90 + 0.10 * smoothstep(0.28, 0.90, co.z)
        return scale_rgb(lerp_rgb(c_fire_rim, c_fire_core, 0.30 + 0.62 * c_core), grad)

    for sgn in (-1.0, +1.0):
        # Continuous slender molten-amber vein threading through all 7 hearth glyphs (z = 0.28 .. 0.91)
        rv_pts = []
        rv_rad = []
        for k in range(34):
            z = 0.280 + (0.910 - 0.280) * (k / 33.0)
            hw, ht, fw, fd, _, _ = greatsword_profile(z)
            x_floor = max(ht * 0.20, ht - fd)
            end_tap = smoothstep(0.280, 0.320, z) * smoothstep(0.910, 0.855, z)
            w_v = max(0.0012, fw * 0.28 * (0.45 + 0.55 * end_tap))
            rv_pts.append(Vector((sgn * (x_floor + 0.0006), 0.0, z)))
            rv_rad.append((0.0012, w_v))
        bm_rv = make_swept_tube_bm(
            rv_pts, rv_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
            tip_start=(sgn * 0.0045, 0.0, 0.264), tip_end=(sgn * 0.0035, 0.0, 0.928),
        )
        wb.add(bm_rv, "emissive", hearth_rune_col, sharp_deg=28.0, tag="hearth_vein")

        # 7 distinct glowing Cathar flame-hearth runes evenly spaced along the fuller!
        for idx in range(7):
            zr = 0.325 + idx * 0.090
            hw, ht, fw, fd, _, _ = greatsword_profile(zr)
            x_floor = max(ht * 0.20, ht - fd)
            xi = sgn * (x_floor - 0.0004)
            xo = sgn * (x_floor + 0.0026)
            rw = min(fw * 0.82, 0.0098)

            # Flame-diamond core glyph
            bm_rd = make_diamond_inlay(0.0, zr, rw * 0.78, 0.0155, xi, xo)
            wb.add(bm_rd, "emissive", hearth_rune_col, sharp_deg=26.0, tag="hearth_glyph")
            # Twin angled hearth-flame horns embracing each rune (cleanly stepped 0.25mm below glyph peak!)
            xo_h = sgn * (x_floor + 0.00235)
            bm_h1 = make_beveled_bar_inlay(-rw, zr - 0.010, -rw * 0.35, zr + 0.012, 0.0028, xi, xo_h)
            bm_h2 = make_beveled_bar_inlay( rw, zr - 0.010,  rw * 0.35, zr + 0.012, 0.0028, xi, xo_h)
            wb.add(bm_h1, "emissive", hearth_rune_col, sharp_deg=26.0, tag="hearth_horn1")
            wb.add(bm_h2, "emissive", hearth_rune_col, sharp_deg=26.0, tag="hearth_horn2")

    return wb


# =============================================================================
# WEAPON 5: Valfoix Twin Dirks (gear_wpn_twin_dirks.glb)
# =============================================================================

def build_twin_dirks():
    wb = WeaponBuilder("gear_wpn_twin_dirks", "VALFOIX TWIN DIRK")

    # Palette — oiled dark rogue leather, tarnished antique brass, blackened razor steel
    c_leather_dk = hex_rgb("#1B1410")
    c_leather_lt = hex_rgb("#3C2D24")
    c_brass_dk   = hex_rgb("#5A451C")
    c_brass_mid  = hex_rgb("#A6843E")
    c_brass_hi   = hex_rgb("#DFBE6E")
    c_blk_fuller = hex_rgb("#1E2229")
    c_blk_flat   = hex_rgb("#3F4754")
    c_blk_edge   = hex_rgb("#9EA8B8")

    brass_col = make_metal_shade_fn(c_brass_dk, c_brass_mid, c_brass_hi, 0.055, 0.05)

    # 1. Dark leather grip (z = -0.090 .. +0.050)
    def grip_rx(t):
        return 0.0102 + 0.0022 * math.sin(t * math.pi)

    def grip_ry(t):
        return 0.0138 + 0.0032 * math.sin(t * math.pi)

    bm_grip = make_wrapped_grip_bm(-0.090, 0.050, grip_rx, grip_ry, n_wraps=8.0, rib_amp=0.0010, helical=True, z_steps=38)
    wb.add(bm_grip, "matte", make_grip_color_fn(-0.090, 0.050, 8.0, c_leather_dk, c_leather_lt, True),
           sharp_deg=60.0, tag="grip")

    # 2. Tarnished brass pommel cap (z = -0.114 .. -0.086) + small iron tang peen
    bm_pom = make_lathe_bm([
        (-0.110, 0.0075, 0.0095),
        (-0.104, 0.0138, 0.0180),
        (-0.094, 0.0145, 0.0190),
        (-0.086, 0.0112, 0.0150),
    ], segs=10, phase=math.pi / 10.0, tip_bottom=(0.0, 0.0, -0.116))
    wb.add(bm_pom, "metal", make_metal_shade_fn(c_brass_dk, c_brass_mid, c_brass_hi, -0.100, 0.025),
           sharp_deg=30.0, tag="pommel")

    # Subtle brass grip throat collar
    bm_col = make_lathe_bm([
        (0.044, 0.0114, 0.0152),
        (0.049, 0.0132, 0.0178),
        (0.056, 0.0130, 0.0175),
    ], segs=12)
    wb.add(bm_col, "metal", brass_col, sharp_deg=34.0, tag="throat_collar")

    # 3. Slightly upturned curved tarnished brass guard (width = 0.128, y in [-0.064, +0.064], z = +0.056)
    dg_pts = []
    dg_rad = []
    n_dg = 20
    for i in range(n_dg + 1):
        u = -1.0 + 2.0 * i / n_dg
        au = abs(u)
        y = u * 0.064
        # Crisp upturned blade-catching curve!
        z = 0.056 + 0.026 * (au ** 1.95)
        hub = 1.0 + 0.28 * (1.0 - smoothstep(0.0, 0.30, au))
        tip = 1.0 + 0.25 * smoothstep(0.75, 0.94, au) - 0.20 * smoothstep(0.94, 1.0, au)
        ru = 0.0085 * hub * (1.0 - 0.22 * au)
        rv = 0.0082 * hub * tip
        dg_pts.append(Vector((0.0, y, z)))
        dg_rad.append((ru, rv))

    bm_dg = make_swept_tube_bm(
        dg_pts, dg_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
        tip_start=(0.0, -0.068, 0.086), tip_end=(0.0, 0.068, 0.086),
    )
    wb.add(bm_dg, "metal", brass_col, sharp_deg=32.0, tag="guard")

    # Sculpted brass habaki / blade-collar hugging the blackened steel ricasso
    bm_hab = make_lathe_bm([
        (0.055, 0.0095, 0.0205),
        (0.062, 0.0098, 0.0215),
        (0.072, 0.0082, 0.0195),
    ], segs=12)
    wb.add(bm_hab, "metal", brass_col, sharp_deg=32.0, tag="habaki")

    # 4. Blackened-steel tapered thrusting blade (z = +0.060 .. +0.470)
    def dirk_blade_profile(z):
        t = max(0.0, min(1.0, (z - 0.060) / (0.470 - 0.060)))
        # Aggressive straight-to-subtle-concave medieval thrusting dirk taper with subtle choil
        choil = -0.0022 * math.exp(-((t - 0.055) / 0.025) ** 2)
        hw = 0.0185 * ((1.0 - t) ** 0.92) + choil
        hw = max(0.0012, hw)
        ht = 0.0052 * (1.0 - 0.58 * (t ** 1.10))
        # Crisp short assassin blood-groove fuller (z = 0.088 .. 0.265) -> needle diamond ridge!
        f_env = smoothstep(0.082, 0.112, z) * smoothstep(0.275, 0.225, z)
        fw = hw * 0.34
        fd = ht * 0.44 * f_env
        return (hw, ht, fw, fd, 0.65, 1.15)

    z_pts = [0.060 + (0.460 - 0.060) * (k / 36.0) for k in range(37)]
    bm_blade = make_blade_bm(z_pts, dirk_blade_profile, tip_z=0.470)
    wb.add(
        bm_blade, "metal",
        make_blade_color_fn(dirk_blade_profile, 0.060, 0.470, c_blk_fuller, c_blk_flat, c_blk_edge),
        sharp_deg=26.0, tag="blade",
    )

    return wb


# =============================================================================
# WEAPON 6: Bailiff's Shadow-Dirks (gear_wpn_nightshade_stiletto.glb)
# =============================================================================

def build_nightshade_stiletto():
    wb = WeaponBuilder("gear_wpn_nightshade_stiletto", "SHADOW STILETTO")

    # Palette — charcoal silk, gilded dark iron, knapped obsidian steel, glowing nightshade amethyst
    c_silk_dk   = hex_rgb("#16151C")
    c_silk_lt   = hex_rgb("#353244")
    c_diron_dk  = hex_rgb("#22212A")
    c_diron_mid = hex_rgb("#464556")
    c_diron_hi  = hex_rgb("#7C7A92")
    c_gold_dk   = hex_rgb("#7A5318")
    c_gold_mid  = hex_rgb("#C9983A")
    c_gold_hi   = hex_rgb("#F7D47A")
    c_obs_ful   = hex_rgb("#14111E")
    c_obs_flat  = hex_rgb("#2B253A")
    c_obs_edge  = hex_rgb("#796B96")
    c_am_rim    = hex_rgb("#7218CC")
    c_am_core   = hex_rgb("#E5A8FF")

    diron_col = make_metal_shade_fn(c_diron_dk, c_diron_mid, c_diron_hi, 0.06, 0.06)
    gilt_col  = make_metal_shade_fn(c_gold_dk, c_gold_mid, c_gold_hi, 0.06, 0.06)

    # 1. Charcoal silk-wrapped slender grip (z = -0.088 .. +0.055)
    def grip_rx(t):
        return 0.0094 + 0.0018 * math.sin(t * math.pi)

    def grip_ry(t):
        return 0.0124 + 0.0024 * math.sin(t * math.pi)

    bm_grip = make_wrapped_grip_bm(-0.088, 0.055, grip_rx, grip_ry, n_wraps=12.0, rib_amp=0.0008, helical=True, z_steps=44)
    wb.add(bm_grip, "matte", make_grip_color_fn(-0.088, 0.055, 12.0, c_silk_dk, c_silk_lt, True),
           sharp_deg=55.0, tag="grip")

    # Fine gilded wire accent spiraling gently over the charcoal silk!
    bm_gw = make_wire_helix_bm(-0.084, 0.050, grip_rx, grip_ry, turns=4.0, wire_r=0.0012, proud_offset=0.0007, steps=60)
    wb.add(bm_gw, "metal", gilt_col, sharp_deg=55.0, tag="silk_gilt_wire")

    # Gilded dark-iron collars framing grip ends
    for tag, z0, z1, c_fn in [
        ("ferrule_bot", -0.095, -0.083, diron_col),
        ("ferrule_top",  0.048,  0.060, diron_col),
        ("gilt_ring_b", -0.090, -0.085, gilt_col),
        ("gilt_ring_t",  0.051,  0.056, gilt_col),
    ]:
        sc = 1.12 if "gilt" in tag else 1.0
        bm_f = make_lathe_bm([
            (z0, 0.0108 * sc, 0.0142 * sc),
            ((z0 + z1) * 0.5, 0.0122 * sc, 0.0162 * sc),
            (z1, 0.0108 * sc, 0.0142 * sc),
        ], segs=12)
        wb.add(bm_f, "metal", c_fn, sharp_deg=32.0, tag=tag)

    # 2. Violet Crystal Pommel (_emissive) clutched in a 4-pronged Gilded Dark-Iron Talon Cage!
    bm_pcry = make_faceted_gem_bm((0.0, 0.0, -0.112), rx=0.0115, ry=0.0135, rz=0.024, segs=6)
    wb.add(
        bm_pcry, "emissive",
        make_emissive_core_fn(c_am_rim, c_am_core, Vector((0.0, 0.0, -0.112)), 0.025),
        sharp_deg=24.0, tag="pommel_crystal",
    )

    # 4 curving gilded dark-iron claws gripping the violet crystal prism
    for i in range(4):
        ang = math.pi * 0.25 + i * math.pi * 0.5
        ca, sa = math.cos(ang), math.sin(ang)
        claw_pts = [
            Vector((ca * 0.0105, sa * 0.0135, -0.089)),
            Vector((ca * 0.0135, sa * 0.0165, -0.104)),
            Vector((ca * 0.0122, sa * 0.0148, -0.118)),
            Vector((ca * 0.0080, sa * 0.0098, -0.125)),
        ]
        claw_rad = [(0.0026, 0.0024), (0.0024, 0.0022), (0.0018, 0.0018), (0.0009, 0.0009)]
        bm_cl = make_swept_tube_bm(claw_pts, claw_rad, shape="diamond",
                                   tip_end=(ca * 0.0060, sa * 0.0072, -0.128))
        wb.add(bm_cl, "metal", diron_col, sharp_deg=30.0, tag=f"pom_claw_{i}")

    # 3. Gilded-Dark-Iron Curved Serpent Quillons (sinuous twin-viper S-guard, width = 0.148)!
    # Forward viper (-Y) coils gracefully up toward the blade; rear viper (+Y) sweeps in an opposing
    # venomous S-curve, both terminating in faceted sculpted serpent heads with gilded neck bands!
    for idx, sgn in enumerate((-1.0, +1.0)):
        s_pts = []
        s_rad = []
        n_s = 20
        for k in range(n_s + 1):
            t = k / n_s
            y = sgn * (0.008 + 0.066 * t)
            # Dramatic sinuous viper S-arch: forward (-Y) strikes up toward blade, rear (+Y) curls down-then-up!
            if sgn < 0:
                z = 0.060 + 0.038 * (t ** 1.45) - 0.012 * math.sin(t * math.pi * 1.35)
                x = 0.0035 * math.sin(t * math.pi * 1.5)
            else:
                z = 0.060 - 0.022 * math.sin(t * math.pi * 0.95) + 0.016 * (t ** 2.2)
                x = -0.0035 * math.sin(t * math.pi * 1.5)
            # Taper sleekly along serpent body, then flare into sculpted angular viper head at t ~ 0.85!
            head_swell = 1.0 + 0.65 * math.exp(-((t - 0.86) / 0.10) ** 2)
            taper = (1.0 - 0.35 * t) * head_swell
            ru = 0.0068 * taper
            rv = 0.0074 * taper
            s_pts.append(Vector((x, y, z)))
            s_rad.append((ru, rv))

        tip_p = s_pts[-1] + (s_pts[-1] - s_pts[-2]).normalized() * 0.010
        bm_serp = make_swept_tube_bm(s_pts, s_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)), tip_end=tip_p)
        wb.add(bm_serp, "metal", diron_col, sharp_deg=30.0, tag=f"serpent_{idx}")

        # Gilded gold neck-scale collar bands along each serpent quillon!
        for k_band in (6, 12, 16):
            p0 = s_pts[k_band - 1]
            p1 = s_pts[k_band]
            p2 = s_pts[k_band + 1]
            ru_b, rv_b = s_rad[k_band]
            bm_sb = make_swept_tube_bm(
                [p0, p1, p2],
                [(ru_b + 0.0014, rv_b + 0.0014), (ru_b + 0.0020, rv_b + 0.0020), (ru_b + 0.0014, rv_b + 0.0014)],
                shape="oct", init_up=Vector((1.0, 0.0, 0.0)),
            )
            wb.add(bm_sb, "metal", gilt_col, sharp_deg=34.0, tag=f"serp_gilt_{idx}_{k_band}")

    # Central dark-iron collar & gilded spider/thorn crest hugging blade base
    hub_poly = [
        (0.0, 0.048), (0.018, 0.058), (0.022, 0.074), (0.012, 0.092),
        (0.0, 0.102), (-0.012, 0.092), (-0.022, 0.074), (-0.018, 0.058),
    ]
    bm_hub = make_beveled_relief_yz(hub_poly, half_x_edge=0.0080, half_x_center=0.0125, center_yz=(0.0, 0.068))
    wb.add(bm_hub, "metal", diron_col, sharp_deg=28.0, tag="guard_hub")

    wb.add_both_sides(
        lambda sgn: make_diamond_inlay(0.0, 0.068, 0.0075, 0.0115, sgn * 0.0095, sgn * 0.0145),
        "emissive", make_emissive_core_fn(c_am_rim, c_am_core, Vector((0.0, 0.0, 0.068)), 0.015),
        sharp_deg=26.0, tag="guard_amethyst",
    )

    # 4. Obsidian-Black Fluted Needle-Taper Stiletto Blade (z = +0.062 .. +0.500)
    def stiletto_profile(z):
        t = max(0.0, min(1.0, (z - 0.062) / (0.500 - 0.062)))
        # Razor-sleek stiletto needle with subtle wicked barb shoulder near ricasso (t ~ 0.11)!
        barb = 0.0038 * math.exp(-((t - 0.11) / 0.028) ** 2)
        hw = 0.0168 * ((1.0 - t) ** 1.05) + barb
        hw = max(0.0010, hw)
        ht = 0.0056 * (1.0 - 0.62 * (t ** 1.08))
        # Deep stiletto central flute running almost the full length (z = 0.088 .. 0.43)!
        f_env = smoothstep(0.082, 0.112, z) * smoothstep(0.440, 0.385, z)
        fw = hw * 0.38
        fd = ht * 0.50 * f_env
        return (hw, ht, fw, fd, 0.66, 1.18)

    z_pts = [0.062 + (0.490 - 0.062) * (k / 44.0) for k in range(45)]
    bm_blade = make_blade_bm(z_pts, stiletto_profile, tip_z=0.500)
    wb.add(
        bm_blade, "metal",
        make_blade_color_fn(stiletto_profile, 0.062, 0.500, c_obs_ful, c_obs_flat, c_obs_edge),
        sharp_deg=24.0, tag="blade",
    )

    # 5. Glowing Amethyst-Violet Poisoned Fuller & Edge Veins (_emissive)!
    def venom_col(co: Vector, nrm: Vector):
        tz = max(0.0, min(1.0, (co.z - 0.09) / 0.34))
        core = 1.0 - smoothstep(0.0, 0.0045, abs(co.y))
        pulse = 0.84 + 0.16 * math.sin(co.z * 48.0)
        return scale_rgb(lerp_rgb(c_am_rim, c_am_core, 0.25 + 0.55 * core + 0.18 * tz), pulse)

    for sgn_x in (-1.0, +1.0):
        # Central venomous amethyst fuller channel (z = 0.105 .. 0.425)
        fv_pts = []
        fv_rad = []
        for k in range(28):
            z = 0.105 + (0.425 - 0.105) * (k / 27.0)
            hw, ht, fw, fd, _, _ = stiletto_profile(z)
            x_floor = max(ht * 0.20, ht - fd)
            ef = smoothstep(0.105, 0.135, z) * smoothstep(0.425, 0.380, z)
            w_v = max(0.0007, fw * 0.40 * (0.40 + 0.60 * ef))
            fv_pts.append(Vector((sgn_x * (x_floor + 0.0004), 0.0, z)))
            fv_rad.append((0.0010, w_v))
        bm_fv = make_swept_tube_bm(
            fv_pts, fv_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)),
            tip_start=(sgn_x * 0.0032, 0.0, 0.095), tip_end=(sgn_x * 0.0018, 0.0, 0.440),
        )
        wb.add(bm_fv, "emissive", venom_col, sharp_deg=28.0, tag="venom_fuller")

        # Twin razor-thin glowing poisoned edge-vein filaments hugging the exact beveled obsidian shoulder!
        for sgn_y in (-1.0, +1.0):
            ev_pts = []
            ev_rad = []
            for k in range(22):
                z = 0.135 + (0.385 - 0.135) * (k / 21.0)
                hw, ht, fw, fd, bw_r, _ = stiletto_profile(z)
                y_sh = sgn_y * (hw * bw_r)
                x_sh = blade_surface_x(stiletto_profile, z, y_sh)
                ef = smoothstep(0.135, 0.165, z) * smoothstep(0.385, 0.345, z)
                r_fil = 0.00080 * (0.45 + 0.55 * ef)
                ev_pts.append(Vector((sgn_x * (x_sh + 0.00035), y_sh, z)))
                ev_rad.append((r_fil, r_fil * 0.95))
            bm_ev = make_swept_tube_bm(ev_pts, ev_rad, shape="diamond", init_up=Vector((1.0, 0.0, 0.0)))
            wb.add(bm_ev, "emissive", venom_col, sharp_deg=32.0, tag="venom_edge")

    return wb


# =============================================================================
# Studio Showcase 3x2 QA Contact Sheet Renderer (Pure Blender 5.2 + NumPy)
# =============================================================================

# Compact 5x7 uppercase bitmap pixel font for crisp QA tile labels (zero PIL dependency!)
_FONT_5X7 = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
    ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def _draw_label_banner(tile_rgb: np.ndarray, text: str):
    """Overlay a clean dark armory caption bar & golden frame border on a 320x320 tile."""
    h, w, _ = tile_rgb.shape
    # Subtle dark translucent bottom caption strip
    bar_h = 26
    tile_rgb[h - bar_h:, :, :] = (tile_rgb[h - bar_h:, :, :].astype(np.float32) * 0.25 + 14.0).astype(np.uint8)
    # 1px warm bronze top hairline on caption strip & 1px outer border
    tile_rgb[h - bar_h, :, :] = (92, 74, 48)
    tile_rgb[0, :, :] = (64, 58, 52)
    tile_rgb[-1, :, :] = (64, 58, 52)
    tile_rgb[:, 0, :] = (64, 58, 52)
    tile_rgb[:, -1, :] = (64, 58, 52)

    txt = text.upper()
    scale = 2
    char_w = 6 * scale
    total_w = len(txt) * char_w - scale
    if total_w > w - 12:
        scale = 1
        char_w = 6
        total_w = len(txt) * char_w - 1

    x0 = max(6, (w - total_w) // 2)
    y0 = h - bar_h + (bar_h - 7 * scale) // 2
    col = (238, 224, 196)
    for ci, ch in enumerate(txt):
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        gx = x0 + ci * char_w
        for r, row_s in enumerate(glyph):
            for c, bit in enumerate(row_s):
                if bit == "1":
                    py0 = y0 + r * scale
                    px0 = gx + c * scale
                    tile_rgb[py0:py0 + scale, px0:px0 + scale] = col


def render_weapon_tile(objs, label: str, tmp_dir: str, idx: int, tile_size: int = 320) -> np.ndarray:
    """
    Pose the already-exported weapon at a heroic 3/4 diagonal showcase angle inside a clean
    studio lighting rig and render a crisp 320x320 RGB NumPy tile using Blender 5.2 Eevee!
    """
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = tile_size
    scene.render.resolution_y = tile_size
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
    scene.view_settings.exposure = 0.35

    # Studio environment world with soft metallic reflection gradient so steel/silver/obsidian gleam!
    world = bpy.data.worlds.new("GearStudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out_w = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.05
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    madd = nt.nodes.new("ShaderNodeMath")
    madd.operation = "MULTIPLY_ADD"
    madd.inputs[1].default_value = 0.5
    madd.inputs[2].default_value = 0.5
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.045, 0.048, 0.068, 1.0)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (0.145, 0.155, 0.195, 1.0)
    mid_el = ramp.color_ramp.elements.new(0.50)
    mid_el.color = (0.19, 0.185, 0.22, 1.0)
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], madd.inputs[0])
    nt.links.new(madd.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out_w.inputs["Surface"])

    # Compute original center & height before showcase rotation
    mn0, mx0, _ = measure_scene_bounds(objs)
    c0 = (mn0 + mx0) * 0.5
    orig_h = mx0.z - mn0.z

    # Parent weapon to a temporary render turntable Empty (ONLY after GLB export!)
    pivot = bpy.data.objects.new("RenderPivot", None)
    scene.collection.objects.link(pivot)
    pivot.location = c0
    for o in objs:
        o.parent = pivot
        o.location = -c0

    # Heroic 3/4 diagonal orientation:
    # Blade flat starts facing +X, edges ±Y, tip +Z.
    # Rotate +20° around Z (shows broad flat + fuller + leading -Y cutting edge bevel!),
    # and -34° around X (dramatic diagonal presentation filling the square tile cleanly!).
    pivot.rotation_euler = Euler((math.radians(-34.0), math.radians(6.0), math.radians(20.0)), "XYZ")
    bpy.context.view_layer.update()

    # Measure exact world-space projected extents in Y (camera horiz) & Z (camera vert)
    mn, mx, _ = measure_scene_bounds(objs)
    center = (mn + mx) * 0.5
    ext = mx - mn
    span_yz = max(ext.y, ext.z, 0.25)

    # Studio 4-point armory lighting scaled smoothly to weapon size
    s_l = max(0.85, span_yz * 1.45)
    lights = [
        ("Key",    95.0 * s_l * s_l, (1.00, 0.94, 0.84), ( 2.2 * s_l, -1.4 * s_l,  1.6 * s_l), 1.8 * s_l),
        ("Fill",   52.0 * s_l * s_l, (0.72, 0.85, 1.00), ( 1.8 * s_l,  1.9 * s_l,  0.5 * s_l), 2.2 * s_l),
        ("Rim",    85.0 * s_l * s_l, (1.00, 0.84, 0.62), (-1.4 * s_l, -1.8 * s_l,  1.8 * s_l), 1.6 * s_l),
        ("Bounce", 26.0 * s_l * s_l, (0.86, 0.82, 0.78), ( 1.2 * s_l,  0.2 * s_l, -2.0 * s_l), 2.0 * s_l),
    ]
    for lname, energy, col, offset, lsize in lights:
        ld = bpy.data.lights.new(lname, type="AREA")
        ld.energy = energy
        ld.color = col
        ld.size = lsize
        lo = bpy.data.objects.new(lname, ld)
        scene.collection.objects.link(lo)
        lo.location = center + Vector(offset)
        lo.rotation_euler = (center - lo.location).normalized().to_track_quat("-Z", "Y").to_euler()

    # Studio camera placed on +X looking cleanly toward center (shifted slightly down for caption bar)
    cam_d = bpy.data.cameras.new("StudioCam")
    cam_d.lens = 52.0
    cam_d.clip_start = 0.01
    cam_d.clip_end = 100.0
    cam_o = bpy.data.objects.new("StudioCam", cam_d)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o

    # Sensor 36mm square -> half_fov_tan = 18 / 52
    half_tan = 18.0 / cam_d.lens
    dist = (span_yz * 0.5 / half_tan) * 1.24 + ext.x * 0.55
    aim = Vector((center.x, center.y, center.z - span_yz * 0.045))
    cam_o.location = Vector((center.x + dist, aim.y, aim.z))
    cam_o.rotation_euler = (aim - cam_o.location).normalized().to_track_quat("-Z", "Y").to_euler()

    fp = os.path.join(tmp_dir, f"tile_{idx:02d}.png")
    scene.render.filepath = fp
    bpy.ops.render.render(write_still=True)

    img = bpy.data.images.load(fp, check_existing=False)
    px = np.empty(tile_size * tile_size * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    rgb = np.flipud((np.clip(px.reshape((tile_size, tile_size, 4))[:, :, :3], 0.0, 1.0) * 255.0).astype(np.uint8))

    _draw_label_banner(rgb, f"{label} ({orig_h:.2f}M)")
    return rgb


# =============================================================================
# Main Batch Execution
# =============================================================================

WEAPONS = [
    build_foix_broadsword,
    build_tempered_longsword,
    build_silver_blade,
    build_cathar_greatsword,
    build_twin_dirks,
    build_nightshade_stiletto,
]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(QA_SHEET_PATH), exist_ok=True)
    tmp_dir = tempfile.mkdtemp(prefix="mont_gear_melee_qa_")

    tile_size = 320
    cols, rows = 3, 2
    canvas = np.zeros((rows * tile_size, cols * tile_size, 3), dtype=np.uint8)
    exported = []

    try:
        for idx, builder_fn in enumerate(WEAPONS):
            clear_scene()
            wb = builder_fn()
            objs = wb.merge()
            out_path, _, _, _ = export_gear_glb(wb.stem, objs)
            exported.append(out_path)

            # Render clean 320x320 showcase tile while weapon is live in Blender
            tile_rgb = render_weapon_tile(objs, wb.display_name, tmp_dir, idx, tile_size=tile_size)
            r = idx // cols
            c = idx % cols
            canvas[r * tile_size:(r + 1) * tile_size, c * tile_size:(c + 1) * tile_size] = tile_rgb

        _write_png_u8(QA_SHEET_PATH, canvas)
        print(f"RENDERED_QA_SHEET: {QA_SHEET_PATH} ({canvas.shape[1]}x{canvas.shape[0]})")
        print(f"DONE: Exported {len(exported)} melee weapon GLBs cleanly.")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
