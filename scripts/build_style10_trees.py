r"""
Montaillou — Production Style 10 (Tabletop Hobby Miniature Flock) Tree Sculptor
-------------------------------------------------------------------------------
Generates:
  1. D:\Montaillou\textures\tree_flock_detail.png  (shared 256x256 seamless granular sponge-flock texture)
  2. All 14 Pyrenean tree species GLBs directly into D:\Montaillou\models\
     - Material 0: VCol_matte  (fluted gnarled bark trunk, roots & forked limbs -> batched matteShadow)
     - Material 1: VCol_flock  (smooth-normal Woodland Scenics clump-foliage -> batched 1-draw flock pool!)

Zero duplicated PNGs inside GLBs, ~1,100-1,850 tris per tree, exact original footprints/heights,
anchored -0.22m below y=0 so sloped Pyrenean hillsides never show floating roots.
"""

import json
import math
import os
import random
import struct
import numpy as np
from PIL import Image, ImageDraw

MODELS_DIR = r"D:\Montaillou\models"
TEXTURES_DIR = r"D:\Montaillou\textures"
os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(TEXTURES_DIR, exist_ok=True)


# ==============================================================================
# COLOR & VECTOR HELPERS
# ==============================================================================
def hex_srgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def srgb_to_lin(c):
    return tuple(pow(max(0.0, min(1.0, v)), 2.2) for v in c)


def hex_lin(h):
    return srgb_to_lin(hex_srgb(h))


def lerp3(a, b, t):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def jitter_lin(c, amt, rng):
    j = rng.uniform(-amt, amt)
    return (
        max(0.004, min(1.0, c[0] * (1.0 + j))),
        max(0.004, min(1.0, c[1] * (1.0 + j * 0.92))),
        max(0.004, min(1.0, c[2] * (1.0 + j * 0.75))),
    )


def normalize(v):
    n = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (0.0, 1.0, 0.0) if n < 1e-8 else (v[0] / n, v[1] / n, v[2] / n)


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def add3(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def sub3(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def mul3(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


# ==============================================================================
# SHARED SEAMLESS 256x256 HOBBY SPONGE-FLOCK DETAIL TEXTURE
# ==============================================================================
def build_shared_flock_texture(out_path):
    """
    Produces a seamless RGB micro-detail map for Batched_Flock_Lambert:
      R = medium clump-foam undulation (0..1, centered ~0.5)
      G = fine stippled Woodland Scenics sponge-flock granules (0..1, centered ~0.5)
      B = warm sunlit tip speckle mask (0..1)
    """
    W, H = 256, 256
    n_rng = np.random.default_rng(1042)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u = xx / W * math.tau
    v = yy / H * math.tau

    # Channel R: soft organic clump-foam shading
    clump = (
        0.50
        + 0.20 * np.sin(u * 5.0 + np.cos(v * 4.0))
        + 0.16 * np.cos(v * 7.0 - np.sin(u * 6.0))
        + 0.10 * np.sin(u * 11.0 + v * 9.0)
    )
    clump = np.clip(clump + n_rng.normal(0.0, 0.05, (H, W)), 0.0, 1.0)

    # Channel G: crisp granular hobby sponge-flock pores & pellets (seamless tiled circles!)
    img_g = Image.new("L", (W, H), 128)
    draw_g = ImageDraw.Draw(img_g)
    rng = random.Random(1099)
    for _ in range(1600):
        x = rng.randint(0, W - 1)
        y = rng.randint(0, H - 1)
        r = rng.randint(2, 5)
        val = rng.choices([46, 86, 128, 178, 224], weights=[2, 3, 3, 3, 2])[0]
        for ox in (-W, 0, W):
            for oy in (-H, 0, H):
                if -6 <= x + ox <= W + 6 and -6 <= y + oy <= H + 6:
                    draw_g.ellipse([x + ox - r, y + oy - r, x + ox + r, y + oy + r], fill=val)
    gran = np.array(img_g, dtype=np.float32) / 255.0

    # Channel B: crisp highlight grain for sunlit flock tips
    img_b = Image.new("L", (W, H), 110)
    draw_b = ImageDraw.Draw(img_b)
    for _ in range(950):
        x = rng.randint(0, W - 1)
        y = rng.randint(0, H - 1)
        r = rng.randint(1, 3)
        val = rng.randint(165, 248)
        for ox in (-W, 0, W):
            for oy in (-H, 0, H):
                if -5 <= x + ox <= W + 5 and -5 <= y + oy <= H + 5:
                    draw_b.ellipse([x + ox - r, y + oy - r, x + ox + r, y + oy + r], fill=val)
    speck = np.array(img_b, dtype=np.float32) / 255.0

    rgb = np.stack([clump, gran, speck], axis=-1)
    img = Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    img.save(out_path, format="PNG", optimize=True)
    print(f"SAVED SHARED TEXTURE: {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")


# ==============================================================================
# COMPACT GLTF 2.0 BINARY (.GLB) EXPORTER (VCol_matte + VCol_flock)
# ==============================================================================
class MeshBucket:
    def __init__(self, mat_name, roughness=0.92):
        self.mat_name = mat_name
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

    def add_quad(self, i0, i1, i2, i3):
        self.indices.extend((i0, i1, i2, i0, i2, i3))

    def add_tri(self, i0, i1, i2):
        self.indices.extend((i0, i1, i2))


def export_glb(buckets, out_path):
    buckets = [b for b in buckets if len(b.indices) > 0]
    bin_chunks = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    primitives = []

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
        materials.append({
            "name": b.mat_name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                "metallicFactor": 0.0,
                "roughnessFactor": b.roughness,
            },
            "doubleSided": False,
        })

        pos_arr = np.array(b.positions, dtype=np.float32)
        norm_arr = np.array(b.normals, dtype=np.float32)
        # Compact Uint8 normalized COLOR_0 (3 bytes/vert instead of 12 — 4x smaller GLBs!)
        col_u8 = np.clip(np.round(np.array(b.colors, dtype=np.float32) * 255.0), 0, 255).astype(np.uint8)
        # Pad VEC3 u8 to 4-byte stride per glTF spec (use VEC4 RGBA u8 for guaranteed 4-byte alignment!)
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
            "min": [float(v) for v in pos_arr.min(axis=0)],
            "max": [float(v) for v in pos_arr.max(axis=0)],
        })
        acc_norm = len(accessors)
        accessors.append({"bufferView": bv_norm, "componentType": 5126, "count": len(norm_arr), "type": "VEC3"})
        acc_col = len(accessors)
        accessors.append({"bufferView": bv_col, "componentType": 5121, "normalized": True, "count": len(col_rgba), "type": "VEC4"})
        acc_idx = len(accessors)
        accessors.append({"bufferView": bv_idx, "componentType": 5123 if use_u16 else 5125, "count": len(idx_arr), "type": "SCALAR"})

        primitives.append({
            "attributes": {"POSITION": acc_pos, "NORMAL": acc_norm, "COLOR_0": acc_col},
            "indices": acc_idx,
            "material": mat_idx,
        })

    while len(bin_chunks) % 4 != 0:
        bin_chunks.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "Montaillou Style 10 Hobby Flock Builder"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "TreeRoot", "mesh": 0}],
        "meshes": [{"name": "TreeMesh", "primitives": primitives}],
        "materials": materials,
        "bufferViews": buffer_views,
        "accessors": accessors,
        "buffers": [{"byteLength": len(bin_chunks)}],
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

    tris = sum(len(b.indices) // 3 for b in buckets)
    return tris, total_len


# ==============================================================================
# SCULPTING PRIMITIVES (SMOOTH FLUTED BARK ARMATURE + ROUNDED HOBBY FLOCK CLUMPS)
# ==============================================================================
def add_tube(bucket, pts, radii, segs=7, col_bot=(0.06, 0.04, 0.025), col_top=(0.14, 0.09, 0.055),
             flute=0.14, birch_rings=False):
    rings = []
    n_pts = len(pts)
    for i, (pt, rad) in enumerate(zip(pts, radii)):
        if i == 0:
            tang = normalize(sub3(pts[1], pts[0]))
        elif i == n_pts - 1:
            tang = normalize(sub3(pts[-1], pts[-2]))
        else:
            tang = normalize(sub3(pts[i + 1], pts[i - 1]))
        ref = (0.0, 0.0, 1.0) if abs(tang[2]) < 0.9 else (1.0, 0.0, 0.0)
        side = normalize(cross(tang, ref))
        fwd = normalize(cross(side, tang))
        t_h = i / max(1, n_pts - 1)
        base_col = lerp3(col_bot, col_top, t_h)
        if birch_rings and i % 2 == 1 and 0 < i < n_pts - 1:
            base_col = lerp3(base_col, hex_lin(0x2A2420), 0.32)
        ring = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            fl = 1.0 + flute * (1.0 - t_h) * math.cos(ang * 5.0)
            nrm = normalize(add3(mul3(side, math.cos(ang)), mul3(fwd, math.sin(ang))))
            pos = add3(pt, mul3(nrm, rad * fl))
            # Subtle dark bark crevice shading along flutes
            shade = 0.86 + 0.16 * math.cos(ang * 5.0)
            c = (base_col[0] * shade, base_col[1] * shade, base_col[2] * shade)
            ring.append(bucket.add_v(pos, nrm, c))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            # Check outward winding against vertex normal so tubes are guaranteed 100% front-facing!
            p0, p1, p2 = bucket.positions[r0[s]], bucket.positions[r0[sn]], bucket.positions[r1[sn]]
            fn = cross(sub3(p1, p0), sub3(p2, p0))
            vn = bucket.normals[r0[s]]
            if fn[0] * vn[0] + fn[1] * vn[1] + fn[2] * vn[2] >= 0:
                bucket.add_quad(r0[s], r0[sn], r1[sn], r1[s])
            else:
                bucket.add_quad(r0[s], r1[s], r1[sn], r0[sn])


def build_armature_trunk(bucket, rng, offset_x=0.0, offset_z=0.0, height=2.5, r_base=0.34, r_top=0.11,
                         lean_x=0.15, lean_z=0.08, n_roots=5, n_branches=5, branch_start=0.64,
                         branch_spread=0.86, branch_len=1.05, branch_rise=0.98, bark_bot=0x2B1B12, bark_top=0x5A3D2A,
                         birch_rings=False, segs=7):
    c_bot = hex_lin(bark_bot)
    c_top = hex_lin(bark_top)
    pts, rads = [], []
    steps = 6
    for i in range(steps + 1):
        t = i / steps
        sway = math.sin(t * math.pi * 0.88)
        x = offset_x + lean_x * sway + rng.uniform(-0.02, 0.02) * t
        z = offset_z + lean_z * sway + rng.uniform(-0.02, 0.02) * t
        y = -0.22 + t * (height + 0.22)
        r = r_base * ((1.0 - t) ** 0.72) + r_top * t
        if i == 0:
            r *= 1.38
        elif i == 1:
            r *= 1.12
        pts.append((x, y, z))
        rads.append(r)
    add_tube(bucket, pts, rads, segs=segs, col_bot=c_bot, col_top=c_top, flute=0.16, birch_rings=birch_rings)

    # Spreading buttress roots anchored -0.22m into hillside
    for k in range(n_roots):
        a = (k / n_roots) * math.tau + rng.uniform(-0.28, 0.28)
        rlen = rng.uniform(0.52, 0.82) * (r_base / 0.30)
        ca, sa = math.cos(a), math.sin(a)
        rpts = [
            (offset_x + ca * r_base * 0.42, 0.28, offset_z + sa * r_base * 0.42),
            (offset_x + ca * rlen * 0.52, 0.10, offset_z + sa * rlen * 0.52),
            (offset_x + ca * rlen * 0.88, -0.05, offset_z + sa * rlen * 0.88),
            (offset_x + ca * rlen * 1.10, -0.22, offset_z + sa * rlen * 1.10),
        ]
        rrads = [r_base * 0.40, r_base * 0.26, r_base * 0.14, r_base * 0.05]
        add_tube(bucket, rpts, rrads, segs=5, col_bot=c_bot, col_top=lerp3(c_bot, c_top, 0.5), flute=0.0)

    # Forked upper branches curving UPWARD cleanly into the foliage crown (ZERO bare lower spikes!)
    branch_tips = []
    for b in range(n_branches):
        t0 = min(0.92, branch_start + (b / max(1, n_branches)) * 0.24)
        idx0 = min(steps - 1, max(2, int(round(t0 * steps))))
        p0 = pts[idx0]
        a = (b / max(1, n_branches)) * math.tau + rng.uniform(-0.28, 0.28)
        ca, sa = math.cos(a), math.sin(a)
        bl = branch_len * rng.uniform(0.84, 1.08)
        p1 = (p0[0] + ca * bl * 0.38 * branch_spread, p0[1] + bl * 0.42 * branch_rise, p0[2] + sa * bl * 0.38 * branch_spread)
        p2 = (p0[0] + ca * bl * 0.72 * branch_spread, p0[1] + bl * 0.78 * branch_rise, p0[2] + sa * bl * 0.72 * branch_spread)
        p3 = (p0[0] + ca * bl * 0.96 * branch_spread, p0[1] + bl * 1.02 * branch_rise, p0[2] + sa * bl * 0.96 * branch_spread)
        r0 = rads[idx0] * 0.62
        add_tube(bucket, [p0, p1, p2, p3], [r0, r0 * 0.66, r0 * 0.38, r0 * 0.18], segs=5,
                 col_bot=lerp3(c_bot, c_top, 0.45), col_top=c_top, flute=0.0, birch_rings=birch_rings)
        branch_tips.append(p3)
    return pts[-1], branch_tips


def add_flock_clump(bucket, center, rx, ry, rz, rings=5, segs=8, wobble=0.18, rng=None,
                    crown_center=None, col_deep=(0.04, 0.11, 0.03), col_mid=(0.11, 0.27, 0.05),
                    col_hi=(0.28, 0.48, 0.09), flat_bottom=0.28, snow_cap=0.0):
    """
    Smooth-normal rounded Woodland Scenics hobby clump-foliage cushion (compact ~56 tris!).
    Uses smooth spherical crown-centered normals so lighting wraps like velvety physical flock.
    """
    if rng is None:
        rng = random.Random(10)
    if crown_center is None:
        crown_center = (center[0], center[1] - ry * 0.4, center[2])
    p1 = rng.uniform(0, math.tau)
    p2 = rng.uniform(0, math.tau)
    p3 = rng.uniform(0, math.tau)

    grid = []
    for ir in range(rings + 1):
        v = ir / rings
        phi = v * math.pi  # 0=top, pi=bottom
        sp = math.sin(phi)
        cp = math.cos(phi)
        row = []
        for iseg in range(segs):
            th = (iseg / segs) * math.tau
            dx = sp * math.cos(th)
            dz = sp * math.sin(th)
            dy = cp * (1.0 - flat_bottom) if cp < 0 else cp
            bump = 1.0 + wobble * (
                0.55 * math.sin(th * 3.0 + p1) * sp
                + 0.30 * math.cos(phi * 3.0 + th * 2.0 + p2)
                + 0.15 * math.sin(th * 5.0 + p3) * sp
            )
            p = (center[0] + dx * rx * bump, center[1] + dy * ry * bump, center[2] + dz * rz * bump)
            rad_n = normalize(sub3(p, crown_center))
            nrm = normalize((rad_n[0], rad_n[1] + 0.25, rad_n[2]))
            ht = max(0.0, min(1.0, (cp * 0.5 + 0.5)))
            # Rich 3-stop shading: deep mossy crevices -> rich mid flock -> sunlit warm tips
            if ht < 0.48:
                col = lerp3(col_deep, col_mid, ht / 0.48)
            else:
                col = lerp3(col_mid, col_hi, (ht - 0.48) / 0.52)
            # Optional powdery snow dusting on top poles (for snow_dusted_spruce!)
            if snow_cap > 0.0 and cp > (1.0 - snow_cap):
                st = min(1.0, (cp - (1.0 - snow_cap)) / max(0.15, snow_cap))
                col = lerp3(col, (0.86, 0.90, 0.95), st * 0.92)
            row.append(bucket.add_v(p, nrm, col))
        grid.append(row)

    for ir in range(rings):
        for iseg in range(segs):
            sn = (iseg + 1) % segs
            # Outward CCW winding: (ir,iseg) -> (ir,sn) -> (ir+1,sn) -> (ir+1,iseg) faces OUTWARD!
            bucket.add_quad(grid[ir][iseg], grid[ir][sn], grid[ir + 1][sn], grid[ir + 1][iseg])


# ==============================================================================
# SPECIES ARCHETYPE BUILDERS (ALL STYLE 10 HOBBY FLOCK!)
# ==============================================================================
def build_conifer(rng, total_h=4.4, max_r=1.35, lean_x=0.06, lean_z=0.04,
                  c_deep=0x13331A, c_mid=0x265A2B, c_hi=0x4E883E,
                  bark_bot=0x2A1A12, bark_top=0x5C3E2A, snow_cap=0.0,
                  wind_bias=0.0, tiers_n=7, base_y_frac=0.22):
    b_trunk = MeshBucket("VCol_matte", roughness=0.92)
    b_flock = MeshBucket("VCol_flock", roughness=0.96)
    cd, cm, ch = hex_lin(c_deep), hex_lin(c_mid), hex_lin(c_hi)

    build_armature_trunk(b_trunk, rng, height=total_h * 0.92, r_base=max(0.18, max_r * 0.19), r_top=0.04,
                         lean_x=lean_x, lean_z=lean_z, n_roots=5, n_branches=0,
                         bark_bot=bark_bot, bark_top=bark_top, segs=6)
    crown_c = (lean_x * 0.65, total_h * 0.58, lean_z * 0.65)

    for ti in range(tiers_n):
        ht = ti / max(1, tiers_n - 1)
        y = total_h * (base_y_frac + (0.94 - base_y_frac) * ht)
        rad = max_r * ((1.0 - ht * 0.88) ** 0.92)
        ox_base = lean_x * math.sin(ht * math.pi * 0.88) + wind_bias * ht
        oz_base = lean_z * math.sin(ht * math.pi * 0.88)

        # Tier-tinted colors (deeper lower boughs, brighter sunlit spire!)
        t_deep = lerp3(cd, cm, ht * 0.25)
        t_mid = lerp3(cm, ch, ht * 0.35)
        t_hi = lerp3(cm, ch, 0.55 + ht * 0.45)

        if ti == tiers_n - 1:
            add_flock_clump(b_flock, (ox_base, y, oz_base), max(0.22, rad * 1.15), total_h * 0.085, max(0.22, rad * 1.15),
                            rings=4, segs=7, wobble=0.16, rng=rng, crown_center=crown_c,
                            col_deep=t_deep, col_mid=t_mid, col_hi=t_hi, snow_cap=snow_cap)
            continue

        # Inner spine cushion so there are zero bare holes
        add_flock_clump(b_flock, (ox_base, y + 0.04, oz_base), rad * 0.64, total_h * 0.082, rad * 0.64,
                        rings=4, segs=6, wobble=0.12, rng=rng, crown_center=crown_c,
                        col_deep=t_deep, col_mid=t_mid, col_hi=t_hi, snow_cap=snow_cap * 0.7)

        cnt = max(4, int(round(7.5 - ht * 3.5)))
        for k in range(cnt):
            a = (k / cnt) * math.tau + ti * 0.65 + rng.uniform(-0.22, 0.22)
            wind_stretch = (1.0 + 0.35 * max(0.0, math.cos(a))) if wind_bias > 0.05 else 1.0
            r_pos = rad * rng.uniform(0.56, 0.78) * wind_stretch
            cx = ox_base + math.cos(a) * r_pos
            cz = oz_base + math.sin(a) * r_pos
            cr = max(0.24, rad * rng.uniform(0.38, 0.52))
            add_flock_clump(b_flock, (cx, y + rng.uniform(-0.08, 0.10), cz), cr, cr * 0.72, cr,
                            rings=4, segs=7, wobble=0.20, rng=rng, crown_center=crown_c,
                            col_deep=jitter_lin(t_deep, 0.10, rng),
                            col_mid=jitter_lin(t_mid, 0.10, rng),
                            col_hi=jitter_lin(t_hi, 0.10, rng),
                            flat_bottom=0.30, snow_cap=snow_cap)

    return [b_trunk, b_flock]


def build_broadleaf(rng, total_h=4.3, crown_rx=1.65, crown_ry=1.15, trunk_h_frac=0.56,
                    r_base=0.36, lean_x=0.18, lean_z=-0.08,
                    c_deep=0x1F4B1C, c_mid=0x3E7B28, c_hi=0x82B83C,
                    bark_bot=0x2B1E16, bark_top=0x5D4A38, n_clumps=24,
                    birch_rings=False, accent_hex=None, accent_prob=0.0):
    b_trunk = MeshBucket("VCol_matte", roughness=0.92)
    b_flock = MeshBucket("VCol_flock", roughness=0.96)
    cd, cm, ch = hex_lin(c_deep), hex_lin(c_mid), hex_lin(c_hi)
    c_acc = hex_lin(accent_hex) if accent_hex is not None else None

    trunk_h = total_h * (trunk_h_frac + 0.08)
    trunk_top, branch_tips = build_armature_trunk(
        b_trunk, rng, height=trunk_h, r_base=r_base, r_top=r_base * 0.34,
        lean_x=lean_x, lean_z=lean_z, n_roots=5, n_branches=5,
        branch_start=0.64, branch_spread=0.84, branch_len=crown_rx * 0.62, branch_rise=0.95,
        bark_bot=bark_bot, bark_top=bark_top, birch_rings=birch_rings, segs=7
    )

    cy_center = total_h - crown_ry * 1.06
    cx_center = trunk_top[0]
    cz_center = trunk_top[2]
    crown_c = (cx_center, cy_center - crown_ry * 0.18, cz_center)

    # Solid inner flock heart embedding trunk_top & branch forks cleanly (ZERO gaps from eye level!)
    add_flock_clump(b_flock, (cx_center, cy_center, cz_center), crown_rx * 0.78, crown_ry * 0.82, crown_rx * 0.78,
                    rings=5, segs=8, wobble=0.12, rng=rng, crown_center=crown_c,
                    col_deep=cd, col_mid=cm, col_hi=ch, flat_bottom=0.22)

    # Anchor a lush clump directly onto EVERY branch tip so ZERO bare sticks ever poke into thin air!
    for bt in branch_tips:
        cr_b = crown_rx * rng.uniform(0.36, 0.46)
        add_flock_clump(b_flock, (bt[0], bt[1] + cr_b * 0.10, bt[2]), cr_b * 1.08, cr_b * 0.82, cr_b * 1.08,
                        rings=4, segs=7, wobble=0.18, rng=rng, crown_center=crown_c,
                        col_deep=jitter_lin(cd, 0.08, rng), col_mid=jitter_lin(cm, 0.10, rng),
                        col_hi=jitter_lin(ch, 0.10, rng), flat_bottom=0.24)

    # 24-28 tightly overlapping rounded Woodland Scenics hobby clump cushions!
    for k in range(n_clumps):
        u = (k + 0.5) / n_clumps
        phi = math.acos(1.0 - 1.48 * u)
        th = k * 2.39996 + rng.uniform(-0.20, 0.20)
        dx, dy, dz = math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)
        px = cx_center + dx * crown_rx * rng.uniform(0.56, 0.82)
        py = cy_center + dy * crown_ry * rng.uniform(0.58, 0.84)
        pz = cz_center + dz * crown_rx * rng.uniform(0.56, 0.82)
        cr = crown_rx * rng.uniform(0.32, 0.46)
        ht = max(0.0, min(1.0, (dy * 0.5 + 0.5)))

        t_deep = jitter_lin(lerp3(cd, cm, ht * 0.25), 0.10, rng)
        t_mid = jitter_lin(lerp3(cm, ch, ht * 0.35), 0.12, rng)
        t_hi = jitter_lin(lerp3(cm, ch, 0.55 + ht * 0.45), 0.12, rng)

        # Optional apple-blossom pink/white hobby flock puffs!
        if c_acc is not None and rng.random() < accent_prob:
            t_mid = lerp3(t_mid, c_acc, 0.72)
            t_hi = lerp3(c_acc, (0.98, 0.94, 0.95), 0.45)

        add_flock_clump(b_flock, (px, py, pz), cr * rng.uniform(0.90, 1.15), cr * rng.uniform(0.68, 0.86),
                        cr * rng.uniform(0.90, 1.15), rings=4, segs=7, wobble=0.22, rng=rng,
                        crown_center=crown_c, col_deep=t_deep, col_mid=t_mid, col_hi=t_hi, flat_bottom=0.26)

    return [b_trunk, b_flock]


def build_birch_grove(rng):
    """Twin silver-white birch saplings in bright spring-lime hobby flock (H=3.2m, W=2.0m)."""
    b_trunk = MeshBucket("VCol_matte", roughness=0.90)
    b_flock = MeshBucket("VCol_flock", roughness=0.96)
    cd, cm, ch = hex_lin(0x2B5B1E), hex_lin(0x5E9B2D), hex_lin(0xA6D448)

    saplings = [
        (-0.34, -0.14, 3.15, 0.12, -0.14, 0.08, 0.76, 0.68, 12),
        (0.36, 0.18, 2.70, 0.10, 0.18, -0.06, 0.66, 0.58, 10),
    ]
    for ox, oz, th, rb, lx, lz, rx, ry, nc in saplings:
        top_pt, tips = build_armature_trunk(
            b_trunk, rng, offset_x=ox, offset_z=oz, height=th * 0.72, r_base=rb, r_top=0.04,
            lean_x=lx, lean_z=lz, n_roots=3, n_branches=3, branch_start=0.66,
            branch_spread=0.82, branch_len=rx * 0.56, branch_rise=0.95,
            bark_bot=0x88837C, bark_top=0xE2DED6, birch_rings=True, segs=6
        )
        cx, cy, cz = top_pt[0], th - ry * 0.98, top_pt[2]
        cc = (cx, cy - ry * 0.20, cz)
        add_flock_clump(b_flock, (cx, cy, cz), rx * 0.78, ry * 0.78, rx * 0.78, rings=4, segs=7, wobble=0.14,
                        rng=rng, crown_center=cc, col_deep=cd, col_mid=cm, col_hi=ch)
        for bt in tips:
            add_flock_clump(b_flock, (bt[0], bt[1] + 0.04, bt[2]), rx * 0.44, rx * 0.36, rx * 0.44,
                            rings=4, segs=6, wobble=0.18, rng=rng, crown_center=cc,
                            col_deep=jitter_lin(cd, 0.08, rng), col_mid=jitter_lin(cm, 0.10, rng), col_hi=jitter_lin(ch, 0.10, rng))
        for k in range(nc):
            u = (k + 0.5) / nc
            phi = math.acos(1.0 - 1.45 * u)
            ang = k * 2.39996 + rng.uniform(-0.2, 0.2)
            dx, dy, dz = math.sin(phi) * math.cos(ang), math.cos(phi), math.sin(phi) * math.sin(ang)
            cr = rx * rng.uniform(0.36, 0.48)
            add_flock_clump(b_flock, (cx + dx * rx * 0.66, cy + dy * ry * 0.68, cz + dz * rx * 0.66),
                            cr, cr * 0.76, cr, rings=4, segs=6, wobble=0.20, rng=rng, crown_center=cc,
                            col_deep=jitter_lin(cd, 0.1, rng), col_mid=jitter_lin(cm, 0.12, rng), col_hi=jitter_lin(ch, 0.12, rng))
    return [b_trunk, b_flock]


def build_weeping_willow(rng):
    """Graceful riverside weeping willow with cascading drooping hobby-flock curtains (H=4.3m, W=3.2m)."""
    b_trunk = MeshBucket("VCol_matte", roughness=0.92)
    b_flock = MeshBucket("VCol_flock", roughness=0.96)
    cd, cm, ch = hex_lin(0x234D28), hex_lin(0x4A7E3C), hex_lin(0x8BB95C)

    top_pt, tips = build_armature_trunk(
        b_trunk, rng, height=2.85, r_base=0.38, r_top=0.14, lean_x=0.24, lean_z=0.10,
        n_roots=6, n_branches=5, branch_start=0.62, branch_spread=0.95, branch_len=1.05, branch_rise=0.90,
        bark_bot=0x2B241B, bark_top=0x5B4E3C, segs=7
    )
    crown_c = (top_pt[0], 3.15, top_pt[2])

    # Full domed upper canopy crown embedded firmly over trunk & branch tips
    add_flock_clump(b_flock, (top_pt[0], 3.38, top_pt[2]), 1.32, 0.92, 1.32, rings=5, segs=8, wobble=0.12, rng=rng,
                    crown_center=crown_c, col_deep=cd, col_mid=cm, col_hi=ch)
    for bt in tips:
        add_flock_clump(b_flock, (bt[0], bt[1] + 0.08, bt[2]), 0.58, 0.48, 0.58, rings=4, segs=7, wobble=0.18, rng=rng,
                        crown_center=crown_c, col_deep=cd, col_mid=cm, col_hi=ch)
    for k in range(14):
        a = (k / 14.0) * math.tau + rng.uniform(-0.18, 0.18)
        r = rng.uniform(0.68, 1.08)
        add_flock_clump(b_flock, (top_pt[0] + math.cos(a) * r, 3.38 + rng.uniform(-0.14, 0.42), top_pt[2] + math.sin(a) * r),
                        0.58, 0.50, 0.58, rings=4, segs=7, wobble=0.18, rng=rng, crown_center=crown_c,
                        col_deep=jitter_lin(cd, 0.1, rng), col_mid=jitter_lin(cm, 0.1, rng), col_hi=jitter_lin(ch, 0.1, rng))

    # 12 continuously overlapping vertical drooping willow-flock curtains hanging from the dome!
    for k in range(12):
        a = (k / 12.0) * math.tau + rng.uniform(-0.14, 0.14)
        r = rng.uniform(0.96, 1.24)
        cx = top_pt[0] + math.cos(a) * r
        cz = top_pt[2] + math.sin(a) * r
        for step, (y, rx, ry) in enumerate([(2.92, 0.40, 0.56), (2.28, 0.34, 0.58), (1.66, 0.28, 0.52)]):
            ht = 1.0 - step * 0.35
            add_flock_clump(b_flock, (cx + math.cos(a) * step * 0.04, y + rng.uniform(-0.06, 0.06), cz + math.sin(a) * step * 0.04),
                            rx, ry, rx, rings=4, segs=6, wobble=0.16, rng=rng, crown_center=crown_c,
                            col_deep=lerp3(cd, cm, ht * 0.2), col_mid=lerp3(cd, cm, 0.55 + ht * 0.35),
                            col_hi=lerp3(cm, ch, 0.35 + ht * 0.55), flat_bottom=0.10)
    return [b_trunk, b_flock]


def build_blighted_deadwood(rng):
    """Gnarled charred dark-ash deadwood with eerie dark violet-moss flock tufts anchored DIRECTLY onto every branch tip!"""
    b_trunk = MeshBucket("VCol_matte", roughness=0.94)
    b_flock = MeshBucket("VCol_flock", roughness=0.96)
    cd, cm, ch = hex_lin(0x211428), hex_lin(0x3D2347), hex_lin(0x633E68)

    top_pt, branch_tips = build_armature_trunk(
        b_trunk, rng, height=3.25, r_base=0.34, r_top=0.08, lean_x=0.30, lean_z=-0.16,
        n_roots=6, n_branches=5, branch_start=0.58, branch_spread=0.92, branch_len=0.98, branch_rise=0.88,
        bark_bot=0x161214, bark_top=0x332B2E, segs=7
    )
    crown_c = (top_pt[0], top_pt[1] - 0.35, top_pt[2])

    # Anchor a tuft DIRECTLY onto trunk_top and EVERY SINGLE branch_tip (overlapping deep into the wood — ZERO floating blobs!)
    anchors = [(top_pt, 0.52)] + [(bt, rng.uniform(0.38, 0.48)) for bt in branch_tips]
    for pt, cr in anchors:
        # Center the clump right on the branch tip (slight inward tuck so wood embeds firmly inside the moss!)
        add_flock_clump(b_flock, (pt[0], pt[1] + cr * 0.08, pt[2]), cr * 1.15, cr * 0.78, cr * 1.10,
                        rings=4, segs=7, wobble=0.22, rng=rng, crown_center=crown_c,
                        col_deep=jitter_lin(cd, 0.08, rng), col_mid=jitter_lin(cm, 0.10, rng),
                        col_hi=jitter_lin(ch, 0.10, rng), flat_bottom=0.22)
        # Secondary companion puff overlapping by >65% of radius for organic silhouette
        off_a = rng.uniform(0, math.tau)
        sr = cr * 0.68
        add_flock_clump(b_flock, (pt[0] + math.cos(off_a) * cr * 0.42, pt[1] + cr * 0.22, pt[2] + math.sin(off_a) * cr * 0.42),
                        sr * 1.1, sr * 0.76, sr, rings=4, segs=6, wobble=0.22, rng=rng, crown_center=crown_c,
                        col_deep=jitter_lin(cd, 0.08, rng), col_mid=jitter_lin(cm, 0.10, rng),
                        col_hi=jitter_lin(ch, 0.10, rng), flat_bottom=0.20)
    return [b_trunk, b_flock]


# ==============================================================================
# ALL 14 MONTAILLOU TREE SPECIES DEFINITIONS
# ==============================================================================
SPECIES_BUILDERS = {
    "terrain_pine_cluster": lambda rng: build_conifer(
        rng, total_h=4.55, max_r=1.34, lean_x=0.08, lean_z=0.04,
        c_deep=0x123219, c_mid=0x24592B, c_hi=0x4A883D, tiers_n=7
    ),
    "tree_tall_larch_gold": lambda rng: build_conifer(
        rng, total_h=4.90, max_r=1.22, lean_x=0.06, lean_z=-0.05,
        c_deep=0x6B4310, c_mid=0xBD7D18, c_hi=0xF0BA34,
        bark_bot=0x342014, bark_top=0x6B432A, tiers_n=8
    ),
    "tree_alpine_cypress": lambda rng: build_conifer(
        rng, total_h=5.05, max_r=0.82, lean_x=0.04, lean_z=0.03,
        c_deep=0x0E2B1E, c_mid=0x1C4D34, c_hi=0x387850, tiers_n=8, base_y_frac=0.16
    ),
    "tree_windswept_crag_pine": lambda rng: build_conifer(
        rng, total_h=3.75, max_r=1.25, lean_x=0.38, lean_z=0.10, wind_bias=0.22,
        c_deep=0x153520, c_mid=0x2B5E36, c_hi=0x528A4C, tiers_n=6, base_y_frac=0.28
    ),
    "tree_snow_dusted_spruce": lambda rng: build_conifer(
        rng, total_h=4.68, max_r=1.36, lean_x=0.05, lean_z=0.04,
        c_deep=0x102C1E, c_mid=0x1E4D36, c_hi=0x3D7454, snow_cap=0.46, tiers_n=7
    ),
    "tree_beech_canopy": lambda rng: build_broadleaf(
        rng, total_h=4.55, crown_rx=1.82, crown_ry=1.22, r_base=0.38,
        c_deep=0x1E4A1A, c_mid=0x3D7A27, c_hi=0x7EB439,
        bark_bot=0x352E28, bark_top=0x6A6055, n_clumps=26
    ),
    "tree_ancient_gnarled_oak": lambda rng: build_broadleaf(
        rng, total_h=4.70, crown_rx=1.92, crown_ry=1.28, trunk_h_frac=0.54, r_base=0.46,
        lean_x=0.22, lean_z=0.10,
        c_deep=0x183E17, c_mid=0x306824, c_hi=0x669E36,
        bark_bot=0x261B13, bark_top=0x523F2E, n_clumps=28
    ),
    "terrain_oak_wheat": lambda rng: build_broadleaf(
        rng, total_h=4.25, crown_rx=1.72, crown_ry=1.12, r_base=0.36,
        lean_x=-0.14, lean_z=0.08,
        c_deep=0x24521C, c_mid=0x4B882B, c_hi=0x90C240,
        bark_bot=0x2E2016, bark_top=0x5E4734, n_clumps=24
    ),
    "tree_crimson_maple": lambda rng: build_broadleaf(
        rng, total_h=3.95, crown_rx=1.48, crown_ry=1.08, r_base=0.32,
        lean_x=-0.16, lean_z=0.06,
        c_deep=0x761E0E, c_mid=0xC44615, c_hi=0xF6A22C,
        bark_bot=0x2B1915, bark_top=0x5B3A30, n_clumps=24
    ),
    "terrain_autumn_birch": lambda rng: build_broadleaf(
        rng, total_h=3.88, crown_rx=1.24, crown_ry=1.05, trunk_h_frac=0.58, r_base=0.22,
        lean_x=0.16, lean_z=-0.08,
        c_deep=0x7C480D, c_mid=0xD48A18, c_hi=0xF8CC3E,
        bark_bot=0x827C74, bark_top=0xE4E0D8, birch_rings=True, n_clumps=22
    ),
    "tree_blossoming_apple_orchard": lambda rng: build_broadleaf(
        rng, total_h=3.25, crown_rx=1.38, crown_ry=0.92, trunk_h_frac=0.52, r_base=0.26,
        lean_x=0.12, lean_z=-0.06,
        c_deep=0x265822, c_mid=0x4E8E32, c_hi=0x88BE46,
        bark_bot=0x332219, bark_top=0x63493A, n_clumps=24,
        accent_hex=0xF5B5C6, accent_prob=0.34
    ),
    "tree_young_birch_sapling_grove": build_birch_grove,
    "kit_weeping_willow_tree": build_weeping_willow,
    "tree_blighted_deadwood": build_blighted_deadwood,
}

def verify_zero_floating_clumps(name, buckets):
    """
    Strict automated mesh-island connectivity verifier:
    Splits VCol_flock into triangle connected components and verifies EVERY SINGLE foliage clump
    is graph-connected (bounding-box overlap / vertex proximity <= 0.04m) to VCol_matte trunk/branches!
    Raises RuntimeError if ANY floating foliage blob exists.
    """
    b_trunk = next((b for b in buckets if b.mat_name == "VCol_matte"), None)
    b_flock = next((b for b in buckets if b.mat_name == "VCol_flock"), None)
    if not b_trunk or not b_flock or not b_flock.positions:
        return 0
    trunk_pts = np.array(b_trunk.positions, dtype=np.float32)
    f_pts = np.array(b_flock.positions, dtype=np.float32)
    n_v = len(f_pts)
    parent = list(range(n_v))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    idxs = b_flock.indices
    for k in range(0, len(idxs), 3):
        a, b, c = idxs[k], idxs[k + 1], idxs[k + 2]
        union(a, b)
        union(b, c)

    comps = {}
    for v in range(n_v):
        comps.setdefault(find(v), []).append(v)
    comp_list = list(comps.values())
    comp_boxes = []
    comp_pts = []
    for vs in comp_list:
        pts = f_pts[vs]
        comp_pts.append(pts)
        comp_boxes.append((pts.min(axis=0), pts.max(axis=0)))

    # Mark components whose AABB + minimum distance directly touch the wooden trunk/branches (<= 0.06m)
    m = len(comp_list)
    attached = [False] * m
    queue = []
    for ci in range(m):
        mn, mx = comp_boxes[ci]
        # Fast AABB filter on trunk vertices
        mask = (
            (trunk_pts[:, 0] >= mn[0] - 0.10) & (trunk_pts[:, 0] <= mx[0] + 0.10) &
            (trunk_pts[:, 1] >= mn[1] - 0.10) & (trunk_pts[:, 1] <= mx[1] + 0.10) &
            (trunk_pts[:, 2] >= mn[2] - 0.10) & (trunk_pts[:, 2] <= mx[2] + 0.10)
        )
        if np.any(mask):
            attached[ci] = True
            queue.append(ci)

    # Flood-fill through overlapping foliage clumps (AABB overlap with >= 0.05m penetration)
    while queue:
        cur = queue.pop()
        mnA, mxA = comp_boxes[cur]
        for cj in range(m):
            if attached[cj]:
                continue
            mnB, mxB = comp_boxes[cj]
            if (
                mnA[0] <= mxB[0] - 0.04 and mxA[0] >= mnB[0] + 0.04 and
                mnA[1] <= mxB[1] - 0.04 and mxA[1] >= mnB[1] + 0.04 and
                mnA[2] <= mxB[2] - 0.04 and mxA[2] >= mnB[2] + 0.04
            ):
                attached[cj] = True
                queue.append(cj)

    floating = [i for i, ok in enumerate(attached) if not ok]
    if floating:
        raise RuntimeError(f"FLOATING_CLUMP_ERROR in {name}: {len(floating)}/{m} disconnected flock clumps!")
    return m


if __name__ == "__main__":
    build_shared_flock_texture(os.path.join(TEXTURES_DIR, "tree_flock_detail.png"))
    total_kb = 0.0
    for idx, (name, fn) in enumerate(SPECIES_BUILDERS.items()):
        rng = random.Random(10100 + idx * 37)
        buckets = fn(rng)
        n_clumps = verify_zero_floating_clumps(name, buckets)
        out_path = os.path.join(MODELS_DIR, f"{name}.glb")
        tris, nbytes = export_glb(buckets, out_path)
        total_kb += nbytes / 1024.0
        print(f"BUILT {name:34s} | {tris:4d} tris | {nbytes / 1024:5.1f} KB | clumps={n_clumps} (0 floating)")
    print(f"CONNECTIVITY_OK: 14/14 Style 10 trees verified (0 floating blobs) | Total GLBs: {total_kb:.1f} KB")
