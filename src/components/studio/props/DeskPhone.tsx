'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CanvasTexture, MathUtils, SRGBColorSpace, type Group, type MeshBasicMaterial } from 'three';
import { PHONE_RAISED, useMobileFilm } from '../mobileFilm';
import { PHONE_REST } from '../spec';
import { useMedia } from '../MediaProvider';
import { useMediaTextures } from '../useMediaTextures';
import { notesAtRest, TOUR, WORK_STOP } from '../tour';
import { usePhoneNotes } from '../phoneNotes';
import { prefersReducedMotion } from '../interact';

function messageScreen() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 280;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#19151b';
  ctx.fillRect(0, 0, 128, 280);
  ctx.fillStyle = '#e3142a';
  ctx.beginPath();
  ctx.roundRect(37, 98, 54, 54, 13);
  ctx.fill();
  ctx.fillStyle = '#f4f1ec';
  ctx.beginPath();
  ctx.roundRect(49, 114, 30, 20, 6);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(54, 132);
  ctx.lineTo(54, 139);
  ctx.lineTo(63, 132);
  ctx.fill();
  ctx.font = '600 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Messages', 64, 175);
  ctx.fillRect(45, 263, 38, 3);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function PhoneModel({ mobile, wake }: { mobile: boolean; wake: { current: number } }) {
  const { scene } = useGLTF('/studio/desk-phone.glb');
  const [poster] = useMediaTextures([useMedia().reels[0].poster]);
  poster.colorSpace = SRGBColorSpace;
  const messages = useMemo(messageScreen, []);
  const screen = useRef<MeshBasicMaterial>(null);
  useEffect(() => () => messages.dispose(), [messages]);
  useFrame((_, dt) => {
    const display = screen.current;
    if (!display) return;
    const lifting = mobile && Math.abs(TOUR.p - WORK_STOP) < 0.75;
    display.map = lifting ? poster : messages;
    const level = lifting ? 1 : wake.current > 0 ? 1.25 : 0.045;
    display.color.setScalar(MathUtils.damp(display.color.r, level, 13, dt));
  });
  return (
    <>
      <primitive object={scene} />
      <mesh position={[0, 0, 0.0041]}>
        <planeGeometry args={[0.063, 0.137]} />
        <meshBasicMaterial ref={screen} map={messages} color={[0.045, 0.045, 0.045]} toneMapped={false} />
      </mesh>
    </>
  );
}

export default function DeskPhone() {
  const phone = useRef<Group>(null);
  const elapsed = useRef(0);
  const lastNote = useRef(-1);
  const wake = useRef(0);
  const mobile = useMobileFilm();
  useFrame((_, dt) => {
    if (!phone.current) return;
    const note = notesAtRest() ? usePhoneNotes.getState().index : -1;
    elapsed.current = lastNote.current === note ? elapsed.current + dt : 0;
    lastNote.current = note;
    wake.current = note >= 0 ? 1 : 0;
    const pulse = elapsed.current / 0.18;
    const nudge = note >= 0 && pulse < 1 && !prefersReducedMotion()
      ? Math.sin(pulse * 5 * Math.PI) * (1 - pulse)
      : 0;
    const lift = mobile ? MathUtils.smoothstep(1 - Math.abs(TOUR.p - WORK_STOP), 0.48, 0.94) : 0;
    phone.current.position.set(
      PHONE_REST[0] + nudge * 0.002,
      MathUtils.lerp(PHONE_REST[1], PHONE_RAISED[1], lift),
      MathUtils.lerp(PHONE_REST[2], PHONE_RAISED[2], lift),
    );
    phone.current.rotation.set(-Math.PI / 2 * (1 - lift), -0.16 * (1 - lift), 0);
  });
  return (
    <group ref={phone} name="Desk phone" position={[...PHONE_REST]} rotation={[-Math.PI / 2, -0.16, 0]}
      userData={{ noBake: true }}>
      <Suspense fallback={null}><PhoneModel mobile={mobile} wake={wake} /></Suspense>
    </group>
  );
}
