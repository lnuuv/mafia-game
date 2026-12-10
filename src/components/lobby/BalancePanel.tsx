'use client';

import { useTranslations } from 'next-intl';
import type { BalanceReport } from '@/engine';
import { cx } from '../ui';
import { useRoleName } from '../game/context';
import { AlertIcon, BanIcon, InfoIcon, SparklesIcon } from '@/components/icons';

export function BalancePanel({ report, onRecommend, busy }: { report: BalanceReport; onRecommend?: () => void; busy?: boolean }) {
  const t = useTranslations('balance');
  const roleName = useRoleName();
  const verdictCls =
    report.verdict === 'balanced' ? 'chip-green' : report.verdict === 'invalid' ? 'chip-red' : report.verdict === 'mafia_favored' ? 'chip-red' : '';
  return (
    <section className="panel space-y-3 p-4" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-gold-light">{t('title')}</h3>
        <span className={cx('chip', verdictCls)}>{t(`verdict.${report.verdict}`)}</span>
      </div>
      <p className="text-sm text-muted">
        {t('counts', { mafia: report.mafia, town: report.town, independent: report.independent })} · {t('range', report.suggestedRange)}
      </p>
      {report.issues.length > 0 && (
        <ul className="space-y-1.5">
          {report.issues.map((i, idx) => {
            const params = { ...(i.params ?? {}) } as Record<string, string | number>;
            if (typeof params.role === 'string') params.role = roleName(params.role as never);
            return (
              <li
                key={`${i.code}-${idx}`}
                className={cx(
                  'flex gap-2 rounded-lg px-3 py-2 text-sm',
                  i.severity === 'error' ? 'bg-blood/15 text-blood-light' : i.severity === 'warning' ? 'bg-gold/10 text-gold-light' : 'bg-white/5 text-muted',
                )}
              >
                {i.severity === 'error' ? <BanIcon className="mt-0.5" /> : i.severity === 'warning' ? <AlertIcon className="mt-0.5" /> : <InfoIcon className="mt-0.5" />}
                <span>{t(`issues.${i.code}`, params)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {onRecommend && (
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={onRecommend}>
          <SparklesIcon /> {t('recommend')}
        </button>
      )}
    </section>
  );
}
