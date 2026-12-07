'use client';

import { useTranslations } from 'next-intl';
import type { CardId, FactionId } from '@/engine/types';
import { cardSrc } from '@/lib/cards';
import { cx } from './ui';

export { cardSrc };

/** Card that flips from the shared card back to the role artwork. */
export function FlipCard({
  card,
  flipped,
  onToggle,
  className,
  label,
}: {
  card: CardId | null;
  flipped: boolean;
  onToggle?: () => void;
  className?: string;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={flipped}
      aria-label={label}
      className={cx('flip-scene block w-full select-none', onToggle ? 'cursor-pointer' : 'cursor-default', className)}
    >
      <div className={cx('flip-card', flipped && 'is-flipped')}>
        <div className="flip-face">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardSrc('card-back')} alt="" draggable={false} />
          <div className="card-glint" />
        </div>
        <div className="flip-face flip-back-face">
          {/* Artwork loads only once revealed, so nothing leaks over the network early. */}
          {flipped && card && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cardSrc(card)} alt="" draggable={false} />
          )}
        </div>
      </div>
    </button>
  );
}

export function CardThumb({ card, className, dim }: { card: CardId | 'card-back'; className?: string; dim?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={cardSrc(card, 'thumb')}
      alt=""
      loading="lazy"
      draggable={false}
      className={cx('aspect-[2/3] rounded-md object-cover ring-1 ring-gold/30', dim && 'opacity-40 grayscale', className)}
    />
  );
}

export function FactionBadge({ faction }: { faction: FactionId | null | undefined }) {
  const t = useTranslations('factions');
  if (!faction) return null;
  const cls = faction === 'mafia' ? 'chip-red' : faction === 'independent' ? 'chip-purple' : '';
  return <span className={cx('chip', cls)}>{t(faction)}</span>;
}
