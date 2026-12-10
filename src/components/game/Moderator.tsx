'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ROLE_REGISTRY, type AdminView } from '@/engine';
import type { StatusId } from '@/engine/types';
import { FACTION_IDS, PRIMARY_ROLE_IDS, type FactionId, type RoleId } from '@/engine/types';
import { CardThumb, FactionBadge } from '../RoleCard';
import { cx, useConfirm } from '../ui';
import { useRoleName, useRoomCtx } from './context';
import { FlowControls } from './FlowControls';
import { GameHeader } from './GameHeader';
import { useInboxText } from './Private';
import { EndActions } from './Screens';
import {
  AccusationStage,
  DefenseStage,
  DiscussionStage,
  EliminationStage,
  GameOverStage,
  MorningStage,
  VotingStage,
} from './Stages';
import { ArrowForwardIcon, CheckIcon, CloseIcon, DiceIcon, HeartIcon, PlayIcon, STATUS_ICONS, SkullIcon } from '../icons';

/* ------------------------------------------------------------------ */
/* Role assignment (ROLE_DISTRIBUTION)                                  */
/* ------------------------------------------------------------------ */

function StatusIcon({ id }: { id: StatusId }) {
  const Icon = STATUS_ICONS[id];
  return <Icon />;
}

function RoleAssignment({ admin }: { admin: AdminView }) {
  const t = useTranslations('moderator');
  const tf = useTranslations('factions');
  const roleName = useRoleName();
  const { act, busy, nameOf } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  const editable = admin.distribution !== 'random';
  const lovers = admin.players.flatMap((p) => p.statuses.filter((s) => s.id === 'lover').map(() => p.id));
  const [loverA, setLoverA] = useState<string>(lovers[0] ?? '');
  const [loverB, setLoverB] = useState<string>(lovers[1] ?? '');

  return (
    <div className="space-y-4">
      <div className="panel p-4">
        <h2 className="font-display text-xl gold-text">{t('assignTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{editable ? t('assignHint') : t('randomOnly')}</p>
      </div>
      {admin.assignmentIssues.length > 0 && (
        <ul className="space-y-1">
          {admin.assignmentIssues.map((i, idx) => (
            <li key={idx} className={cx('rounded-lg px-3 py-2 text-sm', i.severity === 'error' ? 'bg-blood/15 text-blood-light' : 'bg-gold/10 text-gold-light')}>
              {t(`issues.${i.code}`, { role: i.roleId ? roleName(i.roleId) : '' })}
            </li>
          ))}
        </ul>
      )}
      <ul className="space-y-2">
        {admin.players.map((p) => {
          const allowed: readonly FactionId[] = p.role ? ROLE_REGISTRY[p.role].allowedFactions : FACTION_IDS;
          return (
            <li key={p.id} className="panel flex flex-wrap items-center gap-3 p-3">
              {p.role ? <CardThumb card={p.role} className="w-10" /> : <span className="grid h-15 w-10 place-items-center rounded-md bg-white/5">?</span>}
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {p.name} {p.statuses.some((s) => s.id === 'lover') && <HeartIcon className="text-pink-300" />}
                </p>
                <FactionBadge faction={p.faction} />
              </div>
              {editable && (
                <div className="flex flex-wrap gap-2">
                  <select
                    className="input min-h-10 w-auto py-1.5 text-sm"
                    aria-label={t('role')}
                    value={p.role ?? ''}
                    disabled={busy}
                    onChange={(e) => act({ type: 'MOD_ASSIGN_ROLE', playerId: p.id, roleId: (e.target.value || null) as RoleId | null })}
                  >
                    <option value="">—</option>
                    {PRIMARY_ROLE_IDS.map((r) => (
                      <option key={r} value={r}>
                        {roleName(r)}
                      </option>
                    ))}
                  </select>
                  {p.role && allowed.length > 1 && (
                    <select
                      className="input min-h-10 w-auto py-1.5 text-sm"
                      aria-label={t('faction')}
                      value={p.faction ?? ''}
                      disabled={busy}
                      onChange={(e) => act({ type: 'MOD_SET_FACTION', playerId: p.id, faction: e.target.value as FactionId })}
                    >
                      {allowed.map((f) => (
                        <option key={f} value={f}>
                          {tf(f)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editable && (
        <div className="panel space-y-3 p-4">
          <p className="font-bold text-pink-200">
            <HeartIcon className="me-1.5" />
            {t('lovers')}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { v: loverA, set: setLoverA, label: t('loverA') },
              { v: loverB, set: setLoverB, label: t('loverB') },
            ].map(({ v, set, label }) => (
              <select key={label} className="input text-sm" aria-label={label} value={v} onChange={(e) => set(e.target.value)}>
                <option value="">{label}</option>
                {admin.players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={busy || !loverA || !loverB || loverA === loverB}
              onClick={() => act({ type: 'MOD_SET_LOVERS', a: loverA, b: loverB })}
            >
              <HeartIcon /> {t('setLovers')}
              {loverA && loverB ? `: ${nameOf(loverA)} + ${nameOf(loverB)}` : ''}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => {
                setLoverA('');
                setLoverB('');
                void act({ type: 'MOD_SET_LOVERS', a: null, b: null });
              }}
            >
              {t('noLovers')}
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className="btn btn-outline flex-1" disabled={busy} onClick={() => act({ type: 'MOD_RANDOMIZE' })}>
          <DiceIcon /> {t('randomize')}
        </button>
        <button
          type="button"
          className="btn btn-gold flex-1"
          disabled={busy || admin.assignmentIssues.some((i) => i.severity === 'error')}
          onClick={async () => {
            if (await confirm(t('confirmRolesConfirm'))) void act({ type: 'MOD_CONFIRM_ROLES' });
          }}
        >
          <CheckIcon /> {t('confirmRoles')}
        </button>
      </div>
      {dialog}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Live overview                                                        */
/* ------------------------------------------------------------------ */

function PlayersTable({ admin }: { admin: AdminView }) {
  const t = useTranslations('moderator');
  const ts = useTranslations('statuses');
  const ta = useTranslations('actions');
  const roleName = useRoleName();
  const { act, busy, pub } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  const active = pub?.status === 'active';
  return (
    <ul className="space-y-2">
      {admin.players.map((p) => (
        <li key={p.id} className={cx('panel flex items-center gap-3 p-3', !p.alive && 'opacity-60')}>
          {p.role && <CardThumb card={p.role} className="w-11" dim={!p.alive} />}
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">
              {!p.alive && <SkullIcon className="me-1 text-blood-light" />}
              {p.name} <span className="text-sm text-muted">· {roleName(p.role)}</span>
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <FactionBadge faction={p.faction} />
              {p.statuses.map((s, i) => (
                <span key={`${s.id}-${i}`} className="chip chip-muted" title={ts(`${s.id}.desc`)}>
                  <StatusIcon id={s.id} /> {ts(`${s.id}.name`)}
                </span>
              ))}
              {Object.entries(p.runtime.usesLeft).map(([k, v]) => (
                <span key={k} className="chip chip-muted">
                  {ta(k)}: {v}
                </span>
              ))}
              {p.runtime.abilityLost && <span className="chip chip-red">{t('abilityLost')}</span>}
            </div>
          </div>
          {active &&
            (p.alive ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm text-blood-light"
                disabled={busy}
                onClick={async () => {
                  if (await confirm(t('killConfirm', { name: p.name }), { danger: true, confirmLabel: t('kill') })) void act({ type: 'MOD_KILL', playerId: p.id });
                }}
              >
                {t('kill')}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={async () => {
                  if (await confirm(t('reviveConfirm', { name: p.name }), { confirmLabel: t('revive') })) void act({ type: 'MOD_REVIVE', playerId: p.id });
                }}
              >
                {t('revive')}
              </button>
            ))}
        </li>
      ))}
      {dialog}
    </ul>
  );
}

function NightPanel({ admin }: { admin: AdminView }) {
  const t = useTranslations('moderator');
  const ta = useTranslations('actions');
  const ts = useTranslations('steps');
  const { nameOf } = useRoomCtx();
  const night = admin.night;
  if (!night) return <p className="panel p-4 text-muted">{t('noActions')}</p>;
  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {night.steps.map((s, i) => {
          const done = night.done[s.id] ?? [];
          const waiting = s.actorIds.filter((id) => !done.includes(id));
          return (
            <li key={`${s.id}-${i}`} className={cx('panel p-3', i === night.stepIndex && 'panel-strong')}>
              <p className="font-bold">
                {i === night.stepIndex && <PlayIcon className="me-1 text-gold" />}
                {ts(s.id)} {s.fake && <span className="text-xs font-normal text-muted">{t('fakeStep')}</span>}
              </p>
              {s.actorIds.length > 0 && (
                <p className="text-sm text-muted">
                  {s.actorIds.map(nameOf).join('، ')}
                  {waiting.length > 0 && i >= night.stepIndex && ` · ${t('waitingFor')}: ${waiting.map(nameOf).join('، ')}`}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <section className="panel p-4">
        <h3 className="mb-2 text-sm font-bold text-gold-light">{t('nightActions')}</h3>
        {night.actions.length === 0 ? (
          <p className="text-sm text-muted">{t('noActions')}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {night.actions.map((a, i) => (
              <li key={i}>
                <strong>{nameOf(a.actorId)}</strong> · {ta(a.kind)} <ArrowForwardIcon className="mx-0.5 text-muted" /> {nameOf(a.targetId)}
              </li>
            ))}
          </ul>
        )}
        {Object.keys(night.mafiaVotes).length > 0 && (
          <>
            <h4 className="mb-1 mt-3 text-xs font-bold text-blood-light">{t('mafiaVotes')}</h4>
            <ul className="text-sm">
              {Object.entries(night.mafiaVotes).map(([v, target]) => (
                <li key={v}>
                  {nameOf(v)} <ArrowForwardIcon className="mx-0.5 text-muted" /> {target ? nameOf(target) : '—'}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

function LogPanel({ admin }: { admin: AdminView }) {
  const t = useTranslations('moderator');
  const text = useInboxText();
  const { nameOf } = useRoomCtx();
  const entries = Object.entries(admin.inbox).filter(([, list]) => list.length > 0);
  return (
    <section className="panel p-4">
      <h3 className="mb-2 text-sm font-bold text-gold-light">{t('inbox')}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">{t('noActions')}</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {entries.map(([pid, list]) => (
            <li key={pid}>
              <p className="font-semibold">{nameOf(pid)}</p>
              <ul className="ms-3 list-disc text-muted">
                {list.map((m, i) => (
                  <li key={i}>
                    #{m.round} {text(m)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TieResolver() {
  const t = useTranslations('moderator');
  const { pub, act, busy, nameOf } = useRoomCtx();
  const tie = pub?.day?.lastResult?.tie ?? [];
  return (
    <div className="panel panel-strong space-y-3 p-4">
      <p className="font-bold text-gold-light">{t('resolveTie')}</p>
      <div className="flex flex-wrap gap-2">
        {tie.map((id) => (
          <button key={id} type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => act({ type: 'MOD_RESOLVE_TIE', playerId: id })}>
            {nameOf(id)}
          </button>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ type: 'MOD_RESOLVE_TIE', playerId: null })}>
          {t('noElimination')}
        </button>
      </div>
    </div>
  );
}

function VotesPanel({ admin }: { admin: AdminView }) {
  const t = useTranslations('moderator');
  const tg = useTranslations('game');
  const { nameOf } = useRoomCtx();
  if (!admin.votes || Object.keys(admin.votes).length === 0) return null;
  return (
    <section className="panel p-4">
      <h3 className="mb-2 text-sm font-bold text-gold-light">{t('votes')}</h3>
      <ul className="space-y-0.5 text-sm">
        {Object.entries(admin.votes).map(([v, target]) => (
          <li key={v}>
            {nameOf(v)} <ArrowForwardIcon className="mx-0.5 text-muted" /> {target === 'abstain' ? tg('abstain') : nameOf(target)}
          </li>
        ))}
      </ul>
    </section>
  );
}

type Tab = 'game' | 'players' | 'night' | 'log';

export function ModeratorGame() {
  const { pub, game, error, clearError } = useRoomCtx();
  const t = useTranslations('moderator');
  const te = useTranslations('errors');
  const tc = useTranslations('common');
  const tg = useTranslations('game');
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>('game');
  const admin = game?.admin;
  if (!pub || !admin) return null;

  let stage: ReactNode = null;
  switch (pub.phase) {
    case 'ROLE_DISTRIBUTION':
      stage = <RoleAssignment admin={admin} />;
      break;
    case 'ROLE_REVEAL':
      stage = <p className="panel p-4 text-center">{tg('readyCount', { ready: pub.players.filter((p) => p.ready).length, total: pub.players.length })}</p>;
      break;
    case 'NIGHT':
      stage = <NightPanel admin={admin} />;
      break;
    case 'MORNING':
      stage = <MorningStage />;
      break;
    case 'DISCUSSION':
      stage = <DiscussionStage />;
      break;
    case 'ACCUSATION':
      stage = (
        <>
          <p className="text-center text-sm text-muted">{t('nominateHint')}</p>
          <AccusationStage />
        </>
      );
      break;
    case 'DEFENSE':
      stage = <DefenseStage />;
      break;
    case 'VOTING':
      stage = (
        <>
          <VotingStage showForm={false} />
          <VotesPanel admin={admin} />
        </>
      );
      break;
    case 'ELIMINATION':
      stage = <EliminationStage tieResolver={<TieResolver />} />;
      break;
    case 'GAME_OVER':
      stage = <GameOverStage actions={<EndActions />} />;
      break;
  }

  const tabs: Tab[] = pub.phase === 'ROLE_DISTRIBUTION' ? ['game'] : ['game', 'players', 'night', 'log'];
  return (
    <div className="min-h-dvh pb-24">
      <GameHeader />
      <main className="mx-auto max-w-4xl space-y-4 px-4 pt-4">
        {tabs.length > 1 && (
          <nav className="flex gap-1 overflow-x-auto rounded-xl bg-white/[0.03] p-1 scrollbar-none" role="tablist">
            {tabs.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cx('flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold', tab === k ? 'bg-gold/20 text-gold-light' : 'text-muted')}
              >
                {t(`tabs.${k}`)}
              </button>
            ))}
          </nav>
        )}
        {admin.pendingWin && pub.status === 'active' && (
          <p className="rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm">
            {t('pendingWin', { result: tg(`endedBy.${admin.pendingWin.endedBy}`) })}
          </p>
        )}
        <div className="fade-in space-y-4" key={`${tab}-${pub.phase}`}>
          {tab === 'game' && stage}
          {tab === 'players' && <PlayersTable admin={admin} />}
          {tab === 'night' && <NightPanel admin={admin} />}
          {tab === 'log' && <LogPanel admin={admin} />}
        </div>
        <FlowControls />
      </main>
      {error && (
        <div role="alert" className="fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-blood/50 bg-coal/95 p-3" lang={locale}>
          <span className="flex-1 text-sm text-blood-light">{te.has(error) ? te(error) : te('SERVER_ERROR')}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearError} aria-label={tc('close')}>
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  );
}
