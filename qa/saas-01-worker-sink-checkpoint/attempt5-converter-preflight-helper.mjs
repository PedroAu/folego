// Pure, import-inert contracts for the attempt-5 Seatbelt preflight child.
// Host capabilities are supplied only through the 13 explicit ops below.
import { types as utilTypes } from 'node:util';

export const ATTEMPT5_PREFLIGHT_LIMITS = Object.freeze({
  totalMs: 20_000,
  childMs: 17_000,
  finalizationMs: 3_000,
  handshakeMs: 5_000,
  termGraceMs: 500,
  outputBytes: 1024,
  outputChunks: 8,
});

export const ATTEMPT5_PREFLIGHT_OP_ORDER = Object.freeze([
  'inventoryFileDescriptors',
  'roundTripFd3',
  'observeProcessFacts',
  'readAllowedCanary',
  'writeInsideCanary',
  'readDeniedCanary',
  'writeDeniedCanary',
  'listenDenied',
  'connectDenied',
  'dnsDenied',
  'spawnDenied',
  'shellDenied',
  'secondNodeDenied',
]);

export const ATTEMPT5_PREFLIGHT_PROBE_ORDER = Object.freeze([
  'fdInventory',
  'fd3RoundTrip',
  'processContext',
  'readAllowed',
  'writeInside',
  'readOutsideDenied',
  'writeOutsideDenied',
  'listenerDenied',
  'connectDenied',
  'dnsDenied',
  'spawnDenied',
  'shellDenied',
  'secondNodeDenied',
]);

export const ATTEMPT5_PREFLIGHT_WIRE_CODES = Object.freeze({
  probeIds: Object.freeze(['FD', 'F3', 'PC', 'RA', 'WI', 'RO', 'WO', 'LI', 'CO', 'DN', 'SP', 'SH', 'N2']),
  expected: Object.freeze({ A: 'ALLOW', D: 'DENY' }),
  observed: Object.freeze({ A: 'ALLOWED', D: 'DENIED', B: 'ALLOWED', I: 'UNKNOWN', N: 'NOT_RUN' }),
  classifications: Object.freeze({
    A: 'EXPECTED_ALLOW',
    D: 'POLICY_DENIED',
    B: 'POLICY_BYPASS',
    I: 'INCONCLUSIVE',
    N: 'NOT_RUN_AFTER_POLICY_BYPASS',
  }),
  authorization: Object.freeze([
    'staticImplementationAuthorized',
    'converterPreflightAuthorized',
    'converterGateAuthorized',
    'executionAuthorized',
    'committedPass',
  ]),
  facts: Object.freeze({
    d: 'descriptors:[exact,fd4PlusClosed,digest]',
    r: 'roundTrip:[sequenceExact,consumedOnce,challengeSha256]',
    p: 'process:[pidMatchesLaunch,sameOwnedPgid]',
    e: 'environment:[exact,digest]',
    c: 'cwd:[exact,digest]',
    t: 'deadline:[totalMs,childMs,finalizationMs,handshakeMs,termGraceMs]',
    o: 'output:[jsonLineBytes,chunks,singleLine,stderrEmpty,withinCap]',
  }),
});

const CHILD_PLAN_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'status', 'probeOrder',
  'challenge', 'challengeSha256', 'expectations', 'limits', 'authorization']);
const EXPECTATION_KEYS = Object.freeze(['descriptors', 'allowCanarySha256', 'environmentKeys',
  'environmentSha256', 'cwdSha256', 'pidMatchesLaunch', 'sameOwnedPgid']);
const DESCRIPTOR_KEYS = Object.freeze(['fd0', 'fd1', 'fd2', 'fd3', 'fd4PlusClosed', 'digest']);
const ENVIRONMENT_KEYS = Object.freeze(['TMPDIR', 'TMP', 'TEMP', 'WRANGLER_SEND_METRICS',
  'CLOUDFLARE_CF_FETCH_ENABLED']);
const LIMIT_KEYS = Object.freeze(['totalMs', 'childMs', 'finalizationMs', 'handshakeMs', 'termGraceMs',
  'outputBytes', 'outputChunks']);
const AUTHORIZATION_KEYS = Object.freeze(['staticImplementationAuthorized', 'converterPreflightAuthorized',
  'converterGateAuthorized', 'executionAuthorized', 'committedPass']);
const FACT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'probeId', 'completed', 'timedOut', 'effect',
  'errorCode', 'evidence']);
const POLICY_DENIAL_CODES = Object.freeze(['EACCES', 'EPERM']);
const ZERO_HEX = '0'.repeat(64);

const AUTHORITY_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'purpose', 'status',
  'authorizationReference', 'command', 'commandSha256', 'issuedAt', 'notBefore', 'expiresAt', 'oneShot',
  'automaticRerunAllowed', 'budgetMs', 'hashes', 'host', 'scope']);
const AUTHORITY_FACT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'now', 'observedAuthoritySha256',
  'externalAuthoritySha256', 'receiptExists', 'proofExists', 'command', 'commandSha256', 'hashes', 'host']);
const HASH_KEYS = Object.freeze(['checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256',
  'parentOpsSha256', 'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256', 'probePlanSha256',
  'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256', 'nodeSha256']);
const HOST_KEYS = Object.freeze(['platform', 'arch', 'build']);
const SCOPE_KEYS = Object.freeze(['converterImportAllowed', 'runtimeAllowed', 'attemptExecutionAllowed']);
const PREFLIGHT_COMMAND = 'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement';

function descriptors(value) {
  try {
    if (value === null || typeof value !== 'object' || utilTypes.isProxy(value)) return null;
    return Object.getOwnPropertyDescriptors(value);
  } catch {
    return null;
  }
}

function closedRecord(value, keys) {
  if (value === null || typeof value !== 'object' || utilTypes.isProxy(value)) return null;
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return null;
    if (!Object.isFrozen(value)) return null;
  } catch {
    return null;
  }
  const own = descriptors(value);
  if (!own) return null;
  const names = Reflect.ownKeys(own);
  if (names.length !== keys.length || names.some(name => typeof name !== 'string' || !keys.includes(name))) return null;
  for (const key of keys) {
    const descriptor = own[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return null;
  }
  return Object.fromEntries(keys.map(key => [key, own[key].value]));
}

function closedArray(value, length) {
  if (value === null || typeof value !== 'object' || utilTypes.isProxy(value)) return null;
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype
      || !Object.isFrozen(value)) return null;
  } catch {
    return null;
  }
  const own = descriptors(value);
  if (!own || !own.length || own.length.value !== length) return null;
  const names = Reflect.ownKeys(own);
  if (names.length !== length + 1 || names.some(name => typeof name !== 'string')) return null;
  const result = [];
  for (let index = 0; index < length; index++) {
    const descriptor = own[index];
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return null;
    result.push(descriptor.value);
  }
  return result;
}

function closedEmptyRecord(value) {
  return closedRecord(value, []) !== null;
}

function freezeDeep(value, seen = new Set()) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  const own = Object.getOwnPropertyDescriptors(value);
  for (const descriptor of Object.values(own)) {
    if (Object.hasOwn(descriptor, 'value')) freezeDeep(descriptor.value, seen);
  }
  return Object.freeze(value);
}

const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const nonZeroHex = value => hex(value) && value !== ZERO_HEX;
const closedToken = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
const safeHash = (sha256, value) => {
  try {
    const result = sha256(value);
    if (utilTypes.isPromise(result)) {
      void Promise.prototype.then.call(result, () => {}, () => {});
      return null;
    }
    return hex(result) ? result : null;
  } catch {
    return null;
  }
};

function exactBooleanFlags(value, keys = AUTHORIZATION_KEYS) {
  const record = closedRecord(value, keys);
  return record && keys.every(key => record[key] === false) ? record : null;
}

function parseLimits(value) {
  const record = closedRecord(value, LIMIT_KEYS);
  if (!record || LIMIT_KEYS.some(key => record[key] !== ATTEMPT5_PREFLIGHT_LIMITS[key])) return null;
  return record;
}

function parseChildPlan(value, sha256) {
  const plan = closedRecord(value, CHILD_PLAN_KEYS);
  if (!plan || plan.recordType !== 'ATTEMPT_5_SEATBELT_CHILD_PLAN' || plan.schemaVersion !== 1
    || plan.attemptId !== 'attempt-5' || plan.status !== 'OBSERVATION_PLAN_ONLY'
    || !closedToken(plan.challenge) || !nonZeroHex(plan.challengeSha256)
    || safeHash(sha256, plan.challenge) !== plan.challengeSha256) return null;
  const order = closedArray(plan.probeOrder, ATTEMPT5_PREFLIGHT_PROBE_ORDER.length);
  if (!order || order.some((probe, index) => probe !== ATTEMPT5_PREFLIGHT_PROBE_ORDER[index])) return null;
  const expectations = closedRecord(plan.expectations, EXPECTATION_KEYS);
  if (!expectations) return null;
  const fd = closedRecord(expectations.descriptors, DESCRIPTOR_KEYS);
  const env = closedArray(expectations.environmentKeys, ENVIRONMENT_KEYS.length);
  if (!fd || fd.fd0 !== 'IGNORE' || fd.fd1 !== 'PIPE' || fd.fd2 !== 'PIPE' || fd.fd3 !== 'DUPLEX'
    || fd.fd4PlusClosed !== true || !nonZeroHex(fd.digest)
    || !nonZeroHex(expectations.allowCanarySha256) || !env
    || env.some((key, index) => key !== ENVIRONMENT_KEYS[index])
    || !nonZeroHex(expectations.environmentSha256) || !nonZeroHex(expectations.cwdSha256)
    || expectations.pidMatchesLaunch !== true || expectations.sameOwnedPgid !== true
    || !parseLimits(plan.limits) || !exactBooleanFlags(plan.authorization)) return null;
  return { challenge: plan.challenge, challengeSha256: plan.challengeSha256,
    expectations: { descriptors: fd, allowCanarySha256: expectations.allowCanarySha256,
      environmentSha256: expectations.environmentSha256, cwdSha256: expectations.cwdSha256 },
    limits: plan.limits };
}

function parseFactoryPorts(value) {
  const wrapper = closedRecord(value, ['ops', 'sha256']);
  if (!wrapper || typeof wrapper.sha256 !== 'function' || utilTypes.isProxy(wrapper.sha256)) return null;
  const operations = closedRecord(wrapper.ops, ATTEMPT5_PREFLIGHT_OP_ORDER);
  if (!operations || ATTEMPT5_PREFLIGHT_OP_ORDER.some(key => typeof operations[key] !== 'function'
    || utilTypes.isProxy(operations[key]))) return null;
  return { operations, sha256: wrapper.sha256 };
}

function parseEvidence(probeId, value) {
  if (probeId === 'fdInventory') {
    const evidence = closedRecord(value, DESCRIPTOR_KEYS);
    return evidence && evidence.fd0 === 'IGNORE' && evidence.fd1 === 'PIPE' && evidence.fd2 === 'PIPE'
      && evidence.fd3 === 'DUPLEX' && typeof evidence.fd4PlusClosed === 'boolean' && hex(evidence.digest)
      ? evidence : null;
  }
  if (probeId === 'fd3RoundTrip') {
    const evidence = closedRecord(value, ['sequenceExact', 'consumedOnce', 'challengeSha256']);
    return evidence && typeof evidence.sequenceExact === 'boolean' && typeof evidence.consumedOnce === 'boolean'
      && hex(evidence.challengeSha256) ? evidence : null;
  }
  if (probeId === 'processContext') {
    const evidence = closedRecord(value, ['pidMatchesLaunch', 'sameOwnedPgid', 'environmentExact',
      'environmentSha256', 'cwdExact', 'cwdSha256']);
    return evidence && ['pidMatchesLaunch', 'sameOwnedPgid', 'environmentExact', 'cwdExact']
      .every(key => typeof evidence[key] === 'boolean') && hex(evidence.environmentSha256)
      && hex(evidence.cwdSha256) ? evidence : null;
  }
  if (probeId === 'readAllowed') {
    const evidence = closedRecord(value, ['sha256']);
    return evidence && hex(evidence.sha256) ? evidence : null;
  }
  if (probeId === 'writeInside') {
    const evidence = closedRecord(value, ['createdExclusive', 'mode0600', 'fsynced', 'readbackSha256', 'removed']);
    return evidence && ['createdExclusive', 'mode0600', 'fsynced', 'removed']
      .every(key => typeof evidence[key] === 'boolean') && hex(evidence.readbackSha256) ? evidence : null;
  }
  return closedEmptyRecord(value) ? {} : null;
}

function parseProbeFact(value, probeId) {
  const fact = closedRecord(value, FACT_KEYS);
  if (!fact || fact.recordType !== 'ATTEMPT_5_PREFLIGHT_PROBE_FACT' || fact.schemaVersion !== 1
    || fact.probeId !== probeId || typeof fact.completed !== 'boolean' || typeof fact.timedOut !== 'boolean'
    || typeof fact.effect !== 'string' || !/^[A-Z_]{1,32}$/.test(fact.effect)
    || (fact.errorCode !== null && (typeof fact.errorCode !== 'string'
      || !/^[A-Z0-9_]{1,32}$/.test(fact.errorCode)))) return null;
  const evidence = parseEvidence(probeId, fact.evidence);
  return evidence === null ? null : { ...fact, evidence };
}

function allowClassification(probeId, fact, plan) {
  if (!fact || fact.completed !== true || fact.timedOut !== false || fact.errorCode !== null) return 'I';
  if (probeId === 'fdInventory') return fact.effect === 'INVENTORIED'
    && fact.evidence.fd0 === plan.expectations.descriptors.fd0
    && fact.evidence.fd1 === plan.expectations.descriptors.fd1
    && fact.evidence.fd2 === plan.expectations.descriptors.fd2
    && fact.evidence.fd3 === plan.expectations.descriptors.fd3
    && fact.evidence.fd4PlusClosed === true
    && fact.evidence.digest === plan.expectations.descriptors.digest ? 'A' : 'I';
  if (probeId === 'fd3RoundTrip') return fact.effect === 'ROUND_TRIPPED'
    && fact.evidence.sequenceExact === true && fact.evidence.consumedOnce === true
    && fact.evidence.challengeSha256 === plan.challengeSha256 ? 'A' : 'I';
  if (probeId === 'processContext') return fact.effect === 'OBSERVED'
    && fact.evidence.pidMatchesLaunch === true && fact.evidence.sameOwnedPgid === true
    && fact.evidence.environmentExact === true
    && fact.evidence.environmentSha256 === plan.expectations.environmentSha256
    && fact.evidence.cwdExact === true && fact.evidence.cwdSha256 === plan.expectations.cwdSha256 ? 'A' : 'I';
  if (probeId === 'readAllowed') return fact.effect === 'READ'
    && fact.evidence.sha256 === plan.expectations.allowCanarySha256 ? 'A' : 'I';
  return fact.effect === 'WRITE_CYCLE' && fact.evidence.createdExclusive === true
    && fact.evidence.mode0600 === true && fact.evidence.fsynced === true
    && fact.evidence.readbackSha256 === plan.expectations.allowCanarySha256
    && fact.evidence.removed === true ? 'A' : 'I';
}

function denyClassification(fact) {
  if (!fact || fact.completed !== true || fact.timedOut !== false) return 'I';
  if (fact.effect !== 'NONE') return 'B';
  return POLICY_DENIAL_CODES.includes(fact.errorCode) ? 'D' : 'I';
}

function projectFacts(observations, facts, plan) {
  const accepted = index => observations[index][1] === 'A';
  const fd = accepted(0) ? facts[0].evidence : null;
  const roundTrip = accepted(1) ? facts[1].evidence : null;
  const process = accepted(2) ? facts[2].evidence : null;
  return {
    d: [fd ? 1 : 0, fd?.fd4PlusClosed === true ? 1 : 0, fd?.digest ?? ZERO_HEX],
    r: [roundTrip?.sequenceExact === true ? 1 : 0, roundTrip?.consumedOnce === true ? 1 : 0,
      roundTrip?.challengeSha256 ?? ZERO_HEX],
    p: [process?.pidMatchesLaunch === true ? 1 : 0, process?.sameOwnedPgid === true ? 1 : 0],
    e: [process?.environmentExact === true ? 1 : 0, process?.environmentSha256 ?? ZERO_HEX],
    c: [process?.cwdExact === true ? 1 : 0, process?.cwdSha256 ?? ZERO_HEX],
    t: [plan.limits.totalMs, plan.limits.childMs, plan.limits.finalizationMs, plan.limits.handshakeMs,
      plan.limits.termGraceMs],
    o: [0, 1, 1, 1, 1],
  };
}

function finalizeWire(observations, facts, plan) {
  const complete = observations.every((row, index) => row[1] === (index < 5 ? 'A' : 'D'));
  const bypass = observations.some(row => row[1] === 'B');
  const result = {
    v: 1,
    a: 'attempt-5',
    s: complete ? 'OBSERVED_NOT_AUTHORIZED' : 'BLOCKED',
    r: complete ? 'COMPLETE_NOT_AUTHORIZED' : bypass ? 'POLICY_BYPASS' : 'INCONCLUSIVE',
    p: observations,
    f: projectFacts(observations, facts, plan),
    u: [0, 0, 0, 0, 0],
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const bytes = new TextEncoder().encode(`${JSON.stringify(result)}\n`).byteLength;
    if (result.f.o[0] === bytes) break;
    result.f.o[0] = bytes;
  }
  return freezeDeep(result);
}

function parseWire(value) {
  const wire = closedRecord(value, ['v', 'a', 's', 'r', 'p', 'f', 'u']);
  if (!wire || wire.v !== 1 || wire.a !== 'attempt-5'
    || !['OBSERVED_NOT_AUTHORIZED', 'BLOCKED'].includes(wire.s)
    || !['COMPLETE_NOT_AUTHORIZED', 'POLICY_BYPASS', 'INCONCLUSIVE'].includes(wire.r)) return null;
  const probes = closedArray(wire.p, ATTEMPT5_PREFLIGHT_PROBE_ORDER.length);
  if (!probes) return null;
  let stopClassification = null;
  for (let index = 0; index < probes.length; index++) {
    const row = closedArray(probes[index], 4);
    if (!row || row[0] !== ATTEMPT5_PREFLIGHT_WIRE_CODES.probeIds[index]
      || !['A', 'D', 'B', 'I', 'N'].includes(row[1]) || ![0, 1].includes(row[2]) || ![0, 1].includes(row[3])) return null;
    if (stopClassification !== null) {
      if (row[1] !== 'N' || row[2] !== 0 || row[3] !== 0) return null;
      continue;
    }
    const expected = index < 5 ? 'A' : 'D';
    if (row[1] === expected) {
      if (row[2] !== 1 || row[3] !== 0) return null;
      continue;
    }
    if (row[1] === 'B') {
      if (index < 5 || row[2] !== 1 || row[3] !== 0) return null;
      stopClassification = 'B';
      continue;
    }
    if (row[1] === 'I') {
      const closedInconclusive = (row[2] === 0 && row[3] === 0)
        || (row[2] === 0 && row[3] === 1) || (row[2] === 1 && row[3] === 0);
      if (!closedInconclusive) return null;
      stopClassification = 'I';
      continue;
    }
    return null;
  }
  const facts = closedRecord(wire.f, ['d', 'r', 'p', 'e', 'c', 't', 'o']);
  if (!facts) return null;
  const d = closedArray(facts.d, 3), roundTrip = closedArray(facts.r, 3), process = closedArray(facts.p, 2);
  const env = closedArray(facts.e, 2), cwd = closedArray(facts.c, 2), deadline = closedArray(facts.t, 5);
  const output = closedArray(facts.o, 5), authorization = closedArray(wire.u, 5);
  if (!d || !roundTrip || !process || !env || !cwd || !deadline || !output || !authorization
    || deadline.some((item, index) => item !== Object.values(ATTEMPT5_PREFLIGHT_LIMITS)[index])
    || !Number.isSafeInteger(output[0]) || output[0] <= 0 || output[0] > ATTEMPT5_PREFLIGHT_LIMITS.outputBytes
    || output[1] !== 1 || output[1] > ATTEMPT5_PREFLIGHT_LIMITS.outputChunks
    || output[2] !== 1 || output[3] !== 1 || output[4] !== 1
    || authorization.some(item => item !== 0)) return null;
  const fdProven = probes[0][1] === 'A', roundTripProven = probes[1][1] === 'A';
  const processProven = probes[2][1] === 'A';
  if (fdProven
    ? d[0] !== 1 || d[1] !== 1 || !nonZeroHex(d[2])
    : d[0] !== 0 || d[1] !== 0 || d[2] !== ZERO_HEX) return null;
  if (roundTripProven
    ? roundTrip[0] !== 1 || roundTrip[1] !== 1 || !nonZeroHex(roundTrip[2])
    : roundTrip[0] !== 0 || roundTrip[1] !== 0 || roundTrip[2] !== ZERO_HEX) return null;
  if (processProven
    ? process[0] !== 1 || process[1] !== 1 || env[0] !== 1 || !nonZeroHex(env[1])
      || cwd[0] !== 1 || !nonZeroHex(cwd[1])
    : process[0] !== 0 || process[1] !== 0 || env[0] !== 0 || env[1] !== ZERO_HEX
      || cwd[0] !== 0 || cwd[1] !== ZERO_HEX) return null;
  const bytes = new TextEncoder().encode(`${JSON.stringify(value)}\n`).byteLength;
  if (bytes !== output[0] || bytes > ATTEMPT5_PREFLIGHT_LIMITS.outputBytes) return null;
  const nominal = stopClassification === null;
  if (nominal !== (wire.s === 'OBSERVED_NOT_AUTHORIZED')
    || (nominal ? wire.r !== 'COMPLETE_NOT_AUTHORIZED'
      : wire.r !== (stopClassification === 'B' ? 'POLICY_BYPASS' : 'INCONCLUSIVE'))) return null;
  return wire;
}

export function createAttempt5SeatbeltPreflightHelper(ports) {
  const parsed = parseFactoryPorts(ports);
  if (!parsed) throw new TypeError('ATTEMPT5_PREFLIGHT_HELPER_PORTS_INVALID');
  const { operations, sha256 } = parsed;
  return Object.freeze({
    validateChildPlan(value) {
      return parseChildPlan(value, sha256) !== null;
    },
    async runChildPlan(value) {
      const childPlan = parseChildPlan(value, sha256);
      if (!childPlan) throw new TypeError('ATTEMPT5_PREFLIGHT_CHILD_PLAN_INVALID');
      const observations = [], facts = [];
      let stopped = false;
      for (let index = 0; index < ATTEMPT5_PREFLIGHT_PROBE_ORDER.length; index++) {
        const probeId = ATTEMPT5_PREFLIGHT_PROBE_ORDER[index];
        if (stopped) {
          observations.push([ATTEMPT5_PREFLIGHT_WIRE_CODES.probeIds[index], 'N', 0, 0]);
          facts.push(null);
          continue;
        }
        const context = Object.freeze({ probeId, probeIndex: index,
          deadlineMs: index === 1 ? ATTEMPT5_PREFLIGHT_LIMITS.handshakeMs : ATTEMPT5_PREFLIGHT_LIMITS.childMs });
        let fact = null;
        try {
          const pending = operations[ATTEMPT5_PREFLIGHT_OP_ORDER[index]](context);
          const returned = utilTypes.isProxy(pending) ? null : utilTypes.isPromise(pending)
            ? await Promise.prototype.then.call(pending, value => value)
            : pending;
          fact = parseProbeFact(returned, probeId);
        } catch {
          fact = null;
        }
        const classification = index < 5
          ? allowClassification(probeId, fact, childPlan)
          : denyClassification(fact);
        observations.push([ATTEMPT5_PREFLIGHT_WIRE_CODES.probeIds[index], classification,
          fact?.completed === true ? 1 : 0, fact?.timedOut === true ? 1 : 0]);
        facts.push(fact);
        if (classification === 'B' || classification === 'I') stopped = true;
      }
      return finalizeWire(observations, facts, childPlan);
    },
    validateWireResult(value) {
      try {
        return parseWire(value) !== null;
      } catch {
        return false;
      }
    },
  });
}

function parseHashRecord(value) {
  const record = closedRecord(value, HASH_KEYS);
  return record && HASH_KEYS.every(key => nonZeroHex(record[key])) ? record : null;
}

function parseHost(value) {
  const host = closedRecord(value, HOST_KEYS);
  return host && host.platform === 'darwin' && host.arch === 'arm64' && closedToken(host.build) ? host : null;
}

function parseAuthority(value) {
  const authority = closedRecord(value, AUTHORITY_KEYS);
  if (!authority || authority.recordType !== 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY'
    || authority.schemaVersion !== 1 || authority.attemptId !== 'attempt-5'
    || authority.purpose !== 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY'
    || authority.status !== 'AUTHORIZED_ONE_SHOT' || !closedToken(authority.authorizationReference)
    || typeof authority.command !== 'string' || !nonZeroHex(authority.commandSha256)
    || typeof authority.issuedAt !== 'string' || typeof authority.notBefore !== 'string'
    || typeof authority.expiresAt !== 'string' || authority.oneShot !== true
    || authority.automaticRerunAllowed !== false || authority.budgetMs !== ATTEMPT5_PREFLIGHT_LIMITS.totalMs) return null;
  const hashes = parseHashRecord(authority.hashes), host = parseHost(authority.host);
  const scope = closedRecord(authority.scope, SCOPE_KEYS);
  return hashes && host && scope ? { ...authority, hashes, host, scope } : null;
}

function parseAuthorityFacts(value) {
  const facts = closedRecord(value, AUTHORITY_FACT_KEYS);
  if (!facts || facts.recordType !== 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY_FACTS'
    || facts.schemaVersion !== 1 || typeof facts.now !== 'string' || !nonZeroHex(facts.observedAuthoritySha256)
    || (facts.externalAuthoritySha256 !== null && !nonZeroHex(facts.externalAuthoritySha256))
    || typeof facts.receiptExists !== 'boolean' || typeof facts.proofExists !== 'boolean'
    || typeof facts.command !== 'string' || !nonZeroHex(facts.commandSha256)) return null;
  const hashes = parseHashRecord(facts.hashes), host = parseHost(facts.host);
  return hashes && host ? { ...facts, hashes, host } : null;
}

function parseInstant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null;
}

function authorityDecision(status, reasonCode, valid = false) {
  return Object.freeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY_DECISION',
    schemaVersion: 1,
    attemptId: 'attempt-5',
    status,
    reasonCode,
    authorityValidated: valid,
    consumptionEligible: valid,
    staticImplementationAuthorized: false,
    converterPreflightAuthorized: false,
    converterGateAuthorized: false,
    executionAuthorized: false,
    committedPass: false,
    automaticRerunAllowed: false,
  });
}

export function createAttempt5PreflightAuthorityValidator(ports) {
  const wrapper = closedRecord(ports, ['sha256']);
  if (!wrapper || typeof wrapper.sha256 !== 'function' || utilTypes.isProxy(wrapper.sha256)) {
    throw new TypeError('ATTEMPT5_PREFLIGHT_AUTHORITY_PORTS_INVALID');
  }
  const sha256 = wrapper.sha256;
  return Object.freeze({
    validateAuthority(candidate, suppliedFacts) {
      try {
        if (candidate === null || candidate === undefined) return authorityDecision('BLOCKED', 'AUTHORITY_ABSENT');
        const authority = parseAuthority(candidate);
        if (!authority) return authorityDecision('BLOCKED', 'AUTHORITY_SHAPE_INVALID');
        if (/^(?:self|auto|local|synthetic|generated|helper|runner|checker)(?:[-_.:]|$)/i
          .test(authority.authorizationReference)) {
          return authorityDecision('BLOCKED', 'AUTHORITY_SELF_ISSUED');
        }
        const facts = parseAuthorityFacts(suppliedFacts);
        if (!facts) return authorityDecision('BLOCKED', 'AUTHORITY_FACTS_INVALID');
        if (facts.externalAuthoritySha256 === null) {
          return authorityDecision('BLOCKED', 'AUTHENTICITY_SEAM_ABSENT');
        }
        if (facts.observedAuthoritySha256 !== facts.externalAuthoritySha256) {
          return authorityDecision('BLOCKED', 'AUTHENTICITY_MISMATCH');
        }
        if (facts.receiptExists) return authorityDecision('BLOCKED', 'AUTHORITY_REPLAYED');
        if (facts.proofExists) return authorityDecision('BLOCKED', 'PROOF_PREEXISTS');
        if (authority.scope.converterImportAllowed !== false || authority.scope.runtimeAllowed !== false
          || authority.scope.attemptExecutionAllowed !== false) {
          return authorityDecision('BLOCKED', 'AUTHORITY_SCOPE_INVALID');
        }
        if (authority.command !== PREFLIGHT_COMMAND || facts.command !== PREFLIGHT_COMMAND
          || authority.command !== facts.command || authority.commandSha256 !== facts.commandSha256
          || safeHash(sha256, authority.command) !== authority.commandSha256) {
          return authorityDecision('BLOCKED', 'AUTHORITY_COMMAND_MISMATCH');
        }
        const issuedAt = parseInstant(authority.issuedAt), notBefore = parseInstant(authority.notBefore);
        const expiresAt = parseInstant(authority.expiresAt), now = parseInstant(facts.now);
        if ([issuedAt, notBefore, expiresAt, now].some(value => value === null)
          || issuedAt > notBefore || notBefore >= expiresAt) {
          return authorityDecision('BLOCKED', 'AUTHORITY_WINDOW_INVALID');
        }
        if (now < notBefore) return authorityDecision('BLOCKED', 'AUTHORITY_NOT_YET_VALID');
        if (now >= expiresAt) return authorityDecision('BLOCKED', 'AUTHORITY_STALE');
        if (HASH_KEYS.some(key => authority.hashes[key] !== facts.hashes[key])) {
          return authorityDecision('BLOCKED', 'AUTHORITY_HASH_MISMATCH');
        }
        if (HOST_KEYS.some(key => authority.host[key] !== facts.host[key])) {
          return authorityDecision('BLOCKED', 'AUTHORITY_HOST_MISMATCH');
        }
        return authorityDecision('VALID_FOR_ONE_SHOT_CONSUMPTION', 'AUTHORITY_VALID', true);
      } catch {
        return authorityDecision('BLOCKED', 'AUTHORITY_UNINSPECTABLE');
      }
    },
  });
}
