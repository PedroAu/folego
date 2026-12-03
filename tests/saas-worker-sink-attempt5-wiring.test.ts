import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
// @ts-expect-error Approved pure ESM dependency has no separate declaration artifact.
import { buildOptions } from '../qa/saas-01-worker-sink-checkpoint/attempt5-options.mjs';
// @ts-expect-error Approved pure ESM dependency.
import { createBootState, bootTransition } from '../qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs';
// @ts-expect-error Pure replay/predicate contract, no declaration artifact.
import { replayJournal, candidateEligible, createEvidence, readEvidence } from '../qa/saas-01-worker-sink-checkpoint/attempt5-supervisor.mjs';

// Imports themselves are the probe. No explicit filesystem/process/network/timer adapter
// may load, and historical fixtures/runners are excluded. This hook is a test oracle,
// not an OS sandbox or proof about the future converter's transitive effects.
const loaded: string[] = [];
const hook = registerHooks({ resolve(specifier, context, nextResolve) {
  loaded.push(specifier);
  if (/^(?:miniflare|workerd|drizzle-orm|node:(?:fs|child_process|worker_threads|http|https|net|tls|timers))(?:$|\/)/.test(specifier)
    || /(?:run-attempt-|attempt4|attempt-4)/.test(specifier)) throw Error('WIRING_FORBIDDEN_IMPORT');
  return nextResolve(specifier, context);
} });
const modules = await (async () => {
  try {
    // @ts-expect-error Static-wiring ESM gate deliberately has no declaration artifact.
    const gate = await import('../qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs');
    // @ts-expect-error Static-wiring ESM fixture deliberately has no declaration artifact.
    const fixture = await import('./helpers/saas-worker-sink-attempt5-fixture.mjs');
    const runtime = await import('./saas-worker-sink-attempt5.runtime.ts');
    return { gate, fixture, runtime };
  } finally { hook.deregister(); }
})();
const { gate, fixture, runtime } = modules;
const input = () => ({ tempRoot: '/synthetic/owned', runDirectory: '/synthetic/owned/worker-runtime',
  serverDirectory: '/synthetic/owned/worker-runtime/server', clientDirectory: '/synthetic/owned/worker-runtime/client',
  compatibilityDate: '2026-10-06', compatibilityFlags: ['nodejs_compat'], moduleNames: ['index.js', 'chunks/x.js'],
  privateRequestSource: 'synthetic helper', token: 'a'.repeat(64), handleStructuredLogs: () => {}, denyEgress: () => {}, storageEnabled: true, admissionLimit: 100 });
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const ownedIO = (calls: string[]) => ({ realpath: async (path: string) => { calls.push(`real:${path}`); return path; },
  lstat: async (path: string) => { calls.push(`stat:${path}`); return { symlink: false, directory: !path.endsWith('.js') }; },
  readText: async (path: string) => { calls.push(`read:${path}`); return `contents:${path}`; }, sha256: hash });

test('all three imports are inert and exclude runtime/converter/fs/process/runner dependencies', () => {
  assert.equal(typeof fixture.createWorkerSinkFixture, 'function');
  assert.equal(typeof runtime.runWorkerSinkRuntime, 'function'); assert.equal(typeof gate.cliMain, 'function');
  assert.ok(loaded.length > 0);
  assert.equal(loaded.some(value => /miniflare|workerd|run-attempt-|node:fs|node:child_process/.test(value)), false);
  assert.strictEqual(fixture.optionsBuilder, buildOptions);
  assert.strictEqual(gate.optionsBuilder, buildOptions);
});

test('main guard is exact and converter import lives only in an explicit future function', () => {
  assert.equal(gate.isMain('file:///synthetic/check.mjs', '/synthetic/check.mjs'), true);
  assert.equal(gate.isMain('file:///synthetic/check.mjs', '/synthetic/tests.test.ts'), false);
  assert.equal(gate.isMain('file:///synthetic/check.mjs', undefined), false);
  assert.match(gate.convertPreparedManifest.toString(), /import\(['"]miniflare['"]\)/);
  assert.doesNotMatch(gate.convertPreparedManifest.toString(), /new Miniflare/);
  assert.match(fixture.createWorkerSinkFixture.toString(), /import\(['"]miniflare['"]\)/);
  assert.doesNotMatch(runtime.runWorkerSinkRuntime.toString(), /process\.on|process\.env|run-attempt-|attempt-4|attempt4/);
});

test('inventory checks root, every parent and leaf realpath/symlink before any converter callback', async () => {
  const calls: string[] = [], source = input();
  const inventory = await fixture.validateOwnedInventory(source, ownedIO(calls));
  assert.equal(inventory.length, 2); assert.equal(inventory[0].sha256, hash(`contents:${source.serverDirectory}/index.js`));
  assert.ok(calls.includes(`stat:${source.serverDirectory}/chunks`));
  const io = ownedIO([]);
  await assert.rejects(fixture.validateOwnedInventory(source, { ...io, realpath: async () => '/escaped' }), /SINK_OWNED_INVENTORY_INVALID/);
  await assert.rejects(fixture.validateOwnedInventory(source, { ...io, lstat: async () => ({ symlink: true, directory: true }) }), /SINK_OWNED_INVENTORY_INVALID/);
});

test('boot awaits READY then worker then D1 without emitting nominal suboperation frames', async () => {
  const calls: string[] = []; let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const running = fixture.bootWithAdapters({ ready: async () => { calls.push('ready'); await pending; },
    getWorker: async () => { calls.push('worker'); return 'worker'; }, getD1: async () => { calls.push('d1'); return 'd1'; },
    publishFailure: async () => { calls.push('failure'); return true; }, cleanup: async () => { calls.push('cleanup'); } });
  await Promise.resolve(); assert.deepEqual(calls, ['ready']); release();
  const result = await running; assert.deepEqual(calls, ['ready', 'worker', 'd1']);
  assert.equal(result.state.returned, 3); assert.equal(result.worker, 'worker'); assert.equal(result.database, 'd1');
});

for (const failing of ['ready', 'getWorker', 'getD1'] as const) test(`boot ${failing} publishes failure before pending cleanup and preserves primary null`, async () => {
  const calls: string[] = []; let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const ports = { ready: async () => {}, getWorker: async () => 'worker', getD1: async () => 'd1',
    publishFailure: async (state: { primaryFailure: { suboperation: string } }) => { calls.push(state.primaryFailure.suboperation); return true; },
    cleanup: async () => { calls.push('cleanup'); await pending; } };
  const running = fixture.bootWithAdapters({ ...ports, [failing]: async () => { throw null; } });
  for (let index = 0; index < 8; index++) await Promise.resolve();
  assert.deepEqual(calls, [{ ready: 'BOOT_READY', getWorker: 'BOOT_GET_WORKER', getD1: 'BOOT_GET_D1' }[failing], 'cleanup']);
  release(); const result = await running;
  assert.strictEqual(result.primaryError, null); assert.notEqual(result.state.primaryFailure, null); assert.equal(result.failureDurable, true);
});

test('cleanup is single-settlement, ATTEMPT precedes awaits, removal needs absence and failure never becomes success', async () => {
  const calls: string[] = []; let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const close = fixture.createCleanupAdapter({ dispose: async () => { calls.push('dispose'); await pending; },
    remove: async () => { calls.push('remove'); }, absent: async () => true }, { runtime: true, directory: true });
  const first = close.close(), second = close.close();
  assert.strictEqual(first, second); assert.equal(close.state().dispose.outcome, 'attempted'); release();
  assert.equal((await first).closed, true); assert.deepEqual(calls, ['dispose', 'remove']);
  const rejected = fixture.createCleanupAdapter({ dispose: async () => { throw Error('private dispose'); }, remove: async () => { calls.push('remove after failed dispose'); }, absent: async () => true }, { runtime: true, directory: true });
  await assert.rejects(rejected.close(), /SINK_CLEANUP_FAILED/);
  assert.equal(rejected.state().dispose.outcome, 'failed'); assert.equal(rejected.state().remove.outcome, 'succeeded');
  assert.equal(calls.at(-1), 'remove after failed dispose');
});

test('runtime bridge writes/fsyncs v5 before ACK and preserves boot fields with the shared protocol', async () => {
  const calls: string[] = [], bridge = runtime.createRuntimeBridge({ now: () => 0,
    write: async () => { calls.push('write'); }, fsync: async () => { calls.push('fsync'); }, sendAck: async () => { calls.push('ack'); } });
  for (const stage of ['PREFLIGHT_HASH', 'BOOT_COPY', 'BOOT_CONFIG', 'BOOT_MINIFLARE'] as const) {
    await bridge.transition(stage, 'ENTER'); await bridge.transition(stage, 'COMPLETE');
  }
  await bridge.transition('BOOT_DB', 'ENTER');
  const state = bootTransition(bootTransition(createBootState(), { kind: 'ENTER', suboperation: 'BOOT_READY' }), { kind: 'FAIL', suboperation: 'BOOT_READY', classification: { category: 'UNKNOWN', site: 'UNKNOWN' } });
  assert.equal(await bridge.bootFailure(state), true);
  assert.deepEqual(calls.slice(-3), ['write', 'fsync', 'ack']);
  const protocol = bridge.snapshot(); assert.equal(protocol.v, 5); assert.equal(protocol.stageFailure.boot.suboperation, 'BOOT_READY');
  assert.equal(protocol.failure, null); assert.equal(protocol.acks.at(-1).v, 5);
  assert.equal(runtime.RUNTIME_IDENTITY.attemptId, 'attempt-5');
  assert.deepEqual(runtime.ORACLE_IDS, Array.from({ length: 9 }, (_, index) => `SINK-0${index + 1}`));
  for (const id of runtime.ORACLE_IDS) assert.ok(runtime.runWorkerSinkRuntime.toString().includes(`'${id}'`));
});

test('gate parent is blocked without verified confinement; owned fake child has bounded stdout and cleanup', async () => {
  const source = input(), inventory = await fixture.validateOwnedInventory(source, ownedIO([]));
  const expected = gate.expectedManifestVariants(source, inventory, 'a'.repeat(64));
  const calls: string[] = [], context = { tempRoot: '/synthetic/owned', isolation: { verified: true, networkDenied: true, extraSubprocessDenied: true, filesystemConfined: true }, expectedVariants: expected };
  const report = gate.makeManifestReport(expected);
  const ports = { now: () => 0, schedule: () => 1, cancel: () => {}, startOwnedChild: async () => {
    calls.push('child'); return { stdout: JSON.stringify(report), stderr: '', exitCode: 0, signal: null, naturalStopped: true, quiescent: true }; },
    stopOwnedChild: async () => { calls.push('stop'); return true; }, cleanupOwned: async () => { calls.push('cleanup'); return true; } };
  await assert.rejects(gate.runManifestGate({ ...context, isolation: { ...context.isolation, verified: false } }, ports), /SINK_MANIFEST_ISOLATION_UNVERIFIED/);
  assert.deepEqual(calls, []);
  const result = await gate.runManifestGate(context, ports); assert.equal(result.status, 'CONVERTED'); assert.deepEqual(calls, ['child', 'cleanup']);
  await assert.rejects(gate.runManifestGate(context, { ...ports, startOwnedChild: async () => ({ stdout: 'x'.repeat(1025), stderr: '', exitCode: 0, signal: null, naturalStopped: true, quiescent: true }) }), /SINK_MANIFEST_GATE_RED/);
});

test('H1: inherited one-shot channel replaces ambient boolean/env child authorization', () => {
  // Inspect the hazardous old branch; never call it while it can load real FS/converter.
  assert.doesNotMatch(gate.cliMain.toString(), /adapters\.childAuthorized/);
  assert.equal(typeof gate.consumeChildHandshake, 'function');
});

test('H2: owned root canonicalizes the trusted ancestor alias and retains strict descendants', async () => {
  assert.equal(typeof gate.canonicalizeOwnedRoot, 'function');
  const result = await gate.canonicalizeOwnedRoot('/var/synthetic/owned', {
    realpath: async () => '/private/var/synthetic/owned', lstat: async () => ({ symlink: false, directory: true }),
  });
  assert.equal(result, '/private/var/synthetic/owned');
  await assert.rejects(gate.canonicalizeOwnedRoot('/var/synthetic/owned', {
    realpath: async () => '/private/var/synthetic/owned', lstat: async () => ({ symlink: true, directory: true }),
  }), /SINK_MANIFEST_ROOT_INVALID/);
});

test('H3: failed cleanup publishes one negative snapshot instead of dropping known outcomes', async () => {
  const snapshots: unknown[] = [];
  const close = fixture.createCleanupAdapter({ dispose: async () => { throw Error('private dispose'); },
    remove: async () => {}, absent: async () => true }, { runtime: true, directory: true },
  { onSnapshot: async (state: unknown) => { snapshots.push(state); } });
  await assert.rejects(close.close(), /SINK_CLEANUP_FAILED/);
  assert.equal(snapshots.length, 1);
  assert.equal(close.state().dispose.outcome, 'failed'); assert.equal(close.state().remove.outcome, 'succeeded');
});

test('H4: opaque hex+boolean report is not evidence for three exact bound variants', async () => {
  const context = { tempRoot: '/synthetic/owned', isolation: { verified: true, networkDenied: true, extraSubprocessDenied: true, filesystemConfined: true },
    expectedVariants: ['normal', 'rate-limited', 'storage-disabled'].map(id => ({ id, input: 'b'.repeat(64), count: 4 })) };
  const opaque = { v: 5, attemptId: 'attempt-5', status: 'CONVERTED', mainModule: 'qa-sink-entry.mjs', inputSha256: 'a'.repeat(64), invariantsValidated: true };
  await assert.rejects(gate.runManifestGate(context, { now: () => 0, schedule: () => 1, cancel: () => {},
    startOwnedChild: async () => ({ stdout: JSON.stringify(opaque), stderr: '', exitCode: 0, signal: null, naturalStopped: true, quiescent: true }),
    stopOwnedChild: async () => true, cleanupOwned: async () => true }), /SINK_MANIFEST_GATE_RED/);
});

test('H5: config completes after inventory and Miniflare stage opens before import/conversion', () => {
  const source = fixture.createWorkerSinkFixture.toString();
  assert.ok(source.indexOf("await onTransition('BOOT_CONFIG', 'COMPLETE')") > source.indexOf('const moduleInventory = await validateOwnedInventory'));
  assert.ok(source.indexOf("await onTransition('BOOT_MINIFLARE', 'ENTER')") < source.indexOf("await import('miniflare')"));
});

test('H1: handshake consumes an inherited dedicated channel once, binds root/nonce and blocks env-only before loaders', async () => {
  const root = '/synthetic/owned', nonce = 'b'.repeat(64), capability = 'c'.repeat(64), sent: unknown[] = [];
  const proof = (phase: string) => hash(JSON.stringify({ phase, attemptId: 'attempt-5', tempRoot: root, nonce, capability }));
  const payload = { v: 5, attemptId: 'attempt-5', tempRoot: root, nonce, capability };
  const queue = [payload, { v: 5, attemptId: 'attempt-5', nonce, proof: proof('CONFIRM') }];
  let closed = 0;
  const channel = { fd: 3, kind: 'PIPE', receive: async () => queue.shift(), send: async (value: unknown) => { sent.push(value); }, close: () => { closed++; } };
  const consume = gate.createHandshakeConsumer();
  assert.deepEqual(await consume(channel, root), { tempRoot: root, attemptId: 'attempt-5' });
  assert.deepEqual(sent, [{ v: 5, attemptId: 'attempt-5', nonce, proof: proof('ACK') }]); assert.equal(closed, 1);
  await assert.rejects(consume(channel, root), /SINK_MANIFEST_HANDSHAKE_INVALID/);
  for (const bad of [null, { ...channel, fd: 4 }, { ...channel, kind: 'FILE' },
    { ...channel, receive: async () => ({ ...payload, tempRoot: '/other' }) },
    { ...channel, receive: async () => ({ ...payload, extra: true }) }]) {
    await assert.rejects(gate.createHandshakeConsumer()(bad, root), /SINK_MANIFEST_HANDSHAKE_INVALID/);
  }
  await assert.rejects(gate.cliMain(['--owned-conversion-child', root], { childAuthorized: true, channel: null }), /SINK_MANIFEST_HANDSHAKE_INVALID/);
});

test('H4: exact three-variant report is bounded, auditable and rejects mutations despite recomputed aggregate', async () => {
  const source = input(), inventory = await fixture.validateOwnedInventory(source, ownedIO([]));
  const expected = gate.expectedManifestVariants(source, inventory, 'a'.repeat(64)), report = gate.makeManifestReport(expected);
  assert.equal(gate.validateManifestReport(report, expected), true); assert.ok(Buffer.byteLength(JSON.stringify(report)) <= 1024);
  assert.deepEqual(report.variants.map((row: {id: string}) => row.id), ['normal', 'rate-limited', 'storage-disabled']);
  for (const mutate of [
    (value: typeof report) => { value.variants.pop(); },
    (value: typeof report) => { value.variants[1] = value.variants[0]; },
    (value: typeof report) => { value.variants.reverse(); },
    (value: typeof report) => { value.variants[0].input = 'b'.repeat(64); },
    (value: typeof report) => { value.variants[1].manifest = 'b'.repeat(64); },
    (value: typeof report) => { value.variants[2].checks[0] = false; },
    (value: typeof report) => { value.variants[0].count++; },
  ]) {
    const changed = structuredClone(report); mutate(changed);
    assert.equal(gate.validateManifestReport(gate.makeManifestReport(changed.variants), expected), false);
  }
  assert.equal(gate.validateManifestReport({ ...report, hash: '0'.repeat(64) }, expected), false);
  assert.equal(JSON.stringify(report).includes(source.token), false); assert.equal(JSON.stringify(report).includes(source.serverDirectory), false);
});

type LifecyclePorts = Parameters<typeof runtime.runRuntimeLifecycle>[1];
type FactoryContext = Parameters<NonNullable<LifecyclePorts['createFixture']>>[0];
async function fakeBoot(context: FactoryContext, failing?: string) {
  for (const stage of ['BOOT_COPY', 'BOOT_CONFIG', 'BOOT_MINIFLARE', 'BOOT_DB', 'BOOT_MIGRATE'] as const) {
    if (stage !== 'BOOT_COPY') await context.onTransition(stage, 'ENTER');
    if (stage === 'BOOT_CONFIG' && failing === 'config' || stage === 'BOOT_MINIFLARE' && ['import', 'conversion', 'constructor'].includes(failing ?? '')) throw Error(`synthetic ${failing}`);
    await context.onTransition(stage, 'COMPLETE');
  }
}
function lifecyclePorts(records: string[], factory: NonNullable<LifecyclePorts['createFixture']>): LifecyclePorts {
  return { now: () => 0, childDeadlineMs: 110000, preflight: async () => {}, within: async operation => operation,
    write: async raw => { records.push(raw); }, fsync: async () => {}, sendAck: async () => {},
    writeCandidate: async () => {}, createFixture: factory };
}
for (const failing of ['config', 'import', 'conversion', 'constructor', 'createFixture']) {
  test(`H3/H5: ${failing} failure closes one cleanup summary and negative result without failure after COMPLETE`, async () => {
    const records: string[] = [], primary = new Error(`private ${failing}`);
    const ports = lifecyclePorts(records, async context => {
      if (failing === 'createFixture') throw primary;
      try { await fakeBoot(context, failing); } catch { throw primary; }
      throw Error('unreachable');
    });
    const result = await runtime.runRuntimeLifecycle('/synthetic/owned', ports, async () => { throw Error('workload must not run'); });
    const rows = records.map(raw => JSON.parse(raw)), failures = rows.filter(row => row.kind === 'STAGE_FAILED');
    assert.equal(result.status, 'CANDIDATE_ERROR'); assert.strictEqual(result.primaryError, primary);
    assert.equal(failures.length, 1); assert.equal(failures[0].stage, failing === 'createFixture' ? 'BOOT_COPY' : failing === 'config' ? 'BOOT_CONFIG' : 'BOOT_MINIFLARE');
    assert.equal(rows.filter(row => row.kind === 'CLEANUP_OPERATION').length, 1);
    assert.equal(rows.filter(row => row.kind === 'TERMINAL').length, 1);
    assert.equal(result.protocolFailure, null); assert.equal(result.cleanup.closed, false);
    assert.equal(JSON.stringify(result).includes(`private ${failing}`), false);
  });
}

for (const failing of ['dispose', 'remove', 'pending', 'publish', 'result-write']) {
  test(`H3: ${failing} outcome preserves primary and known cleanup with one bounded summary`, async () => {
    const records: string[] = [], primary = new Error('private original'), calls: string[] = [];
    let release: () => void = () => {}, controller: ReturnType<typeof fixture.createCleanupAdapter>;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const ports = lifecyclePorts(records, async context => {
      await fakeBoot(context);
      controller = fixture.createCleanupAdapter({ dispose: async () => { calls.push('dispose'); if (failing === 'dispose') throw Error('private dispose'); if (failing === 'pending') await pending; },
        remove: async () => { calls.push('remove'); if (failing === 'remove') throw Error('private remove'); }, absent: async () => true },
      { runtime: true, directory: true }, { onSnapshot: context.onCleanup });
      context.onCleanupController(controller);
      return { close: controller.close } as never;
    });
    if (failing === 'pending') ports.within = async (operation, _maximum, code) => { if (code === 'SINK_CLEANUP_DEADLINE') throw Error('cutoff'); return operation; };
    if (failing === 'publish') ports.write = async raw => { records.push(raw); if (JSON.parse(raw).kind === 'CLEANUP_OPERATION') throw Error('private journal'); };
    if (failing === 'result-write') ports.writeCandidate = async () => { throw Error('private write'); };
    const result = await runtime.runRuntimeLifecycle('/synthetic/owned', ports, async (_fixture, bridge) => {
      await bridge.transition('SINK_01_CANARY', 'ENTER'); throw primary;
    });
    const summaries = records.map(raw => JSON.parse(raw)).filter(row => row.kind === 'CLEANUP_OPERATION');
    assert.equal(summaries.length, 1); assert.strictEqual(result.primaryError, primary); assert.equal(result.status, 'CANDIDATE_ERROR');
    assert.equal(summaries[0].cleanup.failure, failing === 'dispose' || failing === 'remove' ? 'CLEANUP_FAILED' : failing === 'pending' ? 'CLEANUP_TIMEOUT' : null);
    if (failing === 'dispose') { assert.equal(summaries[0].cleanup.dispose.outcome, 'failed'); assert.equal(summaries[0].cleanup.remove.outcome, 'succeeded'); }
    if (failing === 'remove') { assert.equal(summaries[0].cleanup.dispose.outcome, 'succeeded'); assert.equal(summaries[0].cleanup.remove.outcome, 'failed'); }
    if (failing === 'pending') {
      assert.equal(summaries[0].cleanup.pendingOperations, 1); assert.equal(summaries[0].cleanup.dispose.outcome, 'attempted');
      assert.equal(summaries[0].cleanup.remove.outcome, 'unknown'); assert.equal(summaries[0].cleanup.closed, false);
      release(); for (let index = 0; index < 8; index++) await Promise.resolve();
      assert.deepEqual(calls, ['dispose']); assert.equal(controller!.state().pendingOperations, 1);
    }
    if (failing === 'result-write') assert.equal(result.resultWriteFailure, 'RESULT_WRITE_FAILED');
    if (failing === 'publish') assert.equal(result.protocolFailure, 'IPC_DURABILITY_FAILED');
  });
}

test('R1-A: lifecycle opens BOOT_COPY before a factory rejecting without any transition, then closes durable negative trace', async () => {
  const records: string[] = [], acks: unknown[] = [], primary = new Error('private immediate factory failure');
  let copyOwnedAtCall = false, written = 0;
  const ports = lifecyclePorts(records, async () => {
    const rows = records.map(raw => JSON.parse(raw));
    copyOwnedAtCall = rows.at(-1)?.stage === 'BOOT_COPY' && rows.at(-1)?.transition === 'ENTER';
    throw primary;
  });
  ports.sendAck = async ack => { acks.push(ack); }; ports.writeCandidate = async () => { written++; };
  const result = await runtime.runRuntimeLifecycle('/synthetic/owned', ports, async () => { throw Error('unreachable workload'); });
  assert.equal(result.protocolFailure, null); assert.equal(copyOwnedAtCall, true);
  assert.strictEqual(result.primaryError, primary); assert.equal(result.status, 'CANDIDATE_ERROR'); assert.equal(written, 1);
  const rows = records.map(raw => JSON.parse(raw));
  assert.equal(rows.filter(row => row.channel === 'progress' && row.stage === 'BOOT_COPY' && row.transition === 'ENTER').length, 1);
  assert.equal(rows.filter(row => row.kind === 'STAGE_FAILED').length, 1);
  assert.equal(rows.find(row => row.kind === 'STAGE_FAILED').stage, 'BOOT_COPY');
  for (const kind of ['CLEANUP_OPERATION', 'TERMINAL']) assert.equal(rows.filter(row => row.kind === kind).length, 1);
  assert.equal(rows.filter(row => row.stage === 'CLEANUP' && row.transition === 'COMPLETE').length, 1);
  assert.equal(rows.filter(row => row.stage === 'RESULT_WRITE' && row.transition === 'COMPLETE').length, 1);
  const replay = replayJournal(records.join(''), acks);
  assert.equal(replay.failure, null); assert.equal(replay.acks.length, rows.length);
  assert.equal(replay.stageFailure.stage, 'BOOT_COPY'); assert.equal(replay.stageFailure.kind, 'STAGE_FAILED');
  assert.equal(readEvidence(JSON.stringify(createEvidence('TERMINAL', replay, 'NONE', 'NOT_CHECKED')), 'TERMINAL').primaryDurable, true);
  assert.equal(candidateEligible({ outcome: {status: 'READY', quiescent: true, timedOut: false}, protocol: replay, runtime: result, drift: 'MATCH' }), false);
});

for (const delivery of ['return', 'reject'] as const) test(`R1-B: ${delivery} a closed child cutoff after synchronized BOOT_DB ENTER preserves deadline only and closes negative trace`, async () => {
  const records: string[] = [], acks: unknown[] = [];
  let entered: () => void = () => {}, workloadCalls = 0;
  const atBootDb = new Promise<void>(resolve => { entered = resolve; });
  const cutoff = Object.freeze({ v: 5, kind: 'SINK_DEADLINE', origin: 'childCutoff', deadlineMs: 110000, action: 'TERMINATE_GROUP', code: 'CHILD_TIMEOUT' });
  const ports = lifecyclePorts(records, async context => {
    const last = records.map(raw => JSON.parse(raw)).at(-1);
    if (last?.stage !== 'BOOT_COPY' || last?.transition !== 'ENTER') await context.onTransition('BOOT_COPY', 'ENTER');
    await context.onTransition('BOOT_COPY', 'COMPLETE');
    for (const stage of ['BOOT_CONFIG', 'BOOT_MINIFLARE'] as const) {
      await context.onTransition(stage, 'ENTER'); await context.onTransition(stage, 'COMPLETE');
    }
    await context.onTransition('BOOT_DB', 'ENTER'); entered();
    return new Promise<never>(() => {});
  });
  ports.sendAck = async ack => { acks.push(ack); };
  ports.within = async (operation, _maximum, code) => {
    if (code === 'SINK_CREATE_DEADLINE') {
      await atBootDb;
      if (delivery === 'reject') throw cutoff;
      return cutoff as never;
    }
    return operation;
  };
  const result = await runtime.runRuntimeLifecycle('/synthetic/owned', ports, async () => { workloadCalls++; throw Error('workload must never run after cutoff'); });
  assert.equal(result.protocolFailure, null); assert.equal(workloadCalls, 0);
  assert.strictEqual(result.primaryError, cutoff); assert.equal(result.status, 'CANDIDATE_ERROR');
  const rows = records.map(raw => JSON.parse(raw)), deadlines = rows.filter(row => row.kind === 'DEADLINE');
  assert.equal(deadlines.length, 1); assert.equal(deadlines[0].stage, 'BOOT_DB');
  assert.equal(deadlines[0].origin, 'childCutoff'); assert.equal(deadlines[0].deadlineMs, 110000);
  assert.equal(deadlines[0].action, 'TERMINATE_GROUP'); assert.equal(deadlines[0].code, 'CHILD_TIMEOUT');
  assert.equal(Object.hasOwn(deadlines[0], 'boot'), false); assert.equal(rows.filter(row => row.kind === 'STAGE_FAILED').length, 0);
  for (const kind of ['CLEANUP_OPERATION', 'TERMINAL']) assert.equal(rows.filter(row => row.kind === kind).length, 1);
  assert.equal(rows.filter(row => row.stage === 'CLEANUP' && row.transition === 'COMPLETE').length, 1);
  assert.equal(rows.filter(row => row.stage === 'RESULT_WRITE' && row.transition === 'COMPLETE').length, 1);
  assert.ok(rows.findIndex(row => row.kind === 'DEADLINE') < rows.findIndex(row => row.stage === 'CLEANUP'));
  const replay = replayJournal(records.join(''), acks);
  assert.equal(replay.failure, null); assert.equal(replay.acks.length, rows.length);
  assert.deepEqual(replay.stageFailure, deadlines[0]); assert.deepEqual(result.primaryStageFailure, deadlines[0]);
  assert.equal(readEvidence(JSON.stringify(createEvidence('TERMINAL', replay, 'NONE', 'NOT_CHECKED')), 'TERMINAL').primaryDurable, true);
  assert.equal(candidateEligible({ outcome: {status: 'READY', quiescent: true, timedOut: false}, protocol: replay, runtime: result, drift: 'MATCH' }), false);
});

test('R1: deadline factory/validator are closed v5 and never inspect error messages, names or stacks', () => {
  const fields = { origin: 'childCutoff', deadlineMs: 110000, action: 'TERMINATE_GROUP', code: 'CHILD_TIMEOUT' };
  const fact = runtime.createDeadlineFact(fields);
  assert.equal(Object.isFrozen(fact), true); assert.equal(runtime.isDeadlineFact(fact), true);
  assert.deepEqual(fact, { v: 5, kind: 'SINK_DEADLINE', ...fields });
  for (const value of [{ ...fact, v: 1 }, { ...fact, origin: 'arbitrary' }, { ...fact, deadlineMs: -1 },
    { ...fact, deadlineMs: Number.NaN }, { ...fact, action: 'ABORT_REQUESTED' }, { ...fact, code: 'NONE' },
    { ...fact, boot: { suboperation: 'BOOT_READY' } }, Object.defineProperty({ ...fact }, Symbol('extra'), { value: 'private' })]) {
    assert.equal(runtime.isDeadlineFact(value), false);
  }
  let reads = 0;
  const error = Object.defineProperties(new Error(), { message: { get() { reads++; throw Error('private'); } },
    name: { get() { reads++; throw Error('private'); } }, stack: { get() { reads++; throw Error('private'); } } });
  assert.equal(runtime.isDeadlineFact(error), false); assert.equal(reads, 0);
  assert.throws(() => runtime.createDeadlineFact({ ...fields, message: 'private' }), /SINK_DEADLINE_FACT_INVALID/);
  assert.throws(() => runtime.createDeadlineFact({ ...fields, code: 'RUNNER_TIMEOUT' }), /SINK_DEADLINE_FACT_INVALID/);
  assert.doesNotMatch(fixture.createWorkerSinkFixture.toString(), /onTransition\('BOOT_COPY', 'ENTER'\)/);
});

test('R1: failed deadline persistence retains non-durable fact without ACK or invented boot context', async () => {
  const records: string[] = [];
  const bridge = runtime.createRuntimeBridge({ now: () => 0, write: async raw => {
    records.push(raw); if (JSON.parse(raw).kind === 'DEADLINE') throw Error('private journal failure');
  }, fsync: async () => {}, sendAck: async () => {} });
  for (const stage of ['PREFLIGHT_HASH', 'BOOT_COPY', 'BOOT_CONFIG', 'BOOT_MINIFLARE'] as const) {
    await bridge.transition(stage, 'ENTER'); await bridge.transition(stage, 'COMPLETE');
  }
  await bridge.transition('BOOT_DB', 'ENTER');
  const fact = runtime.createDeadlineFact({ origin: 'childCutoff', deadlineMs: 110000, action: 'TERMINATE_GROUP', code: 'CHILD_TIMEOUT' });
  await assert.rejects(bridge.deadline(fact), /SINK_IPC_FAILED/);
  const protocol = bridge.snapshot();
  assert.equal(protocol.failure, 'IPC_DURABILITY_FAILED'); assert.equal(protocol.stageFailure.kind, 'DEADLINE');
  assert.equal(Object.hasOwn(protocol.stageFailure, 'boot'), false);
  assert.equal(protocol.diagnostics.filter((row: {kind: string}) => row.kind === 'DEADLINE').length, 1);
  assert.equal(readEvidence(JSON.stringify(createEvidence('TERMINAL', protocol, 'NONE', 'NOT_CHECKED')), 'TERMINAL').primaryDurable, false);
});
