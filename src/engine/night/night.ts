import { EngineError } from '../errors';
import { aliveIds, hasStatus } from '../helpers';
import { killPlayers, publicRevealFor } from '../life';
import type { Ctx } from '../phases';
import { cue, emit, phaseTimerSeconds, setTimer, transition } from '../phases';
import { getRole } from '../roles/registry';
import type { DeathCause, GameState, NightActionInput, NightStep, PlayerId, SubmittedNightAction } from '../types';
import { evaluateWin } from '../win';
import type { ResolutionContext } from './effects';
import { ACTION_EFFECTS, applyAttacks, investigationResult } from './effects';
import { buildNightSteps, optionsForStep } from './steps';

export function currentStep(state: GameState): NightStep | null {
  const n = state.night;
  if (!n) return null;
  return n.steps[n.stepIndex] ?? null;
}

function wakeStep(state: GameState, ctx: Ctx): void {
  const step = currentStep(state);
  if (!step || !state.night) return;
  // Real and fake steps show the same public timer. A fake step (every holder
  // of the role is dead) secretly ends after a short, randomised delay — like
  // a player who acted quickly — so nobody can infer a death from the timing.
  setTimer(state, phaseTimerSeconds(state, 'NIGHT'), ctx);
  state.night.fakeEndsAt = null;
  if (step.fake && state.mode !== 'single_device') {
    const seconds = state.settings.night.fakeStepSeconds + Math.floor(ctx.rng.next() * 7);
    const end = ctx.now + seconds * 1000;
    state.night.fakeEndsAt = state.timer.endsAt !== null ? Math.min(end, state.timer.endsAt) : end;
  }
  if (state.mode !== 'single_device') cue(ctx, { key: 'step_wake', step: step.id });
  emit(ctx, { type: 'NIGHT_STEP_STARTED', visibility: 'public', payload: { round: state.round, step: step.id, index: state.night.stepIndex } });
}

export function startNight(state: GameState, ctx: Ctx): void {
  transition(state, 'NIGHT', ctx);
  state.round += 1;
  state.day = null;
  state.night = { steps: [], stepIndex: 0, done: {}, actions: [], mafiaVotes: {}, fakeEndsAt: null };
  state.night.steps = buildNightSteps(state);
  if (state.mode === 'single_device') {
    state.pass = { purpose: 'night', queue: aliveIds(state), index: 0, revealed: false };
  }
  cue(ctx, { key: 'night_start' });
  emit(ctx, { type: 'NIGHT_STARTED', visibility: 'public', payload: { round: state.round } });
  wakeStep(state, ctx);
  if (state.pass) cue(ctx, { key: 'pass_phone', playerId: state.pass.queue[0] });
}

export function isStepComplete(state: GameState, now: number): boolean {
  const step = currentStep(state);
  if (!step || !state.night) return true;
  if (step.fake) return state.night.fakeEndsAt !== null && now >= state.night.fakeEndsAt;
  const done = state.night.done[step.id] ?? [];
  // Nobody waits for an actor who died during the night (moderator kill).
  return step.actorIds.every((id) => done.includes(id) || !state.players[id]?.alive);
}

/**
 * Investigation results are delivered when the detective acts: in the
 * sequential flow (framer and hypnotist have acted by then) and on a shared
 * phone (results use the actions taken before the detective's turn).
 */
export function immediateResults(state: GameState): boolean {
  if (state.settings.night.investigationTiming !== 'immediate') return false;
  return state.mode === 'single_device' || state.settings.night.flow === 'sequential';
}

/**
 * Validates and records a player's night actions for the current step.
 * `inputs` may be empty (the player skips). Actions are final once submitted.
 */
export function submitNightAction(state: GameState, actorId: PlayerId, inputs: NightActionInput[], ctx: Ctx): void {
  const night = state.night;
  const step = currentStep(state);
  if (state.phase !== 'NIGHT' || !night || !step) throw new EngineError('INVALID_PHASE');
  const actor = state.players[actorId];
  if (!actor) throw new EngineError('NOT_FOUND');
  if (!actor.alive) throw new EngineError('NOT_ALIVE');
  if (!step.actorIds.includes(actorId)) throw new EngineError('NOT_YOUR_TURN');
  const done = night.done[step.id] ?? [];
  if (done.includes(actorId)) throw new EngineError('ALREADY_SUBMITTED');

  const options = optionsForStep(state, actor, step.id);
  const seen = new Set<string>();
  for (const input of inputs) {
    if (seen.has(input.kind)) throw new EngineError('INVALID_ACTION', 'duplicate kind');
    seen.add(input.kind);
    const opt = options.find((o) => o.kind === input.kind);
    if (!opt) throw new EngineError('INVALID_ACTION', input.kind);
    if (input.targetId === null) continue;
    if (opt.disabledReason === 'no_uses') throw new EngineError('NO_USES_LEFT');
    if (opt.disabledReason) throw new EngineError('NOT_ALLOWED');
    if (!opt.targets.includes(input.targetId)) throw new EngineError('INVALID_TARGET');
  }
  if (actor.role) getRole(actor.role).handler.validateNight?.(state, actor, inputs);

  const recorded: SubmittedNightAction[] = [];
  for (const input of inputs) {
    if (input.kind === 'mafia_kill') night.mafiaVotes[actorId] = input.targetId;
    if (input.targetId === null) continue;
    const a: SubmittedNightAction = { ...input, actorId, step: step.id, at: ctx.now };
    night.actions.push(a);
    recorded.push(a);
  }
  night.done[step.id] = [...done, actorId];

  emit(ctx, {
    type: 'ROLE_ACTION_SUBMITTED',
    visibility: 'moderator',
    payload: { round: state.round, step: step.id, actorId, actions: inputs },
  });

  if (immediateResults(state)) {
    for (const a of recorded.filter((r) => r.kind === 'investigate')) deliverInvestigation(state, a, ctx);
  }
}

function blockedSoFar(state: GameState, actorId: PlayerId): boolean {
  return (state.night?.actions ?? []).some((a) => a.kind === 'hypnotize' && a.targetId === actorId);
}

function framedSoFar(state: GameState, targetId: PlayerId): boolean {
  const target = state.players[targetId];
  if (hasStatus(target, 'framed')) return true;
  // A hypnotized deceiver's frame has no effect.
  return (state.night?.actions ?? []).some((a) => a.kind === 'frame' && a.targetId === targetId && !blockedSoFar(state, a.actorId));
}

function deliverInvestigation(state: GameState, a: SubmittedNightAction, ctx: Ctx, blocked?: boolean, framed?: boolean) {
  if (!a.targetId) return;
  const isBlocked = blocked ?? blockedSoFar(state, a.actorId);
  const inbox = (state.inbox[a.actorId] ??= []);
  if (inbox.some((m) => m.type === 'investigation' && m.round === state.round)) return;
  if (isBlocked) {
    inbox.push({ type: 'investigation', round: state.round, targetId: a.targetId, result: 'blocked' });
    return;
  }
  const res = investigationResult(state, state.players[a.targetId], framed ?? framedSoFar(state, a.targetId));
  inbox.push({ type: 'investigation', round: state.round, targetId: a.targetId, result: res.result, role: res.role });
  emit(ctx, { type: 'ADMIN_ACTION', visibility: 'moderator', payload: { kind: 'investigation_result', actorId: a.actorId, targetId: a.targetId, result: res.result } });
}

/** Moves to the next step. Returns true when the night is over. */
export function advanceNightStep(state: GameState, ctx: Ctx): boolean {
  const night = state.night;
  if (!night) return true;
  const step = currentStep(state);
  if (step && state.mode !== 'single_device') cue(ctx, { key: 'step_sleep', step: step.id });
  night.stepIndex += 1;
  if (night.stepIndex >= night.steps.length) return true;
  wakeStep(state, ctx);
  return false;
}

/** Marks everybody who has not acted in the current step as having skipped. */
export function skipRemainingInStep(state: GameState): void {
  const night = state.night;
  const step = currentStep(state);
  if (!night || !step) return;
  night.done[step.id] = [...step.actorIds];
}

/**
 * Resolves all of tonight's actions at once, by effect priority:
 * hypnosis → framing → protections → attacks → witch heal → deaths →
 * avenger guilt → lovers → information. Then moves to MORNING.
 */
export function resolveNight(state: GameState, ctx: Ctx): void {
  const night = state.night;
  if (!night) throw new EngineError('INVALID_PHASE');
  const rctx: ResolutionContext = {
    state,
    round: state.round,
    rng: ctx.rng,
    blocked: new Set(),
    framed: new Set(),
    protections: new Map(),
    attacks: [],
    deaths: new Map<PlayerId, DeathCause>(),
    saved: new Set(),
    visits: new Map(),
    mafiaTarget: null,
    messages: [],
  };
  // Ignore actions of players who died before acting (e.g. moderator kill mid-night).
  const actions = night.actions.filter((a) => state.players[a.actorId]?.alive);
  // "Not the same player twice in a row" only looks at the previous night:
  // tonight's effects record new targets, a skipped or blocked night clears them.
  for (const p of Object.values(state.players)) p.runtime.lastTargets = {};
  const effects = [...ACTION_EFFECTS].sort((a, b) => a.priority - b.priority);
  const runEffects = (from: number, to: number) => {
    for (const effect of effects.filter((e) => e.priority >= from && e.priority < to)) {
      const ofKind = actions.filter((a) => a.kind === effect.kind);
      // Hypnosis is applied first; every later effect ignores blocked actors.
      const valid = effect.kind === 'hypnotize' ? ofKind : ofKind.filter((a) => !rctx.blocked.has(a.actorId));
      if (effect.kind === 'mafia_kill' || valid.length) effect.apply(rctx, valid);
    }
  };
  runEffects(0, 50); // blocks, frames, protections, attacks, witch heal
  applyAttacks(rctx); // deaths, avenger guilt, lovers
  runEffects(50, 1000); // information gathering

  // Information roles (after protections and frames are known).
  const immediate = immediateResults(state);
  for (const a of actions.filter((x) => x.kind === 'investigate')) {
    if (immediate || !a.targetId) continue;
    const framed = rctx.framed.has(a.targetId) || hasStatus(state.players[a.targetId], 'framed');
    deliverInvestigation(state, a, ctx, rctx.blocked.has(a.actorId), framed);
  }
  for (const a of actions.filter((x) => x.kind === 'spy')) {
    const inbox = (state.inbox[a.actorId] ??= []);
    if (!a.targetId) continue;
    if (rctx.blocked.has(a.actorId)) {
      inbox.push({ type: 'spy_report', round: state.round, targetId: a.targetId, blocked: true });
      continue;
    }
    const mode = state.settings.roleRules.spy.mode;
    if (mode === 'tracker') inbox.push({ type: 'spy_report', round: state.round, targetId: a.targetId, visited: rctx.visits.get(a.targetId) ?? [] });
    else if (mode === 'mafia_target') inbox.push({ type: 'spy_report', round: state.round, targetId: null, mafiaTarget: rctx.mafiaTarget });
    else inbox.push({ type: 'spy_report', round: state.round, targetId: a.targetId, role: state.players[a.targetId].role ?? undefined });
  }
  for (const m of rctx.messages) (state.inbox[m.to] ??= []).push(m.message);

  const died = killPlayers(state, rctx.deaths, ctx);
  state.log.push({
    type: 'night_deaths',
    round: state.round,
    deaths: died.map((id) => ({
      playerId: id,
      revealed: publicRevealFor(state, id),
      cause: state.settings.announcements.announceCause ? state.players[id].deathCause : undefined,
    })),
  });
  emit(ctx, {
    type: 'NIGHT_RESOLVED',
    visibility: 'moderator',
    payload: {
      round: state.round,
      deaths: Object.fromEntries(rctx.deaths),
      saved: [...rctx.saved],
      blocked: [...rctx.blocked],
      framed: [...rctx.framed],
      mafiaTarget: rctx.mafiaTarget,
    },
  });

  state.pass = null;
  state.pendingWin = state.pendingWin ?? evaluateWin(state);
  transition(state, 'MORNING', ctx);
  setTimer(state, phaseTimerSeconds(state, 'MORNING'), ctx);
  cue(ctx, { key: 'morning' });
  cue(ctx, died.length ? { key: 'deaths', playerIds: died } : { key: 'no_deaths' });
}
