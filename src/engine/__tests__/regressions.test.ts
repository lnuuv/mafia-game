import { describe, expect, it } from 'vitest';
import { buildNightSteps, optionsForStep } from '../night/steps';
import type { NightActionInput } from '../types';
import { buildView } from '../views';
import { advanceTo, device, director, moderator, playNight, player, revealAll, run, setup } from './helpers';

/** Gameplay bugs found by the full-game audit, one test each. */

const kill = (t: string): NightActionInput => ({ kind: 'mafia_kill', targetId: t });

describe('mafia kill with "Mafia and Boss only"', () => {
  it('passes to the rest of the mafia once every core killer is dead', () => {
    const { state } = setup(['mafia', 'deceiver', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen'], {
      settings: { roleRules: { mafia: { killParticipants: 'core_only' } } },
    });
    expect(state.night!.steps.find((s) => s.id === 'mafia')!.actorIds).toEqual(['p1']);
    state.players.p1.alive = false;
    const steps = buildNightSteps(state);
    expect(steps.find((s) => s.id === 'mafia')!.actorIds).toEqual(['p2']);
    expect(optionsForStep(state, state.players.p2, 'mafia').map((o) => o.kind)).toEqual(['mafia_kill']);
  });
});

describe('"not the same player twice in a row"', () => {
  it('only blocks the target of the previous night', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'doctor', 'citizen', 'citizen', 'citizen']);
    let s = playNight(state, { p4: [{ kind: 'heal', targetId: 'p2' }] }); // night 1: heal p2
    s = advanceTo(s, 'NIGHT');
    s = playNight(s, {}); // night 2: the nurse skips
    s = advanceTo(s, 'NIGHT');
    const options = buildView(s, player('p1')).me; // night 3: mafia step first
    expect(options?.night?.stepId).toBe('mafia');
    s = run(s, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    const nurse = buildView(s, player('p4')).me!.night!;
    expect(nurse.options[0].targets).toContain('p2');
  });
});

describe('voting', () => {
  it('the only accused does not block the ballot when abstaining is off', () => {
    let { state: s } = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen'], {
      settings: { voting: { allowAbstain: false }, day: { defenseEnabled: false } },
    });
    s = playNight(s, {});
    s = advanceTo(s, 'ACCUSATION');
    s = run(s, player('p3'), { type: 'ACCUSE', targetId: 'p2' });
    s = run(s, director, { type: 'ADVANCE' });
    expect(s.phase).toBe('VOTING');
    expect(buildView(s, player('p2')).me!.vote!.canVote).toBe(false);
    for (const id of ['p1', 'p3', 'p4', 'p5']) s = run(s, player(id), { type: 'VOTE', targetId: 'p2' });
    expect(s.phase).toBe('ELIMINATION');
    expect(s.players.p2.alive).toBe(false);
  });

  it('on a shared phone the only accused is skipped instead of freezing the game', () => {
    let { state: s } = setup(['mafia', 'citizen', 'citizen', 'citizen', 'citizen'], {
      mode: 'single_device',
      settings: { voting: { allowAbstain: false }, day: { defenseEnabled: false } },
    });
    s = playNight(s, {});
    s = advanceTo(s, 'ACCUSATION', device);
    s = run(s, device, { type: 'NOMINATE', targetId: 'p2' });
    s = run(s, device, { type: 'ADVANCE' });
    expect(s.phase).toBe('VOTING');
    expect(s.pass!.queue).not.toContain('p2');
    while (s.phase === 'VOTING') {
      s = run(s, device, { type: 'PASS_REVEAL' });
      s = run(s, device, { type: 'VOTE', targetId: 'p2' });
    }
    expect(s.players.p2.alive).toBe(false);
  });
});

describe('shared phone (pass-and-play)', () => {
  const roles = ['mafia', 'detective', 'citizen', 'citizen', 'citizen'] as const;

  it('shows the detective their result before the phone moves on', () => {
    let { state: s } = setup([...roles], { mode: 'single_device' });
    s = run(s, device, { type: 'PASS_REVEAL' });
    s = run(s, device, { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    s = run(s, device, { type: 'PASS_REVEAL' }); // p2, the detective
    s = run(s, device, { type: 'NIGHT_ACTION', actions: [{ kind: 'investigate', targetId: 'p1' }] });
    expect(s.pass).toMatchObject({ index: 1, revealed: true });
    const holder = buildView(s, device).holder!;
    expect(holder.night!.submitted).toBe(true);
    expect(holder.inbox).toEqual([expect.objectContaining({ type: 'investigation', targetId: 'p1', result: 'mafia' })]);
    s = run(s, device, { type: 'PASS_DONE' });
    expect(s.pass).toMatchObject({ index: 2, revealed: false });
  });

  it('with results "in the morning" the detective reads them on their next private turn', () => {
    let { state: s } = setup([...roles], { mode: 'single_device', settings: { night: { investigationTiming: 'morning' } } });
    s = playNight(s, { p1: [kill('p3')], p2: [{ kind: 'investigate', targetId: 'p1' }] });
    expect(s.phase).toBe('MORNING');
    expect(s.inbox.p2).toEqual([expect.objectContaining({ type: 'investigation', result: 'mafia' })]);
  });

  it('a citizen still passes the phone at once', () => {
    let { state: s } = setup([...roles], { mode: 'single_device' });
    s = run(s, device, { type: 'PASS_REVEAL' });
    s = run(s, device, { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    expect(s.pass).toMatchObject({ index: 1, revealed: false });
  });
});

describe('information roles', () => {
  it('a hypnotized deceiver cannot frame for an immediate investigation', () => {
    const { state } = setup(['hypnotist', 'deceiver', 'mafia', 'detective', 'citizen', 'citizen', 'citizen', 'citizen'], {
      settings: { factionOverrides: { hypnotist: 'town' } },
    });
    const s = playNight(state, {
      p1: [{ kind: 'hypnotize', targetId: 'p2' }],
      p2: [{ kind: 'frame', targetId: 'p5' }],
      p4: [{ kind: 'investigate', targetId: 'p5' }],
    });
    expect(s.inbox.p4).toEqual([expect.objectContaining({ targetId: 'p5', result: 'not_mafia' })]);
  });

  it("the witch's hint ignores a hypnotized mafia member's vote", () => {
    let { state: s } = setup(['hypnotist', 'mafia', 'mafia', 'witch', 'citizen', 'citizen', 'citizen', 'citizen'], {
      settings: { factionOverrides: { hypnotist: 'town' }, roleRules: { mafia: { tieBreak: 'random' } } },
    });
    s = run(s, player('p1'), { type: 'NIGHT_ACTION', actions: [{ kind: 'hypnotize', targetId: 'p2' }] });
    s = run(s, player('p2'), { type: 'NIGHT_ACTION', actions: [kill('p5')] });
    s = run(s, player('p3'), { type: 'NIGHT_ACTION', actions: [kill('p6')] });
    expect(buildView(s, player('p4')).me!.night!.victimHint).toBe('p6');
  });
});

describe('moderator', () => {
  const roles = ['mafia', 'mafia', 'citizen', 'citizen', 'citizen', 'citizen', 'doctor'] as const;
  const started = () => revealAll(run(setup([...roles], { mode: 'moderator' }).state, moderator, { type: 'MOD_CONFIRM_ROLES' }));

  it('a revival that gives the mafia parity ends the game', () => {
    let s = started();
    for (const id of ['p2', 'p3', 'p4']) s = run(s, moderator, { type: 'MOD_KILL', playerId: id });
    expect(s.status).toBe('active'); // 1 mafia vs 3
    s = run(s, moderator, { type: 'MOD_KILL', playerId: 'p5' }); // 1 vs 2
    expect(s.status).toBe('active');
    s = run(s, moderator, { type: 'MOD_REVIVE', playerId: 'p2' }); // 2 vs 2
    expect(s.phase).toBe('GAME_OVER');
    expect(s.win?.endedBy).toBe('mafia');
  });

  it('a night step does not wait for an actor the moderator killed', () => {
    let s = started();
    s = run(s, player('p1'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    s = run(s, player('p2'), { type: 'NIGHT_ACTION', actions: [kill('p3')] });
    expect(s.night!.steps[s.night!.stepIndex].id).toBe('doctor');
    s = run(s, moderator, { type: 'MOD_KILL', playerId: 'p7' });
    expect(s.phase).toBe('MORNING');
  });
});
