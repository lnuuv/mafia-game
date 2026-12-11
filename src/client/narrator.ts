'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { NarrationCue } from '@/engine/types';
import type { RoomView } from '@/lib/room-types';
import { clipKeysForCue } from '@/lib/narration-keys';
import { planCue, recordedClipUrls, speakingVoice, type NarratorVoice, type Segment } from '@/lib/narration-plan';
import { audioContext } from './feedback';
import { getPrefs, usePrefs } from './prefs';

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

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Bumped whenever narration is interrupted; playback started under an older value stops. */
let generation = 0;
const playing = new Set<{ stop(): void }>();

/** Stops whatever the narrator is saying. */
export function stopNarration(): number {
  generation++;
  for (const p of playing) p.stop();
  playing.clear();
  return generation;
}

/** Plays an audio file with an <audio> element (uploaded clips, and where Web Audio is missing). */
function playElement(url: string, volume: number): Promise<void> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    audio.volume = clamp01(volume);
    const handle = { stop: () => { audio.pause(); done(); } };
    const done = () => {
      playing.delete(handle);
      resolve();
    };
    playing.add(handle);
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
    // Never block the queue forever.
    window.setTimeout(done, 20_000);
  });
}

/**
 * Plays recordings back to back without gaps, so a name sounds like part of
 * its sentence. Uses the page's Web Audio context, which the first tap unlocks
 * (see unlockAudio), and falls back to <audio> elements.
 */
async function playParts(parts: ArrayBuffer[], volume: number, gen: number): Promise<void> {
  const ac = audioContext();
  if (ac) {
    try {
      const buffers = await Promise.all(parts.map((p) => ac.decodeAudioData(p.slice(0))));
      if (gen !== generation) return;
      const gain = ac.createGain();
      gain.gain.value = clamp01(volume);
      gain.connect(ac.destination);
      const sources = buffers.map((b) => {
        const src = ac.createBufferSource();
        src.buffer = b;
        src.connect(gain);
        return src;
      });
      await new Promise<void>((resolve) => {
        let at = ac.currentTime + 0.05;
        const handle = {
          stop: () => {
            for (const src of sources) {
              try {
                src.stop();
              } catch {
                /* not started */
              }
            }
            finish();
          },
        };
        const finish = () => {
          playing.delete(handle);
          window.clearTimeout(timer);
          resolve();
        };
        playing.add(handle);
        for (const src of sources) {
          src.start(at);
          at += src.buffer!.duration;
        }
        sources[sources.length - 1].onended = finish;
        // Also moves on if the context never starts (no tap yet).
        const timer = window.setTimeout(finish, (at - ac.currentTime) * 1000 + 500);
      });
      return;
    } catch {
      /* cannot decode here: use <audio> */
    }
  }
  for (const part of parts) {
    if (gen !== generation) return;
    const url = URL.createObjectURL(new Blob([part], { type: 'audio/mpeg' }));
    await playElement(url, volume);
    URL.revokeObjectURL(url);
  }
}

async function fetchBytes(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** Recorded names, fetched once per player, voice and language. Failed lookups are retried after a minute. */
const nameVoices = new Map<string, Promise<ArrayBuffer | null>>();

export function nameVoice(code: string, playerId: string, name: string, lang: 'ar' | 'en', voice: NarratorVoice): Promise<ArrayBuffer | null> {
  const key = `${code}|${playerId}|${lang}|${voice}|${name}`;
  let bytes = nameVoices.get(key);
  if (!bytes) {
    bytes = fetchBytes(`/api/rooms/${code}/voice/${playerId}?lang=${lang}&voice=${voice}`);
    nameVoices.set(key, bytes);
    void bytes.then((b) => {
      if (!b) window.setTimeout(() => nameVoices.delete(key), 60_000);
    });
  }
  return bytes;
}

/** Downloads every recorded line once, so the service worker has them before they are needed. */
const warmed = new Set<string>();
export function warmRecordedClips(lang: 'ar' | 'en', voice: NarratorVoice): void {
  if (warmed.has(`${lang}|${voice}`)) return;
  warmed.add(`${lang}|${voice}`);
  void (async () => {
    for (const url of recordedClipUrls(lang, voice)) await fetch(url).catch(() => undefined);
  })();
}

export interface SayOptions {
  code: string;
  lang: 'ar' | 'en';
  clips: ClipMeta[];
  useCustomClips: boolean;
  /** Speak player names (the room setting). */
  includeNames?: boolean;
  /** Player id → display name, for the recorded names. */
  names?: Record<string, string>;
  /** From stopNarration(): lines queued before a later interruption are skipped. */
  generation?: number;
}

async function loadSegments(segments: Segment[], opts: SayOptions, voice: NarratorVoice): Promise<ArrayBuffer[] | null> {
  const parts = await Promise.all(
    segments.map((seg) =>
      seg.kind === 'clip'
        ? fetchBytes(seg.url)
        : opts.code
          ? nameVoice(opts.code, seg.playerId, opts.names?.[seg.playerId] ?? '', opts.lang, voice)
          : Promise.resolve(null),
    ),
  );
  return parts.every((p): p is ArrayBuffer => p !== null) ? parts : null;
}

/**
 * Plays one line: the room's uploaded clip if there is one, otherwise the
 * recorded narrator in the chosen voice. A line without a recording is only
 * shown as a subtitle.
 */
export async function say(cue: NarrationCue, opts: SayOptions): Promise<void> {
  const prefs = getPrefs();
  const gen = opts.generation ?? generation;
  if (prefs.muted || gen !== generation) return;
  if (opts.useCustomClips && opts.clips.length) {
    for (const key of clipKeysForCue(cue)) {
      const clip = opts.clips.find((c) => c.eventKey === key && c.language === opts.lang) ?? opts.clips.find((c) => c.eventKey === key && c.language === 'any');
      if (clip) {
        await playElement(`/api/rooms/${opts.code}/audio/${clip.id}`, prefs.volume);
        return;
      }
    }
  }
  const voice = speakingVoice(opts.lang, prefs.voice);
  const plan = voice && planCue(cue, opts.includeNames ?? false, opts.lang, voice);
  if (!voice || !plan) return;
  // A name that cannot be fetched: say the line without names (the subtitle still shows them).
  const parts = (await loadSegments(plan.segments, opts, voice)) ?? (plan.fallback ? await loadSegments(plan.fallback, opts, voice) : null);
  if (parts && gen === generation) await playParts(parts, prefs.volume, gen);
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
  const voice = speakingVoice(locale, usePrefs().voice);

  const narration = view?.game?.public.narration;
  const gameId = view?.game?.public.gameId;
  const rules = view?.game?.public.rules;
  const status = view?.room.status;

  // Recorded names and lines are fetched as soon as players are known (lobby
  // included), so the narrator never waits for them during the game.
  const audioRules = view ? (view.game?.public.rules ?? view.room.settings.audio) : null;
  const narratorOn = Boolean(audioRules?.narratorEnabled);
  const namesOn = Boolean(audioRules?.includeNames);
  const narrateHere = view ? shouldNarrateHere(view) : false;
  const playersKey = JSON.stringify(
    (view?.members ?? []).filter((m) => m.kind === 'player' || m.kind === 'local').map((m) => [m.id, m.name]),
  );
  useEffect(() => {
    if (!narratorOn || !narrateHere || !voice) return;
    warmRecordedClips(locale, voice);
    if (!namesOn) return;
    const players = JSON.parse(playersKey) as [string, string][];
    void (async () => {
      for (const [id, name] of players) await nameVoice(code, id, name, locale, voice);
    })();
  }, [narratorOn, namesOn, narrateHere, playersKey, locale, code, voice]);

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
    // New lines interrupt whatever is still being said.
    const opts: SayOptions = {
      code,
      lang: locale,
      clips,
      useCustomClips: view.game!.public.rules.useCustomClips,
      includeNames,
      names,
      generation: stopNarration(),
    };
    queue.current = narration.cues.reduce((p, c) => p.then(() => say(c, opts)), Promise.resolve());
  }, [view, narration, gameId, status, t, locale, code, clips]);

  return lines;
}
