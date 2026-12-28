import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CustomBlending, OneMinusSrcAlphaFactor, SrcAlphaFactor } from 'three';

import { createGroundMarkMaterial, DRAW_ORDER } from './ground-mark.ts';

/** What three.js gives an object that asks for no place in the draw order: the rover, the route. */
const DEFAULT_ORDER = 0;

test('a ground mark is drawn after the terrain and before everything else', () => {
  assert.ok(DRAW_ORDER.TERRAIN < DRAW_ORDER.GROUND_MARK);
  assert.ok(DRAW_ORDER.GROUND_MARK < DEFAULT_ORDER);
});

test('a ground mark lets the ground show through it', () => {
  const material = createGroundMarkMaterial(0xff0000, 0.4);
  assert.equal(material.opacity, 0.4);
  assert.equal(material.blending, CustomBlending);
  assert.equal(material.blendSrc, SrcAlphaFactor);
  assert.equal(material.blendDst, OneMinusSrcAlphaFactor);
});

test('a ground mark stays out of the pass three.js draws after the rover', () => {
  assert.equal(createGroundMarkMaterial(0xff0000, 0.4).transparent, false);
});

test('a ground mark hides nothing that is drawn later', () => {
  assert.equal(createGroundMarkMaterial(0xff0000, 0.4).depthWrite, false);
});
