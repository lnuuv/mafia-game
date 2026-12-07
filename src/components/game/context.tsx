'use client';

import { useTranslations } from 'next-intl';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { GameView, Permission, PrivateView, PublicView } from '@/engine';
import type { FactionId, RoleId } from '@/engine/types';
import type { RoomView } from '@/lib/room-types';

export interface RoomCtxValue {
  code: string;
  view: RoomView;
  game: GameView | null;
  pub: PublicView | null;
  /** The private view this screen acts for: the player, or the pass-and-play holder. */
  me: PrivateView | null;
  offset: number;
  busy: boolean;
  live: boolean;
  online: boolean;
  can: (p: Permission) => boolean;
  /** Runs a command; errors appear as a toast. Returns true on success. */
  act: (cmd: Record<string, unknown> & { type: string }) => Promise<boolean>;
  nameOf: (id: string | null | undefined) => string;
  error: string | null;
  clearError: () => void;
}

const Ctx = createContext<RoomCtxValue | null>(null);

export function RoomProvider({
  code,
  view,
  offset,
  busy,
  live,
  online,
  run,
  children,
}: {
  code: string;
  view: RoomView;
  offset: number;
  busy: boolean;
  live: boolean;
  online: boolean;
  run: (cmd: Record<string, unknown> & { type: string }) => Promise<string | null>;
  children: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const game = view.game;
  const pub = game?.public ?? null;
  const me = game ? (game.viewer === 'device' ? game.holder : game.me) : null;

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of view.members) map.set(m.id, m.name);
    for (const p of pub?.players ?? []) map.set(p.id, p.name);
    return map;
  }, [view.members, pub?.players]);

  const act = useCallback(
    async (cmd: Record<string, unknown> & { type: string }) => {
      setError(null);
      const err = await run(cmd);
      if (err) setError(err);
      return err === null;
    },
    [run],
  );

  const value: RoomCtxValue = {
    code,
    view,
    game,
    pub,
    me,
    offset,
    busy,
    live,
    online,
    can: (p) => game?.permissions.includes(p) ?? false,
    act,
    nameOf: (id) => (id ? (names.get(id) ?? '—') : '—'),
    error,
    clearError: () => setError(null),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRoomCtx(): RoomCtxValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('RoomProvider missing');
  return v;
}

export function useRoleName() {
  const t = useTranslations('roles');
  return (role: RoleId | 'lovers' | null | undefined) => (role ? t(`${role}.name`) : '—');
}

export function useFactionName() {
  const t = useTranslations('factions');
  return (f: FactionId | null | undefined) => (f ? t(f) : '—');
}
