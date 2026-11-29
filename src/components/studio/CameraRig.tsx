'use client';

/**
 * Drives the camera between named views and owns the orbit controls.
 *
 * Every move is a single tween of one progress value rather than three
 * independent tweens on position / target / fov. That gives us:
 *  - one thing to kill when the user clicks again mid-flight (no tweens
 *    fighting each other over the same vector),
 *  - an arc: long moves lift off the floor plane and come back down, the way a
 *    camera operator would boom over furniture instead of sliding through it,
 *  - duration that scales with distance, so a hop from the monitor to the badge
 *    is quick and a flight across the room takes its time.
 *
 * Also here: the intro flight in from outside the diorama, a slow idle sway on
 * the overview so the hero never looks like a still, portrait-aware framing,
 * and a projection offset that keeps the subject clear of the content panel.
 *
 * Scrolling (tour.ts) scrubs the same flight path: the camera sits at a point
 * between two stops given by one progress value, and the view follows the
 * nearer stop so the titles and the panel change as it crosses the midpoint.
 */

import * as THREE from 'three';
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import gsap from 'gsap';
import { VIEWS, useStudioView, type View } from './views';
import { STOPS, useStudioUI, stopForView } from './stops';
import { TOUR, LAST, WORK_STOP, REEL_STOP, REEL_CAMERA_HOLD, stopIndex, bindTourInput } from './tour';
import { BED_SEAT, SHOULDER_VIEW, SCREEN_VIEW, usesMobileFilm, setPhoneFocus } from './mobileFilm';

const mobileOverview: View = {
  ...VIEWS.hero,
  target: [BED_SEAT.x - 0.15, 0.91, 0.05],
};

/** On phones the Work stop is Rahul's phone screen, not the desk monitor. */
function tourView(view: keyof typeof VIEWS) {
  if (usesMobileFilm()) {
    if (view === 'monitor') return SCREEN_VIEW;
    if (view === 'hero') return mobileOverview;
  }
  return VIEWS[view];
}
import { panelInset } from './hud/layout';

const PHONE_SHOULDER_START = 0.48;
const PHONE_SHOULDER_END = 0.74;
const PHONE_SHOULDER_SECONDS = 1.3;

type Controls = React.ComponentRef<typeof OrbitControls>;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Views are authored for a 16:9 frame. On a portrait phone the same vertical
 * fov would crop most of the room off the sides, so widen it until the frame
 * holds the horizontal coverage of a ~5:4 screen — capped before it fisheyes.
 */
const REF_ASPECT = 1.25;
export function fovFor(v: View, aspect: number): number {
  const base = v.fov ?? 50;
  if (aspect >= REF_ASPECT) return base;
  const half = THREE.MathUtils.degToRad(base / 2);
  const widened = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) * (REF_ASPECT / aspect)));
  return Math.min(widened, 90);
}

/** Seconds for a move of `d` metres. */
const durationFor = (d: number) => THREE.MathUtils.clamp(0.8 + d * 0.17, 0.85, 2.3);

/** Boom height for a move between two views, as in a click-flight. */
function liftFor(a: View, b: View) {
  const d =
    new THREE.Vector3(...a.position).distanceTo(new THREE.Vector3(...b.position)) +
    new THREE.Vector3(...a.target).distanceTo(new THREE.Vector3(...b.target)) * 0.5;
  return THREE.MathUtils.clamp((d - 1.2) * 0.12, 0, 0.55);
}

/** Camera pose at progress `p` along the walk. Writes into `out`. */
function poseAt(p: number, aspect: number, out: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }) {
  const i = Math.min(LAST - 1, Math.max(0, Math.floor(p)));
  const a = tourView(STOPS[i].view);
  const b = tourView(STOPS[i + 1].view);
  const progress = THREE.MathUtils.clamp(p - i, 0, 1);
  const f = i === REEL_STOP
    ? THREE.MathUtils.clamp((progress - REEL_CAMERA_HOLD) / (1 - REEL_CAMERA_HOLD), 0, 1)
    : progress;
  // A little dwell at each stop when scrolling straight past it.
  const k = f - (Math.sin(2 * Math.PI * f) / (2 * Math.PI)) * 0.6;

  // Into or out of the phone: go via the over-the-shoulder shot, with a beat
  // there before the push into the screen (the same path a click flies).
  if (b === SCREEN_VIEW || a === SCREEN_VIEW) {
    const into = b === SCREEN_VIEW;
    const ease = (x: number) => x * x * (3 - 2 * x);
    const split = into ? PHONE_SHOULDER_START : 0.4;
    const resume = into ? PHONE_SHOULDER_END : split;
    const travel = into ? f : k;
    const [from, to, kk] = travel < split
      ? [a, SHOULDER_VIEW, ease(travel / split)]
      : [SHOULDER_VIEW, b, ease(Math.max(0, travel - resume) / (1 - resume))];
    const long = into ? from === a : to === b;
    blend(from, to, kk, long ? liftFor(from, to) : 0, aspect, out);
    return out;
  }
  blend(a, b, k, liftFor(a, b), aspect, out);
  return out;
}

function blend(a: View, b: View, k: number, lift: number, aspect: number, out: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }) {
  out.pos.set(...a.position).lerp(new THREE.Vector3(...b.position), k);
  out.pos.y += Math.sin(Math.PI * k) * lift;
  out.target.set(...a.target).lerp(new THREE.Vector3(...b.target), k);
  out.fov = fovFor(a, aspect) + (fovFor(b, aspect) - fovFor(a, aspect)) * k;
}

const IDLE_AFTER = 4.5; // seconds without input before the overview starts to sway
const SWAY_AMP = 0.085; // radians of azimuth either side
const SWAY_RATE = 0.16; // rad/s of the sway phase

export default function CameraRig() {
  const controls = useRef<Controls>(null);
  const view = useStudioView((s) => s.view);
  const ready = useStudioUI((s) => s.ready);
  const { camera, size, gl } = useThree();
  const cam = camera as THREE.PerspectiveCamera;

  const tween = useRef<gsap.core.Tween | null>(null);
  const flying = useRef(false);
  const shoulderTime = useRef(0);
  const introDone = useRef(false);
  const lastInput = useRef(0);
  const sway = useRef<{ base: THREE.Vector3; phase: number; amp: number } | null>(null);
  const shift = useRef({ x: 0, y: 0 });
  /** The view the scroll just set, so the change effect doesn't also fly there. */
  const tourSet = useRef<string | null>(null);
  /** Where the camera was off the path (orbiting, swaying) when a scrub began; faded out as it goes. */
  const scrubbing = useRef<{ from: number; pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null>(null);
  const pose = useRef({ pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 50 });

  /* ---------------------------------------------------------------- */
  /* flights                                                          */
  /* ---------------------------------------------------------------- */

  /** Fly to `v`. `from` overrides the start (used by the intro). */
  const fly = (v: View, opts: { duration?: number; delay?: number; ease?: string; lift?: number; onProgress?: (k: number) => void; onDone?: () => void } = {}) => {
    const c = controls.current;
    if (!c) {
      // Controls not mounted yet: place the camera outright rather than drop
      // the move — the intro's onDone is what lets the HUD come up at all.
      cam.position.set(...v.position);
      cam.lookAt(...v.target);
      cam.fov = fovFor(v, size.width / size.height);
      cam.updateProjectionMatrix();
      opts.onDone?.();
      return;
    }
    tween.current?.kill();
    sway.current = null;
    TOUR.moving = false;
    scrubbing.current = null;

    const p0 = cam.position.clone();
    const t0 = c.target.clone();
    const f0 = cam.fov;
    const p1 = new THREE.Vector3(...v.position);
    const t1 = new THREE.Vector3(...v.target);
    const f1 = fovFor(v, size.width / size.height);

    const dist = p0.distanceTo(p1) + t0.distanceTo(t1) * 0.5;
    const reduced = prefersReducedMotion();
    const duration = reduced ? 0 : opts.duration ?? durationFor(dist);
    // Boom up over the furniture on long moves; nothing on short hops.
    const lift = opts.lift ?? THREE.MathUtils.clamp((dist - 1.2) * 0.12, 0, 0.55);

    const apply = (k: number) => {
      opts.onProgress?.(k);
      cam.position.lerpVectors(p0, p1, k);
      cam.position.y += Math.sin(Math.PI * k) * lift;
      c.target.lerpVectors(t0, t1, k);
      cam.fov = f0 + (f1 - f0) * k;
      cam.updateProjectionMatrix();
      c.update();
    };

    const arrive = () => {
      TOUR.flying = false;
      const i = stopIndex();
      if (i >= 0) TOUR.p = TOUR.target = i;
      opts.onDone?.();
    };

    if (duration === 0) {
      apply(1);
      arrive();
      return;
    }

    flying.current = true;
    TOUR.flying = true;
    c.enabled = false;
    const state = { k: 0 };
    tween.current = gsap.to(state, {
      k: 1,
      duration,
      delay: opts.delay ?? 0,
      ease: opts.ease ?? 'power3.inOut',
      onUpdate: () => apply(state.k),
      onComplete: () => {
        flying.current = false;
        c.enabled = true;
        lastInput.current = performance.now() / 1000;
        arrive();
      },
    });
  };

  /**
   * Fly to a named view. On phones, Work is two moves: in behind Rahul's
   * shoulder, a beat, then a push into the phone screen in his hands.
   */
  const flyView = (id: keyof typeof VIEWS, opts: Parameters<typeof fly>[1] = {}) => {
    setPhoneFocus(false);
    const v = tourView(id);
    const travel = () => {
      if (v !== SCREEN_VIEW) return fly(v, opts);
      fly(SHOULDER_VIEW, {
        ...opts,
        onDone: () => fly(SCREEN_VIEW, {
          duration: 2,
          delay: PHONE_SHOULDER_SECONDS,
          ease: 'power2.inOut',
          lift: 0,
          onDone: () => {
            setPhoneFocus(true);
            opts.onDone?.();
          },
        }),
      });
    };
    if (id === 'archive') {
      const from = THREE.MathUtils.clamp(TOUR.p, REEL_STOP - 1, REEL_STOP + REEL_CAMERA_HOLD);
      return fly(v, {
        ...opts,
        onProgress: (k) => { TOUR.p = THREE.MathUtils.lerp(from, REEL_STOP, k); },
      });
    }
    const rewindAt = REEL_STOP + REEL_CAMERA_HOLD;
    const from = TOUR.p;
    if (from >= REEL_STOP && from < rewindAt && !prefersReducedMotion() && controls.current) {
      return fly({
        ...VIEWS.archive,
        position: cam.position.toArray(),
        target: controls.current.target.toArray(),
        fov: VIEWS.archive.fov,
      }, {
        duration: 0.85,
        lift: 0,
        ease: 'none',
        onProgress: (k) => { TOUR.p = THREE.MathUtils.lerp(from, rewindAt, k); },
        onDone: travel,
      });
    }
    travel();
  };

  // Park the camera outside the diorama until the scene is ready.
  useEffect(() => {
    const c = controls.current;
    const v = tourView('hero');
    const target = new THREE.Vector3(...v.target);
    const out = new THREE.Vector3(...v.position).sub(target).multiplyScalar(1.08).add(target);
    out.y += 0.35;
    cam.position.copy(out);
    cam.fov = fovFor(v, size.width / size.height) + 6;
    cam.updateProjectionMatrix();
    if (c) {
      c.target.copy(target).add(new THREE.Vector3(0, -0.6, 0));
      c.update();
    }
    // Only ever on mount; later resizes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Intro: once the first frame of the room is up, swoop into the overview.
  useEffect(() => {
    if (!ready || introDone.current) return;
    introDone.current = true;
    flyView(useStudioView.getState().view, {
      duration: 2.9,
      ease: 'power4.out',
      lift: 0,
      onDone: () => useStudioUI.getState().setLanded(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Every later view change — except the ones the scroll makes as it goes.
  useEffect(() => {
    if (!introDone.current) return;
    if (tourSet.current === view) {
      tourSet.current = null;
      return;
    }
    flyView(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // Re-frame for the new aspect when the window changes shape between moves.
  useEffect(() => {
    if (flying.current || !introDone.current) return;
    cam.fov = fovFor(tourView(useStudioView.getState().view), size.width / size.height);
    cam.updateProjectionMatrix();
  }, [size.width, size.height, cam]);

  /* ---------------------------------------------------------------- */
  /* input tracking (for the idle sway)                               */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const el = gl.domElement;
    const poke = () => {
      lastInput.current = performance.now() / 1000;
      sway.current = null;
    };
    el.addEventListener('pointerdown', poke);
    el.addEventListener('wheel', poke, { passive: true });
    window.addEventListener('keydown', poke);
    const unbind = bindTourInput();
    return () => {
      unbind();
      el.removeEventListener('pointerdown', poke);
      el.removeEventListener('wheel', poke);
      window.removeEventListener('keydown', poke);
    };
  }, [gl]);

  /* ---------------------------------------------------------------- */
  /* per frame: idle sway + panel offset                              */
  /* ---------------------------------------------------------------- */

  const axis = useRef(new THREE.Vector3(0, 1, 0));
  const tmp = useRef(new THREE.Vector3());

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    const now = performance.now() / 1000;
    const currentView = useStudioView.getState().view;
    const ui = useStudioUI.getState();

    // Scroll: scrub along the walk.
    if (TOUR.moving && ui.landed && !flying.current) {
      const aspect = size.width / size.height;
      if (!scrubbing.current) {
        sway.current = null;
        const base = poseAt(TOUR.p, aspect, pose.current);
        scrubbing.current = {
          from: TOUR.p,
          pos: cam.position.clone().sub(base.pos),
          target: c.target.clone().sub(base.target),
          fov: cam.fov - base.fov,
        };
      }
      const next = TOUR.p + (TOUR.target - TOUR.p) * (1 - Math.exp(-dt * 3.4));
      const shoulder = WORK_STOP - 1 + PHONE_SHOULDER_START;
      const enteredPhone = usesMobileFilm() && TOUR.p < WORK_STOP && TOUR.target >= shoulder;
      if (enteredPhone && next >= shoulder && shoulderTime.current < PHONE_SHOULDER_SECONDS) {
        if (TOUR.p >= shoulder) shoulderTime.current += Math.min(dt, 0.1);
        TOUR.p = shoulder;
      } else {
        TOUR.p = next;
        if (TOUR.p < shoulder || TOUR.p >= WORK_STOP) shoulderTime.current = 0;
      }
      if (Math.abs(TOUR.target - TOUR.p) < 0.002 && Number.isInteger(TOUR.target)) {
        TOUR.p = TOUR.target;
        TOUR.moving = false;
      }
      const s = scrubbing.current;
      const off = Math.max(0, 1 - Math.abs(TOUR.p - s.from) * 2);
      const at = poseAt(TOUR.p, aspect, pose.current);
      cam.position.copy(at.pos).addScaledVector(s.pos, off);
      c.target.copy(at.target).addScaledVector(s.target, off);
      cam.fov = at.fov + s.fov * off;
      cam.updateProjectionMatrix();
      c.update();
      if (!TOUR.moving) scrubbing.current = null;
      setPhoneFocus(!TOUR.moving && STOPS[TOUR.p]?.view === 'monitor' && usesMobileFilm());
      lastInput.current = now;

      const atReel = TOUR.p >= REEL_STOP && TOUR.p <= REEL_STOP + REEL_CAMERA_HOLD;
      const atPhone = usesMobileFilm() && TOUR.p >= shoulder && TOUR.p < WORK_STOP;
      const near = STOPS[atReel ? REEL_STOP : atPhone ? WORK_STOP : Math.round(TOUR.p)].view;
      if (near !== currentView) {
        tourSet.current = near;
        useStudioView.getState().setView(near);
      }
    }

    // Idle sway on the overview only — anywhere else the user is reading.
    const canSway =
      !TOUR.moving &&
      ui.landed &&
      !flying.current &&
      currentView === 'hero' &&
      !ui.listOpen &&
      !prefersReducedMotion() &&
      now - lastInput.current > IDLE_AFTER;

    if (canSway) {
      if (!sway.current) sway.current = { base: cam.position.clone(), phase: 0, amp: 0 };
      const s = sway.current;
      s.phase += dt * SWAY_RATE;
      s.amp = Math.min(1, s.amp + dt * 0.4); // ease the amplitude in
      const angle = Math.sin(s.phase) * SWAY_AMP * s.amp;
      tmp.current.copy(s.base).sub(c.target).applyAxisAngle(axis.current, angle).add(c.target);
      cam.position.copy(tmp.current);
      c.update();
    }

    // Slide the projection so the subject sits in the space the panel leaves.
    const want = panelInset(stopForView(currentView), ui.panelHidden || ui.listOpen, size.width, size.height);
    const k = 1 - Math.exp(-dt * 6);
    shift.current.x += (want.x - shift.current.x) * k;
    shift.current.y += (want.y - shift.current.y) * k;
    const sx = shift.current.x;
    const sy = shift.current.y;
    if (Math.abs(sx) < 0.5 && Math.abs(sy) < 0.5) {
      if (cam.view?.enabled) cam.clearViewOffset();
    } else {
      cam.setViewOffset(size.width, size.height, sx, sy, size.width, size.height);
    }
  });

  // Debug hook: lets the offline render script frame arbitrary cameras so the
  // build can be shot against the reference sheet panel for panel.
  useEffect(() => {
    const w = window as unknown as { __studio?: unknown };
    w.__studio = {
      set(position: [number, number, number], target: [number, number, number], fov?: number) {
        const c = controls.current;
        if (!c) return;
        tween.current?.kill();
        flying.current = false;
        c.enabled = true;
        cam.position.set(...position);
        c.target.set(...target);
        if (fov) {
          cam.fov = fov;
          cam.updateProjectionMatrix();
        }
        c.update();
      },
    };
    return () => {
      delete w.__studio;
    };
  }, [cam]);

  // minDistance stays under 0.44: the badge close-up sits that far off the
  // card, and a larger floor here would shove the camera straight back out.
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.55}
      panSpeed={0.6}
      minDistance={0.3}
      maxDistance={7}
      maxPolarAngle={Math.PI * 0.497}
      // The wheel and a one-finger swipe walk the room (tour.ts); two fingers orbit.
      enableZoom={false}
      touches={{ ONE: null as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE }}
      target={VIEWS.hero.target}
      onStart={() => {
        lastInput.current = performance.now() / 1000;
        sway.current = null;
      }}
    />
  );
}
