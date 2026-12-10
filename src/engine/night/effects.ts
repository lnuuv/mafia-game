import { addStatus, hasStatus, loverPartner } from '../helpers';
import type { Rng } from '../rng';
import { pickOne } from '../rng';
import type {
  ActionKind,
  DeathCause,
  GameState,
  PlayerId,
  PlayerState,
  PrivateMessage,
  RoleId,
  SubmittedNightAction,
} from '../types';

export type AttackSource = 'mafia' | 'sniper' | 'vigilante' | 'poison';
export type ProtectionSource = 'guard' | 'doctor' | 'witch';

export interface ResolutionContext {
  state: GameState;
  round: number;
  rng: Rng;
  /** Hypnotized players: their own night actions are void tonight. */
  blocked: Set<PlayerId>;
  framed: Set<PlayerId>;
  protections: Map<PlayerId, Set<ProtectionSource>>;
  attacks: { targetId: PlayerId; source: AttackSource; actorIds: PlayerId[] }[];
  deaths: Map<PlayerId, DeathCause>;
  saved: Set<PlayerId>;
  /** actor -> players they targeted tonight (for the spy). */
  visits: Map<PlayerId, PlayerId[]>;
  mafiaTarget: PlayerId | null;
  messages: { to: PlayerId; message: PrivateMessage }[];
}

export interface ActionEffect {
  kind: ActionKind;
  /** Lower runs first. */
  priority: number;
  apply(ctx: ResolutionContext, actions: SubmittedNightAction[]): void;
}

function visit(ctx: ResolutionContext, actor: PlayerId, target: PlayerId) {
  ctx.visits.set(actor, [...(ctx.visits.get(actor) ?? []), target]);
}

function protect(ctx: ResolutionContext, target: PlayerId, src: ProtectionSource) {
  const set = ctx.protections.get(target) ?? new Set<ProtectionSource>();
  set.add(src);
  ctx.protections.set(target, set);
}

function consumeUse(actor: PlayerState, kind: ActionKind) {
  const left = actor.runtime.usesLeft[kind];
  if (left !== undefined) actor.runtime.usesLeft[kind] = Math.max(0, left - 1);
}

function remember(actor: PlayerState, kind: ActionKind, target: PlayerId) {
  actor.runtime.lastTargets[kind] = target;
  if (actor.id === target) actor.runtime.selfUses[kind] = (actor.runtime.selfUses[kind] ?? 0) + 1;
}

/**
 * The mafia's choice from the kill votes of unblocked, living members:
 * a single target, or the tied leaders when the tie-break needs chance.
 */
export function mafiaConsensus(state: GameState, blocked: Set<PlayerId>): { target: PlayerId | null; tied: PlayerId[] } {
  const night = state.night;
  if (!night) return { target: null, tied: [] };
  const tally = new Map<PlayerId, number>();
  let bossVote: PlayerId | null = null;
  for (const [voter, target] of Object.entries(night.mafiaVotes)) {
    const p = state.players[voter];
    if (!p || !p.alive || blocked.has(voter) || !target) continue;
    if (!state.players[target]?.alive) continue;
    tally.set(target, (tally.get(target) ?? 0) + 1);
    if (p.role === 'mafia_boss') bossVote = target;
  }
  if (tally.size === 0) return { target: null, tied: [] };
  const max = Math.max(...tally.values());
  const leaders = [...tally.entries()].filter(([, v]) => v === max).map(([k]) => k);
  if (leaders.length === 1) return { target: leaders[0], tied: [] };
  const rule = state.settings.roleRules.mafia.tieBreak;
  if (rule === 'boss' && bossVote && leaders.includes(bossVote)) return { target: bossVote, tied: [] };
  if (rule === 'no_kill') return { target: null, tied: [] };
  return { target: null, tied: leaders.sort() };
}

/** Decides the mafia's single victim from the kill votes of unblocked members. */
export function decideMafiaTarget(state: GameState, blocked: Set<PlayerId>, rng: Rng): PlayerId | null {
  const { target, tied } = mafiaConsensus(state, blocked);
  return target ?? pickOne(tied, rng) ?? null;
}

const statusLifetimeNight = (round: number) => ({ expiresAfterRound: round, expiresAtPhase: 'MORNING' as const });

export const ACTION_EFFECTS: ActionEffect[] = [
  {
    kind: 'hypnotize',
    priority: 10,
    apply(ctx, actions) {
      const rules = ctx.state.settings.roleRules.hypnotist;
      for (const a of actions) {
        if (!a.targetId || ctx.blocked.has(a.actorId)) continue;
        const target = ctx.state.players[a.targetId];
        const actor = ctx.state.players[a.actorId];
        ctx.blocked.add(a.targetId);
        visit(ctx, a.actorId, a.targetId);
        remember(actor, 'hypnotize', a.targetId);
        addStatus(target, {
          id: 'hypnotized',
          sourceId: a.actorId,
          expiresAfterRound: ctx.round,
          // With "blocks vote next day" the status lasts until the day's vote is over.
          expiresAtPhase: rules.blocksVoteNextDay ? 'ELIMINATION' : 'MORNING',
        });
        if (rules.notifyTarget) ctx.messages.push({ to: a.targetId, message: { type: 'hypnotized', round: ctx.round } });
      }
    },
  },
  {
    kind: 'frame',
    priority: 20,
    apply(ctx, actions) {
      const permanent = ctx.state.settings.roleRules.deceiver.frameDuration === 'permanent';
      for (const a of actions) {
        if (!a.targetId) continue;
        ctx.framed.add(a.targetId);
        visit(ctx, a.actorId, a.targetId);
        remember(ctx.state.players[a.actorId], 'frame', a.targetId);
        addStatus(ctx.state.players[a.targetId], {
          id: 'framed',
          sourceId: a.actorId,
          ...(permanent ? {} : statusLifetimeNight(ctx.round)),
        });
      }
    },
  },
  {
    kind: 'guard',
    priority: 30,
    apply(ctx, actions) {
      for (const a of actions) {
        if (!a.targetId) continue;
        protect(ctx, a.targetId, 'guard');
        visit(ctx, a.actorId, a.targetId);
        remember(ctx.state.players[a.actorId], 'guard', a.targetId);
        addStatus(ctx.state.players[a.targetId], { id: 'protected', sourceId: a.actorId, ...statusLifetimeNight(ctx.round) });
      }
    },
  },
  {
    kind: 'heal',
    priority: 30,
    apply(ctx, actions) {
      for (const a of actions) {
        if (!a.targetId) continue;
        protect(ctx, a.targetId, 'doctor');
        visit(ctx, a.actorId, a.targetId);
        remember(ctx.state.players[a.actorId], 'heal', a.targetId);
        addStatus(ctx.state.players[a.targetId], { id: 'protected', sourceId: a.actorId, ...statusLifetimeNight(ctx.round) });
      }
    },
  },
  {
    kind: 'mafia_kill',
    priority: 40,
    apply(ctx, actions) {
      for (const a of actions) if (a.targetId) visit(ctx, a.actorId, a.targetId);
      ctx.mafiaTarget = decideMafiaTarget(ctx.state, ctx.blocked, ctx.rng);
      if (ctx.mafiaTarget) {
        const voters = actions.filter((a) => a.targetId === ctx.mafiaTarget).map((a) => a.actorId);
        ctx.attacks.push({ targetId: ctx.mafiaTarget, source: 'mafia', actorIds: voters });
      }
    },
  },
  {
    kind: 'snipe',
    priority: 40,
    apply(ctx, actions) {
      for (const a of actions) {
        if (!a.targetId) continue;
        const actor = ctx.state.players[a.actorId];
        consumeUse(actor, 'snipe');
        visit(ctx, a.actorId, a.targetId);
        remember(actor, 'snipe', a.targetId);
        ctx.attacks.push({ targetId: a.targetId, source: 'sniper', actorIds: [a.actorId] });
      }
    },
  },
  {
    kind: 'vigilante_kill',
    priority: 40,
    apply(ctx, actions) {
      for (const a of actions) {
        if (!a.targetId) continue;
        const actor = ctx.state.players[a.actorId];
        consumeUse(actor, 'vigilante_kill');
        visit(ctx, a.actorId, a.targetId);
        remember(actor, 'vigilante_kill', a.targetId);
        ctx.attacks.push({ targetId: a.targetId, source: 'vigilante', actorIds: [a.actorId] });
      }
    },
  },
  {
    kind: 'witch_poison',
    priority: 40,
    apply(ctx, actions) {
      for (const a of actions) {
        if (!a.targetId) continue;
        const actor = ctx.state.players[a.actorId];
        consumeUse(actor, 'witch_poison');
        visit(ctx, a.actorId, a.targetId);
        remember(actor, 'witch_poison', a.targetId);
        ctx.attacks.push({ targetId: a.targetId, source: 'poison', actorIds: [a.actorId] });
      }
    },
  },
  {
    kind: 'witch_heal',
    priority: 45,
    apply(ctx, actions) {
      for (const a of actions) {
        if (!a.targetId) continue;
        const actor = ctx.state.players[a.actorId];
        consumeUse(actor, 'witch_heal');
        visit(ctx, a.actorId, a.targetId);
        remember(actor, 'witch_heal', a.targetId);
        protect(ctx, a.targetId, 'witch');
      }
    },
  },
  // investigate / spy produce information only; handled after deaths in resolve.ts
  { kind: 'investigate', priority: 60, apply(ctx, actions) { for (const a of actions) if (a.targetId) visit(ctx, a.actorId, a.targetId); } },
  { kind: 'spy', priority: 60, apply(ctx, actions) { for (const a of actions) if (a.targetId) visit(ctx, a.actorId, a.targetId); } },
];

/** True when the attack is stopped by the target's protections. */
export function isSaved(ctx: ResolutionContext, targetId: PlayerId, source: AttackSource): boolean {
  const prot = ctx.protections.get(targetId);
  if (!prot || prot.size === 0) return false;
  const rules = ctx.state.settings.roleRules;
  if (source === 'sniper' && rules.sniper.bypassesProtection) return false;
  if (prot.has('witch')) return true;
  if (source === 'poison') return prot.has('guard') && rules.guard.blocksPoison;
  return prot.has('guard') || prot.has('doctor');
}

/** Applies all attacks, guilt penalties and the lovers' death link. */
export function applyAttacks(ctx: ResolutionContext): void {
  const causeFor: Record<AttackSource, DeathCause> = { mafia: 'mafia', sniper: 'sniper', vigilante: 'vigilante', poison: 'poison' };
  for (const atk of ctx.attacks) {
    const target = ctx.state.players[atk.targetId];
    if (!target?.alive || ctx.deaths.has(atk.targetId)) continue;
    if (isSaved(ctx, atk.targetId, atk.source)) {
      ctx.saved.add(atk.targetId);
      continue;
    }
    ctx.deaths.set(atk.targetId, causeFor[atk.source]);
    ctx.saved.delete(atk.targetId);
    // Avenger guilt: killing a town member has consequences.
    if (atk.source === 'vigilante' && target.faction === 'town') {
      const penalty = ctx.state.settings.roleRules.avenger.guiltPenalty;
      for (const actorId of atk.actorIds) {
        const actor = ctx.state.players[actorId];
        if (penalty === 'die' && !ctx.deaths.has(actorId)) ctx.deaths.set(actorId, 'guilt');
        if (penalty === 'lose_ability') {
          actor.runtime.abilityLost = true;
          ctx.messages.push({ to: actorId, message: { type: 'ability_lost', round: ctx.round } });
        }
      }
    }
  }
  if (ctx.state.settings.announcements.notifySaved) {
    for (const id of ctx.saved) ctx.messages.push({ to: id, message: { type: 'saved', round: ctx.round } });
  }
  applyLoverLink(ctx.state, ctx.deaths);
}

/** Lovers: when one dies the other dies of heartbreak (if enabled). */
export function applyLoverLink(state: GameState, deaths: Map<PlayerId, DeathCause>): void {
  if (!state.settings.lovers.enabled || !state.settings.lovers.dieTogether) return;
  for (const id of [...deaths.keys()]) {
    const p = state.players[id];
    if (!hasStatus(p, 'lover')) continue;
    const partner = loverPartner(state, p);
    if (partner && partner.alive && !deaths.has(partner.id)) deaths.set(partner.id, 'heartbreak');
  }
}

/** Detective result for one target, considering frames, blocks and boss immunity. */
export function investigationResult(
  state: GameState,
  target: PlayerState,
  framed: boolean,
): { result: 'mafia' | 'not_mafia'; role?: RoleId } {
  const rules = state.settings.roleRules.detective;
  const bossHidden = target.role === 'mafia_boss' && rules.bossAppearsInnocent;
  const looksMafia = framed || (target.faction === 'mafia' && !bossHidden);
  if (rules.resultMode === 'role') {
    const role: RoleId | undefined = framed ? 'mafia' : bossHidden ? 'citizen' : (target.role ?? undefined);
    return { result: looksMafia ? 'mafia' : 'not_mafia', role };
  }
  return { result: looksMafia ? 'mafia' : 'not_mafia' };
}
