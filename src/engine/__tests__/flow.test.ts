import { describe, expect, it } from 'vitest';
import { applyCommand } from '../commands';
import { canTransition } from '../phases';
import { seededRng } from '../rng';
import type { GameState } from '../types';
import { evaluateWin } from '../win';
import { device, director, moderator, now, playNight, player, run, setup, tick } from './helpers';

describe('state machine', () => {
  it('rejects invalid transitions', () => {
    expect(canTransition('NIGHT', 'VOTING')).toBe(false);
    expect(canTransition('LOBBY', 'NIGHT')).toBe(false);
    expect(canTransition('ELIMINATION', 'NIGHT')).toBe(true);
    expect(canTransition('GAME_OVER', 'NIGHT')).toBe(false);
  });

  it('follows night → morning → discussion → accusation → defense → voting → elimination → night', () => {
    let s = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen']).state;
    const seen: string[] = [s.phase];
    s = playNight(s, { p1: [{ kind: 'mafia_kill', targetId: 'p2' }] });
    seen.push(s.phase);
    s = run(s, director, { type: 'ADVANCE' });
    seen.push(s.phase);
    s = run(s, director, { type: 'ADVANCE' });
    seen.push(s.phase);
    s = run(s, player('p3'), { type: 'ACCUSE', targetId: 'p1' });
    s = run(s, director, { type: 'ADVANCE' });
    seen.push(s.phase);
    s = run(s, director, { type: 'ADVANCE' });
    seen.push(s.phase);
    for (const v of ['p3', 'p4', 'p5', 'p6']) s = run(s, player(v), { type: 'VOTE', targetId: 'p1' });
    s = run(s, player('p1'), { type: 'VOTE', targetId: 'abstain' });
    seen.push(s.phase);
    expect(seen).toEqual(['NIGHT', 'MORNING', 'DISCUSSION', 'ACCUSATION', 'DEFENSE', 'VOTING', 'ELIMINATION']);
    expect(s.pendingWin?.endedBy).toBe('town');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('GAME_OVER');
    expect(s.win?.winners.sort()).toEqual(['p2', 'p3', 'p4', 'p5', 'p6']);
  });

  it('no accusation skips to the next night by default', () => {
    let s = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen']).state;
    s = playNight(s, {});
    s = run(s, director, { type: 'ADVANCE' });
    s = run(s, director, { type: 'ADVANCE' });
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('NIGHT');
    expect(s.round).toBe(2);
  });
});

describe('server-authoritative timers', () => {
  it('times out only after the deadline and can be paused/resumed', () => {
    let s = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen']).state;
    s = playNight(s, {});
    s = run(s, director, { type: 'ADVANCE' }); // discussion, 180s
    expect(s.phase).toBe('DISCUSSION');
    const endsAt = s.timer.endsAt!;
    const early = applyCommand(s, { kind: 'system' }, { type: 'TICK' }, { now: endsAt - 1, rng: seededRng(1) });
    expect(early.changed).toBe(false);
    s = run(s, director, { type: 'PAUSE' }, endsAt - 10_000);
    expect(s.paused).toBe(true);
    expect(s.timer.pausedRemainingMs).toBe(10_000);
    const whilePaused = applyCommand(s, { kind: 'system' }, { type: 'TICK' }, { now: endsAt + 100_000, rng: seededRng(1) });
    expect(whilePaused.state.phase).toBe('DISCUSSION');
    s = run(s, director, { type: 'RESUME' }, endsAt + 100_000);
    expect(s.timer.endsAt).toBe(endsAt + 110_000);
    s = run(s, { kind: 'system' }, { type: 'TICK' }, endsAt + 110_000);
    expect(s.phase).toBe('ACCUSATION');
  });

  it('a disabled timer never times out', () => {
    let s = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen'], { settings: { timers: { discussion: null } } }).state;
    s = playNight(s, {});
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.timer.endsAt).toBeNull();
    s = run(s, { kind: 'system' }, { type: 'TICK' }, now() + 10 * 3600_000);
    expect(s.phase).toBe('DISCUSSION');
  });
});

describe('win conditions', () => {
  it('mafia wins at parity', () => {
    const { state } = setup(['mafia', 'mafia', 'citizen', 'citizen', 'citizen']);
    state.players.p3.alive = false;
    expect(evaluateWin(state)?.endedBy).toBe('mafia');
  });

  it('survivor wins alongside the winning team when alive', () => {
    const { state } = setup(['mafia', 'survivor', 'citizen', 'citizen', 'citizen', 'citizen']);
    state.players.p1.alive = false;
    const r = evaluateWin(state)!;
    expect(r.endedBy).toBe('town');
    expect(r.reasons.p2).toBe('survivor');
    expect(r.reasons.p3).toBe('faction');
  });

  it('lovers can win as the last two alive (variant)', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen'], {
      settings: { lovers: { enabled: true, winIfLastTwo: true } },
      lovers: [1, 2],
    });
    for (const id of ['p3', 'p4', 'p5']) state.players[id].alive = false;
    const r = evaluateWin(state)!;
    expect(r.endedBy).toBe('lovers');
    expect(r.winners.sort()).toEqual(['p1', 'p2']);
  });

  it('lovers keep separate victory conditions by default', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen'], { settings: { lovers: { enabled: true } }, lovers: [1, 2] });
    state.players.p1.alive = false;
    const r = evaluateWin(state)!;
    expect(r.endedBy).toBe('town');
    expect(r.winners).not.toContain('p1');
  });
});

/** Plays a full game in every mode until someone wins. */
function playToEnd(mode: GameState['mode']): GameState {
  const roles = ['mafia', 'mafia_boss', 'detective', 'doctor', 'citizen', 'citizen', 'citizen', 'citizen'] as const;
  let s = setup([...roles], { mode, skipReveal: true }).state;
  const controller = mode === 'single_device' ? device : mode === 'moderator' ? moderator : mode === 'player_host' ? player('p1', true) : director;
  if (mode === 'moderator') s = run(s, moderator, { type: 'MOD_CONFIRM_ROLES' });
  // reveal
  if (mode === 'single_device') {
    while (s.phase === 'ROLE_REVEAL') {
      s = run(s, device, { type: 'PASS_REVEAL' });
      s = run(s, device, { type: 'READY' });
    }
  } else {
    for (const id of s.seatOrder) s = run(s, player(id, id === s.hostPlayerId), { type: 'READY' });
  }
  for (let round = 0; round < 10 && s.phase !== 'GAME_OVER'; round++) {
    const victim = s.seatOrder.find((id) => s.players[id].alive && s.players[id].faction === 'town');
    s = playNight(s, { p1: [{ kind: 'mafia_kill', targetId: victim! }], p2: [{ kind: 'mafia_kill', targetId: victim! }] });
    expect(s.phase).toBe('MORNING');
    s = run(s, controller, { type: 'ADVANCE' });
    if (s.phase === 'GAME_OVER') break;
    s = run(s, controller, { type: 'ADVANCE' }); // -> accusation
    // town accuses a living mafia
    const target = ['p1', 'p2'].find((id) => s.players[id].alive)!;
    if (mode === 'single_device') s = run(s, device, { type: 'NOMINATE', targetId: target });
    else s = run(s, player(s.seatOrder.find((id) => s.players[id].alive && id !== target)!, false), { type: 'ACCUSE', targetId: target });
    s = run(s, controller, { type: 'ADVANCE' }); // -> defense
    s = run(s, controller, { type: 'ADVANCE' }); // -> voting
    expect(s.phase).toBe('VOTING');
    if (mode === 'single_device') {
      while (s.phase === 'VOTING') {
        const holder = s.pass!.queue[s.pass!.index];
        s = run(s, device, { type: 'PASS_REVEAL' });
        s = run(s, device, { type: 'VOTE', targetId: holder === target ? 'abstain' : target });
      }
    } else {
      for (const id of s.seatOrder) {
        if (s.phase !== 'VOTING') break;
        if (!s.players[id].alive) continue;
        s = run(s, player(id, id === s.hostPlayerId), { type: 'VOTE', targetId: id === target ? 'abstain' : target });
      }
    }
    expect(s.phase).toBe('ELIMINATION');
    expect(s.players[target].alive).toBe(false);
    s = run(s, controller, { type: 'ADVANCE' });
    tick(1000);
  }
  return s;
}

describe('complete games in all four modes', () => {
  for (const mode of ['single_device', 'auto_director', 'player_host', 'moderator'] as const) {
    it(`${mode}: plays to a winner`, () => {
      const s = playToEnd(mode);
      expect(s.phase).toBe('GAME_OVER');
      expect(s.win?.endedBy).toBe('town');
    });
  }
});
