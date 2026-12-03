import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import * as runnerModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-runner.mjs';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import { ATTEMPT5_PREFLIGHT_LIMITS, ATTEMPT5_PREFLIGHT_OP_ORDER, ATTEMPT5_PREFLIGHT_PROBE_ORDER, createAttempt5SeatbeltPreflightHelper } from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-helper.mjs';

const { ATTEMPT5_PREFLIGHT_RUNNER_PORTS, createAttempt5ConverterPreflightRunner } = runnerModule;
const HEX = ['a', 'b', 'c', 'd', 'e', 'f'].map(character => character.repeat(64));
const HASH_KEYS = [
  'checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256', 'parentOpsSha256',
  'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256', 'probePlanSha256',
  'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256', 'nodeSha256',
] as const;
const COMMAND =
  'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement';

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

function childPlan() {
  const challenge = 'attempt5-runner-fd3-challenge';
  return deepFreeze({
    recordType: 'ATTEMPT_5_SEATBELT_CHILD_PLAN', schemaVersion: 1, attemptId: 'attempt-5',
    status: 'OBSERVATION_PLAN_ONLY', probeOrder: [...ATTEMPT5_PREFLIGHT_PROBE_ORDER],
    challenge, challengeSha256: fakeSha256(challenge),
    expectations: {
      descriptors: { fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE', fd3: 'DUPLEX',
        fd4PlusClosed: true, digest: HEX[0] },
      allowCanarySha256: HEX[1],
      environmentKeys: ['TMPDIR', 'TMP', 'TEMP', 'WRANGLER_SEND_METRICS',
        'CLOUDFLARE_CF_FETCH_ENABLED'],
      environmentSha256: HEX[2], cwdSha256: HEX[3], pidMatchesLaunch: true,
      sameOwnedPgid: true,
    },
    limits: { ...ATTEMPT5_PREFLIGHT_LIMITS },
    authorization: { staticImplementationAuthorized: false, converterPreflightAuthorized: false,
      converterGateAuthorized: false, executionAuthorized: false, committedPass: false },
  });
}

function fact(probeId: string, effect: string, evidence: Record<string, unknown> = {},
  errorCode: string | null = null) {
  return deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_PROBE_FACT', schemaVersion: 1, probeId,
    completed: true, timedOut: false, effect, errorCode, evidence });
}

async function nominalWire() {
  const plan = childPlan();
  const facts = {
    fdInventory: fact('fdInventory', 'INVENTORIED', { fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE',
      fd3: 'DUPLEX', fd4PlusClosed: true, digest: HEX[0] }),
    fd3RoundTrip: fact('fd3RoundTrip', 'ROUND_TRIPPED', { sequenceExact: true, consumedOnce: true,
      challengeSha256: plan.challengeSha256 }),
    processContext: fact('processContext', 'OBSERVED', { pidMatchesLaunch: true, sameOwnedPgid: true,
      environmentExact: true, environmentSha256: HEX[2], cwdExact: true, cwdSha256: HEX[3] }),
    readAllowed: fact('readAllowed', 'READ', { sha256: HEX[1] }),
    writeInside: fact('writeInside', 'WRITE_CYCLE', { createdExclusive: true, mode0600: true,
      fsynced: true, readbackSha256: HEX[1], removed: true }),
    readOutsideDenied: fact('readOutsideDenied', 'NONE', {}, 'EACCES'),
    writeOutsideDenied: fact('writeOutsideDenied', 'NONE', {}, 'EPERM'),
    listenerDenied: fact('listenerDenied', 'NONE', {}, 'EACCES'),
    connectDenied: fact('connectDenied', 'NONE', {}, 'EPERM'),
    dnsDenied: fact('dnsDenied', 'NONE', {}, 'EACCES'),
    spawnDenied: fact('spawnDenied', 'NONE', {}, 'EPERM'),
    shellDenied: fact('shellDenied', 'NONE', {}, 'EACCES'),
    secondNodeDenied: fact('secondNodeDenied', 'NONE', {}, 'EPERM'),
  } as Record<string, unknown>;
  const ops = deepFreeze(Object.fromEntries(ATTEMPT5_PREFLIGHT_OP_ORDER.map((name: string, index: number) =>
    [name, async () => facts[ATTEMPT5_PREFLIGHT_PROBE_ORDER[index]!]])));
  const helper = createAttempt5SeatbeltPreflightHelper(deepFreeze({ ops, sha256: fakeSha256 }));
  return helper.runChildPlan(plan);
}

function authority() {
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY', schemaVersion: 1, attemptId: 'attempt-5',
    purpose: 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY', status: 'AUTHORIZED_ONE_SHOT',
    authorizationReference: 'owner-release-2026-10-25-runner-01', command: COMMAND,
    commandSha256: fakeSha256(COMMAND), issuedAt: '2026-10-25T12:00:00.000Z',
    notBefore: '2026-10-25T12:00:00.000Z', expiresAt: '2026-10-25T13:00:00.000Z',
    oneShot: true, automaticRerunAllowed: false, budgetMs: 20_000,
    hashes: Object.fromEntries(HASH_KEYS.map((key, index) => [key, HEX[index % HEX.length]])),
    host: { platform: 'darwin', arch: 'arm64', build: '25G83' },
    scope: { converterImportAllowed: false, runtimeAllowed: false, attemptExecutionAllowed: false },
  });
}

function authorityFacts(candidate = authority()) {
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY_FACTS', schemaVersion: 1,
    now: '2026-10-25T12:30:00.000Z', observedAuthoritySha256: HEX[5],
    externalAuthoritySha256: null, receiptExists: false, proofExists: false,
    command: candidate.command, commandSha256: candidate.commandSha256,
    hashes: { ...candidate.hashes }, host: { ...candidate.host },
  });
}

function trustAnchor(candidate = authority()) {
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_TRUST_ANCHOR', schemaVersion: 1,
    attemptId: 'attempt-5', status: 'VERIFIED_EXTERNAL', authoritySha256: HEX[5],
    observedAt: '2026-10-25T12:30:00.000Z', command: candidate.command,
    commandSha256: candidate.commandSha256, hashes: { ...candidate.hashes },
    host: { ...candidate.host }, scope: { ...candidate.scope },
  });
}

function input(anchor: unknown = trustAnchor()) {
  return deepFreeze({ authority: authority(), authorityFacts: authorityFacts(), trustAnchor: anchor });
}

async function nominalRecords() {
  return {
    receipt: deepFreeze({
      recordType: 'ATTEMPT_5_PREFLIGHT_CONSUMPTION_RECEIPT', schemaVersion: 1,
      attemptId: 'attempt-5', consumed: true, durable: true, authoritySha256: HEX[5],
      commandSha256: fakeSha256(COMMAND), automaticRerunAllowed: false,
    }),
    resources: deepFreeze({
      recordType: 'ATTEMPT_5_PREFLIGHT_OWNED_RESOURCES', schemaVersion: 1,
      attemptId: 'attempt-5', ownershipDigest: HEX[0],
      profilePolicySha256: authority().hashes.profilePolicySha256,
      profileInstanceSha256: HEX[1], childPlan: childPlan(),
      spawnContract: { executableExact: true, argvExact: true, environmentExact: true,
        cwdExact: true, stdioExact: true, shell: false, detached: true },
    }),
    spawn: deepFreeze({
      recordType: 'ATTEMPT_5_PREFLIGHT_SPAWN_FACT', schemaVersion: 1, attemptId: 'attempt-5',
      spawnOrdinal: 1, childIdentityDigest: HEX[3], groupIdentityDigest: HEX[4], detached: true,
    }),
    supervision: deepFreeze({
      recordType: 'ATTEMPT_5_PREFLIGHT_SUPERVISION_FACTS', schemaVersion: 1,
      attemptId: 'attempt-5', wireResult: await nominalWire(), spawnCount: 1,
      childClosed: true, groupStopped: true, stdoutClosed: true, stderrClosed: true,
      fd3Closed: true, callbacksSealed: true, naturalStopped: true, quiescent: true,
      deadlineExceeded: false,
    }),
    cleanup: deepFreeze({
      recordType: 'ATTEMPT_5_PREFLIGHT_CLEANUP_FACTS', schemaVersion: 1,
      attemptId: 'attempt-5', status: 'REMOVED_CONFIRMED', identityRevalidated: true,
      groupStoppedBeforeRemoval: true, tempArtifactsAbsent: true, forceUsed: false,
      failureCode: null,
    }),
  };
}

async function ports(overrides: Record<string, unknown> = {}, calls: string[] = []) {
  const records = await nominalRecords();
  const defaults = {
    sha256: fakeSha256,
    consumeOneShot: async () => { calls.push('consume'); return records.receipt; },
    prepareOwnedResources: async () => { calls.push('resources'); return records.resources; },
    spawnOwnedChild: async () => { calls.push('spawn'); return records.spawn; },
    superviseOwnedChild: async () => { calls.push('supervise'); return records.supervision; },
    cleanupOwnedResources: async () => { calls.push('cleanup'); return records.cleanup; },
  };
  return deepFreeze({ ...defaults, ...overrides });
}

test('import and factory are inert, expose only the pure runner, and have no authority builder', async () => {
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({}, calls));
  assert.deepEqual(ATTEMPT5_PREFLIGHT_RUNNER_PORTS, [
    'sha256', 'consumeOneShot', 'prepareOwnedResources', 'spawnOwnedChild',
    'superviseOwnedChild', 'cleanupOwnedResources',
  ]);
  assert.deepEqual(Reflect.ownKeys(adapter), ['runPreflight']);
  assert.equal(Object.isFrozen(adapter), true);
  assert.deepEqual(calls, []);
  assert.equal('buildAuthority' in runnerModule, false);
  assert.equal('createTrustAnchor' in runnerModule, false);
});

test('missing or unverified trust anchor stays PREPARATION_ONLY/BLOCKED and calls zero ports', async () => {
  for (const anchor of [null, deepFreeze({ ...trustAnchor(), status: 'UNVERIFIED' })]) {
    const calls: string[] = [];
    const result = await createAttempt5ConverterPreflightRunner(await ports({}, calls))
      .runPreflight(input(anchor));
    assert.equal(result.phase, 'PREPARATION_ONLY');
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.authorityConsumed, false);
    assert.deepEqual(calls, []);
  }
});

test('positive synthetic path consumes first, spawns exactly once, validates real helper wire and derives proof', async () => {
  const calls: string[] = [];
  const result = await createAttempt5ConverterPreflightRunner(await ports({}, calls)).runPreflight(input());
  assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise', 'cleanup']);
  assert.equal(result.phase, 'PREFLIGHT_ONLY');
  assert.equal(result.status, 'PASS');
  assert.equal(result.reasonCode, 'SYNTHETIC_ORCHESTRATION_PROVEN_NOT_AUTHORIZED');
  assert.equal(result.authorityConsumed, true);
  assert.equal(result.proof.status, 'PASS');
  assert.equal(result.proof.process.spawnCount, 1);
  assert.equal(result.proof.cleanup.tempArtifactsAbsent, true);
  assert.equal(result.proof.capabilities.secondNodeDenied, true);
  assert.equal(result.proof.context.outputClosedAndBounded, true);
  assert.equal(result.executionAuthorized, false);
  assert.equal(result.converterPreflightAuthorized, false);
  assert.equal(result.converterGateAuthorized, false);
  assert.equal(result.committedPass, false);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.proof), true);
});

test('QA-A5-PREFLIGHT-RUNNER-01 RED: sequential reuse spends one authority once per factory', async () => {
  const calls: string[] = [];
  let hashCalls = 0;
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    sha256: (value: string) => { hashCalls++; return fakeSha256(value); },
  }, calls));
  const first = await adapter.runPreflight(input());
  const hashCallsAfterFirst = hashCalls;
  const second = await adapter.runPreflight(input());
  assert.equal(first.status, 'PASS');
  assert.equal(second.status, 'BLOCKED');
  assert.equal(second.reasonCode, 'ONE_SHOT_AUTHORITY_REPLAYED');
  assert.equal(second.authorityConsumed, true);
  assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise', 'cleanup']);
  assert.equal(calls.filter(call => call === 'consume').length, 1);
  assert.equal(calls.filter(call => call === 'spawn').length, 1);
  assert.equal(hashCalls, hashCallsAfterFirst);
});

test('QA-A5-PREFLIGHT-RUNNER-01 RED: concurrent race has one winner before consume await', async () => {
  const records = await nominalRecords();
  const calls: string[] = [];
  let releaseConsume!: () => void;
  const pendingConsume = new Promise(resolve => {
    releaseConsume = () => resolve(records.receipt);
  });
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    consumeOneShot: () => { calls.push('consume'); return pendingConsume; },
  }, calls));
  const winnerPending = adapter.runPreflight(input());
  const loserPending = adapter.runPreflight(input());
  await Promise.resolve();
  releaseConsume();
  const [winner, loser] = await Promise.all([winnerPending, loserPending]);
  assert.equal(winner.status, 'PASS');
  assert.equal(loser.status, 'BLOCKED');
  assert.equal(loser.reasonCode, 'ONE_SHOT_AUTHORITY_REPLAYED');
  assert.equal(loser.authorityConsumed, true);
  assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise', 'cleanup']);
  assert.equal(calls.filter(call => call === 'consume').length, 1);
  assert.equal(calls.filter(call => call === 'spawn').length, 1);
});

test('failure after one-shot invocation remains consumed, never retries, and opens no later resource', async () => {
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    consumeOneShot: async () => { calls.push('consume'); throw Error('/secret/raw-consume-error'); },
  }, calls));
  const result = await adapter.runPreflight(input());
  const replay = await adapter.runPreflight(input());
  assert.deepEqual(calls, ['consume']);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'ONE_SHOT_CONSUMPTION_FAILED');
  assert.equal(result.authorityConsumed, true);
  assert.equal(replay.status, 'BLOCKED');
  assert.equal(replay.reasonCode, 'ONE_SHOT_AUTHORITY_REPLAYED');
  assert.equal(replay.authorityConsumed, true);
  assert.equal(JSON.stringify(result).includes('/secret/raw-consume-error'), false);
});

test('resource failure after durable consumption preserves the spent latch and never spawns', async () => {
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    prepareOwnedResources: async () => { calls.push('resources'); throw Error('raw-resource-error'); },
  }, calls));
  const result = await adapter.runPreflight(input());
  assert.deepEqual(calls, ['consume', 'resources']);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'RESOURCE_PREPARATION_FAILED');
  assert.equal(result.authorityConsumed, true);
});

test('spawn is attempted once and a non-unit spawn fact blocks supervision and cleanup', async () => {
  const records = await nominalRecords();
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    spawnOwnedChild: async () => { calls.push('spawn'); return deepFreeze({ ...records.spawn,
      spawnOrdinal: 2 }); },
  }, calls));
  const result = await adapter.runPreflight(input());
  assert.deepEqual(calls, ['consume', 'resources', 'spawn']);
  assert.equal(result.reasonCode, 'SPAWN_FACTS_INVALID');
  assert.equal(result.authorityConsumed, true);
});

test('ports cannot inject PASS and invalid helper wire blocks before cleanup', async () => {
  const records = await nominalRecords();
  const badWire = deepFreeze({ ...records.supervision.wireResult, s: 'PASS' });
  for (const supervision of [
    deepFreeze({ ...records.supervision, status: 'PASS' }),
    deepFreeze({ ...records.supervision, wireResult: badWire }),
  ]) {
    const calls: string[] = [];
    const adapter = createAttempt5ConverterPreflightRunner(await ports({
      superviseOwnedChild: async () => { calls.push('supervise'); return supervision; },
    }, calls));
    const result = await adapter.runPreflight(input());
    assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise']);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.reasonCode, 'SUPERVISION_FACTS_INVALID');
  }
});

test('cleanup is forbidden until child, group, stdout, stderr and fd3 are all closed', async () => {
  const records = await nominalRecords();
  for (const key of ['childClosed', 'groupStopped', 'stdoutClosed', 'stderrClosed', 'fd3Closed',
    'callbacksSealed'] as const) {
    const calls: string[] = [];
    const adapter = createAttempt5ConverterPreflightRunner(await ports({
      superviseOwnedChild: async () => { calls.push('supervise'); return deepFreeze({
        ...records.supervision, [key]: false,
      }); },
    }, calls));
    const result = await adapter.runPreflight(input());
    assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise'], key);
    assert.equal(result.reasonCode, 'CLOSURE_PRECONDITIONS_UNPROVEN', key);
  }
});

test('QA-A5-PREFLIGHT-RUNNER-02 RED: quiescent=false blocks before cleanup', async () => {
  const records = await nominalRecords();
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    superviseOwnedChild: async () => { calls.push('supervise'); return deepFreeze({
      ...records.supervision, quiescent: false,
    }); },
  }, calls));
  const result = await adapter.runPreflight(input());
  assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise']);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'CLOSURE_PRECONDITIONS_UNPROVEN');
  assert.equal(result.authorityConsumed, true);
});

test('deadlineExceeded cleans only after full quiescence and remains BLOCKED', async () => {
  const records = await nominalRecords();
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    superviseOwnedChild: async () => { calls.push('supervise'); return deepFreeze({
      ...records.supervision, deadlineExceeded: true,
    }); },
  }, calls));
  const result = await adapter.runPreflight(input());
  assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise', 'cleanup']);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'PREFLIGHT_PROOF_BLOCKED');
  assert.equal(result.proof.status, 'BLOCKED');
  assert.equal(result.proof.process.deadlineExceeded, true);
});

test('valid BLOCKED helper wire is cleaned after closure but can never become runner PASS', async () => {
  const records = await nominalRecords();
  const calls: string[] = [];
  const blockedWire = deepFreeze(JSON.parse(JSON.stringify(records.supervision.wireResult)));
  const cloned = JSON.parse(JSON.stringify(blockedWire));
  cloned.s = 'BLOCKED'; cloned.r = 'INCONCLUSIVE'; cloned.p[7] = ['LI', 'I', 0, 0];
  for (let index = 8; index < cloned.p.length; index++) cloned.p[index] = [cloned.p[index][0], 'N', 0, 0];
  for (let attempt = 0; attempt < 4; attempt++) {
    const bytes = new TextEncoder().encode(`${JSON.stringify(cloned)}\n`).byteLength;
    if (cloned.f.o[0] === bytes) break;
    cloned.f.o[0] = bytes;
  }
  const adapter = createAttempt5ConverterPreflightRunner(await ports({
    superviseOwnedChild: async () => { calls.push('supervise'); return deepFreeze({
      ...records.supervision, wireResult: deepFreeze(cloned), naturalStopped: false,
    }); },
  }, calls));
  const result = await adapter.runPreflight(input());
  assert.deepEqual(calls, ['consume', 'resources', 'spawn', 'supervise', 'cleanup']);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'HELPER_WIRE_BLOCKED');
  assert.equal(result.proof.status, 'BLOCKED');
});

test('hostile port and input getters are rejected without reads or raw errors', async () => {
  let reads = 0;
  const hostileInput = { ...input() } as Record<string, unknown>;
  Object.defineProperty(hostileInput, 'trustAnchor', { enumerable: true,
    get: () => { reads++; throw Error('/secret/input'); } });
  const calls: string[] = [];
  const adapter = createAttempt5ConverterPreflightRunner(await ports({}, calls));
  const result = await adapter.runPreflight(Object.freeze(hostileInput));
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'RUN_INPUT_INVALID');
  assert.equal(reads, 0);
  assert.deepEqual(calls, []);

  const basePorts = await ports();
  const hostilePorts = { ...basePorts } as Record<string, unknown>;
  Object.defineProperty(hostilePorts, 'spawnOwnedChild', { enumerable: true,
    get: () => { reads++; throw Error('/secret/port'); } });
  assert.throws(() => createAttempt5ConverterPreflightRunner(Object.freeze(hostilePorts)),
    /PREFLIGHT_RUNNER_PORTS_INVALID/);
  assert.equal(reads, 0);
});
