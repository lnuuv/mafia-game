import type { CardId } from '@/engine/types';

/** Path of a card image (full size 600×900 or thumbnail 240×360). */
export const cardSrc = (card: CardId | 'card-back', size: 'full' | 'thumb' = 'full') =>
  size === 'thumb' ? `/assets/cards/thumb/${card}.webp` : `/assets/cards/${card}.webp`;
