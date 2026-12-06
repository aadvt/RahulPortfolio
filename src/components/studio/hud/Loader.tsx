'use client';

import { useEffect } from 'react';
import styles from './studio.module.css';
import { useStudioUI } from '../stops';

export default function Loader() {
  const sceneReady = useStudioUI((s) => s.sceneReady);
  const failed = useStudioUI((s) => s.failed);
  const setReady = useStudioUI((s) => s.setReady);
  const done = sceneReady || failed;

  useEffect(() => {
    if (!done) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(setReady, reduced ? 0 : 260);
    return () => window.clearTimeout(timer);
  }, [done, setReady]);

  return (
    <div className={`${styles.loader} ${done ? styles.loaderOut : ''}`} aria-hidden={done} role="status">
      <div className={styles.loaderIdentity} aria-hidden="true">
        <span className={styles.brandMark}>Rahul<sup>&reg;</sup></span>
        <span className={styles.loaderLine} />
      </div>
      <span className={styles.srOnly}>Loading room</span>
    </div>
  );
}
