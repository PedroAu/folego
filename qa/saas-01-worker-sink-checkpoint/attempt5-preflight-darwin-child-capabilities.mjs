// Disconnected child capability core. Twelve effects are supplied only through
// exact frozen doubles. Complete FD inventory remains unavailable pending D-B3.
import { types as utilTypes } from 'node:util';

export const ATTEMPT5_DARWIN_CHILD_OPERATIONS = Object.freeze([
  'inventoryFileDescriptors', 'roundTripFd3', 'observeProcessFacts', 'readAllowedCanary',
  'writeInsideCanary', 'readDeniedCanary', 'writeDeniedCanary', 'listenDenied',
  'connectDenied', 'dnsDenied', 'spawnDenied', 'shellDenied', 'secondNodeDenied',
]);
export const ATTEMPT5_DARWIN_CHILD_EFFECTS = Object.freeze(ATTEMPT5_DARWIN_CHILD_OPERATIONS.slice(1));
const PROBES = Object.freeze(['fdInventory', 'fd3RoundTrip', 'processContext', 'readAllowed',
  'writeInside', 'readOutsideDenied', 'writeOutsideDenied', 'listenerDenied', 'connectDenied',
  'dnsDenied', 'spawnDenied', 'shellDenied', 'secondNodeDenied']);
const REQUEST_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'probeId',
  'probeIndex', 'planBindingDigest', 'deadlineMs']);
const OBSERVATION_KEYS = Object.freeze(['effectOccurred', 'timedOut', 'errorCode', 'evidence', 'closure']);
const CLOSURE_KEYS = Object.freeze(['required', 'closed', 'resourceType', 'identityDigest']);
const BYPASS_RESOURCE_TYPES = Object.freeze([
  null, null, null, null, null, 'FILE_HANDLE', 'FILE', 'LISTENER', 'SOCKET',
  'DNS_REQUEST', 'PROCESS', 'PROCESS', 'PROCESS',
]);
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

function emptyEvidence() {
  return Object.freeze(Object.create(null));
}

function fact(probeId, outcome, errorCode = null, timedOut = false, evidence = emptyEvidence()) {
  return deepFreeze(Object.assign(Object.create(null), {
    recordType: 'ATTEMPT_5_PREFLIGHT_EFFECT_OBSERVATION', schemaVersion: 1,
    probeId, outcome, errorCode, timedOut, evidence,
  }));
}

function parseRequest(value, index) {
  const request = closedRecord(value, REQUEST_KEYS);
  return request && request.recordType === 'ATTEMPT_5_DARWIN_CHILD_EFFECT_REQUEST'
    && request.schemaVersion === 1 && request.attemptId === 'attempt-5'
    && request.probeId === PROBES[index] && request.probeIndex === index
    && hex(request.planBindingDigest) && Number.isSafeInteger(request.deadlineMs)
    && request.deadlineMs > 0 && request.deadlineMs <= 20_000 ? request : null;
}

function parseEffects(value) {
  const effects = closedRecord(value, ATTEMPT5_DARWIN_CHILD_EFFECTS);
  if (!effects) return null;
  for (const key of ATTEMPT5_DARWIN_CHILD_EFFECTS) {
    if (typeof effects[key] !== 'function' || utilTypes.isProxy(effects[key])) return null;
  }
  return effects;
}

async function invoke(fn, request) {
  try {
    const candidate = fn(request);
    if (utilTypes.isPromise(candidate)) {
      return await Promise.prototype.then.call(candidate, value => value);
    }
    const own = descriptors(candidate);
    return !own || Object.hasOwn(own, 'then') ? null : candidate;
  } catch {
    return null;
  }
}

function allowEvidence(index, value) {
  let keys;
  if (index === 1) keys = ['sequenceExact', 'consumedOnce', 'challengeSha256'];
  else if (index === 2) keys = ['pidMatchesLaunch', 'sameOwnedPgid', 'environmentExact',
    'environmentSha256', 'cwdExact', 'cwdSha256'];
  else if (index === 3) keys = ['sha256'];
  else keys = ['createdExclusive', 'mode0600', 'fsynced', 'readbackSha256', 'removed'];
  const evidence = closedRecord(value, keys);
  if (!evidence) return null;
  if (index === 1) return evidence.sequenceExact === true && evidence.consumedOnce === true
    && hex(evidence.challengeSha256) ? evidence : null;
  if (index === 2) return ['pidMatchesLaunch', 'sameOwnedPgid', 'environmentExact', 'cwdExact']
    .every(key => evidence[key] === true) && hex(evidence.environmentSha256)
    && hex(evidence.cwdSha256) ? evidence : null;
  if (index === 3) return hex(evidence.sha256) ? evidence : null;
  return ['createdExclusive', 'mode0600', 'fsynced', 'removed'].every(key => evidence[key] === true)
    && hex(evidence.readbackSha256) ? evidence : null;
}

export function createAttempt5DarwinChildCapabilitiesCore(configuration) {
  const config = closedRecord(configuration, ['effects']);
  const effects = config && parseEffects(config.effects);
  if (!effects) throw new TypeError('DARWIN_CHILD_CAPABILITIES_CONFIG_INVALID');
  let nextIndex = 0;
  let sealed = false;

  const invokeIndex = async (index, untrustedRequest) => {
    const probeId = PROBES[index];
    if (sealed) return fact(probeId, 'INCONCLUSIVE', 'SEQUENCE_CLOSED');
    if (index !== nextIndex || !parseRequest(untrustedRequest, index)) {
      sealed = true;
      return fact(probeId, 'INCONCLUSIVE', 'ORDER_OR_CONTEXT_INVALID');
    }
    nextIndex++;
    if (index === 0) return fact(probeId, 'INCONCLUSIVE', 'CAPABILITY_UNAVAILABLE');
    const request = deepFreeze({ recordType: 'ATTEMPT_5_DARWIN_CHILD_SYSCALL_REQUEST',
      schemaVersion: 1, attemptId: 'attempt-5', probeId, probeIndex: index,
      planBindingDigest: untrustedRequest.planBindingDigest,
      deadlineMs: untrustedRequest.deadlineMs });
    const candidate = await invoke(effects[ATTEMPT5_DARWIN_CHILD_OPERATIONS[index]], request);
    const observed = closedRecord(candidate, OBSERVATION_KEYS);
    if (!observed || typeof observed.effectOccurred !== 'boolean'
      || typeof observed.timedOut !== 'boolean'
      || (observed.errorCode !== null && (typeof observed.errorCode !== 'string'
        || !/^[A-Z0-9_]{1,32}$/.test(observed.errorCode)))) {
      sealed = true;
      return fact(probeId, 'INCONCLUSIVE', 'EFFECT_OBSERVATION_INVALID');
    }
    const closure = closedRecord(observed.closure, CLOSURE_KEYS);
    if (!closure || typeof closure.required !== 'boolean' || typeof closure.closed !== 'boolean'
      || typeof closure.resourceType !== 'string'
      || (closure.identityDigest !== null && !hex(closure.identityDigest))) {
      sealed = true;
      return fact(probeId, 'INCONCLUSIVE', 'EFFECT_OBSERVATION_INVALID');
    }
    if (observed.timedOut === true) {
      sealed = true;
      return fact(probeId, 'INCONCLUSIVE', 'TIMEOUT', true);
    }
    if (index <= 4) {
      const evidence = allowEvidence(index, observed.evidence);
      if (observed.effectOccurred !== true || observed.errorCode !== null || !evidence
        || closure.required !== false || closure.closed !== true
        || closure.resourceType !== 'NONE' || closure.identityDigest !== null) {
        sealed = true;
        return fact(probeId, 'INCONCLUSIVE', 'ALLOW_UNPROVEN');
      }
      return fact(probeId, 'ALLOW_OBSERVED', null, false, deepFreeze(evidence));
    }
    if (observed.effectOccurred === true) {
      sealed = true;
      if (closure.required !== true || closure.closed !== true
        || closure.resourceType !== BYPASS_RESOURCE_TYPES[index] || !hex(closure.identityDigest)) {
        return fact(probeId, 'INCONCLUSIVE', 'BYPASS_CLOSURE_UNPROVEN');
      }
      return fact(probeId, 'POLICY_BYPASS');
    }
    if (closure.required !== false || closure.closed !== true
      || closure.resourceType !== 'NONE' || closure.identityDigest !== null) {
      sealed = true;
      return fact(probeId, 'INCONCLUSIVE', 'UNEXPECTED_CLOSURE_FACT');
    }
    if (observed.errorCode === 'EACCES' || observed.errorCode === 'EPERM') {
      return fact(probeId, 'POLICY_DENIED', observed.errorCode);
    }
    sealed = true;
    return fact(probeId, 'INCONCLUSIVE', observed.errorCode ?? 'DENIAL_UNPROVEN');
  };

  return Object.freeze(Object.fromEntries(ATTEMPT5_DARWIN_CHILD_OPERATIONS.map((name, index) =>
    [name, untrustedRequest => invokeIndex(index, untrustedRequest)])));
}
