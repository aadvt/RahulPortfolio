'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react';
import { FEEDBACK } from '../stops';
import { stepNote, usePhoneNotes } from '../phoneNotes';
import { prefersReducedMotion } from '../interact';
import styles from './studio.module.css';

function Bubble({ note }: { note: (typeof FEEDBACK)[number] }) {
  return (
    <figure className={styles.phoneBubble}>
      <figcaption>{note.name}</figcaption>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={note.avatar} alt="" width={36} height={36} />
      <blockquote>{note.quote}</blockquote>
    </figure>
  );
}

export default function PhoneNotes({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const selected = usePhoneNotes((s) => s.index);
  const list = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<HTMLElement, number>());

  useEffect(() => () => usePhoneNotes.setState({ index: 0 }), []);

  useLayoutEffect(() => {
    const thread = list.current;
    if (!thread) return;
    const height = thread.offsetHeight;
    const next = new Map<HTMLElement, number>();
    const animate = positions.current.size > 0 && !prefersReducedMotion();
    // Positions relative to the phone, so expanding the thread lifts earlier messages.
    for (const bubble of thread.querySelectorAll('figure')) {
      const bottomRelative = bubble.offsetTop - height;
      next.set(bubble, bottomRelative);
      if (!animate) continue;
      bubble.getAnimations().forEach((animation) => animation.cancel());
      const before = positions.current.get(bubble);
      const delta = before === undefined ? 18 : before - bottomRelative;
      if (!delta) continue;
      bubble.animate(
        [{ transform: `translateY(${delta}px)`, opacity: before === undefined ? 0 : 1 }, { transform: 'none', opacity: 1 }],
        { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
    positions.current = next;
  }, [selected]);

  return (
    <section ref={anchor} className={styles.phoneNotes} aria-label="Client messages">
      <header className={styles.phoneNotesHeader}>
        <div className={styles.phoneNotesLabel}>
          <MessageCircle size={15} aria-hidden="true" />
          <h2>Client messages</h2>
          <span>{selected + 1} / {FEEDBACK.length}</span>
        </div>
        <div className={styles.phoneNotesArrows}>
          <button type="button" aria-label="Previous message" title="Previous message" disabled={selected === 0}
            onClick={() => stepNote(-1)}>
            <ChevronLeft size={19} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Next message" title="Next message" disabled={selected === FEEDBACK.length - 1}
            onClick={() => stepNote(1)}>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className={styles.phoneNotesWindow}>
        <div ref={list} className={styles.phoneNotesThread} role="log" aria-label="Incoming messages">
          {FEEDBACK.slice(0, selected + 1).map((note) => <Bubble key={note.name} note={note} />)}
        </div>
      </div>
    </section>
  );
}
