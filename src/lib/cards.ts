import type { CardId } from '@/engine/types';

/** Path of a card image: SVG, full size (832×1248 viewBox) or a lighter thumbnail (480×720 viewBox). */
export const cardSrc = (card: CardId | 'card-back', size: 'full' | 'thumb' = 'full') =>
  size === 'thumb' ? `/assets/cards/thumb/${card}.svg` : `/assets/cards/${card}.svg`;
