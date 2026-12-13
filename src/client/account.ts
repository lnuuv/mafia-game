'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { AccountView } from '@/lib/account';
import { api } from './api';

/**
 * The signed-in account, shared by every component. The session itself is
 * an httpOnly cookie; this store only keeps what `/api/account` returned.
 */
export interface AccountState {
  /** `unknown` until the first answer from the server. */
  status: 'unknown' | 'ready';
  account: AccountView | null;
}

const SERVER_STATE: AccountState = { status: 'unknown', account: null };
let state: AccountState = SERVER_STATE;
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function emit(): void {
  for (const l of listeners) l();
}

export function setAccount(account: AccountView | null): void {
  state = { status: 'ready', account };
  emit();
}

/** Loads the account once per page load (pass `force` to ask again). */
export function loadAccount(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = api<{ account: AccountView | null }>('/api/account')
    .then((r) => setAccount(r.account))
    .catch(() => {
      if (state.status === 'unknown') setAccount(null);
    });
  return loading;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAccount(): AccountState {
  const s = useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
  useEffect(() => {
    void loadAccount();
  }, []);
  return s;
}

export async function signOut(): Promise<void> {
  await api('/api/account/logout', { method: 'POST', json: {} });
  setAccount(null);
}
