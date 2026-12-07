import { factionForRole, getRole } from './roles/registry';
import type { GameSettings } from './settings';
import { MAX_PLAYERS, MIN_PLAYERS } from './settings';
import type { RoleId } from './types';
import { PRIMARY_ROLE_IDS } from './types';

/**
 * Smart role balancing. Never mutates the user's configuration: it only
 * reports issues, explains them (issue codes are translated on the client)
 * and offers recommendations the host may accept.
 */

export type BalanceIssueCode =
  | 'too_few_players'
  | 'too_many_players'
  | 'too_many_roles'
  | 'too_few_roles'
  | 'duplicate_unique'
  | 'no_mafia'
  | 'mafia_majority'
  | 'mafia_heavy'
  | 'mafia_light'
  | 'role_needs_players'
  | 'town_favored'
  | 'mafia_favored'
  | 'many_killers'
  | 'no_investigator'
  | 'boss_without_detective'
  | 'deceiver_without_investigator'
  | 'lovers_small_game'
  | 'many_independents';

export interface BalanceIssue {
  code: BalanceIssueCode;
  severity: 'error' | 'warning' | 'info';
  params?: Record<string, string | number>;
}

export interface BalanceReport {
  playerCount: number;
  configuredRoles: number;
  counts: Record<RoleId, number>;
  mafia: number;
  town: number;
  independent: number;
  killers: number;
  protectors: number;
  investigators: number;
  score: number;
  verdict: 'balanced' | 'town_favored' | 'mafia_favored' | 'invalid';
  issues: BalanceIssue[];
  /** Player range for which this role setup is reasonable. */
  suggestedRange: { min: number; max: number };
}

export function effectiveCounts(settings: GameSettings, playerCount: number): Record<RoleId, number> {
  const counts = { ...settings.roles };
  const configured = PRIMARY_ROLE_IDS.reduce((s, r) => s + (counts[r] ?? 0), 0);
  if (settings.autoFillCitizens && configured < playerCount) {
    counts.citizen = (counts.citizen ?? 0) + (playerCount - configured);
  }
  return counts;
}

export function analyzeBalance(settings: GameSettings, playerCount: number): BalanceReport {
  const issues: BalanceIssue[] = [];
  const configuredRoles = PRIMARY_ROLE_IDS.reduce((s, r) => s + (settings.roles[r] ?? 0), 0);
  const counts = effectiveCounts(settings, playerCount);
  const total = PRIMARY_ROLE_IDS.reduce((s, r) => s + (counts[r] ?? 0), 0);

  if (playerCount < MIN_PLAYERS) issues.push({ code: 'too_few_players', severity: 'error', params: { min: MIN_PLAYERS } });
  if (playerCount > MAX_PLAYERS) issues.push({ code: 'too_many_players', severity: 'error', params: { max: MAX_PLAYERS } });
  if (configuredRoles > playerCount) {
    issues.push({ code: 'too_many_roles', severity: 'error', params: { roles: configuredRoles, players: playerCount } });
  } else if (total < playerCount) {
    issues.push({ code: 'too_few_roles', severity: 'error', params: { roles: total, players: playerCount } });
  }

  let mafia = 0, town = 0, independent = 0, killers = 0, protectors = 0, investigators = 0, score = 0;
  let maxMin = MIN_PLAYERS;
  for (const id of PRIMARY_ROLE_IDS) {
    const n = counts[id] ?? 0;
    if (!n) continue;
    const def = getRole(id);
    if (def.unique && n > 1) issues.push({ code: 'duplicate_unique', severity: 'error', params: { role: id } });
    const faction = factionForRole(id, settings);
    if (faction === 'mafia') mafia += n;
    else if (faction === 'town') town += n;
    else independent += n;
    if (def.balance.tags.includes('killer') && id !== 'mafia' && id !== 'mafia_boss') killers += n;
    if (def.balance.tags.includes('protector')) protectors += n;
    if (def.balance.tags.includes('investigator')) investigators += n;
    // A role moved to the other side flips its weight.
    const flipped = faction !== def.defaultFaction && (faction === 'mafia' || def.defaultFaction === 'mafia');
    score += (flipped ? -def.balance.weight : def.balance.weight) * n;
    if (id !== 'citizen' && def.balance.minPlayers > playerCount) {
      issues.push({ code: 'role_needs_players', severity: 'warning', params: { role: id, min: def.balance.minPlayers } });
    }
    if (id !== 'citizen') maxMin = Math.max(maxMin, def.balance.minPlayers);
  }
  if (mafia > 0) killers += 1; // the mafia kill counts as one killing ability

  const others = total - mafia;
  if (total > 0 && mafia === 0) issues.push({ code: 'no_mafia', severity: 'error' });
  if (mafia > 0 && mafia >= others) issues.push({ code: 'mafia_majority', severity: 'error' });
  const ratio = total > 0 ? mafia / total : 0;
  if (mafia > 0 && mafia < others) {
    if (ratio > 0.4) issues.push({ code: 'mafia_heavy', severity: 'warning', params: { percent: Math.round(ratio * 100) } });
    else if (ratio < 0.15 && playerCount >= 7) issues.push({ code: 'mafia_light', severity: 'warning', params: { percent: Math.round(ratio * 100) } });
  }
  if (killers > Math.max(2, Math.floor(playerCount / 3))) issues.push({ code: 'many_killers', severity: 'warning', params: { killers } });
  if (investigators === 0 && playerCount >= 5) issues.push({ code: 'no_investigator', severity: 'info' });
  if ((counts.mafia_boss ?? 0) > 0 && (counts.detective ?? 0) === 0) issues.push({ code: 'boss_without_detective', severity: 'info' });
  if ((counts.deceiver ?? 0) > 0 && investigators === 0) issues.push({ code: 'deceiver_without_investigator', severity: 'warning' });
  if (settings.lovers.enabled && playerCount < 6) issues.push({ code: 'lovers_small_game', severity: 'warning' });
  if (independent > Math.max(1, Math.floor(playerCount / 5))) issues.push({ code: 'many_independents', severity: 'warning', params: { count: independent } });

  // Calibrated so that typical setups land within ±5.
  const threshold = 5 + Math.floor(playerCount / 6);
  if (score > threshold) issues.push({ code: 'town_favored', severity: 'warning', params: { score } });
  if (score < -threshold) issues.push({ code: 'mafia_favored', severity: 'warning', params: { score } });

  const hasError = issues.some((i) => i.severity === 'error');
  const verdict: BalanceReport['verdict'] = hasError
    ? 'invalid'
    : score > threshold
      ? 'town_favored'
      : score < -threshold
        ? 'mafia_favored'
        : 'balanced';

  const nonCitizens = configuredRoles - (settings.roles.citizen ?? 0);
  const minForMafiaMinority = mafia * 2 + 1;
  const suggestedRange = {
    min: Math.max(MIN_PLAYERS, maxMin, nonCitizens, minForMafiaMinority),
    max: Math.min(MAX_PLAYERS, Math.max(mafia * 4 + 2, nonCitizens + 4)),
  };

  return {
    playerCount, configuredRoles, counts, mafia, town, independent, killers, protectors, investigators,
    score, verdict, issues, suggestedRange,
  };
}

export function hasBlockingIssues(report: BalanceReport): boolean {
  return report.issues.some((i) => i.severity === 'error');
}
