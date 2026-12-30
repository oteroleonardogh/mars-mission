import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadConfig } from './config.ts';

test('with nothing set, the app answers on port 8080 of this machine only', () => {
  const config = loadConfig({}, []);

  assert.equal(config.port, 8080);
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.mongoUri, undefined);
  assert.equal(config.dev, false);
});

test('HOST opens the app to other machines', () => {
  assert.equal(loadConfig({ HOST: '0.0.0.0' }, []).host, '0.0.0.0');
});

test('PORT, MONGODB_URI and --dev are still honored', () => {
  const config = loadConfig({ PORT: '3000', MONGODB_URI: 'mongodb://127.0.0.1/mars' }, ['--dev']);

  assert.equal(config.port, 3000);
  assert.equal(config.mongoUri, 'mongodb://127.0.0.1/mars');
  assert.equal(config.dev, true);
});

test('a PORT that is not a port is refused', () => {
  assert.throws(() => loadConfig({ PORT: 'eighty' }, []), /PORT must be a number/);
});
