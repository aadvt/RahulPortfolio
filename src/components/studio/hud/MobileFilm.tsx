'use client';

import { useEffect, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { REELS } from '../media';
import { useMonitor } from '../monitor';
import { useStudioView } from '../views';
import { usePhoneFocus } from '../mobileFilm';
import styles from './studio.module.css';

export default function MobileFilm() {
  const [portrait, setPortrait] = useState(false);
  const [landscape, setLandscape] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(orientation: landscape)');
    const update = () => setLandscape(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const track = useMonitor(s => s.track);
  // Ask for the turn only once the camera has pushed into the phone.
  const focused = usePhoneFocus(s => s.focused);
  const film = REELS[track];
  return (
    <>
      {focused && <div className={styles.rotateFilm}>
        <RotateCw size={20} aria-hidden="true" />
        <span>Rotate to watch</span>
        <button type="button" onClick={() => setPortrait(true)}>Watch fullscreen</button>
      </div>}
      {(portrait || landscape) && <div className={styles.mobileFilmStage}>
        <button type="button" aria-label="Close film" onClick={() => {
          setPortrait(false);
          if (landscape) useStudioView.getState().setView('hero');
        }}><X size={22} /></button>
        <iframe title={film.name} src={`https://player.vimeo.com/video/${film.id}?autoplay=1&playsinline=1&dnt=1`}
          allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
      </div>}
    </>
  );
}
