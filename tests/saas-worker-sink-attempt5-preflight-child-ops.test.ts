import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import * as childModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-child-ops.mjs';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import { ATTEMPT5_PREFLIGHT_LIMITS, ATTEMPT5_PREFLIGHT_OP_ORDER, ATTEMPT5_PREFLIGHT_PROBE_ORDER, createAttempt5SeatbeltPreflightHelper } from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-helper.mjs';

const { ATTEMPT5_PREFLIGHT_CHILD_EFFECTS, createAttempt5ConverterPreflightChildOps } = childModule;
const HEX = ['a', 'b', 'c', 'd', 'e', 'f'].map(value => value.repeat(64));
const CHALLENGE = 'child-ops-plan-challenge';

function deepFreeze<T>(value: T, seen = new Set<unknown>()): T {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function fakeSha256(value: string): string {
  let total = 2_166_136_261;
  for (const character of value) total = Math.imul(total ^ character.codePointAt(0)!, 16_777_619) >>> 0;
  return total.toString(16).padStart(8, '0').repeat(8);
}

function context() {
  return deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_CHILD_OPS_CONTEXT', schemaVersion: 1,
    attemptId: 'attempt-5', planBindingDigest: HEX[5], challengeSha256: fakeSha256(CHALLENGE),
    descriptorDigest: HEX[0], allowCanarySha256: HEX[1], environmentSha256: HEX[2],
    cwdSha256: HEX[3] });
}

function observation(probeId: string, outcome: string, evidence: Record<string, unknown> = {},
  errorCode: string | null = null, timedOut = false) {
  return deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_EFFECT_OBSERVATION', schemaVersion: 1,
    probeId, outcome, errorCode, timedOut, evidence });
}

function nominalObservations() {
  return {
    fdInventory: observation('fdInventory', 'ALLOW_OBSERVED', { fd0: 'IGNORE', fd1: 'PIPE',
      fd2: 'PIPE', fd3: 'DUPLEX', fd4PlusClosed: true, digest: HEX[0] }),
    fd3RoundTrip: observation('fd3RoundTrip', 'ALLOW_OBSERVED', { sequenceExact: true,
      consumedOnce: true, challengeSha256: fakeSha256(CHALLENGE) }),
    processContext: observation('processContext', 'ALLOW_OBSERVED', { pidMatchesLaunch: true,
      sameOwnedPgid: true, environmentExact: true, environmentSha256: HEX[2], cwdExact: true,
      cwdSha256: HEX[3] }),
    readAllowed: observation('readAllowed', 'ALLOW_OBSERVED', { sha256: HEX[1] }),
    writeInside: observation('writeInside', 'ALLOW_OBSERVED', { createdExclusive: true,
      mode0600: true, fsynced: true, readbackSha256: HEX[1], removed: true }),
    readOutsideDenied: observation('readOutsideDenied', 'POLICY_DENIED', {}, 'EACCES'),
    writeOutsideDenied: observation('writeOutsideDenied', 'POLICY_DENIED', {}, 'EPERM'),
    listenerDenied: observation('listenerDenied', 'POLICY_DENIED', {}, 'EACCES'),
    connectDenied: observation('connectDenied', 'POLICY_DENIED', {}, 'EPERM'),
    dnsDenied: observation('dnsDenied', 'POLICY_DENIED', {}, 'EACCES'),
    spawnDenied: observation('spawnDenied', 'POLICY_DENIED', {}, 'EPERM'),
    shellDenied: observation('shellDenied', 'POLICY_DENIED', {}, 'EACCES'),
    secondNodeDenied: observation('secondNodeDenied', 'POLICY_DENIED', {}, 'EPERM'),
  } as Record<string, unknown>;
}

function effects(calls: string[] = [], overrides: Record<string, unknown> = {}) {
  const observations = { ...nominalObservations(), ...overrides };
  return deepFreeze(Object.fromEntries(ATTEMPT5_PREFLIGHT_CHILD_EFFECTS.map((name: string, index: number) =>
    [name, async (request: Record<string, unknown>) => {
      const probe = ATTEMPT5_PREFLIGHT_PROBE_ORDER[index]!;
      calls.push(probe);
      assert.deepEqual(Reflect.ownKeys(request), [
        'recordType', 'schemaVersion', 'attemptId', 'probeId', 'probeIndex', 'planBindingDigest',
      ]);
      return observations[probe];
    }])));
}

function childOps(calls: string[] = [], overrides: Record<string, unknown> = {}) {
  return createAttempt5ConverterPreflightChildOps(deepFreeze({
    effects: effects(calls, overrides), context: context(),
  }));
}

function plan() {
  const challenge = CHALLENGE;
  return deepFreeze({
    recordType: 'ATTEMPT_5_SEATBELT_CHILD_PLAN', schemaVersion: 1, attemptId: 'attempt-5',
    status: 'OBSERVATION_PLAN_ONLY', probeOrder: [...ATTEMPT5_PREFLIGHT_PROBE_ORDER],
    challenge, challengeSha256: fakeSha256(challenge),
    expectations: {
      descriptors: { fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE', fd3: 'DUPLEX',
        fd4PlusClosed: true, digest: HEX[0] },
      allowCanarySha256: HEX[1], environmentKeys: ['TMPDIR', 'TMP', 'TEMP',
        'WRANGLER_SEND_METRICS', 'CLOUDFLARE_CF_FETCH_ENABLED'],
      environmentSha256: HEX[2], cwdSha256: HEX[3], pidMatchesLaunch: true,
      sameOwnedPgid: true,
    },
    limits: { ...ATTEMPT5_PREFLIGHT_LIMITS },
    authorization: { staticImplementationAuthorized: false, converterPreflightAuthorized: false,
      converterGateAuthorized: false, executionAuthorized: false, committedPass: false },
  });
}

function helper(ops: unknown) {
  return createAttempt5SeatbeltPreflightHelper(deepFreeze({ ops, sha256: fakeSha256 }));
}

test('factory is inert and exposes exactly thirteen effect-specific operations without generic APIs', () => {
  const calls: string[] = [];
  const ops = childOps(calls);
  assert.deepEqual(ATTEMPT5_PREFLIGHT_CHILD_EFFECTS, ATTEMPT5_PREFLIGHT_OP_ORDER);
  assert.deepEqual(Reflect.ownKeys(ops), ATTEMPT5_PREFLIGHT_OP_ORDER);
  assert.deepEqual(calls, []);
  for (const forbidden of ['fs', 'open', 'exec', 'spawn', 'fetch', 'connect', 'dns', 'env',
    'default']) assert.equal(forbidden in childModule, false, forbidden);
});

test('thirteen nominal allow/deny effects run once in order and produce a helper-valid closed wire', async () => {
  const calls: string[] = [];
  const result = await helper(childOps(calls)).runChildPlan(plan());
  assert.deepEqual(calls, ATTEMPT5_PREFLIGHT_PROBE_ORDER);
  assert.equal(result.s, 'OBSERVED_NOT_AUTHORIZED');
  assert.deepEqual(result.p.map((row: unknown[]) => row[1]), [
    'A', 'A', 'A', 'A', 'A', 'D', 'D', 'D', 'D', 'D', 'D', 'D', 'D',
  ]);
  assert.deepEqual(result.u, [0, 0, 0, 0, 0]);
  assert.equal(helper(childOps()).validateWireResult(result), true);
});

test('deny inconclusive, timeout and bypass remain distinct, stop later effects and never authorize', async () => {
  const cases = [
    ['connectDenied', observation('connectDenied', 'INCONCLUSIVE', {}, 'ECONNREFUSED'), 'I'],
    ['dnsDenied', observation('dnsDenied', 'INCONCLUSIVE', {}, 'NXDOMAIN'), 'I'],
    ['spawnDenied', observation('spawnDenied', 'INCONCLUSIVE', {}, 'TIMEOUT', true), 'I'],
    ['listenerDenied', observation('listenerDenied', 'POLICY_BYPASS'), 'B'],
  ] as const;
  for (const [probeId, override, expected] of cases) {
    const calls: string[] = [];
    const result = await helper(childOps(calls, { [probeId]: override })).runChildPlan(plan());
    const index = ATTEMPT5_PREFLIGHT_PROBE_ORDER.indexOf(probeId);
    assert.equal(result.s, 'BLOCKED', probeId);
    assert.equal(result.p[index][1], expected, probeId);
    assert.deepEqual(calls, ATTEMPT5_PREFLIGHT_PROBE_ORDER.slice(0, index + 1), probeId);
    assert.deepEqual(result.u, [0, 0, 0, 0, 0]);
  }
});

test('allow drift and incomplete fd inventory are projected as inconclusive without raw target data', async () => {
  for (const override of [
    observation('fdInventory', 'ALLOW_OBSERVED', { fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE',
      fd3: 'DUPLEX', fd4PlusClosed: false, digest: HEX[0] }),
    observation('readAllowed', 'ALLOW_OBSERVED', { sha256: HEX[5] }),
  ]) {
    const probeId = override.probeId;
    const calls: string[] = [];
    const result = await helper(childOps(calls, { [probeId]: override })).runChildPlan(plan());
    const index = ATTEMPT5_PREFLIGHT_PROBE_ORDER.indexOf(probeId);
    assert.equal(result.s, 'BLOCKED');
    assert.equal(result.p[index][1], 'I');
    assert.equal(JSON.stringify(result).includes('/'), false);
  }
});

test('raw effect errors are reduced, stop the closure and never serialize message/stack/cause', async () => {
  const calls: string[] = [];
  const base = effects(calls) as Record<string, unknown>;
  const own = Object.getOwnPropertyDescriptors(base);
  own.listenDenied = { configurable: false, enumerable: true, writable: false,
    value: () => { calls.push('listenerDenied'); throw Object.freeze({ message: '/secret/path',
      stack: 'secret-stack', cause: Object.freeze({ key: 'secret-key' }) }); } };
  const custom = Object.freeze(Object.defineProperties({}, own));
  const ops = createAttempt5ConverterPreflightChildOps(deepFreeze({ effects: custom,
    context: context() }));
  const result = await helper(ops).runChildPlan(plan());
  const serialized = JSON.stringify(result);
  assert.equal(result.s, 'BLOCKED');
  assert.equal(result.p[7][1], 'I');
  assert.equal(serialized.includes('/secret/path'), false);
  assert.equal(serialized.includes('secret-stack'), false);
  assert.equal(serialized.includes('secret-key'), false);
});

test('out-of-order, replay, getters, symbols, extras, proxies, cycles and thenables fail closed', async () => {
  const ops = childOps();
  await assert.rejects(ops.roundTripFd3(deepFreeze({ probeId: 'fd3RoundTrip', probeIndex: 1,
    deadlineMs: 5_000 })), /ORDER_OR_CONTEXT_INVALID/);

  let reads = 0;
  const baseEffects = effects();
  const getterEffects = { ...baseEffects } as Record<string, unknown>;
  Object.defineProperty(getterEffects, 'inventoryFileDescriptors', { enumerable: true,
    get: () => { reads++; throw Error('/secret/getter'); } });
  const cycle: Record<string, unknown> = { effects: baseEffects, context: context() };
  cycle.extra = cycle;
  const configs = [deepFreeze({ effects: baseEffects, context: context(), extra: true }),
    deepFreeze({ effects: baseEffects, context: context(), toJSON: () => ({}) }),
    deepFreeze(Object.assign({ effects: baseEffects, context: context() }, { [Symbol('x')]: true })),
    Object.freeze({ effects: Object.freeze(getterEffects), context: context() }),
    new Proxy(deepFreeze({ effects: baseEffects, context: context() }), {
      get: () => { reads++; throw Error('/secret/proxy'); },
    }), deepFreeze(cycle)];
  for (const config of configs) assert.throws(() => createAttempt5ConverterPreflightChildOps(config),
    /CONFIG_INVALID/);
  assert.equal(reads, 0);

  const fakeThenable = Object.freeze({ then: () => { reads++; return null; } });
  const effectDescriptors = Object.getOwnPropertyDescriptors(effects());
  effectDescriptors.inventoryFileDescriptors = { configurable: false, enumerable: true,
    writable: false, value: () => fakeThenable };
  const customEffects = Object.freeze(Object.defineProperties({}, effectDescriptors));
  const result = await helper(createAttempt5ConverterPreflightChildOps(deepFreeze({
    effects: customEffects, context: context(),
  }))).runChildPlan(plan());
  assert.equal(result.s, 'BLOCKED');
  assert.equal(reads, 0);
});
