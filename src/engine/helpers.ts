import { EngineError } from './errors';
import type { GameState, PlayerId, PlayerState, StatusId, StatusInstance } from './types';

export function getPlayer(state: GameState, id: PlayerId | null | undefined): PlayerState {
  const p = id ? state.players[id] : undefined;
  if (!p) throw new EngineError('NOT_FOUND', `player ${String(id)}`);
  return p;
}

export function allPlayers(state: GameState): PlayerState[] {
  return state.seatOrder.map((id) => state.players[id]).filter(Boolean);
}

export function alivePlayers(state: GameState): PlayerState[] {
  return allPlayers(state).filter((p) => p.alive);
}

export function aliveIds(state: GameState): PlayerId[] {
  return alivePlayers(state).map((p) => p.id);
}

export function hasStatus(p: PlayerState, id: StatusId): boolean {
  return p.statuses.some((s) => s.id === id);
}

export function getStatus(p: PlayerState, id: StatusId): StatusInstance | undefined {
  return p.statuses.find((s) => s.id === id);
}

export function addStatus(p: PlayerState, status: StatusInstance): void {
  // Statuses of the same id from the same source replace each other.
  p.statuses = p.statuses.filter((s) => !(s.id === status.id && s.sourceId === status.sourceId));
  p.statuses.push(status);
}

export function removeStatus(p: PlayerState, id: StatusId): void {
  p.statuses = p.statuses.filter((s) => s.id !== id);
}

export function loverPartner(state: GameState, p: PlayerState): PlayerState | null {
  const st = getStatus(p, 'lover');
  if (!st?.linkedTo) return null;
  return state.players[st.linkedTo] ?? null;
}

export function isMafiaFaction(p: PlayerState): boolean {
  return p.faction === 'mafia';
}

export function now(ms?: number): number {
  return ms ?? Date.now();
}
