import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeExecution, describeInstruction, describeReport } from './mission-log.ts';

const ROUTE = [
  { x: 0, y: 0 },
  { x: 3, y: 4 },
  { x: 3, y: 14 },
];

test('a move arrives with its line number, its waypoints and its distance', () => {
  // 5 + 10 map units, at 11.48 m each.
  assert.equal(
    describeInstruction({ type: 'move', line: 3, waypoints: ROUTE, etaMs: 7000 }),
    '↓ Got #3 move: 3 waypoints, 172.2 m',
  );
});

test('a route with a single waypoint is counted in the singular', () => {
  assert.equal(
    describeInstruction({ type: 'move', line: 1, waypoints: [{ x: 5, y: 5 }], etaMs: 1 }),
    '↓ Got #1 move: 1 waypoint, 0.0 m',
  );
});

test('the other instructions carry nothing but their name', () => {
  assert.equal(describeInstruction({ type: 'take_picture', line: 2 }), '↓ Got #2 take_picture');
  assert.equal(describeInstruction({ type: 'terrain_test', line: 7 }), '↓ Got #7 terrain_test');
  assert.equal(
    describeInstruction({ type: 'end_of_mission', line: 11 }),
    '↓ Got #11 end_of_mission',
  );
});

test('each instruction says what the rover does about it', () => {
  assert.deepEqual(
    (['move', 'take_picture', 'terrain_test', 'end_of_mission'] as const).map(describeExecution),
    [
      'Driving the route',
      'Taking a picture',
      'Not implemented on this rover: skipped',
      'End of the Mars mission',
    ],
  );
});

test('a report says what was sent back', () => {
  assert.equal(describeReport({ x: 238.8, y: 62.44 }), '↑ Sent location (238.8, 62.44)');
  assert.equal(
    describeReport({ x: 238.8, y: 62.44, picture: '/img/mars3.jpg' }),
    '↑ Sent location (238.8, 62.44) + picture',
  );
});
