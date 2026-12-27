r"""
MONTAILLOU: THE SEVEN HEARTHS — Relics & Rings Studio Equipment Sculptor
========================================================================
Self-contained Blender 5.2.1 Python script that sculpts and exports ALL 5 Relics
and ALL 5 Rings (10 Draco-compressed GLBs total) into `D:\Montaillou\models\gear\`,
and renders a crisp 5x2 studio QA contact sheet (300x300 per cell) to:
  `C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\gear_qa\qa_relics_rings.png`

Canonical Blender coordinate convention (exported with export_yup=True, export_apply=True):
  +Z = Up (Three.js +Y)
  -Y = Forward facing viewer (Three.js +Z)
  +X = Character Left (Three.js +X)

Exports (10 GLBs):
  Relics:
    1. gear_rel_shepherd_charm.glb   (Socket_Relic_Hip, z=-0.26..0.0)
    2. gear_rel_locket_drowned.glb   (Socket_Relic_Hip, z=-0.26..0.0)
    3. gear_rel_abbey_rosary.glb     (Socket_Relic_Hip, z=-0.30..0.0)
    4. gear_rel_corvin_astrolabe.glb (Socket_Relic_Float, centered at origin, dia ~0.30m)
    5. gear_rel_hearth_crown.glb     (Socket_Head, inner r=0.118m, outer r=0.138m, z=-0.02..+0.13)
  Rings (Socket_Ring, centered at origin, band r=0.044m, raised bezel facing -Y/+Z):
    6. gear_ring_soot_sparks.glb
    7. gear_ring_karst_signet.glb
    8. gear_ring_warm_ash.glb
    9. gear_ring_inquisitor_seal.glb
   10. gear_ring_smuggler_band.glb
"""

import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from char_rig_core import _write_png_u8  # noqa: E402

OUT_GEAR_DIR = r"D:\Montaillou\models\gear"
QA_OUT_PNG = (
    r"C:\Users\sicky\.gemini\antigravity\brain"
    r"\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\gear_qa\qa_relics_rings.png"
)


# ==============================================================================
# COLOR & PAINTERLY VERTEX-COLOR UTILITIES
# ==============================================================================
def hex_srgb(h: int):
    return (
        ((h >> 16) & 255) / 255.0,
        ((h >> 8) & 255) / 255.0,
        (h & 255) / 255.0,
    )


def srgb_ch_to_lin(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def srgb_to_lin(rgb):
    return (srgb_ch_to_lin(rgb[0]), srgb_ch_to_lin(rgb[1]), srgb_ch_to_lin(rgb[2]))


def lerp3(a, b, t: float):
    t = max(0.0, min(1.0, t))
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def _hash3(x: float, y: float, z: float) -> float:
    v = math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
    return v - math.floor(v)


def _smooth_noise3(x: float, y: float, z: float, freq: float = 40.0) -> float:
    s = (
        math.sin(x * freq * 1.13 + y * freq * 0.71)
        * math.cos(z * freq * 0.97 - x * freq * 0.43)
        + 0.5 * math.sin(y * freq * 1.79 + z * freq * 1.37)
    )
    return max(0.0, min(1.0, 0.5 + 0.35 * s))


def make_painter(
    base_hex: int,
    hi_hex: int,
    lo_hex: int,
    mode: str = "metal_patina",
    noise_amt: float = 0.12,
    freq: float = 55.0,
    axis_dir=None,
    center=None,
    span: float = 0.06,
    alt_hex: int = None,
):
    """Returns a vertex/loop painter (co, face_normal, vert_normal) -> linear (r, g, b)."""
    c_base = hex_srgb(base_hex)
    c_hi = hex_srgb(hi_hex)
    c_lo = hex_srgb(lo_hex)
    c_alt = hex_srgb(alt_hex) if alt_hex is not None else c_hi
    ctr = Vector(center) if center is not None else Vector((0.0, 0.0, 0.0))
    adir = Vector(axis_dir).normalized() if axis_dir is not None else Vector((0.0, 0.0, 1.0))
    inv_span = 1.0 / max(1e-5, span)

    def paint(co: Vector, fn: Vector, vn: Vector):
        # Directional light + soft upward/forward catchlight
        up_t = max(0.0, min(1.0, (vn.z * 0.65 - vn.y * 0.35 + 1.0) * 0.5))
        n_val = _smooth_noise3(co.x, co.y, co.z, freq)

        if mode == "metal_patina":
            # Hammered / burnished medieval metalwork shading
            edge_catch = max(0.0, min(1.0, abs(vn.x) * 0.25 + max(0.0, vn.z) * 0.55 + max(0.0, -vn.y) * 0.45))
            t = max(0.0, min(1.0, 0.30 + 0.50 * up_t + 0.20 * edge_catch + (n_val - 0.5) * noise_amt))
            col = lerp3(c_lo, c_base, t * 1.45) if t < 0.55 else lerp3(c_base, c_hi, (t - 0.55) / 0.45)
        elif mode == "wood_grain":
            # Carved dark rowan-wood grain lines + warm rim highlights
            stripe = 0.5 + 0.5 * math.sin((co.x * 165.0 + co.z * 32.0) + 2.2 * math.sin(co.z * 48.0 + co.y * 90.0))
            t = max(0.0, min(1.0, 0.28 + 0.48 * up_t + (stripe - 0.5) * 0.24 + (n_val - 0.5) * noise_amt))
            col = lerp3(c_lo, c_base, t * 1.5) if t < 0.55 else lerp3(c_base, c_hi, (t - 0.55) / 0.45)
        elif mode == "fabric":
            weave = 0.5 + 0.5 * math.sin(co.x * 240.0 + co.z * 240.0)
            t = max(0.0, min(1.0, 0.25 + 0.58 * up_t + (weave - 0.5) * 0.14 + (n_val - 0.5) * noise_amt))
            col = lerp3(c_lo, c_base, t * 1.4) if t < 0.58 else lerp3(c_base, c_hi, (t - 0.58) / 0.42)
        elif mode == "gem_glow":
            # Crisp faceted gemstone with incandescent table/apex + per-facet sparkle
            d = (co - ctr).dot(adir) * inv_span
            f_spark = _hash3(round(fn.x * 13.0), round(fn.y * 13.0), round(fn.z * 13.0))
            # Facets facing viewer/up sparkle brighter
            glint = max(0.0, min(1.0, 0.35 + 0.45 * max(0.0, fn.dot(adir)) + 0.28 * (f_spark - 0.5)))
            t = max(0.0, min(1.0, 0.45 + 0.40 * d + 0.35 * (glint - 0.5)))
            col = lerp3(c_lo, c_base, t * 1.6) if t < 0.52 else lerp3(c_base, c_hi, (t - 0.52) / 0.48)
        elif mode == "gem_duotone":
            # Blazing dual-hue hearth-crystal (e.g. violet base -> molten amber core/apex)
            d = (co - ctr).dot(adir) * inv_span
            radial = (co - ctr).length * inv_span
            f_spark = _hash3(round(fn.x * 17.0), round(fn.y * 17.0), round(fn.z * 17.0))
            blend = max(0.0, min(1.0, 0.48 + 0.55 * d + 0.25 * (f_spark - 0.5)))
            if blend < 0.45:
                col = lerp3(c_lo, c_base, blend / 0.45)
            elif blend < 0.78:
                col = lerp3(c_base, c_alt, (blend - 0.45) / 0.33)
            else:
                col = lerp3(c_alt, c_hi, (blend - 0.78) / 0.22)
            # Subtle core luminance boost near center
            if radial < 0.45:
                col = lerp3(col, c_hi, (0.45 - radial) * 0.35)
        elif mode == "halo_spark":
            # Radiant crystal sparkle halo: bright core at inner collar -> shimmering tip
            radial = (co - ctr).length * inv_span
            t = max(0.0, min(1.0, radial))
            f_spark = _hash3(round(fn.x * 19.0), round(fn.y * 19.0), round(fn.z * 19.0))
            if t < 0.45:
                col = lerp3(c_hi, c_base, t / 0.45)
            else:
                col = lerp3(c_base, lerp3(c_lo, c_hi, 0.45 + 0.40 * f_spark), (t - 0.45) / 0.55)
        else:
            t = max(0.0, min(1.0, 0.35 + 0.50 * up_t))
            col = lerp3(c_lo, c_hi, t)

        return srgb_to_lin(col)

    return paint


# ==============================================================================
# SCENE & PART ACCUMULATOR ENGINE (1-3 MERGED MESHES PER GLB)
# ==============================================================================
class GearPieceBuilder:
    """Builds clean multi-part BMesh sculptures into matte / metal / emissive buckets."""

    def __init__(
        self,
        prefix: str,
        metal_metallic: float = 0.88,
        metal_roughness: float = 0.25,
        matte_roughness: float = 0.72,
        emissive_strength: float = 2.5,
    ):
        self.prefix = prefix
        self.metal_metallic = metal_metallic
        self.metal_roughness = metal_roughness
        self.matte_roughness = matte_roughness
        self.emissive_strength = emissive_strength
        self.buckets = {"matte": [], "metal": [], "emissive": []}

    def add_bmesh(
        self,
        name: str,
        bm: bmesh.types.BMesh,
        bucket: str,
        painter,
        smooth: bool = True,
        edge_split_deg: float = 48.0,
    ):
        """Finalizes a BMesh part with crisp normals, optional edge-split smoothing, and Col vcols."""
        if len(bm.faces) == 0:
            bm.free()
            return None

        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()

        if smooth:
            for f in bm.faces:
                f.smooth = True
            if edge_split_deg is not None and edge_split_deg < 179.0:
                thresh = math.radians(edge_split_deg)
                sharp_edges = [
                    e
                    for e in bm.edges
                    if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
                ]
                if sharp_edges:
                    bmesh.ops.split_edges(bm, edges=sharp_edges)
                    bm.normal_update()
        else:
            for f in bm.faces:
                f.smooth = False

        mesh = bpy.data.meshes.new(f"{self.prefix}_{name}_Mesh")
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()

        # Paint BYTE_COLOR CORNER attribute named "Col"
        col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = col_attr
        mesh.color_attributes.render_color_index = 0

        n_loops = len(mesh.loops)
        rgba = np.empty((n_loops, 4), dtype=np.float32)
        verts = mesh.vertices
        for poly in mesh.polygons:
            fn = poly.normal
            for li in poly.loop_indices:
                v = verts[mesh.loops[li].vertex_index]
                r, g, b = painter(v.co, fn, v.normal)
                rgba[li, 0] = r
                rgba[li, 1] = g
                rgba[li, 2] = b
                rgba[li, 3] = 1.0
        col_attr.data.foreach_set("color", rgba.ravel())

        obj = bpy.data.objects.new(f"{self.prefix}_{name}", mesh)
        bpy.context.scene.collection.objects.link(obj)
        self.buckets[bucket].append(obj)
        return obj

    def _make_vcol_material(self, mat_name: str, bucket: str):
        mat = bpy.data.materials.new(mat_name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

        if bucket == "emissive":
            bsdf.inputs["Metallic"].default_value = 0.05
            bsdf.inputs["Roughness"].default_value = 0.16
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = self.emissive_strength
        elif bucket == "metal":
            bsdf.inputs["Metallic"].default_value = self.metal_metallic
            bsdf.inputs["Roughness"].default_value = self.metal_roughness
        else:
            bsdf.inputs["Metallic"].default_value = 0.04
            bsdf.inputs["Roughness"].default_value = self.matte_roughness
        return mat

    def finalize_and_export(self, out_path: str):
        """Joins parts into 1-3 clean meshes (<prefix>_matte/metal/emissive) and exports GLB."""
        merged_objs = []
        for bkey in ("matte", "metal", "emissive"):
            objs = [o for o in self.buckets[bkey] if o and o.data and len(o.data.polygons) > 0]
            if not objs:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            if len(objs) > 1:
                bpy.ops.object.join()
            merged = bpy.context.view_layer.objects.active
            merged.name = f"{self.prefix}_{bkey}"
            merged.data.name = f"{self.prefix}_{bkey}_Mesh"

            # Guarantee single "Col" BYTE_COLOR CORNER attribute
            for ca in list(merged.data.color_attributes):
                if ca.name != "Col":
                    merged.data.color_attributes.remove(ca)
            ca = merged.data.color_attributes.get("Col")
            if ca is not None:
                merged.data.color_attributes.active_color = ca
                merged.data.color_attributes.render_color_index = 0

            merged.data.materials.clear()
            mat_label = {"matte": "Matte", "metal": "Metal", "emissive": "Emissive"}[bkey]
            merged.data.materials.append(self._make_vcol_material(f"{self.prefix}_{mat_label}", bkey))
            merged.data.validate(verbose=False)
            merged_objs.append(merged)

        # Apply transforms cleanly
        bpy.ops.object.select_all(action="DESELECT")
        for o in merged_objs:
            o.select_set(True)
        if merged_objs:
            bpy.context.view_layer.objects.active = merged_objs[0]
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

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

        tri_count = 0
        for o in merged_objs:
            o.data.calc_loop_triangles()
            tri_count += len(o.data.loop_triangles)
        sz_kb = os.path.getsize(out_path) / 1024.0
        print(f"EXPORTED: {os.path.basename(out_path)} | meshes={len(merged_objs)} | tris={tri_count} | {sz_kb:.1f} KB")
        return merged_objs


# ==============================================================================
# PROCEDURAL BMESH SCULPTING PRIMITIVES (PURE MATH, ZERO CONTEXT DEPENDENCIES)
# ==============================================================================
def _basis_from_z(z_dir: Vector) -> Matrix:
    """Returns 3x3 orthonormal rotation matrix whose local +Z aligns with z_dir."""
    z = z_dir.normalized()
    ref = Vector((1.0, 0.0, 0.0)) if abs(z.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    y = z.cross(ref).normalized()
    x = y.cross(z).normalized()
    return Matrix((
        (x.x, y.x, z.x),
        (x.y, y.y, z.y),
        (x.z, y.z, z.z),
    ))


def _xform_pt(p: Vector, center: Vector, rot_mat: Matrix = None) -> Vector:
    if rot_mat is not None:
        return center + (rot_mat @ p)
    return center + p


def bm_add_lathe(
    bm: bmesh.types.BMesh,
    profile_rz: list,
    segs: int = 20,
    center=(0.0, 0.0, 0.0),
    rot_mat: Matrix = None,
    scale_xy=(1.0, 1.0),
    cap_bottom: bool = True,
    cap_top: bool = True,
    angle_offset: float = 0.0,
    radial_mod_fn=None,
):
    """Revolves a list of (radius, z) points around local +Z to form a watertight solid."""
    ctr = Vector(center)
    sx, sy = scale_xy
    rings = []
    for r, z in profile_rz:
        if r <= 1e-6:
            v = bm.verts.new(_xform_pt(Vector((0.0, 0.0, z)), ctr, rot_mat))
            rings.append([v])
        else:
            ring = []
            for i in range(segs):
                a = angle_offset + (i / segs) * math.tau
                rm = r * radial_mod_fn(a, z) if radial_mod_fn is not None else r
                p = Vector((rm * sx * math.cos(a), rm * sy * math.sin(a), z))
                ring.append(bm.verts.new(_xform_pt(p, ctr, rot_mat)))
            rings.append(ring)

    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        if len(r0) == 1 and len(r1) == 1:
            continue
        elif len(r0) == 1:
            v0 = r0[0]
            for i in range(segs):
                try:
                    bm.faces.new((v0, r1[(i + 1) % segs], r1[i]))
                except ValueError:
                    pass
        elif len(r1) == 1:
            v1 = r1[0]
            for i in range(segs):
                try:
                    bm.faces.new((r0[i], r0[(i + 1) % segs], v1))
                except ValueError:
                    pass
        else:
            for i in range(segs):
                ni = (i + 1) % segs
                try:
                    bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
                except ValueError:
                    pass

    if cap_bottom and len(rings[0]) > 2:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_top and len(rings[-1]) > 2:
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass


def bm_add_tube(
    bm: bmesh.types.BMesh,
    pts: list,
    radii,
    seg_r: int = 8,
    closed: bool = False,
    cap_ends: bool = True,
    aspect_y: float = 1.0,
    angle_offset: float = 0.0,
):
    """Sweeps a parallel-transport (Bishop frame) tube smoothly along 3D curve pts."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    if n < 2:
        return

    if isinstance(radii, (int, float)):
        r_list = [float(radii)] * n
    else:
        r_list = [float(x) for x in radii]

    # Tangents
    tans = []
    for i in range(n):
        if closed:
            d = pts[(i + 1) % n] - pts[(i - 1) % n]
        elif i == 0:
            d = pts[1] - pts[0]
        elif i == n - 1:
            d = pts[-1] - pts[-2]
        else:
            d = pts[i + 1] - pts[i - 1]
        if d.length < 1e-7:
            d = Vector((0.0, 0.0, 1.0))
        tans.append(d.normalized())

    # Initial frame
    t0 = tans[0]
    ref = Vector((1.0, 0.0, 0.0)) if abs(t0.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    u = t0.cross(ref).normalized()
    v = t0.cross(u).normalized()

    frames = [(u, v)]
    for i in range(1, n):
        q = tans[i - 1].rotation_difference(tans[i])
        u = (q @ u).normalized()
        v = tans[i].cross(u).normalized()
        u = v.cross(tans[i]).normalized()
        frames.append((u, v))

    # Distribute twist evenly on closed curves so seam connects cleanly
    twist_step = 0.0
    if closed:
        q_end = tans[-1].rotation_difference(tans[0])
        u_end = (q_end @ frames[-1][0]).normalized()
        dot_u = max(-1.0, min(1.0, u_end.dot(frames[0][0])))
        cross_u = u_end.cross(frames[0][0]).dot(tans[0])
        delta_ang = math.atan2(cross_u, dot_u)
        twist_step = delta_ang / n

    rings = []
    for i in range(n):
        u_i, v_i = frames[i]
        tw = twist_step * i + angle_offset
        r = r_list[i]
        ring = []
        for j in range(seg_r):
            a = tw + (j / seg_r) * math.tau
            p = pts[i] + u_i * (r * math.cos(a)) + v_i * (r * aspect_y * math.sin(a))
            ring.append(bm.verts.new(p))
        rings.append(ring)

    end_k = n if closed else n - 1
    for k in range(end_k):
        r0 = rings[k]
        r1 = rings[(k + 1) % n]
        for j in range(seg_r):
            nj = (j + 1) % seg_r
            try:
                bm.faces.new((r0[j], r0[nj], r1[nj], r1[j]))
            except ValueError:
                pass

    if not closed and cap_ends:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass


def bm_add_swept_ring(
    bm: bmesh.types.BMesh,
    major_r: float,
    profile_ra: list,
    seg_u: int = 36,
    center=(0.0, 0.0, 0.0),
    rot_mat: Matrix = None,
    profile_transform_fn=None,
):
    """
    Sweeps a closed 2D cross-section profile `[(r_offset, axial_offset), ...]` around a circle
    in the local XY plane (axis = local Z). Optional `profile_transform_fn(theta, r_off, a_off)`
    modulates the cross-section dynamically around the loop (e.g. signet shoulder flare, fluting,
    milled coin-edge teeth!).
    """
    ctr = Vector(center)
    np_prof = len(profile_ra)
    rings = []
    for i in range(seg_u):
        theta = (i / seg_u) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for r_off, a_off in profile_ra:
            if profile_transform_fn is not None:
                r_use, a_use = profile_transform_fn(theta, r_off, a_off)
            else:
                r_use, a_use = r_off, a_off
            rr = major_r + r_use
            p = Vector((rr * ct, rr * st, a_use))
            ring.append(bm.verts.new(_xform_pt(p, ctr, rot_mat)))
        rings.append(ring)

    for i in range(seg_u):
        ni = (i + 1) % seg_u
        r0, r1 = rings[i], rings[ni]
        for j in range(np_prof):
            nj = (j + 1) % np_prof
            try:
                bm.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
            except ValueError:
                pass


def bm_add_beveled_box(
    bm: bmesh.types.BMesh,
    size,
    center=(0.0, 0.0, 0.0),
    rot_mat: Matrix = None,
    bevel: float = 0.0015,
    segs: int = 1,
):
    """Adds a clean centered, optionally beveled rectangular prism."""
    sx, sy, sz = size
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-6:
        max_b = min(sx, sy, sz) * 0.36
        b_use = min(bevel, max_b)
        bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=b_use, segments=segs, affect="EDGES", clamp_overlap=True)

    ctr = Vector(center)
    vmap = {}
    for v in tmp.verts:
        vmap[v] = bm.verts.new(_xform_pt(v.co, ctr, rot_mat))
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def bm_add_sphere(
    bm: bmesh.types.BMesh,
    radius: float,
    center=(0.0, 0.0, 0.0),
    scale=(1.0, 1.0, 1.0),
    u_segs: int = 14,
    v_segs: int = 10,
    rot_mat: Matrix = None,
):
    """Adds a clean UV ellipsoid via lathe."""
    profile = []
    for k in range(v_segs + 1):
        phi = -math.pi * 0.5 + (k / v_segs) * math.pi
        r = radius * math.cos(phi)
        z = radius * math.sin(phi) * scale[2]
        profile.append((max(0.0, r), z))
    bm_add_lathe(
        bm,
        profile,
        segs=u_segs,
        center=center,
        rot_mat=rot_mat,
        scale_xy=(scale[0], scale[1]),
        cap_bottom=False,
        cap_top=False,
    )


def bm_add_extruded_poly_2d(
    bm: bmesh.types.BMesh,
    poly_xz: list,
    y_back: float,
    y_front: float,
    bevel_inset: float = 0.0,
    bevel_depth: float = 0.0,
    cap_center=None,
):
    """
    Extrudes a 2D star-shaped polygon defined in the XZ plane along Y from `y_front` (negative Y)
    to `y_back` (positive Y), with optional crisp front & back chamfer bevels.
    """
    n = len(poly_xz)
    if n < 3:
        return
    if cap_center is not None:
        cx, cz = cap_center
    else:
        cx = sum(p[0] for p in poly_xz) / n
        cz = sum(p[1] for p in poly_xz) / n

    def make_ring(y_val, inset_frac):
        ring = []
        for x, z in poly_xz:
            vx, vz = x - cx, z - cz
            ln = math.hypot(vx, vz)
            if ln > 1e-6 and inset_frac > 0.0:
                s = max(0.15, 1.0 - inset_frac / ln)
                px, pz = cx + vx * s, cz + vz * s
            else:
                px, pz = x, z
            ring.append(bm.verts.new(Vector((px, y_val, pz))))
        return ring

    rings = []
    if bevel_inset > 1e-6 and bevel_depth > 1e-6:
        rings.append(make_ring(y_front, bevel_inset))
        rings.append(make_ring(y_front + bevel_depth, 0.0))
        rings.append(make_ring(y_back - bevel_depth, 0.0))
        rings.append(make_ring(y_back, bevel_inset))
    else:
        rings.append(make_ring(y_front, 0.0))
        rings.append(make_ring(y_back, 0.0))

    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        for i in range(n):
            ni = (i + 1) % n
            try:
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            except ValueError:
                pass

    # Cap front & back using fan to centroid for clean planar triangulation
    vf_c = bm.verts.new(Vector((cx, y_front, cz)))
    vb_c = bm.verts.new(Vector((cx, y_back, cz)))
    r_f = rings[0]
    r_b = rings[-1]
    for i in range(n):
        ni = (i + 1) % n
        try:
            bm.faces.new((vf_c, r_f[ni], r_f[i]))
        except ValueError:
            pass
        try:
            bm.faces.new((vb_c, r_b[i], r_b[ni]))
        except ValueError:
            pass


def bm_add_sparkle_halo(
    bm: bmesh.types.BMesh,
    center: Vector,
    rot_mat: Matrix,
    collar_r: float,
    outer_r: float,
    n_rays: int = 8,
    alt_ratio: float = 0.68,
    ray_width: float = 0.0048,
    thickness: float = 0.0024,
    cup_tilt_z: float = 0.0045,
    angle_offset: float = 0.0,
    asymmetric_jagged: bool = False,
):
    """
    Sculpts a delicate, crisp faceted crystal sparkle halo/crown anchored cleanly to a
    thin faceted collar ring seated around the gemstone bezel (ZERO disconnected floating shards!).
    Local +Z of `rot_mat` points outward along the gemstone axis.
    """
    # 1. Slender faceted crystal inner anchor ring seated cleanly around bezel girdle
    ring_prof = [
        (-thickness * 0.55, 0.0),
        (0.0, thickness * 0.62),
        (thickness * 0.65, 0.0),
        (0.0, -thickness * 0.55),
    ]
    bm_add_swept_ring(bm, collar_r, ring_prof, seg_u=max(16, n_rays * 3), center=center, rot_mat=rot_mat)

    # 2. Faceted diamond-section crystal light rays emerging seamlessly from the collar ring
    for i in range(n_rays):
        ang = angle_offset + (i / n_rays) * math.tau
        if asymmetric_jagged:
            jitter_ang = 0.14 * math.sin(i * 2.7 + 0.5)
            ang += jitter_ang
            length_scale = 0.72 + 0.36 * (0.5 + 0.5 * math.sin(i * 3.1 + 1.2))
        else:
            length_scale = 1.0 if (i % 2 == 0) else alt_ratio

        r_tip = collar_r + (outer_r - collar_r) * length_scale
        r_mid = collar_r + (r_tip - collar_r) * 0.34
        r_base = collar_r - thickness * 0.15

        w_base = ray_width * (0.72 + 0.28 * length_scale)
        w_mid = w_base * 0.78
        th_mid = thickness * 0.72

        rad = Vector((math.cos(ang), math.sin(ang), 0.0))
        tan = Vector((-math.sin(ang), math.cos(ang), 0.0))
        up = Vector((0.0, 0.0, 1.0))

        # Base ring (embedded into collar), mid faceted diamond ring, razor tip
        p_b_l = rad * r_base - tan * (w_base * 0.65)
        p_b_r = rad * r_base + tan * (w_base * 0.65)
        p_b_u = rad * r_base + up * (thickness * 0.55)
        p_b_d = rad * r_base - up * (thickness * 0.45)

        z_mid = cup_tilt_z * 0.45
        p_m_l = rad * r_mid - tan * w_mid + up * z_mid
        p_m_r = rad * r_mid + tan * w_mid + up * z_mid
        p_m_u = rad * r_mid + up * (z_mid + th_mid)
        p_m_d = rad * r_mid + up * (z_mid - th_mid * 0.85)

        p_tip = rad * r_tip + up * (cup_tilt_z * length_scale)

        vb = [bm.verts.new(_xform_pt(p, center, rot_mat)) for p in (p_b_l, p_b_u, p_b_r, p_b_d)]
        vm = [bm.verts.new(_xform_pt(p, center, rot_mat)) for p in (p_m_l, p_m_u, p_m_r, p_m_d)]
        vt = bm.verts.new(_xform_pt(p_tip, center, rot_mat))

        for k in range(4):
            nk = (k + 1) % 4
            try:
                bm.faces.new((vb[k], vb[nk], vm[nk], vm[k]))
            except ValueError:
                pass
            try:
                bm.faces.new((vm[k], vm[nk], vt))
            except ValueError:
                pass
        try:
            bm.faces.new(list(reversed(vb)))
        except ValueError:
            pass


# ==============================================================================
# RELIC 1: CARVED ROWAN SHEPHERD CHARM (gear_rel_shepherd_charm.glb)
# ==============================================================================
def build_rel_shepherd_charm():
    gb = GearPieceBuilder("gear_rel_shepherd_charm", metal_metallic=0.84, metal_roughness=0.30, matte_roughness=0.72)

    p_leather = make_painter(0x4E3220, 0x7A5336, 0x2A190E, mode="fabric", noise_amt=0.14)
    p_wool = make_painter(0x9C221E, 0xCE3D34, 0x5B110E, mode="fabric", noise_amt=0.12)
    p_wood_dark = make_painter(0x3B2316, 0x623E28, 0x1E1008, mode="wood_grain", noise_amt=0.10)
    p_wood_carved = make_painter(0x5E3A23, 0x8F5E3B, 0x2F1A0D, mode="wood_grain", noise_amt=0.12)
    p_amber_bead = make_painter(0xC9741F, 0xF5B64C, 0x6D3408, mode="metal_patina", noise_amt=0.08)
    p_bronze = make_painter(0x9C753C, 0xD2A960, 0x4E391B, mode="metal_patina", noise_amt=0.14)
    p_iron = make_painter(0x383639, 0x5E5B62, 0x1B1A1D, mode="metal_patina", noise_amt=0.15)

    # 1. Braided leather belt loop centered at (0, 0, 0), spanning z=-0.032..+0.018
    bm_loop = bmesh.new()
    for strand in (0, 1):
        pts = []
        n_s = 36
        for i in range(n_s):
            t = (i / n_s) * math.tau
            # Teardrop belt loop: rounded top at z=+0.014, pinched neck at z=-0.030
            y_base = 0.015 * math.sin(t)
            z_base = -0.008 + 0.022 * math.cos(t)
            twist = t * 5.0 + strand * math.pi
            off_x = 0.0036 * math.cos(twist)
            off_n = 0.0024 * math.sin(twist)
            pts.append(Vector((off_x, y_base + off_n * math.sin(t), z_base + off_n * math.cos(t))))
        bm_add_tube(bm_loop, pts, 0.0034, seg_r=7, closed=True)
    # Leather collar cinch wrap around loop neck (z=-0.031)
    bm_add_lathe(
        bm_loop,
        [(0.006, -0.037), (0.0098, -0.035), (0.0102, -0.029), (0.006, -0.027)],
        segs=14,
        center=(0.0, 0.0, 0.0),
        scale_xy=(1.1, 0.9),
    )
    gb.add_bmesh("LeatherLoop", bm_loop, "matte", p_leather, smooth=True)

    # 2. Carved Rowan-Wood Disc (centered at z=-0.140, notched diameter ~0.156m -> r=0.074m)
    disc_z = -0.140
    disc_r = 0.074
    rot_y_face = Euler((math.radians(90.0), 0.0, 0.0), "XYZ").to_matrix()
    rot_x_face = Euler((math.radians(90.0), 0.0, math.radians(90.0)), "XYZ").to_matrix()

    # Recessed dark inner plate (y in [-0.0075, +0.0075])
    bm_plate = bmesh.new()
    bm_add_lathe(
        bm_plate,
        [
            (0.0, -0.0075),
            (disc_r - 0.011, -0.0075),
            (disc_r - 0.007, -0.0055),
            (disc_r - 0.007, 0.0055),
            (disc_r - 0.011, 0.0075),
            (0.0, 0.0075),
        ],
        segs=32,
        center=(0.0, 0.0, disc_z),
        rot_mat=rot_y_face,
        cap_bottom=False,
        cap_top=False,
    )
    gb.add_bmesh("RowanPlate", bm_plate, "matte", p_wood_dark, smooth=True, edge_split_deg=42.0)

    # Raised hand-carved outer notched wooden rim (y in [-0.0115, +0.0115], safely proud of plate!)
    bm_carved = bmesh.new()
    rim_prof = [
        (-0.0085, -0.0108),
        (-0.0055, -0.0118),
        (0.0040, -0.0118),
        (0.0082, -0.0078),
        (0.0082, 0.0078),
        (0.0040, 0.0118),
        (-0.0055, 0.0118),
        (-0.0085, 0.0108),
        (-0.0095, 0.0068),
        (-0.0095, -0.0068),
    ]

    def _notched_rim(theta, r_off, a_off):
        if r_off > 0.002:
            notch = 0.0018 * math.cos(theta * 18.0)
            return r_off + notch, a_off
        return r_off, a_off

    bm_add_swept_ring(
        bm_carved,
        disc_r - 0.0065,
        rim_prof,
        seg_u=48,
        center=(0.0, 0.0, disc_z),
        rot_mat=rot_y_face,
        profile_transform_fn=_notched_rim,
    )

    # Top integral carved wood bail loop + bottom eyelet lug (cleanly clear of bronze bell!)
    bm_add_swept_ring(
        bm_carved,
        0.0125,
        [(-0.0046, -0.0056), (0.0046, -0.0056), (0.0046, 0.0056), (-0.0046, 0.0056)],
        seg_u=18,
        center=(0.0, 0.0, disc_z + disc_r + 0.004),
        rot_mat=rot_y_face,
    )
    bm_add_swept_ring(
        bm_carved,
        0.0080,
        [(-0.0034, -0.0044), (0.0034, -0.0044), (0.0034, 0.0044), (-0.0034, 0.0044)],
        seg_u=16,
        center=(0.0, 0.0, disc_z - disc_r - 0.003),
        rot_mat=rot_y_face,
    )

    # Central raised Pyrenean sun-wheel hub boss (proud at y=+-0.0145!)
    bm_add_lathe(
        bm_carved,
        [
            (0.0, -0.0145),
            (0.010, -0.0145),
            (0.0175, -0.0122),
            (0.0195, -0.0065),
            (0.0195, 0.0065),
            (0.0175, 0.0122),
            (0.010, 0.0145),
            (0.0, 0.0145),
        ],
        segs=20,
        center=(0.0, 0.0, disc_z - 0.006),
        rot_mat=rot_y_face,
        cap_bottom=False,
        cap_top=False,
    )

    # Carved Pyrenean sun-wheel curved spokes (4 lower/lateral S-spokes) + Branching Stag Antlers on BOTH faces!
    for side_y in (-0.0110, 0.0110):
        # 5 radial curved pastoral wheel spokes radiating from central hub to inner rim
        for sp_deg in (-150, -110, -70, -30, -90):
            if sp_deg == -90:
                # Bottom vertical keystone pillar
                pts = [
                    Vector((0.0, side_y, disc_z - 0.018)),
                    Vector((0.0, side_y, disc_z - 0.042)),
                    Vector((0.0, side_y, disc_z - disc_r + 0.010)),
                ]
                bm_add_tube(bm_carved, pts, [0.0052, 0.0044, 0.0052], seg_r=6, aspect_y=0.7)
            else:
                a0 = math.radians(sp_deg)
                pts = []
                for k in range(7):
                    u = k / 6.0
                    rr = 0.016 + u * (disc_r - 0.025)
                    ang = a0 + 0.16 * math.sin(u * math.pi) * (1.0 if sp_deg > -90 else -1.0)
                    pts.append(Vector((rr * math.cos(ang), side_y, disc_z - 0.005 + rr * math.sin(ang))))
                bm_add_tube(bm_carved, pts, [0.0046 - 0.0008 * (k / 6.0) for k in range(7)], seg_r=6)

        # Sweeping sculpted twin Pyrenean Stag Antlers rising into upper half of talisman!
        for sgn in (-1.0, 1.0):
            # Main antler beam arching upward and outward
            beam_pts = [
                Vector((sgn * 0.006, side_y, disc_z + 0.002)),
                Vector((sgn * 0.018, side_y, disc_z + 0.016)),
                Vector((sgn * 0.036, side_y, disc_z + 0.030)),
                Vector((sgn * 0.049, side_y, disc_z + 0.045)),
                Vector((sgn * 0.044, side_y, disc_z + 0.058)),
            ]
            bm_add_tube(bm_carved, beam_pts, [0.0046, 0.0042, 0.0038, 0.0032, 0.0020], seg_r=6)
            # Inner brow tine
            tine1 = [
                Vector((sgn * 0.018, side_y, disc_z + 0.016)),
                Vector((sgn * 0.014, side_y, disc_z + 0.034)),
                Vector((sgn * 0.008, side_y, disc_z + 0.048)),
            ]
            bm_add_tube(bm_carved, tine1, [0.0036, 0.0028, 0.0018], seg_r=6)
            # Upper crown tine
            tine2 = [
                Vector((sgn * 0.035, side_y, disc_z + 0.029)),
                Vector((sgn * 0.030, side_y, disc_z + 0.046)),
                Vector((sgn * 0.023, side_y, disc_z + 0.060)),
            ]
            bm_add_tube(bm_carved, tine2, [0.0034, 0.0026, 0.0017], seg_r=6)
            # Outer royal tine
            tine3 = [
                Vector((sgn * 0.046, side_y, disc_z + 0.039)),
                Vector((sgn * 0.056, side_y, disc_z + 0.044)),
                Vector((sgn * 0.062, side_y, disc_z + 0.036)),
            ]
            bm_add_tube(bm_carved, tine3, [0.0030, 0.0024, 0.0016], seg_r=6)

    gb.add_bmesh("RowanCarving", bm_carved, "matte", p_wood_carved, smooth=True, edge_split_deg=50.0)

    # 3. Tied Red-Wool Cord, Overhand Knot & Side Tassel (`_matte`)
    bm_wool = bmesh.new()
    # Main hanging wool cord from leather loop neck (z=-0.033) down through amber bead into wooden bail (z=-0.062)
    bm_add_tube(
        bm_wool,
        [
            Vector((-0.003, 0.0, -0.033)),
            Vector((-0.003, -0.002, -0.048)),
            Vector((-0.004, -0.004, -0.062)),
            Vector((0.0, -0.007, -0.070)),
            Vector((0.004, 0.004, -0.062)),
            Vector((0.003, 0.002, -0.048)),
            Vector((0.003, 0.0, -0.033)),
        ],
        0.0032,
        seg_r=7,
    )
    # Sculpted double wool knot right at the bail throat (z=-0.062)
    for k_ang in (-0.45, 0.45):
        rm = Euler((0.25, k_ang, 0.0), "XYZ").to_matrix()
        bm_add_swept_ring(
            bm_wool,
            0.0092,
            [(-0.0035, 0.0), (0.0, 0.0035), (0.0035, 0.0), (0.0, -0.0035)],
            seg_u=14,
            center=(0.0, 0.0, -0.062),
            rot_mat=rm,
        )
    # Side red-wool cord draped cleanly outside disc rim down to warm amber wooden side-tassel
    tassel_pts = [
        Vector((0.007, -0.004, -0.063)),
        Vector((0.036, -0.006, -0.070)),
        Vector((0.066, -0.005, -0.098)),
        Vector((0.081, -0.003, -0.144)),
        Vector((0.078, -0.002, -0.188)),
        Vector((0.074, -0.002, -0.222)),
    ]
    bm_add_tube(bm_wool, tassel_pts, 0.0028, seg_r=7)
    # Wool tassel tuft below side amber bead
    bm_add_lathe(
        bm_wool,
        [(0.003, -0.214), (0.0055, -0.221), (0.0105, -0.238), (0.0085, -0.244), (0.0, -0.241)],
        segs=12,
        center=(0.074, -0.002, 0.0),
    )
    # Bottom red-wool tie loop cleanly linking wooden bottom eyelet (z=-0.217) to bronze bell bail (z=-0.233)
    bm_add_tube(
        bm_wool,
        [
            Vector((0.0, -0.005, -0.221)),
            Vector((0.0, -0.003, -0.232)),
            Vector((0.0, 0.0, -0.235)),
            Vector((0.0, 0.003, -0.232)),
            Vector((0.0, 0.005, -0.221)),
        ],
        0.0028,
        seg_r=6,
    )
    gb.add_bmesh("RedWoolCord", bm_wool, "matte", p_wool, smooth=True)

    # 4. Warm Amber Wooden Beads (top throat bead + side tassel bead!)
    bm_amber = bmesh.new()
    # Top fluted amber bead seated around cord at z=-0.048
    bm_add_lathe(
        bm_amber,
        [
            (0.004, -0.058),
            (0.0115, -0.055),
            (0.0145, -0.048),
            (0.0115, -0.041),
            (0.004, -0.038),
        ],
        segs=16,
        center=(0.0, 0.0, 0.0),
        radial_mod_fn=lambda a, z: 1.0 + 0.07 * math.cos(a * 8.0),
    )
    # Warm amber wooden bead on red-wool side drop at (0.075, -0.002, -0.205)
    bm_add_lathe(
        bm_amber,
        [
            (0.0035, -0.216),
            (0.0108, -0.212),
            (0.0132, -0.205),
            (0.0108, -0.198),
            (0.0035, -0.194),
        ],
        segs=16,
        center=(0.075, -0.002, 0.0),
        radial_mod_fn=lambda a, z: 1.0 + 0.06 * math.cos(a * 8.0),
    )
    gb.add_bmesh("AmberWoodBeads", bm_amber, "matte", p_amber_bead, smooth=True)

    # 5. Tiny Bronze Shepherd Bell (z=-0.231..-0.262) + Bronze Rim Pins (`_metal`)
    bm_bronze = bmesh.new()
    # Bell bail ring (oriented in YZ plane so it hooks perpendicularly into the wool loop!)
    bm_add_swept_ring(
        bm_bronze,
        0.0054,
        [(-0.0017, 0.0), (0.0, 0.0017), (0.0017, 0.0), (0.0, -0.0017)],
        seg_u=14,
        center=(0.0, 0.0, -0.233),
        rot_mat=rot_x_face,
    )
    # Flared Pyrenean pastoral sheep-bell body (slightly elliptical XY for authentic cowbell/sheepbell shape!)
    bm_add_lathe(
        bm_bronze,
        [
            (0.004, -0.237),
            (0.0105, -0.239),
            (0.0135, -0.246),
            (0.0175, -0.256),
            (0.0195, -0.260),
            (0.0185, -0.262),
            (0.0145, -0.261),
            (0.0110, -0.247),
            (0.004, -0.241),
        ],
        segs=18,
        center=(0.0, 0.0, 0.0),
        scale_xy=(1.15, 0.85),
    )
    # 6 hammered bronze studs set around the carved rowan rim
    for k in range(6):
        ang = math.radians(30.0 + k * 60.0)
        sx = (disc_r - 0.0065) * math.cos(ang)
        sz = disc_z + (disc_r - 0.0065) * math.sin(ang)
        for sy in (-0.0122, 0.0122):
            bm_add_sphere(bm_bronze, 0.0038, center=(sx, sy, sz), scale=(1.0, 0.65, 1.0), u_segs=8, v_segs=6)
    gb.add_bmesh("ShepherdBellBronze", bm_bronze, "metal", p_bronze, smooth=True, edge_split_deg=55.0)

    # Bell iron clapper tucked cleanly inside bell mouth
    bm_clapper = bmesh.new()
    bm_add_tube(bm_clapper, [Vector((0.0, 0.0, -0.239)), Vector((0.0, 0.0, -0.258))], 0.0018, seg_r=6)
    bm_add_sphere(bm_clapper, 0.0046, center=(0.0, 0.0, -0.260), u_segs=10, v_segs=8)
    gb.add_bmesh("BellClapper", bm_clapper, "metal", p_iron, smooth=True)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_rel_shepherd_charm.glb"))


# ==============================================================================
# RELIC 2: DROWNED PENITENT'S LOCKET (gear_rel_locket_drowned.glb)
# ==============================================================================
def _teardrop_xz(t: float, rx: float, z_bot: float, z_top: float):
    """
    Smooth medieval Gothic teardrop contour for t in [0, 2*pi):
      t = 0       -> top pointed apex (0, z_top)
      t = pi      -> rounded bottom belly (0, z_bot)
    """
    # u goes 0 -> 1 from top to bottom on right (+X), symmetric on left (-X)
    s = math.sin(t)
    c = math.cos(t)
    z_mid = 0.5 * (z_bot + z_top)
    hz = 0.5 * (z_top - z_bot)
    # Tapered toward top (c=+1), plump toward bottom (c=-1)
    taper = (1.0 - c) * 0.5
    x = rx * s * (0.28 + 0.88 * (taper ** 0.52))
    z = z_mid + hz * (c + 0.14 * (1.0 - c * c) * (-0.35))
    return x, z


def build_rel_locket_drowned():
    gb = GearPieceBuilder("gear_rel_locket_drowned", metal_metallic=0.88, metal_roughness=0.26, emissive_strength=2.5)

    p_silver = make_painter(0x8D9AA6, 0xCED8E2, 0x3D4652, mode="metal_patina", noise_amt=0.16)
    p_silver_bright = make_painter(0xABB8C4, 0xE6EFF6, 0x525D6B, mode="metal_patina", noise_amt=0.10)
    p_aqua = make_painter(
        0x2ADBF0,
        0xD8FFFF,
        0x0F7A9C,
        mode="gem_glow",
        axis_dir=(0.0, -0.85, 0.52),
        center=(0.0, -0.008, -0.172),
        span=0.065,
    )

    rot_y_face = Euler((math.radians(90.0), 0.0, 0.0), "XYZ").to_matrix()
    rot_x_face = Euler((math.radians(90.0), 0.0, math.radians(90.0)), "XYZ").to_matrix()

    bm_metal = bmesh.new()

    # 1. Silver Belt Chain Clasp at (0, 0, 0) + 4 interlocking oval chain links down to z=-0.078
    bm_add_swept_ring(
        bm_metal,
        0.0155,
        [(-0.0036, 0.0), (0.0, 0.0038), (0.0036, 0.0), (0.0, -0.0038)],
        seg_u=20,
        center=(0.0, 0.0, 0.0),
        rot_mat=rot_y_face,
    )
    # Decorative medieval clasp barrel collar at bottom of belt ring
    bm_add_lathe(
        bm_metal,
        [(0.003, -0.024), (0.0072, -0.022), (0.0062, -0.016), (0.0082, -0.013), (0.003, -0.011)],
        segs=12,
        center=(0.0, 0.0, 0.0),
    )

    # 4 interlocking elongated oval silver links (alternating orientations so every link hooks the next!)
    for idx in range(4):
        zc = -0.028 - idx * 0.0125
        link_pts = []
        rot_l = rot_y_face if (idx % 2 == 0) else rot_x_face
        for k in range(16):
            a = (k / 16.0) * math.tau
            p_loc = Vector((0.0056 * math.cos(a), 0.0095 * math.sin(a), 0.0))
            link_pts.append(Vector((0.0, 0.0, zc)) + (rot_l @ p_loc))
        bm_add_tube(bm_metal, link_pts, 0.0023, seg_r=6, closed=True)

    # Ornate winged silver bail crown joining chain to locket apex (z=-0.074..-0.092)
    bm_add_lathe(
        bm_metal,
        [(0.004, -0.090), (0.0125, -0.086), (0.0095, -0.080), (0.0115, -0.075), (0.005, -0.072)],
        segs=14,
        center=(0.0, 0.0, 0.0),
        scale_xy=(1.2, 0.9),
    )

    # 2. Teardrop Outer Beveled Silver Reliquary Frame & Domed Back Shell
    z_top, z_bot, rx_out = -0.086, -0.244, 0.064
    n_td = 36
    outer_pts = [_teardrop_xz((i / n_td) * math.tau, rx_out, z_bot, z_top) for i in range(n_td)]
    inner_pts = [_teardrop_xz((i / n_td) * math.tau, rx_out * 0.74, z_bot + 0.015, z_top - 0.018) for i in range(n_td)]

    # Solid sculpted domed back shell (y from +0.0035 to +0.0235) — generous clearance behind front crystal!
    back_rings = []
    cx_td, cz_td = 0.0, -0.174
    for scale_r, y_val in ((1.0, 0.0035), (0.98, 0.0115), (0.82, 0.0195), (0.45, 0.0235)):
        ring = []
        for ox, oz in outer_pts:
            px = cx_td + (ox - cx_td) * scale_r
            pz = cz_td + (oz - cz_td) * scale_r
            ring.append(bm_metal.verts.new(Vector((px, y_val, pz))))
        back_rings.append(ring)
    for k in range(len(back_rings) - 1):
        r0, r1 = back_rings[k], back_rings[k + 1]
        for i in range(n_td):
            ni = (i + 1) % n_td
            bm_metal.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    v_back_c = bm_metal.verts.new(Vector((cx_td, 0.025, cz_td)))
    for i in range(n_td):
        ni = (i + 1) % n_td
        bm_metal.faces.new((v_back_c, back_rings[-1][i], back_rings[-1][ni]))
    # Inner dark silver cavity floor behind crystal (y = +0.0035)
    v_cav_c = bm_metal.verts.new(Vector((cx_td, 0.0035, cz_td)))
    for i in range(n_td):
        ni = (i + 1) % n_td
        bm_metal.faces.new((v_cav_c, back_rings[0][ni], back_rings[0][i]))

    # Beveled outer teardrop rim wall rising forward from y=+0.0045 to y=-0.0185 around the crystal!
    rim_loop_profiles = [
        (outer_pts, 0.0045),
        (outer_pts, -0.012),
        ([_teardrop_xz((i / n_td) * math.tau, rx_out * 0.90, z_bot + 0.005, z_top - 0.006) for i in range(n_td)], -0.0185),
        (inner_pts, -0.0165),
        (inner_pts, 0.0045),
    ]
    rim_vrings = []
    for pts2d, yv in rim_loop_profiles:
        rim_vrings.append([bm_metal.verts.new(Vector((x, yv, z))) for x, z in pts2d])
    for k in range(len(rim_vrings)):
        r0 = rim_vrings[k]
        r1 = rim_vrings[(k + 1) % len(rim_vrings)]
        for i in range(n_td):
            ni = (i + 1) % n_td
            bm_metal.faces.new((r0[i], r1[i], r1[ni], r0[ni]))

    # Side medieval hinge barrel (+X) and latch clasp (-X)
    bm_add_lathe(
        bm_metal,
        [(0.0055, -0.014), (0.0055, 0.014)],
        segs=10,
        center=(rx_out + 0.003, -0.002, -0.184),
    )
    bm_add_beveled_box(bm_metal, (0.009, 0.012, 0.016), center=(-rx_out - 0.002, -0.002, -0.184), bevel=0.002)

    # Bottom Gothic finial pendant frame (z=-0.242..-0.262)
    bm_add_lathe(
        bm_metal,
        [(0.003, -0.262), (0.0065, -0.256), (0.0045, -0.249), (0.010, -0.243), (0.006, -0.239)],
        segs=12,
        center=(0.0, -0.001, 0.0),
    )
    gb.add_bmesh("LocketHousing", bm_metal, "metal", p_silver, smooth=True, edge_split_deg=44.0)

    # 3. Ornate Tarnished-Silver Filigree Cage & Beaded Perimeter (`_metal`, slightly brighter silver)
    bm_fili = bmesh.new()
    # 18 fused silver perimeter granulation beads around the outer bevel
    for i in range(18):
        t = ((i + 0.5) / 18.0) * math.tau
        bx, bz = _teardrop_xz(t, rx_out * 0.99, z_bot + 0.001, z_top - 0.002)
        bm_add_sphere(bm_fili, 0.0044, center=(bx, -0.008, bz), u_segs=8, v_segs=6)

    # Front Gothic filigree arches & sinuous water-wave scrolls cleanly proud at y=-0.0188 (3.3mm clear of crystal!)
    y_f = -0.0188
    for sgn in (-1.0, 1.0):
        # Upper lancet arch rib sweeping from apex down along inner edge to waist
        arch_pts = [
            Vector((0.0, y_f, -0.094)),
            Vector((sgn * 0.016, y_f - 0.0015, -0.118)),
            Vector((sgn * 0.025, y_f - 0.0020, -0.148)),
            Vector((sgn * 0.044, y_f - 0.0005, -0.172)),
        ]
        bm_add_tube(bm_fili, arch_pts, [0.0028, 0.0030, 0.0028, 0.0026], seg_r=6)
        # Lower curling water-wave scroll curving inward near bottom belly
        wave_pts = [
            Vector((sgn * 0.048, y_f, -0.184)),
            Vector((sgn * 0.036, y_f - 0.0018, -0.208)),
            Vector((sgn * 0.018, y_f - 0.0022, -0.220)),
            Vector((sgn * 0.006, y_f - 0.0015, -0.208)),
            Vector((sgn * 0.014, y_f - 0.0012, -0.197)),
        ]
        bm_add_tube(bm_fili, wave_pts, [0.0028, 0.0028, 0.0026, 0.0022, 0.0018], seg_r=6)
        # Side trefoil C-scroll bracket
        c_pts = [
            Vector((sgn * 0.041, y_f, -0.156)),
            Vector((sgn * 0.026, y_f - 0.0022, -0.168)),
            Vector((sgn * 0.030, y_f - 0.0022, -0.184)),
            Vector((sgn * 0.046, y_f, -0.194)),
        ]
        bm_add_tube(bm_fili, c_pts, 0.0024, seg_r=6)

    # Delicate Gothic crown finial arch spanning upper aperture
    bm_add_tube(
        bm_fili,
        [
            Vector((-0.022, y_f - 0.0015, -0.140)),
            Vector((0.0, y_f - 0.0028, -0.126)),
            Vector((0.022, y_f - 0.0015, -0.140)),
        ],
        0.0026,
        seg_r=6,
    )
    # Bottom anchor fleur spike linking scrolls to bottom rim
    bm_add_tube(
        bm_fili,
        [Vector((0.0, y_f - 0.001, -0.236)), Vector((0.0, y_f - 0.0025, -0.214))],
        [0.0032, 0.0020],
        seg_r=6,
    )
    gb.add_bmesh("LocketFiligree", bm_fili, "metal", p_silver_bright, smooth=True, edge_split_deg=55.0)

    # 4. Luminous Shimmering Aqua-Cyan Water-Crystal Core (`_emissive`, crisp facets!)
    bm_gem = bmesh.new()
    # Multi-tiered faceted teardrop briolette seated snugly inside the reliquary cavity (y in [-0.0155, +0.0015])
    n_g = 12  # crisp faceted 12-gon teardrop
    cz_g = -0.175
    g_base = [_teardrop_xz((i / n_g) * math.tau, rx_out * 0.72, z_bot + 0.016, z_top - 0.018) for i in range(n_g)]
    g_mid = [_teardrop_xz((i / n_g) * math.tau, rx_out * 0.62, z_bot + 0.022, z_top - 0.024) for i in range(n_g)]
    g_top = [_teardrop_xz((i / n_g) * math.tau, rx_out * 0.34, z_bot + 0.038, z_top - 0.042) for i in range(n_g)]

    vr_back = [bm_gem.verts.new(Vector((x, 0.0012, z))) for x, z in g_base]
    vr_girdle = [bm_gem.verts.new(Vector((x, -0.0060, z))) for x, z in g_mid]
    vr_crown = [bm_gem.verts.new(Vector((x, -0.0135, z))) for x, z in g_top]
    v_peak = bm_gem.verts.new(Vector((0.0, -0.0158, cz_g)))
    v_rear = bm_gem.verts.new(Vector((0.0, 0.0016, cz_g)))

    for i in range(n_g):
        ni = (i + 1) % n_g
        bm_gem.faces.new((vr_back[i], vr_back[ni], vr_girdle[ni], vr_girdle[i]))
        bm_gem.faces.new((vr_girdle[i], vr_girdle[ni], vr_crown[ni], vr_crown[i]))
        bm_gem.faces.new((vr_crown[i], vr_crown[ni], v_peak))
        bm_gem.faces.new((v_rear, vr_back[ni], vr_back[i]))

    # Tiny faceted aqua teardrop droplet seated in bottom silver finial
    bm_add_lathe(
        bm_gem,
        [(0.0, -0.264), (0.0052, -0.258), (0.0058, -0.254), (0.0, -0.249)],
        segs=6,
        center=(0.0, -0.003, 0.0),
    )
    gb.add_bmesh("AquaCrystalCore", bm_gem, "emissive", p_aqua, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_rel_locket_drowned.glb"))


# ==============================================================================
# RELIC 3: ABBEY MARTYR'S ROSARY (gear_rel_abbey_rosary.glb)
# ==============================================================================
def build_rel_abbey_rosary():
    gb = GearPieceBuilder("gear_rel_abbey_rosary", metal_metallic=0.84, metal_roughness=0.28, emissive_strength=2.5)

    p_bronze = make_painter(0x9A7136, 0xD6AC60, 0x453216, mode="metal_patina", noise_amt=0.14)
    p_bronze_dark = make_painter(0x6E5128, 0xA88044, 0x332410, mode="metal_patina", noise_amt=0.16)
    p_cord = make_painter(0x3D2E22, 0x624D3A, 0x1E1610, mode="fabric", noise_amt=0.12)
    p_gold_glow = make_painter(
        0xFFBE38,
        0xFFF6C2,
        0xD46A0C,
        mode="gem_glow",
        axis_dir=(0.0, -0.92, 0.38),
        center=(0.0, -0.009, -0.246),
        span=0.042,
    )

    rot_y_face = Euler((math.radians(90.0), 0.0, 0.0), "XYZ").to_matrix()

    # 1. Waxed-hemp cord loop running physically through ALL prayer beads (`_matte`)
    bm_cord = bmesh.new()
    # Parametric teardrop bead loop from z=-0.018 down to Paternoster junction z=-0.156
    loop_pts = []
    n_loop = 40
    for i in range(n_loop):
        t = (i / n_loop) * math.tau
        # t=0 -> top (0, 0, -0.018); t=pi -> junction (0, 0, -0.156)
        x = 0.048 * math.sin(t) * (0.72 + 0.38 * math.sin(t * 0.5))
        z = -0.087 + 0.069 * math.cos(t)
        y = -0.005 * math.sin(t * 0.5)  # gentle natural drape
        loop_pts.append(Vector((x, y, z)))
    bm_add_tube(bm_cord, loop_pts, 0.0029, seg_r=7, closed=True)
    # Central drop cord from junction (z=-0.156) to cross bail (z=-0.214)
    bm_add_tube(
        bm_cord,
        [Vector((0.0, -0.003, -0.154)), Vector((0.0, -0.002, -0.184)), Vector((0.0, 0.0, -0.214))],
        0.0032,
        seg_r=7,
    )
    # Small dark cord knots seated cleanly at exact midpoints between the bronze beads
    for k in range(1, 7):
        for sgn in (-1.0, 1.0):
            u = (k + 0.5) / 7.0
            t = u * math.pi
            x = sgn * 0.048 * math.sin(t) * (0.72 + 0.38 * math.sin(t * 0.5))
            z = -0.087 + 0.069 * math.cos(t)
            y = -0.005 * math.sin(t * 0.5)
            bm_add_sphere(bm_cord, 0.0044, center=(x, y, z), u_segs=8, v_segs=6)
    gb.add_bmesh("RosaryCord", bm_cord, "matte", p_cord, smooth=True)

    # 2. Cast Bell-Bronze Belt Ring + 14 Fluted Prayer Beads + Paternoster Medallion (`_metal`)
    bm_beads = bmesh.new()
    # Heavy cast bronze belt ring at origin (0, 0, 0)
    bm_add_swept_ring(
        bm_beads,
        0.0165,
        [(-0.0042, 0.0), (0.0, 0.0042), (0.0042, 0.0), (0.0, -0.0042)],
        seg_u=22,
        center=(0.0, 0.0, 0.0),
        rot_mat=rot_y_face,
    )
    # Top collar sleeve at z=-0.019
    bm_add_lathe(
        bm_beads,
        [(0.004, -0.025), (0.0085, -0.022), (0.0075, -0.016), (0.004, -0.014)],
        segs=12,
        center=(0.0, 0.0, 0.0),
    )

    # 12 ribbed cast bell-bronze prayer beads around the loop (6 left + 6 right)
    bead_prof = [
        (0.0035, -0.0092),
        (0.0086, -0.0068),
        (0.0102, -0.0018),
        (0.0112, 0.0),
        (0.0102, 0.0018),
        (0.0086, 0.0068),
        (0.0035, 0.0092),
    ]
    for side in (1, -1):
        for k in range(6):
            u = (k + 1.0) / 7.0
            t = u * math.pi
            t_prev = max(0.02, t - 0.08)
            t_next = min(math.pi - 0.02, t + 0.08)

            def _lp(tt):
                return Vector((
                    side * 0.048 * math.sin(tt) * (0.72 + 0.38 * math.sin(tt * 0.5)),
                    -0.005 * math.sin(tt * 0.5),
                    -0.087 + 0.069 * math.cos(tt),
                ))

            pos = _lp(t)
            tangent = (_lp(t_next) - _lp(t_prev)).normalized()
            rm = _basis_from_z(tangent)
            bm_add_lathe(
                bm_beads,
                bead_prof,
                segs=14,
                center=pos,
                rot_mat=rm,
                radial_mod_fn=lambda a, z: 1.0 + 0.05 * math.cos(a * 6.0),
            )

    # Hexagonal cast bronze Paternoster junction medallion at (0, -0.004, -0.156)
    bm_add_lathe(
        bm_beads,
        [
            (0.0, -0.0085),
            (0.011, -0.0085),
            (0.0165, -0.0055),
            (0.0165, 0.0055),
            (0.011, 0.0085),
            (0.0, 0.0085),
        ],
        segs=6,
        center=(0.0, -0.003, -0.156),
        rot_mat=rot_y_face,
        cap_bottom=False,
        cap_top=False,
    )

    # 2 larger ornate drop Ave beads along central pendant drop (z=-0.178, -0.198)
    for zb in (-0.178, -0.198):
        bm_add_lathe(
            bm_beads,
            [
                (0.004, -0.0095),
                (0.0098, -0.0068),
                (0.0120, 0.0),
                (0.0098, 0.0068),
                (0.004, 0.0095),
            ],
            segs=14,
            center=(0.0, -0.0015, zb),
            radial_mod_fn=lambda a, z: 1.0 + 0.07 * math.cos(a * 8.0),
        )

    # Heavy bronze bail ring joining drop to Sainte-Croix cross (z=-0.213)
    bm_add_swept_ring(
        bm_beads,
        0.0072,
        [(-0.0024, 0.0), (0.0, 0.0024), (0.0024, 0.0), (0.0, -0.0024)],
        seg_u=14,
        center=(0.0, 0.0, -0.213),
        rot_mat=rot_y_face,
    )
    gb.add_bmesh("RosaryBeads", bm_beads, "metal", p_bronze_dark, smooth=True, edge_split_deg=50.0)

    # 3. Heavy Ornate Gothic Sainte-Croix Bronze Cross (z=-0.214..-0.302, w=0.072m)
    bm_cross = bmesh.new()
    zc = -0.246  # cross intersection center

    # Single unified 12-vertex beveled Latin cross body (ZERO intersecting coplanar beams!)
    hw_v, hw_h = 0.0092, 0.0092
    z_t, z_b, x_arm = -0.216, -0.296, 0.032
    cross_poly_xz = [
        (-hw_v, z_t),
        (hw_v, z_t),
        (hw_v, zc + hw_h),
        (x_arm, zc + hw_h),
        (x_arm, zc - hw_h),
        (hw_v, zc - hw_h),
        (hw_v, z_b),
        (-hw_v, z_b),
        (-hw_v, zc - hw_h),
        (-x_arm, zc - hw_h),
        (-x_arm, zc + hw_h),
        (-hw_v, zc + hw_h),
    ]
    bm_add_extruded_poly_2d(
        bm_cross, cross_poly_xz, y_back=0.0075, y_front=-0.0075, bevel_inset=0.0018, bevel_depth=0.0018, cap_center=(0.0, zc)
    )

    # Raised stepped Gothic outer trim rails along BOTH front (-Y) and back (+Y) edges of arms!
    # Cleanly positioned along outer edges so central channel holds the glowing gold inset with ZERO Z-fighting!
    for sy in (-0.0086, 0.0086):
        for sx in (-0.0076, 0.0076):
            # Upper vertical side rails
            bm_add_beveled_box(bm_cross, (0.0032, 0.0032, 0.021), center=(sx, sy, -0.227), bevel=0.0006)
            # Lower vertical side rails
            bm_add_beveled_box(bm_cross, (0.0032, 0.0032, 0.038), center=(sx, sy, -0.274), bevel=0.0006)
        for sz in (zc - 0.0076, zc + 0.0076):
            # Left & right horizontal side rails
            bm_add_beveled_box(bm_cross, (0.021, 0.0032, 0.0032), center=(-0.020, sy, sz), bevel=0.0006)
            bm_add_beveled_box(bm_cross, (0.021, 0.0032, 0.0032), center=(0.020, sy, sz), bevel=0.0006)

    # Ornate Gothic Trefoil (3-lobed fleury) finials at ALL FOUR cross terminals!
    trefoil_ends = [
        (Vector((0.0, 0.0, -0.216)), Vector((0.0, 0.0, 1.0)), Vector((1.0, 0.0, 0.0))),    # Top
        (Vector((0.0, 0.0, -0.295)), Vector((0.0, 0.0, -1.0)), Vector((1.0, 0.0, 0.0))),   # Bottom
        (Vector((0.031, 0.0, zc)), Vector((1.0, 0.0, 0.0)), Vector((0.0, 0.0, 1.0))),      # Left (+X)
        (Vector((-0.031, 0.0, zc)), Vector((-1.0, 0.0, 0.0)), Vector((0.0, 0.0, 1.0))),    # Right (-X)
    ]
    for tip_p, out_d, side_d in trefoil_ends:
        # Center apical lobe
        bm_add_sphere(bm_cross, 0.0074, center=tip_p + out_d * 0.0042, scale=(1.0, 0.92, 1.0), u_segs=10, v_segs=8)
        # Flanking side lobes
        bm_add_sphere(
            bm_cross, 0.0064, center=tip_p - out_d * 0.0015 + side_d * 0.0078, scale=(1.0, 0.90, 1.0), u_segs=10, v_segs=8
        )
        bm_add_sphere(
            bm_cross, 0.0064, center=tip_p - out_d * 0.0015 - side_d * 0.0078, scale=(1.0, 0.90, 1.0), u_segs=10, v_segs=8
        )

    # 4 diagonal Gothic corner sunburst rays wedged into the cross intersection!
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            ray_dir = Vector((sx, 0.0, sz)).normalized()
            rm = _basis_from_z(ray_dir)
            bm_add_lathe(
                bm_cross,
                [(0.0052, 0.007), (0.0038, 0.015), (0.0, 0.022)],
                segs=6,
                center=(0.0, 0.0, zc),
                rot_mat=rm,
            )

    # Central octagonal bronze bezel collar framing the glowing gold medallion on BOTH faces
    for sy in (-0.0085, 0.0085):
        bm_add_lathe(
            bm_cross,
            [(0.0128, -0.0032), (0.0138, 0.0), (0.0118, 0.0032)],
            segs=8,
            center=(0.0, sy, zc),
            rot_mat=rot_y_face,
        )
    gb.add_bmesh("SainteCroixCross", bm_cross, "metal", p_bronze, smooth=True, edge_split_deg=42.0)

    # 4. Warm Glowing Gold Cruciform Inset + Central Cabochon Medallion (`_emissive`)
    bm_gold = bmesh.new()
    # Single unified 12-vertex beveled glowing gold cruciform inlay cleanly proud at y=+-0.0106 (3.1mm proud!)
    ghw = 0.0038
    gold_poly_xz = [
        (-ghw, -0.222),
        (ghw, -0.222),
        (ghw, zc + ghw),
        (0.026, zc + ghw),
        (0.026, zc - ghw),
        (ghw, zc - ghw),
        (ghw, -0.290),
        (-ghw, -0.290),
        (-ghw, zc - ghw),
        (-0.026, zc - ghw),
        (-0.026, zc + ghw),
        (-ghw, zc + ghw),
    ]
    bm_add_extruded_poly_2d(
        bm_gold, gold_poly_xz, y_back=0.0106, y_front=-0.0106, bevel_inset=0.0009, bevel_depth=0.0011, cap_center=(0.0, zc)
    )

    # Raised faceted octagonal glowing gold reliquary medallion at cross intersection on BOTH faces!
    bm_add_lathe(
        bm_gold,
        [
            (0.0, -0.0142),
            (0.0055, -0.0138),
            (0.0102, -0.0110),
            (0.0108, -0.0072),
            (0.0108, 0.0072),
            (0.0102, 0.0110),
            (0.0055, 0.0138),
            (0.0, 0.0142),
        ],
        segs=8,
        center=(0.0, 0.0, zc),
        rot_mat=rot_y_face,
        cap_bottom=False,
        cap_top=False,
    )
    gb.add_bmesh("CrossGoldInset", bm_gold, "emissive", p_gold_glow, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_rel_abbey_rosary.glb"))


# ==============================================================================
# RELIC 4: CORVIN'S ACOUSTIC ASTROLABE (gear_rel_corvin_astrolabe.glb)
# ==============================================================================
def build_rel_corvin_astrolabe():
    gb = GearPieceBuilder("gear_rel_corvin_astrolabe", metal_metallic=0.90, metal_roughness=0.22, emissive_strength=2.5)

    p_brass = make_painter(0xC99838, 0xF7D778, 0x5E4212, mode="metal_patina", noise_amt=0.12)
    p_brass_dark = make_painter(0x9C7228, 0xD6AE55, 0x452F0C, mode="metal_patina", noise_amt=0.14)
    p_crystal = make_painter(
        0x9B3BFF,
        0xFFF2AE,
        0x521296,
        mode="gem_duotone",
        alt_hex=0xFFA424,
        axis_dir=(0.15, -0.35, 0.92),
        center=(0.0, 0.0, 0.0),
        span=0.056,
    )
    p_pip = make_painter(
        0xFFB838,
        0xFFF4B8,
        0xA636E8,
        mode="gem_duotone",
        alt_hex=0xFF8C1A,
        axis_dir=(0.0, -0.5, 0.86),
        center=(0.0, 0.0, 0.0),
        span=0.14,
    )

    bm_brass = bmesh.new()
    bm_trim = bmesh.new()
    bm_em = bmesh.new()

    def _ring_profile(rad_half, ax_half):
        b = min(rad_half, ax_half) * 0.28
        return [
            (-rad_half, -ax_half + b),
            (-rad_half + b, -ax_half),
            (rad_half - b, -ax_half),
            (rad_half, -ax_half + b),
            (rad_half, ax_half - b),
            (rad_half - b, ax_half),
            (-rad_half + b, ax_half),
            (-rad_half, ax_half - b),
        ]

    # 1. Outer Meridian Ring (R=0.128m, facing -Y in XZ plane!)
    rot_outer = Euler((math.radians(90.0), 0.0, 0.0), "XYZ").to_matrix()
    R_out = 0.128
    bm_add_swept_ring(bm_brass, R_out, _ring_profile(0.0052, 0.0076), seg_u=56, rot_mat=rot_outer)

    # 7 sculpted gilded-brass 7-pointed star spikes evenly spaced around outer meridian ring (r -> 0.154m!)
    for k in range(7):
        ang = math.pi * 0.5 + (k / 7.0) * math.tau
        # Point on outer ring in XZ plane
        dir_v = Vector((math.cos(ang), 0.0, math.sin(ang))).normalized()
        rm = _basis_from_z(dir_v)
        base_p = dir_v * (R_out + 0.0038)
        # Stepped collared base + razor 4-sided star-pyramidal spike
        bm_add_lathe(
            bm_brass,
            [
                (0.0075, -0.002),
                (0.0085, 0.0035),
                (0.0058, 0.0065),
                (0.0036, 0.0155),
                (0.0, 0.0255),
            ],
            segs=4,
            center=base_p,
            rot_mat=rm,
            angle_offset=math.pi * 0.25,
        )
        # Small glowing amber-violet crystal pip inlaid cleanly on the front & back collar of each star spike!
        for sy in (-0.0074, 0.0074):
            pip_p = dir_v * R_out + Vector((0.0, sy, 0.0))
            bm_add_lathe(
                bm_em,
                [(0.0, -0.0028), (0.0040, 0.0), (0.0, 0.0028)],
                segs=6,
                center=pip_p,
                rot_mat=rot_outer,
            )

    # 28 crisp raised tick notches around outer meridian ring!
    for k in range(28):
        if k % 4 == 0:
            continue  # avoid star spike bases
        ang = math.pi * 0.5 + (k / 28.0) * math.tau
        dir_v = Vector((math.cos(ang), 0.0, math.sin(ang)))
        rm = _basis_from_z(dir_v)
        bm_add_beveled_box(
            bm_trim,
            (0.0024, 0.0168, 0.0034),
            center=dir_v * (R_out + 0.0045),
            rot_mat=rm,
            bevel=0.0005,
        )

    # 2. Middle Ecliptic Ring (R=0.102m, tilted dynamically at (28°, 24°, 10°))
    rot_mid = Euler((math.radians(90.0 + 28.0), math.radians(24.0), math.radians(10.0)), "XYZ").to_matrix()
    R_mid = 0.102
    bm_add_swept_ring(bm_brass, R_mid, _ring_profile(0.0044, 0.0064), seg_u=48, rot_mat=rot_mid)

    # 14 acoustic degree bosses around middle ring
    for k in range(14):
        ang = (k / 14.0) * math.tau
        p_loc = Vector((math.cos(ang) * (R_mid + 0.0042), math.sin(ang) * (R_mid + 0.0042), 0.0))
        p_w = rot_mid @ p_loc
        bm_add_sphere(bm_trim, 0.0038, center=p_w, u_segs=8, v_segs=6)

    # Physically join Outer Ring <-> Middle Ring along their EXACT line of intersection (two brass trunnion pins!)
    n_out = (rot_outer @ Vector((0.0, 0.0, 1.0))).normalized()
    n_mid = (rot_mid @ Vector((0.0, 0.0, 1.0))).normalized()
    axis_om = n_out.cross(n_mid).normalized()
    for sgn in (-1.0, 1.0):
        d = axis_om * sgn
        rm = _basis_from_z(d)
        bm_add_lathe(
            bm_trim,
            [
                (0.0032, R_mid - 0.001),
                (0.0052, R_mid + 0.005),
                (0.0034, (R_mid + R_out) * 0.5),
                (0.0052, R_out - 0.005),
                (0.0032, R_out + 0.001),
            ],
            segs=10,
            center=(0.0, 0.0, 0.0),
            rot_mat=rm,
        )

    # 3. Inner Equatorial / Rete Ring (R=0.075m, tilted counter-axis!)
    rot_in = Euler((math.radians(90.0 - 36.0), math.radians(-46.0), math.radians(28.0)), "XYZ").to_matrix()
    R_in = 0.075
    bm_add_swept_ring(bm_brass, R_in, _ring_profile(0.0038, 0.0054), seg_u=42, rot_mat=rot_in)

    # Physically join Middle Ring <-> Inner Ring along their EXACT intersection line!
    n_in = (rot_in @ Vector((0.0, 0.0, 1.0))).normalized()
    axis_mi = n_mid.cross(n_in).normalized()
    for sgn in (-1.0, 1.0):
        d = axis_mi * sgn
        rm = _basis_from_z(d)
        bm_add_lathe(
            bm_trim,
            [
                (0.0028, R_in - 0.001),
                (0.0046, R_in + 0.004),
                (0.0030, (R_in + R_mid) * 0.5),
                (0.0046, R_mid - 0.004),
                (0.0028, R_mid + 0.001),
            ],
            segs=10,
            center=(0.0, 0.0, 0.0),
            rot_mat=rm,
        )

    # 4. Central Polar Axis Spindle + Acoustic Cradle Claws anchoring the Hearth-Crystal cleanly!
    # Vertical polar spindle from outer ring poles (+Z/-Z at R_out) into north/south crystal tips!
    for sgn in (-1.0, 1.0):
        bm_add_lathe(
            bm_trim,
            [
                (0.0055, sgn * 0.048),
                (0.0032, sgn * 0.062),
                (0.0048, sgn * 0.078),
                (0.0026, sgn * 0.100),
                (0.0052, sgn * (R_out - 0.003)),
            ] if sgn > 0 else [
                (0.0052, sgn * (R_out - 0.003)),
                (0.0026, sgn * 0.100),
                (0.0048, sgn * 0.078),
                (0.0032, sgn * 0.062),
                (0.0055, sgn * 0.048),
            ],
            segs=10,
        )

    # 4 graceful curved brass alidade/tuning-fork prongs connecting Inner Ring directly to crystal girdle!
    for k in range(4):
        ang = (k / 4.0) * math.tau + math.pi * 0.25
        p_ring = rot_in @ Vector((math.cos(ang) * (R_in - 0.001), math.sin(ang) * (R_in - 0.001), 0.0))
        p_mid = p_ring.normalized() * 0.056 + Vector((0.0, 0.0, 0.008 * (1 if k % 2 == 0 else -1)))
        p_grip = p_ring.normalized() * 0.036
        bm_add_tube(bm_trim, [p_ring, p_mid, p_grip], [0.0032, 0.0028, 0.0034], seg_r=6)

    # Delicate equatorial brass collar band hugging the crystal waist cleanly
    bm_add_swept_ring(
        bm_trim,
        0.0425,
        [(-0.0022, -0.0032), (0.0024, -0.0032), (0.0032, 0.0), (0.0024, 0.0032), (-0.0022, 0.0032)],
        seg_u=8,
    )

    gb.add_bmesh("AstrolabeRings", bm_brass, "metal", p_brass, smooth=True, edge_split_deg=42.0)
    gb.add_bmesh("AstrolabeHardware", bm_trim, "metal", p_brass_dark, smooth=True, edge_split_deg=48.0)

    # 5. Blazing Violet-and-Amber Hearth-Crystal Octahedron at (0, 0, 0) (`_emissive`, razor facets!)
    bm_core = bmesh.new()
    # Elongated faceted octahedron with beveled equatorial facets + subtle nested radiant star ridges!
    bm_add_lathe(
        bm_core,
        [
            (0.0, -0.056),
            (0.024, -0.032),
            (0.041, -0.005),
            (0.041, 0.005),
            (0.024, 0.032),
            (0.0, 0.056),
        ],
        segs=8,
        center=(0.0, 0.0, 0.0),
        angle_offset=math.pi / 8.0,
        cap_bottom=False,
        cap_top=False,
    )
    # 4 crisp protruding crystal ridge fins at diagonal azimuths for extra faceted sparkle
    for k in range(4):
        ang = (k / 4.0) * math.tau
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        rm = _basis_from_z(d)
        bm_add_lathe(
            bm_core,
            [(0.011, 0.026), (0.007, 0.040), (0.0, 0.047)],
            segs=4,
            center=(0.0, 0.0, 0.0),
            rot_mat=rm,
        )
    gb.add_bmesh("HearthCrystalCore", bm_core, "emissive", p_crystal, smooth=False)
    gb.add_bmesh("OuterSpikePips", bm_em, "emissive", p_pip, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_rel_corvin_astrolabe.glb"))


# ==============================================================================
# RELIC 5: EMBER CROWN OF MONTAILLOU (gear_rel_hearth_crown.glb)
# ==============================================================================
def build_rel_hearth_crown():
    gb = GearPieceBuilder("gear_rel_hearth_crown", metal_metallic=0.92, metal_roughness=0.22, emissive_strength=2.5)

    p_gold = make_painter(0xD8A230, 0xFFE284, 0x6E480C, mode="metal_patina", noise_amt=0.11)
    p_gold_deep = make_painter(0xAC781E, 0xDFB048, 0x523408, mode="metal_patina", noise_amt=0.14)
    p_ember = make_painter(
        0xFF7E12,
        0xFFF4B0,
        0xC82406,
        mode="gem_duotone",
        alt_hex=0xFFA822,
        axis_dir=(0.0, 0.0, 1.0),
        center=(0.0, 0.0, 0.040),
        span=0.062,
    )

    # 1. Open Wrought-Gold Circular Brow Band (inner r=0.118m, outer r=0.138m, z=-0.020..+0.026)
    bm_band = bmesh.new()
    # Closed cross-section profile revolved cleanly around Z (open hollow center!)
    band_prof = [
        (0.118, -0.019),
        (0.121, -0.020),
        (0.135, -0.020),
        (0.138, -0.015),  # lower rolled cornice
        (0.134, -0.010),
        (0.131, -0.008),  # hammered waist recess
        (0.131, 0.012),
        (0.135, 0.015),
        (0.138, 0.020),   # upper bold cornice
        (0.135, 0.026),
        (0.121, 0.026),
        (0.118, 0.024),
    ]
    # Sweep as closed ring in XY plane (profile given directly as radial offset from R=0!)
    bm_add_swept_ring(
        bm_band,
        0.0,
        band_prof,
        seg_u=56,
    )

    # 7 hammered-gold cross-rivet bosses seated around the brow band waist between the 7 peaks
    bm_orn = bmesh.new()
    for i in range(7):
        ang_mid = -math.pi * 0.5 + ((i + 0.5) / 7.0) * math.tau
        rad = Vector((math.cos(ang_mid), math.sin(ang_mid), 0.0))
        rm = _basis_from_z(rad)
        # Stepped raised Gothic cross-rivet stud on brow frieze (distinct depths -> ZERO coplanar Z-fighting!)
        bm_add_beveled_box(bm_orn, (0.014, 0.0052, 0.0066), center=rad * 0.133 + Vector((0, 0, 0.002)), rot_mat=rm, bevel=0.001)
        bm_add_beveled_box(bm_orn, (0.0054, 0.014, 0.0086), center=rad * 0.133 + Vector((0, 0, 0.002)), rot_mat=rm, bevel=0.001)

        # Low scalloped golden Gothic arch linking adjacent peaks cleanly
        ang0 = -math.pi * 0.5 + (i / 7.0) * math.tau + 0.18
        ang1 = -math.pi * 0.5 + ((i + 1) / 7.0) * math.tau - 0.18
        arch_pts = []
        for k in range(9):
            u = k / 8.0
            a = ang0 + (ang1 - ang0) * u
            z_a = 0.023 + 0.021 * math.sin(u * math.pi)
            r_a = 0.130 + 0.004 * math.sin(u * math.pi)
            arch_pts.append(Vector((r_a * math.cos(a), r_a * math.sin(a), z_a)))
        bm_add_tube(bm_orn, arch_pts, [0.0046 - 0.0010 * math.sin((k / 8.0) * math.pi) for k in range(9)], seg_r=7)

    # 2. 7 Sculpted Flame-Like Golden Peaks (front peak tallest at -Y -> z=+0.132!)
    bm_gems = bmesh.new()
    # Sovereign graduated peak heights: index 0 at front (-Y) is tallest!
    peak_heights = [0.132, 0.114, 0.100, 0.092, 0.092, 0.100, 0.114]

    for i in range(7):
        ang = -math.pi * 0.5 + (i / 7.0) * math.tau
        rad = Vector((math.cos(ang), math.sin(ang), 0.0))
        tan = Vector((-math.sin(ang), math.cos(ang), 0.0))
        up = Vector((0.0, 0.0, 1.0))
        h_tip = peak_heights[i]
        h_span = h_tip - 0.022
        w_base = 0.026 if i == 0 else 0.022

        # Twin curving sculpted wrought-gold S-flame blades forming an open cathedral flame cradle!
        for sgn in (-1.0, 1.0):
            flame_pts = []
            flame_r = []
            for k in range(11):
                u = k / 10.0
                # Sinuous flame curve: flares slightly outward around jewel, then sweeps into sharp licking apex!
                tang_off = sgn * w_base * ((1.0 - u) ** 0.72) * (1.0 + 0.32 * math.sin(u * math.pi))
                if u > 0.85:
                    tang_off *= max(0.0, (1.0 - u) / 0.15)
                r_off = 0.130 + 0.015 * (u ** 1.35) + 0.004 * math.sin(u * math.pi)
                z_val = 0.020 + h_span * u
                p = rad * r_off + tan * tang_off + up * z_val
                flame_pts.append(p)
                flame_r.append(0.0062 * (1.0 - 0.62 * u) + 0.0018)
            bm_add_tube(bm_band, flame_pts, flame_r, seg_r=7, aspect_y=0.72)

            # Secondary outer flame curl accent flaring gracefully off the lower flank
            curl_pts = [
                rad * 0.131 + tan * (sgn * w_base * 0.92) + up * 0.026,
                rad * 0.137 + tan * (sgn * (w_base + 0.010)) + up * (0.026 + h_span * 0.28),
                rad * 0.142 + tan * (sgn * (w_base + 0.005)) + up * (0.026 + h_span * 0.48),
            ]
            bm_add_tube(bm_orn, curl_pts, [0.0046, 0.0038, 0.0018], seg_r=6)

        # Razor-crisp wrought-gold apical flame finial where the twin S-flame blades meet at h_tip!
        tip_dir = (up + rad * 0.18).normalized()
        rm_tip = _basis_from_z(tip_dir)
        bm_add_lathe(
            bm_band,
            [(0.0044, -0.004), (0.0032, 0.002), (0.0, 0.011)],
            segs=6,
            center=rad * 0.145 + up * (h_tip - 0.002),
            rot_mat=rm_tip,
        )

        # Chalice seat cup + 4 curved golden claws anchoring the glowing hearth-ember flame jewel at z=0.031
        j_r = 0.1335
        j_z0 = 0.031
        j_h = h_span * 0.58
        j_rx = 0.0145 if i == 0 else 0.0122
        seat_p = rad * j_r + up * j_z0
        bm_add_lathe(
            bm_orn,
            [(0.007, -0.010), (j_rx * 0.92, 0.002), (j_rx * 1.04, 0.008), (j_rx * 0.65, 0.004)],
            segs=8,
            center=seat_p,
        )
        for c_ang in (0.35, 1.92, 3.49, 5.06):
            cd = rad * math.cos(c_ang) + tan * math.sin(c_ang)
            bm_add_tube(
                bm_orn,
                [
                    seat_p + cd * (j_rx * 0.96) + up * 0.004,
                    seat_p + cd * (j_rx * 1.12) + up * (j_h * 0.24),
                    seat_p + cd * (j_rx * 0.88) + up * (j_h * 0.40),
                ],
                [0.0026, 0.0022, 0.0013],
                seg_r=5,
            )

        # Glowing faceted Hearth-Ember Flame Jewel cradled proudly inside the golden flame peak!
        # Exact tangential-radial orthonormal frame so ALL 7 jewels face uniformly outward!
        j_dir = (up + rad * 0.14).normalized()
        j_rad = (rad - j_dir * rad.dot(j_dir)).normalized()
        j_tan = j_dir.cross(j_rad).normalized()
        rm_j = Matrix((
            (j_tan.x, j_rad.x, j_dir.x),
            (j_tan.y, j_rad.y, j_dir.y),
            (j_tan.z, j_rad.z, j_dir.z),
        ))
        # Faceted twisting flame teardrop profile
        bm_add_lathe(
            bm_gems,
            [
                (0.0, 0.0),
                (j_rx * 0.85, j_h * 0.16),
                (j_rx * 1.02, j_h * 0.34),
                (j_rx * 0.78, j_h * 0.60),
                (j_rx * 0.38, j_h * 0.84),
                (0.0, j_h * 1.06),
            ],
            segs=7,
            center=seat_p + up * 0.002,
            rot_mat=rm_j,
            scale_xy=(1.0, 0.72),
            cap_bottom=False,
            cap_top=False,
        )

        # Small glowing ember jewel nestled atop each linking arch between the 7 peaks!
        ang_mid = -math.pi * 0.5 + ((i + 0.5) / 7.0) * math.tau
        rad_m = Vector((math.cos(ang_mid), math.sin(ang_mid), 0.0))
        bm_add_lathe(
            bm_gems,
            [(0.0, -0.007), (0.0068, 0.0), (0.0, 0.010)],
            segs=6,
            center=rad_m * 0.135 + up * 0.045,
        )

    gb.add_bmesh("CrownBandPeaks", bm_band, "metal", p_gold, smooth=True, edge_split_deg=44.0)
    gb.add_bmesh("CrownFiligree", bm_orn, "metal", p_gold_deep, smooth=True, edge_split_deg=48.0)
    gb.add_bmesh("CrownEmberJewels", bm_gems, "emissive", p_ember, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_rel_hearth_crown.glb"))


# ==============================================================================
# SHARED RING ORIENTATION & BEZEL FRAME HELPER
# ==============================================================================
# Ring hoop lies in the YZ plane (finger axis along X).
# Front bezel sits at angle `BEZEL_THETA` pointing cleanly toward -Y/+Z!
# Explicit right-handed orthonormal columns (det = +1):
#   local X -> world (0, -1, 0)  (-Y forward!)
#   local Y -> world (0,  0, 1)  (+Z up!)
#   local Z -> world (-1, 0, 0)  (finger axis along X)
RING_FRAME = Matrix((
    (0.0, 0.0, -1.0),
    (-1.0, 0.0, 0.0),
    (0.0, 1.0, 0.0),
))
# Check determinant: +1 (pure right-handed rotation!).
# In RING_FRAME:
#   theta = 0       -> world (0, -1, 0) (-Y)
#   theta = pi/2    -> world (0,  0, 1) (+Z)
#   theta = 0.72rad (~41°) -> world (0, -0.752, +0.659) = crisp -Y/+Z front-top!
BEZEL_THETA = math.radians(40.0)
BEZEL_DIR = (RING_FRAME @ Vector((math.cos(BEZEL_THETA), math.sin(BEZEL_THETA), 0.0))).normalized()
# Orthonormal bezel basis: local +Z = BEZEL_DIR, local +X = world +X (across finger), local +Y = tangent along hoop!
_bezel_x = Vector((1.0, 0.0, 0.0))
_bezel_y = BEZEL_DIR.cross(_bezel_x).normalized()
BEZEL_MAT = Matrix((
    (_bezel_x.x, _bezel_y.x, BEZEL_DIR.x),
    (_bezel_x.y, _bezel_y.y, BEZEL_DIR.y),
    (_bezel_x.z, _bezel_y.z, BEZEL_DIR.z),
))


def _shoulder_flare(theta: float, peak_width: float = 1.65, peak_thick: float = 1.38):
    """Smooth cosine falloff peaking at BEZEL_THETA for authentic signet ring shoulder widening."""
    d = math.cos(theta - BEZEL_THETA)
    w = max(0.0, d) ** 2.0
    return 1.0 + (peak_thick - 1.0) * w, 1.0 + (peak_width - 1.0) * w


# ==============================================================================
# RING 6: RING OF SOOT & SPARKS (gear_ring_soot_sparks.glb)
# ==============================================================================
def build_ring_soot_sparks():
    gb = GearPieceBuilder("gear_ring_soot_sparks", metal_metallic=0.80, metal_roughness=0.38, emissive_strength=2.5)

    p_iron = make_painter(0x36343A, 0x6A6772, 0x18171C, mode="metal_patina", noise_amt=0.20, freq=85.0)
    p_flint = make_painter(0x2B2A30, 0x565562, 0x121216, mode="metal_patina", noise_amt=0.22, freq=95.0)
    p_ember = make_painter(
        0xFF6B0A,
        0xFFF4B6,
        0xBA1E04,
        mode="gem_duotone",
        alt_hex=0xFFA820,
        axis_dir=BEZEL_DIR,
        center=BEZEL_DIR * 0.056,
        span=0.032,
    )
    p_halo = make_painter(
        0xFF9E24,
        0xFFF6C2,
        0xE03C08,
        mode="halo_spark",
        center=BEZEL_DIR * 0.064,
        span=0.044,
    )

    R = 0.044
    # 1. Dark forged hammered-iron band (chunky octagonal blacksmith bevels!)
    bm_band = bmesh.new()
    iron_prof = [
        (-0.0068, -0.0064),
        (-0.0052, -0.0086),
        (0.0046, -0.0086),
        (0.0074, -0.0054),
        (0.0074, 0.0054),
        (0.0046, 0.0086),
        (-0.0052, 0.0086),
        (-0.0068, 0.0064),
    ]

    def _hammered_band(theta, r_off, a_off):
        tf, wf = _shoulder_flare(theta, peak_width=1.62, peak_thick=1.35)
        # Subtle forged hammer dimples on outer faces
        ham = 0.0009 * math.sin(theta * 14.0) if r_off > 0.002 else 0.0
        return r_off * tf + ham, a_off * wf

    bm_add_swept_ring(bm_band, R, iron_prof, seg_u=24, rot_mat=RING_FRAME, profile_transform_fn=_hammered_band)

    # 4 forged iron anvil rivets seated on the flaring shoulders
    for d_ang in (-0.58, -0.38, 0.38, 0.58):
        th = BEZEL_THETA + d_ang
        rad = (RING_FRAME @ Vector((math.cos(th), math.sin(th), 0.0))).normalized()
        for sx in (-0.0095, 0.0095):
            bm_add_sphere(bm_band, 0.0032, center=rad * (R + 0.0088) + Vector((sx, 0.0, 0.0)), u_segs=7, v_segs=5)
    gb.add_bmesh("ForgedIronBand", bm_band, "metal", p_iron, smooth=False)

    # 2. Jagged Flint-Shard Bezel gripping the glowing ember-quartz!
    bm_bezel = bmesh.new()
    bez_base = BEZEL_DIR * (R + 0.002)
    # Chunky chiseled dark-flint base collar
    bm_add_lathe(
        bm_bezel,
        [
            (0.017, 0.0),
            (0.023, 0.006),
            (0.021, 0.015),
            (0.015, 0.016),
            (0.012, 0.008),
        ],
        segs=7,
        center=bez_base,
        rot_mat=BEZEL_MAT,
        radial_mod_fn=lambda a, z: 1.0 + 0.11 * math.sin(a * 3.0 + 0.7),
    )
    # 6 jagged angular forged-flint splinters/claws rising unevenly around the ember-quartz!
    for k in range(6):
        ang = (k / 6.0) * math.tau + 0.25
        h_claw = 0.024 + 0.007 * (k % 2)
        c_rad = Vector((math.cos(ang), math.sin(ang), 0.0))
        c_tan = Vector((-math.sin(ang), math.cos(ang), 0.0))
        pts_loc = [
            c_rad * 0.0195 + Vector((0.0, 0.0, 0.006)),
            c_rad * 0.0215 + c_tan * 0.0018 + Vector((0.0, 0.0, h_claw * 0.62)),
            c_rad * 0.0165 + Vector((0.0, 0.0, h_claw)),
        ]
        pts_w = [bez_base + (BEZEL_MAT @ p) for p in pts_loc]
        bm_add_tube(bm_bezel, pts_w, [0.0050, 0.0038, 0.0014], seg_r=4)
    gb.add_bmesh("JaggedFlintBezel", bm_bezel, "metal", p_flint, smooth=False)

    # 3. Glowing Fiery-Orange Faceted Ember-Quartz Cluster (`_emissive`)
    bm_gem = bmesh.new()
    gem_base = BEZEL_DIR * (R + 0.011)
    # Main 6-sided pointed ember-quartz crystal
    bm_add_lathe(
        bm_gem,
        [
            (0.011, 0.0),
            (0.0165, 0.007),
            (0.0160, 0.018),
            (0.0085, 0.027),
            (0.0, 0.033),
        ],
        segs=6,
        center=gem_base,
        rot_mat=BEZEL_MAT,
        cap_top=False,
    )
    # Two smaller side-crystals fused cleanly at base for raw hearth-quartz energy!
    for ang, tilt, sc in ((0.6, 0.42, 0.62), (3.8, 0.38, 0.56)):
        rm_sub = BEZEL_MAT @ Euler((tilt * math.sin(ang), tilt * math.cos(ang), ang), "XYZ").to_matrix()
        sub_pos = gem_base + (BEZEL_MAT @ Vector((0.008 * math.cos(ang), 0.008 * math.sin(ang), 0.002)))
        bm_add_lathe(
            bm_gem,
            [(0.007 * sc, 0.0), (0.011 * sc, 0.010 * sc), (0.009 * sc, 0.020 * sc), (0.0, 0.030 * sc)],
            segs=5,
            center=sub_pos,
            rot_mat=rm_sub,
            cap_top=False,
        )
    gb.add_bmesh("EmberQuartzGem", bm_gem, "emissive", p_ember, smooth=False)

    # 4. Delicate Jagged Sparkle Crown Halo around the ember bezel (`_emissive`)
    bm_halo = bmesh.new()
    bm_add_sparkle_halo(
        bm_halo,
        center=BEZEL_DIR * (R + 0.020),
        rot_mat=BEZEL_MAT,
        collar_r=0.0215,
        outer_r=0.043,
        n_rays=8,
        ray_width=0.0046,
        thickness=0.0024,
        cup_tilt_z=0.006,
        asymmetric_jagged=True,
    )
    gb.add_bmesh("SparkCrownHalo", bm_halo, "emissive", p_halo, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_ring_soot_sparks.glb"))


# ==============================================================================
# RING 7: KARST SILVER SIGNET (gear_ring_karst_signet.glb)
# ==============================================================================
def build_ring_karst_signet():
    gb = GearPieceBuilder("gear_ring_karst_signet", metal_metallic=0.92, metal_roughness=0.18, emissive_strength=2.5)

    p_silver = make_painter(0xC2CDD8, 0xF4F9FF, 0x5B6878, mode="metal_patina", noise_amt=0.07)
    p_ice = make_painter(
        0x66D6FF,
        0xECFDFF,
        0x2278B8,
        mode="gem_glow",
        axis_dir=BEZEL_DIR,
        center=BEZEL_DIR * 0.062,
        span=0.026,
    )
    p_halo = make_painter(
        0x8AE6FF,
        0xF2FFFF,
        0x369CD6,
        mode="halo_spark",
        center=BEZEL_DIR * 0.064,
        span=0.042,
    )

    R = 0.044
    # 1. Gleaming Roman Silver Band with Sculpted Fluted Shoulders!
    bm_band = bmesh.new()
    # Profile with 3 classical Roman flutes along the outer face
    fluted_prof = [
        (-0.0062, -0.0068),
        (-0.0045, -0.0086),
        (0.0048, -0.0088),
        (0.0070, -0.0068),
        (0.0060, -0.0042),  # flute 1 trough
        (0.0074, -0.0018),  # center ridge left
        (0.0074, 0.0018),   # center ridge right
        (0.0060, 0.0042),   # flute 2 trough
        (0.0070, 0.0068),
        (0.0048, 0.0088),
        (-0.0045, 0.0086),
        (-0.0062, 0.0068),
    ]

    def _roman_fluted(theta, r_off, a_off):
        tf, wf = _shoulder_flare(theta, peak_width=1.72, peak_thick=1.34)
        # Deepen flutes dramatically across the wide shoulders!
        sh_w = max(0.0, math.cos(theta - BEZEL_THETA)) ** 1.6
        if r_off > 0.0055 and abs(a_off) > 0.0030 and abs(a_off) < 0.0055:
            r_off -= 0.0016 * sh_w
        return r_off * tf, a_off * wf

    bm_add_swept_ring(bm_band, R, fluted_prof, seg_u=40, rot_mat=RING_FRAME, profile_transform_fn=_roman_fluted)

    # 2. Stepped Octagonal Roman Collet Silver Bezel
    bez_base = BEZEL_DIR * (R + 0.003)
    bm_add_lathe(
        bm_band,
        [
            (0.0175, 0.0),
            (0.0225, 0.005),
            (0.0235, 0.010),
            (0.0215, 0.014),
            (0.0225, 0.017),
            (0.0185, 0.020),
            (0.0155, 0.016),
            (0.0140, 0.008),
        ],
        segs=8,
        center=bez_base,
        rot_mat=BEZEL_MAT,
        angle_offset=math.pi / 8.0,
    )
    # 4 corner silver granulation pearls & sleek Roman prongs
    for k in range(4):
        ang = (k / 4.0) * math.tau + math.pi * 0.25
        p_c = bez_base + (BEZEL_MAT @ Vector((0.0205 * math.cos(ang), 0.0205 * math.sin(ang), 0.0195)))
        bm_add_sphere(bm_band, 0.0036, center=p_c, u_segs=8, v_segs=6)
    gb.add_bmesh("KarstSilverBand", bm_band, "metal", p_silver, smooth=True, edge_split_deg=38.0)

    # 3. Luminous Pale Ice-Blue Emerald-Cut / Octagonal Step-Faceted Signet Stone (`_emissive`)
    bm_gem = bmesh.new()
    gem_base = BEZEL_DIR * (R + 0.013)
    bm_add_lathe(
        bm_gem,
        [
            (0.0140, 0.0),
            (0.0182, 0.008),
            (0.0175, 0.012),
            (0.0145, 0.0175),
            (0.0105, 0.0215),
        ],
        segs=8,
        center=gem_base,
        rot_mat=BEZEL_MAT,
        angle_offset=math.pi / 8.0,
        scale_xy=(1.08, 0.92),
        cap_bottom=True,
        cap_top=True,
    )
    gb.add_bmesh("KarstIceGem", bm_gem, "emissive", p_ice, smooth=False)

    # 4. Crisp 8-Point Glacial Frost-Star Sparkle Halo (`_emissive`)
    bm_halo = bmesh.new()
    bm_add_sparkle_halo(
        bm_halo,
        center=BEZEL_DIR * (R + 0.021),
        rot_mat=BEZEL_MAT,
        collar_r=0.0212,
        outer_r=0.042,
        n_rays=8,
        alt_ratio=0.62,
        ray_width=0.0042,
        thickness=0.0022,
        cup_tilt_z=0.0045,
        angle_offset=0.0,
    )
    gb.add_bmesh("KarstFrostHalo", bm_halo, "emissive", p_halo, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_ring_karst_signet.glb"))


# ==============================================================================
# RING 8: RING OF WARM ASH (gear_ring_warm_ash.glb)
# ==============================================================================
def build_ring_warm_ash():
    gb = GearPieceBuilder("gear_ring_warm_ash", metal_metallic=0.88, metal_roughness=0.28, emissive_strength=2.5)

    p_copper = make_painter(0xC96838, 0xF2A678, 0x5E2810, mode="metal_patina", noise_amt=0.15, freq=70.0)
    p_copper_wire = make_painter(0xDC7A48, 0xFFC092, 0x6E3216, mode="metal_patina", noise_amt=0.10)
    p_cinder = make_painter(
        0xFF9618,
        0xFFF3A8,
        0xC83C06,
        mode="gem_duotone",
        alt_hex=0xFFBE34,
        axis_dir=BEZEL_DIR,
        center=BEZEL_DIR * 0.060,
        span=0.026,
    )
    p_halo = make_painter(
        0xFFB02E,
        0xFFF6BE,
        0xDC5A10,
        mode="halo_spark",
        center=BEZEL_DIR * 0.063,
        span=0.042,
    )

    R = 0.044
    # 1. Warm Hammered-Copper Central Band (`_metal`)
    bm_band = bmesh.new()
    cop_prof = [
        (-0.0064, -0.0062),
        (-0.0050, -0.0074),
        (0.0056, -0.0074),
        (0.0072, -0.0052),
        (0.0072, 0.0052),
        (0.0056, 0.0074),
        (-0.0050, 0.0074),
        (-0.0064, 0.0062),
    ]

    def _copper_flare(theta, r_off, a_off):
        tf, wf = _shoulder_flare(theta, peak_width=1.45, peak_thick=1.28)
        dimple = 0.0007 * math.sin(theta * 18.0 + a_off * 240.0) if r_off > 0.002 else 0.0
        return r_off * tf + dimple, a_off * wf

    bm_add_swept_ring(bm_band, R, cop_prof, seg_u=40, rot_mat=RING_FRAME, profile_transform_fn=_copper_flare)

    # Scalloped copper hearth-basket bezel cup
    bez_base = BEZEL_DIR * (R + 0.002)
    bm_add_lathe(
        bm_band,
        [
            (0.0155, 0.0),
            (0.0210, 0.006),
            (0.0228, 0.014),
            (0.0195, 0.019),
            (0.0160, 0.016),
            (0.0140, 0.008),
        ],
        segs=16,
        center=bez_base,
        rot_mat=BEZEL_MAT,
        radial_mod_fn=lambda a, z: 1.0 + 0.05 * math.cos(a * 8.0),
    )
    # 4 warm arched copper hearth-claws cradling the amber cinder stone
    for k in range(4):
        ang = (k / 4.0) * math.tau + math.pi * 0.25
        cr = Vector((math.cos(ang), math.sin(ang), 0.0))
        pts_w = [
            bez_base + (BEZEL_MAT @ (cr * 0.0205 + Vector((0, 0, 0.010)))),
            bez_base + (BEZEL_MAT @ (cr * 0.0215 + Vector((0, 0, 0.019)))),
            bez_base + (BEZEL_MAT @ (cr * 0.0160 + Vector((0, 0, 0.024)))),
        ]
        bm_add_tube(bm_band, pts_w, [0.0038, 0.0034, 0.0024], seg_r=6)
    gb.add_bmesh("HammeredCopperBand", bm_band, "metal", p_copper, smooth=True, edge_split_deg=48.0)

    # 2. Twisted Copper Wire Rope Edges along BOTH sides of the band + braided collar around bezel!
    bm_wire = bmesh.new()
    for edge_sgn in (-1.0, 1.0):
        for strand in (0, 1):
            pts = []
            n_w = 72
            for i in range(n_w):
                th = (i / n_w) * math.tau
                tf, wf = _shoulder_flare(th, peak_width=1.45, peak_thick=1.28)
                twist = th * 20.0 + strand * math.pi
                r_c = R + 0.0040 * tf + 0.0018 * math.cos(twist)
                a_c = edge_sgn * (0.0080 * wf) + 0.0018 * math.sin(twist)
                pts.append(RING_FRAME @ Vector((r_c * math.cos(th), r_c * math.sin(th), a_c)))
            bm_add_tube(bm_wire, pts, 0.0021, seg_r=6, closed=True)

    # Miniature twisted copper rope collar encircling the bezel waist
    for strand in (0, 1):
        pts = []
        n_c = 44
        for i in range(n_c):
            a = (i / n_c) * math.tau
            tw = a * 12.0 + strand * math.pi
            rr = 0.0226 + 0.0015 * math.cos(tw)
            zz = 0.0125 + 0.0015 * math.sin(tw)
            pts.append(bez_base + (BEZEL_MAT @ Vector((rr * math.cos(a), rr * math.sin(a), zz))))
        bm_add_tube(bm_wire, pts, 0.0019, seg_r=6, closed=True)
    gb.add_bmesh("TwistedCopperWire", bm_wire, "metal", p_copper_wire, smooth=True)

    # 3. Glowing Warm Amber-Gold Rose-Cut Hearth Cinder Gem (`_emissive`)
    bm_gem = bmesh.new()
    gem_base = BEZEL_DIR * (R + 0.013)
    bm_add_lathe(
        bm_gem,
        [
            (0.0145, 0.0),
            (0.0188, 0.0075),
            (0.0168, 0.0145),
            (0.0105, 0.0210),
            (0.0, 0.0255),
        ],
        segs=10,
        center=gem_base,
        rot_mat=BEZEL_MAT,
        cap_top=False,
    )
    gb.add_bmesh("HearthCinderGem", bm_gem, "emissive", p_cinder, smooth=False)

    # 4. 10-Petal Warm Sunburst Hearth-Glow Halo (`_emissive`)
    bm_halo = bmesh.new()
    bm_add_sparkle_halo(
        bm_halo,
        center=BEZEL_DIR * (R + 0.020),
        rot_mat=BEZEL_MAT,
        collar_r=0.0220,
        outer_r=0.0425,
        n_rays=10,
        alt_ratio=0.72,
        ray_width=0.0040,
        thickness=0.0022,
        cup_tilt_z=0.0050,
    )
    gb.add_bmesh("WarmAshHalo", bm_halo, "emissive", p_halo, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_ring_warm_ash.glb"))


# ==============================================================================
# RING 9: INQUISITOR'S SILVER SEAL (gear_ring_inquisitor_seal.glb)
# ==============================================================================
def build_ring_inquisitor_seal():
    gb = GearPieceBuilder("gear_ring_inquisitor_seal", metal_metallic=0.90, metal_roughness=0.22, emissive_strength=2.5)

    p_silver = make_painter(0xB4BCC8, 0xECF2FA, 0x444B58, mode="metal_patina", noise_amt=0.10)
    p_niello = make_painter(0x788090, 0xBCC5D4, 0x2C313C, mode="metal_patina", noise_amt=0.12)
    p_crimson = make_painter(
        0xE62222,
        0xFF7042,
        0x8A0A12,
        mode="gem_glow",
        axis_dir=BEZEL_DIR,
        center=BEZEL_DIR * 0.062,
        span=0.024,
    )
    p_seven_gold = make_painter(
        0xFFD238,
        0xFFF8C6,
        0xE87612,
        mode="gem_glow",
        axis_dir=BEZEL_DIR,
        center=BEZEL_DIR * 0.072,
        span=0.016,
    )
    p_halo = make_painter(
        0xFF8C24,
        0xFFE46A,
        0xE61E24,
        mode="halo_spark",
        center=BEZEL_DIR * 0.064,
        span=0.045,
    )

    R = 0.044
    # 1. Heavy Angular Tribunal Silver Band (crisp beveled authoritative silhouette!)
    bm_band = bmesh.new()
    trib_prof = [
        (-0.0066, -0.0070),
        (-0.0046, -0.0094),
        (0.0048, -0.0094),
        (0.0080, -0.0064),
        (0.0080, 0.0064),
        (0.0048, 0.0094),
        (-0.0046, 0.0094),
        (-0.0066, 0.0070),
    ]

    def _angular_tribunal(theta, r_off, a_off):
        tf, wf = _shoulder_flare(theta, peak_width=1.75, peak_thick=1.42)
        # Subtle octagonal outer facets along shank for austere tribunal geometry
        if r_off > 0.003:
            r_off += 0.0014 * math.cos(theta * 8.0)
        return r_off * tf, a_off * wf

    bm_add_swept_ring(bm_band, R, trib_prof, seg_u=32, rot_mat=RING_FRAME, profile_transform_fn=_angular_tribunal)

    # Heavy Angular Heptagonal Gothic Tribunal Seal Bezel
    bez_base = BEZEL_DIR * (R + 0.003)
    bm_add_lathe(
        bm_band,
        [
            (0.019, 0.0),
            (0.0245, 0.007),
            (0.0248, 0.015),
            (0.0222, 0.020),
            (0.0185, 0.018),
            (0.0160, 0.009),
        ],
        segs=7,
        center=bez_base,
        rot_mat=BEZEL_MAT,
    )
    gb.add_bmesh("TribunalSilverBand", bm_band, "metal", p_silver, smooth=True, edge_split_deg=34.0)

    # 2. Sculpted Engraved Silver Flame-Wings flaring down BOTH shoulders!
    bm_wings = bmesh.new()
    for side_sgn in (-1.0, 1.0):
        # 3 tiered Gothic flame-wing blades sweeping down each shoulder along the hoop!
        for feather in range(3):
            x_off = (feather - 1) * 0.0064
            th_start = BEZEL_THETA + side_sgn * 0.24
            th_end = BEZEL_THETA + side_sgn * (0.76 - feather * 0.09)
            w_pts = []
            w_r = []
            for k in range(7):
                u = k / 6.0
                th = th_start + (th_end - th_start) * u
                tf, _ = _shoulder_flare(th, peak_width=1.75, peak_thick=1.42)
                rr = R + 0.0085 * tf + 0.0032 * (1.0 - u) + 0.0018 * math.sin(u * math.pi)
                xx = x_off * (1.15 - 0.35 * u)
                p = (RING_FRAME @ Vector((rr * math.cos(th), rr * math.sin(th), 0.0))) + Vector((xx, 0.0, 0.0))
                w_pts.append(p)
                w_r.append(0.0036 * (1.0 - 0.58 * u) + 0.0012)
            bm_add_tube(bm_wings, w_pts, w_r, seg_r=5, aspect_y=0.65)
    gb.add_bmesh("TribunalFlameWings", bm_wings, "metal", p_niello, smooth=True, edge_split_deg=40.0)

    # 3. Radiant Crimson Seal Stone + Raised Glowing Gold Seven-Flame Emblem (`_emissive`)
    bm_crim = bmesh.new()
    gem_base = BEZEL_DIR * (R + 0.013)
    bm_add_lathe(
        bm_crim,
        [
            (0.0155, 0.0),
            (0.0198, 0.008),
            (0.0182, 0.0155),
            (0.0148, 0.0190),
        ],
        segs=7,
        center=gem_base,
        rot_mat=BEZEL_MAT,
        cap_bottom=True,
        cap_top=True,
    )
    gb.add_bmesh("CrimsonSealStone", bm_crim, "emissive", p_crimson, smooth=False)

    # Raised luminous gold 7-flame star seal emblem proudly sculpted atop the crimson stone table!
    bm_seal = bmesh.new()
    seal_c = BEZEL_DIR * (R + 0.0325)
    bm_add_lathe(
        bm_seal,
        [(0.0068, -0.0012), (0.0056, 0.0028), (0.0, 0.0055)],
        segs=7,
        center=seal_c,
        rot_mat=BEZEL_MAT,
    )
    for k in range(7):
        ang = (k / 7.0) * math.tau
        d_loc = Vector((math.cos(ang), math.sin(ang), 0.0))
        t_loc = Vector((-math.sin(ang), math.cos(ang), 0.0))
        p0 = seal_c + (BEZEL_MAT @ (d_loc * 0.0038 + Vector((0, 0, -0.0010))))
        p1 = seal_c + (BEZEL_MAT @ (d_loc * 0.0095 + t_loc * 0.0020 + Vector((0, 0, 0.0024))))
        p2 = seal_c + (BEZEL_MAT @ (d_loc * 0.0095 - t_loc * 0.0020 + Vector((0, 0, 0.0024))))
        p3 = seal_c + (BEZEL_MAT @ (d_loc * 0.0144 + Vector((0, 0, 0.0012))))
        v0, v1, v2, v3 = (bm_seal.verts.new(p) for p in (p0, p1, p2, p3))
        v_top = bm_seal.verts.new(seal_c + (BEZEL_MAT @ (d_loc * 0.0085 + Vector((0, 0, 0.0046)))))
        for tri in ((v0, v1, v_top), (v1, v3, v_top), (v3, v2, v_top), (v2, v0, v_top), (v0, v2, v3), (v0, v3, v1)):
            try:
                bm_seal.faces.new(tri)
            except ValueError:
                pass
    gb.add_bmesh("SevenFlameSealGold", bm_seal, "emissive", p_seven_gold, smooth=False)

    # 4. 7-Pointed Crimson-Gold Tribunal Nimbus Halo (`_emissive`)
    bm_halo = bmesh.new()
    bm_add_sparkle_halo(
        bm_halo,
        center=BEZEL_DIR * (R + 0.022),
        rot_mat=BEZEL_MAT,
        collar_r=0.0235,
        outer_r=0.045,
        n_rays=7,
        alt_ratio=0.92,
        ray_width=0.0050,
        thickness=0.0024,
        cup_tilt_z=0.0055,
    )
    gb.add_bmesh("TribunalNimbusHalo", bm_halo, "emissive", p_halo, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_ring_inquisitor_seal.glb"))


# ==============================================================================
# RING 10: REYNAUD'S SMUGGLER SIGNET (gear_ring_smuggler_band.glb)
# ==============================================================================
def build_ring_smuggler_band():
    gb = GearPieceBuilder("gear_ring_smuggler_band", metal_metallic=0.88, metal_roughness=0.24, emissive_strength=2.5)

    p_brass = make_painter(0xD4A238, 0xFCE082, 0x624410, mode="metal_patina", noise_amt=0.12)
    p_brass_reed = make_painter(0xB8882A, 0xECC864, 0x4E340C, mode="metal_patina", noise_amt=0.14)
    p_jade = make_painter(
        0x1EDB6E,
        0xC8FFE2,
        0x086832,
        mode="gem_glow",
        axis_dir=BEZEL_DIR,
        center=BEZEL_DIR * 0.062,
        span=0.028,
    )
    p_halo = make_painter(
        0x48F296,
        0xE4FFF0,
        0x149E52,
        mode="halo_spark",
        center=BEZEL_DIR * 0.063,
        span=0.043,
    )

    R = 0.044
    # 1. Burnished Brass Coin-Edge Signet Band (authentic milled coin-reeding along outer rims!)
    bm_band = bmesh.new()
    coin_prof = [
        (-0.0064, -0.0068),
        (-0.0052, -0.0086),
        (0.0068, -0.0086),   # left coin-edge lip
        (0.0076, -0.0066),
        (0.0064, -0.0046),   # recessed band face
        (0.0064, 0.0046),
        (0.0076, 0.0066),
        (0.0068, 0.0086),    # right coin-edge lip
        (-0.0052, 0.0086),
        (-0.0064, 0.0068),
    ]

    def _coin_edge(theta, r_off, a_off):
        tf, wf = _shoulder_flare(theta, peak_width=1.58, peak_thick=1.30)
        # Crisp coin-edge radial reeding notches along both outer rims!
        reed = 0.0012 * math.cos(theta * 32.0) if (r_off > 0.0065 and abs(a_off) > 0.0055) else 0.0
        return r_off * tf + reed, a_off * wf

    bm_add_swept_ring(bm_band, R, coin_prof, seg_u=64, rot_mat=RING_FRAME, profile_transform_fn=_coin_edge)

    # Stamped brass compass-coin medallions on BOTH shoulders!
    for side_sgn in (-1.0, 1.0):
        th = BEZEL_THETA + side_sgn * 0.56
        rad = (RING_FRAME @ Vector((math.cos(th), math.sin(th), 0.0))).normalized()
        rm = _basis_from_z(rad)
        bm_add_lathe(
            bm_band,
            [(0.0072, 0.0), (0.0064, 0.0024), (0.0, 0.0030)],
            segs=10,
            center=rad * (R + 0.0072),
            rot_mat=rm,
        )
    gb.add_bmesh("BrassCoinBand", bm_band, "metal", p_brass, smooth=True, edge_split_deg=40.0)

    # 2. Reeded Sovereign Coin-Mount Brass Bezel + 4 Folded Tab Prongs
    bm_bez = bmesh.new()
    bez_base = BEZEL_DIR * (R + 0.002)
    bm_add_lathe(
        bm_bez,
        [
            (0.0175, 0.0),
            (0.0235, 0.006),
            (0.0242, 0.013),
            (0.0220, 0.018),
            (0.0185, 0.017),
            (0.0155, 0.008),
        ],
        segs=32,
        center=bez_base,
        rot_mat=BEZEL_MAT,
        radial_mod_fn=lambda a, z: 1.0 + (0.055 * math.cos(a * 16.0) if 0.005 <= z <= 0.015 else 0.0),
    )
    # 4 sturdy smuggler-coin folded brass claw tabs clutching the alpine jade!
    for k in range(4):
        ang = (k / 4.0) * math.tau + math.pi * 0.25
        cr = Vector((math.cos(ang), math.sin(ang), 0.0))
        pts_w = [
            bez_base + (BEZEL_MAT @ (cr * 0.0220 + Vector((0, 0, 0.008)))),
            bez_base + (BEZEL_MAT @ (cr * 0.0218 + Vector((0, 0, 0.019)))),
            bez_base + (BEZEL_MAT @ (cr * 0.0158 + Vector((0, 0, 0.0235)))),
        ]
        bm_add_tube(bm_bez, pts_w, [0.0044, 0.0038, 0.0026], seg_r=5)
    gb.add_bmesh("CoinMountBezel", bm_bez, "metal", p_brass_reed, smooth=True, edge_split_deg=42.0)

    # 3. Glowing Emerald-Green Brilliant-Faceted Alpine Jade Stone (`_emissive`)
    bm_gem = bmesh.new()
    gem_base = BEZEL_DIR * (R + 0.013)
    bm_add_lathe(
        bm_gem,
        [
            (0.0145, 0.0),
            (0.0192, 0.008),
            (0.0178, 0.013),
            (0.0136, 0.0195),
            (0.0088, 0.0235),
        ],
        segs=12,
        center=gem_base,
        rot_mat=BEZEL_MAT,
        cap_bottom=True,
        cap_top=True,
    )
    gb.add_bmesh("AlpineJadeGem", bm_gem, "emissive", p_jade, smooth=False)

    # 4. 8-Point Emerald Compass-Star Sparkle Halo (`_emissive`)
    bm_halo = bmesh.new()
    bm_add_sparkle_halo(
        bm_halo,
        center=BEZEL_DIR * (R + 0.020),
        rot_mat=BEZEL_MAT,
        collar_r=0.0222,
        outer_r=0.0435,
        n_rays=8,
        alt_ratio=0.58,
        ray_width=0.0046,
        thickness=0.0023,
        cup_tilt_z=0.0048,
        angle_offset=0.0,
    )
    gb.add_bmesh("SmugglerCompassHalo", bm_halo, "emissive", p_halo, smooth=False)

    return gb.finalize_and_export(os.path.join(OUT_GEAR_DIR, "gear_ring_smuggler_band.glb"))


# ==============================================================================
# PURE NUMPY CRISP 5x7 BITMAP LABEL RENDERER FOR QA CONTACT SHEET
# ==============================================================================
_FONT_5X7 = {
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "C": ("01110", "10001", "10000", "10000", "10000", "10001", "01110"),
    "D": ("11100", "10010", "10001", "10001", "10001", "10010", "11100"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "G": ("01110", "10001", "10000", "10111", "10001", "10001", "01110"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "I": ("01110", "00100", "00100", "00100", "00100", "00100", "01110"),
    "J": ("00111", "00010", "00010", "00010", "10010", "10010", "01100"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "Q": ("01110", "10001", "10001", "10001", "10101", "10010", "01101"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "U": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "V": ("10001", "10001", "10001", "10001", "01010", "01010", "00100"),
    "W": ("10001", "10001", "10001", "10101", "10101", "11011", "10001"),
    "X": ("10001", "01010", "00100", "00100", "01010", "10001", "10001"),
    "Y": ("10001", "01010", "00100", "00100", "00100", "00100", "00100"),
    "Z": ("11111", "00001", "00010", "00100", "01000", "10000", "11111"),
    "&": ("01100", "10010", "10100", "01000", "10101", "10010", "01101"),
    "-": ("00000", "00000", "00000", "11111", "00000", "00000", "00000"),
    " ": ("00000", "00000", "00000", "00000", "00000", "00000", "00000"),
}


def _stamp_label_on_tile(tile: np.ndarray, text: str, scale: int = 2):
    """Draws a crisp dark translucent caption bar with centered bitmap text at bottom of a 300x300 tile."""
    h, w, _ = tile.shape
    bar_h = 7 * scale + 12
    y_bar = h - bar_h
    tile[y_bar:, :, :] = (tile[y_bar:, :, :].astype(np.float32) * 0.35 + np.array([14, 13, 20], dtype=np.float32) * 0.65).astype(np.uint8)
    tile[y_bar : y_bar + 1, :, :] = (66, 60, 82)

    s = text.upper()
    ch_w = 5 * scale
    gap = scale
    total_w = len(s) * (ch_w + gap) - gap
    x0 = max(4, (w - total_w) // 2)
    y0 = y_bar + 6

    for idx, ch in enumerate(s):
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        gx = x0 + idx * (ch_w + gap)
        for ry, row in enumerate(glyph):
            for rx, bit in enumerate(row):
                if bit == "1":
                    py = y0 + ry * scale
                    px = gx + rx * scale
                    if 0 <= py and py + scale <= h and 0 <= px and px + scale <= w:
                        tile[py : py + scale, px : px + scale] = (238, 228, 206)


# ==============================================================================
# STUDIO SHOWCASE CELL RENDERER (BLENDER 5.2 EEVEE + DISTANCE-SCALED LIGHTS)
# ==============================================================================
def render_item_tile(meshes, tmp_dir: str, idx: int, label: str, yaw_deg: float, elev_deg: float, tile_size: int = 300):
    """Renders the active gear item cleanly centered & framed up close into a 300x300 RGB uint8 array."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = tile_size
    scene.render.resolution_y = tile_size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Punchy"
    except Exception:
        pass
    scene.view_settings.exposure = 0.18
    try:
        scene.eevee.taa_render_samples = 32
    except Exception:
        pass

    # Dual-ray studio World: dark medieval velvet backdrop for camera, rich metallic reflection dome for metals!
    world = bpy.data.worlds.new(f"GearQAWorld_{idx}")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputWorld")
    mix_n = nt.nodes.new("ShaderNodeMixShader")
    lp_n = nt.nodes.new("ShaderNodeLightPath")
    bg_cam = nt.nodes.new("ShaderNodeBackground")
    bg_cam.inputs[0].default_value = (0.048, 0.045, 0.068, 1.0)
    bg_cam.inputs[1].default_value = 1.0

    # Warm-to-cool studio reflection gradient so polished silver/gold/brass gleams luxuriously!
    bg_refl = nt.nodes.new("ShaderNodeBackground")
    tc_n = nt.nodes.new("ShaderNodeTexCoord")
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp_n = nt.nodes.new("ShaderNodeValToRGB")
    ramp_n.color_ramp.elements[0].position = 0.0
    ramp_n.color_ramp.elements[0].color = (0.12, 0.14, 0.22, 1.0)
    ramp_n.color_ramp.elements[1].position = 0.65
    ramp_n.color_ramp.elements[1].color = (0.95, 0.88, 0.76, 1.0)
    e_mid = ramp_n.color_ramp.elements.new(0.35)
    e_mid.color = (0.34, 0.40, 0.56, 1.0)
    nt.links.new(tc_n.outputs["Generated"], sep_n.inputs["Vector"])
    nt.links.new(sep_n.outputs["Z"], ramp_n.inputs["Fac"])
    nt.links.new(ramp_n.outputs["Color"], bg_refl.inputs[0])
    bg_refl.inputs[1].default_value = 1.55

    nt.links.new(lp_n.outputs["Is Camera Ray"], mix_n.inputs["Fac"])
    nt.links.new(bg_refl.outputs["Background"], mix_n.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix_n.inputs[2])
    nt.links.new(mix_n.outputs["Shader"], out_n.inputs["Surface"])

    # Compute tight world-space bounding box of all exported gear meshes
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for v in o.data.vertices:
            wc = o.matrix_world @ v.co
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)

    center = (mins + maxs) * 0.5
    # Slight upward center bias to leave breathing room for the bottom label strip!
    view_center = center - Vector((0.0, 0.0, (maxs.z - mins.z) * 0.04))

    yaw = math.radians(yaw_deg)
    elev = math.radians(elev_deg)
    # Camera sits in front (-Y), rotated by yaw around Z and elevated by elev above XY plane
    view_dir = Vector((
        math.sin(yaw) * math.cos(elev),
        -math.cos(yaw) * math.cos(elev),
        math.sin(elev),
    )).normalized()

    cam_up_ref = Vector((0.0, 0.0, 1.0))
    cam_right = cam_up_ref.cross(view_dir).normalized()
    cam_up = view_dir.cross(cam_right).normalized()

    # Exact projected extent of all 8 bbox corners onto camera Right/Up/Depth axes
    corners = [
        Vector((x, y, z)) - view_center
        for x in (mins.x, maxs.x)
        for y in (mins.y, maxs.y)
        for z in (mins.z, maxs.z)
    ]
    half_w = max(abs(c.dot(cam_right)) for c in corners)
    half_h = max(abs(c.dot(cam_up)) for c in corners)
    half_d = max(abs(c.dot(view_dir)) for c in corners)

    lens = 55.0
    tan_half_fov = 18.0 / lens  # sensor_width=36mm, square 1:1 aspect
    dist = max(half_w, half_h) / tan_half_fov * 1.24 + half_d * 0.85
    dist = max(dist, 0.14)

    cam_d = bpy.data.cameras.new(f"QACam_{idx}")
    cam_d.lens = lens
    cam_d.clip_start = 0.005
    cam_d.clip_end = 50.0
    cam_o = bpy.data.objects.new(f"QACam_{idx}", cam_d)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o

    cam_pos = view_center + view_dir * dist
    cam_o.location = cam_pos
    cam_o.rotation_euler = (view_center - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()

    # Distance-normalized 3-point jeweler's studio lighting (identical exposure from 0.10m rings to 0.30m relics!)
    light_specs = [
        ("Key", 9.5, (1.0, 0.94, 0.84), Vector((0.95, -1.25, 1.15))),
        ("Fill", 4.5, (0.76, 0.88, 1.0), Vector((-1.25, -0.85, 0.55))),
        ("Rim", 8.5, (1.0, 0.82, 0.56), Vector((-0.35, 1.35, 1.10))),
    ]
    for lname, irr, col, rel_off in light_specs:
        l_pos = view_center + rel_off * dist
        l_dist = (l_pos - view_center).length
        ld = bpy.data.lights.new(f"{lname}_{idx}", type="AREA")
        ld.energy = irr * (l_dist ** 2)
        ld.color = col
        ld.size = 1.15 * dist
        lo = bpy.data.objects.new(f"{lname}_{idx}", ld)
        scene.collection.objects.link(lo)
        lo.location = l_pos
        lo.rotation_euler = (view_center - l_pos).normalized().to_track_quat("-Z", "Y").to_euler()

    fp = os.path.join(tmp_dir, f"gear_{idx:02d}.png")
    scene.render.filepath = fp
    bpy.ops.render.render(write_still=True)

    img = bpy.data.images.load(fp, check_existing=False)
    px = np.empty(tile_size * tile_size * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    rgb = np.flipud((np.clip(px.reshape((tile_size, tile_size, 4))[:, :, :3], 0.0, 1.0) * 255.0).astype(np.uint8))
    _stamp_label_on_tile(rgb, label, scale=2)
    return rgb


# ==============================================================================
# MAIN PIPELINE: SCULPT + EXPORT ALL 10 GLBS + RENDER 5x2 QA CONTACT SHEET
# ==============================================================================
ITEMS = [
    # Top row: 5 Relics
    ("SHEPHERD CHARM", build_rel_shepherd_charm, -20.0, 10.0),
    ("DROWNED LOCKET", build_rel_locket_drowned, -22.0, 10.0),
    ("ABBEY ROSARY", build_rel_abbey_rosary, -20.0, 10.0),
    ("CORVIN ASTROLABE", build_rel_corvin_astrolabe, -28.0, 16.0),
    ("EMBER CROWN", build_rel_hearth_crown, -22.0, 24.0),
    # Bottom row: 5 Rings
    ("SOOT & SPARKS", build_ring_soot_sparks, -34.0, 26.0),
    ("KARST SIGNET", build_ring_karst_signet, -34.0, 26.0),
    ("WARM ASH", build_ring_warm_ash, -34.0, 26.0),
    ("INQUISITOR SEAL", build_ring_inquisitor_seal, -34.0, 26.0),
    ("SMUGGLER SIGNET", build_ring_smuggler_band, -34.0, 26.0),
]


def main():
    os.makedirs(OUT_GEAR_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(QA_OUT_PNG), exist_ok=True)

    tmp_dir = tempfile.mkdtemp(prefix="mont_gear_rel_ring_qa_")
    tile_size = 300
    cols, rows = 5, 2
    pad = 6
    canvas_w = cols * (tile_size + pad) + pad
    canvas_h = rows * (tile_size + pad) + pad
    canvas = np.full((canvas_h, canvas_w, 3), (20, 18, 28), dtype=np.uint8)

    for idx, (label, builder_fn, yaw_deg, elev_deg) in enumerate(ITEMS):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        meshes = builder_fn()
        tile = render_item_tile(meshes, tmp_dir, idx, label, yaw_deg, elev_deg, tile_size=tile_size)

        c = idx % cols
        r = idx // cols
        x0 = pad + c * (tile_size + pad)
        y0 = pad + r * (tile_size + pad)
        canvas[y0 : y0 + tile_size, x0 : x0 + tile_size] = tile

    _write_png_u8(QA_OUT_PNG, canvas)
    print(f"RENDERED_GEAR_QA_SHEET: {QA_OUT_PNG} ({canvas_w}x{canvas_h}, 5x2 grid @ {tile_size}x{tile_size}/cell)")


if __name__ == "__main__":
    main()
