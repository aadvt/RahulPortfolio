/**
 * Scroll walks the room. The wheel, a one-finger swipe or ↑ / ↓ move a single
 * progress value along the stops in order (0 = overview … 5 = contact), and the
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

export const LAST = STOPS.length - 1;
export const WORK_STOP = STOPS.findIndex((stop) => stop.id === 'work');
const NOTES_STOP = STOPS.findIndex((stop) => stop.id === 'feedback');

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
const NUDGE = 0.15; // fraction of a stop that commits to the next one
const PANEL_GRACE = 350; // ms after a panel scroll before the room takes over

let dir = 0;
let settleTimer = 0;
let lastPanelScroll = 0;
let lastStep = 0;

function enabled() {
  const ui = useStudioUI.getState();
  const inPhoneFeed = usesMobileFilm() && usePhoneFocus.getState().focused;
  return ui.landed && !ui.listOpen && !inPhoneFeed && useLightbox.getState().index === null && !TOUR.flying && stopIndex() >= 0;
}

export function notesAtRest() {
  return useStudioView.getState().view === 'notes' && enabled() && !TOUR.moving;
}

function settle() {
  if (!enabled()) return;
  const t = TOUR.target;
  const s = dir > 0 ? Math.ceil(t - NUDGE) : dir < 0 ? Math.floor(t + NUDGE) : Math.round(t);
  TOUR.target = Math.min(LAST, Math.max(0, s));
  TOUR.moving = true;
}

/** Move along the walk by `d` stops (fractional while scrubbing). */
export function scrub(d: number) {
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
  const approachingWork = d > 0 && TOUR.p < WORK_STOP && usesMobileFilm();
  const enteringPhone = approachingWork && TOUR.p >= WORK_STOP - 1;
  const limit = enteringPhone ? WORK_STOP : approachingWork ? WORK_STOP - 1 : d > 0 && TOUR.p < NOTES_STOP ? NOTES_STOP : LAST;
  TOUR.target = Math.min(limit, Math.max(0, TOUR.target + d * (enteringPhone ? 0.65 : 1)));
  TOUR.moving = true;
  window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(settle, SETTLE_AFTER);
}

/** One whole stop, eased along the same path. */
export function step(d: number) {
  if (!enabled()) return;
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
  let noteWheel = { at: -Infinity, dir: 0, sent: false, distance: 0 };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return; // pinch-zoom on trackpads
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dy = e.deltaY * unit;
    if (!dy || Math.abs(dy) < Math.abs(e.deltaX * unit)) return;
    if (notesAtRest()) {
      const now = performance.now();
      const dir = Math.sign(dy);
      // Keep a trackpad's momentum in the same gesture, including after the final message.
      if (now - noteWheel.at > 180 || dir !== noteWheel.dir) {
        noteWheel = { at: now, dir, sent: false, distance: 0 };
      }
      noteWheel.at = now;
      noteWheel.distance += Math.abs(dy);
      if (!noteWheel.sent && noteWheel.distance >= 22) {
        noteWheel.sent = true;
        if (!stepNote(dir)) step(dir);
      }
      return;
    } else {
      noteWheel.at = -Infinity;
    }
    if (panelOwns(e.target, dy)) return;
    scrub(dy / PX_PER_STOP);
  };

  let touch: { id: number; y: number; x: number; axis: 'y' | 'x' | null; panel: boolean; notes: boolean; sent: boolean } | null = null;
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) {
      touch = null;
      return;
    }
    const t = e.touches[0];
    touch = { id: t.identifier, x: t.clientX, y: t.clientY, axis: null, panel: false, notes: false, sent: false };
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
      touch.notes = touch.axis === 'y' && notesAtRest();
    }
    if (touch.axis !== 'y' || touch.panel) return;
    if (touch.notes) {
      if (!touch.sent && Math.abs(dy) >= 35) {
        touch.sent = true;
        const dir = Math.sign(dy);
        if (!stepNote(dir)) step(dir);
      }
      return;
    }
    touch.x = t.clientX;
    touch.y = t.clientY;
    scrub(dy / (window.innerHeight * 0.55));
  };
  const onTouchEnd = () => (touch = null);

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const fwd = e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey);
    const back = e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey);
    if (!fwd && !back) return;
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
