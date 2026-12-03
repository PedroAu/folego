import type { CloudDatabase, SqlValue } from './types.ts';
import { SaasError } from './types.ts';

export function statement(db: CloudDatabase, sql: string, ...values: SqlValue[]) { return db.prepare(sql).bind(...values); }

/** Stable integrity hash; intentionally distinct from legacy JSON.stringify receipt hashes. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new SaasError(503, 'INTEGRITY_INVALID', 'Não foi possível validar a integridade.');
  return encoded;
}
export async function canonicalHash(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
