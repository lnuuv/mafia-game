/**
 * End-to-end check of the Android bridge contract against the real web app.
 *
 * Injects the app's real bridge.js (android/app/src/main/assets) plus a mock of
 * the native WebMessageListener port that records every message the page sends,
 * then drives a running build of the website in Chromium: the website without
 * the bridge (regression) and the same pages as the Android app sees them.
 * Room API responses come from room-fixture.json, built by the real game engine
 * (regenerate: npx vitest run --config android/e2e/vitest.config.mts).
 *
 *   npm run build && npx next start -p 3100     # in one terminal
 *   node android/e2e/bridge-e2e.mjs             # needs Playwright + Chromium
 *
 * What it cannot cover (native side, real WebView, real TTS/camera) is tested on
 * a device; see docs/ANDROID.md.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = (p) => new URL(p, import.meta.url);
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const BRIDGE = readFileSync(here('../app/src/main/assets/bridge.js'), 'utf8');
const FIXTURE = JSON.parse(readFileSync(here('./room-fixture.json'), 'utf8'));
const CODE = 'K7MP2Q';

const results = [];
const record = (id, name, ok, detail = '') => {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${detail ? ` — ${detail}` : ''}`);
};
async function check(id, name, fn) {
  try {
    const detail = await fn();
    record(id, name, true, typeof detail === 'string' ? detail : '');
  } catch (err) {
    record(id, name, false, String(err?.message ?? err).split('\n')[0]);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const CAPS = { tts: { ar: true, en: false }, scanner: true, vibrate: true, share: true, keepAwake: true, installVoice: true };

function mockPort(caps) {
  const listeners = [];
  const state = { sent: [], caps, scan: [] };
  window.__native = state;
  const deliver = (obj) => listeners.forEach((l) => l({ data: JSON.stringify(obj) }));
  state.emit = (event, data) => deliver({ event, data });
  window.MafiaNativeBridge = {
    postMessage(json) {
      const msg = JSON.parse(json);
      state.sent.push(msg);
      const ok = (value) => setTimeout(() => deliver({ re: msg.id, ok: true, value: value ?? {} }), 5);
      const fail = (error) => setTimeout(() => deliver({ re: msg.id, ok: false, error }), 5);
      if (msg.type === 'hello') return ok({ capabilities: state.caps, bridgeVersion: 1 });
      if (msg.type === 'scanQr') {
        const next = state.scan.shift() ?? { text: null };
        return next.error ? fail(next.error) : ok({ text: next.text });
      }
      ok({});
    },
    addEventListener(type, cb) {
      if (type === 'message') listeners.push(cb);
    },
  };
}

function bridgeScript(caps) {
  return BRIDGE.replace('__MAFIA_CONFIG__', JSON.stringify({ bridgeVersion: 1, appVersion: '1.0.0-debug', capabilities: caps }));
}

async function newPage(browser, { app, caps = CAPS, view = 'inGame', lang = 'en' }) {
  const context = await browser.newContext({ locale: lang === 'ar' ? 'ar' : 'en-US', viewport: { width: 412, height: 915 } });
  await context.addCookies([{ name: 'NEXT_LOCALE', value: lang, url: BASE }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.stateRequests = 0;
  page.roomView = view;
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } }));
  await page.route(`**/api/rooms/${CODE}`, (route) => route.fulfill({ status: 200, json: { code: CODE } }));
  await page.route(`**/api/rooms/${CODE}/state`, (route) => {
    page.stateRequests += 1;
    route.fulfill({ status: 200, json: { ...FIXTURE[page.roomView], serverNow: Date.now() } });
  });
  if (app) {
    await page.addInitScript(mockPort, caps);
    await page.addInitScript(bridgeScript(caps));
  }
  page.errors = errors;
  return page;
}

const sent = (page, type) => page.evaluate((t) => window.__native.sent.filter((m) => m.type === t), type);
async function pressBack(page) {
  const seq = Math.floor(Math.random() * 1e6);
  await page.evaluate((s) => window.__native.emit('back', { seq: s }), seq);
  await page.waitForFunction((s) => window.__native.sent.some((m) => m.type === 'back.result' && m.seq === s), seq, { timeout: 3000 });
  return page.evaluate((s) => window.__native.sent.find((m) => m.type === 'back.result' && m.seq === s), seq);
}

const browser = await chromium.launch();
try {
  // ---------------- Browser (website) regression: no bridge ----------------
  {
    const page = await newPage(browser, { app: false });
    await page.goto(`${BASE}/join`);
    await check('W1', 'website: no native bridge, scan opens the web scanner dialog', async () => {
      assert((await page.evaluate(() => typeof window.MafiaNative)) === 'undefined', 'MafiaNative leaked into the website');
      await page.getByRole('button', { name: /Scan QR code/ }).click();
      await page.locator('dialog[open]').waitFor({ timeout: 3000 });
    });
    await page.goto(`${BASE}/settings`);
    await check('W2', 'website: settings shows no app-only voice hint', async () => {
      await page.getByText('Narrator voice').first().waitFor();
      assert((await page.getByText('No voice for this language').count()) === 0, 'hint shown on the website');
    });
    await page.goto(`${BASE}/room/${CODE}`);
    await check('W3', 'website: in-game room renders; offline strip still shown in browsers', async () => {
      await page.getByText('Test room').first().waitFor({ timeout: 8000 });
      await page.context().setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.getByText('Connection lost').waitFor({ timeout: 3000 });
      await page.context().setOffline(false);
    });
    await check('W4', 'website: no page errors', async () => assert(page.errors.length === 0, page.errors.join(' | ')));
    await page.context().close();
  }

  // ---------------- Android app mode: real bridge.js + mock native port ----------------
  {
    const page = await newPage(browser, { app: true });
    await page.goto(`${BASE}/settings`);
    await check('A1', 'bridge installed: window.MafiaNative (android) and hello handshake', async () => {
      const info = await page.evaluate(() => ({ platform: window.MafiaNative?.platform, frozen: Object.isFrozen(window.MafiaNative) }));
      assert(info.platform === 'android' && info.frozen, JSON.stringify(info));
      assert((await sent(page, 'hello')).length === 1, 'no hello');
    });
    await check('A2', 'settings: missing English voice hint → opens system voice installer', async () => {
      await page.getByText('No voice for this language').waitFor({ timeout: 3000 });
      await page.getByRole('button', { name: 'Install a voice' }).click();
      await page.waitForFunction(() => window.__native.sent.some((m) => m.type === 'tts.installVoice'));
    });
    await check('A3', 'settings: hint disappears when the app reports the voice installed', async () => {
      await page.evaluate(() => window.__native.emit('capabilities', { ...window.__native.caps, tts: { ar: true, en: true } }));
      await page.getByText('No voice for this language').waitFor({ state: 'detached', timeout: 3000 });
    });
    await check('A4', 'narrator test → speechSynthesis polyfill → native tts.speak (en)', async () => {
      await page.getByRole('button', { name: /Test the narrator/i }).click();
      await page.waitForFunction(() => window.__native.sent.some((m) => m.type === 'tts.speak'), null, { timeout: 5000 });
      const [m] = await sent(page, 'tts.speak');
      assert(m.lang === 'en' && m.text.trim().length > 0, JSON.stringify(m));
      return `"${m.text.slice(0, 40)}…" rate=${m.rate} pitch=${m.pitch}`;
    });
    await check('A5', 'vibration test → navigator.vibrate polyfill → native vibrate', async () => {
      await page.getByRole('button', { name: /Test vibration/i }).click();
      await page.waitForFunction(() => window.__native.sent.some((m) => m.type === 'vibrate'), null, { timeout: 3000 });
      const [m] = await sent(page, 'vibrate');
      assert(JSON.stringify(m.pattern) === '[180,90,180]', JSON.stringify(m.pattern));
    });
    await check('A6', 'back on a plain page: not handled, page declares managed=true', async () => {
      const r = await pressBack(page);
      assert(r.handled === false && r.managed === true, JSON.stringify(r));
    });
    await check('A7', 'polyfills: share, wakeLock, cancel speech', async () => {
      await page.evaluate(async () => {
        await navigator.share({ title: 'Room', url: location.origin + '/j/AbCdEfGhIjKlMnOpQrSt' });
        const s = await navigator.wakeLock.request('screen');
        await s.release();
        speechSynthesis.cancel();
      });
      const share = await sent(page, 'share');
      const awake = (await sent(page, 'keepAwake')).map((m) => m.on);
      assert(share.length === 1 && share[0].url.endsWith('/j/AbCdEfGhIjKlMnOpQrSt'), 'share ' + JSON.stringify(share));
      assert(JSON.stringify(awake) === '[true,false]', 'keepAwake ' + JSON.stringify(awake));
      assert((await sent(page, 'tts.stop')).length >= 1, 'no tts.stop');
    });
    await check('A8', 'no page errors (settings)', async () => assert(page.errors.length === 0, page.errors.join(' | ')));
    await page.context().close();
  }

  {
    const page = await newPage(browser, { app: true });
    await page.goto(`${BASE}/join`);
    await check('A9', 'join: scan uses the native scanner; camera denied is explained', async () => {
      await page.evaluate(() => window.__native.scan.push({ error: 'permission_denied' }));
      await page.getByRole('button', { name: /Scan QR code/ }).click();
      await page.getByText('Camera access was denied').waitFor({ timeout: 3000 });
      assert((await page.locator('dialog[open]').count()) === 0, 'web scanner dialog opened in the app');
      assert((await sent(page, 'scanQr')).length === 1, 'scanQr not sent');
    });
    await check('A10', 'join: closing the scanner (null) changes nothing', async () => {
      await page.evaluate(() => window.__native.scan.push({ text: null }));
      await page.getByRole('button', { name: /Scan QR code/ }).click();
      await page.waitForFunction(() => window.__native.sent.filter((m) => m.type === 'scanQr').length === 2);
      await page.waitForTimeout(200);
      assert(page.url().endsWith('/join'), page.url());
      assert((await page.getByText('Camera access was denied').count()) === 0, 'stale error kept');
    });
    await check('A11', 'join: a scanned room link from this site opens the room', async () => {
      await page.evaluate((u) => window.__native.scan.push({ text: u }), `${BASE}/room/k7mp2q`);
      await page.getByRole('button', { name: /Scan QR code/ }).click();
      await page.waitForURL(`**/room/${CODE}`, { timeout: 8000 });
    });
    await check('A12', 'join: a QR code for another site is rejected', async () => {
      await page.goto(`${BASE}/join`);
      await page.evaluate(() => window.__native.scan.push({ text: 'https://evil.example/room/K7MP2Q' }));
      await page.getByRole('button', { name: /Scan QR code/ }).click();
      await page.getByRole('alert').filter({ hasText: /QR/ }).waitFor({ timeout: 3000 });
      assert(page.url().endsWith('/join'), page.url());
    });
    await page.context().close();
  }

  {
    const page = await newPage(browser, { app: true });
    await page.goto(`${BASE}/room/${CODE}`);
    await check('A13', 'room (in game): renders with the bridge; screen kept awake', async () => {
      await page.getByText('Test room').first().waitFor({ timeout: 8000 });
      await page.waitForFunction(() => window.__native.sent.some((m) => m.type === 'keepAwake' && m.on === true), null, { timeout: 3000 });
    });
    await check('A14', 'room (in game): back asks before leaving the game screen', async () => {
      const r = await pressBack(page);
      assert(r.handled === true, JSON.stringify(r));
      await page.locator('dialog[open]').getByText('Leave the game screen?').waitFor({ timeout: 3000 });
    });
    await check('A15', 'room: back again closes the dialog and stays in the game', async () => {
      const r = await pressBack(page);
      assert(r.handled === true, JSON.stringify(r));
      await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 3000 });
      assert(page.url().endsWith(`/room/${CODE}`), page.url());
    });
    await check('A16', 'room: app resume refetches the game state', async () => {
      const before = page.stateRequests;
      await page.evaluate(() => window.__native.emit('resume'));
      await page.waitForFunction(() => true);
      for (let i = 0; i < 20 && page.stateRequests === before; i++) await page.waitForTimeout(100);
      assert(page.stateRequests > before, `requests ${before} → ${page.stateRequests}`);
    });
    await check('A17', 'room: offline → only the app banner (no duplicate web strip)', async () => {
      await page.context().setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.waitForTimeout(300);
      assert((await page.getByText('Connection lost').count()) === 0, 'web strip shown in the app');
      await page.context().setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    });
    await check('A18', 'room: confirming leaves to Home (still a member: no leave request)', async () => {
      await pressBack(page);
      const leaveCalls = [];
      page.on('request', (req) => req.method() === 'POST' && leaveCalls.push(req.url()));
      await page.locator('dialog[open]').getByRole('button', { name: 'Leave screen' }).click();
      await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 5000 });
      assert(leaveCalls.length === 0, 'POSTs: ' + leaveCalls.join(', '));
    });
    await check('A19', 'home: back is not handled (the app moves to the background)', async () => {
      const r = await pressBack(page);
      assert(r.handled === false && r.managed === true, JSON.stringify(r));
    });
    await check('A20', 'no page errors (room)', async () => assert(page.errors.length === 0, page.errors.join(' | ')));
    await page.context().close();
  }

  {
    const page = await newPage(browser, { app: true, view: 'lobby' });
    await page.goto(`${BASE}/room/${CODE}`);
    await check('A21', 'room (lobby): back goes straight Home without a prompt', async () => {
      await page.getByText('Test room').first().waitFor({ timeout: 8000 });
      const r = await pressBack(page);
      assert(r.handled === true, JSON.stringify(r));
      await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 5000 });
    });
    await check('A22', 'no page errors (lobby)', async () => assert(page.errors.length === 0, page.errors.join(' | ')));
    await page.context().close();
  }

  {
    const caps = { ...CAPS, scanner: false };
    const page = await newPage(browser, { app: true, caps });
    await page.goto(`${BASE}/join`);
    await check('A23', 'join on a phone without a camera: explained, scanner not opened', async () => {
      await page.getByRole('button', { name: /Scan QR code/ }).click();
      await page.getByText('No camera is available').waitFor({ timeout: 3000 });
      assert((await sent(page, 'scanQr')).length === 0, 'scanQr sent');
    });
    await page.context().close();
  }

  {
    const caps = { ...CAPS, tts: { ar: false, en: true } };
    const page = await newPage(browser, { app: true, caps, lang: 'ar' });
    await page.goto(`${BASE}/settings`);
    await check('R1', 'Arabic: page is RTL and the missing Arabic voice is explained in Arabic', async () => {
      assert((await page.evaluate(() => document.documentElement.dir)) === 'rtl', 'not rtl');
      await page.getByText('لا يوجد صوت مثبّت لهذه اللغة').waitFor({ timeout: 3000 });
      await page.getByRole('button', { name: 'تثبيت صوت' }).waitFor();
    });
    await check('R2', 'Arabic: narrator test speaks Arabic text with lang=ar', async () => {
      await page.getByRole('button', { name: /اختبار|تجربة/ }).first().click();
      await page.waitForFunction(() => window.__native.sent.some((m) => m.type === 'tts.speak'), null, { timeout: 5000 });
      const [m] = await sent(page, 'tts.speak');
      assert(m.lang === 'ar' && /[\u0600-\u06FF]/.test(m.text), JSON.stringify(m));
      return `"${m.text.slice(0, 30)}…"`;
    });
    page.roomView = 'inGame';
    await page.goto(`${BASE}/room/${CODE}`);
    await check('R3', 'Arabic: in-game back prompt is in Arabic', async () => {
      await page.getByText('Test room').first().waitFor({ timeout: 8000 });
      await pressBack(page);
      await page.locator('dialog[open]').getByText('مغادرة شاشة اللعبة؟').waitFor({ timeout: 3000 });
      await page.locator('dialog[open]').getByRole('button', { name: 'مغادرة الشاشة' }).waitFor();
    });
    await check('R4', 'no page errors (Arabic)', async () => assert(page.errors.length === 0, page.errors.join(' | ')));
    await page.context().close();
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
