import { WorkerEntrypoint, RpcTarget } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { handleCloudRequest } from '../../server/cloud.ts';
import { resolveAccount } from '../../server/saas/identity.ts';
import { migrationPreflight, migrateLegacy, verifyMigration, readMigrationLedger, legacyKey } from '../../server/saas/migration.ts';
import type { MigrationConfirmation, MigrationManifest } from '../../server/saas/migration.ts';
import { canonicalHash, canonicalJson } from '../../server/saas/storage.ts';
import { SaasError, MIGRATION_NAME, UUID } from '../../server/saas/types.ts';
import type { AccountContext, CloudDatabase, CloudStatement, Row, VerifiedIdentity } from '../../server/saas/types.ts';
import type { ShadowManifest } from '../../server/saas/shadow.ts';
import { emptyState, validateState, type State } from '../../src/core.ts';

type Phase = 'C0' | 'C0F' | 'C1' | 'C2';
type Env = { DB: CloudDatabase; QA_RPC_TOKEN: string; QA_PHASE: Phase; QA_RUN: string; QA_CLOSURE: string; QA_DEADLINE: number };
type Cost = { prepare: number; first: number; all: number; batch: number; resultBytes: number; maxResultBytes: number };
type Receipt = { mutation_id: string; request_hash: string; revision: number; updated_at: string };
const MAX = 1048576, MIN = 1038091;
const N = { C0: 1, C0F: 1, C1: 3, C2: 50 } as const;
const identity = (label: 'A' | 'B'): VerifiedIdentity => ({ provider: 'chatgpt-sites', subject: label === 'A' ? 'local_seedy' : 'local_seedy_b', email: 'synthetic@example.invalid' });
const stamp = (label: 'A' | 'B', revision: number) => new Date(Date.UTC(2026, 9, 21, label === 'A' ? 1 : 0, 0, revision)).toISOString();
const mutation = (label: 'A' | 'B', revision: number) => `00000000-0000-4000-8000-${String((label === 'A' ? 1000 : 2000) + revision).padStart(12, '0')}`;
const check = (condition: unknown): void => { if (!condition) throw new Error('COMPANION_ASSERTION'); };
const equal = (a: unknown, b: unknown) => check(canonicalJson(a) === canonicalJson(b));
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

/** Closed recipe: revision differentiates a numeric field. Never retains the history in memory. */
function recipe(label: 'A' | 'B', revision: number, large: boolean) {
  const make = (rows: number): State => validateState({ ...emptyState(), transactions: Array.from({ length: rows }, (_, index) => ({ id: `h6c-${label}-${String(index).padStart(6, '0')}`, description: 'x'.repeat(160), amountCents: 1234 + revision, type: 'income', date: '2026-10-21', category: 'Renda', source: 'manual' })) });
  const envelope = (snapshot: State) => ({ expectedUserId: identity(label).subject, baseRevision: revision - 1, mutationId: mutation(label, revision), snapshot, reason: 'save' });
  let rows = 1, steps = 0;
  if (large) {
    let low = 0, high = 10000;
    while (low <= high) {
      check(++steps <= 16); const middle = Math.floor((low + high) / 2), candidate = make(middle);
      if (bytes(envelope(candidate)) <= MAX) { rows = middle; low = middle + 1; } else high = middle - 1;
    }
  }
  const snapshot = make(rows), body = envelope(snapshot), snapshotBytes = bytes(snapshot), wireBytes = bytes(body);
  check(wireBytes <= MAX && (!large || (snapshotBytes >= MIN && snapshotBytes <= MAX)));
  return { snapshot, body, snapshotBytes, wireBytes, steps };
}

function graph(phase: Phase): string[] {
  return ['HELLO', 'SEED_B', ...Array<string>(N[phase]).fill('SEED_A_NEXT'), 'PROVISION_PAIR', 'PREFLIGHT_A',
    ...(phase === 'C0' ? ['VERIFY_BEFORE_MIGRATE', 'MIGRATE_WITHOUT_BACKUP_CONFIRMATION', 'PREFLIGHT_ACCOUNT_MISMATCH'] : []), 'CONFIRM_A',
    ...(phase === 'C0F' ? ['MIGRATE_FAULT_AFTER_COPY', 'VERIFY_WHILE_PREPARING', 'MIGRATE_WITHOUT_RESUME', 'RESUME_CONFIRMED_A'] : ['MIGRATE_A']),
    'VERIFY_A', 'MIGRATE_VERIFIED_A', 'CLOSE'];
}

/** Native binding adapter changes no SQL, return shape, retry, pagination or batch ordering. */
function measured(db: CloudDatabase, cost: Cost): CloudDatabase {
  const remember = <T>(result: T): T => { const size = bytes(result); cost.resultBytes += size; cost.maxResultBytes = Math.max(cost.maxResultBytes, size); return result; };
  const originals = new WeakMap<CloudStatement, CloudStatement>();
  const wrap = (original: CloudStatement): CloudStatement => {
    const value: CloudStatement = {
      bind: (...values) => wrap(original.bind(...values)),
      async first<T>() { cost.first++; return remember(await original.first<T>()); },
      async all<T>() { cost.all++; return remember(await original.all<T>()); },
    }; originals.set(value, original); return value;
  };
  return { prepare(sql) { cost.prepare++; return wrap(db.prepare(sql)); }, async batch(statements) { cost.batch++; return remember(await db.batch(statements.map(item => { const native = originals.get(item); check(native); return native!; }))); } };
}

/** Closed zero-payload transport only; never drains unauthenticated chunks. */
async function cancelEnvelope(envelope: ReadableStream<Uint8Array>): Promise<void> {
  check(envelope instanceof ReadableStream && !envelope.locked);
  await envelope.cancel();
}
async function consumeEmptyEnvelope(envelope: ReadableStream<Uint8Array>, deadline: number): Promise<void> {
  check(envelope instanceof ReadableStream && !envelope.locked);
  const reader = envelope.getReader(); let done = false;
  try {
    check(Date.now() < deadline);
    const result = await reader.read(); done = result.done === true;
    check(done && result.value === undefined && Date.now() < deadline);
  } finally {
    try { if (!done) await reader.cancel(); } finally { reader.releaseLock(); }
  }
}

/** Retained capability: the owning factory holds this RpcTarget across finite calls. */
class CompanionSession extends RpcTarget {
  #env: Env;
  constructor(env: Env) { super(); this.#env = env; }
  #cursor = 0;
  #active = false;
  #closed = false;
  #failed = false;
  #seeded = 0;
  #transportRejects = 0;
  #accounts: Partial<Record<'A' | 'B', AccountContext>> = {};
  #receipts: Receipt[] = [];
  #preflight?: MigrationManifest;
  #confirmation?: MigrationConfirmation;
  #expectedNative = '';
  #lastLedger?: Row;
  #faultLedger?: Row;

  async execute(secret: string, command: string, envelope: ReadableStream<Uint8Array>) {
    // Authentication/enum/state guards precede every native DB reference and envelope access.
    if (!secret || secret !== this.#env.QA_RPC_TOKEN) { this.#transportRejects++; await cancelEnvelope(envelope); return { ok: false, status: 403, code: 'RPC_SECRET', dbTouched: false }; }
    const sequence = graph(this.#env.QA_PHASE);
    if (!sequence.includes(command)) { this.#transportRejects++; await cancelEnvelope(envelope); return { ok: false, status: 400, code: 'RPC_COMMAND', dbTouched: false }; }
    if (this.#closed || this.#failed || this.#active || command !== sequence[this.#cursor] || Date.now() >= this.#env.QA_DEADLINE) { await cancelEnvelope(envelope); return { ok: false, status: 409, code: 'RPC_STATE', dbTouched: false }; }
    this.#active = true;
    const started = performance.now(), cost: Cost = { prepare: 0, first: 0, all: 0, batch: 0, resultBytes: 0, maxResultBytes: 0 };
    const stages: string[] = [];
    try {
      await consumeEmptyEnvelope(envelope, this.#env.QA_DEADLINE);
      const db = measured(this.#env.DB, cost), result = await this.#perform(db, command, stages);
      this.#cursor++;
      return { ok: true, status: 200, command, result, stages, cost, durationMs: performance.now() - started, completed: this.#cursor, transportRejects: this.#transportRejects };
    } catch {
      this.#failed = true;
      return { ok: false, status: 500, code: 'COMPANION_ASSERTION', command, cost, stages, durationMs: performance.now() - started };
    } finally { this.#active = false; }
  }

  async #expectedManifest(native = false) {
    const hash = createHash('sha256'); hash.update('{');
    for (const kind of ['current', 'history', 'mutations'] as const) {
      if (kind !== 'current') hash.update(','); hash.update(`${JSON.stringify(kind)}:[`);
      const revisions = kind === 'current' ? [N[this.#env.QA_PHASE]] : Array.from({ length: N[this.#env.QA_PHASE] }, (_, i) => i + 1);
      for (const [index, revision] of revisions.entries()) {
        if (index) hash.update(','); const receipt = this.#receipts[revision - 1]; check(receipt);
        const row = kind === 'mutations' ? { ...receipt, ...(native ? { hash_version: 'legacy-user-v1' } : {}) } : kind === 'current'
          ? { ...receipt, snapshot: recipe('A', revision, this.#env.QA_PHASE === 'C1' || this.#env.QA_PHASE === 'C2').snapshot }
          : { revision, snapshot: recipe('A', revision, this.#env.QA_PHASE === 'C1' || this.#env.QA_PHASE === 'C2').snapshot, updated_at: stamp('A', revision), reason: 'save' };
        hash.update(canonicalJson(row));
      }
      hash.update(']');
    }
    hash.update('}'); return hash.digest('hex');
  }

  async #proof(db: CloudDatabase, value: { verified: boolean; accountId: string; manifest: ShadowManifest }) {
    const account = this.#accounts.A!, p = value.manifest; check(value.verified && value.accountId === account.accountId);
    equal(p.counts, { current: 1, history: N[this.#env.QA_PHASE], mutations: N[this.#env.QA_PHASE], protocols: 0 });
    check(p.algorithm === 'canonical-shadow-v1' && p.generation === 0 && p.hash === this.#preflight!.hash && p.legacyHash === p.hash && p.projectedHash === p.hash && p.accountHash === this.#expectedNative && p.protocolsHash === sha('[]'));
    const ledger = await readMigrationLedger(db, account.accountId); check(ledger);
    check(ledger!.migration_name === MIGRATION_NAME && ledger!.legacy_key === legacyKey(identity('A')) && ledger!.state === 'verified' && ledger!.shadow_state === 'consistent' && ledger!.data_generation === 0 && ledger!.rollback_audit === null);
    check(UUID.test(String(ledger!.run_id)));
    if (this.#env.QA_PHASE === 'C0F' && !this.#lastLedger) {
      check(this.#faultLedger && UUID.test(String(this.#faultLedger.run_id)) && ledger!.run_id !== this.#faultLedger.run_id);
      for (const key of ['migration_name', 'legacy_key', 'account_id', 'data_generation']) equal(ledger![key], this.#faultLedger![key]);
    }
    equal(JSON.parse(String(ledger!.manifest)), p); check(ledger!.source_hash === p.legacyHash && ledger!.target_hash === p.projectedHash && Number.isFinite(Date.parse(String(ledger!.updated_at))));
    if (this.#lastLedger) equal({ ...ledger, updated_at: null }, { ...this.#lastLedger, updated_at: null });
    this.#lastLedger = ledger!;
    return { verified: true, manifest: p, persisted: true, runIdValid: true, fenceRotationVerified: this.#env.QA_PHASE === 'C0F' };
  }

  async #perform(db: CloudDatabase, command: string, stages: string[]): Promise<unknown> {
    const account = this.#accounts.A!, who = identity('A');
    if (command === 'HELLO') {
      const journal = await db.prepare('SELECT * FROM __drizzle_migrations ORDER BY id').all(); check(journal.success && journal.results.length === 3);
      const schema = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
      check((await db.prepare('PRAGMA foreign_key_check').all()).results.length === 0);
      return { protocol: 'h6-companion-v1', phase: this.#env.QA_PHASE, run: this.#env.QA_RUN, closure: this.#env.QA_CLOSURE, journalHash: await canonicalHash(journal.results), schemaHash: await canonicalHash(schema.results), migrations: 3, bindings: 'same-explicit-native-D1' };
    }
    if (command === 'SEED_B' || command === 'SEED_A_NEXT') {
      const label = command === 'SEED_B' ? 'B' : 'A', revision = label === 'B' ? 1 : this.#seeded + 1;
      check(revision <= N[this.#env.QA_PHASE]);
      const mass = recipe(label, revision, label === 'A' && (this.#env.QA_PHASE === 'C1' || this.#env.QA_PHASE === 'C2'));
      const requestHash = sha(JSON.stringify({ kind: 'save', expectedUserId: identity(label).subject, baseRevision: revision - 1, snapshot: mass.body.snapshot, reason: 'save' }));
      const response = await handleCloudRequest(new Request('https://folego-h6-companion.invalid/api/cloud/snapshot', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: JSON.stringify(mass.body) }), { db, userId: identity(label).subject, now: () => stamp(label, revision) });
      check(response.status === 200); const accepted = await response.json() as { userId: string; revision: number; snapshot: unknown; updatedAt: string };
      check(accepted.userId === identity(label).subject && accepted.revision === revision && accepted.updatedAt === stamp(label, revision)); equal(accepted.snapshot, mass.snapshot);
      const receipt = await db.prepare('SELECT mutation_id,request_hash,revision,updated_at FROM cloud_mutations WHERE user_id=? AND mutation_id=?').bind(identity(label).subject, mutation(label, revision)).first<Receipt>();
      equal(receipt, { mutation_id: mutation(label, revision), request_hash: requestHash, revision, updated_at: stamp(label, revision) });
      if (label === 'A') { this.#seeded = revision; this.#receipts.push(receipt!); }
      return { label, revision, status: 200, snapshotBytes: mass.snapshotBytes, wireBytes: mass.wireBytes, steps: mass.steps, snapshotHash: await canonicalHash(mass.snapshot), projectionHash: await canonicalHash({ revision, snapshot: mass.snapshot, updatedAt: stamp(label, revision) }), receiptValid: true };
    }
    if (command === 'PROVISION_PAIR') {
      for (const label of ['A', 'B'] as const) this.#accounts[label] = await resolveAccount(db, identity(label), { allowProvision: true, now: stamp(label, 0) });
      check(this.#accounts.A!.accountId !== this.#accounts.B!.accountId && this.#accounts.A!.identityId !== this.#accounts.B!.identityId);
      return { distinct: true, count: 2 };
    }
    if (command === 'PREFLIGHT_A') {
      this.#preflight = await migrationPreflight(db, who, account); const expected = await this.#expectedManifest(); this.#expectedNative = await this.#expectedManifest(true);
      equal(this.#preflight, { algorithm: 'canonical-json-v1', counts: { current: 1, history: this.#seeded, mutations: this.#seeded }, hash: expected });
      return { manifest: this.#preflight, independentRecipeMatched: true };
    }
    if (command === 'CONFIRM_A') {
      check(this.#preflight && this.#preflight.hash === await this.#expectedManifest());
      this.#confirmation = { accountId: account.accountId, manifestHash: this.#preflight!.hash, backupVerified: true };
      return { confirmed: true, syntheticRestorableRecipe: true, manifestHash: this.#preflight!.hash };
    }
    const expectedErrors: Record<string, [number, string]> = { VERIFY_BEFORE_MIGRATE: [409, 'MIGRATION_NOT_VERIFIED'], MIGRATE_WITHOUT_BACKUP_CONFIRMATION: [409, 'MIGRATION_CONFIRMATION_REQUIRED'], PREFLIGHT_ACCOUNT_MISMATCH: [403, 'MIGRATION_ACCOUNT_INVALID'], VERIFY_WHILE_PREPARING: [409, 'MIGRATION_NOT_VERIFIED'], MIGRATE_WITHOUT_RESUME: [409, 'MIGRATION_BUSY'] };
    if (Object.hasOwn(expectedErrors, command)) {
      try {
        if (command.startsWith('VERIFY_')) await verifyMigration(db, who, account);
        else if (command === 'PREFLIGHT_ACCOUNT_MISMATCH') await migrationPreflight(db, who, this.#accounts.B!);
        else await migrateLegacy(db, who, account, command === 'MIGRATE_WITHOUT_BACKUP_CONFIRMATION' ? { accountId: account.accountId, manifestHash: this.#preflight!.hash, backupVerified: false } : this.#confirmation!);
      } catch (error) { const expected = expectedErrors[command]; check(error instanceof SaasError && error.status === expected[0] && error.code === expected[1]);
        const fenceNegative = command === 'VERIFY_WHILE_PREPARING' || command === 'MIGRATE_WITHOUT_RESUME';
        if (fenceNegative) { check(this.#faultLedger && UUID.test(String(this.#faultLedger.run_id))); equal(await readMigrationLedger(db, account.accountId), this.#faultLedger); }
        return { expectedError: expected[1], expectedStatus: expected[0], fenceStable: fenceNegative };  }
      throw new Error('COMPANION_EXPECTED_ERROR_MISSING');
    }
    if (command === 'MIGRATE_FAULT_AFTER_COPY') {
      const fault = new Error('QA_COPIED_FAULT');
      try { await migrateLegacy(db, who, account, this.#confirmation!, { onStage: stage => { stages.push(stage); if (stage === 'copied') throw fault; } }); }
      catch (error) { check(error === fault); equal(stages, ['fenced', 'copied']); const ledger = await readMigrationLedger(db, account.accountId); check(ledger?.state === 'preparing' && ledger.shadow_state === 'unverified' && ledger.manifest === null && ledger.source_hash === null && ledger.target_hash === null); check(ledger && UUID.test(String(ledger.run_id))); this.#faultLedger = structuredClone(ledger!); return { fault: 'QA_COPIED_FAULT', fence: true, proofNull: true, runIdValid: true };  }
      throw new Error('COMPANION_FAULT_MISSING');
    }
    if (command === 'MIGRATE_A' || command === 'RESUME_CONFIRMED_A' || command === 'MIGRATE_VERIFIED_A') {
      const result = await migrateLegacy(db, who, account, this.#confirmation!, { resume: command === 'RESUME_CONFIRMED_A', onStage: stage => { stages.push(stage); } });
      equal(stages, command === 'MIGRATE_VERIFIED_A' ? [] : ['fenced', 'copied', 'verified']); return await this.#proof(db, result);
    }
    if (command === 'VERIFY_A') return await this.#proof(db, await verifyMigration(db, who, account));
    check(command === 'CLOSE'); this.#closed = true; this.#receipts = []; this.#accounts = {}; this.#confirmation = undefined; this.#faultLedger = undefined; this.#lastLedger = undefined;
    return { closed: true, commands: this.#cursor + 1, seeds: this.#seeded + 1 };
  }
}

// Issuance guard only; all mutable domain/sequence state belongs to the retained target.
let sessionIssued = false;
export default class Companion extends WorkerEntrypoint<Env> {
  fetch() { return new Response('Private QA runtime', { status: 403 }); }
  async openSession(secret: string, run: string, phase: Phase, closure: string, envelope: ReadableStream<Uint8Array>) {
    if (!secret || secret !== this.env.QA_RPC_TOKEN || sessionIssued || run !== this.env.QA_RUN || !UUID.test(run)
      || phase !== this.env.QA_PHASE || !Object.hasOwn(N, phase) || closure !== this.env.QA_CLOSURE || !/^[a-f0-9]{64}$/.test(closure)
      || Date.now() >= this.env.QA_DEADLINE) { await cancelEnvelope(envelope); throw new Error('RPC_SESSION_REFUSED'); }
    sessionIssued = true;
    await consumeEmptyEnvelope(envelope, this.env.QA_DEADLINE);
    return new CompanionSession(this.env);
  }
}
