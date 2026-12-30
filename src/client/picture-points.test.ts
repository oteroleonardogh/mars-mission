import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addPictureAt, type PicturePoint } from './picture-points.ts';

const CRATER = { x: 238.8, y: 62.44 };
const DUNE = { x: 101.5, y: 300 };

/** Adds pictures 1, 2, 3... at the given points, in that order. */
function takePicturesAt(...points: PicturePoint['point'][]): readonly PicturePoint[] {
  let taken: readonly PicturePoint[] = [];
  points.forEach((point, index) => {
    taken = addPictureAt(taken, point, index + 1);
  });
  return taken;
}

test('a picture at a new point makes a new marker', () => {
  assert.deepEqual(takePicturesAt(CRATER), [{ point: CRATER, pictures: [1] }]);
});

test('a picture at exactly the same point joins its marker, in the order taken', () => {
  assert.deepEqual(takePicturesAt(CRATER, { ...CRATER }, { ...CRATER }), [
    { point: CRATER, pictures: [1, 2, 3] },
  ]);
});

test('points keep the order they were first seen', () => {
  assert.deepEqual(takePicturesAt(CRATER, DUNE, CRATER), [
    { point: CRATER, pictures: [1, 3] },
    { point: DUNE, pictures: [2] },
  ]);
});

test('two points that differ in the second decimal are different points', () => {
  const nextToCrater = { x: CRATER.x, y: 62.45 };
  assert.deepEqual(takePicturesAt(CRATER, nextToCrater), [
    { point: CRATER, pictures: [1] },
    { point: nextToCrater, pictures: [2] },
  ]);
});
