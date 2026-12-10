'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { ActionOption, PlayerPublicView, PrivateView } from '@/engine';
import type { ActionKind } from '@/engine/types';
import { CardThumb, FactionBadge } from '../RoleCard';
import { cx, useConfirm } from '../ui';
import { useFactionName, useRoleName, useRoomCtx } from './context';
import { PlayerList } from './PlayerList';
import { Inbox, RoleDetails } from './Private';
import { ArrowForwardIcon, CardsIcon, ChatIcon, CoffinIcon, DaggerIcon, FlagIcon, HeartIcon, MoonIcon, ScalesIcon, SkullIcon, SunriseIcon, TownIcon, TrophyIcon } from '../icons';

/* ------------------------------------------------------------------ */
/* Role reveal                                                         */
/* ------------------------------------------------------------------ */

export function RevealStage({ me, onReady }: { me: PrivateView; onReady?: () => void }) {
  const t = useTranslations('game');
  const { pub, act, busy } = useRoomCtx();
  const readyCount = pub?.players.filter((p) => p.ready).length ?? 0;
  return (
    <div className="space-y-6">
      <RoleDetails me={me} />
      {me.ready ? (
        <p className="text-center text-muted">{t('readyDone')}</p>
      ) : (
        <button
          type="button"
          className="btn btn-gold w-full text-lg"
          disabled={busy}
          onClick={async () => {
            if (await act({ type: 'READY' })) onReady?.();
          }}
        >
          {t('ready')}
        </button>
      )}
      {pub && pub.mode !== 'single_device' && (
        <p className="text-center text-sm text-muted">{t('readyCount', { ready: readyCount, total: pub.players.length })}</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Night                                                               */
/* ------------------------------------------------------------------ */

function OptionPicker({
  option,
  value,
  onChange,
}: {
  option: ActionOption;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const t = useTranslations('game');
  const ta = useTranslations('actions');
  const { pub } = useRoomCtx();
  const targets = new Set(option.targets);
  const players = (pub?.players ?? []).filter((p) => p.alive || targets.has(p.id));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 flex w-full items-center justify-between gap-2">
        <span className="font-bold text-gold-light">{ta(option.kind)}</span>
        {option.usesLeft !== null && option.usesLeft !== undefined && (
          <span className={cx('chip', option.usesLeft === 0 && 'chip-muted')}>{option.usesLeft > 0 ? t('usesLeft', { n: option.usesLeft }) : t('noUses')}</span>
        )}
      </legend>
      {option.disabledReason ? (
        <p className="rounded-xl bg-white/5 p-3 text-sm text-muted">{option.disabledReason === 'no_uses' ? t('noUses') : t('abilityLost')}</p>
      ) : (
        <PlayerList
          players={players}
          selectable={(p) => targets.has(p.id)}
          selected={value}
          onSelect={(id) => onChange(value === id ? null : id)}
        />
      )}
    </fieldset>
  );
}

const POTIONS: ActionKind[] = ['witch_heal', 'witch_poison'];

/** A player's (or the pass-and-play holder's) night turn. */
export function NightActionForm({ me }: { me: PrivateView }) {
  const t = useTranslations('game');
  const tp = useTranslations('pass');
  const { act, busy, nameOf, pub, view } = useRoomCtx();
  const night = me.night!;
  // Choices belong to one night step; a new step starts with a clean slate.
  const stepKey = `${pub?.round ?? 0}:${night.stepId}`;
  const [picked, setPicked] = useState<{ key: string; choice: Partial<Record<ActionKind, string | null>> }>({ key: stepKey, choice: {} });
  const choice = picked.key === stepKey ? picked.choice : {};

  if (night.submitted) {
    return (
      <div className="space-y-4 py-8 text-center">
        <p className="text-5xl text-gold" aria-hidden>
          <MoonIcon />
        </p>
        <p className="text-xl font-semibold">{t('submitted')}</p>
        <Inbox me={me} round={pub?.round} />
        {pub?.mode === 'single_device' && (
          <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={() => act({ type: 'PASS_DONE' })}>
            {tp('hideAndPass')}
          </button>
        )}
      </div>
    );
  }

  const usable = night.options.filter((o) => !o.disabledReason);
  if (night.options.length === 0) {
    return (
      <div className="space-y-6 py-6 text-center">
        <p className="text-5xl text-gold" aria-hidden>
          <MoonIcon />
        </p>
        <p className="text-xl font-semibold">{tp('nothingTonight')}</p>
        <p className="text-sm text-muted">{tp('nothingHint')}</p>
        <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={() => act({ type: 'NIGHT_ACTION', actions: [] })}>
          {tp('continue')}
        </button>
      </div>
    );
  }

  const actions = night.options.map((o) => ({ kind: o.kind, targetId: o.disabledReason ? null : (choice[o.kind] ?? null) }));
  const anyChosen = actions.some((a) => a.targetId);
  return (
    <div className="space-y-5">
      <div className="text-center">
        <p className="chip pulse-ring mx-auto">{t('yourTurn')}</p>
      </div>
      {night.mafiaVotes && night.mafiaVotes.length > 0 && (
        <div className="rounded-xl border border-blood/40 bg-blood/10 p-3 text-sm">
          <p className="mb-1 font-bold text-blood-light">{t('mafiaVotes')}</p>
          <ul className="space-y-0.5">
            {night.mafiaVotes.map((v) => (
              <li key={v.voterId}>
                {nameOf(v.voterId)} <ArrowForwardIcon className="mx-0.5 text-muted" /> <strong>{v.targetId ? nameOf(v.targetId) : t('noTarget')}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {night.victimHint !== undefined && (
        <p className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-sm">
          {night.victimHint ? t('victimHint', { name: nameOf(night.victimHint) }) : t('noVictimYet')}
        </p>
      )}
      {night.options.map((o) => (
        <OptionPicker
          key={o.kind}
          option={o}
          value={choice[o.kind] ?? null}
          onChange={(v) => {
            const next = { ...choice, [o.kind]: v };
            // One potion per night (default): choosing one potion clears the other.
            if (v && POTIONS.includes(o.kind) && !view.room.settings.roleRules.witch.bothSameNight) {
              for (const k of POTIONS) if (k !== o.kind) next[k] = null;
            }
            setPicked({ key: stepKey, choice: next });
          }}
        />
      ))}
      <div className="sticky bottom-3 z-10 flex gap-2">
        <button type="button" className="btn btn-ghost flex-1 bg-coal/95" disabled={busy} onClick={() => act({ type: 'NIGHT_ACTION', actions: night.options.map((o) => ({ kind: o.kind, targetId: null })) })}>
          {t('skipAction')}
        </button>
        <button
          type="button"
          className="btn btn-gold flex-1"
          disabled={busy || !anyChosen || usable.length === 0}
          onClick={() => act({ type: 'NIGHT_ACTION', actions })}
        >
          {t('submit')}
        </button>
      </div>
    </div>
  );
}

export function NightSleep() {
  const t = useTranslations('game');
  const ts = useTranslations('steps');
  const { pub } = useRoomCtx();
  const step = pub?.night;
  return (
    <div className="night-veil -mx-4 flex min-h-[60dvh] flex-col items-center justify-center gap-4 rounded-3xl px-6 py-12 text-center">
      <p className="text-6xl text-gold/80" aria-hidden>
        <MoonIcon />
      </p>
      <p className="font-display text-3xl text-ink/90">{t('nightSleep')}</p>
      <p className="max-w-xs text-sm text-muted">{t('nightSleepHint')}</p>
      {step && (
        <p className="chip chip-muted mt-4">
          {step.stepId === 'all' ? t('nightStepHidden') : t('nightStep', { step: ts(step.stepId) })}
          {step.stepCount > 1 && ` · ${step.stepIndex + 1}/${step.stepCount}`}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Morning & announcements                                             */
/* ------------------------------------------------------------------ */

function RevealLine({ p }: { p: PlayerPublicView | undefined }) {
  const t = useTranslations('game');
  const roleName = useRoleName();
  const factionName = useFactionName();
  if (!p) return null;
  if (p.revealedRole) return <span className="text-sm text-muted">{t('wasRole', { role: roleName(p.revealedRole) })}</span>;
  if (p.revealedFaction) return <span className="text-sm text-muted">{t('wasFaction', { faction: factionName(p.revealedFaction) })}</span>;
  return null;
}

export function DeathCard({ playerId, cause }: { playerId: string; cause?: string }) {
  const { pub, nameOf } = useRoomCtx();
  const t = useTranslations('game');
  const p = pub?.players.find((x) => x.id === playerId);
  return (
    <li className="flex items-center gap-3 rounded-xl border border-blood/30 bg-blood/10 p-3">
      {p?.revealedRole ? <CardThumb card={p.revealedRole} className="w-12" /> : <span className="grid size-12 place-items-center text-3xl text-blood-light"><SkullIcon /></span>}
      <div className="min-w-0">
        <p className="text-lg font-bold">{nameOf(playerId)}</p>
        <RevealLine p={p} />
        {cause && t.has(`diedHow.${cause}`) && <p className="text-xs text-blood-light">{t(`diedHow.${cause}`)}</p>}
      </div>
      {p?.revealedFaction && <span className="ms-auto"><FactionBadge faction={p.revealedFaction} /></span>}
    </li>
  );
}

export function MorningStage() {
  const t = useTranslations('game');
  const { pub, me } = useRoomCtx();
  if (!pub) return null;
  const entry = [...pub.log].reverse().find((e) => e.type === 'night_deaths' && e.round === pub.round);
  const deaths = entry && entry.type === 'night_deaths' ? entry.deaths : [];
  const heartbreaks = pub.log.filter((e) => e.type === 'heartbreak' && e.round === pub.round);
  return (
    <div className="space-y-5">
      <div className="py-4 text-center">
        <p className="text-6xl text-gold" aria-hidden>
          <SunriseIcon />
        </p>
        <h2 className="mt-3 font-display text-2xl gold-text">{t('deathsTitle')}</h2>
      </div>
      {deaths.length === 0 ? (
        <p className="panel p-5 text-center text-lg">{t('noDeaths')}</p>
      ) : (
        <ul className="space-y-2">
          {deaths.map((d) => (
            <DeathCard key={d.playerId} playerId={d.playerId} cause={d.cause} />
          ))}
        </ul>
      )}
      {heartbreaks.length > 0 && deaths.length === 0 && (
        <ul className="space-y-2">
          {heartbreaks.map((h) => h.type === 'heartbreak' && <DeathCard key={h.playerId} playerId={h.playerId} cause="heartbreak" />)}
        </ul>
      )}
      {me && <Inbox me={me} round={pub.round} />}
    </div>
  );
}

export function DiscussionStage() {
  const t = useTranslations('phaseHints');
  const tg = useTranslations('game');
  const { pub, me } = useRoomCtx();
  if (!pub) return null;
  const alive = pub.players.filter((p) => p.alive);
  return (
    <div className="space-y-5">
      <p className="panel p-5 text-center text-lg leading-relaxed">
        <ChatIcon className="me-2 text-gold" />
        {t('DISCUSSION')}
      </p>
      <h3 className="text-sm font-bold text-muted">{tg('aliveCount', { n: alive.length })}</h3>
      <PlayerList players={pub.players} />
      {me && <Inbox me={me} round={pub.round} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Accusations & defense                                               */
/* ------------------------------------------------------------------ */

export function AccusationStage() {
  const t = useTranslations('game');
  const { pub, me, act, busy, can, nameOf, game, view } = useRoomCtx();
  if (!pub?.day) return null;
  const day = pub.day;
  const counts = new Map<string, number>();
  for (const a of day.accusations) counts.set(a.accusedId, (counts.get(a.accusedId) ?? 0) + 1);
  const mine = me?.accusation?.myAccusation ?? null;
  const asPlayer = game?.viewer === 'player' && me?.accusation?.canAccuse;
  const asNominator = !asPlayer && can('day.nominate');
  const nominated = new Set(day.accusations.filter((a) => a.accuserId === null).map((a) => a.accusedId));
  return (
    <div className="space-y-4">
      <p className="text-center text-sm text-muted">{t('threshold', { n: view.room.settings.day.accusationThreshold })}</p>
      {asPlayer && mine && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-gold/40 bg-gold/10 p-3">
          <span>{t('yourAccusation', { name: nameOf(mine) })}</span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ type: 'WITHDRAW_ACCUSATION' })}>
            {t('withdraw')}
          </button>
        </div>
      )}
      <PlayerList
        players={pub.players.filter((p) => p.alive)}
        selectable={(p) => (asPlayer ? p.id !== me?.playerId && !busy : asNominator ? !busy : false)}
        selected={asPlayer ? mine : null}
        onSelect={
          asPlayer
            ? (id) => act({ type: 'ACCUSE', targetId: id })
            : asNominator
              ? (id) => act({ type: 'NOMINATE', targetId: id })
              : undefined
        }
        extra={(p) => {
          const n = counts.get(p.id) ?? 0;
          const onTrial = day.accused.includes(p.id) || nominated.has(p.id);
          return (
            <span className="flex shrink-0 flex-col items-end gap-1">
              {n > 0 && <span className="chip chip-red">{t('accusedBy', { n })}</span>}
              {onTrial && (
                <span className="chip">
                  <ScalesIcon /> {t('onTrial')}
                </span>
              )}
            </span>
          );
        }}
      />
    </div>
  );
}

export function DefenseStage() {
  const t = useTranslations('game');
  const { pub, nameOf } = useRoomCtx();
  const locale = useLocale();
  if (!pub?.day) return null;
  const day = pub.day;
  const idx = day.defendantId ? day.defenseQueue.indexOf(day.defendantId) : -1;
  const rest = idx >= 0 ? day.defenseQueue.slice(idx + 1) : [];
  return (
    <div className="space-y-6 text-center">
      <p className="text-sm text-muted">{t('defendant')}</p>
      <div className="panel panel-strong mx-auto max-w-sm p-8">
        <p className="text-6xl text-gold" aria-hidden>
          <ScalesIcon />
        </p>
        <p className="mt-3 font-display text-4xl font-bold gold-text">{nameOf(day.defendantId)}</p>
      </div>
      {rest.length > 0 && (
        <p className="text-muted">{t('defenseQueue', { names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(rest.map(nameOf)) })}</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Voting                                                              */
/* ------------------------------------------------------------------ */

export function VoteForm({ me }: { me: PrivateView }) {
  const t = useTranslations('game');
  const { pub, act, busy, nameOf } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  if (!pub?.day || !me.vote) return null;
  const vote = me.vote;
  const candidates = new Set(pub.day.candidates);
  if (vote.myVote) {
    return (
      <p className="panel p-4 text-center">
        {vote.myVote === 'abstain' ? t('youAbstained') : t('youVoted', { name: nameOf(vote.myVote) })}
      </p>
    );
  }
  if (!vote.canVote) return <p className="panel p-4 text-center text-muted">{t('cannotVote')}</p>;
  return (
    <div className="space-y-3">
      {vote.weight > 1 && <p className="chip mx-auto">{t('voteWeight', { n: vote.weight })}</p>}
      <PlayerList
        players={pub.players.filter((p) => candidates.has(p.id))}
        selectable={(p) => p.id !== me.playerId && !busy}
        onSelect={async (id) => {
          if (await confirm(t('voteFor', { name: nameOf(id) }), { confirmLabel: t('vote') })) void act({ type: 'VOTE', targetId: id });
        }}
      />
      {pub.rules.allowAbstain && (
        <button type="button" className="btn btn-ghost w-full" disabled={busy} onClick={() => act({ type: 'VOTE', targetId: 'abstain' })}>
          {t('abstain')}
        </button>
      )}
      {dialog}
    </div>
  );
}

export function VotingStage({ showForm = true }: { showForm?: boolean }) {
  const t = useTranslations('game');
  const { pub, me, nameOf } = useRoomCtx();
  if (!pub?.day) return null;
  const day = pub.day;
  const live = day.liveVotes;
  const tally = new Map<string, number>();
  if (live) for (const target of Object.values(live)) if (target !== 'abstain') tally.set(target, (tally.get(target) ?? 0) + 1);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm text-muted">
        <span>{day.ballot > 1 ? t('ballot', { n: day.ballot }) : ''}</span>
        <span>{t('votedCount', { voted: day.votedCount, total: day.eligibleCount })}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
        <div className="h-full bg-gold transition-all" style={{ width: `${day.eligibleCount ? (day.votedCount / day.eligibleCount) * 100 : 0}%` }} />
      </div>
      {showForm && me && me.vote && <VoteForm me={me} />}
      {live && Object.keys(live).length > 0 && (
        <div className="panel p-4">
          <h3 className="mb-2 text-sm font-bold text-muted">{t('liveVotes')}</h3>
          <ul className="space-y-1 text-sm">
            {Object.entries(live).map(([voter, target]) => (
              <li key={voter}>
                {nameOf(voter)} <ArrowForwardIcon className="mx-0.5 text-muted" /> <strong>{target === 'abstain' ? t('abstain') : nameOf(target)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!showForm || !me?.vote ? (
        <PlayerList
          players={pub.players.filter((p) => day.candidates.includes(p.id))}
          extra={(p) => (live ? <span className="chip">{t('tallyVotes', { n: tally.get(p.id) ?? 0 })}</span> : null)}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Verdict                                                             */
/* ------------------------------------------------------------------ */

export function EliminationStage({ tieResolver }: { tieResolver?: React.ReactNode }) {
  const t = useTranslations('game');
  const { pub, nameOf } = useRoomCtx();
  const locale = useLocale();
  if (!pub?.day) return null;
  const r = pub.day.lastResult;
  const jester = pub.log.find((e) => e.type === 'jester_win' && e.round === pub.round);
  const heartbreaks = pub.log.filter((e) => e.type === 'heartbreak' && e.round === pub.round);
  return (
    <div className="space-y-5">
      {r?.eliminatedId ? (
        <div className="space-y-3 text-center">
          <p className="text-6xl text-blood-light" aria-hidden>
            <CoffinIcon />
          </p>
          <h2 className="font-display text-3xl font-bold gold-text">{t('eliminated', { name: nameOf(r.eliminatedId) })}</h2>
          <ul>
            <DeathCard playerId={r.eliminatedId} />
          </ul>
        </div>
      ) : (
        <div className="space-y-2 text-center">
          <p className="text-6xl text-gold" aria-hidden>
            <ScalesIcon />
          </p>
          <h2 className="font-display text-2xl font-bold gold-text">{t('noElimination')}</h2>
          {r && r.tie.length > 0 && (
            <p className="text-muted">{t('tie', { names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(r.tie.map(nameOf)) })}</p>
          )}
        </div>
      )}
      {r && (
        <div className="panel p-4">
          <p className="mb-2 text-sm font-bold text-gold-light">{t(`outcomes.${r.outcome}`)}</p>
          <ul className="space-y-1 text-sm">
            {r.tally.map((x) => (
              <li key={x.targetId} className="flex justify-between">
                <span>{nameOf(x.targetId)}</span>
                <span className="tabular-nums text-muted">{t('tallyVotes', { n: x.votes })}</span>
              </li>
            ))}
            {r.abstentions > 0 && <li className="text-muted">{t('abstentions', { n: r.abstentions })}</li>}
          </ul>
          {r.publicVotes && (
            <ul className="mt-3 space-y-0.5 border-t border-gold/10 pt-2 text-xs text-muted">
              {Object.entries(r.publicVotes).map(([voter, target]) => (
                <li key={voter}>
                  {nameOf(voter)} <ArrowForwardIcon className="mx-0.5" /> {target === 'abstain' ? t('abstain') : nameOf(target)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {jester && jester.type === 'jester_win' && <p className="panel border-dusk/50 p-4 text-center text-lg"><CardsIcon className="me-2 text-dusk" />{t('log.jester_win', { name: nameOf(jester.playerId) })}</p>}
      {heartbreaks.map((h) => h.type === 'heartbreak' && <p key={h.playerId} className="text-center text-pink-200"><HeartIcon className="me-1.5 text-pink-300" />{t('log.heartbreak', { name: nameOf(h.playerId) })}</p>)}
      {pub.day.awaitingModeratorTie && (tieResolver ?? <p className="panel p-4 text-center text-muted">{t('awaitingModerator')}</p>)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Game over                                                           */
/* ------------------------------------------------------------------ */

export function GameOverStage({ actions }: { actions?: React.ReactNode }) {
  const t = useTranslations('game');
  const tc = useTranslations('common');
  const tst = useTranslations('statuses');
  const { pub, me, nameOf } = useRoomCtx();
  const roleName = useRoleName();
  if (!pub?.win) return null;
  const win = pub.win;
  const color = win.endedBy === 'mafia' ? 'text-blood-light' : win.endedBy === 'jester' || win.endedBy === 'lovers' ? 'text-dusk' : 'gold-text';
  return (
    <div className="space-y-6">
      <div className="stagger space-y-3 py-6 text-center">
        {/* Icons draw with currentColor, which the gradient text style makes transparent. */}
        <p className={cx('text-6xl', color === 'gold-text' ? 'text-gold' : color)} aria-hidden>
          {win.endedBy === 'mafia' ? <DaggerIcon /> : win.endedBy === 'town' ? <TownIcon /> : win.endedBy === 'jester' ? <CardsIcon /> : win.endedBy === 'lovers' ? <HeartIcon /> : <FlagIcon />}
        </p>
        <h2 className={cx('font-display text-4xl font-extrabold', color)}>{t(`endedBy.${win.endedBy}`)}</h2>
        <p className="text-muted">{t(`endedByDesc.${win.endedBy}`)}</p>
        {me && me.won !== null && (
          <p className={cx('mx-auto inline-block rounded-full px-5 py-2 text-lg font-bold', me.won ? 'bg-gold/20 text-gold-light' : 'bg-white/5 text-muted')}>
            {me.won ? (
              <>
                <TrophyIcon className="me-1.5" /> {t('won')}
              </>
            ) : (
              t('lost')
            )}
          </p>
        )}
      </div>
      {win.winners.length > 0 && (
        <section className="panel p-4">
          <h3 className="mb-2 text-sm font-bold text-gold-light">{t('winnersTitle')}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {win.winners.map((id) => (
              <li key={id} className="chip">
                {nameOf(id)}
                {win.reasons[id] && win.reasons[id] !== 'faction' && <span className="text-muted">· {t(`winReason.${win.reasons[id]}`)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {pub.finalReveal && (
        <section>
          <h3 className="ornament mb-3 font-display">{t('finalReveal')}</h3>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {pub.finalReveal.map((r) => {
              const p = pub.players.find((x) => x.id === r.playerId);
              return (
                <li key={r.playerId} className="space-y-1 text-center">
                  {r.role && <CardThumb card={r.role} className={cx('w-full', !p?.alive && 'opacity-60')} />}
                  <p className="truncate text-sm font-semibold">
                    {nameOf(r.playerId)} {r.statuses.includes('lover') && <HeartIcon className="text-pink-300" title={tst('lover.name')} />}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {roleName(r.role)} {!p?.alive && <SkullIcon title={tc('dead')} />}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {actions}
    </div>
  );
}
