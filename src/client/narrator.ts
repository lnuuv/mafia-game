'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { NarrationCue } from '@/engine/types';
import type { RoomView } from '@/lib/room-types';
import { clipKeysForCue } from '@/lib/narration-keys';
import { getPrefs } from './prefs';

export interface ClipMeta {
  id: string;
  eventKey: string;
  language: 'ar' | 'en' | 'any';
}

type Translate = ReturnType<typeof useTranslations<'narrator'>>;

/** Text spoken for one cue (also shown as subtitles). */
export function cueText(t: Translate, cue: NarrationCue, names: Record<string, string>, includeNames: boolean, locale: string): string {
  const name = (id: string) => names[id] ?? '';
  switch (cue.key) {
    case 'pass_phone':
      return includeNames ? t('pass_phone', { name: name(cue.playerId) }) : t('pass_phone_anon');
    case 'step_wake':
      return t(`step_wake.${cue.step}`);
    case 'step_sleep':
      return t(`step_sleep.${cue.step}`);
    case 'deaths': {
      if (!includeNames) return t('deaths_anon');
      const list = new Intl.ListFormat(locale, { type: 'conjunction' }).format(cue.playerIds.map(name));
      return t('deaths', { names: list });
    }
    case 'defense_start':
      return includeNames ? t('defense_start', { name: name(cue.playerId) }) : t('defense_start_anon');
    case 'vote_eliminated':
      return includeNames ? t('vote_eliminated', { name: name(cue.playerId) }) : t('vote_eliminated_anon');
    case 'game_over':
      return t(`game_over.${cue.result}`);
    default:
      return t(cue.key);
  }
}

const ttsCache = new Map<string, string>();
let serverTtsAvailable: boolean | null = null;

async function checkServerTts(): Promise<boolean> {
  if (serverTtsAvailable !== null) return serverTtsAvailable;
  try {
    const res = await fetch('/api/tts', { cache: 'no-store' });
    serverTtsAvailable = res.ok && ((await res.json()) as { available: boolean }).available;
  } catch {
    serverTtsAvailable = false;
  }
  return serverTtsAvailable;
}

function playUrl(url: string, volume: number): Promise<void> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, volume));
    const done = () => resolve();
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
    // Never block the queue forever.
    window.setTimeout(done, 20_000);
  });
}

function pickVoice(lang: 'ar' | 'en'): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang.toLowerCase().startsWith(lang) && /natural|neural|premium|enhanced/i.test(v.name)) ?? voices.find((v) => v.lang.toLowerCase().startsWith(lang)) ?? null;
}

function speakBrowser(text: string, lang: 'ar' | 'en', volume: number): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'ar' ? 'ar-SA' : 'en-US';
    const voice = pickVoice(lang);
    if (voice) u.voice = voice;
    u.rate = 0.92;
    u.pitch = 0.85;
    u.volume = volume;
    u.onend = () => resolve(true);
    u.onerror = () => resolve(false);
    window.speechSynthesis.speak(u);
    window.setTimeout(() => resolve(true), Math.max(4000, text.length * 120));
  });
}

async function speakServer(code: string, text: string, lang: 'ar' | 'en', volume: number): Promise<boolean> {
  const key = `${lang}|${text}`;
  let url = ttsCache.get(key);
  if (!url) {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, text, language: lang }),
      });
      if (!res.ok) return false;
      url = URL.createObjectURL(await res.blob());
      ttsCache.set(key, url);
    } catch {
      return false;
    }
  }
  await playUrl(url, volume);
  return true;
}

export interface SayOptions {
  code: string;
  lang: 'ar' | 'en';
  clips: ClipMeta[];
  useCustomClips: boolean;
}

/** Plays one line: custom clip → server voice → device voice. */
export async function say(cue: NarrationCue | null, text: string, opts: SayOptions): Promise<void> {
  const prefs = getPrefs();
  if (prefs.muted) return;
  const volume = prefs.volume;
  if (cue && opts.useCustomClips && opts.clips.length) {
    for (const key of clipKeysForCue(cue)) {
      const clip = opts.clips.find((c) => c.eventKey === key && c.language === opts.lang) ?? opts.clips.find((c) => c.eventKey === key && c.language === 'any');
      if (clip) {
        await playUrl(`/api/rooms/${opts.code}/audio/${clip.id}`, volume);
        return;
      }
    }
  }
  const wantServer = prefs.voice === 'server' || (prefs.voice === 'auto' && (opts.lang === 'ar' ? !hasBrowserVoice('ar') : false));
  if (wantServer && (await checkServerTts()) && (await speakServer(opts.code, text, opts.lang, volume))) return;
  const ok = await speakBrowser(text, opts.lang, volume);
  if (!ok && prefs.voice !== 'server' && (await checkServerTts())) await speakServer(opts.code, text, opts.lang, volume);
}

function hasBrowserVoice(lang: 'ar' | 'en'): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  return pickVoice(lang) !== null;
}

/** Decides whether this device should speak (avoids several phones talking at once). */
export function shouldNarrateHere(view: RoomView): boolean {
  const pref = getPrefs().narratorHere;
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  if (view.me.kind === 'device' || view.me.kind === 'director' || view.me.kind === 'moderator') return true;
  return view.room.mode === 'player_host' && view.me.isHost;
}

/**
 * Plays new narration cues as they appear in the public view and returns the
 * latest subtitle lines. Cues present on first load are not replayed.
 */
export function useNarrator(view: RoomView | null, code: string): string[] {
  const t = useTranslations('narrator');
  const locale = useLocale() as 'ar' | 'en';
  const [lines, setLines] = useState<string[]>([]);
  const lastSeq = useRef<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [clips, setClips] = useState<ClipMeta[]>([]);

  const narration = view?.game?.public.narration;
  const gameId = view?.game?.public.gameId;
  const rules = view?.game?.public.rules;
  const status = view?.room.status;

  // Custom clip list (refreshed whenever a game starts).
  useEffect(() => {
    if (!view || !rules?.useCustomClips) return;
    let cancelled = false;
    fetch(`/api/rooms/${code}/audio`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { clips: [] }))
      .then((d: { clips: ClipMeta[] }) => !cancelled && setClips(d.clips))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, gameId, rules?.useCustomClips]);

  useEffect(() => {
    if (!view || !narration || !gameId || status === 'lobby') return;
    const id = `${gameId}:${narration.seq}`;
    if (lastSeq.current === null) {
      lastSeq.current = id;
      return;
    }
    if (lastSeq.current === id) return;
    lastSeq.current = id;
    const names = Object.fromEntries(view.game!.public.players.map((p) => [p.id, p.name]));
    const includeNames = view.game!.public.rules.includeNames;
    const texts = narration.cues.map((c) => cueText(t, c, names, includeNames, locale));
    setLines(texts);
    if (!view.game!.public.rules.narratorEnabled || !shouldNarrateHere(view)) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    const opts: SayOptions = { code, lang: locale, clips, useCustomClips: view.game!.public.rules.useCustomClips };
    queue.current = narration.cues.reduce(
      (p, c, i) => p.then(() => say(c, texts[i], opts)),
      Promise.resolve(),
    );
  }, [view, narration, gameId, status, t, locale, code, clips]);

  return lines;
}
