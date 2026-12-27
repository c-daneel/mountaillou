"""
MONTAILLOU: THE SEVEN HEARTHS — Procedural 3D Modular Armor Overlay Sculptor
(Blender 5.2.1 Python -> Draco-compressed glTF 2.0 .glb + 3x3 Studio QA Sheet)

Sculpts and exports all 23 modular armor overlay GLB files covering ALL 9 armors into:
  D:\\Montaillou\\models\\gear\\

And renders a 3x3 studio QA showcase contact sheet showing all 9 complete armor kits
assembled in their canonical hero socket positions into:
  C:\\Users\\sicky\\.gemini\\antigravity\\brain\\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\\scratch\\gear_qa\\qa_armors.png

Canonical Blender Socket Coordinate Spaces (export_yup=True, export_apply=True):
  Blender +Z = Three.js +Y (UP)
  Blender -Y = Three.js +Z (FORWARD)
  Blender +X = Three.js +X (CHARACTER LEFT)
  - _chest : Socket_Chest      (x in [-0.24,+0.24], y in [-0.19,+0.17], z in [-0.18,+0.16], roomy inner cavity |x|<0.13,|y|<0.09)
  - _shL   : Socket_Pauldron_L (curves outward +X, radius ~0.14-0.17m)
  - _shR   : Socket_Pauldron_R (curves outward -X, radius ~0.14-0.17m)
  - _cape  : Socket_Cloak      (y in [+0.02,+0.34], z in [-0.92,+0.04], width +-0.20..0.38m, ZERO front protrusion)
  - _head  : Socket_Head       (open coronet ring, inner radius ~0.125m, z in [-0.01,+0.13])

Usage:
  blender -b -P D:\\Montaillou\\scripts\\build_gear_armors.py
  blender -b -P D:\\Montaillou\\scripts\\build_gear_armors.py -- arm_sentinel_plate
"""

import math
import os
import sys
import tempfile

import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, r"D:\Montaillou\scripts")
from char_rig_core import _write_png_u8

OUT_DIR = r"D:\Montaillou\models\gear"
QA_PNG = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\scratch\gear_qa\qa_armors.png"

# Canonical relative hero socket positions used for the 3x3 QA showcase assembly
SOCKET_POS = {
    "chest": Vector((0.00, 0.00, 1.15)),
    "shL":   Vector((0.22, 0.00, 1.20)),
    "shR":   Vector((-0.22, 0.00, 1.20)),
    "cape":  Vector((0.00, 0.12, 1.24)),
    "head":  Vector((0.00, 0.00, 1.50)),
}


# =============================================================================
# Color, Painterly Shading & Deterministic Noise Utilities
# =============================================================================

def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def srgb_to_lin_scalar(c: float) -> float:
    c = clamp01(c)
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def srgb_to_lin(rgb):
    return (
        srgb_to_lin_scalar(rgb[0]),
        srgb_to_lin_scalar(rgb[1]),
        srgb_to_lin_scalar(rgb[2]),
    )


def lerp_rgb(a, b, t: float):
    t = clamp01(t)
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def hash_f(i: int, salt: int = 0) -> float:
    """Deterministic pseudo-random float in [0, 1)."""
    n = (i * 374761393 + salt * 668265263) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFFFF) / float(0x1000000)


def painter_shade(
    base_rgb,
    pos: Vector,
    norm: Vector,
    dark_rgb=None,
    hi_rgb=None,
    grain: float = 0.04,
    grad_z: float = 0.05,
    extra: float = 0.0,
    seed: int = 0,
):
    """Hand-painted medieval PBR vertex color shader (returns sRGB tuple)."""
    if dark_rgb is None:
        dark_rgb = (base_rgb[0] * 0.56, base_rgb[1] * 0.54, base_rgb[2] * 0.58)
    if hi_rgb is None:
        hi_rgb = (
            min(1.0, base_rgb[0] * 1.24 + 0.04),
            min(1.0, base_rgb[1] * 1.22 + 0.04),
            min(1.0, base_rgb[2] * 1.20 + 0.03),
        )
    h = (
        math.sin(pos.x * 58.3 + pos.y * 83.7 + pos.z * 71.9 + seed * 11.3)
        * math.cos(pos.x * 34.1 - pos.y * 49.7 + pos.z * 107.3 + seed * 5.7)
    )
    up = max(-1.0, min(1.0, norm.z))
    front_catch = max(0.0, -norm.y) * 0.08
    t = clamp01(0.50 + 0.34 * up + front_catch + grain * h + grad_z * max(-1.0, min(1.0, pos.z * 2.2)) + extra)
    if t < 0.5:
        return lerp_rgb(dark_rgb, base_rgb, t * 2.0)
    return lerp_rgb(base_rgb, hi_rgb, (t - 0.5) * 2.0)


# Curated Occitan Medieval Palette (sRGB)
PAL = {
    # Valfoix Brigandine
    "valfoix_crimson":  ((0.52, 0.08, 0.13), (0.24, 0.03, 0.06), (0.76, 0.17, 0.22)),
    "valfoix_lining":   ((0.26, 0.07, 0.09), (0.14, 0.03, 0.04), (0.40, 0.12, 0.15)),
    "brass":            ((0.85, 0.67, 0.26), (0.50, 0.35, 0.09), (1.00, 0.88, 0.54)),
    "dark_steel":       ((0.36, 0.39, 0.45), (0.18, 0.20, 0.25), (0.64, 0.68, 0.75)),
    "espresso_leather": ((0.27, 0.16, 0.10), (0.14, 0.08, 0.04), (0.45, 0.29, 0.18)),

    # Silver-Thread Arcane Mantle
    "royal_indigo":     ((0.16, 0.22, 0.52), (0.07, 0.09, 0.25), (0.31, 0.40, 0.76)),
    "indigo_lining":    ((0.12, 0.13, 0.32), (0.06, 0.06, 0.18), (0.24, 0.26, 0.50)),
    "occitan_silver":   ((0.82, 0.86, 0.92), (0.48, 0.53, 0.62), (0.98, 0.99, 1.00)),
    "arcane_blue_em":   ((0.56, 0.86, 1.00), (0.36, 0.70, 0.96), (0.88, 0.97, 1.00)),

    # Wolf-Alpha Pelt Cloak
    "wolf_dark":        ((0.20, 0.21, 0.24), (0.10, 0.11, 0.13), (0.36, 0.38, 0.42)),
    "wolf_mid":         ((0.38, 0.38, 0.40), (0.22, 0.22, 0.24), (0.58, 0.59, 0.62)),
    "wolf_silver_tip":  ((0.72, 0.75, 0.80), (0.48, 0.51, 0.56), (0.89, 0.91, 0.95)),
    "wolf_hide_back":   ((0.35, 0.25, 0.18), (0.20, 0.14, 0.09), (0.50, 0.38, 0.28)),
    "wrought_iron":     ((0.30, 0.31, 0.35), (0.15, 0.16, 0.19), (0.54, 0.56, 0.62)),
    "wolf_fang":        ((0.84, 0.80, 0.70), (0.58, 0.51, 0.39), (0.96, 0.94, 0.87)),

    # Château Castellan Plate (Flagship Relic)
    "mirror_steel":     ((0.66, 0.71, 0.78), (0.35, 0.40, 0.48), (0.92, 0.96, 1.00)),
    "occitan_gold":     ((0.89, 0.69, 0.24), (0.55, 0.37, 0.08), (1.00, 0.90, 0.56)),
    "castellan_red":    ((0.58, 0.09, 0.14), (0.27, 0.03, 0.06), (0.82, 0.19, 0.23)),
    "castellan_lining": ((0.36, 0.08, 0.10), (0.18, 0.04, 0.05), (0.54, 0.16, 0.18)),
    "hearth_amber_em":  ((1.00, 0.66, 0.16), (0.94, 0.44, 0.08), (1.00, 0.90, 0.48)),

    # Fluted Half-Plate
    "weathered_steel":  ((0.47, 0.51, 0.56), (0.24, 0.27, 0.32), (0.74, 0.78, 0.84)),
    "mail_iron":        ((0.33, 0.35, 0.39), (0.17, 0.18, 0.21), (0.55, 0.58, 0.64)),

    # Indigo Scholar Mantle
    "navy_wool":        ((0.14, 0.20, 0.39), (0.07, 0.10, 0.21), (0.27, 0.35, 0.58)),
    "navy_lining":      ((0.18, 0.23, 0.34), (0.09, 0.12, 0.20), (0.30, 0.36, 0.48)),
    "copper_gold":      ((0.80, 0.49, 0.24), (0.46, 0.24, 0.09), (0.97, 0.72, 0.44)),

    # Wolf-Pelt Jerkin
    "chestnut_leather": ((0.43, 0.25, 0.14), (0.22, 0.12, 0.06), (0.62, 0.40, 0.24)),
    "forest_green":     ((0.17, 0.32, 0.20), (0.08, 0.17, 0.10), (0.30, 0.50, 0.33)),
    "forest_lining":    ((0.24, 0.23, 0.16), (0.13, 0.12, 0.08), (0.38, 0.36, 0.26)),
    "aged_bronze":      ((0.66, 0.49, 0.25), (0.38, 0.25, 0.10), (0.86, 0.69, 0.42)),

    # Blessed Abbey Cassock
    "abbey_charcoal":   ((0.22, 0.23, 0.27), (0.11, 0.12, 0.15), (0.37, 0.39, 0.44)),
    "abbey_scapular":   ((0.17, 0.18, 0.22), (0.09, 0.09, 0.12), (0.31, 0.33, 0.39)),
    "abbey_linen":      ((0.84, 0.80, 0.72), (0.60, 0.56, 0.48), (0.96, 0.93, 0.87)),
    "abbey_gold":       ((0.85, 0.67, 0.28), (0.52, 0.37, 0.11), (0.98, 0.85, 0.52)),

    # Ash-Step Leathers
    "soot_leather":     ((0.20, 0.21, 0.25), (0.11, 0.11, 0.14), (0.36, 0.38, 0.44)),
    "ash_cowl":         ((0.25, 0.26, 0.30), (0.13, 0.14, 0.17), (0.42, 0.44, 0.50)),
    "blackened_steel":  ((0.40, 0.43, 0.49), (0.20, 0.22, 0.27), (0.68, 0.73, 0.80)),
}


def pal_fn(key: str, grain: float = 0.04, grad_z: float = 0.05, seed: int = 0):
    base, dark, hi = PAL[key]
    return lambda pos, norm, extra=0.0: painter_shade(
        base, pos, norm, dark, hi, grain=grain, grad_z=grad_z, extra=extra, seed=seed
    )


# =============================================================================
# PieceBuilder — Clean 3-Bucket Vertex-Colored Mesh Accumulator & GLB Exporter
# =============================================================================

class BucketData:
    def __init__(self):
        self.verts = []        # list of (x, y, z)
        self.faces = []        # list of tuples of vertex indices
        self.smooth = []       # list of bool per face
        self.loop_rgba = []    # flat list of linear float RGBA (4 per loop)


class PieceBuilder:
    """Accumulates watertight sub-solids into matte / metal / emissive buckets."""

    def __init__(self, name: str):
        self.name = name
        self.buckets = {
            "matte": BucketData(),
            "metal": BucketData(),
            "emissive": BucketData(),
        }

    def commit_bmesh(
        self,
        bucket_name: str,
        sub_bm: bmesh.types.BMesh,
        color_fn,
        smooth: bool = True,
        face_roles: dict = None,
        vert_meta: dict = None,
        recalc_normals: bool = True,
    ):
        """
        Finalize a closed sub-solid BMesh into the target bucket with outward normals
        and per-loop linear RGBA vertex colors baked directly from final normals.
        """
        if len(sub_bm.faces) == 0:
            sub_bm.free()
            return

        if recalc_normals:
            bmesh.ops.recalc_face_normals(sub_bm, faces=list(sub_bm.faces))
        sub_bm.normal_update()
        sub_bm.verts.ensure_lookup_table()
        sub_bm.verts.index_update()

        bd = self.buckets[bucket_name]
        v_off = len(bd.verts)
        for v in sub_bm.verts:
            bd.verts.append((v.co.x, v.co.y, v.co.z))

        for f in sub_bm.faces:
            f_verts = list(f.verts)
            idxs = tuple(v_off + v.index for v in f_verts)
            if len(idxs) < 3 or len(set(idxs)) < 3:
                continue
            role = face_roles.get(f, "outer") if face_roles else "outer"
            bd.faces.append(idxs)
            bd.smooth.append(bool(smooth))
            fn = f.normal.copy()
            for v in f_verts:
                meta = vert_meta.get(v, None) if vert_meta else None
                n_use = v.normal if smooth else fn
                if n_use.length_squared < 1e-8:
                    n_use = Vector((0.0, -1.0, 0.0))
                srgb = color_fn(v.co, n_use, role, meta)
                lr, lg, lb = srgb_to_lin(srgb)
                bd.loop_rgba.extend((lr, lg, lb, 1.0))

        sub_bm.free()

    @staticmethod
    def _make_vcol_material(mat_name: str, bkey: str):
        mat = bpy.data.materials.new(mat_name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        if bkey == "emissive":
            bsdf.inputs["Metallic"].default_value = 0.0
            bsdf.inputs["Roughness"].default_value = 0.28
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 2.2
        elif bkey == "metal":
            bsdf.inputs["Metallic"].default_value = 0.84
            bsdf.inputs["Roughness"].default_value = 0.25
        else:
            bsdf.inputs["Metallic"].default_value = 0.04
            bsdf.inputs["Roughness"].default_value = 0.68
        return mat

    def create_objects(self):
        """Instantiate 1-3 merged Blender Mesh objects in the active scene collection."""
        objs = []
        total_tris = 0
        for bkey in ("matte", "metal", "emissive"):
            bd = self.buckets[bkey]
            if not bd.faces:
                continue
            obj_name = f"{self.name}_{bkey}"
            mesh = bpy.data.meshes.new(obj_name)
            mesh.from_pydata(bd.verts, [], bd.faces)
            mesh.update()

            n_polys = len(mesh.polygons)
            if n_polys == len(bd.smooth):
                mesh.polygons.foreach_set("use_smooth", bd.smooth)

            ca = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
            n_loops = len(mesh.loops)
            assert n_loops * 4 == len(bd.loop_rgba), (
                f"{obj_name}: loop count mismatch ({n_loops} vs {len(bd.loop_rgba) // 4})"
            )
            ca.data.foreach_set("color", np.array(bd.loop_rgba, dtype=np.float32))
            mesh.color_attributes.active_color = ca
            mesh.color_attributes.render_color_index = 0

            mat = self._make_vcol_material(f"{obj_name}_Mat", bkey)
            mesh.materials.append(mat)

            obj = bpy.data.objects.new(obj_name, mesh)
            bpy.context.scene.collection.objects.link(obj)
            objs.append(obj)
            total_tris += sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)

        return objs, total_tris


def export_piece_glb(piece: PieceBuilder, out_path: str):
    """Build piece objects, export them cleanly as Draco-compressed GLB, and return objects."""
    objs, total_tris = piece.create_objects()
    if not objs:
        raise RuntimeError(f"Piece {piece.name} produced zero geometry!")

    # Measure bounds for QA diagnostics
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for v in o.data.vertices:
            mins.x = min(mins.x, v.co.x); mins.y = min(mins.y, v.co.y); mins.z = min(mins.z, v.co.z)
            maxs.x = max(maxs.x, v.co.x); maxs.y = max(maxs.y, v.co.y); maxs.z = max(maxs.z, v.co.z)

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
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
    sz = os.path.getsize(out_path)
    print(
        f"  EXPORT {os.path.basename(out_path):42s} | {total_tris:5d} tris | "
        f"{sz/1024:5.1f} KB | "
        f"X[{mins.x:+.3f},{maxs.x:+.3f}] Y[{mins.y:+.3f},{maxs.y:+.3f}] Z[{mins.z:+.3f},{maxs.z:+.3f}]"
    )
    return objs, total_tris


# =============================================================================
# Core Watertight Procedural Geometry Primitives
# =============================================================================

def _ortho_frame(normal: Vector, hint: Vector = None):
    n = normal.normalized()
    if hint is None or abs(n.dot(hint.normalized())) > 0.92:
        ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    else:
        ref = hint.normalized()
    u = ref.cross(n).normalized()
    v = n.cross(u).normalized()
    return u, v, n


def add_thick_grid_shell(
    pb: PieceBuilder,
    bucket: str,
    surf_fn,
    nu: int,
    nv: int,
    thick_fn,
    outer_col_fn,
    inner_col_fn=None,
    edge_col_fn=None,
    u_closed: bool = False,
    out_sign: float = 1.0,
    smooth: bool = True,
):
    """
    Create a watertight double-sided curved shell from an analytical inner surface surf_fn(u, v).
    Inner vertices sit at surf_fn(u, v); outer vertices offset outward along analytical surface normal
    by thick_fn(u, v) >= 0.002. Perimeter rims are closed cleanly into a solid manifold.
    """
    if inner_col_fn is None:
        inner_col_fn = outer_col_fn
    if edge_col_fn is None:
        edge_col_fn = outer_col_fn

    n_u_pts = nu if u_closed else (nu + 1)
    n_v_pts = nv + 1

    pts = [[None] * n_v_pts for _ in range(n_u_pts)]
    uvs = [[None] * n_v_pts for _ in range(n_u_pts)]
    for i in range(n_u_pts):
        u = i / float(nu)
        for j in range(n_v_pts):
            v = j / float(nv)
            pts[i][j] = Vector(surf_fn(u, v))
            uvs[i][j] = (u, v)

    # Compute consistent outward normals from central finite differences
    norms = [[Vector((0.0, -1.0, 0.0))] * n_v_pts for _ in range(n_u_pts)]
    for i in range(n_u_pts):
        im = (i - 1) % n_u_pts if u_closed else max(0, i - 1)
        ip = (i + 1) % n_u_pts if u_closed else min(n_u_pts - 1, i + 1)
        for j in range(n_v_pts):
            jm = max(0, j - 1)
            jp = min(n_v_pts - 1, j + 1)
            du = pts[ip][j] - pts[im][j]
            dv = pts[i][jp] - pts[i][jm]
            n = du.cross(dv) * out_sign
            if n.length_squared < 1e-10:
                p = pts[i][j]
                n = Vector((p.x, p.y, 0.0))
                if n.length_squared < 1e-10:
                    n = Vector((0.0, -1.0, 0.0))
            norms[i][j] = n.normalized()

    bm = bmesh.new()
    v_in = [[None] * n_v_pts for _ in range(n_u_pts)]
    v_out = [[None] * n_v_pts for _ in range(n_u_pts)]
    vert_meta = {}

    for i in range(n_u_pts):
        for j in range(n_v_pts):
            u, v = uvs[i][j]
            t = thick_fn(u, v) if callable(thick_fn) else float(thick_fn)
            p_in = pts[i][j]
            p_out = p_in + norms[i][j] * t
            vi = bm.verts.new(p_in)
            vo = bm.verts.new(p_out)
            v_in[i][j] = vi
            v_out[i][j] = vo
            vert_meta[vi] = (u, v)
            vert_meta[vo] = (u, v)

    face_roles = {}

    def _mk_face(vs, role):
        try:
            f = bm.faces.new(vs)
            face_roles[f] = role
        except ValueError:
            pass

    for i in range(nu):
        inext = (i + 1) % n_u_pts if u_closed else (i + 1)
        for j in range(nv):
            # Outer quad
            _mk_face((v_out[i][j], v_out[inext][j], v_out[inext][j + 1], v_out[i][j + 1]), "outer")
            # Inner quad (opposite winding)
            _mk_face((v_in[i][j], v_in[i][j + 1], v_in[inext][j + 1], v_in[inext][j]), "inner")

    # Bottom (j=0) and Top (j=nv) edge caps
    for i in range(nu):
        inext = (i + 1) % n_u_pts if u_closed else (i + 1)
        _mk_face((v_in[i][0], v_in[inext][0], v_out[inext][0], v_out[i][0]), "edge")
        _mk_face((v_out[i][nv], v_out[inext][nv], v_in[inext][nv], v_in[i][nv]), "edge")

    # Left (i=0) and Right (i=nu) side edge caps if not closed in u
    if not u_closed:
        for j in range(nv):
            _mk_face((v_in[0][j], v_out[0][j], v_out[0][j + 1], v_in[0][j + 1]), "edge")
            _mk_face((v_out[nu][j], v_in[nu][j], v_in[nu][j + 1], v_out[nu][j + 1]), "edge")

    def _col(pos, norm, role, meta):
        u, v = meta if meta is not None else (0.5, 0.5)
        if role == "outer":
            return outer_col_fn(u, v, pos, norm)
        elif role == "inner":
            return inner_col_fn(u, v, pos, norm)
        return edge_col_fn(u, v, pos, norm)

    pb.commit_bmesh(bucket, bm, _col, smooth=smooth, face_roles=face_roles, vert_meta=vert_meta)


def add_tube_along_curve(
    pb: PieceBuilder,
    bucket: str,
    points: list,
    radii,
    color_fn,
    n_sides: int = 8,
    closed: bool = False,
    profile: str = "circle",
    up_hint: Vector = None,
    smooth: bool = True,
):
    """
    Sweep a watertight tubular solid along a 3D polyline using a twist-free Bishop frame.
    radii: float, (rx, ry) tuple, or callable(t) -> float or (rx, ry).
    profile: 'circle', 'strap' (beveled flat rectangle), 'diamond' (crisp 4-point ridge).
    """
    clean_pts = []
    for p in points:
        vp = Vector(p)
        if not clean_pts or (vp - clean_pts[-1]).length > 1e-5:
            clean_pts.append(vp)
    if closed and len(clean_pts) > 2 and (clean_pts[-1] - clean_pts[0]).length < 1e-5:
        clean_pts.pop()
    n = len(clean_pts)
    if n < 2:
        return

    # Unit tangents
    tangents = []
    for i in range(n):
        if closed:
            t = clean_pts[(i + 1) % n] - clean_pts[(i - 1) % n]
        elif i == 0:
            t = clean_pts[1] - clean_pts[0]
        elif i == n - 1:
            t = clean_pts[-1] - clean_pts[-2]
        else:
            t = clean_pts[i + 1] - clean_pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-8 else Vector((0.0, 0.0, 1.0)))

    # Parallel-transport Bishop frames
    t0 = tangents[0]
    hint = up_hint.normalized() if up_hint is not None else Vector((0.0, 0.0, 1.0))
    if abs(t0.dot(hint)) > 0.92:
        hint = Vector((1.0, 0.0, 0.0)) if abs(t0.x) < 0.9 else Vector((0.0, 1.0, 0.0))
    u0 = (hint - t0 * hint.dot(t0)).normalized()
    us = [u0]
    for i in range(1, n):
        q = tangents[i - 1].rotation_difference(tangents[i])
        ui = q @ us[-1]
        ui = (ui - tangents[i] * ui.dot(tangents[i])).normalized()
        us.append(ui)

    # Distribute closure twist cleanly on closed loops
    if closed and n >= 3:
        q_end = tangents[-1].rotation_difference(tangents[0])
        u_end = q_end @ us[-1]
        u_end = (u_end - tangents[0] * u_end.dot(tangents[0])).normalized()
        v0 = tangents[0].cross(us[0]).normalized()
        twist = math.atan2(u_end.dot(v0), max(-1.0, min(1.0, u_end.dot(us[0]))))
        for i in range(n):
            ang = -twist * (i / float(n))
            ca, sa = math.cos(ang), math.sin(ang)
            vi = tangents[i].cross(us[i]).normalized()
            us[i] = (us[i] * ca + vi * sa).normalized()

    # Cross-section unit 2D coordinates (cx, cy)
    if profile == "strap":
        sec = [
            (1.0, 0.72), (0.72, 1.0), (-0.72, 1.0), (-1.0, 0.72),
            (-1.0, -0.72), (-0.72, -1.0), (0.72, -1.0), (1.0, -0.72),
        ]
    elif profile == "diamond":
        sec = [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)]
    else:
        sec = [
            (math.cos(2.0 * math.pi * k / n_sides), math.sin(2.0 * math.pi * k / n_sides))
            for k in range(n_sides)
        ]
    ns = len(sec)

    bm = bmesh.new()
    rings = []
    vert_meta = {}
    for i in range(n):
        t_param = i / float(n if closed else max(1, n - 1))
        r_val = radii(t_param) if callable(radii) else radii
        if isinstance(r_val, (tuple, list)):
            rx, ry = float(r_val[0]), float(r_val[1])
        else:
            rx = ry = float(r_val)
        ui = us[i]
        vi = tangents[i].cross(ui).normalized()
        ring = []
        for k, (cx, cy) in enumerate(sec):
            pos = clean_pts[i] + ui * (cx * rx) + vi * (cy * ry)
            v = bm.verts.new(pos)
            vert_meta[v] = (t_param, k / float(ns))
            ring.append(v)
        rings.append(ring)

    seg_count = n if closed else (n - 1)
    for i in range(seg_count):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for k in range(ns):
            kn = (k + 1) % ns
            try:
                bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            except ValueError:
                pass

    if not closed:
        # Clean fanned center endcaps
        c0 = bm.verts.new(clean_pts[0] - tangents[0] * 0.0008)
        vert_meta[c0] = (0.0, 0.5)
        c1 = bm.verts.new(clean_pts[-1] + tangents[-1] * 0.0008)
        vert_meta[c1] = (1.0, 0.5)
        for k in range(ns):
            kn = (k + 1) % ns
            try:
                bm.faces.new((c0, rings[0][kn], rings[0][k]))
                bm.faces.new((c1, rings[-1][k], rings[-1][kn]))
            except ValueError:
                pass

    def _col(pos, norm, role, meta):
        return color_fn(pos, norm)

    pb.commit_bmesh(bucket, bm, _col, smooth=smooth, vert_meta=vert_meta)


def add_rivet_stud(
    pb: PieceBuilder,
    bucket: str,
    pos: Vector,
    normal: Vector,
    radius: float = 0.0065,
    height: float = 0.0052,
    color_fn=None,
    shape: str = "dome",
    segs: int = 8,
):
    """Sculpted medieval brass/steel/gold rivet stud embedded cleanly into parent armor."""
    u, v, n = _ortho_frame(normal)
    bm = bmesh.new()
    base_z = -0.0020  # embed cleanly so it never floats

    if shape == "pyramid":
        segs = 4
        r_ring = [bm.verts.new(pos + n * base_z + (u * math.cos(a) + v * math.sin(a)) * radius)
                  for a in (math.pi * 0.25 + k * math.pi * 0.5 for k in range(4))]
        m_ring = [bm.verts.new(pos + n * (height * 0.25) + (u * math.cos(a) + v * math.sin(a)) * (radius * 0.96))
                  for a in (math.pi * 0.25 + k * math.pi * 0.5 for k in range(4))]
        tip = bm.verts.new(pos + n * height)
        bot = bm.verts.new(pos + n * base_z)
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((r_ring[k], r_ring[kn], m_ring[kn], m_ring[k]))
            bm.faces.new((m_ring[k], m_ring[kn], tip))
            bm.faces.new((bot, r_ring[kn], r_ring[k]))
        smooth = False
    else:
        # Rounded dome rivet with subtle flanged washer collar
        levels = [
            (base_z, radius * 1.05),
            (height * 0.14, radius * 1.02),
            (height * 0.56, radius * 0.80),
            (height * 0.88, radius * 0.42),
        ]
        rings = []
        for hz, rr in levels:
            ring = []
            for k in range(segs):
                a = 2.0 * math.pi * k / segs
                flute = 1.0 + (0.10 * math.cos(segs * a * 0.5) if shape == "rose" else 0.0)
                ring.append(bm.verts.new(pos + n * hz + (u * math.cos(a) + v * math.sin(a)) * (rr * flute)))
            rings.append(ring)
        tip = bm.verts.new(pos + n * height)
        bot = bm.verts.new(pos + n * base_z)
        for r_i in range(len(rings) - 1):
            for k in range(segs):
                kn = (k + 1) % segs
                bm.faces.new((rings[r_i][k], rings[r_i][kn], rings[r_i + 1][kn], rings[r_i + 1][k]))
        for k in range(segs):
            kn = (k + 1) % segs
            bm.faces.new((rings[-1][k], rings[-1][kn], tip))
            bm.faces.new((bot, rings[0][kn], rings[0][k]))
        smooth = True

    pb.commit_bmesh(bucket, bm, lambda p, nm, r, m: color_fn(p, nm), smooth=smooth)


def add_box_oriented(
    pb: PieceBuilder,
    bucket: str,
    center: Vector,
    ax_u: Vector,
    ax_v: Vector,
    ax_n: Vector,
    hx: float,
    hy: float,
    hz: float,
    color_fn,
    bevel_frac: float = 0.15,
    smooth: bool = False,
):
    """Crisp beveled medieval plate/bar/clasp oriented in a local orthonormal frame."""
    u = ax_u.normalized()
    v = ax_v.normalized()
    n = ax_n.normalized()
    bm = bmesh.new()
    s = 1.0 - bevel_frac
    # Lower face, mid outer ring, upper beveled cap
    z_levels = [
        (-hz, s),
        (-hz * 0.72, 1.0),
        (hz * 0.72, 1.0),
        (hz, s),
    ]
    corners = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    rings = []
    for zl, sc in z_levels:
        ring = [bm.verts.new(center + u * (cx * hx * sc) + v * (cy * hy * sc) + n * zl)
                for cx, cy in corners]
        rings.append(ring)
    for r_i in range(len(rings) - 1):
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((rings[r_i][k], rings[r_i][kn], rings[r_i + 1][kn], rings[r_i + 1][k]))
    bm.faces.new(rings[-1])
    bm.faces.new(list(reversed(rings[0])))
    pb.commit_bmesh(bucket, bm, lambda p, nm, r, m: color_fn(p, nm), smooth=smooth)


def add_buckle(
    pb: PieceBuilder,
    bucket: str,
    pos: Vector,
    normal: Vector,
    strap_dir: Vector,
    width: float = 0.036,
    height: float = 0.044,
    bar_r: float = 0.0042,
    color_fn=None,
):
    """Sculpted medieval rectangular buckle frame with central pin bar & prong."""
    n = normal.normalized()
    t = (strap_dir - n * strap_dir.dot(n)).normalized()
    s = n.cross(t).normalized()
    hw, hh = width * 0.5, height * 0.5
    c = pos + n * (bar_r * 0.75)

    # Outer rectangular frame (rounded corners via 8 points)
    f_pts = [
        c + t * hh + s * (hw * 0.78),
        c + t * (hh * 0.82) + s * hw,
        c - t * (hh * 0.82) + s * hw,
        c - t * hh + s * (hw * 0.78),
        c - t * hh - s * (hw * 0.78),
        c - t * (hh * 0.82) - s * hw,
        c + t * (hh * 0.82) - s * hw,
        c + t * hh - s * (hw * 0.78),
    ]
    add_tube_along_curve(pb, bucket, f_pts, (bar_r * 1.15, bar_r * 0.85), color_fn,
                         n_sides=6, closed=True, profile="circle", up_hint=n, smooth=False)
    # Crossbar & prong tongue
    add_tube_along_curve(pb, bucket, [c - s * hw, c + s * hw], bar_r * 0.75, color_fn,
                         n_sides=6, closed=False, up_hint=n, smooth=False)
    add_tube_along_curve(pb, bucket, [c - t * (hh * 0.15) + n * 0.001, c + t * (hh * 1.05) + n * 0.0025],
                         bar_r * 0.62, color_fn, n_sides=6, closed=False, up_hint=n, smooth=False)


def add_fur_tuft(
    pb: PieceBuilder,
    bucket: str,
    base_pos: Vector,
    dir_vec: Vector,
    normal_vec: Vector,
    length: float = 0.080,
    width: float = 0.036,
    thick: float = 0.020,
    droop: float = 0.024,
    root_col=(0.18, 0.19, 0.22),
    mid_col=(0.38, 0.39, 0.42),
    tip_col=(0.74, 0.77, 0.82),
    seed: int = 0,
):
    """Sculpted tapered 5-sided curved organic wolf-fur tuft with dark-root to silver-tip shading."""
    d = dir_vec.normalized()
    n = (normal_vec - d * normal_vec.dot(d))
    if n.length < 1e-5:
        _, _, n = _ortho_frame(d)
    else:
        n = n.normalized()
    s = n.cross(d).normalized()

    bm = bmesh.new()
    vert_meta = {}

    # 4 longitudinal cross-sections from embedded root to sharp organic tip
    # Each cross-section has 6 points forming a ridged organic fur clump
    sec_pts = [
        (0.0, 1.00),   # top central spine ridge
        (0.76, 0.55),
        (1.00, -0.15),
        (0.45, -0.65),
        (-0.45, -0.65),
        (-1.00, -0.15),
        (-0.76, 0.55),
    ]
    ns = len(sec_pts)
    stations = [
        (-0.08, 0.78, 0.75, 0.00),
        (0.18, 1.05, 1.00, 0.25),
        (0.54, 0.82, 0.80, 0.58),
        (0.82, 0.42, 0.44, 0.84),
    ]
    rings = []
    for f_l, w_sc, t_sc, t_col in stations:
        # Subtle outward puff at root then downward droop toward tip
        arch = math.sin(max(0.0, f_l) * math.pi) * (thick * 0.55) - (max(0.0, f_l) ** 1.8) * droop
        center = base_pos + d * (f_l * length) + n * arch
        ring = []
        for sx, sy in sec_pts:
            p = center + s * (sx * width * 0.5 * w_sc) + n * (sy * thick * 0.5 * t_sc)
            v = bm.verts.new(p)
            vert_meta[v] = t_col
            ring.append(v)
        rings.append(ring)

    tip_pos = base_pos + d * length - n * droop + Vector((0.0, 0.0, -0.004))
    tip = bm.verts.new(tip_pos)
    vert_meta[tip] = 1.0
    root_c = bm.verts.new(base_pos - d * (0.10 * length))
    vert_meta[root_c] = 0.0

    for r_i in range(len(rings) - 1):
        for k in range(ns):
            kn = (k + 1) % ns
            bm.faces.new((rings[r_i][k], rings[r_i][kn], rings[r_i + 1][kn], rings[r_i + 1][k]))
    for k in range(ns):
        kn = (k + 1) % ns
        bm.faces.new((rings[-1][k], rings[-1][kn], tip))
        bm.faces.new((root_c, rings[0][kn], rings[0][k]))

    def _col(pos, norm, role, meta):
        t = meta if meta is not None else 0.5
        if t < 0.55:
            base = lerp_rgb(root_col, mid_col, t / 0.55)
        else:
            base = lerp_rgb(mid_col, tip_col, (t - 0.55) / 0.45)
        return painter_shade(base, pos, norm, grain=0.055, grad_z=0.04, seed=seed)

    pb.commit_bmesh(bucket, bm, _col, smooth=True, vert_meta=vert_meta)


def add_gem_bezel(
    pb: PieceBuilder,
    pos: Vector,
    normal: Vector,
    up_vec: Vector,
    rx: float = 0.020,
    ry: float = 0.025,
    depth: float = 0.011,
    metal_col_fn=None,
    gem_col_fn=None,
    sides: int = 8,
    prongs: int = 4,
):
    """Sculpted beveled metal bezel + corner claws cradling a faceted glowing emissive gem."""
    n = normal.normalized()
    v_up = (up_vec - n * up_vec.dot(n)).normalized()
    u_rt = v_up.cross(n).normalized()

    # 1. Beveled metallic bezel cup
    bm_m = bmesh.new()
    base_off = -0.0025
    b_rings = []
    for hz, sc in [(base_off, 1.24), (depth * 0.45, 1.18), (depth * 0.72, 1.02), (depth * 0.40, 0.86)]:
        ring = []
        for k in range(sides):
            a = 2.0 * math.pi * k / sides + (math.pi / sides)
            p = pos + n * hz + u_rt * (math.cos(a) * rx * sc) + v_up * (math.sin(a) * ry * sc)
            ring.append(bm_m.verts.new(p))
        b_rings.append(ring)
    c_bot = bm_m.verts.new(pos + n * base_off)
    c_in = bm_m.verts.new(pos + n * (depth * 0.30))
    for r_i in range(len(b_rings) - 1):
        for k in range(sides):
            kn = (k + 1) % sides
            bm_m.faces.new((b_rings[r_i][k], b_rings[r_i][kn], b_rings[r_i + 1][kn], b_rings[r_i + 1][k]))
    for k in range(sides):
        kn = (k + 1) % sides
        bm_m.faces.new((c_bot, b_rings[0][kn], b_rings[0][k]))
        bm_m.faces.new((b_rings[-1][k], b_rings[-1][kn], c_in))
    pb.commit_bmesh("metal", bm_m, lambda p, nm, r, m: metal_col_fn(p, nm), smooth=False)

    # Corner claws gripping the gem
    for p_i in range(prongs):
        ang = 2.0 * math.pi * p_i / prongs + (math.pi / prongs if prongs == 4 else 0.0)
        p0 = pos + n * (depth * 0.25) + u_rt * (math.cos(ang) * rx * 1.18) + v_up * (math.sin(ang) * ry * 1.18)
        p1 = pos + n * (depth * 0.96) + u_rt * (math.cos(ang) * rx * 0.98) + v_up * (math.sin(ang) * ry * 0.98)
        p2 = pos + n * (depth * 1.06) + u_rt * (math.cos(ang) * rx * 0.72) + v_up * (math.sin(ang) * ry * 0.72)
        add_tube_along_curve(pb, "metal", [p0, p1, p2], min(rx, ry) * 0.14, metal_col_fn,
                             n_sides=5, closed=False, up_hint=n, smooth=False)

    # 2. Faceted glowing emissive gemstone crystal sitting proudly inside bezel
    bm_e = bmesh.new()
    g_base = [bm_e.verts.new(pos + n * (depth * 0.35) + u_rt * (math.cos(a) * rx * 0.88) + v_up * (math.sin(a) * ry * 0.88))
              for a in (2.0 * math.pi * k / sides + math.pi / sides for k in range(sides))]
    g_girdle = [bm_e.verts.new(pos + n * (depth * 0.82) + u_rt * (math.cos(a) * rx * 0.92) + v_up * (math.sin(a) * ry * 0.92))
                for a in (2.0 * math.pi * k / sides + math.pi / sides for k in range(sides))]
    g_table = [bm_e.verts.new(pos + n * (depth * 1.32) + u_rt * (math.cos(a) * rx * 0.46) + v_up * (math.sin(a) * ry * 0.46))
               for a in (2.0 * math.pi * k / sides + math.pi / sides for k in range(sides))]
    g_bot = bm_e.verts.new(pos + n * (depth * 0.28))
    g_top = bm_e.verts.new(pos + n * (depth * 1.44))
    for k in range(sides):
        kn = (k + 1) % sides
        bm_e.faces.new((g_bot, g_base[kn], g_base[k]))
        bm_e.faces.new((g_base[k], g_base[kn], g_girdle[kn], g_girdle[k]))
        bm_e.faces.new((g_girdle[k], g_girdle[kn], g_table[kn], g_table[k]))
        bm_e.faces.new((g_table[k], g_table[kn], g_top))
    pb.commit_bmesh("emissive", bm_e, lambda p, nm, r, m: gem_col_fn(p, nm), smooth=False)


def add_chain_catenary(
    pb: PieceBuilder,
    bucket: str,
    p0: Vector,
    p1: Vector,
    sag: float = 0.050,
    n_links: int = 11,
    link_len: float = 0.017,
    link_w: float = 0.010,
    wire_r: float = 0.0024,
    outward_push: float = 0.012,
    outward_dir: Vector = None,
    color_fn=None,
):
    """Interlocking alternating 90-deg oval medieval chain links draping along a 3D catenary."""
    if outward_dir is None:
        outward_dir = Vector((0.0, -1.0, 0.0))
    od = outward_dir.normalized()

    def _curve(t: float) -> Vector:
        p = p0.lerp(p1, t)
        arch = 4.0 * t * (1.0 - t)
        return p + Vector((0.0, 0.0, -sag * arch)) + od * (outward_push * arch)

    for i in range(n_links):
        t = (i + 0.5) / float(n_links)
        c = _curve(t)
        tang = (_curve(min(1.0, t + 0.02)) - _curve(max(0.0, t - 0.02))).normalized()
        n_loc = (od - tang * od.dot(tang))
        if n_loc.length < 1e-4:
            _, n_loc, _ = _ortho_frame(tang)
        else:
            n_loc = n_loc.normalized()
        s_loc = tang.cross(n_loc).normalized()
        # Alternate link plane by ~72 deg so links genuinely interlock!
        ang = 0.42 if (i % 2 == 0) else (0.42 + math.pi * 0.46)
        ax_w = s_loc * math.cos(ang) + n_loc * math.sin(ang)
        ax_n = -s_loc * math.sin(ang) + n_loc * math.cos(ang)
        hl, hw = link_len * 0.5, link_w * 0.5
        l_pts = [
            c + tang * (math.cos(a) * hl) + ax_w * (math.sin(a) * hw)
            for a in (2.0 * math.pi * k / 10 for k in range(10))
        ]
        add_tube_along_curve(pb, bucket, l_pts, wire_r, color_fn,
                             n_sides=5, closed=True, up_hint=ax_n, smooth=True)


def add_star_brooch(
    pb: PieceBuilder,
    pos: Vector,
    normal: Vector,
    up_vec: Vector,
    radius: float = 0.040,
    metal_col_fn=None,
    gem_col_fn=None,
):
    """Ornate 8-pointed silver arcane star-brooch with glowing pale-blue center star crystal."""
    n = normal.normalized()
    v_up = (up_vec - n * up_vec.dot(n)).normalized()
    u_rt = v_up.cross(n).normalized()

    # 8-pointed sculpted beveled silver star plate
    bm = bmesh.new()
    n_pts = 16
    r_base = []
    r_mid = []
    for k in range(n_pts):
        a = 2.0 * math.pi * k / n_pts
        is_tip = (k % 2 == 0)
        rr = radius * (1.0 if (k % 4 == 0) else (0.76 if is_tip else 0.36))
        p_b = pos - n * 0.002 + u_rt * (math.cos(a) * rr) + v_up * (math.sin(a) * rr)
        p_m = pos + n * (0.0045 if is_tip else 0.0065) + u_rt * (math.cos(a) * rr * 0.92) + v_up * (math.sin(a) * rr * 0.92)
        r_base.append(bm.verts.new(p_b))
        r_mid.append(bm.verts.new(p_m))
    c_bot = bm.verts.new(pos - n * 0.002)
    c_top = bm.verts.new(pos + n * 0.010)
    for k in range(n_pts):
        kn = (k + 1) % n_pts
        bm.faces.new((r_base[k], r_base[kn], r_mid[kn], r_mid[k]))
        bm.faces.new((r_mid[k], r_mid[kn], c_top))
        bm.faces.new((c_bot, r_base[kn], r_base[k]))
    pb.commit_bmesh("metal", bm, lambda p, nm, r, m: metal_col_fn(p, nm), smooth=False)

    # Outer delicate silver ring linking intermediate star points
    ring_pts = [
        pos + n * 0.003 + u_rt * (math.cos(a) * radius * 0.62) + v_up * (math.sin(a) * radius * 0.62)
        for a in (2.0 * math.pi * k / 16 for k in range(16))
    ]
    add_tube_along_curve(pb, "metal", ring_pts, 0.0024, metal_col_fn, n_sides=6, closed=True, up_hint=n, smooth=True)

    # Glowing star crystal gem in center
    add_gem_bezel(
        pb, pos + n * 0.005, n, v_up,
        rx=radius * 0.34, ry=radius * 0.34, depth=0.009,
        metal_col_fn=metal_col_fn, gem_col_fn=gem_col_fn, sides=8, prongs=4,
    )


def add_cross_pendant(
    pb: PieceBuilder,
    bucket: str,
    pos: Vector,
    normal: Vector,
    up_vec: Vector,
    height: float = 0.082,
    width: float = 0.056,
    arm_w: float = 0.011,
    thick: float = 0.0065,
    color_fn=None,
):
    """Beveled medieval Occitan/monastic hanging silver cross with flared terminals & top bail."""
    n = normal.normalized()
    v = (up_vec - n * up_vec.dot(n)).normalized()
    u = v.cross(n).normalized()
    c = pos + n * (thick * 0.55)

    # Vertical stem & horizontal crossbar (slightly raised above midpoint)
    bar_z = height * 0.14
    add_box_oriented(pb, bucket, c, u, v, n, arm_w * 0.5, height * 0.5, thick * 0.5, color_fn, 0.22, smooth=False)
    add_box_oriented(pb, bucket, c + v * bar_z, u, v, n, width * 0.5, arm_w * 0.5, thick * 0.48, color_fn, 0.22, smooth=False)
    # Flared decorative gothic terminals at all 4 cross ends + central boss
    for off, sx, sy in [
        (v * (height * 0.48), arm_w * 0.72, arm_w * 0.45),
        (-v * (height * 0.48), arm_w * 0.75, arm_w * 0.48),
        (v * bar_z + u * (width * 0.48), arm_w * 0.45, arm_w * 0.72),
        (v * bar_z - u * (width * 0.48), arm_w * 0.45, arm_w * 0.72),
    ]:
        add_box_oriented(pb, bucket, c + off, u, v, n, sx, sy, thick * 0.56, color_fn, 0.26, smooth=False)
    add_rivet_stud(pb, bucket, c + v * bar_z + n * (thick * 0.35), n, radius=arm_w * 0.52,
                   height=thick * 0.55, color_fn=color_fn, shape="pyramid")
    # Suspension bail ring at top
    bail_c = c + v * (height * 0.54)
    b_pts = [bail_c + u * (math.cos(a) * 0.0065) + v * (math.sin(a) * 0.008)
             for a in (2.0 * math.pi * k / 10 for k in range(10))]
    add_tube_along_curve(pb, bucket, b_pts, 0.0020, color_fn, n_sides=6, closed=True, up_hint=n, smooth=True)


def add_wolf_fang(
    pb: PieceBuilder,
    bucket: str,
    base_pos: Vector,
    dir_vec: Vector,
    curve_vec: Vector,
    length: float = 0.056,
    base_r: float = 0.0085,
    root_col=(0.60, 0.52, 0.39),
    tip_col=(0.94, 0.91, 0.84),
):
    """Curved tapered alpha-wolf canine fang."""
    d = dir_vec.normalized()
    cv = (curve_vec - d * curve_vec.dot(d)).normalized()
    sd = d.cross(cv).normalized()

    bm = bmesh.new()
    vert_meta = {}
    segs = 8
    n_st = 6
    rings = []
    for i in range(n_st):
        t = i / float(n_st)
        rr = base_r * ((1.0 - t) ** 0.78)
        bend = (t ** 1.9) * (length * 0.32)
        c = base_pos + d * (t * length) + cv * bend
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            p = c + sd * (math.cos(a) * rr * 0.85) + cv * (math.sin(a) * rr)
            v = bm.verts.new(p)
            vert_meta[v] = t
            ring.append(v)
        rings.append(ring)
    tip = bm.verts.new(base_pos + d * length + cv * (length * 0.34))
    vert_meta[tip] = 1.0
    bot = bm.verts.new(base_pos - d * 0.004)
    vert_meta[bot] = 0.0

    for r_i in range(len(rings) - 1):
        for k in range(segs):
            kn = (k + 1) % segs
            bm.faces.new((rings[r_i][k], rings[r_i][kn], rings[r_i + 1][kn], rings[r_i + 1][k]))
    for k in range(segs):
        kn = (k + 1) % segs
        bm.faces.new((rings[-1][k], rings[-1][kn], tip))
        bm.faces.new((bot, rings[0][kn], rings[0][k]))

    def _col(pos, norm, role, meta):
        t = meta if meta is not None else 0.5
        base = lerp_rgb(root_col, tip_col, t ** 0.8)
        return painter_shade(base, pos, norm, grain=0.03, grad_z=0.03)

    pb.commit_bmesh(bucket, bm, _col, smooth=True, vert_meta=vert_meta)


def add_throwing_knife(
    pb: PieceBuilder,
    pos: Vector,
    blade_dir: Vector,
    normal_vec: Vector,
    length: float = 0.125,
    steel_col_fn=None,
    leather_col_fn=None,
):
    """Compact forged rogue throwing knife tucked in a stitched sheath on the chest bandolier."""
    d = blade_dir.normalized()
    n = (normal_vec - d * normal_vec.dot(d)).normalized()
    s = d.cross(n).normalized()

    # Stitched dark-leather sheath pouch covering lower blade (from pos to +0.52*length)
    add_box_oriented(
        pb, "matte", pos + d * (length * 0.22) + n * 0.002,
        s, d, n, 0.0115, length * 0.30, 0.0055, leather_col_fn, bevel_frac=0.28, smooth=True,
    )
    # Gleaming leaf-shaped steel blade protruding slightly at bottom + bolster + tang + ring pommel at top!
    # Blade tip peeking from sheath bottom (+0.45..+0.68*length)
    bm = bmesh.new()
    b0 = pos + d * (length * 0.42) + n * 0.004
    b1 = pos + d * (length * 0.68) + n * 0.004
    ring = [
        bm.verts.new(b0 + s * 0.0085),
        bm.verts.new(b0 + n * 0.0032),
        bm.verts.new(b0 - s * 0.0085),
        bm.verts.new(b0 - n * 0.0022),
    ]
    tip = bm.verts.new(b1)
    bot = bm.verts.new(b0 - d * 0.012)
    for k in range(4):
        kn = (k + 1) % 4
        bm.faces.new((ring[k], ring[kn], tip))
        bm.faces.new((bot, ring[kn], ring[k]))
    pb.commit_bmesh("metal", bm, lambda p, nm, r, m: steel_col_fn(p, nm), smooth=False)

    # Bolster guard + dark-wrapped hilt + steel ring pommel protruding UP above sheath (-d direction)
    add_box_oriented(pb, "metal", pos - d * (length * 0.07) + n * 0.005, s, d, n,
                     0.0125, 0.004, 0.005, steel_col_fn, 0.20, smooth=False)
    add_box_oriented(pb, "matte", pos - d * (length * 0.24) + n * 0.005, s, d, n,
                     0.0068, length * 0.16, 0.0048, leather_col_fn, 0.25, smooth=True)
    # Forged finger-ring pommel at top of hilt
    rc = pos - d * (length * 0.44) + n * 0.005
    r_pts = [rc + s * (math.cos(a) * 0.0095) + d * (math.sin(a) * 0.0105)
             for a in (2.0 * math.pi * k / 10 for k in range(10))]
    add_tube_along_curve(pb, "metal", r_pts, 0.0024, steel_col_fn, n_sides=6, closed=True, up_hint=n, smooth=True)


# =============================================================================
# Canonical Anatomical Torso, Pauldron & Cape Surface Helpers
# =============================================================================

def torso_xy(theta: float, z: float, rx_scale=1.0, ry_f_scale=1.0, ry_b_scale=1.0, flare_top=0.0):
    """
    Canonical roomy hollow torso envelope around Socket_Chest (0,0,0).
    theta = 0 is FRONT (-Y), +pi/2 is LEFT (+X), -pi/2 is RIGHT (-X), +-pi is BACK (+Y).
    Guarantees inner cavity |x|<0.13, |y|<0.09 stays completely open across the entire torso!
    """
    # Normalize z in [-0.18, +0.16]
    zt = clamp01((z + 0.18) / 0.34)
    # Anatomical chest taper: narrower at lower ribs, fullest across upper chest/shoulders
    chest_swell = math.sin(zt * math.pi * 0.85)
    rx = (0.144 + 0.026 * chest_swell + flare_top * max(0.0, zt - 0.55) * 1.4) * rx_scale
    ry_f = (0.122 + 0.020 * chest_swell) * ry_f_scale
    ry_b = (0.112 + 0.016 * chest_swell) * ry_b_scale

    ct = math.cos(theta)
    st = math.sin(theta)
    ry = ry_f if ct >= 0.0 else ry_b
    # Subtle pectoral fullness & shoulder-blade broadening
    x = rx * st
    y = -ry * ct
    return x, y


def neck_collar_xy(theta: float, z: float, r_base=0.106, flare_z=0.18, oval_y=1.05):
    """Roomy collar/gorget ring around the neck (z in [+0.05, +0.155])."""
    dz = max(0.0, z - 0.05)
    r = r_base + flare_z * dz
    return r * math.sin(theta), -r * oval_y * math.cos(theta)


def add_cuirass_shell(
    pb: PieceBuilder,
    bucket: str,
    outer_col_fn,
    inner_col_fn,
    edge_col_fn=None,
    thick: float = 0.015,
    rx_scale: float = 1.0,
    ry_f_scale: float = 1.0,
    ry_b_scale: float = 1.0,
    z_front_bot: float = -0.176,
    z_side_bot: float = -0.142,
    z_back_bot: float = -0.154,
    z_front_top: float = 0.092,
    z_shoulder_top: float = 0.122,
    z_armhole_top: float = -0.020,
    z_back_top: float = 0.112,
    keel_amp: float = 0.010,
    flute_count: int = 0,
    flute_amp: float = 0.004,
    nu: int = 44,
    nv: int = 16,
):
    """
    Sculpted 360-degree medieval torso cuirass/brigandine shell with authentic curved
    armhole cutouts at theta=+-90 deg, V-pointed lower front plackart hem, optional Gothic
    central tapul keel ridge & radial fluting!
    """
    def _z_bounds(theta):
        ct = math.cos(theta)
        st = abs(math.sin(theta))
        # Bottom contour: V-point at front (ct=1), higher at sides (st=1), modest dip at back (ct=-1)
        if ct >= 0.0:
            zb = z_side_bot + (z_front_bot - z_side_bot) * (ct ** 1.35)
        else:
            zb = z_side_bot + (z_back_bot - z_side_bot) * ((-ct) ** 1.2)
        # Top contour: neckline at front, rises over clavicles (theta ~ +-38 deg), scoops deep at armholes (theta ~ +-90 deg)
        armhole = math.exp(-((abs(abs(theta) - math.pi * 0.5) / 0.44) ** 2.2))
        if ct >= 0.0:
            clav = math.exp(-(((abs(theta) - 0.62) / 0.38) ** 2.0))
            zt_base = z_front_top + (z_shoulder_top - z_front_top) * clav
        else:
            zt_base = z_back_top
        zt = zt_base * (1.0 - armhole) + z_armhole_top * armhole
        return zb, zt

    def surf_fn(u, v):
        theta = (u - 0.5) * 2.0 * math.pi  # u=0.5 is FRONT (theta=0)
        zb, zt = _z_bounds(theta)
        z = zb + (zt - zb) * v
        x, y = torso_xy(theta, z, rx_scale=rx_scale, ry_f_scale=ry_f_scale, ry_b_scale=ry_b_scale)
        # Gentle upper-chest curve inward toward collarbone near top edge
        if v > 0.72:
            t_in = ((v - 0.72) / 0.28) ** 1.5
            x *= (1.0 - 0.06 * t_in)
            y *= (1.0 - 0.06 * t_in)
        # Front central tapul keel ridge
        if keel_amp > 0.0 and math.cos(theta) > 0.25:
            keel = (max(0.0, math.cos(theta) - 0.25) / 0.75) ** 2.6
            y -= keel_amp * keel * math.sin(v * math.pi * 0.92)
        return (x, y, z)

    def thick_fn(u, v):
        theta = (u - 0.5) * 2.0 * math.pi
        t = thick
        # Rolled thicker rim along top & bottom edges
        if v < 0.08 or v > 0.92:
            t *= 1.28
        # Radial Gothic steel fluting on front & upper back
        if flute_count > 0:
            ct = abs(math.cos(theta))
            if ct > 0.35 and 0.10 < v < 0.90:
                env = math.sin(((v - 0.10) / 0.80) * math.pi) * ((ct - 0.35) / 0.65)
                t += flute_amp * env * (0.5 + 0.5 * math.cos(theta * flute_count * 2.0))
        return t

    add_thick_grid_shell(
        pb, bucket, surf_fn, nu, nv, thick_fn,
        outer_col_fn, inner_col_fn, edge_col_fn or outer_col_fn,
        u_closed=True, out_sign=1.0, smooth=True,
    )
    return surf_fn, thick_fn


def add_gorget_collar(
    pb: PieceBuilder,
    bucket: str,
    outer_col_fn,
    inner_col_fn=None,
    z_low_front: float = 0.055,
    z_low_side: float = 0.072,
    z_low_back: float = 0.065,
    z_high_front: float = 0.132,
    z_high_back: float = 0.148,
    r_neck: float = 0.104,
    r_shoulder_flare: float = 0.195,
    thick: float = 0.011,
    flutes: int = 0,
    nu: int = 36,
    nv: int = 10,
):
    """Sculpted steel/cloth gorget & upper-chest collar flaring smoothly over the clavicles."""
    def surf_fn(u, v):
        theta = (u - 0.5) * 2.0 * math.pi
        ct = math.cos(theta)
        st = abs(math.sin(theta))
        if ct >= 0.0:
            z0 = z_low_side + (z_low_front - z_low_side) * (ct ** 1.2)
            z1 = z_high_back * 0.35 + z_high_front * 0.65 + (z_high_front - z_high_back) * 0.35 * ct
        else:
            z0 = z_low_side + (z_low_back - z_low_side) * ((-ct) ** 1.2)
            z1 = z_high_back
        # Lower collar drapes outward over shoulders & upper chest; upper rim hugs neck cleanly
        # v=0 is outer lower lappet rim, v=1 is high neck rim!
        z = z0 + (z1 - z0) * (v ** 0.85)
        s_curve = (1.0 - v) ** 1.35
        rx = r_neck + (r_shoulder_flare - r_neck) * s_curve * (0.72 + 0.32 * st)
        ry_f = r_neck * 1.04 + (0.152 - r_neck) * s_curve
        ry_b = r_neck * 1.06 + (0.142 - r_neck) * s_curve
        ry = ry_f if ct >= 0.0 else ry_b
        # Slight upward lip at v=1
        x = rx * math.sin(theta)
        y = -ry * ct
        return (x, y, z)

    def thick_fn(u, v):
        theta = (u - 0.5) * 2.0 * math.pi
        t = thick * (1.35 if (v < 0.12 or v > 0.88) else 1.0)
        if flutes > 0 and 0.15 < v < 0.85:
            t += 0.0032 * math.sin(((v - 0.15) / 0.70) * math.pi) * (0.5 + 0.5 * math.cos(theta * flutes))
        return t

    add_thick_grid_shell(
        pb, bucket, surf_fn, nu, nv, thick_fn,
        outer_col_fn, inner_col_fn or outer_col_fn, outer_col_fn,
        u_closed=True, out_sign=1.0, smooth=True,
    )
    return surf_fn


def add_shoulder_mantle(
    pb: PieceBuilder,
    bucket: str,
    outer_col_fn,
    inner_col_fn=None,
    r_neck: float = 0.108,
    rx_outer: float = 0.228,
    ry_front: float = 0.168,
    ry_back: float = 0.156,
    z_neck: float = 0.128,
    z_front_hem: float = -0.145,
    z_side_hem: float = -0.055,
    z_back_hem: float = -0.115,
    fold_amp: float = 0.008,
    fold_freq: int = 10,
    thick: float = 0.013,
    front_split_deg: float = 0.0,
    nu: int = 44,
    nv: int = 14,
):
    """
    Draped medieval shoulder mantle / wool capelet / fur pelt base wrapping smoothly from
    the neck out across both shoulders, upper chest, and upper back!
    If front_split_deg > 0, leaves a crisp open lapel V-split at center front (theta=0).
    """
    split_rad = math.radians(front_split_deg)
    u_closed = (split_rad <= 1e-4)

    def surf_fn(u, v):
        if u_closed:
            theta = (u - 0.5) * 2.0 * math.pi
        else:
            # Start just right of front split, sweep around back to just left of front split
            theta = split_rad + u * (2.0 * math.pi - 2.0 * split_rad)
        ct = math.cos(theta)
        st = math.sin(theta)
        # v=0 is outer lower hem, v=1 is upper neck collar
        if ct >= 0.0:
            z_hem = z_side_hem + (z_front_hem - z_side_hem) * (ct ** 1.45)
        else:
            z_hem = z_side_hem + (z_back_hem - z_side_hem) * ((-ct) ** 1.3)

        # Draped shoulder dome profile: flares out horizontally over shoulders then drops down
        drape_r = 1.0 - (v ** 1.55)
        drape_z = math.sin(v * math.pi * 0.5) ** 0.72
        z = z_hem + (z_neck - z_hem) * drape_z

        rx = r_neck + (rx_outer - r_neck) * drape_r
        ry = (r_neck * 1.04) + ((ry_front if ct >= 0.0 else ry_back) - r_neck * 1.04) * drape_r

        # Guarantee inner cavity stays roomy around chest!
        if z < 0.07:
            rx = max(rx, 0.168)
            ry = max(ry, 0.142 if ct >= 0.0 else 0.128)

        # Natural cloth/fur radial folds toward hem
        f_wave = fold_amp * ((1.0 - v) ** 1.2) * math.cos(theta * fold_freq)
        x = (rx + f_wave) * st
        y = -(ry + f_wave * 0.7) * ct
        return (x, y, z)

    add_thick_grid_shell(
        pb, bucket, surf_fn, nu, nv, thick,
        outer_col_fn, inner_col_fn or outer_col_fn, outer_col_fn,
        u_closed=u_closed, out_sign=1.0, smooth=True,
    )
    return surf_fn


def add_pauldron_lame(
    pb: PieceBuilder,
    bucket: str,
    side: float,
    phi_top_deg: float,
    phi_bot_deg: float,
    alpha_span_deg: float,
    rx: float,
    ry: float,
    rz: float,
    center: Vector,
    thick: float,
    outer_col_fn,
    inner_col_fn=None,
    edge_col_fn=None,
    flute_count: int = 0,
    flute_amp: float = 0.004,
    bottom_flare: float = 0.010,
    crest_amp: float = 0.0,
    nu: int = 20,
    nv: int = 10,
):
    """
    Anatomical spherical-dome overlapping pauldron lame for shL (side=+1) or shR (side=-1).
    phi=0 is straight UP (+Z), phi=90 deg is straight OUTWARD (side * +X).
    alpha=0 is directly outward, -alpha_span is front (-Y), +alpha_span is back (+Y).
    """
    p0 = math.radians(phi_top_deg)
    p1 = math.radians(phi_bot_deg)
    amax = math.radians(alpha_span_deg)

    def surf_fn(u, v):
        alpha = (u * 2.0 - 1.0) * amax
        phi = p0 + (p1 - p0) * v
        # Gentle anatomical sweep: slightly longer down the outer center, curved up at front/back corners
        phi_eff = phi - math.radians(7.0) * (1.0 - math.cos(alpha)) * v
        sp = math.sin(phi_eff)
        cp = math.cos(phi_eff)
        flare = bottom_flare * (v ** 2.0)
        # Keep dome smooth even when phi crosses 0 slightly inward toward neck
        lx = (rx + flare) * sp * math.cos(alpha)
        ly = (ry + flare * 0.6) * max(0.28, abs(sp)) * math.sin(alpha)
        lz = rz * cp
        if crest_amp > 0.0:
            ridge = math.exp(-((alpha / 0.24) ** 2.0)) * math.sin(v * math.pi)
            lx += crest_amp * ridge * max(0.2, sp)
            lz += crest_amp * ridge * max(0.0, cp)
        return (center.x + side * lx, center.y + ly, center.z + lz)

    def thick_fn(u, v):
        t = thick
        if v > 0.88 or v < 0.10:
            t *= 1.25
        if flute_count > 0 and 0.12 < v < 0.88:
            ang = (u * 2.0 - 1.0) * math.pi * flute_count
            env = math.sin(((v - 0.12) / 0.76) * math.pi) * math.sin(u * math.pi)
            t += flute_amp * env * (0.5 + 0.5 * math.cos(ang))
        return t

    add_thick_grid_shell(
        pb, bucket, surf_fn, nu, nv, thick_fn,
        outer_col_fn, inner_col_fn or outer_col_fn, edge_col_fn or outer_col_fn,
        u_closed=False, out_sign=-side, smooth=True,
    )
    return surf_fn


def add_pauldron_rim_tube(
    pb: PieceBuilder,
    bucket: str,
    surf_fn,
    v_const: float,
    side: float,
    color_fn,
    radius: float = 0.0055,
    out_offset: float = 0.008,
    n_pts: int = 20,
):
    """Sweep a gleaming rolled steel/gold rim bead cleanly along a pauldron lame edge."""
    pts = []
    for i in range(n_pts + 1):
        u = i / float(n_pts)
        p = Vector(surf_fn(u, v_const))
        # Push slightly outward away from local shoulder center
        out = Vector((p.x + 0.02 * side, p.y, p.z + 0.02)).normalized()
        pts.append(p + out * out_offset)
    add_tube_along_curve(pb, bucket, pts, radius, color_fn, n_sides=7, closed=False, smooth=True)


def add_cape_base(
    pb: PieceBuilder,
    bucket: str,
    outer_col_fn,
    inner_col_fn,
    edge_col_fn=None,
    w_top: float = 0.20,
    w_bot: float = 0.36,
    length: float = 0.90,
    z_top: float = 0.032,
    y_top: float = 0.058,
    y_bot: float = 0.285,
    wrap_top: float = 0.030,
    wrap_bot: float = 0.022,
    n_folds: float = 3.0,
    fold_amp: float = 0.022,
    thick: float = 0.013,
    scallop_amp: float = 0.0,
    scallop_freq: float = 3.0,
    jagged_seed: int = 0,
    jagged_amp: float = 0.0,
    nu: int = 34,
    nv: int = 22,
):
    """
    Lush double-sided multi-fold battle cape draping strictly DOWN and BACK
    (guaranteed y >= +0.020 everywhere — ZERO front torso clipping!).
    """
    def surf_fn(u, v):
        # u in [0, 1] -> s in [-1, +1] (right -X to left +X)
        s = u * 2.0 - 1.0
        hw = w_top + (w_bot - w_top) * (v ** 0.88)
        gather = 1.0 - 0.035 * abs(math.sin(n_folds * math.pi * s)) * v
        x = hw * s * gather

        y_base = y_top + (y_bot - y_top) * (v ** 1.12) + 0.016 * (v ** 2.4)
        wrap = (wrap_top * (1.0 - v) + wrap_bot * v) * (s * s)
        fold = fold_amp * (v ** 0.95) * math.cos(n_folds * math.pi * s)
        # Enforce strict y >= +0.022 floor so cape NEVER crosses into hero torso!
        y = max(0.022, y_base - wrap + fold)

        hem_mod = 0.0
        if scallop_amp > 0.0:
            hem_mod += scallop_amp * (0.5 - 0.5 * math.cos(scallop_freq * math.pi * s))
        if jagged_amp > 0.0:
            hem_mod += jagged_amp * (
                0.5 * math.sin(s * 17.3 + jagged_seed)
                + 0.3 * math.cos(s * 29.1 + jagged_seed * 2.1)
                + 0.2 * math.sin(s * 43.7)
            )
        # Gentle natural arch higher at outer corners, longest in center
        corner_lift = 0.035 * (s * s) * (v ** 1.5)
        z = z_top - length * v + corner_lift - hem_mod * (v ** 2.6)
        return (x, y, z)

    add_thick_grid_shell(
        pb, bucket, surf_fn, nu, nv, thick,
        outer_col_fn, inner_col_fn, edge_col_fn or outer_col_fn,
        u_closed=False, out_sign=1.0, smooth=True,
    )
    return surf_fn


def add_cape_border_piping(
    pb: PieceBuilder,
    bucket: str,
    surf_fn,
    color_fn,
    radius: float = 0.0075,
    out_y: float = 0.010,
    nu: int = 34,
    nv: int = 18,
    include_sides: bool = True,
    include_hem: bool = True,
    hem_v: float = 0.985,
):
    """Raised metallic/embroidered piping tracing the cape's sweeping edges & bottom hem."""
    if include_hem:
        h_pts = [Vector(surf_fn(i / float(nu), hem_v)) + Vector((0.0, out_y, 0.0)) for i in range(nu + 1)]
        add_tube_along_curve(pb, bucket, h_pts, radius, color_fn, n_sides=6, closed=False, smooth=True)
    if include_sides:
        for u_side in (0.012, 0.988):
            s_pts = [Vector(surf_fn(u_side, j / float(nv))) + Vector((0.0, out_y, 0.0)) for j in range(nv + 1)]
            add_tube_along_curve(pb, bucket, s_pts, radius * 0.88, color_fn, n_sides=6, closed=False, smooth=True)


# =============================================================================
# KIT 1: Valfoix Studded Brigandine (arm_valfoix_brigandine)
# =============================================================================

def build_arm_valfoix_brigandine():
    col_crimson = pal_fn("valfoix_crimson", grain=0.05, seed=1)
    col_lining  = pal_fn("valfoix_lining", grain=0.04, seed=2)
    col_brass   = pal_fn("brass", grain=0.03, seed=3)
    col_steel   = pal_fn("dark_steel", grain=0.04, seed=4)
    col_leather = pal_fn("espresso_leather", grain=0.05, seed=5)

    # --- 1A. CHEST ---
    pb_c = PieceBuilder("gear_arm_valfoix_brigandine_chest")

    def brig_outer(u, v, pos, norm):
        # Subtle horizontal quilted brigandine lame shadow seams!
        seam = -0.09 if abs((v * 5.0) % 1.0 - 0.5) > 0.44 else 0.0
        return col_crimson(pos, norm, extra=seam)

    surf_c, thick_c = add_cuirass_shell(
        pb_c, "matte", brig_outer, lambda u, v, p, n: col_lining(p, n),
        thick=0.016, rx_scale=1.02, ry_f_scale=1.03, ry_b_scale=1.01,
        z_front_bot=-0.175, z_side_bot=-0.140, z_back_bot=-0.150,
        z_front_top=0.088, z_shoulder_top=0.118, z_armhole_top=-0.018, z_back_top=0.106,
        keel_amp=0.008, nu=44, nv=16,
    )

    # Dark steel segmented gorget collar & scalloped upper-chest lappet trim
    surf_g = add_gorget_collar(
        pb_c, "metal",
        lambda u, v, p, n: col_steel(p, n, extra=0.06 if v > 0.85 else 0.0),
        lambda u, v, p, n: col_lining(p, n),
        z_low_front=0.056, z_low_side=0.070, z_low_back=0.064,
        z_high_front=0.130, z_high_back=0.144,
        r_neck=0.104, r_shoulder_flare=0.194, thick=0.011, nu=36, nv=10,
    )
    # Rolled steel neck rim & dark-steel waist border trim
    neck_pts = [Vector(surf_g(i / 32.0, 0.96)) + Vector((0, 0, 0.004)) for i in range(32)]
    add_tube_along_curve(pb_c, "metal", neck_pts, 0.0060, col_steel, n_sides=7, closed=True, smooth=True)
    waist_pts = []
    for i in range(40):
        u = i / 40.0
        p = Vector(surf_c(u, 0.04))
        out = Vector((p.x, p.y, 0.0)).normalized()
        waist_pts.append(p + out * 0.019)
    add_tube_along_curve(pb_c, "metal", waist_pts, (0.0085, 0.0065), col_steel,
                         n_sides=8, closed=True, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)

    # Vertical center steel placket strip down front of brigandine
    plack_pts = []
    for j in range(10):
        v = 0.05 + 0.86 * (j / 9.0)
        p = Vector(surf_c(0.5, v))
        plack_pts.append(p + Vector((0.0, -0.020, 0.0)))
    add_tube_along_curve(pb_c, "metal", plack_pts, (0.010, 0.0045), col_steel,
                         closed=False, profile="strap", up_hint=Vector((1, 0, 0)), smooth=False)

        # 4 neat anatomical rows of gleaming BRASS RIVETS across crimson velvet chest & back!
    for v_row in (0.18, 0.38, 0.58, 0.76):
        # Front rows (left & right of center placket)
        for deg in (-58, -42, -28, -14, 14, 28, 42, 58):
            u = 0.5 + deg / 360.0
            p = Vector(surf_c(u, v_row))
            out = Vector((p.x, p.y, 0.0)).normalized()
            add_rivet_stud(pb_c, "metal", p + out * 0.0165, out, radius=0.0064, height=0.0052,
                           color_fn=col_brass, shape="dome", segs=6)
        # Back rows
        for deg in (-155, -135, 135, 155):
            u = (0.5 + deg / 360.0) % 1.0
            p = Vector(surf_c(u, v_row))
            out = Vector((p.x, p.y, 0.0)).normalized()
            add_rivet_stud(pb_c, "metal", p + out * 0.016, out, radius=0.0058, height=0.0046,
                           color_fn=col_brass, shape="dome", segs=6)

    # Brass rivets lining the gorget lower edge
    for k in range(12):
        u = k / 12.0
        p = Vector(surf_g(u, 0.16))
        out = Vector((p.x, p.y, 0.18)).normalized()
        add_rivet_stud(pb_c, "metal", p + out * 0.012, out, radius=0.0055, height=0.0045,
                       color_fn=col_brass, shape="dome", segs=6)

    # Crossed dark-espresso oiled-leather chest baldric + ornate brass buckle!
    baldric_front = []
    for k in range(18):
        t = k / 17.0
        theta = math.radians(46.0 - 114.0 * t)  # left shoulder (+X) down across chest to right waist (-X)
        v_s = 0.94 - 0.88 * t
        u_s = 0.5 + theta / (2.0 * math.pi)
        p = Vector(surf_c(u_s, v_s))
        out = Vector((p.x, p.y, 0.04)).normalized()
        baldric_front.append(p + out * 0.0235)
    add_tube_along_curve(pb_c, "matte", baldric_front, (0.0055, 0.020), col_leather,
                         closed=False, profile="strap", up_hint=Vector((0, -1, 0)), smooth=True)
    # Back continuation of baldric
    baldric_back = []
    for k in range(16):
        t = k / 15.0
        theta = math.radians(134.0 + 112.0 * t)
        v_s = 0.92 - 0.86 * t
        u_s = (0.5 + theta / (2.0 * math.pi)) % 1.0
        p = Vector(surf_c(u_s, v_s))
        out = Vector((p.x, p.y, 0.04)).normalized()
        baldric_back.append(p + out * 0.021)
    add_tube_along_curve(pb_c, "matte", baldric_back, (0.0050, 0.019), col_leather,
                         closed=False, profile="strap", up_hint=Vector((0, 1, 0)), smooth=True)

    # Ornate gleaming brass buckle right at upper-center chest on the baldric
    b_idx = 6
    b_pos = baldric_front[b_idx]
    b_dir = (baldric_front[b_idx + 1] - baldric_front[b_idx - 1]).normalized()
    b_norm = Vector((b_pos.x, b_pos.y, 0.0)).normalized()
    add_buckle(pb_c, "metal", b_pos + b_norm * 0.0035, b_norm, b_dir,
               width=0.046, height=0.048, bar_r=0.0046, color_fn=col_brass)
    # Brass keeper studs along baldric
    for bi in (2, 11, 14):
        bp = baldric_front[bi]
        bn = Vector((bp.x, bp.y, 0.0)).normalized()
        add_rivet_stud(pb_c, "metal", bp + bn * 0.005, bn, radius=0.0052, height=0.004,
                       color_fn=col_brass, shape="dome", segs=6)

    # --- 1B & 1C. PAULDRONS (shL & shR) ---
    pauldrons = {}
    for slot, side in (("shL", +1.0), ("shR", -1.0)):
        pb_p = PieceBuilder(f"gear_arm_valfoix_brigandine_{slot}")
        ctr = Vector((-0.025 * side, 0.0, -0.020))

        # 3 overlapping crimson-velvet brigandine shoulder cops with rolled dark-steel rims & brass rivets
        lames = [
            (-10.0, 74.0, 74.0, 0.138, 0.114, 0.116, 0.012, 0.006),
            (64.0, 102.0, 70.0, 0.132, 0.109, 0.111, 0.011, 0.009),
            (94.0, 126.0, 64.0, 0.128, 0.106, 0.108, 0.010, 0.012),
        ]
        for l_idx, (pt, pb_deg, aspan, rx, ry, rz, th, flare) in enumerate(lames):
            sf = add_pauldron_lame(
                pb_p, "matte", side, pt, pb_deg, aspan, rx, ry, rz, ctr, th,
                lambda u, v, p, n: col_crimson(p, n),
                lambda u, v, p, n: col_lining(p, n),
                lambda u, v, p, n: col_steel(p, n),
                bottom_flare=flare, crest_amp=0.005 if l_idx == 0 else 0.0, nu=20, nv=8,
            )
            # Rolled dark-steel bottom rim on every lame (+ top collar rim on top dome)
            add_pauldron_rim_tube(pb_p, "metal", sf, 0.96, side, col_steel, radius=0.0058, out_offset=th * 0.85)
            if l_idx == 0:
                add_pauldron_rim_tube(pb_p, "metal", sf, 0.04, side, col_steel, radius=0.0055, out_offset=th * 0.85)
                # Central hammered steel reinforcing spine ridge over shoulder dome
                spine_pts = []
                for j in range(10):
                    p = Vector(sf(0.5, j / 9.0))
                    out = (p - ctr).normalized()
                    spine_pts.append(p + out * (th + 0.003))
                add_tube_along_curve(pb_p, "metal", spine_pts, (0.0085, 0.0055), col_steel,
                                     closed=False, profile="diamond", up_hint=Vector((0, 1, 0)), smooth=False)
            # Brass rivet row across each velvet cop
            n_riv = 7 if l_idx == 0 else 5
            for k in range(n_riv):
                u = 0.12 + 0.76 * (k / float(n_riv - 1))
                p = Vector(sf(u, 0.54 if l_idx == 0 else 0.62))
                out = (p - ctr).normalized()
                add_rivet_stud(pb_p, "metal", p + out * th, out, radius=0.0062, height=0.0048,
                               color_fn=col_brass, shape="dome", segs=8)
                if l_idx == 0 and k % 2 == 1:
                    p2 = Vector(sf(u, 0.26))
                    out2 = (p2 - ctr).normalized()
                    add_rivet_stud(pb_p, "metal", p2 + out2 * th, out2, radius=0.0055, height=0.0044,
                                   color_fn=col_brass, shape="dome", segs=6)
        pauldrons[slot] = pb_p

    return {"chest": pb_c, **pauldrons}


# =============================================================================
# KIT 2: Silver-Thread Arcane Mantle (arm_silverweave_cloak)
# =============================================================================

def build_arm_silverweave_cloak():
    col_indigo = pal_fn("royal_indigo", grain=0.045, seed=11)
    col_lining = pal_fn("indigo_lining", grain=0.04, seed=12)
    col_silver = pal_fn("occitan_silver", grain=0.025, seed=13)
    col_em     = pal_fn("arcane_blue_em", grain=0.02, seed=14)

    # --- 2A. CHEST ---
    pb_c = PieceBuilder("gear_arm_silverweave_cloak_chest")

    # Sculpted royal-indigo shoulder mantle with pointed front V-tabard drape
    surf_m = add_shoulder_mantle(
        pb_c, "matte",
        lambda u, v, p, n: col_indigo(p, n, extra=0.08 * math.cos(u * 24.0) * (1.0 - v)),
        lambda u, v, p, n: col_lining(p, n),
        r_neck=0.104, rx_outer=0.216, ry_front=0.158, ry_back=0.146,
        z_neck=0.116, z_front_hem=-0.166, z_side_hem=-0.048, z_back_hem=-0.122,
        fold_amp=0.0075, fold_freq=10, thick=0.012, front_split_deg=0.0, nu=42, nv=12,
    )

    # Dramatic HIGH UPTURNED ROYAL-INDIGO ARCANE SCHOLAR COLLAR (open in front, soaring behind nape!)
    def collar_surf(u, v):
        # u in [0, 1] sweeps from front-right (+26 deg) around back to front-left (+334 deg)
        theta = math.radians(26.0) + u * math.radians(308.0)
        ct = math.cos(theta)
        st = math.sin(theta)
        # Height rises dramatically from +0.108 at front throat tips up to +0.156 at high rear arcane wing collar!
        rear_factor = (1.0 - ct) * 0.5  # 0 at front, 1 at back
        z_bot = 0.072 + 0.014 * rear_factor
        z_top = 0.110 + 0.045 * (rear_factor ** 0.72)
        z = z_bot + (z_top - z_bot) * v
        # Graceful outward trumpet flare as the high collar rises!
        r_in = 0.104 + 0.038 * (v ** 1.35) * (0.45 + 0.65 * rear_factor)
        return (r_in * st, -r_in * 1.03 * ct, z)

    add_thick_grid_shell(
        pb_c, "matte", collar_surf, 32, 10, 0.011,
        lambda u, v, p, n: col_indigo(p, n, extra=0.05 * v),
        lambda u, v, p, n: col_lining(p, n, extra=0.08 * v),
        lambda u, v, p, n: col_silver(p, n),
        u_closed=False, out_sign=1.0, smooth=True,
    )

    # Raised gleaming Occitan silver-wire border piping along high collar rim & mantle perimeter!
    col_rim_pts = [Vector(collar_surf(i / 30.0, 0.98)) + Vector((0, 0, 0.003)) for i in range(31)]
    add_tube_along_curve(pb_c, "metal", col_rim_pts, 0.0052, col_silver, n_sides=7, closed=False, smooth=True)
    # Second inner silver filigree wave scrolling along the upturned collar!
    col_wave_pts = []
    for i in range(31):
        u = i / 30.0
        vw = 0.56 + 0.16 * math.sin(u * math.pi * 6.0)
        p = Vector(collar_surf(u, vw))
        out = Vector((p.x, p.y, 0.0)).normalized()
        col_wave_pts.append(p + out * 0.0135)
    add_tube_along_curve(pb_c, "metal", col_wave_pts, 0.0032, col_silver, n_sides=6, closed=False, smooth=True)

    # Gleaming silver border piping along the entire shoulder mantle lower hem
    hem_pts = []
    for i in range(44):
        u = i / 44.0
        p = Vector(surf_m(u, 0.03))
        out = Vector((p.x, p.y, 0.0)).normalized()
        hem_pts.append(p + out * 0.0155)
    add_tube_along_curve(pb_c, "metal", hem_pts, 0.0055, col_silver, n_sides=7, closed=True, smooth=True)

    # Raised silver-wire arcane chevron/scrollwork arcs across chest mantle panels!
    for sgn in (-1.0, +1.0):
        arc1 = []
        arc2 = []
        for k in range(14):
            t = k / 13.0
            deg = sgn * (10.0 + 70.0 * t)
            u = 0.5 + deg / 360.0
            v1 = 0.22 + 0.34 * math.sin(t * math.pi)
            v2 = 0.52 + 0.16 * math.cos(t * math.pi * 2.0)
            p1 = Vector(surf_m(u, v1))
            p2 = Vector(surf_m(u, v2))
            o1 = Vector((p1.x, p1.y, 0.12)).normalized()
            o2 = Vector((p2.x, p2.y, 0.18)).normalized()
            arc1.append(p1 + o1 * 0.016)
            arc2.append(p2 + o2 * 0.016)
        add_tube_along_curve(pb_c, "metal", arc1, 0.0034, col_silver, n_sides=6, closed=False, smooth=True)
        add_tube_along_curve(pb_c, "metal", arc2, 0.0028, col_silver, n_sides=6, closed=False, smooth=True)

    # Signature 8-pointed Silver Star-Brooch Clasp with glowing pale-blue star-crystal at throat!
    p_brooch = Vector(surf_m(0.5, 0.72)) + Vector((0.0, -0.018, 0.0))
    add_star_brooch(pb_c, p_brooch, Vector((0.0, -0.96, 0.28)).normalized(), Vector((0, 0, 1)),
                    radius=0.042, metal_col_fn=col_silver, gem_col_fn=col_em)

    # Twin silver collarbone star-rosettes + glowing pale-blue micro-gems + draped silver chains
    for sgn in (-1.0, +1.0):
        u_ros = 0.5 + (sgn * 42.0) / 360.0
        p_ros = Vector(surf_m(u_ros, 0.74))
        n_ros = Vector((p_ros.x, p_ros.y, 0.25)).normalized()
        p_ros_out = p_ros + n_ros * 0.016
        add_gem_bezel(pb_c, p_ros_out, n_ros, Vector((0, 0, 1)), rx=0.011, ry=0.011, depth=0.007,
                      metal_col_fn=col_silver, gem_col_fn=col_em, sides=6, prongs=4)
        add_chain_catenary(pb_c, "metal", p_brooch + Vector((sgn * 0.025, -0.004, 0.0)), p_ros_out,
                           sag=0.024, n_links=7, link_len=0.013, link_w=0.008, wire_r=0.0019,
                           outward_push=0.010, outward_dir=Vector((sgn * 0.3, -1.0, 0.0)), color_fn=col_silver)

    # --- 2B. CAPE ---
    pb_k = PieceBuilder("gear_arm_silverweave_cloak_cape")

    def cape_outer(u, v, pos, norm):
        s = abs(u * 2.0 - 1.0)
        # Subtle brighter silver-blue sheen along hem border zone
        hem_glow = 0.14 if (v > 0.90 or s > 0.91) else 0.0
        return col_indigo(pos, norm, extra=hem_glow)

    surf_k = add_cape_base(
        pb_k, "matte", cape_outer, lambda u, v, p, n: col_lining(p, n),
        edge_col_fn=lambda u, v, p, n: col_silver(p, n),
        w_top=0.20, w_bot=0.365, length=0.90, z_top=0.035,
        y_top=0.054, y_bot=0.278, n_folds=3.5, fold_amp=0.022,
        thick=0.012, scallop_amp=0.024, scallop_freq=3.0, nu=34, nv=20,
    )
    add_cape_border_piping(pb_k, "metal", surf_k, col_silver, radius=0.0075, out_y=0.013, hem_v=0.985)
    # Second inner silver thread parallel hem band
    add_cape_border_piping(pb_k, "metal", surf_k, col_silver, radius=0.0042, out_y=0.0135,
                           include_sides=False, include_hem=True, hem_v=0.915)

    # Subtle glowing pale-blue star-stitch diamond points along the arcane hem!
    for u_st in (0.18, 0.34, 0.50, 0.66, 0.82):
        p_st = Vector(surf_k(u_st, 0.95)) + Vector((0.0, 0.015, 0.0))
        add_gem_bezel(pb_k, p_st, Vector((0.0, 1.0, 0.08)).normalized(), Vector((0, 0, 1)),
                      rx=0.011, ry=0.014, depth=0.006, metal_col_fn=col_silver, gem_col_fn=col_em,
                      sides=4, prongs=4)

    return {"chest": pb_c, "cape": pb_k}


# =============================================================================
# KIT 3: Wolf-Alpha Pelt Cloak (arm_bearhide_hauberk)
# =============================================================================

def build_arm_bearhide_hauberk():
    col_wdark  = pal_fn("wolf_dark", grain=0.06, seed=21)
    col_wmid   = pal_fn("wolf_mid", grain=0.06, seed=22)
    col_hide   = pal_fn("wolf_hide_back", grain=0.05, seed=23)
    col_iron   = pal_fn("wrought_iron", grain=0.05, seed=24)
    col_leath  = pal_fn("espresso_leather", grain=0.05, seed=25)

    root_rgb = PAL["wolf_dark"][0]
    mid_rgb  = PAL["wolf_mid"][0]
    tip_rgb  = PAL["wolf_silver_tip"][0]

    # --- 3A. CHEST ---
    pb_c = PieceBuilder("gear_arm_bearhide_hauberk_chest")

    # Thick sculpted alpha-wolf fur base pelt mantle across shoulders & collarbone
    def pelt_outer(u, v, pos, norm):
        theta = (u - 0.5) * 2.0 * math.pi
        # Darker dorsal mane across upper back & collar, frosted silver-grey tips toward edges
        tip_t = clamp01(1.0 - v * 1.05 + 0.18 * abs(math.sin(theta * 9.0)))
        base = lerp_rgb(root_rgb, lerp_rgb(mid_rgb, tip_rgb, 0.65), tip_t)
        return painter_shade(base, pos, norm, grain=0.07, grad_z=0.04, seed=26)

    surf_m = add_shoulder_mantle(
        pb_c, "matte", pelt_outer, lambda u, v, p, n: col_hide(p, n),
        r_neck=0.103, rx_outer=0.206, ry_front=0.152, ry_back=0.142,
        z_neck=0.134, z_front_hem=-0.062, z_side_hem=-0.048, z_back_hem=-0.102,
        fold_amp=0.009, fold_freq=12, thick=0.015, front_split_deg=14.0, nu=36, nv=10,
    )

    # 3 Shingled cascading tiers of individually sculpted jagged wolf-fur tufts!
    tuft_idx = 0
    for tier_v, n_tufts, t_len, t_wid, t_thk, droop in [
        (0.84, 18, 0.068, 0.040, 0.020, 0.016),
        (0.50, 22, 0.082, 0.042, 0.021, 0.024),
        (0.16, 24, 0.090, 0.040, 0.019, 0.028),
    ]:
        for k in range(n_tufts):
            tuft_idx += 1
            u = 0.03 + 0.94 * (k / float(max(1, n_tufts - 1)))
            p = Vector(surf_m(u, tier_v))
            out = Vector((p.x, p.y, 0.25 if tier_v > 0.6 else 0.08)).normalized()
            jitter_a = (hash_f(tuft_idx, 1) - 0.5) * 0.28
            j_len = t_len * (0.86 + 0.26 * hash_f(tuft_idx, 2))
            j_wid = t_wid * (0.86 + 0.24 * hash_f(tuft_idx, 3))
            # Hang downward & slightly outward from shoulder contour
            side_t = Vector((-out.y, out.x, 0.0)).normalized()
            hang_dir = (Vector((0.0, 0.0, -1.0)) + out * 0.24 + side_t * jitter_a).normalized()
            # Keep tufts cleanly inside canonical chest bounds!
            base_pt = p + out * 0.010
            if abs(base_pt.x) > 0.210:
                base_pt.x = math.copysign(0.210, base_pt.x)
            if base_pt.y < -0.168:
                base_pt.y = -0.168
            if base_pt.y > 0.152:
                base_pt.y = 0.152
            # Frost-silver alpha-mane highlight more prominent on shoulders & upper tier
            tip_c = tip_rgb if (hash_f(tuft_idx, 4) > 0.25) else mid_rgb
            add_fur_tuft(
                pb_c, "matte", base_pt, hang_dir, out,
                length=j_len, width=j_wid, thick=t_thk, droop=droop,
                root_col=root_rgb, mid_col=mid_rgb, tip_col=tip_c, seed=tuft_idx,
            )

    # Rugged boiled-leather X-harness chest straps anchoring the alpha pelt!
    for sgn in (-1.0, +1.0):
        s_pts = []
        for j in range(14):
            t = j / 13.0
            theta = math.radians(sgn * (54.0 - 110.0 * t))
            z = 0.085 - 0.245 * t
            x, y = torso_xy(theta, z, rx_scale=1.08, ry_f_scale=1.10)
            s_pts.append(Vector((x, y - 0.008, z)))
        add_tube_along_curve(pb_c, "matte", s_pts, (0.0055, 0.017), col_leath,
                             closed=False, profile="strap", up_hint=Vector((0, -1, 0)), smooth=True)
        # Iron strap rivet studs
        for si in (3, 9, 12):
            sp = s_pts[si]
            sn = Vector((sp.x, sp.y, 0.0)).normalized()
            add_rivet_stud(pb_c, "metal", sp + sn * 0.004, sn, radius=0.0055, height=0.0042,
                           color_fn=col_iron, shape="dome", segs=6)

    # Signature Wrought-Iron Wolf-Fang Clasp Medallion at center chest!
    clasp_c = Vector((0.0, -0.172, 0.025))
    clasp_n = Vector((0.0, -1.0, 0.08)).normalized()
    # Heavy hammered wrought-iron ring
    ring_pts = [
        clasp_c + Vector((math.cos(a) * 0.028, 0.0, math.sin(a) * 0.028))
        for a in (2.0 * math.pi * k / 14 for k in range(14))
    ]
    add_tube_along_curve(pb_c, "metal", ring_pts, 0.0058, col_iron, n_sides=7, closed=True, up_hint=clasp_n, smooth=False)
    add_rivet_stud(pb_c, "metal", clasp_c + clasp_n * 0.004, clasp_n, radius=0.013, height=0.009,
                   color_fn=col_iron, shape="rose", segs=8)
    # Twin curved ivory alpha-wolf fangs mounted in forged-iron collar sockets flanking the clasp!
    for sgn in (-1.0, +1.0):
        f_base = clasp_c + Vector((sgn * 0.022, -0.002, -0.002))
        add_box_oriented(pb_c, "metal", f_base, Vector((sgn, 0, 0)), Vector((0, 0, -1)), clasp_n,
                         0.011, 0.010, 0.009, col_iron, bevel_frac=0.2, smooth=False)
        add_wolf_fang(
            pb_c, "matte", f_base + Vector((sgn * 0.004, -0.003, -0.006)),
            Vector((sgn * 0.42, -0.22, -0.88)), Vector((-sgn * 0.75, -0.35, 0.25)),
            length=0.062, base_r=0.0090, root_col=PAL["wolf_fang"][1], tip_col=PAL["wolf_fang"][2],
        )

    # --- 3B. CAPE ---
    pb_k = PieceBuilder("gear_arm_bearhide_hauberk_cape")

    def fur_cape_outer(u, v, pos, norm):
        s = abs(u * 2.0 - 1.0)
        # Authentic alpha-wolf dorsal stripe: deep charcoal down center back (s<0.3), grizzled silver-grey flanks!
        dorsal = math.exp(-((s / 0.34) ** 2.0))
        flank_c = lerp_rgb(mid_rgb, tip_rgb, 0.45 + 0.35 * v)
        base = lerp_rgb(flank_c, root_rgb, dorsal * 0.85)
        return painter_shade(base, pos, norm, grain=0.08, grad_z=0.04, seed=29)

    surf_k = add_cape_base(
        pb_k, "matte", fur_cape_outer, lambda u, v, p, n: col_hide(p, n),
        w_top=0.205, w_bot=0.352, length=0.84, z_top=0.036,
        y_top=0.056, y_bot=0.275, n_folds=2.5, fold_amp=0.019,
        thick=0.018, jagged_seed=7, jagged_amp=0.034, nu=32, nv=18,
    )

    # Shaggy upper back wolf-mane ruff + rugged jagged fur-tuft lower hem!
    c_idx = 100
    for tier_v, n_t, t_len, t_wid, t_thk in [
        (0.08, 13, 0.115, 0.048, 0.024),
        (0.24, 15, 0.105, 0.046, 0.022),
        (0.92, 17, 0.105, 0.048, 0.022),
    ]:
        for k in range(n_t):
            c_idx += 1
            u = 0.04 + 0.92 * (k / float(max(1, n_t - 1)))
            s = abs(u * 2.0 - 1.0)
            p = Vector(surf_k(u, tier_v)) + Vector((0.0, 0.017, 0.0))
            j_len = t_len * (0.80 + 0.38 * hash_f(c_idx, 1))
            j_ang = (hash_f(c_idx, 2) - 0.5) * 0.25
            d_vec = Vector((j_ang, 0.22, -0.96)).normalized()
            n_vec = Vector((0.0, 1.0, 0.15)).normalized()
            r_c = root_rgb if s < 0.38 else lerp_rgb(root_rgb, mid_rgb, 0.5)
            t_c = mid_rgb if s < 0.28 else tip_rgb
            add_fur_tuft(
                pb_k, "matte", p, d_vec, n_vec,
                length=j_len, width=t_wid, thick=t_thk, droop=0.022,
                root_col=r_c, mid_col=mid_rgb, tip_col=t_c, seed=c_idx,
            )

    # Wrought-iron shoulder clasp toggle rings anchoring top corners of the pelt cloak
    for u_c in (0.12, 0.88):
        pc = Vector(surf_k(u_c, 0.04)) + Vector((0.0, 0.018, 0.0))
        add_rivet_stud(pb_k, "metal", pc, Vector((0, 1, 0.2)).normalized(), radius=0.014, height=0.009,
                       color_fn=col_iron, shape="rose", segs=8)

    return {"chest": pb_c, "cape": pb_k}


# =============================================================================
# KIT 4: Château Castellan Plate (arm_sentinel_plate — FLAGSHIP RELIC ARMOR!)
# =============================================================================

def build_arm_sentinel_plate():
    col_steel  = pal_fn("mirror_steel", grain=0.025, seed=31)
    col_gold   = pal_fn("occitan_gold", grain=0.025, seed=32)
    col_red    = pal_fn("castellan_red", grain=0.045, seed=33)
    col_lining = pal_fn("castellan_lining", grain=0.04, seed=34)
    col_amber  = pal_fn("hearth_amber_em", grain=0.02, seed=35)

    # --- 4A. CHEST ---
    pb_c = PieceBuilder("gear_arm_sentinel_plate_chest")

    # Regal mirror-steel fluted breastplate shell
    surf_c, _ = add_cuirass_shell(
        pb_c, "metal",
        lambda u, v, p, n: col_steel(p, n, extra=0.06 * math.cos((u - 0.5) * 32.0) * math.sin(v * math.pi)),
        lambda u, v, p, n: col_lining(p, n),
        edge_col_fn=lambda u, v, p, n: col_gold(p, n),
        thick=0.015, rx_scale=1.03, ry_f_scale=1.01, ry_b_scale=1.01,
        z_front_bot=-0.172, z_side_bot=-0.138, z_back_bot=-0.148,
        z_front_top=0.090, z_shoulder_top=0.122, z_armhole_top=-0.018, z_back_top=0.108,
        keel_amp=0.013, flute_count=7, flute_amp=0.0042, nu=40, nv=14,
    )

    # Regal fluted mirror-steel gorget with burnished-gold upper & lower rolled rims
    surf_g = add_gorget_collar(
        pb_c, "metal",
        lambda u, v, p, n: col_gold(p, n) if (v < 0.14 or v > 0.86) else col_steel(p, n),
        lambda u, v, p, n: col_lining(p, n),
        z_low_front=0.058, z_low_side=0.076, z_low_back=0.068,
        z_high_front=0.136, z_high_back=0.152,
        r_neck=0.104, r_shoulder_flare=0.205, thick=0.012, flutes=12, nu=40, nv=10,
    )
    # Burnished-gold rolled rim beads along gorget top, gorget bottom, and breastplate V-waist hem!
    for v_g, rad in ((0.96, 0.0062), (0.04, 0.0058)):
        g_pts = [Vector(surf_g(i / 36.0, v_g)) + Vector((0, 0, 0.003 if v_g > 0.5 else -0.001)) for i in range(36)]
        add_tube_along_curve(pb_c, "metal", g_pts, rad, col_gold, n_sides=7, closed=True, smooth=True)
    hem_pts = []
    for i in range(44):
        p = Vector(surf_c(i / 44.0, 0.03))
        out = Vector((p.x, p.y, 0.0)).normalized()
        hem_pts.append(p + out * 0.019)
    add_tube_along_curve(pb_c, "metal", hem_pts, 0.0072, col_gold, n_sides=8, closed=True, smooth=True)

    # Subtle crimson velvet gambeson trim peeking beneath lower hem
    velvet_pts = [Vector(surf_c(i / 36.0, 0.01)) + Vector((0, 0, -0.006)) for i in range(36)]
    add_tube_along_curve(pb_c, "matte", velvet_pts, 0.008, col_red, n_sides=6, closed=True, smooth=True)

    # Sculpted overlapping golden-trimmed heraldic breastplate plackart crest & winged chest relief!
    for sgn in (-1.0, +1.0):
        # Sweeping golden winged chevron ribs framing the center hearth emblem
        for rib_i, (v_start, v_end, deg_end, rad) in enumerate([
            (0.46, 0.78, 56.0, 0.0058),
            (0.36, 0.62, 46.0, 0.0046),
            (0.24, 0.44, 34.0, 0.0040),
        ]):
            w_pts = []
            for k in range(12):
                t = k / 11.0
                deg = sgn * (6.0 + deg_end * t)
                v_w = v_start + (v_end - v_start) * (t ** 0.85) + 0.04 * math.sin(t * math.pi)
                u_w = 0.5 + deg / 360.0
                p = Vector(surf_c(u_w, v_w))
                out = Vector((p.x, p.y, 0.0)).normalized()
                w_pts.append(p + out * 0.022)
            add_tube_along_curve(pb_c, "metal", w_pts, rad, col_gold, n_sides=6, closed=False,
                                 profile="diamond", smooth=False)

        # Gold border piping framing the curved armhole edges
        ah_pts = []
        for k in range(12):
            t = k / 11.0
            deg = sgn * (48.0 + 48.0 * t)
            u_a = 0.5 + deg / 360.0
            p = Vector(surf_c(u_a, 0.94))
            out = Vector((p.x, p.y, 0.1)).normalized()
            ah_pts.append(p + out * 0.017)
        add_tube_along_curve(pb_c, "metal", ah_pts, 0.0055, col_gold, n_sides=6, closed=False, smooth=True)

    # Central glowing warm-amber Seven-Hearths Emblem set in ornate golden reliquary crest!
    p_em = Vector(surf_c(0.5, 0.56)) + Vector((0.0, -0.023, 0.0))
    n_em = Vector((0.0, -1.0, 0.08)).normalized()
    add_gem_bezel(
        pb_c, p_em, n_em, Vector((0, 0, 1)),
        rx=0.026, ry=0.032, depth=0.013,
        metal_col_fn=col_gold, gem_col_fn=col_amber, sides=8, prongs=4,
    )
    # Golden vertical heraldic keel spine running down from hearth emblem to V-point
    keel_pts = [Vector(surf_c(0.5, 0.06 + 0.36 * (k / 7.0))) + Vector((0.0, -0.022, 0.0)) for k in range(8)]
    add_tube_along_curve(pb_c, "metal", keel_pts, 0.0058, col_gold, n_sides=4, closed=False, profile="diamond", smooth=False)

    # Gilded chest chains draping from twin golden shoulder-rosette bosses to the central hearth medallion!
    for sgn in (-1.0, +1.0):
        u_b = 0.5 + (sgn * 44.0) / 360.0
        p_b = Vector(surf_c(u_b, 0.84))
        n_b = Vector((p_b.x, p_b.y, 0.16)).normalized()
        p_boss = p_b + n_b * 0.020
        add_gem_bezel(pb_c, p_boss, n_b, Vector((0, 0, 1)), rx=0.012, ry=0.012, depth=0.008,
                      metal_col_fn=col_gold, gem_col_fn=col_amber, sides=6, prongs=4)
        # Double gilded catenary swags
        add_chain_catenary(
            pb_c, "metal", p_em + Vector((sgn * 0.024, -0.004, 0.004)), p_boss,
            sag=0.028, n_links=9, link_len=0.015, link_w=0.009, wire_r=0.0023,
            outward_push=0.011, outward_dir=Vector((sgn * 0.25, -1.0, 0.0)), color_fn=col_gold,
        )
        add_chain_catenary(
            pb_c, "metal", p_em + Vector((sgn * 0.020, -0.004, -0.014)), p_boss + Vector((0, 0, -0.008)),
            sag=0.044, n_links=10, link_len=0.014, link_w=0.0085, wire_r=0.0021,
            outward_push=0.013, outward_dir=Vector((sgn * 0.25, -1.0, 0.0)), color_fn=col_gold,
        )

    # --- 4B & 4C. HEROIC OVERSIZED 3-LAME PAULDRONS + WINGED HAUTE-PIECE (shL & shR) ---
    pauldrons = {}
    for slot, side in (("shL", +1.0), ("shR", -1.0)):
        pb_p = PieceBuilder(f"gear_arm_sentinel_plate_{slot}")
        ctr = Vector((-0.024 * side, 0.0, -0.018))

        lames = [
            (-14.0, 72.0, 78.0, 0.156, 0.128, 0.126, 0.013, 0.008, 5),
            (62.0, 102.0, 74.0, 0.148, 0.122, 0.120, 0.012, 0.012, 4),
            (92.0, 128.0, 68.0, 0.142, 0.116, 0.115, 0.011, 0.016, 3),
        ]
        for l_idx, (pt, pb_deg, aspan, rx, ry, rz, th, flare, nfl) in enumerate(lames):
            sf = add_pauldron_lame(
                pb_p, "metal", side, pt, pb_deg, aspan, rx, ry, rz, ctr, th,
                lambda u, v, p, n: col_steel(p, n, extra=0.05 * math.sin(v * math.pi)),
                lambda u, v, p, n: col_lining(p, n),
                lambda u, v, p, n: col_gold(p, n),
                flute_count=nfl, flute_amp=0.005, bottom_flare=flare,
                crest_amp=0.012 if l_idx == 0 else 0.005, nu=24, nv=10,
            )
            # Raised gleaming burnished-gold rim trims on every lame!
            add_pauldron_rim_tube(pb_p, "metal", sf, 0.96, side, col_gold, radius=0.0068, out_offset=th * 0.85)
            if l_idx == 0:
                add_pauldron_rim_tube(pb_p, "metal", sf, 0.04, side, col_gold, radius=0.0062, out_offset=th * 0.85)
            # Raised burnished-gold central crest ridge running down all 3 lames
            ridge_pts = []
            for j in range(9):
                p = Vector(sf(0.5, j / 8.0))
                out = (p - ctr).normalized()
                ridge_pts.append(p + out * (th + 0.0055))
            add_tube_along_curve(pb_p, "metal", ridge_pts, (0.0095, 0.0060), col_gold,
                                 closed=False, profile="diamond", up_hint=Vector((0, 1, 0)), smooth=False)
            # Burnished-gold pyramid rivets along every lame
            n_riv = 7 if l_idx == 0 else 5
            for k in range(n_riv):
                u = 0.12 + 0.76 * (k / float(n_riv - 1))
                if abs(u - 0.5) < 0.08:
                    continue
                p = Vector(sf(u, 0.76))
                out = (p - ctr).normalized()
                add_rivet_stud(pb_p, "metal", p + out * th, out, radius=0.0064, height=0.0055,
                               color_fn=col_gold, shape="pyramid")

        # Iconic WINGED HAUTE-PIECE NECK GUARD rising heroically on inner shoulder side!
        def haute_surf(u, v):
            # u in [0,1] wraps front (-Y) to back (+Y) along the inner ridge; v=0 base embedded in dome, v=1 soaring wing!
            s = u * 2.0 - 1.0  # -1 front, +1 back
            wing_h = 0.062 * math.cos(s * math.pi * 0.45) + 0.014 * math.cos(s * math.pi * 1.5)
            z = 0.088 + wing_h * v
            x = side * (-0.042 + 0.008 * v + 0.022 * (s * s))
            y = s * (0.088 + 0.014 * v)
            return (x, y, z)

        add_thick_grid_shell(
            pb_p, "metal", haute_surf, 16, 8, 0.010,
            lambda u, v, p, n: col_gold(p, n) if v > 0.78 else col_steel(p, n),
            lambda u, v, p, n: col_steel(p, n),
            lambda u, v, p, n: col_gold(p, n),
            u_closed=False, out_sign=-side, smooth=True,
        )
        # Rolled burnished-gold upper crest edge on the haute-piece wing
        hp_rim = [Vector(haute_surf(i / 14.0, 0.98)) + Vector((side * -0.005, 0.0, 0.003)) for i in range(15)]
        add_tube_along_curve(pb_p, "metal", hp_rim, 0.0058, col_gold, n_sides=7, closed=False, smooth=True)

        # Crimson leather interior strapping band tucked cleanly inside bottom lame
        in_strap = [
            ctr + Vector((side * 0.105 * math.cos(a), 0.088 * math.sin(a), -0.055))
            for a in (math.radians(-58.0 + 116.0 * k / 10.0) for k in range(11))
        ]
        add_tube_along_curve(pb_p, "matte", in_strap, (0.014, 0.004), col_red,
                             closed=False, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)

        pauldrons[slot] = pb_p

    # --- 4D. NOBLE DEEP-CRIMSON CASTELLAN BATTLE CLOAK ---
    pb_k = PieceBuilder("gear_arm_sentinel_plate_cape")

    def cast_cape_outer(u, v, pos, norm):
        s = abs(u * 2.0 - 1.0)
        # Subtle deeper imperial shading in fold valleys, rich scarlet-crimson on crests
        return col_red(pos, norm, extra=0.06 if (v > 0.88 or s > 0.88) else 0.0)

    surf_k = add_cape_base(
        pb_k, "matte", cast_cape_outer, lambda u, v, p, n: col_lining(p, n),
        edge_col_fn=lambda u, v, p, n: col_gold(p, n),
        w_top=0.208, w_bot=0.375, length=0.91, z_top=0.036,
        y_top=0.054, y_bot=0.282, n_folds=3.5, fold_amp=0.024,
        thick=0.013, scallop_amp=0.018, scallop_freq=2.0, nu=34, nv=20,
    )
    # Wide golden Occitan trim borders along sides & double gold bar along lower hem!
    add_cape_border_piping(pb_k, "metal", surf_k, col_gold, radius=0.0095, out_y=0.014, hem_v=0.985)
    add_cape_border_piping(pb_k, "metal", surf_k, col_gold, radius=0.0055, out_y=0.0145,
                           include_sides=False, include_hem=True, hem_v=0.910)

    # Embossed Gold Occitan Cross / Sunburst Hem Crest near bottom center of cloak!
    p_crest = Vector(surf_k(0.5, 0.82)) + Vector((0.0, 0.017, 0.0))
    n_crest = Vector((0.0, 1.0, 0.14)).normalized()
    add_cross_pendant(pb_k, "metal", p_crest, n_crest, Vector((0, 0, 1)),
                      height=0.145, width=0.125, arm_w=0.018, thick=0.0085, color_fn=col_gold)
    # 12 golden Occitan sunburst dots around the embossed cross arms
    for k in range(12):
        a = 2.0 * math.pi * k / 12.0
        pr = p_crest + Vector((math.cos(a) * 0.072, 0.002, math.sin(a) * 0.072))
        add_rivet_stud(pb_k, "metal", pr, n_crest, radius=0.0075, height=0.006, color_fn=col_gold, shape="dome", segs=6)
    # Twin gilded shoulder clasp bosses at top corners of the Castellan cloak
    for u_cl in (0.10, 0.90):
        pc = Vector(surf_k(u_cl, 0.04)) + Vector((0.0, 0.015, 0.0))
        add_rivet_stud(pb_k, "metal", pc, Vector((0, 1, 0.25)).normalized(),
                       radius=0.018, height=0.011, color_fn=col_gold, shape="rose", segs=8)

    # --- 4E. CASTELLAN STEEL-AND-GOLD LAUREL/BATTLEMENT BROW CORONET CREST (head) ---
    pb_h = PieceBuilder("gear_arm_sentinel_plate_head")

    def crown_surf(u, v):
        theta = (u - 0.5) * 2.0 * math.pi  # theta=0 is FRONT BROW (-Y)
        ct = math.cos(theta)
        st = math.sin(theta)
        # Spacious open oval ring encircling any hero's helm/hood/head cleanly!
        rx_in = 0.123
        ry_in = 0.131
        # Lower edge dips gracefully into a regal brow V-point at front (theta=0)
        z_bot = 0.004 - 0.013 * (max(0.0, ct) ** 2.6)
        # Upper edge: stepped castle battlement crenelations rising into a soaring central brow spire!
        crenel = 0.013 * (1.0 if math.cos(theta * 8.0) > 0.12 else 0.0)
        brow_arch = 0.054 * (max(0.0, ct) ** 4.2) + 0.018 * (max(0.0, ct) ** 1.5)
        z_top = 0.042 + crenel + brow_arch
        z = z_bot + (z_top - z_bot) * v
        # Slight majestic outward flare toward top of battlements
        flare = 1.0 + 0.065 * (v ** 1.4)
        return (rx_in * flare * st, -ry_in * flare * ct, z)

    add_thick_grid_shell(
        pb_h, "metal", crown_surf, 48, 8, 0.010,
        lambda u, v, p, n: col_gold(p, n) if (v < 0.18 or v > 0.78) else col_steel(p, n),
        lambda u, v, p, n: col_steel(p, n),
        lambda u, v, p, n: col_gold(p, n),
        u_closed=True, out_sign=1.0, smooth=False,
    )
    # Rolled burnished-gold base circlet bead + crimson velvet inner cushioning strip!
    bot_pts = [Vector(crown_surf(i / 40.0, 0.05)) for i in range(40)]
    bot_out = [p + Vector((p.x, p.y, 0.0)).normalized() * 0.011 for p in bot_pts]
    add_tube_along_curve(pb_h, "metal", bot_out, 0.0052, col_gold, n_sides=7, closed=True, smooth=True)
    cushion_pts = [p + Vector((0, 0, -0.002)) + Vector((p.x, p.y, 0.0)).normalized() * 0.003 for p in bot_pts]
    add_tube_along_curve(pb_h, "matte", cushion_pts, 0.0055, col_red, n_sides=6, closed=True, smooth=True)

    # Swept golden laurel-wreath leaves wrapping gracefully from front brow back along both temples!
    for sgn in (-1.0, +1.0):
        for leaf_i in range(6):
            t = (leaf_i + 0.5) / 6.0
            deg = sgn * (16.0 + 78.0 * t)
            th = math.radians(deg)
            u_l = 0.5 + deg / 360.0
            p_base = Vector(crown_surf(u_l, 0.45))
            out = Vector((p_base.x, p_base.y, 0.0)).normalized()
            tang = Vector((sgn * math.cos(th), sgn * math.sin(th), 0.35)).normalized()
            p0 = p_base + out * 0.012
            p1 = p0 + tang * 0.022 + out * 0.007 + Vector((0, 0, 0.010))
            p2 = p1 + tang * 0.018 + Vector((0, 0, 0.006))
            add_tube_along_curve(
                pb_h, "metal", [p0, p1, p2],
                lambda s_t: (0.0032, 0.0088 * math.sin(s_t * math.pi * 0.85 + 0.25)),
                col_gold, closed=False, profile="diamond", up_hint=out, smooth=False,
            )

    # Glowing warm-amber brow hearth-gem set right at the center front Castellan spire!
    p_brow = Vector(crown_surf(0.5, 0.48)) + Vector((0.0, -0.013, 0.0))
    add_gem_bezel(
        pb_h, p_brow, Vector((0.0, -1.0, 0.12)).normalized(), Vector((0, 0, 1)),
        rx=0.015, ry=0.020, depth=0.010,
        metal_col_fn=col_gold, gem_col_fn=col_amber, sides=6, prongs=4,
    )

    return {"chest": pb_c, **pauldrons, "cape": pb_k, "head": pb_h}


# =============================================================================
# KIT 5: Fluted Half-Plate (arm_fluted_cuirass — Knight Starter)
# =============================================================================

def build_arm_fluted_cuirass():
    col_steel = pal_fn("weathered_steel", grain=0.05, seed=41)
    col_mail  = pal_fn("mail_iron", grain=0.08, seed=42)
    col_leath = pal_fn("espresso_leather", grain=0.05, seed=43)
    col_iron  = pal_fn("wrought_iron", grain=0.05, seed=44)

    # --- 5A. CHEST ---
    pb_c = PieceBuilder("gear_arm_fluted_cuirass_chest")

    # Battle-worn fluted steel half-plate breastplate with crisp Maximilian-style fan flutes
    surf_c, _ = add_cuirass_shell(
        pb_c, "metal",
        lambda u, v, p, n: col_steel(p, n, extra=0.07 * math.cos((u - 0.5) * 36.0) * math.sin(v * math.pi)),
        lambda u, v, p, n: col_iron(p, n),
        thick=0.015, rx_scale=1.01, ry_f_scale=1.02, ry_b_scale=1.00,
        z_front_bot=-0.170, z_side_bot=-0.138, z_back_bot=-0.148,
        z_front_top=0.088, z_shoulder_top=0.118, z_armhole_top=-0.022, z_back_top=0.108,
        keel_amp=0.012, flute_count=9, flute_amp=0.0048, nu=48, nv=16,
    )

    # Weathered steel gorget over textured chainmail collar band
    surf_g = add_gorget_collar(
        pb_c, "metal",
        lambda u, v, p, n: col_mail(p, n, extra=0.08 * math.sin(u * 90.0)) if v < 0.22 else col_steel(p, n),
        lambda u, v, p, n: col_iron(p, n),
        z_low_front=0.058, z_low_side=0.074, z_low_back=0.066,
        z_high_front=0.128, z_high_back=0.140,
        r_neck=0.105, r_shoulder_flare=0.190, thick=0.011, flutes=10, nu=36, nv=10,
    )
    # Rolled steel neck rim & lower hem trim
    n_pts = [Vector(surf_g(i / 32.0, 0.96)) + Vector((0, 0, 0.003)) for i in range(32)]
    add_tube_along_curve(pb_c, "metal", n_pts, 0.0055, col_steel, n_sides=7, closed=True, smooth=True)
    h_pts = [Vector(surf_c(i / 40.0, 0.04)) + Vector((surf_c(i / 40.0, 0.04)[0], surf_c(i / 40.0, 0.04)[1], 0)).normalized() * 0.017
             for i in range(40)]
    add_tube_along_curve(pb_c, "metal", h_pts, 0.0062, col_iron, n_sides=7, closed=True, smooth=True)

    # Dark-brown oiled leather shoulder harness straps & iron waist belt with buckles
    for sgn in (-1.0, +1.0):
        st_pts = []
        for k in range(10):
            t = k / 9.0
            deg = sgn * (42.0 + 96.0 * t)
            u_s = (0.5 + deg / 360.0) % 1.0
            z = 0.095 + 0.036 * math.sin(t * math.pi)
            x, y = torso_xy(math.radians(deg), z, rx_scale=1.02, ry_f_scale=1.04)
            st_pts.append(Vector((x, y, z)) + Vector((x, y, 0.35)).normalized() * 0.018)
        add_tube_along_curve(pb_c, "matte", st_pts, (0.0045, 0.016), col_leath,
                             closed=False, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)
        # Iron rivets at breastplate chest corners
        for deg_r in (sgn * 34.0, sgn * 52.0):
            pr = Vector(surf_c(0.5 + deg_r / 360.0, 0.78))
            nr = Vector((pr.x, pr.y, 0.0)).normalized()
            add_rivet_stud(pb_c, "metal", pr + nr * 0.016, nr, radius=0.0055, height=0.0044,
                           color_fn=col_iron, shape="dome", segs=6)

    # Worn brown leather waist strap & iron center buckle
    wb_pts = []
    for i in range(40):
        p = Vector(surf_c(i / 40.0, 0.14))
        out = Vector((p.x, p.y, 0.0)).normalized()
        wb_pts.append(p + out * 0.020)
    add_tube_along_curve(pb_c, "matte", wb_pts, (0.015, 0.005), col_leath,
                         closed=True, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)
    pb_front = Vector(surf_c(0.5, 0.14)) + Vector((0.0, -0.024, 0.0))
    add_buckle(pb_c, "metal", pb_front, Vector((0, -1, 0)), Vector((1, 0, 0)),
               width=0.034, height=0.036, bar_r=0.0038, color_fn=col_iron)

    # --- 5B & 5C. FLUTED DARK-STEEL PAULDRONS (shL & shR) ---
    pauldrons = {}
    for slot, side in (("shL", +1.0), ("shR", -1.0)):
        pb_p = PieceBuilder(f"gear_arm_fluted_cuirass_{slot}")
        ctr = Vector((-0.024 * side, 0.0, -0.020))

        lames = [
            (-8.0, 78.0, 72.0, 0.136, 0.110, 0.112, 0.012, 0.006, 6),
            (68.0, 114.0, 66.0, 0.130, 0.106, 0.108, 0.011, 0.011, 5),
        ]
        for l_idx, (pt, pb_deg, aspan, rx, ry, rz, th, flare, nfl) in enumerate(lames):
            sf = add_pauldron_lame(
                pb_p, "metal", side, pt, pb_deg, aspan, rx, ry, rz, ctr, th,
                lambda u, v, p, n: col_steel(p, n),
                lambda u, v, p, n: col_iron(p, n),
                flute_count=nfl, flute_amp=0.0046, bottom_flare=flare,
                crest_amp=0.006 if l_idx == 0 else 0.0, nu=22, nv=9,
            )
            add_pauldron_rim_tube(pb_p, "metal", sf, 0.96, side, col_iron, radius=0.0052, out_offset=th * 0.85)
            if l_idx == 0:
                add_pauldron_rim_tube(pb_p, "metal", sf, 0.04, side, col_iron, radius=0.0048, out_offset=th * 0.85)
            for k in range(5):
                u = 0.14 + 0.72 * (k / 4.0)
                p = Vector(sf(u, 0.78))
                out = (p - ctr).normalized()
                add_rivet_stud(pb_p, "metal", p + out * th, out, radius=0.0052, height=0.0042,
                               color_fn=col_iron, shape="dome", segs=6)

        # Leather under-strap
        ls_pts = [
            ctr + Vector((side * 0.098 * math.cos(a), 0.080 * math.sin(a), -0.048))
            for a in (math.radians(-52.0 + 104.0 * k / 8.0) for k in range(9))
        ]
        add_tube_along_curve(pb_p, "matte", ls_pts, (0.013, 0.004), col_leath,
                             closed=False, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)
        pauldrons[slot] = pb_p

    return {"chest": pb_c, **pauldrons}


# =============================================================================
# KIT 6: Indigo Scholar Mantle (arm_indigo_mantle — Mage Starter)
# =============================================================================

def build_arm_indigo_mantle():
    col_navy   = pal_fn("navy_wool", grain=0.055, seed=51)
    col_lining = pal_fn("navy_lining", grain=0.045, seed=52)
    col_copper = pal_fn("copper_gold", grain=0.03, seed=53)

    # --- 6A. CHEST ---
    pb_c = PieceBuilder("gear_arm_indigo_mantle_chest")

    # Heavy navy-wool scholar shoulder mantle with split front lapels
    surf_m = add_shoulder_mantle(
        pb_c, "matte",
        lambda u, v, p, n: col_navy(p, n, extra=0.06 * math.cos(u * 20.0) * (1.0 - v)),
        lambda u, v, p, n: col_lining(p, n),
        r_neck=0.105, rx_outer=0.214, ry_front=0.160, ry_back=0.148,
        z_neck=0.122, z_front_hem=-0.150, z_side_hem=-0.052, z_back_hem=-0.114,
        fold_amp=0.007, fold_freq=8, thick=0.012, front_split_deg=10.0, nu=40, nv=12,
    )

    # Folded turned-down scholar cowl collar resting smoothly around the neckline
    def cowl_surf(u, v):
        theta = math.radians(14.0) + u * math.radians(332.0)
        ct = math.cos(theta)
        st = math.sin(theta)
        z = 0.088 + 0.044 * math.sin(v * math.pi * 0.82)
        r = 0.106 + 0.036 * (1.0 - v) ** 1.1
        return (r * st, -r * 1.04 * ct, z)

    add_thick_grid_shell(
        pb_c, "matte", cowl_surf, 32, 8, 0.011,
        lambda u, v, p, n: col_navy(p, n, extra=0.06),
        lambda u, v, p, n: col_lining(p, n),
        u_closed=False, out_sign=1.0, smooth=True,
    )

    # Warm copper-gold stitched border trim tracing mantle hem & cowl collar edge!
    hem_pts = []
    for i in range(42):
        u = i / 41.0
        p = Vector(surf_m(u, 0.03))
        out = Vector((p.x, p.y, 0.0)).normalized()
        hem_pts.append(p + out * 0.0155)
    add_tube_along_curve(pb_c, "metal", hem_pts, 0.0048, col_copper, n_sides=6, closed=False, smooth=True)
    # Front split lapel copper piping
    for u_edge in (0.008, 0.992):
        lp = [Vector(surf_m(u_edge, j / 10.0)) + Vector((0.0, -0.015, 0.0)) for j in range(11)]
        add_tube_along_curve(pb_c, "metal", lp, 0.0045, col_copper, n_sides=6, closed=False, smooth=True)
    cowl_rim = [Vector(cowl_surf(i / 28.0, 0.12)) + Vector((cowl_surf(i / 28.0, 0.12)[0], cowl_surf(i / 28.0, 0.12)[1], 0)).normalized() * 0.013
                for i in range(29)]
    add_tube_along_curve(pb_c, "metal", cowl_rim, 0.0040, col_copper, n_sides=6, closed=False, smooth=True)

    # Sculpted Copper-Gold Diamond Scholar Brooch clasping the collar at throat center!
    p_br = Vector((0.0, -0.166, 0.056))
    n_br = Vector((0.0, -0.95, 0.30)).normalized()
    u_br, v_br, n_br = _ortho_frame(n_br, Vector((0, 0, 1)))
    # Outer diamond plate + inner beveled diamond relief + center copper boss
    bm_d = bmesh.new()
    pts_d = [(0.026, 0.0), (0.0, 0.034), (-0.026, 0.0), (0.0, -0.034)]
    r0 = [bm_d.verts.new(p_br - n_br * 0.002 + u_br * px + v_br * py) for px, py in pts_d]
    r1 = [bm_d.verts.new(p_br + n_br * 0.0055 + u_br * (px * 0.92) + v_br * (py * 0.92)) for px, py in pts_d]
    r2 = [bm_d.verts.new(p_br + n_br * 0.0115 + u_br * (px * 0.45) + v_br * (py * 0.45)) for px, py in pts_d]
    cb = bm_d.verts.new(p_br - n_br * 0.002)
    ct = bm_d.verts.new(p_br + n_br * 0.014)
    for k in range(4):
        kn = (k + 1) % 4
        bm_d.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
        bm_d.faces.new((r1[k], r1[kn], r2[kn], r2[k]))
        bm_d.faces.new((r2[k], r2[kn], ct))
        bm_d.faces.new((cb, r0[kn], r0[k]))
    pb_c.commit_bmesh("metal", bm_d, lambda p, nm, r, m: col_copper(p, nm), smooth=False)
    # Delicate engraved copper diamond studs flanking the lapels
    for sgn in (-1.0, +1.0):
        add_rivet_stud(pb_c, "metal", p_br + Vector((sgn * 0.048, 0.010, 0.012)),
                       Vector((sgn * 0.25, -0.94, 0.22)).normalized(),
                       radius=0.0075, height=0.0055, color_fn=col_copper, shape="pyramid")

    # --- 6B. CAPE ---
    pb_k = PieceBuilder("gear_arm_indigo_mantle_cape")

    surf_k = add_cape_base(
        pb_k, "matte",
        lambda u, v, p, n: col_navy(p, n),
        lambda u, v, p, n: col_lining(p, n),
        edge_col_fn=lambda u, v, p, n: col_copper(p, n),
        w_top=0.195, w_bot=0.350, length=0.87, z_top=0.032,
        y_top=0.056, y_bot=0.282, n_folds=2.5, fold_amp=0.022,
        thick=0.012, nu=34, nv=20,
    )
    add_cape_border_piping(pb_k, "metal", surf_k, col_copper, radius=0.0065, out_y=0.0125, hem_v=0.985)
    # Subtle stitched copper diamond corner sigils near hem
    for u_sig in (0.16, 0.50, 0.84):
        ps = Vector(surf_k(u_sig, 0.92)) + Vector((0.0, 0.014, 0.0))
        add_rivet_stud(pb_k, "metal", ps, Vector((0, 1, 0.08)).normalized(),
                       radius=0.013, height=0.006, color_fn=col_copper, shape="pyramid")

    return {"chest": pb_c, "cape": pb_k}


# =============================================================================
# KIT 7: Wolf-Pelt Jerkin (arm_wolf_fur_jerkin — Ranger Starter)
# =============================================================================

def build_arm_wolf_fur_jerkin():
    col_leath  = pal_fn("chestnut_leather", grain=0.055, seed=61)
    col_esp    = pal_fn("espresso_leather", grain=0.05, seed=62)
    col_forest = pal_fn("forest_green", grain=0.05, seed=63)
    col_flin   = pal_fn("forest_lining", grain=0.045, seed=64)
    col_bronze = pal_fn("aged_bronze", grain=0.04, seed=65)

    w_root = PAL["wolf_dark"][0]
    w_mid  = PAL["wolf_mid"][0]
    w_tip  = PAL["wolf_silver_tip"][0]

    # --- 7A. CHEST ---
    pb_c = PieceBuilder("gear_arm_wolf_fur_jerkin_chest")

    # Rugged warm chestnut-brown stitched mountain leather jerkin shell
    surf_c, _ = add_cuirass_shell(
        pb_c, "matte",
        lambda u, v, p, n: col_leath(p, n, extra=-0.06 if abs(u - 0.5) < 0.03 else 0.0),
        lambda u, v, p, n: col_esp(p, n),
        thick=0.014, rx_scale=1.01, ry_f_scale=1.02, ry_b_scale=1.00,
        z_front_bot=-0.172, z_side_bot=-0.140, z_back_bot=-0.152,
        z_front_top=0.082, z_shoulder_top=0.116, z_armhole_top=-0.022, z_back_top=0.106,
        keel_amp=0.004, nu=42, nv=14,
    )

    # Laced leather front V-placket cords & bronze lacing eyelets!
    for sgn in (-1.0, +1.0):
        for j in range(4):
            v_e = 0.28 + 0.15 * j
            u_e = 0.5 + (sgn * 9.5) / 360.0
            pe = Vector(surf_c(u_e, v_e)) + Vector((0.0, -0.016, 0.0))
            add_rivet_stud(pb_c, "metal", pe, Vector((sgn * 0.15, -0.98, 0.0)).normalized(),
                           radius=0.0048, height=0.0038, color_fn=col_bronze, shape="dome", segs=6)
    for j in range(3):
        v0 = 0.28 + 0.15 * j
        v1 = 0.28 + 0.15 * (j + 1)
        pL0 = Vector(surf_c(0.5 + 9.5 / 360.0, v0)) + Vector((0, -0.018, 0))
        pR1 = Vector(surf_c(0.5 - 9.5 / 360.0, v1)) + Vector((0, -0.018, 0))
        pR0 = Vector(surf_c(0.5 - 9.5 / 360.0, v0)) + Vector((0, -0.018, 0))
        pL1 = Vector(surf_c(0.5 + 9.5 / 360.0, v1)) + Vector((0, -0.018, 0))
        add_tube_along_curve(pb_c, "matte", [pL0, pR1], 0.0028, col_esp, n_sides=5, closed=False, smooth=True)
        add_tube_along_curve(pb_c, "matte", [pR0, pL1], 0.0028, col_esp, n_sides=5, closed=False, smooth=True)

    # Diagonal scout quiver-strap across chest with weathered bronze buckle
    q_pts = []
    for k in range(16):
        t = k / 15.0
        theta = math.radians(-48.0 + 114.0 * t)
        v_s = 0.90 - 0.82 * t
        u_s = 0.5 + theta / (2.0 * math.pi)
        p = Vector(surf_c(u_s, v_s))
        out = Vector((p.x, p.y, 0.04)).normalized()
        q_pts.append(p + out * 0.021)
    add_tube_along_curve(pb_c, "matte", q_pts, (0.0050, 0.018), col_esp,
                         closed=False, profile="strap", up_hint=Vector((0, -1, 0)), smooth=True)
    bp = q_pts[6]
    bd = (q_pts[7] - q_pts[5]).normalized()
    bn = Vector((bp.x, bp.y, 0.0)).normalized()
    add_buckle(pb_c, "metal", bp + bn * 0.0035, bn, bd, width=0.040, height=0.042, bar_r=0.0040, color_fn=col_bronze)

    # Plush grey mountain wolf-fur shoulder collar wrapping around neck & upper shoulders!
    surf_fc = add_shoulder_mantle(
        pb_c, "matte",
        lambda u, v, p, n: painter_shade(lerp_rgb(w_mid, w_tip, 0.35 + 0.4 * (1.0 - v)), p, n, grain=0.07, seed=66),
        lambda u, v, p, n: col_esp(p, n),
        r_neck=0.105, rx_outer=0.220, ry_front=0.158, ry_back=0.150,
        z_neck=0.136, z_front_hem=0.030, z_side_hem=0.032, z_back_hem=0.015,
        fold_amp=0.009, fold_freq=10, thick=0.016, front_split_deg=18.0, nu=36, nv=8,
    )
    # Two overlapping shingled tiers of grey wolf-fur tufts on the collar!
    f_id = 200
    for tier_v, n_t, t_len, t_wid in [(0.74, 16, 0.062, 0.038), (0.24, 20, 0.074, 0.040)]:
        for k in range(n_t):
            f_id += 1
            u = 0.04 + 0.92 * (k / float(max(1, n_t - 1)))
            p = Vector(surf_fc(u, tier_v))
            out = Vector((p.x, p.y, 0.25)).normalized()
            side_t = Vector((-out.y, out.x, 0.0)).normalized()
            d_vec = (Vector((0, 0, -1)) + out * 0.38 + side_t * ((hash_f(f_id, 1) - 0.5) * 0.26)).normalized()
            base_p = p + out * 0.012
            if abs(base_p.x) > 0.220:
                base_p.x = math.copysign(0.220, base_p.x)
            add_fur_tuft(
                pb_c, "matte", base_p, d_vec, out,
                length=t_len * (0.85 + 0.30 * hash_f(f_id, 2)),
                width=t_wid, thick=0.019, droop=0.020,
                root_col=w_root, mid_col=w_mid, tip_col=w_tip, seed=f_id,
            )

    # --- 7B. FOREST-GREEN MOUNTAIN SCOUT CLOAK (cape) ---
    pb_k = PieceBuilder("gear_arm_wolf_fur_jerkin_cape")

    surf_k = add_cape_base(
        pb_k, "matte",
        lambda u, v, p, n: col_forest(p, n, extra=-0.06 if v > 0.88 else 0.0),
        lambda u, v, p, n: col_flin(p, n),
        w_top=0.195, w_bot=0.350, length=0.84, z_top=0.032,
        y_top=0.056, y_bot=0.285, n_folds=3.0, fold_amp=0.022,
        thick=0.013, jagged_seed=19, jagged_amp=0.014, nu=34, nv=20,
    )
    # Compact grey mountain wolf-fur trim band across top shoulder yoke of scout cloak
    for k in range(11):
        u = 0.08 + 0.84 * (k / 10.0)
        p = Vector(surf_k(u, 0.06)) + Vector((0.0, 0.014, 0.0))
        add_fur_tuft(
            pb_k, "matte", p, Vector(((hash_f(k + 300, 1) - 0.5) * 0.2, 0.22, -0.96)).normalized(),
            Vector((0, 1, 0.2)).normalized(),
            length=0.085 * (0.88 + 0.24 * hash_f(k + 300, 2)), width=0.044, thick=0.020, droop=0.018,
            root_col=w_root, mid_col=w_mid, tip_col=w_tip, seed=k + 300,
        )
    # Hammered bronze leaf-clasp studs at top cloak corners + stitched leather hem edge
    for u_c in (0.10, 0.90):
        pc = Vector(surf_k(u_c, 0.04)) + Vector((0.0, 0.015, 0.0))
        add_rivet_stud(pb_k, "metal", pc, Vector((0, 1, 0.2)).normalized(),
                       radius=0.012, height=0.007, color_fn=col_bronze, shape="dome", segs=8)
    add_cape_border_piping(pb_k, "matte", surf_k, col_esp, radius=0.0055, out_y=0.012, include_sides=False, hem_v=0.985)

    return {"chest": pb_c, "cape": pb_k}


# =============================================================================
# KIT 8: Blessed Abbey Cassock (arm_abbey_vestments — Cleric Starter)
# =============================================================================

def build_arm_abbey_vestments():
    col_char  = pal_fn("abbey_charcoal", grain=0.055, seed=71)
    col_scap  = pal_fn("abbey_scapular", grain=0.05, seed=72)
    col_linen = pal_fn("abbey_linen", grain=0.035, seed=73)
    col_gold  = pal_fn("abbey_gold", grain=0.03, seed=74)
    col_silv  = pal_fn("occitan_silver", grain=0.025, seed=75)

    pb_c = PieceBuilder("gear_arm_abbey_vestments_chest")

    # 1. Charcoal monastic shoulder amice draped broadly across collarbone & shoulders
    surf_a = add_shoulder_mantle(
        pb_c, "matte",
        lambda u, v, p, n: col_char(p, n, extra=0.05 * math.cos(u * 20.0) * (1.0 - v)),
        lambda u, v, p, n: col_scap(p, n),
        r_neck=0.104, rx_outer=0.218, ry_front=0.158, ry_back=0.148,
        z_neck=0.122, z_front_hem=-0.086, z_side_hem=-0.046, z_back_hem=-0.100,
        fold_amp=0.0065, fold_freq=10, thick=0.012, front_split_deg=0.0, nu=40, nv=10,
    )

    # 2. Natural cream-linen monastic under-collar strip peeking cleanly above the charcoal amice neckline!
    def linen_surf(u, v):
        theta = (u - 0.5) * 2.0 * math.pi
        r = 0.103 + 0.007 * (1.0 - v)
        z = 0.112 + 0.032 * v
        return (r * math.sin(theta), -r * 1.04 * math.cos(theta), z)

    add_thick_grid_shell(
        pb_c, "matte", linen_surf, 30, 6, 0.008,
        lambda u, v, p, n: col_linen(p, n),
        lambda u, v, p, n: col_linen(p, n),
        u_closed=True, out_sign=1.0, smooth=True,
    )

    # 3. Sculpted lowered monastic hood resting neatly behind the nape & upper back!
    def hood_surf(u, v):
        # u in [0,1] wraps around back half of neck (theta from +75 deg around +180 deg to +285 deg)
        theta = math.radians(75.0) + u * math.radians(210.0)
        ct = math.cos(theta)  # negative at back (-1 at theta=180)
        st = math.sin(theta)
        backness = max(0.0, -ct)
        # v=0 inner neck attachment, v=1 outer folded hood cowl drape falling neatly over upper back
        z = 0.124 - 0.110 * (v ** 1.15) * (0.45 + 0.55 * backness) + 0.018 * math.sin(v * math.pi)
        r = 0.108 + (0.036 + 0.018 * backness) * (v ** 0.78)
        # Pleated cowl fold ripple
        ripple = 0.006 * math.sin(v * math.pi * 2.5) * backness
        return (r * st, -(r + ripple) * ct, z)

    add_thick_grid_shell(
        pb_c, "matte", hood_surf, 24, 10, 0.013,
        lambda u, v, p, n: col_char(p, n, extra=0.04 * math.sin(v * math.pi * 2.5)),
        lambda u, v, p, n: col_scap(p, n),
        u_closed=False, out_sign=-1.0, smooth=True,
    )

    # 4. Gold-trimmed clerical scapular panel draping vertically down center chest & center back!
    front_scap_surf = None
    for is_front in (True, False):
        sgn_y = -1.0 if is_front else +1.0
        def scap_surf(u, v, sy=sgn_y):
            # u in [0,1] across panel width (-0.082..+0.082), v=0 bottom (-0.180), v=1 top (+0.085)
            s = u * 2.0 - 1.0
            hw = 0.082 - 0.006 * v
            x = hw * s
            z = -0.180 + 0.265 * v
            # Curve cleanly over the outer chest/back torso envelope with zero clipping!
            theta = math.atan2(x, -sy * 0.155)
            tx, ty = torso_xy(theta, z, rx_scale=1.08, ry_f_scale=1.12, ry_b_scale=1.10)
            y = ty + sy * 0.015
            return (x, y, z)

        if is_front:
            front_scap_surf = scap_surf

        add_thick_grid_shell(
            pb_c, "matte", scap_surf, 12, 14, 0.011,
            lambda u, v, p, n: col_scap(p, n),
            lambda u, v, p, n: col_char(p, n),
            lambda u, v, p, n: col_gold(p, n),
            u_closed=False, out_sign=(1.0 if is_front else -1.0), smooth=True,
        )
        # Raised burnished abbey-gold trim stripes edging left, right & bottom of scapular!
        for u_b in (0.04, 0.96):
            b_pts = [Vector(scap_surf(u_b, j / 12.0)) + Vector((0.0, sgn_y * 0.012, 0.0)) for j in range(13)]
            add_tube_along_curve(pb_c, "metal", b_pts, (0.0035, 0.0062), col_gold,
                                 closed=False, profile="strap", up_hint=Vector((0, sgn_y, 0)), smooth=True)
        bot_pts = [Vector(scap_surf(i / 10.0, 0.02)) + Vector((0.0, sgn_y * 0.012, 0.0)) for i in range(11)]
        add_tube_along_curve(pb_c, "metal", bot_pts, (0.0038, 0.0065), col_gold,
                             closed=False, profile="strap", up_hint=Vector((0, sgn_y, 0)), smooth=True)

    # Gold piping along amice shoulder hem
    am_hem = []
    for i in range(44):
        p = Vector(surf_a(i / 44.0, 0.03))
        out = Vector((p.x, p.y, 0.0)).normalized()
        am_hem.append(p + out * 0.015)
    add_tube_along_curve(pb_c, "metal", am_hem, 0.0046, col_gold, n_sides=6, closed=True, smooth=True)

    # 5. Hanging gleaming SILVER MONASTIC CROSS suspended on a silver chain down front chest!
    p_cross = Vector(front_scap_surf(0.5, 0.58)) + Vector((0.0, -0.012, 0.0))
    n_cross = Vector((0.0, -1.0, 0.04)).normalized()
    add_cross_pendant(pb_c, "metal", p_cross, n_cross, Vector((0, 0, 1)),
                      height=0.088, width=0.060, arm_w=0.012, thick=0.0075, color_fn=col_silv)
    # Sculpted silver neck chain draping from collarbone down to the cross bail ring!
    p_bail = p_cross + Vector((0.0, -0.004, 0.048))
    for sgn in (-1.0, +1.0):
        ch_pts = [
            p_bail,
            Vector((sgn * 0.046, p_cross.y + 0.010, 0.072)),
            Vector((sgn * 0.086, -0.130, 0.106)),
            Vector((sgn * 0.112, -0.055, 0.122)),
        ]
        add_tube_along_curve(pb_c, "metal", ch_pts, 0.0028, col_silv, n_sides=6, closed=False, smooth=True)

    return {"chest": pb_c}


# =============================================================================
# KIT 9: Ash-Step Leathers (arm_shadow_leathers — Rogue Starter)
# =============================================================================

def build_arm_shadow_leathers():
    col_soot  = pal_fn("soot_leather", grain=0.05, seed=81)
    col_cowl  = pal_fn("ash_cowl", grain=0.06, seed=82)
    col_steel = pal_fn("blackened_steel", grain=0.035, seed=83)
    col_esp   = pal_fn("espresso_leather", grain=0.05, seed=84)

    # --- 9A. CHEST ---
    pb_c = PieceBuilder("gear_arm_shadow_leathers_chest")

    # Sleek fitted soot-dark boiled leather stealth cuirass/vest with segmented rib paneling
    def rogue_outer(u, v, pos, norm):
        theta = (u - 0.5) * 2.0 * math.pi
        # Crisp diagonal boiled-leather stealth panel seams
        seam = -0.08 if abs(((v * 3.5 + abs(theta) * 0.4) % 1.0) - 0.5) > 0.45 else 0.0
        return col_soot(pos, norm, extra=seam)

    surf_c, _ = add_cuirass_shell(
        pb_c, "matte", rogue_outer, lambda u, v, p, n: col_cowl(p, n),
        thick=0.013, rx_scale=0.99, ry_f_scale=1.00, ry_b_scale=0.99,
        z_front_bot=-0.168, z_side_bot=-0.136, z_back_bot=-0.146,
        z_front_top=0.082, z_shoulder_top=0.112, z_armhole_top=-0.024, z_back_top=0.104,
        keel_amp=0.005, nu=42, nv=14,
    )

    # Layered asymmetrical folded soot-dark rogue neck cowl scarf wrapping around throat!
    for ring_i, (z_off, r_off, tilt) in enumerate([(0.0, 0.010, 0.010), (0.032, 0.002, -0.008)]):
        def cowl_ring(u, v, zo=z_off, ro=r_off, tl=tilt):
            theta = (u - 0.5) * 2.0 * math.pi
            # Asymmetric draped cowl fold higher on one side, dipping slightly at front throat
            asym = tl * math.sin(theta + 0.6) - 0.012 * math.cos(theta)
            z = 0.068 + zo + 0.044 * v + asym
            r = 0.106 + ro + 0.032 * ((1.0 - v) ** 1.15) + 0.005 * math.cos(theta * 5.0 + ring_i)
            return (r * math.sin(theta), -r * 1.06 * math.cos(theta), z)

        add_thick_grid_shell(
            pb_c, "matte", cowl_ring, 36, 7, 0.010,
            lambda u, v, p, n: col_cowl(p, n, extra=0.06 * math.sin(v * math.pi)),
            lambda u, v, p, n: col_soot(p, n),
            u_closed=True, out_sign=1.0, smooth=True,
        )

    # Diagonal hardened-leather THROWING-KNIFE CHEST BANDOLIER STRAP across chest!
    band_pts = []
    for k in range(18):
        t = k / 17.0
        theta = math.radians(48.0 - 116.0 * t)
        v_s = 0.90 - 0.84 * t
        u_s = 0.5 + theta / (2.0 * math.pi)
        p = Vector(surf_c(u_s, v_s))
        out = Vector((p.x, p.y, 0.04)).normalized()
        band_pts.append(p + out * 0.020)
    add_tube_along_curve(pb_c, "matte", band_pts, (0.0055, 0.022), col_esp,
                         closed=False, profile="strap", up_hint=Vector((0, -1, 0)), smooth=True)
    # Waist utility belt + blackened steel side buckle
    belt_pts = [Vector(surf_c(i / 40.0, 0.12)) + Vector((surf_c(i / 40.0, 0.12)[0], surf_c(i / 40.0, 0.12)[1], 0)).normalized() * 0.018
                for i in range(40)]
    add_tube_along_curve(pb_c, "matte", belt_pts, (0.014, 0.0045), col_esp,
                         closed=True, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)

    # 3 Gleaming dark-steel THROWING KNIVES tucked neatly into sheaths along the diagonal bandolier!
    for ki in (4, 8, 12):
        kp = band_pts[ki]
        kt = (band_pts[ki + 1] - band_pts[ki - 1]).normalized()
        kn = Vector((kp.x, kp.y, 0.04)).normalized()
        # Angle blades smoothly downward-and-inward across the bandolier for crisp stealth silhouette!
        blade_d = (kt * 0.55 + Vector((0.0, 0.0, -0.84))).normalized()
        add_throwing_knife(pb_c, kp + kn * 0.004, blade_d, kn, length=0.118,
                           steel_col_fn=col_steel, leather_col_fn=col_soot)

    # Blackened-steel chest buckle & subtle tactical studs
    b_p = band_pts[15]
    b_n = Vector((b_p.x, b_p.y, 0.0)).normalized()
    add_buckle(pb_c, "metal", b_p + b_n * 0.002, b_n, (band_pts[16] - band_pts[14]).normalized(),
               width=0.032, height=0.036, bar_r=0.0036, color_fn=col_steel)
    for deg_r in (-42, -24, 24, 42):
        pr = Vector(surf_c(0.5 + deg_r / 360.0, 0.12))
        nr = Vector((pr.x, pr.y, 0.0)).normalized()
        add_rivet_stud(pb_c, "metal", pr + nr * 0.021, nr, radius=0.0048, height=0.004,
                       color_fn=col_steel, shape="pyramid")

    # --- 9B & 9C. TIERED DARK-LEATHER STUDDED ROGUE SHOULDER GUARDS (shL & shR) ---
    pauldrons = {}
    for slot, side in (("shL", +1.0), ("shR", -1.0)):
        pb_p = PieceBuilder(f"gear_arm_shadow_leathers_{slot}")
        ctr = Vector((-0.025 * side, 0.0, -0.020))

        # 3 crisp low-profile overlapping asymmetrical boiled-leather stealth tiers!
        lames = [
            (-4.0, 62.0, 68.0, 0.132, 0.106, 0.108, 0.011, 0.004),
            (54.0, 92.0, 64.0, 0.127, 0.103, 0.104, 0.010, 0.008),
            (84.0, 118.0, 58.0, 0.123, 0.099, 0.100, 0.009, 0.011),
        ]
        for l_idx, (pt, pb_deg, aspan, rx, ry, rz, th, flare) in enumerate(lames):
            sf = add_pauldron_lame(
                pb_p, "matte", side, pt, pb_deg, aspan, rx, ry, rz, ctr, th,
                lambda u, v, p, n, li=l_idx: col_soot(p, n, extra=0.05 if li == 0 else (-0.03 * li)),
                lambda u, v, p, n: col_cowl(p, n),
                lambda u, v, p, n: col_esp(p, n),
                bottom_flare=flare, crest_amp=0.004 if l_idx == 0 else 0.0, nu=18, nv=7,
            )
            # Stitched espresso-leather rolled border edging on every tier
            add_pauldron_rim_tube(pb_p, "matte", sf, 0.96, side, col_esp, radius=0.0046, out_offset=th * 0.82)
            # Blackened gunmetal-steel tactical pyramid studs lining each tier!
            n_stud = 6 if l_idx == 0 else 5
            for k in range(n_stud):
                u = 0.12 + 0.76 * (k / float(n_stud - 1))
                p = Vector(sf(u, 0.68))
                out = (p - ctr).normalized()
                add_rivet_stud(pb_p, "metal", p + out * th, out, radius=0.0052, height=0.0046,
                               color_fn=col_steel, shape="pyramid")

        # Crossed dark leather shoulder cinch strap with small blackened-steel buckle on front
        sp_pts = []
        for k in range(9):
            a = math.radians(-58.0 + 116.0 * (k / 8.0))
            sp_pts.append(ctr + Vector((side * 0.130 * math.cos(a), 0.108 * math.sin(a), -0.058)))
        add_tube_along_curve(pb_p, "matte", sp_pts, (0.011, 0.0038), col_esp,
                             closed=False, profile="strap", up_hint=Vector((0, 0, 1)), smooth=True)
        add_buckle(pb_p, "metal", sp_pts[1], (sp_pts[1] - ctr).normalized(),
                   (sp_pts[2] - sp_pts[0]).normalized(), width=0.024, height=0.026,
                   bar_r=0.0028, color_fn=col_steel)
        pauldrons[slot] = pb_p

    return {"chest": pb_c, **pauldrons}


# =============================================================================
# Registry of All 9 Armor Kits (Order = 3x3 Showcase Grid!)
# =============================================================================

ARMOR_KITS = [
    ("arm_valfoix_brigandine", "VALFOIX BRIGANDINE",     build_arm_valfoix_brigandine, False),
    ("arm_silverweave_cloak",  "SILVER-THREAD MANTLE",   build_arm_silverweave_cloak,  True),
    ("arm_bearhide_hauberk",   "WOLF-ALPHA PELT CLOAK",  build_arm_bearhide_hauberk,   True),
    ("arm_sentinel_plate",     "CASTELLAN PLATE (RELIC)", build_arm_sentinel_plate,    True),
    ("arm_fluted_cuirass",     "FLUTED HALF-PLATE",      build_arm_fluted_cuirass,     False),
    ("arm_indigo_mantle",      "INDIGO SCHOLAR MANTLE",  build_arm_indigo_mantle,      True),
    ("arm_wolf_fur_jerkin",    "WOLF-PELT JERKIN",       build_arm_wolf_fur_jerkin,    True),
    ("arm_abbey_vestments",    "BLESSED ABBEY CASSOCK",  build_arm_abbey_vestments,    False),
    ("arm_shadow_leathers",    "ASH-STEP LEATHERS",      build_arm_shadow_leathers,    False),
]


# =============================================================================
# Pure NumPy Crisp 5x7 Pixel Font Labeler (Zero External Dependencies!)
# =============================================================================

_FONT_5X7 = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01111", "10000", "10000", "10111", "10001", "10001", "01111"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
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
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
    ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def draw_text_u8(img: np.ndarray, text: str, x0: int, y0: int, color=(238, 224, 192), scale: int = 2):
    H, W, _ = img.shape
    cx = x0
    for ch in text.upper():
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        for ry, row in enumerate(glyph):
            for rx, bit in enumerate(row):
                if bit == "1":
                    py0 = y0 + ry * scale
                    px0 = cx + rx * scale
                    py1 = min(H, py0 + scale)
                    px1 = min(W, px0 + scale)
                    if py0 >= 0 and px0 >= 0 and py0 < H and px0 < W:
                        img[py0:py1, px0:px1] = color
        cx += 6 * scale


# =============================================================================
# Studio Showcase Mannequin & 3x3 Contact Sheet Renderer (QA ONLY — NEVER EXPORTED!)
# =============================================================================

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def add_qa_mannequin_stand():
    """
    Neutral dark-charcoal medieval armor-stand mannequin created STRICTLY AFTER export
    so the 3x3 QA showcase shows exact anatomical fit & proves zero torso/head/shoulder clipping!
    """
    pb = PieceBuilder("_QA_Mannequin")
    col_man = lambda p, n: painter_shade((0.15, 0.15, 0.18), p, n, (0.08, 0.08, 0.10), (0.24, 0.25, 0.29), grain=0.02)
    col_post = lambda p, n: painter_shade((0.20, 0.17, 0.14), p, n, (0.10, 0.08, 0.06), (0.30, 0.25, 0.20), grain=0.03)

    # Torso tailor bust strictly inside the hollow armor cavity (|x| <= 0.122, |y| <= 0.084)
    def bust_surf(u, v):
        theta = (u - 0.5) * 2.0 * math.pi
        z = 0.80 + 0.52 * v
        # Taper cleanly: waist (z=0.88), chest (z=1.15), neck (z=1.32)
        if v < 0.72:
            t = v / 0.72
            rx = 0.095 + 0.027 * math.sin(t * math.pi * 0.85)
            ry = 0.068 + 0.017 * math.sin(t * math.pi * 0.85)
        else:
            t = (v - 0.72) / 0.28
            rx = 0.118 * (1.0 - t) + 0.052 * t
            ry = 0.082 * (1.0 - t) + 0.052 * t
        return (rx * math.sin(theta), -ry * math.cos(theta), z)

    add_thick_grid_shell(pb, "matte", bust_surf, 24, 14, 0.005,
                         lambda u, v, p, n: col_man(p, n), u_closed=True, out_sign=1.0, smooth=True)

    # Neutral smooth mannequin head inside Socket_Head (r=0.092 centered at z=1.475)
    def head_surf(u, v):
        theta = u * 2.0 * math.pi
        phi = 0.06 + (math.pi - 0.12) * v
        return (0.088 * math.sin(phi) * math.cos(theta),
                0.095 * math.sin(phi) * math.sin(theta),
                1.475 + 0.110 * math.cos(phi))

    add_thick_grid_shell(pb, "matte", head_surf, 20, 12, 0.003,
                         lambda u, v, p, n: col_man(p, n), u_closed=True, out_sign=-1.0, smooth=True)

    # Subtle tapered upper-arm stubs inside pauldrons
    for sgn in (-1.0, +1.0):
        add_tube_along_curve(
            pb, "matte",
            [Vector((sgn * 0.12, 0.0, 1.21)), Vector((sgn * 0.175, 0.0, 1.18)), Vector((sgn * 0.195, -0.01, 0.96))],
            lambda t: 0.048 * (1.0 - 0.22 * t), col_man, n_sides=10, closed=False, smooth=True,
        )

    # Wooden/iron armor-stand post + circular museum base plinth at z=0
    add_tube_along_curve(pb, "matte", [Vector((0, 0, 0.02)), Vector((0, 0, 0.84))], 0.024, col_post, n_sides=10)
    plinth_pts = [Vector((0.20 * math.cos(a), 0.20 * math.sin(a), 0.02))
                  for a in (2.0 * math.pi * k / 20 for k in range(20))]
    add_tube_along_curve(pb, "matte", plinth_pts, 0.022, col_post, n_sides=8, closed=True)

    pb.create_objects()


def render_kit_tile(tmp_png: str, has_cape: bool, tw: int = 380, th: int = 440):
    """Render the currently assembled armor kit on a clean dark-fantasy studio backdrop."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = tw
    scene.render.resolution_y = th
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
    scene.view_settings.exposure = 0.28

    world = bpy.data.worlds.new("GearQAWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.075, 0.080, 0.110, 1.0)
        bg.inputs[1].default_value = 0.85

    # Matte slate studio floor at z = 0
    bpy.ops.mesh.primitive_plane_add(size=5.0, location=(0.0, 0.0, -0.002))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("QAFloor")
    fmat.use_nodes = True
    bsdf = next(n for n in fmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.12, 0.13, 0.15, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    floor.data.materials.append(fmat)

    # Studio 3-point lighting tuned to gleam off steel/gold/brass & carve velvet/fur folds
    for lname, energy, col, loc, rot in [
        ("Key",  145.0, (1.00, 0.93, 0.82), (2.2, -2.6, 2.8), (52, 0, 38)),
        ("Fill",  70.0, (0.74, 0.86, 1.00), (-2.4, -2.0, 2.1), (64, 0, -48)),
        ("Rim",  155.0, (1.00, 0.82, 0.54), (-0.7,  2.5, 2.7), (120, 0, 162)),
    ]:
        ld = bpy.data.lights.new(lname, type="AREA")
        ld.energy = energy
        ld.color = col
        ld.size = 2.4
        lo = bpy.data.objects.new(lname, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot)

    cam_d = bpy.data.cameras.new("QACam")
    cam_d.lens = 56
    cam_o = bpy.data.objects.new("QACam", cam_d)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o

    # Heroic 3/4 view showing front chest/pauldrons/coronet AND flowing back cape silhouette!
    if has_cape:
        target = Vector((0.0, 0.06, 0.96))
        dist = 2.48
        yaw = math.radians(-38.0)
        elev = math.radians(11.0)
    else:
        target = Vector((0.0, 0.00, 1.18))
        dist = 1.68
        yaw = math.radians(-30.0)
        elev = math.radians(10.0)

    cam_pos = Vector((
        target.x + dist * math.sin(yaw) * math.cos(elev),
        target.y - dist * math.cos(yaw) * math.cos(elev),
        target.z + dist * math.sin(elev),
    ))
    cam_o.location = cam_pos
    cam_o.rotation_euler = (target - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()

    scene.render.filepath = tmp_png
    bpy.ops.render.render(write_still=True)

    img = bpy.data.images.load(tmp_png, check_existing=False)
    px = np.empty(tw * th * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return np.flipud((np.clip(px.reshape((th, tw, 4))[:, :, :3], 0.0, 1.0) * 255.0).astype(np.uint8))


# =============================================================================
# Main Pipeline — Build All 23 Modular Armor GLBs + 3x3 Studio QA Showcase
# =============================================================================

def main():
    only = None
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        if idx + 1 < len(sys.argv):
            only = set(sys.argv[idx + 1:])

    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(QA_PNG), exist_ok=True)
    tmp_dir = tempfile.mkdtemp(prefix="mont_gear_armors_")

    tw, th = 380, 440
    banner_h = 40
    tile_h = th + banner_h
    pad = 8
    cols, rows = 3, 3
    canvas = np.full((rows * (tile_h + pad) + pad, cols * (tw + pad) + pad, 3), (20, 19, 26), dtype=np.uint8)

    exported_files = []
    rendered_any = False

    print("=" * 88)
    print("MONTAILLOU: THE SEVEN HEARTHS — Building Modular 3D Armor Overlays (9 Kits / 23 GLBs)")
    print("=" * 88)

    for kit_idx, (arm_id, label, builder_fn, has_cape) in enumerate(ARMOR_KITS):
        if only and arm_id not in only:
            continue

        clear_scene()
        print(f"\n[{kit_idx + 1}/9] {label} ({arm_id})")
        pieces = builder_fn()
        kit_objs_by_slot = {}
        kit_tris = 0

        # 1. Export each modular piece cleanly at its canonical local origin (0, 0, 0)!
        for slot in ("chest", "shL", "shR", "cape", "head"):
            if slot not in pieces:
                continue
            fname = f"gear_{arm_id}_{slot}.glb"
            out_path = os.path.join(OUT_DIR, fname)
            objs, tris = export_piece_glb(pieces[slot], out_path)
            kit_objs_by_slot[slot] = objs
            kit_tris += tris
            exported_files.append(out_path)

        # 2. Assemble all pieces of this kit at canonical hero socket positions for QA showcase!
        for slot, objs in kit_objs_by_slot.items():
            pos = SOCKET_POS[slot]
            for o in objs:
                o.location = pos.copy()

        # 3. Add neutral dark armor-stand mannequin (strictly AFTER export) & render tile!
        add_qa_mannequin_stand()
        tmp_png = os.path.join(tmp_dir, f"{arm_id}.png")
        rgb = render_kit_tile(tmp_png, has_cape=has_cape, tw=tw, th=th)
        rendered_any = True

        # Composite into 3x3 studio contact sheet with crisp bottom title banner
        c = kit_idx % cols
        r = kit_idx // cols
        x0 = pad + c * (tw + pad)
        y0 = pad + r * (tile_h + pad)
        canvas[y0:y0 + th, x0:x0 + tw] = rgb

        # Dark gold-ruled label strip below each armor render
        canvas[y0 + th:y0 + tile_h, x0:x0 + tw] = (28, 26, 36)
        canvas[y0 + th:y0 + th + 2, x0:x0 + tw] = (146, 114, 58)
        draw_text_u8(canvas, label, x0 + 10, y0 + th + 7, color=(244, 228, 186), scale=2)
        slots_str = "+".join(kit_objs_by_slot.keys()).upper()
        sub = f"{len(kit_objs_by_slot)} GLB ({slots_str})  {kit_tris} TRIS"
        draw_text_u8(canvas, sub, x0 + 10, y0 + th + 25, color=(166, 172, 192), scale=1)

    if rendered_any:
        _write_png_u8(QA_PNG, canvas)
        print(f"\nRENDERED 3x3 QA CONTACT SHEET: {QA_PNG}")

    print(f"\nDONE! Exported {len(exported_files)} armor overlay GLBs into {OUT_DIR}")


if __name__ == "__main__":
    main()
