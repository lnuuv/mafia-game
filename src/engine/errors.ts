export const ENGINE_ERROR_CODES = [
  'INVALID_PHASE',
  'NOT_ALLOWED',
  'INVALID_TARGET',
  'ALREADY_SUBMITTED',
  'NOT_ALIVE',
  'NO_USES_LEFT',
  'INVALID_TRANSITION',
  'INVALID_CONFIG',
  'NOT_FOUND',
  'PAUSED',
  'INVALID_ACTION',
  'NOT_YOUR_TURN',
  'GAME_OVER',
] as const;
export type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number];

/**
 * A rule violation. Codes are stable and translated on the client
 * (messages `errors.<code>`), so never put user-facing text in `message`.
 */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: EngineErrorCode, message?: string, details?: Record<string, unknown>) {
    super(message ? `${code}: ${message}` : code);
    this.name = 'EngineError';
    this.code = code;
    this.details = details;
  }
}

export function assert(condition: unknown, code: EngineErrorCode, message?: string): asserts condition {
  if (!condition) throw new EngineError(code, message);
}
