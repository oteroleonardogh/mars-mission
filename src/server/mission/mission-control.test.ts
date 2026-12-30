import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toProgram } from './instruction.ts';
import { createRoverSession } from './mission-control.ts';
import { createInMemoryInstructionRepository } from './testing.ts';

test('a move is sent as a route that starts where the rover reported to be', async () => {
  const session = createRoverSession(createInMemoryInstructionRepository());

  const instruction = await session.nextInstruction({ x: 100, y: 50 });

  assert.deepEqual(instruction, {
    type: 'move',
    line: 1,
    waypoints: [
      { x: 100, y: 50 },
      { x: 110, y: 50 },
      { x: 110, y: 55 },
    ],
    etaMs: 1000,
  });
});

test('each report gets the following line, and null once the program is over', async () => {
  const session = createRoverSession(createInMemoryInstructionRepository());
  const here = { x: 0, y: 0 };

  await session.nextInstruction(here);

  assert.deepEqual(await session.nextInstruction(here), { type: 'take_picture', line: 2 });
  assert.deepEqual(await session.nextInstruction(here), { type: 'end_of_mission', line: 3 });
  assert.equal(await session.nextInstruction(here), null);
});

test('reports that arrive together get consecutive lines, never the same one', async () => {
  const session = createRoverSession(createInMemoryInstructionRepository());
  const here = { x: 0, y: 0 };

  const answers = await Promise.all([
    session.nextInstruction(here),
    session.nextInstruction(here),
    session.nextInstruction(here),
  ]);

  assert.deepEqual(
    answers.map((instruction) => instruction?.line),
    [1, 2, 3],
  );
});

test('every rover session runs the program from its first line', async () => {
  const repository = createInMemoryInstructionRepository();
  const first = createRoverSession(repository);
  await first.nextInstruction({ x: 0, y: 0 });

  const second = createRoverSession(repository);

  assert.equal((await second.nextInstruction({ x: 0, y: 0 }))?.line, 1);
});

test('a program file with an unknown instruction is rejected with its line', () => {
  assert.throws(
    () => toProgram(1, [{ type: 'take_picture' }, { type: 'dance' }]),
    /Program 1, line 2 is not a valid instruction/,
  );
});

test('a move without a path or a positive ETA is rejected', () => {
  assert.throws(() => toProgram(1, [{ type: 'move', ETA: 1000 }]), /line 1 is not a valid/);
  assert.throws(() => toProgram(1, [{ type: 'move', path: 'l1,1', ETA: 0 }]), /line 1/);
});

test('a move along a curve is rejected: the rover only drives straight legs', () => {
  assert.throws(() => toProgram(1, [{ type: 'move', path: 'c1,1,2,2,3,3', ETA: 1000 }]), /line 1/);
});

test('a program that is not a list is rejected', () => {
  assert.throws(() => toProgram(1, { type: 'take_picture' }), /must be a list of instructions/);
});

test('the program stops at a line that cannot be read, and never skips it', async () => {
  const asked: number[] = [];
  const session = createRoverSession({
    findNext: async (_program, afterLine) => {
      asked.push(afterLine);
      if (afterLine === 0) return { program: 1, line: 1, type: 'take_picture' };
      throw new Error('Program 1, line 2 is not a valid instruction');
    },
    list: async () => [],
  });
  const here = { x: 0, y: 0 };

  assert.equal((await session.nextInstruction(here))?.line, 1);
  await assert.rejects(session.nextInstruction(here), /line 2 is not a valid/);
  await assert.rejects(session.nextInstruction(here), /line 2 is not a valid/);
  assert.deepEqual(asked, [0, 1, 1]);
});
