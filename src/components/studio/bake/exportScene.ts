/**
 * Dev-only: serialises the live room for the lightmap baker.
 *
 * scripts/bake/run.mjs opens /room?realtime&bake in a headless browser and calls
 * window.__studioBake(), which returns:
 *  - every lit or decal mesh (gets a lightmap) and opaque unlit mesh (only
 *    blocks light),
 *    as world-space positions + indices, with an average albedo for bounce;
 *  - every real-time light, tagged with its bake group.
 *
 * Mesh order and keys come from the same walk applyLightmaps() makes at
 * runtime, so the bake can be matched back mesh by mesh.
 */

import * as THREE from 'three';
import { bakeKind, bakeKey, type BakeKind, type BakeRole } from './lightmaps';

type MeshOut = {
  key: string;
  kind: BakeKind;
  color: [number, number, number];
  verts: number;
  tris: number;
  /** Offsets into the position (float32) and index (uint32) sections, in elements. */
  pos: number;
  idx: number;
};

type LightOut = {
  type: 'rect' | 'point' | 'spot';
  role: BakeRole;
  color: [number, number, number];
  intensity: number;
  /** Column-major world matrix (three's Matrix4.elements). */
  matrix: number[];
  width?: number;
  height?: number;
  /** Spot only: world-space aim point. */
  target?: [number, number, number];
  angle?: number;
  penumbra?: number;
};

const avgCache = new WeakMap<object, [number, number, number]>();

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** Mean linear colour of a texture's image (its sRGB canvas, downsampled). */
function averageOf(tex: THREE.Texture): [number, number, number] {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  const hit = avgCache.get(img);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  const n = d.length / 4;
  const srgb = tex.colorSpace === THREE.SRGBColorSpace;
  const out = sum.map((s) => {
    const v = s / n / 255;
    return srgb ? srgbToLinear(v) : v;
  }) as [number, number, number];
  avgCache.set(img, out);
  return out;
}

function albedo(m: THREE.Material): [number, number, number] {
  const std = m as THREE.MeshStandardMaterial;
  const c = std.color ?? new THREE.Color(0, 0, 0);
  const base: [number, number, number] = [c.r, c.g, c.b];
  if (std.map?.image) {
    const a = averageOf(std.map);
    return [base[0] * a[0], base[1] * a[1], base[2] * a[2]];
  }
  return base;
}

export function exportScene(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);

  const meshes: MeshOut[] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  const v = new THREE.Vector3();

  scene.traverse((o) => {
    const kind = bakeKind(o);
    if (!kind) return;
    const mesh = o as THREE.Mesh;
    const g = mesh.geometry;
    const p = g.attributes.position;
    const out: MeshOut = {
      key: bakeKey(mesh),
      kind,
      color: kind === 'occluder' ? [0.02, 0.02, 0.02] : albedo(mesh.material as THREE.Material),
      verts: p.count,
      tris: (g.index ? g.index.count : p.count) / 3,
      pos: positions.length,
      idx: indices.length,
    };
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      positions.push(v.x, v.y, v.z);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) indices.push(g.index.getX(i));
    else for (let i = 0; i < p.count; i++) indices.push(i);
    meshes.push(out);
  });

  const lights: LightOut[] = [];
  scene.traverse((o) => {
    const l = o as THREE.Light;
    if (!l.isLight) return;
    const role = (l.userData.bake ?? 'room') as BakeRole | 'live';
    if (role === 'live') return;
    const base = {
      role,
      color: [l.color.r, l.color.g, l.color.b] as [number, number, number],
      intensity: l.intensity,
      matrix: Array.from(l.matrixWorld.elements),
    };
    if ((l as THREE.RectAreaLight).isRectAreaLight) {
      const r = l as THREE.RectAreaLight;
      lights.push({ ...base, type: 'rect', width: r.width, height: r.height });
    } else if ((l as THREE.SpotLight).isSpotLight) {
      const s = l as THREE.SpotLight;
      s.target.updateMatrixWorld(true);
      const t = new THREE.Vector3().setFromMatrixPosition(s.target.matrixWorld);
      lights.push({ ...base, type: 'spot', target: [t.x, t.y, t.z], angle: s.angle, penumbra: s.penumbra });
    } else if ((l as THREE.PointLight).isPointLight) {
      lights.push({ ...base, type: 'point' });
    }
  });

  // One binary blob: positions (float32) then indices (uint32), both little-endian.
  const pos = new Float32Array(positions);
  const idx = new Uint32Array(indices);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength);

  let b64 = '';
  for (let i = 0; i < bin.length; i += 0x8000) b64 += String.fromCharCode(...bin.subarray(i, i + 0x8000));

  return {
    json: { version: 1, positions: pos.length, indices: idx.length, meshes, lights },
    bin: btoa(b64),
  };
}

/** Exposes the exporter to the bake script. */
export function register() {
  (window as unknown as Record<string, unknown>).__studioBake = () => {
    const h = (window as unknown as { __studioGL?: { scene: THREE.Scene } }).__studioGL;
    if (!h) throw new Error('scene not mounted');
    return exportScene(h.scene);
  };
}
