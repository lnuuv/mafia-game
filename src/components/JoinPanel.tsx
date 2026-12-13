'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { unlockAudio } from '@/client/feedback';
import { rememberRoom } from '@/client/recent';
import type { GameMode } from '@/engine/types';
import { ErrorNote, FullScreenLoader, Spinner } from './ui';
import { SearchOffIcon } from '@/components/icons';

interface Preview {
  code: string;
  joinByCode: boolean;
  isMember: boolean;
  /** A friend invited this signed-in player (opens the room like the invitation link). */
  friendInvite?: boolean;
  name?: string;
  mode?: GameMode;
  status?: 'lobby' | 'in_game' | 'finished' | 'closed';
  locked?: boolean;
  playerCount?: number;
  maxPlayers?: number;
}

/**
 * Join screen for a room the browser is not a member of yet: join with a
 * name (by code or invitation) or move an existing seat with a rejoin code.
 */
export function JoinPanel({ code, invite, onJoined }: { code: string; invite?: string; onJoined: () => void }) {
  const t = useTranslations('join');
  const tm = useTranslations('modes');
  const te = useTranslations('errors');
  const tc = useTranslations('common');
  const locale = useLocale() as 'ar' | 'en';
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // null until the player types: then the account's username is used.
  const [typedName, setName] = useState<string | null>(null);
  const [rejoinName, setRejoinName] = useState('');
  const [rejoinCode, setRejoinCode] = useState('');
  const [busy, setBusy] = useState<'join' | 'rejoin' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejoinError, setRejoinError] = useState<string | null>(null);
  const { account } = useAccount();
  // Signed in: the username is the player's name, so there is nothing to type.
  const name = typedName ?? account?.username ?? '';

  useEffect(() => {
    api<Preview>(`/api/rooms/${code}`)
      .then(setPreview)
      .catch((err) => setLoadError(errorCode(err)));
  }, [code]);

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
        <SearchOffIcon className="text-5xl text-gold" />
        <p className="text-lg">{te.has(loadError) ? te(loadError) : te('roomGone')}</p>
        <Link href="/join" className="btn btn-gold">
          {t('title')}
        </Link>
      </main>
    );
  }
  if (!preview) return <FullScreenLoader label={tc('loading')} />;

  const canJoinByName =
    preview.mode !== 'single_device' &&
    !preview.locked &&
    preview.status !== 'in_game' &&
    (preview.joinByCode || Boolean(invite) || Boolean(preview.friendInvite));
  const blockedReason =
    preview.mode === 'single_device'
      ? t('singleDevice')
      : !preview.joinByCode && !invite && !preview.friendInvite
        ? t('inviteRequired')
        : preview.locked
          ? t('locked')
          : preview.status === 'in_game'
            ? t('inGame')
            : null;

  async function join(e: React.FormEvent) {
    e.preventDefault();
    unlockAudio();
    setBusy('join');
    setError(null);
    try {
      await api(`/api/rooms/${code}/join`, { method: 'POST', json: { name: name.trim(), invite, language: locale } });
      rememberRoom(code, preview?.name ?? code);
      onJoined();
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(null);
    }
  }

  async function rejoin(e: React.FormEvent) {
    e.preventDefault();
    unlockAudio();
    setBusy('rejoin');
    setRejoinError(null);
    try {
      await api(`/api/rooms/${code}/rejoin`, { method: 'POST', json: { name: rejoinName.trim(), rejoinCode: rejoinCode.trim() } });
      rememberRoom(code, preview?.name ?? code);
      onJoined();
    } catch (err) {
      setRejoinError(errorCode(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto max-w-md space-y-6 px-4 py-10">
      <div className="text-center">
        <p className="text-sm text-muted">{t('invitedTo')}</p>
        <h1 className="mt-1 font-display text-3xl font-bold gold-text">{preview.name ?? code}</h1>
        <p className="mt-2 font-mono tracking-[0.3em] text-gold/80" dir="ltr">
          {code}
        </p>
        {preview.mode && preview.playerCount !== undefined && (
          <p className="mt-2 text-sm text-muted">
            {t('roomInfo', { mode: tm(`${preview.mode}.name`), count: preview.playerCount, max: preview.maxPlayers ?? 0 })}
          </p>
        )}
      </div>

      {canJoinByName ? (
        <form onSubmit={join} className="panel panel-strong space-y-4 p-5">
          <div>
            <label htmlFor="name" className="label">
              {t('name')}
            </label>
            <input
              id="name"
              className="input text-lg"
              maxLength={24}
              required
              autoFocus
              autoComplete="nickname"
              placeholder={t('namePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <ErrorNote code={error} />
          <button type="submit" className="btn btn-gold w-full text-lg" disabled={busy !== null || !name.trim()}>
            {busy === 'join' && <Spinner />}
            {busy === 'join' ? t('joining') : t('submit')}
          </button>
        </form>
      ) : (
        blockedReason && <p className="panel p-4 text-center leading-relaxed">{blockedReason}</p>
      )}

      {preview.mode !== 'single_device' && (
        <details className="panel p-4" open={!canJoinByName && preview.status === 'in_game'}>
          <summary className="cursor-pointer font-semibold text-gold-light">{t('rejoinTitle')}</summary>
          <form onSubmit={rejoin} className="mt-3 space-y-3">
            <p className="text-sm text-muted">{t('rejoinHint')}</p>
            <input
              className="input"
              maxLength={24}
              required
              placeholder={t('name')}
              value={rejoinName}
              onChange={(e) => setRejoinName(e.target.value)}
              aria-label={t('name')}
            />
            <input
              className="input text-center font-mono tracking-[0.35em] uppercase"
              maxLength={6}
              required
              dir="ltr"
              placeholder={t('rejoinCode')}
              value={rejoinCode}
              onChange={(e) => setRejoinCode(e.target.value.toUpperCase())}
              aria-label={t('rejoinCode')}
            />
            <ErrorNote code={rejoinError} />
            <button type="submit" className="btn btn-outline w-full" disabled={busy !== null || rejoinCode.length !== 6 || !rejoinName.trim()}>
              {busy === 'rejoin' && <Spinner />}
              {t('rejoin')}
            </button>
          </form>
        </details>
      )}
    </main>
  );
}
