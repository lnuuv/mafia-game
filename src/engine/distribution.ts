import { EngineError } from './errors';
import { addStatus, allPlayers, removeStatus } from './helpers';
import type { Rng } from './rng';
import { shuffle } from './rng';
import { factionForRole, getRole, initialUses } from './roles/registry';
import type { GameSettings } from './settings';
import type { FactionId, GameState, PlayerId, PlayerState, RoleId } from './types';
import { PRIMARY_ROLE_IDS } from './types';

/**
 * Builds the multiset of roles for `playerCount` players from the settings.
 * When autoFillCitizens is on, missing slots become citizens.
 * Throws INVALID_CONFIG when the configuration cannot fit the table.
 */
export function buildRolePool(settings: GameSettings, playerCount: number): RoleId[] {
  const pool: RoleId[] = [];
  for (const id of PRIMARY_ROLE_IDS) {
    const count = Math.max(0, Math.floor(settings.roles[id] ?? 0));
    const def = getRole(id);
    if (def.unique && count > 1) throw new EngineError('INVALID_CONFIG', `duplicate_unique:${id}`);
    if (count > def.maxCount) throw new EngineError('INVALID_CONFIG', `too_many:${id}`);
    for (let i = 0; i < count; i++) pool.push(id);
  }
  if (pool.length > playerCount) throw new EngineError('INVALID_CONFIG', 'too_many_roles');
  if (pool.length < playerCount) {
    if (!settings.autoFillCitizens) throw new EngineError('INVALID_CONFIG', 'too_few_roles');
    while (pool.length < playerCount) pool.push('citizen');
  }
  return pool;
}

function resetRuntime(p: PlayerState, settings: GameSettings): void {
  p.runtime = {
    usesLeft: p.role ? initialUses(p.role, settings) : {},
    lastTargets: {},
    selfUses: {},
    abilityLost: false,
  };
}

/** Assigns one role to one player, deriving faction and limited-use counters. */
export function assignRole(state: GameState, playerId: PlayerId, role: RoleId | null): void {
  const p = state.players[playerId];
  if (!p) throw new EngineError('NOT_FOUND', 'player');
  p.role = role;
  p.faction = role ? factionForRole(role, state.settings) : null;
  resetRuntime(p, state.settings);
}

export function setFaction(state: GameState, playerId: PlayerId, faction: FactionId): void {
  const p = state.players[playerId];
  if (!p?.role) throw new EngineError('NOT_FOUND', 'player');
  if (!getRole(p.role).allowedFactions.includes(faction)) {
    throw new EngineError('INVALID_CONFIG', 'faction_not_allowed');
  }
  p.faction = faction;
}

/** Random distribution of the configured role pool. */
export function distributeRandom(state: GameState, rng: Rng): void {
  const players = allPlayers(state);
  const pool = shuffle(buildRolePool(state.settings, players.length), rng);
  players.forEach((p, i) => assignRole(state, p.id, pool[i]));
  for (const p of players) removeStatus(p, 'lover');
  if (state.settings.lovers.enabled) linkRandomLovers(state, rng);
}

export function linkLovers(state: GameState, a: PlayerId, b: PlayerId): void {
  if (a === b) throw new EngineError('INVALID_TARGET', 'lovers must be two players');
  const pa = state.players[a];
  const pb = state.players[b];
  if (!pa || !pb) throw new EngineError('NOT_FOUND', 'player');
  if (!state.settings.lovers.allowCrossFaction && pa.faction && pb.faction && pa.faction !== pb.faction) {
    throw new EngineError('INVALID_CONFIG', 'lovers_cross_faction_disabled');
  }
  for (const p of allPlayers(state)) removeStatus(p, 'lover');
  addStatus(pa, { id: 'lover', linkedTo: b });
  addStatus(pb, { id: 'lover', linkedTo: a });
}

export function clearLovers(state: GameState): void {
  for (const p of allPlayers(state)) removeStatus(p, 'lover');
}

export function linkRandomLovers(state: GameState, rng: Rng): void {
  const players = shuffle(allPlayers(state), rng);
  if (players.length < 2) return;
  const first = players[0];
  const second = state.settings.lovers.allowCrossFaction
    ? players[1]
    : players.slice(1).find((p) => p.faction === first.faction);
  if (!second) return; // no valid pair, lovers silently skipped (balance warns about this)
  linkLovers(state, first.id, second.id);
}

export interface AssignmentIssue {
  code: 'unassigned' | 'duplicate_unique' | 'no_mafia' | 'mafia_majority' | 'lovers_missing';
  roleId?: RoleId;
  playerIds?: PlayerId[];
  severity: 'error' | 'warning';
}

/** Validation used before the moderator confirms a (manual or mixed) distribution. */
export function validateAssignments(state: GameState): AssignmentIssue[] {
  const issues: AssignmentIssue[] = [];
  const players = allPlayers(state);
  const unassigned = players.filter((p) => !p.role);
  if (unassigned.length) issues.push({ code: 'unassigned', playerIds: unassigned.map((p) => p.id), severity: 'error' });
  const counts = new Map<RoleId, PlayerId[]>();
  for (const p of players) {
    if (!p.role) continue;
    counts.set(p.role, [...(counts.get(p.role) ?? []), p.id]);
  }
  for (const [role, ids] of counts) {
    if (getRole(role).unique && ids.length > 1) {
      issues.push({ code: 'duplicate_unique', roleId: role, playerIds: ids, severity: 'error' });
    }
  }
  const mafia = players.filter((p) => p.faction === 'mafia').length;
  const others = players.length - mafia;
  if (unassigned.length === 0 && mafia === 0) issues.push({ code: 'no_mafia', severity: 'error' });
  if (mafia > 0 && mafia >= others) issues.push({ code: 'mafia_majority', severity: 'error' });
  if (state.settings.lovers.enabled && !players.some((p) => p.statuses.some((s) => s.id === 'lover'))) {
    issues.push({ code: 'lovers_missing', severity: 'warning' });
  }
  return issues;
}
