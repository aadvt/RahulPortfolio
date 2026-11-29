'use client';

import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { MathUtils, type Group } from 'three';
import { HALF_D, WARDROBE } from '../spec';
import { REELS } from '../media';
import { TOUR, REEL_STOP, REEL_CAMERA_HOLD, REEL_REWIND_END } from '../tour';
import styles from '../hud/studio.module.css';

export default function RackReel() {
  const strip = useRef<HTMLDivElement>(null);
  const cartridge = useRef<Group>(null);
  const spool = useRef<Group>(null);
  const films = REELS.slice(1);
  useFrame(() => {
    const offset = TOUR.p - REEL_STOP;
    const pull = offset <= 0
      ? MathUtils.smoothstep(offset, -0.88, -0.4)
      : 1 - MathUtils.smoothstep(offset, REEL_REWIND_END, REEL_CAMERA_HOLD);
    const reveal = offset <= 0
      ? MathUtils.smoothstep(offset, -0.4, 0)
      : 1 - MathUtils.smoothstep(offset, 0, REEL_REWIND_END);
    if (cartridge.current) cartridge.current.position.set(0, 0.05 * Math.sin(Math.PI * pull) - 0.31 * pull, 1.02 * pull);
    if (spool.current) spool.current.rotation.y = reveal * 4 * Math.PI;
    if (!strip.current) return;
    strip.current.style.transform = `translateY(${(reveal - 1) * 100}%)`;
    strip.current.inert = reveal < 0.96;
  });
  return (
    <group position={[-0.54, WARDROBE.topShelf + 0.09, -HALF_D + WARDROBE.depth - 0.08]}>
      <group ref={cartridge}>
      <group rotation={[0, 0, Math.PI / 2]}>
        <mesh castShadow><cylinderGeometry args={[0.048, 0.048, 0.21, 32]} /><meshStandardMaterial color="#d39938" metalness={0.38} roughness={0.4} /></mesh>
        {[-0.106, 0.106].map(y => <mesh key={y} position={[0,y,0]}><cylinderGeometry args={[0.052,0.052,0.01,32]} /><meshStandardMaterial color="#242321" /></mesh>)}
        <group ref={spool} position={[0, 0.115, 0]}>
          <mesh><cylinderGeometry args={[0.017, 0.017, 0.024, 12]} /><meshStandardMaterial color="#292827" /></mesh>
          <mesh position={[0, 0.013, 0]}><boxGeometry args={[0.027, 0.004, 0.004]} /><meshStandardMaterial color="#b6aa90" /></mesh>
        </group>
      </group>
      <mesh position={[0, -0.036, 0.036]}>
        <boxGeometry args={[0.21, 0.013, 0.024]} />
        <meshStandardMaterial color="#201e1a" />
      </mesh>
      <Html position={[0,-0.04,0.047]} zIndexRange={[4,0]} style={{ pointerEvents: 'none' }}>
        <div className={styles.feedSlot}>
          <div ref={strip} className={styles.filmLeader}>
            {films.map(f => <a key={f.id} href={`https://vimeo.com/${f.id}`} target="_blank" rel="noreferrer" aria-label={`Watch ${f.client}: ${f.name}`}>
              <img src={f.poster} alt="" /><span>{f.client}</span>
            </a>)}
          </div>
        </div>
      </Html>
      </group>
    </group>
  );
}
