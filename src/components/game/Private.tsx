'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { PrivateView } from '@/engine';
import type { PrivateMessage } from '@/engine/types';
import { FactionBadge, FlipCard } from '../RoleCard';
import { Modal } from '../ui';
import { useRoleName, useRoomCtx } from './context';
import { HeartIcon, LockIcon } from '../icons';

/** Role card + faction + teammates + lover info for one private view. */
export function RoleDetails({ me, flippedDefault = false }: { me: PrivateView; flippedDefault?: boolean }) {
  const t = useTranslations('game');
  const tr = useTranslations('roles');
  const roleName = useRoleName();
  const { nameOf } = useRoomCtx();
  const [flipped, setFlipped] = useState(flippedDefault);
  return (
    <div className="space-y-4">
      <div className="mx-auto w-[min(72vw,280px)]">
        <FlipCard card={me.role} flipped={flipped} onToggle={() => setFlipped((f) => !f)} label={flipped ? t('tapToHide') : t('tapToReveal')} />
      </div>
      {!flipped ? (
        <p className="text-center text-sm text-muted">{t('tapToReveal')}</p>
      ) : (
        me.role && (
          <div className="fade-in space-y-3 text-center">
            <div>
              <h2 className="font-display text-3xl font-bold gold-text">{roleName(me.role)}</h2>
              <p className="mt-1 text-sm italic text-muted">{tr(`${me.role}.tagline`)}</p>
              <div className="mt-2 flex justify-center">
                <FactionBadge faction={me.faction} />
              </div>
            </div>
            <p className="text-[0.95rem] leading-relaxed">{tr(`${me.role}.ability`)}</p>
            <p className="text-sm leading-relaxed text-muted">{tr(`${me.role}.goal`)}</p>
            {me.teammates && me.teammates.length > 0 && (
              <div className="rounded-xl border border-blood/40 bg-blood/10 p-3 text-start">
                <p className="mb-1 text-xs font-bold text-blood-light">{t('teammates')}</p>
                <ul className="flex flex-wrap gap-1.5">
                  {me.teammates.map((m) => (
                    <li key={m.id} className="chip chip-red">
                      {nameOf(m.id)} · {roleName(m.role)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {me.statuses.includes('lover') && (
              <p className="rounded-xl border border-pink-400/30 bg-pink-500/10 p-3 text-sm text-pink-100">
                <HeartIcon className="me-1.5 text-pink-300" />
                {me.loverId ? t('loverIs', { name: nameOf(me.loverId) }) : t('youAreLover')}
              </p>
            )}
          </div>
        )
      )}
    </div>
  );
}

export function useInboxText() {
  const t = useTranslations('game.inbox');
  const roleName = useRoleName();
  const { nameOf } = useRoomCtx();
  const locale = useLocale();
  return (m: PrivateMessage): string => {
    switch (m.type) {
      case 'investigation':
        if (m.result === 'blocked') return t('investigation_blocked', { name: nameOf(m.targetId) });
        if (m.role) return t('investigation_role', { name: nameOf(m.targetId), role: roleName(m.role) });
        return m.result === 'mafia' ? t('investigation_mafia', { name: nameOf(m.targetId) }) : t('investigation_not_mafia', { name: nameOf(m.targetId) });
      case 'spy_report': {
        const name = nameOf(m.targetId);
        if (m.blocked) return t('spy_blocked', { name });
        if (m.role) return t('spy_role', { name, role: roleName(m.role) });
        if (m.mafiaTarget !== undefined) return m.mafiaTarget ? t('spy_target_yes', { name: nameOf(m.mafiaTarget) }) : t('spy_target_no');
        if (m.visited && m.visited.length) {
          return t('spy_visited', { name, targets: new Intl.ListFormat(locale, { type: 'conjunction' }).format(m.visited.map(nameOf)) });
        }
        return t('spy_stayed', { name });
      }
      case 'hypnotized':
        return t('hypnotized');
      case 'saved':
        return t('saved');
      case 'ability_lost':
        return t('ability_lost');
      case 'out_of_uses':
        return t('out_of_uses');
    }
  };
}

/** Private messages for the viewer (investigation results etc.). */
export function Inbox({ me, round }: { me: PrivateView; round?: number }) {
  const t = useTranslations('game');
  const text = useInboxText();
  const items = round === undefined ? me.inbox : me.inbox.filter((m) => m.round >= round);
  if (items.length === 0) return null;
  return (
    <section className="panel border-gold/40 p-4" aria-live="polite">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-gold-light">
        <LockIcon /> {t('inboxTitle')}
      </h3>
      <ul className="space-y-1.5">
        {[...items].reverse().map((m, i) => (
          <li key={`${m.type}-${m.round}-${i}`} className="text-[0.95rem] leading-snug">
            <span className="me-2 text-xs text-muted">#{m.round}</span>
            {text(m)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Bottom-sheet style modal to re-check your own card at any time. */
export function MyCardSheet({ me, open, onClose }: { me: PrivateView | null; open: boolean; onClose: () => void }) {
  const tc = useTranslations('common');
  return (
    <Modal open={open} onClose={onClose}>
      {me && (
        <div className="space-y-4">
          <RoleDetails me={me} />
          <Inbox me={me} />
          <button type="button" className="btn btn-ghost w-full" onClick={onClose}>
            {tc('close')}
          </button>
        </div>
      )}
    </Modal>
  );
}
