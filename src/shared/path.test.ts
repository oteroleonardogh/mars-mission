import assert from 'node:assert/strict';
import { test } from 'node:test';

import { routeFrom, toWaypoints } from './path.ts';

/** Rounds away floating point noise so expectations stay readable. */
function rounded(points: { x: number; y: number }[]): [number, number][] {
  return points.map((point) => [Number(point.x.toFixed(2)), Number(point.y.toFixed(2))]);
}

test('relative segments accumulate from the starting point', () => {
  assert.deepEqual(rounded(toWaypoints('M10,20l5,5l-2,1')), [
    [10, 20],
    [15, 25],
    [13, 26],
  ]);
});

test('absolute segments jump to the given coordinates', () => {
  assert.deepEqual(rounded(toWaypoints('M0,0L240,63.6l0.96-0.96')), [
    [0, 0],
    [240, 63.6],
    [240.96, 62.64],
  ]);
});

test('a minus sign starts a new number, so "0.72-0.96" is two values', () => {
  assert.deepEqual(rounded(toWaypoints('M1,1l0.72-0.96')), [
    [1, 1],
    [1.72, 0.04],
  ]);
});

test('a segment with too few numbers is dropped, like Raphael did', () => {
  // Taken from program 1: "l-1.2" has a single number and never moved the rover.
  assert.deepEqual(rounded(toWaypoints('M10,10l0.72-0.96l-1.2-0.72l-1.2l-0.48,1.2')), [
    [10, 10],
    [10.72, 9.04],
    [9.52, 8.32],
    [9.04, 9.52],
  ]);
});

test('extra pairs after a command repeat that command', () => {
  assert.deepEqual(rounded(toWaypoints('M0,0l4,0,1,2,-1,-1')), [
    [0, 0],
    [4, 0],
    [5, 2],
    [4, 1],
  ]);
});

test('horizontal, vertical and close commands are supported', () => {
  assert.deepEqual(rounded(toWaypoints('M5,5h10v-3H0V0z')), [
    [5, 5],
    [15, 5],
    [15, 2],
    [0, 2],
    [0, 0],
    [5, 5],
  ]);
});

test('numbers may use exponents without being read as commands', () => {
  assert.deepEqual(rounded(toWaypoints('M0,0l1e1,2e0')), [
    [0, 0],
    [10, 2],
  ]);
});

test('curve commands are rejected: the rover only drives straight legs', () => {
  assert.throws(() => toWaypoints('M0,0c1,1,2,2,3,3'), /Unsupported path command "c"/);
});

test('routeFrom starts the stored path at the reported location', () => {
  assert.deepEqual(rounded(routeFrom({ x: 238.8, y: 62.44 }, 'l0.72-0.96')), [
    [238.8, 62.44],
    [239.52, 61.48],
  ]);
});
