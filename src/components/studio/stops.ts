/**
 * The room as a portfolio, walked west to east along the north
 * wall. Each stop is a camera (views.ts), an object in the room that you can
 * click to get there, and a panel of real content.
 *
 * The stop is derived from the camera view rather than stored next to it, so
 * every existing path that moves the camera (the monitor, the badge, Esc, the
 * debug buttons) keeps the HUD in sync without knowing it exists.
 *
 * All of the copy below is lifted from the rest of the site — the home page,
 * the footer, the feedback section and the badge texture. Nothing is invented
 * here; add new projects to these arrays, not to the components.
 */

import { create } from 'zustand';
import { useStudioView, type ViewId } from './views';
import { MONITOR, BADGE, PHONE_REST, WARDROBE, ENVELOPE, HALF_D } from './spec';

export type StopId = 'home' | 'about' | 'work' | 'archive' | 'rack' | 'feedback' | 'contact';

export type Stop = {
  id: StopId;
  /** Two-digit scene number shown in the HUD. */
  code: string;
  /** One-word title, set in display type. */
  title: string;
  /** What the object in the room is, for the hover label. */
  object: string;
  view: ViewId;
  /** World point the focus light aims at and the hover label hangs from. */
  anchor: [number, number, number];
};

export const STOPS: Stop[] = [
  {
    id: 'home',
    code: '00',
    title: 'Studio',
    object: 'The room',
    view: 'hero',
    anchor: [0, 1.2, 0],
  },
  {
    id: 'about',
    code: '01',
    title: 'About',
    object: 'Studio ID',
    view: 'badge',
    anchor: [BADGE.x, BADGE.y, BADGE.z],
  },
  {
    id: 'work',
    code: '02',
    title: 'Work',
    object: 'Monitor',
    view: 'monitor',
    anchor: [MONITOR.x, MONITOR.y, MONITOR.z + MONITOR.face],
  },
  {
    id: 'archive',
    code: '03',
    title: 'Photos',
    object: 'Instant camera',
    view: 'archive',
    anchor: [-0.54, 2.02, -HALF_D + 0.6],
  },
  {
    id: 'feedback',
    code: '04',
    title: 'Notes',
    object: 'Desk phone',
    view: 'notes',
    anchor: [...PHONE_REST],
  },
  {
    id: 'rack',
    code: '05',
    title: 'Services',
    object: 'The rack',
    view: 'rack',
    anchor: [(WARDROBE.x0 + WARDROBE.x1) / 2, 1.4, -HALF_D + WARDROBE.depth * 0.5],
  },
  {
    id: 'contact',
    code: '06',
    title: 'Contact',
    object: 'Envelope',
    view: 'contact',
    anchor: [ENVELOPE.x, ENVELOPE.y, ENVELOPE.z],
  },
];

export const STOP_BY_ID = Object.fromEntries(STOPS.map((s) => [s.id, s])) as Record<StopId, Stop>;

const BY_VIEW = new Map<ViewId, StopId>(STOPS.map((s) => [s.view, s.id]));

/** The stop a camera view belongs to; the debug views count as the overview. */
export function stopForView(view: ViewId): StopId {
  return BY_VIEW.get(view) ?? 'home';
}

/** Current stop, derived from the camera. */
export function useStop(): Stop {
  const view = useStudioView((s) => s.view);
  return STOP_BY_ID[stopForView(view)];
}

export function goToStop(id: StopId) {
  const ui = useStudioUI.getState();
  if (ui.listOpen && !ui.failed) ui.setListOpen(false);
  if (ui.panelHidden) ui.setPanelHidden(false);
  useStudioView.getState().setView(STOP_BY_ID[id].view);
}

/** Step along the walk, wrapping at both ends. */
export function stepStop(delta: number) {
  const cur = stopForView(useStudioView.getState().view);
  const i = STOPS.findIndex((s) => s.id === cur);
  const next = STOPS[(i + delta + STOPS.length) % STOPS.length];
  goToStop(next.id);
}

/* ------------------------------------------------------------------ */
/* UI state that is not the camera                                     */
/* ------------------------------------------------------------------ */

type UI = {
  /** Content follows the camera's arrival, not the navigation selection. */
  presented: StopId | null;
  writing: boolean;
  service: number;
  /** The canvas has compiled and drawn its first frames. */
  sceneReady: boolean;
  /** The loader has lifted: the intro flight may start. */
  ready: boolean;
  /** WebGL failed; the room falls back to the text index. */
  failed: boolean;
  /** The intro flight has landed; hotspots and the HUD go live. */
  landed: boolean;
  /** Which object the pointer is over, for the in-scene label. */
  hover: StopId | null;
  /** The full-screen text index (also the accessible fallback). */
  listOpen: boolean;
  /** Panel collapsed by the user at the current stop. Reset on every move. */
  panelHidden: boolean;
  setSceneReady: () => void;
  setReady: () => void;
  setFailed: () => void;
  setLanded: () => void;
  setHover: (id: StopId | null) => void;
  setListOpen: (open: boolean) => void;
  setPanelHidden: (hidden: boolean) => void;
};

export const useStudioUI = create<UI>((set) => ({
  presented: null,
  writing: false,
  service: 0,
  sceneReady: false,
  ready: false,
  failed: false,
  landed: false,
  hover: null,
  listOpen: false,
  panelHidden: false,
  setSceneReady: () => set({ sceneReady: true }),
  setReady: () => set({ ready: true }),
  setFailed: () => set({ failed: true, listOpen: true }),
  setLanded: () => set({ landed: true }),
  setHover: (hover) => set({ hover }),
  setListOpen: (listOpen) => set({ listOpen }),
  setPanelHidden: (panelHidden) => set({ panelHidden }),
}));

// Arriving somewhere new always shows that stop's panel again.
useStudioView.subscribe((s, prev) => {
  if (s.view !== prev.view) useStudioUI.setState({ panelHidden: false, hover: null, presented: null });
});

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

export const PROFILE = {
  name: 'Rahul T D',
  handle: 'l1lRED',
  role: 'Filmmaker & Video Editor',
  since: '2024',
  status: 'Available for freelance & contract',
  email: 'Rahulcdf17@gmail.com',
  instagram: { handle: '@l1llred', url: 'https://www.instagram.com/l1llred' },
  portrait: '/images/IMG_5775.PNG',
};

export const SERVICES = [
  { title: 'Filming', points: ['On-location shoots and studio filming.'] },
  { title: 'Editing', points: ['Cuts, pacing, sound and colour.'] },
  { title: 'VFX', points: ['Compositing, tracking and cleanup.'] },
];

export const ARCHIVE = [
  '/images/Images_1/IMG_0227.JPG',
  '/images/Images_1/IMG_3035.jpg',
  '/images/Images_1/IMG_6195.PNG',
  '/images/Images_1/IMG_7011 (1).PNG',
  '/images/Images_1/IMG_7012.PNG',
  '/images/Images_1/IMG_7013.PNG',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.02 AM.jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.04 AM (1).jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.04 AM (2).jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.04 AM.jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.05 AM.jpeg',
  '/images/IMG_5775.PNG',
  '/images/IMG_6471.jpg',
];

export { reviews as FEEDBACK } from '../../../components/reviews';

// Dev-only handle for the offline render script and console debugging.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__studioUI = useStudioUI;
  (window as unknown as Record<string, unknown>).__studioView = useStudioView;
}
