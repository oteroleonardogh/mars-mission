import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';

import mongoose from 'mongoose';

import { connectDatabase, type Database } from '../db.ts';
import {
  createMongooseInstructionRepository,
  seedProgram,
} from './mongoose-instruction-repository.ts';

// These tests run against a real MongoDB, started in memory for the occasion.
let database: Database;
let steps: unknown;

before(async () => {
  database = await connectDatabase(undefined);
  const programFile = new URL('../../../data/program-1.json', import.meta.url);
  steps = JSON.parse(await readFile(programFile, 'utf8'));
});

after(() => database.close());

test('the shipped program is stored once, however many times the app starts', async () => {
  assert.equal(await seedProgram(1, steps), true);
  assert.equal(await seedProgram(1, steps), false);

  const program = await createMongooseInstructionRepository().list(1);

  assert.equal(program.length, 11);
  assert.deepEqual(
    program.map((instruction) => instruction.line),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  );
});

test('documents keep the shape the original app stored', async () => {
  const [first, second] = await createMongooseInstructionRepository().list(1);

  assert.deepEqual(first, {
    program: 1,
    line: 1,
    type: 'move',
    path: 'l0.72-0.96l-1.2-0.72l-1.2l-0.48,1.2l0.96,1.2l0.72,0.96',
    ETA: 7000,
  });
  assert.deepEqual(second, { program: 1, line: 2, type: 'take_picture' });
});

test('findNext walks the program in line order and ends with null', async () => {
  const repository = createMongooseInstructionRepository();

  assert.equal((await repository.findNext(1, 0))?.line, 1);
  assert.equal((await repository.findNext(1, 1))?.type, 'take_picture');
  assert.equal((await repository.findNext(1, 10))?.type, 'end_of_mission');
  assert.equal(await repository.findNext(1, 11), null);
});

test('a program that was never stored is empty', async () => {
  const repository = createMongooseInstructionRepository();

  assert.deepEqual(await repository.list(2), []);
  assert.equal(await repository.findNext(2, 0), null);
});

test('a malformed document is refused with its place in the program, however it got there', async () => {
  // Straight into the collection, as someone editing the database by hand would do.
  await mongoose.connection.collection('instructions').insertMany([
    { program: 9, line: 1, type: 'take_picture' },
    { program: 9, line: 2, type: 'dance' },
    { program: 9, line: 3, type: 'move', ETA: 1000 },
  ]);
  const repository = createMongooseInstructionRepository();

  assert.equal((await repository.findNext(9, 0))?.type, 'take_picture');
  await assert.rejects(repository.findNext(9, 1), /Program 9, line 2 is not a valid instruction/);
  await assert.rejects(repository.findNext(9, 2), /Program 9, line 3 is not a valid instruction/);
  await assert.rejects(repository.list(9), /Program 9, line 2 is not a valid instruction/);
});
