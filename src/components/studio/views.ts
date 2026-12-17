/**
 * Named cameras. The first seven reproduce the panels of the reference sheet
 * (images/complete_room.png) one-for-one, so the build can be compared against
 * it panel by panel.
 */

import { create } from 'zustand';
import { HALF_W, HALF_D, MONITOR, BADGE, BADGE_NORMAL, INSTANT_CAMERA, PHONE_REST, ENVELOPE as E } from './spec';

export type ViewId =
  | 'hero'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'desk'
  | 'monitor'
  | 'badge'
  | 'bed'
  | 'bath'
  | 'archive'
  | 'rack'
  | 'notes'
  | 'contact';

export type View = { label: string; position: [number, number, number]; target: [number, number, number]; fov?: number };

const EYE = 1.6;
const [PX, PY, PZ] = PHONE_REST;

export const MOBILE_STUDIO_VIEW: View = {
  label: 'Studio',
  position: [HALF_W - 0.16, 1.94, HALF_D - 0.12],
  target: [-0.12, 0.85, -1],
  fov: 68,
};

export const MOBILE_NOTES_VIEW: View = {
  label: 'Client notes',
  position: [PX + 0.06, PY + 0.33, PZ + 0.26],
  target: [PX, PY + 0.12, PZ - 0.064],
  fov: 34,
};

export const VIEWS: Record<ViewId, View> = {
  // Inside the room, in the south-east corner, looking across it: the north wall
  // (desk, wardrobe, window), the bed and the bathroom alcove all in one frame.
  hero: { label: 'Hero', position: [HALF_W - 0.28, 2.0, HALF_D - 0.28], target: [0.1, 0.85, -1.0], fov: 68 },
  front: { label: 'Front', position: [0, EYE, HALF_D - 0.2], target: [0, EYE - 0.1, -HALF_D], fov: 74 },
  back: { label: 'Back', position: [-0.9, EYE, -HALF_D + 0.5], target: [-2.6, EYE - 0.1, HALF_D], fov: 66 },
  left: { label: 'Left', position: [HALF_W - 0.45, EYE, 0.5], target: [-HALF_W, EYE - 0.15, -0.2], fov: 72 },
  right: { label: 'Right', position: [-HALF_W + 0.45, EYE, -0.1], target: [HALF_W, EYE - 0.15, -0.6], fov: 72 },
  top: { label: 'Plan', position: [0, 9.6, 0.02], target: [0, 0, 0], fov: 40 },
  desk: { label: 'Desk', position: [-1.3, 1.45, 0.3], target: [-2.2, 1.15, -2.2], fov: 55 },
  /**
   * Square on the ultrawide, from just above and behind the chair back — any
   * lower and the backrest cuts across the bottom third of the panel. The fov
   * is chosen so the glass fills ~80% of the frame width at 16:9.
   */
  monitor: {
    label: 'Monitor',
    position: [MONITOR.x, MONITOR.y + 0.175, MONITOR.z + 1.39],
    target: [MONITOR.x, MONITOR.y - 0.025, MONITOR.z + MONITOR.face],
    fov: 26,
  },
  /**
   * Square on the ID card, backed off along its own normal with a little lift
   * so the line of sight passes over the seat cushion rather than through it.
   * A 24° lens at 380 mm puts the 108 mm card across ~67% of frame height —
   * readable, with the lanyard clip still in shot for context.
   */
  badge: {
    label: 'About',
    position: [
      BADGE.x + BADGE_NORMAL[0] * 0.38,
      BADGE.y + BADGE_NORMAL[1] * 0.38 + 0.05,
      BADGE.z + BADGE_NORMAL[2] * 0.38,
    ],
    target: [BADGE.x, BADGE.y, BADGE.z],
    fov: 24,
  },
  bed: { label: 'Bed', position: [0.1, 1.95, 1.6], target: [2.5, 0.85, -1.5], fov: 55 },
  bath: { label: 'Bath', position: [-1.1, 1.5, -0.1], target: [-HALF_W - 0.74, 1.3, -0.4], fov: 52 },

  /* ---- portfolio stops (see stops.ts) ---- */
  /** The spray tag over the desk, with the monitor and lamp in the bottom of frame for context. */
  archive: {
    label: 'Instant camera',
    position: [INSTANT_CAMERA[0] + 0.17, INSTANT_CAMERA[1] + 0.47, INSTANT_CAMERA[2] + 0.68],
    target: [INSTANT_CAMERA[0], INSTANT_CAMERA[1] + 0.095, INSTANT_CAMERA[2] + 0.12],
    fov: 39,
  },
  /** Straight down the wardrobe bay, low enough that the rail sits in the upper third. */
  rack: { label: 'Rack', position: [-0.5, 1.42, 1.05], target: [-0.54, 1.3, -HALF_D], fov: 47 },
  notes: {
    label: 'Client notes',
    position: [PX + 0.115, PY + 0.43, PZ + 0.35],
    target: [PX, PY + 0.104, PZ - 0.038],
    fov: 43,
  },
  contact: {
    label: 'Letter',
    position: [E.x, E.y + 0.57, E.z + 0.11],
    target: [E.x, E.y, E.z - 0.032],
    fov: 48,
  },
};

/** Reference-sheet cameras. Only offered in the HUD with ?debug in the URL. */
export const DEBUG_VIEWS: ViewId[] = [
  'hero',
  'front',
  'back',
  'left',
  'right',
  'top',
  'desk',
  'monitor',
  'badge',
  'bed',
  'bath',
];

type Store = { view: ViewId; setView: (v: ViewId) => void };

export const useStudioView = create<Store>((set) => ({
  view: 'hero',
  setView: (view) => set({ view }),
}));
