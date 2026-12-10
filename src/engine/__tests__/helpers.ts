import { applyCommand, type GameCommand } from '../commands';
import { assignRole, linkLovers } from '../distribution';
import { createGame } from '../game';
import type { Actor } from '../permissions';
import { seededRng } from '../rng';
import type { DeepPartial, GameSettings } from '../settings';
import { defaultSettings, emptyRoleCounts, mergeSettings } from '../settings';
import type { GameMode, GameState, NightActionInput, PlayerId, RoleId } from '../types';

export const T0 = 1_700_000_000_000;

export interface Setup {
  state: GameState;
  ids: PlayerId[];
  byRole: (role: RoleId, n?: number) => PlayerId;
}

/**
 * Creates a game whose roles are assigned deterministically by seat
 * (roles[i] -> player p{i+1}) and that is already past the role reveal.
 */
export function setup(
  roles: RoleId[],
  opts: { mode?: GameMode; settings?: DeepPartial<GameSettings>; lovers?: [number, number]; skipReveal?: boolean; seed?: number } = {},
): Setup {
  const mode = opts.mode ?? 'auto_director';
  const counts = emptyRoleCounts();
  for (const r of roles) counts[r] += 1;
  const settings = mergeSettings(defaultSettings(), {
    ...opts.settings,
    roles: counts,
    autoFillCitizens: false,
    distribution: opts.settings?.distribution ?? 'random',
  } as DeepPartial<GameSettings>);
  settings.roles = counts;
  const players = roles.map((_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));
  const { state } = createGame({
    gameId: 'g1',
    mode,
    settings,
    players,
    hostPlayerId: mode === 'player_host' ? 'p1' : null,
    now: T0,
    rng: seededRng(opts.seed ?? 42),
  });
  roles.forEach((r, i) => assignRole(state, `p${i + 1}`, r));
  for (const p of Object.values(state.players)) p.statuses = [];
  if (opts.lovers) linkLovers(state, `p${opts.lovers[0]}`, `p${opts.lovers[1]}`);
  const ids = players.map((p) => p.id);
  const s: Setup = {
    state,
    ids,
    byRole: (role, n = 0) => ids.filter((id) => state.players[id].role === role)[n],
  };
  if (!opts.skipReveal && mode !== 'moderator') {
    s.state = revealAll(s.state);
  }
  return s;
}

let clock = T0;
export function tick(ms = 1000): number {
  clock += ms;
  return clock;
}
export function now(): number {
  return clock;
}

export const rng = seededRng(7);

export function run(state: GameState, actor: Actor, cmd: GameCommand, at?: number): GameState {
  return applyCommand(state, actor, cmd, { now: at ?? tick(10), rng }).state;
}

export const director: Actor = { kind: 'director' };
export const moderator: Actor = { kind: 'moderator' };
export const device: Actor = { kind: 'device' };
export const player = (id: PlayerId, isHost = false): Actor => ({ kind: 'player', playerId: id, isHost });

export function revealAll(state: GameState): GameState {
  let s = state;
  if (s.mode === 'single_device') {
    while (s.phase === 'ROLE_REVEAL') {
      s = run(s, device, { type: 'PASS_REVEAL' });
      s = run(s, device, { type: 'READY' });
    }
    return s;
  }
  for (const id of s.seatOrder) {
    if (s.phase !== 'ROLE_REVEAL') break;
    s = run(s, player(id, s.hostPlayerId === id), { type: 'READY' });
  }
  return s;
}

/** Submits the given actions in whatever step each actor is due, skipping everyone else. */
export function playNight(state: GameState, plan: Record<PlayerId, NightActionInput[]>): GameState {
  let s = state;
  let guard = 0;
  while (s.phase === 'NIGHT' && guard++ < 100) {
    const night = s.night!;
    const step = night.steps[night.stepIndex];
    if (s.mode === 'single_device') {
      const holder = s.pass!.queue[s.pass!.index];
      s = run(s, device, { type: 'PASS_REVEAL' });
      s = run(s, device, { type: 'NIGHT_ACTION', actions: plan[holder] ?? [] });
      // A holder who got a private result reads it, then passes the phone on.
      if (s.phase === 'NIGHT' && s.pass?.revealed) s = run(s, device, { type: 'PASS_DONE' });
      continue;
    }
    if (step.fake) {
      s = run(s, director, { type: 'TICK' }, tick(60_000));
      continue;
    }
    const pending = step.actorIds.filter((id) => !(night.done[step.id] ?? []).includes(id));
    const actorId = pending[0];
    const actions = s.players[actorId] ? (plan[actorId] ?? []) : [];
    // Only send the kinds that belong to this step.
    const kindsForStep = actions.filter((a) => {
      if (step.id === 'all') return true;
      if (step.id === 'mafia') return a.kind === 'mafia_kill';
      return a.kind !== 'mafia_kill';
    });
    s = run(s, player(actorId, s.hostPlayerId === actorId), { type: 'NIGHT_ACTION', actions: kindsForStep });
  }
  return s;
}

export function advanceTo(state: GameState, phase: GameState['phase'], actor: Actor = director): GameState {
  let s = state;
  let guard = 0;
  while (s.phase !== phase && guard++ < 50) s = run(s, actor, { type: 'ADVANCE' });
  return s;
}
