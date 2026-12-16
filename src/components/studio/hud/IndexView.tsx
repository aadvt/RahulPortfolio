'use client';

/**
 * The whole portfolio as one scrolling page.
 *
 * Three jobs:
 *  - a fast path for anyone who would rather read than walk (recruiters);
 *  - the fallback when WebGL is unavailable or the scene throws;
 *  - real, server-rendered text for search engines and screen readers. It is
 *    always in the DOM — closed it is just clipped away and `inert`.
 */

import { useEffect, useRef, useState } from 'react';
import styles from './studio.module.css';
import { useMobileFilm } from '../mobileFilm';
import { STOPS, STOP_BY_ID, goToStop, useStudioUI, useStop, type StopId } from '../stops';
import { WorkContent, AboutContent, ArchiveContent, ServicesContent, FeedbackContent, ContactContent } from './Content';

/** Room left above a section after a jump, clear of the fixed close button. */
const JUMP_OFFSET = 84;

const SECTIONS: { id: StopId; render: () => React.ReactNode }[] = [
  { id: 'about', render: () => <AboutContent /> },
  { id: 'work', render: () => <WorkContent inIndex /> },
  { id: 'archive', render: () => <ArchiveContent /> },
  { id: 'feedback', render: () => <FeedbackContent /> },
  { id: 'rack', render: () => <ServicesContent inIndex /> },
  { id: 'contact', render: () => <ContactContent /> },
];

export default function IndexView() {
  const mobile = useMobileFilm();
  const open = useStudioUI((s) => s.listOpen);
  const failed = useStudioUI((s) => s.failed);
  const setOpen = useStudioUI((s) => s.setListOpen);
  const here = useStop();
  const main = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<StopId>('about');

  // Opening the index lands on whatever you were looking at in the room.
  useEffect(() => {
    if (!open) return;
    const id = here.id === 'home' ? 'about' : here.id;
    const el = main.current?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    if (el && main.current) main.current.scrollTo({ top: el.offsetTop - JUMP_OFFSET });
    setSeen(id);
  }, [open, here.id]);

  // Highlight the section being read in the side list: the last one whose top
  // has scrolled past the jump line.
  useEffect(() => {
    const root = main.current;
    if (!root || !open) return;
    const onScroll = () => {
      const line = root.scrollTop + JUMP_OFFSET + 8;
      let current: StopId = 'about';
      root.querySelectorAll<HTMLElement>('[data-section]').forEach((el) => {
        if (el.offsetTop <= line) current = el.dataset.section as StopId;
      });
      setSeen(current);
    };
    onScroll();
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => root.removeEventListener('scroll', onScroll);
  }, [open]);

  useEffect(() => {
    if (!open || failed) return;
    const onKey = (e: KeyboardEvent) => {
      if (useStudioUI.getState().writing) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, failed, setOpen]);

  return (
    <section
      className={`${styles.list} ${open ? styles.listOn : ''}`}
      aria-label="Portfolio index"
      aria-hidden={!open}
      inert={!open}
    >
      {!failed && (
        <button type="button" className={`${styles.btn} ${styles.listClose}`} onClick={() => setOpen(false)}>
          Back to room
        </button>
      )}

      <aside className={styles.listSide}>
        <ul className={styles.listNav}>
          {STOPS.filter((s) => s.id !== 'home').map((s) => (
            <li key={s.id}>
              <a
                href={`#index-${s.id}`}
                className={seen === s.id ? styles.listNavOn : ''}
                onClick={(e) => {
                  e.preventDefault();
                  const el = main.current?.querySelector<HTMLElement>(`[data-section="${s.id}"]`);
                  if (el && main.current) main.current.scrollTo({ top: el.offsetTop - JUMP_OFFSET, behavior: 'smooth' });
                }}
              >
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </aside>

      <div className={styles.listMain} ref={main}>
        {failed && (
          <p className={styles.failNote}>
            The 3D studio is unavailable on this device. Browse the portfolio below.
          </p>
        )}
        {SECTIONS.map(({ id, render }) => (
          <article key={id} id={`index-${id}`} data-section={id} className={styles.listSection}>
            {!failed && (
              <header className={styles.listSectionHead}>
                <button type="button" className={styles.listVisit} onClick={() => goToStop(id)}
                  aria-label={`View ${STOP_BY_ID[id].title} in the studio`}>
                  {mobile && id === 'work' ? 'Phone' : STOP_BY_ID[id].object} ↗
                </button>
              </header>
            )}
            {render()}
          </article>
        ))}
      </div>
    </section>
  );
}
