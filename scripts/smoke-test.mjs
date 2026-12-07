#!/usr/bin/env node
// End-to-end smoke test against a running deployment: creates a Mode 3
// (player-host) room, joins five players, plays a full game through the
// public API and checks the anti-cheat guarantees on every view.
//
// Usage: node scripts/smoke-test.mjs [baseUrl]     (default http://localhost:3000)
// Uses ~6 joins and 1 room creation of the per-IP rate limits.

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

function check(cond, message) {
  if (cond) return;
  failures++;
  console.error(`  ✗ ${message}`);
}

class Client {
  constructor(name) {
    this.name = name;
    this.cookies = new Map();
  }
  async req(method, path, body, headers = {}) {
    const h = { ...headers };
    if (body !== undefined) h['content-type'] = 'application/json';
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i);
      const v = kv.slice(i + 1);
      if (v && !/max-age=0/i.test(c)) this.cookies.set(k, v);
      else this.cookies.delete(k);
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  }
  state(code) {
    return this.req('GET', `/api/rooms/${code}/state`);
  }
  cmd(code, command) {
    return this.req('POST', `/api/rooms/${code}/command`, command);
  }
}

function assertNoLeaks(view, who) {
  const g = view.game;
  if (!g) return;
  check(g.viewer !== 'moderator', `${who}: unexpected moderator view`);
  check(g.admin === null, `${who}: received the admin view`);
  check(!g.permissions.some((p) => p.startsWith('admin.')), `${who}: has admin permissions`);
  for (const p of g.public.players) {
    if (p.alive) check(!('revealedRole' in p) && !('role' in p), `${who}: sees the role of living player ${p.name}`);
  }
  if (g.me) {
    const others = JSON.stringify({ ...g, me: null });
    check(!others.includes('"teammates"'), `${who}: teammate data outside the private view`);
  }
}

async function main() {
  console.log(`Smoke test against ${BASE}`);
  const health = await new Client('probe').req('GET', '/api/health');
  check(health.status === 200 && health.json.database === true, `health check failed: ${JSON.stringify(health.json)}`);

  // --- create room --------------------------------------------------------
  const host = new Client('Host');
  const created = await host.req('POST', '/api/rooms', { mode: 'player_host', roomName: 'Smoke test', hostName: 'Host', language: 'en' });
  check(created.status === 201, `create room: ${created.status} ${JSON.stringify(created.json)}`);
  const code = created.json.code;
  console.log(`  room ${code}`);
  let hv = (await host.state(code)).json;
  check(hv.me?.canManage === true, 'host can manage the lobby');
  check(typeof hv.room?.invitePath === 'string', 'host receives the invite link');
  const token = hv.room.invitePath.split('/').pop();

  // --- invitations, joining and access control ----------------------------
  const outsider = new Client('Outsider');
  check((await outsider.state(code)).status === 401, 'non-members cannot read room state');
  const inv = await outsider.req('GET', `/api/invite/${token}`);
  check(inv.status === 200 && inv.json.code === code, 'invite link resolves to the room');
  const badInvite = await outsider.req('POST', `/api/rooms/${code}/join`, { name: 'Mallory', invite: 'x'.repeat(22), language: 'en' });
  check(badInvite.status >= 400 && badInvite.json?.error?.code === 'INVITE_INVALID', `forged invite rejected (${badInvite.status})`);
  const csrf = await host.req('POST', `/api/rooms/${code}/command`, { type: 'SET_LOCK', locked: true }, { origin: 'https://evil.example' });
  check(csrf.status === 403, `cross-site command rejected (${csrf.status})`);

  const players = [host];
  for (const name of ['Amal', 'Badr', 'Carim', 'Dana', 'Eyad']) {
    const c = new Client(name);
    const j = await c.req('POST', `/api/rooms/${code}/join`, { name, invite: token, language: 'en' });
    check(j.status === 200 || j.status === 201, `${name} joins: ${j.status} ${JSON.stringify(j.json)}`);
    players.push(c);
  }
  const dup = await new Client('dup').req('POST', `/api/rooms/${code}/join`, { name: 'amal', invite: token, language: 'en' });
  check(dup.json?.error?.code === 'NAME_TAKEN', 'duplicate names are refused');

  const amalLobby = (await players[1].state(code)).json;
  check(amalLobby.room.invitePath === null, 'players do not receive the invite token');
  check(amalLobby.room.balance === null, 'players do not receive the balance report');
  const kickTry = await players[1].cmd(code, { type: 'START_GAME' });
  check(kickTry.status === 403, `players cannot start the game (${kickTry.status})`);

  // --- start --------------------------------------------------------------
  let r = await host.cmd(code, { type: 'USE_RECOMMENDED_ROLES' });
  check(r.status === 200, `recommended roles: ${JSON.stringify(r.json)}`);
  r = await host.cmd(code, { type: 'START_GAME' });
  check(r.status === 200, `start game: ${JSON.stringify(r.json)}`);

  // --- play ---------------------------------------------------------------
  const seenPhases = new Set();
  let finished = null;
  for (let i = 0; i < 400 && !finished; i++) {
    const views = await Promise.all(players.map((p) => p.state(code).then((x) => x.json)));
    views.forEach((v, idx) => assertNoLeaks(v, players[idx].name));
    const g = views[0].game;
    if (!g) {
      await sleep(300);
      continue;
    }
    const pub = g.public;
    seenPhases.add(pub.phase);
    if (pub.phase === 'GAME_OVER') {
      finished = pub.win;
      break;
    }
    const alive = pub.players.filter((p) => p.alive);
    const suspect = alive[alive.length - 1];
    let acted = false;

    for (let k = 0; k < players.length; k++) {
      const me = views[k].game?.me;
      if (!me || !me.alive) continue;
      if (pub.phase === 'ROLE_REVEAL' && !me.ready) {
        await players[k].cmd(code, { type: 'READY' });
        acted = true;
      } else if (pub.phase === 'NIGHT' && me.night && !me.night.submitted) {
        const actions = me.night.options
          .filter((o) => !o.disabledReason && o.targets.length)
          .map((o) => ({ kind: o.kind, targetId: o.targets.find((t) => t !== me.playerId) ?? o.targets[0] }));
        const res = await players[k].cmd(code, { type: 'NIGHT_ACTION', actions });
        check(res.status === 200, `${players[k].name} night action ${JSON.stringify(actions)}: ${JSON.stringify(res.json)}`);
        acted = true;
      } else if (pub.phase === 'ACCUSATION' && me.accusation?.canAccuse && !me.accusation.myAccusation) {
        const target = me.playerId === suspect.id ? alive[0].id : suspect.id;
        await players[k].cmd(code, { type: 'ACCUSE', targetId: target });
        acted = true;
      } else if (pub.phase === 'VOTING' && me.vote?.canVote && me.vote.myVote === null) {
        const cands = pub.day?.candidates ?? [];
        const target = cands.includes(suspect.id) && me.playerId !== suspect.id ? suspect.id : pub.rules.allowAbstain ? 'abstain' : cands.find((c) => c !== me.playerId);
        const res = await players[k].cmd(code, { type: 'VOTE', targetId: target });
        check(res.status === 200, `${players[k].name} vote: ${JSON.stringify(res.json)}`);
        acted = true;
      }
    }
    if (!acted) {
      const res = await host.cmd(code, { type: 'ADVANCE' });
      if (res.status !== 200 && res.json?.error?.code !== 'CONFLICT') {
        check(false, `advance in ${pub.phase}: ${JSON.stringify(res.json)}`);
        await sleep(500);
      }
    }
    await sleep(150);
  }
  console.log(`  phases seen: ${[...seenPhases].join(' → ')}`);
  check(finished !== null, 'game reached GAME_OVER');
  if (finished) console.log(`  result: ${JSON.stringify(finished)}`);

  // --- after the game -----------------------------------------------------
  const endView = (await players[2].state(code)).json;
  check(endView.game?.public.finalReveal !== undefined, 'final reveal is present at game over');
  r = await host.cmd(code, { type: 'BACK_TO_LOBBY' });
  check(r.status === 200 && r.json.room?.status === 'lobby', `back to lobby: ${JSON.stringify(r.json?.room?.status ?? r.json)}`);
  r = await host.cmd(code, { type: 'LEAVE' });
  check(r.status === 200, 'host closes the room');
  const gone = await players[1].state(code);
  check(gone.status === 404, `closed room is gone for players (${gone.status})`);

  console.log(failures === 0 ? '✓ smoke test passed' : `✗ ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
