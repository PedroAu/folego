// Pure model: no I/O, process access, timers or project/runtime imports at module load.
export const BUDGETS = Object.freeze({ preflight: 20_000, workload: 90_000, cleanup: 15_000,
  resultWrite: 5_000, childCutoff: 110_000, externalFinalization: 20_000, global: 150_000 });
export const CAPS = Object.freeze({ events: 64, eventBytes: 512, totalBytes: 32 * 1024,
  successProgress: 38, successDiagnostics: 19, terminalReserve: 4, ownerFrames: 3, outputBytes: 1024, outputChunks: 8 });
export const STAGES = Object.freeze(['PREFLIGHT_HASH', 'BOOT_COPY', 'BOOT_CONFIG', 'BOOT_MINIFLARE',
  'BOOT_DB', 'BOOT_MIGRATE', 'SINK_01_CANARY', 'EGRESS_CANARY', 'SINK_02', 'SINK_03',
  'SINK_04', 'SINK_05', 'SINK_06', 'SINK_07', 'SINK_08', 'SINK_09', 'FINAL_VALIDATE', 'CLEANUP', 'RESULT_WRITE']);
export const DIAGNOSTICS = Object.freeze(['ACK_CONSUMED', 'EGRESS_REQUEST_ENTER', 'EGRESS_CALLBACK_ENTER',
  'EGRESS_CALLBACK_RETURN', 'FETCH_RETURN', 'FETCH_REJECT', 'DRAIN_ENTER', 'DRAIN_RETURN',
  'ORACLE', 'STAGE_FAILED', 'CLEANUP_OPERATION', 'DEADLINE', 'TERMINAL']);
const CODES = new Set(['NONE', 'ASSERTION', 'RPC_DEADLINE', 'RPC_REJECTED', 'DRAIN_DEADLINE',
  'CLEANUP_FAILED', 'WORKLOAD_TIMEOUT', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'IPC_INVALID',
  'ABORT_REQUESTED', 'NOT_CANCELLED', 'UNKNOWN']);
const STATES = new Set(['ENTER', 'RETURN', 'REJECT', 'OBSERVED', 'NOT_OBSERVED', 'NOT_APPLICABLE']);
const SIGNALS = new Set(['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'SIGHUP', 'SIGPIPE']);
const phases = new Set(['PREFLIGHT_HASH', ...STAGES, 'FINALIZATION']);
const observation = (state = 'NOT_OBSERVED', value = null) => ({ state, value });
const integer = value => Number.isSafeInteger(value) && value >= 0;
const bytes = value => new TextEncoder().encode(value).byteLength;
const exact = (object, keys) => object && typeof object === 'object' && !Array.isArray(object)
  && Object.keys(object).sort().join(',') === [...keys].sort().join(',');

export function createLifecycle(token, scope = 'PROCESS_GROUP') {
  return { token, scope, directChildStopped: false, interruptions: [], pid: observation(), exit: observation(), signal: observation(), spawnError: false,
    disconnected: false, stdoutEnd: false, stdoutClose: false, stderrEnd: false, stderrClose: false,
    queueDrained: false, groupStopped: false, timeouts: [], termination: [], primaryFailure: null,
    validationFailures: [], lateChildEvents: 0,
    output: { stdout: { bytes: 0, chunks: 0 }, stderr: { bytes: 0, chunks: 0 } } };
}

export function lifecycleEvent(prior, event) {
  const next = structuredClone(prior);
  if (event.token !== next.token) {
    next.lateChildEvents += 1; next.validationFailures.push('LATE_CHILD_EVENT'); return next;
  }
  const fail = code => { next.primaryFailure ??= code; };
  if (event.kind === 'spawn') {
    if (!integer(event.pid) || !event.pid) fail('SPAWN_INVALID');
    else next.pid = observation('OBSERVED', event.pid);
  } else if (event.kind === 'spawnError') { next.spawnError = true; fail('SPAWN_FAILED'); }
  else if (event.kind === 'exit') {
    if (event.code !== null && (!Number.isSafeInteger(event.code) || event.code < 0 || event.code > 255)) fail('EXIT_INVALID');
    if (event.signal !== null && !SIGNALS.has(event.signal)) fail('SIGNAL_INVALID');
    next.exit = observation('OBSERVED', event.code); next.signal = observation('OBSERVED', event.signal);
    if (event.signal !== null) fail('CHILD_SIGNAL');
    else if (event.code !== 0) fail('CHILD_EXIT');
  } else if (event.kind === 'output') {
    if (!['stdout', 'stderr'].includes(event.channel) || !integer(event.bytes)) fail('OUTPUT_INVALID');
    else {
      const output = next.output[event.channel]; output.bytes += event.bytes; output.chunks += 1;
      if (output.bytes > CAPS.outputBytes || output.chunks > CAPS.outputChunks) fail('OUTPUT_OVERFLOW');
    }
  } else if (event.kind === 'timeout') {
    if (!['phaseDeadline', 'childCutoff', 'globalDeadline', 'rpcDeadline'].includes(event.origin)
      || !phases.has(event.phase) || !integer(event.elapsedMs) || !integer(event.deadlineMs)
      || !['TERMINATE_GROUP', 'TERMINATE_CHILD', 'ABORT_REQUESTED'].includes(event.action)) fail('TIMEOUT_METADATA_INVALID');
    else {
      next.timeouts.push({ origin: event.origin, phase: event.phase, elapsedMs: event.elapsedMs,
        deadlineMs: event.deadlineMs, action: event.action });
      fail(event.origin === 'globalDeadline' ? 'RUNNER_TIMEOUT'
        : event.origin === 'childCutoff' ? 'CHILD_TIMEOUT' : 'PHASE_TIMEOUT');
    }
  } else if (event.kind === 'interruption') {
    if (!['SIGINT', 'SIGTERM'].includes(event.source) || event.action !== 'TERMINATE_CHILD') fail('INTERRUPTION_INVALID');
    else { next.interruptions.push({ source: event.source, action: event.action, elapsedMs: event.elapsedMs }); fail('INTERRUPTED'); }
  } else if (event.kind === 'directChildStopped') next.directChildStopped = true;
  else if (event.kind === 'termination') {
    if (!SIGNALS.has(event.signal) || !STATES.has(event.state)) fail('TERMINATION_INVALID');
    else next.termination.push({ signal: event.signal, state: event.state });
  } else if (event.kind === 'failure') fail(event.code === 'IPC_INVALID' ? 'IPC_INVALID' : 'VALIDATION_FAILED');
  else if (['disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped'].includes(event.kind)) next[event.kind] = true;
  else fail('LIFECYCLE_EVENT_INVALID');
  return next;
}

export function lifecycleOutcome(state, outputValid = false) {
  const quiescent = state.exit.state === 'OBSERVED' && state.disconnected && state.stdoutEnd
    && state.stdoutClose && state.stderrEnd && state.stderrClose && state.queueDrained
    && (state.scope === 'SHARED_OUTER_GROUP' ? state.directChildStopped : state.groupStopped);
  const failure = state.primaryFailure ?? (state.validationFailures.length ? 'VALIDATION_FAILED'
    : !quiescent ? 'QUIESCENCE_UNCONFIRMED' : !outputValid ? 'OUTPUT_INVALID' : null);
  return { status: failure ? 'RED' : 'READY', ...structuredClone(state), timedOut: state.timeouts.length > 0,
    quiescent, outputValid, failure };
}

export function createProtocol() {
  return { progress: [], diagnostics: [], events: 0, totalBytes: 0, acks: [], failure: null,
    stageFailure: null, cleanupEntered: false, lastElapsedMs: 0 };
}

// Persistence and ACK are injected by the owner. A row is accepted here before it is fsynced;
// only acknowledge() after successful fsync may make it ACK-eligible.
export function protocolEvent(prior, value, encodedBytes) {
  const next = structuredClone(prior);
  const reject = code => { next.failure ??= code; return next; };
  if (!integer(encodedBytes) || encodedBytes > CAPS.eventBytes
    || next.events + 1 > CAPS.events || next.totalBytes + encodedBytes + 1 > CAPS.totalBytes) return reject('IPC_OVERFLOW');
  const diagnostic = value?.channel === 'diagnostic';
  const required = diagnostic ? ['v', 'channel', 'seq', 'kind', 'stage', 'elapsedMs', 'code', 'state', 'oracle', 'operation', 'deadlineMs', 'origin', 'action']
    : ['v', 'channel', 'seq', 'stage', 'transition', 'elapsedMs'];
  if (!exact(value, required) || value.v !== 1 || !STAGES.includes(value.stage)
    || !integer(value.elapsedMs) || value.elapsedMs < next.lastElapsedMs) return reject('IPC_SCHEMA_INVALID');
  if (diagnostic) {
    if (value.seq !== next.diagnostics.length + 1 || !DIAGNOSTICS.includes(value.kind)
      || !CODES.has(value.code) || !STATES.has(value.state) || !integer(value.oracle) || value.oracle > 9
      || !['NONE', 'DISPOSE_AND_REMOVE'].includes(value.operation) || !integer(value.deadlineMs)
      || !['NONE', 'rpcDeadline', 'childCutoff'].includes(value.origin) || !['NONE', 'ABORT_REQUESTED', 'TERMINATE_GROUP'].includes(value.action)) return reject('IPC_DIAGNOSTIC_INVALID');
    const reserved = ['STAGE_FAILED', 'DEADLINE', 'CLEANUP_OPERATION', 'TERMINAL'].includes(value.kind);
    if (!reserved && next.diagnostics.length >= CAPS.successDiagnostics) return reject('IPC_DIAGNOSTIC_OVERFLOW');
    if (!reserved && next.events >= CAPS.events - CAPS.terminalReserve - CAPS.ownerFrames) return reject('IPC_TERMINAL_RESERVE');
    if (value.kind === 'STAGE_FAILED') next.stageFailure ??= { stage: value.stage, code: value.code };
    next.diagnostics.push(value);
  } else {
    if (value.channel !== 'progress' || value.seq !== next.progress.length + 1
      || !['ENTER', 'COMPLETE'].includes(value.transition)) return reject('IPC_ORDER_INVALID');
    const expectedIndex = Math.floor(next.progress.length / 2);
    const expectedTransition = next.progress.length % 2 ? 'COMPLETE' : 'ENTER';
    const cleanupAfterFailure = next.stageFailure && value.stage === 'CLEANUP'
      && value.transition === 'ENTER' && !next.cleanupEntered;
    const cleanupComplete = next.stageFailure && next.cleanupEntered && value.stage === 'CLEANUP'
      && value.transition === 'COMPLETE' && next.progress.at(-1)?.transition === 'ENTER';
    if (!cleanupAfterFailure && !cleanupComplete
      && (STAGES[expectedIndex] !== value.stage || value.transition !== expectedTransition)) return reject('IPC_ORDER_INVALID');
    if (value.stage === 'CLEANUP') next.cleanupEntered = true;
    next.progress.push(value);
  }
  next.events += 1; next.totalBytes += encodedBytes + 1; next.lastElapsedMs = value.elapsedMs;
  return next;
}

export function acknowledge(prior, channel, seq, durable) {
  const next = structuredClone(prior), rows = channel === 'progress' ? next.progress : next.diagnostics;
  const key = `${channel}:${seq}`;
  if (!durable || !['progress', 'diagnostic'].includes(channel) || !rows.some(row => row.seq === seq)
    || next.acks.includes(key)) next.failure ??= 'ACK_INVALID';
  else next.acks.push(key);
  return next;
}

export function diagnosticsComplete(protocol) {
  const kinds = protocol.diagnostics.map(row => row.kind);
  const once = ['ACK_CONSUMED', 'EGRESS_REQUEST_ENTER', 'EGRESS_CALLBACK_ENTER', 'EGRESS_CALLBACK_RETURN',
    'FETCH_RETURN', 'DRAIN_ENTER', 'DRAIN_RETURN', 'CLEANUP_OPERATION', 'TERMINAL'];
  return protocol.diagnostics.every(row => row.code === 'NONE' && row.state === 'OBSERVED' && row.deadlineMs === 0 && row.origin === 'NONE' && row.action === 'NONE')
    && once.every(kind => kinds.filter(value => value === kind).length === 1)
    && protocol.diagnostics.some(row => row.kind === 'CLEANUP_OPERATION' && row.operation === 'DISPOSE_AND_REMOVE')
    && protocol.diagnostics.filter(row => row.kind === 'ORACLE').every(row => row.stage === (row.oracle === 1 ? 'SINK_01_CANARY' : `SINK_0${row.oracle}`))
    && protocol.diagnostics.filter(row => row.kind === 'ORACLE').map(row => row.oracle).sort((a, b) => a - b).join(',') === '1,2,3,4,5,6,7,8,9'
    && !kinds.some(kind => ['FETCH_REJECT', 'STAGE_FAILED', 'DEADLINE'].includes(kind));
}

export function reconcileFailures(primary, cleanup, checks) {
  return { primaryFailure: primary ?? null, cleanupFailure: cleanup ?? null,
    externalChecks: structuredClone(checks), status: primary || cleanup ? 'RED' : 'READY' };
}

export function candidateEligible({ outcome, protocol, runtime, externalCleanup, drift }) {
  const requiredControls = ['sentinelsAbsent', 'accountIdentifiersAbsentFromCaptures', 'responseHeadersAndErrorsScanned',
    'allowlistValidated', 'pseudonymsValidated', 'correlationsValidated', 'metricSemanticsValidated'];
  return outcome?.status === 'READY' && outcome.quiescent === true && outcome.timedOut === false
    && !protocol.failure && !protocol.stageFailure && protocol.progress.length === CAPS.successProgress
    && protocol.acks.length === protocol.events && diagnosticsComplete(protocol)
    && runtime?.status === 'CANDIDATE_READY' && runtime.attemptId === 'attempt-4'
    && runtime.localSyntheticOnly === true && runtime.compiledWorkerOnly === true && runtime.realData === false
    && runtime.runtime?.transport === 'EXPLICIT_ASYNC_WORKER_FETCH' && runtime.runtime.privateEntry403Validated === true
    && runtime.runtime.pendingOperations === 0 && runtime.runtime.lateResults === 0
    && runtime.oracles?.map(item => item.id).sort().join(',') === 'SINK-01,SINK-02,SINK-03,SINK-04,SINK-05,SINK-06,SINK-07,SINK-08,SINK-09'
    && runtime.oracles.every(item => item.status === 'READY')
    && [...(runtime.controls?.sentinelClasses ?? [])].sort().join(',') === 'balance,category,cookie,description,email,payload,snapshot,subject,token'
    && runtime.budgets?.time?.preflightMaximumMs === BUDGETS.preflight && runtime.budgets.time.workloadMaximumMs === BUDGETS.workload
    && runtime.budgets.time.cleanupReserveMs === BUDGETS.cleanup && runtime.budgets.time.resultWriteReserveMs === BUDGETS.resultWrite
    && runtime.budgets.time.childCutoffMs === BUDGETS.childCutoff && runtime.budgets.time.externalFinalizationMs === BUDGETS.externalFinalization
    && runtime.budgets.time.runnerMaximumMs === BUDGETS.global
    && requiredControls.every(key => runtime.controls[key] === true)
    && runtime.controls.egress?.attempts === 1 && runtime.controls.egress.denied === 1 && runtime.controls.egress.canary === 1
    && runtime.cleanup?.closed === true && runtime.cleanup.disposed === true && runtime.cleanup.removed === true
    && runtime.budgets?.overflow?.globalMessages === false && runtime.budgets.overflow.globalBytes === false
    && runtime.budgets.overflow.messageBytes === false
    && (outcome.scope === 'SHARED_OUTER_GROUP'
      ? externalCleanup?.outerGroupRequired === true && externalCleanup.directChildrenStopped === true
      : externalCleanup?.processGroupStopped === true)
    && externalCleanup.runnerTempRootRemoved === true && drift === false;
}

export function committedPass(input) {
  return candidateEligible(input) && input.receiptValid === true && input.manifestValid === true
    && input.commitComplete === true && input.partialCommit === false;
}

// start MUST already use an explicitly asynchronous transport. Timeout is an observation,
// never a claim of cancellation/quiescence. Late resolution remains observed by onLate.
export async function rpcDeadline({ start, now, schedule, cancel, deadlineMs, abort, onLate }) {
  let timer, settled = false, timedOut = false;
  const started = now();
  if (started >= deadlineMs) return { status: 'DEADLINE', value: null, pending: false, timedOut: true,
    abortRequested: false, cancelled: 'NOT_APPLICABLE', origin: 'rpcDeadline', elapsedMs: 0, deadlineMs };
  const operation = Promise.resolve().then(start);
  const result = await new Promise(resolve => {
    const finish = value => { if (!settled) { settled = true; resolve(value); } else onLate(value); };
    operation.then(value => finish({ status: 'RETURNED', value, pending: false, timedOut: false }),
      () => finish({ status: 'REJECTED', value: null, pending: false, timedOut: false }));
    timer = schedule(() => {
      if (settled) return;
      timedOut = true;
      let abortRequested = false;
      try { abort(); abortRequested = true; } catch { /* No arbitrary exception retained. */ }
      finish({ status: 'DEADLINE', value: null, pending: true, timedOut: true, abortRequested,
        cancelled: 'NOT_OBSERVED', origin: 'rpcDeadline', elapsedMs: now() - started, deadlineMs });
    }, Math.max(0, deadlineMs - now()));
  });
  if (!timedOut) cancel(timer);
  return result;
}

export function messageBytes(value) { return bytes(JSON.stringify(value)); }

// Central adapter guard covers every process/stream/IPC/timer callback. Rejections are
// bounded opaque facts in a separate guard; a sealed outcome is never mutated.
export function createCallbackGuard(token, active, onRejected = () => {}) {
  let sealed = false, rejected = 0;
  const kinds = new Set(['data', 'streamError', 'end', 'streamClose', 'error', 'exit', 'disconnect', 'close',
    'message', 'queue', 'sendAck', 'deadline', 'fallback', 'termination', 'finish']);
  return {
    accept(kind, callbackToken = token) {
      const allowed = !sealed && active() === token && callbackToken === token && kinds.has(kind);
      if (!allowed && rejected < 4) { rejected++; onRejected({ kind: kinds.has(kind) ? kind : 'UNKNOWN', token: callbackToken, state: 'REJECTED_LATE_CALLBACK' }); }
      return allowed;
    },
    seal() { sealed = true; },
  };
}

// An already-drained queue must not leave a referenced fallback timer behind.
export async function drainQueue({ queue, maximumMs, schedule, cancel }) {
  if (maximumMs <= 0) return false;
  let timer;
  try {
    return await Promise.race([queue.then(() => true, () => true),
      new Promise(resolve => { timer = schedule(() => resolve(false), maximumMs); })]);
  } finally { cancel(timer); }
}

// All adapters are injected. No process.exit and no real timers/IPC at module load.
export async function terminalShutdown({ flush, terminalAck, removeListener, disconnect, now, schedule, cancel, deadlineMs }) {
  let timer, settled = false, cleaned = false;
  const cleanup = () => { if (cleaned) return; cleaned = true; removeListener(); disconnect(); };
  if (now() >= deadlineMs) { try { cleanup(); } catch { /* RED stays unknown. */ }
    return { status: 'RED', code: 'SHUTDOWN_DEADLINE', disconnected: false }; }
  const result = await new Promise(resolve => {
    const finish = value => { if (settled) return; settled = true; resolve(value); };
    timer = schedule(() => finish({ status: 'RED', code: 'SHUTDOWN_DEADLINE', disconnected: false }), deadlineMs - now());
    void (async () => {
      await flush(); if (settled) return; if (now() >= deadlineMs) throw Error('SHUTDOWN_DEADLINE');
      await terminalAck(); if (settled) return; if (now() >= deadlineMs) throw Error('SHUTDOWN_DEADLINE');
      cleanup(); finish({ status: 'CLOSED', code: 'NONE', disconnected: true });
    })().catch(() => finish({ status: 'RED', code: 'SHUTDOWN_FAILED', disconnected: false }));
  });
  cancel(timer);
  if (result.status !== 'CLOSED') { try { cleanup(); } catch { /* Unknown remains RED. */ } }
  return result;
}

export function ownerPassEligible({ candidate, completion, interrupted, elapsedMs, deadlineMs, requiredMarker }) {
  return candidate === true && interrupted === false && elapsedMs < deadlineMs
    && completion?.interruption === null && completion?.code === 0 && completion.signal === null && completion.timedOut === false
    && completion.quiescent === true && completion.naturalGroupStopped === true
    && completion.stdout === requiredMarker && completion.stderr === '';
}


// Approval stages are role-specific; neither stage authorizes execution.
export function reviewApprovalMatches({ review, role, sourceFreezeSha256 }) {
  const verdict = role === 'Architect' ? 'APPROVED_FOR_QA_VALIDATION'
    : role === 'QA' ? 'APPROVED_STATIC_PREPARATION' : null;
  return verdict !== null && /^[0-9a-f]{64}$/.test(sourceFreezeSha256)
    && review?.verdict === verdict && review.reviewerRole === role
    && review.sourceFreezeSha256 === sourceFreezeSha256 && review.executionAuthorized === false;
}
