'use client';

import { useEffect } from 'react';
import { unlockAudio } from '@/client/feedback';
import { usePrefs } from '@/client/prefs';

/** Client-only setup: service worker, motion preference, audio unlock. */
export function ClientBoot() {
  const prefs = usePrefs();

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', prefs.reducedMotion);
  }, [prefs.reducedMotion]);

  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    // Mobile browsers only allow sound after a user gesture.
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  return null;
}
