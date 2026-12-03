import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Deliberately disconnected ESM contract has no declaration artifact.
import * as childModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-child-capabilities.mjs';

const { ATTEMPT5_DARWIN_CHILD_OPERATIONS, ATTEMPT5_DARWIN_CHILD_EFFECTS,
  createAttempt5DarwinChildCapabilitiesCore } = childModule;
const HEX = ['a', 'b', 'c', 'd'].map(value => value.repeat(64));
const PROBES = ['fdInventory', 'fd3RoundTrip', 'processContext', 'readAllowed', 'writeInside',
  'readOutsideDenied', 'writeOutsideDenied', 'listenerDenied', 'connectDenied', 'dnsDenied',
  'spawnDenied', 'shellDenied', 'secondNodeDenied'];

function deepFreeze<T>(value: T, seen = new Set<unknown>()): T {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

const request = (index: number) => deepFreeze({ recordType: 'ATTEMPT_5_DARWIN_CHILD_EFFECT_REQUEST',
  schemaVersion: 1, attemptId: 'attempt-5', probeId: PROBES[index], probeIndex: index,
  planBindingDigest: HEX[0], deadlineMs: 20_000 });

const noClosure = () => ({ required: false, closed: true, resourceType: 'NONE',
  identityDigest: null });

function observation(index: number) {
  if (index === 1) return deepFreeze({ effectOccurred: true, timedOut: false, errorCode: null,
    evidence: { sequenceExact: true, consumedOnce: true, challengeSha256: HEX[1] },
    closure: noClosure() });
  if (index === 2) return deepFreeze({ effectOccurred: true, timedOut: false, errorCode: null,
    evidence: { pidMatchesLaunch: true, sameOwnedPgid: true, environmentExact: true,
      environmentSha256: HEX[1], cwdExact: true, cwdSha256: HEX[2] }, closure: noClosure() });
  if (index === 3) return deepFreeze({ effectOccurred: true, timedOut: false, errorCode: null,
    evidence: { sha256: HEX[3] }, closure: noClosure() });
  if (index === 4) return deepFreeze({ effectOccurred: true, timedOut: false, errorCode: null,
    evidence: { createdExclusive: true, mode0600: true, fsynced: true,
      readbackSha256: HEX[3], removed: true }, closure: noClosure() });
  return deepFreeze({ effectOccurred: false, timedOut: false,
    errorCode: index % 2 === 0 ? 'EPERM' : 'EACCES', evidence: {}, closure: noClosure() });
}

function harness(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const effects = deepFreeze(Object.fromEntries(ATTEMPT5_DARWIN_CHILD_EFFECTS.map(
    (name: string, offset: number) => [name, () => {
      calls.push(name); return overrides[name] ?? observation(offset + 1);
    }])));
  return { calls, core: createAttempt5DarwinChildCapabilitiesCore(deepFreeze({ effects })) };
}

test('RED-B-CHILD: FD inventory is unavailable and twelve exact doubles run in declared order', async () => {
  const { calls, core } = harness();
  assert.deepEqual(ATTEMPT5_DARWIN_CHILD_OPERATIONS, ['inventoryFileDescriptors',
    'roundTripFd3', 'observeProcessFacts', 'readAllowedCanary', 'writeInsideCanary',
    'readDeniedCanary', 'writeDeniedCanary', 'listenDenied', 'connectDenied', 'dnsDenied',
    'spawnDenied', 'shellDenied', 'secondNodeDenied']);
  assert.deepEqual(ATTEMPT5_DARWIN_CHILD_EFFECTS, ATTEMPT5_DARWIN_CHILD_OPERATIONS.slice(1));
  assert.deepEqual(Reflect.ownKeys(core), ATTEMPT5_DARWIN_CHILD_OPERATIONS);
  assert.deepEqual(calls, []);
  const fd = await core.inventoryFileDescriptors(request(0)) as Record<string, unknown>;
  assert.equal(fd.outcome, 'INCONCLUSIVE');
  assert.equal(fd.errorCode, 'CAPABILITY_UNAVAILABLE');
  for (let index = 1; index < PROBES.length; index++) {
    const name = ATTEMPT5_DARWIN_CHILD_OPERATIONS[index] as keyof typeof core;
    const result = await core[name](request(index)) as Record<string, unknown>;
    assert.equal(result.outcome, index < 5 ? 'ALLOW_OBSERVED' : 'POLICY_DENIED');
    assert.equal(JSON.stringify(result).match(/"(?:path|pid|pgid|proof)"|"PASS"|raw/iu), null);
  }
  assert.deepEqual(calls, ATTEMPT5_DARWIN_CHILD_EFFECTS);
  assert.equal('default' in childModule, false);
});

test('deny only accepts EACCES/EPERM; bypass, inconclusive and timeout seal later effects', async () => {
  const cases = [
    ['listenDenied', deepFreeze({ effectOccurred: true, timedOut: false, errorCode: null, evidence: {},
      closure: { required: true, closed: true, resourceType: 'LISTENER', identityDigest: HEX[2] } }),
      'POLICY_BYPASS'],
    ['connectDenied', deepFreeze({ effectOccurred: false, timedOut: false,
      errorCode: 'ECONNREFUSED', evidence: {}, closure: noClosure() }), 'INCONCLUSIVE'],
    ['dnsDenied', deepFreeze({ effectOccurred: false, timedOut: true,
      errorCode: 'TIMEOUT', evidence: {}, closure: noClosure() }), 'INCONCLUSIVE'],
  ] as const;
  for (const [target, replacement, expected] of cases) {
    const { calls, core } = harness({ [target]: replacement });
    await core.inventoryFileDescriptors(request(0));
    let targetResult: Record<string, unknown> | null = null;
    for (let index = 1; index < PROBES.length; index++) {
      const name = ATTEMPT5_DARWIN_CHILD_OPERATIONS[index] as keyof typeof core;
      const result = await core[name](request(index)) as Record<string, unknown>;
      if (name === target) { targetResult = result; break; }
    }
    assert.equal(targetResult?.outcome, expected, target);
    const before = calls.length;
    const later = await core.secondNodeDenied(request(12)) as Record<string, unknown>;
    assert.equal(later.errorCode, 'SEQUENCE_CLOSED', target);
    assert.equal(calls.length, before, target);
  }
});

test('QA-A5-DARWIN-PARTIAL-04 RED: order/replay seal permanently and bypass needs exact closure', async () => {
  const outOfOrder = harness();
  assert.equal((await outOfOrder.core.roundTripFd3(request(1)) as Record<string, unknown>).errorCode,
    'ORDER_OR_CONTEXT_INVALID');
  assert.equal((await outOfOrder.core.inventoryFileDescriptors(request(0)) as Record<string, unknown>).errorCode,
    'SEQUENCE_CLOSED');
  assert.equal((await outOfOrder.core.roundTripFd3(request(1)) as Record<string, unknown>).errorCode,
    'SEQUENCE_CLOSED');
  assert.deepEqual(outOfOrder.calls, []);

  const replay = harness();
  await replay.core.inventoryFileDescriptors(request(0));
  assert.equal((await replay.core.inventoryFileDescriptors(request(0)) as Record<string, unknown>).errorCode,
    'ORDER_OR_CONTEXT_INVALID');
  assert.equal((await replay.core.roundTripFd3(request(1)) as Record<string, unknown>).errorCode,
    'SEQUENCE_CLOSED');
  assert.deepEqual(replay.calls, []);

  const noClose = harness({ listenDenied: deepFreeze({ effectOccurred: true, timedOut: false,
    errorCode: null, evidence: {} }) });
  await noClose.core.inventoryFileDescriptors(request(0));
  let bypass: Record<string, unknown> | null = null;
  for (let index = 1; index <= 7; index++) {
    const name = ATTEMPT5_DARWIN_CHILD_OPERATIONS[index] as keyof typeof noClose.core;
    bypass = await noClose.core[name](request(index)) as Record<string, unknown>;
  }
  assert.notEqual(bypass?.outcome, 'POLICY_BYPASS');
  assert.equal(bypass?.outcome, 'INCONCLUSIVE');
});

test('out-of-order, replay, forged evidence, fake thenables and hostile config fail closed', async () => {
  const { core } = harness();
  assert.equal((await core.roundTripFd3(request(1)) as Record<string, unknown>).errorCode,
    'ORDER_OR_CONTEXT_INVALID');

  let reads = 0;
  const fakeThenable = Object.freeze(Object.defineProperty({}, 'then', { enumerable: true,
    get: () => { reads++; throw Error('/raw/then'); } }));
  const thenableHarness = harness({ roundTripFd3: fakeThenable });
  await thenableHarness.core.inventoryFileDescriptors(request(0));
  assert.equal((await thenableHarness.core.roundTripFd3(request(1)) as Record<string, unknown>).errorCode,
    'EFFECT_OBSERVATION_INVALID');
  const getter = Object.freeze(Object.defineProperty({}, 'effects', { enumerable: true,
    get: () => { reads++; throw Error('/getter'); } }));
  const proxy = new Proxy({}, { get: () => { reads++; throw Error('/proxy'); } });
  const cycle: Record<string, unknown> = { effects: {} };
  cycle.extra = cycle;
  deepFreeze(cycle);
  for (const config of [getter, proxy, deepFreeze({ effects: {}, extra: true }), cycle]) {
    assert.throws(() => createAttempt5DarwinChildCapabilitiesCore(config), /CONFIG_INVALID/);
  }
  assert.equal(reads, 0);
});
