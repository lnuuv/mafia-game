'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { api, errorCode } from '@/client/api';
import { rememberRoom } from '@/client/recent';
import { unlockAudio } from '@/client/feedback';
import { cx, ErrorNote, Spinner } from '@/components/ui';
import { GAME_MODES, type GameMode } from '@/engine/types';

const ICONS: Record<GameMode, string> = { single_device: '📱', auto_director: '🎙️', player_host: '👑', moderator: '🕴️' };

export function CreateRoomForm() {
  const t = useTranslations('create');
  const tm = useTranslations('modes');
  const tl = useTranslations('lobby.controller');
  const locale = useLocale() as 'ar' | 'en';
  const router = useRouter();
  const [mode, setMode] = useState<GameMode>('player_host');
  const [roomName, setRoomName] = useState('');
  const [hostName, setHostName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsName = mode === 'player_host';
  const canSubmit = !busy && (!needsName || hostName.trim().length > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    unlockAudio();
    setBusy(true);
    setError(null);
    const name = roomName.trim() || t('roomNameDefault');
    try {
      const res = await api<{ code: string }>('/api/rooms', {
        method: 'POST',
        json: { mode, roomName: name, hostName: needsName ? hostName.trim() : undefined, language: locale },
      });
      rememberRoom(res.code, name);
      router.push(`/room/${res.code}`);
    } catch (err) {
      setError(errorCode(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <fieldset>
        <legend className="mb-3 text-lg font-bold">{t('chooseMode')}</legend>
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
          {GAME_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cx(
                'panel p-4 text-start transition-all',
                mode === m ? 'panel-strong ring-1 ring-gold' : 'opacity-80 hover:opacity-100',
              )}
            >
              <div className="mb-1.5 flex items-center gap-3">
                <span className="text-2xl" aria-hidden>
                  {ICONS[m]}
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-gold-light">{tm(`${m}.name`)}</p>
                  <p className="text-xs text-muted">{tm(`${m}.short`)}</p>
                </div>
                {mode === m && <span className="ms-auto text-gold" aria-hidden>●</span>}
              </div>
              <p className="text-sm leading-relaxed text-ink/80">{tm(`${m}.desc`)}</p>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="panel space-y-4 p-5">
        <legend className="sr-only">{t('details')}</legend>
        <div>
          <label className="label" htmlFor="roomName">
            {t('roomName')}
          </label>
          <input
            id="roomName"
            className="input"
            maxLength={60}
            placeholder={t('roomNameDefault')}
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
          />
        </div>
        {needsName ? (
          <div>
            <label className="label" htmlFor="hostName">
              {t('hostName')}
            </label>
            <input
              id="hostName"
              className="input"
              maxLength={24}
              required
              autoComplete="nickname"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
            />
            <p className="mt-1.5 text-xs text-muted">{t('hostNameHint')}</p>
          </div>
        ) : (
          <p className="text-sm text-muted">
            {mode === 'single_device' ? t('deviceHint') : t('controllerHint', { role: tl(mode === 'moderator' ? 'moderator' : 'director') })}
          </p>
        )}
      </fieldset>

      <ErrorNote code={error} />
      <button type="submit" className="btn btn-gold w-full text-lg" disabled={!canSubmit}>
        {busy ? <Spinner /> : null}
        {busy ? t('creating') : t('submit')}
      </button>
    </form>
  );
}
