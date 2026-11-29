"""Render a front and three-quarter contact sheet as separate PNGs."""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

source, output = sys.argv[sys.argv.index("--") + 1:]
output = Path(output).resolve()
output.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.resolution_x = 580
scene.render.resolution_y = 820
scene.render.resolution_percentage = 100
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "VERTEX"
scene.display.shading.show_cavity = True
scene.display.shading.show_specular_highlight = False
scene.display.shading.cavity_type = "BOTH"
scene.display.shading.background_type = "WORLD"
scene.world = bpy.data.worlds.new("Preview background")
scene.world.color = (0.12, 0.12, 0.12)

camera = bpy.data.objects.new("Preview", bpy.data.cameras.new("Preview"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = "ORTHO"
camera.data.ortho_scale = 2.13
for name, location in (("front", (0, -4, 0.96)), ("three-quarter", (2.4, -3.4, 1.1))):
    camera.location = location
    camera.rotation_euler = (Vector((0, 0, 0.96)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(output / f"{name}.png")
    bpy.ops.render.render(write_still=True)
