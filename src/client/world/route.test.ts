import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Vector3 } from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import { MAP_OFFSET } from './map.ts';
import { createLeg, type Leg } from './route.ts';

const materials = { planned: new LineMaterial(), travelled: new LineMaterial() };

/** A 10 unit drive to the east followed by a 20 unit drive to the south. */
function cornerLeg(): Leg {
  return createLeg(
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 20 },
    ],
    materials,
  );
}

/** How many pieces of the travelled line are drawn. */
function revealedPieces(leg: Leg): number {
  const travelled = leg.object.children[1] as Line2;
  return travelled.geometry.instanceCount;
}

function mapPosition(position: Vector3): [number, number] {
  return [
    Number((position.x - MAP_OFFSET.x).toFixed(2)),
    Number((position.z - MAP_OFFSET.y).toFixed(2)),
  ];
}

test('the length of a leg is the sum of its segments', () => {
  assert.equal(cornerLeg().length, 30);
});

test('sampling follows the route and reports the heading of each segment', () => {
  const leg = cornerLeg();
  const position = new Vector3();

  assert.equal(leg.sample(0, position), Math.PI / 2, 'east at the start');
  assert.deepEqual(mapPosition(position), [0, 0]);

  assert.equal(leg.sample(0.5, position), 0, 'south after the corner');
  assert.deepEqual(mapPosition(position), [10, 5]);

  leg.sample(1, position);
  assert.deepEqual(mapPosition(position), [10, 20]);
});

test('progress outside 0..1 is clamped to the ends of the route', () => {
  const leg = cornerLeg();
  const position = new Vector3();

  leg.sample(-1, position);
  assert.deepEqual(mapPosition(position), [0, 0]);

  leg.sample(7, position);
  assert.deepEqual(mapPosition(position), [10, 20]);
});

test('the travelled line grows with the drive and is complete on arrival', () => {
  const leg = cornerLeg();
  assert.equal(revealedPieces(leg), 0);

  leg.showProgress(0.5);
  const halfway = revealedPieces(leg);
  assert.ok(halfway > 0, 'something is drawn halfway');

  // Regression: arriving used to loop forever looking for one more piece.
  leg.showProgress(1);
  const arrived = revealedPieces(leg);
  assert.ok(arrived > halfway, 'more is drawn on arrival');

  leg.showProgress(1);
  assert.equal(revealedPieces(leg), arrived, 'arriving twice changes nothing');
});

test('a route that goes nowhere has no heading, no length and nothing to draw', () => {
  const leg = createLeg(
    [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ],
    materials,
  );
  const position = new Vector3(1, 2, 3);

  assert.equal(leg.length, 0);
  assert.equal(leg.sample(0.5, position), null);
  assert.deepEqual(position.toArray(), [1, 2, 3], 'the rover is left where it was');
  assert.equal(leg.object.children.length, 0);
  leg.showProgress(1);
});

test('both lines follow the surface while the length stays a flat map distance', () => {
  const slope = (x: number): number => x * 0.5;
  const leg = createLeg(
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ],
    materials,
    slope,
  );
  assert.equal(leg.length, 10);
  assert.equal(leg.object.children.length, 2);

  for (const line of leg.object.children as Line2[]) {
    const starts = line.geometry.getAttribute('instanceStart');
    assert.ok(starts.count > 1, 'the line has points between the waypoints');
    const lift = starts.getY(0) - slope(starts.getX(0));
    assert.ok(lift > 0, 'the line is above the surface');
    for (let piece = 0; piece < starts.count; piece++) {
      const above = starts.getY(piece) - slope(starts.getX(piece));
      assert.ok(Math.abs(above - lift) < 1e-4, `piece ${piece} is ${above} above the surface`);
    }
  }
});
