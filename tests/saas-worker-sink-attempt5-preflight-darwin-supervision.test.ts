import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Deliberately disconnected ESM contract has no declaration artifact.
import * as supervisionModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-supervision.mjs';

const { ATTEMPT5_DARWIN_SUPERVISION_LIMITS, createAttempt5DarwinSupervisionCore,
  createAttempt5DarwinSupervisionWrapper } = supervisionModule;
const HEX = ['a', 'b', 'c'].map(value => value.repeat(64));

function deepFreeze<T>(value: T, seen = new Set<unknown>()): T {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

const request = () => deepFreeze({ recordType: 'ATTEMPT_5_DARWIN_SUPERVISION_REQUEST',
  schemaVersion: 1, attemptId: 'attempt-5', spawnOrdinal: 1,
  childIdentityDigest: HEX[0], groupIdentityDigest: HEX[1] });

type Mutation = { stdout?: Record<string, unknown>; stderr?: Record<string, unknown>;
  fd3?: Record<string, unknown>; lifecycle?: Record<string, unknown>; extra?: unknown };

function transcript(mutation: Mutation = {}) {
  const stdout = { bytes: 128, chunks: 1,
    encoding: { mode: 'UTF8_FATAL', valid: true },
    framing: { singleJsonLine: true, bytesAfterNewline: 0, duplicateKeys: false },
    wireValidation: { validator: 'ATTEMPT5_HELPER_WIRE_V1', validated: true, wireSha256: HEX[2] },
    endAtMs: 10_100, closeAtMs: 10_200,
    bytesAfterClose: 0, drainedToClose: true, ...mutation.stdout };
  const stderr = { bytes: 0, chunks: 0, encoding: { mode: 'UTF8_FATAL', valid: true }, empty: true,
    endAtMs: 10_150, closeAtMs: 10_250, bytesAfterClose: 0, drainedToClose: true,
    ...mutation.stderr };
  const fd3 = { bytes: 64, chunks: 1, encoding: { mode: 'UTF8_FATAL', valid: true },
    framing: { exact: true, handshakeValidated: true, transcriptSha256: HEX[1] },
    endAtMs: 10_200, closeAtMs: 10_300,
    bytesAfterClose: 0, drainedToClose: true, ...mutation.fd3 };
  const lifecycle = { generation: 1, handshakeAtMs: 1_000, childSettledAtMs: 10_000,
    termSentAtMs: null, killSentAtMs: null, childCloseAtMs: 10_400,
    groupAbsenceAtMs: 10_450, callbacksSealedAtMs: 10_475, quiescenceAtMs: 10_500,
    finalAtMs: 10_500, stableGroupAbsence: true, lateCallbacksRejected: true,
    ...mutation.lifecycle };
  return deepFreeze({ transport: { stdout, stderr, fd3 }, lifecycle,
    ...(mutation.extra === undefined ? {} : { extra: mutation.extra }) });
}

function harness(mutation: Mutation = {}, clock = [0, 10_600]) {
  const calls: unknown[] = [];
  let nowCalls = 0;
  const core = createAttempt5DarwinSupervisionCore(deepFreeze({
    monotonicNow: () => clock[Math.min(nowCalls++, clock.length - 1)],
    observeSupervision: async (plan: unknown) => { calls.push(plan); return transcript(mutation); },
  }));
  return { calls, core };
}

test('RED-B-SUPERVISION: factory is inert and derives closed transport/lifecycle facts from doubles', async () => {
  const { calls, core } = harness();
  const wrapper = createAttempt5DarwinSupervisionWrapper();
  assert.deepEqual(calls, []);
  assert.deepEqual(Reflect.ownKeys(core), ['superviseOwnedChild']);
  assert.deepEqual(Reflect.ownKeys(wrapper), ['superviseOwnedChild']);
  assert.deepEqual(ATTEMPT5_DARWIN_SUPERVISION_LIMITS, { totalMs: 20_000, childMs: 17_000,
    finalizationMs: 3_000, handshakeMs: 5_000, termGraceMs: 500,
    outputBytes: 1024, outputChunks: 8 });
  const result = await core.superviseOwnedChild(request()) as Record<string, unknown>;
  assert.equal(result.outcome, 'SUPERVISION_CLOSED_NOT_AUTHORIZED');
  assert.equal(result.groupStopped, true);
  assert.equal(result.quiescent, true);
  assert.equal(result.callbacksSealed, true);
  assert.equal(calls.length, 1);
  const plan = calls[0] as Record<string, unknown>;
  assert.deepEqual(plan.absoluteCutoffs, { handshakeMs: 5_000, childMs: 17_000,
    finalizationMs: 17_000, totalMs: 20_000 });
  assert.equal(JSON.stringify(result).match(/"(?:pid|pgid|path|proof)"|"PASS"|raw/iu), null);
  assert.equal(result.executionAuthorized, false);
  assert.equal(result.committedPass, false);
});

test('QA-A5-DARWIN-PARTIAL-02 RED: clock regression, out-of-window and causal reorder block', async () => {
  const cases: Array<[string, Mutation, number[], string]> = [
    ['clock-regression', {}, [10_000, 3], 'MONOTONIC_CLOCK_INVALID'],
    ['before-start', { lifecycle: { handshakeAtMs: 9_999 } }, [10_000, 19_000], 'TIMELINE_INVALID'],
    ['settlement-before-handshake', { lifecycle: { childSettledAtMs: 999 } }, [0, 10_600],
      'TIMELINE_INVALID'],
    ['close-before-end', { stdout: { closeAtMs: 10_099 } }, [0, 10_600], 'TIMELINE_INVALID'],
    ['channel-before-settlement', { fd3: { endAtMs: 9_999 } }, [0, 10_600], 'TIMELINE_INVALID'],
    ['kill-before-term', { lifecycle: { termSentAtMs: 10_200, killSentAtMs: 10_100 } },
      [0, 10_600], 'TIMELINE_INVALID'],
    ['signal-after-final', { lifecycle: { termSentAtMs: 10_600 } }, [0, 10_700], 'TIMELINE_INVALID'],
    ['event-after-total', { lifecycle: { finalAtMs: 20_001, quiescenceAtMs: 20_001 } },
      [0, 20_001], 'TOTAL_DEADLINE_EXCEEDED'],
  ];
  for (const [name, mutation, clock, reason] of cases) {
    const result = await harness(mutation, clock).core.superviseOwnedChild(request()) as Record<string, unknown>;
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED', name);
    assert.equal(result.reasonCode, reason, name);
  }
});

test('QA-A5-DARWIN-PARTIAL-03 RED: encoding, framing and helper wire facts are independently required', async () => {
  const cases: Array<[string, Mutation, string]> = [
    ['stdout-non-utf8', { stdout: { encoding: { mode: 'UTF8_FATAL', valid: false } } },
      'TRANSPORT_ENCODING_UNPROVEN'],
    ['stderr-non-utf8', { stderr: { encoding: { mode: 'UTF8_FATAL', valid: false } } },
      'TRANSPORT_ENCODING_UNPROVEN'],
    ['fd3-non-utf8', { fd3: { encoding: { mode: 'UTF8_FATAL', valid: false } } },
      'TRANSPORT_ENCODING_UNPROVEN'],
    ['not-single-line', { stdout: { framing: { singleJsonLine: false,
      bytesAfterNewline: 0, duplicateKeys: false } } }, 'STDOUT_FRAMING_UNPROVEN'],
    ['bytes-after-newline', { stdout: { framing: { singleJsonLine: true,
      bytesAfterNewline: 1, duplicateKeys: false } } }, 'STDOUT_FRAMING_UNPROVEN'],
    ['wire-not-validated', { stdout: { wireValidation: { validator: 'ATTEMPT5_HELPER_WIRE_V1',
      validated: false, wireSha256: HEX[2] } } }, 'HELPER_WIRE_UNPROVEN'],
    ['fd3-framing', { fd3: { framing: { exact: false, handshakeValidated: true,
      transcriptSha256: HEX[1] } } }, 'FD3_FRAMING_UNPROVEN'],
    ['fd3-handshake', { fd3: { framing: { exact: true, handshakeValidated: false,
      transcriptSha256: HEX[1] } } }, 'FD3_FRAMING_UNPROVEN'],
  ];
  for (const [name, mutation, reason] of cases) {
    const result = await harness(mutation).core.superviseOwnedChild(request()) as Record<string, unknown>;
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED', name);
    assert.equal(result.reasonCode, reason, name);
  }
});

test('caps, post-close bytes, drain, group absence, callback seal and quiescence are independent gates', async () => {
  const cases: Array<[Mutation, string]> = [
    [{ stdout: { bytes: 1_025 } }, 'OUTPUT_LIMIT_EXCEEDED'],
    [{ stderr: { chunks: 9 } }, 'OUTPUT_LIMIT_EXCEEDED'],
    [{ fd3: { bytes: 1_025 } }, 'OUTPUT_LIMIT_EXCEEDED'],
    [{ stdout: { bytesAfterClose: 1 } }, 'LATE_BYTES_OBSERVED'],
    [{ stdout: { drainedToClose: false } }, 'DRAIN_UNPROVEN'],
    [{ lifecycle: { stableGroupAbsence: false } }, 'GROUP_ABSENCE_UNPROVEN'],
    [{ lifecycle: { lateCallbacksRejected: false } }, 'CALLBACK_SEAL_UNPROVEN'],
    [{ lifecycle: { quiescenceAtMs: 10_470 } }, 'TIMELINE_INVALID'],
  ];
  for (const [mutation, reason] of cases) {
    const result = await harness(mutation).core.superviseOwnedChild(request()) as Record<string, unknown>;
    assert.equal(result.reasonCode, reason);
  }
});

test('exact nested schemas, generation, thenables and hostile config fail closed without reads', async () => {
  const generation = (await harness({ lifecycle: { generation: 2 } }).core
    .superviseOwnedChild(request())) as Record<string, unknown>;
  assert.equal(generation.reasonCode, 'GENERATION_MISMATCH');
  const extra = (await harness({ extra: true }).core
    .superviseOwnedChild(request())) as Record<string, unknown>;
  assert.equal(extra.reasonCode, 'SUPERVISION_TRANSCRIPT_INVALID');
  let reads = 0;
  const fakeThenable = Object.freeze(Object.defineProperty({}, 'then', { enumerable: true,
    get: () => { reads++; throw Error('/raw/then'); } }));
  const thenableCore = createAttempt5DarwinSupervisionCore(deepFreeze({ monotonicNow: () => 0,
    observeSupervision: () => fakeThenable }));
  assert.equal((await thenableCore.superviseOwnedChild(request()) as Record<string, unknown>).reasonCode,
    'SUPERVISION_TRANSCRIPT_INVALID');
  const getter = Object.freeze(Object.defineProperty({}, 'monotonicNow', { enumerable: true,
    get: () => { reads++; throw Error('/getter'); } }));
  const proxy = new Proxy({}, { get: () => { reads++; throw Error('/proxy'); } });
  const cycle: Record<string, unknown> = { monotonicNow: () => 0,
    observeSupervision: () => transcript() };
  cycle.extra = cycle;
  deepFreeze(cycle);
  for (const config of [getter, proxy, deepFreeze({ monotonicNow: () => 0,
    observeSupervision: () => transcript(), extra: true }), cycle]) {
    assert.throws(() => createAttempt5DarwinSupervisionCore(config), /CONFIG_INVALID/);
  }
  assert.equal(reads, 0);
});
