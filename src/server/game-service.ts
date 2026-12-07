import 'server-only';
import { applyCommand, cryptoRng, timerExpired, type Actor, type GameCommand, type GameState } from '@/engine';
import { ApiError } from './errors';
import { signalRoom } from './realtime';
import type { RoomRow } from './repo';
import { audit, commitGameState, loadGame } from './repo';

const MAX_ATTEMPTS = 6;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CommandOutcome {
  state: GameState;
  version: number;
  changed: boolean;
}

/**
 * Applies a command to the authoritative game state with optimistic
 * concurrency: load → apply (pure engine) → commit only if nobody else
 * committed in between, otherwise retry with the fresh state.
 */
export async function runGameCommand(
  room: RoomRow,
  gameId: string,
  actor: Actor,
  cmd: GameCommand,
  auditMemberId?: string,
): Promise<CommandOutcome> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const row = await loadGame(gameId);
    const result = applyCommand(row.state, actor, cmd, { now: Date.now(), rng: cryptoRng() });
    if (!result.changed) return { state: row.state, version: row.version, changed: false };
    const version = await commitGameState(gameId, row.version, result.state, result.events);
    if (version !== null) {
      await signalRoom(room.channel_id, `${room.version}:${version}`);
      if (cmd.type.startsWith('MOD_') || cmd.type === 'END_GAME') {
        await audit(room.id, gameId, auditMemberId ?? null, cmd.type, { ...cmd });
      }
      return { state: result.state, version, changed: true };
    }
    await sleep(25 * (attempt + 1) + Math.floor(Math.random() * 40));
  }
  throw new ApiError('CONFLICT', 409);
}

/** True when the server should advance the game on its own (deadline passed). */
export function needsTick(state: GameState, now = Date.now()): boolean {
  if (state.status !== 'active' || state.paused) return false;
  if (timerExpired(state, now)) return true;
  const fakeEnd = state.night?.fakeEndsAt;
  return state.phase === 'NIGHT' && fakeEnd !== null && fakeEnd !== undefined && now >= fakeEnd;
}

/** Lazy, idempotent timer enforcement performed on reads. */
export async function tickIfDue(room: RoomRow, gameId: string, state: GameState): Promise<CommandOutcome | null> {
  if (!needsTick(state)) return null;
  try {
    return await runGameCommand(room, gameId, { kind: 'system' }, { type: 'TICK' });
  } catch (err) {
    console.warn('[tick] failed', err);
    return null;
  }
}
