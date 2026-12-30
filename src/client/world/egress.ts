import { DECK_HEIGHT, FOOTPRINT_RADIUS, PETAL_INRADIUS } from './lander-size.ts';
import { SCALE } from './rover.ts';

/**
 * How much the open lander lifts the rover above the ground, in map units, at this distance from
 * its middle: the full deck height over the base petal, then a straight ramp down to nothing.
 *
 * It depends on the position alone, not on how much of the move is done, because the first move
 * of the shipped program circles the lander and crosses it again. A rover that only went down
 * would drive through the deck.
 */
export function deckOffset(distance: number): number {
  const meters = distance / SCALE;
  const wayDown = (meters - PETAL_INRADIUS) / (FOOTPRINT_RADIUS - PETAL_INRADIUS);
  return DECK_HEIGHT * SCALE * (1 - Math.min(Math.max(wayDown, 0), 1));
}
