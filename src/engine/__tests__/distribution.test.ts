import { describe, expect, it } from 'vitest';
import { analyzeBalance } from '../balance';
import { buildRolePool, validateAssignments } from '../distribution';
import { createGame } from '../game';
import { applyPreset, PRESET_IDS } from '../presets';
import { seededRng } from '../rng';
import { defaultSettings, emptyRoleCounts } from '../settings';
import { moderator, run, setup } from './helpers';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));

describe('role pool', () => {
  it('fills with citizens and matches the player count', () => {
    const s = defaultSettings();
    expect(buildRolePool(s, 8)).toHaveLength(8);
    expect(buildRolePool(s, 8).filter((r) => r === 'citizen')).toHaveLength(5);
  });

  it('rejects duplicate unique roles and too many roles', () => {
    const s = defaultSettings();
    s.roles.detective = 2;
    expect(() => buildRolePool(s, 8)).toThrow(/duplicate_unique/);
    const t = defaultSettings();
    t.roles.mafia = 6;
    expect(() => buildRolePool(t, 5)).toThrow(/too_many_roles/);
  });
});

describe('random distribution', () => {
  it('assigns every configured role exactly once and only reveals in private views', () => {
    const settings = defaultSettings();
    const { state } = createGame({ gameId: 'g', mode: 'auto_director', settings, players: players(8), now: 0, rng: seededRng(3) });
    const roles = Object.values(state.players).map((p) => p.role).sort();
    expect(roles).toEqual(buildRolePool(settings, 8).sort());
    expect(state.phase).toBe('ROLE_REVEAL');
  });

  it('is random across seeds', () => {
    const settings = defaultSettings();
    const a = createGame({ gameId: 'g', mode: 'auto_director', settings, players: players(8), now: 0, rng: seededRng(1) }).state;
    const b = createGame({ gameId: 'g', mode: 'auto_director', settings, players: players(8), now: 0, rng: seededRng(99) }).state;
    expect(a.seatOrder.map((id) => a.players[id].role)).not.toEqual(b.seatOrder.map((id) => b.players[id].role));
  });

  it('links two lovers when enabled', () => {
    const settings = defaultSettings();
    settings.lovers.enabled = true;
    const { state } = createGame({ gameId: 'g', mode: 'auto_director', settings, players: players(8), now: 0, rng: seededRng(5) });
    const lovers = Object.values(state.players).filter((p) => p.statuses.some((s) => s.id === 'lover'));
    expect(lovers).toHaveLength(2);
    expect(lovers[0].statuses[0].linkedTo).toBe(lovers[1].id);
  });
});

describe('manual and mixed distribution (Mode 4)', () => {
  it('manual starts unassigned; the moderator assigns and confirms', () => {
    const settings = defaultSettings();
    settings.distribution = 'manual';
    let { state } = createGame({ gameId: 'g', mode: 'moderator', settings, players: players(5), now: 0, rng: seededRng(1) });
    expect(state.phase).toBe('ROLE_DISTRIBUTION');
    expect(Object.values(state.players).every((p) => p.role === null)).toBe(true);
    expect(() => run(state, moderator, { type: 'MOD_CONFIRM_ROLES' })).toThrow(/INVALID_CONFIG/);
    const plan = ['mafia', 'detective', 'citizen', 'citizen', 'doctor'] as const;
    plan.forEach((r, i) => (state = run(state, moderator, { type: 'MOD_ASSIGN_ROLE', playerId: `p${i + 1}`, roleId: r })));
    expect(validateAssignments(state).filter((i) => i.severity === 'error')).toEqual([]);
    state = run(state, moderator, { type: 'MOD_ASSIGN_ROLE', playerId: 'p3', roleId: 'detective' });
    expect(validateAssignments(state).map((i) => i.code)).toContain('duplicate_unique');
    state = run(state, moderator, { type: 'MOD_ASSIGN_ROLE', playerId: 'p3', roleId: 'citizen' });
    state = run(state, moderator, { type: 'MOD_CONFIRM_ROLES' });
    expect(state.phase).toBe('ROLE_REVEAL');
    // roles are locked after confirmation
    expect(() => run(state, moderator, { type: 'MOD_ASSIGN_ROLE', playerId: 'p3', roleId: 'mafia' })).toThrow(/INVALID_PHASE/);
  });

  it('random distribution cannot be edited, mixed can', () => {
    const r = setup(['mafia', 'citizen', 'citizen', 'citizen', 'detective'], { mode: 'moderator' }).state;
    expect(() => run(r, moderator, { type: 'MOD_ASSIGN_ROLE', playerId: 'p2', roleId: 'doctor' })).toThrow(/NOT_ALLOWED/);
    const m = setup(['mafia', 'citizen', 'citizen', 'citizen', 'detective'], { mode: 'moderator', settings: { distribution: 'mixed' } }).state;
    const s = run(m, moderator, { type: 'MOD_ASSIGN_ROLE', playerId: 'p2', roleId: 'doctor' });
    expect(s.players.p2.role).toBe('doctor');
  });

  it('the moderator can change a faction only where the role allows it', () => {
    const m = setup(['hypnotist', 'mafia', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen'], { mode: 'moderator', settings: { distribution: 'mixed' } }).state;
    const s = run(m, moderator, { type: 'MOD_SET_FACTION', playerId: 'p1', faction: 'town' });
    expect(s.players.p1.faction).toBe('town');
    expect(() => run(m, moderator, { type: 'MOD_SET_FACTION', playerId: 'p2', faction: 'town' })).toThrow(/faction_not_allowed/);
  });
});

describe('balance analysis', () => {
  it('flags invalid setups with explanations', () => {
    const s = defaultSettings();
    s.roles = emptyRoleCounts();
    s.roles.detective = 1;
    expect(analyzeBalance(s, 6).issues.map((i) => i.code)).toContain('no_mafia');
    s.roles.mafia = 3;
    expect(analyzeBalance(s, 6).issues.map((i) => i.code)).toContain('mafia_majority');
    expect(analyzeBalance(s, 3).issues.map((i) => i.code)).toContain('too_few_players');
  });

  it('every preset recommendation is valid from 4 to 24 players', () => {
    for (const preset of PRESET_IDS.filter((p) => p !== 'custom')) {
      for (let n = 4; n <= 24; n++) {
        const settings = applyPreset(defaultSettings(), preset, n);
        const report = analyzeBalance(settings, n);
        expect(report.issues.filter((i) => i.severity === 'error'), `${preset}/${n}`).toEqual([]);
        expect(buildRolePool(settings, n)).toHaveLength(n);
      }
    }
  });

  it('never mutates the user configuration', () => {
    const s = defaultSettings();
    const before = JSON.stringify(s);
    analyzeBalance(s, 12);
    expect(JSON.stringify(s)).toBe(before);
  });
});
