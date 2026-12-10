'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { PlayerPublicView } from '@/engine';
import { CardThumb } from '../RoleCard';
import { cx } from '../ui';
import { useRoleName, useFactionName, useRoomCtx } from './context';
import { CrownIcon, SkullIcon } from '../icons';

function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase();
}

/** Grid of players; optionally selectable (targets, votes, nominations). */
export function PlayerList({
  players,
  selectable,
  selected,
  onSelect,
  extra,
  columns = 2,
}: {
  players: PlayerPublicView[];
  selectable?: (p: PlayerPublicView) => boolean;
  selected?: string | null;
  onSelect?: (id: string) => void;
  extra?: (p: PlayerPublicView) => ReactNode;
  columns?: 2 | 3;
}) {
  const { view } = useRoomCtx();
  const t = useTranslations('common');
  const roleName = useRoleName();
  const factionName = useFactionName();
  const meId = view.me.memberId;
  return (
    <ul className={cx('grid gap-2', columns === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2')}>
      {players.map((p) => {
        const can = selectable ? selectable(p) : false;
        const isSel = selected === p.id;
        const content = (
          <>
            <span
              className={cx(
                'grid size-10 shrink-0 place-items-center rounded-full border text-sm font-bold',
                p.alive ? 'border-gold/40 bg-gold/10 text-gold-light' : 'border-white/10 bg-white/5 text-faint',
              )}
              aria-hidden
            >
              {p.alive ? initials(p.name) : <SkullIcon className="text-base" />}
            </span>
            <span className="min-w-0 flex-1 text-start">
              <span className={cx('block truncate font-semibold', !p.alive && 'text-faint line-through decoration-blood/60')}>
                {p.name}
                {p.id === meId && <span className="ms-1 text-xs text-gold">({t('you')})</span>}
                {p.isHost && <CrownIcon className="ms-1 text-gold" title={t('host')} />}
              </span>
              <span className="block truncate text-xs text-muted">
                {!p.alive && p.revealedRole ? roleName(p.revealedRole) : !p.alive && p.revealedFaction ? factionName(p.revealedFaction) : !p.alive ? t('dead') : ''}
              </span>
            </span>
            {!p.alive && p.revealedRole && <CardThumb card={p.revealedRole} className="w-7" dim />}
            {extra?.(p)}
          </>
        );
        return (
          <li key={p.id}>
            {onSelect ? (
              <button
                type="button"
                disabled={!can}
                aria-pressed={isSel}
                onClick={() => onSelect(p.id)}
                className={cx(
                  'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 transition-all',
                  isSel ? 'border-gold bg-gold/15 shadow-[0_0_0_1px_var(--color-gold)]' : 'border-white/8 bg-white/[0.03]',
                  can ? 'hover:border-gold/50 active:scale-[0.99]' : 'cursor-not-allowed opacity-45',
                )}
              >
                {content}
              </button>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
