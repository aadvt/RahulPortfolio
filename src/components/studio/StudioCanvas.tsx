'use client';

import * as THREE from 'three';
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import StudioScene from './StudioScene';
import CameraRig, { cameraBusy } from './CameraRig';
import Hotspots from './Hotspots';
import FocusLight from './FocusLight';
import { VIEWS } from './views';
import { useStudioUI } from './stops';
import { useMobileFilm, usePhoneFocus } from './mobileFilm';
import { applyLightmaps, useLightmaps } from './bake/lightmaps';
import AmbienceRig from './AmbienceRig';
import PhoneNotesAnchor from './PhoneNotesAnchor';
import { useLightbox } from './hud/Lightbox';

/**
 * Mounted inside the same Suspense boundary as the room, so it only starts
 * counting once every lazy piece has resolved. A few frames in, shaders are
 * compiled and the first image is on screen — that is when the loader is
 * allowed to lift (it then starts the intro flight).
 */
function ReadySignal() {
  const frames = useRef(0);
  const smooth = useRef(0);
  const t0 = useRef(performance.now());
  useFrame((_, dt) => {
    if (frames.current < 0) return;
    frames.current += 1;
    // First frames carry shader compiles and shadow-map allocation. Hand over
    // only once the loop has settled (a run of quick frames), or after a cap
    // so a slow device is never held on the leader forever.
    smooth.current = dt < 0.034 ? smooth.current + 1 : 0;
    const waited = performance.now() - t0.current;
    if ((frames.current > 8 && smooth.current >= 5) || waited > 5000) {
      frames.current = -1;
      useStudioUI.getState().setSceneReady();
    }
  });
  return null;
}

/**
 * Stops the render loop while the text index covers the screen — there is
 * nothing to see, and on a laptop the room is the difference between a quiet
 * fan and a loud one. Waits out the index's wipe before pausing, and resumes
 * the moment it starts to close.
 */
function PauseWhenCovered() {
  const setFrameloop = useThree((s) => s.setFrameloop);
  const indexOpen = useStudioUI((s) => s.listOpen);
  const mobileFilm = useMobileFilm();
  const phoneFocused = usePhoneFocus((s) => s.focused);
  const photoOpen = useLightbox(s => s.index !== null);
  const writing = useStudioUI(s => s.writing);
  const covered = indexOpen || photoOpen || writing || (mobileFilm && phoneFocused);
  useEffect(() => {
    if (!covered) {
      setFrameloop('always');
      return;
    }
    const t = window.setTimeout(() => setFrameloop('never'), 900);
    return () => window.clearTimeout(t);
  }, [covered, setFrameloop]);
  return null;
}

/**
 * Swaps the room onto its baked lightmaps. Sits after the room in the same
 * Suspense boundary, so its layout effect runs once every mesh exists and
 * before the first frame is drawn.
 */
function ApplyLightmaps() {
  const scene = useThree((s) => s.scene);
  useLayoutEffect(() => {
    if (useLightmaps.getState().status === 'baked') applyLightmaps(scene);
  }, [scene]);
  return null;
}

/** Phones and tablets: no post-processing; the browser multisamples instead. */
const coarse = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const screenDpr = () => (typeof window === 'undefined' ? 1 : window.devicePixelRatio);

/**
 * Pixel ratio that puts about a 1080p frame (1920 x 1080 pixels) on screen,
 * whatever the window size, without going over the screen's own density.
 * Never below 1: rendering under one pixel per CSS pixel and stretching it up
 * is what makes edges look blocky.
 */
const FULL_HD = 1920 * 1080;
const still = () => {
  if (typeof window === 'undefined') return 1;
  const fit = Math.sqrt(FULL_HD / (window.innerWidth * window.innerHeight));
  return Math.max(1, Math.min(screenDpr(), coarse() ? 1.75 : 2, fit));
};

/** Leave mobile GPUs headroom for camera moves, then sharpen the still. */
const ceiling = () => coarse() ? Math.min(1.25, still()) : still();

/**
 * Lowest pixel ratio the frame-rate monitor may drop to mid-flight. Held at 1
 * so the image is never upscaled, only short of the 1080p target.
 */
const FLOOR = 1;

/**
 * Renders at the 1080p target while the camera is at rest and at the
 * frame-rate-managed `moving` ratio while it travels. Going sharp waits out a
 * short beat so a quick pause mid-scroll doesn't flip the buffer back and forth.
 */
function Resolution({ moving }: { moving: number }) {
  const setDpr = useThree((s) => s.setDpr);
  const current = useRef(0);
  const restedAt = useRef(0);
  useFrame(() => {
    const now = performance.now();
    let want = moving;
    if (cameraBusy()) restedAt.current = 0;
    else {
      restedAt.current ||= now;
      if (now - restedAt.current > 250) want = still();
    }
    if (want !== current.current) {
      current.current = want;
      setDpr(want);
    }
  });
  return null;
}

export default function StudioCanvas({ messageAnchor }: { messageAnchor: RefObject<HTMLElement | null> }) {
  const [lite] = useState(coarse);
  const [dpr, setDpr] = useState<number>(ceiling);

  return (
    <Canvas
      shadows
      dpr={still()}
      camera={{ position: VIEWS.hero.position, fov: VIEWS.hero.fov, near: 0.05, far: 120 }}
      gl={{ antialias: lite, // phones have no composer, so let the browser multisample
         powerPreference: 'high-performance', stencil: false }}
      onCreated={({ gl, scene, camera }) => {
        gl.domElement.setAttribute('aria-hidden', 'true');
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.15;
        gl.shadowMap.type = THREE.PCFShadowMap;
        scene.background = new THREE.Color('#050506');
        // Dev-only handle for the lightmap export script (scripts/bake).
        if (process.env.NODE_ENV !== 'production') Object.assign(window, { __studioGL: { gl, scene, camera } });
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          console.error('[StudioRoom] WebGL context lost');
        });
      }}
      style={{ width: '100%', height: '100%', touchAction: 'none' }}
    >
      {/* Step the in-motion resolution down if the frame rate can't hold. */}
      <PerformanceMonitor
        onDecline={() => setDpr((d) => Math.max(FLOOR, d - 0.25))}
        onIncline={() => setDpr((d) => Math.min(ceiling(), d + 0.25))}
        flipflops={3}
        onFallback={() => setDpr(FLOOR)}
      />
      <PauseWhenCovered />
      <CameraRig />
      <PhoneNotesAnchor element={messageAnchor} />
      <Resolution moving={dpr} />
      <FocusLight />
      <AmbienceRig />
      <Suspense fallback={null}>
        <StudioScene />
        <ApplyLightmaps />
        <Hotspots />
        <ReadySignal />
      </Suspense>
      {!lite && <EffectComposer multisampling={4} enableNormalPass={false}>
        <Bloom mipmapBlur intensity={0.7} luminanceThreshold={0.82} luminanceSmoothing={0.28} radius={0.65} />
        <Vignette offset={0.26} darkness={0.72} />
      </EffectComposer>}
    </Canvas>
  );
}
