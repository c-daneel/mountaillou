"""
MONTAILLOU: THE SEVEN HEARTHS — Crossroads, Brigand Camp & Ritual Ring Kit (Batch 3)
Blender 5.2.1 procedural studio-grade tabletop diorama sculpting script.

Sculpts, grounds at Z=0, applies miniature crevice wash/drybrush/AO, exports (.glb + mobile .json
at mobile_target_tris=8000), and renders 4-angle studio QA sheets for:
  1. kit_watch_chapel_knoll — Ruined Gothic Watch-Chapel on sculpted rocky knoll (6.0 x 5.2 x 4.9u)
  2. kit_palisade_wall_gate — Sharpened timber Brigand Camp palisade wall/gate  (4.2 x 0.85 x 2.2u)
  3. kit_palisade_corner    — 90-deg curved palisade corner + watch-post/torch  (3.4 x 3.4 x 2.2u)
  4. kit_spike_barricade    — Chevaux-de-frise spike barricade & weapon rack    (2.8 x 1.3 x 1.35u)
  5. kit_standing_stone_ring — Megalithic stone ring & glowing arcane dais      (4.8 x 4.8 x 2.1u, 2.6u hollow center)

Orientation: Front faces -Y, Up is +Z. Scale: 1.0 Blender unit = 1 tactical tile.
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
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
)


# ---------------------------------------------------------------------------
# Deterministic Noise & Shared Geological / Medieval BMesh Helpers
# ---------------------------------------------------------------------------

def _noise3(x, y, z, seed=0):
    s = float(seed) * 1.43
    a = math.sin(x * 4.7 + y * 3.9 + z * 5.3 + s)
    b = math.cos(x * 9.1 - y * 8.3 + z * 6.7 - s * 1.6)
    c = math.sin(x * 16.3 + y * 14.1 - z * 12.9 + s * 2.1)
    return a * 0.54 + b * 0.31 + c * 0.15


def _print_bbox(tag, objs):
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            w = mw @ v.co
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    sz = mx - mn
    print(f"[BBOX] {tag}: size=({sz.x:.2f}, {sz.y:.2f}, {sz.z:.2f}) min=({mn.x:.2f},{mn.y:.2f},{mn.z:.2f}) max=({mx.x:.2f},{mx.y:.2f},{mx.z:.2f})")


def bm_merge_tmp(dst_bm, tmp_bm):
    tmp_bm.verts.ensure_lookup_table()
    vmap = [dst_bm.verts.new(v.co) for v in tmp_bm.verts]
    for f in tmp_bm.faces:
        try:
            dst_bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass


def bm_add_rock(bm, center, radii, rot_mat3=None, seed=1, subdivs=1, flat_bottom=False, flat_top=False, strata=0.14):
    """Add an angular chiseled Pyrenean limestone boulder / cliff block into bm."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivs, radius=1.0)
    rx, ry, rz = float(radii[0]), float(radii[1]), float(radii[2])
    rng = random.Random(seed)
    # 4-6 broad geological cleavage planes for crisp tabletop rock facets
    planes = []
    for _ in range(5):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.7, 0.9)))
        if n.length > 1e-4:
            planes.append((n.normalized(), rng.uniform(0.68, 0.92)))

    for v in tmp.verts:
        p = v.co.copy()
        for pn, pd in planes:
            d = p.dot(pn)
            if d > pd:
                p -= pn * (d - pd) * 0.65
        n1 = _noise3(p.x * 1.4, p.y * 1.4, p.z * 1.4, seed)
        p *= (1.0 + n1 * 0.11)
        # Subtle horizontal stratification step
        st = math.sin(p.z * 5.2 + seed * 0.7) * strata * 0.16
        p.x = (p.x + st) * rx
        p.y = (p.y - st * 0.7) * ry
        p.z = p.z * rz
        if flat_bottom and p.z < -rz * 0.42:
            p.z = -rz * 0.42
        if flat_top and p.z > rz * 0.55:
            p.z = rz * 0.55
        v.co = p

    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    bm_merge_tmp(bm, tmp)
    tmp.free()


def bm_add_weathered_slab(bm, center, size, rot_mat3=None, bevel=0.016, wear=0.010, seed=1, flat_top=True):
    """Chiseled beveled limestone block / stair tread / coping stone."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    bmesh.ops.scale(tmp, vec=(sx, sy, sz), verts=tmp.verts)
    if bevel > 1e-5:
        eff_b = min(bevel, sx * 0.24, sy * 0.24, sz * 0.24)
        bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=eff_b, segments=1, affect="EDGES", clamp_overlap=True)
    hz = sz * 0.5
    if wear > 1e-5:
        for v in tmp.verts:
            v.co.x += _noise3(v.co.x * 2.5, v.co.y * 2.5, v.co.z * 2.5, seed) * wear
            v.co.y += _noise3(v.co.y * 2.7, v.co.z * 2.3, v.co.x * 2.4, seed + 13) * wear
            if not (flat_top and v.co.z > hz - 0.015):
                v.co.z += _noise3(v.co.z * 2.1, v.co.x * 2.6, v.co.y * 2.2, seed + 29) * wear * 0.65
    rm = rot_mat3.to_4x4() if rot_mat3 is not None else Matrix.Identity(4)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rm, verts=tmp.verts)
    bm_merge_tmp(bm, tmp)
    tmp.free()


def bm_add_moss_pad(bm, center, rx, ry, rz, rot_z=0.0, seed=1):
    """Low sculpted mossy turf cushion hugging rock ledges, stairs, or stone bases."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=1.0)
    for v in tmp.verts:
        p = v.co
        n = _noise3(p.x * 2.1, p.y * 2.1, p.z * 2.1, seed)
        px = p.x * rx * (1.0 + 0.18 * n)
        py = p.y * ry * (1.0 - 0.16 * n)
        pz = (max(-0.18, p.z) * rz) * (1.0 + 0.15 * abs(n))
        v.co = Vector((px, py, pz))
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(center)) @ rot_deg(0, 0, rot_z).to_4x4(), verts=tmp.verts)
    bm_merge_tmp(bm, tmp)
    tmp.free()


def bm_add_weed_tuft(bm, base_pos, scale=1.0, blades=6, seed=1):
    """Cluster of crisp sculpted miniature grass/weed blades sprouting from a base."""
    rng = random.Random(seed)
    bp = Vector(base_pos)
    for bi in range(blades):
        ang = (2.0 * math.pi * bi / blades) + rng.uniform(-0.35, 0.35)
        h = rng.uniform(0.14, 0.28) * scale
        lean = rng.uniform(0.06, 0.15) * scale
        w = rng.uniform(0.024, 0.038) * scale
        dx, dy = math.cos(ang), math.sin(ang)
        tx, ty = -dy, dx
        p0 = bp + Vector((dx * 0.015 * scale, dy * 0.015 * scale, 0.0))
        p_mid = p0 + Vector((dx * lean * 0.48, dy * lean * 0.48, h * 0.56))
        p_tip = p0 + Vector((dx * lean, dy * lean, h))
        v0l = bm.verts.new(p0 + Vector((tx * w, ty * w, 0.0)))
        v0r = bm.verts.new(p0 - Vector((tx * w, ty * w, 0.0)))
        v1l = bm.verts.new(p_mid + Vector((tx * w * 0.62, ty * w * 0.62, 0.0)))
        v1r = bm.verts.new(p_mid - Vector((tx * w * 0.62, ty * w * 0.62, 0.0)))
        vt = bm.verts.new(p_tip)
        # Double-sided slightly thickened wedge prism (watertight & readable from all angles)
        v0b = bm.verts.new(p0 - Vector((dx * 0.012 * scale, dy * 0.012 * scale, 0.0)))
        v1b = bm.verts.new(p_mid - Vector((dx * 0.008 * scale, dy * 0.008 * scale, 0.0)))
        bm.faces.new((v0l, v0r, v1r, v1l))
        bm.faces.new((v0r, v0b, v1b, v1r))
        bm.faces.new((v0b, v0l, v1l, v1b))
        bm.faces.new((v1l, v1r, vt))
        bm.faces.new((v1r, v1b, vt))
        bm.faces.new((v1b, v1l, vt))


def _pointed_arch_pts(half_w, spring_z, apex_z, half_segs=6):
    """
    Return 2D (u, z) curve points for a true Gothic pointed arch from right jamb (+half_w, spring_z)
    over pointed crown (0, apex_z) to left jamb (-half_w, spring_z).
    """
    h = max(0.05, apex_z - spring_z)
    # Equilateral / lancet arc: circle centered at (-xc, spring_z) passing through (+half_w, spring_z) and (0, apex_z)
    # R^2 = (half_w + xc)^2 = xc^2 + h^2  =>  xc = (h^2 - half_w^2) / (2 * half_w)
    xc = (h * h - half_w * half_w) / (2.0 * half_w)
    R = half_w + xc
    ang_top = math.atan2(h, xc)
    pts = []
    # Right side arc: angle 0 -> ang_top
    for i in range(half_segs + 1):
        a = ang_top * (i / float(half_segs))
        u = -xc + R * math.cos(a)
        z = spring_z + R * math.sin(a)
        pts.append((u, z))
    # Left side arc: mirror excluding duplicate crown
    for i in range(half_segs - 1, -1, -1):
        a = ang_top * (i / float(half_segs))
        u = xc - R * math.cos(a)
        z = spring_z + R * math.sin(a)
        pts.append((u, z))
    return pts


def bm_add_pointed_arch_window_wall(
    bm,
    origin,
    u_axis,
    n_axis,
    u_min,
    u_max,
    thickness,
    z_bot,
    z_top_fn,
    arch_u,
    arch_half_w,
    sill_z,
    arch_spring_z,
    arch_apex_z,
    half_segs=6,
    voussoir_bm=None,
    voussoir_depth=0.042,
):
    """Clean watertight Gothic wall with a pointed-arch window (sill_z > z_bot) or doorway (sill_z <= z_bot)."""
    origin = Vector(origin)
    u_ax = Vector(u_axis).normalized()
    n_ax = Vector(n_axis).normalized()
    # Ensure strictly right-handed (u_ax, n_ax, +Z) basis so all face windings point outward!
    if u_ax.cross(n_ax).z < 0.0:
        n_ax = -n_ax
    ht = thickness * 0.5

    def to_w(u, dn, z):
        return origin + u_ax * u + n_ax * dn + Vector((0.0, 0.0, z))

    def add_strip_wall(ua, ub, zb, top_fn, steps=4):
        if ub - ua < 1e-4:
            return
        tmp = bmesh.new()
        us = [ua + (ub - ua) * (i / float(steps)) for i in range(steps + 1)]
        fb, ft, bb, bt = [], [], [], []
        for u in us:
            zt = max(zb + 0.05, float(top_fn(u)))
            fb.append(tmp.verts.new(to_w(u, -ht, zb)))
            ft.append(tmp.verts.new(to_w(u, -ht, zt)))
            bb.append(tmp.verts.new(to_w(u, +ht, zb)))
            bt.append(tmp.verts.new(to_w(u, +ht, zt)))
        for i in range(steps):
            tmp.faces.new((fb[i], fb[i + 1], ft[i + 1], ft[i]))
            tmp.faces.new((bb[i + 1], bb[i], bt[i], bt[i + 1]))
            tmp.faces.new((ft[i], ft[i + 1], bt[i + 1], bt[i]))
            tmp.faces.new((bb[i], bb[i + 1], fb[i + 1], fb[i]))
        tmp.faces.new((bb[0], fb[0], ft[0], bt[0]))
        tmp.faces.new((fb[-1], bb[-1], bt[-1], ft[-1]))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        bm_merge_tmp(bm, tmp)
        tmp.free()

    u_left = arch_u - arch_half_w
    u_right = arch_u + arch_half_w
    add_strip_wall(u_min, u_left, z_bot, z_top_fn, steps=max(2, int((u_left - u_min) / 0.28)))
    add_strip_wall(u_right, u_max, z_bot, z_top_fn, steps=max(2, int((u_max - u_right) / 0.28)))

    if sill_z is not None and sill_z > z_bot + 0.03:
        add_strip_wall(u_left, u_right, z_bot, lambda _u: sill_z, steps=2)
        if voussoir_bm is not None:
            # Protruding beveled stone window sill
            sill_c = to_w(arch_u, 0.0, sill_z - 0.035)
            rot3 = Matrix((
                (u_ax.x, n_ax.x, 0.0),
                (u_ax.y, n_ax.y, 0.0),
                (u_ax.z, n_ax.z, 1.0),
            ))
            bm_add_chamfer_box(voussoir_bm, sill_c, (arch_half_w * 2.18, thickness + voussoir_depth * 2.4, 0.095), rot3, bevel=0.015)

    # Spandrel over pointed arch (built in isolated tmp bmesh for guaranteed outward normals)
    arch_curve = _pointed_arch_pts(arch_half_w, arch_spring_z, arch_apex_z, half_segs=half_segs)
    tmp_sp = bmesh.new()
    fi, fo, bi, bo = [], [], [], []
    for du, az in arch_curve:
        u = arch_u + du
        zt = max(az + 0.07, float(z_top_fn(u)))
        fi.append(tmp_sp.verts.new(to_w(u, -ht, az)))
        fo.append(tmp_sp.verts.new(to_w(u, -ht, zt)))
        bi.append(tmp_sp.verts.new(to_w(u, +ht, az)))
        bo.append(tmp_sp.verts.new(to_w(u, +ht, zt)))
    m = len(arch_curve)
    for i in range(m - 1):
        tmp_sp.faces.new((fi[i], fo[i], fo[i + 1], fi[i + 1]))
        tmp_sp.faces.new((bi[i + 1], bo[i + 1], bo[i], bi[i]))
        tmp_sp.faces.new((fi[i], fi[i + 1], bi[i + 1], bi[i]))
        tmp_sp.faces.new((fo[i + 1], fo[i], bo[i], bo[i + 1]))
    tmp_sp.faces.new((fi[0], bi[0], bo[0], fo[0]))
    tmp_sp.faces.new((fo[-1], bo[-1], bi[-1], fi[-1]))
    bmesh.ops.recalc_face_normals(tmp_sp, faces=tmp_sp.faces)
    bm_merge_tmp(bm, tmp_sp)
    tmp_sp.free()

    if voussoir_bm is not None:
        v_thick = thickness + voussoir_depth * 2.0
        for i in range(m - 1):
            u0, z0 = arch_u + arch_curve[i][0], arch_curve[i][1]
            u1, z1 = arch_u + arch_curve[i + 1][0], arch_curve[i + 1][1]
            um, zm = 0.5 * (u0 + u1), 0.5 * (z0 + z1)
            seg_len = math.hypot(u1 - u0, z1 - z0)
            if seg_len < 1e-4:
                continue
            t_u = (u1 - u0) / seg_len
            t_z = (z1 - z0) / seg_len
            out_u = t_z
            out_z = -t_u
            if out_z < 0.0:
                out_u, out_z = -out_u, -out_z
            rad_h = 0.135 if (i % 2 == 0) else 0.11
            center_w = to_w(um + out_u * (rad_h * 0.44), 0.0, zm + out_z * (rad_h * 0.44))
            ax_x = (u_ax * t_u + Vector((0.0, 0.0, t_z))).normalized()
            ax_z = (u_ax * out_u + Vector((0.0, 0.0, out_z))).normalized()
            ax_y = ax_z.cross(ax_x).normalized()
            rot3 = Matrix((
                (ax_x.x, ax_y.x, ax_z.x),
                (ax_x.y, ax_y.y, ax_z.y),
                (ax_x.z, ax_y.z, ax_z.z),
            ))
            bm_add_chamfer_box(voussoir_bm, center_w, (seg_len * 0.94, v_thick, rad_h), rot3, bevel=0.012)


def bm_add_ivy_cluster(bm_stem, bm_leaf, pts, leaf_count=18, leaf_scale=1.0, seed=1):
    """Meandering ivy vine stem + clustered pointed diamond leaves along 3D polyline."""
    rng = random.Random(seed)
    vpts = [Vector(p) for p in pts]
    rads = [0.022 * (1.0 - 0.45 * (i / max(1, len(vpts) - 1))) for i in range(len(vpts))]
    loft_tube(bm_stem, vpts, rads, segs=5, cap_start=True, cap_end=True)

    for li in range(leaf_count):
        t = rng.uniform(0.05, 0.98)
        fidx = t * (len(vpts) - 1)
        i0 = min(len(vpts) - 2, int(fidx))
        frac = fidx - i0
        pos = vpts[i0].lerp(vpts[i0 + 1], frac)
        off = Vector((rng.uniform(-0.11, 0.11), rng.uniform(-0.11, 0.11), rng.uniform(-0.08, 0.08))) * leaf_scale
        c = pos + off
        ls = rng.uniform(0.075, 0.135) * leaf_scale
        rot3 = rot_deg(rng.uniform(-55, 55), rng.uniform(-55, 55), rng.uniform(0, 360))
        # Crisp thickened 3D diamond ivy leaf (6 verts, watertight)
        local = [
            Vector((0.0, -ls * 0.55, 0.0)),
            Vector((ls * 0.48, 0.0, 0.014 * leaf_scale)),
            Vector((0.0, ls * 0.65, -0.010 * leaf_scale)),
            Vector((-ls * 0.48, 0.0, 0.014 * leaf_scale)),
            Vector((0.0, 0.0, 0.024 * leaf_scale)),
            Vector((0.0, 0.0, -0.018 * leaf_scale)),
        ]
        vs = [bm_leaf.verts.new(c + (rot3 @ p)) for p in local]
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
            bm_leaf.faces.new((vs[a], vs[b], vs[4]))
            bm_leaf.faces.new((vs[b], vs[a], vs[5]))


def bm_add_sharpened_log(bm_bark, bm_tip, p0, p1, radius, tip_len=0.34, segs=8, seed=1):
    """
    Create a bark-textured faceted pine palisade log from p0 to p1 with a separate
    hand-hewn pale heartwood sharpened stake tip (zero Z-fighting!).
    """
    rng = random.Random(seed)
    p0 = Vector(p0)
    p1 = Vector(p1)
    vec = p1 - p0
    total_len = vec.length
    if total_len < tip_len + 0.08:
        tip_len = total_len * 0.32
    axis = vec.normalized()
    ref = Vector((1, 0, 0)) if abs(axis.x) < 0.85 else Vector((0, 1, 0))
    ax = ref.cross(axis).normalized()
    ay = axis.cross(ax).normalized()

    shaft_len = total_len - tip_len
    n_rings = 5
    rings = []
    # Pre-seed slight bark ridges around circumference
    flutes = [1.0 + rng.uniform(-0.085, 0.095) for _ in range(segs)]
    for ri in range(n_rings):
        tz = ri / float(n_rings - 1)
        z_d = shaft_len * tz
        r_ring = radius * (1.03 - 0.07 * tz)
        bow_x = math.sin(tz * math.pi) * rng.uniform(-0.014, 0.014)
        bow_y = math.sin(tz * math.pi) * rng.uniform(-0.014, 0.014)
        center = p0 + axis * z_d + ax * bow_x + ay * bow_y
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            r_k = r_ring * flutes[k] * (1.0 + 0.025 * math.sin(tz * 9.0 + k))
            ring.append(bm_bark.verts.new(center + (ax * math.cos(a) + ay * math.sin(a)) * r_k))
        rings.append(ring)

    for ri in range(n_rings - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_bark.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bark.faces.new(list(reversed(rings[0])))
    bm_bark.faces.new(rings[-1])

    # Freshly hewn pale heartwood sharpened tip (inset 0.002 slightly overlapping collar so watertight)
    tip_base = p0 + axis * (shaft_len - 0.015)
    tip_mid = p0 + axis * (shaft_len + tip_len * 0.48)
    tip_apex = p1 + ax * rng.uniform(-0.012, 0.012) + ay * rng.uniform(-0.012, 0.012)
    r_tb = radius * 0.94
    r_tm = radius * 0.50
    tb_ring = []
    tm_ring = []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        # Subtle chisel flats on tip
        chisel = 0.90 if (k % 2 == 0) else 1.02
        tb_ring.append(bm_tip.verts.new(tip_base + (ax * math.cos(a) + ay * math.sin(a)) * (r_tb * chisel)))
        tm_ring.append(bm_tip.verts.new(tip_mid + (ax * math.cos(a) + ay * math.sin(a)) * (r_tm * chisel)))
    v_apex = bm_tip.verts.new(tip_apex)
    for k in range(segs):
        nk = (k + 1) % segs
        bm_tip.faces.new((tb_ring[k], tb_ring[nk], tm_ring[nk], tm_ring[k]))
        bm_tip.faces.new((tm_ring[k], tm_ring[nk], v_apex))
    bm_tip.faces.new(list(reversed(tb_ring)))


def bm_add_rope_lashing(bm, center, axis_a, axis_b, rad_u=0.145, rad_v=0.115, turns=3, rope_r=0.016):
    """Multi-turn sculpted hemp rope lashing around a beam/post intersection."""
    c = Vector(center)
    au = Vector(axis_a).normalized()
    av = Vector(axis_b).normalized()
    aw = au.cross(av).normalized()
    av = aw.cross(au).normalized()
    for ti in range(turns):
        shift = (ti - (turns - 1) * 0.5) * (rope_r * 1.95)
        ring_pts = []
        n_pts = 10
        for k in range(n_pts + 1):
            ang = 2.0 * math.pi * k / n_pts
            p = c + aw * shift + au * (math.cos(ang) * rad_u) + av * (math.sin(ang) * rad_v)
            ring_pts.append(p)
        loft_tube(bm, ring_pts, [rope_r] * len(ring_pts), segs=5, cap_start=False, cap_end=False)


# ===========================================================================
# MODEL 1: kit_watch_chapel_knoll (6.0u X x 5.2u Y x 4.9u Z)
# ===========================================================================

def build_kit_watch_chapel_knoll():
    clear_scene()
    rng = random.Random(301)
    objs = []

    # Matte medieval Pyrenean limestone & mossy forest ruin palette
    mat_rock = make_pbr_mat("WCK_CliffRock", "#686c66", metallic=0.0, roughness=0.88)
    mat_rock_d = make_pbr_mat("WCK_CliffRockDark", "#4d524c", metallic=0.0, roughness=0.90)
    mat_earth = make_pbr_mat("WCK_KnollEarth", "#4c4031", metallic=0.0, roughness=0.92)
    mat_wall = make_pbr_mat("WCK_ChapelStone", "#7e817a", metallic=0.0, roughness=0.84)
    mat_trim = make_pbr_mat("WCK_ChapelTrim", "#92948b", metallic=0.0, roughness=0.82)
    mat_flag = make_pbr_mat("WCK_Flagstone", "#6d716a", metallic=0.0, roughness=0.86)
    mat_moss = make_pbr_mat("WCK_Moss", "#465e32", metallic=0.0, roughness=0.89)
    mat_ivy_stem = make_pbr_mat("WCK_IvyStem", "#473b29", metallic=0.0, roughness=0.88)
    mat_ivy_leaf = make_pbr_mat("WCK_IvyLeaf", "#335229", metallic=0.0, roughness=0.82)
    mat_timber = make_pbr_mat("WCK_OldOak", "#4d3826", metallic=0.0, roughness=0.86)

    bm_rock = bmesh.new()
    bm_rock_d = bmesh.new()
    bm_earth = bmesh.new()
    bm_wall = bmesh.new()
    bm_trim = bmesh.new()
    bm_flag = bmesh.new()
    bm_moss = bmesh.new()
    bm_ivy_s = bmesh.new()
    bm_ivy_l = bmesh.new()
    bm_timber = bmesh.new()

    DECK_Z = 1.30

    # 1. Sculpted Tiered Stratified Limestone Knoll Core (6.0u X x 5.2u Y, flat top at Z=1.30)
    # Build a clean terraced octagonal-organic rock pedestal with stepped cliff strata
    segs = 28
    # (z, rx, ry, cy_offset)
    tiers = [
        (0.00, 2.86, 2.46, 0.02),
        (0.28, 2.78, 2.38, 0.04),
        (0.56, 2.52, 2.16, 0.10),
        (0.66, 2.44, 2.10, 0.12),
        (0.96, 2.28, 1.94, 0.16),
        (1.08, 2.18, 1.85, 0.18),
        (DECK_Z, 2.06, 1.74, 0.20),
    ]
    t_rings = []
    for ti, (tz, rx, ry, cyo) in enumerate(tiers):
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            # Carve a slight flat recess at the front -Y stair approach (around a = -pi/2)
            stair_notch = 1.0
            if sa < -0.55 and abs(ca) < 0.45 and ti >= 2:
                stair_notch = 0.88
            # Broad faceted cliff lobe undulations
            lobe = 1.0 + 0.055 * math.sin(a * 3.0 + 0.4) + 0.038 * math.cos(a * 5.0 - 0.8) + 0.022 * math.sin(a * 7.0 + ti * 0.6)
            px = ca * rx * lobe * stair_notch
            py = cyo + sa * ry * lobe * stair_notch
            # Clamp strictly inside 6.0 x 5.2 footprint
            px = max(-2.90, min(2.90, px))
            py = max(-2.48, min(2.48, py))
            pz = tz if ti in (0, len(tiers) - 1) else tz + 0.03 * math.sin(a * 4.0 + ti * 1.1)
            ring.append(bm_rock.verts.new(Vector((px, py, pz))))
        t_rings.append(ring)

    for ti in range(len(t_rings) - 1):
        ra, rb = t_rings[ti], t_rings[ti + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_rock.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    v_bot = bm_rock.verts.new(Vector((0.0, 0.02, 0.0)))
    v_top = bm_rock.verts.new(Vector((0.0, 0.20, DECK_Z)))
    for k in range(segs):
        nk = (k + 1) % segs
        bm_rock.faces.new((t_rings[0][nk], t_rings[0][k], v_bot))
        bm_rock.faces.new((t_rings[-1][k], t_rings[-1][nk], v_top))

    # Add sculpted stratified cliff buttress outcrops & boulders wrapping the knoll perimeter
    for bi in range(22):
        ang = (2.0 * math.pi * bi / 22.0) + rng.uniform(-0.08, 0.08)
        ca, sa = math.cos(ang), math.sin(ang)
        # Keep front stair corridor clear!
        if sa < -0.68 and abs(ca) < 0.42:
            continue
        tier_pick = bi % 3
        if tier_pick == 0:
            dist_x, dist_y, cz = 2.44, 2.08, 0.30
            rad = (rng.uniform(0.38, 0.56), rng.uniform(0.32, 0.48), rng.uniform(0.26, 0.40))
        elif tier_pick == 1:
            dist_x, dist_y, cz = 2.24, 1.90, 0.72
            rad = (rng.uniform(0.34, 0.52), rng.uniform(0.30, 0.44), rng.uniform(0.25, 0.38))
        else:
            dist_x, dist_y, cz = 2.06, 1.74, 1.04
            rad = (rng.uniform(0.28, 0.42), rng.uniform(0.24, 0.38), rng.uniform(0.21, 0.32))
        px = max(-2.46, min(2.46, ca * dist_x))
        py = max(-2.12, min(2.14, 0.10 + sa * dist_y))
        dst = bm_rock_d if (bi % 2 == 0) else bm_rock
        bm_add_rock(
            dst,
            Vector((px, py, cz)),
            rad,
            rot_mat3=rot_deg(rng.uniform(-6, 6), rng.uniform(-6, 6), math.degrees(ang) + rng.uniform(-25, 25)),
            seed=100 + bi,
            subdivs=1,
            flat_bottom=(tier_pick == 0),
            flat_top=(tier_pick == 2),
        )

    # Low earthen/mossy apron wedges tucked around the cliff base (Z=0..0.24)
    for ei in range(10):
        ang = (2.0 * math.pi * ei / 10.0) + 0.18
        ca, sa = math.cos(ang), math.sin(ang)
        if sa < -0.72 and abs(ca) < 0.40:
            continue
        bm_add_moss_pad(
            bm_earth,
            Vector((ca * 2.55, 0.08 + sa * 2.18, 0.08)),
            rng.uniform(0.45, 0.72),
            rng.uniform(0.36, 0.58),
            rng.uniform(0.14, 0.22),
            rot_z=math.degrees(ang),
            seed=200 + ei,
        )

    # 2. Wide Carved Stone Staircase climbing the front -Y face (Z=0.0..1.30)
    STAIR_CX = 0.0
    STAIR_W = 1.44
    N_STEPS = 8
    Y_BOT = -2.54
    Y_TOP = -1.24
    step_dy = (Y_TOP - Y_BOT) / float(N_STEPS)
    step_dz = DECK_Z / float(N_STEPS)

    # Solid sloped masonry stair core underneath steps so zero hollow gaps from side views
    for si in range(N_STEPS):
        z_top = (si + 1) * step_dz
        y_front = Y_BOT + si * step_dy
        y_back = Y_TOP + 0.18
        # Solid riser block down to Z=0
        bm_add_weathered_slab(
            bm_flag if si % 2 == 0 else bm_wall,
            Vector((STAIR_CX, 0.5 * (y_front + y_back), z_top * 0.5)),
            (STAIR_W, y_back - y_front, z_top),
            bevel=0.016,
            wear=0.008,
            seed=300 + si,
            flat_top=True,
        )
        # Carved split tread nosing slabs (2 stones per tread for medieval masonry feel!)
        split_x = rng.uniform(-0.14, 0.14)
        w_l = (STAIR_W * 0.5) + split_x - 0.01
        w_r = (STAIR_W * 0.5) - split_x - 0.01
        for side_i, (cx_s, ws) in enumerate([
            (STAIR_CX - STAIR_W * 0.5 + w_l * 0.5, w_l),
            (STAIR_CX + STAIR_W * 0.5 - w_r * 0.5, w_r),
        ]):
            bm_add_weathered_slab(
                bm_trim if (si + side_i) % 2 == 0 else bm_flag,
                Vector((cx_s, y_front + step_dy * 0.52, z_top - 0.032)),
                (ws, step_dy + 0.045, 0.078),
                bevel=0.014,
                wear=0.007,
                seed=340 + si * 3 + side_i,
                flat_top=True,
            )

    # Stepped Stone Retaining Cheek-Walls flanking the staircase (exactly like concept_v2_04b!)
    for sx in (-1.0, 1.0):
        cheek_x = STAIR_CX + sx * (STAIR_W * 0.5 + 0.17)
        for ci in range(4):
            ya = Y_BOT + ci * (Y_TOP - Y_BOT) * 0.25 - 0.04
            yb = Y_BOT + (ci + 1) * (Y_TOP - Y_BOT) * 0.25 + 0.04
            cz_top = 0.42 + ci * 0.34
            bm_add_weathered_slab(
                bm_wall,
                Vector((cheek_x, 0.5 * (ya + yb), cz_top * 0.5)),
                (0.32, (yb - ya) + 0.02, cz_top),
                bevel=0.018,
                wear=0.010,
                seed=380 + ci * 2 + (0 if sx < 0 else 1),
                flat_top=True,
            )
            # Coping cap stone on cheek wall
            bm_add_weathered_slab(
                bm_trim,
                Vector((cheek_x, 0.5 * (ya + yb), cz_top + 0.042)),
                (0.37, (yb - ya) + 0.05, 0.092),
                bevel=0.015,
                wear=0.007,
                seed=395 + ci * 2 + (0 if sx < 0 else 1),
                flat_top=True,
            )

    # 3. Sanctuary Deck Flagstones on top of the knoll (Z=1.30..1.35)
    for gx in range(-4, 5):
        for gy in range(-3, 4):
            fx = gx * 0.43 + rng.uniform(-0.02, 0.02)
            fy = 0.22 + gy * 0.45 + rng.uniform(-0.02, 0.02)
            if (fx / 1.98) ** 2 + ((fy - 0.20) / 1.66) ** 2 > 0.96:
                continue
            bm_add_weathered_slab(
                bm_flag if (gx + gy) % 2 == 0 else bm_rock,
                Vector((fx, fy, DECK_Z + 0.022)),
                (0.39, 0.41, 0.062),
                rot_mat3=rot_deg(0, 0, rng.uniform(-2.5, 2.5)),
                bevel=0.012,
                wear=0.005,
                seed=420 + gx * 11 + gy,
                flat_top=True,
            )

    # 4. Ruined Gothic Stone Chapel atop the sanctuary deck (Z=1.30..4.90)
    # Chapel interior nave: X in [-1.42, +1.42] (outer ~[-1.70, +1.70]), Y in [-0.88, +1.68] (outer ~[-1.16, +1.96])
    WALL_T = 0.28
    CX0, CX1 = -1.56, 1.56   # wall centerlines X (outer span 3.40u)
    CY0, CY1 = -1.02, 1.72   # wall centerlines Y (front=-1.02, rear=+1.72, outer span 3.02u)
    Z0 = DECK_Z + 0.02

    # 4A. FRONT (-Y) Gothic Pointed-Arch Portal Wall (rugged stepped ruined ashlar silhouette like concept_v2_04b!)
    def front_top_fn(u):
        # Stepped medieval broken gable courses over the pointed arch rather than a smooth parabola
        au = abs(u)
        if au < 0.34:
            h = 3.38
        elif au < 0.72:
            h = 3.16 if u < 0 else 3.06
        elif au < 1.14:
            h = 2.86 if u < 0 else 2.48
        else:
            h = 2.62 if u < 0 else 2.02
        return max(Z0 + 0.68, h)

    bm_add_pointed_arch_window_wall(
        bm_wall,
        origin=Vector((0.0, CY0, 0.0)),
        u_axis=Vector((1.0, 0.0, 0.0)),
        n_axis=Vector((0.0, 1.0, 0.0)),
        u_min=CX0 - WALL_T * 0.5,
        u_max=CX1 + WALL_T * 0.5,
        thickness=WALL_T,
        z_bot=Z0,
        z_top_fn=front_top_fn,
        arch_u=0.0,
        arch_half_w=0.56,
        sill_z=None,
        arch_spring_z=Z0 + 0.96,
        arch_apex_z=Z0 + 1.74,
        half_segs=6,
        voussoir_bm=bm_trim,
        voussoir_depth=0.042,
    )
    # Rugged individual broken ashlar cap stones perched along the ruined front wall crest!
    for cu, ch_add, cw in [(-1.38, 0.12, 0.34), (-0.94, 0.14, 0.32), (-0.42, 0.12, 0.30), (0.0, 0.14, 0.36), (0.48, 0.11, 0.30), (0.94, 0.10, 0.32)]:
        bm_add_weathered_slab(bm_trim, Vector((cu, CY0, front_top_fn(cu) + ch_add * 0.45)), (cw, WALL_T + 0.04, ch_add), bevel=0.012, wear=0.008, seed=510 + int(abs(cu * 10)))
    # Recessed stone threshold step at chapel entrance
    bm_add_weathered_slab(bm_trim, Vector((0.0, CY0 - 0.08, Z0 + 0.055)), (1.28, 0.44, 0.11), bevel=0.015, wear=0.005, seed=501)

    # 4B. REAR (+Y) Tall Gothic Gable Wall with Broken Tracery Window (rises to peak Z = 4.88!)
    def rear_gable_top_fn(u):
        # Tall Gothic pitched gable peaking at Z=4.88 with a weathered broken notch near right shoulder
        slope = 4.88 - abs(u) * 0.94
        if 0.48 < u < 1.15:
            slope -= 0.24 * math.sin((u - 0.48) / 0.67 * math.pi)
        return max(Z0 + 1.45, slope)

    bm_add_pointed_arch_window_wall(
        bm_wall,
        origin=Vector((0.0, CY1, 0.0)),
        u_axis=Vector((1.0, 0.0, 0.0)),
        n_axis=Vector((0.0, 1.0, 0.0)),
        u_min=CX0 - WALL_T * 0.5,
        u_max=CX1 + WALL_T * 0.5,
        thickness=WALL_T,
        z_bot=Z0,
        z_top_fn=rear_gable_top_fn,
        arch_u=0.0,
        arch_half_w=0.58,
        sill_z=Z0 + 0.88,
        arch_spring_z=Z0 + 1.78,
        arch_apex_z=Z0 + 2.66,
        half_segs=7,
        voussoir_bm=bm_trim,
        voussoir_depth=0.045,
    )
    # Broken Gothic Stone Tracery inside the rear gable lancet window!
    # Central mullion rising from sill up to Y-fork, plus broken right-side lancet & half oculus ring!
    bm_add_chamfer_box(bm_trim, Vector((0.0, CY1, Z0 + 1.54)), (0.078, 0.13, 1.32), bevel=0.012)
    # Left intact lancet sub-arch rib & broken right sub-arch rib
    bm_add_beam_between(bm_trim, Vector((0.0, CY1, Z0 + 2.08)), Vector((-0.34, CY1, Z0 + 2.34)), 0.12, 0.072, bevel=0.010)
    bm_add_beam_between(bm_trim, Vector((-0.34, CY1, Z0 + 2.34)), Vector((-0.56, CY1, Z0 + 1.98)), 0.12, 0.072, bevel=0.010)
    bm_add_beam_between(bm_trim, Vector((0.0, CY1, Z0 + 2.08)), Vector((0.28, CY1, Z0 + 2.28)), 0.12, 0.072, bevel=0.010)
    # Half-shattered upper rose oculus ring in the pointed gable head
    oc_c = Vector((0.0, CY1, Z0 + 2.36))
    oc_r = 0.165
    for ki in range(7):  # broken arc (7 of 10 segs)
        a0 = math.radians(30 + ki * 34)
        a1 = math.radians(30 + (ki + 1) * 34)
        p0 = oc_c + Vector((math.cos(a0) * oc_r, 0.0, math.sin(a0) * oc_r))
        p1 = oc_c + Vector((math.cos(a1) * oc_r, 0.0, math.sin(a1) * oc_r))
        bm_add_beam_between(bm_trim, p0, p1, 0.11, 0.064, bevel=0.008)

    # Gable stone coping stones climbing left & right slopes of the rear gable
    for sx in (-1.0, 1.0):
        n_cop = 5 if sx < 0 else 4
        for ci in range(n_cop):
            u_c = sx * (0.20 + ci * 0.36)
            zc = rear_gable_top_fn(u_c) + 0.03
            bm_add_weathered_slab(
                bm_trim,
                Vector((u_c, CY1, zc)),
                (0.36, WALL_T + 0.09, 0.105),
                rot_mat3=rot_deg(0, sx * 42.0, 0),
                bevel=0.014,
                wear=0.006,
                seed=540 + ci + (0 if sx < 0 else 10),
            )
    # Iconic broken stone cross finial stub at peak of rear gable (Z ~ 4.88)
    bm_add_weathered_slab(bm_trim, Vector((0.0, CY1, 4.78)), (0.24, 0.28, 0.24), bevel=0.016, wear=0.008, seed=559)

    # 4C. LEFT (-X) Nave Side Wall with TWO open Gothic pointed-arch lancet windows (matching concept_v2_04b!)
    # Split into 2 adjacent bay segments along Y in [CY0 + WALL_T*0.5, CY1 - WALL_T*0.5]
    y_mid = 0.5 * (CY0 + CY1)  # +0.35

    def left_wall_top(u):
        # Slopes gently from tall rear (u=+1.5 -> Z=3.45) to crumbled front (u=-0.9 -> Z=2.78)
        t = (u - CY0) / (CY1 - CY0)
        return Z0 + 1.56 + 0.68 * t + 0.10 * math.sin(u * 3.8)

    bm_add_pointed_arch_window_wall(
        bm_wall,
        origin=Vector((CX0, 0.0, 0.0)),
        u_axis=Vector((0.0, 1.0, 0.0)),
        n_axis=Vector((1.0, 0.0, 0.0)),
        u_min=CY0 + WALL_T * 0.45,
        u_max=y_mid,
        thickness=WALL_T,
        z_bot=Z0,
        z_top_fn=left_wall_top,
        arch_u=0.5 * (CY0 + y_mid) + 0.06,
        arch_half_w=0.33,
        sill_z=Z0 + 0.68,
        arch_spring_z=Z0 + 1.24,
        arch_apex_z=Z0 + 1.66,
        half_segs=5,
        voussoir_bm=bm_trim,
        voussoir_depth=0.036,
    )
    bm_add_pointed_arch_window_wall(
        bm_wall,
        origin=Vector((CX0, 0.0, 0.0)),
        u_axis=Vector((0.0, 1.0, 0.0)),
        n_axis=Vector((1.0, 0.0, 0.0)),
        u_min=y_mid,
        u_max=CY1 - WALL_T * 0.45,
        thickness=WALL_T,
        z_bot=Z0,
        z_top_fn=left_wall_top,
        arch_u=0.5 * (y_mid + CY1) - 0.04,
        arch_half_w=0.34,
        sill_z=Z0 + 0.68,
        arch_spring_z=Z0 + 1.32,
        arch_apex_z=Z0 + 1.76,
        half_segs=5,
        voussoir_bm=bm_trim,
        voussoir_depth=0.036,
    )

    # 4D. RIGHT (+X) Dramatically Collapsed Nave Wall: intact rear lancet bay + crumbling waist-high front ruin!
    def right_rear_top(u):
        t = (u - y_mid) / (CY1 - y_mid)
        return Z0 + 1.62 + 0.62 * t

    bm_add_pointed_arch_window_wall(
        bm_wall,
        origin=Vector((CX1, 0.0, 0.0)),
        u_axis=Vector((0.0, 1.0, 0.0)),
        n_axis=Vector((-1.0, 0.0, 0.0)),
        u_min=y_mid,
        u_max=CY1 - WALL_T * 0.45,
        thickness=WALL_T,
        z_bot=Z0,
        z_top_fn=right_rear_top,
        arch_u=0.5 * (y_mid + CY1) - 0.04,
        arch_half_w=0.33,
        sill_z=Z0 + 0.68,
        arch_spring_z=Z0 + 1.26,
        arch_apex_z=Z0 + 1.70,
        half_segs=5,
        voussoir_bm=bm_trim,
        voussoir_depth=0.036,
    )
    # Shattered front-right nave wall: stepped jagged ruin blocks descending from y_mid to CY0
    for ri in range(4):
        ya = CY0 + WALL_T * 0.45 + ri * ((y_mid - CY0 - WALL_T * 0.45) / 4.0)
        yb = CY0 + WALL_T * 0.45 + (ri + 1) * ((y_mid - CY0 - WALL_T * 0.45) / 4.0)
        rh = [0.66, 0.54, 0.86, 1.24][ri]
        bm_add_weathered_slab(
            bm_wall,
            Vector((CX1, 0.5 * (ya + yb), Z0 + rh * 0.5)),
            (WALL_T, (yb - ya) + 0.02, rh),
            bevel=0.016,
            wear=0.010,
            seed=580 + ri,
            flat_top=False,
        )

    # 4E. Exterior Stepped Gothic Buttresses (corner & mid-bay piers on both sides + rear!)
    buttress_specs = [
        # (x, y, sx, sy, h, dir_out)
        (CX0 - 0.22, CY0 - 0.04, 0.30, 0.34, 1.85),
        (CX0 - 0.24, y_mid, 0.32, 0.30, 2.02),
        (CX0 - 0.22, CY1 + 0.04, 0.30, 0.36, 2.38),
        (CX1 + 0.22, CY0 - 0.04, 0.30, 0.34, 1.15),
        (CX1 + 0.24, y_mid, 0.32, 0.30, 1.78),
        (CX1 + 0.22, CY1 + 0.04, 0.30, 0.36, 2.28),
        (-0.88, CY1 + 0.22, 0.30, 0.32, 2.48),
        (0.88, CY1 + 0.22, 0.30, 0.32, 2.24),
    ]
    for bi, (bx, by, bsx, bsy, bh) in enumerate(buttress_specs):
        # Lower wider plinth stage
        h1 = bh * 0.55
        bm_add_weathered_slab(bm_wall, Vector((bx, by, Z0 + h1 * 0.5)), (bsx * 1.14, bsy * 1.14, h1), bevel=0.016, wear=0.008, seed=600 + bi)
        # Upper stepped stage
        h2 = bh * 0.45
        bm_add_weathered_slab(bm_wall, Vector((bx * 0.96, by * 0.98, Z0 + h1 + h2 * 0.5)), (bsx * 0.86, bsy * 0.86, h2), bevel=0.014, wear=0.007, seed=620 + bi)
        # Sloped stone weathering cap
        bm_add_weathered_slab(bm_trim, Vector((bx * 0.96, by * 0.98, Z0 + bh + 0.04)), (bsx * 0.94, bsy * 0.94, 0.09), bevel=0.012, wear=0.005, seed=640 + bi)

    # Scattered protruding dressed masonry quoin/ashlar stones along chapel exterior for drybrush texture
    for qi in range(18):
        side = qi % 4
        if side == 0:
            p = Vector((rng.uniform(-1.35, 1.35), CY0 - WALL_T * 0.5 - 0.018, Z0 + rng.uniform(0.25, 1.55)))
            if abs(p.x) < 0.66:
                continue
            sz = (rng.uniform(0.22, 0.36), 0.055, rng.uniform(0.14, 0.22))
        elif side == 1:
            p = Vector((rng.uniform(-1.35, 1.35), CY1 + WALL_T * 0.5 + 0.018, Z0 + rng.uniform(0.25, 2.40)))
            if abs(p.x) < 0.68 and p.z > Z0 + 0.82:
                continue
            sz = (rng.uniform(0.24, 0.38), 0.055, rng.uniform(0.14, 0.22))
        elif side == 2:
            p = Vector((CX0 - WALL_T * 0.5 - 0.018, rng.uniform(CY0 + 0.2, CY1 - 0.2), Z0 + rng.uniform(0.20, 0.62)))
            sz = (0.055, rng.uniform(0.22, 0.36), rng.uniform(0.14, 0.22))
        else:
            p = Vector((CX1 + WALL_T * 0.5 + 0.018, rng.uniform(CY0 + 0.2, CY1 - 0.2), Z0 + rng.uniform(0.20, 0.62)))
            sz = (0.055, rng.uniform(0.22, 0.36), rng.uniform(0.14, 0.22))
        bm_add_chamfer_box(bm_trim if qi % 2 == 0 else bm_rock, p, sz, bevel=0.012)

    # 4F. Shattered Gothic Stone Roof Vault Ribs & Broken Timber Rafters!
    # Transverse stone arch rib stubs springing inward from left & right walls at y = y_mid and y = CY1 - 0.35
    rib_specs = [
        # (start_x, dir_x, y, z_spring, reach_u, rise_z, segs_n)
        (CX0 + 0.12, +1.0, y_mid, Z0 + 1.72, 1.05, 0.92, 5),
        (CX1 - 0.12, -1.0, y_mid, Z0 + 1.56, 0.72, 0.58, 4),
        (CX0 + 0.12, +1.0, CY1 - 0.52, Z0 + 1.88, 1.22, 1.06, 6),
        (CX1 - 0.12, -1.0, CY1 - 0.52, Z0 + 1.84, 0.95, 0.86, 5),
    ]
    for sx, dx, ry, zs, reach, rise, sn in rib_specs:
        # Carved wall corbel supporting the rib
        bm_add_chamfer_box(bm_trim, Vector((sx + dx * 0.06, ry, zs - 0.10)), (0.20, 0.22, 0.20), bevel=0.015)
        prev = Vector((sx, ry, zs))
        for si in range(1, sn + 1):
            t = si / float(sn)
            # Pointed Gothic arch curve sweeping upward & inward
            px = sx + dx * reach * (t ** 0.92)
            pz = zs + rise * math.sin(t * math.pi * 0.52)
            cur = Vector((px, ry, pz))
            bm_add_beam_between(bm_trim, prev, cur, 0.16, 0.19, bevel=0.014)
            prev = cur

    # Charred/weathered broken oak roof beams wedged in the rear-left gable corner
    bm_add_beam_between(bm_timber, Vector((CX0 + 0.06, CY1 - 0.16, Z0 + 2.02)), Vector((-0.38, CY1 - 0.22, Z0 + 2.98)), 0.12, 0.14, bevel=0.010)
    bm_add_beam_between(bm_timber, Vector((CX0 + 0.06, y_mid + 0.35, Z0 + 1.85)), Vector((-0.65, CY1 - 0.35, Z0 + 2.55)), 0.11, 0.12, bevel=0.010)

    # 4G. Cracked Interior Altar Plinth & Tumbled Masonry Rubble Piles
    bm_add_weathered_slab(bm_trim, Vector((0.0, CY1 - 0.58, Z0 + 0.22)), (1.06, 0.54, 0.44), bevel=0.018, wear=0.010, seed=701)
    bm_add_weathered_slab(bm_flag, Vector((-0.04, CY1 - 0.56, Z0 + 0.47)), (1.16, 0.62, 0.09), rot_mat3=rot_deg(2.0, -3.5, 2.0), bevel=0.015, wear=0.008, seed=702)

    # Fallen carved masonry blocks & rubble inside the nave and spilling down the collapsed right corner
    rubble_spots = [
        (0.95, -0.35, Z0 + 0.16), (1.18, -0.10, Z0 + 0.22), (0.82, 0.18, Z0 + 0.14),
        (1.24, -0.58, Z0 + 0.15), (0.55, -0.52, Z0 + 0.12), (-0.98, 0.42, Z0 + 0.14),
        (-1.12, -0.30, Z0 + 0.15), (1.68, -0.45, DECK_Z + 0.12), (1.82, -0.15, DECK_Z + 0.08),
        (-1.72, -0.82, DECK_Z + 0.10), (0.28, 0.72, Z0 + 0.12), (-0.42, 0.92, Z0 + 0.14),
    ]
    for ri, (rx, ry, rz) in enumerate(rubble_spots):
        bm_add_weathered_slab(
            bm_wall if ri % 2 == 0 else bm_trim,
            Vector((rx, ry, rz)),
            (rng.uniform(0.22, 0.40), rng.uniform(0.18, 0.34), rng.uniform(0.14, 0.26)),
            rot_mat3=rot_deg(rng.uniform(-18, 18), rng.uniform(-18, 18), rng.uniform(0, 180)),
            bevel=0.014,
            wear=0.009,
            seed=720 + ri,
            flat_top=False,
        )

    # 5. Lush Trailing Ivy Vines & Multi-Lobe Moss Cushions draping the Gothic ruin & cliff ledges!
    ivy_paths = [
        # Climbing front-left corner & thickly draping over front arch shoulder
        [(-1.72, -1.10, DECK_Z), (-1.74, -1.06, Z0 + 0.72), (-1.66, -1.16, Z0 + 1.48), (-1.18, -1.17, Z0 + 1.80), (-0.62, -1.16, Z0 + 1.98)],
        # Draping thickly across left nave wall crest & windows (concept_v2_04b signature!)
        [(-1.72, 1.25, Z0 + 2.15), (-1.73, 0.62, Z0 + 1.98), (-1.74, -0.08, Z0 + 1.72), (-1.74, -0.62, Z0 + 1.32), (-1.82, -0.82, DECK_Z + 0.12)],
        # Cascading from rear-left gable down the outer cliff face!
        [(-1.55, 1.86, Z0 + 2.45), (-1.75, 1.65, Z0 + 1.72), (-1.86, 1.32, DECK_Z + 0.25), (-2.12, 1.15, 0.82), (-2.34, 1.05, 0.35)],
        # Climbing right-rear broken arch
        [(1.72, 1.62, DECK_Z), (1.74, 1.45, Z0 + 0.92), (1.68, 1.12, Z0 + 1.68), (1.42, 0.98, Z0 + 1.95)],
        # Spilling down front-left & front-right stair cheeks & cliffs
        [(-1.12, -1.35, DECK_Z + 0.08), (-1.20, -1.78, 0.86), (-1.38, -2.02, 0.42)],
        [(1.12, -1.35, DECK_Z + 0.06), (1.26, -1.72, 0.78), (1.48, -1.96, 0.36)],
    ]
    for ii, path in enumerate(ivy_paths):
        bm_add_ivy_cluster(bm_ivy_s, bm_ivy_l, path, leaf_count=26, leaf_scale=1.18, seed=800 + ii * 19)

    # Clustered organic multi-lobe moss pads hugging cliff ledges, stair cheeks & ruined wall tops
    moss_spots = [
        (-1.80, -1.32, 1.15, 0.36, 0.28, 0.08),
        (1.70, -1.28, 1.14, 0.38, 0.28, 0.08),
        (-2.14, -0.20, 0.86, 0.40, 0.32, 0.09),
        (2.12, 0.35, 0.84, 0.42, 0.30, 0.09),
        (-1.40, 1.96, 0.94, 0.44, 0.30, 0.09),
        (1.34, 1.98, 0.90, 0.42, 0.30, 0.08),
        (-0.98, -2.12, 0.42, 0.28, 0.22, 0.07),
        (1.02, -2.10, 0.40, 0.30, 0.24, 0.07),
        (1.56, -0.58, Z0 + 0.66, 0.22, 0.24, 0.07),
        (-1.56, -0.55, Z0 + 1.66, 0.22, 0.26, 0.07),
    ]
    for mi, (mx, my, mz, rx, ry, rz) in enumerate(moss_spots):
        bm_add_moss_pad(bm_moss, Vector((mx, my, mz)), rx, ry, rz, rot_z=rng.uniform(0, 180), seed=860 + mi)
        bm_add_moss_pad(bm_moss, Vector((mx + rng.uniform(-0.16, 0.16), my + rng.uniform(-0.14, 0.14), mz - 0.02)), rx * 0.65, ry * 0.65, rz * 0.85, rot_z=rng.uniform(0, 180), seed=880 + mi)

    for wi in range(14):
        ang = rng.uniform(0.0, 2.0 * math.pi)
        ca, sa = math.cos(ang), math.sin(ang)
        if sa < -0.68 and abs(ca) < 0.42:
            continue
        bm_add_weed_tuft(bm_moss, Vector((ca * 2.55, 0.06 + sa * 2.20, 0.02)), scale=rng.uniform(0.85, 1.35), blades=5, seed=900 + wi)

    objs.append(make_bmesh_obj("WCK_CliffRock", bm_rock, mat_rock, smooth=False))
    objs.append(make_bmesh_obj("WCK_CliffRockDark", bm_rock_d, mat_rock_d, smooth=False))
    objs.append(make_bmesh_obj("WCK_KnollEarth", bm_earth, mat_earth, smooth=False))
    objs.append(make_bmesh_obj("WCK_ChapelWalls", bm_wall, mat_wall, smooth=False))
    objs.append(make_bmesh_obj("WCK_ChapelTrim", bm_trim, mat_trim, smooth=False))
    objs.append(make_bmesh_obj("WCK_Flagstones", bm_flag, mat_flag, smooth=False))
    objs.append(make_bmesh_obj("WCK_Moss", bm_moss, mat_moss, smooth=False))
    objs.append(make_bmesh_obj("WCK_IvyStems", bm_ivy_s, mat_ivy_stem, smooth=True))
    objs.append(make_bmesh_obj("WCK_IvyLeaves", bm_ivy_l, mat_ivy_leaf, smooth=False))
    objs.append(make_bmesh_obj("WCK_BrokenTimbers", bm_timber, mat_timber, smooth=False))

    _print_bbox("kit_watch_chapel_knoll", objs)
    export_and_verify_terrain("kit_watch_chapel_knoll", objs, mobile_target_tris=8000)


# ===========================================================================
# SHARED PALISADE CONSTANTS (Guarantees 1:1 seamless match between wall & corner)
# ===========================================================================
PAL_LOG_R = 0.112
PAL_Z_BEAM_LOW = 0.56
PAL_Z_BEAM_HIGH = 1.44


# ===========================================================================
# MODEL 2: kit_palisade_wall_gate (4.2u X x 0.85u Y x 2.2u Z)
# ===========================================================================

def build_kit_palisade_wall_gate():
    clear_scene()
    rng = random.Random(302)
    objs = []

    mat_bark = make_pbr_mat("PWG_PineBark", "#4c3827", metallic=0.0, roughness=0.88)
    mat_bark_d = make_pbr_mat("PWG_PineBarkDark", "#3c2b1e", metallic=0.0, roughness=0.90)
    mat_tip = make_pbr_mat("PWG_FreshWood", "#b89566", metallic=0.0, roughness=0.80)
    mat_beam = make_pbr_mat("PWG_CrossBeam", "#5b432e", metallic=0.0, roughness=0.86)
    mat_rope = make_pbr_mat("PWG_HempRope", "#a68e62", metallic=0.0, roughness=0.90)
    mat_iron = make_pbr_mat("PWG_WroughtIron", "#2b2f35", metallic=0.72, roughness=0.50, mobile_mat_type=1)
    mat_earth = make_pbr_mat("PWG_EarthBerm", "#4a3e30", metallic=0.0, roughness=0.92)
    mat_stone = make_pbr_mat("PWG_RubbleStone", "#6b6e68", metallic=0.0, roughness=0.86)
    mat_weed = make_pbr_mat("PWG_Weeds", "#4b6233", metallic=0.0, roughness=0.88)

    bm_bark = bmesh.new()
    bm_bark_d = bmesh.new()
    bm_tip = bmesh.new()
    bm_beam = bmesh.new()
    bm_rope = bmesh.new()
    bm_iron = bmesh.new()
    bm_earth = bmesh.new()
    bm_stone = bmesh.new()
    bm_weed = bmesh.new()

    # 1. Low Packed Earth Berm grounding the palisade (exact 4.2u X x 0.84u Y, Z=0..0.14)
    n_eb = 14
    for ei in range(n_eb):
        ex = -1.84 + (3.68 * ei / float(n_eb - 1))
        bm_add_moss_pad(
            bm_earth,
            Vector((ex, 0.03 + rng.uniform(-0.03, 0.04), 0.05)),
            rng.uniform(0.20, 0.26),
            rng.uniform(0.26, 0.34),
            rng.uniform(0.08, 0.12),
            rot_z=rng.uniform(-12, 12),
            seed=100 + ei,
        )

    # 2. Jagged Row of 20 Tightly-Nested Bark-Textured Sharpened Pine Logs (X in [-2.08, +2.08])
    n_logs = 20
    x_start, x_end = -1.94, 1.94
    log_xs = [x_start + (x_end - x_start) * (i / float(n_logs - 1)) for i in range(n_logs)]
    # Central reinforced gate-wicket posts at index 6 and 13
    for i, lx in enumerate(log_xs):
        is_end = (i == 0 or i == n_logs - 1)
        is_gatepost = (i == 6 or i == 13)
        is_gate_leaf = (7 <= i <= 12)
        if is_gatepost:
            h = 2.18
            rad = PAL_LOG_R * 1.16
            y_off = -0.02
        elif is_end:
            h = 2.08
            rad = PAL_LOG_R * 1.08
            y_off = 0.0
        elif is_gate_leaf:
            # Slightly arched brigand camp gate profile peaking toward center
            d_mid = abs(i - 9.5)
            h = 2.02 - d_mid * 0.045 + rng.uniform(-0.04, 0.04)
            rad = PAL_LOG_R * 0.96
            y_off = 0.035  # recessed slightly between gateposts so gate leaf reads clearly!
        else:
            h = rng.uniform(1.78, 2.14)
            rad = PAL_LOG_R * rng.uniform(0.95, 1.06)
            y_off = rng.uniform(-0.025, 0.025)

        lean_x = 0.0 if (is_end or is_gatepost) else rng.uniform(-0.035, 0.035)
        lean_y = -0.045 if (not is_gate_leaf and not is_end) else rng.uniform(-0.02, 0.02)
        dst_bark = bm_bark_d if (i % 3 == 0 or is_gatepost) else bm_bark
        bm_add_sharpened_log(
            dst_bark,
            bm_tip,
            Vector((lx, y_off, 0.0)),
            Vector((lx + lean_x, y_off + lean_y, h)),
            radius=rad,
            tip_len=0.34 if not is_gatepost else 0.30,
            segs=8,
            seed=200 + i * 7,
        )

    # 3. Horizontal Lashed Crossbeams (standardized Z=0.56 & Z=1.44 so corners align cleanly!)
    # Outer horizontal logs (front -Y face, split cleanly around gate leaf so gate looks operable!)
    for zb in (PAL_Z_BEAM_LOW, PAL_Z_BEAM_HIGH):
        # Continuous inner (+Y) main rail across left & right flanks + heavy removable wooden gate drop-bar!
        bm_add_cyl_between(bm_beam, Vector((-2.06, 0.155, zb)), Vector((-0.66, 0.155, zb)), 0.068, 0.065, segs=8)
        bm_add_cyl_between(bm_beam, Vector((0.66, 0.155, zb)), Vector((2.06, 0.155, zb)), 0.065, 0.068, segs=8)
        # Outer (-Y) horizontal timber rails on left & right sections
        bm_add_cyl_between(bm_beam, Vector((-2.04, -0.145, zb)), Vector((-0.72, -0.145, zb)), 0.056, 0.054, segs=7)
        bm_add_cyl_between(bm_beam, Vector((0.72, -0.145, zb)), Vector((2.04, -0.145, zb)), 0.054, 0.056, segs=7)
        # Gate-leaf horizontal oak plank cleats (on +Y inner face & -Y outer face)
        bm_add_chamfer_box(bm_beam, Vector((0.0, 0.145, zb)), (1.26, 0.075, 0.115), bevel=0.010)
        bm_add_chamfer_box(bm_beam, Vector((0.0, -0.095, zb)), (1.24, 0.055, 0.095), bevel=0.008)

    # Heavy removable oak drop-bar latched across the inner gateposts at Z = 0.98
    bm_add_chamfer_box(bm_beam, Vector((0.0, 0.225, 0.98)), (1.76, 0.088, 0.112), bevel=0.012)
    # Wrought-iron gate hinge straps & bar brackets (zero Z-fighting, proud of timber!)
    for sx in (-1.0, 1.0):
        gx = sx * 0.72
        bm_add_chamfer_box(bm_iron, Vector((gx, 0.195, 0.98)), (0.14, 0.12, 0.17), bevel=0.008)
        for zb in (PAL_Z_BEAM_LOW, PAL_Z_BEAM_HIGH):
            bm_add_chamfer_box(bm_iron, Vector((sx * 0.44, -0.132, zb)), (0.46, 0.028, 0.058), bevel=0.004)
            bm_add_chamfer_box(bm_iron, Vector((sx * 0.44, 0.192, zb)), (0.46, 0.028, 0.058), bevel=0.004)
    # Diagonal oak Z-brace on inner face of gate leaf
    bm_add_beam_between(bm_beam, Vector((-0.55, 0.145, PAL_Z_BEAM_LOW + 0.04)), Vector((0.55, 0.145, PAL_Z_BEAM_HIGH - 0.04)), 0.068, 0.095, bevel=0.008)

    # 4. Hemp Rope Lashings binding logs to crossbeams
    lash_xs = [-1.92, -1.42, -0.94, -0.72, 0.72, 0.94, 1.42, 1.92]
    for li, rx in enumerate(lash_xs):
        for zb in (PAL_Z_BEAM_LOW, PAL_Z_BEAM_HIGH):
            bm_add_rope_lashing(
                bm_rope,
                Vector((rx, 0.01, zb)),
                Vector((0.0, 1.0, 0.0)),
                Vector((0.0, 0.0, 1.0)),
                rad_u=0.205,
                rad_v=0.088,
                turns=3,
                rope_r=0.015,
            )

    # 5. Angled Inner Bracing Struts (+Y side, strictly within Y <= +0.42!)
    strut_xs = [-1.62, -0.72, 0.72, 1.62]
    for si, sx in enumerate(strut_xs):
        top_p = Vector((sx, 0.14, PAL_Z_BEAM_HIGH - 0.04))
        bot_p = Vector((sx, 0.395, 0.02))
        bm_add_cyl_between(bm_beam, bot_p, top_p, 0.056, 0.050, segs=7)
        # Driven anchor stake pinning the foot of each brace
        bm_add_sharpened_log(
            bm_bark_d,
            bm_tip,
            Vector((sx, 0.405, 0.0)),
            Vector((sx, 0.38, 0.42)),
            radius=0.042,
            tip_len=0.11,
            segs=6,
            seed=350 + si,
        )
        bm_add_rope_lashing(bm_rope, Vector((sx, 0.365, 0.20)), Vector((1, 0, 0)), Vector((0, 0, 1)), rad_u=0.075, rad_v=0.068, turns=2, rope_r=0.013)

    # 6. Base Rubble Stones & Camp Weeds along front & back edges (strictly within footprint!)
    for ri in range(14):
        rx = rng.uniform(-1.98, 1.98)
        ry = rng.choice([-1.0, 1.0]) * rng.uniform(0.14, 0.32)
        bm_add_rock(
            bm_stone,
            Vector((rx, ry, 0.06)),
            (rng.uniform(0.08, 0.16), rng.uniform(0.07, 0.14), rng.uniform(0.05, 0.10)),
            rot_mat3=rot_deg(0, 0, rng.uniform(0, 180)),
            seed=400 + ri,
            subdivs=1,
            flat_bottom=True,
        )
    for wi in range(12):
        wx = rng.uniform(-1.95, 1.95)
        wy = rng.choice([-1.0, 1.0]) * rng.uniform(0.16, 0.33)
        bm_add_weed_tuft(bm_weed, Vector((wx, wy, 0.02)), scale=rng.uniform(0.8, 1.25), blades=5, seed=450 + wi)

    objs.append(make_bmesh_obj("PWG_LogsBark", bm_bark, mat_bark, smooth=False))
    objs.append(make_bmesh_obj("PWG_LogsBarkDark", bm_bark_d, mat_bark_d, smooth=False))
    objs.append(make_bmesh_obj("PWG_SharpenedTips", bm_tip, mat_tip, smooth=False))
    objs.append(make_bmesh_obj("PWG_CrossBeams", bm_beam, mat_beam, smooth=False))
    objs.append(make_bmesh_obj("PWG_HempRope", bm_rope, mat_rope, smooth=True))
    objs.append(make_bmesh_obj("PWG_IronHardware", bm_iron, mat_iron, smooth=False))
    objs.append(make_bmesh_obj("PWG_EarthBerm", bm_earth, mat_earth, smooth=False))
    objs.append(make_bmesh_obj("PWG_BaseRubble", bm_stone, mat_stone, smooth=False))
    objs.append(make_bmesh_obj("PWG_Weeds", bm_weed, mat_weed, smooth=False))

    _print_bbox("kit_palisade_wall_gate", objs)
    export_and_verify_terrain("kit_palisade_wall_gate", objs, mobile_target_tris=8000)


# ===========================================================================
# MODEL 3: kit_palisade_corner (3.4u X x 3.4u Y x 2.2u Z)
# ===========================================================================

def build_kit_palisade_corner():
    clear_scene()
    rng = random.Random(303)
    objs = []

    mat_bark = make_pbr_mat("PCN_PineBark", "#4c3827", metallic=0.0, roughness=0.88)
    mat_bark_d = make_pbr_mat("PCN_PineBarkDark", "#3c2b1e", metallic=0.0, roughness=0.90)
    mat_tip = make_pbr_mat("PCN_FreshWood", "#b89566", metallic=0.0, roughness=0.80)
    mat_beam = make_pbr_mat("PCN_CrossBeam", "#5b432e", metallic=0.0, roughness=0.86)
    mat_rope = make_pbr_mat("PCN_HempRope", "#a68e62", metallic=0.0, roughness=0.90)
    mat_iron = make_pbr_mat("PCN_WroughtIron", "#2b2f35", metallic=0.72, roughness=0.50, mobile_mat_type=1)
    mat_flame = make_pbr_mat("PCN_TorchFlame", "#ffb338", metallic=0.0, roughness=0.25, emission_hex="#ff8c1a", emission_strength=3.6, mobile_mat_type=3)
    mat_earth = make_pbr_mat("PCN_EarthBerm", "#4a3e30", metallic=0.0, roughness=0.92)
    mat_stone = make_pbr_mat("PCN_RubbleStone", "#6b6e68", metallic=0.0, roughness=0.86)
    mat_weed = make_pbr_mat("PCN_Weeds", "#4b6233", metallic=0.0, roughness=0.88)

    bm_bark = bmesh.new()
    bm_bark_d = bmesh.new()
    bm_tip = bmesh.new()
    bm_beam = bmesh.new()
    bm_rope = bmesh.new()
    bm_iron = bmesh.new()
    bm_flame = bmesh.new()
    bm_earth = bmesh.new()
    bm_stone = bmesh.new()
    bm_weed = bmesh.new()

    # 1. Build 90-degree smooth curved palisade path (exact 3.4u x 3.4u footprint: X in [-1.7, +1.7], Y in [-1.7, +1.7])
    # Arm A (front -Y): straight from (+1.48, -1.36) -> (-0.28, -1.36)
    # Curved 90° bend centered at (-0.28, -0.28), radius R = 1.08, sweeping angle -90° -> -180°
    # Arm B (left -X): straight from (-1.36, -0.28) -> (-1.36, +1.48)
    path_pts = []     # list of (pos_2d, outward_normal_2d)
    # Arm A: 9 logs along front -Y
    for i in range(9):
        t = i / 8.0
        px = 1.48 + (-0.28 - 1.48) * t
        py = -1.36
        path_pts.append((Vector((px, py, 0.0)), Vector((0.0, -1.0, 0.0))))
    # Curved bend: 8 intermediate logs
    arc_c = Vector((-0.28, -0.28, 0.0))
    arc_r = 1.08
    for i in range(1, 9):
        ang = -math.pi * 0.5 - (math.pi * 0.5) * (i / 9.0)
        ca, sa = math.cos(ang), math.sin(ang)
        p = arc_c + Vector((ca * arc_r, sa * arc_r, 0.0))
        path_pts.append((p, Vector((ca, sa, 0.0))))
    # Arm B: 9 logs along left -X
    for i in range(9):
        t = i / 8.0
        px = -1.36
        py = -0.28 + (1.48 - (-0.28)) * t
        path_pts.append((Vector((px, py, 0.0)), Vector((-1.0, 0.0, 0.0))))

    # 2. Place matching bark-textured sharpened logs along the curved 90-deg enclosure
    for i, (pt, n_out) in enumerate(path_pts):
        is_end = (i == 0 or i == len(path_pts) - 1)
        is_bend_center = (i == 12 or i == 13)
        if is_end:
            h = 2.08
            rad = PAL_LOG_R * 1.08
        elif is_bend_center:
            h = 2.18
            rad = PAL_LOG_R * 1.12
        else:
            h = rng.uniform(1.80, 2.12)
            rad = PAL_LOG_R * rng.uniform(0.95, 1.05)

        lean = n_out * (0.045 if not is_end else 0.0)
        dst_bark = bm_bark_d if (i % 3 == 0) else bm_bark
        bm_add_sharpened_log(
            dst_bark,
            bm_tip,
            pt,
            pt + lean + Vector((0.0, 0.0, h)),
            radius=rad,
            tip_len=0.33,
            segs=8,
            seed=300 + i * 5,
        )

    # 3. Segmented Curved Inner & Outer Crossbeams at exact PAL_Z_BEAM_LOW (0.56) & PAL_Z_BEAM_HIGH (1.44)!
    for zb in (PAL_Z_BEAM_LOW, PAL_Z_BEAM_HIGH):
        inner_pts = [pt - n_out * 0.155 + Vector((0.0, 0.0, zb)) for pt, n_out in path_pts]
        outer_pts = [pt + n_out * 0.145 + Vector((0.0, 0.0, zb)) for pt, n_out in path_pts]
        loft_tube(bm_beam, inner_pts, [0.066] * len(inner_pts), segs=7, cap_start=True, cap_end=True)
        loft_tube(bm_beam, outer_pts, [0.054] * len(outer_pts), segs=7, cap_start=True, cap_end=True)

    # Hemp rope lashings every 3rd log
    for i in range(0, len(path_pts), 3):
        pt, n_out = path_pts[i]
        for zb in (PAL_Z_BEAM_LOW, PAL_Z_BEAM_HIGH):
            bm_add_rope_lashing(
                bm_rope,
                pt + Vector((0.0, 0.0, zb)),
                n_out,
                Vector((0.0, 0.0, 1.0)),
                rad_u=0.20,
                rad_v=0.088,
                turns=3,
                rope_r=0.015,
            )

    # 4. Angled Inner Bracing Struts along both arms
    for idx in (2, 6, 19, 23):
        pt, n_out = path_pts[idx]
        p_top = pt - n_out * 0.15 + Vector((0.0, 0.0, PAL_Z_BEAM_HIGH - 0.04))
        p_bot = pt - n_out * 0.56 + Vector((0.0, 0.0, 0.02))
        bm_add_cyl_between(bm_beam, p_bot, p_top, 0.056, 0.050, segs=7)
        bm_add_sharpened_log(
            bm_bark_d, bm_tip,
            p_bot - n_out * 0.04,
            p_bot + Vector((0.0, 0.0, 0.42)),
            radius=0.042, tip_len=0.11, segs=6, seed=410 + idx,
        )

    # 5. Spiked Wooden Corner Watch-Post, Raised Lookout Step & Iron Fire Torch!
    # Positioned neatly inside the curved corner around (-0.65, -0.65)
    # Sturdy timber lookout deck at Z = 0.78 supported on 4 oak posts
    plat_c = Vector((-0.68, -0.68, 0.78))
    plat_rot = rot_deg(0, 0, 45.0)
    # 4 corner deck support posts grounded cleanly at Z=0
    post_offs = [(-0.42, -0.32), (0.42, -0.32), (0.42, 0.32), (-0.42, 0.32)]
    for pi, (ox, oy) in enumerate(post_offs):
        wp = plat_c + (plat_rot @ Vector((ox, oy, 0.0)))
        wp.z = 0.0
        # Back-outer post rises taller as the spiked corner watch-post king-post!
        post_h = 2.02 if pi == 0 else 0.78
        bm_add_cyl_between(bm_bark_d, wp, wp + Vector((0.0, 0.0, post_h)), 0.082 if pi == 0 else 0.064, 0.075 if pi == 0 else 0.060, segs=8)

    # Horizontal deck stringers & 5 rough oak planks at Z=0.78
    bm_add_chamfer_box(bm_beam, plat_c + Vector((0.0, 0.0, -0.04)), (0.94, 0.70, 0.075), plat_rot, bevel=0.010)
    for pli in range(5):
        py_loc = -0.28 + pli * 0.14
        pc = plat_c + (plat_rot @ Vector((0.0, py_loc, 0.025)))
        bm_add_chamfer_box(bm_beam, pc, (0.98, 0.125, 0.048), plat_rot, bevel=0.008)

    # Short diagonal timber step-ladder climbing onto the lookout deck from the inner camp (+X/+Y side)
    lad_dir = Vector((0.707, 0.707, 0.0))
    lad_side = Vector((-0.707, 0.707, 0.0))
    for sgn in (-1.0, 1.0):
        p_bot = plat_c + lad_dir * 0.78 + lad_side * (sgn * 0.22)
        p_bot.z = 0.02
        p_top = plat_c + lad_dir * 0.28 + lad_side * (sgn * 0.22)
        p_top.z = 0.80
        bm_add_cyl_between(bm_beam, p_bot, p_top, 0.036, 0.034, segs=6)
    for ri in range(3):
        t = 0.22 + ri * 0.28
        rc = (plat_c + lad_dir * (0.78 * (1 - t) + 0.28 * t))
        rc.z = 0.02 + 0.78 * t
        bm_add_cyl_between(bm_beam, rc - lad_side * 0.23, rc + lad_side * 0.23, 0.026, 0.026, segs=6)

    # Spiked wooden watch-post crown + 3 outward-angled defense stakes jutting over the corner!
    king_base = plat_c + (plat_rot @ Vector((-0.42, -0.32, 0.0)))
    king_top = Vector((king_base.x, king_base.y, 1.98))
    bm_add_sharpened_log(bm_bark_d, bm_tip, Vector((king_base.x, king_base.y, 1.50)), Vector((king_base.x, king_base.y, 2.20)), radius=0.095, tip_len=0.28, segs=8, seed=501)
    for s_ang in (-165.0, -135.0, -105.0):
        ra = math.radians(s_ang)
        sp_dir = Vector((math.cos(ra) * 0.86, math.sin(ra) * 0.86, 0.50)).normalized()
        p0 = king_top - sp_dir * 0.16 - Vector((0.0, 0.0, 0.22))
        p1 = p0 + sp_dir * 0.64
        bm_add_sharpened_log(bm_beam, bm_tip, p0, p1, radius=0.044, tip_len=0.19, segs=6, seed=510 + int(abs(s_ang)))
    bm_add_rope_lashing(bm_rope, king_top - Vector((0.0, 0.0, 0.18)), Vector((1, 0, 0)), Vector((0, 1, 0)), rad_u=0.125, rad_v=0.125, turns=3, rope_r=0.015)

    # Forged Wrought-Iron Torch Bracket & Blazing Campfire Torch mounted on the corner watch-post!
    torch_dir = Vector((0.707, 0.707, 0.0))  # angled slightly inward/upward to light the camp corner
    t_mount = Vector((king_base.x, king_base.y, 1.66))
    t_cup = t_mount + torch_dir * 0.30 + Vector((0.0, 0.0, 0.20))
    bm_add_beam_between(bm_iron, t_mount, t_mount + torch_dir * 0.26 + Vector((0.0, 0.0, 0.04)), 0.036, 0.036, bevel=0.005)
    bm_add_beam_between(bm_iron, t_mount - Vector((0.0, 0.0, 0.18)), t_mount + torch_dir * 0.24 + Vector((0.0, 0.0, 0.02)), 0.028, 0.028, bevel=0.004)
    # Iron mounting collar around king-post
    bm_add_chamfer_box(bm_iron, t_mount, (0.21, 0.21, 0.065), plat_rot, bevel=0.008)
    # Torch handle & wrought-iron brazier basket
    bm_add_cyl_between(bm_beam, t_cup - Vector((0.0, 0.0, 0.24)), t_cup + Vector((0.0, 0.0, 0.06)), 0.032, 0.048, segs=7)
    bm_add_cyl_between(bm_iron, t_cup - Vector((0.0, 0.0, 0.02)), t_cup + Vector((0.0, 0.0, 0.14)), 0.068, 0.098, segs=8)
    # Sculpted flickering emissive torch flame (3 layered flame tongues, max Z ~ 2.20!)
    flame_base = t_cup + Vector((0.0, 0.0, 0.11))
    bm_add_cyl_between(bm_flame, flame_base, flame_base + Vector((0.0, 0.0, 0.22)), 0.072, 0.008, segs=7)
    bm_add_cyl_between(bm_flame, flame_base + Vector((0.03, -0.02, 0.02)), flame_base + Vector((0.05, -0.03, 0.17)), 0.042, 0.006, segs=6)
    bm_add_cyl_between(bm_flame, flame_base + Vector((-0.03, 0.02, 0.02)), flame_base + Vector((-0.04, 0.04, 0.15)), 0.040, 0.006, segs=6)

    # 6. Grounded Earth Berm, Stones & Weeds following the curved palisade footprint
    for i in range(0, len(path_pts), 2):
        pt, n_out = path_pts[i]
        bm_add_moss_pad(bm_earth, pt + Vector((0.0, 0.0, 0.045)), 0.30, 0.30, 0.09, rot_z=rng.uniform(0, 180), seed=600 + i)
        if i % 4 == 0:
            bm_add_rock(
                bm_stone,
                pt + n_out * 0.22 + Vector((0.0, 0.0, 0.06)),
                (rng.uniform(0.09, 0.16), rng.uniform(0.08, 0.14), rng.uniform(0.06, 0.10)),
                rot_mat3=rot_deg(0, 0, rng.uniform(0, 180)),
                seed=650 + i,
                subdivs=1,
                flat_bottom=True,
            )
            bm_add_weed_tuft(bm_weed, pt + n_out * 0.20 + Vector((0.0, 0.0, 0.02)), scale=rng.uniform(0.85, 1.25), blades=5, seed=700 + i)

    objs.append(make_bmesh_obj("PCN_LogsBark", bm_bark, mat_bark, smooth=False))
    objs.append(make_bmesh_obj("PCN_LogsBarkDark", bm_bark_d, mat_bark_d, smooth=False))
    objs.append(make_bmesh_obj("PCN_SharpenedTips", bm_tip, mat_tip, smooth=False))
    objs.append(make_bmesh_obj("PCN_CrossBeams", bm_beam, mat_beam, smooth=False))
    objs.append(make_bmesh_obj("PCN_HempRope", bm_rope, mat_rope, smooth=True))
    objs.append(make_bmesh_obj("PCN_IronHardware", bm_iron, mat_iron, smooth=False))
    objs.append(make_bmesh_obj("PCN_TorchFlame", bm_flame, mat_flame, smooth=True))
    objs.append(make_bmesh_obj("PCN_EarthBerm", bm_earth, mat_earth, smooth=False))
    objs.append(make_bmesh_obj("PCN_BaseRubble", bm_stone, mat_stone, smooth=False))
    objs.append(make_bmesh_obj("PCN_Weeds", bm_weed, mat_weed, smooth=False))

    _print_bbox("kit_palisade_corner", objs)
    export_and_verify_terrain("kit_palisade_corner", objs, mobile_target_tris=8000)


# ===========================================================================
# MODEL 4: kit_spike_barricade (2.8u X x 1.3u Y x 1.35u Z)
# ===========================================================================

def build_kit_spike_barricade():
    clear_scene()
    rng = random.Random(304)
    objs = []

    mat_oak = make_pbr_mat("SPB_HeavyOak", "#503b28", metallic=0.0, roughness=0.86)
    mat_oak_d = make_pbr_mat("SPB_DarkTimber", "#3c2b1e", metallic=0.0, roughness=0.88)
    mat_tip = make_pbr_mat("SPB_WhittledTip", "#c29e6c", metallic=0.0, roughness=0.78)
    mat_rope = make_pbr_mat("SPB_HempRope", "#a99164", metallic=0.0, roughness=0.90)
    mat_iron = make_pbr_mat("SPB_ForgedIron", "#2f333a", metallic=0.74, roughness=0.46, mobile_mat_type=1)
    mat_steel = make_pbr_mat("SPB_SpearSteel", "#767c84", metallic=0.76, roughness=0.48, mobile_mat_type=1)
    mat_leather = make_pbr_mat("SPB_Leather", "#5c3422", metallic=0.0, roughness=0.80)
    mat_fletch = make_pbr_mat("SPB_FletchRed", "#8c2c24", metallic=0.0, roughness=0.84)
    mat_earth = make_pbr_mat("SPB_Earth", "#4c4031", metallic=0.0, roughness=0.92)
    mat_stone = make_pbr_mat("SPB_Boulder", "#6c706a", metallic=0.0, roughness=0.86)
    mat_weed = make_pbr_mat("SPB_Weeds", "#4c6233", metallic=0.0, roughness=0.88)

    bm_oak = bmesh.new()
    bm_oak_d = bmesh.new()
    bm_tip = bmesh.new()
    bm_rope = bmesh.new()
    bm_iron = bmesh.new()
    bm_steel = bmesh.new()
    bm_leather = bmesh.new()
    bm_fletch = bmesh.new()
    bm_earth = bmesh.new()
    bm_stone = bmesh.new()
    bm_weed = bmesh.new()

    # 1. Grounded Low Earth/Gravel Patch (2.8u X x 1.26u Y)
    for ei in range(9):
        ex = -1.16 + 2.32 * (ei / 8.0)
        bm_add_moss_pad(bm_earth, Vector((ex, rng.uniform(-0.08, 0.08), 0.035)), rng.uniform(0.28, 0.38), rng.uniform(0.42, 0.54), 0.075, rot_z=rng.uniform(-20, 20), seed=100 + ei)

    # 2. Heavy Crossed Oak Chevaux-de-Frise Barricade (X in [-1.36, +0.62], Y in [-0.62, +0.52], Z <= 1.35)
    SPINE_Z = 0.48
    SPINE_Y = -0.02
    # Main horizontal octagonal oak spine beam
    bm_add_cyl_between(bm_oak_d, Vector((-1.36, SPINE_Y, SPINE_Z)), Vector((0.62, SPINE_Y, SPINE_Z)), 0.108, 0.104, segs=8)
    # Iron reinforcement bands gripping the spine beam
    for bx in (-1.18, -0.38, 0.44):
        bm_add_cyl_between(bm_iron, Vector((bx - 0.045, SPINE_Y, SPINE_Z)), Vector((bx + 0.045, SPINE_Y, SPINE_Z)), 0.118, 0.118, segs=8)

    # 3 Heavy Crossed X-Trestle Support Legs grounding the spine beam firmly at Z=0
    for ti, tx in enumerate((-1.14, -0.38, 0.40)):
        # Front-leaning rear-braced leg (bot at +Y -> top protruding forward-up at -Y)
        p_bot_r = Vector((tx, 0.46, 0.0))
        p_top_f = Vector((tx, -0.44, 0.96))
        bm_add_beam_between(bm_oak, p_bot_r, p_top_f, 0.095, 0.095, bevel=0.010)
        # Front foot -> rear brace leg
        p_bot_f = Vector((tx, -0.42, 0.0))
        p_top_r = Vector((tx, 0.36, 0.88))
        bm_add_beam_between(bm_oak, p_bot_f, p_top_r, 0.092, 0.092, bevel=0.010)
        # Rope cross-lashing around X-frame junction
        bm_add_rope_lashing(bm_rope, Vector((tx, SPINE_Y, SPINE_Z)), Vector((0, 1, 0)), Vector((0, 0, 1)), rad_u=0.145, rad_v=0.145, turns=3, rope_r=0.016)
        # Bottom horizontal oak skid runner connecting front & rear feet
        bm_add_chamfer_box(bm_oak_d, Vector((tx, 0.02, 0.055)), (0.11, 0.94, 0.095), bevel=0.010)

    # Lower horizontal front timber bumper beam across the X-legs (Z = 0.24, Y = -0.22)
    bm_add_cyl_between(bm_oak, Vector((-1.32, -0.22, 0.24)), Vector((0.56, -0.22, 0.24)), 0.062, 0.060, segs=7)

    # 9 Bristling Sharpened Forward-Angled Defense Stakes! (Like concept_v2_10b!)
    n_stakes = 9
    for si in range(n_stakes):
        sx = -1.24 + (1.76 * si / float(n_stakes - 1))
        # Alternate high forward-angled cavalry pikes (tips at Z~1.22..1.35, Y~-0.60) and low belly-level stakes!
        if si % 2 == 0:
            p0 = Vector((sx, 0.48, 0.02))
            p1 = Vector((sx + rng.uniform(-0.04, 0.04), -0.60, rng.uniform(1.22, 1.34)))
            rad = 0.058
        else:
            p0 = Vector((sx, 0.38, 0.08))
            p1 = Vector((sx + rng.uniform(-0.05, 0.05), -0.63, rng.uniform(0.92, 1.08)))
            rad = 0.052
        bm_add_sharpened_log(
            bm_oak if si % 2 == 0 else bm_oak_d,
            bm_tip,
            p0,
            p1,
            radius=rad,
            tip_len=0.30,
            segs=7,
            seed=200 + si * 9,
        )
        # Rope lashing where stake crosses spine beam
        t_cross = (SPINE_Z - p0.z) / max(0.05, p1.z - p0.z)
        p_cross = p0.lerp(p1, max(0.2, min(0.8, t_cross)))
        bm_add_rope_lashing(bm_rope, p_cross, Vector((0, 1, 0)), Vector((0, 0, 1)), rad_u=0.095, rad_v=0.095, turns=2, rope_r=0.013)

    # 3. Rough Wooden Spear & Arrow Rack on the right flank (X in [+0.68, +1.36], Y in [-0.14, +0.54], Z <= 1.34)
    RACK_X0, RACK_X1 = 0.74, 1.32
    RACK_Y = 0.22
    # Two A-frame wooden upright supports
    for rx in (RACK_X0, RACK_X1):
        bm_add_beam_between(bm_oak, Vector((rx, RACK_Y - 0.24, 0.0)), Vector((rx, RACK_Y + 0.02, 0.94)), 0.064, 0.064, bevel=0.008)
        bm_add_beam_between(bm_oak, Vector((rx, RACK_Y + 0.26, 0.0)), Vector((rx, RACK_Y + 0.02, 0.94)), 0.064, 0.064, bevel=0.008)
        bm_add_chamfer_box(bm_oak_d, Vector((rx, RACK_Y + 0.01, 0.045)), (0.075, 0.56, 0.075), bevel=0.008)
    # Upper notched spear rail & lower butt-rest rail
    bm_add_chamfer_box(bm_oak, Vector((0.5 * (RACK_X0 + RACK_X1), RACK_Y + 0.02, 0.86)), (0.72, 0.078, 0.088), bevel=0.008)
    bm_add_chamfer_box(bm_oak_d, Vector((0.5 * (RACK_X0 + RACK_X1), RACK_Y - 0.14, 0.18)), (0.68, 0.095, 0.075), bevel=0.008)
    # Iron brackets reinforcing rack corners
    for rx in (RACK_X0, RACK_X1):
        bm_add_chamfer_box(bm_iron, Vector((rx, RACK_Y + 0.02, 0.86)), (0.092, 0.096, 0.115), bevel=0.006)

    # 4 Medieval Forged-Head Spears leaning in the weapon rack!
    for spi in range(4):
        spx = 0.82 + spi * 0.145
        p_butt = Vector((spx, RACK_Y - 0.14, 0.04))
        p_head = Vector((spx + rng.uniform(-0.02, 0.02), RACK_Y + 0.08, 1.12 + (spi % 2) * 0.06))
        bm_add_cyl_between(bm_tip, p_butt, p_head, 0.018, 0.016, segs=6)
        # Forged steel socket & leaf-shaped spearhead (Z up to ~1.34!)
        s_dir = (p_head - p_butt).normalized()
        p_sock_end = p_head + s_dir * 0.06
        p_blade_mid = p_head + s_dir * 0.11
        p_blade_tip = p_head + s_dir * 0.22
        bm_add_cyl_between(bm_iron, p_head - s_dir * 0.03, p_sock_end, 0.023, 0.021, segs=6)
        # Diamond leaf spearhead (6 verts, crisp bevel)
        side_v = Vector((1.0, 0.0, 0.0))
        norm_v = s_dir.cross(side_v).normalized()
        vb = bm_steel.verts.new(p_sock_end)
        vl = bm_steel.verts.new(p_blade_mid - side_v * 0.040)
        vr = bm_steel.verts.new(p_blade_mid + side_v * 0.040)
        vf = bm_steel.verts.new(p_blade_mid - norm_v * 0.014)
        vk = bm_steel.verts.new(p_blade_mid + norm_v * 0.014)
        vt = bm_steel.verts.new(p_blade_tip)
        for a, b in ((vb, vl), (vl, vt), (vt, vr), (vr, vb)):
            bm_steel.faces.new((a, b, vf))
            bm_steel.faces.new((b, a, vk))

    # Leather-Bound Wooden Arrow Quiver Barrel overflowing with feathered arrows!
    q_c = Vector((1.24, -0.18, 0.02))
    bm_add_cyl_between(bm_leather, q_c, q_c + Vector((0, 0, 0.44)), 0.13, 0.145, segs=10)
    bm_add_cyl_between(bm_iron, q_c + Vector((0, 0, 0.10)), q_c + Vector((0, 0, 0.15)), 0.142, 0.144, segs=10)
    bm_add_cyl_between(bm_iron, q_c + Vector((0, 0, 0.34)), q_c + Vector((0, 0, 0.39)), 0.151, 0.153, segs=10)
    # 7 feathered arrows poking out of the quiver barrel
    for ai in range(7):
        ang = (2.0 * math.pi * ai / 7.0) + 0.3
        r_off = 0.055 if ai > 0 else 0.0
        p0 = q_c + Vector((math.cos(ang) * r_off * 0.5, math.sin(ang) * r_off * 0.5, 0.25))
        p1 = q_c + Vector((math.cos(ang) * r_off * 1.4, math.sin(ang) * r_off * 1.4, rng.uniform(0.68, 0.80)))
        bm_add_cyl_between(bm_tip, p0, p1, 0.010, 0.009, segs=5)
        # Red fletching vanes near top
        f_dir = (p1 - p0).normalized()
        fc = p1 - f_dir * 0.055
        bm_add_chamfer_box(bm_fletch, fc, (0.044, 0.012, 0.085), rot_deg(0, 0, math.degrees(ang)), bevel=0.002)
        bm_add_chamfer_box(bm_fletch, fc, (0.012, 0.044, 0.085), rot_deg(0, 0, math.degrees(ang)), bevel=0.002)

    # Iron-rimmed round wooden brigand buckler leaning against the right rack leg!
    sh_c = Vector((0.76, -0.26, 0.26))
    sh_rot = rot_deg(74.0, 0.0, -24.0)
    # Round wooden shield face + proud iron rim & center boss
    s_ax = (sh_rot @ Vector((0, 0, 1))).normalized()
    bm_add_cyl_between(bm_oak, sh_c - s_ax * 0.022, sh_c + s_ax * 0.022, 0.24, 0.24, segs=14)
    bm_add_cyl_between(bm_iron, sh_c - s_ax * 0.028, sh_c + s_ax * 0.028, 0.255, 0.255, segs=14)
    bm_add_cyl_between(bm_steel, sh_c + s_ax * 0.022, sh_c + s_ax * 0.068, 0.075, 0.032, segs=10)

    # 4. Anchoring Boulders & Scrub Grass around the Barricade Feet
    boulder_specs = [
        (-1.26, -0.34, 0.10, (0.18, 0.15, 0.12)),
        (-0.82, 0.36, 0.09, (0.19, 0.16, 0.11)),
        (-0.08, -0.38, 0.08, (0.16, 0.14, 0.10)),
        (0.46, 0.38, 0.10, (0.20, 0.16, 0.12)),
        (1.06, -0.38, 0.08, (0.16, 0.13, 0.09)),
        (1.30, 0.36, 0.09, (0.15, 0.14, 0.10)),
    ]
    for bi, (bx, by, bz, br) in enumerate(boulder_specs):
        bm_add_rock(bm_stone, Vector((bx, by, bz)), br, rot_mat3=rot_deg(0, 0, rng.uniform(0, 180)), seed=500 + bi, subdivs=1, flat_bottom=True)

    for wi in range(10):
        bm_add_weed_tuft(bm_weed, Vector((rng.uniform(-1.25, 1.25), rng.uniform(-0.46, 0.46), 0.02)), scale=rng.uniform(0.75, 1.15), blades=5, seed=550 + wi)

    objs.append(make_bmesh_obj("SPB_HeavyOak", bm_oak, mat_oak, smooth=False))
    objs.append(make_bmesh_obj("SPB_DarkTimber", bm_oak_d, mat_oak_d, smooth=False))
    objs.append(make_bmesh_obj("SPB_WhittledTips", bm_tip, mat_tip, smooth=False))
    objs.append(make_bmesh_obj("SPB_HempRope", bm_rope, mat_rope, smooth=True))
    objs.append(make_bmesh_obj("SPB_ForgedIron", bm_iron, mat_iron, smooth=False))
    objs.append(make_bmesh_obj("SPB_SpearSteel", bm_steel, mat_steel, smooth=False))
    objs.append(make_bmesh_obj("SPB_QuiverLeather", bm_leather, mat_leather, smooth=False))
    objs.append(make_bmesh_obj("SPB_ArrowFletching", bm_fletch, mat_fletch, smooth=False))
    objs.append(make_bmesh_obj("SPB_Earth", bm_earth, mat_earth, smooth=False))
    objs.append(make_bmesh_obj("SPB_Boulders", bm_stone, mat_stone, smooth=False))
    objs.append(make_bmesh_obj("SPB_Weeds", bm_weed, mat_weed, smooth=False))

    _print_bbox("kit_spike_barricade", objs)
    export_and_verify_terrain("kit_spike_barricade", objs, mobile_target_tris=8000)


# ===========================================================================
# MODEL 5: kit_standing_stone_ring (4.8u x 4.8u x 2.1u, 2.6u OPEN hollow center!)
# ===========================================================================

def bm_add_menhir(bm, base_pos, height, half_w, half_d, yaw_deg=0.0, lean_deg=0.0, seed=1):
    """Sculpt a chiseled faceted ancient Pyrenean standing monolith with broad cleavage planes."""
    tmp = bmesh.new()
    n_rings = 7
    segs = 10
    rings = []
    for ri in range(n_rings):
        tz = ri / float(n_rings - 1)
        z = height * tz
        if tz < 0.72:
            u = tz / 0.72
            w = half_w * (1.06 - 0.16 * (u ** 1.3) + 0.06 * math.sin(u * math.pi))
            d = half_d * (1.05 - 0.15 * (u ** 1.2) + 0.05 * math.sin(u * math.pi))
        else:
            u = (tz - 0.72) / 0.28
            dome = math.sqrt(max(0.06, 1.0 - (u ** 1.8)))
            w = half_w * 0.90 * dome
            d = half_d * 0.90 * dome
        cx = 0.04 * math.sin(tz * math.pi * 1.15 + seed)
        cy = 0.02 * math.cos(tz * math.pi * 0.95 + seed)
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            # Octagonal-superellipse chiseled stone section
            sx = math.copysign(abs(ca) ** 0.76, ca)
            sy = math.copysign(abs(sa) ** 0.76, sa)
            n = _noise3(ca * 1.6, sa * 1.6, tz * 2.4, seed) * (0.075 if ri > 0 else 0.03)
            px = cx + sx * w * (1.0 + n)
            py = cy + sy * d * (1.0 - n * 0.8)
            pz = z + (0.04 * math.sin(a * 2.0 + seed) if ri == n_rings - 1 else 0.0)
            ring.append(tmp.verts.new(Vector((px, py, max(0.0, pz)))))
        rings.append(ring)

    for ri in range(n_rings - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            tmp.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])

    rot3 = rot_deg(0.0, 0.0, yaw_deg) @ rot_deg(lean_deg, 0.0, 0.0)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(base_pos)) @ rot3.to_4x4(), verts=tmp.verts)
    bm_merge_tmp(bm, tmp)
    tmp.free()


def bm_add_annular_slab(bm, r_in, r_out, a0, a1, z_bot, z_top, bevel=0.014, seed=1):
    """Chiseled wedge-shaped circular dais flagstone slab spanning [r_in, r_out] x [a0, a1]."""
    tmp = bmesh.new()
    # 3 radial steps along arc for crisp curved rim
    arc_steps = 3
    bot_in, bot_out, top_in, top_out = [], [], [], []
    for i in range(arc_steps + 1):
        a = a0 + (a1 - a0) * (i / float(arc_steps))
        ca, sa = math.cos(a), math.sin(a)
        n_r = _noise3(ca * 2.0, sa * 2.0, 1.0, seed) * 0.012
        ri = r_in + n_r * 0.5
        ro = r_out + n_r
        bot_in.append(tmp.verts.new(Vector((ca * ri, sa * ri, z_bot))))
        bot_out.append(tmp.verts.new(Vector((ca * ro, sa * ro, z_bot))))
        top_in.append(tmp.verts.new(Vector((ca * ri, sa * ri, z_top))))
        top_out.append(tmp.verts.new(Vector((ca * ro, sa * ro, z_top))))
    for i in range(arc_steps):
        tmp.faces.new((top_in[i], top_out[i], top_out[i + 1], top_in[i + 1]))
        tmp.faces.new((bot_out[i], bot_in[i], bot_in[i + 1], bot_out[i + 1]))
        tmp.faces.new((bot_out[i], bot_out[i + 1], top_out[i + 1], top_out[i]))
        tmp.faces.new((bot_in[i + 1], bot_in[i], top_in[i], top_in[i + 1]))
    tmp.faces.new((bot_in[0], bot_out[0], top_out[0], top_in[0]))
    tmp.faces.new((bot_out[-1], bot_in[-1], top_in[-1], top_out[-1]))
    if bevel > 1e-5:
        bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=min(bevel, (z_top - z_bot) * 0.25), segments=1, affect="EDGES", clamp_overlap=True)
    bm_merge_tmp(bm, tmp)
    tmp.free()


def bm_add_candle(bm_wax, bm_flame, base_pos, height=0.14, rad=0.030, seed=1):
    """Sculpted melted beeswax candle stub + wax drip puddle + glowing amber flame."""
    p = Vector(base_pos)
    # Melted wax puddle collar
    bm_add_moss_pad(bm_wax, p + Vector((0.0, 0.0, 0.008)), rad * 1.65, rad * 1.55, 0.020, rot_z=seed * 37.0, seed=seed)
    # Slightly tapered candle body
    bm_add_cyl_between(bm_wax, p, p + Vector((0.0, 0.0, height)), rad, rad * 0.88, segs=7)
    # Glowing flickering flame teardrop hovering cleanly on wick
    f0 = p + Vector((0.0, 0.0, height + 0.012))
    bm_add_cyl_between(bm_flame, f0, f0 + Vector((0.0, 0.0, 0.075)), rad * 0.55, 0.004, segs=6)


def build_kit_standing_stone_ring():
    clear_scene()
    rng = random.Random(305)
    objs = []

    mat_stone = make_pbr_mat("SSR_Stone", "#6b706c", metallic=0.0, roughness=0.85)
    mat_stone_d = make_pbr_mat("SSR_StoneDark", "#4f5452", metallic=0.0, roughness=0.88)
    mat_menhir = make_pbr_mat("SSR_MenhirStone", "#5f6563", metallic=0.0, roughness=0.86)
    mat_moss = make_pbr_mat("SSR_Moss", "#415b30", metallic=0.0, roughness=0.89)
    mat_rune = make_pbr_mat(
        "SSR_RuneViolet",
        "#d946ef",
        metallic=0.0,
        roughness=0.22,
        emission_hex="#d946ef",
        emission_strength=3.1,
        mobile_mat_type=3,
    )
    mat_rune_hi = make_pbr_mat(
        "SSR_RuneMagenta",
        "#f062ff",
        metallic=0.0,
        roughness=0.18,
        emission_hex="#e879f9",
        emission_strength=3.5,
        mobile_mat_type=3,
    )
    mat_wax = make_pbr_mat("SSR_CandleWax", "#dfd2b4", metallic=0.0, roughness=0.76)
    mat_cflame = make_pbr_mat(
        "SSR_CandleFlame",
        "#ffc14d",
        metallic=0.0,
        roughness=0.20,
        emission_hex="#ff9a2e",
        emission_strength=3.6,
        mobile_mat_type=3,
    )

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_menhir = bmesh.new()
    bm_moss = bmesh.new()
    bm_rune = bmesh.new()
    bm_rune_hi = bmesh.new()
    bm_wax = bmesh.new()
    bm_cflame = bmesh.new()

    # 1. Stepped Circular Cracked Stone Dais with COMPLETELY OPEN HOLLOW CENTER (diameter 2.64u, R_in = 1.32u!)
    # Matches concept_v2_03b & 10b circular stepped dais while leaving R < 1.32u wide open for terrain_hearth_stone!
    R_HOLLOW = 1.32   # 2.64u open hollow center (> 2.6u spec!)
    R_MID = 1.98
    R_OUT = 2.38      # 4.76u diameter (~4.8u x 4.8u spec!)
    Z_STEP1 = 0.145
    Z_STEP2 = 0.275

    # Lower outer circular step ring (16 weathered wedge slabs with realistic cracked joints!)
    n_low = 16
    for i in range(n_low):
        a0 = 2.0 * math.pi * i / n_low + 0.014
        a1 = 2.0 * math.pi * (i + 1) / n_low - 0.014
        z_jit = rng.uniform(-0.008, 0.008)
        bm_add_annular_slab(
            bm_stone if i % 2 == 0 else bm_stone_d,
            r_in=R_MID - 0.06,
            r_out=R_OUT + rng.uniform(-0.025, 0.015),
            a0=a0,
            a1=a1,
            z_bot=0.0,
            z_top=Z_STEP1 + z_jit,
            bevel=0.015,
            seed=100 + i,
        )

    # Upper inner circular ritual ring (12 large carved wedge flagstones, R = 1.32..1.98, Z = 0..0.275)
    n_up = 12
    for i in range(n_up):
        a0 = 2.0 * math.pi * i / n_up + 0.016
        a1 = 2.0 * math.pi * (i + 1) / n_up - 0.016
        z_jit = rng.uniform(-0.005, 0.005)
        bm_add_annular_slab(
            bm_stone_d if i % 3 == 0 else bm_stone,
            r_in=R_HOLLOW,
            r_out=R_MID + rng.uniform(-0.018, 0.015),
            a0=a0,
            a1=a1,
            z_bot=0.0,
            z_top=Z_STEP2 + z_jit,
            bevel=0.016,
            seed=150 + i,
        )

    # Inner curb lip ring hugging the 2.6u open hollow center (gives crisp stepped socket framing!)
    for i in range(12):
        a0 = 2.0 * math.pi * i / 12.0 + 0.022
        a1 = 2.0 * math.pi * (i + 1) / 12.0 - 0.022
        bm_add_annular_slab(
            bm_stone_d,
            r_in=R_HOLLOW - 0.01,
            r_out=R_HOLLOW + 0.095,
            a0=a0,
            a1=a1,
            z_bot=Z_STEP2 - 0.02,
            z_top=Z_STEP2 + 0.032,
            bevel=0.010,
            seed=190 + i,
        )

    # 2. Glowing Violet-Magenta Arcane Rune Rings Inlaid Proud on the Upper Stone Dais (Z = Z_STEP2 + 0.015)!
    RUNE_Z = Z_STEP2 + 0.015
    # Concentric outer & inner glowing arcane circles (R = 1.49 and R = 1.87)
    for rad_c, thick, dst_r in ((1.49, 0.024, bm_rune), (1.87, 0.026, bm_rune), (1.68, 0.014, bm_rune_hi)):
        n_seg = 48
        pts = [Vector((math.cos(2.0 * math.pi * k / n_seg) * rad_c, math.sin(2.0 * math.pi * k / n_seg) * rad_c, RUNE_Z)) for k in range(n_seg + 1)]
        loft_tube(dst_r, pts, [thick] * len(pts), segs=6, aspect_x=1.0, aspect_y=0.45, cap_start=False, cap_end=False, up_hint=Vector((0, 0, 1)))

    # 12 Inscribed Angular Arcane Rune Glyphs & Radial Binding Marks between R=1.52 and R=1.84!
    for gi in range(12):
        ang = 2.0 * math.pi * gi / 12.0 + math.pi / 12.0
        ca, sa = math.cos(ang), math.sin(ang)
        rad_ax = Vector((ca, sa, 0.0))
        tan_ax = Vector((-sa, ca, 0.0))
        gc = Vector((ca * 1.68, sa * 1.68, RUNE_Z + 0.004))

        def _rseg(p_a, p_b, dst=bm_rune_hi, w=0.028):
            bm_add_beam_between(dst, p_a, p_b, w, 0.016, up_hint=Vector((0, 0, 1)), bevel=0.003)

        gtype = gi % 4
        if gtype == 0:
            # Diamond eye sigil
            p0 = gc - rad_ax * 0.13
            p1 = gc + tan_ax * 0.10
            p2 = gc + rad_ax * 0.13
            p3 = gc - tan_ax * 0.10
            _rseg(p0, p1); _rseg(p1, p2); _rseg(p2, p3); _rseg(p3, p0)
            _rseg(gc - rad_ax * 0.05, gc + rad_ax * 0.05, dst=bm_rune, w=0.022)
        elif gtype == 1:
            # Forked Elder-Futhark hearth rune
            _rseg(gc - rad_ax * 0.13, gc + rad_ax * 0.13)
            _rseg(gc - rad_ax * 0.02, gc + rad_ax * 0.11 + tan_ax * 0.10)
            _rseg(gc - rad_ax * 0.02, gc + rad_ax * 0.11 - tan_ax * 0.10)
        elif gtype == 2:
            # Double-chevron ritual glyph
            _rseg(gc - rad_ax * 0.12 - tan_ax * 0.09, gc + tan_ax * 0.08)
            _rseg(gc + tan_ax * 0.08, gc + rad_ax * 0.12 - tan_ax * 0.07)
            _rseg(gc - rad_ax * 0.05 + tan_ax * 0.09, gc + rad_ax * 0.09 + tan_ax * 0.02)
        else:
            # Star-cross & binding bar
            _rseg(gc - rad_ax * 0.13, gc + rad_ax * 0.13)
            _rseg(gc - tan_ax * 0.11, gc + tan_ax * 0.11)
            _rseg(gc - rad_ax * 0.09 - tan_ax * 0.08, gc + rad_ax * 0.09 + tan_ax * 0.08, dst=bm_rune, w=0.022)

    # Radial arcane spokes connecting inner & outer rings at the 5 cardinal monolith alignments
    monolith_angles_deg = [90.0, 156.0, 24.0, -142.0, -38.0]
    for adeg in monolith_angles_deg:
        a = math.radians(adeg)
        p0 = Vector((math.cos(a) * 1.44, math.sin(a) * 1.44, RUNE_Z + 0.003))
        p1 = Vector((math.cos(a) * 1.92, math.sin(a) * 1.92, RUNE_Z + 0.003))
        bm_add_beam_between(bm_rune, p0, p1, 0.036, 0.018, up_hint=Vector((0, 0, 1)), bevel=0.004)

    # 3. 5 Weathered Leaning Mossy Megalithic Standing Monoliths ringing the dais!
    # Clear ceremonial entrance opening at front -Y (-90°) so players see right into the hollow center!
    # Specs: (angle_deg, radius, height, half_w, half_d, lean_deg)
    menhir_specs = [
        (90.0,  2.00, 2.08, 0.36, 0.24, -4.5),   # Rear-center tallest sentinel monolith (Z=2.10)
        (156.0, 2.00, 1.82, 0.33, 0.22, +6.5),   # Back-left leaning outward
        (24.0,  2.00, 1.88, 0.34, 0.23, -5.5),   # Back-right leaning slightly inward
        (-142.0, 1.98, 1.56, 0.30, 0.21, +7.0),  # Front-left sentinel
        (-38.0,  1.98, 1.64, 0.31, 0.22, -6.5),  # Front-right sentinel
    ]
    for mi, (adeg, mrad, mh, mw, md, lean) in enumerate(menhir_specs):
        a = math.radians(adeg)
        mx, my = math.cos(a) * mrad, math.sin(a) * mrad
        # Face broad monolith side radially toward center!
        # At yaw = adeg - 90°, local +Y points radially OUTWARD and local -Y points radially INWARD toward (0,0)!
        yaw = adeg - 90.0
        base_pt = Vector((mx, my, 0.0))
        m_rot3 = rot_deg(0.0, 0.0, yaw) @ rot_deg(lean, 0.0, 0.0)
        m_xform = Matrix.Translation(base_pt) @ m_rot3.to_4x4()

        bm_add_menhir(
            bm_menhir,
            base_pt,
            height=mh,
            half_w=mw,
            half_d=md,
            yaw_deg=yaw,
            lean_deg=lean,
            seed=300 + mi * 17,
        )

        # Carved glowing violet rune sigil embedded cleanly into the monolith's inner (-Y_local) face!
        # Embed back half inside the tapered stone so ZERO air gap is visible even pure edge-on!
        y_face = -(md * 0.88)
        rz = mh * 0.48
        in_world = (m_rot3 @ Vector((0.0, -1.0, 0.0))).normalized()

        def _m_pt(lx, lz, dy=0.0):
            return m_xform @ Vector((lx, y_face + dy, lz))

        bm_add_beam_between(bm_rune_hi, _m_pt(0.0, rz - 0.22), _m_pt(0.0, rz + 0.22), 0.024, 0.056, up_hint=in_world, bevel=0.004)
        bm_add_beam_between(bm_rune_hi, _m_pt(0.0, rz + 0.06), _m_pt(0.09, rz + 0.18), 0.022, 0.054, up_hint=in_world, bevel=0.004)
        bm_add_beam_between(bm_rune_hi, _m_pt(0.0, rz + 0.06), _m_pt(-0.09, rz + 0.18), 0.022, 0.054, up_hint=in_world, bevel=0.004)
        bm_add_beam_between(bm_rune, _m_pt(-0.07, rz - 0.12), _m_pt(0.07, rz - 0.02), 0.020, 0.052, up_hint=in_world, bevel=0.004)

        # Anchoring mossy collar boulders & moss cushions hugging each monolith base!
        in_dir = Vector((-math.cos(a), -math.sin(a), 0.0))
        tan_dir = Vector((-math.sin(a), math.cos(a), 0.0))
        for k in (-1.0, 1.0):
            bp = Vector((mx, my, 0.09)) + tan_dir * (k * (mw + 0.08)) - in_dir * 0.05
            bm_add_rock(bm_stone_d, bp, (0.17, 0.14, 0.11), rot_mat3=rot_deg(0, 0, adeg + k * 25), seed=400 + mi * 5 + int(k + 1), subdivs=1, flat_bottom=True)
        # Base moss hugging the outer stone foot + crown moss strictly transformed by m_xform (ZERO floating!)
        bm_add_moss_pad(bm_moss, Vector((mx, my, 0.14)) - in_dir * (md * 0.88), 0.24, 0.19, 0.085, rot_z=adeg, seed=440 + mi)
        crown_pos = m_xform @ Vector((0.0, md * 0.12, mh * 0.86))
        bm_add_moss_pad(bm_moss, crown_pos, mw * 0.52, md * 0.58, 0.072, rot_z=yaw, seed=460 + mi)

    # 4. Ritual Candle Stub Clusters & Mossy Dais Cracks!
    # 5 clusters of 3 beeswax candle stubs (15 candles total) arranged on the stepped stone dais!
    candle_clusters = [
        (math.radians(-115.0), 1.66, Z_STEP2),
        (math.radians(-65.0),  1.66, Z_STEP2),
        (math.radians(56.0),   1.92, Z_STEP2),
        (math.radians(124.0),  1.92, Z_STEP2),
        (math.radians(-8.0),   2.14, Z_STEP1),
        (math.radians(188.0),  2.14, Z_STEP1),
    ]
    for ci, (ca_rad, crad, cz) in enumerate(candle_clusters):
        cx, cy = math.cos(ca_rad) * crad, math.sin(ca_rad) * crad
        for sub in range(3):
            sa = ca_rad + (sub - 1) * 0.065
            sr = crad + (0.045 if sub == 1 else -0.025)
            h_c = [0.16, 0.11, 0.085][(ci + sub) % 3]
            r_c = [0.032, 0.028, 0.025][(ci + sub) % 3]
            bm_add_candle(bm_wax, bm_cflame, Vector((math.cos(sa) * sr, math.sin(sa) * sr, cz)), height=h_c, rad=r_c, seed=500 + ci * 7 + sub)

    # Moss cushions & small weed tufts sprouting from stone cracks around the outer dais edge
    for mi in range(14):
        a = 2.0 * math.pi * mi / 14.0 + 0.12
        r_m = rng.uniform(2.08, 2.34)
        bm_add_moss_pad(bm_moss, Vector((math.cos(a) * r_m, math.sin(a) * r_m, 0.08)), rng.uniform(0.16, 0.28), rng.uniform(0.14, 0.22), 0.075, rot_z=math.degrees(a), seed=600 + mi)
        if mi % 2 == 0:
            bm_add_weed_tuft(bm_moss, Vector((math.cos(a) * 2.30, math.sin(a) * 2.30, 0.02)), scale=rng.uniform(0.75, 1.15), blades=5, seed=650 + mi)

    objs.append(make_bmesh_obj("SSR_DaisStone", bm_stone, mat_stone, smooth=False))
    objs.append(make_bmesh_obj("SSR_DaisStoneDark", bm_stone_d, mat_stone_d, smooth=False))
    objs.append(make_bmesh_obj("SSR_Menhirs", bm_menhir, mat_menhir, smooth=False))
    objs.append(make_bmesh_obj("SSR_Moss", bm_moss, mat_moss, smooth=False))
    objs.append(make_bmesh_obj("SSR_RuneRings", bm_rune, mat_rune, smooth=False))
    objs.append(make_bmesh_obj("SSR_RuneGlyphs", bm_rune_hi, mat_rune_hi, smooth=False))
    objs.append(make_bmesh_obj("SSR_CandleWax", bm_wax, mat_wax, smooth=True))
    objs.append(make_bmesh_obj("SSR_CandleFlames", bm_cflame, mat_cflame, smooth=True))

    _print_bbox("kit_standing_stone_ring", objs)
    export_and_verify_terrain("kit_standing_stone_ring", objs, mobile_target_tris=8000)


# ===========================================================================
# Main Batch Driver
# ===========================================================================

BUILDERS = {
    "kit_watch_chapel_knoll": build_kit_watch_chapel_knoll,
    "kit_palisade_wall_gate": build_kit_palisade_wall_gate,
    "kit_palisade_corner": build_kit_palisade_corner,
    "kit_spike_barricade": build_kit_spike_barricade,
    "kit_standing_stone_ring": build_kit_standing_stone_ring,
}

if __name__ == "__main__":
    only = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if extra:
            only = set(extra)
    for mid, fn in BUILDERS.items():
        if only is not None and mid not in only:
            continue
        print(f"\n=== BUILDING {mid} ===")
        fn()
    print("\n=== BATCH 3 COMPLETE ===")
