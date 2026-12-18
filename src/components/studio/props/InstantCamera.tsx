'use client';

import { Suspense, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useMediaTextures } from '../useMediaTextures';
import { MathUtils, SRGBColorSpace, type Group } from 'three';
import { Panel, plain } from '../kit';
import { INSTANT_CAMERA } from '../spec';
import { useMedia } from '../MediaProvider';
import { useLightbox } from '../hud/Lightbox';
import { goToStop, useStudioUI } from '../stops';
import { useStudioView } from '../views';
import { TOUR } from '../tour';
import { prefersReducedMotion } from '../interact';


const interval = 1.65;
const printWidth = 0.14;
const printLength = 0.17;
const shell = plain('#ded7bf', 0.72);
const trim = plain('#282827', 0.87);
const paper = plain('#eee8d9', 0.88);
const rim = plain('#646966', 0.33, 0.65);

function Prints() {
  const { prints: photos } = useMedia();
  const textures = useMediaTextures(photos.map(photo => photo.thumbnail));
  const prints = useRef<(Group | null)[]>([]);
  const elapsed = useRef(0);
  const active = useRef(false);

  useFrame((_, dt) => {
    const ui = useStudioUI.getState();
    const atCamera = useStudioView.getState().view === 'archive';
    if (!atCamera && !active.current) return;
    const before = elapsed.current;
    if (!atCamera) elapsed.current = 0;
    else if (!TOUR.moving && !TOUR.flying && ui.landed && !ui.listOpen && useLightbox.getState().index === null) {
      elapsed.current = prefersReducedMotion() ? photos.length * interval
        : Math.min(photos.length * interval, before + Math.min(dt, 0.1));
    }
    if (before === elapsed.current && active.current === atCamera) return;
    active.current = atCamera;
    const latest = Math.max(0, Math.floor((elapsed.current - 0.15) / interval));
    if (latest !== useLightbox.getState().latest) useLightbox.setState({ latest });

    prints.current.forEach((print, index) => {
      if (!print) return;
      const time = elapsed.current - 0.15 - index * interval;
      print.visible = time > 0;
      if (!print.visible) return;
      // Half a second through the rollers, then free fall toward the tray.
      const feed = MathUtils.clamp(time / 0.46, 0, 1);
      const drop = MathUtils.clamp((time - 0.46) / 0.4, 0, 1);
      const fall = drop * drop;
      const angle = [0.07, -0.11, 0.13, -0.05, 0.035][index];
      print.position.set(
        angle * 0.14 * drop,
        MathUtils.lerp(0.087, 0.025 + index * 0.0017, fall),
        MathUtils.lerp(0.008, 0.157, feed) + 0.074 * drop,
      );
      print.rotation.set(0.33 * Math.sin(Math.PI * drop), angle * drop, 0.05 * Math.sin(Math.PI * drop));
    });
  });

  return textures.map((texture, index) => {
    texture.colorSpace = SRGBColorSpace;
    const image = texture.image as HTMLImageElement;
    const ratio = image.naturalWidth / image.naturalHeight;
    const width = Math.min(0.12, 0.127 * ratio);
    const height = width / ratio;
    return (
      <group key={photos[index].id} ref={node => { prints.current[index] = node; }} visible={false}>
        <mesh material={paper}><boxGeometry args={[printWidth, 0.0014, printLength]} /></mesh>
        <mesh position={[0, 0.0008, -0.007]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[width, height]} />
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
      </group>
    );
  });
}

export default function InstantCamera() {
  return (
    <group name="Instant photo camera" position={[...INSTANT_CAMERA]} userData={{ noBake: true }}
      onClick={event => {
        event.stopPropagation();
        if (event.delta > 6) return;
        if (useStudioUI.getState().presented === 'archive') {
          const gallery = useLightbox.getState();
          gallery.open(gallery.latest);
        } else goToStop('archive');
      }}>
      <Panel size={[0.27, 0.205, 0.158]} position={[0, 0.122, 0]} material={shell} radius={0.016} />
      <Panel size={[0.252, 0.094, 0.012]} position={[0, 0.15, 0.079]} material={trim} radius={0.005} />
      <group position={[0.002, 0.148, 0.085]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh material={trim}><cylinderGeometry args={[0.053, 0.057, 0.032, 32]} /></mesh>
        <mesh material={rim} position={[0, -0.02, 0]}><cylinderGeometry args={[0.042, 0.046, 0.014, 32]} /></mesh>
        <mesh position={[0, -0.0275, 0]}>
          <cylinderGeometry args={[0.033, 0.036, 0.003, 24]} />
          <meshStandardMaterial color="#182b32" roughness={0.15} metalness={0.58} />
        </mesh>
      </group>
      <Panel size={[0.054, 0.024, 0.01]} position={[0.086, 0.201, 0.079]} material={paper} />
      <Panel size={[0.03, 0.019, 0.011]} position={[-0.085, 0.2, 0.079]} material={trim} />
      <mesh position={[-0.084, 0.145, 0.088]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.011, 0.011, 0.009, 16]} />
        <meshStandardMaterial color="#ad3028" roughness={0.56} />
      </mesh>
      <Panel size={[0.171, 0.012, 0.012]} position={[0, 0.087, 0.081]} material={trim} />
      <Panel size={[0.255, 0.022, 0.32]} position={[0, 0.012, 0.15]} material={trim} />
      <Suspense fallback={null}><Prints /></Suspense>
    </group>
  );
}
