export async function withRetry(fn, { retries = 4, baseDelay = 50, maxDelay = 800 } = {}) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return fn();
    } catch (error) {
      if (!error.transient) throw error;
      lastError = error;
      const cap = Math.min(maxDelay, baseDelay * 2 ** attempt);
      const jitter = Math.random() * cap;
      await new Promise((r) => setTimeout(r, jitter));
    }
  }
  throw lastError;
}