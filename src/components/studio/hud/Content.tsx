'use client';

/**
 * The portfolio itself, as DOM. Each stop's content is one component, rendered
 * in two places: the side panel when you are standing at that stop, and the
 * full-page index (which doubles as the no-WebGL / screen-reader fallback).
 *
 * `--d` groups each panel's short reveal sequence.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight, Check, Copy, Mail, PenLine, Play, X } from 'lucide-react';
import styles from './studio.module.css';
import { PROFILE, SERVICES, FEEDBACK, goToStop, useStudioUI, type StopId } from '../stops';
import { REELS } from '../media';
import { useMonitor } from '../monitor';

const d = (n: number) => ({ '--d': n }) as CSSProperties;

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** "Darktrace, Powerade, … and Revolut" — the showreel is not a client. */
const CLIENTS = (() => {
  const names = REELS.filter((r) => r.client !== 'SHOWREEL').map((r) => titleCase(r.client));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('');
})();

/* ------------------------------------------------------------------ */
/* 02 Work                                                             */
/* ------------------------------------------------------------------ */

export function WorkContent({ inIndex = false }: { inIndex?: boolean }) {
  const setTrack = useMonitor((s) => s.setTrack);
  const failed = useStudioUI(s => s.failed);
  return (
    <>
      <h2 className={styles.h} style={d(0)}>
        Selected <em>films</em>
      </h2>
      <p className={styles.lede} style={d(1)}>
        Campaign edits for {CLIENTS}.
      </p>
      <ul className={styles.reels} style={d(2)}>
        {REELS.map((r, i) => (
          <li key={r.id} className={styles.reel}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={r.poster} alt="" loading="lazy" />
            <span>
              <b>{r.client}</b>
              <em>{r.name}</em>
            </span>
            {inIndex && !failed ? (
              <button
                type="button"
                onClick={() => {
                  setTrack(i);
                  goToStop('work');
                }}
              >
                Play in room →
              </button>
            ) : (
              <a href={`https://vimeo.com/${r.id}`} target="_blank" rel="noreferrer">
                Vimeo ↗
              </a>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 01 About                                                            */
/* ------------------------------------------------------------------ */

function EmailAddress() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(PROFILE.email);
      setCopied(true);
    } catch {
      window.location.href = `mailto:${PROFILE.email}`;
    }
  }

  return (
    <div className={styles.idEmail}>
      <a href={`mailto:${PROFILE.email}`}><Mail size={15} aria-hidden /> {PROFILE.email}</a>
      <button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy email'} title="Copy email">
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      </button>
    </div>
  );
}

export function AboutContent() {
  const failed = useStudioUI(s => s.failed);
  return (
    <>
      <div className={styles.aboutTop} style={d(0)}>
        <figure className={styles.polaroid} style={{ margin: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PROFILE.portrait} alt={`Portrait of ${PROFILE.name}`} loading="lazy" />
        </figure>
        <div>
          <h2 className={styles.h}>{PROFILE.name}</h2>
          <p className={styles.aboutRole}>{PROFILE.role}</p>
          <a href={PROFILE.instagram.url} target="_blank" rel="noreferrer" aria-label="Rahul on Instagram">
            {PROFILE.instagram.handle} <ArrowUpRight size={14} aria-hidden />
          </a>
        </div>
      </div>

      <p className={styles.lede} style={d(1)}>
        {PROFILE.intro[1]}
      </p>
      <EmailAddress />
      {!failed && <button type="button" className={styles.cta} style={d(2)} onClick={() => goToStop('work')}>
        Watch films <Play size={17} fill="currentColor" aria-hidden />
      </button>}
    </>
  );
}

export function FeedbackContent() {
  return (
    <>
      <h2 className={styles.h}>Client <em>notes</em></h2>
      {FEEDBACK.map((f, i) => (
        <figure key={f.name} className={styles.quote} style={d(1 + i)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={f.avatar} alt="" loading="lazy" />
          <div>
            <blockquote>“{f.quote}”</blockquote>
            <figcaption>{f.name}</figcaption>
          </div>
        </figure>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 03 Archive                                                          */
/* ------------------------------------------------------------------ */

export function ArchiveContent() {
  const films = REELS.slice(1);
  const [selected, select] = useState(0);
  const [playing, play] = useState(false);
  const film = films[selected];
  const indexOpen = useStudioUI(s => s.listOpen);
  useEffect(() => {
    if (!indexOpen) play(false);
  }, [indexOpen]);
  return (
    <>
      <h2 className={styles.h}>Campaign <em>stills</em></h2>
      <div className={styles.projection}>
        {playing ? (
          <iframe key={film.id} title={film.name} src={`https://player.vimeo.com/video/${film.id}?autoplay=1&playsinline=1&dnt=1`}
            allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
        ) : (
          <button type="button" onClick={() => play(true)} aria-label={`Play ${film.name}`}>
            <img src={film.poster} alt="" loading="lazy" /><span>Play film</span>
          </button>
        )}
      </div>
      <p className={styles.lede}>{film.client} / {film.name}</p>
      <div className={styles.contactStrip} aria-label="Campaign stills" role="group">
        {films.map((entry, i) => (
          <button key={entry.id} type="button" aria-pressed={selected === i}
            aria-label={`View ${entry.client}, ${entry.name}`}
            onClick={() => { select(i); play(false); }}>
            <img src={entry.poster} alt="" loading="lazy" />
            <span>{entry.client}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 04 Services                                                         */
/* ------------------------------------------------------------------ */

export function ServicesContent({ inIndex = false }: { inIndex?: boolean }) {
  const [indexOpen, setIndexOpen] = useState(0);
  const service = useStudioUI(s => s.service);
  const open = inIndex ? indexOpen : service;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (!inIndex && open >= 0) buttons.current[open]?.scrollIntoView({ block: 'nearest' });
  }, [open, inIndex]);
  return (
    <>
      <h2 className={styles.h} style={d(0)}>
        Services
      </h2>
      <ul className={styles.services} style={d(2)}>
        {SERVICES.map((s, i) => {
          const isOpen = open === i;
          return (
            <li key={s.title} className={`${styles.service} ${isOpen ? styles.serviceOpen : ''}`}>
              <button
                type="button"
                className={styles.serviceHead}
                ref={el => { buttons.current[i] = el; }}
                aria-expanded={isOpen}
                onClick={() => {
                  const next = isOpen ? -1 : i;
                  if (inIndex) setIndexOpen(next);
                  else useStudioUI.setState({ service: next });
                }}
              >
                <span className={styles.serviceNum}>{String(i + 1).padStart(2, '0')}</span>
                <span className={styles.serviceTitle}>{s.title}</span>
                <span className={styles.servicePlus} aria-hidden="true" />
              </button>
              <div className={styles.serviceBody} aria-hidden={!isOpen}>
                <div>
                  <ul>
                    {s.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" className={styles.cta} style={d(3)} onClick={() => {
        if (inIndex) document.getElementById('index-contact')?.scrollIntoView({ block: 'start' });
        else goToStop('contact');
      }}>
        Start a project <ArrowUpRight size={18} aria-hidden />
      </button>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 06 Contact                                                          */
/* ------------------------------------------------------------------ */

export function WriteButton({ inRoom = false }: { inRoom?: boolean }) {
  return (
    <button type="button" className={inRoom ? styles.writeButton : styles.cta}
      aria-haspopup="dialog" onClick={() => useStudioUI.setState({ writing: true })}>
      Write a letter <PenLine size={18} aria-hidden />
    </button>
  );
}

export function ContactContent() {
  return (
    <>
      <h2 className={styles.h}>Contact</h2>
      <p className={styles.status}><i aria-hidden /> {PROFILE.status}</p>
      <WriteButton />
    </>
  );
}

/** Keep the draft in the mounted dialog when the visitor returns to the room. */
export function LetterComposer() {
  const writing = useStudioUI(s => s.writing);
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState('');
  const close = useCallback(() => useStudioUI.setState({ writing: false }), []);
  useEffect(() => {
    if (!writing) return;
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, [writing]);

  return (
    <dialog ref={dialog} className={styles.stationery} aria-labelledby="letter-title" onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <form onSubmit={event => {
        event.preventDefault();
        const body = encodeURIComponent('Dear Rahul,\r\n\r\n' + message.trim());
        window.location.href = `mailto:${PROFILE.email}?subject=Project%20enquiry&body=${body}`;
      }}>
        <header>
          <h2 id="letter-title">Dear Rahul,</h2>
          <button type="button" aria-label="Close letter" title="Close letter" onClick={close}><X size={20} /></button>
        </header>
        <textarea aria-label="Your message" placeholder="I have a project in mind..." required maxLength={1000}
          value={message} onChange={e => setMessage(e.target.value)} />
        <button type="submit" disabled={!message.trim()}>
          Open in email app <ArrowUpRight size={18} aria-hidden />
        </button>
      </form>
    </dialog>
  );
}

export const CONTENT: Partial<Record<StopId, () => ReactNode>> = {
  work: () => <WorkContent />,
  about: () => <AboutContent />,
  archive: () => <ArchiveContent />,
  rack: () => <ServicesContent />,
};
