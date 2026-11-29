"""
Exports the Rahul sculpt as a clean, unrigged FBX for Mixamo's auto-rigger.

    blender -b --factory-startup -P scripts/avatar/prep_mixamo.py -- \
        --in scripts/avatar/base.glb --out scripts/avatar/mixamo/rahul_upload.fbx

Mixamo wants one mesh, transforms applied, facing front, no armature. The UV
seams are welded here for the same reason as in rig_avatar.py: split seam
vertices get separate weights and crack open when posed. Colours are not sent;
build_avatar.py paints them back onto Mixamo's rigged mesh.
"""

import bpy
import os
import sys

import bmesh

argv = sys.argv[sys.argv.index("--") + 1 :]


def arg(name, default=None):
    return argv[argv.index(f"--{name}") + 1] if f"--{name}" in argv else default


SRC = os.path.abspath(arg("in", "scripts/avatar/base.glb"))
OUT = os.path.abspath(arg("out", "scripts/avatar/mixamo/rahul_upload.fbx"))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
for o in list(bpy.context.scene.objects):
    if o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
body.parent = None
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
body.name = body.data.name = "Rahul"

bm = bmesh.new()
bm.from_mesh(body.data)
before = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(body.data)
bm.free()
if body.data.has_custom_normals:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
body.data.shade_smooth()
body.data.materials.clear()

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.fbx(
    filepath=OUT,
    use_selection=True,
    object_types={"MESH"},
    apply_scale_options="FBX_SCALE_ALL",
    axis_forward="-Z",
    axis_up="Y",
    mesh_smooth_type="FACE",
    add_leaf_bones=False,
    bake_anim=False,
)
dims = body.dimensions
print(f"[prep] welded {before - len(body.data.vertices)} verts; {len(body.data.vertices)} verts, "
      f"{dims.x:.2f} x {dims.y:.2f} x {dims.z:.2f} m -> {OUT}")
