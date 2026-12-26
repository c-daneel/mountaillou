import bpy
import bmesh
from mathutils import Vector

SRC = r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\models\kit_watch_chapel_knoll.glb"
DST = r"D:\Montaillou\models\kit_watch_chapel_knoll.glb"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

# Apply transforms cleanly
bpy.ops.object.select_all(action='DESELECT')
for obj in list(bpy.data.objects):
    if obj.type == 'MESH':
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 1. Recess mound/rock/earth/moss vertices that poke into the front stair corridor (|X| < 1.38, Y < -0.78)
def stair_surface_z(y):
    # Stairs rise cleanly from Y = -2.60 (Z = 0.0) to Y = -1.00 (Z = 1.32)
    t = max(0.0, min(1.0, (y - (-2.60)) / 1.60))
    return t * 1.32

for name in ("WCK_KnollEarth", "WCK_CliffRock", "WCK_CliffRockDark", "WCK_Moss"):
    obj = bpy.data.objects.get(name)
    if not obj or obj.type != 'MESH':
        continue
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for v in bm.verts:
        if abs(v.co.x) < 1.38 and v.co.y < -0.75:
            # Tuck cleanly underneath the staircase profile so earth NEVER clips through the treads or cheek walls!
            max_z = max(0.0, stair_surface_z(v.co.y) - 0.14)
            if v.co.z > max_z:
                v.co.z = max_z
        # Also pull earth skirt in front of bottom step cleanly flush to Z=0.0
        if name == "WCK_KnollEarth" and abs(v.co.x) < 1.45 and v.co.y < -2.25:
            v.co.y = -2.20
            v.co.z = min(v.co.z, 0.02)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

# 2. Remove old jagged front step faces from BOTH WCK_Flagstones & WCK_ChapelTrim, then build 6 crisp solid stone steps!
for clean_name in ("WCK_Flagstones", "WCK_ChapelTrim"):
    c_obj = bpy.data.objects.get(clean_name)
    if not c_obj or c_obj.type != 'MESH':
        continue
    bm = bmesh.new()
    bm.from_mesh(c_obj.data)
    del_faces = [f for f in bm.faces if abs(f.calc_center_median().x) < 0.96 and f.calc_center_median().y < -0.98 and f.calc_center_median().z < 1.45]
    if del_faces:
        bmesh.ops.delete(bm, geom=del_faces, context='FACES')
    bm.to_mesh(c_obj.data)
    bm.free()
    c_obj.data.update()

# Create dedicated clean weathered-limestone stair object (6 crisp solid steps, zero white vertex colors!)
stair_mesh = bpy.data.meshes.new("WCK_CleanSteps")
stair_obj = bpy.data.objects.new("WCK_CleanSteps", stair_mesh)
bpy.context.collection.objects.link(stair_obj)
bm = bmesh.new()
steps = 6
y_start = -2.56
y_end = -1.00
z_top = 1.32
step_d = (y_end - y_start) / steps
step_h = z_top / steps
half_w = 0.96
for i in range(steps):
    y0 = y_start + i * step_d
    y1 = y_end + 0.04
    z0 = 0.0
    z1 = (i + 1) * step_h
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res['verts']:
        v.co.x = v.co.x * (half_w * 2.0)
        v.co.y = y0 + (v.co.y + 0.5) * (y1 - y0)
        v.co.z = z0 + (v.co.z + 0.5) * (z1 - z0)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(stair_mesh)
bm.free()
ca_steps = stair_mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
for poly in stair_mesh.polygons:
    # Subtle warm limestone shade per step face (slightly lighter on tops, darker on risers!)
    is_top = poly.normal.z > 0.5
    col = (0.50, 0.47, 0.41, 1.0) if is_top else (0.37, 0.35, 0.31, 1.0)
    for li in poly.loop_indices:
        ca_steps.data[li].color = col
stair_mesh.update()

# 3. Bake all submeshes into clean vertex-colored VCol_matte matching Montaillou's BatchedMesh pipeline!
def ensure_vcol_matte(obj):
    me = obj.data
    col = (0.55, 0.53, 0.49, 1.0)
    if obj.data.materials and obj.data.materials[0]:
        mat = obj.data.materials[0]
        if mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    bc = n.inputs['Base Color'].default_value
                    col = (bc[0], bc[1], bc[2], 1.0)
                    break
    if not me.color_attributes:
        ca = me.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
        for item in ca.data:
            item.color = col
    else:
        ca = me.color_attributes[0]
        # Ensure newly added stair corners get crisp warm limestone color
        for poly in me.polygons:
            for li in poly.loop_indices:
                c = ca.data[li].color
                if c[0] == 0.0 and c[1] == 0.0 and c[2] == 0.0:
                    ca.data[li].color = col

vcol_mat = bpy.data.materials.new(name="VCol_matte")
vcol_mat.use_nodes = True
nt = vcol_mat.node_tree
bsdf = nt.nodes.get("Principled BSDF")
attr = nt.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "Color"
nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.88
bsdf.inputs["Metallic"].default_value = 0.0

meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    ensure_vcol_matte(o)
    o.data.materials.clear()
    o.data.materials.append(vcol_mat)

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
merged = bpy.context.active_object
merged.name = "WCK_Merged_Matte"

# Ground strictly at Z = 0.000
min_z = min(v.co.z for v in merged.data.vertices)
for v in merged.data.vertices:
    v.co.z -= min_z
merged.data.update()

bpy.ops.export_scene.gltf(
    filepath=DST,
    export_format='GLB',
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_attributes=True,
    export_apply=True,
)
print("EXPORTED_CLEAN_WATCH_CHAPEL_KNOLL:", DST, "polys=", len(merged.data.polygons))
