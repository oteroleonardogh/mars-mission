import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGate } from './landing-gate.ts';

test('what arrives during the landing waits, and is delivered once in the order it came', () => {
  const delivered: number[] = [];
  const gate = createGate<number>((item) => delivered.push(item));
  gate.close();
  gate.pass(1);
  gate.pass(2);
  assert.deepEqual(delivered, []);

  gate.open();
  gate.open();
  assert.deepEqual(delivered, [1, 2]);
});

test('what arrives after the landing is delivered at once', () => {
  const delivered: number[] = [];
  const gate = createGate<number>((item) => delivered.push(item));
  gate.open();
  gate.pass(3);
  assert.deepEqual(delivered, [3]);
});

test('a new landing forgets what the previous one was holding', () => {
  const delivered: number[] = [];
  const gate = createGate<number>((item) => delivered.push(item));
  gate.close();
  gate.pass(1);
  gate.close();
  gate.pass(2);
  gate.open();
  assert.deepEqual(delivered, [2]);
});
