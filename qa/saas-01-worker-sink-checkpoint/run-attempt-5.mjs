import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUDGETS, CAPS, encodeFrame, reviewApprovalMatches, validateFrame } from './attempt5-supervisor.mjs';

// Static owner contract only. This module deliberately has no filesystem,
// process, timer, runtime, fixture, converter or child-process adapter.
export const ATTEMPT5_COMMAND = 'node qa/saas-01-worker-sink-checkpoint/run-attempt-5.mjs';
export const ATTEMPT5_LOCK_PATH = 'qa/saas-01-worker-sink-checkpoint/.attempt-5.lock';
export const ATTEMPT5_PREPARATION = Object.freeze({ status: 'PREPARATION_ONLY', executionAuthorized: false,
  automaticRerunAllowed: false, finalExecutablePreparationApproved: false });
const DIGEST = /^[a-f0-9]{64}$/;
const OWNER = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const ROLES = Object.freeze(['Architect', 'QA']);
const SIGNALS = Object.freeze(['SIGINT', 'SIGTERM', 'SIGKILL']);
const textBytes = value => new TextEncoder().encode(value).byteLength;
const sha = value => createHash('sha256').update(value).digest('hex');
const integer = value => Number.isSafeInteger(value) && value >= 0;

function closed(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getOwnPropertySymbols(value).length !== 0) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const names = Object.keys(descriptors).sort();
  if (names.join('\0') !== [...keys].sort().join('\0')) return false;
  return names.every(key => Object.hasOwn(descriptors[key], 'value'));
}

function data(value, keys) {
  return closed(value, keys) ? Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(value, key).value])) : null;
}

function arrayData(value) {
  if (!Array.isArray(value) || Object.getOwnPropertySymbols(value).length) return null;
  const descriptors = Object.getOwnPropertyDescriptors(value), length = descriptors.length?.value;
  if (!integer(length) || Object.keys(descriptors).length !== length + 1) return null;
  const result = [];
  for (let index = 0; index < length; index++) {
    const descriptor = descriptors[String(index)];
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return null;
    result.push(descriptor.value);
  }
  return result;
}

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Number.isSafeInteger(value)) return String(value);
  if (Array.isArray(value)) {
    const values = arrayData(value);
    if (!values) throw Error('CANONICAL_INVALID');
    return `[${values.map(canonical).join(',')}]`;
  }
  if (!value || typeof value !== 'object' || Object.getOwnPropertySymbols(value).length) throw Error('CANONICAL_INVALID');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Object.keys(descriptors).sort();
  if (!keys.every(key => Object.hasOwn(descriptors[key], 'value'))) throw Error('CANONICAL_INVALID');
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(descriptors[key].value)}`).join(',')}}`;
}

function validPath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 240 && !value.startsWith('/')
    && !value.includes('\\') && !value.split('/').some(part => !part || part === '.' || part === '..');
}

function fileRow(value) {
  const row = data(value, ['path', 'bytes', 'sha256', 'realpath', 'type', 'symlink']);
  return row && validPath(row.path) && validPath(row.realpath) && integer(row.bytes) && DIGEST.test(row.sha256)
    && row.type === 'file' && row.symlink === false ? row : null;
}

function bytewise(left, right) {
  const a = new TextEncoder().encode(left), b = new TextEncoder().encode(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return a.length - b.length;
}

function normalizedFiles(value) {
  const values = arrayData(value);
  if (!values || values.length === 0) throw Error('FREEZE_INVALID');
  const rows = values.map(fileRow);
  if (rows.some(row => !row)) throw Error('FREEZE_INVALID');
  rows.sort((left, right) => bytewise(left.path, right.path));
  if (new Set(rows.map(row => row.path)).size !== rows.length) throw Error('FREEZE_INVALID');
  if (new Set(rows.map(row => row.realpath)).size !== rows.length) throw Error('FREEZE_INVALID');
  return rows;
}

/** Canonical source digest is the ordered path -> {sha256,bytes} map. */
export function computeSourceFreezeSha256(value) {
  const entries = normalizedFiles(value).map(row => [row.path, { bytes: row.bytes, sha256: row.sha256 }]);
  return sha(canonical(Object.fromEntries(entries)));
}

export function computeReviewSetSha256(value) {
  const reviews = arrayData(value);
  if (!reviews || reviews.length !== 2) throw Error('REVIEWS_INVALID');
  return sha(canonical(value));
}

export function compareFreeze(expected, observed) {
  let left, right;
  try { left = normalizedFiles(expected); right = normalizedFiles(observed); } catch { return { status: 'MISMATCH', drift: ['SCHEMA'] }; }
  const before = new Map(left.map(row => [row.path, row]));
  const after = new Map(right.map(row => [row.path, row]));
  const drift = [];
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    if (!before.has(path)) drift.push(`EXTRA:${path}`);
    else if (!after.has(path)) drift.push(`MISSING:${path}`);
    else if (canonical(before.get(path)) !== canonical(after.get(path))) drift.push(`CHANGED:${path}`);
  }
  return { status: drift.length ? 'MISMATCH' : 'MATCH', drift: drift.sort() };
}

function sealRecord(value) {
  const row = data(value, ['v', 'attemptId', 'status', 'command', 'sourceFreezeSha256', 'reviewSetSha256',
    'authorization', 'executionAuthorized', 'automaticRerunAllowed']);
  return row && row.v === 5 && row.attemptId === 'attempt-5' && row.status === 'SEALED'
    && row.command === ATTEMPT5_COMMAND && DIGEST.test(row.sourceFreezeSha256) && DIGEST.test(row.reviewSetSha256)
    && row.executionAuthorized === true && row.automaticRerunAllowed === false ? row : null;
}

function authorizationRecord(value) {
  const row = data(value, ['kind', 'ownerId', 'command', 'sourceFreezeSha256', 'reviewSetSha256', 'authorized', 'oneShot']);
  return row && row.kind === 'OWNER_ONE_SHOT' && OWNER.test(row.ownerId) && row.command === ATTEMPT5_COMMAND
    && DIGEST.test(row.sourceFreezeSha256) && DIGEST.test(row.reviewSetSha256)
    && row.authorized === true && row.oneShot === true ? row : null;
}

export function validateExecutionEnvelope(input) {
  if (!input || input.seal === null || input.seal === undefined) return { ok: false, code: 'SEAL_MISSING' };
  const seal = sealRecord(input.seal);
  if (!seal) return { ok: false, code: 'SEAL_INVALID' };
  if (input.command !== ATTEMPT5_COMMAND || seal.command !== input.command) return { ok: false, code: 'COMMAND_MISMATCH' };
  let sourceFreezeSha256;
  try { sourceFreezeSha256 = computeSourceFreezeSha256(input.freeze); } catch { return { ok: false, code: 'FREEZE_INVALID' }; }
  if (sourceFreezeSha256 !== seal.sourceFreezeSha256 || compareFreeze(input.freeze, input.observed).status !== 'MATCH')
    return { ok: false, code: 'FREEZE_MISMATCH' };
  const reviews = arrayData(input.reviews);
  if (!reviews || reviews.length !== ROLES.length
    || !ROLES.every((role, index) => reviewApprovalMatches({ review: reviews[index], role, sourceFreezeSha256 })))
    return { ok: false, code: 'REVIEWS_INVALID' };
  let reviewSetSha256;
  try { reviewSetSha256 = computeReviewSetSha256(reviews); } catch { return { ok: false, code: 'REVIEWS_INVALID' }; }
  if (reviewSetSha256 !== seal.reviewSetSha256) return { ok: false, code: 'REVIEW_SET_MISMATCH' };
  const authorization = authorizationRecord(seal.authorization);
  if (!authorization || authorization.sourceFreezeSha256 !== sourceFreezeSha256
    || authorization.reviewSetSha256 !== reviewSetSha256 || authorization.command !== input.command)
    return { ok: false, code: 'AUTHORIZATION_INVALID' };
  return { ok: true, code: 'AUTHORIZED', sourceFreezeSha256, reviewSetSha256, ownerId: authorization.ownerId };
}

export function createLockPlan(authorization, path) {
  if (!authorization?.ok || authorization.code !== 'AUTHORIZED' || path !== ATTEMPT5_LOCK_PATH)
    throw Error('LOCK_PLAN_INVALID');
  return { path, flags: 'wx', mode: 0o600, fsyncFile: true, fsyncDirectory: true, retain: 'ALWAYS', attemptId: 'attempt-5',
    ownerId: authorization.ownerId, sourceFreezeSha256: authorization.sourceFreezeSha256,
    reviewSetSha256: authorization.reviewSetSha256, automaticRerunAllowed: false };
}

export function createLockState() {
  return { acquired: false, durable: false, retained: false, terminal: null, failure: null };
}

export function lockEvent(prior, event) {
  const next = structuredClone(prior), kind = Object.getOwnPropertyDescriptor(event ?? {}, 'kind')?.value;
  if (next.failure) return next;
  if (kind === 'CONTENDED' && closed(event, ['kind'])) next.failure = 'LOCK_ALREADY_EXISTS';
  else if (kind === 'ACQUIRED' && closed(event, ['kind']) && !next.acquired) next.acquired = true;
  else if (kind === 'DURABLE' && closed(event, ['kind']) && next.acquired && !next.durable) next.durable = true;
  else if (kind === 'TERMINAL' && closed(event, ['kind', 'status']) && next.durable && ['PASS', 'RED'].includes(event.status)) {
    next.terminal = event.status; next.retained = true;
  } else if (kind === 'REMOVE') next.failure = 'LOCK_REMOVAL_FORBIDDEN';
  else next.failure = 'LOCK_EVENT_INVALID';
  return next;
}

function handshakePayload(value) {
  const row = data(value, ['v', 'attemptId', 'role', 'ownerId', 'tempRoot', 'sourceFreezeSha256', 'reviewSetSha256', 'nonce', 'capability']);
  return row && row.v === 5 && row.attemptId === 'attempt-5' && ['COORDINATOR', 'RUNTIME'].includes(row.role)
    && OWNER.test(row.ownerId) && typeof row.tempRoot === 'string' && row.tempRoot.startsWith('/')
    && DIGEST.test(row.sourceFreezeSha256) && DIGEST.test(row.reviewSetSha256)
    && DIGEST.test(row.nonce) && DIGEST.test(row.capability) && row.nonce !== row.capability ? row : null;
}

const handshakeProof = (phase, payload) => sha(canonical({ phase, payload }));

export function createHandshake(payload, binding) {
  const accepted = handshakePayload(payload);
  if (!accepted) throw Error('HANDSHAKE_PAYLOAD_INVALID');
  const linked = data(binding, ['rootPlan', 'authorization']);
  const authorization = linked && data(linked.authorization,
    ['ok', 'code', 'sourceFreezeSha256', 'reviewSetSha256', 'ownerId']);
  if (!authorization || authorization.ok !== true || authorization.code !== 'AUTHORIZED'
    || !rootMatchesAuthorization(linked.rootPlan, authorization) || accepted.tempRoot !== linked.rootPlan.rootRealpath
    || accepted.ownerId !== authorization.ownerId || accepted.sourceFreezeSha256 !== authorization.sourceFreezeSha256
    || accepted.reviewSetSha256 !== authorization.reviewSetSha256) throw Error('HANDSHAKE_ROOT_INVALID');
  return { phase: 'EXPECT_PAYLOAD', expected: structuredClone(accepted), expectedAck: handshakeProof('ACK', accepted),
    expectedConfirm: handshakeProof('CONFIRM', accepted), rootIdentity: { rootRealpath: linked.rootPlan.rootRealpath,
      dev: linked.rootPlan.dev, ino: linked.rootPlan.ino }, failure: null, consumed: false };
}

export function handshakeEvent(prior, event) {
  const next = structuredClone(prior), kind = Object.getOwnPropertyDescriptor(event ?? {}, 'kind')?.value;
  const fail = code => { next.failure ??= code; next.phase = 'FAILED'; return next; };
  if (next.failure) return next;
  if (next.consumed || next.phase === 'CONSUMED') return fail('HANDSHAKE_REPLAY');
  if (kind === 'ENV_ONLY') return fail('HANDSHAKE_ENV_FORBIDDEN');
  if (kind === 'EXTRA_BYTES') return fail('HANDSHAKE_EXTRA_BYTES');
  if (kind === 'TIMEOUT') return fail('HANDSHAKE_TIMEOUT');
  if (kind === 'RECEIVE') {
    const row = data(event, ['kind', 'fd', 'fdKind', 'payload']);
    const payload = row && handshakePayload(row.payload);
    if (!row || next.phase !== 'EXPECT_PAYLOAD' || row.fd !== 3 || !['PIPE', 'SOCKET'].includes(row.fdKind)) return fail('HANDSHAKE_CHANNEL_INVALID');
    if (!payload || canonical(payload) !== canonical(next.expected)) return fail('HANDSHAKE_PAYLOAD_MISMATCH');
    next.phase = 'ACK_READY'; return next;
  }
  if (kind === 'ACK_SENT') {
    const row = data(event, ['kind', 'proof']);
    if (!row || next.phase !== 'ACK_READY' || row.proof !== next.expectedAck) return fail('HANDSHAKE_ACK_INVALID');
    next.phase = 'EXPECT_CONFIRM'; return next;
  }
  if (kind === 'CONFIRM') {
    const row = data(event, ['kind', 'proof']);
    if (!row || next.phase !== 'EXPECT_CONFIRM' || row.proof !== next.expectedConfirm) return fail('HANDSHAKE_CONFIRM_INVALID');
    next.phase = 'CONFIRMED'; return next;
  }
  if (kind === 'CLOSE') {
    const row = data(event, ['kind', 'fd']);
    if (!row || next.phase !== 'CONFIRMED' || row.fd !== 3) return fail('HANDSHAKE_CLOSE_INVALID');
    next.phase = 'CONSUMED'; next.consumed = true; return next;
  }
  return fail('HANDSHAKE_EVENT_INVALID');
}

const FD4_RESERVATIONS = Object.freeze(['local:failure', 'local:control:1', 'local:control:2', 'local:control:3',
  'owner:1', 'owner:2', 'owner:3']);
const FD4_RELEASE_ORDER = Object.freeze([
  Object.freeze({ kind: 'RECONCILE', key: 'local:failure', transition: 'NO_FAILURE', channel: null, seq: 0 }),
  Object.freeze({ kind: 'RELEASE', key: 'local:control:1', transition: 'FINALIZATION_ENTER', channel: 'control', seq: 1 }),
  Object.freeze({ kind: 'RELEASE', key: 'local:control:2', transition: 'VALIDATE', channel: 'control', seq: 2 }),
  Object.freeze({ kind: 'RELEASE', key: 'local:control:3', transition: 'COMMIT', channel: 'control', seq: 3 }),
  Object.freeze({ kind: 'RELEASE', key: 'owner:1', transition: 'COORDINATOR_STOPPED', channel: 'owner', seq: 1 }),
  Object.freeze({ kind: 'RELEASE', key: 'owner:2', transition: 'COMPLETION', channel: 'owner', seq: 2 }),
  Object.freeze({ kind: 'RELEASE', key: 'owner:3', transition: 'TERMINAL', channel: 'owner', seq: 3 }),
]);

export function createFd4State() {
  return { v: 5, attemptId: 'attempt-5', sealed: false, sequences: { progress: 0, diagnostic: 0 }, durableAcks: [], durableFrames: [],
    ledger: { events: 0, totalBytes: 0, reservations: [...FD4_RESERVATIONS], releasedReservations: [] }, failure: null };
}

function decodeDurableFrame(raw, channels) {
  if (typeof raw !== 'string' || !raw.endsWith('\n') || textBytes(raw) > CAPS.eventBytes + 1) return null;
  try {
    const frame = JSON.parse(raw.slice(0, -1));
    return validateFrame(frame) && channels.includes(frame.channel) && `${encodeFrame(frame)}\n` === raw ? frame : null;
  } catch { return null; }
}

export function validateFd4State(value) {
  const row = data(value, ['v', 'attemptId', 'sealed', 'sequences', 'durableAcks', 'durableFrames', 'ledger', 'failure']);
  if (!row || row.v !== 5 || row.attemptId !== 'attempt-5' || typeof row.sealed !== 'boolean') return false;
  const sequences = data(row.sequences, ['progress', 'diagnostic']), acks = arrayData(row.durableAcks);
  const durable = arrayData(row.durableFrames);
  const ledger = data(row.ledger, ['events', 'totalBytes', 'reservations', 'releasedReservations']);
  const reservations = ledger && arrayData(ledger.reservations), released = ledger && arrayData(ledger.releasedReservations);
  const failures = [null, 'FD4_EVENT_INVALID', 'FD4_PROTOCOL_CLOSED', 'FD4_OVERFLOW', 'FD4_RESERVATION_INVALID',
    'FD4_RESERVATIONS_OPEN', 'FD4_INPUT_INVALID', 'FD4_SEQUENCE_INVALID', 'FD4_ACK_FAILED', 'FD4_FSYNC_FAILED',
    'FD4_WRITE_FAILED', 'FD4_STATE_INVALID', 'FD4_RECONCILIATION_INVALID', 'FD4_CAUSAL_ORDER_INVALID'];
  if (!sequences || !integer(sequences.progress) || !integer(sequences.diagnostic)
    || sequences.progress > 38 || sequences.diagnostic > 19 || !acks || !durable || !ledger || !reservations || !released
    || !integer(ledger.events) || !integer(ledger.totalBytes) || !failures.includes(row.failure)) return false;
  const expectedAcks = [...Array.from({ length: sequences.progress }, (_, index) => `progress:${index + 1}`),
    ...Array.from({ length: sequences.diagnostic }, (_, index) => `diagnostic:${index + 1}`)];
  if (!acks.every(key => typeof key === 'string') || new Set(acks).size !== acks.length || acks.length !== expectedAcks.length
    || !expectedAcks.every(key => acks.includes(key))) return false;
  const durableRows = durable.map(item => data(item, ['key', 'raw']));
  const childFrames = durableRows.map(item => item && decodeDurableFrame(item.raw, ['progress', 'diagnostic']));
  if (durableRows.some((item, index) => !item || !childFrames[index]
    || item.key !== `${childFrames[index].channel}:${childFrames[index].seq}`
    || item.key !== acks[index])) return false;
  const releaseRows = released.map(item => data(item, ['kind', 'key', 'transition', 'quantity', 'raw']));
  if (!reservations.every(key => typeof key === 'string' && FD4_RESERVATIONS.includes(key))
    || releaseRows.some((item, index) => {
      const expected = FD4_RELEASE_ORDER[index];
      if (!item || !expected || item.kind !== expected.kind || item.key !== expected.key
        || item.transition !== expected.transition || item.quantity !== (item.kind === 'RELEASE' ? 1 : 0)) return true;
      if (item.kind === 'RECONCILE') return item.raw !== null;
      const frame = decodeDurableFrame(item.raw, ['control', 'owner']);
      return !frame || frame.channel !== expected.channel || frame.seq !== expected.seq || frame.kind !== expected.transition;
    })) return false;
  const releasedKeys = releaseRows.map(item => item.key), allReservations = [...reservations, ...releasedKeys];
  const releasedEvents = releaseRows.reduce((sum, item) => sum + item.quantity, 0);
  const childBytes = durableRows.reduce((sum, item) => sum + textBytes(item.raw), 0);
  const releasedBytes = releaseRows.reduce((sum, item) => sum + (typeof item.raw === 'string' ? textBytes(item.raw) : 0), 0);
  const derivedEvents = durableRows.length + releasedEvents, derivedBytes = childBytes + releasedBytes;
  if (new Set(allReservations).size !== FD4_RESERVATIONS.length
    || [...allReservations].sort(bytewise).join('\0') !== [...FD4_RESERVATIONS].sort(bytewise).join('\0')
    || ledger.events < derivedEvents || ledger.totalBytes < derivedBytes
    || (row.failure === null && (ledger.events > CAPS.events || ledger.totalBytes > CAPS.totalBytes))) return false;
  if (row.sealed) return row.failure === null && reservations.length === 0 && sequences.progress === 38
    && sequences.diagnostic === 18 && ledger.events === 62 && releasedEvents === 6
    && durableRows.length === 56 && releaseRows.length === 7 && ledger.totalBytes === derivedBytes;
  return true;
}

export function fd4StateEvent(prior, event) {
  if (!validateFd4State(prior)) {
    const failed = createFd4State(); failed.failure = 'FD4_STATE_INVALID'; return failed;
  }
  const next = structuredClone(prior), kind = Object.getOwnPropertyDescriptor(event ?? {}, 'kind')?.value;
  if (kind === 'INGRESS') {
    const row = data(event, ['kind', 'bytes']);
    if (!row || !integer(row.bytes) || row.bytes <= 0) { next.failure ??= 'FD4_EVENT_INVALID'; return next; }
    next.ledger.events += 1; next.ledger.totalBytes += row.bytes;
    if (next.sealed) next.failure ??= 'FD4_PROTOCOL_CLOSED';
    else if (next.ledger.events > CAPS.events || next.ledger.totalBytes > CAPS.totalBytes) next.failure ??= 'FD4_OVERFLOW';
    return next;
  }
  if (next.failure || next.sealed) { next.failure ??= 'FD4_PROTOCOL_CLOSED'; return next; }
  if (kind === 'RELEASE') {
    const row = data(event, ['kind', 'key', 'frame']);
    const index = row ? next.ledger.reservations.indexOf(row.key) : -1;
    const expected = FD4_RELEASE_ORDER[next.ledger.releasedReservations.length];
    if (!row) next.failure = 'FD4_RESERVATION_INVALID';
    else if (index < 0 || !expected || expected.kind !== 'RELEASE' || row.key !== expected.key)
      next.failure = 'FD4_CAUSAL_ORDER_INVALID';
    else if (next.sequences.progress !== 38 || next.sequences.diagnostic !== 18 || next.durableAcks.length !== 56
      || next.durableFrames.length !== 56) next.failure = 'FD4_CAUSAL_ORDER_INVALID';
    else if (!validateFrame(row.frame) || row.frame.channel !== expected.channel || row.frame.seq !== expected.seq
      || row.frame.kind !== expected.transition)
      next.failure = 'FD4_RESERVATION_INVALID';
    else {
      const raw = `${encodeFrame(row.frame)}\n`, release = { kind: 'RELEASE', key: row.key,
        transition: expected.transition, quantity: 1, raw };
      next.ledger.reservations.splice(index, 1); next.ledger.releasedReservations.push(release);
      next.ledger.events += 1; next.ledger.totalBytes += textBytes(raw);
      if (next.ledger.events > CAPS.events || next.ledger.totalBytes > CAPS.totalBytes) next.failure = 'FD4_OVERFLOW';
    }
  } else if (kind === 'RECONCILE') {
    const row = data(event, ['kind', 'key', 'transition']);
    const index = row ? next.ledger.reservations.indexOf(row.key) : -1;
    const expected = FD4_RELEASE_ORDER[next.ledger.releasedReservations.length];
    if (index < 0 || !expected || expected.kind !== 'RECONCILE' || row.key !== expected.key
      || row.transition !== expected.transition || next.sequences.progress !== 38 || next.sequences.diagnostic !== 18
      || next.durableAcks.length !== 56 || next.durableFrames.length !== 56) next.failure = 'FD4_CAUSAL_ORDER_INVALID';
    else {
      next.ledger.reservations.splice(index, 1); next.ledger.releasedReservations.push({ kind: 'RECONCILE',
        key: row.key, transition: row.transition, quantity: 0, raw: null });
    }
  } else if (kind === 'SEAL' && closed(event, ['kind'])) {
    if (next.ledger.reservations.length) next.failure = 'FD4_RESERVATIONS_OPEN';
    else {
      next.sealed = true;
      if (!validateFd4State(next)) { next.sealed = false; next.failure = 'FD4_RECONCILIATION_INVALID'; }
    }
  } else next.failure = 'FD4_EVENT_INVALID';
  return next;
}

/** fd4 contract: debit ingress -> sequence -> complete newline write -> fsync -> one ACK. */
export async function persistFd4Frame(prior, frame, adapters) {
  const valid = validateFrame(frame) && ['progress', 'diagnostic'].includes(frame.channel);
  let raw = null;
  if (valid) raw = `${encodeFrame(frame)}\n`;
  let state = fd4StateEvent(prior, { kind: 'INGRESS', bytes: raw ? textBytes(raw) : CAPS.eventBytes + 1 });
  if (state.failure) return { ok: false, durable: false, acked: false, code: state.failure, state };
  if (!valid || !adapters || !['write', 'fsync', 'sendAck'].every(key => typeof adapters[key] === 'function')) {
    state.failure = 'FD4_INPUT_INVALID'; return { ok: false, durable: false, acked: false, code: state.failure, state };
  }
  const key = `${frame.channel}:${frame.seq}`, expected = state.sequences[frame.channel] + 1;
  if (frame.seq !== expected || state.durableAcks.includes(key)) {
    state.failure = 'FD4_SEQUENCE_INVALID'; return { ok: false, durable: false, acked: false, code: state.failure, state };
  }
  const total = textBytes(raw); let offset = 0, durable = false;
  try {
    while (offset < total) {
      const written = await adapters.write(raw, offset);
      if (!Number.isSafeInteger(written) || written <= 0 || offset + written > total) throw Error('WRITE_FAILED');
      offset += written;
    }
    await adapters.fsync(); durable = true;
    await adapters.sendAck({ v: 5, attemptId: 'attempt-5', channel: 'ack', targetChannel: frame.channel, seq: frame.seq });
    state.sequences[frame.channel] = frame.seq; state.durableAcks.push(key); state.durableFrames.push({ key, raw });
    return { ok: true, durable: true, acked: true, code: 'NONE', bytes: total, state };
  } catch {
    state.failure = offset === total ? (durable ? 'FD4_ACK_FAILED' : 'FD4_FSYNC_FAILED') : 'FD4_WRITE_FAILED';
    return { ok: false, durable, acked: false, code: state.failure, state };
  }
}

export function createStreamState(marker) {
  if (typeof marker !== 'string' || !marker.length || textBytes(marker) > CAPS.outputBytes) throw Error('STREAM_MARKER_INVALID');
  return { marker, stdout: '', stderr: '', bytes: { stdout: 0, stderr: 0 }, chunks: { stdout: 0, stderr: 0 },
    end: { stdout: false, stderr: false }, close: { stdout: false, stderr: false }, failure: null, valid: false };
}

export function streamEvent(prior, event) {
  const next = structuredClone(prior), row = data(event, event?.kind === 'DATA' ? ['kind', 'channel', 'text'] : ['kind', 'channel']);
  if (!row || !['stdout', 'stderr'].includes(row.channel)) { next.failure ??= 'STREAM_EVENT_INVALID'; return next; }
  if (row.kind === 'DATA') {
    if (typeof row.text !== 'string') next.failure ??= 'STREAM_EVENT_INVALID';
    else {
      const count = textBytes(row.text), failedBeforeIngress = next.failure !== null;
      next.bytes[row.channel] = Math.min(Number.MAX_SAFE_INTEGER, next.bytes[row.channel] + count);
      next.chunks[row.channel] = Math.min(Number.MAX_SAFE_INTEGER, next.chunks[row.channel] + 1);
      if (!failedBeforeIngress && (next.bytes[row.channel] > CAPS.outputBytes || next.chunks[row.channel] > CAPS.outputChunks))
        next.failure = 'STREAM_OVERFLOW';
      else if (!failedBeforeIngress && row.channel === 'stderr' && count > 0) next.failure = 'STDERR_NOT_EMPTY';
      else if (!failedBeforeIngress) next[row.channel] += row.text;
    }
  } else if (row.kind === 'END') next.end[row.channel] = true;
  else if (row.kind === 'CLOSE' && next.end[row.channel]) next.close[row.channel] = true;
  else next.failure ??= 'STREAM_ORDER_INVALID';
  next.valid = next.failure === null && next.stdout === next.marker && next.stderr === ''
    && Object.values(next.end).every(Boolean) && Object.values(next.close).every(Boolean);
  return next;
}

export function createOwnerLifecycle(token) {
  if (!Number.isSafeInteger(token) || token <= 0) throw Error('LIFECYCLE_TOKEN_INVALID');
  return { token, pid: null, pgid: null, spawned: false, spawnFailed: false, exited: false, code: null, signal: null,
    directStopped: false, stdoutEnd: false, stdoutClose: false, stderrEnd: false, stderrClose: false,
    disconnected: false, drained: false, groupStopped: false, sealed: false, termination: [], lateCallbacks: 0, failure: null };
}

const lifecycleQuiescent = state => state.spawned && state.exited && state.directStopped && state.stdoutEnd && state.stdoutClose
  && state.stderrEnd && state.stderrClose && state.disconnected && state.drained;
const LIFECYCLE_OBSERVATIONS = Object.freeze(['STDOUT_END', 'STDOUT_CLOSE', 'STDERR_END', 'STDERR_CLOSE', 'DISCONNECT', 'DRAINED']);

export function ownerLifecycleEvent(prior, event) {
  const next = structuredClone(prior), kind = Object.getOwnPropertyDescriptor(event ?? {}, 'kind')?.value;
  if (!event || event.token !== next.token) { next.lateCallbacks += 1; next.failure ??= 'LATE_CALLBACK'; return next; }
  if (next.sealed) { next.failure ??= 'LIFECYCLE_SEALED'; return next; }
  if (next.groupStopped && !LIFECYCLE_OBSERVATIONS.includes(kind)) {
    next.failure ??= 'LIFECYCLE_FUNCTIONAL_AFTER_GROUP_STOP'; return next;
  }
  if (kind === 'SPAWN') {
    if (next.spawned || next.spawnFailed) next.failure ??= 'DUPLICATE_SPAWN';
    else if (closed(event, ['kind', 'token', 'pid', 'pgid']) && integer(event.pid) && event.pid > 0 && event.pgid === event.pid) {
      next.spawned = true; next.pid = event.pid; next.pgid = event.pgid;
    } else next.failure ??= 'LIFECYCLE_EVENT_INVALID';
    return next;
  }
  if (kind === 'SPAWN_ERROR') {
    if (!closed(event, ['kind', 'token']) || next.spawned || next.spawnFailed) next.failure ??= 'DUPLICATE_SPAWN';
    else { next.spawnFailed = true; next.failure ??= 'SPAWN_FAILED'; }
    return next;
  }
  if (!next.spawned) { next.failure ??= 'LIFECYCLE_ORDER_INVALID'; return next; }
  if (kind === 'EXIT' && closed(event, ['kind', 'token', 'code', 'signal']) && !next.exited
    && (event.code === null || integer(event.code)) && (event.signal === null || SIGNALS.includes(event.signal))) {
    next.exited = true; next.code = event.code; next.signal = event.signal;
    if (event.code !== 0 || event.signal !== null) next.failure ??= 'CHILD_FAILED';
  } else if (kind === 'EXIT' && next.exited) next.failure ??= 'DUPLICATE_EXIT';
  else if (kind === 'DIRECT_STOPPED' && closed(event, ['kind', 'token']) && next.exited) next.directStopped = true;
  else if (kind === 'STDOUT_END' && closed(event, ['kind', 'token']) && !next.stdoutEnd) next.stdoutEnd = true;
  else if (kind === 'STDOUT_CLOSE' && closed(event, ['kind', 'token']) && next.stdoutEnd && !next.stdoutClose) next.stdoutClose = true;
  else if (kind === 'STDERR_END' && closed(event, ['kind', 'token']) && !next.stderrEnd) next.stderrEnd = true;
  else if (kind === 'STDERR_CLOSE' && closed(event, ['kind', 'token']) && next.stderrEnd && !next.stderrClose) next.stderrClose = true;
  else if (kind === 'DISCONNECT' && closed(event, ['kind', 'token']) && !next.disconnected) next.disconnected = true;
  else if (kind === 'DRAINED' && closed(event, ['kind', 'token']) && !next.drained) next.drained = true;
  else if (kind === 'GROUP_STOPPED' && closed(event, ['kind', 'token', 'observed'])
    && event.observed === true && next.directStopped && !next.groupStopped) next.groupStopped = true;
  else if (kind === 'TERMINATION' && closed(event, ['kind', 'token', 'signal', 'state'])
    && ['SIGTERM', 'SIGKILL'].includes(event.signal) && ['REQUESTED', 'SENT', 'OBSERVED_STOPPED'].includes(event.state)) {
    next.termination.push({ signal: event.signal, state: event.state });
    if (event.state === 'OBSERVED_STOPPED' && next.directStopped) next.groupStopped = true;
  } else next.failure ??= 'LIFECYCLE_ORDER_INVALID';
  if (next.groupStopped && lifecycleQuiescent(next)) next.sealed = true;
  return next;
}

export function ownerLifecycleOutcome(state) {
  const quiescent = lifecycleQuiescent(state);
  const failure = state.failure ?? (!quiescent ? 'QUIESCENCE_UNCONFIRMED' : !state.groupStopped ? 'GROUP_STOP_UNCONFIRMED' : null);
  return { ready: failure === null, quiescent, groupStopped: state.groupStopped, failure };
}

export function createDeadlines(globalStartedAt, childStartedAt) {
  if (!integer(globalStartedAt) || !integer(childStartedAt) || childStartedAt < globalStartedAt) throw Error('DEADLINES_INVALID');
  return { globalStartedAt, childStartedAt, global: globalStartedAt + BUDGETS.global,
    preflight: globalStartedAt + BUDGETS.preflight, child: childStartedAt + BUDGETS.childCutoff };
}

export function availableMs(phase, now, phaseStartedAt, deadlines) {
  if (!['preflight', 'workload', 'cleanup', 'resultWrite', 'externalFinalization'].includes(phase)
    || !integer(now) || !integer(phaseStartedAt) || phaseStartedAt > now) throw Error('DEADLINES_INVALID');
  const phaseEnd = phaseStartedAt + BUDGETS[phase];
  const globalEnd = deadlines.global - (phase === 'externalFinalization' ? BUDGETS.externalExitReserve : 0);
  const domainEnd = phase === 'preflight' ? deadlines.preflight
    : phase === 'externalFinalization' ? globalEnd : deadlines.child;
  return Math.max(0, Math.min(phaseEnd, globalEnd, domainEnd) - now);
}

export function createSettlement() {
  return { status: 'PENDING', value: null, pending: true, cancelled: 'NOT_OBSERVED', timedOut: false, late: [] };
}

export function settlementEvent(prior, event) {
  const next = structuredClone(prior), kind = Object.getOwnPropertyDescriptor(event ?? {}, 'kind')?.value;
  if (!['COMPLETE', 'TIMEOUT'].includes(kind)) throw Error('SETTLEMENT_INVALID');
  const keys = kind === 'COMPLETE' ? ['kind', 'observedAt', 'deadline', 'value'] : ['kind', 'observedAt', 'deadline'];
  const row = data(event, keys);
  if (!row || !integer(row.observedAt) || !integer(row.deadline)) throw Error('SETTLEMENT_INVALID');
  if (next.status !== 'PENDING') { next.late.push({ kind, observedAt: row.observedAt }); return next; }
  if (kind === 'COMPLETE' && row.observedAt < row.deadline) {
    next.status = 'COMPLETE'; next.value = row.value; next.pending = false; next.cancelled = 'NOT_APPLICABLE';
  } else {
    next.status = 'DEADLINE'; next.pending = true; next.timedOut = true; next.cancelled = 'NOT_OBSERVED';
  }
  return next;
}

export function validateTempRootPlan(value) {
  const row = data(value, ['trustedAncestor', 'ancestorRealpath', 'root', 'rootRealpath', 'prefix', 'suffix', 'dev', 'ino',
    'directory', 'symlink', 'mode', 'attemptId', 'ownerId', 'sourceFreezeSha256', 'reviewSetSha256']);
  const paths = row && [row.trustedAncestor, row.ancestorRealpath, row.root, row.rootRealpath];
  if (!row || !paths.every(path => typeof path === 'string' && path.startsWith('/') && path !== '/'
    && posix.normalize(path) === path && !path.includes('//')))
    return false;
  const basename = posix.basename(row.rootRealpath);
  return row.prefix === 'folego-worker-sink-attempt5-' && typeof row.suffix === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(row.suffix)
    && row.root === row.rootRealpath && posix.dirname(row.rootRealpath) === row.ancestorRealpath
    && basename === `${row.prefix}${row.suffix}` && integer(row.dev) && integer(row.ino) && row.directory === true
    && row.symlink === false && row.mode === 0o700 && row.attemptId === 'attempt-5' && OWNER.test(row.ownerId)
    && DIGEST.test(row.sourceFreezeSha256) && DIGEST.test(row.reviewSetSha256);
}

export function cleanupRootEligible({ plan, current, groupStopped }) {
  const row = data(current, ['realpath', 'dev', 'ino', 'symlink']);
  return groupStopped === true && validateTempRootPlan(plan) && row && row.realpath === plan.rootRealpath
    && row.dev === plan.dev && row.ino === plan.ino && row.symlink === false;
}

export function finalizationDecision(input) {
  const row = data(input, ['progress', 'diagnostics', 'control', 'owner', 'oracles', 'candidateReady', 'cleanupClosed',
    'groupStopped', 'rootAbsent', 'freeze', 'receiptComplete', 'manifestComplete', 'partialCommit', 'interrupted',
    'timedOut', 'overflow', 'reservations', 'primaryFailure', 'fd4State']);
  const expectedOracles = Array.from({ length: 9 }, (_, index) => `SINK-0${index + 1}`);
  const matches = (value, expected) => {
    const values = arrayData(value);
    return values && values.length === expected.length && values.every((item, index) => item === expected[index]);
  };
  const pass = Boolean(row && row.progress === CAPS.successProgress && row.diagnostics === 18
    && matches(row.control, ['FINALIZATION_ENTER', 'VALIDATE', 'COMMIT'])
    && matches(row.owner, ['COORDINATOR_STOPPED', 'COMPLETION', 'TERMINAL'])
    && matches(row.oracles, expectedOracles) && row.candidateReady === true && row.cleanupClosed === true
    && row.groupStopped === true && row.rootAbsent === true && row.freeze === 'MATCH' && row.receiptComplete === true
    && row.manifestComplete === true && row.partialCommit === false && row.interrupted === false && row.timedOut === false
    && row.overflow === false && row.reservations === 0 && row.primaryFailure === null
    && validateFd4State(row.fd4State) && row.fd4State.sealed === true && row.fd4State.failure === null);
  return pass ? { committedPass: true, status: 'PASS', code: 'NONE' }
    : { committedPass: false, status: 'RED', code: 'FINALIZATION_INCOMPLETE' };
}

function rootMatchesAuthorization(root, authorization) {
  return validateTempRootPlan(root) && root.attemptId === 'attempt-5' && root.ownerId === authorization.ownerId
    && root.sourceFreezeSha256 === authorization.sourceFreezeSha256 && root.reviewSetSha256 === authorization.reviewSetSha256;
}

function coordinationReady(value) {
  const row = data(value, ['status', 'primaryFailure', 'streamValid', 'lifecycleReady', 'fd4Sealed']);
  return Boolean(row && row.status === 'READY' && row.primaryFailure === null && row.streamValid === true
    && row.lifecycleReady === true && row.fd4Sealed === true);
}

/** Composition seam for tests and future reviewed adapters; no defaults exist. */
export async function coordinateSyntheticAttempt(input, adapters) {
  const authorization = validateExecutionEnvelope(input);
  if (!authorization.ok) return { committedPass: false, status: 'RED', code: authorization.code };
  if (!adapters || !['acquireLock', 'revalidateFreeze', 'createTempRoot', 'coordinate', 'finalize'].every(key => typeof adapters[key] === 'function'))
    return { committedPass: false, status: 'RED', code: 'ADAPTERS_INVALID' };
  try {
    const lock = data(await adapters.acquireLock(createLockPlan(authorization, ATTEMPT5_LOCK_PATH)), ['acquired', 'durable']);
    if (!lock || lock.acquired !== true || lock.durable !== true) return { committedPass: false, status: 'RED', code: 'LOCK_FAILED' };
    const observed = await adapters.revalidateFreeze();
    if (compareFreeze(input.freeze, observed).status !== 'MATCH') return { committedPass: false, status: 'RED', code: 'POST_LOCK_DRIFT' };
    const root = await adapters.createTempRoot();
    if (!rootMatchesAuthorization(root, authorization)) return { committedPass: false, status: 'RED', code: 'TEMP_ROOT_INVALID' };
    const coordination = await adapters.coordinate({ authorization, root });
    if (!coordinationReady(coordination)) return { committedPass: false, status: 'RED', code: 'COORDINATION_INVALID' };
    const facts = await adapters.finalize({ authorization, root, coordination });
    return finalizationDecision(facts);
  } catch {
    return { committedPass: false, status: 'RED', code: 'SYNTHETIC_ADAPTER_FAILED' };
  }
}

export function main({ argv, write }) {
  if (!Array.isArray(argv) || argv.length !== 0) return { exitCode: 64, status: 'ARGUMENTS_FORBIDDEN' };
  const result = { ...ATTEMPT5_PREPARATION, command: ATTEMPT5_COMMAND };
  if (typeof write === 'function') write(`${JSON.stringify(result)}\n`);
  return { exitCode: 78, status: 'PREPARATION_ONLY' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = main({ argv: process.argv.slice(2), write: value => process.stdout.write(value) });
  process.exitCode = result.exitCode;
}
