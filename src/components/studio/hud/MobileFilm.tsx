'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { REELS, type Reel } from '../media';
import { useMonitor } from '../monitor';
import { useStudioView } from '../views';
import { stepStop } from '../stops';
import { setPhoneFocus } from '../mobileFilm';
import { useVimeoSdk, type VimeoGlobal, type VimeoPlayer } from '../parts/MonitorScreen';
import styles from './studio.module.css';

function ActivePlayer({ film, muted, setMuted }: { film: Reel; muted: boolean; setMuted: (value: boolean) => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const player = useRef<VimeoPlayer | null>(null);
  const sdk = useVimeoSdk(true);
  const [playing, setPlaying] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (hasPlayed) return;
    const timeout = window.setTimeout(() => setWaiting(true), 7000);
    return () => window.clearTimeout(timeout);
  }, [hasPlayed]);

  useEffect(() => {
    const node = document.createElement('iframe');
    node.title = film.name;
    node.tabIndex = -1;
    node.allow = 'autoplay; picture-in-picture';
    node.src = `https://player.vimeo.com/video/${film.id}?autoplay=1&muted=1&loop=1&controls=0&playsinline=1&dnt=1`;
    if (film.rotate) node.dataset.rotated = 'true';
    frame.current = node;
    mount.current?.appendChild(node);
    return () => { node.remove(); frame.current = null; };
  }, [film]);

  useEffect(() => {
    if (!sdk || !frame.current) return;
    const { Vimeo } = window as unknown as { Vimeo: VimeoGlobal };
    const instance = new Vimeo.Player(frame.current);
    player.current = instance;
    instance.on('play', () => { setPlaying(true); setHasPlayed(true); });
    instance.on('pause', () => setPlaying(false));
    // Cover the case where playback began before player.js finished loading.
    instance.play().then(() => { setPlaying(true); setHasPlayed(true); }).catch(() => {});
    return () => { player.current = null; void instance.destroy().catch(() => {}); };
  }, [sdk]);

  useEffect(() => {
    void player.current?.setMuted(muted).catch(() => {});
  }, [muted, sdk]);

  const togglePlaying = () => {
    const instance = player.current;
    if (!instance) return;
    void (playing ? instance.pause() : instance.play()).catch(() => {});
  };
  const PlaybackIcon = playing ? Pause : Play;
  const SoundIcon = muted ? VolumeX : Volume2;

  return (
    <>
      <div ref={mount} className={styles.phoneReelPlayer} data-playing={hasPlayed} />
      {waiting && !hasPlayed && (
        <a className={styles.phoneReelFallback} href={`https://vimeo.com/${film.id}`} target="_blank" rel="noreferrer">
          Watch on Vimeo <ExternalLink size={16} />
        </a>
      )}
      <div className={styles.phonePlayback}>
        <button type="button" aria-label={playing ? 'Pause film' : 'Play film'} onClick={togglePlaying} disabled={!sdk}><PlaybackIcon size={21} /></button>
        <button type="button" aria-label={muted ? 'Unmute film' : 'Mute film'} onClick={() => {
          void player.current?.setMuted(!muted).catch(() => {});
          setMuted(!muted);
        }} disabled={!sdk}><SoundIcon size={21} /></button>
        {(!waiting || hasPlayed) && (
          <a href={`https://vimeo.com/${film.id}`} target="_blank" rel="noreferrer" aria-label="Watch on Vimeo" title="Watch on Vimeo"><ExternalLink size={20} /></a>
        )}
      </div>
    </>
  );
}

export default function MobileFilm() {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const selected = useMonitor(s => s.track);
  const setTrack = useMonitor(s => s.setTrack);
  const initialTrack = useRef(selected);
  const leaving = useRef(false);
  const exitSwipe = useRef<{ x: number; y: number } | null>(null);
  const [muted, setMuted] = useState(true);
  const atLastFilm = selected === REELS.length - 1;

  useLayoutEffect(() => {
    dialog.current?.showModal();
    const rail = list.current;
    if (rail) rail.scrollTop = initialTrack.current * rail.clientHeight;
  }, []);

  function close() {
    setPhoneFocus(false);
    useStudioView.getState().setView('hero');
  }

  function continueTour() {
    if (leaving.current) return;
    leaving.current = true;
    setPhoneFocus(false);
    stepStop(1);
  }

  function scrollTo(index: number) {
    const rail = list.current;
    if (rail) rail.scrollTo({ top: index * rail.clientHeight,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  return (
    <dialog ref={dialog} className={styles.phoneFeed} aria-label="Studio films" onCancel={event => { event.preventDefault(); close(); }}>
      <div className={styles.phoneFeedHeader}>
        <div className={styles.filmProgress} aria-hidden="true">
          {REELS.map((film, i) => <i key={film.id} data-active={i <= selected} />)}
        </div>
        <button autoFocus type="button" aria-label="Return to room" onClick={close}><X size={23} /></button>
      </div>
      <div ref={list} className={styles.phoneFeedList} tabIndex={0} aria-label="Swipe to browse films"
        onTouchStart={event => {
          const rail = event.currentTarget;
          const atEnd = rail.scrollHeight - rail.clientHeight - rail.scrollTop <= 2;
          const touch = event.touches[0];
          exitSwipe.current = atLastFilm && atEnd && event.touches.length === 1
            ? { x: touch.clientX, y: touch.clientY }
            : null;
        }}
        onTouchCancel={() => { exitSwipe.current = null; }}
        onTouchEnd={event => {
          const start = exitSwipe.current;
          exitSwipe.current = null;
          if (!start || event.touches.length) return;
          const touch = event.changedTouches[0];
          const rise = start.y - touch.clientY;
          if (rise >= 56 && rise > Math.abs(start.x - touch.clientX)) continueTour();
        }}
        onScroll={event => {
          const rail = event.currentTarget;
          if (!rail.clientHeight) return;
          const index = Math.max(0, Math.min(REELS.length - 1, Math.round(rail.scrollTop / rail.clientHeight)));
          if (index !== selected) setTrack(index);
        }}>
        {REELS.map((film, index) => (
          <article key={film.id} className={styles.phoneReel} aria-label={film.name}>
            <img src={index === 0 ? film.poster : `/studio/reel/${film.id}.webp`} alt="" loading={index === selected ? 'eager' : 'lazy'} />
            {selected === index && <ActivePlayer film={film} muted={muted} setMuted={setMuted} />}
            <div className={styles.phoneReelCredit}>
              <span>{film.client} · {index + 1}/{REELS.length}</span>
              <h2>{film.name}</h2>
            </div>
          </article>
        ))}
      </div>
      <div className={styles.phoneFeedNav}>
        <button type="button" aria-label="Previous film" disabled={selected === 0} onClick={() => scrollTo(selected - 1)}><ChevronUp size={22} /></button>
        <button type="button" aria-label={atLastFilm ? 'Continue studio tour' : 'Next film'}
          data-continue={atLastFilm || undefined}
          onClick={atLastFilm ? continueTour : () => scrollTo(selected + 1)}>
          {atLastFilm && <span>Continue</span>}
          <ChevronDown size={22} />
        </button>
      </div>
    </dialog>
  );
}
