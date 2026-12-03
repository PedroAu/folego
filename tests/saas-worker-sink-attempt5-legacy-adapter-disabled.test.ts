import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
// @ts-expect-error Pure ESM checkpoint contracts deliberately have no declaration artifacts.
import * as gate from '../qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs';

// GC-READINESS-02 regression source. These synthetic checks do not attest host isolation
// or authorize converter/runtime execution. No real process adapter is installed.
const BLOCKED = 'SINK_MANIFEST_ISOLATION_UNVERIFIED';
const ROOT = '/synthetic/owned';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const isolated = () => ({ verified: true, networkDenied: true,
  extraSubprocessDenied: true, filesystemConfined: true });

function expectedVariants() {
  const source = { tempRoot: ROOT, runDirectory: `${ROOT}/worker-runtime`,
    serverDirectory: `${ROOT}/worker-runtime/server`, clientDirectory: `${ROOT}/worker-runtime/client`,
    compatibilityDate: '2026-10-06', compatibilityFlags: ['nodejs_compat'], moduleNames: ['index.js'],
    privateRequestSource: 'synthetic helper', token: 'a'.repeat(64), handleStructuredLogs: () => {},
    denyEgress: () => {}, storageEnabled: true, admissionLimit: 100 };
  const contents = 'export default {};';
  const inventory = [{ name: 'index.js', realpath: `${source.serverDirectory}/index.js`,
    symlink: false, contents, bytes: Buffer.byteLength(contents), sha256: sha256(contents) }];
  return gate.expectedManifestVariants(source, inventory, 'b'.repeat(64));
}

function assertBlocked(error: unknown): boolean {
  assert.ok(error instanceof Error);
  assert.equal(error.message, BLOCKED);
  for (const key of ['context', 'ports', 'tempRoot', 'cause']) {
    assert.equal(Object.hasOwn(error, key), false, key);
  }
  return true;
}

async function rejectAdapter(args: unknown[], receiver?: unknown) {
  let pending: Promise<unknown> | undefined;
  assert.doesNotThrow(() => { pending = Reflect.apply(gate.createOwnedProcessAdapter, receiver, args); });
  assert.ok(pending instanceof Promise);
  await assert.rejects(pending, assertBlocked);
}

function hostileProxy(touched: () => never) {
  return new Proxy({}, { get: touched, set: touched, has: touched, ownKeys: touched,
    getOwnPropertyDescriptor: touched, getPrototypeOf: touched, setPrototypeOf: touched,
    defineProperty: touched, deleteProperty: touched, isExtensible: touched, preventExtensions: touched });
}

test('GC-READINESS-02: nominal capabilities, absent inputs and extra arguments always reject asynchronously', async () => {
  let calls = 0;
  const enforcement = { capabilities: isolated(), wrapCommand: () => { calls++; return {}; } };
  const variants = expectedVariants();
  const cases: unknown[][] = [[], [undefined], [undefined, undefined], [null, null],
    [enforcement, variants], [enforcement, variants, { authorized: true }],
    [{}, []], [false, 0], ['authorized', Symbol('unused')], [() => { calls++; }, variants]];
  for (const args of cases) await rejectAdapter(args);
  assert.equal(calls, 0);
});

test('GC-READINESS-02: getters, inherited accessors, coercion and callbacks are never observed', async () => {
  let reads = 0, calls = 0;
  const getter = () => { reads++; throw Error('UNEXPECTED_INPUT_READ'); };
  const callback = () => { calls++; throw Error('UNEXPECTED_CALLBACK'); };
  const value = Object.create(Object.defineProperty({}, 'capabilities', { get: getter }));
  for (const key of ['wrapCommand', 'expectedVariants', 'context', 'ports', 'env', 'now',
    'host', 'then', 'toJSON', 'toString', 'valueOf']) {
    Object.defineProperty(value, key, { enumerable: true, get: getter });
  }
  Object.defineProperty(value, Symbol.toPrimitive, { get: getter });
  const callbacks = Object.freeze({ wrapCommand: callback, now: callback, sha256: callback,
    startOwnedChild: callback, stopOwnedChild: callback, cleanupOwned: callback });
  await rejectAdapter([value, value, callbacks, callback], value);
  await rejectAdapter([callbacks, callbacks, callback], callbacks);
  assert.equal(reads, 0);
  assert.equal(calls, 0);
});

test('GC-READINESS-02: argument and this proxies including revoked objects/functions are opaque', async () => {
  let traps = 0;
  const touched = (): never => { traps++; throw Error('UNEXPECTED_PROXY_TRAP'); };
  const proxy = hostileProxy(touched);
  const callable = new Proxy(() => {}, { apply: touched, construct: touched,
    get: touched, getPrototypeOf: touched, ownKeys: touched });
  const revokedObject = Proxy.revocable({}, {});
  const revokedFunction = Proxy.revocable(() => {}, {});
  revokedObject.revoke(); revokedFunction.revoke();
  for (const value of [proxy, callable, revokedObject.proxy, revokedFunction.proxy]) {
    await rejectAdapter([value, value, value], value);
  }
  assert.equal(traps, 0);
});

test('GC-READINESS-02: sequential and concurrent calls have no one-shot state or callback activity', async () => {
  let touches = 0;
  const opaque = hostileProxy((): never => { touches++; throw Error('UNEXPECTED_ACTIVITY'); });
  for (let index = 0; index < 8; index++) await rejectAdapter([opaque, opaque], opaque);
  await Promise.all(Array.from({ length: 16 }, () => rejectAdapter([opaque, opaque, opaque], opaque)));
  assert.equal(touches, 0);
});

test('GC-READINESS-02: removed CLI dispatch rejects before adapters getters, callbacks or proxy traps', async () => {
  let reads = 0, callbacks = 0;
  const getter = () => { reads++; throw Error('UNEXPECTED_ADAPTER_READ'); };
  const accessors = Object.defineProperties({}, {
    enforcement: { get: getter }, expectedVariants: { get: getter }, channel: { get: getter },
    context: { get: getter }, ports: { get: getter },
  });
  const nominal = { enforcement: { capabilities: isolated(), wrapCommand: () => { callbacks++; } },
    expectedVariants: expectedVariants() };
  const opaque = hostileProxy((): never => { reads++; throw Error('UNEXPECTED_ADAPTER_TRAP'); });
  const revoked = Proxy.revocable({}, {}); revoked.revoke();
  for (const adapters of [undefined, null, nominal, accessors, opaque, revoked.proxy]) {
    for (const args of [['--run-authorized-conversion'], ['--run-authorized-conversion', '--extra'],
      [], ['--unknown']]) {
      await assert.rejects(gate.cliMain(args, adapters), assertBlocked);
    }
  }
  assert.equal(reads, 0);
  assert.equal(callbacks, 0);
});

test('GC-READINESS-02: adapter has only a constant throw and no operational or ambient syntax', () => {
  const adapter = gate.createOwnedProcessAdapter.toString();
  // Exact function shape is stronger than keyword absence: no parameters, defaults,
  // destructuring, branches, hidden dead statements or property reads are permitted.
  assert.match(adapter, /^async function createOwnedProcessAdapter\(\)\s*\{\s*throw Error\('SINK_MANIFEST_ISOLATION_UNVERIFIED'\);\s*\}$/);
  assert.doesNotMatch(adapter, /\b(?:import|require|spawn|fork|exec|kill|process|globalThis|arguments|this|eval|Function|Date|performance|setTimeout|clearTimeout|setInterval|setImmediate|mkdtemp|tmpdir|chmod|lstat|realpath|rm|recursive|context|ports)\b|SIG[A-Z]+/);
  const source = readFileSync(new URL('../qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs', import.meta.url), 'utf8');
  assert.equal((source.match(/export async function createOwnedProcessAdapter\(/g) ?? []).length, 1);
  assert.doesNotMatch(source, /fileURLToPath|node:child_process|folego-attempt5-manifest-|process\.kill|\bspawn\s*\(|\bmkdtemp\s*\(|\btmpdir\s*\(|recursive\s*:\s*true/);
  assert.doesNotMatch(gate.cliMain.toString(), /--run-authorized-conversion|createOwnedProcessAdapter|adapters\.enforcement|adapters\.expectedVariants/);
});

test('GC-READINESS-02: static manifest variants and exact report validation remain available', () => {
  const variants = expectedVariants(), report = gate.makeManifestReport(variants);
  assert.deepEqual(variants.map((row: { id: string }) => row.id), ['normal', 'rate-limited', 'storage-disabled']);
  assert.equal(gate.validateManifestReport(report, variants), true);
  assert.equal(gate.validateManifestReport({ ...report, hash: '0'.repeat(64) }, variants), false);
  assert.equal(gate.MANIFEST_CHECKS.length, 9);
});

test('GC-READINESS-02: runManifestGate still coordinates only injected synthetic child and cleanup ports', async () => {
  const variants = expectedVariants(), report = gate.makeManifestReport(variants), calls: string[] = [];
  const context = { tempRoot: ROOT, isolation: isolated(), expectedVariants: variants };
  const ports = { now: () => 0, schedule: () => 1, cancel: () => {},
    startOwnedChild: async () => { calls.push('child'); return { stdout: JSON.stringify(report),
      stderr: '', exitCode: 0, signal: null, naturalStopped: true, quiescent: true }; },
    stopOwnedChild: async () => { calls.push('stop'); return true; },
    cleanupOwned: async () => { calls.push('cleanup'); return true; } };
  await assert.rejects(gate.runManifestGate({ ...context, isolation: { ...isolated(), verified: false } }, ports), assertBlocked);
  assert.equal(calls.length, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(await gate.runManifestGate(context, ports))), report);
  assert.equal(calls.join(','), 'child,cleanup');
  calls.length = 0;
  await assert.rejects(gate.runManifestGate(context, { ...ports, startOwnedChild: async () => {
    calls.push('invalid-child'); return { stdout: '{}', stderr: '', exitCode: 1,
      signal: null, naturalStopped: false, quiescent: false };
  } }), /SINK_MANIFEST_GATE_RED/);
  assert.deepEqual(calls, ['invalid-child', 'stop', 'cleanup']);
});

test('GC-READINESS-02: synthetic handshake remains bound to root/nonce and consumed exactly once', async () => {
  const nonce = 'b'.repeat(64), capability = 'c'.repeat(64), sent: unknown[] = [];
  const proof = (phase: string) => sha256(JSON.stringify({ phase, attemptId: 'attempt-5',
    tempRoot: ROOT, nonce, capability }));
  const queue = [{ v: 5, attemptId: 'attempt-5', tempRoot: ROOT, nonce, capability },
    { v: 5, attemptId: 'attempt-5', nonce, proof: proof('CONFIRM') }];
  let closed = 0;
  const channel = { fd: 3, kind: 'PIPE', receive: async () => queue.shift(),
    send: async (value: unknown) => { sent.push(value); }, close: () => { closed++; } };
  const consume = gate.createHandshakeConsumer();
  assert.deepEqual(await consume(channel, ROOT), { tempRoot: ROOT, attemptId: 'attempt-5' });
  assert.deepEqual(sent, [{ v: 5, attemptId: 'attempt-5', nonce, proof: proof('ACK') }]);
  assert.equal(closed, 1);
  await assert.rejects(consume(channel, ROOT), /SINK_MANIFEST_HANDSHAKE_INVALID/);
  await assert.rejects(gate.createHandshakeConsumer()({ ...channel, fd: 4 }, ROOT), /SINK_MANIFEST_HANDSHAKE_INVALID/);
});

test('GC-READINESS-02: exact static preflight dispatch still returns a preparation-only blocked record', async () => {
  const result = await gate.cliMain(['--preflight-confinement'], {});
  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.recordType, 'ATTEMPT_5_CONVERTER_PREFLIGHT_STATIC_RESULT');
  assert.equal(result.code, 'PREFLIGHT_INPUT_SCHEMA_INVALID');
  assert.equal(result.status, 'PREPARATION_ONLY');
  assert.equal(result.result, 'BLOCKED');
  for (const flag of ['staticMatch', 'committedPass', 'converterImportAllowed', 'executionEligible',
    'runnable', 'verified', 'converterPreflightAuthorized', 'converterGateAuthorized', 'executionAuthorized']) {
    assert.equal(result[flag], false, flag);
  }
  assert.match(gate.cliMain.toString(), /return prepareStaticConfinementPreflight\(adapters\)/);
  assert.match(gate.cliMain.toString(), /await consumeChildHandshake\(channel, args\[1\]\)/);
  assert.match(gate.convertPreparedManifest.toString(), /import\('miniflare'\)/);
});
