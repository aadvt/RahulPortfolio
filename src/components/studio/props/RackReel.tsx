'use client';

import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { MathUtils, Vector3, type Group } from 'three';
import { HALF_D, WARDROBE } from '../spec';
import { REELS } from '../media';
import { TOUR, REEL_STOP, REEL_CAMERA_HOLD, REEL_REWIND_END } from '../tour';
import styles from '../hud/studio.module.css';

const films = REELS.slice(1);
const SLOT_WIDTH = 0.38;
const SLOT_Y = -0.04;
const SLOT_FACE = 0.05;
const BODY_WIDTH = SLOT_WIDTH + 0.032;

export default function RackReel() {
  const strip = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const cartridge = useRef<Group>(null);
  const spool = useRef<Group>(null);
  const previous = useRef({ pull: -1, reveal: -1 });
  const edges = useRef({ left: new Vector3(), right: new Vector3() });
  useFrame(({ camera, size }) => {
    const offset = TOUR.p - REEL_STOP;
    const pull = offset <= 0
      ? MathUtils.smoothstep(offset, -0.88, -0.4)
      : 1 - MathUtils.smoothstep(offset, REEL_REWIND_END, REEL_CAMERA_HOLD);
    const reveal = offset <= 0
      ? MathUtils.smoothstep(offset, -0.4, 0)
      : 1 - MathUtils.smoothstep(offset, 0, REEL_REWIND_END);
    if (cartridge.current && pull !== previous.current.pull) {
      cartridge.current.position.set(0, 0.05 * Math.sin(Math.PI * pull) - 0.31 * pull, 1.02 * pull);
      previous.current.pull = pull;
    }
    if (reveal > 0 && cartridge.current && feed.current) {
      const { left, right } = edges.current;
      cartridge.current.localToWorld(left.set(-SLOT_WIDTH / 2, SLOT_Y, SLOT_FACE)).project(camera);
      cartridge.current.localToWorld(right.set(SLOT_WIDTH / 2, SLOT_Y, SLOT_FACE)).project(camera);
      const width = Math.min(size.width * 0.94, Math.round(Math.abs(right.x - left.x) * size.width / 2));
      const cssWidth = `${width}px`;
      if (feed.current.style.width !== cssWidth) feed.current.style.width = cssWidth;
    }
    if (!strip.current || reveal === previous.current.reveal) return;
    if (spool.current) spool.current.rotation.y = reveal * 4 * Math.PI;
    strip.current.style.transform = `translate3d(0, ${(reveal - 1) * 100}%, 0)`;
    strip.current.style.visibility = reveal > 0 ? 'visible' : 'hidden';
    if (strip.current.inert !== (reveal < 0.96)) strip.current.inert = reveal < 0.96;
    previous.current.reveal = reveal;
  });
  return (
    <group position={[-0.54, WARDROBE.topShelf + 0.09, -HALF_D + WARDROBE.depth - 0.08]}>
      <group ref={cartridge}>
      <group rotation={[0, 0, Math.PI / 2]}>
        <mesh castShadow><cylinderGeometry args={[0.052, 0.052, BODY_WIDTH, 32]} /><meshStandardMaterial color="#d39938" metalness={0.38} roughness={0.4} /></mesh>
        {[-1, 1].map(side => <mesh key={side} position={[0, side * BODY_WIDTH / 2, 0]}><cylinderGeometry args={[0.056, 0.056, 0.01, 32]} /><meshStandardMaterial color="#242321" /></mesh>)}
        <group ref={spool} position={[0, BODY_WIDTH / 2 + 0.009, 0]}>
          <mesh><cylinderGeometry args={[0.017, 0.017, 0.024, 12]} /><meshStandardMaterial color="#292827" /></mesh>
          <mesh position={[0, 0.013, 0]}><boxGeometry args={[0.027, 0.004, 0.004]} /><meshStandardMaterial color="#b6aa90" /></mesh>
        </group>
      </group>
      <mesh position={[0, SLOT_Y, SLOT_FACE - 0.012]}>
        <boxGeometry args={[SLOT_WIDTH, 0.013, 0.024]} />
        <meshStandardMaterial color="#201e1a" />
      </mesh>
      <Html position={[0, SLOT_Y, SLOT_FACE]} zIndexRange={[4,0]} style={{ pointerEvents: 'none' }}>
        <div ref={feed} className={styles.feedSlot}>
          <div ref={strip} className={styles.filmLeader}>
            {films.map(f => <a key={f.id} href={`https://vimeo.com/${f.id}`} target="_blank" rel="noreferrer" aria-label={`Watch ${f.client}: ${f.name}`}>
              <img src={`/studio/reel/${f.id}.webp`} alt="" decoding="async" /><span>{f.client}</span>
            </a>)}
          </div>
        </div>
      </Html>
      </group>
    </group>
  );
}
