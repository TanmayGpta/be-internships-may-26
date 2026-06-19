import test from 'node:test';
import assert from 'node:assert';
import { buildServer } from '../src/server.js';

test('Concurrency Strategy: Atomic Idempotency', async (t) => {
  const app = buildServer();
  await app.ready();

  const idempotencyKey = `idem-test-${Date.now()}`;
  const payload = { userId: 'user-1', type: 'test', payload: 'data' };

  const requests = Array.from({ length: 10 }).map(() =>
    app.inject({
      method: 'POST',
      url: '/v1/signals',
      headers: {
        'idempotency-key': idempotencyKey,
        'x-api-key': process.env.API_KEY || 'change-me'
      },
      payload
    })
  );

  const responses = await Promise.all(requests);

  const ids = new Set(responses.map(r => JSON.parse(r.body).id));

  assert.strictEqual(ids.size, 1, 'All responses must reference the same signal id');
  assert.strictEqual(responses.length, 10);

  await app.close();
});

test('Concurrency Strategy: Rate Limiter', async (t) => {
  const app = buildServer();
  await app.ready();

  const userId = `user-limit-test-${Date.now()}`;
  const payload = { userId, type: 'test', payload: 'data' };

  const requests = Array.from({ length: 6 }).map(() =>
    app.inject({
      method: 'POST',
      url: '/v1/signals',
      headers: {
        'x-api-key': process.env.API_KEY || 'change-me'
      },
      payload
    })
  );

  const responses = await Promise.all(requests);

  console.log(responses.map(r => ({ status: r.statusCode, body: r.body })));

  const successful = responses.filter(r => r.statusCode === 200);
  const limited = responses.filter(r => r.statusCode === 429);

  assert.strictEqual(successful.length, 5, 'Exactly 5 requests should pass');
  assert.strictEqual(limited.length, 1, 'Exactly 1 request should be 429');

  await app.close();
});