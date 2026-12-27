import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Box3, InstancedMesh, Matrix4, Vector3 } from 'three';

import { createLander, type Lander } from './lander.ts';
import { AIRBAG_CLUSTER_DIAMETER, DECK_HEIGHT } from './lander-size.ts';
import { LANDING_SECONDS, landingAt } from './landing.ts';
import type { HeightAt } from './relief.ts';
import { SCALE } from './rover.ts';

const SLOPE = 0.1;
const slope: HeightAt = (x) => x * SLOPE;
const site = new Vector3(20, slope(20, 0), 30);
const squareToSlope = new Vector3(-SLOPE, 1, 0).normalize();
const FRAME_SECONDS = 1 / 60;

/** Plays the landing up to a moment, frame by frame like the page does. */
function playTo(lander: Lander, end: number): void {
  for (let time = 0; time < end; time += FRAME_SECONDS) lander.show(landingAt(time), FRAME_SECONDS);
  lander.show(landingAt(end), 0);
  lander.object.updateMatrixWorld(true);
}

/** The box around all the airbags, in world space. */
function airbagBox(lander: Lander): Box3 {
  const box = new Box3();
  const matrix = new Matrix4();
  lander.object.traverse((part) => {
    if (!(part instanceof InstancedMesh)) return;
    part.geometry.computeBoundingSphere();
    for (let lobe = 0; lobe < part.count; lobe++) {
      part.getMatrixAt(lobe, matrix);
      const center = new Vector3().applyMatrix4(matrix.premultiply(part.matrixWorld));
      const radius = matrix.getMaxScaleOnAxis();
      box.expandByPoint(center.clone().subScalar(radius));
      box.expandByPoint(center.clone().addScalar(radius));
    }
  });
  return box;
}

test('the lander ends exactly on the site, with its deck at deck height, also on a slope', () => {
  const lander = createLander(site, squareToSlope, slope);
  playTo(lander, LANDING_SECONDS);
  assert.ok(Math.abs(lander.deck.x - site.x) < 1e-9);
  assert.ok(Math.abs(lander.deck.y - site.y - DECK_HEIGHT * SCALE) < 1e-9);
  assert.ok(Math.abs(lander.deck.z - site.z) < 1e-9);
});

test('the airbag cluster has its real size, and rests on the ground without sinking in', () => {
  const flat: HeightAt = () => 0;
  const lander = createLander(new Vector3(), new Vector3(0, 1, 0), flat);
  playTo(lander, 0);
  const width = airbagBox(lander).getSize(new Vector3());
  assert.ok(Math.max(width.x, width.y, width.z) <= AIRBAG_CLUSTER_DIAMETER * SCALE + 1e-6);
  assert.ok(Math.max(width.x, width.y, width.z) > AIRBAG_CLUSTER_DIAMETER * SCALE * 0.85);

  for (let time = 0; landingAt(time).inflation === 1; time += 0.05) {
    playTo(lander, time);
    const gap = airbagBox(lander).min.y - landingAt(time).altitude * SCALE;
    assert.ok(Math.abs(gap) < 1e-3, `the lowest bag is ${gap} off at ${time} s`);
  }
});

test('a lander aimed in time opens with a gap between two petals at the first heading', () => {
  const heading = 2.5;
  const lander = createLander(site, new Vector3(0, 1, 0), () => site.y);
  lander.aim(heading);
  playTo(lander, LANDING_SECONDS);

  const exit = new Vector3(Math.sin(heading), 0, Math.cos(heading));
  const angles: number[] = [];
  lander.object.traverse((part) => {
    // The hinge of each side petal is the only part turned down by the slope of the ramp.
    if (part.rotation.x <= 0 || part.position.z <= 0) return;
    const along = new Vector3(0, 0, 1).transformDirection(part.matrixWorld).setY(0);
    angles.push(along.angleTo(exit));
  });
  assert.equal(angles.length, 3);
  assert.ok(Math.min(...angles) > Math.PI / 3 - 0.02, 'the closest petals are 60 degrees away');
});

test('an open lander is never turned', () => {
  const lander = createLander(site, squareToSlope, slope);
  playTo(lander, LANDING_SECONDS);
  const before = lander.object.children[0]?.quaternion.clone();
  lander.aim(1);
  lander.show(landingAt(LANDING_SECONDS), 1);
  assert.deepEqual(lander.object.children[0]?.quaternion.toArray(), before?.toArray());
});
