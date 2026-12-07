import { EngineError } from '../../errors';
import type { RoleHandler } from '../handler-types';
import { NO_NIGHT_ACTION } from '../handler-types';
import { legalTargets, option, singleTargetHandler } from './common';

export const citizenHandler: RoleHandler = NO_NIGHT_ACTION;

/** Mayor: no night action; their vote weight is applied in voting.ts. */
export const mayorHandler: RoleHandler = NO_NIGHT_ACTION;

export const detectiveHandler: RoleHandler = singleTargetHandler('investigate', () => ({ allowSelf: false }));

export const spyHandler: RoleHandler = singleTargetHandler('spy', () => ({ allowSelf: false }));

export const doctorHandler: RoleHandler = singleTargetHandler('heal', (state) => {
  const r = state.settings.roleRules.doctor;
  return { allowSelf: r.canSelfHeal, selfLimit: r.selfHealLimit, noRepeat: !r.canRepeatTarget };
});

export const guardHandler: RoleHandler = singleTargetHandler('guard', (state) => {
  const r = state.settings.roleRules.guard;
  return { allowSelf: r.canSelfProtect, noRepeat: !r.canRepeatTarget };
});

export const sniperHandler: RoleHandler = singleTargetHandler('snipe', () => ({ allowSelf: false }));

export const avengerHandler: RoleHandler = singleTargetHandler('vigilante_kill', () => ({ allowSelf: false }));

/** Witch: one heal potion and one poison potion (configurable uses). */
export const witchHandler: RoleHandler = {
  nightOptions(state, player) {
    const r = state.settings.roleRules.witch;
    return [
      option(player, 'witch_heal', legalTargets(state, player, 'witch_heal', { allowSelf: r.canSelfHeal })),
      option(player, 'witch_poison', legalTargets(state, player, 'witch_poison', { allowSelf: false })),
    ];
  },
  validateNight(state, _player, inputs) {
    const used = inputs.filter((i) => i.targetId !== null);
    if (used.length > 1 && !state.settings.roleRules.witch.bothSameNight) {
      throw new EngineError('INVALID_ACTION', 'witch cannot use both potions in one night');
    }
  },
};
