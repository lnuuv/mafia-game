import { describe, expect, it } from 'vitest';
import { applyCommand, type GameCommand } from '../commands';
import { EngineError } from '../errors';
import { createGame } from '../game';
import { getStatus } from '../helpers';
import type { Actor } from '../permissions';
import { applyPreset } from '../presets';
import { getRole } from '../roles/registry';
import { seededRng } from '../rng';
import { defaultSettings, type GameSettings, type TieBehavior } from '../settings';
import type { GameEvent, GameMode, GameState, NightActionInput, PlayerId, Phase } from '../types';
import { buildView, type PrivateView } from '../views';
import { evaluateWin } from '../win';

/**
 * Plays many complete games with random (but legal) choices, random settings
 * and all four modes, and checks the rules hold after every single command:
 * no crash, no stuck phase, no illegal state, a correct winner at the end.
 */

const MODES: GameMode[] = ['single_device', 'auto_director', 'player_host', 'moderator'];
const TIES: TieBehavior[] = ['no_elimination', 'revote', 'defense_again', 'moderator', 'random'];
const T0 = 1_700_000_000_000;

interface SimResult {
  state: GameState;
  problems: string[];
  commands: number;
}

function randomSettings(n: number, pick: <T>(xs: readonly T[]) => T, chance: (p: number) => boolean): GameSettings {
  const preset = pick(['classic', 'beginner', 'advanced', 'chaos'] as const);
  const s = applyPreset(defaultSettings(), preset, n);
  s.voting.tieBehavior = pick(TIES);
  s.voting.rule = chance(0.25) ? 'majority' : 'plurality';
  s.voting.allowAbstain = chance(0.7);
  s.voting.deadCanVote = chance(0.15);
  s.voting.mode = chance(0.5) ? 'public' : 'secret';
  s.voting.maxRevotes = pick([0, 1, 2]);
  s.day.accusationEnabled = chance(0.85);
  s.day.defenseEnabled = chance(0.8);
  s.day.accusationThreshold = pick([1, 1, 2]);
  s.day.noAccusation = chance(0.5) ? 'vote_all' : 'skip_to_night';
  s.night.flow = chance(0.3) ? 'simultaneous' : 'sequential';
  s.night.investigationTiming = chance(0.5) ? 'immediate' : 'morning';
  s.announcements.revealOnDeath = pick(['none', 'faction', 'role'] as const);
  s.announcements.announceCause = chance(0.5);
  s.announcements.notifySaved = chance(0.5);
  s.announcements.revealRoleSetup = chance(0.7);
  s.lovers.enabled = chance(0.35);
  s.lovers.dieTogether = chance(0.8);
  s.lovers.allowCrossFaction = chance(0.6);
  s.lovers.sharedVictory = chance(0.4);
  s.lovers.winIfLastTwo = chance(0.4);
  const r = s.roleRules;
  r.mafia.killParticipants = chance(0.5) ? 'core_only' : 'all_mafia_faction';
  r.mafia.knowTeammates = chance(0.85);
  r.mafia.tieBreak = pick(['boss', 'random', 'no_kill'] as const);
  r.detective.resultMode = chance(0.3) ? 'role' : 'faction';
  r.detective.bossAppearsInnocent = chance(0.6);
  r.doctor.canSelfHeal = chance(0.7);
  r.doctor.canRepeatTarget = chance(0.3);
  r.guard.canSelfProtect = chance(0.3);
  r.guard.blocksPoison = chance(0.6);
  r.witch.bothSameNight = chance(0.4);
  r.witch.healUses = pick([1, 1, 2]);
  r.witch.poisonUses = pick([1, 1, 2]);
  r.sniper.shots = pick([1, 2]);
  r.sniper.bypassesProtection = chance(0.4);
  r.avenger.guiltPenalty = pick(['none', 'lose_ability', 'die'] as const);
  r.spy.mode = pick(['tracker', 'mafia_target', 'role_peek'] as const);
  r.deceiver.frameDuration = chance(0.3) ? 'permanent' : 'night';
  r.hypnotist.blocksVoteNextDay = chance(0.5);
  r.hypnotist.canRepeatTarget = chance(0.5);
  r.jester.endsGame = chance(0.5);
  r.survivor.mustBeAliveAtEnd = chance(0.8);
  s.win.mafiaWinsAtParity = chance(0.85);
  if (chance(0.2)) s.factionOverrides = { hypnotist: 'town', spy: 'mafia' };
  s.distribution = chance(0.2) ? 'mixed' : 'random';
  return s;
}

export function simulate(seed: number): SimResult {
  const r = seededRng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r.next() * xs.length)];
  const chance = (p: number) => r.next() < p;
  const mode = pick(MODES);
  const n = 5 + Math.floor(r.next() * 10);
  const settings = randomSettings(n, pick, chance);
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));
  let now = T0;
  let state = createGame({ gameId: `sim${seed}`, mode, settings, players, hostPlayerId: mode === 'player_host' ? 'p1' : null, now, rng: r }).state;
  const problems: string[] = [];
  let commands = 0;
  const controller: Actor =
    mode === 'single_device' ? { kind: 'device' } : mode === 'auto_director' ? { kind: 'director' } : mode === 'player_host' ? { kind: 'player', playerId: 'p1', isHost: true } : { kind: 'moderator' };
  const actorFor = (id: PlayerId): Actor => ({ kind: 'player', playerId: id, isHost: state.hostPlayerId === id });
  const tag = () => `seed ${seed} ${mode} r${state.round} ${state.phase}`;

  /** Sends a command; `mayFail` lists error codes the driver may legitimately hit. */
  const send = (actor: Actor, cmd: GameCommand, at?: number, mayFail: string[] = []): boolean => {
    now = Math.max(now + 1000, at ?? 0);
    commands++;
    try {
      const res = applyCommand(state, actor, cmd, { now, rng: r });
      checkEvents(res.events, res.state);
      state = res.state;
      checkState();
      return true;
    } catch (err) {
      if (err instanceof EngineError && mayFail.includes(err.code)) return false;
      problems.push(`${tag()} ${JSON.stringify(cmd)} by ${actor.kind}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  };

  const checkEvents = (events: GameEvent[], next: GameState) => {
    for (const e of events) {
      if (e.type === 'PLAYER_ELIMINATED') {
        const id = e.payload.playerId as PlayerId;
        const cause = e.payload.cause as string;
        const p = next.players[id];
        if (cause === 'heartbreak') {
          const partner = getStatus(p, 'lover')?.linkedTo;
          if (!partner || next.players[partner].alive) problems.push(`${tag()} heartbreak without a dead lover: ${id}`);
        }
        if (cause === 'guilt' && p.role !== 'avenger') problems.push(`${tag()} guilt death of a non-avenger ${id}`);
        if (cause === 'poison' && !Object.values(next.players).some((x) => x.role === 'witch')) problems.push(`${tag()} poison without a witch`);
        if (cause === 'sniper' && !Object.values(next.players).some((x) => x.role === 'sniper')) problems.push(`${tag()} sniper death without a sniper`);
      }
      if (e.type === 'NIGHT_RESOLVED') {
        const deaths = e.payload.deaths as Record<PlayerId, string>;
        for (const [id, cause] of Object.entries(deaths)) {
          if (cause === 'mafia' && e.payload.mafiaTarget !== id) problems.push(`${tag()} mafia death that is not the mafia target`);
        }
        for (const id of e.payload.saved as PlayerId[]) if (!next.players[id].alive) problems.push(`${tag()} saved player ${id} is dead`);
      }
    }
  };

  const checkState = () => {
    const s = state;
    if ((s.status === 'finished') !== (s.phase === 'GAME_OVER')) problems.push(`${tag()} status/phase mismatch`);
    for (const p of Object.values(s.players)) {
      if (p.alive && (p.deathCause || p.deathRound !== undefined)) problems.push(`${tag()} alive player ${p.id} has a death record`);
      if (!p.alive && !p.deathCause) problems.push(`${tag()} dead player ${p.id} without cause`);
      for (const [k, v] of Object.entries(p.runtime.usesLeft)) if ((v ?? 0) < 0) problems.push(`${tag()} negative uses ${k} for ${p.id}`);
    }
    // A met win condition must end the game at the next announcement at the latest.
    const waiting: Phase[] = ['MORNING', 'ELIMINATION', 'LOBBY', 'ROLE_DISTRIBUTION', 'GAME_OVER'];
    if (s.status === 'active' && !waiting.includes(s.phase) && evaluateWin(s)) {
      problems.push(`${tag()} the game goes on although ${evaluateWin(s)!.endedBy} has won`);
    }
    // Views must build for everybody and never leak hidden roles.
    const viewers: Actor[] = [controller, ...s.seatOrder.map(actorFor)];
    for (const a of viewers) {
      let v;
      try {
        v = buildView(s, a);
      } catch (err) {
        problems.push(`${tag()} view crash for ${a.kind}: ${String(err)}`);
        continue;
      }
      if (s.status === 'active') {
        for (const pp of v.public.players) if (pp.alive && (pp.revealedRole || pp.revealedFaction)) problems.push(`${tag()} live role leak ${pp.id}`);
      }
      if (v.me && v.me.faction !== 'mafia' && v.me.teammates) problems.push(`${tag()} teammates shown to non-mafia ${v.me.playerId}`);
    }
  };

  /** Random legal choices for a night form. */
  const chooseNight = (me: PrivateView): NightActionInput[] => {
    const night = me.night;
    if (!night) return [];
    let used = 0;
    const both = state.settings.roleRules.witch.bothSameNight;
    return night.options.map((o) => {
      if (o.disabledReason || o.targets.length === 0 || !chance(0.8)) return { kind: o.kind, targetId: null };
      if (me.role === 'witch' && !both && used > 0) return { kind: o.kind, targetId: null };
      used++;
      return { kind: o.kind, targetId: pick(o.targets) };
    });
  };

  const timeoutOrAdvance = () => {
    if (state.paused) {
      send(controller, { type: 'RESUME' });
      return;
    }
    if (state.timer.endsAt !== null && chance(0.5)) {
      send({ kind: 'system' }, { type: 'TICK' }, state.timer.endsAt + 1);
    } else {
      send(controller, { type: 'ADVANCE' });
    }
  };

  let lastKey = '';
  let sameKey = 0;
  while (state.status === 'active') {
    const key = `${state.phase}:${state.round}:${state.night?.stepIndex}:${state.pass?.index}:${state.day?.ballot}:${state.day?.defenseIndex}`;
    sameKey = key === lastKey ? sameKey + 1 : 0;
    lastKey = key;
    if (sameKey > 60 || commands > 6000 || state.round > 60) {
      problems.push(`${tag()} game is stuck (${key})`);
      break;
    }
    if (chance(0.01) && !state.paused && state.phase !== 'ROLE_DISTRIBUTION') send(controller, { type: 'PAUSE' });
    if (state.paused) {
      send(controller, { type: 'RESUME' });
      continue;
    }
    // Moderator interventions.
    if (mode === 'moderator' && state.phase !== 'ROLE_DISTRIBUTION' && chance(0.02)) {
      const alive = state.seatOrder.filter((id) => state.players[id].alive);
      const dead = state.seatOrder.filter((id) => !state.players[id].alive);
      if (chance(0.6) && alive.length) send(controller, { type: 'MOD_KILL', playerId: pick(alive) });
      else if (dead.length) send(controller, { type: 'MOD_REVIVE', playerId: pick(dead) });
      continue;
    }

    const pass = state.pass;
    switch (state.phase) {
      case 'ROLE_DISTRIBUTION': {
        if (state.settings.lovers.enabled && chance(0.3)) {
          const [a, b] = [pick(state.seatOrder), pick(state.seatOrder)];
          if (a !== b) send(controller, { type: 'MOD_SET_LOVERS', a, b }, undefined, ['INVALID_CONFIG']);
        }
        if (!send(controller, { type: 'MOD_CONFIRM_ROLES' }, undefined, ['INVALID_CONFIG'])) send(controller, { type: 'MOD_RANDOMIZE' });
        break;
      }
      case 'ROLE_REVEAL': {
        if (mode === 'single_device') {
          if (pass && !pass.revealed) send(controller, { type: 'PASS_REVEAL' });
          else send(controller, { type: 'READY' });
        } else if (chance(0.05)) {
          timeoutOrAdvance();
        } else {
          const id = state.seatOrder.find((x) => !state.roleRevealReady.includes(x));
          if (id) send(actorFor(id), { type: 'READY' });
        }
        break;
      }
      case 'NIGHT': {
        if (mode === 'single_device') {
          if (!pass) {
            problems.push(`${tag()} night without a pass`);
            return { state, problems, commands };
          }
          if (chance(0.03)) {
            send(controller, { type: 'ADVANCE' });
            break;
          }
          if (!pass.revealed) {
            send(controller, { type: 'PASS_REVEAL' });
            break;
          }
          const holder = buildView(state, controller).holder;
          if (!holder) {
            problems.push(`${tag()} revealed pass without a holder view`);
            return { state, problems, commands };
          }
          if (holder.night?.submitted) send(controller, { type: 'PASS_DONE' });
          else send(controller, { type: 'NIGHT_ACTION', actions: chooseNight(holder) });
          break;
        }
        const night = state.night!;
        const step = night.steps[night.stepIndex];
        if (step.fake) {
          send({ kind: 'system' }, { type: 'TICK' }, (night.fakeEndsAt ?? state.timer.endsAt ?? now) + 1);
          break;
        }
        if (chance(0.06)) {
          timeoutOrAdvance();
          break;
        }
        const pending = step.actorIds.filter((id) => !(night.done[step.id] ?? []).includes(id) && state.players[id].alive);
        if (pending.length === 0) {
          // Everybody acted (or died): only the timer / controller can move on.
          timeoutOrAdvance();
          break;
        }
        const id = pick(pending);
        const me = buildView(state, actorFor(id)).me!;
        if (!me.night) {
          problems.push(`${tag()} actor ${id} (${me.role}) has no night form in step ${step.id}`);
          timeoutOrAdvance();
          break;
        }
        send(actorFor(id), { type: 'NIGHT_ACTION', actions: chooseNight(me) });
        break;
      }
      case 'ACCUSATION': {
        const alive = state.seatOrder.filter((id) => state.players[id].alive);
        const count = Math.floor(r.next() * 4);
        for (let i = 0; i < count && state.phase === 'ACCUSATION'; i++) {
          const target = pick(alive);
          if (mode === 'single_device' || (mode === 'moderator' && chance(0.3))) {
            send(controller, { type: 'NOMINATE', targetId: target });
          } else {
            const accuser = pick(alive);
            if (accuser !== target) send(actorFor(accuser), { type: 'ACCUSE', targetId: target });
          }
        }
        if (state.phase === 'ACCUSATION') timeoutOrAdvance();
        break;
      }
      case 'VOTING': {
        const cast = (voter: PlayerId, me: PrivateView, actor: Actor) => {
          const options: (PlayerId | 'abstain')[] = state.day!.candidates.filter((c) => c !== voter && state.players[c].alive);
          if (state.settings.voting.allowAbstain) options.push('abstain');
          if (!me.vote?.canVote || options.length === 0) return false;
          return send(actor, { type: 'VOTE', targetId: chance(0.85) ? pick(options) : options[options.length - 1] });
        };
        if (mode === 'single_device') {
          if (!pass) {
            send(controller, { type: 'ADVANCE' });
            break;
          }
          if (!pass.revealed) {
            send(controller, { type: 'PASS_REVEAL' });
            break;
          }
          const holder = buildView(state, controller).holder!;
          const voter = pass.queue[pass.index];
          if (!cast(voter, holder, controller)) send(controller, { type: 'ADVANCE' });
          break;
        }
        const voters = state.seatOrder.filter((id) => state.day!.votes[id] === undefined);
        let castOne = false;
        for (const id of voters) {
          if (chance(0.1)) continue;
          const me = buildView(state, actorFor(id)).me!;
          if (me.vote?.canVote && cast(id, me, actorFor(id))) {
            castOne = true;
            break;
          }
        }
        if (!castOne && state.phase === 'VOTING') timeoutOrAdvance();
        break;
      }
      case 'ELIMINATION': {
        if (state.day?.awaitingModeratorTie) {
          const tie = state.day.lastResult?.tie ?? [];
          send(controller, { type: 'MOD_RESOLVE_TIE', playerId: chance(0.2) ? null : pick(tie) });
          break;
        }
        timeoutOrAdvance();
        break;
      }
      default:
        timeoutOrAdvance();
    }
  }

  if (state.status === 'finished') checkFinal();
  return { state, problems, commands };

  function checkFinal() {
    const s = state;
    const win = s.win!;
    const alive = Object.values(s.players).filter((p) => p.alive);
    const mafia = alive.filter((p) => p.faction === 'mafia').length;
    const others = alive.length - mafia;
    switch (win.endedBy) {
      case 'town':
        if (mafia !== 0) problems.push(`seed ${seed} town won with ${mafia} mafia alive`);
        break;
      case 'mafia':
        if (mafia === 0 || (s.settings.win.mafiaWinsAtParity ? mafia < others : others !== 0)) problems.push(`seed ${seed} mafia won without the condition (${mafia} vs ${others})`);
        break;
      case 'draw':
        if (alive.length) problems.push(`seed ${seed} draw with players alive`);
        break;
      case 'lovers':
        if (alive.length !== 2) problems.push(`seed ${seed} lovers win with ${alive.length} alive`);
        break;
      case 'jester':
        if (!s.independentWinners.some((id) => s.players[id].role === 'jester')) problems.push(`seed ${seed} jester win without a jester`);
        break;
      default:
        break;
    }
    for (const [id, reason] of Object.entries(win.reasons)) {
      const p = s.players[id];
      if (reason === 'faction' && p.faction !== win.winningFaction) problems.push(`seed ${seed} ${id} wins with the wrong faction`);
      if (reason === 'survivor' && (p.role !== 'survivor' || (s.settings.roleRules.survivor.mustBeAliveAtEnd && !p.alive))) problems.push(`seed ${seed} bad survivor win ${id}`);
      if (reason === 'jester' && p.role !== 'jester') problems.push(`seed ${seed} bad jester win ${id}`);
    }
    if (win.endedBy === 'town' || win.endedBy === 'mafia') {
      for (const p of Object.values(s.players)) {
        if (p.faction === win.winningFaction && p.role && getRole(p.role).winCondition === 'faction' && !win.winners.includes(p.id)) {
          problems.push(`seed ${seed} ${p.id} (${p.role}) missing from the ${win.endedBy} winners`);
        }
      }
    }
  }
}

describe('full-game simulation', () => {
  const games = Number(process.env.SIM_GAMES ?? 40);
  it(`plays ${games} random games without breaking a rule`, () => {
    const problems: string[] = [];
    const endings: Record<string, number> = {};
    for (let seed = 1; seed <= games; seed++) {
      const res = simulate(seed);
      problems.push(...res.problems);
      const key = res.state.win?.endedBy ?? 'unfinished';
      endings[key] = (endings[key] ?? 0) + 1;
    }
    if (process.env.SIM_GAMES) console.log('endings', endings);
    expect(problems.slice(0, 40)).toEqual([]);
    expect(endings.unfinished ?? 0).toBe(0);
  }, 600_000);
});
