'use client';

/**
 * The monitor's glass, and what plays on it.
 *
 * Asleep, the glass carries the baked editor-UI texture. Click it and the
 * camera flies to the desk and a real DOM panel — a Vimeo iframe plus a
 * desktop-style transport bar — is CSS-3D transformed onto the exact rectangle
 * the texture occupied. The video cannot be a WebGL texture: Vimeo is a
 * cross-origin iframe and there is no frame buffer to sample.
 *
 * Everything the player shows is driven through the Vimeo Player SDK, so the
 * scrubber, volume and transport behave like a media player on a desktop
 * rather than like Vimeo's own chrome, which is switched off entirely.
 */

import * as THREE from 'three';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { MONITOR as MON, C } from '../spec';
import { plain, glow, Slab } from '../kit';
import { screenTexture } from '../textures';
import { useMedia } from '../MediaProvider';
import { embedSrc, type Reel } from '../media';
import { useMonitor } from '../monitor';
import { useStudioView } from '../views';
import { useStudioUI } from '../stops';

/* ------------------------------------------------------------------ */
/* Vimeo SDK                                                           */
/* ------------------------------------------------------------------ */

type VimeoEvent = { seconds?: number; duration?: number; percent?: number; volume?: number };

export type VimeoPlayer = {
  play(): Promise<void>;
  pause(): Promise<void>;
  getDuration(): Promise<number>;
  setCurrentTime(t: number): Promise<number>;
  setVolume(v: number): Promise<number>;
  setMuted(m: boolean): Promise<boolean>;
  loadVideo(id: string | number): Promise<number>;
  on(event: string, cb: (data: VimeoEvent) => void): void;
  destroy(): Promise<void>;
};

export type VimeoGlobal = { Player: new (el: HTMLIFrameElement) => VimeoPlayer };

const SDK = 'https://player.vimeo.com/api/player.js';

/** Loads player.js once per document and reports when the global is live. */
export function useVimeoSdk(active: boolean) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!active) return;
    const w = window as unknown as { Vimeo?: VimeoGlobal };
    if (w.Vimeo) {
      setReady(true);
      return;
    }
    const done = () => setReady(true);
    let el = document.querySelector<HTMLScriptElement>('script[data-vimeo-sdk]');
    if (!el) {
      el = document.createElement('script');
      el.src = SDK;
      el.async = true;
      el.dataset.vimeoSdk = 'true';
      document.head.appendChild(el);
    }
    el.addEventListener('load', done);
    return () => el?.removeEventListener('load', done);
  }, [active]);

  return ready;
}

/* ------------------------------------------------------------------ */
/* Player panel (DOM)                                                  */
/* ------------------------------------------------------------------ */

/**
 * Panel layout, in the pixels the DOM is authored at before the CSS-3D scale.
 * Kept here rather than in the stylesheet because the rotated-master iframes
 * have to be sized against the stage in absolute terms — see `rotStyle`.
 */
const PX_W = 1474;
const PX_H = 600;
const BAR_H = 36;
const CTL_H = 242;
const SIDE_W = 255;
const INSPECT_W = 220;

/**
 * A master stored on its side goes in a box the size of the stage *turned
 * ninety degrees*, so that rotating it back lands it exactly on the stage.
 * Vimeo letterboxes the video inside that box, and the letterboxing rotates
 * with it — which is what makes a 9:16 cut come out upright and centred.
 */
const rotStyle = (deg: number): React.CSSProperties => ({
  inset: 'auto',
  top: '50%',
  left: '50%',
  width: '100cqh',
  height: '100cqw',
  transform: `translate(-50%,-50%) rotate(${deg}deg)`,
  transformOrigin: 'center center',
});

const clock = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

const timecode = (s: number) => {
  const cs = Math.floor(Math.max(0, Number.isFinite(s) ? s : 0) * 100);
  return [Math.floor(cs / 360000), Math.floor(cs / 6000) % 60, Math.floor(cs / 100) % 60]
    .map(n => String(n).padStart(2, '0')).join(':') + '.' + String(cs % 100).padStart(2, '0');
};

// Vimeo's iframe doesn't expose its audio samples. This is a visual track
// texture, not a measured waveform of the film.
const AUDIO_PATTERN = Array.from({ length: 220 }, (_, i) => {
  const h = 2 + Math.abs(Math.sin(i * 1.24) * Math.cos(i * 0.31) * Math.sin(i * 0.053 + 0.5)) * 17;
  return `M${i * 2} ${20 - h}v${h * 2}`;
}).join('');

function SequenceTimeline({
  reels, track, time, duration, playing, muted, onTrack, onSeek, onScrub, onMute,
}: {
  reels: Reel[];
  track: number;
  time: number;
  duration: number;
  playing: boolean;
  muted: boolean;
  onTrack: (i: number) => void;
  onSeek: (seconds: number) => void;
  onScrub: (active: boolean) => void;
  onMute: () => void;
}) {
  const reel = reels[track];
  const length = duration > 0 && Number.isFinite(duration) ? duration : 0;
  const interval = [1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s * 8 >= length) ?? Math.ceil(length / 8 / 60) * 60;
  // Show a neutral 60-second ruler while the player's duration is loading.
  const tick = length ? interval : 10;
  const extent = length ? Math.ceil(length / tick) * tick : 60;
  const divisions = Math.round(extent / tick);
  const ranges = length ? Array.from({ length: divisions }, (_, i) => ({
    start: i * tick,
    end: Math.min(length, (i + 1) * tick),
  })).filter(range => range.end > range.start) : [{ start: 0, end: extent }];
  const clipWidth = length ? Math.min(100, length / extent * 100) : 100;
  const head = Math.max(0, Math.min(100, time / extent * 100));
  const number = (i: number) => String(i + 1).padStart(2, '0');
  const seek = (value: number) => {
    if (length) onSeek(Math.min(length, Math.max(0, value)));
  };
  return (
    <div className="rmSequence" aria-label="Editing timeline">
      <div className="rmSequenceBar">
        <span className="rmSequenceLabel">Timeline</span>
        <div className="rmSequenceTabs" role="group" aria-label="Film sequences">
          {reels.map((film, i) => (
            <button type="button" key={film.id} aria-pressed={track === i} aria-label={`Switch to film ${i + 1}`}
              onClick={() => onTrack(i)}>
              <img src={film.poster} alt="" draggable={false} />
              <span>Sequence {number(i)}</span>
            </button>
          ))}
        </div>
        <output className="rmTimecode" aria-label="Current time">{timecode(time)}</output>
      </div>
      <div className="rmSequenceGrid">
        <div className="rmTrackHeader rmRulerHeader"><span>{playing ? 'PLAY' : 'STOP'}</span><b>{length ? clock(length) : '--:--'}</b></div>
        <div className="rmTrackHeader"><b>V2</b><span>Motion</span></div>
        <div className="rmTrackHeader rmTrackSelected"><b>V1</b><span>Video</span></div>
        <div className="rmTrackHeader"><b>A1</b><span>Audio</span>
          <button type="button" aria-label={muted ? 'Unmute film audio' : 'Mute film audio'} aria-pressed={muted}
            className={muted ? 'rmTrackMuted' : ''} onClick={onMute}>M</button>
        </div>
        <div className="rmTrackHeader"><b>A2</b><span>Audio</span></div>
        <div className="rmTrackArea" style={{ '--tick-width': `${100 / divisions}%` } as React.CSSProperties}>
          <div className="rmTimeRuler">
            {Array.from({ length: divisions + 1 }, (_, i) => (
              <span key={i} style={{ left: `${i / divisions * 100}%` }}>{clock(i * tick)}</span>
            ))}
            <input type="range" aria-label="Timeline seek" min={0} max={extent} step={0.01}
              value={Math.min(time, extent)} disabled={!length}
              onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); onScrub(true); }}
              onPointerUp={() => onScrub(false)} onPointerCancel={() => onScrub(false)}
              onBlur={() => onScrub(false)} onChange={e => seek(Number(e.target.value))} />
          </div>
          <div className="rmLane">
            <div className="rmEffectRegion" style={{ width: `${clipWidth}%` }}>
              <span>fx</span> Motion <span className="rmEffectValue">{reel.rotate ? `Rotation ${reel.rotate}°` : 'Scale 100%'}</span>
            </div>
          </div>
          <div className="rmLane">
            <div className="rmVideoRegion" style={{ width: `${clipWidth}%` }}>
              <div className="rmRegionTitle"><b>Film {number(track)}</b><span>{length ? clock(length) : '–:––'}</span></div>
              <div className="rmFilmstrip">
                {ranges.map(({ start, end }, i) => (
                  <button type="button" key={start} disabled={!length} style={{ flex: end - start }}
                    aria-label={`Jump to ${clock(start)}`} title={`Seek to ${clock(start)}`}
                    aria-current={time >= start && (time < end || i === ranges.length - 1) ? 'true' : undefined}
                    onClick={() => seek(start)}>
                    <img src={reel.poster} alt="" draggable={false} />
                    <span>{clock(start)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="rmLane">
            <div className="rmAudioRegion" data-muted={muted} style={{ width: `${clipWidth}%` }} title="Audio track (illustrative waveform)">
              <span>Audio {number(track)}</span>
              <svg viewBox="0 0 440 40" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 20H440" className="rmWaveBase" />
                <path d={AUDIO_PATTERN} />
              </svg>
            </div>
          </div>
          <div className="rmLane rmEmptyLane" />
          <div className="rmPlayhead" style={{ left: `${head}%` }} aria-hidden="true"><i /></div>
        </div>
      </div>
      <div className="rmSequenceFoot">
        <span>00:00:00</span>
        <div className="rmSequenceOverview"><i style={{ width: `${clipWidth}%` }} /><b style={{ left: `${head}%` }} /></div>
        <span>{timecode(extent)}</span>
      </div>
    </div>
  );
}

function ReelPlayer({ onSleep }: { onSleep: () => void }) {
  const { reels: REELS } = useMedia();
  const { track, setTrack } = useMonitor();
  const sdk = useVimeoSdk(true);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<VimeoPlayer | null>(null);

  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (started) return;
    const timer = window.setTimeout(() => setDelayed(true), 6000);
    return () => window.clearTimeout(timer);
  }, [started, track]);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(true);
  const [loop, setLoop] = useState(false);
  const [theatre, setTheatre] = useState(false);

  // Playback state the effects and key handlers need to read without
  // re-subscribing to every one of them.
  const live = useRef({ playing, volume, muted, loop, track, time, duration });
  live.current = { playing, volume, muted, loop, track, time, duration };

  const scrubbing = useRef(false);
  // Whatever was selected last time the desk was visited. Frozen at mount so
  // the iframe's src never changes — swapping it would tear the SDK off.
  const booted = useRef(track).current;
  const loadedTrack = useRef(booted);

  /* ---- attach the SDK to the iframe, once ---- */
  useEffect(() => {
    if (!sdk || !iframeRef.current) return;
    const w = window as unknown as { Vimeo: VimeoGlobal };
    const p = new w.Vimeo.Player(iframeRef.current);
    playerRef.current = p;
    p.getDuration().then(d => {
      if (playerRef.current === p && live.current.track === booted) setDuration(d);
    }).catch(() => {});

    p.on('play', () => { setPlaying(true); setStarted(true); });
    p.on('pause', () => setPlaying(false));
    p.on('timeupdate', (d) => {
      if (d.seconds) setStarted(true);
      if (!scrubbing.current && d.seconds != null) setTime(d.seconds);
      if (d.duration) setDuration(d.duration);
    });
    p.on('progress', (d) => setBuffered(d.percent ?? 0));
    p.on('loaded', () => p.getDuration().then(setDuration).catch(() => {}));
    p.on('ended', () => {
      if (live.current.loop) {
        p.setCurrentTime(0).then(() => p.play()).catch(() => {});
      } else {
        setTrack((live.current.track + 1) % REELS.length);
      }
    });

    return () => {
      playerRef.current = null;
      p.destroy().catch(() => {});
    };
  }, [sdk, setTrack]);

  /* ---- swapping reels keeps the same iframe, so the SDK stays attached ---- */
  useEffect(() => {
    if (loadedTrack.current === track) return;
    setStarted(false);
    setDelayed(false);
    setPlaying(false);
    setTime(0);
    setDuration(0);
    setBuffered(0);
    const p = playerRef.current;
    if (!p) return;
    loadedTrack.current = track;
    let cancelled = false;
    p.loadVideo(REELS[track].id)
      .then(async () => {
        if (cancelled) return;
        await p.setMuted(live.current.muted);
        await p.setVolume(live.current.muted ? 0 : live.current.volume);
        if (cancelled) return;
        await p.play().catch(() => {});
        p.getDuration().then(d => { if (!cancelled) setDuration(d); }).catch(() => {});
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [track, sdk, REELS]);

  /* ---- transport ---- */
  const toggle = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    if (live.current.playing) p.pause().catch(() => {});
    else p.play().catch(() => {});
  }, []);

  const seekBy = useCallback((d: number) => {
    const p = playerRef.current;
    if (!p) return;
    const { time: t, duration: len } = live.current;
    const next = Math.max(0, len ? Math.min(len, t + d) : t + d);
    setTime(next);
    p.setCurrentTime(next).catch(() => {});
  }, []);

  const step = useCallback(
    (d: number) => setTrack((track + d + REELS.length) % REELS.length),
    [track, setTrack]
  );

  const applyVolume = useCallback((v: number) => {
    const p = playerRef.current;
    setVolume(v);
    setMuted(v === 0);
    p?.setMuted(v === 0).catch(() => {});
    p?.setVolume(v).catch(() => {});
  }, []);

  const toggleMute = useCallback(() => {
    const next = !live.current.muted;
    setMuted(next);
    const p = playerRef.current;
    p?.setMuted(next).catch(() => {});
    if (!next) p?.setVolume(live.current.volume || 0.8).catch(() => {});
  }, []);

  /* ---- keyboard, the way a desktop player behaves ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === ' ' && t?.closest('button, a')) return;
      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          toggle();
          break;
        case 'ArrowRight':
          e.preventDefault();
          seekBy(5);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          seekBy(-5);
          break;
        case 'ArrowUp':
          e.preventDefault();
          applyVolume(Math.min(1, Math.round((live.current.volume + 0.1) * 10) / 10));
          break;
        case 'ArrowDown':
          e.preventDefault();
          applyVolume(Math.max(0, Math.round((live.current.volume - 0.1) * 10) / 10));
          break;
        case 'm':
          toggleMute();
          break;
        case 'n':
          step(1);
          break;
        case 'p':
          step(-1);
          break;
        case 'Escape':
          onSleep();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, seekBy, applyVolume, toggleMute, step, onSleep]);

  const reel = REELS[track];
  const pct = duration ? (time / duration) * 100 : 0;
  const seekTo = (seconds: number) => {
    const next = Math.max(0, Math.min(duration, seconds));
    setTime(next);
    playerRef.current?.setCurrentTime(next).catch(() => {});
  };

  return (
    <div className="rmOS" onPointerDown={(e) => e.stopPropagation()}>
      <style>{CSS}</style>

      {/* ---------- title bar ---------- */}
      <header className="rmBar">
        <b className="rmApp">Pr</b>
        <span className="rmWorkspace">Editing</span>
        <span className="rmProject">Portfolio / Sequence {String(track + 1).padStart(2, '0')}</span>
        <button type="button" className="rmExit" onClick={onSleep}>Back to room</button>
      </header>

      <div className={`rmBody${theatre ? ' rmTheatre' : ''}`}>
        {/* ---------- playlist ---------- */}
        <aside className="rmList">
          <div className="rmListHead">
            Project: Films <span>{REELS.length}</span>
          </div>
          <div className="rmScroll">
            {REELS.map((r, i) => (
              <button
                key={r.id}
                aria-label={`Play ${r.client}`}
                className={`rmItem${i === track ? ' rmOn' : ''}`}
                onClick={() => setTrack(i)}
              >
                <span className="rmThumb">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.poster} alt="" draggable={false} />
                  {i === track && playing && (
                    <span className="rmEq">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </span>
                <span className="rmMeta">
                  <b>{String(i + 1).padStart(2, '0')}</b>
                </span>
              </button>
            ))}
          </div>
        </aside>

        {/* ---------- stage ---------- */}
        <section className="rmStage">
          <div className="rmCanvas">
          <iframe
            ref={iframeRef}
            src={embedSrc(REELS[booted].id)}
            title="Reel"
            style={reel.rotate ? rotStyle(reel.rotate) : undefined}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
            frameBorder="0"
          />
          <span className="rmGlass" />
          {!started && (
            <div className="rmPoster">
              <img src={reel.poster} alt={reel.name} />
              {delayed && <a href={`https://vimeo.com/${reel.id}`} target="_blank" rel="noreferrer">Watch on Vimeo ↗</a>}
            </div>
          )}
          </div>
          <div className="rmProgram">Program <span>{clock(time)} / {clock(duration)}</span></div>
        </section>
        <aside className="rmInspector">
          <div className="rmListHead">Effect Controls</div>
          <div className="rmProperty">Motion <span>▾</span></div>
          <div className="rmValue">Scale <span>100%</span></div>
          <div className="rmValue">Rotation <span>{reel.rotate ?? 0}°</span></div>
          <div className="rmProperty">Audio <span>▾</span></div>
          <div className="rmValue">Volume <span>{muted ? 'Muted' : Math.round(volume * 100) + '%'}</span></div>
          <div className="rmProperty">Playback</div>
          <div className="rmValue">Status <span>{playing ? 'Playing' : 'Paused'}</span></div>
        </aside>
      </div>

      {/* ---------- transport ---------- */}
      <footer className="rmCtl">
        <SequenceTimeline reels={REELS} track={track} time={time} duration={duration} playing={playing} muted={muted}
          onTrack={setTrack} onSeek={seekTo} onScrub={active => { scrubbing.current = active; }} onMute={toggleMute} />
        <div className="rmSeek">
          <span className="rmBuf" style={{ width: `${buffered * 100}%` }} />
          <span className="rmPlay" style={{ width: `${pct}%` }} />
          <input
            type="range"
            min={0}
            max={duration || 0.001}
            step={0.05}
            value={Math.min(time, duration || 0)}
            aria-label="Seek"
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); scrubbing.current = true; }}
            onPointerUp={() => (scrubbing.current = false)}
            onPointerCancel={() => (scrubbing.current = false)}
            onBlur={() => (scrubbing.current = false)}
            onChange={e => seekTo(Number(e.target.value))}
          />
        </div>

        <div className="rmRow">
          <div className="rmKeys">
            <button onClick={() => step(-1)} title="Previous (P)">
              ⏮
            </button>
            <button onClick={() => seekBy(-10)} title="Back 10s (←)">
              ⏪
            </button>
            <button className="rmBig" onClick={toggle} title="Play / pause (Space)">
              {playing ? '❚❚' : '▶'}
            </button>
            <button onClick={() => seekBy(10)} title="Forward 10s (→)">
              ⏩
            </button>
            <button onClick={() => step(1)} title="Next (N)">
              ⏭
            </button>
            <span className="rmTime">
              {clock(time)} <i>/</i> {clock(duration)}
            </span>
          </div>

          <div className="rmKeys rmRight">
            <button
              className={loop ? 'rmActive' : ''}
              onClick={() => setLoop((l) => !l)}
              title="Loop this reel"
            >
              ⟲
            </button>
            <button onClick={toggleMute} title="Mute (M)">
              {muted || volume === 0 ? '🔇' : volume < 0.5 ? '🔉' : '🔊'}
            </button>
            <input
              className="rmVol"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => applyVolume(Number(e.target.value))}
            />
            <button
              className={theatre ? 'rmActive' : ''}
              onClick={() => setTheatre((t) => !t)}
              title="Theatre mode"
            >
              ⤢
            </button>
          </div>
        </div>
      </footer>

    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel styling                                                       */
/* ------------------------------------------------------------------ */

const CSS = /* css */ `
.rmOS{position:absolute;inset:0;display:flex;flex-direction:column;
  font:500 13px/1.3 ui-monospace,"SF Mono",Menlo,Consolas,monospace;
  color:#cfc6da;background:#07070b;letter-spacing:.03em;
  user-select:none;-webkit-user-select:none;overflow:hidden;}
.rmOS *{box-sizing:border-box;}
.rmOS button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;padding:0;}

.rmBar{flex:0 0 ${BAR_H}px;display:flex;align-items:center;gap:14px;padding:0 14px;
  background:linear-gradient(#191622,#111017);border-bottom:1px solid #241f30;}
.rmBar .rmExit{margin-left:auto;}
.rmOS .rmExit{margin-left:auto;color:#f2efeb;padding:6px 12px;border:1px solid #605969;}
.rmOS .rmExit:hover{border-color:#f2efeb;}

.rmBody{flex:1 1 auto;display:flex;min-height:0;}

.rmList{flex:0 0 ${SIDE_W}px;display:flex;flex-direction:column;min-height:0;
  background:#0b0a10;border-right:1px solid #1d1926;transition:margin-left .28s ease;}
.rmTheatre .rmList{margin-left:-${SIDE_W}px;}
.rmListHead{flex:0 0 28px;display:flex;align-items:center;gap:8px;padding:0 14px;
  font-size:10px;letter-spacing:.24em;color:#5d5570;border-bottom:1px solid #1a1622;}
.rmListHead span{color:#b750ff;}
.rmScroll{flex:1 1 auto;overflow-y:auto;padding:6px;}
.rmScroll::-webkit-scrollbar{width:6px;}
.rmScroll::-webkit-scrollbar-thumb{background:#2a2338;border-radius:3px;}

.rmItem{display:flex;align-items:center;gap:10px;width:100%;padding:6px;border-radius:6px;
  text-align:left;transition:background .16s ease;}
.rmItem:hover{background:#171325;}
.rmItem.rmOn{background:linear-gradient(90deg,rgba(183,80,255,.22),rgba(183,80,255,.04));
  box-shadow:inset 2px 0 0 #b750ff;}
.rmThumb{position:relative;flex:0 0 62px;height:36px;border-radius:4px;overflow:hidden;background:#000;}
.rmThumb img{width:100%;height:100%;object-fit:cover;opacity:.72;}
.rmItem.rmOn .rmThumb img{opacity:1;}
.rmMeta{display:flex;flex-direction:column;gap:2px;min-width:0;}
.rmMeta b{font-size:11px;letter-spacing:.12em;color:#e6def0;font-weight:600;}
.rmMeta em{font-size:10px;font-style:normal;color:#736a85;letter-spacing:.06em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px;}

.rmEq{position:absolute;right:4px;bottom:4px;display:flex;gap:2px;align-items:flex-end;height:11px;}
.rmEq i{width:2px;background:#b750ff;animation:rmEq .9s ease-in-out infinite;}
.rmEq i:nth-child(2){animation-delay:.18s;}
.rmEq i:nth-child(3){animation-delay:.36s;}
@keyframes rmEq{0%,100%{height:3px}50%{height:11px}}

.rmStage{position:relative;flex:1 1 auto;background:#000;min-width:0;}
.rmStage iframe{position:absolute;inset:0;width:100%;height:100%;border:0;}
.rmPoster{position:absolute;inset:0;background:#09080a;display:grid;place-items:center;pointer-events:none;}
.rmPoster img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;}
.rmPoster a{position:relative;padding:15px 20px;background:#131114;color:#f4f1ec;pointer-events:auto; font-size:18px;}
.rmGlass{position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(118deg,rgba(255,255,255,.05) 0%,rgba(255,255,255,0) 34%),
             radial-gradient(120% 90% at 50% 45%,rgba(0,0,0,0) 55%,rgba(0,0,0,.45) 100%);}
.rmCtl{flex:0 0 ${CTL_H}px;padding:9px 16px 6px;background:linear-gradient(#0d0c13,#08080c);
  border-top:1px solid #1d1926;}

.rmSeek{position:relative;height:16px;display:flex;align-items:center;}
.rmSeek::before{content:"";position:absolute;left:0;right:0;height:4px;border-radius:2px;background:#221d2e;}
.rmBuf,.rmPlay{position:absolute;left:0;height:4px;border-radius:2px;pointer-events:none;}
.rmBuf{background:#332a44;}
.rmPlay{background:linear-gradient(90deg,#7a3cff,#b750ff);box-shadow:0 0 10px rgba(183,80,255,.6);}
.rmSeek input{position:relative;width:100%;height:16px;margin:0;background:none;
  -webkit-appearance:none;appearance:none;cursor:pointer;}
.rmSeek input::-webkit-slider-runnable-track{height:16px;background:none;}
.rmSeek input::-webkit-slider-thumb{-webkit-appearance:none;width:11px;height:11px;margin-top:2px;
  border-radius:50%;background:#fff;box-shadow:0 0 8px rgba(183,80,255,.9);}
.rmSeek input::-moz-range-track{height:16px;background:none;}
.rmSeek input::-moz-range-thumb{width:11px;height:11px;border:0;border-radius:50%;background:#fff;}

.rmRow{display:flex;align-items:center;margin-top:6px;}
.rmKeys{display:flex;align-items:center;gap:4px;}
.rmRight{margin-left:auto;}
.rmKeys button{width:30px;height:26px;border-radius:5px;font-size:12px;color:#9b90ad;
  transition:background .15s ease,color .15s ease;}
.rmKeys button:hover{background:#1c1728;color:#efe8f8;}
.rmKeys button.rmActive{color:#b750ff;background:rgba(183,80,255,.14);}
.rmKeys .rmBig{width:36px;height:26px;font-size:13px;color:#efe8f8;background:#1c1728;}
.rmKeys .rmBig:hover{background:#2a2038;}
.rmTime{margin-left:12px;font-size:11px;color:#8b81a0;letter-spacing:.1em;}
.rmTime i{font-style:normal;opacity:.4;padding:0 3px;}

.rmVol{width:88px;height:16px;margin:0 4px;-webkit-appearance:none;appearance:none;
  background:none;cursor:pointer;}
.rmVol::-webkit-slider-runnable-track{height:3px;border-radius:2px;background:#2a2338;}
.rmVol::-webkit-slider-thumb{-webkit-appearance:none;width:9px;height:9px;margin-top:-3px;
  border-radius:50%;background:#b750ff;}
.rmVol::-moz-range-track{height:3px;border-radius:2px;background:#2a2338;}
.rmVol::-moz-range-thumb{width:9px;height:9px;border:0;border-radius:50%;background:#b750ff;}

.rmOS{font-family:Arial,sans-serif;font-size:16px;letter-spacing:0;color:#d1d2d5;background:#252628;}
.rmBar{background:#202123;border-color:#111;gap:18px;}
.rmApp{display:grid;place-items:center;width:27px;height:27px;border-radius:4px;background:#382858;color:#cabaff;font-size:19px;}
.rmWorkspace{color:#fff;border-bottom:2px solid #63aaff;padding:7px 0;font-weight:600;}
.rmProject{color:#b6b8bc;font-size:14px;}
.rmList,.rmInspector{background:#292a2d;border:1px solid #151515;}
.rmListHead{color:#e7e8ec;background:#343538;font-size:14px;letter-spacing:0;border-bottom:1px solid #111;}
.rmListHead span{margin-left:auto;color:#aaa;}
.rmScroll{padding:5px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;align-content:start;}
.rmItem{flex-direction:column;gap:4px;align-items:stretch;padding:4px;border-radius:2px;}
.rmThumb{flex:auto;height:68px;border-radius:0;}
.rmMeta b{font-size:13px;color:#ddd;}
.rmItem.rmOn{background:#274665;box-shadow:inset 0 0 0 1px #65aaff;}
.rmStage{display:flex;flex-direction:column;border:2px solid #4b8cca;overflow:hidden;}
.rmCanvas{position:relative;flex:1;min-height:0;container-type:size;background:#080809;}
.rmProgram{order:-1;display:flex;justify-content:space-between;background:#38393b;padding:5px 10px;font-size:14px;}
.rmInspector{width:${INSPECT_W}px;flex:none;}
.rmProperty,.rmValue{display:flex;justify-content:space-between;padding:9px 12px;border-bottom:1px solid #414144;}
.rmProperty{color:#f2f2f2;background:#353638;font-size:14px;}
.rmValue{font-size:13px;}
.rmValue span{color:#73b4f5;}
.rmTheatre .rmInspector{display:none;}
.rmCtl{background:#292a2d;padding:3px 8px;border-top:3px solid #111;}
.rmSequence{border:1px solid #111;background:#202123;--track-rows:24px 26px 42px 34px 20px;}
.rmSequenceBar{height:30px;display:flex;align-items:center;gap:10px;background:#333437;overflow:hidden;}
.rmSequenceLabel{font-size:13px;color:#e1e2e4;padding:0 10px;}
.rmSequenceTabs{display:flex;height:100%;gap:2px;flex:1;min-width:0;}
.rmSequenceTabs button{display:flex;align-items:center;gap:6px;flex:1;min-width:0;justify-content:center;font-size:13px;background:#27282b;color:#aeb1b7;border-bottom:2px solid transparent;}
.rmSequenceTabs button img{width:31px;height:20px;object-fit:cover;}
.rmSequenceTabs button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rmSequenceTabs button:hover{background:#40444b;color:#fff;}
.rmSequenceTabs button[aria-pressed=true]{background:#414852;border-bottom-color:#68b4ff;color:#fff;}
.rmTimecode{font:600 16px/1 ui-monospace,monospace;color:#81c1ff;font-variant-numeric:tabular-nums;padding:0 12px;}
.rmSequenceGrid{display:grid;grid-template-columns:118px minmax(0,1fr);grid-template-rows:var(--track-rows);}
.rmTrackHeader{grid-column:1;display:flex;align-items:center;gap:7px;padding:0 7px;background:#303135;border-right:1px solid #111;border-bottom:1px solid #151619;font-size:12px;}
.rmTrackHeader b{font-size:12px;color:#c5c8cd;padding:3px 5px;border:1px solid #4c4e52;border-radius:2px;}
.rmTrackHeader span{color:#a9adb1;}
.rmTrackHeader .rmTrackMuted{color:#f5cf7b;background:#4d442e;border-color:#99874d;}
.rmTrackHeader button{width:22px;height:20px;border:1px solid #55595d;border-radius:2px;margin-left:auto;font:600 12px Arial;}
.rmTrackHeader button:hover{background:#52555a;color:#fff;}
.rmTrackSelected b{background:#3b6d9e;border-color:#588ebd;color:#fff;}
.rmRulerHeader{font:11px/1 monospace;justify-content:space-between;background:#292b2e;}
.rmRulerHeader b{color:#80bdff;border:none;padding:0;}
.rmTrackArea{grid-column:2;grid-row:1 / 6;display:grid;grid-template-rows:var(--track-rows);position:relative;overflow:hidden;
  background-color:#25272a;background-image:linear-gradient(to right,#47494c 1px,transparent 1px);background-size:var(--tick-width) 100%;}
.rmTimeRuler{position:relative;overflow:hidden;border-bottom:1px solid #686b6f;background-color:#35373a;
  background-image:linear-gradient(90deg,#94989c 1px,transparent 1px),linear-gradient(90deg,#72767b 1px,transparent 1px);
  background-size:var(--tick-width) 8px,calc(var(--tick-width) / 5) 4px;background-position:left bottom;background-repeat:repeat-x;}
.rmTimeRuler span{position:absolute;top:3px;translate:-50% 0;color:#c1c4c8;font:11px/1 monospace;white-space:nowrap;}
.rmTimeRuler span:first-child{translate:3px 0;}
.rmTimeRuler span:nth-last-child(2){translate:calc(-100% - 3px) 0;}
.rmTimeRuler input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize;}
.rmTimeRuler input:disabled{cursor:default;}
.rmTimeRuler:focus-within{outline:1px solid #5baeff;outline-offset:-1px;}
.rmLane{border-bottom:1px solid #141518;min-width:0;overflow:hidden;padding:2px 0;}
.rmEffectRegion,.rmVideoRegion,.rmAudioRegion{height:100%;overflow:hidden;border-radius:2px;border:1px solid;min-width:0;}
.rmEffectRegion{display:flex;align-items:center;gap:8px;background:#67597e;border-color:#9788ad;color:#f0edf5;padding:0 7px;font-size:12px;white-space:nowrap;}
.rmEffectRegion>span:first-child{font-style:italic;font-weight:bold;padding-right:8px;border-right:1px solid #ab9dbf;}
.rmEffectValue{margin-left:auto;color:#ddd3e9;}
.rmVideoRegion{display:flex;flex-direction:column;background:#2f537c;border-color:#77a0c8;}
.rmRegionTitle{display:flex;align-items:center;justify-content:space-between;gap:12px;font:12px/1.2 Arial;padding:1px 6px;color:#e1edf9;background:#456d96;}
.rmRegionTitle b{font-weight:600;white-space:nowrap;}
.rmFilmstrip{flex:1;min-height:0;display:flex;gap:1px;overflow:hidden;background:#172f47;}
.rmFilmstrip button{min-width:0;display:flex;align-items:center;gap:5px;overflow:hidden;background:#3c6287;color:#e5f0fa;font:10px/1 monospace;text-align:left;}
.rmFilmstrip button img{width:34px;height:100%;object-fit:cover;opacity:.85;flex:none;}
.rmFilmstrip button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rmFilmstrip button[aria-current=true]{background:#5a89b6;}
.rmFilmstrip button:enabled:hover{background:#78a9d7;color:#101c2b;}
.rmFilmstrip button:disabled{cursor:default;}
.rmAudioRegion{position:relative;background:#285c4e;border-color:#5d9482;display:flex;flex-direction:column;}
.rmAudioRegion span{padding:1px 6px;font:11px/1 Arial;color:#b9ead7;background:#397463;white-space:nowrap;}
.rmAudioRegion svg{flex:1;width:100%;min-height:0;display:block;stroke:#a1dcca;stroke-width:1;fill:none;}
.rmAudioRegion svg .rmWaveBase{stroke:#6fba9e;stroke-width:.5;}
.rmAudioRegion[data-muted=true] svg{opacity:.55;}
.rmEmptyLane{background:#ffffff03;}
.rmPlayhead{position:absolute;top:0;bottom:0;width:1px;background:#62b6ff;box-shadow:0 0 1px #a4dcff;pointer-events:none;z-index:2;}
.rmPlayhead i{position:absolute;top:13px;left:-4px;width:9px;height:11px;background:#69baff;clip-path:polygon(0 0,100% 0,100% 65%,50% 100%,0 65%);}
.rmSequenceFoot{height:15px;display:flex;gap:8px;padding:3px 5px;align-items:center;background:#18191b;color:#8a8d90;font:10px/1 monospace;}
.rmSequenceOverview{height:7px;flex:1;position:relative;border:1px solid #55575c;background:#222328;}
.rmSequenceOverview i{height:100%;display:block;background:#435d75;}
.rmSequenceOverview b{position:absolute;top:-2px;bottom:-2px;width:1px;background:#76c2ff;}
.rmSeek{height:12px;}.rmRow{margin-top:1px;}.rmKeys button{height:23px;border-radius:2px;}

`;

/* ------------------------------------------------------------------ */
/* 3D glass                                                            */
/* ------------------------------------------------------------------ */

/** Inner glass area, inside the bezel. */
const GW = MON.width - MON.bezel * 2;
const GH = MON.height - MON.bezel * 2;

/**
 * drei's transform mode maps 1 CSS pixel to (distanceFactor || 10) / 400
 * world units, i.e. 40 px per metre, before the group's own scale. So a panel
 * authored at PX_W pixels lands on the glass at exactly this scale.
 *
 * PX_W x PX_H is 1474 x 600 — the glass aspect (0.978 : 0.398) to within a
 * pixel, so nothing is stretched.
 */
const PANEL_SCALE = (GW * 40) / PX_W;

const WORLD = new THREE.Vector3(MON.x, MON.y, MON.z + MON.face);

export default function MonitorScreen() {
  const on = useMonitor((s) => s.on);
  const sleep = useMonitor((s) => s.sleep);
  const setView = useStudioView((s) => s.setView);

  const [direct, setDirect] = useState(false);
  // The room's hit volume sits in front of the glass until you are at the desk,
  // so the hover tell has to listen to it as well as to the glass itself.
  const viaVolume = useStudioUI((s) => s.hover === 'work');
  const hover = direct || viaVolume;
  const setHover = setDirect;

  // The baked editor desktop. It stays on the glass even while the player is
  // mounted — the DOM panel covers it completely, and leaving it lit means the
  // monitor never blacks out if the camera swings away mid-playback.
  const idle = useMemo(() => {
    const t = screenTexture();
    return new THREE.MeshBasicMaterial({
      map: t,
      toneMapped: false,
      fog: false,
      color: new THREE.Color(1.28, 1.28, 1.28),
    });
  }, []);

  useEffect(() => {
    document.body.style.cursor = hover && !on ? 'pointer' : '';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hover, on]);

  const enter = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (on || e.delta > 6) return;
      setView('monitor');
    },
    [on, setView]
  );

  const exit = useCallback(() => {
    sleep();
    setView('hero');
  }, [sleep, setView]);

  /**
   * The DOM panel has no depth buffer, so once the camera swings behind the
   * desk it would float over the whole room. Hidden by hand from the render
   * loop rather than by unmounting — unmounting would tear down the iframe and
   * restart the video every time the user orbited past.
   */
  const wrap = useRef<HTMLDivElement>(null);
  const toCam = useRef(new THREE.Vector3());
  useFrame(({ camera }) => {
    const el = wrap.current;
    if (!el) return;
    toCam.current.copy(camera.position).sub(WORLD);
    const dist = toCam.current.length();
    const facing = toCam.current.z / (dist || 1); // glass normal is +Z
    const show = facing > 0.15 && dist < 4.2;
    const want = show ? 'visible' : 'hidden';
    if (el.style.visibility !== want) {
      el.style.visibility = want;
      el.style.pointerEvents = show ? 'auto' : 'none';
    }
  });

  const bezel = plain('#0d0d10', 0.5, 0.2);
  const edge = glow(C.screen, 2.2, 'device');
  const b = MON.bezel;

  return (
    <group position={[MON.x, MON.y, MON.z]}>
      {/* the glass — also the click target */}
      <mesh
        position={[0, 0, MON.face]}
        material={idle}
        onClick={enter}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
        }}
        onPointerOut={() => setHover(false)}
      >
        <planeGeometry args={[GW, GH]} />
      </mesh>

      {/* flat bezel ring, so the glass reads as one plane against the curved shell */}
      <Slab size={[MON.width, b, 0.014]} position={[0, GH / 2 + b / 2, MON.face - 0.006]} material={bezel} />
      <Slab size={[MON.width, b, 0.014]} position={[0, -GH / 2 - b / 2, MON.face - 0.006]} material={bezel} />
      <Slab size={[b, MON.height, 0.014]} position={[-GW / 2 - b / 2, 0, MON.face - 0.006]} material={bezel} />
      <Slab size={[b, MON.height, 0.014]} position={[GW / 2 + b / 2, 0, MON.face - 0.006]} material={bezel} />

      {/*
        Hover tell: a hairline round the bezel rather than a glow card. A card
        big enough to read as a highlight is also big enough to fill the frame
        with additive haze once the camera is up against the glass.
      */}
      {hover && !on && (
        <group position={[0, 0, MON.face - 0.004]}>
          <Slab size={[MON.width + 0.01, 0.005, 0.01]} position={[0, MON.height / 2 + 0.004, 0]} material={edge} />
          <Slab size={[MON.width + 0.01, 0.005, 0.01]} position={[0, -MON.height / 2 - 0.004, 0]} material={edge} />
          <Slab size={[0.005, MON.height, 0.01]} position={[-MON.width / 2 - 0.002, 0, 0]} material={edge} />
          <Slab size={[0.005, MON.height, 0.01]} position={[MON.width / 2 + 0.002, 0, 0]} material={edge} />
        </group>
      )}

      {on && (
        <Html
          transform
          position={[0, 0, MON.face + 0.002]}
          scale={PANEL_SCALE}
          zIndexRange={[40, 0]}
          style={{ width: PX_W, height: PX_H }}
        >
          <div
            ref={wrap}
            style={{ width: PX_W, height: PX_H, position: 'relative', overflow: 'hidden' }}
          >
            <ReelPlayer onSleep={exit} />
          </div>
        </Html>
      )}
    </group>
  );
}
