import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { emptyState } from './core.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import type { CloudDatabase, CloudResult, CloudStatement } from '../server/cloud.ts';

type Value = string | number | null;
type Row = Record<string, unknown>;

/** SQLite fixture for the CLI/tests only. Never imported by hosted API routes. */
export class LocalCloudDatabase implements CloudDatabase {
  sqlite: DatabaseSync;
  constructor(filename = ':memory:') { this.sqlite = new DatabaseSync(filename); }
  prepare(sql: string): CloudStatement {
    return new LocalStatement(this, sql);
  }
  async batch(statements: CloudStatement[]): Promise<CloudResult[]> {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map(statement => {
        if (!(statement instanceof LocalStatement) || statement.db !== this) throw new Error('Invalid local statement');
        return { results: this.sqlite.prepare(statement.sql).all(...statement.values) as Row[], success: true };
      });
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
  close() { this.sqlite.close(); }
}
class LocalStatement implements CloudStatement {
  db: LocalCloudDatabase;
  sql: string;
  values: Value[];
  constructor(db: LocalCloudDatabase, sql: string, values: Value[] = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values: Value[]): CloudStatement { return new LocalStatement(this.db, this.sql, values); }
  async first<T = Row>(): Promise<T | null> { return (this.db.sqlite.prepare(this.sql).get(...this.values) as T | undefined) ?? null; }
  async all<T = Row>(): Promise<{ results: T[]; success: boolean }> { return { results: this.db.sqlite.prepare(this.sql).all(...this.values) as T[], success: true }; }
}

/** Explicit fixture setup outside request handling, using the generated schema. */
export async function applyLocalCloudMigrations(db: LocalCloudDatabase) {
  const directory = fileURLToPath(new URL('../drizzle/', import.meta.url));
  const files = (await readdir(directory)).filter(file => file.endsWith('.sql')).sort();
  if (!files.length) throw new Error('Gere as migrations antes de executar a CLI cloud.');
  for (const file of files) db.sqlite.exec(await readFile(resolve(directory, file), 'utf8'));
}

async function smoke() {
  const db = new LocalCloudDatabase();
  await applyLocalCloudMigrations(db);
  const context = { db, userId: 'local-cli-fixture' };
  const call = (path: string, method = 'GET', body?: unknown) => handleCloudRequest(new Request(`https://fixture.local/api/cloud/${path}`, {
    method, ...(body ? { headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: JSON.stringify(body) } : {}),
  }), context);
  try {
    const health = await call('health');
    if (health.status !== 200) throw new Error('Schema cloud não está pronto.');
    const initial = await (await call('snapshot')).json() as { revision: number; snapshot: unknown };
    if (initial.revision !== 0 || initial.snapshot !== null) throw new Error('Nuvem inicial deve estar ausente.');
    const state = emptyState();
    state.transactions.push({ id: 'fixture-income', description: 'Teste sintético CLI', amountCents: 12500, type: 'income', date: '2026-10-12', category: 'Renda', source: 'manual' });
    const operation = { expectedUserId: context.userId, baseRevision: 0, mutationId: randomUUID(), snapshot: state, reason: 'migration' };
    if ((await call('snapshot', 'PUT', operation)).status !== 200) throw new Error('Falha de gravação inicial.');
    const retry = await (await call('snapshot', 'PUT', operation)).json() as { revision: number };
    if (retry.revision !== 1) throw new Error('Retry criou uma revisão duplicada.');
    const attempts = await Promise.all([
      call('snapshot', 'PUT', { ...operation, baseRevision: 1, mutationId: randomUUID() }),
      call('snapshot', 'PUT', { ...operation, baseRevision: 1, mutationId: randomUUID() }),
    ]);
    if (attempts.map(value => value.status).sort().join(',') !== '200,409') throw new Error('A concorrência não foi protegida.');
    const restore = await (await call('restore', 'POST', { expectedUserId: context.userId, baseRevision: 2, restoreRevision: 1, mutationId: randomUUID() })).json() as { revision: number };
    if (restore.revision !== 3) throw new Error('A restauração não criou uma revisão.');
    const history = await (await call('history')).json() as { history: unknown[] };
    if (history.history.length !== 3) throw new Error('Histórico inconsistente.');
    console.log(JSON.stringify({ mode: 'sqlite-fixture', ready: true, cas: 'pass', retry: 'pass', restore: 'pass', revisions: 3, realUserData: false }));
  } finally { db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] !== 'smoke') {
    console.log('Uso: npm run cli:cloud -- smoke\nExercita schema, API, CAS, retry e restauração em SQLite temporário, sem dados reais ou autenticação hospedada.');
  } else {
    smoke().catch(() => { console.error('O smoke local da nuvem falhou. Execute os testes cloud para diagnóstico.'); process.exitCode = 1; });
  }
}
