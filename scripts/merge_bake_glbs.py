import bpy
import os
import sys

# Usage: blender -b --python merge_bake_glbs.py -- <src_models_dir> <out_models_dir> [worker_idx] [num_workers]
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
src_dir = argv[0] if len(argv) > 0 else r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models"
out_dir = argv[1] if len(argv) > 1 else r"D:\Montaillou\models"
worker_idx = int(argv[2]) if len(argv) > 2 else 0
num_workers = int(argv[3]) if len(argv) > 3 else 1
only_files = argv[4].split(",") if len(argv) > 4 and argv[4] else None

os.makedirs(out_dir, exist_ok=True)


def target_tri_budget(fname: str) -> int:
    if fname.startswith("fantasy_"):
        return 5200
    if fname.startswith(("enemy_coven_warlock", "enemy_wicker_fiend")):
        return 5400
    if fname == "npc_sheep_flock.glb":
        return 2200
    if fname.startswith(("enemy_", "npc_")):
        return 3200
    if fname.startswith("dng_"):
        return 6200
    if fname.startswith((
        "bldg_", "terrain_tavern", "terrain_chateau", "terrain_abbey",
        "terrain_watermill", "terrain_watchtower", "kit_abbey"
    )):
        return 3000
    if fname.startswith(("tree_", "terrain_pine", "terrain_oak", "terrain_autumn", "kit_weeping")):
        return 1150
    if fname.startswith(("kit_wheat",)):
        return 950
    if fname.startswith(("rock_", "terrain_boulder", "terrain_cliff")):
        return 650
    if fname.startswith("foliage_"):
        return 400
    return 1100


def inspect_material(mat):
    """
    Classify a glTF-imported Blender material into clean PBR merge buckets.
    Returns dict:
      bucket: 'matte' | 'metal' | 'water' | 'em_R_G_B' | 'special'
      color_mode: 'solid' | 'vcol' | 'vcol_tint'
      rgba: (r, g, b, a) solid color or tint multiplier
      metallic: float
      roughness: float
      em_rgb: (r, g, b)
      em_str: float
    """
    if not mat or not mat.use_nodes:
        return dict(bucket="matte", color_mode="solid", rgba=(0.75, 0.75, 0.75, 1.0),
                    metallic=0.0, roughness=0.85, em_rgb=(0.0, 0.0, 0.0), em_str=0.0)

    nodes = mat.node_tree.nodes
    # Any image texture -> keep untouched so UV-mapped character skin/cloth stays 100% lossless!
    if any(n.type == "TEX_IMAGE" and getattr(n, "image", None) is not None for n in nodes):
        return dict(bucket="special")

    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return dict(bucket="special")

    # Keep truly transparent/translucent materials untouched (ignore Blender 5.2's default blend_method='HASHED')
    alpha_in = bsdf.inputs.get("Alpha")
    if alpha_in and alpha_in.is_linked:
        return dict(bucket="special")
    alpha_val = float(alpha_in.default_value) if alpha_in else 1.0
    if alpha_val < 0.95:
        return dict(bucket="special")

    # Determine Base Color source (unlinked solid, VERTEX_COLOR, or MIX(VERTEX_COLOR * constant))
    col_in = bsdf.inputs.get("Base Color")
    color_mode = "solid"
    rgba = (0.75, 0.75, 0.75, 1.0)
    if col_in and col_in.is_linked:
        from_node = col_in.links[0].from_node
        if from_node.type in ("VERTEX_COLOR", "ATTRIBUTE"):
            color_mode = "vcol"
            rgba = (1.0, 1.0, 1.0, 1.0)
        elif from_node.type == "MIX" and from_node.blend_type == "MULTIPLY":
            # Check if one input is VERTEX_COLOR and the other is an unlinked constant color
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
        q = (int(round(em_rgb[0] * 12)), int(round(em_rgb[1] * 12)), int(round(em_rgb[2] * 12)))
        return dict(
            bucket=f"em_{q[0]}_{q[1]}_{q[2]}",
            color_mode=color_mode, rgba=rgba,
            metallic=0.0, roughness=min(roughness, 0.34),
            em_rgb=em_rgb, em_str=max(em_str, 1.8)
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
    """
    Guarantee mesh has a single canonical FLOAT_COLOR CORNER attribute named 'Color'.
    Preserves existing per-vertex / per-corner painted colors (and applies tint if needed),
    or bakes solid material RGBA when the material had no vertex color link.
    """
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
        bsdf.inputs["Metallic"].default_value = max(0.75, info["metallic"])
        bsdf.inputs["Roughness"].default_value = max(0.28, min(0.48, info["roughness"]))
    elif bucket == "water":
        bsdf.inputs["Metallic"].default_value = 0.12
        bsdf.inputs["Roughness"].default_value = 0.14
    elif bucket.startswith("em_"):
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.30
        em_col_in = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
        if em_col_in:
            r, g, b = info["em_rgb"]
            em_col_in.default_value = (r, g, b, 1.0)
        em_str_in = bsdf.inputs.get("Emission Strength")
        if em_str_in:
            em_str_in.default_value = info["em_str"]
    else:
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.86

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def join_objects(objs, new_name, shared_mat):
    if not objs:
        return None
    # Bake exact world transforms into mesh vertices before joining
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
    joined.data.materials.clear()
    joined.data.materials.append(shared_mat)
    # Remove unused UV layers on untextured merged meshes (saves ~25-30% bytes!)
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

        mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.polygons) > 0]
        meshes_before += len(mesh_objs)

        for o in mesh_objs:
            o.data.calc_loop_triangles()
            tris_before += len(o.data.loop_triangles)

        # Classify every mesh object into clean PBR buckets
        buckets = {}       # bucket_name -> list[obj]
        bucket_info = {}   # bucket_name -> first material info
        keep_as_is = []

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
                    continue
                keep_as_is.append(o)
            else:
                # Multi-material mesh: split by material only if every material is non-special, else keep as-is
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
                        else:
                            keep_as_is.append(part)
                else:
                    keep_as_is.append(o)

        for b_name, objs in buckets.items():
            if not objs:
                continue
            s_mat = make_shared_vcol_material(f"VCol_{b_name}", b_name, bucket_info[b_name])
            join_objects(objs, f"Merged_{b_name}", s_mat)

        # Clean up empty parent empties left behind after joining
        for o in list(bpy.context.scene.objects):
            if o.type == "EMPTY" and len(o.children) == 0:
                bpy.data.objects.remove(o, do_unlink=True)

        final_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.polygons) > 0]
        meshes_after += len(final_meshes)

        # Compute total triangles across merged asset and apply clean budget decimation
        cur_total_tris = 0
        for o in final_meshes:
            o.data.calc_loop_triangles()
            cur_total_tris += len(o.data.loop_triangles)

        budget = target_tri_budget(fname)
        is_char = fname.startswith(("fantasy_", "npc_", "enemy_"))

        if cur_total_tris > budget:
            min_ratio = 0.05 if fname.startswith(("tree_", "terrain_pine", "terrain_autumn", "terrain_oak", "kit_wheat", "rock_", "foliage_", "terrain_loot")) else 0.07
            ratio = max(min_ratio, min(0.92, budget / float(cur_total_tris)))
            for o in final_meshes:
                o.data.calc_loop_triangles()
                ot = len(o.data.loop_triangles)
                if ot < 140:
                    continue
                # Never aggressively decimate tiny emissive lantern panes
                if o.name.startswith("Merged_em_"):
                    continue
                bpy.ops.object.select_all(action="DESELECT")
                o.select_set(True)
                bpy.context.view_layer.objects.active = o

                # Collapse decimate with normal/boundary preservation (cleanly preserves vertex colors!)
                cmod = o.modifiers.new(name="Collapse", type="DECIMATE")
                cmod.decimate_type = "COLLAPSE"
                cmod.ratio = ratio
                cmod.use_collapse_triangulate = True
                try:
                    bpy.ops.object.modifier_apply(modifier=cmod.name)
                except Exception:
                    o.modifiers.remove(cmod)

        for o in final_meshes:
            o.data.validate(verbose=False)
            o.data.calc_loop_triangles()
            tris_after += len(o.data.loop_triangles)

        # Keep crisp 1024px textures (downscale only if > 1024px) & encode as WEBP
        for img in bpy.data.images:
            if img.size[0] > 1024 or img.size[1] > 1024:
                w, h = img.size[0], img.size[1]
                sc = 1024.0 / max(w, h)
                img.scale(max(128, int(w * sc)), max(128, int(h * sc)))
                img.pack()

        export_kwargs = dict(
            filepath=tmp_path,
            export_format="GLB",
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
            export_draco_position_quantization=14,
            export_draco_normal_quantization=10,
            export_draco_texcoord_quantization=12,
            export_draco_color_quantization=8,
            export_image_format="WEBP",
            export_image_quality=88,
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
            if only_files:
                print(f"  TEST {fname}: {in_sz/1024:.1f}KB -> {os.path.getsize(out_path)/1024:.1f}KB | meshes {len(mesh_objs)} -> {len(final_meshes)} ({[m.name for m in final_meshes]})")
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

print(f"MERGE_W{worker_idx}_DONE: {processed}/{len(my_files)} | size {before_total/1048576:.2f}MB -> {after_total/1048576:.2f}MB | meshes {meshes_before} -> {meshes_after} | tris {tris_before} -> {tris_after} | errors={len(errors)}")
if errors:
    print("ERRORS:", errors[:10])
