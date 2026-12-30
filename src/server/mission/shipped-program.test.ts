import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

import { routeFrom } from '../../shared/path.ts';
import { INSTRUCTION_TYPE, type MapPoint } from '../../shared/protocol.ts';
import { toProgram } from './instruction.ts';

const PROGRAM_FILE = path.resolve(import.meta.dirname, '../../../data/program-1.json');
/** Where the rover lands on the map. */
const LANDING_SITE: MapPoint = { x: 238.8, y: 62.44 };

test('every move of the shipped program is a route the rover can drive', async () => {
  const steps: unknown = JSON.parse(await readFile(PROGRAM_FILE, 'utf8'));
  const moves = toProgram(1, steps).filter((step) => step.type === INSTRUCTION_TYPE.MOVE);
  assert.equal(moves.length, 6);

  let location = LANDING_SITE;
  for (const move of moves) {
    const waypoints = routeFrom(location, move.path ?? '');

    assert.ok(waypoints.length >= 2, `line ${move.line} goes somewhere`);
    for (const point of waypoints) {
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), `line ${move.line} has real points`);
    }
    location = waypoints.at(-1) ?? location;
  }

  // The last move ends at the southern end of the traverse map.
  assert.equal(location.x.toFixed(1), '314.5');
  assert.equal(location.y.toFixed(1), '756.2');
});
