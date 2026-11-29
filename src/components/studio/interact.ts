/**
 * Pointer handlers for the props you can play with (the switch, the deck, the
 * ball, the neon). Separate from the portfolio hotspots: these do something in
 * the room and keep the camera where it is.
 */

import type { ThreeEvent } from '@react-three/fiber';
import { useStudioUI } from './stops';
import { sfx } from './sound';

/** Motion nobody asked for (idle sway, gestures) stays still under this. */
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ready = () => {
  const ui = useStudioUI.getState();
  return ui.landed && !ui.listOpen;
};

/** Toys under the pointer. Moving from one to the next can deliver the new
 *  one's "over" before the old one's "out", so the cursor follows the set. */
const hovered = new Set<object>();
const syncCursor = () => (document.body.style.cursor = hovered.size ? 'pointer' : '');

export function toy(onPlay: () => void, onHover?: (on: boolean) => void) {
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      if (!ready()) return;
      e.stopPropagation();
      hovered.add(e.eventObject);
      syncCursor();
      sfx.hover();
      onHover?.(true);
    },
    onPointerOut: (e: ThreeEvent<PointerEvent>) => {
      hovered.delete(e.eventObject);
      syncCursor();
      onHover?.(false);
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      // Orbit drags end in a click too; only count a real tap.
      if (!ready() || e.delta > 6) return;
      e.stopPropagation();
      onPlay();
    },
  };
}
