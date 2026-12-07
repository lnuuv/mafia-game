import type { GameState, Phase, PlayerState, StatusId } from './types';

/**
 * Status registry. Statuses coexist with a player's role and faction and never
 * change the faction on their own. Display names/descriptions live in the
 * translation dictionaries under `statuses.<id>`.
 */
export interface StatusDefinition {
  id: StatusId;
  icon: string;
  /** Mechanics this status influences (documentation + UI hints). */
  affects: ('death_link' | 'night_kill' | 'night_ability' | 'investigation' | 'vote')[];
  /** Who may see the status on a player. */
  visibility: 'self' | 'self_and_linked' | 'moderator_only';
  /** Default lifetime: permanent or until a phase of a later round. */
  lifetime: 'permanent' | 'night' | 'until_day_end';
}

export const STATUS_REGISTRY: Record<StatusId, StatusDefinition> = {
  lover: { id: 'lover', icon: '♥', affects: ['death_link'], visibility: 'self_and_linked', lifetime: 'permanent' },
  protected: { id: 'protected', icon: '🛡', affects: ['night_kill'], visibility: 'moderator_only', lifetime: 'night' },
  hypnotized: { id: 'hypnotized', icon: '🌀', affects: ['night_ability', 'vote'], visibility: 'moderator_only', lifetime: 'night' },
  framed: { id: 'framed', icon: '🎭', affects: ['investigation'], visibility: 'moderator_only', lifetime: 'night' },
  // Reserved for future expansion; registered so configurations can reference it.
  cursed: { id: 'cursed', icon: '☠', affects: [], visibility: 'moderator_only', lifetime: 'permanent' },
};

const PHASE_ORDER: Phase[] = [
  'LOBBY', 'ROLE_DISTRIBUTION', 'ROLE_REVEAL', 'NIGHT', 'MORNING', 'DISCUSSION',
  'ACCUSATION', 'DEFENSE', 'VOTING', 'ELIMINATION', 'GAME_OVER',
];

/** Removes statuses whose lifetime ended, given the phase being entered. */
export function expireStatuses(state: GameState, enteringPhase: Phase): void {
  const idx = PHASE_ORDER.indexOf(enteringPhase);
  for (const p of Object.values(state.players)) {
    p.statuses = p.statuses.filter((s) => {
      if (s.expiresAfterRound === undefined) return true;
      if (state.round < s.expiresAfterRound) return true;
      if (state.round > s.expiresAfterRound) return false;
      const at = s.expiresAtPhase ? PHASE_ORDER.indexOf(s.expiresAtPhase) : PHASE_ORDER.length;
      return idx < at;
    });
  }
}

export function visibleStatusesFor(viewer: PlayerState, target: PlayerState): StatusId[] {
  return target.statuses
    .filter((s) => {
      const vis = STATUS_REGISTRY[s.id].visibility;
      if (vis === 'moderator_only') return false;
      if (viewer.id === target.id) return true;
      return vis === 'self_and_linked' && s.linkedTo === viewer.id;
    })
    .map((s) => s.id);
}
