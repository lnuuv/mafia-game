import type { BalanceReport, GameMode, GameSettings, GameView } from '@/engine';

/** Shapes returned by the room API (shared by server and client). */

export type MemberKind = 'player' | 'local' | 'device' | 'director' | 'moderator';
export type RoomStatus = 'lobby' | 'in_game' | 'finished' | 'closed';

export interface MemberView {
  id: string;
  kind: MemberKind;
  name: string;
  isHost: boolean;
  seat: number;
  online: boolean;
}

export interface RoomInfo {
  code: string;
  name: string;
  mode: GameMode;
  status: RoomStatus;
  locked: boolean;
  allowJoinByCode: boolean;
  /** Random realtime channel id; the channel carries no game data. */
  channel: string;
  gameNumber: number;
  settings: GameSettings;
  /** True when role counts are hidden from this viewer. */
  roleSetupHidden: boolean;
  balance: BalanceReport | null;
  /** Invitation path (`/j/<token>`), only for members who manage the room. */
  invitePath: string | null;
}

export interface MeInfo {
  memberId: string;
  kind: MemberKind;
  name: string;
  isHost: boolean;
  language: 'ar' | 'en';
  /** Lets the player move to another browser/phone. */
  rejoinCode: string;
  canManage: boolean;
}

export interface RoomView {
  serverNow: number;
  room: RoomInfo;
  me: MeInfo;
  members: MemberView[];
  game: GameView | null;
  gameVersion: number | null;
}

export interface ApiErrorBody {
  error: { code: string; details?: Record<string, unknown> };
}
