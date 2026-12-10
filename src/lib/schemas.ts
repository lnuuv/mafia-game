import { z } from 'zod';
import { ACTION_KINDS, FACTION_IDS, GAME_MODES, NIGHT_STEP_IDS, PRIMARY_ROLE_IDS } from '@/engine/types';
import { MAX_PLAYERS, MIN_PLAYERS } from '@/engine/settings';

/** Validation schemas shared by the API routes (and usable on the client). */

export const languageSchema = z.enum(['ar', 'en']);
export const gameModeSchema = z.enum(GAME_MODES);
const roleIdSchema = z.enum(PRIMARY_ROLE_IDS);
const factionSchema = z.enum(FACTION_IDS);
const id = z.string().min(1).max(64);

/** Display names: 1–24 visible characters, no control characters. */
export const displayNameSchema = z
  .string()
  .transform((s) => s.normalize('NFC').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(24));

export const roomNameSchema = z
  .string()
  .transform((s) => s.normalize('NFC').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(60));

export const roomCodeSchema = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z2-9]{6}$/));

const timer = z.number().int().min(5).max(3600).nullable();

export const settingsSchema = z.object({
  version: z.literal(1),
  preset: z.enum(['classic', 'beginner', 'advanced', 'chaos', 'custom']),
  maxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
  roles: z.record(roleIdSchema, z.number().int().min(0).max(MAX_PLAYERS)),
  autoFillCitizens: z.boolean(),
  distribution: z.enum(['random', 'manual', 'mixed']),
  factionOverrides: z.partialRecord(roleIdSchema, factionSchema),
  lovers: z.object({
    enabled: z.boolean(),
    dieTogether: z.boolean(),
    knowEachOther: z.boolean(),
    allowCrossFaction: z.boolean(),
    sharedVictory: z.boolean(),
    winIfLastTwo: z.boolean(),
  }),
  timers: z.object({
    roleReveal: timer,
    nightStep: timer,
    night: timer,
    morning: timer,
    discussion: timer,
    accusation: timer,
    defense: timer,
    voting: timer,
    elimination: timer,
  }),
  night: z.object({
    flow: z.enum(['sequential', 'simultaneous']),
    order: z.array(z.enum(NIGHT_STEP_IDS)).min(1).max(NIGHT_STEP_IDS.length),
    fakeStepSeconds: z.number().int().min(3).max(60),
    investigationTiming: z.enum(['immediate', 'morning']),
  }),
  day: z.object({
    accusationEnabled: z.boolean(),
    defenseEnabled: z.boolean(),
    accusationThreshold: z.number().int().min(1).max(10),
    noAccusation: z.enum(['skip_to_night', 'vote_all']),
  }),
  voting: z.object({
    mode: z.enum(['secret', 'public']),
    tieBehavior: z.enum(['no_elimination', 'revote', 'defense_again', 'moderator', 'random']),
    allowAbstain: z.boolean(),
    rule: z.enum(['plurality', 'majority']),
    maxRevotes: z.number().int().min(0).max(3),
    deadCanVote: z.boolean(),
  }),
  announcements: z.object({
    revealOnDeath: z.enum(['none', 'faction', 'role']),
    announceCause: z.boolean(),
    revealRoleSetup: z.boolean(),
    endGameReveal: z.enum(['all', 'none']),
    notifySaved: z.boolean(),
  }),
  roleRules: z.object({
    mafia: z.object({
      killParticipants: z.enum(['all_mafia_faction', 'core_only']),
      knowTeammates: z.boolean(),
      tieBreak: z.enum(['boss', 'random', 'no_kill']),
    }),
    detective: z.object({ resultMode: z.enum(['faction', 'role']), bossAppearsInnocent: z.boolean() }),
    doctor: z.object({ canSelfHeal: z.boolean(), selfHealLimit: z.number().int().min(0).max(10), canRepeatTarget: z.boolean() }),
    guard: z.object({ canSelfProtect: z.boolean(), canRepeatTarget: z.boolean(), blocksPoison: z.boolean() }),
    witch: z.object({
      healUses: z.number().int().min(0).max(5),
      poisonUses: z.number().int().min(0).max(5),
      bothSameNight: z.boolean(),
      canSelfHeal: z.boolean(),
      seesVictim: z.boolean(),
    }),
    sniper: z.object({ shots: z.number().int().min(0).max(5), bypassesProtection: z.boolean() }),
    avenger: z.object({ uses: z.number().int().min(0).max(5), guiltPenalty: z.enum(['none', 'lose_ability', 'die']) }),
    spy: z.object({ mode: z.enum(['tracker', 'mafia_target', 'role_peek']) }),
    deceiver: z.object({ frameDuration: z.enum(['night', 'permanent']) }),
    hypnotist: z.object({ blocksVoteNextDay: z.boolean(), notifyTarget: z.boolean(), canRepeatTarget: z.boolean() }),
    mayor: z.object({ voteWeight: z.number().int().min(1).max(5) }),
    jester: z.object({ endsGame: z.boolean() }),
    survivor: z.object({ mustBeAliveAtEnd: z.boolean() }),
  }),
  win: z.object({ mafiaWinsAtParity: z.boolean() }),
  notifications: z.object({ vibration: z.boolean(), visual: z.boolean(), sound: z.boolean() }),
  audio: z.object({ narratorEnabled: z.boolean(), includeNames: z.boolean(), useCustomClips: z.boolean() }),
});

export const createRoomSchema = z.object({
  mode: gameModeSchema,
  roomName: roomNameSchema,
  hostName: displayNameSchema.optional(),
  language: languageSchema.default('ar'),
});

export const joinRoomSchema = z.object({
  name: displayNameSchema,
  invite: z.string().min(10).max(64).optional(),
  language: languageSchema.default('ar'),
});

export const rejoinSchema = z.object({
  name: displayNameSchema,
  rejoinCode: z
    .string()
    .transform((s) => s.trim().toUpperCase())
    .pipe(z.string().regex(/^[A-Z2-9]{6}$/)),
});

const nightActionSchema = z.object({ kind: z.enum(ACTION_KINDS), targetId: id.nullable() });

/** Commands handled by the game engine. */
export const gameCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('TICK') }),
  z.object({ type: z.literal('PASS_REVEAL') }),
  z.object({ type: z.literal('PASS_DONE') }),
  z.object({ type: z.literal('READY') }),
  z.object({ type: z.literal('NIGHT_ACTION'), actions: z.array(nightActionSchema).max(3) }),
  z.object({ type: z.literal('ACCUSE'), targetId: id }),
  z.object({ type: z.literal('WITHDRAW_ACCUSATION') }),
  z.object({ type: z.literal('NOMINATE'), targetId: id }),
  z.object({ type: z.literal('VOTE'), targetId: z.union([id, z.literal('abstain')]) }),
  z.object({ type: z.literal('ADVANCE') }),
  z.object({ type: z.literal('PAUSE') }),
  z.object({ type: z.literal('RESUME') }),
  z.object({ type: z.literal('END_GAME') }),
  z.object({ type: z.literal('MOD_ASSIGN_ROLE'), playerId: id, roleId: roleIdSchema.nullable() }),
  z.object({ type: z.literal('MOD_SET_FACTION'), playerId: id, faction: factionSchema }),
  z.object({ type: z.literal('MOD_RANDOMIZE') }),
  z.object({ type: z.literal('MOD_SET_LOVERS'), a: id.nullable(), b: id.nullable() }),
  z.object({ type: z.literal('MOD_CONFIRM_ROLES') }),
  z.object({ type: z.literal('MOD_KILL'), playerId: id }),
  z.object({ type: z.literal('MOD_REVIVE'), playerId: id }),
  z.object({ type: z.literal('MOD_RESOLVE_TIE'), playerId: id.nullable() }),
]);

/** Commands handled by the room (lobby) layer. */
export const roomCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('UPDATE_SETTINGS'), settings: settingsSchema }),
  z.object({ type: z.literal('APPLY_PRESET'), preset: z.enum(['classic', 'beginner', 'advanced', 'chaos', 'custom']) }),
  z.object({ type: z.literal('USE_RECOMMENDED_ROLES') }),
  z.object({ type: z.literal('SET_LOCK'), locked: z.boolean() }),
  z.object({ type: z.literal('SET_JOIN_BY_CODE'), allowed: z.boolean() }),
  z.object({ type: z.literal('RENAME_ROOM'), name: roomNameSchema }),
  z.object({ type: z.literal('KICK'), memberId: id }),
  z.object({ type: z.literal('ADD_LOCAL_PLAYER'), name: displayNameSchema }),
  z.object({ type: z.literal('REMOVE_LOCAL_PLAYER'), memberId: id }),
  z.object({ type: z.literal('START_GAME') }),
  z.object({ type: z.literal('REMATCH') }),
  z.object({ type: z.literal('BACK_TO_LOBBY') }),
  z.object({ type: z.literal('REGENERATE_INVITE') }),
  z.object({ type: z.literal('SET_LANGUAGE'), language: languageSchema }),
  z.object({ type: z.literal('LEAVE') }),
]);

export type RoomCommand = z.infer<typeof roomCommandSchema>;
export type GameCommandInput = z.infer<typeof gameCommandSchema>;

export const ROOM_COMMAND_TYPES: ReadonlySet<string> = new Set<string>(roomCommandSchema.options.map((o) => o.shape.type.value));
