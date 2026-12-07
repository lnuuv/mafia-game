import { describe, expect, it } from 'vitest';
import { applyPreset, PRESET_IDS } from '@/engine/presets';
import { defaultSettings } from '@/engine/settings';
import {
  createRoomSchema,
  displayNameSchema,
  gameCommandSchema,
  rejoinSchema,
  roomCodeSchema,
  roomCommandSchema,
  ROOM_COMMAND_TYPES,
} from '@/lib/schemas';

describe('input validation', () => {
  it('normalises room codes and rejects anything else', () => {
    expect(roomCodeSchema.parse(' k7mp2q ')).toBe('K7MP2Q');
    expect(roomCodeSchema.safeParse('K7MP2').success).toBe(false);
    expect(roomCodeSchema.safeParse('K7MP2Q1').success).toBe(false);
    expect(roomCodeSchema.safeParse("K7'--").success).toBe(false);
  });

  it('strips control and invisible characters from names', () => {
    expect(displayNameSchema.parse('  Sa\u0000ra\u200b  ')).toBe('Sara');
    expect(displayNameSchema.parse('أحمد   علي')).toBe('أحمد علي');
    expect(displayNameSchema.safeParse('\u202e\u200b ').success).toBe(false);
    expect(displayNameSchema.safeParse('x'.repeat(25)).success).toBe(false);
  });

  it('accepts the default settings and every preset', () => {
    expect(roomCommandSchema.safeParse({ type: 'UPDATE_SETTINGS', settings: defaultSettings() }).success).toBe(true);
    for (const id of PRESET_IDS) {
      if (id === 'custom') continue;
      const parsed = roomCommandSchema.safeParse({ type: 'UPDATE_SETTINGS', settings: applyPreset(defaultSettings(), id, 10) });
      expect(parsed.success, id).toBe(true);
    }
  });

  it('rejects out-of-range settings', () => {
    const bad = defaultSettings();
    bad.timers.discussion = 999_999;
    expect(roomCommandSchema.safeParse({ type: 'UPDATE_SETTINGS', settings: bad }).success).toBe(false);
  });

  it('rejects unknown commands and unknown modes', () => {
    expect(gameCommandSchema.safeParse({ type: 'REVEAL_ALL_ROLES' }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ type: 'MAKE_ME_HOST' }).success).toBe(false);
    expect(createRoomSchema.safeParse({ mode: 'god_mode', roomName: 'x' }).success).toBe(false);
  });

  it('keeps room and game command names disjoint', () => {
    for (const o of gameCommandSchema.options) expect(ROOM_COMMAND_TYPES.has(o.shape.type.value)).toBe(false);
  });

  it('limits night actions per submission', () => {
    const actions = Array.from({ length: 4 }, () => ({ kind: 'mafia_kill', targetId: 'p1' }));
    expect(gameCommandSchema.safeParse({ type: 'NIGHT_ACTION', actions }).success).toBe(false);
  });

  it('normalises rejoin codes', () => {
    expect(rejoinSchema.parse({ name: 'Sara', rejoinCode: ' ab3def ' }).rejoinCode).toBe('AB3DEF');
  });
});
