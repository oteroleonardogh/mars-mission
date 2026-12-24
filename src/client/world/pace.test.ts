import assert from 'node:assert/strict';
import { test } from 'node:test';

import { moveDurationMs, nextSpeed, SPEED_FACTORS, SPEED_LIMIT, type SpeedFactor } from './pace.ts';

test('a move is never faster than the speed limit', () => {
  const length = SPEED_LIMIT * 20;
  assert.equal(moveDurationMs(length, 1000, 1), 20_000);
});

test('a longer ETA from the server is kept', () => {
  assert.equal(moveDurationMs(SPEED_LIMIT, 7000, 1), 7000);
});

test('the speed factor scales the duration', () => {
  const length = SPEED_LIMIT * 20;
  assert.equal(moveDurationMs(length, 1000, 4), 5000);
  assert.equal(moveDurationMs(length, 1000, 0.5), 40_000);
});

test('a move that goes nowhere takes no time, whatever its ETA', () => {
  assert.equal(moveDurationMs(0, 7000, 1), 0);
});

test('the speed control goes 1x, 2x, 4x, 0.5x and back to 1x', () => {
  const visited: SpeedFactor[] = [SPEED_FACTORS[0]];
  for (let press = 0; press < 4; press++) visited.push(nextSpeed(visited.at(-1) ?? 1));
  assert.deepEqual(visited, [1, 2, 4, 0.5, 1]);
});
