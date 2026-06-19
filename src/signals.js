import db, { insertSignal, getByIdemKey, listSignals } from './db.js';
import { checkRateLimit } from './rateLimit.js';
import { withRetry } from './retry.js';

export async function postSignal(request, reply) {
  const { userId, type, payload } = request.body;
  const idempotencyKey = request.headers['idempotency-key'] || null;

  // Idempotent replay check FIRST — skip rate limiter on a cache hit
  if (idempotencyKey) {
    const existing = getByIdemKey(idempotencyKey);
    if (existing) {
      reply.header('X-Idempotent-Replay', 'true');
      return reply.code(200).send(existing);
    }
  }

  checkRateLimit(userId);

  try {
    const result = await withRetry(() =>
      insertSignal(userId, type, payload, idempotencyKey, Date.now())
    );
    const created = idempotencyKey
      ? getByIdemKey(idempotencyKey)
      : { id: result.lastInsertRowid, userId, type, payload, idempotencyKey: null };

    return reply.code(200).send(created);

  } catch (error) {
    // UNIQUE constraint hit = a concurrent request won the race on this key
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === 'SQLITE_CONSTRAINT') {
      const existing = getByIdemKey(idempotencyKey);
      if (existing) {
        reply.header('X-Idempotent-Replay', 'true');
        return reply.code(200).send(existing);
      }
    }
    return reply.code(503).send({ error: 'Service temporarily unavailable' });
  }
}

export function getSignals(request, reply) {
  const { userId, limit = '20' } = request.query;
  const rows = listSignals(userId, parseInt(limit, 10));
  return reply.code(200).send(rows);
}

export function healthz(request, reply) {
  db.prepare('SELECT 1').get();
  return reply.code(200).send({ ok: true });
}