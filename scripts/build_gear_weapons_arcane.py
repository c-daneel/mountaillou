"""
MONTAILLOU: THE SEVEN HEARTHS — Arcane & Sacred Weapons Sculptor (Blender 5.2.1)
================================================================================
Sculpts and exports all 7 staves, bows & sacred monstrances/censers as
Draco-compressed, vertex-colored glTF 2.0 (.glb) assets into:
    D:\\Montaillou\\models\\gear\\

And renders a 4x2 studio showcase QA contact sheet (320x320 per cell) into:
    C:\\Users\\sicky\\.gemini\\antigravity\\brain\\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\\scratch\\gear_qa\\qa_weapons_arcane.png

Canonical Gear Coordinate System (Blender Z-up -> glTF Y-up via export_yup=True):
  * Origin (0, 0, 0) = exact center of the hero's gripping palm
  * +Z = UP (weapon height / finial / upper limb -> +Y in Three.js)
  * -Y = FORWARD (aim / bow belly / arrow tip / monstrance front / censer arch -> +Z in Three.js)
  * +X = CHARACTER LEFT (+X in Three.js)

Exported Assets:
  1. gear_wpn_lantern_staff.glb      — Toulouse Lantern Stave (~1.72m)
  2. gear_wpn_ley_crystal_rod.glb    — Lantern of the First Hearth (~1.78m)
  3. gear_wpn_yew_longbow.glb        — Pyrenean Yew Longbow (~1.30m)
  4. gear_wpn_recurve_horn_bow.glb   — Yew Bow of the High Crag (~1.34m)
  5. gear_wpn_sun_monstrance.glb     — Sainte-Croix Monstrance (~0.72m)
  6. gear_wpn_abbey_censer_flail.glb — Bell-Bronze Monstrance (~0.84m)
  7. gear_wpn_penitent_censer.glb    — Penitent's Warm Censer (~0.78m)
"""

import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

SCRIPTS_DIR = r"D:\Montaillou\scripts"
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

from char_rig_core import _write_png_u8

GEAR_OUT_DIR = r"D:\Montaillou\models\gear"
QA_OUT_PATH = (
    r"C:\Users\sicky\.gemini\antigravity\brain"
    r"\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\gear_qa\qa_weapons_arcane.png"
)

os.makedirs(GEAR_OUT_DIR, exist_ok=True)
os.makedirs(os.path.dirname(QA_OUT_PATH), exist_ok=True)


# ==============================================================================
# COLOR & PROCEDURAL SHADING HELPERS (Linear Space for BYTE_COLOR CORNER "Col")
# ==============================================================================

def _srgb_chan_to_lin(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(hex_rgb: int):
    r = ((hex_rgb >> 16) & 255) / 255.0
    g = ((hex_rgb >> 8) & 255) / 255.0
    b = (hex_rgb & 255) / 255.0
    return (_srgb_chan_to_lin(r), _srgb_chan_to_lin(g), _srgb_chan_to_lin(b))


def mix3(a, b, t: float):
    t = max(0.0, min(1.0, float(t)))
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def scale3(c, s: float):
    return (
        max(0.0, min(1.0, c[0] * s)),
        max(0.0, min(1.0, c[1] * s)),
        max(0.0, min(1.0, c[2] * s)),
    )


def _trig_noise(co: Vector, freq: float, seed: float = 0.0) -> float:
    x = co.x * freq + seed * 1.73
    y = co.y * freq + seed * 2.41
    z = co.z * freq + seed * 3.19
    v = (
        0.50 * math.sin(x * 1.3 + math.cos(y * 1.7 + z * 0.9))
        + 0.32 * math.cos(z * 2.1 - math.sin(x * 1.9 + y * 1.4))
        + 0.18 * math.sin((x + y + z) * 3.1)
    )
    return v  # approx [-1, 1]


def make_painter(
    base_hex: int,
    dark_hex: int = None,
    hi_hex: int = None,
    ao_amt: float = 0.22,
    grain_freq: float = 18.0,
    grain_amp: float = 0.08,
    z_grad: tuple = None,
    seed: float = 1.0,
):
    """
    Returns a vertex color function fn(co, v_norm, f_norm) -> linear (r, g, b, 1.0).
    z_grad: optional (z_lo, z_hi, col_lo_hex, col_hi_hex, blend_amt).
    """
    c_base = hex_lin(base_hex)
    c_dark = hex_lin(dark_hex) if dark_hex is not None else scale3(c_base, 0.56)
    c_hi = hex_lin(hi_hex) if hi_hex is not None else mix3(c_base, (1.0, 0.98, 0.94), 0.26)
    z_lo_c = hex_lin(z_grad[2]) if z_grad else None
    z_hi_c = hex_lin(z_grad[3]) if z_grad else None

    def _paint(co: Vector, v_norm: Vector, f_norm: Vector):
        # Directional baked skylight / crevice contrast
        up_dot = max(-1.0, min(1.0, v_norm.z * 0.78 - v_norm.y * 0.28 + v_norm.x * 0.15))
        t_lit = 0.5 + 0.5 * up_dot
        if t_lit < 0.5:
            col = mix3(c_dark, c_base, (t_lit / 0.5) ** 0.85)
        else:
            col = mix3(c_base, c_hi, ((t_lit - 0.5) / 0.5) * 0.65)

        if z_grad is not None:
            z0, z1, _, _, amt = z_grad
            tz = max(0.0, min(1.0, (co.z - z0) / max(1e-5, z1 - z0)))
            col = mix3(col, mix3(z_lo_c, z_hi_c, tz), amt)

        if grain_amp > 0.0:
            n = _trig_noise(co, grain_freq, seed)
            col = scale3(col, 1.0 + n * grain_amp)

        # Gentle downward AO grounding
        ao = 1.0 - ao_amt * (1.0 - max(0.0, (v_norm.z + 1.0) * 0.5))
        col = scale3(col, ao)
        return (col[0], col[1], col[2], 1.0)

    return _paint


def make_wood_painter(
    base_hex: int,
    groove_hex: int,
    hi_hex: int,
    ring_freq: float = 55.0,
    z_stretch: float = 0.18,
    seed: float = 2.0,
):
    c_base = hex_lin(base_hex)
    c_groove = hex_lin(groove_hex)
    c_hi = hex_lin(hi_hex)

    def _paint(co: Vector, v_norm: Vector, f_norm: Vector):
        ang = math.atan2(co.y, co.x)
        grain = 0.5 + 0.5 * math.sin(
            ang * 7.0 + co.z * ring_freq * z_stretch + 1.4 * _trig_noise(co, 16.0, seed)
        )
        col = mix3(c_groove, c_base, 0.35 + 0.65 * grain)
        lit = 0.5 + 0.5 * max(-1.0, min(1.0, v_norm.z * 0.65 - v_norm.y * 0.35))
        col = mix3(col, c_hi, max(0.0, lit - 0.55) * 0.60)
        return (col[0], col[1], col[2], 1.0)

    return _paint


def make_emissive_radial_painter(
    center: Vector,
    radius: float,
    core_hex: int,
    mid_hex: int,
    edge_hex: int,
    z_scale: float = 1.0,
):
    c_core = hex_lin(core_hex)
    c_mid = hex_lin(mid_hex)
    c_edge = hex_lin(edge_hex)

    def _paint(co: Vector, v_norm: Vector, f_norm: Vector):
        d = Vector((co.x - center.x, co.y - center.y, (co.z - center.z) * z_scale)).length
        t = max(0.0, min(1.0, d / max(1e-5, radius)))
        if t < 0.48:
            col = mix3(c_core, c_mid, t / 0.48)
        else:
            col = mix3(c_mid, c_edge, (t - 0.48) / 0.52)
        # Subtle facet shimmer
        shimmer = 0.94 + 0.12 * abs(f_norm.dot(Vector((0.35, -0.72, 0.60))))
        col = scale3(col, shimmer)
        return (col[0], col[1], col[2], 1.0)

    return _paint


# ==============================================================================
# SCENE / MATERIAL / EXPORT CORE (Blender 5.2.1 Compatible)
# ==============================================================================

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_vcol_material(name: str, bucket: str):
    """Creates a clean Principled BSDF material wired to BYTE_COLOR 'Col'."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

    if bucket == "metal":
        bsdf.inputs["Metallic"].default_value = 0.85
        bsdf.inputs["Roughness"].default_value = 0.25
    elif bucket == "emissive":
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.26
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 2.4
    else:
        bsdf.inputs["Metallic"].default_value = 0.04
        bsdf.inputs["Roughness"].default_value = 0.72
    return mat


def export_gear_glb(out_path: str):
    """Export active gear meshes as Draco-compressed glTF 2.0 (.glb), Blender 5.2 safe."""
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_generic_quantization=12,
    )


# ==============================================================================
# PROCEDURAL SCULPTING ENGINE (GearMeshBuilder)
# ==============================================================================

class GearMeshBuilder:
    """
    Accumulates sculptural bmesh sub-parts cleanly into 3 PBR buckets:
      * matte
      * metal
      * emissive
    Guarantees consistent outward normals, crisp split-edge bevel shading,
    ZERO Z-fighting, and exact BYTE_COLOR CORNER 'Col' vertex colors.
    """

    def __init__(self, stem: str):
        self.stem = stem
        self.buckets = {
            k: {"verts": [], "faces": [], "smooth": [], "loop_rgba": []}
            for k in ("matte", "metal", "emissive")
        }

    def add_bmesh_part(
        self,
        bucket: str,
        bm: bmesh.types.BMesh,
        color_fn,
        smooth: bool = True,
        smooth_angle_deg: float = 46.0,
        recalc_normals: bool = True,
    ):
        if len(bm.faces) == 0:
            bm.free()
            return

        if recalc_normals:
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))

        # Split hard crease edges on smooth parts so 90-deg rims never shade-bleed
        if smooth and smooth_angle_deg is not None:
            thresh = math.radians(smooth_angle_deg)
            sharp_edges = [
                e for e in bm.edges
                if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp_edges:
                bmesh.ops.split_edges(bm, edges=sharp_edges)

        bm.normal_update()
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()

        b = self.buckets[bucket]
        v_offset = len(b["verts"])
        for v in bm.verts:
            b["verts"].append((v.co.x, v.co.y, v.co.z))

        for f in bm.faces:
            if len(f.verts) < 3 or f.calc_area() <= 1e-11:
                continue
            f_idx = [v_offset + v.index for v in f.verts]
            if len(set(f_idx)) != len(f_idx):
                continue
            fn = f.normal.copy()
            b["faces"].append(f_idx)
            b["smooth"].append(bool(smooth))
            for lp in f.loops:
                vn = lp.vert.normal if smooth else fn
                rgba = color_fn(lp.vert.co, vn, fn)
                b["loop_rgba"].append((
                    max(0.0, min(1.0, float(rgba[0]))),
                    max(0.0, min(1.0, float(rgba[1]))),
                    max(0.0, min(1.0, float(rgba[2]))),
                    1.0,
                ))

        bm.free()

    # ------------------------------------------------------------------
    # Primitive 1: Turned / Fluted Lathe Solid
    # ------------------------------------------------------------------
    def add_lathe(
        self,
        bucket: str,
        profile: list,
        color_fn,
        segs: int = 16,
        flute_n: int = 0,
        flute_amp: float = 0.0,
        flute_phase: float = 0.0,
        offset=(0.0, 0.0, 0.0),
        rot_euler=(0.0, 0.0, 0.0),
        smooth: bool = True,
        smooth_angle_deg: float = 44.0,
        cap_bottom: bool = True,
        cap_top: bool = True,
    ):
        """
        profile: list of (radius, z) tuples ordered bottom -> top.
        Automatically adds clean pole/flat caps for watertight manifold solids.
        """
        bm = bmesh.new()
        xform = Matrix.Translation(Vector(offset)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()

        rings = []
        for r_base, z in profile:
            r_base = max(1e-5, float(r_base))
            ring = []
            for j in range(segs):
                ang = (j / segs) * math.tau
                r = r_base
                if flute_n > 0 and flute_amp != 0.0:
                    r = max(1e-5, r + flute_amp * math.cos(ang * flute_n + flute_phase))
                p = xform @ Vector((r * math.cos(ang), r * math.sin(ang), float(z)))
                ring.append(bm.verts.new(p))
            rings.append(ring)

        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(segs):
                jn = (j + 1) % segs
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

        if cap_bottom and len(rings) > 0:
            z0 = float(profile[0][1])
            c_bot = bm.verts.new(xform @ Vector((0.0, 0.0, z0)))
            r0 = rings[0]
            for j in range(segs):
                jn = (j + 1) % segs
                bm.faces.new((r0[jn], r0[j], c_bot))

        if cap_top and len(rings) > 0:
            z1 = float(profile[-1][1])
            c_top = bm.verts.new(xform @ Vector((0.0, 0.0, z1)))
            r_last = rings[-1]
            for j in range(segs):
                jn = (j + 1) % segs
                bm.faces.new((r_last[j], r_last[jn], c_top))

        self.add_bmesh_part(
            bucket, bm, color_fn, smooth=smooth, smooth_angle_deg=smooth_angle_deg
        )

    # ------------------------------------------------------------------
    # Primitive 2: Swept Tube / Custom Cross-Section Along 3D Polyline
    # ------------------------------------------------------------------
    def add_tube(
        self,
        bucket: str,
        points: list,
        radii,
        color_fn,
        segs: int = 12,
        profile_fn=None,
        up_hint: Vector = None,
        smooth: bool = True,
        smooth_angle_deg: float = 48.0,
        cap_start: bool = True,
        cap_end: bool = True,
        closed: bool = False,
    ):
        """
        Sweeps a circular or custom cross-section profile_fn(angle, t) -> (u_x, u_y)
        along a 3D curve using stable parallel transport (or locked up_hint axis).
        In local cross-section space:
          * u_x runs along N (for YZ curves with up_hint=(1,0,0), N = +X!)
          * u_y runs along B = T x N (in the curve's bending plane!)
        """
        pts = [Vector(p) for p in points]
        n_pts = len(pts)
        if n_pts < 2:
            return

        if callable(radii):
            r_list = [radii(i / max(1, n_pts - 1)) for i in range(n_pts)]
        elif isinstance(radii, (int, float)):
            r_list = [(float(radii), float(radii))] * n_pts
        elif isinstance(radii, tuple) and len(radii) == 2 and isinstance(radii[0], (int, float)) and isinstance(radii[1], (int, float)):
            r_list = [(float(radii[0]), float(radii[1]))] * n_pts
        else:
            r_list = [
                (float(r), float(r)) if isinstance(r, (int, float)) else (float(r[0]), float(r[1]))
                for r in radii
            ]

        # Compute tangents
        tangents = []
        for i in range(n_pts):
            if closed:
                t = pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts]
            elif i == 0:
                t = pts[1] - pts[0]
            elif i == n_pts - 1:
                t = pts[-1] - pts[-2]
            else:
                t = pts[i + 1] - pts[i - 1]
            if t.length < 1e-8:
                t = Vector((0.0, 0.0, 1.0))
            else:
                t.normalize()
            tangents.append(t)

        # Build stable Bishop / locked-hint frames
        normals = []
        binormals = []
        if up_hint is not None:
            uh = up_hint.normalized()
            for t in tangents:
                n = uh - t * uh.dot(t)
                if n.length < 1e-5:
                    fallback = Vector((0.0, 1.0, 0.0)) if abs(t.y) < 0.8 else Vector((0.0, 0.0, 1.0))
                    n = fallback - t * fallback.dot(t)
                n.normalize()
                b = t.cross(n).normalized()
                normals.append(n)
                binormals.append(b)
        else:
            t0 = tangents[0]
            ref = Vector((1.0, 0.0, 0.0)) if abs(t0.x) < 0.85 else Vector((0.0, 1.0, 0.0))
            n_cur = (ref - t0 * ref.dot(t0)).normalized()
            for i, t in enumerate(tangents):
                if i > 0:
                    axis = tangents[i - 1].cross(t)
                    if axis.length > 1e-6:
                        dot = max(-1.0, min(1.0, tangents[i - 1].dot(t)))
                        ang = math.acos(dot)
                        rot = Matrix.Rotation(ang, 3, axis.normalized())
                        n_cur = (rot @ n_cur).normalized()
                    # Re-orthogonalize
                    n_cur = (n_cur - t * n_cur.dot(t)).normalized()
                b_cur = t.cross(n_cur).normalized()
                normals.append(n_cur.copy())
                binormals.append(b_cur)

        bm = bmesh.new()
        rings = []
        for i in range(n_pts):
            t_param = i / max(1, n_pts - 1)
            rx, ry = r_list[i] if isinstance(r_list[i], tuple) else (r_list[i], r_list[i])
            ring = []
            for j in range(segs):
                ang = (j / segs) * math.tau
                if profile_fn is not None:
                    ux, uy = profile_fn(ang, t_param)
                    p = pts[i] + normals[i] * (ux * rx) + binormals[i] * (uy * ry)
                else:
                    p = pts[i] + normals[i] * (math.cos(ang) * rx) + binormals[i] * (math.sin(ang) * ry)
                ring.append(bm.verts.new(p))
            rings.append(ring)

        seg_count = n_pts if closed else (n_pts - 1)
        for i in range(seg_count):
            r0 = rings[i]
            r1 = rings[(i + 1) % n_pts]
            for j in range(segs):
                jn = (j + 1) % segs
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

        if not closed and cap_start:
            c0 = bm.verts.new(pts[0])
            r0 = rings[0]
            for j in range(segs):
                jn = (j + 1) % segs
                bm.faces.new((r0[jn], r0[j], c0))

        if not closed and cap_end:
            c1 = bm.verts.new(pts[-1])
            rl = rings[-1]
            for j in range(segs):
                jn = (j + 1) % segs
                bm.faces.new((rl[j], rl[jn], c1))

        self.add_bmesh_part(
            bucket, bm, color_fn, smooth=smooth, smooth_angle_deg=smooth_angle_deg
        )

    # ------------------------------------------------------------------
    # Primitive 3: Bevelled Metallic Ring / Armillary Hoop / Chain Link
    # ------------------------------------------------------------------
    def add_ring(
        self,
        bucket: str,
        center,
        rx: float,
        ry: float,
        band_w: float,
        band_t: float,
        color_fn,
        segs_u: int = 28,
        rot_euler=(0.0, 0.0, 0.0),
        bevel_oct: bool = True,
        smooth: bool = True,
        smooth_angle_deg: float = 42.0,
    ):
        """
        Closed elliptic or circular bevelled ring lying initially in the XY plane,
        rotated by rot_euler and translated to center.
        band_w = radial width, band_t = axial thickness.
        """
        xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        bm = bmesh.new()

        if bevel_oct:
            # Crisp chamfered rectangular cross-section (8 verts)
            hw = band_w * 0.5
            ht = band_t * 0.5
            bw = hw * 0.62
            bt = ht * 0.62
            sec = [
                (hw, bt), (bw, ht), (-bw, ht), (-hw, bt),
                (-hw, -bt), (-bw, -ht), (bw, -ht), (hw, -bt),
            ]
        else:
            sec = [
                (band_w * 0.5 * math.cos(k * math.tau / 8.0), band_t * 0.5 * math.sin(k * math.tau / 8.0))
                for k in range(8)
            ]

        n_sec = len(sec)
        rings = []
        for i in range(segs_u):
            ang = (i / segs_u) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            cx = rx * ca
            cy = ry * sa
            # Outward radial unit vector for ellipse
            rad = Vector((ca / max(1e-5, rx), sa / max(1e-5, ry), 0.0)).normalized()
            ring = []
            for dr, dz in sec:
                p_loc = Vector((cx + rad.x * dr, cy + rad.y * dr, dz))
                ring.append(bm.verts.new(xform @ p_loc))
            rings.append(ring)

        for i in range(segs_u):
            r0 = rings[i]
            r1 = rings[(i + 1) % segs_u]
            for j in range(n_sec):
                jn = (j + 1) % n_sec
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

        self.add_bmesh_part(
            bucket, bm, color_fn, smooth=smooth, smooth_angle_deg=smooth_angle_deg
        )

    # ------------------------------------------------------------------
    # Primitive 4: Bevelled Box / Prism Bar / Stud / Rune Glyph
    # ------------------------------------------------------------------
    def add_bevel_box(
        self,
        bucket: str,
        center,
        size,
        color_fn,
        bevel: float = 0.0018,
        rot_euler=(0.0, 0.0, 0.0),
        smooth: bool = False,
    ):
        bm = bmesh.new()
        sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        b_amt = min(bevel, min(sx, sy, sz) * 0.28)
        if b_amt > 1e-5:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=b_amt,
                segments=1,
                affect="EDGES",
                clamp_overlap=True,
            )
        xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=xform, verts=bm.verts)
        self.add_bmesh_part(bucket, bm, color_fn, smooth=smooth, smooth_angle_deg=40.0)

    # ------------------------------------------------------------------
    # Primitive 5: Faceted Crystal Prism / Gem / Stud
    # ------------------------------------------------------------------
    def add_crystal(
        self,
        bucket: str,
        center,
        radius: float,
        height: float,
        color_fn,
        sides: int = 6,
        waist_frac: float = 0.42,
        rot_euler=(0.0, 0.0, 0.0),
        scale_xyz=(1.0, 1.0, 1.0),
    ):
        """
        Multi-faceted stepped bipyramidal crystal prism (flat-shaded for crisp glints).
        """
        bm = bmesh.new()
        hh = height * 0.5
        hw = hh * waist_frac
        r_mid = radius
        r_sh = radius * 0.86

        v_bot = bm.verts.new(Vector((0.0, 0.0, -hh)))
        v_top = bm.verts.new(Vector((0.0, 0.0, hh)))

        ring_lo = []
        ring_hi = []
        for j in range(sides):
            ang = (j / sides) * math.tau
            ang_hi = ang + math.pi / sides * 0.12
            ring_lo.append(bm.verts.new(Vector((r_sh * math.cos(ang), r_sh * math.sin(ang), -hw))))
            ring_hi.append(bm.verts.new(Vector((r_mid * math.cos(ang_hi), r_mid * math.sin(ang_hi), hw))))

        for j in range(sides):
            jn = (j + 1) % sides
            bm.faces.new((ring_lo[jn], ring_lo[j], v_bot))
            bm.faces.new((ring_lo[j], ring_lo[jn], ring_hi[jn], ring_hi[j]))
            bm.faces.new((ring_hi[j], ring_hi[jn], v_top))

        sc_mat = Matrix.Diagonal((scale_xyz[0], scale_xyz[1], scale_xyz[2], 1.0))
        xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4() @ sc_mat
        bmesh.ops.transform(bm, matrix=xform, verts=bm.verts)
        self.add_bmesh_part(bucket, bm, color_fn, smooth=False)

    # ------------------------------------------------------------------
    # Primitive 6: Smooth UV Sphere / Boss / Orb
    # ------------------------------------------------------------------
    def add_sphere(
        self,
        bucket: str,
        center,
        radius: float,
        color_fn,
        segs: int = 14,
        rings: int = 10,
        scale_xyz=(1.0, 1.0, 1.0),
        rot_euler=(0.0, 0.0, 0.0),
        smooth: bool = True,
    ):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
        sc_mat = Matrix.Diagonal((scale_xyz[0], scale_xyz[1], scale_xyz[2], 1.0))
        xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4() @ sc_mat
        bmesh.ops.transform(bm, matrix=xform, verts=bm.verts)
        self.add_bmesh_part(bucket, bm, color_fn, smooth=smooth, smooth_angle_deg=None)

    # ------------------------------------------------------------------
    # Primitive 7: Sculpted Medieval Cross Finial (Cross Patonce / Bottony)
    # ------------------------------------------------------------------
    def add_cross_finial(
        self,
        bucket: str,
        base_pos,
        height: float,
        width: float,
        thickness: float,
        color_fn,
        rot_euler=(0.0, 0.0, 0.0),
    ):
        """Crisp flared-tip medieval liturgical cross centered horizontally above base_pos."""
        xform = Matrix.Translation(Vector(base_pos)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        cross_z = height * 0.62
        arm_t = thickness

        def _box_local(loc, sz):
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=sz, verts=bm.verts)
            b_amt = min(arm_t * 0.24, min(sz) * 0.25)
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b_amt, segments=1, affect="EDGES", clamp_overlap=True)
            bmesh.ops.transform(bm, matrix=xform @ Matrix.Translation(Vector(loc)), verts=bm.verts)
            self.add_bmesh_part(bucket, bm, color_fn, smooth=False)

        # Main vertical & horizontal bars
        _box_local((0.0, 0.0, height * 0.5), (arm_t * 1.15, arm_t, height))
        _box_local((0.0, 0.0, cross_z), (width, arm_t, arm_t * 1.15))

        # Flared trefoil-bud end caps on top, left, right arms
        bud = arm_t * 1.65
        _box_local((0.0, 0.0, height - bud * 0.35), (bud, arm_t * 1.15, bud * 0.72))
        _box_local((-width * 0.5 + bud * 0.32, 0.0, cross_z), (bud * 0.72, arm_t * 1.15, bud))
        _box_local((width * 0.5 - bud * 0.32, 0.0, cross_z), (bud * 0.72, arm_t * 1.15, bud))

        # Central diamond medallion boss
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=arm_t * 0.85)
        bmesh.ops.transform(bm, matrix=xform @ Matrix.Translation(Vector((0.0, 0.0, cross_z))), verts=bm.verts)
        self.add_bmesh_part(bucket, bm, color_fn, smooth=False)

    # ------------------------------------------------------------------
    # Primitive 8: Faceted Diamond-Section Sunburst Ray (Straight or Wavy)
    # ------------------------------------------------------------------
    def add_sunbeam_ray(
        self,
        bucket: str,
        origin: Vector,
        angle_xz: float,
        r_start: float,
        length: float,
        base_w: float,
        thickness: float,
        color_fn,
        wavy_amp: float = 0.0,
        wavy_cycles: float = 1.6,
        steps: int = 12,
    ):
        """
        Builds a razor-crisp diamond-cross-section sunburst ray lying in the XZ plane
        (thickness along +/-Y) radiating outward at angle_xz from origin.
        """
        rad_dir = Vector((math.cos(angle_xz), 0.0, math.sin(angle_xz)))
        tan_dir = Vector((-math.sin(angle_xz), 0.0, math.cos(angle_xz)))
        y_dir = Vector((0.0, 1.0, 0.0))

        n_steps = steps if wavy_amp > 0.0 else 4
        bm = bmesh.new()
        rings = []
        for i in range(n_steps):
            t = i / n_steps  # stops before apex tip
            dist = r_start + t * length
            wave = wavy_amp * math.sin(t * wavy_cycles * math.tau) * math.sin(t * math.pi)
            w = base_w * (1.0 - t * 0.84) * (1.0 + 0.14 * math.sin(t * math.pi))
            th = thickness * (1.0 - t * 0.82)
            c = origin + rad_dir * dist + tan_dir * wave
            # 4-point diamond cross-section catches crisp light on all 4 bevel facets!
            v0 = bm.verts.new(c + tan_dir * (w * 0.5))
            v1 = bm.verts.new(c + y_dir * (th * 0.5))
            v2 = bm.verts.new(c - tan_dir * (w * 0.5))
            v3 = bm.verts.new(c - y_dir * (th * 0.5))
            rings.append((v0, v1, v2, v3))

        tip_c = origin + rad_dir * (r_start + length)
        v_tip = bm.verts.new(tip_c)

        # Base cap
        bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
        rl = rings[-1]
        for j in range(4):
            jn = (j + 1) % 4
            bm.faces.new((rl[j], rl[jn], v_tip))

        self.add_bmesh_part(bucket, bm, color_fn, smooth=False)

    # ------------------------------------------------------------------
    # Primitive 9: Genuine Interlocking Oval Metal Chain
    # ------------------------------------------------------------------
    def add_chain(
        self,
        bucket: str,
        p0,
        p1,
        color_fn,
        n_links: int = 10,
        link_w: float = 0.011,
        wire_r: float = 0.0026,
    ):
        """Builds genuinely alternating interlocking oval metallic chain links from p0 to p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        vec = v1 - v0
        total_len = vec.length
        if total_len < 1e-4 or n_links < 1:
            return

        axis = vec.normalized()
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(axis)
        base_rot = quat.to_matrix().to_4x4()

        # Overlap links cleanly by 26% so each link passes physically inside its neighbor!
        step = total_len / n_links
        link_half_z = step * 0.68
        link_half_x = link_w * 0.5

        for i in range(n_links):
            t = (i + 0.5) / n_links
            center = v0.lerp(v1, t)
            # Alternate link orientation by 90 degrees around chain axis
            twist = Matrix.Rotation(math.pi * 0.5 * (i % 2), 4, "Z")
            # Rotate XY torus into XZ plane so long axis is Z!
            to_xz = Matrix.Rotation(math.pi * 0.5, 4, "X")
            xform = Matrix.Translation(center) @ base_rot @ twist @ to_xz

            bm = bmesh.new()
            segs_u = 14
            segs_v = 6
            rings = []
            for u in range(segs_u):
                ang = (u / segs_u) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                cx = link_half_x * ca
                cy = link_half_z * sa
                rad = Vector((ca / max(1e-5, link_half_x), sa / max(1e-5, link_half_z), 0.0)).normalized()
                ring = []
                for v in range(segs_v):
                    va = (v / segs_v) * math.tau
                    p_loc = Vector((
                        cx + rad.x * wire_r * math.cos(va),
                        cy + rad.y * wire_r * math.cos(va),
                        wire_r * math.sin(va),
                    ))
                    ring.append(bm.verts.new(xform @ p_loc))
                rings.append(ring)

            for u in range(segs_u):
                r0 = rings[u]
                r1 = rings[(u + 1) % segs_u]
                for v in range(segs_v):
                    vn = (v + 1) % segs_v
                    bm.faces.new((r0[v], r0[vn], r1[vn], r1[v]))

            self.add_bmesh_part(bucket, bm, color_fn, smooth=True, smooth_angle_deg=None)

    # ------------------------------------------------------------------
    # Primitive 10: 3D Closed Arrow Fletching Vane
    # ------------------------------------------------------------------
    def add_fletching_vane(
        self,
        bucket: str,
        shaft_center_start: Vector,
        forward_dir: Vector,
        radial_dir: Vector,
        length: float,
        height: float,
        color_fn,
    ):
        """
        Builds a genuine closed thin 3D shield-cut medieval feather fletching vane
        so it casts crisp shadows and never backface-culls from any angle.
        """
        fwd = forward_dir.normalized()
        rad = radial_dir.normalized()
        side = fwd.cross(rad).normalized()

        # Profile along length t in [0, 1] (0 = rear near nock, 1 = front toward tip)
        prof = [
            (0.00, 0.002),
            (0.08, height * 0.92),
            (0.24, height * 1.00),
            (0.55, height * 0.88),
            (0.84, height * 0.50),
            (1.00, 0.002),
        ]
        bm = bmesh.new()
        slices = []
        for t, h in prof:
            c_base = shaft_center_start + fwd * (t * length)
            thick_b = 0.0018
            thick_t = 0.0007
            # Slight graceful helical bow on the feather tip
            curl = side * (0.0022 * math.sin(t * math.pi))
            vb_l = bm.verts.new(c_base - side * thick_b)
            vb_r = bm.verts.new(c_base + side * thick_b)
            vt_r = bm.verts.new(c_base + rad * h + curl + side * thick_t)
            vt_l = bm.verts.new(c_base + rad * h + curl - side * thick_t)
            slices.append((vb_l, vb_r, vt_r, vt_l))

        bm.faces.new((slices[0][3], slices[0][2], slices[0][1], slices[0][0]))
        for i in range(len(slices) - 1):
            s0, s1 = slices[i], slices[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                bm.faces.new((s0[j], s0[jn], s1[jn], s1[j]))
        sl = slices[-1]
        bm.faces.new((sl[0], sl[1], sl[2], sl[3]))

        self.add_bmesh_part(bucket, bm, color_fn, smooth=False)

    # ------------------------------------------------------------------
    # Build Final Blender Objects (1-3 Merged Vertex-Colored Meshes)
    # ------------------------------------------------------------------
    def build_objects(self):
        created = []
        for bkey in ("matte", "metal", "emissive"):
            b = self.buckets[bkey]
            if not b["faces"]:
                continue

            name = f"{self.stem}_{bkey}"
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata(b["verts"], [], b["faces"])
            mesh.polygons.foreach_set("use_smooth", b["smooth"])
            mesh.update()

            col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
            mesh.color_attributes.active_color = col_attr
            try:
                mesh.color_attributes.render_color_index = 0
            except Exception:
                pass

            loop_arr = np.asarray(b["loop_rgba"], dtype=np.float32)
            assert len(mesh.loops) == len(loop_arr), (
                f"Loop mismatch on {name}: mesh={len(mesh.loops)} vs colors={len(loop_arr)}"
            )
            col_attr.data.foreach_set("color", loop_arr.ravel())

            obj = bpy.data.objects.new(name, mesh)
            bpy.context.scene.collection.objects.link(obj)
            obj.data.materials.append(make_vcol_material(f"{self.stem}_{bkey.capitalize()}", bkey))
            created.append(obj)

        return created


# ==============================================================================
# 1. TOULOUSE LANTERN STAVE (gear_wpn_lantern_staff.glb, ~1.72m)
# ==============================================================================

def build_lantern_staff():
    gb = GearMeshBuilder("gear_wpn_lantern_staff")

    p_oak = make_wood_painter(0x6D4728, 0x3A2313, 0x996B42, ring_freq=48.0, seed=11.0)
    p_leather = make_painter(0x5B331B, 0x2F170A, 0x825030, ao_amt=0.25, grain_freq=34.0, grain_amp=0.10, seed=12.0)
    p_iron = make_painter(0x52575F, 0x272A30, 0x8A919C, ao_amt=0.22, grain_freq=26.0, grain_amp=0.09, seed=13.0)
    p_brass = make_painter(0xC9973E, 0x6E4C17, 0xF2CE74, ao_amt=0.20, grain_freq=24.0, grain_amp=0.07, seed=14.0)

    # 1) Forged iron foot ferrule & spike (z = -0.92 .. -0.78)
    gb.add_lathe(
        "metal",
        [
            (0.0025, -0.920),
            (0.0110, -0.892),
            (0.0165, -0.878),
            (0.0195, -0.872),
            (0.0198, -0.805),
            (0.0235, -0.800),
            (0.0235, -0.786),
            (0.0195, -0.782),
        ],
        p_iron,
        segs=12,
        smooth=True,
        smooth_angle_deg=42.0,
    )
    # 4 forged iron rivets on foot ferrule
    for k in range(4):
        a = k * math.pi * 0.5 + 0.35
        gb.add_sphere("metal", (0.0202 * math.cos(a), 0.0202 * math.sin(a), -0.822), 0.0036, p_iron, segs=8, rings=6)

    # 2) Classic crooked alpine oak shaft + shepherd's crook hook (z = -0.80 .. +0.785)
    # Grip region z in [-0.16, +0.16] sits dead-center on (0, 0, z) for clean palm attachment!
    shaft_pts = []
    shaft_rads = []
    # Main slightly sinuous wooden shaft (-0.80 -> +0.55)
    n_main = 22
    for i in range(n_main):
        t = i / (n_main - 1)
        z = -0.80 + t * 1.35  # -0.80 .. +0.55
        # Smooth organic gnarl suppressed cleanly inside the hand grip zone [-0.18, +0.18]
        grip_mask = min(1.0, max(0.0, (abs(z) - 0.14) / 0.16))
        x_wiggle = 0.009 * math.sin(z * 4.4 + 0.4) * grip_mask
        y_wiggle = 0.008 * math.cos(z * 3.8 - 0.6) * grip_mask
        # Subtle wood knots at z = -0.44 and z = +0.34
        knot = 0.0032 * math.exp(-((z + 0.44) / 0.055) ** 2) + 0.0038 * math.exp(-((z - 0.34) / 0.06) ** 2)
        r = 0.0185 + 0.0045 * t + knot
        shaft_pts.append(Vector((x_wiggle, y_wiggle, z)))
        shaft_rads.append((r, r * 1.04))

    # Shepherd-hook curve arching forward toward -Y (z = +0.55 -> apex +0.785 -> hook tip +0.675, y = -0.175)
    hook_arc = [
        (0.003, -0.008, 0.595, 0.0235),
        (0.002, -0.024, 0.648, 0.0235),
        (0.000, -0.048, 0.705, 0.0230),
        (0.000, -0.078, 0.752, 0.0220),
        (0.000, -0.114, 0.780, 0.0205),
        (0.000, -0.148, 0.782, 0.0190),
        (0.000, -0.174, 0.756, 0.0172),
        (0.000, -0.184, 0.718, 0.0155),
        (0.000, -0.175, 0.678, 0.0138),
    ]
    for hx, hy, hz, hr in hook_arc:
        shaft_pts.append(Vector((hx, hy, hz)))
        shaft_rads.append((hr, hr * 1.05))

    def _bark_profile(ang, t_param):
        flute = 1.0 + 0.068 * math.cos(ang * 7.0 + t_param * 5.2)
        return (math.cos(ang) * flute, math.sin(ang) * flute)

    gb.add_tube(
        "matte",
        shaft_pts,
        shaft_rads,
        p_oak,
        segs=14,
        profile_fn=_bark_profile,
        up_hint=Vector((1.0, 0.0, 0.0)),
        smooth=True,
        smooth_angle_deg=55.0,
    )

    # Small rustic lopped branch stub on rear of crook bend for organic woodland character
    gb.add_tube(
        "matte",
        [Vector((0.003, 0.005, 0.585)), Vector((0.008, 0.036, 0.625)), Vector((0.010, 0.056, 0.648))],
        [(0.013, 0.013), (0.010, 0.010), (0.007, 0.007)],
        p_oak,
        segs=8,
        smooth=True,
    )

    # 3) Leather grip wrap centered at origin (0, 0, 0), z = -0.14 .. +0.14
    grip_prof = []
    n_coils = 9
    for k in range(n_coils):
        z0 = -0.135 + k * (0.270 / n_coils)
        zm = z0 + 0.135 / n_coils
        z1 = z0 + 0.270 / n_coils
        grip_prof.append((0.0226, z0))
        grip_prof.append((0.0252, zm))
        if k == n_coils - 1:
            grip_prof.append((0.0226, z1))
    gb.add_lathe("matte", grip_prof, p_leather, segs=14, smooth=True, smooth_angle_deg=45.0)

    # Top & bottom hammered brass binding rings framing the leather grip + crook collar
    for z_ring, r_ring in [(-0.142, 0.0262), (0.142, 0.0268), (0.485, 0.0278)]:
        gb.add_lathe(
            "metal",
            [
                (r_ring - 0.003, z_ring - 0.011),
                (r_ring, z_ring - 0.008),
                (r_ring + 0.0012, z_ring),
                (r_ring, z_ring + 0.008),
                (r_ring - 0.003, z_ring + 0.011),
            ],
            p_brass,
            segs=14,
            smooth=True,
            smooth_angle_deg=40.0,
        )

    # 4) Brass hook collar & hanging links at crook tip (0, -0.175, +0.678)
    lan_y = -0.175
    gb.add_ring(
        "metal", (0.0, lan_y, 0.676), 0.018, 0.018, 0.007, 0.007, p_brass,
        segs_u=14, rot_euler=(math.radians(15), 0.0, 0.0),
    )
    gb.add_chain(
        "metal",
        Vector((0.0, lan_y, 0.670)),
        Vector((0.0, lan_y, 0.614)),
        p_iron,
        n_links=3,
        link_w=0.014,
        wire_r=0.0030,
    )

    # 5) Hanging Brass Caged Lantern (centered at x=0, y=-0.175, z=+0.345..+0.620)
    # Lantern top bail eyelet
    gb.add_ring(
        "metal", (0.0, lan_y, 0.608), 0.013, 0.013, 0.0055, 0.0055, p_brass,
        segs_u=14, rot_euler=(math.pi * 0.5, 0.0, 0.0),
    )
    # Hexagonal stepped pagoda lantern roof & chimney
    gb.add_lathe(
        "metal",
        [
            (0.056, 0.534),
            (0.075, 0.538),
            (0.073, 0.548),
            (0.052, 0.566),
            (0.032, 0.584),
            (0.022, 0.588),
            (0.022, 0.600),
            (0.012, 0.605),
        ],
        p_brass,
        segs=6,
        offset=(0.0, lan_y, 0.0),
        smooth=False,
    )
    # Hexagonal brass oil-pan base & bottom drop finial
    gb.add_lathe(
        "metal",
        [
            (0.003, 0.344),
            (0.013, 0.360),
            (0.009, 0.372),
            (0.044, 0.382),
            (0.066, 0.396),
            (0.068, 0.410),
            (0.054, 0.414),
        ],
        p_brass,
        segs=6,
        offset=(0.0, lan_y, 0.0),
        smooth=False,
    )
    # 6 sturdy curved brass cage bars connecting roof eaves to oil-pan base
    for k in range(6):
        ang = (k / 6.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        pts_bar = [
            Vector((0.058 * ca, lan_y + 0.058 * sa, 0.408)),
            Vector((0.063 * ca, lan_y + 0.063 * sa, 0.445)),
            Vector((0.065 * ca, lan_y + 0.065 * sa, 0.474)),
            Vector((0.064 * ca, lan_y + 0.064 * sa, 0.506)),
            Vector((0.062 * ca, lan_y + 0.062 * sa, 0.542)),
        ]
        gb.add_tube("metal", pts_bar, 0.0046, p_brass, segs=6, smooth=False)

    # Equatorial brass cage guard ring
    gb.add_ring(
        "metal", (0.0, lan_y, 0.474), 0.065, 0.065, 0.007, 0.008, p_brass,
        segs_u=6, bevel_oct=False, smooth=False,
    )

    # 6) Warm Glowing Amber Flame Core & Frosted Amber Glass Inner Lantern (_emissive)
    flame_center = Vector((0.0, lan_y, 0.472))
    p_flame_glass = make_emissive_radial_painter(
        flame_center, 0.066, 0xFFF5C4, 0xFFB028, 0xE6640E, z_scale=0.82
    )
    gb.add_lathe(
        "emissive",
        [
            (0.036, 0.414),
            (0.044, 0.432),
            (0.046, 0.474),
            (0.044, 0.516),
            (0.036, 0.534),
        ],
        p_flame_glass,
        segs=6,
        offset=(0.0, lan_y, 0.0),
        smooth=False,
    )

    return gb.build_objects()


# ==============================================================================
# 2. LANTERN OF THE FIRST HEARTH (gear_wpn_ley_crystal_rod.glb, ~1.78m)
# ==============================================================================

def build_ley_crystal_rod():
    gb = GearMeshBuilder("gear_wpn_ley_crystal_rod")

    p_walnut = make_wood_painter(0x462615, 0x221008, 0x6C3E24, ring_freq=60.0, seed=21.0)
    p_oxblood = make_painter(0x6C1F1A, 0x360C0A, 0x9C352C, ao_amt=0.22, grain_freq=32.0, grain_amp=0.08, seed=22.0)
    p_gold = make_painter(0xE8B949, 0x845B15, 0xFFF09E, ao_amt=0.16, grain_freq=22.0, grain_amp=0.05, seed=23.0)
    p_gold_deep = make_painter(0xC99530, 0x6A4610, 0xF5D274, ao_amt=0.18, grain_freq=24.0, grain_amp=0.06, seed=24.0)

    # 1) Ornate gilded-gold fluted butt finial (z = -0.94 .. -0.75) + tiny glowing hearth tip
    gb.add_lathe(
        "metal",
        [
            (0.005, -0.922),
            (0.017, -0.892),
            (0.025, -0.865),
            (0.020, -0.848),
            (0.026, -0.822),
            (0.023, -0.785),
            (0.028, -0.768),
            (0.023, -0.754),
        ],
        p_gold_deep,
        segs=8,
        smooth=False,
    )
    p_tip_ember = make_emissive_radial_painter(
        Vector((0.0, 0.0, -0.926)), 0.020, 0xFFF7D4, 0xFFA524, 0xE64B0A
    )
    gb.add_crystal("emissive", (0.0, 0.0, -0.926), 0.009, 0.032, p_tip_ember, sides=6)

    # 2) Carved dark walnut fluted shaft (z = -0.76 .. +0.43)
    gb.add_lathe(
        "matte",
        [
            (0.0215, -0.760),
            (0.0230, -0.460),
            (0.0235, -0.160),
            (0.0235, 0.160),
            (0.0250, 0.300),
            (0.0280, 0.375),
            (0.0380, 0.425),
            (0.0440, 0.445),
        ],
        p_walnut,
        segs=16,
        flute_n=8,
        flute_amp=0.0018,
        smooth=True,
        smooth_angle_deg=44.0,
    )

    # 4 gilded-gold longitudinal fluted shaft ribs inlaid proudly along lower & upper shaft
    for z_a, z_b in [(-0.750, -0.168), (0.168, 0.315)]:
        for k in range(4):
            ang = k * math.pi * 0.5 + math.pi * 0.25
            ca, sa = math.cos(ang), math.sin(ang)
            pts_rib = [
                Vector((0.0242 * ca, 0.0242 * sa, z_a)),
                Vector((0.0252 * ca, 0.0252 * sa, (z_a + z_b) * 0.5)),
                Vector((0.0258 * ca, 0.0258 * sa, z_b)),
            ]
            gb.add_tube("metal", pts_rib, (0.0038, 0.0032), p_gold, segs=6, smooth=False)

    # Decorative intermediate gold chevron rings on shaft
    for z_band, r_band in [(-0.48, 0.0275), (0.24, 0.0295)]:
        gb.add_lathe(
            "metal",
            [
                (r_band - 0.0035, z_band - 0.016),
                (r_band + 0.0015, z_band - 0.006),
                (r_band + 0.0030, z_band),
                (r_band + 0.0015, z_band + 0.006),
                (r_band - 0.0035, z_band + 0.016),
            ],
            p_gold,
            segs=8,
            smooth=False,
        )

    # 3) Royal oxblood leather grip centered at origin (z = -0.15 .. +0.15) + double gold collars
    grip_prof = []
    for k in range(10):
        z0 = -0.145 + k * 0.029
        grip_prof.append((0.0242, z0))
        grip_prof.append((0.0268, z0 + 0.0145))
    grip_prof.append((0.0242, 0.145))
    gb.add_lathe("matte", grip_prof, p_oxblood, segs=16, smooth=True, smooth_angle_deg=45.0)

    for z_col in (-0.156, 0.156):
        gb.add_lathe(
            "metal",
            [
                (0.0250, z_col - 0.018),
                (0.0315, z_col - 0.009),
                (0.0335, z_col),
                (0.0315, z_col + 0.009),
                (0.0250, z_col + 0.018),
            ],
            p_gold,
            segs=12,
            smooth=False,
        )

    # 4) Glowing Hearth-Rune Neck Collar & Miniature Floating Gold Rune Rings (z ~ +0.35)
    neck_c = Vector((0.0, 0.0, 0.352))
    p_neck_glow = make_emissive_radial_painter(neck_c, 0.042, 0xFFF8D6, 0xFFAE28, 0xF05E0B)
    gb.add_lathe(
        "emissive",
        [(0.029, 0.326), (0.032, 0.352), (0.029, 0.378)],
        p_neck_glow,
        segs=12,
        smooth=False,
    )
    # Scalloped gold bezels framing the glowing neck collar
    for z_bez in (0.322, 0.382):
        gb.add_ring("metal", (0.0, 0.0, z_bez), 0.033, 0.033, 0.008, 0.009, p_gold, segs_u=12)

    # Two miniature floating wrought-gold rune rings orbiting the staff neck!
    rune_ring_specs = [
        (0.058, 0.0085, 0.0055, (math.radians(22), math.radians(15), 0.0), 6, True),
        (0.080, 0.0092, 0.0060, (math.radians(-25), math.radians(18), math.radians(32)), 8, False),
    ]
    for r_ring, bw, bt, rot_e, n_glyphs, add_gems in rune_ring_specs:
        gb.add_ring(
            "metal", neck_c, r_ring, r_ring, bw, bt, p_gold,
            segs_u=24, rot_euler=rot_e, bevel_oct=True, smooth=True,
        )
        rmat = Euler(rot_e, "XYZ").to_matrix()
        for g in range(n_glyphs):
            a = (g / n_glyphs) * math.tau
            p_loc = Vector((math.cos(a) * (r_ring + bw * 0.42), math.sin(a) * (r_ring + bw * 0.42), 0.0))
            p_w = neck_c + rmat @ p_loc
            gb.add_bevel_box(
                "metal", p_w, (0.0075, 0.011, 0.0085), p_gold, bevel=0.0014,
                rot_euler=(rot_e[0], rot_e[1], rot_e[2] + a),
            )
            if add_gems and g % 2 == 0:
                p_gem = neck_c + rmat @ Vector((math.cos(a) * (r_ring + bw * 0.85), math.sin(a) * (r_ring + bw * 0.85), 0.0))
                gb.add_crystal("emissive", p_gem, 0.0055, 0.013, p_neck_glow, sides=4)

    # 5) Magnificent Ornate Wrought-Gold Triple-Ring Armillary Lantern (center z = +0.635)
    arm_c = Vector((0.0, 0.0, 0.635))
    # Golden lotus calyx base cup cradling the armillary sphere (z = +0.42 .. +0.51)
    gb.add_lathe(
        "metal",
        [
            (0.032, 0.422),
            (0.048, 0.448),
            (0.056, 0.470),
            (0.042, 0.492),
            (0.052, 0.506),
            (0.030, 0.514),
        ],
        p_gold,
        segs=12,
        flute_n=6,
        flute_amp=0.0025,
        smooth=False,
    )

    # 4 sweeping wrought-gold flame-scroll buttresses uniting the calyx to the armillary sphere
    for k in range(4):
        ang = k * math.pi * 0.5
        ca, sa = math.cos(ang), math.sin(ang)
        pts_arm = [
            Vector((0.038 * ca, 0.038 * sa, 0.445)),
            Vector((0.088 * ca, 0.088 * sa, 0.478)),
            Vector((0.126 * ca, 0.126 * sa, 0.535)),
            Vector((0.132 * ca, 0.132 * sa, 0.605)),
            Vector((0.118 * ca, 0.118 * sa, 0.655)),
        ]
        gb.add_tube("metal", pts_arm, [(0.0075, 0.0095), (0.007, 0.0085), (0.0065, 0.008), (0.006, 0.007), (0.0045, 0.0055)], p_gold, segs=6, smooth=False)

    # Triple intersecting wrought-gold armillary rings + horizontal equatorial cage band!
    # Ring 1: Front XZ Meridian (r = 0.122)
    gb.add_ring(
        "metal", arm_c, 0.122, 0.122, 0.013, 0.009, p_gold,
        segs_u=32, rot_euler=(math.pi * 0.5, 0.0, 0.0), bevel_oct=True,
    )
    # 12 raised golden hearth-studs around outer rim of XZ meridian
    for k in range(12):
        a = (k / 12.0) * math.tau
        p_stud = arm_c + Vector((0.130 * math.cos(a), 0.0, 0.130 * math.sin(a)))
        gb.add_sphere("metal", p_stud, 0.0062, p_gold, segs=8, rings=6)

    # Ring 2: Side YZ Meridian (r = 0.114)
    gb.add_ring(
        "metal", arm_c, 0.114, 0.114, 0.011, 0.0085, p_gold_deep,
        segs_u=30, rot_euler=(math.pi * 0.5, 0.0, math.pi * 0.5), bevel_oct=True,
    )

    # Ring 3: Dramatic Tilted Ecliptic Hearth Ring (r = 0.132, pitched 28 deg & rolled 16 deg)
    eclip_rot = (math.radians(28), math.radians(16), 0.0)
    gb.add_ring(
        "metal", arm_c, 0.132, 0.132, 0.0145, 0.0085, p_gold,
        segs_u=32, rot_euler=eclip_rot, bevel_oct=True,
    )
    eclip_m = Euler(eclip_rot, "XYZ").to_matrix()
    for k in range(8):
        a = (k / 8.0) * math.tau
        p_boss = arm_c + eclip_m @ Vector((0.141 * math.cos(a), 0.141 * math.sin(a), 0.0))
        gb.add_bevel_box("metal", p_boss, (0.009, 0.014, 0.009), p_gold, rot_euler=(eclip_rot[0], eclip_rot[1], a))

    # Equatorial support hoop locking the armillary meridians cleanly
    gb.add_ring("metal", arm_c, 0.106, 0.106, 0.008, 0.007, p_gold_deep, segs_u=24)

    # Towering Crown Spire Finial atop the armillary zenith (z = +0.75 .. +0.84)
    gb.add_lathe(
        "metal",
        [
            (0.022, 0.752),
            (0.026, 0.766),
            (0.015, 0.782),
            (0.019, 0.794),
            (0.009, 0.818),
            (0.002, 0.840),
        ],
        p_gold,
        segs=8,
        smooth=False,
    )
    # 4 tiny crown flame prongs flanking the top spire
    for k in range(4):
        ang = k * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        gb.add_tube(
            "metal",
            [Vector((0.018 * ca, 0.018 * sa, 0.758)), Vector((0.032 * ca, 0.032 * sa, 0.790)), Vector((0.022 * ca, 0.022 * sa, 0.812))],
            [(0.0045, 0.0045), (0.0036, 0.0036), (0.0018, 0.0018)],
            p_gold,
            segs=6,
            smooth=False,
        )

    # Delicate golden zenith & nadir axial crystal cradles anchoring the prism cleanly
    gb.add_lathe("metal", [(0.016, 0.510), (0.010, 0.528), (0.014, 0.542)], p_gold, segs=8, smooth=False)
    gb.add_lathe("metal", [(0.014, 0.728), (0.010, 0.742), (0.016, 0.758)], p_gold, segs=8, smooth=False)

    # 6) Blazing Pre-Roman Amber-Orange & White-Gold Hearth-Glass Prism Crystal (_emissive)
    p_hearth = make_emissive_radial_painter(
        arm_c, 0.108, 0xFFFCE6, 0xFFC028, 0xFF5508, z_scale=0.68
    )
    # Primary central faceted hexagonal hearth-glass bipyramid prism
    gb.add_crystal(
        "emissive", arm_c, radius=0.056, height=0.205, color_fn=p_hearth,
        sides=6, waist_frac=0.38,
    )
    # 4 angled secondary crystal prisms emerging cleanly from the central hearth core
    for k in range(4):
        ang = k * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        c_sub = arm_c + Vector((0.038 * ca, 0.038 * sa, 0.010 * (1 if k % 2 == 0 else -1)))
        gb.add_crystal(
            "emissive", c_sub, radius=0.022, height=0.095, color_fn=p_hearth,
            sides=5, waist_frac=0.36,
            rot_euler=(math.radians(30) * sa, -math.radians(30) * ca, ang),
        )

    return gb.build_objects()


# ==============================================================================
# 3. PYRENEAN YEW LONGBOW (gear_wpn_yew_longbow.glb, ~1.30m)
# ==============================================================================

def build_yew_longbow():
    gb = GearMeshBuilder("gear_wpn_yew_longbow")

    # Authentic two-tone Pyrenean yew: pale golden sapwood back (-Y) + deep amber heartwood belly (+Y)
    c_sap = hex_lin(0xD8B472)
    c_sap_hi = hex_lin(0xEED39A)
    c_heart = hex_lin(0x7B3B1B)
    c_heart_dk = hex_lin(0x4E210D)

    def p_yew(co: Vector, v_norm: Vector, f_norm: Vector):
        # Transition smoothly from sapwood (-Y) to heartwood (+Y) based on surface normal Y
        t_belly = max(0.0, min(1.0, (v_norm.y + 0.35) / 0.75))
        grain = _trig_noise(Vector((co.x * 2.5, co.y * 2.5, co.z * 0.35)), 32.0, seed=31.0)
        col_back = mix3(c_sap, c_sap_hi, max(0.0, v_norm.z * 0.5 + 0.3))
        col_belly = mix3(c_heart, c_heart_dk, max(0.0, -v_norm.z * 0.4 + 0.2))
        col = mix3(col_back, col_belly, t_belly)
        col = scale3(col, 1.0 + grain * 0.07)
        return (col[0], col[1], col[2], 1.0)

    p_leather = make_painter(0x522E18, 0x2B1408, 0x7A4929, ao_amt=0.22, grain_freq=38.0, grain_amp=0.09, seed=32.0)
    p_ivory = make_painter(0xECE2C8, 0x9C8B68, 0xFFFBF0, ao_amt=0.18, grain_freq=22.0, grain_amp=0.05, seed=33.0)
    p_string = make_painter(0xD6C9A6, 0x8F8263, 0xEFE7CE, ao_amt=0.15, grain_freq=50.0, grain_amp=0.05, seed=34.0)
    p_serving = make_painter(0x3D2516, 0x201109, 0x5E3B25, ao_amt=0.20, grain_freq=45.0, grain_amp=0.06, seed=35.0)
    p_brass = make_painter(0xBA8E3C, 0x624414, 0xE8C268, ao_amt=0.20, grain_freq=26.0, grain_amp=0.06, seed=36.0)
    p_ash = make_wood_painter(0xC2995E, 0x7D5B30, 0xE4C288, ring_freq=45.0, seed=37.0)
    p_feather = make_painter(0xECE5D5, 0x8B7B65, 0xFFFDF7, ao_amt=0.15, grain_freq=40.0, grain_amp=0.08, seed=38.0)
    p_crimson = make_painter(0x8C211D, 0x4A0D0B, 0xB83832, ao_amt=0.20, grain_freq=30.0, grain_amp=0.06, seed=39.0)
    p_steel = make_painter(0x9098A3, 0x3D434C, 0xD2DAE4, ao_amt=0.18, grain_freq=28.0, grain_amp=0.08, seed=40.0)

    # 1) Graceful D-curved Alpine Yew Stave (z = -0.628 .. +0.628, tips bending toward +Y = +0.185)
    def bow_y(z: float) -> float:
        u = abs(z) / 0.628
        return 0.185 * (u ** 2.15)

    n_bow = 37
    bow_pts = []
    bow_rads = []
    for i in range(n_bow):
        u_s = -1.0 + 2.0 * i / (n_bow - 1)
        z = u_s * 0.628
        u = abs(u_s)
        y = bow_y(z)
        # Natural longbow taper: stout at handle, nimble at horn tips
        rx = 0.0170 * (1.0 - 0.50 * (u ** 1.35))
        ry = 0.0215 * (1.0 - 0.54 * (u ** 1.30))
        bow_pts.append(Vector((0.0, y, z)))
        bow_rads.append((rx, ry))

    # Authentic D-bow cross-section: flat/crowned sapwood back (-Y = +B or -B depending on tangent)
    # Note: for upward Z tangent and up_hint=(1,0,0): B = T x N = (0,0,1) x (1,0,0) = (0, 1, 0) = +Y!
    # So uy > 0 is belly (+Y, deep rounded), uy < 0 is back (-Y, flatter crowned)!
    def _d_bow_profile(ang, _t):
        ca, sa = math.cos(ang), math.sin(ang)
        if sa < 0.0:
            # Slightly flattened back facing -Y
            return (ca, sa * 0.68)
        else:
            # Deeper rounded belly facing +Y
            return (ca * (1.0 - 0.12 * sa), sa * 1.18)

    gb.add_tube(
        "matte",
        bow_pts,
        bow_rads,
        p_yew,
        segs=12,
        profile_fn=_d_bow_profile,
        up_hint=Vector((1.0, 0.0, 0.0)),
        smooth=True,
        smooth_angle_deg=52.0,
    )

    # 2) Carved Ivory Horn Nocks at upper & lower limb tips (z = +/-0.612 .. +/-0.654)
    for sign in (-1.0, 1.0):
        nock_pts = [
            Vector((0.0, bow_y(0.610), sign * 0.610)),
            Vector((0.0, bow_y(0.624) + 0.002, sign * 0.625)),
            Vector((0.0, bow_y(0.628) + 0.008, sign * 0.638)),
            Vector((0.0, bow_y(0.628) + 0.016, sign * 0.652)),
        ]
        nock_rads = [(0.0108, 0.0118), (0.0114, 0.0124), (0.0082, 0.0088), (0.0032, 0.0034)]
        gb.add_tube(
            "matte", nock_pts, nock_rads, p_ivory, segs=10,
            up_hint=Vector((1.0, 0.0, 0.0)), smooth=True,
        )

    # 3) Stitched Dark-Leather Central Grip (z = -0.085 .. +0.085) + Elliptical Brass Ferrules + Arrow-Pass Shelf
    grip_pts = []
    grip_rads = []
    n_g = 17
    for i in range(n_g):
        z = -0.084 + i * (0.168 / (n_g - 1))
        ridge = 0.0016 * math.sin((i / (n_g - 1)) * 7.0 * math.tau)
        grip_pts.append(Vector((0.0, bow_y(z), z)))
        grip_rads.append((0.0188 + ridge, 0.0235 + ridge))
    gb.add_tube(
        "matte", grip_pts, grip_rads, p_leather, segs=12,
        profile_fn=_d_bow_profile, up_hint=Vector((1.0, 0.0, 0.0)), smooth=True,
    )

    for z_f in (-0.088, 0.088):
        gb.add_tube(
            "metal",
            [Vector((0.0, bow_y(z_f - 0.007), z_f - 0.007)), Vector((0.0, bow_y(z_f), z_f)), Vector((0.0, bow_y(z_f + 0.007), z_f + 0.007))],
            [(0.0205, 0.0255), (0.0225, 0.0278), (0.0205, 0.0255)],
            p_brass, segs=12, profile_fn=_d_bow_profile, up_hint=Vector((1.0, 0.0, 0.0)), smooth=False,
        )
    # Small leather/wood arrow-pass shelf on +X side just above grip center
    gb.add_bevel_box("matte", (0.023, 0.002, 0.044), (0.016, 0.032, 0.010), p_leather, bevel=0.002)

    # 4) Taut Waxed Linen Bowstring running vertically behind grip (y = +0.186)
    str_y = 0.186
    gb.add_tube(
        "matte",
        [Vector((0.0, str_y, -0.625)), Vector((0.0, str_y, 0.0)), Vector((0.0, str_y, 0.625))],
        0.0031,
        p_string,
        segs=8,
        smooth=True,
    )
    # Dark waxed center serving wrap around the arrow nocking point
    gb.add_tube(
        "matte",
        [Vector((0.0, str_y, -0.015)), Vector((0.0, str_y, 0.105))],
        0.0046,
        p_serving,
        segs=8,
        smooth=True,
    )

    # 5) Nocked Wooden War Arrow seated dead-center ON the bowstring and resting across the +X arrow-pass shelf!
    arr_z = 0.055
    p_nock = Vector((0.0, str_y, arr_z))
    p_pass = Vector((0.0255, 0.000, arr_z))
    arr_dir = (p_pass - p_nock).normalized()  # points cleanly forward (-Y) with slight authentic archer-paradox angle!
    arr_side = Vector((0.0, 0.0, 1.0)).cross(arr_dir).normalized()  # horizontal perpendicular
    arr_up = Vector((0.0, 0.0, 1.0))
    arr_len = 0.625  # shaft from nock to steel broadhead base

    # Wooden ash shaft (from string nock forward along arr_dir)
    gb.add_tube(
        "matte",
        [p_nock + arr_dir * 0.003, p_nock + arr_dir * arr_len],
        0.0052,
        p_ash,
        segs=10,
        smooth=True,
    )
    # Carved ivory arrow nock clasping the bowstring cleanly at (0, str_y, arr_z)
    gb.add_tube(
        "matte",
        [p_nock - arr_dir * 0.010, p_nock + arr_dir * 0.018],
        [(0.0044, 0.0062), (0.0060, 0.0060)],
        p_ivory,
        segs=8,
        smooth=True,
    )
    # Crimson silk fletching binding threads
    for d_bind in (0.030, 0.154):
        gb.add_tube(
            "matte",
            [p_nock + arr_dir * (d_bind - 0.007), p_nock + arr_dir * (d_bind + 0.007)],
            0.0062,
            p_crimson,
            segs=8,
            smooth=True,
        )

    # 3 goose-feather fletching vanes arranged at 0 deg (cock feather), 120 deg, 240 deg around arrow shaft
    fletch_start = p_nock + arr_dir * 0.032
    for k in range(3):
        ang = k * (math.tau / 3.0)
        rad_dir = (arr_side * math.cos(ang) + arr_up * math.sin(ang)).normalized()
        gb.add_fletching_vane(
            "matte", fletch_start + rad_dir * 0.0042, arr_dir, rad_dir,
            length=0.120, height=0.021, color_fn=p_feather,
        )

    # Forged Steel Barbed Broadhead mounted cleanly at arrow tip
    p_bh0 = p_nock + arr_dir * (arr_len - 0.018)
    gb.add_tube(
        "metal",
        [p_bh0, p_bh0 + arr_dir * 0.044],
        [(0.0068, 0.0068), (0.0056, 0.0056)],
        p_steel,
        segs=8,
        smooth=False,
    )
    bm_bh = bmesh.new()
    v_tip = bm_bh.verts.new(p_bh0 + arr_dir * 0.128)
    v_sh_l = bm_bh.verts.new(p_bh0 + arr_dir * 0.028 - arr_side * 0.0185)
    v_sh_r = bm_bh.verts.new(p_bh0 + arr_dir * 0.028 + arr_side * 0.0185)
    v_top = bm_bh.verts.new(p_bh0 + arr_dir * 0.050 + arr_up * 0.0070)
    v_bot = bm_bh.verts.new(p_bh0 + arr_dir * 0.050 - arr_up * 0.0070)
    v_bk_t = bm_bh.verts.new(p_bh0 + arr_dir * 0.038 + arr_up * 0.0052)
    v_bk_b = bm_bh.verts.new(p_bh0 + arr_dir * 0.038 - arr_up * 0.0052)

    bm_bh.faces.new((v_tip, v_sh_r, v_top))
    bm_bh.faces.new((v_tip, v_top, v_sh_l))
    bm_bh.faces.new((v_tip, v_bot, v_sh_r))
    bm_bh.faces.new((v_tip, v_sh_l, v_bot))
    bm_bh.faces.new((v_sh_r, v_bk_t, v_top))
    bm_bh.faces.new((v_sh_l, v_top, v_bk_t))
    bm_bh.faces.new((v_sh_r, v_bot, v_bk_b))
    bm_bh.faces.new((v_sh_l, v_bk_b, v_bot))
    bm_bh.faces.new((v_sh_r, v_bk_b, v_bk_t))
    bm_bh.faces.new((v_sh_l, v_bk_t, v_bk_b))
    gb.add_bmesh_part("metal", bm_bh, p_steel, smooth=False)

    return gb.build_objects()


# ==============================================================================
# 4. YEW BOW OF THE HIGH CRAG (gear_wpn_recurve_horn_bow.glb, ~1.34m)
# ==============================================================================

def build_recurve_horn_bow():
    gb = GearMeshBuilder("gear_wpn_recurve_horn_bow")

    # Laminated dark-ibex-horn belly (+Y) & rich golden-yew back (-Y)!
    c_horn = hex_lin(0x28262D)
    c_horn_hi = hex_lin(0x474550)
    c_gold_yew = hex_lin(0xD89E3C)
    c_gold_dk = hex_lin(0x96601A)

    def p_laminated(co: Vector, v_norm: Vector, f_norm: Vector):
        # Sharp composite laminate line separating golden yew back (-Y) from dark ibex horn belly (+Y)
        t_horn = max(0.0, min(1.0, (v_norm.y + 0.14) / 0.30))
        grain = _trig_noise(Vector((co.x * 3.0, co.y * 3.0, co.z * 0.4)), 34.0, seed=41.0)
        col_yew = mix3(c_gold_dk, c_gold_yew, 0.5 + 0.5 * max(-1.0, min(1.0, -v_norm.y + v_norm.z * 0.3)))
        col_horn = mix3(c_horn, c_horn_hi, 0.35 + 0.45 * max(0.0, v_norm.z))
        col = mix3(col_yew, col_horn, t_horn)
        col = scale3(col, 1.0 + grain * 0.06)
        return (col[0], col[1], col[2], 1.0)

    p_ivory = make_painter(0xF0E8D6, 0xA89B82, 0xFFFDF6, ao_amt=0.16, grain_freq=22.0, grain_amp=0.05, seed=42.0)
    p_slate_wrap = make_painter(0x2E3F56, 0x16202E, 0x4E688A, ao_amt=0.20, grain_freq=36.0, grain_amp=0.08, seed=43.0)
    p_silver = make_painter(0xCFD7E3, 0x6B7685, 0xF5F9FF, ao_amt=0.15, grain_freq=28.0, grain_amp=0.05, seed=44.0)
    p_string = make_painter(0xBCC8D8, 0x7A8799, 0xE6EFFA, ao_amt=0.12, grain_freq=45.0, grain_amp=0.04, seed=45.0)
    p_ash_dark = make_wood_painter(0x4E3B2E, 0x291E16, 0x735947, ring_freq=48.0, seed=46.0)

    # Icy frost-white & glacier-slate fletching gradient helper (computed from arrow centerline below)
    c_fl_base = hex_lin(0x5282AE)
    c_fl_tip = hex_lin(0xE8F6FF)

    # Dramatic authentic S-curved double-recurve centerline y(z), z in [-0.67, +0.67]
    # Catmull-Rom interpolation across bold recurve control points:
    #   u=0.00 (grip):    y = +0.012
    #   u=0.22 (reflex):  y = -0.058  (sweeps forward toward -Y!)
    #   u=0.52 (belly):   y = +0.105
    #   u=0.76 (bridge):  y = +0.220  (deep composite shoulder!)
    #   u=0.90 (siyah):   y = +0.202  (reversing reflex bend!)
    #   u=1.00 (tip):     y = +0.140  (swept-forward horn tip!)
    ctrl_u = [0.00, 0.12, 0.24, 0.40, 0.58, 0.76, 0.89, 1.00]
    ctrl_y = [0.012, -0.028, -0.058, 0.015, 0.145, 0.220, 0.198, 0.140]

    def recurve_y(z: float) -> float:
        u = min(1.0, abs(z) / 0.670)
        # Smooth cubic Hermite / cosine-blended spline over control knots
        for k in range(len(ctrl_u) - 1):
            if ctrl_u[k] <= u <= ctrl_u[k + 1]:
                u0, u1 = ctrl_u[k], ctrl_u[k + 1]
                t = (u - u0) / (u1 - u0)
                # Compute smooth tangents via finite differences
                y_prev = ctrl_y[max(0, k - 1)]
                y0, y1 = ctrl_y[k], ctrl_y[k + 1]
                y_next = ctrl_y[min(len(ctrl_y) - 1, k + 2)]
                u_prev = ctrl_u[max(0, k - 1)]
                u_next = ctrl_u[min(len(ctrl_u) - 1, k + 2)]
                m0 = 0.0 if k == 0 else (y1 - y_prev) / max(1e-5, u1 - u_prev)
                m1 = (y1 - y0) / (u1 - u0) if k == len(ctrl_u) - 2 else (y_next - y0) / max(1e-5, u_next - u0)
                h00 = 2 * t ** 3 - 3 * t ** 2 + 1
                h10 = t ** 3 - 2 * t ** 2 + t
                h01 = -2 * t ** 3 + 3 * t ** 2
                h11 = t ** 3 - t ** 2
                return h00 * y0 + h10 * (u1 - u0) * m0 + h01 * y1 + h11 * (u1 - u0) * m1
        return ctrl_y[-1]

    # 1) Dramatic S-Curved Laminated Recurve Limbs (z = -0.668 .. +0.668)
    n_rec = 49
    rec_pts = []
    rec_rads = []
    for i in range(n_rec):
        u_s = -1.0 + 2.0 * i / (n_rec - 1)
        z = u_s * 0.668
        u = abs(u_s)
        y = recurve_y(z)
        # Composite recurve cross-section: flat/wide working limbs narrowing into blade-like siyah tips
        if u < 0.14:
            rx, ry = 0.0175, 0.0230
        elif u < 0.74:
            tu = (u - 0.14) / 0.60
            rx = 0.0225 - 0.0055 * tu
            ry = 0.0145 - 0.0030 * tu
        else:
            tu = (u - 0.74) / 0.26
            rx = 0.0170 - 0.0085 * tu
            ry = 0.0155 + 0.0030 * math.sin(tu * math.pi) - 0.0065 * tu
        rec_pts.append(Vector((0.0, y, z)))
        rec_rads.append((rx, ry))

    def _comp_profile(ang, _t):
        # Chamfered oval-rectangular composite limb section
        ca, sa = math.cos(ang), math.sin(ang)
        sx = math.copysign(abs(ca) ** 0.78, ca)
        sy = math.copysign(abs(sa) ** 0.78, sa)
        return (sx, sy)

    gb.add_tube(
        "matte",
        rec_pts,
        rec_rads,
        p_laminated,
        segs=12,
        profile_fn=_comp_profile,
        up_hint=Vector((1.0, 0.0, 0.0)),
        smooth=True,
        smooth_angle_deg=48.0,
    )

    # 2) Carved Ivory Grip Bolster & Slate-Leather Cord Binding (z = -0.095 .. +0.095)
    bol_pts = []
    bol_rads = []
    for i in range(13):
        z = -0.092 + i * (0.184 / 12.0)
        swell = 1.0 + 0.14 * math.cos((z / 0.092) * math.pi * 0.5)
        bol_pts.append(Vector((0.0, recurve_y(z), z)))
        bol_rads.append((0.0205 * swell, 0.0260 * swell))
    gb.add_tube("matte", bol_pts, bol_rads, p_ivory, segs=12, up_hint=Vector((1.0, 0.0, 0.0)), smooth=True)

    # Recessed slate-blue alpine leather central grip bands around the ivory bolster
    for k in range(5):
        z_c = -0.044 + k * 0.022
        gb.add_tube(
            "matte",
            [Vector((0.0, recurve_y(z_c - 0.006), z_c - 0.006)), Vector((0.0, recurve_y(z_c + 0.006), z_c + 0.006))],
            (0.0242, 0.0294),
            p_slate_wrap,
            segs=12,
            up_hint=Vector((1.0, 0.0, 0.0)),
            smooth=True,
        )

    # 3) Inlaid Silver Filigree Limb-Wraps, String-Bridges & Swept Silver Siyah Tip Caps
    for sign in (-1.0, 1.0):
        # Silver grip bolster end-ferrules
        zf = sign * 0.094
        gb.add_tube(
            "metal",
            [Vector((0.0, recurve_y(zf - 0.011 * sign), zf - 0.011 * sign)), Vector((0.0, recurve_y(zf + 0.011 * sign), zf + 0.011 * sign))],
            [(0.024, 0.0285), (0.022, 0.0255)],
            p_silver, segs=12, up_hint=Vector((1.0, 0.0, 0.0)), smooth=False,
        )

        # Inlaid silver filigree limb-wraps at fadeout (u=0.24), mid-limb (u=0.50), siyah shoulder (u=0.76)
        for u_w, hw, rx_w, ry_w in [
            (0.24, 0.018, 0.0242, 0.0168),
            (0.50, 0.022, 0.0218, 0.0154),
            (0.76, 0.020, 0.0195, 0.0182),
        ]:
            zc = sign * u_w * 0.668
            pts_w = [
                Vector((0.0, recurve_y(zc - hw * sign), zc - hw * sign)),
                Vector((0.0, recurve_y(zc), zc)),
                Vector((0.0, recurve_y(zc + hw * sign), zc + hw * sign)),
            ]
            gb.add_tube(
                "metal", pts_w,
                [(rx_w * 0.96, ry_w * 0.96), (rx_w * 1.07, ry_w * 1.07), (rx_w * 0.96, ry_w * 0.96)],
                p_silver, segs=10, profile_fn=_comp_profile,
                up_hint=Vector((1.0, 0.0, 0.0)), smooth=False,
            )

        # Sculpted silver string-bridge saddle on the +Y face of the siyah shoulder (u=0.76)
        zb = sign * 0.508
        gb.add_bevel_box("metal", (0.0, recurve_y(zb) + 0.014, zb), (0.018, 0.014, 0.022), p_silver, bevel=0.0022)

        # Gleaming silver recurve siyah tip caps (u = 0.93 .. 1.02)
        tip_pts = [
            Vector((0.0, recurve_y(0.622), sign * 0.622)),
            Vector((0.0, recurve_y(0.652), sign * 0.652)),
            Vector((0.0, recurve_y(0.668) - 0.010, sign * 0.674)),
        ]
        gb.add_tube(
            "metal", tip_pts,
            [(0.0125, 0.0145), (0.0105, 0.0125), (0.0038, 0.0045)],
            p_silver, segs=8, up_hint=Vector((1.0, 0.0, 0.0)), smooth=False,
        )

    # 4) Taut Silver-Gray Bowstring routed authentically over the siyah string bridges & siyah grooves!
    str_y = 0.242
    str_pts = [
        Vector((0.0, recurve_y(0.652) + 0.010, -0.652)),
        Vector((0.0, recurve_y(0.585) + 0.017, -0.585)),
        Vector((0.0, str_y, -0.508)),
        Vector((0.0, str_y, 0.0)),
        Vector((0.0, str_y, 0.508)),
        Vector((0.0, recurve_y(0.585) + 0.017, 0.585)),
        Vector((0.0, recurve_y(0.652) + 0.010, 0.652)),
    ]
    gb.add_tube("matte", str_pts, 0.0032, p_string, segs=8, smooth=True)
    # Dark slate center serving at arrow nocking point
    gb.add_tube(
        "matte",
        [Vector((0.0, str_y, -0.010)), Vector((0.0, str_y, 0.115))],
        0.0048,
        p_slate_wrap,
        segs=8,
        smooth=True,
    )

    # 5) Distinctive Glowing Frost-Blue Crystal-Tipped Alpine Hunting Arrow (seated ON string, pointing -Y!)
    arr_z = 0.064
    p_nock = Vector((0.0, str_y, arr_z))
    p_pass = Vector((0.0275, recurve_y(arr_z), arr_z))
    arr_dir = (p_pass - p_nock).normalized()
    arr_side = Vector((0.0, 0.0, 1.0)).cross(arr_dir).normalized()
    arr_up = Vector((0.0, 0.0, 1.0))
    arr_yaw = math.atan2(arr_dir.x, -arr_dir.y)  # exact Z rotation mapping Rz(yaw)@Rx(pi/2)@(0,0,1) -> arr_dir
    arr_len = 0.655

    def p_frost_feather(co: Vector, v_norm: Vector, f_norm: Vector):
        d_vec = co - p_nock
        r_out = (d_vec - arr_dir * d_vec.dot(arr_dir)).length
        t = max(0.0, min(1.0, (r_out - 0.005) / 0.021))
        col = mix3(c_fl_base, c_fl_tip, t)
        return (col[0], col[1], col[2], 1.0)

    # Dark alpine ash shaft (from string nock forward along arr_dir)
    gb.add_tube(
        "matte",
        [p_nock + arr_dir * 0.002, p_nock + arr_dir * arr_len],
        0.0054,
        p_ash_dark,
        segs=10,
        smooth=True,
    )
    # Silver nock collar & fletching thread bindings
    gb.add_tube(
        "metal",
        [p_nock - arr_dir * 0.010, p_nock + arr_dir * 0.018],
        [(0.0046, 0.0064), (0.0065, 0.0065)],
        p_silver, segs=8, smooth=False,
    )
    for d_b in (0.036, 0.165):
        gb.add_tube(
            "metal",
            [p_nock + arr_dir * (d_b - 0.007), p_nock + arr_dir * (d_b + 0.007)],
            0.0066, p_silver, segs=8, smooth=False,
        )

    # 3 icy-white & glacier-blue falcon fletchings
    fletch_o = p_nock + arr_dir * 0.038
    for k in range(3):
        ang = k * (math.tau / 3.0)
        r_dir = (arr_side * math.cos(ang) + arr_up * math.sin(ang)).normalized()
        gb.add_fletching_vane(
            "matte", fletch_o + r_dir * 0.0044, arr_dir, r_dir,
            length=0.125, height=0.022, color_fn=p_frost_feather,
        )

    # Ornate silver arrowhead filigree socket & frost-wing claws
    p_sock = p_nock + arr_dir * (arr_len - 0.036)
    gb.add_tube(
        "metal",
        [p_sock, p_sock + arr_dir * 0.036, p_sock + arr_dir * 0.068],
        [(0.0072, 0.0072), (0.0110, 0.0098), (0.0078, 0.0072)],
        p_silver, segs=8, smooth=False,
    )

    # Glowing Frost-Blue Crystal Broadhead & Frost-Rune Collar (_emissive!)
    frost_c = p_nock + arr_dir * (arr_len + 0.084)
    p_frost = make_emissive_radial_painter(
        frost_c, 0.095, 0xEEFCFF, 0x62DEFF, 0x168BFF, z_scale=1.5
    )
    # Glowing frost-rune collar band just behind the silver socket
    gb.add_tube(
        "emissive",
        [p_sock - arr_dir * 0.024, p_sock - arr_dir * 0.004],
        0.0074, p_frost, segs=8, smooth=False,
    )
    # Main multi-faceted elongated glacial crystal broadhead!
    gb.add_crystal(
        "emissive",
        frost_c,
        radius=0.023,
        height=0.175,
        color_fn=p_frost,
        sides=4,
        waist_frac=0.35,
        rot_euler=(math.pi * 0.5, 0.0, arr_yaw),
        scale_xyz=(1.25, 0.58, 1.0),
    )
    # Twin swept-back crystalline frost-barbs hugging the broadhead flanks!
    for sgn in (-1.0, 1.0):
        c_barb = p_nock + arr_dir * (arr_len + 0.034) + arr_side * (sgn * 0.017)
        gb.add_crystal(
            "emissive",
            c_barb,
            radius=0.0108,
            height=0.074,
            color_fn=p_frost,
            sides=4,
            waist_frac=0.35,
            rot_euler=(math.pi * 0.5, 0.0, arr_yaw - sgn * math.radians(22)),
            scale_xyz=(1.0, 0.62, 1.0),
        )

    return gb.build_objects()


# ==============================================================================
# 5. SAINTE-CROIX MONSTRANCE (gear_wpn_sun_monstrance.glb, ~0.72m)
# ==============================================================================

def build_sun_monstrance():
    gb = GearMeshBuilder("gear_wpn_sun_monstrance")

    p_silver = make_painter(0xD8E0EA, 0x7A8696, 0xFFFFFF, ao_amt=0.16, grain_freq=24.0, grain_amp=0.04, seed=51.0)
    p_silver_hi = make_painter(0xE8EEF6, 0x8E9AA8, 0xFFFFFF, ao_amt=0.14, grain_freq=22.0, grain_amp=0.03, seed=52.0)
    p_velvet = make_painter(0x631922, 0x30090E, 0x8C2A36, ao_amt=0.22, grain_freq=34.0, grain_amp=0.07, seed=53.0)

    # 1) Flared 8-lobed liturgical silver chalice foot (z = -0.160 .. -0.068)
    gb.add_lathe(
        "metal",
        [
            (0.076, -0.160),
            (0.079, -0.152),
            (0.072, -0.142),
            (0.056, -0.128),
            (0.034, -0.106),
            (0.022, -0.084),
            (0.026, -0.074),
            (0.018, -0.068),
        ],
        p_silver,
        segs=16,
        flute_n=8,
        flute_amp=0.0028,
        smooth=True,
        smooth_angle_deg=40.0,
    )

    # 2) Knopped silver stem centered at grip origin (0, 0, 0), z = -0.070 .. +0.195
    gb.add_lathe(
        "metal",
        [
            (0.017, -0.070),
            (0.016, -0.018),
            (0.025, -0.004),
            (0.033, 0.012),   # Central sculpted liturgical knop right above palm!
            (0.025, 0.028),
            (0.016, 0.042),
            (0.017, 0.118),
            (0.028, 0.142),
            (0.038, 0.165),   # Flared Gothic calyx collar supporting sunburst
            (0.046, 0.184),
            (0.034, 0.196),
        ],
        p_silver,
        segs=16,
        smooth=True,
        smooth_angle_deg=42.0,
    )
    # 8 small silver diamond studs around the central stem knop
    for k in range(8):
        a = (k / 8.0) * math.tau
        gb.add_crystal(
            "metal", (0.034 * math.cos(a), 0.034 * math.sin(a), 0.012),
            0.0062, 0.012, p_silver_hi, sides=4, rot_euler=(0.0, 0.0, a),
        )
    # Recessed burgundy-velvet grip sleeves above & below the knop for tactile richness
    for z0, z1 in [(-0.064, -0.020), (0.046, 0.108)]:
        gb.add_lathe("matte", [(0.0182, z0), (0.0188, (z0 + z1) * 0.5), (0.0182, z1)], p_velvet, segs=12, smooth=True)

    # 3) Gleaming Silver Sunburst Crest (centered at (0, 0, +0.345), facing -Y forward & +Y back)
    sun_c = Vector((0.0, 0.0, 0.345))

    # Stepped bevelled silver lunula reliquary frame (XZ ring, r = 0.074, width = 0.028, depth = 0.036)
    gb.add_ring(
        "metal", sun_c, 0.074, 0.074, 0.028, 0.036, p_silver_hi,
        segs_u=32, rot_euler=(math.pi * 0.5, 0.0, 0.0), bevel_oct=True,
    )
    # 12 silver pearl beads mounted cleanly on BOTH front (-Y) and back (+Y) faces of the bezel!
    for k in range(12):
        a = (k / 12.0) * math.tau
        for sy in (-0.0185, 0.0185):
            p_bead = sun_c + Vector((0.074 * math.cos(a), sy, 0.074 * math.sin(a)))
            gb.add_sphere("metal", p_bead, 0.0052, p_silver_hi, segs=8, rings=6)

    # Delicate silver crescent lunette clip cradling the lower arc of the glowing wafer orb
    lun_pts = []
    for i in range(13):
        a = math.radians(-145 + i * (110.0 / 12.0))
        lun_pts.append(sun_c + Vector((0.056 * math.cos(a), -0.015, 0.056 * math.sin(a))))
    gb.add_tube("metal", lun_pts, 0.0038, p_silver_hi, segs=6, smooth=True)

    # 14 Bilaterally Mirror-Symmetric Sculpted Silver Sunbeams radiating around the lunula!
    # k=4 (90 deg) hosts the Silver Cross Finial and k=12 (270 deg) joins the Gothic chalice calyx cleanly!
    for k in range(16):
        if k in (4, 12):
            continue
        ang = (k / 16.0) * math.tau
        if k % 2 == 0:
            is_horiz = (k in (0, 8))
            gb.add_sunbeam_ray(
                "metal", sun_c, ang, r_start=0.083, length=0.114 if is_horiz else 0.102,
                base_w=0.018 if is_horiz else 0.0155,
                thickness=0.012, color_fn=p_silver_hi, wavy_amp=0.0,
            )
        else:
            gb.add_sunbeam_ray(
                "metal", sun_c, ang, r_start=0.083, length=0.076,
                base_w=0.0125, thickness=0.0095, color_fn=p_silver,
                wavy_amp=0.0068, wavy_cycles=1.5, steps=12,
            )

    # Liturgical Silver Cross Finial crowning top of sunburst (z = +0.472 .. +0.560)
    gb.add_sphere("metal", (0.0, 0.0, 0.476), 0.0135, p_silver_hi, segs=10, rings=8)
    gb.add_cross_finial("metal", (0.0, 0.0, 0.484), height=0.076, width=0.058, thickness=0.011, color_fn=p_silver_hi)

    # 4) Glowing Warm-Gold Central Consecrated Wafer Orb (_emissive!)
    p_wafer = make_emissive_radial_painter(sun_c, 0.062, 0xFFFBE0, 0xFFCA3C, 0xF08B12, z_scale=1.0)
    gb.add_sphere(
        "emissive", sun_c, radius=0.060, color_fn=p_wafer,
        segs=20, rings=14, scale_xyz=(1.0, 0.34, 1.0), smooth=True,
    )

    return gb.build_objects()


# ==============================================================================
# 6. BELL-BRONZE MONSTRANCE (gear_wpn_abbey_censer_flail.glb, ~0.84m)
# ==============================================================================

def build_abbey_monstrance():
    gb = GearMeshBuilder("gear_wpn_abbey_censer_flail")

    p_bronze = make_painter(0xC98D32, 0x5C380E, 0xF7CF72, ao_amt=0.20, grain_freq=22.0, grain_amp=0.06, seed=61.0)
    p_gold_brz = make_painter(0xE0A83E, 0x734B12, 0xFFE38E, ao_amt=0.16, grain_freq=20.0, grain_amp=0.05, seed=62.0)
    p_dark_inlay = make_painter(0x451D15, 0x210B07, 0x6E3224, ao_amt=0.25, grain_freq=34.0, grain_amp=0.08, seed=63.0)

    # 1) Broad 8-lobed stepped cathedral plinth foot (z = -0.180 .. -0.078)
    gb.add_lathe(
        "metal",
        [
            (0.094, -0.180),
            (0.096, -0.168),
            (0.084, -0.158),
            (0.080, -0.146),
            (0.062, -0.132),
            (0.044, -0.110),
            (0.032, -0.090),
            (0.036, -0.082),
            (0.024, -0.076),
        ],
        p_bronze,
        segs=8,
        smooth=False,
    )
    # 8 miniature radiating Gothic buttress ribs along the stepped cathedral foot
    for k in range(8):
        a = (k / 8.0) * math.tau + math.pi / 8.0
        ca, sa = math.cos(a), math.sin(a)
        gb.add_tube(
            "metal",
            [Vector((0.088 * ca, 0.088 * sa, -0.166)), Vector((0.058 * ca, 0.058 * sa, -0.125)), Vector((0.030 * ca, 0.030 * sa, -0.084))],
            [(0.0055, 0.007), (0.005, 0.006), (0.0042, 0.005)],
            p_gold_brz, segs=6, smooth=False,
        )

    # 2) Heavy Cast Bell-Bronze Fluted Scepter Shaft & Gothic Turret Knop (z = -0.08 .. +0.21)
    gb.add_lathe(
        "metal",
        [
            (0.022, -0.078),
            (0.023, 0.092),
            (0.036, 0.104),
            (0.046, 0.122),
            (0.046, 0.164),
            (0.034, 0.182),
            (0.026, 0.194),
            (0.044, 0.212),
        ],
        p_bronze,
        segs=16,
        flute_n=8,
        flute_amp=0.0020,
        smooth=False,
    )
    # Dark burgundy-walnut fluted grip sleeves centered around grip origin (0, 0, 0)
    gb.add_lathe("matte", [(0.0238, -0.058), (0.0246, 0.0), (0.0238, 0.058)], p_dark_inlay, segs=12, smooth=True)
    # Cast bronze grip wire collars
    for z_w in (-0.060, -0.020, 0.020, 0.060):
        gb.add_ring("metal", (0.0, 0.0, z_w), 0.0255, 0.0255, 0.005, 0.006, p_gold_brz, segs_u=14)

    # 6 miniature Gothic turret buttress fins around the cathedral node (z = +0.105 .. +0.185)
    for k in range(6):
        a = (k / 6.0) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        gb.add_bevel_box(
            "metal", (0.046 * ca, 0.046 * sa, 0.144), (0.013, 0.009, 0.068), p_gold_brz,
            bevel=0.0018, rot_euler=(0.0, 0.0, a),
        )
        # Tiny pointed spire cap on each turret buttress
        gb.add_lathe(
            "metal", [(0.007, 0.176), (0.0015, 0.198)], p_gold_brz,
            segs=4, offset=(0.046 * ca, 0.046 * sa, 0.0), smooth=False,
        )

    # 3) Wide Gothic Corbel Ledge & Twin Flanking Cathedral Pinnacle Towers
    gb.add_bevel_box("metal", (0.0, 0.0, 0.214), (0.265, 0.044, 0.024), p_bronze, bevel=0.004)
    gb.add_bevel_box("metal", (0.0, 0.0, 0.198), (0.165, 0.036, 0.020), p_gold_brz, bevel=0.003)

    # Twin Gothic flanking pinnacles at x = +/- 0.118, z = +0.22 .. +0.505
    for sgn in (-1.0, 1.0):
        px = sgn * 0.118
        gb.add_bevel_box("metal", (px, 0.0, 0.320), (0.028, 0.030, 0.195), p_bronze, bevel=0.0035)
        # Decorative dark inset lancet panel on front & back of tower
        gb.add_bevel_box("matte", (px, 0.0, 0.322), (0.012, 0.0325, 0.130), p_dark_inlay, bevel=0.0015)
        # Molded cornice collar + slender tapered Gothic pinnacle spire
        gb.add_bevel_box("metal", (px, 0.0, 0.422), (0.036, 0.038, 0.016), p_gold_brz, bevel=0.0025)
        gb.add_lathe(
            "metal",
            [(0.018, 0.428), (0.013, 0.462), (0.007, 0.492), (0.002, 0.514)],
            p_gold_brz, segs=4, offset=(px, 0.0, 0.0), rot_euler=(0.0, 0.0, math.pi * 0.25), smooth=False,
        )

    # 4) Ornate Gothic Trefoil Frame cradling the central chamber (center z = +0.360)
    heart_c = Vector((0.0, 0.0, 0.360))
    # Outer pointed Gothic ogee-arch bezel uniting the corbel (z=0.218) cleanly to the spire plinth (z=0.486)
    for sgn in (-1.0, 1.0):
        arch_pts = []
        for i in range(13):
            t = i / 12.0
            ang = math.radians(-3.0 + t * 93.0)
            ax = sgn * (0.098 * math.cos(ang) * (1.0 - 0.12 * t))
            az = 0.232 + 0.234 * math.sin(ang) + 0.020 * (t ** 2)
            arch_pts.append(Vector((ax, 0.0, az)))
        gb.add_tube(
            "metal", arch_pts, (0.014, 0.020), p_gold_brz,
            segs=8, up_hint=Vector((0.0, 1.0, 0.0)), smooth=False,
        )

    # Three intersecting sculpted bronze trefoil tracery lobes!
    trefoil_lobes = [
        (0.0, 0.412, 0.056),      # Upper lobe
        (-0.044, 0.336, 0.054),   # Left lower lobe
        (0.044, 0.336, 0.054),    # Right lower lobe
    ]
    for lx, lz, lr in trefoil_lobes:
        gb.add_ring(
            "metal", (lx, 0.0, lz), lr, lr, 0.015, 0.028, p_gold_brz,
            segs_u=22, rot_euler=(math.pi * 0.5, 0.0, 0.0), bevel_oct=True,
        )

    # 5) 12 Sculpted Golden-Bronze Alternating Straight & Wavy Sunbeams!
    # Bilaterally symmetric 290-deg glory halo seated slightly behind front trefoil plane (y=+0.014)
    # so zero beams clip the stem or spire while all 12 burst proudly past the Gothic shrine!
    ray_origin = Vector((0.0, 0.014, 0.360))
    for k in range(12):
        ang_deg = -55.0 + k * (290.0 / 11.0)
        ang = math.radians(ang_deg)
        # Mirror-symmetric alternation (6 straight lancets + 6 wavy flames): S,W,S,W,S,W | W,S,W,S,W,S
        is_straight = (k % 2 == 0) if k < 6 else (k % 2 == 1)
        if is_straight:
            gb.add_sunbeam_ray(
                "metal", ray_origin, ang, r_start=0.092, length=0.142,
                base_w=0.022, thickness=0.013, color_fn=p_gold_brz, wavy_amp=0.0,
            )
        else:
            gb.add_sunbeam_ray(
                "metal", ray_origin, ang, r_start=0.092, length=0.104,
                base_w=0.015, thickness=0.0105, color_fn=p_bronze,
                wavy_amp=0.0085, wavy_cycles=1.6, steps=14,
            )

    # 6) Towering Pierced Gothic Spire Crown (z = +0.478 .. +0.660)
    gb.add_bevel_box("metal", (0.0, 0.0, 0.486), (0.092, 0.054, 0.020), p_bronze, bevel=0.003)
    # 4 corner Gothic spire turret columns framing an open glowing belfry lantern!
    for sx in (-0.028, 0.028):
        for sy in (-0.020, 0.020):
            gb.add_bevel_box("metal", (sx, sy, 0.524), (0.011, 0.011, 0.064), p_gold_brz, bevel=0.0018)
    # Warm consecrated belfry ember glow inside the spire turret
    p_spire_glow = make_emissive_radial_painter(Vector((0.0, 0.0, 0.522)), 0.032, 0xFFF7D0, 0xFFAE22, 0xD94E08)
    gb.add_crystal("emissive", (0.0, 0.0, 0.522), 0.017, 0.048, p_spire_glow, sides=6)

    # Steeply tapered crocket-studded Gothic spire roof + crowning trefoil cross!
    gb.add_lathe(
        "metal",
        [
            (0.044, 0.552),
            (0.038, 0.562),
            (0.028, 0.584),
            (0.016, 0.610),
            (0.008, 0.625),
        ],
        p_bronze, segs=4, rot_euler=(0.0, 0.0, math.pi * 0.25), smooth=False,
    )
    # Tiny sculpted crocket buds climbing the 4 spire ridges
    for z_cr, r_cr in [(0.568, 0.035), (0.592, 0.024), (0.612, 0.014)]:
        for k in range(4):
            a = k * math.pi * 0.5 + math.pi * 0.25
            gb.add_sphere("metal", (r_cr * math.cos(a), r_cr * math.sin(a), z_cr), 0.0048, p_gold_brz, segs=6, rings=5)

    gb.add_cross_finial("metal", (0.0, 0.0, 0.618), height=0.046, width=0.036, thickness=0.0085, color_fn=p_gold_brz)

    # 7) Radiant Golden-Amber Consecrated Heart Relic (_emissive!)
    # Sculpted 3D faceted sacred heart centered cleanly inside the trefoil frame
    p_heart = make_emissive_radial_painter(
        Vector((0.0, 0.0, 0.366)), 0.068, 0xFFFBE2, 0xFFBF24, 0xF25C08, z_scale=0.92
    )
    bm_h = bmesh.new()
    n_u = 20
    # Heart contour in XZ plane + faceted front/back crystal apexes along +/-Y!
    ring_out = []
    ring_mid_f = []
    ring_mid_b = []
    for i in range(n_u):
        t = (i / n_u) * math.tau
        # Classic rich parametric heart curve scaled to width ~0.092m, height ~0.105m
        hx = 16.0 * (math.sin(t) ** 3)
        hz = 13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t)
        sx = hx * 0.00295
        sz = 0.368 + hz * 0.00325
        ring_out.append(bm_h.verts.new(Vector((sx, 0.0, sz))))
        ring_mid_f.append(bm_h.verts.new(Vector((sx * 0.66, -0.0175, 0.365 + (sz - 0.365) * 0.66))))
        ring_mid_b.append(bm_h.verts.new(Vector((sx * 0.66, 0.0175, 0.365 + (sz - 0.365) * 0.66))))

    v_cf = bm_h.verts.new(Vector((0.0, -0.0255, 0.364)))
    v_cb = bm_h.verts.new(Vector((0.0, 0.0255, 0.364)))
    for i in range(n_u):
        inext = (i + 1) % n_u
        bm_h.faces.new((ring_out[i], ring_out[inext], ring_mid_f[inext], ring_mid_f[i]))
        bm_h.faces.new((ring_mid_f[i], ring_mid_f[inext], v_cf))
        bm_h.faces.new((ring_out[inext], ring_out[i], ring_mid_b[i], ring_mid_b[inext]))
        bm_h.faces.new((ring_mid_b[inext], ring_mid_b[i], v_cb))
    gb.add_bmesh_part("emissive", bm_h, p_heart, smooth=False)

    return gb.build_objects()


# ==============================================================================
# 7. PENITENT'S WARM CENSER (gear_wpn_penitent_censer.glb, ~0.78m)
# ==============================================================================

def build_penitent_censer():
    gb = GearMeshBuilder("gear_wpn_penitent_censer")

    p_brass = make_painter(0xC99842, 0x694A18, 0xF5D27E, ao_amt=0.20, grain_freq=28.0, grain_amp=0.08, seed=71.0)
    p_brass_dark = make_painter(0x9E732B, 0x4E340E, 0xD4A855, ao_amt=0.22, grain_freq=32.0, grain_amp=0.09, seed=72.0)
    p_leather = make_painter(0x4E2E1A, 0x261309, 0x72482D, ao_amt=0.24, grain_freq=38.0, grain_amp=0.09, seed=73.0)

    # Delicate pale warm-ivory incense smoke curls fading brighter toward upper tips
    c_smoke_lo = hex_lin(0xC8C0B6)
    c_smoke_hi = hex_lin(0xF5F2EC)

    def p_incense(co: Vector, v_norm: Vector, f_norm: Vector):
        tz = max(0.0, min(1.0, (co.z - 0.25) / 0.20))
        col = mix3(c_smoke_lo, c_smoke_hi, tz)
        lit = 0.88 + 0.14 * max(0.0, v_norm.z * 0.6 - v_norm.y * 0.4)
        col = scale3(col, lit)
        return (col[0], col[1], col[2], 1.0)

    # 1) Cross-Capped Antique Brass Pommel & Scepter Stem (z = -0.18 .. +0.35)
    # Inverted sanctuary cross cap at the pommel bottom (z = -0.18 .. -0.115)
    gb.add_cross_finial(
        "metal", (0.0, 0.0, -0.112), height=0.068, width=0.044, thickness=0.010,
        color_fn=p_brass, rot_euler=(math.pi, 0.0, 0.0),
    )
    # Turned hammered-brass pommel & guard collars framing grip origin (0, 0, 0)
    gb.add_lathe(
        "metal",
        [
            (0.012, -0.122),
            (0.024, -0.106),
            (0.027, -0.092),
            (0.018, -0.082),
        ],
        p_brass, segs=12, smooth=False,
    )
    # Worn dark-umber leather grip wrap (z = -0.084 .. +0.084)
    grip_prof = []
    for k in range(8):
        z0 = -0.082 + k * (0.164 / 8.0)
        grip_prof.append((0.0188, z0))
        grip_prof.append((0.0212, z0 + 0.082 / 8.0))
    grip_prof.append((0.0188, 0.082))
    gb.add_lathe("matte", grip_prof, p_leather, segs=14, smooth=True, smooth_angle_deg=46.0)

    # Upper guard collar, pilgrim medallion node, and tapering brass scepter rod
    gb.add_lathe(
        "metal",
        [
            (0.018, 0.082),
            (0.027, 0.094),
            (0.025, 0.106),
            (0.016, 0.116),
            (0.015, 0.195),
            (0.023, 0.210),   # Pilgrim collar knop
            (0.023, 0.222),
            (0.0145, 0.236),
            (0.0140, 0.345),
        ],
        p_brass, segs=14, smooth=True, smooth_angle_deg=42.0,
    )

    # 2) Arched Hammered-Brass Shepherd-Arm extending forward (-Y)
    # Sweeps gracefully from (0, 0, 0.34) over apex (0, -0.115, 0.545) to hook tip (0, -0.235, 0.470)
    cen_y = -0.235
    arm_pts = [
        Vector((0.0, 0.000, 0.335)),
        Vector((0.0, -0.006, 0.390)),
        Vector((0.0, -0.024, 0.448)),
        Vector((0.0, -0.056, 0.502)),
        Vector((0.0, -0.098, 0.538)),
        Vector((0.0, -0.145, 0.548)),
        Vector((0.0, -0.192, 0.535)),
        Vector((0.0, -0.226, 0.506)),
        Vector((0.0, cen_y, 0.468)),
    ]
    arm_rads = [
        (0.0140, 0.0140), (0.0132, 0.0135), (0.0124, 0.0132),
        (0.0118, 0.0128), (0.0112, 0.0124), (0.0108, 0.0120),
        (0.0102, 0.0114), (0.0094, 0.0102), (0.0085, 0.0085),
    ]
    gb.add_tube("metal", arm_pts, arm_rads, p_brass, segs=10, up_hint=Vector((1.0, 0.0, 0.0)), smooth=True)

    # Forged brass C-scroll support brace under the shepherd arch!
    scroll_pts = [
        Vector((0.0, -0.008, 0.310)),
        Vector((0.0, -0.044, 0.345)),
        Vector((0.0, -0.072, 0.398)),
        Vector((0.0, -0.088, 0.456)),
        Vector((0.0, -0.114, 0.504)),
        Vector((0.0, -0.142, 0.540)),
    ]
    gb.add_tube("metal", scroll_pts, (0.0065, 0.0085), p_brass_dark, segs=8, up_hint=Vector((1.0, 0.0, 0.0)), smooth=False)
    # Curled scroll rosette inside the brace elbow
    gb.add_ring(
        "metal", (0.0, -0.048, 0.415), 0.020, 0.020, 0.0065, 0.0075, p_brass_dark,
        segs_u=16, rot_euler=(0.0, math.pi * 0.5, 0.0),
    )

    # Sanctuary Brass Cross Finial crowning the arch apex (z = +0.548 .. +0.606)
    gb.add_sphere("metal", (0.0, -0.145, 0.554), 0.0115, p_brass, segs=8, rings=6)
    gb.add_cross_finial("metal", (0.0, -0.145, 0.558), height=0.050, width=0.038, thickness=0.0085, color_fn=p_brass)

    # Suspension ring & triple-chain swivel cap at forward tip (0, -0.235, +0.460)
    gb.add_ring(
        "metal", (0.0, cen_y, 0.456), 0.014, 0.014, 0.0058, 0.0058, p_brass,
        segs_u=14, rot_euler=(0.0, math.pi * 0.5, 0.0),
    )
    gb.add_lathe(
        "metal",
        [(0.022, 0.432), (0.028, 0.440), (0.016, 0.448)],
        p_brass, segs=12, offset=(0.0, cen_y, 0.0), smooth=False,
    )

    # 3) 3 Crisp Interlocking Brass Chains descending to the Thurible Rim with generous dome clearance!
    # Angles 20, 140, 260 deg keep all 3 chains unmistakably separated in 3/4 view!
    chain_angles = [math.radians(20), math.radians(140), math.radians(260)]
    for ang in chain_angles:
        ca, sa = math.cos(ang), math.sin(ang)
        p_top = Vector((0.024 * ca, cen_y + 0.024 * sa, 0.434))
        p_bot = Vector((0.084 * ca, cen_y + 0.084 * sa, 0.192))
        gb.add_chain("metal", p_top, p_bot, p_brass, n_links=10, link_w=0.0115, wire_r=0.0026)
        # Brass eyelet lug seated cleanly on the thurible bowl rim
        gb.add_ring(
            "metal", (0.084 * ca, cen_y + 0.084 * sa, 0.186),
            0.010, 0.010, 0.0048, 0.0052, p_brass_dark,
            segs_u=10, rot_euler=(math.pi * 0.5, 0.0, ang),
        )

    # 4) Sculpted Pierced-Brass Domed Thurible (centered at x=0, y=-0.235, z=+0.056..+0.314)
    # Hammered gadrooned lower brass fire-bowl & bottom acorn drop finial
    gb.add_lathe(
        "metal",
        [
            (0.003, 0.056),
            (0.013, 0.070),
            (0.009, 0.082),
            (0.032, 0.092),
            (0.056, 0.114),
            (0.072, 0.146),
            (0.078, 0.178),
            (0.085, 0.186),   # Flared hammered rim molding
            (0.078, 0.193),
            (0.062, 0.184),   # Inner lip rim framing the ember bed
            (0.056, 0.162),
        ],
        p_brass,
        segs=24,
        flute_n=12,
        flute_amp=0.0026,
        offset=(0.0, cen_y, 0.0),
        smooth=True,
        smooth_angle_deg=42.0,
    )

    # Pierced-Brass Domed Lid with 6 REAL Open Gothic Lancet Vents! (z = +0.198 .. +0.314)
    # Lower scalloped dome rim ring (leaves a warm glowing ember slit above the fire-bowl!)
    gb.add_ring(
        "metal", (0.0, cen_y, 0.205), 0.072, 0.072, 0.010, 0.013, p_brass,
        segs_u=24, bevel_oct=True,
    )
    # Equatorial pierced brass hoop halfway up the dome (cleanly inside the 3 descending chains!)
    gb.add_ring(
        "metal", (0.0, cen_y, 0.252), 0.052, 0.052, 0.0080, 0.0090, p_brass_dark,
        segs_u=24, bevel_oct=True,
    )
    # 6 Curved Brass Dome Meridian Ribs sweeping from lower rim up to cupola crown!
    for k in range(6):
        ang = (k / 6.0) * math.tau + math.radians(20)
        ca, sa = math.cos(ang), math.sin(ang)
        rib_pts = []
        for s in range(9):
            t = s / 8.0
            phi = t * math.pi * 0.44
            rr = 0.071 * math.cos(phi) * (1.0 - 0.06 * math.sin(t * math.pi))
            zz = 0.205 + 0.086 * math.sin(phi)
            rib_pts.append(Vector((rr * ca, cen_y + rr * sa, zz)))
        gb.add_tube("metal", rib_pts, (0.0060, 0.0050), p_brass, segs=6, smooth=False)

    # Domed Gothic Cupola Cap & Miniature Finial Spire atop lid (z = +0.278 .. +0.314)
    gb.add_lathe(
        "metal",
        [
            (0.025, 0.278),
            (0.022, 0.288),
            (0.011, 0.296),
            (0.014, 0.302),
            (0.004, 0.314),
        ],
        p_brass, segs=12, offset=(0.0, cen_y, 0.0), smooth=False,
    )

    # 5) Warm Forgiven Orange-Amber Glowing Charcoal Embers (_emissive!)
    ember_c = Vector((0.0, cen_y, 0.194))
    p_ember = make_emissive_radial_painter(
        ember_c, 0.064, 0xFFE378, 0xFF7514, 0xBA2804, z_scale=0.95
    )
    # Glowing inner charcoal mound nestled inside the fire-bowl and visible through all 6 dome vents!
    gb.add_sphere(
        "emissive", Vector((0.0, cen_y, 0.188)), radius=0.056, color_fn=p_ember,
        segs=14, rings=10, scale_xyz=(1.0, 1.0, 0.85), smooth=False,
    )
    # 9 faceted glowing charcoal coal chunks piled organically on top of the ember bed
    coal_specs = [
        (0.000, 0.000, 0.232, 0.018, 0.028, (0.2, 0.3, 0.1)),
        (0.028, 0.018, 0.214, 0.016, 0.024, (0.5, -0.2, 0.8)),
        (-0.026, 0.022, 0.216, 0.015, 0.025, (-0.3, 0.4, 1.2)),
        (0.022, -0.026, 0.212, 0.016, 0.024, (0.4, 0.6, 2.1)),
        (-0.024, -0.022, 0.215, 0.015, 0.026, (-0.6, -0.3, 0.5)),
        (0.038, -0.004, 0.198, 0.014, 0.022, (0.8, 0.2, 1.7)),
        (-0.036, 0.004, 0.199, 0.014, 0.022, (-0.7, 0.3, 2.5)),
        (0.004, 0.036, 0.200, 0.014, 0.022, (0.3, -0.8, 0.9)),
        (-0.005, -0.036, 0.198, 0.014, 0.022, (-0.2, 0.7, 1.4)),
    ]
    for dx, dy, cz, cr, ch, rot in coal_specs:
        gb.add_crystal(
            "emissive", (dx, cen_y + dy, cz), radius=cr, height=ch,
            color_fn=p_ember, sides=5, waist_frac=0.45, rot_euler=rot,
        )

    # 6) Delicate Pale Sculpted Incense Curls rising gracefully from the pierced dome vents (_matte)
    curl_specs = [
        # (start_ang, r_base, z_start, z_end, swirl_amp, phase)
        (math.radians(55), 0.028, 0.258, 0.412, 0.012, 0.0),
        (math.radians(175), 0.026, 0.264, 0.398, 0.011, 2.1),
        (math.radians(295), 0.027, 0.260, 0.418, 0.012, 4.2),
    ]
    for a0, rb, z0, z1, amp, ph in curl_specs:
        pts_s = []
        rads_s = []
        n_s = 14
        for i in range(n_s):
            t = i / (n_s - 1)
            z = z0 + t * (z1 - z0)
            # Gently spiral inward slightly so smoke weaves neatly inside the 3 brass chains!
            r_cur = rb * (1.0 - 0.38 * t) + amp * math.sin(t * 2.2 * math.pi + ph) * math.sin(t * math.pi)
            ang = a0 + t * 1.15 + 0.35 * math.cos(t * 2.0 * math.pi + ph)
            pts_s.append(Vector((r_cur * math.cos(ang), cen_y + r_cur * math.sin(ang), z)))
            # Soft wispy elliptical smoke ribbon tapering to a delicate point
            w_maj = (0.0068 * math.sin(t * math.pi) + 0.0022) * (1.0 - 0.65 * t)
            w_min = w_maj * 0.48
            rads_s.append((max(0.0012, w_maj), max(0.0008, w_min)))
        gb.add_tube("matte", pts_s, rads_s, p_incense, segs=8, smooth=True)

    return gb.build_objects()


# ==============================================================================
# PURE BLENDER + NUMPY 4x2 STUDIO SHOWCASE QA RENDERER (Zero PIL Dependency)
# ==============================================================================

# Minimal 5x7 crisp bitmap font for contact-sheet cell labels
_FONT_5X7 = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01111", "10000", "10000", "10111", "10001", "10001", "01110"],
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
    "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
    ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
    "'": ["00100", "00100", "00000", "00000", "00000", "00000", "00000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def _draw_label_bar(tile_rgb: np.ndarray, text: str):
    """Overlays a dark medieval banner bar + crisp parchment text onto bottom of a 320x320 tile."""
    h, w, _ = tile_rgb.shape
    bar_h = 24
    # Semi-opaque warm charcoal banner with thin gold top border
    tile_rgb[h - bar_h:, :, :] = (tile_rgb[h - bar_h:, :, :].astype(np.float32) * 0.25 + np.array([16, 15, 21]) * 0.75).astype(np.uint8)
    tile_rgb[h - bar_h:h - bar_h + 1, :, :] = (168, 134, 68)

    s = text.upper()
    scale = 1 if len(s) > 25 else 2
    char_w = 6 * scale
    text_w = len(s) * char_w - scale
    x0 = max(6, (w - text_w) // 2)
    y0 = h - bar_h + max(4, (bar_h - 7 * scale) // 2)

    fg = np.array([242, 232, 206], dtype=np.uint8)
    for idx, ch in enumerate(s):
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        gx = x0 + idx * char_w
        for row_i, row_str in enumerate(glyph):
            for col_i, bit in enumerate(row_str):
                if bit == "1":
                    py = y0 + row_i * scale
                    px = gx + col_i * scale
                    if 0 <= py < h - scale + 1 and 0 <= px < w - scale + 1:
                        tile_rgb[py:py + scale, px:px + scale] = fg


def _setup_studio_scene(res_x: int = 320, res_y: int = 320):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except Exception:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Punchy"
    except Exception:
        pass
    scene.view_settings.exposure = 0.20

    world = bpy.data.worlds.new("GearQAWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.055, 0.058, 0.078, 1.0)
        bg.inputs[1].default_value = 0.72

    # 3-point warm medieval studio lighting (Key, Fill, Rim)
    light_specs = [
        ("Key", 130.0, (1.00, 0.92, 0.80), (2.2, -2.6, 2.4), (56, 0, 38)),
        ("Fill", 62.0, (0.72, 0.84, 1.00), (-2.4, -2.0, 1.6), (68, 0, -48)),
        ("Rim", 135.0, (1.00, 0.80, 0.50), (-0.4, 2.5, 2.2), (120, 0, 172)),
    ]
    for lname, energy, col, loc, rot in light_specs:
        ld = bpy.data.lights.new(lname, type="AREA")
        ld.energy = energy
        ld.color = col
        ld.size = 2.2
        lo = bpy.data.objects.new(lname, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot)


def _measure_meshes(objs):
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    total_tris = 0
    for o in objs:
        if o.type != "MESH" or not o.data:
            continue
        for p in o.data.polygons:
            total_tris += max(1, len(p.vertices) - 2)
        for v in o.data.vertices:
            wc = o.matrix_world @ v.co
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)
    return mins, maxs, total_tris


def _render_framed_tile(objs, tmp_png: str, yaw_deg: float, elev_deg: float, pad_factor: float = 1.24, lens: float = 54.0):
    scene = bpy.context.scene
    mins, maxs, _ = _measure_meshes(objs)
    center = (mins + maxs) * 0.5
    # Slight upward center bias so the bottom 24px label bar never overlaps weapon foot!
    size = maxs - mins
    center.z -= size.z * 0.035

    cam_d = bpy.data.cameras.new("QACam")
    cam_d.lens = lens
    cam_d.sensor_width = 36.0
    cam_o = bpy.data.objects.new("QACam", cam_d)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o

    yaw = math.radians(yaw_deg)
    elev = math.radians(elev_deg)
    view_dir = Vector((
        math.sin(yaw) * math.cos(elev),
        -math.cos(yaw) * math.cos(elev),
        math.sin(elev),
    )).normalized()

    # Exact projected screen extents across all 8 AABB corners so every weapon fits tightly!
    fwd = (-view_dir).normalized()
    right = fwd.cross(Vector((0.0, 0.0, 1.0))).normalized()
    up = right.cross(fwd).normalized()

    corners = [
        Vector((x, y, z)) - center
        for x in (mins.x, maxs.x)
        for y in (mins.y, maxs.y)
        for z in (mins.z, maxs.z)
    ]
    max_half_w = max(abs(c.dot(right)) for c in corners)
    max_half_h = max(abs(c.dot(up)) for c in corners)
    max_depth = max(abs(c.dot(fwd)) for c in corners)

    fov_half = math.atan(18.0 / lens)
    req_dist = max(max_half_w, max_half_h) * pad_factor / math.tan(fov_half) + max_depth * 0.72
    cam_pos = center + view_dir * max(req_dist, 0.55)
    cam_o.location = cam_pos
    cam_o.rotation_euler = (center - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()

    scene.render.filepath = tmp_png
    bpy.ops.render.render(write_still=True)

    img = bpy.data.images.load(tmp_png, check_existing=False)
    w, h = img.size[0], img.size[1]
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    rgb = np.flipud((np.clip(px.reshape((h, w, 4))[:, :, :3], 0.0, 1.0) * 255.0).astype(np.uint8))
    return rgb


def _render_scale_lineup_tile(exported_paths: list, tmp_png: str):
    """
    Cell 8: Re-imports all 7 exported Draco GLBs side-by-side at true 1:1 scale
    aligned on a delicate horizontal z = 0 brass grip reference line!
    Also validates round-trip Draco GLB import cleanly.
    """
    clear_scene()
    _setup_studio_scene(320, 320)

    # Arrange 7 items neatly left-to-right with slight yaw so bows/censers show crisp profiles
    placements = [
        (-1.26, 42.0),   # 1. Lantern Stave
        (-0.84, 34.0),   # 2. First Hearth
        (-0.40, 58.0),   # 3. Yew Longbow
        (0.06, 58.0),    # 4. High Crag Recurve
        (0.50, 18.0),    # 5. Sainte-Croix Monstrance
        (0.92, 18.0),    # 6. Bell-Bronze Monstrance
        (1.32, 56.0),    # 7. Penitent's Censer
    ]

    all_meshes = []
    for (glb_path, _label), (x_off, z_yaw) in zip(exported_paths, placements):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=glb_path)
        bpy.context.view_layer.update()
        new_objs = [o for o in bpy.context.scene.objects if o not in before]
        roots = [o for o in new_objs if o.parent is None]
        for r in roots:
            r.location.x += x_off
            r.rotation_euler.z += math.radians(z_yaw)
        bpy.context.view_layer.update()
        for o in new_objs:
            if o.type == "MESH":
                all_meshes.append(o)

    # Thin horizontal brass reference rod at z = 0 (origin / hero palm height) for scale QA
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.0045, depth=3.1, location=(0.03, 0.08, 0.0), rotation=(0.0, math.pi * 0.5, 0.0))
    ref_rod = bpy.context.active_object
    rmat = bpy.data.materials.new("GripRefLine")
    rmat.use_nodes = True
    bsdf = next(n for n in rmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.78, 0.58, 0.22, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.8
    bsdf.inputs["Roughness"].default_value = 0.3
    ref_rod.data.materials.append(rmat)

    tile = _render_framed_tile(all_meshes, tmp_png, yaw_deg=0.0, elev_deg=6.0, pad_factor=1.18, lens=48.0)
    _draw_label_bar(tile, "8. ALL 7 TRUE SCALE (Z=0 GRIP)")
    return tile


# ==============================================================================
# MAIN PIPELINE — SCULPT, EXPORT ALL 7 GLBs & RENDER 4x2 STUDIO CONTACT SHEET
# ==============================================================================

WEAPON_SPECS = [
    ("gear_wpn_lantern_staff",      "1. LANTERN STAVE",    build_lantern_staff,     48.0, 12.0),
    ("gear_wpn_ley_crystal_rod",    "2. FIRST HEARTH",     build_ley_crystal_rod,   36.0, 11.0),
    ("gear_wpn_yew_longbow",        "3. YEW LONGBOW",      build_yew_longbow,       56.0, 10.0),
    ("gear_wpn_recurve_horn_bow",   "4. HIGH CRAG BOW",    build_recurve_horn_bow,  56.0, 10.0),
    ("gear_wpn_sun_monstrance",     "5. SAINTE-CROIX",     build_sun_monstrance,    22.0, 10.0),
    ("gear_wpn_abbey_censer_flail", "6. BELL-BRONZE",      build_abbey_monstrance,  22.0, 10.0),
    ("gear_wpn_penitent_censer",    "7. PENITENT CENSER",  build_penitent_censer,   56.0, 11.0),
]


def main():
    tmp_dir = tempfile.mkdtemp(prefix="mont_gear_arcane_qa_")
    tiles = []
    exported = []

    print("=" * 78)
    print("MONTAILLOU — Building 7 Arcane & Sacred Weapons (Draco GLB + 4x2 QA Sheet)")
    print("=" * 78)

    for stem, short_label, builder_fn, yaw_deg, elev_deg in WEAPON_SPECS:
        clear_scene()
        objs = builder_fn()
        bpy.context.view_layer.update()

        mins, maxs, n_tris = _measure_meshes(objs)
        height = maxs.z - mins.z
        out_glb = os.path.join(GEAR_OUT_DIR, f"{stem}.glb")

        # Export spotless GLB BEFORE adding any QA studio cameras/lights!
        export_gear_glb(out_glb)
        f_kb = os.path.getsize(out_glb) / 1024.0
        print(
            f"  [OK] {stem}.glb  |  H={height:.3f}m (z={mins.z:+.3f}..{maxs.z:+.3f})  "
            f"|  tris={n_tris:4d}  |  meshes={[o.name for o in objs]}  |  {f_kb:.1f} KB"
        )
        exported.append((out_glb, short_label))

        # Render 320x320 studio showcase tile
        _setup_studio_scene(320, 320)
        tmp_png = os.path.join(tmp_dir, f"{stem}.png")
        tile = _render_framed_tile(objs, tmp_png, yaw_deg=yaw_deg, elev_deg=elev_deg)
        _draw_label_bar(tile, f"{short_label} ({height:.2f}M)")
        tiles.append(tile)

    # Cell 8: True-scale side-by-side lineup (round-trip validates all 7 Draco GLBs!)
    lineup_png = os.path.join(tmp_dir, "lineup.png")
    tiles.append(_render_scale_lineup_tile(exported, lineup_png))

    # Stitch 4x2 contact sheet (320x320 per cell)
    cols, rows = 4, 2
    tw, th = 320, 320
    pad = 6
    W = cols * (tw + pad) + pad
    H = rows * (th + pad) + pad
    canvas = np.full((H, W, 3), (18, 17, 24), dtype=np.uint8)

    for idx, tile in enumerate(tiles):
        c = idx % cols
        r = idx // cols
        x0 = pad + c * (tw + pad)
        y0 = pad + r * (th + pad)
        canvas[y0:y0 + th, x0:x0 + tw] = tile

    _write_png_u8(QA_OUT_PATH, canvas)
    print("=" * 78)
    print(f"RENDERED_GEAR_QA_SHEET: {QA_OUT_PATH} ({W}x{H}, 4x2 @ 320x320)")
    print("=" * 78)


if __name__ == "__main__":
    main()
