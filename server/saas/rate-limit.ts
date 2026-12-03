import { SaasError } from './types.ts';

export type RateCategory = 'admission' | 'health' | 'read' | 'mutation' | 'restore' | 'auth';
export type RateInput = {
  category: RateCategory;
  /** These are passed by the server adapter, never read from forwarded headers. */
  trustedIp?: string;
  provider?: string;
  subject?: string;
  accountId?: string;
  nowMs: number;
};
export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };
/** Implementations must enforce atomic limits across their actual deployment scope. */
export interface RateLimiter { consume(input: RateInput): Promise<RateDecision> }

export async function enforceRateLimit(limiter: RateLimiter | undefined, input: RateInput): Promise<void> {
  if (!limiter) throw new SaasError(503, 'RATE_LIMIT_UNAVAILABLE', 'O controle de acesso está indisponível.');
  let result: RateDecision;
  try { result = await limiter.consume(input); } catch { throw new SaasError(503, 'RATE_LIMIT_UNAVAILABLE', 'O controle de acesso está indisponível.'); }
  if (!result || typeof result.allowed !== 'boolean') throw new SaasError(503, 'RATE_LIMIT_UNAVAILABLE', 'O controle de acesso está indisponível.');
  if (!result.allowed) {
    if (!Number.isSafeInteger(result.retryAfterSeconds) || result.retryAfterSeconds < 1) throw new SaasError(503, 'RATE_LIMIT_UNAVAILABLE', 'O controle de acesso está indisponível.');
    throw new RateLimitError(result.retryAfterSeconds);
  }
}
export class RateLimitError extends SaasError {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(429, 'RATE_LIMITED', 'Aguarde antes de tentar novamente.'); this.retryAfterSeconds = retryAfterSeconds;
  }
}

import type { CloudDatabase } from './types.ts';
import { canonicalHash, statement } from './storage.ts';
export type RatePolicy = Record<RateCategory, { limit: number; windowMs: number }>;
const CATEGORIES: RateCategory[] = ['admission', 'health', 'read', 'mutation', 'restore', 'auth'];

/** No operational defaults: limits must be supplied by the environment after measurement. */
export function readRatePolicy(value: unknown): RatePolicy {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('policy');
    const policy = parsed as RatePolicy;
    if (Object.keys(policy).length !== CATEGORIES.length || CATEGORIES.some(key => {
      const bucket = policy[key];
      return !bucket || Object.keys(bucket).sort().join(',') !== 'limit,windowMs'
        || !Number.isSafeInteger(bucket.limit) || bucket.limit < 1
        || !Number.isSafeInteger(bucket.windowMs) || bucket.windowMs < 1;
    })) throw new Error('policy');
    return policy;
  } catch { throw new SaasError(503, 'RATE_LIMIT_UNAVAILABLE', 'O controle de acesso está indisponível.'); }
}

/** D1 serializes each batch transaction. Independent Workers share the same durable counters. */
export class D1RateLimiter implements RateLimiter {
  db: CloudDatabase;
  policy: RatePolicy;
  constructor(db: CloudDatabase, policy: RatePolicy) { this.db = db; this.policy = readRatePolicy(policy); }
  async consume(input: RateInput): Promise<RateDecision> {
    const rule = this.policy[input.category];
    if (!rule || !Number.isSafeInteger(input.nowMs) || input.nowMs < 0) throw new Error('Invalid clock or policy');
    const window = Math.floor(input.nowMs / rule.windowMs), expiresAt = (window + 1) * rule.windowMs;
    const dimensions: unknown[] = [];
    if (input.category === 'admission' || input.category === 'health') {
      // Explicit global ceilings have independent policies; never fall back to them for a principal quota.
      dimensions.push(['global']);
    } else {
      const present = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
      if (present(input.trustedIp)) dimensions.push(['ip', input.trustedIp]);
      if (present(input.provider) && present(input.subject)) dimensions.push(['identity', input.provider, input.subject]);
      if (present(input.accountId)) dimensions.push(['account', input.accountId]);
      if (!dimensions.length) throw new Error('No trusted rate dimension');
    }
    // Retire the old implicit shared buckets without requiring a data migration.
    const keys = await Promise.all(dimensions.map(dimension => canonicalHash(['rate-v2', input.category, dimension, window])));
    const results = await this.db.batch([
      ...keys.map(key => statement(this.db, `INSERT INTO rate_limit_buckets (bucket_key, hits, expires_at) VALUES (?, 1, ?)
        ON CONFLICT (bucket_key) DO UPDATE SET hits = hits + 1 RETURNING hits`, key, expiresAt)),
      // Bounded expiration avoids an unbounded maintenance scan on the request path.
      statement(this.db, `DELETE FROM rate_limit_buckets WHERE bucket_key IN
        (SELECT bucket_key FROM rate_limit_buckets WHERE expires_at <= ? ORDER BY expires_at LIMIT 100)`, input.nowMs),
    ]);
    if (results.some(row => !row.success) || results.slice(0, keys.length).some(row => !Number.isSafeInteger(row.results?.[0]?.hits))) throw new Error('Limiter storage');
    const denied = results.slice(0, keys.length).some(row => (row.results![0].hits as number) > rule.limit);
    return denied ? { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - input.nowMs) / 1000)) } : { allowed: true };
  }
}
