"""
Bakes /room's lighting into three lightmaps (room / neon / window).

Run by scripts/bake/run.mjs:
    blender -b --factory-startup -P bake_lightmaps.py -- --in .bake --out .bake --size 2048 --samples 256

Reads scene.json + scene.bin from the room export, and writes:
    room.png, neon.png, window.png  gamma-encoded irradiance, one per light group
    uv.bin                           uint16 lightmap UVs per triangle corner, mesh by mesh
    manifest.json                    mesh keys, offsets and each map's encoding range

Units: three's physical lights are taken at face value (candela, nits) and
converted to Cycles watts so a point light lands the same irradiance in both.
The bake is the diffuse light pass (irradiance / pi) without surface colour;
three multiplies it back by the surface's own albedo.
"""

import bpy
import bmesh
import json
import math
import os
import sys
import time

import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]


def arg(name, default):
    return argv[argv.index(f"--{name}") + 1] if f"--{name}" in argv else default


SRC = arg("in", ".bake")
OUT = arg("out", ".bake")
SIZE = int(arg("size", "2048"))
SAMPLES = int(arg("samples", "256"))
MARGIN_PX = 4
ROLES = ["room", "neon", "window"]

t0 = time.time()


def log(msg):
    print(f"[bake {time.time() - t0:6.1f}s] {msg}", flush=True)


data = json.load(open(os.path.join(SRC, "scene.json")))
raw = open(os.path.join(SRC, "scene.bin"), "rb").read()
POS = np.frombuffer(raw, dtype="<f4", count=data["positions"]).reshape(-1, 3)
IDX = np.frombuffer(raw, dtype="<u4", offset=data["positions"] * 4, count=data["indices"])

# three is Y-up, Blender Z-up: (x, y, z) -> (x, -z, y)
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def to_b(p):
    return Vector((p[0], -p[2], p[1]))


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------


# Everything that takes a lightmap, in export order. Triangle ids are global
# across this list, which is also the order of uv.bin and the manifest.
LIGHTMAPPED = [m for m in data["meshes"] if m["kind"] in ("lit", "decal")]
TRI_BASE = np.concatenate([[0], np.cumsum([m["tris"] for m in LIGHTMAPPED])]).astype(int)
INDEX_OF = {id(m): i for i, m in enumerate(LIGHTMAPPED)}
TOTAL_TRIS = int(TRI_BASE[-1])


def build(kind):
    """One object holding every mesh of a kind. Faces carry their global
    triangle id and each loop its corner (0..2), so UVs can be written back in
    three's corner order however Blender reorders things."""
    meshes = [m for m in data["meshes"] if m["kind"] == kind]
    bm = bmesh.new()
    tri_layer = bm.faces.layers.int.new("tri")
    mesh_layer = bm.faces.layers.int.new("mesh")
    corner_layer = bm.loops.layers.int.new("corner")
    albedo_layer = bm.loops.layers.float_color.new("albedo")
    tris = 0
    for m in meshes:
        mi = INDEX_OF.get(id(m), -1)
        tri_base = int(TRI_BASE[mi]) if mi >= 0 else 0
        base = m["pos"] // 3
        verts = [bm.verts.new(to_b(POS[base + i])) for i in range(m["verts"])]
        own = []
        col = (*m["color"], 1.0)
        for t in range(m["tris"]):
            a, b, c = (int(x) for x in IDX[m["idx"] + t * 3 : m["idx"] + t * 3 + 3])
            vs = [verts[a], verts[b], verts[c]]
            try:
                if a == b or b == c or a == c:
                    raise ValueError
                f = bm.faces.new(vs)
            except ValueError:
                # degenerate or duplicate face: give it its own vertices
                f = bm.faces.new([bm.verts.new(v.co) for v in vs])
            f[tri_layer] = tri_base + t
            f[mesh_layer] = mi
            for k, loop in enumerate(f.loops):
                loop[corner_layer] = k
                loop[albedo_layer] = col
            own.append(f)
        # Rounded boxes arrive unindexed; weld each mesh so unwrap sees surfaces,
        # not 30k loose triangles. Per mesh, so separate parts never fuse.
        own_verts = list({v for f in own for v in f.verts})
        bmesh.ops.remove_doubles(bm, verts=own_verts, dist=1e-5)
        tris += m["tris"]
    me = bpy.data.meshes.new(kind)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(kind, me)
    bpy.context.scene.collection.objects.link(ob)
    log(f"{kind}: {len(meshes)} meshes, {tris} tris")
    return ob


lit = build("lit")
decal = build("decal")
occ = build("occluder")
# Decals take light but are invisible to every ray that could carry it on.
for attr_name in ("visible_shadow", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter"):
    setattr(decal, attr_name, False)
TARGETS = [o for o in (lit, decal) if len(o.data.polygons)]

# ---------------------------------------------------------------------------
# Materials: albedo from the colour attribute; the bake image sits unlinked
# and active so Cycles writes into it.
# ---------------------------------------------------------------------------

image = bpy.data.images.new("lightmap", SIZE, SIZE, alpha=False, float_buffer=True)
image.colorspace_settings.name = "Non-Color"

mat = bpy.data.materials.new("lit")
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()
attr = nt.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "albedo"
bsdf = nt.nodes.new("ShaderNodeBsdfDiffuse")
outn = nt.nodes.new("ShaderNodeOutputMaterial")
nt.links.new(attr.outputs["Color"], bsdf.inputs["Color"])
nt.links.new(bsdf.outputs["BSDF"], outn.inputs["Surface"])
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = image
nt.nodes.active = tex
lit.data.materials.append(mat)
decal.data.materials.append(mat)

dark = bpy.data.materials.new("occluder")
dark.use_nodes = True
dark.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.02, 0.02, 0.02, 1)
occ.data.materials.append(dark)

# ---------------------------------------------------------------------------
# Lightmap UVs: one shared atlas
# ---------------------------------------------------------------------------


def mesh_area(m):
    tri = IDX[m["idx"] : m["idx"] + m["tris"] * 3].reshape(-1, 3)
    p = POS[m["pos"] // 3 :][tri]
    return float(np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1).sum() / 2)


# Texel density by importance. At one uniform density the room's hundreds of
# small props — each a scatter of islands, each island paying its own margin —
# took most of the atlas and left the walls a few texels per 10 cm. Anything
# under ~1 m² of surface is scaled down towards a quarter density: a mug's
# light doesn't need the resolution of the wall behind it.
REF_AREA = 1.0
density = np.array([min(1.0, max(0.25, math.sqrt(mesh_area(m) / REF_AREA))) for m in LIGHTMAPPED], dtype=np.float32)


def select_targets():
    for o in bpy.context.view_layer.objects:
        o.select_set(o in TARGETS)
    bpy.context.view_layer.objects.active = TARGETS[0]


select_targets()
for o in TARGETS:
    o.data.uv_layers.new(name="lightmap")
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode="OBJECT")
log("unwrapped")

# Apply the weights. Islands land on top of each other here; packing below
# lays them out again by connectivity, keeping these relative sizes.
for o in TARGETS:
    me = o.data
    uv_flat = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers["lightmap"].data.foreach_get("uv", uv_flat)
    face_mesh = np.empty(len(me.polygons), dtype=np.int32)
    me.attributes["mesh"].data.foreach_get("value", face_mesh)
    face_loops = np.empty(len(me.polygons), dtype=np.int32)
    me.polygons.foreach_get("loop_total", face_loops)
    uv_flat *= np.repeat(density[np.repeat(face_mesh, face_loops)], 2)
    me.uv_layers["lightmap"].data.foreach_set("uv", uv_flat)

bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=(MARGIN_PX + 1) / SIZE, shape_method="CONCAVE")
bpy.ops.object.mode_set(mode="OBJECT")
log("packed")

# ---------------------------------------------------------------------------
# Lights
# ---------------------------------------------------------------------------

lights = {r: [] for r in ROLES}
for i, L in enumerate(data["lights"]):
    color = L["color"]
    m = Matrix([L["matrix"][c * 4 : c * 4 + 4] for c in range(4)]).transposed()  # column-major -> Matrix
    world = C @ m
    loc = world.to_translation()
    if L["type"] == "rect":
        ld = bpy.data.lights.new(f"rect{i}", "AREA")
        ld.shape = "RECTANGLE"
        ld.size, ld.size_y = L["width"], L["height"]
        ld.energy = math.pi * L["intensity"] * L["width"] * L["height"]
        rot = world.to_quaternion()
    elif L["type"] == "spot":
        ld = bpy.data.lights.new(f"spot{i}", "SPOT")
        ld.spot_size = 2 * L["angle"]
        ld.spot_blend = L["penumbra"]
        ld.energy = 4 * math.pi * L["intensity"]
        ld.shadow_soft_size = 0.03
        rot = (to_b(L["target"]) - loc).to_track_quat("-Z", "Y")
    else:
        ld = bpy.data.lights.new(f"point{i}", "POINT")
        ld.energy = 4 * math.pi * L["intensity"]
        ld.shadow_soft_size = 0.03
        rot = None
    ld.color = color
    ob = bpy.data.objects.new(ld.name, ld)
    ob.location = loc
    if rot is not None:
        ob.rotation_mode = "QUATERNION"
        ob.rotation_quaternion = rot
    bpy.context.scene.collection.objects.link(ob)
    lights[L["role"]].append(ob)
log("lights: " + ", ".join(f"{r} {len(v)}" for r, v in lights.items()))

# ---------------------------------------------------------------------------
# Bake
# ---------------------------------------------------------------------------

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 3
scene.render.bake.margin = MARGIN_PX
scene.render.bake.margin_type = "EXTEND"
world = bpy.data.worlds.new("black")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0
scene.world = world

select_targets()

buf = np.empty(SIZE * SIZE * 4, dtype=np.float32)
ranges = {}
for role in ROLES:
    for r, obs in lights.items():
        for o in obs:
            o.hide_render = r != role
    log(f"baking {role}…")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, target="IMAGE_TEXTURES")
    image.pixels.foreach_get(buf)
    px = buf.reshape(-1, 4)[:, :3]
    peak = px.max(axis=1)
    lit_px = peak[peak > 0]
    # Encode against the 99.9th percentile so a hot spot by an emitter doesn't
    # spend the whole 8-bit range; the few brighter texels clip.
    rng = float(np.percentile(lit_px, 99.9)) if lit_px.size else 1.0
    rng = max(rng, 1e-6)
    ranges[role] = rng
    enc = np.clip(px / rng, 0, 1) ** (1 / 2.2)
    out_img = bpy.data.images.new(f"{role}_out", SIZE, SIZE, alpha=False)
    out_img.colorspace_settings.name = "Non-Color"
    rgba = np.ones((SIZE * SIZE, 4), dtype=np.float32)
    rgba[:, :3] = enc
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = os.path.join(OUT, f"{role}.png")
    out_img.file_format = "PNG"
    out_img.save()
    log(f"{role}: range {rng:.4f}")

# ---------------------------------------------------------------------------
# UVs back out, in three's corner order
# ---------------------------------------------------------------------------

out_uv = np.zeros(TOTAL_TRIS * 3 * 2, dtype=np.float32)
for o in TARGETS:
    me = o.data
    uvs = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers["lightmap"].data.foreach_get("uv", uvs)
    corner = np.empty(len(me.loops), dtype=np.int32)
    me.attributes["corner"].data.foreach_get("value", corner)
    tri = np.empty(len(me.polygons), dtype=np.int32)
    me.attributes["tri"].data.foreach_get("value", tri)
    totals = np.empty(len(me.polygons), dtype=np.int32)
    me.polygons.foreach_get("loop_total", totals)
    slot = (np.repeat(tri, totals) * 3 + corner) * 2
    out_uv[slot] = uvs[0::2]
    out_uv[slot + 1] = uvs[1::2]
q = np.round(np.clip(out_uv, 0, 1) * 65535).astype("<u2")
q.tofile(os.path.join(OUT, "uv.bin"))

offset = 0
entries = []
for m in LIGHTMAPPED:
    entries.append({"key": m["key"], "tris": m["tris"], "offset": offset})
    offset += m["tris"] * 6

manifest = {
    "version": 1,
    "size": SIZE,
    "samples": SAMPLES,
    "maps": {r: {"file": f"{r}.webp", "range": ranges[r]} for r in ROLES},
    "meshes": entries,
}
json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"))
log("done")
