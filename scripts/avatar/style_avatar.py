"""Repaint the rigged studio sculpt and export an editable blend plus a web GLB."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector, noise

source, destination, blend_path = (Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
body = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.find_armature())
mesh = body.data


def rgb(value):
    channels = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return Vector([c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels])


def smooth(a, b, value):
    t = max(0, min(1, (value - a) / (b - a)))
    return t * t * (3 - 2 * t)


fleece = rgb("242427")
mask = rgb("151518")
skin = rgb("976951")
hair = rgb("181415")
rubber = rgb("bfbdb4")
leather = rgb("242326")
panels = rgb("d0cec5")
cord_color = rgb("343339")
eye_color = rgb("968373")
camo = [rgb(c) for c in ("252625", "45433e", "665e50", "887969", "aa9983")]


def paint(co):
    x, y, z = co
    ax = abs(x)
    fine = noise.noise_vector(Vector((x * 115, y * 115, z * 115)))[0]
    medium = noise.noise_vector(Vector((x * 24, y * 24, z * 24)))[0]
    if z < 0.099:
        if z < 0.016:
            return rubber * (0.84 + 0.15 * fine)
        # Light toe boxes and low side panels surrounded by dark overlays.
        toe = y < -0.092 and abs(ax - 0.167) < 0.043 and z > 0.037
        side = abs(ax - 0.17) > 0.052 and -0.077 < y < 0.061 and 0.03 < z < 0.066
        return (panels if toe or side else leather) * (0.93 + fine * 0.12)
    if z < 0.933 and ax < 0.31:
        # Warped elongated patches wrap around the full leg and shirt hem.
        p = Vector((x * 15 + z * 4, y * 18, z * 8))
        warp = noise.noise_vector(p * 0.58 + Vector((5, 8, 3)))
        blotch = noise.noise_vector(p + warp * 1.45)[0]
        grain = 0.5 + 0.62 * blotch + medium * 0.17
        level = max(0.0, min(3.999, grain * 4))
        band = int(level)
        color = camo[band].lerp(camo[band + 1], smooth(0.22, 0.76, level - band))
        trace = abs(noise.noise_vector(p * 2 + warp)[1] + 0.14)
        return color.lerp(camo[4], (1 - smooth(0.01, 0.1, trace)) * 0.23) * (0.96 + fine * 0.16)
    if ax > 0.33 and z < 0.965:
        return skin * (0.88 + 0.14 * medium + 0.08 * fine)
    if y < -0.083 and z > 1.56 and ax < 0.086:
        if z < 1.718:
            return mask * (0.94 + 0.10 * fine)
        # Irregular fringe and a narrow opening above the fabric mask.
        fringe = 1.777 + medium * 0.024 + math.sin(x * 105) * 0.007
        if z > fringe:
            return hair * (1 + fine * 0.32)
        eye_x = abs(ax - 0.043)
        eye = (eye_x / 0.024) ** 2 + ((z - 1.741) / 0.008) ** 2
        face = skin * (0.72 + 0.18 * medium + 0.10 * fine)
        if eye < 1:
            pupil = (eye_x / 0.008) ** 2 + ((z - 1.741) / 0.007) ** 2
            return hair if pupil < 1 else eye_color
        return face
    cord = y < -0.12 and abs(ax - 0.035) < 0.004 and 1.29 < z < 1.52
    return (cord_color if cord else fleece) * (0.93 + 0.12 * medium + 0.12 * fine)


painted = [(*paint(body.matrix_world @ vertex.co), 1) for vertex in mesh.vertices]
for attribute in list(mesh.color_attributes):
    mesh.color_attributes.remove(attribute)
colors = mesh.color_attributes.new(name="StudioColor", type="FLOAT_COLOR", domain="POINT")
colors.data.foreach_set("color", [channel for color in painted for channel in color])
mesh.color_attributes.active_color = colors

material = bpy.data.materials.new("Fleece, camo and leather")
material.use_nodes = True
node = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
vertex_color = material.node_tree.nodes.new("ShaderNodeVertexColor")
vertex_color.layer_name = colors.name
material.node_tree.links.new(vertex_color.outputs["Color"], node.inputs["Base Color"])
node.inputs["Roughness"].default_value = 0.91
node.inputs["Specular IOR Level"].default_value = 0.16
mesh.materials.clear()
mesh.materials.append(material)

blend_path.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
bpy.ops.export_scene.gltf(filepath=str(destination), export_format="GLB", export_animations=False, export_yup=True)
