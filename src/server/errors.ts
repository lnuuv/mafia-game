export const API_ERROR_CODES = [
  'ROOM_NOT_FOUND',
  'ROOM_LOCKED',
  'ROOM_FULL',
  'ROOM_IN_GAME',
  'NAME_TAKEN',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'RATE_LIMITED',
  'CONFLICT',
  'INVALID_INPUT',
  'NOT_CONFIGURED',
  'SERVER_ERROR',
  'INVITE_INVALID',
  'BALANCE_ERRORS',
  'TOO_FEW_PLAYERS',
  'TOO_MANY_PLAYERS',
  'REJOIN_FAILED',
  'FILE_TOO_LARGE',
  'UNSUPPORTED_FILE',
  'AUDIO_QUOTA',
  'STORAGE_FULL',
  'TTS_UNAVAILABLE',
  // Accounts and friends
  'NOT_SIGNED_IN',
  'EMAIL_TAKEN',
  'USERNAME_TAKEN',
  'INVALID_LOGIN',
  'WEAK_PASSWORD',
  'SAME_PASSWORD',
  'CODE_INVALID',
  'SIGNUP_CLOSED',
  'EMAIL_NOT_SENT',
  'ACCOUNT_INCOMPLETE',
  'FRIEND_NOT_FOUND',
  'CANNOT_ADD_SELF',
  'FRIEND_LIMIT',
  'NOT_FRIENDS',
  'INVITE_EXPIRED',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** An HTTP-level error with a stable, translatable code. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ApiErrorCode, status: number, details?: Record<string, unknown>) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
