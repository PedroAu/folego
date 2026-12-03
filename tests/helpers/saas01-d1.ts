import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { drizzle } from 'drizzle-orm/d1';
import { migrate } from 'drizzle-orm/d1/migrator';
import { fileURLToPath } from 'node:url';
import type { CloudDatabase } from '../../server/saas/types.ts';

/** QA-only ephemeral workerd/D1. No network identity, persistent path or runtime auth override. */
export async function createIndependentD1() {
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: 'export default {fetch(){return new Response("Independent synthetic QA fixture")}}',
    compatibilityDate: '2026-01-01',
    d1Databases: ['QA_DB'],
  }));
  try {
    const native = await runtime.getD1Database('QA_DB');
    const orm = drizzle(native);
    const applyMigrations = () => migrate(orm, { migrationsFolder: fileURLToPath(new URL('../../drizzle/', import.meta.url)) });
    await applyMigrations();
    // Same prepare/bind/first/all/batch interface, executed by workerd rather than SQLite shim.
    const db: CloudDatabase = native;
    return { db, applyMigrations, dispose: () => runtime.dispose(),
      async reset() {
        const tables = ['account_current', 'account_history', 'account_mutations', 'migration_ledger',
          'auth_identities', 'accounts', 'rate_limit_buckets', 'cloud_current', 'cloud_history', 'cloud_mutations'];
        await native.batch(tables.map(table => native.prepare(`DELETE FROM ${table}`)));
      },
    };
  } catch (error) { await runtime.dispose(); throw error; }
}
