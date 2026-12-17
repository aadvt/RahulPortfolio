'use client';

/**
 * What makes the room clickable.
 *
 * Each stop gets an invisible hit volume wrapped around its object. They are
 * deliberately generous — a 7 cm ID card is impossible to tap on a phone, but
 * the chair back it hangs from is not. The volumes never draw (colorWrite and
 * depthWrite off) yet still take the raycast.
 */

import * as THREE from 'three';
import { useEffect, useMemo } from 'react';
import { Html } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { MONITOR as MON, BADGE, INSTANT_CAMERA, PHONE_REST, WARDROBE as WD, ENVELOPE as E, AVATAR, HALF_D } from './spec';
import { useAmbience } from './ambience';
import { useMobileFilm } from './mobileFilm';
import { STOP_BY_ID, goToStop, useStop, useStudioUI, type StopId } from './stops';
import styles from './hud/studio.module.css';

type Volume = { id: StopId; center: [number, number, number]; size: [number, number, number]; pin: [number, number, number] };

const VOLUMES: Volume[] = [
  {
    id: 'work',
    center: [MON.x, MON.y, MON.z + 0.02],
    size: [MON.width + 0.06, MON.height + 0.08, 0.1],
    pin: [MON.x, MON.y + MON.height / 2 + 0.1, MON.z + 0.05],
  },
  {
    id: 'about',
    center: [BADGE.x, BADGE.y + 0.02, BADGE.z],
    size: [0.2, 0.26, 0.14],
    pin: [BADGE.x, BADGE.y + 0.2, BADGE.z + 0.02],
  },
  {
    id: 'archive',
    center: [INSTANT_CAMERA[0], INSTANT_CAMERA[1] + 0.13, INSTANT_CAMERA[2]],
    size: [0.29, 0.25, 0.18],
    pin: [INSTANT_CAMERA[0], INSTANT_CAMERA[1] + 0.26, INSTANT_CAMERA[2]],
  },
  {
    id: 'rack',
    center: [(WD.x0 + WD.x1) / 2, WD.railY / 2, -HALF_D + WD.depth / 2],
    size: [WD.x1 - WD.x0, WD.railY, WD.depth + 0.02],
    pin: [(WD.x0 + WD.x1) / 2, WD.railY - 0.42, -HALF_D + WD.depth * 0.8],
  },
  {
    id: 'feedback',
    center: [...PHONE_REST],
    size: [0.14, 0.05, 0.19],
    pin: [PHONE_REST[0], PHONE_REST[1] + 0.12, PHONE_REST[2]],
  },
  {
    id: 'contact',
    center: [E.x, E.y, E.z],
    size: [E.width, 0.055, E.height],
    pin: [E.x, E.y + 0.12, E.z],
  },
];

/** One shared invisible material: takes rays, writes nothing. */
const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 });
const unit = new THREE.BoxGeometry(1, 1, 1);

function Volume({ v, active, live }: { v: Volume; active: boolean; live: boolean }) {
  const setHover = useStudioUI((s) => s.setHover);

  // A volume around the object you are already looking at would sit between
  // the camera and the thing itself (the monitor's player, the badge) and eat
  // its clicks, so it stands down while its stop is active.
  const raycast = useMemo(() => (active || !live ? () => null : THREE.Mesh.prototype.raycast), [active, live]);

  return (
    <mesh
      position={v.center}
      scale={v.size}
      geometry={unit}
      material={ghost}
      raycast={raycast}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        setHover(v.id);
      }}
      onPointerOut={() => {
        if (useStudioUI.getState().hover === v.id) setHover(null);
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        // Orbit drags end in a click too; only count a real tap.
        if (e.delta > 6) return;
        e.stopPropagation();
        setHover(null);
        goToStop(v.id);
      }}
    />
  );
}

function Pin({ v, highlighted }: { v: Volume; highlighted: boolean }) {
  const stop = STOP_BY_ID[v.id];
  return (
    <Html position={v.pin} center zIndexRange={highlighted ? [8, 8] : [4, 4]}>
      <button type="button" tabIndex={-1} className={styles.pin} data-highlighted={highlighted}
        aria-label={stop.title} title={stop.title}
        onPointerEnter={() => useStudioUI.getState().setHover(v.id)}
        onPointerLeave={() => useStudioUI.getState().setHover(null)}
        onClick={() => goToStop(v.id)}>
        <span>{stop.title}</span>
      </button>
    </Html>
  );
}

function Greeting() {
  const lights = useAmbience(s => s.lightsOn);
  return (
    <Html position={[AVATAR.x, 1.98 * AVATAR.scale, AVATAR.z]} zIndexRange={[3, 3]}>
      <div className={styles.greeting} data-lit={lights}>
        <button type="button" tabIndex={-1} onClick={() => goToStop('about')} aria-label="Meet Rahul">
          Hey, I'm <strong>Rahul</strong>
        </button>
        <svg aria-hidden viewBox="0 0 120 126" preserveAspectRatio="none">
          <path pathLength="1" d="M117 3C51 6 24 65 53 65C82 65 64 19 30 43Q1 64 9 121M1 108L9 122L20 108" />
        </svg>
      </div>
    </Html>
  );
}

export default function Hotspots() {
  const mobile = useMobileFilm();
  const stop = useStop();
  const hover = useStudioUI((s) => s.hover);
  const overview = useStudioUI(s => s.presented === 'home');
  const landed = useStudioUI((s) => s.landed);
  const listOpen = useStudioUI((s) => s.listOpen);

  // Pointer cursor for anything clickable.
  useEffect(() => {
    if (!hover || hover === stop.id) return;
    document.body.style.cursor = 'pointer';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hover, stop.id]);

  const live = landed && !listOpen;

  return (
    <group>
      {VOLUMES.map((v) => (
        <Volume key={v.id} v={v} active={v.id === stop.id} live={live} />
      ))}

      {live && overview && VOLUMES.map(v => <Pin key={v.id} v={v} highlighted={hover === v.id} />)}
      {live && overview && mobile && <Greeting />}
    </group>
  );
}
