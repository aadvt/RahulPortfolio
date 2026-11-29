'use client';

/**
 * Phones don't get the desk monitor. At the Work stop Rahul sits on the edge
 * of the bed holding a phone sideways with the reel playing on it. The camera
 * comes in over his right shoulder, then pushes into the phone screen, and
 * the HUD asks you to turn your own phone to watch the film fullscreen.
 */

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { View } from './views';

const query = '(max-width: 650px), (pointer: coarse) and (max-width: 1050px)';

/** Centre of the phone screen, world space. */
export const PHONE_POSITION = [1.62, 0.91, 0.34] as const;
/** How far the screen is tipped back from upright, toward Rahul's face. */
export const PHONE_TILT = 0.9;
/** Screen size (landscape), metres. */
export const PHONE_SCREEN = [0.148, 0.066] as const;
export const BED_SEAT = { x: 1.64, z: -0.06, drop: 0.32 } as const;

/** Screen normal: up and back toward Rahul (he faces +Z). */
const NORMAL = [0, Math.sin(PHONE_TILT), -Math.cos(PHONE_TILT)] as const;

/** Over his right shoulder (his right is -X), looking down at the phone. */
export const SHOULDER_VIEW: View = {
  label: 'Work',
  position: [1.1, 1.62, -0.72],
  target: [PHONE_POSITION[0], PHONE_POSITION[1] + 0.02, PHONE_POSITION[2]],
  fov: 40,
};

/** Square on the phone screen, close enough that it fills a portrait frame. */
const SCREEN_DIST = 0.31;
export const SCREEN_VIEW: View = {
  label: 'Work',
  position: [
    PHONE_POSITION[0] + NORMAL[0] * SCREEN_DIST,
    PHONE_POSITION[1] + NORMAL[1] * SCREEN_DIST,
    PHONE_POSITION[2] + NORMAL[2] * SCREEN_DIST,
  ],
  target: [...PHONE_POSITION],
  fov: 26,
};

export function usesMobileFilm() {
  return typeof window !== 'undefined' && window.matchMedia(query).matches;
}

function subscribe(callback: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

export function useMobileFilm() {
  return useSyncExternalStore(subscribe, usesMobileFilm, () => false);
}

/** True once the camera has finished pushing into the phone screen. */
export const usePhoneFocus = create<{ focused: boolean }>(() => ({ focused: false }));
export const setPhoneFocus = (focused: boolean) => {
  if (usePhoneFocus.getState().focused !== focused) usePhoneFocus.setState({ focused });
};
