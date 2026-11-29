/**
 * The room's mood: the visitor's own clock outside the window, the main light
 * switch, and whether the room is making sound.
 *
 * Time comes from the visitor's local clock, so someone opening the portfolio
 * at 11pm finds the city lit up and at noon finds it in daylight. ?hour=13.5
 * overrides it for checking each phase.
 */

import { create } from 'zustand';

export type Phase = 'night' | 'dusk' | 'day';

type Ambience = {
  /** Local time, fractional hours (13.5 = 1:30pm). */
  hour: number;
  phase: Phase;
  /** The main switch: off leaves the neon, the screens and the city. */
  lightsOn: boolean;
  /** Sound starts muted — browsers require a gesture anyway. */
  muted: boolean;
  setHour: (hour: number) => void;
  toggleLights: () => void;
  setMuted: (muted: boolean) => void;
};

export function phaseOf(hour: number): Phase {
  if (hour >= 7 && hour < 17.5) return 'day';
  if ((hour >= 5 && hour < 7) || (hour >= 17.5 && hour < 21)) return 'dusk';
  return 'night';
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 0 at night, 1 in full daylight, easing through dawn and dusk. */
export function daylight(hour: number): number {
  return smooth(5, 8, hour) * (1 - smooth(16.5, 20, hour));
}

const SOUND_KEY = 'studio:sound';

function savedSound(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) === 'on';
  } catch {
    return false;
  }
}

export const useAmbience = create<Ambience>((set) => ({
  hour: 21,
  phase: 'night',
  lightsOn: true,
  muted: true,
  setHour: (hour) => set({ hour, phase: phaseOf(hour) }),
  toggleLights: () => set((s) => ({ lightsOn: !s.lightsOn })),
  setMuted: (muted) => {
    try {
      window.localStorage.setItem(SOUND_KEY, muted ? 'off' : 'on');
    } catch {
      /* private mode: the choice just isn't remembered */
    }
    set({ muted });
  },
}));

/** Starts following the clock. Returns a stop function. */
export function startClock(): () => void {
  const override = Number.parseFloat(new URLSearchParams(window.location.search).get('hour') ?? '');
  const read = () => {
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  };
  if (Number.isFinite(override)) {
    useAmbience.getState().setHour(((override % 24) + 24) % 24);
    return () => {};
  }
  useAmbience.getState().setHour(read());
  // Sound preference is remembered, but it can only actually start on a
  // gesture; the sound module waits for one.
  if (savedSound()) useAmbience.setState({ muted: false });
  const t = window.setInterval(() => useAmbience.getState().setHour(read()), 60_000);
  return () => window.clearInterval(t);
}

/** "11:42 pm" — for the HUD. */
export function clockLabel(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.floor((hour - h) * 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
