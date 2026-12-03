// Deterministic supervision core. It accepts only closed transcript facts from
// doubles; import/factory creation touches no timer, signal, stream or process.
import { types as utilTypes } from 'node:util';

export const ATTEMPT5_DARWIN_SUPERVISION_LIMITS = deepFreeze({ totalMs: 20_000,
  childMs: 17_000, finalizationMs: 3_000, handshakeMs: 5_000, termGraceMs: 500,
  outputBytes: 1024, outputChunks: 8 });

const REQUEST_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'spawnOrdinal',
  'childIdentityDigest', 'groupIdentityDigest']);
const TRANSCRIPT_KEYS = Object.freeze(['transport', 'lifecycle']);
const TRANSPORT_KEYS = Object.freeze(['stdout', 'stderr', 'fd3']);
const STDOUT_KEYS = Object.freeze(['bytes', 'chunks', 'encoding', 'framing', 'wireValidation',
  'endAtMs', 'closeAtMs', 'bytesAfterClose', 'drainedToClose']);
const STDERR_KEYS = Object.freeze(['bytes', 'chunks', 'encoding', 'empty', 'endAtMs',
  'closeAtMs', 'bytesAfterClose', 'drainedToClose']);
const FD3_KEYS = Object.freeze(['bytes', 'chunks', 'encoding', 'framing', 'endAtMs',
  'closeAtMs', 'bytesAfterClose', 'drainedToClose']);
const ENCODING_KEYS = Object.freeze(['mode', 'valid']);
const STDOUT_FRAMING_KEYS = Object.freeze(['singleJsonLine', 'bytesAfterNewline', 'duplicateKeys']);
const WIRE_VALIDATION_KEYS = Object.freeze(['validator', 'validated', 'wireSha256']);
const FD3_FRAMING_KEYS = Object.freeze(['exact', 'handshakeValidated', 'transcriptSha256']);
const LIFECYCLE_KEYS = Object.freeze(['generation', 'handshakeAtMs', 'childSettledAtMs',
  'termSentAtMs', 'killSentAtMs', 'childCloseAtMs', 'groupAbsenceAtMs',
  'callbacksSealedAtMs', 'quiescenceAtMs', 'finalAtMs', 'stableGroupAbsence',
  'lateCallbacksRejected']);
const HEX = /^[a-f0-9]{64}$/;
const hex = value => typeof value === 'string' && HEX.test(value);

function descriptors(value) {
  try {
    if (!value || (typeof value !== 'object' && typeof value !== 'function')
      || utilTypes.isProxy(value)) return null;
    return Object.getOwnPropertyDescriptors(value);
  } catch {
    return null;
  }
}

function closedRecord(value, keys) {
  if (!value || typeof value !== 'object' || utilTypes.isProxy(value)) return null;
  try {
    if ((Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
      || !Object.isFrozen(value)) return null;
  } catch {
    return null;
  }
  const own = descriptors(value);
  if (!own || Reflect.ownKeys(own).length !== keys.length) return null;
  const output = Object.create(null);
  for (const key of keys) {
    const descriptor = own[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return null;
    output[key] = descriptor.value;
  }
  return output;
}

function deepFreeze(value, seen = new Set()) {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  const own = descriptors(value);
  if (!own) return value;
  for (const descriptor of Object.values(own)) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function parseRequest(value) {
  const request = closedRecord(value, REQUEST_KEYS);
  return request && request.recordType === 'ATTEMPT_5_DARWIN_SUPERVISION_REQUEST'
    && request.schemaVersion === 1 && request.attemptId === 'attempt-5'
    && request.spawnOrdinal === 1 && hex(request.childIdentityDigest)
    && hex(request.groupIdentityDigest) ? request : null;
}

function parseTranscript(value) {
  const transcript = closedRecord(value, TRANSCRIPT_KEYS);
  if (!transcript) return null;
  const transport = closedRecord(transcript.transport, TRANSPORT_KEYS);
  const lifecycle = closedRecord(transcript.lifecycle, LIFECYCLE_KEYS);
  if (!transport || !lifecycle) return null;
  const stdout = closedRecord(transport.stdout, STDOUT_KEYS);
  const stderr = closedRecord(transport.stderr, STDERR_KEYS);
  const fd3 = closedRecord(transport.fd3, FD3_KEYS);
  if (!stdout || !stderr || !fd3) return null;
  const stdoutEncoding = closedRecord(stdout.encoding, ENCODING_KEYS);
  const stderrEncoding = closedRecord(stderr.encoding, ENCODING_KEYS);
  const fd3Encoding = closedRecord(fd3.encoding, ENCODING_KEYS);
  const stdoutFraming = closedRecord(stdout.framing, STDOUT_FRAMING_KEYS);
  const wireValidation = closedRecord(stdout.wireValidation, WIRE_VALIDATION_KEYS);
  const fd3Framing = closedRecord(fd3.framing, FD3_FRAMING_KEYS);
  if (!stdoutEncoding || !stderrEncoding || !fd3Encoding || !stdoutFraming
    || !wireValidation || !fd3Framing) return null;
  const channelNumbers = [stdout.bytes, stdout.chunks, stdoutFraming.bytesAfterNewline,
    stdout.endAtMs, stdout.closeAtMs, stdout.bytesAfterClose,
    stderr.bytes, stderr.chunks, stderr.endAtMs, stderr.closeAtMs, stderr.bytesAfterClose,
    fd3.bytes, fd3.chunks, fd3.endAtMs, fd3.closeAtMs, fd3.bytesAfterClose];
  const lifecycleNumbers = [lifecycle.generation, lifecycle.handshakeAtMs,
    lifecycle.childSettledAtMs, lifecycle.childCloseAtMs, lifecycle.groupAbsenceAtMs,
    lifecycle.callbacksSealedAtMs, lifecycle.quiescenceAtMs, lifecycle.finalAtMs];
  const optionalSignals = [lifecycle.termSentAtMs, lifecycle.killSentAtMs];
  if (![...channelNumbers, ...lifecycleNumbers].every(value => Number.isSafeInteger(value) && value >= 0)
    || !optionalSignals.every(value => value === null || (Number.isSafeInteger(value) && value >= 0))) {
    return null;
  }
  const booleans = [stdoutEncoding.valid, stdoutFraming.singleJsonLine,
    stdoutFraming.duplicateKeys, wireValidation.validated, stdout.drainedToClose,
    stderrEncoding.valid, stderr.empty, stderr.drainedToClose,
    fd3Encoding.valid, fd3Framing.exact, fd3Framing.handshakeValidated, fd3.drainedToClose,
    lifecycle.stableGroupAbsence, lifecycle.lateCallbacksRejected];
  if (!booleans.every(value => typeof value === 'boolean')) return null;
  if (![stdoutEncoding, stderrEncoding, fd3Encoding].every(item => item.mode === 'UTF8_FATAL')
    || wireValidation.validator !== 'ATTEMPT5_HELPER_WIRE_V1'
    || !hex(wireValidation.wireSha256) || !hex(fd3Framing.transcriptSha256)) return null;
  return { transport: { stdout: { ...stdout, encoding: stdoutEncoding, framing: stdoutFraming,
    wireValidation }, stderr: { ...stderr, encoding: stderrEncoding },
  fd3: { ...fd3, encoding: fd3Encoding, framing: fd3Framing } }, lifecycle };
}

function output(outcome, reasonCode, facts = {}) {
  return deepFreeze(Object.assign(Object.create(null), {
    recordType: 'ATTEMPT_5_DARWIN_SUPERVISION_RESULT', schemaVersion: 1,
    outcome, reasonCode, spawnCount: 1, stdoutBytes: 0, stdoutChunks: 0,
    stderrBytes: 0, fd3Bytes: 0, childClosed: false, groupStopped: false,
    stdoutClosed: false, stderrClosed: false, fd3Closed: false,
    callbacksSealed: false, quiescent: false, deadlineExceeded: false,
    staticImplementationAuthorized: false, gateBRealAuthorized: false,
    converterPreflightAuthorized: false, converterGateAuthorized: false,
    executionAuthorized: false, automaticRerunAllowed: false, committedPass: false,
    ...facts,
  }));
}

function safeNow(fn) {
  try {
    const value = fn();
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

async function observe(fn, plan) {
  try {
    const value = fn(plan);
    if (utilTypes.isPromise(value)) return await Promise.prototype.then.call(value, item => item);
    const own = descriptors(value);
    return !own || Object.hasOwn(own, 'then') ? null : value;
  } catch {
    return null;
  }
}

function blocked(reasonCode, transcript = null, deadlineExceeded = false) {
  if (!transcript) return output('BLOCKED_NOT_AUTHORIZED', reasonCode, { deadlineExceeded });
  const { stdout, stderr, fd3 } = transcript.transport;
  return output('BLOCKED_NOT_AUTHORIZED', reasonCode, {
    stdoutBytes: Math.min(stdout.bytes, ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputBytes + 1),
    stdoutChunks: Math.min(stdout.chunks, ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputChunks + 1),
    stderrBytes: Math.min(stderr.bytes, ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputBytes + 1),
    fd3Bytes: Math.min(fd3.bytes, ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputBytes + 1),
    deadlineExceeded,
  });
}

function timestampReason(startedAtMs, endedAtMs, cutoffs, transcript) {
  const { stdout, stderr, fd3 } = transcript.transport;
  const life = transcript.lifecycle;
  const all = [life.handshakeAtMs, life.childSettledAtMs, stdout.endAtMs, stdout.closeAtMs,
    stderr.endAtMs, stderr.closeAtMs, fd3.endAtMs, fd3.closeAtMs, life.childCloseAtMs,
    life.groupAbsenceAtMs, life.callbacksSealedAtMs, life.quiescenceAtMs, life.finalAtMs,
    ...(life.termSentAtMs === null ? [] : [life.termSentAtMs]),
    ...(life.killSentAtMs === null ? [] : [life.killSentAtMs])];
  if (all.some(value => value > cutoffs.totalMs) || endedAtMs > cutoffs.totalMs) {
    return 'TOTAL_DEADLINE_EXCEEDED';
  }
  if (life.handshakeAtMs > cutoffs.handshakeMs) return 'HANDSHAKE_DEADLINE_EXCEEDED';
  if (life.childSettledAtMs > cutoffs.childMs) return 'CHILD_DEADLINE_EXCEEDED';
  if (all.some(value => value < startedAtMs)) return 'TIMELINE_INVALID';
  const causal = life.handshakeAtMs <= life.childSettledAtMs
    && life.childSettledAtMs <= stdout.endAtMs && stdout.endAtMs <= stdout.closeAtMs
    && life.childSettledAtMs <= stderr.endAtMs && stderr.endAtMs <= stderr.closeAtMs
    && life.childSettledAtMs <= fd3.endAtMs && fd3.endAtMs <= fd3.closeAtMs
    && Math.max(stdout.closeAtMs, stderr.closeAtMs, fd3.closeAtMs) <= life.childCloseAtMs
    && life.childCloseAtMs <= life.groupAbsenceAtMs
    && life.groupAbsenceAtMs <= life.callbacksSealedAtMs
    && life.callbacksSealedAtMs <= life.quiescenceAtMs
    && life.quiescenceAtMs <= life.finalAtMs && life.finalAtMs <= endedAtMs;
  if (!causal) return 'TIMELINE_INVALID';
  if (life.termSentAtMs !== null && (life.termSentAtMs < life.childSettledAtMs
    || life.termSentAtMs > life.childCloseAtMs || life.termSentAtMs > life.finalAtMs)) {
    return 'TIMELINE_INVALID';
  }
  if (life.killSentAtMs !== null && (life.termSentAtMs === null
    || life.killSentAtMs < life.termSentAtMs + ATTEMPT5_DARWIN_SUPERVISION_LIMITS.termGraceMs
    || life.killSentAtMs > life.childCloseAtMs || life.killSentAtMs > life.finalAtMs)) {
    return 'TIMELINE_INVALID';
  }
  return null;
}

export function createAttempt5DarwinSupervisionCore(configuration) {
  const config = closedRecord(configuration, ['monotonicNow', 'observeSupervision']);
  if (!config || typeof config.monotonicNow !== 'function' || utilTypes.isProxy(config.monotonicNow)
    || typeof config.observeSupervision !== 'function' || utilTypes.isProxy(config.observeSupervision)) {
    throw new TypeError('DARWIN_SUPERVISION_CONFIG_INVALID');
  }
  let attempted = false;
  return Object.freeze({
    async superviseOwnedChild(untrustedRequest) {
      if (attempted) return blocked('SUPERVISION_ALREADY_ATTEMPTED');
      const request = parseRequest(untrustedRequest);
      if (!request) return blocked('SUPERVISION_REQUEST_INVALID');
      attempted = true;
      const startedAtMs = safeNow(config.monotonicNow);
      if (startedAtMs === null) return blocked('MONOTONIC_CLOCK_INVALID');
      const cutoffs = deepFreeze({ handshakeMs: startedAtMs + ATTEMPT5_DARWIN_SUPERVISION_LIMITS.handshakeMs,
        childMs: startedAtMs + ATTEMPT5_DARWIN_SUPERVISION_LIMITS.childMs,
        finalizationMs: startedAtMs + ATTEMPT5_DARWIN_SUPERVISION_LIMITS.totalMs
          - ATTEMPT5_DARWIN_SUPERVISION_LIMITS.finalizationMs,
        totalMs: startedAtMs + ATTEMPT5_DARWIN_SUPERVISION_LIMITS.totalMs });
      const observed = await observe(config.observeSupervision, deepFreeze({
        generation: 1, absoluteCutoffs: cutoffs, limits: ATTEMPT5_DARWIN_SUPERVISION_LIMITS,
        childIdentityDigest: request.childIdentityDigest, groupIdentityDigest: request.groupIdentityDigest,
      }));
      const transcript = parseTranscript(observed);
      if (!transcript) return blocked('SUPERVISION_TRANSCRIPT_INVALID');
      if (transcript.lifecycle.generation !== 1) return blocked('GENERATION_MISMATCH', transcript);
      const endedAtMs = safeNow(config.monotonicNow);
      if (endedAtMs === null || endedAtMs < startedAtMs) return blocked('MONOTONIC_CLOCK_INVALID', transcript);
      const timeFailure = timestampReason(startedAtMs, endedAtMs, cutoffs, transcript);
      if (timeFailure) return blocked(timeFailure, transcript,
        timeFailure.endsWith('DEADLINE_EXCEEDED'));
      const { stdout, stderr, fd3 } = transcript.transport;
      const life = transcript.lifecycle;
      if (stdout.encoding.valid !== true || stderr.encoding.valid !== true || fd3.encoding.valid !== true) {
        return blocked('TRANSPORT_ENCODING_UNPROVEN', transcript);
      }
      if (stdout.framing.singleJsonLine !== true || stdout.framing.bytesAfterNewline !== 0
        || stdout.framing.duplicateKeys !== false) {
        return blocked('STDOUT_FRAMING_UNPROVEN', transcript);
      }
      if (stdout.wireValidation.validated !== true) return blocked('HELPER_WIRE_UNPROVEN', transcript);
      if (fd3.framing.exact !== true || fd3.framing.handshakeValidated !== true) {
        return blocked('FD3_FRAMING_UNPROVEN', transcript);
      }
      if (stdout.drainedToClose !== true || stderr.drainedToClose !== true
        || fd3.drainedToClose !== true) return blocked('DRAIN_UNPROVEN', transcript);
      if (stdout.bytes > ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputBytes
        || stderr.bytes > ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputBytes
        || fd3.bytes > ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputBytes
        || stdout.chunks > ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputChunks
        || stderr.chunks > ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputChunks
        || fd3.chunks > ATTEMPT5_DARWIN_SUPERVISION_LIMITS.outputChunks) {
        return blocked('OUTPUT_LIMIT_EXCEEDED', transcript);
      }
      if (stderr.empty !== true || stderr.bytes !== 0 || stderr.chunks !== 0) {
        return blocked('STDERR_NOT_EMPTY', transcript);
      }
      if (stdout.bytesAfterClose !== 0 || stderr.bytesAfterClose !== 0 || fd3.bytesAfterClose !== 0) {
        return blocked('LATE_BYTES_OBSERVED', transcript);
      }
      if (life.stableGroupAbsence !== true) return blocked('GROUP_ABSENCE_UNPROVEN', transcript);
      if (life.lateCallbacksRejected !== true) return blocked('CALLBACK_SEAL_UNPROVEN', transcript);
      return output('SUPERVISION_CLOSED_NOT_AUTHORIZED', null, {
        stdoutBytes: stdout.bytes, stdoutChunks: stdout.chunks, stderrBytes: 0, fd3Bytes: fd3.bytes,
        childClosed: true, groupStopped: true, stdoutClosed: true, stderrClosed: true,
        fd3Closed: true, callbacksSealed: true, quiescent: true, deadlineExceeded: false,
      });
    },
  });
}

export function createAttempt5DarwinSupervisionWrapper(configuration) {
  if (configuration !== undefined) throw new TypeError('DARWIN_SUPERVISION_WRAPPER_OVERRIDE_FORBIDDEN');
  return Object.freeze({ async superviseOwnedChild() {
    return blocked('SUPERVISION_WRAPPER_UNCONNECTED');
  } });
}
