"""Export the supplied iPhone archive's exterior as a metre-scale GLB."""

import sys
from pathlib import Path

import bpy

source, destination = [str(Path(value).resolve()) for value in sys.argv[sys.argv.index("--") + 1:]]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)

# Retain the casing, glass, buttons and rear cameras. The other meshes are
# internal components and screen decals that depend on missing KTX files.
parts = {
    "Shell": (["ec8f03089e5e1a54d8db", "e3a6c9417b4935be6f1f", "b71ded67658172ddf8eb"], (0.15, 0.22, 0.24), 0.62, 0.34),
    "Bezel": (["9098d6c8e67d765bddef", "baf05346569e3be49c2a"], (0.012, 0.014, 0.017), 0.1, 0.35),
    "Hardware": (["2544f5343596116b3326", "92b17cae6abca19c4de6", "3387d7789353c1e122d8"], (0.10, 0.15, 0.17), 0.55, 0.32),
    "Lenses": (["efb2dcd20422b8fcf4c2", "532ace4dcec099b449db"], (0.014, 0.021, 0.032), 0.44, 0.2),
}

for obj in bpy.context.scene.objects:
    if obj.type == "MESH":
        world = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world

bpy.ops.object.select_all(action="DESELECT")
exports = []
for name, (names, rgb, metal, roughness) in parts.items():
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = roughness
    objects = [bpy.data.objects[mesh_name] for mesh_name in names]
    for obj in objects:
        obj.data.materials.clear()
        obj.data.materials.append(material)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    part = bpy.context.object
    part.name = name
    part.location *= 0.01
    part.scale *= 0.01
    if name != "Bezel":
        modifier = part.modifiers.new("Web silhouette", "DECIMATE")
        modifier.ratio = 0.25
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    part.select_set(False)
    exports.append(part)

for part in exports:
    part.select_set(True)
bpy.ops.export_scene.gltf(filepath=destination, use_selection=True, export_format="GLB", export_animations=False)
