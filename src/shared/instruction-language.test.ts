import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  INSTRUCTION_TYPE,
  isRoverInstruction,
  isStoredInstruction,
  toRoverInstruction,
  type StoredInstruction,
} from './instruction-language.ts';

const HERE = { x: 100, y: 50 };
const MOVE_LINE = { program: 1, line: 3, type: 'move', path: 'l10,0l0,5', ETA: 1000 } as const;
const MOVE_SENT = { type: 'move', line: 3, waypoints: [HERE], etaMs: 1000 } as const;

test('the language has four words', () => {
  assert.deepEqual(Object.values(INSTRUCTION_TYPE), [
    'move',
    'take_picture',
    'terrain_test',
    'end_of_mission',
  ]);
});

test('a stored move becomes a route that starts where the rover is', () => {
  assert.deepEqual(toRoverInstruction(MOVE_LINE, HERE), {
    type: 'move',
    line: 3,
    waypoints: [
      { x: 100, y: 50 },
      { x: 110, y: 50 },
      { x: 110, y: 55 },
    ],
    etaMs: 1000,
  });
});

test('every other word is sent as it is stored, without the program number', () => {
  for (const type of ['take_picture', 'terrain_test', 'end_of_mission'] as const) {
    const stored: StoredInstruction = { program: 1, line: 4, type };

    assert.equal(isStoredInstruction(stored), true, type);
    assert.deepEqual(toRoverInstruction(stored, HERE), { type, line: 4 });
  }
});

test('whatever a valid line becomes is an instruction the rover can read', () => {
  for (const type of Object.values(INSTRUCTION_TYPE)) {
    const sent = toRoverInstruction({ ...MOVE_LINE, type }, HERE);

    assert.equal(isRoverInstruction(sent), true, type);
  }
});

test('a stored line is malformed when a part is missing or makes no sense', () => {
  const malformed: Record<string, unknown> = {
    'not an object': 'move',
    nothing: null,
    'a word that is not in the language': { program: 1, line: 1, type: 'dance' },
    'no type': { program: 1, line: 1 },
    'no program': { line: 1, type: 'take_picture' },
    'no line number': { program: 1, type: 'take_picture' },
    'line numbers start at 1': { program: 1, line: 0, type: 'take_picture' },
    'a move with no path': { ...MOVE_LINE, path: undefined },
    'a move with no ETA': { ...MOVE_LINE, ETA: undefined },
    'a move with no time to drive': { ...MOVE_LINE, ETA: 0 },
    'a move along a curve': { ...MOVE_LINE, path: 'c1,1,2,2,3,3' },
  };

  assert.equal(isStoredInstruction(MOVE_LINE), true);
  for (const [reason, value] of Object.entries(malformed)) {
    assert.equal(isStoredInstruction(value), false, reason);
  }
});

test('a move is malformed when its path cannot follow the rover or leads nowhere', () => {
  const paths = {
    'no command first: its numbers would run into the location it is appended to': '20,0 0,20',
    'nothing at all': '',
    'a single number, which is no point': 'l-1.2',
  };

  assert.equal(isStoredInstruction(MOVE_LINE), true);
  for (const [reason, path] of Object.entries(paths)) {
    assert.equal(isStoredInstruction({ ...MOVE_LINE, path }), false, reason);
  }
});

test('the rover does not accept a message it could not carry out', () => {
  const malformed: Record<string, unknown> = {
    'not an object': 'move',
    nothing: null,
    'a word that is not in the language': { type: 'dance', line: 1 },
    'no line number': { type: 'take_picture' },
    'a move with no waypoints': { ...MOVE_SENT, waypoints: undefined },
    'a move with an empty route': { ...MOVE_SENT, waypoints: [] },
    'a waypoint that is not a point': { ...MOVE_SENT, waypoints: [HERE, { x: 'north', y: 5 }] },
    'a move with no time to drive': { ...MOVE_SENT, etaMs: 0 },
  };

  assert.equal(isRoverInstruction(MOVE_SENT), true);
  for (const [reason, value] of Object.entries(malformed)) {
    assert.equal(isRoverInstruction(value), false, reason);
  }
});
