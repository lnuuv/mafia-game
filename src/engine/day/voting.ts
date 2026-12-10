import { EngineError } from '../errors';
import { allPlayers, getStatus } from '../helpers';
import type { Ctx } from '../phases';
import { emit } from '../phases';
import { pickOne } from '../rng';
import type { GameState, PlayerId, PlayerState, VoteResult, VoteTarget } from '../types';

/** A hypnotist's target may lose their next vote (configurable). */
function voteBlocked(state: GameState, p: PlayerState): boolean {
  if (!state.settings.roleRules.hypnotist.blocksVoteNextDay) return false;
  return getStatus(p, 'hypnotized') !== undefined;
}

export function canVote(state: GameState, p: PlayerState): boolean {
  if (!p.alive && !state.settings.voting.deadCanVote) return false;
  if (voteBlocked(state, p)) return false;
  return hasVoteChoice(state, p);
}

/**
 * True when the ballot offers the player something to choose. The only
 * candidate cannot vote for themself, so without abstaining they sit the
 * ballot out instead of blocking it.
 */
function hasVoteChoice(state: GameState, p: PlayerState): boolean {
  if (state.settings.voting.allowAbstain || !state.day) return true;
  return state.day.candidates.some((c) => c !== p.id && state.players[c]?.alive);
}

export function eligibleVoters(state: GameState): PlayerState[] {
  return allPlayers(state).filter((p) => canVote(state, p));
}

export function voteWeight(state: GameState, p: PlayerState): number {
  return p.role === 'mayor' && p.alive ? Math.max(1, state.settings.roleRules.mayor.voteWeight) : 1;
}

export function castVote(state: GameState, voterId: PlayerId, target: VoteTarget, ctx: Ctx): void {
  const day = state.day;
  if (state.phase !== 'VOTING' || !day) throw new EngineError('INVALID_PHASE');
  const voter = state.players[voterId];
  if (!voter) throw new EngineError('NOT_FOUND');
  if (!canVote(state, voter)) throw new EngineError(voter.alive ? 'NOT_ALLOWED' : 'NOT_ALIVE');
  if (day.votes[voterId] !== undefined) throw new EngineError('ALREADY_SUBMITTED');
  if (target === 'abstain') {
    if (!state.settings.voting.allowAbstain) throw new EngineError('INVALID_TARGET');
  } else {
    if (target === voterId) throw new EngineError('INVALID_TARGET', 'self vote');
    if (!day.candidates.includes(target) || !state.players[target]?.alive) throw new EngineError('INVALID_TARGET');
  }
  day.votes[voterId] = target;
  emit(ctx, {
    type: 'VOTE_SUBMITTED',
    visibility: state.settings.voting.mode === 'public' ? 'public' : 'moderator',
    payload: {
      round: state.round,
      ballot: day.ballot,
      voterId,
      targetId: target === 'abstain' ? null : target,
      weight: voteWeight(state, voter),
    },
  });
}

export function allVotesIn(state: GameState): boolean {
  const day = state.day;
  if (!day) return false;
  return eligibleVoters(state).every((p) => day.votes[p.id] !== undefined);
}

/**
 * Tallies the current ballot (weights applied) and decides the outcome,
 * including the configured tie behaviour. Pure: does not mutate state.
 */
export function tallyVotes(state: GameState, ctx: Ctx): VoteResult {
  const day = state.day;
  if (!day) throw new EngineError('INVALID_PHASE');
  const voters = eligibleVoters(state);
  const totals = new Map<PlayerId, number>(day.candidates.map((c) => [c, 0]));
  let abstentions = 0;
  let totalWeight = 0;
  for (const v of voters) {
    const w = voteWeight(state, v);
    totalWeight += w;
    const t = day.votes[v.id];
    if (t === undefined || t === 'abstain' || !totals.has(t)) abstentions += 1;
    else totals.set(t, (totals.get(t) ?? 0) + w);
  }
  const tally = [...totals.entries()]
    .map(([targetId, votes]) => ({ targetId, votes }))
    .sort((a, b) => b.votes - a.votes);
  const publicVotes = state.settings.voting.mode === 'public' ? { ...day.votes } : undefined;
  const base = { ballot: day.ballot, tally, abstentions, publicVotes };
  const max = tally[0]?.votes ?? 0;
  if (max === 0) return { ...base, eliminatedId: null, tie: [], outcome: 'no_votes' };
  const leaders = tally.filter((t) => t.votes === max).map((t) => t.targetId);
  if (leaders.length === 1) {
    if (state.settings.voting.rule === 'majority' && max <= totalWeight / 2) {
      return { ...base, eliminatedId: null, tie: [], outcome: 'no_majority' };
    }
    return { ...base, eliminatedId: leaders[0], tie: [], outcome: 'eliminated' };
  }
  switch (state.settings.voting.tieBehavior) {
    case 'revote':
      if (day.revotes < state.settings.voting.maxRevotes) return { ...base, eliminatedId: null, tie: leaders, outcome: 'tie_revote' };
      break;
    case 'defense_again':
      if (day.defenseRepeats < 1) return { ...base, eliminatedId: null, tie: leaders, outcome: 'tie_defense' };
      break;
    case 'moderator':
      if (state.mode === 'moderator') return { ...base, eliminatedId: null, tie: leaders, outcome: 'tie_moderator' };
      break;
    case 'random':
      return { ...base, eliminatedId: pickOne([...leaders].sort(), ctx.rng) ?? null, tie: leaders, outcome: 'tie_random' };
    default:
      break;
  }
  return { ...base, eliminatedId: null, tie: leaders, outcome: 'tie_no_elimination' };
}
