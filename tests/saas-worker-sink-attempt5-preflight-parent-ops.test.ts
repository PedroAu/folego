import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import * as parentModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-parent-ops.mjs';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import { ATTEMPT5_PREFLIGHT_LIMITS, ATTEMPT5_PREFLIGHT_OP_ORDER, ATTEMPT5_PREFLIGHT_PROBE_ORDER, createAttempt5SeatbeltPreflightHelper } from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-helper.mjs';

const { ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES, ATTEMPT5_PREFLIGHT_PARENT_PORTS,
  ATTEMPT5_PREFLIGHT_LITERAL_SPAWN_MODEL, createAttempt5ConverterPreflightParentOps } = parentModule;
const HEX = ['a', 'b', 'c', 'd', 'e', 'f'].map(value => value.repeat(64));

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
  const challenge = 'host-ops-child-challenge';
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

async function records() {
  const plan = childPlan();
  const resources = deepFreeze({
    recordType: 'ATTEMPT_5_PREFLIGHT_OWNED_RESOURCES', schemaVersion: 1, attemptId: 'attempt-5',
    ownershipDigest: HEX[0], profilePolicySha256: HEX[1], profileInstanceSha256: HEX[2],
    childPlan: plan, spawnContract: { executableExact: true, argvExact: true,
      environmentExact: true, cwdExact: true, stdioExact: true, shell: false, detached: true },
  });
  const spawn = deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_SPAWN_FACT', schemaVersion: 1,
    attemptId: 'attempt-5', spawnOrdinal: 1, childIdentityDigest: HEX[3],
    groupIdentityDigest: HEX[4], detached: true });
  const supervision = deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_SUPERVISION_FACTS',
    schemaVersion: 1, attemptId: 'attempt-5', wireResult: await nominalWire(), spawnCount: 1,
    childClosed: true, groupStopped: true, stdoutClosed: true, stderrClosed: true, fd3Closed: true,
    callbacksSealed: true, naturalStopped: true, quiescent: true, deadlineExceeded: false });
  const transport = deepFreeze({ stdoutBytes: supervision.wireResult.f.o[0], stdoutChunks: 1,
    stdoutUtf8: true, singleJsonLine: true, duplicateKeys: false, bytesAfterNewline: false,
    stderrBytes: 0, fd3Bounded: true, drainedAfterOverflow: true, lateBytes: false,
    stdoutEnd: true, stdoutClose: true, stderrEnd: true, stderrClose: true, fd3Close: true });
  const lifecycle = deepFreeze({ totalMs: 20_000, childMs: 17_000, finalizationMs: 3_000,
    handshakeMs: 5_000, termGraceMs: 500, absoluteCutoffs: true, deadlineRenewed: false,
    termRequested: false, termSent: false, killRequested: false, killSent: false,
    childClosed: true, groupStoppedObserved: true, stableAbsenceObserved: true,
    callbacksSealed: true, lateCallbackRejected: true, quiescent: true });
  const cleanup = deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_CLEANUP_FACTS', schemaVersion: 1,
    attemptId: 'attempt-5', status: 'REMOVED_CONFIRMED', identityRevalidated: true,
    groupStoppedBeforeRemoval: true, tempArtifactsAbsent: true, forceUsed: false,
    failureCode: null });
  const revalidation = deepFreeze({ ancestryStable: true, realpathStable: true, ownerStable: true,
    modeStable: true, devInoStable: true, typeStable: true, symlinkAbsent: true,
    hardlinkAbsent: true, descendantsExact: true, canariesExact: true, insideWriteAbsent: true,
    groupStopped: true, removed: true, forceUsed: false });
  return { resources, spawn, supervision, transport, lifecycle, cleanup, revalidation };
}

async function harness(overrides: Record<string, unknown> = {}, calls: unknown[] = []) {
  const data = await records();
  const capabilities = deepFreeze({
    hashAuthorizedString: (value: string) => { calls.push('hash'); return fakeSha256(value); },
    persistExclusiveReceipt: async (value: Record<string, unknown>) => { calls.push('consume'); return deepFreeze({
      status: 'DURABLE', openedExclusive: true, written: true, fsyncedFile: true, closed: true,
      fsyncedDirectory: true, receiptPreexisted: false, durabilityAmbiguous: false,
      authoritySha256: value.authoritySha256, commandSha256: value.commandSha256,
    }); },
    materializeOwnedResources: async () => { calls.push('resources'); return data.resources; },
    spawnLiteralChild: async (value: unknown) => { calls.push('spawn'); calls.push(value);
      return data.spawn; },
    superviseOwnedChild: async () => { calls.push('supervise'); return deepFreeze({
      supervision: data.supervision, transport: data.transport, lifecycle: data.lifecycle,
    }); },
    revalidateAndCleanupOwnedResources: async () => { calls.push('cleanup'); return deepFreeze({
      cleanup: data.cleanup, revalidation: data.revalidation,
    }); },
    ...overrides,
  });
  return { data, adapter: createAttempt5ConverterPreflightParentOps(deepFreeze({ capabilities })) };
}

const consumeRequest = () => deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_CONSUMPTION_REQUEST',
  schemaVersion: 1, attemptId: 'attempt-5', authoritySha256: HEX[5], commandSha256: HEX[0],
  observedAt: '2026-10-25T12:30:00.000Z', retainAlways: true, automaticRerunAllowed: false });
const resourceRequest = () => deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_RESOURCE_REQUEST',
  schemaVersion: 1, attemptId: 'attempt-5', authoritySha256: HEX[5], profilePolicySha256: HEX[1] });
type Records = Awaited<ReturnType<typeof records>>;

const spawnRequest = (data: Records) => deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_SPAWN_REQUEST',
  schemaVersion: 1, attemptId: 'attempt-5', ownershipDigest: data.resources.ownershipDigest,
  profileInstanceSha256: data.resources.profileInstanceSha256, childPlan: data.resources.childPlan,
  spawnContract: data.resources.spawnContract });
const supervisionRequest = (data: Records) => deepFreeze({
  recordType: 'ATTEMPT_5_PREFLIGHT_SUPERVISION_REQUEST', schemaVersion: 1, attemptId: 'attempt-5',
  ownershipDigest: data.resources.ownershipDigest, childIdentityDigest: data.spawn.childIdentityDigest,
  groupIdentityDigest: data.spawn.groupIdentityDigest, spawnOrdinal: 1 });
const cleanupRequest = (data: Records) => deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_CLEANUP_REQUEST',
  schemaVersion: 1, attemptId: 'attempt-5', ownershipDigest: data.resources.ownershipDigest,
  groupStopped: true, childClosed: true, stdoutClosed: true, stderrClosed: true,
  fd3Closed: true, callbacksSealed: true });

async function reachSpawn(adapter: ReturnType<typeof createAttempt5ConverterPreflightParentOps>, data: Records) {
  await adapter.consumeOneShot(consumeRequest());
  await adapter.prepareOwnedResources(resourceRequest());
  return adapter.spawnOwnedChild(spawnRequest(data));
}

test('factory is inert and returns exactly six runner ports with no operational default', async () => {
  const calls: string[] = [];
  const { adapter } = await harness({}, calls);
  assert.deepEqual(ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES, [
    'hashAuthorizedString', 'persistExclusiveReceipt', 'materializeOwnedResources',
    'spawnLiteralChild', 'superviseOwnedChild', 'revalidateAndCleanupOwnedResources',
  ]);
  assert.deepEqual(ATTEMPT5_PREFLIGHT_PARENT_PORTS, Reflect.ownKeys(adapter));
  assert.deepEqual(calls, []);
  assert.equal('default' in parentModule, false);
});

test('receipt is O_EXCL/fsync modeled, atomic in races and never retries after durability ambiguity', async () => {
  const calls: string[] = [];
  let release!: () => void;
  const pending = new Promise(resolve => { release = () => resolve(deepFreeze({
    status: 'DURABLE', openedExclusive: true, written: true, fsyncedFile: true, closed: true,
    fsyncedDirectory: true, receiptPreexisted: false, durabilityAmbiguous: false,
    authoritySha256: HEX[5], commandSha256: HEX[0],
  })); });
  const { adapter } = await harness({
    persistExclusiveReceipt: (value: Record<string, unknown>) => { calls.push('consume');
      assert.equal(value.flags, 'O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW'); return pending; },
  }, calls);
  const winnerPending = adapter.consumeOneShot(consumeRequest());
  await assert.rejects(adapter.consumeOneShot(consumeRequest()), /ONE_SHOT_REPLAYED/);
  release();
  const receipt = await winnerPending;
  assert.equal(receipt.durable, true);
  assert.equal(calls.filter(call => call === 'consume').length, 1);

  const ambiguousCalls: string[] = [];
  const ambiguous = await harness({ persistExclusiveReceipt: async () => {
    ambiguousCalls.push('consume'); return deepFreeze({ status: 'BLOCKED', openedExclusive: true,
      written: true, fsyncedFile: false, closed: false, fsyncedDirectory: false,
      receiptPreexisted: false, durabilityAmbiguous: true, authoritySha256: HEX[5],
      commandSha256: HEX[0] });
  } }, ambiguousCalls);
  await assert.rejects(ambiguous.adapter.consumeOneShot(consumeRequest()), /DURABILITY_UNKNOWN/);
  await assert.rejects(ambiguous.adapter.consumeOneShot(consumeRequest()), /ONE_SHOT_REPLAYED/);
  assert.equal(ambiguousCalls.filter(call => call === 'consume').length, 1);
});

test('resources require durable receipt and spawn uses only the frozen literal model once', async () => {
  const calls: unknown[] = [];
  const { adapter, data } = await harness({}, calls);
  await assert.rejects(adapter.prepareOwnedResources(resourceRequest()), /RESOURCE_REQUEST_INVALID/);
  await reachSpawn(adapter, data);
  const literal = calls.find(value => value && typeof value === 'object'
    && (value as Record<string, unknown>).recordType === 'ATTEMPT_5_PREFLIGHT_LITERAL_SPAWN_REQUEST');
  assert.ok(literal && typeof literal === 'object');
  const spawnModel = (literal as Record<string, unknown>).spawnModel as Record<string, unknown>;
  assert.deepEqual(spawnModel, ATTEMPT5_PREFLIGHT_LITERAL_SPAWN_MODEL);
  assert.equal(spawnModel.executable, '/usr/bin/sandbox-exec');
  assert.equal(spawnModel.shell, false);
  assert.equal(spawnModel.detached, true);
  assert.deepEqual(spawnModel.stdio, ['ignore', 'pipe', 'pipe', 'duplex']);
  await assert.rejects(adapter.spawnOwnedChild(spawnRequest(data)), /SPAWN_REQUEST_INVALID/);
  assert.equal(calls.filter(call => call === 'spawn').length, 1);
});

test('failed or forged spawn consumes the spawn transition and cannot retry or inject PASS', async () => {
  const calls: string[] = [];
  const base = await records();
  const { adapter, data } = await harness({ spawnLiteralChild: async () => {
    calls.push('spawn'); return deepFreeze({ ...base.spawn, status: 'PASS' });
  } }, calls);
  await adapter.consumeOneShot(consumeRequest());
  await adapter.prepareOwnedResources(resourceRequest());
  await assert.rejects(adapter.spawnOwnedChild(spawnRequest(data)), /SPAWN_FAILED/);
  await assert.rejects(adapter.spawnOwnedChild(spawnRequest(data)), /SPAWN_REQUEST_INVALID/);
  assert.equal(calls.filter(call => call === 'spawn').length, 1);
});

test('nonUTF8, duplicate JSON, caps, late bytes and open channels block supervision', async () => {
  const mutations: Array<[string, (value: Record<string, unknown>) => Record<string, unknown>]> = [
    ['nonUTF8', value => ({ ...value, stdoutUtf8: false })],
    ['duplicate', value => ({ ...value, duplicateKeys: true })],
    ['overflow', value => ({ ...value, stdoutBytes: 1025 })],
    ['chunks', value => ({ ...value, stdoutChunks: 9 })],
    ['late', value => ({ ...value, lateBytes: true })],
    ['stdout-open', value => ({ ...value, stdoutClose: false })],
    ['stderr', value => ({ ...value, stderrBytes: 1 })],
    ['fd3-open', value => ({ ...value, fd3Close: false })],
  ];
  for (const [name, mutate] of mutations) {
    const base = await records();
    const { adapter, data } = await harness({ superviseOwnedChild: async () => deepFreeze({
      supervision: base.supervision, transport: deepFreeze(mutate(base.transport)),
      lifecycle: base.lifecycle,
    }) });
    await reachSpawn(adapter, data);
    await assert.rejects(adapter.superviseOwnedChild(supervisionRequest(data)),
      /SUPERVISION_FACTS_INVALID/, name);
  }
});

test('PGID uncertainty, late callback and non-quiescence prevent cleanup from the private ledger', async () => {
  for (const mutation of [
    { groupStoppedObserved: false, stableAbsenceObserved: false },
    { lateCallbackRejected: false },
  ]) {
    const base = await records();
    const lifecycle = deepFreeze({ ...base.lifecycle, ...mutation });
    const { adapter, data } = await harness({ superviseOwnedChild: async () => deepFreeze({
      supervision: base.supervision, transport: base.transport, lifecycle,
    }) });
    await reachSpawn(adapter, data);
    await assert.rejects(adapter.superviseOwnedChild(supervisionRequest(data)),
      /SUPERVISION_FACTS_INVALID/);
  }

  const base = await records();
  const supervision = deepFreeze({ ...base.supervision, quiescent: false });
  const lifecycle = deepFreeze({ ...base.lifecycle, quiescent: false });
  const { adapter, data } = await harness({ superviseOwnedChild: async () => deepFreeze({
    supervision, transport: base.transport, lifecycle,
  }) });
  await reachSpawn(adapter, data);
  await adapter.superviseOwnedChild(supervisionRequest(data));
  await assert.rejects(adapter.cleanupOwnedResources(cleanupRequest(data)), /CLEANUP_NOT_ELIGIBLE/);
});

test('cleanup is owned, explicit, force-free and identity drift returns UNKNOWN without PASS', async () => {
  const base = await records();
  const cleanupInputs: Array<Record<string, unknown>> = [];
  const drifted = deepFreeze({ ...base.revalidation, devInoStable: false, removed: false });
  const { adapter, data } = await harness({ revalidateAndCleanupOwnedResources: async (
    value: Record<string, unknown>,
  ) => {
    cleanupInputs.push(value); return deepFreeze({ cleanup: base.cleanup, revalidation: drifted });
  } });
  await reachSpawn(adapter, data);
  await adapter.superviseOwnedChild(supervisionRequest(data));
  const result = await adapter.cleanupOwnedResources(cleanupRequest(data));
  const cleanupInput = cleanupInputs[0]!;
  assert.equal(cleanupInput.force, false);
  assert.equal(cleanupInput.receiptIsTarget, false);
  assert.equal(cleanupInput.proofIsTarget, false);
  assert.equal(result.status, 'UNKNOWN_OR_FAILED');
  assert.equal(result.forceUsed, false);
  assert.equal('pass' in result, false);
  assert.equal('proof' in result, false);
});

test('hostile capability shapes and fake thenables fail closed without raw errors', async () => {
  let reads = 0;
  const base = (await harness()).adapter;
  assert.equal(Object.isFrozen(base), true);
  const capabilities: Record<string, unknown> = {};
  for (const key of ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES) capabilities[key] = () => null;
  Object.defineProperty(capabilities, 'spawnLiteralChild', { enumerable: true,
    get: () => { reads++; throw Error('/secret/getter'); } });
  assert.throws(() => createAttempt5ConverterPreflightParentOps(deepFreeze({
    capabilities: Object.freeze(capabilities),
  })), /CAPABILITIES_INVALID/);
  assert.equal(reads, 0);

  const fakeThenable = Object.freeze({ then: () => { reads++; return null; } });
  const calls: string[] = [];
  const { adapter } = await harness({ persistExclusiveReceipt: () => {
    calls.push('consume'); return fakeThenable;
  } }, calls);
  await assert.rejects(adapter.consumeOneShot(consumeRequest()), /DURABILITY_UNKNOWN/);
  assert.equal(reads, 0);
  assert.equal(calls.length, 1);
});
