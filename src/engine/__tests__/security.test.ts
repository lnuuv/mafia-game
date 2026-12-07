import { describe, expect, it } from 'vitest';
import { buildView } from '../views';
import { device, director, moderator, player, run, setup } from './helpers';

/** Every role id that must never leak, except the viewer's own. */
function leakedRoles(view: unknown, ownRole: string | null, allowed: string[] = []): string[] {
  const json = JSON.stringify(view);
  const hidden = ['mafia_boss', 'detective', 'doctor', 'sniper', 'witch', 'guard', 'jester', 'spy', 'deceiver', 'avenger', 'mayor', 'survivor', 'hypnotist'];
  return hidden.filter((r) => r !== ownRole && !allowed.includes(r) && json.includes(`"${r}"`));
}

const roles = ['mafia', 'mafia_boss', 'detective', 'doctor', 'witch', 'citizen', 'citizen', 'jester'] as const;
const hiddenSetup = { announcements: { revealRoleSetup: false } };

describe('information security', () => {
  it('a player only receives their own role', () => {
    const { state } = setup([...roles], { settings: hiddenSetup });
    const view = buildView(state, player('p3'));
    expect(view.me?.role).toBe('detective');
    expect(view.admin).toBeNull();
    expect(leakedRoles(view, 'detective')).toEqual([]);
    expect(JSON.stringify(view.public)).not.toContain('"faction"');
  });

  it('mafia members learn their teammates, citizens do not', () => {
    const { state } = setup([...roles]);
    expect(buildView(state, player('p1')).me?.teammates).toEqual([{ id: 'p2', role: 'mafia_boss' }]);
    expect(buildView(state, player('p6')).me?.teammates).toBeNull();
  });

  it('the Mode 3 player-host gets flow controls but no hidden information', () => {
    const { state } = setup([...roles], { mode: 'player_host', settings: hiddenSetup });
    const host = player('p6', true);
    const view = buildView(state, host);
    expect(view.permissions).toContain('flow.advance');
    expect(view.permissions.some((p) => p.startsWith('admin.'))).toBe(false);
    expect(view.admin).toBeNull();
    expect(leakedRoles(view, 'citizen')).toEqual([]);
    expect(() => run(state, host, { type: 'MOD_KILL', playerId: 'p1' })).toThrow(/NOT_ALLOWED/);
    expect(() => run(state, host, { type: 'MOD_ASSIGN_ROLE', playerId: 'p1', roleId: 'citizen' })).toThrow();
    // ...and can advance the flow
    expect(run(state, host, { type: 'ADVANCE' }).night?.stepIndex).toBe(1);
  });

  it('the automated director never sees roles', () => {
    const { state } = setup([...roles], { settings: hiddenSetup });
    const view = buildView(state, director);
    expect(view.me).toBeNull();
    expect(view.admin).toBeNull();
    expect(leakedRoles(view, null)).toEqual([]);
  });

  it('only the Mode 4 moderator sees the full assignment', () => {
    const { state } = setup([...roles], { mode: 'moderator' });
    const view = buildView(state, moderator);
    expect(view.admin?.players.map((p) => p.role)).toEqual([...roles]);
    // a moderator actor in another mode gets nothing
    const other = setup([...roles]).state;
    expect(buildView(other, moderator).admin).toBeNull();
    expect(() => run(other, moderator, { type: 'ADVANCE' })).toThrow(/NOT_ALLOWED/);
  });

  it('ordinary players cannot control the flow or act for others', () => {
    const { state } = setup([...roles]);
    expect(() => run(state, player('p6'), { type: 'ADVANCE' })).toThrow(/NOT_ALLOWED/);
    expect(() => run(state, player('p6'), { type: 'PAUSE' })).toThrow(/NOT_ALLOWED/);
    expect(() => run(state, player('p6'), { type: 'END_GAME' })).toThrow(/NOT_ALLOWED/);
    expect(() => run(state, player('ghost'), { type: 'READY' })).toThrow();
  });

  it('single-device: private data only for the revealed holder', () => {
    const { state } = setup([...roles], { mode: 'single_device', skipReveal: true, settings: hiddenSetup });
    let view = buildView(state, device);
    expect(view.holder).toBeNull();
    expect(leakedRoles(view, null)).toEqual([]);
    const s = run(state, device, { type: 'PASS_REVEAL' });
    view = buildView(s, device);
    expect(view.holder?.playerId).toBe('p1');
    expect(view.holder?.role).toBe('mafia');
    expect(leakedRoles(view, 'mafia', ['mafia_boss'])).toEqual([]); // the mafia sees their teammate
  });

  it('secret votes are not visible to players until the result', () => {
    const { state } = setup([...roles], { settings: { day: { accusationEnabled: false }, ...hiddenSetup } });
    let s = state;
    while (s.phase !== 'VOTING') s = run(s, director, { type: 'ADVANCE' });
    s = run(s, player('p1'), { type: 'VOTE', targetId: 'p3' });
    const view = buildView(s, player('p2'));
    expect(view.public.day?.liveVotes).toBeNull();
    expect(JSON.stringify(view.public)).not.toContain('"p1":"p3"');
    expect(view.public.players.find((p) => p.id === 'p1')?.voted).toBe(true);
  });

  it('end-game reveal can be disabled', () => {
    const { state } = setup(['mafia', 'citizen', 'citizen', 'citizen'], { settings: { announcements: { endGameReveal: 'none' } } });
    const s = run(state, director, { type: 'END_GAME' });
    const view = buildView(s, player('p2'));
    expect(view.public.finalReveal).toBeNull();
    expect(view.public.win?.winners).toEqual([]);
  });
});
