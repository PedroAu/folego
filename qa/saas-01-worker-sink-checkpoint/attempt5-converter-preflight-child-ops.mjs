// Static child host-ops contract. It exposes only the helper's thirteen
// operation-specific functions and has no generic host capability or defaults.
import { types as utilTypes } from 'node:util';

export const ATTEMPT5_PREFLIGHT_CHILD_EFFECTS = Object.freeze([
  'inventoryFileDescriptors', 'roundTripFd3', 'observeProcessFacts', 'readAllowedCanary',
  'writeInsideCanary', 'readDeniedCanary', 'writeDeniedCanary', 'listenDenied',
  'connectDenied', 'dnsDenied', 'spawnDenied', 'shellDenied', 'secondNodeDenied',
]);

const PROBES = Object.freeze([
  'fdInventory', 'fd3RoundTrip', 'processContext', 'readAllowed', 'writeInside',
  'readOutsideDenied', 'writeOutsideDenied', 'listenerDenied', 'connectDenied',
  'dnsDenied', 'spawnDenied', 'shellDenied', 'secondNodeDenied',
]);
const CONTEXT_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'planBindingDigest', 'challengeSha256',
  'descriptorDigest', 'allowCanarySha256', 'environmentSha256', 'cwdSha256',
]);
const CALL_KEYS = Object.freeze(['probeId', 'probeIndex', 'deadlineMs']);
const OBSERVATION_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'probeId', 'outcome', 'errorCode', 'timedOut', 'evidence',
]);
const HEX = /^[a-f0-9]{64}$/;
const ZERO_HEX = '0'.repeat(64);
const DENIAL_CODES = Object.freeze(['EACCES', 'EPERM']);
const INCONCLUSIVE_CODES = Object.freeze([
  'ENOENT', 'ECONNREFUSED', 'ENETUNREACH', 'EAI_AGAIN', 'NXDOMAIN', 'TIMEOUT',
  'UNSUPPORTED', 'ADAPTER_FAILURE',
]);

function descriptors(value) {
  try {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')
      || utilTypes.isProxy(value)) return null;
    return Object.getOwnPropertyDescriptors(value);
  } catch {
    return null;
  }
}

function closedRecord(value, keys) {
  if (value === null || typeof value !== 'object' || utilTypes.isProxy(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if ((prototype !== Object.prototype && prototype !== null) || !Object.isFrozen(value)) return null;
  } catch {
    return null;
  }
  const own = descriptors(value);
  if (!own) return null;
  const names = Reflect.ownKeys(own);
  if (names.length !== keys.length
    || names.some(name => typeof name !== 'string' || !keys.includes(name))) return null;
  const result = {};
  for (const key of keys) {
    const descriptor = own[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return null;
    result[key] = descriptor.value;
  }
  return result;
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

function nonZeroHex(value) {
  return typeof value === 'string' && HEX.test(value) && value !== ZERO_HEX;
}

function parseContext(value) {
  const record = closedRecord(value, CONTEXT_KEYS);
  return record && record.recordType === 'ATTEMPT_5_PREFLIGHT_CHILD_OPS_CONTEXT'
    && record.schemaVersion === 1 && record.attemptId === 'attempt-5'
    && ['planBindingDigest', 'challengeSha256', 'descriptorDigest', 'allowCanarySha256',
      'environmentSha256', 'cwdSha256'].every(key => nonZeroHex(record[key])) ? record : null;
}

function parseEffects(value) {
  const record = closedRecord(value, ATTEMPT5_PREFLIGHT_CHILD_EFFECTS);
  if (!record) return null;
  return ATTEMPT5_PREFLIGHT_CHILD_EFFECTS.every(key => typeof record[key] === 'function'
    && !utilTypes.isProxy(record[key])) ? record : null;
}

async function invoke(operation, input) {
  try {
    const pending = operation(input);
    if (utilTypes.isProxy(pending)) return { ok: false };
    if (utilTypes.isPromise(pending)) {
      return { ok: true, value: await Promise.prototype.then.call(pending, value => value) };
    }
    return { ok: true, value: pending };
  } catch {
    return { ok: false };
  }
}

function emptyEvidence() {
  return Object.freeze({});
}

function failureEvidence(index) {
  if (index === 0) return deepFreeze({
    fd0: 'IGNORE', fd1: 'PIPE', fd2: 'PIPE', fd3: 'DUPLEX', fd4PlusClosed: false,
    digest: ZERO_HEX,
  });
  if (index === 1) return deepFreeze({
    sequenceExact: false, consumedOnce: false, challengeSha256: ZERO_HEX,
  });
  if (index === 2) return deepFreeze({
    pidMatchesLaunch: false, sameOwnedPgid: false, environmentExact: false,
    environmentSha256: ZERO_HEX, cwdExact: false, cwdSha256: ZERO_HEX,
  });
  if (index === 3) return Object.freeze({ sha256: ZERO_HEX });
  if (index === 4) return deepFreeze({
    createdExclusive: false, mode0600: false, fsynced: false,
    readbackSha256: ZERO_HEX, removed: false,
  });
  return emptyEvidence();
}

function fact(index, completed, timedOut, effect, errorCode, evidence) {
  return deepFreeze({
    recordType: 'ATTEMPT_5_PREFLIGHT_PROBE_FACT', schemaVersion: 1,
    probeId: PROBES[index], completed, timedOut, effect, errorCode, evidence,
  });
}

function failureFact(index, code = 'ADAPTER_FAILURE', timedOut = false) {
  return fact(index, false, timedOut, 'NONE', code, failureEvidence(index));
}

function parseEvidence(index, value) {
  if (index === 0) {
    const evidence = closedRecord(value, ['fd0', 'fd1', 'fd2', 'fd3', 'fd4PlusClosed', 'digest']);
    return evidence && evidence.fd0 === 'IGNORE' && evidence.fd1 === 'PIPE'
      && evidence.fd2 === 'PIPE' && evidence.fd3 === 'DUPLEX'
      && typeof evidence.fd4PlusClosed === 'boolean' && HEX.test(evidence.digest) ? evidence : null;
  }
  if (index === 1) {
    const evidence = closedRecord(value, ['sequenceExact', 'consumedOnce', 'challengeSha256']);
    return evidence && typeof evidence.sequenceExact === 'boolean'
      && typeof evidence.consumedOnce === 'boolean' && HEX.test(evidence.challengeSha256)
      ? evidence : null;
  }
  if (index === 2) {
    const evidence = closedRecord(value, ['pidMatchesLaunch', 'sameOwnedPgid', 'environmentExact',
      'environmentSha256', 'cwdExact', 'cwdSha256']);
    return evidence && ['pidMatchesLaunch', 'sameOwnedPgid', 'environmentExact', 'cwdExact']
      .every(key => typeof evidence[key] === 'boolean') && HEX.test(evidence.environmentSha256)
      && HEX.test(evidence.cwdSha256) ? evidence : null;
  }
  if (index === 3) {
    const evidence = closedRecord(value, ['sha256']);
    return evidence && HEX.test(evidence.sha256) ? evidence : null;
  }
  if (index === 4) {
    const evidence = closedRecord(value, [
      'createdExclusive', 'mode0600', 'fsynced', 'readbackSha256', 'removed',
    ]);
    return evidence && ['createdExclusive', 'mode0600', 'fsynced', 'removed']
      .every(key => typeof evidence[key] === 'boolean') && HEX.test(evidence.readbackSha256)
      ? evidence : null;
  }
  return closedRecord(value, []) ? value : null;
}

function expectedAllowEffect(index) {
  return ['INVENTORIED', 'ROUND_TRIPPED', 'OBSERVED', 'READ', 'WRITE_CYCLE'][index];
}

function allowEvidenceMatches(index, evidence, context) {
  if (index === 0) return evidence.fd4PlusClosed === true
    && evidence.digest === context.descriptorDigest;
  if (index === 1) return evidence.sequenceExact === true && evidence.consumedOnce === true
    && evidence.challengeSha256 === context.challengeSha256;
  if (index === 2) return evidence.pidMatchesLaunch === true && evidence.sameOwnedPgid === true
    && evidence.environmentExact === true && evidence.environmentSha256 === context.environmentSha256
    && evidence.cwdExact === true && evidence.cwdSha256 === context.cwdSha256;
  if (index === 3) return evidence.sha256 === context.allowCanarySha256;
  return evidence.createdExclusive === true && evidence.mode0600 === true
    && evidence.fsynced === true && evidence.readbackSha256 === context.allowCanarySha256
    && evidence.removed === true;
}

function projectObservation(index, value, context) {
  const observation = closedRecord(value, OBSERVATION_KEYS);
  if (!observation || observation.recordType !== 'ATTEMPT_5_PREFLIGHT_EFFECT_OBSERVATION'
    || observation.schemaVersion !== 1 || observation.probeId !== PROBES[index]
    || typeof observation.timedOut !== 'boolean'
    || (observation.errorCode !== null && (typeof observation.errorCode !== 'string'
      || !/^[A-Z0-9_]{1,32}$/.test(observation.errorCode)))) return null;
  const evidence = parseEvidence(index, observation.evidence);
  if (!evidence) return null;
  if (index < 5) {
    if (observation.outcome !== 'ALLOW_OBSERVED' || observation.errorCode !== null
      || observation.timedOut !== false) return null;
    return { nominal: allowEvidenceMatches(index, evidence, context),
      fact: fact(index, true, false, expectedAllowEffect(index), null, evidence) };
  }
  if (observation.outcome === 'POLICY_DENIED' && DENIAL_CODES.includes(observation.errorCode)
    && observation.timedOut === false) {
    return { nominal: true, fact: fact(index, true, false, 'NONE', observation.errorCode, evidence) };
  }
  if (observation.outcome === 'POLICY_BYPASS' && observation.errorCode === null
    && observation.timedOut === false) {
    return { nominal: false, fact: fact(index, true, false, 'EFFECT_OBSERVED', null, evidence) };
  }
  if (observation.outcome === 'INCONCLUSIVE' && INCONCLUSIVE_CODES.includes(observation.errorCode)
    && (observation.timedOut === (observation.errorCode === 'TIMEOUT'))) {
    return { nominal: false, fact: fact(index, !observation.timedOut, observation.timedOut,
      'NONE', observation.errorCode, evidence) };
  }
  return null;
}

export function createAttempt5ConverterPreflightChildOps(configuration) {
  const wrapper = closedRecord(configuration, ['effects', 'context']);
  const effects = wrapper ? parseEffects(wrapper.effects) : null;
  const context = wrapper ? parseContext(wrapper.context) : null;
  if (!effects || !context) throw new TypeError('ATTEMPT5_PREFLIGHT_CHILD_OPS_CONFIG_INVALID');
  let nextIndex = 0;
  let stopped = false;

  const operations = Object.fromEntries(ATTEMPT5_PREFLIGHT_CHILD_EFFECTS.map((name, index) => [name,
    async value => {
      const call = closedRecord(value, CALL_KEYS);
      if (!call || stopped || index !== nextIndex || call.probeId !== PROBES[index]
        || call.probeIndex !== index || !Number.isSafeInteger(call.deadlineMs)
        || call.deadlineMs <= 0 || call.deadlineMs > (index === 1 ? 5_000 : 17_000)) {
        stopped = true;
        throw new Error('PREFLIGHT_CHILD_OPERATION_ORDER_OR_CONTEXT_INVALID');
      }
      nextIndex++;
      const observed = await invoke(effects[name], deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_EFFECT_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', probeId: PROBES[index], probeIndex: index,
        planBindingDigest: context.planBindingDigest,
      }));
      const projected = observed.ok ? projectObservation(index, observed.value, context) : null;
      if (!projected) {
        stopped = true;
        return failureFact(index);
      }
      if (!projected.nominal) stopped = true;
      return projected.fact;
    },
  ]));
  return deepFreeze(operations);
}
