'use client';

import Link from 'next/link';
import { ChevronLeft, ChevronRight, Lightbulb, LightbulbOff, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import styles from './studio.module.css';
import { STOPS, goToStop, stepStop, useStop, useStudioUI, type StopId } from '../stops';
import { useMonitor } from '../monitor';
import { useStudioView, VIEWS, DEBUG_VIEWS } from '../views';
import { CONTENT } from './Content';
import { PANEL_STOPS } from './layout';
import { useAmbience } from '../ambience';
import { setSoundOn, sfx } from '../sound';

/** Flip the room's sound; called from a click or key, so audio may start. */
function toggleSound() {
  const { muted, setMuted } = useAmbience.getState();
  setMuted(!muted);
  setSoundOn(muted);
}

function toggleLights() {
  useAmbience.getState().toggleLights();
  sfx.toggle();
}

function RoomControls() {
  const lightsOn = useAmbience((s) => s.lightsOn);
  const muted = useAmbience((s) => s.muted);
  const lightLabel = lightsOn ? 'Turn lights off' : 'Turn lights on';
  const soundLabel = muted ? 'Turn sound on' : 'Turn sound off';
  const LightIcon = lightsOn ? Lightbulb : LightbulbOff;
  const SoundIcon = muted ? VolumeX : Volume2;

  return (
    <>
      <button type="button" className={styles.hudButton} onClick={toggleLights}
        title={lightLabel} aria-label={lightLabel} aria-pressed={lightsOn}>
        <LightIcon size={17} aria-hidden="true" />
      </button>
      <button type="button" className={styles.hudButton} onClick={toggleSound}
        title={soundLabel} aria-label={soundLabel} aria-pressed={!muted}>
        <SoundIcon size={17} aria-hidden="true" />
      </button>
    </>
  );
}

/**
 * The panel wipes shut, swaps its content while closed, then wipes open on
 * the new stop — so content never visibly jumps from one stop to the next.
 */
function Panel({ id }: { id: StopId }) {
  const hidden = useStudioUI((s) => s.panelHidden);
  const setHidden = useStudioUI((s) => s.setPanelHidden);
  const [shown, setShown] = useState<StopId>(id);
  const [open, setOpen] = useState(PANEL_STOPS.includes(id));
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (id === shown) {
      setOpen(PANEL_STOPS.includes(id));
      return;
    }
    setOpen(false);
    const t = window.setTimeout(() => {
      setShown(id);
      setOpen(PANEL_STOPS.includes(id));
      body.current?.scrollTo({ top: 0 });
    }, 480);
    return () => window.clearTimeout(t);
  }, [id, shown]);

  const stop = STOPS.find((s) => s.id === shown)!;
  const render = PANEL_STOPS.includes(shown) ? CONTENT[shown] : undefined;
  const visible = open && !hidden && !!render;

  return (
    <>
      <aside
        className={`${styles.panel} ${visible ? styles.panelOn : ''}`}
        aria-label={`${stop.title} details`}
        aria-hidden={!visible}
        inert={!visible}
      >
        <header className={styles.panelHead}>
          <button type="button" className={styles.panelClose} onClick={() => setHidden(true)}
            title="Hide details" aria-label="Hide details">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.panelBody} ref={body} key={shown}>
          {render?.()}
        </div>
      </aside>

      {open && hidden && render && (
        <button type="button" className={`${styles.btn} ${styles.panelTab}`} onClick={() => setHidden(false)}>
          Show details
        </button>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */

export default function StudioHud() {
  const stop = useStop();
  const landed = useStudioUI((s) => s.landed);
  const listOpen = useStudioUI((s) => s.listOpen);
  const setListOpen = useStudioUI((s) => s.setListOpen);
  const view = useStudioView((s) => s.view);
  const setView = useStudioView((s) => s.setView);
  const [debug, setDebug] = useState(false);

  useEffect(() => {
    setDebug(new URLSearchParams(window.location.search).has('debug'));
  }, []);

  /* ---- keyboard ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const ui = useStudioUI.getState();
      if (!ui.landed) return;

      if (e.key === 'i' || e.key === 'I') {
        ui.setListOpen(!ui.listOpen);
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        toggleSound();
        return;
      }
      if (ui.listOpen) return;
      if (e.key === 'l' || e.key === 'L') {
        toggleLights();
        return;
      }

      // While the reel is up, the player owns the arrows (seek / volume).
      const playerOwnsArrows = useMonitor.getState().on;
      if (!playerOwnsArrows && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        stepStop(e.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      const n = Number(e.key);
      if (e.key.length === 1 && Number.isInteger(n) && n >= 0 && n < STOPS.length) {
        goToStop(STOPS[n].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`${styles.hud} ${landed && !listOpen ? styles.hudOn : ''}`} inert={!landed || listOpen}>
      <div className={styles.top}>
        <Link href="/" className={styles.brand} aria-label="Back to the main site">
          <span className={styles.brandMark}>
            Rahul<sup>®</sup>
          </span>
        </Link>

        <div className={styles.topRight}>
          <RoomControls />
          <button
            type="button"
            className={styles.hudButton}
            onClick={() => setListOpen(true)}
            aria-label="Open the portfolio index"
          >
            Index
          </button>
        </div>
      </div>

      <Panel id={stop.id} />

      {/* stop rail */}
      <nav className={styles.nav} aria-label="Studio stops">
        <button type="button" className={styles.navArrow} onClick={() => stepStop(-1)} aria-label="Previous stop">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <ol className={styles.navList}>
          {STOPS.map((s) => (
            <li key={s.id} data-stop={s.id}>
              <button
                type="button"
                className={`${styles.navItem} ${s.id === stop.id ? styles.navOn : ''}`}
                aria-current={s.id === stop.id ? 'location' : undefined}
                onClick={() => goToStop(s.id)}
                onPointerEnter={() => useStudioUI.getState().setHover(s.id === 'home' ? null : s.id)}
                onPointerLeave={() => useStudioUI.getState().setHover(null)}
              >
                {s.title}
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className={styles.navArrow} onClick={() => stepStop(1)} aria-label="Next stop">
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </nav>

      {/* reference-sheet cameras, for build checks only */}
      {debug && (
        <div style={{ position: 'absolute', top: 70, left: 'var(--gutter)', display: 'flex', flexWrap: 'wrap', gap: 4, maxWidth: 420 }}>
          {DEBUG_VIEWS.map((id) => (
            <button
              key={id}
              type="button"
              className={`${styles.btn} ${view === id ? styles.btnHot : ''}`}
              onClick={() => setView(id)}
            >
              {VIEWS[id].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
