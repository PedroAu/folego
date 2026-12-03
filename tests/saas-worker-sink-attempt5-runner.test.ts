import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
// Pure runner contracts only. The module has no declaration artifact by design.
// @ts-expect-error Static preparation module is intentionally plain ESM.
import * as runner from '../qa/saas-01-worker-sink-checkpoint/run-attempt-5.mjs';
const {
  ATTEMPT5_COMMAND,
  ATTEMPT5_LOCK_PATH,
  ATTEMPT5_PREPARATION,
  computeReviewSetSha256,
  computeSourceFreezeSha256,
  validateExecutionEnvelope,
  createLockPlan,
  createLockState,
  lockEvent,
  createHandshake,
  handshakeEvent,
  createFd4State,
  validateFd4State,
  fd4StateEvent,
  persistFd4Frame,
  createStreamState,
  streamEvent,
  createOwnerLifecycle,
  ownerLifecycleEvent,
  ownerLifecycleOutcome,
  createDeadlines,
  availableMs,
  createSettlement,
  settlementEvent,
  validateTempRootPlan,
  cleanupRootEligible,
  compareFreeze,
  finalizationDecision,
  coordinateSyntheticAttempt,
  main,
} = runner;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const digest = (character: string) => character.repeat(64);
const files = () => [
  { path: 'qa/a.mjs', bytes: 3, sha256: sha('aaa'), realpath: 'qa/a.mjs', type: 'file', symlink: false },
  { path: 'tests/b.ts', bytes: 2, sha256: sha('bb'), realpath: 'tests/b.ts', type: 'file', symlink: false },
];
const reviews = (sourceFreezeSha256: string) => [
  { v: 5, attemptId: 'attempt-5', reviewerRole: 'Architect', verdict: 'APPROVED_FOR_QA_VALIDATION', sourceFreezeSha256, executionAuthorized: false },
  { v: 5, attemptId: 'attempt-5', reviewerRole: 'QA', verdict: 'APPROVED_STATIC_PREPARATION', sourceFreezeSha256, executionAuthorized: false },
];
function envelope() {
  const sourceFiles = files(), sourceFreezeSha256 = computeSourceFreezeSha256(sourceFiles);
  const finalReviews = reviews(sourceFreezeSha256), reviewSetSha256 = computeReviewSetSha256(finalReviews);
  const authorization = { kind: 'OWNER_ONE_SHOT', ownerId: 'owner-static-01', command: ATTEMPT5_COMMAND,
    sourceFreezeSha256, reviewSetSha256, authorized: true, oneShot: true };
  const seal = { v: 5, attemptId: 'attempt-5', status: 'SEALED', command: ATTEMPT5_COMMAND,
    sourceFreezeSha256, reviewSetSha256, authorization, executionAuthorized: true, automaticRerunAllowed: false };
  return { command: ATTEMPT5_COMMAND, seal, reviews: finalReviews, freeze: sourceFiles, observed: sourceFiles };
}
function rootPlan(authorization = validateExecutionEnvelope(envelope())) {
  return { trustedAncestor: '/tmp-alias', ancestorRealpath: '/private/tmp',
    root: '/private/tmp/folego-worker-sink-attempt5-abc123', rootRealpath: '/private/tmp/folego-worker-sink-attempt5-abc123',
    prefix: 'folego-worker-sink-attempt5-', suffix: 'abc123', dev: 1, ino: 2, directory: true, symlink: false, mode: 0o700,
    attemptId: 'attempt-5', ownerId: authorization.ownerId, sourceFreezeSha256: authorization.sourceFreezeSha256,
    reviewSetSha256: authorization.reviewSetSha256 };
}
const fd4ReservationKeys = ['local:failure', 'local:control:1', 'local:control:2', 'local:control:3',
  'owner:1', 'owner:2', 'owner:3'];
const localFrame = (channel: 'control' | 'owner', seq: number, kind: string) => ({ v: 5, attemptId: 'attempt-5', channel,
  seq, kind, stage: 'FINALIZATION', elapsedMs: 100 + seq, code: 'NONE' });
function nominalFd4State() {
  const childFrames = [
    ...Array.from({ length: 38 }, (_, index) => ({ v: 5, channel: 'progress', seq: index + 1,
      stage: 'PREFLIGHT_HASH', transition: index % 2 ? 'COMPLETE' : 'ENTER', elapsedMs: index })),
    ...Array.from({ length: 18 }, (_, index) => ({ v: 5, channel: 'diagnostic', seq: index + 1,
      kind: 'ACK_CONSUMED', stage: 'PREFLIGHT_HASH', elapsedMs: 40 + index, code: 'NONE', state: 'OBSERVED',
      oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' })),
  ];
  const durableFrames = childFrames.map(frame => ({ key: `${frame.channel}:${frame.seq}`, raw: `${JSON.stringify(frame)}\n` }));
  const durableAcks = durableFrames.map(frame => frame.key);
  const releasedReservations = [
    { kind: 'RECONCILE', key: 'local:failure', transition: 'NO_FAILURE', quantity: 0, raw: null },
    { kind: 'RELEASE', key: 'local:control:1', transition: 'FINALIZATION_ENTER', quantity: 1,
      raw: `${JSON.stringify(localFrame('control', 1, 'FINALIZATION_ENTER'))}\n` },
    { kind: 'RELEASE', key: 'local:control:2', transition: 'VALIDATE', quantity: 1,
      raw: `${JSON.stringify(localFrame('control', 2, 'VALIDATE'))}\n` },
    { kind: 'RELEASE', key: 'local:control:3', transition: 'COMMIT', quantity: 1,
      raw: `${JSON.stringify(localFrame('control', 3, 'COMMIT'))}\n` },
    { kind: 'RELEASE', key: 'owner:1', transition: 'COORDINATOR_STOPPED', quantity: 1,
      raw: `${JSON.stringify(localFrame('owner', 1, 'COORDINATOR_STOPPED'))}\n` },
    { kind: 'RELEASE', key: 'owner:2', transition: 'COMPLETION', quantity: 1,
      raw: `${JSON.stringify(localFrame('owner', 2, 'COMPLETION'))}\n` },
    { kind: 'RELEASE', key: 'owner:3', transition: 'TERMINAL', quantity: 1,
      raw: `${JSON.stringify(localFrame('owner', 3, 'TERMINAL'))}\n` },
  ];
  const totalBytes = [...durableFrames.map(frame => frame.raw),
    ...releasedReservations.flatMap(item => typeof item.raw === 'string' ? [item.raw] : [])]
    .reduce((sum, raw) => sum + Buffer.byteLength(raw), 0);
  return { v: 5, attemptId: 'attempt-5', sealed: true, sequences: { progress: 38, diagnostic: 18 }, durableAcks,
    durableFrames, ledger: { events: 62, totalBytes, reservations: [], releasedReservations }, failure: null };
}
const finalFacts = () => ({ progress: 38, diagnostics: 18, control: ['FINALIZATION_ENTER', 'VALIDATE', 'COMMIT'],
  owner: ['COORDINATOR_STOPPED', 'COMPLETION', 'TERMINAL'], oracles: Array.from({ length: 9 }, (_, index) => `SINK-0${index + 1}`),
  candidateReady: true, cleanupClosed: true, groupStopped: true, rootAbsent: true, freeze: 'MATCH',
  receiptComplete: true, manifestComplete: true, partialCommit: false, interrupted: false, timedOut: false, overflow: false,
  reservations: 0, primaryFailure: null, fd4State: nominalFd4State() });

test('import is inert and the real main remains PREPARATION_ONLY without adapters', () => {
  assert.deepEqual(ATTEMPT5_PREPARATION, { status: 'PREPARATION_ONLY', executionAuthorized: false,
    automaticRerunAllowed: false, finalExecutablePreparationApproved: false });
  const writes: string[] = [];
  const result = main({ argv: [], write: (value: string) => writes.push(value) });
  assert.equal(result.exitCode, 78); assert.equal(result.status, 'PREPARATION_ONLY');
  assert.equal(writes.length, 1); assert.match(writes[0], /"executionAuthorized":false/);
  assert.deepEqual(main({ argv: ['--retry'], write: () => {} }), { exitCode: 64, status: 'ARGUMENTS_FORBIDDEN' });
});

test('authorization closes seal, reviews, freeze and exact command before lock', () => {
  const valid = envelope();
  assert.deepEqual(validateExecutionEnvelope(valid), { ok: true, code: 'AUTHORIZED', sourceFreezeSha256: valid.seal.sourceFreezeSha256,
    reviewSetSha256: valid.seal.reviewSetSha256, ownerId: 'owner-static-01' });
  for (const mutation of [
    { ...valid, seal: null },
    { ...valid, command: `${ATTEMPT5_COMMAND} --retry` },
    { ...valid, reviews: [{ ...valid.reviews[0], executionAuthorized: true }, valid.reviews[1]] },
    { ...valid, observed: [{ ...valid.observed[0], bytes: 4 }, valid.observed[1]] },
    { ...valid, observed: valid.observed.slice(1) },
    { ...valid, observed: [...valid.observed, { path: 'extra/c.ts', bytes: 1, sha256: sha('c'),
      realpath: 'extra/c.ts', type: 'file', symlink: false }] },
    { ...valid, seal: { ...valid.seal, automaticRerunAllowed: true } },
  ]) assert.equal(validateExecutionEnvelope(mutation).ok, false);
});

test('authorization rejects accessors, symbols, stale roles and never evaluates getters', () => {
  const valid = envelope(); let reads = 0;
  const seal = { ...valid.seal, get command() { reads++; return ATTEMPT5_COMMAND; } };
  assert.equal(validateExecutionEnvelope({ ...valid, seal }).code, 'SEAL_INVALID');
  assert.equal(reads, 0);
  const withSymbol = { ...valid.seal, [Symbol('hidden')]: true };
  assert.equal(validateExecutionEnvelope({ ...valid, seal: withSymbol }).code, 'SEAL_INVALID');
  assert.equal(validateExecutionEnvelope({ ...valid, seal: { ...valid.seal, extra: true } }).code, 'SEAL_INVALID');
  assert.equal(validateExecutionEnvelope({ ...valid, reviews: [valid.reviews[0], { ...valid.reviews[1], reviewerRole: 'Architect' }] }).code,
    'REVIEWS_INVALID');
  assert.equal(validateExecutionEnvelope({ ...valid, reviews: [valid.reviews[0], { ...valid.reviews[1], sourceFreezeSha256: digest('f') }] }).code,
    'REVIEWS_INVALID');
});

test('lock plan is exclusive, durable and retained on every terminal path', () => {
  const valid = validateExecutionEnvelope(envelope());
  const plan = createLockPlan(valid, ATTEMPT5_LOCK_PATH);
  assert.deepEqual(plan, { path: ATTEMPT5_LOCK_PATH, flags: 'wx', mode: 0o600, fsyncFile: true,
    fsyncDirectory: true, retain: 'ALWAYS', attemptId: 'attempt-5', ownerId: 'owner-static-01',
    sourceFreezeSha256: valid.sourceFreezeSha256, reviewSetSha256: valid.reviewSetSha256,
    automaticRerunAllowed: false });
  let state = lockEvent(createLockState(), { kind: 'ACQUIRED' });
  state = lockEvent(state, { kind: 'DURABLE' }); state = lockEvent(state, { kind: 'TERMINAL', status: 'RED' });
  assert.deepEqual(state, { acquired: true, durable: true, retained: true, terminal: 'RED', failure: null });
  assert.equal(lockEvent(state, { kind: 'REMOVE' }).failure, 'LOCK_REMOVAL_FORBIDDEN');
  assert.equal(lockEvent(createLockState(), { kind: 'CONTENDED' }).failure, 'LOCK_ALREADY_EXISTS');
  assert.equal(lockEvent(lockEvent(createLockState(), { kind: 'ACQUIRED' }), { kind: 'ACQUIRED' }).failure, 'LOCK_EVENT_INVALID');
  assert.throws(() => createLockPlan(valid, '/unowned/.attempt-5.lock'), /LOCK_PLAN_INVALID/);
});

test('fd3 handshake binds role/root/hashes, proves ACK/CONFIRM and consumes once', () => {
  const authorization = validateExecutionEnvelope(envelope()), authorizedRoot = rootPlan(authorization);
  const payload = { v: 5, attemptId: 'attempt-5', role: 'COORDINATOR', ownerId: 'owner-static-01',
    tempRoot: authorizedRoot.rootRealpath, sourceFreezeSha256: authorization.sourceFreezeSha256,
    reviewSetSha256: authorization.reviewSetSha256, nonce: digest('c'), capability: digest('d') };
  const binding = { rootPlan: authorizedRoot, authorization };
  let state = createHandshake(payload, binding);
  state = handshakeEvent(state, { kind: 'RECEIVE', fd: 3, fdKind: 'PIPE', payload });
  assert.equal(state.phase, 'ACK_READY');
  state = handshakeEvent(state, { kind: 'ACK_SENT', proof: state.expectedAck });
  state = handshakeEvent(state, { kind: 'CONFIRM', proof: state.expectedConfirm });
  state = handshakeEvent(state, { kind: 'CLOSE', fd: 3 });
  assert.equal(state.phase, 'CONSUMED'); assert.equal(state.failure, null);
  assert.equal(handshakeEvent(state, { kind: 'RECEIVE', fd: 3, fdKind: 'PIPE', payload }).failure, 'HANDSHAKE_REPLAY');
  for (const event of [
    { kind: 'RECEIVE', fd: 4, fdKind: 'PIPE', payload },
    { kind: 'RECEIVE', fd: 3, fdKind: 'FILE', payload },
    { kind: 'RECEIVE', fd: 3, fdKind: 'PIPE', payload: { ...payload, role: 'RUNTIME' } },
    { kind: 'ENV_ONLY' }, { kind: 'EXTRA_BYTES' }, { kind: 'TIMEOUT' },
  ]) assert.notEqual(handshakeEvent(createHandshake(payload, binding), event).failure, null);
  assert.throws(() => createHandshake({ ...payload, tempRoot: '/etc' }, binding), /HANDSHAKE_ROOT_INVALID/);
  assert.throws(() => createHandshake(payload, { ...binding, rootPlan: { ...authorizedRoot,
    root: '/private/tmp/nested/folego-worker-sink-attempt5-abc123',
    rootRealpath: '/private/tmp/nested/folego-worker-sink-attempt5-abc123' } }), /HANDSHAKE_ROOT_INVALID/);
  assert.throws(() => createHandshake(payload, { ...binding, rootPlan: { ...authorizedRoot, sourceFreezeSha256: digest('f') } }),
    /HANDSHAKE_ROOT_INVALID/);
});

test('fd4 persistence ACKs only after full newline write and fsync', async () => {
  const calls: string[] = [];
  const frame = { v: 5, channel: 'progress', seq: 1, stage: 'PREFLIGHT_HASH', transition: 'ENTER', elapsedMs: 0 };
  const result = await persistFd4Frame(createFd4State(), frame, {
    write: async (raw: string) => { calls.push(`write:${raw.endsWith('\n')}`); return Buffer.byteLength(raw); },
    fsync: async () => { calls.push('fsync'); },
    sendAck: async () => { calls.push('ack'); },
  });
  assert.equal(result.ok, true); assert.deepEqual(calls, ['write:true', 'fsync', 'ack']); assert.equal(result.state.durableAcks.length, 1);
  const partial: string[] = [];
  const partialResult = await persistFd4Frame(createFd4State(), frame, { write: async (raw: string, offset: number) => {
    partial.push(`write:${offset}`); return Math.min(3, Buffer.byteLength(raw) - offset);
  }, fsync: async () => { partial.push('fsync'); }, sendAck: async () => { partial.push('ack'); } });
  assert.equal(partialResult.ok, true); assert.ok(partial.filter(value => value.startsWith('write:')).length > 1);
  assert.deepEqual(partial.slice(-2), ['fsync', 'ack']);
  for (const failed of ['write', 'fsync', 'sendAck'] as const) {
    const invoked: string[] = [];
    const adapters = { write: async (raw: string) => { invoked.push('write'); return failed === 'write' ? 0 : Buffer.byteLength(raw); },
      fsync: async () => { invoked.push('fsync'); if (failed === 'fsync') throw Error('opaque'); },
      sendAck: async () => { invoked.push('ack'); if (failed === 'sendAck') throw Error('opaque'); } };
    const outcome = await persistFd4Frame(createFd4State(), frame, adapters);
    assert.equal(outcome.ok, false); assert.equal(outcome.acked, false);
    if (failed !== 'sendAck') assert.equal(invoked.includes('ack'), false);
  }
});

test('fd4 state debits ingress, rejects duplicate/order/flood and never ACKs after seal', async () => {
  assert.deepEqual(createFd4State().ledger.reservations, fd4ReservationKeys);
  assert.equal(validateFd4State({ ...createFd4State(), sequences: { progress: 1, diagnostic: 0 } }), false);
  assert.equal(validateFd4State({ ...createFd4State(), durableAcks: ['progress:1'] }), false);
  assert.equal(validateFd4State({ ...createFd4State(), sequences: { progress: 1, diagnostic: 0 },
    durableAcks: ['progress:2'] }), false);
  const persisted: string[] = [], adapters = { write: async (raw: string) => { persisted.push('write'); return Buffer.byteLength(raw); },
    fsync: async () => { persisted.push('fsync'); }, sendAck: async () => { persisted.push('ack'); } };
  const progress = (seq: number) => ({ v: 5, channel: 'progress', seq, stage: 'PREFLIGHT_HASH',
    transition: seq % 2 ? 'ENTER' : 'COMPLETE', elapsedMs: seq });
  let result = await persistFd4Frame(createFd4State(), progress(1), adapters);
  assert.equal(result.ok, true); const afterOne = result.state;
  result = await persistFd4Frame(afterOne, progress(1), adapters);
  assert.equal(result.ok, false); assert.equal(result.code, 'FD4_SEQUENCE_INVALID'); assert.equal(persisted.filter(value => value === 'ack').length, 1);
  result = await persistFd4Frame(createFd4State(), progress(2), adapters);
  assert.equal(result.code, 'FD4_SEQUENCE_INVALID');
  let flooded = createFd4State();
  for (let index = 0; index < 65; index++) flooded = fd4StateEvent(flooded, { kind: 'INGRESS', bytes: 1 });
  assert.equal(flooded.failure, 'FD4_OVERFLOW'); assert.equal(flooded.ledger.events, 65);
  assert.equal(fd4StateEvent(createFd4State(), { kind: 'INGRESS', bytes: 32769 }).failure, 'FD4_OVERFLOW');
  assert.equal(validateFd4State({ ...createFd4State(), extra: true }), false);
  assert.equal(fd4StateEvent({ ...createFd4State(), extra: true }, { kind: 'INGRESS', bytes: 1 }).failure, 'FD4_STATE_INVALID');
  assert.equal(fd4StateEvent(createFd4State(), { kind: 'SEAL' }).failure, 'FD4_RESERVATIONS_OPEN');
  assert.equal(fd4StateEvent(createFd4State(), { kind: 'RELEASE', key: 'local:control:1' }).failure, 'FD4_RESERVATION_INVALID');
  assert.equal(fd4StateEvent(createFd4State(), { kind: 'RELEASE', key: 'local:control:1',
    frame: localFrame('control', 1, 'FINALIZATION_ENTER') }).failure, 'FD4_CAUSAL_ORDER_INVALID');
  const childComplete = nominalFd4State(), beforeReleases = { ...childComplete, sealed: false,
    ledger: { events: 56, totalBytes: childComplete.durableFrames.reduce((sum: number, item: { raw: string }) => sum + Buffer.byteLength(item.raw), 0),
      reservations: [...fd4ReservationKeys], releasedReservations: [] } };
  const noFailure = fd4StateEvent(beforeReleases, { kind: 'RECONCILE', key: 'local:failure', transition: 'NO_FAILURE' });
  const installed = fd4StateEvent(createFd4State(), { kind: 'RELEASE', key: 'local:control:1',
    frame: localFrame('control', 1, 'FINALIZATION_ENTER') });
  assert.equal(installed.failure, 'FD4_CAUSAL_ORDER_INVALID');
  const entered = fd4StateEvent(noFailure, { kind: 'RELEASE', key: 'local:control:1',
    frame: localFrame('control', 1, 'FINALIZATION_ENTER') });
  assert.equal(entered.failure, null); assert.equal(entered.ledger.events, 57); assert.equal(validateFd4State(entered), true);
  const nominal = nominalFd4State();
  assert.equal(validateFd4State(nominal), true);
  assert.equal(validateFd4State({ ...nominal, ledger: { ...nominal.ledger, totalBytes: 6 } }), false);
  assert.equal(validateFd4State({ ...nominal, ledger: { ...nominal.ledger, totalBytes: 999999 } }), false);
  assert.equal(validateFd4State({ ...nominal, ledger: { ...nominal.ledger,
    releasedReservations: [...nominal.ledger.releasedReservations].reverse() } }), false);
  const reserved = nominal, sealedByEvent = fd4StateEvent({ ...reserved, sealed: false }, { kind: 'SEAL' });
  assert.equal(sealedByEvent.sealed, true); assert.equal(sealedByEvent.failure, null);
  const sealed = await persistFd4Frame(reserved, progress(1), adapters);
  assert.equal(sealed.code, 'FD4_PROTOCOL_CLOSED'); assert.equal(persisted.filter(value => value === 'ack').length, 1);
});

test('streams count received bytes/chunks, require end and close, and preserve exact marker', () => {
  let state = createStreamState('SINK_ATTEMPT5_COMPLETE');
  state = streamEvent(state, { kind: 'DATA', channel: 'stdout', text: 'SINK_ATTEMPT5_COMPLETE' });
  for (const [kind, channel] of [['END', 'stdout'], ['CLOSE', 'stdout'], ['END', 'stderr'], ['CLOSE', 'stderr']] as const)
    state = streamEvent(state, { kind, channel });
  assert.equal(state.valid, true);
  assert.equal(streamEvent(createStreamState('X'), { kind: 'DATA', channel: 'stderr', text: 'private' }).failure, 'STDERR_NOT_EMPTY');
  let chunks = createStreamState('123456789');
  for (let index = 0; index < 9; index++) chunks = streamEvent(chunks, { kind: 'DATA', channel: 'stdout', text: 'x' });
  assert.equal(chunks.failure, 'STREAM_OVERFLOW');
  const afterFailure = streamEvent(chunks, { kind: 'DATA', channel: 'stdout', text: 'xyz' });
  assert.equal(afterFailure.bytes.stdout, 12); assert.equal(afterFailure.chunks.stdout, 10);
  assert.equal(afterFailure.failure, 'STREAM_OVERFLOW'); assert.equal(afterFailure.valid, false);
  assert.equal(streamEvent(afterFailure, { kind: 'UNKNOWN', channel: 'stdout' }).failure, 'STREAM_OVERFLOW');
  assert.equal(streamEvent(createStreamState('X'), { kind: 'DATA', channel: 'stdout', text: 'x'.repeat(1025) }).failure, 'STREAM_OVERFLOW');
});

test('process lifecycle separates direct exit, streams, drain, disconnect and group stop', () => {
  let state = createOwnerLifecycle(91);
  for (const event of [
    { kind: 'SPAWN', token: 91, pid: 4242, pgid: 4242 }, { kind: 'EXIT', token: 91, code: 0, signal: null },
    { kind: 'DIRECT_STOPPED', token: 91 }, { kind: 'STDOUT_END', token: 91 }, { kind: 'STDOUT_CLOSE', token: 91 },
    { kind: 'STDERR_END', token: 91 }, { kind: 'STDERR_CLOSE', token: 91 }, { kind: 'DISCONNECT', token: 91 },
    { kind: 'DRAINED', token: 91 },
  ]) state = ownerLifecycleEvent(state, event);
  assert.equal(ownerLifecycleOutcome(state).failure, 'GROUP_STOP_UNCONFIRMED');
  state = ownerLifecycleEvent(state, { kind: 'GROUP_STOPPED', token: 91, observed: true });
  assert.equal(ownerLifecycleOutcome(state).ready, true);
  assert.equal(ownerLifecycleOutcome(ownerLifecycleEvent(state, { kind: 'CALLBACK', token: 90 })).ready, false);
  assert.equal(ownerLifecycleOutcome(ownerLifecycleEvent(createOwnerLifecycle(2), { kind: 'TERMINATION', token: 2, signal: 'SIGTERM', state: 'SENT' })).ready, false);
});

test('process identity is immutable and lifecycle rejects duplicate spawn, spawn error and invalid order', () => {
  const initial = createOwnerLifecycle(7);
  assert.equal(ownerLifecycleEvent(initial, { kind: 'EXIT', token: 7, code: 0, signal: null }).failure, 'LIFECYCLE_ORDER_INVALID');
  assert.equal(ownerLifecycleEvent(initial, { kind: 'SPAWN_ERROR', token: 7 }).failure, 'SPAWN_FAILED');
  const spawned = ownerLifecycleEvent(initial, { kind: 'SPAWN', token: 7, pid: 100, pgid: 100 });
  const requested = ownerLifecycleEvent(spawned, { kind: 'TERMINATION', token: 7, signal: 'SIGTERM', state: 'SENT' });
  assert.equal(requested.groupStopped, false); assert.equal(ownerLifecycleOutcome(requested).ready, false);
  const duplicate = ownerLifecycleEvent(spawned, { kind: 'SPAWN', token: 7, pid: 200, pgid: 200 });
  assert.equal(duplicate.failure, 'DUPLICATE_SPAWN'); assert.equal(duplicate.pid, 100); assert.equal(duplicate.pgid, 100);
  const signalled = ownerLifecycleEvent(spawned, { kind: 'EXIT', token: 7, code: null, signal: 'SIGTERM' });
  assert.equal(signalled.failure, 'CHILD_FAILED'); assert.equal(ownerLifecycleOutcome(signalled).ready, false);
});

test('lifecycle accepts observations after early group stop and seals only at full quiescence', () => {
  let state = createOwnerLifecycle(8);
  state = ownerLifecycleEvent(state, { kind: 'SPAWN', token: 8, pid: 101, pgid: 101 });
  state = ownerLifecycleEvent(state, { kind: 'EXIT', token: 8, code: 0, signal: null });
  state = ownerLifecycleEvent(state, { kind: 'DIRECT_STOPPED', token: 8 });
  state = ownerLifecycleEvent(state, { kind: 'GROUP_STOPPED', token: 8, observed: true });
  assert.equal(state.groupStopped, true); assert.equal(state.sealed, false);
  for (const kind of ['STDOUT_END', 'STDOUT_CLOSE', 'STDERR_END', 'STDERR_CLOSE', 'DISCONNECT', 'DRAINED'])
    state = ownerLifecycleEvent(state, { kind, token: 8 });
  assert.equal(state.failure, null); assert.equal(state.sealed, true); assert.equal(ownerLifecycleOutcome(state).ready, true);
  const functional = ownerLifecycleEvent(ownerLifecycleEvent(ownerLifecycleEvent(createOwnerLifecycle(9),
    { kind: 'SPAWN', token: 9, pid: 102, pgid: 102 }), { kind: 'EXIT', token: 9, code: 0, signal: null }),
  { kind: 'DIRECT_STOPPED', token: 9 });
  const stopped = ownerLifecycleEvent(functional, { kind: 'GROUP_STOPPED', token: 9, observed: true });
  assert.equal(ownerLifecycleEvent(stopped, { kind: 'TERMINATION', token: 9, signal: 'SIGKILL', state: 'SENT' }).failure,
    'LIFECYCLE_FUNCTIONAL_AFTER_GROUP_STOP');
});

test('deadlines are absolute, never reset, and first settlement wins at the boundary', () => {
  const deadlines = createDeadlines(1000, 1200);
  assert.equal(deadlines.global, 151000); assert.equal(deadlines.child, 111200);
  assert.equal(availableMs('workload', 5000, 5000, deadlines), 90000);
  assert.equal(availableMs('workload', 109000, 100000, deadlines), 2200);
  assert.equal(availableMs('externalFinalization', 140000, 140000, deadlines), 8000);
  assert.equal(availableMs('preflight', 20000, 1000, deadlines), 1000);
  assert.equal(availableMs('cleanup', 110000, 108000, deadlines), 1200);
  assert.equal(availableMs('resultWrite', 111000, 109000, deadlines), 200);
  let done = settlementEvent(createSettlement(), { kind: 'COMPLETE', observedAt: 4999, deadline: 5000, value: 'ok' });
  done = settlementEvent(done, { kind: 'TIMEOUT', observedAt: 5000, deadline: 5000 });
  assert.equal(done.status, 'COMPLETE'); assert.equal(done.late.length, 1);
  let timeout = settlementEvent(createSettlement(), { kind: 'TIMEOUT', observedAt: 5000, deadline: 5000 });
  timeout = settlementEvent(timeout, { kind: 'COMPLETE', observedAt: 5001, deadline: 5000, value: 'late' });
  assert.equal(timeout.status, 'DEADLINE'); assert.equal(timeout.pending, true); assert.equal(timeout.cancelled, 'NOT_OBSERVED');
  assert.throws(() => settlementEvent(createSettlement(), { kind: 'NOT_A_DEADLINE', observedAt: 1, deadline: 2 }), /SETTLEMENT_INVALID/);
});

test('temp root plan rejects symlink/escape/inode drift and never removes before group stop', () => {
  const plan = rootPlan();
  assert.equal(validateTempRootPlan(plan), true);
  assert.equal(validateTempRootPlan({ ...plan, symlink: true }), false);
  assert.equal(validateTempRootPlan({ ...plan, rootRealpath: '/checkpoint/attempt-5' }), false);
  assert.equal(validateTempRootPlan({ ...plan, root: '/etc/not-owned' }), false);
  assert.equal(validateTempRootPlan({ ...plan, sourceFreezeSha256: digest('f') }), true);
  assert.equal(validateTempRootPlan({ ...plan, root: '/private/tmp/nested/folego-worker-sink-attempt5-abc123',
    rootRealpath: '/private/tmp/nested/folego-worker-sink-attempt5-abc123' }), false);
  assert.equal(cleanupRootEligible({ plan, current: { realpath: plan.rootRealpath, dev: 1, ino: 2, symlink: false }, groupStopped: false }), false);
  assert.equal(cleanupRootEligible({ plan, current: { realpath: plan.rootRealpath, dev: 1, ino: 3, symlink: false }, groupStopped: true }), false);
  assert.equal(cleanupRootEligible({ plan, current: { realpath: plan.rootRealpath, dev: 1, ino: 2, symlink: false }, groupStopped: true }), true);
});

test('freeze comparison detects extra, missing, bytes, hash, realpath and dependency drift', () => {
  const baseline = files();
  assert.deepEqual(compareFreeze(baseline, files()), { status: 'MATCH', drift: [] });
  for (const observed of [baseline.slice(1), [...baseline, { ...baseline[0], path: 'extra' }],
    [{ ...baseline[0], bytes: 4 }, baseline[1]], [{ ...baseline[0], sha256: digest('f') }, baseline[1]],
    [{ ...baseline[0], realpath: 'alias/a.mjs' }, baseline[1]]]) assert.equal(compareFreeze(baseline, observed).status, 'MISMATCH');
  assert.throws(() => computeSourceFreezeSha256([{ ...baseline[0], path: '../escape' }]), /FREEZE_INVALID/);
  assert.throws(() => computeSourceFreezeSha256([{ ...baseline[0], extra: true }]), /FREEZE_INVALID/);
  assert.throws(() => computeSourceFreezeSha256([baseline[0], { ...baseline[1], realpath: baseline[0].realpath }]), /FREEZE_INVALID/);
  assert.equal(computeSourceFreezeSha256([baseline[1], baseline[0]]), computeSourceFreezeSha256([baseline[0], baseline[1]]));
});

test('finalization is fail-closed and only exact 38+18+3+3 with nine oracles can commit', () => {
  const positive = finalFacts();
  assert.deepEqual(finalizationDecision(positive), { committedPass: true, status: 'PASS', code: 'NONE' });
  for (const mutation of [{ primaryFailure: 'UNKNOWN' }, { progress: 37 }, { diagnostics: 19 }, { groupStopped: false },
    { rootAbsent: false }, { freeze: 'MISMATCH' }, { partialCommit: true }, { control: ['FINALIZATION_ENTER', 'FAILURE'] },
    { reservations: 1 }, { timedOut: true }, { fd4State: { ...positive.fd4State, sequences: { progress: 1, diagnostic: 18 } } },
    { fd4State: { ...positive.fd4State, ledger: { ...positive.fd4State.ledger, totalBytes: 6 } } },
    { fd4State: { ...positive.fd4State, ledger: { ...positive.fd4State.ledger, totalBytes: 999999 } } },
    { fd4State: { ...positive.fd4State, ledger: { ...positive.fd4State.ledger,
      releasedReservations: [...positive.fd4State.ledger.releasedReservations].reverse() } } }]) {
    const result = finalizationDecision({ ...positive, ...mutation });
    assert.equal(result.committedPass, false); assert.equal(result.status, 'RED');
  }
  let getterReads = 0; const forgedControl = [...positive.control];
  Object.defineProperty(forgedControl, '0', { get() { getterReads++; return 'FINALIZATION_ENTER'; }, enumerable: true });
  assert.equal(finalizationDecision({ ...positive, control: forgedControl }).committedPass, false); assert.equal(getterReads, 0);
});

test('synthetic coordinator derives PASS itself, validates root, and blocks before lock on invalid authority', async () => {
  const valid = envelope(), calls: string[] = [];
  const authorization = validateExecutionEnvelope(valid), root = rootPlan(authorization);
  const adapters = {
    acquireLock: async () => { calls.push('lock'); return { acquired: true, durable: true }; },
    revalidateFreeze: async () => { calls.push('freeze'); return valid.observed; },
    createTempRoot: async () => { calls.push('root'); return root; },
    coordinate: async () => { calls.push('coordinate'); return { status: 'READY', primaryFailure: null,
      streamValid: true, lifecycleReady: true, fd4Sealed: true }; },
    finalize: async () => { calls.push('finalize'); return finalFacts(); },
  };
  const result = await coordinateSyntheticAttempt(valid, adapters);
  assert.deepEqual(calls, ['lock', 'freeze', 'root', 'coordinate', 'finalize']);
  assert.deepEqual(result, { committedPass: true, status: 'PASS', code: 'NONE' });
  calls.length = 0;
  const blocked = await coordinateSyntheticAttempt({ ...valid, seal: null }, adapters);
  assert.equal(blocked.code, 'SEAL_MISSING'); assert.deepEqual(calls, []);
});

test('synthetic coordinator rejects invalid root and forged adapter PASS before promotion', async () => {
  const valid = envelope(), calls: string[] = [], authorization = validateExecutionEnvelope(valid);
  const base = { acquireLock: async () => ({ acquired: true, durable: true }), revalidateFreeze: async () => valid.observed,
    createTempRoot: async () => ({ ...rootPlan(authorization), root: '/etc/not-owned' }),
    coordinate: async () => { calls.push('coordinate'); return { status: 'READY', primaryFailure: null,
      streamValid: true, lifecycleReady: true, fd4Sealed: true }; }, finalize: async () => { calls.push('finalize'); return finalFacts(); } };
  const invalidRoot = await coordinateSyntheticAttempt(valid, base);
  assert.equal(invalidRoot.committedPass, false); assert.equal(invalidRoot.code, 'TEMP_ROOT_INVALID'); assert.deepEqual(calls, []);
  const mismatchedRoot = await coordinateSyntheticAttempt(valid, { ...base,
    createTempRoot: async () => ({ ...rootPlan(authorization), sourceFreezeSha256: digest('f') }) });
  assert.equal(mismatchedRoot.code, 'TEMP_ROOT_INVALID');
  const forged = await coordinateSyntheticAttempt(valid, { ...base, createTempRoot: async () => rootPlan(authorization),
    coordinate: async () => ({ status: 'READY', primaryFailure: null, streamValid: true, lifecycleReady: true, fd4Sealed: true }),
    finalize: async () => ({ committedPass: true, status: 'PASS', code: 'NONE' }) });
  assert.equal(forged.committedPass, false); assert.equal(forged.status, 'RED');
});
