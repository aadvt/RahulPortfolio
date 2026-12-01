'use client';

import { Suspense, useRef } from 'react';
import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { MathUtils, SRGBColorSpace, type Group } from 'three';
import { PHONE_RAISED, PHONE_REST } from '../mobileFilm';
import { REELS } from '../media';
import { goToStop } from '../stops';
import { TOUR, WORK_STOP } from '../tour';

function PhoneModel() {
  const { scene } = useGLTF('/studio/desk-phone.glb');
  const poster = useTexture(REELS[0].poster);
  poster.colorSpace = SRGBColorSpace;
  return (
    <>
      <primitive object={scene} />
      <mesh position={[0, 0, 0.0041]}>
        <planeGeometry args={[0.063, 0.137]} />
        <meshBasicMaterial map={poster} toneMapped={false} />
      </mesh>
    </>
  );
}

export default function DeskPhone() {
  const phone = useRef<Group>(null);
  useFrame(() => {
    if (!phone.current) return;
    const lift = MathUtils.smoothstep(1 - Math.abs(TOUR.p - WORK_STOP), 0.48, 0.94);
    phone.current.position.set(
      PHONE_REST[0],
      MathUtils.lerp(PHONE_REST[1], PHONE_RAISED[1], lift),
      MathUtils.lerp(PHONE_REST[2], PHONE_RAISED[2], lift),
    );
    phone.current.rotation.set(-Math.PI / 2 * (1 - lift), -0.16 * (1 - lift), 0);
  });
  return (
    <group ref={phone} name="Desk phone" position={[...PHONE_REST]} rotation={[-Math.PI / 2, -0.16, 0]}
      userData={{ noBake: true }} onClick={event => { event.stopPropagation(); goToStop('work'); }}>
      <Suspense fallback={null}><PhoneModel /></Suspense>
    </group>
  );
}
