import { describe, expect, it } from 'vitest';
import type { GameState } from '../types';
import { advanceTo, director, moderator, player, run, setup } from './helpers';
import type { DeepPartial, GameSettings } from '../settings';

function toVoting(roles: Parameters<typeof setup>[0], settings: DeepPartial<GameSettings> = {}, mode: 'auto_director' | 'moderator' = 'auto_director') {
  const base = setup(roles, { settings: { day: { accusationEnabled: false }, ...settings }, mode });
  let s = base.state;
  if (mode === 'moderator') {
    s = run(s, moderator, { type: 'MOD_CONFIRM_ROLES' });
    for (const id of s.seatOrder) s = run(s, player(id), { type: 'READY' });
  }
  // skip the night with no kills
  s = advanceTo(s, 'MORNING', mode === 'moderator' ? moderator : director);
  s = advanceTo(s, 'VOTING', mode === 'moderator' ? moderator : director);
  return s;
}

const vote = (s: GameState, voter: string, target: string) => run(s, player(voter), { type: 'VOTE', targetId: target });

describe('voting', () => {
  const roles = ['mafia', 'citizen', 'citizen', 'citizen', 'citizen', 'mayor'] as const;

  it('eliminates the plurality target and closes automatically when everyone voted', () => {
    let s = toVoting([...roles]);
    expect(s.phase).toBe('VOTING');
    s = vote(s, 'p1', 'p2');
    s = vote(s, 'p2', 'p1');
    s = vote(s, 'p3', 'p1');
    s = vote(s, 'p4', 'p1');
    s = vote(s, 'p5', 'p2');
    s = vote(s, 'p6', 'p3');
    expect(s.phase).toBe('ELIMINATION');
    expect(s.players.p1.alive).toBe(false);
    expect(s.pendingWin?.endedBy).toBe('town');
  });

  it('prevents duplicate votes, self votes and invalid targets', () => {
    const s = vote(toVoting([...roles]), 'p1', 'p2');
    expect(() => vote(s, 'p1', 'p3')).toThrow(/ALREADY_SUBMITTED/);
    expect(() => vote(s, 'p2', 'p2')).toThrow(/INVALID_TARGET/);
    expect(() => vote(s, 'p2', 'nobody')).toThrow(/INVALID_TARGET/);
  });

  it('applies the mayor double vote', () => {
    let s = toVoting([...roles]);
    s = vote(s, 'p6', 'p2'); // mayor: 2
    s = vote(s, 'p1', 'p3');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.day!.lastResult!.tally.find((t) => t.targetId === 'p2')!.votes).toBe(2);
    expect(s.players.p2.alive).toBe(false);
  });

  it('dead players cannot vote', () => {
    let s = toVoting([...roles]);
    s.players.p5.alive = false;
    expect(() => vote(s, 'p5', 'p1')).toThrow(/NOT_ALIVE/);
    s = vote(s, 'p1', 'p2');
    expect(s.day!.votes.p1).toBe('p2');
  });

  it('tie: revote among tied players, then no elimination', () => {
    let s = toVoting([...roles], { voting: { tieBehavior: 'revote', maxRevotes: 1 } });
    s = vote(s, 'p1', 'p2');
    s = vote(s, 'p2', 'p1');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('VOTING');
    expect(s.day!.ballot).toBe(2);
    expect(s.day!.candidates.sort()).toEqual(['p1', 'p2']);
    s = vote(s, 'p1', 'p2');
    s = vote(s, 'p2', 'p1');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('ELIMINATION');
    expect(s.day!.lastResult!.outcome).toBe('tie_no_elimination');
  });

  it('tie: defense again', () => {
    let s = toVoting([...roles], { voting: { tieBehavior: 'defense_again' } });
    s = vote(s, 'p1', 'p2');
    s = vote(s, 'p2', 'p1');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('DEFENSE');
    expect(s.day!.defenseQueue.sort()).toEqual(['p1', 'p2']);
  });

  it('tie: moderator decides in mode 4', () => {
    let s = toVoting([...roles], { voting: { tieBehavior: 'moderator' } }, 'moderator');
    s = vote(s, 'p1', 'p2');
    s = vote(s, 'p2', 'p1');
    s = run(s, moderator, { type: 'ADVANCE' });
    expect(s.phase).toBe('ELIMINATION');
    expect(s.day!.awaitingModeratorTie).toBe(true);
    expect(() => run(s, moderator, { type: 'ADVANCE' })).toThrow(/NOT_ALLOWED/);
    s = run(s, moderator, { type: 'MOD_RESOLVE_TIE', playerId: 'p1' });
    expect(s.players.p1.alive).toBe(false);
  });

  it('majority rule requires more than half of the voting weight', () => {
    let s = toVoting([...roles], { voting: { rule: 'majority' } });
    s = vote(s, 'p1', 'p2');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.day!.lastResult!.outcome).toBe('no_majority');
    expect(s.players.p2.alive).toBe(true);
  });

  it('public voting exposes who voted for whom, secret voting does not', () => {
    let s = toVoting([...roles], { voting: { mode: 'public' } });
    s = vote(s, 'p1', 'p2');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.day!.lastResult!.publicVotes).toEqual({ p1: 'p2' });
    let t = toVoting([...roles], { voting: { mode: 'secret' } });
    t = vote(t, 'p1', 'p2');
    t = run(t, director, { type: 'ADVANCE' });
    expect(t.day!.lastResult!.publicVotes).toBeUndefined();
  });

  it('jester wins when voted out and the game continues by default', () => {
    let s = toVoting(['mafia', 'mafia', 'jester', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen']);
    s = vote(s, 'p1', 'p3');
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.players.p3.alive).toBe(false);
    expect(s.independentWinners).toEqual(['p3']);
    expect(s.pendingWin).toBeNull();
  });
});
