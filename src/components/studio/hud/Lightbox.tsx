'use client';

/**
 * Full-screen viewer for the archive. Mounted once at the room root and driven
 * by a store, because both the side panel and the index open it — and the
 * panel's backdrop-filter / clip-path would trap a position:fixed overlay
 * rendered inside it.
 */

import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { create } from 'zustand';
import styles from './studio.module.css';
import { printSlots } from '../catalog';
import { useMedia } from '../MediaProvider';

type Store = { latest: number; index: number | null; open: (i: number) => void; close: () => void; step: (d: number) => void };

export const useLightbox = create<Store>((set) => ({
  latest: 0,
  index: null,
  open: (index) => set({ index }),
  close: () => set({ index: null }),
  step: (d) => set((s) => (s.index === null ? s : { index: (s.index + d + printSlots.length) % printSlots.length })),
}));

export function PrintStrip() {
  const { prints: PRINTS } = useMedia();
  const latest = useLightbox(s => s.latest);
  const open = useLightbox(s => s.open);
  return (
    <div className={styles.printStrip} role="group" aria-label="Campaign photos">
      {PRINTS.map((photo, i) => (
        <button key={photo.id} type="button" onClick={() => open(i)} aria-label={`Enlarge ${photo.client} photo`}
          title={photo.name} aria-current={latest === i ? 'true' : undefined}>
          <img src={photo.thumbnail} alt="" />
        </button>
      ))}
    </div>
  );
}

export default function Lightbox() {
  const { prints: PRINTS } = useMedia();
  const index = useLightbox((s) => s.index);
  const close = useLightbox((s) => s.close);
  const step = useLightbox((s) => s.step);
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const visible = index !== null;
  useEffect(() => {
    if (visible) dialog.current?.showModal();
  }, [visible]);

  // Owns the keyboard while it is up (capture phase, so the room's own
  // Esc / arrow handlers never see these keys).
  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      const map: Record<string, () => void> = { Escape: close, ArrowRight: () => step(1), ArrowLeft: () => step(-1) };
      const fn = map[e.key];
      if (!fn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fn();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [index, close, step]);

  if (index === null) return null;
  const photo = PRINTS[index];

  return (
    <dialog ref={dialog} className={styles.lightbox} aria-label="Campaign photos"
      onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}
      onTouchStart={e => {
        const touch = e.touches[0];
        start.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchEnd={e => {
        if (!start.current) return;
        const touch = e.changedTouches[0];
        const dx = touch.clientX - start.current.x;
        if (Math.abs(dx) > Math.max(44, Math.abs(touch.clientY - start.current.y))) step(dx < 0 ? 1 : -1);
        start.current = null;
      }}>
      <button className={styles.lightboxClose} type="button" onClick={close} aria-label="Close photo" title="Close photo"><X /></button>
      <img key={index} src={photo.poster} alt={`${photo.client}: ${photo.name}`} />
      <div className={styles.lightboxBar}>
        <button type="button" aria-label="Previous photo" title="Previous photo" onClick={() => step(-1)}>
          <ChevronLeft />
        </button>
        <span aria-live="polite">
          {photo.client} · {index + 1} / {PRINTS.length}
        </span>
        <button type="button" aria-label="Next photo" title="Next photo" onClick={() => step(1)}>
          <ChevronRight />
        </button>
      </div>
    </dialog>
  );
}
