'use client';

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { View } from './views';
import { DESK, HALF_D } from './spec';

const query = '(max-width: 650px), (pointer: coarse) and (max-width: 1050px)';

export const PHONE_REST = [DESK.x1 - 0.19, DESK.top + 0.009, -HALF_D + 0.52] as const;
export const PHONE_RAISED = [PHONE_REST[0], DESK.top + 0.34, PHONE_REST[2] + 0.27] as const;

export const DESK_PHONE_VIEW: View = {
  label: 'Work',
  position: [PHONE_REST[0] + 0.22, DESK.top + 0.55, PHONE_REST[2] + 0.53],
  target: [PHONE_REST[0], DESK.top + 0.07, PHONE_REST[2]],
  fov: 41,
};

export const SCREEN_VIEW: View = {
  label: 'Work',
  position: [PHONE_RAISED[0], PHONE_RAISED[1] + 0.014, PHONE_RAISED[2] + 0.175],
  target: [...PHONE_RAISED],
  fov: 19,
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
