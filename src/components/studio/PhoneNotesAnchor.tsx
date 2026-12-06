'use client';

import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import { PHONE_REST } from './spec';
import { notesAtRest } from './tour';

export default function PhoneNotesAnchor({ element }: { element: RefObject<HTMLElement | null> }) {
  const point = useRef(new Vector3());
  useFrame(({ camera, size }) => {
    const el = element.current;
    if (!el) return;
    const p = point.current;
    if (notesAtRest()) {
      camera.updateMatrixWorld();
      p.set(PHONE_REST[0], PHONE_REST[1] + 0.05, PHONE_REST[2] - 0.012).project(camera);
      if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1) {
        const x = Math.round((p.x + 1) * size.width / 2);
        const y = Math.round((1 - p.y) * size.height / 2);
        el.style.setProperty('--note-x', `${x}px`);
        el.style.setProperty('--note-y', `${y}px`);
        el.dataset.visible = 'true';
        return;
      }
    }
    delete el.dataset.visible;
  });
  return null;
}
