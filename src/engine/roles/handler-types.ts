import type { ActionKind, GameState, NightActionInput, PlayerId, PlayerState } from '../types';

/** One action a player may take right now, with its legal targets. */
export interface ActionOption {
  kind: ActionKind;
  targets: PlayerId[];
  /** Remaining uses; null = unlimited. */
  usesLeft: number | null;
  /** Reason the action cannot be used (still shown so the UI stays uniform). */
  disabledReason?: 'no_uses' | 'ability_lost';
}

/**
 * Role-specific behaviour. Each role exposes the night options it has in a
 * given state and may add validation beyond the generic target checks.
 * Effects (what an action does during resolution) live in night/effects.ts,
 * keyed by action kind, so roles can share effects.
 */
export interface RoleHandler {
  nightOptions(state: GameState, player: PlayerState): ActionOption[];
  /** Extra cross-action validation (e.g. witch cannot use both potions). */
  validateNight?(state: GameState, player: PlayerState, inputs: NightActionInput[]): void;
}

export const NO_NIGHT_ACTION: RoleHandler = {
  nightOptions: () => [],
};
