/**
 * Baked lighting.
 *
 * The real-time rig (Lighting.tsx plus the small lamps inside the props) is
 * fourteen rect-area lights, a dozen point lights and a shadowed spot. That is
 * what the room should look like, but evaluated per pixel it held an
 * integrated GPU to 2 fps. So the rig is baked offline in Blender
 * (scripts/bake) into three lightmaps, one per group of emitters:
 *
 *   room   — every warm/white source: LED strips, lamps, monitor, downlight
 *   neon   — the violet cove and the two neon signs
 *   window — the city glow through the glass
 *
 * At runtime each lit material reads all three and mixes them with a weight
 * per group, so moods (lights off, daylight) are three numbers, not a re-bake.
 *
 * The bake is matched back to the live scene mesh by mesh: each mesh is keyed
 * on its world-space centre and vertex count, which survives everything except
 * moving or reshaping that mesh. If too much of the scene no longer matches,
 * the room quietly falls back to the real-time rig and logs that it needs a
 * re-bake.
 */

import * as THREE from 'three';
import { create } from 'zustand';

export type BakeRole = 'room' | 'neon' | 'window';
export const ROLES: BakeRole[] = ['room', 'neon', 'window'];

const BASE = '/studio/lightmap';

type Manifest = {
  version: 1;
  /** Atlas edge in texels. */
  size: number;
  /** Per group: image file, and the value that encodes as white. */
  maps: Record<BakeRole, { file: string; range: number }>;
  /** One entry per baked mesh, in uv.bin order. Offsets are in uint16s. */
  meshes: { key: string; tris: number; offset: number }[];
};

type Status = 'idle' | 'loading' | 'baked' | 'realtime';

export const useLightmaps = create<{ status: Status }>(() => ({ status: 'idle' }));

/**
 * The bake exporter loads /room?bake. Anything that moves on its own (the
 * swaying garments) holds its rest pose then, because meshes are matched back
 * to the bake by where they sit when the room first mounts.
 */
export const BAKE_EXPORT = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('bake');

/** True once the bake is in use, so the real-time lights should stand down. */
export const useBaked = () => useLightmaps((s) => s.status === 'baked');

/* ------------------------------------------------------------------ */
/* Shared uniforms — one set for every patched material                 */
/* ------------------------------------------------------------------ */

const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blank.needsUpdate = true;

/**
 * The mix. Each weight is a colour so a group can be tinted as well as
 * dimmed (the window goes cool and bright by day). Written by the ambience
 * rig every frame; every material reads the same objects.
 */
export const LIGHTMAP = {
  room: { value: new THREE.Color(1, 1, 1) },
  neon: { value: new THREE.Color(1, 1, 1) },
  window: { value: new THREE.Color(1, 1, 1) },
  /** How hard the normal map re-shades the baked light (see MIX). */
  relief: { value: 1.3 },
};

const uniforms = {
  lmNeonMap: { value: blank as THREE.Texture },
  lmWindowMap: { value: blank as THREE.Texture },
  lmRange: { value: new THREE.Vector3(1, 1, 1) },
  lmRoomW: LIGHTMAP.room,
  lmNeonW: LIGHTMAP.neon,
  lmWindowW: LIGHTMAP.window,
  lmRelief: LIGHTMAP.relief,
};

/*
 * Stands in for the stock lightmap lines in lights_fragment_maps. The images
 * are stored gamma-encoded against a per-map range (8 bits would band in the
 * shadows otherwise); decoded here back to linear irradiance. The baker's
 * diffuse pass is irradiance / π, which three multiplies back by 1/π for a
 * Lambert surface — hence the PI.
 */
const MIX = /* glsl */ `
	#ifdef USE_LIGHTMAP
		vec3 lmRoom = pow( texture2D( lightMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * lmRange.x;
		vec3 lmNeon = pow( texture2D( lmNeonMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * lmRange.y;
		vec3 lmWindow = pow( texture2D( lmWindowMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * lmRange.z;
		// A lightmap is per-texel irradiance for the flat surface, so the
		// normal map's relief would vanish. Most of this room's light comes
		// down from the cove and the washers, so re-shade the bumps against
		// world up: facets tilted up brighten, tilted down darken, and the
		// average over a surface stays what was baked.
		vec3 lmUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
		float lmShade = 1.0 + lmRelief * ( dot( normal, lmUp ) - dot( nonPerturbedNormal, lmUp ) );
		irradiance += PI * lightMapIntensity * max( lmShade, 0.0 ) * ( lmRoom * lmRoomW + lmNeon * lmNeonW + lmWindow * lmWindowW );
	#endif
`;

const PARS = /* glsl */ `
#include <lightmap_pars_fragment>
#ifdef USE_LIGHTMAP
	uniform sampler2D lmNeonMap;
	uniform sampler2D lmWindowMap;
	uniform vec3 lmRange;
	uniform vec3 lmRoomW;
	uniform vec3 lmNeonW;
	uniform vec3 lmWindowW;
	uniform float lmRelief;
#endif
`;

const STOCK = THREE.ShaderChunk.lights_fragment_maps;
const LM_START = STOCK.indexOf('#ifdef USE_LIGHTMAP');
const LM_END = STOCK.indexOf('#endif', LM_START) + '#endif'.length;
const MAPS_CHUNK = LM_START >= 0 ? STOCK.slice(0, LM_START) + MIX + STOCK.slice(LM_END) : STOCK;

/* ------------------------------------------------------------------ */
/* Which meshes take part                                              */
/* ------------------------------------------------------------------ */

/**
 * 'lit'      — receives a lightmap and blocks light (any opaque PBR surface).
 * 'decal'    — receives a lightmap but is see-through in the bake: the spray
 *              tag, the chair's mesh back, tinted bottles. Blocking light
 *              would darken whatever shows through them.
 * 'occluder' — only blocks light in the bake (emitters, unlit surfaces).
 * null       — ignored: transmissive glass (lit by the environment alone),
 *              faint panes, halos, the invisible hotspot volumes.
 */
export type BakeKind = 'lit' | 'decal' | 'occluder';

export function bakeKind(o: THREE.Object3D): BakeKind | null {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || Array.isArray(mesh.material)) return null;
  // Hidden things, and anything that moves on its own (userData.noBake — the
  // avatar), stay out of the bake entirely.
  for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible || p.userData.noBake) return null;
  const m = mesh.material as THREE.MeshPhysicalMaterial;
  if (!m.colorWrite) return null;
  if (m.isMeshStandardMaterial) {
    if (m.transmission > 0) return null;
    if (m.transparent || m.alphaTest > 0) return m.opacity < 0.3 ? null : 'decal';
    return 'lit';
  }
  return m.transparent ? null : 'occluder';
}

const _box = new THREE.Box3();
const _c = new THREE.Vector3();

/** Stable id for a mesh: where it sits in the room and how many vertices it has. */
export function bakeKey(mesh: THREE.Mesh): string {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  _box.copy(g.boundingBox!).getCenter(_c).applyMatrix4(mesh.matrixWorld);
  const r = (n: number) => Math.round(n * 1000);
  return `${g.attributes.position.count}:${g.index?.count ?? 0}@${r(_c.x)},${r(_c.y)},${r(_c.z)}`;
}

/** Lightmapped meshes (lit and decal) in traversal order — the exporter's walk. */
export function litMeshes(scene: THREE.Object3D): THREE.Mesh[] {
  scene.updateMatrixWorld(true);
  const out: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const kind = bakeKind(o);
    if (kind === 'lit' || kind === 'decal') out.push(o as THREE.Mesh);
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

let manifest: Manifest | null = null;
let uv: Uint16Array | null = null;
let roomMap: THREE.Texture | null = null;

/**
 * Fetch the bake before the canvas mounts — whether it exists decides which
 * lights the scene is built with, and changing that later costs a full shader
 * recompile. Never throws; on any failure the room uses the real-time rig.
 */
export async function loadLightmaps(): Promise<void> {
  const { status } = useLightmaps.getState();
  if (status !== 'idle') return;
  if (new URLSearchParams(window.location.search).has('realtime')) {
    useLightmaps.setState({ status: 'realtime' });
    return;
  }
  useLightmaps.setState({ status: 'loading' });
  try {
    const res = await fetch(`${BASE}/manifest.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`manifest ${res.status}`);
    const m = (await res.json()) as Manifest;
    const loader = new THREE.TextureLoader();
    const [bin, ...maps] = await Promise.all([
      fetch(`${BASE}/uv.bin`).then((r) => {
        if (!r.ok) throw new Error(`uv.bin ${r.status}`);
        return r.arrayBuffer();
      }),
      ...ROLES.map((role) => loader.loadAsync(`${BASE}/${m.maps[role].file}`)),
    ]);
    for (const t of maps) {
      t.channel = 1;
      t.colorSpace = THREE.NoColorSpace;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
    }
    manifest = m;
    uv = new Uint16Array(bin);
    [roomMap, uniforms.lmNeonMap.value, uniforms.lmWindowMap.value] = maps;
    uniforms.lmRange.value.set(m.maps.room.range, m.maps.neon.range, m.maps.window.range);
    useLightmaps.setState({ status: 'baked' });
  } catch (e) {
    console.info('[studio] no lightmaps, using real-time lights', e);
    useLightmaps.setState({ status: 'realtime' });
  }
}

/* ------------------------------------------------------------------ */
/* Applying                                                            */
/* ------------------------------------------------------------------ */

function patchMaterial(m: THREE.MeshStandardMaterial) {
  if (m.userData.lightmapped) return;
  m.userData.lightmapped = true;
  m.lightMap = roomMap;
  m.lightMapIntensity = 1;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lightmap_pars_fragment>', PARS)
      .replace('#include <lights_fragment_maps>', MAPS_CHUNK);
  };
  m.needsUpdate = true;
}

/** Share of lit meshes allowed to miss before the bake counts as stale. */
const STALE = 0.04;

/**
 * Give every lit mesh its lightmap UVs and switch its material over. Runs once,
 * after the room has mounted and before its first frame. Returns false (and
 * touches nothing) if the scene has drifted too far from the bake.
 */
export function applyLightmaps(scene: THREE.Object3D): boolean {
  if (!manifest || !uv) return false;
  const byKey = new Map<string, Manifest['meshes'][number][]>();
  for (const e of manifest.meshes) {
    const list = byKey.get(e.key);
    if (list) list.push(e);
    else byKey.set(e.key, [e]);
  }

  const meshes = litMeshes(scene);
  const plan: [THREE.Mesh, Manifest['meshes'][number]][] = [];
  const missed: THREE.Mesh[] = [];
  for (const mesh of meshes) {
    const e = byKey.get(bakeKey(mesh))?.shift();
    const g = mesh.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (e && e.tris === tris) plan.push([mesh, e]);
    else missed.push(mesh);
  }

  if (missed.length > meshes.length * STALE) {
    console.warn(
      `[studio] lightmaps are stale (${missed.length}/${meshes.length} meshes changed) — run \`npm run bake\`. Using real-time lights.`
    );
    useLightmaps.setState({ status: 'realtime' });
    return false;
  }
  if (missed.length) console.info(`[studio] ${missed.length} meshes not in the bake; they get ambient light only`);
  // A missed mesh has no lightmap UVs, so it can't share a material that is
  // about to start reading them.
  for (const mesh of missed) mesh.material = (mesh.material as THREE.Material).clone();

  for (const [mesh, e] of plan) {
    const src = mesh.geometry;
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.setAttribute('uv1', new THREE.BufferAttribute(uv.subarray(e.offset, e.offset + e.tris * 6), 2, true));
    mesh.geometry = g;
    patchMaterial(mesh.material as THREE.MeshStandardMaterial);
  }
  return true;
}

// Dev-only handle for tuning the mix from the console.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__studioLightmap = LIGHTMAP;
}
