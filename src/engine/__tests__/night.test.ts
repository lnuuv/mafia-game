import { describe, expect, it } from 'vitest';
import { EngineError } from '../errors';
import { director, playNight, player, run, setup } from './helpers';

const kill = (t: string) => ({ kind: 'mafia_kill' as const, targetId: t });

describe('night resolution', () => {
  it('mafia kills the chosen victim and the morning announces it', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'citizen', 'detective']);
    expect(state.phase).toBe('NIGHT');
    const s = playNight(state, { p1: [kill('p2')] });
    expect(s.phase).toBe('MORNING');
    expect(s.players.p2.alive).toBe(false);
    expect(s.players.p2.deathCause).toBe('mafia');
    expect(s.log.at(-1)).toMatchObject({ type: 'night_deaths', deaths: [{ playerId: 'p2' }] });
  });

  it('doctor heal saves the mafia victim', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'doctor', 'citizen']);
    const s = playNight(state, { p1: [kill('p2')], p4: [{ kind: 'heal', targetId: 'p2' }] });
    expect(s.players.p2.alive).toBe(true);
  });

  it('doctor cannot heal the same player two nights in a row (default)', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'doctor', 'citizen', 'citizen']);
    let s = playNight(state, { p1: [kill('p6')], p4: [{ kind: 'heal', targetId: 'p2' }] });
    expect(s.players.p4.runtime.lastTargets.heal).toBe('p2');
    s = run(s, director, { type: 'ADVANCE' }); // morning -> discussion
    s = run(s, director, { type: 'ADVANCE' }); // -> accusation
    s = run(s, director, { type: 'ADVANCE' }); // no accusation -> night
    expect(s.phase).toBe('NIGHT');
    // mafia step first, then doctor step
    s = run(s, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    expect(() => run(s, player('p4'), { type: 'NIGHT_ACTION', actions: [{ kind: 'heal', targetId: 'p2' }] })).toThrow(EngineError);
  });

  it('guard protection blocks poison when configured, doctor does not', () => {
    const base = ['mafia', 'witch', 'guard', 'citizen', 'citizen', 'citizen'] as const;
    let { state } = setup([...base]);
    let s = playNight(state, { p2: [{ kind: 'witch_poison', targetId: 'p4' }], p3: [{ kind: 'guard', targetId: 'p4' }] });
    expect(s.players.p4.alive).toBe(true);
    ({ state } = setup(['mafia', 'witch', 'doctor', 'citizen', 'citizen', 'citizen']));
    s = playNight(state, { p2: [{ kind: 'witch_poison', targetId: 'p4' }], p3: [{ kind: 'heal', targetId: 'p4' }] });
    expect(s.players.p4.alive).toBe(false);
    expect(s.players.p4.deathCause).toBe('poison');
    expect(s.players.p2.runtime.usesLeft.witch_poison).toBe(0);
  });

  it('witch sees the provisional mafia victim and can heal them', () => {
    const { state } = setup(['mafia', 'witch', 'citizen', 'citizen', 'citizen']);
    const s = playNight(state, { p1: [kill('p3')], p2: [{ kind: 'witch_heal', targetId: 'p3' }] });
    expect(s.players.p3.alive).toBe(true);
    expect(s.players.p2.runtime.usesLeft.witch_heal).toBe(0);
  });

  it('witch cannot use both potions in one night by default', () => {
    const { state } = setup(['mafia', 'witch', 'citizen', 'citizen', 'citizen']);
    const s = run(state, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    expect(() =>
      run(s, player('p2'), {
        type: 'NIGHT_ACTION',
        actions: [
          { kind: 'witch_heal', targetId: 'p3' },
          { kind: 'witch_poison', targetId: 'p4' },
        ],
      }),
    ).toThrow(/witch/);
  });

  it('sniper has limited shots', () => {
    const { state } = setup(['mafia', 'sniper', 'citizen', 'citizen', 'citizen', 'citizen']);
    const s = playNight(state, { p2: [{ kind: 'snipe', targetId: 'p1' }] });
    expect(s.players.p1.alive).toBe(false);
    expect(s.players.p2.runtime.usesLeft.snipe).toBe(0);
    expect(s.phase).toBe('MORNING');
    expect(s.pendingWin?.endedBy).toBe('town');
  });

  it('sniper bypassing protection is configurable', () => {
    const roles = ['mafia', 'mafia', 'sniper', 'doctor', 'citizen', 'citizen', 'citizen'] as const;
    let s = playNight(setup([...roles]).state, { p3: [{ kind: 'snipe', targetId: 'p1' }], p4: [{ kind: 'heal', targetId: 'p1' }] });
    expect(s.players.p1.alive).toBe(true);
    s = playNight(setup([...roles], { settings: { roleRules: { sniper: { bypassesProtection: true } } } }).state, {
      p3: [{ kind: 'snipe', targetId: 'p1' }],
      p4: [{ kind: 'heal', targetId: 'p1' }],
    });
    expect(s.players.p1.alive).toBe(false);
  });

  it('hypnotist blocks the target ability for the night', () => {
    const { state } = setup(['hypnotist', 'mafia', 'doctor', 'citizen', 'citizen', 'citizen', 'citizen']);
    const s = playNight(state, {
      p1: [{ kind: 'hypnotize', targetId: 'p3' }],
      p2: [kill('p4')],
      p3: [{ kind: 'heal', targetId: 'p4' }],
    });
    expect(s.players.p4.alive).toBe(false);
    expect(s.inbox.p3).toContainEqual({ type: 'hypnotized', round: 1 });
  });

  it('detective sees mafia, the boss appears innocent, a framed citizen looks guilty', () => {
    const roles = ['mafia', 'mafia_boss', 'deceiver', 'detective', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen'] as const;
    let s = playNight(setup([...roles]).state, { p4: [{ kind: 'investigate', targetId: 'p1' }] });
    expect(s.inbox.p4.at(-1)).toMatchObject({ type: 'investigation', targetId: 'p1', result: 'mafia' });
    s = playNight(setup([...roles]).state, { p4: [{ kind: 'investigate', targetId: 'p2' }] });
    expect(s.inbox.p4.at(-1)).toMatchObject({ targetId: 'p2', result: 'not_mafia' });
    s = playNight(setup([...roles]).state, { p3: [{ kind: 'frame', targetId: 'p5' }], p4: [{ kind: 'investigate', targetId: 'p5' }] });
    expect(s.inbox.p4.at(-1)).toMatchObject({ targetId: 'p5', result: 'mafia' });
  });

  it('immediate investigation result is available before the night ends', () => {
    const { state } = setup(['mafia', 'detective', 'citizen', 'citizen', 'citizen']);
    let s = run(state, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    s = run(s, player('p2'), { type: 'NIGHT_ACTION', actions: [{ kind: 'investigate', targetId: 'p1' }] });
    expect(s.inbox.p2?.[0]).toMatchObject({ result: 'mafia' });
  });

  it('avenger killing a citizen dies of guilt (default penalty)', () => {
    const { state } = setup(['mafia', 'avenger', 'citizen', 'citizen', 'citizen', 'citizen']);
    const s = playNight(state, { p2: [{ kind: 'vigilante_kill', targetId: 'p3' }] });
    expect(s.players.p3.alive).toBe(false);
    expect(s.players.p2.alive).toBe(false);
    expect(s.players.p2.deathCause).toBe('guilt');
  });

  it('lovers die together and keep their own roles and factions', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen', 'doctor'], {
      settings: { lovers: { enabled: true } },
      lovers: [1, 2],
    });
    expect(state.players.p1.role).toBe('mafia');
    expect(state.players.p1.faction).toBe('mafia');
    expect(state.players.p2.faction).toBe('town');
    const s = playNight(state, { p1: [kill('p2')] });
    expect(s.players.p2.alive).toBe(false);
    expect(s.players.p1.alive).toBe(false);
    expect(s.players.p1.deathCause).toBe('heartbreak');
  });

  it('spy tracks who a player visited', () => {
    const { state } = setup(['mafia', 'spy', 'citizen', 'citizen', 'citizen', 'citizen']);
    const s = playNight(state, { p1: [kill('p4')], p2: [{ kind: 'spy', targetId: 'p1' }] });
    expect(s.inbox.p2.at(-1)).toMatchObject({ type: 'spy_report', targetId: 'p1', visited: ['p4'] });
  });

  it('mafia boss breaks a kill-vote tie', () => {
    const { state } = setup(['mafia', 'mafia_boss', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen']);
    const s = playNight(state, { p1: [kill('p3')], p2: [kill('p4')] });
    expect(s.players.p4.alive).toBe(false);
    expect(s.players.p3.alive).toBe(true);
  });

  it('rejects actions from dead players, wrong steps and duplicate submissions', () => {
    const { state } = setup(['mafia', 'detective', 'citizen', 'citizen', 'citizen']);
    // detective acts in a later step than the mafia
    expect(() => run(state, player('p2'), { type: 'NIGHT_ACTION', actions: [{ kind: 'investigate', targetId: 'p1' }] })).toThrow(/NOT_YOUR_TURN|INVALID/);
    const s = run(state, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    expect(() => run(s, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p4')] })).toThrow();
    expect(() => run(state, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p1')] })).toThrow(/INVALID_TARGET/);
  });

  it('runs a fake step for a dead role without leaking it through the timer', () => {
    const { state } = setup(['mafia', 'detective', 'citizen', 'citizen', 'citizen', 'citizen']);
    let s = playNight(state, { p1: [kill('p2')] }); // detective dies
    expect(s.players.p2.alive).toBe(false);
    s = run(s, director, { type: 'ADVANCE' });
    s = run(s, director, { type: 'ADVANCE' });
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('NIGHT');
    s = run(s, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    const step = s.night!.steps[s.night!.stepIndex];
    expect(step.id).toBe('detective');
    expect(step.fake).toBe(true);
    expect(s.timer.durationMs).toBe(s.settings.timers.nightStep! * 1000);
  });
});
