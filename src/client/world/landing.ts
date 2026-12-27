import { RELEASE_ALTITUDE } from './lander-size.ts';

/**
 * The landing as a timeline: from the seconds since it started to where everything is.
 *
 * The steps and their order are the real ones. The times and heights are staged: the real descent
 * took six minutes, the bouncing up to several more, and opening the lander hours.
 * No three.js and no clock in here, so any moment can be tested.
 */

export const LANDING_PHASE = {
  DESCENT: 'descent',
  BOUNCE: 'bounce',
  DEFLATE: 'deflate',
  OPEN: 'open',
  UNFOLD: 'unfold',
  LANDED: 'landed',
} as const;

export type LandingPhase = (typeof LANDING_PHASE)[keyof typeof LANDING_PHASE];

export interface LandingState {
  phase: LandingPhase;
  /** Meters between the ground and the lowest point of the airbags. */
  altitude: number;
  /** How far from the site it still is sideways, from 1 at the start to 0 at rest. */
  drift: number;
  /** How much of its rolling is left, from 1 at the start to 0 at rest with the base petal down. */
  roll: number;
  /** How far gone the parachute is, from 0 when it is let go to 1 when it is out of sight. */
  parachuteAway: number;
  /** From 1, full airbags, to 0, flat and pulled in under the petals. */
  inflation: number;
  /** From 0, a closed tetrahedron, to 1, open on the ground. */
  petals: number;
  /** From 0, the rover folded as it travelled, to 1, ready to drive. */
  unfolded: number;
}

/** Meters. Low enough to stay inside the window in the overview. */
const START_ALTITUDE = 50;
const DESCENT_SECONDS = 3.2;
/** From the release to the first touch. The bounces follow from it, as under a constant gravity. */
const FALL_SECONDS = 0.9;
/** The height of each bounce, as a share of the height before it. */
const REBOUND = 0.4;
const BOUNCES = 4;
const PARACHUTE_AWAY_SECONDS = 2.2;
const DEFLATE_SECONDS = 1.6;
const OPEN_SECONDS = 1.8;
const UNFOLD_SECONDS = 1.2;

/** A bounce goes up and comes down, and falling from a share of the height takes its square root. */
function bounceSeconds(bounce: number): number {
  return 2 * FALL_SECONDS * Math.sqrt(REBOUND ** bounce);
}

function allBounceSeconds(): number {
  let total = FALL_SECONDS;
  for (let bounce = 1; bounce <= BOUNCES; bounce++) total += bounceSeconds(bounce);
  return total;
}

const BOUNCE_START = DESCENT_SECONDS;
const DEFLATE_START = BOUNCE_START + allBounceSeconds();
const OPEN_START = DEFLATE_START + DEFLATE_SECONDS;
const UNFOLD_START = OPEN_START + OPEN_SECONDS;

/** How long the landing takes at 1x. */
export const LANDING_SECONDS = UNFOLD_START + UNFOLD_SECONDS;

/** How much of a step is done, from 0 to 1. */
function share(seconds: number, start: number, duration: number): number {
  return Math.min(Math.max((seconds - start) / duration, 0), 1);
}

/** Starts and stops gently. */
function eased(progress: number): number {
  return progress * progress * (3 - 2 * progress);
}

function phaseAt(seconds: number): LandingPhase {
  if (seconds < BOUNCE_START) return LANDING_PHASE.DESCENT;
  if (seconds < DEFLATE_START) return LANDING_PHASE.BOUNCE;
  if (seconds < OPEN_START) return LANDING_PHASE.DEFLATE;
  if (seconds < UNFOLD_START) return LANDING_PHASE.OPEN;
  if (seconds < LANDING_SECONDS) return LANDING_PHASE.UNFOLD;
  return LANDING_PHASE.LANDED;
}

function altitudeAt(seconds: number): number {
  if (seconds < BOUNCE_START) {
    // The braking rockets bring it to a stop just before the bridle is cut.
    const left = 1 - share(seconds, 0, DESCENT_SECONDS);
    return RELEASE_ALTITUDE + (START_ALTITUDE - RELEASE_ALTITUDE) * left ** 2;
  }

  let sinceTouch = seconds - BOUNCE_START - FALL_SECONDS;
  if (sinceTouch < 0) return RELEASE_ALTITUDE * (1 - (1 + sinceTouch / FALL_SECONDS) ** 2);

  for (let bounce = 1; bounce <= BOUNCES; bounce++) {
    const duration = bounceSeconds(bounce);
    if (sinceTouch < duration) {
      const fromTop = (2 * sinceTouch) / duration - 1;
      return RELEASE_ALTITUDE * REBOUND ** bounce * (1 - fromTop ** 2);
    }
    sinceTouch -= duration;
  }
  return 0;
}

/** Where everything is, this many seconds after the start at 1x. */
export function landingAt(seconds: number): LandingState {
  const time = Math.max(seconds, 0);
  const rollingLeft = 1 - share(time, BOUNCE_START, DEFLATE_START - BOUNCE_START);
  return {
    phase: phaseAt(time),
    altitude: altitudeAt(time),
    drift: rollingLeft ** 2,
    roll: rollingLeft ** 2,
    parachuteAway: share(time, BOUNCE_START, PARACHUTE_AWAY_SECONDS),
    inflation: 1 - eased(share(time, DEFLATE_START, DEFLATE_SECONDS)),
    petals: eased(share(time, OPEN_START, OPEN_SECONDS)),
    unfolded: eased(share(time, UNFOLD_START, UNFOLD_SECONDS)),
  };
}
