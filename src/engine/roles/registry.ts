import type { GameSettings } from '../settings';
import type { ActionKind, CardId, FactionId, NightStepId, RoleId } from '../types';
import type { RoleHandler } from './handler-types';
import { jesterHandler, survivorHandler } from './handlers/independent';
import { deceiverHandler, hypnotistHandler, mafiaBossHandler, mafiaHandler } from './handlers/mafia';
import {
  avengerHandler,
  citizenHandler,
  detectiveHandler,
  doctorHandler,
  guardHandler,
  mayorHandler,
  sniperHandler,
  spyHandler,
  witchHandler,
} from './handlers/town';

export type RoleTag = 'killer' | 'protector' | 'investigator' | 'support' | 'voting' | 'independent' | 'vanilla';

export interface RoleDefinition {
  id: RoleId;
  /** Card artwork key (public/assets/cards/<card>.webp). */
  card: CardId;
  defaultFaction: FactionId;
  /** Factions this role may be moved to through configuration. */
  allowedFactions: FactionId[];
  /** Only one copy allowed per game. */
  unique: boolean;
  maxCount: number;
  /** Night step in which the role uses its own ability (null = none). */
  nightStep: NightStepId | null;
  actions: ActionKind[];
  /** Takes part in the mafia kill even when only "core" mafia kill. */
  coreMafia: boolean;
  /** Independent objective; 'faction' = wins with the player's faction. */
  winCondition: 'faction' | 'jester' | 'survivor';
  balance: {
    /** Positive helps the town, negative helps the mafia. */
    weight: number;
    tags: RoleTag[];
    minPlayers: number;
  };
  handler: RoleHandler;
}

const def = (d: RoleDefinition) => d;

export const ROLE_REGISTRY: Record<RoleId, RoleDefinition> = {
  mafia: def({
    id: 'mafia', card: 'mafia', defaultFaction: 'mafia', allowedFactions: ['mafia'], unique: false, maxCount: 8,
    nightStep: null, actions: ['mafia_kill'], coreMafia: true, winCondition: 'faction',
    balance: { weight: -6, tags: ['killer'], minPlayers: 4 }, handler: mafiaHandler,
  }),
  mafia_boss: def({
    id: 'mafia_boss', card: 'mafia_boss', defaultFaction: 'mafia', allowedFactions: ['mafia'], unique: true, maxCount: 1,
    nightStep: null, actions: ['mafia_kill'], coreMafia: true, winCondition: 'faction',
    balance: { weight: -8, tags: ['killer'], minPlayers: 6 }, handler: mafiaBossHandler,
  }),
  deceiver: def({
    id: 'deceiver', card: 'deceiver', defaultFaction: 'mafia', allowedFactions: ['mafia'], unique: true, maxCount: 1,
    nightStep: 'deceiver', actions: ['frame'], coreMafia: false, winCondition: 'faction',
    balance: { weight: -7, tags: ['support'], minPlayers: 7 }, handler: deceiverHandler,
  }),
  hypnotist: def({
    id: 'hypnotist', card: 'hypnotist', defaultFaction: 'mafia', allowedFactions: ['mafia', 'town'], unique: true, maxCount: 1,
    nightStep: 'hypnotist', actions: ['hypnotize'], coreMafia: false, winCondition: 'faction',
    balance: { weight: -7, tags: ['support'], minPlayers: 7 }, handler: hypnotistHandler,
  }),
  citizen: def({
    id: 'citizen', card: 'citizen', defaultFaction: 'town', allowedFactions: ['town'], unique: false, maxCount: 30,
    nightStep: null, actions: [], coreMafia: false, winCondition: 'faction',
    balance: { weight: 1, tags: ['vanilla'], minPlayers: 4 }, handler: citizenHandler,
  }),
  detective: def({
    id: 'detective', card: 'detective', defaultFaction: 'town', allowedFactions: ['town'], unique: true, maxCount: 1,
    nightStep: 'detective', actions: ['investigate'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 7, tags: ['investigator'], minPlayers: 4 }, handler: detectiveHandler,
  }),
  doctor: def({
    id: 'doctor', card: 'doctor', defaultFaction: 'town', allowedFactions: ['town'], unique: true, maxCount: 1,
    nightStep: 'doctor', actions: ['heal'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 4, tags: ['protector'], minPlayers: 4 }, handler: doctorHandler,
  }),
  guard: def({
    id: 'guard', card: 'guard', defaultFaction: 'town', allowedFactions: ['town'], unique: true, maxCount: 1,
    nightStep: 'guard', actions: ['guard'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 4, tags: ['protector'], minPlayers: 5 }, handler: guardHandler,
  }),
  witch: def({
    id: 'witch', card: 'witch', defaultFaction: 'town', allowedFactions: ['town'], unique: true, maxCount: 1,
    nightStep: 'witch', actions: ['witch_heal', 'witch_poison'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 5, tags: ['protector', 'killer'], minPlayers: 6 }, handler: witchHandler,
  }),
  sniper: def({
    id: 'sniper', card: 'sniper', defaultFaction: 'town', allowedFactions: ['town', 'mafia'], unique: true, maxCount: 1,
    nightStep: 'sniper', actions: ['snipe'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 4, tags: ['killer'], minPlayers: 6 }, handler: sniperHandler,
  }),
  avenger: def({
    id: 'avenger', card: 'avenger', defaultFaction: 'town', allowedFactions: ['town'], unique: true, maxCount: 1,
    nightStep: 'avenger', actions: ['vigilante_kill'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 3, tags: ['killer'], minPlayers: 6 }, handler: avengerHandler,
  }),
  spy: def({
    id: 'spy', card: 'spy', defaultFaction: 'town', allowedFactions: ['town', 'mafia'], unique: true, maxCount: 1,
    nightStep: 'spy', actions: ['spy'], coreMafia: false, winCondition: 'faction',
    balance: { weight: 4, tags: ['investigator'], minPlayers: 6 }, handler: spyHandler,
  }),
  mayor: def({
    id: 'mayor', card: 'mayor', defaultFaction: 'town', allowedFactions: ['town'], unique: true, maxCount: 1,
    nightStep: null, actions: [], coreMafia: false, winCondition: 'faction',
    balance: { weight: 3, tags: ['voting'], minPlayers: 5 }, handler: mayorHandler,
  }),
  jester: def({
    id: 'jester', card: 'jester', defaultFaction: 'independent', allowedFactions: ['independent'], unique: true, maxCount: 1,
    nightStep: null, actions: [], coreMafia: false, winCondition: 'jester',
    balance: { weight: -1, tags: ['independent'], minPlayers: 6 }, handler: jesterHandler,
  }),
  survivor: def({
    id: 'survivor', card: 'survivor', defaultFaction: 'independent', allowedFactions: ['independent'], unique: true, maxCount: 1,
    nightStep: null, actions: [], coreMafia: false, winCondition: 'survivor',
    balance: { weight: 0, tags: ['independent'], minPlayers: 6 }, handler: survivorHandler,
  }),
};

export function getRole(id: RoleId): RoleDefinition {
  return ROLE_REGISTRY[id];
}

/** Effective faction of a role in this game (default or configured override). */
export function factionForRole(role: RoleId, settings: GameSettings): FactionId {
  const override = settings.factionOverrides[role];
  const def = ROLE_REGISTRY[role];
  if (override && def.allowedFactions.includes(override)) return override;
  return def.defaultFaction;
}

/** Initial limited-use counters for a role. */
export function initialUses(role: RoleId, settings: GameSettings): Partial<Record<ActionKind, number>> {
  const r = settings.roleRules;
  switch (role) {
    case 'sniper':
      return { snipe: r.sniper.shots };
    case 'avenger':
      return { vigilante_kill: r.avenger.uses };
    case 'witch':
      return { witch_heal: r.witch.healUses, witch_poison: r.witch.poisonUses };
    default:
      return {};
  }
}
