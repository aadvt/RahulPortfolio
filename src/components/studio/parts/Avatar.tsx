'use client';

/**
 * Rahul, standing in his own room.
 *
 * The model (public/studio/avatar/rahul.glb) is a skinned sculpt in its rest
 * A-pose, rigged by scripts/avatar/rig_avatar.py. There are no animation
 * clips: every frame the skeleton is reset to rest and posed from scratch by
 * aiming bones at world-space directions, which keeps the code free of
 * per-bone axis conventions and lets the pose react to the room —
 *
 *  - idle: arms relaxed, breathing, a slow weight shift;
 *  - his head (and a little of his body) follows whatever you're looking at:
 *    you, from the overview; the object, at every stop;
 *  - arriving at a stop, he points at the thing it's about;
 *  - click him and he waves.
 *
 * Lighting: he moves, so he can't use the lightmap bake, and adding real-time
 * lights would put them in every shader in the room. Instead his material gets
 * its own environment map — a cube capture of the baked room from where he
 * stands, re-taken when the lights or the time of day change.
 */

import * as THREE from 'three';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, useGLTF } from '@react-three/drei';
import { AVATAR } from '../spec';
import { STOP_BY_ID, stopForView, useStudioUI, type StopId } from '../stops';
import { useStudioView } from '../views';
import { BED_SEAT, PHONE_POSITION, PHONE_TILT, useMobileFilm } from '../mobileFilm';
import { REELS } from '../media';
import { useMonitor } from '../monitor';
import { useAmbience } from '../ambience';
import { toy, prefersReducedMotion } from '../interact';
import { sfx } from '../sound';
import styles from '../hud/studio.module.css';

const URL = '/studio/avatar/rahul.glb';
useGLTF.preload(URL);

const BONES = [
  'Hips',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'UpperArm.L',
  'LowerArm.L',
  'Hand.L',
  'UpperArm.R',
  'LowerArm.R',
  'Hand.R',
  'UpperLeg.L', 'LowerLeg.L', 'Foot.L',
  'UpperLeg.R', 'LowerLeg.R', 'Foot.R',
] as const;
type BoneName = (typeof BONES)[number];

/** glTF loading strips '.' from node names; accept either spelling. */
function findBone(root: THREE.Object3D, name: string): THREE.Bone {
  const hit = root.getObjectByName(name) ?? root.getObjectByName(name.replace('.', ''));
  if (!hit) throw new Error(`[avatar] bone ${name} missing`);
  return hit as THREE.Bone;
}

/* ------------------------------------------------------------------ */
/* Posing helpers. All rotations are expressed in world space and      */
/* converted into the bone's local frame, so no bone axes are assumed.  */
/* ------------------------------------------------------------------ */

const _pq = new THREE.Quaternion();
const _local = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
const _id = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** Rotate a bone about its pivot by a world-space rotation. */
function rotateWorld(bone: THREE.Bone, dq: THREE.Quaternion) {
  bone.parent!.getWorldQuaternion(_pq);
  _local.copy(_pq).invert().multiply(dq).multiply(_pq);
  bone.quaternion.premultiply(_local);
  bone.updateMatrixWorld(true);
}

function turn(bone: THREE.Bone, axis: THREE.Vector3, angle: number) {
  rotateWorld(bone, _dq.setFromAxisAngle(axis, angle));
}

/** Swing a bone so the segment to its child points along `dir` (world), by `w`. */
function aim(bone: THREE.Bone, child: THREE.Object3D, dir: THREE.Vector3, w = 1) {
  if (w <= 0.001) return;
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  _b.sub(_a).normalize();
  _dq.setFromUnitVectors(_b, dir);
  if (w < 1) _dq.copy(_id).slerp(_dq, w);
  rotateWorld(bone, _dq);
}

const grip = {
  shoulder: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  wrist: new THREE.Vector3(),
  reach: new THREE.Vector3(),
  bend: new THREE.Vector3(),
  fingers: new THREE.Vector3(),
  handAxis: new THREE.Vector3(),
  handRotation: new THREE.Quaternion(),
};

/** Place the wrist at the phone and keep the elbow bent down and outward. */
function holdPhone(upper: THREE.Bone, lower: THREE.Bone, hand: THREE.Bone, phone: THREE.Group, side: number, weight: number) {
  const { shoulder, elbow, wrist, reach, bend, fingers, handAxis, handRotation } = grip;
  upper.getWorldPosition(shoulder);
  lower.getWorldPosition(elbow);
  hand.getWorldPosition(wrist);
  const upperLength = shoulder.distanceTo(elbow);
  const lowerLength = elbow.distanceTo(wrist);

  phone.localToWorld(wrist.set(-side * 0.135, -0.032, -0.016));
  reach.copy(wrist).sub(shoulder);
  const distance = THREE.MathUtils.clamp(reach.length(), Math.abs(upperLength - lowerLength) + 0.001, upperLength + lowerLength - 0.001);
  reach.normalize();

  // The elbow is on the circle where the shoulder and wrist reach spheres meet.
  const along = (upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * distance);
  bend.set(side * 0.45, -1, -0.15);
  bend.addScaledVector(reach, -bend.dot(reach)).normalize();
  elbow.copy(reach).multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
  aim(upper, lower, bend.copy(elbow).normalize(), weight);
  aim(lower, hand, reach.multiplyScalar(distance).sub(elbow).normalize(), weight);

  phone.localToWorld(fingers.set(-side * 0.053, 0.002, -0.004));
  hand.getWorldPosition(wrist);
  fingers.sub(wrist).normalize();
  handAxis.set(0, 1, 0).applyQuaternion(hand.getWorldQuaternion(handRotation));
  const rotation = _dq.setFromUnitVectors(handAxis, fingers);
  rotateWorld(hand, handRotation.identity().slerp(rotation, weight));
}

const smooth = (x: number) => x * x * (3 - 2 * x);
/** Rise over `rise`s, hold, fall over the last `fall`s of `total`. */
const envelope = (t: number, total: number, rise = 0.35, fall = 0.5) =>
  t < 0 || t > total ? 0 : smooth(Math.min(1, t / rise, (total - t) / fall));

const POINT_TIME = 2.6;
const WAVE_TIME = 2.4;
const UP = new THREE.Vector3(0, 1, 0);

/** Soft contact shadow under his feet — a texture, not a shadow pass. */
function useBlobTexture() {
  return useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
}

export default function Avatar() {
  const { scene: model } = useGLTF(URL);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const root = useRef<THREE.Group>(null);
  const openingTime = useRef(0);
  const phone = useRef<THREE.Group>(null);
  const mobileFilm = useMobileFilm();
  const track = useMonitor(s => s.track);
  const watchingPhone = useStudioView(s => s.view === 'monitor') && mobileFilm;
  const blob = useBlobTexture();
  const [hover, setHover] = useState(false);
  const [bubble, setBubble] = useState(false);
  const landed = useStudioUI((s) => s.landed);
  const [still] = useState(prefersReducedMotion);
  const listOpen = useStudioUI((s) => s.listOpen);

  /* ---- the model: its own material, no ray tests on the skinned mesh ---- */
  const { bones, rest, material } = useMemo(() => {
    // Fabric: almost no specular. At the default 4% the grazing edges caught
    // the neon in his environment capture and the bloom turned them to glitter.
    const material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      specularIntensity: 0.15,
      envMapIntensity: 2.2,
      emissive: new THREE.Color().setRGB(0.009, 0.008, 0.007),
      emissiveIntensity: 0,
    });
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.material = material;
      m.frustumCulled = false;
      m.raycast = () => {};
    });
    const bones = Object.fromEntries(BONES.map((n) => [n, findBone(model, n)])) as Record<BoneName, THREE.Bone>;
    const rest = BONES.map((n) => bones[n].quaternion.clone());
    return { bones, rest, material };
  }, [model]);

  /* ---- environment capture ---- */
  const capture = useMemo(() => {
    const rt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    const cam = new THREE.CubeCamera(0.05, 30, rt);
    return { rt, cam, pmrem: null as THREE.PMREMGenerator | null, env: null as THREE.WebGLRenderTarget | null };
  }, []);
  // Captures are requested by time: a few frames in, and after each mood change
  // has finished fading.
  const clock = useRef(0);
  const captureAt = useRef(0.6);
  useEffect(
    () =>
      useAmbience.subscribe((s, prev) => {
        if (s.lightsOn !== prev.lightsOn || s.phase !== prev.phase) captureAt.current = clock.current + 1.4;
      }),
    []
  );
  useEffect(
    () => () => {
      capture.rt.dispose();
      capture.env?.dispose();
      capture.pmrem?.dispose();
      material.dispose();
    },
    [capture, material]
  );

  /* ---- gestures ---- */
  const point = useRef<{ t: number; target: THREE.Vector3; side: 'L' | 'R' } | null>(null);
  const wave = useRef(-1);
  useEffect(
    () =>
      useStudioView.subscribe((s, prev) => {
        const id = stopForView(s.view);
        if (id === stopForView(prev.view) || id === 'home' || !useStudioUI.getState().landed) return;
        if (prefersReducedMotion()) return;
        const target = new THREE.Vector3(...STOP_BY_ID[id as StopId].anchor);
        // Point with the arm on the target's side of his body.
        const local = target.clone().sub(root.current!.position).applyAxisAngle(UP, -root.current!.rotation.y);
        point.current = { t: 0, target, side: local.x >= 0 ? 'L' : 'R' };
      }),
    []
  );

  const handlers = toy(
    () => {
      wave.current = 0;
      sfx.hi();
      setBubble(true);
      window.setTimeout(() => setBubble(false), 3600);
    },
    (on) => setHover(on)
  );

  /* ---- per-frame pose ---- */
  const look = useRef({ yaw: 0, pitch: 0, body: 0 });
  const tmp = useMemo(
    () => ({
      q: new THREE.Quaternion(),
      v: new THREE.Vector3(),
      head: new THREE.Vector3(),
      shoulder: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      fwd: new THREE.Vector3(),
      right: new THREE.Vector3(),
      axis: new THREE.Vector3(),
    }),
    []
  );

  useFrame((_, dtRaw) => {
    const g = root.current;
    if (!g) return;
    const dt = Math.min(dtRaw, 0.1);
    const t = (clock.current += dt);

    /* environment capture, on request */
    if (t >= captureAt.current) {
      captureAt.current = Infinity;
      g.visible = false;
      capture.cam.position.set(g.position.x, 1.2, g.position.z);
      capture.cam.updateMatrixWorld();
      capture.cam.update(gl, scene);
      g.visible = true;
      capture.pmrem ??= new THREE.PMREMGenerator(gl);
      const next = capture.pmrem.fromCubemap(capture.rt.texture);
      capture.env?.dispose();
      capture.env = next;
      const first = !material.envMap;
      material.envMap = next.texture;
      if (first) material.needsUpdate = true;
    }

    /* where to look: at you from the overview, at the object at a stop */
    const stop = stopForView(useStudioView.getState().view);
    const bedside = mobileFilm && (stop === 'work' || stop === 'home');
    if (bedside && landed) openingTime.current = Math.min(2.3, openingTime.current + dt * (stop === 'work' ? 1.75 : 1));
    if (bedside && stop === 'work' && !landed) openingTime.current = 2.3;
    material.emissiveIntensity = bedside ? 1 : 0;
    const sit = bedside ? (still ? 1 : THREE.MathUtils.smoothstep(openingTime.current, 0.55, 2.3)) : 0;
    const knee = sit * 1.5;
    g.position.set(
      bedside ? BED_SEAT.x : AVATAR.x,
      bedside ? -BED_SEAT.drop * (1 - Math.cos(knee)) / (1 - Math.cos(1.5)) : 0,
      bedside ? BED_SEAT.z + 0.4 * (1 - Math.sin(knee) / Math.sin(1.5)) : AVATAR.z,
    );
    if (phone.current) phone.current.visible = bedside && sit > 0.9;
    const target = stop === 'home' || hover ? camera.position : tmp.v.set(...STOP_BY_ID[stop].anchor);

    bones.Head.getWorldPosition(tmp.head);
    tmp.dir.copy(target).sub(tmp.head).applyAxisAngle(UP, -AVATAR.face);
    const yaw = THREE.MathUtils.clamp(Math.atan2(tmp.dir.x, tmp.dir.z), -1.9, 1.9);
    const pitch = THREE.MathUtils.clamp(Math.atan2(tmp.dir.y, Math.hypot(tmp.dir.x, tmp.dir.z)), -0.5, 0.45);
    const k = 1 - Math.exp(-dt * 3);
    const L = look.current;
    L.body += (THREE.MathUtils.clamp(yaw * 0.45, -0.7, 0.7) - L.body) * k * 0.6;
    L.yaw += (THREE.MathUtils.clamp(yaw - L.body, -1.0, 1.0) - L.yaw) * k;
    L.pitch += (pitch - L.pitch) * k;

    g.rotation.y = bedside ? 0 : AVATAR.face + L.body;
    g.updateMatrixWorld(true);

    /* rest pose, then layer on top of it */
    BONES.forEach((n, i) => bones[n].quaternion.copy(rest[i]));
    model.updateMatrixWorld(true);

    g.getWorldQuaternion(tmp.q);
    const fwd = tmp.fwd.set(0, 0, 1).applyQuaternion(tmp.q);
    const right = tmp.right.set(-1, 0, 0).applyQuaternion(tmp.q); // his right is -X
    const local = (x: number, y: number, z: number) => tmp.dir.set(x, y, z).normalize().applyQuaternion(tmp.q);

    if (bedside) {
      const heldPhone = phone.current;
      if (heldPhone) {
        tmp.v.set(...PHONE_POSITION);
        heldPhone.position.copy(g.worldToLocal(tmp.v));
        heldPhone.updateMatrixWorld(true);
      }
      for (const side of ['L', 'R'] as const) {
        const sign = side === 'L' ? 1 : -1;
        aim(bones[`UpperLeg.${side}`], bones[`LowerLeg.${side}`], local(sign * 0.12, -Math.cos(knee), Math.sin(knee)), Math.min(1, sit * 4));
        aim(bones[`LowerLeg.${side}`], bones[`Foot.${side}`], local(0, -1, 0.06));
        const upper = bones[`UpperArm.${side}`];
        const lower = bones[`LowerArm.${side}`];
        const hand = bones[`Hand.${side}`];
        aim(upper, lower, local(sign * 0.3, -1, 0.02));
        aim(lower, hand, local(sign * 0.16, -1, 0.2));
        const grasp = THREE.MathUtils.smoothstep(sit, 0.35, 0.95);
        if (heldPhone && grasp > 0) holdPhone(upper, lower, hand, heldPhone, sign, grasp);
      }
      turn(bones.Head, right, -0.38 * sit);
      return;
    }

    // weight shift and breathing
    const idle = still ? 0 : 1;
    turn(bones.Hips, fwd, Math.sin(t * 0.55) * 0.018 * idle);
    turn(bones.Spine, fwd, -Math.sin(t * 0.55) * 0.012 * idle);
    turn(bones.Chest, right, -Math.sin(t * 1.7) * 0.014 * idle);

    // arms relaxed out of the A-pose (not all the way: the sleeves are baggy)
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      aim(bones[`UpperArm.${side}`], bones[`LowerArm.${side}`], local(0.3 * s, -1, 0.02));
      aim(bones[`LowerArm.${side}`], bones[`Hand.${side}`], local(0.16 * s, -1, 0.2));
    }

    // pointing at the stop's object
    const p = point.current;
    if (p) {
      p.t += dt;
      const w = envelope(p.t, POINT_TIME, 0.45, 0.6);
      bones[`UpperArm.${p.side}`].getWorldPosition(tmp.shoulder);
      const d = tmp.v.copy(p.target).sub(tmp.shoulder).normalize();
      // a touch lower than dead-on reads as pointing, not saluting
      d.y -= 0.12;
      d.normalize();
      aim(bones[`UpperArm.${p.side}`], bones[`LowerArm.${p.side}`], d, w);
      aim(bones[`LowerArm.${p.side}`], bones[`Hand.${p.side}`], d, w);
      if (p.t > POINT_TIME) point.current = null;
    }

    // waving back
    if (wave.current >= 0) {
      wave.current += dt;
      const w = envelope(wave.current, WAVE_TIME, 0.3, 0.45);
      aim(bones['UpperArm.R'], bones['LowerArm.R'], local(-0.8, 0.45, 0.3), w);
      aim(bones['LowerArm.R'], bones['Hand.R'], local(-0.15 + Math.sin(wave.current * 9) * 0.4, 1, 0.12), w);
      if (wave.current > WAVE_TIME) wave.current = -1;
    }

    // head and neck share the look; pitch about the axis across his gaze
    turn(bones.Neck, UP, L.yaw * 0.4);
    turn(bones.Head, UP, L.yaw * 0.6);
    const gaze = tmp.v.set(0, 0, 1).applyQuaternion(tmp.q).applyAxisAngle(UP, L.yaw);
    tmp.axis.crossVectors(gaze, UP).normalize();
    turn(bones.Neck, tmp.axis, L.pitch * 0.35);
    turn(bones.Head, tmp.axis, L.pitch * 0.65);
  });

  const live = landed && !listOpen;
  const h = 1.9 * AVATAR.scale;

  return (
    <group ref={root} position={[AVATAR.x, 0, AVATAR.z]} rotation={[0, AVATAR.face, 0]} userData={{ noBake: true }}>
      <primitive object={model} scale={AVATAR.scale} />
      {/* Held sideways in both hands, screen tipped back toward his face. */}
      <group ref={phone} visible={false} rotation={[PHONE_TILT, Math.PI, 0]}>
        <mesh><boxGeometry args={[0.16, 0.078, 0.012]} /><meshStandardMaterial color="#252526" /></mesh>
        <mesh position={[0, 0, 0.007]}><planeGeometry args={[0.148, 0.066]} /><meshBasicMaterial color="#10100f" /></mesh>
        {watchingPhone && <Html transform center distanceFactor={1} position={[0, 0, 0.008]} scale={0.35} zIndexRange={[12, 11]} style={{ pointerEvents: 'none' }}>
          <div style={{ position: 'relative', width: 168, height: 75, overflow: 'hidden', borderRadius: 4, background: '#10100f' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={REELS[track].poster} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            {/* Rendered at 4x and scaled down so it stays sharp at full zoom. */}
            <iframe key={REELS[track].id} title={REELS[track].name} tabIndex={-1} aria-hidden="true"
              src={`https://player.vimeo.com/video/${REELS[track].id}?background=1&autoplay=1&loop=1&muted=1&dnt=1`}
              allow="autoplay"
              style={{ position: 'absolute', left: 0, top: -39 * 0.25, width: 672, height: 378, border: 0, transform: 'scale(0.25)', transformOrigin: '0 0' }} />
          </div>
        </Html>}
      </group>
      {/* contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0.02]} renderOrder={1}>
        <planeGeometry args={[0.95, 0.75]} />
        <meshBasicMaterial map={blob} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {/* what you actually click: a capsule, not 18k skinned vertices */}
      <mesh position={[0, h * 0.5, 0]} {...handlers}>
        <capsuleGeometry args={[0.26, h - 0.52, 4, 8]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} transparent opacity={0} />
      </mesh>
      {live && (hover || bubble) && (
        <Html position={[0, h + 0.14, 0]} center zIndexRange={[32, 0]} style={{ pointerEvents: 'none' }}>
          <div className={styles.tag}>
            <span className={styles.tagCode}>{bubble ? 'Hey' : 'Rahul'}</span>
            <span className={styles.tagTitle}>{bubble ? "I'm Rahul." : 'Say hi'}</span>
            <span className={styles.tagObject}>{bubble ? 'Click anything that glows' : 'click to wave'}</span>
          </div>
        </Html>
      )}
    </group>
  );
}
