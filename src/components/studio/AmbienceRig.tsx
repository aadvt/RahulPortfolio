'use client';

/**
 * Turns the ambience state (clock, light switch) into light levels, eased
 * every frame so the switch fades like a dimmer rather than a cut.
 *
 * It drives three things: the lightmap mix (or, without a bake, the real-time
 * lights by their bake group), the emitter materials registered in kit.tsx,
 * and the ambient fill. Nothing is ever added or hidden — only intensities
 * change — so the switch never costs a shader recompile.
 */

import * as THREE from 'three';
import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useAmbience, daylight } from './ambience';
import { LIGHTMAP, useLightmaps } from './bake/lightmaps';
import { EMITTERS, type EmitterRole } from './kit';

/** Levels with the main lights off. */
const OFF = { room: 0.05, roomGlow: 0.06, neon: 1.8, neonGlow: 1.35, ambient: 0.35 };
/** Daylight through the window: brighter and cooler than the city at night. */
const DAY_WINDOW = new THREE.Color(3.2, 3.6, 4.3);
const NIGHT_WINDOW = new THREE.Color(1, 1, 1);

type Tracked = { light: THREE.Light; base: number; group: 'room' | 'neon' | 'window' | 'ambient' };

export default function AmbienceRig() {
  const scene = useThree((s) => s.scene);
  const level = useRef({ room: 1, neon: 1, roomGlow: 1, neonGlow: 1, ambient: 1, day: 0 });
  const tracked = useRef<Tracked[]>([]);
  const lastGlow = useRef({ room: -1, neon: -1 });
  const frame = useRef(0);
  const windowColor = useRef(new THREE.Color());

  useFrame((_, dt) => {
    const { lightsOn, hour } = useAmbience.getState();
    const k = 1 - Math.exp(-dt * 4);
    const L = level.current;
    const ease = (key: keyof typeof L, target: number) => (L[key] += (target - L[key]) * k);
    ease('room', lightsOn ? 1 : OFF.room);
    ease('roomGlow', lightsOn ? 1 : OFF.roomGlow);
    ease('neon', lightsOn ? 1 : OFF.neon);
    ease('neonGlow', lightsOn ? 1 : OFF.neonGlow);
    ease('day', daylight(hour));
    ease('ambient', (lightsOn ? 1 : OFF.ambient) * (1 + 0.9 * L.day));
    windowColor.current.copy(NIGHT_WINDOW).lerp(DAY_WINDOW, L.day);

    // Baked: the mix weights.
    LIGHTMAP.room.value.setScalar(L.room);
    LIGHTMAP.neon.value.setScalar(L.neon);
    LIGHTMAP.window.value.copy(windowColor.current);

    // Emitters: only touch the materials when the level actually moves.
    const glows: [Exclude<EmitterRole, 'device'>, number][] = [
      ['room', L.roomGlow],
      ['neon', L.neonGlow],
    ];
    for (const [role, v] of glows) {
      if (Math.abs(v - lastGlow.current[role]) < 1e-3) continue;
      lastGlow.current[role] = v;
      for (const set of EMITTERS[role]) set(v);
    }

    // Lights left in the scene. Re-collected now and then: a fallback from
    // the bake to real-time lights adds them after mount.
    if (frame.current++ % 30 === 0) {
      const seen = new Set(tracked.current.map((t) => t.light));
      scene.traverse((o) => {
        const l = o as THREE.Light;
        if (!l.isLight || seen.has(l)) return;
        const tag = l.userData.bake as string | undefined;
        if (tag === 'live') return;
        const group =
          (l as THREE.AmbientLight).isAmbientLight || (l as THREE.HemisphereLight).isHemisphereLight
            ? 'ambient'
            : ((tag ?? 'room') as Tracked['group']);
        tracked.current.push({ light: l, base: l.intensity, group });
      });
      tracked.current = tracked.current.filter((t) => t.light.parent);
    }
    const baked = useLightmaps.getState().status === 'baked';
    const windowLevel = (windowColor.current.r + windowColor.current.g + windowColor.current.b) / 3;
    for (const t of tracked.current) {
      const f =
        t.group === 'ambient'
          ? L.ambient
          : baked
            ? 1
            : t.group === 'room'
              ? L.room
              : t.group === 'neon'
                ? L.neon
                : windowLevel;
      t.light.intensity = t.base * f;
    }
  });

  return null;
}
