'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_NARRATOR_VOICE, isNarratorVoice, type NarratorVoice } from '@/lib/narration-plan';

/** Per-device preferences (never sent to the server). */
export interface Prefs {
  volume: number;
  muted: boolean;
  narratorHere: 'auto' | 'on' | 'off';
  /** Which recorded narrator speaks. */
  voice: NarratorVoice;
  vibration: boolean;
  alertSound: boolean;
  flash: boolean;
  reducedMotion: boolean;
  keepAwake: boolean;
}

const KEY = 'mafia.prefs.v1';
const DEFAULTS: Prefs = {
  volume: 0.85,
  muted: false,
  narratorHere: 'auto',
  voice: DEFAULT_NARRATOR_VOICE,
  vibration: true,
  alertSound: true,
  flash: true,
  reducedMotion: false,
  keepAwake: true,
};

let cache: Prefs | null = null;
const listeners = new Set<() => void>();

function read(): Prefs {
  if (cache) return cache;
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    cache = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
    // Older versions stored 'auto' | 'browser' | 'server' here.
    if (!isNarratorVoice(cache.voice)) cache.voice = DEFAULT_NARRATOR_VOICE;
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export function getPrefs(): Prefs {
  return read();
}

export function setPrefs(patch: Partial<Prefs>): void {
  cache = { ...read(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage full or blocked: keep in memory */
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      cb();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULTS);
}
