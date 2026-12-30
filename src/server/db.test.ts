import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectDatabase } from './db.ts';

// Made-up credentials: the test checks that they never reach the error message.
const USER = 'rover';
const PASSWORD = 'not-a-real-password';
// Nothing listens on port 1, so the connection fails as it would with a wrong MONGODB_URI.
const UNREACHABLE = `mongodb://${USER}:${PASSWORD}@127.0.0.1:1/mars_mission`;
const TIMEOUT_MS = 300;

test('an unreachable MongoDB is explained in one message that says what to do', async () => {
  await assert.rejects(connectDatabase(UNREACHABLE, TIMEOUT_MS), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Cannot reach MongoDB at 127\.0\.0\.1:1\/mars_mission/);
    assert.match(error.message, /MONGODB_URI/);
    return true;
  });
});

test('the message about an unreachable MongoDB leaves the credentials out', async () => {
  await assert.rejects(connectDatabase(UNREACHABLE, TIMEOUT_MS), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message.includes(USER), false);
    assert.equal(error.message.includes(PASSWORD), false);
    return true;
  });
});
