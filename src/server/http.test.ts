import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';

import { createHttpApp } from './http.ts';
import type { InstructionRepository } from './mission/instruction.ts';
import { createInMemoryInstructionRepository, SAMPLE_PROGRAM } from './mission/testing.ts';

/** Serves the API on a free port and returns its base URL. */
async function serve(t: TestContext, repository: InstructionRepository): Promise<string> {
  const server = createHttpApp(repository).listen(0);
  t.after(() => server.close());
  await new Promise<void>((resolve) => server.once('listening', resolve));

  return `http://localhost:${(server.address() as AddressInfo).port}/api`;
}

test('GET /api/health answers ok', async (t) => {
  const api = await serve(t, createInMemoryInstructionRepository());

  const response = await fetch(`${api}/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('GET /api/programs/:program lists the instructions in order', async (t) => {
  const api = await serve(t, createInMemoryInstructionRepository());

  const response = await fetch(`${api}/programs/1`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), SAMPLE_PROGRAM);
});

test('an unknown program is a 404', async (t) => {
  const api = await serve(t, createInMemoryInstructionRepository());

  const response = await fetch(`${api}/programs/7`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Program 7 not found' });
});

test('a program number that is not a positive integer is a 400', async (t) => {
  const api = await serve(t, createInMemoryInstructionRepository());

  for (const program of ['0', '-1', '1.5', 'one']) {
    const response = await fetch(`${api}/programs/${program}`);

    assert.equal(response.status, 400, `program "${program}"`);
    assert.deepEqual(await response.json(), { error: 'Program should be > 0' });
  }
});

test('an unknown API route is a JSON 404', async (t) => {
  const api = await serve(t, createInMemoryInstructionRepository());

  const response = await fetch(`${api}/user`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});

test('a failing repository is reported as a 500 without leaking the cause', async (t) => {
  t.mock.method(console, 'error', () => {});
  const api = await serve(t, {
    findNext: async () => null,
    list: async () => {
      throw new Error('connection refused at 10.0.0.1');
    },
  });

  const response = await fetch(`${api}/programs/1`);

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Internal server error' });
});
