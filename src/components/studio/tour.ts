/**
 * Scroll walks the room. The wheel, a one-finger swipe or ↑ / ↓ move a single
 * progress value along the stops in order, and the
 * camera rig scrubs its flight path from it — so scrolling half-way leaves the
 * camera half-way between two stops, and letting go settles it on the nearer
 * one (biased towards the way you were going).
 *
 * The page itself never scrolls: the room is a fixed full-screen canvas, and
 * the side panel keeps its own scrolling. Scrolling inside the panel reads the
 * panel; once it hits the end, a fresh scroll carries on round the room.
 *
 * Progress lives in a plain mutable object rather than a store: the rig reads
 * it every frame and nothing should re-render when it changes.
 */

import { STOPS, useStudioUI, stopForView } from './stops';
import { useStudioView } from './views';
import { useLightbox } from './hud/Lightbox';
import { prefersReducedMotion } from './interact';
import { usePhoneFocus, usesMobileFilm } from './mobileFilm';
import { stepNote } from './phoneNotes';
import { useMonitor } from './monitor';

export const LAST = STOPS.length - 1;
export const WORK_STOP = STOPS.findIndex((stop) => stop.id === 'work');

export const TOUR = {
  /** Where the input wants the camera, in stops. */
  target: 0,
  /** Where the camera is along the path; eased towards target by the rig. */
  p: 0,
  /** The rig only scrubs while this is set; it clears it once settled. */
  moving: false,
  /** Set by the rig while a click-flight owns the camera. */
  flying: false,
};

/** Index of the stop a view belongs to, or -1 for the debug cameras. */
export function stopIndex(view = useStudioView.getState().view): number {
  return STOPS.findIndex((s) => s.view === view);
}

const PX_PER_STOP = 600; // wheel pixels for one stop
const SETTLE_AFTER = 140; // ms of quiet before snapping
const NUDGE = 0.105; // fraction of a stop that commits to the next one
const PANEL_GRACE = 350; // ms after a panel scroll before the room takes over

let dir = 0;
let settleTimer = 0;
let lastPanelScroll = -Infinity;
let lastStep = -Infinity;

function enabled() {
  const ui = useStudioUI.getState();
  const inPhoneFeed = usesMobileFilm() && usePhoneFocus.getState().focused;
  return ui.landed && !ui.listOpen && !ui.writing && !inPhoneFeed && useLightbox.getState().index === null && !TOUR.flying && stopIndex() >= 0;
}

export function notesAtRest() {
  return useStudioView.getState().view === 'notes' && enabled() && !TOUR.moving;
}

function settle() {
  if (!TOUR.moving || TOUR.flying) return;
  const t = TOUR.target;
  const s = dir > 0 ? Math.ceil(t - NUDGE) : dir < 0 ? Math.floor(t + NUDGE) : Math.round(t);
  TOUR.target = Math.min(LAST, Math.max(0, s));
  TOUR.moving = true;
}

/** Move along the walk by `d` stops (fractional while scrubbing). */
function scrub(d: number, origin: number) {
  if (!enabled() || d === 0) return;
  if (prefersReducedMotion()) {
    // No scrubbed flight: one gesture is one step, applied at once.
    const now = performance.now();
    if (now - lastStep < 600) return;
    lastStep = now;
    step(Math.sign(d));
    return;
  }
  if (!TOUR.moving) TOUR.p = TOUR.target = stopIndex();
  dir = Math.sign(d);
  const enteringPhone = origin === WORK_STOP - 1 && d > 0 && usesMobileFilm();
  const target = TOUR.target + d * (enteringPhone ? 0.75 : 1);
  // Bound the whole gesture, including momentum, to the neighbouring stops.
  TOUR.target = Math.min(LAST, origin + 1, Math.max(0, origin - 1, target));
  TOUR.moving = true;
  window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(settle, SETTLE_AFTER);
}

/** One whole stop, eased along the same path. */
export function step(d: number) {
  if (!enabled()) return;
  window.clearTimeout(settleTimer);
  const from = TOUR.moving ? Math.round(TOUR.target) : stopIndex();
  const to = Math.min(LAST, Math.max(0, from + d));
  if (prefersReducedMotion()) {
    useStudioView.getState().setView(STOPS[to].view);
    return;
  }
  if (!TOUR.moving) TOUR.p = from;
  TOUR.target = to;
  TOUR.moving = true;
}

/** Can `el` (or an ancestor below the HUD) scroll further in direction `dy`? */
function scrollerFor(target: EventTarget | null, dy: number): Element | null {
  for (let n = target instanceof Element ? target : null; n && n !== document.body; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) {
      const room = dy > 0 ? n.scrollHeight - n.clientHeight - n.scrollTop : n.scrollTop;
      if (room > 1) return n;
    }
  }
  return null;
}

function panelOwns(target: EventTarget | null, dy: number): boolean {
  const now = performance.now();
  if (scrollerFor(target, dy)) {
    lastPanelScroll = now;
    return true;
  }
  // The panel just hit its end: let that gesture's momentum die out first.
  return now - lastPanelScroll < PANEL_GRACE;
}

/** Wires wheel, touch and keys to the walk. Returns the cleanup. */
export function bindTourInput(): () => void {
  let wheel = { at: -Infinity, dir: 0, sent: false, distance: 0, origin: 0 };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return; // pinch-zoom on trackpads
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dy = e.deltaY * unit;
    if (!dy || Math.abs(dy) < Math.abs(e.deltaX * unit)) return;
    const now = performance.now();
    const dir = Math.sign(dy);
    if (now - wheel.at > 180 || dir !== wheel.dir) {
      wheel = { at: now, dir, sent: false, distance: 0, origin: stopIndex() };
    }
    wheel.at = now;
    if (wheel.sent || !enabled() || panelOwns(e.target, dy)) return;
    if (STOPS[wheel.origin]?.id === 'feedback') {
      wheel.distance += Math.abs(dy);
      if (wheel.distance >= 22 && notesAtRest()) {
        wheel.sent = true;
        if (!stepNote(dir)) step(dir);
      }
      return;
    }
    scrub(dy / PX_PER_STOP, wheel.origin);
  };

  let touch: { id: number; y: number; x: number; axis: 'y' | 'x' | null; panel: boolean; origin: number; sent: boolean } | null = null;
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1 || !enabled()) {
      touch = null;
      return;
    }
    const t = e.touches[0];
    touch = { id: t.identifier, x: t.clientX, y: t.clientY, axis: null, panel: false, origin: stopIndex(), sent: false };
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!touch || touch.panel) return;
    const t = Array.from(e.touches).find((x) => x.identifier === touch!.id);
    if (!t) return;
    const dx = t.clientX - touch.x;
    const dy = touch.y - t.clientY; // finger up = forward
    if (!touch.axis && Math.hypot(dx, dy) > 8) {
      touch.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
      touch.panel = touch.axis === 'y' && !!scrollerFor(e.target, dy);
    }
    if (touch.axis !== 'y' || touch.panel) return;
    if (STOPS[touch.origin]?.id === 'feedback') {
      if (!touch.sent && Math.abs(dy) >= 35 && notesAtRest()) {
        touch.sent = true;
        const dir = Math.sign(dy);
        if (!stepNote(dir)) step(dir);
      }
      return;
    }
    touch.x = t.clientX;
    touch.y = t.clientY;
    scrub(dy / (window.innerHeight * 0.55), touch.origin);
  };
  const onTouchEnd = () => (touch = null);

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const fwd = e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey);
    const back = e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey);
    if (!fwd && !back) return;
    if (useMonitor.getState().on && e.key.startsWith('Arrow')) return;
    // Space plays the reel while the player is up; focus on a button keeps it too.
    if (e.key === ' ' && (stopForView(useStudioView.getState().view) === 'work' || t?.tagName === 'BUTTON')) return;
    if (scrollerFor(document.activeElement, fwd ? 1 : -1)) return;
    if (!enabled()) return;
    e.preventDefault();
    if (notesAtRest() && stepNote(fwd ? 1 : -1)) return;
    step(fwd ? 1 : -1);
  };

  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('touchend', onTouchEnd);
  window.addEventListener('touchcancel', onTouchEnd);
  window.addEventListener('keydown', onKey);
  return () => {
    window.clearTimeout(settleTimer);
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
    window.removeEventListener('keydown', onKey);
  };
}
