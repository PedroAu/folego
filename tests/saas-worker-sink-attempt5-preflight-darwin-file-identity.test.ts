import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Disconnected ESM has no declaration artifact.
import * as mod from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-file-identity.mjs';

function frozen<T>(v: T): T { return Object.freeze(v); }
const identity = (extra = {}) => frozen({ dev: '18446744073709551614', ino: '18446744073709551615',
  type: 'REGULAR', uid: 0, gid: 80, mode: 0o444, nlink: 1, size: '3', mtimeNs: '10', ctimeNs: '11', atimeNs: '12', ...extra });
const handle = () => frozen(Object.create(null));
function harness(overrides = {}) {
  const calls: string[] = []; const parent = handle(); const leaf = handle();
  const closedHandles: object[] = [];
  const syscalls = frozen({
    openAncestry: () => { calls.push('ancestry'); return frozen({ handle: parent, rootOwned: true, noWritableAcl: true, mountStable: true, descriptorRelative: true }); },
    openLeafAt: () => { calls.push('open'); return frozen({ handle: leaf }); },
    fstatIdentity: () => identity(), fstatatIdentityNoFollow: () => identity(),
    readBounded: () => { calls.push('read'); return frozen({ bytes: Buffer.from('abc'), complete: true }); },
    revalidateAncestry: () => frozen({ stable: true }),
    closeObserved: ({ handle: observed }: { handle: object }) => { calls.push('close'); closedHandles.push(observed); return frozen({ closed: true }); }, ...overrides,
  });
  return { calls, closedHandles, parent, leaf,
    core: mod.createAttempt5DarwinFileIdentityCore(frozen({ syscalls, administrativeGid: 80 })) };
}

test('result facts cannot override runInput or any authorization denial and retain legitimate facts', () => {
  const flags = ['staticImplementationAuthorized', 'gateBRealAuthorized', 'gateCWiringAuthorized',
    'keyGenerationAuthorized', 'trustRootInstallationAuthorized', 'nativeCompileAuthorized',
    'nativeExecutionAuthorized', 'smokeAuthorized', 'converterPreflightAuthorized',
    'converterGateAuthorized', 'executionAuthorized', 'automaticRerunAllowed', 'committedPass'];
  const retained = frozen({ observed: true });
  for (const runInput of [frozen({ slot: 'TRUST_ROOT' }), 'injected', true, undefined, null]) {
    const facts = frozen({ ...Object.fromEntries(flags.map(flag => [flag, true])),
      runInput, byteLength: 3, retainedAlways: true, atomicCompareDelete: false, retained });
    const result = mod.attempt5Result('BLOCKED_NOT_AUTHORIZED', 'IDENTITY_UNAVAILABLE', facts);
    assert.equal(result.runInput, null);
    for (const flag of flags) assert.equal(result[flag], false, flag);
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED');
    assert.equal(result.reasonCode, 'IDENTITY_UNAVAILABLE');
    assert.equal(result.byteLength, 3); assert.equal(result.retainedAlways, true);
    assert.equal(result.atomicCompareDelete, false); assert.equal(result.retained, retained);
    assert.equal(Object.getPrototypeOf(result), null); assert.equal(Object.isFrozen(result), true);
  }
});

test('RED-IDENTITY: descriptor-relative model preserves uint64 identity and ignores atime only', async () => {
  const h = harness(); assert.deepEqual(h.calls, []);
  const result = await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }));
  assert.equal(result.outcome, 'IDENTITY_REVALIDATED_NOT_AUTHORIZED');
  assert.equal(result.runInput, null); assert.equal(result.executionAuthorized, false);
  assert.equal(JSON.stringify(result).includes('18446744073709551615'), false);
  assert.deepEqual(h.calls, ['ancestry', 'open', 'read', 'close', 'close']);
  assert.equal(result.byteLength, 3);
  assert.equal(h.closedHandles.length, 2);
  assert.equal(h.closedHandles[0], h.leaf); assert.equal(h.closedHandles[1], h.parent);
  assert.equal((await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }))).reasonCode, 'ALREADY_ATTEMPTED');
  assert.deepEqual(h.calls, ['ancestry', 'open', 'read', 'close', 'close']);
  assert.equal(h.closedHandles.length, 2);
  assert.equal(mod.sameAttempt5Identity(identity(), identity({ atimeNs: '999' })), true);
});

test('read completion requires literal true and rejected values consume the latch and close each handle once', async () => {
  const cases: [string, unknown][] = [
    ['string true', 'true'], ['string false', 'false'], ['number one', 1], ['negative number', -1],
    ['infinity', Infinity], ['NaN', NaN], ['object', frozen({})], ['array', frozen([])],
    ['function', () => true], ['symbol', Symbol('complete')], ['boxed true', Object(true)],
    ['boxed false', Object(false)], ['boxed string', Object('true')], ['boxed number', Object(1)],
    ['bigint one', 1n], ['false', false], ['null', null], ['undefined', undefined],
    ['zero', 0], ['empty string', ''],
  ];
  for (const [label, complete] of cases) {
    let reads = 0;
    const h = harness({ readBounded: () => { reads++; return frozen({ bytes: Buffer.from('abc'), complete }); } });
    const result = await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }));
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED', label);
    assert.equal(result.reasonCode, 'IDENTITY_UNAVAILABLE', label);
    assert.equal(result.runInput, null, label); assert.equal(result.executionAuthorized, false, label);
    assert.deepEqual(h.calls, ['ancestry', 'open', 'close', 'close'], label);
    assert.equal(h.closedHandles.length, 2, label);
    assert.equal(h.closedHandles[0], h.leaf, label); assert.equal(h.closedHandles[1], h.parent, label);
    assert.equal((await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }))).reasonCode, 'ALREADY_ATTEMPTED', label);
    assert.equal(reads, 1, label);
    assert.deepEqual(h.calls, ['ancestry', 'open', 'close', 'close'], label);
    assert.equal(h.closedHandles.length, 2, label);
  }
});

test('identity fails closed for ancestor drift, leaf swap, hardlink, symlink and short read', async () => {
  for (const overrides of [
    { revalidateAncestry: () => frozen({ stable: false }) },
    { fstatatIdentityNoFollow: () => identity({ ino: '1' }) },
    { fstatIdentity: () => identity({ nlink: 2 }) },
    { fstatIdentity: () => identity({ type: 'SYMLINK' }) },
    { fstatIdentity: () => identity({ ino: Number('9007199254740993') }) },
    { readBounded: () => frozen({ bytes: Buffer.from('ab'), complete: true }) },
    { readBounded: () => frozen({ bytes: Buffer.from('abc'), complete: false }) },
    { closeObserved: () => frozen({ closed: false }) },
  ]) {
    const h = harness(overrides); const result = await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }));
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(result.runInput, null);
  }
});

test('closed boundaries reject hostile config, requests, bytes and thenables without traps', async () => {
  let traps = 0;
  const getter = frozen(Object.defineProperty({}, 'slot', { enumerable: true, get() { traps++; throw Error('/raw/get'); } }));
  const proxy = new Proxy({}, { get() { traps++; throw Error('/raw/proxy'); }, ownKeys() { traps++; return []; } });
  const cycle: Record<string, unknown> = {}; cycle.self = cycle; frozen(cycle);
  for (const input of [getter, proxy, cycle, frozen({ slot: 'TRUST_ROOT', [Symbol()]: 1 }),
    frozen({ slot: 'TRUST_ROOT', toJSON() { traps++; } }), frozen({ slot: 'TRUST_ROOT', then() { traps++; } })]) {
    const h = harness(); assert.equal((await h.core.readInstallationFile(input)).outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(h.calls.length, 0);
    assert.equal((await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }))).reasonCode, 'ALREADY_ATTEMPTED');
    assert.equal(h.calls.length, 0); assert.equal(h.closedHandles.length, 0);
    assert.throws(() => mod.createAttempt5DarwinFileIdentityCore(input), /CONFIG_INVALID/);
  }
  const thenable = frozen(Object.defineProperty({}, 'then', { get() { traps++; throw Error('/raw/then'); } }));
  const h = harness({ openAncestry: () => thenable });
  assert.equal((await h.core.readInstallationFile(frozen({ slot: 'TRUST_ROOT' }))).outcome, 'BLOCKED_NOT_AUTHORIZED');
  const b = Buffer.from('abc'); Object.defineProperty(b, 'toJSON', { get() { traps++; throw Error('/raw/bytes'); } });
  assert.equal(mod.copyAttempt5Bytes(b, 10), null); assert.equal(traps, 0);
});

test('identity wrapper rejects every present argument and remains unavailable', () => {
  for (const args of [[undefined], [{}], [1, 2]]) assert.throws(() => mod.createAttempt5DarwinFileIdentityWrapper(...args), /CONFIGURATION_FORBIDDEN/);
  assert.equal(mod.createAttempt5DarwinFileIdentityWrapper().readInstallationFile().reasonCode, 'CAPABILITY_UNAVAILABLE');
});
