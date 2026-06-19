// src/rateLimit.js
import db from './db.js';

export function checkRateLimit(userId) {
  const minuteWindow = Math.floor(Date.now() / 60000);
  const limit = parseInt(process.env.RATE_LIMIT_PER_MIN || '5', 10);

  const stmt = db.prepare(`
    INSERT INTO rate_limits (user_id, window_minute, count)
    VALUES (?, ?, 1)
    ON CONFLICT (user_id, window_minute) DO UPDATE 
    SET count = rate_limits.count + 1
    WHERE rate_limits.count < ?
    RETURNING *;
  `);

  const result = stmt.get(userId, minuteWindow, limit);

  if (!result) {
    const error = new Error('Too Many Requests');
    error.statusCode = 429;
    throw error;
  }
  
  return true;
}