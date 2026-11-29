'use client';

/**
 * Wraps a loose prop so a click bounces it: a few hops that lose height each
 * time, a quarter turn of spin, and a thud on every landing.
 */

import * as THREE from 'three';
import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { toy } from '../interact';
import { sfx } from '../sound';

const GRAVITY = 9.81;

export default function Hop({
  position,
  height = 0.09,
  children,
}: {
  position: [number, number, number];
  height?: number;
  children: ReactNode;
}) {
  const g = useRef<THREE.Group>(null);
  const velocity = useRef<number | null>(null);
  const handlers = toy(() => {
    if (velocity.current === null) velocity.current = Math.sqrt(2 * GRAVITY * height);
  });

  useFrame((_, dt) => {
    const object = g.current;
    if (!object || velocity.current === null) return;
    let remaining = Math.min(dt, 0.1);
    let speed = velocity.current;
    while (remaining > 0) {
      const step = Math.min(remaining, 1 / 120);
      remaining -= step;
      object.position.y += speed * step - 0.5 * GRAVITY * step * step;
      speed -= GRAVITY * step;
      object.rotation.y += 2 * step;
      if (object.position.y <= position[1] && speed < 0) {
        object.position.y = position[1];
        speed *= -0.42;
        sfx.bounce();
        if (speed < 0.14) {
          velocity.current = null;
          return;
        }
      }
    }
    velocity.current = speed;
  });

  return (
    <group ref={g} name="toy:hop" position={position} {...handlers}>
      {children}
    </group>
  );
}
