import bpy
import bmesh
from mathutils import Vector

GLB_PATH = r"D:\Montaillou\models\terrain_stone_bridge.glb"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB_PATH)

# Remove any previously added BridgeFoundationPiers so re-running is 100% idempotent
for o in list(bpy.context.scene.objects):
    if o.name.startswith("BridgeFoundationPiers"):
        bpy.data.objects.remove(o, do_unlink=True)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes:
    raise RuntimeError("No meshes found in terrain_stone_bridge.glb")

# Inspect existing bounds in Y-up glTF coords (Blender Z-up: glTF X = Bl X, glTF Y = Bl Z, glTF Z = -Bl Y)
xs, ys, zs = [], [], []
for obj in meshes:
    mat = obj.matrix_world
    for v in obj.data.vertices:
        w = mat @ v.co
        xs.append(w.x)
        ys.append(w.y)
        zs.append(w.z)

print(f"BEFORE (Blender Z-up): X=[{min(xs):.3f}, {max(xs):.3f}] Y=[{min(ys):.3f}, {max(ys):.3f}] Z=[{min(zs):.3f}, {max(zs):.3f}]")

# Reuse the bridge's stone masonry material if present, otherwise create matching weathered limestone
stone_mat = None
for obj in meshes:
    for slot in obj.material_slots:
        if slot.material is not None:
            stone_mat = slot.material
            break
    if stone_mat is not None:
        break

if stone_mat is None:
    stone_mat = bpy.data.materials.new("BridgePierStone")
    stone_mat.use_nodes = True
    bsdf = stone_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.36, 0.34, 0.30, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.88

# Build solid stone foundation piers extending deep below riverbed:
# In Blender Z-up: Z is glTF Y (height), Y is -glTF Z (width across bridge), X is glTF X (span).
# Left abutment: X in [-2.18, -1.46], Right abutment: X in [1.46, 2.18]
# Center cutwater pier: X in [-0.42, 0.42] with pointed cutwater prow along +/-Y
# Z runs from +0.26 down to -1.55 so piers merge watertight into the arch haunches and plunge deep into riverbed!
bm = bmesh.new()

def add_pier_block(x0, x1, y0, y1, z_bot, z_top, taper=0.06, cutwater=False):
    # Add slightly battered (wider at base) stone courses so it looks hand-built medieval masonry
    courses = 6
    for i in range(courses):
        t0 = i / courses
        t1 = (i + 1) / courses
        zb = z_bot + (z_top - z_bot) * t0
        zt = z_bot + (z_top - z_bot) * t1
        # Slight batter widens base by +taper
        b0 = taper * (1.0 - t0)
        b1 = taper * (1.0 - t1)
        if cutwater:
            # Octagonal/pointed cutwater pier (pointed along +/-Y to split river current)
            def ring(z, b):
                hx = (x1 - x0) * 0.5 + b
                hy = (y1 - y0) * 0.5 + b
                cx = (x0 + x1) * 0.5
                cy = (y0 + y1) * 0.5
                prow = hy + 0.12
                return [
                    bm.verts.new(Vector((cx - hx, cy - hy * 0.72, z))),
                    bm.verts.new(Vector((cx, cy - prow, z))),
                    bm.verts.new(Vector((cx + hx, cy - hy * 0.72, z))),
                    bm.verts.new(Vector((cx + hx, cy + hy * 0.72, z))),
                    bm.verts.new(Vector((cx, cy + prow, z))),
                    bm.verts.new(Vector((cx - hx, cy + hy * 0.72, z))),
                ]
            rb = ring(zb, b0)
            rt = ring(zt, b1)
            n = len(rb)
            for k in range(n):
                kn = (k + 1) % n
                bm.faces.new([rb[k], rb[kn], rt[kn], rt[k]])
            if i == 0:
                bm.faces.new(list(reversed(rb)))
            if i == courses - 1:
                bm.faces.new(rt)
        else:
            def ring_box(z, b):
                return [
                    bm.verts.new(Vector((x0 - b, y0 - b, z))),
                    bm.verts.new(Vector((x1 + b, y0 - b, z))),
                    bm.verts.new(Vector((x1 + b, y1 + b, z))),
                    bm.verts.new(Vector((x0 - b, y1 + b, z))),
                ]
            rb = ring_box(zb, b0)
            rt = ring_box(zt, b1)
            for k in range(4):
                kn = (k + 1) % 4
                bm.faces.new([rb[k], rb[kn], rt[kn], rt[k]])
            if i == 0:
                bm.faces.new(list(reversed(rb)))
            if i == courses - 1:
                bm.faces.new(rt)

# Left stone abutment pier (tucked seamlessly beneath Z=0.00 arch base)
add_pier_block(-2.14, -1.40, -1.02, 1.04, -1.55, 0.06, taper=0.05, cutwater=False)
# Center stone cutwater pier
add_pier_block(-0.31, 0.31, -1.00, 1.00, -1.55, 0.06, taper=0.05, cutwater=True)
# Right stone abutment pier
add_pier_block(1.40, 2.14, -1.03, 1.02, -1.55, 0.06, taper=0.05, cutwater=False)

bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

# Paint matching weathered limestone -> wet mossy riverstone into the exact "Color" attribute read by VCol_matte!
color_layer = bm.loops.layers.color.new("Color")
for face in bm.faces:
    v = ((face.index * 37) % 11 - 5) * 0.005
    for loop in face.loops:
        z = loop.vert.co.z
        t = max(0.0, min(1.0, (z + 1.55) / 1.61))
        r = max(0.04, min(1.0, 0.095 + 0.119 * t + v))
        g = max(0.04, min(1.0, 0.102 + 0.090 * t + v))
        b = max(0.04, min(1.0, 0.080 + 0.072 * t + v))
        loop[color_layer] = (r, g, b, 1.0)

pier_mesh = bpy.data.meshes.new("BridgeFoundationPiers")
bm.to_mesh(pier_mesh)
bm.free()

if pier_mesh.color_attributes:
    pier_mesh.color_attributes.active_color_index = 0
    pier_mesh.color_attributes.render_color_index = 0

pier_obj = bpy.data.objects.new("BridgeFoundationPiers", pier_mesh)
bpy.context.collection.objects.link(pier_obj)
pier_obj.data.materials.append(stone_mat)

# Verify new bounds
xs2, ys2, zs2 = [], [], []
for obj in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    mat = obj.matrix_world
    for v in obj.data.vertices:
        w = mat @ v.co
        xs2.append(w.x)
        ys2.append(w.y)
        zs2.append(w.z)

print(f"AFTER (Blender Z-up): X=[{min(xs2):.3f}, {max(xs2):.3f}] Y=[{min(ys2):.3f}, {max(ys2):.3f}] Z=[{min(zs2):.3f}, {max(zs2):.3f}]")

bpy.ops.export_scene.gltf(
    filepath=GLB_PATH,
    export_format='GLB',
    export_apply=True,
    export_normals=True,
    export_materials='EXPORT',
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
)
print("EXPORTED_BRIDGE_OK")
