import { describe, expect, it } from 'vitest';
import ar from '../messages/ar.json';
import en from '../messages/en.json';
import { ENGINE_ERROR_CODES } from '@/engine/errors';
import { CARD_IDS, NIGHT_STEP_IDS, STATUS_IDS } from '@/engine/types';
import { NARRATION_CLIP_KEYS } from '@/lib/narration-keys';
import { API_ERROR_CODES } from '@/server/errors';

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

/** ICU argument names used in a message, e.g. {name}, {count, plural, …}. */
function placeholders(msg: string): string[] {
  return [...new Set([...msg.matchAll(/\{\s*([a-zA-Z_][\w]*)\s*(?:[,}])/g)].map((m) => m[1]))].sort();
}

const flatEn = flatten(en as Tree);
const flatAr = flatten(ar as Tree);

describe('translations', () => {
  it('Arabic and English define exactly the same keys', () => {
    const missingInAr = [...flatEn.keys()].filter((k) => !flatAr.has(k));
    const missingInEn = [...flatAr.keys()].filter((k) => !flatEn.has(k));
    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);
  });

  it('uses the same placeholders in both languages', () => {
    const mismatched = [...flatEn.entries()]
      .filter(([k, v]) => flatAr.has(k) && placeholders(v).join() !== placeholders(flatAr.get(k)!).join())
      .map(([k]) => k);
    expect(mismatched).toEqual([]);
  });

  it('has no empty messages', () => {
    const empty = [...flatEn, ...flatAr].filter(([, v]) => v.trim() === '').map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it('describes every role card, status and night step', () => {
    for (const card of CARD_IDS) {
      for (const field of ['name', 'tagline', 'ability', 'goal', 'tips']) {
        expect(flatEn.has(`roles.${card}.${field}`), `roles.${card}.${field}`).toBe(true);
      }
    }
    for (const s of STATUS_IDS) expect(flatEn.has(`statuses.${s}.name`), s).toBe(true);
    for (const step of NIGHT_STEP_IDS) expect(flatEn.has(`steps.${step}`), step).toBe(true);
  });

  it('translates every error code the API and the engine can return', () => {
    for (const code of [...API_ERROR_CODES, ...ENGINE_ERROR_CODES, 'NETWORK']) {
      expect(flatEn.has(`errors.${code}`), code).toBe(true);
    }
  });

  it('labels every narration clip slot', () => {
    for (const key of NARRATION_CLIP_KEYS) {
      const path = `narrator.${key.replace(':', '.')}`;
      const exact = flatEn.has(path);
      const group = [...flatEn.keys()].some((k) => k.startsWith(`${path}.`));
      expect(exact || group || flatEn.has(`clips.keys.${key}`), key).toBe(true);
    }
  });
});
