import { eligibleVoters, canVote, voteWeight } from './day/voting';
import { validateAssignments, type AssignmentIssue } from './distribution';
import { allPlayers, getStatus } from './helpers';
import { currentStep } from './night/night';
import { optionsForStep } from './night/steps';
import type { Actor, Permission } from './permissions';
import { permissionsFor } from './permissions';
import type { ActionOption } from './roles/handler-types';
import { PRIMARY_ROLE_IDS } from './types';
import type {
  Accusation,
  FactionId,
  GameMode,
  GameState,
  Narration,
  NarrationCue,
  NightActionInput,
  NightStepId,
  Phase,
  PlayerId,
  PlayerState,
  PrivateMessage,
  PublicLogEntry,
  RoleId,
  RoleRuntimeState,
  StatusId,
  StatusInstance,
  TimerState,
  VoteResult,
  VoteTarget,
  WinResult,
} from './types';

/**
 * Per-viewer projections. This is the ONLY way game state leaves the server.
 * Each builder starts from nothing and copies in exactly what the viewer is
 * entitled to see — hidden data is never sent and then hidden in the UI.
 */

export interface PlayerPublicView {
  id: PlayerId;
  name: string;
  seat: number;
  alive: boolean;
  isHost: boolean;
  ready: boolean;
  voted: boolean;
  revealedRole?: RoleId;
  revealedFaction?: FactionId;
  deathRound?: number;
}

export interface PublicView {
  gameId: string;
  mode: GameMode;
  phase: Phase;
  round: number;
  status: 'active' | 'finished';
  paused: boolean;
  timer: TimerState;
  players: PlayerPublicView[];
  roleSetup: { roleId: RoleId; count: number }[] | null;
  loversEnabled: boolean;
  night: { stepId: NightStepId | 'all'; stepIndex: number; stepCount: number } | null;
  day: {
    accusations: Accusation[];
    accused: PlayerId[];
    defendantId: PlayerId | null;
    defenseQueue: PlayerId[];
    candidates: PlayerId[];
    ballot: number;
    votedCount: number;
    eligibleCount: number;
    liveVotes: Record<PlayerId, VoteTarget> | null;
    lastResult: VoteResult | null;
    awaitingModeratorTie: boolean;
  } | null;
  log: PublicLogEntry[];
  narration: Narration;
  win: WinResult | null;
  finalReveal: { playerId: PlayerId; role: RoleId | null; faction: FactionId | null; statuses: StatusId[]; linkedTo?: PlayerId }[] | null;
  pass: { purpose: 'reveal' | 'night' | 'vote'; holderId: PlayerId; index: number; total: number; revealed: boolean } | null;
  rules: {
    votingMode: 'secret' | 'public';
    allowAbstain: boolean;
    nightFlow: 'sequential' | 'simultaneous';
    revealOnDeath: 'none' | 'faction' | 'role';
    accusationEnabled: boolean;
    defenseEnabled: boolean;
    narratorEnabled: boolean;
    includeNames: boolean;
    useCustomClips: boolean;
    vibration: boolean;
    visualAlerts: boolean;
    soundAlerts: boolean;
  };
}

export interface PrivateView {
  playerId: PlayerId;
  name: string;
  role: RoleId | null;
  faction: FactionId | null;
  alive: boolean;
  statuses: StatusId[];
  loverId: PlayerId | null;
  teammates: { id: PlayerId; role: RoleId | null }[] | null;
  ready: boolean;
  night: {
    stepId: NightStepId | 'all';
    options: ActionOption[];
    submitted: boolean;
    myActions: NightActionInput[];
    mafiaVotes: { voterId: PlayerId; targetId: PlayerId | null }[] | null;
    victimHint: PlayerId | null | undefined;
  } | null;
  vote: { canVote: boolean; myVote: VoteTarget | null; weight: number } | null;
  accusation: { canAccuse: boolean; myAccusation: PlayerId | null } | null;
  inbox: PrivateMessage[];
  /** True when the player has something to do right now (drives notifications). */
  actionRequired: boolean;
  /** At game over: whether this player is among the winners. */
  won: boolean | null;
}

export interface AdminView {
  players: {
    id: PlayerId;
    name: string;
    seat: number;
    alive: boolean;
    role: RoleId | null;
    faction: FactionId | null;
    statuses: StatusInstance[];
    runtime: RoleRuntimeState;
    deathCause?: string;
    deathRound?: number;
  }[];
  night: GameState['night'];
  votes: Record<PlayerId, VoteTarget> | null;
  inbox: GameState['inbox'];
  assignmentIssues: AssignmentIssue[];
  distribution: GameState['settings']['distribution'];
  pendingWin: WinResult | null;
}

export interface GameView {
  viewer: 'player' | 'device' | 'director' | 'moderator';
  permissions: Permission[];
  public: PublicView;
  me: PrivateView | null;
  /** Single-device: the private view of the player holding the phone, once revealed. */
  holder: PrivateView | null;
  admin: AdminView | null;
}

function setupVisible(state: GameState): boolean {
  return state.settings.announcements.revealRoleSetup;
}

function publicCue(state: GameState, c: NarrationCue): NarrationCue {
  // Without a public role setup, step narration must not name roles.
  if ((c.key === 'step_wake' || c.key === 'step_sleep') && !setupVisible(state)) return { ...c, step: 'all' };
  return c;
}

function roleSetup(state: GameState): PublicView['roleSetup'] {
  if (!setupVisible(state)) return null;
  const counts = new Map<RoleId, number>();
  for (const p of allPlayers(state)) if (p.role) counts.set(p.role, (counts.get(p.role) ?? 0) + 1);
  return PRIMARY_ROLE_IDS.filter((r) => counts.has(r)).map((roleId) => ({ roleId, count: counts.get(roleId)! }));
}

function playerPublic(state: GameState, p: PlayerState): PlayerPublicView {
  const out: PlayerPublicView = {
    id: p.id,
    name: p.name,
    seat: p.seat,
    alive: p.alive,
    isHost: state.hostPlayerId === p.id,
    ready: state.roleRevealReady.includes(p.id),
    voted: state.phase === 'VOTING' && state.day?.votes[p.id] !== undefined,
  };
  if (!p.alive) {
    out.deathRound = p.deathRound;
    if (p.publiclyRevealed === 'role' && p.role) out.revealedRole = p.role;
    if ((p.publiclyRevealed === 'role' || p.publiclyRevealed === 'faction') && p.faction) out.revealedFaction = p.faction;
  }
  return out;
}

export function buildPublicView(state: GameState): PublicView {
  const s = state.settings;
  const step = currentStep(state);
  const day = state.day;
  const finalReveal =
    state.phase === 'GAME_OVER' && s.announcements.endGameReveal === 'all'
      ? allPlayers(state).map((p) => ({
          playerId: p.id,
          role: p.role,
          faction: p.faction,
          statuses: p.statuses.filter((st) => st.id === 'lover').map((st) => st.id),
          linkedTo: getStatus(p, 'lover')?.linkedTo,
        }))
      : null;
  return {
    gameId: state.gameId,
    mode: state.mode,
    phase: state.phase,
    round: state.round,
    status: state.status,
    paused: state.paused,
    timer: { ...state.timer },
    players: allPlayers(state).map((p) => playerPublic(state, p)),
    roleSetup: roleSetup(state),
    loversEnabled: s.lovers.enabled,
    night:
      state.phase === 'NIGHT' && state.night && step
        ? setupVisible(state)
          ? { stepId: step.id, stepIndex: state.night.stepIndex, stepCount: state.night.steps.length }
          : { stepId: 'all', stepIndex: 0, stepCount: 1 }
        : null,
    day: day
      ? {
          accusations: day.accusations.map((a) => ({ ...a })),
          accused: [...day.accused],
          defendantId: state.phase === 'DEFENSE' ? (day.defenseQueue[day.defenseIndex] ?? null) : null,
          defenseQueue: [...day.defenseQueue],
          candidates: [...day.candidates],
          ballot: day.ballot,
          votedCount: Object.keys(day.votes).length,
          eligibleCount: eligibleVoters(state).length,
          liveVotes: s.voting.mode === 'public' && state.phase === 'VOTING' ? { ...day.votes } : null,
          lastResult: day.lastResult ? structuredClone(day.lastResult) : null,
          awaitingModeratorTie: day.awaitingModeratorTie,
        }
      : null,
    log: structuredClone(state.log),
    narration: { seq: state.narration.seq, cues: state.narration.cues.map((c) => publicCue(state, c)) },
    // Without an end-game reveal only the outcome is public; each player
    // learns whether they personally won through their private view.
    win: state.win
      ? s.announcements.endGameReveal === 'all'
        ? structuredClone(state.win)
        : { endedBy: state.win.endedBy, winningFaction: state.win.winningFaction, winners: [], reasons: {} }
      : null,
    finalReveal,
    pass: state.pass
      ? {
          purpose: state.pass.purpose,
          holderId: state.pass.queue[state.pass.index],
          index: state.pass.index,
          total: state.pass.queue.length,
          revealed: state.pass.revealed,
        }
      : null,
    rules: {
      votingMode: s.voting.mode,
      allowAbstain: s.voting.allowAbstain,
      nightFlow: state.mode === 'single_device' ? 'simultaneous' : s.night.flow,
      revealOnDeath: s.announcements.revealOnDeath,
      accusationEnabled: s.day.accusationEnabled,
      defenseEnabled: s.day.defenseEnabled,
      narratorEnabled: s.audio.narratorEnabled,
      includeNames: s.audio.includeNames,
      useCustomClips: s.audio.useCustomClips,
      vibration: s.notifications.vibration,
      visualAlerts: s.notifications.visual,
      soundAlerts: s.notifications.sound,
    },
  };
}

/** Current mafia consensus without randomness (null when undecided). */
function provisionalMafiaTarget(state: GameState): PlayerId | null {
  const votes = state.night?.mafiaVotes ?? {};
  const tally = new Map<PlayerId, number>();
  for (const t of Object.values(votes)) if (t) tally.set(t, (tally.get(t) ?? 0) + 1);
  if (tally.size === 0) return null;
  const max = Math.max(...tally.values());
  const leaders = [...tally.entries()].filter(([, v]) => v === max);
  return leaders.length === 1 ? leaders[0][0] : null;
}

export function buildPrivateView(state: GameState, playerId: PlayerId): PrivateView | null {
  const p = state.players[playerId];
  if (!p) return null;
  const s = state.settings;
  const lover = getStatus(p, 'lover');
  const loverId = lover?.linkedTo && s.lovers.knowEachOther ? lover.linkedTo : null;

  const teammates =
    p.faction === 'mafia' && s.roleRules.mafia.knowTeammates
      ? allPlayers(state)
          .filter((o) => o.id !== p.id && o.faction === 'mafia')
          .map((o) => ({ id: o.id, role: o.role }))
      : null;

  let night: PrivateView['night'] = null;
  const step = currentStep(state);
  const isHolder = state.mode !== 'single_device' || (state.pass?.purpose === 'night' && state.pass.queue[state.pass.index] === p.id);
  if (state.phase === 'NIGHT' && state.night && step && p.alive && step.actorIds.includes(p.id) && isHolder) {
    const submitted = (state.night.done[step.id] ?? []).includes(p.id);
    const options = optionsForStep(state, p, step.id);
    const inMafiaKill = options.some((o) => o.kind === 'mafia_kill');
    const myActions: NightActionInput[] = state.night.actions
      .filter((a) => a.actorId === p.id && a.step === step.id)
      .map((a) => ({ kind: a.kind, targetId: a.targetId }));
    night = {
      stepId: step.id,
      options,
      submitted,
      myActions,
      mafiaVotes:
        inMafiaKill && s.roleRules.mafia.knowTeammates
          ? Object.entries(state.night.mafiaVotes).map(([voterId, targetId]) => ({ voterId, targetId }))
          : null,
      victimHint: p.role === 'witch' && s.roleRules.witch.seesVictim ? provisionalMafiaTarget(state) : undefined,
    };
  }

  let vote: PrivateView['vote'] = null;
  if (state.phase === 'VOTING' && state.day) {
    const mine = state.day.votes[p.id];
    vote = { canVote: canVote(state, p) && mine === undefined, myVote: mine ?? null, weight: voteWeight(state, p) };
  }

  let accusation: PrivateView['accusation'] = null;
  if (state.phase === 'ACCUSATION' && state.day) {
    const mine = state.day.accusations.find((a) => a.accuserId === p.id);
    accusation = { canAccuse: p.alive, myAccusation: mine?.accusedId ?? null };
  }

  const ready = state.roleRevealReady.includes(p.id);
  const actionRequired =
    (state.phase === 'ROLE_REVEAL' && !ready) ||
    (night !== null && !night.submitted) ||
    (vote !== null && vote.canVote);

  return {
    playerId: p.id,
    name: p.name,
    role: p.role,
    faction: p.faction,
    alive: p.alive,
    statuses: p.statuses.filter((st) => st.id === 'lover' && s.lovers.knowEachOther).map((st) => st.id),
    loverId,
    teammates,
    ready,
    night,
    vote,
    accusation,
    inbox: structuredClone(state.inbox[p.id] ?? []),
    actionRequired,
    won: state.win ? state.win.winners.includes(p.id) : null,
  };
}

function buildAdminView(state: GameState): AdminView {
  return {
    players: allPlayers(state).map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      alive: p.alive,
      role: p.role,
      faction: p.faction,
      statuses: structuredClone(p.statuses),
      runtime: structuredClone(p.runtime),
      deathCause: p.deathCause,
      deathRound: p.deathRound,
    })),
    night: state.night ? structuredClone(state.night) : null,
    votes: state.day ? { ...state.day.votes } : null,
    inbox: structuredClone(state.inbox),
    assignmentIssues: state.phase === 'ROLE_DISTRIBUTION' ? validateAssignments(state) : [],
    distribution: state.settings.distribution,
    pendingWin: state.pendingWin ? structuredClone(state.pendingWin) : null,
  };
}

/** Builds the complete, authorised view for one viewer. */
export function buildView(state: GameState, actor: Actor): GameView {
  const perms = permissionsFor(state.mode, actor);
  const pub = buildPublicView(state);
  switch (actor.kind) {
    case 'player':
      return { viewer: 'player', permissions: [...perms], public: pub, me: buildPrivateView(state, actor.playerId), holder: null, admin: null };
    case 'device': {
      const holderId = state.pass?.revealed ? state.pass.queue[state.pass.index] : null;
      return {
        viewer: 'device',
        permissions: [...perms],
        public: pub,
        me: null,
        holder: holderId ? buildPrivateView(state, holderId) : null,
        admin: null,
      };
    }
    case 'director':
      return { viewer: 'director', permissions: [...perms], public: pub, me: null, holder: null, admin: null };
    case 'moderator':
      return {
        viewer: 'moderator',
        permissions: [...perms],
        public: pub,
        me: null,
        holder: null,
        admin: perms.has('admin.view_all') ? buildAdminView(state) : null,
      };
    case 'system':
      return { viewer: 'director', permissions: [], public: pub, me: null, holder: null, admin: null };
  }
}
