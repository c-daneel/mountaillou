r"""
Montaillou — Idempotent Deep Sub-Grade Rock Foundation Builder for Cliff, Cave & Mine GLBs
------------------------------------------------------------------------------------------
Preserves all existing KHR_draco_mesh_compression primitives byte-for-byte and appends
(or idempotently replaces) an uncompressed `Foundation_matte` scene node sharing the
existing `VCol_matte` material so cliff faces, caves, and mine entrances never expose
floating razor-flat undersides on sloped terrain, and `terrain_mine_entrance` extends
deeply into the mountain hillside behind the tunnel mouth.

Targets:
  - D:\Montaillou\models\terrain_mine_entrance.glb
  - D:\Montaillou\models\kit_limestone_cliff_face.glb
  - D:\Montaillou\models\kit_cliff_crypt_grate.glb
  - D:\Montaillou\models\kit_limestone_cave_den.glb
"""

import json
import math
import os
import random
import struct

MODELS_DIR = r"D:\Montaillou\models"


def hex_to_lin(h: str):
    h = h.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    return (pow(r, 2.2), pow(g, 2.2), pow(b, 2.2))


def shade_lin(col, k):
    return (
        max(0.002, min(1.0, col[0] * k)),
        max(0.002, min(1.0, col[1] * k)),
        max(0.002, min(1.0, col[2] * k)),
    )


def sub3(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def cross3(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def dot3(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def norm3(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (0.0, 1.0, 0.0) if l < 1e-8 else (v[0] / l, v[1] / l, v[2] / l)


class FlatMeshBuilder:
    def __init__(self):
        self.pos = []
        self.nrm = []
        self.col = []
        self.idx = []

    def add_tri(self, p0, p1, p2, color, center):
        n = cross3(sub3(p1, p0), sub3(p2, p0))
        if dot3(n, n) < 1e-12:
            return
        tri_c = ((p0[0] + p1[0] + p2[0]) / 3.0, (p0[1] + p1[1] + p2[1]) / 3.0, (p0[2] + p1[2] + p2[2]) / 3.0)
        if dot3(n, sub3(tri_c, center)) < 0.0:
            p1, p2 = p2, p1
            n = (-n[0], -n[1], -n[2])
        nu = norm3(n)
        base = len(self.pos)
        for p in (p0, p1, p2):
            self.pos.append(p)
            self.nrm.append(nu)
            self.col.append(color)
        self.idx.extend((base, base + 1, base + 2))

    def add_rock_slab(
        self,
        x0, x1, y0, y1, z0, z1,
        color_hex,
        seed=0,
        nx=4, ny=3, nz=2,
        jag=0.045,
        strata=0.035,
        flare_bot=1.06,
        taper_top=0.96,
        clamp_z_max=None,
        clamp_y_max=None,
        dome_top=0.0,
    ):
        rng = random.Random(seed)
        base_col = hex_to_lin(color_hex)
        cx, cy, cz = 0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.5 * (z0 + z1)
        hx, hy, hz = 0.5 * (x1 - x0), 0.5 * (y1 - y0), 0.5 * (z1 - z0)
        phx, phy, phz = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)

        pts = {}
        for ix in range(nx + 1):
            for iy in range(ny + 1):
                for iz in range(nz + 1):
                    if ix not in (0, nx) and iy not in (0, ny) and iz not in (0, nz):
                        continue
                    ux = (ix / float(nx)) * 2.0 - 1.0
                    uy = (iy / float(ny)) * 2.0 - 1.0
                    uz = (iz / float(nz)) * 2.0 - 1.0
                    # Smooth vertical taper from flared root bottom to tucked top
                    t_up = 0.5 * (uy + 1.0)
                    xz_scale = flare_bot * (1.0 - t_up) + taper_top * t_up
                    px = cx + ux * hx * xz_scale
                    py = cy + uy * hy
                    pz = cz + uz * hz * xz_scale

                    # Sedimentary horizontal ledges + organic angular fracture facets
                    if iy not in (0, ny):
                        ledge = math.sin(py * 5.2 + phy) * strata
                        px += ux * ledge + rng.uniform(-jag, jag)
                        pz += uz * ledge + rng.uniform(-jag, jag)
                        py += rng.uniform(-jag * 0.45, jag * 0.45)
                    elif iy == ny:
                        if dome_top > 0.0:
                            r2 = min(1.0, 0.5 * (ux * ux + uz * uz))
                            py += dome_top * (1.0 - r2 * 0.85) + math.sin(px * 2.6 + phx) * math.cos(pz * 2.6 + phz) * dome_top * 0.22
                        else:
                            py += rng.uniform(-jag * 0.2, jag * 0.2)
                    else:
                        px += rng.uniform(-jag * 0.5, jag * 0.5)
                        pz += rng.uniform(-jag * 0.5, jag * 0.5)

                    if clamp_z_max is not None and pz > clamp_z_max:
                        pz = clamp_z_max
                    if clamp_y_max is not None and py > clamp_y_max:
                        py = clamp_y_max
                    pts[(ix, iy, iz)] = (px, py, pz)

        center = (cx, cy, cz)

        def emit_quad(a, b, c, d, shade_k):
            col = shade_lin(base_col, shade_k)
            self.add_tri(a, b, c, col, center)
            self.add_tri(a, c, d, col, center)

        # Six faces of the grid box
        # Front/Back (iz = 0, nz)
        for iz in (0, nz):
            for ix in range(nx):
                for iy in range(ny):
                    k = 0.90 + 0.14 * (iy / max(1, ny)) + rng.uniform(-0.04, 0.04)
                    emit_quad(pts[(ix, iy, iz)], pts[(ix + 1, iy, iz)], pts[(ix + 1, iy + 1, iz)], pts[(ix, iy + 1, iz)], k)
        # Left/Right (ix = 0, nx)
        for ix in (0, nx):
            for iz in range(nz):
                for iy in range(ny):
                    k = 0.86 + 0.14 * (iy / max(1, ny)) + rng.uniform(-0.04, 0.04)
                    emit_quad(pts[(ix, iy, iz)], pts[(ix, iy, iz + 1)], pts[(ix, iy + 1, iz + 1)], pts[(ix, iy + 1, iz)], k)
        # Top/Bottom (iy = 0, ny)
        for iy in (0, ny):
            for ix in range(nx):
                for iz in range(nz):
                    k = (1.03 if iy == ny else 0.72) + rng.uniform(-0.03, 0.03)
                    emit_quad(pts[(ix, iy, iz)], pts[(ix + 1, iy, iz)], pts[(ix + 1, iy, iz + 1)], pts[(ix, iy, iz + 1)], k)


def build_mine_entrance_foundation() -> FlatMeshBuilder:
    b = FlatMeshBuilder()
    # Left & Right sub-grade slate rock roots (tucked inside y>0 walls, flared deep underground)
    b.add_rock_slab(-1.82, -0.94, -1.25, 0.06, -1.04, 0.68, "#4b4e54", seed=101, nx=3, ny=3, nz=3, jag=0.04, flare_bot=1.08, taper_top=0.95, clamp_y_max=0.06)
    b.add_rock_slab( 0.94,  1.82, -1.25, 0.06, -1.04, 0.68, "#4b4e54", seed=102, nx=3, ny=3, nz=3, jag=0.04, flare_bot=1.08, taper_top=0.95, clamp_y_max=0.06)
    # Sub-threshold stone bed strictly below y = -0.022 (zero z-fighting with threshold/rails!)
    b.add_rock_slab(-1.50,  1.50, -1.15, -0.022, -0.58, 0.86, "#393c42", seed=103, nx=4, ny=2, nz=3, jag=0.03, flare_bot=1.05, taper_top=0.98, clamp_y_max=-0.022)
    # Solid Rear Mountain Rock Back-Mass strictly behind z <= -0.62 (safely behind Mine_TunnelVoidBack at z = -0.52!)
    rear_cols = [
        (-1.74, -0.52, -1.25, 2.28, -1.78, -0.66, "#393c42", 111),
        (-0.62,  0.62, -1.25, 2.38, -1.84, -0.64, "#4b4e54", 112),
        ( 0.52,  1.74, -1.25, 2.26, -1.78, -0.66, "#595d64", 113),
    ]
    for x0, x1, y0, y1, z0, z1, hx, sd in rear_cols:
        b.add_rock_slab(x0, x1, y0, y1, z0, z1, hx, seed=sd, nx=3, ny=4, nz=2, jag=0.045, strata=0.035, flare_bot=1.07, taper_top=0.92, clamp_z_max=-0.62)
    # Organic mossy/alpine turf cap crowning the rear rock back-mass so overhead views blend seamlessly into cliff tops
    b.add_rock_slab(-1.46,  0.18, 2.18, 2.42, -1.70, -0.84, "#3c522d", seed=121, nx=4, ny=2, nz=3, jag=0.03, strata=0.015, flare_bot=0.98, taper_top=0.90, clamp_z_max=-0.82, dome_top=0.16)
    b.add_rock_slab(-0.18,  1.46, 2.18, 2.40, -1.68, -0.86, "#5e6f35", seed=122, nx=4, ny=2, nz=3, jag=0.03, strata=0.015, flare_bot=0.98, taper_top=0.90, clamp_z_max=-0.82, dome_top=0.15)
    return b


def build_limestone_cliff_foundation() -> FlatMeshBuilder:
    b = FlatMeshBuilder()
    cols = [
        (-2.40, -1.16, "#a39883", 201),
        (-1.24,  0.04, "#bfb49d", 202),
        (-0.04,  1.22, "#888072", 203),
        ( 1.14,  2.36, "#a39883", 204),
    ]
    for x0, x1, hx, sd in cols:
        b.add_rock_slab(x0, x1, -1.35, 0.04, -1.34, 1.36, hx, seed=sd, nx=3, ny=3, nz=3, jag=0.05, strata=0.04, flare_bot=1.08, taper_top=0.94, clamp_y_max=0.04)
    return b


def build_crypt_grate_foundation() -> FlatMeshBuilder:
    b = FlatMeshBuilder()
    cols = [
        (-2.08, -0.66, "#464a50", 301),
        (-0.74,  0.74, "#35393f", 302),
        ( 0.66,  2.02, "#5c6168", 303),
    ]
    for x0, x1, hx, sd in cols:
        b.add_rock_slab(x0, x1, -1.30, -0.015, -1.30, 1.18, hx, seed=sd, nx=3, ny=3, nz=3, jag=0.04, strata=0.035, flare_bot=1.07, taper_top=0.96, clamp_y_max=-0.015)
    return b


def build_cave_den_foundation() -> FlatMeshBuilder:
    b = FlatMeshBuilder()
    cols = [
        (-2.52, -1.20, "#a39883", 401),
        (-1.28,  0.04, "#888072", 402),
        (-0.04,  1.26, "#bfb49d", 403),
        ( 1.18,  2.42, "#a39883", 404),
    ]
    for x0, x1, hx, sd in cols:
        b.add_rock_slab(x0, x1, -1.30, -0.010, -1.98, 1.62, hx, seed=sd, nx=3, ny=3, nz=3, jag=0.05, strata=0.04, flare_bot=1.07, taper_top=0.95, clamp_y_max=-0.010)
    return b


def patch_glb(filename: str, builder: FlatMeshBuilder):
    path = os.path.join(MODELS_DIR, filename)
    with open(path, "rb") as f:
        data = f.read()
    magic, version, total_len = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2, f"Invalid GLB header in {filename}"
    j_len, j_type = struct.unpack_from("<II", data, 12)
    assert j_type == 0x4E4F534A, f"Expected JSON chunk in {filename}"
    j = json.loads(data[20 : 20 + j_len].decode("utf-8"))
    bin_hdr_off = 20 + j_len
    b_len, b_type = struct.unpack_from("<II", data, bin_hdr_off)
    assert b_type == 0x004E4942, f"Expected BIN chunk in {filename}"
    bin_data = bytearray(data[bin_hdr_off + 8 : bin_hdr_off + 8 + b_len])

    # Idempotency: strip any previously appended Foundation_matte payload back to exact Draco base
    extras = j.setdefault("extras", {})
    if "foundationBase" in extras:
        base = extras["foundationBase"]
        bin_data = bin_data[: base["binLen"]]
        j["nodes"] = j["nodes"][: base["numNodes"]]
        j["meshes"] = j["meshes"][: base["numMeshes"]]
        j["accessors"] = j["accessors"][: base["numAccessors"]]
        j["bufferViews"] = j["bufferViews"][: base["numBufferViews"]]
        j["scenes"][0]["nodes"] = list(base["sceneNodes"])
    else:
        orig_len = j["buffers"][0]["byteLength"]
        bin_data = bin_data[:orig_len]
        extras["foundationBase"] = {
            "binLen": orig_len,
            "numNodes": len(j["nodes"]),
            "numMeshes": len(j["meshes"]),
            "numAccessors": len(j["accessors"]),
            "numBufferViews": len(j["bufferViews"]),
            "sceneNodes": list(j["scenes"][0]["nodes"]),
        }

    # Find VCol_matte material index
    mat_idx = 0
    for i, m in enumerate(j.get("materials", [])):
        if m.get("name") == "VCol_matte":
            mat_idx = i
            break

    def append_bv(raw_bytes: bytes, target: int) -> int:
        while len(bin_data) % 4 != 0:
            bin_data.append(0)
        off = len(bin_data)
        bin_data.extend(raw_bytes)
        bv_idx = len(j["bufferViews"])
        j["bufferViews"].append({
            "buffer": 0,
            "byteOffset": off,
            "byteLength": len(raw_bytes),
            "target": target,
        })
        return bv_idx

    v_count = len(builder.pos)
    pos_bytes = b"".join(struct.pack("<fff", *p) for p in builder.pos)
    nrm_bytes = b"".join(struct.pack("<fff", *n) for n in builder.nrm)
    col_bytes = b"".join(struct.pack("<fff", *c) for c in builder.col)
    use_u32 = v_count > 65535
    idx_bytes = b"".join(struct.pack("<I" if use_u32 else "<H", i) for i in builder.idx)

    bv_pos = append_bv(pos_bytes, 34962)
    bv_nrm = append_bv(nrm_bytes, 34962)
    bv_col = append_bv(col_bytes, 34962)
    bv_idx = append_bv(idx_bytes, 34963)

    mn = [min(p[k] for p in builder.pos) for k in range(3)]
    mx = [max(p[k] for p in builder.pos) for k in range(3)]

    acc_pos = len(j["accessors"])
    j["accessors"].append({
        "bufferView": bv_pos, "componentType": 5126, "count": v_count, "type": "VEC3",
        "min": [round(x, 6) for x in mn], "max": [round(x, 6) for x in mx],
    })
    acc_nrm = len(j["accessors"])
    j["accessors"].append({"bufferView": bv_nrm, "componentType": 5126, "count": v_count, "type": "VEC3"})
    acc_col = len(j["accessors"])
    j["accessors"].append({"bufferView": bv_col, "componentType": 5126, "count": v_count, "type": "VEC3"})
    acc_idx = len(j["accessors"])
    j["accessors"].append({"bufferView": bv_idx, "componentType": 5125 if use_u32 else 5123, "count": len(builder.idx), "type": "SCALAR"})

    mesh_idx = len(j["meshes"])
    j["meshes"].append({
        "name": "Foundation_matte",
        "primitives": [{
            "attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm, "COLOR_0": acc_col},
            "indices": acc_idx,
            "material": mat_idx,
        }],
    })
    node_idx = len(j["nodes"])
    j["nodes"].append({"name": "Foundation_matte", "mesh": mesh_idx})
    j["scenes"][0]["nodes"].append(node_idx)

    while len(bin_data) % 4 != 0:
        bin_data.append(0)
    j["buffers"][0]["byteLength"] = len(bin_data)

    json_bytes = json.dumps(j, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    out_len = 12 + 8 + len(json_bytes) + 8 + len(bin_data)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, out_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_data), 0x004E4942))
        f.write(bin_data)
    print(f"GROUNDED {filename}: +{v_count} verts ({len(builder.idx)//3} tris), min={[round(x,3) for x in mn]}, max={[round(x,3) for x in mx]}, size={out_len}B")


def main():
    patch_glb("terrain_mine_entrance.glb", build_mine_entrance_foundation())
    patch_glb("kit_limestone_cliff_face.glb", build_limestone_cliff_foundation())
    patch_glb("kit_cliff_crypt_grate.glb", build_crypt_grate_foundation())
    patch_glb("kit_limestone_cave_den.glb", build_cave_den_foundation())


if __name__ == "__main__":
    main()
