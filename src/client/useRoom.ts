'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomView } from '@/lib/room-types';
import { api, ClientApiError, sendCommand } from './api';
import { useNativeEvent } from './native';
import { subscribeRoom } from './realtime';

export type RoomStatus = 'loading' | 'ready' | 'not_member' | 'not_found' | 'left' | 'error';

export interface UseRoom {
  status: RoomStatus;
  view: RoomView | null;
  errorCode: string | null;
  /** Realtime channel connected (polling continues either way). */
  live: boolean;
  /** Last request reached the server. */
  online: boolean;
  /** server time − local time, in ms. */
  offset: number;
  refresh: () => void;
  run: (cmd: Record<string, unknown> & { type: string }) => Promise<string | null>;
  busy: boolean;
}

const BASE_POLL_MS = 15_000;
const FAST_POLL_MS = 3_000;
const NO_REALTIME_POLL_MS = 4_000;

/**
 * Room state synchronisation: fetch the caller's authorised view, then keep it
 * fresh through realtime pings, timer deadlines, focus changes and polling.
 */
export function useRoom(code: string): UseRoom {
  const [status, setStatus] = useState<RoomStatus>('loading');
  const [view, setView] = useState<RoomView | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [online, setOnline] = useState(true);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);

  const reqSeq = useRef(0);
  const appliedSeq = useRef(0);
  const inFlight = useRef(false);
  const again = useRef(false);

  const apply = useCallback((seq: number, next: RoomView, sentAt: number) => {
    if (seq < appliedSeq.current) return;
    appliedSeq.current = seq;
    const now = Date.now();
    const sample = next.serverNow - (sentAt + now) / 2;
    setOffset((prev) => (prev === 0 ? sample : prev * 0.7 + sample * 0.3));
    setView(next);
    setStatus('ready');
    setErrorCode(null);
    setOnline(true);
  }, []);

  const fetchState = useCallback(async () => {
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      // A request asked for while one is in flight runs once right after it.
      do {
        again.current = false;
        const seq = ++reqSeq.current;
        const sentAt = Date.now();
        try {
          const next = await api<RoomView>(`/api/rooms/${code}/state`);
          apply(seq, next, sentAt);
        } catch (err) {
          const e = err instanceof ClientApiError ? err : new ClientApiError('SERVER_ERROR', 500);
          if (e.code === 'NETWORK') setOnline(false);
          else if (e.status === 401) setStatus('not_member');
          else if (e.status === 404) setStatus('not_found');
          else {
            setErrorCode(e.code);
            setStatus((s) => (s === 'loading' ? 'error' : s));
          }
        }
      } while (again.current);
    } finally {
      inFlight.current = false;
    }
  }, [apply, code]);

  const refresh = useCallback(() => void fetchState(), [fetchState]);

  const run = useCallback(
    async (cmd: Record<string, unknown> & { type: string }): Promise<string | null> => {
      setBusy(true);
      const seq = ++reqSeq.current;
      const sentAt = Date.now();
      try {
        const res = await sendCommand(code, cmd);
        if ('left' in res) {
          setStatus('left');
          setView(null);
        } else {
          apply(seq, res, sentAt);
        }
        return null;
      } catch (err) {
        const e = err instanceof ClientApiError ? err : new ClientApiError('SERVER_ERROR', 500);
        if (e.status === 401) setStatus('not_member');
        void fetchState();
        return e.code;
      } finally {
        setBusy(false);
      }
    },
    [apply, code, fetchState],
  );

  // Initial load.
  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  // Realtime: payload-free "sync" pings trigger a refetch.
  const channel = view?.room.channel;
  useEffect(() => {
    if (!channel || status !== 'ready') return;
    return subscribeRoom(channel, () => void fetchState(), setLive);
  }, [channel, status, fetchState]);

  // Polling: slow heartbeat, faster without realtime or for night controllers.
  const phase = view?.game?.public.phase;
  const controlsFlow = view?.game?.permissions.includes('flow.advance') ?? false;
  useEffect(() => {
    if (status !== 'ready') return;
    let interval = BASE_POLL_MS;
    if (!live) interval = NO_REALTIME_POLL_MS;
    if (phase === 'NIGHT' && controlsFlow) interval = FAST_POLL_MS;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void fetchState();
    }, interval);
    return () => window.clearInterval(id);
  }, [status, live, phase, controlsFlow, fetchState]);

  // Refetch right after the current deadline so the server advances the game.
  const endsAt = view?.game?.public.timer.endsAt ?? null;
  const paused = view?.game?.public.paused ?? false;
  useEffect(() => {
    if (!endsAt || paused) return;
    const wait = Math.max(250, endsAt - (Date.now() + offset) + 400);
    const id = window.setTimeout(() => void fetchState(), Math.min(wait, 2_147_000_000));
    return () => window.clearTimeout(id);
  }, [endsAt, paused, offset, fetchState]);

  // Focus / network changes.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchState();
    };
    const onOnline = () => {
      setOnline(true);
      void fetchState();
    };
    const onOffline = () => setOnline(false);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchState]);

  // Android app: back from the background, where the WebView's timers were paused.
  useNativeEvent('resume', () => void fetchState());

  return { status, view, errorCode, live, online, offset, refresh, run, busy };
}
