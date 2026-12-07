import type { RoleHandler } from '../handler-types';
import { NO_NIGHT_ACTION } from '../handler-types';

/** Jester: no night action. Wins when eliminated by the day vote (win.ts). */
export const jesterHandler: RoleHandler = NO_NIGHT_ACTION;

/** Survivor: no night action. Wins by staying alive until the end (win.ts). */
export const survivorHandler: RoleHandler = NO_NIGHT_ACTION;
