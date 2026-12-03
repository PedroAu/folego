import test from 'node:test';
import assert from 'node:assert/strict';
// Pure ESM boundary only: this file never imports a runner, fixture, Worker or runtime.
// @ts-expect-error The isolated pure model deliberately has no separate declaration artifact.
import { BUDGETS, CAPS, STAGES, createLifecycle, lifecycleEvent, lifecycleOutcome, createProtocol, protocolEvent, acknowledge, diagnosticsComplete, reconcileFailures, candidateEligible, committedPass, rpcDeadline, messageBytes, createCallbackGuard, terminalShutdown, ownerPassEligible, drainQueue, reviewApprovalMatches } from '../qa/saas-01-worker-sink-checkpoint/attempt4-supervisor.mjs';

const quiet = () => {
  let state = createLifecycle(7);
  for (const event of [{ kind: 'spawn', pid: 100 }, { kind: 'exit', code: 0, signal: null },
    ...['disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped'].map(kind => ({ kind }))]) {
    state = lifecycleEvent(state, { ...event, token: 7 });
  }
  return state;
};
const protocol = () => {
  let model = createProtocol();
  for (const stage of STAGES) for (const transition of ['ENTER', 'COMPLETE']) {
    const row = { v: 1, channel: 'progress', seq: model.progress.length + 1, stage, transition, elapsedMs: 0 };
    model = acknowledge(protocolEvent(model, row, messageBytes(row)), 'progress', row.seq, true);
  }
  const kinds = ['ACK_CONSUMED', 'EGRESS_REQUEST_ENTER', 'EGRESS_CALLBACK_ENTER', 'EGRESS_CALLBACK_RETURN',
    'FETCH_RETURN', 'DRAIN_ENTER', 'DRAIN_RETURN', ...Array(9).fill('ORACLE'), 'CLEANUP_OPERATION', 'TERMINAL'];
  let oracle = 0;
  for (const kind of kinds) {
    if (kind === 'ORACLE') oracle++;
    const row = { v: 1, channel: 'diagnostic', seq: model.diagnostics.length + 1, kind, stage: kind === 'ORACLE' ? (oracle === 1 ? 'SINK_01_CANARY' : `SINK_0${oracle}`) : 'EGRESS_CANARY',
      elapsedMs: 0, code: 'NONE', state: 'OBSERVED', oracle: kind === 'ORACLE' ? oracle : 0,
      operation: kind === 'CLEANUP_OPERATION' ? 'DISPOSE_AND_REMOVE' : 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' };
    model = acknowledge(protocolEvent(model, row, messageBytes(row)), 'diagnostic', row.seq, true);
  }
  return model;
};
const candidate = () => ({ outcome: lifecycleOutcome(quiet(), true), protocol: protocol(),
  runtime: { status: 'CANDIDATE_READY', attemptId: 'attempt-4', localSyntheticOnly: true, compiledWorkerOnly: true, realData: false,
    runtime: { transport: 'EXPLICIT_ASYNC_WORKER_FETCH', privateEntry403Validated: true, pendingOperations: 0, lateResults: 0 },
    oracles: Array.from({ length: 9 }, (_, i) => ({ id: `SINK-0${i + 1}`, status: 'READY' })),
    controls: { sentinelClasses: ['subject', 'email', 'cookie', 'token', 'description', 'category', 'balance', 'snapshot', 'payload'],
      sentinelsAbsent: true, accountIdentifiersAbsentFromCaptures: true, responseHeadersAndErrorsScanned: true,
      allowlistValidated: true, pseudonymsValidated: true, correlationsValidated: true, metricSemanticsValidated: true,
      egress: { attempts: 1, denied: 1, canary: 1 } }, cleanup: { closed: true, disposed: true, removed: true },
    budgets: { time: { preflightMaximumMs: 20000, workloadMaximumMs: 90000, cleanupReserveMs: 15000, resultWriteReserveMs: 5000, childCutoffMs: 110000, externalFinalizationMs: 20000, runnerMaximumMs: 150000 }, overflow: { globalMessages: false, globalBytes: false, messageBytes: false } } },
  externalCleanup: { processGroupStopped: true, runnerTempRootRemoved: true }, drift: false });

test('budgets and aggregate terminal reservation remain unchanged', () => {
  assert.deepEqual(Object.values(BUDGETS), [20_000, 90_000, 15_000, 5_000, 110_000, 20_000, 150_000]);
  assert.equal(CAPS.successProgress + CAPS.successDiagnostics + CAPS.terminalReserve + CAPS.ownerFrames, 64);
  assert.equal(CAPS.eventBytes, 512); assert.equal(CAPS.totalBytes, 32 * 1024);
});
test('exit nonzero preserves observed exit and validation does not discard lifecycle', () => {
  const state = lifecycleEvent(quiet(), { token: 7, kind: 'exit', code: 9, signal: null });
  const result = lifecycleOutcome(state, false);
  assert.equal(result.exit.value, 9); assert.equal(result.failure, 'CHILD_EXIT'); assert.equal(result.outputValid, false);
});
test('signal preserves observed signal and exit null', () => {
  const result = lifecycleOutcome(lifecycleEvent(quiet(), { token: 7, kind: 'exit', code: null, signal: 'SIGKILL' }), true);
  assert.equal(result.signal.value, 'SIGKILL'); assert.equal(result.exit.state, 'OBSERVED'); assert.equal(result.failure, 'CHILD_SIGNAL');
});
test('spawn error returns structured partial outcome', () => {
  const result = lifecycleOutcome(lifecycleEvent(createLifecycle(7), { token: 7, kind: 'spawnError' }));
  assert.equal(result.failure, 'SPAWN_FAILED'); assert.equal(result.exit.state, 'NOT_OBSERVED'); assert.equal(result.quiescent, false);
});
test('phase timeout is true without child cutoff and retains causal metadata', () => {
  const row = { token: 7, kind: 'timeout', origin: 'phaseDeadline', phase: 'EGRESS_CANARY', elapsedMs: 90_001,
    deadlineMs: 90_000, action: 'TERMINATE_GROUP' };
  const result = lifecycleOutcome(lifecycleEvent(quiet(), row), true);
  assert.equal(result.timedOut, true); assert.equal(result.timeouts[0].origin, 'phaseDeadline'); assert.equal(result.timeouts.length, 1);
});
test('child and global deadlines remain distinct', () => {
  for (const origin of ['childCutoff', 'globalDeadline']) {
    const result = lifecycleOutcome(lifecycleEvent(quiet(), { token: 7, kind: 'timeout', origin, phase: 'FINALIZATION',
      elapsedMs: 150_000, deadlineMs: 150_000, action: 'TERMINATE_GROUP' }), true);
    assert.equal(result.timeouts[0].origin, origin); assert.equal(result.timedOut, true);
  }
});
test('late child token cannot overwrite active lifecycle', () => {
  const result = lifecycleEvent(quiet(), { token: 6, kind: 'exit', code: 7, signal: null });
  assert.equal(result.exit.value, 0); assert.equal(result.lateChildEvents, 1); assert.equal(lifecycleOutcome(result, true).status, 'RED');
});
test('output after exit is counted until streams and IPC have quiesced', () => {
  let state = lifecycleEvent(createLifecycle(7), { token: 7, kind: 'exit', code: 0, signal: null });
  state = lifecycleEvent(state, { token: 7, kind: 'output', channel: 'stdout', bytes: 20 });
  assert.equal(state.output.stdout.bytes, 20); assert.equal(lifecycleOutcome(state, true).quiescent, false);
});
test('stdout/stderr byte and chunk overflow reject PASS', () => {
  for (const channel of ['stdout', 'stderr']) {
    let state = quiet();
    for (let i = 0; i < 9; i++) state = lifecycleEvent(state, { token: 7, kind: 'output', channel, bytes: 1 });
    assert.equal(lifecycleOutcome(state, true).failure, 'OUTPUT_OVERFLOW');
    assert.equal(lifecycleOutcome(lifecycleEvent(quiet(), { token: 7, kind: 'output', channel, bytes: 1025 }), true).status, 'RED');
  }
});
test('38 ordered transitions and mandatory separate diagnostics can be eligible', () => {
  const value = candidate(); assert.equal(value.protocol.progress.length, 38);
  assert.equal(value.protocol.events, 56); assert.equal(diagnosticsComplete(value.protocol), true);
  assert.equal(candidateEligible(value), true);
});
test('ACK without fsync, duplicate ACK and order violations fail closed', () => {
  const row = { v: 1, channel: 'progress', seq: 1, stage: 'PREFLIGHT_HASH', transition: 'ENTER', elapsedMs: 0 };
  const first = protocolEvent(createProtocol(), row, messageBytes(row));
  assert.equal(acknowledge(first, 'progress', 1, false).failure, 'ACK_INVALID');
  assert.equal(acknowledge(acknowledge(first, 'progress', 1, true), 'progress', 1, true).failure, 'ACK_INVALID');
  assert.equal(protocolEvent(createProtocol(), { ...row, seq: 2 }, 100).failure, 'IPC_ORDER_INVALID');
});
test('bounded diagnostic schema, aggregate overflow and terminal reservation', () => {
  const row = { v: 1, channel: 'diagnostic', seq: 1, kind: 'ACK_CONSUMED', stage: 'EGRESS_CANARY', elapsedMs: 0,
    code: 'NONE', state: 'OBSERVED', oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' };
  assert.equal(protocolEvent(createProtocol(), { ...row, secret: 'forbidden' }, 200).failure, 'IPC_SCHEMA_INVALID');
  assert.equal(protocolEvent(createProtocol(), row, 513).failure, 'IPC_OVERFLOW');
  const full = { ...createProtocol(), events: 60 };
  assert.equal(protocolEvent(full, row, 100).failure, 'IPC_TERMINAL_RESERVE');
  assert.equal(protocolEvent(full, { ...row, kind: 'TERMINAL' }, 100).failure, null);
  assert.equal(protocolEvent({ ...createProtocol(), totalBytes: 32760 }, row, 100).failure, 'IPC_OVERFLOW');
});
test('failure after ENTER permits cleanup without fake COMPLETE', () => {
  const row = { v: 1, channel: 'progress', seq: 1, stage: 'PREFLIGHT_HASH', transition: 'ENTER', elapsedMs: 0 };
  let model = protocolEvent(createProtocol(), row, 100);
  model = protocolEvent(model, { v: 1, channel: 'diagnostic', seq: 1, kind: 'STAGE_FAILED', stage: 'PREFLIGHT_HASH',
    elapsedMs: 1, code: 'ASSERTION', state: 'REJECT', oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' }, 200);
  model = protocolEvent(model, { ...row, stage: 'CLEANUP', seq: 2, elapsedMs: 2 }, 100);
  assert.equal(model.failure, null); assert.equal(model.cleanupEntered, true); assert.equal(model.progress.length, 2);
  assert.equal(candidateEligible({ ...candidate(), protocol: model }), false);
});
test('primary failure survives cleanup error and positive external final checks', () => {
  const result = reconcileFailures('WORKLOAD_TIMEOUT', { operation: 'DISPOSE', code: 'CLEANUP_FAILED' },
    { processGroupStopped: true, runnerTempRootRemoved: true });
  assert.equal(result.primaryFailure, 'WORKLOAD_TIMEOUT'); assert.equal(result.cleanupFailure.operation, 'DISPOSE'); assert.equal(result.status, 'RED');
});
test('RPC and drain whole-call deadlines preserve pending state and observe late outcomes', async () => {
  for (const operation of ['RPC', 'DRAIN']) {
    let fire = () => {}; let resolveOperation: (value: string) => void = () => {};
    const late: unknown[] = []; let aborted = 0;
    const promise = rpcDeadline({ start: () => new Promise<string>(resolve => { resolveOperation = resolve; }),
      now: () => 0, schedule: (callback: () => void) => { fire = callback; return 1; }, cancel: () => {},
      deadlineMs: 5000, abort: () => { aborted++; }, onLate: (value: unknown) => late.push(value) });
    await Promise.resolve(); fire(); const result = await promise;
    assert.equal(result.status, 'DEADLINE', operation); assert.equal(result.pending, true);
    assert.equal(result.cancelled, 'NOT_OBSERVED'); assert.equal(aborted, 1);
    resolveOperation('late'); await Promise.resolve(); await Promise.resolve();
    assert.equal(late.length, 1);
  }
});
test('RPC return and rejection preserve structured outcome', async () => {
  const options = { now: () => 0, schedule: () => 1, cancel: () => {}, deadlineMs: 50, abort: () => {}, onLate: () => {} };
  assert.equal((await rpcDeadline({ ...options, start: async () => 'ok' })).status, 'RETURNED');
  assert.equal((await rpcDeadline({ ...options, start: async () => { throw Error('not persisted'); } })).status, 'REJECTED');
});
test('each missing quiescence dimension prevents acceptance', () => {
  for (const flag of ['disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped']) {
    const state = { ...quiet(), [flag]: false }; assert.equal(lifecycleOutcome(state, true).status, 'RED', flag);
  }
});
test('missing diagnostics, incomplete journal, drift and incomplete commit refuse PASS', () => {
  const valid = candidate();
  assert.equal(committedPass({ ...valid, receiptValid: true, manifestValid: true, commitComplete: true, partialCommit: false }), true);
  assert.equal(candidateEligible({ ...valid, drift: true }), false);
  assert.equal(candidateEligible({ ...valid, protocol: { ...valid.protocol, acks: valid.protocol.acks.slice(1) } }), false);
  assert.equal(candidateEligible({ ...valid, protocol: { ...valid.protocol, progress: valid.protocol.progress.slice(0, 37) } }), false);
  assert.equal(candidateEligible({ ...valid, protocol: { ...valid.protocol, diagnostics: [] } }), false);
  for (const field of ['receiptValid', 'manifestValid', 'commitComplete']) {
    assert.equal(committedPass({ ...valid, receiptValid: true, manifestValid: true, commitComplete: true, partialCommit: false, [field]: false }), false);
  }
  assert.equal(committedPass({ ...valid, receiptValid: true, manifestValid: true, commitComplete: true, partialCommit: true }), false);
});

test('adapter guard rejects every callback class after seal and caps late facts', () => {
  const rejected: unknown[] = []; let active = 7; const guard = createCallbackGuard(7, () => active, (row: unknown) => rejected.push(row));
  assert.equal(guard.accept('exit'), true); active = 8; assert.equal(guard.accept('close'), false);
  active = 7; guard.seal();
  for (const kind of ['error', 'end', 'streamClose', 'disconnect', 'message', 'data', 'deadline', 'fallback']) assert.equal(guard.accept(kind), false);
  assert.equal(rejected.length, 4);
});
test('terminal shutdown flushes, consumes terminal ACK, removes listener then disconnects', async () => {
  const calls: string[] = [];
  const result = await terminalShutdown({ flush: async () => { calls.push('flush'); }, terminalAck: async () => { calls.push('ack'); },
    removeListener: () => calls.push('remove'), disconnect: () => calls.push('disconnect'), now: () => 0,
    schedule: () => 1, cancel: () => {}, deadlineMs: 5 });
  assert.equal(result.status, 'CLOSED'); assert.deepEqual(calls, ['flush', 'ack', 'remove', 'disconnect']);
});
test('pending ACK shutdown is bounded and late completion cannot turn RED into CLOSED', async () => {
  let fire = () => {}; let complete: () => void = () => {}; let clock = 0;
  const resultPromise = terminalShutdown({ flush: () => new Promise<void>(resolve => { complete = resolve; }), terminalAck: async () => {},
    removeListener: () => {}, disconnect: () => {}, now: () => clock, schedule: (callback: () => void) => { fire = callback; return 1; }, cancel: () => {}, deadlineMs: 5 });
  clock = 5; fire(); const result = await resultPromise; complete(); await Promise.resolve();
  assert.equal(result.status, 'RED'); assert.equal(result.disconnected, false);
});
test('interruption is recorded separately and cannot manufacture timeout metadata', () => {
  const state = lifecycleEvent(quiet(), { token: 7, kind: 'interruption', source: 'SIGINT', action: 'TERMINATE_CHILD', elapsedMs: 20 });
  const result = lifecycleOutcome(state, true); assert.equal(result.timedOut, false);
  assert.equal(result.interruptions[0].source, 'SIGINT'); assert.equal(result.failure, 'INTERRUPTED');
});

test('owned materialization is not consumable without owner quiescence and deadline', () => {
  const input = { candidate: true, interrupted: false, elapsedMs: 149999, deadlineMs: 150000, requiredMarker: 'READY',
    completion: { code: 0, signal: null, interruption: null, timedOut: false, quiescent: true, naturalGroupStopped: true, stdout: 'READY', stderr: '' } };
  assert.equal(ownerPassEligible(input), true);
  assert.equal(ownerPassEligible({ ...input, elapsedMs: 150000 }), false);
  assert.equal(ownerPassEligible({ ...input, interrupted: true }), false);
  assert.equal(ownerPassEligible({ ...input, completion: { ...input.completion, timedOut: true } }), false);
  assert.equal(ownerPassEligible({ ...input, completion: { ...input.completion, quiescent: false } }), false);
});
test('adapter accepts output after exit before seal, then rejects late fallback/error', () => {
  const guard = createCallbackGuard(7, () => 7); let state = createLifecycle(7);
  const send = (kind: string, event: Record<string, unknown>) => { if (guard.accept(kind)) state = lifecycleEvent(state, { ...event, token: 7 }); };
  send('error', { kind: 'spawnError' }); assert.equal(lifecycleOutcome(state, false).failure, 'SPAWN_FAILED');
  state = createLifecycle(7); send('exit', { kind: 'exit', code: 0, signal: null });
  send('data', { kind: 'output', channel: 'stdout', bytes: 2 }); assert.equal(state.output.stdout.bytes, 2);
  const frozen = lifecycleOutcome(state, false); guard.seal();
  send('fallback', { kind: 'failure', code: 'IPC_INVALID' }); send('error', { kind: 'spawnError' });
  assert.equal(state.spawnError, false); assert.equal(frozen.exit.value, 0); assert.equal(state.output.stdout.bytes, 2);
});


test('expired RPC budget never starts transport or invents cancellation', async () => {
  let started = false;
  const result = await rpcDeadline({ start: async () => { started = true; }, now: () => 5, deadlineMs: 5,
    schedule: () => 1, cancel: () => {}, abort: () => {}, onLate: () => {} });
  assert.equal(started, false); assert.equal(result.status, 'DEADLINE'); assert.equal(result.pending, false);
  assert.equal(result.cancelled, 'NOT_APPLICABLE');
});
test('failed terminal ACK releases the IPC listener and channel once', async () => {
  const calls: string[] = [];
  const result = await terminalShutdown({ flush: async () => {}, terminalAck: async () => { throw Error('ACK_LOST'); },
    removeListener: () => calls.push('remove'), disconnect: () => calls.push('disconnect'), now: () => 0,
    deadlineMs: 5, schedule: () => 1, cancel: () => {} });
  assert.equal(result.status, 'RED'); assert.deepEqual(calls, ['remove', 'disconnect']);
});
test('expired shutdown does not flush or ACK and late flush cannot send after disconnect', async () => {
  let flushCalls = 0, ackCalls = 0, cleanups = 0, fire = () => {}, complete: () => void = () => {};
  const result = await terminalShutdown({ flush: async () => { flushCalls++; }, terminalAck: async () => { ackCalls++; },
    removeListener: () => { cleanups++; }, disconnect: () => {}, now: () => 5, deadlineMs: 5, schedule: () => 1, cancel: () => {} });
  assert.equal(result.status, 'RED'); assert.equal(flushCalls, 0); assert.equal(ackCalls, 0);
  const pending = terminalShutdown({ flush: () => new Promise<void>(resolve => { complete = resolve; }),
    terminalAck: async () => { ackCalls++; }, removeListener: () => { cleanups++; }, disconnect: () => {}, now: () => 0,
    deadlineMs: 5, schedule: (callback: () => void) => { fire = callback; return 1; }, cancel: () => {} });
  fire(); await pending; complete(); await Promise.resolve(); await Promise.resolve();
  assert.equal(ackCalls, 0); assert.equal(cleanups, 2);
});
test('foreign callback token and every unsettled stream dimension refuse acceptance', () => {
  const guard = createCallbackGuard(7, () => 7);
  assert.equal(guard.accept('exit', 6), false); assert.equal(guard.accept('exit', 7), true);
  const state = createLifecycle(7, 'SHARED_OUTER_GROUP');
  assert.equal(lifecycleOutcome(state, true).status, 'RED');
});


test('drained IPC queue cancels its fallback timer instead of retaining child lifetime', async () => {
  const cancelled: number[] = [];
  assert.equal(await drainQueue({ queue: Promise.resolve(), maximumMs: 5, schedule: () => 7,
    cancel: (timer: number) => cancelled.push(timer) }), true);
  assert.deepEqual(cancelled, [7]);
});
test('pending ACK queue fallback is bounded and late drain does not overwrite false', async () => {
  let fire = () => {}, complete: () => void = () => {};
  const queue = new Promise<void>(resolve => { complete = resolve; });
  const resultPromise = drainQueue({ queue, maximumMs: 5, schedule: (callback: () => void) => { fire = callback; return 7; }, cancel: () => {} });
  fire(); const result = await resultPromise; complete(); await Promise.resolve();
  assert.equal(result, false);
});


test('Architect and QA approvals accept only their exact stage and frozen source', () => {
  const sourceFreezeSha256 = 'a'.repeat(64);
  for (const [role, verdict] of [['Architect', 'APPROVED_FOR_QA_VALIDATION'], ['QA', 'APPROVED_STATIC_PREPARATION']]) {
    const review = { verdict, reviewerRole: role, sourceFreezeSha256, executionAuthorized: false };
    assert.equal(reviewApprovalMatches({ review, role, sourceFreezeSha256 }), true, role);
    assert.equal(reviewApprovalMatches({ review, role, sourceFreezeSha256: 'b'.repeat(64) }), false);
    assert.equal(reviewApprovalMatches({ review: { ...review, executionAuthorized: true }, role, sourceFreezeSha256 }), false);
    assert.equal(reviewApprovalMatches({ review: { ...review, reviewerRole: role === 'Architect' ? 'QA' : 'Architect' }, role, sourceFreezeSha256 }), false);
  }
});
test('NEEDS_WORK, swapped stage verdicts and unknown roles fail closed', () => {
  const sourceFreezeSha256 = 'a'.repeat(64);
  for (const [role, swappedVerdict] of [['Architect', 'APPROVED_STATIC_PREPARATION'], ['QA', 'APPROVED_FOR_QA_VALIDATION']]) {
    for (const verdict of ['NEEDS_WORK', swappedVerdict, 'APPROVED', '']) {
      assert.equal(reviewApprovalMatches({ role, sourceFreezeSha256,
        review: { verdict, reviewerRole: role, sourceFreezeSha256, executionAuthorized: false } }), false, `${role}:${verdict}`);
    }
  }
  assert.equal(reviewApprovalMatches({ role: 'Other', sourceFreezeSha256, review: null }), false);
  assert.equal(reviewApprovalMatches({ role: 'Architect', sourceFreezeSha256, review: null }), false);
});
