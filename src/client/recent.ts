'use client';

import { useSyncExternalStore } from 'react';

/** Rooms this browser joined, so players can get back in quickly. */
export interface RecentRoom {
  code: string;
  name: string;
  at: number;
}

const KEY = 'mafia.recent.v1';
const EMPTY: RecentRoom[] = [];
let snapshot: RecentRoom[] | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  snapshot = null;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Recent rooms as a React store (empty during server rendering). */
export function useRecentRooms(): RecentRoom[] {
  return useSyncExternalStore(subscribe, () => (snapshot ??= getRecentRooms()), () => EMPTY);
}

export function getRecentRooms(): RecentRoom[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as RecentRoom[];
    const cutoff = Date.now() - 2 * 24 * 3600 * 1000;
    return list.filter((r) => r.at > cutoff && /^[A-Z2-9]{6}$/.test(r.code)).slice(0, 5);
  } catch {
    return [];
  }
}

export function rememberRoom(code: string, name: string): void {
  try {
    const list = getRecentRooms().filter((r) => r.code !== code);
    list.unshift({ code, name, at: Date.now() });
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 5)));
    changed();
  } catch {
    /* ignore */
  }
}

export function forgetRoom(code: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(getRecentRooms().filter((r) => r.code !== code)));
    changed();
  } catch {
    /* ignore */
  }
}
