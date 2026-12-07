import type { RoleHandler } from '../handler-types';
import { NO_NIGHT_ACTION } from '../handler-types';
import { singleTargetHandler } from './common';

/**
 * Mafia and Mafia Boss have no personal night action: they take part in the
 * collective mafia kill, which is offered to every kill participant during the
 * "mafia" night step (see night/steps.ts). The boss breaks ties (settings).
 */
export const mafiaHandler: RoleHandler = NO_NIGHT_ACTION;
export const mafiaBossHandler: RoleHandler = NO_NIGHT_ACTION;

/** Deceiver / Framer: makes a player look like mafia to investigations. */
export const deceiverHandler: RoleHandler = singleTargetHandler('frame', () => ({ allowSelf: false }));

/** Hypnotist: blocks another player's night ability (and optionally their next vote). */
export const hypnotistHandler: RoleHandler = singleTargetHandler('hypnotize', (state) => ({
  allowSelf: false,
  noRepeat: !state.settings.roleRules.hypnotist.canRepeatTarget,
}));
