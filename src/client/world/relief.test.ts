import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createHeightField, heightAt, type HeightField, type PixelImage } from './relief.ts';

const SIZE = 120;
const AREA = { originX: 0, originZ: 0, width: SIZE, depth: SIZE } as const;
const GRID = { columns: SIZE + 1, rows: SIZE + 1 } as const;

type Color = readonly [red: number, green: number, blue: number];
const GROUND: Color = [180, 100, 40];
const BRIGHT_GROUND: Color = [225, 125, 50];
const DARK_GROUND: Color = [60, 32, 12];
const SUNLIT_WALL: Color = [255, 180, 110];
const WHITE: Color = [255, 255, 255];

function paint(colorAt: (x: number, y: number) => Color): PixelImage {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) data.set([...colorAt(x, y), 255], (y * SIZE + x) * 4);
  }
  return { width: SIZE, height: SIZE, data };
}

function fieldOf(colorAt: (x: number, y: number) => Color): HeightField {
  return createHeightField(paint(colorAt), AREA, GRID);
}

function spread(field: HeightField): number {
  return Math.max(...field.heights) - Math.min(...field.heights);
}

test('brighter terrain is higher', () => {
  const field = fieldOf((x) => (x < SIZE / 2 ? GROUND : BRIGHT_GROUND));
  assert.ok(heightAt(field, 100, 60) > heightAt(field, 20, 60) + 1);
});

test('a white label on flat terrain leaves no bump', () => {
  const field = fieldOf((x, y) => (x > 30 && x < 90 && y > 50 && y < 62 ? WHITE : GROUND));
  assert.ok(spread(field) < 0.01, `the field varies by ${spread(field)}`);
});

test('a flat image gives a flat field with real numbers', () => {
  const field = fieldOf(() => GROUND);
  assert.ok(field.heights.every(Number.isFinite));
  assert.ok(spread(field) < 0.01);
});

test('an image with nothing but label colors is flat too', () => {
  const field = fieldOf(() => WHITE);
  assert.ok(field.heights.every(Number.isFinite));
  assert.equal(spread(field), 0);
});

test('ground enclosed by a sharp wall is a crater with a raised rim', () => {
  // The wall is dark on one side and bright on the other, as the sun paints it.
  const field = fieldOf((x, y) => {
    const radius = Math.hypot(x - 60, y - 60);
    if (radius < 28 || radius > 32) return GROUND;
    return x < 60 ? DARK_GROUND : SUNLIT_WALL;
  });
  const plain = heightAt(field, 3, 3);
  assert.ok(heightAt(field, 60, 60) < plain - 3, 'the floor is below the plain');
  for (const [x, z] of [[27, 60], [93, 60], [60, 27], [60, 93]] as const) {
    assert.ok(heightAt(field, x, z) > plain, `the rim at ${x}, ${z} is above the plain`);
  }
});

test('heights are interpolated between samples and clamped outside the map', () => {
  const field: HeightField = {
    originX: 10,
    originZ: 20,
    width: 4,
    depth: 2,
    columns: 2,
    rows: 2,
    heights: new Float32Array([0, 4, 8, 12]),
  };
  assert.equal(heightAt(field, 10, 20), 0);
  assert.equal(heightAt(field, 12, 20), 2);
  assert.equal(heightAt(field, 10, 21), 4);
  assert.equal(heightAt(field, 12, 21), 6);
  assert.equal(heightAt(field, -100, -100), 0);
  assert.equal(heightAt(field, 100, 100), 12);
});
