import 'server-only';
import { analyzeBalance, buildView, emptyRoleCounts, type GameState } from '@/engine';
import type { MemberView, RoomView } from '@/lib/room-types';
import { inviteToken, rejoinCode } from './crypto';
import { serverEnv } from './env';
import { tickIfDue } from './game-service';
import type { GameRow, MemberRow, RoomRow } from './repo';
import { activeInvitation, listMembers, loadGame } from './repo';
import { actorFor, canManageLobby } from './session';

const ONLINE_WINDOW_MS = 45_000;

/** Members who take part in games (their ids are engine player ids). */
export function playingMembers(room: RoomRow, members: MemberRow[]): MemberRow[] {
  const kind = room.mode === 'single_device' ? 'local' : 'player';
  return members.filter((m) => m.kind === kind).sort((a, b) => a.seat - b.seat);
}

/**
 * Builds the complete, viewer-specific room payload. Everything secret is
 * filtered by the engine's view builder for this exact member.
 */
export async function buildRoomView(room: RoomRow, member: MemberRow, opts: { tick?: boolean } = {}): Promise<RoomView> {
  const manage = canManageLobby(member);
  const [members, gameRow, invitation] = await Promise.all([
    listMembers(room.id),
    room.current_game_id ? loadGame(room.current_game_id) : Promise.resolve(null as GameRow | null),
    manage ? activeInvitation(room.id) : Promise.resolve(null),
  ]);

  let state: GameState | null = gameRow?.state ?? null;
  let version: number | null = gameRow?.version ?? null;
  if (gameRow && state && opts.tick !== false) {
    const ticked = await tickIfDue(room, gameRow.id, state);
    if (ticked?.changed) {
      state = ticked.state;
      version = ticked.version;
    }
  }

  const now = Date.now();
  const players = playingMembers(room, members);
  const hideSetup = !room.settings.announcements.revealRoleSetup && !manage;
  const settings = hideSetup ? { ...room.settings, roles: emptyRoleCounts(), factionOverrides: {} } : room.settings;
  const env = serverEnv();

  const memberViews: MemberView[] = members
    .filter((m) => m.kind !== 'local' || room.mode === 'single_device')
    .map((m) => ({
      id: m.id,
      kind: m.kind,
      name: m.display_name,
      isHost: m.is_host,
      seat: m.seat,
      online: m.kind === 'local' ? true : now - new Date(m.last_seen_at).getTime() < ONLINE_WINDOW_MS || m.id === member.id,
    }));

  return {
    serverNow: now,
    room: {
      code: room.code,
      name: room.name,
      mode: room.mode,
      // The commit that finishes a game also finishes the room; reflect it immediately.
      status: room.status === 'in_game' && state?.status === 'finished' ? 'finished' : room.status,
      locked: room.locked,
      allowJoinByCode: room.allow_join_by_code,
      channel: room.channel_id,
      gameNumber: room.game_count,
      settings,
      roleSetupHidden: hideSetup,
      balance: manage && room.status !== 'in_game' ? analyzeBalance(room.settings, players.length) : null,
      invitePath: invitation ? `/j/${inviteToken(env.signingSecret, invitation.id)}` : null,
    },
    me: {
      memberId: member.id,
      kind: member.kind,
      name: member.display_name,
      isHost: member.is_host,
      language: member.language,
      rejoinCode: rejoinCode(env.signingSecret, member.id),
      canManage: manage,
    },
    members: memberViews,
    game: state ? buildView(state, actorFor(room, member)) : null,
    gameVersion: version,
  };
}
