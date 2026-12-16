'use client';

import Link from 'next/link';
import { Camera, ChevronLeft, ChevronRight, Clapperboard, House, IdCard, Lightbulb, LightbulbOff, Mail, MessageCircle, PanelsTopLeft, Shirt, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import styles from './studio.module.css';
import { STOPS, STOP_BY_ID, goToStop, stepStop, useStop, useStudioUI, type StopId } from '../stops';
import { useMonitor } from '../monitor';
import { useStudioView, VIEWS, DEBUG_VIEWS } from '../views';
import { CONTENT, WriteButton } from './Content';
import { PANEL_STOPS } from './layout';
import { useAmbience } from '../ambience';
import { setSoundOn, sfx } from '../sound';
import { PrintStrip, useLightbox } from './Lightbox';
import { usePhoneFocus } from '../mobileFilm';

const icons = { home: House, about: IdCard, work: Clapperboard, archive: Camera, rack: Shirt, feedback: MessageCircle, contact: Mail };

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

function Panel({ id }: { id: StopId }) {
  const hidden = useStudioUI((s) => s.panelHidden);
  const setHidden = useStudioUI((s) => s.setPanelHidden);
  const render = PANEL_STOPS.includes(id) ? CONTENT[id] : undefined;
  if (!render) return null;
  if (hidden) return (
    <button type="button" className={`${styles.btn} ${styles.panelTab}`} onClick={() => setHidden(false)}>
      Show details
    </button>
  );
  return (
    <aside className={styles.panel} aria-label={`${STOP_BY_ID[id].title} details`}>
      <header className={styles.panelHead}>
        <span><b>{STOP_BY_ID[id].code}</b> {STOP_BY_ID[id].object}</span>
        <button type="button" className={styles.panelClose} onClick={() => setHidden(true)}
          title="Hide details" aria-label="Hide details">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.panelBody}>{render()}</div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */

export default function StudioHud() {
  const stop = useStop();
  const landed = useStudioUI((s) => s.landed);
  const presented = useStudioUI((s) => s.presented);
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
      if (!ui.landed || ui.writing || usePhoneFocus.getState().focused || useLightbox.getState().index !== null) return;

      if (e.key === 'i' || e.key === 'I') {
        ui.setListOpen(!ui.listOpen);
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        if (!useMonitor.getState().on) toggleSound();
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
            <PanelsTopLeft size={16} aria-hidden />
            Index
          </button>
        </div>
      </div>

      {presented === 'home' && (
        <button type="button" className={styles.tourCue} aria-label="Meet Rahul" title="Meet Rahul" onClick={() => goToStop('about')}>
          <svg viewBox="0 0 88 74" aria-hidden="true">
            <path className={styles.pencilLoop} pathLength="1"
              d="M62 13C39 1 5 27 12 52C19 77 72 66 75 32C78 4 38 3 19 22C4 37 6 61 29 67" />
            <g className={styles.cueArrow}>
              <path fill="currentColor" d="M41 19Q46 16 46 22L44 47Q51 40 57 37Q61 37 58 41L44 56Q41 59 39 55L28 40Q27 35 31 37L40 47Z" />
            </g>
            <path className={styles.cueStar} d="M68 3L72 23M59 15L81 10M61 7L79 19M76 4L64 22" />
          </svg>
          <span className={styles.scrollLabel}>Scroll</span>
          <span className={styles.swipeLabel}>Swipe</span>
        </button>
      )}
      {presented === 'contact' && <WriteButton inRoom />}
      {presented && <Panel key={presented} id={presented} />}
      {presented === 'archive' && <PrintStrip />}

      {/* stop rail */}
      <nav className={styles.nav} aria-label="Studio stops">
        <button type="button" className={styles.navArrow} onClick={() => stepStop(-1)} aria-label="Previous stop">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <ol className={styles.navList}>
          {STOPS.map((s) => {
            const Icon = icons[s.id];
            return (
            <li key={s.id} data-stop={s.id}>
              <button
                type="button"
                className={`${styles.navItem} ${s.id === stop.id ? styles.navOn : ''}`}
                aria-current={s.id === stop.id ? 'location' : undefined}
                aria-label={s.title}
                title={s.title}
                onClick={() => goToStop(s.id)}
                onPointerEnter={() => useStudioUI.getState().setHover(s.id === 'home' ? null : s.id)}
                onPointerLeave={() => useStudioUI.getState().setHover(null)}
              >
                <Icon size={17} aria-hidden />
                <span>{s.title}</span>
              </button>
            </li>
            );
          })}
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
