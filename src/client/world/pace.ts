/** How fast the rover may drive at 1x, in map units per second. The shipped mission takes about 3 minutes. */
export const SPEED_LIMIT = 6.5;

/** The values the speed control goes through, in order. The first one is the default. */
export const SPEED_FACTORS = [1, 2, 4, 0.5] as const;
export type SpeedFactor = (typeof SPEED_FACTORS)[number];

/**
 * How long a move of `length` map units lasts. At 1x the ETA of the program is a minimum:
 * most stored ETAs would make the rover fly, so the speed limit has the last word. The speed
 * factor then scales that time.
 */
export function moveDurationMs(length: number, etaMs: number, factor: SpeedFactor): number {
  if (length <= 0) return 0;
  return Math.max(etaMs, (length / SPEED_LIMIT) * 1000) / factor;
}

/** The value after `current` in the cycle of the speed control. */
export function nextSpeed(current: SpeedFactor): SpeedFactor {
  const next = (SPEED_FACTORS.indexOf(current) + 1) % SPEED_FACTORS.length;
  return SPEED_FACTORS[next] ?? SPEED_FACTORS[0];
}
