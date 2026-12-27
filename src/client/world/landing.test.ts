import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RELEASE_ALTITUDE } from './lander-size.ts';
import { LANDING_PHASE, LANDING_SECONDS, landingAt, type LandingState } from './landing.ts';

const STEPS = 6000;
const ORDER = Object.values(LANDING_PHASE);

/** The whole landing in small steps, from the first moment to a little after the end. */
function timeline(): LandingState[] {
  return Array.from({ length: STEPS + 1 }, (_, step) => landingAt((step / STEPS) * LANDING_SECONDS * 1.05));
}

function inPhase(phase: LandingState['phase']): LandingState[] {
  return timeline().filter((state) => state.phase === phase);
}

test('the landing takes between 8 and 12 seconds at 1x', () => {
  assert.ok(LANDING_SECONDS >= 8 && LANDING_SECONDS <= 12, `it takes ${LANDING_SECONDS} s`);
});

test('the phases come in order, and none is skipped', () => {
  const visited = timeline().map((state) => state.phase);
  const changes = visited.filter((phase, step) => phase !== visited[step - 1]);
  assert.deepEqual(changes, ORDER);
});

test('it starts high under the parachute, with the airbags full and the petals closed', () => {
  const start = landingAt(0);
  assert.equal(start.phase, LANDING_PHASE.DESCENT);
  assert.ok(start.altitude > RELEASE_ALTITUDE);
  assert.equal(start.inflation, 1);
  assert.equal(start.petals, 0);
  assert.equal(start.unfolded, 0);
  assert.equal(start.parachuteAway, 0);
});

test('it ends at rest exactly on the site, open, with the rover unfolded', () => {
  const rest: LandingState = {
    phase: LANDING_PHASE.LANDED,
    altitude: 0,
    drift: 0,
    roll: 0,
    parachuteAway: 1,
    inflation: 0,
    petals: 1,
    unfolded: 1,
  };
  assert.deepEqual(landingAt(LANDING_SECONDS), rest);
  assert.deepEqual(landingAt(LANDING_SECONDS * 10), rest);
});

test('time before the start is the start', () => {
  assert.deepEqual(landingAt(-1), landingAt(0));
});

test('the parachute is let go at the release altitude and never before', () => {
  const descent = inPhase(LANDING_PHASE.DESCENT);
  assert.ok(descent.length > 0);
  assert.ok(descent.every((state) => state.parachuteAway === 0));
  assert.ok(Math.abs((descent.at(-1)?.altitude ?? 0) - RELEASE_ALTITUDE) < 0.01);
});

test('it bounces a few times, each time lower, and never goes below the ground', () => {
  const heights = timeline().map((state) => state.altitude);
  assert.ok(heights.every((height) => height >= 0));
  const peaks = heights.filter((height, step) => {
    return height > (heights[step - 1] ?? Infinity) && height >= (heights[step + 1] ?? Infinity);
  });
  assert.ok(peaks.length >= 3, `${peaks.length} bounces`);
  peaks.forEach((peak, bounce) => {
    assert.ok(peak < (peaks[bounce - 1] ?? RELEASE_ALTITUDE), `bounce ${bounce + 1} is lower`);
  });
});

test('nothing jumps from one moment to the next', () => {
  const states = timeline();
  states.slice(1).forEach((state, step) => {
    const before = states[step] ?? state;
    assert.ok(Math.abs(state.altitude - before.altitude) < 0.1, `altitude at step ${step}`);
    for (const share of ['drift', 'roll', 'parachuteAway', 'inflation', 'petals', 'unfolded'] as const) {
      assert.ok(Math.abs(state[share] - before[share]) < 0.01, `${share} at step ${step}`);
    }
  });
});

test('the airbags stay full until the lander is at rest on the site', () => {
  for (const { inflation, altitude, drift, roll } of timeline()) {
    if (inflation === 1) continue;
    assert.deepEqual([altitude, drift, roll], [0, 0, 0]);
  }
});

test('the petals open once the airbags are flat, and the rover unfolds once they are open', () => {
  for (const { inflation, petals, unfolded } of timeline()) {
    if (petals > 0) assert.equal(inflation, 0);
    if (unfolded > 0) assert.equal(petals, 1);
  }
});
