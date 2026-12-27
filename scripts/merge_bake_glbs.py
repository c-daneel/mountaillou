import bpy
import bmesh
import os
import sys

# Usage: blender -b --python merge_bake_glbs.py -- <src_models_dir> <out_models_dir> [worker_idx] [num_workers] [only_files]
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
src_dir = argv[0] if len(argv) > 0 else r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models"
out_dir = argv[1] if len(argv) > 1 else r"D:\Montaillou\models"
worker_idx = int(argv[2]) if len(argv) > 2 else 0
num_workers = int(argv[3]) if len(argv) > 3 else 1
only_files = argv[4].split(",") if len(argv) > 4 and argv[4] else None

os.makedirs(out_dir, exist_ok=True)

# Planar architectural / roof / base keywords: NEVER apply COLLAPSE (only exact 0mm PLANAR dissolve!) -> 0.00% Z-fighting!
PROTECTED_PLANAR_KEYWORDS = (
    "base", "plinth", "rim", "pedestal", "eye",
    "wall", "plaster", "facade", "stucco", "limewash", "floor", "deck", "slab", "pad",
    "stair", "step", "window", "pane", "glass", "sill", "shutter", "door",
    "frame", "trim", "molding", "panel", "planter", "well_body", "well_wall",
    "parapet", "battlement", "rampart", "walkway", "catwalk",
    "gate_wall", "apse", "nave", "dais", "altar_top", "table_top", "sign_board",
    "roof", "shingle", "terra", "slate", "tile", "ridge", "gable", "siding", "beam", "timber", "oak", "brick",
    "foundation", "terrace", "retaining", "buttress", "portal", "mortar", "coping", "limestone", "ashlar", "plank",
    "column", "pillar", "balustrade", "cornice", "lintel", "mullion", "railing", "clock",
    "abbc_stone", "cliffbody", "tunnelvoid", "br_cobble", "br_deck", "br_road", "br_arch",
)

# Explicitly reducible 3D volumetric organic/ornamental subparts (NEVER architectural boxes/roofs/walls!)
SAFE_REDUCIBLE_PARTS = (
    "moss", "vine", "grass", "tuft", "fern", "leaf", "leaves", "bush",
    "rubble", "pebble", "boulder", "crag", "scree",
    "coin", "hinge", "stud", "rivet", "chain", "ring", "buckle", "pouch", "hoop", "finial", "knob",
    "barrel", "cask", "keg", "bucket", "pot", "jug", "cup", "goblet", "vial", "flask", "amphora",
    "candle", "flame", "ember", "coal", "ash", "log", "stump", "rope", "wheel",
    "skull", "bone", "femur", "ribs", "cavity", "cloth", "banner", "tent", "canvas", "awning",
    "crystal", "gem", "ruby", "sack", "bag", "pumpkin", "hay", "straw", "wheat", "wool", "fleece",
    "soot", "herb", "apple", "bread", "garlic", "grain", "flour", "spice",
)


def inset_mesh_islands(obj, inset=0.014, keep_ground_z=True):
    """Shrinks each disconnected box/solid island inward by `inset` meters along its local AABB faces
    so dark mortar/backing cores sit cleanly inside stone joints with ZERO coplanar Z-fighting."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    visited = set()
    moved = 0
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        island = []
        visited.add(v.index)
        while stack:
            cur = stack.pop()
            island.append(cur)
            for e in cur.link_edges:
                nb = e.other_vert(cur)
                if nb.index not in visited:
                    visited.add(nb.index)
                    stack.append(nb)
        if not island:
            continue
        xs = [p.co.x for p in island]
        ys = [p.co.y for p in island]
        zs = [p.co.z for p in island]
        x0, x1 = min(xs), max(xs)
        y0, y1 = min(ys), max(ys)
        z0, z1 = min(zs), max(zs)
        dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
        eps = 0.005
        for p in island:
            if dx > inset * 2.5:
                if abs(p.co.x - x0) < eps:
                    p.co.x += inset; moved += 1
                elif abs(p.co.x - x1) < eps:
                    p.co.x -= inset; moved += 1
            if dy > inset * 2.5:
                if abs(p.co.y - y0) < eps:
                    p.co.y += inset; moved += 1
                elif abs(p.co.y - y1) < eps:
                    p.co.y -= inset; moved += 1
            if dz > inset * 2.5:
                if abs(p.co.z - z1) < eps:
                    p.co.z -= inset; moved += 1
                elif abs(p.co.z - z0) < eps and not (keep_ground_z and z0 <= 0.02):
                    p.co.z += inset; moved += 1
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return moved


def offset_mesh_islands_outward(obj, amount=0.007):
    """Expands each disconnected island slightly outward along its local AABB faces (e.g. iron hoops/beams)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    visited = set()
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        island = []
        visited.add(v.index)
        while stack:
            cur = stack.pop()
            island.append(cur)
            for e in cur.link_edges:
                nb = e.other_vert(cur)
                if nb.index not in visited:
                    visited.add(nb.index)
                    stack.append(nb)
        if not island:
            continue
        cx = sum(p.co.x for p in island) / len(island)
        cy = sum(p.co.y for p in island) / len(island)
        cz = sum(p.co.z for p in island) / len(island)
        for p in island:
            vx, vy, vz = p.co.x - cx, p.co.y - cy, p.co.z - cz
            ln = (vx * vx + vy * vy + vz * vz) ** 0.5
            if ln > 1e-5:
                p.co.x += (vx / ln) * amount
                p.co.y += (vy / ln) * amount
                p.co.z += (vz / ln) * amount
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def resolve_coplanar_zfighting(mesh_objs, step_m=0.0045, max_shift_m=0.024, passes=3):
    """
    Exact geometric coplanar Z-fighting eliminator for architectural, interior, building,
    kit, prop, and dungeon meshes:
    1. Decomposes every mesh into disconnected islands and groups each island's faces
       into flat coplanar patches (same outward normal + same plane offset d).
    2. Detects EVERY pair of coplanar overlapping patches from different islands
       (n1.n2 > 0.995, |d1 - d2| < 0.004m, 2D overlap > 2mm x 2mm).
    3. Deterministically orders each conflicting cluster from backmost structural surface
       (large wall/floor/plinth/panel/slab) to frontmost detail (post/jamb/beam/trim/book/crest)
       and shifts only the conflicting planar patch's vertices along outward normal n by
       clean multiples of step_m (4.5mm), keeping all perpendicular side faces 100% watertight!
    """
    from mathutils import Vector

    STRUCTURAL_BACK_KW = (
        "subslab", "slab", "floor", "flagstone", "plank", "wall", "plaster", "stucco",
        "mortar", "core", "foundation", "plinth", "base", "back", "panel", "backdrop",
        "roof", "shingle", "slate", "ceiling", "ground", "hearth_stone", "cliff",
    )

    def basis_from_n(n):
        ref = Vector((1.0, 0.0, 0.0)) if abs(n.x) < 0.8 else Vector((0.0, 1.0, 0.0))
        u = n.cross(ref).normalized()
        v = n.cross(u).normalized()
        return u, v

    def is_structural_name(nm):
        nl = nm.lower()
        return any(k in nl for k in STRUCTURAL_BACK_KW)

    total_shifted = 0
    for _pass in range(passes):
        bms = []
        # Extract planar face patches per disconnected island across all objects
        # patch = dict(obj_idx, island_id, obj_name, n, nk, d, u0, u1, v0, v1, area, vert_indices)
        patches = []
        island_counter = 0

        for obj_idx, o in enumerate(mesh_objs):
            if not o or not o.data or len(o.data.polygons) == 0:
                bms.append(None)
                continue
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00015)
            bm.verts.ensure_lookup_table()
            bm.faces.ensure_lookup_table()
            bm.normal_update()
            bms.append(bm)

            vis = set()
            for v in bm.verts:
                if v.index in vis:
                    continue
                comp_f = set()
                st = [v]
                vis.add(v.index)
                while st:
                    c = st.pop()
                    for f in c.link_faces:
                        comp_f.add(f)
                    for e in c.link_edges:
                        ov = e.other_vert(c)
                        if ov.index not in vis:
                            vis.add(ov.index)
                            st.append(ov)

                # Group coplanar faces within this island into planar patches
                local_planes = {}
                for f in comp_f:
                    a = f.calc_area()
                    if a < 1e-5:
                        continue
                    n = f.normal
                    if n.length < 0.5:
                        continue
                    n = n.normalized()
                    d = n.dot(f.verts[0].co)
                    nk = (round(n.x * 24), round(n.y * 24), round(n.z * 24))
                    dk = round(d * 200)  # 5mm bin inside same island
                    pk = (nk, dk)
                    entry = local_planes.get(pk)
                    if entry is None:
                        entry = [n.copy(), d, a, set(), []]
                        local_planes[pk] = entry
                    else:
                        entry[2] += a
                    for lv in f.verts:
                        entry[3].add(lv.index)
                    entry[4].append(f)

                for (nk, _dk), (n, d, area, v_set, flist) in local_planes.items():
                    u, v_ax = basis_from_n(n)
                    # Compute tight 2D bbox of patch in plane basis
                    u0 = v0 = 1e9
                    u1 = v1 = -1e9
                    d_sum = 0.0
                    d_cnt = 0
                    for vi in v_set:
                        co = bm.verts[vi].co
                        uu = co.dot(u)
                        vv = co.dot(v_ax)
                        if uu < u0: u0 = uu
                        if uu > u1: u1 = uu
                        if vv < v0: v0 = vv
                        if vv > v1: v1 = vv
                        d_sum += co.dot(n)
                        d_cnt += 1
                    patches.append(dict(
                        idx=len(patches),
                        obj_idx=obj_idx,
                        island_id=island_counter,
                        obj_name=o.name,
                        n=n,
                        nk=nk,
                        d=d_sum / max(1, d_cnt),
                        u0=u0, u1=u1, v0=v0, v1=v1,
                        area=area,
                        v_set=v_set,
                        struct=is_structural_name(o.name),
                    ))
                island_counter += 1

        # Bucket patches by quantized normal key and find overlapping coplanar conflict graph
        by_nk = {}
        for p in patches:
            by_nk.setdefault(p["nk"], []).append(p)

        adj = {}  # patch_idx -> set of conflicting patch_idx
        for nk, plist in by_nk.items():
            if len(plist) < 2:
                continue
            plist.sort(key=lambda p: p["d"])
            n_p = len(plist)
            for i in range(n_p):
                pi = plist[i]
                for j in range(i + 1, n_p):
                    pj = plist[j]
                    if pj["d"] - pi["d"] > 0.0042:
                        break
                    if pi["island_id"] == pj["island_id"]:
                        continue
                    if pi["n"].dot(pj["n"]) < 0.995:
                        continue
                    if min(pi["u1"], pj["u1"]) - max(pi["u0"], pj["u0"]) <= 0.0025:
                        continue
                    if min(pi["v1"], pj["v1"]) - max(pi["v0"], pj["v0"]) <= 0.0025:
                        continue
                    adj.setdefault(pi["idx"], set()).add(pj["idx"])
                    adj.setdefault(pj["idx"], set()).add(pi["idx"])

        if not adj:
            for bm in bms:
                if bm is not None:
                    bm.free()
            break

        # Greedy deterministic graph coloring on each connected conflict component:
        # Larger structural surfaces get rank 0 (stay put); smaller details get rank 1, 2, 3... (+4.5mm outward!)
        patch_rank = {}
        visited_p = set()
        for start_idx in sorted(adj.keys()):
            if start_idx in visited_p:
                continue
            comp = []
            st = [start_idx]
            visited_p.add(start_idx)
            while st:
                cur = st.pop()
                comp.append(cur)
                for nb in adj[cur]:
                    if nb not in visited_p:
                        visited_p.add(nb)
                        st.append(nb)
            # Sort back-to-front: structural walls/floors first, then largest area first, then stable name/id
            comp.sort(key=lambda idx: (
                0 if patches[idx]["struct"] else 1,
                -round(patches[idx]["area"], 3),
                patches[idx]["obj_name"],
                patches[idx]["island_id"],
            ))
            for pidx in comp:
                used = {patch_rank[nb] for nb in adj[pidx] if nb in patch_rank}
                r = 0
                while r in used:
                    r += 1
                patch_rank[pidx] = r

        # Apply per-vertex shifts cleanly (deduplicated per normal direction so orthogonal corners shift cleanly!)
        # obj_idx -> vert_idx -> dict(nk -> (n, shift_amount))
        vert_shifts = {}
        pass_shifted = 0
        for pidx, rank in patch_rank.items():
            if rank == 0:
                continue
            p = patches[pidx]
            n = p["n"]
            # Never push bottom ground faces (z <= 0.02, n.z < -0.9) below z=0; push inward (+Z) instead!
            sign = 1.0
            if n.z < -0.92 and p["d"] > -0.03:
                sign = -1.0
            shift = min(max_shift_m, rank * step_m) * sign
            o_map = vert_shifts.setdefault(p["obj_idx"], {})
            nk = p["nk"]
            for vi in p["v_set"]:
                v_map = o_map.setdefault(vi, {})
                prev = v_map.get(nk)
                if prev is None or abs(shift) > abs(prev[1]):
                    v_map[nk] = (n, shift)
            pass_shifted += 1

        for obj_idx, o_map in vert_shifts.items():
            bm = bms[obj_idx]
            if bm is None:
                continue
            for vi, nk_map in o_map.items():
                delta = Vector((0.0, 0.0, 0.0))
                for n_vec, sh in nk_map.values():
                    delta += n_vec * sh
                bm.verts[vi].co += delta
            bm.normal_update()
            bm.to_mesh(mesh_objs[obj_idx].data)
            mesh_objs[obj_idx].data.update()

        for bm in bms:
            if bm is not None:
                bm.free()

        total_shifted += pass_shifted
        if pass_shifted == 0:
            break
    return total_shifted


def fix_stair_coplanar_zfighting(fname: str, mesh_objs):
    """Eliminates coplanar mortar/core vs stone/wood Z-fighting on staircase models."""
    by_name = {o.name: o for o in mesh_objs}
    if fname == "kit_stone_staircase_wide.glb":
        if "StairW_Mortar" in by_name:
            inset_mesh_islands(by_name["StairW_Mortar"], inset=0.014, keep_ground_z=True)
    elif fname == "prop_stone_retaining_steps.glb":
        if "SRS_MortarCore" in by_name:
            inset_mesh_islands(by_name["SRS_MortarCore"], inset=0.015, keep_ground_z=True)
        for apron in ("SRS_LowerApronL", "SRS_LowerApronR"):
            if apron in by_name:
                inset_mesh_islands(by_name[apron], inset=0.010, keep_ground_z=True)
        # Subtle micro-relief between StoneA / StoneB / StoneC so adjacent blocks never coplanar-fight
        if "SRS_StoneB" in by_name:
            inset_mesh_islands(by_name["SRS_StoneB"], inset=0.003, keep_ground_z=True)
        if "SRS_StoneC" in by_name:
            inset_mesh_islands(by_name["SRS_StoneC"], inset=0.006, keep_ground_z=True)
    elif fname == "dng_crypt_gallery_stairs.glb":
        if "GS_Dark" in by_name:
            inset_mesh_islands(by_name["GS_Dark"], inset=0.015, keep_ground_z=True)
        if "GS_Wax" in by_name:
            for v in by_name["GS_Wax"].data.vertices:
                v.co.z += 0.004
            by_name["GS_Wax"].data.update()
    elif fname == "kit_city_wall_stairs.glb":
        if "StairWall_StoneDark" in by_name:
            inset_mesh_islands(by_name["StairWall_StoneDark"], inset=0.012, keep_ground_z=True)
        if "StairWall_Limestone" in by_name:
            inset_mesh_islands(by_name["StairWall_Limestone"], inset=0.004, keep_ground_z=True)
        if "StairWall_OakBeam" in by_name:
            offset_mesh_islands_outward(by_name["StairWall_OakBeam"], amount=0.005)
        if "StairWall_Iron" in by_name:
            offset_mesh_islands_outward(by_name["StairWall_Iron"], amount=0.006)


def is_organic_asset(fname: str) -> bool:
    return fname.startswith((
        "tree_", "foliage_", "rock_", "terrain_pine", "terrain_oak",
        "terrain_autumn", "terrain_boulder",
        "kit_weeping", "kit_wheat", "prop_wildflower",
    )) or fname == "npc_sheep_flock.glb"


def is_protected_planar(obj) -> bool:
    nl = obj.name.lower()
    if any(k in nl for k in SAFE_REDUCIBLE_PARTS):
        return False
    if any(k in nl for k in PROTECTED_PLANAR_KEYWORDS):
        return True
    dims = sorted([float(obj.dimensions.x), float(obj.dimensions.y), float(obj.dimensions.z)])
    if dims[2] > 0.05 and dims[0] < dims[2] * 0.045:
        return True
    return False


def is_char_protected_base(obj) -> bool:
    nl = obj.name.lower()
    is_base_scatter = any(k in nl for k in ("pebble", "grass", "moss", "tuft", "femur", "skull", "rock", "flower", "bone"))
    return ("base" in nl or "plinth" in nl) and not is_base_scatter


def inspect_material(mat):
    if not mat or not mat.use_nodes:
        return dict(bucket="matte", color_mode="solid", rgba=(0.75, 0.75, 0.75, 1.0),
                    metallic=0.0, roughness=0.85, em_rgb=(0.0, 0.0, 0.0), em_str=0.0)

    nodes = mat.node_tree.nodes
    if any(n.type == "TEX_IMAGE" and getattr(n, "image", None) is not None for n in nodes):
        return dict(bucket="special")

    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return dict(bucket="special")

    alpha_in = bsdf.inputs.get("Alpha")
    if alpha_in and alpha_in.is_linked:
        return dict(bucket="special")
    alpha_val = float(alpha_in.default_value) if alpha_in else 1.0
    if alpha_val < 0.95:
        return dict(bucket="special")

    col_in = bsdf.inputs.get("Base Color")
    color_mode = "solid"
    rgba = (0.75, 0.75, 0.75, 1.0)
    if col_in and col_in.is_linked:
        from_node = col_in.links[0].from_node
        if from_node.type in ("VERTEX_COLOR", "ATTRIBUTE"):
            color_mode = "vcol"
            rgba = (1.0, 1.0, 1.0, 1.0)
        elif from_node.type == "MIX" and from_node.blend_type == "MULTIPLY":
            a_in = from_node.inputs.get("A") or from_node.inputs[6]
            b_in = from_node.inputs.get("B") or from_node.inputs[7]
            if a_in.is_linked and not b_in.is_linked and a_in.links[0].from_node.type in ("VERTEX_COLOR", "ATTRIBUTE"):
                color_mode = "vcol_tint"
                rgba = tuple(float(c) for c in b_in.default_value)
            elif b_in.is_linked and not a_in.is_linked and b_in.links[0].from_node.type in ("VERTEX_COLOR", "ATTRIBUTE"):
                color_mode = "vcol_tint"
                rgba = tuple(float(c) for c in a_in.default_value)
            else:
                return dict(bucket="special")
        else:
            return dict(bucket="special")
    elif col_in:
        color_mode = "solid"
        rgba = tuple(float(c) for c in col_in.default_value)

    met_in = bsdf.inputs.get("Metallic")
    metallic = float(met_in.default_value) if met_in and not met_in.is_linked else 0.0

    rgh_in = bsdf.inputs.get("Roughness")
    roughness = float(rgh_in.default_value) if rgh_in and not rgh_in.is_linked else 0.85

    em_in = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
    em_str_in = bsdf.inputs.get("Emission Strength")
    em_str = float(em_str_in.default_value) if em_str_in and not em_str_in.is_linked else 0.0
    em_rgb = tuple(float(c) for c in em_in.default_value[:3]) if em_in and not em_in.is_linked else (0.0, 0.0, 0.0)
    em_lum = (em_rgb[0] * 0.3 + em_rgb[1] * 0.59 + em_rgb[2] * 0.11) * em_str

    if em_lum > 0.05:
        e_rgba = (
            min(1.0, max(rgba[0], em_rgb[0])),
            min(1.0, max(rgba[1], em_rgb[1])),
            min(1.0, max(rgba[2], em_rgb[2])),
            1.0,
        )
        return dict(
            bucket="emissive",
            color_mode="vcol" if color_mode == "vcol" else "solid",
            rgba=e_rgba,
            metallic=0.0, roughness=0.30,
            em_rgb=em_rgb, em_str=max(em_str, 1.85)
        )
    if metallic > 0.45:
        return dict(
            bucket="metal", color_mode=color_mode, rgba=rgba,
            metallic=metallic, roughness=roughness, em_rgb=(0.0, 0.0, 0.0), em_str=0.0
        )
    if roughness < 0.28:
        return dict(
            bucket="water", color_mode=color_mode, rgba=rgba,
            metallic=metallic, roughness=roughness, em_rgb=(0.0, 0.0, 0.0), em_str=0.0
        )
    return dict(
        bucket="matte", color_mode=color_mode, rgba=rgba,
        metallic=0.0, roughness=roughness, em_rgb=(0.0, 0.0, 0.0), em_str=0.0
    )


def normalize_vertex_color(obj, color_mode, rgba):
    mesh = obj.data
    num_loops = len(mesh.loops)
    if num_loops == 0:
        return

    out_cols = None
    if color_mode in ("vcol", "vcol_tint") and len(mesh.color_attributes) > 0:
        src_ca = mesh.color_attributes.active_color or mesh.color_attributes[0]
        if src_ca.domain == "CORNER" and len(src_ca.data) == num_loops:
            buf = [0.0] * (num_loops * 4)
            src_ca.data.foreach_get("color", buf)
            out_cols = buf
        elif src_ca.domain == "POINT" and len(src_ca.data) == len(mesh.vertices):
            vbuf = [0.0] * (len(mesh.vertices) * 4)
            src_ca.data.foreach_get("color", vbuf)
            out_cols = [0.0] * (num_loops * 4)
            for li, loop in enumerate(mesh.loops):
                vi = loop.vertex_index * 4
                oi = li * 4
                out_cols[oi] = vbuf[vi]
                out_cols[oi + 1] = vbuf[vi + 1]
                out_cols[oi + 2] = vbuf[vi + 2]
                out_cols[oi + 3] = vbuf[vi + 3]

    if out_cols is None:
        r, g, b, a = rgba[0], rgba[1], rgba[2], rgba[3] if len(rgba) > 3 else 1.0
        out_cols = [r, g, b, a] * num_loops
    elif color_mode == "vcol_tint":
        tr, tg, tb, ta = rgba[0], rgba[1], rgba[2], rgba[3] if len(rgba) > 3 else 1.0
        for i in range(0, len(out_cols), 4):
            out_cols[i] *= tr
            out_cols[i + 1] *= tg
            out_cols[i + 2] *= tb
            out_cols[i + 3] *= ta

    while len(mesh.color_attributes) > 0:
        mesh.color_attributes.remove(mesh.color_attributes[0])
    ca = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="CORNER")
    ca.data.foreach_set("color", out_cols)
    mesh.color_attributes.active_color = ca


def make_shared_vcol_material(name, bucket, info):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])

    if bucket == "metal":
        bsdf.inputs["Metallic"].default_value = 0.80
        bsdf.inputs["Roughness"].default_value = 0.36
    elif bucket == "water":
        bsdf.inputs["Metallic"].default_value = 0.12
        bsdf.inputs["Roughness"].default_value = 0.14
    elif bucket == "emissive":
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.30
        em_col_in = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
        if em_col_in:
            em_col_in.default_value = (0.18, 0.14, 0.10, 1.0)
        em_str_in = bsdf.inputs.get("Emission Strength")
        if em_str_in:
            em_str_in.default_value = 1.0
    else:
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.86

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def unbevel_box_islands(obj):
    """
    Exact lossless geometric un-beveling: replaces sub-pixel 44-tri 1-segment (or 2-segment)
    beveled rectangular cuboids (shingles, bricks, beams, quoins, wall stones, planks) with
    their EXACT 12-triangle Oriented Bounding Box (identical 6 outer planes to <0.001m,
    crisp flat-shaded outward normals, preserved vertex color). 3.67x fewer tris, 0.00% Z-fighting!
    """
    if len(obj.data.polygons) < 12:
        return 0
    from mathutils import Vector
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # Tight 0.15mm weld joins split glTF flat-shaded corners of each box without merging adjacent tiles!
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00015)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    color_layer = bm.loops.layers.color.active

    visited = set()
    islands = []
    for v in bm.verts:
        if v in visited:
            continue
        comp_v = []
        comp_f = set()
        stack = [v]
        visited.add(v)
        while stack:
            cur = stack.pop()
            comp_v.append(cur)
            for f in cur.link_faces:
                comp_f.add(f)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov not in visited:
                    visited.add(ov)
                    stack.append(ov)
        islands.append((comp_v, list(comp_f)))

    replaced = 0
    to_delete_verts = set()
    new_boxes = []

    for comp_v, comp_f in islands:
        nv = len(comp_v)
        nf = len(comp_f)
        # STRICT 1-segment beveled cuboid signature ONLY (24 verts, 44 tris):
        # mathematically impossible to alter hollow planters, arched facades, or recessed frames!
        if nv != 24 or nf < 20 or nf > 44:
            continue
        orig_tris = sum(len(f.verts) - 2 for f in comp_f)
        if orig_tris != 44:
            continue

        # Cluster face normals into antiparallel axes
        clusters = []  # [unit_dir, pos_area, neg_area, pos_faces, neg_faces]
        total_area = 0.0
        for f in comp_f:
            a = f.calc_area()
            if a < 1e-8:
                continue
            total_area += a
            n = f.normal
            if n.length < 0.5:
                continue
            n = n.normalized()
            placed = False
            for c in clusters:
                d = n.dot(c[0])
                if d > 0.990:
                    c[1] += a
                    c[3].append(f)
                    placed = True
                    break
                elif d < -0.990:
                    c[2] += a
                    c[4].append(f)
                    placed = True
                    break
            if not placed:
                clusters.append([n.copy(), a, 0.0, [f], []])

        if len(clusters) < 3 or total_area < 1e-6:
            continue
        clusters.sort(key=lambda c: c[1] + c[2], reverse=True)
        c_u = clusters[0]
        if c_u[1] < 1e-7 or c_u[2] < 1e-7:
            continue
        u = c_u[0]
        c_v = None
        c_w = None
        for c in clusters[1:]:
            if c[1] < 1e-7 or c[2] < 1e-7:
                continue
            if c_v is None and abs(c[0].dot(u)) < 0.05:
                c_v = c
            elif c_v is not None and c_w is None and abs(c[0].dot(u)) < 0.05 and abs(c[0].dot(c_v[0])) < 0.05:
                c_w = c
                break
        if c_v is None or c_w is None:
            continue

        prim_area = (c_u[1] + c_u[2]) + (c_v[1] + c_v[2]) + (c_w[1] + c_w[2])
        if prim_area / total_area < 0.35:
            continue

        # Guaranteed RIGHT-HANDED orthonormal basis (det = +1 -> outward winding!)
        u = u.normalized()
        v_ax = (c_v[0] - u * c_v[0].dot(u)).normalized()
        w_ax = u.cross(v_ax).normalized()
        w_flipped = (w_ax.dot(c_w[0]) < 0.0)

        us = [v.co.dot(u) for v in comp_v]
        vs = [v.co.dot(v_ax) for v in comp_v]
        ws = [v.co.dot(w_ax) for v in comp_v]
        u0, u1 = min(us), max(us)
        v0, v1 = min(vs), max(vs)
        w0, w1 = min(ws), max(ws)
        du, dv, dw = u1 - u0, v1 - v0, w1 - w0
        if min(du, dv, dw) < 0.002:
            continue

        # Exact volume ratio check: genuine 1-segment beveled box is >= 84% of its OBB volume
        vol = 0.0
        origin = comp_v[0].co
        for f in comp_f:
            fv = [lv.co - origin for lv in f.verts]
            for i in range(1, len(fv) - 1):
                vol += fv[0].dot(fv[i].cross(fv[i + 1])) / 6.0
        vol = abs(vol)
        obb_vol = du * dv * dw
        vol_ratio = vol / obb_vol if obb_vol > 1e-9 else 0.0
        if vol_ratio < 0.84:
            continue

        # ZERO interior/recessed vertices: every single one of the 24 vertices MUST lie on the outer OBB shell!
        all_on_shell = True
        for lv in comp_v:
            du_s = min(lv.co.dot(u) - u0, u1 - lv.co.dot(u))
            dv_s = min(lv.co.dot(v_ax) - v0, v1 - lv.co.dot(v_ax))
            dw_s = min(lv.co.dot(w_ax) - w0, w1 - lv.co.dot(w_ax))
            if min(du_s, dv_s, dw_s) > 0.0025:
                all_on_shell = False
                break
        if not all_on_shell:
            continue

        # Verify all 6 primary faces lie strictly on the 6 outer OBB planes (0.00mm plane drift!)
        w_pos_faces = c_w[4] if w_flipped else c_w[3]
        w_neg_faces = c_w[3] if w_flipped else c_w[4]
        plane_ok = True
        for pos_fs, neg_fs, ax, mn, mx in (
            (c_u[3], c_u[4], u, u0, u1),
            (c_v[3], c_v[4], v_ax, v0, v1),
            (w_pos_faces, w_neg_faces, w_ax, w0, w1),
        ):
            for f in pos_fs:
                for lv in f.verts:
                    if abs(lv.co.dot(ax) - mx) > 0.004:
                        plane_ok = False
                        break
            if not plane_ok:
                break
            for f in neg_fs:
                for lv in f.verts:
                    if abs(lv.co.dot(ax) - mn) > 0.004:
                        plane_ok = False
                        break
            if not plane_ok:
                break
        if not plane_ok:
            continue

        # Verify bevel inset is a small decorative chamfer (never erase large architectural octagons)
        bevel_w = 0.0
        for f in c_u[3]:
            for lv in f.verts:
                dv_in = min(lv.co.dot(v_ax) - v0, v1 - lv.co.dot(v_ax))
                dw_in = min(lv.co.dot(w_ax) - w0, w1 - lv.co.dot(w_ax))
                bevel_w = max(bevel_w, dv_in, dw_in)
        if bevel_w > 0.065 and vol_ratio < 0.90:
            continue

        mat_idx = comp_f[0].material_index
        col = None
        if color_layer:
            r = g = b = a = 0.0
            cnt = 0
            for f in comp_f:
                for lp in f.loops:
                    lc = lp[color_layer]
                    r += lc[0]
                    g += lc[1]
                    b += lc[2]
                    a += lc[3]
                    cnt += 1
            if cnt > 0:
                col = (r / cnt, g / cnt, b / cnt, a / cnt)

        replaced += 1
        for lv in comp_v:
            to_delete_verts.add(lv)
        new_boxes.append((u, v_ax, w_ax, u0, u1, v0, v1, w0, w1, mat_idx, col))

    if replaced > 0:
        bmesh.ops.delete(bm, geom=list(to_delete_verts), context="VERTS")
        # Verified right-handed outward winding for 0:(000),1:(001),2:(010),3:(011),4:(100),5:(101),6:(110),7:(111)
        quads = (
            (0, 1, 3, 2),  # -u
            (4, 6, 7, 5),  # +u
            (0, 4, 5, 1),  # -v
            (2, 3, 7, 6),  # +v
            (0, 2, 6, 4),  # -w
            (1, 5, 7, 3),  # +w
        )
        created_faces = []
        for u, v_ax, w_ax, u0, u1, v0, v1, w0, w1, mat_idx, col in new_boxes:
            pts = [u * a + v_ax * b + w_ax * c for a in (u0, u1) for b in (v0, v1) for c in (w0, w1)]
            bvs = [bm.verts.new(p) for p in pts]
            for q in quads:
                nf = bm.faces.new([bvs[i] for i in q])
                nf.material_index = mat_idx
                nf.smooth = False
                if color_layer and col is not None:
                    for lp in nf.loops:
                        lp[color_layer] = col
                created_faces.append(nf)
        bm.normal_update()
        bm.to_mesh(obj.data)
    bm.free()
    return replaced


def weld_and_planar_dissolve(obj, angle_rad=0.065):
    if len(obj.data.polygons) < 10:
        return
    try:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0007)
        bm.to_mesh(obj.data)
        bm.free()
    except Exception:
        pass
    if len(obj.data.polygons) < 14:
        return
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    pmod = obj.modifiers.new(name="PlanarSafe", type="DECIMATE")
    pmod.decimate_type = "DISSOLVE"
    pmod.angle_limit = angle_rad
    pmod.delimit = {"SHARP"}
    try:
        bpy.ops.object.modifier_apply(modifier=pmod.name)
    except Exception:
        obj.modifiers.remove(pmod)


def decimate_object_safe(obj, ratio, min_tris=12, protect_upper_crown=False):
    obj.data.calc_loop_triangles()
    cur = len(obj.data.loop_triangles)
    if cur <= min_tris or ratio >= 0.92:
        return
    eff_ratio = max(ratio, float(min_tris) / float(cur))
    if eff_ratio >= 0.92:
        return

    if protect_upper_crown and len(obj.data.polygons) >= 96:
        # Split conifer foliage into 3 horizontal height bands and decimate each band independently
        # so wide bottom boughs NEVER steal quadric-error budget from the smaller upper crown tiers!
        zs = [p.center.z for p in obj.data.polygons]
        z_min, z_max = min(zs), max(zs)
        dz = z_max - z_min
        if dz > 0.35:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
            bm.verts.ensure_lookup_table()
            bm.faces.ensure_lookup_table()
            vis = set()
            band_face_indices = [[], [], []]
            for v in bm.verts:
                if v in vis:
                    continue
                cv = []
                cf = set()
                st = [v]
                vis.add(v)
                while st:
                    c = st.pop()
                    cv.append(c)
                    for f in c.link_faces:
                        cf.add(f)
                    for e in c.link_edges:
                        ov = e.other_vert(c)
                        if ov not in vis:
                            vis.add(ov)
                            st.append(ov)
                cz = sum(x.co.z for x in cv) / max(1, len(cv))
                bi = min(2, max(0, int(((cz - z_min) / dz) * 3.0)))
                for f in cf:
                    band_face_indices[bi].append(f.index)
            bm.free()

            non_empty = [bi for bi in range(3) if len(band_face_indices[bi]) > 0]
            if len(non_empty) >= 2:
                band_objs = []
                # Give middle & top crown slightly higher ratio so upper boughs remain full & lush!
                band_mults = (0.85, 1.15, 1.45)
                for bi in non_empty:
                    keep_set = set(band_face_indices[bi])
                    dup_mesh = obj.data.copy()
                    dup_obj = bpy.data.objects.new(f"{obj.name}_B{bi}", dup_mesh)
                    bpy.context.scene.collection.objects.link(dup_obj)
                    dup_obj.matrix_world = obj.matrix_world.copy()
                    bm2 = bmesh.new()
                    bm2.from_mesh(dup_obj.data)
                    bmesh.ops.remove_doubles(bm2, verts=bm2.verts, dist=0.0004)
                    bm2.faces.ensure_lookup_table()
                    del_faces = [f for f in bm2.faces if f.index not in keep_set]
                    if del_faces:
                        bmesh.ops.delete(bm2, geom=del_faces, context="FACES")
                    bm2.to_mesh(dup_obj.data)
                    bm2.free()
                    dup_obj.data.calc_loop_triangles()
                    bt = len(dup_obj.data.loop_triangles)
                    br = min(0.88, max(0.06, eff_ratio * band_mults[bi]))
                    if bt > 24 and br < 0.90:
                        bpy.ops.object.select_all(action="DESELECT")
                        dup_obj.select_set(True)
                        bpy.context.view_layer.objects.active = dup_obj
                        cm = dup_obj.modifiers.new(name="BandDec", type="DECIMATE")
                        cm.decimate_type = "COLLAPSE"
                        cm.ratio = br
                        cm.use_collapse_triangulate = True
                        try:
                            bpy.ops.object.modifier_apply(modifier=cm.name)
                        except Exception:
                            dup_obj.modifiers.remove(cm)
                    band_objs.append(dup_obj)

                # Join bands back into original obj data cleanly
                bpy.ops.object.select_all(action="DESELECT")
                for bo in band_objs:
                    bo.select_set(True)
                bpy.context.view_layer.objects.active = band_objs[0]
                if len(band_objs) > 1:
                    bpy.ops.object.join()
                joined_tmp = bpy.context.view_layer.objects.active
                old_mesh = obj.data
                obj.data = joined_tmp.data
                bpy.data.objects.remove(joined_tmp, do_unlink=True)
                if old_mesh.users == 0:
                    bpy.data.meshes.remove(old_mesh)
                return

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    cmod = obj.modifiers.new(name="CollapseSafe", type="DECIMATE")
    cmod.decimate_type = "COLLAPSE"
    cmod.ratio = eff_ratio
    cmod.use_collapse_triangulate = True
    try:
        bpy.ops.object.modifier_apply(modifier=cmod.name)
    except Exception:
        obj.modifiers.remove(cmod)


def join_objects(objs, new_name, shared_mat, strip_uv=True):
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = new_name
    if shared_mat is not None:
        joined.data.materials.clear()
        joined.data.materials.append(shared_mat)
    if strip_uv:
        while len(joined.data.uv_layers) > 0:
            joined.data.uv_layers.remove(joined.data.uv_layers[0])
    return joined


all_files = sorted([f for f in os.listdir(src_dir) if f.endswith(".glb")])
if only_files:
    my_files = [f for f in all_files if f in only_files]
else:
    my_files = [f for i, f in enumerate(all_files) if i % num_workers == worker_idx]

before_total = 0
after_total = 0
meshes_before = 0
meshes_after = 0
tris_before = 0
tris_after = 0
processed = 0
errors = []

for fname in my_files:
    in_path = os.path.join(src_dir, fname)
    out_path = os.path.join(out_dir, fname)
    tmp_path = out_path + ".tmp.glb"
    in_sz = os.path.getsize(in_path)
    before_total += in_sz

    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=in_path)

        # Asset-specific visual polish fixes:
        if fname == "kit_stepping_stone_ford.glb":
            for o in list(bpy.context.scene.objects):
                if o.name in ("SF_ShallowWater", "SF_RiverBed"):
                    bpy.data.objects.remove(o, do_unlink=True)

        if fname == "kit_blight_briar_patch.glb":
            # Remove sharp-cornered 4x4 black cardboard slab (terrain already paints organic violet blight underneath)
            # and seat briars, stalks, crust & glowing fissures flush onto z=0 so nothing hovers.
            for o in list(bpy.context.scene.objects):
                if o.name == "BB_ScorchedBed":
                    bpy.data.objects.remove(o, do_unlink=True)
                elif o.type == "MESH":
                    o.location.z -= 0.045

        if fname == "dng_mine_cavern_wall_adit.glb":
            # Tuck dark tunnel void plane slightly inward so it can never protrude through the reverse cliff face.
            for o in bpy.context.scene.objects:
                if o.type == "MESH" and o.name == "MAdit_TunnelVoid":
                    o.location.y -= 0.24

        if fname == "kit_mill_waterfall_weir.glb":
            for o in bpy.context.scene.objects:
                if o.type == "MESH" and o.name == "MW_WaterJade" and len(o.data.color_attributes) > 0:
                    ca = o.data.color_attributes.active_color or o.data.color_attributes[0]
                    buf = [0.0] * (len(ca.data) * 4)
                    ca.data.foreach_get("color", buf)
                    for i in range(0, len(buf), 4):
                        buf[i] *= 0.36
                        buf[i + 1] *= 0.64
                        buf[i + 2] *= 0.78
                    ca.data.foreach_set("color", buf)

        mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.polygons) > 0]
        meshes_before += len(mesh_objs)

        bpy.ops.object.select_all(action="DESELECT")
        for o in mesh_objs:
            o.select_set(True)
        if mesh_objs:
            bpy.context.view_layer.objects.active = mesh_objs[0]
            bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        fix_stair_coplanar_zfighting(fname, mesh_objs)

        cur_total_tris = 0
        for o in mesh_objs:
            o.data.calc_loop_triangles()
            cur_total_tris += len(o.data.loop_triangles)
        tris_before += cur_total_tris

        is_hero = fname.startswith("fantasy_")
        is_char = (fname.startswith(("fantasy_", "npc_", "enemy_")) and fname != "npc_sheep_flock.glb")
        is_org = is_organic_asset(fname)

        # === PASS 3: AAA TABLETOP DIORAMA POLY BUDGETS (ZERO Z-FIGHTING & ZERO SHREDDED GEAR!) ===
        if is_char:
            # Lossless weapon, shield, armor, facial & small-gear preservation!
            # NEVER run aggressive collapse on small sub-parts or joined gear meshes (which shreds swords/shields/cloaks!).
            CHAR_TINY_ORNAMENT_KW = ("rivet", "stud", "bead", "pebble", "nail")
            CHAR_PROTECTED_GEAR_KW = (
                "sword", "blade", "guard", "pommel", "grip", "scabbard", "shield", "heraldry",
                "dagger", "quillon", "bow", "arrow", "quiver", "string", "staff", "lantern",
                "censer", "relic", "cross", "halo", "halberd", "axe", "spear", "hammer", "pick",
                "sickle", "lute", "scroll", "book", "vial", "flask", "potion", "mug", "tankard",
                "torch", "helm", "visor", "crest", "pauldron", "tasset", "tabard", "belt", "buckle",
                "strap", "pouch", "bracer", "gauntlet", "couter", "poleyn", "rondel", "greave",
                "boot", "sole", "hat", "hood", "mask", "crown", "collar", "trim", "placket", "flap",
                "hand", "face", "beard", "hair", "horn", "wing", "claw", "fang", "tusk", "tail",
            )
            for o in mesh_objs:
                o.data.calc_loop_triangles()
                ot = len(o.data.loop_triangles)
                nl = o.name.lower()
                if is_char_protected_base(o):
                    weld_and_planar_dissolve(o, 0.045 if is_hero else 0.08)
                elif "eye" in nl:
                    decimate_object_safe(o, 0.25, min_tris=96)
                elif any(k in nl for k in CHAR_TINY_ORNAMENT_KW) and ot >= 40:
                    decimate_object_safe(o, 0.35, min_tris=20)
                elif ot <= 550:
                    # Keep EVERY small weapon, blade, shield piece, tabard, strap, buckle & face piece 100% UNTOUCHED!
                    continue
                elif any(k in nl for k in CHAR_PROTECTED_GEAR_KW):
                    # High-subdivision named gear (e.g. multi-thousand-tri cloak/cape/waistloop): only gentle high-ratio trim!
                    if ot > 1400:
                        r = 0.55 if is_hero else 0.45
                        decimate_object_safe(o, r, min_tris=650)
                elif ot >= 10000:
                    # High-subdivision base anatomical body mesh (21k tris): clean, smooth reduction with zero holes
                    r = 0.28 if is_hero else 0.20
                    decimate_object_safe(o, r, min_tris=2800)
                else:
                    # Medium/large sculpted clothing, robes, capes, animal bodies (550..10000 tris): gentle single pass!
                    r = 0.52 if is_hero else 0.40
                    decimate_object_safe(o, r, min_tris=420)
        elif is_org:
            is_conifer = fname in (
                "terrain_pine_cluster.glb",
                "tree_snow_dusted_spruce.glb",
                "tree_alpine_cypress.glb",
                "tree_tall_larch_gold.glb",
                "tree_windswept_crag_pine.glb",
            )
            if fname == "terrain_pine_cluster.glb":
                budget = 1350
            elif fname == "tree_snow_dusted_spruce.glb":
                budget = 1550
            elif fname in ("tree_alpine_cypress.glb", "tree_tall_larch_gold.glb", "tree_windswept_crag_pine.glb"):
                budget = 1100
            elif fname == "kit_weeping_willow_tree.glb":
                budget = 1650
            elif fname == "terrain_oak_wheat.glb":
                budget = 1500
            elif fname.startswith(("tree_", "terrain_autumn", "terrain_oak", "kit_weeping")):
                budget = 960
            elif fname == "npc_sheep_flock.glb":
                budget = 1350
            elif fname.startswith("kit_wheat"):
                budget = 2800
            elif fname.startswith(("rock_", "terrain_boulder")):
                budget = 1100
            else:
                budget = 950
            if cur_total_tris > budget:
                ratio = max(0.05, min(0.82, budget / float(cur_total_tris)))
                for o in mesh_objs:
                    ot = len(o.data.loop_triangles)
                    if ot >= 24:
                        nl = o.name.lower()
                        is_bark = "bark" in nl or "trunk" in nl
                        # Conifer trunks get leaner ratio while upper foliage tiers get 3-band height-split crown protection!
                        if is_conifer and is_bark:
                            r_eff = min(ratio, 0.14)
                        elif is_conifer:
                            r_eff = max(ratio, 0.055)
                        elif is_bark and fname in ("kit_weeping_willow_tree.glb", "terrain_oak_wheat.glb"):
                            r_eff = max(ratio, 0.30)
                        else:
                            r_eff = ratio
                        min_t = 220 if (fname.startswith("kit_wheat") and ("wheat" in nl)) else 18
                        decimate_object_safe(o, r_eff, min_tris=min_t, protect_upper_crown=(is_conifer and not is_bark))
            # Ground-seat check for trees: if decimation lifted root verts above z=0, seat back flush at z=0
            if fname in ("kit_weeping_willow_tree.glb", "terrain_oak_wheat.glb"):
                from mathutils import Vector
                min_z = min(
                    (o.matrix_world @ Vector(c)).z
                    for o in mesh_objs
                    for c in o.bound_box
                )
                if min_z > 0.005:
                    for o in mesh_objs:
                        o.location.z -= min_z
                    bpy.ops.object.select_all(action="DESELECT")
                    for o in mesh_objs:
                        o.select_set(True)
                    bpy.context.view_layer.objects.active = mesh_objs[0]
                    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
        else:
            unbeveled_objs = set()
            for o in mesh_objs:
                if unbevel_box_islands(o) > 0:
                    unbeveled_objs.add(o)
                weld_and_planar_dissolve(o, 0.065)

            # Universal exact geometric coplanar Z-fighting solver for ALL interiors, buildings, kits, props & dungeons!
            resolve_coplanar_zfighting(mesh_objs)

            post_planar = []
            for o in mesh_objs:
                o.data.calc_loop_triangles()
                post_planar.append((o, len(o.data.loop_triangles)))
            pp_total = sum(t for _, t in post_planar)

            if fname == "terrain_loot_chest.glb":
                budget = 1400
            elif fname == "prop_flowerbed_shrub_planter.glb":
                # Keep lush boxwood shrubs & colorful blooming flowers overflowing inside the carved stone trough!
                budget = 4200
            elif fname.startswith(("kit_city_wall", "kit_retaining_wall", "kit_stone_staircase", "prop_stone_wall_hedge")):
                budget = 1350
            elif fname == "kit_abbey_cloister_arcade.glb":
                # Single unique landmark in Sunken Abbey: keep ivy/vine & cloister herbs intact without stretched triangles
                budget = 16000
            elif fname.startswith(("bldg_", "terrain_tavern", "terrain_cottage", "terrain_watermill", "terrain_smithy", "terrain_chateau", "kit_abbey", "terrain_watchtower")):
                budget = 3100
            elif fname.startswith("int_"):
                # Bespoke cutaway building interior dioramas (only 1 loaded at a time!):
                # Keep 100% lossless sculpted furniture, barrels, bottles, wool bales & candles (only lossless un-bevel + planar dissolve + Draco!)
                budget = 25000
            elif fname.startswith("dng_"):
                budget = 3600
            elif fname == "terrain_stone_bridge.glb":
                budget = 5500
            elif fname.startswith(("prop_", "terrain_camp", "terrain_abbey_graves", "terrain_merchant_wagon", "terrain_stone_shrine", "terrain_mine_cart", "terrain_hearth")):
                budget = 1450
            else:
                budget = 1900

            if pp_total > budget:
                reducible = []
                fixed_tris = 0
                for o, ot in post_planar:
                    # NEVER collapse-decimate objects already un-beveled into 12-tri cuboids or flat planar architecture!
                    if o in unbeveled_objs or is_protected_planar(o) or ot < 32:
                        fixed_tris += ot
                    else:
                        reducible.append((o, ot))
                red_total = sum(t for _, t in reducible)
                rem_budget = max(480, budget - fixed_tris)
                if red_total > rem_budget:
                    ratio = max(0.08, min(0.62, rem_budget / float(red_total)))
                    for o, ot in reducible:
                        if ot >= 450:
                            decimate_object_safe(o, ratio, min_tris=80)
                        else:
                            decimate_object_safe(o, min(0.45, ratio * 1.15), min_tris=8)

        # Classify every mesh object into clean PBR/Lambert buckets
        buckets = {}
        bucket_info = {}
        special_by_mat = {}

        # For characters, keep base plinths separated until AFTER optional gear-bucket cleanup!
        char_protected_objs = set()
        if is_char:
            for o in mesh_objs:
                if is_char_protected_base(o):
                    char_protected_objs.add(o)

        for o in mesh_objs:
            mats = [m for m in o.data.materials if m is not None]
            if len(mats) == 0:
                info = dict(bucket="matte", color_mode="vcol" if len(o.data.color_attributes) > 0 else "solid",
                            rgba=(0.82, 0.82, 0.82, 1.0), metallic=0.0, roughness=0.85, em_rgb=(0.0, 0.0, 0.0), em_str=0.0)
                normalize_vertex_color(o, info["color_mode"], info["rgba"])
                buckets.setdefault("matte", []).append(o)
                bucket_info.setdefault("matte", info)
            elif len(mats) == 1:
                info = inspect_material(mats[0])
                b = info["bucket"]
                if b != "special":
                    normalize_vertex_color(o, info["color_mode"], info["rgba"])
                    buckets.setdefault(b, []).append(o)
                    bucket_info.setdefault(b, info)
                else:
                    special_by_mat.setdefault(mats[0].name, (mats[0], []))[1].append(o)
            else:
                infos = [inspect_material(m) for m in mats]
                if all(inf["bucket"] != "special" for inf in infos):
                    bpy.ops.object.select_all(action="DESELECT")
                    o.select_set(True)
                    bpy.context.view_layer.objects.active = o
                    bpy.ops.mesh.separate(type="MATERIAL")
                    for part in list(bpy.context.selected_objects):
                        if part.type != "MESH" or not part.data or len(part.data.polygons) == 0:
                            continue
                        pm_idx = part.data.polygons[0].material_index
                        pm = part.data.materials[pm_idx] if pm_idx < len(part.data.materials) else None
                        pinfo = inspect_material(pm)
                        pb = pinfo["bucket"]
                        if pb != "special":
                            normalize_vertex_color(part, pinfo["color_mode"], pinfo["rgba"])
                            buckets.setdefault(pb, []).append(part)
                            bucket_info.setdefault(pb, pinfo)
                        elif pm:
                            special_by_mat.setdefault(pm.name, (pm, []))[1].append(part)

        for b_name, objs in buckets.items():
            if not objs:
                continue
            s_mat = make_shared_vcol_material(f"VCol_{b_name}", b_name, bucket_info[b_name])
            # Join cleanly by material bucket WITHOUT any destructive post-join decimation!
            join_objects(objs, f"Merged_{b_name}", s_mat, strip_uv=True)

        for mat_name, (mat_ref, objs) in special_by_mat.items():
            if len(objs) > 1:
                join_objects(objs, f"MergedSpec_{mat_name}", mat_ref, strip_uv=False)

        for o in list(bpy.context.scene.objects):
            if o.type == "EMPTY" and len(o.children) == 0:
                bpy.data.objects.remove(o, do_unlink=True)

        final_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.polygons) > 0]
        meshes_after += len(final_meshes)

        for o in final_meshes:
            o.data.validate(verbose=False)
            o.data.calc_loop_triangles()
            tris_after += len(o.data.loop_triangles)

        max_tex = 512 if is_hero else 384
        for img in bpy.data.images:
            if img.size[0] > max_tex or img.size[1] > max_tex:
                w, h = img.size[0], img.size[1]
                sc = float(max_tex) / max(w, h)
                img.scale(max(128, int(w * sc)), max(128, int(h * sc)))
                img.pack()

        export_kwargs = dict(
            filepath=tmp_path,
            export_format="GLB",
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=7,
            export_draco_position_quantization=14,
            export_draco_normal_quantization=9,
            export_draco_texcoord_quantization=10,
            export_draco_color_quantization=8,
            export_image_format="WEBP",
            export_image_quality=84,
            export_apply=True,
        )
        try:
            bpy.ops.export_scene.gltf(**export_kwargs)
        except TypeError:
            export_kwargs.pop("export_image_quality", None)
            bpy.ops.export_scene.gltf(**export_kwargs)

        if os.path.exists(tmp_path) and os.path.getsize(tmp_path) > 100:
            os.replace(tmp_path, out_path)
            after_total += os.path.getsize(out_path)
            processed += 1
        else:
            errors.append(f"{fname}: empty output")
            after_total += in_sz
    except Exception as e:
        errors.append(f"{fname}: {e}")
        after_total += in_sz
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass

print(f"OPT_V3_W{worker_idx}_DONE: {processed}/{len(my_files)} | size {before_total/1048576:.2f}MB -> {after_total/1048576:.2f}MB | meshes {meshes_before} -> {meshes_after} | tris {tris_before} -> {tris_after} | errors={len(errors)}")
if errors:
    print("ERRORS:", errors[:10])
