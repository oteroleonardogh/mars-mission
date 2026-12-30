import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

import { Vector3 } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import { routeFrom } from '../../shared/path.ts';
import type { MapPoint } from '../../shared/protocol.ts';
import { deckOffset } from './egress.ts';
import { DECK_HEIGHT, FOOTPRINT_RADIUS } from './lander-size.ts';
import { MISSION_START, toMap, toWorld } from './map.ts';
import type { HeightAt } from './relief.ts';
import { SCALE } from './rover.ts';
import { createLeg, type Leg } from './route.ts';

const PROGRAM_FILE = path.resolve(import.meta.dirname, '../../../data/program-1.json');
const EDGE = FOOTPRINT_RADIUS * SCALE;
const STEPS = 2000;

const materials = { planned: new LineMaterial(), travelled: new LineMaterial() };
const site = toWorld(MISSION_START);
const ground: HeightAt = (x, z) => 0.1 * x - 0.05 * z;
const surface: HeightAt = (x, z) => ground(x, z) + deckOffset(Math.hypot(x - site.x, z - site.z));

/** The routes of the shipped program, each from the point the rover reports after the last one. */
async function shippedRoutes(): Promise<MapPoint[][]> {
  const steps = JSON.parse(await readFile(PROGRAM_FILE, 'utf8')) as { path?: string }[];
  const routes: MapPoint[][] = [];
  let location = MISSION_START;
  for (const { path: line } of steps) {
    if (line === undefined) continue;
    const route = routeFrom(location, line);
    routes.push(route);
    location = toMap(toWorld(route.at(-1) ?? location));
  }
  return routes;
}

/** How high above the ground the rover is along a leg. */
function heightsAboveGround(leg: Leg): number[] {
  const position = new Vector3();
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    leg.sample(step / STEPS, position);
    return position.y - ground(position.x, position.z);
  });
}

test('the rover stands at deck height in the middle of the lander', () => {
  assert.equal(deckOffset(0), DECK_HEIGHT * SCALE);
});

test('the lander adds no height at the edge of its footprint and beyond', () => {
  for (const distance of [EDGE, EDGE * 1.001, EDGE * 2, 1000]) {
    assert.equal(deckOffset(distance), 0);
  }
});

test('the way down is continuous, never rises and never goes below the ground', () => {
  let previous = deckOffset(0);
  for (let step = 1; step <= STEPS; step++) {
    const offset = deckOffset((step / STEPS) * EDGE * 1.2);
    assert.ok(offset >= 0, 'never below the ground');
    assert.ok(offset <= previous, 'never up again on the way out');
    assert.ok(previous - offset < 0.001, `no jump at step ${step}`);
    previous = offset;
  }
});

test('the first shipped move starts on the deck and ends on the ground without a jump', async () => {
  const [first = []] = await shippedRoutes();
  const heights = heightsAboveGround(createLeg(first, materials, surface));

  assert.ok(Math.abs((heights[0] ?? 0) - DECK_HEIGHT * SCALE) < 1e-9);
  assert.ok(Math.abs(heights.at(-1) ?? 1) < 1e-9);
  heights.slice(1).forEach((height, step) => {
    assert.ok(Math.abs(height - (heights[step] ?? 0)) < 0.002, `no jump at step ${step}`);
  });
});

test('every later shipped move stays on the ground, clear of the lander', async () => {
  const [, ...later] = await shippedRoutes();
  assert.equal(later.length, 5);
  for (const route of later) {
    for (const height of heightsAboveGround(createLeg(route, materials, surface))) {
      assert.ok(Math.abs(height) < 1e-9);
    }
  }
});

test('the lander changes only the height of a move, not its length, points or headings', async () => {
  const position = new Vector3();
  const flat = new Vector3();
  for (const route of await shippedRoutes()) {
    const over = createLeg(route, materials, surface);
    const without = createLeg(route, materials, ground);
    assert.equal(over.length, without.length);
    for (let step = 0; step <= 100; step++) {
      assert.equal(over.sample(step / 100, position), without.sample(step / 100, flat));
      assert.deepEqual(toMap(position), toMap(flat));
    }
  }
});
