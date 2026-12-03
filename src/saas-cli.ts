import { lstat, mkdir, realpath, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { migrate } from 'drizzle-orm/sqlite-proxy/migrator';
import { LocalCloudDatabase } from './cloud-cli.ts';
import { resolveAccount, findAccount } from '../server/saas/identity.ts';
import { migrationPreflight, migrateLegacy, verifyMigration, rollbackMigration } from '../server/saas/migration.ts';
import { MIGRATION_NAME, SaasError, UUID } from '../server/saas/types.ts';
import type { VerifiedIdentity } from '../server/saas/types.ts';
import { readSaasFlags } from '../server/saas/flags.ts';
import { createSaasObservability, emitObservation } from '../server/saas/observability.ts';
import type { InternalIds, Observation, SaasObservability } from '../server/saas/observability.ts';

/** Node SQLite synthetic fixture only. Hosted routes never import this module. */
export class LocalSaasDatabase extends LocalCloudDatabase {
  constructor(filename = ':memory:') { super(filename); this.sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000'); }
}

/** Official Drizzle migrator with its migration journal; repeated calls apply no DDL twice. */
export async function applyLocalSaasMigrations(db: LocalSaasDatabase) {
  const adapter = drizzle(async (query, params, method) => {
    const prepared = db.sqlite.prepare(query);
    if (method === 'run') { prepared.run(...params); return { rows: [] }; }
    prepared.setReturnArrays(true);
    return { rows: prepared.all(...params) };
  });
  await migrate(adapter, async queries => {
    if (!queries.length) return;
    db.sqlite.exec('BEGIN IMMEDIATE');
    try { for (const query of queries) db.sqlite.exec(query); db.sqlite.exec('COMMIT'); }
    catch (error) { db.sqlite.exec('ROLLBACK'); throw error; }
  }, { migrationsFolder: fileURLToPath(new URL('../drizzle/', import.meta.url)) });
}
const fixtureDirectory = fileURLToPath(new URL('../.tmp/saas-01-fixtures/', import.meta.url));
async function fixturePath(name: string): Promise<string> {
  if (!/^[a-zA-Z0-9_-]{1,80}\.sqlite$/.test(name)) throw new SaasError(400, 'CLI_ARGUMENT_INVALID', 'Use um nome de fixture SQLite local.');
  await mkdir(fixtureDirectory, { recursive: true });
  // Canonicalize ancestors while keeping the fixture directory itself under the expected parent.
  const parent = await realpath(resolve(fixtureDirectory, '..'));
  const canonicalDirectory = resolve(parent, 'saas-01-fixtures');
  if ((await lstat(fixtureDirectory)).isSymbolicLink() || await realpath(fixtureDirectory) !== canonicalDirectory) throw new SaasError(403, 'CLI_PATH_INVALID', 'A pasta de fixtures não pode ser redirecionada.');
  const filename = resolve(canonicalDirectory, name);
  // Existing files must also remain inside the private fixture directory.
  try { if ((await lstat(filename)).isSymbolicLink() || await realpath(filename) !== filename) throw new SaasError(403, 'CLI_PATH_INVALID', 'A fixture não pode ser redirecionada.'); }
  catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error; }
  return filename;
}
async function backupAndRestoreCheck(db: LocalSaasDatabase, filename: string) {
  const backup = `${filename}.backup.sqlite`;
  await rm(backup, { force: true });
  db.sqlite.prepare('VACUUM INTO ?').run(backup);
  const restored = new LocalSaasDatabase(backup);
  try {
    const integrity = restored.sqlite.prepare('PRAGMA integrity_check').get();
    if (!integrity || Object.values(integrity)[0] !== 'ok' || restored.sqlite.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Invalid backup');
    for (const table of ['cloud_current','cloud_history','cloud_mutations','accounts','auth_identities','account_current','account_history','account_mutations','account_mutation_protocols','migration_ledger']) {
      const original = db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all();
      const copy = restored.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all();
      if (JSON.stringify(original) !== JSON.stringify(copy)) throw new Error('Backup diverged');
    }
  } finally { restored.close(); }
  return true;
}
function argsOf(argv: string[]) {
  const [command = 'help', ...rest] = argv;
  const options: Record<string, string | boolean> = {};
  const switches = new Set(['synthetic','resume']);
  const values = new Set(['fixture','identity','confirm-account','confirm-manifest','operator','reason','correlation-id']);
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index];
    if (!arg.startsWith('--') || options[arg.slice(2)] !== undefined) throw new SaasError(400, 'CLI_ARGUMENT_INVALID', 'Argumento da CLI inválido.');
    const key = arg.slice(2);
    if (switches.has(key)) options[key] = true;
    else if (values.has(key) && rest[index + 1] && !rest[index + 1].startsWith('--')) options[key] = rest[++index];
    else throw new SaasError(400, 'CLI_ARGUMENT_INVALID', 'Argumento da CLI inválido.');
  }
  return { command, options };
}
export type CliResult = { exitCode: number; output: Record<string, unknown> };
const cliObservability = createSaasObservability(line => { process.stderr.write(`${line}\n`); });
const COMMAND_STAGE: Record<string, Observation['stage']> = { provision: 'provision', inspect: 'resolve', preflight: 'preflight', migrate: 'migrate', verify: 'verify', rollback: 'rollback' };

/** No env/secrets/provider access: every operation is scoped to a marked synthetic local SQLite fixture. */
export async function runSaasCli(argv: string[], options: { observer?: SaasObservability } = {}): Promise<CliResult> {
  const correlationId = crypto.randomUUID(), started = performance.now();
  const observability = { observer: options.observer ?? cliObservability, correlationId };
  const ids: InternalIds = {};
  let stage: Observation['stage'] = 'run', status = 200, failureCode: string | undefined;
  let db: LocalSaasDatabase | undefined;
  try {
    const { command, options } = argsOf(argv);
    stage = COMMAND_STAGE[command] ?? 'run';
    if (command === 'help') return { exitCode: 0, output: { commands: ['preflight','provision','inspect','migrate','verify','rollback'], usage: 'npm run cli:saas -- <command> --synthetic --fixture rehearsal.sqlite --identity fixture-a', confirmation: 'migrate --confirm-account <uuid> --confirm-manifest <sha256>', exitCodes: { success: 0, validation: 2, blocked: 3, unavailable: 4 }, realUserData: false } };
    if (!['preflight','provision','inspect','migrate','verify','rollback'].includes(command) || options.synthetic !== true) throw new SaasError(400, 'CLI_SYNTHETIC_REQUIRED', 'A CLI exige comando válido e --synthetic.');
    const identityKey = options.identity ?? 'fixture-a';
    if (typeof identityKey !== 'string' || !/^fixture-[a-zA-Z0-9_-]{1,64}$/.test(identityKey)) throw new SaasError(400, 'CLI_IDENTITY_INVALID', 'Use uma identidade sintética fixture-*.');
    const filename = await fixturePath(String(options.fixture ?? 'rehearsal.sqlite'));
    db = new LocalSaasDatabase(filename);
    await applyLocalSaasMigrations(db);
    const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject: `synthetic:${identityKey}`, emailVerified: false };
    const flags = readSaasFlags({});
    if (command === 'provision') {
      const account = await resolveAccount(db, identity, { allowProvision: true, observability });
      ids.accountId = account.accountId; ids.identityId = account.identityId;
      return { exitCode: 0, output: { command, correlationId, mode: 'sqlite-fixture', accountId: account.accountId, status: account.status, provider: account.provider, realUserData: false } };
    }
    const account = await findAccount(db, identity, observability);
    if (!account) throw new SaasError(403, 'CLI_ACCOUNT_MISSING', 'Provisione primeiro a conta sintética.');
    ids.accountId = account.accountId; ids.identityId = account.identityId;
    if (command === 'inspect') return { exitCode: 0, output: { command, correlationId, accountId: account.accountId, status: account.status, provider: account.provider, emailVerified: account.emailVerified, realUserData: false } };
    const preflight = await migrationPreflight(db, identity, account, observability);
    if (command === 'preflight') {
      const backupVerified = await backupAndRestoreCheck(db, filename);
      return { exitCode: 0, output: { command, correlationId, migration: MIGRATION_NAME, mode: 'sqlite-fixture', accountId: account.accountId, manifest: preflight, backupVerified, flags, realUserData: false } };
    }
    let result: unknown;
    if (command === 'migrate') {
      if (options['confirm-account'] !== account.accountId || options['confirm-manifest'] !== preflight.hash) throw new SaasError(409, 'MIGRATION_CONFIRMATION_REQUIRED', 'Confirme a conta e o hash do preflight.');
      const backupVerified = await backupAndRestoreCheck(db, filename);
      result = await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified }, { resume: options.resume === true, observability });
    } else if (command === 'verify') result = await verifyMigration(db, identity, account, observability);
    else {
      const auditId = options['correlation-id'];
      if (typeof auditId !== 'string' || !UUID.test(auditId)) throw new SaasError(400, 'ROLLBACK_AUDIT_REQUIRED', 'Informe correlation ID UUID para o rollback.');
      result = await rollbackMigration(db, identity, account, { operator: String(options.operator ?? ''), reason: String(options.reason ?? ''), correlationId: auditId }, { resume: options.resume === true, observability });
    }
    return { exitCode: 0, output: { command, correlationId, mode: 'sqlite-fixture', result, realUserData: false } };
  } catch (error) {
    const code = error instanceof SaasError ? error.code : 'CLI_UNAVAILABLE';
    status = error instanceof SaasError ? error.status : 503; failureCode = code;
    const exitCode = error instanceof SaasError ? error.status >= 500 ? 4 : [403,409].includes(error.status) ? 3 : 2 : 4;
    return { exitCode, output: { error: { code, message: error instanceof SaasError ? error.message : 'A operação local não pôde ser concluída.', correlationId }, realUserData: false } };
  } finally {
    db?.close();
    await emitObservation(observability, { event: 'cli', stage, outcome: failureCode ? 'failed' : 'completed', status,
      durationMs: performance.now() - started, ...(failureCode ? { code: failureCode } : {}) }, ids);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await runSaasCli(process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(result.output)}\n`);
  process.exitCode = result.exitCode;
}
