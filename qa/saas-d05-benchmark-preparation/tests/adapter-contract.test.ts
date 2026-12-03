import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createD1Adapter } from '../src/adapters/d1';
import { createPostgresAdapter } from '../src/adapters/postgres';
import { D1_SQL } from '../src/sql/d1';
import { POSTGRES_SQL } from '../src/sql/postgres';
import { assertSnapshotInput, captureWriteInput, assertWriteInput, SNAPSHOT_LIMIT_BYTES, ENVELOPE_LIMIT_BYTES, type SnapshotInput, type D1BoundStatement, type D1Transport, type DigestPort, type FaultSchedule, type PostgresClient, type MutationInput, type JsonScalar, type WriteAuthority } from '../src/contracts';
import { createFixtureSet } from '../src/fixtures';

const digest: DigestPort = { async sha256Utf8(value) { return createHash('sha256').update(value, 'utf8').digest('hex'); } };
const faults: FaultSchedule = { async checkpoint() { return 'CONTINUE'; } };
const account = { accountRef: 'account-a', status: 'active' as const, generation: 1 };
const authority: WriteAuthority = { accountRef: account.accountRef, identityRef: 'identity-a', provider: 'synthetic',
  legacyUserRef: 'subject-a', legacyKey: '["synthetic","subject-a"]', status: 'active', state: 'verified', generation: 1 };
const snapshot = { canonicalBytes: '{}', utf8Bytes: 2, envelopeCanonicalBytes: '{}', envelopeBytes: 2, digest: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a' };
const mutations: readonly MutationInput[] = [
  { mutationId: 'mutation-1', requestHash: 'a'.repeat(64), hashVersion: 'account-v1', legacyRequestHash: 'b'.repeat(64), baseRevision: 1, reason: 'save' },
  { mutationId: 'mutation-1', requestHash: 'a'.repeat(64), hashVersion: 'legacy-user-v1', baseRevision: 1, reason: 'save' },
];
type Entry = { sql: string; values: readonly JsonScalar[] };
function authorityRow(value: WriteAuthority, pg = false) {
  return { account_ref: value.accountRef, status: value.status, state: value.state, generation: pg ? String(value.generation) : value.generation,
    identity_ref: value.identityRef, provider: value.provider, legacy_user_ref: value.legacyUserRef, legacy_key: value.legacyKey };
}
type RowOverrides = ReadonlyMap<string, readonly unknown[]>;
function d1Recorder(rows: readonly WriteAuthority[] = [authority], failBatch = false, overrides: RowOverrides = new Map()) {
  const prepared: Entry[] = [];
  const batches: D1BoundStatement[][] = [];
  const transport: D1Transport = {
    prepare(sql) { return {
      bind(...values) { prepared.push({ sql, values }); return this; },
      async first() { throw new Error('first hides cardinality and must not be used'); },
      async all<T>() { return { results: (overrides.get(sql) ?? (sql === D1_SQL.readWriteAuthority ? rows.map(row => authorityRow(row)) : [])) as unknown as readonly T[], success: true }; },
    }; },
    async batch(statements) { batches.push([...statements]); return statements.map(() => ({ success: !failBatch })); },
  };
  return { transport, prepared, batches };
}
function postgresRecorder(rows: readonly WriteAuthority[] = [authority], mutation: MutationInput = mutations[0]!, overrides: RowOverrides = new Map()) {
  const queries: Entry[] = [];
  const lifecycle: string[] = [];
  const client: PostgresClient = {
    async query<T>(sql: string, values: readonly JsonScalar[] = []) {
      queries.push({ sql, values });
      const result: readonly unknown[] = overrides.get(sql) ?? (sql === POSTGRES_SQL.lockAuthority ? rows.map(row => authorityRow(row, true))
        : [POSTGRES_SQL.updateCurrent, POSTGRES_SQL.insertReceipt, POSTGRES_SQL.updateLegacyCurrent, POSTGRES_SQL.insertLegacyReceipt].some(statement => statement === sql) ? [{ revision: '2' }]
        : sql === POSTGRES_SQL.insertSidecar ? [{ account_ref: authority.accountRef, mutation_id: mutation.mutationId, legacy_key: authority.legacyKey,
          mapping_version: 'account-legacy-v1', account_request_hash: mutation.requestHash, legacy_request_hash: mutation.hashVersion === 'account-v1' ? mutation.legacyRequestHash : null,
          revision: '2', updated_at: 'INJECTED_BY_FUTURE_RUN' }]
        : sql === POSTGRES_SQL.verifyShadowWrite ? [{ v2_current: true, sidecar: true, legacy_current: true, legacy_history: true, legacy_receipt: true }]
        : sql === POSTGRES_SQL.verifyExclusiveWrite ? [{ no_sidecar: true, no_legacy_receipt: true }] : []);
      return { rows: result as readonly T[], rowCount: sql.startsWith('SELECT') || sql.includes('RETURNING') ? result.length : 1 };
    }, async cancel() { lifecycle.push('CANCEL'); }, async release() { lifecycle.push('RELEASE'); },
  };
  return { client, queries, lifecycle, transport: { async lease() { lifecycle.push('LEASE'); return client; } } };
}

test('factories are inert and unsupported capabilities remain explicit', async () => {
  const d1 = d1Recorder(), pg = postgresRecorder();
  const adapter = createD1Adapter(d1.transport, digest, 'OFF', faults);
  createPostgresAdapter(pg.transport, faults, digest, 'OFF');
  assert.equal(d1.prepared.length + pg.queries.length + pg.lifecycle.length, 0);
  assert.equal((await adapter.provision('identity-a')).state, 'UNSUPPORTED');
});

test('authority-derived subject and mapping are bound in both protocols and shadow modes', async () => {
  for (const mutation of mutations) for (const shadow of ['ON', 'OFF'] as const) {
    const d1 = d1Recorder();
    assert.equal((await createD1Adapter(d1.transport, digest, shadow, faults).save(account, mutation, snapshot)).state, 'CONFIRMED');
    assert.deepEqual(d1.prepared.find(entry => entry.sql === D1_SQL.readWriteAuthority)?.values, [account.accountRef, 'saas-account-identity-v1']);
    assert.deepEqual(d1.prepared.find(entry => entry.sql === D1_SQL.assertAuthority)?.values,
      [account.accountRef, 'saas-account-identity-v1', 1, authority.identityRef, authority.provider, authority.legacyUserRef, authority.legacyKey]);
    const pg = postgresRecorder([authority], mutation);
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, shadow).save(account, mutation, snapshot)).state, 'CONFIRMED');
    assert.deepEqual(pg.queries.find(entry => entry.sql === POSTGRES_SQL.lockAuthority)?.values, [account.accountRef, 'saas-account-identity-v1']);
    assert.ok(pg.queries.findIndex(entry => entry.sql === POSTGRES_SQL.lockAuthority) < pg.queries.findIndex(entry => entry.sql === POSTGRES_SQL.insertHistory));
    if (shadow === 'ON') {
      assert.equal(d1.prepared.find(entry => entry.sql === D1_SQL.insertLegacyReceipt)?.values[0], authority.legacyUserRef);
      assert.equal(pg.queries.find(entry => entry.sql === POSTGRES_SQL.insertLegacyReceipt)?.values[0], authority.legacyUserRef);
      assert.equal(d1.prepared.some(entry => entry.sql === D1_SQL.insertSidecar), mutation.hashVersion === 'account-v1');
      assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.insertSidecar), mutation.hashVersion === 'account-v1');
    } else {
      assert.equal(d1.prepared.find(entry => entry.sql === D1_SQL.assertWriteShadowOff)?.values[12], authority.legacyUserRef);
      assert.equal(pg.queries.find(entry => entry.sql === POSTGRES_SQL.verifyExclusiveWrite)?.values[2], authority.legacyUserRef);
    }
    assert.equal(pg.lifecycle.filter(event => event === 'LEASE').length, 1);
    assert.equal(pg.lifecycle.at(-1), 'RELEASE');
  }
});

test('forged subject, key or provider is rejected before any projection or write to any of the 11 tables', async () => {
  const claims = [{ legacyUserRef: 'subject-b' }, { legacyKey: '["synthetic","subject-b"]' }, { provider: 'other-provider' }];
  for (const claim of claims) for (const mutation of mutations) {
    const poisoned = { ...mutation, ...claim };
    const d1 = d1Recorder(), pg = postgresRecorder();
    assert.equal((await createD1Adapter(d1.transport, digest, 'ON', faults).save(account, poisoned, snapshot)).code, 'ACCOUNT_FORBIDDEN');
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'ON').save(account, poisoned, snapshot)).code, 'ACCOUNT_FORBIDDEN');
    assert.equal(d1.batches.length, 0);
    assert.equal(d1.prepared.length, 0);
    assert.equal(pg.queries.length, 0);
  }
});

test('missing, ambiguous, wrong-account and stale authority never reach a write', async () => {
  const invalid: readonly (readonly WriteAuthority[])[] = [[], [authority, authority], [{ ...authority, accountRef: 'account-b' }],
    [{ ...authority, generation: 2 }], [{ ...authority, legacyKey: '["synthetic","subject-b"]' }]];
  for (const rows of invalid) {
    const d1 = d1Recorder(rows), pg = postgresRecorder(rows);
    assert.equal((await createD1Adapter(d1.transport, digest, 'ON', faults).save(account, mutations[0]!, snapshot)).code, 'ACCOUNT_FORBIDDEN');
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'ON').save(account, mutations[0]!, snapshot)).code, 'ACCOUNT_FORBIDDEN');
    assert.equal(d1.batches.length, 0);
    assert.equal(pg.queries.some(entry => /^(INSERT|UPDATE|DELETE)/.test(entry.sql)), false);
    assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.rollback), true);
  }
});

test('unexpected transport failure is not reclassified as a successful operation', async () => {
  const d1 = d1Recorder([authority], true);
  const result = await createD1Adapter(d1.transport, digest, 'OFF', faults).save(account, mutations[1]!, snapshot);
  assert.equal(result.state, 'UNEXPECTED_FAILURE');
  assert.equal(result.code, 'TRANSPORT_FAILURE');
  const pg = postgresRecorder();
  pg.client.query = async () => { throw new Error('synthetic transport failure'); };
  const failed = await createPostgresAdapter(pg.transport, faults, digest, 'OFF').save(account, mutations[1]!, snapshot);
  assert.equal(failed.state, 'UNEXPECTED_FAILURE');
});

async function measuredInput(canonicalBytes: string, envelopeCanonicalBytes = canonicalBytes): Promise<SnapshotInput> {
  const encoder = new TextEncoder();
  return { canonicalBytes, envelopeCanonicalBytes, utf8Bytes: encoder.encode(canonicalBytes).byteLength,
    envelopeBytes: encoder.encode(envelopeCanonicalBytes).byteLength, digest: await digest.sha256Utf8(canonicalBytes) };
}

test('forged counts, false digest and oversized UTF-8 payloads fail before transport', async () => {
  const unicode = await measuredInput('{"value":"é😀"}');
  const snapshotOver = await measuredInput('x'.repeat(SNAPSHOT_LIMIT_BYTES + 1));
  const unicodeOver = await measuredInput('é'.repeat(SNAPSHOT_LIMIT_BYTES / 2 + 1));
  const envelopeOver = await measuredInput('{}', '{}' + 'x'.repeat(ENVELOPE_LIMIT_BYTES - 1));
  const inputs: readonly SnapshotInput[] = [
    { ...snapshot, utf8Bytes: 1 }, { ...snapshot, envelopeBytes: 1 },
    { ...snapshot, digest: 'f'.repeat(64) },
    { ...unicode, utf8Bytes: unicode.canonicalBytes.length },
    { ...unicode, envelopeBytes: unicode.envelopeCanonicalBytes.length },
    { ...snapshotOver, utf8Bytes: 2, envelopeBytes: 2 }, snapshotOver,
    { ...unicodeOver, utf8Bytes: unicodeOver.canonicalBytes.length, envelopeBytes: unicodeOver.envelopeCanonicalBytes.length },
    { ...envelopeOver, envelopeBytes: 2 }, envelopeOver,
    { ...snapshot, utf8Bytes: SNAPSHOT_LIMIT_BYTES + 1 },
    { ...snapshot, envelopeBytes: ENVELOPE_LIMIT_BYTES + 1 },
  ];
  for (const input of inputs) {
    const d1 = d1Recorder(), pg = postgresRecorder();
    await assert.rejects(createD1Adapter(d1.transport, digest, 'ON', faults).save(account, mutations[0]!, input));
    await assert.rejects(createPostgresAdapter(pg.transport, faults, digest, 'ON').save(account, mutations[0]!, input));
    assert.equal(d1.prepared.length + d1.batches.length + pg.queries.length + pg.lifecycle.length, 0);
  }
  await assert.doesNotReject(assertSnapshotInput(unicode, digest));
  let digestCalls = 0;
  await assert.rejects(assertSnapshotInput(snapshotOver, { async sha256Utf8(value) { digestCalls += 1; return digest.sha256Utf8(value); } }));
  assert.equal(digestCalls, 0);
});

test('snapshot and envelope limits are independent and exact boundaries are accepted', async () => {
  const fixture = await createFixtureSet('ON', digest);
  const bothAtLimit = await measuredInput('x'.repeat(SNAPSHOT_LIMIT_BYTES));
  assert.equal(bothAtLimit.utf8Bytes, SNAPSHOT_LIMIT_BYTES);
  assert.equal(fixture.boundarySnapshots.envelopeAtLimit.envelopeBytes, ENVELOPE_LIMIT_BYTES);
  assert.equal(fixture.boundarySnapshots.envelopeOverLimit.envelopeBytes, ENVELOPE_LIMIT_BYTES + 1);
  const unicodeAtLimit = await measuredInput('é'.repeat(SNAPSHOT_LIMIT_BYTES / 2));
  for (const input of [bothAtLimit, unicodeAtLimit, fixture.boundarySnapshots.envelopeAtLimit]) {
    const d1 = d1Recorder(), pg = postgresRecorder();
    assert.equal((await createD1Adapter(d1.transport, digest, 'OFF', faults).save(account, mutations[0]!, input)).state, 'CONFIRMED');
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'OFF').save(account, mutations[0]!, input)).state, 'CONFIRMED');
  }
  // A snapshot at its own cap plus 96 envelope bytes cannot fit the baseline request cap.
  await assert.rejects(assertSnapshotInput(fixture.boundarySnapshots.atLimit, digest));
  await assert.rejects(assertSnapshotInput(fixture.boundarySnapshots.overLimit, digest));
  await assert.rejects(assertSnapshotInput(fixture.boundarySnapshots.envelopeOverLimit, digest));
});

test('digest failure or mutable caller metadata cannot bypass the boundary', async () => {
  for (const broken of [
    { async sha256Utf8() { throw new Error('digest unavailable'); } },
    { async sha256Utf8() { return 'invalid'; } },
  ] satisfies readonly DigestPort[]) {
    const d1 = d1Recorder(), pg = postgresRecorder();
    await assert.rejects(createD1Adapter(d1.transport, broken, 'ON', faults).save(account, mutations[0]!, snapshot));
    await assert.rejects(createPostgresAdapter(pg.transport, faults, broken, 'ON').save(account, mutations[0]!, snapshot));
    assert.equal(d1.prepared.length + pg.lifecycle.length, 0);
  }
  const mutable = { ...snapshot };
  const mutatingDigest: DigestPort = { async sha256Utf8(value) { mutable.canonicalBytes = 'forged'; return digest.sha256Utf8(value); } };
  const checked = await assertSnapshotInput(mutable, mutatingDigest);
  assert.equal(checked.canonicalBytes, '{}');
  assert.equal(Object.isFrozen(checked), true);
});

test('caller mutation during crypto cannot change account, generation, protocol, hashes or authority binds', async () => {
  for (const original of mutations) for (const engine of ['D1', 'POSTGRESQL'] as const) {
    const callerAccount = { ...account };
    const callerMutation: Record<string, unknown> = { ...original };
    const callerSnapshot = { ...snapshot };
    let changed = false;
    const adversarialDigest: DigestPort = { async sha256Utf8(value) {
      changed = true;
      callerAccount.accountRef = 'account-b'; callerAccount.generation = 999;
      Object.assign(callerAccount, { status: 'deletion_pending' });
      Object.assign(callerMutation, { mutationId: 'forged-mutation', requestHash: 'f'.repeat(64), baseRevision: 999,
        reason: 'restore', hashVersion: original.hashVersion === 'account-v1' ? 'legacy-user-v1' : 'account-v1',
        legacyRequestHash: 'c'.repeat(64), accountRef: 'account-b', identityRef: 'identity-b',
        provider: 'forged-provider', legacyUserRef: 'subject-b', legacyKey: '["forged-provider","subject-b"]' });
      callerSnapshot.canonicalBytes = 'forged-snapshot';
      return digest.sha256Utf8(value);
    } };
    const d1 = d1Recorder(), pg = postgresRecorder([authority], original);
    const adapter = engine === 'D1' ? createD1Adapter(d1.transport, adversarialDigest, 'ON', faults)
      : createPostgresAdapter(pg.transport, faults, adversarialDigest, 'ON');
    const result = await adapter.save(callerAccount, callerMutation as unknown as MutationInput, callerSnapshot);
    assert.equal(changed, true);
    assert.equal(result.state, 'CONFIRMED');
    assert.equal(result.value?.accountRef, account.accountRef);
    assert.equal(result.value?.mutationId, original.mutationId);
    assert.equal(result.value?.requestHash, original.requestHash);
    assert.equal(result.value?.revision, original.baseRevision + 1);
    assert.equal(result.value?.snapshotDigest, snapshot.digest);
    const entries = engine === 'D1' ? d1.prepared : pg.queries;
    const sql = engine === 'D1' ? D1_SQL : POSTGRES_SQL;
    const receipt = entries.find(entry => entry.sql === sql.insertReceipt)!;
    assert.deepEqual(receipt.values.slice(0, 4), [account.accountRef, original.mutationId, original.requestHash, original.baseRevision + 1]);
    assert.equal(receipt.values[5], original.hashVersion);
    assert.equal(entries.find(entry => entry.sql === sql.insertHistory)?.values[4], original.reason);
    assert.equal(entries.find(entry => entry.sql === sql.updateCurrent)?.values[6], original.baseRevision);
    assert.equal(entries.find(entry => entry.sql === sql.insertLegacyReceipt)?.values[2], original.hashVersion === 'account-v1' ? original.legacyRequestHash : original.requestHash);
    assert.equal(entries.some(entry => entry.sql === sql.insertSidecar), original.hashVersion === 'account-v1');
    if (engine === 'D1') assert.equal(entries.find(entry => entry.sql === D1_SQL.assertAuthority)?.values[2], account.generation);
    for (const entry of entries) {
      assert.equal(entry.values.includes('account-b'), false);
      assert.equal(entry.values.includes('forged-mutation'), false);
      assert.equal(entry.values.includes('subject-b'), false);
      assert.equal(entry.values.includes('forged-snapshot'), false);
    }
  }
});

test('the complete write tuple is scalar-frozen and invalid originals cannot be repaired during crypto', async () => {
  const captured = captureWriteInput(account, mutations[0]!, snapshot);
  for (const object of [captured, captured.account, captured.mutation, captured.snapshot]) assert.equal(Object.isFrozen(object), true);
  const validated = await assertWriteInput(captured, digest);
  for (const object of [validated, validated.account, validated.mutation, validated.snapshot]) assert.equal(Object.isFrozen(object), true);
  let calls = 0;
  const spy: DigestPort = { async sha256Utf8(value) { calls += 1; return digest.sha256Utf8(value); } };
  const invalidMutations = [{ ...mutations[0]!, requestHash: 'invalid' }, { ...mutations[0]!, reason: 'invalid' }, { ...mutations[0]!, hashVersion: 'invalid' }];
  for (const invalid of invalidMutations) {
    const d1 = d1Recorder(), pg = postgresRecorder();
    await assert.rejects(createD1Adapter(d1.transport, spy, 'ON', faults).save(account, invalid as MutationInput, snapshot));
    await assert.rejects(createPostgresAdapter(pg.transport, faults, spy, 'ON').save(account, invalid as MutationInput, snapshot));
    assert.equal(d1.prepared.length + pg.lifecycle.length, 0);
  }
  assert.equal(calls, 0);
});

function rawFixtures(pg: boolean) {
  const revision = pg ? '2' : 2;
  const current = { account_ref: account.accountRef, revision, updated_at: 'INJECTED_BY_FUTURE_RUN', mutation_id: mutations[0]!.mutationId, request_hash: mutations[0]!.requestHash, snapshot: '{}' };
  return {
    resolve: { account_ref: account.accountRef, status: 'active', generation: pg ? '1' : 1 }, current,
    history: { account_ref: account.accountRef, revision, updated_at: current.updated_at, reason: 'save', snapshot: '{}' },
    receipt: { account_ref: account.accountRef, revision, updated_at: current.updated_at, mutation_id: current.mutation_id, request_hash: current.request_hash, hash_version: 'account-v1' },
    sidecar: { account_ref: account.accountRef, revision, updated_at: current.updated_at, mutation_id: current.mutation_id,
      legacy_key: authority.legacyKey, mapping_version: 'account-legacy-v1', account_request_hash: current.request_hash, legacy_request_hash: 'b'.repeat(64) },
  };
}

test('real snake_case rows map every read/replay boundary; camelCase, missing, extra, null and duplicate rows cannot pass', async () => {
  for (const engine of ['D1', 'POSTGRESQL'] as const) {
    const pg = engine === 'POSTGRESQL', sql = pg ? POSTGRES_SQL : D1_SQL, raw = rawFixtures(pg);
    const base = new Map<string, readonly unknown[]>([
      [sql.resolveIdentity, [raw.resolve]], [sql.readCurrent, [raw.current]], [sql.listHistory, [raw.history]],
      [sql.lookupReceipt, [raw.receipt]], [sql.readAcceptedResult, [raw.current]], [sql.lookupSidecar, [raw.sidecar]],
    ]);
    const make = (overrides: RowOverrides) => pg
      ? createPostgresAdapter(postgresRecorder([authority], mutations[0]!, overrides).transport, faults, digest, 'ON')
      : createD1Adapter(d1Recorder([authority], false, overrides).transport, digest, 'ON', faults);
    const adapter = make(base);
    assert.deepEqual((await adapter.resolve('identity-a')).value, account);
    assert.equal((await adapter.readCurrent(account)).value?.snapshotDigest, snapshot.digest);
    assert.equal((await adapter.listHistory(account, 50)).value?.[0]?.reason, 'save');
    assert.equal((await adapter.lookupReceipt(account, 'mutation-1')).value?.hashVersion, 'account-v1');
    assert.equal((await adapter.verifyShadow(account, 'mutation-1')).value?.legacyKey, authority.legacyKey);
    const replay = await adapter.save(account, mutations[0]!, snapshot);
    assert.equal(replay.state, 'CONFIRMED'); assert.equal(replay.effectCount, 0);
    assert.equal(replay.value?.requestHash, mutations[0]!.requestHash);
    type Adapter = ReturnType<typeof make>;
    const cases: readonly [string, Record<string, unknown>, (a: Adapter) => Promise<unknown>][] = [
      [sql.resolveIdentity, raw.resolve, a => a.resolve('identity-a')],
      [sql.readCurrent, raw.current, a => a.readCurrent(account)],
      [sql.listHistory, raw.history, a => a.listHistory(account, 50)],
      [sql.lookupReceipt, raw.receipt, a => a.lookupReceipt(account, 'mutation-1')],
      [sql.readAcceptedResult, raw.current, a => a.save(account, mutations[0]!, snapshot)],
      [sql.lookupSidecar, raw.sidecar, a => a.verifyShadow(account, 'mutation-1')],
    ];
    for (const [statement, row, invoke] of cases) {
      const missing = { ...row }; delete missing.account_ref;
      const camel = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase()), value]));
      const malformed = [null, undefined, {}, missing, camel, { ...row, extra: true }, ...Object.keys(row).map(key => ({ ...row, [key]: null })),
        ...(statement !== sql.resolveIdentity ? [{ ...row, account_ref: 'account-b' }] : []),
        ...('revision' in row ? [{ ...row, revision: 1.5 }, { ...row, revision: '9007199254740992' }, { ...row, revision: -1 }] : [{ ...row, generation: null }, { ...row, status: 'unknown' }])];
      for (const rows of [...malformed.map(value => [value]), [row, row]]) {
        const overrides = new Map(base); overrides.set(statement, rows);
        let result: unknown;
        try { result = await invoke(make(overrides)); } catch { continue; }
        assert.equal((result as { state: string }).state, 'UNEXPECTED_FAILURE');
      }
    }
    const pruned = new Map(base);
    pruned.set(sql.readAcceptedResult, [{ ...raw.current, account_ref: null, revision: null, updated_at: null, snapshot: null }]);
    assert.equal((await make(pruned).save(account, mutations[0]!, snapshot)).code, 'MUTATION_RESULT_PRUNED');
    const divergent = new Map(base); divergent.set(sql.readAcceptedResult, [{ ...raw.current, request_hash: 'f'.repeat(64) }]);
    if (pg) assert.equal((await make(divergent).save(account, mutations[0]!, snapshot)).state, 'UNEXPECTED_FAILURE');
    else await assert.rejects(make(divergent).save(account, mutations[0]!, snapshot));
  }
});

test('PostgreSQL rowCount disagreement and unsafe textual bigint fail closed', async () => {
  for (const generation of ['01', '1.0', '1e1', '9007199254740992', true, null]) {
    const pg = postgresRecorder([authority], mutations[0]!, new Map<string, readonly unknown[]>([[POSTGRES_SQL.resolveIdentity, [{ ...rawFixtures(true).resolve, generation }]]]));
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'OFF').resolve('identity-a')).state, 'UNEXPECTED_FAILURE');
  }
  const pg = postgresRecorder();
  pg.client.query = async <T>() => ({ rows: [rawFixtures(true).resolve] as unknown as readonly T[], rowCount: 2 });
  assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'OFF').resolve('identity-a')).state, 'UNEXPECTED_FAILURE');
});

test('authority and RETURNING boundaries reject camelCase or extra fields before accepting an effect', async () => {
  for (const invalid of [authority, { ...authorityRow(authority), extra: true }, { ...authorityRow(authority), generation: null }]) {
    const d1 = d1Recorder([authority], false, new Map<string, readonly unknown[]>([[D1_SQL.readWriteAuthority, [invalid]]]));
    await assert.rejects(createD1Adapter(d1.transport, digest, 'ON', faults).save(account, mutations[0]!, snapshot));
    assert.equal(d1.batches.length, 0);
    const pg = postgresRecorder([authority], mutations[0]!, new Map<string, readonly unknown[]>([[POSTGRES_SQL.lockAuthority, [invalid]]]));
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'ON').save(account, mutations[0]!, snapshot)).state, 'UNEXPECTED_FAILURE');
    assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.insertHistory), false);
  }
  for (const invalid of [{ revision: '2', extra: true }, { revision: null }, { revision: '9007199254740992' }, { revision: '3' }]) {
    const pg = postgresRecorder([authority], mutations[0]!, new Map<string, readonly unknown[]>([[POSTGRES_SQL.updateCurrent, [invalid]]]));
    assert.equal((await createPostgresAdapter(pg.transport, faults, digest, 'OFF').save(account, mutations[0]!, snapshot)).state, 'UNEXPECTED_FAILURE');
    assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.commit), false);
  }
});

test('commit confirmed plus release failure retains confirmed effect and sanitized cleanup', async () => {
  const pg = postgresRecorder();
  pg.client.release = async () => { pg.lifecycle.push('RELEASE'); throw new Error('untrusted cleanup detail'); };
  const result = await createPostgresAdapter(pg.transport, faults, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(result.state, 'CONFIRMED'); assert.equal(result.code, 'OK'); assert.equal(result.effectCount, 1);
  assert.equal(result.value?.mutationId, 'mutation-1'); assert.deepEqual(result.cleanupIssues, ['RELEASE_FAILURE']);
  assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, 1);
  assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.rollback), false);
  assert.equal(JSON.stringify(result).includes('untrusted cleanup detail'), false);
});

test('lost commit response and release failure remain uncertain; original receipt replay survives another release failure', async () => {
  const pg = postgresRecorder();
  pg.client.release = async () => { pg.lifecycle.push('RELEASE'); throw new Error('release failed'); };
  const dropped: FaultSchedule = { async checkpoint(point) { return point === 'AFTER_COMMIT_RESPONSE_LOST' ? 'DROP_RESPONSE_AFTER_COMMIT' : 'CONTINUE'; } };
  const result = await createPostgresAdapter(pg.transport, dropped, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(result.state, 'COMMIT_UNCERTAIN'); assert.equal(result.code, 'COMMIT_RESPONSE_LOST');
  assert.deepEqual(result.cleanupIssues, ['RELEASE_FAILURE']);
  assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, 1);
  const raw = rawFixtures(true), recovery = postgresRecorder([authority], mutations[0]!, new Map<string, readonly unknown[]>([[POSTGRES_SQL.lookupReceipt, [raw.receipt]], [POSTGRES_SQL.readAcceptedResult, [raw.current]]]));
  recovery.client.release = async () => { recovery.lifecycle.push('RELEASE'); throw new Error('release failed'); };
  const replay = await createPostgresAdapter(recovery.transport, faults, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(replay.state, 'CONFIRMED'); assert.equal(replay.effectCount, 0); assert.equal(replay.value?.mutationId, 'mutation-1');
  assert.deepEqual(replay.cleanupIssues, ['RELEASE_FAILURE']);
  assert.equal(recovery.queries.some(entry => entry.sql === POSTGRES_SQL.insertHistory), false);
  assert.equal(recovery.lifecycle.filter(event => event === 'RELEASE').length, 1);
});

test('precommit failure with rollback cancel and release failures never becomes confirmed or loses diagnostics', async () => {
  const pg = postgresRecorder(), original = pg.client.query;
  pg.client.query = async <T>(sql: string, values?: readonly JsonScalar[]) => {
    if (sql === POSTGRES_SQL.rollback) { pg.queries.push({ sql, values: [] }); throw new Error('rollback failed'); }
    return original<T>(sql, values);
  };
  pg.client.cancel = async () => { pg.lifecycle.push('CANCEL'); throw new Error('cancel failed'); };
  pg.client.release = async () => { pg.lifecycle.push('RELEASE'); throw new Error('release failed'); };
  const injected: FaultSchedule = { async checkpoint(point) { return point === 'BEFORE_COMMIT' ? 'THROW' : 'CONTINUE'; } };
  const result = await createPostgresAdapter(pg.transport, injected, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(result.state, 'UNEXPECTED_FAILURE'); assert.equal(result.code, 'TRANSPORT_FAILURE');
  assert.deepEqual(result.cleanupIssues, ['ROLLBACK_FAILURE', 'CANCEL_FAILURE', 'RELEASE_FAILURE']);
  assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.commit), false);
  assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, 1);
});

test('receipt race recovery retains its confirmed read even if both leased clients fail release', async () => {
  const raw = rawFixtures(true), pg = postgresRecorder(), original = pg.client.query;
  let receiptReads = 0;
  pg.client.query = async <T>(sql: string, values?: readonly JsonScalar[]) => {
    if (sql === POSTGRES_SQL.insertReceipt) return { rows: [], rowCount: 0 };
    if (sql === POSTGRES_SQL.lookupReceipt && ++receiptReads > 1) return { rows: [raw.receipt] as unknown as readonly T[], rowCount: 1 };
    if (sql === POSTGRES_SQL.readAcceptedResult) return { rows: [raw.current] as unknown as readonly T[], rowCount: 1 };
    return original<T>(sql, values);
  };
  pg.client.release = async () => { pg.lifecycle.push('RELEASE'); throw new Error('release failed'); };
  const result = await createPostgresAdapter(pg.transport, faults, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(result.state, 'CONFIRMED'); assert.equal(result.effectCount, 0); assert.equal(result.value?.revision, 2);
  assert.deepEqual(result.cleanupIssues, ['RELEASE_FAILURE']);
  assert.equal(pg.lifecycle.filter(event => event === 'LEASE').length, 2);
  assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, 2);
});

test('COMMIT query exception plus release failure never asserts a known transport failure with zero effect', async () => {
  const pg = postgresRecorder(), original = pg.client.query;
  pg.client.query = async <T>(sql: string, values?: readonly JsonScalar[]) => {
    if (sql === POSTGRES_SQL.commit) { pg.queries.push({ sql, values: [] }); throw new Error('response absent'); }
    return original<T>(sql, values);
  };
  pg.client.release = async () => { pg.lifecycle.push('RELEASE'); throw new Error('release failed'); };
  const result = await createPostgresAdapter(pg.transport, faults, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(result.state, 'COMMIT_UNCERTAIN'); assert.equal(result.code, 'COMMIT_RESPONSE_LOST');
  assert.deepEqual(result.cleanupIssues, ['RELEASE_FAILURE']);
  assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.rollback), false);
  assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, 1);
});

test('an undefined precommit rejection is still a failed transaction', async () => {
  const pg = postgresRecorder();
  const rejected: FaultSchedule = { async checkpoint(point) { if (point === 'BEFORE_COMMIT') return Promise.reject(undefined); return 'CONTINUE'; } };
  const result = await createPostgresAdapter(pg.transport, rejected, digest, 'OFF').save(account, mutations[0]!, snapshot);
  assert.equal(result.state, 'UNEXPECTED_FAILURE'); assert.equal(result.effectCount, 0);
  assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.commit), false);
  assert.equal(pg.queries.some(entry => entry.sql === POSTGRES_SQL.rollback), true);
  assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, 1);
});

test('accepted-result cardinality and pruning provenance are enforced in replay and race recovery for both engines', async () => {
  for (const engine of ['D1', 'POSTGRESQL'] as const) for (const path of ['replay', 'race'] as const) {
    const pgEngine = engine === 'POSTGRESQL', sql = pgEngine ? POSTGRES_SQL : D1_SQL, raw = rawFixtures(pgEngine);
    const pruned = { ...raw.current, account_ref: null, revision: null, updated_at: null, snapshot: null };
    const cases: readonly { rows: readonly unknown[]; expected: 'FAIL' | 'PRUNED' | 'RETAINED' }[] = [
      { rows: [], expected: 'FAIL' },
      { rows: [pruned], expected: 'PRUNED' },
      { rows: [{ ...pruned, updated_at: raw.current.updated_at }], expected: 'FAIL' },
      { rows: [pruned, pruned], expected: 'FAIL' },
      { rows: [raw.current], expected: 'RETAINED' },
      { rows: [{ ...pruned, request_hash: 'f'.repeat(64) }], expected: 'FAIL' },
      { rows: [{ ...pruned, mutation_id: 'mutation-other' }], expected: 'FAIL' },
      { rows: [{ ...pruned, request_hash: null }], expected: 'FAIL' },
    ];
    for (const candidate of cases) {
      const overrides = new Map<string, readonly unknown[]>([[sql.lookupReceipt, path === 'replay' ? [raw.receipt] : []], [sql.readAcceptedResult, candidate.rows]]);
      const d1 = d1Recorder([authority], path === 'race', overrides);
      const pg = postgresRecorder([authority], mutations[0]!, overrides);
      if (path === 'race') {
        const batch = d1.transport.batch;
        d1.transport.batch = async <T>(statements: readonly D1BoundStatement[]) => {
          const result = await batch<T>(statements);
          overrides.set(sql.lookupReceipt, [raw.receipt]);
          return result;
        };
        const query = pg.client.query;
        pg.client.query = async <T>(statement: string, values?: readonly JsonScalar[]) => {
          if (statement === POSTGRES_SQL.insertReceipt) { overrides.set(sql.lookupReceipt, [raw.receipt]); return { rows: [], rowCount: 0 }; }
          return query<T>(statement, values);
        };
      }
      const adapter = pgEngine ? createPostgresAdapter(pg.transport, faults, digest, 'OFF') : createD1Adapter(d1.transport, digest, 'OFF', faults);
      let result;
      try { result = await adapter.save(account, mutations[0]!, snapshot); }
      catch (error) { if (candidate.expected !== 'FAIL') throw error; continue; }
      if (candidate.expected === 'FAIL') {
        assert.equal(result.state, 'UNEXPECTED_FAILURE');
        assert.notEqual(result.code, 'MUTATION_RESULT_PRUNED');
      } else if (candidate.expected === 'PRUNED') {
        assert.equal(result.state, 'EXPECTED_REJECTION'); assert.equal(result.code, 'MUTATION_RESULT_PRUNED'); assert.equal(result.effectCount, 0);
      } else {
        assert.equal(result.state, 'CONFIRMED'); assert.equal(result.effectCount, 0); assert.equal(result.value?.revision, 2);
      }
      if (pgEngine) assert.equal(pg.lifecycle.filter(event => event === 'RELEASE').length, path === 'race' ? 2 : 1);
    }
  }
});

test('D1 fence needs exactly one valid RETURNING row, with zero rows stale and no overflow before transport', async () => {
  const cases: readonly { rows?: readonly unknown[]; expected: 'FAIL' | 'STALE' | 'CONFIRMED' }[] = [
    { rows: [], expected: 'STALE' },
    { rows: [{ data_generation: 2 }], expected: 'CONFIRMED' },
    { rows: [{ data_generation: 2 }, { data_generation: 2 }], expected: 'FAIL' },
    { expected: 'FAIL' }, // success=true alone is not affected-row evidence.
    { rows: [{ data_generation: 3 }], expected: 'FAIL' },
    { rows: [{ data_generation: '2' }], expected: 'FAIL' },
    { rows: [{ data_generation: Number.MAX_SAFE_INTEGER + 1 }], expected: 'FAIL' },
    { rows: [{ data_generation: null }], expected: 'FAIL' },
    { rows: [{ dataGeneration: 2 }], expected: 'FAIL' },
    { rows: [{ data_generation: 2, extra: true }], expected: 'FAIL' },
  ];
  assert.match(D1_SQL.fenceGeneration, /RETURNING data_generation/);
  for (const candidate of cases) {
    const d1 = d1Recorder();
    d1.transport.batch = async <T>(statements: readonly D1BoundStatement[]) => {
      d1.batches.push([...statements]);
      return [{ success: true, ...(candidate.rows === undefined ? {} : { results: candidate.rows as readonly T[] }) }];
    };
    const resultPromise = createD1Adapter(d1.transport, digest, 'OFF', faults).fence(account, 1);
    if (candidate.expected === 'FAIL') { await assert.rejects(resultPromise); continue; }
    const result = await resultPromise;
    if (candidate.expected === 'STALE') {
      assert.equal(result.state, 'EXPECTED_REJECTION'); assert.equal(result.code, 'FENCE_STALE'); assert.equal(result.effectCount, 0);
    } else {
      assert.equal(result.state, 'CONFIRMED'); assert.equal(result.value?.generation, 2); assert.equal(result.effectCount, 1);
    }
    assert.deepEqual(d1.prepared[0]?.values, ['INJECTED_BY_FUTURE_RUN', account.accountRef, 'saas-account-identity-v1', 1]);
    assert.equal(d1.batches.length, 1);
  }
  const overflow = d1Recorder();
  await assert.rejects(createD1Adapter(overflow.transport, digest, 'OFF', faults).fence(account, Number.MAX_SAFE_INTEGER));
  assert.equal(overflow.prepared.length + overflow.batches.length, 0);
});
