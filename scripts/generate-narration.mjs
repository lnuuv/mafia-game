#!/usr/bin/env node
// Records the narrator's fixed lines with ElevenLabs, for every narrator voice
// in src/lib/narrator-voice.json, into public/assets/audio/narrator/<voice>/<lang>/,
// and writes the list the app reads (src/lib/narration-clips.json). Player names
// are not recorded here: the server records each name once per voice, in the
// same voice and settings, when it is first needed.
//
// Usage (the API key is read from a file or ELEVENLABS_API_KEY, never printed):
//   node scripts/generate-narration.mjs --key-file <path> [--voices george,brian] [--only ar|en] [--dry-run] [--force]
//   node scripts/generate-narration.mjs --key-file <path> --credits
//   node scripts/generate-narration.mjs --key-file <path> --list-voices
//   node scripts/generate-narration.mjs --key-file <path> --samples <dir> --voices <elevenlabs id>,<id>
//
// Lines whose text, voice and settings have not changed are skipped, so running
// it again after editing messages/*.json only records what changed. It stops
// before recording anything when the month's remaining credits are not enough.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { narrationClipTexts } from '../src/lib/narration-lines.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = join(ROOT, 'src/lib/narrator-voice.json');
const MANIFEST_PATH = join(ROOT, 'src/lib/narration-clips.json');
const AUDIO_DIR = join(ROOT, 'public/assets/audio/narrator');
const LANGS = ['ar', 'en'];
const API = 'https://api.elevenlabs.io';
/** Sample names that give the parts around a name the right intonation. */
const SAMPLE_NAME = { ar: 'أحمد', en: 'Alex' };

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : (process.argv[i + 1] ?? '');
}
const flag = (name) => process.argv.includes(`--${name}`);

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
const lineTexts = Object.fromEntries(
  LANGS.map((lang) => [lang, narrationClipTexts(JSON.parse(readFileSync(join(ROOT, `messages/${lang}.json`), 'utf8')).narrator)]),
);

function apiKey() {
  const file = arg('key-file');
  if (file) {
    if (!existsSync(file)) fail(`Key file not found: ${file}`);
    const key = readFileSync(file, 'utf8').trim();
    if (!key) fail('The key file is empty.');
    return key;
  }
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  if (flag('dry-run')) return '';
  fail('Give the API key with --key-file <path> or ELEVENLABS_API_KEY.');
}

const KEY = apiKey();

async function api(path, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}${path}`, { ...init, headers: { 'xi-api-key': KEY, ...(init.headers ?? {}) } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const detail = body.slice(0, 300).replace(/\s+/g, ' ');
      if (res.status === 401) fail(`ElevenLabs refused the key (401). Check that it is correct and allows Text to Speech. ${detail}`);
      throw new Error(`ElevenLabs ${res.status}: ${detail}`);
    }
    return res;
  }
}

async function speak(text, voiceId, context = {}) {
  const res = await api(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${config.outputFormat}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: config.modelId,
      voice_settings: config.voiceSettings,
      ...(context.previous ? { previous_text: context.previous } : {}),
      ...(context.next ? { next_text: context.next } : {}),
    }),
  });
  return Buffer.from(await res.arrayBuffer());
}

async function subscription() {
  const sub = await (await api('/v1/user/subscription')).json();
  return { used: sub.character_count, limit: sub.character_limit, reset: new Date(sub.next_character_count_reset_unix * 1000) };
}

async function printCredits() {
  const s = await subscription();
  console.log(`${s.used} of ${s.limit} credits used; ${s.limit - s.used} left until ${s.reset.toISOString().slice(0, 10)}.`);
}

/** Context that makes a part sound joined to the name next to it. */
function contextFor(id, lang) {
  if (id.endsWith('#pre')) return { next: `${SAMPLE_NAME[lang]}.` };
  if (id.endsWith('#post')) return { previous: SAMPLE_NAME[lang] };
  return {};
}

async function listVoices() {
  let voices;
  try {
    voices = (await (await api('/v2/voices?page_size=100')).json()).voices;
  } catch {
    voices = (await (await api('/v1/voices')).json()).voices;
  }
  for (const v of voices) {
    const l = v.labels ?? {};
    console.log(`${v.voice_id}  ${v.name}  [${v.category}]  ${[l.gender, l.age, l.accent, l.description ?? l.descriptive, l.use_case].filter(Boolean).join(', ')}`);
  }
}

async function samples(dir, voiceIds) {
  mkdirSync(dir, { recursive: true });
  const lines = {
    ar: [['night_start', {}], ['deaths#pre', { next: 'أسامة.' }], [null, { previous: 'فقدنا الليلة الماضية', text: 'أسامة' }]],
    en: [['night_start', {}], ['deaths#pre', { next: 'Osama.' }], [null, { previous: 'Last night we lost', text: 'Osama' }]],
  };
  for (const voiceId of voiceIds) {
    for (const lang of LANGS) {
      const parts = [];
      for (const [id, ctx] of lines[lang]) parts.push(await speak(id ? lineTexts[lang][id] : ctx.text, voiceId, id ? ctx : { previous: ctx.previous }));
      const file = join(dir, `${voiceId}-${lang}.mp3`);
      writeFileSync(file, Buffer.concat(parts));
      console.log(`✓ ${file}`);
    }
  }
}

function clipFile(voiceId, id, text, context) {
  const fingerprint = JSON.stringify([voiceId, config.modelId, config.outputFormat, config.voiceSettings, text, context]);
  const hash = createHash('sha256').update(fingerprint).digest('hex').slice(0, 10);
  return `${id.replace(/\./g, '-').replace('#', '_')}.${hash}.mp3`;
}

async function generate() {
  const voices = (arg('voices') ?? Object.keys(config.voices).join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  for (const v of voices) if (!config.voices[v]) fail(`Unknown voice "${v}". Known: ${Object.keys(config.voices).join(', ')}`);
  const langs = arg('only') ? [arg('only')] : LANGS;
  for (const l of langs) if (!LANGS.includes(l)) fail(`Unknown language "${l}".`);
  const force = flag('force');

  const manifest = existsSync(MANIFEST_PATH) ? JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) : {};
  manifest.voices ??= {};

  // Work out what is missing before spending anything.
  const plan = [];
  for (const voice of voices) {
    const voiceId = config.voices[voice].id;
    for (const lang of langs) {
      const old = manifest.voices[voice]?.voiceId === voiceId ? (manifest.voices[voice]?.clips?.[lang] ?? {}) : {};
      const dir = join(AUDIO_DIR, voice, lang);
      const next = {};
      const todo = [];
      for (const [id, text] of Object.entries(lineTexts[lang])) {
        const context = contextFor(id, lang);
        const name = clipFile(voiceId, id, text, context);
        next[id] = { file: `/assets/audio/narrator/${voice}/${lang}/${name}`, text };
        if (force || old[id]?.file !== next[id].file || !existsSync(join(dir, name))) todo.push({ id, text, name, context });
      }
      plan.push({ voice, voiceId, lang, dir, next, todo });
    }
  }
  const needed = plan.reduce((n, p) => n + p.todo.reduce((m, j) => m + j.text.length, 0), 0);
  for (const p of plan) console.log(`${p.voice} ${p.lang}: ${p.todo.length} line(s) to record`);
  console.log(`Needs about ${needed} credits.`);
  if (flag('dry-run') || needed === 0) {
    if (KEY) await printCredits();
    if (needed === 0) console.log('Everything is already recorded.');
    return;
  }
  const sub = await subscription();
  const left = sub.limit - sub.used;
  if (needed > left) {
    fail(`Only ${left} credits are left until ${sub.reset.toISOString().slice(0, 10)}, and this needs about ${needed}. Record fewer voices or languages (--voices, --only), or wait for the reset.`);
  }

  let made = 0;
  for (const p of plan) {
    mkdirSync(p.dir, { recursive: true });
    // Two at a time (the free plan allows few parallel requests).
    const queue = [...p.todo];
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        writeFileSync(join(p.dir, job.name), await speak(job.text, p.voiceId, job.context));
        made++;
        console.log(`✓ ${p.voice} ${p.lang} ${job.id}`);
      }
    };
    await Promise.all([worker(), worker()]);
    // Remove recordings no longer referenced.
    const keep = new Set(Object.values(p.next).map((c) => c.file.split('/').pop()));
    for (const f of readdirSync(p.dir)) if (!keep.has(f)) rmSync(join(p.dir, f));

    const entry = manifest.voices[p.voice]?.voiceId === p.voiceId ? manifest.voices[p.voice] : { voiceId: p.voiceId, clips: {} };
    entry.clips[p.lang] = Object.fromEntries(Object.entries(p.next).sort(([a], [b]) => a.localeCompare(b)));
    manifest.voices[p.voice] = entry;
    // Saved after each voice and language, so an interrupted run keeps what it made.
    writeManifest(manifest);
  }
  console.log(`\nRecorded ${made} line(s), about ${needed} characters.`);
  await printCredits();
}

function writeManifest(manifest) {
  // Configured voices first, in their order.
  const voices = Object.fromEntries(Object.keys(config.voices).filter((v) => manifest.voices[v]).map((v) => [v, manifest.voices[v]]));
  writeFileSync(MANIFEST_PATH, `${JSON.stringify({ modelId: config.modelId, voices }, null, 2)}\n`);
}

if (flag('list-voices')) await listVoices();
else if (flag('credits')) await printCredits();
else if (arg('samples') !== undefined) {
  const ids = (arg('voices') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!ids.length) fail('Give the ElevenLabs voice ids to try with --voices <id>,<id>.');
  await samples(arg('samples'), ids);
  await printCredits();
} else await generate();
