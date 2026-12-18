/** Small in-process reliability primitives. These are intentionally dependency-free. */
export class TTLCache {
  constructor({ maxEntries = 500, now = Date.now } = {}) {
    this.maxEntries = Math.max(1, Number(maxEntries) || 500);
    this.now = now;
    this.entries = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    const entry = this.entries.get(String(key));
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(String(key));
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    return structuredClone(entry.value);
  }

  set(key, value, ttlMs) {
    const ttl = Number(ttlMs);
    if (!Number.isFinite(ttl) || ttl <= 0) return;
    const cacheKey = String(key);
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, {
      value: structuredClone(value),
      expiresAt: this.now() + ttl
    });
    this.prune();
  }

  prune() {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value);
    }
  }

  stats() {
    this.prune();
    return { entries: this.entries.size, hits: this.hits, misses: this.misses };
  }
}

/** Fixed-window, per-client rate limit. Uses req.ip/socket address, not an
 * untrusted X-Forwarded-For header. Mount before body/file parsing middleware. */
export function createRateLimitMiddleware({
  windowMs = 15 * 60 * 1000,
  maxRequests = 10,
  message = 'Too many requests. Please try again later.',
  now = Date.now,
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown'
} = {}) {
  const buckets = new Map();
  const window = Math.max(1000, Number(windowMs) || 15 * 60 * 1000);
  const maximum = Math.max(1, Number(maxRequests) || 10);

  return (req, res, next) => {
    const current = now();
    const key = String(keyGenerator(req));
    let bucket = buckets.get(key);
    if (!bucket || current - bucket.startedAt >= window) {
      bucket = { startedAt: current, count: 0 };
      buckets.set(key, bucket);
    }
    if (bucket.count >= maximum) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.startedAt + window - current) / 1000));
      res.setHeader?.('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({ error: message, retryAfterSeconds });
    }
    bucket.count += 1;

    // Bound memory if a process receives traffic from many short-lived clients.
    if (buckets.size > 10000) {
      for (const [client, item] of buckets) {
        if (current - item.startedAt >= window) buckets.delete(client);
      }
      while (buckets.size > 10000) buckets.delete(buckets.keys().next().value);
    }
    return next();
  };
}

export function shouldFlagForHumanReview({ verdict, providerStatus = 'connected' } = {}) {
  const normalized = String(verdict || '').trim().toUpperCase();
  return ['UNVERIFIED', 'MIXED'].includes(normalized) || providerStatus !== 'connected';
}
