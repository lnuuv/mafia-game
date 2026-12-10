'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { alertTurn } from '@/client/feedback';
import { Countdown, cx } from '../ui';
import { useRoomCtx } from './context';
import { FlowControls } from './FlowControls';
import { GameHeader } from './GameHeader';
import { PlayerList } from './PlayerList';
import { Inbox, MyCardSheet } from './Private';
import {
  AccusationStage,
  DefenseStage,
  DiscussionStage,
  EliminationStage,
  GameOverStage,
  MorningStage,
  NightActionForm,
  NightSleep,
  RevealStage,
  VoteForm,
  VotingStage,
} from './Stages';
import { CheckIcon, ClipboardIcon, CloseIcon, HourglassIcon, MoonIcon, PhoneIcon, RepeatIcon, SkullIcon } from '../icons';

/** Buttons shown at the end of a game. */
export function EndActions() {
  const { view, act, busy } = useRoomCtx();
  const t = useTranslations('lobby');
  const tc = useTranslations('common');
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      {view.me.canManage && (
        <>
          <button type="button" className="btn btn-gold flex-1" disabled={busy} onClick={() => act({ type: 'REMATCH' })}>
            <RepeatIcon /> {t('rematch')}
          </button>
          <button type="button" className="btn btn-outline flex-1" disabled={busy} onClick={() => act({ type: 'BACK_TO_LOBBY' })}>
            {t('backToLobby')}
          </button>
        </>
      )}
      <Link href="/" className="btn btn-ghost flex-1">
        {tc('home')}
      </Link>
    </div>
  );
}

/** Vibrates / chimes when the viewer gets something to do. */
function useTurnAlert(required: boolean) {
  const { pub } = useRoomCtx();
  const prev = useRef(required);
  useEffect(() => {
    if (required && !prev.current && pub) alertTurn({ vibration: pub.rules.vibration, visual: pub.rules.visualAlerts, sound: pub.rules.soundAlerts });
    prev.current = required;
  }, [required, pub]);
}

function Shell({ children, onPeek }: { children: ReactNode; onPeek?: () => void }) {
  const { error, clearError } = useRoomCtx();
  const te = useTranslations('errors');
  const tc = useTranslations('common');
  return (
    <div className="min-h-dvh pb-24">
      <GameHeader onPeek={onPeek} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-5">{children}</main>
      {error && (
        <div role="alert" className="fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-blood/50 bg-coal/95 p-3 shadow-2xl">
          <span className="flex-1 text-sm text-blood-light">{te.has(error) ? te(error) : te('SERVER_ERROR')}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearError} aria-label={tc('close')}>
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  );
}

function PhaseHint() {
  const { pub } = useRoomCtx();
  const t = useTranslations('phaseHints');
  if (!pub || pub.phase === 'GAME_OVER' || pub.phase === 'LOBBY') return null;
  return <p className="text-center text-sm text-muted">{t(pub.phase)}</p>;
}

/* ------------------------------------------------------------------ */
/* A player on their own phone (modes 2, 3, 4)                          */
/* ------------------------------------------------------------------ */

export function PlayerGame() {
  const { pub, me } = useRoomCtx();
  const t = useTranslations('game');
  const [peek, setPeek] = useState(false);
  useTurnAlert(me?.actionRequired ?? false);
  if (!pub) return null;

  let body: ReactNode;
  switch (pub.phase) {
    case 'ROLE_DISTRIBUTION':
      body = <Waiting icon={<ClipboardIcon />} />;
      break;
    case 'ROLE_REVEAL':
      body = me ? <RevealStage me={me} /> : <Waiting icon={<HourglassIcon />} />;
      break;
    case 'NIGHT':
      body = me?.night ? <NightActionForm me={me} /> : <NightSleep />;
      break;
    case 'MORNING':
      body = <MorningStage />;
      break;
    case 'DISCUSSION':
      body = <DiscussionStage />;
      break;
    case 'ACCUSATION':
      body = <AccusationStage />;
      break;
    case 'DEFENSE':
      body = <DefenseStage />;
      break;
    case 'VOTING':
      body = <VotingStage />;
      break;
    case 'ELIMINATION':
      body = <EliminationStage />;
      break;
    case 'GAME_OVER':
      body = <GameOverStage actions={<EndActions />} />;
      break;
    default:
      body = null;
  }

  return (
    <Shell onPeek={me && pub.phase !== 'ROLE_REVEAL' ? () => setPeek(true) : undefined}>
      {me && !me.alive && pub.status === 'active' && (
        <p className="rounded-xl border border-blood/40 bg-blood/10 p-3 text-center text-sm text-blood-light">
          <SkullIcon className="me-1.5" />
          {t('deadBanner')}
        </p>
      )}
      {!me && pub.status === 'active' && <p className="chip chip-muted mx-auto">{t('spectator')}</p>}
      {pub.phase !== 'NIGHT' && pub.phase !== 'ROLE_REVEAL' && <PhaseHint />}
      <div key={`${pub.phase}-${pub.round}`} className="fade-in">
        {body}
      </div>
      <FlowControls />
      <MyCardSheet me={me} open={peek} onClose={() => setPeek(false)} />
    </Shell>
  );
}

function Waiting({ icon }: { icon: ReactNode }) {
  const { pub } = useRoomCtx();
  const t = useTranslations('phaseHints');
  return (
    <div className="flex min-h-[50dvh] flex-col items-center justify-center gap-4 text-center">
      <p className="text-6xl text-gold" aria-hidden>
        {icon}
      </p>
      {pub && pub.phase !== 'LOBBY' && pub.phase !== 'GAME_OVER' && <p className="text-lg text-muted">{t(pub.phase)}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mode 1: one shared phone (pass-and-play)                             */
/* ------------------------------------------------------------------ */

function PassScreen() {
  const { pub, act, busy, nameOf } = useRoomCtx();
  const t = useTranslations('pass');
  if (!pub?.pass) return null;
  const holder = pub.pass.holderId;
  return (
    <div className="flex min-h-[65dvh] flex-col items-center justify-center gap-6 text-center">
      <p className="text-sm text-muted">{t('progress', { index: pub.pass.index + 1, total: pub.pass.total })}</p>
      <p className="text-6xl text-gold" aria-hidden>
        <PhoneIcon />
      </p>
      <div>
        <p className="text-muted">{t('passTo')}</p>
        <p className="mt-1 font-display text-5xl font-bold gold-text">{nameOf(holder)}</p>
      </div>
      <p className="max-w-xs text-sm text-muted">{t('privacy')}</p>
      <button type="button" className="btn btn-gold w-full max-w-xs text-lg" disabled={busy} onClick={() => act({ type: 'PASS_REVEAL' })}>
        {t('iAm', { name: nameOf(holder) })}
      </button>
    </div>
  );
}

export function DeviceGame() {
  const { pub, me, act, busy } = useRoomCtx();
  const t = useTranslations('pass');
  if (!pub) return null;
  const pass = pub.pass;

  let body: ReactNode;
  if (pass && !pass.revealed) {
    body = <PassScreen />;
  } else if (pass && me) {
    if (pass.purpose === 'reveal') body = <RevealStage me={me} />;
    else if (pass.purpose === 'night')
      body = (
        <div className="space-y-4">
          {/* Results that arrived since this player's last turn (the phone is private now). */}
          {!me.night?.submitted && <Inbox me={me} round={pub.round - 1} />}
          {me.night ? (
            <NightActionForm me={me} />
          ) : (
            <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={() => act({ type: 'NIGHT_ACTION', actions: [] })}>
              {t('hideAndPass')}
            </button>
          )}
        </div>
      );
    else
      body = (
        <div className="space-y-4">
          <h2 className="text-center font-display text-2xl gold-text">{t('voteTitle')}</h2>
          <Inbox me={me} round={pub.round} />
          <VoteForm me={me} />
        </div>
      );
  } else {
    switch (pub.phase) {
      case 'NIGHT':
        body = <NightSleep />;
        break;
      case 'MORNING':
        body = <MorningStage />;
        break;
      case 'DISCUSSION':
        body = <DiscussionStage />;
        break;
      case 'ACCUSATION':
        body = <AccusationStage />;
        break;
      case 'DEFENSE':
        body = <DefenseStage />;
        break;
      case 'VOTING':
        body = <VotingStage showForm={false} />;
        break;
      case 'ELIMINATION':
        body = <EliminationStage />;
        break;
      case 'GAME_OVER':
        body = <GameOverStage actions={<EndActions />} />;
        break;
      default:
        body = <Waiting icon={<HourglassIcon />} />;
    }
  }
  const privateTurn = Boolean(pass?.revealed);
  return (
    <Shell>
      {!pass && <PhaseHint />}
      <div key={`${pub.phase}-${pass?.index ?? 'x'}-${pass?.revealed}`} className="fade-in">
        {body}
      </div>
      {!privateTurn && <FlowControls />}
    </Shell>
  );
}

/* ------------------------------------------------------------------ */
/* Mode 2: automatic director screen                                    */
/* ------------------------------------------------------------------ */

export function DirectorGame({ subtitles }: { subtitles: string[] }) {
  const { pub, offset } = useRoomCtx();
  const t = useTranslations('director');
  const tg = useTranslations('game');
  const ts = useTranslations('steps');
  if (!pub) return null;
  let body: ReactNode;
  switch (pub.phase) {
    case 'ROLE_REVEAL':
      body = (
        <div className="space-y-4 text-center">
          <p className="text-lg">{tg('readyCount', { ready: pub.players.filter((p) => p.ready).length, total: pub.players.length })}</p>
          <PlayerList players={pub.players} columns={3} extra={(p) => (p.ready ? <CheckIcon className="text-moss" title={tg('readyDone')} /> : null)} />
        </div>
      );
      break;
    case 'NIGHT':
      body = (
        <div className="night-veil flex min-h-[40dvh] flex-col items-center justify-center gap-4 rounded-3xl p-8 text-center">
          <p className="text-7xl text-gold/80" aria-hidden>
            <MoonIcon />
          </p>
          {pub.night && <p className="font-display text-3xl">{pub.night.stepId === 'all' ? tg('nightStepHidden') : ts(pub.night.stepId)}</p>}
        </div>
      );
      break;
    case 'MORNING':
      body = <MorningStage />;
      break;
    case 'DISCUSSION':
      body = <PlayerList players={pub.players} columns={3} />;
      break;
    case 'ACCUSATION':
      body = <AccusationStage />;
      break;
    case 'DEFENSE':
      body = <DefenseStage />;
      break;
    case 'VOTING':
      body = <VotingStage showForm={false} />;
      break;
    case 'ELIMINATION':
      body = <EliminationStage />;
      break;
    case 'GAME_OVER':
      body = <GameOverStage actions={<EndActions />} />;
      break;
    default:
      body = null;
  }
  return (
    <Shell>
      <section className="panel panel-strong flex flex-col items-center gap-4 p-6 text-center">
        <Countdown
          large
          endsAt={pub.timer.endsAt}
          durationMs={pub.timer.durationMs}
          offset={offset}
          paused={pub.paused}
          pausedRemainingMs={pub.timer.pausedRemainingMs}
        />
        <div aria-live="polite" className="min-h-12 space-y-1">
          <p className="text-xs uppercase tracking-widest text-muted">{t('narration')}</p>
          {subtitles.map((line, i) => (
            <p key={i} className={cx('font-display text-xl leading-snug', i === subtitles.length - 1 ? 'text-ink' : 'text-muted')}>
              {line}
            </p>
          ))}
        </div>
      </section>
      <div key={`${pub.phase}-${pub.round}`} className="fade-in">
        {body}
      </div>
      <FlowControls />
    </Shell>
  );
}
