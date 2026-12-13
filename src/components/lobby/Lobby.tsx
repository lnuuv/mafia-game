'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';
import { MIN_PLAYERS } from '@/engine/settings';
import { LanguageSwitch } from '../LanguageSwitch';
import { QrCode } from '../QrCode';
import { cx, ErrorNote, Spinner, Toggle, useConfirm } from '../ui';
import { useRoomCtx } from '../game/context';
import { BalancePanel } from './BalancePanel';
import { FriendInvitePanel } from './FriendInvitePanel';
import { SettingsPanel } from './SettingsPanel';
import { CheckIcon, ClipboardIcon, CrownIcon, HourglassIcon, LinkIcon, MicIcon, PhoneIcon, PlayIcon, RepeatIcon, SpadeIcon } from '@/components/icons';

const subscribeNothing = () => () => undefined;

function InvitePanel({ large }: { large?: boolean }) {
  const t = useTranslations('lobby');
  const tc = useTranslations('common');
  const { view, act, busy } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  const [copied, setCopied] = useState(false);
  const origin = useSyncExternalStore(subscribeNothing, () => window.location.origin, () => '');
  const path = view.room.invitePath;
  if (!path || !origin) return null;
  const url = `${origin}${path}`;
  return (
    <section className="panel panel-strong flex flex-col items-center gap-4 p-5 text-center">
      <h2 className="font-bold text-gold-light">{t('invite')}</h2>
      <QrCode value={url} size={large ? 300 : 200} label={t('invite')} />
      <p className="max-w-xs text-sm text-muted">{t('inviteHint')}</p>
      <div>
        <p className="text-xs text-muted">{t('code')}</p>
        <p className="font-mono text-4xl font-bold tracking-[0.3em] text-gold-light" dir="ltr">
          {view.room.code}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            } catch {
              /* clipboard blocked */
            }
          }}
        >
          {copied ? <CheckIcon /> : <LinkIcon />} {copied ? tc('copied') : t('copyLink')}
        </button>
        {typeof navigator !== 'undefined' && 'share' in navigator && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.share({ title: view.room.name, url }).catch(() => undefined)}>
            {tc('share')}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={async () => {
            if (await confirm(t('newLinkConfirm'))) void act({ type: 'REGENERATE_INVITE' });
          }}
        >
          <RepeatIcon /> {t('newLink')}
        </button>
      </div>
      {view.me.canManage && (
        <div className="w-full max-w-sm border-t border-gold/10 pt-2 text-start">
          {view.room.mode !== 'single_device' && (
            <Toggle label={t('joinByCode')} checked={view.room.allowJoinByCode} disabled={busy} onChange={(v) => act({ type: 'SET_JOIN_BY_CODE', allowed: v })} />
          )}
          <Toggle label={t('lock')} checked={view.room.locked} disabled={busy} onChange={(v) => act({ type: 'SET_LOCK', locked: v })} />
        </div>
      )}
      {dialog}
    </section>
  );
}

function LocalPlayersForm() {
  const t = useTranslations('lobby');
  const { act, busy } = useRoomCtx();
  const [name, setName] = useState('');
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        if (await act({ type: 'ADD_LOCAL_PLAYER', name: name.trim() })) setName('');
      }}
    >
      <input className="input" maxLength={24} placeholder={t('addPlayerPlaceholder')} value={name} onChange={(e) => setName(e.target.value)} aria-label={t('addPlayer')} />
      <button type="submit" className="btn btn-gold shrink-0" disabled={busy || !name.trim()}>
        + {t('addPlayer')}
      </button>
    </form>
  );
}

function PlayersPanel() {
  const t = useTranslations('lobby');
  const tc = useTranslations('common');
  const { view, act, busy } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  const single = view.room.mode === 'single_device';
  const players = view.members.filter((m) => m.kind === (single ? 'local' : 'player'));
  const controllers = view.members.filter((m) => m.kind === 'director' || m.kind === 'moderator' || m.kind === 'device');
  return (
    <section className="panel space-y-3 p-4">
      <h2 className="font-bold text-gold-light">{t('playersTitle', { count: players.length })}</h2>
      {controllers.map((c) => (
        <p key={c.id} className="chip">
          {c.kind === 'moderator' ? <ClipboardIcon /> : c.kind === 'director' ? <MicIcon /> : <PhoneIcon />} {t(`controller.${c.kind as 'device' | 'director' | 'moderator'}`)}
          {c.id === view.me.memberId && ` (${tc('you')})`}
        </p>
      ))}
      {single && view.me.canManage && <LocalPlayersForm />}
      {players.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">{t('waitingPlayers')}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {players.map((m) => (
            <li key={m.id} className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
              {!single && <span className={cx('size-2.5 shrink-0 rounded-full', m.online ? 'bg-moss' : 'bg-faint')} title={m.online ? tc('online') : tc('away')} />}
              <span className="min-w-0 flex-1 truncate font-semibold">
                {m.name}
                {m.isHost && <CrownIcon className="ms-1 text-gold" title={tc('host')} />}
                {m.id === view.me.memberId && <span className="ms-1 text-xs text-gold">({tc('you')})</span>}
              </span>
              {view.me.canManage && m.id !== view.me.memberId && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-blood-light"
                  disabled={busy}
                  onClick={async () => {
                    if (single) void act({ type: 'REMOVE_LOCAL_PLAYER', memberId: m.id });
                    else if (await confirm(t('kickConfirm', { name: m.name }), { danger: true, confirmLabel: t('kick') })) void act({ type: 'KICK', memberId: m.id });
                  }}
                >
                  {single ? t('removePlayer') : t('kick')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </section>
  );
}

function RenameForm() {
  const tc = useTranslations('create');
  const tcommon = useTranslations('common');
  const { view, act, busy } = useRoomCtx();
  const [name, setName] = useState<string | null>(null);
  const value = name ?? view.room.name;
  const changed = name !== null && name.trim() !== '' && name.trim() !== view.room.name;
  return (
    <form
      className="space-y-1"
      onSubmit={async (e) => {
        e.preventDefault();
        if (changed && (await act({ type: 'RENAME_ROOM', name: value.trim() }))) setName(null);
      }}
    >
      <label className="label" htmlFor="room-name">
        {tc('roomName')}
      </label>
      <div className="flex gap-2">
        <input id="room-name" className="input" maxLength={60} value={value} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-outline shrink-0" disabled={busy || !changed}>
          {tcommon('save')}
        </button>
      </div>
    </form>
  );
}

function MePanel() {
  const t = useTranslations('lobby');
  const { view, act, busy } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  return (
    <section className="panel space-y-3 p-4">
      {view.me.kind !== 'device' && (
        <div>
          <p className="text-sm font-bold text-gold-light">{t('rejoinTitle')}</p>
          <p className="font-mono text-2xl tracking-[0.35em]" dir="ltr">
            {view.me.rejoinCode}
          </p>
          <p className="text-xs text-muted">{t('rejoinHint')}</p>
        </div>
      )}
      {view.me.canManage && <RenameForm />}
      <div className="flex flex-wrap gap-2">
        <LanguageSwitch onChange={(l) => void act({ type: 'SET_LANGUAGE', language: l })} />
        <button
          type="button"
          className="btn btn-ghost btn-sm text-blood-light"
          disabled={busy}
          onClick={async () => {
            if (await confirm(view.me.isHost ? t('closeConfirm') : t('leaveConfirm'), { danger: true, confirmLabel: t('leave') })) void act({ type: 'LEAVE' });
          }}
        >
          {t('leave')}
        </button>
      </div>
      {dialog}
    </section>
  );
}

export function Lobby() {
  const t = useTranslations('lobby');
  const tm = useTranslations('modes');
  const tc = useTranslations('common');
  const { view, act, busy, error } = useRoomCtx();
  const [starting, setStarting] = useState(false);
  const single = view.room.mode === 'single_device';
  const playerCount = view.members.filter((m) => m.kind === (single ? 'local' : 'player')).length;
  const balance = view.room.balance;
  const blocking = balance?.issues.some((i) => i.severity === 'error') ?? false;
  const enough = playerCount >= MIN_PLAYERS;
  const director = view.me.kind === 'director';

  return (
    <div className="min-h-dvh pb-28">
      <header className="sticky top-0 z-30 border-b border-gold/10 bg-night/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4">
          <Link href="/" className="text-2xl text-gold" aria-label={tc('home')}>
            <SpadeIcon />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold">{view.room.name}</h1>
            <p className="truncate text-xs text-muted">
              {t('title')} · {tm(`${view.room.mode}.name`)}
            </p>
          </div>
          <span className="font-mono text-sm tracking-widest text-gold" dir="ltr">
            {view.room.code}
          </span>
        </div>
      </header>

      <main className={cx('mx-auto grid max-w-5xl gap-4 px-4 pt-5', view.me.canManage && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]')}>
        <div className="space-y-4">
          {view.me.canManage && !single && <InvitePanel large={director} />}
          {!single && <FriendInvitePanel />}
          <PlayersPanel />
          {!view.me.canManage && (
            <p className="panel p-4 text-center text-muted">
              <HourglassIcon className="me-1" /> {view.room.mode === 'moderator' ? t('waitingModerator') : t('waitingHost')}
            </p>
          )}
          <MePanel />
        </div>
        <div className="space-y-4">
          {balance && <BalancePanel report={balance} busy={busy} onRecommend={view.me.canManage ? () => act({ type: 'USE_RECOMMENDED_ROLES' }) : undefined} />}
          <SettingsPanel playerCount={Math.max(playerCount, MIN_PLAYERS)} />
        </div>
      </main>

      {view.me.canManage && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gold/20 bg-night/95 p-3 backdrop-blur-md">
          <div className="mx-auto max-w-5xl space-y-2">
            <ErrorNote code={error} />
            {!enough && <p className="text-center text-xs text-muted">{t('needPlayers', { min: MIN_PLAYERS })}</p>}
            {enough && blocking && <p className="text-center text-xs text-blood-light">{t('fixErrors')}</p>}
            <button
              type="button"
              className="btn btn-gold w-full text-lg"
              disabled={busy || !enough || blocking}
              onClick={async () => {
                setStarting(true);
                await act({ type: 'START_GAME' });
                setStarting(false);
              }}
            >
              {starting && <Spinner />}
              {!starting && <PlayIcon />}
              {starting ? t('starting') : t('start')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
