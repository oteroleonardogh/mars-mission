import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { LocationReport, MapPoint, RoverInstruction } from '../shared/protocol.ts';
import { createInstructionCycle, type InstructionCycle } from './instruction-cycle.ts';

const HERE: MapPoint = { x: 12, y: 34 };
const PICTURE = '/img/mars3.jpg';

const MOVE: RoverInstruction = { type: 'move', line: 1, waypoints: [HERE, { x: 20, y: 34 }], etaMs: 1000 };
const TAKE_PICTURE: RoverInstruction = { type: 'take_picture', line: 2 };
const TERRAIN_TEST: RoverInstruction = { type: 'terrain_test', line: 3 };
const END_OF_MISSION: RoverInstruction = { type: 'end_of_mission', line: 4 };

/** A rover that stands still, and keeps what it was asked to do and what it sent back. */
function standInRover() {
  const sent: LocationReport[] = [];
  const log: string[] = [];
  const routes: MapPoint[][] = [];
  /** Work the rover has started: call one to finish it. */
  const unfinished: Array<() => void> = [];

  const cycle: InstructionCycle = createInstructionCycle({
    location: () => HERE,
    drive(waypoints, _etaMs, onArrival) {
      routes.push(waypoints);
      unfinished.push(onArrival);
    },
    takePicture(onTaken) {
      unfinished.push(() => onTaken(PICTURE));
    },
    queue: (instruction) => cycle.execute(instruction),
    send(report) {
      sent.push(report);
    },
    log(line) {
      log.push(line);
    },
  });

  function finishWork(): void {
    unfinished.splice(0).forEach((finish) => finish());
  }

  return { cycle, sent, log, routes, finishWork };
}

test('every instruction ends in exactly one report', () => {
  const reports: Array<[RoverInstruction, LocationReport]> = [
    [MOVE, HERE],
    [TAKE_PICTURE, { ...HERE, picture: PICTURE }],
    [TERRAIN_TEST, HERE],
    [END_OF_MISSION, HERE],
  ];

  for (const [instruction, report] of reports) {
    const rover = standInRover();

    rover.cycle.receive(instruction);
    rover.finishWork();

    assert.deepEqual(rover.sent, [report], instruction.type);
  }
});

test('the report waits until the rover has arrived or the picture is taken', () => {
  for (const instruction of [MOVE, TAKE_PICTURE]) {
    const rover = standInRover();

    rover.cycle.receive(instruction);
    assert.deepEqual(rover.sent, [], `${instruction.type}: still working`);

    rover.finishWork();
    assert.equal(rover.sent.length, 1, `${instruction.type}: done`);
  }
});

test('an unreadable instruction is logged, and neither carried out nor reported', () => {
  const unreadable: unknown[] = [
    'drive north',
    { type: 'dance', line: 1 },
    { type: 'move', line: 1, waypoints: [], etaMs: 1000 },
  ];

  for (const message of unreadable) {
    const rover = standInRover();

    rover.cycle.receive(message);
    rover.finishWork();

    assert.deepEqual(rover.routes, []);
    assert.deepEqual(rover.sent, []);
    assert.deepEqual(rover.log, ['↓ Got an unreadable instruction: waiting here']);
  }
});
