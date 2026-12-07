import type { GameMode, PlayerId } from './types';

/**
 * Who is issuing a command. Built by the server from the authenticated room
 * member — never from client-supplied data.
 */
export type Actor =
  | { kind: 'player'; playerId: PlayerId; isHost: boolean }
  /** Mode 1: the shared phone. Acts for whoever currently holds it. */
  | { kind: 'device' }
  /** Mode 2: automated director screen (not a player). */
  | { kind: 'director' }
  /** Mode 4: external human moderator with full administrative rights. */
  | { kind: 'moderator' }
  /** Server-side timer ticks. */
  | { kind: 'system' };

export type Permission =
  | 'play.self' // act as yourself (night action, accuse, vote, ready)
  | 'play.as_holder' // act for the current pass-and-play holder
  | 'flow.advance' // end the current phase/step early
  | 'flow.pause'
  | 'flow.end' // abort the game
  | 'day.nominate' // group nominations
  | 'admin.roles' // view/assign/change roles before the game starts
  | 'admin.view_all' // full role/faction/status overview
  | 'admin.life' // kill/revive (administrative resolution)
  | 'admin.tie'; // resolve ties

const DEVICE: Permission[] = ['play.as_holder', 'flow.advance', 'flow.pause', 'flow.end', 'day.nominate'];
const DIRECTOR: Permission[] = ['flow.advance', 'flow.pause', 'flow.end'];
const HOST: Permission[] = ['play.self', 'flow.advance', 'flow.pause', 'flow.end'];
const PLAYER: Permission[] = ['play.self'];
const MODERATOR: Permission[] = [
  'flow.advance', 'flow.pause', 'flow.end', 'day.nominate',
  'admin.roles', 'admin.view_all', 'admin.life', 'admin.tie',
];

/**
 * Permission matrix per mode. Note: the Mode 3 player-host only gets flow
 * controls — never any `admin.*` permission and never hidden information.
 */
export function permissionsFor(mode: GameMode, actor: Actor): ReadonlySet<Permission> {
  switch (actor.kind) {
    case 'device':
      return new Set(mode === 'single_device' ? DEVICE : []);
    case 'director':
      return new Set(mode === 'auto_director' ? DIRECTOR : []);
    case 'moderator':
      return new Set(mode === 'moderator' ? MODERATOR : []);
    case 'player':
      if (mode === 'single_device') return new Set();
      return new Set(mode === 'player_host' && actor.isHost ? HOST : PLAYER);
    case 'system':
      return new Set<Permission>(['flow.advance']);
  }
}

export function can(mode: GameMode, actor: Actor, permission: Permission): boolean {
  return permissionsFor(mode, actor).has(permission);
}
