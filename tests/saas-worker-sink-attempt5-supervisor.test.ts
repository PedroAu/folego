import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
// Only pure data models and injected synthetic adapters are imported.
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import { BUDGETS, CAPS, STAGES, createProtocol, protocolEvent, acknowledge, encodeFrame, replayJournal, diagnosticsComplete, createResourceCleanup, resourceCleanupEvent, cleanupSummary, createEvidence, readEvidence, validateArtifactManifest, verifyArtifactBytes, reviewApprovalMatches, createLifecycle, lifecycleEvent, lifecycleOutcome, createCallbackGuard, availablePhaseMs, publishBootFailure, persistAndAcknowledge, ownerPassEligible, candidateEligible, committedPass, terminalShutdown, rpcDeadline } from '../qa/saas-01-worker-sink-checkpoint/attempt5-supervisor.mjs';
// @ts-expect-error Approved, unchanged bootstrap dependency.
import { createBootState, bootTransition, makeBootFailureDiagnostic } from '../qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs';
const stateFailed = () => bootTransition(bootTransition(createBootState(), { kind: 'ENTER', suboperation: 'BOOT_READY' }),
  { kind: 'FAIL', suboperation: 'BOOT_READY', classification: { category: 'UNKNOWN', site: 'UNKNOWN' } });
const cleanup = () => ({ dispose: { attempted: true, outcome: 'succeeded' }, remove: { attempted: true, outcome: 'succeeded' },
  pendingOperations: 0, lateResults: 0, closed: true, disposed: true, removed: true, failure: null });
type Frame = { v: number; channel: string; seq: number; stage: string; elapsedMs: number; [key: string]: unknown };
function trace() {
  let progress = 0, diagnostic = 0, elapsedMs = 0;
  const frames: Frame[] = [];
  const d = (stage: string, kind: string, oracle = 0, extra = {}) => frames.push({ v: 5, channel: 'diagnostic', seq: ++diagnostic, kind, stage,
    elapsedMs: elapsedMs++, code: 'NONE', state: 'OBSERVED', oracle, operation: kind === 'CLEANUP_OPERATION' ? 'DISPOSE_AND_REMOVE' : 'NONE',
    deadlineMs: 0, origin: 'NONE', action: 'NONE', ...extra });
  for (const stage of STAGES as string[]) {
    frames.push({ v: 5, channel: 'progress', seq: ++progress, stage, transition: 'ENTER', elapsedMs: elapsedMs++ });
    if (stage === 'PREFLIGHT_HASH') d(stage, 'ACK_CONSUMED');
    if (stage === 'EGRESS_CANARY') for (const kind of ['EGRESS_REQUEST_ENTER', 'EGRESS_CALLBACK_ENTER', 'EGRESS_CALLBACK_RETURN', 'FETCH_RETURN', 'DRAIN_ENTER', 'DRAIN_RETURN']) d(stage, kind);
    if (/^SINK_/.test(stage)) d(stage, 'ORACLE', Number(stage.slice(5, 7)));
    if (stage === 'CLEANUP') d(stage, 'CLEANUP_OPERATION', 0, { cleanup: cleanup() });
    frames.push({ v: 5, channel: 'progress', seq: ++progress, stage, transition: 'COMPLETE', elapsedMs: elapsedMs++ });
  }
  d('RESULT_WRITE', 'TERMINAL');
  for (const [channel, kinds] of [['control', ['FINALIZATION_ENTER', 'VALIDATE', 'COMMIT']], ['owner', ['COORDINATOR_STOPPED', 'COMPLETION', 'TERMINAL']]] as const) {
    kinds.forEach((kind, index) => frames.push({ v: 5, attemptId: 'attempt-5', channel, seq: index + 1, kind, stage: 'FINALIZATION', elapsedMs: elapsedMs++, code: 'NONE' }));
  }
  return frames;
}
function accept(frames: Frame[], ack = true) {
  let protocol = createProtocol();
  for (const frame of frames) {
    protocol = protocolEvent(protocol, encodeFrame(frame));
    if (ack && ['progress', 'diagnostic'].includes(frame.channel)) protocol = acknowledge(protocol,
      { v: 5, attemptId: 'attempt-5', channel: 'ack', targetChannel: frame.channel, seq: frame.seq }, true);
  }
  return protocol;
}
function failureTrace(stage = 'BOOT_DB') {
  const nominal = trace(), cut = nominal.findIndex(row => row.channel === 'progress' && row.stage === stage && row.transition === 'ENTER');
  const frames = nominal.slice(0, cut + 1);
  let elapsedMs = frames.at(-1)!.elapsedMs + 1;
  let seq = frames.filter(row => row.channel === 'diagnostic').length;
  frames.push(stage === 'BOOT_DB' ? makeBootFailureDiagnostic(stateFailed(), ++seq, elapsedMs++) : {
    v: 5, channel: 'diagnostic', seq: ++seq, kind: 'STAGE_FAILED', stage, elapsedMs: elapsedMs++, code: 'UNKNOWN', state: 'REJECT',
    oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' });
  let pseq = frames.filter(row => row.channel === 'progress').length;
  if (stage !== 'RESULT_WRITE') {
    frames.push({ v: 5, channel: 'progress', seq: ++pseq, stage: 'CLEANUP', transition: 'ENTER', elapsedMs: elapsedMs++ });
    frames.push({ v: 5, channel: 'diagnostic', seq: ++seq, kind: 'CLEANUP_OPERATION', stage: 'CLEANUP', elapsedMs: elapsedMs++,
      code: 'NONE', state: 'OBSERVED', oracle: 0, operation: 'DISPOSE_AND_REMOVE', deadlineMs: 0, origin: 'NONE', action: 'NONE', cleanup: cleanup() });
    frames.push({ v: 5, channel: 'progress', seq: ++pseq, stage: 'CLEANUP', transition: 'COMPLETE', elapsedMs: elapsedMs++ });
    frames.push({ v: 5, channel: 'progress', seq: ++pseq, stage: 'RESULT_WRITE', transition: 'ENTER', elapsedMs: elapsedMs++ });
  }
  frames.push({ v: 5, channel: 'progress', seq: ++pseq, stage: 'RESULT_WRITE', transition: 'COMPLETE', elapsedMs: elapsedMs++ });
  frames.push({ v: 5, channel: 'diagnostic', seq: ++seq, kind: 'TERMINAL', stage: 'RESULT_WRITE', elapsedMs: elapsedMs++,
    code: 'UNKNOWN', state: 'OBSERVED', oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' });
  for (const frame of nominal.filter(row => ['control', 'owner'].includes(row.channel))) frames.push({ ...frame, elapsedMs: elapsedMs++ });
  return frames;
}

test('nominal serialized ledger is exactly 38 progress + 18 diagnostic + 3 local + 3 owner, with newline bytes', () => {
  const frames = trace(), protocol = accept(frames);
  assert.equal(protocol.failure, null); assert.equal(protocol.ledger.events, 62);
  assert.equal(protocol.progress.length, 38); assert.equal(protocol.diagnostics.length, 18);
  assert.equal(protocol.ledger.totalBytes, frames.reduce((sum, frame) => sum + Buffer.byteLength(encodeFrame(frame)) + 1, 0));
  assert.equal(protocol.ledger.reservations.length, 0);
  assert.equal(diagnosticsComplete(protocol), true);
  const replay = replayJournal(frames.map(encodeFrame).join('\n') + '\n', protocol.acks);
  assert.deepEqual(replay.stageFailure, protocol.stageFailure); assert.equal(replay.failure, null);
  assert.equal(replay.ledger.totalBytes, protocol.ledger.totalBytes);
});

for (const stage of ['BOOT_DB', 'FINAL_VALIDATE', 'RESULT_WRITE']) {
  test(`failure at ${stage} retains primary context across serialized readers and does not consume a second failure slot`, () => {
    const frames = failureTrace(stage), protocol = accept(frames);
    assert.equal(protocol.failure, null); assert.equal(protocol.stageFailure.stage, stage);
    assert.equal(protocol.diagnostics.filter((row: Frame) => row.kind === 'STAGE_FAILED').length, 1);
    assert.equal(diagnosticsComplete(protocol), false);
    const replay = replayJournal(frames.map(encodeFrame).join('\n') + '\n', protocol.acks);
    for (const kind of ['CANDIDATE_FAILURE', 'SUPERVISION', 'TERMINAL', 'RECEIPT']) {
      const encoded = JSON.stringify(createEvidence(kind, replay, 'NONE', 'NOT_CHECKED'));
      const evidence = readEvidence(encoded, kind);
      assert.deepEqual(evidence.primaryStageFailure, protocol.stageFailure);
      assert.equal(evidence.drift, 'NOT_CHECKED');
      assert.equal(evidence.primaryDurable, true);
    }
    if (stage === 'BOOT_DB') assert.equal(protocol.stageFailure.boot.suboperation, 'BOOT_READY');
  });
}

test('v1, duplicate JSON keys, hidden/accessor metadata and boot on ordinary frames are rejected', () => {
  const first = trace()[0];
  for (const raw of [JSON.stringify({ ...first, v: 1 }), '{"v":5,"v":1}',
    JSON.stringify({ ...first, boot: {} }), JSON.stringify({ ...first, token: 'secret' })]) {
    const result = protocolEvent(createProtocol(), raw);
    assert.notEqual(result.failure, null); assert.equal(result.ledger.events, 1);
  }
  let reads = 0;
  assert.throws(() => encodeFrame(Object.defineProperty(first, 'message', { get() { reads++; return 'secret'; } })), /ATTEMPT5_/);
  assert.equal(reads, 0);
});

test('ingress floods, resends and max-size frames debit the same bounded ledger before rejection', () => {
  let protocol = createProtocol();
  for (let index = 0; index < 65; index++) protocol = protocolEvent(protocol, 'x'.repeat(512));
  assert.equal(protocol.ledger.events, 65); assert.equal(protocol.ledger.totalBytes, 32769);
  assert.notEqual(protocol.failure, null);
  const once = protocolEvent(createProtocol(), encodeFrame(trace()[0]));
  const twice = protocolEvent(once, encodeFrame(trace()[0]));
  assert.equal(twice.ledger.events, 2); assert.notEqual(twice.failure, null);
  assert.equal(64 * (512 + 1) > CAPS.totalBytes, true);
});

test('one shared reservation pool protects owner slots and charges actual owner bytes plus newline', () => {
  const frames = trace(), protocol = accept(frames.slice(0, -3));
  assert.equal(protocol.ledger.reservations.length, 3);
  const owner = frames.slice(-3);
  const full = owner.reduce((state, row) => protocolEvent(state, encodeFrame(row)), protocol);
  assert.equal(full.ledger.events, 62); assert.equal(full.ledger.reservations.length, 0);
  assert.equal(full.ledger.totalBytes - protocol.ledger.totalBytes, owner.reduce((sum, row) => sum + Buffer.byteLength(encodeFrame(row)) + 1, 0));
  assert.equal(protocolEvent(protocol, encodeFrame({ ...owner[0], seq: 3 })).failure, 'IPC_ORDER_INVALID');
});

test('ACK is v5, exact, unique and impossible before durable write+fsync; ACK/send failure stays RED', async () => {
  const frame = trace()[0], events: string[] = [];
  const persisted = await persistAndAcknowledge(createProtocol(), encodeFrame(frame), {
    write: async () => { events.push('write'); }, fsync: async () => { events.push('fsync'); },
    sendAck: async () => { events.push('ack'); },
  });
  assert.deepEqual(events, ['write', 'fsync', 'ack']); assert.equal(persisted.acks.length, 1);
  const ack = { v: 5, attemptId: 'attempt-5', channel: 'ack', targetChannel: 'progress', seq: 1 };
  assert.notEqual(acknowledge(protocolEvent(createProtocol(), encodeFrame(frame)), ack, false).failure, null);
  assert.notEqual(acknowledge(persisted, ack, true).failure, null);
  assert.notEqual(acknowledge(createProtocol(), { ...ack, v: 1 }, true).failure, null);
  let ackCalls = 0;
  const failed = await persistAndAcknowledge(createProtocol(), encodeFrame(frame), {
    write: async () => {}, fsync: async () => { throw Error('private fsync'); }, sendAck: async () => { ackCalls++; },
  });
  assert.equal(ackCalls, 0); assert.equal(failed.acks.length, 0); assert.equal(failed.failure, 'IPC_DURABILITY_FAILED');
});

test('cleanup deadlines retain primary failure and bounded summaries, without redundant STAGE_FAILED', () => {
  const frames = failureTrace('FINAL_VALIDATE');
  const summary = frames.find(row => row.kind === 'CLEANUP_OPERATION')!;
  Object.assign(summary, { code: 'CLEANUP_FAILED', deadlineMs: 15000, origin: 'phaseDeadline', action: 'TERMINATE_GROUP',
    cleanup: { ...cleanup(), dispose: { attempted: true, outcome: 'unknown' }, closed: false, disposed: false } });
  const protocol = accept(frames);
  assert.equal(protocol.failure, null); assert.equal(protocol.diagnostics.length, 19);
  assert.equal(protocol.stageFailure.stage, 'FINAL_VALIDATE');
  assert.equal(protocol.diagnostics.find((row: Frame) => row.kind === 'CLEANUP_OPERATION').origin, 'phaseDeadline');
  const terminal = frames.findIndex(row => row.kind === 'TERMINAL');
  frames.splice(terminal, 0, { v: 5, channel: 'diagnostic', seq: (frames[terminal].seq), stage: 'RESULT_WRITE', kind: 'DEADLINE', elapsedMs: frames[terminal].elapsedMs,
    code: 'WORKLOAD_TIMEOUT', state: 'OBSERVED', oracle: 0, operation: 'NONE', deadlineMs: 110000, origin: 'childCutoff', action: 'TERMINATE_GROUP' });
  assert.notEqual(accept(frames, false).failure, null);
});

test('post-RESULT_WRITE completion ordinary events and duplicated cleanup/failure/terminal cannot reopen the protocol', () => {
  const frames = trace(), beforeTerminal = frames.findIndex(row => row.kind === 'TERMINAL');
  const protocol = accept(frames.slice(0, beforeTerminal));
  const ordinary = { v: 5, channel: 'diagnostic', seq: 18, kind: 'FETCH_RETURN', stage: 'RESULT_WRITE', elapsedMs: 100,
    code: 'NONE', state: 'OBSERVED', oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE' };
  assert.notEqual(protocolEvent(protocol, encodeFrame(ordinary)).failure, null);
  const failureRows = failureTrace();
  const failure = accept(failureRows.slice(0, failureRows.findIndex(row => row.kind === 'STAGE_FAILED') + 1), false);
  const primary = failure.stageFailure;
  assert.ok(primary);
  assert.notEqual(protocolEvent(failure, encodeFrame({ ...primary, seq: primary.seq + 1 })).failure, null);
  assert.notEqual(protocolEvent(accept(frames), encodeFrame(frames[beforeTerminal])).failure, null);
});

test('normal cleanup validates absence, single settlement, unknown and late results without false success', () => {
  let state = createResourceCleanup(7, { runtime: true, directory: true });
  state = resourceCleanupEvent(state, { token: 7, operation: 'DISPOSE', kind: 'ATTEMPT' });
  state = resourceCleanupEvent(state, { token: 7, operation: 'DISPOSE', kind: 'SUCCEEDED' });
  state = resourceCleanupEvent(state, { token: 7, operation: 'REMOVE_TEMP', kind: 'ATTEMPT' });
  const invalid = resourceCleanupEvent(state, { token: 7, operation: 'REMOVE_TEMP', kind: 'SUCCEEDED', absent: false });
  assert.notEqual(invalid.failure, null); assert.equal(cleanupSummary(invalid).failure, 'CLEANUP_PROTOCOL_INVALID'); assert.equal(cleanupSummary(invalid).closed, false);
  state = resourceCleanupEvent(state, { token: 7, operation: 'REMOVE_TEMP', kind: 'UNKNOWN' });
  const late = resourceCleanupEvent(state, { token: 7, operation: 'REMOVE_TEMP', kind: 'SUCCEEDED', absent: true });
  assert.equal(late.remove.outcome, 'unknown'); assert.equal(late.lateResults, 1); assert.equal(cleanupSummary(late).failure, 'CLEANUP_LATE_RESULT'); assert.equal(cleanupSummary(late).closed, false);
  const absent = createResourceCleanup(8, { runtime: false, directory: false });
  assert.equal(cleanupSummary(absent).disposed, false); assert.equal(cleanupSummary(absent).closed, false);
  assert.notEqual(resourceCleanupEvent(absent, { token: 7, operation: 'DISPOSE', kind: 'ATTEMPT' }).failure, null);
});

test('boot primary null/undefined is published before pending cleanup; IPC error never replaces it', async () => {
  for (const primaryError of [null, undefined]) {
    const events: string[] = [];
    let release: () => void = () => {};
    const pending = new Promise<void>(resolve => { release = resolve; });
    const running = publishBootFailure({ bootState: stateFailed(), primaryError, seq: 1, elapsedMs: 0,
      persist: async () => { events.push('failure'); throw Error('private IPC'); }, cleanup: async () => { events.push('cleanup'); await pending; } });
    await Promise.resolve(); await Promise.resolve();
    assert.deepEqual(events, ['failure', 'cleanup']); release();
    const result = await running; assert.strictEqual(result.primaryError, primaryError);
    assert.equal(result.primaryStageFailure.boot.suboperation, 'BOOT_READY'); assert.equal(result.ipcDurable, false);
  }
});

test('readers reject old identities, duplicate keys, extra fields, missing boot, bad hashes and empty/duplicate manifests', () => {
  const evidence = createEvidence('TERMINAL', accept(failureTrace()), 'NONE', 'MATCH');
  for (const value of [{ ...evidence, v: 1 }, { ...evidence, attemptId: 'attempt-4' }, { ...evidence, token: 'private' },
    { ...evidence, primaryStageFailure: { ...evidence.primaryStageFailure, boot: undefined } }]) {
    assert.throws(() => readEvidence(JSON.stringify(value), 'TERMINAL'), /ATTEMPT5_/);
  }
  assert.throws(() => readEvidence('{"v":5,"v":1}', 'TERMINAL'), /ATTEMPT5_/);
  const manifest = [{ path: 'terminal.json', bytes: 10, sha256: 'a'.repeat(64) }];
  assert.equal(validateArtifactManifest(manifest, ['terminal.json']), true);
  assert.equal(validateArtifactManifest([], []), false);
  assert.equal(validateArtifactManifest([...manifest, ...manifest], ['terminal.json']), false);
  assert.equal(validateArtifactManifest([{ ...manifest[0], sha256: 'bad' }], ['terminal.json']), false);
});

test('final review predicates require exact roles/freeze/stages and remain non-authorizing', () => {
  for (const [role, verdict] of [['Architect', 'APPROVED_FOR_QA_VALIDATION'], ['QA', 'APPROVED_STATIC_PREPARATION']]) {
    const sourceFreezeSha256 = 'a'.repeat(64), review = { v: 5, attemptId: 'attempt-5', reviewerRole: role, verdict, sourceFreezeSha256, executionAuthorized: false };
    assert.equal(reviewApprovalMatches({ review, role, sourceFreezeSha256 }), true);
    for (const changed of [{ ...review, verdict: 'APPROVED_STATIC_BOOTSTRAP_PREPARATION' }, { ...review, executionAuthorized: true }, { ...review, extra: true }]) {
      assert.equal(reviewApprovalMatches({ review: changed, role, sourceFreezeSha256 }), false);
    }
  }
});

test('lifecycle requires observed natural exit/streams/group; unknown drift, partial receipt and wrong markers prevent PASS', () => {
  let state = createLifecycle(9);
  for (const event of [{ kind: 'spawn', pid: 123 }, { kind: 'exit', code: 0, signal: null },
    ...['disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped'].map(kind => ({ kind }))]) state = lifecycleEvent(state, { ...event, token: 9 });
  assert.equal(lifecycleOutcome(state, true).status, 'READY');
  assert.equal(lifecycleOutcome(createLifecycle(9), true).status, 'RED');
  const value = { candidate: true, completion: { code: 0, signal: null, timedOut: false, interruption: null,
    quiescent: true, naturalGroupStopped: true, stdout: 'SINK_ATTEMPT5_COMPLETE', stderr: '' },
    interrupted: false, elapsedMs: 1, deadlineMs: 2, requiredMarker: 'SINK_ATTEMPT5_COMPLETE' };
  assert.equal(ownerPassEligible(value), true);
  assert.equal(ownerPassEligible({ ...value, completion: { ...value.completion, stdout: 'SINK_ATTEMPT4_COMPLETE' } }), false);
  assert.equal(committedPass({ ...value, drift: 'NOT_CHECKED' }), false);
  assert.equal(committedPass({ ...value, drift: 'MATCH', partialCommit: true }), false);
});

test('callbacks after seal/wrong token are opaque rejected facts and deadlines never reset boot cutoff', () => {
  const rejected: unknown[] = [];
  const guard = createCallbackGuard(1, () => 1, (fact: unknown) => rejected.push(fact));
  assert.equal(guard.accept('message', 1), true); assert.equal(guard.accept('message', 2), false);
  guard.seal(); assert.equal(guard.accept('exit', 1), false); assert.equal(rejected.length, 2);
  assert.equal(JSON.stringify(rejected).includes('token'), false);
  const clocks = { now: 109999, phaseStartedAt: 100000, childStartedAt: 0, globalStartedAt: 0, externalStartedAt: 100000 };
  assert.equal(availablePhaseMs('workload', clocks), 1);
  assert.equal(availablePhaseMs('cleanup', { ...clocks, now: 110000 }), 0);
  assert.equal(availablePhaseMs('externalFinalization', { ...clocks, now: 117000 }), 0);
  assert.equal(BUDGETS.global, 150000); assert.equal(BUDGETS.rpc, 5000);
});

test('an owner observing only FINALIZATION_ENTER records that fact without inventing child progress', () => {
  const frame = { v: 5, attemptId: 'attempt-5', channel: 'control', seq: 1, kind: 'FINALIZATION_ENTER', stage: 'FINALIZATION', elapsedMs: 1, code: 'NONE' };
  const protocol = protocolEvent(createProtocol(), encodeFrame(frame));
  assert.equal(protocol.failure, null); assert.equal(protocol.controls.length, 1);
  assert.equal(protocol.progress.length, 0); assert.equal(protocol.stageFailure, null);
  assert.equal(diagnosticsComplete(protocol), false);
  assert.notEqual(protocolEvent(protocol, encodeFrame(trace()[0])).failure, null);
});

test('a local boot fact without ACK remains explicitly non-durable in every reader', () => {
  const protocol = accept(failureTrace(), false);
  for (const kind of ['CANDIDATE_FAILURE', 'SUPERVISION', 'TERMINAL', 'RECEIPT']) {
    const evidence = readEvidence(JSON.stringify(createEvidence(kind, protocol, 'NONE', 'CHECK_FAILED')), kind);
    assert.equal(evidence.primaryDurable, false); assert.equal(evidence.primaryStageFailure.boot.suboperation, 'BOOT_READY');
  }
});

test('hash/byte verification re-reads all nonempty expected artifacts and rejects mutation after write', () => {
  const text = 'synthetic artifact', file = { path: 'terminal.json', text };
  const manifest = [{ path: file.path, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') }];
  assert.equal(verifyArtifactBytes([file], manifest, [file.path]), true);
  assert.equal(verifyArtifactBytes([{ ...file, text: text + 'changed' }], manifest, [file.path]), false);
  assert.equal(verifyArtifactBytes([], [], []), false);
  assert.equal(reviewApprovalMatches({ role: 'Other', sourceFreezeSha256: 'a'.repeat(64),
    review: { v: 5, attemptId: 'attempt-5', reviewerRole: 'Other', verdict: null, sourceFreezeSha256: 'a'.repeat(64), executionAuthorized: false } }), false);
});

test('a positive candidate still needs all nine oracles, cleanup, full ledger and exact nonempty receipt manifest', () => {
  let lifecycle = createLifecycle(3);
  for (const event of [{ kind: 'spawn', pid: 123 }, { kind: 'exit', code: 0, signal: null },
    ...['disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped'].map(kind => ({ kind }))]) lifecycle = lifecycleEvent(lifecycle, { ...event, token: 3 });
  const candidate = { outcome: lifecycleOutcome(lifecycle, true), protocol: accept(trace()), drift: 'MATCH',
    runtime: { v: 5, status: 'CANDIDATE_READY', attemptId: 'attempt-5', localSyntheticOnly: true, compiledWorkerOnly: true, realData: false,
      runtime: { transport: 'EXPLICIT_ASYNC_WORKER_FETCH', privateEntry403Validated: true, pendingOperations: 0, lateResults: 0 },
      oracles: Array.from({ length: 9 }, (_, index) => ({ id: `SINK-0${index + 1}`, status: 'READY' })),
      controls: { sentinelClasses: ['balance', 'category', 'cookie', 'description', 'email', 'payload', 'snapshot', 'subject', 'token'],
        sentinelsAbsent: true, accountIdentifiersAbsentFromCaptures: true, responseHeadersAndErrorsScanned: true, allowlistValidated: true,
        pseudonymsValidated: true, correlationsValidated: true, metricSemanticsValidated: true, egress: { attempts: 1, denied: 1, canary: 1 } },
      cleanup: cleanup(), budgets: { time: { preflightMaximumMs: 20000, workloadMaximumMs: 90000, cleanupReserveMs: 15000,
        resultWriteReserveMs: 5000, childCutoffMs: 110000, externalFinalizationMs: 20000, runnerMaximumMs: 150000 },
      overflow: { globalMessages: false, globalBytes: false, messageBytes: false } } },
    externalCleanup: { processGroupStopped: true, runnerTempRootRemoved: true },
    receiptValid: true, manifestValid: true, commitComplete: true, partialCommit: false,
    artifactManifest: [{ path: 'terminal.json', bytes: 1, sha256: 'a'.repeat(64) }], expectedArtifactPaths: ['terminal.json'] };
  assert.equal(committedPass(candidate), true);
  for (const drift of ['NOT_CHECKED', 'MISMATCH', 'CHECK_FAILED']) assert.equal(committedPass({ ...candidate, drift }), false);
  assert.equal(committedPass({ ...candidate, artifactManifest: [], expectedArtifactPaths: [] }), false);
  assert.equal(committedPass({ ...candidate, partialCommit: true }), false);
  assert.equal(committedPass({ ...candidate, runtime: { ...candidate.runtime, oracles: candidate.runtime.oracles.slice(1) } }), false);
});

test('shutdown attempts disconnect even if listener cleanup rejects and cannot turn a flush error into success', async () => {
  let disconnects = 0, acks = 0;
  const result = await terminalShutdown({ flush: async () => {}, terminalAck: async () => { acks++; },
    removeListener: () => { throw Error('private listener'); }, disconnect: () => { disconnects++; },
    now: () => 0, schedule: () => 1, cancel: () => {}, deadlineMs: 1 });
  assert.equal(result.status, 'RED'); assert.equal(disconnects, 1); assert.equal(acks, 1);
  const failed = await terminalShutdown({ flush: async () => { throw Error('private flush'); }, terminalAck: async () => { acks++; },
    removeListener: () => {}, disconnect: () => { disconnects++; }, now: () => 0, schedule: () => 1, cancel: () => {}, deadlineMs: 1 });
  assert.equal(failed.status, 'RED'); assert.equal(acks, 1); assert.equal(disconnects, 2);
});

test('deadline observes pending/abort-requested, retains late resolution and never claims cancellation', async () => {
  let fire: () => void = () => {}, resolveOperation: (value: string) => void = () => {}, late = 0;
  const operation = new Promise<string>(resolve => { resolveOperation = resolve; });
  const result = rpcDeadline({ start: () => operation, now: () => 0, deadlineMs: 5000,
    schedule: (callback: () => void) => { fire = callback; return 1; }, cancel: () => {}, abort: () => {}, onLate: () => { late++; } });
  fire(); const timed = await result;
  assert.equal(timed.pending, true); assert.equal(timed.abortRequested, true); assert.equal(timed.cancelled, 'NOT_OBSERVED');
  resolveOperation('late'); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(late, 1);
});

// QA-A5-PURE-01..03: fixtures are synthetic, with the original positive criteria intact.
function qaCandidate(protocol = accept(trace())) {
  let lifecycle = createLifecycle(31);
  for (const event of [{ kind: 'spawn', pid: 123 }, { kind: 'exit', code: 0, signal: null },
    ...['disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped'].map(kind => ({ kind }))]) lifecycle = lifecycleEvent(lifecycle, { ...event, token: 31 });
  return { outcome: lifecycleOutcome(lifecycle, true), protocol, drift: 'MATCH',
    runtime: { v: 5, status: 'CANDIDATE_READY', attemptId: 'attempt-5', localSyntheticOnly: true, compiledWorkerOnly: true, realData: false,
      runtime: { transport: 'EXPLICIT_ASYNC_WORKER_FETCH', privateEntry403Validated: true, pendingOperations: 0, lateResults: 0 },
      oracles: Array.from({ length: 9 }, (_, index) => ({ id: `SINK-0${index + 1}`, status: 'READY' })),
      controls: { sentinelClasses: ['balance', 'category', 'cookie', 'description', 'email', 'payload', 'snapshot', 'subject', 'token'],
        sentinelsAbsent: true, accountIdentifiersAbsentFromCaptures: true, responseHeadersAndErrorsScanned: true, allowlistValidated: true,
        pseudonymsValidated: true, correlationsValidated: true, metricSemanticsValidated: true, egress: { attempts: 1, denied: 1, canary: 1 } },
      cleanup: cleanup(), budgets: { time: { preflightMaximumMs: 20000, workloadMaximumMs: 90000, cleanupReserveMs: 15000,
        resultWriteReserveMs: 5000, childCutoffMs: 110000, externalFinalizationMs: 20000, runnerMaximumMs: 150000 },
      overflow: { globalMessages: false, globalBytes: false, messageBytes: false } } },
    externalCleanup: { processGroupStopped: true, runnerTempRootRemoved: true },
    receiptValid: true, manifestValid: true, commitComplete: true, partialCommit: false,
    artifactManifest: [{ path: 'terminal.json', bytes: 1, sha256: 'a'.repeat(64) }], expectedArtifactPaths: ['terminal.json'] };
}
const local = (seq: number, kind: string, code = 'NONE', elapsedMs = 1000): Frame => ({ v: 5, attemptId: 'attempt-5', channel: 'control', seq, kind, stage: 'FINALIZATION', elapsedMs, code });
const ownerWitness = (elapsedMs = 1010): Frame[] => ['COORDINATOR_STOPPED', 'COMPLETION', 'TERMINAL'].map((kind, index) => ({
  v: 5, attemptId: 'attempt-5', channel: 'owner', seq: index + 1, kind, stage: 'FINALIZATION', elapsedMs: elapsedMs + index,
  code: kind === 'TERMINAL' ? 'UNKNOWN' : 'NONE',
}));

for (const afterValidate of [false, true]) {
  test(`H1: FAILURE replaces ${afterValidate ? 'COMMIT' : 'VALIDATE/COMMIT'}, retains owner witness and reconciles unused reservations`, () => {
    const child = trace().filter(row => ['progress', 'diagnostic'].includes(row.channel));
    const controls = [local(1, 'FINALIZATION_ENTER')];
    if (afterValidate) controls.push(local(2, 'VALIDATE', 'NONE', 1001));
    controls.push(local(afterValidate ? 3 : 2, 'FAILURE', 'UNKNOWN', 1002));
    const rows = [...child, ...controls, ...ownerWitness()];
    const protocol = accept(rows);
    assert.deepEqual(protocol.controls.map((row: Frame) => row.kind), controls.map(row => row.kind));
    assert.equal(protocol.fatalRejected, false); assert.equal(protocol.failure, 'IPC_FINALIZATION_FAILED');
    assert.equal(protocol.owner.length, 3); assert.equal(protocol.ledger.reservations.length, 0);
    assert.equal(protocol.ledger.events, rows.length);
    assert.equal(protocol.ledger.totalBytes, rows.reduce((sum, row) => sum + Buffer.byteLength(encodeFrame(row)) + 1, 0));
    assert.equal(protocol.ledger.releasedReservations.some((entry: { key: string }) => entry.key === 'control:3'), !afterValidate);
    const replay = replayJournal(rows.map(encodeFrame).join('\n') + '\n', protocol.acks);
    assert.deepEqual(replay.controls, protocol.controls); assert.deepEqual(replay.ledger.releasedReservations, protocol.ledger.releasedReservations);
    assert.equal(committedPass(qaCandidate(replay)), false);
    const aborted = accept([...child, ...controls]);
    const rejected = protocolEvent(aborted, JSON.stringify(local(afterValidate ? 4 : 3, 'COMMIT', 'NONE', 1003)));
    assert.equal(rejected.fatalRejected, true); assert.deepEqual(rejected.controls, aborted.controls);
  });
}

test('H1: owner-only ENTER→FAILURE explicitly releases unobserved child/control reserves without inventing stages', () => {
  const rows = [local(1, 'FINALIZATION_ENTER'), local(2, 'FAILURE', 'UNKNOWN', 1001), ...ownerWitness()];
  const protocol = accept(rows);
  assert.equal(protocol.controls.length, 2); assert.equal(protocol.progress.length, 0); assert.equal(protocol.owner.length, 3);
  assert.equal(protocol.ledger.reservations.length, 0);
  assert.deepEqual(protocol.ledger.releasedReservations.map((entry: { key: string }) => entry.key).sort(), ['cleanup', 'control:3', 'failure', 'terminal']);
  assert.equal(protocol.fatalRejected, false); assert.equal(committedPass(qaCandidate(protocol)), false);
  assert.throws(() => encodeFrame(local(4, 'FAILURE', 'UNKNOWN')), /ATTEMPT5_/);
});

test('H2: isolated failure codes in VALIDATE/COMMIT and every owner kind cannot satisfy protocol/candidate/commit', () => {
  assert.equal(committedPass(qaCandidate()), true);
  for (const [channel, kind, code] of [['control', 'VALIDATE', 'UNKNOWN'], ['control', 'COMMIT', 'UNKNOWN'],
    ['owner', 'COORDINATOR_STOPPED', 'UNKNOWN'], ['owner', 'COMPLETION', 'UNKNOWN'], ['owner', 'TERMINAL', 'CLEANUP_FAILED']]) {
    const rows = trace().map(row => row.channel === channel && row.kind === kind ? { ...row, code } : row);
    const protocol = accept(rows);
    assert.equal(protocol.failure, 'IPC_FINALIZATION_FAILED', `${channel}/${kind}`);
    assert.equal(candidateEligible(qaCandidate(protocol)), false); assert.equal(committedPass(qaCandidate(protocol)), false);
    const replay = replayJournal(rows.map(encodeFrame).join('\n') + '\n', protocol.acks);
    assert.equal(committedPass(qaCandidate(replay)), false);
    const forged = structuredClone(accept(trace()));
    forged[channel === 'control' ? 'controls' : 'owner'].find((row: Frame) => row.kind === kind).code = code;
    assert.equal(committedPass(qaCandidate(forged)), false, 'predicate must inspect final semantics independently');
  }
});

test('H2: exact kind/code matrix accepts only declared facts; NONE cannot encode FAILURE or a fourth control', () => {
  const allCodes = ['NONE', 'ASSERTION', 'RPC_DEADLINE', 'RPC_REJECTED', 'DRAIN_DEADLINE', 'CLEANUP_FAILED', 'WORKLOAD_TIMEOUT',
    'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'ABORT_REQUESTED', 'NOT_CANCELLED', 'UNKNOWN'];
  const matrix: [string, string, string[]][] = [
    ['control', 'FINALIZATION_ENTER', ['NONE']],
    ['control', 'VALIDATE', ['NONE', 'ASSERTION', 'IPC_INVALID', 'UNKNOWN']],
    ['control', 'COMMIT', ['NONE', 'ASSERTION', 'IPC_INVALID', 'CLEANUP_FAILED', 'UNKNOWN']],
    ['control', 'FAILURE', allCodes.filter(code => code !== 'NONE')],
    ['owner', 'COORDINATOR_STOPPED', ['NONE', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'ABORT_REQUESTED', 'UNKNOWN']],
    ['owner', 'COMPLETION', ['NONE', 'ASSERTION', 'CLEANUP_FAILED', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'ABORT_REQUESTED', 'UNKNOWN']],
    ['owner', 'TERMINAL', ['NONE', 'ASSERTION', 'CLEANUP_FAILED', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'ABORT_REQUESTED', 'UNKNOWN']],
  ];
  for (const [channel, kind, allowed] of matrix) for (const code of allCodes) {
    const row = { ...local(kind === 'FAILURE' ? 2 : 1, kind, code), channel };
    if (allowed.includes(code)) assert.doesNotThrow(() => encodeFrame(row), `${channel}/${kind}/${code}`);
    else {
      assert.throws(() => encodeFrame(row), /ATTEMPT5_/, `${channel}/${kind}/${code}`);
      assert.notEqual(protocolEvent(createProtocol(), JSON.stringify(row)).failure, null);
    }
  }
  assert.throws(() => encodeFrame(local(4, 'COMMIT')), /ATTEMPT5_/);
});

test('H2: failed VALIDATE can close with FAILURE, retaining the original boot diagnostic through replay/readers', () => {
  const rows = failureTrace().filter(row => ['progress', 'diagnostic'].includes(row.channel));
  rows.push(local(1, 'FINALIZATION_ENTER'), local(2, 'VALIDATE', 'UNKNOWN', 1001), local(3, 'FAILURE', 'UNKNOWN', 1002), ...ownerWitness());
  const protocol = accept(rows), replay = replayJournal(rows.map(encodeFrame).join('\n') + '\n', protocol.acks);
  assert.equal(protocol.fatalRejected, false); assert.equal(protocol.controls.length, 3); assert.equal(protocol.owner.length, 3);
  assert.equal(replay.stageFailure.boot.suboperation, 'BOOT_READY');
  for (const kind of ['CANDIDATE_FAILURE', 'SUPERVISION', 'TERMINAL', 'RECEIPT']) {
    const evidence = readEvidence(JSON.stringify(createEvidence(kind, replay, 'NONE', 'MATCH')), kind);
    assert.deepEqual(evidence.primaryStageFailure, protocol.stageFailure); assert.equal(evidence.protocolFailure, 'IPC_FINALIZATION_FAILED');
  }
});

test('H3: wrong token, invalid metadata and late callbacks after both successes never project positive cleanup', () => {
  let positive = createResourceCleanup(7, { runtime: true, directory: true });
  for (const event of [{ token: 7, operation: 'DISPOSE', kind: 'ATTEMPT' }, { token: 7, operation: 'DISPOSE', kind: 'SUCCEEDED' },
    { token: 7, operation: 'REMOVE_TEMP', kind: 'ATTEMPT' }, { token: 7, operation: 'REMOVE_TEMP', kind: 'SUCCEEDED', absent: true }]) positive = resourceCleanupEvent(positive, event);
  assert.equal(cleanupSummary(positive).closed, true);
  for (const event of [{ token: 8, operation: 'DISPOSE', kind: 'SUCCEEDED' },
    { token: 7, operation: 'DISPOSE', kind: 'SUCCEEDED', extra: 'private' },
    { token: 7, operation: 'DISPOSE', kind: 'SUCCEEDED' }, { token: 7, operation: 'DISPOSE', kind: 'ATTEMPT' }]) {
    const invalid = resourceCleanupEvent(positive, event);
    assert.notEqual(invalid.failure, null);
    assert.equal(invalid.dispose.outcome, 'succeeded'); assert.equal(invalid.remove.outcome, 'succeeded');
    assert.equal(cleanupSummary(invalid).failure, invalid.failure);
    assert.equal(cleanupSummary(invalid).closed, false);
    assert.deepEqual(cleanupSummary(JSON.parse(JSON.stringify(invalid))), cleanupSummary(invalid));
    const candidate = qaCandidate();
    candidate.runtime.cleanup = { ...cleanup(), ...{ failure: invalid.failure } };
    assert.equal(candidateEligible(candidate), false); assert.equal(committedPass(candidate), false);
    const evidence = readEvidence(JSON.stringify(createEvidence('TERMINAL', accept(failureTrace()), 'CLEANUP_FAILED', 'MATCH')), 'TERMINAL');
    assert.equal(evidence.cleanupFailure, 'CLEANUP_FAILED');
  }
  assert.equal(cleanupSummary(positive).closed, true);
});

test('cleanup schema expansion preserves succeeded facts plus protocol failure in one negative frame and rejects PASS', () => {
  let state = createResourceCleanup(77, { runtime: true, directory: true });
  for (const event of [{ token: 77, operation: 'DISPOSE', kind: 'ATTEMPT' }, { token: 77, operation: 'DISPOSE', kind: 'SUCCEEDED' },
    { token: 77, operation: 'REMOVE_TEMP', kind: 'ATTEMPT' }, { token: 77, operation: 'REMOVE_TEMP', kind: 'SUCCEEDED', absent: true }]) state = resourceCleanupEvent(state, event);
  state = resourceCleanupEvent(state, { token: 78, operation: 'DISPOSE', kind: 'SUCCEEDED' });
  const summary = cleanupSummary(state);
  assert.equal(summary.dispose.outcome, 'succeeded'); assert.equal(summary.remove.outcome, 'succeeded');
  assert.equal(summary.pendingOperations, 0); assert.equal(summary.lateResults, 0);
  assert.equal(summary.failure, 'CLEANUP_PROTOCOL_INVALID'); assert.equal(summary.closed, false);
  const frames = trace(); const index = frames.findIndex(row => row.kind === 'CLEANUP_OPERATION');
  frames[index] = { ...frames[index], code: 'CLEANUP_FAILED', cleanup: summary };
  const protocol = accept(frames);
  assert.equal(protocol.failure, null);
  assert.equal(protocol.diagnostics.filter((row: Frame) => row.kind === 'CLEANUP_OPERATION').length, 1);
  assert.equal(protocol.diagnostics.find((row: Frame) => row.kind === 'CLEANUP_OPERATION').cleanup.failure, 'CLEANUP_PROTOCOL_INVALID');
  const candidate = qaCandidate(protocol); candidate.runtime.cleanup = summary;
  assert.equal(candidateEligible(candidate), false); assert.equal(committedPass(candidate), false);
});

test('cleanup timeout snapshot preserves pending/unknown without claiming cancellation and rejects missing/unknown failure enum', () => {
  let state = createResourceCleanup(9, { runtime: true, directory: true });
  state = resourceCleanupEvent(state, { token: 9, operation: 'DISPOSE', kind: 'ATTEMPT' });
  const summary = cleanupSummary({ ...state, failure: 'CLEANUP_TIMEOUT' });
  assert.equal(summary.pendingOperations, 1); assert.equal(summary.dispose.outcome, 'attempted');
  assert.equal(summary.remove.outcome, 'unknown'); assert.equal(summary.failure, 'CLEANUP_TIMEOUT'); assert.equal(summary.closed, false);
  assert.throws(() => cleanupSummary({ ...state, failure: 'private failure' }), /ATTEMPT5_CLEANUP_INVALID/);
  const rows = trace(), index = rows.findIndex(row => row.kind === 'CLEANUP_OPERATION');
  assert.throws(() => encodeFrame({ ...rows[index], cleanup: { ...cleanup(), failure: undefined } }), /ATTEMPT5_/);
});
