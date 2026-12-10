'use client';

import { useTranslations } from 'next-intl';
import { cx, useConfirm } from '../ui';
import { useRoomCtx } from './context';
import { PauseIcon, PlayIcon, SkipIcon, StopIcon } from '../icons';

/** Next / pause / end controls for whoever holds flow permissions. */
export function FlowControls({ className, compact }: { className?: string; compact?: boolean }) {
  const { pub, can, act, busy } = useRoomCtx();
  const t = useTranslations('game.controls');
  const [confirm, dialog] = useConfirm();
  if (!pub || pub.status !== 'active') return null;
  const canAdvance = can('flow.advance') && pub.phase !== 'ROLE_DISTRIBUTION' && !pub.day?.awaitingModeratorTie;
  const canPause = can('flow.pause');
  const canEnd = can('flow.end');
  if (!canAdvance && !canPause && !canEnd) return null;
  return (
    <div className={cx('panel flex flex-wrap items-center gap-2 p-3', className)} role="group" aria-label={t('title')}>
      {!compact && <span className="me-auto text-xs font-semibold text-muted">{t('title')}</span>}
      {canPause && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => act({ type: pub.paused ? 'RESUME' : 'PAUSE' })}
        >
          {pub.paused ? <PlayIcon /> : <PauseIcon />} {pub.paused ? t('resume') : t('pause')}
        </button>
      )}
      {canAdvance && (
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={busy || pub.paused}
          title={t('advanceHint')}
          onClick={() => act({ type: 'ADVANCE' })}
        >
          {t('advance')} <SkipIcon />
        </button>
      )}
      {canEnd && (
        <button
          type="button"
          className="btn btn-ghost btn-sm text-blood-light"
          disabled={busy}
          onClick={async () => {
            if (await confirm(t('endConfirm'), { danger: true, confirmLabel: t('end') })) void act({ type: 'END_GAME' });
          }}
        >
          <StopIcon /> {t('end')}
        </button>
      )}
      {dialog}
    </div>
  );
}
