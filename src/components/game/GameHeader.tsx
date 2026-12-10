'use client';

import { useTranslations } from 'next-intl';
import { useNative } from '@/client/native';
import { setPrefs, usePrefs } from '@/client/prefs';
import { Countdown, cx } from '../ui';
import { EyeIcon, MuteIcon, VolumeIcon } from '../icons';
import { useRoomCtx } from './context';

/** Sticky header: phase, round, timer, connection and sound state. */
export function GameHeader({ onPeek }: { onPeek?: () => void }) {
  const { pub, offset, live, online, view } = useRoomCtx();
  const t = useTranslations('phases');
  const tg = useTranslations('game');
  const tc = useTranslations('common');
  const tp = useTranslations('prefs');
  const prefs = usePrefs();
  const native = useNative();
  if (!pub) return null;
  // The Android app shows its own banner while the phone has no network.
  const showOffline = !online && !(native && !navigator.onLine);
  return (
    <header className="sticky top-0 z-30 border-b border-gold/10 bg-night/85 backdrop-blur-md">
      {showOffline && (
        <div role="status" className="bg-blood/80 px-4 py-1 text-center text-xs font-semibold text-white">
          {tc('offline')}
        </div>
      )}
      <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.7rem] text-muted">
            {view.room.name} · <span dir="ltr">{view.room.code}</span>
            {pub.round > 0 && <> · {tc('round', { n: pub.round })}</>}
          </p>
          <h1 className="truncate font-display text-xl font-bold gold-text">
            {t(pub.phase)}
            {pub.paused && <span className="chip chip-red ms-2 align-middle text-[0.65rem]">{tg('paused')}</span>}
          </h1>
        </div>
        <span
          className={cx('size-2 shrink-0 rounded-full', live ? 'bg-moss' : online ? 'bg-gold/60' : 'bg-blood-light')}
          title={live ? tc('online') : tc('away')}
          aria-hidden
        />
        <button
          type="button"
          className="btn btn-ghost btn-sm px-2.5"
          onClick={() => setPrefs({ muted: !prefs.muted })}
          aria-pressed={prefs.muted}
          aria-label={tp('mute')}
          title={tp('mute')}
        >
          {prefs.muted ? <MuteIcon /> : <VolumeIcon />}
        </button>
        {onPeek && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onPeek}>
            <EyeIcon /> <span className="hidden sm:inline">{tg('peek')}</span>
          </button>
        )}
        <Countdown
          endsAt={pub.timer.endsAt}
          durationMs={pub.timer.durationMs}
          offset={offset}
          paused={pub.paused}
          pausedRemainingMs={pub.timer.pausedRemainingMs}
        />
      </div>
    </header>
  );
}
