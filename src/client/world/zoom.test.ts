import assert from 'node:assert/strict';
import { test } from 'node:test';

import { easeZoom, stepZoom, ZOOM_DIRECTION, ZOOM_STEP, type ZoomLimits } from './zoom.ts';

const WIDE: ZoomLimits = { min: 0.001, max: 1000 };
const FRAME_SECONDS = 1 / 60;
const TOLERANCE = 1e-9;

test('zooming in makes things one step bigger on screen', () => {
  assert.equal(stepZoom(10, ZOOM_DIRECTION.IN, WIDE), 10 * ZOOM_STEP);
});

test('zooming out makes them one step smaller', () => {
  assert.equal(stepZoom(10, ZOOM_DIRECTION.OUT, WIDE), 10 / ZOOM_STEP);
});

test('one step in and one step out come back to where it was', () => {
  const there = stepZoom(10, ZOOM_DIRECTION.IN, WIDE);
  assert.ok(Math.abs(stepZoom(there, ZOOM_DIRECTION.OUT, WIDE) - 10) < TOLERANCE);
});

test('the steps stop at the nearest and the farthest the view allows', () => {
  const limits: ZoomLimits = { min: 8, max: 12 };
  assert.equal(stepZoom(10, ZOOM_DIRECTION.IN, limits), 12);
  assert.equal(stepZoom(10, ZOOM_DIRECTION.OUT, limits), 8);
});

test('a step glides towards its zoom without passing it', () => {
  const closer = easeZoom(10, 20, FRAME_SECONDS);
  assert.ok(closer > 10 && closer < 20, `got ${closer}`);

  const farther = easeZoom(20, 10, FRAME_SECONDS);
  assert.ok(farther < 20 && farther > 10, `got ${farther}`);
});

test('the glide lands exactly on its zoom', () => {
  let zoom = 10;
  for (let frame = 0; frame < 120; frame++) zoom = easeZoom(zoom, 20, FRAME_SECONDS);
  assert.equal(zoom, 20);
});

test('no time passing leaves the zoom where it is', () => {
  assert.equal(easeZoom(10, 20, 0), 10);
});
