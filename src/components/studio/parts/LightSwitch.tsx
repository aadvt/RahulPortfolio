'use client';

/**
 * The main light switch, on the west wall by the alcove. Flipping it drops
 * the room to its neon (ambience.ts); a pinprick locator LED stays lit so it
 * can be found again in the dark.
 */

import * as THREE from 'three';
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { HALF_W, SWITCH } from '../spec';
import { plain, glow, Panel } from '../kit';
import { useAmbience } from '../ambience';
import { toy } from '../interact';
import { sfx } from '../sound';

const ROCK = 0.22;

export default function LightSwitch() {
  const rocker = useRef<THREE.Group>(null);
  const handlers = toy(() => {
    useAmbience.getState().toggleLights();
    sfx.toggle();
  });

  useFrame((_, dt) => {
    const r = rocker.current;
    if (!r) return;
    const target = useAmbience.getState().lightsOn ? -ROCK : ROCK;
    r.rotation.x += (target - r.rotation.x) * (1 - Math.exp(-dt * 30));
  });

  return (
    <group name="toy:switch" position={[-HALF_W + 0.004, SWITCH.y, SWITCH.z]} rotation={[0, Math.PI / 2, 0]}>
      {/* a generous invisible pad, so the 3 cm rocker is easy to hit */}
      <mesh {...handlers} position={[0, 0, 0.03]}>
        <boxGeometry args={[0.16, 0.2, 0.06]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} transparent opacity={0} />
      </mesh>
      <Panel size={[0.086, 0.086, 0.008]} position={[0, 0, 0.004]} material={plain('#d9d5cd', 0.42)} radius={0.004} />
      <group ref={rocker} position={[0, 0, 0.01]} rotation={[-ROCK, 0, 0]}>
        <Panel size={[0.034, 0.05, 0.012]} material={plain('#ebe7df', 0.36)} radius={0.004} castShadow={false} />
      </group>
      <mesh position={[0, -0.031, 0.009]} material={glow('#ff8a3a', 1.6, 'device')}>
        <sphereGeometry args={[0.0022, 8, 6]} />
      </mesh>
    </group>
  );
}
