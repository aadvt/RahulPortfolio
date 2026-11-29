"""
Rigs and paints the Rahul avatar for /room.

    blender -b --factory-startup -P scripts/avatar/rig_avatar.py -- \
        --in scripts/avatar/base.glb --out public/studio/avatar/rahul.glb [--preview DIR]

The source (base.glb) is an untextured, unrigged sculpt: hooded, masked,
cargos, A-pose, 1.9 m, facing -Y in Blender. This script:

  1. builds a humanoid skeleton from the sculpt's own landmarks (measured once:
     legs split below ~0.62 m, wrists at ~(+-0.40, 0.98), neck at ~1.58 m);
  2. skins it — Blender's automatic (heat) weights, with a distance-based
     fallback for any vertex the heat solver leaves unweighted, which clothed
     sculpts with overlapping folds often do;
  3. paints the outfit as vertex colours (hoodie, mask, skin, cargos, shoes),
     so the runtime needs no textures;
  4. exports a skinned GLB in its rest A-pose. All animation happens in code
     (src/components/studio/parts/Avatar.tsx), so no clips are baked in.

Bone names are the ones the runtime looks up — keep them in sync.
"""

import bpy
import math
import sys

import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]


def arg(name, default=None):
    return argv[argv.index(f"--{name}") + 1] if f"--{name}" in argv else default


SRC = arg("in", "scripts/avatar/base.glb")
OUT = arg("out", "public/studio/avatar/rahul.glb")
PREVIEW = arg("preview")

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
body.name = "Rahul"
body.data.name = "Rahul"

# The importer splits vertices along UV seams. Each copy then gets its own
# skin weights and, posed, the seams open into hairline cracks that show the
# room through him. Nothing here is textured (colours are per vertex), so weld
# the seams shut and let the sculpt shade smooth.
import bmesh  # noqa: E402

bm = bmesh.new()
bm.from_mesh(body.data)
before = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(body.data)
bm.free()
if body.data.has_custom_normals:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
body.data.shade_smooth()
print(f"[rig] welded {before - len(body.data.vertices)} seam vertices")

# ---------------------------------------------------------------------------
# Skeleton. (head, tail) in Blender space; +X is the figure's left.
# ---------------------------------------------------------------------------

BONES = {
    # name: (head, tail, parent)
    "Hips": ((0, 0.0, 0.96), (0, 0.0, 1.10), None),
    "Spine": ((0, 0.0, 1.10), (0, 0.0, 1.28), "Hips"),
    "Chest": ((0, 0.0, 1.28), (0, 0.0, 1.48), "Spine"),
    "Neck": ((0, -0.005, 1.48), (0, -0.01, 1.62), "Chest"),
    "Head": ((0, -0.01, 1.62), (0, -0.01, 1.89), "Neck"),
}
for side, s in (("L", 1), ("R", -1)):
    BONES.update(
        {
            f"Shoulder.{side}": ((s * 0.04, 0, 1.45), (s * 0.17, 0, 1.43), "Chest"),
            f"UpperArm.{side}": ((s * 0.17, 0, 1.43), (s * 0.29, 0, 1.19), f"Shoulder.{side}"),
            f"LowerArm.{side}": ((s * 0.29, 0, 1.19), (s * 0.40, 0, 0.98), f"UpperArm.{side}"),
            f"Hand.{side}": ((s * 0.40, 0, 0.98), (s * 0.43, 0, 0.84), f"LowerArm.{side}"),
            f"UpperLeg.{side}": ((s * 0.12, 0, 0.94), (s * 0.13, -0.01, 0.50), "Hips"),
            f"LowerLeg.{side}": ((s * 0.13, -0.01, 0.50), (s * 0.14, 0, 0.09), f"UpperLeg.{side}"),
            f"Foot.{side}": ((s * 0.14, 0, 0.09), (s * 0.14, -0.14, 0.02), f"LowerLeg.{side}"),
        }
    )

arm_data = bpy.data.armatures.new("RahulRig")
rig = bpy.data.objects.new("RahulRig", arm_data)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, (h, t, _) in BONES.items():
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = Vector(h), Vector(t)
    # roll so every bone's local Z faces forward (-Y) — predictable axes at runtime
    b.align_roll(Vector((0, -1, 0)))
for name, (_, _, parent) in BONES.items():
    if parent:
        b = arm_data.edit_bones[name]
        b.parent = arm_data.edit_bones[parent]
        b.use_connect = (b.head - b.parent.tail).length < 1e-4
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------------------
# Skinning
# ---------------------------------------------------------------------------

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type="ARMATURE_AUTO")

me = body.data
n = len(me.vertices)
co = np.empty(n * 3)
me.vertices.foreach_get("co", co)
co = co.reshape(-1, 3)

groups = {vg.index: vg.name for vg in body.vertex_groups}
total = np.zeros(n)
for v in me.vertices:
    for g in v.groups:
        total[v.index] += g.weight
orphans = np.nonzero(total < 1e-3)[0]
print(f"[rig] heat weights left {len(orphans)} of {n} vertices unweighted")


def seg_dist(p, a, b):
    a, b = np.array(a), np.array(b)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


if len(orphans):
    # Distance fallback: inverse-square to the two nearest bone segments.
    names = list(BONES)
    pts = co[orphans]
    d = np.stack([seg_dist(pts, BONES[k][0], BONES[k][1]) for k in names], axis=1)
    order = np.argsort(d, axis=1)[:, :2]
    for row, vi in enumerate(orphans):
        a, b = order[row]
        wa, wb = 1 / (d[row, a] ** 2 + 1e-6), 1 / (d[row, b] ** 2 + 1e-6)
        s = wa + wb
        for k, w in ((names[a], wa / s), (names[b], wb / s)):
            vg = body.vertex_groups.get(k) or body.vertex_groups.new(name=k)
            vg.add([int(vi)], float(w), "REPLACE")

# Heat weights bleed across the armpit gap of an A-pose: torso vertices that
# merely sit near a sleeve pick up arm weight and shear into shards when the arm
# lifts. Arms don't own anything inside the torso core or across the back.
ARM = [f"{p}.{s}" for s in ("L", "R") for p in ("UpperArm", "LowerArm", "Hand")]
arm_idx = {body.vertex_groups[k].index for k in ARM if k in body.vertex_groups}
chest, spine = body.vertex_groups["Chest"], body.vertex_groups["Spine"]
moved = 0
for v in me.vertices:
    px, py, pz = co[v.index]
    core = abs(px) < 0.215 and pz < 1.40
    back = abs(px) < 0.17 and py > 0.02
    if not (core or back):
        continue
    stolen = 0.0
    for g in v.groups:
        if g.group in arm_idx and g.weight > 0:
            stolen += g.weight
            g.weight = 0.0
    if stolen:
        (chest if pz > 1.28 else spine).add([v.index], stolen, "ADD")
        moved += 1
print(f"[rig] moved arm weight off {moved} torso vertices")

# Soften the seams that hard rules leave between groups, then
# glTF skins carry at most 4 influences per vertex; keep the strongest 4 and renormalise.
bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=4)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)

# ---------------------------------------------------------------------------
# Paint: vertex colours by region (linear RGB)
# ---------------------------------------------------------------------------


def srgb(hex_):
    c = [int(hex_[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]


HOODIE = srgb("#1d1d21")
MASK = srgb("#0e0e10")
SKIN = srgb("#8a5a3e")
CARGO = srgb("#3a3a33")
SHOE = srgb("#e6e2da")
SOLE = srgb("#bdb6aa")
CORD = srgb("#d8d4cc")

x, y, z = co[:, 0], co[:, 1], co[:, 2]
color = np.tile(HOODIE, (n, 1))
color[z < 0.80] = CARGO
color[z < 0.105] = SHOE
color[z < 0.025] = SOLE
# hands: below the cuffs, out at the sides
color[(np.abs(x) > 0.33) & (z < 0.965)] = SKIN
# the strip of face between hood and mask, then the mask itself
front = y < -0.075
color[front & (np.abs(x) < 0.10) & (z > 1.715) & (z < 1.80)] = SKIN
color[front & (np.abs(x) < 0.115) & (z > 1.56) & (z <= 1.715)] = MASK
# hoodie drawstrings: two thin cords hanging off the chest
color[(y < -0.12) & (np.abs(np.abs(x) - 0.035) < 0.012) & (z > 1.28) & (z < 1.52)] = CORD

attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
attr.data.foreach_set("color", color.astype(np.float32).ravel())
me.color_attributes.active_color = attr

mat = body.active_material
mat.name = "Rahul"
bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
vc = mat.node_tree.nodes.new("ShaderNodeVertexColor")
vc.layer_name = "Col"
mat.node_tree.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.88
bsdf.inputs["Metallic"].default_value = 0.0

# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
rig.select_set(True)
kw = dict(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_skins=True,
    export_animations=False,
    export_morph=False,
    export_yup=True,
    export_apply=False,
    export_tangents=False,
)
try:
    bpy.ops.export_scene.gltf(**kw, export_vertex_color="ACTIVE")
except TypeError:
    bpy.ops.export_scene.gltf(**kw, export_colors=True)
print(f"[rig] wrote {OUT}")

# ---------------------------------------------------------------------------
# Preview: a test pose, to judge the weights
# ---------------------------------------------------------------------------

if PREVIEW:
    pb = rig.pose.bones
    pb["Head"].rotation_mode = "XYZ"
    pb["Head"].rotation_euler = (0.2, 0, 0.5)
    for side, s in (("L", 1), ("R", -1)):
        pb[f"UpperArm.{side}"].rotation_mode = "XYZ"
        pb[f"LowerArm.{side}"].rotation_mode = "XYZ"
    pb["UpperArm.R"].rotation_euler = (1.25, 0, 0.35)  # pointing forward
    pb["LowerArm.R"].rotation_euler = (0.15, 0, 0)
    pb["UpperArm.L"].rotation_euler = (0, 0, -0.5)  # relaxed to the side
    pb["LowerArm.L"].rotation_euler = (0.25, 0, 0)
    pb["UpperLeg.L"].rotation_mode = "XYZ"
    pb["UpperLeg.L"].rotation_euler = (-0.6, 0, 0)
    pb["LowerLeg.L"].rotation_mode = "XYZ"
    pb["LowerLeg.L"].rotation_euler = (0.9, 0, 0)

    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "VERTEX"
    sc.render.resolution_x, sc.render.resolution_y = 800, 900
    for name, loc in (("front", (0, -3.6, 1.0)), ("side", (3.6, -0.4, 1.0))):
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        sc.collection.objects.link(cam)
        cam.location = loc
        cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.camera = cam
        sc.render.filepath = f"{PREVIEW}/posed_{name}.png"
        bpy.ops.render.render(write_still=True)
