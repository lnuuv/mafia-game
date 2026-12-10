'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PRESET_IDS, ROLE_REGISTRY, type GameSettings, type PresetId } from '@/engine';
import { MAX_PLAYERS, MIN_PLAYERS } from '@/engine/settings';
import { PRIMARY_ROLE_IDS, type FactionId, type GameMode, type NightStepId, type RoleId } from '@/engine/types';
import { CardThumb } from '../RoleCard';
import { cx, Section, Segmented, Stepper, Toggle, useConfirm } from '../ui';
import { useRoleName, useRoomCtx } from '../game/context';
import { ClipManager } from './ClipManager';
import { ChevronDownIcon, ChevronUpIcon, LockIcon } from '@/components/icons';

type Show = (s: GameSettings, mode: GameMode) => boolean;
type FieldDef =
  | { kind: 'toggle'; path: string; key: string; show?: Show }
  | { kind: 'select'; path: string; key: string; options: readonly string[]; show?: Show; filter?: (o: string, mode: GameMode) => boolean }
  | { kind: 'number'; path: string; key: string; min: number; max: number; step?: number; show?: Show }
  | { kind: 'timer'; path: string; key: string; min: number; max: number; step: number; show?: Show };

const hasRole = (r: RoleId): Show => (s) => (s.roles[r] ?? 0) > 0;
const loversOn: Show = (s) => s.lovers.enabled;

const SECTIONS: { id: string; fields: FieldDef[] }[] = [
  {
    id: 'lovers',
    fields: [
      { kind: 'toggle', path: 'lovers.enabled', key: 'lovers_enabled' },
      { kind: 'toggle', path: 'lovers.dieTogether', key: 'lovers_dieTogether', show: loversOn },
      { kind: 'toggle', path: 'lovers.knowEachOther', key: 'lovers_knowEachOther', show: loversOn },
      { kind: 'toggle', path: 'lovers.allowCrossFaction', key: 'lovers_allowCrossFaction', show: loversOn },
      { kind: 'toggle', path: 'lovers.sharedVictory', key: 'lovers_sharedVictory', show: loversOn },
      { kind: 'toggle', path: 'lovers.winIfLastTwo', key: 'lovers_winIfLastTwo', show: loversOn },
    ],
  },
  {
    id: 'night',
    fields: [
      { kind: 'select', path: 'night.flow', key: 'night_flow', options: ['sequential', 'simultaneous'], show: (_, m) => m !== 'single_device' },
      { kind: 'number', path: 'night.fakeStepSeconds', key: 'night_fakeStepSeconds', min: 3, max: 60, step: 1, show: (s, m) => m !== 'single_device' && s.night.flow === 'sequential' },
      { kind: 'select', path: 'night.investigationTiming', key: 'night_investigationTiming', options: ['immediate', 'morning'], show: (_, m) => m !== 'single_device' },
    ],
  },
  {
    id: 'day',
    fields: [
      { kind: 'toggle', path: 'day.accusationEnabled', key: 'day_accusationEnabled' },
      { kind: 'number', path: 'day.accusationThreshold', key: 'day_accusationThreshold', min: 1, max: 10, show: (s) => s.day.accusationEnabled },
      { kind: 'select', path: 'day.noAccusation', key: 'day_noAccusation', options: ['skip_to_night', 'vote_all'], show: (s) => s.day.accusationEnabled },
      { kind: 'toggle', path: 'day.defenseEnabled', key: 'day_defenseEnabled' },
    ],
  },
  {
    id: 'voting',
    fields: [
      { kind: 'select', path: 'voting.mode', key: 'voting_mode', options: ['secret', 'public'] },
      { kind: 'select', path: 'voting.rule', key: 'voting_rule', options: ['plurality', 'majority'] },
      {
        kind: 'select',
        path: 'voting.tieBehavior',
        key: 'voting_tieBehavior',
        options: ['revote', 'defense_again', 'no_elimination', 'random', 'moderator'],
        filter: (o, m) => o !== 'moderator' || m === 'moderator',
      },
      { kind: 'number', path: 'voting.maxRevotes', key: 'voting_maxRevotes', min: 0, max: 3 },
      { kind: 'toggle', path: 'voting.allowAbstain', key: 'voting_allowAbstain' },
      { kind: 'toggle', path: 'voting.deadCanVote', key: 'voting_deadCanVote' },
    ],
  },
  {
    id: 'timers',
    fields: [
      { kind: 'timer', path: 'timers.roleReveal', key: 'timers_roleReveal', min: 10, max: 300, step: 5, show: (_, m) => m !== 'single_device' },
      { kind: 'timer', path: 'timers.nightStep', key: 'timers_nightStep', min: 10, max: 180, step: 5, show: (s, m) => m !== 'single_device' && s.night.flow === 'sequential' },
      { kind: 'timer', path: 'timers.night', key: 'timers_night', min: 20, max: 600, step: 10, show: (s, m) => m !== 'single_device' && s.night.flow === 'simultaneous' },
      { kind: 'timer', path: 'timers.morning', key: 'timers_morning', min: 5, max: 120, step: 5 },
      { kind: 'timer', path: 'timers.discussion', key: 'timers_discussion', min: 30, max: 1800, step: 15 },
      { kind: 'timer', path: 'timers.accusation', key: 'timers_accusation', min: 15, max: 600, step: 15, show: (s) => s.day.accusationEnabled },
      { kind: 'timer', path: 'timers.defense', key: 'timers_defense', min: 10, max: 300, step: 5, show: (s) => s.day.defenseEnabled },
      { kind: 'timer', path: 'timers.voting', key: 'timers_voting', min: 10, max: 300, step: 5, show: (_, m) => m !== 'single_device' },
      { kind: 'timer', path: 'timers.elimination', key: 'timers_elimination', min: 5, max: 120, step: 5 },
    ],
  },
  {
    id: 'announcements',
    fields: [
      { kind: 'select', path: 'announcements.revealOnDeath', key: 'announcements_revealOnDeath', options: ['none', 'faction', 'role'] },
      { kind: 'toggle', path: 'announcements.announceCause', key: 'announcements_announceCause' },
      { kind: 'toggle', path: 'announcements.revealRoleSetup', key: 'announcements_revealRoleSetup' },
      { kind: 'select', path: 'announcements.endGameReveal', key: 'announcements_endGameReveal', options: ['all', 'none'] },
      { kind: 'toggle', path: 'announcements.notifySaved', key: 'announcements_notifySaved' },
    ],
  },
  {
    id: 'roleRules',
    fields: [
      { kind: 'select', path: 'roleRules.mafia.killParticipants', key: 'mafia_killParticipants', options: ['all_mafia_faction', 'core_only'] },
      { kind: 'toggle', path: 'roleRules.mafia.knowTeammates', key: 'mafia_knowTeammates' },
      { kind: 'select', path: 'roleRules.mafia.tieBreak', key: 'mafia_tieBreak', options: ['boss', 'random', 'no_kill'] },
      { kind: 'select', path: 'roleRules.detective.resultMode', key: 'detective_resultMode', options: ['faction', 'role'], show: hasRole('detective') },
      { kind: 'toggle', path: 'roleRules.detective.bossAppearsInnocent', key: 'detective_bossAppearsInnocent', show: (s) => hasRole('detective')(s, 'moderator') && hasRole('mafia_boss')(s, 'moderator') },
      { kind: 'toggle', path: 'roleRules.doctor.canSelfHeal', key: 'doctor_canSelfHeal', show: hasRole('doctor') },
      { kind: 'number', path: 'roleRules.doctor.selfHealLimit', key: 'doctor_selfHealLimit', min: 0, max: 10, show: (s) => s.roles.doctor > 0 && s.roleRules.doctor.canSelfHeal },
      { kind: 'toggle', path: 'roleRules.doctor.canRepeatTarget', key: 'doctor_canRepeatTarget', show: hasRole('doctor') },
      { kind: 'toggle', path: 'roleRules.guard.canSelfProtect', key: 'guard_canSelfProtect', show: hasRole('guard') },
      { kind: 'toggle', path: 'roleRules.guard.canRepeatTarget', key: 'guard_canRepeatTarget', show: hasRole('guard') },
      { kind: 'toggle', path: 'roleRules.guard.blocksPoison', key: 'guard_blocksPoison', show: (s) => s.roles.guard > 0 && s.roles.witch > 0 },
      { kind: 'number', path: 'roleRules.witch.healUses', key: 'witch_healUses', min: 0, max: 5, show: hasRole('witch') },
      { kind: 'number', path: 'roleRules.witch.poisonUses', key: 'witch_poisonUses', min: 0, max: 5, show: hasRole('witch') },
      { kind: 'toggle', path: 'roleRules.witch.bothSameNight', key: 'witch_bothSameNight', show: hasRole('witch') },
      { kind: 'toggle', path: 'roleRules.witch.canSelfHeal', key: 'witch_canSelfHeal', show: hasRole('witch') },
      { kind: 'toggle', path: 'roleRules.witch.seesVictim', key: 'witch_seesVictim', show: hasRole('witch') },
      { kind: 'number', path: 'roleRules.sniper.shots', key: 'sniper_shots', min: 0, max: 5, show: hasRole('sniper') },
      { kind: 'toggle', path: 'roleRules.sniper.bypassesProtection', key: 'sniper_bypassesProtection', show: hasRole('sniper') },
      { kind: 'number', path: 'roleRules.avenger.uses', key: 'avenger_uses', min: 0, max: 5, show: hasRole('avenger') },
      { kind: 'select', path: 'roleRules.avenger.guiltPenalty', key: 'avenger_guiltPenalty', options: ['none', 'lose_ability', 'die'], show: hasRole('avenger') },
      { kind: 'select', path: 'roleRules.spy.mode', key: 'spy_mode', options: ['tracker', 'mafia_target', 'role_peek'], show: hasRole('spy') },
      { kind: 'select', path: 'roleRules.deceiver.frameDuration', key: 'deceiver_frameDuration', options: ['night', 'permanent'], show: hasRole('deceiver') },
      { kind: 'toggle', path: 'roleRules.hypnotist.blocksVoteNextDay', key: 'hypnotist_blocksVoteNextDay', show: hasRole('hypnotist') },
      { kind: 'toggle', path: 'roleRules.hypnotist.notifyTarget', key: 'hypnotist_notifyTarget', show: hasRole('hypnotist') },
      { kind: 'toggle', path: 'roleRules.hypnotist.canRepeatTarget', key: 'hypnotist_canRepeatTarget', show: hasRole('hypnotist') },
      { kind: 'number', path: 'roleRules.mayor.voteWeight', key: 'mayor_voteWeight', min: 1, max: 5, show: hasRole('mayor') },
      { kind: 'toggle', path: 'roleRules.jester.endsGame', key: 'jester_endsGame', show: hasRole('jester') },
      { kind: 'toggle', path: 'roleRules.survivor.mustBeAliveAtEnd', key: 'survivor_mustBeAliveAtEnd', show: hasRole('survivor') },
    ],
  },
  { id: 'win', fields: [{ kind: 'toggle', path: 'win.mafiaWinsAtParity', key: 'win_mafiaWinsAtParity' }] },
  {
    id: 'notifications',
    fields: [
      { kind: 'toggle', path: 'notifications.vibration', key: 'notifications_vibration' },
      { kind: 'toggle', path: 'notifications.visual', key: 'notifications_visual' },
      { kind: 'toggle', path: 'notifications.sound', key: 'notifications_sound' },
      { kind: 'toggle', path: 'audio.narratorEnabled', key: 'audio_narratorEnabled' },
      { kind: 'toggle', path: 'audio.includeNames', key: 'audio_includeNames', show: (s) => s.audio.narratorEnabled },
      { kind: 'toggle', path: 'audio.useCustomClips', key: 'audio_useCustomClips', show: (s) => s.audio.narratorEnabled },
    ],
  },
];

function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}

function setPath<T>(obj: T, path: string, value: unknown): T {
  const copy = structuredClone(obj) as Record<string, unknown>;
  const keys = path.split('.');
  let cur = copy;
  for (const k of keys.slice(0, -1)) cur = cur[k] as Record<string, unknown>;
  cur[keys[keys.length - 1]] = value;
  return copy as T;
}

function FieldControl({ def, settings, mode, disabled, onChange }: { def: FieldDef; settings: GameSettings; mode: GameMode; disabled: boolean; onChange: (path: string, v: unknown) => void }) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const label = t(`fields.${def.key}.label`);
  const hint = t.has(`fields.${def.key}.hint`) ? t(`fields.${def.key}.hint`) : undefined;
  const value = getPath(settings, def.path);
  switch (def.kind) {
    case 'toggle':
      return <Toggle label={label} hint={hint} checked={Boolean(value)} disabled={disabled} onChange={(v) => onChange(def.path, v)} />;
    case 'select':
      return (
        <Segmented
          label={label}
          value={String(value)}
          disabled={disabled}
          options={def.options.filter((o) => !def.filter || def.filter(o, mode)).map((o) => ({ value: o, label: t(`fields.${def.key}.options.${o}`) }))}
          onChange={(v) => onChange(def.path, v)}
        />
      );
    case 'number':
      return (
        <div>
          <Stepper label={label} value={Number(value)} min={def.min} max={def.max} step={def.step} disabled={disabled} onChange={(v) => onChange(def.path, v)} />
          {hint && <p className="-mt-1 text-xs text-muted">{hint}</p>}
        </div>
      );
    case 'timer': {
      const on = value !== null && value !== undefined;
      return (
        <div className="border-b border-white/5 py-1 last:border-0">
          <Toggle label={label} checked={on} disabled={disabled} onChange={(v) => onChange(def.path, v ? Math.max(def.min, 60 - (60 % def.step)) : null)} hint={on ? undefined : t('timerOff')} />
          {on && (
            <Stepper
              value={Number(value)}
              min={def.min}
              max={def.max}
              step={def.step}
              disabled={disabled}
              onChange={(v) => onChange(def.path, v)}
              format={(v) => (v >= 60 ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` : tc('seconds', { n: v }))}
            />
          )}
        </div>
      );
    }
  }
}

/** Host dashboard for every game rule (read-only for other members). */
export function SettingsPanel({ playerCount }: { playerCount: number }) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const tf = useTranslations('factions');
  const ts = useTranslations('steps');
  const tl = useTranslations('lobby');
  const roleName = useRoleName();
  const { view, act, busy, code } = useRoomCtx();
  const [confirm, dialog] = useConfirm();
  const manage = view.me.canManage;
  const mode = view.room.mode;
  const server = view.room.settings;

  const [localDraft, setLocalDraft] = useState<GameSettings>(server);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const timer = useRef<number | null>(null);
  const latest = useRef<GameSettings>(server);
  // Without local edits the panel simply mirrors the server.
  const draft = dirty ? localDraft : server;

  const save = useCallback(async () => {
    timer.current = null;
    setSaving(true);
    await act({ type: 'UPDATE_SETTINGS', settings: latest.current });
    setSaving(false);
    // Keep showing local edits if more were made while this save was running.
    if (!timer.current) setDirty(false);
  }, [act]);

  useEffect(
    () => () => {
      if (timer.current) {
        window.clearTimeout(timer.current);
        void save();
      }
    },
    [save],
  );

  const update = (next: GameSettings) => {
    const value: GameSettings = { ...next, preset: 'custom' };
    latest.current = value;
    setLocalDraft(value);
    setDirty(true);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), 700);
  };
  const onField = (path: string, v: unknown) => update(setPath(draft, path, v));

  const configured = PRIMARY_ROLE_IDS.reduce((s, r) => s + (draft.roles[r] ?? 0), 0);
  const fill = draft.autoFillCitizens ? Math.max(0, playerCount - configured) : 0;
  const disabled = !manage;
  const multiFaction = PRIMARY_ROLE_IDS.filter((r) => ROLE_REGISTRY[r].allowedFactions.length > 1);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl gold-text">{t('title')}</h2>
        {manage && <span className="text-xs text-muted">{saving ? tc('saving') : dirty ? '•' : tc('saved')}</span>}
      </div>
      {!manage && <p className="text-sm text-muted">{t('readOnly')}</p>}

      {manage && (
        <section className="panel space-y-2 p-4">
          <h3 className="font-bold text-gold-light">{t('presets')}</h3>
          <p className="text-xs text-muted">{t('presetHint')}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PRESET_IDS.map((p: PresetId) => (
              <button
                key={p}
                type="button"
                disabled={busy || p === 'custom'}
                onClick={async () => {
                  if (draft.preset === 'custom' && !(await confirm(t('presetConfirm', { preset: t(`preset.${p}`) })))) return;
                  setDirty(false);
                  void act({ type: 'APPLY_PRESET', preset: p });
                }}
                className={cx(
                  'rounded-xl border p-2.5 text-start transition-colors',
                  draft.preset === p ? 'border-gold bg-gold/15' : 'border-white/10 bg-white/[0.03] hover:border-gold/40',
                  p === 'custom' && draft.preset !== 'custom' && 'opacity-40',
                )}
              >
                <span className="block text-sm font-bold">{t(`preset.${p}`)}</span>
                <span className="block text-[0.7rem] leading-tight text-muted">{t(`presetDesc.${p}`)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {(manage || !view.room.roleSetupHidden) ? (
        <Section title={t('sections.roles')} defaultOpen={manage} badge={<span className="chip">{configured + fill}</span>}>
          <Stepper label={t('fields.maxPlayers.label')} value={draft.maxPlayers} min={MIN_PLAYERS} max={MAX_PLAYERS} disabled={disabled} onChange={(v) => onField('maxPlayers', v)} />
          <Toggle label={t('fields.autoFillCitizens.label')} checked={draft.autoFillCitizens} disabled={disabled} onChange={(v) => onField('autoFillCitizens', v)} />
          <p className="mb-3 text-sm text-muted">
            {t('rolesTotal', { roles: configured, players: playerCount })}
            {fill > 0 && ` · ${t('autoFillNote', { n: fill })}`}
          </p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRIMARY_ROLE_IDS.map((r) => {
              const def = ROLE_REGISTRY[r];
              const n = draft.roles[r] ?? 0;
              return (
                <li key={r} className={cx('flex items-center gap-3 rounded-xl border px-2 py-1', n > 0 ? 'border-gold/40 bg-gold/[0.06]' : 'border-white/8')}>
                  <CardThumb card={def.card} className="w-9" dim={n === 0} />
                  <div className="min-w-0 flex-1">
                    <Stepper
                      label={<span className="text-sm font-semibold">{roleName(r)}</span>}
                      value={n}
                      min={0}
                      max={Math.min(def.maxCount, MAX_PLAYERS)}
                      disabled={disabled}
                      onChange={(v) => onField(`roles.${r}`, v)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : (
        <p className="panel flex items-center gap-2 p-4 text-sm text-muted">
          <LockIcon /> {tl('roleSetupHidden')}
        </p>
      )}

      {(manage || !view.room.roleSetupHidden) && (
        <Section title={t('sections.distribution')}>
          {mode === 'moderator' && (
            <Segmented
              label={t('fields.distribution.label')}
              value={draft.distribution}
              disabled={disabled}
              options={(['random', 'manual', 'mixed'] as const).map((o) => ({ value: o, label: t(`fields.distribution.options.${o}`) }))}
              onChange={(v) => onField('distribution', v)}
            />
          )}
          {multiFaction.map((r) => (
            <Segmented
              key={r}
              label={t('fields.factionOverride.label', { role: roleName(r) })}
              value={draft.factionOverrides[r] ?? ROLE_REGISTRY[r].defaultFaction}
              disabled={disabled}
              options={ROLE_REGISTRY[r].allowedFactions.map((f: FactionId) => ({ value: f, label: tf(f) }))}
              onChange={(v) => onField(`factionOverrides.${r}`, v)}
            />
          ))}
        </Section>
      )}

      {SECTIONS.map((section) => {
        const fields = section.fields.filter((f) => !f.show || f.show(draft, mode));
        if (fields.length === 0) return null;
        return (
          <Section key={section.id} title={t(`sections.${section.id}`)}>
            {fields.map((f) => (
              <FieldControl key={f.path} def={f} settings={draft} mode={mode} disabled={disabled} onChange={onField} />
            ))}
            {section.id === 'night' && mode !== 'single_device' && draft.night.flow === 'sequential' && (
              <div className="mt-2">
                <p className="mb-2 text-[0.95rem]">{t('nightOrder')}</p>
                <ol className="space-y-1">
                  {draft.night.order.map((step: NightStepId, i: number) => (
                    <li key={step} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-1.5 text-sm">
                      <span className="w-5 text-muted tabular-nums">{i + 1}</span>
                      <span className="flex-1">{ts(step)}</span>
                      {manage && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm px-2"
                            aria-label={t('moveUp')}
                            disabled={i === 0}
                            onClick={() => {
                              const o = [...draft.night.order];
                              [o[i - 1], o[i]] = [o[i], o[i - 1]];
                              onField('night.order', o);
                            }}
                          >
                            <ChevronUpIcon />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm px-2"
                            aria-label={t('moveDown')}
                            disabled={i === draft.night.order.length - 1}
                            onClick={() => {
                              const o = [...draft.night.order];
                              [o[i + 1], o[i]] = [o[i], o[i + 1]];
                              onField('night.order', o);
                            }}
                          >
                            <ChevronDownIcon />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </Section>
        );
      })}

      {manage && (
        <Section title={t('sections.clips')}>
          <ClipManager code={code} />
        </Section>
      )}
      {dialog}
    </div>
  );
}
