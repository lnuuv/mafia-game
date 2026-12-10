import { alivePlayers, allPlayers } from '../helpers';
import type { ActionOption } from '../roles/handler-types';
import { legalTargets } from '../roles/handlers/common';
import { getRole } from '../roles/registry';
import type { GameState, NightStep, NightStepId, PlayerState } from '../types';

/**
 * Would this player take part in the mafia kill (ignoring their own life status)?
 * With "core only", the rest of the mafia inherits the kill once every core
 * killer (Mafia / Boss) is dead — otherwise the mafia could never kill again.
 */
export function isMafiaKillMember(state: GameState, p: PlayerState): boolean {
  if (p.faction !== 'mafia' || !p.role) return false;
  if (state.settings.roleRules.mafia.killParticipants !== 'core_only') return true;
  if (getRole(p.role).coreMafia) return true;
  return !alivePlayers(state).some((o) => o.faction === 'mafia' && o.role !== null && getRole(o.role).coreMafia);
}

function stepActors(state: GameState, step: NightStepId, onlyAlive: boolean): PlayerState[] {
  const pool = onlyAlive ? alivePlayers(state) : allPlayers(state);
  if (step === 'mafia') return pool.filter((p) => isMafiaKillMember(state, p));
  return pool.filter((p) => p.role !== null && getRole(p.role).nightStep === step);
}

function hasAnyNightOption(state: GameState, p: PlayerState): boolean {
  if (isMafiaKillMember(state, p)) return true;
  return p.role !== null && getRole(p.role).nightStep !== null;
}

/**
 * Builds tonight's steps.
 *  - single_device: one "all" step; every living player takes a private turn
 *    with the shared phone so nobody can infer roles from who holds it.
 *  - simultaneous: one "all" step for every living player with a night ability.
 *  - sequential: one step per configured role group, in the configured order.
 *    Steps for roles that are in the game but whose holders are all dead still
 *    run as "fake" steps on a short timer so deaths are not leaked.
 */
export function buildNightSteps(state: GameState): NightStep[] {
  if (state.mode === 'single_device') {
    return [{ id: 'all', actorIds: alivePlayers(state).map((p) => p.id), fake: false }];
  }
  if (state.settings.night.flow === 'simultaneous') {
    const actors = alivePlayers(state).filter((p) => hasAnyNightOption(state, p));
    return [{ id: 'all', actorIds: actors.map((p) => p.id), fake: actors.length === 0 }];
  }
  const steps: NightStep[] = [];
  for (const id of state.settings.night.order) {
    const present = stepActors(state, id, false);
    if (present.length === 0) continue;
    const actors = stepActors(state, id, true);
    steps.push({ id, actorIds: actors.map((p) => p.id), fake: actors.length === 0 });
  }
  if (steps.length === 0) steps.push({ id: 'all', actorIds: [], fake: true });
  return steps;
}

/** Actions a player may take in the given step. */
export function optionsForStep(state: GameState, p: PlayerState, step: NightStepId | 'all'): ActionOption[] {
  if (!p.alive || !p.role) return [];
  const opts: ActionOption[] = [];
  if ((step === 'mafia' || step === 'all') && isMafiaKillMember(state, p)) {
    opts.push({
      kind: 'mafia_kill',
      targets: legalTargets(state, p, 'mafia_kill', {
        allowSelf: false,
        excludeMafia: state.settings.roleRules.mafia.knowTeammates,
      }),
      usesLeft: null,
    });
  }
  const def = getRole(p.role);
  if (def.nightStep !== null && (step === 'all' || def.nightStep === step)) {
    opts.push(...def.handler.nightOptions(state, p));
  }
  return opts;
}
