'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { errorCode } from '@/client/api';
import { getPrefs } from '@/client/prefs';
import { NARRATION_CLIP_KEYS } from '@/lib/narration-keys';
import { ErrorNote, Spinner, useConfirm } from '../ui';
import { PlayIcon } from '@/components/icons';

interface Clip {
  id: string;
  eventKey: string;
  language: 'ar' | 'en' | 'any';
  mimeType: string;
  byteSize: number;
}

/** Upload / play / delete custom narrator recordings for this room. */
export function ClipManager({ code }: { code: string }) {
  const t = useTranslations('clips');
  const tn = useTranslations('narrator');
  const [clips, setClips] = useState<Clip[]>([]);
  const [eventKey, setEventKey] = useState(NARRATION_CLIP_KEYS[0]);
  const [language, setLanguage] = useState<'ar' | 'en' | 'any'>('any');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, dialog] = useConfirm();

  const load = useCallback(() => {
    fetch(`/api/rooms/${code}/audio`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { clips: [] }))
      .then((d: { clips: Clip[] }) => setClips(d.clips))
      .catch(() => undefined);
  }, [code]);
  useEffect(load, [load]);

  const label = (key: string) => {
    const [base, sub] = key.split(':');
    const path = sub ? `${base}.${sub}` : base;
    const raw: unknown = tn.has(path) ? tn.raw(path) : null;
    return typeof raw === 'string' ? `${key} — ${raw}` : key;
  };

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set('file', file);
    form.set('eventKey', eventKey);
    form.set('language', language);
    try {
      const res = await fetch(`/api/rooms/${code}/audio`, { method: 'POST', body: form });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        setError(body?.error?.code ?? 'SERVER_ERROR');
      } else {
        setFile(null);
        (e.target as HTMLFormElement).reset();
        load();
      }
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t('hint')}</p>
      <form onSubmit={upload} className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <select className="input text-sm" value={eventKey} onChange={(e) => setEventKey(e.target.value)} aria-label={t('event')}>
            {NARRATION_CLIP_KEYS.map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </select>
          <select className="input text-sm" value={language} onChange={(e) => setLanguage(e.target.value as 'ar' | 'en' | 'any')} aria-label={t('language')}>
            <option value="any">{t('any')}</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        </div>
        <input
          type="file"
          accept="audio/mpeg,audio/ogg,audio/wav,audio/webm,audio/mp4,audio/x-m4a,audio/aac,.mp3,.ogg,.wav,.m4a,.webm,.aac"
          aria-label={t('chooseFile')}
          className="block w-full text-sm text-muted file:me-3 file:rounded-lg file:border-0 file:bg-gold/20 file:px-3 file:py-2 file:font-semibold file:text-gold-light"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <ErrorNote code={error} />
        <button type="submit" className="btn btn-outline btn-sm" disabled={!file || busy}>
          {busy && <Spinner />} {busy ? t('uploading') : t('upload')}
        </button>
      </form>
      {clips.length === 0 ? (
        <p className="text-sm text-faint">{t('empty')}</p>
      ) : (
        <ul className="divide-y divide-gold/10">
          {clips.map((c) => (
            <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {c.eventKey} <span className="text-muted">· {c.language === 'any' ? t('any') : c.language.toUpperCase()} · {Math.round(c.byteSize / 1024)} KB</span>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const a = new Audio(`/api/rooms/${code}/audio/${c.id}`);
                  a.volume = getPrefs().volume;
                  void a.play().catch(() => undefined);
                }}
              >
                <PlayIcon /> {t('play')}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-blood-light"
                onClick={async () => {
                  if (!(await confirm(t('deleteConfirm'), { danger: true, confirmLabel: t('delete') }))) return;
                  await fetch(`/api/rooms/${code}/audio/${c.id}`, { method: 'DELETE' });
                  load();
                }}
              >
                {t('delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </div>
  );
}
