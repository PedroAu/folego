import { createHash } from 'node:crypto';
import { isClosedRecord as exact, isDataArray, parseUniqueJson } from './attempt5-private-request.mjs';
import { validateBootFailureDiagnostic, makeBootFailureDiagnostic } from './attempt5-bootstrap-contract.mjs';

// Pure protocol and injected adapters only. No process/filesystem/runtime/timer imports.
export const BUDGETS = Object.freeze({ preflight: 20_000, workload: 90_000, cleanup: 15_000,
  resultWrite: 5_000, childCutoff: 110_000, externalFinalization: 20_000, global: 150_000, rpc: 5_000,
  drain: 5_000, externalExitReserve: 3_000 });
export const CAPS = Object.freeze({ events: 64, eventBytes: 512, totalBytes: 32768, successProgress: 38,
  successDiagnostics: 19, localFrames: 4, ownerFrames: 3, outputBytes: 1024, outputChunks: 8,
  captures: 128, captureBytes: 262144, captureMessageBytes: 16384, requestBytes: 1048576, responseBytes: 65536 });
export const STAGES = Object.freeze(['PREFLIGHT_HASH', 'BOOT_COPY', 'BOOT_CONFIG', 'BOOT_MINIFLARE',
  'BOOT_DB', 'BOOT_MIGRATE', 'SINK_01_CANARY', 'EGRESS_CANARY', 'SINK_02', 'SINK_03', 'SINK_04',
  'SINK_05', 'SINK_06', 'SINK_07', 'SINK_08', 'SINK_09', 'FINAL_VALIDATE', 'CLEANUP', 'RESULT_WRITE']);
const DIAGNOSTICS = ['ACK_CONSUMED', 'EGRESS_REQUEST_ENTER', 'EGRESS_CALLBACK_ENTER', 'EGRESS_CALLBACK_RETURN',
  'FETCH_RETURN', 'FETCH_REJECT', 'DRAIN_ENTER', 'DRAIN_RETURN', 'ORACLE', 'STAGE_FAILED', 'CLEANUP_OPERATION', 'DEADLINE', 'TERMINAL'];
const CODES = ['NONE', 'ASSERTION', 'RPC_DEADLINE', 'RPC_REJECTED', 'DRAIN_DEADLINE', 'CLEANUP_FAILED',
  'WORKLOAD_TIMEOUT', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'ABORT_REQUESTED', 'NOT_CANCELLED', 'UNKNOWN'];
// Finalization facts have a narrower, kind-specific vocabulary than runtime diagnostics.
const FINAL_CODES = Object.freeze({
  control: Object.freeze({
    FINALIZATION_ENTER: Object.freeze(['NONE']),
    VALIDATE: Object.freeze(['NONE', 'ASSERTION', 'IPC_INVALID', 'UNKNOWN']),
    COMMIT: Object.freeze(['NONE', 'ASSERTION', 'IPC_INVALID', 'CLEANUP_FAILED', 'UNKNOWN']),
    FAILURE: Object.freeze(CODES.filter(code => code !== 'NONE')),
  }),
  owner: Object.freeze({
    COORDINATOR_STOPPED: Object.freeze(['NONE', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'ABORT_REQUESTED', 'UNKNOWN']),
    COMPLETION: Object.freeze(['NONE', 'ASSERTION', 'CLEANUP_FAILED', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'ABORT_REQUESTED', 'UNKNOWN']),
    TERMINAL: Object.freeze(['NONE', 'ASSERTION', 'CLEANUP_FAILED', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'ABORT_REQUESTED', 'UNKNOWN']),
  }),
});
const CONTROL_SUCCESS = Object.freeze(['FINALIZATION_ENTER', 'VALIDATE', 'COMMIT']);
const OWNER_SUCCESS = Object.freeze(['COORDINATOR_STOPPED', 'COMPLETION', 'TERMINAL']);
const STATES = new Set(['ENTER', 'RETURN', 'REJECT', 'OBSERVED', 'NOT_OBSERVED', 'NOT_APPLICABLE']);
const SIGNALS = new Set(['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'SIGHUP', 'SIGPIPE']);
const phases = new Set(['PREFLIGHT_HASH', ...STAGES, 'FINALIZATION']);
const observation = (state = 'NOT_OBSERVED', value = null) => ({ state, value });
const integer = value => Number.isSafeInteger(value) && value >= 0;
const bytes = text => new TextEncoder().encode(text).byteLength;
const sha = text => createHash('sha256').update(text).digest('hex');
const guarded = check => { try { return Boolean(check()); } catch { return false; } };
const fail = () => { throw Error('ATTEMPT5_SCHEMA_INVALID'); };
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const outcomeValid = value => exact(value, ['attempted', 'outcome']) && typeof value.attempted === 'boolean'
  && ['unknown', 'attempted', 'succeeded', 'failed'].includes(value.outcome) && (value.attempted || value.outcome === 'unknown');
const CLEANUP_FAILURES = Object.freeze([null, 'CLEANUP_FAILED', 'CLEANUP_LATE_RESULT', 'CLEANUP_PROTOCOL_INVALID', 'CLEANUP_TIMEOUT', 'CLEANUP_UNKNOWN']);
const summaryValid = value => exact(value, ['dispose', 'remove', 'pendingOperations', 'lateResults', 'closed', 'disposed', 'removed', 'failure'])
  && outcomeValid(value.dispose) && outcomeValid(value.remove) && integer(value.pendingOperations) && integer(value.lateResults)
  && value.disposed === (value.dispose.outcome === 'succeeded') && value.removed === (value.remove.outcome === 'succeeded')
  && CLEANUP_FAILURES.includes(value.failure)
  && value.closed === (value.disposed && value.removed && value.pendingOperations === 0 && value.lateResults === 0 && value.failure === null);

/** Closed union: boot failure is delegated verbatim to the already approved validator. */
export function validateFrame(value) {
  return guarded(() => {
    if (!value || typeof value !== 'object') return false;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (!Object.hasOwn(descriptors.channel ?? {}, 'value') || !Object.hasOwn(descriptors.kind ?? { value: undefined }, 'value')) return false;
    const channel = descriptors.channel.value;
    if (channel === 'progress') return exact(value, ['v', 'channel', 'seq', 'stage', 'transition', 'elapsedMs'])
      && value.v === 5 && integer(value.seq) && value.seq > 0 && value.seq <= 38 && STAGES.includes(value.stage)
      && ['ENTER', 'COMPLETE'].includes(value.transition) && integer(value.elapsedMs);
    if (['control', 'owner'].includes(channel)) return exact(value, ['v', 'attemptId', 'channel', 'seq', 'kind', 'stage', 'elapsedMs', 'code'])
      && value.v === 5 && value.attemptId === 'attempt-5' && integer(value.seq) && value.seq > 0
      && value.seq <= 3 && value.stage === 'FINALIZATION'
      && Object.hasOwn(FINAL_CODES[channel], value.kind) && FINAL_CODES[channel][value.kind].includes(value.code)
      && integer(value.elapsedMs);
    if (channel !== 'diagnostic') return false;
    const kind = descriptors.kind?.value;
    if (kind === 'STAGE_FAILED' && descriptors.stage?.value === 'BOOT_DB') return validateBootFailureDiagnostic(value);
    const keys = ['v', 'channel', 'seq', 'kind', 'stage', 'elapsedMs', 'code', 'state', 'oracle', 'operation', 'deadlineMs', 'origin', 'action'];
    if (!exact(value, kind === 'CLEANUP_OPERATION' ? [...keys, 'cleanup'] : keys)
      || value.v !== 5 || !integer(value.seq) || value.seq < 1 || value.seq > 19 || !DIAGNOSTICS.includes(kind)
      || !STAGES.includes(value.stage) || !integer(value.elapsedMs) || !CODES.includes(value.code)
      || !STATES.has(value.state) || !integer(value.oracle) || value.oracle > 9 || !integer(value.deadlineMs)) return false;
    if (kind === 'DEADLINE') return value.code !== 'NONE' && value.state === 'OBSERVED' && value.oracle === 0 && value.operation === 'NONE'
      && value.deadlineMs > 0 && ['phaseDeadline', 'childCutoff', 'globalDeadline', 'rpcDeadline'].includes(value.origin)
      && ['TERMINATE_GROUP', 'ABORT_REQUESTED'].includes(value.action);
    if (kind === 'CLEANUP_OPERATION') return value.stage === 'CLEANUP' && value.operation === 'DISPOSE_AND_REMOVE'
      && value.oracle === 0 && summaryValid(value.cleanup) && value.state === 'OBSERVED'
      && value.code === (value.cleanup.closed ? 'NONE' : 'CLEANUP_FAILED')
      && (value.deadlineMs === 0 ? value.origin === 'NONE' && value.action === 'NONE'
        : value.origin === 'phaseDeadline' && value.action === 'TERMINATE_GROUP');
    if (value.deadlineMs !== 0 || value.origin !== 'NONE' || value.action !== 'NONE' || value.operation !== 'NONE') return false;
    if (kind === 'STAGE_FAILED') return value.code !== 'NONE' && value.state === 'REJECT' && value.oracle === 0;
    if (kind === 'FETCH_REJECT') return value.code === 'RPC_REJECTED' && value.state === 'REJECT' && value.oracle === 0;
    if (kind === 'TERMINAL') return value.state === 'OBSERVED' && value.oracle === 0;
    return value.code === 'NONE' && value.state === 'OBSERVED'
      && (kind === 'ORACLE' ? value.oracle > 0 && value.stage === (value.oracle === 1 ? 'SINK_01_CANARY' : `SINK_0${value.oracle}`) : value.oracle === 0);
  });
}

export function encodeFrame(value) {
  if (!validateFrame(value)) fail();
  const raw = JSON.stringify(value);
  if (bytes(raw) > CAPS.eventBytes) throw Error('ATTEMPT5_MESSAGE_OVERFLOW');
  return raw;
}

/** One ledger owns child, local and owner quotas. Each reservation includes newline. */
export function createProtocol() {
  const reservations = ['failure', 'cleanup', 'terminal', 'control:1', 'control:2', 'control:3', 'owner:1', 'owner:2', 'owner:3']
    .map(key => ({ key, bytes: CAPS.eventBytes + 1 }));
  return { v: 5, attemptId: 'attempt-5', progress: [], diagnostics: [], controls: [], owner: [], acks: [], ackIngress: 0,
    ledger: { events: 0, totalBytes: 0, reservations, releasedReservations: [] }, failure: null, stageFailure: null,
    fatalRejected: false, finalizationFailure: null, controlsClosed: false,
    cleanupEntered: false, resultWriteComplete: false, terminalized: false, finalizationStarted: false, lastElapsedMs: 0 };
}

/** Raw strings debit bounded ingress before schema/order rejection; no emitter-supplied size is trusted. */
export function protocolEvent(prior, raw) {
  const next = structuredClone(prior);
  const count = typeof raw === 'string' ? bytes(raw) + 1 : CAPS.eventBytes + 1;
  next.ledger.events = Math.min(CAPS.events + 1, next.ledger.events + 1);
  next.ledger.totalBytes = Math.min(CAPS.totalBytes + 1, next.ledger.totalBytes + count);
  const reject = code => { next.failure ??= code; next.fatalRejected = true; return next; };
  if (count > CAPS.eventBytes + 1 || next.ledger.events > CAPS.events || next.ledger.totalBytes > CAPS.totalBytes) return reject('IPC_OVERFLOW');
  // A valid negative finalization fact keeps the result RED while still allowing
  // its FAILURE closure/owner witness. Malformed input seals further admission.
  if (next.fatalRejected || (next.failure && !(next.failure === 'IPC_FINALIZATION_FAILED' && next.finalizationFailure))) return next;
  let row;
  try { row = parseUniqueJson(raw); } catch { return reject('IPC_SCHEMA_INVALID'); }
  if (!validateFrame(row)) return reject('IPC_SCHEMA_INVALID');
  // Keep every accepted snapshot canonical, including its most recently admitted
  // frame, so a later rejected callback cannot change DTO prototypes by cloning it.
  row = structuredClone(row);
  if (row.elapsedMs < next.lastElapsedMs) return reject('IPC_ORDER_INVALID');
  const child = ['progress', 'diagnostic'].includes(row.channel);
  if (child && (next.terminalized || next.finalizationStarted)) return reject('IPC_PROTOCOL_CLOSED');
  const last = next.progress.at(-1);
  let reservation = null;
  if (row.channel === 'progress') {
    if (row.seq !== next.progress.length + 1 || next.resultWriteComplete) return reject('IPC_ORDER_INVALID');
    const failureCleanup = next.stageFailure && !next.cleanupEntered && row.stage === 'CLEANUP' && row.transition === 'ENTER';
    const expectedStage = !last ? STAGES[0] : last.transition === 'ENTER' ? last.stage : STAGES[STAGES.indexOf(last.stage) + 1];
    const expectedTransition = !last || last.transition === 'COMPLETE' ? 'ENTER' : 'COMPLETE';
    if (!failureCleanup && (row.stage !== expectedStage || row.transition !== expectedTransition)) return reject('IPC_ORDER_INVALID');
    if (row.stage === 'CLEANUP') next.cleanupEntered = true;
    if (row.stage === 'RESULT_WRITE' && row.transition === 'COMPLETE') {
      next.resultWriteComplete = true;
      next.ledger.reservations = next.ledger.reservations.filter(item => item.key !== 'failure');
    }
    next.progress.push(row);
  } else if (row.channel === 'diagnostic') {
    if (row.seq !== next.diagnostics.length + 1 || row.seq > CAPS.successDiagnostics) return reject('IPC_ORDER_INVALID');
    if (!last || row.stage !== last.stage || (next.resultWriteComplete && row.kind !== 'TERMINAL')) return reject('IPC_ORDER_INVALID');
    const previous = next.diagnostics.filter(item => item.kind === row.kind);
    if (row.kind === 'ORACLE' ? previous.some(item => item.oracle === row.oracle)
      : previous.length > 0 && row.kind !== 'DEADLINE') return reject('IPC_DUPLICATE_EVENT');
    if (row.kind === 'STAGE_FAILED' || row.kind === 'DEADLINE') {
      if (row.kind === 'STAGE_FAILED' && (next.stageFailure || last.transition !== 'ENTER')) return reject('IPC_DUPLICATE_FAILURE');
      if (!next.stageFailure) { next.stageFailure = structuredClone(row); reservation = 'failure'; }
      else if (row.kind === 'DEADLINE' && (row.stage !== 'CLEANUP' || previous.length > 0)) return reject('IPC_DUPLICATE_FAILURE');
    }
    if (row.kind === 'CLEANUP_OPERATION') {
      if (last.transition !== 'ENTER') return reject('IPC_ORDER_INVALID');
      reservation = 'cleanup';
    }
    if (row.kind === 'TERMINAL') {
      if (!next.resultWriteComplete && !next.stageFailure) return reject('IPC_ORDER_INVALID');
      if (next.stageFailure && row.code === 'NONE') return reject('IPC_TERMINAL_INVALID');
      reservation = 'terminal'; next.terminalized = true;
    }
    next.diagnostics.push(row);
  } else {
    const key = row.channel === 'owner' ? 'owner' : 'controls', rows = next[key];
    if (row.seq !== rows.length + 1) return reject('IPC_ORDER_INVALID');
    const release = (predicate, reason) => {
      for (const item of next.ledger.reservations.filter(predicate)) next.ledger.releasedReservations.push({ key: item.key, reason });
      next.ledger.reservations = next.ledger.reservations.filter(item => !predicate(item));
    };
    const releaseAbortedTail = reason => {
      release(item => item.key.startsWith('control:') && Number(item.key.slice(8)) > next.controls.length, reason);
      release(item => ['failure', 'cleanup', 'terminal'].includes(item.key), 'CHILD_JOURNAL_NOT_OBSERVED_ON_ABORT');
    };
    if (row.channel === 'control') {
      if (next.controlsClosed || next.owner.length > 0) return reject('IPC_ORDER_INVALID');
      const previous = rows.at(-1);
      const allowed = !previous ? ['FINALIZATION_ENTER'] : previous.kind === 'FINALIZATION_ENTER'
        ? ['VALIDATE', 'FAILURE'] : previous.kind === 'VALIDATE'
          ? previous.code === 'NONE' ? ['COMMIT', 'FAILURE'] : ['FAILURE'] : [];
      if (!allowed.includes(row.kind)) return reject('IPC_ORDER_INVALID');
      rows.push(row);
      if (row.kind === 'FAILURE') { next.controlsClosed = true; releaseAbortedTail('CONTROL_FAILURE_TERMINAL'); }
      if (row.kind === 'COMMIT') next.controlsClosed = true;
    } else {
      if (row.kind !== OWNER_SUCCESS[rows.length] || next.controls.length === 0) return reject('IPC_ORDER_INVALID');
      if (!next.controlsClosed) {
        // If the coordinator stopped before emitting its own closure, retain only
        // the negative owner observation; do not invent missing local stages.
        if (row.kind !== 'COORDINATOR_STOPPED' || row.code === 'NONE') return reject('IPC_ORDER_INVALID');
        next.controlsClosed = true; releaseAbortedTail('OWNER_OBSERVED_COORDINATOR_FAILURE');
      }
      rows.push(row);
    }
    next.finalizationStarted = true;
    reservation = `${row.channel}:${row.seq}`;
    if (row.code !== 'NONE') {
      next.finalizationFailure ??= structuredClone(row);
      next.failure ??= 'IPC_FINALIZATION_FAILED';
    }
  }
  next.ledger.reservations = next.ledger.reservations.filter(item => item.key !== reservation);
  const reservedBytes = next.ledger.reservations.reduce((sum, item) => sum + item.bytes, 0);
  if (next.ledger.events + next.ledger.reservations.length > CAPS.events
    || next.ledger.totalBytes + reservedBytes > CAPS.totalBytes) return reject('IPC_RESERVED_OVERFLOW');
  next.lastElapsedMs = row.elapsedMs;
  return next;
}

export function acknowledge(prior, value, durable) {
  const next = structuredClone(prior);
  next.ackIngress = Math.min(58, next.ackIngress + 1);
  const valid = guarded(() => exact(value, ['v', 'attemptId', 'channel', 'targetChannel', 'seq']) && value.v === 5
    && value.attemptId === 'attempt-5' && value.channel === 'ack' && ['progress', 'diagnostic'].includes(value.targetChannel)
    && integer(value.seq) && value.seq > 0 && bytes(JSON.stringify(value)) <= CAPS.eventBytes);
  if (!valid || durable !== true || next.ackIngress > 57) { next.failure ??= 'ACK_INVALID'; return next; }
  const key = `${value.targetChannel}:${value.seq}`, rows = value.targetChannel === 'progress' ? next.progress : next.diagnostics;
  if (!rows.some(row => row.seq === value.seq) || next.acks.some(ack => `${ack.targetChannel}:${ack.seq}` === key)) next.failure ??= 'ACK_INVALID';
  else next.acks.push(structuredClone(value));
  return next;
}

export async function persistAndAcknowledge(prior, raw, { write, fsync, sendAck }) {
  let next = protocolEvent(prior, raw);
  if (next.failure) return next;
  const row = parseUniqueJson(raw);
  if (!['progress', 'diagnostic'].includes(row.channel)) fail();
  const ack = { v: 5, attemptId: 'attempt-5', channel: 'ack', targetChannel: row.channel, seq: row.seq };
  try { await write(raw + '\n'); await fsync(); await sendAck(ack); next = acknowledge(next, ack, true); }
  catch { next.failure ??= 'IPC_DURABILITY_FAILED'; }
  return next;
}

export function replayJournal(text, acks = []) {
  if (typeof text !== 'string' || bytes(text) > CAPS.totalBytes || !text.endsWith('\n') || !isDataArray(acks)) fail();
  const rows = text.slice(0, -1).split('\n');
  if (!rows.length || rows.some(row => row.length === 0)) fail();
  let result = rows.reduce((state, raw) => protocolEvent(state, raw), createProtocol());
  for (const ack of acks) result = acknowledge(result, ack, true);
  return result;
}

export function diagnosticsComplete(protocol) {
  const once = ['ACK_CONSUMED', 'EGRESS_REQUEST_ENTER', 'EGRESS_CALLBACK_ENTER', 'EGRESS_CALLBACK_RETURN',
    'FETCH_RETURN', 'DRAIN_ENTER', 'DRAIN_RETURN', 'CLEANUP_OPERATION', 'TERMINAL'];
  return !protocol.failure && !protocol.stageFailure && protocol.progress.length === 38 && protocol.resultWriteComplete
    && protocol.terminalized && protocol.diagnostics.length === 18 && protocol.acks.length === protocol.progress.length + protocol.diagnostics.length
    && once.every(kind => protocol.diagnostics.filter(row => row.kind === kind).length === 1)
    && protocol.diagnostics.every(row => row.code === 'NONE' && row.state === 'OBSERVED')
    && protocol.diagnostics.filter(row => row.kind === 'ORACLE').map(row => row.oracle).sort((a, b) => a - b).join(',') === '1,2,3,4,5,6,7,8,9'
    && protocol.diagnostics.find(row => row.kind === 'CLEANUP_OPERATION')?.cleanup.closed === true;
}

/** Normal cleanup has a separate reducer; the approved failed-creation reducer is unchanged. */
export function createResourceCleanup(token, acquired) {
  if (!integer(token) || token === 0 || !guarded(() => exact(acquired, ['runtime', 'directory'])
    && typeof acquired.runtime === 'boolean' && typeof acquired.directory === 'boolean')) fail();
  return { token, acquired: structuredClone(acquired), dispose: { attempted: false, outcome: 'unknown' },
    remove: { attempted: false, outcome: 'unknown' }, pendingOperations: 0, lateResults: 0, failure: null };
}

export function resourceCleanupEvent(prior, event) {
  const next = structuredClone(prior);
  if (['CLEANUP_PROTOCOL_INVALID', 'CLEANUP_LATE_RESULT'].includes(next.failure)) { next.lateResults++; return next; }
  const valid = guarded(() => (exact(event, ['token', 'operation', 'kind']) || exact(event, ['token', 'operation', 'kind', 'absent']))
    && integer(event.token) && ['DISPOSE', 'REMOVE_TEMP'].includes(event.operation)
    && ['ATTEMPT', 'SUCCEEDED', 'FAILED', 'UNKNOWN'].includes(event.kind)
    && (!Object.hasOwn(event, 'absent') || (event.operation === 'REMOVE_TEMP' && event.kind === 'SUCCEEDED' && typeof event.absent === 'boolean')));
  if (!valid || event.token !== next.token) { next.failure ??= 'CLEANUP_PROTOCOL_INVALID'; return next; }
  const key = event.operation === 'DISPOSE' ? 'dispose' : 'remove', resource = key === 'dispose' ? 'runtime' : 'directory';
  const current = next[key];
  if (current.attempted && current.outcome !== 'attempted') {
    next.lateResults++; next.failure ??= 'CLEANUP_LATE_RESULT'; return next;
  }
  if (!next.acquired[resource] || (event.kind === 'ATTEMPT' ? current.attempted : current.outcome !== 'attempted')
    || (event.kind === 'SUCCEEDED' && key === 'remove' && event.absent !== true)) {
    next.failure ??= 'CLEANUP_PROTOCOL_INVALID'; return next;
  }
  if (event.kind === 'ATTEMPT') next.pendingOperations++;
  else next.pendingOperations--;
  next[key] = { attempted: true, outcome: event.kind === 'ATTEMPT' ? 'attempted' : event.kind.toLowerCase() };
  if (event.kind === 'FAILED') next.failure ??= 'CLEANUP_FAILED';
  return next;
}

export function cleanupSummary(state) {
  // Preserve known outcomes and the closed failure enum; malformed state still
  // cannot be projected. A negative observation never becomes positive closure.
  if (!guarded(() => exact(state, ['token', 'acquired', 'dispose', 'remove', 'pendingOperations', 'lateResults', 'failure'])
    && CLEANUP_FAILURES.includes(state.failure) && integer(state.token) && state.token > 0
    && exact(state.acquired, ['runtime', 'directory']) && typeof state.acquired.runtime === 'boolean' && typeof state.acquired.directory === 'boolean'
    && outcomeValid(state.dispose) && outcomeValid(state.remove) && integer(state.pendingOperations) && integer(state.lateResults))) {
    throw Error('ATTEMPT5_CLEANUP_INVALID');
  }
  const disposed = state.dispose.outcome === 'succeeded', removed = state.remove.outcome === 'succeeded';
  return { dispose: structuredClone(state.dispose), remove: structuredClone(state.remove), pendingOperations: state.pendingOperations,
    lateResults: state.lateResults, closed: disposed && removed && state.pendingOperations === 0 && state.lateResults === 0 && state.failure === null,
    disposed, removed, failure: state.failure };
}

/** Failure publication is awaited before cleanup. Raw primary errors remain local references. */
export async function publishBootFailure({ bootState, primaryError, seq, elapsedMs, persist, cleanup }) {
  const primaryStageFailure = makeBootFailureDiagnostic(bootState, seq, elapsedMs);
  let ipcDurable = false, cleanupFailed = false;
  try { ipcDurable = await persist(primaryStageFailure) === true; } catch { /* Original boot fact is retained. */ }
  try { await cleanup(); } catch { cleanupFailed = true; }
  return { primaryError, primaryStageFailure, ipcDurable, cleanupFailed };
}

const evidenceKinds = ['CANDIDATE_FAILURE', 'SUPERVISION', 'TERMINAL', 'RECEIPT'];
const driftStates = ['NOT_CHECKED', 'MATCH', 'MISMATCH', 'CHECK_FAILED'];
export function createEvidence(kind, protocol, cleanupFailure, drift) {
  const primaryDurable = protocol.stageFailure !== null && protocol.acks.some(ack => ack.targetChannel === 'diagnostic' && ack.seq === protocol.stageFailure.seq);
  const value = { v: 5, attemptId: 'attempt-5', kind, status: 'RED', primaryStageFailure: structuredClone(protocol.stageFailure),
    primaryDurable, protocolFailure: protocol.failure, cleanupFailure, drift };
  return readEvidence(JSON.stringify(value), kind);
}

export function readEvidence(raw, expectedKind) {
  let value;
  try { if (typeof raw !== 'string' || bytes(raw) > CAPS.totalBytes) fail(); value = parseUniqueJson(raw); } catch { fail(); }
  if (!guarded(() => exact(value, ['v', 'attemptId', 'kind', 'status', 'primaryStageFailure', 'primaryDurable', 'protocolFailure', 'cleanupFailure', 'drift'])
    && value.v === 5 && value.attemptId === 'attempt-5' && evidenceKinds.includes(expectedKind) && value.kind === expectedKind
    && value.status === 'RED' && driftStates.includes(value.drift)
    && ['NONE', 'CLEANUP_FAILED', 'CLEANUP_TIMEOUT', 'CLEANUP_UNKNOWN'].includes(value.cleanupFailure)
    && typeof value.primaryDurable === 'boolean' && (!value.primaryDurable || value.primaryStageFailure !== null)
    && (value.protocolFailure === null || (typeof value.protocolFailure === 'string' && /^(?:IPC_[A-Z_]{1,40}|ACK_INVALID)$/.test(value.protocolFailure)))
    && (value.primaryStageFailure === null ? value.protocolFailure !== null || value.cleanupFailure !== 'NONE'
      : validateFrame(value.primaryStageFailure) && ['STAGE_FAILED', 'DEADLINE'].includes(value.primaryStageFailure.kind)))) fail();
  // Duplicate-key validation is complete. Return the same plain DTO shape used
  // by protocol snapshots, including nested boot metadata, after journal replay.
  return structuredClone(value);
}

export function validateArtifactManifest(manifest, expectedPaths) {
  return guarded(() => isDataArray(manifest) && isDataArray(expectedPaths) && expectedPaths.length > 0 && manifest.length === expectedPaths.length
    && expectedPaths.every(path => typeof path === 'string' && /^[A-Za-z0-9._/-]+$/.test(path) && !path.startsWith('/') && !path.split('/').includes('..'))
    && new Set(expectedPaths).size === expectedPaths.length
    && manifest.every(row => exact(row, ['path', 'bytes', 'sha256']) && expectedPaths.includes(row.path) && integer(row.bytes) && digest(row.sha256))
    && new Set(manifest.map(row => row.path)).size === manifest.length);
}

export function verifyArtifactBytes(files, manifest, expectedPaths) {
  return guarded(() => validateArtifactManifest(manifest, expectedPaths) && isDataArray(files) && files.length === manifest.length
    && files.every(file => exact(file, ['path', 'text']) && typeof file.text === 'string'
      && manifest.some(row => row.path === file.path && row.bytes === bytes(file.text) && row.sha256 === sha(file.text)))
    && new Set(files.map(file => file.path)).size === files.length);
}

export function reviewApprovalMatches({ review, role, sourceFreezeSha256 }) {
  return guarded(() => exact(review, ['v', 'attemptId', 'reviewerRole', 'verdict', 'sourceFreezeSha256', 'executionAuthorized'])
    && ['Architect', 'QA'].includes(role) && review.v === 5 && review.attemptId === 'attempt-5' && digest(sourceFreezeSha256) && review.sourceFreezeSha256 === sourceFreezeSha256
    && review.reviewerRole === role && review.executionAuthorized === false
    && review.verdict === (role === 'Architect' ? 'APPROVED_FOR_QA_VALIDATION' : role === 'QA' ? 'APPROVED_STATIC_PREPARATION' : null));
}

/** Clock samples are injected. Boot shares childStartedAt; no phase restarts the absolute cutoff. */
export function availablePhaseMs(phase, clocks) {
  if (!guarded(() => exact(clocks, ['now', 'phaseStartedAt', 'childStartedAt', 'globalStartedAt', 'externalStartedAt'])
    && Object.values(clocks).every(integer)) || !['preflight', 'workload', 'cleanup', 'resultWrite', 'externalFinalization'].includes(phase)) fail();
  if ([clocks.phaseStartedAt, clocks.childStartedAt, clocks.globalStartedAt, clocks.externalStartedAt].some(start => start > clocks.now)) fail();
  const global = clocks.globalStartedAt + BUDGETS.global - clocks.now;
  const phaseRemaining = clocks.phaseStartedAt + BUDGETS[phase] - clocks.now;
  const domain = phase === 'externalFinalization' ? clocks.externalStartedAt + BUDGETS.externalFinalization - BUDGETS.externalExitReserve - clocks.now
    : phase === 'preflight' ? global : clocks.childStartedAt + BUDGETS.childCutoff - clocks.now;
  return Math.max(0, Math.min(global, phaseRemaining, domain));
}

export function createCallbackGuard(token, active, onRejected = () => {}) {
  let sealed = false, rejected = 0;
  const kinds = ['data', 'streamError', 'end', 'streamClose', 'error', 'exit', 'disconnect', 'close', 'message', 'queue', 'sendAck', 'deadline', 'fallback', 'termination', 'finish'];
  return { accept(kind, callbackToken = token) {
    const allowed = guarded(() => !sealed && active() === token && callbackToken === token && kinds.includes(kind));
    if (!allowed && rejected++ < 4) { try { onRejected({ kind: kinds.includes(kind) ? kind : 'UNKNOWN', state: 'REJECTED_LATE_CALLBACK' }); } catch { /* Opaque rejection only. */ } }
    return allowed;
  }, seal() { sealed = true; } };
}

export function ownerPassEligible({ candidate, completion, interrupted, elapsedMs, deadlineMs, requiredMarker }) {
  return guarded(() => candidate === true && interrupted === false && integer(elapsedMs) && integer(deadlineMs) && elapsedMs < deadlineMs
    && typeof requiredMarker === 'string' && /^SINK_ATTEMPT5_[A-Z_]+$/.test(requiredMarker)
    && exact(completion, ['code', 'signal', 'timedOut', 'interruption', 'quiescent', 'naturalGroupStopped', 'stdout', 'stderr'])
    && completion.interruption === null && completion.code === 0 && completion.signal === null && completion.timedOut === false
    && completion.quiescent === true && completion.naturalGroupStopped === true && completion.stdout === requiredMarker && completion.stderr === '');
}
export function createLifecycle(token, scope = 'PROCESS_GROUP') {
  if (!integer(token) || token === 0 || !['PROCESS_GROUP', 'SHARED_OUTER_GROUP'].includes(scope)) fail();
  return { token, scope, directChildStopped: false, interruptions: [], pid: observation(), exit: observation(), signal: observation(), spawnError: false,
    disconnected: false, stdoutEnd: false, stdoutClose: false, stderrEnd: false, stderrClose: false,
    queueDrained: false, groupStopped: false, timeouts: [], termination: [], primaryFailure: null,
    validationFailures: [], lateChildEvents: 0,
    output: { stdout: { bytes: 0, chunks: 0 }, stderr: { bytes: 0, chunks: 0 } } };
}

export function lifecycleEvent(prior, event) {
  const next = structuredClone(prior);
  if (!guarded(() => {
    const fields = { spawn: ['pid'], spawnError: [], exit: ['code', 'signal'], output: ['channel', 'bytes'], timeout: ['origin', 'phase', 'elapsedMs', 'deadlineMs', 'action'], interruption: ['source', 'action', 'elapsedMs'], termination: ['signal', 'state'], failure: ['code'] };
    const kind = Object.getOwnPropertyDescriptor(event, 'kind')?.value;
    const simple = ['directChildStopped', 'disconnected', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'queueDrained', 'groupStopped'];
    return (Object.hasOwn(fields, kind) || simple.includes(kind)) && exact(event, ['token', 'kind', ...(fields[kind] ?? [])]);
  })) { next.primaryFailure ??= 'LIFECYCLE_EVENT_INVALID'; return next; }
  if (event.token !== next.token) {
    next.lateChildEvents += 1; next.validationFailures.push('LATE_CHILD_EVENT'); return next;
  }
  const fail = code => { next.primaryFailure ??= code; };
  if (event.kind === 'spawn') {
    if (!integer(event.pid) || !event.pid) fail('SPAWN_INVALID');
    else next.pid = observation('OBSERVED', event.pid);
  } else if (event.kind === 'spawnError') { next.spawnError = true; fail('SPAWN_FAILED'); }
  else if (event.kind === 'exit') {
    if (next.exit.state === 'OBSERVED') { fail('DUPLICATE_EXIT'); return next; }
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

function positiveFinalization(protocol, complete = false) {
  return guarded(() => protocol.fatalRejected === false && protocol.finalizationFailure === null && protocol.failure === null
    && isDataArray(protocol.controls) && protocol.controls.length <= 3
    && protocol.controls.every((row, index) => validateFrame(row) && row.channel === 'control' && row.kind === CONTROL_SUCCESS[index] && row.seq === index + 1 && row.code === 'NONE')
    && isDataArray(protocol.owner) && protocol.owner.length <= 3
    && protocol.owner.every((row, index) => validateFrame(row) && row.channel === 'owner' && row.kind === OWNER_SUCCESS[index] && row.seq === index + 1 && row.code === 'NONE')
    && (protocol.owner.length === 0 || (protocol.controlsClosed === true && protocol.controls.length === 3))
    && (!complete || (protocol.controlsClosed === true && protocol.controls.length === 3 && protocol.owner.length === 3)));
}

export function candidateEligible({ outcome, protocol, runtime, externalCleanup, drift }) {
  const requiredControls = ['sentinelsAbsent', 'accountIdentifiersAbsentFromCaptures', 'responseHeadersAndErrorsScanned',
    'allowlistValidated', 'pseudonymsValidated', 'correlationsValidated', 'metricSemanticsValidated'];
  return outcome?.status === 'READY' && outcome.quiescent === true && outcome.timedOut === false
    && !protocol.failure && positiveFinalization(protocol) && !protocol.stageFailure && protocol.progress.length === CAPS.successProgress
    && protocol.acks.length === protocol.progress.length + protocol.diagnostics.length && diagnosticsComplete(protocol)
    && runtime?.v === 5 && runtime?.status === 'CANDIDATE_READY' && runtime.attemptId === 'attempt-5'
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
    && guarded(() => summaryValid(runtime.cleanup)) && runtime.cleanup?.closed === true && runtime.cleanup.failure === null && runtime.cleanup.disposed === true && runtime.cleanup.removed === true
    && runtime.budgets?.overflow?.globalMessages === false && runtime.budgets.overflow.globalBytes === false
    && runtime.budgets.overflow.messageBytes === false
    && (outcome.scope === 'SHARED_OUTER_GROUP'
      ? externalCleanup?.outerGroupRequired === true && externalCleanup.directChildrenStopped === true
      : externalCleanup?.processGroupStopped === true)
    && externalCleanup.runnerTempRootRemoved === true && drift === 'MATCH';
}

export function committedPass(input) {
  return candidateEligible(input) && input.receiptValid === true && input.manifestValid === true
    && input.commitComplete === true && input.partialCommit === false
    && validateArtifactManifest(input.artifactManifest, input.expectedArtifactPaths)
    && input.protocol.ledger.reservations.length === 0 && positiveFinalization(input.protocol, true);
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
    const finish = value => { if (!settled) { settled = true; resolve(value); } else { try { onLate(value); } catch { /* Late observation cannot change settlement. */ } } };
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

// An already-drained queue must not leave a referenced fallback timer behind.
export async function drainQueue({ queue, maximumMs, schedule, cancel }) {
  if (maximumMs <= 0) return false;
  let timer;
  try {
    return await Promise.race([queue.then(() => true, () => false),
      new Promise(resolve => { timer = schedule(() => resolve(false), maximumMs); })]);
  } finally { cancel(timer); }
}

// All adapters are injected. No process.exit and no real timers/IPC at module load.
export async function terminalShutdown({ flush, terminalAck, removeListener, disconnect, now, schedule, cancel, deadlineMs }) {
  let timer, settled = false, cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true; let failed = false;
    try { removeListener(); } catch { failed = true; }
    try { disconnect(); } catch { failed = true; }
    if (failed) throw Error('SHUTDOWN_FAILED');
  };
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
