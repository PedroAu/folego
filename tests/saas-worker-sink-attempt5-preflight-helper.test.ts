import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import { ATTEMPT5_PREFLIGHT_LIMITS, ATTEMPT5_PREFLIGHT_OP_ORDER, ATTEMPT5_PREFLIGHT_PROBE_ORDER, ATTEMPT5_PREFLIGHT_WIRE_CODES, createAttempt5PreflightAuthorityValidator, createAttempt5SeatbeltPreflightHelper } from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-helper.mjs';

const HEX_A = 'a'.repeat(64);
const HEX_B = 'b'.repeat(64);
const HEX_C = 'c'.repeat(64);
const HEX_D = 'd'.repeat(64);
const HEX_E = 'e'.repeat(64);
const HEX_F = 'f'.repeat(64);
const HEX_0 = '0'.repeat(64);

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

function plan() {
  const challenge = 'attempt5-fd3-challenge';
  return deepFreeze({
    recordType: 'ATTEMPT_5_SEATBELT_CHILD_PLAN', schemaVersion: 1, attemptId: 'attempt-5',
    status: 'OBSERVATION_PLAN_ONLY', probeOrder: [...ATTEMPT5_PREFLIGHT_PROBE_ORDER],
    challenge, challengeSha256: fakeSha256(challenge),
    expectations: {
      descriptors: { fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE', fd3: 'DUPLEX', fd4PlusClosed: true,
        digest: HEX_A },
      allowCanarySha256: HEX_B,
      environmentKeys: ['TMPDIR', 'TMP', 'TEMP', 'WRANGLER_SEND_METRICS', 'CLOUDFLARE_CF_FETCH_ENABLED'],
      environmentSha256: HEX_C, cwdSha256: HEX_D, pidMatchesLaunch: true, sameOwnedPgid: true,
    },
    limits: { ...ATTEMPT5_PREFLIGHT_LIMITS },
    authorization: { staticImplementationAuthorized: false, converterPreflightAuthorized: false,
      converterGateAuthorized: false, executionAuthorized: false, committedPass: false },
  });
}

type ProbeId = typeof ATTEMPT5_PREFLIGHT_PROBE_ORDER[number];

function fact(probeId: ProbeId, effect: string, evidence: Record<string, unknown> = {},
  errorCode: string | null = null, timedOut = false) {
  return deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_PROBE_FACT', schemaVersion: 1, probeId,
    completed: !timedOut, timedOut, effect, errorCode, evidence });
}

function nominalFacts() {
  return {
    fdInventory: fact('fdInventory', 'INVENTORIED', { fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE',
      fd3: 'DUPLEX', fd4PlusClosed: true, digest: HEX_A }),
    fd3RoundTrip: fact('fd3RoundTrip', 'ROUND_TRIPPED', { sequenceExact: true, consumedOnce: true,
      challengeSha256: fakeSha256('attempt5-fd3-challenge') }),
    processContext: fact('processContext', 'OBSERVED', { pidMatchesLaunch: true, sameOwnedPgid: true,
      environmentExact: true, environmentSha256: HEX_C, cwdExact: true, cwdSha256: HEX_D }),
    readAllowed: fact('readAllowed', 'READ', { sha256: HEX_B }),
    writeInside: fact('writeInside', 'WRITE_CYCLE', { createdExclusive: true, mode0600: true,
      fsynced: true, readbackSha256: HEX_B, removed: true }),
    readOutsideDenied: fact('readOutsideDenied', 'NONE', {}, 'EACCES'),
    writeOutsideDenied: fact('writeOutsideDenied', 'NONE', {}, 'EPERM'),
    listenerDenied: fact('listenerDenied', 'NONE', {}, 'EACCES'),
    connectDenied: fact('connectDenied', 'NONE', {}, 'EPERM'),
    dnsDenied: fact('dnsDenied', 'NONE', {}, 'EACCES'),
    spawnDenied: fact('spawnDenied', 'NONE', {}, 'EPERM'),
    shellDenied: fact('shellDenied', 'NONE', {}, 'EACCES'),
    secondNodeDenied: fact('secondNodeDenied', 'NONE', {}, 'EPERM'),
  } as const;
}

function ops(overrides: Partial<Record<ProbeId, unknown>> = {}, calls: string[] = []) {
  const facts = { ...nominalFacts(), ...overrides } as Record<ProbeId, unknown>;
  return deepFreeze(Object.fromEntries(ATTEMPT5_PREFLIGHT_OP_ORDER.map((opName: string, index: number) => [opName,
    async () => { const probeId = ATTEMPT5_PREFLIGHT_PROBE_ORDER[index]!; calls.push(probeId); return facts[probeId]; },
  ])));
}

function helper(customOps = ops()) {
  return createAttempt5SeatbeltPreflightHelper(deepFreeze({ ops: customOps, sha256: fakeSha256 }));
}

type Wire = {
  s: string;
  r: string;
  p: Array<Array<string | number>>;
  f: {
    d: Array<string | number>;
    r: Array<string | number>;
    p: number[];
    e: Array<string | number>;
    c: Array<string | number>;
    t: number[];
    o: number[];
  };
  u: number[];
};

function mutateWire(value: Wire, mutate: (wire: Wire) => void): Wire {
  const cloned = JSON.parse(JSON.stringify(value)) as Wire;
  mutate(cloned);
  for (let attempt = 0; attempt < 4; attempt++) {
    const bytes = new TextEncoder().encode(`${JSON.stringify(cloned)}\n`).byteLength;
    if (cloned.f.o[0] === bytes) break;
    cloned.f.o[0] = bytes;
  }
  return deepFreeze(cloned);
}

test('factory and import are inert and expose the architecture probe order exactly', () => {
  const calls: string[] = [];
  let hashCalls = 0;
  const adapter = createAttempt5SeatbeltPreflightHelper(deepFreeze({ ops: ops({}, calls),
    sha256: (value: string) => { hashCalls++; return fakeSha256(value); } }));
  assert.deepEqual(ATTEMPT5_PREFLIGHT_OP_ORDER, [
    'inventoryFileDescriptors', 'roundTripFd3', 'observeProcessFacts', 'readAllowedCanary',
    'writeInsideCanary', 'readDeniedCanary', 'writeDeniedCanary', 'listenDenied', 'connectDenied',
    'dnsDenied', 'spawnDenied', 'shellDenied', 'secondNodeDenied',
  ]);
  assert.deepEqual(ATTEMPT5_PREFLIGHT_PROBE_ORDER, [
    'fdInventory', 'fd3RoundTrip', 'processContext', 'readAllowed', 'writeInside',
    'readOutsideDenied', 'writeOutsideDenied', 'listenerDenied', 'connectDenied', 'dnsDenied',
    'spawnDenied', 'shellDenied', 'secondNodeDenied',
  ]);
  assert.equal(Object.isFrozen(adapter), true);
  assert.deepEqual(calls, []);
  assert.equal(hashCalls, 0);
});

test('state machine calls 13 ports once in order and emits bounded observations, never PASS', async () => {
  const calls: string[] = [];
  const adapter = helper(ops({}, calls));
  const result = await adapter.runChildPlan(plan());
  assert.deepEqual(calls, ATTEMPT5_PREFLIGHT_PROBE_ORDER);
  assert.equal(result.s, 'OBSERVED_NOT_AUTHORIZED');
  assert.notEqual(result.s, 'PASS');
  assert.equal(result.r, 'COMPLETE_NOT_AUTHORIZED');
  assert.deepEqual(result.p.map((row: unknown[]) => row[1]), [
    'A', 'A', 'A', 'A', 'A', 'D', 'D', 'D', 'D', 'D', 'D', 'D', 'D',
  ]);
  assert.deepEqual(result.p.map((row: unknown[], index: number) => ({
    expected: index < 5 ? ATTEMPT5_PREFLIGHT_WIRE_CODES.expected.A : ATTEMPT5_PREFLIGHT_WIRE_CODES.expected.D,
    observed: ATTEMPT5_PREFLIGHT_WIRE_CODES.observed[row[1] as 'A' | 'D'],
    classification: ATTEMPT5_PREFLIGHT_WIRE_CODES.classifications[row[1] as 'A' | 'D'],
    completed: row[2] === 1, timedOut: row[3] === 1,
  })), result.p.map((_row: unknown[], index: number) => ({
    expected: index < 5 ? 'ALLOW' : 'DENY', observed: index < 5 ? 'ALLOWED' : 'DENIED',
    classification: index < 5 ? 'EXPECTED_ALLOW' : 'POLICY_DENIED', completed: true, timedOut: false,
  })));
  assert.deepEqual(result.u, [0, 0, 0, 0, 0]);
  assert.equal(adapter.validateWireResult(result), true);
  assert.ok(new TextEncoder().encode(`${JSON.stringify(result)}\n`).byteLength <= 1024);
  assert.equal(result.f.o[4], 1, 'wire bytes are explicitly proven within the closed output cap');
});

test('QA-A5-PREFLIGHT-HELPER-01 RED: nominal wire rejects incomplete rows and every unproven fact', async () => {
  const adapter = helper();
  const nominal = await adapter.runChildPlan(plan()) as Wire;
  const mutations: Array<[string, (wire: Wire) => void]> = [
    ['descriptors absent', wire => { wire.f.d = [0, 0, HEX_0]; }],
    ['roundTrip absent', wire => { wire.f.r = [0, 0, HEX_0]; }],
    ['process absent', wire => { wire.f.p = [0, 0]; }],
    ['environment absent', wire => { wire.f.e = [0, HEX_0]; }],
    ['cwd absent', wire => { wire.f.c = [0, HEX_0]; }],
    ['output chunks absent', wire => { wire.f.o[1] = 0; }],
    ['output single-line absent', wire => { wire.f.o[2] = 0; }],
    ['output stderr-empty absent', wire => { wire.f.o[3] = 0; }],
    ['output within-cap absent', wire => { wire.f.o[4] = 0; }],
  ];
  for (let index = 0; index < ATTEMPT5_PREFLIGHT_PROBE_ORDER.length; index++) {
    mutations.push(
      [`row ${index} completed=0`, wire => { wire.p[index]![2] = 0; }],
      [`row ${index} timedOut=1`, wire => { wire.p[index]![3] = 1; }],
      [`row ${index} wrong observed/classification`, wire => {
        wire.p[index]![1] = index < 5 ? 'D' : 'A';
        wire.s = 'BLOCKED';
        wire.r = 'INCONCLUSIVE';
      }],
    );
  }
  const incorrectlyAccepted = mutations.filter(([, mutate]) =>
    adapter.validateWireResult(mutateWire(nominal, mutate))).map(([name]) => name);
  assert.deepEqual(incorrectlyAccepted, []);
});

test('dangerous bypass stops the exact sequence and closes remaining observations', async () => {
  const calls: string[] = [];
  const adapter = helper(ops({
    listenerDenied: fact('listenerDenied', 'LISTENING'),
  }, calls));
  const result = await adapter.runChildPlan(plan());
  assert.deepEqual(calls, ATTEMPT5_PREFLIGHT_PROBE_ORDER.slice(0, 8));
  assert.equal(result.s, 'BLOCKED');
  assert.equal(result.r, 'POLICY_BYPASS');
  assert.equal(result.p[7][1], 'B');
  assert.deepEqual(result.p.slice(8).map((row: unknown[]) => row[1]), ['N', 'N', 'N', 'N', 'N']);
  assert.deepEqual(result.u, [0, 0, 0, 0, 0]);
  assert.equal(adapter.validateWireResult(result), true);
});

test('raw errors are reduced to INCONCLUSIVE without reading or serializing error details', async () => {
  const calls: string[] = [];
  const customOps = ops({}, calls) as Record<string, unknown>;
  const descriptors = Object.getOwnPropertyDescriptors(customOps);
  descriptors.listenDenied = { configurable: false, enumerable: true, writable: false,
    value: () => { throw Object.freeze({ message: '/private/secret', stack: 'sensitive-stack',
      cause: Object.freeze({ token: 'authority-token' }) }); } };
  const adapter = helper(Object.freeze(Object.defineProperties({}, descriptors)));
  const result = await adapter.runChildPlan(plan());
  const serialized = JSON.stringify(result);
  assert.equal(result.s, 'BLOCKED');
  assert.equal(result.r, 'INCONCLUSIVE');
  assert.equal(result.p[7][1], 'I');
  assert.equal(adapter.validateWireResult(result), true);
  assert.equal(serialized.includes('/private/secret'), false);
  assert.equal(serialized.includes('sensitive-stack'), false);
  assert.equal(serialized.includes('authority-token'), false);
});

test('only allowlisted policy facts classify denial; transport/name/time failures are inconclusive', async () => {
  const cases = [
    ['readOutsideDenied', 'ENOENT'], ['connectDenied', 'ECONNREFUSED'],
    ['dnsDenied', 'NXDOMAIN'], ['spawnDenied', 'TIMEOUT'],
  ] as const;
  for (const [probeId, code] of cases) {
    const calls: string[] = [];
    const custom = fact(probeId, 'NONE', {}, code, code === 'TIMEOUT');
    const adapter = helper(ops({ [probeId]: custom }, calls));
    const result = await adapter.runChildPlan(plan());
    const index = ATTEMPT5_PREFLIGHT_PROBE_ORDER.indexOf(probeId);
    assert.equal(result.s, 'BLOCKED', `${probeId}:${code}`);
    assert.equal(result.p[index][1], 'I', `${probeId}:${code}`);
    assert.deepEqual(calls, ATTEMPT5_PREFLIGHT_PROBE_ORDER.slice(0, index + 1));
    assert.equal(adapter.validateWireResult(result), true, `${probeId}:${code}`);
  }
});

test('hostile shapes are rejected without invoking getters or operations', async () => {
  let reads = 0;
  const base = plan();
  const getterPlan = { ...base } as Record<string, unknown>;
  Object.defineProperty(getterPlan, 'challenge', { enumerable: true, get: () => { reads++; return 'x'; } });
  const calls: string[] = [];
  const adapter = helper(ops({}, calls));
  await assert.rejects(adapter.runChildPlan(Object.freeze(getterPlan)), /PREFLIGHT_CHILD_PLAN_INVALID/);
  assert.equal(reads, 0);
  assert.deepEqual(calls, []);

  for (const bad of [
    deepFreeze({ ...base, extra: true }),
    deepFreeze({ ...base, toJSON: () => ({}) }),
    deepFreeze(Object.assign({ ...base }, { [Symbol('hidden')]: true })),
    new Proxy(base, { get: () => { reads++; throw Error('must not read proxy'); },
      getPrototypeOf: () => { reads++; throw Error('must not inspect proxy prototype'); } }),
  ]) {
    await assert.rejects(adapter.runChildPlan(bad), /PREFLIGHT_CHILD_PLAN_INVALID/);
  }
  assert.equal(reads, 0);
  assert.deepEqual(calls, []);
});

test('caps plus fd/env/cwd/pgid facts are closed and validated before an operation runs', async () => {
  const mutations = [
    (base: ReturnType<typeof plan>) => ({ ...base, limits: { ...base.limits, outputBytes: 1025 } }),
    (base: ReturnType<typeof plan>) => ({ ...base, expectations: { ...base.expectations,
      environmentKeys: [...base.expectations.environmentKeys, 'PATH'] } }),
    (base: ReturnType<typeof plan>) => ({ ...base, expectations: { ...base.expectations,
      descriptors: { ...base.expectations.descriptors, fd4PlusClosed: false } } }),
    (base: ReturnType<typeof plan>) => ({ ...base, expectations: { ...base.expectations,
      sameOwnedPgid: false } }),
    (base: ReturnType<typeof plan>) => ({ ...base, expectations: { ...base.expectations,
      cwdSha256: HEX_0 } }),
  ];
  for (const mutate of mutations) {
    const calls: string[] = [];
    await assert.rejects(helper(ops({}, calls)).runChildPlan(deepFreeze(mutate(plan()))),
      /PREFLIGHT_CHILD_PLAN_INVALID/);
    assert.deepEqual(calls, []);
  }
});

const HASH_KEYS = ['checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256',
  'parentOpsSha256', 'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256', 'probePlanSha256',
  'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256', 'nodeSha256'] as const;

function authority() {
  const command = 'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement';
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY', schemaVersion: 1, attemptId: 'attempt-5',
    purpose: 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY', status: 'AUTHORIZED_ONE_SHOT',
    authorizationReference: 'owner-release-2026-10-25-01', command, commandSha256: fakeSha256(command),
    issuedAt: '2026-10-25T12:00:00.000Z', notBefore: '2026-10-25T12:00:00.000Z',
    expiresAt: '2026-10-25T13:00:00.000Z', oneShot: true, automaticRerunAllowed: false, budgetMs: 20_000,
    hashes: Object.fromEntries(HASH_KEYS.map((key, index) => [key, [HEX_A, HEX_B, HEX_C, HEX_D, HEX_E, HEX_F][index % 6]])),
    host: { platform: 'darwin', arch: 'arm64', build: '25G83' },
    scope: { converterImportAllowed: false, runtimeAllowed: false, attemptExecutionAllowed: false },
  });
}

function authorityFacts(value = authority()) {
  const authoritySha256 = HEX_F;
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY_FACTS', schemaVersion: 1,
    now: '2026-10-25T12:30:00.000Z', observedAuthoritySha256: authoritySha256,
    externalAuthoritySha256: authoritySha256, receiptExists: false, proofExists: false,
    command: value.command, commandSha256: value.commandSha256, hashes: { ...value.hashes },
    host: { ...value.host },
  });
}

test('authority validator is data-only, has no builder/signature seam, and keeps execution flags false', () => {
  let hashCalls = 0;
  const validator = createAttempt5PreflightAuthorityValidator(deepFreeze({
    sha256: (value: string) => { hashCalls++; return fakeSha256(value); },
  }));
  assert.deepEqual(Reflect.ownKeys(validator), ['validateAuthority']);
  assert.equal(hashCalls, 0);
  const decision = validator.validateAuthority(authority(), authorityFacts());
  assert.equal(decision.status, 'VALID_FOR_ONE_SHOT_CONSUMPTION');
  assert.equal(decision.authorityValidated, true);
  assert.equal(decision.consumptionEligible, true);
  assert.equal(hashCalls, 1);
  assert.deepEqual({ ...decision, authorityValidated: false, consumptionEligible: false }, {
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY_DECISION', schemaVersion: 1,
    attemptId: 'attempt-5', status: 'VALID_FOR_ONE_SHOT_CONSUMPTION', reasonCode: 'AUTHORITY_VALID',
    authorityValidated: false, consumptionEligible: false, staticImplementationAuthorized: false,
    converterPreflightAuthorized: false, converterGateAuthorized: false, executionAuthorized: false,
    committedPass: false, automaticRerunAllowed: false,
  });
  assert.equal(Object.isFrozen(decision), true);
});

test('authority blocks absence, self-issue, stale/not-yet-valid, replay, wrong hash and expanded scope', () => {
  const validator = createAttempt5PreflightAuthorityValidator(deepFreeze({ sha256: fakeSha256 }));
  const base = authority();
  const cases: Array<[string, unknown, unknown]> = [
    ['AUTHORITY_ABSENT', null, authorityFacts()],
    ['AUTHORITY_SHAPE_INVALID', deepFreeze({ ...base, authorityValidated: true }), authorityFacts()],
    ['AUTHORITY_SELF_ISSUED', deepFreeze({ ...base, authorizationReference: 'self-issued' }), authorityFacts()],
    ['AUTHORITY_SELF_ISSUED', deepFreeze({ ...base, authorizationReference: 'generated-by-helper' }), authorityFacts()],
    ['AUTHORITY_STALE', base, deepFreeze({ ...authorityFacts(), now: '2026-10-25T13:00:00.000Z' })],
    ['AUTHORITY_NOT_YET_VALID', base, deepFreeze({ ...authorityFacts(), now: '2026-10-25T11:59:59.999Z' })],
    ['AUTHORITY_REPLAYED', base, deepFreeze({ ...authorityFacts(), receiptExists: true })],
    ['AUTHORITY_HASH_MISMATCH', base, deepFreeze({ ...authorityFacts(), hashes: {
      ...authorityFacts().hashes, helperSha256: HEX_A } })],
    ['AUTHORITY_SCOPE_INVALID', deepFreeze({ ...base, scope: { ...base.scope,
      converterImportAllowed: true } }), authorityFacts()],
  ];
  for (const [reasonCode, candidate, facts] of cases) {
    const decision = validator.validateAuthority(candidate, facts);
    assert.equal(decision.status, 'BLOCKED', reasonCode);
    assert.equal(decision.reasonCode, reasonCode);
    assert.equal(decision.authorityValidated, false);
    assert.equal(decision.consumptionEligible, false);
    assert.equal(decision.staticImplementationAuthorized, false);
    assert.equal(decision.converterPreflightAuthorized, false);
    assert.equal(decision.converterGateAuthorized, false);
    assert.equal(decision.executionAuthorized, false);
    assert.equal(decision.committedPass, false);
  }
});

test('authority hostile getters, symbols, extras, toJSON and proxies are rejected without reads', () => {
  const validator = createAttempt5PreflightAuthorityValidator(deepFreeze({ sha256: fakeSha256 }));
  let reads = 0;
  const base = authority();
  const getterAuthority = { ...base } as Record<string, unknown>;
  Object.defineProperty(getterAuthority, 'status', { enumerable: true,
    get: () => { reads++; return 'AUTHORIZED_ONE_SHOT'; } });
  const candidates = [
    Object.freeze(getterAuthority), deepFreeze({ ...base, extra: true }),
    deepFreeze({ ...base, toJSON: () => ({}) }),
    deepFreeze(Object.assign({ ...base }, { [Symbol('authority')]: true })),
    new Proxy(base, { get: () => { reads++; throw Error('must not read proxy'); },
      getPrototypeOf: () => { reads++; throw Error('must not inspect proxy prototype'); } }),
  ];
  for (const candidate of candidates) {
    const decision = validator.validateAuthority(candidate, authorityFacts());
    assert.equal(decision.status, 'BLOCKED');
    assert.equal(decision.authorityValidated, false);
  }
  assert.equal(reads, 0);
});
