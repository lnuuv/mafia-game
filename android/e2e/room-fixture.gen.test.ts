/** Builds room-fixture.json (used by bridge-e2e.mjs) from the real game engine. */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { buildView, defaultSettings } from '@/engine';
import { setup } from '@/engine/__tests__/helpers';
import type { RoomView } from '@/lib/room-types';

it('writes an in-game RoomView fixture from the real engine', () => {
  const s = setup(['mafia', 'doctor', 'detective', 'citizen', 'citizen'], { mode: 'auto_director' });
  const game = buildView(s.state, { kind: 'player', playerId: 'p4', isHost: false });
  const now = Date.now();
  const view: RoomView = {
    serverNow: now,
    room: {
      code: 'K7MP2Q', name: 'Test room', mode: 'auto_director', status: 'in_game', locked: true,
      allowJoinByCode: false, channel: 'e2e-channel', gameNumber: 1, settings: defaultSettings(),
      roleSetupHidden: true, balance: null, invitePath: null,
    },
    me: { memberId: 'p4', kind: 'player', name: 'P4', isHost: false, language: 'en', rejoinCode: 'ABCD-EFGH', canManage: false },
    members: s.ids.map((id, i) => ({ id, kind: 'player' as const, name: `P${i + 1}`, isHost: i === 0, seat: i, online: true })),
    game,
    gameVersion: 3,
  };
  const lobby: RoomView = { ...view, room: { ...view.room, status: 'lobby', locked: false }, game: null, gameVersion: null };
  writeFileSync(fileURLToPath(new URL('./room-fixture.json', import.meta.url)), JSON.stringify({ inGame: view, lobby }, null, 1) + '\n');
});
